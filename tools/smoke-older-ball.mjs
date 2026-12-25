#!/usr/bin/env node
/**
 * An older ball put right, in its own place (db/224), through the API and
 * against Postgres. Each match is keyed with one ball wrong and written, asked
 * for as the scorer asks and approved by somebody else, and then:
 *
 *   A. random matches, one of each kind of change: the fold of the log is the
 *      card of the same match keyed right; SQL says what the fold says (the
 *      innings' state, the live score, each over, the result), and so do each
 *      batter's and bowler's careers. (The public log: redact.test.mjs.)
 *   B. What the asker is told: who faced next, by name, before anything is
 *      asked for; what cannot be, in words; and nobody else hears a thing.
 *   C. Both versions stay: the old ball's row is as it was written; the
 *      confirmed figures are kept beside the corrected ones.
 *   D. A second correction puts the first back.
 *   E. Two ends empty and one filled: the innings' state counts what is left.
 *   F. A pad's undo carries no ball and no plan, and a plan is nobody's but the approver's.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-older-ball.mjs
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import * as S from "@scrbrd/scoring";
import { parted } from "./fold-and-sql.mjs";
import { randomCorrection, card } from "../packages/scoring/test/correction-logs.mjs";
import { Pad } from "../packages/scoring/test/umpire-pad.mjs";

const PORT = port(8917);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
const STARTS = "2026-12-13T09:00:00+02:00", T0 = Date.parse("2026-12-13T07:00:00Z");
const DEVICE = "older-ball-pad";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 900)}` : ""); } };
const group = (t) => console.log("\n" + t);
const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "smoke-older-ball-walk" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email, deviceId) => (await api("/api/auth/dev-login", { method: "POST", body: { email, deviceId } })).body?.token;
const sideOf = (letter, school) => Array.from({ length: 11 }, (_, i) => ({ id: randomUUID(), name: `Older ${letter}${i + 1}`, school }));
const HOME = sideOf("E", HIL), AWAY = sideOf("F", WES), squad = (xs) => xs.map(({ id, name }) => ({ id, name }));
const fixture = async (opponent) => (await q(
  `insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
   values ($1, '1XI', $2, $3, 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, opponent, STARTS]))[0].id;
let scorer = null, sarah = null;
async function send(match, log) {
  const c = await api(`/api/matches/${match}/session/claim`, { method: "POST", token: scorer, body: { device: DEVICE } });
  let seq = 0, taken = 0; const refused = [];
  const post = (evs) => api(`/api/matches/${match}/events`, { method: "POST", token: scorer, body: { events: evs.map((ev) => ({
    epoch: c.body?.epoch, deviceId: DEVICE, idempotencyKey: ev.id, clientSeq: ++seq, clientTs: ev.clientTs, innings: ev.innings, payload: ev })) } });
  for (let i = 0; i < log.length; i += 60) {
    const r = await post(log.slice(i, i + 60));
    taken += r.body?.accepted?.length ?? 0; refused.push(...(r.body?.refused ?? []));
    if (r.status >= 300) refused.push({ status: r.status, body: r.body });
  }
  return { taken, refused, post };
}
const says = (c) => (c.right ? { ball: { type: c.right.type, value: c.right.value } } : { neverBowled: true });
/** Ask as the scorer does: once, and again with who faced next if he is asked for it. */
async function ask(match, c, target = c.target) {
  const body = { targetKey: target, reason: "The book has it wrong", ...says(c) };
  const first = await api(`/api/matches/${match}/amendments`, { method: "POST", token: scorer, body });
  if (first.body?.reason !== "who_faced_next") return { ...first, first };
  const next = first.body.choices.map((x) => x.id), had = c.seen.flatMap((m) => [...m]).find(([k]) => c.log.some((e) => e.id.endsWith(`:${k}`)) && after(k, c.key))[1].striker;
  const again = await api(`/api/matches/${match}/amendments`, { method: "POST", token: scorer, body: { ...body, facedNext: had } });
  return { ...again, first, next, had };
}
const place = (k) => { const [i, o, b] = k.split(":").map(Number); return i * 1e4 + o * 100 + b; };
const after = (k, key) => k[0] === key[0] && place(k) > place(key);
const decide = (id, token = sarah) => api(`/api/amendments/${id}/decide`, { method: "POST", token, body: { approve: true } });
/** The card, and the first place it differs. */
const diff = (a, b) => { for (const [i, x] of a.innings.entries()) for (const k of Object.keys(x)) if (JSON.stringify(x[k]) !== JSON.stringify(b.innings[i]?.[k])) return { i, k, got: x[k], want: b.innings[i]?.[k] }; return a.result === b.result ? null : { got: a.result, want: b.result }; };
const totals = new Map();
const tally = (m) => {
  for (const inn of m.innings) {
    for (const b of inn.batsmen) { const t = totals.get(b.id) ?? { r: 0, b: 0, balls: 0, runs: 0, w: 0 }; t.r += b.runs; t.b += b.balls; totals.set(b.id, t); }
    for (const b of inn.bowlers) { const t = totals.get(b.id) ?? { r: 0, b: 0, balls: 0, runs: 0, w: 0 }; t.balls += b.balls; t.runs += b.runs; t.w += b.wickets; totals.set(b.id, t); }
  }
};

try {
  for (let i = 0; i < 60; i++) { try { if ((await api("/api/health")).body?.db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); }
  for (const p of [...HOME, ...AWAY]) await q(`insert into player (id, school_id, team_code, full_name, born) values ($1, $2, '1XI', $3, '2009-05-01')`, [p.id, p.school, p.name]);
  scorer = await login("scorer@example.invalid", DEVICE); sarah = await login("sarah@example.invalid", "older-ball-desk");
  ok("the scorer and the director of sport sign in", !!scorer && !!sarah);

  group("A. Random matches, one ball wrong in each");
  const met = { asked: 0, longer: 0, shorter: 0, target: 0, early: 0, never: 0, refused: 0 };
  let kept = null, n = 0;
  const want = () => Object.entries(met).filter(([, v]) => v === 0).map(([k]) => k);
  for (let s = 1; n < 24 && s < 90; s++) {
    if (n >= 12 && !want().length) break;
    const name = `Older Ball ${s}`, id = `x${s}`;
    const probe = randomCorrection(s * 7919, { squads: [squad(HOME), squad(AWAY)], names: ["1XI", name], prefix: id, never: s % 4 === 0 });
    const plan = S.planCorrection(probe.log, {}, { target: probe.target, ...(probe.right ? { replacement: S.replacementFor(probe.was, probe.right) } : { neverBowled: true }), facedNext: null });
    // After the first dozen, only a match that meets a rule not met yet.
    const tags = [plan.why === "who_faced_next" ? "asked" : null, !probe.right ? "never" : null, !plan.ok && plan.why !== "who_faced_next" ? "refused" : null,
      plan.wonEarlier ? "early" : null, ...(plan.voids ?? []).flatMap((v) => Object.values(v.plan.patch)).map((p) => (p.overCall === "over" ? "shorter" : p.notInOver ? "longer" : p.target ? "target" : null))];
    if (n >= 12 && !tags.some((t) => t && met[t] === 0)) continue;
    n++;
    const M = await fixture(name);
    const c = randomCorrection(s * 7919, { squads: [squad(HOME), squad(AWAY)], names: ["1XI", name], prefix: `${M}:${DEVICE}`, never: s % 4 === 0, t0: T0 });
    const sent = await send(M, c.log);
    ok(`match ${s}: every event is taken`, sent.taken === c.log.length && !sent.refused.length, sent.refused);
    const bell = (await q(`select count(*)::int n from notification where subject_id = $1`, [M]))[0].n;
    const a = await ask(M, c);
    if (a.body?.ok === false) {
      met.refused++;
      ok(`match ${s}: refused in words, and nothing is asked for`, a.status === 200 && a.body.text?.length > 30 && (await q(`select count(*)::int n from scoring_amendment where match_id = $1`, [M]))[0].n === 0, a.body);
      tally((await parted(q, M, name, STARTS)).m);
      continue;
    }
    ok(`match ${s}: asked for`, !!a.body?.id, a.body);
    ok(`match ${s}: nobody hears a new result while it waits`, (await q(`select count(*)::int n from notification where subject_id = $1 and title ilike '%won%'`, [M]))[0].n <= bell);
    const was = (await q(`select row_to_json(b)::text t from ball_event b where idempotency_key = $1`, [c.target]))[0].t;
    const d = await decide(a.body.id);
    ok(`match ${s}: approved`, d.body?.ok === true, d.body);
    const x = await parted(q, M, name, STARTS);
    ok(`match ${s}: SQL says what the fold says`, x.length === 0, [c.key, [c.was.type, c.was.value], c.right, ...x]);
    // The same ids the pad wrote: the truth is the same match keyed right.
    const w = diff(card({ ...x.m, result: { text: null } }), card({ ...S.deriveMatch(c.truth), result: { text: null } }));
    ok(`match ${s}: and it is the match as it was bowled`, w == null, { key: c.key, was: [c.was.type, c.was.value], right: c.right, w });
    ok(`match ${s}: the old ball's row is as it was written`, (await q(`select row_to_json(b)::text t from ball_event b where idempotency_key = $1`, [c.target]))[0].t === was);
    const voids = await q(`select idempotency_key k, payload p from ball_event where match_id = $1 and kind = 'void' order by seq`, [M]);
    const patches = voids.flatMap((v) => Object.values(v.p.plan?.patch ?? {}));
    if (a.next) { met.asked++; ok(`match ${s}: who faced next was asked by name, of two`, a.next.length === 2 && a.first.body.choices.every((z) => /^Older [EF]\d/.test(z.name)), a.first.body); }
    if (patches.some((p) => p.notInOver)) met.longer++;
    if (patches.some((p) => p.overCall === "over")) met.shorter++;
    if (patches.some((p) => p.target != null)) met.target++;
    if (!c.right) met.never++;
    if (voids.some((v) => v.p.plan?.skip.some((k) => c.log.find((e) => e.id === k)?.kind === "ball"))) met.early++;
    if (patches.some((p) => p.confirmed)) ok(`match ${s}: the confirmed figures are kept beside the corrected`, patches.filter((p) => p.confirmed).every((p) => p.confirmedWas?.runs != null));
    const stands = (await q(`select match_seals_stand($1) s`, [M]))[0].s;
    ok(`match ${s}: the innings are still closed`, x.m.innings.every((i) => i.sealed) && stands != null, stands);
    tally(x.m);
    kept = { M, name, c };
  }
  console.log("  ", JSON.stringify(met));
  ok("every rule was met", !want().length, met);
  const wrong = [];
  for (const [id, t] of totals) {
    const [b] = await q(`select runs::int, balls_faced::int balls from player_batting_career where player_id = $1`, [id]);
    const [w] = await q(`select legal_balls::int, runs_conceded::int, wickets::int from player_bowling_career where player_id = $1`, [id]);
    const got = [b?.runs ?? 0, b?.balls ?? 0, w?.legal_balls ?? 0, w?.runs_conceded ?? 0, w?.wickets ?? 0], should = [t.r, t.b, t.balls, t.runs, t.w];
    if (JSON.stringify(got) !== JSON.stringify(should)) wrong.push({ who: [...HOME, ...AWAY].find((p) => p.id === id).name, got, should });
  }
  ok("each boy's batting and bowling careers are the corrected cards'", totals.size > 0 && !wrong.length, wrong);

  group("D. A second correction puts the first back");
  {
    const { M, name, c } = kept, back = { ...c, right: { type: c.was.type, value: c.was.value } };
    const gone = c.right == null;
    const a = await ask(M, back);
    if (gone) ok("a ball taken out is not in the scorecard to correct", a.body?.reason === "no_such_live_delivery", a.body);
    else {
      const d = a.body?.id ? await decide(a.body.id) : a;
      const x = await parted(q, M, name, STARTS);
      ok("it is the match as it was keyed, and SQL says so", d.body?.ok === true && x.length === 0 && diff(card(x.m), card({ ...S.deriveMatch(c.log), result: x.m.result })) == null, { d: d.body, x: [...x], w: diff(card(x.m), card({ ...S.deriveMatch(c.log), result: x.m.result })) });
    }
  }

  group("E. Two ends empty, and one batter comes in");
  {
    const M = await fixture("Older Ends");
    const p = new Pad({ a: squad(HOME), b: squad(AWAY), names: ["1XI", "Older Ends"], prefix: `${M}:${DEVICE}`, t0: T0 });
    p.runs(1); p.ball({ type: "W", value: 0, dismissal: "bowled" });
    const left = p.inn.striker ?? p.inn.nonStriker;
    p.must(S.retire({ batter: left, reason: "hurt" }));
    p.must(S.batters({ striker: HOME[5].id }));
    p.must(S.battingSide({ last: true }));
    const s = await send(M, p.log);
    const [x] = await q(`select complete, end_reason, wickets from innings_result_state($1, 0::smallint, '{}'::jsonb, true)`, [M]);
    ok("one end is still empty and nobody is left: all out, to both", s.taken === p.log.length && p.inn.endReason === "all_out" && x.complete && x.end_reason === "all_out" && x.wickets === p.inn.wickets, [s.refused, p.inn.endReason, x]);
  }

  group("F. Who may write one");
  {
    const M = await fixture("Older Door");
    const p = new Pad({ a: squad(HOME), b: squad(AWAY), names: ["1XI", "Older Door"], prefix: `${M}:${DEVICE}`, t0: T0 }).runs(1, 2);
    const s = await send(M, p.log);
    const last = p.log[p.log.length - 1].id;
    const r = await s.post([{ kind: "void", target: last, replacement: { type: "run", value: 6 }, innings: 0, id: `${M}:${DEVICE}:v`, clientTs: T0 + 9e5 }]);
    ok("a pad's undo that carries a ball is refused", JSON.stringify(r.body?.refused ?? "").includes("void_is_a_correction"), r.body);
    const first = p.log.filter((e) => e.kind === "ball")[0].id;
    const a = await ask(M, { right: { type: "run", value: 3 }, seen: [], key: "0:0:0", log: [] }, first);
    ok("a single that was three moves nobody: asked for at once", !!a.body?.id, a.body);
    ok("whoever asked does not approve it", (await decide(a.body?.id, scorer)).body?.ok !== true);
    // A plan written by whoever asked, in some other transaction, is no plan.
    await q(`update scoring_amendment set planned = '{"head": 1, "by": null, "at": "2026-01-01", "voids": [{"replacement": {"type": "run", "value": 6}}], "rows": []}' where id = $1`, [a.body?.id]);
    const d = await decide(a.body?.id);
    const [v] = await q(`select value from ball_event_live where idempotency_key = $1`, [first]);
    ok("approved, it is three", d.body?.ok === true && v?.value === 3, [d.body, v]);
    const bad = await api(`/api/matches/${M}/amendments`, { method: "POST", token: scorer, body: { targetKey: first, reason: "x", ball: { type: "run", value: 44 } } });
    ok("a ball nobody could bowl is not asked for", bad.status === 400, bad);
  }
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e?.stack ?? e, serverErr.join("").slice(-800));
} finally {
  if (fail) console.log(serverErr.join("").slice(-600));
  server.kill();
  await pool.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
