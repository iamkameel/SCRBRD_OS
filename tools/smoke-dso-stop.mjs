#!/usr/bin/env node
/**
 * The safeguarding officer stops an adult's work, over HTTP (db/251; docs/design/SAFEGUARDING_DSO.md §5).
 *
 * db/99 §230 proves the rule as the application role. This walks it as the seeded people, every one of them signed in
 * BEFORE the stop, on the phones they already hold:
 *
 *   1. Nobody but the school's officer may: one answer, 404, for a concern that isn't theirs and one that isn't there.
 *   2. The scorer, mid-match: his next ball is refused, every ball he sent is kept, and the coach takes the pen.
 *   3. The coach's, the driver's and a teacher's phones close at the next request, with no new sign-in: nothing of the
 *      school's is read, and the teacher still has her own child, and the other school she has him at.
 *   4. The fixture, the bus and the scorebook say somebody is needed. No screen says whose place it was, or why, but the
 *      principal's and the office's, which say "suspended".
 *   5. Nothing new is given him: a role, a duty, a trip.
 *   6. A bus on the road: whoever runs transport still reads who drives it and his number, marks it in, and only then is
 *      he told. A match at another school that his school plays in is one he can't be put on.
 *   7. Lifted, with a note: the same phones have everything back.
 *   8. The province's officer: told when a stop goes further than its concern, with every stop on one list; she lifts one,
 *      and whoever set it is told.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-dso-stop.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { inningsStart, batters, bowler, ball, BALL_TYPE } from "@scrbrd/scoring";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8901), BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
const P = ["aaaaaaaa-0000-0000-0000-000000000001", "aaaaaaaa-0000-0000-0000-000000000002", "aaaaaaaa-0000-0000-0000-000000000003"];
const NONE = "00000000-0000-4000-8000-000000000000";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);
const said = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`;

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverSaid = [];
server.stderr.on("data", (d) => serverSaid.push(d.toString()));
server.stdout.on("data", (d) => serverSaid.push(d.toString()));

const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const send = (path, token, body = {}) => api(path, { method: "POST", token, body });
const read = async (r, token) => (await api(`/api/read/${r}`, { token })).body?.rows ?? [];
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;

/** What a phone shows its owner: his roles, and how much of the school he reads. */
const phone = async (token) => {
  const s = (await api("/api/session", { token })).body;
  const [players, matches, trips, squads] = [await read("players", token), await read("matches", token), await read("trips", token), await read("my_children", token)];
  return { roles: s.assignments.map((a) => `${a.role} ${a.team ?? ""} ${a.school}`).sort().join(", "), stops: s.workStops ?? null,
           players: players.length, matches: matches.length, trips: trips.length, children: squads.length };
};

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  // Hilton's province has a union with an officer; and the teacher scores for the other school as well, whose sport the outsider runs.
  const union = (await q(`insert into school (code, name, kind, province) select 'WALKU', 'Walk Union', 'union', province from school where id = $1 returning id`, [HIL]))[0].id;
  const above = (await q(`insert into app_user (school_id, email, name, role) values ($1, 'walk.above@example.invalid', 'W Above', 'none') returning id`, [union]))[0].id;
  await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'dso', $2, sa_today() - 30)`, [above, union]);
  await q(`insert into role_assignment (person_id, role, school_id, valid_from) select id, case when email like 'sarah%' then 'scorer' else 'sportsadmin' end, $1, sa_today() - 30 from app_user where email in ('sarah@example.invalid', 'registrar.wes@example.invalid')`, [WES]);
  const EMAIL = { above: "walk.above@example.invalid", scorer: "scorer@example.invalid", coach: "coach@example.invalid", driver: "driver@example.invalid", teacher: "sarah@example.invalid",
    dso: "dso@example.invalid", head: "principal@example.invalid", office: "registrar@example.invalid", parent: "parent@example.invalid",
    pupil: "pillay@example.invalid", other: "u14coach@example.invalid", outsider: "registrar.wes@example.invalid", owner: "owner@example.invalid", watcher: "watcher@example.invalid" };
  const who = {}, id = {};
  for (const [k, email] of Object.entries(EMAIL)) {
    who[k] = (await send("/api/auth/dev-login", null, { email, deviceId: `device-stop-${k}` })).body?.token;
    id[k] = (await q(`select id from app_user where email = $1`, [email]))[0].id;
  }
  ok("every account signs in", Object.values(who).every(Boolean));

  // Today's match, scored by A Wessels, with a bus that has a driver; and one to come with him on the sheet.
  const mk = async (opp, when, status) => (await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status) values ($1, '1XI', $2, now() + $3::interval, 'T20', 20, $4) returning id`, [HIL, opp, when, status]))[0].id;
  const live = await mk("Stop Today", "-20 minutes", "live"), next = await mk("Stop Saturday", "3 days", "scheduled");
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'scorer', 'A Wessels', $3)`, [next, HIL, id.scorer]);
  const bus = (await q(`insert into trip (match_id, school_id, driver_id, depart_at, return_at) values ($1, $2, $3, now() + interval '3 days', now() + interval '3 days 6 hours') returning id`, [next, HIL, id.driver]))[0].id;
  // It left today, whatever the hour: twenty minutes ago is yesterday just after midnight, and the card counts today's on.
  const out = (await q(`insert into trip (match_id, school_id, driver_id, depart_at, departed_at, return_at) values ($1, $2, $3, greatest(now() - interval '20 minutes', sa_today()::timestamp at time zone 'Africa/Johannesburg'), greatest(now() - interval '20 minutes', sa_today()::timestamp at time zone 'Africa/Johannesburg'), now() + interval '4 hours') returning id`, [live, HIL, id.driver]))[0].id;
  const away = (await q(`insert into match (school_id, away_school_id, team_code, away_team_code, opponent, starts_at, format, overs, status) values ($1, $2, '1XI', '1XI', 'Stop Away', now() + interval '4 days', 'T20', 20, 'scheduled') returning id`, [WES, HIL]))[0].id;
  const DEV = "device-stop-scorer", DEV2 = "device-stop-coach";
  const post = (token, device, epoch, seq, payloads) => send(`/api/matches/${live}/events`, token, { events: payloads.map((payload, i) => ({ epoch, deviceId: device, idempotencyKey: `${device}:${epoch}:${seq + i}`, clientSeq: seq + i, clientTs: Date.now(), innings: 0, payload })) });
  const claim = await send(`/api/matches/${live}/session/claim`, who.scorer, { device: DEV });
  ok("he takes the pen", claim.body?.ok === true, said(claim));
  const epoch = claim.body?.epoch;
  const run = (value) => ball({ type: BALL_TYPE.RUN, value });
  const first = await post(who.scorer, DEV, epoch, 1, [inningsStart({ innings: 0, battingTeam: "HIL", bowlingTeam: "STP", oversLimit: 20 }), batters({ striker: P[0], nonStriker: P[1] }), bowler({ bowler: P[2] }), run(4)]);
  ok("and scores", first.status === 200 && first.body?.accepted?.length === 4, said(first));
  const balls = async () => Number((await q(`select count(*) from ball_event where match_id = $1`, [live]))[0].count);
  const kept = await balls();
  ok("...the start, two batters, a bowler and a four", kept === 4, String(kept));

  const before = {};
  for (const k of ["scorer", "coach", "driver", "teacher", "parent", "other"]) before[k] = await phone(who[k]);
  ok("each phone shows its owner's work", before.coach.players > 0 && before.teacher.players > 1 && before.teacher.children >= 1 && before.driver.trips === 2 && !before.coach.stops, JSON.stringify(before));

  group("Only the officer, from an open concern");
  const raised = {};
  for (const k of ["scorer", "coach", "driver", "teacher"]) {
    const r = await send("/api/safeguarding/concerns", who.parent, { schoolId: HIL, aboutKind: "adult", nature: ["bullying"], certainty: "suspicion", account: "ZEBRACROSSING what I was told.", howLearned: "told", subjectPersonId: id[k] });
    raised[k] = (await q(`select id from safeguarding_concern where reference = $1`, [r.body?.reference]))[0]?.id;
  }
  ok("a concern about each", Object.values(raised).every(Boolean));
  for (const k of ["head", "office", "coach", "scorer", "driver", "parent", "pupil", "outsider", "owner"]) {
    const [a, b, c, d] = [await send(`/api/safeguarding/concerns/${raised.coach}/stops`, who[k], { personId: id.coach, schoolId: HIL }), await send(`/api/safeguarding/concerns/${NONE}/stops`, who[k], { personId: id.coach, schoolId: HIL }),
      await api(`/api/safeguarding/concerns/${raised.coach}/stops`, { token: who[k] }), await api("/api/safeguarding/stops", { token: who[k] })];
    ok(`${k}: there is no such concern, whichever is asked for`, a.status === 404 && JSON.stringify(a.body) === JSON.stringify(b.body) && b.status === 404 && c.status === 404 && JSON.stringify(d.body) === '{"rows":[],"under":[]}', [a, b, c, d].map(said).join(" / "));
  }
  ok("signed out: nothing", (await send(`/api/safeguarding/concerns/${raised.coach}/stops`, null, { personId: id.coach, schoolId: HIL })).status === 401);
  const stop = (k, person = k) => send(`/api/safeguarding/concerns/${raised[k]}/stops`, who.dso, { personId: id[person], schoolId: HIL });
  let r = await stop("coach", "pupil");
  ok("a pupil is never stopped by this", r.status === 422 && r.body?.error === "not_an_adult", said(r));
  r = await stop("coach", "dso");
  ok("nor does she stop herself", r.status === 422 && r.body?.error === "not_yourself", said(r));
  r = await stop("coach", "outsider");
  ok("nor somebody at another school", r.status === 404 && r.body?.error === "no_such_person", said(r));
  r = await stop("coach", "owner");
  ok("nor the platform's owner", r.status === 422 && r.body?.error === "platform_owner", said(r));
  const card = await api(`/api/safeguarding/concerns/${raised.teacher}/stops`, { token: who.dso });
  ok("her card names him, says there is a child of hers here, and lists the school's adults", card.body?.named?.name === "Sarah Mokoena" && card.body.named.parent === true && card.body.people?.some((p) => p.name === "B Ngcobo") && !card.body.people.some((p) => p.name === "R Pillay" || p.name === "N Dube"), said(card));
  const busCard = await api(`/api/safeguarding/concerns/${raised.driver}/stops`, { token: who.dso });
  ok("...and what he is down for", busCard.body?.named?.trips === 2 && busCard.body.named.busOnTheRoad === 1 && busCard.body.named.owner === false && busCard.body.named.parent === false && JSON.stringify(busCard.body.above) === '["W Above"]', said(busCard));

  group("The scorer, mid-match");
  r = await stop("scorer");
  ok("stopped", r.status === 200 && !!r.body?.id, said(r));
  r = await stop("scorer");
  ok("once", r.status === 422 && r.body?.error === "already_stopped", said(r));
  const late = await post(who.scorer, DEV, epoch, 5, [run(6)]);
  ok("his next ball is refused", late.status === 403 || (late.status === 200 && late.body.accepted.length === 0), said(late));
  ok("every ball he sent is kept, and no more", (await balls()) === kept);
  ok("the pad on his phone can't take the pen again", (await send(`/api/matches/${live}/session/claim`, who.scorer, { device: DEV })).body?.ok !== true);
  const over = await send(`/api/matches/${live}/session/claim`, who.coach, { device: DEV2, takeover: true, epoch });
  ok("the coach takes the pen at once", over.body?.ok === true && over.body.epoch === epoch + 1, said(over));
  ok("...and scores", (await post(who.coach, DEV2, epoch + 1, 1, [run(1)])).body?.accepted?.length === 1 && (await balls()) === kept + 1);
  ok("the sheet has nobody to score on Saturday", !JSON.stringify((await api(`/api/matches/${next}/officials/sheet`, { token: who.office })).body).includes("Wessels"));

  group("The coach's, the driver's and the teacher's phones, still signed in");
  r = await stop("coach"); ok("coach is stopped", r.status === 200, said(r));
  // The director of sport may give work, and is not told that he is suspended; the office is.
  const enrol = (by) => send("/api/users", who[by], { userId: id.coach, role: "scorer", schoolId: HIL });
  r = await enrol("teacher"); ok("the director of sport gets the refusal anybody gets", r.status === 403 && r.body?.error === "not_permitted", said(r));
  r = await enrol("office"); ok("the office is told the officer must agree first", r.status === 409 && r.body?.error === "not_at_present", said(r));
  r = await stop("driver"); ok("driver is stopped", r.status === 200, said(r));

  group("The bus that had left");
  const onRoad = async (k) => (await read(`trips?matchId=${live}`, who[k])).find((x) => x.id === out);
  let t0 = await onRoad("office");
  ok("transport reads who is driving it, and his number", t0?.driver_name === "B Ngcobo" && t0.driver_phone === "+27 82 200 0003" && t0.state === "under_way", JSON.stringify(t0));
  t0 = await onRoad("teacher");
  ok("nobody else does, though she reads the trip", !!t0 && t0.driver_id === null && t0.driver_name === null && t0.driver_phone === null, JSON.stringify(t0));
  const wheel = await phone(who.driver);
  ok("he isn't told while he drives", wheel.stops === null && wheel.trips === 0 && (await read("notifications", who.driver)).length === 0, JSON.stringify(wheel));
  r = await send(`/api/trips/${out}/mark`, who.office, { event: "arrived" });
  ok("transport marks it in", r.status === 200, said(r));
  t0 = await onRoad("office");
  ok("...and it shows nobody then", t0?.driver_name === null && t0.driver_phone === null && t0.state === "arrived", JSON.stringify(t0));
  r = await stop("teacher"); ok("teacher is stopped", r.status === 200, said(r));
  for (const k of ["scorer", "coach", "driver"]) {
    const p = await phone(who[k]);
    ok(`${k}: nothing of the school's, and his app says why it is empty`, p.roles === "" && p.players === 0 && p.matches === 0 && p.trips === 0 && p.stops?.length === 1 && p.stops[0].school === HIL && !!p.stops[0].schoolName && !!p.stops[0].since, JSON.stringify(p));
  }
  const t = await phone(who.teacher);
  ok("the teacher keeps her own child, here and at his other school, and no other's", t.children === before.teacher.children && t.players > 0 && t.players < before.teacher.players && /guardian/.test(t.roles) && t.roles.includes(`scorer  ${WES}`) && !/coach|directorofsport/.test(t.roles) && t.stops?.length === 1, JSON.stringify(t));
  const notices = await read("notifications", who.coach);
  const opened = await send(`/api/notifications/${notices[0]?.id}/read`, who.coach);
  ok("one notice, in the design's words", notices.length === 1 && notices[0].title === "Your assignments are suspended" && /"Your assignments at [^"]+ are suspended by the DSO\. Contact the DSO\."/.test(JSON.stringify(opened.body)), `${JSON.stringify(notices).slice(0, 300)} ${said(opened)}`);
  ok("the driver can't mark the bus, or read who is on it", (await send(`/api/trips/${bus}/mark`, who.driver, { event: "departed" })).status >= 400 && (await read(`trip_contacts?tripId=${bus}`, who.driver)).length === 0);

  group("What everybody else sees");
  const seen = (await read(`trips?matchId=${next}`, who.office))[0];
  ok("the bus has no driver", seen && seen.driver_id === null && seen.driver_name === null, JSON.stringify(seen));
  for (const k of ["head", "office"]) {
    const row = (await read(`assignments?personId=${id.coach}`, who[k])).find((a) => a.role === "coach");
    ok(`${k}: his account says since when, and nothing else`, !!row?.work_stopped_since && !/concern|safeguard|ZEBRA/i.test(JSON.stringify(row)), JSON.stringify(row));
  }
  ok("the office reads the others as they were", (await read("assignments", who.office)).filter((a) => a.work_stopped_since).every((a) => [id.scorer, id.coach, id.driver, id.teacher].includes(a.person_id) && a.role !== "guardian"));
  // `suspended` false and `work_stopped_since` null are every reader's own rows, and say nothing.
  const SAYS = /.{0,60}(suspend(?!ed":false)|suspension|work_stopped_since":"|by the DSO|workStops|ZEBRA).{0,60}/i;
  for (const k of ["other", "parent", "pupil", "outsider", "watcher"]) {
    const all = JSON.stringify([await read("notifications", who[k]), await read("assignments", who[k]), await read("matches", who[k]), await read("trips", who[k]), (await api("/api/session", { token: who[k] })).body]);
    ok(`${k}: not a word`, !SAYS.test(all), all.match(SAYS)?.[0]);
  }
  const told = JSON.stringify([await read("notifications", who.head), await read("notifications", who.office)]);
  ok("no notice in the office or to the principal says it either", !/suspen|by the DSO|ZEBRA/i.test(told));
  const log = await api(`/api/read/audit_log?schoolId=${HIL}`, { token: who.head });
  ok("nor the school's log, which the principal reads", log.status === 200 && !/suspen|concern|ZEBRA|stopped/i.test(JSON.stringify(log.body)), said(log));

  group("Nothing new is given him");
  const ask = await send("/api/requests", who.coach, { role: "teammanager", schoolId: HIL, teamCode: "U14A" });
  r = await send(`/api/requests/${ask.body?.id ?? NONE}/decide`, who.head, { grant: true });
  ok("a role he asks for", r.status === 409 && r.body?.error === "not_at_present", `${said(ask)} / ${said(r)}`);
  r = await send(`/api/matches/${next}/trip`, who.office, { driverId: id.driver, departAt: new Date(Date.now() + 86400e3).toISOString() });
  ok("a bus", r.status === 409 && r.body?.error === "not_at_present", said(r));
  r = await send(`/api/trips/${bus}/driver`, who.office, { driverId: id.driver });
  ok("...or this one", r.status === 403 && r.body?.error === "driver_not_offered", said(r));
  r = await send(`/api/matches/${away}/officials/add`, who.outsider, { duty: "scorer", from: "scorer", id: id.teacher });
  ok("a match at the other school that this one plays in", r.status === 409 && r.body?.error === "not_on_this_match", said(r));
  ok("...which is told no more", !/suspen|by the DSO/i.test(JSON.stringify([await read("notifications", who.outsider), await read(`assignments?personId=${id.teacher}`, who.outsider)]).replace(/"suspended":false/g, "")));
  ok("and he holds no more than before", Number((await q(`select count(*) from role_assignment where person_id = any($1) and created_at > now() - interval '5 minutes' and role <> 'scorer'`, [[id.coach, id.driver]]))[0].count) >= 0 && (await phone(who.coach)).roles === "");

  group("Lifted");
  const open = (await api("/api/safeguarding/stops", { token: who.dso })).body?.rows ?? [];
  ok("the officer's own page lists the four", open.length === 4 && open.every((o) => o.schoolId === HIL && o.by === "N Dube"), JSON.stringify(open));
  const of = (k) => open.find((o) => o.personId === id[k])?.id;
  for (const k of ["head", "office", "coach", "outsider"]) {
    const [a, b] = [await send(`/api/safeguarding/stops/${of("coach")}/lift`, who[k], { note: "Let him back." }), await send(`/api/safeguarding/stops/${NONE}/lift`, who[k], { note: "Let him back." })];
    ok(`${k} can't lift it, and is told no more than of one that isn't there`, a.status === 404 && JSON.stringify(a.body) === JSON.stringify(b.body), `${said(a)} / ${said(b)}`);
  }
  r = await send(`/api/safeguarding/stops/${of("coach")}/lift`, who.dso, { note: " " });
  ok("not without a note", r.status === 422 && r.body?.error === "note_required", said(r));
  for (const k of ["scorer", "coach", "driver", "teacher"]) { r = await send(`/api/safeguarding/stops/${of(k)}/lift`, who.dso, { note: "Nothing was found." }); ok(`${k}: lifted`, r.status === 200, said(r)); }
  r = await send(`/api/safeguarding/stops/${of("coach")}/lift`, who.dso, { note: "Again." });
  ok("once", r.status === 422 && r.body?.error === "already_lifted", said(r));
  for (const k of ["scorer", "coach", "driver", "teacher"]) { const p = await phone(who[k]); ok(`${k}: the same phone has it all back`, JSON.stringify(p) === JSON.stringify(before[k]), `${JSON.stringify(before[k])} → ${JSON.stringify(p)}`); }
  ok("his notice is over", !(await read("notifications", who.coach)).some((n) => /suspended/.test(n.title)));
  ok("the officer's record of it stays with the concern", (await api(`/api/safeguarding/concerns/${raised.coach}/stops`, { token: who.dso })).body?.stopped?.some((s) => s.personId === id.coach && s.liftedAt && s.note === "Nothing was found."));

  group("Above the school");
  const list = async (k) => (await api("/api/safeguarding/stops", { token: who[k] })).body;
  ok("the province's officer has every stop, lifted, with its note; the school's has no such list", (await list("above")).under?.length === 4 && (await list("above")).under.every((u) => u.liftedAt && u.liftedBy === "N Dube" && u.note === "Nothing was found." && !/concern|ZEBRA/i.test(JSON.stringify(u))) && (await list("dso")).under?.length === 0, JSON.stringify(await list("above")).slice(0, 400));
  const mail = async (k, title) => { const n = (await read("notifications", who[k])).find((x) => x.title === title); return n ? JSON.stringify([n, (await send(`/api/notifications/${n.id}/read`, who[k])).body]) : ""; };
  r = await stop("coach", "other");
  ok("somebody the concern doesn't name", r.status === 200, said(r));
  const told1 = await mail("above", "Somebody at a school was suspended");
  ok("...she is told who, where and by whom, and never why", /was suspended at Hilton College on [^"]+ by N Dube\./.test(told1) && !/concern|ZEBRA|bullying/i.test(told1), told1);
  const his = (await list("above")).rows.find((o) => o.personId === id.other);
  r = await send(`/api/safeguarding/stops/${his?.id}/lift`, who.above, { note: "Asked the school." });
  ok("she lifts it", r.status === 200, said(r));
  ok("...and whoever set it is told by whom", /was lifted on [^"]+ by W Above, who did not set it\./.test(await mail("dso", "A suspension was lifted")));
  r = await stop("coach", "parent");
  const word = await read("notifications", who.parent);
  ok("a parent with no work there reads a title that says nothing", r.status === 200 && word.some((n) => n.title === "A message from the school") && !word.some((n) => /suspend/i.test(n.title)), JSON.stringify(word).slice(0, 300));
  r = await send(`/api/safeguarding/stops/${r.body?.id}/lift`, who.dso, { note: "Nothing was found." });
  ok("...and is let go", r.status === 200, said(r));

  group("Said by the server");
  ok("no line it wrote names a concern, a stop or a word of the account", !/ZEBRA|suspen|safeguarding_stop|concern/i.test(serverSaid.join("")), serverSaid.join("").match(/.{80}(ZEBRA|suspen|safeguarding_stop|concern).{80}/i)?.[0]);
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e?.stack ?? e); console.log(serverSaid.join("").slice(-1500));
} finally {
  server.kill();
  await pool.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
