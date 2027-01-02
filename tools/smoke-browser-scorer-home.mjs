#!/usr/bin/env node
/**
 * The scorer's home (GA-I13), in a real browser against the real server,
 * checked against Postgres and IndexedDB:
 *
 *   A. A scorer signs in and lands on his home, not the day sheet. Nothing
 *      on this device to resume. His fixtures: the one he is APPOINTED to
 *      first (a scorer duty naming him, db/34), though it is days later than
 *      the others; then his side's fixtures by start. A live fixture another
 *      device is scoring says so, and offers the pad (whose take-over is the
 *      route), not a claim. Before the toss of the next fixture: the team
 *      sheet missing, with the coach to set it; the ground; the rest.
 *   B. He starts a fixture: the pad claims it. Back home, the fixture says
 *      it is scoring on this device.
 *   C. No signal: he answers the toss and scores; every event is queued on
 *      the phone, none reaches the server. Back home, "Resume on this device"
 *      counts what is still to send — the outbox's own count.
 *   D. Reloaded with no signal (the token is gone with the reload): the
 *      sign-in page, and on it his match, with the same count and score; one
 *      tap reopens the pad on it. Signal back, he signs in and all of it is
 *      sent, once. Signed out, the sign-in page says nothing of it.
 *   E. A scorer with no fixture: Now says so; This week is not drawn.
 *   F. A coach, who also scores, keeps the day sheet.
 *   G. R0, a Pilot Match from the home (the switches on, the scorer granted):
 *      Start Pilot Match opens the pad's own setup; part-way through, Now
 *      draws it on the Board with no player named, and Resume scoring goes
 *      back to the same score; finished on SCRBRD, it is listed under Pilot
 *      Matches, Finished, kept as a sandbox, with no promote action.
 *   H. At 360: no tap under 43.5px, no text under 12px, no sideways scroll,
 *      one column in the day's order.
 *
 * The day sheet's order (lib/scorerDay.js): P0 (only when one applies),
 * Now, Start, Pilot Matches, This week; `data-sections` on the home says
 * which are drawn. A asserts no session (no P0); C and D the offline queue
 * (the P0 card first, the Board from the phone's own log).
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-scorer-home.mjs
 *   BROWSER_SCORER_HOME_DEBUG=1 node tools/smoke-browser-scorer-home.mjs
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
import { sqlAgo } from "./walk-fixture.mjs";

const WEB_PORT = port(5313);
const API_PORT = port(8816);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DEBUG = !!process.env.BROWSER_SCORER_HOME_DEBUG;
const HIL = "11111111-1111-1111-1111-111111111111";
const GROUND = "ffffffff-0000-0000-0000-000000000001";
const COACH_ID = "88888888-0000-0000-0000-000000000004";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-scorer-home-secret",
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

// G turns the Pilot Match's switches on: never against a database that is not on this machine.
refuseUnlessLocal("smoke-browser-scorer-home");
const pool = new pg.Pool({ connectionString: DB });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
const sql = (text, params) => pool.query(text, params);
// A switch on, in a test database, as browser-pilot turns it (db/151's guard wants the purge to exist).
const switchOn = async (key) => {
  const c = await pool.connect();
  try {
    await c.query(`begin;
      create function public.pilot_purge_expired() returns void language sql as '';
      update pilot.switch set enabled = true where key = '${key}';
      drop function public.pilot_purge_expired();
      commit;`);
  } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
};
let pilotOn = false;
await dbq(`update pilot.switch set enabled = false`);
const browser = await chromium.launch({ ...launchOptions() });
const errors = [];

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR/.test(t)) errors.push(`console.error: ${t}`);
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page };
}

const made = { matches: [], users: [], sessions: [] };

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── The walk's own fixtures, written as the owner, as the seed writes them ──
  const scorer = (await dbq(`select id, name from app_user where email = 'scorer@example.invalid'`))[0];
  const fixture = async (opponent, startsSql, status = "scheduled", ground = GROUND) => {
    const id = (await dbq(
      `insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
       values ($1, '1XI', $2, $3, ${startsSql}, 'T20', 20, $4) returning id`, [HIL, opponent, ground, status]))[0].id;
    made.matches.push(id);
    return id;
  };
  // Appointed, and LATER than both of the others: it must still come first.
  const APPT = await fixture("Home Walk Appointed XI", "now() + interval '6 days'");
  await dbq(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'scorer', $3, $4)`,
    [APPT, HIL, scorer.name, scorer.id]);
  // Live, and another device holds the token with a lease that outlasts the walk.
  const OTHER = await fixture("Home Walk Other Device XI", sqlAgo("1 hour"), "live", null);   // on no ground: after 22:00 the next one starts before this one's hours are over
  await dbq(`insert into scoring_session (match_id, school_id, state, epoch, holder_user_id, holder_device, lease_until)
             values ($1, $2, 'active', 1, $3, 'dev-another-phone', now() + interval '2 hours')`, [OTHER, HIL, COACH_ID]);
  made.sessions.push(OTHER);
  // Within the half hour, so its pad is open (db/253): the one he scores. Today still, late in the evening: a match of tomorrow's is asked about before its toss (scorer/toss.jsx).
  const MINE = await fixture("Home Walk Resume XI", "least(now() + interval '20 minutes', (sa_today() + time '23:58') at time zone 'Africa/Johannesburg')");

  const S = await open();
  const { page, ctx } = S;
  const reads = [];
  page.on("request", (r) => { if (r.url().startsWith(API)) reads.push(new URL(r.url()).pathname); });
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
  const outbox = () => page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("scrbrd-outbox", 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("queue")) req.result.createObjectStore("queue"); };
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      const g = db.transaction("queue", "readonly").objectStore("queue").getAllKeys();
      g.onsuccess = () => { db.close(); resolve(g.result); };
      g.onerror = () => { db.close(); resolve(null); };
    };
  }));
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
          await field.fill("B Botha").catch(() => {});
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

  // The service worker serves only what it fetched in control (offline-day does this).
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(() => {});
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(800);

  group("A. A scorer signs in and lands on his home");
  await click(/Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await click(/Scorer/, 4000);
  await click(/^Sign In$/, 5000);
  ok("he lands on the scorer's home, not the day sheet", await home() && (await tid("day-sheet").count()) === 0);
  // Experience pass slice 1 (d): nothing is on this device, but his side's fixture is live, so Now holds it,
  // with its sentence and the pad, in place of "Nothing on this phone to resume" (kept for when nothing of his is live: E).
  ok("nothing on this device, and his side's live fixture is on Now: its sentence and Open the pad",
     await until(async () => (await tid(`now-live-${OTHER}`).count()) === 1)
     && (await tid(`now-live-${OTHER}-sentence`).innerText().catch(() => "")).trim().length > 0
     && /^Open the pad$/.test((await tid(`now-live-${OTHER}-open`).innerText().catch(() => "")).trim()), (await tid("scorer-resume").innerText().catch(() => "")).slice(0, 300));
  ok("...in place of Nothing on this phone to resume", (await tid("scorer-resume-empty").count()) === 0 && (await tid(`resume-${OTHER}`).count()) === 0);
  ok("...and only the live one: a fixture not started stays in This week", (await page.locator('[data-testid^="now-live-"][data-state]:not([data-testid$="-sentence"])').count()) === 1);
  // The day sheet (R0): with no session, nothing on the P0 card; Pilot Matches are switched off, so that section is not drawn.
  const sectionsOf = async () => (await tid("scorer-home").first().getAttribute("data-sections").catch(() => "")) ?? "";
  ok("no session: the sections are his match today, Now, Start and This week, in that order (no P0, no Pilot Matches)",
     await until(async () => (await sectionsOf()) === "today,now,start,week"), await sectionsOf());
  ok("...no P0 card at all", (await tid("scorer-p0").count()) === 0);
  ok("...Start a match is the pad's own setup, and says a Practice Match stays on this phone while Pilot Matches are off",
     /^Start practice match$/.test((await tid("scorer-start-pilot").innerText().catch(() => "")).trim())
     && /stays on this phone/.test(await tid("scorer-start-note").innerText().catch(() => "")), await tid("scorer-start").innerText().catch(() => ""));
  ok("his fixtures are listed", await until(async () => (await tid(`fixture-${APPT}`).count()) === 1 && (await tid(`fixture-${MINE}`).count()) === 1));
  const order = await page.$$eval('[data-testid="scorer-fixture-list"] > li', (ls) => ls.map((l) => ({ id: l.dataset.testid.slice(8), group: l.dataset.group, state: l.dataset.state })));
  if (DEBUG) console.log("[debug] order", JSON.stringify(order));
  const at = (id) => order.findIndex((o) => o.id === id);
  // The practice match day, 2 Jan 2027: today's own match leads the page, its button the strong one.
  const todays = await page.$$eval('[data-testid="scorer-today-list"] > li', (ls) => ls.map((l) => l.dataset.testid.slice(8)));
  ok("today's match leads the page, above Now, and is not listed again", todays.join() === MINE && at(MINE) === -1 && await page.evaluate(() => {
    const top = (t) => document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect().top ?? Infinity;
    return top("scorer-match-today") < top("scorer-resume"); }), JSON.stringify(todays));
  ok("under it, the fixture he is appointed to comes first, though it is six days off", order[0]?.id === APPT && order[0]?.group === "appointed", JSON.stringify(order.slice(0, 3)));
  ok("...and says so", /Appointed to score/i.test(await tid(`fixture-${APPT}-appointed`).innerText().catch(() => "")));
  // Kameel, 17 Dec 2026: the live one is drawn once, on Now, not again under This week.
  ok("then his side's fixtures, by start; the live one is on Now, not again here",
     at(OTHER) === -1 && order.slice(1).every((o) => o.group === "team"), JSON.stringify(order));
  // The list draws before each fixture's scoring-session read answers: wait for
  // the state the read gives, rather than reading the first paint.
  // Redesign slice 13 (§2.2): who holds it, only as the match_duties read gives it to this reader. A scorer
  // holds no user.read, so app_user's policy (db/09) gives him no holder's name: "Someone else", never a guess.
  const holderName = "Someone else";
  ok("...and the coach's name is not on his home", !(await text()).includes((await dbq(`select name from app_user where id = $1`, [COACH_ID]))[0]?.name ?? "\u0000"));
  ok("the live fixture another device holds says so, and who", await until(async () => (await attr(`now-live-${OTHER}`, "data-state")) === "held_other"
     && (await tid(`now-live-${OTHER}-state`).innerText().catch(() => "")).includes(`${holderName} is scoring on another phone`), 10000),
     await tid(`now-live-${OTHER}-state`).innerText().catch(() => ""));
  ok("...and Now's card says it in one line, in place of the paragraph",
     (await tid(`now-live-${OTHER}-state`).innerText().catch(() => "")).trim() === `${holderName} is scoring on another phone`,
     await tid(`now-live-${OTHER}-state`).innerText().catch(() => ""));
  ok("...and offers the pad, whose take-over is the route, not a claim from here",
     /Open the pad/.test(await tid(`now-live-${OTHER}-open`).innerText().catch(() => ""))
     // Its one button is the pad: nothing on the card claims or takes over.
     && (await tid(`now-live-${OTHER}`).locator("button").count()) === 1,
     await tid(`now-live-${OTHER}`).innerText().catch(() => ""));
  // Slice 1 (b): each fixture says its status sentence, the Match Centre's (lib/matchCentre.js statusSentence).
  ok("...and its status sentence, said once, on Now",
     (await tid(`now-live-${OTHER}-sentence`).innerText().catch(() => "")).trim() !== "" && (await tid(`fixture-${OTHER}-sentence`).count()) === 0);
  ok("a fixture still to play says when, or that it has not started",
     /Starts at|Not started|won the toss/.test(`${await tid(`fixture-${MINE}-sentence`).innerText().catch(() => "")} ${await tid(`fixture-${MINE}-state`).innerText().catch(() => "")}`));
  ok("no claim was made by drawing the home",
     (await dbq(`select holder_device from scoring_session where match_id = $1`, [OTHER]))[0]?.holder_device === "dev-another-phone"
     && (await dbq(`select 1 from scoring_session where match_id = any($1::uuid[])`, [[APPT, MINE]])).length === 0);
  ok("today's fixture is not started", (await attr(`fixture-${MINE}`, "data-state")) === "not_started");
  ok("before the toss: today's match, before the one he is appointed to next week", !/Appointed XI/.test(await tid("scorer-prep-match").innerText().catch(() => "")));
  ok("...no team sheet: missing, and the coach sets it",
     (await attr("prep-squad", "data-state")) === "missing" && /the coach sets this/.test(await tid("prep-squad").innerText().catch(() => "")));
  ok("...the ground is on the fixture", (await attr("prep-ground", "data-state")) === "ok");
  ok("...a friendly needs no published conditions", (await attr("prep-conditions", "data-state")) === "ok");
  // The sides of the match he scores today, and no other, are read to be kept for a ground with no signal (db/253;
  // scorer/keptSides.js): what the pad itself reads and saves. The home draws none of it, and nothing more is asked.
  const childReads = reads.filter((r) => /\/api\/read\/(readiness|availability|roster_on|injuries|career)/.test(r));
  ok("nothing about a child's health, availability or record was read for the home", childReads.length === 0, childReads.join(", "));
  const keptNow = () => page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("scrbrd", 1);
    req.onerror = () => resolve([]);
    req.onsuccess = () => { const db = req.result, all = db.transaction("kv", "readonly").objectStore("kv").getAll(IDBKeyRange.bound("kept-side:", "kept-side;")); all.onsuccess = () => { db.close(); resolve(all.result); }; };
  }));
  await until(async () => (await keptNow()).length > 0, 45000);
  const keptRows = await keptNow();
  ok("the one match kept is today's, his to score and not under way", keptRows.length === 1 && keptRows[0].m.id === MINE, JSON.stringify(keptRows.map((k) => k.m.opponent ?? k.m.awayTeam)));
  ok("...each boy a name, an id and a batting hand, no more", keptRows.every((k) => ["home", "away"].every((e) => (k.sides[e].squad ?? []).every((b) => Object.keys(b).sort().join() === "batHand,id,name"))), JSON.stringify(keptRows[0]?.sides?.home?.squad?.[0]));

  // Redesign slice 13 (DESIGN_DIRECTION §3.4 Flow E): one screen, before any toss sheet.
  group("A2. He opens the match another phone holds: who is scoring, the code, the score; nothing claimed");
  await tid(`now-live-${OTHER}-open`).click({ timeout: 5000 });
  ok("the pad opens on the other-phone screen", await until(async () => (await attr("other-phone", "data-kind")) === "another", 10000), (await text()).slice(0, 200));
  ok("...saying who is scoring", (await tid("other-phone-who").innerText().catch(() => "")).trim() === `${holderName} is scoring this match on another phone.`,
     await tid("other-phone-who").innerText().catch(() => ""));
  ok("...with no toss sheet and no keys", (await tid("toss-sheet").count()) === 0 && (await tid("basic-pad").count()) === 0 && !/\bDOT\b/.test(await text()));
  ok("...Enter the handover code, Watch the score and Check again", (await tid("other-phone-code").count()) === 1
     && (await tid("other-phone-watch").count()) === 1 && (await tid("other-phone-check").count()) === 1);
  ok("...and no claim was made", (await dbq(`select holder_device, epoch from scoring_session where match_id = $1`, [OTHER]))[0]?.holder_device === "dev-another-phone");
  await tap("other-phone-code");
  ok("Enter the handover code: the code, and nothing to hand over", (await tid("handover-code-entry").count()) === 1 && (await tid("handover-tab-hand").count()) === 0);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  ok("...closed, the same screen again, still no toss sheet", (await tid("other-phone").count()) === 1 && (await tid("toss-sheet").count()) === 0);
  await tap("other-phone-check", 1500);
  ok("Check again: still held, nothing taken", (await tid("other-phone").count()) === 1
     && (await dbq(`select holder_device from scoring_session where match_id = $1`, [OTHER]))[0]?.holder_device === "dev-another-phone");
  await tap("other-phone-watch", 1500);
  ok("Watch the score: the Match Centre, on this match", await until(async () => (await attr("match-view", "data-match")) === OTHER, 10000)
     && new URL(page.url()).pathname === `/app/matches/${OTHER}`, page.url());
  await page.locator("nav button", { hasText: /^\s*Today\s*$/ }).first().click({ timeout: 5000 }).catch(() => {});
  ok("...and Today is a tap away", await home());

  group("B. He starts today's fixture: the pad claims it, and home says it is on this device");
  await tid(`fixture-${MINE}-open`).click({ timeout: 5000 });
  ok("the pad opens and asks the toss", await until(async () => (await tid("toss-sheet").count()) === 1, 10000), (await text()).slice(0, 200));
  ok("the pad claimed it", await until(async () => (await dbq(`select 1 from scoring_session where match_id = $1 and state = 'active'`, [MINE])).length === 1, 8000));
  // No resume credential on this phone (as offline-day): with no token after the reload below, nothing can send.
  await until(async () => (await dbq(`select 1 from pad_resume_credential where match_id = $1`, [MINE])).length === 1, 6000);
  await page.evaluate(() => new Promise((resolve) => { const q = indexedDB.deleteDatabase("scrbrd-pad"); q.onsuccess = q.onerror = q.onblocked = () => resolve(null); }));
  await exitPad();
  ok("back home", await home());
  ok("today's fixture: scoring on this device", await until(async () => (await attr(`fixture-${MINE}`, "data-state")) === "held_here"),
     await attr(`fixture-${MINE}`, "data-state"));
  ok("...said in words", /scoring on this device/i.test(await tid(`fixture-${MINE}-state`).innerText().catch(() => "")));

  group("C. No signal: he scores, the events queue on the phone, and home counts them");
  await ctx.setOffline(true);
  await tid(`fixture-${MINE}-open`).click({ timeout: 5000 });
  ok("the pad asks the toss", await until(async () => (await tid("toss-sheet").count()) === 1, 10000));
  await tap("toss-won-home"); await tap("toss-decision-bat"); await tap("toss-confirm", 800);
  ok("on the pad", await onPad());
  let tapped = 0;
  for (const f of ["1", "4"]) if (await score(f)) tapped++;
  ok("two balls with no signal", tapped === 2, tapped);
  await afterReads(page, 800);
  const boardC = await board();
  const device = await page.evaluate(() => localStorage.getItem("scrbrd:device-id"));
  const queued = ((await outbox()) ?? []).filter((k) => k.startsWith(`${MINE}:${device}:evt:`)).length;
  ok("events are queued on the phone", queued >= 4, queued);
  ok("...and none reached the server", (await dbq(`select 1 from ball_event where match_id = $1`, [MINE])).length === 0);
  await exitPad();
  ok("back home", await home());
  ok("Resume on this device: today's fixture", await until(async () => (await tid(`resume-${MINE}`).count()) === 1, 8000), (await text()).slice(0, 300));
  ok("...on the one Board, from this phone's own log (5 for 0)", /for 0/.test((await attr(`resume-${MINE}-board`, "aria-label")) ?? ""), await attr(`resume-${MINE}-board`, "aria-label"));
  ok("the P0 card, first: the offline queue, with the outbox's count and Resume scoring",
     await until(async () => (await tid(`p0-queue-${MINE}`).count()) === 1)
     && (await tid(`p0-queue-${MINE}`).innerText().catch(() => "")).startsWith(`${queued} to send`)
     && /Resume scoring/.test(await tid(`p0-queue-${MINE}-open`).innerText().catch(() => "")), await tid("scorer-p0").innerText().catch(() => ""));
  ok("...the sections: P0, Now, Start, This week (its read failed, and it says so)", (await sectionsOf()) === "p0,now,start,week", await sectionsOf());
  ok(`...with what is still to send counted (${queued})`, Number(await attr(`resume-${MINE}`, "data-pending")) === queued
     // Slice 4's sync words: with no signal, "No signal · 6 to send. They're safe on this phone."
     && new RegExp(`^(No signal · )?${queued} to send.*They're safe on this phone`).test(await tid(`resume-${MINE}-pending`).innerText().catch(() => "")),
     `${await attr(`resume-${MINE}`, "data-pending")} · ${await tid(`resume-${MINE}-pending`).innerText().catch(() => "")}`);
  ok("the fixture list did not answer, and says so (not 'none')",
     await until(async () => (await attr("scorer-fixtures-read", "data-state")) === "failed")
     && /Couldn't load/.test(await tid("scorer-fixtures-read").innerText().catch(() => "")));

  group("D. Reloaded with no signal: the sign-in page holds the match, and one tap reopens the pad; signal back, all of it is sent once");
  await page.reload({ waitUntil: "domcontentloaded" });
  await afterReads(page, 2500);
  ok("the sign-in page, and nobody's home drawn without a sign-in", await until(async () => (await tid("login-title").count()) === 1, 10000)
     && (await tid("scorer-home").count()) === 0 && (await tid("os-main").count()) === 0, (await text()).slice(0, 200));
  ok("...with his match on it, first: the same fixture, the same count", await until(async () => Number(await attr(`held-${MINE}`, "data-pending")) === queued, 8000)
     && (await page.locator('[data-testid="held-matches"] [data-testid$="-open"]').count()) === 1
     && await page.evaluate(() => document.querySelector('[data-testid="held-matches"]').getBoundingClientRect().top < document.querySelector('[data-testid="login-title"]').getBoundingClientRect().top),
     (await text()).slice(0, 300));
  ok("...said in words: the sides, no signal, how many to send", /Home Walk Resume XI/.test(await tid(`held-${MINE}`).innerText().catch(() => ""))
     && (await tid(`held-${MINE}-pending`).innerText().catch(() => "")) === `No signal · ${queued} to send. They're safe on this phone.`, await tid(`held-${MINE}`).innerText().catch(() => ""));
  ok("...on the one Board, the same score", /for 0/.test((await attr(`held-${MINE}-board`, "aria-label")) ?? "")
     && boardC.startsWith("5 for 0") && /5 for 0/.test((await attr(`held-${MINE}-board`, "aria-label")) ?? ""), `${await attr(`held-${MINE}-board`, "aria-label")} v ${boardC}`);
  ok("...one tap high enough, nothing under 12px, no sideways scroll", await page.evaluate(() => {
    const box = document.querySelector('[data-testid="held-matches"]');
    return document.documentElement.scrollWidth <= window.innerWidth + 1
      && [...box.querySelectorAll("button")].every((b) => b.getBoundingClientRect().height >= 43.5)
      && [...box.querySelectorAll("*")].every((n) => ![...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) || parseFloat(getComputedStyle(n).fontSize) >= 12);
  }));
  if (process.env.HELD_SHOTS) {
    for (const scheme of ["light", "dark"]) { await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.HELD_SHOTS}/held-${scheme}.png` }); }
    await page.emulateMedia({ colorScheme: null });
  }
  await tap(`held-${MINE}-open`, 2500);
  ok("one tap reopens the pad on the same score", await until(async () => (await board()) === boardC, 10000), `${await board()} v ${boardC}`);
  ok("...the toss is not asked again", (await tid("toss-sheet").count()) === 0);
  ok("...and still nothing sent", (await dbq(`select 1 from ball_event where match_id = $1`, [MINE])).length === 0);
  const ids = ((await outbox()) ?? []).filter((k) => k.startsWith(`${MINE}:${device}:evt:`)).length;
  ok("...and still every event queued, none twice", ids === queued, `${ids} v ${queued}`);

  await ctx.setOffline(false);
  ok("signal back: the pad asks for a sign-in, to send", await until(async () => /Sign in/.test(await tid("sync-banner").innerText().catch(() => "")), 15000), await tid("sync-banner").innerText().catch(() => ""));
  await tap("sync-signin", 1000);
  ok("...the sign-in page, with the pad's own way back and no second card", await until(async () => (await tid("login-back-to-pad").count()) === 1) && (await tid("held-matches").count()) === 0);
  await page.locator("#login-email").fill("scorer@example.invalid");
  await until(async () => !(await page.locator("button", { hasText: /^Sign In$/ }).first().isDisabled().catch(() => true)), 5000);
  await click(/^Sign In$/, 5000);
  ok("signed in: back on the pad, on the same score", await until(async () => (await board()) === boardC, 10000), `${await board()} v ${boardC}`);
  const sentRows = () => dbq(`select count(*)::int as n, count(distinct id)::int as d from ball_event where match_id = $1`, [MINE]);
  ok(`all ${queued} are sent, each once`, await until(async () => (await sentRows())[0].n === queued, 20000), JSON.stringify(await sentRows()));
  await page.waitForTimeout(5000);   // past the pad's own retry (4 s): nothing goes again
  ok("...and none again after", (await sentRows())[0].n === queued && (await sentRows())[0].d === queued, JSON.stringify(await sentRows()));
  ok("...and nothing is left to send", await until(async () => ((await outbox()) ?? []).filter((k) => k.startsWith(`${MINE}:${device}:evt:`)).length === 0, 8000));

  group("D2. Signed out: the log is still on the phone, and the sign-in page says nothing of it");
  await exitPad();
  ok("home, signed in, with the match still to resume", await home() && await until(async () => (await tid(`resume-${MINE}`).count()) === 1, 8000));
  await page.locator('[data-testid="header-account"]').first().click({ timeout: 5000 });
  await tid("header-signout").click({ timeout: 5000 });
  ok("signed out: the sign-in page, with no match on it", await until(async () => (await tid("login-title").count()) === 1) && (await page.waitForTimeout(1500), (await tid("held-matches").count()) === 0));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  ok("...nor after a refresh", (await tid("login-title").count()) === 1 && (await tid("held-matches").count()) === 0);
  await ctx.close();

  group("E. A scorer with no fixture: each section says so in its own words");
  const stamp = Date.now();
  const lone = (await dbq(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Lone Scorer', 'scorer') returning id`,
    [HIL, `lone-scorer-${stamp}@example.invalid`]))[0].id;
  made.users.push(lone);
  // Appointed to one fixture only, and it was played last week: nothing of his is today's or next.
  await dbq(`insert into role_assignment (person_id, role, school_id, team_code, fixture_id) values ($1, 'scorer', $2, null, '77777777-0000-0000-0000-000000000001')`, [lone, HIL]);
  const E = await open();
  const tE = (id) => E.page.locator(`[data-testid="${id}"]`);
  await E.page.locator("button", { hasText: /Get Started|Log In/ }).first().click({ timeout: 5000 }).catch(() => {});
  await E.page.waitForTimeout(500);
  await E.page.fill("#login-email", `lone-scorer-${stamp}@example.invalid`).catch(() => {});
  await E.page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
  let homeE = false;
  for (let i = 0; i < 30 && !homeE; i++) { homeE = (await tE("scorer-home").count()) === 1; if (!homeE) await E.page.waitForTimeout(300); }
  ok("he lands on the scorer's home", homeE, (await E.page.$eval("body", (el) => el.innerText).catch(() => "")).slice(0, 200));
  await afterReads(E.page, 1500);
  ok("Resume: nothing on this device", (await tE("scorer-resume-empty").count()) === 1);
  // R0: This week is drawn only when he has a fixture in it, or its read did not answer.
  ok("This week: not drawn, as he has no fixture (the read answered none)",
     (await tE("scorer-fixtures").count()) === 0 && (await tE("scorer-home").getAttribute("data-sections")) === "now,start",
     await tE("scorer-home").getAttribute("data-sections"));
  ok("...and nothing before the toss", (await tE("scorer-prep").count()) === 0);
  await E.ctx.close();

  group("F. A coach, who also scores, keeps the day sheet");
  const F = await open();
  await F.page.locator("button", { hasText: /Get Started|Log In/ }).first().click({ timeout: 5000 }).catch(() => {});
  await F.page.waitForTimeout(500);
  await F.page.fill("#login-email", "coach@example.invalid").catch(() => {});
  await F.page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
  let sheet = false;
  for (let i = 0; i < 30 && !sheet; i++) { sheet = (await F.page.locator('[data-testid="day-sheet"]').count()) === 1; if (!sheet) await F.page.waitForTimeout(300); }
  ok("the coach lands on the day sheet", sheet && (await F.page.locator('[data-testid="scorer-home"]').count()) === 0);
  await F.ctx.close();


  group("G. A Pilot Match from the home: started there, a live session on the board, finished, kept as a sandbox");
  await switchOn("pilot_sync");
  await sql(`insert into pilot.scorer (user_id) values ($1) on conflict (user_id) do update set ended_at = null`, [scorer.id]);
  pilotOn = true;
  const G = await open();
  const g = G.page;
  const tG = (id) => g.locator(`[data-testid="${id}"]`);
  const tapG = async (id, ms = 350) => { await tG(id).first().click({ timeout: 6000 }); await g.waitForTimeout(ms); };
  const clickG = async (re, ms = 4000) => {
    const l = g.locator("button:not([disabled])", { hasText: re }).first();
    if (!(await l.count())) return false;
    try { await l.click({ timeout: ms }); } catch { return false; }
    await g.waitForTimeout(300);
    return true;
  };
  const untilG = async (fn, ms = 12000) => { for (let t = 0; t < ms; t += 300) { if (await fn()) return true; await g.waitForTimeout(300); } return !!(await fn()); };
  const textG = () => g.$eval("body", (el) => el.innerText).catch(() => "");
  const homeG = () => untilG(async () => (await tG("scorer-home").count()) === 1, 10000);
  const sectionsG = async () => (await tG("scorer-home").first().getAttribute("data-sections").catch(() => "")) ?? "";
  const boardG = async () => ((await g.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / }).first().textContent().catch(() => "")) || "").trim();
  const exitG = async () => {
    for (let i = 0; i < 3 && (await g.locator('[role="dialog"]').count()); i++) { await g.keyboard.press("Escape"); await g.waitForTimeout(400); }
    await g.locator(".os-exit-scorer").first().click({ timeout: 4000 }).catch(() => {});
    await g.waitForTimeout(1200);
  };
  const basicG = async () => {
    if (await tG("basic-pad").count()) return true;
    await tapG("pad-menu"); await tapG("pad-basic-scoring");
    return (await tG("basic-pad").count()) > 0;
  };
  await clickG(/Get Started|Log In/, 5000);
  await g.waitForTimeout(500);
  await clickG(/Scorer/, 4000);
  await clickG(/^Sign In$/, 5000);
  ok("the scorer lands on his home", await homeG());
  await afterReads(g, 1200);
  ok("Start a match: his account sends Pilot Matches, so it says Start Pilot Match",
     await untilG(async () => (await tG("scorer-start").first().getAttribute("data-state").catch(() => null)) === "pilot")
     && /^Start pilot match$/.test((await tG("scorer-start-pilot").innerText().catch(() => "")).trim()), await tG("scorer-start").innerText().catch(() => ""));
  ok("...and the Pilot Matches section is drawn, its empty state saying what a finished one will be",
     (await sectionsG()).split(",").includes("pilots") && /No finished Pilot Match yet/.test(await tG("scorer-pilots-empty").innerText().catch(() => "")), await sectionsG());
  ok("nothing applies yet: no P0 card", (await tG("scorer-p0").count()) === 0 && !(await sectionsG()).startsWith("p0"));

  await tapG("scorer-start-pilot", 1200);
  ok("Start Pilot Match opens the pad's own setup, at its first step, offering Send live",
     await untilG(async () => (await tG("pilot-choice").count()) === 1 && (await tG("practice-page").count()) === 1, 8000), (await textG()).slice(0, 200));
  await tapG("practice-overs-custom");
  await tG("practice-overs-input").fill("1");
  await tG("practice-venue").fill("Home Walk Oval");
  await tG("practice-school-0").fill("Hilton"); await tG("practice-division-0").selectOption("U13"); await tapG("practice-class-0-B");
  await tG("practice-school-1").fill("Kearsney"); await tG("practice-division-1").selectOption("U13"); await tapG("practice-class-1-B");
  await tapG("practice-next");
  const HOME = ["Golf One", "Golf Two", "Golf Three"], AWAY = ["Hotel One", "Hotel Two", "Hotel Three"];
  await tG("practice-paste-0").fill(HOME.join("\n")); await tapG("practice-add-0");
  await tG("practice-paste-1").fill(AWAY.join("\n")); await tapG("practice-add-1"); await tapG("practice-next");
  await g.locator("button[role=radio]", { hasText: "Hilton U13B" }).first().click({ timeout: 4000 });
  await g.locator("button[role=radio]", { hasText: /^Bat$/ }).click({ timeout: 4000 });
  await tapG("toss-confirm");
  await g.locator("button", { hasText: HOME[0] }).first().click({ timeout: 3000 });
  await g.locator("button", { hasText: HOME[1] }).first().click({ timeout: 3000 });
  await tapG("openers-next");
  await g.locator("button", { hasText: AWAY[0] }).first().click({ timeout: 3000 });
  await tapG("setup-start");
  await g.waitForTimeout(1200);
  ok("on the pad, as a Pilot Match", await basicG() && /^Pilot match/.test((await tG("pilot-label").first().innerText().catch(() => "")).trim()));
  for (const k of ["run-1", "run-4", "key-dot"]) await tapG(k);
  const boardMid = await boardG();
  ok("three balls: 5 for 0", /5 for 0/.test(boardMid), boardMid);
  await afterReads(g, 1500);
  await exitG();
  ok("back home", await homeG());
  await afterReads(g, 1200);
  const pid = await untilG(async () => (await g.locator('[data-testid^="resume-pilot-"][data-kind="pilot"]').count()) === 1, 8000)
    ? (await g.locator('[data-testid^="resume-pilot-"][data-kind="pilot"]').first().getAttribute("data-testid")).slice("resume-".length) : null;
  ok("Now: the Pilot Match in progress, labelled one", !!pid && /Pilot match/.test(await tG(`resume-${pid}`).innerText().catch(() => "")), pid);
  ok("...on the one Board, its own score from this phone's log: 5 for 0, 0.3 overs",
     /Scoreboard: Hilton U13B, 5 for 0, 0\.3 overs/.test((await tG(`resume-${pid}-board`).getAttribute("aria-label").catch(() => "")) ?? ""),
     await tG(`resume-${pid}-board`).getAttribute("aria-label").catch(() => ""));
  ok("...and no player named on the home: the board draws no batter or bowler", !/Golf|Hotel/.test(await tG("scorer-home").innerText().catch(() => "")));
  ok("...with Resume scoring", /Resume scoring/.test(await tG(`resume-${pid}-open`).innerText().catch(() => "")));
  ok("the Start entry comes after Now", (await sectionsG()).indexOf("now") < (await sectionsG()).indexOf("start"), await sectionsG());

  await tapG(`resume-${pid}-open`, 2500);
  ok("Resume scoring reopens the pad on the same score", await untilG(async () => /5 for 0/.test(await boardG()), 10000), await boardG());
  await basicG();
  for (const k of ["run-2", "run-6", "run-1"]) await tapG(k);
  ok("the first innings over: 14 for 0", await untilG(async () => (await tG("innings-review").count()) === 1, 6000) && /14 for 0/.test(await boardG()), await boardG());
  await tapG("review-confirm", 800);
  await clickG(/Start 2nd Innings/); await g.waitForTimeout(700);
  await g.locator("button", { hasText: AWAY[0] }).first().click({ timeout: 3000 }); await g.waitForTimeout(400);
  await g.locator("button", { hasText: AWAY[1] }).first().click({ timeout: 3000 }); await g.waitForTimeout(400);
  await g.locator("button", { hasText: HOME[0] }).first().click({ timeout: 3000 }); await g.waitForTimeout(600);
  await basicG();
  for (const k of ["run-6", "run-6", "run-4"]) await tapG(k);
  ok("the target is reached", await untilG(async () => (await tG("innings-review").count()) === 1, 6000));
  await tapG("review-confirm", 1000);
  ok("the result screen, with Finish the match on SCRBRD", await untilG(async () => (await tG("pad-result").count()) === 1 && (await tG("pilot-finish-button").isEnabled().catch(() => false)), 15000),
     (await textG()).slice(-300));
  await tapG("pilot-finish-button", 600);
  ok("finished on SCRBRD", await untilG(async () => (await tG("pilot-finished").count()) === 1, 8000));
  const uuid = pid.slice("pilot-".length);
  ok("...the server says so", (await dbq(`select status from pilot.match where id = $1`, [uuid]))[0]?.status === "finished");
  await exitG();
  ok("back home", await homeG());
  await afterReads(g, 1500);
  ok("Pilot Matches: it is listed, Finished, kept as a sandbox, counted in no figure",
     await untilG(async () => (await tG(`pilot-done-${pid}`).count()) === 1, 8000)
     && /Finished · Kept as a sandbox/.test(await tG(`pilot-done-${pid}-state`).innerText().catch(() => ""))
     && /no figure, standing or record/.test(await tG(`pilot-done-${pid}`).innerText().catch(() => "")), await tG("scorer-pilots").innerText().catch(() => ""));
  ok("...with its own score, and no promote action (R1)", /Hilton U13B 14\/0/.test(await tG(`pilot-done-${pid}`).innerText().catch(() => ""))
     && !/promot/i.test(await tG("scorer-home").innerText().catch(() => "")));
  // Slice 1 (b): after a match, what he scored as a plain record (§3.9): no points, streaks or rankings.
  ok("Your last match: what he scored, as a plain record, all sent",
     await untilG(async () => (await tG("scorer-record-match").count()) === 1, 6000)
     && /You scored \d+ balls?, (no|\d+) corrections?, all sent\./.test(await tG("scorer-record-match-words").innerText().catch(() => "")),
     await tG("scorer-record").innerText().catch(() => "(none)"));
  ok("...and nothing that ranks it", !/point|streak|rank|best|leader/i.test(await tG("scorer-record").innerText().catch(() => "")));
  // Now says it has nothing to resume, or holds his side's live fixture in its place (slice 1, d).
  ok("...and it is no longer on Now", (await tG(`resume-${pid}`).count()) === 0
     && ((await tG("scorer-resume-empty").count()) === 1 || (await g.locator('[data-testid^="now-live-"][data-state]:not([data-testid$="-sentence"])').count()) > 0));
  ok("no sponsor slot on the home (a work mode)", !/sponsor/i.test(await tG("scorer-home").innerHTML().catch(() => "")));


  group("G2. Past its names' date: opened from the home, the purge goes first and nothing writes the names back (review B1)");
  /** This phone's record and log of a Pilot Match, as stored (persist.js: IndexedDB scrbrd/kv). */
  const stored = (id) => g.evaluate(async (k) => {
    const db = await new Promise((res, rej) => { const q = indexedDB.open("scrbrd"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const get = (key) => new Promise((res) => { const q = db.transaction("kv").objectStore("kv").get(key); q.onsuccess = () => res(q.result ?? null); q.onerror = () => res(null); });
    const out = { rec: await get(`pilot:meta:${k}`), log: await get(`pilot:log:${k}`) };
    db.close();
    return out;
  }, id);
  // Its end moved 40 days back, on this phone: the record's dates and every event's time, as if it had ended then.
  await g.evaluate(async ({ k, old }) => {
    const db = await new Promise((res, rej) => { const q = indexedDB.open("scrbrd"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const get = (key) => new Promise((res) => { const q = db.transaction("kv").objectStore("kv").get(key); q.onsuccess = () => res(q.result ?? null); });
    const put = (key, v) => new Promise((res) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, key); t.oncomplete = () => res(null); });
    const rec = await get(`pilot:meta:${k}`), log = await get(`pilot:log:${k}`);
    rec.createdAt = old;
    rec.pilot = { ...rec.pilot, finishedAt: old, serverNamesPurgeAfter: new Date(old + 30 * 864e5).toISOString() };
    log.events = log.events.map((evs) => (evs ?? []).map((e) => ({ ...e, clientTs: old })));
    await put(`pilot:meta:${k}`, rec);
    await put(`pilot:log:${k}`, log);
    db.close();
  }, { k: pid, old: Date.now() - 40 * 864e5 });
  const before = await stored(pid);
  ok("set up: the phone's log still holds the typed names, its date passed", /Golf One/.test(JSON.stringify(before.log)) && !before.rec?.pilot?.namesPurged);
  await tapG(`pilot-done-${pid}-open`, 2500);
  ok("Open the scorecard: the pad opens on its result", await untilG(async () => (await tG("pad-result").count()) === 1, 10000), (await textG()).slice(0, 200));
  await g.waitForTimeout(2500);
  const shown = await textG();
  await exitG();
  await homeG();
  await g.waitForTimeout(1500);
  const after = await stored(pid);
  ok("...the names are gone from the record", after.rec?.pilot?.namesPurged === true && !/Golf|Hotel/.test(JSON.stringify(after.rec)), JSON.stringify(after.rec?.pilot?.namesPurged));
  ok("...and from the saved log: the pad's save did not write them back", !!after.log && !/Golf|Hotel/.test(JSON.stringify(after.log)),
     (JSON.stringify(after.log ?? {}).match(/(Golf|Hotel) \w+/g) ?? []).slice(0, 4).join(", "));
  ok("...nor were they shown on the pad", !/Golf|Hotel/.test(shown), (shown.match(/(Golf|Hotel) \w+/g) ?? []).slice(0, 4).join(", "));

  group("G3. Called off in the first innings: over, off Now, and reopened on its result, never the pad (review re-check 1)");
  await tapG("scorer-start-pilot", 1200);
  await untilG(async () => (await tG("practice-page").count()) === 1, 8000);
  await tapG("practice-overs-custom");
  await tG("practice-overs-input").fill("5");
  await tG("practice-school-0").fill("Hilton"); await tG("practice-division-0").selectOption("U14"); await tapG("practice-class-0-A");
  await tG("practice-school-1").fill("Kearsney"); await tG("practice-division-1").selectOption("U14"); await tapG("practice-class-1-A");
  await tapG("practice-next");
  const K = ["Kilo One", "Kilo Two", "Kilo Three"], M = ["Mike One", "Mike Two", "Mike Three"];
  await tG("practice-paste-0").fill(K.join("\n")); await tapG("practice-add-0");
  await tG("practice-paste-1").fill(M.join("\n")); await tapG("practice-add-1"); await tapG("practice-next");
  await g.locator("button[role=radio]", { hasText: "Hilton U14A" }).first().click({ timeout: 4000 });
  await g.locator("button[role=radio]", { hasText: /^Bat$/ }).click({ timeout: 4000 });
  await tapG("toss-confirm");
  await g.locator("button", { hasText: K[0] }).first().click({ timeout: 3000 });
  await g.locator("button", { hasText: K[1] }).first().click({ timeout: 3000 });
  await tapG("openers-next");
  await g.locator("button", { hasText: M[0] }).first().click({ timeout: 3000 });
  await tapG("setup-start");
  await g.waitForTimeout(1200);
  await basicG();
  await tapG("run-4");
  await afterReads(g, 1500);
  await tapG("pad-menu"); await tapG("pad-play-stopped");
  await tapG("stop-reason-rain"); await tapG("stop-confirm", 800);
  ok("play stopped in the first innings: Call the match off is offered", (await tG("rain-calloff").count()) === 1);
  await tapG("rain-calloff", 1500);
  ok("...the result screen says no result", /No result/.test(await tG("pad-result").innerText().catch(() => "")));
  const pid3 = (await g.evaluate(async () => {
    const db = await new Promise((res, rej) => { const q = indexedDB.open("scrbrd"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const keys = await new Promise((res) => { const q = db.transaction("kv").objectStore("kv").getAllKeys(); q.onsuccess = () => res(q.result); });
    db.close();
    return keys.filter((k) => String(k).startsWith("pilot:meta:pilot-")).map((k) => String(k).slice("pilot:meta:".length));
  })).find((k) => k !== pid) ?? null;
  ok("...called off on SCRBRD", await untilG(async () => (await dbq(`select status from pilot.match where id = $1`, [pid3?.slice("pilot-".length)]))[0]?.status === "abandoned", 15000), pid3);
  await exitG();
  ok("back home", await homeG());
  await afterReads(g, 1500);
  ok("...not on Now: nothing to resume", (await tG(`resume-${pid3}`).count()) === 0, await tG("scorer-resume").innerText().catch(() => ""));
  ok("...listed under Pilot Matches, Called off, kept as a sandbox",
     await untilG(async () => /Called off · Kept as a sandbox/.test(await tG(`pilot-done-${pid3}-state`).innerText().catch(() => "")), 8000),
     await tG("scorer-pilots").innerText().catch(() => ""));
  ok("...and no P0 item for it", (await g.locator(`[data-testid^="p0-"][data-testid$="-${pid3}"]`).count()) === 0);
  await tapG(`pilot-done-${pid3}-open`, 2500);
  ok("reopened from the home: on its result screen", await untilG(async () => (await tG("pad-result").count()) === 1, 10000), (await textG()).slice(0, 200));
  ok("...and no pad: no run key to score with", (await g.locator('[data-testid^="run-"]').count()) === 0 && (await tG("basic-pad").count()) === 0);
  await exitG();
  await homeG();
  group("H. At 360: the same home, nothing under the floors, no sideways scroll");
  await g.setViewportSize({ width: 360, height: 780 });
  await g.waitForTimeout(600);
  const floor = await g.evaluate(() => {
    const root = document.querySelector('[data-testid="scorer-home"]');
    if (!root) return null;
    const small = [], tiny = [];
    for (const el of root.querySelectorAll("button, a[href], input, select, [role=button]")) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5)) small.push(`${el.getAttribute("data-testid") ?? el.textContent?.trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!(n.nodeValue || "").trim() || !n.parentElement) continue;
      if (parseFloat(getComputedStyle(n.parentElement).fontSize) < 12) tiny.push((n.nodeValue || "").trim().slice(0, 30));
    }
    return { small, tiny, sideways: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  ok("every tap in it is 44px or more (>= 43.5)", floor && floor.small.length === 0, JSON.stringify(floor?.small));
  ok("no text in it under 12px", floor && floor.tiny.length === 0, JSON.stringify(floor?.tiny));
  ok("no sideways scroll at 360", floor && !floor.sideways);
  // From the page's top: the pad's result screen, one column at a phone's width since slice 4, can leave the page scrolled on the way back.
  const ys = await g.evaluate(() => ["scorer-resume", "scorer-start", "scorer-pilots"].map((id) => { const el = document.querySelector(`[data-testid="${id}"]`); return el ? el.getBoundingClientRect().top + window.scrollY : -1; }));
  ok("one column, in the day's order: Now, Start, Pilot Matches", ys.every((y) => y >= 0) && ys[0] < ys[1] && ys[1] < ys[2], JSON.stringify(ys));
  await G.ctx.close();

  ok("no application errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  ok(`the browser walk threw: ${e.message?.slice(0, 200)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
} finally {
  // What the walk wrote and can take back. A fixture with a scoring session
  // or an audit row behind it stays (both are kept by design); it is today's,
  // the walk's own, and holds no event.
  for (const id of made.sessions) await dbq(`delete from scoring_session where match_id = $1`, [id]).catch(() => {});
  // G's Pilot Match, and the switches, back as they were. The pilot log is append-only but for a
  // transaction that says it is deleting (db/151), as pilot_delete_one() does.
  if (pilotOn) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('pilot.deleting', 'on', true)");
      await c.query(`delete from pilot.match where owner_user_id = (select id from app_user where email = 'scorer@example.invalid')`);
      await c.query("commit");
    } catch { await c.query("rollback").catch(() => {}); } finally { c.release(); }
    await dbq(`update pilot.scorer set ended_at = now() where user_id = (select id from app_user where email = 'scorer@example.invalid')`).catch(() => {});
  }
  await dbq(`update pilot.switch set enabled = false`).catch(() => {});
  for (const id of made.matches) await dbq(`delete from match_official where match_id = $1`, [id]).catch(() => {});
  // A fixture whose pen was claimed cannot be deleted (db/200): it is called off, never left live.
  for (const p of await retireMatches(dbq, made.matches)) { fail++; console.log("  ✗ teardown:", p); }
  for (const id of made.users) {
    await dbq(`delete from role_assignment where person_id = $1`, [id]).catch(() => {});
    await dbq(`delete from app_user where id = $1`, [id]).catch(() => {});
  }
  await browser.close();
  web.close();
  api.kill("SIGTERM");
  await pool.end();
}

if (errors.length) {
  console.log("\nApplication errors:");
  for (const e of [...new Set(errors)].slice(0, 6)) console.log("  " + e);
}
if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 10).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER SCORER HOME SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
