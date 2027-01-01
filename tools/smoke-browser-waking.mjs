#!/usr/bin/env node
/**
 * THE WAITING PAGE (ui/wakingPage.js, public/sw.js): a phone that has opened SCRBRD before, and a server that is asleep.
 * The built client, served here by a small stand-in for the host: awake, asleep (a 503 marked "hibernate", with a page of
 * the host's own), at fault, or no signal. No API and no database.
 */
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "apps", "web", "dist");
const SHOTS = process.env.WAKING_SHOTS;
if (SHOTS) await mkdir(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, /** @type {any} */ d = "") => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };

const TYPE = /** @type {Record<string, string>} */ ({ ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" });
let host = "awake", health = 0;
const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://x").pathname;
  if (path === "/api/health") health++;
  if (host === "asleep") { res.writeHead(503, { "content-type": "text/html; charset=utf-8", "retry-after": "5", "x-render-routing": "hibernate-pending-wake" }); return void res.end("<title>The host's own page</title>APPLICATION LOADING"); }
  if (host === "fault") { res.writeHead(502, { "content-type": "text/html" }); return void res.end("<title>Bad gateway</title>Bad gateway"); }
  if (path === "/api/health") { res.writeHead(200, { "content-type": "application/json" }); return void res.end('{"ok":true,"db":"ok"}'); }
  if (path.startsWith("/api/")) { res.writeHead(401, { "content-type": "application/json" }); return void res.end('{"error":"unauthenticated"}'); }
  if (/^\/live\//.test(path)) { res.writeHead(200, { "content-type": "text/html" }); return void res.end("<title>A live page</title>live"); }
  const file = path === "/" ? "home.html" : extname(path) ? path.slice(1) : "index.html";
  const body = await readFile(join(DIST, file)).catch(() => null);
  res.writeHead(body ? 200 : 404, { "content-type": TYPE[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
  res.end(body ?? "");
});
await new Promise((done) => server.listen(0, "127.0.0.1", () => done(null)));
const base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
const browser = await chromium.launch(launchOptions());
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

/** A phone that has opened the app once, with the server awake. */
async function known(/** @type {any} */ more = {}) {
  host = "awake";
  const ctx = await browser.newContext({ ...phone, ...more });
  await ctx.route(/googleapis|gstatic|googletagmanager/, (r) => r.abort());
  const page = await ctx.newPage();
  const faults = /** @type {string[]} */ ([]);
  page.on("pageerror", (e) => faults.push(e.message));
  await page.goto(`${base}/app`);
  await page.waitForFunction(() => navigator.serviceWorker.controller && caches.match("/waking.html").then(Boolean));
  await page.reload({ waitUntil: "networkidle" });
  return { ctx, page, faults };
}
const title = (/** @type {any} */ p) => p.title();
const isApp = (/** @type {any} */ p) => p.waitForFunction(() => !!document.querySelector("#root")?.children.length, null, { timeout: 8000 }).then(() => true, () => false);

console.log("\n1. The server asleep, on a phone that has opened SCRBRD before");
{
  const { ctx, page, faults } = await known();
  host = "asleep"; health = 0;
  await page.goto(`${base}/app/matches`);
  ok("our waiting page, not the host's", (await title(page)) === "SCRBRD is opening", await title(page));
  ok("the board reads SCRBRD, and one line says what is happening", (await page.getByRole("img", { name: "SCRBRD" }).count()) === 1 && /opens by itself in about a minute/.test(await page.getByRole("status").innerText()));
  ok("nothing is wider than the phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: join(SHOTS, "waking-390-1.png") }); }
  await page.waitForFunction(() => document.querySelectorAll("#over .on").length === 2, null, { timeout: 9000 }).catch(() => {});
  ok("the over fills as the balls are hit, and its runs add up", (await page.locator("#over .on").allInnerTexts()).join() === "1,4" && (await page.locator("#runs").innerText()) === "5", await page.locator("#card").innerText());
  if (SHOTS) for (const [i, ms] of [[2, 700], [3, 500], [4, 450]]) { await page.waitForTimeout(ms); await page.screenshot({ path: join(SHOTS, `waking-390-${i}.png`) }); }
  ok("it has asked the server whether it is up", health >= 1, health);
  ok("the button is not there yet", !(await page.getByRole("button").isVisible()));
  host = "awake";
  ok("the server wakes: the app opens by itself", await isApp(page) && (await title(page)) !== "SCRBRD is opening", await title(page));
  ok("...at the address that was asked for", new URL(page.url()).pathname.startsWith("/app"), page.url());
  ok("no script fault", faults.length === 0, faults.join());
  for (const path of ["/", "/live/a-match"]) {
    host = "asleep"; await page.goto(base + path);
    ok(`${path}: the waiting page too`, (await title(page)) === "SCRBRD is opening", await title(page));
    host = "awake"; await page.waitForFunction(() => document.title !== "SCRBRD is opening", null, { timeout: 8000 }).catch(() => {});
    ok("...and then the page itself", (await title(page)) !== "SCRBRD is opening" && new URL(page.url()).pathname === path, `${await title(page)} ${page.url()}`);
  }
  await ctx.close();
}

console.log("\n2. Asleep, and then no signal");
{
  const { ctx, page } = await known();
  host = "asleep"; await page.goto(`${base}/app`);
  await ctx.setOffline(true);
  ok("the signal goes while it waits: the app this phone kept opens", await isApp(page), await title(page));
  await page.goto("about:blank"); await page.goto(`${base}/app`).catch(() => {});
  ok("...and again when it is opened afresh", await isApp(page), await title(page));
  await ctx.close();
}

console.log("\n3. A server at fault");
{
  const { ctx, page } = await known();
  host = "fault"; await page.goto(`${base}/app`);
  ok("the app this phone kept, not the fault's page", await isApp(page), await title(page));
  await ctx.setOffline(true); await page.goto("about:blank"); await page.goto(`${base}/app`).catch(() => {});
  ok("...which was not kept in its place", await isApp(page), await title(page));
  await ctx.close();
}

console.log("\n4. Sizes, and a phone set to less motion");
{
  for (const [name, w, h] of /** @type {[string, number, number][]} */ ([["320", 320, 568], ["on its side", 844, 390], ["laptop", 1366, 768]])) {
    const { ctx, page } = await known({ viewport: { width: w, height: h } });
    host = "asleep"; await page.goto(`${base}/app`); await page.waitForTimeout(400);
    const fits = await page.evaluate(() => ["#board", "#play", "#card", "#say"].every((s) => { const r = /** @type {any} */ (document.querySelector(s)).getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
    ok(`${name}: everything is on the screen`, fits);
    if (SHOTS) { await page.waitForTimeout(3400); await page.screenshot({ path: join(SHOTS, `waking-${name.replace(/ /g, "-")}.png`) }); }
    await ctx.close();
  }
  const { ctx, page } = await known({ reducedMotion: "reduce" });
  host = "asleep"; await page.goto(`${base}/app`); await page.waitForTimeout(700);
  ok("less motion: nothing moves, and the board reads SCRBRD", await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length === 0));
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "waking-still.png") });
  await ctx.close();
}

console.log("\n5. A server that does not wake");
{
  const { ctx, page } = await known();
  host = "asleep"; await page.clock.install(); await page.goto(`${base}/app`);
  await page.clock.runFor(95000);
  const again = page.getByRole("button", { name: "Try again" });
  ok("after a minute and a half it says so, with a button", await again.isVisible() && /longer than it should/.test(await page.getByRole("status").innerText()));
  ok("...big enough for a thumb", ((await again.boundingBox())?.height ?? 0) >= 43.99);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "waking-long.png") });
  host = "awake"; await again.click();
  ok("...and it opens the app", await isApp(page));
  await ctx.close();
}

await browser.close(); server.close();
console.log(`\n────────────────────────────────────────────────────\nWAITING PAGE WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
