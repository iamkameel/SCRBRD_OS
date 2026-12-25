#!/usr/bin/env node
/**
 * The umpire's over and a side that isn't eleven (Law 17.5, Law 13.4; db/218),
 * through the API and against Postgres: the fold and SQL say the same.
 *
 *   A. One match somebody thought of (umpiresMatch()): five balls called over,
 *      a wicket off a seventh, five dots a maiden, a wide in a reopened over,
 *      an absent boy, nobody left to bat; ten boys chase and win off a wide.
 *      Every event taken on the real write path.
 *   B. That match, the fold against SQL: innings_result_state(), the live score,
 *      innings_score_as_folded(), each bowler's overs (bowler_over, his career,
 *      his season, player_bowling_since()), the result in words, and the public
 *      log folded as the public page folds it.
 *   C. Six matches nobody thought of (randomMatch()): the same questions.
 *   D. At the door: a seventh ball without the umpire's word is refused, and an
 *      approved correction may not take his word back once other balls followed.
 *   E. The match on the seed, scored before any of this, has none of it in its log.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-umpires-over.mjs
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import * as S from "@scrbrd/scoring";
import { umpiresMatch, randomMatch, Pad } from "../packages/scoring/test/umpire-pad.mjs";

const PORT = port(8911);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
const STARTS = "2026-12-12T09:00:00+02:00", T0 = Date.parse("2026-12-12T07:00:00Z");
const DEVICE = "umpires-pad";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 700)}` : ""); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "smoke-umpires-over-walk" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email, deviceId) => (await api("/api/auth/dev-login", { method: "POST", body: { email, deviceId } })).body?.token;

const sideOf = (letter, school, k) => Array.from({ length: k }, (_, i) => ({
  id: randomUUID(), name: `Walk ${letter.toUpperCase()}${i + 1}`, school }));
const HOME = sideOf("c", HIL, 11), AWAY = sideOf("d", WES, 10);
const squad = (xs) => xs.map(({ id, name }) => ({ id, name }));

const fixture = async (opponent) => (await q(
  `insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
   values ($1, '1XI', $2, $3, 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, opponent, STARTS]))[0].id;

let scorer = null;
/** Claim the match, and send a log as the pad does, in order. */
async function send(match, log) {
  const c = await api(`/api/matches/${match}/session/claim`, { method: "POST", token: scorer, body: { device: DEVICE } });
  let seq = 0;
  const post = (evs) => api(`/api/matches/${match}/events`, { method: "POST", token: scorer, body: { events: evs.map((ev) => ({
    epoch: c.body?.epoch, deviceId: DEVICE, idempotencyKey: ev.id, clientSeq: ++seq, clientTs: ev.clientTs, innings: ev.innings, payload: ev })) } });
  let taken = 0; const refused = [];
  for (let i = 0; i < log.length; i += 60) {
    const r = await post(log.slice(i, i + 60));
    taken += r.body?.accepted?.length ?? 0; refused.push(...(r.body?.refused ?? []));
    if (r.status >= 300) refused.push({ status: r.status, body: r.body });
  }
  return { taken, refused, post };
}

const COLUMNS = "seq, idempotency_key, kind, innings, client_ts, ball_type, value, striker_id, non_striker_id, bowler_id, dismissed_id, shot, contact, trajectory, seg, zone, dismissal, theta, radius, placement_source, placement_null, close_position, capture_profile, payload";
/** Every question SQL answers about this log, against the fold of the same rows. @returns {Promise<string[]>} what differs */
async function parted(match, opponent) {
  const rows = await q(`select ${COLUMNS} from ball_event where match_id = $1 order by seq`, [match]);
  const cond = (await q(`select doc->'play' as play from match_conditions where match_id = $1`, [match]))[0]?.play ?? {};
  const m = S.deriveMatch(rows.map(S.fromRow), { startsAt: STARTS, format: "T20", conditions: cond, sides: { home: "1XI", away: opponent } });
  const out = [];
  const same = (what, sql, fold) => { if (JSON.stringify(sql) !== JSON.stringify(fold)) out.push(`${what}: SQL ${JSON.stringify(sql)}, the fold ${JSON.stringify(fold)}`); };
  const bowlers = new Map();
  for (const [i, inn] of m.innings.entries()) {
    const [s] = await q(`select s.* from innings_result_state($1, $2::smallint, $3::jsonb, true) s`, [match, i, JSON.stringify(cond)]);
    same(`innings ${i} state`, [s.runs, s.wickets, s.balls, s.overs, s.target, s.complete, s.end_reason, s.sealed, s.squad_size],
      [inn.runs, inn.wickets, inn.balls, inn.overs, inn.target, inn.complete, inn.endReason, inn.sealed, inn.sideSize]);
    const [l] = await q(`select runs::int, wickets::int, legal_balls::int from match_live_score where match_id = $1 and innings = $2`, [match, i]);
    same(`innings ${i} live`, [l.runs, l.wickets, l.legal_balls], [inn.runs, inn.wickets, inn.balls]);
    const [f] = await q(`select * from innings_score_as_folded($1, $2::smallint)`, [match, i]);
    same(`innings ${i} handover`, [f.runs, f.wickets, f.legal_balls], [inn.runs, inn.wickets, inn.balls]);
    const overs = await q(`select bowler_id, over_no, legal_balls, deliveries from bowler_over where match_id = $1 and innings = $2 order by over_no, bowler_id`, [match, i]);
    const folded = inn.overLog.flatMap((o) => [...new Set(o.balls.map((b) => b.bowlerId))].sort().map((id) => {
      const his = o.balls.filter((b) => b.bowlerId === id);
      return { bowler_id: id, over_no: o.over, legal_balls: his.reduce((t, b) => t + S.placesOf(b), 0), deliveries: his.length };
    }));
    same(`innings ${i} overs`, overs, folded);
    for (const b of inn.bowlers) {
      const had = bowlers.get(b.id) ?? { balls: 0, runs: 0, wickets: 0 };
      bowlers.set(b.id, { balls: had.balls + b.balls, runs: had.runs + b.runs, wickets: had.wickets + b.wickets });
    }
  }
  const [r] = await q(`select outcome, margin_kind, margin from match_result_compute($1)`, [match]);
  same("the result", [r.outcome, r.margin_kind, r.margin], [m.result.outcome, m.result.marginKind, m.result.marginValue]);
  return Object.assign(out, { bowlers, m });
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  for (const p of [...HOME, ...AWAY]) {
    await q(`insert into player (id, school_id, team_code, full_name, born) values ($1, $2, '1XI', $3, '2009-05-01') on conflict do nothing`, [p.id, p.school, p.name]);
  }
  scorer = await login("scorer@example.invalid", DEVICE);
  ok("the scorer signs in", !!scorer);

  // ── A, B ──
  group("A. One match, every event taken");
  const M = await fixture("Umpires Walk");
  const p = umpiresMatch({ a: squad(HOME), b: squad(AWAY), names: ["1XI", "Umpires Walk"], prefix: `${M}:${DEVICE}`, t0: T0 });
  const sent = await send(M, p.log);
  ok("every event is taken", sent.taken === p.log.length && !sent.refused.length, sent.refused);
  group("B. The fold and SQL, on it");
  const d = await parted(M, "Umpires Walk");
  ok("the innings, the overs, the live score and the result agree", d.length === 0, [...d]);
  ok("the match is what was scored: nine down and all out, won by 8 wickets off a wide",
     d.m.innings[0].wickets === 9 && d.m.innings[0].endReason === "all_out" && d.m.result.marginValue === 8 && d.m.result.marginKind === "wickets", d.m.result);
  for (const [id, b] of d.bowlers) {
    const [c] = await q(`select legal_balls::int, runs_conceded::int, wickets::int from player_bowling_career where player_id = $1`, [id]);
    const [s] = await q(`select sum(legal_balls)::int legal_balls from player_bowling_by_season where player_id = $1`, [id]);
    const [n] = await q(`select legal_balls::int, runs_conceded::int, wickets::int from player_bowling_since($1, null)`, [id]);
    ok(`${[...HOME, ...AWAY].find((x) => x.id === id)?.name}: his career, his season and his recent bowling are the card's ${S.fmtOvers(b.balls)}-${b.runs}-${b.wickets}`,
       JSON.stringify([c.legal_balls, c.runs_conceded, c.wickets, s.legal_balls, n.legal_balls, n.runs_conceded, n.wickets])
         === JSON.stringify([b.balls, b.runs, b.wickets, b.balls, b.balls, b.runs, b.wickets]), { c, s, n, b });
  }
  const res = await api(`/api/matches/${M}/result`, { token: scorer });
  ok("GET /result says it too", res.body?.result?.margin === 8 && res.body.result.marginKind === "wickets", res.body);
  const kinds = await q(`select prosrc from pg_proc where oid = 'public_match_log(uuid,integer)'::regprocedure`);
  ok("the public log carries both events, and never who was absent", /'over_call', 'batting_side'/.test(kinds[0].prosrc) && !/absent'/.test(kinds[0].prosrc));

  // ── C ──
  group("C. Six more, at random");
  for (let k = 1; k <= 6; k++) {
    const name = `Umpires Random ${k}`, id = await fixture(name);
    const r = randomMatch(k, { a: squad(HOME), b: squad(AWAY), names: ["1XI", name], prefix: `${id}:${DEVICE}`, t0: T0 + k * 3600_000 });
    const s = await send(id, r.log);
    const x = await parted(id, name);
    ok(`match ${k}: ${r.log.length} events taken, and the fold and SQL agree`, s.taken === r.log.length && !s.refused.length && x.length === 0, [...s.refused, ...x]);
  }

  // ── D ──
  group("D. At the door");
  const D = await fixture("Umpires Door");
  const six = new Pad({ a: squad(HOME), b: squad(AWAY), names: ["1XI", "Umpires Door"], prefix: `${D}:${DEVICE}`, t0: T0 }).runs(0, 0, 0, 0, 0, 0);
  const s6 = await send(D, six.log);
  const seventh = { ...S.ball({ innings: 0, value: 4, striker: HOME[0].id, bowler: AWAY[0].id }), id: `${D}:${DEVICE}:x1`, clientTs: T0 + 900_000 };
  const r7 = await s6.post([seventh]);
  ok("a seventh ball, with no word from the umpire, is refused", r7.body?.refused?.[0]?.error === "next_bowler" || r7.body?.refused?.[0]?.reason === "next_bowler", r7.body);
  six.oneMore().runs(4).next(); six.runs(1);
  const more = await s6.post(six.log.slice(s6.taken));
  ok("with it, the ball is taken, and the next over goes on", more.body?.refused?.length === 0, more.body);
  const word = six.log.find((e) => e.kind === "over_call").id;
  const asked = await api(`/api/matches/${D}/amendments`, { method: "POST", token: scorer, body: { targetKey: word, reason: "The umpire says he did not allow it" } });
  const sarah = await login("sarah@example.invalid", "umpires-desk");
  const said = asked.body?.id ? await api(`/api/amendments/${asked.body.id}/decide`, { method: "POST", token: sarah, body: { approve: true } }) : asked;
  const live = await q(`select count(*)::int n from ball_event where match_id = $1 and kind = 'void'`, [D]);
  ok("his word is not taken back once other balls have followed it", live[0].n === 0 && said.body?.reason === "moves_the_overs", { asked: asked.body, said: said.body, status: said.status });

  // ── E ──
  group("E. A match from before");
  const [old] = await q(`select count(*)::int n from ball_event b where b.kind in ('over_call', 'batting_side')
                          and b.match_id not in (select id from match where opponent like 'Umpires %')`);
  const [moved] = await q(`select count(*)::int n from ball_event_live b where b.match_id not in (select id from match where opponent like 'Umpires %')
                            and over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload)
                                <> case when b.kind = 'ball' and b.ball_type not in ('Wd', 'Nb') and coalesce(b.payload->>'notInOver', '') = '' then 1 else 0 end`);
  ok("nothing in it moves the count but the balls of the over", old.n === 0 && moved.n === 0, { old, moved });
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e?.stack ?? e, serverErr.join("").slice(-800));
} finally {
  server.kill();
  await pool.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
