/**
 * The demonstration match on a phone, from signing in to the pad: a server,
 * the built app and a scorer's thumbs. Used by the walks of the pad's own
 * layout (smoke-browser-pad-steps.mjs), which need a pad and no fixture.
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { appUrl, port } from "./db-url.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };

export async function stage(name, webPort, apiPort) {
  const WEB = port(webPort), API_PORT = port(apiPort), API = `http://127.0.0.1:${API_PORT}`, ORIGIN = `http://localhost:${WEB}`;
  const api = spawn(process.execPath, ["services/api/server.mjs"], {
    env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
      SESSION_SECRET: `${name}-walk`, WEB_ORIGIN: ORIGIN }, stdio: ["ignore", "ignore", "inherit"] });
  const web = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x").pathname;
    let body, type;
    try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[/** @type {keyof typeof TYPES} */ (extname(f))] ?? "application/octet-stream"; }
    catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
    res.writeHead(200, { "content-type": type }); res.end(body);
  });
  await new Promise((r) => web.listen(WEB, () => r(null)));
  for (let i = 0; i < 60; i++) { if (await fetch(`${API}/api/health`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 250)); }
  const browser = await chromium.launch({ ...launchOptions() });
  const errors = /** @type {string[]} */ ([]);

  /** A phone, signed in, on the scorer's start screen. @param {{width: number, height: number, scheme?: "light" | "dark", scale?: number, reduced?: boolean}} o */
  async function phoneIn({ width, height, scheme = "light", scale = 1, reduced = false }) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: scale,
      colorScheme: scheme, reducedMotion: reduced ? "reduce" : "no-preference" });
    await offline(ctx);
    const page = await ctx.newPage();
    await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    const tid = (/** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
    const word = async (/** @type {RegExp} */ re, ms = 6000) => { await page.locator("button:not([disabled])", { hasText: re }).first().click({ timeout: ms }); await page.waitForTimeout(250); };
    const tap = async (/** @type {string} */ id) => { await tid(id).first().click({ timeout: 6000 }); await page.waitForTimeout(120); };
    await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });
    await word(/Get Started|Log In|Sign in to SCRBRD|^Sign in$/i); await page.waitForTimeout(400);
    await page.fill("#login-email", "scorer@example.invalid"); await word(/^Sign In$/); await page.waitForTimeout(2200);
    await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
    await page.waitForTimeout(900);
    const at = async () => { await page.setViewportSize({ width, height }); await page.waitForTimeout(300); };
    return { ctx, page, tid, word, tap, at };
  }
  /** The scorer on the pad's own practice match. @param {{width: number, height: number, scheme?: "light" | "dark", scale?: number, reduced?: boolean}} o */
  async function phone(o) {
    const { ctx, page, tid, word, tap, at } = await phoneIn(o);
    await word(/Practice match/); await page.waitForTimeout(900);
    await at();
    /** Step 1 of the demonstration answered, on the sides. @param {"full" | "quick"} profile */
    const toSides = async (profile = "full") => {
      await tid("demo-team-0").selectOption("South Africa"); await tid("demo-team-1").selectOption("Pakistan");
      if (profile === "quick") { await page.locator('[data-testid="setup-what-to-record"] summary').click(); await word(/Basic Scoring/); }
      await tap("demo-next");
    };
    /** From the sides to the pad, South Africa in. */
    const toPad = async () => {
      await tap("demo-next");
      await word(/^\s*South Africa/); await page.locator("button[role=radio]", { hasText: /^Bat$/ }).click(); await tap("toss-confirm");
      await tid("setup-batter").nth(0).click(); await tid("setup-batter").nth(1).click(); await tap("openers-next");
      await tid("setup-bowler-pick").last().click(); await tap("setup-start");
      await tid("pad-board").waitFor({ timeout: 8000 }); await page.waitForTimeout(400);
    };
    return { ctx, page, tid, word, tap, toSides, toPad };
  }
  return { phone, phoneIn, errors, browser, ORIGIN, close: async () => { await browser.close(); web.close(); api.kill(); } };
}
