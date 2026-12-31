#!/usr/bin/env node
/**
 * Signing in with Google, from a browser (SCRBRD-140 phase 1, the screens;
 * docs/design/SCRBRD-140_signup_and_school_linking.md §9 proof 3).
 *
 * The server is started with FIREBASE_TEST_KEYS, as tools/smoke-signup.mjs
 * starts it: the walk is its own "Google", a key it generated, for the project
 * scrbrd-os-test. The client is built for the walk (tools/web-test-build.mjs:
 * test hooks on, dummy web config for that project) and the walk answers the
 * Google popup with an ID token it signed. The SDK is still fetched when the
 * button is pressed, so the walk can see WHEN. What it proves, in a browser:
 *
 *   1. THE SIGN-IN SCREEN. The Google button is there and the signed privacy
 *      paragraph is on the screen; the Firebase SDK is NOT fetched before the
 *      button is pressed and IS after; an unverified address is refused in
 *      words; 12px and 44px on the block.
 *   2. A NEW ACCOUNT lands on the no-school screen and nothing else: its name
 *      and address, its requests, the schools, the help link. It sends a
 *      parent's request with the child as FREE TEXT: nothing is looked up
 *      (the only reads are the schools, its own requests and the help link),
 *      the request carries no player, the answer is the same sentence for a
 *      child who is on the school's list and one who is not, nothing says
 *      "found", and nothing is linked: the account still holds nothing. A pupil
 *      under 18 is sent to the office and sends nothing. 12px and 44px.
 *   3. THE OFFICE ANSWERS and the person's next Google sign-in is the school's
 *      shell; Me lists the Google account and the signed paragraph; a second
 *      Google account is added (a stale sign-in and another account's are
 *      refused in the server's words), removed after a confirm, and signs in
 *      to nothing afterwards, said in words.
 *   4. THE CLAIM. An address the office enrolled answers "waiting for your
 *      school office", no shell; the office's Claims list on People shows the
 *      enrolled address beside Google's, confirms with one tap, and the next
 *      Google sign-in is that account. A second claim is answered with a code
 *      instead, shown once.
 *   5. No page errors; both themes on the new screens.
 *   6. THE STAFF REGISTER (phase 2, db/92–93). The office, in a browser: the template, a Check with
 *      problems in words (a coach with no side, a parent in the list, a warning to tick), Import only
 *      once ticked, Withdraw after a confirm, one person by the form, "Clear N expired rows". A listed
 *      person signs in with Google, chooses the school and is told so, with no second sign-in; People
 *      says where the appointments came from. An unlisted person, and one whose uploader has left,
 *      read the same ordinary form and nothing of any list; the second is told plainly the request is
 *      already with the office. A paused account is told it can't ask yet, never why, and the DSO lifts
 *      the pause from the notice; the same account is then claimed in. 12px and 44px throughout.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-browser-signup.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, readdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { generateKeyPairSync, createSign } from "node:crypto";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { SIGNIN_NOTICE, SIGNIN_NOTICE_SHORT } from "../apps/web/src/lib/signinNotice.js";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator, openSettingsPart, openSettingsRow } from "./walk-nav.mjs";

const WEB_PORT = port(4385);
const API_PORT = port(8985);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const PHONE = { width: 390, height: 844 }, DESK = { width: 1366, height: 900 };
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const PROJECT = "scrbrd-os-test";
const RUN = Date.now().toString(36);
const GUARDIAN_URL = "https://example.invalid/the-guardian";
const FOUND = /\bnot found\b|\bfound\b|couldn.t find|could not find|no such (child|pupil|player|learner)|not on (the|our|a) (list|roll|register)|doesn.t exist|does not exist/i;

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

// ── The walk's own "Google" ──
const dir = await mkdtemp(join(tmpdir(), "scrbrd-signup-browser-"));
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
         SESSION_SECRET: "browser-signup-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}`, FIREBASE_TEST_KEYS: keyFile,
         GUARDIAN_APP_URL: GUARDIAN_URL, PUBLIC_TRUST_PROXY_HOPS: "0" },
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
const exchange = (tok) => call("/api/auth/firebase", { method: "POST", body: { idToken: tok, deviceId: "device-signup-browser" } });

// ── The browser ──
const pages = [];
/** A fresh context (so a fresh session) with the walk's Google wired in: set `h.next` before pressing the button. */
async function open({ viewport = DESK, scheme = "light", live = false } = {}) {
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
  // As a school sees it: the pilot accounts off, which the page reads from the server's own health line.
  if (live) await page.route("**/api/health", async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), auth: "token_only" } }); });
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
async function go(page, key) {
  const l = (await destLocator(page, key));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1200);
  return true;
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
/** Which built scripts a page loaded include the Firebase Auth SDK (identitytoolkit). */
async function sdkScripts(h) {
  const files = new Set();
  for (const r of h.requests) { const m = /^GET (\/assets\/[^?]+\.js)$/.exec(r); if (m) files.add(m[1]); }
  const hits = [];
  for (const f of files) { const body = await readFile(join(WEB_TEST_ROOT, f), "utf8").catch(() => ""); if (body.includes("identitytoolkit.googleapis.com")) hits.push(f); }
  return hits;
}
const sentence = (s) => s.replace(/\s+/g, " ").trim();

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await call("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const files = await readdir(join(WEB_TEST_ROOT, "assets")).catch(() => []);
  ok("the client is built", files.length > 0);
  const office = await call("/api/auth/dev-login", { method: "POST", body: { email: "registrar@example.invalid", deviceId: "device-signup-browser" } }).then((r) => r.body?.token);
  ok("the office signs in by API", !!office);

  // ── 1 · The sign-in screen ──────────────────────────────────────
  group("1. The sign-in screen: the button, the signed paragraph, the SDK only when pressed");
  // The school's code waits behind one line where the pilot accounts are off (Kameel, 30 Dec 2026: "tuck it away").
  for (const viewport of [{ width: 360, height: 740 }, DESK]) {
    const h = await open({ viewport, scheme: "dark", live: true }), at = `(${viewport.width} wide)`;
    await click(h.page, /Get Started|Log In/, 5000);
    await h.page.waitForSelector('[data-testid="google-button"]', { timeout: 6000 }).catch(() => {});
    const line = tid(h.page, "login-use-code"), boxes = () => h.page.locator("#login-email, #login-password").count();
    ok(`Google is the one way in on show, and the code waits behind one line ${at}`, (await tid(h.page, "google-button").count()) === 1 && (await boxes()) === 0
      && (await h.page.locator("button", { hasText: /^Sign In$/ }).count()) === 0 && sentence(await line.innerText().catch(() => "")) === "No Google account? Use a code from your school", await text(h.page));
    const f = await floors(h.page, "body");
    ok(`...nothing under 12px, nothing tapped under 44px ${at}`, !f.small.length && !f.tiny.length, JSON.stringify(f));
    if (process.env.SHOTS) await h.page.screenshot({ path: join(process.env.SHOTS, `login-tucked-${viewport.width}.png`) });
    await line.click({ timeout: 5000 }).catch(() => {});
    ok(`...one tap opens both boxes, with the email ready to type ${at}`, (await boxes()) === 2 && (await line.count()) === 0
      && (await h.page.waitForFunction(() => document.activeElement?.id === "login-email", null, { timeout: 2000 }).then(() => true, () => false)));
    await h.page.locator("#login-email").fill("nobody@example.invalid"); await h.page.locator("#login-password").fill("WRONG-CODE");
    await click(h.page, /^Sign In$/, 5000); await h.page.waitForTimeout(1200);
    ok(`...and a wrong code leaves them open, with what was typed ${at}`, (await boxes()) === 2 && (await h.page.locator("#login-email").inputValue()) === "nobody@example.invalid" && !(await inShell(h.page)));
    if (process.env.SHOTS) await h.page.screenshot({ path: join(process.env.SHOTS, `login-code-${viewport.width}.png`) });
    ok(`...with no page errors ${at}`, h.errors.length === 0, h.errors.join(" | "));
    await h.ctx.close();
  }
  const NEW_UID = `walkb-new-${RUN}`, NEW_EMAIL = `walk.newcomer.${RUN}@example.invalid`;
  {
    const h = await open({ viewport: PHONE });
    await toLogin(h);
    ok("Continue with Google is on the sign-in screen", (await tid(h.page, "google-button").count()) === 1 && /Continue with Google/.test(await tid(h.page, "google-button").innerText()));
    // Glossary review item 7: a title true on a first visit, and the line for someone new leading, above the fields.
    const head = await h.page.evaluate(() => {
      const y = (/** @type {string} */ s) => document.querySelector(s)?.getBoundingClientRect().top ?? NaN;
      return { h1: [...document.querySelectorAll("h1")].map((e) => (e.textContent ?? "").trim()), body: document.body.innerText,
        order: y('[data-testid="login-title"]') < y('[data-testid="login-new-here"]') && y('[data-testid="login-new-here"]') < y('[data-testid="google-button"]')
          && y('[data-testid="login-new-here"]') < y("#login-email") };
    });
    ok("the sign-in title is \"Sign in to SCRBRD\", its one heading, and nobody is welcomed back",
       head.h1.length === 1 && head.h1[0] === "Sign in to SCRBRD" && !/Welcome back/i.test(head.body), JSON.stringify(head.h1));
    ok("...the New here line leads, under the title and above Google and the code form",
       head.order && /^New here\? Tap Continue with Google\./.test((await tid(h.page, "login-new-here").innerText().catch(() => "")).trim()));
    // The line Kameel approved on 26 Dec 2026, directly under the button, and the paragraph he signed one tap behind it.
    const notice = tid(h.page, "google-notice"), how = tid(h.page, "google-notice-how");
    const first = sentence(await notice.innerText());
    ok("the approved line is on the screen, word for word, and nothing of the paragraph is", first === sentence(`${SIGNIN_NOTICE_SHORT} How it works`), first.slice(0, 200));
    ok("...directly under the Google button", await h.page.evaluate(() => {
      const b = document.querySelector('[data-testid="google-button"]')?.getBoundingClientRect(), n = document.querySelector('[data-testid="google-notice"]')?.getBoundingClientRect();
      return !!b && !!n && n.top >= b.bottom && n.top - b.bottom < 24;
    }));
    await h.ctx.setOffline(true);
    await how.focus(); await h.page.keyboard.press("Enter");
    const shown = sentence(await tid(h.page, "google-notice-full").innerText().catch(() => ""));
    ok("How it works opens the paragraph Kameel signed, word for word, with no signal", shown.includes(sentence(SIGNIN_NOTICE)) && await how.getAttribute("aria-expanded") === "true", shown.slice(0, 120));
    const opened = await floors(h.page, '[data-testid="google-signin"]');
    ok("...open, nothing under 12px, nothing under 44px", opened.small.length === 0 && opened.tiny.length === 0, [...opened.small, ...opened.tiny].join(" | "));
    await tid(h.page, "google-notice-close").click();
    ok("...and Close shuts it, with focus on How it works again", await tid(h.page, "google-notice-full").count() === 0 && await h.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "google-notice-how");
    await h.ctx.setOffline(false);
    ok("the code form is still there, for anyone without Google", (await h.page.locator("#login-email").count()) === 1 && (await h.page.locator("#login-password").count()) === 1);
    ok("the Firebase Auth SDK has NOT been fetched before the button is pressed", (await sdkScripts(h)).length === 0, await sdkScripts(h));
    const fl = await floors(h.page, '[data-testid="google-signin"]');
    ok("the Google block: nothing under 12px, nothing under 44px", fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].join(" | "));

    await google(h, idToken(NEW_UID, NEW_EMAIL, { email_verified: false }));
    ok("...and it IS fetched once the button is pressed", (await sdkScripts(h)).length >= 1);
    ok("an address Google has not verified is refused in words", /not verified/.test(await tid(h.page, "google-error").innerText().catch(() => "")), await text(h.page));
    ok("...with no shell and no token kept", (await tid(h.page, "os-main").count()) === 0);
    await google(h, null);
    ok("a window closed on Google (no token given) is said in words", /Google/.test(await tid(h.page, "google-error").innerText().catch(() => "")));
    await h.ctx.close();
  }

  // ── 2 · A new account ───────────────────────────────────────────
  group("1b. The home page's Sign up your school: the sign-up page, the same button, and on to the ask that adds a school");
  {
    const h = await open({ viewport: PHONE });
    await h.page.goto(`http://localhost:${WEB_PORT}/home.html`, { waitUntil: "networkidle" });
    await tid(h.page, "home-schools-signup").click({ timeout: 8000 });
    await h.page.waitForSelector('[data-testid="google-button"]', { timeout: 10000 }).catch(() => {});
    ok("it opens the sign-up page, with the one Google button", (await tid(h.page, "login-title").innerText().catch(() => "")) === "Sign up to SCRBRD" && (await tid(h.page, "google-button").count()) === 1
       && /no password to remember/.test(await tid(h.page, "login-new-here").innerText().catch(() => "")), h.page.url());
    await google(h, idToken(`walkb-school-${RUN}`, `walk.school.${RUN}@example.invalid`, "Walk Teacher"));
    await h.page.waitForSelector('[data-testid="school-ask"]', { timeout: 10000 }).catch(() => {});
    ok("signed up, the ask that adds a school is open", (await tid(h.page, "school-ask").count()) === 1);
    await tid(h.page, "school-ask-name").fill(`Walk Primary ${RUN}`); await tid(h.page, "school-ask-town").fill("Walkville");
    await tid(h.page, "school-ask-job").selectOption("teacher"); await tid(h.page, "school-ask-send").click();
    ok("...sent, it says where the ask stands", (await tid(h.page, "school-request-open").waitFor({ timeout: 8000 }).then(() => true, () => false))
       && /Waiting: a person at SCRBRD will read it/.test(await tid(h.page, "school-request-open").innerText()));
    await h.ctx.close();
  }

  group("1c. After Sign up: Who are you? asked once, each answer opening a part of the screen, and granting nothing");
  {
    const h = await open({ viewport: PHONE }), P = h.page;
    await P.goto(`http://localhost:${WEB_PORT}/home.html`, { waitUntil: "networkidle" });
    await tid(P, "home-cta-signup").click({ timeout: 8000 });
    await P.waitForSelector('[data-testid="google-button"]', { timeout: 10000 }).catch(() => {});
    await google(h, idToken(`walkb-who-${RUN}`, `walk.who.${RUN}@example.invalid`, "Walk Follower"));
    ok("a person with nothing yet is asked who they are", await tid(P, "who-are-you").waitFor({ timeout: 10000 }).then(() => true, () => false));
    const said = await tid(P, "who-are-you").innerText();
    ok("...six answers and a way to skip, and no answer for a pupil", (await P.locator('[data-testid="who-are-you"] button').count()) === 7 && !/I am a pupil/i.test(said));
    ok("...a pupil is told his school shows him the code, with a match to watch beside it", /Play for a school\? Your school will show you a code to scan\./.test(said) && (await tid(P, "who-watch").getAttribute("href")) === "/");
    ok("...an umpire is told he asks a school, and his matches come to him", /Ask a school to put you on its umpires' list\. You then see its matches, and umpire the ones it puts you on\./.test(said));
    ok("...and it fits: no sideways scroll, nothing under 44px to tap", await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth
       && [...document.querySelectorAll('[data-testid="who-are-you"] button, [data-testid="who-are-you"] a')].every((e) => e.getBoundingClientRect().height >= 43.5)));
    const focused = () => P.evaluate(() => document.activeElement?.id ?? "");
    const again = async () => { await tid(P, "who-change").click({ timeout: 4000 }); await tid(P, "who-are-you").waitFor({ timeout: 4000 }); };
    await tid(P, "who-parent").click({ timeout: 4000 });
    ok("My child plays: the join form, focused", await P.waitForFunction(() => document.activeElement?.id === "join-school-title", null, { timeout: 5000 }).then(() => true, () => false), await focused());
    await P.locator('[data-testid^="join-school-"][aria-pressed]').first().click({ timeout: 4000 }).catch(() => {});
    ok("...with parent or guardian already chosen", (await tid(P, "join-kind-parent").getAttribute("aria-pressed")) === "true");
    await again(); await tid(P, "who-coach").click({ timeout: 4000 });
    ok("I coach or work at a school: the join form, and nothing chosen for them", (await tid(P, "who-now").innerText()).includes("I work at the school") && (await P.locator('[data-testid^="join-kind-"][aria-pressed="true"]').count()) === 0);
    await again(); await tid(P, "who-score").click({ timeout: 4000 }); await P.waitForTimeout(200);
    ok("I score: told to start a match on this phone, just above", (await focused()) === "who-title" && /Start a match above/.test(await tid(P, "who-now").innerText()));
    await again(); await tid(P, "who-follow").click({ timeout: 4000 });
    await P.locator('[data-testid^="join-school-"][aria-pressed]').first().click({ timeout: 4000 }).catch(() => {});
    ok("I just want to follow: a school's Follow, with nothing asked of the school", (await tid(P, "join-kind-follower").getAttribute("aria-pressed")) === "true" && (await tid(P, "join-follow").count()) === 1);
    await again(); await tid(P, "who-school").click({ timeout: 4000 });
    ok("I run a school's cricket: the ask, focused, and no message promised", await P.waitForFunction(() => document.activeElement?.id === "school-ask-title", null, { timeout: 5000 }).then(() => true, () => false)
       && /We tell you here when it is answered\./.test(await tid(P, "who-now").innerText()));
    await again(); await tid(P, "who-skip").click({ timeout: 4000 }); await P.waitForTimeout(200);
    ok("Skip this: the question goes, the screen is whole", (await tid(P, "who-are-you").count()) === 0 && (await tid(P, "join-school").count()) === 1 && (await focused()) === "no-school-title");
    const pool = new pg.Pool({ connectionString: ownerUrl() });
    const held = await pool.query(`select count(*)::int as n, (select count(*)::int from app_user where email = $1) as people
      from role_assignment ra join app_user u on u.id = ra.person_id where u.email = $1`, [`walk.who.${RUN}@example.invalid`]).finally(() => pool.end());
    ok("none of it was sent, and the account holds no role", h.posts.length === 0 && held.rows[0].n === 0 && held.rows[0].people === 1, JSON.stringify([h.posts, held.rows[0]]));
    ok("no console errors", h.errors.length === 0, h.errors.join(" | "));
    await h.ctx.close();
  }

  group("2. A new Google account: the no-school screen, a parent's request as free text, nothing looked up");
  let parentReqs;
  {
    const h = await open({ viewport: PHONE });
    await toLogin(h);
    await google(h, idToken(NEW_UID, NEW_EMAIL), 2500);
    const P = h.page;
    ok("it lands on the no-school screen", (await tid(P, "pending-requests").count()) === 1 && (await tid(P, "no-school-title").count()) === 1, (await text(P)).slice(0, 200));
    ok("...with no shell", (await tid(P, "os-main").count()) === 0 && (await tid(P, "persona-bar").count()) === 0);
    ok("...naming her, from Google's name, and her address", /Hello Walk Person/.test(await tid(P, "no-school-title").innerText()) && (await tid(P, "no-school-email").innerText()) === NEW_EMAIL);
    ok("...and the help link, for a child who needs one without a school", (await tid(P, "no-school-guardian").getAttribute("href").catch(() => null)) === GUARDIAN_URL);
    await P.waitForSelector('[data-testid="join-school"]', { timeout: 5000 }).catch(() => {});
    ok("the schools are offered by name", (await tid(P, `join-school-${HIL}`).count()) === 1 && (await tid(P, `join-school-${WES}`).count()) === 1);
    ok("nothing about who she is asking for is asked until a school is chosen", (await tid(P, "join-kind-parent").count()) === 0);

    // As the account itself, with its own token: it holds nothing.
    const mine = await exchange(idToken(NEW_UID, NEW_EMAIL));
    const before = await call("/api/session", { token: mine.body?.token });
    ok("the account holds nothing", before.body?.assignments?.length === 0, before.body);

    await tid(P, `join-school-${HIL}`).click();
    ok("choosing a school offers the kinds", (await tid(P, "join-kind-parent").count()) === 1);
    // Pupil under 18: offered his claim (db/168), which smoke-browser-under18 sends; nothing is sent here.
    await tid(P, "join-kind-pupil").click();
    await tid(P, "join-pupil-minor").click();
    ok("a pupil under 18 is offered his claim (db/168), not a request: no Send button, and the office's code for under 13", (await tid(P, "join-pupil-under18").count()) === 1 && (await tid(P, "join-send").count()) === 0 && /sign-in code/.test(await tid(P, "join-pupil-under18").innerText()));

    // The parent, with a child who IS on the school's list: the seed's invented one.
    await tid(P, "join-kind-parent").click();
    ok("the parent's form: free text, no suggestions", (await tid(P, "join-child").getAttribute("autocomplete")) === "off" && (await P.locator("datalist").count()) === 0);
    h.requests.length = 0;
    await tid(P, "join-child").fill("James Whitfield");
    await tid(P, "join-relationship").selectOption("Mother");
    ok("typing a child's name asks the server nothing (no lookup)", h.requests.filter((r) => /\/api\//.test(r)).length === 0, h.requests);
    await tid(P, "join-send").click();
    await P.waitForSelector('[data-testid="join-sent"]', { timeout: 6000 }).catch(() => {});
    const sentOn = sentence(await tid(P, "join-sent").innerText());
    // db/174: where a school's family list links at once, a match says "You're linked";
    // every other answer is this one sentence, which promises only what is true.
    ok("the request is sent, and the answer says nothing about a child is shown until the school has checked",
       /Nothing about any child is shown to you until the school has checked who you are/.test(sentOn), sentOn);
    ok("...the request carries the child as the note, and no player and no date (none was typed)", h.posts.length === 1 && h.posts[0].role === "guardian" && h.posts[0].schoolId === HIL
       && h.posts[0].note === "Child: James Whitfield · Relationship: Mother" && !("playerId" in h.posts[0]) && !("born" in h.posts[0]), h.posts);
    // The same form for a child who is on no list at all, at the other school.
    await tid(P, "join-another").click();
    await tid(P, `join-school-${WES}`).click();
    await tid(P, "join-kind-parent").click();
    await tid(P, "join-child").fill("Zzyzx Qwerty Nonesuch");
    await tid(P, "join-relationship").selectOption("Father");
    await tid(P, "join-send").click();
    await P.waitForSelector('[data-testid="join-sent"]', { timeout: 6000 }).catch(() => {});
    const sentOff = sentence(await tid(P, "join-sent").innerText());
    const names = Object.fromEntries((await call("/api/schools")).body.rows.map((x) => [x.id, x.name]));
    const norm = (t) => t.replaceAll(names[HIL], "SCHOOL").replaceAll(names[WES], "SCHOOL");
    ok("a child on no list gets the very same sentence (school aside)", norm(sentOn) === norm(sentOff), `${sentOn} // ${sentOff}`);
    ok("nothing on the screen says found or not found", !FOUND.test(await text(P)), (await text(P)).match(FOUND)?.[0]);
    parentReqs = h.posts.length;
    const reads = h.requests.filter((r) => /\/api\//.test(r)).map((r) => r.replace(/^\w+ /, ""));
    // ...and, since the experience pass's slice 1, whether her own account may send a Pilot Match (Start a match's words).
    ok("the only things the screen asked for: schools, her own requests (to a school, and to SCRBRD to add one, db/158), the help link, the sessions, her requests, her Pilot status, her own follow list's Today (db/160: the public list kept to the schools she follows), and her own links (slice 4, Fable's S4: a link the office set up and ended is said on this home)", reads.every((r) => /^\/api\/(schools|session|read\/role_requests|read\/school_add_requests|read\/my_links|safeguarding\/contacts|requests|pilot\/status|follows\/today)$/.test(r)), [...new Set(reads)]);
    ok("...and never a pupil, a child, a squad or a roster", !reads.some((r) => /players|pupils|children|squad|roster|guardians/.test(r)));
    // The list of her requests is re-read from the server after each send, so
    // the second row arrives a moment after "sent" is drawn (CI saw 1).
    await P.waitForFunction(() => document.querySelectorAll('[data-testid="request-pending"]').length >= 2, null, { timeout: 6000 }).catch(() => {});
    ok("both requests are listed as waiting", (await P.locator('[data-testid="request-pending"]').count()) === 2, await P.locator('[data-testid="request-pending"]').count());

    const after = await call("/api/session", { token: mine.body?.token });
    ok("NOTHING IS LINKED: the account still holds nothing after the parent's requests", after.body?.assignments?.length === 0, after.body);
    // And the office's side shows free text to match by hand.
    const rr = await call("/api/read/role_requests", { token: office });
    const mineRows = rr.body?.rows?.filter((x) => x.email === NEW_EMAIL && x.role === "guardian");
    ok("the office sees the request as free text, with no player named", mineRows?.length >= 1 && mineRows.every((x) => x.player_id == null) && mineRows.some((x) => /Child: James Whitfield/.test(x.note ?? "")), mineRows);

    // Withdraw the Wesley one.
    await P.locator('[data-testid="request-withdraw"]').first().click();
    await afterReads(P, 1200);
    ok("one can be withdrawn", (await P.locator('[data-testid="request-withdrawn"]').count()) === 1 || (await P.locator('[data-testid="request-pending"]').count()) === 1);

    // A staff request she keeps: coach at Hilton.
    await tid(P, "join-another").click().catch(() => {});
    await tid(P, `join-school-${HIL}`).click();
    await tid(P, "join-kind-staff").click();
    ok("staff: Send is off until she says what she does", await tid(P, "join-send").isDisabled());
    await tid(P, "join-staff-role").selectOption("coach");
    await tid(P, "join-send").click();
    await P.waitForSelector('[data-testid="join-sent"]', { timeout: 6000 }).catch(() => {});
    ok("a staff request is a request too", h.posts.at(-1)?.role === "coach" && /Somebody there will answer it/.test(await tid(P, "join-sent").innerText()), h.posts.at(-1));
    // The office answers the parent's request while this page still shows it
    // waiting. Withdrawing it now changes nothing on the server, and the screen
    // says so in words instead of looking as though nothing happened.
    const parentReq = (await call("/api/read/role_requests", { token: office })).body?.rows?.find((x) => x.email === NEW_EMAIL && x.role === "guardian" && x.state === "pending");
    ok("the office can see the parent's request", !!parentReq?.id, parentReq);
    await call(`/api/requests/${parentReq?.id}/decide`, { method: "POST", token: office, body: { grant: false } });
    await P.locator('[data-testid="request-pending"]', { hasNotText: /Coach/ }).locator('[data-testid="request-withdraw"]').click();
    await P.waitForSelector('[data-testid="withdraw-problem"]', { timeout: 6000 }).catch(() => {});
    const wp = tid(P, "withdraw-problem");
    ok("withdrawing a request that was answered first is said in words, as an alert",
       (await wp.count()) === 1 && (await wp.getAttribute("role")) === "alert" && /no longer waiting/.test(await wp.innerText().catch(() => "")), await wp.innerText().catch(() => "(none)"));
    ok("...with no code in it", !/_|http_|\bnot_waiting\b/.test(await wp.innerText().catch(() => "")));
    await tid(P, "join-another").click();
    await tid(P, `join-school-${HIL}`).click();
    await tid(P, "join-kind-parent").click();
    const fl =await floors(P, '[data-testid="pending-requests"]');
    ok("the no-school screen: nothing under 12px, nothing under 44px (390 wide)", fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].join(" | "));
    ok("...and no sideways scroll", (await P.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    ok("no page errors on the new account's screens", h.errors.length === 0, h.errors.join(" | "));
    void parentReqs;
    await h.ctx.close();
  }

  // ── 3 · The office answers; Me ──────────────────────────────────
  group("3. The office answers; her next Google sign-in is the school's; Me lists the ways to sign in");
  const ALT_UID = `walkb-alt-${RUN}`, ALT_EMAIL = `walk.alt.${RUN}@example.invalid`;
  {
    const rr = await call("/api/read/role_requests", { token: office });
    const coach = rr.body?.rows?.find((x) => x.email === NEW_EMAIL && x.role === "coach" && x.state === "pending");
    ok("the office finds her coach request", !!coach, rr.body?.rows?.length);
    const dec = await call(`/api/requests/${coach?.id}/decide`, { method: "POST", token: office, body: { grant: true, teamCode: "U15A", note: "Known to the sportsmaster." } });
    ok("the office grants it", dec.status === 200 && dec.body?.state === "granted", dec);

    const h = await open({ viewport: DESK });
    await toLogin(h);
    await google(h, idToken(NEW_UID, NEW_EMAIL), 2800);
    ok("her next Google sign-in is the school's shell", await inShell(h.page), (await text(h.page)).slice(0, 160));
    ok("...not the no-school screen", (await tid(h.page, "pending-requests").count()) === 0);
    ok("Settings → Me opens", await settingsTab(h.page, "me"));
    ok("...a list of rows, Ways to sign in opening its own page (slice 24d)", await openSettingsRow(h.page, "sign-in"));
    await h.page.waitForSelector('[data-testid="sign-ins"]', { timeout: 6000 }).catch(() => {});
    await afterReads(h.page, 800);
    ok("Me carries Ways to sign in, with her Google account and no uid", (await tid(h.page, "sign-in-live").count()) === 1 && (await tid(h.page, "sign-in-email").first().innerText()) === NEW_EMAIL && !(await tid(h.page, "sign-ins").innerText()).includes(NEW_UID));
    ok("...and the approved line, word for word", sentence(await tid(h.page, "sign-ins-notice").innerText()) === sentence(`${SIGNIN_NOTICE_SHORT} How it works`));
    await tid(h.page, "sign-ins-notice-how").click();
    ok("...with the signed paragraph one tap behind it", sentence(await tid(h.page, "sign-ins-notice-full").innerText()).includes(sentence(SIGNIN_NOTICE)));
    await tid(h.page, "sign-ins-notice-how").click();

    // A stale Google sign-in is refused in the server's words.
    h.next = idToken(ALT_UID, ALT_EMAIL, { auth_time: Math.floor(Date.now() / 1000) - 600 });
    await tid(h.page, "sign-in-add").click();
    await h.page.waitForSelector('[data-testid="sign-ins-error"]', { timeout: 6000 }).catch(() => {});
    ok("a Google sign-in ten minutes old is not enough, said in words", /sign in with Google again/.test(await tid(h.page, "sign-ins-error").innerText().catch(() => "")));
    // Another account's Google account.
    const OTHER_UID = `walkb-other-${RUN}`, OTHER_EMAIL = `walk.other.${RUN}@example.invalid`;
    const otherIn = await exchange(idToken(OTHER_UID, OTHER_EMAIL));
    ok("(setup) another person's Google account exists", otherIn.status === 200 && otherIn.body?.outcome === "new_account");
    h.next = idToken(OTHER_UID, OTHER_EMAIL);
    await tid(h.page, "sign-in-add").click();
    await h.page.waitForSelector('[data-testid="sign-ins-error"]', { timeout: 6000 }).catch(() => {});
    await h.page.waitForTimeout(500);
    ok("another account's Google account cannot be added, said in words", /already used to sign in/.test(await tid(h.page, "sign-ins-error").innerText().catch(() => "")), await tid(h.page, "sign-ins-error").innerText().catch(() => ""));
    // A fresh second one.
    h.next = idToken(ALT_UID, ALT_EMAIL);
    await tid(h.page, "sign-in-add").click();
    await h.page.waitForSelector('[data-testid="sign-ins-done"]', { timeout: 6000 }).catch(() => {});
    await afterReads(h.page, 800);
    ok("a fresh second Google account is added", /Added/.test(await tid(h.page, "sign-ins-done").innerText().catch(() => "")) && (await tid(h.page, "sign-in-live").count()) === 2, await text(h.page).then((t) => t.slice(0, 100)));
    const fl = await floors(h.page, '[data-testid="sign-ins"]');
    ok("Ways to sign in: nothing under 12px, nothing under 44px", fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].join(" | "));

    // Remove the added one, after a confirm.
    const rowAlt = h.page.locator('[data-testid="sign-in-live"]', { hasText: ALT_EMAIL });
    await rowAlt.locator('[data-testid="sign-in-remove"]').click();
    ok("removing asks first, and says the session stays", (await tid(h.page, "sign-in-remove-confirm").count()) === 1 && /stay signed in/.test(await tid(h.page, "sign-in-remove-confirm").innerText()));
    await tid(h.page, "sign-in-remove-no").click();
    ok("Keep it keeps it", (await tid(h.page, "sign-in-live").count()) === 2 && (await tid(h.page, "sign-in-remove-confirm").count()) === 0);
    await rowAlt.locator('[data-testid="sign-in-remove"]').click();
    await tid(h.page, "sign-in-remove-yes").click();
    await h.page.waitForSelector('[data-testid="sign-in-removed"]', { timeout: 6000 }).catch(() => {});
    ok("it is removed, and shown as removed", (await tid(h.page, "sign-in-removed").count()) === 1 && (await tid(h.page, "sign-in-live").count()) === 1);
    const gone = await exchange(idToken(ALT_UID, ALT_EMAIL));
    ok("(API) the removed Google account signs in to nothing", gone.status === 401 && gone.body?.error === "identity_revoked", gone);
    ok("no page errors on Me", h.errors.length === 0, h.errors.join(" | "));
    await h.ctx.close();

    const h2 = await open({ viewport: PHONE });
    await toLogin(h2);
    await google(h2, idToken(ALT_UID, ALT_EMAIL));
    ok("the removed Google account is refused on the sign-in screen, in words", /removed/.test(await tid(h2.page, "google-error").innerText().catch(() => "")) && /code/.test(await tid(h2.page, "google-error").innerText().catch(() => "")));
    ok("...with no shell", (await tid(h2.page, "os-main").count()) === 0);
    await h2.ctx.close();
  }

  // ── 4 · The claim ───────────────────────────────────────────────
  group("4. An enrolled address is a claim: the office confirms with one tap, or answers with a code");
  const PARENT_UID = `walkb-parent-${RUN}`;
  {
    const h = await open({ viewport: PHONE });
    await toLogin(h);
    await google(h, idToken(PARENT_UID, "parent@example.invalid"), 2200);
    ok("the enrolled parent's address answers: waiting for your school office", (await tid(h.page, "google-claim-required").count()) === 1 && /Waiting for your school\b/.test(await tid(h.page, "google-claim-required").innerText()));
    ok("...no shell, no token", (await tid(h.page, "os-main").count()) === 0 && (await tid(h.page, "pending-requests").count()) === 0);
    ok("...and says nothing of what the account holds", !/child|pupil|Pillay|guardian|parent/i.test(await tid(h.page, "google-claim-required").innerText()), await tid(h.page, "google-claim-required").innerText());
    ok("...the address is put in the code form for her", (await h.page.locator("#login-email").inputValue()) === "parent@example.invalid");
    const fl = await floors(h.page, '[data-testid="google-signin"]');
    ok("the claim state: nothing under 12px, nothing under 44px", fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].join(" | "));

    // A second claim, for the code path.
    const c2 = await open({ viewport: PHONE });
    await toLogin(c2);
    await google(c2, idToken(`walkb-coach2-${RUN}`, "coach2@example.invalid"), 2200);
    ok("a coach's address is a claim too", (await tid(c2.page, "google-claim-required").count()) === 1);

    // The office, in a browser.
    const o = await open({ viewport: DESK });
    ok("the office signs in", await devSignIn(o, "registrar@example.invalid"));
    ok("Settings → People opens", await settingsTab(o.page, "users"));
    await o.page.waitForSelector('[data-testid="claims"]', { timeout: 6000 }).catch(() => {});
    await o.page.waitForTimeout(800);
    const parentClaim = o.page.locator('[data-testid="claim"]', { hasText: "parent@example.invalid" }).first();
    ok("the Claims list is on People, with the parent's claim", (await tid(o.page, "claims").count()) === 1 && (await parentClaim.count()) === 1, (await tid(o.page, "claims").innerText().catch(() => "")).slice(0, 200));
    ok("...enrolled address beside Google's, no uid", (await parentClaim.locator('[data-testid="claim-enrolled"]').innerText()) === "parent@example.invalid"
       && (await parentClaim.locator('[data-testid="claim-google"]').innerText()) === "parent@example.invalid" && !(await tid(o.page, "claims").innerText()).includes(PARENT_UID));
    ok("...counted on School, People (the People tab before Slice 6)", /\d+ to attend to/.test(await tid(o.page, "people-attention").innerText().catch(() => "")));
    const flc = await floors(o.page, '[data-testid="claims"]');
    ok("the Claims list: nothing under 12px, nothing under 44px", flc.small.length === 0 && flc.tiny.length === 0, [...flc.small, ...flc.tiny].join(" | "));

    // db/198 (Kameel, 17 Dec 2026): the registrar verified this parent's link
    // to her boy, so her row says somebody else confirms it, and the claim
    // stays on the list. The colleague (the owner's key, the seed's only other
    // person who may) confirms it.
    // db/215: the row says so itself, in place of the answers.
    ok("the office person who verified her link is told who lets her in, in words, and offered no answer",
       /You listed this parent.*the principal, the director of sport or a colleague at the office/.test(await parentClaim.locator('[data-testid="claim-held-back"]').innerText().catch(() => ""))
       && (await parentClaim.locator('[data-testid="claim-confirm"], [data-testid="claim-decline"], [data-testid="claim-code"]').count()) === 0);
    ok("...and the claim stays on the list", (await o.page.locator('[data-testid="claim"]', { hasText: "parent@example.invalid" }).count()) === 1);
    const colleague = await call("/api/auth/dev-login", { method: "POST", body: { email: "owner@example.invalid", deviceId: "device-signup-colleague" } }).then((x) => x.body?.token);
    const claimId = await parentClaim.getAttribute("data-claim");
    const confirmed = await call(`/api/auth/claims/${claimId}/confirm`, { method: "POST", token: colleague });
    ok("a colleague confirms it", confirmed.status === 200 && confirmed.body?.confirmed === true, confirmed);
    // People read again: away to Me and back.
    await settingsTab(o.page, "me");
    await settingsTab(o.page, "users");
    await o.page.waitForSelector('[data-testid="claim"]', { timeout: 10000 }).catch(() => {});
    await afterReads(o.page, 800);
    ok("...and it leaves the list, read again",
       (await o.page.locator('[data-testid="claim"]').count()) > 0
       && (await o.page.locator('[data-testid="claim"]', { hasText: "parent@example.invalid" }).count()) === 0);

    await google(h, idToken(PARENT_UID, "parent@example.invalid"), 2800);
    ok("the parent's next Google sign-in is the parent's own app", await inShell(h.page), (await text(h.page)).slice(0, 120));
    ok("...not the claim state", (await tid(h.page, "google-claim-required").count()) === 0);

    // The code path.
    const coachClaim = o.page.locator('[data-testid="claim"]', { hasText: "coach2@example.invalid" }).first();
    ok("the coach's claim is on the list", (await coachClaim.count()) === 1);
    await coachClaim.locator('[data-testid="claim-code"]').click();
    await o.page.waitForSelector('[data-testid="issued-code"]', { timeout: 6000 }).catch(() => {});
    // A code is randomBytes(24) in base64url (auth/auth.mjs): 32 of A–Z, a–z,
    // 0–9, "-" and "_". The old pattern left out "_", in about 40% of codes.
    ok("Issue a code instead shows the code once", /^[A-Za-z0-9_-]{32}$/.test((await tid(o.page, "issued-code").innerText().catch(() => "")).trim()), await tid(o.page, "issued-code").innerText().catch(() => ""));
    // A pupil's claim (db/122 §1d, Kameel 29 Oct 2026): the office and the
    // principal are shown its addresses and answer it; the director of sport
    // reads the row without them, is offered no answer, and is told whose it is.
    const PUPIL_ACCOUNT = "88888888-0000-0000-0000-000000000009";   // R Pillay's own account
    {
      const pool = new pg.Pool({ connectionString: ownerUrl() });
      try {
        await pool.query(`insert into pending_claim (provider, provider_uid, email, user_id)
                          values ('google.com', $1, 'pupil.claim@example.invalid', $2)`, [`walk-pupil-claim-${RUN}`, PUPIL_ACCOUNT]);
      } finally { await pool.end().catch(() => {}); }
    }
    const dos = await open({ viewport: DESK });
    ok("the director of sport signs in", await devSignIn(dos, "sarah@example.invalid"));
    ok("...and Settings → People opens", await settingsTab(dos.page, "users"));
    await dos.page.waitForSelector('[data-testid="claims"]', { timeout: 6000 }).catch(() => {});
    await afterReads(dos.page, 800);
    const pupilClaim = dos.page.locator(`[data-testid="claim"]`, { hasText: "R Pillay" }).first();
    ok("the pupil's claim is on her list, with its addresses withheld and words saying whose it is",
       (await pupilClaim.count()) === 1 && (await pupilClaim.locator('[data-testid="claim-withheld"]').count()) === 1
       && /school office and the principal/.test(await pupilClaim.innerText()) && !/@/.test(await pupilClaim.innerText()),
       (await pupilClaim.innerText().catch(() => "")).slice(0, 200));
    ok("...with no Confirm, no Decline and no code to issue",
       (await pupilClaim.locator('[data-testid="claim-confirm"], [data-testid="claim-decline"], [data-testid="claim-code"]').count()) === 0);
    ok("...and not called 'the same address'", !/same address|different address/.test(await pupilClaim.innerText().catch(() => "")));
    const fld = await floors(dos.page, '[data-testid="claims"]');
    ok("the withheld row: nothing under 12px, nothing under 44px", fld.small.length === 0 && fld.tiny.length === 0, [...fld.small, ...fld.tiny].join(" | "));
    const o2 = await open({ viewport: DESK });
    await devSignIn(o2, "registrar@example.invalid");
    await settingsTab(o2.page, "users");
    await o2.page.waitForSelector('[data-testid="claims"]', { timeout: 6000 }).catch(() => {});
    await afterReads(o2.page, 800);
    const officePupil = o2.page.locator(`[data-testid="claim"]`, { hasText: "R Pillay" }).first();
    ok("the office reads the same claim with both addresses, and may answer it",
       (await officePupil.locator('[data-testid="claim-google"]').innerText().catch(() => "")) === "pupil.claim@example.invalid"
       && (await officePupil.locator('[data-testid="claim-confirm"]').count()) === 1 && (await officePupil.locator('[data-testid="claim-withheld"]').count()) === 0);
    ok("no page errors on the claim screens", h.errors.length + c2.errors.length + o.errors.length + dos.errors.length + o2.errors.length === 0,
       [...h.errors, ...c2.errors, ...o.errors, ...dos.errors, ...o2.errors].join(" | "));
    await h.ctx.close(); await c2.ctx.close(); await o.ctx.close(); await dos.ctx.close(); await o2.ctx.close();
  }

  // ── 5 · Both themes ─────────────────────────────────────────────
  group("5. Daylight and Floodlit: the new account's screen and the sign-in block hold the floors");
  for (const scheme of ["light", "dark"]) {
    const h = await open({ viewport: PHONE, scheme });
    await toLogin(h);
    const a = await floors(h.page, '[data-testid="google-signin"]');
    ok(`${scheme}: the Google block holds the floors`, a.small.length === 0 && a.tiny.length === 0, [...a.small, ...a.tiny].join(" | "));
    await google(h, idToken(`walkb-theme-${scheme}-${RUN}`, `walk.theme.${scheme}.${RUN}@example.invalid`), 2500);
    await h.page.waitForSelector('[data-testid="join-school"]', { timeout: 5000 }).catch(() => {});
    const b = await floors(h.page, '[data-testid="pending-requests"]');
    ok(`${scheme}: the no-school screen holds the floors`, b.small.length === 0 && b.tiny.length === 0, [...b.small, ...b.tiny].join(" | "));
    ok(`${scheme}: no page errors`, h.errors.length === 0, h.errors.join(" | "));
    await h.ctx.close();
  }
  // ── 6 · The staff register ──────────────────────────────────────
  group("6. The staff register: the office lists (Check, tick, Import, Withdraw, Clear); a listed person signs in and is in; an unlisted one is asked for a request; a pause is lifted by the DSO");
  {
    const WHY = "Left the school at the end of term.";
    const HEADER = "name,email,role,team_code,valid_until";
    const LISTED = `walk.listed.${RUN}@example.invalid`;
    const ENDED = `walk.ended.${RUN}@example.invalid`;
    const FORMED = `walk.form.${RUN}@example.invalid`;
    const LATE = `walk.late.${RUN}@example.invalid`;
    const UNLISTED = `walk.unlisted.${RUN}@example.invalid`;
    const ASKER = `walk.asker.${RUN}@example.invalid`;
    const OFF2 = `walk.office.${RUN}@example.invalid`;
    const login = (email) => call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: `device-register-${email.slice(0, 12)}` } }).then((r) => r.body?.token);
    const head = await login("principal@example.invalid");
    ok("(setup) the principal signs in", !!head);

    // Set-up through the API: a scorer who has since been ended (the twelve-month warning), and an
    // uploader who has since left (a claim that can only be requested).
    const enrolled = await call("/api/users", { method: "POST", token: office, body: { email: ENDED, name: "Walk Ended", role: "scorer", schoolId: HIL } });
    const ended = await call(`/api/assignments/${enrolled.body?.assignmentId}/end`, { method: "POST", token: office, body: { reason: WHY } });
    ok("(setup) a scorer is enrolled, then ended", enrolled.status === 200 && ended.status === 200, [enrolled.body, ended.body]);
    const off2 = await call("/api/users", { method: "POST", token: head, body: { email: OFF2, name: "Walk Office", role: "schooladmin", schoolId: HIL } });
    const office2 = await login(OFF2);
    const lateUp = await call(`/api/register/${HIL}`, { method: "POST", token: office2, body: { rows: [{ name: "Walk Late", email: LATE, role: "scorer" }], commit: true } });
    const off2End = await call(`/api/assignments/${off2.body?.assignmentId}/end`, { method: "POST", token: head, body: { reason: WHY } });
    ok("(setup) a second office lists a scorer, then leaves", lateUp.body?.committed === true && off2End.status === 200, [lateUp.body, off2End.body]);

    // ── The office, in a browser ──
    const o = await open({ viewport: DESK });
    ok("the office signs in", await devSignIn(o, "registrar@example.invalid"));
    ok("Settings → Import opens", await settingsTab(o.page, "import"));
    await o.page.waitForSelector('[data-testid="register-panel"]', { timeout: 6000 }).catch(() => {});
    const P = o.page;
    ok("the Staff register is on the Import tab", (await tid(P, "register-panel").count()) === 1);
    ok("...with the rule above it, word for word", sentence(await tid(P, "register-rule").innerText()) === "Adults who work at the school. Never a pupil, never a parent.");

    const [dl] = await Promise.all([P.waitForEvent("download", { timeout: 6000 }), tid(P, "register-template").click()]);
    const template = await readFile(await dl.path(), "utf8");
    ok("the template downloads with the register's columns and made-up people", template.split("\n")[0] === "sep=," && template.split("\n")[1] === HEADER && /@school\.invalid/.test(template), template);

    const BAD = [HEADER, `Walk Listed,${LISTED},scorer,,`, `Walk Listed,${LISTED},coach,,`, `Walk Parent,parent.row.${RUN}@example.invalid,guardian,,`, `Walk Ended,${ENDED},scorer,,`, ""].join("\n");
    await tid(P, "register-file").setInputFiles({ name: "staff.csv", mimeType: "text/csv", buffer: Buffer.from(BAD) });
    ok("Import is off before a Check", await tid(P, "register-import").isDisabled());
    await tid(P, "register-check").click();
    await P.waitForSelector('[data-testid="register-report"]', { timeout: 8000 }).catch(() => {});
    ok("a Check with problems says how many and that nothing was listed", /^2 rows to fix\. Nothing was listed\.$/.test(sentence(await tid(P, "register-summary").innerText().catch(() => ""))), await tid(P, "register-summary").innerText().catch(() => ""));
    const l3 = sentence(await tid(P, "register-line-3").innerText().catch(() => ""));
    const l4 = sentence(await tid(P, "register-line-4").innerText().catch(() => ""));
    ok("a coach with no side: 'Row 3: a coach needs a side.', beside her name", /Row 3: a coach needs a side\./.test(l3) && /Walk Listed/.test(l3), l3);
    ok("a parent in the list: said where parents are linked, and 'Walk Parent' beside it", /Row 4: a parent is linked by the office from a request, never from a list\./.test(l4) && /Walk Parent/.test(l4), l4);
    ok("the recently ended person comes back as a warning to tick", (await tid(P, "register-warning-5").count()) === 1 && /Ended .* List anyway\?/.test(sentence(await tid(P, "register-line-5").innerText())), sentence(await tid(P, "register-line-5").innerText().catch(() => "")));
    ok("...and Import stays off", await tid(P, "register-import").isDisabled());
    const flc = await floors(P, '[data-testid="register-panel"]');
    ok("the register with a report: nothing under 12px, nothing under 44px (desktop)", flc.small.length === 0 && flc.tiny.length === 0, [...flc.small, ...flc.tiny].join(" | "));

    const GOOD = [HEADER, `Walk Listed,${LISTED},scorer,,`, `Walk Listed,${LISTED},coach,U14A,`, `Walk Ended,${ENDED},scorer,,`, ""].join("\n");
    await tid(P, "register-file").setInputFiles({ name: "staff.csv", mimeType: "text/csv", buffer: Buffer.from(GOOD) });
    ok("choosing another file drops the old report", (await tid(P, "register-report").count()) === 0 && await tid(P, "register-import").isDisabled());
    await tid(P, "register-check").click();
    await P.waitForSelector('[data-testid="register-report"]', { timeout: 8000 }).catch(() => {});
    ok("the corrected file asks for the warning to be ticked", /Tick the warning/.test(await tid(P, "register-summary").innerText().catch(() => "")), await tid(P, "register-summary").innerText().catch(() => ""));
    ok("...Import is off until it is", await tid(P, "register-import").isDisabled());
    await tid(P, "register-warning-4").check();
    ok("ticked: the Check reads clean and Import is offered", /^3 rows clean\./.test(sentence(await tid(P, "register-summary").innerText())) && !(await tid(P, "register-import").isDisabled()), await tid(P, "register-summary").innerText());
    await tid(P, "register-import").click();
    await P.waitForSelector('[data-testid="register-result"]', { timeout: 8000 }).catch(() => {});
    ok("Import lists them, in words", /^3 people listed\. They join by signing in with Google/.test(sentence(await tid(P, "register-result").innerText().catch(() => ""))), await tid(P, "register-result").innerText().catch(() => ""));

    // The list.
    await P.waitForTimeout(800);
    const rowOf = (email) => P.locator('li[data-testid^="register-row-"]', { hasText: email });
    ok("the open list shows both of Walk Listed's rows, with their states in words", (await rowOf(LISTED).count()) === 2 && /Open until \d{1,2} [A-Z][a-z]{2}/.test(await rowOf(LISTED).first().innerText()), await rowOf(LISTED).first().innerText().catch(() => ""));
    ok("...and who listed them and when", /Listed by .* on \d{1,2} [A-Z][a-z]{2}/.test(await rowOf(LISTED).first().innerText()));
    ok("...the side beside the coach", /Coach \(U14A\)/.test(await rowOf(LISTED).nth(0).innerText() + await rowOf(LISTED).nth(1).innerText()));

    // Withdraw, with a confirm in words.
    await rowOf(ENDED).locator('[data-testid="register-withdraw"]').click();
    ok("Withdraw asks first, in words", /Take Walk Ended off the register\?/.test(await rowOf(ENDED).innerText()) && /Nobody is told/.test(await rowOf(ENDED).innerText()));
    await rowOf(ENDED).locator('[data-testid="register-withdraw-cancel"]').click();
    ok("Keep keeps it", (await rowOf(ENDED).count()) === 1 && (await rowOf(ENDED).locator('[data-testid="register-withdraw-confirm"]').count()) === 0);
    await rowOf(ENDED).locator('[data-testid="register-withdraw"]').click();
    await rowOf(ENDED).locator('[data-testid="register-withdraw-confirm"]').click();
    await P.waitForSelector('[data-testid="register-withdrawn"]', { timeout: 6000 }).catch(() => {});
    ok("withdrawn: said in words, and gone from the open list", /Withdrawn: Walk Ended is off the register\./.test(await tid(P, "register-withdrawn").innerText().catch(() => "")) && (await rowOf(ENDED).count()) === 0);
    await tid(P, "register-filter-withdrawn").click();
    await afterReads(P, 700);
    ok("...and on the Withdrawn list, 'Withdrawn <day> by <name>'", /Withdrawn \d{1,2} [A-Z][a-z]{2} by /.test(await rowOf(ENDED).innerText().catch(() => "")), await rowOf(ENDED).innerText().catch(() => ""));
    await tid(P, "register-filter-open").click();

    // One person, by the form.
    await tid(P, "register-mode-person").click();
    ok("the form offers no parent, pupil, safeguarding officer or physio", await P.$$eval("#register-role option", (os) => os.map((o) => o.value).filter((v) => /^(guardian|player|selfaccess|enquiry|dso|medical|superadmin|platformadmin)$/.test(v))).then((a) => a.length === 0));
    ok("...a coach is offered", await P.$$eval("#register-role option", (os) => os.some((o) => o.value === "coach")));
    ok("the side is asked only once a coach is chosen", (await tid(P, "register-team").count()) === 0);
    await tid(P, "register-name").fill("Walk Form");
    await tid(P, "register-email").fill(FORMED);
    await tid(P, "register-role").selectOption("coach");
    ok("...and then it is", (await tid(P, "register-team").count()) === 1);
    await tid(P, "register-check").click();
    await P.waitForTimeout(300);
    ok("a coach with no side is stopped at the form, in words", /A coach needs a side\./.test(await tid(P, "register-problem").innerText().catch(() => "")), await tid(P, "register-problem").innerText().catch(() => ""));
    await tid(P, "register-team").selectOption({ index: 1 });
    await tid(P, "register-check").click();
    await P.waitForSelector('[data-testid="register-report"]', { timeout: 8000 }).catch(() => {});
    ok("one person checks clean", /^1 row clean\./.test(sentence(await tid(P, "register-summary").innerText().catch(() => ""))), await tid(P, "register-summary").innerText().catch(() => ""));
    await tid(P, "register-import").click();
    await P.waitForSelector('[data-testid="register-result"]', { timeout: 8000 }).catch(() => {});
    ok("...and is listed", /^1 person listed\./.test(sentence(await tid(P, "register-result").innerText().catch(() => ""))) && (await rowOf(FORMED).count()) === 1);
    await tid(P, "register-mode-file").click();

    await P.setViewportSize(PHONE);
    await P.waitForTimeout(500);
    const fp = await floors(P, '[data-testid="register-panel"]');
    ok("the register at 390 wide: nothing under 12px, nothing under 44px", fp.small.length === 0 && fp.tiny.length === 0, [...fp.small, ...fp.tiny].join(" | "));
    ok("...and no sideways scroll", (await P.evaluate(() => document.documentElement.scrollWidth)) <= 390, await P.evaluate(() => document.documentElement.scrollWidth));
    await P.setViewportSize(DESK);

    // ── A listed person signs in ──
    const LIST_UID = `walkb-listed-${RUN}`;
    const L = await open({ viewport: PHONE });
    await toLogin(L);
    await google(L, idToken(LIST_UID, LISTED), 2500);
    await L.page.waitForSelector('[data-testid="join-school"]', { timeout: 6000 }).catch(() => {});
    await tid(L.page, `join-school-${HIL}`).click();
    await tid(L.page, "join-kind-staff").click();
    await L.page.waitForSelector('[data-testid="join-claimed"]', { timeout: 8000 }).catch(() => {});
    const said = sentence(await tid(L.page, "join-claimed").innerText().catch(() => ""));
    ok("a listed person is told so: 'You're in. The office listed you as …', both roles", /^You're in\. The office listed you as /.test(said) && /Scorer/.test(said) && /Coach \(U14A\)/.test(said), said);
    ok("...and is asked for no request", (await tid(L.page, "join-form-staff").count()) === 0 && (await tid(L.page, "join-send").count()) === 0);
    const fj = await floors(L.page, '[data-testid="join-school"]');
    ok("the claimed block: nothing under 12px, nothing under 44px", fj.small.length === 0 && fj.tiny.length === 0, [...fj.small, ...fj.tiny].join(" | "));
    await tid(L.page, "join-claimed-continue").click();
    await afterReads(L.page, 2200);
    ok("Open the school enters the school, with no second sign-in", await inShell(L.page), (await text(L.page)).slice(0, 120));
    ok("no page errors on the join screen", L.errors.length === 0, L.errors.join(" | "));
    await L.ctx.close();

    // The office sees the join, on People and in the register.
    ok("Management opens", await go(P, "management"));
    await tid(P, "mgmt-tab-users").click().catch(() => {});
    await P.waitForSelector('[data-testid="people-search"]', { timeout: 6000 }).catch(() => {});
    await tid(P, "people-search").fill(LISTED);
    await afterReads(P, 1500);
    ok("People says where the appointments came from, beside End role", (await P.locator('[data-testid="role-origin"]', { hasText: "From the staff register, listed" }).count()) >= 2 && (await P.locator('[data-testid="end-role"]').count()) >= 2, (await P.locator('[data-testid="role-origin"]').count()));
    ok("Settings → Import opens again", await settingsTab(P, "import"));
    await P.waitForSelector('[data-testid="register-panel"]', { timeout: 6000 }).catch(() => {});
    await tid(P, "register-filter-claimed").click();
    await afterReads(P, 800);
    ok("the Claimed list says 'Joined <day>'", /Joined \d{1,2} [A-Z][a-z]{2}/.test(await rowOf(LISTED).first().innerText().catch(() => "")), await rowOf(LISTED).first().innerText().catch(() => ""));

    // ── Somebody the office did not list ──
    const U = await open({ viewport: PHONE });
    await toLogin(U);
    await google(U, idToken(`walkb-unlisted-${RUN}`, UNLISTED), 2500);
    await U.page.waitForSelector('[data-testid="join-school"]', { timeout: 6000 }).catch(() => {});
    await tid(U.page, `join-school-${HIL}`).click();
    await tid(U.page, "join-kind-staff").click();
    await U.page.waitForSelector('[data-testid="join-form-staff"]', { timeout: 8000 }).catch(() => {});
    ok("an unlisted person gets the ordinary request form", (await tid(U.page, "join-form-staff").count()) === 1 && (await tid(U.page, "join-claimed").count()) === 0);
    ok("...and the screen says nothing of any list", !/listed|register|staff list/i.test(await tid(U.page, "join-school").innerText()), (await tid(U.page, "join-school").innerText()).match(/listed|register|staff list/i)?.[0]);
    await U.ctx.close();

    // A person whose uploader has since left: the claim grants nothing and says nothing; the request is already with the office.
    const LATE_UID = `walkb-late-${RUN}`;
    const T = await open({ viewport: PHONE });
    await toLogin(T);
    await google(T, idToken(LATE_UID, LATE), 2500);
    await T.page.waitForSelector('[data-testid="join-school"]', { timeout: 6000 }).catch(() => {});
    await tid(T.page, `join-school-${HIL}`).click();
    await tid(T.page, "join-kind-staff").click();
    await T.page.waitForSelector('[data-testid="join-form-staff"]', { timeout: 8000 }).catch(() => {});
    ok("a claim that grants nothing reads exactly as an unlisted person's: the form, no words", (await tid(T.page, "join-form-staff").count()) === 1 && (await tid(T.page, "join-claimed").count()) === 0 && !/listed|register|staff list/i.test(await tid(T.page, "join-school").innerText()));
    await tid(T.page, "join-staff-role").selectOption("scorer");
    await tid(T.page, "join-send").click();
    await T.page.waitForSelector('[data-testid="join-problem"]', { timeout: 6000 }).catch(() => {});
    const pend = sentence(await tid(T.page, "join-problem").innerText().catch(() => ""));
    ok("sending it again: 'already with the school office', plainly", /Your request is already with the school office\./.test(pend) && !/_/.test(pend), pend);
    await T.ctx.close();
    await tid(P, "register-filter-open").click();
    await tid(P, "register-filter-claimed").click();
    await afterReads(P, 800);
    ok("the office's Claimed list says why it was only requested", /Requested instead — the uploader may no longer grant Scorer here/.test(await rowOf(LATE).first().innerText().catch(() => "")), await rowOf(LATE).first().innerText().catch(() => ""));

    // ── A pause, and the DSO ──
    const ASK_UID = `walkb-asker-${RUN}`;
    const askerIn = await exchange(idToken(ASK_UID, ASKER));
    const asker = askerIn.body?.token;
    let declined = 0;
    for (let i = 0; i < 3; i++) {
      const r = await call("/api/requests", { method: "POST", token: asker, body: { role: "guardian", schoolId: HIL, note: "For a test child" } });
      const d = await call(`/api/requests/${r.body?.id}/decide`, { method: "POST", token: office, body: { grant: false } });
      if (d.status === 200 && d.body?.state === "declined") declined++;
    }
    const up = await call(`/api/register/${HIL}`, { method: "POST", token: office, body: { rows: [{ name: "Walk Asker", email: ASKER, role: "scorer" }], commit: true } });
    ok("(setup) three requests declined and a row listed for the same account", declined === 3 && up.body?.committed === true, [declined, up.body]);

    const A = await open({ viewport: PHONE });
    await toLogin(A);
    await google(A, idToken(ASK_UID, ASKER), 2500);
    await A.page.waitForSelector('[data-testid="join-school"]', { timeout: 6000 }).catch(() => {});
    await tid(A.page, `join-school-${HIL}`).click();
    await tid(A.page, "join-kind-staff").click();
    await A.page.waitForSelector('[data-testid="join-cooldown"]', { timeout: 8000 }).catch(() => {});
    const cool = sentence(await tid(A.page, "join-cooldown").innerText().catch(() => ""));
    ok("a paused account is told plainly: can't ask yet, the school's safeguarding lead can lift it", /can't send a request yet/.test(cool) && /safeguarding lead can lift/.test(cool), cool);
    ok("...never why, never who", !/declin|parent|child|guardian|claim|repeated|three|Walk/i.test(cool), cool);
    ok("...and no form to send it from", (await tid(A.page, "join-send").count()) === 0 && (await tid(A.page, "join-form-staff").count()) === 0);
    await tid(A.page, "join-kind-parent").click();
    await tid(A.page, "join-child").fill("A Test Child");
    await tid(A.page, "join-relationship").selectOption("Mother");
    await tid(A.page, "join-send").click();
    await A.page.waitForSelector('[data-testid="join-problem"]', { timeout: 6000 }).catch(() => {});
    ok("a request from the form says the same sentence", sentence(await tid(A.page, "join-problem").innerText().catch(() => "")) === cool, await tid(A.page, "join-problem").innerText().catch(() => ""));

    const D = await open({ viewport: DESK });
    ok("the DSO signs in", await devSignIn(D, "dso@example.invalid"));
    ok("Notifications opens", await go(D.page, "notifications"));
    await D.page.waitForTimeout(1500);
    const notice = D.page.locator('[data-testid="notice-row"]', { hasText: "An account has been paused from asking" }).first();
    ok("the DSO is told of the pause", (await notice.count()) === 1);
    await notice.locator('[data-testid="notice-open"]').click();
    await afterReads(D.page, 1200);
    ok("the notice names nobody", !/Walk|@/.test(await notice.innerText()), await notice.innerText());
    ok("...and carries 'Lift the pause'", (await notice.locator('[data-testid="pause-lift-open"]').count()) === 1);
    await notice.locator('[data-testid="pause-lift-open"]').click();
    const fd = await floors(D.page, '[data-testid="notice-row"]');
    ok("the lift form: nothing under 12px, nothing under 44px", fd.small.length === 0 && fd.tiny.length === 0, [...fd.small, ...fd.tiny].join(" | "));
    await notice.locator('[data-testid="pause-lift-note"]').fill("Spoke to the family.");
    await notice.locator('[data-testid="pause-lift-confirm"]').click();
    await D.page.waitForSelector('[data-testid="pause-lifted"]', { timeout: 6000 }).catch(() => {});
    ok("lifted, in words", /The pause is lifted\./.test(await notice.locator('[data-testid="pause-lifted"]').innerText().catch(() => "")));

    // The asker, once lifted, is claimed in.
    await tid(A.page, "join-kind-follower").click();
    await tid(A.page, "join-kind-staff").click();
    await A.page.waitForSelector('[data-testid="join-claimed"]', { timeout: 8000 }).catch(() => {});
    ok("after the lift, the same account is claimed in", /^You're in\. The office listed you as Scorer\./.test(sentence(await tid(A.page, "join-claimed").innerText().catch(() => ""))), await tid(A.page, "join-claimed").innerText().catch(() => ""));

    // ── Clear what has expired ──
    const pool = new pg.Pool({ connectionString: ownerUrl() });
    try { await pool.query(`update school_register set withdrawn_at = now() - interval '91 days' where lower(email) = lower($1) and withdrawn_at is not null`, [ENDED]); }
    finally { await pool.end().catch(() => {}); }
    await settingsTab(P, "me");
    ok("Settings → Import opens for the office again", await settingsTab(P, "import"));
    await P.waitForSelector('[data-testid="register-clear"]', { timeout: 6000 }).catch(() => {});
    ok("'Clear N expired rows' is offered once rows are due", /^Clear \d+ expired rows?$/.test(sentence(await tid(P, "register-clear").innerText().catch(() => ""))), await tid(P, "register-clear").innerText().catch(() => ""));
    await tid(P, "register-clear").click();
    ok("it says what it does before it does it", /name and email/.test(await tid(P, "register-clear-section").innerText()) && /cannot be undone/.test(await tid(P, "register-clear-section").innerText()));
    await tid(P, "register-clear-confirm").click();
    await P.waitForSelector('[data-testid="register-cleared"]', { timeout: 6000 }).catch(() => {});
    ok("cleared, in words", /^Cleared \d+ rows?\.$/.test(sentence(await tid(P, "register-cleared").innerText().catch(() => ""))), await tid(P, "register-cleared").innerText().catch(() => ""));
    await tid(P, "register-filter-withdrawn").click();
    await afterReads(P, 800);
    ok("...and the withdrawn row no longer carries a name or an address", (await rowOf(ENDED).count()) === 0 && /Name cleared/.test(await tid(P, "register-list").innerText().catch(() => "")));

    ok("no page errors on the office's screens", o.errors.length === 0, o.errors.join(" | "));
    ok("no page errors on the DSO's or the paused account's", D.errors.length + A.errors.length === 0, [...D.errors, ...A.errors].join(" | "));
    await o.ctx.close(); await D.ctx.close(); await A.ctx.close();
  }

  // ── 7 · Everybody who asked hears back ──────────────────────────
  group("7. A coach, a parent, an umpire and somebody whose school is not here each ask on a phone, are answered, and read it");
  {
    const officeTok = (await call("/api/auth/dev-login", { method: "POST", body: { email: "registrar@example.invalid", deviceId: "device-signup-browser" } })).body?.token;
    const platTok = (await call("/api/auth/dev-login", { method: "POST", body: { email: "platform@example.invalid", deviceId: "device-signup-browser" } })).body?.token;
    const shot = async (page, name) => { if (process.env.SIGNUP_SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: join(process.env.SIGNUP_SHOTS, `${name}.png`) }); } };
    const who = (tag) => ({ uid: `walkb-${tag}-${RUN}`, email: `walk.${tag}.${RUN}@example.invalid` });
    const phone = async (tag, o = {}) => {
      const h = await open({ viewport: PHONE, scheme: "dark", ...o });
      await toLogin(h); await google(h, idToken(who(tag).uid, who(tag).email, { name: `Walk ${tag[0].toUpperCase()}${tag.slice(1)}` }), 2200);
      return h;
    };
    const fits = async (page, what) => {
      const f = await floors(page, '[data-testid="no-school-notices"]');
      ok(`${what}: 12px, 44px and no sideways scroll`, f.small.length === 0 && f.tiny.length === 0 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), [...f.small, ...f.tiny].join(" | "));
    };
    /** Signed in again on a phone: what stands first on the no-school screen. */
    const reads = async (tag, o) => {
      const h = await phone(tag, o);
      await tid(h.page, "no-school-notice").first().waitFor({ timeout: 10000 }).catch(() => {});
      return { h, P: h.page, said: sentence(await tid(h.page, "no-school-notices").innerText().catch(() => "")) };
    };
    const first = (page) => page.evaluate(() => { const y = (s) => document.querySelector(`[data-testid="${s}"]`)?.getBoundingClientRect().top ?? 1e9; return y("no-school-notices") < Math.min(y("join-school"), y("no-school-requests"), innerHeight); });
    const asksOf = async (tag) => (await call("/api/read/role_requests", { token: officeTok })).body?.rows?.find((r) => r.email === who(tag).email && r.state === "pending");
    const answer = async (tag, body) => call(`/api/requests/${(await asksOf(tag))?.id}/decide`, { method: "POST", token: officeTok, body });
    const pickSchool = async (P) => { await tid(P, `join-school-${HIL}`).click({ timeout: 8000 }); };

    // A coach asks. One is let in, one is not.
    for (const tag of ["coachin", "coachout"]) {
      const h = await phone(tag), P = h.page;
      await tid(P, "who-coach").click({ timeout: 8000 }); await pickSchool(P); await tid(P, "join-kind-staff").click();
      await tid(P, "join-staff-role").waitFor({ timeout: 8000 }); await tid(P, "join-staff-role").selectOption("coach");
      ok(`${tag}: an umpire is not among what somebody does at the school`, (await tid(P, "join-staff-role").locator('option[value="official"]').count()) === 0);
      await tid(P, "join-send").click(); await tid(P, "join-sent").waitFor({ timeout: 8000 });
      ok(`${tag}: nothing is said before the answer`, (await tid(P, "no-school-notices").count()) === 0);
      await h.ctx.close();
    }
    const yes = await answer("coachin", { grant: true, teamCode: "U15A" }), no = await answer("coachout", { grant: false, note: "the office's own note" });
    ok("the office says yes to one and no to the other", yes.status === 200 && no.status === 200, JSON.stringify([yes, no]));
    {
      const h = await phone("coachin"), P = h.page;
      ok("the coach let in signs in to the school", await P.waitForFunction(() => !!document.querySelector('[data-testid="os-main"], [data-testid="persona-bar"]'), null, { timeout: 10000 }).then(() => true, () => false));
      await go(P, "notifications");
      const told = sentence(await text(P));
      ok("...and Notices says he is in, at which school, as what", /You're in/.test(told) && /said yes\. You're there as Coach\. Today shows you what comes next\./.test(told), told.slice(0, 400));
      await shot(P, "coach-in-notices-390-dark"); await h.ctx.close();
    }
    {
      const { h, P, said } = await reads("coachout");
      ok("the coach not let in reads it first on the page, with what to do", (await first(P)) && /^The school has answered your request .* didn't say yes to you as Coach this time\. If you think that's a mistake, speak to the school's office\. You can ask again\./.test(said), said);
      ok("...and never who answered", !/registrar|Walk Office|the office's own note/i.test(said));
      await fits(P, "the answer"); await shot(P, "coach-no-390-dark");
      await tid(P, "no-school-notice-requests").click();
      ok("its one door is his own list, focused", await P.waitForFunction(() => document.activeElement?.id === "no-school-requests-h", null, { timeout: 4000 }).then(() => true, () => false));
      ok("...and opening it is reading it", await P.waitForFunction(() => !document.querySelector('[data-testid="no-school-notices"]'), null, { timeout: 5000 }).then(() => true, () => false));
      await h.ctx.close();
    }

    // A parent: the same words for a yes and a no (Q15).
    {
      const h = await phone("mum"), P = h.page;
      await tid(P, "who-parent").click({ timeout: 8000 }); await pickSchool(P);
      await tid(P, "join-child").fill("Walk Nobody"); await tid(P, "join-relationship").selectOption("Mother"); await tid(P, "join-send").click(); await tid(P, "join-sent").waitFor({ timeout: 8000 });
      await h.ctx.close();
      ok("the office answers the parent", (await answer("mum", { grant: false })).status === 200);
      const r = await reads("mum");
      ok("the parent reads that the school has answered, and not what", (await first(r.P)) && /^The school has answered your request The office at .* has answered your request to be linked to a child\. Open SCRBRD to see its answer\. See your requests Got it$/.test(r.said), r.said);
      await fits(r.P, "her answer"); await shot(r.P, "parent-answered-390-dark"); await r.h.ctx.close();
    }

    // An umpire asks, the office says yes on its own phone, and he is on the list and in nothing else.
    {
      const h = await phone("umpire"), P = h.page;
      await tid(P, "who-umpire").click({ timeout: 8000 });
      ok("I umpire: the join form, focused", await P.waitForFunction(() => document.activeElement?.id === "join-school-title", null, { timeout: 5000 }).then(() => true, () => false));
      await pickSchool(P);
      ok("...with I umpire chosen, and what the yes does said first", (await tid(P, "join-kind-umpire").getAttribute("aria-pressed")) === "true" && /your name and email go on its list of umpires/.test(await tid(P, "join-form-umpire").innerText()));
      ok("...and nothing to send until he says he is 18 or older", await tid(P, "join-send").isDisabled());
      await tid(P, "join-umpire-adult").check();
      const f = await floors(P, '[data-testid="join-school"]');
      ok("...12px, 44px and no sideways scroll", f.small.length === 0 && f.tiny.length === 0 && await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth), [...f.small, ...f.tiny].join(" | "));
      await tid(P, "join-form-umpire").scrollIntoViewIfNeeded(); await shot(P, "umpire-asks-390-dark");
      await tid(P, "join-send").click(); await tid(P, "join-sent").waitFor({ timeout: 8000 });
      ok("...sent, and told his matches will come to him", /Once it says yes you are on its list of umpires/.test(await tid(P, "join-sent").innerText()));
      await h.ctx.close();

      const row = await asksOf("umpire"), o = await open({ viewport: PHONE, scheme: "dark" });
      ok("the office signs in on a phone", (await devSignIn(o, "registrar@example.invalid")) && (await settingsTab(o.page, "roles")));
      await tid(o.page, `request-grant-${row?.id}`).waitFor({ timeout: 10000 }).catch(() => {});
      ok("...is told what its yes does, and that he must be 18", /Granting puts him on your list of umpires\. He sees all your matches and their scores, and umpires or scores only a match he is put on\. Grant it if you know him and he is 18 or older\./.test(await tid(o.page, `request-umpire-${row?.id}`).innerText().catch(() => "")));
      await tid(o.page, `request-grant-${row?.id}`).scrollIntoViewIfNeeded(); await shot(o.page, "office-umpire-390-dark");
      await tid(o.page, `request-grant-${row?.id}`).click({ timeout: 5000 });
      await tid(o.page, `request-done-${row?.id}`).waitFor({ timeout: 8000 }).catch(() => {});
      ok("...and says yes, and what comes next", /On your list of umpires, and told\. He sees your matches now\. The director of sport puts him on a match/.test(await tid(o.page, `request-done-${row?.id}`).innerText().catch(() => "")));
      await o.ctx.close();

      // db/254: the yes is the sight of the school's matches, and an act at none of them until he is put on one.
      const day = async (o) => {
        const h = await phone("umpire", o), P = h.page;
        await tid(P, "down-for-none").waitFor({ timeout: 12000 }).catch(() => {});
        return { h, P, said: sentence(await tid(P, "down-for").first().innerText().catch(() => "")) };
      };
      const r = await day();
      ok("he is in the school, and his Today says what he sees and what he waits for", /No match yet\. You see your school's matches and their scores\. You umpire or score only the ones it puts you on, and each comes to you here\./.test(r.said), r.said || sentence(await text(r.P)).slice(0, 400));
      const tok = (await exchange(idToken(who("umpire").uid, who("umpire").email))).body?.token;
      const mine = (await call("/api/session", { token: tok })).body?.assignments ?? [];
      ok("...with the umpire's role for the school, and the school's matches read", mine.length === 1 && mine[0].role === "official" && !mine[0].fixture && ((await call("/api/read/matches", { token: tok })).body?.rows ?? []).length > 0, JSON.stringify(mine));
      ok("...and no boy, no injury and nobody on the staff", (await Promise.all(["players", "injuries", "staff"].map((x) => call(`/api/read/${x}`, { token: tok })))).every((x) => (x.body?.rows ?? []).length === 0));
      const words = (await call("/api/read/notifications", { token: tok })).body?.rows?.map((n) => `${n.title} ${n.body}`).join(" | ") ?? "";
      ok("he is told he is on the list, and how a match reaches him", /You're on the umpires' list .* has you on its list of umpires\. You see its matches and their scores now\. When it puts you on one, the day, the time and the ground come to you here\./.test(words), words.slice(0, 400));
      const across = async (P, what) => ok(`${what}: no sideways scroll`, await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await across(r.P, "his Today"); await shot(r.P, "umpire-yes-390-dark"); await r.h.ctx.close();
      const small = await day({ viewport: { width: 320, height: 640 }, scheme: "light" });
      await across(small.P, "his Today at 320, in daylight"); await shot(small.P, "umpire-yes-320-light");
      await small.h.ctx.close();
    }

    // Somebody whose school is not here: one is added, one is not.
    for (const [tag, name] of [["wants", `Walk Valley ${RUN}`], ["wantsno", `Walk Nowhere ${RUN}`]]) {
      const h = await phone(tag), P = h.page;
      await tid(P, "who-school").click({ timeout: 8000 }); await tid(P, "school-ask-name").fill(name); await tid(P, "school-ask-town").fill("Walkville");
      await tid(P, "school-ask-job").selectOption("teacher"); await tid(P, "school-ask-send").click(); await tid(P, "school-request-open").waitFor({ timeout: 8000 });
      ok(`${tag}: told he will be told`, /We tell you here when it is answered/.test(await tid(P, "school-request-open").innerText()));
      await h.ctx.close();
      const mine = (await call("/api/read/school_add_requests", { token: platTok })).body?.rows?.find((r) => (r.school_name ?? r.schoolName) === name);
      const a = await call(`/api/school-requests/${mine?.id}/decide`, { method: "POST", token: platTok, body: { state: tag === "wants" ? "added" : "declined" } });
      ok(`${tag}: SCRBRD answers`, a.status === 200, JSON.stringify(a));
      const r = await reads(tag);
      if (tag === "wants") {
        ok("added: he reads that it is here, and where to find it", (await first(r.P)) && r.said === `Your school is on SCRBRD You asked for ${name}, and it's here. Find it under Join a school and say what you do there. Its office answers you. Find your school Got it`, r.said);
        await fits(r.P, "added"); await shot(r.P, "school-added-390-dark"); await tid(r.P, "no-school-notice-find").click();
        ok("...its door is the list of schools, focused", await r.P.waitForFunction(() => document.activeElement?.id === "join-school-title", null, { timeout: 5000 }).then(() => true, () => false));
      } else {
        ok("not added: he reads it, warmly, with what he can do", (await first(r.P)) && r.said.startsWith(`About the school you asked for SCRBRD could not add ${name} this time.`) && !/Platform Ops/.test(r.said), r.said);
        await fits(r.P, "not added"); await shot(r.P, "school-no-390-dark"); await tid(r.P, "no-school-notice-ask").click();
        ok("...its door is the note, open again", await tid(r.P, "school-ask").waitFor({ timeout: 5000 }).then(() => true, () => false));
      }
      ok(`${tag}: no page errors`, r.h.errors.length === 0, r.h.errors.join(" | "));
      await r.h.ctx.close();
    }
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e);
  const last = pages.at(-1)?.page;
  if (last && !last.isClosed()) console.log("    on the page:", sentence(await text(last).catch(() => "")).slice(0, 400));
} finally {
  await browser.close();
  web.close();
  apiProc.kill();
  await rm(dir, { recursive: true, force: true });
}

if (fail && apiErr.length) console.log("\nserver stderr:\n" + apiErr.join("").slice(-1500));
console.log(`\n${"─".repeat(52)}\nSIGN-UP BROWSER WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
