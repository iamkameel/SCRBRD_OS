#!/usr/bin/env node
/**
 * Getting a notice onto a phone without re-deciding who may have it.
 *
 * db/202 queues a job beside each medium or high notice; the worker
 * (services/api/notify/worker.mjs) sends it. The server here runs with
 * PUSH_DELIVERY unset; the workers are this walk's own, in this process, on the
 * application's role and through the echo transport, so it can read what went
 * on the wire. tools/smoke-end-role.mjs is the server's own worker, end to end.
 *
 *   1. A CACHED NOTIFICATION IS NOT PERMISSION. The worker asks the notice's
 *      own policy, per person, as that person, at send time. A role withdrawn
 *      an hour ago means the phone stays silent.
 *   2. REGISTERING A DEVICE GRANTS NOTHING. A subscription can only reduce
 *      what somebody receives; it can never widen what they may know.
 *   3. WHAT TRAVELS IS AS LITTLE AS POSSIBLE. Every notice is a pointer and
 *      an id, a row marked public included (NOTIFICATIONS.md D6, D14).
 *   4. A PHONE THAT CHANGES HANDS stops receiving the last person's alerts.
 *   5. NOBODY ENROLS SOMEBODY ELSE'S PHONE, and nobody reads their list.
 *   6. PEOPLE WRITE POSTS; THE SYSTEM WRITES NOTICES (D9, D10, slice S2). A
 *      person publishes through POST /api/news, and the post's trigger
 *      (db/91) writes its one notice; POST /api/notifications and the manual
 *      push are closed (410). A notice about a child is the system's to
 *      write, so this walk writes those rows directly, as notify_injury()
 *      does.
 *   7. AN EXPIRED, WITHDRAWN OR ALREADY READ NOTICE IS NOT SENT, and one
 *      withdrawn after it was is recalled.
 *   8. A POST WITHDRAWN TAKES ITS NOTICE BACK, AND ANY READER MAY REPORT ONE
 *      (D11), once.
 *   9. TWO WORKERS SEND ONCE; a dropped connection loses nothing; a failure
 *      is retried and a dead phone retired.
 *  10. OFF, NOTHING IS QUEUED, and switching on releases nothing older.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-push.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { buildPayload, buildRecall, echoTransport, PUSH_TTL_S } from "../services/api/notify/push-api.mjs";
import { startPushWorker } from "../services/api/notify/worker.mjs";
import { quietHoursEnd } from "../services/api/notify/push-decision.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8845);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";
const CHILD = "aaaaaaaa-0000-0000-0000-000000000005";   // R Pillay, 1XI

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-push-secret",
         // The transport that never leaves the building. Guarded on NODE_ENV
         // in transportFor(), exactly as the dev login is.
         PUSH_TRANSPORT: "echo", PUSH_DELIVERY: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));

const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email, device = `device-${email.split("@")[0]}`) => (await api("/api/auth/dev-login", {
  method: "POST", body: { email, deviceId: device } })).body?.token;

const register = (token, tok, extra = {}) =>
  api("/api/devices", { method: "POST", token: tok,
                        body: { token, platform: "web", ...extra } });
const retire = (token, tok) =>
  api("/api/devices/retire", { method: "POST", token: tok, body: { token } });
const retireById = (id, tok) =>
  api("/api/devices/retire", { method: "POST", token: tok, body: { id } });
// A person's words: a post, through the newsfeed (D9). Its notice is the
// trigger's (db/91); noticeOf() finds it as the owner.
const post = (tok, body) => api("/api/news", { method: "POST", token: tok, body });
const noticeOf = async (postId) => (await q(
  `select id from notification
    where kind = 'notice' and subject_kind = 'news' and subject_id = $1 and retracts_id is null`, [postId]))[0]?.id ?? null;
// Post, and hand back the notice the post wrote: { status, post, id }.
const publish = async (tok, body) => {
  const r = await post(tok, body);
  return { status: r.status, body: r.body, id: r.status === 200 ? await noticeOf(r.body.id) : null };
};
// The two closed doors (D9): answered 410 whatever they are sent.
const oldPublish = (tok, body) => api("/api/notifications", { method: "POST", token: tok, body });
const oldPush = (id, tok) => api(`/api/notifications/${id}/push`, { method: "POST", token: tok });
// The worker, driven by hand: no LISTEN and an hour's poll, so nothing is sent
// but when deliver() says. Its clock is tomorrow's noon in Johannesburg, so a
// walk run at night does not meet the pupils' quiet hours by accident.
const TOMORROW = new Date(Date.now() + 24 * 3600_000).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
const sast = (time) => new Date(`${TOMORROW}T${time}:00+02:00`);
let clock = sast("12:00");
const logged = [];
const workerOn = (transport, extra = {}) => startPushWorker({ pool: appPool, transport, on: true, pollMs: 3600_000,
  now: () => clock, log: (m) => logged.push(m), ...extra });
const wire = echoTransport();
let worker = null;
/** Run the worker until nothing is due; what went on the wire, for one notice or for all. */
const deliver = async (id = null) => {
  const from = wire.sent.length;
  await worker.run();
  return wire.sent.slice(from).filter((s) => !id || s.payload.data.notificationId === id);
};
const job = async (id, what = "push") => (await q(
  `select state, attempts, due_at, claimed_by, last_error from notification_push_job where notification_id = $1 and what = $2`, [id, what]))[0];
const dueNow = (id) => q(`update notification_push_job set due_at = now(), claimed_at = null, claimed_by = null where notification_id = $1 and state = 'queued'`, [id]);
const report = (id, tok) => api(`/api/notifications/${id}/report`, { method: "POST", token: tok, body: {} });
const myDevices = async (tok) => (await api("/api/read/my_devices", { token: tok })).body?.rows ?? [];

const pool = new pg.Pool({ connectionString: DB });
// The worker runs as the API does: the application role, under RLS. As the
// owner every row is everybody's, and the per-person question answers yes.
const appPool = new pg.Pool({ connectionString: appUrl() });
appPool.on("error", () => {});                              // connections this walk drops on purpose
appPool.on("connect", (c) => c.on("error", () => {}));
const q = async (t, p) => (await pool.query(t, p)).rows;

/**
 * One statement under a person's own policies, rolled back.
 *
 * SET LOCAL ROLE is the load-bearing line: the migration role OWNS these
 * tables, and row-level security does not apply to a table's owner, so the
 * same statement run without it proves nothing at all.
 */
async function asPerson(personId, sql, params = []) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE scrbrd_app");
    await c.query("SELECT set_config('app.user_id', $1, true)", [personId]);
    const r = await c.query(sql, params);
    await c.query("ROLLBACK");
    return { ok: true, rows: r.rows, count: r.rowCount };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    return { ok: false, code: e.code, message: e.message };
  } finally { c.release(); }
}
/**
 * A restricted notice, written as the system writes one (notify_injury(),
 * db/08) — the publish route no longer takes a capability or a child (D12).
 */
const systemNotice = async (publisherEmail, { title, body, requiredCapability, subjectPersonId,
                                              kind = "injury", subjectKind = "injury", expiresAt = null }) =>
  (await q(`insert into notification
              (school_id, scope_level, kind, urgency, title, body, required_capability,
               subject_kind, subject_person_id, published_by, expires_at)
            values ($1, 'school', $2, 'medium', $3, $4, $5, $6, $7,
                    (select id from app_user where email = $8), $9)
            returning id`,
           [HIL, kind, title, body, requiredCapability, subjectKind, subjectPersonId,
            publisherEmail, expiresAt]))[0];
/** A medium notice to the whole school, from the system: everybody with news.read. */
const schoolNotice = async (title = "Fixtures", urgency = "medium") => (await q(
  `insert into notification (school_id, scope_level, kind, urgency, title, body)
   values ($1, 'school', 'fixture', $2, $3, 'All age groups at home on Saturday.') returning id`, [HIL, urgency, title]))[0].id;
/** Is this, to the byte, the pointer to that notice, built within the last minute? */
const isPointer = (payload, notice) => {
  const at = (Number(payload.apns?.headers?.["apns-expiration"]) - PUSH_TTL_S) * 1000;
  return Math.abs(Date.now() - at) < 60_000 && JSON.stringify(payload) === JSON.stringify(buildPayload(notice, at).message);
};
const deliveries = (noticeId) => q(
  `select d.payload_kind, d.state, d.attempts, u.email
     from notification_delivery d join app_user u on u.id = d.person_id
    where d.notification_id = $1 order by u.email`, [noticeId]);

// Long enough to pass the token CHECK, and distinguishable BY ITS LAST SIX
// CHARACTERS — the padding goes in the middle, because token_tail is the tail
// and a first draft that padded the end gave every device the same one, which
// made an assertion about telling two people's devices apart pass by accident.
const tk = (who) => `fcm-token-${"x".repeat(20)}-${who.padStart(6, ".")}`;

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // Off is the default, said plainly, whatever transport there is.
  const health = (await api("/api/health")).body;
  ok("the server says push is off", health?.push === "off", health?.push);
  const before202 = await schoolNotice("Written while delivery is off");
  ok("a notice written while delivery is off has no job", await job(before202) === undefined);
  worker = workerOn(wire);
  await worker.first;
  ok("switching delivery on releases nothing older", wire.sent.length === 0 && await job(before202) === undefined);

  const coach   = await login("coach@example.invalid");     // 1XI, medical.status.read
  const head    = await login("sarah@example.invalid");     // directorofsport: news.publish.school
  const parent  = await login("parent@example.invalid");    // guardian of R Pillay
  const watcher = await login("watcher@example.invalid");   // spectator: news.read only
  const medic   = await login("medical@example.invalid");   // medical, no news.publish

  const idOf = async (email) => (await q(`select id from app_user where email = $1`, [email]))[0].id;

  group("A phone registers itself, and nobody else's");
  {
    const r = await register(tk("coach"), coach);
    ok("a person can register their own device", r.status === 200);
    ok("...and gets the registration back", !!r.body?.id);
    const row = (await q(`select person_id, device_id, platform from device_push_token
                           where token = $1`, [tk("coach")]))[0];
    ok("...owned by the caller", row?.person_id === await idOf("coach@example.invalid"));
    // The device id comes from the session token, not the body — so signing
    // out of one phone retires that phone and not the person's other one.
    ok("...with the device id taken from the session", row?.device_id === "device-coach");

    // There is no field for somebody else, and supplying one changes nothing.
    const spoof = await register(tk("spoof"), await login("coach@example.invalid", "device-coach-laptop"), { personId: await idOf("parent@example.invalid") });
    ok("a device cannot be enrolled for another person", spoof.status === 200);
    ok("...it is always the caller's",
       (await q(`select person_id from device_push_token where token = $1`, [tk("spoof")]))[0]
         .person_id === await idOf("coach@example.invalid"));

    // Re-registering is the ordinary case: a browser hands back the same token
    // every time it starts.
    const again = await register(tk("coach"), coach, { label: "Coach's phone" });
    ok("re-registering the same token does not add a row",
       (await q(`select count(*)::int c from device_push_token where token = $1`,
                [tk("coach")]))[0].c === 1);
    ok("...it is the same registration", again.body?.id === r.body?.id);
    ok("...and the label is kept",
       (await q(`select label from device_push_token where token=$1`, [tk("coach")]))[0].label
         === "Coach's phone");

    // FCM hands the same browser a new token now and then (D15). The old one
    // is that browser's too, so it goes, and the person's other devices stay.
    const refreshing = await login("sarah@example.invalid");
    await register(tk("sarah0"), refreshing);
    await register(tk("sarah"), refreshing);
    const hers = await q(`select t.token, t.retired_reason from device_push_token t join app_user u on u.id = t.person_id
                           where u.email = 'sarah@example.invalid' order by t.registered_at`);
    ok("a refreshed token replaces the same browser's earlier one",
       hers.length === 2 && hers[0].retired_reason === "replaced" && hers[1].retired_reason === null, hers);
    ok("...and nobody's other device",
       (await q(`select count(*)::int c from device_push_token where person_id = $1 and retired_at is null`, [row.person_id]))[0].c === 2);
  }

  group("Nobody reads somebody else's device list");
  {
    await register(tk("parent"), parent);
    const mine = await myDevices(coach);
    ok("a person sees their own devices", mine.length >= 1);
    ok("...and not another person's",
       !mine.some((d) => String(d.token_tail) === tk("parent").slice(-6)));
    // The token is the bearer credential for pushing to that phone. It is
    // useless to somebody reading their own settings and dangerous in a cache.
    ok("the token itself is never returned", mine.every((d) => d.token === undefined));
    ok("...only its tail", mine.every((d) => typeof d.token_tail === "string"));
    ok("a parent's list is their own", (await myDevices(parent)).length === 1);
    // D15: the server's half of "can this phone be alerted at all".
    const said = (await api("/api/read/my_devices", { token: parent })).body;
    ok("...with push said to be unavailable, and why",
       JSON.stringify(said?.push) === JSON.stringify({ available: false, reason: "not_configured" }), said?.push);
    ok("...on no other read", !("push" in ((await api("/api/read/notifications", { token: parent })).body ?? { push: 1 })));
  }

  group("A phone that changes hands stops receiving the last person's alerts");
  {
    // The family tablet: one parent signs in, then the other, and FCM hands
    // the browser the same registration token both times.
    const TABLET = tk("tablet");
    await register(TABLET, await login("parent@example.invalid", "device-tablet"));
    await register(TABLET, await login("coach@example.invalid", "device-tablet"));
    const rows = await q(
      `select u.email, t.retired_at is null as live, t.retired_reason
         from device_push_token t join app_user u on u.id = t.person_id
        where t.token = $1 order by u.email`, [TABLET]);
    ok("both registrations are on record", rows.length === 2);
    ok("...exactly one is live", rows.filter((r) => r.live).length === 1);
    ok("...the live one belongs to whoever signed in last",
       rows.find((r) => r.live)?.email === "coach@example.invalid");
    // Retired, not reassigned. Who held a device and when is not something to
    // overwrite.
    ok("...and the earlier one says why it went",
       rows.find((r) => !r.live)?.retired_reason === "replaced");
    // A signed in, then B on the same browser: only B is pushed, a notice both may read.
    const both = await schoolNotice("Nets moved to the B field");
    ok("...and a notice both may read is sent to it once, as the coach's", (await deliver(both)).filter((s) => s.token === TABLET).length === 1
       && (await q(`select u.email from notification_delivery d join app_user u on u.id = d.person_id join device_push_token t on t.id = d.token_id
                     where d.notification_id = $1 and t.token = $2`, [both, TABLET])).map((r) => r.email).join() === "coach@example.invalid");
  }

  group("How many, and how long");
  {
    const w = await login("watcher@example.invalid", "device-many-0");
    ok("a token past 4096 characters is refused", (await register("t".repeat(4097), w)).status === 400);
    const live = async () => (await q(`select count(*)::int c from device_push_token where person_id = $1 and retired_at is null`, [await idOf("watcher@example.invalid")]))[0].c;
    const had = await live();
    for (let i = had; i < 10; i++) await register(tk(`many${i}`), await login("watcher@example.invalid", `device-many-${i}`));
    ok("ten phones", (await live()) === 10);
    const more = await register(tk("many10"), await login("watcher@example.invalid", "device-many-10"));
    ok("the eleventh is refused, in a word the screen has a sentence for", more.status === 409 && more.body?.error === "too_many_devices" && (await live()) === 10, more);
    const again = await register(tk("many9b"), await login("watcher@example.invalid", "device-many-9"));
    ok("...while one of the ten is still registered again, with a new token", again.status === 200 && (await live()) === 10, again);
    await q(`update device_push_token set retired_at = now(), retired_reason = 'signed_out' where person_id = $1 and device_id like 'device-many-%' and retired_at is null`, [await idOf("watcher@example.invalid")]);
  }

  group("Publishing is writing a post: its notice is the trigger's (D9, D10)");
  {
    const good = await publish(head, { scope: "school", schoolId: HIL,
      title: "Saturday's fixtures", body: "All age groups at home." });
    ok("somebody holding news.publish.school can post", good.status === 200 && good.body?.published === true);
    ok("...and the post wrote one notice", !!good.id
       && (await q(`select count(*)::int c from notification where subject_kind = 'news' and subject_id = $1 and retracts_id is null`,
                   [good.body.id]))[0].c === 1);
    const row = (await q(`select kind, scope_level, urgency, required_capability, is_public, subject_person_id, recipient_id,
                                 published_by, title, body from notification where id = $1`, [good.id]))[0];
    ok("...a notice, to the school, in the app only (low)", row?.kind === "notice" && row?.scope_level === "school" && row?.urgency === "low");
    ok("...stamped with the author", row?.published_by === await idOf("sarah@example.invalid"));
    ok("...as news.read, not public, about nobody, for nobody",
       row?.required_capability === "news.read" && row?.is_public === false && row?.subject_person_id === null && row?.recipient_id === null);
    ok("...in the post's own words", row?.title === "Saturday's fixtures" && row?.body === "All age groups at home.");

    // The author is the session, never the body, exactly as declared_by on
    // an availability row is not.
    const spoofed = await publish(head, { scope: "school", schoolId: HIL, title: "Kit day", body: "B",
      authorId: await idOf("coach@example.invalid"), publishedBy: await idOf("coach@example.invalid") });
    ok("the author cannot be spoofed",
       (await q(`select published_by from notification where id = $1`, [spoofed.id]))[0]?.published_by === await idOf("sarah@example.invalid"));

    const phones = await publish(head, { scope: "school", schoolId: HIL, title: "Nets", body: "B field this week.", urgency: "medium" });
    ok("\"Send to phones too\" makes the notice medium",
       phones.body?.urgency === "medium" && (await q(`select urgency from notification where id = $1`, [phones.id]))[0]?.urgency === "medium");

    const count = async () => (await q(`select count(*)::int c from notification`))[0].c;
    const before = await count();
    ok("a spectator cannot post", [403, 401].includes((await post(watcher, {
      scope: "school", schoolId: HIL, title: "Tea", body: "B" })).status));
    // The medical officer holds every medical capability and no publishing one.
    ok("holding a subject-matter capability is not holding a publishing one",
       [403, 401].includes((await post(medic, { scope: "school", schoolId: HIL, title: "Tea", body: "B" })).status));
    ok("an unknown scope is refused", (await post(head, { scope: "province", schoolId: HIL, title: "Tea", body: "B" })).status === 400);
    ok("a team post with no team is refused", (await post(head, { scope: "team", schoolId: HIL, title: "Tea", body: "B" })).status === 400);
    for (const urgency of ["screaming", "high"]) {
      const r = await post(head, { scope: "school", schoolId: HIL, title: "Tea", body: "B", urgency });
      ok(`urgency "${urgency}" is refused`, r.status === 400 && r.body?.error === "urgency_invalid");
    }
    ok("...and none of the refusals wrote a notice", await count() === before);

    // A draft writes nothing; sending it writes one.
    const draft = await post(head, { scope: "school", schoolId: HIL, title: "Draft", body: "Not yet.", publish: false });
    ok("a draft is saved", draft.status === 200 && draft.body?.published === false);
    ok("...and wrote no notice", await noticeOf(draft.body.id) === null);
    const sent = await api(`/api/news/${draft.body.id}/publish`, { method: "POST", token: head });
    ok("sending the draft writes its notice", sent.status === 200 && !!(await noticeOf(draft.body.id)));
  }

  group("The publish and push routes are closed (D9)");
  {
    const count = async () => (await q(`select count(*)::int c from notification`))[0].c;
    const before = await count();
    const base = { schoolId: HIL, scopeLevel: "school", kind: "notice", title: "T", body: "B" };
    for (const [what, extra] of [["the notice the lock let through", {}], ["a medium one", { urgency: "medium" }],
                                 ["an injury", { kind: "injury" }], ["one about a child", { subjectPersonId: CHILD }],
                                 ["a public one", { isPublic: true }]]) {
      const r = await oldPublish(head, { ...base, ...extra });
      ok(`${what}: 410`, r.status === 410 && r.body?.error === "gone");
      ok("...saying to write a post", /POST \/api\/news/.test(r.body?.detail ?? ""));
    }
    ok("...signed out too", (await oldPublish(undefined, base)).status === 410);
    ok("...and none of them wrote a row", await count() === before);
    const any = (await q(`select id from notification order by published_at desc limit 1`))[0].id;
    const r = await oldPush(any, head);
    ok("pushing by hand: 410", r.status === 410 && r.body?.error === "gone" && typeof r.body?.detail === "string");
    ok("...and nothing was delivered", (await q(`select count(*)::int c from notification_delivery where notification_id = $1`, [any]))[0].c === 0);
  }

  group("A post withdrawn takes its notice back; any reader may report one (D10, D11)");
  {
    // The 1XI coach posts to his side.
    const side = await publish(coach, { scope: "team", schoolId: HIL, teamCode: "1XI", title: "Nets moved", body: "Nets on Friday." });
    ok("the coach's post wrote its notice", side.status === 200 && !!side.id);

    // A guardian on the side reports it, once.
    const first = await report(side.id, parent);
    ok("a guardian reports it", first.status === 200 && first.body?.reported === true && first.body?.unheld === false);
    ok("...and is told nothing else", Object.keys(first.body ?? {}).sort().join() === "reported,unheld");
    const dso = await q(`select scope_level, urgency, required_capability, title, body, published_by, recipient_id, subject_kind, subject_id
                           from notification where kind = 'safeguarding' and subject_kind = 'news' and subject_id = $1`, [side.body.id]);
    ok("one notice went to the school's DSOs", dso.length === 1 && dso[0].scope_level === "school"
       && dso[0].required_capability === "safeguarding.concern.read" && dso[0].urgency === "high");
    ok("...naming nobody", dso[0]?.published_by === null && dso[0]?.recipient_id === null
       && !/Pillay|Nets moved|parent|coach/i.test(`${dso[0]?.title} ${dso[0]?.body}`));
    const again = await report(side.id, parent);
    ok("a second report by the same person is refused", again.status === 409 && again.body?.error === "already_reported");
    ok("...and wrote nothing", (await q(`select count(*)::int c from notification where kind = 'safeguarding' and subject_id = $1`, [side.body.id]))[0].c === 1);
    ok("a report of something that is no notice is 404", (await report("not-a-notice", parent)).status === 404);

    // The parent may not withdraw it; the director of sport may (news.publish.school).
    const no = await api(`/api/news/${side.body.id}/withdraw`, { method: "POST", token: parent });
    ok("a parent cannot withdraw a post", no.status === 404);
    const yes = await api(`/api/news/${side.body.id}/withdraw`, { method: "POST", token: head });
    ok("the director of sport withdraws the coach's post", yes.status === 200 && yes.body?.published === false);
    const n = (await q(`select retraction_kind, retracted_by from notification where id = $1`, [side.id]))[0];
    ok("...its notice is retracted, withdrawn by her",
       n?.retraction_kind === "withdrawn" && n?.retracted_by === await idOf("sarah@example.invalid"));
    ok("...and its readers are told, once",
       (await q(`select count(*)::int c from notification where retracts_id = $1 and title = 'A notice was withdrawn'`, [side.id]))[0].c === 1);
    ok("a withdrawn notice cannot be reported", (await report(side.id, parent)).status === 404);
  }

  group("A cached notification is not permission");
  {
    await register(tk("watcher"), watcher);
    // A notice about ONE CHILD, requiring a medical capability. The person
    // anchor is what keeps it off every other family's phone.
    const notice = await systemNotice("sarah@example.invalid", {
      title: "Player update", body: "R Pillay is out with a hamstring strain.",
      requiredCapability: "medical.status.read", subjectPersonId: CHILD });
    ok("the notice was published", !!notice?.id);

    const phones = (await q(`select count(*)::int c from device_push_token where retired_at is null`))[0].c;
    const out = await deliver(notice.id);
    ok("the worker sent it", out.length > 0);
    ok("...to fewer phones than there are", out.length < phones);
    const done = await job(notice.id);
    ok("...and the job is done, with nobody held", done?.state === "done" && done.claimed_by === null && done.last_error === null, done);

    const got = await deliveries(notice.id);
    const emails = got.map((r) => r.email);
    ok("the coach of the boy's side was told", emails.includes("coach@example.invalid"));
    // A spectator holds news.read and nothing else. A registered device did
    // not buy them a notice — which is the whole assertion.
    ok("a spectator with a registered phone was not", !emails.includes("watcher@example.invalid"));
    ok("...and has no delivery row at all",
       (await q(`select count(*)::int c from notification_delivery d
                  where d.notification_id = $1 and d.person_id = $2`,
                [notice.id, await idOf("watcher@example.invalid")]))[0].c === 0);

    // ── THE ONE THAT MATTERS. Withdraw the coach's assignment and send the
    // next notice. Nothing is cached, so nothing has to be invalidated.
    await q(`update role_assignment set active = false
              where person_id = $1 and role = 'coach'`, [await idOf("coach@example.invalid")]);
    const second = await systemNotice("sarah@example.invalid", {
      title: "Player update", body: "Still out.",
      requiredCapability: "medical.status.read", subjectPersonId: CHILD });
    await deliver();
    const after = (await deliveries(second.id)).map((r) => r.email);
    ok("a role withdrawn an hour ago means the phone stays silent",
       !after.includes("coach@example.invalid"));
    // And the history of what was already sent is untouched: a delivery row is
    // a record of a disclosure, not a standing permission.
    ok("...while what was already delivered stays on record",
       (await deliveries(notice.id)).some((r) => r.email === "coach@example.invalid"));

    // ── THE SECOND GATE, and it is structural rather than defensive.
    //
    // The delivery row is written BY THE RECIPIENT, under their own principal,
    // inside the same step that checked visibility. So the sender cannot
    // record a delivery to somebody who could not read the notice even if the
    // per-person check above were removed — which is exactly what happened
    // when that check was taken out to falsify it: nothing leaked, the insert
    // was refused, and the fan-out failed loudly instead.
    const tokenOf = async (email) => (await q(
      `select t.id from device_push_token t join app_user u on u.id = t.person_id
        where u.email = $1 and t.retired_at is null limit 1`, [email]))[0]?.id;
    const spectatorToken = await tokenOf("watcher@example.invalid");
    const asPublisher = await asPerson(await idOf("sarah@example.invalid"),
      `insert into notification_delivery
         (notification_id, token_id, person_id, payload_kind, state)
       values ($1, $2, $3, 'full', 'sent')`,
      [notice.id, spectatorToken, await idOf("watcher@example.invalid")]);
    ok("a publisher cannot record a delivery in somebody else's name",
       !asPublisher.ok && asPublisher.code === "42501");
    // Nor can the spectator record one for themselves: the policy re-enters
    // the notification's own, so this table cannot be used to probe which
    // notification ids exist either.
    const asSpectator = await asPerson(await idOf("watcher@example.invalid"),
      `insert into notification_delivery
         (notification_id, token_id, person_id, payload_kind, state)
       values ($1, $2, app_user_id(), 'full', 'sent')`,
      [notice.id, spectatorToken]);
    ok("...and nobody can record one for a notice they cannot read",
       !asSpectator.ok && asSpectator.code === "42501");
    // Reading the log is the same rule: your own deliveries and nobody else's.
    const him = await idOf("watcher@example.invalid");
    const peek = await asPerson(him,
      `select count(*)::int c, count(*) filter (where person_id <> $1)::int others from notification_delivery`, [him]);
    const his = (await q(`select count(*)::int c from notification_delivery where person_id = $1`, [him]))[0].c;
    ok("...and a person's delivery history is their own",
       peek.ok && peek.rows[0].others === 0 && peek.rows[0].c === his, [peek, his]);
  }

  group("What travels is as little as possible");
  {
    const restricted = await systemNotice("sarah@example.invalid", {
      title: "Player update", body: "A hamstring strain, grade 2.",
      requiredCapability: "medical.status.read", subjectPersonId: CHILD });
    await deliver();
    const r1 = await deliveries(restricted.id);
    ok("a restricted notice reached somebody", r1.length > 0);
    // A push payload is cached by Google and rendered on a lock screen
    // without anybody signing in.
    ok("...and every device got a pointer, not the text",
       r1.every((d) => d.payload_kind === "pointer"));

    // A row marked public. The route no longer writes one (D12), and since
    // S1 the database refuses one from anybody, its owner included (D4, D6:
    // the flag is dormant and every stored row says false).
    const publicRefused = await q(
      `insert into notification (school_id, scope_level, kind, urgency, title, body, is_public)
       values ($1, 'school', 'fixture', 'medium', 'Fixtures', 'All age groups at home on Saturday.', true)
       returning id`, [HIL]).then(() => "stored", (e) => e.constraint ?? e.code);
    ok("the database refuses a public notice (D4)", publicRefused === "notification_never_public", publicRefused);
    ok("...and no stored notice is public", (await q(`select count(*)::int c from notification where is_public`))[0].c === 0);
    // The same school-wide notice, as it may be stored: it travels as a
    // pointer like every other.
    const open = (await q(
      `insert into notification (school_id, scope_level, kind, urgency, title, body, published_by)
       values ($1, 'school', 'fixture', 'medium', 'Fixtures', 'All age groups at home on Saturday.',
               (select id from app_user where email = 'sarah@example.invalid'))
       returning id`, [HIL]))[0];
    const sentOpen = await deliver(open.id);
    const r2 = await deliveries(open.id);
    ok("a school-wide notice reached more people than the restricted one", r2.length > r1.length && sentOpen.length === r2.length);
    ok("...and travels as a pointer all the same", r2.every((d) => d.payload_kind === "pointer"));
    ok("...its words never on the wire",
       sentOpen.length > 0 && sentOpen.every((s) => !JSON.stringify(s.payload).includes("All age groups")
         && !("notification" in s.payload)
         && Object.keys(s.payload?.data ?? {}).join() === "notificationId"));

    // Nothing in the delivery log says "full" any more.
    ok("no delivery anywhere was sent in full",
       (await q(`select count(*)::int c from notification_delivery where payload_kind = 'full'`))[0].c === 0);

    // The payload builder, asserted directly: the pointer carries the id and
    // nothing else — not the kind, because "you have an INJURY notice" on a
    // lock screen is most of the disclosure with none of the words.
    const p = buildPayload({ id: "abc", is_public: false, kind: "injury",
                             urgency: "high", title: "Player update", body: "secret" });
    ok("...and is said to be urgent, in no words", p.message.data.urgent === "1" && !("notification" in p.message));
    ok("a pointer names no subject matter", JSON.stringify(p.message).includes("injury") === false);
    ok("...and carries no body of the notice", !JSON.stringify(p.message).includes("secret"));
    ok("...only the id to fetch it with", p.message.data.notificationId === "abc");

    // THE WIRE, for the notice the SYSTEM writes (SCRBRD-015).
    //
    // Everything above this line is a notice a person typed, and the builder
    // asked in isolation. notify_injury() in db/08 authors one on every
    // injury INSERT — "R Pillay has been recorded as injured: hamstring
    // strain (moderate)" — the one notice that names a child and a diagnosis
    // without anybody choosing the words. And payload_kind in the delivery
    // log is the worker's own word for what it sent: a worker that handed the
    // transport the notice instead of payload.message would still log
    // "pointer" and the two assertions above would still pass. So this reads
    // what the transport was actually given, for that notice, end to end.
    {
      await q(`insert into injury (school_id, player_id, injury_type, severity, date_injured, notes)
               values ($1, $2, 'hamstring strain', 'moderate', current_date, 'grade 2, physio Friday')`,
              [HIL, CHILD]);
      const authored = (await q(
        `select id, title, body from notification
          where kind = 'injury' and subject_person_id = $1
          order by published_at desc limit 1`, [CHILD]))[0];
      ok("the trigger authored a notice naming the child and the injury",
         /Pillay/.test(authored?.body ?? "") && /hamstring/.test(authored?.body ?? ""));
      const urgency = (await q(`select urgency from notification where id = $1`, [authored.id]))[0].urgency;
      const out = await deliver(authored.id);
      ok("it reached at least one phone", out.length > 0);
      const said = out.map((s) => JSON.stringify(s.payload));
      ok("no wire payload carries the child's name", said.every((w) => !/Pillay/.test(w)));
      ok("...nor what is wrong with him", said.every((w) => !/hamstring|grade 2|moderate|injur/i.test(w)));
      ok("...nor the notice's own title", said.every((w) => !w.includes(authored.title)));
      ok("...it is the pointer, to the byte",
         out.every((s) => isPointer(s.payload, { id: authored.id, urgency })), said[0]);
    }
  }

  group("Told once, and only when there is a wire");
  {
    const n = await publish(head, { scope: "school", schoolId: HIL, title: "Reminder", body: "Kit inspection Friday.", urgency: "medium" });
    const first = await deliver(n.id);
    const before = (await deliveries(n.id)).length;
    ok("the first run delivered something", first.length > 0 && before === first.length);
    await q(`update notification_push_job set state = 'queued', done_at = null, due_at = now() where notification_id = $1`, [n.id]);
    ok("run again, it sends nothing", (await deliver(n.id)).length === 0);
    const rows = await deliveries(n.id);
    ok("...adds no rows and re-attempts nobody already told",
       rows.length === before && rows.every((d) => d.state === "sent" && d.attempts === 1));

    const low = await publish(head, { scope: "school", schoolId: HIL, title: "In the app", body: "Lost property." });
    ok("a low notice has no job, and no phone hears of it", await job(low.id) === undefined && (await deliver(low.id)).length === 0);

    // With no key nothing is claimed and nothing is marked failed: a log of
    // pretend attempts reads later as evidence that a parent was told.
    const waiting = await schoolNotice("No key yet");
    const keyless = workerOn(null);
    await keyless.first; keyless.stop();
    ok("on without a key: the job waits, untouched",
       (await job(waiting))?.state === "queued" && (await job(waiting)).attempts === 0 && (await deliveries(waiting)).length === 0);
    ok("...and goes once there is one", (await deliver(waiting)).length > 0);

    // The outbox is the worker's. A session that is somebody's reaches none of it.
    for (const [what, sql, params] of [
      ["claims a job", "select * from push_job_claim(gen_random_uuid(), false)", []],
      ["switches delivery", "select push_delivery(true)", []],
      ["lists a notice's phones", "select * from push_candidates_for($1)", [waiting]],
      ["lists the phones told", "select * from push_recall_candidates($1)", [waiting]],
      ["reads the outbox", "select * from notification_push_job", []]]) {
      const r = await asPerson(await idOf("sarah@example.invalid"), sql, params);
      ok(`nobody signed in ${what}`, !r.ok && r.code === "42501", r);
    }
  }

  group("An expired notice is not sent, nor one already read");
  {
    // Aged past its expiry as the owner, the way time would.
    const gone = await schoolNotice("Yesterday");
    await q(`update notification set expires_at = now() - interval '1 hour' where id = $1`, [gone]);
    ok("an expired notice is dropped, unsent", (await deliver(gone)).length === 0 && (await job(gone))?.state === "dropped"
       && (await job(gone)).last_error === "expired");
    ok("...and nobody was told", (await deliveries(gone)).length === 0);

    const later = await schoolNotice("Tomorrow");
    await q(`update notification set expires_at = now() + interval '1 day' where id = $1`, [later]);
    const opened = await api(`/api/notifications/${later}/read`, { method: "POST", token: parent });
    ok("(a parent opens it in the app first)", opened.status === 200, opened);
    ok("a notice not yet expired is sent", (await deliver(later)).length > 0);
    const told = (await deliveries(later)).map((d) => d.email);
    ok("...but not to the phone of somebody who has read it", told.length > 0 && !told.includes("parent@example.invalid"), told);
  }

  group("A preference mutes a phone, and a pupil's night is his own (D20, D21)");
  {
    const PUPIL = "pillay@example.invalid";
    const pupil = await login(PUPIL);
    ok("(the boy registers his phone)", (await register(tk("pillay"), pupil)).status === 200);
    const emails = async (id) => (await deliveries(id)).map((d) => d.email);

    await q(`insert into notification_pref (person_id, kind, push) values ($1, 'fixture', false)`, [await idOf("watcher@example.invalid")]);
    clock = sast("22:00");
    const night = await schoolNotice("Bus time");
    await deliver();
    ok("at 22:00 an adult is told", (await emails(night)).includes("sarah@example.invalid"));
    ok("...the spectator who switched fixtures off is not", !(await emails(night)).includes("watcher@example.invalid"));
    ok("...nor the boy, yet", !(await emails(night)).includes(PUPIL));
    const held = await job(night);
    ok("...the job waits for 06:00", held?.state === "queued" && held.attempts === 0
       && new Date(held.due_at).getTime() === quietHoursEnd(clock).getTime(), held);
    ok("before then, nothing more is sent", (await deliver(night)).length === 0);
    clock = new Date(quietHoursEnd(clock));
    await dueNow(night);
    const morning = await deliver(night);
    ok("at 06:00 the boy is told, and only he", morning.length === 1 && morning[0].token === tk("pillay"), morning.length);
    ok("...and it is done", (await job(night))?.state === "done");

    clock = sast("23:30");
    const late = await schoolNotice("Taken back overnight");
    await deliver();
    await q(`select notification_retract($1, 'superseded', false)`, [late]);
    clock = new Date(quietHoursEnd(clock));
    await dueNow(late);
    const recalled = await deliver(late);
    ok("a held notice taken back overnight never reaches the boy",
       !recalled.some((s) => s.token === tk("pillay")) && !(await emails(late)).includes(PUPIL) && (await job(late))?.last_error === "retracted");
    clock = sast("12:00");
  }

  group("Taken back after it was sent: a recall, with nothing in it (D19)");
  {
    const said = await publish(head, { scope: "school", schoolId: HIL, title: "Wrong day", body: "Trials are on Monday.", urgency: "medium" });
    const told = await deliver(said.id);
    ok("(it was sent)", told.length > 0);
    ok("(and withdrawn)", (await api(`/api/news/${said.body.id}/withdraw`, { method: "POST", token: head })).status === 200);
    const back = await deliver();
    const recalls = back.filter((s) => s.payload.data.notificationId === said.id);
    ok("every phone told is sent the recall",
       recalls.map((s) => s.token).sort().join() === told.map((s) => s.token).sort().join(), [recalls.length, told.length]);
    ok("...which is the id and the word, to the byte", recalls.every((s) => JSON.stringify(s.payload) === JSON.stringify(buildRecall(said.id))));
    const notes = await q(`select state, detail from notification_delivery where notification_id = $1`, [said.id]);
    ok("...noted beside the delivery, which stays on record", notes.every((d) => d.state === "sent" && /^recalled \d{4}-\d\d-\d\dT/.test(d.detail)), notes[0]);
    const words = (await q(`select id from notification where retracts_id = $1`, [said.id]))[0].id;
    const pointers = back.filter((s) => s.payload.data.notificationId === words);
    ok("the notice that says so is an ordinary pointer",
       pointers.length > 0 && pointers.every((s) => isPointer(s.payload, { id: words, urgency: "medium" })));
    ok("and nothing goes twice", (await deliver()).length === 0);

    const early = await publish(head, { scope: "school", schoolId: HIL, title: "Too soon", body: "Never mind.", urgency: "medium" });
    await api(`/api/news/${early.body.id}/withdraw`, { method: "POST", token: head });
    ok("one withdrawn before it was sent is neither sent nor recalled", (await deliver(early.id)).length === 0
       && (await job(early.id))?.last_error === "retracted" && (await job(early.id, "recall"))?.state === "done");
  }

  group("A failure is retried; a dead phone is retired");
  {
    const live = async (token) => (await q(`select retired_reason from device_push_token where token = $1 order by registered_at desc limit 1`, [token]))[0];
    await register(tk("deadph"), await login("coach2@example.invalid"));
    await register(tk("flaky"), await login("u14coach@example.invalid"));
    let up = false;
    const sent = [];
    const google = { name: "fake", async send({ token }) {
      sent.push(token);
      if (token === tk("deadph")) return { ok: false, rejected: true, detail: "fcm_404_UNREGISTERED" };
      if (token === tk("flaky") && !up) return { ok: false, rejected: false, detail: "fcm_503" };
      return { ok: true };
    } };
    const w = workerOn(google);
    await w.first;
    const id = await schoolNotice("Weather");
    const t0 = Date.now();
    await w.run();
    const row = async (token) => (await q(`select d.state, d.attempts, d.detail from notification_delivery d join device_push_token t on t.id = d.token_id
                                            where d.notification_id = $1 and t.token = $2`, [id, token]))[0];
    ok("the dead phone is refused and retired", (await row(tk("deadph")))?.state === "rejected" && (await live(tk("deadph")))?.retired_reason === "rejected");
    ok("the 503 is a failure, and its phone is kept", (await row(tk("flaky")))?.state === "failed" && (await live(tk("flaky")))?.retired_reason === null);
    ok("...and the others were told all the same", (await deliveries(id)).filter((d) => d.state === "sent").length > 1);
    const wait = async () => Math.round((new Date((await job(id)).due_at).getTime() - Date.now()) / 60_000);
    ok("it is to be tried again in a minute", (await job(id))?.state === "queued" && await wait() === 1 && Date.now() - t0 < 30_000, await job(id));
    for (const minutes of [5, 30, 120, 480]) {
      sent.length = 0;
      await q(`update notification_delivery set attempted_at = now() - interval '9 hours' where notification_id = $1 and state = 'failed'`, [id]);
      await dueNow(id); await w.run();
      ok(`...then in ${minutes}, to that phone alone`, await wait() === minutes && sent.join() === tk("flaky"), [await job(id), sent]);
    }
    up = true;
    await q(`update notification_delivery set attempted_at = now() - interval '9 hours' where notification_id = $1 and state = 'failed'`, [id]);
    await dueNow(id); await w.run();
    ok("the sixth attempt gets through, and the job is done",
       (await row(tk("flaky")))?.state === "sent" && (await row(tk("flaky"))).attempts === 6 && (await job(id))?.state === "done", await row(tk("flaky")));

    up = false;
    const never = await schoolNotice("Never through");
    for (let i = 0; i < 6; i++) {
      await w.run();
      await q(`update notification_delivery set attempted_at = now() - interval '9 hours' where notification_id = $1 and state = 'failed'`, [never]);
      await dueNow(never);
    }
    sent.length = 0;
    await w.run();
    ok("after six it is given up", (await job(never))?.state === "done" && sent.length === 0, await job(never));
    ok("...and no log line or record holds a token", logged.length === 0
       && (await q(`select count(*)::int c from notification_delivery where detail like '%token%'`))[0].c === 0, logged);
    w.stop();
  }

  group("Two instances, a crash, and a database gone away");
  {
    const slow = () => { const t = echoTransport(); const go = t.send; t.send = async (m) => { await new Promise((r) => setTimeout(r, 3)); return go(m); }; return t; };
    const a = slow(), b = slow();
    const wa = workerOn(a), wb = workerOn(b);
    await Promise.all([wa.first, wb.first]);
    const ids = [];
    for (let i = 0; i < 8; i++) ids.push(await schoolNotice(`Notice ${i}`));
    await Promise.all([wa.run(), wb.run(), wa.run(), wb.run()]);
    const all = [...a.sent, ...b.sent].map((s) => `${s.payload.data.notificationId} ${s.token}`);
    const recorded = (await q(`select count(*)::int c from notification_delivery where notification_id = any($1) and state = 'sent' and attempts = 1`, [ids]))[0].c;
    ok("both worked", a.sent.length > 0 && b.sent.length > 0, [a.sent.length, b.sent.length]);
    ok("no phone was sent the same notice twice", new Set(all).size === all.length && all.length === recorded, [all.length, recorded]);
    ok("every job is done", (await Promise.all(ids.map((i) => job(i)))).every((j) => j.state === "done"));
    wa.stop(); wb.stop();

    // Signed out while the job ran: the phones were listed before the first went.
    const leaving = echoTransport(), send = leaving.send;
    let left = null;
    const during = await schoolNotice("Signed out meanwhile");
    leaving.send = async (m) => {
      const v = await send(m);
      left ??= (await q(`update device_push_token set retired_at = now(), retired_reason = 'signed_out'
                          where id = (select c.token_id from push_candidates_for($1) c where c.token <> all($2) order by c.person_id desc, c.token_id desc limit 1)
                         returning id, token`, [during, leaving.sent.map((s) => s.token)]))[0];
      return v;
    };
    const wd = workerOn(leaving);
    await wd.first; await wd.run();
    ok("a phone signed out while a job ran is sent nothing", !!left && leaving.sent.length > 1 && !leaving.sent.some((s) => s.token === left.token)
       && (await job(during))?.state === "done", [leaving.sent.length, left, await job(during)]);
    wd.stop();
    await q(`update device_push_token set retired_at = null, retired_reason = null where id = $1`, [left.id]);

    // An instance that died holding a job keeps it five minutes and no longer.
    const orphan = await schoolNotice("Orphan");
    await q(`update notification_push_job set claimed_at = now(), claimed_by = gen_random_uuid() where notification_id = $1`, [orphan]);
    ok("a job another instance holds is left alone", (await deliver(orphan)).length === 0);
    await q(`update notification_push_job set claimed_at = now() - interval '6 minutes' where notification_id = $1`, [orphan]);
    ok("...until its lease runs out", (await deliver(orphan)).length > 0 && (await job(orphan))?.state === "done");

    // Every connection of the application's dropped while a message is on the wire.
    const drop = () => q(`select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and usename = 'scrbrd_app'`);
    let dropped = 0;
    const cut = echoTransport(), go = cut.send;
    cut.send = async (m) => { const v = await go(m); if (dropped++ === 0) await drop(); return v; };
    const wc = workerOn(cut);
    await wc.first;
    const through = await schoolNotice("Through a restart");
    await wc.run(); await wc.run();
    const got = cut.sent.filter((s) => s.payload.data.notificationId === through).map((s) => s.token);
    ok("a dropped connection loses nobody and tells nobody twice",
       dropped > 1 && new Set(got).size === got.length && (await deliveries(through)).filter((d) => d.state === "sent").length === got.length
       && (await job(through))?.state === "done", [got.length, await job(through)]);
    wc.stop();

    // Told as it commits, not at the next poll; and again once LISTEN is back.
    const heard = echoTransport();
    const wl = workerOn(heard, { listenUrl: appUrl() });
    await wl.first;
    const until = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
    ok("(listening)", await until(() => wl.listening(), 5000));
    const now1 = await schoolNotice("At once");
    ok("a notice is sent as it commits", await until(async () => (await job(now1))?.state === "done", 5000) && heard.sent.length > 0);
    await drop();
    ok("the LISTEN connection drops, and comes back", await until(() => !wl.listening(), 5000) && await until(() => wl.listening(), 15_000));
    const now2 = await schoolNotice("At once again");
    ok("...and hears the next one", await until(async () => (await job(now2))?.state === "done", 5000));
    wl.stop();
  }

  group("One person's notice, a disabled account, and a phone not seen for ninety days");
  {
    // D8: his last role has just gone, so the school's address book has not got him.
    const gone = await idOf("analyst@example.invalid");
    await register(tk("goner"), await login("analyst@example.invalid"));
    await q(`update role_assignment set active = false where person_id = $1`, [gone]);
    const his = async () => (await q(`insert into notification (school_id, scope_level, kind, urgency, title, body, recipient_id, subject_kind)
                                       values ($1, 'school', 'system', 'medium', 'For you', 'A word.', $2, 'system') returning id`, [HIL, gone]))[0].id;
    const forHim = await his();
    const book = await q(`select person_id from push_candidates_for($1)`, [forHim]);
    ok("a notice to one person looks up that person's phones alone", book.length > 0 && book.every((r) => r.person_id === gone), book.length);

    ok("(his account is disabled)", (await q(`update app_user set active = false where id = $1 returning id`, [gone])).length === 1);
    ok("disabling an account retires its phones, as signed out",
       (await q(`select count(*)::int c from device_push_token where person_id = $1 and retired_at is null`, [gone]))[0].c === 0
       && (await q(`select retired_reason from device_push_token where person_id = $1 and token = $2`, [gone, tk("goner")]))[0]?.retired_reason === "signed_out");
    ok("...and it is sent nothing", (await deliver(forHim)).length === 0 && (await job(forHim))?.state === "done");
    // Even a live token, put back behind the trigger's back: the session refuses him.
    await q(`update device_push_token set retired_at = null, retired_reason = null where token = $1`, [tk("goner")]);
    const still = await his();
    ok("...even with a token left live", (await deliver(still)).length === 0 && (await deliveries(still)).length === 0);

    await q(`update device_push_token set last_seen_at = now() - interval '91 days' where token = $1`, [tk("flaky")]);
    const w = await schoolNotice("Stale");
    ok("a phone not seen for ninety days is retired as stale", !(await deliver(w)).some((s) => s.token === tk("flaky"))
       && (await q(`select retired_reason from device_push_token where token = $1`, [tk("flaky")]))[0].retired_reason === "stale");
  }

  group("A notice the second sign-in step hides still reaches the phone, and says nothing (db/211)");
  {
    const phones = { nurse: tk("nurse"), umpire: tk("umpire") };
    await register(phones.nurse, medic);
    await register(phones.umpire, await login("umpire@example.invalid"));
    // About a child, and only the medical office's to read.
    const written = async (urgency = "high") => (await q(
      `insert into notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, subject_person_id)
       select school_id, team_code, 'team', 'injury', $2, 'Injury recorded', full_name || ' has been recorded as injured.', 'medical.details.read', id
         from player where school_id = $1 and team_code = '1XI' order by id limit 1 returning id, kind, urgency, expires_at`, [HIL, urgency]))[0];
    const sees = async (id) => ((await api("/api/read/notifications", { token: medic })).body?.rows ?? []).some((n) => n.id === id);
    const before = await written();
    const sentBefore = await deliver(before.id);
    ok("(with the step off she reads it, and is told)", (await sees(before.id)) && sentBefore.some((s) => s.token === phones.nurse));
    await q(`insert into second_step_switch (school_id) values ($1)`, [HIL]);
    try {
      const on = await written();
      const sent = await deliver(on.id);
      ok("(with it on she can't read it before she has passed)", !(await sees(on.id)));
      const hers = sent.filter((s) => s.token === phones.nurse);
      ok("with it on her phone is told, once", hers.length === 1, hers.length);
      ok("...the same bare pointer", hers.length === 1 && isPointer(hers[0].payload, on));
      ok("...the same phones as before, and nobody else's",
         JSON.stringify(sent.map((s) => s.token).sort()) === JSON.stringify(sentBefore.map((s) => s.token).sort())
         && !sent.some((s) => s.token === phones.umpire), sent.length);
      ok("...and the send is written down, so it is not sent again",
         (await deliveries(on.id)).some((d) => d.email === "medical@example.invalid" && d.state === "sent")
         && (await job(on.id))?.state === "done" && (await deliver(on.id)).length === 0);
      const low = await written("low");
      ok("one too low to push is not pushed for being hidden", (await deliver(low.id)).length === 0);
    } finally {
      await q(`delete from second_step_switch where school_id = $1`, [HIL]);
    }
  }

  group("Switched off, and on again");
  {
    const queued = await schoolNotice("Queued as it is switched off");
    const off = startPushWorker({ pool: appPool, transport: wire, on: false });
    await off.first;
    const written = await schoolNotice("Written while off");
    ok("switching off drops what was queued", (await job(queued))?.state === "dropped" && (await job(queued)).last_error === "delivery_off");
    ok("...and writes no new job", await job(written) === undefined);
    ok("a worker still running elsewhere sends nothing", (await deliver()).length === 0);
    worker.stop();
    worker = workerOn(wire);
    const from = wire.sent.length;
    await worker.first; await worker.run();
    ok("switching on again releases neither", wire.sent.length === from && (await job(queued))?.state === "dropped" && await job(written) === undefined);
    const fresh = await schoolNotice("After");
    ok("...and the next notice goes", (await deliver(fresh)).length > 0);
    worker.stop();
    worker = workerOn(wire);
    const kept = await schoolNotice("Across a restart");
    await worker.first; await worker.run();
    ok("a restart while on loses nothing", (await job(kept))?.state === "done" && (await deliveries(kept)).length > 0);
  }

  group("Signing out is a retirement, not a deletion");
  {
    ok("a person can retire their own device", (await retire(tk("coach"), coach)).body?.retired === 1);
    ok("...the row stays, marked",
       (await q(`select retired_reason from device_push_token where token = $1`,
                [tk("coach")]))[0].retired_reason === "signed_out");
    // Saying "no such token" would answer whether a token exists to whoever
    // asked. A sign-out of something already gone is a successful sign-out.
    ok("retiring another person's token does nothing and says nothing",
       (await retire(tk("parent"), coach)).body?.retired === 0);
    ok("...and their registration is untouched",
       (await q(`select retired_at from device_push_token where token = $1`,
                [tk("parent")]))[0].retired_at === null);
    // ── THE LOST PHONE. ──
    //
    // A person whose phone was lost or stolen is on a different device and has
    // only the row in their settings list, not the registration token — so
    // without an id path that phone keeps receiving the school's alerts until
    // FCM happens to reject it, which may be never. Which is exactly the
    // situation a sign-out button exists for.
    const mine = (await q(
      `select t.id from device_push_token t join app_user u on u.id = t.person_id
        where u.email = 'parent@example.invalid' and t.retired_at is null limit 1`))[0];
    ok("there is a live registration to lose", !!mine);
    ok("a person can sign out a device they are not holding",
       (await retireById(mine.id, parent)).body?.retired === 1);
    ok("...and it is retired, not removed",
       (await q(`select retired_reason from device_push_token where id = $1`,
                [mine.id]))[0].retired_reason === "signed_out");

    // An id is not a capability: the UPDATE is bounded by the table's own
    // policy, so naming somebody else's row reaches nothing.
    await register(tk("watcher2"), watcher);
    const theirs = (await q(
      `select t.id from device_push_token t join app_user u on u.id = t.person_id
        where u.email = 'watcher@example.invalid' and t.retired_at is null limit 1`))[0];
    ok("one person cannot sign out another person's device",
       (await retireById(theirs.id, parent)).body?.retired === 0);
    ok("...and it is still live",
       (await q(`select retired_at from device_push_token where id = $1`,
                [theirs.id]))[0].retired_at === null);
    // Saying "no such device" would let somebody probe other people's
    // registrations one uuid at a time.
    ok("...and the refusal is indistinguishable from nothing to do",
       (await retireById("00000000-0000-0000-0000-000000000000", parent)).body?.retired === 0);
    ok("naming a device two ways at once is refused",
       (await api("/api/devices/retire", { method: "POST", token: parent,
          body: { id: theirs.id, token: tk("parent") } })).status === 400);
    ok("naming it no way at all is refused",
       (await api("/api/devices/retire", { method: "POST", token: parent, body: {} })).status === 400);

    // A retired phone is not in the address book any more.
    const n = await publish(head, { scope: "school", schoolId: HIL, title: "Later", body: "Bus leaves at seven.", urgency: "medium" });
    ok("(a later notice was sent)", (await deliver(n.id)).length > 0);
    ok("a retired device receives nothing",
       (await q(`select count(*)::int c from notification_delivery
                  where notification_id = $1 and token_id =
                    (select id from device_push_token where token = $2)`,
                [n.id, tk("coach")]))[0].c === 0);
  }

} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (serverErr.length) console.log(serverErr.join("").slice(-1500));
} finally {
  worker?.stop();
  await pool.end().catch(() => {});
  await appPool.end().catch(() => {});
  server.kill();
  console.log("\n" + "─".repeat(52));
  console.log(`PUSH SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
