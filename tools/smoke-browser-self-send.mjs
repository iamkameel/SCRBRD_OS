#!/usr/bin/env node
/**
 * Balls send themselves (lib/heldSend.js): a scorer at a ground with weak
 * signal, on his own phone at 390, from signing in.
 *
 *   A. He opens his match with signal, loses it, keys an over, closes the pad.
 *      Today counts what waits. The signal returns while he is on Today: with
 *      no tap, the server has every ball, once and in order, and Today says
 *      all are sent. His pen is still his.
 *   B. Two matches wait: both go.
 *   C. Another phone takes the pen while his balls wait: nothing goes, nothing
 *      is asked again and again, and Today names the match, says why, and has
 *      the way into its pad, which says what to do.
 *   D. He signs out with balls waiting: signal or none, nothing goes; nor when
 *      another person signs in on that phone. He signs in again: they go.
 *   E. His pad is open on a match in one tab and he is on Today in another: the
 *      pad sends, and Today's tab neither asks for that pen nor sends.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-self-send.mjs
 *   SELF_SEND_SHOTS=<dir> takes Today in each state.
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
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5300);
const API_PORT = port(8815);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DEBUG = !!process.env.BROWSER_SELF_SEND_DEBUG;
const SHOTS = process.env.SELF_SEND_SHOTS;
const HIL = "11111111-1111-1111-1111-111111111111";
const COACH_ID = "88888888-0000-0000-0000-000000000004";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-self-send-secret",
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

refuseUnlessLocal("smoke-browser-self-send");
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
  const ONE = await fixture("Self Send First XI", "now() + interval '1 hour'");
  const TWO = await fixture("Self Send Second XI", "now() + interval '2 hours'");

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await offline(ctx);
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  /** A tab, and the hands of whoever is at it. */
  const tab = async () => {
    const page = await ctx.newPage();
    watchReads(page);
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR/.test(m.text())) errors.push(`console.error: ${m.text()}`);
    });
    /** Every request to a match's scoring routes, as "POST /events". */
    const asked = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      const m = r.url().startsWith(API) && u.pathname.match(/^\/api\/matches\/([^/]+)\/(events|session\/\w+|toss)$/);
      if (m) asked.push({ match: m[1], what: `${r.method()} /${m[2]}` });
    });
    await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
    const text = () => page.$eval("body", (el) => el.innerText).catch(() => "");
    const tid = (id) => page.locator(`[data-testid="${id}"]`);
    const attr = (id, a) => tid(id).first().getAttribute(a, { timeout: 1500 }).catch(() => null);
    const until = async (fn, ms = 12000, step = 300) => {
      for (let t = 0; t < ms; t += step) { if (await fn()) return true; await page.waitForTimeout(step); }
      return !!(await fn());
    };
    const tap = async (id, ms = 450) => { await tid(id).first().click({ timeout: 5000 }); await page.waitForTimeout(ms); };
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
      await tid(await door()).first().click({ timeout: 5000 });
      await until(async () => (await tid("toss-sheet").count()) + (await tid("pad-menu").count()) > 0, 10000);
      await page.waitForTimeout(600);
      if (await tid("toss-sheet").count()) { await tap("toss-won-home"); await tap("toss-decision-bat"); await tap("toss-confirm", 800); }
      return onPad();
    };
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
    const line = (id) => tid(`resume-${id}-pending`).innerText({ timeout: 1500 }).catch(() => "");
    return { page, asked, text, tid, attr, until, tap, click, board, onPad, score, home, exitPad, signIn, openPad, shot, line };
  };

  const P = await tab();
  const { page, asked, tid, attr, until, home, exitPad, score, openPad, signIn, shot, line } = P;
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
  await page.reload({ waitUntil: "networkidle" });

  /** What waits on the phone for a match, in the order it was keyed: ids. */
  const waiting = (id) => page.evaluate((ns) => new Promise((resolve) => {
    const req = indexedDB.open("scrbrd-outbox", 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("queue")) req.result.createObjectStore("queue"); };
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result, os = db.transaction("queue", "readonly").objectStore("queue"), k = os.getAllKeys(), v = os.getAll();
      v.onsuccess = () => {
        db.close();
        resolve(k.result.map((key, i) => ({ key: String(key), ev: v.result[i] })).filter((x) => x.key.startsWith(ns) && x.key.includes(":evt:"))
          .map((x) => (typeof x.ev === "string" ? JSON.parse(x.ev) : x.ev)).sort((a, b) => a.clientSeq - b.clientSeq).map((e) => e.idempotencyKey));
      };
      v.onerror = () => { db.close(); resolve(null); };
    };
  }), `${id}:`);
  const server = async (id) => (await dbq(`select idempotency_key k from ball_event where match_id = $1 order by seq`, [id])).map((r) => r.k);
  const balls = async (id) => (await dbq(`select count(*)::int n from ball_event where match_id = $1 and kind = 'ball'`, [id]))[0].n;
  const aside = async (id) => (await dbq(`select count(*)::int n from ball_event_quarantine where match_id = $1`, [id]))[0].n;
  const pen = async (id) => (await dbq(`select holder_device d, epoch e, state s from scoring_session where match_id = $1`, [id]))[0];
  const claimed = (id) => until(async () => (await pen(id))?.s === "active", 8000);
  const allSent = (id) => until(async () => /all sent/.test(await line(id)), 15000);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Long enough for a sender to have gone twice: with an answer it goes at once, and its first retry is 3 s.
  const quiet = () => page.waitForTimeout(7000);

  group("A. An over keyed with no signal, the pad closed, signal back while he is on Today");
  await signIn();
  ok("he signs in and lands on Today", await home());
  ok("his match opens", await (async () => { await tid(`fixture-${ONE}-open`).first().click({ timeout: 8000 }); return claimed(ONE); })());
  await exitPad();
  await ctx.setOffline(true);
  ok("no signal: the pad, and the toss", await openPad(ONE));
  let keyed = 0;
  for (const f of ["1", "4", "2", "1", "2", "4"]) if (await score(f)) keyed++;
  await P.onPad();   // the over's end asks for the next bowler
  ok("he keys an over", keyed === 6, keyed);
  await exitPad();
  const mine = await waiting(ONE);
  ok("he closes the pad and is on Today, with every ball on the phone and none on the server",
     await home() && (mine?.length ?? 0) >= 7 && (await server(ONE)).length === 0, mine?.length);
  ok("...which counts them, and says there is no signal", await until(async () => (await line(ONE)).startsWith(`No signal · ${mine.length} to send. They're safe on this phone.`)), await line(ONE));
  await shot("a1-no-signal");
  asked.length = 0;
  await ctx.setOffline(false);
  ok("signal back, not a tap: the server has every ball", await until(async () => (await server(ONE)).length >= mine.length, 20000), (await server(ONE)).length);
  ok("...in the order he keyed them, each once", same(await server(ONE), mine), `${(await server(ONE)).length} v ${mine.length}`);
  ok("...six balls, none set aside", (await balls(ONE)) === 6 && (await aside(ONE)) === 0, `${await balls(ONE)}, ${await aside(ONE)}`);
  ok("...he is still on Today", (await tid("scorer-home").count()) === 1 && (await tid("basic-pad").count()) === 0);
  ok("Today says all are sent", await allSent(ONE), await line(ONE));
  ok("...with no card asking him for anything", (await tid(`p0-queue-${ONE}`).count()) === 0);
  await shot("a2-all-sent");
  ok("the pen is still this phone's", (await pen(ONE)).d === await page.evaluate(() => localStorage.getItem("scrbrd:device-id")), JSON.stringify(await pen(ONE)));
  ok("the toss went before the balls", asked.findIndex((x) => x.what === "POST /toss") >= 0
     && asked.findIndex((x) => x.what === "POST /toss") < asked.findIndex((x) => x.what === "POST /events"), JSON.stringify(asked.map((x) => x.what)));
  const n0 = asked.length; await quiet();
  ok("all sent: nothing more is asked", asked.length === n0, JSON.stringify(asked.slice(n0)));
  ok("his pad opens again on the same score, and scores on", await openPad(ONE) && /14 for 0/.test(await P.board()) && await score("1"), await P.board());
  ok("...that ball reaches the server from the pad", await until(async () => (await balls(ONE)) === 7), await balls(ONE));
  ok("...and none was set aside", (await aside(ONE)) === 0);
  await exitPad();

  group("B. Two matches waiting: both go");
  // With no signal Today has only the matches on the phone, so the second is opened, and its toss taken, before it goes.
  ok("the second match opens, and its toss is taken", await home() && await openPad(TWO) && await claimed(TWO));
  await exitPad();
  const opened = await (async () => { await until(async () => (await waiting(TWO)).length === 0); return server(TWO); })();
  await ctx.setOffline(true);
  ok("two balls in the first", await openPad(ONE) && await score("2") && await score("1"));
  await exitPad();
  ok("two balls in the second", await openPad(TWO) && await score("4") && await score("1"));
  await exitPad();
  const [w1, w2] = [await waiting(ONE), await waiting(TWO)];
  ok("both wait, and Today counts each", await until(async () => new RegExp(`· ${w1.length} to send`).test(await line(ONE)) && new RegExp(`· ${w2.length} to send`).test(await line(TWO))), `${await line(ONE)} | ${await line(TWO)}`);
  await ctx.setOffline(false);
  ok("signal back: both are on the server", await until(async () => (await balls(ONE)) === 9 && (await balls(TWO)) === 2, 25000), `${await balls(ONE)}, ${await balls(TWO)}`);
  ok("...every ball of each, in order, once", same((await server(ONE)).slice(-w1.length), w1) && same(await server(TWO), [...opened, ...w2]));
  ok("...and Today says so of both", await allSent(ONE) && await allSent(TWO), `${await line(ONE)} | ${await line(TWO)}`);
  ok("...none set aside", (await aside(ONE)) + (await aside(TWO)) === 0);

  group("C. Another phone took the pen while his balls waited");
  await ctx.setOffline(true);
  ok("two more balls with no signal", await openPad(ONE) && await score("1") && await score("4"));
  await exitPad();
  const stay = await waiting(ONE);
  // The coach takes over on his own phone, as scoring_takeover() leaves it.
  await dbq(`update scoring_session set epoch = epoch + 1, holder_user_id = $2, holder_device = 'dev-another-phone', lease_until = now() + interval '1 hour', updated_at = now() where match_id = $1`, [ONE, COACH_ID]);
  const taken = await pen(ONE), had = await server(ONE);
  asked.length = 0;
  await ctx.setOffline(false);
  ok("signal back: Today names the match and says why its balls stay",
     await until(async () => /Another phone has the scoring now/.test(await tid(`p0-queue-${ONE}`).innerText().catch(() => "")), 15000)
     && /Self Send First XI/.test(await tid(`p0-queue-${ONE}`).innerText()), await tid(`p0-queue-${ONE}`).innerText().catch(() => ""));
  ok("...the match's own line says the same, and that they are safe", /to send\. Another phone has the scoring now.*Open the pad.*safe on this phone/.test(await line(ONE)), await line(ONE));
  await shot("c-moved-pen");
  await quiet();
  ok("nothing was sent, nothing set aside, all of it is on the phone", same(await server(ONE), had) && (await aside(ONE)) === 0 && same(await waiting(ONE), stay));
  ok("...the pen was not taken back", same(await pen(ONE), taken), JSON.stringify(await pen(ONE)));
  ok("...and no claim was made", !asked.some((x) => x.match === ONE && x.what === "POST /session/claim"), JSON.stringify(asked));
  const n1 = asked.filter((x) => x.match === ONE).length; await quiet();
  ok("...nor is the server asked again", asked.filter((x) => x.match === ONE).length === n1);
  await tid(`p0-queue-${ONE}-open`).first().click({ timeout: 5000 });
  ok("the card's way in is that match's pad, which says who has it", await until(async () => (await tid("sync-banner").count()) + (await tid("other-phone").count()) > 0, 12000), (await P.text()).slice(0, 200));
  await exitPad();
  ok("...and his balls are still on the phone", same(await waiting(ONE), stay));

  group("D. A phone nobody is signed in on sends nothing");
  await ctx.setOffline(true);
  ok("two more balls in the second match, no signal", await openPad(TWO) && await score("1") && await score("1"));
  await exitPad();
  const left = await waiting(TWO), before = await server(TWO);
  await tid("header-account").first().click({ timeout: 5000 });
  await tid("header-signout").click({ timeout: 5000 });
  ok("he signs out", await until(async () => (await tid("login-title").count()) === 1));
  asked.length = 0;
  await ctx.setOffline(false);
  await quiet();
  ok("signal back: nothing is sent or asked", !asked.length && same(await server(TWO), before), JSON.stringify(asked));
  await signIn("coach@example.invalid");
  await quiet();
  ok("the coach signs in on the same phone: another person's balls do not go as his", !asked.some((x) => x.what === "POST /events" || x.what === "POST /session/claim")
     && same(await server(TWO), before) && same(await waiting(TWO), left), JSON.stringify(asked));
  await tid("header-account").first().click({ timeout: 5000 });
  await tid("header-signout").click({ timeout: 5000 });
  await until(async () => (await tid("login-title").count()) === 1);
  await signIn();
  ok("he signs in again: they go by themselves", await home() && await until(async () => same((await server(TWO)).slice(-left.length), left), 20000), (await server(TWO)).length);
  ok("...once each, none set aside", (await balls(TWO)) === 4 && (await aside(TWO)) === 0, `${await balls(TWO)}, ${await aside(TWO)}`);
  ok("...and Today says so", await allSent(TWO), await line(TWO));

  group("E. The pad open in one tab, Today in another: one sender");
  const T = await tab();
  await T.signIn();
  ok("Today in a second tab", await T.home());
  await ctx.setOffline(true);
  await page.bringToFront();
  ok("the pad in the first, two balls with no signal", await openPad(TWO) && await score("1") && await score("2"));
  T.asked.length = 0; asked.length = 0;
  await ctx.setOffline(false);
  ok("signal back: the pad sends them", await until(async () => (await balls(TWO)) === 6, 20000), await balls(TWO));
  await quiet();
  // Today reads the score of what is live (GET /events); it does not ask for the pen, and sends nothing.
  ok("...the other tab neither asked for that match's pen nor sent", !T.asked.some((x) => x.match === TWO && x.what.startsWith("POST")), JSON.stringify(T.asked));
  ok("...and the pad's pen was never moved", asked.some((x) => x.what === "POST /events") && (await aside(TWO)) === 0 && (await tid("basic-pad").count()) === 1);
  await ctx.setOffline(true);
  ok("two more, and he closes the pad and that tab", await P.onPad() && await score("1") && await score("1"));
  await exitPad();
  await page.close();
  await ctx.setOffline(false);
  ok("the tab left open sends them", await T.until(async () => (await balls(TWO)) === 8, 25000), await balls(TWO));
  ok("...none set aside", (await aside(TWO)) === 0);
  await ctx.close();
} catch (e) {
  ok(`the browser walk threw: ${e.message?.slice(0, 200)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
} finally {
  for (const p of await retireMatches(dbq, made)) { fail++; console.log("  ✗ teardown:", p); }
  await browser.close();
  web.close();
  api.kill("SIGTERM");
  await pool.end();
}

ok("no application error", errors.length === 0, [...new Set(errors)].slice(0, 3).join(" | "));
if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").split("\n").slice(0, 10).join("\n"));
console.log(`\nBROWSER SELF SEND: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
