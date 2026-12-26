#!/usr/bin/env node
/**
 * A listed parent is let in by the principal, and another by the director of
 * sport (db/215; Kameel, 24 Dec 2026: "Yes, principal or director of sport can
 * do it too"). Every person on a phone at 390, from signing in, both themes.
 *
 *   1. One office person enrols two parents. Each signs in with Google and waits.
 *   2. She may not let either in: the row says who does, and what there is to judge by.
 *   3. The principal (light) and the director (dark) each open People, read whose
 *      parent, who listed her, "This would be her first sign-in", and confirm one.
 *      No code is offered.
 *   4. Each parent signs in again, is in, and reads the notice of her own account.
 *   5. The office removes one sign-in on People; that parent is signed out and
 *      her Google account opens nothing.
 *
 * Every name is invented.  node tools/smoke-browser-let-in.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { generateKeyPairSync, createSign } from "node:crypto";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { openSettingsPart } from "./walk-nav.mjs";

const WEB_PORT = port(4471);
const API_PORT = port(9071);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const PHONE = { width: 390, height: 844 };
const HIL = "11111111-1111-1111-1111-111111111111";
const PROJECT = "scrbrd-os-test";
const RUN = Date.now().toString(36);

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

// ── The walk's own "Google" ──
const dir = await mkdtemp(join(tmpdir(), "scrbrd-let-in-"));
const keyFile = join(dir, "keys.json");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
await writeFile(keyFile, JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "walk-1", alg: "RS256", use: "sig" }] }));
const b64 = (s) => Buffer.from(s).toString("base64url");
/** A Firebase ID token for `uid`/`email`, fresh unless told otherwise. */
const idToken = (uid, email, over = {}) => {
  const t = Math.floor(Date.now() / 1000);
  const payload = { iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, email, email_verified: true, name: "Walk Person",
    iat: t - 5, exp: t + 3600, auth_time: t - 5, firebase: { sign_in_provider: "google.com" }, ...over };
  const input = `${b64(JSON.stringify({ alg: "RS256", kid: "walk-1", typ: "JWT" }))}.${b64(JSON.stringify(payload))}`;
  const s = createSign("RSA-SHA256"); s.update(input);
  return `${input}.${s.sign(privateKey).toString("base64url")}`;
};

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}`, FIREBASE_TEST_KEYS: keyFile,
         PUBLIC_TRUST_PROXY_HOPS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const built = buildWebForWalk();
ok("the walk's own build (test hook, dummy web config for scrbrd-os-test) is made", built.ok, built.out);
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join(WEB_TEST_ROOT, url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(WEB_TEST_ROOT, "index.html")); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const browser = await chromium.launch({ ...launchOptions() });

// ── API, as a person ──
const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

// ── The browser ──
const pages = [];
/** A fresh context (so a fresh session) with the walk's Google wired in: set `h.next` before pressing the button. */
async function open({ viewport = PHONE, scheme = "light" } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const h = { ctx, next: null, requests: [], errors: [], posts: [] };
  await ctx.exposeFunction("__walkGoogle", () => {
    if (!h.next) return null;
    return { idToken: h.next, email: JSON.parse(Buffer.from(h.next.split(".")[1], "base64url").toString()).email };
  });
  const page = await ctx.newPage();
  watchReads(page);
  h.page = page;
  page.on("pageerror", (e) => h.errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) h.errors.push(m.text()); });
  if (process.env.SIGNUP_DEBUG) page.on("response", async (r) => { if (/\/api\/(auth|session)/.test(r.url())) console.log("   [debug]", r.status(), r.url().replace(API, ""), (await r.text().catch(() => "")).slice(0, 160)); });
  page.on("request", (r) => {
    const u = new URL(r.url());
    h.requests.push(`${r.method()} ${u.pathname}`);
    if (r.method() === "POST" && u.pathname === "/api/requests") { try { h.posts.push(JSON.parse(r.postData() ?? "{}")); } catch { /* not json */ } }
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)}; window.__SCRBRD_TEST_GOOGLE__ = () => window.__walkGoogle();`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  pages.push(h);
  return h;
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (page) => page.$eval("body", (el) => el.innerText);
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
/** Landing → the sign-in screen, and wait for the live check (the Google button appears with it). */
async function toLogin(h) {
  await click(h.page, /Get Started|Log In/, 5000);
  await h.page.waitForSelector("#login-email", { timeout: 6000 }).catch(() => {});
  await h.page.waitForSelector('[data-testid="google-button"]', { timeout: 6000 }).catch(() => {});
}
/** Press Continue with Google as `token`; wait for the screen to settle. */
async function google(h, token, wait = 1800) {
  h.next = token;
  await tid(h.page, "google-button").click({ timeout: 5000 });
  await h.page.waitForTimeout(wait);
}
async function devSignIn(h, email) {
  await toLogin(h);
  await h.page.locator("#login-email").fill(email);
  await click(h.page, /^Sign In$/, 5000);
  await afterReads(h.page, 2200);
  return (await tid(h.page, "os-main").count()) === 1;
}
/** What was Settings' tab `tab`, where it lives now (Slice 6): People and Import are School, People; Me is the person's own. */
async function settingsTab(page, tab) {
  if (!(await openSettingsPart(page, tab))) return false;
  await afterReads(page, 1200);
  return true;
}
const inShell = async (page) => (await tid(page, "os-main").count()) === 1 || (await tid(page, "persona-bar").count()) === 1;

/** §3.2 and §3.5 over a region: nothing read under 12px, nothing tapped under 44px. */
async function floors(page, region) {
  return page.evaluate((region) => {
    const small = [], tiny = [];
    const root = document.querySelector(region);
    if (!root) return { small: ["no such region"], tiny: [] };
    for (const n of [root, ...root.querySelectorAll("*")]) {
      if (n.closest(".sr-only") || n.closest("svg")) continue;
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
      if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
        const r = n.getBoundingClientRect();
        if (r.height && r.height < 43.5) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
      }
    }
    return { small, tiny };
  }, region);
}
const sentence = (s) => s.replace(/\s+/g, " ").trim();

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await call("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const pool = new pg.Pool({ connectionString: ownerUrl() });
  // Two boys at the school nobody is linked to: the notice then has only the school to go to.
  const { rows: boys } = await pool.query(`select p.id, p.full_name, p.team_code from player p where p.school_id = $1 and p.born > current_date - interval '17 years'
     and not exists (select 1 from assignment_subject l where l.player_id = p.id) order by p.full_name limit 2`, [HIL]);
  await pool.end();
  ok("(setup) two boys with no parent on record", boys.length === 2, JSON.stringify(boys));
  const P = ["one", "two"].map((k, i) => ({ email: `walk.letin.${k}.${RUN}@example.invalid`, uid: `walk-letin-${k}-${RUN}`, name: `Walk Parent ${i ? "Two" : "One"}`, boy: boys[i] }));

  group("1. One office person lists two parents, and each waits");
  const office = await call("/api/auth/dev-login", { method: "POST", body: { email: "registrar@example.invalid", deviceId: "device-let-in" } }).then((r) => r.body?.token);
  for (const p of P) {
    const r = await call("/api/users", { method: "POST", token: office, body: { email: p.email, name: p.name, role: "guardian", schoolId: HIL, playerId: p.boy.id } });
    ok(`${p.name} is listed`, r.status < 300, JSON.stringify(r));
    p.h = await open({ scheme: p === P[0] ? "light" : "dark" });
    await toLogin(p.h);
    await google(p.h, idToken(p.uid, p.email), 2200);
    ok("...and waits, told who looks", /principal or the director of sport/.test(await tid(p.h.page, "google-claim-required").innerText().catch(() => "")));
  }
  const rowOf = (page, p) => page.locator('[data-testid="claim"]', { hasText: p.name }).first();
  const facts = async (row, p) => { const t = sentence(await row.locator('[data-testid="claim-facts"]').innerText().catch(() => ""));
    ok("...whose parent, who listed her, and that it is her first", t.includes(`Linked to ${p.boy.full_name} (${p.boy.team_code})`) && /Listed by .+ on \d+ \w+ \d{4}/.test(t) && t.includes("This would be her first sign-in"), t); };

  group("2. Whoever listed them lets neither in");
  const o = await open();
  ok("the office signs in", await devSignIn(o, "registrar@example.invalid"));
  ok("...and opens People", await settingsTab(o.page, "users"));
  await rowOf(o.page, P[0]).waitFor({ timeout: 10000 }).catch(() => {});
  for (const p of P) {
    const row = rowOf(o.page, p);
    ok(`${p.name}: she is told somebody else does, and has nothing to press`, /You listed this parent/.test(await row.innerText().catch(() => "")) && (await row.locator("button").count()) === 0);
    await facts(row, p);
  }

  group("3. The principal lets one in, the director of sport the other");
  for (const [who, email, scheme, p] of [["the principal", "principal@example.invalid", "light", P[0]], ["the director of sport", "sarah@example.invalid", "dark", P[1]]]) {
    const s = await open({ scheme });
    ok(`${who} signs in`, await devSignIn(s, email));
    ok("...People opens", await settingsTab(s.page, "users"));
    const row = rowOf(s.page, p);
    await row.waitFor({ timeout: 10000 }).catch(() => {});
    await facts(row, p);
    ok("...no code is offered", (await row.locator('[data-testid="claim-code"]').count()) === 0);
    const fl = await floors(s.page, '[data-testid="claims"]');
    ok("...nothing under 12px or 44px, no sideways scroll", !fl.small.length && !fl.tiny.length && await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), [...fl.small, ...fl.tiny].join(" | "));
    await row.locator('[data-testid="claim-confirm"]').click({ timeout: 5000 }).catch(() => {});
    await tid(s.page, "claims-done").waitFor({ timeout: 8000 }).catch(() => {});
    ok(`${who} lets ${p.name} in`, /Confirmed/.test(await tid(s.page, "claims-done").innerText().catch(() => "")), await tid(s.page, "claims").innerText().catch(() => ""));
  }

  group("4. Each parent gets in, and hears");
  for (const p of P) {
    await google(p.h, idToken(p.uid, p.email), 3000);
    ok(`${p.name} is in`, await inShell(p.h.page), (await text(p.h.page)).slice(0, 160));
    const token = await call("/api/auth/firebase", { method: "POST", body: { idToken: idToken(p.uid, p.email), deviceId: "device-let-in-read" } }).then((r) => r.body?.token);
    const mine = (await call("/api/read/notifications", { token })).body?.rows ?? [];
    ok("...and is told of her own account, with part of the address", mine.some((n) => n.title === "A Google sign-in was added to your account" && n.body.includes("w...@example.invalid") && !n.body.includes(p.email)), JSON.stringify(mine.map((n) => n.title)));
  }

  group("5. The office removes a sign-in, on People");
  {
    const p = P[0], S = o.page;
    await settingsTab(S, "me"); await settingsTab(S, "users");
    // On a phone the accounts open folded.
    await tid(S, "people-everyone").waitFor({ timeout: 10000 }).catch(() => {});
    if (await tid(S, "people-everyone").count()) await tid(S, "people-everyone").click({ timeout: 5000 });
    const b = S.locator(`button[aria-label="How ${p.name} signs in"]`).first();
    await b.waitFor({ timeout: 10000 }).catch(() => {});
    await b.click({ timeout: 5000 }).catch(() => {});
    await tid(S, "account-sign-in-live").waitFor({ timeout: 8000 }).catch(() => {});
    const t = await tid(S, "account-sign-ins").innerText().catch(() => "");
    ok("it shows part of the address and since when", t.includes("w...@example.invalid") && !t.includes(p.email) && /Since \d+/.test(t), t);
    await tid(S, "account-sign-in-remove").click({ timeout: 5000 }).catch(() => {});
    ok("...says before the tap that it signs her out everywhere", /out everywhere/.test(await tid(S, "account-sign-in-confirm").innerText().catch(() => "")));
    const fl = await floors(S, '[data-testid="account-sign-ins"]');
    ok("...nothing under 12px or 44px", !fl.small.length && !fl.tiny.length, [...fl.small, ...fl.tiny].join(" | "));
    await tid(S, "account-sign-in-yes").click({ timeout: 5000 }).catch(() => {});
    await tid(S, "account-sign-in-done").waitFor({ timeout: 8000 }).catch(() => {});
    ok("...and it is done", /^Removed\./.test(await tid(S, "account-sign-in-done").innerText().catch(() => "")));
    const gone = await call("/api/auth/firebase", { method: "POST", body: { idToken: idToken(p.uid, p.email), deviceId: "device-let-in-gone" } });
    ok("...her Google account opens nothing", gone.status === 401 && gone.body?.error === "identity_revoked", JSON.stringify(gone));
  }
  ok("no page errors", pages.every((h) => h.errors.length === 0), pages.flatMap((h) => h.errors).join(" | "));
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e);
} finally {
  await browser.close();
  web.close();
  apiProc.kill();
  await rm(dir, { recursive: true, force: true });
}

if (fail && apiErr.length) console.log("\nserver stderr:\n" + apiErr.join("").slice(-1500));
console.log(`\n${"─".repeat(52)}\nLET-IN BROWSER WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
