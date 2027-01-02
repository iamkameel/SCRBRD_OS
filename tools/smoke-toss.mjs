#!/usr/bin/env node
/**
 * The toss, and the moment it stops being editable.
 *
 * Third instance of the same disease as the squad: `match` carried
 * toss_won_by/toss_decision since the first migration, the scorer's setup
 * wizard collects both, and nothing ever wrote them. The toss lived in one
 * browser's React state, decided that session's innings order, and vanished.
 *
 * Worse than merely unsaved: the winner was free text holding a school's
 * display name, and a fixture's away side is free text too. Nothing tied the
 * toss winner to either team playing, so who bats first — the fact the whole
 * innings order rests on — was not computable from the data at all.
 *
 * This walk proves the toss is now a side, that the server derives who bats,
 * and that the answer freezes the moment a delivery exists.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-toss.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8810);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-toss-secret" },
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
const login = async (email) => (await api("/api/auth/dev-login", {
  method: "POST", body: { email, deviceId: "device-toss" } })).body?.token;
const callToss = (match, token, wonBy, decision) =>
  api(`/api/matches/${match}/toss`, { method: "POST", token, body: { wonBy, decision } });

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const scorer    = await login("scorer@example.invalid");     // scoring.start over {1XI}
  const spectator = await login("spectator@example.invalid");  // fixture.read only
  const parent    = await login("parent@example.invalid");
  const u14coach  = await login("u14coach@example.invalid");   // a coach, but of U14A

  const newMatch = async (team = "1XI") => (await q(
    `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
     values ($1,$2,'Michaelhouse', now() + interval '20 minutes','T20',20,'scheduled') returning id`,
    [HIL, team]))[0].id;

  const m = await newMatch();

  group("The scorer calls the toss");
  const first = await callToss(m, scorer, "home", "bat");
  ok("it is recorded", first.status === 200);
  ok("the winner comes back as a side, not a school name", first.body?.wonBy === "home");
  ok("the decision comes back", first.body?.decision === "bat");
  // The whole point of the move. The server answers this; before, every client
  // worked it out for itself from a name that matched neither side reliably.
  ok("the server says who bats first", first.body?.batsFirst === "home");
  ok("the call is timestamped", !!first.body?.calledAt);
  const stored = await q(`select won_by, decision, called_by from match_toss where match_id = $1`, [m]);
  ok("one row, not two", stored.length === 1);
  ok("who called it is recorded", !!stored[0].called_by);

  group("Who bats first, all four ways round");
  // Won and chose to bat → they bat. Won and chose to bowl → the other side.
  // Trivial arithmetic, and it is only expressible because the winner is a side.
  const combos = [
    ["home", "bat",  "home"], ["home", "bowl", "away"],
    ["away", "bat",  "away"], ["away", "bowl", "home"],
  ];
  for (const [wonBy, decision, expected] of combos) {
    const r = await callToss(m, scorer, wonBy, decision);
    ok(`${wonBy} won and elected to ${decision} → ${expected} bats`,
       r.status === 200 && r.body?.batsFirst === expected);
  }

  group("Correcting a mistyped toss, before a ball is bowled");
  // A typo at the coin is a typo, not history. It is only after the first
  // delivery that changing it rewrites something people have read.
  await callToss(m, scorer, "home", "bat");
  const fixed = await callToss(m, scorer, "away", "bowl");
  ok("the correction is accepted", fixed.status === 200);
  ok("and it is the correction that stands", fixed.body?.batsFirst === "home");
  ok("still one row", (await q(`select 1 from match_toss where match_id = $1`, [m])).length === 1);

  group("Not before the pad opens, 30 minutes before the match (db/253)");
  const early = await newMatch();
  const startsIn = (/** @type {string} */ t) => q(`update match set starts_at = now() + $2::interval where id = $1`, [early, t]);
  const claim = async (/** @type {string} */ token) => (await api(`/api/matches/${early}/session/claim`, { method: "POST", token, body: { device: "device-toss" } })).body;
  const written = async () => (await q(`select (select count(*) from match_toss where match_id = $1) + (select count(*) from scoring_session where match_id = $1) + (select count(*) from ball_event where match_id = $1) as n`, [early]))[0].n;
  await startsIn("31 minutes");
  const shutToss = await callToss(early, scorer, "home", "bat");
  ok("31 minutes before, the toss is refused and says when", shutToss.status === 409 && shutToss.body?.error === "pad_not_open" && shutToss.body?.opensInMs > 0 && shutToss.body?.opensInMs <= 60e3);
  const shutPen = await claim(scorer);
  ok("...and so is the pen", shutPen?.ok === false && shutPen?.reason === "pad_not_open" && !!shutPen?.opensAt);
  const told = await claim(parent);
  ok("a parent is refused as ever, and not told the time", told?.ok !== true && told?.reason !== "pad_not_open" && !told?.opensAt);
  ok("nothing is written", Number(await written()) === 0);
  await startsIn("29 minutes");
  ok("29 minutes before, both are taken", (await claim(scorer))?.ok === true && (await callToss(early, scorer, "home", "bat")).status === 200);
  await startsIn("7 days");
  ok("moved a week on, it is shut again", (await callToss(early, scorer, "home", "bowl")).body?.error === "pad_not_open");
  await startsIn("20 minutes");
  const penNow = await claim(scorer);
  const bowled = await api(`/api/matches/${early}/events`, { method: "POST", token: scorer, body: { events: [
    { kind: "innings_start", battingTeam: "1XI", squad: [1, 2, 3].map((n) => ({ id: `h${n}`, name: `h${n}` })), bowlingSquad: [1, 2, 3].map((n) => ({ id: `a${n}`, name: `a${n}` })), overs: 1 },
    { kind: "batters", striker: "h1", nonStriker: "h2" }, { kind: "bowler", bowler: "a1" }, { kind: "ball", type: "run", value: 1 },
  ].map((payload, i) => ({ epoch: penNow?.epoch, innings: 0, clientSeq: i + 1, idempotencyKey: `early-${early}-${i}`, clientTs: Date.now(), deviceId: "device-toss", payload })) } });
  ok("a ball is bowled", bowled.body?.accepted?.length === 4);
  await startsIn("7 days");
  ok("a match that has begun is never shut", (await claim(scorer))?.ok === true);

  group("Once play starts the toss is settled");
  // The precondition is a delivery in the log, inserted directly: this is
  // about what the trigger does once one exists, not about how it got there.
  const scorerUser = (await q(`select id from app_user where email = 'scorer@example.invalid'`))[0].id;
  // A dot ball: a delivery says what it was (db/43 refuses one with no type).
  await q(
    `insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id,
                             device_id, idempotency_key, client_seq, client_ts, kind, ball_type, value, payload)
     values ($1, $2, 1, 1, 1, $3, 'device-toss', $4, 1, now(), 'ball', 'run', 0, '{}'::jsonb)`,
    [m, HIL, scorerUser, `toss-smoke-${Date.now()}-${Math.random()}`]);
  const late = await callToss(m, scorer, "home", "bat");
  ok("the change is refused", late.status === 409);
  ok("and named as locked, not as a validation error", late.body?.error === "toss_locked");
  ok("the message says play has started", /play has started/i.test(late.body?.detail || ""));
  // A coach told "invalid" has to guess. This one is told where to go instead.
  ok("and points at the amendment route", /amendment/i.test(late.body?.detail || ""));
  const after = await q(`select won_by, decision from match_toss where match_id = $1`, [m]);
  ok("the stored toss is untouched", after[0].won_by === "away" && after[0].decision === "bowl");

  group("A toss confirmed wrong is put right, before a ball is bowled (25 Dec 2026, db/227)");
  const tb = await newMatch();
  await callToss(tb, scorer, "home", "bat");
  const pen = await api(`/api/matches/${tb}/session/claim`, { method: "POST", token: scorer, body: { device: "device-toss" } });
  let cs = 0;
  const push = async (/** @type {any[]} */ payloads) => {
    const events = payloads.map((payload) => ({ epoch: pen.body?.epoch, innings: 0, clientSeq: ++cs, idempotencyKey: `tb-${tb}-${cs}`, clientTs: Date.now(), deviceId: "device-toss", payload }));
    const r = await api(`/api/matches/${tb}/events`, { method: "POST", token: scorer, body: { events } });
    return { took: r.body?.accepted?.length === events.length, keys: events.map((e) => e.idempotencyKey), why: (r.body?.refused ?? []).map((x) => x.reason).join() };
  };
  const off = (/** @type {string[]} */ keys, innings = 0) => keys.map((target) => ({ kind: "void", target, innings }));
  const sq = (/** @type {string} */ p) => [1, 2, 3].map((n) => ({ id: `${p}${n}`, name: `${p}${n}` }));
  const starts = (/** @type {string} */ team, /** @type {string} */ p, /** @type {string} */ o) => ({ kind: "innings_start", battingTeam: team, squad: sq(p), bowlingSquad: sq(o), overs: 1 });
  const open1 = await push([starts("1XI", "h", "a"), { kind: "batters", striker: "h1", nonStriker: "h2" }]);
  ok("the innings opens on the wrong answer", open1.took);
  ok("the toss is locked while it stands", (await callToss(tb, scorer, "away", "bat")).body?.error === "toss_locked");
  ok("the start is not taken from under the openers", (await push(off([open1.keys[0]]))).why === "void_foundation");
  ok("the opening goes back, last entry first", (await push(off([...open1.keys].reverse()))).took);
  const spare = (await api("/api/auth/dev-login", { method: "POST", body: { email: "scorer@example.invalid", deviceId: "device-toss-2" } })).body?.token;
  ok("not for a phone that doesn't hold the pen", (await callToss(tb, spare, "away", "bat")).body?.error === "toss_locked");
  const again = await callToss(tb, scorer, "away", "bat");
  ok("whoever holds the pen answers it again", again.status === 200 && again.body?.batsFirst === "away");
  ok("one toss, and the first answer still in the log", (await q(`select 1 from match_toss where match_id = $1`, [tb])).length === 1
    && (await q(`select payload->>'battingTeam' as t from ball_event where match_id = $1 and seq = 1`, [tb]))[0].t === "1XI");
  ok("no innings in the live score meanwhile", (await q(`select 1 from match_live_score where match_id = $1`, [tb])).length === 0);
  const open2 = await push([starts("Michaelhouse", "a", "h"), { kind: "batters", striker: "a1", nonStriker: "a2" }, { kind: "bowler", bowler: "h1" }, { kind: "ball", type: "run", value: 1 }]);
  ok("the innings opens on the right one, and is scored", open2.took);
  ok("then the toss is locked again", (await callToss(tb, scorer, "home", "bat")).body?.error === "toss_locked");
  ok("and with a ball in it, the opening stays", (await push(off([open2.keys[0]]))).why === "void_foundation");
  const end1 = await push([{ kind: "innings_end", reason: "declared", confirmed: { runs: 1, wickets: 0, balls: 1 } }]);
  const open3 = await push([{ ...starts("1XI", "h", "a"), target: 2, innings: 1 }]);
  ok("a second innings started too soon", end1.took && open3.took);
  ok("...goes back to the break", (await push(off(open3.keys, 1))).took && (await q(`select match_current_innings($1) as i`, [tb]))[0].i === 0);
  ok("...and the first is opened again, and scored on", (await push(off(end1.keys))).took && (await push([{ kind: "ball", type: "run", value: 2 }])).took);
  ok("...and reads as one innings", JSON.stringify(await q(`select innings, runs::int from match_live_score where match_id = $1`, [tb])) === '[{"innings":0,"runs":3}]');

  group("Calling the toss is authorised like everything else");
  const m2 = await newMatch();
  ok("a spectator cannot", (await callToss(m2, spectator, "home", "bat")).status === 403);
  ok("a parent cannot", (await callToss(m2, parent, "home", "bat")).status === 403);
  // Scoped, not just role-gated: a U14 coach has no business on the 1XI match.
  ok("a coach of another team cannot", (await callToss(m2, u14coach, "home", "bat")).status === 403);
  ok("nothing was written", (await q(`select 1 from match_toss where match_id = $1`, [m2])).length === 0);
  // The seeded scorer's assignment carries team_code NULL, and NULL on an
  // ASSIGNMENT widens: they score anything at their school. That is the seed's
  // choice, not an accident, and app_user.teams='{1XI}' does not narrow it —
  // authority is role_assignment, not the display column.
  const m3 = await newMatch("U16B");
  ok("a school-wide scorer reaches another team's fixture",
     (await callToss(m3, scorer, "home", "bat")).status === 200);

  // The tightest scope the model has, and the one the roles module calls
  // normal for a scorer: assigned to a single fixture, so scoring one match
  // never becomes standing authority over the school's whole programme.
  const m5 = await newMatch();
  const m6 = await newMatch();
  // Idempotent: this walk is meant to be rerunnable without a --reset, and a
  // fixed email plus a fresh fixture each run means the assignment has to be
  // replaced rather than piled up. Two scorer assignments for one person would
  // silently widen the scope and quietly pass the test below.
  const fixtureScorer = (await q(
    `insert into app_user (school_id, email, name, role)
     values ($1, 'onefixture@example.invalid', 'One Fixture', 'scorer')
     on conflict (email) do update set name = excluded.name returning id`, [HIL]))[0].id;
  await q(`delete from role_assignment where person_id = $1`, [fixtureScorer]);
  await q(
    `insert into role_assignment (person_id, role, school_id, fixture_id)
     values ($1, 'scorer', $2, $3)`, [fixtureScorer, HIL, m5]);
  const onlyOne = await login("onefixture@example.invalid");
  ok("a fixture-scoped scorer calls the toss on their own match",
     (await callToss(m5, onlyOne, "home", "bat")).status === 200);
  ok("and cannot on the fixture next door",
     (await callToss(m6, onlyOne, "home", "bat")).status === 403);

  group("The request has to name a side and a choice");
  const m4 = await newMatch();
  // The old format. A school name is exactly what this table stopped accepting,
  // and the refusal has to be explicit rather than a silent NULL.
  ok("a school name is not a side", (await callToss(m4, scorer, "Hilton College", "bat")).status === 400);
  ok("nor is a team code", (await callToss(m4, scorer, "1XI", "bat")).status === 400);
  ok("a missing winner is refused", (await callToss(m4, scorer, undefined, "bat")).status === 400);
  ok("a made-up decision is refused", (await callToss(m4, scorer, "home", "field")).status === 400);
  ok("a missing decision is refused", (await callToss(m4, scorer, "home", undefined)).status === 400);
  ok("and none of it was written", (await q(`select 1 from match_toss where match_id = $1`, [m4])).length === 0);

  group("The toss reaches the read path");
  const read = await api("/api/read/matches", { token: scorer });
  const row = read.body?.rows?.find((r) => r.id === m);
  ok("the fixture carries its toss", row?.toss_won_by === "away" && row?.toss_decision === "bowl");
  ok("and who bats first, computed by the server", row?.bats_first === "home");
  const untossed = read.body?.rows?.find((r) => r.id === m2);
  ok("a fixture with no toss says so rather than guessing",
     untossed && untossed.toss_won_by === null && untossed.bats_first === null);

  group("No table is protected only by nobody having looked at it yet");
  // match_toss is the third table added to this schema in as many features,
  // and nothing in the suite would have failed if it had shipped with row
  // security off. Every existing table already passes, so the guard costs
  // nothing today and fails loudly the first time one does not — which is the
  // only moment it matters.
  const unprotected = await q(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
      order by 1`);
  ok(`every table has row security on${unprotected.length ? ": " + unprotected.map(r => r.relname).join(", ") : ""}`,
     unprotected.length === 0);
  // RLS enabled with no policy means default deny, which is a legitimate
  // choice (login_code is exactly that) but never an accidental one. These are
  // the tables where that was decided on purpose; anything else joining them
  // is a new decision that should be made deliberately, not discovered later.
  // schema_migration is the migrator's ledger (tools/migrate.mjs): the owner
  // writes and reads it, and the application role has no business with it.
  // pad_resume_jti (db/50) is the resume credential's spent one-time ids:
  // read and written only inside pad_resume_spend(), by nobody else.
  // dls_resource_table and dls_resource (db/75, SCRBRD-130 R2) are the DLS
  // table: read and written only through db/75's operator functions and
  // dls_table_for_match(), whose cells no route returns (design D6).
  // auth_identity and pending_claim (db/81, SCRBRD-140) are login_code's
  // shape for Google sign-in: read and written only through db/81's
  // functions, the provider's uid never returned to anybody.
  // auth_epoch and auth_session (db/85, GA-I03) are the same shape for the
  // session check: read and written only through db/85's functions; whoever
  // could write the epoch could bring a stolen token back.
  // school_register (db/92) and request_cooldown (db/93, SCRBRD-140 phase 2)
  // are the same shape again: read and written only through db/92's and
  // db/93's functions, which decide who may see a row (an uploader's list, a
  // DSO's lift); a policy would be a second door beside them.
  // passport_union_read (db/124) is the union passport's read log: written
  // only by passport_union_log() inside passport()/passport_name(), read only
  // through passport_union_reads(), which answers the boy's family alone. No
  // application privilege and no policy, by design (Fable's red-team, 30 Oct).
  // milestone_family_notice (db/140, RECOGNITION R4) records which guardian
  // was told of which mark: written and read only inside db/140's notice
  // functions, never public (N4), no policy by design.
  // recognition_audit (db/142, RECOGNITION R6) is the honours audit:
  // append-only, written by honour_audit() and read only through audit_log()
  // (N3), no policy by design.
  // ball_log_pin (db/152, read speed) holds the one fingerprint
  // ball_log_repin() recorded: read only by ball_log_pinned() (SECURITY
  // DEFINER), written only by ball_log_repin(); no application privilege
  // and no policy, by design.
  // pupil_claim (db/168, SCRBRD-140 Migration A) is a pupil's "I am a pupil
  // here": RLS on, nothing granted to scrbrd_app, read and written only
  // through db/168's SECURITY DEFINER functions (pupil_claim_send(),
  // my_pupil_state(), the office's pupil_claims() and its decisions, the
  // purge), which decide who sees a row.
  // player_born_change (db/172) is every change to a boy's date of birth:
  // RLS on, nothing granted to scrbrd_app, written only by the trigger
  // player_born_record() and read only through player_born_changes(), the
  // office's (N1). No policy, by design.
  // No policy, by design, like pending_claim and school_register.
  // pupil_signin_consent (db/169, SCRBRD-140 Migration B) is every yes and
  // no for a pupil's own sign-in, append-only: RLS on, nothing granted to
  // scrbrd_app, written by pupil_signin_consent_set(), the office's
  // pupil_signin_office_set(), the terms trigger and the paste's carry-over,
  // read only by db/169's SECURITY DEFINER question and pupil_signin_state(),
  // which decide who reads what of it. No policy, by design (db/81's shape).
  // family_register (db/174, SCRBRD-140 Migration C) is the family list: a
  // child, an address and a kind the office listed in advance. RLS on,
  // nothing granted to scrbrd_app, read and written only through db/174's
  // SECURITY DEFINER functions (the office's upload, list, withdraw and
  // clear; the claim from a request), which decide who sees a row. No
  // policy, by design (school_register's shape).
  const DELIBERATELY_NO_POLICY = new Set(["login_code", "schema_migration", "pad_resume_jti", "dls_resource_table", "dls_resource",
                                          "auth_identity", "pending_claim", "auth_epoch", "auth_session",
                                          "school_register", "request_cooldown", "passport_union_read",
                                          "milestone_family_notice", "recognition_audit", "ball_log_pin",
                                          "pupil_claim", "pupil_signin_consent", "player_born_change",
                                          "family_register",
                                          // db/252: each go at a boy's two words, and the addresses that wait, as hashes: db/252's definers alone.
                                          "pupil_claim_go", "pupil_claim_wait",
                                          // ...an account added by hand, the second person's yes to a page or to a link, and a link paused.
                                          "pupil_added", "pupil_second_said", "guardian_link_word",
                                          // db/173: who wrote an ID number and when, never the number; the trigger's alone.
                                          "player_id_number_change",
                                          // db/175: every agreement of a guardian's terms; the trigger's and the owner's alone.
                                          "guardian_terms_record",
                                          // db/176: each refused try at a boy's missing date of birth, never the date; "Record it"'s doors alone.
                                          "player_born_refusal",
                                          // db/182: when each match was finished (the director's 48 hours): RLS on, nothing
                                          // granted to scrbrd_app, written by its trigger alone, read only by db/182's
                                          // SECURITY DEFINER reads (match_official_state, results_to_confirm, the sweep).
                                          "match_completion",
                                          // db/182: the reminder sweep's ledger (one per reader per day): RLS on, nothing
                                          // granted to scrbrd_app, read and written by result_ack_reminders() alone.
                                          "result_ack_reminder",
                                          // db/183 (K2): who decides a finished match's check book: RLS on, nothing granted
                                          // to scrbrd_app, written by the finish's trigger and check_book_umpire_reassign(),
                                          // read only by db/183's SECURITY DEFINER functions.
                                          "check_book_umpire",
                                          // db/188: what followed a corrected date of birth (one row per link, sheet or fixture),
                                          // never public; written by the after-step and the office's two doors, read only
                                          // through born_followups() and born_links_to_review(), the office's.
                                          "player_born_change_item",
                                          // db/190: which notices a corrected date of birth wrote, and to whom, never public;
                                          // written by the follow-through and the confirm step, read only through
                                          // born_notice_is_mine() (the notice's own door) and the preview.
                                          "player_born_notice",
                                          // db/195 (SCORER_MISSING D1): who holds a match's away pen, one row a match:
                                          // RLS on, nothing granted to scrbrd_app, written by scoring_away_pen_take() and
                                          // its hand-back trigger, read only by db/195's SECURITY DEFINER functions.
                                          "match_away_pen",
                                          // db/196: the team links, the bulk decline's ledger and the coach's confirm record:
                                          // RLS on, nothing granted to scrbrd_app, read and written by db/196's definers alone.
                                          "team_invite", "team_invite_quiet", "team_invite_confirmation",
                                          // db/201: the availability reminders written (one per fixture, boy, guardian,
                                          // threshold and start) and the notices told when someone else answers: RLS on,
                                          // nothing granted to scrbrd_app, read and written by db/201's definers alone.
                                          "availability_reminder", "availability_answer_told",
                                          // db/202: the push outbox and its switch, the owner's alone
                                          "notification_push_job", "push_delivery_switch",
                                          // db/214: the email outbox, its switch, and who has stopped, bounced or confirmed: its functions alone.
                                          "email_delivery_switch", "notification_email_job", "email_person", "email_outbox", "email_bad_address", "email_link", "email_confirmed",
                                          // RLS on, nothing granted to scrbrd_app, each read and written by its own migration's definers alone:
                                          // db/216, a boy whose parents the office alone links, and who has read the links;
                                          "guardian_link_mark", "guardian_link_reading",
                                          // db/220, a phone's own key for staying signed in, its challenges and its switch;
                                          "auth_device_key", "stay_challenge", "stay_switch",
                                          // db/221, the groundsman's words, who let a match stand, and the closures and notices they made;
                                          "ground_word", "ground_word_stand", "ground_word_closure", "ground_word_notice",
                                          // db/264, the PIN of a boy with no email (as its HMAC), and the parents' codes a phone has opened;
                                          "pupil_pin", "phone_code_used", "pupil_pin_reset", "pupil_phone_added",
                                          // db/266, a parent asking from home: its own functions alone.
                                          "parent_asking",
                                          // db/267, a Google account a boy asked to add to his own sign-in: its own functions alone.
                                          "pupil_google",
                                          // db/269, a sponsor's placement ended early: its own functions alone.
                                          "sponsorship_ended",
                                          // db/231, the ground staff's log, and what it last wrote on the ground's own record;
                                          "ground_work", "ground_work_put",
                                          // db/234, the strips of a square, and which one a match is on;
                                          "ground_strip", "match_strip",
                                          // db/247, the ground staff's own routine, its answers to the rain, and what stops the work.
                                          "ground_routine", "ground_routine_skip", "ground_limit",
                                          // db/222, a school's own umpires; db/225, a coach's call on his friendly, on the day.
                                          "school_official", "fixture_day_call",
                                          // db/226: a boy who came off hurt, by its own four functions alone.
                                          "hurt_off",
                                          // db/239, a first-aider for one match: his line, what was tapped, and the page the DSO signed.
                                          "match_first_aider", "hurt_off_step", "safeguarding_register",
                                          // db/243: when a first-aider was reminded, how, and of what: db/243's definers alone.
                                          "first_aid_reminder",
                                          // db/254: the adult off the field, and a pupil's first-aid certificate: db/254's definers alone.
                                          "match_adult", "pupil_first_aid_certificate",
                                          // db/261: who said how a boy bats and bowls, and when: db/261's definers alone.
                                          "player_hand_change",
                                          // db/230: an email address put right, and from what: its own functions and the audit log's.
                                          "account_address_change",
                                          // db/232: a child's identity number, sealed, and who used it: db/232's definers alone.
                                          "player_identity_number", "identity_number_use",
                                          // db/236: two records said to be one boy, its log and its sorting: db/236's definers alone.
                                          "player_join", "player_join_event", "player_join_sorted",
                                          // db/233, a school's boarding houses and which boys board in each.
                                          "boarding_house", "boarder",
                                          // db/238: what SCRBRD asked, of whom and when, and that a boy's contacts were looked at.
                                          "ask_notice", "ask_item", "ask_clock", "contact_check",
                                          // db/251: an adult's work stopped by the safeguarding officer, and who was told of it: db/251's definers alone.
                                          "safeguarding_suspension", "safeguarding_suspension_told",
                                          // db/241: who phoned a new school before it was added: db/241's definers alone.
                                          "school_start",
                                          // db/209: the second sign-in step's switch, keys and confirmations: RLS on,
                                          // nothing granted to scrbrd_app, read by app_session_begin() and the gates' guard.
                                          "second_step_switch", "second_step_key", "second_step_confirmation",
                                          // db/212: its challenges, printed codes and wrong tries, every one a hash or a
                                          // count: RLS on, nothing granted to scrbrd_app, db/212's definers alone.
                                          "second_step_challenge", "second_step_code", "second_step_try",
                                          // db/255: each match's figures, worked out once, and whether they still stand: RLS on,
                                          // nothing granted to scrbrd_app, written by db/255's triggers and career_keep(), read
                                          // only through career_line, by whoever reads the match's balls.
                                          "career_kept", "career_match",
                                          // db/263: each match's result, worked out once, and what it was worked out from: RLS on,
                                          // nothing granted to scrbrd_app, read by match_result_compute() alone.
                                          "match_result_kept"]);
  const policyless = (await q(
    `select c.relname, count(p.polname)::int as policies
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       left join pg_policy p on p.polrelid = c.oid
      where n.nspname = 'public' and c.relkind = 'r'
      group by 1 having count(p.polname) = 0
      order by 1`)).filter((r) => !DELIBERATELY_NO_POLICY.has(r.relname));
  ok(`no table is silently unreachable${policyless.length ? ": " + policyless.map(r => r.relname).join(", ") : ""}`,
     policyless.length === 0);

} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (serverErr.length) console.log(serverErr.join("").slice(-1500));
} finally {
  await pool.end().catch(() => {});
  server.kill();
  console.log("\n" + "─".repeat(52));
  console.log(`TOSS SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
