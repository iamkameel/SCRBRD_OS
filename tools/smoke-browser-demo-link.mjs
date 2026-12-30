#!/usr/bin/env node
/**
 * /app/demo, the demo at a fingertip (Kameel, 23 Dec 2026), in a real browser.
 *
 *   A  390 × 844: opens straight on the pad, a T20 innings already under way.
 *      A four, a wicket and an undo read right on the board. "Start again" and
 *      a reopening are both the same position. "Demo. Nothing is saved or
 *      sent." is always on it. No request leaves the page for the API, and no
 *      store on the phone holds anything of it.
 *   B  Leaving: "That's the scorer's side", and the pad again. No way into the
 *      signed-out demonstration, which names real schools.
 *   C  `home` in the address: accepted, kept for next time, refused.
 *   D  No signal, after one opening: the pad.
 *   E  A server that never answers: open inside three seconds.
 *   F  A signed-in scorer with a match under way opens the demo, plays with it
 *      and goes back: every store on the phone is as it was, and so is the ball.
 *   G  390 × 667 and 1366: nothing under 12px or 44px, no sideways scroll, in
 *      both themes.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-demo-link.mjs
 *   BROWSER_DEMO_LINK_SHOTS=/some/dir  also writes the screens
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

const WEB_PORT = port(5417);
const API_PORT = port(8937);
const API = `http://127.0.0.1:${API_PORT}`;
const ORIGIN = `http://localhost:${WEB_PORT}`;
const SHOTS = process.env.BROWSER_DEMO_LINK_SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const PHONE = { width: 390, height: 844 };
const START = "38 for 2, 6.2 overs";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-demo-link-secret", WEB_ORIGIN: ORIGIN },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

// The page's own server: it can stop answering, as a sleeping host does.
let asleep = false;
const web = createServer(async (req, res) => {
  if (asleep) return;
  const url = new URL(req.url, "http://x").pathname;
  if (url === "/live/at-rest") { res.writeHead(200, { "content-type": "text/html" }); res.end("<title>at rest</title>"); return; }
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const browser = await chromium.launch({ ...launchOptions() });
const errors = [];
/** A phone of its own: its page, every request it made, and what the walk reads off it. */
async function phone(opts = {}) {
  const ctx = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, ...opts });
  await offline(ctx);
  const asked = [];
  ctx.on("request", (r) => asked.push(r.url()));
  const page = await ctx.newPage();
  watchReads(page);
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const board = async () => ((await page.locator('header [role="status"][aria-live="polite"]').first().textContent({ timeout: 1500 }).catch(() => "")) || "").trim();
  const until = async (fn, ms = 8000, step = 100) => { for (let t = 0; t < ms; t += step) { if (await fn()) return true; await page.waitForTimeout(step); } return !!(await fn()); };
  const key = async (re) => { await tid("basic-pad").locator("button", { hasText: re }).first().click({ timeout: 4000 }); await page.waitForTimeout(250); };
  return { ctx, page, asked, tid, board, until, key,
    toApi: () => asked.filter((u) => u.startsWith(API) || new URL(u).pathname.startsWith("/api/")),
    open: async (path) => { const t = Date.now(); await page.goto(ORIGIN + path, { waitUntil: "commit" }); await tid("basic-pad").waitFor({ timeout: 20000 }); return Date.now() - t; },
    kept: () => page.waitForFunction(() => document.documentElement.dataset.demoKept === "yes", null, { timeout: 30000 }).then(() => true, () => false),
    title: () => page.locator('[data-testid="pad-titlebar"] h1').innerText(),
    shot: async (name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); } };
}
/** Everything this phone's stores hold, but for the demo's one key. */
const stores = (page) => page.evaluate(async () => {
  const out = { local: {}, dbs: {} };
  for (const k of Object.keys(localStorage)) if (k !== "scrbrd-demo-home") out.local[k] = localStorage.getItem(k);
  for (const { name } of await indexedDB.databases()) {
    if (!name) continue;
    const db = await new Promise((res, rej) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    out.dbs[name] = {};
    for (const s of db.objectStoreNames) {
      const os = db.transaction(s, "readonly").objectStore(s);
      const read = (q) => new Promise((res) => { q.onsuccess = () => res(q.result); q.onerror = () => res([]); });
      const [keys, rows] = await Promise.all([read(os.getAllKeys()), read(os.getAll())]);
      keys.forEach((k, i) => { out.dbs[name][`${s}/${String(k)}`] = JSON.stringify(rows[i]); });
    }
    db.close();
  }
  return out;
});
/** Nothing read under 12px, nothing tapped under 44px, nothing off the side. */
const floors = (page) => page.evaluate(() => {
  const bad = [];
  for (const n of document.querySelectorAll("#root *")) {
    if (n.closest(".sr-only") || n.closest("svg") || n.tagName === "STYLE") continue;
    const cs = getComputedStyle(n), r = n.getBoundingClientRect();
    if (cs.display === "none" || cs.visibility === "hidden" || !r.height) continue;
    if ([...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(cs.fontSize) < 12) bad.push(`${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
    if (/^(BUTTON|A)$/.test(n.tagName) && (r.height < 43.5 || r.width < 43.5)) bad.push(`${Math.round(r.width)}x${Math.round(r.height)} "${n.textContent.trim().slice(0, 30)}"`);
  }
  const d = document.documentElement;
  if (d.scrollWidth > d.clientWidth) bad.push(`scrolls sideways: ${d.scrollWidth} in ${d.clientWidth}`);
  return bad;
});

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  group("A. Straight onto the pad, fresh every time, and nothing kept or sent");
  const a = await phone();
  await a.open("/app/demo");
  ok("the pad, on a match under way", (await a.board()) === START, await a.board());
  ok("...of the two default sides", (await a.title()) === "Home 1XI v Visitors 1XI", await a.title());
  ok("...with nothing asked first", (await a.page.locator('[role="dialog"]').count()) === 0);
  ok("it says it is a demo", (await a.tid("demo-label").innerText()) === "Demo. Nothing is saved or sent.");
  ok("...in the first screen", await a.tid("demo-label").evaluate((n) => { const r = n.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
  ok("the title a home screen takes", (await a.page.title()) === "SCRBRD demo"
     && (await a.page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute("content")) === "SCRBRD demo");
  ok("...and its icon opens the demo, not the app's sign-in: no manifest names another address", (await a.page.locator('link[rel="manifest"]').count()) === 0);
  ok("not for a search engine", /noindex/.test(await a.page.locator('meta[name="robots"]').getAttribute("content")));
  await a.shot("1-pad-390x844");
  await a.key(/^4/);
  ok("a four", (await a.board()) === "42 for 2, 6.3 overs", await a.board());
  await a.shot("2-four-390x844");
  await a.key(/wicket/i);
  await a.page.locator('[role="dialog"] button', { hasText: /^Bowled/ }).first().click({ timeout: 4000 });
  await a.page.waitForTimeout(300);
  const confirm = a.page.locator('[role="dialog"] button', { hasText: /confirm|record/i }).first();
  if (await confirm.count()) await confirm.click({ timeout: 4000 });
  ok("a wicket", await a.until(async () => (await a.board()) === "42 for 3, 6.4 overs"), await a.board());
  await a.shot("3-next-batter-390x844");
  await a.page.locator('[role="dialog"] button', { hasText: /Fairbairn/ }).first().click({ timeout: 4000 });
  await a.page.waitForTimeout(400);
  const undo = a.page.locator("button", { hasText: /undo/i }).first();
  await undo.click({ timeout: 4000 }); await a.page.waitForTimeout(300);
  if ((await a.board()) !== "42 for 2, 6.3 overs") { await undo.click({ timeout: 4000 }); await a.page.waitForTimeout(300); }
  ok("undone, the wicket is off the board", (await a.board()) === "42 for 2, 6.3 overs", await a.board());
  await a.tid("pad-menu").click(); await a.tid("demo-start-again").click();
  ok("Start again is the start", await a.until(async () => (await a.board()) === START), await a.board());
  await a.key(/^6/);
  ok("...and the next ball counts from it", (await a.board()) === "44 for 2, 6.3 overs", await a.board());
  await a.tid("pad-menu").click();
  ok("the menu offers nothing that is kept on the phone", (await a.tid("pad-display").count()) === 0 && (await a.tid("pad-say").count()) === 0 && (await a.tid("pad-pro-mode").count()) === 1);
  await a.open("/app/demo");
  ok("reopened, it is fresh", (await a.board()) === START, await a.board());
  const putAway = (ms) => a.page.evaluate((ms) => {
    const now = Date.now, say = (v) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v }); document.dispatchEvent(new Event("visibilitychange")); };
    say("hidden"); Date.now = () => now() + ms; say("visible"); Date.now = now;
  }, ms);
  await a.key(/^4/);
  await putAway(10_000);
  ok("a glance at another app loses nothing", (await a.board()) === "42 for 2, 6.3 overs", await a.board());
  // A name typed while the pad draws again behind the sheet (a sync answers, the phone turns dark): the field keeps
  // the keyboard. A sheet that took the focus back lost every letter after the redraw.
  for (let i = 0; i < 3; i++) await a.key(/^1/);
  const named = a.page.getByLabel("Bowler name");
  ok("the over is done, and the sheet asks who bowls next", await a.until(async () => (await named.count()) === 1), await a.board());
  await named.click();
  await a.page.keyboard.type("Ba");
  await a.page.emulateMedia({ colorScheme: "dark" }); await a.page.waitForTimeout(200);
  await a.page.keyboard.type("ker");
  await a.page.emulateMedia({ colorScheme: "light" });
  ok("a name typed while the pad draws again keeps every letter", (await named.inputValue()) === "Baker", await named.inputValue());
  await putAway(120_000);
  ok("put away and opened again, it is fresh", await a.until(async () => (await a.board()) === START), await a.board());
  await a.page.getByRole("button", { name: "Analysis" }).first().click();
  await a.page.waitForTimeout(800);
  ok("shots on the wagon wheel", /8 placed/.test(await a.page.locator("main").innerText()));
  await a.shot("4-analysis-390x844");
  ok("kept for no signal by its first opening", await a.kept());
  const none = await stores(a.page);
  ok("nothing of it in this phone's stores", Object.keys(none.local).length === 0 && Object.values(none.dbs).every((d) => Object.keys(d).length === 0), JSON.stringify(none));
  ok("no request left the page for the API", a.toApi().length === 0, a.toApi().slice(0, 3).join(" "));

  group("B. The way out");
  await a.open("/app/demo");
  await a.tid("exit-scorer").click();
  const left = await a.tid("demo-left").innerText();
  ok("That's the scorer's side", /That's the scorer's side/.test(left));
  ok("...with one button, no link away, and nothing under a floor", (await a.tid("demo-left").locator("a").count()) === 0
     && (await a.tid("demo-left").locator("button").count()) === 1 && (await floors(a.page)).length === 0, (await floors(a.page)).join(" | "));
  await a.shot("5-scorers-side-390x844");
  await a.tid("demo-again").click();
  ok("Score it again is the start", await a.until(async () => (await a.board()) === START), await a.board());
  await a.open("/app/demo/coach");
  ok("no page behind it: any address under it is the pad", (await a.board()) === START && new URL(a.page.url()).pathname === "/app/demo", a.page.url());
  ok("no school is named", !/Hilton|Michaelhouse|Kearsney/.test(left + (await a.page.locator("body").innerText())));

  group("C. The home side's name, in the address");
  const c = await phone();
  await c.open("/app/demo?home=Westville%201XI");
  ok("accepted", (await c.title()) === "Westville 1XI v Visitors 1XI", await c.title());
  await c.shot("7-westville-390x844");
  await c.open("/app/demo");
  ok("kept for next time", (await c.title()) === "Westville 1XI v Visitors 1XI", await c.title());
  ok("...and in the address an icon is made from", c.page.url().endsWith("/app/demo?home=Westville%201XI"), c.page.url());
  for (const bad of ["<b>x</b>", "A".repeat(31), "1XI; drop", "", "...", "%F0%9F%8F%8F"]) {
    await c.open(`/app/demo?home=${bad.startsWith("%") ? bad : encodeURIComponent(bad)}`);
    ok(`"${bad.slice(0, 12)}" is ignored`, (await c.title()) === "Westville 1XI v Visitors 1XI", await c.title());
  }
  const long = "St. Mary's-on-the-Hill 1st XI";
  await c.open(`/app/demo?home=${encodeURIComponent(long)}`);
  ok("the longest kind of name fits", (await c.title()) === `${long} v Visitors 1XI` && (await floors(c.page)).length === 0, (await floors(c.page)).join(" | "));

  group("D. No signal, after one opening");
  const d = await phone();
  await d.open("/app/demo");
  ok("kept", await d.kept());
  await d.ctx.setOffline(true);
  const tookOff = await d.open("/app/demo");
  ok("it opens", (await d.board()) === START, await d.board());
  ok("...at once", tookOff < 2000, `${tookOff} ms`); console.log("  opened with no signal in", tookOff, "ms");
  await d.key(/^1/);
  ok("...and scores", (await d.board()) === "39 for 2, 6.3 overs", await d.board());
  await d.ctx.setOffline(false);

  group("E. A server that never answers");
  asleep = true;
  const tookSlow = await d.open("/app/demo");
  ok("it opens inside three seconds", tookSlow < 3000 && (await d.board()) === START, `${tookSlow} ms`);
  asleep = false; web.closeAllConnections();

  group("F. A signed-in scorer opens it by accident");
  await padOpensOn("77777777-0000-0000-0000-000000000002");   // a pad opens 30 minutes before its match (db/253), and the seed's are days ahead
  const f = await phone();
  await f.page.goto(`${ORIGIN}/app`, { waitUntil: "networkidle" });
  await f.page.locator("button", { hasText: /Scorer/ }).first().click({ timeout: 6000 });
  await f.page.locator("button", { hasText: /^Sign In$/ }).first().click({ timeout: 6000 });
  await f.tid("os-main").waitFor({ timeout: 15000 });
  await afterReads(f.page, 1500);
  await f.page.locator("nav button", { hasText: /Matches/ }).first().click({ timeout: 6000 });
  await afterReads(f.page, 1500);
  await f.page.evaluate(() => {
    const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
    for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
      let card = b;
      while (card.parentElement && card.getAttribute("role") !== "listitem" && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
      if (/Michaelhouse/i.test(card.textContent || "")) { b.click(); return; }
    }
  });
  await f.tid("toss-won-home").click({ timeout: 15000 });
  await f.tid("toss-decision-bat").click();
  await f.tid("toss-confirm").click();
  await afterReads(f.page, 1200);
  const pick = async () => { // the openers and the bowler, whoever is offered first
    for (let i = 0; i < 8 && !(await f.page.evaluate(() => !document.querySelector('[role="dialog"]') && !!document.querySelector('[data-testid="basic-pad"]'))); i++) {
      const typed = f.page.locator('[role="dialog"] input').last();
      const row = f.page.locator('[role="dialog"] button:not([disabled])', { hasText: /^\s*\d+\s*\n?\s*[A-Z]/ }).first();
      if (await row.count()) await row.click({ timeout: 2000 }).catch(() => {});
      else if (await typed.count()) { await typed.fill("B Botha"); await f.page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 2000 }).catch(() => {}); }
      await f.page.waitForTimeout(500);
    }
  };
  await pick();
  const block = f.tid("scoring-blocked-fix");
  if (await block.count()) { await block.first().click(); await f.page.waitForTimeout(400); await pick(); }
  await f.key(/^4/); await f.key(/^1/);
  const mine = await f.board();
  ok("his match is under way", mine === "5 for 0, 0.2 overs", mine);
  await afterReads(f.page, 1500);
  // Away from the pad, on a page that runs none of the app (and which the worker leaves alone), his stores are at rest.
  const atRest = async () => { await f.page.goto(`${ORIGIN}/live/at-rest`); await f.page.waitForTimeout(500); return JSON.stringify(await stores(f.page)); };
  const before = await atRest();
  const his = JSON.parse(before).dbs, keys = Object.entries(his).flatMap(([db, rows]) => Object.keys(rows).map((k) => `${db}/${k}`));
  ok("...and kept on his phone, log, outbox and session", keys.some((k) => /^scrbrd\/kv\/match:7{8}-/.test(k)) && keys.some((k) => /^scrbrd-outbox\/.*7{8}-/.test(k))
     && keys.includes("scrbrd/kv/session"), keys.join(" "));
  f.asked.length = 0;
  await f.open("/app/demo?home=Oops%201XI");
  await f.key(/^6/); await f.tid("pad-menu").click(); await f.tid("demo-start-again").click(); await f.key(/^2/);
  await f.tid("exit-scorer").click();
  await f.page.waitForTimeout(1000);
  ok("nothing was asked of the API while he was there", f.toApi().length === 0, f.toApi().slice(0, 3).join(" "));
  const now = await atRest();
  ok("every store on his phone is as it was", now === before, `${before.length} v ${now.length}`);
  await f.page.goto(`${ORIGIN}/app`, { waitUntil: "domcontentloaded" });
  ok("back at /app, his match is on the same ball", await f.until(async () => (await f.board()) === mine, 15000), await f.board());

  group("G. The other sizes, both themes");
  for (const [name, viewport] of Object.entries({ "390x667": { width: 390, height: 667 }, "390x844": PHONE, "1366x768": { width: 1366, height: 768 } })) {
    for (const colorScheme of ["dark", "light"]) {
      const g = await phone({ viewport, colorScheme, ...(viewport.width > 1000 ? { isMobile: false, hasTouch: false } : {}) });
      await g.open("/app/demo");
      await g.page.waitForTimeout(400);
      const bad = await floors(g.page);
      ok(`${name} ${colorScheme}: the floors`, bad.length === 0, bad.join(" | "));
      ok(`${name} ${colorScheme}: the first runs are on the first screen`, await g.tid("basic-pad").locator("button", { hasText: /^4/ }).first()
        .evaluate((n) => n.getBoundingClientRect().bottom <= innerHeight));
      await g.shot(`8-pad-${name}-${colorScheme}`);
      await g.key(/^4/);
      ok(`${name} ${colorScheme}: the next tap is a ball`, (await g.board()) === "42 for 2, 6.3 overs", await g.board());
      await g.ctx.close();
    }
  }
  ok("no application errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  ok(`the browser walk threw: ${e.message?.slice(0, 300)}`, false, e.stack?.split("\n").filter((l) => /demo-link/.test(l)).slice(0, 2).join(" "));
} finally {
  await browser.close();
  web.closeAllConnections();
  web.close();
  api.kill("SIGTERM");
}
if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").split("\n").slice(0, 10).join("\n"));
console.log(`\n${"─".repeat(52)}\nBROWSER DEMO LINK SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
