#!/usr/bin/env node
/**
 * A first-time scorer's whole match (25 Dec 2026), in a real browser against
 * the real server, on a 390 × 844 phone: from signing in to a confirmed
 * result, by taps only. Every key is touched, never clicked, because a phone
 * is what the double-tap guard (tapGuard.js) times. The one thing typed is a
 * name the app cannot know: an opponent.
 *
 * It is the match the Laws allow for and nobody plans:
 *
 *   over 1   five balls, and the umpire calls over (Law 17.5). In it, a two
 *            keyed twice by a thumb: one ball is recorded
 *   over 2   one short: the single that counts, then "Batters changed ends".
 *            Two dots keyed at once that really were two balls: "It was
 *            another ball". Six balls
 *   over 3   the wrong boy on strike, put right by the same key. The umpire
 *            allows a seventh ball: "One more ball in this over", and a
 *            wicket falls off it
 *   ...      "Not eleven batting?": a boy the coach named is not there, ten
 *            are batting. Later nobody is left to come in: "No more batters",
 *            said, read back, called off, then said again. Eight down, all out
 *   chase    ten batting for a side with no list. Rain cuts it to three
 *            overs and a target of the umpires'. Won off a wide, which the
 *            umpire takes back; level after three overs and closed as a tie;
 *            and the umpire bowls one more ball, which wins it
 *
 * After each of those, five readers say the same score: the pad's board, the
 * fold of the server's log, match_live_score (SQL), the coach's Match Centre
 * and the signed-out public page; at the end, the result too, with SQL's own
 * (match_result_compute()). The card gives a bowler one over for five balls and for
 * seven; it says who was absent, and the public page never does. The talking
 * pad is on throughout, and its words for each oddity are read back.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-whole-match.mjs
 *   BROWSER_WHOLE_DEBUG=1 BROWSER_WHOLE_SHOTS=/some/dir node tools/smoke-browser-whole-match.mjs
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import { deriveInnings, fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const PORT = port(8965);
const BASE = `http://127.0.0.1:${PORT}`;
const DEBUG = !!process.env.BROWSER_WHOLE_DEBUG;
const SHOTS = process.env.BROWSER_WHOLE_SHOTS || null;
const HIL = "11111111-1111-1111-1111-111111111111";
const GUARDIAN = "9a9a9a9a-0000-0000-0000-000000000177";
const OPPONENT = "Whole Match College";
const OVERS = 5;
/** Eleven invented boys, in the order their coach bats them. The fourth and the last do not come. */
const SIDE = ["Aloe", "Boekenhout", "Clivia", "Disa", "Erica", "Freesia", "Gazania", "Hibiscus", "Iris", "Jasmine", "Kiepersol"].map((s) => `Quill ${s}`);
const BOWLERS = ["P Oakes", "B Reed", "C Lund", "D Marsh", "E Frost"];
/** The public page's own refresh while live, and its cache. */
const REFRESH_MS = 14000;

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = "") => {
  if (c) { pass++; if (DEBUG) console.log("  ✓", n); } else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", SESSION_SECRET: "browser-whole-match-secret",
         ALLOW_DEV_LOGIN: "1", PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "browser-whole-match-pseudonyms-walk-not-a-key",
         PUBLIC_TRUST_PROXY_HOPS: "1", SERVE_CLIENT: "apps/web/dist" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = /** @type {string[]} */ ([]);
api.stderr.on("data", (d) => apiErr.push(d.toString()));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (/** @type {string} */ t, /** @type {any[]} */ p = []) => (await pool.query(t, p)).rows;

const browser = await chromium.launch({ ...launchOptions() });
let ipN = 0;
/** @typedef {{ctx: import("playwright-core").BrowserContext, page: import("playwright-core").Page, errors: string[], label: string}} Seat */
const seats = /** @type {Seat[]} */ ([]);
/** The browser's speech, replaced by one that writes down what it is told. */
const stubSpeech = () => {
  const w = /** @type {any} */ (window);
  w.__said = [];
  w.SpeechSynthesisUtterance = class { constructor(/** @type {string} */ t) { /** @type {any} */ (this).text = t; /** @type {any} */ (this).volume = 1; } };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
    getVoices: () => [{ name: "Phone GB", lang: "en-GB", localService: true, voiceURI: "Phone GB", default: true }],
    speak: (/** @type {any} */ u) => { if (u.text) w.__said.push(u.text); }, cancel: () => {}, speaking: false, pending: false,
    addEventListener: () => {}, removeEventListener: () => {},
  } });
};
/** One person at one screen. @param {string} label @param {{phone?: boolean, path?: string}} [o] @returns {Promise<Seat>} */
async function open(label, { phone = true, path = "/app" } = {}) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    extraHTTPHeaders: { "x-forwarded-for": `10.88.0.${++ipN}` }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  await page.addInitScript(stubSpeech);
  await page.addInitScript(`window.__SCRBRD_LIVE_MS__ = 1000; window.__SCRBRD_SOON_MS__ = 2000; window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
  const errors = /** @type {string[]} */ ([]);
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  const s = { ctx, page, errors, label };
  seats.push(s);
  return s;
}
const waitFor = async (/** @type {() => Promise<unknown>} */ fn, ms = 10000, step = 200) => {
  for (const end = Date.now() + ms; ;) { if (await fn()) return true; if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, step)); }
};
const at = (/** @type {import("playwright-core").Page} */ page, /** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
const wordsOf = async (/** @type {import("playwright-core").Page} */ page, /** @type {string} */ id) => ((await at(page, id).first().innerText({ timeout: 2000 }).catch(() => "")) || "").trim();
const bodyOf = (/** @type {import("playwright-core").Page} */ page) => page.$eval("body", (el) => /** @type {HTMLElement} */ (el).innerText);
const button = (/** @type {import("playwright-core").Page} */ page, /** @type {RegExp} */ re) => page.locator("button:not([disabled])", { hasText: re }).first();
async function signIn(/** @type {import("playwright-core").Page} */ page, /** @type {string} */ email) {
  // The public home first, on a wide screen; a phone opens on the sign-in itself.
  await waitFor(async () => (await page.locator("#login-email").count()) > 0 || (await button(page, /Get Started|Log In/).count()) > 0, 8000);
  if (!(await page.locator("#login-email").count())) await button(page, /Get Started|Log In/).click({ timeout: 8000 });
  await page.waitForTimeout(400);
  const own = button(page, new RegExp(email.replace(/[.]/g, "\\.")));
  if (await own.count()) await own.click({ timeout: 3000 }); else await page.fill("#login-email", email);
  await button(page, /^Sign In$/).click({ timeout: 5000 });
  await afterReads(page, 1800);
}
const call = async (/** @type {string} */ path, /** @type {string} */ token, /** @type {any} */ body) => {
  const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: /** @type {any} */ (await r.json().catch(() => ({}))) };
};
const tokenFor = async (/** @type {string} */ email) => (await call("/api/auth/dev-login", "", { email, deviceId: `whole-match-${email}` })).body?.token;

try {
  ok("the server is up", await waitFor(async () => { try { return (/** @type {any} */ (await (await fetch(`${BASE}/api/health`)).json())).db === "ok"; } catch { return false; } }, 20000),
     apiErr.join("").slice(0, 300));

  group("Before the day: the office arranges it, the coach names eleven, the director publishes the home side");
  await q(`insert into app_user (id, school_id, email, name, role) values ($1, $2, 'whole.parent@example.invalid', 'A Whole Parent', 'parent')`, [GUARDIAN, HIL]);
  const office = await tokenFor("registrar@example.invalid"), coachToken = await tokenFor("coach@example.invalid");
  const principal = await tokenFor("principal@example.invalid");   // makes each link by hand; the office checks it (db/216)
  const boys = /** @type {string[]} */ ([]);
  for (const [i, name] of SIDE.entries()) {
    const [{ id }] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, '1XI', $2, $3, 'batter', current_date - interval '16 years 6 months') returning id`, [HIL, name, 70 + i]);
    boys.push(id);
    await call(`/api/players/${id}/guardians`, principal, { guardianId: GUARDIAN, relationship: "parent" });
    await call(`/api/players/${id}/guardians/verify`, office, { guardianId: GUARDIAN, consentVersion: "popia-2026-01" });
  }
  // On today's date in South Africa whatever the hour: Today lists a fixture on its own day.
  const midnight = (() => { const d = new Date(Date.now() + 2 * 3600e3); d.setUTCHours(24, 0, 0, 0); return d.getTime() - 2 * 3600e3; })();
  const startsAt = new Date(Math.min(Math.ceil((Date.now() + 10 * 60e3) / 60e3) * 60e3, midnight - 60e3)).toISOString();
  const made = await call("/api/fixtures", office, { schoolId: HIL, teamCode: "1XI", opponent: OPPONENT, startsAt, overs: OVERS, format: "T20" });
  const MATCH = (await q(`select id from match where school_id = $1 and opponent = $2`, [HIL, OPPONENT]))[0]?.id;
  ok(`the fixture is arranged (${made.status})`, !!MATCH, JSON.stringify(made.body));
  const named = await call(`/api/matches/${MATCH}/squad`, coachToken, { side: "home", players: boys.map((playerId, i) => ({ playerId, battingNo: i + 1 })) });
  ok("the coach names eleven", named.status === 200 && named.body?.selected === 11, JSON.stringify(named.body));
  const out = await call(`/api/matches/${MATCH}/publication`, await tokenFor("sarah@example.invalid"), { side: "home", published: true });
  ok("the director of sport publishes the home side", out.status === 200, JSON.stringify(out.body));

  // ── The readers ──────────────────────────────────────────────
  /** The server's log of one innings, folded. */
  const fold = async (/** @type {number} */ innings) => {
    const rows = await q(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [MATCH]);
    return deriveInnings(/** @type {any} */ (rows.map(fromRow).filter((e) => (e.innings ?? 0) === innings)));
  };
  const overs = (/** @type {number} */ b) => (b % 6 ? `${Math.floor(b / 6)}.${b % 6}` : String(b / 6));
  const pu = await open("public", { path: `/live/${MATCH}` });
  const co = await open("coach");
  await signIn(co.page, "coach@example.invalid");
  await (await destLocator(co.page, "matches")).click({ timeout: 6000 });
  await afterReads(co.page, 1200);
  await at(co.page, `mc-open-${MATCH}`).first().click({ timeout: 10000 });
  ok("the coach has the match open in the Match Centre", await waitFor(async () => (await at(co.page, "match-view").count()) > 0));

  const sc = await open("scorer");
  const P = sc.page;
  const tid = (/** @type {string} */ id) => at(P, id);
  const has = async (/** @type {string} */ id) => (await tid(id).count()) > 0;
  const said = async (/** @type {string} */ id) => wordsOf(P, id);
  /** A thumb on a key, by its test id. */
  const touch = async (/** @type {string} */ id, ms = 6000) => { await tid(id).first().tap({ timeout: ms }); await P.waitForTimeout(500); };
  const touchWords = async (/** @type {RegExp} */ re, ms = 6000) => { await button(P, re).tap({ timeout: ms }); await P.waitForTimeout(500); };
  let shotN = 0;
  /** The phone as he sees it, in both themes. */
  const shot = async (/** @type {string} */ name) => {
    if (!SHOTS) return;
    await mkdir(SHOTS, { recursive: true });
    const n = String(++shotN).padStart(2, "0");
    for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
      await P.emulateMedia({ colorScheme }); await P.waitForTimeout(250);
      await P.screenshot({ path: join(SHOTS, `${n}-${name}-${colorScheme}.png`) });
    }
    await P.emulateMedia({ colorScheme: "light" }); await P.waitForTimeout(150);
  };
  /** Nothing on the screen in front of him is under 44px to tap or 12px to read, or wider than the phone. */
  const fits = async (/** @type {string} */ what, /** @type {string} */ root) => {
    const bad = await P.evaluate((sel) => {
      const box = document.querySelector(sel);
      if (!box) return ["not drawn"];
      const small = [...box.querySelectorAll("button")].map((b) => ({ t: (b.textContent ?? "").trim().slice(0, 30), r: b.getBoundingClientRect(), fs: parseFloat(getComputedStyle(b).fontSize) }))
        .filter((b) => b.r.width > 0 && (b.r.height < 43.99 || b.fs < 12)).map((b) => `${b.t}: ${Math.round(b.r.height)}px, ${b.fs}px`);
      return document.documentElement.scrollWidth > window.innerWidth + 1 ? [...small, "scrolls sideways"] : small;
    }, root);
    ok(`${what}: every key 44px, 12px words, no sideways scroll`, bad.length === 0, bad.join(" | "));
  };
  const spoken = async () => /** @type {string[]} */ (await P.evaluate(() => /** @type {any} */ (window).__said));
  const lastSaid = async () => (await spoken()).at(-1) ?? "";
  /** The pad's board, as a screen reader hears it: "7 for 0, 1.0 overs". */
  const board = async () => ((await P.locator('[role="status"][aria-live]').filter({ hasText: / for \d+, / }).first().textContent().catch(() => "")) || "").trim();

  /**
   * The five readers of the score, asked until they agree with what he keyed
   * or the refresh has long passed: the board, the fold of the server's log,
   * match_live_score, the coach's card, the public page.
   */
  const agree = async (/** @type {string} */ when, /** @type {number} */ innings, /** @type {number} */ runs, /** @type {number} */ wkts, /** @type {number} */ balls) => {
    const o = overs(balls);
    const got = async () => {
      const f = await fold(innings);
      const [l] = await q(`select runs::int, wickets::int, legal_balls::int from match_live_score where match_id = $1 and innings = $2`, [MATCH, innings]);
      const line = async (/** @type {import("playwright-core").Page} */ page) => [...(await wordsOf(page, "mc-scores")).matchAll(/(\d+)\/(\d+)[\s(·]*([\d.]+)/g)].map((m) => `${m[1]}/${m[2]} (${m[3]})`)[innings] ?? `nothing in "${await wordsOf(page, "mc-scores")}"`;
      return { board: await board(), fold: `${f.runs}/${f.wickets} (${overs(f.balls)})`, sql: l ? `${l.runs}/${l.wickets} (${overs(l.legal_balls)})` : "nothing",
               coach: await line(co.page), public: await line(pu.page) };
    };
    const want = `${runs}/${wkts} (${o})`;
    let g = await got();
    await waitFor(async () => { g = await got(); return [g.fold, g.sql, g.coach, g.public].every((x) => x === want); }, REFRESH_MS);
    ok(`${when}: the board says ${runs} for ${wkts} after ${o}`, new RegExp(`^${runs} for ${wkts}, ${Math.floor(balls / 6)}\\.${balls % 6} over`).test(g.board), g.board);
    ok(`${when}: ${want} in the log, in SQL, on the coach's card and on the public page`, [g.fold, g.sql, g.coach, g.public].every((x) => x === want), JSON.stringify(g));
  };

  /** A sheet ignores a finger that lands as it opens (tapGuard.js), so he reads it first, however late this machine drew it. */
  const opened = () => P.waitForTimeout(500);

  // ── The scorer's own steps ───────────────────────────────────
  /** Name the bowler the sheet asks for: typed where the pad has no list, else the first it offers. */
  const bowlerIs = async (/** @type {string | null} */ name) => {
    await waitFor(async () => (await P.locator('[role="dialog"]').count()) > 0, 5000);
    await opened();
    if (name) {
      await P.locator("input[aria-label='Bowler name']").first().fill(name);
      await touchWords(/^Go$/);
    } else await P.locator('[data-testid="bowler-choice"]:not([disabled])').first().tap();
    await P.waitForTimeout(500);
  };
  const dot = () => touch("key-dot");
  const run = (/** @type {number} */ n) => (n ? touch(`run-${n}`) : dot());
  const keys = async (/** @type {number[]} */ ...ns) => { for (const n of ns) await run(n); };
  const menu = async (/** @type {string} */ item) => { await touch("pad-menu"); await touch(item); };
  /** The same key under a thumb that lands twice, inside the guard's 400ms. */
  const twice = async (/** @type {string} */ id) => {
    const b = await tid(id).first().boundingBox();
    if (!b) throw new Error(`no ${id} to tap twice`);
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    // Both touches sent at once with the times they landed, 90ms apart, as a phone does: a busy page answers the second
    // late, and must still know when the thumb came down.
    const cdp = await P.context().newCDPSession(P), t = Date.now() / 1000;
    const at = (/** @type {string} */ type, /** @type {number} */ ms) => cdp.send("Input.dispatchTouchEvent", /** @type {any} */ ({ type, touchPoints: type === "touchStart" ? [{ x, y }] : [], timestamp: t + ms / 1000 }));
    await Promise.all([at("touchStart", 0), at("touchEnd", 20), at("touchStart", 90), at("touchEnd", 110)]);
    await cdp.detach();
    await P.waitForTimeout(400);
  };
  const bowled = async () => { await touch("key-wicket"); await touch("wicket-mode-bowled"); await touch("wicket-confirm"); };
  const next = async () => { await tid("batter-choice").first().waitFor({ timeout: 6000 }); await opened(); await touch("batter-choice"); };
  const striker = async (/** @type {number} */ innings = 0) => (await fold(innings)).striker;
  const facing = async (/** @type {any} */ id, innings = 0) => waitFor(async () => (await striker(innings)) === id, 8000);

  group("He signs in, opens the match from Today and calls the toss");
  await signIn(P, "scorer@example.invalid");
  await at(P, `fixture-${MATCH}-open`).first().waitFor({ timeout: 10000 });
  await touch(`fixture-${MATCH}-open`);
  ok("the pad asks the toss", await waitFor(() => has("toss-sheet")));
  await opened();
  await touch("toss-won-home"); await touch("toss-decision-bat"); await touch("toss-confirm");
  await afterReads(P, 800);
  await shot("openers");
  for (let i = 0; i < 4 && !(await P.locator("input[aria-label='Bowler name']").count()); i++) {
    if (await has("batter-choice")) await next();
    else if (await has("scoring-blocked-fix")) await touch("scoring-blocked-fix");
    else await P.waitForTimeout(500);
  }
  await bowlerIs(BOWLERS[0]);
  if (DEBUG) console.log(`  · opened on ${(await has("basic-pad")) ? "Basic Scoring" : "the three-step pad"}`);
  if (!(await has("basic-pad"))) await menu("pad-basic-scoring");
  ok("he is on Basic Scoring, the openers in and a bowler named", (await has("basic-pad")) && !(await has("scoring-blocked")), (await bodyOf(P)).slice(0, 300));
  const f0 = await waitFor(async () => (await fold(0)).striker != null) ? await fold(0) : null;
  ok("the coach's own side is the list, and his first two are in", f0?.side === "named" && f0.striker === boys[0] && f0.nonStriker === boys[1], JSON.stringify([f0?.side, f0?.striker, f0?.nonStriker]));
  await menu("pad-say");
  ok("the pad says each ball from here", /^This is how it will sound/.test(await lastSaid()), await lastSaid());
  await touch("pad-menu");   // a switch keeps the menu open: the same key closes it

  group("Over 1: a two keyed twice, and five balls called over");
  await keys(1, 0, 4);
  await twice("run-2");
  ok("a thumb that lands twice is one ball, and he is told", await has("held-tap"), (await bodyOf(P)).slice(0, 200));
  await agree("a two tapped twice", 0, 7, 0, 4);
  await dot();
  await touch("pad-menu");
  await P.waitForTimeout(300);
  await shot("menu-mid-over");
  const seen = await tid("pad-umpire-over").first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height, vh: window.innerHeight, on: e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }; });
  if (DEBUG) console.log("  · The umpire called over, in the menu:", JSON.stringify(seen));
  ok(`"The umpire called over" is on the menu as it opens, not below the fold (${Math.round(seen.bottom)} of ${seen.vh})`, seen.on && seen.bottom <= seen.vh, JSON.stringify(seen));
  await fits("the pad's menu", '[data-testid="pad-menu-panel"]');
  await touch("pad-umpire-over");
  ok("it is read back first: five balls, and a missed one is keyed", (await said("umpire-ask-words")) === "This over has 5 balls. Did the umpire call it early? If you missed a ball, key it first.", await said("umpire-ask-words"));
  await shot("called-over-read-back");
  await fits("the read-back", '[role="dialog"]');
  await touch("umpire-ask-no");
  ok("...no: nothing is recorded", (await P.locator('[role="dialog"]').count()) === 0 && (await fold(0)).balls === 5);
  await menu("pad-umpire-over"); await touch("umpire-ask-yes");
  ok("the pad asks who bowls the next over", /Over 1 Complete/i.test(await bodyOf(P)), (await bodyOf(P)).slice(0, 300));
  ok("...and says so aloud", (await lastSaid()) === "The umpire called over. Seven for nought.", await lastSaid());
  await shot("new-over-after-five");
  await agree("a five-ball over", 0, 7, 0, 6);
  await bowlerIs(BOWLERS[1]);

  group("Over 2: one short, the ends changed, and two dots that really were two");
  const before = await striker();
  await run(1);
  await menu("pad-changed-ends");
  ok("one short: the one that counts, and the boy who hit it is back on strike", await facing(before), await striker());
  await twice("key-dot");
  await touch("held-tap-count");
  await agree("two dots keyed at once, both of them balls", 0, 8, 0, 9);
  await keys(3, 1, 0);
  await agree("six balls", 0, 12, 0, 12);
  await bowlerIs(BOWLERS[2]);

  group("Over 3: the wrong boy on strike, then a seventh ball and a wicket off it");
  const wrong = await striker();
  await menu("pad-changed-ends");
  ok("the other boy is on strike", await waitFor(async () => (await striker()) !== wrong, 8000));
  await keys(0, 0, 2, 0, 0, 1);
  ok('the over closes on its sixth, and "One more ball in this over" is there to tap', await has("one-more-ball"), (await bodyOf(P)).slice(0, 300));
  await shot("new-over-one-more");
  await fits("the new-over sheet", '[role="dialog"]');
  const first = await P.evaluate(() => {
    const y = (/** @type {string} */ id) => document.querySelector(`[role="dialog"] [data-testid="${id}"], [role="dialog"] input[aria-label="${id}"]`)?.getBoundingClientRect().top ?? 0;
    return y("one-more-ball") > y("Search bowlers") && y("Search bowlers") > 0;
  });
  ok("...under the bowlers, not the first thing under his thumb", first);
  await touch("one-more-ball");
  ok("it is read back, naming who bowls it", (await said("umpire-ask-words")) === `Is the umpire having one more ball in over 3? ${BOWLERS[2]} bowls it. Tap this only if he is.`, await said("umpire-ask-words"));
  await touch("umpire-ask-no");
  ok("...no: the sheet asks for the next bowler again", await has("one-more-ball"));
  await touch("one-more-ball"); await touch("umpire-ask-yes");
  ok("one line over the keys while the over is open again", (await said("extra-ball-line")) === `The umpire's extra ball. ${BOWLERS[2]} bowls it. Undo if not.`, await said("extra-ball-line"));
  ok("he is back on the pad, with nobody to name", (await P.locator('[role="dialog"]').count()) === 0 && !(await has("scoring-blocked")), (await bodyOf(P)).slice(0, 300));
  ok("...and it is said aloud", (await lastSaid()) === "One more ball in this over. Fifteen for nought.", await lastSaid());
  await shot("one-more-to-come");
  await agree("one more ball to come", 0, 15, 0, 18);
  await bowled();
  ok("...and the line is gone with it", !(await has("extra-ball-line")));
  ok("the seventh ball's wicket is said, and the over with it", (await lastSaid()) === "Wicket. End of over. Fifteen for one.", await lastSaid());
  await next();
  await bowlerIs(BOWLERS[3]);
  await agree("a wicket off the seventh ball", 0, 15, 1, 18);

  group("A boy the coach named is not here: ten are batting");
  await menu("pad-side");
  await shot("not-eleven");
  await fits("the batting-side sheet", '[role="dialog"]');
  await tid("absent-choice").filter({ hasText: SIDE[3] }).tap({ timeout: 4000 });
  await P.waitForTimeout(300);
  ok("it reads back ten, all out at nine down", /^10 batting: all out at 9 down\.$/.test(await said("side-words")), await said("side-words"));
  await shot("not-eleven-one-absent");
  await touch("side-confirm");
  ok("the server has ten batting, one absent", await waitFor(async () => { const f = await fold(0); return f.sideSize === 10 && f.absent.length === 1 && f.absent[0].id === boys[3]; }, 8000));
  ok("nobody absent is said aloud", !/absent/i.test((await spoken()).join(" ")), (await spoken()).join(" | "));

  group("Overs 4 and 5: the side falls away, and nobody is left to come in");
  await bowled();
  const order = (await tid("batter-choice").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  ok("the boy who is not here is not the next name: he is last, and marked", new RegExp(`${SIDE[4]} NEXT$`, "i").test(order[0]) && new RegExp(`${SIDE[3]} Absent$`).test(order.at(-1) ?? ""), order.join(" | "));
  await shot("order-one-absent");
  await next();
  for (let i = 1; i < 6; i++) { await bowled(); await next(); }
  await bowlerIs(BOWLERS[4]);
  await agree("six in the over", 0, 15, 7, 24);
  await run(4);
  await bowled();
  ok("the batting order offers No more batters", await has("no-more-batters"), (await bodyOf(P)).slice(0, 300));
  await shot("eight-down");
  // He turns up after all: tapped in, he is one more in the side. Then it was not him: undone.
  await tid("batter-choice").filter({ hasText: SIDE[3] }).tap({ timeout: 4000 });
  await P.waitForTimeout(500);
  ok("the absent boy turns up and bats: eleven, nobody absent", await waitFor(async () => { const f = await fold(0); return f.sideSize === 11 && f.absent.length === 0 && [f.striker, f.nonStriker].includes(boys[3]); }, 8000));
  ok("...undo names him", new RegExp(`${SIDE[3]} in`).test(await said("key-undo-what")), await said("key-undo-what"));
  await touch("key-undo");
  ok("...and undone, in one tap, there are ten again and he is absent", await waitFor(async () => { const f = await fold(0); return f.sideSize === 10 && f.absent[0]?.id === boys[3] && f.wickets === 8; }, 8000));
  if (!(await has("no-more-batters"))) await touch("scoring-blocked-fix");
  await fits("the batting order", '[role="dialog"]');
  await touch("no-more-batters");
  const back = await said("no-more-words");
  ok(`it is read back before it is said ("${back}")`, back.startsWith("8 wickets down and nobody left to come in: the innings ends.") && back.includes(SIDE[3]) && back.includes(SIDE[10]), back);
  await shot("no-more-read-back");
  await touch("no-more-cancel");
  ok("...and can be called off", (await has("no-more-batters")) && (await has("batter-choice")) && !(await has("innings-review")));
  await touch("no-more-batters");
  await touch("no-more-confirm");
  ok("the innings ends, at the review", await waitFor(() => has("innings-review")), (await bodyOf(P)).slice(0, 300));
  ok("...all out", /all\s*out/i.test(await said("review-reason")), await said("review-reason"));
  ok("...and it is said as that", (await lastSaid()) === "No more batters. End of innings. Nineteen all out.", await lastSaid());
  ok("...the two who did not come named as absent, for him alone", (await said("review-absent")) === `Absent: ${SIDE[3]}, ${SIDE[10]}`, await said("review-absent"));
  ok("...the way back says what it takes back", (await said("review-fix")) === "Take back: no more batters" && (await said("review-side")) === "9 batted. Not right?", `${await said("review-fix")} | ${await said("review-side")}`);
  await shot("review");
  await fits("the innings' review", '[role="dialog"]');
  await agree("no more batters", 0, 19, 8, 26);
  await touch("review-confirm");
  ok("closed, and the break offers the way back", await waitFor(() => has("take-back-close")), (await bodyOf(P)).slice(0, 300));
  await shot("break-with-undo");
  await fits("the innings break", '[role="dialog"]');
  await touch("take-back-close");
  ok("...one tap, and he is at the review again, the innings open on the server", (await has("innings-review")) && await waitFor(async () => { const f = await fold(0); return f.complete && !f.sealed; }, 8000));
  await touch("review-confirm");

  group("The chase: ten batting, rain, three overs, thirteen to win");
  await touchWords(/Start 2nd Innings/);
  let typed = 0;
  for (let i = 0; i < 10 && ((await has("scoring-blocked")) || (await P.locator('[role="dialog"]').count())); i++) {
    const name = P.locator('input[aria-label="Player name"]');
    if (await name.count()) { await name.first().fill(`O Batter ${++typed}`); await name.first().press("Enter"); await P.waitForTimeout(500); }
    else if (await has("bowler-choice")) await touch("bowler-choice");
    else if (await has("scoring-blocked-fix")) await touch("scoring-blocked-fix");
    else await P.waitForTimeout(400);
  }
  if (!(await has("basic-pad"))) await menu("pad-basic-scoring");
  ok("the reply is ready to score, twenty to win", /Need 20 off/i.test(await bodyOf(P)), (await bodyOf(P)).slice(0, 400));
  await menu("pad-side");
  await touch("side-fewer");
  ok("ten said for a side with no list", (await said("side-words")) === "10 batting: all out at 9 down.", await said("side-words"));
  await shot("not-eleven-no-list");
  await touch("side-confirm");
  await keys(4, 4, 0, 0, 0, 1);
  await bowlerIs(null);
  await menu("pad-play-stopped");
  await tid("stop-sheet").locator("button").first().tap();
  await touch("stop-confirm");
  await touch("rain-resume");
  await tid("resume-overs").fill("3"); await tid("resume-target").fill("13");
  await touch("resume-confirm");
  ok("the cut innings is on the pad: four to win off two overs", /Need 4 off/i.test(await bodyOf(P)), (await bodyOf(P)).slice(0, 400));
  await agree("the innings cut short", 1, 9, 0, 6);
  await keys(1, 1, 1);
  ok("scores level, one to win", /Need 1 off/i.test(await bodyOf(P)), (await bodyOf(P)).slice(0, 300));
  await touch("key-wide");
  await shot("the-wide");
  await touch("extra-run-0");
  ok("the wide wins it, at the review", await waitFor(() => has("innings-review")), (await bodyOf(P)).slice(0, 300));
  ok("...for the target", /target/i.test(await said("review-reason")), await said("review-reason"));
  ok("...said aloud, and no over with it", (await lastSaid()) === "Wide. End of innings. Thirteen for nought.", await lastSaid());
  await agree("won off a wide", 1, 13, 0, 9);
  await touch("review-confirm");

  group("The result: the pad, the card, the public page and SQL say one thing");
  await waitFor(() => has("pad-finish-panel"));
  await shot("result");
  const done = await bodyOf(P);
  ok("his end screen says Whole Match College won by 9 wickets: ten batted, none was out", new RegExp(`${OPPONENT}[\\s\\S]*won by 9 wickets`, "i").test(done), done.slice(0, 400));
  ok("...and his part is done", await waitFor(async () => (await tid("pad-finish-panel").first().getAttribute("data-released")) === "true", 20000));
  const won = async () => (await q(`select margin_kind, margin, winner_side from match_result_compute($1)`, [MATCH]))[0];

  group("He closed it too soon: the closing comes back, from the result, twice");
  ok("the result offers the way back", await has("take-back-close"));
  await touch("take-back-close");
  ok("he is at the review, the pen his again", await waitFor(() => has("innings-review"), 15000), (await bodyOf(P)).slice(0, 300));
  await touch("review-fix");                                   // the wide was no wide
  await agree("the wide taken back", 1, 12, 0, 9);
  await keys(0, 0, 0); await bowlerIs(null);
  await keys(0, 0, 0, 0, 0);
  await twice("key-dot");
  ok("the last ball, tapped twice: the review is up, and the second tap did nothing to it", (await has("innings-review")) && !(await has("umpire-ask")) && !(await fold(1)).sealed);
  ok("...it asks whether the umpire has called over", (await said("review-over-ask")) === "Has the umpire called over? If he bowls another ball, tap One more ball before you close.", await said("review-over-ask"));
  await shot("review-on-overs");
  await fits("the review on overs", '[role="dialog"]');
  await agree("three overs, scores level", 1, 12, 0, 18);
  await touch("review-confirm");
  ok("confirmed too soon: a tie", await waitFor(async () => /tied/i.test(await said("pad-result"))), await said("pad-result"));
  ok("...in SQL too", await waitFor(async () => (await won())?.winner_side == null, 8000), JSON.stringify(await won()));
  await shot("result-tied");
  await fits("the result", "body");
  await touch("take-back-close");
  await waitFor(() => has("one-more-ball"), 15000);
  await touch("one-more-ball"); await touch("umpire-ask-yes");
  await run(1);
  ok("the umpire's extra ball is in, and wins it", await waitFor(() => has("innings-review")), (await bodyOf(P)).slice(0, 300));
  await agree("won off the umpire's extra ball", 1, 13, 0, 18);
  await touch("review-confirm");
  await waitFor(() => has("pad-finish-panel"));
  ok("...by 9 wickets, and his part is done again", /won by 9 wickets/i.test(await said("pad-result")) && await waitFor(async () => (await tid("pad-finish-panel").first().getAttribute("data-released")) === "true", 20000), await said("pad-result"));

  const [r] = await q(`select outcome, margin_kind, margin, winner_side from match_result_compute($1)`, [MATCH]);
  ok("SQL (match_result_compute(), what match_result() keeps): the away side, by 9 wickets", r?.margin === 9 && /wicket/.test(r.margin_kind ?? "") && r.winner_side === "away", JSON.stringify(r));
  const [pr] = await q(`select play_outcome, play_margin, play_winner_side from public_match_result($1)`, [MATCH]).catch((e) => [{ error: e.message }]);
  if (DEBUG) console.log("  · public_match_result():", JSON.stringify(pr));
  for (const [who, s] of /** @type {[string, Seat][]} */ ([["the coach's card", co], ["the public page", pu]])) {
    ok(`${who}: won by 9 wickets`, await waitFor(async () => /won by 9 wickets/i.test(await wordsOf(s.page, "mc-result")), REFRESH_MS), await wordsOf(s.page, "mc-result"));
  }

  group("The coach confirms it, and it stands");
  await waitFor(async () => (await at(co.page, "mc-finish").count()) > 0, 15000);
  await at(co.page, "mc-finish").first().tap({ timeout: 8000 });
  ok("the coach confirms", await waitFor(async () => /^Confirmed\./.test(await wordsOf(co.page, "mc-finish-said")), 30000), await wordsOf(co.page, "mc-finish-said"));
  for (const [who, s] of /** @type {[string, Seat][]} */ ([["the coach's card", co], ["the public page", pu]])) {
    ok(`${who} says Result`, await waitFor(async () => ((await at(s.page, "mc-status").first().textContent().catch(() => "")) ?? "").trim() === "Result", REFRESH_MS * 2), await wordsOf(s.page, "mc-status"));
    ok(`...still by 9 wickets`, /won by 9 wickets/i.test(await wordsOf(s.page, "mc-result")), await wordsOf(s.page, "mc-result"));
  }

  await touch("take-back-close");
  ok("the scorer's Undo now says it is confirmed, and changes nothing", await waitFor(async () => /The result is confirmed\. A correction changes it now\./.test(await said("take-back-said")), 15000)
    && /won by 9 wickets/i.test(await said("pad-result")) && (await fold(1)).sealed === true, await said("take-back-said"));
  await shot("result-confirmed");

  group("The card: an over is an over, and who was absent");
  /** The first innings' scorecard on one page. */
  const card = async (/** @type {Seat} */ s) => {
    const tab = s.page.locator('[role="tab"], button').filter({ hasText: /^Scorecard$/ }).first();
    if (await tab.count()) { await tab.tap({ timeout: 5000 }); await s.page.waitForTimeout(600); }
    if (await at(s.page, "mc-innings-0").count()) { await at(s.page, "mc-innings-0").first().tap({ timeout: 5000 }); await s.page.waitForTimeout(400); }
    return { bowling: (await at(s.page, "mc-bowl-row").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()), dnb: (await at(s.page, "mc-dnb").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()) };
  };
  const cc = await card(co), pc = await card(pu);
  if (DEBUG) console.log("  · cards:", JSON.stringify(cc), JSON.stringify(pc));
  const figures = (/** @type {string[]} */ rows) => rows.map((t) => t.replace(/^.*?(?=\s\d)/, "").trim());
  ok("five balls are one over to the bowler: 1 over for 7", cc.bowling.some((t) => /^P Oakes 1 .*\b7 0\b/.test(t)), cc.bowling.join(" | "));
  ok("...and so are seven, with the wicket off the last: 1 over, 1 for 3", cc.bowling.some((t) => /^C Lund 1 .*\b3 1\b/.test(t)), cc.bowling.join(" | "));
  ok("the public page's bowling figures are the same", pc.bowling.length === 5 && figures(pc.bowling).join() === figures(cc.bowling).join(), pc.bowling.join(" | "));
  ok("the coach reads who was absent", cc.dnb.length === 2 && cc.dnb.every((t) => /Absent/.test(t)), cc.dnb.join(" | "));
  const pubWords = await bodyOf(pu.page);
  ok("the public page says no one was absent, and names no boy", !/absent/i.test(pubWords) && !/Quill/.test(pubWords), pubWords.slice(0, 400));
  if (SHOTS) { await co.page.screenshot({ path: join(SHOTS, "90-coach-card.png"), fullPage: true }); await pu.page.screenshot({ path: join(SHOTS, "91-public.png"), fullPage: true }); }

  const names = [...SIDE.flatMap((n) => n.split(" ")), ...BOWLERS.map((b) => b.split(" ")[1])];
  const heard = (await spoken()).join(" ");
  ok(`no name was ever said aloud (${(await spoken()).length} sayings)`, heard.length > 0 && !names.some((n) => heard.includes(n)), heard);
  for (const s of seats) ok(`no page errors (${s.label})`, s.errors.length === 0, s.errors.join(" | "));
} catch (e) {
  ok(`the whole match walk threw: ${/** @type {Error} */ (e).message?.slice(0, 300)}`, false);
  if (DEBUG) {
    console.log(/** @type {Error} */ (e).stack?.split("\n").slice(0, 12).join("\n"));
    const s = seats.at(-1);
    if (s) { console.log((await bodyOf(s.page).catch(() => "")).slice(0, 1500)); if (SHOTS) await s.page.screenshot({ path: join(SHOTS, "99-threw.png") }).catch(() => {}); }
  }
} finally {
  await browser.close().catch(() => {});
  api.kill("SIGTERM");
  await pool.end().catch(() => {});
}
if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").split("\n").slice(0, 12).join("\n"));
console.log(`\n${"─".repeat(52)}\nBROWSER WHOLE MATCH SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
