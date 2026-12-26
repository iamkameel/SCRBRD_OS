/**
 * SCRBRD — sending the emails db/214 has waiting (docs/design/NOTIFICATIONS.md §5.3).
 *
 * The push worker's rule holds here too: a queued notice is not permission.
 * For each person with something due, each of her notices is asked for AS HER,
 * through its own policy, just before the email is written; what she may not
 * read, has read or has switched off is forgotten (push-decision.mjs, the same
 * decision as a phone's). What is left goes in ONE email.
 *
 * One person at a time, once a minute. A fault that is everybody's (Postmark
 * down, a key refused) stops the round and waits 1, 5, 30, 120 then 480
 * minutes; one that is this email's own is tried five times more at the same
 * waits. Nothing older than three days is sent (db/214).
 *
 * FIRST-AIDERS GO FIRST (db/243): the day before a match and that morning, an
 * email of their own, worked out by the database as it is asked and written
 * down as sent before it leaves. One refused for its address is told another way
 * and holds up nobody; one the whole service did not take waits as every email
 * does, three times at the most (db/243).
 *
 * Logged: a code, never a person, an address or a notice.
 */
import { randomUUID } from "node:crypto";
import { withPrincipal, AuthError } from "../auth/auth.mjs";
import { emailFor, firstAiderEmail } from "./email.mjs";
import { pushDecision, recipientAs } from "./push-decision.mjs";
import { BACKOFF_MS, POLL_MS, retryAt } from "./worker.mjs";
/** @import { Pool, Db } from "../api-types.mjs" */
/** @import { EmailSettings } from "./email.mjs" */

const codeOf = (/** @type {any} */ e) => (typeof e?.code === "string" && /^[A-Za-z0-9_]{1,60}$/.test(e.code) ? e.code : "error");

/**
 * @param {{ pool: Pool, email: EmailSettings, pollMs?: number, now?: () => Date, log?: (m: string) => void }} o
 */
export function startEmailWorker({ pool, email, pollMs = POLL_MS, now = () => new Date(), log = (m) => console.warn(m) }) {
  const on = email.state === "on" && Boolean(email.transport);
  let stopped = false, told = false, faults = 0, quietUntil = 0;
  /** @type {Promise<void> | null} */
  let running = null;

  /** @param {string} sql @param {unknown[]} [params] */
  const q = async (sql, params = []) => (await pool.query(sql, params)).rows;
  /** @template T @param {string} personId @param {(c: Db) => Promise<T>} fn @returns {Promise<T>} */
  const asThem = async (personId, fn) => {
    const c = await pool.connect();
    try { return await withPrincipal(c, { userId: personId, deviceId: null }, fn); }
    finally { c.release(); }
  };

  /**
   * What she has waiting, asked as her: to send, to forget, to hold until.
   * @param {string} personId @param {string[]} ids
   */
  const sort = async (personId, ids) => {
    /** @type {string[]} */
    const send = [];
    /** @type {string[]} */
    const held = [];
    /** @type {Date | null} */
    let until = null;
    const asked = await asThem(personId, async (c) => {
      // Hers, and unread. A notice only the second sign-in step hides is hers
      // still (db/211): the email says nothing, and the app asks for the step.
      const { rows } = await c.query(
        `select w.id, n.kind, n.urgency, n.subject_person_id, n.id is null as hidden
           from unnest($1::uuid[]) w(id) left join notification n on n.id = w.id
          where notice_may_reach(app_user_id(), w.id)
            and not exists (select 1 from notification_read r where r.notification_id = w.id and r.person_id = app_user_id())`, [ids]);
      return { rows, recipient: await recipientAs(c) };
    }).catch((e) => { if (e instanceof AuthError) return null; throw e; });   // disabled: nobody
    for (const n of asked?.rows ?? []) {
      const plain = n.hidden ? (await q(`select kind, urgency from push_notice_plain($1)`, [n.id]))[0] : n;
      if (!plain) continue;
      const d = pushDecision({ ...n, kind: plain.kind, urgency: plain.urgency }, /** @type {any} */ (asked).recipient, now());
      if (d.action === "send") send.push(n.id);
      else if (d.action === "hold") { held.push(n.id); until = d.until; }
    }
    return { send, held, until, forget: ids.filter((id) => !send.includes(id) && !held.includes(id)) };
  };

  /** One person. False: stop the round, nobody's would go. @param {string} personId @param {number} attempts @param {string} run */
  const write = async (personId, attempts, run) => {
    /** @param {string} outcome @param {string | null} [code] @param {Date | null} [again] */
    const settle = (outcome, code = null, again = null) => q(`select email_settle($1, $2, $3, $4, $5)`, [personId, run, outcome, code, again]);
    let took;
    try {
      const ids = (await q(`select id from email_waiting($1, $2) w(id)`, [personId, run])).map((r) => r.id);
      const s = await sort(personId, ids);
      if (s.forget.length) await q(`select email_forget($1, $2, $3)`, [personId, run, s.forget]);
      if (s.held.length) await q(`select email_hold($1, $2, $3, $4)`, [personId, run, s.held, s.until]);
      took = s.send.length && !stopped ? (await q(`select * from email_take($1, $2, $3)`, [personId, run, s.send]))[0] : null;
    } catch (e) {
      // Before the wire: nothing has gone, and nobody else waits behind her.
      await settle("refused", codeOf(e), retryAt(attempts + 1, new Date()));
      return true;
    }
    if (!took) { await settle("none"); return true; }

    const v = await /** @type {NonNullable<EmailSettings["transport"]>} */ (email.transport).send({ to: took.address,
      ...emailFor({ origin: email.origin, schools: took.schools, urgent: took.urgent, soon: took.soon, latest: took.latest, stop: took.stop_token }) });
    if (v.outcome === "unavailable") {
      await settle("unavailable", v.code);
      wait(v.code);
      return false;
    }
    faults = 0;
    if (v.outcome === "refused") await settle("refused", v.code, retryAt(attempts + 1, new Date()));
    else {
      if (v.outcome === "bad_address") await q(`select email_address_failed($1, 'bounced')`, [took.address]);
      await settle("sent", v.code ?? null);
    }
    return true;
  };

  /** Postmark took none, for a fault that is everybody's: wait. @param {string | undefined} code */
  const wait = (code) => {
    const ms = BACKOFF_MS[Math.min(faults++, BACKOFF_MS.length - 1)];
    quietUntil = Date.now() + ms;
    log(`email: Postmark did not take one (${code}); tried again in ${ms / 60_000} min`);
  };

  /** Whoever is a match's first-aider tomorrow or today. False: stop the round, nobody's would go. */
  const remindFirstAiders = async () => {
    for (;;) {
      if (stopped) return false;
      const [r] = await q(`select id, address, facts from first_aid_email_next()`);
      if (!r) return true;
      const v = await /** @type {NonNullable<EmailSettings["transport"]>} */ (email.transport).send({ to: r.address, ...firstAiderEmail({ origin: email.origin, address: r.address, facts: r.facts }) });
      await q(`select first_aid_email_settle($1, $2)`, [r.id, v.outcome]);
      if (v.outcome === "unavailable") { wait(v.code); return false; }
      if (v.outcome === "refused") log(`email: a first-aider's was refused (${v.code}); they are told another way`);
      faults = 0;
    }
  };

  const round = async () => {
    if (!told) { await q(`select email_delivery($1)`, [on]); told = true; }
    if (!on) return stop();
    if (Date.now() < quietUntil) return;
    // Whatever goes wrong with theirs in the database, everybody else's still goes.
    if (!(await remindFirstAiders().catch((e) => { log(`email: the first-aiders' reminders stopped (${codeOf(e)}); they run again within a minute`); return true; }))) return;
    for (let n = 1; n > 0;) n = (await q(`select email_fan_out() as n`))[0].n;
    for (;;) {
      if (stopped) return;
      const run = randomUUID();
      const [p] = await q(`select person_id, attempts from email_claim($1)`, [run]);
      if (!p || !(await write(p.person_id, Number(p.attempts), run))) return;
    }
  };
  const run = () => {
    if (stopped) return Promise.resolve();
    running ??= round().catch((e) => log(`email: a round stopped (${codeOf(e)}); it runs again within a minute`)).finally(() => { running = null; });
    return running;
  };

  const timer = setInterval(run, pollMs);
  timer.unref?.();
  const stop = () => { stopped = true; clearInterval(timer); };
  return { first: run(), run, stop };
}
