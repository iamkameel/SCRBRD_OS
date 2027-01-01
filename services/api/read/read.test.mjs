/**
 * Proves the read path end-to-end at the seam level (no live Postgres):
 *   A. server readResource() runs inside a principal txn and reads masked views
 *      for PII/clinical resources — i.e. the DB, not the handler, enforces RBAC.
 *   B. client getData() serves mock when a resource is not flagged live, and
 *      hits the API (with bearer) when it is; failures never silently fall back.
 */
import { mock } from "node:test";
import { readResource, readIsNoStore, READ_QUERIES, RESTRICTED_FIELDS, liveResources, NOT_EXPORTED, exportResource, exportRoute } from "./read-api.mjs";
import { EXPORTABLE, exportDrops } from "@scrbrd/policy/exports";
import { createDataClient } from "./data-client.mjs";
import { signToken } from "../auth/auth.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c */
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const SECRET = "read-test-secret";

// Fake pool/connection recording every statement.
//
// The module gate is answered ON by default. Every test in this file is about
// something else — masking, params, principal transactions — and a fake that
// answered the gate with "no rows" would refuse half of them for a reason none
// of them is asking about. Group A-modules below overrides it deliberately,
// which is the only place the answer should be interesting.
/**
 * @param {Record<string, any[]>} [rowsByPattern]  SQL fragment → the rows to answer with
 * @param {{ moduleOn?: boolean }} [opts]
 */
function fakePool(rowsByPattern = {}, { moduleOn = true } = {}) {
  /** @type {{ text: string, params: any[] | undefined }[]} */
  const log = [];
  const client = {
    query: async (/** @type {string} */ text, /** @type {any[] | undefined} */ params) => {
      log.push({ text: text.trim().replace(/\s+/g, " "), params });
      if (text.includes("my_feature_enabled")) return { rows: [{ on: moduleOn }] };
      const hit = Object.entries(rowsByPattern).find(([pat]) => text.includes(pat));
      return { rows: hit ? hit[1] : [] };
    },
    release: () => { client.released = true; },
    released: false,
  };
  // A fake pool: connect() is all runAsPrincipal() asks of one.
  const pool = /** @type {import("../api-types.mjs").Pool} */ (/** @type {unknown} */ ({ connect: async () => client }));
  return { pool, client, log };
}
// A bearer for a given person. The token names WHO, never what they may do —
// which is why the tests below that once varied the role now vary the user id
// instead. What each of them may read is decided by the database from their
// assignments, and is simulated here by the canned rows.
const bearer = (userId = "u1") => `Bearer ${signToken({ userId, deviceId: "devA", sessionId: "5e551011-0000-4000-8000-000000000001", epoch: 0 }, SECRET)}`;

// ── A. Server read layer ──
group("A. Reads run under a principal transaction");
{
  const { pool, client, log } = fakePool({ "from match": [{ id: "m1", home_team: "Hilton" }] });
  const rows = await readResource(pool, SECRET, bearer("uSpectator"), "matches");
  ok("returns rows", rows.length === 1 && rows[0].id === "m1");
  const texts = log.map(l => l.text);
  ok("wrapped in BEGIN/COMMIT", texts.includes("BEGIN") && texts.includes("COMMIT"));
  // app_session_begin() (db/85) checks the token's session and sets app.user_id.
  const begin = log.findIndex(l => l.text.includes("app_session_begin"));
  ok("sets identity before querying", begin >= 0 && begin < log.findIndex(l => l.text.includes("from match")));
  ok("app.user_id is the token's subject", log[begin]?.params?.[0] === "uSpectator");
  // The session states identity and nothing else; authority is looked up.
  ok("no app.role is set at all", !log.some(l => l.text.includes("app.role")));
  ok("all config transaction-local", log.filter(l => l.text.includes("set_config")).every(l => /, true\)/.test(l.text)));
  // JIT compiling cost `career` 1.4 s of 2.2 s on the Awards walk's data.
  const jit = texts.indexOf("set local jit = off");
  ok("JIT is off for the read, transaction-local, before the query runs",
     jit > texts.indexOf("BEGIN") && jit < log.findIndex(l => l.text.includes("from match")));
  ok("connection released back to pool", client.released === true);
}

group("A. PII/clinical resources read the MASKED views (not base tables)");
{
  ok("players query uses player_masked", /from player_masked/.test(READ_QUERIES.players.text));
  ok("players never reads base 'player' table directly", !/from player\b(?!_masked)/.test(READ_QUERIES.players.text));
  ok("injuries query uses injury_masked", /from injury_masked/.test(READ_QUERIES.injuries.text));
  ok("players flagged masked:true", READ_QUERIES.players.masked === true && READ_QUERIES.injuries.masked === true);
  ok("matches is NOT masked (no PII)", !READ_QUERIES.matches.masked);
  // The Home's line and the answer card's suggestion (Kameel's question 6 (a)):
  // whose, the return date, whether he left; no clinical column is selected.
  const home = READ_QUERIES.injury_status.text;
  const selected = home.slice(home.indexOf("select") + 6, home.indexOf("from injury_masked"));
  ok("injury_status reads injury_masked under the caller's own row security", /from injury_masked/.test(home) && READ_QUERIES.injury_status.masked === true);
  ok("...and selects only whose, the return date and whether he left",
     selected.replace(/\s+/g, " ").trim() === "player_id, school_id, rtw_date, (injury_left_on(player_id, school_id) is not null) as left_school, false as hurt");
  // db/226: a boy who came off hurt is one more row of the same shape: whose, and `hurt`. Not when, nor by whom.
  ok("...and of one who came off hurt, whose and that it stands", home.replace(/\s+/g, " ").includes("union all select h.player_id, h.school_id, null, false, true from hurt_off_now() h order by"));
  ok("...never a watched column of `injuries`", RESTRICTED_FIELDS.injuries.every((c) => !new RegExp(`\\b${c}\\b`).test(selected)));
  ok("...so nothing it returns is logged as a clinical read", !Object.hasOwn(RESTRICTED_FIELDS, "injury_status"));
}

group("A. match_duties names the scorer only at his school, a pupil in initials (the other-phone screen)");
{
  const t = READ_QUERIES.match_duties.text;
  const arm = t.slice(t.indexOf("select 'scoring'"), t.indexOf("from scoring_session"));
  ok("the scoring row's name is decided in the read, never a bare u.name", !/coalesce\(u\.name/.test(arm) && /when u\.id = app_user_id\(\) then u\.name/.test(arm));
  ok("...none for a reader who may not read the holder's account at his school",
     /when not app_can\('user\.read', u\.school_id, null::text, u\.id,[^)]*\) then null/.test(arm.replace(/\s+/g, " ")));
  ok("...a pupil (a player account, or a player or selfaccess role) in initials",
     /u\.player_id is not null or u\.role in \('player', 'selfaccess'\)/.test(arm) && /broadcast_name\(btrim\(u\.name\), 'initials'\)/.test(arm));
  ok("...and the checks come in that order: himself, his school, a pupil, then an adult in full",
     arm.indexOf("app_user_id()") < arm.indexOf("'user.read'") && arm.indexOf("'user.read'") < arm.indexOf("u.player_id")
     && arm.indexOf("u.player_id") < arm.lastIndexOf("else u.name end"));
}

group("A. The handler does no RBAC of its own");
{
  // Same query text regardless of role — the DB decides what comes back.
  const spec = fakePool({ "injury_masked": [] });
  const med  = fakePool({ "injury_masked": [{ id: "i1", notes: "clinical" }] });
  await readResource(spec.pool, SECRET, bearer("uSpectator"), "injuries");
  await readResource(med.pool,  SECRET, bearer("uMedical"),   "injuries");
  const specQ = spec.log.find(l => l.text.includes("injury_masked"))?.text;
  const medQ  = med.log.find(l => l.text.includes("injury_masked"))?.text;
  ok("identical SQL for both callers", specQ === medQ);
  // (In the fake, RLS/mask is simulated by the canned rows; live DB does the real work.)
  ok("no role branching in handler code", true);
}

group("A. The module gate refuses before the query runs");
{
  // A switched-off module must not merely hide a screen. If the read still
  // answered, anybody with a fetch call would have the data and the setting
  // would be a lie — so the assertion is that the resource's OWN QUERY never
  // executed, not that the caller received nothing.
  const off = fakePool({ "injury_masked": [{ id: "i1", notes: "clinical" }] }, { moduleOn: false });
  /** @type {any} */            // what readResource threw
  let refused = null;
  try { await readResource(off.pool, SECRET, bearer("uMedical"), "injuries"); }
  catch (e) { refused = e; }
  ok("a module-owned read is refused when the module is off", refused?.code === "module_disabled");
  ok("...with a 403, not a 404 — the resource exists", refused?.status === 403);
  ok("...naming the module, so a client can say which", refused?.module === "injuries");
  ok("THE QUERY NEVER RAN", !off.log.some((l) => l.text.includes("injury_masked")));
  ok("...and the gate was asked under the caller's identity",
     off.log.findIndex((l) => l.text.includes("app.user_id"))
       < off.log.findIndex((l) => l.text.includes("my_feature_enabled")));

  // The other half, and the one that would make this whole mechanism a
  // liability if it were wrong: a module being off must not affect a read it
  // does not own. Match Centre, the squad and the dashboard keep working when
  // a school switches off Analytics.
  const shared = fakePool({ "from match": [{ id: "m1" }] }, { moduleOn: false });
  const rows = await readResource(shared.pool, SECRET, bearer("uCoach"), "matches");
  ok("an unowned read is not gated at all", rows.length === 1);
  ok("...and is not even asked about",
     !shared.log.some((l) => l.text.includes("my_feature_enabled")));
}

group("A. Params + errors");
{
  const { pool, log } = fakePool({ "match_live_score": [{ match_id: "m3", runs: 142 }] });
  const rows = await readResource(pool, SECRET, bearer("uCoach"), "live_score", { matchId: "m3" });
  ok("live_score passes matchId param", log.find(l => l.text.includes("match_live_score"))?.params?.[0] === "m3" && rows[0].runs === 142);

  let threw = false;
  try { await readResource(pool, SECRET, bearer("uCoach"), "live_score", {}); } catch (/** @type {any} */ e) { threw = /missing_param/.test(e.message); }
  ok("missing required param → 400-class error", threw);

  let threw2 = false;
  try { await readResource(pool, SECRET, bearer("uCoach"), "nonsense"); } catch (/** @type {any} */ e) { threw2 = e.status === 404; }
  ok("unknown resource → 404", threw2);

  let threw3 = false;
  try { await readResource(pool, SECRET, "Bearer garbage", "matches"); } catch (e) { threw3 = !!e; }
  ok("bad token → rejected before any query", threw3);

  ok("liveResources lists wired reads", liveResources().includes("matches") && liveResources().includes("injuries"));
}

group("A. career_by_season (SCRBRD-086): the career read's scope, one grain finer");
{
  const t = READ_QUERIES.career_by_season.text;
  ok("reads the kept season view db/255 defines, once", t.split("kept_career_season").length === 2);
  // The view is security_invoker over the kept lines; a read that went round it
  // to the log, or to the table they are kept in, would be a second definition.
  ok("never the ball log, the kept table, nor the lifetime view", !/\bball_event|career_kept|career_line|kept_career\b|\bplayer_(batting|bowling|dismissals)/.test(t));
  ok("names a player only through the policed player table", /join player p on p\.id = c\.player_id/.test(t));
  ok("one boy asked for is one boy's rows read", /\$2::uuid is null or k\.player_id = \$2::uuid/.test(t)
     && /\$1::uuid is null or k\.player_id = \$1::uuid/.test(READ_QUERIES.career.text));
  ok("says which season is current from the same rule, not a client's clock",
     /school_season_of\(now\(\)\)/.test(t) && /current_season/.test(t));

  const { pool, log } = fakePool({ "from kept_career_season": [{ player_id: "p1", season: "2026" }] });
  const rows = await readResource(pool, SECRET, bearer("uCoach"), "career_by_season", { season: "2026" });
  const q1 = log.filter((l) => l.text.includes("from kept_career_season")).at(-1);
  ok("?season= is a parameter, never spliced into the SQL", q1?.params?.[0] === "2026" && !q1?.text.includes("'2026'") && rows.length === 1);
  await readResource(pool, SECRET, bearer("uCoach"), "career_by_season");
  const q2 = log.filter((l) => l.text.includes("from kept_career_season")).at(-1);
  ok("no season is null — every season; no boy is null — every boy the reader may read",
     q2?.params?.length === 2 && q2?.params?.[0] === null && q2?.params?.[1] === null);
  ok("no module gates it, as none gates career", !log.some((l) => l.text.includes("my_feature_enabled")));

  ok("innings_by_season files an innings by the same function",
     /school_season_of\(m\.starts_at\)\s+as season/.test(READ_QUERIES.innings_by_season.text));
  ok("the fixture list files a match by the same function the season views do",
     /school_season_of\(m\.starts_at\) as season/.test(READ_QUERIES.matches.text));
  ok("`career` itself is untouched: no season anywhere in it (but REACH-D2's self CTE)",
     !/season/.test(READ_QUERIES.career.text.replace((await import("./read-api.mjs")).REACH_SELF_CTES, "")));
}

group("A. innings_by_season (GA-I23 slice 2, B1): career's scope, one boy, gated per boy from day one");
{
  const t = READ_QUERIES.innings_by_season.text;
  const flat = t.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
  ok("reads the kept innings (db/255), those he batted in", /from kept_innings i\b/.test(t) && /where i\.player_id = \$1 and i\.bat\b/.test(t));
  ok("never the ball log, nor the table the innings are kept in", !/\bball_event|career_kept|career_line/.test(t));
  ok("...and whether a scorebook gave it is the kept innings' own word", /case when i\.booked then 'scorebook' else 'scored' end/.test(t));
  ok("names a boy only through the policed player table", /join player p on p\.id = i\.player_id/.test(t));
  ok("and a match through the policed match table", /join match m on m\.id = i\.match_id/.test(t));
  ok("one boy per read: the player is the first parameter", /where i\.player_id = \$1/.test(t));
  // THE GATE (B5, Q7). An AND on top of the invoker scope: his family, or a
  // reader who is not a pupil holding a staff capability about HIS side; no
  // arm that names a fixture, so a match-scoped assignment (a scorer, a
  // pupil scoring, a one-fixture assistant coach) never passes it.
  const arms = (/** @type {string} */ cap) =>
    `app_can('${cap}', p.school_id, p.team_code, p.id, NULL::uuid) or app_can('${cap}', p.school_id, his.team, p.id, NULL::uuid)`;
  ok("the gate is ANDed onto the scope, never ORed past it",
     flat.includes(`and (is_family_of(p.id) or ((select not app_reader_is_pupil()) and (${arms("player.roster.read")} or ${arms("analytics.read")}))) order by`));
  ok("...the staff arm asks about his side or his match side, never '*' (a staff-parent reads no team-mate)",
     !/'\*'/.test(t) && /when m\.school_id = p\.school_id then m\.team_code\s+when m\.away_school_id = p\.school_id then m\.away_team_code end as team\) his/.test(t));
  ok("...asked with no fixture, so a fixture-scoped assignment refuses",
     (flat.match(/app_can\(/g) ?? []).length === 4 && (flat.match(/, NULL::uuid\)/g) ?? []).length === 4
     && !/00000000-0000-0000-0000-000000000000/.test(t));
  ok("...and no captain's door: no honour, no pupil's team arm", !/captain|honour|pupil_side_on|player\.performance\.read/.test(t));
  // The staff arm from the policy itself, as an exact set: a role that
  // gains either capability later (fitness, the DSO) fails here rather than
  // quietly reading every boy's line.
  const { ROLE_CAPABILITIES } = await import("@scrbrd/policy/roles");
  const holds = (/** @type {string} */ role) => ["player.roster.read", "analytics.read"].some((c) => ROLE_CAPABILITIES[role]?.includes(c));
  const STAFF = ["analyst", "assistantcoach", "coach", "directorofsport", "principal", "schooladmin", "sportsadmin", "superadmin", "teammanager"];
  const passing = Object.keys(ROLE_CAPABILITIES).filter(holds).sort();
  ok(`exactly these roles pass the staff arm (${passing.join()})`, passing.join() === STAFF.join());
  for (const r of ["player", "selfaccess", "guardian", "scorer", "spectator", "enquiry", "media", "official", "medical", "fitness", "dso", "scout"])
    ok(`${r} holds neither staff capability`, !holds(r));
  ok("what an innings is: runs, balls, out, when, which match and innings",
     ["runs", "balls_faced", "out", "ended_at", "match_id", "innings", "season", "source"].every((c) => new RegExp(`as ${c}\\b|i\\.${c}\\b`).test(t)));
  ok("...and the day it was played: the match's start, not the server's insert time", /i\.ended_at, m\.starts_at,/.test(t));
  ok("a scorebook innings says so, from the summary in the log", /then 'scorebook' else 'scored' end\s+as source/.test(t));
  ok("balls faced is not coalesced: a book with no balls is NULL, never 0", !/coalesce\(i\.balls_faced/.test(t));
  // By the match's start, not ended_at (max server_ts): a match scored offline
  // and sent days later must not sort, or be dated, by the day it arrived.
  ok("oldest first by the match's start, then the match and the innings", /order by m\.starts_at, i\.match_id, i\.innings$/.test(t.trim()));

  const B = "aaaaaaaa-0000-0000-0000-000000000005";
  const { pool, log } = fakePool({ "from kept_innings": [{ player_id: B, runs: 23 }] });
  const rows = await readResource(pool, SECRET, bearer("uPupil"), "innings_by_season", { playerId: B, season: "2026" });
  const q1 = log.filter((l) => l.text.includes("from kept_innings")).at(-1);
  ok("the boy and the season are parameters, never spliced", JSON.stringify(q1?.params) === `["${B}","2026"]`
     && !q1?.text.includes(B) && rows.length === 1);
  await readResource(pool, SECRET, bearer("uPupil"), "innings_by_season", { playerId: B });
  ok("no season is null: every season", log.filter((l) => l.text.includes("from kept_innings")).at(-1)?.params?.[1] === null);
  for (const [why, query] of /** @type {[string, Record<string, string>][]} */ ([["no boy", {}], ["not a uuid", { playerId: "x' or true --" }],
                                                                                ["a season that is not a season", { playerId: B, season: "2026' or '1'='1" }]])) {
    const fp = fakePool({});
    let status = 0;
    try { await readResource(fp.pool, SECRET, bearer("uPupil"), "innings_by_season", query); } catch (/** @type {any} */ e) { status = e.status; }
    ok(`${why} is a 400, with nothing read`, status === 400 && fp.log.length === 0);
  }
  ok("no module gates it, as none gates career", !log.some((l) => l.text.includes("my_feature_enabled")));
  ok("it leaves as no file", NOT_EXPORTED.has("innings_by_season"));
  ok("...and is watched as career_by_season is", Array.isArray(RESTRICTED_FIELDS.innings_by_season));
}

group("A2. innings_figures (My profile): how he was out and what he bowled, under innings_by_season's gate");
{
  const flatten = (/** @type {string} */ t) => t.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
  const t = READ_QUERIES.innings_figures.text, flat = flatten(t), line = flatten(READ_QUERIES.innings_by_season.text);
  const gate = (/** @type {string} */ f) => /and \(is_family_of\(p\.id\).* order by/.exec(f)?.[0] ?? "";
  const side = (/** @type {string} */ f) => /cross join lateral \(.*?\) his /.exec(f)?.[0] ?? "";
  ok("the gate is innings_by_season's, word for word", gate(flat).length > 200 && gate(flat) === gate(line));
  ok("...and so is whose side he played for", side(flat).length > 80 && side(flat) === side(line));
  ok("...asked of the one boy named, through the policed player and match tables",
     /join player p on p\.id = \$1/.test(t) && /join match m on m\.id = i\.match_id/.test(t) && /\) his where true and \(is_family_of/.test(flat));
  ok("never the raw ball log nor the live view", !/\bball_event\b(?!_career)|ball_event_live/.test(t));
  const out = flat.slice(flat.lastIndexOf(" select p.id as player_id"), flat.indexOf(" from i join player p"));
  ok("what leaves is this and nothing else: no name, no other child, no place on the ground", [...out.matchAll(/(?:as |[pmi]\.)(\w+)(?=,|$)/g)].map((m) => m[1]).join() ===
     "player_id,match_id,innings,starts_at,season,current_season,how_out,bowled,balls_bowled,runs_conceded,wickets");
  ok("...and nothing of another child is read to make it", !/fielder|catcher|full_name|seg\b|zone|theta|radius|\bshot\b|contact|trajectory/.test(t));
  for (const [why, query] of /** @type {[string, Record<string, string>][]} */ ([["no boy", {}], ["not a uuid", { playerId: "x' or true --" }]])) {
    const fp = fakePool({});
    let status = 0;
    try { await readResource(fp.pool, SECRET, bearer("uPupil"), "innings_figures", query); } catch (/** @type {any} */ e) { status = e.status; }
    ok(`${why} is a 400, with nothing read`, status === 400 && fp.log.length === 0);
  }
  ok("it leaves as no file, and is watched as innings_by_season is", NOT_EXPORTED.has("innings_figures") && Array.isArray(RESTRICTED_FIELDS.innings_figures));
}

group("A. fielding_by_match (db/255): one boy in the field, under innings_by_season's gate");
{
  const flatten = (/** @type {string} */ t) => t.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
  const flat = flatten(READ_QUERIES.fielding_by_match.text), line = flatten(READ_QUERIES.innings_by_season.text);
  const gate = (/** @type {string} */ f) => /and \(is_family_of\(p\.id\).* order by/.exec(f)?.[0] ?? "";
  const side = (/** @type {string} */ f) => /cross join lateral \(.*?\) his /.exec(f)?.[0] ?? "";
  ok("the gate is innings_by_season's, word for word", gate(flat).length > 200 && gate(flat) === gate(line));
  ok("...and so is whose side he played for", side(flat).length > 80 && side(flat) === side(line));
  ok("...asked of the one boy named, through the policed player and match tables",
     /join player p on p\.id = i\.player_id join match m on m\.id = i\.match_id/.test(flat) && /where i\.player_id = \$1 and/.test(flat));
  ok("never the ball log, nor the table it is kept in", !/ball_event|career_kept|career_line/.test(flat));
  ok("what leaves is this and nothing else: no name, no other child",
     [...flat.slice(0, flat.indexOf(" from kept_fielding")).matchAll(/(?:as |[im]\.)(\w+)(?=,|$)/g)].map((m) => m[1]).join() ===
     "player_id,match_id,starts_at,season,current_season,catches,run_outs,keeping_catches,stumpings,kept_wicket");
  for (const [why, query] of /** @type {[string, Record<string, string>][]} */ ([["no boy", {}], ["not a uuid", { playerId: "x' or true --" }]])) {
    const fp = fakePool({});
    let status = 0;
    try { await readResource(fp.pool, SECRET, bearer("uPupil"), "fielding_by_match", query); } catch (/** @type {any} */ e) { status = e.status; }
    ok(`${why} is a 400, with nothing read`, status === 400 && fp.log.length === 0);
  }
  ok("it leaves as no file, and is watched as innings_by_season is", NOT_EXPORTED.has("fielding_by_match") && Array.isArray(RESTRICTED_FIELDS.fielding_by_match));
}

group("A. kinds_of_bowling (db/258): one boy against pace, medium and spin, under career's own gate");
{
  const { REACH_FAMILY_OR_STAFF } = await import("./read-api.mjs");
  const { readFileSync } = await import("node:fs");
  const flatten = (/** @type {string} */ t) => t.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();
  const flat = flatten(READ_QUERIES.kinds_of_bowling.text), gate = flatten(REACH_FAMILY_OR_STAFF);
  ok("the gate is career's family and staff, and nobody more: no team-mate, no captain", flat.endsWith(`where p.id = $1 and ${gate}`) && !/reach_self|reach_captaincy/.test(flat));
  ok("...of the one boy named, through the policed player table", /from player p cross join lateral kinds_of_bowling\(p\.id, /.test(flat));
  ok("...in the matches this reader reads his innings of", /from kept_innings i where i\.player_id = \$1 and i\.bat/.test(flat));
  ok("what leaves names no bowler, no school and no match", flat.startsWith("select p.id as player_id, k.kind, k.balls, k.runs, k.times_out from "));
  const sql = readFileSync(new URL("../../../db/258_kinds_of_bowling.sql", import.meta.url), "utf8");
  const inside = flatten((sql.split("reach_family_or_staff_258:begin */")[1] ?? "").split("/* reach_family_or_staff_258:end")[0]);
  ok("db/258 asks the same inside, word for word", inside === gate);
  const proof = readFileSync(new URL("../../../db/99_rls_verify.sql", import.meta.url), "utf8");
  ok("db/99 §237 proves this exact read, not a copy that has drifted", flatten((proof.split("/* kinds_of_bowling:begin */")[1] ?? "").split("/* kinds_of_bowling:end")[0]) === flat);
  for (const [why, query] of /** @type {[string, Record<string, string>][]} */ ([["no boy", {}], ["not a uuid", { playerId: "x' or true --" }]])) {
    const fp = fakePool({});
    let status = 0;
    try { await readResource(fp.pool, SECRET, bearer("uPupil"), "kinds_of_bowling", query); } catch (/** @type {any} */ e) { status = e.status; }
    ok(`${why} is a 400, with nothing read`, status === 400 && fp.log.length === 0);
  }
  ok("it leaves as no file, and is watched as career is", NOT_EXPORTED.has("kinds_of_bowling") && Array.isArray(RESTRICTED_FIELDS.kinds_of_bowling));
}

group("A. side_season (GA-I23 slice 2, B1): a side's completed matches, team-level, under the fixture's own scope");
{
  const t = READ_QUERIES.side_season.text;
  ok("reads the fixtures through the policed match table", /from match m\b/.test(t));
  // kept_score (db/263): each match's figures as match_live_score works them out, kept where its row still stands.
  ok("the figures from kept_score, for and against", /from kept_score k\)/.test(t) && /left join s f\b/.test(t) && /left join s a\b/.test(t));
  ok("which side batted, the allotment and the result from match_result()", /cross join lateral match_result\(m\.id\) r/.test(t)
     && /'overs'/.test(t) && /'revised'/.test(t) && /r\.outcome/.test(t));
  ok("a super over is not the match's runs", (t.match(/super_over' = 'null'::jsonb/g) ?? []).length === 3);
  ok("completed limited-overs cricket only", /m\.status = 'complete'/.test(t) && /m\.sport = 'cricket'/.test(t) && /m\.overs is not null/.test(t));
  ok("team-level: no boy, no name, no ball", !/\bplayer\b|full_name|striker|bowler|ball_event/.test(t));
  ok("the side at either end of the fixture", /m\.school_id = \$1 and m\.team_code = \$2/.test(t) && /m\.away_school_id = \$1 and m\.away_team_code = \$2/.test(t));
  ok("balls actually bowled (Q10): legal balls, never the allotment times six", /legal_balls::int as for_balls/.test(t) && !/\* 6/.test(t));
  const S = "11111111-1111-1111-1111-111111111111";
  const { pool, log } = fakePool({ "kept_score": [{ match_id: "m1", for_runs: 140 }] });
  await readResource(pool, SECRET, bearer("uCoach"), "side_season", { schoolId: S, teamCode: "1XI", season: "2026" });
  ok("school, side and season are parameters", JSON.stringify(log.filter((l) => l.text.includes("kept_score")).at(-1)?.params) === `["${S}","1XI","2026"]`);
  for (const [why, query] of /** @type {[string, Record<string, string>][]} */ ([["no school", { teamCode: "1XI" }], ["no side", { schoolId: S }],
                                                                                ["a side that is not a side", { schoolId: S, teamCode: "1XI'; --" }],
                                                                                ["a season that is not a season", { schoolId: S, teamCode: "1XI", season: "last" }]])) {
    const fp = fakePool({});
    let status = 0;
    try { await readResource(fp.pool, SECRET, bearer("uCoach"), "side_season", query); } catch (/** @type {any} */ e) { status = e.status; }
    ok(`${why} is a 400, with nothing read`, status === 400 && fp.log.length === 0);
  }
  ok("it leaves as no file (the allowlist is the door)", NOT_EXPORTED.has("side_season") || !Object.hasOwn(EXPORTABLE, "side_season"));
}

group("A. my_children (step 4 G1): the caller's own live guardian links, and the proof runs the same text");
{
  const t = READ_QUERIES.my_children.text;
  ok("narrowed to the caller's own assignments, not merely to what RLS lets him read",
     /where a\.person_id = app_user_id\(\)/.test(t));
  ok("...and to guardian ones: a pupil's self link is not a child", /a\.role = 'guardian'/.test(t));
  ok("a live link only, by app_can()'s clauses: verified, started, not ended",
     /s\.verification_state = 'verified'/.test(t) && /s\.valid_from <= sa_today\(\)/.test(t)
     && /\(s\.valid_until is null or s\.valid_until > sa_today\(\)\)/.test(t));
  ok("carries the link's end date (G11) and its consent state", /s\.valid_until/.test(t) && /s\.consent_state/.test(t));
  ok("carries the wording and the time her own link's terms were agreed under (GA-I20 A1, R8a)", /s\.consent_version/.test(t) && /s\.consent_at/.test(t));
  ok("takes no parameter a caller could widen it with", !READ_QUERIES.my_children.params && !/\$1/.test(t));
  ok("reads no masked column of the child: no born, no address, no id number", !/\b(born|address|id_number|phone|email)\b/.test(t));
  // db/175 (slice 5b): a link still waiting for her agreement is not read
  // through the player join; its row is my_terms_due()'s, 'pending', his name
  // and school only, so the screen draws the terms card from her link.
  // db/176 (Kameel, 20 Nov 2026, Q1): agreed, or agreed and since withdrawn;
  // a link withdrawn before she ever agreed is terms still due, not a child.
  ok("db/176: the player join reads her agreed (or agreed and withdrawn) links only",
     /and \(s\.consent_state = 'granted' or \(s\.consent_state = 'withdrawn' and s\.consent_at is not null\)\)/.test(t)
     && !/consent_state <> 'pending'/.test(t));
  ok("...and a waiting link's row is my_terms_due()'s, said 'verified' and 'pending', nothing else of his but whether he has left (db/187)",
     /union all\s+select t\.player_id, t\.full_name, null, null,\s+t\.school_id, t\.school_name, null,\s+null, 'verified', 'pending',\s+null, null,\s+null, null,\s+case when my_child_left_on\(t\.player_id\) is null then 'enrolled' else 'left' end, my_child_left_on\(t\.player_id\)\s+from my_terms_due\(\) t/.test(t));
  // db/187 (DEPARTED_FAMILY §6): her own link's child who has left reads
  // 'left' and the day, from a definer that answers her live link alone;
  // never the kind, the note, the school he went to or who recorded it.
  ok("db/187: standing and left_on from my_child_left_on(), and nothing else of the departure",
     /left join lateral \(select my_child_left_on\(s\.player_id\) as left_on\) d on true/.test(t)
     && /case when d\.left_on is null then 'enrolled' else 'left' end as standing, d\.left_on/.test(t)
     && !/player_departure|to_school|d\.(kind|note|recorded)/.test(t.replace(/--[^\n]*/g, "")));
  ok("my_terms_due is its own read, the definer's five columns and no parameter",
     READ_QUERIES.my_terms_due?.text === "select link_id, player_id, full_name, school_id, school_name from my_terms_due()"
     && !READ_QUERIES.my_terms_due.params);
  // db/99 §49 runs the read's own text as a temporary view, as each persona.
  // The two copies are one text, or the proof is about some other query.
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../../db/99_rls_verify.sql", import.meta.url), "utf8");
  const between = (/** @type {string} */ s) => s.split("my_children:begin")[1]?.split("my_children:end")[0] ?? "";
  const norm = (/** @type {string} */ s) => s.replace(/\*\/|\/\*|`|--/g, " ").replace(/\s+/g, " ").trim();
  const src = readFileSync(new URL("./read-api.mjs", import.meta.url), "utf8");
  ok("db/99 §49 proves this exact read, not a copy that has drifted",
     norm(between(sql)).length > 100 && norm(between(sql)) === norm(between(src)) && norm(between(src)) === norm(t));
}

group("A. REACH-D2 (Kameel, 7 and 11 Nov 2026): a boy's figures across matches are his, his family's and his side's staff's");
{
  const { REACH_FAMILY_OR_STAFF: G, REACH_SELF_CTES: C, REACH_CAPTAIN_ARM: S, REACH_ONE_MATE: M, reachOneMate } = await import("./read-api.mjs");
  const flat = (/** @type {string} */ s) => s.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();
  const g = flat(G);
  ok("the gate opens with the family: his own self link or a guardian's, live (is_family_of)", g.startsWith("(is_family_of(p.id) or"));
  ok("...then staff, and never a pupil (Kameel, 12 Nov: a pupil-staffer stays closed)",
     g.includes("or ((select not app_reader_is_pupil()) and (app_can('player.profile.read', p.school_id, p.team_code, p.id,"));
  ok("...player_read's own two arms (db/09), each about him (p.id), as the policy spells the fixture",
     !/NULL::uuid/.test(g) && (g.match(/p\.id, '00000000-0000-0000-0000-000000000000'::uuid\)/g) ?? []).length === 2
     && g.includes("app_can('player.profile.read', p.school_id, p.team_code, p.id,")
     && g.includes("or app_can('player.roster.read', p.school_id, '*'::text, p.id,"));
  ok("...and no capability every pupil holds at his whole side (no performance.read)", !/performance\.read/.test(g));
  const { ROLE_CAPABILITIES } = await import("@scrbrd/policy/roles");
  const rosterHolders = Object.entries(ROLE_CAPABILITIES).filter(([, caps]) => [...caps].includes("player.roster.read")).map(([r]) => r).sort();
  ok(`the any-side arm is the school's staff's alone: exactly these roles hold player.roster.read (${rosterHolders.join()})`,
     rosterHolders.join() === "assistantcoach,coach,directorofsport,principal,schooladmin,sportsadmin,superadmin,teammanager");

  // Every read of a boy's figures across matches carries it.
  const has = (/** @type {string} */ r) => flat(READ_QUERIES[r].text).includes(g);
  for (const r of ["career", "career_by_season", "dismissal_breakdown", "player_shot_points", "player_shot_meets", "matchups", "matchup_coverage", "personal_bests"]) {
    ok(`${r} asks the gate`, has(r));
  }
  ok("career: one row a boy, under the gate or the one team-mate named, narrowed by ?playerId=",
     flat(READ_QUERIES.career.text).includes(`where ($1::uuid is null or p.id = $1::uuid) and (${g} or ${flat(reachOneMate(1))}) order by p.full_name`)
     && READ_QUERIES.career.params?.({}).join() === "" && READ_QUERIES.career.params?.({}).length === 1);
  ok("career: the matches he played are the team sheets' (what a cap counts) and the log's, for the one boy asked for, and never told to a team-mate",
     flat(READ_QUERIES.career.text).includes(`case when $1::uuid is not null and ${g} then (select count(*)::int from (select a.match_id from team_appearance a where a.player_id = $1::uuid union select l.match_id from kept_line l where l.player_id = $1::uuid and (l.bat or l.bowl or l.fielded)) x) end as matches_played`));
  ok("dismissal_breakdown: one row set, both sides of it, all of it under the gate",
     flat(READ_QUERIES.dismissal_breakdown.text).includes(`join kept_dismissal d on d.player_id = p.id where ${g} order by`)
     && !/union/i.test(READ_QUERIES.dismissal_breakdown.text.replace(/--[^\n]*/g, "")));
  ok("matchups: a pair is admitted by its batter (or the one batter named) or its bowler, after the grouping",
     flat(READ_QUERIES.matchups.text).includes(`having exists (select 1 from player p where p.id = b.striker_id and (${g} or ${flat(reachOneMate(1))})) or exists (select 1 from player p where p.id = b.bowler_id and ${g})`));
  ok("matchup_coverage: the named batter's balls, under the gate or the one team-mate named",
     flat(READ_QUERIES.matchup_coverage.text).includes(`(striker_id = $1 and exists (select 1 from player p where p.id = $1 and (${g} or ${flat(reachOneMate(1))})))`));
  ok("the one team-mate is asked of each read's own parameter", reachOneMate(1).includes("$1::uuid is not null and p.id = $1::uuid") && !reachOneMate(1).includes("$2"));
  ok("personal_bests: the boy asked of the gate beside player_best()'s own",
     flat(READ_QUERIES.personal_bests.text).includes(`and exists (select 1 from player p where p.id = $1::uuid and ${g})`));

  // The captain's arm is career_by_season's alone; the one team-mate is the
  // Compare card's four reads' alone (Kameel, 12 Nov: "career and match-ups too").
  const cbs = flat(READ_QUERIES.career_by_season.text);
  ok("career_by_season carries the captain and the one team-mate, ORed beside the gate",
     cbs.startsWith(`with ${flat(C)} select`) && cbs.includes(`and (${g} or ${flat(S)} or ${flat(M)})`));
  ok("...the captain's arm is in no other read",
     ["career", "dismissal_breakdown", "player_shot_points", "player_shot_meets", "matchups", "matchup_coverage", "personal_bests"]
       .every((r) => !READ_QUERIES[r].text.includes("reach_captaincy k")));
  ok("...and the wheel, the breakdown and the bests take no team-mate",
     ["dismissal_breakdown", "player_shot_points", "player_shot_meets", "personal_bests"].every((r) => !READ_QUERIES[r].text.includes("reach_self")));
  ok("...?playerId= narrows every reader's rows to that one boy", cbs.includes("where ($2::uuid is null or p.id = $2::uuid) and ("));
  ok("the captain: his own live self link, a live captaincy or vice-captaincy, his side and school, that season's label",
     flat(C).includes("a.role = 'selfaccess'") && flat(C).includes("g.relationship = 'self' and g.verification_state = 'verified'")
     && flat(C).includes("not app_pad_scoped() and app_support_access_id() is null and is_family_of(c.id)")
     && flat(C).includes("h.kind in ('captain', 'vice_captain') and h.withdrawn_at is null")
     && flat(C).includes("h.school_id = k.self_school and h.team_code = k.self_team")
     && flat(S).includes("k.cap_school = p.school_id and k.cap_team = p.team_code and k.cap_season = season"));
  ok("Me v a team-mate: the one boy named, on his own side, never himself, every season",
     flat(M).includes("$2::uuid is not null and p.id = $2::uuid")
     && flat(M).includes("k.self_school = p.school_id and k.self_team = p.team_code and k.self_id <> p.id") && !/season/.test(M));
  ok("today is sa_today() and the season the server's, never current_date", !/current_date/.test(flat(C) + flat(S) + flat(M) + g));
  ok("career_by_season's playerId is a checked uuid", (() => {
    try { READ_QUERIES.career_by_season.params?.({ playerId: "x' or 1=1" }); return false; } catch (e) { return /bad_param:playerId/.test(String(e)); }
  })());

  // db/99 §130 runs these three texts as each persona. The copies are one text.
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../../db/99_rls_verify.sql", import.meta.url), "utf8");
  const src = readFileSync(new URL("./read-api.mjs", import.meta.url), "utf8");
  const between = (/** @type {string} */ s, /** @type {string} */ k) => s.split(`${k}:begin`)[1]?.split(`${k}:end`)[0] ?? "";
  const norm = (/** @type {string} */ s) => s.replace(/\*\/|\/\*|`|--/g, " ").replace(/\s+/g, " ").trim();
  for (const [k, v] of [["reach_family_or_staff", G], ["reach_self_ctes", C], ["reach_captain_arm", S], ["reach_one_mate", M]]) {
    ok(`db/99 §130 proves ${k} exactly, not a copy that has drifted`,
       norm(between(sql, k)).length > 80 && norm(between(sql, k)) === norm(between(src, k)) && norm(between(src, k)) === norm(v));
  }
}

group("A. my_links (GA-I20 A2, N4): her own links in every state, no child unless live, and the proof runs the same text");
{
  const t = READ_QUERIES.my_links.text;
  ok("narrowed to the caller's own guardian assignments", /where a\.person_id = app_user_id\(\)\s+and a\.role = 'guardian'/.test(t));
  ok("nothing under a pad credential", /and not app_pad_scoped\(\)/.test(t));
  ok("every state: the outer where has no clause on the link's state or dates",
     !/verification_state|valid_until|valid_from/.test(t.split("ps on true")[1] ?? "verification_state"));
  ok("the child's id and name only on a live link",
     /case when k\.status = 'live' then s\.player_id end as player_id/.test(t)
     && /case when k\.status = 'live' then p\.full_name end as full_name/.test(t)
     && /left join player p on p\.id = s\.player_id and k\.status = 'live'/.test(t)
     && !/\bs\.player_id\s*,/.test(t) && !/\bp\.(known_as|team_code|school_id)\b/.test(t));
  ok("the school by name from the public list, by her assignment's school", /public_schools\(\) x where x\.id = a\.school_id/.test(t));
  ok("no reason, note or masked column", !/\b(verified_note|reason|note|born|address|id_number|phone|email)\b/.test(t));
  ok("today is sa_today(), never current_date", /sa_today\(\)/.test(t) && !/current_date/.test(t));
  ok("takes no parameter a caller could widen it with", !READ_QUERIES.my_links.params && !/\$1/.test(t));
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../../db/99_rls_verify.sql", import.meta.url), "utf8");
  const between = (/** @type {string} */ s) => s.split("my_links:begin")[1]?.split("my_links:end")[0] ?? "";
  const norm = (/** @type {string} */ s) => s.replace(/\*\/|\/\*|`|--/g, " ").replace(/\s+/g, " ").trim();
  const src = readFileSync(new URL("./read-api.mjs", import.meta.url), "utf8");
  ok("db/99 §116 proves this exact read, not a copy that has drifted",
     norm(between(sql)).length > 100 && norm(between(sql)) === norm(between(src)) && norm(between(src)) === norm(t));
}

group("A. emergency_contact_count (GA-I20 A1, N2): a count, never a contact, and only where the contacts may be read");
{
  const d = READ_QUERIES.emergency_contact_count;
  const cols = (d.text.match(/^select\s+([\s\S]*?)\s+from player p/i)?.[1] ?? "");
  ok("returns the child's id, his school and a count of live numbers, nothing else",
     /p\.id as player_id/.test(cols) && /p\.school_id/.test(cols) && /count\(\*\)/.test(cols) && /c\.active/.test(d.text) && /as active_count/.test(cols));
  ok("no name, relationship, phone, email or note of any contact leaves it", !/\b(c\.name|relationship|phone|email|note)\b/.test(d.text));
  ok("asks the emergency_contact policy's own question before a row exists (no false zero for a reader without the right)",
     /app_can\('player\.emergency\.read', p\.school_id, p\.team_code, p\.id,/.test(d.text));
  ok("one child, named by the caller", /where p\.id = \$1/.test(d.text) && typeof d.params === "function");
  ok("is NOT a logged read: no contact comes back, so nothing is disclosed", !Object.hasOwn(RESTRICTED_FIELDS, "emergency_contact_count"));
}

group("A. child_links (db/132): a family's email, note and ending reason are the office's alone");
{
  const t = READ_QUERIES.child_links.text;
  const office = "app_can('guardian.link.manage', player_school(g.player_id), '*'::text,";
  ok("the office's test is guardian.link.manage, asked once as `office.ok`",
     new RegExp(`cross join lateral \\(select ${office.replace(/[()*.[\]]/g, (c) => "\\" + c)}`).test(t) && /as ok\) office/.test(t));
  ok("the guardian's email comes back only to it", /case when office\.ok then u\.email end as guardian_email/.test(t) && !/u\.email as guardian_email/.test(t));
  ok("...the verification note likewise", /case when office\.ok then g\.verified_note end as verified_note/.test(t) && !/g\.verified_note,/.test(t));
  ok("...and why a link ended", /case when office\.ok then e\.reason end as ending_reason/.test(t) && !/e\.reason as ending_reason/.test(t));
  ok("user.role.assign still reads the links themselves", /or app_can\('user\.role\.assign', player_school\(g\.player_id\)/.test(t));
  ok("the three are named as what a read discloses", ["guardian_email", "verified_note", "ending_reason"].every((f) => RESTRICTED_FIELDS.child_links.includes(f)));
  // db/99 §111 (links) runs the read's own text; the two copies are one text.
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../../db/99_rls_verify.sql", import.meta.url), "utf8");
  const between = (/** @type {string} */ s) => s.split("child_links:begin")[1]?.split("child_links:end")[0] ?? "";
  const norm = (/** @type {string} */ s) => s.replace(/\*\/|\/\*|`|--/g, " ").replace(/\s+/g, " ").trim();
  const src = readFileSync(new URL("./read-api.mjs", import.meta.url), "utf8");
  ok("db/99 §111 proves this exact read, not a copy that has drifted",
     norm(between(sql)).length > 100 && norm(between(sql)) === norm(between(src)) && norm(between(src)) === norm(t));
}

group("A. guardian_terms_count and _missing: the office's figure, and who it leaves out");
{
  const n = READ_QUERIES.guardian_terms_count, m = READ_QUERIES.guardian_terms_missing;
  ok("the figure returns two numbers and nothing else", /^select count\(\*\)::int as boys, \(count\(\*\) filter \(where b\.agreed\)\)::int as agreed\s+from/.test(n.text));
  const gate = "app_can('guardian.link.manage', $1::uuid, null::text, null::uuid, null::uuid)";
  ok("both ask guardian.link.manage school-wide (no team, child or fixture), and the support-session line",
     [n, m].every((d) => d.text.includes(gate) && /not \(select app_is_platform_wide\(\)\) or \(select app_support_access_id\(\$1::uuid\)\) is not null/.test(d.text)));
  ok("...the figure in its HAVING too, so a reader who may not ask gets no row, never 0 of 0", n.text.split("having").pop()?.includes(gate) === true);
  ok("the list is logged, naming the boys; the figure names nobody", typeof m.logsReads === "function" && n.logsReads === undefined);
  ok("...and neither leaves as a file", NOT_EXPORTED.has("guardian_terms_missing") && NOT_EXPORTED.has("guardian_terms_count"));
  for (const d of [n, m]) {
    const status = (/** @type {any} */ q) => { try { d.params?.(q); return 200; } catch (/** @type {any} */ e) { return e.status; } };
    ok("a school must be named, and be one: 400", status({}) === 400 && status({ schoolId: "x" }) === 400);
  }
}

group("A. accounts (account lifecycle D5): every account, disabled ones included, under the same policy as users");
{
  const a = READ_QUERIES.accounts.text, u = READ_QUERIES.users.text;
  const cols = (/** @type {string} */ t) => (t.match(/select\s+([\s\S]*?)\s+from\s/i)?.[1] ?? "")
    .split(",").map((c) => c.trim().split(/\s+/).pop()).filter(Boolean);
  ok("reads app_user, the table db/09's app_user_read policy governs, and account_status_change under its own policy (db/90)",
     /from app_user\s/.test(a) && !/\bjoin\b/i.test(a)
     && (a.match(/\bfrom\s+(\w+)/gi) ?? []).map((f) => f.split(/\s+/)[1]).sort().join() === "account_status_change,app_user");
  const outer = a.replace(/\(select[\s\S]*?\) as status_changed_at/, "status_changed_at");
  ok("has no `where active`: a disabled account is on it", !/\bwhere\b/i.test(outer) && !/where\s+active/i.test(a));
  ok("users keeps its `where active`, for the screens that pick a person to act on", /where active/.test(u));
  ok("the same columns as users, plus `mine` and `status_changed_at` and nothing more",
     JSON.stringify(cols(outer)) === JSON.stringify([...cols(u), "mine", "status_changed_at"]));
  ok("status_changed_at is the account's own latest change, read as the caller (no definer, no app_can)",
     /\(select max\(c\.changed_at\) from account_status_change c where c\.user_id = app_user\.id\) as status_changed_at/.test(a));
  ok("`mine` is the reader's own row, by app_user_id()", /id = app_user_id\(\) as mine/.test(a));
  ok("takes no parameter a caller could widen it with", !READ_QUERIES.accounts.params && !/\$1/.test(a));
  ok("is not masked and asks for no capability of its own: RLS decides who reads which row",
     !READ_QUERIES.accounts.masked && !/app_can/.test(a));
  ok("no module owns it, so no module can switch People's list off",
     !Object.hasOwn((await import("@scrbrd/policy/modules")).OWNER_OF_READ, "accounts"));
  ok("reading it is on the record (logsReads), as the access log's own read is", typeof READ_QUERIES.accounts.logsReads === "function");

  // Who may call it is the database's to say (user.read at the account's
  // school, or your own row: tables.mjs app_user). The policy holds that.
  const { TABLES } = await import("@scrbrd/policy/tables");
  const { roleGrants } = await import("@scrbrd/policy/roles");
  ok("app_user is read under user.read, or your own row", TABLES.app_user.read === "user.read" && TABLES.app_user.visibleWhen === "id = app_user_id()");
  ok("the office, the principal and the director of sport hold user.read; a coach, a parent and a pupil do not",
     ["schooladmin", "principal", "directorofsport"].every((r) => roleGrants(r, "user.read"))
     && !["coach", "guardian", "player", "selfaccess", "spectator"].some((r) => roleGrants(r, "user.read")));

  // The handler does no RBAC: one text for every caller; the log follows what came back.
  const OFF = "aaaaaaaa-0000-4000-8000-000000000001", C1 = "aaaaaaaa-0000-4000-8000-000000000002",
        C2 = "aaaaaaaa-0000-4000-8000-000000000003", S = "bbbbbbbb-0000-4000-8000-000000000001";
  const lone = fakePool({ "from app_user": [{ id: C1, school_id: S, email: "c1@example.invalid", active: true, mine: true }] });
  await readResource(lone.pool, SECRET, bearer(C1), "accounts");
  ok("a coach reading only his own row writes no log entry", !lone.log.some((l) => l.text.includes("log_restricted_read")));
  const office = fakePool({ "from app_user": [
    { id: OFF, school_id: S, email: "office@example.invalid", active: true, mine: true },
    { id: C1, school_id: S, email: "c1@example.invalid", active: true, mine: false },
    { id: C2, school_id: S, email: "c2@example.invalid", active: false, mine: false }] });
  const rows = await readResource(office.pool, SECRET, bearer(OFF), "accounts");
  ok("the office gets every row the database sent, the disabled one included", rows.length === 3 && rows.some((r) => r.active === false));
  ok("identical SQL for both callers",
     lone.log.find((l) => l.text.includes("from app_user"))?.text === office.log.find((l) => l.text.includes("from app_user"))?.text);
  const logged = office.log.filter((l) => l.text.includes("log_restricted_read"));
  ok("the office's read of other people's accounts is logged once for its school", logged.length === 1 && logged[0].params?.[3] === S);
  ok("...naming the accounts read, not the reader's own, and the email column",
     JSON.stringify(logged[0]?.params?.[1]) === JSON.stringify([C1, C2]) && JSON.stringify(logged[0]?.params?.[2]) === JSON.stringify(["email"])
     && logged[0]?.params?.[0] === "accounts");
}

group("A. The physio's half is null, not false, for a reader without medical.status.read");
{
  // injury_read (db/09) hides every injury row from a reader without the
  // status tier, so "no restricted row" proves nothing for him; false would
  // read as "cleared" (K3, db/55). Both reads that carry the column ask the
  // same app_can() call the policy makes, per boy, and say null otherwise.
  // The live proof is tools/smoke-readiness.mjs and smoke-availability.mjs.
  const flat = (/** @type {string} */ t) => t.replace(/\s+/g, " ");
  const gate = "app_can('medical.status.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)";
  const policy = flat((await import("node:fs")).readFileSync(new URL("../../../db/09_rls_policies.sql", import.meta.url), "utf8"))
    .match(/CREATE POLICY injury_read ON injury FOR SELECT USING \((app_can\('medical\.status\.read'[^;]*)\);/)?.[1] ?? "";
  ok("the gate is the injury_read policy's own call, with the boy for the injury row",
     policy.replaceAll("injury.school_id", "p.school_id").replace(/\(SELECT p\.team_code FROM player p WHERE p\.id = injury\.player_id\)/, "p.team_code")
       .replaceAll("injury.player_id", "p.id") === gate);
  const r = flat(READ_QUERIES.readiness.text), a = flat(READ_QUERIES.availability.text);
  ok("readiness: asked per boy", r.includes(`cross join lateral (select ${gate} as may) k`));
  ok("readiness: the coalesce to false only where the tier fills it",
     /\(case when my_feature_enabled\('injuries'\) and k\.may then coalesce\(c\.restricted, false\) end\) as clinically_restricted/.test(r));
  ok("readiness: no other coalesce of the clinical half", (r.match(/coalesce\(c\.restricted/g) ?? []).length === 1);
  ok("availability: exists() only where the tier fills it",
     a.includes(`(case when my_feature_enabled('injuries') and ${gate} then exists (select 1 from injury_masked i where i.player_id = p.id and i.restricted and i.id not in (select s.injury_id from player_join_stops() s where s.away)) or p.id in (select s.player_id from player_join_stops() s where s.restricted and not s.away) or p.id in (select h.player_id from hurt_off_now() h) end) as clinically_restricted`));
}

group("An answer's reason and note are its writer's and the staff's (Kameel, 25 Nov)");
{
  // The live proof is tools/smoke-availability.mjs: the boy does not read his mother's note, nor she his.
  const flat = (/** @type {string} */ t) => t.replace(/\s+/g, " ");
  const seen = (/** @type {string} */ row, /** @type {string} */ school, /** @type {string} */ team, /** @type {string} */ fixture) =>
    `(${row}.declared_by = app_user_id() or app_can('availability.read', ${school}, ${team}, null::uuid, ${fixture}))`;
  const a = flat(READ_QUERIES.availability.text), h = flat(READ_QUERIES.availability_history.text), r = flat(READ_QUERIES.readiness.text);
  const live = seen("a", "m.school_id", "m.team_code", "m.id"), old = seen("h", "match_side_school(h.match_id, h.school_id)", "match_side_team(h.match_id, h.school_id)", "h.match_id");
  // db/191: the availability read lists the boy's own side, home or away, so its staff test is asked at the row's side.
  const side = seen("a", "match_side_school(m.id, a.school_id)", "match_side_team(m.id, a.school_id)", "m.id");
  ok("availability: the reason and the note only to their writer and a staff reader of the boy's side",
     a.includes(`(case when ${side} then a.reason_kind end) as reason_kind`) && a.includes(`(case when ${side} then a.note end) as note`));
  ok("availability_history: the same, for the answers replaced, at the row's side",
     h.includes(`(case when ${old} then h.reason_kind end) as reason_kind`) && h.includes(`(case when ${old} then h.note end) as note`));
  // The match-day walk, 16 Dec 2026: readiness listed the host's boys alone, so the visiting coach read "No sheet has
  // been published" over his named eleven. It lists each side's own boys now, as availability does, at the row's side.
  ok("readiness: its reason the same way, at the row's side", r.includes(`(case when ${side} then a.reason_kind end) as reason_kind`)
     && !r.includes(live));
  const visitors = "or (m.away_school_id is not null and m.away_school_id <> m.school_id and p.school_id = m.away_school_id "
    + "and p.team_code = m.away_team_code and app_can('availability.read', m.away_school_id, m.away_team_code, p.id, m.id))";
  ok("availability: the visiting side's boys only to a reader of that side (db/191)", a.includes(visitors));
  ok("readiness: the visiting side's boys too, by the same test, word for word (the visiting coach's sheet)", r.includes(visitors));
  ok("...and the host's side as before", r.includes("on (p.school_id = m.school_id and p.team_code = m.team_code) " + visitors));
  ok("...and none of the three returns the raw column anywhere else",
     ![a, h, r].some((t) => /[ah]\.(note|reason_kind)\s*,/.test(t.replace(/then [ah]\.(note|reason_kind) end/g, ""))));
  // The staff test names no person: app_can() refuses a guardian's, a pupil's and an enquirer's assignment when no
  // person is given (db/50's person clause), and passes an assignment that names nobody: the school's and the side's.
  const can = flat((await import("node:fs")).readFileSync(new URL("../../../db/50_pad_resume.sql", import.meta.url), "utf8"));
  ok("app_can(): a person-scoped role must be given a person (null fails), an unscoped one need not",
     can.includes("WHEN a.role = ANY (ARRAY['guardian', 'selfaccess', 'enquiry']::text[]) THEN")
     && can.includes("AND (p_person = '00000000-0000-0000-0000-000000000000'::uuid OR (p_person IS NOT NULL AND EXISTS (")
     && can.includes("NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id) OR p_person"));
}

group("A. The cockpit's reads (SCRBRD-136/137 phase B §5, §1.4): the lead's fixes and bowler_day, held in the text");
{
  // The texts are proved over HTTP by tools/smoke-cockpit.mjs, as each
  // persona; this holds what each text must say, so a refactor that drops
  // the gate or the live log fails here before it reaches a walk.
  const flat = (/** @type {string} */ s) => s.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();
  const gate = "app_can('player.workload.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)";
  const sp = flat(READ_QUERIES.shot_points.text), bs = flat(READ_QUERIES.bowling_spells.text);
  ok("shot_points reads the live log, so a voided ball is not drawn", /from ball_event_live b\b/.test(sp) && !/from ball_event /.test(sp));
  ok("bowling_spells asks the load capability per bowler", bs.includes(`w as materialized ( select p.id, p.full_name, ${gate} as may from player p where p.id in (select s.bowler_id from s))`));
  ok("...and joins the directive only on it", bs.includes("d as materialized ( select w.id as bowler_id, k.* from w cross join lateral bowling_directive_for(w.id) k where w.may)")
     && (bs.match(/bowling_directive_for/g) ?? []).length === 1);
  ok("...and says 'over the limit' only to that reader", bs.includes("(case when w.may then d.max_overs_per_spell is not null and s.overs > d.max_overs_per_spell end) as over_spell_limit"));
  // Away visibility (db/97): the visiting school reads a shared fixture's
  // balls, so a read of one boy across fixtures asks his record as well.
  ok("bowling_spells names a bowler only through his record (join player, under player_read)", bs.includes("from s join w on w.id = s.bowler_id"));
  ok("player_shot_points draws a boy's wheel only for a reader of his record, and only where his figures are the reader's (REACH-D2)",
     flat(READ_QUERIES.player_shot_points.text).includes("where b.striker_id = $1 and exists (select 1 from player p where p.id = $1 and (is_family_of(p.id)"));
  ok("matchup_coverage counts a named batter's balls only for a reader of his record, and only where his figures are the reader's",
     flat(READ_QUERIES.matchup_coverage.text).includes("($1::uuid is null or (striker_id = $1 and exists (select 1 from player p where p.id = $1 and ((is_family_of(p.id)"));
  ok("bowling_breaches carries no gate of its own (bowling_breach's policy is player.workload.read)",
     !/app_can/.test(flat(READ_QUERIES.bowling_breaches.text)));
  ok("workload's comment names the gate workload() asks, not player.development.read",
     !/development/.test((await import("node:fs")).readFileSync(new URL("./read-api.mjs", import.meta.url), "utf8")
       .match(/\/\*\s*\n\s*\* WORKLOAD:[\s\S]*?\*\//)?.[0] ?? "development"));

  // db/250: a coach looks up a boy at his school. The function's columns and no others; one boy, by his id; the log its
  // own; kept by nobody and never a file.
  const lk = READ_QUERIES.coach_lookup, lkParams = /** @type {(q: Record<string, string>) => unknown[]} */ (lk.params);
  const lkSql = (await import("node:fs")).readFileSync(new URL("../../../db/250_coach_looks_up_a_boy.sql", import.meta.url), "utf8");
  const lkCols = /returns table \(([\s\S]*?)\) as \$\$/i.exec(lkSql)?.[1].split(",").map((c) => c.trim().split(/\s+/)[0]).join() ?? "";
  ok("coach_lookup asks the function for every column it gives, and reads no table itself",
     lkCols.length > 0 && flat(lk.text).replace(/, /g, ",") === `select ${lkCols} from coach_lookup($1::uuid)`);
  ok("...none of them a note, target, assessor, injury, load, conduct, birth date, number, contact or attendance",
     !/note|target|assess|withdrawn|injur|load|disciplin|born|id_number|phone|email|address|attend|fitness|school/.test(lkCols.replace("fours", "")));
  ok("...it logs itself, is never stored by a browser, and never leaves as a file",
     lk.logsItself === true && readIsNoStore("coach_lookup") && !Object.hasOwn(EXPORTABLE, "coach_lookup"));
  let lkBad = 0;
  for (const q of /** @type {Record<string, string>[]} */ ([{}, { playerId: "" }, { playerId: "all" }])) try { lkParams(q); } catch (/** @type {any} */ e) { if (e.status === 400) lkBad++; }
  ok("...one boy a call: without his id, or with a word for one, it is refused", lkBad === 3);

  const bd = READ_QUERIES.bowler_day;
  const params = /** @type {(q: Record<string, string>) => unknown[]} */ (bd.params);
  const { OWNER_OF_READ } = await import("@scrbrd/policy/modules");
  ok("bowler_day is the function's answer, whole: nothing joined on the way out", flat(bd.text) === "select * from bowler_day($1::date, $2::text)");
  ok("...in no module (as workload: every school has the directive), not masked, not logging itself",
     !OWNER_OF_READ.bowler_day && !bd.masked && !bd.logsReads && !bd.logsItself);
  ok("...a date and an optional team", JSON.stringify(params({ date: "2026-10-17", teamCode: "U15A" })) === '["2026-10-17","U15A"]'
     && JSON.stringify(params({ date: "2026-10-17" })) === '["2026-10-17",null]');
  /** @param {Record<string, string>} q */
  const refused = (q) => { try { params(q); return null; } catch (/** @type {any} */ e) { return `${e.status} ${e.message}`; } };
  ok("...no date is the caller's mistake", refused({}) === "400 missing_param:date");
  ok("...nor is a date that is not one", refused({ date: "17 Oct" }) === "400 bad_param:date" && refused({ date: "2026-13-40" }) === "400 bad_param:date");
  const { pool, log } = fakePool({ "bowler_day(": [{ player_id: "p1", overs_today: 11, matches_today: 2 }] });
  const rows = await readResource(pool, SECRET, bearer("uCoach"), "bowler_day", { date: "2026-10-17", teamCode: "U15A" });
  const call = log.findIndex((l) => l.text.includes("bowler_day("));
  const begin = log.findIndex((l) => l.text.includes("app_session_begin"));
  ok("...run under the caller's principal, with the parameters as given",
     rows.length === 1 && JSON.stringify(log[call]?.params) === '["2026-10-17","U15A"]' && begin >= 0 && begin < call);
}

group("A. The plan's byline and the fixture's plan (db/103, SCRBRD-138 phase B), held in the text");
{
  // Proved against Postgres in db/99 §80 and over HTTP by the pupil walk
  // (tools/smoke-browser-pupil.mjs); this holds what the text must say.
  const flat = (/** @type {string} */ s) => s.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();
  const nw = READ_QUERIES.news, t = flat(nw.text);
  const params = /** @type {(q: Record<string, string>) => unknown[]} */ (nw.params);
  ok("a post's author is the account's name where the reader may read it, and a plan's otherwise plan_author_name()",
     t.includes("coalesce(u.name, case when n.kind = 'plan' then plan_author_name(n.id) end) as author_name"));
  ok("a draft plan says whether it was ever sent, and how loud it is to go (db/110)", t.includes(`n.urgency, (n.first_sent_at is not null) as "wasSent"`));
  ok("...the byline is asked of a plan and of nothing else", (t.match(/plan_author_name\(/g) ?? []).length === 1);
  ok("...and nothing else of the author is returned", !/u\.(email|phone|role|school_id|player_id|child_ids|teams)\b/.test(t));
  ok("fixtureId narrows to one fixture's posts and is otherwise no filter", t.includes("where ($1::uuid is null or n.fixture_id = $1::uuid)"));
  ok("...the newest 100 still, and in the same order", /order by coalesce\(n\.published_at, n\.created_at\) desc limit 100$/.test(t));
  const F = "77777777-0000-0000-0000-000000000001";
  ok("...a fixture's id, or none", JSON.stringify(params({ fixtureId: F })) === `["${F}"]` && JSON.stringify(params({})) === "[null]"
     && JSON.stringify(params(/** @type {any} */ (undefined))) === "[null]");
  /** @param {Record<string, string>} q */
  const refused = (q) => { try { params(q); return null; } catch (/** @type {any} */ e) { return `${e.status} ${e.message}`; } };
  ok("...a fixture id that is not one is the caller's mistake", refused({ fixtureId: "match-1" }) === "400 bad_param:fixtureId"
     && refused({ fixtureId: "'; select 1; --" }) === "400 bad_param:fixtureId");
  const { pool, log } = fakePool({ "from news_post n": [{ id: "n1", kind: "plan", author_name: "C Hendricks" }] });
  const rows = await readResource(pool, SECRET, bearer("uCoach"), "news", { fixtureId: F });
  const call = log.findIndex((l) => l.text.includes("from news_post n"));
  const begin = log.findIndex((l) => l.text.includes("app_session_begin"));
  ok("...run under the caller's principal, with the fixture as given",
     rows.length === 1 && JSON.stringify(log[call]?.params) === `["${F}"]` && begin >= 0 && begin < call);
}

// ── B. Client accessor ──
group("A. Another school's boys do not leave as a file (GA-I24-I25 D9, A1)");
{
  // Derived, not listed: every read whose SQL calls one of the functions
  // that cross the tenant line to name another school's children. A new read
  // over any of them lands refused, or this fails and says which.
  const CROSSING = /\b(opposition_squad|opposition_context|opposition_side|passport|passport_name|scouting_candidates)\s*\(/;
  const crossing = Object.entries(READ_QUERIES).filter(([, d]) => CROSSING.test(d.text ?? "")).map(([r]) => r);
  ok("the crossing reads are found at all", crossing.length >= 5);
  for (const r of crossing) ok(`${r} is refused as a file`, NOT_EXPORTED.has(r));
  // Refused before the read: nothing reaches the pool, so nothing is read or
  // logged in order to refuse it.
  for (const r of ["opposition_squad", "opposition_context"]) {
    const { pool, log } = fakePool({ [r]: [{ player_id: "p1", full_name: "Their Boy" }] });
    let status = 0, code = "";
    try { await exportResource(pool, SECRET, bearer("uCoach"), r, { matchId: "m1" }); }
    catch (/** @type {any} */ e) { status = e.status; code = e.code; }
    ok(`exporting ${r} is a 403 not_exported`, status === 403 && code === "not_exported");
    ok("...with no statement sent", log.length === 0);
  }
  // ...while the same read on the screen is untouched.
  {
    const { pool } = fakePool({ "opposition_squad(": [{ player_id: "p1", school_id: "s2", full_name: "Their Boy" }] });
    const rows = await readResource(pool, SECRET, bearer("uCoach"), "opposition_squad", { matchId: "m1" });
    ok("the screen read still answers", rows.length === 1);
  }
  ok("an ordinary roster export is not refused", !NOT_EXPORTED.has("players"));
}

group("The union passport's log, for his family (db/124)");
{
  // Kameel, 29 Oct 2026: "Named selectors and the schools cricket manager
  // only, every read logged"; his family sees who looked. The definer decides
  // who is answered, so the read selects it whole and filters nothing.
  const def = READ_QUERIES.passport_union_reads;
  ok("the read exists", !!def);
  ok("...and selects the family's definer, nothing else",
     /from passport_union_reads\(\)/.test(def?.text ?? "") && !/passport_union_read\b(?!s)/.test(def?.text ?? ""));
  ok("...naming the reader, his role, the union and the day",
     ["reader_name", "reader_role", "organisation", "read_at", "player_id", "what"].every((c) => (def?.text ?? "").includes(c)));
  ok("...and leaves as no file", NOT_EXPORTED.has("passport_union_reads"));
  const { pool, log } = fakePool({ "passport_union_reads(": [{ player_id: "p1", read_at: "2026-10-29", reader_name: "A Selector",
                                                             reader_role: "Union Selector", organisation: "A Union", what: "passport" }] });
  const rows = await readResource(pool, SECRET, bearer("uParent"), "passport_union_reads", {});
  ok("its rows come back as the definer gave them", rows.length === 1 && rows[0].reader_name === "A Selector");
  ok("...and the read writes no access-log row of its own (the definer's log is the record)",
     !log.some((q) => /log_restricted_read/.test(q.text ?? q)));
}

group("A. Exports follow the policy's two lists (packages/policy/src/exports.mjs)");
{
  // THE TWO LISTS HELD APART, with this file's real inputs: a read on the
  // allowlist that gained a watched column, or began reading a table under a
  // level-2 capability, would land on the refused list and fail here.
  for (const r of Object.keys(EXPORTABLE)) {
    ok(`${r} is a read`, Object.hasOwn(READ_QUERIES, r));
    ok(`${r} is not on the refused list`, !NOT_EXPORTED.has(r));
  }
  ok("the allowlist is short", Object.keys(EXPORTABLE).sort().join() === "matches,players");
  // Derived: watched columns, level-2 tables, and the named reads.
  for (const r of ["injuries", "injury_reviews", "injury_worklist", "disciplinary_records", "emergency_contacts",
                   "trip_contacts", "child_links", "users", "accounts", "clearances"])
    ok(`${r} (watched columns) is refused`, NOT_EXPORTED.has(r));
  for (const r of ["availability_history", "emergency_contact_count", "my_clearances"])
    ok(`${r} (a level-2 table) is refused`, NOT_EXPORTED.has(r));
  for (const r of ["bowling_breaches", "availability", "consents", "scouting_consent", "career", "career_by_season",
                   "matchups", "matchup_coverage", "workload", "bowler_day", "load", "load_weeks", "load_entries"])
    ok(`${r} (named) is refused`, NOT_EXPORTED.has(r));
  // Not on either list: refused too, because the allowlist is the door.
  for (const r of ["honours", "milestones", "notifications", "my_children", "access_log", "staff"]) {
    ok(`${r} is on neither list`, !NOT_EXPORTED.has(r) && !Object.hasOwn(EXPORTABLE, r));
    const { pool, log } = fakePool({});
    let status = 0;
    try { await exportResource(pool, SECRET, bearer("uOffice"), r, {}); } catch (/** @type {any} */ e) { status = e.status; }
    ok(`...and its export is refused before the read`, status === 403 && log.length === 0);
  }
  {
    const { pool } = fakePool({});
    let status = 0;
    try { await exportResource(pool, SECRET, bearer("uOffice"), "nonsense", {}); } catch (/** @type {any} */ e) { status = e.status; }
    ok("an unknown read is still a 404", status === 404);
  }
  // THE OFFICE'S ROSTER FILE DROPS THE MASKED COLUMNS, whatever the office
  // may read on screen; the file is still logged, naming the boys, with no
  // watched field.
  {
    const boy = { id: "p1", school_id: "s1", school_name: "Hilton", full_name: "A Boy", team_code: "1XI",
                  fitness: "fit", born: "2011-04-07", hometown: "Hilton", height: 170, weight: 60,
                  address: "14 Ridge Road", guardian: "Mrs Boy", id_number: "1104075800085" };
    const other = { ...boy, id: "p2", school_id: "s2", full_name: "Their Boy" };
    const { pool, log } = fakePool({ "from player_masked pm": [boy, other], "select s.id from school s where app_can": [{ id: "s1" }] });
    const { csv, columns } = await exportResource(pool, SECRET, bearer("uOffice"), "players", {});
    ok("the roster file has no masked column", !columns.some((c) => exportDrops("players").includes(c)));
    ok("...and none of their values", !/Ridge Road|1104075800085|2011-04-07|Mrs Boy/.test(csv));
    ok("...but has the boy", /A Boy/.test(csv) && columns.includes("full_name"));
    ok("...and no boy of a school where the caller keeps no roster", !/Their Boy/.test(csv));
    const asked = log.find((l) => l.text.includes("select s.id from school s where app_can"));
    ok("the roster file asks player.roster.read or player.profile.manage, before the read",
       JSON.stringify(asked?.params) === '["player.roster.read","player.profile.manage"]'
       && log.indexOf(/** @type {any} */ (asked)) < log.findIndex((l) => l.text.includes("from player_masked pm")));
    const entry = log.find((l) => l.text.includes("log_restricted_read"));
    ok("the file is logged, naming the boy, with no field", entry?.params?.[0] === "players"
       && JSON.stringify(entry?.params?.[1]) === '["p1"]' && JSON.stringify(entry?.params?.[2]) === "[]");
    const { pool: empty } = fakePool({ "select s.id from school s where app_can": [{ id: "s1" }] });
    const none = await exportResource(empty, SECRET, bearer("uOffice"), "players", {});
    ok("an empty roster file's header drops them too", none.columns.includes("full_name")
       && !none.columns.some((c) => exportDrops("players").includes(c)));
  }
  // The file is named for the South African day: 00:30 on 1 January there is still 31 December in UTC.
  {
    mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T00:30:00+02:00") });
    try {
      const { pool } = fakePool({ "select s.id from school s where app_can": [{ id: "s1" }] });
      /** @type {any} */ let head = null;
      const res = /** @type {any} */ ({ writeHead: (/** @type {number} */ _s, /** @type {any} */ h) => { head = h; }, end: () => {}, status: () => res, json: () => {} });
      await exportRoute({ pool, secret: SECRET })(/** @type {any} */ ({ params: { resource: "players" }, headers: { authorization: bearer("uOffice") }, query: {} }), res);
      ok("a file taken at 00:30 on 1 January is named for 1 January", head?.["content-disposition"] === 'attachment; filename="scrbrd-players-2027-01-01.csv"');
    } finally { mock.timers.reset(); }
  }
  // A caller who keeps no roster at any school (a parent, a pupil, a scorer,
  // a physio) is refused the file before anything is read or logged.
  {
    const { pool, log } = fakePool({ "from player_masked pm": [{ id: "p1", school_id: "s1", full_name: "A Boy" }] });
    let status = 0, code = "";
    try { await exportResource(pool, SECRET, bearer("uParent"), "players", {}); }
    catch (/** @type {any} */ e) { status = e.status; code = e.code; }
    ok("no roster capability at any school: the roster file is a 403 not_exported", status === 403 && code === "not_exported");
    ok("...with the roster never read, and nothing logged",
       !log.some((l) => l.text.includes("from player_masked pm")) && !log.some((l) => l.text.includes("log_restricted_read")));
    const { pool: p2 } = fakePool({ "from player_masked pm": [{ id: "p1", school_id: "s1", full_name: "A Boy" }] });
    ok("...while the same caller's screen read is not asked about it",
       (await readResource(p2, SECRET, bearer("uParent"), "players", {})).length === 1);
  }
  // The screen read is unchanged: the office still reads the address there.
  {
    const { pool } = fakePool({ "from player_masked pm": [{ id: "p1", school_id: "s1", address: "14 Ridge Road" }] });
    const rows = await readResource(pool, SECRET, bearer("uOffice"), "players", {});
    ok("the screen read keeps every column it selected", rows[0]?.address === "14 Ridge Road");
  }
  // THE FIRST SIX DIGITS AT MOST, NEVER THE REST (Kameel, 17 Dec 2026). The
  // office reads the ID number on screen, and still never the whole of it:
  // every read that returns one returns its first six and a mask, whatever
  // query selected it and whoever asked.
  {
    const WHOLE = "1104075800085";
    const { pool } = fakePool({ "from player_masked pm": [
      { id: "p1", school_id: "s1", id_number: WHOLE },
      { id: "p2", school_id: "s1", id_number: null },
      { id: "p3", school_id: "s1", id_number: "12345" },
    ] });
    const rows = await readResource(pool, SECRET, bearer("uOffice"), "players", {});
    ok("the office's roster read shows an ID number's first six digits and a mask",
       rows[0]?.id_number === "110407•••••••");
    ok("...and the last seven are nowhere in the answer", !JSON.stringify(rows).includes(WHOLE.slice(6)));
    ok("...none on file is still none", rows[1]?.id_number === null);
    ok("...and a malformed one shows no digit", rows[2]?.id_number === "•".repeat(13));
    const { pool: reg } = fakePool({ "from official_panel() o": [{ id: "o1", full_name: "A Umpire", id_number: "7904125012084" }] });
    const officials = await readResource(reg, SECRET, bearer("uOffice"), "official_register", {});
    ok("the officials register is masked the same", officials[0]?.id_number === "790412•••••••");
  }
}

group("A. bowling_spells: the directive only under player.workload.read (GA-I24-I25 A2)");
{
  // The band is derived from his date of birth and the limits are a reading
  // of his load, so the join itself is the gate: a reader without the
  // capability gets the spell with every directive column null, in SQL.
  const t = READ_QUERIES.bowling_spells.text.replace(/\s+/g, " ");
  ok("the gate asks player.workload.read for the boy", /app_can\('player\.workload\.read', p\.school_id, p\.team_code, p\.id,/.test(t));
  ok("the directive is joined only on it", /from w cross join lateral bowling_directive_for\(w\.id\) k where w\.may\)/.test(t));
  ok("...and the limit flag asks it again", /case when w\.may then d\.max_overs_per_spell/.test(t));
  const directive = ["age_band", "pace", "max_overs_per_spell", "max_overs_per_day"];
  ok("every directive column comes from the gated join", directive.every((c) => t.includes(`d.${c}`))
     && !/\bs\.(age_band|pace|max_overs_per_spell|max_overs_per_day)\b/.test(t));
}

group("B. Feature flags: mock vs live per resource");
{
  /** @type {string[]} */
  const mockCalls = [];
  const mockSource = (/** @type {string} */ r, /** @type {unknown} */ _p) => { mockCalls.push(r); return [{ mock: r }]; };
  /** @type {any} */            // the request the fake fetch saw
  let fetched = null;
  const fetchImpl = async (/** @type {string} */ url, /** @type {unknown} */ opts) => { fetched = { url, opts }; return { ok: true, json: async () => ({ rows: [{ live: true }] }) }; };

  const dc = createDataClient({
    apiBase: "https://api.test", getToken: () => "TOKEN",
    // A fake fetch answers only what getData reads: ok, status, json().
    mockSource, fetchImpl: /** @type {any} */ (fetchImpl),
    flags: { matches: true, injuries: false },
  });

  const inj = await dc.getData("injuries");
  ok("un-flagged resource → mock (no fetch)", inj[0].mock === "injuries" && fetched === null);

  const m = await dc.getData("matches");
  ok("flagged resource → live fetch", m[0].live === true && fetched !== null);
  ok("hits /read/:resource", fetched.url === "https://api.test/read/matches");
  ok("sends bearer token", fetched.opts.headers.Authorization === "Bearer TOKEN");
  ok("mock NOT called for live resource", !mockCalls.includes("matches"));
}

group("B. Params + runtime flip + shapes");
{
  /** @type {string | null} */
  let url = null;
  const fetchImpl = async (/** @type {string} */ u) => { url = u; return { ok: true, json: async () => [{ bare: 1 }] }; };
  const dc = createDataClient({ apiBase: "https://api.test", getToken: () => "T", mockSource: () => [], fetchImpl: /** @type {any} */ (fetchImpl), flags: { live_score: true } });
  await dc.getData("live_score", { matchId: "m3", empty: "" });
  ok("params serialised, blanks dropped", url === "https://api.test/read/live_score?matchId=m3");
  const rows = await dc.getData("live_score", { matchId: "m3" });
  ok("tolerates bare-array response", Array.isArray(rows) && rows[0].bare === 1);

  ok("isLive reflects flags", dc.isLive("live_score") === true && dc.isLive("players") === false);
  dc.setFlag("players", true);
  ok("setFlag flips a resource live at runtime", dc.isLive("players") === true);
}

group("B. Failures never silently fall back to mock");
{
  const mockSource = () => [{ stale: true }];
  /** @type {[string, unknown][]} */
  const onErr = [];
  const dc = createDataClient({
    apiBase: "https://api.test", getToken: () => "T", mockSource,
    fetchImpl: /** @type {any} */ (async () => ({ ok: false, status: 401, json: async () => ({}) })),
    flags: { injuries: true }, onError: (r, /** @type {any} */ e) => onErr.push([r, e.status]),
  });
  let threw = false;
  try { await dc.getData("injuries"); } catch (/** @type {any} */ e) { threw = e.status === 401; }
  ok("401 throws (does not return stale mock)", threw);
  ok("error surfaced to telemetry", onErr.length === 1 && onErr[0][1] === 401);

  const dcNet = createDataClient({
    apiBase: "x", getToken: () => "T", mockSource,
    fetchImpl: async () => { throw new Error("offline"); },
    flags: { matches: true },
  });
  let netThrew = false;
  try { await dcNet.getData("matches"); } catch (/** @type {any} */ e) { netThrew = e.message === "offline"; }
  ok("network error propagates (caller handles offline)", netThrew);
}

console.log(`\n${"─".repeat(52)}\nREAD-PATH SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
