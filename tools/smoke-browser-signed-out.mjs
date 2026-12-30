#!/usr/bin/env node
/**
 * A sign-in that ends (lib/standing.js, shell/SignInCover.jsx), in a browser.
 *
 * A refresh as a parent, a coach and the office is the sign-in page, never the
 * demonstration. The time runs out over a half-typed form: the same person
 * signs in on the cover, finds it, and sends it; anybody else never sees it.
 * Ended from another phone, the page goes at once. No signal, "too many" and a
 * server error end nothing. The pad scores through every one of them and the
 * server ends with every ball. Demo is Demo only when it is pressed.
 *
 * Time runs out for real: the walk re-signs the page's token with an hour gone
 * from it, and the server refuses it by name.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-signed-out.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

// The pad opens 30 minutes before the match (db/253), and the seed's are days ahead.
await padOpensOn("77777777-0000-0000-0000-000000000002");

refuseUnlessLocal("smoke-browser-signed-out");
const WEB_PORT = port(4511), API_PORT = port(8961);
const API = `http://127.0.0.1:${API_PORT}`, HOME = `http://localhost:${WEB_PORT}/app`;
const SIGNED = "browser-signed-out-walk";
const MATCH = "77777777-0000-0000-0000-000000000002";
const SHOTS = process.env.BROWSER_SIGNED_OUT_SHOTS;
const DEBUG = false;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  \u2717", n, d !== "" ? `\u2014 ${String(d).replace(/\s+/g, " ").slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: SIGNED, WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "ignore", "ignore"],
});
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

// One page at a time, so that the pad's helpers (browser-pad-resume's) read as they do there.
/** @type {any} */ let ctx, page;
let errors = [], named = 0;
/** What the network does: `old`, tokens given before then are an hour old; `answer`, every request with a token gets it. */
let net = { old: 0, answer: null };
const b64 = (x) => Buffer.from(x).toString("base64url");
function aged(auth) {
  const [h, p] = auth.slice(7).split(".");
  const c = JSON.parse(Buffer.from(p, "base64url").toString());
  if (c.iat * 1000 >= net.old) return auth;
  const q = b64(JSON.stringify({ ...c, iat: c.iat - 3600, exp: c.exp - 3600 }));
  return `Bearer ${h}.${q}.${createHmac("sha256", SIGNED).update(`${h}.${q}`).digest("base64url")}`;
}
async function open(viewport = { width: 390, height: 844 }, colorScheme = "light") {
  await ctx?.close();
  net = { old: 0, answer: null };
  ctx = await browser.newContext({ viewport, colorScheme });
  await offline(ctx);
  await ctx.route(`${API}/**`, async (route) => {
    const headers = route.request().headers(), auth = headers.authorization ?? "";
    if (!auth.startsWith("Bearer ")) return route.fallback();
    if (net.answer) return route.fulfill({ status: net.answer.status, headers: { "access-control-allow-origin": `http://localhost:${WEB_PORT}`, "content-type": "application/json" }, body: JSON.stringify({ error: net.answer.error }) });
    return route.continue({ headers: { ...headers, authorization: aged(auth) } });
  });
  page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(HOME, { waitUntil: "networkidle" });
}
/** Every token given until now has run out. The next one is given a second later, so the two are told apart. */
const timeUp = async () => { await page.waitForTimeout(1100); net.old = Math.floor(Date.now() / 1000) * 1000; await page.waitForTimeout(100); };
const signIn = async (email) => {
  await page.fill("#login-email", email); await click(/^Sign In$/); await afterReads(page, 1500);
};
/** What a person who refreshes sees: the sign-in page, and no made-up people. */
const onSignIn = async () => (await see("login-title")) && !(await tid("os-main").count()) && !(await tid("demo-banner").count());
const see = (id, ms = 8000) => tid(id).first().waitFor({ timeout: ms }).then(() => true, () => false);
const gone = (id, ms = 8000) => tid(id).first().waitFor({ state: "detached", timeout: ms }).then(() => true, () => false);
const words = async (id) => ((await tid(id).first().innerText({ timeout: 3000 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${n}.png`) }); };
/** A concern begun and not sent: the longest thing a person types here. */
async function halfTyped(typed) {
  await click(/^\s*Raise a concern/);
  if (await see("sg-raise")) await tap("sg-raise");
  if (!(await see("sg-account"))) return false;
  for (const id of ["sg-about-child", "sg-nature-bullying", "sg-certainty-suspicion", "sg-how-told"]) await tap(id);
  const child = page.locator("#sg-child"); if (await child.count()) await child.selectOption({ index: 1 }).catch(() => {});
  await page.fill("#sg-account", typed);
  return true;
}
const typedNow = () => page.locator("#sg-account").inputValue({ timeout: 2000 }).catch(() => "");
/** Nothing under the cover can be seen or reached; and what is on it is big enough to read and to tap. */
const coverHolds = () => page.evaluate(() => {
  const cover = document.querySelector('[data-testid="signin-cover"]') ?? document.createElement("div"), root = document.getElementById("root");
  const small = [...cover.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).length;
  return { shut: root.inert && getComputedStyle(root).visibility === "hidden", inside: cover.contains(document.activeElement), small,
    wide: cover.scrollWidth > cover.clientWidth, box: JSON.stringify(cover.getBoundingClientRect()), name: document.getElementById(cover.getAttribute("aria-labelledby") ?? "")?.innerText };
});
const serverBalls = async () => (await dbq("select idempotency_key from ball_event where match_id = $1", [MATCH])).length;
const everywhere = async (email) => {
  const j = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "another-phone" }) })).json();
  return (await fetch(`${API}/api/auth/sign-out-everywhere`, { method: "POST", headers: { authorization: `Bearer ${j.token}` } })).status;
};
const text = () => page.$eval("body", (el) => el.innerText).catch(() => "");
const tid = (id) => page.locator(`[data-testid="${id}"]`);
const click = async (re, ms = 3000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
const tap = async (id, ms = 4000) => {
  const l = tid(id).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(350);
  return true;
};
const board = async () => {
  const l = page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / }).first();
  if (!(await l.count())) return "";
  return ((await l.textContent({ timeout: 1000 }).catch(() => "")) || "").trim();
};
const until = async (fn, ms = 15000, step = 400) => {
  for (let t = 0; t < ms; t += step) { if (await fn()) return true; await page.waitForTimeout(step); }
  return !!(await fn());
};
const clearBlockers = async () => {
  for (let i = 0; i < 12; i++) {
    const body = await text();
    if (/Available to Bat|Batting Order/i.test(body)) {
      const pick = page.locator("button:not([disabled])", { hasText: /^\s*\d+\s*\n?\s*[A-Z]/ }).first();
      if (await pick.count()) { try { await pick.click({ timeout: 1500 }); } catch {} await page.waitForTimeout(500); continue; }
      const nameField = page.locator('input[aria-label="Player name"]');
      if (await nameField.count()) {
        try { named++; await nameField.fill(`Batter ${named}`); await nameField.press("Enter"); } catch { /* next pass */ }
        await page.waitForTimeout(500);
        continue;
      }
    }
    if (/Opening Bowler|Over \d+ Complete/i.test(body)) {
      const field = page.locator("input[placeholder*='name' i], input[placeholder*='Search bowler' i]").last();
      if (await field.count()) {
        try {
          await field.fill(named % 2 ? "A Nel" : "B Botha");
          await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 1500 });
        } catch { /* next pass */ }
        await page.waitForTimeout(600);
        continue;
      }
    }
    return;
  }
};
const basicPad = async () => {
  if (!(await page.locator('[data-testid="basic-pad"]').count())) {
    await page.locator('[data-testid="pad-menu"]').click({ timeout: 2500 }).catch(() => {});
    await page.locator('[data-testid="pad-basic-scoring"]').click({ timeout: 2500 }).catch(() => {});
  }
};
const onPad = async () => {
  const fix = tid("scoring-blocked-fix");
  if (await fix.count()) { await fix.first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(500); }
  await clearBlockers();
  await basicPad();
  await page.waitForTimeout(300);
  return /\bDOT\b/i.test(await text());
};
/** Tap one run value on the one-tap pad; true when the board moved. */
const score = async (face) => {
  await clearBlockers();
  await basicPad();
  const before = await board();
  if (!(await click(new RegExp(`^${face}$`), 2500))) {
    if (DEBUG) console.log(`[debug] no "${face}" key; buttons:`, JSON.stringify(await page.$$eval("button", (bs) => bs.map((b) => b.innerText.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 40))));
    return false;
  }
  await page.waitForTimeout(600);
  return (await board()) !== before;
};
const openFixture = async () => {
  await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
  await afterReads(page, 1200);
  const opened = await page.evaluate(() => {
    const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
    for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
      let card = b;
      while (card.parentElement && card.getAttribute("role") !== "listitem" && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
      if (/Michaelhouse/i.test(card.textContent || "")) { b.click(); return true; }
    }
    return false;
  });
  await afterReads(page, 2500);
  return opened;
};


const PARENT = "parent@example.invalid", COACH = "coach@example.invalid", OFFICE = "registrar@example.invalid", SCORER = "scorer@example.invalid";
const TYPED = "He was left at the ground after nets on Tuesday.";

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  group("A. A refresh is the sign-in page, never the demonstration");
  for (const [who, email] of [["a parent", PARENT], ["a coach", COACH], ["the office", OFFICE]]) {
    await open(); await signIn(email);
    ok(`${who} is in`, await see("os-main"));
    await page.reload({ waitUntil: "networkidle" }); await page.waitForTimeout(600);
    ok(`${who}: a refresh asks for a sign-in, with no made-up people`, await onSignIn(), (await text()).slice(0, 200));
    const kept = await page.evaluate(() => localStorage.getItem("scrbrd:used"));
    ok(`${who}: the phone remembers a real person used it, and nothing about who`, kept === "real", kept);
  }

  group("B. The time runs out over a half-typed form");
  for (const [size, theme] of [[{ width: 390, height: 844 }, "light"], [{ width: 1366, height: 900 }, "dark"]]) {
    const at = `${size.width} ${theme}`;
    await open(size, theme); await signIn(PARENT);
    ok(`${at}: a form is half typed`, await halfTyped(TYPED), (await text()).slice(0, 300));
    const before = await dbq("select count(*)::int n from safeguarding_concern");
    await timeUp(); await tap("sg-send");
    ok(`${at}: the sign-in covers the page`, await see("signin-cover"), (await text()).slice(0, 200));
    ok(`${at}: in its words`, /Sign in to carry on/.test(await words("signin-cover")) && /What you typed is still here/.test(await words("signin-cover")), await words("signin-cover"));
    const c = await coverHolds();
    ok(`${at}: nothing under it is seen or reached, focus is in it, 12px, no sideways scroll`, c.shut && c.inside && !c.small && !c.wide && /carry on/.test(c.name ?? ""), JSON.stringify(c));
    await shot(`cover-${size.width}-${theme}`);
    await signIn(PARENT);
    ok(`${at}: the same person: it lifts and her typing is there`, await gone("signin-cover") && (await typedNow()) === TYPED, await typedNow());
    ok(`${at}: the save that did not go was not made`, (await dbq("select count(*)::int n from safeguarding_concern"))[0].n === before[0].n);
    await tap("sg-send"); await afterReads(page, 1500);
    ok(`${at}: she sends it, once`, (await dbq("select count(*)::int n from safeguarding_concern"))[0].n === before[0].n + 1, (await text()).slice(0, 500));
  }
  await open(); await signIn(PARENT); await halfTyped(TYPED); await timeUp(); await tap("sg-send"); await see("signin-cover");
  await signIn(COACH);
  ok("anybody else: the page is thrown away, and hers is nowhere in it", await gone("signin-cover") && !(await typedNow()) && !(await page.content()).includes(TYPED) && await see("os-main"), (await text()).slice(0, 200));
  await page.reload({ waitUntil: "networkidle" });
  ok("...nor after a refresh", await onSignIn() && !(await page.content()).includes(TYPED));

  group("C. Ended from another phone");
  await open(); await signIn(PARENT); await halfTyped(TYPED);
  ok("signed out everywhere, on another phone", (await everywhere(PARENT)) === 200);
  await tap("sg-send"); await page.waitForTimeout(800);
  ok("the page is cleared at once", await onSignIn() && !(await page.content()).includes(TYPED), (await text()).slice(0, 200));
  ok("in the words for every reason", (await words("login-ended")) === "You were signed out. Sign in again.", await words("login-ended"));
  await shot("ended"); await signIn(PARENT);
  ok("and she signs in again", await see("os-main"));

  group("D. No signal is not a sign-out");
  await halfTyped(TYPED);
  await ctx.setOffline(true); await tap("sg-send"); await page.waitForTimeout(800);
  ok("a save with no signal says so", /Not saved: no signal\. What you typed is still here\./.test(await words("signal-line")) && (await typedNow()) === TYPED, await words("signal-line"));
  ok("...where she can see it, however far down the page she is", await tid("signal-line").evaluate((e) => { const b = e.getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight; }));
  await shot("no-signal"); await ctx.setOffline(false); await page.waitForTimeout(300); await tap("signal-again"); await page.waitForTimeout(800);
  ok("back: the line goes, she is still in, her typing is there", (await words("signal-line")) === "" && (await typedNow()) === TYPED && !(await tid("signin-cover").count()), await words("signal-line"));
  for (const answer of [{ status: 429, error: "rate_limited" }, { status: 500, error: "internal" }, { status: 503, error: "busy" }]) {
    net.answer = answer; await tap("sg-send"); await page.waitForTimeout(500);
    ok(`${answer.status} ends nothing`, (await typedNow()) === TYPED && !(await tid("signin-cover").count()) && !(await tid("login-title").count()));
  }
  net.answer = null;
  await ctx.setOffline(true); await ctx.unrouteAll({ behavior: "ignoreErrors" }); await ctx.setOffline(false);
  await page.route(`${API}/**`, (r) => r.abort("internetdisconnected"));
  await page.reload({ waitUntil: "domcontentloaded" });
  ok("a refresh with no signal says no signal, and offers no made-up people", await see("login-no-signal", 20000) && !(await tid("login-demo").count()) && !(await tid("demo-banner").count()), (await text()).slice(0, 300));
  await page.unroute(`${API}/**`); await tap("login-try-again"); await page.waitForTimeout(1500);
  ok("Try again finds it", !(await tid("login-no-signal").count()));

  group("E. The pad waits for none of it");
  await open(); await signIn(SCORER);
  ok("the fixture opens", await openFixture());
  await until(async () => (await tid("toss-sheet").count()) === 1, 8000);
  await tap("toss-won-home"); await tap("toss-decision-bat"); await tap("toss-confirm"); await afterReads(page, 800);
  ok("the scorer is on the pad", await onPad());
  let balls = 0;
  const ball = async (what) => { const was = await board(); const went = await score("1"); if (went) balls++; ok(`${what}: a ball goes on the board`, went && !(await tid("signin-cover").count()), `${was} / ${await board()}`); };
  await ball("signed in");   // five in all: an over would ask for another bowler
  const events = async () => (await dbq("select count(*)::int n from ball_event where match_id = $1 and event_type = 'delivery'", [MATCH]).catch(() => [{ n: -1 }]))[0].n;
  await timeUp(); await ball("the time run out");
  await page.reload({ waitUntil: "networkidle" }); await page.waitForTimeout(1500);
  ok("a refresh: the pad comes back from the phone, not a sign-in", await onPad(), (await text()).slice(0, 200));
  await ball("after a refresh");
  await ctx.setOffline(true); await ball("no signal"); await ctx.setOffline(false); await page.waitForTimeout(1500);
  const keyed = await dbq("select count(*)::int n from pad_credential where match_id = $1 and revoked_at is null", [MATCH]).catch(() => null);
  if (keyed) ok("its key still stands: nothing above signed it out", keyed[0].n >= 1, JSON.stringify(keyed));
  await everywhere(SCORER); await ball("ended from another phone");
  const line = await board();
  ok("every ball is on the board", new RegExp(`^.*\\b${balls} for 0`).test(line), `${balls}: ${line}`);
  await tap("exit-scorer"); await page.waitForTimeout(600);
  if (!(await tid("login-title").count())) { await click(/Sign in/); await page.waitForTimeout(600); }
  ok("closed, it is the sign-in page with the way back to scoring", await see("login-back-to-pad") && !(await tid("demo-banner").count()), (await text()).slice(0, 300));
  await tap("login-back-to-pad");
  ok("which is the pad, as he left it", await until(async () => (await board()) === line, 8000), await board());
  await click(/Sign in/); ok("its own Sign in", await see("login-title"));
  await signIn(SCORER); await until(async () => (await events()) >= balls, 20000);
  ok("signed in again, the server has every ball", (await events()) === balls || (await serverBalls()) >= balls, `${await events()} / ${await serverBalls()} of ${balls}`);

  // A scorer on his own Today whose time runs out, and then no signal to sign in with: the cover has his match on it,
  // and it opens the pad and nothing else. Ended on purpose, or signed out, no sign-in page says a word of it.
  await tap("exit-scorer"); ok("home, signed in", await see("scorer-home"));
  await timeUp(); await page.evaluate(() => window.dispatchEvent(new Event("online")));
  ok("the time runs out on Today: the cover, with his match on it", await see("signin-cover") && await see(`held-${MATCH}`), (await text()).slice(0, 200));
  await ctx.setOffline(true); await tap(`held-${MATCH}-open`);
  ok("no signal: Carry on scoring is the pad, on the same score", await until(async () => (await board()) === line, 8000) && !(await tid("signin-cover").count()), `${await board()} v ${line}`);
  await tap("exit-scorer"); await page.waitForTimeout(600);
  ok("...and closed, it is the sign-in page, not his home", await onSignIn(), (await text()).slice(0, 200));
  await ctx.setOffline(false); await page.reload({ waitUntil: "networkidle" });
  ok("a refresh there keeps the way back", await onSignIn() && await see(`held-${MATCH}`));
  await signIn(SCORER); ok("signed in: his home", await see("scorer-home"));
  await everywhere(SCORER); await page.evaluate(() => window.dispatchEvent(new Event("online")));
  ok("ended from another phone: the sign-in page, and no match on it", await see("login-ended") && (await page.waitForTimeout(1500), !(await tid("held-matches").count())));
  await page.reload({ waitUntil: "networkidle" }); await page.waitForTimeout(1500);
  ok("...nor after a refresh", await onSignIn() && !(await tid("held-matches").count()));

  group("F. Demo, only when it is pressed");
  await ctx.close(); ctx = null;
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await offline(ctx);
  page = await ctx.newPage(); watchReads(page); page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://127.0.0.1:9";`);
  await page.goto(HOME, { waitUntil: "networkidle" });
  ok("where there is no server the demo is offered", await see("login-demo", 15000));
  await tap("login-demo"); ok("pressed, it opens and says it is one", await see("demo-banner")); await page.waitForTimeout(1000);
  await page.reload({ waitUntil: "networkidle" });
  ok("refreshed, still Demo, and it says so", await see("demo-banner"));
  await tap("demo-banner-signin"); ok("and out of it again", await see("login-title"));
  await page.reload({ waitUntil: "networkidle" }); ok("...which a refresh keeps", await onSignIn());

  ok("no page error", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  fail++; console.log("  \u2717 the walk stopped", e?.stack ?? e);
} finally {
  await browser.close().catch(() => {});
  apiProc.kill(); web.close(); await pool.end().catch(() => {});
}
console.log(`\n${"\u2500".repeat(52)}\nBROWSER SIGNED OUT WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
