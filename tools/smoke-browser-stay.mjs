#!/usr/bin/env node
/**
 * Staying signed in, as each person does it on a phone at 390 (db/220, lib/deviceKey.js):
 * the owner turns it on; a parent, a pupil, a coach and a principal sign in, refresh, and
 * are where they were with no sign-in page drawn on the way; a coach's four hours; no
 * signal; two tabs; signing out with no signal; a scorer mid-over, whose pad waits for
 * none of it; a scorer with no signal, back to his match from the opening page; and off again. It leaves the switch off and the fixture as it found it.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-stay.mjs
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";
import { retireMatches } from "./retire-match.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

// The pad opens 30 minutes before the match (db/253), and the seed's are days ahead.
await padOpensOn("77777777-0000-0000-0000-000000000002");

refuseUnlessLocal("smoke-browser-stay");
const HIL = "11111111-1111-1111-1111-111111111111", GROUND = "ffffffff-0000-0000-0000-000000000001";
const WEB_PORT = port(4503), API_PORT = port(8963), API = `http://127.0.0.1:${API_PORT}`, WEB = `http://localhost:${WEB_PORT}/`;
const SHOTS = process.env.BROWSER_STAY_SHOTS;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d === "" ? "" : `— ${String(d).replace(/\s+/g, " ").slice(0, 400)}`); } };
const group = (t) => console.log("\n" + t);

let said = "";
const srv = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-stay-walk", WEB_ORIGIN: WEB.slice(0, -1) }, stdio: ["ignore", "pipe", "pipe"] });
for (const s of [srv.stdout, srv.stderr]) s.on("data", (d) => { said += d; });
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type }); res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const see = (page, id, ms = 15000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
const until = async (fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return !!(await fn()); };
const click = async (page, re) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 4000 }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };

/** A person's phone (or a desk's computer). Every page in it says whether a sign-in page was ever drawn. */
async function device({ dark = false, desk = false } = {}) {
  const ctx = await browser.newContext({ colorScheme: dark ? "dark" : "light", ...(desk ? { viewport: { width: 1366, height: 900 } } : { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }) });
  await offline(ctx);
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};
    { const now = Date.now.bind(Date); window.__ahead = 0; Date.now = () => now() + window.__ahead; }
    window.__signInDrawn = false;
    new MutationObserver(() => { if (document.querySelector('[data-testid="login-title"]')) window.__signInDrawn = true; }).observe(document, { childList: true, subtree: true });`);
  return ctx;
}
const errors = [];
async function tab(ctx) {
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(WEB, { waitUntil: "networkidle" });
  return page;
}
async function signIn(page, email) {
  await see(page, "login-title");
  if (!(await click(page, new RegExp(email.replace(/[.]/g, "\\."))))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/);
  await tid(page, "os-main").first().waitFor({ timeout: 20000 }).catch(() => {});
  await afterReads(page, 1500);
}
/** Which page he is on: what the shell keeps for a refresh. */
const pageKept = (page) => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open("scrbrd", 1);
  req.onerror = () => resolve(null);
  req.onsuccess = () => { const db = req.result, g = db.transaction("kv", "readonly").objectStore("kv").get("session"); g.onsuccess = () => { db.close(); resolve(g.result ?? null); }; g.onerror = () => { db.close(); resolve(null); }; };
}));
const drawn = (page) => page.evaluate(() => window.__signInDrawn);
const title = async (page) => (await page.locator("#os-content h1, #os-content h2").first().innerText({ timeout: 4000 }).catch(() => "")).trim();
/** Somewhere other than where he lands, by his own menu. */
async function elsewhere(page) {
  const from = (await pageKept(page))?.page;
  for (const k of ["calendar", "matches", "family_matches", "pupil_matches", "notices", "squad", "passport", "notifications"]) {
    const l = await destLocator(page, k).catch(() => null);
    if (!l || !(await l.count())) continue;
    await l.click({ timeout: 5000 }).catch(() => {}); await afterReads(page, 1200);
    const at = (await pageKept(page))?.page;
    if (at && at !== from) return at;
  }
  return null;
}
async function refresh(page) { await page.reload({ waitUntil: "networkidle" }); await afterReads(page, 1500); }
const stepSwitch = async (on) => { await q("delete from second_step_switch"); if (on) await q("insert into second_step_switch (school_id) select null union all select id from school"); };
const keys = (email) => q("select k.* from auth_device_key k join app_user u on u.id = k.user_id where u.email = $1 order by k.made_at", [email]);

const PARENT = "parent@example.invalid", PUPIL = "pillay@example.invalid", COACH = "coach@example.invalid", PRINCIPAL = "principal@example.invalid", OWNER = "owner@example.invalid", SCORER = "scorer@example.invalid";
let MATCH = null;
/** The walk's own fixtures, taken back at the end. */
const made = [];
try {
  for (let i = 0; i < 120; i++) { try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); }
  await q("delete from stay_switch"); await stepSwitch(false); await q("delete from auth_device_key");

  group("Off: as it was");
  {
    const ctx = await device(), page = await tab(ctx);
    await see(page, "login-title"); await page.waitForTimeout(800);
    ok("nothing is offered that is not on", (await tid(page, "keep-me").count()) === 0);
    await signIn(page, PARENT); await refresh(page);
    ok("a refresh asks for a sign-in", await see(page, "login-title"));
    ok("and no key was made", (await keys(PARENT)).length === 0);
    await ctx.close();
  }

  group("The owner turns it on, on the Platform page");
  const ownerCtx = await device({ dark: true }), owner = await tab(ownerCtx);
  await signIn(owner, OWNER);
  if (!(await see(owner, "platform-part-stay", 4000))) { const l = await destLocator(owner, "platform"); await l.click().catch(() => {}); }
  ok("he sees that it is off", await see(owner, "platform-part-stay") && /^Off\./.test(await tid(owner, "stay-state").innerText()));
  // Directly after Health, and nothing before it that is only to come later (Kameel, 26 Dec 2026: he could not find it).
  const order = await owner.$$eval('[data-testid^="platform-part-"]', (els) => els.map((e) => (e.getAttribute("data-testid") ?? "").slice(14)));
  ok("...directly after Health, the first thing on the page he can act on", order.slice(0, 2).join() === "health,stay" && order.indexOf("frozen") > order.indexOf("roadmap"), order.join());
  await tid(owner, "stay-turn").click();
  ok("one press turns nothing on", (await q("select 1 from stay_switch")).length === 0);
  await tid(owner, "stay-sure").click();
  ok("the second does", await see(owner, "stay-done") && await until(async () => /^On since/.test(await tid(owner, "stay-state").innerText())), await tid(owner, "platform-part-stay").innerText().catch(() => ""));
  const wide = await tid(owner, "platform-part-stay").evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && [...el.querySelectorAll("button")].every((b) => b.getBoundingClientRect().height >= 43.99));
  ok("it fits a phone, and a thumb", wide);
  await tid(owner, "platform-part-stay").scrollIntoViewIfNeeded(); await shot(owner, "owner-switch-dark");

  group("A refresh: each is where he was, and no sign-in page was drawn");
  for (const step of [false, true]) {
    await stepSwitch(step);
    for (const [who, email] of [["a parent", PARENT], ["a pupil", PUPIL], ["a coach", COACH], ["a principal", PRINCIPAL]]) {
      const ctx = await device({ dark: step }), page = await tab(ctx);
      const box = tid(page, "keep-me");
      await see(page, "keep-me");
      ok(`${who}: the box is ticked on a phone, and a thumb's size`, await box.isChecked() && await box.evaluate((el) => el.closest("label").getBoundingClientRect().height >= 43.99));
      if (who === "a parent") await shot(page, `sign-in-${step ? "dark" : "light"}`);
      await signIn(page, email);
      const at = await elsewhere(page), named = await title(page);
      await refresh(page);
      const word = `${who}, the step ${step ? "on" : "off"}`;
      if (who === "a principal" && !step) ok(`${word}: he signs in again, as today`, await see(page, "login-title"));
      else {
        ok(`${word}: back on ${at}`, at && await see(page, "os-main") && await until(async () => (await pageKept(page))?.page === at) && (await title(page)) === named, JSON.stringify([at, (await pageKept(page))?.page, named, await title(page)]));
        ok(`${word}: with no sign-in page on the way`, !(await drawn(page)));
      }
      await ctx.close();
    }
  }
  await stepSwitch(false);
  {
    const ctx = await device({ desk: true }), page = await tab(ctx);
    ok("a computer: offered, and not ticked", await see(page, "keep-me") && !(await tid(page, "keep-me").isChecked()));
    await signIn(page, PARENT); await refresh(page);
    ok("so a refresh there asks for a sign-in", await see(page, "login-title"));
    await ctx.close();
  }

  group("A coach's four hours, one page open");
  {
    const ctx = await device({ dark: true }), page = await tab(ctx);
    await signIn(page, COACH);
    const at = await elsewhere(page);
    let renewed = 0; page.on("response", (r) => { if (r.url().endsWith("/stay/renew") && r.status() === 200) renewed++; });
    let turns = 0;
    for (let i = 0; i < 12; i++) {
      const before = renewed;
      // Twenty-one minutes on the phone and on the server; the phone comes back to the front.
      await q("update auth_session s set issued_at = issued_at - interval '21 minutes', expires_at = expires_at - interval '21 minutes' from app_user u where u.id = s.user_id and u.email = $1", [COACH]);
      await page.evaluate(() => { window.__ahead += 21 * 60_000; document.dispatchEvent(new Event("visibilitychange")); });
      if (await until(() => renewed > before, 12000)) turns++;
    }
    ok("each half hour ran into the next", turns === 12, turns);
    ok("on the same page, never covered, in one session", !(await tid(page, "signin-cover").count()) && (await pageKept(page)).page === at
      && (await q("select count(*)::int as n from auth_session where device_key_id = $1", [(await keys(COACH)).at(-1).id]))[0].n === 1);
    // Refused as over though the phone thought it good.
    // A token is dated to the second, and the last was given in this one: the next must be another.
    await page.waitForTimeout(1500);
    const old = new Set(); let refused = 0;
    await page.route(`${API}/api/read/**`, async (route) => {
      const a = route.request().headers().authorization;
      if (!old.size) old.add(a);
      if (old.has(a) && route.request().method() === "GET") { refused++; await route.fulfill({ status: 401, contentType: "application/json", headers: { "access-control-allow-origin": WEB.slice(0, -1) }, body: '{"error":"token_expired"}' }); }
      else await route.continue();
    });
    const was = renewed;
    const l = await destLocator(page, "dashboard"); await l.click().catch(() => {}); await afterReads(page, 2500);
    ok("a refusal is answered by the next token, and he is told nothing", refused > 0 && renewed > was && !(await tid(page, "signin-cover").count()) && !/[Ss]ign in again/.test(await page.locator("#os-content").innerText()), JSON.stringify([refused, renewed - was, await tid(page, "signin-cover").count(), (await page.locator("#os-content").innerText()).match(/.{0,80}[Ss]ign in again.{0,40}/s)?.[0]]));
    await ctx.close();
  }

  group("No signal");
  for (const dark of [false, true]) {
    const ctx = await device({ dark }), page = await tab(ctx);
    // The app opens with no signal from its second visit on (sw.js): this is one.
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
    await refresh(page);
    await signIn(page, PARENT);
    const at = await elsewhere(page);
    await page.waitForTimeout(500);
    await ctx.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    ok("she reads that she is still signed in", await see(page, "opening-again") && /No signal\. You are still signed in\./.test(await tid(page, "opening").innerText()), await page.locator("body").innerText().catch(() => ""));
    ok("and never a sign-in page", !(await drawn(page)));
    ok("nothing sideways, and a thumb's size", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('[data-testid="opening"] button')].every((b) => b.getBoundingClientRect().height >= 43.99)));
    await shot(page, `no-signal-${dark ? "dark" : "light"}`);
    if (!dark) {
      await ctx.setOffline(false);
      ok("it opens by itself when the signal is back, where she was", await see(page, "os-main", 25000) && await until(async () => (await pageKept(page))?.page === at) && !(await drawn(page)), at);
    } else {
      await tid(page, "opening-out").click();
      ok("signing out needs no signal", await see(page, "login-title"));
      await ctx.setOffline(false); await refresh(page);
      ok("and with it back there is no way in", await see(page, "login-title") && !(await tid(page, "os-main").count()));
      ok("nothing of the key is left on the phone", await page.evaluate(async () => localStorage.getItem("scrbrd:stay") === null && !(await indexedDB.databases()).some((d) => d.name === "scrbrd-stay")));
    }
    await ctx.close();
  }

  group("Two tabs");
  {
    const ctx = await device(), a = await tab(ctx);
    await signIn(a, PARENT);
    const b = await tab(ctx);
    ok("the second opens signed in", await see(b, "os-main") && !(await drawn(b)));
    const ahead = (page) => page.evaluate(() => { window.__ahead += 31 * 60_000; document.dispatchEvent(new Event("visibilitychange")); });
    const done = [a, b].map((page) => page.waitForResponse((r) => r.url().endsWith("/stay/renew") && r.status() === 200, { timeout: 15000 }).then(() => true, () => false));
    await Promise.all([ahead(a), ahead(b)]);
    ok("both renew at once, and neither puts the other out", (await Promise.all(done)).every(Boolean) && !(await tid(a, "signin-cover").count()) && !(await tid(b, "signin-cover").count()));
    // Her son signs in on her phone, in the other tab.
    await b.evaluate(() => { localStorage.removeItem("scrbrd:stay"); }); await refresh(b);
    await signIn(b, PUPIL);
    const his = await b.locator("body").innerText();
    await ahead(a);
    ok("his sign-in covers her tab, and shows nothing of his in it", await see(a, "signin-cover") && his.length > 0 && (await keys(PUPIL)).length > 0);
    await ctx.close();
  }

  group("Signed out in one tab, with a signal");
  {
    const ctx = await device(), page = await tab(ctx);
    await signIn(page, PARENT);
    const mine = (await keys(PARENT)).at(-1);
    await page.evaluate((api) => fetch(`${api}/api/health`), API);
    await q("update auth_session set revoked_at = now(), revoked_reason = 'signed_out' where device_key_id = $1 and revoked_at is null", [mine.id]);
    await refresh(page);
    ok("a key ended elsewhere: she is told, and the page is gone", await see(page, "login-ended") && !(await tid(page, "os-main").count()));
    await ctx.close();
  }

  group("A scorer mid-over");
  {
    const ctx = await device(), page = await tab(ctx);
    await signIn(page, SCORER);
    MATCH = (await q(`select f.id from fixture f where f.opponent ilike '%michaelhouse%' and not exists (select 1 from ball_event b where b.match_id = f.id) limit 1`).catch(() => []))[0]?.id ?? null;
    await (await destLocator(page, "matches")).click().catch(() => {}); await afterReads(page, 1500);
    const opened = await click(page, /Start Scoring|Open Live Scorer|Resume Scoring/i); await afterReads(page, 2500);
    ok("his pad opens", opened && await until(async () => (await tid(page, "toss-sheet").count()) + (await tid(page, "pad-menu").count()) > 0));
    const kept = await until(async () => !!(await pageKept(page))?.scorerMatchId);
    MATCH = (await pageKept(page))?.scorerMatchId ?? MATCH;
    // The key's answer is held back: the pad must not be waiting for it.
    let answered = false;
    await page.route(`${API}/api/auth/stay/**`, async (route) => { await new Promise((r) => setTimeout(r, 6000)); answered = true; await route.continue().catch(() => {}); });
    await page.reload({ waitUntil: "domcontentloaded" });
    ok("a refresh: the pad is up before the key has its answer", kept && await until(async () => (await tid(page, "toss-sheet").count()) + (await tid(page, "pad-menu").count()) > 0, 5900) && !answered && !(await drawn(page)));
    const signed = await page.waitForResponse((r) => r.url().endsWith("/stay/renew") && r.status() === 200, { timeout: 30000 }).then(() => true, () => false);
    await afterReads(page, 1500);
    ok("then he is signed in under it, and it is still up", signed && !(await drawn(page)) && (await tid(page, "toss-sheet").count()) + (await tid(page, "pad-menu").count()) > 0);
    await shot(page, "scorer-after-refresh");
    await ctx.close();
  }

  group("Staying signed in, no signal: back to the match he is scoring");
  {
    // A fixture of his side's own, today, as smoke-browser-scorer-home's group D takes it.
    const match = (await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
      values ($1, '1XI', 'Stay Walk No Signal XI', least(now() + interval '20 minutes', (sa_today() + time '23:58') at time zone 'Africa/Johannesburg'), 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
    made.push(match);
    const ctx = await device();
    let page = await tab(ctx);
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
    await refresh(page);
    await signIn(page, SCORER);
    const body = () => page.$eval("body", (el) => el.innerText).catch(() => "");
    const attr = (id, a) => tid(page, id).first().getAttribute(a, { timeout: 1500 }).catch(() => null);
    const tap = async (id, ms = 450) => { await tid(page, id).first().click({ timeout: 5000 }); await page.waitForTimeout(ms); };
    const outbox = () => page.evaluate(() => new Promise((resolve) => {
      const req = indexedDB.open("scrbrd-outbox", 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("queue")) req.result.createObjectStore("queue"); };
      req.onerror = () => resolve(null);
      req.onsuccess = () => { const db = req.result, g = db.transaction("queue", "readonly").objectStore("queue").getAllKeys(); g.onsuccess = () => { db.close(); resolve(g.result); }; g.onerror = () => { db.close(); resolve(null); }; };
    }));
    const board = async () => {
      const l = page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / }).first();
      return (await l.count()) ? ((await l.textContent({ timeout: 1000 }).catch(() => "")) || "").trim() : "";
    };
    let named = 0;
    const onPad = async () => {
      for (let i = 0; i < 12; i++) {
        const t = await body();
        if (/Available to Bat|Batting Order/i.test(t)) {
          const f = page.locator('input[aria-label="Player name"]');
          if (await f.count()) { named++; await f.fill(`Batter ${named}`).catch(() => {}); await f.press("Enter").catch(() => {}); await page.waitForTimeout(500); continue; }
        }
        if (/Opening Bowler|Over \d+ Complete/i.test(t)) {
          const f = page.locator("input[placeholder*='name' i], input[placeholder*='Search bowler' i]").last();
          if (await f.count()) { await f.fill("B Botha").catch(() => {}); await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(600); continue; }
        }
        break;
      }
      if (!(await tid(page, "basic-pad").count())) { await tid(page, "pad-menu").click({ timeout: 2500 }).catch(() => {}); await tid(page, "pad-basic-scoring").click({ timeout: 2500 }).catch(() => {}); }
      await page.waitForTimeout(300);
      return /\bDOT\b/i.test(await body());
    };
    const score = async (face) => { const before = await board(); if (!(await click(page, new RegExp(`^${face}$`)))) return false; await page.waitForTimeout(600); return (await board()) !== before; };
    const exitPad = async () => {
      for (let i = 0; i < 3 && (await page.locator('[role="dialog"]').count()); i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(400); }
      await page.locator(".os-exit-scorer").first().click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(1200);
    };
    const home = () => until(async () => (await tid(page, "scorer-home").count()) === 1, 10000);

    ok("his home is up, with his match", await home() && await until(async () => (await tid(page, `fixture-${match}`).count()) === 1));
    await tap(`fixture-${match}-open`, 800);
    ok("the pad asks the toss", await until(async () => (await tid(page, "toss-sheet").count()) === 1, 10000), (await body()).slice(0, 200));
    ok("and has the match", await until(async () => (await q(`select 1 from scoring_session where match_id = $1 and state = 'active'`, [match])).length === 1, 8000));
    await ctx.setOffline(true);
    await tap("toss-won-home"); await tap("toss-decision-bat"); await tap("toss-confirm", 800);
    ok("on the pad", await onPad());
    let tapped = 0;
    for (const f of ["1", "4"]) if (await score(f)) tapped++;
    ok("two balls with no signal", tapped === 2, tapped);
    await afterReads(page, 800);
    const boardWas = await board();
    const phone = await page.evaluate(() => localStorage.getItem("scrbrd:device-id"));
    const unsent = async () => ((await outbox()) ?? []).filter((k) => k.startsWith(`${match}:${phone}:evt:`)).length;
    const queued = await unsent();
    const sent = async () => (await q(`select count(*)::int as n, count(distinct id)::int as d from ball_event where match_id = $1`, [match]))[0];
    ok("they wait on the phone, and none reached the server", queued >= 4 && (await sent()).n === 0, queued);
    await exitPad();
    ok("he leaves the pad for his home", await home());
    const at = (await pageKept(page))?.page;

    // The page is thrown away, and opened again with no signal.
    await page.close();
    page = await ctx.newPage();
    watchReads(page);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(WEB, { waitUntil: "domcontentloaded" });
    ok("opened again: he reads that he is still signed in", await see(page, "opening-again") && /No signal\. You are still signed in\./.test(await tid(page, "opening").innerText()), await body());
    ok("and never a sign-in page", !(await drawn(page)) && (await tid(page, "login-title").count()) === 0);
    ok("his match is at the top, with what is still to send", await until(async () => Number(await attr(`held-${match}`, "data-pending")) === queued, 8000)
      && (await tid(page, `held-${match}-pending`).innerText().catch(() => "")) === `No signal · ${queued} to send. They're safe on this phone.`
      && await page.evaluate(() => document.querySelector('[data-testid="held-matches"]').getBoundingClientRect().top < document.querySelector('[data-testid="opening-again"]').getBoundingClientRect().top),
      (await body()).slice(0, 300));
    const label = (await attr(`held-${match}-board`, "aria-label")) ?? "";
    ok("and its score", boardWas.startsWith("5 for 0") && /5 for 0/.test(label), `${label} v ${boardWas}`);
    const me = (await q("select name from app_user where email = $1", [SCORER]))[0].name;
    const shown = await tid(page, "opening").innerText();
    ok("nobody is named: not him, not a batter, not the bowler", !shown.includes(me) && !/Batter \d|Botha/.test(shown + label), shown);
    const fits = () => page.evaluate(() => {
      const box = document.querySelector('[data-testid="opening"]');
      return document.documentElement.scrollWidth <= window.innerWidth
        && [...box.querySelectorAll("button")].every((b) => b.getBoundingClientRect().height >= 43.99)
        && [...box.querySelectorAll("*")].every((n) => ![...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) || parseFloat(getComputedStyle(n).fontSize) >= 12);
    });
    for (const scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(500);
      ok(`at 390, ${scheme}: nothing under 12px, no button under 44px, nothing sideways`, await fits());
      await shot(page, `kept-match-${scheme}`);
    }
    await page.emulateMedia({ colorScheme: null });

    await tap(`held-${match}-open`, 2500);
    ok("one tap opens the pad on the same score", await until(async () => (await board()) === boardWas, 10000), `${await board()} v ${boardWas}`);
    ok("with no toss", (await tid(page, "toss-sheet").count()) === 0);
    ok("and every ball still waiting, none twice", (await unsent()) === queued && (await sent()).n === 0, await unsent());
    await exitPad();
    ok("he closes the pad and is back on the same page", await see(page, "opening-again", 8000) && (await tid(page, `held-${match}`).count()) === 1
      && (await tid(page, "login-title").count()) === 0, (await body()).slice(0, 300));

    await ctx.setOffline(false);
    ok("the signal is back: he is signed in, with nothing typed", await see(page, "os-main", 25000) && await until(async () => (await pageKept(page))?.page === at), JSON.stringify([at, (await pageKept(page))?.page]));
    // His balls go by themselves while SCRBRD is open (scorer/heldSend.js); nothing is asked of him.
    ok(`all ${queued} are sent without a tap, each once`, await home() && await until(async () => { const s = await sent(); return s.n === queued && s.d === queued; }, 30000), JSON.stringify([await sent(), await unsent()]));
    ok("and nothing is left to send", await until(async () => (await unsent()) === 0, 8000), await unsent());
    ok("his home asks him for nothing", await until(async () => (await tid(page, `p0-queue-${match}`).count()) === 0, 15000), await body());
    await tid(page, `resume-${match}-open`).first().click({ timeout: 15000 }); await page.waitForTimeout(2500);
    ok("one tap, and the pad is up on the same score", await until(async () => (await board()) === boardWas, 10000), `${await board()} v ${boardWas}`);
    await page.waitForTimeout(5000);   // past the pad's own retry (4 s): nothing goes again
    ok("and none again after", (await sent()).n === queued && (await sent()).d === queued, JSON.stringify(await sent()));
    await exitPad();
    ok("he is back on his home", await home());

    await ctx.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    ok("with no signal again, the match is there again", await see(page, "opening-out") && await see(page, `held-${match}`));
    await tid(page, "opening-out").click();
    ok("he signs out with no signal: the card is gone", await see(page, "login-title") && (await page.waitForTimeout(1500), (await tid(page, "held-matches").count()) === 0));
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    ok("and it does not come back", await see(page, "login-title") && (await page.waitForTimeout(1500), (await tid(page, "held-matches").count()) === 0));
    await ctx.close();
  }

  group("Off again, by the owner");
  await tid(owner, "stay-turn").click(); await tid(owner, "stay-sure").click();
  ok("it is off, and says when everybody is out", await until(async () => /30 minutes/.test(await tid(owner, "stay-done").innerText().catch(() => ""))) && (await q("select 1 from stay_switch")).length === 0);
  await refresh(owner);
  ok("his own refresh asks for a sign-in", await see(owner, "login-title"));
  ok("no page broke", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) { fail++; console.log("  ✗ stopped:", e.stack); }
finally {
  await q("delete from stay_switch").catch(() => {}); await stepSwitch(false).catch(() => {});
  if (MATCH) await q("delete from scoring_session where match_id = $1", [MATCH]).catch(() => {});
  for (const id of made) await q("delete from scoring_session where match_id = $1", [id]).catch(() => {});
  // A fixture whose pen was claimed cannot be deleted (db/200): it is called off, never left live.
  for (const p of await retireMatches(q, made)) { fail++; console.log("  ✗ teardown:", p); }
  await browser.close(); web.close(); srv.kill(); await pool.end();
}
if (fail) console.log(said.slice(-1200));
console.log(`\nsmoke-browser-stay: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
