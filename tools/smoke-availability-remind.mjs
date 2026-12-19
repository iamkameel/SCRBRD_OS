#!/usr/bin/env node
/**
 * A parent who hasn't answered (docs/design/PARENT_UNANSWERED.md, build step
 * 2; db/201): the availability reminders and the notice when someone else
 * answers for her child, through the API as each person.
 *
 *   1. 72 AND 24 HOURS. The sweep (availability_reminders_at(), the clock the
 *      API's sweep asks at now()) writes one reminder to each guardian with a
 *      live, verified, agreed link to a boy nobody has answered for, 72 hours
 *      before the start and again 24 hours before; the 24-hour one stands in
 *      place of the 72-hour one. Opened, it names the boy and the fixture.
 *   2. NOBODY ELSE. Not the boy, not a guardian whose link is not verified,
 *      not one whose terms are waiting or withdrawn, not one whose link was
 *      revoked; and a parent about her own son, never another boy on his side.
 *   3. AN ANSWER STOPS IT. A boy answered for is not reminded about again.
 *   4. A MOVE RE-ARMS; A FIXTURE CALLED OFF SENDS NOTHING.
 *   5. Q6. The boy's answer, and the coach's, each tell his guardian once,
 *      saying who said what; a later answer takes the earlier notice back;
 *      her own answer ("Change it") tells nobody and takes it back too.
 *   6. THE PUSH IS A POINTER: what would travel for the reminder names no child.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-availability-remind.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { buildPayload } from "../services/api/notify/push-api.mjs";

const PORT = port(9201);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";   // R Pillay, 1XI; D Pillay is his parent
const BEKKER = "aaaaaaaa-0000-0000-0000-000000000002";   // T Bekker, 1XI; A Bekker is his parent
const ASK = "Availability: please answer";
const TOLD = "Availability: answered for your child";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => {
  if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 300)}`); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  // AVAILABILITY_REMINDERS stays unset: a dev-login server does not sweep on
  // its own (notify/availability-sweep.mjs), so every reminder here is one
  // this walk asked for, at the moment it named.
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-availability-remind-secret", AVAILABILITY_REMINDERS: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
/** @type {string[]} */
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));

/** @param {string} path @param {{ method?: string, token?: string, body?: unknown }} [o] */
const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (/** @type {string} */ email) => (await api("/api/auth/dev-login", {
  method: "POST", body: { email, deviceId: "device-availability-remind" } })).body?.token;

const pool = new pg.Pool({ connectionString: ownerUrl() });
/** @param {string} t @param {unknown[]} [p] */
const q = async (t, p) => (await pool.query(t, p)).rows;

/** The sweep as at n hours before a fixture's start (the owner's door). */
const sweep = async (/** @type {string} */ m, /** @type {number} */ h) =>
  (await q(`select availability_reminders_at(starts_at - make_interval(hours => $2)) n from match where id = $1`, [m, h]))[0].n;
/** This person's notices of one title about one fixture, as the API lists them. */
const listed = async (/** @type {string} */ token, /** @type {string} */ m, /** @type {string} */ title) =>
  ((await api("/api/read/notifications", { token })).body?.rows ?? []).filter((r) => r.subject_id === m && r.title === title);
/** Open a notice as this person (marks it read; a tiered notice's body). */
const open = async (/** @type {string} */ token, /** @type {string} */ id) =>
  (await api(`/api/notifications/${id}/read`, { method: "POST", token })).body;
const declare = (/** @type {string} */ m, /** @type {string} */ token, /** @type {unknown} */ body) =>
  api(`/api/matches/${m}/availability`, { method: "POST", token, body });
/** Every notice of the two, ever, to one person: past row security. */
const everTo = async (/** @type {string} */ person) =>
  (await q(`select count(*)::int c from notification where recipient_id = $1 and title in ($2, $3)`, [person, ASK, TOLD]))[0].c;

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── The stage: two fixtures of the 1st XI, and two mothers who may not be reminded ──
  const [fx] = await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
                         values ($1, '1XI', 'Remind Walk XI', now() + interval '5 days', 'T20', 20, 'scheduled') returning id`, [HIL]);
  const [cx] = await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
                         values ($1, '1XI', 'Remind Walk Called Off', now() + interval '9 days', 'T20', 20, 'scheduled') returning id`, [HIL]);
  const FX = fx.id, CX = cx.id;
  /** A new 1st XI boy, and a mother whose link is `verification` / `consent`. */
  const family = async (/** @type {string} */ tag, /** @type {string} */ verification, /** @type {string} */ consent) => {
    const [boy] = await q(`insert into player (school_id, team_code, full_name, surname, squad_no, playing_role, born)
                           values ($1, '1XI', $2, $3, 61, 'batter', (current_date - interval '17 years')::date) returning id`,
                          [HIL, `Remind ${tag}`, tag]);
    const [mum] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, 'parent') returning id`,
                          [HIL, `remind.${tag.toLowerCase()}@example.invalid`, `Remind Mother ${tag}`]);
    const [ra] = await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, current_date - 30) returning id`,
                         [mum.id, HIL]);
    await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                             consent_state, consent_version, consent_at, created_by, valid_from)
             values ($1, $2, 'parent', $3, case when $3 = 'verified' then '88888888-0000-0000-0000-00000000000c'::uuid end,
                     case when $3 = 'verified' then now() end, $4, case when $4 = 'granted' then 'popia-2026-01' end,
                     case when $4 = 'granted' then now() end, '88888888-0000-0000-0000-00000000000c', current_date - 30)`,
            [ra.id, boy.id, verification, consent]);
    return { boy: boy.id, mum: mum.id };
  };
  const unverified = await family("Unverified", "pending", "granted");
  const waiting = await family("Waiting", "verified", "pending");
  // Her terms agreed, then withdrawn (db/175 Q1: she still reads him; she is not reminded).
  const withdrawn = await family("Withdrawn", "verified", "granted");
  await q(`update assignment_subject set consent_state = 'withdrawn' where player_id = $1`, [withdrawn.boy]);
  // A link the office ended yesterday, and her guardian role revoked with it.
  const revoked = await family("Revoked", "verified", "granted");
  await q(`update assignment_subject set valid_until = current_date - 1 where player_id = $1`, [revoked.boy]);
  await q(`update role_assignment set active = false, revoked_at = now() where person_id = $1 and role = 'guardian'`, [revoked.mum]);

  const parent = await login("parent@example.invalid");          // D Pillay, R Pillay's parent
  const bekker = await login("parent.bekker@example.invalid");   // A Bekker, T Bekker's parent
  const boy    = await login("pillay@example.invalid");          // R Pillay himself
  const coach  = await login("coach@example.invalid");           // the 1st XI's coach, C Hendricks
  const unvMum = await login("remind.unverified@example.invalid");
  const waitMum = await login("remind.waiting@example.invalid");
  const [boyUser] = await q(`select id from app_user where email = 'pillay@example.invalid'`);
  const [parentUser] = await q(`select id from app_user where email = 'parent@example.invalid'`);
  ok("everybody signs in", [parent, bekker, boy, coach, unvMum, waitMum].every(Boolean));

  group("72 hours before: one reminder to each guardian of a boy nobody answered for");
  ok("80 hours before, nothing is due", (await sweep(FX, 80)) >= 0 && (await listed(parent, FX, ASK)).length === 0);
  await sweep(FX, 71);
  const mine = await listed(parent, FX, ASK);
  ok("D Pillay has one reminder about her son and this fixture", mine.length === 1 && mine[0].subject_person_id === PILLAY, mine);
  ok("...an availability notice, medium, read on open (its title in the list, no body)",
     mine[0]?.kind === "availability" && mine[0]?.urgency === "medium" && mine[0]?.tiered === true && mine[0]?.body == null);
  const opened = await open(parent, mine[0]?.id);
  ok("opened, it names him and the fixture, and asks for one of the three answers",
     /^Can R Pillay play v Remind Walk XI, /.test(opened?.notice?.body ?? "")
       && /Answer here: available, doubtful or not available\.$/.test(opened?.notice?.body ?? ""), opened);
  ok("A Bekker has hers about T Bekker", (await listed(bekker, FX, ASK)).some((r) => r.subject_person_id === BEKKER));
  ok("a second sweep an hour later writes none again", (await sweep(FX, 70)) >= 0 && (await listed(parent, FX, ASK)).length === 1);
  const pointer = buildPayload({ id: mine[0]?.id, title: mine[0]?.title, body: opened?.notice?.body });
  ok("what would travel to her phone is the pointer: no child's name, no fixture",
     !JSON.stringify(pointer).includes("Pillay") && !JSON.stringify(pointer).includes("Remind Walk")
       && pointer.message.notification.body === "You have a new notice.");

  group("Nobody else: not the boy, not an unverified link, not terms still waiting");
  ok("R Pillay, who has his own sign-in, has no reminder", (await listed(boy, FX, ASK)).length === 0 && (await everTo(boyUser.id)) === 0);
  ok("a mother whose link is not verified has none", (await listed(unvMum, FX, ASK)).length === 0 && (await everTo(unverified.mum)) === 0);
  ok("a mother whose terms are waiting has none", (await listed(waitMum, FX, ASK)).length === 0 && (await everTo(waiting.mum)) === 0);
  ok("a mother who withdrew her agreement has none", (await everTo(withdrawn.mum)) === 0);
  ok("a mother whose link was revoked has none", (await everTo(revoked.mum)) === 0);
  const bekkerAll = ((await api("/api/read/notifications", { token: bekker })).body?.rows ?? []).filter((r) => r.title === ASK);
  ok("A Bekker is reminded about her own son and nobody else on his side",
     bekkerAll.length > 0 && bekkerAll.every((r) => r.subject_person_id === BEKKER)
       && (await q(`select count(*)::int c from notification n join app_user u on u.id = n.recipient_id
                     where u.email = 'parent.bekker@example.invalid' and n.subject_person_id = $1`, [PILLAY]))[0].c === 0, bekkerAll);

  group("An answer stops it");
  ok("A Bekker answers for T Bekker", (await declare(FX, bekker, { playerId: BEKKER, status: "available" })).status === 200);
  ok("...and her reminder leaves her notices at once", (await listed(bekker, FX, ASK)).length === 0);
  ok("...and nobody is told of her own answer", (await listed(bekker, FX, TOLD)).length === 0);

  group("24 hours before: the last reminder, in place of the first");
  await sweep(FX, 23);
  const last = await listed(parent, FX, ASK);
  ok("D Pillay has one reminder standing, the 24-hour one", last.length === 1 && last[0].id !== mine[0]?.id, last);
  ok("...which says it starts within a day",
     /It starts within a day and nobody has answered yet\./.test((await open(parent, last[0]?.id))?.notice?.body ?? ""));
  ok("A Bekker, who answered, is not reminded", (await listed(bekker, FX, ASK)).length === 0
     && (await q(`select count(*)::int c from availability_reminder where match_id = $1 and player_id = $2 and threshold_hours = 24`, [FX, BEKKER]))[0].c === 0);
  ok("the boy still has none", (await everTo(boyUser.id)) === 0);

  group("A moved fixture re-arms; a fixture called off sends nothing");
  await q(`update match set starts_at = starts_at + interval '1 day' where id = $1`, [FX]);
  await sweep(FX, 80);
  ok("the reminders about the old start leave at the next sweep", (await listed(parent, FX, ASK)).length === 0);
  await sweep(FX, 71);
  ok("71 hours before the new start D Pillay is reminded again", (await listed(parent, FX, ASK)).length === 1);
  ok("...and so is A Bekker: her answer was about the old start", (await listed(bekker, FX, ASK)).length === 1);
  await q(`update match set status = 'abandoned' where id = $1`, [CX]);
  await sweep(CX, 71); await sweep(CX, 23);
  ok("an abandoned fixture reminds nobody",
     (await q(`select count(*)::int c from notification where subject_id = $1 and title = $2`, [CX, ASK]))[0].c === 0);

  group("Q6: the boy answers, then the coach; each time his mother is told once");
  ok("R Pillay answers for himself", (await declare(FX, boy, { playerId: PILLAY, status: "available" })).status === 200);
  ok("...his mother's reminder leaves", (await listed(parent, FX, ASK)).length === 0);
  let told = await listed(parent, FX, TOLD);
  ok("...and she has one notice that he answered", told.length === 1 && told[0].subject_person_id === PILLAY && told[0].urgency === "medium", told);
  ok("...saying who said what, and that she can change it",
     /^R Pillay said he is available for the fixture v Remind Walk XI, .*If that is not right, change it here\.$/.test((await open(parent, told[0]?.id))?.notice?.body ?? ""));
  ok("the boy is told nothing of his own answer", (await everTo(boyUser.id)) === 0);
  ok("the coach answers: doubtful", (await declare(FX, coach, { playerId: PILLAY, status: "doubtful" })).status === 200);
  const second = await listed(parent, FX, TOLD);
  ok("...she has one notice standing, not two", second.length === 1 && second[0].id !== told[0]?.id, second);
  ok("...naming the coach",
     /^The coach, C Hendricks, said R Pillay is doubtful for the fixture v Remind Walk XI, /.test((await open(parent, second[0]?.id))?.notice?.body ?? ""));
  ok("the coach reads none of the families' notices", (await listed(coach, FX, TOLD)).length === 0 && (await listed(coach, FX, ASK)).length === 0);

  group("\"Change it\": her own answer, as her, tells nobody and takes the notice back");
  ok("D Pillay changes it to not available", (await declare(FX, parent, { playerId: PILLAY, status: "unavailable" })).status === 200);
  ok("...the coach's notice leaves her list, and none is written for her own answer", (await listed(parent, FX, TOLD)).length === 0
     && (await q(`select count(*)::int c from notification where subject_id = $1 and title = $2 and retracted_at is null`, [FX, TOLD]))[0].c === 0);
  const row = ((await api(`/api/read/availability?matchId=${FX}`, { token: coach })).body?.rows ?? []).find((r) => r.player_id === PILLAY);
  ok("...and the side's sheet reads her answer, said by her", row?.status === "unavailable" && row?.declared_by_name === "D Pillay", row);
  ok("the told ledger names her as told twice and never as the teller",
     (await q(`select count(*)::int c from availability_answer_told where match_id = $1 and guardian_id = $2`, [FX, parentUser.id]))[0].c === 2
       && (await q(`select count(*)::int c from availability_answer_told where match_id = $1 and declared_by = $2`, [FX, parentUser.id]))[0].c === 0);

  group("The application asks the sweep at now(), and nothing more");
  const asApp = new pg.Pool({ connectionString: appUrl() });
  try {
    ok("availability_reminders() answers a count", Number((await asApp.query("select availability_reminders() n")).rows[0].n) >= 0);
    const refused = await asApp.query("select availability_reminders_at(now())").then(() => null, (e) => e.code);
    ok("...availability_reminders_at() at a moment of its choosing is refused", refused === "42501", refused);
    const ledger = await asApp.query("select count(*) from availability_reminder").then(() => null, (e) => e.code);
    ok("...and the ledger is not its to read", ledger === "42501", ledger);
  } finally { await asApp.end(); }
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", /** @type {any} */ (e)?.stack ?? e);
} finally {
  server.kill();
  await pool.end();
}

if (serverErr.length && fail) console.log(serverErr.join("").slice(-2000));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
