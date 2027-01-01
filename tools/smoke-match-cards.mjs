#!/usr/bin/env node
/**
 * A list's match cards in one read (GET /api/match-cards; demo, 4 Dec 2026),
 * over HTTP against the seed, as the screens read them:
 *
 *   1. the owner's key (superadmin) reading the cards of a fixture between two
 *      schools leaves a row under EACH school, as GET /matches/:id/result's
 *      read does (review B1, PLATFORM_CONTROLS slice 6a, db/167), with and
 *      without the scorecard's lines; a card that carries nothing leaves none
 *   2. a school reader's same read writes nothing
 *   3. a row that cannot be written refuses the key's answer (503 not_logged),
 *      while the office reading the same cards is answered
 *   4. each card is exactly what the per-match routes give the same reader
 *   5. a live match is not carded with lines (review N5): drawn from its own
 *      /events; and an id that is not an id is its own card's null, the
 *      list's other cards answered (review N1)
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-match-cards.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { clearAccessLog } from "./clear-access-log.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { retireMatches } from "./retire-match.mjs";
import { deriveMatch, fromRow } from "@scrbrd/scoring";
import { cardInnings } from "../services/api/write/match-cards.mjs";
import { sqlAgo } from "./walk-fixture.mjs";

const PORT = port(8962);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const SCORED = "77777777-0000-0000-0000-000000000004";   // Hilton's, a 96-ball log

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => {
  if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d).slice(0, 400)}` : ""); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-match-cards-secret" },
  stdio: ["ignore", "pipe", "pipe"],
});
/** @type {string[]} */
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));

/** @param {string} path @param {{method?: string, token?: string, body?: unknown}} [o] */
const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (/** @type {string} */ email) => (await api("/api/auth/dev-login", {
  method: "POST", body: { email, deviceId: "device-match-cards" } })).body?.token;

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (/** @type {string} */ t, /** @type {unknown[]} */ p = []) => (await pool.query(t, p)).rows;
/** @type {string[]} */
const made = [];

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const owner = await login("owner@example.invalid");        // superadmin: the owner's key
  const office = await login("registrar@example.invalid");   // Hilton's office: a school reader
  const coach = await login("coach@example.invalid");
  ok("the readers sign in", !!owner && !!office && !!coach);

  // A finished fixture between two schools, Hilton at home and Westville away, and a live one.
  const [two] = await q(`insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, sport, format, overs, status)
    values ($1, '1XI', $2, '1XI', 'Westville Boys'' High', now() - interval '2 days', 'cricket', 'T20', 20, 'complete') returning id`, [HIL, WES]);
  const [live] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
    values ($1, 'U16A', 'Match Cards Live XI', ${sqlAgo("30 minutes")}, 'cricket', 'T20', 20, 'live') returning id`, [HIL]);
  made.push(two.id, live.id);
  const ownerId = (await q(`select id from app_user where lower(email) = 'owner@example.invalid'`))[0].id;
  // The rows carry no match id (db/167 keeps only the children's): each read starts from none of the key's, so
  // the rows after it are that read's, filed under the fixture's schools.
  /** The schools the key's rows of a resource are filed under, platform-wide. @param {string} resource */
  const rows = async (resource) => (await q(
    `select school_id from access_log where person_id = $1 and resource = $2 and platform_wide order by school_id`,
    [ownerId, resource])).map((r) => r.school_id);

  group("1. The key's cards read is on each school's record, as its result read is");
  {
    await clearAccessLog(pool, `where person_id = $1`, [ownerId]);
    const r = await api(`/api/matches/${two.id}/result`, { token: owner });
    ok("the key reads the two-school fixture's result", r.status === 200 && r.body?.matchId === two.id, r.status);
    const want = await rows("match_result");
    ok(`...which leaves a row under both schools (${want.length})`, want.includes(HIL) && want.includes(WES), want);
    for (const lines of [false, true]) {
      await clearAccessLog(pool, `where person_id = $1 and resource = 'match_cards'`, [ownerId]);
      const c = await api(`/api/match-cards?ids=${two.id}${lines ? "&lines=1" : ""}`, { token: owner });
      ok(`the key reads its card${lines ? " with its lines" : ""}`, c.status === 200 && c.body?.cards?.[0]?.result?.matchId === two.id, c.status);
      const got = await rows("match_cards");
      ok(`...which leaves a row under Hilton and under Westville, as the result read does (${got.join(", ")})`,
         got.includes(HIL) && got.includes(WES) && JSON.stringify([...new Set(got)]) === JSON.stringify([...new Set(want)]), { got, want });
    }
    // Two matches in one read: a row for each, each under its own match.
    await clearAccessLog(pool, `where person_id = $1 and resource = 'match_cards'`, [ownerId]);
    const both = await api(`/api/match-cards?ids=${two.id},${SCORED}&lines=1`, { token: owner });
    ok("the key reads two cards in one read", both.status === 200 && both.body?.cards?.length === 2);
    const all = await rows("match_cards");
    ok(`...a row for each match under its schools: the two-school one twice, the scored one under Hilton (${all.length})`,
       all.length === 3 && all.filter((x) => x === HIL).length === 2 && all.filter((x) => x === WES).length === 1, all);
    // The seed's scored log is balls alone (no innings_start or batters event), so its card names no boy: the boys a
    // card names are logged with it, proved in services/api/read/platform-reads.test.mjs.
  }

  group("2. A school reader's same read writes nothing");
  {
    const [{ n: before }] = await q(`select count(*)::int n from access_log where resource = 'match_cards'`);
    const c = await api(`/api/match-cards?ids=${two.id},${SCORED}&lines=1`, { token: office });
    const [{ n: after }] = await q(`select count(*)::int n from access_log where resource = 'match_cards'`);
    ok("the office reads the cards", c.status === 200 && c.body?.cards?.length === 2, c.status);
    ok("...and nothing is written for a school reader", after === before, { before, after });
  }

  group("3. A row that cannot be written refuses the key's answer");
  {
    await q(`create or replace function _match_cards_refuse() returns trigger language plpgsql as
             $f$ begin raise exception 'match-cards: this row cannot be written'; end $f$`);
    await q(`create trigger access_log_match_cards_refuse before insert on access_log
             for each row when (new.resource = 'match_cards') execute function _match_cards_refuse()`);
    try {
      const refused = await api(`/api/match-cards?ids=${two.id}&lines=1`, { token: owner });
      ok("the key is refused: 503 not_logged, and nothing of the match", refused.status === 503 && refused.body?.error === "not_logged"
         && !JSON.stringify(refused.body).includes(two.id), refused);
      const still = await api(`/api/match-cards?ids=${two.id}&lines=1`, { token: office });
      ok("...while the office is answered", still.status === 200 && still.body?.cards?.length === 1, still.status);
    } finally {
      await q(`drop trigger if exists access_log_match_cards_refuse on access_log`);
      await q(`drop function if exists _match_cards_refuse()`);
    }
  }

  group("4. Each card is what the per-match routes give the same reader");
  for (const [who, token] of /** @type {[string, string][]} */ ([["the coach", coach], ["the office", office], ["the key", owner]])) {
    const c = await api(`/api/match-cards?ids=${SCORED},${two.id}&lines=1`, { token });
    let same = 0;
    for (const card of c.body?.cards ?? []) {
      const r = await api(`/api/matches/${card.matchId}/result`, { token });
      const e = await api(`/api/matches/${card.matchId}/events`, { token });
      const fold = e.status === 200 ? deriveMatch((e.body.events ?? []).map(fromRow), e.body.fold ?? {}) : null, innings = fold ? fold.innings.map(cardInnings) : null;
      if (JSON.stringify(r.status === 200 ? r.body : null) === JSON.stringify(card.result)
          && JSON.stringify(JSON.parse(JSON.stringify(innings))) === JSON.stringify(card.lines?.innings ?? null)
          && JSON.stringify(JSON.parse(JSON.stringify(fold?.result ?? null))) === JSON.stringify(card.lines?.result ?? null)) same++;
    }
    ok(`${who}: both cards are exactly the result route's answer and the fold of the events route's log`, c.status === 200 && same === 2, { status: c.status, same });
  }

  group("5. A live match is not carded with lines; an odd id is its own card's null");
  {
    const c = await api(`/api/match-cards?ids=${live.id},not-a-match,${SCORED}&lines=1`, { token: office });
    const by = Object.fromEntries((c.body?.cards ?? []).map((/** @type {any} */ x) => [x.matchId, x]));
    ok("the list is answered, every card in it", c.status === 200 && (c.body?.cards ?? []).length === 3, c.status);
    ok("the live match: its result route's answer, and no lines (it is drawn from its own /events)",
       by[live.id]?.result?.status === "live" && by[live.id]?.lines === null, by[live.id]);
    ok("the id that is no id: its own card null, unread", by["not-a-match"]?.result === null && by["not-a-match"]?.lines === null, by["not-a-match"]);
    ok("...and the finished match beside them answered with its lines", by[SCORED]?.result?.status === "complete" && (by[SCORED]?.lines?.innings?.length ?? 0) > 0);
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk crashed —", /** @type {any} */ (e)?.stack ?? e);
} finally {
  // A fixture whose pen was claimed cannot be deleted (db/200): retireMatches calls it off, never leaves it live.
  for (const p of await retireMatches(q, made)) { fail++; console.log("  ✗ teardown:", p); }
  server.kill();
  await pool.end().catch(() => {});
  if (fail && serverErr.length) console.log("\nserver stderr:\n" + serverErr.join("").slice(-1500));
  console.log(`\nMATCH CARDS SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
