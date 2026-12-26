#!/usr/bin/env node
/**
 * The pad's premium feel (SCRBRD-100, "Left, on the pad"), in a real browser
 * against a real API and Postgres, at a phone's 390 × 844.
 *
 *   A  Dot and 1 are the biggest run keys, the lowest, next to the strip —
 *      on Basic Scoring and the three-phase outcome — and no key moves from
 *      one ball to the next.
 *   B  Every extra is two taps, its kind then its runs, with the likely runs
 *      marked and focused: a wide, a wide with runs, no-balls (front foot,
 *      height with leg byes, off the bat), a bye and leg byes; on the
 *      three-phase pad a bye from the idle pad, a wide mid-ball and byes after
 *      a miss. EACH ONE REACHES THE SERVER AS THE EVENT THE PAD ALWAYS SENT:
 *      the stored row, read back through fromRow(), is field for field the
 *      event ball() builds from the old pad's call (apps/web/test/pad-feel
 *      proves the bytes over every combination; this proves the wire). And
 *      the board, the server's fold and the API's live score agree after
 *      each. The strip does not move while the runs are asked.
 *   C  Undo says what it will take back ("Undo: 4 to R Pillay", "Undo: 3 leg
 *      byes"), and mid-ball "Undo: start this ball again"; it takes back
 *      what it said.
 *   D  The new-over prompt lists the likely bowler first — the one who bowled
 *      the over before last — with the last over's bowler unavailable in
 *      words; one tap on him confirms. The new-batter prompt lists the
 *      batting order's next name first; one tap sends him in.
 *   E  A refusal says its likely cause: the pad closed the over, the scorer
 *      closes the new-over prompt (the pad says only that nobody is bowling),
 *      taps a seventh ball, and the pad asks "N balls in this over? … Was one
 *      of them a wide or no-ball?" — no clause numbers.
 *   F  The haptic tick: one 10 ms buzz per recorded ball, none under reduced
 *      motion, none with the pad menu's switch off.
 *   G  Runs first (redesign slice 3; Kameel, question 1): a fixture that
 *      declares nothing opens on one tap a ball, nothing switched, its one
 *      innings_start declaring the quick profile; the heat map and the spider
 *      say "not captured, by design" rather than "No exact placements". A whole over is six taps,
 *      each one row the server stores as the event Basic Scoring always sent
 *      (no shot, no placement, profile quick), folding to the over's total on
 *      the board, the server and the API. The board stays pinned and whole
 *      under the title bar when the page scrolls, and the sync line with it
 *      (slice 22c), waiting and sent, at 390 and 1366; no key moves when its
 *      words change. Pro mode and the menu's
 *      switch still offer the shot and the field, and record nothing by
 *      being opened.
 *   H  Pro mode per fixture (db/170): the 1XI coach ticks "Record every shot
 *      (Pro mode)" on a second fixture's panel; the scorer may not change it,
 *      the route asks full or nothing, and a body that is not an object is a
 *      400. Once the toss is in, the coach's change is refused
 *      (scoring_started). The scorer, from a list loaded before the coach
 *      asked, opens it: the pad reads the request fresh and asks the shot
 *      first, then where it went, its one innings_start declared full. On a
 *      third fixture the coach turns it on while the toss sheet is open, and
 *      the pad declares full when the toss is answered (review S4). The
 *      fixture that asked nothing opened on one tap.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-padfeel.mjs
 *   BROWSER_PADFEEL_DEBUG=1 node tools/smoke-browser-padfeel.mjs
 *   BROWSER_PADFEEL_SHOTS=/some/dir node tools/smoke-browser-padfeel.mjs   keep pictures of the pad, light and dark
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { deriveInnings, fromRow, toRow } from "@scrbrd/scoring";
import { deliveryEvents, didNotTravel, noBallEvent } from "../apps/web/src/scorer/delivery.js";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { openDetails } from "./walk-tabs.mjs";

const WEB_PORT = port(5363);
const API_PORT = port(8863);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DEBUG = !!process.env.BROWSER_PADFEEL_DEBUG;
const SHOTS = process.env.BROWSER_PADFEEL_SHOTS || null;
const MATCH = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse: nothing scored in the seed
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-padfeel-secret",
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
  return { rows, evs, inn: deriveInnings(evs) };
}

/** The live score through the API, as the 1XI coach reads it. */
let coachToken = null;
async function liveScore(innings = 0) {
  coachToken ??= (await (await fetch(`${API}/api/auth/dev-login`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "coach@example.invalid", deviceId: "padfeel-walk-coach" }) })).json())?.token;
  const r = await fetch(`${API}/api/read/live_score?matchId=${MATCH}`, { headers: { authorization: `Bearer ${coachToken}` } });
  const rows = (await r.json().catch(() => ({})))?.rows ?? [];
  const row = rows.find((x) => Number(x.innings) === innings);
  return row ? { runs: Number(row.runs), wickets: Number(row.wickets), balls: Number(row.legal_balls) } : null;
}

const browser = await chromium.launch({ ...launchOptions() });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await offline(ctx);
const errors = [];
/** A page whose errors the walk counts; `page` below is the one the helpers drive. */
const watched = (p) => {
  watchReads(p);
  p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  p.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  return p;
};
let page = watched(await ctx.newPage());

const text = () => page.$eval("body", (el) => el.innerText);
const click = async (re, ms = 3000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
const tid = (id) => page.locator(`[data-testid="${id}"]`);
const tap = async (id, ms = 4000) => { await tid(id).first().click({ timeout: ms }).catch((e) => { throw new Error(`${id}: ${String(e.message).replace(/\n/g, " ").slice(-900)}`); }); await page.waitForTimeout(300); };
const has = async (id) => (await tid(id).count()) > 0;
const attr = async (id, a) => tid(id).first().getAttribute(a).catch(() => null);

/** The pad's board, as the screen reader hears it: "11 for 0, 1.2 overs". */
const board = async () => ((await page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / })
  .first().textContent().catch(() => "")) || "").trim();
const boardOf = (inn) => `${inn.runs} for ${inn.wickets}, ${Math.floor(inn.balls / 6)}.${inn.balls % 6} overs`;

/** Bowlers are typed (Michaelhouse has no seeded roster): the walk names them. */
const nameBowler = async (name) => {
  const field = page.locator("input[aria-label='Bowler name']").first();
  await field.fill(name);
  await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 3000 });
  await page.waitForTimeout(500);
};
/** Until the pad says nothing is missing: its fix button, the openers (Next, twice), A Nel to open the bowling. */
const ready = async () => {
  for (let i = 0; i < 10; i++) {
    const sheet = (await page.locator('[role="dialog"]').count()) > 0;
    const next = page.locator("button:not([disabled])", { hasText: /Next\s*$/i });
    if (sheet && await next.count()) { await next.first().click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(500); continue; }
    if (sheet && /Opening Bowler/i.test(await text())) { await nameBowler("A Nel"); continue; }
    if (!sheet && await has("scoring-blocked-fix")) { await tap("scoring-blocked-fix"); await page.waitForTimeout(400); continue; }
    if (!sheet && !(await has("scoring-blocked"))) return true;
    await page.waitForTimeout(500);
  }
  return false;
};
const settle = async () => { await page.waitForTimeout(2500); };
/** The board, the server's fold and the API's live score say the same. */
const agree = async (label) => {
  await settle();
  const s = await serverLog(0);
  const b = await board();
  const live = await liveScore(0);
  ok(`${label}: the board, the server's fold and the API's live score agree (${b})`,
     b === boardOf(s.inn) && live?.runs === s.inn.runs && live?.wickets === s.inn.wickets && live?.balls === s.inn.balls,
     `board ${b} / server ${boardOf(s.inn)} / api ${JSON.stringify(live)}`);
  return s;
};

/**
 * The event the pad's existing path builds for this extra — the engine's own
 * delivery code (delivery.js: commitBall's events, and the no-ball sheet's
 * confirm, which the old pad reached) given the old pad's call — against the
 * row the server stored, read back through fromRow(). Built by the path, not
 * written out here, so whatever that path emits (a field ball() comes to
 * keep) is expected here too. Every field but the id, the clock, the
 * server's seq and the free-hit flag (the pad's own state;
 * apps/web/test/pad-feel.test.mjs holds it, byte for byte against the pad as
 * it was).
 */
const expected = {
  // commitBall(type, value, shot, null, null, approach): the one-tap wide
  // (runs 0; with runs, the engine's onScore("Wd", n)), Basic Scoring's byes,
  // the outcome phase's byes with their shot. No pro-hub approach here.
  commit: (before, type, value, shot = null, placement = undefined) =>
    deliveryEvents({ curIn: 0, before, freeHit: false, type, value, shot, seg: null, zone: null, approach: null, placement })[0],
  // The no-ball sheet's confirm: whose the runs are only for runs taken.
  noBall: (before, nbType, value, nbRuns) =>
    noBallEvent({ inn: before, nbType, runs: value, nbRuns: value > 0 ? nbRuns : null, selShot: null, selSeg: null }),
};
const same = (want, got) => {
  const w = fromRow(toRow(want));
  const keys = [...new Set([...Object.keys(w), ...Object.keys(got ?? {})])]
    .filter((k) => !["id", "clientTs", "freeHit", "innings", "seq"].includes(k));
  const diff = keys.filter((k) => JSON.stringify(w[k] ?? null) !== JSON.stringify(got?.[k] ?? null))
    .map((k) => `${k}: want ${JSON.stringify(w[k] ?? null)} got ${JSON.stringify(got?.[k] ?? null)}`);
  return { ok: diff.length === 0, diff: diff.join("; ") };
};
/** An extra in two taps, checked on the screen, on the wire and on the board. */
const extra = async (label, kindKey, runsKey, { before, want, setup = null, kind }) => {
  const stripTop = async () => page.evaluate(() => Math.round(document.querySelector('[data-testid="pad-strip"]').getBoundingClientRect().top));
  const top0 = await stripTop();
  await tap(kindKey);
  ok(`${label}: the kind opens its runs (${kind})`, (await attr("extra-panel", "data-kind")) === kind);
  ok(`${label}: ...the strip does not move`, (await stripTop()) === top0);
  if (setup) await setup();
  const rowsBefore = (await serverLog(0)).rows.length;
  await tap(runsKey);
  ok(`${label}: ...and one tap on the runs records it`, !(await has("extra-panel")));
  const s = await agree(label);
  const got = s.evs.at(-1);
  const cmp = same(want(before), got);
  ok(`${label}: the server stored the event the pad always sent`, s.rows.length === rowsBefore + 1 && cmp.ok, cmp.diff);
  return s;
};

const vibes = () => page.evaluate(() => window.__vib?.length ?? -1);

/** Signed in as `who` (the persona's button) on `page`, to Match Centre. */
const signInTo = async (who) => {
  await click(/Get Started|Log In/, 5000);
  await page.waitForTimeout(600);
  await click(who, 4000);
  await click(/^Sign In$/, 5000);
  await page.waitForTimeout(2200);
  await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
  await afterReads(page, 1200);
};
/** The scorer signs in and opens the fixture whose card names `opponent`. */
const openAsScorer = async (opponent) => {
  await signInTo(/Scorer/);
  return page.evaluate((opp) => {
    const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
    for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
      let card = b;
      while (card.parentElement && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
      if ((card.textContent || "").includes(opp)) { b.click(); return true; }
    }
    return false;
  }, opponent);
};
/** A fresh browser context (its own storage, signed out), at the app. */
const freshPage = async (viewport = { width: 1280, height: 800 }) => {
  const c = await browser.newContext({ viewport });
  await offline(c);
  page = watched(await c.newPage());
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
};
/** A dev sign-in's token, for the API's answer to that person. */
const tokenOf = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, deviceId: `padfeel-walk-${email}` }) })).json())?.token;
const askPro = async (token, matchId, captureProfile) => {
  const r = await fetch(`${API}/api/fixtures/${matchId}/capture-profile`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ captureProfile }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await dbq(`insert into match_toss (match_id, school_id, won_by, decision)
             select id, school_id, 'home', 'bat' from match where id = $1 on conflict (match_id) do nothing`, [MATCH]);

  // The haptic tick, counted: a device that can buzz, recorded.
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};
    window.__vib = []; try { Object.defineProperty(navigator, "vibrate", { value: (ms) => { window.__vib.push(ms); return true; }, configurable: true }); } catch {}`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });

  group("Opening the pad on a real fixture, at 390 × 844");
  ok("the 1XI fixture offers the scorer", await openAsScorer("Michaelhouse"));
  await page.waitForTimeout(2500);
  await page.setViewportSize({ width: 390, height: 844 });
  const isReady = await ready();
  // G, first half: runs first. The seed's fixture declares nothing, and the
  // pad opens on one tap a ball without the scorer switching anything.
  ok("the pad is ready: openers in, A Nel to bowl, on one tap a ball without switching anything",
     isReady && (await has("basic-pad")) && !(await has("three-phase-pad")) && !(await has("scoring-blocked")),
     (await text()).slice(0, 400));
  if (!isReady) throw new Error("the pad never became ready");
  {
    // The fixture declares nothing, so its innings_start declares quick: one
    // innings_start, the event and field it has always had, not a second one.
    const s0 = await serverLog(0);
    const starts = s0.rows.filter((r) => r.kind === "innings_start" && (r.innings ?? 0) === 0);
    ok("...and the innings_start declares the quick profile, once, on the event it always was",
       s0.inn.declaredProfile === "quick" && starts.length === 1 && starts[0].capture_profile === "quick",
       JSON.stringify(starts.map((r) => ({ kind: r.kind, capture_profile: r.capture_profile }))));
  }
  if (SHOTS) {
    await mkdir(SHOTS, { recursive: true });
    for (const scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(SHOTS, `pad-390-${scheme}.png`) });
    }
    await page.emulateMedia({ colorScheme: "light" });
  }

  // ── A ────────────────────────────────────────────────────────
  group("A. Dot and 1: the biggest run keys, next to the strip, fixed ball to ball");
  const keys = () => page.evaluate(() => {
    const r = (id) => { const e = document.querySelector(`[data-testid="${id}"]`); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), a: Math.round(b.width * b.height) }; };
    return Object.fromEntries(["run-0", "run-1", "run-2", "run-3", "run-4", "run-6", "key-wicket", "key-dot", "key-undo", "key-wide", "pad-strip"].map((k) => [k, r(k)]));
  });
  const k0 = await keys();
  const runKeys = ["run-2", "run-3", "run-4", "run-6"];
  ok(`dot and 1 are the biggest run keys (${k0["run-0"].w}×${k0["run-0"].h} and ${k0["run-1"].w}×${k0["run-1"].h}; 4 is ${k0["run-4"].w}×${k0["run-4"].h})`,
     runKeys.every((k) => k0["run-0"].a > k0[k].a && k0["run-1"].a > k0[k].a && k0["run-0"].h > k0[k].h));
  const gap = k0["pad-strip"].y - (k0["run-0"].y + k0["run-0"].h);
  // The thumb's half: their centre below the middle of the screen. (Basic
  // Scoring is top-anchored, so on a tall phone there is room below the
  // strip; the keys follow the strip, not the bottom of the glass.)
  const mid = k0["run-0"].y + k0["run-0"].h / 2;
  ok(`...the lowest run keys, just above the strip (${gap}px), in the thumb's half of the screen (centre at ${mid} of 844)`,
     runKeys.every((k) => k0["run-0"].y > k0[k].y) && gap >= 0 && gap <= 16 && mid > 844 / 2, JSON.stringify(k0));
  ok("...every key at least 44 × 44", Object.entries(k0).filter(([k]) => k !== "pad-strip").every(([, b]) => b && b.w >= 43.99 && b.h >= 43.99));
  await tap("run-1");
  await agree("a single");
  ok("the haptic tick: one 10 ms buzz for the ball", JSON.stringify(await page.evaluate(() => window.__vib)) === "[10]");
  // From one ball to the next within the over (the first ball of an over
  // adds the board's row of chips, which moves the whole pad once).
  const kA = await keys();
  await tap("run-0");
  const s1b = await agree("a dot");
  const kB = await keys();
  const movedKeys = Object.keys(kA).filter((k) => JSON.stringify(kA[k]) !== JSON.stringify(kB[k]));
  ok("no key moved from one ball to the next", movedKeys.length === 0, movedKeys.map((k) => `${k} ${JSON.stringify(kA[k])}→${JSON.stringify(kB[k])}`).join("; "));

  // ── B ────────────────────────────────────────────────────────
  group("B. Every extra in two taps: the kind, then the runs — the event it always was");
  let st = s1b;
  await tap("key-wide");
  ok("the wide's runs: 0 is the likely one, marked", (await attr("extra-run-0", "data-likely")) === "true" && /the usual/.test(await attr("extra-run-0", "aria-label") ?? ""));
  ok("...and focused, so one more press takes it", await page.evaluate(() => document.activeElement?.dataset?.testid) === "extra-run-0");
  ok("...Undo while it is asked says so", (await attr("key-undo", "aria-label")) === "Undo: start this ball again");
  await tap("extra-cancel");
  ok("Cancel puts the pad back", !(await has("extra-panel")) && (await has("run-0")));
  st = await extra("a wide", "key-wide", "extra-run-0", { kind: "Wd", before: st.inn, want: (b) => expected.commit(b, "Wd", 0) });
  ok("...one tick per ball", (await vibes()) === 3);
  st = await extra("a wide the batters ran two off", "key-wide", "extra-run-2", { kind: "Wd", before: st.inn, want: (b) => expected.commit(b, "Wd", 2) });
  st = await extra("a front-foot no-ball", "key-noball", "extra-run-0", { kind: "Nb", before: st.inn, want: (b) => expected.noBall(b, "front_foot", 0, null),
    setup: async () => {
      ok("the no-ball asks its type and whose the runs are, each on its commonest answer",
         (await attr("nb-type-front_foot", "aria-checked")) === "true" && (await attr("nb-runs-bat", "aria-checked")) === "true");
      ok("...and its runs from 0, the likely one", (await attr("extra-run-0", "data-likely")) === "true" && (await has("extra-run-6")));
      // Kameel, 28 Oct 2026 (the Laws audit Q2, F12): a front-foot no-ball earns the free hit.
      ok("a front-foot no-ball says the free hit", /Free hit/i.test(await tid("nb-free-hit").innerText().catch(() => "")));
    } });
  st = await extra("a height no-ball, two leg byes", "key-noball", "extra-run-2", { kind: "Nb", before: st.inn, want: (b) => expected.noBall(b, "height", 2, "leg_byes"),
    setup: async () => {
      await tap("nb-type-height");
      ok("a height no-ball says no free hit (only a front-foot one earns it)", !(await has("nb-free-hit")));
      await tap("nb-runs-leg_byes");
    } });
  const striker = st.inn.batsmen.find((b) => b.id === st.inn.striker);
  st = await extra("a no-ball hit for one", "key-noball", "extra-run-1", { kind: "Nb", before: st.inn, want: (b) => expected.noBall(b, "front_foot", 1, null) });
  ok(`...the run off the bat is the striker's (${striker?.name})`, st.inn.batsmen.find((b) => b.id === striker?.id)?.runs === (striker?.runs ?? 0) + 1);
  await tap("key-byes");
  ok("a bye's runs start at 1, the likely one", (await attr("extra-run-1", "data-likely")) === "true" && !(await has("extra-run-0")));
  await tap("key-byes");
  ok("...a second tap on the kind closes them", !(await has("extra-panel")));
  st = await extra("a bye", "key-byes", "extra-run-1", { kind: "B", before: st.inn, want: (b) => expected.commit(b, "B", 1) });
  st = await extra("three leg byes", "key-legbyes", "extra-run-3", { kind: "LB", before: st.inn, want: (b) => expected.commit(b, "LB", 3) });

  // ── C ────────────────────────────────────────────────────────
  group("C. Undo says what it will take back");
  ok(`after three leg byes: "${await attr("key-undo", "aria-label")}"`, (await attr("key-undo", "aria-label")) === "Undo: 3 leg byes"
     && /3 leg byes/.test(await tid("key-undo").innerText()));
  const facing = st.inn.batsmen.find((b) => b.id === st.inn.striker)?.name;
  await tap("run-4");
  const four = await agree("a four");
  const label4 = await attr("key-undo", "aria-label");
  ok(`after a four: "${label4}" — the name the board shows, never an id`, label4 === `Undo: 4 to ${facing}` && !/[0-9a-f]{8}-/.test(label4));
  await tap("key-undo");
  const undone = await agree("the four undone");
  ok("undo took back the four it named", undone.inn.runs === four.inn.runs - 4 && undone.inn.balls === four.inn.balls - 1);
  ok(`...and now names the leg byes again ("${await attr("key-undo", "aria-label")}")`, (await attr("key-undo", "aria-label")) === "Undo: 3 leg byes");

  // ── C2 ───────────────────────────────────────────────────────
  group("C2. A double tap is one ball, and the batters can change ends");
  // The thumb: two finger clicks on one key in the same instant, as a phone sends them.
  const thumbTwice = () => tid("run-1").first().evaluate((el) => {
    for (let k = 0; k < 2; k++) el.dispatchEvent(new PointerEvent("click", { bubbles: true, cancelable: true, pointerType: "touch", detail: 1 }));
  });
  await thumbTwice();
  await page.waitForTimeout(300);
  const single = await agree("a double tap");
  ok("a thumb that lands twice on 1 records one single", single.inn.runs === undone.inn.runs + 1 && single.inn.balls === undone.inn.balls + 1, `${single.inn.runs}/${single.inn.balls}`);
  ok("...and the pad says so", /One ball is recorded/.test(await tid("held-tap").innerText().catch(() => "")));
  await tap("held-tap-count");
  const both = await agree("the second ball said to be real");
  ok("\"It was another ball\" adds it: nothing real is lost", both.inn.runs === undone.inn.runs + 2 && both.inn.balls === undone.inn.balls + 2 && !(await has("held-tap")));
  // The second of them may be the sixth ball: the over's own sheet opens, and is closed to undo.
  if (both.inn.balls % 6 === 0) { await page.keyboard.press("Escape"); await page.waitForTimeout(500); }
  await tap("key-undo"); await tap("key-undo");
  await tap("pad-menu");
  await tap("pad-changed-ends");
  const swapped = await agree("the batters changed ends");
  ok("Batters changed ends puts the other batter on strike, and moves no figure", swapped.inn.striker === undone.inn.nonStriker && swapped.inn.nonStriker === undone.inn.striker
     && swapped.inn.runs === undone.inn.runs && swapped.inn.balls === undone.inn.balls);
  ok("...and undo names it", (await attr("key-undo", "aria-label")) === "Undo: the change of ends", await attr("key-undo", "aria-label"));
  await tap("key-undo");
  ok("...and takes it back", (await agree("the change of ends undone")).inn.striker === undone.inn.striker);

  // ── E ────────────────────────────────────────────────────────
  group("E. A refusal says its likely cause");
  // Legal so far: 1, a dot, the bye, the leg byes. Two dots end the over.
  const vBefore = await vibes();
  for (let i = 0; i < 2; i++) { await tap("run-0"); await page.waitForTimeout(250); }
  const endOver = await agree("the over's last balls");
  ok("two dots, two ticks", (await vibes()) === vBefore + 2);
  ok("the pad closes the over and asks for the next bowler", /Over 1 Complete/i.test(await text()));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  // The interface review (11 Nov 2026): closing the prompt the over's own end
  // opened is not a seventh ball. The pad asked "N balls in this over?" here,
  // of a scorer who had tried to record nothing more.
  ok("closing the over's own prompt: the pad says only that nobody is bowling, and asks about no extra ball",
     /Can't score yet/.test(await tid("scoring-blocked").innerText().catch(() => "")) && !(await has("scoring-blocked-cause")),
     await tid("scoring-blocked").innerText().catch(() => ""));
  const delivered = endOver.inn.ballLog.filter((b) => b.over === 0).length;
  const rowsAt = (await serverLog(0)).rows.length;
  await tap("run-0");
  await page.waitForTimeout(600);
  ok("a seventh ball is not recorded: the tap opens the fix", (await serverLog(0)).rows.length === rowsAt && /Over 1 Complete/i.test(await text()));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  const cause = (await tid("scoring-blocked-cause").innerText().catch(() => "")).trim();
  ok(`the scorer who tried a seventh ball, thinking the over not done, is told what probably happened ("${cause}")`,
     cause === `${delivered + 1} balls in this over? Six legal balls are already recorded in over 1. Was one of them a wide or no-ball, or a ball keyed twice? If the umpire is allowing another, tap One more ball in this over.`);
  ok("...under the reason, with no clause number", /Can't score yet/.test(await tid("scoring-blocked").innerText()) && !/\bLaw\b|\d+\.\d+\.\d/.test(cause));
  await tap("scoring-blocked-fix");
  await page.waitForTimeout(400);
  await nameBowler("B Zulu");

  // ── Three-phase ──────────────────────────────────────────────
  group("B, C on the three-phase pad");
  await tap("pad-menu"); await tap("pad-basic-scoring"); await page.keyboard.press("Escape"); await page.waitForTimeout(400);
  ok("the three-phase pad opens on the shot, the extras on its strip", (await attr("three-phase-pad", "data-phase")) === "1" && (await has("key-byes")));
  await tap("shot-drive");
  ok(`mid-ball, undo says so ("${await attr("key-undo", "aria-label")}")`, (await attr("key-undo", "aria-label")) === "Undo: start this ball again");
  await tap("key-undo");
  ok("...and starts the ball again, recording nothing", (await attr("three-phase-pad", "data-phase")) === "1");
  let tp = await serverLog(0);
  tp = await extra("a bye from the idle three-phase pad", "key-byes", "extra-run-2", { kind: "B", before: tp.inn, want: (b) => expected.commit(b, "B", 2) });
  await tap("shot-pull"); await tap("area-none");
  ok("the outcome phase", (await attr("three-phase-pad", "data-phase")) === "3");
  const kOut = await keys();
  ok(`...dot and 1 the biggest run keys there too (${kOut["run-0"].w}×${kOut["run-0"].h})`,
     runKeys.every((k) => kOut["run-0"].a > kOut[k].a && kOut["run-1"].a > kOut[k].a && kOut["run-0"].y > kOut[k].y));
  tp = await extra("a wide mid-ball drops the shot, as it always did", "key-wide", "extra-run-0", { kind: "Wd", before: tp.inn, want: (b) => expected.commit(b, "Wd", 0) });
  ok("...and the pad starts the next ball", (await attr("three-phase-pad", "data-phase")) === "1");
  await tap("shot-missed"); await tap("area-none");
  tp = await extra("a bye after a miss carries the shot", "key-byes", "extra-run-1", { kind: "B", before: tp.inn, want: (b) => expected.commit(b, "B", 1, "missed", didNotTravel("missed")) });
  for (let i = 0; i < 4; i++) { await tap("key-dot"); await page.waitForTimeout(250); }
  await agree("over two done");

  // ── D ────────────────────────────────────────────────────────
  group("D. The new-over prompt: the likely bowler first");
  ok("the over ends and the pad asks for the next bowler", /Over 2 Complete/i.test(await text()));
  const rows = await page.locator('[data-testid="bowler-choice"]').evaluateAll((els) => els.map((e) => ({
    text: e.innerText.split("\n")[0].trim(), likely: e.dataset.likely === "true", disabled: e.disabled, why: e.querySelector('[data-testid="bowler-unavailable"]')?.innerText ?? null })));
  ok(`A Nel, who bowled the over before last, is first and marked likely (${rows.map((r) => `${r.text}${r.likely ? "*" : ""}${r.disabled ? "!" : ""}`).join(", ")})`,
     rows[0]?.text === "A Nel" && rows[0].likely && !rows[0].disabled);
  ok(`...B Zulu, who bowled the last over, is there, unavailable, in words ("${rows.find((r) => r.text === "B Zulu")?.why}")`,
     rows.some((r) => r.text === "B Zulu" && r.disabled && /^Bowled (part of )?the last over/.test(r.why ?? "")));
  await page.locator('[data-testid="bowler-choice"]').first().click({ timeout: 3000 });
  await page.waitForTimeout(600);
  const o3 = await serverLog(0);
  ok("one tap on the likely bowler confirms him", o3.inn.bowler === "A Nel" && o3.evs.at(-1)?.kind === "bowler" && o3.evs.at(-1)?.bowler === "A Nel");
  for (let i = 0; i < 6; i++) { await tap("key-dot"); await page.waitForTimeout(250); }
  const rows4 = await page.locator('[data-testid="bowler-choice"]').evaluateAll((els) => els.map((e) => ({ text: e.innerText.split("\n")[0].trim(), likely: e.dataset.likely === "true", disabled: e.disabled })));
  ok(`the next over: B Zulu first, A Nel unavailable (${rows4.map((r) => `${r.text}${r.likely ? "*" : ""}${r.disabled ? "!" : ""}`).join(", ")})`,
     rows4[0]?.text === "B Zulu" && rows4[0].likely && rows4.some((r) => r.text === "A Nel" && r.disabled));
  // The wrong score is often the over's last ball, and this sheet is over the pad the moment it goes in (Kameel, 25 Dec 2026).
  const sameBook = (/** @type {any} */ x, /** @type {any} */ y) => x.inn.runs === y.inn.runs && x.inn.balls === y.inn.balls && x.inn.wickets === y.inn.wickets && x.inn.striker === y.inn.striker;
  /** On this screen without scrolling, 44 or more tall, and not under anything. */
  const inReach = async (/** @type {string} */ id) => tid(id).first().evaluate((e) => { const b = e.getBoundingClientRect(); const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return b.height >= 44 && b.y >= 0 && b.bottom <= window.innerHeight && !!top && (e === top || e.contains(top)); }).catch(() => false);
  const over4 = await serverLog(0);
  ok(`the sheet that asks for the next bowler takes a wrong last ball back ("${(await tid("sheet-undo").innerText().catch(() => "")).replace(/\s+/g, " ")}")`, (await inReach("sheet-undo")) && /Wrong score\?.*Undo:/s.test(await tid("sheet-undo").innerText()));
  await tap("sheet-undo");
  const short4 = await agree("the over's last ball taken back from the sheet");
  ok("...the sheet is gone and the over has five balls", short4.inn.balls === over4.inn.balls - 1 && !(await page.locator('[role="dialog"]').count()) && !(await has("scoring-blocked")));
  await tap("key-dot"); await page.waitForTimeout(500);
  ok("...scored again, the over ends as it did", sameBook(await agree("the over's last ball again"), over4) && (await has("sheet-undo")));
  await page.locator('[data-testid="bowler-choice"]').first().click({ timeout: 3000 });
  await page.waitForTimeout(500);

  group("D. The new-batter prompt: the batting order's next name first");
  await tap("pad-menu"); await tap("pad-basic-scoring"); await page.keyboard.press("Escape"); await page.waitForTimeout(400);
  const noWicket = await serverLog(0);
  await click(/Wicket/, 2500);
  await tap("wicket-confirm");
  await afterReads(page, 700);
  ok("the sheet that asks for the next batter takes a wicket keyed by mistake back", (await inReach("sheet-undo")) && /Undo: wicket/i.test(await tid("sheet-undo").innerText()));
  await tap("sheet-undo");
  ok("...he is in again, on strike, and the pad is ready", sameBook(await agree("the wicket taken back from the sheet"), noWicket) && !(await page.locator('[role="dialog"]').count()) && !(await has("scoring-blocked")));
  await click(/Wicket/, 2500);
  await tap("wicket-confirm");
  await afterReads(page, 700);
  const w = await serverLog(0);
  const inOrOut = new Set(w.inn.batsmen.filter((b) => b.status !== "dnb").map((b) => b.id));
  const due = (w.inn.squad ?? []).find((p) => !inOrOut.has(p.id ?? p));
  const firstBat = await page.locator('[data-testid="batter-choice"]').first().evaluate((e) => ({ next: e.dataset.next === "true", text: e.innerText }));
  ok(`the next in the order is first, marked Next (${firstBat.text.replace(/\s+/g, " ")})`, firstBat.next && !!due && firstBat.text.includes(due.name ?? due));
  await page.locator('[data-testid="batter-choice"]').first().click({ timeout: 3000 });
  await page.waitForTimeout(600);
  const nb = await agree("the new batter in");
  const arrived = nb.evs.at(-1);
  ok("one tap sends him in", arrived?.kind === "batters" && (arrived.striker ?? arrived.nonStriker) === (due?.id ?? due));

  // ── D2 ───────────────────────────────────────────────────────
  group("D2. A wrong score taken back, in each way of scoring");
  const right = await serverLog(0);
  await tap("run-6");
  ok("Basic Scoring: Undo is in reach, and names the six", (await inReach("key-undo")) && /^Undo: 6 to /.test(await attr("key-undo", "aria-label") ?? ""));
  await tap("key-undo");
  ok("...and takes it back", sameBook(await agree("Basic Scoring: the wrong six gone"), right));
  await tap("pad-menu"); await tap("pad-basic-scoring"); await page.keyboard.press("Escape"); await page.waitForTimeout(400);
  await tap("shot-drive"); await tap("area-none"); await tap("run-6");
  ok("three steps: Undo is in reach, and names the six", (await inReach("key-undo")) && /^Undo: 6 to /.test(await attr("key-undo", "aria-label") ?? ""));
  await tap("key-undo");
  ok("...and takes it back", sameBook(await agree("three steps: the wrong six gone"), right));
  await tap("pad-menu"); await tap("pad-pro-mode"); await page.waitForTimeout(500);
  await page.locator("button", { hasText: /^Over the wicket$/i }).first().click({ timeout: 4000 });
  await tap("pro-shot-skip");
  const wheel = await tid("wagon-field").first().boundingBox();
  await tid("wagon-field").first().click({ position: { x: wheel.width * 0.7, y: wheel.height * 0.4 }, timeout: 4000 });
  await page.waitForTimeout(500);
  await tap("pro-run-6");
  ok(`full capture: Undo is in reach without scrolling, and names the six ("${(await tid("pro-undo").innerText().catch(() => "")).trim()}")`, (await inReach("pro-undo")) && /Undo: 6 to /.test(await tid("pro-undo").innerText()));
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "pro-undo.png") });
  await tap("pro-undo");
  ok("...and takes it back", sameBook(await agree("full capture: the wrong six gone"), right));
  await page.locator("button", { hasText: /^Over the wicket$/i }).first().click({ timeout: 4000 });   // kept from ball to ball: put back as it was
  await tap("pad-menu"); await tap("pad-pro-mode"); await page.waitForTimeout(400);
  await tap("pad-menu"); await tap("pad-basic-scoring"); await page.keyboard.press("Escape"); await page.waitForTimeout(400);

  // ── F ────────────────────────────────────────────────────────
  group("F. The haptic tick: never under reduced motion, and a switch on the pad's menu");
  const v0 = await vibes();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tap("run-0");
  ok("a ball under reduced motion: no buzz", (await vibes()) === v0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Redesign slice 22: the menu by what happened, at 390 × 667, and the switch one row down, in Display and feel.
  await page.setViewportSize({ width: 390, height: 667 });
  await tap("pad-menu");
  const menu = await page.evaluate(() => [...document.querySelectorAll('[data-testid="pad-menu-panel"] section')]
    .map((s) => ({ title: s.getAttribute("aria-label"), ids: [...s.querySelectorAll("button[data-testid]")].map((b) => b.dataset.testid),
      short: [...s.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().height < 48).length })));
  const idsOf = (title) => menu.find((g) => g.title === title)?.ids.join() ?? "";
  ok("slice 22 @390: the menu's groups, by what happened", menu.map((g) => g.title).join() === "On the field,The innings,This match,This phone",
     menu.map((g) => `${g.title}: ${g.ids.join(" ")}`).join(" · "));
  ok("...On the field: changed ends, retired hurt, keeper, not a boundary, penalty, short run, suspended",
     idsOf("On the field") === "pad-changed-ends,pad-retire-hurt,pad-keeper,pad-not-boundary,pad-penalty,pad-short-run,pad-suspend", idsOf("On the field"));
  ok("...The innings: the umpire's over (one is under way), play stopped, drinks, revise, the side",
     idsOf("The innings") === "pad-umpire-over,pad-play-stopped,pad-drinks,revise-innings,pad-side", idsOf("The innings"));
  ok("...This match: the captains", idsOf("This match") === "pad-captains", idsOf("This match"));
  ok("...This phone: Basic Scoring, Pro mode, Say each ball, Display and feel", idsOf("This phone") === "pad-basic-scoring,pad-pro-mode,pad-say,pad-display", idsOf("This phone"));
  ok("...every row 48 or more", menu.every((g) => g.short === 0), menu.map((g) => `${g.title}:${g.short}`).join());
  ok("...On the field is whole on screen without a scroll", await page.evaluate(() => {
    const p = document.querySelector('[data-testid="pad-menu-panel"]'), last = p?.querySelector('[data-testid="pad-suspend"]');
    return !!last && p.scrollTop === 0 && last.getBoundingClientRect().bottom <= p.getBoundingClientRect().bottom; }),
     await page.evaluate(() => { const p = document.querySelector('[data-testid="pad-menu-panel"]');
       return `panel ends ${Math.round(p?.getBoundingClientRect().bottom ?? 0)}; rows ${[...(p?.querySelectorAll("section")[0]?.querySelectorAll("button") ?? [])].map((b) => `${Math.round(b.getBoundingClientRect().height)}→${Math.round(b.getBoundingClientRect().bottom)}`).join(" ")}`; }));
  // 25 Dec 2026: an over called early is said while the next bowler walks in, so its key is in sight as the menu opens.
  ok("...and The umpire called over is whole on screen under it", await page.evaluate(() => {
    const p = document.querySelector('[data-testid="pad-menu-panel"]'), row = p?.querySelector('[data-testid="pad-umpire-over"]');
    return !!row && p.scrollTop === 0 && row.getBoundingClientRect().bottom <= p.getBoundingClientRect().bottom; }),
     await page.evaluate(() => { const p = document.querySelector('[data-testid="pad-menu-panel"]');
       return `panel ends ${Math.round(p?.getBoundingClientRect().bottom ?? 0)}, the key ${Math.round(p?.querySelector('[data-testid="pad-umpire-over"]')?.getBoundingClientRect().bottom ?? 0)}`; }));
  ok("...the theme, the colours and the buzz are no longer on the menu itself",
     await page.locator('[data-testid="pad-menu-panel"] [data-testid="pad-haptic"], [data-testid="pad-menu-panel"] [data-testid="pad-theme-choice"], [data-testid="pad-menu-panel"] [data-testid="pad-vision-choice"]').count() === 0);
  await tap("pad-display");
  ok("Display and feel: one sheet, named, with Appearance, Colours and the switch, on",
     await page.locator('[role="dialog"][aria-labelledby]', { hasText: "Display and feel" }).count() === 1
     && await page.locator('[data-testid="pad-display-sheet"] [data-testid="pad-theme-choice"][role="radiogroup"]').count() === 1
     && await page.locator('[data-testid="pad-display-sheet"] [data-testid="pad-vision-choice"][role="radiogroup"]').count() === 1
     && (await attr("pad-haptic", "aria-checked")) === "true");
  ok("...the menu closed behind it", (await attr("pad-menu", "aria-expanded")) === "false");
  await tap("pad-haptic");
  await page.keyboard.press("Escape");
  ok("...Escape closes it, and focus is back on the menu's button",
     await page.locator('[role="dialog"]').count() === 0 && await page.evaluate(() => document.activeElement?.dataset.testid) === "pad-menu");
  await page.setViewportSize({ width: 390, height: 844 });
  await tap("run-0");
  ok("switched off: no buzz", (await vibes()) === v0);
  ok("...remembered on this device", await page.evaluate(() => localStorage.getItem("scrbrd:haptic")) === "off");
  await tap("pad-menu"); await tap("pad-display"); await tap("pad-haptic"); await page.keyboard.press("Escape");
  await tap("run-0");
  ok("back on: one buzz for the ball", (await vibes()) === v0 + 1);
  // ── G ────────────────────────────────────────────────────────
  group("G. Runs first: a whole over, one tap a ball");
  {
    // To the end of this over with dots, so the six taps are an over of their own.
    let g = await serverLog(0);
    for (let i = g.inn.balls % 6; i > 0 && i < 6; i++) { await tap("run-0"); await page.waitForTimeout(250); }
    g = await agree("the over before, ended with dots");
    ok("the over is done and the pad asks for the next bowler", g.inn.balls % 6 === 0 && (await has("bowler-choice")));
    await page.locator('[data-testid="bowler-choice"]').first().click({ timeout: 3000 });
    await page.waitForTimeout(600);
    ok("...one tap on the likely bowler, and the pad is the one-tap pad", (await has("basic-pad")) && !(await has("scoring-blocked")));
    const over = [1, 4, 0, 2, 6, 3];
    const start = await serverLog(0);
    let before = start.inn, bad = [];
    for (const [k, v] of over.entries()) {
      const rows0 = (await serverLog(0)).rows.length;
      await tap(`run-${v}`);
      const s = await agree(`ball ${k + 1} of the over, ${v}`);
      const got = s.evs.at(-1);
      const cmp = same(expected.commit(before, "run", v), got);
      if (!(s.rows.length === rows0 + 1 && cmp.ok)) bad.push(`ball ${k + 1}: rows ${rows0}→${s.rows.length}; ${cmp.diff}`);
      // The ball itself, said plainly: no shot and no field, not invented ones.
      if (!(got?.kind === "ball" && got.shot == null && got.theta == null && got.radius == null && got.seg == null
            && got.zone == null && got.placementSource == null && got.captureProfile === "quick"
            && got.placementNull === "not_required")) bad.push(`ball ${k + 1}: ${JSON.stringify(got)}`);
      before = s.inn;
    }
    ok("each of the six taps is one row, the event Basic Scoring always sent", bad.length === 0, bad.join(" | "));
    const total = over.reduce((a, b) => a + b, 0);
    ok(`the over folds to its total: ${total} runs off six balls, no wicket, no extra`,
       before.runs === start.inn.runs + total && before.balls === start.inn.balls + 6 && before.wickets === start.inn.wickets
       && JSON.stringify(before.extras) === JSON.stringify(start.inn.extras),
       `runs ${start.inn.runs}→${before.runs}, balls ${start.inn.balls}→${before.balls}, wickets ${start.inn.wickets}→${before.wickets}, extras ${JSON.stringify(start.inn.extras)}→${JSON.stringify(before.extras)}`);
    ok("...and the pad closes the over and asks for the next bowler", (await has("bowler-choice")));
    await page.locator('[data-testid="bowler-choice"]').first().click({ timeout: 3000 });
    await page.waitForTimeout(600);

    // The board stays pinned and whole under the title bar, the page scrolled to its end.
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await page.waitForTimeout(300);
    const pin = await page.evaluate(() => {
      const r = (q) => document.querySelector(q)?.getBoundingClientRect();
      const bar = r('[data-testid="pad-titlebar"]'), b = r('[data-testid="pad-board"]'), strip = r('[data-testid="pad-strip"]');
      return { y: scrollY, bar: bar && Math.round(bar.bottom), top: b && Math.round(b.top), bottom: b && Math.round(b.bottom),
               strip: strip && Math.round(strip.top), h: innerHeight, over: document.documentElement.scrollWidth > innerWidth };
    });
    ok(`the board is pinned under the title bar and whole, scrolled or not (${JSON.stringify(pin)})`,
       pin.top != null && pin.top >= pin.bar && pin.top - pin.bar <= 8 && pin.bottom <= pin.h && pin.bottom <= pin.strip && !pin.over);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));

    // The sync line is pinned with the board (slice 22c): on screen while the scorer scrolls, waiting and sent.
    const line = async (y) => {
      await page.evaluate((to) => scrollTo({ top: to === "end" ? document.documentElement.scrollHeight : 0, behavior: "instant" }), y);
      await page.waitForTimeout(250);
      return page.evaluate(() => {
        const r = (e) => { const x = e?.getBoundingClientRect(); return x && x.width ? { top: x.top, bottom: x.bottom, left: x.left, right: x.right } : null; };
        const pill = document.querySelector('[data-testid="pad-state"] [aria-label^="Sync status:"]'), p = r(pill);
        const board = r(document.querySelector('[data-testid="pad-board"]')), pin = r(document.querySelector('[data-testid="pad-pin"]'));
        const strip = r(document.querySelector('[data-testid="pad-strip"]'));
        const on = p && document.elementFromPoint((p.left + p.right) / 2, (p.top + p.bottom) / 2);
        return { y: Math.round(scrollY), say: pill?.innerText.trim() ?? "", px: parseFloat(getComputedStyle(pill?.lastElementChild ?? document.body).fontSize),
          seen: !!on && pill.contains(on) && p.top >= board.bottom && p.bottom <= innerHeight, pin: pin && Math.round((pin.bottom - pin.top) * 10) / 10,
          clear: !strip || pin.bottom <= strip.top || pin.right <= strip.left, over: document.documentElement.scrollWidth > innerWidth,
          // The no-signal banner is its own row under the pinned block, and comes and goes with the signal, as it always has.
          banner: Math.round(document.querySelector('[data-testid="sync-banner"]')?.getBoundingClientRect().height ?? 0),
          // Where the pad's keys sit under whatever is above them: the pinned block, then the banner when there is one.
          keys: [...document.querySelectorAll('[data-testid="basic-pad"] button')].filter((k) => !k.closest('[data-testid="pad-strip"]'))
            .map((k) => { const b = document.querySelector('[data-testid="sync-banner"]');
              const beside = pin.right <= k.getBoundingClientRect().left;   // a desktop: the pad has a column of its own
              return `${k.dataset.testid}@${Math.round(k.getBoundingClientRect().top + scrollY
                - (b && !beside ? b.getBoundingClientRect().height + parseFloat(getComputedStyle(b).marginBottom) + 8 : 0))}`; }).join(" ") };
      });
    };
    const says = async (re, ms = 20000) => {
      for (let t = 0; t < ms; t += 250) { if (re.test(await tid("pad-state").locator('[aria-label^="Sync status"]').first().innerText({ timeout: 2000 }).catch(() => ""))) return true; await page.waitForTimeout(250); }
      return false;
    };
    const SIZES = [[390, 667], [1366, 768]];
    const tab = async (re) => { await page.locator('[data-testid="pad-tabs"] button', { hasText: re }).first().click({ timeout: 3000 }); await page.waitForTimeout(400); };
    /** Both sizes: the pad at its top and its end, then the scorecard, the longest page there is, at its end. */
    const lines = async () => {
      const out = [];
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height }); await page.waitForTimeout(400);
        const top = await line(0), end = await line("end");
        await tab(/Cards/);
        const cards = await line("end");
        await tab(/Score/);
        out.push({ width, top, end, cards });
      }
      return out;
    };
    const sentAt0 = await says(/^Sent$/);
    await page.context().setOffline(true);
    await tap("run-1");
    ok("a ball with no signal: the line says it is waiting", sentAt0 && await says(/^No signal · 1 to send$/), await tid("pad-state").locator('[aria-label^="Sync status"]').first().innerText({ timeout: 2000 }).catch(() => ""));
    const waiting = await lines();
    await page.context().setOffline(false);
    ok("...the signal back, it says Sent", await says(/^Sent$/, 60000), await tid("pad-state").locator('[aria-label^="Sync status"]').first().innerText({ timeout: 2000 }).catch(() => ""));
    const sent = await lines();
    for (const [i, [width]] of SIZES.entries()) for (const [word, m] of [["waiting", waiting[i]], ["sent", sent[i]]]) {
      const all = [m.top, m.end, m.cards], brief = JSON.stringify(all.map(({ keys: _, ...rest }) => rest));
      ok(`@${width} ${word}: the line is on screen under the board, scrolled or not, on the pad and the scorecard`,
         all.every((x) => x.seen && !x.over && x.px >= 12 && (word === "sent" ? x.say === "Sent" : /^No signal · 1 to send$/.test(x.say))) && m.cards.y > 0
           && (width > 390 || m.end.y > 0), brief);
      ok(`@${width} ${word}: the pinned block leaves the strip clear`, m.top.clear && m.end.clear, brief);
    }
    // The same ball either side of the change, so only the words differ (a new over's first ball adds the board its row of balls).
    ok("the line's words move no key, whichever they are, and the pinned block keeps its height",
       SIZES.every((_, i) => { const w = waiting[i], s = sent[i];
         return w.top.keys !== "" && w.top.keys === s.top.keys && w.end.keys === s.end.keys && w.top.pin === s.top.pin; }),
       JSON.stringify([waiting, sent].map((s) => s.map((m) => [m.top.pin, m.top.banner, m.top.keys]))));
    // Held sideways the line sits beside the board: on screen, and no height taken.
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(400);
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" })); await page.waitForTimeout(250);
    const side = await page.evaluate(() => {
      const r = (q) => document.querySelector(q)?.getBoundingClientRect();
      const b = r('[data-testid="pad-board"]'), p = r('[data-testid="pad-pin"]'), l = r('[data-testid="pad-state"] [aria-label^="Sync status:"]');
      return { y: Math.round(scrollY), beside: l.left >= b.right && l.top >= p.top - 1 && l.bottom <= b.bottom && l.right <= innerWidth, extra: Math.round(p.height - b.height) };
    });
    ok(`held sideways, the line is beside the board and takes no height (${JSON.stringify(side)})`, side.y > 0 && side.beside && side.extra === 0);
    // A small phone upright, scrolled to its end: every key whole between the pinned block, with the
    // ring that masks round it, and the bottom bar, and none under the strip's ring (half a pixel is a sticky box's rounding).
    const keysClear = () => page.evaluate(async () => {
      scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
      await new Promise((r) => setTimeout(r, 250));
      const el = (id) => document.querySelector(`[data-testid="${id}"]`), box = (e) => e.getBoundingClientRect();
      const ring = (e) => Number(/ 0px 0px 0px (\d+)px/.exec(getComputedStyle(e).boxShadow)?.[1] ?? 0);
      const n = (x) => Math.round(x * 10) / 10;
      const pin = el("pad-pin"), strip = el("pad-strip"), under = box(pin).bottom + ring(pin), bar = box(el("pad-tabs")).top;
      const keys = [...el("basic-pad").querySelectorAll("button")];
      const hidden = keys.filter((k) => { const b = box(k), x = (b.left + b.right) / 2;
        return b.top < under - 0.5 || b.bottom > bar || (!strip.contains(k) && b.bottom > box(strip).top - ring(strip) + 0.5)
          || [b.top + 1, b.bottom - 1].some((y) => !k.contains(document.elementFromPoint(x, y))); });
      return { lines: Math.round(box(document.querySelector(".pad-sides-short").parentElement).height / 20), titleBar: n(box(el("pad-titlebar")).height),
        under: n(under), wicket: n(box(el("key-wicket")).top), keys: keys.length, hidden: hidden.map((k) => k.dataset.testid),
        small: keys.filter((k) => box(k).height < 43.99).length };
    });
    /** The line's own place: pinned (it does not move with the page), or let go (it does), with the board pinned either way. */
    const lineState = () => page.evaluate(async () => {
      const top = (q) => document.querySelector(q).getBoundingClientRect().top;
      const at = async (y) => { scrollTo({ top: y, behavior: "instant" }); await new Promise((r) => setTimeout(r, 200)); return [scrollY, top('[data-testid="pad-state"]'), top('[data-testid="pad-board"]')]; };
      const a = await at(10), b = await at(30);   // past where it pins, inside the little the page scrolls
      scrollTo({ top: 0, behavior: "instant" });
      return { rule: document.querySelector(".pad-layout").dataset.line ?? "pinned", scrolled: b[0] - a[0], line: Math.round(a[1] - b[1]), board: Math.round(a[2] - b[2]) };
    });
    const pinnedLine = (l) => l.rule === "pinned" && l.scrolled === 20 && l.line === 0 && l.board === 0;
    const looseLine = (l) => l.rule === "loose" && l.scrolled === 20 && l.line === 20 && l.board === 0;
    await page.setViewportSize({ width: 390, height: 667 }); await page.waitForTimeout(400);
    // This fixture's sides take two lines in the title bar here; then as two short codes would take one.
    const wrapped = await keysClear();
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "pad-390x667-end-wrapped.png") });
    const names = await page.evaluate(() => [...document.querySelector(".pad-sides-short").childNodes].map((t) => t.data));
    const sides = async (words) => {
      await page.evaluate((w) => document.querySelector(".pad-sides-short").childNodes.forEach((t, i) => { t.data = w[i] ?? ""; }), words);
      await page.waitForTimeout(400);
    };
    await sides(["HIL v MHS"]);
    const short = await keysClear();
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "pad-390x667-end.png") });
    await sides(names);
    ok(`390 × 667, scrolled to the end, short names: every key is whole and clear of the pinned block (${JSON.stringify(short)})`,
       short.lines === 1 && short.keys === 13 && short.hidden.length === 0 && short.small === 0);
    ok(`...and with the names on two lines (${JSON.stringify(wrapped)})`,
       wrapped.lines === 2 && wrapped.titleBar > short.titleBar && wrapped.keys === 13 && wrapped.hidden.length === 0 && wrapped.small === 0);
    // The rule that lets the line go (pad.jsx fitPin): not at 390 × 667; where an extra's runs, or a key, need its room.
    const idle = await lineState();
    ok(`390 × 667: the line is pinned (${JSON.stringify(idle)})`, pinnedLine(idle));
    await tap("key-noball");
    const asked = await lineState();
    ok(`...let go while a no-ball's runs need its room, the board still pinned (${JSON.stringify(asked)})`, looseLine(asked));
    await tap("key-noball");
    const again = await lineState();
    ok(`...and pinned again when they close (${JSON.stringify(again)})`, pinnedLine(again));
    await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(400);
    const tiny = await lineState();
    ok(`320 × 568: no room for a key under both, so the line is let go (${JSON.stringify(tiny)})`, looseLine(tiny));

    // Held sideways and scrolled, a refused ball's line is a whole 44 to tap, clear of the title bar. The server here
    // says no once (the answer is the walk's; browser-held provokes a real one), and the ball is discarded after.
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    const post = (url) => /\/api\/matches\/[^/]+\/events$/.test(url.pathname);
    await page.route(post, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const sent = route.request().postDataJSON()?.events ?? [];
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ accepted: [], duplicates: [], refused: sent.map((e) => ({ idempotencyKey: e.idempotencyKey, reason: "no_bowler" })) }) });
    });
    await tap("run-1");
    ok("a ball the server refuses: the line says so, and opens its list", await says(/^Refused 1$/) && (await has("held-open")), await tid("pad-state").locator('[aria-label^="Sync status"]').first().innerText({ timeout: 2000 }).catch(() => ""));
    await page.unroute(post);
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(400);
    const target = await page.evaluate(async () => {
      scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
      await new Promise((r) => setTimeout(r, 250));
      const t = document.querySelector('[data-testid="held-open"]'), b = t.getBoundingClientRect(), x = b.left + 20;
      const bar = document.querySelector('[data-testid="pad-titlebar"]').getBoundingClientRect().bottom;
      return { y: Math.round(scrollY), bar: Math.round(bar), top: Math.round(b.top), clear: Math.round(b.bottom - Math.max(b.top, bar)),
        hit: [b.top + 1, b.bottom - 1].every((y) => t.contains(document.elementFromPoint(x, y))) };
    });
    ok(`held sideways and scrolled, the refused line is tapped at 44, clear of the title bar (${JSON.stringify(target)})`,
       target.y > 0 && target.top >= target.bar && target.clear >= 44 && target.hit);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "pad-844x390-refused.png") });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await tap("held-open");
    await page.locator('[data-testid^="held-discard-"]').filter({ hasText: /^Discard$/ }).first().click({ timeout: 3000 });
    await tap("held-confirm-yes"); await page.waitForTimeout(600);
    await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    ok("...and, discarded, the line says Sent", await says(/^Sent$/) && !(await has("held-sheet")), await tid("pad-state").locator('[aria-label^="Sync status"]').first().innerText({ timeout: 2000 }).catch(() => ""));
    await agree("the ball sent when the signal came back");

    // Pro mode, and the switch, still offer the shot and where it went.
    const rowsPro = (await serverLog(0)).rows.length;
    await tap("pad-menu");
    ok("the menu's Basic Scoring is on, and says it is one tap a ball",
       (await attr("pad-basic-scoring", "aria-checked")) === "true"
         && /One tap a ball/.test(await tid("pad-basic-scoring").innerText().catch(() => "")),
       `${await attr("pad-basic-scoring", "aria-checked")}: ${await tid("pad-basic-scoring").evaluate((e) => e.textContent).catch(() => "")}`);
    await tap("pad-pro-mode");
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(500);
    ok("Pro mode replaces the one-tap pad with the hub, asking the approach", !(await has("basic-pad")) && /Over the Wicket/i.test(await text()));
    await click(/Over the Wicket/);
    const cut = page.locator("button:not([disabled])", { hasText: /^Cut$/ });
    ok("...then the shot", (await cut.count()) > 0);
    await cut.first().click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);
    ok("...then the field", await has("wagon-wheel"));
    await page.locator('[aria-label="Clear this ball\'s selection"]').first().click({ timeout: 3000 }).catch(() => {});
    await click(/^Focus mode$/);
    ok("...and Focus mode comes back to one tap a ball", await has("basic-pad"));
    await tap("pad-menu"); await tap("pad-basic-scoring"); await page.keyboard.press("Escape"); await page.waitForTimeout(400);
    ok("the switch off: the pad asks the shot first", (await attr("three-phase-pad", "data-phase")) === "1" && (await has("shot-drive")));
    await tap("shot-drive");
    ok("...then where it went, on the field", (await attr("three-phase-pad", "data-phase")) === "2" && (await has("area-field")));
    const field = await page.evaluate(() => {
      const r = (q) => document.querySelector(q)?.getBoundingClientRect();
      const b = r('[data-testid="pad-board"]'), f = r('[data-testid="area-field"]');
      return { board: b && Math.round(b.bottom), field: f && Math.round(f.top), h: innerHeight };
    });
    ok(`...the field clear of the pinned board (${JSON.stringify(field)})`, field.field != null && field.field >= field.board);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "pad-390-light-switch-off-field.png") });
    await tap("key-undo");
    ok("...undo starts the ball again", (await attr("three-phase-pad", "data-phase")) === "1");
    ok("opening Pro mode and the switch recorded nothing", (await serverLog(0)).rows.length === rowsPro);
    await tap("pad-menu"); await tap("pad-basic-scoring"); await page.keyboard.press("Escape"); await page.waitForTimeout(400);
    ok("...and back to one tap a ball", await has("basic-pad"));

    // The charts read the gaps as never asked for, not as missing.
    await page.locator('[data-testid="pad-tabs"] button', { hasText: /Analysis/ }).first().click({ timeout: 3000 });
    await page.waitForTimeout(800);
    const said = await page.locator('[data-testid="placement-not-captured"]').allInnerTexts().catch(() => []);
    ok(`the heat map and the spider: "not captured, by design", declared quick (${JSON.stringify(said)})`,
       said.length === 2 && said.every((t) => /^Not captured, by design: this innings was declared quick \(runs only\)/.test(t.trim()))
         && !/No exact placements on record/.test(await text()));
    await page.locator('[data-testid="pad-tabs"] button', { hasText: /Score/ }).first().click({ timeout: 3000 });
    await page.waitForTimeout(500);
    ok("...and the Score tab is the one-tap pad again", await has("basic-pad"));
    const end = await serverLog(0);
    ok("the innings is still declared quick, by its one innings_start, after the over and the switches",
       end.inn.declaredProfile === "quick" && end.rows.filter((r) => r.kind === "innings_start" && (r.innings ?? 0) === 0).length === 1);
  }

  await agree("the end of the walk");

  // ── H ────────────────────────────────────────────────────────
  group("H. Pro mode per fixture (db/170): the coach asks, and the pad opens asking the shot and the field");
  {
    // Two more 1XI fixtures, unscored and with no toss: the coach asks Pro mode for each.
    const fixture = async (opp) => (await dbq(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
                            select school_id, team_code, $2, now() + interval '3 hours', sport, format, overs, 'scheduled'
                              from match where id = $1 returning id`, [MATCH, opp]))[0].id;
    const OPP = "Pro Mode Invitational XI", OPP2 = "Pro Mode Late XI";
    const PRO = await fixture(OPP), PRO2 = await fixture(OPP2);
    const proOf = async (id = PRO) => (await dbq(`select capture_profile from match where id = $1`, [id]))[0]?.capture_profile ?? null;
    ok("the new fixtures ask nothing", (await proOf()) === null && (await proOf(PRO2)) === null);
    coachToken ??= await tokenOf("coach@example.invalid");

    // The scorer's screen loads first, at 09:00 as it were: its list says both ask nothing.
    await freshPage();
    await signInTo(/Scorer/);
    const scorerPage = page;
    ok("the scorer's Match Centre lists both fixtures before the coach asks",
       (await tid(`match-card-${PRO}`).count()) === 1 && (await tid(`match-card-${PRO2}`).count()) === 1);

    // The coach, on his own phone, on the fixture's panel: one control, in plain words.
    await freshPage();
    await signInTo(/coach@example\.invalid|Head Coach/);
    // The list rework (16 Dec 2026): a tap opens the match; Pro mode is on its Match details tab.
    await tid(`match-card-${PRO}`).first().waitFor({ timeout: 6000 }).catch(() => {});
    await openDetails(page, PRO);
    await afterReads(page, 800);
    const words = await tid("fixture-pro-mode").first().innerText().catch(() => "");
    ok(`the coach is offered "Record every shot (Pro mode)", off (${JSON.stringify(words.slice(0, 120))})`,
       /Record every shot \(Pro mode\)/.test(words) && (await attr("fixture-pro-mode", "data-on")) === "false"
         && /one tap a ball/.test(words));
    await tid("fixture-pro-mode-toggle").first().click({ timeout: 4000 }).catch(() => {});
    await afterReads(page, 1200);
    ok("...he ticks it: the fixture asks full, and the panel says the pad asks the shot",
       (await proOf()) === "full" && (await attr("fixture-pro-mode", "data-on")) === "true"
         && /asks the shot and where it went on every ball/.test(await tid("fixture-pro-mode").first().innerText().catch(() => "")),
       `${await proOf()} / ${await attr("fixture-pro-mode", "data-on")}`);
    await page.context().close();

    // Nobody but the side's coach or the office: the scorer's ask is refused, and nothing changes.
    const scorerToken = await tokenOf("scorer@example.invalid");
    const refused = await askPro(scorerToken, PRO, null);
    ok(`the scorer cannot change it: 403 not_permitted (${refused.status} ${JSON.stringify(refused.body)})`,
       refused.status === 403 && refused.body?.error === "not_permitted" && (await proOf()) === "full");
    const word = await askPro(coachToken, PRO, "standard");
    ok(`...the route asks Pro mode or nothing, never another profile (${word.status} ${JSON.stringify(word.body)})`,
       word.status === 400 && word.body?.error === "capture_profile_unknown" && (await proOf()) === "full");
    const bare = await fetch(`${API}/api/fixtures/${PRO}/capture-profile`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${coachToken}` }, body: "5" });
    ok(`...and a body that is not an object is a 400, not a 500 (${bare.status})`, bare.status === 400 && (await proOf()) === "full");

    // The toss is recorded on the fixture, after the coach asked.
    await dbq(`insert into match_toss (match_id, school_id, won_by, decision)
               select id, school_id, 'home', 'bat' from match where id = $1`, [PRO]);
    const late = await askPro(coachToken, PRO, null);
    ok(`once the toss is in, the coach's change is refused: 409 scoring_started (${late.status} ${JSON.stringify(late.body)})`,
       late.status === 409 && late.body?.error === "scoring_started" && (await proOf()) === "full");

    // The scorer, on the list he loaded before the coach asked (it says nothing is asked), opens
    // the fixture: the pad reads the request fresh and asks the shot first, then where it went.
    page = scorerPage;
    const startOn = (opp) => page.evaluate((o) => {
      const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
      for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
        let card = b;
        while (card.parentElement && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
        if ((card.textContent || "").includes(o)) { b.click(); return true; }
      }
      return false;
    }, opp);
    ok("the Pro mode fixture offers the scorer, from his list as it was", await startOn(OPP));
    await page.waitForTimeout(2500);
    await page.setViewportSize({ width: 390, height: 844 });
    const proReady = await ready();
    ok("the pad is ready, and opens on the three phases, the shot first, without switching anything",
       proReady && (await has("three-phase-pad")) && !(await has("basic-pad"))
         && (await attr("three-phase-pad", "data-phase")) === "1" && (await has("shot-drive")),
       (await text()).slice(0, 400));
    await settle();
    const startsOf = async (id) => {
      const rows = await dbq(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [id]);
      return { rows, starts: rows.filter((r) => r.kind === "innings_start" && (r.innings ?? 0) === 0),
               inn: deriveInnings(rows.map(fromRow).filter((e) => (e.innings ?? 0) === 0)) };
    };
    const pro = await startsOf(PRO);
    ok("...its one innings_start declares the full profile, the event it always was",
       pro.starts.length === 1 && pro.starts[0].capture_profile === "full" && pro.inn.declaredProfile === "full",
       JSON.stringify(pro.starts.map((r) => r.capture_profile)));
    await tap("shot-drive");
    ok("...a shot, then where it went, on the field", (await attr("three-phase-pad", "data-phase")) === "2" && (await has("area-field")));
    await tap("key-undo");
    ok("...undo starts the ball again, and nothing was recorded",
       (await attr("three-phase-pad", "data-phase")) === "1" && (await startsOf(PRO)).rows.length === pro.rows.length);
    await page.context().close();

    // The toss sheet (review S4): the scorer opens the second fixture, no toss yet, so the pad
    // asks who won it. While the sheet stands open the coach turns Pro mode on; the scorer answers,
    // and the pad declares what the fixture asks now, not what it asked when he opened it.
    await freshPage();
    await signInTo(/Scorer/);
    ok("the second fixture offers the scorer", await startOn(OPP2));
    await page.waitForTimeout(2500);
    await page.setViewportSize({ width: 390, height: 844 });
    ok("...with no toss, the pad asks who won it", (await tid("toss-sheet").count()) === 1);
    const on = await askPro(coachToken, PRO2, "full");
    ok(`the coach turns Pro mode on while the toss sheet is open (${on.status} ${JSON.stringify(on.body)})`,
       on.status === 200 && on.body?.state === "set" && (await proOf(PRO2)) === "full");
    await tap("toss-won-home");
    await tap("toss-decision-bat");
    await tap("toss-confirm");
    await page.waitForTimeout(1200);
    const lateReady = await ready();
    ok("the scorer answers the toss: the pad opens on the shot first, as the fixture asks now",
       lateReady && (await has("three-phase-pad")) && !(await has("basic-pad")) && (await has("shot-drive")),
       (await text()).slice(0, 400));
    await settle();
    const pro2 = await startsOf(PRO2);
    ok("...its one innings_start declares full, read fresh at the toss",
       pro2.starts.length === 1 && pro2.starts[0].capture_profile === "full" && pro2.inn.declaredProfile === "full",
       JSON.stringify(pro2.starts.map((r) => r.capture_profile)));
    ok("...and the request is fixed now the toss is in", (await askPro(coachToken, PRO2, null)).status === 409 && (await proOf(PRO2)) === "full");

    // And the fixture that asked nothing (the walk's first, A to G) opened on one tap a ball.
    const first = await serverLog(0);
    ok("the fixture that asked nothing stayed declared quick, one tap a ball", first.inn.declaredProfile === "quick");
  }

  ok("no console errors on the pad", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  ok(`the walk threw: ${e.message?.slice(0, 200)}`, false);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "threw.png") }).catch(() => {});
  console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
  if (DEBUG) console.log("[debug] body:\n" + (await text().catch(() => "")).slice(0, 1500));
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
console.log(`\n${"─".repeat(52)}\nBROWSER PADFEEL SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
