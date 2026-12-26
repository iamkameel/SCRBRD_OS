#!/usr/bin/env node
/**
 * The strips of the square at the API (docs/design/GROUND_STAFF.md slice 3; db/234): added by him, chosen for a match,
 * the over that was scored counted on it, put right with both kept, retired and brought back; read by the director and
 * the coach, and refused to a scorer, a parent, a pupil and the visiting school. The screens are
 * tools/smoke-browser-ground-strips.mjs.
 *
 *   node tools/run-smoke-api.mjs ground-strips
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { scoreAnOver } from "./walk-over.mjs";

const PORT = port(8896);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
async function api(path, token, body) {
  const r = await fetch(BASE + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const signIn = async (email) => (await api("/api/auth/dev-login", null, { email, deviceId: "ground-strips" })).body?.token;

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await (await fetch(`${BASE}/api/health`)).json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const [{ id: ground }] = await q(`insert into ground (school_id, name) values ($1, 'Strip API Oval') returning id`, [HIL]);
  const fixture = async (when) => (await q(`insert into match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, sport, format, overs, status)
    values ($1, '1XI', $2, '1XI', 'x', $3, now() + $4::interval, 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, WES, ground, when]))[0].id;
  const match = await fixture("0 hours"), later = await fixture("5 days");
  const person = async (school, email, name, role) => {
    const [{ id }] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`, [school, email, name, role]);
    await q(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, $2, $3, $4)`, [id, role, school, role === "teammanager" ? "1XI" : null]);
  };
  await person(HIL, "strip.ground@example.invalid", "Strip API Groundsman", "facilities");
  await person(HIL, "strip.manager@example.invalid", "Strip API Manager", "teammanager");
  await person(HIL, "strip.umpire@example.invalid", "Strip API Umpire", "official");
  await person(WES, "strip.visitor@example.invalid", "Strip API Visiting Director", "directorofsport");
  await person(WES, "strip.visitman@example.invalid", "Strip API Visiting Groundsman", "facilities");
  const him = await signIn("strip.ground@example.invalid"), director = await signIn("sarah@example.invalid"), scorer = await signIn("scorer@example.invalid");
  const reading = { "the home coach": await signIn("coach@example.invalid"), "the manager": await signIn("strip.manager@example.invalid") };
  const outside = { "the scorer": scorer, "an umpire": await signIn("strip.umpire@example.invalid"), "a parent": await signIn("parent@example.invalid"), "a pupil": await signIn("pillay@example.invalid"),
    "the visiting coach": await signIn("coach.wes@example.invalid"), "the visiting director": await signIn("strip.visitor@example.invalid"), "the visiting groundsman": await signIn("strip.visitman@example.invalid") };
  ok("everybody signs in", [him, director, ...Object.values(reading), ...Object.values(outside)].every(Boolean));
  const put = (token, stripId, body) => api(`/api/grounds/${ground}/strips`, token, { stripId, heldMs: 0, ...body });
  const choose = (token, stripId, m = match, body = {}) => api(`/api/matches/${m}/strip`, token, { key: randomUUID(), stripId, heldMs: 0, ...body });
  const read = async (token) => (await api(`/api/ground-strips?groundId=${ground}`, token)).body;
  const one = async (token, id) => (await read(token))?.strips?.find((s) => s.id === id);
  const s1 = randomUUID(), s2 = randomUUID(), lane = randomUUID();

  group("He adds the strips, and chooses one for the match");
  ok("a strip, sent twice, is one", (await put(him, s1, { kind: "strip", number: 1 })).status === 200 && (await put(him, s1, { kind: "strip", number: 1 })).status === 200 && (await read(him)).strips.length === 1);
  ok("two strips can't have one number", (await put(him, s2, { kind: "strip", number: 1 })).body?.error === "number_taken");
  ok("strip 2, and a net lane", (await put(him, s2, { kind: "strip", number: 2 })).status === 200 && (await put(him, lane, { kind: "lane", number: 1, surface: "artificial" })).status === 200);
  ok("chosen", (await choose(him, s1)).body?.stands === true);
  ok("a lane is not a strip for a match", (await choose(him, lane)).status === 404);

  group("An over is scored, and it is on the strip");
  const over = await scoreAnOver(api, scorer, match, "ground-strips");
  ok("the scorer's over goes in: a wide, one undone, and six", over.accepted === over.sent, over.said);
  const [{ today }] = await q(`select sa_today()::text as today`);
  const after = await one(him, s1);
  ok("one over on strip 1, today", after?.lastBalls === 6 && after.yearBalls === 6 && after.yearMatches === 1 && after.lastOn === today, JSON.stringify(after));
  ok("...the same as the score says", (await q(`select sum(legal_balls)::int as n from match_live_score where match_id = $1`, [match]))[0].n === 6);
  ok("no bowler, no boy and no name with it", !/bowl|bat|player|striker/i.test(Object.keys(after).join()) && !/aaaaaaaa-|S Walker/.test(JSON.stringify(await read(director))));

  group("The wrong strip, put right: both kept, the over moved");
  ok("put right", (await choose(him, s2)).body?.stands === true);
  ok("the over is on strip 2 and off strip 1", (await one(director, s2)).lastBalls === 6 && (await one(director, s1)).lastBalls === null);
  const said = (await read(director)).choices.filter((c) => c.matchId === match);
  ok("the director reads both, by whom, and which stands", said.length === 2 && said[0].stripId === s2 && said[0].current && !said[1].current && said.every((c) => c.saidBy === "Strip API Groundsman"), JSON.stringify(said));

  group("A resting strip closes nothing and refuses nothing");
  const until = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  ok("rested until the day he says", (await put(him, s2, { state: "resting", restUntil: until })).status === 200 && (await one(director, s2)).restUntil === until);
  ok("...and still chosen for a match inside it", (await choose(him, s2, later)).status === 200);
  ok("...with no closure made", (await q(`select count(*)::int as n from ground_closure where ground_id = $1`, [ground]))[0].n === 0);
  ok("a date that is no date is refused", (await put(him, s2, { state: "resting", restUntil: "soon" })).status === 400);

  group("Retired, and never deleted");
  ok("not while a match to come is on it", (await put(him, s2, { state: "retired" })).body?.error === "strip_chosen");
  ok("...nor while today's is", (await choose(him, s1, later)).status === 200 && (await put(him, s2, { state: "retired" })).body?.error === "strip_chosen");
  await q(`update match set starts_at = starts_at - interval '1 day' where id = $1`, [match]);
  ok("with none to come on it, it is retired", (await put(him, s2, { state: "retired" })).status === 200);
  ok("...with what was played on it", (await one(director, s2)).state === "retired" && (await one(director, s2)).lastBalls === 6);
  ok("...and is not chosen", (await choose(him, s2, later)).body?.error === "strip_retired");
  ok("brought back", (await put(him, s2, { state: "in_use" })).status === 200);

  group("Who reads it, and who does not");
  for (const [who, token] of Object.entries(reading)) {
    const r = await read(token);
    ok(`${who} reads the strips and their overs`, r?.strips?.find((s) => s.id === s2)?.lastBalls === 6, JSON.stringify(r).slice(0, 200));
    ok("...with nobody's name, and not who chose", r.choices.length === 0 && !/Strip API/.test(JSON.stringify(r)));
    ok("...and writes nothing", (await put(token, s1, { state: "retired" })).status === 403 && (await choose(token, s1)).status === 403);
  }
  for (const [who, token] of Object.entries(outside)) {
    const r = await api(`/api/ground-strips?groundId=${ground}`, token);
    ok(`${who} is refused the strips`, r.status === 403 && !r.body?.strips, JSON.stringify(r));
    const all = await api("/api/ground-strips", token);
    ok("...and finds none of them among any others", !JSON.stringify(all.body).includes(s1) && !JSON.stringify(all.body).includes(match));
    ok("...and writes nothing", (await put(token, s1, { state: "retired" })).status === 403 && (await choose(token, s1)).status === 403);
  }
  ok("signed out, refused", (await api(`/api/ground-strips?groundId=${ground}`, null)).status === 401 && (await choose(null, s1)).status === 401);
} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (serverErr.length) console.log(serverErr.join("").slice(-1500));
} finally {
  await pool.end().catch(() => {});
  server.kill();
  console.log("\n" + "─".repeat(52));
  console.log(`GROUND STRIPS: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
