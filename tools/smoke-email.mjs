/**
 * SCRBRD — notices by email (db/214, NOTIFICATIONS.md §5.3), against a
 * stand-in for Postmark on this machine. No email leaves it.
 *
 *   1. ONE EMAIL A PERSON, with everything she has waiting, once, however
 *      many times and by however many workers the queue is run.
 *   2. IT SAYS NOTHING: no title, no body, no kind, no child.
 *   3. ONLY A PROVEN ADDRESS, NEVER A PUPIL, never about a concern.
 *   4. READ OR TAKEN BACK FIRST, it is not sent. Switched off for a phone,
 *      switched off here.
 *   5. THE LINK stops one person's email; a GET changes nothing.
 *   6. A BOUNCE OR A COMPLAINT ends that address, and the app says so; only
 *      Postmark's password is heard.
 *   7. POSTMARK DOWN loses nothing and sends nothing twice.
 *   8. SETTINGS answers a person about herself alone. OFF, there is nothing.
 *   9. A MATCH SOON: called off, she is told within minutes, though she was
 *      emailed an hour ago. A result waits its turn.
 *  10. CONFIRMING an address: end to end, once, for an hour, for one account at
 *      one address, three a day.
 *  11. A FIRST-AIDER, the day before (db/243): one email of their own, to the
 *      address the school wrote down: the match, the ground, the time, who to
 *      report to and the way in. No child. Not twice, and not again once it bounced.
 *
 *   node tools/smoke-email.mjs      (a migrated, seeded database)
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import pg from "pg";
import { emailFromEnv } from "../services/api/notify/email.mjs";
import { startEmailWorker } from "../services/api/notify/email-worker.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8957), POST = port(8958);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const CHILD = "aaaaaaaa-0000-0000-0000-000000000005";   // R Pillay, 1XI
const HOOK = "walk-not-a-key-at-all";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

// Postmark, as far as this walk needs it: what it was sent, and what it answers next.
const box = [];
let reply = () => [200, { ErrorCode: 0, MessageID: "walk" }];
const stand = createServer(async (req, res) => {
  let raw = ""; for await (const c of req) raw += c;
  const m = { ...JSON.parse(raw), key: req.headers["x-postmark-server-token"] };
  const [status, body] = reply(m);
  if (status === 200) box.push(m);
  res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body));
});
await new Promise((r) => stand.listen(POST, "127.0.0.1", r));

const SETTINGS = { POSTMARK_SERVER_TOKEN: "walk-not-a-key", EMAIL_FROM: "notices@example.invalid", POSTMARK_WEBHOOK_SECRET: HOOK, POSTMARK_URL: `http://127.0.0.1:${POST}/email` };
const serve = (extra) => {
  const s = spawn(process.execPath, ["services/api/server.mjs"], { stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), WEB_ORIGIN: BASE, NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", PUBLIC_TRUST_PROXY_HOPS: "1", SESSION_SECRET: "smoke-email-secret", ...extra } });
  s.said = ""; for (const o of [s.stdout, s.stderr]) o.on("data", (d) => { s.said += d; });
  return s;
};
const up = async () => { for (let i = 0; i < 100; i++) { try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return r.json(); } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 150)); } throw new Error("the server did not start"); };
const down = (s) => new Promise((r) => { s.once("exit", r); s.kill(); });

const db = new pg.Pool({ connectionString: ownerUrl(), max: 2 });
const appPool = new pg.Pool({ connectionString: appUrl(), max: 6 });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const api = async (path, { method = "GET", token, body } = {}) => {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const login = async (email) => (await api("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-email" } })).body?.token;
const idOf = async (email) => (await q(`select id from app_user where email = $1`, [email]))[0].id;
const google = (id, address) => q(`insert into auth_identity (user_id, provider, provider_uid, email_at_link, linked_how) values ($1, 'google.com', $2, $3, 'self_added')`, [id, `walk-${address}`, address]);

const notice = async ({ to = null, kind = "fixture", urgency = "medium", title = "Walk: a match moved", cap = "news.read", about = null } = {}) =>
  (await q(`insert into notification (school_id, scope_level, kind, urgency, title, body, subject_kind, recipient_id, required_capability, subject_person_id)
            values ($1, 'school', $2, $3, $4, 'Walk: the words of it.', 'system', $5, $6, $7) returning id`, [HIL, kind, urgency, title, to, cap, about]))[0].id;
/** The grace over, and the last email more than half a day ago. */
const later = async () => { await q(`update email_outbox set due_at = now() where sent_at is null`); await q(`update email_outbox set sent_at = now() - interval '13 hours' where sent_at is not null`); await q(`update email_person set retry_at = null`); };
const logged = [];
const workerOn = () => startEmailWorker({ pool: appPool, pollMs: 3600_000, log: (m) => logged.push(m), email: emailFromEnv(SETTINGS, { origin: BASE, production: false }) });
let worker;
/** Write out what is queued, let the wait pass, and send. What went. */
const deliver = async () => { const from = box.length; await worker.run(); await later(); await worker.run(); return box.slice(from); };
const titles = async (mails) => (await q(`select title, kind from notification where id = any($1)`, [mails.map((m) => /notice=([0-9a-f-]{36})/.exec(m.TextBody)[1])]));
const PEOPLE = ["parent@example.invalid", "coach@example.invalid", "watcher@example.invalid", "dso@example.invalid", "walk.pupil@example.invalid"];
const clean = async () => {
  await q(`delete from notification where title like 'Walk: %' or title = 'Emails to you have stopped'`);
  await q(`delete from notification where title like '%first-aider%' and subject_id in (select id from match where opponent = 'Walk Visitors')`);
  await q(`delete from match where opponent = 'Walk Visitors'`);
  await q(`delete from ground where name = 'Walk Oval'`);
  await q(`delete from safeguarding_register where body like 'Walk: %'`);
  for (const t of ["email_link", "email_confirmed", "email_outbox", "email_person", "email_bad_address", "notification_email_job"]) await q(`delete from ${t}`);
  await q(`delete from notification_pref where person_id = any(select id from app_user where email = any($1))`, [PEOPLE]);
  await q(`delete from auth_identity where provider_uid like 'walk-%'`);
  await q(`delete from role_assignment where person_id in (select id from app_user where email = 'walk.pupil@example.invalid')`);
  await q(`delete from app_user where email in ('walk.pupil@example.invalid', 'walk.typed@example.invalid', 'walk.moved@example.invalid')`);
};

let server;
try {
  await clean();
  group("Off, as it is pasted");
  server = serve({ POSTMARK_SERVER_TOKEN: "" });
  ok("health says off", (await up()).email === "off");
  const parent = await login("parent@example.invalid");
  await notice();
  ok("nothing is queued", (await q(`select count(*)::int n from notification_email_job`))[0].n === 0);
  ok("nor is a link sent", (await api("/api/notifications/email/link", { method: "POST", token: parent, body: {} })).status === 409 && box.length === 0);
  ok("Settings is offered nothing", (await api("/api/notifications/email", { token: parent })).body?.available === false);
  await down(server);
  server = serve({ ...SETTINGS, POSTMARK_WEBHOOK_SECRET: "" });
  ok("a key without the webhook's password: incomplete, and off", (await up()).email === "incomplete" && (await q(`select is_on from email_delivery_switch`))[0].is_on === false);
  await down(server);

  server = serve(SETTINGS);
  ok("with every setting: on", (await up()).email === "on");
  ok("the key is in nothing it says", !JSON.stringify(await up()).includes("walk-not-a-key"));
  worker = workerOn(); await worker.first;
  const [mum, coach, watcher, dso] = await Promise.all(PEOPLE.slice(0, 4).map(idOf));
  await google(mum, "mum.walk@example.invalid");
  await google(watcher, "watcher@example.invalid");
  await google(dso, "dso@example.invalid");
  const pupil = (await q(`insert into app_user (school_id, email, name, role) values ($1, 'walk.pupil@example.invalid', 'Walk Pupil', 'none') returning id`, [HIL]))[0].id;
  // His Google sign-in first, his being a pupil after: as a pupil he would need his parent's yes for it, and this asks the outbox, not that rule.
  await google(pupil, "walk.pupil@example.invalid");
  await q(`update app_user set player_id = $2 where id = $1`, [pupil, CHILD]);
  await q(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'player', $2, '1XI')`, [pupil, HIL]);
  await q(`update player set born = '2011-03-03' where id = $1 and (born is null or born < now() - interval '18 years')`, [CHILD]);

  group("One email a person, once");
  await notice(); await notice({ title: "Walk: another" }); await notice({ to: mum, kind: "system", title: "Walk: for her alone" });
  await notice({ urgency: "low", title: "Walk: a quiet one" });
  await worker.run();
  ok("an ordinary one waits a while first", box.length === 0);
  await later();
  await Promise.all([worker.run(), workerOn().first, workerOn().first]);
  const to = (a) => box.filter((m) => m.To === a);
  const hers = to("mum.walk@example.invalid");
  ok("two workers beside it, and she has one email for the three", hers.length === 1 && hers[0].Subject === "You have 3 new notices in SCRBRD", hers.map((m) => m.Subject));
  ok("the spectator has his one, for two", to("watcher@example.invalid").length === 1 && to("watcher@example.invalid")[0].Subject === "You have 2 new notices in SCRBRD");
  ok("the coach has no proven address and is sent nothing", !box.some((m) => m.To === "coach@example.invalid") && (await q(`select 1 from email_outbox where person_id = $1`, [coach])).length === 0);
  ok("nor is a pupil", !box.some((m) => m.To.startsWith("walk.pupil")) && (await q(`select 1 from email_outbox where person_id = $1`, [pupil])).length === 0);
  await later(); await worker.run();
  ok("run again, nobody is told twice", to("mum.walk@example.invalid").length === 1);
  const seen = JSON.stringify(box);
  ok("no title, body, kind or name of a child is in any", !/Walk:|the words of it|fixture|Pillay|injur|safeguard/i.test(seen), seen.match(/Walk:|the words of it|fixture|Pillay|injur|safeguard/i));
  ok("it says SCRBRD, the school, and how to stop", hers[0].From.startsWith("SCRBRD <") && hers[0].TextBody.includes("Hilton") && /Stop these emails: http/.test(hers[0].TextBody) && hers[0].Headers.length === 2, hers[0].TextBody);

  await notice(); await worker.run();
  await q(`update email_outbox set due_at = now() where sent_at is null`);
  await q(`update email_outbox set sent_at = now() - interval '1 hour' where sent_at is not null`);
  let n = box.length; await worker.run();
  ok("an hour after an email, an ordinary notice waits", box.length === n);
  await notice({ urgency: "high", to: mum, kind: "system", title: "Walk: now" }); await worker.run();
  ok("an urgent one goes at once, and takes the waiting one with it", box.length === n + 1 && box[n].Subject === "You have 2 notices in SCRBRD, and one needs you now", box.slice(n).map((m) => m.Subject));

  group("A match soon");
  const match = async (hours, status = "scheduled") => (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
    values ($1, '1XI', 'Walk Visitors', now() + make_interval(hours => $2), 'cricket', 'T20', 20, $3) returning id`, [HIL, hours, status]))[0].id;
  /** An hour since the last email; the notices of this match written out, and `minutes` gone by. */
  const passed = async (minutes) => {
    await q(`update email_outbox set sent_at = now() - interval '1 hour' where sent_at is not null`); await worker.run();
    await q(`update email_outbox set due_at = due_at - make_interval(mins => $1) where sent_at is null`, [minutes]); await worker.run();
  };
  await deliver();
  const over = await match(-5, "complete"); n = box.length;
  await q(`select result_official_notices($1, 'correction', now())`, [over]);
  await passed(60);
  ok("a result reopened, an hour after an email: it waits", box.length === n && (await q(`select 1 from email_outbox where person_id = $1 and sent_at is null`, [mum])).length === 1);
  const tomorrow = await match(20);
  await q(`update match set status = 'postponed' where id = $1`, [tomorrow]); await q(`update match set status = 'scheduled', starts_at = starts_at + interval '1 hour' where id = $1`, [tomorrow]); await q(`update match set status = 'abandoned' where id = $1`, [tomorrow]);
  await passed(4);
  ok("tomorrow's match postponed, back on and called off: gathered for five minutes", box.length === n);
  await passed(1);
  const hersNow = box.slice(n).filter((m) => m.To === "mum.walk@example.invalid");
  ok("...then one email, and the result with it", hersNow.length === 1 && hersNow[0].Subject === "You have 4 new notices in SCRBRD. One is about a match soon", box.slice(n).map((m) => `${m.To} ${m.Subject}`));
  ok("...that never says which match", !/Visitors|1XI|called off|postponed/i.test(JSON.stringify(hersNow)));

  group("Not sent at all");
  await deliver();
  const read = await notice({ to: mum, kind: "system" });
  await worker.run();
  await q(`insert into notification_read (notification_id, person_id) values ($1, $2)`, [read, mum]);
  const back = await notice({ to: mum }); await worker.run();
  await q(`select notification_retract($1, 'superseded', false)`, [back]);
  await notice({ kind: "system", cap: "user.role.assign", title: "Walk: the office's alone" });
  await notice({ to: dso, kind: "safeguarding", urgency: "high", cap: "news.read", title: "Walk: a concern" });
  const none = await deliver();
  ok("read, taken back, not hers to read, or about a concern", none.length === 0, await titles(none));
  const muted = await api("/api/notifications/prefs", { method: "POST", token: parent, body: { kind: "fixture", push: false } });
  await notice({ to: mum });
  ok("a kind she switched off", muted.status === 200 && (await deliver()).length === 0);
  await api("/api/notifications/prefs", { method: "POST", token: parent, body: { kind: "fixture", push: true } });

  group("Postmark down");
  reply = () => [503, {}];
  await notice({ to: mum });
  const lost = await deliver(), kept = await q(`select n.title, n.kind from email_outbox o join notification n on n.id = o.notification_id where o.person_id = $1 and o.sent_at is null and n.retracted_at is null`, [mum]);
  ok("nothing is lost", lost.length === 0 && kept.length === 1, { lost: lost.length, kept, logged, p: await q(`select attempts, last_error, retry_at from email_person where person_id = $1`, [mum]) });
  reply = () => [200, {}];
  n = box.length; worker.stop(); await later(); worker = workerOn(); await worker.first; await later(); await worker.run();
  ok("and it goes once when Postmark is back", box.length === n + 1 && box[n].To === "mum.walk@example.invalid", box.slice(n).map((m) => m.To));
  await notice({ to: mum });
  reply = () => [422, { ErrorCode: 300, Message: "mum.walk@example.invalid" }];
  await deliver();
  ok("refused for its own sake: counted, and tried again later", (await q(`select attempts, last_error from email_person where person_id = $1 and retry_at > now()`, [mum]))[0]?.last_error === "postmark_422_300");
  reply = () => [200, {}]; await deliver();

  group("Settings, and the link");
  const mine = async (t = parent) => (await api("/api/notifications/email", { token: t })).body;
  ok("on, at her own address", (await mine()).state === "on" && (await mine()).available && (await mine()).address === "mum.walk@example.invalid", await mine());
  ok("a pupil is offered nothing", (await mine(await login("walk.pupil@example.invalid"))).available === false);
  ok("the coach is told he has no proven address", (await mine(await login("coach@example.invalid"))).state === "no_address");
  ok("signed out, nothing", (await api("/api/notifications/email")).status === 401 && (await api("/api/notifications/email", { method: "POST", body: { on: false } })).status === 401);
  const link = /Stop these emails: (\S+)/.exec(hers[0].TextBody)[1];
  const opened = await fetch(link);
  ok("opening the link changes nothing", opened.status === 200 && /Stop emails<\/button>/.test(await opened.text()) && opened.headers.get("referrer-policy") === "no-referrer" && (await mine()).state === "on");
  const tapped = await fetch(link, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
  ok("one tap stops hers", tapped.status === 200 && (await mine()).state === "off");
  await notice();
  const after = await deliver();
  ok("and nobody else's", after.map((m) => m.To).sort().join() === "dso@example.invalid,watcher@example.invalid", after.map((m) => m.To));
  ok("a link that is nobody's says so", (await fetch(`${BASE}/api/email/stop/0d0d0d0d-0000-4000-8000-000000000002`, { method: "POST" })).status === 404);
  ok("she turns it on again in Settings", (await api("/api/notifications/email", { method: "POST", token: parent, body: { on: true } })).body?.state === "on" && (await mine()).state === "on");

  group("A bounce");
  const hook = (body, auth = `Basic ${Buffer.from(`postmark:${HOOK}`).toString("base64")}`) => fetch(`${BASE}/api/email/postmark`, { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) }, body });
  const dead = JSON.stringify({ RecordType: "Bounce", Type: "HardBounce", Inactive: true, Email: "Mum.Walk@example.invalid" });
  ok("only Postmark is heard", (await hook(dead, null)).status === 401 && (await hook(dead, "Basic eDp5")).status === 401 && (await mine()).state === "on");
  ok("a body too large is refused", (await hook("x".repeat(70_000))).status === 413);
  ok("a full mailbox ends nothing", (await hook(JSON.stringify({ RecordType: "Bounce", Type: "Transient", Email: "mum.walk@example.invalid" }))).status === 200 && (await mine()).state === "on");
  ok("a dead address ends it", (await hook(dead)).status === 200 && (await hook(dead)).status === 200 && (await mine()).state === "bounced", await mine());
  const told = await q(`select id from notification where recipient_id = $1 and title = 'Emails to you have stopped'`, [mum]);
  const listed = await api("/api/read/notifications", { token: parent }), list = listed.body?.rows ?? [];
  ok("she is told once, in the app, and can read it", told.length === 1 && list.some((r) => r.id === told[0].id), { told: told.length, status: listed.status, body: listed.body });
  await notice({ to: mum });
  ok("and it is never written to again", (await deliver()).length === 0);
  await q(`update email_bad_address set address_hash = '\\x00'`);
  await notice({ to: watcher, kind: "system" });
  reply = () => [422, { ErrorCode: 406 }]; await deliver(); reply = () => [200, {}];
  ok("Postmark refusing one as dead says the same", (await q(`select 1 from notification where recipient_id = $1 and title = 'Emails to you have stopped'`, [watcher])).length === 1);

  group("Confirm this address");
  await deliver();
  const [coachIn, scorerIn] = await Promise.all([login("coach@example.invalid"), login("scorer@example.invalid")]);
  const ask = (t) => api("/api/notifications/email/link", { method: "POST", token: t, body: {} });
  const linkIn = (m) => /Confirm this address:\n(\S+)/.exec(m.TextBody)[1];
  const press = async (url) => { const r = await fetch(url, { method: "POST" }); return { status: r.status, page: await r.text() }; };
  ok("signed out, none is sent", (await ask()).status === 401);
  const none2 = await ask(await login("walk.pupil@example.invalid"));
  ok("nor to a pupil, nor to somebody whose address is proven", none2.status === 409 && (await ask(await login("dso@example.invalid"))).status === 409);
  await q(`update email_link set asked_at = asked_at - interval '2 days'`);
  ok("Settings shows him his account's address, not proven", (await mine(coachIn)).toConfirm === "coach@example.invalid" && (await mine(coachIn)).askedAt === null);
  n = box.length;
  const asked = await ask(coachIn), first = box[n];
  ok("a link is sent, to that address alone", asked.status === 200 && box.length === n + 1 && first.To === "coach@example.invalid" && first.Headers.length === 0 && asked.body.askedAt !== null, asked);
  const token = linkIn(first).split("/").pop();
  ok("the answer doesn't hold it, and the database holds only its hash", token.length === 43 && !JSON.stringify(asked.body).includes(token) && (await q(`select 1 from email_link where token_hash = sha256(convert_to($1, 'UTF8'))`, [token])).length === 1);
  const seen2 = await fetch(linkIn(first)), seenPage = await seen2.text();
  ok("opening it (as a mail scanner does) proves nothing", seen2.status === 200 && (seenPage.match(/<button/g) ?? []).length === 1 && seen2.headers.get("referrer-policy") === "no-referrer" && (await mine(coachIn)).state === "no_address");
  await ask(scorerIn);
  const his = await press(linkIn(box.at(-1)));
  ok("another account's link proves that account's", his.status === 200 && (await mine(scorerIn)).state === "on" && (await mine(coachIn)).state === "no_address");
  const done = await press(linkIn(first));
  ok("the button proves it, and signs nobody in", done.status === 200 && /Address confirmed/.test(done.page) && !/coach|token/i.test(done.page) && (await mine(coachIn)).state === "on" && (await mine(coachIn)).address === "coach@example.invalid", done.page);
  const twice = await press(linkIn(first)), nobodys = await press(`${BASE}/api/email/confirm/${"x".repeat(43)}`);
  ok("used twice, or never one: the same answer", twice.status === 404 && twice.page === nobodys.page && nobodys.status === 404);
  await notice({ urgency: "high", to: coach, kind: "system" }); n = box.length; await worker.run();
  ok("emails are on from then", box.slice(n).some((m) => m.To === "coach@example.invalid" && /Stop these emails/.test(m.TextBody)));

  const typed = (await q(`insert into app_user (school_id, email, name, role) values ($1, 'walk.typed@example.invalid', 'Walk Typed', 'none') returning id`, [HIL]))[0].id;
  const typedIn = await login("walk.typed@example.invalid");
  await ask(typedIn); const old = linkIn(box.at(-1));
  await q(`update email_link set asked_at = now() - interval '61 minutes' where person_id = $1`, [typed]);
  ok("an hour old: no", (await press(old)).status === 404 && (await mine(typedIn)).state === "no_address");
  await ask(typedIn); const second = linkIn(box.at(-1));
  await q(`update app_user set email = 'walk.moved@example.invalid' where id = $1`, [typed]);
  ok("sent to an address that is hers no longer: no", (await press(second)).status === 404 && (await mine(typedIn)).toConfirm === "walk.moved@example.invalid" && (await mine(typedIn)).askedAt === null);
  reply = () => [503, {}];
  const lost2 = await ask(typedIn);
  ok("Postmark down: said, and not one of her three", lost2.status === 503 && lost2.body.error === "not_sent" && (await q(`select 1 from email_link where person_id = $1`, [typed])).length === 2);
  reply = () => [200, {}]; n = box.length;
  const [t1, t2] = await Promise.all([ask(typedIn), ask(typedIn)]);
  ok("three a day, even two at once", [t1.status, t2.status].sort().join() === "200,429" && box.length === n + 1 && [t1, t2].find((t) => t.status === 429).body.error === "too_many_links", [t1, t2]);
  ok("...and the third works", (await press(linkIn(box.at(-1)))).status === 200 && (await mine(typedIn)).address === "walk.moved@example.invalid");
  await hook(JSON.stringify({ RecordType: "SpamComplaint", Email: "walk.moved@example.invalid" }));
  await q(`update email_link set asked_at = asked_at - interval '2 days'`);
  ok("reported as spam: not used, not offered, not asked for again", (await mine(typedIn)).state === "complained" && (await mine(typedIn)).toConfirm === null && (await ask(typedIn)).status === 409);

  group("A first-aider, the day before");
  // The database is asked as at noon today, whatever the hour is here: the door's own hours are db/99 §223's.
  const at = `((sa_today()::text || ' 12:00')::timestamp at time zone 'Africa/Johannesburg')`;
  const noon = { connect: () => appPool.connect(), query: (sql, p) => (/first_aid_email_next\(\)/.test(sql) ? db.query(sql.replace("first_aid_email_next()", `first_aid_email_next_at(${at})`), p) : appPool.query(sql, p)) };
  const aidWorker = startEmailWorker({ pool: noon, pollMs: 3600_000, log: (m) => logged.push(m), email: emailFromEnv(SETTINGS, { origin: BASE, production: false }) });
  await aidWorker.first;
  const director = await idOf("sarah@example.invalid");
  await q(`insert into ground (school_id, name) values ($1, 'Walk Oval')`, [HIL]);
  const [aidMatch] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status, ground_id)
    select $1, '1XI', 'Walk Visitors', ((sa_today() + 1)::text || ' 14:00')::timestamp at time zone 'Africa/Johannesburg', 'cricket', 'T20', 20, 'scheduled', g.id from ground g where g.name = 'Walk Oval' returning id, school_season_of(starts_at) as season`, [HIL]);
  await q(`insert into safeguarding_register (school_id, kind, season, version, agreed, body, signed_by) values ($1, 'first_aider_page', $2, 2, true, 'Walk: he does not go back on.', $3)`, [HIL, aidMatch.season, dso]);
  await q(`insert into match_first_aider (match_id, school_id, full_name, email, for_day, put_on_by, cert_reference, cert_issued, cert_expires)
    values ($1, $2, 'Walk Aider', 'walk.firstaid@example.invalid', sa_today() + 1, $3, 'WALK-1', sa_today() - 9, sa_today() + 300)`, [aidMatch.id, HIL, director]);
  const aids = () => box.filter((m) => m.To === "walk.firstaid@example.invalid");
  reply = () => [503, {}]; await aidWorker.run();
  ok("Postmark down: it is not written down as sent", aids().length === 0 && (await q(`select state from first_aid_reminder`)).map((r) => r.state).join() === "again");
  reply = () => [200, {}]; aidWorker.stop();
  const again = startEmailWorker({ pool: noon, pollMs: 3600_000, log: (m) => logged.push(m), email: emailFromEnv(SETTINGS, { origin: BASE, production: false }) });
  await again.first; await again.run();
  const [aid] = aids();
  ok("one email, once", aids().length === 1, aids().map((m) => m.Subject));
  ok("its subject: that they are the first-aider, tomorrow, and when", aid?.Subject === "You are the first-aider tomorrow, 14:00", aid?.Subject);
  ok("the match, the day, the ground and who to report to", / v Walk Visitors, \w+ \d+ \w+ at 14:00, at Walk Oval\. Report to C Hendricks\./.test(aid?.TextBody ?? ""), aid?.TextBody);
  ok("the way in: the address to sign in as, the link, and when the screen opens", (aid?.TextBody ?? "").includes(`sign in as walk.firstaid@example.invalid with Google or an emailed link. Your first-aid screen opens at 12:00.\n${BASE}/app`), aid?.TextBody);
  ok("no child, and nothing medical", !/Pillay|Whitfield|allerg|injur|medic/i.test(`${aid?.TextBody} ${aid?.HtmlBody}`));
  await hook(JSON.stringify({ RecordType: "Bounce", Type: "HardBounce", Email: "walk.firstaid@example.invalid" }));
  await again.run();
  ok("it came back: not written to again", aids().length === 1 && (await q(`select state from first_aid_reminder`))[0]?.state === "came_back");
  await q(`select first_aid_remind_at(${at})`);
  const [tell] = await q(`select n.body, u.email from notification n join app_user u on u.id = n.recipient_id where n.title = 'Tell your first-aider about tomorrow'`);
  ok("and whoever put them on is asked to tell them", tell?.email === "sarah@example.invalid" && /SCRBRD's email to Walk Aider came back, so tell Walk Aider yourself/.test(tell.body), tell);

  // An address Postmark will not take (412: an account waiting for approval) is the first in the queue, and nobody waits behind it.
  await q(`delete from first_aid_reminder`); await q(`delete from notification where title like '%first-aider%' and subject_id = $1`, [aidMatch.id]); await q(`update match_first_aider set email = 'walk.refused@example.invalid' where match_id = $1`, [aidMatch.id]);
  const picky = (m) => (/^(walk\.refused|parent)@/.test(m.To) ? [422, { ErrorCode: 412 }] : [200, {}]);
  reply = picky; await later(); await q(`delete from email_outbox where sent_at is null`);
  await q(`delete from email_bad_address`); await q(`update email_person set stopped_at = null, attempts = 0`);
  for (const [id, address] of [[mum, "parent@example.invalid"], [coach, "coach@example.invalid"]]) await q(`insert into email_confirmed (person_id, address_hash) values ($1, email_address_hash($2)) on conflict (person_id) do update set address_hash = excluded.address_hash`, [id, address]);
  await q(`update auth_identity set revoked_at = now() where user_id = $1 and provider_uid like 'walk-%'`, [mum]);
  await notice({ urgency: "high", to: mum, kind: "system" }); await notice({ urgency: "high", to: coach, kind: "system" });
  n = box.length; const from = logged.length; await again.run();
  const went = box.slice(n).map((m) => m.To);
  ok("a first-aider's refused, and a parent's refused: the coach's email goes in the same minute", went.join() === "coach@example.invalid", [went, logged.slice(from)]);
  ok("theirs is final; hers is counted and tried later, as any refused for its own sake", (await q(`select state from first_aid_reminder`)).map((r) => r.state).join() === "refused"
    && (await q(`select attempts, last_error, retry_at > now() as later from email_person where person_id = $1`, [mum])).map((r) => `${r.attempts} ${r.last_error} ${r.later}`).join() === "1 postmark_422_412 true", await q(`select attempts, last_error, retry_at from email_person where person_id = $1`, [mum]));
  ok("...and nothing about it stops the next round", !logged.slice(from).some((m) => /did not take one/.test(m)), logged.slice(from));
  await q(`select first_aid_remind_at(${at})`);
  const said = await q(`select n.body from notification n where n.title = 'Tell your first-aider about tomorrow' and n.expires_at > now()`);
  ok("whoever put them on reads that SCRBRD could not email them, and to tell them", said.length === 1 && /SCRBRD could not email Walk Aider, so tell Walk Aider yourself/.test(said[0].body), said);
  reply = () => [200, {}]; again.stop();

  const words = logged.join("\n") + server.said;
  ok("no address, notice or token is in a log", !/@example|Walk:|walk-not-a-key/.test(words) && !words.includes(token), words.match(/.*(@example|Walk:|walk-not-a-key).*/)?.[0]);
  group("Too many tries");
  let last = 200; for (let i = 0; i < 70 && last !== 429; i++) last = (await fetch(`${BASE}/api/email/postmark`, { method: "POST", headers: { "x-forwarded-for": "203.0.113.9" }, body: dead })).status;
  ok("the doors are limited", last === 429);
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e);
} finally {
  worker?.stop();
  if (server && server.exitCode === null) await down(server);
  await clean().catch(() => {});
  await q(`update email_delivery_switch set is_on = false`).catch(() => {});
  await appPool.end(); await db.end(); stand.close();
}
console.log(`\nemail: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
