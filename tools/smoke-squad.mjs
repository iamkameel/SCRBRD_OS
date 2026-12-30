#!/usr/bin/env node
/**
 * Naming the side, which is where the safeguarding checks actually live.
 *
 * `match_squad` carries two BEFORE triggers — age eligibility and registration
 * — and NOTHING IN THE PRODUCT EVER WROTE THAT TABLE. The scorer's setup wizard
 * kept the XI in React state and put it into an `innings_start` event, so a
 * coach could pick a fifteen-year-old for a U13 fixture, or a child with no
 * verified guardian and no consent, and the app would score it happily. Both
 * rules were correct, falsified, covered by thirty assertions, and bypassed.
 *
 * That is the worst shape a safeguarding control can take: one that exists,
 * passes its tests, and never runs. This walk is the route that makes them run.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-squad.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8809);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL     = "11111111-1111-1111-1111-111111111111";
const P_1XI   = "aaaaaaaa-0000-0000-0000-000000000001";  // James Whitfield, far too old for U13
const GUARDIAN = "88888888-0000-0000-0000-0000000000e1";
const SARAH    = "88888888-0000-0000-0000-000000000007";  // director of sport: team.select at Hilton
// Westville's boys (the seed's second school): one too old for U13, one not.
const WES_OLD = "bbbbbbbb-0000-0000-0000-000000000002";
const WES_BOY = "bbbbbbbb-0000-0000-0000-000000000001";

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-squad-secret" },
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
  method: "POST", body: { email, deviceId: "device-squad" } })).body?.token;
const pick = (match, token, side, players) =>
  api(`/api/matches/${match}/squad`, { method: "POST", token, body: { side, players } });

const check = (match, token, side, playerIds) =>
  api(`/api/matches/${match}/squad/check`, { method: "POST", token, body: { side, playerIds } });

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;
const live = async (match) =>
  (await q(`select player_id, batting_no from match_squad
             where match_id = $1 and not withdrawn order by batting_no`, [match]));

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const head  = await login("sarah@example.invalid");        // directorofsport: team.select
  const reg   = await login("registrar@example.invalid");    // guardian.link.manage
  const medic = await login("medical@example.invalid");      // neither
  const wes   = await login("registrar.wes@example.invalid");

  const [m] = await q(
    `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
     values ($1,'U13A','Michaelhouse', now() + interval '3 days','T20',20,'scheduled') returning id`,
    [HIL]);
  const u13 = await q(`select id, full_name from player where team_code = 'U13A' order by full_name`);
  const squad = u13.map((p, i) => ({ playerId: p.id, battingNo: i + 1 }));

  group("A child with no guardian is not selected");
  // The seed leaves the U13A side unlinked on purpose. This is the state the
  // registration rule exists for, and the first time the product can hit it.
  const unregistered = await pick(m.id, head, "home", squad);
  ok("the selection is refused", unregistered.status === 400);
  ok("...and names the boy, not just 'invalid'",
     /cannot select B Khumalo/.test(unregistered.body?.detail ?? ""));
  ok("...and says what is missing", /verified guardian link and consent/.test(unregistered.body?.detail ?? ""));
  ok("...and nothing was written", (await live(m.id)).length === 0);

  // The same answer before anybody is picked, in one word, and nothing kept.
  const asked = await check(m.id, head, "home", [...u13.map((p) => p.id), P_1XI]);
  ok("asked first, each boy the save would refuse is named with the reason", asked.status === 200
     && u13.every((p) => asked.body.cannot.find((c) => c.playerId === p.id)?.why === "terms")
     && asked.body.cannot.find((c) => c.playerId === P_1XI)?.why === "too_old");
  ok("...as a word: no name, no age, no state of his record",
     asked.body.cannot.every((c) => Object.keys(c).sort().join() === "playerId,why") && !/pending|unlinked|Khumalo|January/.test(JSON.stringify(asked.body)));
  ok("...and asking wrote nothing", (await q(`select count(*)::int n from match_squad where match_id = $1`, [m.id]))[0].n === 0);

  group("Register them, through the routes a registrar actually has");
  await q(`insert into app_user (id, school_id, email, name, role)
           values ($1,$2,'squad.parent@example.invalid','A Parent','parent')`, [GUARDIAN, HIL]);
  const principal = await login("principal@example.invalid"); // makes each link; the office checks it (db/216)
  for (const p of u13) {
    await api(`/api/players/${p.id}/guardians`, { method: "POST", token: principal,
      body: { guardianId: GUARDIAN, relationship: "parent" } });
    await api(`/api/players/${p.id}/guardians/verify`, { method: "POST", token: reg,
      body: { guardianId: GUARDIAN, consentVersion: "popia-2026-01" } });
  }
  const good = await pick(m.id, head, "home", squad);
  ok("now the side is accepted", good.status === 200);
  ok("...and all three are on it", good.body?.selected === 3);
  ok("asked again, the question clears them", (await check(m.id, head, "home", u13.map((p) => p.id))).body?.cannot?.length === 0);
  ok("...in the batting order given", (await live(m.id)).map((r) => r.batting_no).join() === "1,2,3");

  group("A fifteen-year-old is still not selected for a U13 match");
  const overAge = await pick(m.id, head, "home", [...squad, { playerId: P_1XI, battingNo: 4 }]);
  ok("the selection is refused", overAge.status === 400);
  ok("...and says he is too old for that side, and no age",
     / is (too old to play U13A in 2026|(U\d+|over U19) for \d{4} and cannot play U13A)$/.test(overAge.body?.detail ?? ""));
  // The whole write is one transaction, so a side refused half-way leaves the
  // previous side standing rather than a side of three-and-a-bit.
  ok("...and the side that was already picked survives intact", (await live(m.id)).length === 3);

  group("Replacing a side withdraws, it does not delete");
  const two = squad.slice(0, 2);
  const replaced = await pick(m.id, head, "home", two);
  ok("a shorter side is accepted", replaced.status === 200);
  ok("...and only those two are live", (await live(m.id)).length === 2);
  ok("...while the dropped boy is kept, marked withdrawn",
     (await q(`select withdrawn from match_squad where match_id=$1 and player_id=$2`,
              [m.id, u13[2].id]))[0].withdrawn === true);
  ok("...and the read path shows the live side only",
     ((await api(`/api/read/match_squad?matchId=${m.id}`, { token: head })).body?.rows ?? []).length === 2);
  ok("...and records who picked it",
     (await q(`select selected_by from match_squad where match_id=$1 and not withdrawn limit 1`,
              [m.id]))[0].selected_by === "88888888-0000-0000-0000-000000000007");

  group("A boy who becomes ineligible AFTER selection can still be taken out");
  // The trigger that stops him getting in must not also stop him leaving. Both
  // triggers return early on a withdrawal for exactly this case.
  await pick(m.id, head, "home", squad);
  await api(`/api/players/${u13[0].id}/guardians/withdraw`, { method: "POST", token: reg,
    body: { guardianId: GUARDIAN } });
  const nowUnregistered = await q(
    `select registration_state from player_guardian_status where player_id = $1`, [u13[0].id]);
  ok("consent is withdrawn, so he is no longer registered",
     nowUnregistered[0].registration_state === "pending_consent");
  const withoutHim = await pick(m.id, head, "home", squad.slice(1));
  ok("...and the side can be named without him", withoutHim.status === 200);
  ok("...leaving him withdrawn rather than stuck in the XI",
     (await q(`select withdrawn from match_squad where match_id=$1 and player_id=$2`,
              [m.id, u13[0].id]))[0].withdrawn === true);
  // ...and he cannot be put back while unregistered.
  ok("he cannot be re-selected while unregistered",
     (await pick(m.id, head, "home", squad)).status === 400);

  const live0 = JSON.stringify(await q(`select * from match_squad where match_id = $1 order by player_id`, [m.id]));
  ok("the question says it too, with the side standing",
     JSON.stringify((await check(m.id, head, "home", u13.map((p) => p.id))).body?.cannot) === JSON.stringify([{ playerId: u13[0].id, why: "terms" }]));
  ok("...and leaves the sheet as it stood, row for row",
     JSON.stringify(await q(`select * from match_squad where match_id = $1 order by player_id`, [m.id])) === live0);

  group("Naming a side is authorised like everything else");
  for (const [who, token, status] of [["medical staff", medic, 403], ["another school's office", wes, 403], ["an unsigned request", null, 401]]) {
    const r = await check(m.id, token, "home", [u13[0].id, u13[1].id]);
    ok(`${who} may not ask who can be picked (${status}), and learns nothing`, r.status === status && !r.body?.cannot);
  }
  ok("nor may this school ask about another school's boy", (await check(m.id, head, "home", [u13[1].id, WES_OLD])).status === 403);
  ok("a question about no boy, or an id that is none, is a 400",
     (await check(m.id, head, "home", [])).status === 400 && (await check(m.id, head, "home", ["x"])).status === 400 && (await check(m.id, head, "home", null)).status === 400);
  ok("medical staff cannot pick a team",
     (await pick(m.id, medic, "home", squad.slice(1))).status === 403);
  ok("another school's office cannot pick this side",
     (await pick(m.id, wes, "home", squad.slice(1))).status === 403);
  ok("an unsigned request cannot either",
     (await pick(m.id, null, "home", squad.slice(1))).status === 401);
  // team.select names no person, so app_can() alone passes it for ANY player
  // id. A coach at this school posting another school's boy must learn
  // nothing about him (the age trigger's sentence carries his name and age)
  // and must not put him on the sheet.
  // An open side (no age limit) for the second half: there an eligible,
  // registered boy of another school would otherwise simply go in.
  const [open] = await q(
    `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
     values ($1,'1XI','Michaelhouse', now() + interval '4 days','T20',20,'scheduled') returning id`, [HIL]);
  const before = JSON.stringify(await live(m.id));
  for (const [what, match, id] of [["over-age boy (U13 side)", m.id, WES_OLD], ["registered boy (1XI side)", open.id, WES_BOY]]) {
    const probe = await pick(match, head, "home", [{ playerId: id, battingNo: 1 }]);
    ok(`another school's ${what}, posted by this school's director of sport, is a 403`, probe.status === 403);
    ok("...that names nobody and gives no age",
       !/on 1 January|on 31 December|too old|is U\d+|registered|Botha|Mkhize/.test(JSON.stringify(probe.body)));
  }
  ok("...and the U13 side is untouched", JSON.stringify(await live(m.id)) === before);
  ok("no row for another school's boy was written",
     (await q(`select count(*)::int n from match_squad where match_id = any($1::uuid[]) and player_id = any($2::uuid[])`,
              [[m.id, open.id], [WES_OLD, WES_BOY]]))[0].n === 0);

  group("The database refuses it too, with the route's gate bypassed (db/84)");
  // The insert the route would make, as the director of sport, straight
  // into the application role: her policy (team.select) passes it, so only
  // the trigger stands between another school's boy and this team sheet.
  const app = new pg.Client({ connectionString: appUrl() });
  await app.connect();
  try {
    for (const [what, match, id] of [["over-age boy (U13 side)", m.id, WES_OLD], ["registered boy (1XI side)", open.id, WES_BOY]]) {
      await app.query("begin");
      await app.query("select set_config('app.user_id', $1, true)", [SARAH]);
      const e = await app.query(
        `insert into match_squad (match_id, player_id, side, batting_no) values ($1, $2, 'home', 1)`, [match, id])
        .then(() => null, (x) => x);
      await app.query("rollback");
      ok(`another school's ${what}, inserted under her own policy, is refused 42501`, e?.code === "42501", e?.code);
      ok("...in words that name nobody and give no age",
         !!e && !/on 1 January|on 31 December|too old|is U\d+|registered|consent|Botha|Mkhize|bbbbbbbb/.test(e.message));
    }
  } finally {
    await app.end().catch(() => {});
  }
  ok("...and still no row for another school's boy",
     (await q(`select count(*)::int n from match_squad where match_id = any($1::uuid[]) and player_id = any($2::uuid[])`,
              [[m.id, open.id], [WES_OLD, WES_BOY]]))[0].n === 0);

  group("The captain and the keeper (db/192): boys on that side's sheet, one of each, never the twelfth");
  // The seed's 1XI at Hilton: Whitfield, Bekker, Naidoo and Pillay are
  // registered to play; the 1XI is an open side, so none is too old.
  const XI = { whitfield: P_1XI, bekker: "aaaaaaaa-0000-0000-0000-000000000002",
               naidoo: "aaaaaaaa-0000-0000-0000-000000000003", pillay: "aaaaaaaa-0000-0000-0000-000000000005" };
  const coach1 = await login("coach@example.invalid");        // the 1XI coach: team.select for the side
  const wesCoach = await login("coach.wes@example.invalid");  // Westville's 1XI coach
  const mum = await login("parent@example.invalid");          // R Pillay's parent
  const pupil = await login("pillay@example.invalid");        // R Pillay himself
  const marks = async (match) => (await q(
    `select split_part(p.full_name, ' ', 2) as surname, s.batting_no, s.twelfth, s.captain, s.keeper from match_squad s join player p on p.id = s.player_id
      where s.match_id = $1 and not s.withdrawn order by s.twelfth, s.batting_no`, [match]))
    .map((r) => `${r.surname}:${r.batting_no ?? "-"}${r.twelfth ? ":12th" : ""}${r.captain ? ":C" : ""}${r.keeper ? ":K" : ""}`).join(",");
  const sheet = [
    { playerId: XI.whitfield, battingNo: 1, captain: true },
    { playerId: XI.bekker, battingNo: 2, keeper: true },
    { playerId: XI.naidoo, battingNo: 3 },
    { playerId: XI.pillay, twelfth: true },
  ];
  const saved = await pick(open.id, coach1, "home", sheet);
  ok("the side's coach saves a sheet with a captain and a keeper", saved.status === 200 && saved.body?.selected === 4, JSON.stringify(saved));
  const want = await marks(open.id);
  ok("...and the database holds them on the boys' own rows", want === "Whitfield:1:C,Bekker:2:K,Naidoo:3,Pillay:-:12th", want);
  const back = (await api(`/api/read/match_squad?matchId=${open.id}`, { token: coach1 })).body?.rows ?? [];
  ok("...and the team sheet read returns them",
     back.find((r) => r.player_id === XI.whitfield)?.captain === true && back.find((r) => r.player_id === XI.bekker)?.keeper === true
     && back.filter((r) => r.captain).length === 1 && back.filter((r) => r.keeper).length === 1, JSON.stringify(back));
  ok("captain or keeper sent as anything but true or false is refused, not read as false",
     (await pick(open.id, coach1, "home", [{ ...sheet[0], captain: "yes" }, sheet[1], sheet[2], sheet[3]])).body?.error === "captain_must_be_true_or_false"
     && (await pick(open.id, coach1, "home", [sheet[0], { ...sheet[1], keeper: 1 }, sheet[2], sheet[3]])).body?.error === "keeper_must_be_true_or_false"
     && (await marks(open.id)) === want);
  const both = await pick(open.id, coach1, "home", [{ playerId: XI.whitfield, battingNo: 1, captain: true, keeper: true }, ...sheet.slice(1).map(({ keeper, ...x }) => x)]);
  ok("one boy may captain and keep", both.status === 200 && (await marks(open.id)) === "Whitfield:1:C:K,Bekker:2,Naidoo:3,Pillay:-:12th", await marks(open.id));
  const keep = await pick(open.id, coach1, "home", sheet);
  ok("...and a re-save moves the marks, the old rows withdrawn, one of each live", keep.status === 200 && (await marks(open.id)) === want, await marks(open.id));

  for (const [what, body, code] of [
    ["two captains", [{ ...sheet[0] }, { ...sheet[1], captain: true }, sheet[2], sheet[3]], "one_captain"],
    ["two keepers", [sheet[0], sheet[1], { ...sheet[2], keeper: true }, sheet[3]], "one_keeper"],
    ["the twelfth man as captain", [{ ...sheet[0], captain: false }, sheet[1], sheet[2], { ...sheet[3], captain: true }], "twelfth_man_cannot_captain_or_keep"],
    ["the twelfth man as keeper", [sheet[0], { ...sheet[1], keeper: false }, sheet[2], { ...sheet[3], keeper: true }], "twelfth_man_cannot_captain_or_keep"],
  ]) {
    const r = await pick(open.id, coach1, "home", body);
    ok(`${what} is refused, ${code}`, r.status === 400 && r.body?.error === code, JSON.stringify(r));
  }
  ok("...and the sheet that stood is untouched", (await marks(open.id)) === want, await marks(open.id));

  const bypass = new pg.Client({ connectionString: appUrl() });
  await bypass.connect();
  try {
    for (const [what, sql, constraint] of [
      // db/194: the captain has one writer, sheet_captain_set(); a write of the
      // mark past it is refused before any index is asked (42501).
      ["a second captain", `update match_squad set captain = true where match_id = $1 and player_id = '${XI.naidoo}'`, "42501"],
      ["the twelfth man as keeper", `update match_squad set keeper = true where match_id = $1 and player_id = '${XI.pillay}'`, "match_squad_keeper_plays"],
    ]) {
      await bypass.query("begin");
      await bypass.query("select set_config('app.user_id', $1, true)", ["88888888-0000-0000-0000-000000000004"]);
      const e = await bypass.query(sql, [open.id]).then(() => null, (x) => x);
      await bypass.query("rollback");
      ok(`with the route bypassed, ${what} is refused by the database (${constraint})`, e?.constraint === constraint || e?.code === constraint, e?.message);
    }
  } finally {
    await bypass.end().catch(() => {});
  }

  // Two saves of the same side at once (two coaches, or one coach's double tap):
  // each must land whole, one after the other, never a mix of the two sheets.
  const sheetA = [{ playerId: XI.whitfield, battingNo: 1, captain: true }, { playerId: XI.bekker, battingNo: 2, keeper: true }, { playerId: XI.naidoo, battingNo: 3 }];
  const sheetB = [{ playerId: XI.naidoo, battingNo: 1, captain: true, keeper: true }, { playerId: XI.pillay, battingNo: 2 }];
  const wantA = "Whitfield:1:C,Bekker:2:K,Naidoo:3", wantB = "Naidoo:1:C:K,Pillay:2";
  const races = [];
  for (let i = 0; i < 6; i++) {
    const [ra, rb] = await Promise.all([pick(open.id, coach1, "home", i % 2 ? sheetB : sheetA), pick(open.id, coach1, "home", i % 2 ? sheetA : sheetB)]);
    const got = await marks(open.id);
    races.push(`${ra.status}/${rb.status} ${got}`);
  }
  ok("two saves of one side at once: both are answered 200 and the side stands as one of them whole, never a mix",
     races.every((r) => r.startsWith("200/200 ") && [wantA, wantB].includes(r.slice(8))), races.join(" | "));
  await pick(open.id, coach1, "home", sheet);
  ok("...and a save after them stands as saved", (await marks(open.id)) === want, await marks(open.id));

  for (const [who, tok] of [["Westville's coach", wesCoach], ["a parent", mum], ["the pupil himself", pupil]]) {
    const r = await pick(open.id, tok, "home", [{ playerId: XI.pillay, battingNo: 1, captain: true, keeper: true }]);
    ok(`${who} may not save the side or name its captain: 403`, r.status === 403 && r.body?.error === "not_permitted", JSON.stringify(r));
  }
  ok("...and the sheet still stands as the coach saved it", (await marks(open.id)) === want, await marks(open.id));

  group("The request itself has to make sense");
  ok("a side must be home or away",
     (await pick(m.id, head, "sideways", squad.slice(1))).body?.error === "side_must_be_home_or_away");
  ok("an empty side is refused",
     (await pick(m.id, head, "home", [])).body?.error === "players_required");
  ok("the same boy twice is refused",
     (await pick(m.id, head, "home", [squad[1], squad[1]])).body?.error === "duplicate_player");
} catch (e) {
  fail++;
  console.log("\n  ✗ the walk threw:", e.message);
} finally {
  server.kill("SIGTERM");
  await pool.end().catch(() => {});
}

if (fail && serverErr.length) {
  console.log("\nServer stderr:\n" + serverErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nSQUAD SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
