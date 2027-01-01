#!/usr/bin/env node
/**
 * The four scoring rules the product owner decided on 2026-09-24, asked on
 * the pad (docs/SCORING_RULES.md, "Product decisions, 2026-09-24").
 *
 * Each rule adds a question to the pad, and each question is only worth
 * anything if what the scorer answers reaches the server's log in the shape
 * the fold reads, the server's Laws take it, and the board the scorer is
 * looking at says what the server's own fold of that log says. So every step
 * here taps the real sheet in a real browser against a real API and
 * Postgres, then folds the server's rows (fromRow → deriveInnings, the way
 * every reader folds them) and holds the board to it.
 *
 *   SCRBRD-081  Retired out from the wicket sheet, timed out from the
 *               batting-order sheet: wickets with no ball. The server's rows
 *               are retire events marked W, the ball count does not move and
 *               the bowler takes nothing.
 *   SCRBRD-080  "Chg Bowler" mid-over asks Injury or suspended?, the row
 *               carries it, Law 17.6 bars both men from the next over, and
 *               the scorecard says who took over and why.
 *   SCRBRD-068  The no-ball sheet asks off the bat, or byes / leg byes?; leg
 *               byes are the side's and not the striker's, a run off the bat
 *               is his.
 *   SCRBRD-069  A run out after a completed run asks which end; the survivor
 *               is placed from it and the new batter takes the empty end.
 *   SCRBRD-126  The opening bowler's sheet asks who is keeping wicket; the
 *               wicket sheet credits a stumping to him; "Change keeper" in
 *               the pad menu hands the gloves on mid-over; the server's rows,
 *               its fold and db/68's player_keeping_career agree.
 *
 * And what every one of those reaches beyond the board: the career read
 * (/read/career, the SQL views db/40 brought into line with the fold). Every
 * delivery the pad sends — the no-ball and wicket sheets' included, which
 * used to send none — names its striker, non-striker and bowler, so a no-ball
 * is in the batter's balls faced and, in the second innings where a SCRBRD
 * side bowls, in its bowler's runs conceded; retired out and timed out are in
 * the batters' careers as dismissals.
 *
 * At every step the board, the server's fold and match_live_score (the SQL
 * fold the public score and the handover check read) must say the same.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-pad-laws.mjs
 *   BROWSER_PAD_LAWS_DEBUG=1 node tools/smoke-browser-pad-laws.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { deriveInnings, fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

// The pad opens 30 minutes before the match (db/253), and the seed's are days ahead.
await padOpensOn("77777777-0000-0000-0000-000000000002");

const WEB_PORT = port(5317);
const API_PORT = port(8817);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DEBUG = !!process.env.BROWSER_PAD_LAWS_DEBUG;
const MATCH = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse: nothing scored in the seed
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-pad-laws-secret",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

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
const dbq = async (text, params) => (await pool.query(text, params)).rows;

/** The server's log for this match, folded the way every reader folds it. */
async function serverLog(innings = 0) {
  const rows = await dbq(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [MATCH]);
  const evs = rows.map(fromRow).filter((e) => (e.innings ?? 0) === innings);
  return { rows: rows.filter((r) => (r.innings ?? 0) === innings), evs, inn: deriveInnings(evs) };
}

/** /read/career, as the 1XI coach reads it, by player id. Figures as numbers. */
let coachToken = null;
async function careerRead() {
  coachToken ??= (await (await fetch(`${API}/api/auth/dev-login`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "coach@example.invalid", deviceId: "pad-laws-coach" }) })).json())?.token;
  const r = await fetch(`${API}/api/read/career`, { headers: { authorization: `Bearer ${coachToken}` } });
  const rows = (await r.json())?.rows ?? [];
  const num = (x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v]));
  return Object.fromEntries(rows.map((x) => [x.player_id, num(x)]));
}
/** What moved in one player's career between two reads (a missing row is zeros). */
const moved = (a, b, id, k) => (b[id]?.[k] ?? 0) - (a[id]?.[k] ?? 0);

const browser = await chromium.launch({ ...launchOptions() });
const ctx = await browser.newContext();
await offline(ctx);
const page = await ctx.newPage();
watchReads(page);
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() !== "error") return;
  const t = m.text();
  if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
});

const text = () => page.$eval("body", (el) => el.innerText);
const click = async (re, ms = 3000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
const tid = (id) => page.locator(`[data-testid="${id}"]`);
const tap = async (id, ms = 4000) => { await tid(id).first().click({ timeout: ms }); await page.waitForTimeout(350); };

/** The pad's board, as the screen reader hears it: "11 for 0, 1.2 overs". */
const board = async () => ((await page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / })
  .first().textContent().catch(() => "")) || "").trim();
const boardOf = (inn) => `${inn.runs} for ${inn.wickets}, ${Math.floor(inn.balls / 6)}.${inn.balls % 6} overs`;

/** The pad's own prompts, answered: a bowler, the next batter, the openers. */
const clearBlockers = async () => {
  for (let i = 0; i < 10; i++) {
    const bowlers = page.locator("button:not([disabled])", { hasText: /\bBOWL\b/ });
    if (await bowlers.count()) { try { await bowlers.first().click({ timeout: 1500 }); } catch {} await page.waitForTimeout(500); continue; }
    const next = page.locator("button:not([disabled])", { hasText: /Next\s*$/i });
    if (await next.count()) { try { await next.first().click({ timeout: 1500 }); } catch (e) { if (DEBUG) console.log("[debug] NEXT click:", e.message.split("\n")[0]); } await page.waitForTimeout(500); continue; }
    const body = await text();
    if (/Opening Bowler|Over \d+ Complete/i.test(body)) {
      const field = page.locator("input[placeholder*='name' i], input[placeholder*='Search bowler' i]").last();
      if (await field.count()) {
        try {
          await field.fill("A Nel");
          await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 1500 });
        } catch { /* next pass */ }
        await page.waitForTimeout(600);
        continue;
      }
    }
    return;
  }
};
/** Until the pad says nothing is missing: its own fix button, then the sheet it opens. */
const makeReady = async () => {
  for (let i = 0; i < 6; i++) {
    await clearBlockers();
    // The blocked panel hides while a sheet is open, so "no fix button" is
    // only "ready" once the board says nothing is missing.
    if (!/Can't score yet/i.test(await text()) && !(await tid("scoring-blocked-fix").count())) {
      if (!/Batting Order|Opening Bowler|Over \d+ Complete/i.test(await text())) return true;
      continue;
    }
    const fix = tid("scoring-blocked-fix");
    if (DEBUG) console.log(`[debug] makeReady pass ${i}: fix buttons ${await fix.count()}`);
    try { await fix.first().click({ timeout: 2000 }); } catch { /* next pass */ }
    await page.waitForTimeout(700);
  }
  return false;
};
/** Let the outbox send and the server answer. */
const settle = async () => { await page.waitForTimeout(2500); };
const agree = async (label, innings = 0) => {
  await settle();
  const s = await serverLog(innings);
  const b = await board();
  ok(`${label}: the board and the server's fold agree (${b})`, b === boardOf(s.inn), `board ${b} / server ${boardOf(s.inn)}`);
  // ...and the SQL fold the public score and the handover check read
  // (match_live_score: a wicket is ball_type 'W', a ball is kind 'ball').
  const [live] = await dbq(`select runs::int, wickets::int, legal_balls::int from match_live_score
                             where match_id = $1 and innings = $2`, [MATCH, innings]);
  ok(`${label}: ...and so does match_live_score`,
     live?.runs === s.inn.runs && live?.wickets === s.inn.wickets && live?.legal_balls === s.inn.balls,
     `${JSON.stringify(live)} / ${boardOf(s.inn)}`);
  return s;
};

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  // SCRBRD-067: the pad opens a live fixture's first innings from the toss.
  await dbq(`insert into match_toss (match_id, school_id, won_by, decision)
             select id, school_id, 'home', 'bat' from match where id = $1
             on conflict (match_id) do nothing`, [MATCH]);

  // Every career before a ball is bowled: what moves is this walk's.
  const careerAt = await careerRead();
  ok("the coach reads the career figures before a ball is bowled", Object.keys(careerAt).length > 0);

  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });

  group("Opening the pad on a real fixture");
  await click(/Get Started|Log In/, 5000);
  await page.waitForTimeout(600);
  await click(/Scorer/, 4000);
  await click(/^Sign In$/, 5000);
  await afterReads(page, 2200);
  ok("a seeded scorer gets in", (await page.locator('[data-testid="os-main"]').count()) > 0);
  await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
  await afterReads(page, 1200);
  // Wait for the fixtures read to answer, rather than a fixed 1.2 s: on a
  // loaded runner the list had not drawn yet and the walk judged an empty
  // screen. The check below still finds the one card and judges it as before.
  await page.waitForFunction(() => [...document.querySelectorAll("button")]
    .some((b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "")), null, { timeout: 15000 }).catch(() => {});
  const opened = await page.evaluate(() => {
    const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
    for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
      let card = b;
      while (card.parentElement && card.getAttribute("role") !== "listitem" && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
      if (/Michaelhouse/i.test(card.textContent || "")) { b.click(); return true; }
    }
    return false;
  });
  ok("the 1XI fixture offers the scorer", opened);
  await page.waitForTimeout(2500);
  await clearBlockers();
  if (!(await page.locator('[data-testid="basic-pad"]').count())) { await page.locator('[data-testid="pad-menu"]').click({ timeout: 2500 }).catch(() => {}); await page.locator('[data-testid="pad-basic-scoring"]').click({ timeout: 2500 }).catch(() => {}); }
  await page.waitForTimeout(400);
  ok("the scorer opens on the pad", /\bDOT\b/i.test(await text()));

  ok("the openers and the bowler are named on the pad's own sheets", await makeReady());
  if (DEBUG) console.log("[debug] pad before the first ball:\n" + (await text()).slice(0, 1500));
  await click(/^1$/); await click(/^2$/);
  const start = await agree("two balls in");
  ok("...and the server has them", start.inn.balls === 2 && start.inn.runs === 3, boardOf(start.inn));

  // ── SCRBRD-081 ───────────────────────────────────────────────
  group("SCRBRD-081: retired out, from the wicket sheet — a wicket with no ball");
  const nonStriker = start.inn.nonStriker;
  await click(/Wicket/, 2500);
  await tap("wicket-mode-retired_out");
  ok("the sheet asks who is out", await tid("wicket-who-nonstriker").count() === 1);
  await tap("wicket-who-nonstriker");
  await tap("wicket-confirm");
  await page.waitForTimeout(600);
  ok("...and the batting-order sheet asks for the next man", /Available to Bat/i.test(await text()));
  const ro = await agree("after retired out");
  const roRow = ro.rows.find((r) => r.kind === "retire");
  ok("the server stored a retire marked W, not a ball",
     roRow?.ball_type === "W" && roRow?.dismissal === "retired_out" && roRow?.payload?.batter === nonStriker, JSON.stringify(roRow));
  ok("...a wicket, with the ball count and the bowler's figures where they were",
     ro.inn.wickets === 1 && ro.inn.balls === 2 && ro.inn.bowlers.every((b) => b.wickets === 0 && b.balls === 2));
  ok("...his end empty, the striker still in", ro.inn.striker === start.inn.striker && ro.inn.nonStriker === null);

  // Timed out is the batter due in at that empty end (Law 40). The squad
  // has five, so four wickets end the innings: this walk spends two here.
  group("SCRBRD-081: timed out, from the batting-order sheet");
  ok("with an end empty, the sheet offers timed out", await tid("timed-out-toggle").count() === 1);
  await tap("timed-out-toggle");
  ok("...and asks who", /Who was timed out/i.test(await text()));
  const due = await page.locator("button:not([disabled])", { hasText: /Next\s*$/i }).first().innerText().catch(() => "");
  await page.locator("button:not([disabled])", { hasText: /Next\s*$/i }).first().click({ timeout: 3000 });
  await page.waitForTimeout(600);
  ok("the sheet stays open for the batter who does come in", /Available to Bat/i.test(await text()));
  await clearBlockers();
  const to = await agree("after timed out");
  const toRow = to.rows.filter((r) => r.kind === "retire").at(-1);
  ok("the server stored timed out the same way", toRow?.ball_type === "W" && toRow?.dismissal === "timed_out", JSON.stringify(toRow));
  ok("...two wickets on two balls, neither of them a ball",
     to.inn.wickets === 2 && to.inn.balls === 2 && to.inn.nonBallWickets.length === 2);
  ok(`...the man timed out is on the card (${due.split("\n")[1] ?? due})`,
     to.inn.batsmen.some((b) => b.dismissal === "timed out" && b.balls === 0));
  ok("...and neither is the bowler's", to.inn.bowlers.reduce((a, b) => a + b.wickets, 0) === 0);
  ok("the next batter took the empty end, the striker still in",
     to.inn.striker === start.inn.striker && to.inn.nonStriker != null && to.inn.nonStriker !== nonStriker);

  // ── SCRBRD-080 ───────────────────────────────────────────────
  group("SCRBRD-080: a bowler replaced mid-over — the pad asks why");
  await makeReady();
  await tap("pad-menu");   // pro mode is in the pad menu since step 2 of the redesign
  await click(/PRO MODE/i, 3000);
  await page.waitForTimeout(500);
  ok("the over is under way", to.inn.balls % 6 !== 0);
  ok("the pro pad offers a change of bowler", (await tap("pad-more"), await click(/Chg Bowler/, 3000)));
  await page.waitForTimeout(400);
  ok("the sheet asks: injury or suspended?", await tid("bowler-change-reason").count() === 1 && /Injury or suspended/i.test(await text()));
  const goBtn = page.locator("button", { hasText: /^Go$/ }).first();
  const bowlerField = page.locator("input[aria-label='Bowler name']").first();
  await bowlerField.fill("B Zulu");
  ok("...and offers nobody until it is answered", await goBtn.isDisabled());
  await tap("bowler-change-injury");
  ok("...then the replacement may be named", !(await goBtn.isDisabled()));
  await goBtn.click({ timeout: 3000 });
  await page.waitForTimeout(500);
  await tid("pad-menu").click({ timeout: 3000 }); await tid("pad-pro-mode").click({ timeout: 3000 }); await page.waitForTimeout(300);
  const ch = await agree("after the change");
  const bowlerRow = ch.rows.filter((r) => r.kind === "bowler").at(-1);
  ok("the server stored the change with its reason",
     bowlerRow?.payload?.bowler === "B Zulu" && bowlerRow?.payload?.reason === "injury", JSON.stringify(bowlerRow?.payload));
  ok("...and its fold says who took over, when, and why",
     ch.inn.bowlerChanges.length === 1 && ch.inn.bowlerChanges[0].to === "B Zulu" && ch.inn.bowlerChanges[0].from === "A Nel"
     && ch.inn.bowlerChanges[0].reason === "injury" && ch.inn.bowler === "B Zulu");
  // B Zulu finishes the over.
  for (let b = ch.inn.balls % 6; b < 6; b++) await click(/^·/, 2000);
  await page.waitForTimeout(600);
  ok("the over ends and the pad asks for the next bowler", /Over \d+ Complete/i.test(await text()));
  const nextField = page.locator("input[aria-label='Bowler name']").first();
  await nextField.fill("B Zulu");
  ok("...not the man who finished the last one (Law 17.6, parts of two overs running)", await page.locator("button", { hasText: /^Go$/ }).first().isDisabled());
  await nextField.fill("A Nel");
  ok("...nor the man he replaced", await page.locator("button", { hasText: /^Go$/ }).first().isDisabled());
  await nextField.fill("C Mthembu");
  await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 3000 });
  await page.waitForTimeout(500);
  const over2 = await agree("over two begins");
  ok("the server took the third bowler", over2.inn.bowler === "C Mthembu" && over2.inn.balls === 6);
  await page.locator("button", { hasText: /^\s*Cards$/ }).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  const cards = await tid("bowler-changes").first().innerText().catch(() => "");
  ok(`the scorecard says it (${cards.trim()})`, /B Zulu took over from A Nel \(injured\)/.test(cards));
  await page.locator("button", { hasText: /^\s*Score$/ }).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(400);

  // ── SCRBRD-068 ───────────────────────────────────────────────
  group("SCRBRD-068: a no-ball — off the bat, or byes / leg byes?");
  await makeReady();
  const nbStriker = over2.inn.striker;
  const runsBefore = over2.inn.batsmen.find((b) => b.id === nbStriker)?.runs ?? 0;
  const ballsBefore = over2.inn.batsmen.find((b) => b.id === nbStriker)?.balls ?? 0;
  // Two taps since SCRBRD-100: No ball, then the runs. Whose the runs are is
  // asked on the same panel, off the bat already chosen, and is written only
  // for runs taken (a no-ball of 0 with "byes" chosen is the plain no-ball).
  await click(/^(NB|No ball)/, 3000);
  await page.waitForTimeout(400);
  ok("the no-ball asks its runs", (await tid("extra-panel").getAttribute("data-kind").catch(() => null)) === "Nb");
  ok("...and whose they are: off the bat, or byes / leg byes, off the bat chosen", await tid("nb-runs-from").count() === 1
     && (await tid("nb-runs-bat").getAttribute("aria-checked")) === "true" && /Leg byes/.test(await tid("nb-runs-from").innerText()));
  await tap("nb-runs-leg_byes");
  await tap("extra-run-2");
  const lb = await agree("after a no-ball and two leg byes");
  const nbRow = lb.rows.filter((r) => r.kind === "ball" && r.ball_type === "Nb").at(-1);
  ok("the server stored the runs completed and whose they were",
     nbRow?.value === 2 && nbRow?.payload?.nbRuns === "leg_byes", JSON.stringify(nbRow && { value: nbRow.value, payload: nbRow.payload }));
  const faced = lb.inn.batsmen.find((b) => b.id === nbStriker);
  ok("...the striker faced it and has none of the two", faced?.runs === runsBefore && faced?.balls === ballsBefore + 1);
  // Law 21.15 (db/52): the no-ball's run is a no-ball extra and the bowler's;
  // the two run are leg byes, and not the bowler's.
  ok("...the side has three: one no-ball extra and two leg byes", lb.inn.runs === over2.inn.runs + 3
     && lb.inn.extras.noBall === over2.inn.extras.noBall + 1 && lb.inn.extras.legBye === over2.inn.extras.legBye + 2);
  const mthembu = (/** @type {any} */ inn) => inn.bowlers.find((/** @type {any} */ b) => b.id === "C Mthembu")?.runs ?? 0;
  ok("...the bowler is charged the no-ball's run only", mthembu(lb.inn) === mthembu(over2.inn) + 1);
  ok("...two run, so the striker kept strike", lb.inn.striker === nbStriker);

  await click(/^(NB|No ball)/, 3000);
  await page.waitForTimeout(400);
  await tap("nb-runs-bat");
  await tap("extra-run-1");
  const hitNb = await agree("after a no-ball hit for one");
  const hitRow = hitNb.rows.filter((r) => r.kind === "ball" && r.ball_type === "Nb").at(-1);
  ok("off the bat is the default, and is not written", hitRow?.value === 1 && !("nbRuns" in (hitRow?.payload ?? {})));
  ok("...the run is the striker's", hitNb.inn.batsmen.find((b) => b.id === nbStriker)?.runs === runsBefore + 1);
  ok("...and one run, so they crossed", hitNb.inn.striker !== nbStriker && hitNb.inn.nonStriker === nbStriker);
  // RECOGNITION R12 (P8): a four or six off the bat all run is said on the
  // panel with one tap; untouched, the panel records as it always did. Asked
  // and cancelled here, so the innings is the one the walk goes on with
  // (the event itself: pad-feel and pro-extras-parity).
  await click(/^(NB|No ball)/, 3000);
  await page.waitForTimeout(400);
  ok("R12: off the bat, the no-ball panel offers \"All run, not a boundary\", off", await tid("nb-not-boundary").count() === 1
     && (await tid("nb-not-boundary").getAttribute("aria-pressed")) === "false");
  await tap("nb-not-boundary");
  ok("...one tap says it, and the four's key says so", (await tid("nb-not-boundary").getAttribute("aria-pressed")) === "true"
     && /not a boundary/.test((await tid("extra-run-4").getAttribute("aria-label")) ?? "")
     && !/not a boundary/.test((await tid("extra-run-3").getAttribute("aria-label")) ?? ""));
  await tap("nb-runs-byes");
  ok("...byes are no batter's boundary: not offered", await tid("nb-not-boundary").count() === 0);
  await tap("extra-cancel");

  // ── SCRBRD-069 ───────────────────────────────────────────────
  group("SCRBRD-069: a run out after a completed run — which end?");
  await makeReady();
  const S = hitNb.inn.striker, N = hitNb.inn.nonStriker;
  await click(/Wicket/, 2500);
  await tap("wicket-mode-run_out");
  await tap("wicket-who-nonstriker");
  // Kameel, 28 Oct 2026 (the Laws audit Q6, F1): asked on every run out —
  // with no run completed the batters may still have crossed.
  ok("with no run completed, it asks the end too (F1)", await tid("wicket-end").count() === 1);
  ok("...and will not confirm until answered", await tid("wicket-confirm").first().isDisabled());
  await tap("wicket-runs-1");
  ok("with one completed, it asks: out at the striker's end or the bowler's end?",
     await tid("wicket-end").count() === 1 && /Out at the striker's end or the bowler's end/i.test(await text()));
  ok("...and will not confirm until answered", await tid("wicket-confirm").first().isDisabled());
  await tap("wicket-end-striker");
  await tap("wicket-confirm");
  await page.waitForTimeout(600);
  ok("the batting-order sheet asks for the next man", /Available to Bat/i.test(await text()));
  await clearBlockers();
  const ro2 = await agree("after the run out");
  const roBall = ro2.rows.filter((r) => r.kind === "ball" && r.ball_type === "W").at(-1);
  ok("the server stored the run, who was out and the end",
     roBall?.value === 1 && roBall?.dismissal === "run_out" && roBall?.payload?.outAt === "striker_end"
     && (roBall?.dismissed_id ?? roBall?.payload?.dismissed) === N, JSON.stringify(roBall && { value: roBall.value, payload: roBall.payload, dismissed: roBall.dismissed_id }));
  ok("...the survivor crossed: he is at the non-striker's end", ro2.inn.nonStriker === S);
  ok("...and the new batter came in at the striker's end, the one left empty",
     ro2.inn.striker != null && ro2.inn.striker !== S && ro2.inn.striker !== N);
  ok("...with the run the striker's", ro2.inn.batsmen.find((b) => b.id === S)?.runs === (hitNb.inn.batsmen.find((b) => b.id === S)?.runs ?? 0) + 1);

  // ── Every delivery names its players; the career read counts them ──
  group("Every delivery names who faced it and who bowled it — the no-ball and wicket sheets' too");
  const ballRows = ro2.rows.filter((r) => r.kind === "ball");
  const named = (r) => (r.striker_id ?? r.payload?.striker) != null && (r.non_striker_id ?? r.payload?.nonStriker) != null
    && (r.bowler_id ?? r.payload?.bowler) != null;
  ok(`every ball the pad sent names the striker, the non-striker and the bowler (${ballRows.filter(named).length} of ${ballRows.length})`,
     ballRows.length > 0 && ballRows.every(named),
     JSON.stringify(ballRows.filter((r) => !named(r)).map((r) => ({ seq: r.seq, type: r.ball_type }))));
  const nbRows = ballRows.filter((r) => r.ball_type === "Nb");
  ok("...both no-balls name the man who faced them, and the bowler",
     nbRows.length === 2 && nbRows.every((r) => r.striker_id === nbStriker && r.payload?.bowler === "C Mthembu"),
     JSON.stringify(nbRows.map((r) => ({ striker: r.striker_id, bowler: r.payload?.bowler }))));
  ok("...and so does the run out", roBall?.striker_id === S && roBall?.non_striker_id === N && roBall?.payload?.bowler === "C Mthembu",
     JSON.stringify(roBall && { striker: roBall.striker_id, nonStriker: roBall.non_striker_id, bowler: roBall.payload?.bowler }));

  const careerMid = await careerRead();
  const facedNb = ro2.inn.batsmen.find((b) => b.id === nbStriker);
  ok(`the career read counts his no-balls as balls faced (+${moved(careerAt, careerMid, nbStriker, "balls_faced")}; the card says ${facedNb?.balls})`,
     facedNb != null && moved(careerAt, careerMid, nbStriker, "balls_faced") === facedNb.balls);
  ok(`...and his runs as the card has them, the leg byes not his (+${moved(careerAt, careerMid, nbStriker, "runs")}; the card says ${facedNb?.runs})`,
     facedNb != null && moved(careerAt, careerMid, nbStriker, "runs") === facedNb.runs);
  ok("...and his run out is his dismissal", moved(careerAt, careerMid, nbStriker, "dismissals") === 1);
  ok("the man retired out has it in his career (a retire marked W, not a ball)",
     moved(careerAt, careerMid, nonStriker, "dismissals") === 1);
  const timedOut = to.inn.batsmen.find((b) => b.dismissal === "timed out");
  ok(`...and the man timed out: a dismissal, and an innings he never faced a ball in (${timedOut?.name})`,
     timedOut != null && moved(careerAt, careerMid, timedOut.id, "dismissals") === 1
     && moved(careerAt, careerMid, timedOut.id, "bat_matches") === 1 && moved(careerAt, careerMid, timedOut.id, "balls_faced") === 0);

  // The first innings' bowlers are the opposition's, typed names SCRBRD holds
  // no row for. In the second, the home side bowls, from its own squad.
  group("The second innings: a no-ball is in a SCRBRD bowler's runs conceded");
  await click(/Wicket/, 2500);
  await tap("wicket-mode-bowled");
  await tap("wicket-confirm");
  await afterReads(page, 800);
  // Nobody named this side: its five are the roster, which is no count of who came (Law 13.4; db/218). All five
  // have been in, so the pad asks, and the innings ends on the scorer's word.
  ok("a fourth wicket, and everyone on the roster of five has been in: the pad asks if that was the last batter",
     (await tid("last-batter-ask").count()) === 1 && (await tid("innings-review").count()) === 0);
  await tap("no-more-batters");
  await tap("no-more-confirm");
  ok("no more batters ends the innings, and the review sheet opens", await tid("innings-review").count() === 1);
  await tid("review-confirm").click({ timeout: 4000 });
  await afterReads(page, 800);
  ok("the scorer starts the second innings from the break sheet", await click(/Start 2nd Innings/, 4000));
  await page.waitForTimeout(800);
  // Michaelhouse has no seeded roster: its batters are typed in. The home
  // side bowls from its own squad, picked from the sheet's list — not typed,
  // which would make him a name SCRBRD holds no row for. (A squad button's
  // text is "James WhitfieldBOWL" to a text match: no word boundary.)
  // SCRBRD-126: the opening bowler's sheet asks who is keeping wicket. The
  // home side fields, so the keeper is one of its squad, by id.
  /** @type {{id: string | null, name: string}[]} */ const keepers = [];
  for (let i = 0, n = 0; i < 10; i++) {
    const body = await text();
    if (DEBUG) console.log(`[debug] second innings, pass ${i}:\n` + body.slice(0, 300));
    const squadBowler = page.locator("button:not([disabled])", { hasText: /BOWL$/ });
    if (/Opening Bowler/i.test(body) && await squadBowler.count()) {
      if (!keepers.length) {
        ok("SCRBRD-126: the opening bowler's sheet asks who is keeping wicket",
           (await tid("keeper-current").innerText().catch(() => "")).trim() === "Who is keeping wicket?" && await tid("keeper-choice").count() === 0);
        await tap("keeper-open");
        const pick = tid("keeper-choice").nth(2);
        keepers.push({ id: await pick.getAttribute("data-id"), name: (await pick.innerText()).trim() });
        await pick.click({ timeout: 3000 });
        await page.waitForTimeout(500);
        ok(`...and names him beside the bowler, marked † (${keepers[0].name})`,
           (await tid("keeper-current").innerText().catch(() => "")).trim() === `${keepers[0].name} †` && await tid("keeper-choice").count() === 0);
      }
      await squadBowler.first().click({ timeout: 3000 });
      await page.waitForTimeout(600);
      continue;
    }
    const nameField = page.locator('input[aria-label="Player name"]');
    if (!(await nameField.count())) break;
    await nameField.fill(`Batter ${++n}`);
    await nameField.press("Enter");
    await page.waitForTimeout(500);
  }
  if (!(await page.locator('[data-testid="basic-pad"]').count())) { await page.locator('[data-testid="pad-menu"]').click({ timeout: 2500 }).catch(() => {}); await page.locator('[data-testid="pad-basic-scoring"]').click({ timeout: 2500 }).catch(() => {}); }
  await page.waitForTimeout(400);
  ok("the pad reopens for the second innings", /\bDOT\b/i.test(await text()));
  const inn2 = await serverLog(1);
  const homeBowler = inn2.inn.bowler;
  ok(`the second innings' bowler is one of the home squad, by id (${homeBowler})`,
     typeof homeBowler === "string" && /^[0-9a-f-]{36}$/.test(homeBowler));
  await click(/^(NB|No ball)/, 3000);
  await page.waitForTimeout(400);
  await tap("nb-runs-bat");
  await tap("extra-run-1");
  const nb2 = await agree("after a no-ball in the second innings", 1);
  const nb2Row = nb2.rows.filter((r) => r.kind === "ball" && r.ball_type === "Nb").at(-1);
  ok("the no-ball names its bowler by id", nb2Row?.bowler_id === homeBowler && named(nb2Row ?? {}),
     JSON.stringify(nb2Row && { bowler: nb2Row.bowler_id, striker: nb2Row.striker_id ?? nb2Row.payload?.striker }));
  const careerEnd = await careerRead();
  const card = nb2.inn.bowlers.find((b) => b.id === homeBowler);
  ok(`the career read charges the bowler the no-ball: +${moved(careerMid, careerEnd, homeBowler, "runs_conceded")} conceded (the card says ${card?.runs}), no legal ball`,
     card?.runs === 2 && moved(careerMid, careerEnd, homeBowler, "runs_conceded") === card.runs
     && moved(careerMid, careerEnd, homeBowler, "balls_bowled") === 0);
  // Two byes off the next no-ball (Law 21.15, db/52): the side's three, the
  // bowler's one — on the card and in the career read alike.
  await click(/^(NB|No ball)/, 3000);
  await page.waitForTimeout(400);
  await tap("nb-runs-byes");
  await tap("extra-run-2");
  const nb3 = await agree("after a no-ball and two byes in the second innings", 1);
  const careerByes = await careerRead();
  const card3 = nb3.inn.bowlers.find((b) => b.id === homeBowler);
  ok(`...two byes off a no-ball are not his: +${moved(careerEnd, careerByes, homeBowler, "runs_conceded")} conceded (the card says ${card3?.runs})`,
     card3?.runs === 3 && moved(careerEnd, careerByes, homeBowler, "runs_conceded") === 1
     && nb3.inn.extras.bye === nb2.inn.extras.bye + 2 && nb3.inn.runs === nb2.inn.runs + 3);

  // ── SCRBRD-126 ───────────────────────────────────────────────
  group("SCRBRD-126: the wicket-keeper — a stumping is his, and the gloves change hands mid-over");
  /** The next batter in, typed: Michaelhouse has no roster. Sent with Go,
   *  not Enter, from before SCRBRD-131: the sheet closes on the keydown and focus goes back to the
   *  Wicket key, which the rest of the key press would then press. */
  const nextBatter = async (/** @type {string} */ name) => {
    const field = page.locator('input[aria-label="Player name"]');
    if (!(await field.count())) return;
    await field.fill(name);
    await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 3000 });
    await page.waitForTimeout(500);
  };
  const K1 = keepers[0] ?? { id: null, name: "" };
  ok(`the server has the keeper, by id, before the first ball (${K1.id})`,
     nb3.rows.some((r) => r.kind === "keeper" && r.payload?.keeper === K1.id) && nb3.inn.keeper === K1.id && /^[0-9a-f-]{36}$/.test(K1.id ?? ""));
  ok("...a row of its own: no ball, no bowler, nothing moved", nb3.rows.filter((r) => r.kind === "keeper").every((r) => r.ball_type == null && r.value == null && r.bowler_id == null));
  // The ball after a no-ball is a free hit, which a stumping does not stand
  // on: a single first.
  await click(/^1$/);
  await page.waitForTimeout(400);
  await click(/Wicket/, 2500);
  await tap("wicket-mode-stumped");
  ok(`the wicket sheet credits a stumping to the keeper (${K1.name})`,
     (await tid("wicket-keeper").innerText().catch(() => "")).includes(`${K1.name}`) && /keeping wicket/.test(await tid("wicket-keeper").innerText()));
  await tap("wicket-confirm");
  await page.waitForTimeout(600);
  await nextBatter("Batter 9");
  const st1 = await agree("after the stumping", 1);
  const st1Row = st1.rows.filter((r) => r.kind === "ball" && r.ball_type === "W").at(-1);
  ok("the server stored the stumping, credited to him", st1Row?.dismissal === "stumped" && st1Row?.payload?.fielder === K1.name,
     JSON.stringify(st1Row && { dismissal: st1Row.dismissal, fielder: st1Row.payload?.fielder }));
  ok("...and its fold gives it to him", st1.inn.keepers.find((k) => k.id === K1.id)?.stumpings === 1, JSON.stringify(st1.inn.keepers));
  // RECOGNITION R12 (P2): the keeper by reference, beside the card's text.
  ok("R12: the stumping names its fielder by reference: the keeper's id", JSON.stringify(st1Row?.payload?.fielders) === JSON.stringify([K1.id]),
     JSON.stringify(st1Row?.payload?.fielders));
  ok("the over is under way", st1.inn.balls % 6 !== 0);
  await makeReady();
  await tap("pad-menu");
  await tap("pad-keeper");
  ok(`"Change keeper" opens, saying who is keeping (${K1.name})`,
     await tid("keeper-sheet").count() === 1 && (await tid("keeper-sheet-now").innerText()).startsWith(`${K1.name} is keeping wicket.`));
  ok("...the keeper now marked † among the squad",
     (await tid("keeper-choice").filter({ hasText: "†" }).allInnerTexts()).map((s) => s.trim()).join() === `${K1.name} †`);
  // Two boys of one name are two (Kameel, 24 Dec 2026): a typed name the side has is asked about, not taken.
  await tid("keeper-typed").fill(K1.name.toUpperCase());
  await tap("keeper-typed-set");
  ok("a typed name the side already has asks who he is, and names no keeper yet",
     await tid("keeper-sheet").count() === 1 && (await tid("the-same-boy").allInnerTexts()).map((s) => s.trim()).join() === `The same ${K1.name}`
     && await tid("a-different-boy").count() === 0 && await tid("somebody-else").count() === 1, (await tid("the-same-boy").allInnerTexts()).join());
  const box = await tid("the-same-boy").first().boundingBox();
  ok("...each answer 44px to tap", (box?.height ?? 0) >= 43.99, JSON.stringify(box));
  await tid("keeper-typed").fill("");
  ok("...and the question goes with the name", await tid("which-of-the-name").count() === 0);
  const pick2 = tid("keeper-choice").nth(3);
  keepers.push({ id: await pick2.getAttribute("data-id"), name: (await pick2.innerText()).trim() });
  const K2 = keepers[1];
  await pick2.click({ timeout: 3000 });
  await page.waitForTimeout(500);
  ok("...and closes on the choice", await tid("keeper-sheet").count() === 0);
  const ch2 = await agree("after the gloves changed hands", 1);
  ok(`the server has the change mid-over (${K2.name}): the bowler bowls on, no change of bowler`,
     ch2.inn.keeper === K2.id && ch2.inn.bowler === st1.inn.bowler && ch2.inn.bowlerChanges.length === st1.inn.bowlerChanges.length
     && ch2.inn.balls === st1.inn.balls);
  await makeReady();
  await click(/Wicket/, 2500);
  await tap("wicket-mode-stumped");
  ok(`the next stumping is the new keeper's (${K2.name})`, (await tid("wicket-keeper").innerText().catch(() => "")).includes(K2.name));
  await tap("wicket-confirm");
  await page.waitForTimeout(600);
  await nextBatter("Batter 10");
  const st2 = await agree("after the second stumping", 1);
  ok("...on the server, and in its fold: one stumping each",
     st2.rows.filter((r) => r.kind === "ball" && r.dismissal === "stumped").at(-1)?.payload?.fielder === K2.name
     && st2.inn.keepers.map((k) => `${k.id}:${k.stumpings}`).join() === `${K1.id}:1,${K2.id}:1`, JSON.stringify(st2.inn.keepers));
  const kc = await dbq(`select player_id, matches::int, innings_kept::int, catches::int, stumpings::int from player_keeping_career
                         where player_id = any($1)`, [[K1.id, K2.id]]);
  const line = (/** @type {string | null} */ id) => { const r = kc.find((x) => x.player_id === id); return r ? `${r.matches}/${r.innings_kept}/${r.catches}/${r.stumpings}` : "none"; };
  ok(`db/68's player_keeping_career agrees: each kept once and stumped one (${line(K1.id)}, ${line(K2.id)})`,
     line(K1.id) === "1/1/0/1" && line(K2.id) === "1/1/0/1");

  // ── SCRBRD-131 item 1 ────────────────────────────────────────
  group("SCRBRD-131: Enter in the batting-order sheet sends the batter in, and presses nothing after");
  // The sheet closes on the keydown and focus goes back to the Wicket key, so
  // the rest of the same key press used to press it: a second wicket sheet.
  await makeReady();
  const wBefore = (await dbq(`select count(*)::int as n from ball_event where match_id = $1 and kind = 'ball' and ball_type = 'W'`, [MATCH]))[0].n;
  await click(/Wicket/, 2500);
  await tap("wicket-confirm");
  await page.waitForTimeout(600);
  const enterField = page.locator('input[aria-label="Player name"]');
  ok("a wicket opens the batting-order sheet, asking for the next batter", await enterField.count() === 1);
  await enterField.fill("Batter 11");
  await enterField.press("Enter");
  await afterReads(page, 900);
  ok("Enter sent the batter in: the sheet is closed", await enterField.count() === 0 && !/Batting Order/i.test(await text()));
  ok("...and the closing Enter did not press the Wicket key again: no second wicket sheet", await tid("wicket-confirm").count() === 0 && await tid("wicket-mode-stumped").count() === 0);
  const en = await agree("after the wicket and Enter", 1);
  const wAfter = (await dbq(`select count(*)::int as n from ball_event where match_id = $1 and kind = 'ball' and ball_type = 'W'`, [MATCH]))[0].n;
  ok(`...and one wicket was recorded, not two (${wBefore} -> ${wAfter})`, wAfter === wBefore + 1 && en.inn.wickets === st2.inn.wickets + 1,
     `${wBefore} -> ${wAfter}; fold ${st2.inn.wickets} -> ${en.inn.wickets}`);

  // ── The Laws audit of 28 Oct 2026: F1 and F5, in the second innings ──
  // (Its batters are typed in: no squad of five to run out of.)
  group("The Laws audit F1: a run out with no run completed, the batters crossed — the end settles who faces");
  /** The next man in: from the squad when one is left, else a typed name. */
  const nextMan = async () => {
    const f = page.locator('input[aria-label="Player name"]');
    if (!(await f.count())) {
      if (/Available to Bat/i.test(await text())) { await clearBlockers(); return true; }
      return false;
    }
    await f.fill(`Audit Batter ${Date.now() % 1000}`);
    await page.locator('[role="dialog"] button:not([disabled])', { hasText: /^Go$/ }).first().click({ timeout: 2000 });
    await page.waitForTimeout(600);
    await clearBlockers();
    return true;
  };
  {
    await makeReady();
    const before = await agree("before the quick single", 1);
    const S1 = before.inn.striker, N1 = before.inn.nonStriker;
    await click(/Wicket/, 2500);
    await tap("wicket-mode-run_out");
    await tap("wicket-who-striker");
    ok("no run completed, and it asks the end", await tid("wicket-end").count() === 1);
    await tap("wicket-end-bowler");
    await tap("wicket-confirm");
    await page.waitForTimeout(600);
    ok("the batting-order sheet asks for the next man", await nextMan(), (await text()).slice(0, 300));
    const q1 = await agree("after the striker run out at the bowler's end", 1);
    const w1 = q1.rows.filter((r) => r.kind === "ball" && r.ball_type === "W").at(-1);
    ok("the server stored no run and the bowler's end", (w1?.value ?? 0) === 0 && w1?.payload?.outAt === "bowler_end", JSON.stringify(w1?.payload));
    ok("...the survivor crossed: he is on strike at the striker's end", q1.inn.striker === N1 && S1 !== N1);
    ok("...and the new batter is at the bowler's end, the one left empty",
       q1.inn.nonStriker != null && q1.inn.nonStriker !== S1 && q1.inn.nonStriker !== N1,
       `striker ${q1.inn.striker} non-striker ${q1.inn.nonStriker} (S1 ${S1}, N1 ${N1}); ${(await text()).slice(0, 200)}`);
  }
  group("The Laws audit F5: run out going for a second bye — the bye is a bye");
  {
    await makeReady();
    const before = await agree("before the bye", 1);
    const S2 = before.inn.striker;
    const strikerRuns = before.inn.batsmen.find((b) => b.id === S2)?.runs ?? 0;
    await click(/Wicket/, 2500);
    await tap("wicket-mode-run_out");
    await tap("wicket-who-nonstriker");
    await tap("wicket-runs-1");
    ok("one run completed: it asks whose", await tid("wicket-runs-from").count() === 1);
    await tap("wicket-runs-from-byes");
    await tap("wicket-end-striker");
    await tap("wicket-confirm");
    await page.waitForTimeout(600);
    await nextMan();
    const q2 = await agree("after the run out going for a second bye", 1);
    const w2 = q2.rows.filter((r) => r.kind === "ball" && r.ball_type === "W").at(-1);
    ok("the server stored the bye: one run, nbRuns byes", w2?.value === 1 && w2?.payload?.nbRuns === "byes", JSON.stringify(w2?.payload));
    ok("...one bye in the extras, and none of it the striker's",
       q2.inn.extras.bye === before.inn.extras.bye + 1 && q2.inn.batsmen.find((b) => b.id === S2)?.runs === strikerRuns);
  }

  ok("no console errors on the pad", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  ok(`the walk threw: ${e.message?.slice(0, 200)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 8).join("\n"));
} finally {
  await browser.close().catch(() => {});
  web.close();
  api.kill("SIGTERM");
  await pool.end();
}

if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER PAD-LAWS SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
