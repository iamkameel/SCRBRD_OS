#!/usr/bin/env node
/**
 * Grounds, from a browser (Stitch slice 32): the groundkeeper's day, and a ground's page for everyone who may open it.
 *
 *   1. A groundkeeper (facility.manage, no team.manage) lands on Today's grounds on a phone: each ground with a status
 *      word, today's fixture on it (its sides and time), the next fixture after today, a closure and the clash it makes.
 *      No child appears. He opens the ground's page from it.
 *   2. A coach opens the ground's page by address: schedule, last pitch report and closures, at 1366 and at 390, with
 *      none of the controls that change anything, and the API refuses his write to a closure.
 *   3. A groundkeeper does have those controls (the report button, the slots tab).
 *
 * No seeded account holds `facilities`, so this walk mints one (as smoke-browser-dayof.mjs does): test-only, never seeded.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-grounds.mjs
 * Screenshots go to $S32_SHOTS (default: ./s32-shots).
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5320);
const API_PORT = port(8820);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const GROUND_ID = "ffffffff-0000-0000-0000-000000000001";  // Gordon Sherwood Oval
const SHOTS = process.env.S32_SHOTS || "s32-shots";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-grounds-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });
let FROZEN_MS;

async function open(width, path = "/") {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  // The page's clock is pinned to the SA day the fixtures below were seeded under (as smoke-browser-dayof.mjs does).
  await page.addInitScript(`(() => { const F = ${FROZEN_MS}; const R = Date;
    class FD extends R { constructor(...a) { a.length === 0 ? super(F) : super(...a); } static now() { return F; } }
    // eslint-disable-next-line no-global-assign
    Date = FD; })();`);
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const text = (page) => page.$eval("body", (el) => el.innerText);
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  const re = new RegExp(email.replace(/[.]/g, "\\."));
  if (!(await click(page, re, 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
/** Every tappable control is at least 44px, and no text is under 12px. */
async function floors(page, what) {
  const small = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('[data-testid="os-main"] button, [data-testid="os-main"] a')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height && r.height < 43.99) bad.push(`${(el.innerText || el.getAttribute("aria-label") || "").slice(0, 24)} ${Math.round(r.height)}px`);
    }
    return bad;
  });
  const tiny = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('[data-testid="os-main"] *')) {
      if (el.children.length === 0 && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 12) bad.push(el.textContent.trim().slice(0, 24));
    }
    return bad;
  });
  ok(`${what}: every control is 44px to tap`, small.length === 0, small.slice(0, 4).join("; "));
  ok(`${what}: no text under 12px`, tiny.length === 0, tiny.slice(0, 4).join("; "));
}

try {
  await mkdir(SHOTS, { recursive: true });
  const SA_TODAY = process.env.SCRBRD_SMOKE_NOW ? new Date(process.env.SCRBRD_SMOKE_NOW) : (await dbq(`select sa_today() as today`))[0].today;
  const [Y, M, D] = [SA_TODAY.getUTCFullYear(), SA_TODAY.getUTCMonth(), SA_TODAY.getUTCDate()];
  FROZEN_MS = Date.UTC(Y, M, D, 12, 0, 0);
  const at = (days, h, m = 0) => new Date(Date.UTC(Y, M, D + days, h, m)).toISOString();
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── The ground's day, as the database holds it ──────────────────────
  const todayId = (await dbq(
    `insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
     values ($1, '1XI', 'Grounds Walk Today XI', $2, $3, 'T20', 20, 'scheduled') returning id`, [HIL, GROUND_ID, at(0, 9)]))[0].id;
  const nextId = (await dbq(
    `insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
     values ($1, '2XI', 'Grounds Walk Next XI', $2, $3, 'T20', 20, 'scheduled') returning id`, [HIL, GROUND_ID, at(1, 8)]))[0].id;
  const pastId = (await dbq(
    `insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
     values ($1, '1XI', 'Grounds Walk Past XI', $2, $3, 'T20', 20, 'complete') returning id`, [HIL, GROUND_ID, at(-4, 9)]))[0].id;
  await dbq(`insert into match_pitch_report (match_id, school_id, surface, grass, bounce, pace, favours, notes, reported_at)
             values ($1, $2, 'firm', 'light', 'even', 'quick', 'seam', 'Rolled on Tuesday.', $3)`, [pastId, HIL, at(-4, 6)]);
  const closureId = (await dbq(
    `insert into ground_closure (ground_id, closed_from, closed_to, reason) values ($1, $2, $3, 'Outfield being reseeded') returning id`,
    [GROUND_ID, at(0, 6), at(0, 22)]))[0].id;
  ok("a fixture today, the next one, a played one with a pitch report, and a closure are seeded", !!todayId && !!nextId && !!pastId && !!closureId);

  const stamp = Date.now();
  const gkEmail = `grounds-gk-${stamp}@example.invalid`;
  const gkId = (await dbq(`insert into app_user (school_id, email, name, role) values ($1, $2, 'W Grounds Keeper', 'facilities') returning id`, [HIL, gkEmail]))[0].id;
  await dbq(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'facilities', $2, null)`, [gkId, HIL]);

  // ── 1. The groundkeeper's day ───────────────────────────────────────
  group("1. A groundkeeper sees today's grounds, each with its status, today's fixture, the next, and the clash");
  const gk = await open(390);
  ok("the groundkeeper signs in", await signIn(gk.page, gkEmail));
  ok("Today's grounds is drawn", await tid(gk.page, "dayof-groundskeeper").count() === 1);
  ok("one card for the one ground in use today", await tid(gk.page, "gk-ground").count() === 1);
  const day = await text(gk.page);
  ok("...naming the ground", /Gordon Sherwood Oval/.test(day));
  ok("...with its status word, Closed", /closed/i.test(await tid(gk.page, `ground-status-${GROUND_ID}`).innerText()));
  ok("...and the closure's reason", /Outfield being reseeded/.test(await tid(gk.page, "gk-closure").first().innerText()));
  ok("...and the clash it makes with the 11:00 fixture", /11:00 fixture falls in a closure/.test(await tid(gk.page, "gk-clash").first().innerText().catch(() => "")));
  ok("...today's fixture, once", await tid(gk.page, "gk-fixture").count() === 1 && /Grounds Walk Today XI|1XI/.test(day));
  ok("...and the next fixture here, after today", /Next here:.*10:00/.test(await tid(gk.page, "gk-next").innerText()) && /2XI|Grounds Walk Next XI/.test(await tid(gk.page, "gk-next").innerText()),
     await tid(gk.page, "gk-next").innerText());
  const kids = (await dbq(`select full_name from player where school_id = $1`, [HIL])).map((r) => r.full_name);
  ok("no child is named on it", !kids.some((n) => day.includes(n)));
  await floors(gk.page, "Today's grounds @390");
  await gk.page.screenshot({ path: join(SHOTS, "grounds-day-390.png"), fullPage: true });
  await tid(gk.page, "gk-open-ground").first().click();
  await afterReads(gk.page, 2000);
  ok("he opens the ground's page from it", await tid(gk.page, "ground-page").count() === 1
     && new URL(gk.page.url()).pathname === `/app/grounds/${GROUND_ID}`, gk.page.url());
  ok("...which has his report button, and the slots tab, because he holds facility.manage",
     await tid(gk.page, "open-pitch-report").count() === 1 && await tid(gk.page, "fields-tab-offers").count() === 1);
  await gk.page.screenshot({ path: join(SHOTS, "ground-page-keeper-390.png"), fullPage: true });
  ok("no console errors for the groundkeeper", gk.errors.length === 0, gk.errors.join(" | "));
  await gk.ctx.close();

  // ── 2. A coach opens a ground's page ───────────────────────────────
  for (const width of [1366, 390]) {
    group(`2. A coach opens the ground's page by its address, at ${width}`);
    const c = await open(width, `/app/grounds/${GROUND_ID}`);
    ok("the coach signs in", await signIn(c.page, "coach@example.invalid"));
    await tid(c.page, "ground-page").first().waitFor({ timeout: 12000 }).catch(() => {});
    await afterReads(c.page, 1500);
    ok("the ground's page is drawn", await tid(c.page, "ground-page").count() === 1);
    const sched = await tid(c.page, "ground-schedule").innerText();
    ok("its schedule has today's and the next fixture", /Grounds Walk Today XI|v /.test(sched) && (await tid(c.page, "ground-fixture").count()) === 2, sched);
    ok("...and the status word, Closed", /closed/i.test(await tid(c.page, `ground-status-${GROUND_ID}`).first().innerText()));
    const last = await tid(c.page, "ground-last-report").innerText();
    ok("its last pitch report, in words", /firm/.test(last) && /seam/.test(last) && /Rolled on Tuesday/.test(last), last);
    ok("its closure, with the reason", /Outfield being reseeded/.test(await tid(c.page, "ground-closures").innerText()));
    ok("he cannot report the pitch, or offer slots", await tid(c.page, "open-pitch-report").count() === 0 && await tid(c.page, "fields-tab-offers").count() === 0);
    ok("...nor add a ground", (await c.page.locator("button", { hasText: /Add ground/i }).count()) === 0);
    await floors(c.page, `the ground's page @${width}`);
    await c.page.screenshot({ path: join(SHOTS, `ground-page-coach-${width}.png`), fullPage: true });
    ok(`no console errors for the coach @${width}`, c.errors.length === 0, c.errors.join(" | "));
    if (width === 1366) {
      const tok = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "coach@example.invalid", deviceId: "browser-grounds" }) })).json().then((j) => j.token);
      const res = await fetch(`${API}/api/grounds/${GROUND_ID}/closures`, { method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${tok}` },
        body: JSON.stringify({ from: at(5, 0), to: at(6, 0), reason: "Coach tries to close it" }) });
      ok("at the API: the coach's write to a closure is refused", !res.ok, String(res.status));
      ok("...and nothing was written", (await dbq(`select count(*)::int as n from ground_closure where reason = 'Coach tries to close it'`))[0].n === 0);
    }
    await c.ctx.close();
  }

  // The list: the status word on every ground, at 1366.
  group("3. The grounds list carries a status word on each ground");
  const l = await open(1366, `/app/grounds/${GROUND_ID}`);
  ok("the director signs in", await signIn(l.page, "sarah@example.invalid"));
  await tid(l.page, "ground-page").first().waitFor({ timeout: 12000 }).catch(() => {});
  await afterReads(l.page, 2000);
  const words = await l.page.locator('[data-testid^="ground-status-"]').allInnerTexts();
  ok("every ground in the list says Closed, In use today or Free", words.length >= 1 && words.every((w) => /^(closed|in use today|free)$/i.test(w.trim())), words.join(","));
  await l.page.screenshot({ path: join(SHOTS, "grounds-list-1366.png"), fullPage: true });
  await l.ctx.close();
} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (apiErr.length) console.log(apiErr.join("").slice(-1500));
} finally {
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  apiProc.kill();
  web.close();
  console.log("\n" + "─".repeat(52));
  console.log(`BROWSER GROUNDS: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
