// Real app, real reads. From a worktree with its env sourced: N=… OUT=… node .s.mjs
import { createRequire } from "node:module"; import { spawn } from "node:child_process"; import { createServer } from "node:http"; import { readFile } from "node:fs/promises"; import { readFileSync } from "node:fs"; import { join, extname } from "node:path";
import { appUrl, port } from "./tools/db-url.mjs";
const { chromium } = createRequire("/opt/node22/lib/node_modules/")("playwright");
const API_PORT = port(8961), WEB = port(4461), API = `http://127.0.0.1:${API_PORT}`, N = process.env.N, OUT = process.env.OUT, css = readFileSync(`${N}/fonts.css`, "utf8");
const api = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB}` }, stdio: "ignore" });
const TY = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const web = createServer(async (r, s) => { const u = new URL(r.url, "http://x").pathname; let b, t; try { const f = join("apps/web/dist", u === "/" ? "index.html" : u); b = await readFile(f); t = TY[extname(f)] ?? "application/octet-stream"; } catch { b = await readFile("apps/web/dist/app.html").catch(() => readFile("apps/web/dist/index.html")); t = "text/html"; } s.writeHead(200, { "content-type": t }); s.end(b); });
await new Promise((r) => web.listen(WEB, r));
for (let i = 0; i < 60; i++) { if (await fetch(`${API}/api/health`).then(() => 1, () => 0)) break; await new Promise((r) => setTimeout(r, 300)); }
const b = await chromium.launch();
export async function open(scheme, email, path = "/app/me", width = 390) {
  const ctx = await b.newContext({ viewport: { width, height: 844 }, colorScheme: scheme, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  await ctx.route((u) => !/localhost|127\.0\.0\.1/.test(u.hostname), (r) => (/fonts\.googleapis/.test(r.request().url()) ? r.fulfill({ contentType: "text/css", body: css }) : r.abort()));
  const page = await ctx.newPage(); page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.addInitScript(`window.__SCRBRD_API_BASE__=${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB}${path}`, { waitUntil: "networkidle" });
  await page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first().click({ timeout: 2500 }).catch(() => {});
  await page.locator("#login-email").fill(email, { timeout: 8000 }); await page.locator("button", { hasText: /^Sign In$/ }).first().click();
  await page.waitForSelector('[data-testid="os-main"]', { timeout: 15000 }).catch(async (e) => { await page.screenshot({ path: `${OUT}/x-stuck.png` }); throw e; });
  await page.waitForLoadState("networkidle"); await page.waitForTimeout(1200); return { ctx, page };
}
try { await (await import(process.env.JOB)).default({ open, OUT }); } catch (e) { console.log("STOPPED", e.message.slice(0, 400)); }
await b.close(); web.close(); api.kill(); process.exit(0);
