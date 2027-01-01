#!/usr/bin/env node
/**
 * A fixture put right, on a phone (db/219).
 *
 * The person it is for is the director of sport who typed the wrong side. He
 * signs in at 390 wide, opens the match, gives it the right side, opponent and
 * overs, reads back what will change and who is told, and saves. Then a parent
 * of the right side, who never answered for this match, signs in on hers and
 * reads that it is her boy's match; he moves it an hour, and she reads that too.
 *
 *   pnpm build && node tools/run-smoke-api.mjs browser-put-right
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destByWord } from "./walk-nav.mjs";
import { openDetails } from "./walk-tabs.mjs";

const WEB_PORT = port(5389);
const API_PORT = port(8889);
const API = `http://127.0.0.1:${API_PORT}`;
const DEBUG = !!process.env.BROWSER_PUT_RIGHT_DEBUG;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

const browser = await chromium.launch({ ...launchOptions() });

async function open() {
  // South African time, so a date and a time typed into the forms are the
  // ones the database reads (db/133's clash words are SAST).
  const ctx = await browser.newContext({ timezoneId: "Africa/Johannesburg", viewport: { width: 390, height: 844 }, hasTouch: true });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}

const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signInAs(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2200);
  return (await page.locator('[data-testid="persona-bar"], [data-testid="os-main"]').count()) > 0;
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).first().innerText().catch(() => "");
async function nav(page, label) {
  const l = (await destByWord(page, label));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  const token = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, deviceId: "put-right-walk" }) })).json()).token;
  const dosTok = await token("sarah@example.invalid");
  const call = async (path, body, tok = dosTok) => { const r = await fetch(`${API}${path}`, { method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json().catch(() => null) }; };

  group("A fixture arranged for the wrong side");
  const theirs = (await call("/api/read/matches")).body?.rows?.find((m) => m.team_code === "1XI" && m.school_id);
  const at = new Date(Date.now() + 20 * 864e5); at.setUTCHours(7, 0, 0, 0);
  const made = await call("/api/fixtures", { schoolId: theirs?.school_id, teamCode: "2XI", opponent: "Putright College", startsAt: at.toISOString(), format: "T20", overs: 20 });
  const M = made.body?.id;
  ok("it is arranged", made.status === 200 && !!M, JSON.stringify(made));

  group("The director of sport puts it right on his phone");
  const dos = await open();
  ok("he signs in", await signInAs(dos.page, "sarah@example.invalid"));
  await nav(dos.page, "Match Centre");
  await openDetails(dos.page, M);
  await afterReads(dos.page, 500);
  await tid(dos.page, "fixture-put-right-open").click({ timeout: 6000 });
  ok("nothing to save until something is changed", await tid(dos.page, "fixture-put-right-next").isDisabled());
  await tid(dos.page, "put-right-home-team").selectOption("1XI");
  await tid(dos.page, "put-right-format").selectOption("One-Day");
  ok("the format brings its overs", (await tid(dos.page, "put-right-overs").inputValue()) === "50");
  await tid(dos.page, "put-right-overs").fill("30");
  const box = await tid(dos.page, "fixture-put-right-next").boundingBox();
  ok("the button is a thumb's size and on the screen", box?.height >= 43.99 && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  await tid(dos.page, "fixture-put-right-next").click();
  const ask = await inner(dos.page, "fixture-put-right-ask");
  ok("he reads back what changes, and who is told", /1st XI, not 2nd XI/.test(ask) && /One-Day, 30 overs, not T20, 20 overs/.test(ask) && /told now/.test(ask), ask);
  if (process.env.SHOT) await dos.page.screenshot({ path: process.env.SHOT });
  ok("the page does not run off the side", await dos.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await tid(dos.page, "fixture-put-right-confirm").click();
  await tid(dos.page, "fixture-put-right-done").waitFor({ timeout: 8000 }).catch(() => {});
  ok("it says it is put right", /Put right, and everybody who would come is told/.test(await inner(dos.page, "fixture-put-right-done")), await inner(dos.page, "fixture-put-right"));
  const now = (await call("/api/read/matches")).body?.rows?.find((m) => m.id === M);
  ok("the match is the 1st XI's, One-Day, 30 overs", now?.team_code === "1XI" && now?.format === "One-Day" && Number(now?.overs) === 30, JSON.stringify(now));

  group("A parent who never answered hears of it, and of a new time");
  await tid(dos.page, "fixture-reschedule-open").click({ timeout: 6000 });
  const later = new Date(at.getTime() + 3600e3 + 2 * 3600e3).toISOString();
  await dos.page.locator('[data-testid="fixture-reschedule"] input[type="date"]').fill(later.slice(0, 10));
  await dos.page.locator('[data-testid="fixture-reschedule"] input[type="time"]').fill(later.slice(11, 16));
  await tid(dos.page, "fixture-reschedule-save").click();
  await afterReads(dos.page, 1500);
  const pa = await open();
  ok("she signs in", await signInAs(pa.page, "parent@example.invalid"));
  await pa.page.locator("nav button", { hasText: /^Notices$/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(pa.page, 1500);
  const notices = await inner(pa.page, "family-notices");
  ok("she reads that it is her boy's match", notices.includes("Your match · 1XI v Putright College"), notices.slice(0, 400));
  ok("...and that its time has changed, though she never answered", notices.includes("Changed · 1XI v Putright College"), notices.slice(0, 400));

  group("Refused once the pad has begun, or to somebody who may not");
  const coach = await call(`/api/fixtures/${M}`, { overs: 25 }, await token("parent@example.invalid"));
  ok("a parent changes nothing", coach.status === 403, JSON.stringify(coach));
  const off = await call(`/api/fixtures/${M}`, { status: "abandoned" });
  const late = await call(`/api/fixtures/${M}`, { overs: 25 });
  ok("a match called off is not put right", off.status === 200 && late.status === 422 && late.body?.error === "put_right_before_play", JSON.stringify(late));
  ok("no errors on either phone", dos.errors.length + pa.errors.length === 0, [...dos.errors, ...pa.errors].join(" | "));
} catch (e) {
  ok(`the browser put-right walk threw: ${e.message?.slice(0, 160)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
} finally {
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill("SIGTERM");
}

if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER PUT-RIGHT SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
