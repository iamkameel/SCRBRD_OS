#!/usr/bin/env node
/**
 * The roster, and the notice that a boy is ageing up.
 *
 * Two things that only make sense together. A coach can now see every child at
 * the school in outline — which is what makes it possible to find a player to
 * ask about, and what makes it possible to be TOLD about one. Without the
 * roster, a notice saying "consider L Mahlangu for U14A trials" would name a
 * child the recipient cannot look up.
 *
 * And correcting a boy's name (POST /api/players/:id/name): the office may,
 * full_name is the only column that moves, and a spectator, another school's
 * office and a bad name are each refused in plain words. And a boy leaving
 * the school and coming back (POST /api/players/:id/leave and /return,
 * db/180): the office's alone, his side cleared and given back, his
 * departure on the office's list and nobody else's. And his mother's leg
 * (db/187, DEPARTED_FAMILY §6): after the leaving, her my_children reads him
 * 'left' with the day, her notice is §6's first body, her session names him
 * among leftSubjects, the school's grounds and news are no longer hers; after
 * his return, he is 'enrolled' and the school hers again.
 *
 * The assertions that matter are the negative ones. A roster is a list of
 * children, and the whole argument for it is that it stays a list of children
 * rather than becoming a directory: name, side, age. Not an address, not a
 * guardian's phone number, not an ID number, not a medical record.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-roster.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ageGroupOf, seasonInHand, sideForGroup } from "@scrbrd/policy/teams";
import { roleGrants } from "@scrbrd/policy/roles";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8800);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();

let pass = 0, fail = 0;
const ok = (n, c, said = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, said); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-roster-secret" },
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
  method: "POST", body: { email, deviceId: "device-roster" } })).body?.token;
const read = async (r, token) => (await api(`/api/read/${r}`, { token })).body?.rows ?? [];

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  const first   = await login("coach@example.invalid");      // 1XI
  const second  = await login("coach2@example.invalid");     // 2XI
  const u14     = await login("u14coach@example.invalid");   // U14A
  const watcher = await login("watcher@example.invalid");    // spectator
  const parent  = await login("parent@example.invalid");

  group("Every coach sees every child at the school");
  const roster = await read("players", second);
  const teams = new Set(roster.map((p) => p.team_code));
  ok("a 2nd XI coach sees more than their own side", teams.size > 1);
  ok("...including the 1st XI", teams.has("1XI"));
  ok("...and the age groups", [...teams].some((t) => /^U\d/.test(t)));

  group("...in outline, and no further");
  ok("a name is on the roster", roster.every((p) => p.full_name));
  ok("a side is on the roster", roster.every((p) => p.team_code));
  // His age group is roster-tier: a coach considering a trial needs it, and so
  // does anyone avoiding a fifteen-year-old in a U13 side. The date is not
  // (Kameel, 30 Dec 2026: "Yes, own side only"; db/260).
  const others = roster.filter((p) => p.team_code !== "2XI");
  const elevens = await read("players", await login("coach@example.invalid")), mine = elevens.filter((p) => p.team_code === "1XI"), rest = elevens.filter((p) => p.team_code !== "1XI");
  const dates = new Map((await q(`select id, born, age_group_told(born, sa_today()) as g from player where school_id = '11111111-1111-1111-1111-111111111111' and born is not null`)).map((r) => [r.id, r.g]));
  ok("every boy's age group is on the roster, as his date works it out", roster.some((p) => p.age_group != null) && roster.every((p) => (p.age_group ?? null) === (dates.get(p.id) ?? null)));
  ok("the date of birth of a boy of another side is not", others.length > 0 && others.every((p) => p.born == null) && !others.some((p) => Object.values(p).some((v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v)))));
  ok("...and to the 1st XI's coach his own side's are, and nobody else's", mine.some((p) => p.born != null) && mine.every((p) => (p.born != null) === dates.has(p.id)) && rest.length > 0 && rest.every((p) => p.born == null));
  // Everything else stays with the side the boy plays for.
  ok("a home address is not", others.every((p) => p.address == null));
  ok("a guardian's details are not", others.every((p) => p.guardian == null));
  ok("a national ID number is not", roster.every((p) => p.id_number == null));

  group("The roster stops at the school gate");
  ok("no child from another school appears",
     roster.every((p) => p.school_id === "11111111-1111-1111-1111-111111111111"));

  group("And it is a coach's list, not everyone's");
  ok("a spectator reaches no roster at all", (await read("players", watcher)).length === 0);
  ok("a guardian still sees only their own child", (await read("players", parent)).length === 1);

  group("Who is over his side's age group: derived, not delivered (db/240)");
  // Worked out from a date that has been in the player row since he was
  // registered. Nothing is moved, and no birthday is in the row.
  const SEASON = seasonInHand().season;
  const over = (await q(`insert into player (school_id, team_code, full_name, playing_role, born) values ('11111111-1111-1111-1111-111111111111', 'U14A', 'Verify Over Group', 'batter', make_date($1::int - 15, 6, 14)) returning id`, [SEASON]))[0].id;
  const due = await read("band_changes", u14), his = due.find((d) => d.player_id === over);
  ok("the list names the boy who is over his side's group", !!his, JSON.stringify(due));
  ok("...his group and the season", Number(his?.next_band) === 15 && Number(his?.season) === SEASON);
  ok("...and the side suggested: his own group, the same letter, to his own side's coach", (his?.trial_for ?? []).join() === "U15A");
  ok("no birthday, nor when it falls, is in it", Object.keys(his ?? {}).every((k) => !/birth|born|turning|days/.test(k)), Object.keys(his ?? {}).join());
  ok("the seed's boys are all in sides of their own group", due.length === 1, JSON.stringify(due));
  ok("reading it moved nobody", (await q(`select team_code from player where id = $1`, [over]))[0].team_code === "U14A");

  group("Scoped like every other read");
  ok("another side's coach, who may not read his date of birth, does not", (await read("band_changes", second)).length === 0);
  ok("a spectator sees nothing", (await read("band_changes", watcher)).length === 0);
  ok("a guardian does not see another family's boy", (await read("band_changes", parent)).length === 0);
  await q(`delete from team_membership where player_id = $1`, [over]).catch(() => {});
  await q(`delete from player where id = $1`, [over]);

  group("An injury is still an event, and still delivered");
  // The distinction this whole change rests on: a birthday is arithmetic on
  // state, an injury is something that HAPPENED. No amount of looking at the
  // world afterwards tells you it was recorded on Tuesday, so it stays a row.
  const injuryAlerts = (await read("notifications", first)).filter((n) => n.kind === "injury");
  ok("an injury alert is still a notification row", injuryAlerts.length > 0);

  group("The client and the database agree about the step up");
  ok("U13C steps up to U14C, not U14A", sideForGroup(14, "U13C").join() === "U14C");
  ok("U16A steps up to every open side", sideForGroup(17, "U16A").length === 3);
  ok("the same group from the same date", ageGroupOf(`${SEASON - 14}-06-14`, `${SEASON}-03-01`) === 14);

  group("Correcting a boy's name: the office may, and only full_name moves");
  {
    const office  = await login("registrar@example.invalid");      // schooladmin, Hilton
    const wesHead = await login("registrar.wes@example.invalid");  // schooladmin, Westville
    const hilton = "11111111-1111-1111-1111-111111111111";             // the seed's Hilton
    // An invented boy, made for this walk alone, so no seeded name is touched.
    const [boy] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
       values ($1, 'U15A', 'Walkroster Renamee', 977, 'batter', current_date - interval '15 years')
       returning id, team_code, squad_no, born::text, surname, known_as`, [hilton]);
    // His own sign-in, its name drifted already, and a coach of his very name.
    const [mine] = await q(`insert into app_user (school_id, email, name, role, player_id)
       values ($1, 'walkroster.renamee@example.invalid', 'Walkroster R', 'player', $2) returning id`, [hilton, boy.id]);
    const [coach] = await q(`insert into app_user (school_id, email, name, role)
       values ($1, 'walkroster.namesake@example.invalid', 'Walkroster Renamee', 'coach') returning id`, [hilton]);
    const rename = (token, fullName, id = boy.id) => api(`/api/players/${id}/name`, { method: "POST", token, body: { fullName } });
    const nameNow = async () => (await q(`select full_name from player where id = $1`, [boy.id]))[0].full_name;

    const done = await rename(office, "  Walkroster   Renamed  ");
    ok("the office renames him, trimmed and with one space between words",
       done.status === 200 && done.body?.fullName === "Walkroster Renamed" && await nameNow() === "Walkroster Renamed");
    const [after] = await q(`select team_code, squad_no, born::text, surname, known_as from player where id = $1`, [boy.id]);
    ok("...and nothing else about him changed",
       after.team_code === boy.team_code && after.squad_no === boy.squad_no && after.born === boy.born
       && after.surname === boy.surname && after.known_as === boy.known_as);
    ok("...and the answer carries his id and the name, nothing more",
       JSON.stringify(Object.keys(done.body ?? {}).sort()) === JSON.stringify(["fullName", "playerId"]));

    // db/203 (Kameel, 23 Dec 2026: "Yes, both change together").
    const accounts = await q(`select id, name from app_user where id = any($1)`, [[mine.id, coach.id]]);
    ok("...the name on his own sign-in follows, and a coach's of the same name does not",
       accounts.find((a) => a.id === mine.id)?.name === "Walkroster Renamed" && accounts.find((a) => a.id === coach.id)?.name === "Walkroster Renamee", JSON.stringify(accounts));
    const told = await q(`select c.was, c.became, c.changed_by, n.title, n.body, n.recipient_id from account_name_change c
                            left join notification n on n.id = c.notice_id where c.player_id = $1`, [boy.id]);
    ok("...on record once, and he is told in words that carry no part of his name",
       told.length === 1 && told[0].was === "Walkroster R" && told[0].became === "Walkroster Renamed" && told[0].recipient_id === mine.id
       && /^Your school corrected your name on SCRBRD/.test(told[0].body) && !/Walkroster|Rename/.test(told[0].title + told[0].body), JSON.stringify(told));

    const empty = await rename(office, "   ");
    ok("an empty name is refused in words, and nothing is written", empty.status === 400 && empty.body?.error === "name_required" && await nameNow() === "Walkroster Renamed");
    const long = await rename(office, "x".repeat(81));
    ok("a name over 80 characters is refused", long.status === 400 && long.body?.error === "name_too_long");
    const [other] = await q(`select full_name from player where school_id = $1 and id <> $2 order by full_name limit 1`, [hilton, boy.id]);
    const twin = await rename(office, other.full_name.toUpperCase());
    ok("a name another boy at the school has is asked about, and not written", twin.status === 409 && twin.body?.error === "same_name" && twin.body.others?.length === 1 && await nameNow() === "Walkroster Renamed");

    ok("a spectator holds no player.profile.manage", !roleGrants("spectator", "player.profile.manage"));
    const byWatcher = await rename(watcher, "Walkroster Watcher");
    ok("...and is refused, with nothing written", byWatcher.status === 403 && byWatcher.body?.error === "not_permitted" && await nameNow() === "Walkroster Renamed");
    const byWes = await rename(wesHead, "Walkroster Westville");
    ok("another school's office is refused", byWes.status === 403 && await nameNow() === "Walkroster Renamed");
    const unsigned = await rename(null, "Walkroster Nobody");
    ok("signed out is refused", unsigned.status === 401 || unsigned.status === 403);
    const notAnId = await rename(office, "Walkroster Nobody", "not-a-uuid");
    ok("an id that is not a player's is refused, not a server error", notAnId.status === 403);
    ok("no refused rename touched his sign-in", (await q(`select count(*)::int c from account_name_change where player_id = $1`, [boy.id]))[0].c === 1);

    await q(`delete from app_user where id = any($1)`, [[mine.id, coach.id]]).catch(() => {});
    await q(`delete from player where id = $1`, [boy.id]).catch(() => {});
  }

  group("Putting a hand or an arm right later: whoever manages his profile, and nobody else");
  {
    const office  = await login("registrar@example.invalid");      // schooladmin, Hilton
    const wesHead = await login("registrar.wes@example.invalid");  // schooladmin, Westville
    const hilton = "11111111-1111-1111-1111-111111111111";
    const [boy] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
       values ($1, '1XI', 'Walkroster Hander', 979, 'batter', current_date - interval '16 years') returning id`, [hilton]);
    // The boy himself, signed in as a pupil of the side: not even his own hand.
    const [self] = await q(`insert into app_user (school_id, email, name, role, player_id)
       values ($1, 'walkroster.hander@example.invalid', 'Walkroster Hander', 'player', $2) returning id`, [hilton, boy.id]);
    await q(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'player', $2, '1XI')`, [self.id, hilton]);
    const pupil = await login("walkroster.hander@example.invalid");
    ok("the pupil is signed in", !!pupil);
    const style = (token, body, id = boy.id) => api(`/api/players/${id}/style`, { method: "POST", token, body });
    const now = async () => (await q(`select batting_style h, bowling_arm a, bowling_style s, team_code t, full_name n from player where id = $1`, [boy.id]))[0];

    const none = await now();
    ok("nothing is chosen for him", none.h === null && none.a === null && none.s === null);
    const set = await style(office, { battingStyle: "l", bowlingArm: "R", bowlingStyle: "S" });
    const after = await now();
    ok("the office puts it right", set.status === 200 && after.h === "L" && after.a === "R" && after.s === "S", JSON.stringify(set));
    ok("...and nothing else about him moved", after.t === "1XI" && after.n === "Walkroster Hander");
    const one = await style(office, { bowlingArm: null, bowlingStyle: "" });
    const cleared = await now();
    ok("a key sent empty is not known, a key left out is left alone", one.status === 200 && cleared.h === "L" && cleared.a === null && cleared.s === null);
    ok("a value outside the three letters is refused", (await style(office, { battingStyle: "X" })).body?.error === "batting_style_invalid");
    ok("nothing sent is nothing to change", (await style(office, {})).status === 400);
    for (const [who, token] of [["a parent", parent], ["a pupil", pupil], ["a coach of his own side", first], ["another school's office", wesHead], ["another school's coach", await login("coach.wes@example.invalid")]]) {
      const r = await style(token, { battingStyle: "R" });
      ok(`${who} is refused, with nothing written`, r.status === 403 && r.body?.error === "not_permitted" && (await now()).h === "L", `${r.status} ${JSON.stringify(r.body)}`);
    }
    const unsigned = await style(null, { battingStyle: "R" });
    ok("signed out is refused", unsigned.status === 401 || unsigned.status === 403);
    ok("an id that is not a player's is refused", (await style(office, { battingStyle: "R" }, "not-a-uuid")).status === 403);
    await q(`delete from role_assignment where person_id = $1`, [self.id]).catch(() => {});
    await q(`delete from app_user where id = $1`, [self.id]).catch(() => {});
    await q(`delete from player where id = $1`, [boy.id]).catch(() => {});
  }

  group("A pupil leaving the school, and coming back (db/180): the office's two doors");
  {
    const office  = await login("registrar@example.invalid");      // schooladmin, Hilton
    const wesHead = await login("registrar.wes@example.invalid");  // schooladmin, Westville
    const hilton = "11111111-1111-1111-1111-111111111111";
    const [{ today }] = await q(`select sa_today()::text as today`);
    // An invented boy on the 1st XI (the seed's coach@ is its coach), made for this walk.
    const [boy] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
       values ($1, '1XI', 'Walkroster Leaver', 978, 'batter', current_date - interval '16 years') returning id`, [hilton]);
    const leave = (token, body, id = boy.id) => api(`/api/players/${id}/leave`, { method: "POST", token, body });
    const back = (token, body, id = boy.id) => api(`/api/players/${id}/return`, { method: "POST", token, body });
    const sideNow = async () => (await q(`select team_code from player where id = $1`, [boy.id]))[0].team_code;
    const body = { leftOn: today, kind: "moved", note: "Walk: the family moves to Durban" };
    // His mother (db/187's leg): invented, verified, the terms agreed.
    const [mum] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'walkroster.mum@example.invalid', 'Walkroster Mum', 'parent') returning id`, [hilton]);
    const [mumA] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [mum.id, hilton]);
    await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
               consent_state, consent_version, consent_at, created_by, valid_from)
             values ($1, $2, 'parent', 'verified', '88888888-0000-0000-0000-00000000000c', now() - interval '20 days', 'granted',
                     'popia-2026-01', now() - interval '20 days', '88888888-0000-0000-0000-00000000000c', current_date - 30)`, [mumA.id, boy.id]);
    const mother = await login("walkroster.mum@example.invalid");
    const rows = async (r) => (await api(`/api/read/${r}`, { token: mother })).body?.rows ?? [];
    const mineBefore = { grounds: (await rows("grounds")).length, news: (await rows("news")).length };
    ok("his mother is signed in, and reads the school's grounds", !!mother && mineBefore.grounds > 0, JSON.stringify(mineBefore));

    for (const [who, token] of [["a spectator", watcher], ["his coach", first], ["another school's office", wesHead], ["nobody signed in", null]]) {
      const r = await leave(token, body);
      ok(`${who} is refused, and he keeps his side`, (r.status === 403 || r.status === 401) && await sideNow() === "1XI");
    }
    const preview = (token) => api(`/api/players/${boy.id}/leave-preview`, { token });
    const sheet = await preview(office);
    ok("the office's leaving sheet says what ends before the tap",
       sheet.status === 200 && Array.isArray(sheet.body?.roles) && sheet.body?.scoringNow === false
       && ["ok", "adult", "no_guardian", "not_permitted"].includes(sheet.body?.publicNameTick));
    const coachSheet = await preview(first);
    ok("...and his coach is not shown it", coachSheet.status === 403 && coachSheet.body?.error === "not_permitted");
    const future = await leave(office, { ...body, leftOn: "2999-01-01" });
    ok("a day still to come is refused in words", future.status === 422 && future.body?.error === "left_on_in_future");
    const noKind = await leave(office, { leftOn: today });
    ok("no reason given is refused before the database", noKind.status === 400 && noKind.body?.error === "kind_not_allowed");

    const done = await leave(office, body);
    ok("the office records that he has left", done.status === 200 && done.body?.ok === true && /^[0-9a-f-]{36}$/.test(done.body?.departureId ?? ""));
    ok("...the answer names the departure and nothing about him",
       JSON.stringify(Object.keys(done.body ?? {}).sort()) === JSON.stringify(["departureId", "leftOn", "ok", "playerId"]));
    ok("...he has no side", await sideNow() === null);

    // His mother's leg (db/187, DEPARTED_FAMILY §6).
    const kid = (await rows("my_children")).find((c) => c.player_id === boy.id);
    ok("his mother's my_children reads him 'left', on today, his link to his eighteenth birthday",
       kid?.standing === "left" && String(kid?.left_on).slice(0, 10) === today && kid?.valid_until != null, JSON.stringify(kid));
    ok("...and nothing of the kind, the note or where he went", !/moved|Durban/.test(JSON.stringify(kid)));
    const told = (await rows("notifications")).filter((n) => n.title === "Recorded as having left Hilton College");
    ok("her notice is §6's first body: his record in Family, the school's fixtures, news and lifts no longer shown",
       told.length === 1 && /^The school office recorded that Walkroster Leaver left Hilton College on \d{1,2} \w+ \d{4}\. His record there stays yours to read, in Family\. Hilton College's fixtures, news and lifts are no longer shown to you\.$/.test(told[0]?.body ?? ""),
       JSON.stringify(told));
    const mumSession = (await api("/api/session", { token: mother })).body;
    ok("her session names him among leftSubjects", (mumSession?.assignments ?? []).some((a) => a.school === hilton && a.leftSubjects?.includes(boy.id)),
       JSON.stringify(mumSession?.assignments));
    ok("the school's grounds and news are no longer hers", (await rows("grounds")).length === 0 && (await rows("news")).length === 0);
    ok("...nor its fixtures: he was on no sheet", (await rows("matches")).filter((m) => m.school_id === hilton || m.away_school_id === hilton).length === 0);
    ok("...and her own link still reads his record", (await rows("my_children")).length === 1);
    const again = await leave(office, body);
    ok("a second leaving is refused: he has already left", again.status === 409 && again.body?.error === "already_left");

    const mine = (await read("departures", office)).filter((d) => d.player_id === boy.id);
    ok("the office's list has him, with its note", mine.length === 1 && mine[0].kind === "moved" && mine[0].note === body.note);
    ok("his coach reads no departure at all", (await read("departures", first)).length === 0);
    ok("...nor does a parent", (await read("departures", parent)).length === 0);
    const coachRow = (await read("players", first)).find((p) => p.id === boy.id);
    ok("on his coach's roster he is on no side", !coachRow || coachRow.team_code === null);

    const moved = await api(`/api/players/${boy.id}/team`, { method: "POST", token: office, body: { teamCode: "1XI" } });
    ok("the move route will not put him on a side: that is a return", moved.status === 422 && /come back/.test(moved.body?.detail ?? ""));
    const byCoach = await back(first, { joinedOn: today, teamCode: "1XI" });
    ok("his coach may not record his return", byCoach.status === 403 && await sideNow() === null);
    const returned = await back(office, { joinedOn: today, teamCode: "1XI" });
    ok("the office records that he has come back, on the 1st XI", returned.status === 200 && await sideNow() === "1XI");
    ok("...and he is off the list of those who left",
       (await read("departures", office)).every((d) => d.player_id !== boy.id));
    const back2 = (await rows("my_children")).find((c) => c.player_id === boy.id);
    ok("his mother's my_children reads him 'enrolled' again, and the school is hers",
       back2?.standing === "enrolled" && back2?.left_on == null && (await rows("grounds")).length === mineBefore.grounds, JSON.stringify(back2));
    const twice = await back(office, { joinedOn: today, teamCode: "1XI" });
    ok("a second return is refused: he has not left", twice.status === 409 && twice.body?.error === "not_departed");
  }
} catch (e) {
  ok(`the roster walk threw: ${e.message?.slice(0, 160)}`, false);
} finally {
  server.kill("SIGTERM");
  await pool.end().catch(() => {});
}

if (fail && serverErr.length) {
  console.log("\nServer stderr:");
  console.log(serverErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nROSTER SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
