/**
 * SCRBRD — delivering a notice to phones, without re-deciding who may have it
 * (docs/design/NOTIFICATIONS.md D13, slice S3; db/202).
 *
 * THE WHOLE SHAPE OF THIS FILE IS ONE SENTENCE: a cached notification is not
 * permission. There is no recipient table, no topic, no cached audience. The
 * database queues a job beside each medium or high notice, in the notice's own
 * transaction; this claims it, enumerates DEVICES (push_candidates_for(), an
 * address book), and then asks the notice's own policy once per person, at
 * send time, by SETTING THE PRINCIPAL TO THAT PERSON and selecting the row. If
 * their assignment was withdrawn an hour ago it does not come back, and the
 * phone stays silent with nothing to invalidate.
 *
 * That is deliberately the most expensive correct design available: one short
 * transaction per person rather than one query for the lot. A capability
 * filter in SQL would answer the authorization question in two places, and
 * the second one drifts.
 *
 * PER PERSON, AS THEM: skipped when the row is not theirs to read, when it
 * has expired or been taken back, or when they have read it already; skipped
 * when their preference mutes it and held to 06:00 in a pupil's quiet hours
 * (push-decision.mjs); otherwise sent, and the delivery recorded as them.
 * Nobody skipped leaves a trace (map 8.15). And a phone is asked for again just
 * before its message goes: signed out while the job ran, it is told nothing.
 *
 * WHAT TRAVELS is buildPayload()'s fixed pointer (push-api.mjs). This file
 * reads a notice's id, kind, urgency and subject, and never its words.
 *
 * ONCE. A job is leased (five minutes, renewed before every person), so two
 * instances never work one at a time together; a phone already told is not in
 * the address book for that notice; and a send whose record could not be
 * written is remembered here, and recorded, not sent, on the next run. A
 * process killed between the wire and the record is the one case that can
 * tell a phone twice, and the second replaces the first there (same tag).
 *
 * RETRIES are a phone's own: 1 min, 5 min, 30 min, 2 h, 8 h after each failed
 * attempt, then no more, and never past the notice's expiry.
 *
 * OFF UNLESS PUSH_DELIVERY=on, whatever keys are present. Off, the database is
 * told so, writes no job, and drops what was queued: switching on never
 * releases an older notice. On without a key, jobs wait, unmarked, until a key
 * appears or they expire (D13 step 8).
 *
 * CONNECTIONS. One of the pool's per lane, held only for a statement or a
 * short transaction and never while a message is on the wire; and one of its
 * own to LISTEN on. Two lanes, because a severe notice must not wait behind
 * four hundred fixture ones: the first takes only high notices.
 *
 * What is logged is a code (a SQLSTATE or this module's own), never a person,
 * a phone or a notice.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { withPrincipal, AuthError } from "../auth/auth.mjs";
import { dbConfig } from "../db-tls.mjs";
import { buildPayload, buildRecall } from "./push-api.mjs";
import { pushDecision, recipientAs } from "./push-decision.mjs";
/** @import { Pool, Db } from "../api-types.mjs" */
/** @import { PushTransport, Verdict } from "./fcm.mjs" */

/** The wait after a phone's 1st, 2nd … 5th failed attempt. After the 6th, none. */
export const BACKOFF_MS = Object.freeze([1, 5, 30, 120, 480].map((min) => min * 60_000));
/** Due retries, held notices and a lost LISTEN are all found by this poll. */
export const POLL_MS = 60_000;

/**
 * When a phone that has failed `attempts` times is tried again, or null when
 * it is not.
 * @param {number} attempts @param {Date} last  its last attempt
 */
export const retryAt = (attempts, last) =>
  attempts >= 1 && attempts <= BACKOFF_MS.length ? new Date(last.getTime() + BACKOFF_MS[attempts - 1]) : null;

/** The setting, and nothing but the word "on". @param {NodeJS.ProcessEnv} [env] */
export const deliveryOn = (env = process.env) => String(env.PUSH_DELIVERY ?? "").trim().toLowerCase() === "on";

/**
 * What /api/health says.
 * @param {boolean} on @param {PushTransport | null} transport
 * @returns {"off" | "on" | "on_without_key"}
 */
export const pushState = (on, transport) => (!on ? "off" : transport ? "on" : "on_without_key");

/** @param {Date | null} a @param {Date | null} b */
const earlier = (a, b) => (!a ? b : !b ? a : a < b ? a : b);
/** The code of a fault, for a log line or last_error. @param {any} e */
const codeOf = (e) => (typeof e?.code === "string" && /^[A-Za-z0-9_]{1,60}$/.test(e.code) ? e.code : "error");

/**
 * @typedef {{ notification_id: string, what: "push" | "recall", attempts: number }} Job
 * @typedef {{ token_id: string, person_id: string, token: string, platform: string }} Phone
 */

/**
 * Start delivering, or tell the database that this server does not.
 *
 * @param {object} o
 * @param {Pool} o.pool  the application's pool (scrbrd_app)
 * @param {PushTransport | null} o.transport
 * @param {boolean} o.on  deliveryOn()
 * @param {string | null} [o.listenUrl]  where to LISTEN; none, the poll alone
 * @param {number} [o.pollMs]
 * @param {() => Date} [o.now]  the clock quiet hours are read on
 * @param {(msg: string) => void} [o.log]
 */
export function startPushWorker({ pool, transport, on, listenUrl = null, pollMs = POLL_MS, now = () => new Date(), log = (m) => console.warn(m) }) {
  const me = randomUUID();
  let stopped = false, told = false;
  /** Sent, and the record of it refused by a database gone away. @type {Map<string, Verdict>} */
  const unrecorded = new Map();

  /** @param {string} sql @param {unknown[]} [params] */
  const q = async (sql, params = []) => (await pool.query(sql, params)).rows;

  /** @template T @param {string} personId @param {(c: Db) => Promise<T>} fn @returns {Promise<T>} */
  const asThem = async (personId, fn) => {
    const c = await pool.connect();
    try { return await withPrincipal(c, { userId: personId, deviceId: null }, fn); }
    finally { c.release(); }
  };

  /** @param {Job} j */
  const stillMine = async (j) => !stopped
    && (await q(`select push_job_renew($1, $2, $3) as ok`, [j.notification_id, j.what, me]))[0]?.ok === true;

  /**
   * Written AS THE RECIPIENT, which makes it impossible to record a delivery to
   * somebody who could not read the notice: the insert re-enters the policy
   * that just answered yes. A token its device has disowned is retired.
   * @param {Job} j @param {Phone} d @param {Verdict} v
   */
  const record = async (j, d, v) => {
    const key = `${j.notification_id}:${j.what}:${d.token_id}`;
    unrecorded.set(key, v);
    for (let go = 1; ; go++) {
      try {
        await asThem(d.person_id, async (c) => {
          if (j.what === "push") {
            await c.query(
              `insert into notification_delivery (notification_id, token_id, person_id, payload_kind, state, detail)
               values ($1, $2, app_user_id(), 'pointer', $3, $4)
               on conflict (notification_id, token_id) do update
                 set state = excluded.state, detail = excluded.detail, payload_kind = excluded.payload_kind,
                     attempts = least(notification_delivery.attempts + 1, 100), attempted_at = now()
               -- A device already told is not told twice.
               where notification_delivery.state <> 'sent'`,
              [j.notification_id, d.token_id, v.ok ? "sent" : v.rejected ? "rejected" : "failed",
               v.ok ? null : String(v.detail ?? "error").slice(0, 100)]);
          } else if (v.ok) {
            await c.query(
              `update notification_delivery set detail = 'recalled ' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                where notification_id = $1 and token_id = $2 and state = 'sent'`, [j.notification_id, d.token_id]);
          }
          if (v.rejected) {
            await c.query(`update device_push_token set retired_at = now(), retired_reason = 'rejected'
                            where id = $1 and retired_at is null`, [d.token_id]);
          }
        });
        break;
      } catch (/** @type {any} */ e) {
        // Disabled, or no longer theirs, in the moment since: no record is theirs to write.
        if (e instanceof AuthError || e?.code === "42501") break;
        if (go === 3) throw e;
        await new Promise((r) => setTimeout(r, 200 * go));
      }
    }
    unrecorded.delete(key);
  };

  /** Is this phone still theirs, now? The list was read when the job began. @param {Phone} d */
  const stillTheirs = async (d) => {
    try {
      return await asThem(d.person_id, async (c) => (await c.query(
        `select 1 from device_push_token where token = $1 and person_id = app_user_id() and retired_at is null`, [d.token])).rows.length > 0);
    } catch (e) {
      if (e instanceof AuthError) return false;   // disabled meanwhile
      throw e;
    }
  };

  /**
   * The wire, outside any transaction, unless it already went. Null: the phone
   * was signed out since the job began, and was sent nothing.
   * @param {Job} j @param {Phone} d @param {any} payload
   */
  const send = async (j, d, payload) => {
    let v = unrecorded.get(`${j.notification_id}:${j.what}:${d.token_id}`);
    if (!v) {
      if (!(await stillTheirs(d))) return null;
      v = await transport_().send({ token: d.token, platform: d.platform, payload });
    }
    await record(j, d, v);
    return v;
  };
  const transport_ = () => /** @type {PushTransport} */ (transport);   // no lane runs without one

  /** A live notice's kind, urgency and expiry; nothing it says. @param {Job} j */
  const plain = async (j) => {
    const [p] = await q(`select kind, urgency, expires_at from push_notice_plain($1)`, [j.notification_id]);
    return p ? { id: j.notification_id, ...p } : null;
  };

  /**
   * One person's phones. Returns when to come back for them, if ever.
   * @param {Job} j @param {string} personId @param {Phone[]} phones
   * @returns {Promise<Date | null>}
   */
  const tell = async (j, personId, phones) => {
    let asked;
    try {
      asked = await asThem(personId, async (c) => {
        // THE QUESTION, asked as them, through the notice's own policy.
        const { rows: [n] } = await c.query(
          `select n.id, n.kind, n.urgency, n.subject_person_id, n.expires_at from notification n
            where n.id = $1 and n.retracted_at is null and (n.expires_at is null or n.expires_at > now())
              and not exists (select 1 from notification_read r where r.notification_id = n.id and r.person_id = app_user_id())`,
          [j.notification_id]);
        // A notice that only the second sign-in step hides still reaches the phone:
        // the pointer says nothing, and the app asks for the step (db/211).
        const { rows: [may] } = n ? { rows: [{ ok: true }] } : await c.query(
          `select notice_may_reach(app_user_id(), $1)
              and not exists (select 1 from notification_read r where r.notification_id = $1 and r.person_id = app_user_id()) as ok`,
          [j.notification_id]);
        if (!may.ok) return null;
        const { rows: tried } = await c.query(
          `select token_id, attempts, attempted_at from notification_delivery
            where notification_id = $1 and person_id = app_user_id() and state = 'failed'`, [j.notification_id]);
        return { n: n ?? null, tried, recipient: await recipientAs(c) };
      });
    } catch (e) {
      // A disabled account is nobody (db/85's app_session_begin() refuses it):
      // told nothing, like anybody else the notice is not for.
      if (e instanceof AuthError) return null;
      throw e;
    }
    if (!asked) return null;
    // Hidden from its reader, so its urgency is the server's to read. Nobody it
    // is about: a kind that needs the step is never one a preference mutes.
    const n = asked.n ?? await plain(j);
    if (!n) return null;
    const decision = pushDecision(n, asked.recipient, now());
    if (decision.action === "skip") return null;
    if (decision.action === "hold") return decision.until;

    /** @type {Date | null} */
    let next = null;
    const payload = buildPayload(n).message;
    for (const d of phones) {
      const before = asked.tried.find((/** @type {any} */ t) => t.token_id === d.token_id);
      const attempts = Number(before?.attempts ?? 0);
      if (attempts) {
        const due = retryAt(attempts, new Date(before.attempted_at));
        if (!due) continue;
        if (due.getTime() > Date.now()) { next = earlier(next, due); continue; }
      }
      const v = await send(j, d, payload);
      if (v && !v.ok && !v.rejected) next = earlier(next, retryAt(attempts + 1, new Date()));
    }
    return next;
  };

  /** Close it on their phones: nothing is shown, so nothing is asked but whose phone it is. @param {Job} j @param {Phone[]} phones */
  const recall = async (j, phones) => {
    let failed = false;
    for (const d of phones) {
      const v = await send(j, d, buildRecall(j.notification_id));
      if (v && !v.ok && !v.rejected) failed = true;
    }
    return failed;
  };

  /** @param {Job} j */
  const work = async (j) => {
    /** @type {Phone[]} */
    const phones = await q(j.what === "push" ? `select token_id, person_id, token, platform from push_candidates_for($1)`
                                             : `select token_id, person_id, token, platform from push_recall_candidates($1)`, [j.notification_id]);
    // Grouped per person: the question is asked once per person, not per phone.
    /** @type {Map<string, Phone[]>} */
    const people = new Map();
    for (const d of phones) people.set(d.person_id, [...(people.get(d.person_id) ?? []), d]);

    /** @type {Date | null} */
    let next = null;
    /** @type {string | null} */
    let trouble = null;
    for (const [personId, theirs] of people) {
      if (!(await stillMine(j))) return;        // another instance's, switched off, or no longer wanted
      try {
        if (j.what === "push") next = earlier(next, await tell(j, personId, theirs));
        else if (await recall(j, theirs)) trouble = "recall_failed";
      } catch (e) {
        // One person's fault is not everybody's silence. A database gone away
        // fails stillMine() for the next one, and the lease runs out.
        trouble = codeOf(e);
      }
    }
    if (trouble) next = earlier(next, retryAt(j.attempts + 1, new Date()));
    await q(`select push_job_settle($1, $2, $3, $4, $5)`, [j.notification_id, j.what, me, next, trouble]);
  };

  /** One at a time; a wake while it runs makes it look again. @param {boolean} high */
  const lane = (high) => {
    /** @type {Promise<void> | null} */
    let running = null;
    let again = false;
    const drain = async () => {
      do {
        again = false;
        for (;;) {
          if (stopped) return;
          const [job] = /** @type {Job[]} */ (await q(`select notification_id, what, attempts from push_job_claim($1, $2)`, [me, high]));
          if (!job) break;
          await work(job);
        }
      } while (again);
    };
    return () => {
      again = true;
      running ??= drain().catch((e) => log(`push delivery: a run stopped (${codeOf(e)}); it runs again within a minute`))
                         .finally(() => { running = null; });
      return running;
    };
  };
  const lanes = [lane(true), lane(false)];

  /** The setting said once, then whatever is due. */
  const run = async () => {
    if (stopped) return;
    try {
      if (!told) { await q(`select push_delivery($1)`, [on]); told = true; }
      if (on) await q(`select push_tokens_retire_stale()`);
    } catch (e) {
      log(`push delivery: the database did not answer (${codeOf(e)}); asked again within a minute`);
      return;
    }
    if (!on) return stop();
    if (transport) await Promise.all(lanes.map((go) => go()));
  };

  const timer = setInterval(run, pollMs);
  timer.unref?.();
  const listener = on && transport && listenUrl ? listen(listenUrl, () => { if (told) for (const go of lanes) go(); }) : null;
  const stop = () => { stopped = true; clearInterval(timer); listener?.close(); };
  return { first: run(), run, stop, listening: () => listener?.up() ?? false };
}

/**
 * LISTEN notification_push on a connection of its own, and wake the lanes.
 * Reconnects after a failure; the poll covers the gap.
 * @param {string} url @param {() => void} wake
 */
function listen(url, wake) {
  /** @type {pg.Client | null} */
  let client = null;
  let up = false, closed = false;
  /** @type {NodeJS.Timeout | null} */
  let timer = null;
  const retry = () => {
    up = false;
    if (closed || timer) return;
    timer = setTimeout(() => { timer = null; connect(); }, 5_000);
    timer.unref?.();
  };
  const connect = async () => {
    if (closed) return;
    const c = new pg.Client({ ...dbConfig(url), keepAlive: true });
    client = c;
    c.on("error", () => { c.end().catch(() => {}); retry(); });
    c.on("end", retry);
    c.on("notification", wake);
    try {
      await c.connect();
      await c.query("LISTEN notification_push");
      up = true;
      wake();
    } catch {
      c.end().catch(() => {});
      retry();
    }
  };
  connect();
  return {
    up: () => up,
    close: () => { closed = true; if (timer) clearTimeout(timer); up = false; client?.end().catch(() => {}); },
  };
}
