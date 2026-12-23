/**
 * SCRBRD — a person's phones, what a push may say, and the notices' own write
 * routes. Who receives one, and when, is the worker's (worker.mjs).
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { transportFromEnv } from "./fcm.mjs";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler, Pool } from "../api-types.mjs" */
/** @import { PushTransport } from "./fcm.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs):
// pg's carry a SQLSTATE `code`, this module's own carry an HTTP `status`.

/** @param {string} code @param {number} [status] @param {string} [detail]  the words a screen may show */
const err = (code, status = 400, detail = undefined) =>
  Object.assign(new Error(code), { status, ...(detail ? { detail } : {}) });

const PLATFORMS = ["web", "android", "ios"];
/** The longest registration token taken, and the most phones one person may have live. */
export const TOKEN_MAX = 4096, DEVICES_MAX = 10;

// ── THE CLOSURE (docs/design/NOTIFICATIONS.md D9, slice S2) ──
//
// People write posts; the system writes notices. A person's words become a
// `notice` only through news_post (POST /api/news), whose trigger writes the
// one notice row (db/91, D10); the database refuses the application a notice
// of its own. So the hand-written publish route and the manual push route
// are gone, said as 410 with the words a caller can act on. Pushing becomes
// the worker's, after commit, without a button (S3, worker.mjs).
/** @type {Readonly<Record<"publish" | "push", string>>} */
export const CLOSED = Object.freeze({
  publish: "Notices are not published here any more. Write a post (POST /api/news): its notice is written for you, to the people its side, school or league admits.",
  push: "Notices are not pushed by hand any more. A notice reaches phones by itself once it is published.",
});

/** The status for each reason notification_report() (db/91) refuses with. @type {Readonly<Record<string, number>>} */
const REPORT_STATUS = Object.freeze({ no_such_notice: 404, not_reportable: 422, already_reported: 409, not_permitted: 403 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The longest Google, Apple or a browser holds a push for a phone that is off: a weekend and a day. */
export const PUSH_TTL_S = 3 * 24 * 3600;

/**
 * What a notice says on a lock screen, which is: almost nothing.
 *
 * A push payload is handed to Google, cached on the device, and rendered
 * without anybody signing in. At a school gate on a Saturday the person
 * holding the phone is not reliably the parent, and a child's name and a
 * diagnosis on a lock screen has disclosed his medical information to a
 * bystander — one screen after every masking view in this codebase prevented
 * exactly that.
 *
 * So EVERY notice travels as a POINTER (docs/design/NOTIFICATIONS.md D6, D14):
 * a generic line and an id, with the content fetched through the governed
 * read when the app opens and the person is authenticated again. A second
 * branch used to send the full text of a row marked `is_public`; it is gone,
 * and `is_public` chooses nothing here whatever the row says.
 *
 * The pointer carries the id and NOTHING else of the notice — not its kind.
 * "You have a notice" is safe; "you have an INJURY notice" names the subject
 * matter, and a lock screen reading `injury` about a school a bystander can
 * see is most of the disclosure with none of the words.
 *
 * DATA ONLY: no `notification` block, so no words at all. The phone's own
 * worker holds the two fixed lines (apps/web/public/firebase-messaging-sw.js)
 * and shows one, once, for every push, which is also what an iPhone requires of
 * it. With a block, Firebase's worker shows the notice by itself and the app's
 * handler shows it again. `urgent` picks the line (D14); the priority beside it
 * is delivery metadata: a high notice wakes a dozing phone. `webpush` says the
 * same for the browsers, which read neither of the other two.
 *
 * Each also says how long a phone that is off may still be shown it: until the
 * notice expires, and never longer than PUSH_TTL_S. The notice itself waits in
 * the app.
 * @param {any} notice  a notification row, or its id, urgency and expires_at
 * @param {number} [nowMs]
 */
export function buildPayload(notice, nowMs = Date.now()) {
  const high = notice.urgency === "high";
  const left = notice.expires_at == null ? PUSH_TTL_S : Math.floor((new Date(notice.expires_at).getTime() - nowMs) / 1000);
  const ttl = Math.max(0, Math.min(PUSH_TTL_S, left));
  return {
    kind: "pointer",
    message: {
      data: { notificationId: String(notice.id), ...(high ? { urgent: "1" } : {}) },
      android: { priority: high ? "high" : "normal", ttl: `${ttl}s` },
      apns: { headers: { "apns-priority": high ? "10" : "5", "apns-expiration": String(Math.floor(nowMs / 1000) + ttl) } },
      webpush: { headers: { Urgency: high ? "high" : "normal", TTL: String(ttl) } },
    },
  };
}

/**
 * D19: a notice taken back after it was pushed. Data only, nothing to show:
 * the service worker closes the notification whose tag is this id. No TTL: held
 * as long as Google allows, so it outlasts the push it takes back.
 * @param {string} notificationId
 */
export const buildRecall = (notificationId) => ({ data: { notificationId: String(notificationId), recall: "1" } });

/**
 * A test and development transport that never leaves the building.
 *
 * Guarded on NODE_ENV exactly as the dev login is: a production deployment
 * that set this would be reporting sends that never happened, and a delivery
 * log of pretend attempts is worse than an empty one because it reads later as
 * evidence that a parent was told.
 *
 * It records what it was handed so a walk can assert that a restricted notice
 * travelled as a pointer — in memory, on the server, never in the database.
 */
/** @returns {PushTransport & { sent: unknown[] }} */
export function echoTransport() {
  /** @type {unknown[]} */
  const sent = [];
  return {
    name: "echo",
    sent,
    async send({ token, payload }) { sent.push({ token, payload }); return { ok: true }; },
  };
}

/**
 * The transport this process will use, or null when push is not configured.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {PushTransport | null}
 */
export function transportFor(env = process.env) {
  if (env.NODE_ENV !== "production" && env.PUSH_TRANSPORT === "echo") {
    // One instance per process, so a walk can read back what was sent. It
    // hangs off the function itself, which the checker cannot see from inside
    // the function it is assigned on — hence the alias.
    const self = /** @type {typeof transportFor & { _echo?: PushTransport }} */ (transportFor);
    if (!self._echo) self._echo = echoTransport();
    return self._echo;
  }
  return transportFromEnv(env);
}

/**
 * A person's own phones.
 *
 * No capability anywhere in this file, and that is the design: registering a
 * device is not an authorization act. It can only ever REDUCE what somebody
 * receives — a subscription narrows delivery and can never widen what a person
 * may know — so there is nothing here for a role to govern, and no
 * administrative path to enrol somebody else's phone.
 */
/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function deviceRoutes({ pool, secret }) {
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      if (e.code === "23514") return res.status(422).json({ error: "invalid_device", detail: e.message });
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };

  return {
    // POST /api/devices { token, platform, label? }
    register: handle(async (req) => {
      const b = req.body || {};
      const token = String(b.token ?? "").trim();
      if (token.length < 16 || token.length > TOKEN_MAX) throw err("token_invalid");
      if (!PLATFORMS.includes(b.platform)) throw err("platform_invalid");
      // His own words for it, for his own list: capped, and never sent on.
      const label = b.label == null || String(b.label).trim() === ""
        ? null : String(b.label).trim().slice(0, 60);

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client, principal) => {
        // Ten live at most, counted one registration at a time. This phone's
        // own earlier rows are about to be replaced, so they are not counted:
        // a phone already on is always registered again.
        await client.query(`select pg_advisory_xact_lock(hashtextextended('push-devices:' || app_user_id()::text, 0))`);
        const { rows: [others] } = await client.query(
          `select count(*)::int as n from device_push_token
            where person_id = app_user_id() and retired_at is null and token <> $1
              and not ($2 = 'web' and platform = 'web' and device_id is not distinct from $3)`,
          [token, b.platform, principal.deviceId ?? null]);
        if (others.n >= DEVICES_MAX) throw err("too_many_devices", 409);
        const { rows } = await client.query(
          // person_id and device_id come from the PRINCIPAL, never the body.
          // The same lesson as declared_by on an availability row: the person
          // who typed it is the person the platform can stand behind.
          `insert into device_push_token (person_id, token, platform, device_id, label)
           values (app_user_id(), $1, $2, $3, $4)
           -- Only ever my OWN live row: another person's registration of the
           -- same token has already been retired by the BEFORE INSERT trigger,
           -- so by the time the index is consulted there is nothing of theirs
           -- to collide with.
           on conflict (token) where retired_at is null do update
             set last_seen_at = now(), platform = excluded.platform,
                 device_id = excluded.device_id,
                 label = coalesce(excluded.label, device_push_token.label)
           returning id, platform, registered_at, last_seen_at`,
          [token, b.platform, principal.deviceId ?? null, label]);
        if (!rows.length) throw err("not_permitted", 403);
        // A refreshed token (D15): the same browser, so its earlier
        // registration is dead and would only be sent to twice. Bounded by the
        // table's policy to the caller's own rows, and by the session's device.
        if (principal.deviceId) {
          await client.query(
            `update device_push_token set retired_at = now(), retired_reason = 'replaced'
              where retired_at is null and platform = 'web' and $1 = 'web' and device_id = $2 and id <> $3`,
            [b.platform, principal.deviceId, rows[0].id]);
        }
        return { id: rows[0].id, platform: rows[0].platform,
                 registeredAt: rows[0].registered_at, lastSeenAt: rows[0].last_seen_at };
      });
    }),

    // POST /api/devices/retire { token } | { id }
    //
    // TWO WAYS IN, because there are two situations and only one of them has a
    // token to hand. A phone signing itself out knows its own registration
    // token. A person whose phone was LOST OR STOLEN is on a different device
    // and has only the row in their settings list — and without an id path
    // that phone keeps receiving the school's alerts until the token happens
    // to be rejected by FCM. Which is exactly the situation a retire button
    // exists for.
    //
    // Both are safe for the same reason: the UPDATE is bounded by the table's
    // policy (person_id = app_user_id()), so neither form can reach a
    // registration that is not the caller's own. The id is not a capability.
    retire: handle(async (req) => {
      const token = String(req.body?.token ?? "").trim();
      const id = String(req.body?.id ?? "").trim();
      if (!token && !id) throw err("token_or_id_required");
      if (token && id) throw err("name_the_device_once");
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        // Retired, not deleted — this database grants no DELETE anywhere, and
        // the row saying a device was registered and then signed out is the
        // only record that a registration happened.
        const { rowCount } = await client.query(
          `update device_push_token
              set retired_at = now(), retired_reason = 'signed_out'
            where retired_at is null
              and ($1::text is null or token = $1)
              and ($2::uuid is null or id = $2)`,
          [token || null, id || null]);
        // Not an error when nothing matched. A sign-out on a phone whose
        // registration somebody already retired is a successful sign-out, and
        // saying "no such device" would answer whether one exists to whoever
        // asked — which for the id form would be a way to probe other
        // people's registrations one uuid at a time.
        return { retired: rowCount };
      });
    }),
  };
}

/**
 * What is left of the notices' own write routes: two closed doors, and the
 * one-tap report (D11, CSA SG-9 rule 4).
 *
 * The report decides nothing here. notification_report() (db/91) asks the
 * notice's own policy whether the caller may read it, refuses a second
 * report of the same notice by the same person, writes the DSOs' notice
 * (naming nobody) and the record of who reported it, and answers `unheld`
 * when the school has no DSO, so the screen can say to tell the school.
 * The answer carries no id and no name: a reporter is told it was taken.
 */
/**
 * @param {{ pool: Pool, secret: string }} deps
 * @returns {Record<string, Handler>}
 */
export function notificationRoutes({ pool, secret }) {
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error"),
                                ...(e.status && e.detail ? { detail: e.detail } : {}) });
    }
  };
  /** @param {"publish" | "push"} door @returns {Handler} */
  const closed = (door) => async (_req, res) => { res.status(410).json({ error: "gone", detail: CLOSED[door] }); };

  return {
    // POST /api/notifications — closed (D9). 410 whoever asks and whatever
    // the body: nothing is read, no connection is taken.
    publish: closed("publish"),

    // POST /api/notifications/:id/push — closed (D9; the worker pushes after commit).
    push: closed("push"),

    // POST /api/notifications/:id/report — one tap, no body.
    report: handle(async (req) => {
      const id = String(req.params?.id ?? "").toLowerCase();
      // Not a uuid: the same answer as a notice that is not there.
      if (!UUID.test(id)) throw err("no_such_notice", 404);
      const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
        (await client.query(`select ok, reason, unheld from notification_report($1)`, [id])).rows[0]);
      if (!r?.ok) {
        const reason = r?.reason ?? "refused";
        throw err(reason, REPORT_STATUS[reason] ?? 409);
      }
      return { reported: true, unheld: !!r.unheld };
    }),
  };
}
