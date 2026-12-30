#!/usr/bin/env node
/**
 * Squad at a desk (Stitch slice 28): the list and one boy side by side.
 *
 *   1. At 1366, in Floodlit and in Daylight, the coach of the 1XI opens Squad:
 *      the rows on the left, a quiet line on the right until he chooses; a
 *      boy's row opens his page's 320 panel (slice 24c) beside the list, never
 *      under the row; the boy is one the squad read returned. His skills, where
 *      drawn, are one score per skill and no total. The floors: nothing under
 *      12px, nothing tapped under 44, no sideways scroll. ✕ closes the panel.
 *   2. Each action only where the reader may already do it: the panel's "Set
 *      availability" and "Edit profile" stand exactly where the phone's row
 *      panel offers its own two today, for the coach and for the office; "Open
 *      his page" opens his address on Players.
 *   3. At 390 nothing has changed: no panel beside the list, and a tap opens
 *      the row's own panel under the row.
 *   4. "Left the school" is the office's alone, under the list at a desk and
 *      where it was on a phone; the coach sees none of it.
 *   5. A parent never reaches the Squad page, by the menu or by a side's address.
 *   6. The office moves a boy from the panel's "Edit profile": the list follows
 *      him to his new side, and back. (It writes: reseed before another walk.)
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-squad-desk.mjs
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
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4428);
const API_PORT = port(8928);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const SHOTS = process.env.SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${typeof d === "string" ? d : JSON.stringify(d)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-squad-desk-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
for (let i = 0; i < 40; i++) { try { if ((await fetch(`${API}/api/health`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }

const browser = await chromium.launch({ ...launchOptions() });
const all = [];
async function open({ width = 390, height = 844, theme = null, path = "/" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });
  all.push(ctx);
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  if (theme) await page.addInitScript(`try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch {}`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 4000 }).catch(() => "");
const pageNow = (page) => tid(page, "os-main").getAttribute("data-page").catch(() => null);
const pathOf = (page) => new URL(page.url()).pathname;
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
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
/** Squad, on the side `team` where the switch offers it. */
async function squad(page, team = "1XI") {
  if (!(await go(page, "squad"))) return false;
  if (await tid(page, `squad-team-${team}`).count()) { await tid(page, `squad-team-${team}`).click({ timeout: 4000 }).catch(() => {}); await afterReads(page, 1200); }
  await tid(page, "squad-rows").first().waitFor({ timeout: 8000 }).catch(() => {});
  await page.evaluate(() => window.scrollTo(0, 0));
  return (await tid(page, "squad-rows").count()) === 1;
}
const rowIds = (page) => page.$$eval('[data-testid="squad-rows"] [data-testid^="squad-row-"]', (els) => els.map((e) => e.getAttribute("data-testid").slice(10)));
/** Opens a row and waits for whichever panel it draws. */
async function openRow(page, id) {
  await tid(page, `squad-open-${id}`).click({ timeout: 4000 });
  await afterReads(page, 1500);
  await page.locator('[data-testid="squad-desk-panel"] [data-testid="player-page"], [data-testid="squad-panel"]').first().waitFor({ timeout: 8000 }).catch(() => {});
}
/** The floors inside a root: type under 12px; a control under 44 × 44. */
const floors = (page, root) => page.evaluate((root) => {
  const el = document.querySelector(root);
  if (!el) return { small: ["(not drawn)"], tiny: [] };
  const small = [], tiny = [];
  const isCtl = (n) => /^(BUTTON|SELECT|TEXTAREA|SUMMARY)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio", "hidden"].includes(n.type));
  for (const n of [el, ...el.querySelectorAll("*")]) {
    const cs = getComputedStyle(n);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (own && parseFloat(cs.fontSize) < 12 && !n.closest(".sr-only")) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
    if (isCtl(n)) {
      const r = n.getBoundingClientRect();
      if (r.height && (r.height < 43.99 || r.width < 43.99)) tiny.push(`${n.tagName} ${Math.round(r.width)}×${Math.round(r.height)} "${(n.textContent || n.id).trim().slice(0, 30)}"`);
    }
  }
  return { small, tiny };
}, root);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const box = (page, sel) => page.locator(sel).first().boundingBox().catch(() => null);
/** What the row's own panel offers this reader today, at 390: its two actions. */
async function phoneActions(email, boy) {
  const c = await open();
  await signIn(c.page, email);
  await squad(c.page);
  await openRow(c.page, boy);
  const got = { edit: await tid(c.page, "player-edit-profile").count() > 0, avail: await tid(c.page, "player-set-availability").count() > 0 };
  await c.ctx.close();
  return got;
}
const deskActions = async (page) => ({
  edit: await tid(page, "player-page-edit-profile").count() > 0,
  avail: await tid(page, "player-page-set-availability").count() > 0,
  open: await tid(page, "player-page-open").count() > 0,
});

let departed = null;
try {
  // A Hilton pupil recorded as having left, so the office's list has someone (removed again at the end).
  const [leaver] = await q(`select id, full_name from player where school_id = $1 and team_code <> '1XI'
    and not exists (select 1 from player_departure d where d.player_id = player.id) order by team_code, full_name limit 1`, [HIL]);
  const [registrar] = await q(`select id from app_user where email = 'registrar@example.invalid'`);
  if (leaver && registrar) {
    departed = (await q(`insert into player_departure (player_id, school_id, left_on, kind, recorded_by) values ($1, $2, current_date - 2, 'moved', $3) returning id`,
      [leaver.id, HIL, registrar.id]))[0].id;
  }
  ok("a pupil recorded as having left, for the office's list", !!departed);
  const sideIds = (await q(`select id from player where school_id = $1 and team_code = '1XI'`, [HIL])).map((r) => r.id);

  group("1 · At 1366: the list on the left, his page beside it");
  let chosen = null;
  for (const theme of ["floodlit", "daylight"]) {
    const d = await open({ width: 1366, height: 900, theme });
    ok(`${theme}: the coach signs in and opens Squad on the 1XI`, await signIn(d.page, "coach@example.invalid") && await squad(d.page));
    ok(`${theme}: before he chooses, the panel's place says so, and draws nobody`, (await inner(d.page, "squad-desk-none")).trim() === "Choose a boy to see his page here."
      && await tid(d.page, "player-page").count() === 0, await inner(d.page, "squad-desk-panel"));
    const ids = await rowIds(d.page);
    chosen = ids.find((id) => sideIds.includes(id)) ?? null;
    ok(`${theme}: the rows are the squad read's 1XI boys (${ids.length})`, ids.length > 0 && ids.every((id) => sideIds.includes(id)), ids.filter((id) => !sideIds.includes(id)));
    await openRow(d.page, chosen);
    const panel = '[data-testid="squad-desk-panel"] [data-testid="player-page"]';
    ok(`${theme}: his row opens his page in its panel form, beside the list`, await d.page.locator(panel).count() === 1
      && (await d.page.locator(panel).getAttribute("data-form")) === "panel");
    ok(`${theme}: ...and nothing opens under the row`, await tid(d.page, "squad-panel").count() === 0 && await d.page.locator(`#squad-panel-${chosen}`).count() === 0);
    const [me] = await q(`select full_name from player where id = $1`, [chosen]);
    ok(`${theme}: ...his, by name: a boy the squad read returned`, (await d.page.locator(`${panel} [data-testid="player-page-name"]`).innerText()).trim() === me.full_name);
    const rows = await box(d.page, '[data-testid="squad-rows"]');
    const side = await box(d.page, '[data-testid="squad-desk-panel"]');
    ok(`${theme}: side by side: the panel right of the list, its top within the first screen`, !!rows && !!side && side.x >= rows.x + rows.width - 1 && side.y < 900 && side.y + 40 > 0,
      { rows, side });
    ok(`${theme}: the panel is 320 wide at most`, !!side && (await d.page.locator(panel).boundingBox()).width <= 320.5, await d.page.locator(panel).boundingBox());
    const btn = tid(d.page, `squad-open-${chosen}`);
    ok(`${theme}: his row says it is the one open, and names the panel`, (await btn.getAttribute("aria-expanded")) === "true"
      && (await btn.getAttribute("aria-controls")) === "squad-desk-panel" && (await btn.getAttribute("data-selected")) === "true");
    const skills = await d.page.locator(`${panel} [data-testid="player-page-skills"]`).innerText().catch(() => "");
    ok(`${theme}: his skills, where drawn, are a score per skill and no total`, !/overall|total|average|OVR|rank/i.test(skills)
      && await d.page.locator(`${panel} svg`).count() === 0, skills.slice(0, 120));
    ok(`${theme}: no radar of an overall anywhere on the page`, await tid(d.page, "squad-overall-radar").count() === 0);
    const words = await d.page.locator(panel).innerText();
    ok(`${theme}: nothing of an injury in the panel`, !/hamstring|strain|fracture|concussion|sprain|severity|rehab|diagnos/i.test(words));
    ok(`${theme}: no fitness word beside the row's status line (player.fitness is kept by no route)`, await d.page.locator(`${panel} [data-testid="player-page-fitness"]`).count() === 0);
    ok(`${theme}: no photograph in the panel`, await d.page.locator(`${panel} img`).count() === 0);
    const f = await floors(d.page, '[data-testid="os-main"]');
    ok(`${theme}: nothing under 12px, nothing under 44 (${f.small.length}/${f.tiny.length})`, !f.small.length && !f.tiny.length, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
    ok(`${theme}: no sideways scroll`, (await sideways(d.page)) <= 1, await sideways(d.page));
    ok(`${theme}: the coach is shown no "Left the school"`, await tid(d.page, "left-the-school").count() === 0);
    const shown = await d.page.evaluate(() => document.documentElement.getAttribute("data-theme"));
    ok(`${theme}: the theme is the one asked for`, shown === theme, shown);
    if (SHOTS) await d.page.screenshot({ path: `${SHOTS}/squad-desk-1366-${theme}.png`, fullPage: false });
    await tid(d.page, "player-page-close").click({ timeout: 4000 }).catch(() => {});
    await d.page.waitForTimeout(300);
    ok(`${theme}: ✕ closes his panel, and the row says so`, await tid(d.page, "player-page").count() === 0
      && (await tid(d.page, `squad-open-${chosen}`).getAttribute("aria-expanded")) === "false");
    ok(`${theme}: no page errors`, d.errors.length === 0, d.errors.slice(0, 3).join(" | "));
    await d.ctx.close();
  }

  group("2 · Each action only where the reader may already do it");
  {
    const today = await phoneActions("coach@example.invalid", chosen);
    const d = await open({ width: 1366, height: 900 });
    await signIn(d.page, "coach@example.invalid");
    await squad(d.page);
    await openRow(d.page, chosen);
    const now = await deskActions(d.page);
    ok("the coach: 'Set availability' and 'Edit profile' exactly where the phone's row panel offers them", now.avail === today.avail && now.edit === today.edit, { today, now });
    ok("...the coach may set availability, as today", now.avail === true);
    ok("...and 'Open his profile', for a reader whose menu reaches Players", now.open === true);
    await tid(d.page, "player-page-open").click({ timeout: 4000 });
    await afterReads(d.page, 2000);
    await tid(d.page, "player-page").first().waitFor({ timeout: 8000 }).catch(() => {});
    ok("...which opens his address on Players", pathOf(d.page) === `/app/players/${chosen}` && await pageNow(d.page) === "profiles"
      && await tid(d.page, "player-page").count() === 1, `${pathOf(d.page)} ${await pageNow(d.page)}`);
    ok("...with no page errors", d.errors.length === 0, d.errors.slice(0, 3).join(" | "));
    await d.ctx.close();
  }
  {
    const today = await phoneActions("registrar@example.invalid", chosen);
    const o = await open({ width: 1366, height: 900 });
    ok("the office signs in and opens Squad", await signIn(o.page, "registrar@example.invalid") && await squad(o.page));
    await openRow(o.page, chosen);
    const now = await deskActions(o.page);
    ok("the office: the same two actions as the phone's row panel offers it today", now.avail === today.avail && now.edit === today.edit, { today, now });
    ok("...'Edit profile' among them, as today", now.edit === true);
    group("4 · 'Left the school': the office's, under the list");
    const rows = await box(o.page, '[data-testid="squad-rows"]');
    const left = await box(o.page, '[data-testid="left-the-school"]');
    ok("the office sees 'Left the school', with the pupil recorded", !!left && (await inner(o.page, "left-the-school")).includes(leaver.full_name), await inner(o.page, "left-the-school"));
    ok("...under the list, in its column", !!rows && !!left && left.y >= rows.y + rows.height - 1 && Math.abs(left.x - rows.x) <= 2, { rows, left });
    const f = await floors(o.page, '[data-testid="os-main"]');
    ok(`...the floors hold for the office too (${f.small.length}/${f.tiny.length})`, !f.small.length && !f.tiny.length, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
    ok("...no page errors", o.errors.length === 0, o.errors.slice(0, 3).join(" | "));
    await o.ctx.close();
    const p = await open();
    await signIn(p.page, "registrar@example.invalid");
    await squad(p.page);
    const order = await p.page.evaluate(() => {
      const at = (id) => { const el = document.querySelector(`[data-testid="${id}"]`); return el ? el.getBoundingClientRect().top + window.scrollY : null; };
      return { rows: at("squad-rows"), lifts: at("squad-lifts"), left: at("left-the-school") };
    });
    ok("at 390 the office's list stays where it was: after the side's other business", order.left != null && order.rows != null && order.left > order.rows
      && (order.lifts == null || order.left > order.lifts), order);
    // The boy's own panel says his age where his date of birth is on file and this reader may read it.
    const dated = (await q(`select p.id, extract(year from age(sa_today(), p.born))::int as years from player p where p.born is not null and p.id = any($1::uuid[]) limit 1`,
      [await p.page.$$eval('[data-testid^="squad-open-"]', (els) => els.map((e) => e.getAttribute("data-testid").replace("squad-open-", "")))]))[0];
    if (dated) await openRow(p.page, dated.id);
    const aged = dated ? await p.page.locator(`[data-testid="squad-row-${dated.id}"] [data-testid="squad-panel"]`).innerText({ timeout: 4000 }).catch(() => "") : "";
    if (SHOTS && dated) await p.page.locator(`[data-testid="squad-row-${dated.id}"]`).screenshot({ path: `${SHOTS}/squad-age-390.png` });
    ok("a boy's panel shows the office his age, from the date on file", !!dated && new RegExp(`Age ${dated.years}\\b`).test(aged) && new RegExp(`${dated.years}\\s+AGE`).test(aged), aged.slice(0, 200));
    await p.ctx.close();
  }

  group("3 · At 390, nothing has changed");
  {
    const c = await open();
    ok("the coach signs in and opens Squad", await signIn(c.page, "coach@example.invalid") && await squad(c.page));
    ok("no panel beside the list on a phone", await tid(c.page, "squad-desk-panel").count() === 0 && await tid(c.page, "squad-desk-none").count() === 0);
    await openRow(c.page, chosen);
    ok("a tap opens his row's own panel, under the row, as today", await c.page.locator(`[data-testid="squad-row-${chosen}"] [data-testid="squad-panel"]`).count() === 1
      && await tid(c.page, "player-page").count() === 0);
    ok("...and the row says it is open, naming that panel", (await tid(c.page, `squad-open-${chosen}`).getAttribute("aria-controls")) === `squad-panel-${chosen}`);
    const phoneWords = await c.page.locator(`[data-testid="squad-row-${chosen}"] [data-testid="squad-panel"]`).innerText({ timeout: 4000 }).catch(() => "");
    ok("...and no fitness word in it (player.fitness can say \"Fit\" beside an injury)", phoneWords !== "" && !/\b(fit|rehab)\b/i.test(phoneWords), phoneWords.match(/\b(fit|rehab)\b/i)?.[0]);
    ok("no sideways scroll", (await sideways(c.page)) <= 1, await sideways(c.page));
    if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/squad-desk-390.png`, fullPage: false });
    ok("no page errors on the phone", c.errors.length === 0, c.errors.slice(0, 3).join(" | "));
    await c.ctx.close();
  }

  group("5 · A parent never reaches the Squad page");
  {
    const p = await open({ width: 1366, height: 900 });
    ok("the parent signs in", await signIn(p.page, "parent@example.invalid"));
    await go(p.page, "squad");
    ok("...no way to Squad from his menu", await pageNow(p.page) !== "squad" && await tid(p.page, "squad-rows").count() === 0, await pageNow(p.page));
    await p.ctx.close();
    const a = await open({ width: 1366, height: 900, path: `/app/teams/${HIL}.1XI` });
    await signIn(a.page, "parent@example.invalid");
    await afterReads(a.page, 1500);
    ok("...nor by his son's side's address: he stays at /app", pathOf(a.page) === "/app" && await pageNow(a.page) !== "squad"
      && await tid(a.page, "squad-desk-panel").count() === 0, `${pathOf(a.page)} ${await pageNow(a.page)}`);
    ok("...with no page errors", a.errors.length === 0, a.errors.slice(0, 3).join(" | "));
    await a.ctx.close();
  }

  group("6 · A move from the desk panel: the list follows him to his new side");
  {
    const o = await open({ width: 1366, height: 900 });
    await signIn(o.page, "registrar@example.invalid");
    await squad(o.page);
    const [mover] = await q(`select id, full_name from player where school_id = $1 and team_code = '1XI' and id <> $2 order by full_name limit 1`, [HIL, chosen]);
    const moveTo = async (team) => {
      await openRow(o.page, mover.id);
      await tid(o.page, "player-page-edit-profile").click({ timeout: 4000 });
      await o.page.waitForTimeout(400);
      await tid(o.page, "edit-side-select").selectOption(team);
      await tid(o.page, "edit-side-save").click({ timeout: 4000 });
      await afterReads(o.page, 2500);
    };
    await moveTo("U16B");
    const [now] = await q(`select team_code from player where id = $1`, [mover.id]);
    ok("the office moves a 1XI boy to the U16B from his panel", now?.team_code === "U16B", now);
    ok("...and the list follows him: the U16B is on show, with his row", (await tid(o.page, "squad-team-U16B").getAttribute("aria-pressed")) === "true"
      && await tid(o.page, `squad-row-${mover.id}`).count() === 1, await tid(o.page, "squad-team-U16B").getAttribute("aria-pressed"));
    await moveTo("1XI");
    const [back] = await q(`select team_code from player where id = $1`, [mover.id]);
    ok("...and back to the 1XI the same way, the list following again", back?.team_code === "1XI"
      && (await tid(o.page, "squad-team-1XI").getAttribute("aria-pressed")) === "true" && await tid(o.page, `squad-row-${mover.id}`).count() === 1);
    ok("...with no page errors", o.errors.length === 0, o.errors.slice(0, 3).join(" | "));
    await o.ctx.close();
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", e?.stack || e);
} finally {
  if (departed) {
    await q(`delete from notification where subject_id = $1`, [departed]).catch(() => {});
    await q(`delete from player_departure where id = $1`, [departed]).catch(() => {});
  }
  for (const x of all) await x.close().catch(() => {});
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  web.close();
  apiProc.kill();
}
if (apiErr.length && fail) console.log(apiErr.join("").slice(-1500));
console.log(`\n${"─".repeat(52)}\nBROWSER SQUAD DESK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
