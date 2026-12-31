#!/usr/bin/env node
/**
 * Alerts on a phone, in a real browser with the real push worker
 * (docs/design/NOTIFICATIONS.md D14 to D16, D19; the server's half is
 * tools/smoke-push.mjs). The seed's people; the notices are the walk's own.
 *
 * WHAT STANDS IN FOR GOOGLE. Two things, at the edge: the browser's push
 * address (this Chromium has no push service behind it), and Firebase's
 * answers to the two requests a registration makes. The message itself is the
 * server's own (buildPayload, buildRecall), handed to the browser as a push
 * service would, and shown, held or closed by the worker that ships.
 *
 *   1. SWITCHED ON, at 390, by a scorer: nothing asked and no Firebase before
 *      the tap; then a row on the server, and Settings says On.
 *   2. EVERY OPEN registers again, and asks nothing.
 *   3. THE BAR. With the app open: no system notification, one bar, announced;
 *      a recall takes it away; Open goes to that notice and marks it read.
 *   4. THE APP CLOSED: one notification a notice, in the fixed words whatever
 *      was sent; a recall closes it; its address, opened cold, asks him to
 *      sign in and then opens that notice; one that is gone says so.
 *   5. THE PAD: nothing over it while scoring, the bar when it closes; and
 *      with alerts on and no signal, it reopens.
 *   6. SIGNED OUT: the server is told, and the phone has no push address left,
 *      with a signal or without; the parent who signs in next has nothing,
 *      until she presses the switch, and then it is hers alone.
 *   7. A PHONE SIGNED OUT FROM ANOTHER ONE stays out on the next open.
 *   8. EACH REASON: blocked, not switched on by SCRBRD, an iPhone in Safari,
 *      an iPhone's Home Screen app, the demonstration.
 *   9. EMAIL, beside them (db/214): a parent whose address the office typed is
 *      asked once on Home to confirm it, and in Settings; the link proves it.
 *  10. The floors (12px, 44px), no sideways scroll, both widths and themes.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-browser-push.mjs
 */
import { chromium } from "playwright-core";
import { chromiumPath, launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, extname } from "node:path";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { openSettingsPart, openSettingsRow } from "./walk-nav.mjs";
import { padOpensOn } from "./walk-fixture.mjs";
import { buildPayload, buildRecall } from "../services/api/notify/push-api.mjs";

const WEB_PORT = port(4406), API_PORT = port(9206), OFF_PORT = port(9207), POST_PORT = port(9208);
const WEB = `http://localhost:${WEB_PORT}`, API = `http://127.0.0.1:${API_PORT}`, API_OFF = `http://127.0.0.1:${OFF_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".map": "application/json", ".webmanifest": "application/manifest+json" };
const PHONE = { width: 390, height: 844 }, DESK = { width: 1366, height: 900 };
const HIL = "11111111-1111-1111-1111-111111111111";
const SCOPE = "/firebase-cloud-messaging-push-scope";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
// The public half of a pair nobody holds the other half of: 65 bytes, as a real one is.
const VAPID = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => {
  if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 400)}`); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);

/** @type {string[]} */ const apiErr = [];
const serve = (/** @type {number} */ p, /** @type {string} */ delivery) => {
  const proc = spawn(process.execPath, ["services/api/server.mjs"], {
    env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(p), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-push-secret",
           WEB_ORIGIN: WEB, PUBLIC_TRUST_PROXY_HOPS: "0", PUSH_TRANSPORT: "echo", PUSH_DELIVERY: delivery,
           // Email on where alerts are (db/214), to a stand-in this walk starts when it wants one: nothing leaves this machine.
           POSTMARK_SERVER_TOKEN: delivery ? "walk-not-a-key" : "", EMAIL_FROM: "notices@example.invalid", POSTMARK_WEBHOOK_SECRET: "walk-not-a-key-at-all", POSTMARK_URL: `http://127.0.0.1:${POST_PORT}/email` },
    stdio: ["ignore", "pipe", "pipe"] });
  proc.stderr.on("data", (d) => apiErr.push(d.toString()));
  return proc;
};
const up = async (/** @type {string} */ base) => {
  for (let i = 0; i < 80; i++) {
    try { if ((await (await fetch(base + "/api/health")).json()).db === "ok") return true; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};
const apis = [serve(API_PORT, "on")];

const built = buildWebForWalk({ VITE_FCM_VAPID_KEY: VAPID });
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
/** What the stand-in for Postmark was handed. @type {any[]} */
const mail = [];
const post = createServer(async (req, res) => {
  let raw = ""; for await (const c of req) raw += c;
  mail.push(JSON.parse(raw)); res.writeHead(200, { "content-type": "application/json" }); res.end("{}");
});

/**
 * The full Chromium, not the headless shell the other walks use: the shell
 * has no notifications (permission is always "denied"). CHROMIUM_PATH's own
 * sibling where that names a shell; else Playwright's "chromium" channel.
 */
function fullChromium() {
  const shell = chromiumPath();
  if (!shell) return { ...launchOptions(), channel: "chromium" };
  if (!/headless.shell/.test(shell)) return launchOptions();
  const root = join(dirname(shell), "..", "..");
  for (const d of readdirSync(root).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse())
    for (const l of ["chrome-linux64", "chrome-linux"]) { const p = join(root, d, l, "chrome"); if (existsSync(p)) return launchOptions({ executablePath: p }); }
  return { args: launchOptions().args, channel: "chromium" };
}
const browser = await chromium.launch(fullChromium());
const pool = new pg.Pool({ connectionString: ownerUrl() });
/** @param {string} t @param {unknown[]} [p] */
const q = async (t, p) => (await pool.query(t, p)).rows;
/** A notice everybody at the school may read. */
const notice = async (/** @type {string} */ title, urgency = "medium") =>
  (await q(`insert into notification (school_id, scope_level, kind, urgency, title, body) values ($1, 'school', 'fixture', $2, $3, 'All age groups at home on Saturday.') returning id`, [HIL, urgency, title]))[0].id;
const message = (/** @type {string} */ id, urgency = "medium") => ({ from: "1", fcmMessageId: id, ...buildPayload({ id, urgency, expires_at: null }).message });
/** The server's rows for a phone, newest first. */
const rows = (/** @type {string} */ device) => q(`select t.id, t.token, t.retired_reason, t.last_seen_at, u.email from device_push_token t join app_user u on u.id = t.person_id where t.device_id = $1 order by t.registered_at desc`, [device]);

/**
 * A phone of its own: storage, permission, a push address, Firebase's answers,
 * and a count of what was asked of each.
 * @param {{ viewport?: any, scheme?: "light" | "dark", grant?: boolean, denied?: boolean, api?: string, iphone?: null | "safari" | "home" }} [o]
 */
async function phone({ viewport = PHONE, scheme = "light", grant = true, denied = false, api = API, iphone = null } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}), ...(iphone ? { userAgent: IPHONE } : {}) });
  if (grant) await ctx.grantPermissions(["notifications"]);
  await offline(ctx);
  const google = { installs: 0, tokens: 0 };
  await ctx.route("https://firebaseinstallations.googleapis.com/**", (r) => {
    if (r.request().method() === "POST") google.installs++;
    return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      body: JSON.stringify({ name: "x", fid: "cWalkWalkWalkWalkWalkW", refreshToken: "walk", authToken: { token: "walk", expiresIn: "604800s" }, token: "walk", expiresIn: "604800s" }) });
  });
  await ctx.route("https://fcmregistrations.googleapis.com/**", (r) => {
    if (r.request().method() === "POST") google.tokens++;
    return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" },
      body: JSON.stringify({ token: `walk-token-${WEB_PORT}-${Math.random().toString(36).slice(2)}` }) });
  });
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(api)};`);
  await ctx.addInitScript(({ scope, denied, iphone }) => {
    // The browser's push address: one a phone, kept as a browser keeps it, given up when it is unsubscribed.
    const KEY = "walk:push-address";
    const sub = () => { const endpoint = localStorage.getItem(KEY); return endpoint && { endpoint, getKey: (/** @type {string} */ n) => new Uint8Array(n === "auth" ? 16 : 65).buffer,
      unsubscribe: async () => { localStorage.removeItem(KEY); return true; } }; };
    Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { configurable: true, get() {
      const mine = this.scope.endsWith(scope);
      return { getSubscription: async () => (mine ? sub() : null), subscribe: async () => { localStorage.setItem(KEY, `https://push.invalid/${Math.random()}`); return sub(); } };
    } });
    /** @type {any} */ (window).__asked = 0;
    const ask = Notification.requestPermission.bind(Notification);
    Notification.requestPermission = (/** @type {any} */ ...a) => { /** @type {any} */ (window).__asked++; return ask(...a); };
    if (denied) Object.defineProperty(Notification, "permission", { get: () => "denied" });
    if (iphone === "safari") { delete /** @type {any} */ (window).PushManager; delete /** @type {any} */ (window).Notification; }
    if (iphone === "home") Object.defineProperty(navigator, "standalone", { get: () => true });
  }, { scope: SCOPE, denied, iphone });
  const page = await ctx.newPage();
  watchReads(page);
  /** @type {string[]} */ const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });
  const tid = (/** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
  /** @type {Record<string, string>} */ const regs = {};
  const cdp = await ctx.newCDPSession(page);
  cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => { for (const r of e.registrations) { if (r.isDeleted) { if (regs[r.scopeURL] === r.registrationId) delete regs[r.scopeURL]; } else regs[r.scopeURL] = r.registrationId; } });
  await cdp.send("ServiceWorker.enable");
  // With no signal the school's code waits behind one line, under Google (Kameel, 30 Dec 2026: "tuck it away").
  const LOGIN = '#login-email, [data-testid="login-use-code"]';
  const self = {
    ctx, page, errors, google, tid,
    open: async (path = "/app") => { await page.goto(WEB + path, { waitUntil: "networkidle" }); },
    signIn: async (/** @type {string} */ email) => {
      await page.waitForSelector(LOGIN, { timeout: 8000 });
      if (!(await page.locator("#login-email").count())) await tid("login-use-code").click({ timeout: 4000 }).catch(() => {});
      await page.waitForSelector("#login-email", { timeout: 8000 });
      await page.locator("#login-email").fill(email);
      await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
      await afterReads(page, 2500);
    },
    signOut: async () => { await tid("header-account").first().click(); await tid("header-signout").first().click(); await page.waitForSelector(LOGIN, { timeout: 8000 }); await page.waitForTimeout(800); },
    alerts: async () => { await openSettingsPart(page, "me"); await openSettingsRow(page, "alerts"); await tid("alerts-here").waitFor({ timeout: 8000 }); await self.settled(); return tid("alerts-here").getAttribute("data-state"); },
    settled: async () => { await page.waitForFunction(() => document.querySelector('[data-testid="alerts-here"]')?.getAttribute("data-state") !== "checking", null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300); },
    device: () => page.evaluate(() => localStorage.getItem("scrbrd:device-id")),
    asked: () => page.evaluate(() => /** @type {any} */ (window).__asked),
    address: () => page.evaluate(() => localStorage.getItem("walk:push-address")),
    push: async (/** @type {any} */ m) => { await cdp.send("ServiceWorker.deliverPushMessage", { origin: WEB, registrationId: regs[WEB + SCOPE], data: typeof m === "string" ? m : JSON.stringify(m) }); await page.waitForTimeout(1500); },
    lock: () => page.evaluate(async (scope) => { const r = (await navigator.serviceWorker.getRegistrations()).find((x) => x.scope.endsWith(scope)); return r ? (await r.getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, data: n.data })) : []; }, SCOPE),
    scopes: () => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => `${new URL(r.scope).pathname} ${new URL((r.active ?? r.waiting ?? r.installing)?.scriptURL ?? "http://x/none").pathname}`).sort()),
  };
  return self;
}
const seenBy = async (/** @type {string} */ id, /** @type {string} */ email) =>
  (await q(`select 1 from notification_read r join app_user u on u.id = r.person_id where r.notification_id = $1 and u.email = $2`, [id, email])).length === 1;
/** Nothing read under 12px, nothing tapped under 44px, no sideways scroll, inside `region`. */
async function floors(/** @type {import("playwright-core").Page} */ page, /** @type {string} */ region) {
  return page.evaluate((region) => {
    /** @type {string[]} */ const bad = [];
    const root = document.querySelector(region);
    if (!root) return ["no such region " + region];
    for (const n of [root, ...root.querySelectorAll("*")]) {
      if (n.closest("svg") || n.tagName === "STYLE") continue;
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && (c.textContent ?? "").trim());
      if (own && cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.fontSize) < 12) bad.push(`${n.tagName} ${cs.fontSize}`);
      if (/^(BUTTON|SELECT|TEXTAREA|INPUT)$/.test(n.tagName)) { const r = n.getBoundingClientRect(); if (r.height && (r.height < 43.5 || r.width < 43.5)) bad.push(`${n.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`); }
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) bad.push("sideways scroll");
    return bad;
  }, region);
}
const SCORER = "scorer@example.invalid", PARENT = "parent@example.invalid";
/** Every fixed word a lock screen may hold. */
const plain = (/** @type {any[]} */ l) => l.every((n) => n.title === "SCRBRD" && ["You have a new notice.", "You have a notice that needs you now."].includes(n.body));

try {
  ok("the API with alerts on is up", await up(API));

  group("1. Switched on (390, light)");
  const a = await phone();
  await a.open(); await a.signIn(SCORER);
  ok("signed in, nothing is asked and Firebase is not spoken to", (await a.asked()) === 0 && a.google.tokens === 0 && a.google.installs === 0);
  ok("Settings says Off, with a switch", (await a.alerts()) === "off" && await a.tid("alerts-here-switch").getAttribute("aria-checked") === "false");
  ok("...and still nothing asked", (await a.asked()) === 0 && a.google.tokens === 0);
  ok("the floors", (await floors(a.page, '[data-testid="alerts-here"]')).length === 0, await floors(a.page, '[data-testid="alerts-here"]'));
  const device = /** @type {string} */ (await a.device());
  await a.tid("alerts-here-switch").click(); await a.page.waitForTimeout(2500); await a.settled();
  ok("one tap: asked once, and Settings says On", (await a.asked()) === 1 && await a.tid("alerts-here").getAttribute("data-state") === "on", await a.tid("alerts-here").innerText());
  let r = await rows(device);
  ok("the server holds this phone, for him", r.length === 1 && r[0].email === SCORER && r[0].retired_reason === null, r);
  ok("his list names it", await a.tid("alerts-device").filter({ hasText: "(this one)" }).count() === 1);
  ok("each worker has a scope of its own", (await a.scopes()).join() === `/ /sw.js,${SCOPE} /firebase-messaging-sw.js`, await a.scopes());

  group("2. Every open registers again");
  const first = r[0];
  await a.open(); await a.page.reload({ waitUntil: "networkidle" });
  await a.page.evaluate(() => /** @type {any} */ (window).__asked = 0);
  // The token lived in memory: he signs in again, which is what opening the app is.
  if (!(await a.page.locator("#login-email").count())) await a.tid("demo-banner-signin").click();
  await a.signIn(SCORER);
  await a.page.waitForTimeout(1500);
  r = await rows(device);
  ok("the same row, seen again, and nothing asked", r.length === 1 && r[0].id === first.id && +r[0].last_seen_at > +first.last_seen_at && (await a.asked()) === 0, r);
  ok("the two workers are as they were", (await a.scopes()).length === 2, await a.scopes());

  group("3. The bar");
  const n1 = await notice("Kit list for Saturday");
  await a.push(message(n1));
  ok("the app open: one bar, and no system notification", await a.tid("push-bar").count() === 1 && (await a.lock()).length === 0, await a.lock());
  ok("...announced, saying New notice and nothing of it", /^New notice/.test(await a.tid("push-live").innerText()) && !/Kit list/.test(await a.tid("push-live").innerText()) && await a.tid("push-live").getAttribute("role") === "status");
  ok("...clear of the dock, inside the floors", (await floors(a.page, '[data-testid="push-bar"]')).length === 0
     && await a.page.evaluate(() => (document.querySelector('[data-testid="push-bar"]')?.getBoundingClientRect().bottom ?? 1e9) <= (document.querySelector('[data-testid="mnav"]')?.getBoundingClientRect().top ?? 0)), await floors(a.page, '[data-testid="push-bar"]'));
  await a.push({ from: "1", ...buildRecall(n1) });
  ok("a recall takes it away, and shows nothing", await a.tid("push-bar").count() === 0 && (await a.lock()).length === 0);
  await a.push(message(n1));
  await a.tid("push-bar-open").click(); await afterReads(a.page, 1200);
  ok("Open goes to that notice, opened", await a.tid("os-main").getAttribute("data-page") === "notifications"
     && await a.page.locator(`[data-notice-id="${n1}"] [aria-expanded="true"]`).count() === 1, a.page.url());
  ok("...read, the id gone from the address, and the bar with it", (await seenBy(n1, SCORER)) && !/notice=/.test(a.page.url()) && await a.tid("push-bar").count() === 0, a.page.url());
  const n2 = await notice("Nets on Tuesday");
  await a.push(message(n2)); await a.tid("push-bar-open").click(); await afterReads(a.page, 1200);
  ok("...and again from Notices itself, for one that has just arrived", await a.page.locator(`[data-notice-id="${n2}"] [aria-expanded="true"]`).count() === 1);
  await a.push(message(await notice("Bus times")));
  await a.tid("push-bar-dismiss").click();
  ok("Dismiss is the end of it", await a.tid("push-bar").count() === 0);

  group("4. The app closed");
  await a.page.goto(`${WEB}/recover.html`);
  const n3 = await notice("Colours on Friday"), n4 = await notice("Lightning: come off now", "high");
  await a.push(message(n3)); await a.push(message(n3));
  ok("one notification for one notice, sent twice", (await a.lock()).length === 1 && plain(await a.lock()), await a.lock());
  await a.push(message(n4, "high"));
  ok("an urgent one says so, and is its own", (await a.lock()).length === 2 && (await a.lock()).some((n) => n.tag === n4 && /needs you now/.test(n.body)));
  await a.push({ ...message(n3), notification: { title: "R Pillay", body: "R Pillay has a knee injury", icon: "https://elsewhere.invalid/r.png" }, data: { notificationId: n3, child: "R Pillay" } });
  ok("other words, sent in their place, are never shown", (await a.lock()).length === 2 && plain(await a.lock()) && !/Pillay|knee/.test(JSON.stringify(await a.lock())), await a.lock());
  await a.push({ from: "1", ...buildRecall(n4) });
  ok("a recall closes that one alone", (await a.lock()).map((n) => n.tag).join() === n3, await a.lock());
  await a.push("not a message");
  ok("a message it cannot read is the plain words", (await a.lock()).length === 2 && plain(await a.lock()));
  const n3b = await a.lock();
  ok("the notification keeps the notice's id and nothing else", JSON.stringify(n3b.find((n) => n.tag === n3)?.data) === JSON.stringify({ notificationId: n3 }), n3b);
  // The tap's own address (the worker's placeOf, held by apps/web/test/push.test.mjs), opened as the browser would open it.
  await a.open(`/app?notice=${n3}`);
  ok("opened cold, it says Sign in to read this, and shows no demonstration", await a.page.locator("#login-email").count() === 1 && (await a.tid("login-to-read").innerText().catch(() => "")) === "Sign in to read this." && await a.tid("demo-banner").count() === 0);
  await a.signIn(SCORER);
  ok("...and then goes there", await a.page.locator(`[data-notice-id="${n3}"] [aria-expanded="true"]`).count() === 1 && await seenBy(n3, SCORER), a.page.url());
  await a.open("/app?notice=99999999-9999-4999-8999-999999999999"); await a.signIn(SCORER);
  ok("a notice that is not his says one sentence", (await a.tid("notice-pushed-gone").innerText().catch(() => "")) === "This notice is no longer available.");
  await a.open("/app?notice=https://elsewhere.invalid/"); await a.signIn(SCORER).catch(() => {});
  ok("an address that names no notice goes nowhere but the app", new URL(a.page.url()).origin === WEB && await a.tid("notice-pushed-gone").count() === 0, a.page.url());

  group("5. The pad");
  await padOpensOn("77777777-0000-0000-0000-000000000002");   // the pad opens 30 minutes before the match (db/253)
  await a.page.locator("nav button", { hasText: /Matches/ }).first().click({ timeout: 6000 }); await afterReads(a.page, 1500);
  await a.page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(x.textContent || "")); b?.click(); });
  await afterReads(a.page, 2500);
  const onPad = () => a.page.locator(".scorer-shell").count().then((n) => n === 1);
  ok("the pad is up", await onPad());
  const n5 = await notice("Tea at four");
  await a.push(message(n5));
  ok("a push shows nothing over it, in the app or on the phone", await a.tid("push-bar").count() === 0 && (await a.lock()).every((n) => n.tag !== n5), await a.lock());
  await a.ctx.setOffline(true);
  await a.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
  await a.page.waitForTimeout(3000);
  ok("alerts on, no signal, reloaded: the pad opens", await onPad(), (await a.page.locator("body").innerText()).slice(0, 200));
  ok("...served by the app's own worker", await a.page.evaluate(() => /\/sw\.js$/.test(navigator.serviceWorker.controller?.scriptURL ?? "")));
  await a.push(message(await notice("Umpires changed")));
  ok("...and a push still shows nothing over it, signed out as it is", await a.tid("push-bar").count() === 0 && (await a.lock()).filter((n) => n.tag !== "scrbrd" && n.tag !== n3).length === 0, await a.lock());
  await a.ctx.setOffline(false);
  await a.ctx.close();

  group("5b. The bar waits for the pad to close");
  const w = await phone();
  await w.open(); await w.signIn(SCORER); await w.alerts();
  await w.tid("alerts-here-switch").click(); await w.page.waitForTimeout(2500);
  await w.page.locator("nav button", { hasText: /Matches/ }).first().click({ timeout: 6000 }); await afterReads(w.page, 1500);
  await w.page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(x.textContent || "")); b?.click(); });
  await afterReads(w.page, 2500);
  const n6 = await notice("Rollers out early");
  await w.push(message(n6));
  ok("nothing while it is up", await w.page.locator(".scorer-shell").count() === 1 && await w.tid("push-bar").count() === 0 && (await w.lock()).length === 0);
  await w.page.keyboard.press("Escape"); await w.page.waitForTimeout(500);   // the toss sheet, over the pad's bar
  await w.tid("exit-scorer").first().click({ timeout: 4000 });
  await afterReads(w.page, 1000);
  ok("the bar, once it closes", await w.page.locator(".scorer-shell").count() === 0 && await w.tid("push-bar").count() === 1, (await w.page.locator("body").innerText()).slice(0, 200));

  group("6. Signed out");
  const shared = /** @type {string} */ (await w.device());
  ok("before: registered, with an address", !!(await w.address()) && (await rows(shared)).filter((x) => !x.retired_reason).length === 1);
  /** @type {string[]} */ const told = [];
  w.page.on("request", (r) => { if (r.url() === `${API}/api/auth/sign-out` && r.method() === "POST") told.push(r.headers().authorization ?? ""); });
  await w.signOut();
  ok("the server is told, as him", told.length === 1 && told[0].startsWith("Bearer "), told);
  ok("the phone has no push address and no push worker, and keeps the offline app's", (await w.address()) === null && (await w.scopes()).join() === "/ /sw.js", await w.scopes());
  const tokens = w.google.tokens;
  await w.signIn(PARENT); await w.page.waitForTimeout(1200);
  ok("the parent who signs in next on it is registered for nothing", (await rows(shared)).every((x) => x.email === SCORER) && w.google.tokens === tokens && (await w.address()) === null, await rows(shared));
  ok("...and Settings tells her Off", (await w.alerts()) === "off");
  await w.signOut(); await w.signIn(SCORER); await w.page.waitForTimeout(2500);
  ok("he signs in again: his choice stands, and nothing is asked", (await rows(shared)).filter((x) => !x.retired_reason && x.email === SCORER).length === 1, await rows(shared));
  // His session runs out (a reload) and somebody else signs in: his registration goes from the phone.
  await w.page.reload({ waitUntil: "networkidle" });
  if (!(await w.page.locator("#login-email").count())) await w.tid("demo-banner-signin").click();
  await w.signIn(PARENT); await w.page.waitForTimeout(1200);
  ok("a session that ran out, then somebody else: his address goes from the phone", (await w.address()) === null && (await w.scopes()).join() === "/ /sw.js", await w.scopes());

  await w.signOut(); await w.signIn(SCORER); await w.page.waitForTimeout(2500);
  await w.ctx.setOffline(true); await w.signOut();
  ok("signed out with no signal: the phone gives its address up all the same", (await w.address()) === null && (await w.scopes()).join() === "/ /sw.js", await w.scopes());
  await w.ctx.setOffline(false);
  await w.signIn(PARENT); await w.alerts();
  await w.tid("alerts-here-switch").click(); await w.page.waitForTimeout(2500); await w.settled();
  ok("she presses the switch: this phone is hers", await w.tid("alerts-here").getAttribute("data-state") === "on" && (await rows(shared))[0].email === PARENT && !(await rows(shared))[0].retired_reason, await rows(shared));
  await w.signOut(); await w.signIn(SCORER); await w.page.waitForTimeout(1500);
  ok("...and no longer his: he is not registered again until he presses it", (await w.address()) === null && (await w.alerts()) === "off");

  group("6b. The parent, at 1366 in dark");
  const p = await phone({ viewport: DESK, scheme: "dark" });
  await p.open(); await p.signIn(PARENT); await p.alerts();
  await p.tid("alerts-here-switch").click(); await p.page.waitForTimeout(2500); await p.settled();
  ok("On, inside the floors", await p.tid("alerts-here").getAttribute("data-state") === "on" && (await floors(p.page, '[data-testid="alerts-here"]')).length === 0, await floors(p.page, '[data-testid="alerts-here"]'));
  // Email, beside them (db/214): her address is the one the office typed.
  const words = () => p.tid("email-here-words").innerText();
  ok("Email: her address is shown, to confirm, and there is no switch", (await words()).includes(PARENT) && await p.tid("email-here-send").count() === 1 && await p.tid("email-here-switch").count() === 0, await words());
  ok("...inside the floors, at 1366 in dark", (await floors(p.page, '[data-testid="email-here"]')).length === 0);
  const back = async (/** @type {any} */ x) => { await x.open(); if (!(await x.page.locator("#login-email").count())) await x.tid("demo-banner-signin").click(); await x.signIn(PARENT); };   // the token lived in memory
  await back(p); await p.tid("email-ask").waitFor({ timeout: 8000 });
  ok("Home asks too, inside the floors", (await p.tid("email-ask-words").innerText()).includes(PARENT) && (await floors(p.page, '[data-testid="email-ask"]')).length === 0, await floors(p.page, '[data-testid="email-ask"]'));
  await p.tid("email-ask-later").click();
  ok("Not now: gone", await p.tid("email-ask").count() === 0);
  await back(p); await p.page.waitForTimeout(800);
  ok("...and not asked again on this one", await p.tid("family-home").count() === 1 && await p.tid("email-ask").count() === 0);
  const e = await phone({ scheme: "light" });
  await e.open(); await e.signIn(PARENT); await e.tid("email-ask").waitFor({ timeout: 8000 });
  ok("her phone asks for itself, inside the floors at 390", (await floors(e.page, '[data-testid="email-ask"]')).length === 0, await floors(e.page, '[data-testid="email-ask"]'));
  await e.tid("email-ask-send").click(); await e.tid("email-ask-said").waitFor({ timeout: 8000 });
  ok("nobody took the email: said, and she can try again", /didn't go/.test(await e.tid("email-ask-said").innerText()) && await e.tid("email-ask-send").isEnabled());
  await new Promise((r) => post.listen(POST_PORT, "127.0.0.1", () => r(null)));
  await e.tid("email-ask-send").click(); await e.tid("email-ask-send").waitFor({ state: "detached", timeout: 8000 });
  ok("sent: said, to that address, with nothing left to press", /We've sent a link to/.test(await e.tid("email-ask-words").innerText()) && mail.length === 1 && mail[0].To === PARENT, mail.map((m) => m.Subject));
  await e.alerts();
  ok("Settings says so too, inside the floors at 390 in light", /We've sent a link to/.test(await e.tid("email-here-words").innerText()) && (await floors(e.page, '[data-testid="email-here"]')).length === 0);
  const link = /Confirm this address:\n(\S+)/.exec(mail[0].TextBody)?.[1].replace(WEB, API) ?? "";
  const l = await e.ctx.newPage(); await l.goto(link);
  ok("the link opens a page with one button, inside the floors", await l.locator("button").count() === 1 && (await floors(l, "main")).length === 0, await floors(l, "main"));
  await l.locator("button").click(); await l.getByText("Address confirmed").waitFor({ timeout: 8000 }); await l.close();
  await e.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await e.page.waitForFunction(() => document.querySelector('[data-testid="email-here"]')?.getAttribute("data-state") === "on", null, { timeout: 8000 });
  ok("back in the app it is on, at her address", (await e.tid("email-here-words").innerText()).includes(PARENT) && await e.tid("email-here-send").count() === 0);
  await back(e); await e.page.waitForTimeout(800);
  ok("...and Home asks nothing", await e.tid("family-home").count() === 1 && await e.tid("email-ask").count() === 0);
  ok("no page error on her phone", e.errors.length === 0, e.errors); await e.ctx.close();
  await p.page.setViewportSize(PHONE); await back(p); await p.alerts();
  ok("...inside the floors, at 390 in dark", (await floors(p.page, '[data-testid="email-here"]')).length === 0, await floors(p.page, '[data-testid="email-here"]'));
  await p.tid("email-here-switch").click(); await p.page.waitForFunction(() => document.querySelector('[data-testid="email-here"]')?.getAttribute("data-state") === "off");
  ok("...off by one tap, and kept", /You have stopped emails/.test(await words()) && (await q(`select stopped_at from email_person where person_id = (select id from app_user where email = $1)`, [PARENT]))[0]?.stopped_at !== null, await words());
  await p.page.setViewportSize(DESK);
  const n7 = await notice("Gates open at eight");
  await p.push(message(n7));
  ok("the bar, inside the floors", await p.tid("push-bar").count() === 1 && (await floors(p.page, '[data-testid="push-bar"]')).length === 0);
  await p.tid("push-bar-open").click(); await afterReads(p.page, 1200);
  ok("Open goes to her Notices, on that one", await p.tid("family-notices").count() === 1 && await seenBy(n7, PARENT) && await p.tid("notice-pushed-gone").count() === 0 && !/notice=/.test(p.page.url()), p.page.url());

  group("7. Signed out from another phone");
  const hers = /** @type {string} */ (await p.device());
  await q(`update device_push_token set retired_at = now(), retired_reason = 'signed_out' where device_id = $1 and retired_at is null`, [hers]);
  await p.page.reload({ waitUntil: "networkidle" });
  if (!(await p.page.locator("#login-email").count())) await p.tid("demo-banner-signin").click();
  await p.signIn(PARENT); await p.page.waitForTimeout(1500);
  ok("opening the app does not bring it back", (await rows(hers)).every((x) => x.retired_reason === "signed_out") && (await p.address()) === null, await rows(hers));
  ok("...and Settings says Off", (await p.alerts()) === "off");
  await p.tid("alerts-here-switch").click(); await p.page.waitForTimeout(2500); await p.settled();
  await p.tid("alerts-here-switch").click(); await p.page.waitForTimeout(1500); await p.settled();
  ok("on, then off by the switch: retired, and no address", await p.tid("alerts-here").getAttribute("data-state") === "off" && (await rows(hers)).every((x) => x.retired_reason) && (await p.address()) === null, await rows(hers));

  group("8. Each reason");
  const b = await phone({ grant: false, denied: true });
  await b.open(); await b.signIn(SCORER);
  ok("blocked: said, how to allow it, and nothing to tap", (await b.alerts()) === "blocked" && await b.tid("alerts-here-switch").count() === 0 && /set Notifications to Allow/.test(await b.tid("alerts-here-words").innerText()));
  const s = await phone({ iphone: "safari" });
  await s.open(); await s.signIn(SCORER);
  ok("an iPhone in Safari: the three steps, no switch, nothing asked of Firebase", (await s.alerts()) === "ios_browser" && await s.tid("alerts-here-steps").locator("li").count() === 3 && await s.tid("alerts-here-switch").count() === 0 && s.google.tokens === 0);
  ok("...inside the floors", (await floors(s.page, '[data-testid="alerts-here"]')).length === 0);
  const h = await phone({ iphone: "home" });
  await h.open(); await h.signIn(SCORER);
  ok("opened from the Home Screen: the switch", (await h.alerts()) === "off");
  await h.tid("alerts-here-switch").click(); await h.page.waitForTimeout(2500); await h.settled();
  ok("...which works", await h.tid("alerts-here").getAttribute("data-state") === "on", await h.tid("alerts-here").innerText());
  await h.push(message(n7));
  ok("with the app open there, the bar, and nothing left on the phone", await h.tid("push-bar").count() === 1 && (await h.lock()).length === 0, await h.lock());
  apis.push(serve(OFF_PORT, ""));
  ok("the API with alerts off is up", await up(API_OFF));
  for (const iphone of /** @type {const} */ ([null, "safari"])) {
    const o = await phone({ api: API_OFF, iphone });
    await o.open(); await o.signIn(SCORER);
    ok(`the server is not sending (${iphone ?? "Android"}): said, and nothing to tap or to do`, (await o.alerts()) === "not_yet" && await o.tid("alerts-here-switch").count() === 0 && await o.tid("alerts-here-steps").count() === 0
       && /SCRBRD has not switched them on yet/.test(await o.tid("alerts-here-words").innerText()), await o.tid("alerts-here").innerText());
    ok("...nor is Email there, on a server with no key", await o.tid("email-here").count() === 0);
    ok("...no page error", o.errors.length === 0, o.errors);
    await o.ctx.close();
  }
  for (const [name, x] of /** @type {[string, any][]} */ ([["the scorer's phone", a], ["the shared phone", w], ["the parent's", p], ["the blocked one", b], ["Safari", s], ["the Home Screen app", h]]))
    ok(`no page error on ${name}`, x.errors.length === 0, x.errors);
} catch (/** @type {any} */ e) { fail++; console.log("  ✗ the walk stopped:", e?.stack?.slice(0, 700)); }
finally {
  await q(`update device_push_token set retired_at = now(), retired_reason = 'signed_out' where token like $1 and retired_at is null`, [`walk-token-${WEB_PORT}-%`]).catch(() => {});
  for (const t of ["email_link", "email_confirmed", "email_person"]) await q(`delete from ${t}`).catch(() => {});
  post.close();
  await browser.close(); web.close(); await pool.end();
  for (const x of apis) x.kill();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-800));
console.log(`\nALERTS ON A PHONE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
