#!/usr/bin/env node
/**
 * A parent opens an availability notice and answers in one tap, from a browser
 * (docs/design/PARENT_UNANSWERED.md decisions 5 and 6; db/201; the API is
 * tools/smoke-availability-remind.mjs). The seed's people; the fixture is the
 * walk's own, invented. What it proves:
 *
 *   1. AT 390 (light). D Pillay's phone opens /app?notice=<id>, the address a
 *      pushed reminder opens (D16): the app lands on Notices with that notice
 *      open and in view, its words naming her son and the fixture, the three
 *      answer keys under it, and the id gone from the address. One tap of
 *      Available is one POST, as her; the key stays pressed, the line under it
 *      says it was sent, and the server holds her answer with the reminder
 *      taken back.
 *   2. AT 1366 (dark). The coach answered for T Bekker; A Bekker opens the
 *      notice that says so: "Change it", the coach's answer pressed and said
 *      by him; one tap of Not available is her answer, and the coach's notice
 *      is taken back.
 *   3. A NOTICE NO LONGER HERE. The reminder she answered, opened from its old
 *      address, is said in one sentence.
 *   4. The floors (12px, 44px), no sideways scroll, no page errors, at both widths.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-browser-availability-remind.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(4402);
const API_PORT = port(9202);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const PHONE = { width: 390, height: 844 }, DESK = { width: 1366, height: 900 };
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";   // R Pillay, 1XI; D Pillay (parent@) is his parent
const BEKKER = "aaaaaaaa-0000-0000-0000-000000000002";   // T Bekker, 1XI; A Bekker (parent.bekker@) is his parent

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => {
  if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 300)}`); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "browser-availability-remind-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}`, PUBLIC_TRUST_PROXY_HOPS: "0",
         AVAILABILITY_REMINDERS: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
/** @type {string[]} */
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const built = buildWebForWalk();
ok("the walk's own build is made", built.ok, built.out);
const web = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x").pathname;
  let body, type;
  try { const f = join(WEB_TEST_ROOT, url === "/" ? "index.html" : url); body = await readFile(f); type = /** @type {Record<string, string>} */ (TYPES)[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(WEB_TEST_ROOT, "index.html")); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, () => r(null)));
const browser = await chromium.launch({ ...launchOptions() });
const pool = new pg.Pool({ connectionString: ownerUrl() });
/** @param {string} t @param {unknown[]} [p] */
const q = async (t, p) => (await pool.query(t, p)).rows;
/** @param {string} path @param {{ method?: string, token?: string, body?: unknown }} [o] */
const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

/**
 * A fresh context opened on `path` and signed in there as `email` through the dev sign-in: a sign-in does not
 * outlive a reload (lib/api.js keeps the token in memory), so a pushed notice's address is arrived on, and the
 * person signs in on it, as a phone's app does when the push opens it.
 */
async function signedInAt(/** @type {string} */ email, /** @type {string} */ path, { viewport = DESK, scheme = "light" } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme: /** @type {"light" | "dark"} */ (scheme), ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  /** @type {string[]} */ const errors = [];
  /** @type {string[]} */ const posts = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on("request", (r) => { const u = new URL(r.url()); if (u.origin === API && r.method() === "POST" && /\/availability$/.test(u.pathname)) posts.push(r.postData() ?? ""); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Get Started|Log In|Sign in/ }).first().click({ timeout: 4000 }).catch(() => {});
  await page.waitForSelector("#login-email", { timeout: 8000 });
  await page.locator("#login-email").fill(email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  await afterReads(page, 3000);
  return { ctx, page, errors, posts };
}
const tid = (/** @type {import("playwright-core").Page} */ page, /** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
/** Nothing read under 12px, nothing tapped under 44px, no sideways scroll, inside `region`. */
async function floors(/** @type {import("playwright-core").Page} */ page, /** @type {string} */ region) {
  return page.evaluate((region) => {
    /** @type {string[]} */ const small = [];
    /** @type {string[]} */ const tiny = [];
    const root = document.querySelector(region);
    if (!root) return { small: ["no such region " + region], tiny, wide: false };
    for (const n of [root, ...root.querySelectorAll("*")]) {
      if (n.closest("svg")) continue;
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && (c.textContent ?? "").trim());
      if (own && cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${(n.textContent ?? "").trim().slice(0, 30)}"`);
      if (/^(BUTTON|SELECT|TEXTAREA|INPUT)$/.test(n.tagName)) {
        const r = n.getBoundingClientRect();
        if (r.height && r.height < 43.5) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent ?? "").trim().slice(0, 30)}"`);
      }
    }
    return { small, tiny, wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  }, region);
}
const ASK = "Availability: please answer", TOLD = "Availability: answered for your child";
/** The live notice of a title to a person about a fixture: its id. */
const noticeOf = async (/** @type {string} */ email, /** @type {string} */ m, /** @type {string} */ title) =>
  (await q(`select n.id from notification n join app_user u on u.id = n.recipient_id
             where u.email = $1 and n.subject_id = $2 and n.title = $3 and n.retracted_at is null order by n.published_at desc limit 1`,
           [email, m, title]))[0]?.id ?? null;

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await call("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const [fx] = await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
                         values ($1, '1XI', 'Remind Browser XI', now() + interval '5 days', 'T20', 20, 'scheduled') returning id`, [HIL]);
  const FX = fx.id;
  await q(`select availability_reminders_at(starts_at - interval '71 hours') from match where id = $1`, [FX]);
  const ask = await noticeOf("parent@example.invalid", FX, ASK);
  ok("D Pillay has a reminder about R Pillay to open", !!ask);
  const coachTok = (await call("/api/auth/dev-login", { method: "POST", body: { email: "coach@example.invalid", deviceId: "device-remind-browser" } })).body?.token;
  ok("the coach answers for T Bekker", (await call(`/api/matches/${FX}/availability`, { method: "POST", token: coachTok,
    body: { playerId: BEKKER, status: "doubtful" } })).status === 200);
  const told = await noticeOf("parent.bekker@example.invalid", FX, TOLD);
  ok("A Bekker has the notice that the coach answered", !!told);

  group("At 390: the pushed reminder opens on its notice, and one tap answers");
  {
    const h = await signedInAt("parent@example.invalid", `/app?notice=${ask}`, { viewport: PHONE, scheme: "light" });
    const card = h.page.locator(`[data-notice-id="${ask}"]`);
    ok("the app lands on Notices with that notice", (await tid(h.page, "family-notices").count()) === 1 && (await card.count()) === 1);
    await h.page.waitForSelector(`[data-notice-id="${ask}"] [data-testid="notice-answer"]`, { timeout: 8000 }).catch(() => {});
    ok("...open, with the answer keys under it", (await card.locator('[data-testid="notice-answer"][data-mode="ask"]').count()) === 1);
    const words = await card.locator('[data-testid="notice-body"]').innerText().catch(() => "");
    ok("...its words name her son and the fixture", /^Can R Pillay play v Remind Browser XI, /.test(words), words);
    ok("...it is in view", await card.locator('[data-testid="notice-answer"]').isVisible());
    ok("...and the id has left the address", !new URL(h.page.url()).searchParams.has("notice"), h.page.url());
    const keys = card.locator(`[data-testid^="availability-set-${PILLAY}-"]`);
    ok("three keys: Available, Doubtful, Not available", (await keys.count()) === 3
       && /Available/.test(await keys.nth(0).innerText()) && /Not available/.test(await keys.nth(2).innerText()));
    const f = await floors(h.page, '[data-testid="family-notices"]');
    ok("390: nothing under 12px, nothing tapped under 44px, no sideways scroll", !f.small.length && !f.tiny.length && !f.wide, f);
    await card.locator(`[data-testid="availability-set-${PILLAY}-available"]`).click();
    await afterReads(h.page, 2000);
    ok("one tap is one answer sent", h.posts.length === 1 && JSON.parse(h.posts[0] || "{}").status === "available", h.posts);
    ok("...the key stays pressed", (await card.locator(`[data-testid="availability-set-${PILLAY}-available"]`).getAttribute("aria-pressed")) === "true");
    ok("...and the line under it says it was sent",
       /Sent to the coach/.test(await card.locator(`[data-testid="availability-by-${PILLAY}"]`).innerText().catch(() => "")));
    const [row] = await q(`select a.status, u.email from match_availability a join app_user u on u.id = a.declared_by where a.match_id = $1 and a.player_id = $2`, [FX, PILLAY]);
    ok("the server holds her answer, as her", row?.status === "available" && row?.email === "parent@example.invalid", row);
    ok("...and the reminder is taken back", (await q(`select retraction_kind from notification where id = $1`, [ask]))[0]?.retraction_kind === "superseded");
    ok("390: no page errors", h.errors.length === 0, h.errors);

    group("A notice no longer here is said in one sentence");
    await h.page.goto(`http://localhost:${WEB_PORT}/app?notice=${ask}`, { waitUntil: "networkidle" });
    // The page is new, so nobody is signed in: she is asked to first, and her own list answers.
    ok("signed out, the address asks her to sign in", (await tid(h.page, "login-to-read").innerText({ timeout: 8000 }).catch(() => "")) === "Sign in to read this.");
    await h.page.locator("#login-email").fill("parent@example.invalid");
    await h.page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
    await afterReads(h.page, 2500);
    ok("the answered reminder's old address says it is no longer here", (await tid(h.page, "notice-pushed-gone").count()) === 1
       && /no longer here/.test(await tid(h.page, "notice-pushed-gone").innerText()));
    await h.ctx.close();
  }

  group("At 1366 (dark): \"Change it\" on the coach's answer");
  {
    const h = await signedInAt("parent.bekker@example.invalid", `/app?notice=${told}`, { viewport: DESK, scheme: "dark" });
    const card = h.page.locator(`[data-notice-id="${told}"]`);
    await h.page.waitForSelector(`[data-notice-id="${told}"] [data-testid="notice-answer"]`, { timeout: 8000 }).catch(() => {});
    ok("the notice opens with Change it and the keys", (await card.locator('[data-testid="notice-answer"][data-mode="change"]').count()) === 1
       && /^Change it: tap another answer\.$/.test(await card.locator('[data-testid="notice-change-it"]').innerText().catch(() => "")));
    const words = await card.locator('[data-testid="notice-body"]').innerText().catch(() => "");
    ok("...saying who answered and what", /^The coach, C Hendricks, said T Bekker is doubtful for the fixture v Remind Browser XI, /.test(words), words);
    ok("...the coach's answer pressed, said by him",
       (await card.locator(`[data-testid="availability-set-${BEKKER}-doubtful"]`).getAttribute("aria-pressed")) === "true"
       && /Said by C Hendricks/.test(await card.locator(`[data-testid="availability-by-${BEKKER}"]`).innerText().catch(() => "")));
    const f = await floors(h.page, '[data-testid="family-notices"]');
    ok("1366: nothing under 12px, nothing tapped under 44px, no sideways scroll", !f.small.length && !f.tiny.length && !f.wide, f);
    await card.locator(`[data-testid="availability-set-${BEKKER}-unavailable"]`).click();
    await afterReads(h.page, 2000);
    ok("one tap changes it", h.posts.length === 1 && JSON.parse(h.posts[0] || "{}").status === "unavailable", h.posts);
    const [row] = await q(`select a.status, u.email from match_availability a join app_user u on u.id = a.declared_by where a.match_id = $1 and a.player_id = $2`, [FX, BEKKER]);
    ok("the server holds her answer, as her", row?.status === "unavailable" && row?.email === "parent.bekker@example.invalid", row);
    ok("...the coach's notice is taken back, and none is written for her own answer",
       (await q(`select retraction_kind from notification where id = $1`, [told]))[0]?.retraction_kind === "superseded"
       && (await noticeOf("parent.bekker@example.invalid", FX, TOLD)) === null);
    ok("1366: no page errors", h.errors.length === 0, h.errors);
    await h.ctx.close();
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", /** @type {any} */ (e)?.stack ?? e);
} finally {
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill();
  await pool.end();
}

if (apiErr.length && fail) console.log(apiErr.join("").slice(-2000));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
