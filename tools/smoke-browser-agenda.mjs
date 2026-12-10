#!/usr/bin/env node
/**
 * The week agenda (redesign slice 24a, DESIGN_DIRECTION_SLICES §9), on the real stack.
 *
 *   the coach at 390      the Calendar opens as the agenda: on today, only days with something, "Today · Wed 2 Dec",
 *                         a match in one short line and training in one, Earlier and Later each one more week, no
 *                         filled button, a quiet "Arrange a fixture" where he may; a match opens at its own address
 *   the coach at 1366     the month grid stays, with a Week / Month switch
 *   a parent of two       on a phone her Matches leads with her week, each child under his own heading, never merged:
 *                         each holds his own side's fixture and nobody else's
 *   both themes           at 390 each screen held to narrowAudit's lists: nothing sideways, off the screen, clipped or
 *                         drawn over; nothing under 12px or 44px; every text clears its contrast
 *
 * The parent of two is made here (as fixture-public.mjs makes its guardians): D Mkhize's and K Dlamini's, the seed's
 * two children at two schools. Each side gets a fixture today on South Africa's clock, the coach's 1XI a fixture and
 * a session. Names are the seed's illustrative ones (db/98).
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-agenda.mjs
 *   AGENDA_SHOTS=/some/dir node tools/smoke-browser-agenda.mjs     keep a picture of each, 390 and 1366, both themes
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { narrowAudit } from "./a11y-narrow.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(5470);
const API_PORT = port(8970);
const API = `http://127.0.0.1:${API_PORT}`;
const SHOTS = process.env.AGENDA_SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".map": "application/json" };
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const KID_HIL = "aaaaaaaa-0000-0000-0000-000000000006";   // K Dlamini, Hilton
const KID_WES = "bbbbbbbb-0000-0000-0000-000000000001";   // D Mkhize, Westville
const ADMIN_HIL = "88888888-0000-0000-0000-00000000000c";
const ADMIN_WES = "88888888-0000-0000-0000-00000000000d";
const PARENT = "parent.two@example.invalid";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 360)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-agenda-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });

/** Today at hh:mm on South Africa's clock, as a timestamptz the database writes. */
const saToday = (hhmm) => `(date_trunc('day', now() at time zone 'Africa/Johannesburg') + time '${hhmm}') at time zone 'Africa/Johannesburg'`;

async function seed() {
  const team = async (id) => (await q(`select school_id, team_code from player where id = $1`, [id]))[0];
  const hil = await team(KID_HIL), wes = await team(KID_WES);
  const mk = async (school, code, opponent, hhmm) => (await q(
    `insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, $2, $3, ${saToday(hhmm)}, 'cricket', 'T20', 20, 'scheduled') returning id`, [school, code, opponent]))[0].id;
  const m = {
    coach: await mk(HIL, "1XI", "Walk 24a Kearsney 1XI", "17:30"),
    hil: await mk(hil.school_id, hil.team_code, "Walk 24a Michaelhouse", "18:00"),
    wes: await mk(wes.school_id, wes.team_code, "Walk 24a Glenwood", "18:30"),
  };
  await q(`insert into training_session (school_id, team_code, title, starts_at, duration_min, session_type)
           values ($1, '1XI', 'Walk 24a nets', ${saToday("16:00")}, 60, 'batting')`, [HIL]);
  const uid = (await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'P Two', 'guardian') returning id`, [HIL, PARENT]))[0].id;
  for (const [school, kid, admin] of [[HIL, KID_HIL, ADMIN_HIL], [WES, KID_WES, ADMIN_WES]]) {
    const asg = (await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [uid, school]))[0].id;
    await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                             consent_state, consent_version, consent_at, created_by, valid_from)
             values ($1, $2, 'parent', 'verified', $3, now() - interval '30 days', 'granted', 'popia-2026-01', now() - interval '30 days', $3,
                     current_date - 30)`, [asg, kid, admin]);
  }
  const names = await q(`select id, full_name from player where id = any($1)`, [[KID_HIL, KID_WES]]);
  return { m, names: Object.fromEntries(names.map((r) => [r.id, r.full_name])) };
}

async function open({ width, scheme }) {
  const phone = width < 600;
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, colorScheme: scheme, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};
    try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(scheme === "dark" ? "floodlit" : "daylight")}); } catch (e) {}`);
  await page.goto(`http://localhost:${WEB_PORT}/app`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
async function signIn(page, email) {
  const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
  if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
  await page.locator("#login-email").fill(email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
  await page.waitForSelector('[data-testid="os-main"]', { timeout: 10000 }).catch(() => {});
  await afterReads(page, 1500);
}
const loaded = (page) => page.waitForFunction(() => !/Loading|Reading/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
const go = async (page, key) => {
  const l = await destLocator(page, key);
  if (await l.count()) await l.click({ timeout: 6000 }).catch(() => {});
  await loaded(page);
  await afterReads(page, 800);
};
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const sideways = (page) => page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
const WORDS = { sideways: "no sideways scroll", offscreen: "nothing off the screen", clipped: "no text cut off", overlap: "nothing drawn over anything else",
  small: "no text under 12px", tiny: "nothing tapped under 44px", weak: "every text clears its contrast" };
async function audit(page, label, root) {
  const r = await narrowAudit(page, { root });
  ok(`${label}: the agenda is on the page`, r.found);
  for (const k of Object.keys(WORDS)) ok(`${label}: ${WORDS[k]}`, r[k].length === 0, `${r[k].length}: ${r[k].slice(0, 4).join(" · ")}`);
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `agenda-${name}.png`), fullPage: true }).catch(() => {}); };

try {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); }
  const S = await seed();
  const today = (await q(`select to_char(now() at time zone 'Africa/Johannesburg', 'YYYY-MM-DD') as d`))[0].d;

  for (const scheme of ["light", "dark"]) {
    const theme = scheme === "light" ? "Daylight" : "Floodlit";
    group(`${theme}: the coach at 390`);
    {
      const { ctx, page, errors } = await open({ width: 390, scheme });
      try {
        await signIn(page, "coach@example.invalid");
        await go(page, "calendar");
        await tid(page, "agenda").waitFor({ timeout: 8000 }).catch(() => {});
        ok("the Calendar opens as the agenda under 600", (await tid(page, "calendar").getAttribute("data-view").catch(() => null)) === "week" && await tid(page, "agenda").count() === 1);
        ok("no Week / Month switch on a phone", await tid(page, "calendar-view-switch").count() === 0);
        const first = await page.$$eval('[data-testid="agenda-day"]', (els) => els.map((e) => ({ day: e.getAttribute("data-day"), current: e.getAttribute("data-current"), h: e.querySelector("h4")?.textContent ?? "" })));
        ok("it opens on today: the first day drawn is today, 'Today · …'", first[0]?.day === today && first[0]?.current === "true" && /^Today · \w{3} \d{1,2} \w{3}$/.test(first[0]?.h), JSON.stringify(first.slice(0, 2)));
        ok("only days with something, and none before today", first.every((d) => d.day >= today), JSON.stringify(first));
        const line = await page.locator(`[data-testid="agenda-match"][data-match="${S.m.coach}"]`).innerText().catch(() => "");
        ok("his fixture: one short line, both sides, its time and its sentence", /17:30/.test(line) && /Kearsney/.test(line) && / v /.test(line), line);
        const tr = await tid(page, "agenda-training").allInnerTexts();
        ok("training: one line with its time", tr.some((t) => /16:00/.test(t) && /Walk 24a nets/.test(t)), tr.join(" | "));
        const filled = await page.$$eval('[data-testid="agenda"] button', (els) => els.filter((b) => { const bg = getComputedStyle(b).backgroundColor; return bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent"; }).map((b) => b.textContent));
        ok("a reading screen: no filled button", filled.length === 0, filled.join(" | "));
        ok("'Arrange a fixture' is a quiet button, for one who may", await tid(page, "agenda-arrange").count() <= 1);
        const weeks = await tid(page, "agenda-week").count();
        await tid(page, "agenda-later").click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(200);
        ok("Later brings one more week", await tid(page, "agenda-week").count() === weeks + 1);
        await tid(page, "agenda-earlier").click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(200);
        const starts = await page.$$eval('[data-testid="agenda-week"]', (els) => els.map((e) => e.getAttribute("data-start")));
        ok("Earlier brings one more, before", starts.length === weeks + 2 && starts[0] < starts[1], starts.join(","));
        ok("no sideways page scroll", (await sideways(page)) <= 0);
        await audit(page, `${theme} 390 coach`, '[data-testid="agenda"]');
        await shot(page, `coach-390-${scheme}`);
        await page.locator(`[data-testid="agenda-match"][data-match="${S.m.coach}"]`).click({ timeout: 4000 }).catch(() => {});
        await page.waitForURL(new RegExp(`/app/matches/${S.m.coach}`), { timeout: 6000 }).catch(() => {});
        ok("a match opens at its own address", new URL(page.url()).pathname.startsWith(`/app/matches/${S.m.coach}`), page.url());
        ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
      } catch (e) { ok("the coach at 390: the walk threw", false, /** @type {any} */ (e).message); } finally { await ctx.close(); }
    }

    group(`${theme}: the coach at 1366`);
    {
      const { ctx, page, errors } = await open({ width: 1366, scheme });
      try {
        await signIn(page, "coach@example.invalid");
        await go(page, "calendar");
        await tid(page, "calendar").waitFor({ timeout: 8000 }).catch(() => {});
        ok("the month grid stays at 1366", (await tid(page, "calendar").getAttribute("data-view").catch(() => null)) === "month");
        ok("with a Week / Month switch, Month pressed", (await tid(page, "calendar-view-month").getAttribute("aria-pressed").catch(() => null)) === "true");
        await shot(page, `coach-1366-month-${scheme}`);
        await tid(page, "calendar-view-week").click({ timeout: 4000 }).catch(() => {});
        await tid(page, "agenda").waitFor({ timeout: 4000 }).catch(() => {});
        ok("Week draws the agenda", (await tid(page, "calendar").getAttribute("data-view").catch(() => null)) === "week" && await tid(page, "agenda").count() === 1);
        await shot(page, `coach-1366-week-${scheme}`);
        await tid(page, "calendar-view-month").click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(300);
        ok("Month brings the grid back", (await tid(page, "calendar").getAttribute("data-view").catch(() => null)) === "month");
        ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
      } catch (e) { ok("the coach at 1366: the walk threw", false, /** @type {any} */ (e).message); } finally { await ctx.close(); }
    }

    group(`${theme}: a parent of two, at 390 and 1366`);
    for (const width of [390, 1366]) {
      const { ctx, page, errors } = await open({ width, scheme });
      try {
        await signIn(page, PARENT);
        await go(page, "fixtures");
        await tid(page, "family-matches").waitFor({ timeout: 8000 }).catch(() => {});
        if (width === 1366) {
          ok("1366: her Matches as it was, no agenda over it", await tid(page, "family-agenda").count() === 0);
          await shot(page, `parent-1366-${scheme}`);
          continue;
        }
        await tid(page, "family-agenda").waitFor({ timeout: 8000 }).catch(() => {});
        const kids = await page.$$eval('[data-testid^="family-agenda-child-"]', (els) => els.map((e) => ({
          id: e.getAttribute("data-testid").replace("family-agenda-child-", ""), h: e.querySelector("h3")?.textContent ?? "",
          m: [...e.querySelectorAll('[data-testid="family-agenda-match"]')].map((x) => x.getAttribute("data-match")) })));
        ok("390: each child under his own heading", kids.length === 2 && kids.some((k) => k.id === KID_HIL) && kids.some((k) => k.id === KID_WES), JSON.stringify(kids));
        const hil = kids.find((k) => k.id === KID_HIL), wes = kids.find((k) => k.id === KID_WES);
        ok("...each heading names him", !!hil && !!wes && hil.h === S.names[KID_HIL] && wes.h === S.names[KID_WES], JSON.stringify(kids.map((k) => k.h)));
        ok("...never merged: each holds his own side's fixture and not the other's",
           !!hil && !!wes && hil.m.includes(S.m.hil) && !hil.m.includes(S.m.wes) && wes.m.includes(S.m.wes) && !wes.m.includes(S.m.hil), JSON.stringify(kids));
        ok("...and not the coach's 1XI fixture", !kids.some((k) => k.m.includes(S.m.coach)));
        ok("no sideways page scroll", (await sideways(page)) <= 0);
        await audit(page, `${theme} 390 parent`, '[data-testid="family-agenda"]');
        await shot(page, `parent-390-${scheme}`);
        await page.locator(`[data-testid="family-agenda-match"][data-match="${S.m.wes}"]`).click({ timeout: 4000 }).catch(() => {});
        await afterReads(page, 800);
        await tid(page, "fixture-detail").waitFor({ timeout: 6000 }).catch(() => {});
        const detail = await page.$$eval('[data-testid="fixture-detail"]', (els) => els.map((e) => e.getAttribute("data-match")));
        ok("390: a match opens as his row would (his fixture's detail), and the agenda gives way to it",
           await tid(page, "family-agenda").count() === 0 && detail.length === 1 && detail[0] === S.m.wes,
           `${JSON.stringify(detail)} · agenda ${await tid(page, "family-agenda").count()}`);
        ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
      } catch (e) { ok(`the parent at ${width}: the walk threw`, false, /** @type {any} */ (e).message); } finally { await ctx.close(); }
    }
  }
  ok("the API wrote nothing to stderr", apiErr.join("").trim() === "", apiErr.join("").slice(0, 200));
} finally {
  await browser.close();
  api.kill();
  web.close();
  await pool.end();
}

console.log(`\n${"─".repeat(52)}\nAGENDA SMOKE (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
