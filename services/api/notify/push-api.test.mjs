#!/usr/bin/env node
/**
 * The closed routes, the report and the pointer: notifications slices S0, S2
 * and S3 (docs/design/NOTIFICATIONS.md D6, D9, D11, D14, D19), with no
 * database. An expired notice is the worker's to drop: tools/smoke-push.mjs.
 *
 * The two closed routes answer 410 before a connection is taken, so a pool
 * that throws when touched proves it. Where the work reaches the database, a
 * fake client answers the statements push-api.mjs sends, and records them.
 * tools/smoke-push.mjs and
 * db/99 §70 walk the same rules against a real database.
 *
 *   node services/api/notify/push-api.test.mjs
 */
import { readFileSync } from "node:fs";
import { buildPayload, buildRecall, notificationRoutes, CLOSED, PUSH_TTL_S } from "./push-api.mjs";
import { SUBJECT_KINDS } from "@scrbrd/policy/notifications";
import { signToken } from "../auth/auth.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c */
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const SECRET = "push-api-test-secret";
const USER = "00000000-0000-4000-8000-000000000001";
const SESSION = "00000000-0000-4000-8000-0000000000aa";
const BEARER = `Bearer ${signToken({ userId: USER, deviceId: "test-device", sessionId: SESSION, epoch: 0 }, SECRET)}`;
const SCHOOL = "11111111-1111-1111-1111-111111111111";
const NOTICE = "22222222-2222-4222-8222-222222222222";

/** A pool that fails the test if anything takes a connection from it. */
const untouchable = {
  touched: false,
  async connect() { this.touched = true; throw new Error("the pool was touched"); },
  async query() { this.touched = true; throw new Error("the pool was touched"); },
};

/**
 * A pool whose one client answers what push-api.mjs asks, and keeps a list.
 * @param {{ report?: any }} o
 */
function fakePool({ report = null } = {}) {
  /** @type {{ sql: string, params: any[] }[]} */
  const asked = [];
  const client = {
    async query(/** @type {string} */ sql, /** @type {any[]} */ params = []) {
      asked.push({ sql, params });
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql.trim())) return { rows: [] };
      if (sql.includes("app_session_begin")) return { rows: [{}] };
      if (sql.includes("notification_report(")) return { rows: report ? [report] : [] };
      throw new Error("unexpected statement: " + sql.slice(0, 60));
    },
    release() {},
  };
  return { asked, async connect() { return client; }, async query() { throw new Error("pool.query"); } };
}

/** Run a handler as the server would, and keep what it answered. */
async function call(/** @type {any} */ handler, /** @type {any} */ body, headers = {}, params = {}) {
  const out = { status: 200, body: /** @type {any} */ (null) };
  const res = {
    status(/** @type {number} */ s) { out.status = s; return res; },
    json(/** @type {any} */ b) { out.body = b; return res; },
  };
  await handler({ body, headers, params }, res);
  return out;
}

const good = (/** @type {Record<string, unknown>} */ extra = {}) => ({
  schoolId: SCHOOL, scopeLevel: "school", kind: "notice",
  title: "Nets moved", body: "Nets are on the B field this week.", ...extra });

group("A. Every push is a pointer (D6, D14)");
{
  // A row marked public, with words that would be a disclosure on a lock
  // screen. The old builder sent these in full; the column now chooses nothing.
  const row = { id: NOTICE, is_public: true, kind: "injury", urgency: "medium",
                title: "Player update", body: "A hamstring strain, grade 2." };
  const at = Date.parse("2026-12-23T10:00:00Z");
  const p = buildPayload(row, at);
  const wire = JSON.stringify(p.message);
  ok("a public row travels as a pointer", p.kind === "pointer");
  ok("...with no words at all: the phone shows its own, once (D14)", !("notification" in p.message) && !/notification"|"title"|"body"/.test(wire));
  ok("...a high one saying only that it is urgent", JSON.stringify(buildPayload({ ...row, urgency: "high" }, at).message.data) === JSON.stringify({ notificationId: NOTICE, urgent: "1" }));
  ok("...not the notice's title", !wire.includes("Player update"));
  ok("...nor its body", !wire.includes("hamstring"));
  ok("...nor its kind", !wire.includes("injury"));
  ok("...nor its urgency", !wire.includes("medium"));
  ok("...only the id to fetch it with",
     Object.keys(p.message.data).join() === "notificationId" && p.message.data.notificationId === NOTICE);
  ok("a restricted row is the same pointer",
     JSON.stringify(buildPayload({ ...row, is_public: false }, at)) === JSON.stringify(p));
  // How long a phone that is off may still be shown it, on every platform.
  const held = (/** @type {any} */ expires_at) => {
    const m = buildPayload({ ...row, expires_at }, at).message;
    return [m.android.ttl, m.webpush.headers.TTL, Number(m.apns.headers["apns-expiration"]) - at / 1000].join();
  };
  ok("no longer than the notice lives", held(new Date(at + 90 * 60_000)) === "5400s,5400,5400" && held("2026-12-23T11:30:00Z") === "5400s,5400,5400");
  ok("...nor than three days", held(new Date(at + 60 * 24 * 3600_000)) === `${PUSH_TTL_S}s,${PUSH_TTL_S},${PUSH_TTL_S}` && PUSH_TTL_S === 259_200);
  ok("...which is a notice with no expiry's too", held(null) === held(new Date(at + 60 * 24 * 3600_000)) && held(undefined) === held(null));
  ok("one expiring as it is sent is shown now or never", held(new Date(at - 1)) === "0s,0,0");
  ok("the id travels as a string", buildPayload({ id: 42 }).message.data.notificationId === "42");
}

group("A2. A withdrawn notice, and the one that says so, are the same pointer (db/113, D18, D19)");
{
  // The rows db/113's void writes, as db/99 §90 reads them: the boy's fifty,
  // retracted, and the "withdrawn" notice whose body quotes the fifty's title
  // (to the same readers, in the app). Neither puts his name on a lock screen.
  const fifty = { id: NOTICE, kind: "recognition", urgency: "low", title: "Fifty for D Erasmus",
                  body: "Fifty (52) against Kearsney.", retracted_at: "2026-10-31T10:12:00Z", retraction_kind: "correction" };
  const withdrawal = { id: "40170000-0000-0000-0000-0000000000a2", kind: "recognition", urgency: "low", retracts_id: NOTICE,
                       title: "A notice was withdrawn", body: "'Fifty for D Erasmus' was withdrawn after the scorecard was corrected." };
  const breach = { id: "40170000-0000-0000-0000-0000000000a3", kind: "welfare", urgency: "medium", retracts_id: NOTICE,
                   title: "A notice was withdrawn", body: "'Bowling directive exceeded' was withdrawn after the scorecard was corrected." };
  /** @type {Array<[string, { id: string }]>} */
  const rows = [["the withdrawn fifty", fifty], ["the withdrawal", withdrawal], ["a breach's withdrawal", breach]];
  for (const [what, row] of rows) {
    const p = buildPayload(row);
    const wire = JSON.stringify(p);
    ok(`${what} travels as the pointer, and nothing else`, p.kind === "pointer"
       && !("notification" in p.message)
       && Object.keys(p.message.data).join() === "notificationId" && p.message.data.notificationId === row.id);
    ok(`...with no child's name, no word of the notice, and no "withdrawn"`,
       !/Erasmus|Fifty|withdrawn|corrected|Bowling|recognition|welfare|retract/i.test(wire));
  }
}

group("B. The publish and push routes are closed, before any connection (D9)");
{
  const routes = notificationRoutes({ pool: /** @type {any} */ (untouchable), secret: SECRET });
  // What the S0 lock let through, and what it refused: all of it is 410 now.
  const bodies = [good(), good({ urgency: "medium" }), good({ kind: "injury" }), good({ isPublic: true }),
                  good({ subjectPersonId: NOTICE }), {}, null];
  for (const b of bodies) {
    for (const headers of [{ authorization: BEARER }, {}]) {
      const r = await call(routes.publish, b, headers);
      ok(`publish ${JSON.stringify(b)?.slice(0, 40)} ${headers.authorization ? "signed in" : "signed out"} is 410`,
         r.status === 410 && r.body?.error === "gone");
    }
  }
  const pub = await call(routes.publish, good(), { authorization: BEARER });
  ok("...saying where a person's words go now", pub.body?.detail === CLOSED.publish && /POST \/api\/news/.test(pub.body.detail));
  const push = await call(routes.push, undefined, { authorization: BEARER }, { id: NOTICE });
  ok("pushing by hand is 410", push.status === 410 && push.body?.error === "gone");
  ok("...in words", push.body?.detail === CLOSED.push && push.body.detail.length > 20);
  ok("...signed out too", (await call(routes.push, undefined, {}, { id: NOTICE })).status === 410);
  ok("neither took a connection", untouchable.touched === false);
}

group("C. Reporting a notice (D11)");
{
  const routes = notificationRoutes({ pool: /** @type {any} */ (untouchable), secret: SECRET });
  const notUuid = await call(routes.report, undefined, { authorization: BEARER }, { id: "not-a-notice" });
  ok("an id that is no uuid is no notice", notUuid.status === 404 && notUuid.body?.error === "no_such_notice");
  const anon = await call(routes.report, undefined, {}, { id: NOTICE });
  ok("an unsigned caller is refused for the token", anon.status === 401 && anon.body?.error === "missing_token");
  ok("...and neither took a connection", untouchable.touched === false);

  const taken = fakePool({ report: { ok: true, reason: null, unheld: false } });
  const r = await call(notificationRoutes({ pool: /** @type {any} */ (taken), secret: SECRET }).report,
                       { reason: "ignored", personId: USER }, { authorization: BEARER }, { id: NOTICE.toUpperCase() });
  ok("a report is taken", r.status === 200 && r.body?.reported === true && r.body?.unheld === false);
  ok("...and says nothing else: no id, no name", Object.keys(r.body).sort().join() === "reported,unheld");
  const asked = taken.asked.find((a) => a.sql.includes("notification_report("));
  ok("the database is asked, with the notice's id and nothing from the body",
     !!asked && asked.params.length === 1 && asked.params[0] === NOTICE);
  ok("...as the caller, in a transaction", taken.asked.some((a) => a.sql.includes("app_session_begin")) && taken.asked.some((a) => a.sql.trim() === "COMMIT"));

  const unheld = fakePool({ report: { ok: true, reason: null, unheld: true } });
  const u = await call(notificationRoutes({ pool: /** @type {any} */ (unheld), secret: SECRET }).report,
                       undefined, { authorization: BEARER }, { id: NOTICE });
  ok("a school with no DSO is said to be unheld", u.status === 200 && u.body?.unheld === true);

  for (const [reason, status] of /** @type {[string, number][]} */ ([["no_such_notice", 404], ["not_reportable", 422],
                                                                     ["already_reported", 409], ["not_permitted", 403]])) {
    const pool = fakePool({ report: { ok: false, reason, unheld: null } });
    const x = await call(notificationRoutes({ pool: /** @type {any} */ (pool), secret: SECRET }).report,
                         undefined, { authorization: BEARER }, { id: NOTICE });
    ok(`${reason} is ${status}`, x.status === status && x.body?.error === reason);
  }
}

group("D. The shared list (D1, D5)");
{
  ok("welfare and news are subject kinds", SUBJECT_KINDS.includes("welfare") && SUBJECT_KINDS.includes("news"));
  // The CHECK db/89 re-added is what the database holds now
  // (packages/policy/test/notifications.test.mjs holds the two equal).
  const sql = readFileSync(new URL("../../../db/89_notification_contract.sql", import.meta.url), "utf8");
  const m = sql.match(/notification_subject_kind_known\s+CHECK \(subject_kind IN \(([^)]*)\)\)/);
  const stored = m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
  ok("db/89's CHECK was found", stored.length > 0);
  ok("...and the route's list is the database's", stored.sort().join() === [...SUBJECT_KINDS].sort().join());
}

group("E. The whole payload, byte for byte (D14, D19)");
{
  // A row with a name in every field a row has, and some it has not. Nothing
  // of it may travel but the id.
  const NAMES = Object.fromEntries(["title", "body", "kind", "team_code", "scope_level", "school_id", "subject_kind", "subject_id",
    "subject_person_id", "recipient_id", "required_capability", "published_by", "retracts_id", "player_name", "detail"]
    .map((k) => [k, "R Pillay"]));
  const wire = (/** @type {string} */ urgency) => JSON.stringify(buildPayload({ ...NAMES, urgency, id: NOTICE }, 1_000_000).message);
  const said = (/** @type {string} */ urgent, /** @type {string} */ p, /** @type {string} */ n) =>
    `{"data":{"notificationId":"${NOTICE}"${urgent}},`
    + `"android":{"priority":"${p}","ttl":"259200s"},"apns":{"headers":{"apns-priority":"${n}","apns-expiration":"260200"}},"webpush":{"headers":{"Urgency":"${p}","TTL":"259200"}}}`;
  ok("medium", wire("medium") === said("", "normal", "5"));
  ok("high", wire("high") === said(',"urgent":"1"', "high", "10"));
  ok("an urgency nobody has heard of is the ordinary line, not the urgent one", wire("R Pillay") === wire("medium"));
  ok("a recall is the id and the word, with nothing to show",
     JSON.stringify(buildRecall(NOTICE)) === `{"data":{"notificationId":"${NOTICE}","recall":"1"}}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
