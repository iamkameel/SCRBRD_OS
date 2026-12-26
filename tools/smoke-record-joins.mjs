#!/usr/bin/env node
/**
 * Two records of one boy, over HTTP (db/236, JOINING_TWO_RECORDS.md slice 1): every
 * refusal, in the code the screen has words for, and the one way through.
 *
 *   Without the keys the door says it can't be done yet. With them: no number; two
 *   birthdays; a sport office, a parent and another school; one person twice; a tick
 *   missing; a twin's number that shares six digits; both on one sheet; a closed
 *   record refused by the roster's own doors. Then it is joined, an injury on the old
 *   record stops the boy who is kept, two people undo it, and it is sorted.
 *   No answer, refusal or server line holds a number.
 *
 * Leaves the database as it found it, but for the use log and its people, shut.
 *   node tools/migrate.mjs --reset --seed && node tools/smoke-record-joins.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { noKeys, walkKeys } from "./walk-keys.mjs";
import { HIS, joinCast, OFFICE, PHYSIO, SCHOOL, SECOND, SPORT, TWINS } from "./record-join-cast.mjs";

const API_PORT = port(9291), API = `http://127.0.0.1:${API_PORT}`;
let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
/** @type {string[]} */ const heard = [];
/** @type {any} */ let proc;
async function serve(/** @type {any} */ keys) {
  if (proc) { proc.kill(); await new Promise((r) => proc.once("exit", r)); }
  proc = spawn(process.execPath, ["services/api/server.mjs"], { stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ...keys, ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key" } });
  for (const s of [proc.stdout, proc.stderr]) s.on("data", (/** @type {any} */ d) => heard.push(d.toString()));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${API}/api/health`)).ok) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 200)); }
  throw new Error("the API did not start");
}
/** @type {Map<string, string>} */ const tokens = new Map();
async function call(/** @type {string} */ who, /** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body = undefined) {
  if (!tokens.has(who)) tokens.set(who, (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: who, deviceId: "device-record-joins" }) })).json()).token);
  const r = await fetch(API + path, { method, headers: { authorization: `Bearer ${tokens.get(who)}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const t = await r.text(); heard.push(t);
  return { status: r.status, ...(t ? JSON.parse(t) : {}) };
}
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (/** @type {string} */ t, /** @type {any[]} */ p = []) => (await pool.query(t, p)).rows;
const cast = joinCast(q), I = cast.ids;
/** @type {string[]} */ const matches = [];
const FORMS = { keptForm: { kind: "admission", name: "Admission form, Walk", on: "2026-01-12" }, joinedForm: { name: "Admission form, Walk 2025", on: "2025-01-14" } };
const ask = (/** @type {string} */ who, other = I.old, more = {}) => call(who, "POST", `/api/players/${I.kept}/record-join`, { other, ...FORMS, ...more });
const said = (/** @type {any} */ r) => `${r.status} ${r.error ?? "ok"}`;
const is = (/** @type {string} */ n, /** @type {any} */ r, /** @type {string} */ w) => ok(n, said(r) === w, said(r));

try {
  await cast.setUp();
  await serve(noKeys());
  is("a number can't be kept, and that is said", await call(OFFICE, "POST", `/api/players/${I.kept}/identity-number`, { kind: "sa_id", number: HIS }), "503 numbers_not_kept_yet");
  is("no number on his record, no join", await ask(OFFICE), "422 not_proved");
  is("and nothing is decided without the keys", await call(SECOND, "POST", `/api/record-joins/${I.kept}/decide`, { answer: "join", schoolId: SCHOOL, kept: { kind: "sa_id", number: HIS }, joined: { kind: "sa_id", number: HIS } }), "503 numbers_not_kept_yet");
  ok("the list says so", (await call(OFFICE, "GET", `/api/schools/${SCHOOL}/record-joins`)).kept === false);

  await serve(walkKeys());
  is("his number goes on the record to keep", await call(OFFICE, "POST", `/api/players/${I.kept}/identity-number`, { kind: "sa_id", number: HIS }), "200 ok");
  is("his number typed on his old record is refused", await call(OFFICE, "POST", `/api/players/${I.old}/identity-number`, { kind: "sa_id", number: HIS }), "409 number_twice");
  await cast.inDoubt();
  is("the sport office may not ask", await ask(SPORT), "403 not_permitted");
  is("a coach may not ask", await ask("coach@example.invalid"), "403 not_permitted");
  is("nor another school's office", await ask("registrar.wes@example.invalid"), "403 not_permitted");
  is("nor see the two side by side", await call("coach@example.invalid", "GET", `/api/players/${I.kept}/record-join?other=${I.old}`), "403 not_permitted");
  is("a boy at another school is not said to be there", await ask(OFFICE, (await q(`select id from player where school_id <> $1 limit 1`, [SCHOOL]))[0].id), "403 not_permitted");
  is("a form with no name", await ask(OFFICE, I.old, { joinedForm: { name: "", on: "2025-01-14" } }), "422 forms_needed");
  is("a form not signed yet", await ask(OFFICE, I.old, { joinedForm: { name: "Admission form", on: "2099-01-14" } }), "422 form_in_future");
  is("a number in a form's name", await ask(OFFICE, I.old, { joinedForm: { name: `Form ${HIS}`, on: "2025-01-14" } }), "422 no_number_in_words");
  await q(`update player set born = '2013-03-05' where id = $1`, [I.twin]);
  is("two birthdays", await ask(OFFICE, I.twin), "422 born_differ");
  const [m] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status) values ($1, '1XI', 'Walk Parktown', now() - interval '20 days', 'cricket', 'T20', 20, 'complete') returning id`, [SCHOOL]);
  matches.push(m.id);
  await q(`alter table match_squad disable trigger user`);
  await q(`insert into match_squad (match_id, player_id, side) values ($1, $2, 'home'), ($1, $3, 'home')`, [m.id, I.kept, I.old]);
  await q(`alter table match_squad enable trigger user`);
  const both = await ask(OFFICE);
  ok("both in one match, and which", said(both) === "422 in_one_match" && both.said?.away === "Walk Parktown", JSON.stringify(both));
  await q(`delete from match_squad where match_id = $1 and player_id = $2`, [m.id, I.old]);

  // His old record's number is still kept as it was typed: nothing is compared, or joined, until it is sealed.
  const typed = async (/** @type {string | null} */ n, /** @type {string} */ id) => {
    await q(`alter table player disable trigger user`); await q(`update player set id_number = $2 where id = $1`, [id, n]); await q(`alter table player enable trigger user`); };
  await typed(TWINS, I.twin); await q(`update player set born = '2013-03-04' where id = $1`, [I.twin]);
  is("a number not locked yet, on the one to close", await ask(OFFICE, I.twin), "422 number_not_locked");
  is("or on the one to keep", await call(OFFICE, "POST", `/api/players/${I.twin}/record-join`, { other: I.old, ...FORMS }), "422 number_not_locked");
  await typed(null, I.twin);
  await q(`update player_identity_number set check_state = 'failed' where player_id = $1`, [I.old]);
  is("a number that failed its check, on the one to close", await ask(OFFICE), "422 not_proved");
  await q(`update player_identity_number set check_state = 'duplicate' where player_id = $1`, [I.old]);

  const asked = await ask(OFFICE);
  ok("asked", asked.status === 200 && asked.id, said(asked));
  is("asked twice", await ask(SECOND), "409 already_in_a_join");
  let J = asked.id; const decide = (/** @type {string} */ who, /** @type {string} */ a, /** @type {string} */ b, more = {}) =>
    call(who, "POST", `/api/record-joins/${J}/decide`, { answer: "join", schoolId: SCHOOL, kept: { kind: "sa_id", number: a }, joined: { kind: "sa_id", number: b }, seenKept: true, seenJoined: true, ...more });
  is("the one who asked may not decide", await decide(OFFICE, HIS, HIS), "403 second_person");
  is("nor the sport office", await decide(SPORT, HIS, HIS), "403 not_permitted");
  is("one box of two", await decide(SECOND, HIS, HIS, { seenJoined: false }), "422 documents_not_seen");
  is("one number of two", await decide(SECOND, HIS, HIS, { joined: {} }), "422 numbers_needed");
  is("a digit wrong", await decide(SECOND, HIS, HIS.slice(0, 12) + ((Number(HIS[12]) + 1) % 10)), "422 id_number_digit_wrong");
  is("a twin's number, which shares six digits", await decide(SECOND, HIS, TWINS), "422 not_proved");
  is("a twin's number for the other record", await decide(SECOND, TWINS, HIS), "422 not_proved");
  is("a passport", await decide(SECOND, HIS, HIS, { joined: { kind: "passport", country: "MZ", number: "AB123456" } }), "409 three_wrong");
  is("the third wrong number ended it", await decide(SECOND, HIS, HIS), "409 already_answered");
  J = (await ask(OFFICE)).id;
  is("no answer", await call(SECOND, "POST", `/api/record-joins/${J}/decide`, {}), "422 no_answer");
  is("only the asker takes it back", await call(SECOND, "POST", `/api/record-joins/${J}/decide`, { answer: "withdraw" }), "403 not_permitted");
  await q(`insert into injury (school_id, player_id, injury_type, date_injured, created_at) values ($1, $2, 'Walk ankle', sa_today() - 5, now() - interval '5 days')`, [SCHOOL, I.old]);
  const stopped = async () => (await call("coach2@example.invalid", "GET", "/api/read/injury_status")).rows?.some((/** @type {any} */ r) => r.player_id === I.kept)
    || (await call(PHYSIO, "GET", "/api/read/injury_status")).rows?.some((/** @type {any} */ r) => r.player_id === I.kept);
  ok("before, his old injury stops nobody", !(await stopped()));
  is("his number twice, from the document, by a second person", await decide(SECOND, HIS, HIS), "200 ok");
  is("answered once", await decide(SECOND, HIS, HIS), "409 already_answered");
  ok("his old injury stops him now", await stopped());

  // The closed record, by the doors of the app.
  is("no number goes on the closed record", await call(OFFICE, "POST", `/api/players/${I.old}/identity-number`, { kind: "passport", country: "MZ", number: "CD987654", replace: true }), "409 record_joined");
  const again = await call(OFFICE, "POST", "/api/players", { schoolId: SCHOOL, fullName: "W Dlamini", teamCode: "1XI", born: "2013-03-04" });
  ok("he can't be entered a third time, and she is told which record to use", again.status === 422 && /Walker Dhlamini/.test(again.others?.[0]?.joinedInto ?? ""), JSON.stringify(again));
  is("a physio is told, and not of an error", await call(PHYSIO, "POST", "/api/injuries", { playerId: I.old, injuryType: "Walk knee", severity: "minor", restricted: true, nextReviewOn: new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10), dateInjured: new Date().toISOString().slice(0, 10) }), "409 record_joined");

  is("undo with no reason", await call(OFFICE, "POST", `/api/record-joins/${J}/undo`, {}), "422 reason_needed");
  is("nobody has asked", await call(SECOND, "POST", `/api/record-joins/${J}/undo`, { confirm: true }), "422 nobody_asked");
  is("sorting before an undo", await call(OFFICE, "POST", `/api/record-joins/${J}/sort`, { kind: "injury", entry: I.old, whose: I.old, checkedWith: "Walk Physio" }), "422 not_undone");
  is("asked to undo", await call(OFFICE, "POST", `/api/record-joins/${J}/undo`, { why: "not_sure" }), "200 ok");
  is("asked twice", await call(SECOND, "POST", `/api/record-joins/${J}/undo`, { why: "not_sure" }), "409 undo_asked_already");
  is("the same person can't confirm", await call(OFFICE, "POST", `/api/record-joins/${J}/undo`, { confirm: true }), "403 second_person");
  const [i] = await q(`insert into injury (school_id, player_id, injury_type, date_injured) values ($1, $2, 'Walk back', sa_today()) returning id`, [SCHOOL, I.kept]);
  is("a second person confirms", await call(SECOND, "POST", `/api/record-joins/${J}/undo`, { confirm: true }), "200 ok");
  is("undone once", await call(SECOND, "POST", `/api/record-joins/${J}/undo`, { why: "not_sure" }), "409 not_joined");
  is("whose, with nobody asked", await call(OFFICE, "POST", `/api/record-joins/${J}/sort`, { kind: "injury", entry: i.id, whose: I.old, checkedWith: "" }), "422 who_said");
  is("whose, for a boy who is neither", await call(OFFICE, "POST", `/api/record-joins/${J}/sort`, { kind: "injury", entry: i.id, whose: I.twin, checkedWith: "Walk Physio" }), "422 no_such_entry");
  ok("until it is sorted it stops him", await stopped());
  is("whose", await call(OFFICE, "POST", `/api/record-joins/${J}/sort`, { kind: "injury", entry: i.id, whose: I.old, checkedWith: "Walk Physio" }), "200 ok");
  ok("and then it stops the other boy, not him", !(await stopped()));
  const list = await call(OFFICE, "GET", `/api/schools/${SCHOOL}/record-joins`);
  ok("the list has it, sorted, and no word of what the injury is", list.joins?.some((/** @type {any} */ j) => j.id === J && j.entries.length === 1 && j.entries[0].whose === I.old) && !/ankle|back/.test(JSON.stringify(list)), JSON.stringify(list));
  const all = heard.join("\n");
  ok("no number in any answer or server line", ![HIS, TWINS].some((n) => all.includes(n)) && !all.includes(HIS.slice(6)));
} finally {
  await q(`alter table match_squad enable trigger user`);
  await cast.tidy().catch((e) => { fail++; console.log("  ✗ tidy", e.message); });
  if (matches.length) await q(`delete from match where id = any ($1)`, [matches]).catch(() => {});
  proc?.kill(); await pool.end();
}
console.log(`\nrecord joins: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
