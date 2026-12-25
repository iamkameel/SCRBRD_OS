#!/usr/bin/env node
/**
 * What analytics sends about the page, from a browser: the screen, never the
 * thing on it (lib/analyticsScrub.js, lib/firebase.js).
 *
 * The app's addresses carry ids — a pupil's record, a side, a match — and
 * gtag's own page_view sends the address whole. So, on a device that said yes:
 *
 *   1. A coach opens a player's address, a match's and a team's, and moves
 *      inside the app (pushState with a query, a hash, Back). Every request
 *      to Google's analytics hosts is caught and aborted, so nothing leaves.
 *      No caught URL or body holds a UUID or any id the walk used, and at
 *      least one page_view was caught for each of the three screens, its
 *      address the screen's placeholder (/app/players/:id), so the walk cannot
 *      pass by sending nothing.
 *   2. On a device that never said yes, the same pages make no analytics
 *      request at all: no gtag, no collection, no Firebase.
 *
 * gtag.js itself is not reachable from a walk (and must not be: a walk sends
 * nothing to Google), so the page is served a stand-in at gtag's address. It
 * reads the dataLayer the Firebase SDK fills, and sends each event the way
 * gtag does: page_location if the page gave one (on the event, by "set", or
 * on the config), else location.href, the raw address; page_referrer else
 * document.referrer; page_title else document.title; a page_view on config
 * unless send_page_view is false; and an automatic event on every history
 * change carrying only what was "set". What it proves is the app's half: that
 * every parameter gtag would fall back to the raw address for is given. GA4's
 * enhanced measurement "page changes based on browser history events" is the
 * stream's own setting and must stay off; no page can switch it.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-analytics-scrub.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(4513);
const API_PORT = port(8613);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";   // R Pillay, Hilton 1XI
const UUID = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i;
/** Google's analytics hosts: what is caught, recorded and aborted. */
const GA = /(^|\.)google-analytics\.com$|^analytics\.google\.com$/;
/** Everything analytics may touch, for "consent off makes none". */
const ANY_ANALYTICS = /google-analytics\.com|analytics\.google\.com|googletagmanager\.com|firebase[a-z]*\.googleapis\.com|firebaseapp\.com/;

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 600)}` : ""); } };
const group = (t) => console.log("\n" + t);

/**
 * The stand-in for gtag.js, served at its address. gtag's precedence for the
 * page's parameters, as documented: the event's own, then "set", then the
 * config's, then the browser's (the raw address, which is the leak).
 */
const GTAG_STAND_IN = `(() => {
  const name = new URL(document.currentScript.src).searchParams.get("l") || "dataLayer";
  const dl = window[name] = window[name] || [];
  let tid = "", cfg = {}, set = {};
  const PAGE = ["page_location", "page_referrer", "page_title", "page_path", "send_to", "update", "send_page_view"];
  const send = (en, own) => {
    const p = { ...cfg, ...set, ...own };
    const q = new URLSearchParams({ v: "2", tid, en,
      dl: p.page_location ?? location.href, dr: p.page_referrer ?? document.referrer, dt: p.page_title ?? document.title });
    if (p.page_path != null) q.set("ep.page_path", String(p.page_path));
    for (const [k, v] of Object.entries(p)) if (!PAGE.includes(k) && v != null && typeof v !== "object") q.set("ep." + k, String(v));
    fetch("https://region1.google-analytics.com/g/collect?" + q, { method: "POST", body: q.toString(), keepalive: true, mode: "no-cors" }).catch(() => {});
  };
  const run = (a) => {
    const [cmd, x, y] = a;
    if (cmd === "config") { tid = x; cfg = { ...cfg, ...(y || {}) }; if ((y || {}).send_page_view !== false) send("page_view", {}); }
    else if (cmd === "set") { if (typeof x === "object") set = { ...set, ...x }; else set[x] = y; }
    else if (cmd === "event") send(x, y || {});
  };
  for (const a of dl.splice(0)) run(a);
  dl.push = (a) => { run(a); return 0; };
  // Automatic events on a change of address carry only what was set (gtag's own engagement events do the same).
  const auto = () => setTimeout(() => send("user_engagement", {}), 0);
  for (const m of ["pushState", "replaceState"]) { const n = history[m]; history[m] = function (...a) { const r = n.apply(this, a); auto(); return r; }; }
  addEventListener("popstate", auto);
})();`;

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-analytics-scrub-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

/**
 * A context kept off the internet, with Google's hosts answered here: the
 * analytics hosts caught and aborted, gtag's address the stand-in, Firebase's
 * config and installation answered locally. Every third-party request is
 * recorded with its body.
 */
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  /** @type {{ url: string, body: string, host: string }[]} */
  const third = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return;
    third.push({ url: r.url(), body: r.postData() ?? "", host: u.hostname });
  });
  await page.route((u) => GA.test(u.hostname), (route) => route.abort("blockedbyclient"));
  await page.route((u) => u.hostname === "www.googletagmanager.com",
    (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: GTAG_STAND_IN }));
  await page.route((u) => u.hostname === "firebase.googleapis.com", (route) => route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ projectId: "scrbrd-os", appId: "1:705280257618:web:8f5d627b62e3c826c3398b", measurementId: "G-978R0NW98E" }) }));
  await page.route((u) => u.hostname === "firebaseinstallations.googleapis.com", (route) => route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ name: "projects/scrbrd-os/installations/walk", fid: "cWalkInstallFid0000000", refreshToken: "walk",
      authToken: { token: "walk", expiresIn: "604800s" } }) }));
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  return { ctx, page, third, errors };
}
/** This device's analytics preference, as the switch writes it (lib/persist.js, key pref:analytics). */
const consent = (page, on) => page.evaluate((v) => new Promise((resolve, reject) => {
  const r = indexedDB.open("scrbrd", 1);
  r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains("kv")) r.result.createObjectStore("kv"); };
  r.onerror = () => reject(r.error);
  r.onsuccess = () => {
    const t = r.result.transaction("kv", "readwrite");
    t.objectStore("kv").put(v, "pref:analytics");
    t.oncomplete = () => { r.result.close(); resolve(true); };
    t.onerror = () => reject(t.error);
  };
}), on);
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
/** A page load at an address: the sign-in lives in memory, so it is the sign-in page there; signed in again, that address opens. */
async function goSignedIn(page, address, email) {
  await page.goto(`http://localhost:${WEB_PORT}${address}`, { waitUntil: "networkidle" });
  const asked = await tid(page, "login-title").waitFor({ timeout: 10000 }).then(() => true, () => false);
  return asked && signIn(page, email);
}
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  const landed = await page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 }).then(() => true, () => false);
  await afterReads(page, 2000);
  return landed;
}
const pageNow = (page) => tid(page, "os-main").getAttribute("data-page").catch(() => null);
/** The caught collection requests' events: en and dl, from the URL and from the body. */
const events = (third) => third.filter((r) => GA.test(r.host)).flatMap((r) => {
  const u = new URL(r.url);
  const fromBody = r.body ? r.body.split("\n").map((l) => new URLSearchParams(l)) : [];
  return [u.searchParams, ...fromBody].filter((p) => p.get("en")).map((p) => ({ en: p.get("en"), dl: p.get("dl"), dr: p.get("dr"), dt: p.get("dt") }));
});

try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    try { up = (await fetch(`${API}/api/health`).then((x) => x.json()))?.db === "ok"; } catch { /* not up yet */ }
    if (!up) await new Promise((r) => setTimeout(r, 250));
  }
  ok("the API is up before the first sign-in", up);

  const [match] = await q(`select id from match order by starts_at nulls last limit 1`);
  ok("the seed has a match to open", !!match?.id);
  const MATCH = match?.id ?? "00000000-0000-0000-0000-000000000000";
  /** Every id the walk puts in an address, query or hash. */
  const IDS = [HIL, PILLAY, MATCH];

  group("1. Said yes: analytics sees the screen, never the id");
  {
    const c = await open();
    await c.page.goto(`http://localhost:${WEB_PORT}/app`, { waitUntil: "networkidle" });
    await consent(c.page, true);

    await c.page.goto(`http://localhost:${WEB_PORT}/app/players/${PILLAY}?player=${PILLAY}#read-${PILLAY}`, { waitUntil: "networkidle" });
    ok("the coach signs in at a player's address", await signIn(c.page, "coach@example.invalid"));
    ok("...and the player's page opens", await pageNow(c.page) === "profiles", `${await pageNow(c.page)} at ${c.page.url()}`);
    await afterReads(c.page, 1500);

    ok("a match's address, loaded, asks for the sign-in, and he signs in there", await goSignedIn(c.page, `/app/matches/${MATCH}?since=${MATCH}`, "coach@example.invalid"));
    ok("...and it opens the Match Centre, at its address", await pageNow(c.page) === "matches" && new URL(c.page.url()).pathname === `/app/matches/${MATCH}`, `${await pageNow(c.page)} at ${c.page.url()}`);

    ok("a team's address, loaded, asks for the sign-in, and he signs in there", await goSignedIn(c.page, `/app/teams/${HIL}.1XI`, "coach@example.invalid"));
    await tid(c.page, "team-page").first().waitFor({ timeout: 12000 }).catch(() => {});
    await afterReads(c.page, 2000);
    ok("...and it opens its page, at its address", await pageNow(c.page) === "squad" && await tid(c.page, "team-page").count() > 0 && new URL(c.page.url()).pathname === `/app/teams/${HIL}.1XI`, `${await pageNow(c.page)} at ${c.page.url()}`);

    // Moving inside the app: an address with a query, a hash, and Back. The app's own navigate() is pushState and
    // its event (lib/route.js); views push and replace on their own too.
    await c.page.evaluate(([m, p]) => {
      history.pushState(null, "", `/app/matches/${m}?player=${p}&email=parent@example.invalid`);
      dispatchEvent(new Event("scrbrd:navigate"));
    }, [MATCH, PILLAY]);
    await afterReads(c.page, 1500);
    await c.page.evaluate((p) => { location.hash = `read-${p}`; }, PILLAY);
    await c.page.waitForTimeout(500);
    await c.page.goBack({ waitUntil: "networkidle" }).catch(() => {});
    await afterReads(c.page, 1500);
    await c.page.waitForTimeout(1000);

    const caught = c.third.filter((r) => GA.test(r.host));
    const evs = events(c.third);
    const views = evs.filter((e) => e.en === "page_view");
    ok("analytics ran: requests to Google's analytics hosts were caught (and aborted)", caught.length > 0, `${c.third.length} third-party requests`);
    ok("...at least one page_view among them", views.length > 0, evs.map((e) => e.en).join(","));
    for (const shape of ["/app/players/:id", "/app/matches/:id", "/app/teams/:id"]) {
      ok(`...a page_view for ${shape}`, views.some((e) => e.dl === `http://localhost:${WEB_PORT}${shape}`), views.map((e) => e.dl).join(" | "));
    }
    ok("...and a page_view from inside the app (the pushed address)", views.filter((e) => e.dl?.endsWith("/app/matches/:id")).length >= 2,
       views.map((e) => e.dl).join(" | "));
    ok("...and the automatic events carry the scrubbed address too", evs.some((e) => e.en === "user_engagement")
       && evs.filter((e) => e.en === "user_engagement").every((e) => !UUID.test(e.dl ?? "")), JSON.stringify(evs.filter((e) => e.en === "user_engagement").slice(0, 3)));
    const leaks = c.third.filter((r) => UUID.test(r.url) || UUID.test(r.body) || IDS.some((id) => r.url.includes(id) || r.body.includes(id))
      || /parent@example|%40example/.test(r.url + r.body));
    ok("no request to any third party holds a UUID, an id from the walk, or an email (URL or body)", leaks.length === 0,
       leaks.slice(0, 3).map((r) => `${r.url} ${r.body}`).join(" || "));
    ok("...and the title sent is the app's, never the page's", evs.every((e) => e.dt === "SCRBRD"), [...new Set(evs.map((e) => e.dt))].join(" | "));
    ok("no page error", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  group("2. Never said yes: no analytics request at all");
  {
    const c = await open();
    for (const path of [`/app/players/${PILLAY}`, `/app/matches/${MATCH}`, `/app/teams/${HIL}.1XI`]) {
      await c.page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
      if (path.startsWith("/app/players")) await signIn(c.page, "coach@example.invalid");
      await afterReads(c.page, 1500);
    }
    await c.page.evaluate((m) => { history.pushState(null, "", `/app/matches/${m}`); dispatchEvent(new Event("scrbrd:navigate")); }, MATCH);
    await afterReads(c.page, 1500);
    const any = c.third.filter((r) => ANY_ANALYTICS.test(r.host));
    ok("no request to Google's analytics, gtag or Firebase", any.length === 0, any.slice(0, 3).map((r) => r.url).join(" | "));
    ok("no page error", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw —", e?.stack ?? e);
} finally {
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  web.close();
  // The API this walk started, and only it: asked to stop, then made to, so its port is free for the next run.
  const gone = new Promise((r) => apiProc.once("exit", r));
  apiProc.kill();
  await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
  if (apiProc.exitCode == null && apiProc.signalCode == null) apiProc.kill("SIGKILL");
}

if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").slice(-2000));
console.log(`\n${"─".repeat(52)}\nANALYTICS SCRUB (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
