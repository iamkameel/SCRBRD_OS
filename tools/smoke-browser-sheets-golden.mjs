#!/usr/bin/env node
/**
 * The golden log for the pad's sheets (redesign slice 22, PR b; DESIGN_DIRECTION_SLICES §7 "Tests").
 *
 * A scripted over on a real fixture, at a phone's 390 × 844, that goes through every sheet of the family the
 * slice reshaped: penalty runs to the batting side, a short run, a delivery not counted, runs not a boundary,
 * and a batter retired hurt (then who comes in). The server's event log is then written down, every id and
 * timestamp replaced by a stable token, and held to tools/golden/pad-sheets.json — which was recorded by this
 * same walk against main's build, BEFORE the sheets changed shape. Same taps, same answers, the same log:
 * the shape of a sheet may move its buttons, never what it records or in what order.
 *
 * The walk answers each sheet as a scorer would on either build: where the new shape asks for the act's
 * button after the choice (runs, not a boundary), it taps it; where it is absent (main), the choice records.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-sheets-golden.mjs
 *   GOLDEN_WRITE=1 GOLDEN_DIST=/main/build/dist node tools/smoke-browser-sheets-golden.mjs   record the golden from main's build
 *   GOLDEN_SHOTS=/some/dir node tools/smoke-browser-sheets-golden.mjs                       keep a picture of each sheet
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

// The pad opens 30 minutes before the match (db/253), and the seed's are days ahead.
await padOpensOn("77777777-0000-0000-0000-000000000002");

const WEB_PORT = port(5366);
const API_PORT = port(8818);
const API = `http://127.0.0.1:${API_PORT}`;
const DIST = process.env.GOLDEN_DIST || "apps/web/dist";
const GOLDEN = "tools/golden/pad-sheets.json";
const WRITE = process.env.GOLDEN_WRITE === "1";
const SHOTS = process.env.GOLDEN_SHOTS || null;
const MATCH = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse: nothing scored in the seed
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 600)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-golden-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join(DIST, url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(DIST, "index.html")); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
const serverEvents = async () => (await dbq(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [MATCH])).map(fromRow);

/**
 * The log as it can be compared across two runs: no event id, time or sequence number, and every id-like value
 * (an event's, a player's, a typed bowler's) a token by first appearance — so the same player in the same places
 * reads the same, and a reference to an earlier event names that event.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DROP = new Set(["clientTs", "seq", "serverTs", "createdAt", "receivedAt", "deviceId", "device_id"]);
function canonical(events) {
  const tokens = new Map();
  const tok = (v) => { if (!tokens.has(v)) tokens.set(v, `#${tokens.size}`); return tokens.get(v); };
  events.forEach((e) => { if (e.id) tok(e.id); });
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.keys(v).sort().filter((k) => !DROP.has(k)).map((k) => [k, walk(v[k])]));
    }
    if (typeof v === "string" && (tokens.has(v) || UUID.test(v) || /^(typed|local|tmp)[-:]/i.test(v))) return tok(v);
    return v;
  };
  return events.map(walk);
}

const browser = await chromium.launch({ ...launchOptions() });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await offline(ctx);
const page = await ctx.newPage();
watchReads(page);
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

const text = () => page.$eval("body", (el) => el.innerText);
const click = async (re, ms = 3000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
const tid = (id) => page.locator(`[data-testid="${id}"]`);
const has = async (id) => (await tid(id).count()) > 0;
const tap = async (id, ms = 4000) => { await tid(id).first().click({ timeout: ms }); await page.waitForTimeout(350); };
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };
/** Waits for the server to hold `n` more rows than `before`, bounded. */
const landed = async (before, n = 1) => {
  for (const deadline = Date.now() + 12000; (await serverEvents()).length < before + n && Date.now() < deadline;) await page.waitForTimeout(150);
  await page.waitForTimeout(400);
};
const openMenu = async (item) => { await tap("pad-menu"); await tid(item).first().scrollIntoViewIfNeeded().catch(() => {}); await tap(item); await page.waitForTimeout(300); };
const nameBowler = async (name) => {
  await page.locator("input[aria-label='Bowler name']").first().fill(name);
  await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 3000 });
  await page.waitForTimeout(500);
};
const sendNext = async () => {
  const next = page.locator('[data-testid="batter-choice"][data-next]:not([disabled])').first();
  if (!(await next.count())) return false;
  const before = (await serverEvents()).length;
  await next.click({ timeout: 2000 });
  await landed(before);
  return true;
};
const score = async (v) => { const before = (await serverEvents()).length; await tap((v ? `run-${v}` : "key-dot"), 3000); await landed(before); };
/** Taps the act's button if this build's sheet has one (the new shape); on main the choice itself recorded. */
const confirmIf = async (id) => { if (await has(id)) await tap(id); };

try {
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await dbq(`insert into match_toss (match_id, school_id, won_by, decision)
             select id, school_id, 'home', 'bat' from match where id = $1 on conflict (match_id) do nothing`, [MATCH]);
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });

  group(`The fixture, at 390 × 844 (${DIST})`);
  await click(/Get Started|Log In/, 5000);
  await page.waitForTimeout(600);
  await click(/Scorer/, 4000);
  await click(/^Sign In$/, 5000);
  await page.waitForTimeout(2200);
  await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
  await afterReads(page, 1200);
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
  await page.setViewportSize({ width: 390, height: 844 });
  for (let i = 0; i < 10; i++) {
    const sheet = (await page.locator('[role="dialog"]').count()) > 0;
    if (sheet && await sendNext()) continue;
    if (sheet && /Opening Bowler/i.test(await text())) { await nameBowler("A Nel"); continue; }
    if (!sheet && await has("scoring-blocked-fix")) { await tap("scoring-blocked-fix"); continue; }
    if (!sheet && !(await has("scoring-blocked"))) break;
    await page.waitForTimeout(500);
  }
  if (!(await has("basic-pad"))) { await tap("pad-menu"); await tap("pad-basic-scoring"); await page.waitForTimeout(300); }
  ok("the pad is ready on Basic Scoring", (await has("basic-pad")) && !(await has("scoring-blocked")), (await text()).slice(0, 300));
  await page.waitForTimeout(1500);

  group("An over through every sheet of the family");
  await score(1); await score(0);

  // Penalty runs: five to the batting side, the helmet struck.
  let before = (await serverEvents()).length;
  await openMenu("pad-penalty");
  await tap("penalty-side-batting");
  await tap("penalty-reason-helmet_struck");
  await shot("1-penalty");
  await tap("penalty-award");
  await landed(before);
  ok("penalty runs: one row more", (await serverEvents()).length === before + 1);

  // A short run: a fair ball, no runs, five to the fielding side (and, under the 4th Edition, who faces).
  before = (await serverEvents()).length;
  await openMenu("pad-short-run");
  if (await has("faces-next-striker")) await tap("faces-next-striker");
  await shot("2-short-run");
  await tap("short-run-confirm");
  await landed(before, 2);
  ok("a short run: two rows more", (await serverEvents()).length === before + 2);

  // A delivery not counted: the fielder fielded it illegally, two runs stand, five to the batting side.
  before = (await serverEvents()).length;
  await openMenu("pad-penalty");
  await tap("penalty-side-batting");
  await tap("penalty-not-in-over");
  await tap("not-in-over-reason-illegal_fielding");
  await tap("not-in-over-runs-2");
  if (await has("faces-next-striker")) await tap("faces-next-striker");
  await shot("3-not-in-over");
  await tap("not-in-over-confirm");
  await landed(before, 2);
  ok("a delivery not counted: two rows more", (await serverEvents()).length === before + 2);

  // Runs, not a boundary: five, all run.
  before = (await serverEvents()).length;
  await openMenu("pad-not-boundary");
  await tap("not-boundary-5");
  await shot("4-not-boundary");
  await confirmIf("not-boundary-confirm");
  await landed(before);
  ok("runs, not a boundary: one row more", (await serverEvents()).length === before + 1);

  // Retired hurt: the striker goes off, and the next in the order comes in.
  before = (await serverEvents()).length;
  await openMenu("pad-retire-hurt");
  await tap("retire-pick-striker");
  await shot("5-retire");
  await tap("retire-confirm");
  await landed(before);
  await sendNext();
  ok("retired hurt, and who comes in: two rows more", (await serverEvents()).length === before + 2);
  await score(0);

  group("The log, against the golden one");
  const log = canonical(await serverEvents());
  if (WRITE) {
    await mkdir("tools/golden", { recursive: true });
    await writeFile(GOLDEN, JSON.stringify(log, null, 1) + "\n");
    console.log(`  wrote ${GOLDEN}: ${log.length} events`);
    ok("the golden log is written", log.length > 10);
  } else {
    const golden = JSON.parse(await readFile(GOLDEN, "utf8"));
    ok(`the same number of events (${log.length})`, log.length === golden.length, `${log.length} vs ${golden.length}`);
    const at = log.findIndex((e, i) => JSON.stringify(e) !== JSON.stringify(golden[i]));
    ok("...event for event, field for field, in the same order", at === -1 && log.length === golden.length,
       at === -1 ? "" : `first difference at ${at}: ${JSON.stringify(log[at])} vs ${JSON.stringify(golden[at])}`);
    ok("...and the log uses every sheet: penalty, short run, not counted, not a boundary, retire",
       ["penalty", "retire"].every((k) => log.some((e) => e.kind === k)) && log.some((e) => e.notBoundary === true || e.boundary === false));
  }
  ok("no page error", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok(`the walk threw: ${e.message}`, false, e.stack);
} finally {
  await browser.close();
  web.close();
  api.kill();
  await pool.end();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-1500));
console.log(`\n${"─".repeat(52)}\nSHEETS GOLDEN LOG: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
