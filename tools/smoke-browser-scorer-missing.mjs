#!/usr/bin/env node
/**
 * When a scorer is missing on match day, from the browser.
 * docs/design/SCORER_MISSING.md, with Kameel's answer of 11 Dec 2026, 13:15
 * SAST: "Accept all eight as recommended". Every name invented; Hilton 1XI v
 * Westville 1XI fixtures today, the check-book switch on at Hilton.
 *
 *   1  ONE SCORER, START TO RESULT (D2). Hilton's scorer opens the pad; above
 *      the toss: "Only you are scoring today · one book. The match can
 *      start." Nothing waits: he tosses, scores one over an innings, the log
 *      decides it; his line reads "One scorer · no check book". The coach
 *      finishes it (D4); the umpire's confirm sheet reads "Scorers' books:
 *      one book", and he confirms. The coach read "Scorers: home only · one
 *      book" while it was played.
 *   2  A LATE SECOND SCORER (D3). Hilton's second scorer holds the pen and
 *      is in over 2 when Westville's scorer keeps the check book: his pad
 *      waits ("joining from the start of over 3") and joins when the over
 *      ends, from the log; over 3 on both pads: "Two books from over 3 · 1
 *      over compared · Over 3 agrees". He leaves his pad and reopens it
 *      (the review of 11 Dec): nothing of the log is sent again as his, and
 *      over 4 is compared once.
 *   3  NO SCORER, THEN A STAND-IN (D5, the order). Two hours past the start
 *      and nothing scored: the coach reads "No one is scoring on SCRBRD ·
 *      keep the paper book"; the public page and the family read "No live
 *      score for this match", never why. The office appoints a stand-in for
 *      this fixture alone (db/34); he scores; the words go.
 *   4  THE AWAY PEN (D1). Nobody holds Hilton's pen at the start: Westville's
 *      scorer is offered "Take the pen", scores the first ball into Hilton's
 *      log, and Hilton's coach and director are told, with no name.
 *   5  THE FLOORS on the new screens: 390 dark with reduced motion, 1366
 *      light; 44px taps, 12px type, no sideways scroll.
 *   6  THE RACE (the review of 11 Dec): a home claim and the away pen's claim
 *      at once, from two connections, each order, with and without a
 *      session: never a deadlock; the second reads lease_active.
 *   7  A KEEPER FROM BALL ONE ON A FRESH PHONE (the review of 11 Dec): he
 *      opens his book mid-over on another phone and is never a late joiner.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-scorer-missing.mjs
 *   BROWSER_SCORER_MISSING_DEBUG=1 node tools/smoke-browser-scorer-missing.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { sqlAgo } from "./walk-fixture.mjs";

const WEB_PORT = port(4395);
const API_PORT = port(8987);
const API = `http://127.0.0.1:${API_PORT}`;
const DEBUG = !!process.env.BROWSER_SCORER_MISSING_DEBUG;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
// Fresh each run: the log is append-only, so a walk run twice on one database cannot reuse a fixture.
const ONE = randomUUID();    // 1: one scorer, start to result
const LATE = randomUUID();   // 2: a late second scorer
const NONE = randomUUID();   // 3: no scorer, then a stand-in
const AWAY = randomUUID();   // 4: the away pen
const FLOOR = randomUUID();  // 5: the screen floors, on a fixture nobody holds
const STAMP = Date.now().toString(36);
const WES_SCORER = `v195.wes.scorer.${STAMP}@example.invalid`;
const HIL_SCORER2 = `v195.hil.scorer2.${STAMP}@example.invalid`;
const STAND_IN = `v195.standin.${STAMP}@example.invalid`;
const UMPIRE = `v195.umpire.${STAMP}@example.invalid`;
const NO_LIVE = "No live score for this match";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) { pass++; if (DEBUG) console.log("  ✓", n); } else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (text, params) => (await pool.query(text, params)).rows;

// ── The fixtures, as the owner ────────────────────────────────────
const fixture = (id, startsAt) => dbq(`
  INSERT INTO match (id, school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, format, overs, status)
  VALUES ($1, $2, '1XI', $3, '1XI', 'Westville Boys'' High', NULL, ${startsAt}, 'T20', 1, 'scheduled')`, [id, HIL, WES]);
await fixture(ONE, sqlAgo("1 minute"));
await fixture(LATE, sqlAgo("1 minute"));
// Group 3 needs a match of today's that is over an hour old (D5). From 00:00 to about 01:00 South African there is none,
// and a match of yesterday's reads "No score was kept" (lib/matchDay.js pastOf), rightly. In that hour alone the match
// starts two hours ago and group 3's screens are given a clock still on its day; the server's clock is never touched.
// SCORER_MISSING_AFTER_MIDNIGHT=1 takes that way at any hour.
const [late] = await dbq(`SELECT (now() - sa_today()::timestamp AT TIME ZONE 'Africa/Johannesburg') < interval '61 minutes' AS small_hours`);
const SMALL_HOURS = late.small_hours || !!process.env.SCORER_MISSING_AFTER_MIDNIGHT;
await fixture(NONE, SMALL_HOURS
  ? "least(now() - interval '2 hours', (sa_today() - 1 + time '22:30') at time zone 'Africa/Johannesburg')"
  : "greatest(now() - interval '2 hours', sa_today()::timestamp at time zone 'Africa/Johannesburg')");
/** Group 3's clock: 23:59 on the match's own day, or the real one. */
const clock = SMALL_HOURS
  ? (await dbq(`SELECT (sa_date(starts_at) + time '23:59') AT TIME ZONE 'Africa/Johannesburg' AS at FROM match WHERE id = $1`, [NONE]))[0].at : null;
if (clock) console.log("  (just after midnight: group 3's screens read the clock of the match's own day)");
await fixture(AWAY, sqlAgo("1 minute"));
await fixture(FLOOR, sqlAgo("1 minute"));
await dbq(`UPDATE match SET overs = 5 WHERE id = $1`, [LATE]);
for (const m of [ONE, LATE, NONE, AWAY, FLOOR]) {
  await dbq(`INSERT INTO match_squad (match_id, player_id, side, batting_no) VALUES
    ($1, 'aaaaaaaa-0000-0000-0000-000000000001', 'home', 1), ($1, 'aaaaaaaa-0000-0000-0000-000000000002', 'home', 2),
    ($1, 'aaaaaaaa-0000-0000-0000-000000000003', 'home', 3),
    ($1, 'bbbbbbbb-0000-0000-0000-000000000001', 'away', 1), ($1, 'bbbbbbbb-0000-0000-0000-000000000002', 'away', 2)`, [m]);
}
await dbq(`INSERT INTO match_toss (match_id, school_id, won_by, decision, called_at) VALUES ($1, $2, 'home', 'bat', now())`, [LATE, HIL]);
await dbq(`INSERT INTO feature_grant (key, school_id, granted, note) VALUES ('check_book', $1, true, 'The scorer-missing walk: on at Hilton')
           ON CONFLICT (key, school_id) DO UPDATE SET granted = true`, [HIL]);
const person = async (email, name, role, school, team = null, fixtureId = null) => {
  const [u] = await dbq(`INSERT INTO app_user (school_id, email, name, role, teams) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [school, email, name, role, team ? [team] : []]);
  if (role !== "none") await dbq(`INSERT INTO role_assignment (person_id, role, school_id, team_code, fixture_id) VALUES ($1, $2, $3, $4, $5)`, [u.id, role, school, team, fixtureId]);
  return u.id;
};
const wesId = await person(WES_SCORER, "K Mthembu", "scorer", WES, "1XI");
await person(HIL_SCORER2, "L Govender", "scorer", HIL);
const umpId = await person(UMPIRE, "P Botha", "official", HIL, null, ONE);
await dbq(`INSERT INTO match_official (match_id, school_id, duty, person_name, person_id) VALUES ($1, $2, 'umpire', 'P Botha', $3)`, [ONE, HIL, umpId]);
// The stand-in: an account with no role anywhere (a teacher, a parent); the office appoints him on the day.
const [standIn] = await dbq(`INSERT INTO app_user (school_id, email, name, role) VALUES ($1, $2, 'T Naidoo', 'scorer') RETURNING id`, [HIL, STAND_IN]);
// The public page of fixture 3, published by Hilton.
const [office] = await dbq(`SELECT id FROM app_user WHERE email = 'registrar@example.invalid'`);
await dbq(`INSERT INTO fixture_publication (match_id, side, school_id, team_code, published, set_by) VALUES ($1, 'home', $2, '1XI', true, $3)`, [NONE, HIL, office.id]);

// ── The servers ───────────────────────────────────────────────────
const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-scorer-missing-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
         PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "browser-scorer-missing-pseudonyms-0123456789abcdef", SERVE_CLIENT: "apps/web/dist" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try {
    const f = join("apps/web/dist", url === "/" ? "index.html" : url);
    body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type }); res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
for (let i = 0; i < 60; i++) { try { if ((await fetch(`${API}/api/health`)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 250)); }

const browser = await chromium.launch({ ...launchOptions() });
const until = async (page, fn, ms = 20000, step = 400) => {
  for (let t = 0; t < ms; t += step) { if (await fn()) return true; await page.waitForTimeout(step); }
  return !!(await fn());
};
const token = async (email, device) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, deviceId: device }) })).json()).token;
const get = async (path, tok) => { const r = await fetch(`${API}${path}`, { headers: tok ? { authorization: `Bearer ${tok}` } : {} }); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (path, tok, body = {}) => { const r = await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };

/** One phone, signed in by email (dev login), with its own storage and console trap. */
async function phone(email, label, opts = null) {
  const ctx = await browser.newContext(opts ?? {});
  await offline(ctx);
  const page = await ctx.newPage();
  if (opts?.clock) await page.clock.install({ time: opts.clock });
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/Failed to load resource|ERR_INTERNET_DISCONNECTED|403/.test(t)) return;
    errors.push(`console.error: ${t}`);
  });
  // A refused event, said: its reason is the walk's first clue.
  page.on("response", async (r) => {
    if (r.request().method() !== "POST" || !/\/events$/.test(new URL(r.url()).pathname)) return;
    const j = await r.json().catch(() => null);
    if (j?.refused?.length) errors.push(`refused: ${JSON.stringify(j.refused).slice(0, 300)}`);
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  const click = async (re, ms = 4000) => {
    const l = page.locator("button:not([disabled])", { hasText: re }).first();
    if (!(await l.count())) return false;
    try { await l.click({ timeout: ms }); } catch { return false; }
    await page.waitForTimeout(260);
    return true;
  };
  await click(/Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.fill("#login-email", email).catch(() => {});
  await click(/^Sign In$/, 5000);
  await afterReads(page, 2200);
  return { ctx, page, errors, click, label, text: () => page.$eval("body", (el) => el.innerText).catch(() => "") };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
/**
 * The floors on one element and everything in it: no text under 12px, nothing tapped under 44px, and (for the page)
 * no sideways scroll. Measured as drawn. @returns {Promise<{small: string[], tiny: string[], wide: boolean, found: boolean}>}
 */
const floors = (page, testid) => page.evaluate((id) => {
  const el = document.querySelector(`[data-testid="${id}"]`);
  if (!el) return { small: [], tiny: [], wide: false, found: false };
  const all = [el, ...el.querySelectorAll("*")];
  const small = all.filter((n) => n.childNodes && [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())
    && parseFloat(getComputedStyle(n).fontSize) < 12).map((n) => `${n.tagName}:${getComputedStyle(n).fontSize}`);
  const tiny = all.filter((n) => n.matches("button, a, [role=button]")).filter((n) => { const r = n.getBoundingClientRect(); return r.height < 43.99 || r.width < 43.99; })
    .map((n) => `${n.tagName}:${Math.round(n.getBoundingClientRect().width)}x${Math.round(n.getBoundingClientRect().height)}`);
  return { small, tiny, wide: document.documentElement.scrollWidth > window.innerWidth + 1, found: true };
}, testid);

/** Clear what the pad asks before it takes a delivery: the bowler, the batters, an over's end, the next innings. */
async function clearBlockers(who) {
  const page = who.page;
  for (let i = 0; i < 14; i++) {
    const body = await who.text();
    if (/Opening Bowler|Over \d+ Complete|who bowls/i.test(body)) {
      const choice = page.locator('[data-testid="bowler-choice"]:not([disabled])').first();
      if (await choice.count()) { try { await choice.click({ timeout: 1500 }); } catch { /* next */ } await page.waitForTimeout(500); continue; }
    }
    const nextBat = page.locator("button:not([disabled])", { hasText: /\bNEXT\b/i });
    if (await nextBat.count()) { try { await nextBat.first().click({ timeout: 1500 }); } catch { /* next */ } await page.waitForTimeout(500); continue; }
    if (/Available to Bat|Batting Order/i.test(body)) {
      const pick = page.locator("button:not([disabled])", { hasText: /^\s*\d+\s*\n?\s*[A-Z]/ }).first();
      if (await pick.count()) { try { await pick.click({ timeout: 1500 }); } catch { /* next */ } await page.waitForTimeout(500); continue; }
    }
    // The innings closed: its review, then the break's "Start 2nd Innings →".
    if (await tid(page, "review-confirm").count()) { await tid(page, "review-confirm").first().click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(700); continue; }
    if (await who.click(/Start 2nd Innings/, 1500)) { await page.waitForTimeout(700); continue; }
    return;
  }
}
async function basic(who) {
  if (await tid(who.page, "basic-pad").count()) return;
  await tid(who.page, "pad-menu").click({ timeout: 2500 }).catch(() => {});
  await tid(who.page, "pad-basic-scoring").click({ timeout: 2500 }).catch(() => {});
  await who.page.waitForTimeout(400);
}
const board = async (who) => ((await who.page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / })
  .first().textContent({ timeout: 1500 }).catch(() => "")) || "").trim();
async function face(who, f) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await clearBlockers(who);
    await basic(who);
    const before = await board(who);
    const btn = who.page.locator('[data-testid="basic-pad"] button:not([disabled])', { hasText: new RegExp(`^${f}$`) }).first();
    if (!(await btn.count())) continue;
    try { await btn.click({ timeout: 2500 }); } catch { continue; }
    await who.page.waitForTimeout(350);
    if ((await board(who)) !== before) return true;
  }
  return false;
}
const balls = async (who, faces) => { for (const f of faces) ok(`${who.label}: a ${f} taken`, await face(who, f)); };
const line = async (who) => ((await tid(who.page, "check-line").first().innerText({ timeout: 800 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
const waitLine = (who, re, ms = 45000) => until(who.page, async () => re.test(await line(who)), ms);
const inLog = async (m) => Number((await dbq(`select count(*) as n from ball_event where match_id = $1 and kind = 'ball'`, [m]))[0].n);

/** Matches, then this fixture's own "Start scoring" (the scorer's) or "Open v …" (anyone's). */
async function openFixture(who, m, how = "score") {
  await who.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(who.page, 1500);
  const got = await tid(who.page, `mc-${how}-${m}`).first().click({ timeout: 8000 }).then(() => true, () => false);
  await afterReads(who.page, 2500);
  return got;
}
/** The toss sheet: the line above it, then home wins and bats. */
async function toss(who) {
  const shown = await until(who.page, async () => (await tid(who.page, "toss-sheet").count()) > 0, 15000);
  const words = ((await tid(who.page, "toss-scorers").first().innerText({ timeout: 1000 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
  const f = await floors(who.page, "toss-scorers");
  ok(`${who.label}: the Scorers line above the toss keeps the type floor`, !f.found || f.small.length === 0, JSON.stringify(f));
  await tid(who.page, "toss-won-home").click({ timeout: 3000 }).catch(() => {});
  await tid(who.page, "toss-decision-bat").click({ timeout: 3000 }).catch(() => {});
  await tid(who.page, "toss-confirm").click({ timeout: 3000 }).catch(() => {});
  await afterReads(who.page, 1500);
  return { shown, words };
}

let A, H, W, S, U, F, X;
// SCORER_MISSING_ONLY=4,5 runs those groups alone (each stands on its own fixture).
const ONLY = (process.env.SCORER_MISSING_ONLY ?? "").split(",").filter(Boolean);
const runs = (n) => !ONLY.length || ONLY.includes(String(n));
try {
  const coach = await token("coach@example.invalid", "v195-coach-api");
  // ── 1 ──────────────────────────────────────────────────────────
  if (runs(1)) {
  group("1 · One scorer from the start to the result; the Scorers line said, nothing blocked");
  A = await phone("scorer@example.invalid", "home scorer");
  ok("Hilton's scorer opens the pad from his Match Centre", await openFixture(A, ONE), (await A.text()).slice(0, 300));
  const t1 = await toss(A);
  ok("the toss is asked (nothing waits for a second scorer)", t1.shown);
  ok("above the toss: 'Only you are scoring today · one book. The match can start.'", t1.words === "Only you are scoring today · one book. The match can start.", t1.words);
  ok("Hilton's scorer holds the pen", await until(A.page, async () => (await dbq(`select 1 from scoring_session where match_id = $1 and state = 'active'`, [ONE])).length === 1));
  const l1 = await get(`/api/matches/${ONE}/scorers`, coach);
  ok("the coach reads 'Scorers: home only · one book' while it is played", l1.status === 200 && l1.body?.line === "home_only" && l1.body?.books === "one", JSON.stringify(l1));
  await balls(A, ["2", "2", "2", "2", "2", "2"]);
  ok("his line: 'One scorer · no check book'", await waitLine(A, /One scorer · no check book/, 35000), await line(A));
  await balls(A, ["1", "1", "1", "1", "1", "1"]);
  await clearBlockers(A);   // the second innings' review: "That is right — close the innings"
  await afterReads(A.page, 1500);
  ok("two innings of one over each, every ball in the log", await until(A.page, async () => (await inLog(ONE)) === 12, 25000), String(await inLog(ONE)));
  // db/171: the pad's end screen puts the pen down once everything is sent; then the coach finishes.
  ok("the pad puts the pen down at its end screen", await until(A.page, async () => (await dbq(`select state from scoring_session where match_id = $1`, [ONE]))[0]?.state === "idle", 30000),
     JSON.stringify(await dbq(`select state from scoring_session where match_id = $1`, [ONE])));
  const fin = await post(`/api/matches/${ONE}/finalise`, coach);
  ok("the coach finishes it (D4: the finish only ends scoring)", fin.status === 200 && (fin.body?.state === "finished" || fin.body?.ok === true), JSON.stringify(fin));
  U = await phone(UMPIRE, "umpire");
  await U.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(U.page, 1500);
  ok("the umpire opens the finished fixture", await tid(U.page, `mc-open-${ONE}`).first().click({ timeout: 8000 }).then(() => true, () => false), (await U.text()).slice(0, 300));
  await afterReads(U.page, 2500);
  ok("he is offered Confirm result", await until(U.page, async () => (await tid(U.page, "mc-official-confirm").count()) > 0, 20000),
     ((await tid(U.page, "mc-official").first().innerText({ timeout: 1000 }).catch(() => "")) || ""));
  await tid(U.page, "mc-official-confirm").first().click({ timeout: 4000 }).catch(() => {});
  const books = ((await tid(U.page, "mc-official-books").first().innerText({ timeout: 4000 }).catch(() => "")) || "").trim();
  ok("his confirm sheet: 'Scorers' books: one book'", books === "Scorers' books: one book", books);
  await tid(U.page, "mc-official-confirm-go").first().click({ timeout: 4000 }).catch(() => {});
  ok("he confirms on the one book", await until(U.page, async () => /Confirmed and published/.test(await tid(U.page, "mc-official-said").first().innerText({ timeout: 1000 }).catch(() => ""))),
     await tid(U.page, "mc-official-said").first().innerText({ timeout: 1000 }).catch(() => ""));

  }
  // ── 2 ──────────────────────────────────────────────────────────
  if (runs(2)) {
  group("2 · A late second scorer joins from the start of the next over");
  H = await phone(HIL_SCORER2, "pen");
  ok("Hilton's second scorer opens the pad", await openFixture(H, LATE));
  ok("...and holds the pen", await until(H.page, async () => (await dbq(`select 1 from scoring_session where match_id = $1 and state = 'active'`, [LATE])).length === 1));
  await balls(H, ["1", "1", "1", "1", "1", "1", "1", "1"]);
  ok("the pen is in over 2 (eight balls in the log)", await until(H.page, async () => (await inLog(LATE)) === 8, 20000), String(await inLog(LATE)));
  W = await phone(WES_SCORER, "check");
  ok("Westville's scorer opens the fixture", await openFixture(W, LATE, "open"));
  ok("...is offered Keep the check book, and not the pen (a home pen is held)",
     await until(W.page, async () => (await tid(W.page, "mc-keep-check-book").count()) > 0, 15000) && (await tid(W.page, "mc-enter-scoring").count()) === 0, (await W.text()).slice(0, 300));
  await tid(W.page, "mc-keep-check-book").click({ timeout: 4000 }).catch(() => {});
  ok("his pad waits: 'joining from the start of over 3', never mid-over",
     await until(W.page, async () => /joining from the start of over 3/.test(await tid(W.page, "check-join-wait").first().innerText({ timeout: 1000 }).catch(() => "")), 20000), (await W.text()).slice(0, 300));
  await balls(H, ["1", "1", "1", "1"]);
  ok("when over 2 ends his pad joins, the score so far from the log (2 overs)",
     await until(W.page, async () => /, 2(\.0)? overs/.test(await board(W)), 30000), await board(W));
  ok("...and nothing of the log is sent as his", (await dbq(`select count(*)::int as n from ball_event_quarantine where match_id = $1 and kind = 'check'`, [LATE]))[0].n === 0);
  await balls(H, ["1", "2", "1", "2", "1", "2"]);
  await balls(W, ["1", "2", "1", "2", "1", "2"]);
  ok("the pen reads 'Two books from over 3 · 1 over compared · Over 3 agrees'", await waitLine(H, /Two books from over 3 · 1 over compared · Over 3 agrees/), await line(H));
  ok("the check book reads the same", await waitLine(W, /Two books from over 3 · 1 over compared · Over 3 agrees/), await line(W));
  const held = await dbq(`select body->>'fromSeq' as f from ball_event_quarantine where match_id = $1 and kind = 'check'`, [LATE]);
  ok("his check rows carry where he joined (fromSeq), every one of them", held.length >= 6 && held.every((r) => Number(r.f) >= 12), JSON.stringify(held));
  // The review of 11 Dec (High): his pad reopened — its saved log, a fresh outbox — never sends the log's
  // events as his. They were sent again as check rows: the book counted twice (base + held), "differ" falsely.
  const checkN = async () => (await dbq(`select count(*)::int as n from ball_event_quarantine where match_id = $1 and kind = 'check'`, [LATE]))[0].n;
  await clearBlockers(W);   // the over's end: his next bowler named, as he would before leaving
  await W.page.waitForTimeout(3000);
  const mine = await checkN();
  await tid(W.page, "exit-scorer").first().click({ timeout: 4000 }).catch(() => {});
  await afterReads(W.page, 1500);
  ok("he leaves his pad and reopens his check book", await openFixture(W, LATE, "open")
     && await tid(W.page, "mc-keep-check-book").first().click({ timeout: 8000 }).then(() => true, () => false), (await W.text()).slice(0, 300));
  ok("...his book as he left it, from his saved log (3 overs)", await until(W.page, async () => /, 3(\.0)? overs/.test(await board(W)), 20000), await board(W));
  ok("...never waiting to join again", (await tid(W.page, "check-join-wait").count()) === 0);
  await W.page.waitForTimeout(6000);   // the outbox's first flush, and a retry
  ok("...and nothing of the log is sent again as his (his rows still his six)", (await checkN()) === mine, `${await checkN()} rows, ${mine} before`);
  await balls(H, ["2", "1", "2", "1", "2", "1"]);
  await balls(W, ["2", "1", "2", "1", "2", "1"]);
  ok("over 4 is compared once, and agrees: 'Two books from over 3 · 2 overs compared · Over 4 agrees'",
     await waitLine(H, /Two books from over 3 · 2 overs compared · Over 4 agrees/), await line(H));
  ok("...on his pad too", await waitLine(W, /Two books from over 3 · 2 overs compared · Over 4 agrees/), await line(W));
  // The double count was the log's own events held again as his: none is, and every row says where he joined.
  const twice = (await dbq(`select count(*)::int as n from ball_event_quarantine q join ball_event b
                              on b.match_id = q.match_id and b.idempotency_key = substr(q.idempotency_key, 7)
                             where q.match_id = $1 and q.kind = 'check'`, [LATE]))[0].n;
  ok("...no event of the log is held as his (the book counted once), each row from where he joined",
     twice === 0 && (await checkN()) >= mine + 6
     && (await dbq(`select count(*)::int as n from ball_event_quarantine where match_id = $1 and kind = 'check' and (body->>'fromSeq')::int >= 12`, [LATE]))[0].n === await checkN(),
     `${twice} of the log's, ${await checkN()} rows, ${mine} before over 4`);

  }
  // ── 3 ──────────────────────────────────────────────────────────
  if (runs(3)) {
  group("3 · No scorer: the paper book, no live score; then a stand-in appointed on the day");
  const l3 = await get(`/api/matches/${NONE}/scorers`, coach);
  ok("the coach reads 'No one is scoring on SCRBRD · keep the paper book'", l3.body?.line === "nobody", JSON.stringify(l3));
  const pub = await get(`/api/public/matches/${NONE}`);
  ok("the public header: noLiveScore, a boolean and no reason", pub.status === 200 && pub.body?.match?.noLiveScore === true && !/scorer/i.test(JSON.stringify(pub.body)), JSON.stringify(pub).slice(0, 300));
  X = { page: await (await browser.newContext()).newPage(), label: "public", errors: [] };
  if (clock) await X.page.clock.install({ time: clock });
  X.page.on("pageerror", (e) => X.errors.push(`pageerror: ${e.message}`));
  X.page.on("console", (m) => { if (m.type() === "error") X.errors.push(`console.error: ${m.text()}`); });
  await X.page.goto(`${API}/live/${NONE}`, { waitUntil: "networkidle" });
  ok("the public page reads 'No live score for this match'", await until(X.page, async () => (await X.page.locator("body").innerText({ timeout: 2000 }).catch(() => "")).includes(NO_LIVE), 30000),
     (await X.page.locator("body").innerText({ timeout: 1000 }).catch(() => "")).slice(0, 300) + " | " + X.errors.slice(0, 3).join(" | "));
  F = await phone("parent@example.invalid", "family", clock && { clock });
  await F.page.locator("nav button", { hasText: /Matches|Fixtures/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(F.page, 2500);
  ok("the family reads 'No live score for this match'", await until(F.page, async () => (await F.text()).includes(NO_LIVE), 15000), (await F.text()).slice(0, 400));
  const parent = await token("parent@example.invalid", "v195-parent-api");
  ok("...and the family is never given the Scorers line", (await get(`/api/matches/${NONE}/scorers`, parent)).status === 403);
  // The stand-in (db/34): the director appoints, the office links, for this fixture only.
  const head = await token("sarah@example.invalid", "v195-head-api");
  const appointed = await post(`/api/matches/${NONE}/officials`, head, { officials: [{ duty: "scorer", name: "T Naidoo", personId: standIn.id }] });
  ok("the director appoints a stand-in scorer for this fixture", appointed.status === 200, JSON.stringify(appointed.body));
  const registrar = await token("registrar@example.invalid", "v195-office-api");
  const sheet = await get(`/api/read/officials?matchId=${NONE}`, registrar);
  const duty = (sheet.body?.rows ?? []).find((r) => r.duty === "scorer");
  const linked = await post(`/api/duties/${duty?.id}/link`, registrar);
  ok("the office links it: his authority, for this fixture alone", linked.status === 200 && !!linked.body?.assignmentId, JSON.stringify(linked.body));
  const [asg] = await dbq(`select fixture_id, role from role_assignment where person_id = $1 and active`, [standIn.id]);
  ok("...a scorer's assignment over this fixture only", asg?.fixture_id === NONE && asg.role === "scorer", JSON.stringify(asg));
  S = await phone(STAND_IN, "stand-in", clock && { clock });
  ok("the stand-in opens the pad", await openFixture(S, NONE), (await S.text()).slice(0, 300));
  const t3 = await toss(S);
  ok("...one book, the match can start", t3.words === "Only you are scoring today · one book. The match can start.", t3.words);
  await balls(S, ["1"]);
  ok("his first ball is in Hilton's log", await until(S.page, async () => (await inLog(NONE)) === 1, 20000));
  const pub2 = await get(`/api/public/matches/${NONE}`);
  ok("the public header no longer says no live score", pub2.body?.match?.noLiveScore === false, JSON.stringify(pub2.body?.match ?? {}).slice(0, 200));
  const l3b = await get(`/api/matches/${NONE}/scorers`, coach);
  ok("the coach reads 'Scorers: home only · one book'", l3b.body?.line === "home_only", JSON.stringify(l3b.body));

  }
  // ── 4 ──────────────────────────────────────────────────────────
  if (runs(4)) {
  group("4 · The away pen: no home pen at the start, Westville's scorer scores Hilton's log");
  W = await phone(WES_SCORER, "away pen");
  await W.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(W.page, 1500);
  await tid(W.page, `mc-open-${AWAY}`).first().click({ timeout: 8000 }).catch(() => {});
  await afterReads(W.page, 2500);
  ok("Westville's scorer is offered 'Take the pen', and why",
     await until(W.page, async () => /Take the pen/.test(await tid(W.page, "mc-enter-scoring").first().innerText({ timeout: 1000 }).catch(() => "")), 15000)
     && /No home scorer holds the pen/.test(await tid(W.page, "mc-take-pen-why").first().innerText({ timeout: 1000 }).catch(() => "")), (await W.text()).slice(0, 400));
  await tid(W.page, "mc-enter-scoring").first().click({ timeout: 4000 }).catch(() => {});
  await afterReads(W.page, 2500);
  const t4 = await toss(W);
  ok("his pad: the toss, 'one book, the match can start'", t4.shown && t4.words === "Only you are scoring today · one book. The match can start.", t4.words);
  await balls(W, ["4"]);
  ok("his ball is in Hilton's log, at Hilton", await until(W.page, async () => (await dbq(`select school_id from ball_event where match_id = $1 and kind = 'ball'`, [AWAY]))[0]?.school_id === HIL, 20000));
  // His toss goes through his own door once he holds the pen (the review of 11 Dec: "may" alone is refused).
  ok("his toss is recorded at Hilton, called by him", await until(W.page, async () => (await dbq(`select called_by from match_toss where match_id = $1`, [AWAY]))[0]?.called_by === wesId, 20000),
     JSON.stringify(await dbq(`select school_id, called_by, won_by, decision from match_toss where match_id = $1`, [AWAY])));
  const [start] = await dbq(`select payload from ball_event where match_id = $1 and kind = 'innings_start' order by seq limit 1`, [AWAY]);
  const squadIds = JSON.stringify(start?.payload?.squad ?? start?.payload ?? null);
  ok("Hilton bats with Hilton's eleven, never his own school's boys", /aaaaaaaa-0000-0000-0000-000000000001/.test(squadIds) && !/bbbbbbbb-/.test(JSON.stringify(start?.payload?.squad ?? [])), squadIds.slice(0, 300));
  const [pen] = await dbq(`select holder_id from match_away_pen where match_id = $1`, [AWAY]);
  ok("the away pen is his, for the match", pen?.holder_id === wesId, JSON.stringify(pen));
  const told = await dbq(`select required_capability, team_code, body from notification where subject_id = $1 and title = 'The away side''s scorer is keeping the book'`, [AWAY]);
  ok("Hilton's coach and director are told, with no name", told.length === 2 && told.every((n) => !/Mthembu/.test(n.body)), JSON.stringify(told));
  const l4 = await get(`/api/matches/${AWAY}/scorers`, coach);
  ok("the coach reads 'Scorers: away only · one book'", l4.body?.line === "away_only", JSON.stringify(l4.body));
  const ump = await token(UMPIRE, "v195-ump-api");
  const umpClaim = await post(`/api/matches/${AWAY}/session/claim`, ump, { device: "v195-ump-api" });
  ok("the umpire may not take the pen", umpClaim.body?.ok !== true && umpClaim.body?.reason === "no_capability", JSON.stringify(umpClaim.body));

  }
  // ── 6 ──────────────────────────────────────────────────────────
  // The review of 11 Dec (Low): a home claim and the away pen's claim at once were answered 40P01, deadlock
  // detected. Two connections, as the application role, each in its own transaction: the first claims and
  // holds its transaction open; the second claims, and must be waiting on a lock (a real race); the first
  // commits. Each order, on a match with no session yet and on one whose session is idle. Never a deadlock:
  // the first holds the pen, the second reads lease_active.
  if (runs(6)) {
  group("6 · The home pen and the away pen claim at once: never a deadlock; the second reads lease_active");
  const [homeScorer] = await dbq(`SELECT id FROM app_user WHERE email = 'scorer@example.invalid'`);
  const asApp = async (user, device) => {
    const c = new pg.Client({ connectionString: appUrl() });
    await c.connect();
    await c.query("begin");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.device_id', $2, true)", [user, device]);
    return c;
  };
  const claimOn = (c, m, device) => c.query("select ok, reason, epoch from scoring_claim($1, $2)", [m, device]).then((r) => r.rows[0], (e) => ({ error: e.code, message: e.message }));
  for (const [firstSide, idle] of [["home", false], ["away", false], ["home", true], ["away", true]]) {
    const m = randomUUID();
    await fixture(m, sqlAgo("1 minute"));
    if (idle) await dbq(`INSERT INTO scoring_session (match_id, school_id) VALUES ($1, $2)`, [m, HIL]);
    const home = { c: await asApp(homeScorer.id, "v195-race-home"), device: "v195-race-home", user: homeScorer.id };
    const away = { c: await asApp(wesId, "v195-race-away"), device: "v195-race-away", user: wesId };
    const [first, second] = firstSide === "home" ? [home, away] : [away, home];
    const label = `${firstSide} first, ${idle ? "an idle session" : "no session yet"}`;
    const r1 = await claimOn(first.c, m, first.device);
    const p2 = claimOn(second.c, m, second.device);
    let waited = false;
    for (let t = 0; t < 50 && !waited; t++) {
      waited = (await dbq(`select count(*)::int n from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'`, [second.c.processID]))[0].n === 1;
      if (!waited) await new Promise((r) => setTimeout(r, 100));
    }
    await first.c.query(r1?.ok ? "commit" : "rollback");
    const r2 = await p2;
    await second.c.query(r2?.error ? "rollback" : "commit").catch(() => {});
    await home.c.end(); await away.c.end();
    const [s] = await dbq(`select holder_user_id, state from scoring_session where match_id = $1`, [m]);
    const pen = (await dbq(`select holder_id from match_away_pen where match_id = $1`, [m]))[0]?.holder_id ?? null;
    ok(`${label}: the second claim waited on the first (a real race)`, waited);
    ok(`${label}: the first holds the pen`, r1?.ok === true && s?.state === "active" && s?.holder_user_id === first.user, JSON.stringify({ r1, s }));
    ok(`${label}: the second reads lease_active, never a deadlock`, r2?.ok === false && r2?.reason === "lease_active", JSON.stringify(r2));
    ok(`${label}: the away pen is recorded only where it was taken`, firstSide === "away" ? pen === wesId : pen === null, String(pen));
  }

  }
  // ── 7 ──────────────────────────────────────────────────────────
  // The review of 11 Dec (High): a keeper whose book the server holds from ball one, opening it on a fresh
  // phone mid-over, is not a late joiner: no wait for the over to end, no late start, nothing sent from one.
  if (runs(7)) {
  group("7 · A keeper from ball one on a fresh phone is never a late joiner");
  const BALL1 = randomUUID();
  await fixture(BALL1, sqlAgo("1 minute"));
  await dbq(`UPDATE match SET overs = 5 WHERE id = $1`, [BALL1]);
  await dbq(`INSERT INTO match_squad (match_id, player_id, side, batting_no) VALUES
    ($1, 'aaaaaaaa-0000-0000-0000-000000000001', 'home', 1), ($1, 'aaaaaaaa-0000-0000-0000-000000000002', 'home', 2),
    ($1, 'aaaaaaaa-0000-0000-0000-000000000003', 'home', 3),
    ($1, 'bbbbbbbb-0000-0000-0000-000000000001', 'away', 1), ($1, 'bbbbbbbb-0000-0000-0000-000000000002', 'away', 2)`, [BALL1]);
  await dbq(`INSERT INTO match_toss (match_id, school_id, won_by, decision, called_at) VALUES ($1, $2, 'home', 'bat', now())`, [BALL1, HIL]);
  const P7 = await phone(HIL_SCORER2, "pen 7");
  ok("Hilton's scorer holds the pen", (await openFixture(P7, BALL1))
     && await until(P7.page, async () => (await dbq(`select 1 from scoring_session where match_id = $1 and state = 'active'`, [BALL1])).length === 1));
  const K7 = await phone(WES_SCORER, "check 7");
  ok("Westville's scorer keeps the check book from ball one", (await openFixture(K7, BALL1, "open"))
     && await until(K7.page, async () => (await tid(K7.page, "mc-keep-check-book").count()) > 0, 15000)
     && await tid(K7.page, "mc-keep-check-book").first().click({ timeout: 4000 }).then(() => true, () => false));
  await afterReads(K7.page, 2500);
  ok("...his pad never waits to join (nothing bowled yet)", (await tid(K7.page, "check-join-wait").count()) === 0);
  await balls(P7, ["1", "1"]);
  await balls(K7, ["1", "1"]);
  const rows7 = async () => dbq(`select (body ? 'fromSeq') as late from ball_event_quarantine where match_id = $1 and kind = 'check'`, [BALL1]);
  ok("his two balls are held as his book, from ball one", await until(K7.page, async () => (await rows7()).length >= 2, 20000)
     && (await rows7()).every((r) => !r.late), JSON.stringify(await rows7()));
  await balls(P7, ["1"]);   // the over in play: a late joiner would wait for it to end
  await K7.ctx.close();
  const K7b = await phone(WES_SCORER, "check 7, fresh phone");
  ok("he opens his check book on a fresh phone, mid-over", (await openFixture(K7b, BALL1, "open"))
     && await until(K7b.page, async () => (await tid(K7b.page, "mc-keep-check-book").count()) > 0, 15000)
     && await tid(K7b.page, "mc-keep-check-book").first().click({ timeout: 4000 }).then(() => true, () => false));
  await afterReads(K7b.page, 3000);
  await K7b.page.waitForTimeout(4000);
  ok("...it never waits for the over in play to end (he is not a late joiner)", (await tid(K7b.page, "check-join-wait").count()) === 0,
     (await K7b.text()).slice(0, 200));
  ok("...nor takes a late start", (await K7b.page.evaluate((m) => { try { return localStorage.getItem(`scrbrd.checkFrom.${m}`); } catch { return "unreadable"; } }, BALL1)) === null);
  ok("...nor sends anything as from a later over", (await rows7()).every((r) => !r.late), JSON.stringify(await rows7()));
  await K7b.ctx.close();
  await P7.ctx.close();
  }
  // ── 5 ──────────────────────────────────────────────────────────
  if (runs(5)) {
  group("5 · The floors: 390 and 1366, both themes, reduced motion");
  for (const [label, opts] of [["390, dark, reduced motion", { viewport: { width: 390, height: 844 }, colorScheme: "dark", reducedMotion: "reduce" }],
                               ["1366, light", { viewport: { width: 1366, height: 900 }, colorScheme: "light" }]]) {
    const P = await phone(WES_SCORER, `away scorer at ${label}`, opts);
    await P.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
    await afterReads(P.page, 1500);
    await tid(P.page, `mc-open-${FLOOR}`).first().click({ timeout: 8000 }).catch(() => {});
    await afterReads(P.page, 2500);
    ok(`${label}: Take the pen is offered`, await until(P.page, async () => /Take the pen/.test(await tid(P.page, "mc-enter-scoring").first().innerText({ timeout: 1000 }).catch(() => "")), 15000));
    const b = await floors(P.page, "mc-enter-scoring"), why = await floors(P.page, "mc-take-pen-why");
    const h = await tid(P.page, "mc-enter-scoring").first().boundingBox().catch(() => null);
    ok(`${label}: the button is 44px or more, its words 12px or more`, (h?.height ?? 0) >= 43.99 && b.small.length === 0, JSON.stringify({ h, b }));
    ok(`${label}: the reason beside it is 12px or more`, why.found && why.small.length === 0, JSON.stringify(why));
    ok(`${label}: no sideways scroll`, !b.wide, JSON.stringify(b));
    const scheme = await P.page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const motion = await P.page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
    ok(`${label}: drawn in the device's theme${opts.reducedMotion ? ", motion reduced" : ""}`, scheme === opts.colorScheme && motion === (opts.reducedMotion === "reduce"));
    ok(`${label}: no console errors`, P.errors.length === 0, P.errors.slice(0, 3).join(" | "));
    await P.ctx.close().catch(() => {});
  }

  }
  for (const w of [A, H, W, S, U, F]) if (w) ok(`no console errors on the ${w.label}'s phone`, w.errors.length === 0, w.errors.slice(0, 3).join(" | "));
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", e?.stack ?? e);
} finally {
  if (fail && DEBUG) for (const w of [A, H, W, S, U, F]) if (w) console.log(`[${w.label}]`, (await w.text()).slice(0, 800));
  if (apiErr.length && DEBUG) console.log(apiErr.join("").slice(-2000));
  await browser.close().catch(() => {});
  apiProc.kill();
  web.close();
  await pool.end();
}
console.log(`\n${"─".repeat(52)}\nSCORER MISSING (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
