/**
 * The pad opens 30 minutes before the match, never earlier (Kameel, 30 Dec 2026; db/253), as the scorer meets it on his
 * own phone, 390 wide, from signing in: when it opens in words, the button by itself at the time, a ground with no
 * signal scored from the sides his phone kept, and a phone whose clock runs fast losing nothing.
 *
 *   node tools/run-smoke-api.mjs browser-pad-opens
 *   PAD_OPENS_SHOTS=<folder> keeps the pictures. No clock is moved: the matches' own times are.
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { retireMatches } from "./retire-match.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { watchReads } from "./walk-wait.mjs";
import { pilotOff, pilotOn, recordOn, startPilot } from "./pilot-walk.mjs";

const WEB_PORT = port(5397);
const API_PORT = port(8897);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DEBUG = !!process.env.PAD_OPENS_DEBUG;
const SHOTS = process.env.PAD_OPENS_SHOTS;
const HIL = "11111111-1111-1111-1111-111111111111";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-pad-opens-secret",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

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

refuseUnlessLocal("smoke-browser-pad-opens");
const pool = new pg.Pool({ connectionString: DB });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });
const errors = [];
const made = [];

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const fixture = async (opponent, startsSql) => {
    const id = (await dbq(
      `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
       values ($1, '1XI', $2, ${startsSql}, 'T20', 20, 'scheduled') returning id`, [HIL, opponent]))[0].id;
    made.push(id);
    return id;
  };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await offline(ctx);
  // The last page of the walk has a phone whose clock is 100 minutes fast.
  await ctx.addInitScript(() => {
    const by = Number(localStorage.getItem("walk-clock-fast") ?? 0) * 60e3;
    if (!by) return;
    const Real = Date;
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + by); } static now() { return Real.now() + by; } };
  });
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  /** A tab, and the hands of whoever is at it. */
  const tab = async (on = ctx) => {
    const page = await on.newPage();
    watchReads(page);
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR/.test(m.text())) errors.push(`console.error: ${m.text()}`);
    });
    /** Every request to a match's scoring routes, as "POST /events". */
    const asked = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      const m = r.url().startsWith(API) && u.pathname.match(/^\/api\/(?:matches|pilot)\/([^/]+)\/(events|session\/\w+|toss)$/);
      if (m) asked.push({ match: m[1], what: `${r.method()} /${m[2]}`, pilot: u.pathname.startsWith("/api/pilot/") });
    });
    await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
    const text = () => page.$eval("body", (el) => el.innerText).catch(() => "");
    const tid = (id) => page.locator(`[data-testid="${id}"]`);
    const attr = (id, a) => tid(id).first().getAttribute(a, { timeout: 1500 }).catch(() => null);
    const until = async (fn, ms = 12000, step = 300) => {
      for (let t = 0; t < ms; t += step) { if (await fn()) return true; await page.waitForTimeout(step); }
      return !!(await fn());
    };
    const tap = async (id, ms = 450) => { await tid(id).first().click({ timeout: 20000 }); await page.waitForTimeout(ms); };
    const click = async (re, ms = 3000) => {
      const l = page.locator("button:not([disabled])", { hasText: re }).first();
      if (!(await l.count())) return false;
      try { await l.click({ timeout: ms }); } catch { return false; }
      await page.waitForTimeout(300);
      return true;
    };
    const board = async () => {
      const l = page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / }).first();
      if (!(await l.count())) return "";
      return ((await l.textContent({ timeout: 1000 }).catch(() => "")) || "").trim();
    };
    /** Answer the pad's openers and bowler sheets, then the one-tap pad. */
    let named = 0;
    const onPad = async () => {
      // A toss SCRBRD already had asks for the openers from its button, not a sheet.
      if (!(await page.locator('[role="dialog"]').count()) && await tid("scoring-blocked-fix").count()) await tap("scoring-blocked-fix");
      for (let i = 0; i < 12; i++) {
        const body = await text();
        if (/Available to Bat|Batting Order/i.test(body)) {
          const nameField = page.locator('input[aria-label="Player name"]');
          if (await nameField.count()) { named++; await nameField.fill(`Batter ${named}`).catch(() => {}); await nameField.press("Enter").catch(() => {}); await page.waitForTimeout(500); continue; }
        }
        if (/Opening Bowler|Over \d+ Complete/i.test(body)) {
          const field = page.locator("input[placeholder*='name' i], input[placeholder*='Search bowler' i]").last();
          if (await field.count()) {
            await field.fill(/Over \d+ Complete/i.test(body) ? "A Nel" : "B Botha").catch(() => {});
            await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 1500 }).catch(() => {});
            await page.waitForTimeout(600);
            continue;
          }
        }
        break;
      }
      if (!(await tid("basic-pad").count())) {
        await tid("pad-menu").click({ timeout: 2500 }).catch(() => {});
        await tid("pad-basic-scoring").click({ timeout: 2500 }).catch(() => {});
      }
      await page.waitForTimeout(300);
      return /\bDOT\b/i.test(await text());
    };
    const score = async (face) => {
      const before = await board();
      if (!(await click(new RegExp(`^${face}$`), 2500))) return false;
      await page.waitForTimeout(600);
      return (await board()) !== before;
    };
    const home = () => until(async () => (await tid("scorer-home").count()) === 1, 10000);
    /** Leave the pad for the shell: a sheet that is up (the toss) is closed first, with Escape, as a person would. */
    const exitPad = async () => {
      for (let i = 0; i < 3 && (await page.locator('[role="dialog"]').count()); i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(400); }
      await page.locator(".os-exit-scorer").first().click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(1200);
    };

    const signIn = async (email = "scorer@example.invalid") => {
      if (!(await tid("login-title").count())) await click(/Get Started|Log In/, 5000);
      await until(async () => (await page.locator("#login-email").count()) === 1, 6000);
      await page.locator("#login-email").fill(email);
      await until(async () => !(await page.locator("button", { hasText: /^Sign In$/ }).first().isDisabled().catch(() => true)), 5000);
      await click(/^Sign In$/, 5000);
      await until(async () => (await tid("os-main").count()) === 1, 10000);
    };
    /** Open a fixture's pad from Today, answer the toss if it is asked, and wait for the keys. */
    const openPad = async (id) => {
      const door = async () => { for (const d of [`resume-${id}-open`, `fixture-${id}-open`]) if (await tid(d).count()) return d; return null; };
      await until(async () => (await door()) != null, 10000);
      await tid(await door()).first().click({ timeout: 20000 });
      await until(async () => (await tid("toss-sheet").count()) + (await tid("pad-menu").count()) > 0, 10000);
      await page.waitForTimeout(600);
      if (await tid("toss-sheet").count()) { await tap("toss-won-home"); await tap("toss-decision-bat"); await tap("toss-confirm", 800); }
      return onPad();
    };
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
    const line = (id) => tid(`resume-${id}-pending`).innerText({ timeout: 1500 }).catch(() => "");
    const signOut = async () => { await tap("header-account"); await tap("header-signout"); return until(async () => (await tid("login-title").count()) === 1); };
    return { page, asked, signOut, text, tid, attr, until, tap, click, board, onPad, score, home, exitPad, signIn, openPad, shot, line };
  };

  const { page, tid, until, home, exitPad, score, openPad, signIn, shot, text, tap, click, onPad, signOut } = await tab();
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
  await page.reload({ waitUntil: "networkidle" });

  const marks = async (id) => (await dbq(`select concat_ws('/', (select count(*) from scoring_session where match_id = $1), (select count(*) from match_toss where match_id = $1),
    (select count(*) from ball_event where match_id = $1), (select count(*) from ball_event_quarantine where match_id = $1), (select count(*) from scoring_audit where match_id = $1)) m`, [id]))[0].m;
  const balls = async (id) => (await dbq(`select count(*)::int n from ball_event where match_id = $1 and kind = 'ball'`, [id]))[0].n;
  const startIn = (id, sql) => dbq(`update match set starts_at = now() + interval '${sql}' where id = $1`, [id]);
  const clock = async (id) => (await dbq(`select to_char((starts_at - interval '30 minutes') at time zone 'Africa/Johannesburg', 'HH24:MI') t from match where id = $1`, [id]))[0].t;
  // The words for it: after 22:30 a match two hours off opens tomorrow, and the page says so.
  const opensWords = async (id) => (await dbq(`select case when (starts_at - interval '30 minutes') at time zone 'Africa/Johannesburg' >= date_trunc('day', now() at time zone 'Africa/Johannesburg') + interval '1 day' then 'Opens tomorrow at ' else 'Opens at ' end || to_char((starts_at - interval '30 minutes') at time zone 'Africa/Johannesburg', 'HH24:MI') t from match where id = $1`, [id]))[0].t;
  const kept = () => page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("scrbrd", 1);
    req.onerror = () => resolve(null);
    req.onsuccess = () => { const db = req.result, k = db.transaction("kv", "readonly").objectStore("kv").getAllKeys(); k.onsuccess = () => { db.close(); resolve(k.result.map(String).filter((x) => x.startsWith("kept-side:")).map((x) => x.slice(10))); }; };
  }));
  const both = async (name) => { await shot(`${name}-a`); await page.emulateMedia({ colorScheme: "dark" }); await page.waitForTimeout(400); await shot(`${name}-dark`); await page.emulateMedia({ colorScheme: "light" }); await page.waitForTimeout(400); };

  const SOON = await fixture("Pad Opens Soon XI", "now() + interval '31 minutes'");
  const LATER = await fixture("Pad Opens Later XI", "now() + interval '3 days'");
  const DARK = await fixture("Pad Opens No Signal XI", "now() + interval '20 minutes'");
  const MOVED = await fixture("Pad Opens Moved XI", "now() + interval '29 minutes'");
  const FAST = await fixture("Pad Opens Fast Clock XI", "now() + interval '2 hours'");

  group("A. Before the pad opens: when it does, on every page with a way in, and the server says the same");
  await signIn();
  ok("he signs in and lands on Today", await home());
  ok("his match is there, with when its pad opens and no button", await until(async () => (await tid(`fixture-${SOON}-open-opens`).count()) === 1)
     && (await tid(`fixture-${SOON}-open`).count()) === 0, await text());
  ok("...in South African time", (await tid(`fixture-${SOON}-open-opens`).innerText().catch(() => "")) === (await opensWords(SOON)), await tid(`fixture-${SOON}-open-opens`).innerText().catch(() => ""));
  ok("one 29 minutes away has its button, and no words about when", (await tid(`fixture-${MOVED}-open`).count()) === 1 && (await tid(`fixture-${MOVED}-open-opens`).count()) === 0);
  const later = await tid(`fixture-${LATER}-open-opens`).innerText().catch(() => "");
  ok("one on another day says the day", new RegExp(`^Opens on \\w+day at ${await clock(LATER)}$`).test(later), later);
  await both("1-today");
  const token = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "scorer@example.invalid", deviceId: "walk-pad-opens" }) })).json()).token;
  const post = async (path, body) => { const r = await fetch(`${API}/api/matches/${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const was = await marks(SOON);
  const c = await post(`${SOON}/session/claim`, { device: "walk-pad-opens" });
  ok("a claim sent anyway is refused, with the time", c.body.ok === false && c.body.reason === "pad_not_open" && c.body.opensInMs > 0 && c.body.opensInMs <= 60000 && !!c.body.opensAt, JSON.stringify(c));
  const t = await post(`${SOON}/toss`, { wonBy: "home", decision: "bat" });
  ok("so is a toss", t.status === 409 && t.body.error === "pad_not_open" && !!t.body.opensAt, JSON.stringify(t));
  const e = await post(`${SOON}/events`, { events: [{ idempotencyKey: "walk-pad-opens:1", deviceId: "walk-pad-opens", clientSeq: 1, clientTs: Date.now(), epoch: 1, innings: 0, payload: { kind: "ball", type: "run", value: 1, id: "walk-pad-opens:1" } }] });
  ok("and a ball, which is not set aside either", e.status === 409 && e.body.error === "pad_not_open", JSON.stringify(e));
  ok("nothing at all was written", (await marks(SOON)) === was, await marks(SOON));

  group("B. At the time, the button is there by itself, and the pad opens");
  ok("the words become the button, with nobody touching the phone", await until(async () => (await tid(`fixture-${SOON}-open`).count()) === 1, 75000, 1000));
  await both("2-today-open");
  ok("he opens the pad, answers the toss and has the keys", await openPad(SOON));
  ok("...and a ball reaches the server", (await score("1")) && await until(async () => (await balls(SOON)) === 1, 15000));
  await exitPad();
  await startIn(SOON, "3 hours");
  await page.reload({ waitUntil: "networkidle" });
  if (await tid("login-title").count()) await signIn();
  await until(async () => (await tid(`resume-${SOON}-open`).count()) + (await tid(`now-live-${SOON}-open`).count()) + (await tid(`fixture-${SOON}-open`).count()) > 0);
  const begun = await page.evaluate((id) => ["resume", "now-live", "fixture"].map((d) => `${d}-${id}-open`).find((d) => document.querySelector(`[data-testid="${d}"]`)) ?? null, SOON);
  ok("a match that has begun is never shut: its start moved three hours on, its button is there", !!begun && (await page.locator(`[data-testid$="${SOON}-open-opens"]`).count()) === 0, await text());
  if (begun) await tap(begun);
  ok("...and he goes on scoring it, as the server agrees", await until(async () => (await tid("pad-menu").count()) === 1, 15000) && (await onPad()) && (await score("1")) && await until(async () => (await balls(SOON)) === 2, 15000), await text());
  await exitPad();

  group("B2. Moved to a later time after his page was drawn: the pad stays shut, says when, and opens by itself");
  if (await tid("login-title").count()) await signIn();
  await until(async () => (await tid(`fixture-${MOVED}-open`).count()) === 1);
  await startIn(MOVED, "2 hours");
  const wasMoved = await marks(MOVED);
  await tap(`fixture-${MOVED}-open`);
  ok("the button he still had opens nothing: the page says when", await until(async () => (await tid("pad-opening").getAttribute("data-state").catch(() => "")) === "shut"
     && (await tid("pad-opening-words").innerText()).includes(`${await opensWords(MOVED)}.`), 15000), await text());
  await both("2b-shut");
  ok("...on the flaps, with what is left and what he can do meanwhile", (await tid("pad-opening-flaps").getAttribute("data-time")) === (await clock(MOVED))
     && / to go$/.test(await tid("pad-opening-left").innerText()) && (await tid("pad-opening-practice").count()) === 1
     && (await tid("pad-opening-away-sheet-none").count()) === 1, await text());
  ok("...with nothing asked and nothing written", (await tid("toss-sheet").count()) === 0 && (await marks(MOVED)) === wasMoved, await marks(MOVED));
  await startIn(MOVED, "29 minutes");
  ok("brought forward again, it opens by itself at the toss", await until(async () => (await tid("toss-sheet").count()) === 1, 90000, 1000), await text());
  await exitPad();
  await dbq(`update match set status = 'abandoned' where id = $1`, [MOVED]);

  group("C. No signal at the ground: the app opened again, and the match scored from what the phone kept");
  if (await tid("login-title").count()) await signIn();
  ok("the phone has kept the day's matches, and not the one in three days", await until(async () => { const k = await kept(); return !!k && k.includes(DARK) && k.includes(FAST) && !k.includes(LATER); }, 45000), JSON.stringify(await kept()));
  await ctx.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  ok("opened again with no signal, his match is on the page", await until(async () => (await tid(`kept-${DARK}`).count()) === 1, 15000), await text());
  ok("...and the later one says when", (await tid(`kept-${FAST}-open-opens`).innerText().catch(() => "")).startsWith(await opensWords(FAST)));
  await both("3-no-signal");
  await tap(`kept-${DARK}-open`);
  ok("the pad asks the toss", await until(async () => (await tid("toss-sheet").count()) === 1, 40000));
  await tap("toss-won-home"); await tap("toss-decision-bat"); await tap("toss-confirm", 800);
  ok("...offers his side's boys, and says the sides are the ones saved here", await until(async () => /Sides as of \d\d:\d\d, saved on this phone/.test(await text()), 8000), await text());
  await both("4-saved-sides");
  await onPad();
  ok("he scores", (await score("1")) && (await score("4")));
  ok("none of it has left the phone", (await marks(DARK)) === "0/0/0/0/0", await marks(DARK));
  await exitPad();
  await ctx.setOffline(false);
  await until(async () => (await tid("login-title").count()) === 1 || (await tid("scorer-home").count()) === 1, 15000);
  if (await tid("login-title").count()) await signIn();
  ok("signal back and signed in, both balls are the server's, by themselves", await until(async () => (await balls(DARK)) === 2, 30000), await marks(DARK));

  group("D. A phone 100 minutes fast, with no signal: the server refuses, and every ball is kept until it opens");
  await until(async () => (await kept())?.includes(FAST), 45000);
  await page.evaluate(() => localStorage.setItem("walk-clock-fast", "100"));
  await ctx.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  ok("by the phone's own clock it is open", await until(async () => (await tid(`kept-${FAST}-open`).count()) === 1, 15000), await text());
  await tap(`kept-${FAST}-open`);
  await until(async () => (await tid("toss-sheet").count()) === 1, 40000);
  await tap("toss-won-home"); await tap("toss-decision-bat"); await tap("toss-confirm", 800);
  await onPad();
  ok("he scores two balls", (await score("2")) && (await score("1")));
  await ctx.setOffline(false);
  await click(/Sign in/i, 15000);
  if (await tid("login-title").count()) await signIn().catch(() => {});
  ok("the pad says when it opens, never a code", await until(async () => /Opens at \d\d:\d\d/.test(await text()) && !/pad_not_open/.test(await text()), 30000), await text());
  await both("5-kept-balls");
  ok("nothing was taken, and nothing was set aside", (await marks(FAST)) === "0/0/0/0/0", await marks(FAST));
  await startIn(FAST, "25 minutes");
  ok("the match given its real time, the balls go by themselves", await until(async () => (await balls(FAST)) === 2, 90000, 1000), await marks(FAST));
  ok("...with none refused or set aside", /\/0\/\d+$/.test(await marks(FAST)), await marks(FAST));

  group("E. A Practice Match and a Pilot Match start when he starts them, whatever his fixtures wait for");
  await exitPad();
  await page.evaluate(() => localStorage.removeItem("walk-clock-fast"));
  await page.reload({ waitUntil: "networkidle" });
  if (await tid("login-title").count()) await signIn();
  ok("his next fixture still says when", await until(async () => (await tid(`fixture-${LATER}-open-opens`).count()) === 1), await text());
  await startPilot(page);
  await onPad();
  ok("a Practice Match is scored at once", (await score("1")) && !!(await recordOn(page, "practice")), await text());
  await exitPad();
  await pilotOn(dbq, ["scorer@example.invalid"]);
  await page.reload({ waitUntil: "networkidle" });
  if (await tid("login-title").count()) await signIn();
  await until(async () => (await tid("scorer-start").getAttribute("data-state").catch(() => "")) === "pilot");
  await startPilot(page);
  await onPad();
  ok("so is a Pilot Match", (await score("1")) && !!(await recordOn(page, "pilot")), await text());
  await exitPad();

  group("F. Signed out, the phone keeps nothing of them");
  if (await tid("login-title").count()) await signIn();
  await until(async () => (await kept())?.length > 0, 45000);
  ok("he signs out, and no side is left", (await signOut()) && await until(async () => (await kept())?.length === 0, 5000), JSON.stringify(await kept()));
} catch (e) {
  ok(`the browser walk threw: ${e.message?.slice(0, 200)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
} finally {
  await pilotOff(dbq).catch(() => {});
  for (const p of await retireMatches(dbq, made)) { fail++; console.log("  ✗ teardown:", p); }
  await browser.close();
  web.close();
  api.kill("SIGTERM");
  await pool.end();
}

ok("no application error", errors.length === 0, [...new Set(errors)].slice(0, 3).join(" | "));
if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").split("\n").slice(0, 10).join("\n"));
console.log(`\nBROWSER PAD OPENS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
