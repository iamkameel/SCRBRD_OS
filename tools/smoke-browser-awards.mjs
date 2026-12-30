#!/usr/bin/env node
/**
 * SCRBRD-084 / SCRBRD-086 — Season Awards / MVP, from a browser, season by
 * season.
 *
 * `career` (services/api/read/read-api.mjs) sums directly off raw
 * `ball_event` rows through `player_batting_career` / `player_bowling_career`
 * (db/02_schema_scoring.sql), and `career_by_season` sums the same rows
 * grouped by the school season each MATCH is in (db/44). Neither needs the
 * `innings_start`/`batters`/`bowler` orchestration the fold GET
 * /matches/:id/events replays, so this walk writes plain `kind: 'ball'` rows
 * directly, striker_id/bowler_id set per row, the same shape
 * db/98_seed_pilot.sql's own match uses for an opposition bowler it holds no
 * row for (bowler_id NULL) — here the same trick the other way: a player's
 * batting figures need no bowler on file, and a bowler's figures need no
 * opposition batter on file, so whichever side this fixture is not naming
 * rides as NULL rather than inventing a row.
 *
 * THREE FIXTURES, TWO SCHOOL SEASONS. The seasons are asked of the database
 * (school_season_of(), db/44), never worked out here:
 *   this season  — today, 09:00 in Johannesburg;
 *   New Year     — 23:30 UTC on 31 December of last year: 01:30 on 1 January
 *                  in Johannesburg, so THIS season, though its UTC date is
 *                  last year's;
 *   last season  — a year ago today.
 *
 * EIGHT PLAYERS, EACH PROVING ONE RULE:
 *   Star Allrounder  — clears BOTH floors (packages/scoring's
 *                      MIN_BALLS_FACED / MIN_BALLS_BOWLED) this season: on
 *                      every table.
 *   Top Scorer       — batting only, comfortably above the batting floor.
 *   Leading Bowler   — bowling only, comfortably above the bowling floor.
 *   Thin Player      — 10 balls faced. On the plain run-scorer count (which
 *                      has no floor) and NOWHERE an index is ranked.
 *   Other Team Star  — a different team_code (10XI), with this season's
 *                      single highest run total: present when nothing is
 *                      scoped, gone the moment the tab is scoped to 9XI.
 *   Last Season Star — last season only, and more runs than anybody this
 *                      season: absent from this season's lists, first on
 *                      last season's, first across every season.
 *   Split Allrounder — 20 balls faced and 24 bowled in EACH season: below
 *                      both floors in either, above both across the two. The
 *                      floor applies per season.
 *   New Year Boy     — twelve balls, all in the New Year fixture: this
 *                      season's, by the Johannesburg calendar.
 *
 * WHAT IS CHECKED. Through the API: the season rows summed over seasons are
 * `career`, for every player, for a director, a 1XI coach and a Westville
 * administrator — and the Westville administrator reads nothing of Hilton's.
 * Through the screen: the tab opens on this season and offers only the
 * seasons with figures; each season shows its own players; and "All seasons"
 * is the tab exactly as it was before seasons existed — the `career` read,
 * ranked by the same functions, list for list and row for row.
 *
 * STAFF STILL SEE THEM, LABELLED (recognition R5b, D23, A15). The director
 * sees all five lists and the Top Performers tab, each saying its method in
 * the words lib/seasonAwards.js's rankingMethod() gives, the season in them
 * following the select; the tab clears the 12px and 44px floors. (A pupil
 * and a parent are not shown them: smoke-browser-pupil and smoke-browser-read.)
 *
 * Every wait is on data — a name on the screen, a value in a select — never
 * on a fixed time: a fixed 1.2 s was what failed on a slower CI machine.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-awards.mjs
 *   BROWSER_AWARDS_DEBUG=1 node tools/smoke-browser-awards.mjs
 */
import { hoursAgoThisSeason } from "./walk-fixture.mjs";
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { destByWord, destLocator } from "./walk-nav.mjs";
// The rankings the tab itself runs (unchanged by SCRBRD-086), so "All
// seasons" can be held to what the `career` read ranks to — the tab's
// behaviour before seasons. NOT the new season helpers: the expected season
// lists are built below without them, so a bug in one cannot hide in both.
import {
  bestBattingAverages, bestBowlingEconomies, mvpRanking, rankingMethod, topRunScorers, topWicketTakers,
} from "../apps/web/src/lib/seasonAwards.js";

const WEB_PORT = port(5303);
const API_PORT = port(8803);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const DEBUG = !!process.env.BROWSER_AWARDS_DEBUG;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const WAIT = 20000;

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-awards-secret",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try {
    const f = join("apps/web/dist", url === "/" ? "index.html" : url);
    body = await readFile(f);
    type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch {
    body = await readFile("apps/web/dist/index.html");
    type = "text/html";
  }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

// ── The API, as a person ──────────────────────────────────────────
const token = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, deviceId: "device-awards-api" }) })).json())?.token;
const read = async (tok, resource) => {
  const r = await fetch(`${API}/api/read/${resource}`, { headers: { authorization: `Bearer ${tok}` } });
  if (r.status !== 200) throw new Error(`${resource}: ${r.status} ${await r.text()}`);
  return (await r.json()).rows;
};
const FIGURES = ["bat_matches", "runs", "balls_faced", "fours", "sixes", "dismissals",
                 "bowl_matches", "runs_conceded", "balls_bowled", "wickets"];
/** Players whose `career` row is not the sum of their `career_by_season` rows. */
function drift(career, bySeason) {
  const sums = new Map();
  for (const r of bySeason) {
    const s = sums.get(r.player_id) ?? Object.fromEntries(FIGURES.map((f) => [f, 0]));
    for (const f of FIGURES) s[f] += Number(r[f]);
    sums.set(r.player_id, s);
  }
  const out = [];
  for (const c of career) {
    const s = sums.get(c.player_id) ?? Object.fromEntries(FIGURES.map((f) => [f, 0]));
    const bad = FIGURES.filter((f) => Number(c[f]) !== s[f]);
    if (bad.length) out.push(`${c.full_name}: ${bad.map((f) => `${f} ${c[f]} vs ${s[f]}`).join(", ")}`);
    sums.delete(c.player_id);
  }
  for (const id of sums.keys()) out.push(`${id}: in career_by_season, not in career`);
  return out;
}

// asCareer() (apps/web/src/lib/live.js), for the fields the rankings read.
const round2 = (n) => Math.round(n * 100) / 100;
const asCareerLite = (r) => {
  const runs = Number(r.runs), balls = Number(r.balls_faced), outs = Number(r.dismissals);
  const conceded = Number(r.runs_conceded), bowled = Number(r.balls_bowled), wkts = Number(r.wickets);
  return { id: r.player_id, name: r.full_name, team: r.team_code, school: r.school_id, season: r.season,
           runs, ballsFaced: balls, dismissals: outs, avg: outs > 0 ? round2(runs / outs) : null,
           wkts, ballsBowled: bowled, runsConceded: conceded, econ: bowled > 0 ? round2((conceded * 6) / bowled) : null };
};
/** The five lists the tab draws, as player ids in order, from ranking input. */
const rank = (players) => ({
  runs: topRunScorers(players).map((p) => p.id),
  wkts: topWicketTakers(players).map((p) => p.id),
  bat: bestBattingAverages(players).map((x) => x.player.id),
  bowl: bestBowlingEconomies(players).map((x) => x.player.id),
  mvp: mvpRanking(players).map((x) => x.player.id),
});

// ── The screen ────────────────────────────────────────────────────
const browser = await chromium.launch({ ...launchOptions() });

async function open() {
  const ctx = await browser.newContext();
  await offline(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  // Every read the screen makes, and how it ended: printed beside a failed
  // check, so a failure on a slower machine says which read did not arrive
  // rather than only that a list was empty.
  const reads = [];
  const t0 = Date.now();
  page.on("requestfinished", async (r) => {
    if (!/\/api\/read\//.test(r.url())) return;
    const res = await r.response().catch(() => null);
    reads.push(`${r.url().replace(/^.*\/api\/read\//, "")} ${res?.status() ?? "?"} @${Date.now() - t0}ms`);
  });
  page.on("requestfailed", (r) => {
    if (/\/api\/read\//.test(r.url())) reads.push(`${r.url().replace(/^.*\/api\/read\//, "")} FAILED ${r.failure()?.errorText} @${Date.now() - t0}ms`);
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors, reads };
}

/** Click the first enabled button matching `re`, waiting for it to exist. */
const press = async (page, re, scope = "button:not([disabled])") => {
  try { await page.locator(scope, { hasText: re }).first().click({ timeout: WAIT }); return true; }
  catch { return false; }
};
/** Wait until `fn(arg)` is true in the page; false on timeout — the checks after it decide. */
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: WAIT }).then(() => true, () => false);

async function signIn(page, who) {
  // The app opens on its login screen since SCRBRD-142 retired the landing
  // page; its old "Get Started" button is pressed only if it is there.
  const landing = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
  if (await landing.count()) await landing.click({ timeout: WAIT }).catch(() => {});
  // The pilot accounts appear once the page has found the server.
  if (!(await press(page, who))) return false;
  if (!(await press(page, /^Sign In$/))) return false;
  return until(page, () => /Match Centre|Dashboard|Today|Matches/i.test(document.body.innerText));
}
async function nav(page, label) {
  // GA-I30: Leagues is a section of the Competitions home, not a menu entry of its own.
  if (/Leagues/.test(String(label))) {
    // Slice 5: Competitions sits under Matches, a link on its bar, for a reader who reaches Matches.
    const comp = await destLocator(page, "competitions");
    if (!(await comp.count())) return false;
    await comp.click({ timeout: 6000 }).catch(() => {});
    await page.waitForSelector('[data-testid="home-competitions-sections"]', { timeout: 10000 }).catch(() => {});
    if (!(await press(page, /^Leagues$/, '[data-testid="home-competitions-sections"] button'))) return false;
    return until(page, () => /League Management/.test(document.body.innerText));
  }
  { const l = await destByWord(page, label); if (!(await l.count())) return false; await l.click({ timeout: WAIT }).catch(() => {}); }
  return until(page, () => /League Management/.test(document.body.innerText));
}

/** What the Awards tab shows right now: the season select, and each list's player ids. */
const screen = (page) => page.evaluate(() => {
  const sel = document.querySelector('[data-testid="awards-season-select"]');
  const ids = (id) => [...document.querySelectorAll(`[data-testid="${id}-row"]`)].map((e) => e.getAttribute("data-player"));
  return {
    season: sel?.value ?? null,
    disabled: sel?.disabled ?? null,
    options: sel ? [...sel.options].map((o) => o.value) : [],
    scope: document.querySelector('[data-testid="awards-season-scope"]')?.textContent ?? "",
    lists: { runs: ids("awards-run-scorers"), wkts: ids("awards-wicket-takers"), bat: ids("awards-batting-index"),
             bowl: ids("awards-bowling-index"), mvp: ids("awards-mvp") },
  };
});
/** Wait until the select reads `season` and the named players are on / off the run-scorers list. */
const settled = (page, season, on = [], off = []) => until(page, ({ season, on, off }) => {
  const sel = document.querySelector('[data-testid="awards-season-select"]');
  if (!sel || sel.disabled || sel.value !== season) return false;
  const ids = [...document.querySelectorAll('[data-testid="awards-run-scorers-row"]')].map((e) => e.getAttribute("data-player"));
  return on.every((id) => ids.includes(id)) && off.every((id) => !ids.includes(id));
}, { season, on, off });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** The five lists of the Awards tab, by test id, with the method each is ranked by. */
const LISTS = [["awards-run-scorers", "runs"], ["awards-wicket-takers", "wickets"], ["awards-batting-index", "batting"],
               ["awards-bowling-index", "bowling"], ["awards-mvp", "mvp"]];
/** Each list's method line as drawn, and how many players it ranks. */
const methods = (page) => page.evaluate((lists) => lists.map(([id]) => {
  const card = document.querySelector(`[data-testid="${id}"]`);
  return { id, ranking: card?.getAttribute("data-ranking") ?? null, method: document.querySelector(`[data-testid="${id}-method"]`)?.textContent ?? null,
           rows: document.querySelectorAll(`[data-testid="${id}-row"]`).length };
}), LISTS);
/** Text set under 12px and a control under 44px, inside `sel`. */
const floors = (page, sel) => page.evaluate((sel) => {
  const small = [], tiny = [];
  for (const root of document.querySelectorAll(sel)) {
    for (const n of [root, ...root.querySelectorAll("*")]) {
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
      if (/^(BUTTON|SELECT|TEXTAREA|INPUT)$/.test(n.tagName)) {
        const r = n.getBoundingClientRect();
        if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
      }
    }
  }
  return { small, tiny };
}, sel);
const everywhere = (lists, id) => Object.values(lists).some((l) => l.includes(id));

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  group("Building eight players' figures across two school seasons, directly on the ball log");
  const su = (await q(`select id from app_user where email = 'scorer@example.invalid'`))[0].id;
  // The seasons, from the database: this one, and the one a year ago.
  const [{ cur, prev }] = await q(`select school_season_of(now()) as cur,
                                          school_season_of(now() - interval '1 year') as prev`);
  ok(`two different school seasons to split (${cur} and ${prev})`, cur && prev && cur !== prev, `${cur} / ${prev}`);

  const mkPlayer = async (name, team) => (await q(
    `insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
     values ($1, $2, $3, 91, 'batter', current_date - interval '16 years') returning id`, [HIL, team, name]))[0].id;
  const SA = await mkPlayer("Star Allrounder", "9XI");
  const TS = await mkPlayer("Top Scorer", "9XI");
  const LB = await mkPlayer("Leading Bowler", "9XI");
  const TP = await mkPlayer("Thin Player", "9XI");
  const OT = await mkPlayer("Other Team Star", "10XI");
  const LS = await mkPlayer("Last Season Star", "9XI");
  const SP = await mkPlayer("Split Allrounder", "9XI");
  const NY = await mkPlayer("New Year Boy", "9XI");
  const NAME = { [SA]: "Star Allrounder", [TS]: "Top Scorer", [LB]: "Leading Bowler", [TP]: "Thin Player",
                 [OT]: "Other Team Star", [LS]: "Last Season Star", [SP]: "Split Allrounder", [NY]: "New Year Boy" };

  const fixture = async (opponent, startsAtSql, school = HIL, team = "9XI") => (await q(
    `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
     values ($1, $3, $2, ${startsAtSql}, 'T20', 20, 'complete') returning id, starts_at`, [school, opponent, team]))[0];
  // Today at 09:00 in Johannesburg: this season whatever the date (a
  // "three days ago" fixture is last season for three days every January).
  const mCur = await fixture("Awards CC", `(sa_today() + time '09:00') at time zone 'Africa/Johannesburg'`);
  const mPrev = await fixture("Awards CC (last season)", `(sa_today() - interval '1 year' + time '09:00') at time zone 'Africa/Johannesburg'`);
  // 23:30 UTC on 31 December of the year before this season's: 01:30 on
  // 1 January in Johannesburg — this season, on last year's UTC date.
  const mNY = await fixture("Awards CC (New Year)", `make_timestamptz(${Number(cur) - 1}, 12, 31, 23, 30, 0, 'UTC')`);
  // Westville's own fixture this season, so a Westville reader has figures
  // to read at all — with one delivery bowled by a Hilton boy, which neither
  // school may read the other's side of.
  const mWes = await fixture("Awards Westville XI", `(sa_today() + time '09:00') at time zone 'Africa/Johannesburg'`, WES, "1XI");
  const MKHIZE = "bbbbbbbb-0000-0000-0000-000000000001";

  let seq = 0;
  // A plain `kind: 'ball'` row — no innings_start/batters/bowler needed, since
  // the career views sum straight off striker_id / bowler_id per row, never
  // through the JS fold. The opposite side of whichever this row is about
  // rides as NULL — the same discipline db/98_seed_pilot.sql's own match uses
  // for a bowler this platform holds no row for.
  // school_id from the match, as the write path stamps it (match_school()).
  const ball = (match, { striker = null, bowler = null, value = 0, wicket = false }) => {
    seq += 1;
    return q(
      `insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id,
                               idempotency_key, client_seq, client_ts, kind, ball_type, value,
                               striker_id, bowler_id, dismissal, payload)
       values ($1,match_school($1),$2,1,0,$3,'device-awards',$4,$2,now(),'ball',$5,$6,$7,$8,$9,'{}'::jsonb)`,
      [match, seq, su, `awards-${seq}`, wicket ? "W" : "run", value, striker, bowler, wicket ? "bowled" : null]);
  };
  const battingRuns = async (m, p, count, value) => { for (let i = 0; i < count; i++) await ball(m, { striker: p, value }); };
  const bowlingRuns = async (m, p, count, value) => { for (let i = 0; i < count; i++) await ball(m, { bowler: p, value }); };
  const battingWicket = (m, p) => ball(m, { striker: p, wicket: true });
  const bowlingWicket = (m, p) => ball(m, { bowler: p, wicket: true });

  // THIS SEASON. Star Allrounder: 40 balls faced (39 for 39, then out) —
  // clears the 30-ball batting floor; 36 balls bowled, 6 wickets — exactly
  // at the 36-ball bowling floor ("at the floor a number appears").
  await battingRuns(mCur.id, SA, 39, 1); await battingWicket(mCur.id, SA);
  await bowlingRuns(mCur.id, SA, 30, 1); for (let i = 0; i < 6; i++) await bowlingWicket(mCur.id, SA);
  // Top Scorer: batting only, well clear of the floor.
  await battingRuns(mCur.id, TS, 59, 2); await battingWicket(mCur.id, TS);
  // Leading Bowler: bowling only, more wickets than anyone — but a worse
  // economy than the allrounder, so the index ranks the RATE, not the count.
  await bowlingRuns(mCur.id, LB, 52, 1); for (let i = 0; i < 8; i++) await bowlingWicket(mCur.id, LB);
  // Thin Player: ten balls faced — below MIN_BALLS_FACED.
  await battingRuns(mCur.id, TP, 8, 2); await battingRuns(mCur.id, TP, 2, 0);
  // Other Team Star: this season's single highest run total, on 10XI.
  await battingRuns(mCur.id, OT, 65, 2); await battingWicket(mCur.id, OT);
  // New Year Boy: twelve singles, all in the New Year fixture.
  await battingRuns(mNY.id, NY, 12, 1);

  // LAST SEASON. Last Season Star: 140 runs, more than anybody this season.
  await battingRuns(mPrev.id, LS, 70, 2); await battingWicket(mPrev.id, LS);

  // BOTH. Split Allrounder: 20 balls faced (19 singles, then out) and 24
  // bowled (23 singles, then a wicket) in each season — under both floors
  // in either, over both across the two.
  for (const m of [mCur.id, mPrev.id]) {
    await battingRuns(m, SP, 19, 1); await battingWicket(m, SP);
    await bowlingRuns(m, SP, 23, 1); await bowlingWicket(m, SP);
  }

  // WESTVILLE. D Mkhize faces six; one of them is bowled by Leading Bowler.
  await battingRuns(mWes.id, MKHIZE, 5, 1);
  await ball(mWes.id, { striker: MKHIZE, bowler: LB, value: 4 });

  group("Through the API: a season is the match's, and the seasons add up to the career");
  const [sarahTok, coachTok, wesTok] = await Promise.all(
    ["sarah@example.invalid", "coach@example.invalid", "registrar.wes@example.invalid"].map(token));
  ok("three people signed in for the API checks", !!(sarahTok && coachTok && wesTok));
  const sarahCareer = await read(sarahTok, "career");
  const sarahSeasons = await read(sarahTok, "career_by_season");
  const seasonsSeen = [...new Set(sarahSeasons.map((r) => r.season))].sort();
  ok(`the director's figures fall in exactly this season and last (${cur}, ${prev})`,
     same(seasonsSeen, [prev, cur].sort()), seasonsSeen.join(", "));
  const d = drift(sarahCareer, sarahSeasons);
  ok("for every player the director can read, the seasons sum to /read/career — every figure", d.length === 0, d.join(" | "));
  ok("...and there is something to sum: the split allrounder has a row in each season",
     sarahSeasons.filter((r) => r.player_id === SP).length === 2);
  ok("current_season is exactly this season's rows",
     sarahSeasons.every((r) => r.current_season === (r.season === cur)));
  const nyRows = sarahSeasons.filter((r) => r.player_id === NY);
  ok(`the New Year fixture's runs are ${cur}'s — the Johannesburg date, not the UTC one`,
     nyRows.length === 1 && nyRows[0].season === cur && Number(nyRows[0].runs) === 12, JSON.stringify(nyRows));
  const [nyUtc] = await q(`select extract(year from starts_at at time zone 'UTC')::int as y from match where id = $1`, [mNY.id]);
  ok("...and it really does straddle the line: its UTC date is last year's", nyUtc.y === Number(cur) - 1, nyUtc.y);
  const nyFixture = (await read(sarahTok, "matches")).find((m) => m.id === mNY.id);
  ok("the fixture list files the same fixture under the same season", nyFixture?.season === cur, nyFixture?.season);
  const onlyCur = await read(sarahTok, `career_by_season?season=${encodeURIComponent(cur)}`);
  ok(`?season=${cur} is exactly that season's rows`,
     onlyCur.length > 0 && same(onlyCur, sarahSeasons.filter((r) => r.season === cur)), `${onlyCur.length} rows`);
  ok("a season nobody played in has no rows", (await read(sarahTok, `career_by_season?season=${Number(prev) - 1}`)).length === 0);

  const coachCareer = await read(coachTok, "career");
  const coachSeasons = await read(coachTok, "career_by_season");
  const dc = drift(coachCareer, coachSeasons);
  ok("the 1XI coach's seasons sum to HIS career read — a narrower reader, the same rule", dc.length === 0, dc.join(" | "));
  ok("...who reads no figure from the 9XI fixtures he cannot see",
     !coachSeasons.some((r) => Object.keys(NAME).includes(r.player_id)), coachSeasons.map((r) => r.full_name).join(", "));
  const wesSeasons = await read(wesTok, "career_by_season");
  const mkhize = wesSeasons.filter((r) => r.player_id === MKHIZE);
  ok(`a Westville administrator reads his own boy's ${cur} figures`,
     mkhize.length === 1 && mkhize[0].season === cur && Number(mkhize[0].runs) === 9, JSON.stringify(mkhize));
  ok("...and nothing of Hilton's by season — not even the Hilton boy who bowled in his fixture",
     wesSeasons.length > 0 && wesSeasons.every((r) => r.school_id === WES) && !wesSeasons.some((r) => r.player_id === LB),
     wesSeasons.map((r) => r.full_name).join(", "));
  const dw = drift(await read(wesTok, "career"), wesSeasons);
  ok("...and his own seasons sum to his own career read", dw.length === 0, dw.join(" | "));
  const lbCur = sarahSeasons.find((r) => r.player_id === LB && r.season === cur);
  // The director is also the seed's two-school parent: her Westville boy
  // (D Mkhize) plays for Westville's 1XI, whose fixture this is, and he bats
  // in it. Since db/100 a parent reads the balls of his child's side's
  // fixtures, so she reads that delivery too: 61, not 60. The Westville
  // administrator above still reads nothing of the Hilton boy.
  ok("the director's figures for that Hilton boy include the Westville delivery she reads as her Westville boy's parent (61 balls, db/100)",
     Number(lbCur?.balls_bowled) === 61, JSON.stringify(lbCur));

  // What the tab should draw, from the same reads and the same rankings.
  const players = (await read(sarahTok, "players")).map((p) => ({ id: p.id, name: p.full_name, team: p.team_code, school: p.school_id }));
  const careerById = new Map(sarahCareer.map((c) => [c.player_id, asCareerLite(c)]));
  // usePlayersWithCareer(): each player row with its career laid over it.
  const allSeasons = players.map((p) => { const c = careerById.get(p.id); return c ? { ...p, ...c, name: p.name ?? c.name } : p; });
  const bySeason = sarahSeasons.map(asCareerLite);
  // One season's ranking input, written out here rather than imported: that
  // season's rows of the read, each over the player's own row, in the read's
  // order.
  const byId = new Map(players.map((p) => [p.id, p]));
  const inSeason = (label) => bySeason.filter((r) => r.season === label)
    .map((r) => ({ ...(byId.get(r.id) ?? {}), ...r, name: byId.get(r.id)?.name ?? r.name }));
  const EXPECT = { all: rank(allSeasons), [cur]: rank(inSeason(cur)), [prev]: rank(inSeason(prev)) };
  if (DEBUG) console.log("[debug] expected:", JSON.stringify(EXPECT, null, 1));

  group("A director of sport opens Leagues and the Awards tab");
  const dos = await open();
  ok("signs in as the director of sport", await signIn(dos.page, /sarah@example\.invalid|Director/));
  ok("Leagues opens", await nav(dos.page, /Leagues/));
  ok("the Awards tab is offered", await press(dos.page, /^Awards$/i));
  const awards = dos.page.locator('[data-testid="season-awards"]');

  group(`It opens on this season (${cur}), and offers only the seasons with figures`);
  ok(`the season select settles on ${cur}, with this season's run-scorers loaded`,
     await settled(dos.page, cur, [TS, OT], [LS]));
  ok("the Awards screen renders", await awards.count() === 1);
  let s = await screen(dos.page);
  if (DEBUG) console.log("[debug] this season:", JSON.stringify(s));
  ok(`the default is the current season, ${cur}`, s.season === cur, s.season);
  ok(`the options are every season, ${cur} and ${prev} — no empty season offered`,
     same(s.options, ["all", cur, prev]), s.options.join(", "));
  ok("the screen says which season the lists cover", s.scope.includes(cur), s.scope);
  ok("...as the shared source line: source, scope, window and a count of balls (GA-I22)",
     /Source Scored balls and scorebook imports/.test(s.scope.replace(/\s+/g, " ")) && /Scope .+, .+/.test(s.scope.replace(/\s+/g, " ")) && /Window The \d{4} school season/.test(s.scope.replace(/\s+/g, " ")) && /Basis (From|Only|No) /.test(s.scope.replace(/\s+/g, " ")), s.scope);

  group("Staff still see the rankings, each with its method (recognition R5b: D23, A15)");
  {
    const m = await methods(dos.page);
    for (const [id, kind] of LISTS) {
      const got = m.find((x) => x.id === id);
      ok(`${id}: drawn for the director, marked as a ranking, with players on it`, got?.ranking === "players" && got.rows > 0, JSON.stringify(got));
      ok(`...and labelled with its method: "${rankingMethod(kind, cur)}"`, got?.method === rankingMethod(kind, cur), got?.method);
    }
    const f = await floors(dos.page, '[data-testid="season-awards"], [data-testid^="league-tab-"]');
    ok(`the Awards tab: nothing read under 12px (${f.small.length})`, f.small.length === 0, f.small.slice(0, 4).join(" · "));
    ok(`...nothing tapped under 44px (${f.tiny.length})`, f.tiny.length === 0, f.tiny.slice(0, 4).join(" · "));
  }

  group("This season: only this season's players");
  ok("Last Season Star is on no list this season", !everywhere(s.lists, LS), JSON.stringify(s.lists));
  ok("every player on every list has figures this season",
     Object.values(s.lists).flat().every((id) => bySeason.some((r) => r.id === id && r.season === cur)));
  ok("the New Year fixture's runs count this season (the Johannesburg calendar)", s.lists.runs.includes(NY), s.lists.runs.map((id) => NAME[id] ?? id).join(", "));
  ok("every list is exactly this season's ranking, row for row", same(s.lists, EXPECT[cur]),
     `${JSON.stringify(s.lists)} vs ${JSON.stringify(EXPECT[cur])}`);
  ok("the season's single highest scorer (a different team) is named", s.lists.runs[0] === OT, s.lists.runs.map((id) => NAME[id] ?? id).join(", "));
  ok("a thin sample is still a real score on the run-scorers list", s.lists.runs.includes(TP));
  ok("the leading wicket-taker is named", s.lists.wkts.includes(LB));
  ok("Other Team Star outranks Top Scorer on runs alone", s.lists.runs.indexOf(OT) < s.lists.runs.indexOf(TS), s.lists.runs.join(" | "));

  group("The sample floor, per season: this season's balls alone");
  ok("Thin Player is on no index table", !s.lists.bat.includes(TP) && !s.lists.bowl.includes(TP));
  ok("...nor the MVP table", !s.lists.mvp.includes(TP));
  ok("the allrounder — both floors cleared — IS on the MVP table", s.lists.mvp.includes(SA));
  ok("the split allrounder's twenty balls are a score on the run-scorers list", s.lists.runs.includes(SP));
  ok("...but no batting index, no bowling index and no MVP rating this season",
     !s.lists.bat.includes(SP) && !s.lists.bowl.includes(SP) && !s.lists.mvp.includes(SP), JSON.stringify(s.lists));

  group(`Switching to last season (${prev}) changes the lists`);
  await dos.page.selectOption('[data-testid="awards-season-select"]', prev);
  ok(`the lists settle on ${prev}: Last Season Star in, Top Scorer out`, await settled(dos.page, prev, [LS], [TS]));
  s = await screen(dos.page);
  if (DEBUG) console.log("[debug] last season:", JSON.stringify(s));
  ok("Last Season Star tops last season's run-scorers", s.lists.runs[0] === LS, s.lists.runs.map((id) => NAME[id] ?? id).join(", "));
  ok("this season's players are gone: Top Scorer, Other Team Star, Leading Bowler, Star Allrounder, New Year Boy",
     ![TS, OT, LB, SA, NY].some((id) => everywhere(s.lists, id)), JSON.stringify(s.lists));
  ok("the split allrounder is on last season's run-scorers, and still below both floors",
     s.lists.runs.includes(SP) && !s.lists.bat.includes(SP) && !s.lists.bowl.includes(SP) && !s.lists.mvp.includes(SP));
  ok("every list is exactly last season's ranking, row for row", same(s.lists, EXPECT[prev]),
     `${JSON.stringify(s.lists)} vs ${JSON.stringify(EXPECT[prev])}`);
  ok("the screen says so", s.scope.includes(prev), s.scope);

  group("All seasons is the tab as it was before seasons: the career read, ranked the same way");
  await dos.page.selectOption('[data-testid="awards-season-select"]', "all");
  const allSettled = await settled(dos.page, "all", [LS, TS, OT]);
  ok("the lists settle on every season: both seasons' stars", allSettled,
     allSettled ? "" : `reads: ${dos.reads.filter((r) => /^(players|career)\b/.test(r)).join("; ")} | errors: ${dos.errors.join("; ").slice(0, 300)}`);
  s = await screen(dos.page);
  if (DEBUG) console.log("[debug] all seasons:", JSON.stringify(s));
  for (const list of ["runs", "wkts", "bat", "bowl", "mvp"])
    ok(`"${list}" is exactly /read/career's ranking, row for row`, same(s.lists[list], EXPECT.all[list]),
       `${s.lists[list].map((id) => NAME[id] ?? id).join(", ")} vs ${EXPECT.all[list].map((id) => NAME[id] ?? id).join(", ")}`);
  ok("Last Season Star's 140 tops the run-scorers across every season", s.lists.runs[0] === LS);
  ok("the split allrounder's two seasons clear both floors together: batting index, bowling index and MVP",
     s.lists.bat.includes(SP) && s.lists.bowl.includes(SP) && s.lists.mvp.includes(SP), JSON.stringify(s.lists));
  ok("the screen says every season", /every season/i.test(s.scope), s.scope);
  {
    const m = await methods(dos.page);
    ok("...and each list's method says every season with it",
       LISTS.every(([id, kind]) => m.find((x) => x.id === id)?.method === rankingMethod(kind, "all")), JSON.stringify(m.map((x) => x.method)));
  }

  group("Scoped to team 9XI, this season: the other team's star disappears entirely");
  await dos.page.selectOption('[data-testid="awards-season-select"]', cur);
  ok(`back on ${cur}`, await settled(dos.page, cur, [TS], [LS]));
  ok("the team selector is offered", await dos.page.locator('[data-testid="awards-team-select"]').count() === 1);
  await dos.page.selectOption('[data-testid="awards-team-select"]', "9XI");
  ok("the scope applies: Other Team Star gone, Top Scorer still here", await settled(dos.page, cur, [TS], [OT]));
  const scopedText = await awards.innerText();
  if (DEBUG) console.log("[debug] awards (team 9XI):\n" + scopedText);
  ok("Other Team Star is gone from every list once scoped to 9XI", !/Other Team Star/.test(scopedText), scopedText.slice(0, 400));
  ok("Top Scorer is still here — the same team, unaffected by the scope narrowing", /Top Scorer/.test(scopedText));

  group("The Top Performers tab: staff see it, each list with its method (R5b)");
  {
    ok("the Top Performers tab is offered to the director", await press(dos.page, /^Performers$/i));
    const drawn = await until(dos.page, () => !!document.querySelector('[data-testid="performers-batting"]'));
    const p = await dos.page.evaluate(() => ["performers-batting", "performers-bowling"].map((id) => ({
      id, ranking: document.querySelector(`[data-testid="${id}"]`)?.getAttribute("data-ranking") ?? null,
      method: document.querySelector(`[data-testid="${id}-method"]`)?.textContent ?? null })));
    ok("both lists are drawn, marked as rankings", drawn && p.every((x) => x.ranking === "players"), JSON.stringify(p));
    ok(`...batting: "${rankingMethod("average", "all")}"`, p[0]?.method === rankingMethod("average", "all"), p[0]?.method);
    ok(`...bowling: "${rankingMethod("wicketCount", "all")}"`, p[1]?.method === rankingMethod("wicketCount", "all"), p[1]?.method);
    ok("back to the Awards tab", await press(dos.page, /^Awards$/i) && await settled(dos.page, cur, [TS], [OT]));
  }

  group("MVP: the batting specialist at the index ceiling outranks a blended, sub-ceiling rating");
  s = await screen(dos.page);
  ok("Top Scorer (batting index at its ceiling — see STAT_ANCHORS) ranks first once Other Team Star is scoped out",
     s.lists.mvp[0] === TS, s.lists.mvp.map((id) => NAME[id] ?? id).join(" | "));
  ok("the allrounder is still on the table, ranked below the ceiling specialist",
     s.lists.mvp.indexOf(SA) > 0, s.lists.mvp.map((id) => NAME[id] ?? id).join(" | "));

  // ── GA-I23: the Analytics performance tab draws these same rows ──────────
  //
  // The season bars are the career_by_season read, per player per season: the
  // expected bars are written out below from the raw API rows (not from the
  // web helpers), so a bug in one cannot hide in both.
  group("Analytics: the performance tab's season bars ARE the career_by_season rows (GA-I23)");
  const barsNow = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="season-bar"]')]
    .map((e) => ({ key: e.getAttribute("data-key"), value: e.getAttribute("data-value") })));
  const barsAre = (page, expected) => until(page, (exp) => JSON.stringify([...document.querySelectorAll('[data-testid="season-bar"]')]
    .map((e) => ({ key: e.getAttribute("data-key"), value: e.getAttribute("data-value") }))) === exp, JSON.stringify(expected));
  const rowFigure = (r, metric) => (metric === "runs" ? (Number(r.bat_matches) > 0 ? Number(r.runs) : null)
                                                      : (Number(r.balls_bowled) > 0 ? Number(r.wickets) : null));
  const expectSquad = (season, metric) => sarahSeasons
    .filter((r) => r.team_code === "9XI" && r.season === season)
    .map((r) => ({ id: r.player_id, name: r.full_name, v: rowFigure(r, metric) }))
    .filter((b) => b.v != null && b.v > 0)
    .sort((a, b) => b.v - a.v || a.name.localeCompare(b.name)).slice(0, 6)
    .map((b) => ({ key: b.id, value: String(b.v) }));
  const expectPlayer = (id, metric) => sarahSeasons.filter((r) => r.player_id === id)
    .sort((a, b) => a.season.localeCompare(b.season))
    .map((r) => ({ key: r.season, value: rowFigure(r, metric) == null ? "" : String(rowFigure(r, metric)) }));
  const panelText = (page) => page.locator('[data-testid="season-bars-panel"]').innerText().then((t) => t.replace(/\s+/g, " "));

  // Analytics is Team's Stats section (Slice 5): Team, then Stats.
  ok("Analytics opens", await (await destByWord(dos.page, /Analytics/)).click({ timeout: WAIT }).then(() => true, () => false)
     && await until(dos.page, () => !!document.querySelector('[data-testid="analytics-teams"]')));
  await dos.page.locator('[data-testid="analytics-team-9XI"]').click({ timeout: WAIT }).catch(() => {});
  ok("...on the 9XI side", await until(dos.page, () => document.querySelector('[data-testid="analytics-team-9XI"]')?.getAttribute("aria-pressed") === "true"));
  const squadRuns = expectSquad(cur, "runs");
  ok("there is something to compare: this season's 9XI run-scorers are several", squadRuns.length >= 4, JSON.stringify(squadRuns));
  ok(`it opens on the performance tab's season bars: the side's leaders for ${cur}, each the read's runs, highest first`,
     await barsAre(dos.page, squadRuns), JSON.stringify(await barsNow(dos.page)) + " vs " + JSON.stringify(squadRuns));
  ok("...Top Scorer's 118 (59 twos) is the highest of them", squadRuns[0].key === TS && squadRuns[0].value === "118", JSON.stringify(squadRuns[0]));
  ok("...the 10XI star and last season's star are not in this side's chart", !squadRuns.some((b) => b.key === OT || b.key === LS));
  let pt = await panelText(dos.page);
  if (DEBUG) console.log("[debug] season bars panel:", pt);
  ok("...the source line: source, scope, window and a count of innings",
     /Source Scored balls and scorebook imports/.test(pt) && /Scope 9XI, \d+ players by runs/.test(pt)
       && new RegExp(`Window The ${cur} school season`).test(pt) && /Basis From \d+ innings/.test(pt), pt.slice(0, 400));
  ok("...it says why these players: no player is picked", /No player is picked, so this is the side.s leaders/.test(pt), pt.slice(0, 500));
  const nInnings = sarahSeasons.filter((r) => squadRuns.some((b) => b.key === r.player_id) && r.season === cur).reduce((t, r) => t + Number(r.bat_matches), 0);
  ok(`...the basis is exactly those players' innings (${nInnings})`, new RegExp(`Basis From ${nInnings} innings`).test(pt), pt.slice(0, 400));
  ok("...signed in, so nothing says Demo and no demonstration worm is drawn",
     !/\bDemo\b/.test(await dos.page.locator("body").innerText()) && await dos.page.locator('[data-testid="demo-worm"]').count() === 0
       && await dos.page.locator('[data-testid="state-label-demo"]').count() === 0);
  ok("...and the old illustrative sentence is gone", !/illustrative/i.test(await dos.page.locator("body").innerText()));

  await dos.page.locator('[data-testid="season-bars-wkts"]').click({ timeout: WAIT }).catch(() => {});
  const squadWkts = expectSquad(cur, "wkts");
  ok("Wickets: the side's wicket-takers, each the read's wickets", await barsAre(dos.page, squadWkts) && squadWkts.length >= 2,
     JSON.stringify(await barsNow(dos.page)) + " vs " + JSON.stringify(squadWkts));
  ok("...Leading Bowler's eight tops them", squadWkts[0].key === LB && squadWkts[0].value === "8", JSON.stringify(squadWkts[0]));
  pt = await panelText(dos.page);
  ok("...wickets stand on balls bowled", /Basis From \d+ balls bowled/.test(pt), pt.slice(0, 400));
  await dos.page.locator('[data-testid="season-bars-runs"]').click({ timeout: WAIT }).catch(() => {});

  await dos.page.selectOption('[data-testid="season-bars-season"]', prev).catch(() => {});
  const squadPrev = expectSquad(prev, "runs");
  ok(`Season ${prev}: last season's leaders, Last Season Star first`,
     await barsAre(dos.page, squadPrev) && squadPrev[0]?.key === LS, JSON.stringify(await barsNow(dos.page)) + " vs " + JSON.stringify(squadPrev));
  ok("...with last season's window", new RegExp(`Window The ${prev} school season`).test(await panelText(dos.page)));
  await dos.page.selectOption('[data-testid="season-bars-season"]', cur).catch(() => {});

  await dos.page.selectOption('[data-testid="season-bars-player"]', SP).catch(() => {});
  const spBars = expectPlayer(SP, "runs");
  ok(`Split Allrounder: one bar a season, oldest first (${prev}, ${cur}), each the read's runs`,
     spBars.length === 2 && await barsAre(dos.page, spBars), JSON.stringify(await barsNow(dos.page)) + " vs " + JSON.stringify(spBars));
  pt = await panelText(dos.page);
  ok("...One player, the seasons shown as the window, the current season named",
     /Scope One player: Split Allrounder/.test(pt) && new RegExp(`Window ${prev} to ${cur} school seasons`).test(pt) && /this season/.test(pt), pt.slice(0, 400));
  await dos.page.selectOption('[data-testid="season-bars-player"]', LB).catch(() => {});
  const lbRuns = expectPlayer(LB, "runs");
  ok("Leading Bowler never batted: his run bar is 'did not bat', not a bar of nought",
     await barsAre(dos.page, lbRuns) && lbRuns.every((b) => b.value === "") && /did not bat/.test(await panelText(dos.page)),
     JSON.stringify(await barsNow(dos.page)) + " vs " + JSON.stringify(lbRuns));
  await dos.page.locator('[data-testid="season-bars-wkts"]').click({ timeout: WAIT }).catch(() => {});
  const lbWkts = expectPlayer(LB, "wkts");
  ok("...and his wickets are the read's", await barsAre(dos.page, lbWkts) && lbWkts.some((b) => b.value === "8"), JSON.stringify(await barsNow(dos.page)) + " vs " + JSON.stringify(lbWkts));
  await dos.page.locator('[data-testid="season-bars-runs"]').click({ timeout: WAIT }).catch(() => {});

  const boxes = await Promise.all(["season-bars-runs", "season-bars-wkts", "season-bars-player"].map((id) => dos.page.locator(`[data-testid="${id}"]`).boundingBox()));
  ok("the controls are at least 44px tall", boxes.every((b) => b && b.height >= 43.99), JSON.stringify(boxes));
  const small = await dos.page.evaluate(() => [...document.querySelectorAll('[data-testid="season-bars-panel"] *')]
    .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
    .map((e) => ({ t: e.textContent.trim().slice(0, 30), px: parseFloat(getComputedStyle(e).fontSize) })).filter((x) => x.px < 12));
  ok("nothing in the panel is under 12px", small.length === 0, JSON.stringify(small));

  // A side the director cannot see a season row of: the 10XI star is on his own side, and says so.
  await dos.page.locator('[data-testid="analytics-team-10XI"]').click({ timeout: WAIT }).catch(() => {});
  const otPlayer = expectPlayer(OT, "runs");
  ok("Switching side lets go of the player picked: 10XI shows its one player's seasons", await barsAre(dos.page, otPlayer), JSON.stringify(await barsNow(dos.page)) + " vs " + JSON.stringify(otPlayer));
  ok("...said as the one player the read shows of this side", /one player of this side/.test(await panelText(dos.page)));

  ok("no console errors on the director of sport's session", dos.errors.length === 0, dos.errors.join(" | "));
  await dos.ctx.close().catch(() => {});

  // CI once saw exactly this: `career FAILED net::ERR_ABORTED` at the client's
  // ten seconds. Five empty lists would say nobody scored; the tab must say
  // the figures did not arrive, and offer to ask again.
  group("A career read that fails is said, with a Retry — never drawn as empty lists");
  const bad = await open();
  let failing = true;
  await bad.page.route(/\/api\/read\/career(\?.*)?$/, (route) => (failing ? route.abort("timedout") : route.continue()));
  ok("signs in as the director of sport", await signIn(bad.page, /sarah@example\.invalid|Director/));
  ok("Leagues opens", await nav(bad.page, /Leagues/));
  ok("the Awards tab is offered", await press(bad.page, /^Awards$/i));
  ok(`this season still ranks: it is career_by_season's (${cur})`, await settled(bad.page, cur, [TS], [LS]));
  await bad.page.selectOption('[data-testid="awards-season-select"]', "all");
  const said = await until(bad.page, () => !!document.querySelector('[data-testid="awards-error"]'));
  ok("every season, whose read failed, says the figures could not be loaded", said,
     (await bad.page.locator('[data-testid="season-awards"]').innerText().catch(() => "")).slice(0, 300));
  const errText = said ? await bad.page.locator('[data-testid="awards-error"]').innerText() : "";
  ok("...in plain words", /could not be loaded/i.test(errText) && /not a season in which nobody scored/i.test(errText), errText);
  ok("...and draws no list at all", await bad.page.locator('[data-testid="awards-run-scorers"]').count() === 0);
  const retry = bad.page.locator('[data-testid="awards-retry"]');
  const box = said ? await retry.boundingBox() : null;
  ok("a Retry button, at least 44px tall and wide", !!box && box.height >= 43.99 && box.width >= 43.99, JSON.stringify(box));
  failing = false;
  if (said) await retry.click();
  const back = await settled(bad.page, "all", [LS, TS, OT]);
  ok("Retry reads again, and the lists arrive", back, bad.reads.filter((r) => /^career\b/.test(r)).join("; "));
  ok("...and the error is gone", back && await bad.page.locator('[data-testid="awards-error"]').count() === 0);
  await bad.ctx.close().catch(() => {});

  // RECOGNITION R4 (db/140; RECOGNITION_design.md D3, D6, §7): a boy's
  // Recognition card on Profiles says where each milestone came from, in
  // words beside its mark; a withdrawn honour reaches the school's deciders
  // with its date and never its reason, and has left the side's coach's.
  group("Profiles: where each milestone came from; a withdrawn honour to the deciders only (R4)");
  {
    const WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";
    const season = (await q(`select id from season where level = 'school' and label = '2026'`))[0].id;
    const hw = (await q(`insert into honour (player_id, kind, season_id) values ($1, 'half_colours', $2) returning id`, [WHITFIELD, season]))[0].id;
    await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'the walk: awarded in error' where id = $1`, [hw]);
    const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const [ty, tm, td] = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date()).split("-").map(Number);
    const DMY = `${td} ${MON3[tm - 1]} ${ty}`;
    // Profiles → one boy, waiting on his own card's words (`mark`), not on a
    // card being there: the last boy's stays drawn until the read answers.
    const profile = async (page, id, mark) => {
      await (await destLocator(page, "profiles")).click({ timeout: WAIT }).catch(() => {});
      await page.locator(`[data-testid="roster-player-${id}"]`).first().click({ timeout: WAIT }).catch(() => {});
      return until(page, (m) => new RegExp(m).test(document.querySelector('[data-testid="profile-part-honours"]')?.innerText ?? ""), mark);
    };
    const chips = (page) => page.$$eval('[data-testid="passport-milestone"], [data-testid="passport-honour"], [data-testid="passport-honour-withdrawn"]',
      (els) => els.map((e) => ({ id: e.getAttribute("data-testid"), text: e.innerText.replace(/\s+/g, " ").trim(),
                                 px: parseFloat(getComputedStyle(e).fontSize) })));

    const d = await open();
    ok("the director of sport signs in", await signIn(d.page, /sarah@example\.invalid|Director/));
    ok("...and opens Top Scorer's profile", await profile(d.page, TS, "First hundred \\(118\\)"));
    const ts = await chips(d.page);
    ok("his hundred says the scorer has not confirmed it, in words under an open star",
       ts.some((c) => c.id === "passport-milestone" && /First hundred \(118\)/.test(c.text)) && /not yet confirmed/.test(await d.page.locator('[data-testid="passport-milestone-source"]').innerText().catch(() => ""))
       && await d.page.locator('[data-testid="passport-milestones"] [data-sealed="false"]').count() >= 1, JSON.stringify(ts));
    ok("...nothing on the card under 12px", ts.every((c) => c.px >= 12), JSON.stringify(ts.map((c) => c.px)));
    ok("...and opens Whitfield's", await profile(d.page, WHITFIELD, "Full colours"));
    const wd = await chips(d.page);
    ok("the director reads his withdrawn half colours, with its date", wd.some((c) => c.id === "passport-honour-withdrawn" && c.text.includes(`Half colours 2026 · withdrawn ${DMY}`)), JSON.stringify(wd));
    ok("...and never its reason", !wd.some((c) => /awarded in error|the walk/i.test(c.text)));
    ok("no console errors on the director's session", d.errors.length === 0, d.errors.join(" | "));
    await d.ctx.close().catch(() => {});

    const c = await open();
    ok("the 1XI coach signs in", await signIn(c.page, /coach@example\.invalid|Coach/));
    ok("...and opens Whitfield's profile", await profile(c.page, WHITFIELD, "Full colours"));
    const cw = await chips(c.page);
    ok("the coach's card has his colours and no withdrawn honour (D3)", cw.some((x) => x.id === "passport-honour" && /Full colours/.test(x.text))
       && !cw.some((x) => x.id === "passport-honour-withdrawn" || /withdrawn/.test(x.text)), JSON.stringify(cw));
    ok("no console errors on the coach's session", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close().catch(() => {});
  }

  // RECOGNITION R9 (db/143): the school record boards, from a browser. Two
  // 1st XI matches today, each with a result and both innings sealed, each
  // finished as the scorer's finish sets it: Records Batter's 12, then R
  // Pillay's 14*, which takes the record. The director reads the full board
  // (with this season's ordered list, staff only); R Pillay reads his side's
  // board on his Matches screen as a pavilion board shows it, and no list.
  group("Record boards: the director reads the full board, the pupil the chronology");
  {
    const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
    const [{ id: rb }] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                                  values ($1, '1XI', 'Records Batter', 1438, 'batter', current_date - interval '16 years') returning id`, [HIL]);
    const [{ id: lg }] = await q(`insert into competition (school_id, name, comp_type, format, level)
                                  values ($1, 'Records Browser League', 'league', 'T20', 'school') returning id`, [HIL]);
    await q(`insert into competition_entrant (competition_id, school_id, team_code, display_name) values ($1, $2, '1XI', 'Hilton 1st XI')`, [lg, HIL]);
    let rseq = 0;
    const rev = (m, inn, kind, { t = null, v = null, s = null, payload = {} } = {}) => {
      rseq += 1;
      return q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key,
                                       client_seq, client_ts, kind, ball_type, value, dismissal, striker_id, payload)
                values ($1, $2, $3, 1, $4, $5, 'browser-records', $6, $3, now(), $7, $8, $9, $10, $11, $12)`,
               [m, HIL, rseq, inn, su, `browser-records-${m}-${rseq}`, kind, t, v, t === "W" ? "bowled" : null, s, payload]);
    };
    const sealR = async (m, inn, reason) => {
      const [c] = await q(`select coalesce(sum(value), 0)::int runs, (count(*) filter (where ball_type = 'W'))::int wickets, count(*)::int balls
                             from ball_event_live where match_id = $1 and innings = $2 and kind = 'ball'`, [m, inn]);
      await rev(m, inn, "innings_end", { payload: { reason, confirmed: c } });
    };
    const sq = Array.from({ length: 11 }, (_, i) => ({ id: `br-${i + 1}`, name: `BR ${i + 1}` }));
    const recMatch = async (opponent, hoursAgo, striker, balls) => {
      const [{ id }] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status, competition_id)
                                values ($1, '1XI', $2, now() - ($3 || ' hours')::interval, 'cricket', 'T20', 20, 'live', $4) returning id`,
                               [HIL, opponent, String(hoursAgoThisSeason(hoursAgo, 3)), lg]);
      await rev(id, 0, "innings_start", { payload: { battingTeam: "1XI", bowlingTeam: opponent, squad: sq, overs: 20 } });
      for (const v of balls) await rev(id, 0, "ball", { t: "run", v, s: striker });
      await sealR(id, 0, "declared");
      await rev(id, 1, "innings_start", { payload: { battingTeam: opponent, bowlingTeam: "1XI", squad: sq, overs: 20 } });
      for (let i = 0; i < 10; i++) await rev(id, 1, "ball", { t: "W", v: 0 });
      await sealR(id, 1, "all_out");
      await q(`update match set status = 'complete' where id = $1`, [id]);
      return id;
    };
    await recMatch("Records DHS", 3, rb, [6, 6]);                 // 12
    await recMatch("Records Kearsney", 1, PILLAY, [6, 6, 2]);     // 14*
    const [note] = await q(`select title, recipient_id from notification where title like 'School record%' and team_code = '1XI'`);
    ok("finishing the second match noticed the record to the side, to nobody alone",
       note?.title === "School record · Highest innings 1XI T20: 14* R Pillay" && note.recipient_id === null, JSON.stringify(note));

    const st = await open();
    ok("the director of sport signs in", await signIn(st.page, /sarah@example\.invalid|Director/));
    ok("Leagues opens", await nav(st.page, /Leagues/));
    await st.page.locator('[data-testid="league-tab-records"]').click({ timeout: WAIT }).catch(() => {});
    ok("the Records tab opens", await until(st.page, () => !!document.querySelector('[data-testid="league-records"]')));
    await st.page.selectOption('[data-testid="records-team-select"]', "1XI").catch(() => {});
    const drawn = await until(st.page, () => /Holder/.test(document.querySelector('[data-testid="staff-records"]')?.innerText ?? ""));
    const said = drawn ? (await st.page.locator('[data-testid="staff-records"]').innerText()).replace(/\s+/g, " ") : "";
    ok("the 1st XI's board: R Pillay's 14* holds it, the 12 before it", drawn
       && /Highest innings · 1XI · T20 · School Records/.test(said) && /Holder · 14\* R Pillay v Records Kearsney/.test(said)
       && /Formerly 12\* Records Batter v Records DHS/.test(said), said.slice(0, 500));
    ok("...with its coverage said", /In verified SCRBRD matches since \w{3} \d{4}\. Earlier matches are not counted\./.test(said));
    ok("...and, for staff, this season's list, labelled as theirs", /This season · ordered by highest innings · staff only/.test(said)
       && await st.page.locator('[data-testid="staff-records-season-line"]').count() >= 2);
    ok("...a rate board says it is off, in words", /Off until the school publishes a minimum/.test(said));
    const sel = await st.page.locator('[data-testid="records-team-select"]').boundingBox();
    ok("the side picker is at least 44px tall", !!sel && sel.height >= 43.99, JSON.stringify(sel));
    const tinyText = await st.page.evaluate(() => [...document.querySelectorAll('[data-testid="staff-records"] *')]
      .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      .map((e) => ({ t: e.textContent.trim().slice(0, 30), px: parseFloat(getComputedStyle(e).fontSize) })).filter((x) => x.px < 12));
    ok("nothing on the board is under 12px", tinyText.length === 0, JSON.stringify(tinyText));
    ok("no console errors on the director's records", st.errors.length === 0, st.errors.join(" | "));
    await st.ctx.close().catch(() => {});

    const pu = await open();
    const pupilIn = await press(pu.page, /pillay@example\.invalid/) && await press(pu.page, /^Sign In$/)
      && await until(pu.page, () => !!document.querySelector('[data-testid="persona-bar"]'));
    ok("R Pillay signs in to his own app", pupilIn);
    await pu.page.locator('[data-testid="mnav-mymatches"], [data-testid="nav-mymatches"]').first().click({ timeout: WAIT }).catch(() => {});
    const seen = await until(pu.page, () => /Holder/.test(document.querySelector('[data-testid="pupil-records"]')?.innerText ?? ""));
    const his = seen ? (await pu.page.locator('[data-testid="pupil-records"]').innerText()).replace(/\s+/g, " ") : "";
    ok("his Matches screen shows his side's board: the holder and the former holder",
       seen && /Holder · 14\* R Pillay/.test(his) && /Formerly 12\* Records Batter/.test(his), his.slice(0, 400));
    ok("...never an ordered list of his side (D23)", !/staff only|This season/.test(his)
       && await pu.page.locator('[data-testid="pupil-records-season"]').count() === 0
       && !/\b(\d+(st|nd|rd|th)|rank(ed)?)\b/i.test(his));
    const filt = pu.page.locator('[data-testid="pupil-records"] button');
    const boxes = await Promise.all((await filt.all()).map((b) => b.boundingBox()));
    ok("...any control on it is at least 44px", boxes.every((b) => !b || b.height >= 43.99), JSON.stringify(boxes));
    ok("no console errors on the pupil's records", pu.errors.length === 0, pu.errors.join(" | "));
    await pu.ctx.close().catch(() => {});
  }
} catch (e) {
  ok(`the browser awards walk threw: ${e.message?.slice(0, 200)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 10).join("\n"));
} finally {
  await pool.end().catch(() => {});
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill("SIGTERM");
}

if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER SEASON AWARDS SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
