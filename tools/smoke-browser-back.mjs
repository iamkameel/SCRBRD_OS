/**
 * GOING BACK (Kameel, 31 Dec 2026: "There's no option in the app to navigate, to go backwards. How do we rectify this?
 * And we're going to need to go back button"). On a phone, 390 wide, as a coach, a parent and a pupil, from signing in,
 * by the phone's own Back and by the header's button, which are one thing (apps/web/src/lib/steps.js):
 *
 *   the first screen has no button, and Back is offered everywhere else, named for where it goes;
 *   five pages deep, and home again in order, one step at a time;
 *   into a match, its tabs, a boy, and out again, with the list where it was;
 *   the Menu, the search and a sheet close first, and words he has not sent are asked about;
 *   a link opened from outside has his own first screen behind it; a refresh in the middle loses nothing;
 *   signed out, or another role shown, or somebody else signed in: nothing of the last one's is behind it;
 *   the scoring pad opened and left; and the header, at 390, at 320 and at 200%, holding all five.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-back.mjs        BACK_SHOTS=/some/dir keeps the pictures
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { pickTab } from "./walk-tabs.mjs";
import { destLocator } from "./walk-nav.mjs";
import { buildMatchCentreFixture } from "./fixture-matchcentre.mjs";

const WEB_PORT = port(4397), API_PORT = port(8947), API = `http://127.0.0.1:${API_PORT}`, WEB = `http://localhost:${WEB_PORT}`;
const SHOTS = process.env.BACK_SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const COACH = "coach@example.invalid", PARENT = "parent@example.invalid", PUPIL = "pillay@example.invalid", SCORER = "scorer@example.invalid", DIRECTOR = "sarah@example.invalid";

let pass = 0, fail = 0;
let last = "";
const ok = (n, c, d = "") => { last = n; if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-back-walk", WEB_ORIGIN: WEB },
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
const q = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const until = async (fn, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await fn().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 80)); } return false; };
const pageNow = (page) => tid(page, "os-main").getAttribute("data-page").catch(() => null);
const path = (page) => page.evaluate(() => location.pathname);
const says = async (page) => ((await tid(page, "header-back").count()) ? tid(page, "header-back").getAttribute("aria-label") : null);
const down = (page) => page.evaluate(() => { const m = document.getElementById("os-content"); return Math.round((m && m.scrollHeight > m.clientHeight + 1 ? m : document.scrollingElement).scrollTop); });
const goDown = (page, by) => page.evaluate((y) => { const m = document.getElementById("os-content"); (m && m.scrollHeight > m.clientHeight + 1 ? m : document.scrollingElement).scrollTop = y; }, by);
/** One Back, by the phone's own or by the header's button. */
const back = async (page, by) => { if (by === "button") await tid(page, "header-back").click({ timeout: 5000 }); else await page.goBack(); await page.waitForTimeout(150); };
const on = (page, k) => until(async () => (await pageNow(page)) === k);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };

const errors = /** @type {string[]} */ ([]);
async function open({ width = 390, scheme = "light", at = "/app", ctx = null, desk = false } = {}) {
  const c = ctx ?? await browser.newContext({ viewport: { width, height: width < 300 ? 422 : 844 }, isMobile: !desk, hasTouch: !desk, colorScheme: scheme });
  if (!ctx) { await offline(c); await c.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`); }
  const page = await c.newPage(); page.setDefaultTimeout(10000);
  watchReads(page);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(WEB + at, { waitUntil: "networkidle" });
  return { ctx: c, page };
}
async function signIn(page, email) {
  await page.locator("#login-email").fill(email, { timeout: 15000 });
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  await page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 });
  await afterReads(page, 1000);
}
const openMenu = async (page) => { await tid(page, "header-account").click({ timeout: 5000 }); await tid(page, "header-account-menu").waitFor({ timeout: 5000 }); await page.waitForTimeout(150); };
/** To a page by the Menu, wherever in it the page is. */
async function goTo(page, key) {
  await openMenu(page);
  const line = page.locator(`[data-testid="header-account-menu"] :is([data-testid="nav-${key}"],[data-testid="menu-to-${key}"]${key === "me" ? ',[data-testid="menu-me"]' : ""})`).first();
  if (!(await line.count())) for (const b of await tid(page, "header-account-menu").locator('[data-testid^="menu-open-"]').all()) { await b.click(); if (await line.count()) break; }
  await line.click({ timeout: 4000 });
  const there = await on(page, key);
  await afterReads(page, 500);
  return there;
}
/** Every button of the header whole, on the screen, 44px and clear of the next. */
const faults = (page) => page.evaluate(() => {
  const out = /** @type {string[]} */ ([]);
  const all = [...document.querySelectorAll("header.os-hdr button")].map((b) => ({ b, r: b.getBoundingClientRect(), n: b.getAttribute("data-testid") })).filter((x) => x.r.width > 0);
  for (const { b, r, n } of all) {
    if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`${n} off the screen`);
    if (r.width < 43.9 || r.height < 43.9) out.push(`${n} ${Math.round(r.width)}x${Math.round(r.height)}`);
    if (b.scrollWidth > b.clientWidth + 1) out.push(`${n} cut`);
  }
  all.forEach((x, i) => all.slice(i + 1).forEach((y) => { if (x.r.right > y.r.left + 1 && y.r.right > x.r.left + 1) out.push(`${x.n} over ${y.n}`); }));
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push("the page goes sideways");
  return out;
});

try {
  for (let i = 0; i < 120; i++) { try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); }
  const fx = await buildMatchCentreFixture(q);

  // ── Five pages deep, and home again, as each of them ──
  const DEEP = [
    { who: "a coach", email: COACH, home: "dashboard", first: "Today", deep: [["matches", "Matches"], ["calendar", "Calendar"], ["squad", null], ["safeguarding", null], ["settings", null]] },
    { who: "a parent", email: PARENT, home: "children", first: "Home", deep: [["fixtures", "Matches"], ["notices", "Notices"], ["family", "Family"], ["safeguarding", null], ["settings", null]] },
    { who: "a pupil", email: PUPIL, home: "myhome", first: "Home", deep: [["mymatches", "Matches"], ["me", null], ["notifications", null], ["safeguarding", null], ["settings", null]] },
  ];
  for (const w of DEEP) for (const by of ["phone", "button"]) {
    group(`${w.who}: five pages deep and back, by ${by === "phone" ? "the phone's own Back" : "the button"}`);
    const { ctx, page } = await open(), names = /** @type {(string | null)[]} */ ([]);
    try {
      await signIn(page, w.email);
      ok("lands on his first page, with no Back on it", await pageNow(page) === w.home && await says(page) === null, `${await pageNow(page)} ${await says(page)}`);
      const steps = await page.evaluate(() => history.length);
      const went = [w.home];
      for (const [k] of w.deep) { ok(`to ${k}`, k === "notifications" ? (await tid(page, "topbar-alerts").click(), await on(page, k)) : await goTo(page, k), await pageNow(page)); went.push(k); names.push(await says(page)); }
      ok("the button is there, named for the page behind each", names[0] === `Back to ${w.first}` && names.every((n) => /^Back to \S/.test(n ?? "")) && w.deep.every(([, word], i) => !word || i > 3 || names[i + 1] === `Back to ${word}`), names.join(" | "));
      ok("each page was one step", await page.evaluate(() => history.length) === steps + 5, `${steps} to ${await page.evaluate(() => history.length)}`);
      const row = await faults(page);
      ok("the header holds it whole at 390", row.length === 0, row.join(" · "));
      const seen = [];
      for (let i = went.length - 2; i >= 0; i--) { await back(page, by); await on(page, went[i]); seen.push(await pageNow(page)); }
      ok("back in order, one step each", seen.join() === went.slice(0, -1).reverse().join(), seen.join());
      ok("home again, and the button is gone", await says(page) === null);
      ok("still in the app", (await path(page)).startsWith("/app"), await path(page));
    } finally { await ctx.close(); }
  }

  group("a coach into a match, its tabs, and a boy");
  {
    const { ctx, page } = await open();
    try {
      await signIn(page, COACH);
      await goTo(page, "matches");
      const n0 = await page.evaluate(() => history.length);
      await tid(page, "mnav-matches").click().catch(() => {});
      await page.waitForTimeout(200);
      ok("a tap on the page he is on adds no step", await page.evaluate(() => history.length) === n0 && await says(page) === "Back to Today", await says(page));
      await tid(page, `mc-open-${fx.live}`).first().scrollIntoViewIfNeeded();
      await goDown(page, (await down(page)) + 60); await page.waitForTimeout(150);
      const was = await down(page);
      await tid(page, `mc-open-${fx.live}`).first().click({ position: { x: 14, y: 14 } });
      ok("a match opens at its address", await until(async () => (await path(page)).startsWith(`/app/matches/${fx.live}`)) && await tid(page, "match-view").count() === 1, await path(page));
      await afterReads(page, 800);
      ok("the button says Matches, and so does the match's own Back", await says(page) === "Back to Matches" && (await tid(page, "mc-back").innerText()).trim() === "Matches", await says(page));
      ok("...from its top", await down(page) < 5, await down(page));
      await shot(page, "match-light");
      await pickTab(page, "scorecard"); await until(async () => /scorecard$/.test(await path(page)));
      await pickTab(page, "commentary"); await until(async () => /commentary$/.test(await path(page)));
      ok("from tab to tab the button is Back, and the match's own is the way to the list, without an arrow", await says(page) === "Back" && (await tid(page, "mc-back").innerText()).trim() === "Matches" && await tid(page, "mc-back").locator("svg").count() === 0, await says(page));
      await back(page, "phone");
      ok("a tab back", await until(async () => /scorecard$/.test(await path(page))) && await tid(page, "mc-tab-scorecard").getAttribute("aria-selected") === "true", await path(page));
      // Out to another page from here, and back to the same tab of the same match.
      await goTo(page, "calendar");
      await back(page, "button");
      ok("back from another page: the same match, at the same tab", await on(page, "matches") && await until(async () => (await tid(page, "mc-tab-scorecard").getAttribute("aria-selected")) === "true"), await path(page));
      await afterReads(page, 500);
      await tid(page, "mc-tools-open").click(); await tid(page, "mc-tools").waitFor({ timeout: 4000 }); await page.waitForTimeout(100);
      await back(page, "phone");
      ok("the match's own tools close first", await until(async () => (await tid(page, "mc-tools").count()) === 0) && /scorecard$/.test(await path(page)), await path(page));
      await tid(page, "mc-more").click(); await tid(page, "mc-more-menu").waitFor({ timeout: 4000 }); await page.waitForTimeout(100);
      await back(page, "phone");
      ok("...and so do the tabs under More", await until(async () => (await tid(page, "mc-more-menu").count()) === 0) && /scorecard$/.test(await path(page)), await path(page));
      await tid(page, "mc-back").click();
      ok("the match's own Back: the list", await until(async () => (await path(page)) === "/app/matches") && await tid(page, "match-view").count() === 0, await path(page));
      ok("...where he left it", await until(async () => Math.abs((await down(page)) - was) <= 3), `${await down(page)}, was ${was}`);
      ok("...which is the same step back, not a new one", await says(page) === "Back to Today", await says(page));
      await back(page, "button");
      ok("and Today", await on(page, "dashboard") && await says(page) === null);

      await tid(page, "day-now-open").or(tid(page, "day-last-open")).first().click();
      ok("a match opened from Today is one step from it, and both Backs say so", await until(async () => /^\/app\/matches\/./.test(await path(page)) && (await tid(page, "mc-back").innerText()).trim() === "Today") && await says(page) === "Back to Today", `${await path(page)} ${await says(page)}`);
      await back(page, "phone");
      ok("...one Back, and it is Today", await on(page, "dashboard") && await says(page) === null, `${await path(page)} ${await says(page)}`);
      await goTo(page, "calendar");
      const row = tid(page, "agenda-match").first(), opens = await row.getAttribute("data-match");
      await row.click();
      ok("a match in the Calendar is one step from it, and both Backs say so", await until(async () => (await path(page)) === `/app/matches/${opens}` && (await tid(page, "mc-back").innerText()).trim() === "Calendar") && await says(page) === "Back to Calendar", `${await path(page)} ${await says(page)}`);
      await tid(page, "mc-back").click();
      ok("...back to it", await on(page, "calendar") && await says(page) === "Back to Today" && await path(page) === "/app", `${await path(page)} ${await says(page)}`);
      await back(page, "phone"); await on(page, "dashboard");

      ok("to Players", await goTo(page, "profiles"));
      const boy = page.locator('#os-content button', { hasText: /Pillay/ }).first();
      await boy.scrollIntoViewIfNeeded(); const at = await down(page);
      await boy.click();
      ok("a boy opens at his address", await until(async () => /^\/app\/players\//.test(await path(page))), await path(page));
      await afterReads(page, 700);
      ok("...one step from the list", /^Back to /.test((await says(page)) ?? ""), await says(page));
      await back(page, "phone");
      ok("back: the players, where he was, with nobody open", await until(async () => !/players/.test(await path(page))) && await pageNow(page) === "profiles" && await until(async () => Math.abs((await down(page)) - at) <= 3), `${await path(page)} ${await down(page)} was ${at}`);
      await boy.click(); await until(async () => /^\/app\/players\//.test(await path(page)));
      await tid(page, "profiles-all-players").click();
      ok("the page's own way out of him is the same step", await until(async () => !/players/.test(await path(page))) && await says(page) === "Back to Today", `${await path(page)} ${await says(page)}`);
    } finally { await ctx.close(); }
  }

  group("what is open over a page closes first");
  {
    const { ctx, page } = await open();
    try {
      await signIn(page, DIRECTOR);
      await openMenu(page);
      ok("the Menu on the first screen brings no button with it", await says(page) === null);
      await back(page, "phone");
      ok("Back closes the Menu, and he is where he was", await until(async () => (await tid(page, "header-account-menu").count()) === 0) && await pageNow(page) === "dashboard");
      await goTo(page, "calendar");
      await openMenu(page); await page.keyboard.press("Escape"); await until(async () => (await tid(page, "header-account-menu").count()) === 0);
      await openMenu(page); await page.mouse.click(4, 60); await until(async () => (await tid(page, "header-account-menu").count()) === 0);
      await back(page, "phone");
      ok("a Menu closed another way leaves no dead step", await on(page, "dashboard"), await pageNow(page));
      await goTo(page, "news");
      await tid(page, "topbar-search").click(); await page.getByRole("dialog").waitFor({ timeout: 5000 });
      await back(page, "phone");
      ok("the search closes", await until(async () => (await page.getByRole("dialog").count()) === 0) && await pageNow(page) === "news");
      await tid(page, "news-compose").click(); await page.getByRole("dialog").waitFor({ timeout: 5000 });
      await back(page, "phone");
      ok("a sheet closes", await until(async () => (await page.getByRole("dialog").count()) === 0) && await pageNow(page) === "news");
      await tid(page, "news-compose").click(); await page.locator("#news-compose-body").fill("Nets move to the top field on Tuesday.");
      await back(page, "phone");
      ok("words not sent: he is asked, and they are still there", await until(async () => (await tid(page, "leave-ask").count()) === 1) && await page.locator("#news-compose-body").inputValue() === "Nets move to the top field on Tuesday.");
      await shot(page, "words");
      await back(page, "phone");
      ok("Back again keeps him writing", await until(async () => (await tid(page, "leave-ask").count()) === 0) && await page.locator("#news-compose-body").inputValue() === "Nets move to the top field on Tuesday.");
      await back(page, "phone"); await tid(page, "leave-stay").click();
      ok("...and so does Keep writing", await until(async () => (await tid(page, "leave-ask").count()) === 0) && await page.locator("#news-compose-body").count() === 1);
      await back(page, "phone"); await tid(page, "leave-go").click();
      ok("Go back without it closes the sheet, on the same page", await until(async () => (await page.getByRole("dialog").count()) === 0) && await pageNow(page) === "news");
      await back(page, "button");
      ok("and one more is the page behind", await on(page, "dashboard"), await pageNow(page));
    } finally { await ctx.close(); }
  }

  group("a parent's and a pupil's match, opened on their Home");
  for (const [email, home, word] of [[PARENT, "fixtures", "Matches"], [PUPIL, "mymatches", "Matches"]]) {
    const { ctx, page } = await open();
    try {
      await signIn(page, email);
      await goTo(page, home);
      const row = page.locator('[data-testid="matches-played"] button, [data-testid="matches-live"] button, [data-testid="matches-upcoming"] button').first();
      if (!(await row.count())) { ok(`${home}: a match to open`, false); continue; }
      await row.scrollIntoViewIfNeeded(); const was = await down(page);
      const list = await page.locator("#os-content").innerText();
      await row.click(); await page.waitForTimeout(400); await afterReads(page, 600);
      ok(`${home}: the button names the list, as the match's own Back does`, await says(page) === `Back to ${word}` && await until(async () => (await page.locator("#os-content").innerText()) !== list), await says(page));
      await goTo(page, "settings");
      await back(page, "phone");
      ok("from another page, the match is open again", await on(page, home) && await until(async () => (await tid(page, "matches-upcoming").count()) === 0 && await says(page) === `Back to ${word}`), await says(page));
      await back(page, "button");
      ok("then the list, where it was", await until(async () => (await tid(page, "matches-upcoming").count()) === 1) && await until(async () => Math.abs((await down(page)) - was) <= 3) && await pageNow(page) === home, `${await down(page)} was ${was}`);
      await back(page, "phone");
      ok("then Home, with no button", await until(async () => (await says(page)) === null) && await pageNow(page) !== home, await pageNow(page));
    } finally { await ctx.close(); }
  }

  group("a link, a refresh, and somebody else");
  {
    const { ctx, page } = await open({ at: `/app/matches/${fx.live}/scorecard` });
    try {
      await signIn(page, COACH);
      ok("a link to a match opens it once he is in", await until(async () => (await tid(page, "match-view").count()) === 1) && /scorecard$/.test(await path(page)), await path(page));
      ok("the button goes to his first screen", await says(page) === "Back to Today", await says(page));
      await back(page, "button");
      ok("...and not out of the app", await on(page, "dashboard") && await says(page) === null && await path(page) === "/app", await path(page));
      await page.goForward();
      ok("Forward is the match again", await until(async () => (await tid(page, "match-view").count()) === 1));
      // The same person signs in after a refresh: the match he was at, and home behind it.
      await page.reload({ waitUntil: "networkidle" }); await signIn(page, COACH);
      ok("refreshed and signed in again: the match he was at", await until(async () => (await tid(page, "match-view").count()) === 1) && await says(page) === "Back to Today", await says(page));
      // Signed out.
      await openMenu(page); await tid(page, "header-signout").click(); await tid(page, "login-title").waitFor({ timeout: 8000 });
      await page.waitForTimeout(400);
      ok("signed out: the address names nothing", await path(page) === "/app", await path(page));
      await page.goForward().catch(() => {}); await page.waitForTimeout(300);
      ok("Forward from there shows nobody's page", await tid(page, "login-title").count() === 1 && await path(page) === "/app", await path(page));
      await signIn(page, PARENT);
      ok("somebody else signs in: her own first page, no button, nobody's address", await pageNow(page) === "children" && await says(page) === null && await path(page) === "/app", `${await pageNow(page)} ${await says(page)} ${await path(page)}`);
      const state = await page.evaluate(() => JSON.stringify(history.state) + sessionStorage.getItem("scrbrd:steps"));
      ok("...and nothing of his is kept for her", !state.includes(fx.live) && !/matches/.test(state), state);
    } finally { await ctx.close(); }
  }
  {
    // Kept signed in on this phone: the refresh needs no sign-in, and the steps are carried on.
    const before = await q("select * from stay_switch");
    const { ctx, page } = await open();
    try {
      if (!before.length) await q("insert into stay_switch default values");
      await page.reload({ waitUntil: "networkidle" });
      await tid(page, "keep-me").waitFor({ timeout: 10000 });
      if (!(await tid(page, "keep-me").isChecked())) await tid(page, "keep-me").check();
      await signIn(page, COACH);
      await goTo(page, "calendar"); await goTo(page, "matches"); await goDown(page, 220); await page.waitForTimeout(200);
      await tid(page, `mc-open-${fx.live}`).first().click({ position: { x: 14, y: 14 } }); await until(async () => (await tid(page, "match-view").count()) === 1);
      await page.reload({ waitUntil: "networkidle" }); await afterReads(page, 1200);
      ok("refreshed in the middle: the same match, and the button as it was", await until(async () => (await tid(page, "match-view").count()) === 1) && await says(page) === "Back to Matches" && (await tid(page, "mc-back").innerText()).trim() === "Matches", await says(page));
      const seen = [];
      for (const k of ["matches", "calendar", "dashboard"]) { await back(page, "phone"); await on(page, k); await page.waitForTimeout(200); seen.push(`${await pageNow(page)} ${await path(page)}`); }
      ok("...and everything behind it, in order", seen.join() === "matches /app/matches,calendar /app,dashboard /app", seen.join());
    } finally { await ctx.close(); if (!before.length) await q("delete from stay_switch"); await q("delete from auth_device_key"); }
  }

  group("another role shown");
  {
    // The coach scores as well, for this part of the walk.
    const [{ id: made }] = await q(`insert into role_assignment (person_id, role, school_id, team_code)
      select r.person_id, 'scorer', r.school_id, r.team_code from role_assignment r join app_user u on u.id = r.person_id where u.email = $1 and r.role = 'coach' limit 1 returning id`, [COACH]);
    const { ctx, page } = await open();
    try {
      await signIn(page, COACH);
      await goTo(page, "calendar"); await goTo(page, "settings");
      ok("two pages behind him", await says(page) === "Back to Calendar", await says(page));
      await openMenu(page); await tid(page, "menu-show-scorer").click();
      ok("another role: its first page, with nothing behind it", await until(async () => (await says(page)) === null) && await pageNow(page) !== "settings", `${await pageNow(page)} ${await says(page)}`);
      await page.waitForTimeout(400);
      const at = await pageNow(page);
      await page.goForward().catch(() => {}); await page.waitForTimeout(300);
      ok("...nor ahead of it", await pageNow(page) === at, await pageNow(page));
      await goTo(page, "settings"); await back(page, "phone");
      ok("and its own steps are its own", await on(page, at) && await says(page) === null, `${await pageNow(page)} ${await says(page)}`);
    } finally { await ctx.close(); await q("delete from role_assignment where id = $1", [made]); }
  }

  group("the scoring pad, opened and left");
  {
    const { ctx, page } = await open();
    try {
      await signIn(page, SCORER);
      await goTo(page, "matches");
      await tid(page, `mc-open-${fx.live}`).first().click({ position: { x: 14, y: 14 } }); await until(async () => (await tid(page, "match-view").count()) === 1); await afterReads(page, 700);
      const at = await path(page), said = await says(page);
      ok("a match he may score", await tid(page, "mc-enter-scoring").count() > 0);
      await page.locator('button[data-testid="mc-enter-scoring"]').first().click();
      await page.locator(".scorer-shell .os-exit-scorer").first().waitFor({ timeout: 20000 }); await page.waitForTimeout(800);
      ok("the pad has no new button over it", await tid(page, "header-back").count() === 0);
      await page.locator(".scorer-shell .os-exit-scorer").first().click(); await page.waitForTimeout(500);
      ok("left by its own key: the match under it, with Back as it was", await until(async () => (await tid(page, "match-view").count()) === 1) && await path(page) === at && await says(page) === said, `${await path(page)} ${await says(page)} was ${said}`);
      await back(page, "button");
      ok("one step is the list", await until(async () => (await path(page)) === "/app/matches") && await tid(page, "match-view").count() === 0, await path(page));
      await back(page, "phone");
      ok("and one is Today", await on(page, "dashboard") && await says(page) === null, await pageNow(page));
    } finally { await ctx.close(); }
  }

  group("the header, narrow and zoomed");
  for (const [email, who, k] of [[COACH, "staff", "calendar"], [PARENT, "a parent", "notices"]]) for (const width of [390, 360, 320, 195]) {
    const { ctx, page } = await open({ width });
    try {
      await signIn(page, email); await goTo(page, k);
      const row = await faults(page);
      const ids = (await page.$$eval("header.os-hdr button", (els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getAttribute("data-testid")))).join();
      ok(`${who} at ${width}: Back first, every button whole and 44px`, row.length === 0 && ids.startsWith("header-back,") && ids.endsWith("topbar-alerts,header-account"), `${ids} ${row.join(" · ")}`);
      await shot(page, `header-${who.replace(/\W/g, "")}-${width}`);
    } finally { await ctx.close(); }
  }
  // Both used to be lost for good (lib/lazyAgain.jsx); the pad, which stands under no error boundary, took the screen with it.
  group("the signal drops while a page's code, and the pad's, is on its way");
  for (const [what, email, word] of /** @type {const} */ ([["the Match Centre", COACH, "mc-open-"], ["the pad", SCORER, "pad-app"]])) {
    const files = [];
    for (const f of await readdir("apps/web/dist/assets")) if (f.endsWith(".js") && (await readFile(join("apps/web/dist/assets", f), "utf8")).includes(word)) files.push(f);
    const { ctx, page } = await open(), mine = errors.length; let gone = true, lost = 0;
    await ctx.route((u) => files.some((f) => u.pathname.endsWith(`/${f}`)), (r) => { if (!gone) return r.continue(); lost++; return r.abort(); });
    try {
      await signIn(page, email);
      const pad = email === SCORER;
      await goTo(page, "matches");
      if (pad) {
        await tid(page, `mc-open-${fx.live}`).first().click({ position: { x: 14, y: 14 } }); await until(async () => (await tid(page, "match-view").count()) === 1); await afterReads(page, 700);
        await page.locator('button[data-testid="mc-enter-scoring"]').first().click();
      }
      ok(`${what}: asked for twice, then a card and not a blank screen`, await until(async () => (await tid(page, "not-arrived").count()) === 1, 12000) && lost >= 2, `${files.join()} ${lost} lost; ${(await page.innerText("body")).slice(0, 200)}`);
      gone = false;
      await tid(page, "not-arrived-again").click({ timeout: 5000 });
      const there = pad ? page.locator(".scorer-shell .os-exit-scorer") : tid(page, `mc-open-${fx.live}`);
      ok(`${what}: Try again brings it, with the signal back`, await until(async () => (await there.count()) > 0, 15000) && await tid(page, "not-arrived").count() === 0, (await page.innerText("body")).slice(0, 300));
    } finally { errors.length = mine; await ctx.close(); }
  }
  group("a laptop: the same place in the header");
  {
    const { ctx, page } = await open({ width: 1366, desk: true });
    try {
      await signIn(page, COACH);
      ok("not on the first screen", await says(page) === null);
      for (const k of ["matches", "calendar"]) { await (await destLocator(page, k)).click(); await on(page, k); }
      const row = await faults(page), ids = (await page.$$eval("header.os-hdr button", (els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getAttribute("data-testid")))).join();
      ok("first in the header, 44px, named", await says(page) === "Back to Matches" && ids.startsWith("header-back") && row.length === 0, `${await says(page)} ${ids} ${row.join(" · ")}`);
      await shot(page, "header-laptop");
      await tid(page, "header-back").focus(); await page.keyboard.press("Enter");
      ok("by the keyboard too", await on(page, "matches") && await says(page) === "Back to Today", await says(page));
      await back(page, "phone");
      ok("and home", await on(page, "dashboard") && await says(page) === null);
    } finally { await ctx.close(); }
  }
  ok("no errors on any page", errors.length === 0, errors.slice(0, 4).join(" | "));
} catch (e) {
  fail++; console.log(`  ✗ the walk stopped after "${last}" —`, e?.stack ?? e);
} finally {
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-1500));
console.log(`\nsmoke-browser-back: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
