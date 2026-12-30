#!/usr/bin/env node
/**
 * Balls send themselves (scorer/heldSend.js): a scorer at a ground with weak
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
 *   F. A Pilot Match: balls keyed with no signal, the app closed, opened again
 *      and signed in on another screen: they go, as his, and to no fixture.
 *   G. A Pilot Match started with no signal waits for its pad. Another person
 *      signed in on that phone sends nothing of it, from Today or its pad, and
 *      is told whose it is; its scorer signs in, and every ball goes.
 *   H. The check book, the same: the app closed on balls still to send, another
 *      person signed in, then its keeper.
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
import { watchReads } from "./walk-wait.mjs";
import { pilotOff, pilotOn, recordOn, startPilot } from "./pilot-walk.mjs";

const WEB_PORT = port(5300);
const API_PORT = port(8815);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DEBUG = !!process.env.BROWSER_SELF_SEND_DEBUG;
const SHOTS = process.env.SELF_SEND_SHOTS;
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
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
  // Today still, late in the evening: a match of tomorrow's is asked about before its toss (scorer/toss.jsx).
  const ONE = await fixture("Self Send First XI", "least(now() + interval '15 minutes', (sa_today() + time '23:57') at time zone 'Africa/Johannesburg')");
  const TWO = await fixture("Self Send Second XI", "least(now() + interval '20 minutes', (sa_today() + time '23:58') at time zone 'Africa/Johannesburg')");

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await offline(ctx);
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

  const P = await tab();
  const { page, asked, tid, until, home, exitPad, score, openPad, signIn, shot, line } = P;
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
  await page.reload({ waitUntil: "networkidle" });

  /** What waits on the phone for a match, in the order it was keyed: ids. */
  const waiting = (id, on = page) => on.evaluate((ns) => new Promise((resolve) => {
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
  const quiet2 = (t) => t.page.waitForTimeout(5000);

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
  await tid(`p0-queue-${ONE}-open`).first().click({ timeout: 20000 });
  ok("the card's way in is that match's pad, which says who has it", await until(async () => (await tid("sync-banner").count()) + (await tid("other-phone").count()) > 0, 12000), (await P.text()).slice(0, 200));
  await exitPad();
  ok("...and his balls are still on the phone", same(await waiting(ONE), stay));

  group("D. A phone nobody is signed in on sends nothing");
  await ctx.setOffline(true);
  ok("two more balls in the second match, no signal", await openPad(TWO) && await score("1") && await score("1"));
  await exitPad();
  const left = await waiting(TWO), before = await server(TWO);
  ok("he signs out", await P.signOut());
  asked.length = 0;
  await ctx.setOffline(false);
  await quiet();
  ok("signal back: nothing is sent or asked", !asked.length && same(await server(TWO), before), JSON.stringify(asked));
  await signIn("coach@example.invalid");
  await quiet();
  ok("the coach signs in on the same phone: another person's balls do not go as his", !asked.some((x) => x.what === "POST /events" || x.what === "POST /session/claim")
     && same(await server(TWO), before) && same(await waiting(TWO), left), JSON.stringify(asked));
  await P.signOut();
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

  // Two scorers of the other school: one keeps its check book, and either may sign in on a phone they share.
  const [KEEPER, OTHER] = ["self.keeper@example.invalid", "self.other@example.invalid"];
  for (const [email, name] of [[KEEPER, "R Moodley"], [OTHER, "S Naidoo"]]) {
    const u = (await dbq(`insert into app_user (school_id, email, name, role, teams) values ($1, $2, $3, 'scorer', '{1XI}') returning id`, [WES, email, name]))[0].id;
    await dbq(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'scorer', $2, '1XI')`, [u, WES]);
  }

  group("F. A Pilot Match: keyed with no signal, the app closed, and opened again on another screen");
  await pilotOn(dbq, ["scorer@example.invalid", OTHER]);
  const onPhone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await offline(onPhone);
  await onPhone.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  let F = await tab(onPhone);
  await F.page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
  const pilotRows = (id) => dbq(`select idempotency_key k, scorer_user_id by, kind from pilot.ball_event where match_id = $1 order by seq`, [id]);
  const pilotBalls = async (id) => (await pilotRows(id)).filter((r) => r.kind === "ball").length;
  const fixtures = async () => (await dbq(`select (select count(*) from ball_event)::int + (select count(*) from ball_event_quarantine)::int + (select count(*) from match_toss)::int as n`))[0].n;
  const idNow = async () => (await recordOn(F.page, "pilot")).id.slice("pilot-".length);
  const now = (id) => F.tid(`resume-pilot-${id}-pending`).innerText({ timeout: 1500 }).catch(() => "");
  const resume = async (id) => { await F.home(); await F.tap(`resume-pilot-${id}-open`, 1200); return F.onPad(); };
  const SCORER_ID = (await dbq(`select id from app_user where email = 'scorer@example.invalid'`))[0].id;
  await F.signIn(); await F.home();
  const fixtures0 = await fixtures();
  await startPilot(F.page, 5);
  const ONCE = await idNow();
  ok("his Pilot Match is on SCRBRD, its opening with it", await F.until(async () => (await pilotRows(ONCE)).length === 3, 15000), (await pilotRows(ONCE)).length);
  await F.exitPad();
  await onPhone.setOffline(true);
  ok("two balls with no signal", await resume(ONCE) && await F.score("4") && await F.score("1"));
  await F.exitPad();
  const kept = await waiting(`pilot-${ONCE}`, F.page);
  ok("Today counts them and says they are on this phone", kept.length === 2 && await F.until(async () => /^No signal · 2 to send\. They're safe on this phone/.test(await now(ONCE))), await now(ONCE));
  await F.page.close();
  await onPhone.setOffline(false);
  F = await tab(onPhone);
  ok("the app opened again: nothing goes until he has signed in", (await pilotBalls(ONCE)) === 0 && same(await waiting(`pilot-${ONCE}`, F.page), kept));
  await F.signIn();
  await F.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
  ok("signed in and on Matches, not a tap in the pad: SCRBRD has them, in order, once", await F.until(async () => (await pilotBalls(ONCE)) === 2, 20000) && same((await pilotRows(ONCE)).slice(-2).map((x) => x.k), kept));
  ok("...as his", (await pilotRows(ONCE)).every((x) => x.by === SCORER_ID));
  ok("...to its own routes", F.asked.some((x) => x.pilot && x.what === "POST /events") && !F.asked.some((x) => !x.pilot && x.what.startsWith("POST")), JSON.stringify(F.asked));
  await F.page.locator("nav button", { hasText: /Today|Home/ }).first().click({ timeout: 6000 }).catch(() => {});
  ok("Today says all are sent", await F.until(async () => /all sent/.test(await now(ONCE)), 15000), await now(ONCE));

  group("G. A Pilot Match started with no signal; another person on that phone");
  await onPhone.setOffline(true);
  await startPilot(F.page, 5); await F.onPad();
  const NEW = await idNow();
  ok("started and two balls keyed with no signal", NEW !== ONCE && await F.score("2") && await F.score("2"));
  await F.exitPad(); await F.home();
  const first = await waiting(`pilot-${NEW}`, F.page);
  await onPhone.setOffline(false);
  await quiet2(F);
  ok("signal back: Today says SCRBRD does not have it, and that the pad sends it", /5 to send\. SCRBRD does not have this match yet\. Open the pad.*safe on this phone/.test(await now(NEW)) && (await pilotRows(NEW)).length === 0, await now(NEW));
  await F.signOut(); await F.signIn(OTHER); await F.home(); await quiet2(F);
  ok("another scorer signs in on that phone: it says whose they are, and what sends them", /Someone else scored these\. They go when that person signs in on this phone\./.test(await now(NEW)) && !/Open the pad/.test(await now(NEW)), await now(NEW));
  await F.tap(`resume-pilot-${NEW}-open`, 1200);
  ok("...his pad says so too", await F.until(async () => /Someone else started this match on this phone.*Nothing is sent under your name/s.test(await F.tid("sync-banner").innerText().catch(() => "")), 12000), await F.text());
  await F.onPad(); await F.score("1"); await quiet2(F);
  ok("...and nothing is: it was not made his on SCRBRD, nor taken off this phone", (await dbq(`select 1 from pilot.match where id = $1`, [NEW])).length === 0
     && same((await waiting(`pilot-${NEW}`, F.page)).slice(0, first.length), first) && (await recordOn(F.page, "pilot")).id === `pilot-${NEW}`);
  await F.tap("key-undo"); await F.exitPad();
  await F.signOut(); await F.signIn();
  ok("the scorer signs in and opens it: it is his, with every ball", await resume(NEW) && await F.until(async () => (await pilotRows(NEW)).length === 5, 20000)
     && same((await pilotRows(NEW)).map((x) => x.k), first) && (await dbq(`select owner_user_id o from pilot.match where id = $1`, [NEW]))[0]?.o === SCORER_ID, (await pilotRows(NEW)).length);
  await F.exitPad();
  ok("no Pilot Match wrote to a fixture", (await fixtures()) === fixtures0, `${fixtures0} → ${await fixtures()}`);
  await F.signOut();

  group("H. The check book: keyed with no signal, the app closed; another person on that phone");
  const BOOK = (await dbq(`insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, format, overs, status)
    values ($1, '1XI', $2, '1XI', 'Westville Boys'' High', now(), 'T20', 5, 'scheduled') returning id`, [HIL, WES]))[0].id;
  made.push(BOOK);
  await dbq(`insert into match_toss (match_id, school_id, won_by, decision, called_at) values ($1, $2, 'home', 'bat', now())`, [BOOK, HIL]);
  await dbq(`insert into feature_grant (key, school_id, granted, note) values ('check_book', $1, true, 'The self-send walk') on conflict do nothing`, [HIL]);
  const bookRows = () => dbq(`select q.idempotency_key k, u.email by from ball_event_quarantine q join app_user u on u.id = q.scorer_user_id where q.match_id = $1 and q.kind = 'check' order by q.id`, [BOOK]);
  const line2 = () => F.tid(`resume-${BOOK}-pending`).innerText({ timeout: 1500 }).catch(() => "");
  const openBook = async () => { await F.home(); await F.tap(`resume-${BOOK}-open`, 2000); return F.onPad(); };
  await F.signIn(KEEPER);
  await F.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }); await F.page.waitForTimeout(1500);
  await F.tap(`mc-open-${BOOK}`, 2500); await F.tap("mc-keep-check-book"); await F.until(async () => (await F.tid("scoring-blocked-fix").count()) > 0, 15000); await F.onPad();
  ok("he keeps the check book, and a ball of it is held as his", await F.score("1") && await F.until(async () => (await bookRows()).length >= 3, 15000), (await bookRows()).length);
  await F.exitPad();
  await onPhone.setOffline(true);
  const held0 = (await bookRows()).length;
  await F.page.locator("nav button", { hasText: /Today|Home/ }).first().click({ timeout: 6000 }).catch(() => {});
  ok("two balls with no signal", await openBook() && await F.score("2") && await F.score("4"), await F.text());
  await F.exitPad();
  const mineToo = await waiting(`${BOOK}#check`, F.page);
  await F.page.close(); await onPhone.setOffline(false);
  F = await tab(onPhone);
  await F.signIn(OTHER); await F.home(); await quiet2(F);
  ok("another scorer signs in: it says whose they are", /2 to send\. Someone else scored these\. They go when that person signs in/.test(await line2()), await line2());
  if (await F.tid(`resume-${BOOK}-open`).count()) {
    await F.tap(`resume-${BOOK}-open`, 2000); await F.onPad(); await F.score("1"); await quiet2(F);
    ok("...so does the check pad", /someone else began it on this phone, and it goes when they sign in/.test(await F.text()), await F.text());
    await F.tap("key-undo"); await F.exitPad();
  }
  ok("...and nothing was sent", (await bookRows()).length === held0 && same((await waiting(`${BOOK}#check`, F.page)).slice(0, 2), mineToo), (await bookRows()).length);
  await F.signOut(); await F.signIn(KEEPER);
  ok("its keeper signs in: they go by themselves, in order, as his", await F.until(async () => (await bookRows()).length === held0 + 2, 20000)
     && same((await bookRows()).slice(-2).map((x) => x.k), mineToo.map((k) => `check:${k}`)) && (await bookRows()).every((x) => x.by === KEEPER), JSON.stringify(await bookRows()));
  await F.home();
  ok("...and Today says so", await F.until(async () => /all sent/.test(await line2()), 15000), await line2());
  ok("...none of it in the match's log", (await server(BOOK)).length === 0);
  await onPhone.close();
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
console.log(`\nBROWSER SELF SEND: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
