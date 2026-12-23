#!/usr/bin/env node
/**
 * The Season History Archive, from a browser. up11.
 *
 * Seasons and competitions were modelled and readable long before this walk
 * — tools/smoke-season.mjs proves `/read/seasons` and `/read/competitions`
 * against the API directly. Nothing before this proved a PERSON could ever
 * see a year next to what happened in it: `grep -rn "season" apps/web/src/
 * views` found the label threaded through fixtures and competitions, never a
 * screen that let someone choose a season and look at it.
 *
 * apps/web/src/views/SeasonHistoryView.jsx is that screen, mounted as a
 * "History" tab on Leagues. This walk drives it as the director of sport —
 * school-scoped rather than the coach's team-scoped view (smoke-read.mjs:
 * "a team-scoped coach sees only their team's fixtures"), which is what a
 * year-on-year archive should be — against the real seeded seasons
 * (db/98_seed_pilot.sql's school-level rows run 2024 to 2030 — see
 * db/08_schema_programme.sql — with the school's own year current), and
 * asks three questions a curl command at /read/seasons cannot:
 *
 *   1. Do the seeded seasons render at all, with the current one marked?
 *   2. Choosing a season with real cricket in it (2026: the seeded KZN
 *      Schools T20 League, and the seeded fixtures) shows that competition,
 *      its real standings, and its real fixtures.
 *   3. Choosing a season with nothing recorded (2024) shows an HONEST empty
 *      state for both — not the other season's rows left on screen, and not
 *      an invented one.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-seasons.mjs
 *   BROWSER_SEASONS_DEBUG=1 node tools/smoke-browser-seasons.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destByWord } from "./walk-nav.mjs";

const WEB_PORT = port(4345);
const API_PORT = port(8845);
const API = `http://127.0.0.1:${API_PORT}`;
const DEBUG = !!process.env.BROWSER_SEASONS_DEBUG;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-seasons-secret",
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

const browser = await chromium.launch({ ...launchOptions() });

async function open() {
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
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}

const text = (page) => page.$eval("body", (el) => el.innerText);
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, who) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await click(page, who, 4000);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
async function nav(page, label) {
  // GA-I30: Leagues is a section of the Competitions home, not a menu entry of its own.
  if (/Leagues/.test(String(label))) {
    if (!(await nav(page, /^Competitions\d*$/))) return false;
    const s = page.locator('[data-testid="home-competitions-section-leagues"]');
    if (!(await s.count())) return false;
    try { await s.click({ timeout: 6000 }); } catch { return false; }
    await afterReads(page, 1500);
    return true;
  }
  const l = (await destByWord(page, label));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
// The seed dates its four fixtures from the day it runs (db/98: 14 and 7 days
// ago, 3 and 10 days ahead), so near New Year they fall in two seasons, and
// from January the league's season, 2026, is no longer the current one. What
// each season should show is therefore read from the database, by the school's
// own calendar, never assumed.
const db = new pg.Client({ connectionString: ownerUrl() });
await db.connect();
const thisYear = (await db.query("SELECT extract(year FROM sa_today())::text AS y")).rows[0].y;
const LEAGUE_YEAR = "2026";
const EMPTY_YEAR = "2024";
const seeded = (await db.query(
  `SELECT opponent, extract(year FROM starts_at AT TIME ZONE 'Africa/Johannesburg')::text AS y
     FROM match WHERE id::text LIKE '77777777-0000-0000-0000-00000000000%'`)).rows;
await db.end();
const seededIn = (y) => seeded.filter((m) => m.y === y).map((m) => m.opponent);

const archive = (page) => page.locator('[data-testid="season-history"]');
/** Click a season button by its label, scoped to the season list so a year
 *  that also appears elsewhere on screen (a fixture's date, say) is not
 *  matched instead. */
const seasonBtn = (page, label) => page.locator('[data-testid="season-list"] button', { hasText: label }).first();

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  group("The director of sport opens Leagues and the Season History tab");
  const dos = await open();
  ok("the director of sport signs in", await signIn(dos.page, /sarah@example\.invalid|Director/));
  ok("the Leagues screen opens", await nav(dos.page, /Leagues/));
  ok("the History tab is offered", await click(dos.page, /^History$/i, 4000));
  await afterReads(dos.page, 1200);
  ok("the archive renders", await archive(dos.page).count() === 1);

  group("Every seeded school season is on the list, the current one marked");
  const listText = await archive(dos.page).innerText();
  if (DEBUG) console.log("[debug] archive on open:\n" + listText);
  for (const y of ["2024", "2025", "2026", "2027", "2028", "2029", "2030"]) {
    ok(`season ${y} is listed`, await seasonBtn(dos.page, y).count() >= 1, listText.slice(0, 200));
  }
  const currentBadgeCount = await dos.page.locator('[data-testid="season-current"]').count();
  ok("exactly one season is marked current", currentBadgeCount === 1, String(currentBadgeCount));
  // Badge renders its text upper-cased (see ui/primitives.jsx), which
  // innerText reflects — hence /i rather than the literal "Current".
  ok(`...and it is ${thisYear}, the season sa_today() falls in`, new RegExp(`${thisYear}[\\s\\S]{0,40}Current`, "i").test(listText), listText.slice(0, 300));

  /** Every seeded fixture of one season is on screen, by its opponent, and no other season's is. */
  const fixturesOf = async (y) => {
    const want = seededIn(y), others = seeded.map((m) => m.opponent).filter((o) => !want.includes(o));
    const rows = await dos.page.locator('[data-testid^="season-fixture-"]').allInnerTexts();
    ok(`every seeded fixture of ${y} is shown, and only those (${want.length})`, rows.length === want.length, `${rows.length}: ${rows.join(" | ").slice(0, 300)}`);
    ok("...naming the real opponents, not mock ones", want.every((o) => rows.some((r) => r.includes(o))), rows.join(" | ").slice(0, 300));
    ok("...and none of another season's", !others.some((o) => rows.some((r) => r.includes(o))), rows.join(" | ").slice(0, 300));
  };
  const leagueShown = (t) => {
    ok("the seeded league is named", /KZN Schools T20 League/.test(t), t.slice(0, 500));
    ok("...with its real standings — both entrants, not invented ones", /Hilton 1st XI/.test(t) && /Westville 1st XI/.test(t));
    ok("...and their real points", /\b8\b/.test(t) && /\b6\b/.test(t));
  };

  group("The seed is what this walk expects");
  ok("four fixtures are seeded, none of them in the season used as the empty one", seeded.length === 4 && !seededIn(EMPTY_YEAR).length, JSON.stringify(seeded));

  group(`${thisYear} opens by default (the current season) with its real fixtures`);
  await fixturesOf(thisYear);

  group(`${LEAGUE_YEAR}, the league's season, shows its real competition and fixtures`);
  ok(`${LEAGUE_YEAR} is chosen`, await seasonBtn(dos.page, LEAGUE_YEAR).click().then(() => true).catch(() => false));
  await afterReads(dos.page, 900);
  leagueShown(await archive(dos.page).innerText());
  await fixturesOf(LEAGUE_YEAR);

  group(`Choosing a season with nothing recorded shows an honest empty state, not ${LEAGUE_YEAR}'s rows left over`);
  ok(`${EMPTY_YEAR} is chosen`, await seasonBtn(dos.page, EMPTY_YEAR).click().then(() => true).catch(() => false));
  await afterReads(dos.page, 900);
  const empty = await archive(dos.page).innerText();
  if (DEBUG) console.log(`[debug] archive on ${EMPTY_YEAR}:\n` + empty);
  ok(`no competitions are claimed for ${EMPTY_YEAR}`, empty.includes(`No competitions recorded for ${EMPTY_YEAR}`), empty.slice(0, 400));
  ok(`no fixtures are claimed for ${EMPTY_YEAR}`, empty.includes(`No fixtures recorded for ${EMPTY_YEAR}`));
  ok(`${LEAGUE_YEAR}'s league does not linger on screen`, !/KZN Schools T20 League/.test(empty));
  ok("no season's fixtures linger on screen", !seeded.some((m) => empty.includes(m.opponent)));

  group(`Choosing ${LEAGUE_YEAR} again brings its competition and fixtures straight back`);
  ok(`${LEAGUE_YEAR} is chosen again`, await seasonBtn(dos.page, LEAGUE_YEAR).click().then(() => true).catch(() => false));
  await afterReads(dos.page, 900);
  leagueShown(await archive(dos.page).innerText());
  await fixturesOf(LEAGUE_YEAR);

  ok("no console errors on the director of sport's session", dos.errors.length === 0, dos.errors.join(" | "));

  await dos.ctx.close().catch(() => {});
} catch (e) {
  ok(`the browser seasons walk threw: ${e.message?.slice(0, 160)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
} finally {
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill("SIGTERM");
}

if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER SEASONS SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
