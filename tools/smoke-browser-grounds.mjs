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
 *   4. His week, on his phone at 390 from signing in (docs/design/GROUND_STAFF.md, slice 0): he swipes to a later day and
 *      sees its fixture; saves the ground in under eight taps and files a pitch report in under seven, and neither blanks
 *      what was already recorded; closes the ground and it reads Closed to him, on the ground's page and in the planner's
 *      inputs; opens it again. With no signal it is all kept on the phone, and sent when there is some. The desk form
 *      keeps his report in the same way. Every target is 64px, in both themes, and no payload holds a person's name.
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
import { narrowAudit, smallFieldType } from "./a11y-narrow.mjs";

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

async function open(width, path = "/", extra = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, ...extra });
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
  ok("he is told, on the screen, who hears his word, and that the rest is a record", /Your word on a ground goes to the school and both sides\./.test(day));
  ok("...and who sees what he records", /The school sees what you record here, with your name\./.test(day));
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
  // ── 4. His week, in taps, on his phone ─────────────────────────────
  group("4. The ground staff's week on a phone at 390, from signing in");
  await dbq(`delete from ground_closure where ground_id = $1`, [GROUND_ID]);
  await dbq(`insert into ground (school_id, name) values ($1, 'Grounds Walk Nets')`, [HIL]);
  const LATER = at(5, 7).slice(0, 10), TODAY = at(0, 10).slice(0, 10);
  const laterId = (await dbq(
    `insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
     values ($1, 'U15A', 'Grounds Walk Later XI', $2, $3, 'T20', 20, 'scheduled') returning id`, [HIL, GROUND_ID, at(5, 7)]))[0].id;
  // What a fuller desk report and an earlier record already hold: none of it may be blanked from a phone.
  await dbq(`insert into match_pitch_report (match_id, school_id, surface, grass, bounce, outfield, bounce_rating, pace_rating, notes, reported_at)
             values ($1, $2, 'hard', 'light', 'even', 'fast', 7, 6, 'Desk: strip three.', $3)`, [todayId, HIL, at(-1, 6)]);
  await dbq(`insert into ground_condition (ground_id, school_id, moisture_pct, grass_mm, roller, drainage_min, last_mown, notes, reported_at)
             values ($1, $2, 22, 12, 'light', 45, $3, 'Tap by the nets leaks.', $4)
             on conflict (ground_id) do update set moisture_pct = 22, grass_mm = 12, roller = 'light', outfield = null, drainage_min = 45, last_rolled = null,
               last_mown = excluded.last_mown, notes = excluded.notes, reported_at = excluded.reported_at`, [GROUND_ID, HIL, at(-3, 6).slice(0, 10), at(-3, 6)]);
  const report = async (id) => (await dbq(`select surface, grass, bounce, pace, favours, covers_on, outfield, bounce_rating, pace_rating, notes from match_pitch_report where match_id = $1`, [id]))[0];
  const record = async () => (await dbq(`select moisture_pct, grass_mm, roller, outfield, drainage_min, last_rolled::text, last_mown::text, notes, reported_by from ground_condition where ground_id = $1`, [GROUND_ID]))[0];
  const shuts = async () => dbq(`select id, closed_from, closed_to, reason from ground_closure where ground_id = $1`, [GROUND_ID]);

  const k = await open(390, "/", { colorScheme: "light", isMobile: true, hasTouch: true });
  const HIS = ["/api/read/matches", "/api/read/grounds", "/api/read/ground_conditions", "/api/read/pitch_report", "/api/read/ground_words", "/api/grounds/:id/closures", "/api/ground-work", "/api/ground-strips", "/api/ground-routine"];
  /** @type {{ path: string, text: string }[]} */ const payloads = [];
  /** @type {string[]} */ const reads = [];
  k.page.on("response", async (r) => {
    const u = new URL(r.url());
    if (r.request().method() !== "GET" || !u.pathname.startsWith("/api/")) return;
    const name = u.pathname.replace(/[0-9a-f-]{36}/g, ":id");
    reads.push(name);
    if (HIS.includes(name)) payloads.push({ path: name, text: await r.text().catch(() => "") });
  });
  let taps = 0;
  const g = k.page.locator(`[data-testid="gk-ground"][data-ground-id="${GROUND_ID}"]`);
  const tap = async (id) => { taps++; await tid(k.page, id).first().tap({ timeout: 6000 }); };
  const settle = () => afterReads(k.page, 500);
  /** The screen as it stands, in both themes: photographed, every target 64px (less a rounding of the browser's), and nothing cut off, faint or over anything else, at 390 and at 320. */
  const look = async (what) => {
    for (const scheme of ["dark", "light"]) {
      await k.page.emulateMedia({ colorScheme: scheme });
      await k.page.waitForTimeout(250);
      await k.page.screenshot({ path: join(SHOTS, `keeper-${what}-${scheme}.png`), fullPage: true });
      for (const width of [320, 390]) {
        await k.page.setViewportSize({ width, height: 844 });
        const a = await narrowAudit(k.page, { root: '[data-testid="dayof-groundskeeper"]', tap: 63.9, floor: 14 });
        // A badge (the format, the status word) is the design system's own 12px; everything this screen writes is 14 or more.
        const small = a.small.filter((x) => !/<span ground-status-|"T20"/.test(x));
        const bad = [...a.sideways, ...a.offscreen, ...a.clipped, ...a.overlap, ...a.tiny, ...a.weak, ...small, ...await smallFieldType(k.page, { root: '[data-testid="dayof-groundskeeper"]' })];
        ok(`${what}, ${scheme}, @${width}: 64px targets, 14px words, contrast, nothing cut off or overlapping`, a.found && bad.length === 0, bad.slice(0, 5).join(" · "));
      }
    }
  };
  ok("he signs in", await signIn(k.page, gkEmail));
  await g.waitFor({ timeout: 12000 });
  await look("today");

  const strip = tid(k.page, "gk-week");
  ok("a strip of seven days, today first", await strip.locator("button").count() === 7 && /today/i.test(await strip.locator("button").first().innerText()));
  const later = tid(k.page, `gk-day-${LATER}`);
  const offRight = (await later.boundingBox()).x;
  await strip.evaluate((el) => el.scrollBy({ left: el.scrollWidth }));
  await k.page.waitForTimeout(400);
  const inView = await later.boundingBox();
  ok("...the last of them reached by a swipe", offRight + 40 > 390 && inView.x + inView.width <= 391, `${offRight} → ${inView.x}`);
  ok("...saying what is on", /1 on/.test(await later.innerText()), await later.innerText());
  await later.tap(); await settle();
  ok("he sees that day's fixture, and not today's", await k.page.locator(`[data-testid="gk-fixture"][data-match-id="${laterId}"]`).count() === 1
     && await k.page.locator(`[data-testid="gk-fixture"][data-match-id="${todayId}"]`).count() === 0);
  ok("...the ground in use that day, never \"today\"", /^in use$/i.test((await tid(k.page, `ground-status-${GROUND_ID}`).innerText()).trim()));
  ok("...with no button to close it today from another day", await tid(k.page, "gk-cant-play").count() === 0);
  await look("later-day");
  await strip.evaluate((el) => el.scrollTo({ left: 0 }));
  await tid(k.page, `gk-day-${TODAY}`).tap(); await settle();

  // From here the screen asks for nothing but its own.
  reads.length = 0;
  taps = 0;
  await g.locator('[data-testid="gk-open-now"]').tap(); taps++;
  await tid(k.page, "gk-now-form").waitFor();
  ok("the ground now: his last grass height is there to start from", (await tid(k.page, "gk-now-grass").innerText()).trim() === "12 mm");
  await tap("gk-now-grass-less"); await tap("gk-now-outfield-fast");
  await look("ground-now");
  await tap("gk-now-submit"); await settle();
  ok(`the ground is saved in under eight taps (${taps})`, taps < 8 && await tid(k.page, "gk-now-saved").count() === 1);
  // What was rolled is the log's (db/231): held, for the heavy roller, and the record follows it.
  await tid(k.page, "gk-log-roll").first().scrollIntoViewIfNeeded();
  const roll = await tid(k.page, "gk-log-roll").first().boundingBox();
  await k.page.mouse.move(roll.x + 20, roll.y + 20); await k.page.mouse.down(); await k.page.waitForTimeout(700); await k.page.mouse.up();
  await tap("gk-log-method-heavy"); await tap("gk-log-save"); await settle();
  const rec = await record();
  ok("...what he tapped is recorded, by him", rec.roller === "heavy" && rec.grass_mm === 11 && rec.outfield === "fast" && rec.last_rolled === TODAY && rec.reported_by === gkId, JSON.stringify(rec));
  ok("...and what he did not is as it was", rec.moisture_pct === 22 && rec.drainage_min === 45 && rec.last_mown === at(-3, 6).slice(0, 10) && rec.notes === "Tap by the nets leaks.", JSON.stringify(rec));

  taps = 0;
  const card = k.page.locator(`[data-testid="gk-fixture"][data-match-id="${todayId}"]`);
  await card.locator('[data-testid="gk-open-pitch-form"]').tap(); taps++;
  await settle();
  ok("the pitch report opens on what the desk filed", await tid(k.page, "gk-pitch-surface-hard").getAttribute("aria-pressed") === "true");
  await tap("gk-pitch-surface-firm"); await tap("gk-pitch-pace-slow"); await tap("gk-pitch-favours-spin"); await tap("gk-pitch-coversOn-false");
  await look("pitch-report");
  await tap("gk-pitch-submit"); await settle();
  ok(`the pitch report is filed in under seven taps (${taps})`, taps < 7 && await tid(k.page, "gk-pitch-saved").count() === 1);
  const rep = await report(todayId);
  ok("...his four are recorded", rep.surface === "firm" && rep.pace === "slow" && rep.favours === "spin" && rep.covers_on === false, JSON.stringify(rep));
  ok("...and the desk's bounce, grass, outfield, ratings and note are kept",
     rep.bounce === "even" && rep.grass === "light" && rep.outfield === "fast" && rep.bounce_rating === 7 && rep.pace_rating === 6 && rep.notes === "Desk: strip three.", JSON.stringify(rep));

  group("...he closes the ground, everyone reads it closed, and he opens it again");
  const COMP = (await dbq(`insert into competition (school_id, name, comp_type, format, age_group, gender, level)
     values (null, 'Grounds Walk League', 'league', 'T20', 'open', 'boys', 'school') returning id`))[0].id;
  for (const team of ["1XI", "2XI"]) await dbq(`insert into competition_entrant (competition_id, school_id, team_code, display_name) values ($1, $2, $3, $4)`, [COMP, HIL, team, `Walk ${team}`]);
  const token = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, deviceId: "browser-grounds" }) })).json()).token;
  const head = await token("sarah@example.invalid"), league = await token("league@example.invalid");
  const offered = await fetch(`${API}/api/grounds/${GROUND_ID}/windows`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${head}` },
    body: JSON.stringify({ startsAt: at(2, 7), endsAt: at(2, 11) }) });
  ok("(the ground is one the planner may use)", offered.ok, String(offered.status));
  const plannerSees = async () => {
    const r = await (await fetch(`${API}/api/competitions/${COMP}/planner/inputs?from=${TODAY}&to=${at(6, 10).slice(0, 10)}`, { headers: { authorization: `Bearer ${league}` } })).json();
    return r.grounds?.find((x) => x.id === GROUND_ID)?.closed ?? null;
  };
  ok("the planner has it open", (await plannerSees())?.length === 0, JSON.stringify(await plannerSees()));

  await g.locator('[data-testid="gk-cant-play"]').tap();
  await tid(k.page, "gk-why").waitFor();
  await look("why");
  await tap("gk-why-waves"); await settle();
  const made = await shuts();
  ok("one closure: standing water, from now to the end of today in South Africa", made.length === 1 && made[0].reason === "Standing water"
     && made[0].closed_from.getTime() <= Date.now() && made[0].closed_to.toISOString() === at(0, 22), JSON.stringify(made));
  ok("his screen says Closed, and what it lands on", /closed/i.test(await tid(k.page, `ground-status-${GROUND_ID}`).innerText()) && /Standing water/.test(await tid(k.page, "gk-closure").innerText())
     && /closed/i.test(await tid(k.page, `gk-day-${TODAY}`).innerText()));
  ok("...and both sides read it is in doubt", /In doubt: the ground can't be played on/.test(await tid(k.page, "gk-word-stands").innerText()));
  ok("...with no Open again: his next word opens what this one closed", await g.locator('[data-testid="gk-open-again"]').count() === 0);
  await look("closed");
  const f = await open(1366, `/app/grounds/${GROUND_ID}`);
  await signIn(f.page, "sarah@example.invalid");
  await tid(f.page, "ground-page").first().waitFor({ timeout: 12000 }).catch(() => {}); await afterReads(f.page, 1000);
  ok("the ground's page says Closed to the director, and why", /closed/i.test(await tid(f.page, `ground-status-${GROUND_ID}`).first().innerText())
     && /Standing water/.test(await tid(f.page, "ground-closures").innerText()));
  ok("the planner's inputs hold the closure", (await plannerSees())?.length === 1);
  await tap("gk-ready"); await settle();
  ok("Ready opens it again, in one tap", (await shuts()).length === 0 && !/closed/i.test(await tid(k.page, `ground-status-${GROUND_ID}`).innerText()));
  ok("...and the planner has it open", (await plannerSees())?.length === 0);

  group("...with no signal it is kept on the phone, and sent when there is some");
  await k.ctx.setOffline(true);
  await g.locator('[data-testid="gk-open-now"]').tap();
  await tap("gk-now-outfield-slow"); await tap("gk-now-submit"); await tap("gk-log-mow");
  await tid(k.page, "gk-now-kept").waitFor({ timeout: 6000 });
  await card.locator('[data-testid="gk-open-pitch-form"]').tap();
  await tid(k.page, "gk-pitch-form").waitFor();
  await tap("gk-pitch-surface-damp"); await tap("gk-pitch-submit");
  await tid(k.page, "gk-pitch-kept").waitFor({ timeout: 6000 });
  await g.locator('[data-testid="gk-cant-play"]').tap(); await tap("gk-why-soft");
  await tid(k.page, "gk-word-kept").waitFor({ timeout: 6000 });
  ok("four things kept on this phone, and he is told they are not sent", /Kept on this phone at 14:00\. Not sent yet\./.test(await tid(k.page, "gk-pitch-kept").innerText()), await tid(k.page, "gk-pitch-kept").innerText());
  ok("...what he said among them, in his words", /Can't play\s+Kept on this phone at 14:00/.test(await tid(k.page, "gk-word").innerText()), await tid(k.page, "gk-word").innerText());
  ok("...and nothing has reached the server", (await shuts()).length === 0 && (await report(todayId)).surface === "firm" && (await record()).last_mown !== TODAY);
  await look("kept");
  // Meanwhile, at a desk: the director opens the report form, changes one thing, and saves.
  await tid(f.page, "open-pitch-report").click();
  await tid(f.page, "pitch-report-fixture").selectOption(todayId); await afterReads(f.page, 600);
  await tid(f.page, "pitch-report-paceRating").selectOption("3");
  await k.ctx.setOffline(false);
  await tid(k.page, "gk-pitch-saved").waitFor({ timeout: 20000 }).catch(() => {}); await settle();
  const sentRep = await report(todayId), sentRec = await record();
  ok("the signal comes back and all four are sent, once each", (await shuts()).length === 1 && sentRep.surface === "damp" && sentRec.last_mown === TODAY && sentRec.outfield === "slow"
     && await k.page.locator('[data-testid$="-kept"]').count() === 0, JSON.stringify([await shuts(), sentRep, sentRec]));
  ok("...the rest of both rows as it was", sentRep.pace === "slow" && sentRep.bounce_rating === 7 && sentRep.notes === "Desk: strip three." && sentRec.grass_mm === 11 && sentRec.moisture_pct === 22);
  // The desk form was opened before his report landed; it must not put the old surface back.
  await tid(f.page, "pitch-report-submit").click(); await afterReads(f.page, 800);
  const both = await report(todayId);
  ok("the desk's one change is saved over his report, and blanks nothing of his", both.pace_rating === 3 && both.surface === "damp" && both.pace === "slow" && both.favours === "spin"
     && both.covers_on === false && both.bounce === "even", JSON.stringify(both));
  ok("no console errors at the desk", f.errors.length === 0, f.errors.join(" | "));
  await f.ctx.close();
  await tap("gk-ready"); await settle();
  ok("he opens the ground again", (await shuts()).length === 0);

  // The News under his day (NEWSFEED.md slice 4) asks for two things his day does not: the posts, and the forecast for the week's matches.
  const NEWS = ["/api/read/news", "/api/read/weather"];
  ok("in all of that the screen made its nine reads, the News its two, and no other", reads.length > 0 && reads.every((x) => HIS.includes(x) || NEWS.includes(x)), [...new Set(reads)].join(", "));
  const HIS_NAME = (await dbq(`select u.name from ground_word w join app_user u on u.id = w.said_by where w.ground_id = $1 limit 1`, [GROUND_ID]))[0].name;
  const people = (await dbq(`select full_name as n from player union select name from app_user`)).map((x) => x.n).filter((n) => n && n.length > 4);
  const named = payloads.flatMap((x) => people.filter((n) => x.text.includes(n) && !(["/api/read/ground_words", "/api/ground-work"].includes(x.path) && n === HIS_NAME)).map((n) => `${x.path}: ${n}`));
  ok("all nine were read, and no payload holds a person's name but his own, on what he said himself", new Set(payloads.map((x) => x.path)).size === 9 && named.length === 0, `${[...new Set(payloads.map((x) => x.path))]} ${named.slice(0, 3).join("; ")}`);
  ok("no console errors on his phone", k.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(e)).length === 0, k.errors.join(" | "));

  // A ground with nothing on it is one line, and opens out to the same buttons.
  const quiet = k.page.locator('[data-testid="gk-quiet"]', { hasText: "Grounds Walk Nets" });
  ok("a ground with nothing on is one line", await quiet.count() === 1 && /nothing booked/.test(await quiet.innerText()));
  await quiet.tap(); await k.page.waitForTimeout(300);
  ok("...which opens out to the same buttons", await tid(k.page, "gk-open-now").count() === 2 && await tid(k.page, "gk-cant-play").count() === 2);
  await look("quiet-open");
  await k.ctx.close();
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
