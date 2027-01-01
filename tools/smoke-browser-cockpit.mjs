#!/usr/bin/env node
/**
 * The coach's match-day cockpit and the intelligence feed, from a browser
 * (SCRBRD-136 / 137 phase A; docs/design/SCRBRD-136-137_coach_cockpit_and_feed.md
 * §9). What the walk proves, with the seed's invented people:
 *
 *   1. WHO GETS IT, by capability and never by title. The walk asks the
 *      policy (roles.mjs, through lib/cockpit.js) which roles pass the entry
 *      rule and which panels each grants, signs in as one of each kind, and
 *      holds the screen to the policy: the coach sees the tab; the assistant
 *      coach sees the load and not the selection signals; the team manager
 *      sees the side and the bus and no load; the physio sees the load and no
 *      side; a scorer, a parent and a pupil see no tab, no card and nothing
 *      that suggests one is missing.
 *   2. WHAT IT NEVER SAYS. The rendered tab and drawer are read against the
 *      real injury rows (the nature, severity, phase, the physio's notes) and
 *      the real reason a family gave for an absence: none appears. No wellness
 *      word, no ratio, no percentage beside a name, no phone number. Restricted
 *      reads "restricted · back <his return date>", and the load reads a word and the
 *      fixed sentence.
 *   3. THE FEED'S EVIDENCE MATCHES THE READS. Every card's count and sentence is
 *      checked against the same reads fetched here, raw, with the coach's own
 *      token, by arithmetic written again in this file.
 *   4. THE LIVE TAB. Our bowlers' overs left are the pad's own sentences
 *      (capWords from the scoring package), the Board, the over strip, the
 *      phases and the wheel draw; a team manager has the same without the
 *      directive's spell line.
 *   5. SEEN. Dismissing hides a card for that person, on that device, across
 *      a reload; a changed answer brings it back; one person's dismissal is
 *      not another's. Nothing is written to the database by it.
 *   6. THE DASHBOARD CARD: the next fixture within seven days, its count equal
 *      to the drawer's, one tap into the tab with the drawer open; none for a
 *      scorer, a parent or a pupil.
 *   6b. THE MATCH-DAY QUEUE, PHASE A0 (docs/design/GA-I09-I11_match_day_queue.md
 *      §3.1, §7, §8): a coach with one fixture in the week sees one card as
 *      before; with two, two cards in order, each saying which, a failed read
 *      said as "Couldn't load X" (never "Nothing needs you"), and a tap on
 *      the second opens THAT fixture's Coach tab; past the first few, the rest
 *      fold under "Later" and make no read until opened. A Readiness row is a
 *      44px tap that opens its fixture's duties.
 *   6d. RECENT MATCHES (pilot item 5): the coach's Dashboard names his side's
 *      last three finished matches, newest first; each one's result and both
 *      totals equal the result read fetched raw with his token; our boys'
 *      runs and wickets are the scorecard's, by hand; the other school's boys
 *      are never named; the two insights are plain counts with the rate held
 *      under thirty balls; "as at" the read. An approved amendment voiding a
 *      six moves the result, the total, the boy's runs and the insight, and
 *      the match says it was corrected. The team manager gets the results and
 *      no boy's figure (no player.performance.read); a parent, a pupil and a
 *      scorer never see the card; no notification is written (D11).
 *   3b. WHERE THIS COMES FROM (GA-I27 slice 1, docs/design/GA-I27_coach_cards.md
 *      §5.1, §7): every card's disclosure, 44px and collapsed until asked;
 *      expanded, its trail's figures equal the same raw reads by arithmetic
 *      written again here, it says when its read answered, the rendered
 *      drawer holds none of the never-words or the five basis words, the
 *      trail is its own lazily loaded chunk, and each link opens the screen
 *      it names. The team manager's trails name no load read.
 *   7. Floors: nothing read under 12px, nothing tapped under 44px, at 390
 *      wide, in both themes; reduced motion respected; no page errors.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-cockpit.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { bowler as bowlerEvent, capWords } from "@scrbrd/scoring";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { retireMatches } from "./retire-match.mjs";
import { ATTACK, PLAY, captainLogs, fixConditions } from "./fixture-captain.mjs";
import { writeEvents } from "./fixture-matchcentre.mjs";
import { entryTable, LOAD_SENTENCE } from "../apps/web/src/lib/cockpit.js";
import { LOAD_NEEDS_STATUS } from "../apps/web/src/lib/loadChip.js";
import { NEVER_ON_THE_COCKPIT } from "../apps/web/src/lib/cockpitNever.js";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { pickTab, tabIds } from "./walk-tabs.mjs";
import { destLocator } from "./walk-nav.mjs";
import { sqlAgo, msAgo } from "./walk-fixture.mjs";

const WEB_PORT = port(4380);
const API_PORT = port(8980);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const PHONE = { width: 390, height: 844 }, DESK = { width: 1366, height: 900 };
// Where a run saves its slice-19 screenshots, when asked to (COCKPIT_SHOTS=<dir>); none otherwise.
const SHOTS = process.env.COCKPIT_SHOTS || null;

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 260)}`); } };
const group = (t) => console.log("\n" + t);
const DEBUG = !!process.env.COCKPIT_DEBUG;
const dbg = (t, v) => { if (DEBUG) console.log(`\n--- ${t}\n${v}`); };

const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";
const BEKKER = "aaaaaaaa-0000-0000-0000-000000000002";
const NAIDOO = "aaaaaaaa-0000-0000-0000-000000000003";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-cockpit-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

const owner = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await owner.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });

// ── API, as a person (the reads the walk checks the screen against) ──
const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email) => (await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-cockpit" } })).body?.token;
const rows = async (token, path) => (await call(`/api/read/${path}`, { token })).body?.rows ?? [];

// ── The clock ──
// The walk needs a fixture TODAY on the SA clock that has not started, with
// a lift meeting still ahead of the server's now() (lift_meet_refusal, db/70).
// Until 22:00 SA time that is tonight at 23:30. From 22:00 there is no such
// time left today, and CI runs at any hour: the fixture is then tomorrow at
// 01:00, and the browser's clock is set just past midnight, so the cockpit
// (which reads "today" from the browser, lib/cockpit.js isMatchDay) sees the
// match day. The server keeps the real clock; the client never checks a
// token's expiry against its own, and the offset is at most two hours.
// Both read the clock as it was when the walk began: a late run that crosses
// midnight SA time must not move the browser a further day past the fixture
// (29 Oct, a run begun at 23:55 lost S4a–S10 to the context opened at 00:01).
const STARTED = Date.now();
const SA_LATE = new Date(STARTED + 2 * 3600e3).getUTCHours() >= 22;
/** The browser's time for a late run: 00:05 SA time the day after the walk began (22:05 UTC that day), or now if later. */
const browserNow = () => {
  const d = new Date(STARTED + 2 * 3600e3);
  return Math.max(Date.now(), Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 22, 5));
};

// ── The browser ──
async function open({ viewport = DESK, scheme = "light", reduced = false } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, reducedMotion: reduced ? "reduce" : "no-preference",
    ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  if (SA_LATE) await ctx.clock.install({ time: browserNow() });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [], refusals = [], scripts = [], asked = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  // Which reads the page asked for, by name (slice 19: a reader without the load read asks no `workload`).
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/read/")) asked.push(u.pathname.slice("/api/read/".length) + u.search); });
  // Which scripts the page fetched, seen from outside it. Not the page's own
  // performance.getEntriesByType("resource"): a late run installs the fake
  // clock above, and its performance object answers every getEntries* call
  // with [] — the trail-chunk check failed on every run from 22:00 SA time.
  page.on("response", (r) => { if (/\.js$/.test(new URL(r.url()).pathname)) scripts.push(new URL(r.url()).pathname); });
  page.on("console", (m) => {
    const t = m.text();
    if (/\[scrbrd\] getData\(/.test(t)) refusals.push(t);
    if (m.type() === "error" && !/Failed to load resource/.test(t)) errors.push(t);
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors, refusals, scripts, asked };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (page) => page.$eval("body", (el) => el.innerText);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 4000 }).catch(() => "");
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2200);
  return (await tid(page, "os-main").count()) === 1;
}
async function go(page, key) {
  const l = (await destLocator(page, key));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1600);
  return true;
}
/** The staff Match Centre, a fixture open. */
async function openMatch(page, id) {
  if (!(await go(page, "matches"))) return false;
  const btn = tid(page, `mc-open-${id}`);
  // Match Centre draws a fixture's card only once its reads answer (matches,
  // staff, grounds, competitions, weather), and on the first opening those
  // queue behind the previous screen's: 1.4-2.3 s measured, against the fixed
  // wait before this look. Give the card up to 10 s to be drawn; one that is
  // never drawn is judged exactly as before.
  await btn.first().waitFor({ timeout: 10000 }).catch(() => {});
  if (!(await btn.count())) return false;
  await btn.click({ timeout: 5000 });
  // The fixture's view is drawn once its chunk and reads arrive, which a busy
  // runner can take past the fixed wait below: give it up to 10 s first.
  await tid(page, "match-view").waitFor({ timeout: 10000 }).catch(() => {});
  await afterReads(page, 1800);
  return (await tid(page, "match-view").count()) === 1;
}
async function coachTab(page) {
  await pickTab(page, "coach").catch(() => {});
  await page.waitForFunction(() => { const t = document.querySelector('[data-testid="mc-coach"]'); return t && !document.querySelector('[data-testid="mc-coach-loading"]'); }, null, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(600);
}
async function openDrawer(page) {
  await tid(page, "coach-signals-open").click({ timeout: 4000 });
  await page.waitForTimeout(400);
  return (await tid(page, "signals").count()) === 1;
}
const cards = (page) => page.$$eval('[data-testid^="signal-"][data-rule]', (els) => els.map((e) => ({
  rule: e.getAttribute("data-rule"), count: Number(e.getAttribute("data-count")), seen: e.getAttribute("data-seen"), text: e.innerText })));
const byRule = (cs, r) => cs.filter((c) => c.rule === r);
/** Open every card's "Where this comes from" (GA-I27), saying what the buttons were before and after. */
async function openTrails(page) {
  const before = await page.$$eval('[data-testid="signals"] article [data-testid^="signal-trail-"]', (els) => ({
    buttons: els.length, collapsedFirst: els.every((e) => e.getAttribute("aria-expanded") === "false"),
    minH: Math.min(...els.map((e) => e.getBoundingClientRect().height)) }));
  const btns = page.locator('[data-testid="signals"] article [data-testid^="signal-trail-"]');
  for (let i = 0; i < before.buttons; i++) await btns.nth(i).click({ timeout: 4000 });
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="evidence-trail"]').length >= n, before.buttons, { timeout: 8000 }).catch(() => {});
  const expanded = await page.$$eval('[data-testid="signals"] article [data-testid^="signal-trail-"]', (els) => els.filter((e) => e.getAttribute("aria-expanded") === "true"
    && document.getElementById(e.getAttribute("aria-controls") ?? "")?.getAttribute("data-testid") === "evidence-trail").length);
  return { ...before, expanded };
}
/** Every open trail, read off the screen: its rule, read, head, line, figures by label, link, and its card's text and source. */
const trails = (page) => page.$$eval('[data-testid="evidence-trail"]', (els) => els.map((e) => {
  const art = e.closest("article");
  const a = e.querySelector('[data-testid="evidence-trail-link"]');
  return { rule: e.getAttribute("data-rule"), read: e.getAttribute("data-read"), head: e.getAttribute("data-head"),
    line: e.querySelector('[data-testid="evidence-trail-line"]')?.innerText ?? "",
    figures: Object.fromEntries([...e.querySelectorAll("dd[data-label]")].map((d) => [d.getAttribute("data-label"), d.innerText.trim()])),
    link: a ? { route: a.getAttribute("data-route"), label: a.innerText } : null,
    text: art?.innerText ?? "", source: (art?.innerText.match(/From (.+?)\. You see it/) ?? [])[1] ?? "" };
}));

/** §3.2 and §3.5 over what is on screen: the main area and the drawer. */
async function floors(page, within = '[data-testid="os-main"], [data-testid="signals"]') {
  return page.evaluate((within) => {
    const small = [], tiny = [];
    for (const root of document.querySelectorAll(within)) {
      for (const n of [root, ...root.querySelectorAll("*")]) {
        if (n.closest(".sr-only")) continue;
        const cs = getComputedStyle(n);
        const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
        if (own && cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
        if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
          const r = n.getBoundingClientRect();
          if (r.height && r.height < 43.5) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
        }
      }
    }
    return { small, tiny };
  }, within);
}

/** A reload loses the session on purpose (the token lives in memory): sign in again and come back to the Coach tab. */
async function backTo(page, email, id, drawer = true) {
  await page.reload({ waitUntil: "networkidle" });
  await afterReads(page, 1500);
  // The reload drops the token: the app comes back at the sign-in page, and the coach signs in again.
  if ((await page.locator("#login-email").count()) > 0) await signIn(page, email);
  const opened = await openMatch(page, id);
  await coachTab(page);
  if (!opened || (await tid(page, "coach-signals-open").count()) === 0) throw new Error(`could not come back to the Coach tab (opened=${opened}): ${(await text(page)).slice(0, 400).replace(/\s+/g, " ")}`);
  if (drawer) await openDrawer(page);
}

const SAFE_WORDS = (t) => t.replaceAll(LOAD_SENTENCE, "");

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ══ The stage ══════════════════════════════════════════════════════════
  group("Set the stage: two live matches, a fixture today with a sheet, a bus, a lift, an answer with a reason");
  const SIX = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, '1XI', 'V Mate Six', 66, 'batter', current_date - interval '19 years') returning id`, [HIL]))[0].id;
  const SEVEN = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, '1XI', 'V Mate Seven', 67, 'bowler', current_date - interval '19 years') returning id`, [HIL]))[0].id;
  const EXTRA = [];
  for (const [i, n] of [[68, "V Mate Eight"], [69, "V Mate Nine"], [70, "V Mate Ten"], [71, "V Mate Eleven"]]) {
    EXTRA.push((await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, '1XI', $3, $2, 'batter', current_date - interval '19 years') returning id`, [HIL, i, n]))[0].id);
  }
  await q(`update player set bowling_style = 'F' where id = $1`, [NAIDOO]);
  const nm = Object.fromEntries((await q(`select id, full_name from player where id = any($1::uuid[])`, [[PILLAY, WHITFIELD, BEKKER, NAIDOO, SEVEN, SIX, ...EXTRA]])).map((r) => [r.id, r.full_name]));
  const ids = { pillay: PILLAY, whitfield: WHITFIELD, bekker: BEKKER, naidoo: NAIDOO, seven: SEVEN, six: SIX };
  const names = { pillay: nm[PILLAY], whitfield: nm[WHITFIELD], bekker: nm[BEKKER], naidoo: nm[NAIDOO], seven: nm[SEVEN], six: nm[SIX] };
  // The captain walk's two live matches (tools/fixture-captain.mjs), written here so that each ball
  // carries its bowler as the pad's server stamps it: the overs, the spells and the week's load
  // then read as they would from a scored match.
  const mk = async (status, startsAt) => (await q(
    `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, '1XI', 'Westville Boys'' High 1XI', $3, 'cricket', 'T20', 20, $4) returning id`, [HIL, WES, startsAt, status]))[0].id;
  const FIELD = await mk("live", new Date(msAgo(3 * 3600e3)).toISOString());
  const BAT = await mk("live", new Date(msAgo(2 * 3600e3) + 1000).toISOString());
  for (const m of [FIELD, BAT]) {
    await fixConditions(q, m);
    await q(`insert into match_squad (match_id, player_id, side, batting_no) values
               ($1, $2, 'home', 1), ($1, $3, 'home', 2), ($1, $4, 'home', 3), ($1, $5, 'home', 4), ($1, $6, 'home', 5), ($1, $7, 'home', 6)`,
      [m, ids.whitfield, ids.bekker, ids.naidoo, ids.pillay, ids.seven, ids.six]);
  }
  const logs = captainLogs({ ids, names });
  const stamped = (log) => { let on = null; return log.map((ev) => { if (ev.kind === "bowler") on = ev.bowler; return ev.kind === "ball" && on && Object.values(ids).includes(on) ? { ...ev, bowler: on } : ev; }); };
  await writeEvents(q, FIELD, stamped(logs.field));
  await writeEvents(q, BAT, stamped(logs.bat));
  // Played "now" so the 7-day week reads them; the log is the same.

  // The fixture on the match day, soon: tonight at 23:30 SA time, or after
  // 22:00 tomorrow at 01:00 with the browser's clock past midnight (above).
  const DAY = (await q(
    `insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, '1XI', 'Verify Cockpit XI',
             case when $2 then (sa_today()::timestamp + interval '1 day' + time '01:00') else (sa_today()::timestamp + time '23:30') end at time zone 'Africa/Johannesburg',
             'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, SA_LATE]))[0].id;
  const SHEET = [WHITFIELD, BEKKER, NAIDOO, PILLAY, SEVEN, SIX, ...EXTRA];
  await q(`insert into match_squad (match_id, player_id, side, batting_no) select $1, p, 'home', n from unnest($2::uuid[]) with ordinality as t(p, n)`, [DAY, SHEET]);
  await q(`insert into match_pitch_report (match_id, school_id, surface, grass, bounce, pace, favours) values ($1, $2, 'firm', 'covered', 'even', 'quick', 'seam')`, [DAY, HIL]);
  await q(`insert into match_weather (match_id, condition, temp_c, rain_chance_pct, forecast, playable) values ($1, 'Showers', 18, 70, 'Rain likely from 14:00', true)`, [DAY]);
  const coachId = (await q(`select id from app_user where email = 'coach@example.invalid'`))[0].id;
  const REASON = "A family funeral in Durban";
  await q(`insert into match_availability (match_id, player_id, school_id, status, reason_kind, note, declared_by)
           values ($1, $2, $3, 'unavailable', 'family', $4, $5)`, [DAY, WHITFIELD, HIL, REASON, coachId]);
  await q(`insert into match_availability (match_id, player_id, school_id, status, declared_by) values ($1, $2, $3, 'available', $4), ($1, $5, $3, 'available', $4)`,
    [DAY, SEVEN, HIL, coachId, SIX]);
  await q(`insert into notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, subject_kind, subject_id)
           values ($1, '1XI', 'team', 'notice', 'low', 'The sheet has changed', 'The sheet for tonight was changed by the selector.', 'news.read', 'match', $2)`, [HIL, DAY]);
  // The bus: a four-seater, and a big one to swap to.
  const SMALL = (await q(`insert into vehicle (school_id, registration, description, kind, capacity) values ($1, 'KZN 4 SEAT', 'Verify four-seater', 'van', 4) returning id`, [HIL]))[0].id;
  const BIG = "4e111111-0000-0000-0000-000000000001";
  // The bus leaves two and a half hours before the start: 21:00, or 22:30 on a late run.
  const TRIP = (await q(`insert into trip (match_id, school_id, vehicle_id, depart_at, pickup) select $1, $2, $3, starts_at - interval '150 minutes', 'the Chapel car park' from match where id = $1 returning id`, [DAY, HIL, SMALL]))[0].id;
  const BUS_AT = SA_LATE ? "22:30" : "21:00";
  ok("the stage is set", !!DAY && !!TRIP);
  const reads0 = (await q(`select count(*)::int n from notification_read`))[0].n;

  // The lift: one boy arrives by lift, the lift is late and not marked as leaving.
  const head = await login("principal@example.invalid"), driver = await login("parent.whitfield@example.invalid"), mum = await login("parent.bekker@example.invalid");
  await q(`insert into feature_grant (key, school_id, granted, note) values ('lift_club', $1, true, 'browser-cockpit: ' || clock_timestamp()::text) on conflict (key, school_id) do update set granted = true, note = excluded.note`, [HIL]);
  await call("/api/lifts/policy", { method: "POST", token: head, body: { schoolId: HIL, requiresClearance: false, body: "Lifts are arranged between families; the school facilitates and does not operate them. A driver undertakes that she holds a licence, that the car is insured and roadworthy, and that every boy wears a belt." } });
  const card = (await q(`select id from emergency_contact where player_id = $1 and active order by priority limit 1`, [WHITFIELD]))[0];
  await call("/api/lifts/declaration", { method: "POST", token: driver, body: { schoolId: HIL, vehicle: "silver Toyota Fortuner", registration: "nd 123-456", seats: 3,
    licenceHeld: true, insured: true, roadworthy: true, belts: true, codeAcknowledged: true, contactId: card.id } });
  const startsAt = new Date((await q(`select starts_at from match where id = $1`, [DAY]))[0].starts_at);
  const at = (min) => new Date(startsAt.getTime() + min * 60000).toISOString();
  // The outbound meeting must be ahead of now and before the start
  // (lift_meet_refusal, db/70). 105 minutes before the start is in the past
  // after 21:45 SA time, when CI can well be running: then meet halfway
  // between now and the start. The walk makes the lift late below anyway.
  const meetOut = Date.parse(at(-105)) > Date.now() + 60e3 ? at(-105)
    : new Date(Date.now() + (startsAt.getTime() - Date.now()) / 2).toISOString();
  const offer = await call(`/api/matches/${DAY}/lifts`, { method: "POST", token: driver, body: { legs: [
    { leg: "out", seats: 3, meetKind: "school", meetAt: meetOut }, { leg: "back", seats: 3, meetKind: "ground", meetAt: at(300) }] } });
  const OUT = offer.body?.offers?.find((o) => o.leg === "out")?.id;
  const seat = await call(`/api/lifts/${OUT}/seats`, { method: "POST", token: mum, body: { playerId: BEKKER } });
  await call(`/api/lifts/${OUT}/accept`, { method: "POST", token: driver, body: { seatIds: [seat.body?.seatId] } });
  await q(`update lift_offer set meet_at = now() - interval '3 hours' where id = $1`, [OUT]);
  ok("a lift is arranged for one boy and is late", !!OUT && !!seat.body?.seatId);

  // Two more staff, appointed to the 1XI: nobody the seed has.
  for (const [email, name, role] of [["assist.cockpit@example.invalid", "A Assistant", "assistantcoach"], ["manager.cockpit@example.invalid", "T Manager", "teammanager"]]) {
    await q(`insert into app_user (school_id, email, name, role, teams) values ($1, $2, $3, $4, '{1XI}')`, [HIL, email, name, role]);
    await q(`insert into role_assignment (person_id, role, school_id, team_code) select id, $2, school_id, '1XI' from app_user where email = $1`, [email, role]);
  }
  // What must never appear, read from the rows themselves.
  const inj = await q(`select injury_type, severity, phase, notes, physio from injury`);
  const NEVER_VALUES = [...inj.flatMap((r) => [r.injury_type, r.notes, r.physio]), REASON, "family funeral", "Durban"].filter(Boolean);
  const PHONE_NO = /\+?27[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}|\b0\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/;
  const leaks = (t) => [...NEVER_VALUES.filter((v) => t.includes(v)), ...(SAFE_WORDS(t).match(NEVER_ON_THE_COCKPIT) ?? []), ...(t.match(PHONE_NO) ?? []),
    ...(/\b(hamstring|impingement|rehab|sprain|physio)\b/i.test(t) ? ["clinical word"] : []), ...(t.includes(REASON) ? [] : [])];

  // ══ 1 · Who gets it ═════════════════════════════════════════════════════
  group("Who gets it: by capability, the policy's table held to the screen");
  const table = Object.fromEntries(entryTable().map((r) => [r.role, r]));
  const PERSONAS = [
    ["coach", "coach@example.invalid", "coach"], ["assistant coach", "assist.cockpit@example.invalid", "assistantcoach"],
    ["team manager", "manager.cockpit@example.invalid", "teammanager"], ["physio", "medical@example.invalid", "medical"],
    ["director of sport", "sarah@example.invalid", "directorofsport"],
  ];
  const seen = {};
  for (const [label, email, role] of PERSONAS) {
    const s = await open({ viewport: PHONE });
    const signed = await signIn(s.page, email);
    const entered = await openMatch(s.page, DAY);
    const tabs = entered ? await tabIds(s.page) : [];
    const want = table[role];
    ok(`${label}: signs in and opens the fixture`, signed && entered);
    ok(`${label}: the policy says ${want.enters ? "enters" : "does not enter"}; the screen has ${tabs.includes("coach") ? "the tab" : "no tab"}`, tabs.includes("coach") === !!want.enters, tabs.join());
    if (want.enters) {
      // Slice 10 (question 7): on a phone his strip is Coach, Summary, Scorecard; Commentary leads the More menu.
      ok(`${label}: the Coach tab leads the strip, then Summary and Scorecard, the rest under More`, tabs.join() === "coach,summary,scorecard,commentary,partnerships,analytics,details", tabs.join());
      ok(`${label}: before the first ball the fixture opens on the Coach tab`, await tid(s.page, "mc-tab-coach").getAttribute("aria-selected").catch(() => null) === "true");
      await coachTab(s.page);
      const p = want.panels;
      const have = { day: await tid(s.page, "coach-day").count() === 1, side: await tid(s.page, "coach-side").count() === 1, load: await tid(s.page, "coach-week").count() === 1 };
      ok(`${label}: the day panel follows fixture.read (${p.day})`, have.day === p.day);
      ok(`${label}: the side panel follows availability.read + team.read (${p.side})`, have.side === p.side);
      ok(`${label}: the load panel follows player.workload.read (${p.load})`, have.load === p.load);
      const lifts = await tid(s.page, "coach-day-bus").count();
      ok(`${label}: the bus line follows transport.read (${p.bus})`, (lifts === 1) === p.bus, `${lifts}`);
      seen[label] = { panels: p, tabText: await inner(s.page, "mc-panel-coach") };
    }
    ok(`${label}: no page errors, no scoping refusals`, s.errors.length === 0 && s.refusals.length === 0, [...s.errors, ...s.refusals].join(" | "));
    await s.ctx.close();
  }
  for (const [label, email] of [["scorer", "scorer@example.invalid"], ["spectator", "watcher@example.invalid"], ["analyst", "analyst@example.invalid"]]) {
    const s = await open({ viewport: PHONE });
    await signIn(s.page, email);
    const entered = await openMatch(s.page, DAY);
    const tabs = entered ? await tabIds(s.page) : [];
    ok(`${label}: no tab, and the six as built`, entered && tabs.join() === "summary,scorecard,commentary,partnerships,analytics,details", tabs.join());
    await go(s.page, "dashboard");
    ok(`${label}: no card on the Dashboard`, (await tid(s.page, "day-matchday").count()) === 0);
    ok(`${label}: nothing on the page says Coach or Signals`, !/\bCoach\b|Signals \(/.test(await text(s.page).catch(() => "")));
    await s.ctx.close();
  }
  {
    const s = await open({ viewport: PHONE });
    await signIn(s.page, "parent@example.invalid");
    ok("a parent: no card on Home", (await tid(s.page, "day-matchday").count()) === 0);
    await go(s.page, "fixtures");
    await tid(s.page, `live-row-${FIELD}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(s.page, 2000);
    const tabs = await tabIds(s.page);
    ok("a parent: the live match has the six tabs and no Coach", tabs.length > 0 && !tabs.includes("coach"), tabs.join());
    await s.ctx.close();
    const p = await open({ viewport: PHONE });
    await signIn(p.page, "pillay@example.invalid");
    ok("a pupil: no card on Home", (await tid(p.page, "day-matchday").count()) === 0);
    await go(p.page, "mymatches");
    await tid(p.page, `live-row-${FIELD}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(p.page, 2000);
    const tabs2 = await tabIds(p.page);
    ok("a pupil: the live match has the six tabs and no Coach", tabs2.length > 0 && !tabs2.includes("coach"), tabs2.join());
    await p.ctx.close();
  }

  // ══ 2 · The coach, before the match ═════════════════════════════════════
  group("The coach's tab, before the first ball: the day, the side, the week");
  const coach = await login("coach@example.invalid");
  const c = await open({ viewport: PHONE });
  ok("the coach signs in", await signIn(c.page, "coach@example.invalid"));
  ok("...and opens tonight's fixture", await openMatch(c.page, DAY));
  // Slice 10 (question 7, Flow A): the page opens on the Coach tab before the first ball, within one screen of the
  // top: one row under the header (Back and the page's tools), the match, the tabs. No Matches bar above it, no
  // "Before the toss" card the match line already says, and no Open scorer: he may score it but is not scoring it.
  ok("SLICE 10: it opens on the Coach tab, the first in his strip", await tid(c.page, "mc-tab-coach").getAttribute("aria-selected").catch(() => null) === "true"
     && (await c.page.$$eval('[role="tablist"][data-testid="mc-tabs"] [role="tab"]', (els) => els.map((e) => e.getAttribute("data-testid")))).join() === "mc-tab-coach,mc-tab-summary,mc-tab-scorecard");
  ok("...the address is the fixture's own, with no tab segment", new URL(c.page.url()).pathname === `/app/matches/${DAY}`, c.page.url());
  ok("...one row under the header: Back and the tools, and no Matches bar", await tid(c.page, "mc-top-row").count() === 1 && await tid(c.page, "home-frame").count() === 0);
  ok("...no Before the toss card", await tid(c.page, "mc-pretoss").count() === 0);
  ok("...and no Open scorer: he is not the one scoring it", await tid(c.page, "mc-enter-scoring").count() === 0);
  {
    const top = await c.page.evaluate(() => {
      const t = document.querySelector('[data-testid="mc-coach"]');
      return t ? Math.round(t.getBoundingClientRect().top + window.scrollY) : null;
    });
    ok(`...the Coach tab's content starts within one phone screen of the top (${top}px of 844)`, top != null && top < 844, String(top));
  }
  await coachTab(c.page);
  const tab = await inner(c.page, "mc-panel-coach");
  dbg("COACH TAB (before)", tab);
  ok("the label names the side", /^COACH/i.test(await inner(c.page, "mc-coach-label")), await inner(c.page, "mc-coach-label"));
  const day = await inner(c.page, "coach-day");
  ok("THE DAY: the overs and the pitch, in words", /20 overs/.test(day) && /firm, good grass cover, even bounce, quick pace/.test(day), day);
  // Slice 10 (Flow A): the weather is the header's to say, once (its match line); the day does not repeat it.
  const headLine = await inner(c.page, "mc-match-line");
  ok(`...the weather, in words, said once: in the header's line ("${headLine}")`, /18° showers/i.test(headLine) && !/18°/.test(day), `${headLine} | ${day}`);
  // SCORER_MISSING D2 (db/195): where the server gives the coach the derived "Scorers" line, it says so, and the
  // umpires' line does not say it a second time; with no line, the umpires' line says it as before.
  {
    const scorersSaid = await inner(c.page, "coach-day-scorers").catch(() => "");
    ok("...no umpire and no scorer on record, said", /Umpires: none on record/.test(day)
       && (scorersSaid ? /^(Scorers: none on record yet|No one is scoring on SCRBRD)/.test(scorersSaid) && !/no scorer on record/.test(day)
                       : /no scorer on record/.test(day)), day);
  }
  const bus = await inner(c.page, "coach-day-bus");
  ok(`...the bus leaves at ${BUS_AT} on the SA clock, whatever the browser's zone`, bus.includes(`Bus ${BUS_AT} `), bus);
  ok("...the bus: four seats, ten named, one arriving by lift", /4 seats/.test(bus) && /10 named/.test(bus) && /1 arriving by lift/.test(bus), bus);
  ok("...and the lift as a head count: no driver, no boy's name beside it", !/Whitfield|Bekker|Fortuner/.test(bus + day), bus);

  // The return dates are the seed's, relative to the day it ran (db/98:
  // current_date + 9 and + 16), so they are read, not pinned. The screen
  // writes them "11 Oct" (lib/cockpit.js shortDate).
  const backOn = Object.fromEntries((await q(`select player_id::text as id, to_char(rtw_date, 'FMDD Mon') as d from injury where player_id = any($1::uuid[]) and restricted`, [[BEKKER, PILLAY]])).map((r) => [r.id, r.d]));
  const sideRows = await c.page.$$eval('[data-testid^="coach-side-"][data-state]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("coach-side-", ""), state: e.getAttribute("data-state"), text: e.innerText })));
  ok("THE SIDE: ten named, in batting order", sideRows.length === 10 && sideRows[0].id === WHITFIELD, sideRows.length);
  ok(`...Bekker reads restricted and the date he is back (${backOn[BEKKER]}), nothing more`, /restricted/.test(sideRows.find((r) => r.id === BEKKER)?.text ?? "") && (sideRows.find((r) => r.id === BEKKER)?.text ?? "").includes(`back ${backOn[BEKKER]}`), sideRows.find((r) => r.id === BEKKER)?.text);
  ok(`...Pillay too, back ${backOn[PILLAY]}`, (sideRows.find((r) => r.id === PILLAY)?.text ?? "").includes(`back ${backOn[PILLAY]}`), sideRows.find((r) => r.id === PILLAY)?.text);
  ok("...Whitfield reads unavailable, with no reason", sideRows.find((r) => r.id === WHITFIELD)?.state === "unavailable" && !/funeral|family|Durban/i.test(sideRows.find((r) => r.id === WHITFIELD)?.text ?? ""), sideRows.find((r) => r.id === WHITFIELD)?.text);
  ok("...Naidoo has not answered, in words", sideRows.find((r) => r.id === NAIDOO)?.state === "unanswered" && /no answer/.test(sideRows.find((r) => r.id === NAIDOO).text));
  ok("...the foot counts them", /10 named · 5 to chase · 1 unavailable · 2 restricted/.test(await inner(c.page, "coach-side-foot")), await inner(c.page, "coach-side-foot"));

  const wk = await inner(c.page, "coach-week");
  const weekRows = await c.page.$$eval('li[data-testid^="coach-week-"]', (els) => els.map((e) => e.innerText));
  ok("OUR BOWLERS THIS WEEK: the word, with the fixed sentence beneath", weekRows.length >= 3 && /spike|rising|steady|light|rested|too little to say|no load/i.test(weekRows.join(" ")) && wk.includes(LOAD_SENTENCE), wk);
  // SLICE 19 (DESIGN_DIRECTION_SLICES §4): each pace bowler's week is one chip, its words written again
  // here from the coach's own raw read; a restricted boy's status line stands in its place.
  /** @type {{want: {id: string, text: string, warn: boolean}[], team: {id: string, text: string}[], restricted: string[], back: Record<string, string>}} */
  const s19 = { want: [], team: [], restricted: [], back: {} };
  {
    const raw = (await rows(coach, "workload?teamCode=1XI")).filter((w) => w.pace === true && SHEET.includes(w.player_id));
    // The year is said when it is not the page's own, and a late run's page may be past midnight on 31 December.
    const YEAR = new Date((SA_LATE ? browserNow() : Date.now()) + 2 * 3600e3).getUTCFullYear();
    const backDay = Object.fromEntries((await q(`select player_id::text as id, to_char(rtw_date, 'Dy FMDD Mon') || case when extract(year from rtw_date) <> $2::int then ' ' || extract(year from rtw_date)::int else '' end as d
                                                  from injury where player_id = any($1::uuid[]) and restricted`, [[BEKKER, PILLAY], YEAR])).map((r) => [r.id, r.d]));
    const chips = await c.page.$$eval('[data-testid^="coach-week-chip-"]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("coach-week-chip-", ""),
      text: e.innerText.trim(), tone: e.getAttribute("data-tone"), mark: !!e.querySelector("svg"), tag: e.tagName, color: getComputedStyle(e).color })));
    const statuses = await c.page.$$eval('[data-testid^="coach-week-status-"]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("coach-week-status-", ""), text: e.innerText.trim() })));
    const label = (w) => w[0].toUpperCase() + w.slice(1);
    const want = raw.filter((w) => !backDay[w.player_id] && ["no load", "rested", "too little to say", "light", "steady", "rising", "spike"].includes(w.load_word))
      .map((w) => ({ id: w.player_id, text: `${label(w.load_word)}${w.estimated_7d ? " (estimate)" : ""} · ${w.overs_7d ?? 0} over${(w.overs_7d ?? 0) === 1 ? "" : "s"} this week`, warn: ["rising", "spike"].includes(w.load_word) }));
    dbg("WEEK", JSON.stringify({ raw: raw.map((w) => [w.full_name, w.load_word, w.overs_7d]), chips, statuses }));
    ok(`SLICE 19: one chip per pace bowler who is not restricted (${want.length}), and no other`, want.length >= 2 && chips.length === want.length && want.every((x) => chips.some((y) => y.id === x.id)), JSON.stringify(chips));
    ok("...each chip's words are the read's word and count: 'Spike · 4 overs this week'", want.every((x) => chips.find((y) => y.id === x.id)?.text === x.text), JSON.stringify({ want, chips }));
    ok("...rising and spike in the warning tone with the mark, the rest neutral and unmarked", want.every((x) => { const y = chips.find((z) => z.id === x.id); return y && y.tone === (x.warn ? "warning" : "neutral") && y.mark === x.warn; }), JSON.stringify(chips));
    ok("...a chip is a label, not a button", chips.every((y) => y.tag === "SPAN") && await c.page.$$eval('[data-testid^="coach-week-chip-"] button, button[data-testid^="coach-week-chip-"]', (e) => e.length) === 0);
    const restrictedPace = raw.filter((w) => backDay[w.player_id]);
    ok(`...a restricted boy (${restrictedPace.length}) shows "Restricted · back <day>" in place of his chip, and no chip`, restrictedPace.length >= 1
       && restrictedPace.every((w) => statuses.find((s) => s.id === w.player_id)?.text === `Restricted · back ${backDay[w.player_id]}` && !chips.some((y) => y.id === w.player_id)), JSON.stringify({ statuses, backDay }));
    ok("...the decided sentence once under the list", wk.split(LOAD_SENTENCE).length === 2, wk);
    ok("...no ratio behind any word", !/\d\.\d|ratio|acwr/i.test(SAFE_WORDS(wk)), wk);
    s19.want = want; s19.restricted = restrictedPace.map((w) => w.player_id); s19.back = backDay;

    // The team sheet's picker: the same chip beside each of those boys, the same words, the sentence once.
    await tid(c.page, "pick-side-open").click({ timeout: 4000 }).catch(() => {});
    await tid(c.page, "pick-side").waitFor({ timeout: 8000 }).catch(() => {});
    await c.page.waitForFunction(() => !document.querySelector('[data-testid="pick-side-loading"]'), null, { timeout: 8000 }).catch(() => {});
    await c.page.waitForTimeout(400);
    const pc = await c.page.$$eval('[data-testid^="pick-load-"][data-word]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("pick-load-", ""), text: e.innerText.trim(), tone: e.getAttribute("data-tone") })));
    // The picker lists the whole team, so every pace boy the read returned for it, not only the sheet's.
    const pickRestricted = new Set(await c.page.$$eval('[data-testid^="pick-state-"]', (els) => els.filter((e) => /^restricted/.test(e.innerText.trim())).map((e) => e.getAttribute("data-testid").replace("pick-state-", ""))));
    const wantPick = (await rows(coach, "workload?teamCode=1XI")).filter((w) => w.pace === true && !pickRestricted.has(w.player_id) && ["no load", "rested", "too little to say", "light", "steady", "rising", "spike"].includes(w.load_word))
      .map((w) => ({ id: w.player_id, text: `${label(w.load_word)}${w.estimated_7d ? " (estimate)" : ""} · ${w.overs_7d ?? 0} over${(w.overs_7d ?? 0) === 1 ? "" : "s"} this week` }));
    ok(`SLICE 19, the picker: a chip for each of the team's ${wantPick.length} pace bowlers who is not restricted, the same words as the tab's`,
       wantPick.length >= want.length && pc.length === wantPick.length && wantPick.every((x) => pc.find((y) => y.id === x.id)?.text === x.text)
       && want.every((x) => pc.find((y) => y.id === x.id)?.text === x.text), JSON.stringify({ pc, wantPick }));
    s19.team = wantPick;
    ok("...a restricted boy keeps his status line and has no chip", pickRestricted.size >= 1 && [...pickRestricted, ...s19.restricted].every((id) => !pc.some((y) => y.id === id)) && /restricted/.test(await inner(c.page, `pick-state-${BEKKER}`)));
    ok("...the decided sentence once", await tid(c.page, "pick-load-sentence").count() === 1 && (await text(c.page)).split(LOAD_SENTENCE).length === 3, "(once in the picker, once on the tab behind it)");
    const fp = await floors(c.page, '[data-testid="pick-side"]');
    ok(`...at 390: nothing under 12px (${fp.small.length}), nothing tapped under 44px (${fp.tiny.length})`, fp.small.length === 0 && fp.tiny.length === 0, [...fp.small, ...fp.tiny].slice(0, 4).join(" · "));
    if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/picker-390.png` });
    await tid(c.page, "pick-side-close").click({ timeout: 4000 }).catch(() => {});
    await c.page.waitForTimeout(300);
    if (SHOTS) await tid(c.page, "coach-week").first().screenshot({ path: `${SHOTS}/coach-week-390.png` }).catch(() => {});
  }
  ok("...a limit beside each, with its clause", /\d a spell, \d+ a day/.test(wk), wk);

  const full = await text(c.page);
  const bad = leaks(full);
  ok(`NEVER: no injury nature, severity, physio note, reason for an absence, wellness word, ratio, percentage or phone number anywhere on the screen (${bad.length})`, bad.length === 0, bad.join(" | "));
  ok("...the 'Signals' button carries a count", /Signals \(\d+\)/.test(await inner(c.page, "coach-signals-open")));
  const f1 = await floors(c.page);
  ok(`phone, daylight: nothing under 12px (${f1.small.length}), nothing tapped under 44px (${f1.tiny.length})`, f1.small.length === 0 && f1.tiny.length === 0, [...f1.small, ...f1.tiny].slice(0, 4).join(" · "));

  // ══ 3 · The drawer: the feed's evidence against the reads ═══════════════
  group("The feed: every card's evidence equals the reads, fetched raw with the coach's own token");
  ok("the drawer opens", await openDrawer(c.page));
  const cs = await cards(c.page);
  dbg("CARDS", cs.map((x) => `${x.rule} [${x.count}] ${x.text.replace(/\n+/g, " | ")}`).join("\n"));
  const rawSquad = await rows(coach, `match_squad?matchId=${DAY}`);
  const rawTrips = await rows(coach, `trips?matchId=${DAY}`);
  const rawReady = await rows(coach, `readiness?matchId=${DAY}`);
  const rawLifts = (await call(`/api/matches/${DAY}/lifts/expected`, { token: coach })).body?.rows ?? [];
  const rawWeather = (await rows(coach, "weather")).find((w) => w.match_id === DAY);
  const rawDuties = await rows(coach, `match_duties?matchId=${DAY}`);
  const rawWork = await rows(coach, "workload?teamCode=1XI");
  const rawNotes = await rows(coach, "notifications");
  const home = rawSquad.filter((r) => r.side === "home");
  const sheetIds = new Set(home.map((r) => r.player_id));
  const byLift = new Set(rawLifts.map((r) => r.playerId).filter((id) => sheetIds.has(id))).size;
  const cap = rawTrips.filter((t) => t.state !== "cancelled").reduce((n, t) => n + t.capacity, 0);
  const travelling = home.length - byLift;

  const s1 = byRule(cs, "S1");
  ok("S1: the bus is short, by the arithmetic of the reads", s1.length === 1 && s1[0].count === travelling - cap && travelling > cap, `${JSON.stringify(s1)} v ${travelling}-${cap}`);
  ok(`S1: says "Bus seats ${cap} · ${home.length} named, ${byLift} by lift → ${travelling} travelling"`, s1[0]?.text.includes(`Bus seats ${cap} · ${home.length} named, ${byLift} by lift → ${travelling} travelling`), s1[0]?.text);
  ok("S1: names nobody", !/Whitfield|Bekker|Naidoo/.test(s1[0]?.text ?? ""));

  const s3 = byRule(cs, "S3");
  const wantS3 = rawReady.filter((r) => r.selected && (r.state === "restricted" || r.state === "unavailable" || r.declared_status === "needs_reconfirming"));
  ok(`S3: one card per picked boy who is restricted, unavailable or asked again (${wantS3.length})`, s3.length === wantS3.length && wantS3.length >= 3, `${s3.length} v ${wantS3.length}`);
  ok(`S3: Bekker restricted · back ${backOn[BEKKER]}, Whitfield unavailable`, s3.some((x) => x.text.includes(`Bekker · restricted · back ${backOn[BEKKER]}`)) && s3.some((x) => /Whitfield · on the sheet · marked unavailable/.test(x.text)), s3.map((x) => x.text).join(" | "));
  ok("S3: no reason and no nature on any", s3.every((x) => leaks(x.text).length === 0), s3.map((x) => leaks(x.text)).flat().join());

  const s4 = byRule(cs, "S4a");
  const lateOffers = new Set(rawLifts.filter((r) => r.notLeft).map((r) => r.offerId)).size;
  ok("S4a: one lift not marked as leaving, as a head count", s4.length === 1 && lateOffers === 1 && s4[0].count === byLift && /1 arriving by lift/.test(s4[0].text) && /1 lift not marked as leaving/.test(s4[0].text), JSON.stringify(s4));
  ok("S4a: no name, no driver, no number", !/Bekker|Whitfield|Fortuner|\d{3} \d{3}/.test(s4[0]?.text ?? ""));
  ok("S4b: not the coach's (the office's, by name)", byRule(cs, "S4b").length === 0);

  const s6 = byRule(cs, "S6");
  ok(`S6: the sheet is thin (${home.filter((r) => !r.twelfth).length} named)`, s6.length === 1 && s6[0].count === home.filter((r) => !r.twelfth).length && /10 named · a side needs 11/.test(s6[0].text), JSON.stringify(s6));
  const s7 = byRule(cs, "S7");
  const none = rawReady.filter((r) => r.declared_status == null).length, again = rawReady.filter((r) => r.declared_status === "needs_reconfirming").length;
  ok(`S7: ${none} have not answered, as a count and not a name`, s7.length === 1 && s7[0].count === none + again && new RegExp(`${none} have not answered`).test(s7[0].text) && !/Naidoo|Pillay/.test(s7[0].text), `${JSON.stringify(s7)} v ${none}/${again}`);
  const s8 = byRule(cs, "S8");
  const wantS8 = ["scorer", "umpire"].filter((d) => !rawDuties.some((r) => r.duty === d));
  ok("S8: no scorer and no umpire on record, one card each", s8.length === wantS8.length && wantS8.length === 2 && s8.every((x) => /No (scorer|umpire) on record for/.test(x.text)), JSON.stringify(s8));
  const s9 = byRule(cs, "S9");
  ok(`S9: the weather read's own words (${rawWeather?.forecast})`, s9.length === 1 && s9[0].text.includes(rawWeather.forecast) && /70 in 100 chance of rain/.test(s9[0].text), JSON.stringify(s9));
  ok("S10: no conditions set for the fixture, said as the document says it", byRule(cs, "S10").length === 1 && /usual rules/.test(byRule(cs, "S10")[0].text), JSON.stringify(byRule(cs, "S10")));
  const s11 = byRule(cs, "S11");
  // Never a boy with an open injury (Kameel, 23 Dec: "Hide it everywhere until his injury is closed"): asked of the table, not of the app.
  const openInjury = new Set((await q(`select distinct player_id::text as id from injury where phase <> 'cleared'`)).map((r) => r.id));
  const upS11 = rawWork.filter((w) => w.pace && sheetIds.has(w.player_id) && ["rising", "spike"].includes(w.load_word));
  const wantS11 = upS11.filter((w) => !openInjury.has(w.player_id));
  ok(`S11: a card for each pace bowler on the sheet whose word is rising or spike and who has no open injury (${wantS11.length})`, s11.length === wantS11.length && wantS11.length >= 1, `${s11.length} v ${wantS11.length}`);
  ok(`...and none names a boy with an open injury (${upS11.length - wantS11.length} would have)`, upS11.filter((w) => openInjury.has(w.player_id)).every((w) => !s11.some((x) => x.text.includes(w.full_name))), s11.map((x) => x.text).join(" | "));
  ok("S11: the word and the fixed sentence, never a ratio", s11.every((x) => x.text.includes(LOAD_SENTENCE) && /this week · (rising|spike)/.test(x.text) && !/\d\.\d\d|ratio|risk/i.test(SAFE_WORDS(x.text))), s11[0]?.text);
  const s12 = byRule(cs, "S12");
  const wantS12 = rawNotes.filter((n) => n.subject_kind === "match" && n.subject_id === DAY && ["welfare", "notice", "lift"].includes(n.kind));
  ok("S12: the notice for this fixture, as published", s12.length === wantS12.length && wantS12.length === 1 && s12[0].text.includes(wantS12[0].title) && s12[0].text.includes(wantS12[0].body), JSON.stringify(s12));
  ok("S2a, S2b, S5: nothing yet (nobody has bowled; no matchup has thirty balls)", byRule(cs, "S2a").length === 0 && byRule(cs, "S2b").length === 0 && byRule(cs, "S5").length === 0);
  ok("every card says where it came from and which capability let him see it", cs.every((x) => /From .+\. You see it through coach with /.test(x.text)));
  const drawerText = await inner(c.page, "signals");
  const bad2 = leaks(drawerText);
  ok(`the drawer: none of the never-words (${bad2.length})`, bad2.length === 0, bad2.join(" | "));
  const f2 = await floors(c.page);
  ok(`the drawer, phone: nothing under 12px (${f2.small.length}), nothing tapped under 44px (${f2.tiny.length})`, f2.small.length === 0 && f2.tiny.length === 0, [...f2.small, ...f2.tiny].slice(0, 4).join(" · "));
  ok("the drawer is a dialog named by its heading, and the cards are articles with their evidence as text",
     await c.page.$eval('[data-testid="signals"]', (e) => e.getAttribute("role") === "dialog" && !!document.getElementById(e.getAttribute("aria-labelledby"))) && (await c.page.$$('[data-testid="signals"] article')).length === cs.length);

  // ══ 3b · Where this comes from (GA-I27 slice 1) ═══════════════════════════
  group("Where this comes from: every card's trail equals the rows the coach's own token reads, and its link goes where it says");
  const opened = await openTrails(c.page);
  ok(`every card has the disclosure, 44px and collapsed until asked (${opened.buttons} of ${cs.length})`, opened.buttons === cs.length && opened.collapsedFirst && opened.minH >= 43.5, JSON.stringify(opened));
  ok("...expanded, each says so (aria-expanded) and draws its trail", opened.expanded === cs.length && (await trails(c.page)).length === cs.length, JSON.stringify(opened));
  const tr = await trails(c.page);
  dbg("TRAILS", tr.map((t) => `${t.rule} ${t.line} :: ${JSON.stringify(t.figures)} -> ${t.link?.route ?? "-"}`).join("\n"));
  const trOf = (r) => tr.filter((t) => t.rule === r);
  const fig = (t, label) => t?.figures[label];
  const n = (v) => Number(String(v ?? "").match(/^-?\d+/)?.[0]);
  ok("every trail names a read the card's own source names, and says when it answered on the SA clock", tr.every((t) => t.source.includes(t.read) && t.line.startsWith(`${t.read} · `) && /as at \d\d:\d\d/.test(t.line)),
     tr.map((t) => `${t.rule}: ${t.line}`).filter((l) => !/as at \d\d:\d\d/.test(l)).join(" | "));
  ok("...and none of them stands on the log before the first ball (no head)", tr.every((t) => t.head === "" && !/head \d/.test(t.line)));
  const t1 = trOf("S1")[0];
  const seatsTaken = rawTrips.filter((t) => t.state !== "cancelled").reduce((k, t) => k + (t.seats_taken ?? 0), 0);
  ok(`S1's trail: ${cap} seats, ${seatsTaken} taken, ${home.length} named, ${byLift} by lift, ${travelling} travelling — the raw trips, sheet and lifts`,
     n(fig(t1, "seats on the bus")) === cap && n(fig(t1, "seats marked taken")) === seatsTaken && n(fig(t1, "named")) === home.length && n(fig(t1, "by lift")) === byLift && n(fig(t1, "travelling by bus")) === travelling, JSON.stringify(t1?.figures));
  ok("...from trips, the fixture, seats and boys named", /^trips · this fixture · seats on the bus, boys named · as at/.test(t1?.line ?? ""), t1?.line);
  ok("S3's trails: each picked boy's state, never a reason", trOf("S3").length === wantS3.length && trOf("S3").every((t) => /^(restricted|unavailable|asked again)$/.test(fig(t, "state")) && leaks(JSON.stringify(t.figures)).length === 0),
     JSON.stringify(trOf("S3").map((t) => t.figures)));
  const t4 = trOf("S4a")[0];
  ok(`S4a's trail: ${byLift} arriving by lift, ${lateOffers} not marked as leaving, as head counts`, n(fig(t4, "arriving by lift")) === byLift && n(fig(t4, "not marked as leaving")) === lateOffers && !/Bekker|Whitfield|Fortuner/.test(JSON.stringify(t4?.figures)), JSON.stringify(t4?.figures));
  const t6 = trOf("S6")[0];
  ok(`S6's trail: ${home.filter((r) => !r.twelfth).length} named of a side of 11, and never the roster`, n(fig(t6, "named")) === home.filter((r) => !r.twelfth).length && n(fig(t6, "a side")) === 11 && !/roster/i.test(JSON.stringify(t6)), JSON.stringify(t6?.figures));
  const t7 = trOf("S7")[0];
  ok(`S7's trail: ${none} not answered, ${again} to answer again, and no name`, n(fig(t7, "not answered")) === none && n(fig(t7, "to answer again")) === again && !/Naidoo|Pillay|Whitfield/.test(JSON.stringify(t7)), JSON.stringify(t7?.figures));
  ok("S8's trails: one empty slot each, the scorer's and the umpire's", trOf("S8").map((t) => fig(t, "slot")).sort().join() === wantS8.sort().join() && trOf("S8").every((t) => fig(t, "on record") === "nobody"), JSON.stringify(trOf("S8").map((t) => t.figures)));
  const t9 = trOf("S9")[0];
  ok(`S9's trail: the weather read's forecast, ${rawWeather.rain_chance_pct} in 100, playable — and no percent sign`,
     fig(t9, "forecast") === rawWeather.forecast && fig(t9, "chance of rain") === `${rawWeather.rain_chance_pct} in 100` && fig(t9, "playable") === (rawWeather.playable ? "yes" : "no") && !/%/.test(JSON.stringify(t9)), JSON.stringify(t9?.figures));
  ok("...and no link: the weather has no screen of its own", t9 && t9.link === null);
  ok("S10's trail: the usual rules, as the document says", fig(trOf("S10")[0], "conditions") === "the usual rules", JSON.stringify(trOf("S10")[0]?.figures));
  const t11 = trOf("S11");
  const s11ok = t11.length === wantS11.length && t11.every((t) => {
    const w = wantS11.find((r) => t.text.includes(`${r.full_name} · `));
    return w && fig(t, "the word") === w.load_word && String(fig(t, "overs this week")).split(" ")[0] === String(w.overs_7d ?? 0) && fig(t, "an estimate") === (w.estimated_7d ? "yes" : "no");
  });
  ok(`S11's trails: each boy's overs this week and his word, as the workload read has them (${wantS11.length})`, s11ok, JSON.stringify(t11.map((t) => t.figures)));
  ok("...from workload, the 7 days to today, overs begun in every match", t11.every((t) => /^workload · the 7 days to today · overs begun, every match · as at/.test(t.line)), t11[0]?.line);
  ok("S12's trail: the notice's kind as published", fig(trOf("S12")[0], "kind") === wantS12[0].kind);
  const allOpen = await inner(c.page, "signals");
  const bad4 = leaks(allOpen);
  ok(`every trail open, the drawer: none of the never-words, no reason, no nature, no phone (${bad4.length})`, bad4.length === 0, bad4.join(" | "));
  const BASIS = /returning[\s_-]*from[\s_-]*injury|\bgrowth\b|pre[\s_-]?season|physio[\s_-]*judge?ment|coach[\s_-]*judge?ment|\bset by\b/i;
  ok("...nor any of the five basis words, nor \"set by\" (PB-D7)", !BASIS.test(allOpen), allOpen.match(BASIS)?.[0]);
  const f2b = await floors(c.page);
  const links = await c.page.$$eval('[data-testid="evidence-trail-link"]', (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  ok(`trails open, phone: nothing under 12px (${f2b.small.length}), nothing tapped under 44px (${f2b.tiny.length}), every link 44px (${links.join()})`,
     f2b.small.length === 0 && f2b.tiny.length === 0 && links.length > 0 && links.every((h) => h >= 43.99), [...f2b.small, ...f2b.tiny].slice(0, 4).join(" · "));
  ok("the figures are in the figure face, tabular", await c.page.$$eval('[data-testid="evidence-trail-figures"] dd', (els) => els.length > 0 && els.every((e) => /DM Mono/.test(getComputedStyle(e).fontFamily) && getComputedStyle(e).fontVariantNumeric.includes("tabular-nums"))));
  ok("the trail chunk loaded on asking: a separate script, not the Match Centre's", c.scripts.some((p) => /^\/assets\/EvidenceTrail-[^/]+\.js$/.test(p)), c.scripts.filter((p) => p.startsWith("/assets/")).slice(-6).join(" "));
  // Tab stays inside the drawer with the links in it, and Escape still closes it.
  for (let i = 0; i < 80; i++) await c.page.keyboard.press("Tab");
  ok("with every trail open, Tab stays inside the drawer", await c.page.evaluate(() => !!document.activeElement?.closest('[data-testid="signals"]')));

  // The links: each goes to the screen it names, and the screen is one his menu has.
  const linkTo = async (rule, check, what) => {
    await backTo(c.page, "coach@example.invalid", DAY);
    const art = c.page.locator(`[data-testid="signals"] article[data-rule="${rule}"]`).first();
    await art.locator(`[data-testid="signal-trail-${rule}"]`).click({ timeout: 4000 });
    const a = art.locator('[data-testid="evidence-trail-link"]');
    await a.waitFor({ timeout: 6000 }).catch(() => {});
    const label = await a.innerText().catch(() => "");
    await a.click({ timeout: 4000 }).catch(() => {});
    await afterReads(c.page, 2500);
    ok(`${rule}'s link "${label}" ${what}`, label !== "" && await check() && (await tid(c.page, "signals").count()) === 0, `${label} → ${await c.page.$eval('[data-testid="os-main"]', (e) => e.getAttribute("data-page")).catch(() => "?")}`);
  };
  const pageIs = (k) => async () => (await c.page.$eval('[data-testid="os-main"]', (e) => e.getAttribute("data-page")).catch(() => "")) === k;
  await linkTo("S7", pageIs("squad"), "opens Squad");
  await linkTo("S11", pageIs("training"), "opens Training, where the week's load is");
  await linkTo("S1", async () => (await pageIs("logistics")()) && /Transport/i.test(await inner(c.page, "os-main")), "opens Logistics on Transport");
  await linkTo("S8", async () => (await c.page.$eval('[data-testid="match-details"]', (e) => e.getAttribute("data-match")).catch(() => "")) === DAY, "opens this fixture's duties");
  await linkTo("S12", pageIs("notifications"), "opens Notices");
  await linkTo("S4a", pageIs("squad"), "opens Squad, where the day's lifts are");
  await linkTo("S10", pageIs("competitions"), "opens Competitions, where the conditions are");
  await backTo(c.page, "coach@example.invalid", DAY);
  await c.page.keyboard.press("Escape");
  await c.page.waitForTimeout(300);
  ok("Escape closes it, and focus returns to the button that opened it", (await tid(c.page, "signals").count()) === 0 && await c.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "coach-signals-open");

  // ══ 4 · Seen ════════════════════════════════════════════════════════════
  group("Seen: per person, per evidence, on the device — and a changed answer brings it back");
  const before = cs.length;
  await openDrawer(c.page);
  await tid(c.page, "signal-seen-S7").click({ timeout: 4000 });
  await c.page.waitForTimeout(300);
  const after = await cards(c.page);
  ok("Seen hides the card (S7), and the count falls by one", byRule(after, "S7").length === 0 && after.length === before - 1 && Number(await inner(c.page, "signals-count")) === before - 1, `${after.length} v ${before}`);
  ok("...Show N I have seen brings it back, marked seen", await click(c.page, /^Show 1 I have seen/) && byRule(await cards(c.page), "S7")[0]?.seen === "yes");
  await c.page.keyboard.press("Escape");
  await backTo(c.page, "coach@example.invalid", DAY);
  ok("...across a reload it is still hidden (held on the device)", byRule(await cards(c.page), "S7").length === 0 && await click(c.page, /^Show 1 I have seen/) && byRule(await cards(c.page), "S7")[0]?.seen === "yes");
  ok("...and the database holds nothing of it: no notice marked read, no row written", (await q(`select count(*)::int n from notification_read`))[0].n === reads0);
  await c.page.keyboard.press("Escape");
  // Naidoo answers: the evidence changes, and the card comes back.
  await q(`insert into match_availability (match_id, player_id, school_id, status, declared_by) values ($1, $2, $3, 'available', $4)`, [DAY, NAIDOO, HIL, coachId]);
  await backTo(c.page, "coach@example.invalid", DAY);
  const back = byRule(await cards(c.page), "S7");
  ok("a new answer changes the count (five now have not answered) and S7 comes back unseen", back.length === 1 && back[0].seen === "no" && back[0].count === none - 1, JSON.stringify(back));
  await c.page.keyboard.press("Escape");
  // The bus swaps to the big one: S1 clears; swapped back, it returns.
  await q(`update trip set vehicle_id = $1 where id = $2`, [BIG, TRIP]);
  await backTo(c.page, "coach@example.invalid", DAY);
  ok("swap the bus to a 22-seater: S1 clears", byRule(await cards(c.page), "S1").length === 0);
  await c.page.keyboard.press("Escape");
  await q(`update trip set vehicle_id = $1 where id = $2`, [SMALL, TRIP]);
  await backTo(c.page, "coach@example.invalid", DAY);
  ok("...and back to the four-seater: S1 returns", byRule(await cards(c.page), "S1").length === 1);
  await c.page.keyboard.press("Escape");
  ok("the coach's tab raised no error and no scoping refusal", c.errors.length === 0 && c.refusals.length === 0, [...c.errors, ...c.refusals].join(" | "));

  // ══ 5 · The team manager and the assistant: their own feeds ═════════════
  group("The team manager and the assistant coach: each card checks its own capability");
  const tm = await open({ viewport: PHONE });
  await signIn(tm.page, "manager.cockpit@example.invalid"); await openMatch(tm.page, DAY); await coachTab(tm.page); await openDrawer(tm.page);
  const tmCards = await cards(tm.page);
  const tmRules = [...new Set(tmCards.map((x) => x.rule))].sort();
  ok(`the team manager's drawer has S1, S3, S6–S10 (and S12, S7) and no S11 (${tmRules.join()})`,
     ["S1", "S3", "S6", "S7", "S8", "S9", "S10"].every((r) => tmRules.includes(r)) && !tmRules.includes("S11"), tmRules.join());
  ok("...no load anywhere on his tab", (await tid(tm.page, "coach-week").count()) === 0 && !/spike|rising|A guide to a conversation/i.test(await inner(tm.page, "signals")));
  ok("SLICE 19: ...no load chip, and his screen never asked for the week's load", await tm.page.$$eval('[data-testid^="coach-week-chip-"], [data-testid^="coach-daylimit-"], [data-testid^="pick-load-"]', (e) => e.length) === 0
     && !tm.asked.some((r) => /^(workload|bowler_day|bowling_spells)\b/.test(r)), tm.asked.filter((r) => /^(workload|bowler_day|bowling_spells)\b/.test(r)).join());
  const bad3 = leaks(await inner(tm.page, "signals"));
  ok("...and none of the never-words in his drawer", bad3.length === 0, bad3.join());
  const tmOpen = await openTrails(tm.page);
  const tmDrawer = await inner(tm.page, "signals");
  ok(`...every trail of his open (${tmOpen.expanded}), none names a load read: no bowler_day, bowling_spells or workload (C-D8)`,
     tmOpen.expanded === tmCards.length && !/bowler_day|bowling_spells|workload/.test(tmDrawer) && leaks(tmDrawer).length === 0, tmDrawer.match(/bowler_day|bowling_spells|workload/)?.[0]);
  await tid(tm.page, "signal-seen-S7").click({ timeout: 3000 }).catch(() => {});
  await tm.ctx.close();
  const as = await open({ viewport: PHONE });
  await signIn(as.page, "assist.cockpit@example.invalid"); await openMatch(as.page, DAY); await coachTab(as.page); await openDrawer(as.page);
  const asRules = [...new Set((await cards(as.page)).map((x) => x.rule))].sort();
  ok(`the assistant coach has the load (S11) and no selection signals — no S3, no S6 (${asRules.join()})`,
     asRules.includes("S11") && !asRules.includes("S3") && !asRules.includes("S6") && asRules.includes("S7"), asRules.join());
  ok("...and the side panel without the selection", (await tid(as.page, "coach-side").count()) === 1);
  await as.ctx.close();
  {
    // The manager dismissed S7 on his own device; the coach's feed is the coach's.
    const c2 = await open({ viewport: PHONE });
    await signIn(c2.page, "coach@example.invalid"); await openMatch(c2.page, DAY); await coachTab(c2.page); await openDrawer(c2.page);
    ok("one person's Seen is not another's: the coach's S7 is unseen", byRule(await cards(c2.page), "S7")[0]?.seen === "no");
    await c2.ctx.close();
  }

  // ══ 5b · Slice 19: the load chip on Squad, and nobody else's ═════════════
  group("Slice 19 · Squad: the coach's pace bowlers wear the same chip; a team manager, a pupil and a parent see none and ask for none");
  {
    for (const viewport of [PHONE, DESK]) {
      const sq = await open({ viewport });
      await signIn(sq.page, "coach@example.invalid");
      ok(`${viewport.width}: the coach opens Squad`, await go(sq.page, "squad"));
      await tid(sq.page, "squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
      await sq.page.waitForFunction(() => document.querySelector('[data-testid^="squad-load-"]'), null, { timeout: 8000 }).catch(() => {});
      const got = await sq.page.$$eval('[data-testid^="squad-load-"][data-word]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("squad-load-", ""), text: e.innerText.trim(), tone: e.getAttribute("data-tone") })));
      // Kameel, 9 Dec ("Read it now in 19"): the side's next fixture's readiness, so a restricted boy reads as he does on the Coach tab.
      // Squad lists the whole side, as the picker does: the picker's boys and words.
      const want = s19.team;
      ok(`...the same chip, the same words as the picker's and the tab's, on ${want.length} cards`, want.length >= 1 && got.length === want.length && want.every((x) => got.find((y) => y.id === x.id)?.text === x.text), JSON.stringify({ want, got }));
      const st = await sq.page.$$eval('[data-testid^="squad-load-status-"]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("squad-load-status-", ""), text: e.innerText.trim() })));
      ok(`...T Bekker, restricted, reads "${st.find((x) => x.id === BEKKER)?.text}" and wears no chip`, st.find((x) => x.id === BEKKER)?.text === `Restricted · back ${s19.back[BEKKER]}` && !got.some((y) => y.id === BEKKER), JSON.stringify(st));
      ok(`...every restricted pace boy the same (${s19.restricted.length}), as the Coach tab says him`, s19.restricted.length >= 1 && s19.restricted.every((id) => st.find((x) => x.id === id)?.text === `Restricted · back ${s19.back[id]}` && !got.some((y) => y.id === id)), JSON.stringify(st));
      ok("...the side's next fixture's readiness was read (the Home before it reads its own)", sq.asked.includes(`readiness?matchId=${DAY}`), sq.asked.filter((r) => r.startsWith("readiness")).join());
      ok("...the decided sentence once under the cards", await tid(sq.page, "squad-load-sentence").count() === 1);
      ok("...the read asked for the side on show, and only it", sq.asked.filter((r) => r.startsWith("workload")).length >= 1 && sq.asked.filter((r) => r.startsWith("workload")).every((r) => /teamCode=1XI/.test(r)), sq.asked.filter((r) => r.startsWith("workload")).join());
      const fs = await floors(sq.page, '[data-testid="os-main"]');
      ok(`...nothing under 12px (${fs.small.length}), nothing tapped under 44px (${fs.tiny.length})`, fs.small.length === 0 && fs.tiny.length === 0, [...fs.small, ...fs.tiny].slice(0, 4).join(" · "));
      ok("...no horizontal scroll", await sq.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      ok("...no page errors", sq.errors.length === 0, sq.errors.join(" | "));
      if (SHOTS) {
        await tid(sq.page, `squad-row-${want[0]?.id}`).first().scrollIntoViewIfNeeded().catch(() => {});
        await sq.page.screenshot({ path: `${SHOTS}/squad-${viewport.width}.png` });
        // The same chips on the coach's fixture and in the picker, at this width.
        await openMatch(sq.page, DAY); await coachTab(sq.page);
        await tid(sq.page, "coach-week").first().screenshot({ path: `${SHOTS}/coach-week-${viewport.width}.png` }).catch(() => {});
        await tid(sq.page, "pick-side-open").click({ timeout: 4000 }).catch(() => {});
        await sq.page.waitForFunction(() => document.querySelector('[data-testid^="pick-load-"]'), null, { timeout: 8000 }).catch(() => {});
        await sq.page.screenshot({ path: `${SHOTS}/picker-${viewport.width}.png` });
      }
      await sq.ctx.close();
    }
    // Kameel, 23 Dec: "Hide on both screens until his injury is closed". A bowler with a chip is cleared to play while
    // his injury is still open (rehab, not restricted): his load goes from the row, the 320 panel and his page.
    {
      const BACK = "cccccccc-0000-0000-0000-0000000b1d01";      // the injury this walk records, and removes
      const WORDS = /\b(no load|rested|too little to say|light|steady|rising|spike)\b|this week/i;
      const boy = (s19.want.find((x) => x.warn) ?? s19.want[0]).id;      // on the sheet, and with a signal of his own where the seed has one
      const others = s19.team.filter((x) => x.id !== boy);
      const chipsOn = (page) => page.$$eval('[data-testid^="squad-load-"][data-word]', (els) => els.map((e) => e.getAttribute("data-testid").replace("squad-load-", "")));
      const order = (page) => page.$$eval('[data-testid="squad-rows"] [data-testid^="squad-row-"]', (els) => els.map((e) => e.getAttribute("data-testid").slice(10)));
      const squadOn = async (viewport, before = async (_page) => {}) => {
        const s = await open({ viewport });
        await before(s.page);
        await signIn(s.page, "coach@example.invalid");
        await go(s.page, "squad");
        await tid(s.page, "squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
        await afterReads(s.page, 1500);
        return s;
      };
      const status = "**/api/read/injury_status*";
      const answer = (fn) => (r) => (r.request().method() === "OPTIONS" ? r.fallback() : fn(r));
      try {
        const was = await squadOn(PHONE);
        const orderWas = await order(was.page);
        ok("RETURNING, before: he wears his chip among the others", (await chipsOn(was.page)).includes(boy) && others.length >= 1, JSON.stringify(s19.team));
        await was.ctx.close();
        await q(`insert into injury (id, school_id, player_id, injury_type, severity, date_injured, rtw_date, phase, restricted)
                 select $1, school_id, id, 'Side strain walk-b1d', 'minor', current_date - 9, current_date + 9, 'rehab', false from player where id = $2`, [BACK, boy]);
        ok("...he is cleared to play: the readiness does not call him restricted", (await rows(coach, `readiness?matchId=${DAY}`)).find((r) => r.player_id === boy)?.clinically_restricted === false);
        for (const viewport of [PHONE, DESK]) {
          const s = await squadOn(viewport);
          const row = await inner(s.page, `squad-row-${boy}`);
          ok(`${viewport.width}: RETURNING: his injury is open, so his row has no chip, no load word and no count`, row !== "" && !WORDS.test(row) && !(await chipsOn(s.page)).includes(boy), row);
          ok("...it says 'Injured · back …' once, never 'Restricted' and never the injury", (row.match(/Injured · back \w{3} \d{1,2} \w{3}/g) ?? []).length === 1 && !/restricted|strain|walk-b1d|rehab/i.test(row), row);
          ok("...the others keep their chips", (await chipsOn(s.page)).sort().join() === others.map((x) => x.id).sort().join(), await chipsOn(s.page));
          ok("...and he stands where he stood", (await order(s.page)).join() === orderWas.join());
          await tid(s.page, `squad-open-${boy}`).click({ timeout: 4000 }).catch(() => {});
          await afterReads(s.page, 1200);
          const beside = await inner(s.page, viewport === DESK ? "squad-desk-panel" : `squad-row-${boy}`);
          ok(`...opened${viewport === DESK ? ", the 320 panel gives his status line for his load" : ", nothing more of it"}`, beside !== "" && !WORDS.test(beside.replace(/this week's load/gi, "")) && /Injured · back/.test(beside), beside);
          // His address, without a reload: that would drop the token.
          await s.page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, `/app/players/${boy}`);
          await tid(s.page, "player-page-load").waitFor({ timeout: 10000 }).catch(() => {});
          await afterReads(s.page, 1200);
          const his = await inner(s.page, "player-page-load");
          ok("...his own page the same", /Injured · back/.test(his) && await tid(s.page, "player-page-load-chip").count() === 0 && !WORDS.test(his.replace(/this week's load/gi, "")), his);
          ok("...no page errors", s.errors.length === 0, s.errors.join(" | "));
          await s.ctx.close();
        }
        // The Coach tab, its feed and the team sheet's picker (Kameel, 23 Dec: "Hide it everywhere until his injury is closed").
        const name = (await q(`select full_name from player where id = $1`, [boy]))[0].full_name;
        const tabOn = async (before = async (_page) => {}) => {
          const s = await open({ viewport: PHONE });
          await before(s.page);
          await signIn(s.page, "coach@example.invalid");
          await openMatch(s.page, DAY);
          await coachTab(s.page);
          return s;
        };
        const seenOf = async (page) => {
          const week = await page.$$eval('li[data-testid^="coach-week-"]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("coach-week-", ""), text: e.innerText.replace(/\s+/g, " "), chip: !!e.querySelector("[data-word]") })));
          await openDrawer(page);
          const signals = byRule(await cards(page), "S11").map((x) => x.text);
          await page.keyboard.press("Escape");
          await tid(page, "pick-side-open").click({ timeout: 4000 }).catch(() => {});
          await tid(page, "pick-side").waitFor({ timeout: 8000 }).catch(() => {});
          await page.waitForFunction(() => document.querySelector('[data-testid^="pick-xi-"], [data-testid^="pick-state-"]') && !document.querySelector('[data-testid="pick-side-loading"]'), null, { timeout: 8000 }).catch(() => {});
          const picker = await page.$$eval('[data-testid^="pick-load-"][data-word]', (els) => els.map((e) => e.getAttribute("data-testid").replace("pick-load-", "")));
          return { week, signals, picker, status: (await inner(page, `pick-status-${boy}`)).trim() };
        };
        const limitsOf = (t) => (t.match(/\d+ a (?:spell|day)/g) ?? []).join();
        const hurt = await tabOn();
        const h = await seenOf(hurt.page);
        const his = h.week.find((r) => r.id === boy);
        ok("RETURNING, the Coach tab: his row has his status line, and no load word or count", !!his && !his.chip && /Injured · back/.test(his.text) && !WORDS.test(his.text) && !/strain|walk-b1d|rehab/i.test(his.text), his?.text);
        const firstHidden = h.week.findIndex((r) => !r.chip);
        ok("...listed by name after every boy whose load is shown", h.week.some((r) => r.chip) && h.week.slice(firstHidden).every((r) => !r.chip)
           && h.week.slice(firstHidden).map((r) => r.text).join("|") === h.week.slice(firstHidden).map((r) => r.text).sort((x, y) => x.localeCompare(y)).join("|"), JSON.stringify(h.week));
        ok("...no weekly signal names him", h.signals.every((x) => !x.includes(name)), h.signals.join(" | "));
        ok("...the picker gives his status line in the chip's place, and the others keep theirs", !h.picker.includes(boy) && /^Injured · back/.test(h.status) && others.every((x) => h.picker.includes(x.id)), JSON.stringify(h));
        ok("...no page errors", hurt.errors.length === 0, hurt.errors.join(" | "));
        await hurt.ctx.close();
        await q(`delete from injury where id = $1`, [BACK]);
        const fit = await tabOn();
        const f = await seenOf(fit.page);
        ok("HIS INJURY CLOSED: his chip is back on the Coach tab and in the picker, and his signal if his word is up", f.week.find((r) => r.id === boy)?.chip === true && f.picker.includes(boy) && f.status === ""
           && f.signals.some((x) => x.includes(name)) === (s19.want.find((x) => x.id === boy).warn === true), JSON.stringify(f));
        ok("...and every row's bowling limits are the same whether a load is hidden or not", h.week.length === f.week.length && f.week.every((r) => limitsOf(r.text) === limitsOf(h.week.find((x) => x.id === r.id)?.text ?? "?")) && f.week.some((r) => limitsOf(r.text) !== ""), JSON.stringify(f.week));
        await fit.ctx.close();
        const refused = answer((r) => r.fulfill({ status: 503, contentType: "application/json", headers: { "access-control-allow-origin": `http://localhost:${WEB_PORT}`, "access-control-allow-credentials": "true" }, body: JSON.stringify({ error: "unavailable" }) }));
        const dark = await tabOn((page) => page.route(status, refused));
        ok("THE INJURY STATUS did not load, the Coach tab: no chip, and the line that says why", (await dark.page.$$eval('[data-testid^="coach-week-chip-"]', (e) => e.length)) === 0 && (await inner(dark.page, "coach-week-needs-status")).trim() === LOAD_NEEDS_STATUS
           && (await dark.page.$$eval('li[data-testid^="coach-week-"]', (els) => els.map((e) => e.innerText))).every((x) => !WORDS.test(x)));
        const dk = await seenOf(dark.page);
        ok("...no weekly signal, no chip in the picker, and the picker says why", dk.signals.length === 0 && dk.picker.length === 0 && (await inner(dark.page, "pick-load-failed")).trim() === LOAD_NEEDS_STATUS, JSON.stringify(dk));
        await dark.page.unroute(status);
        await tid(dark.page, "pick-load-retry").click({ timeout: 4000 }).catch(() => {});
        await dark.page.waitForFunction(() => document.querySelector('[data-testid^="pick-load-"][data-word]'), null, { timeout: 8000 }).catch(() => {});
        ok("...Try again in the picker: every chip", (await dark.page.$$eval('[data-testid^="pick-load-"][data-word]', (e) => e.length)) === s19.team.length);
        await tid(dark.page, "pick-side-close").click({ timeout: 4000 }).catch(() => {});
        await tid(dark.page, "coach-week-status-retry").click({ timeout: 4000 }).catch(() => {});
        await dark.page.waitForFunction(() => document.querySelector('[data-testid^="coach-week-chip-"]'), null, { timeout: 8000 }).catch(() => {});
        ok("...and on the tab: every chip", (await dark.page.$$eval('[data-testid^="coach-week-chip-"]', (e) => e.length)) === s19.want.length);
        await dark.ctx.close();

        // Not known who is injured: no load on Squad for anybody.
        const w = await open({ viewport: PHONE });
        await signIn(w.page, "coach@example.invalid");
        const hold = { from: 0, answered: false };
        await w.page.route(status, answer(async (r) => { hold.from ||= Date.now(); await new Promise((done) => setTimeout(done, 5000)); hold.answered = true; await r.fallback(); }));
        w.asked.length = 0;                        // the Home's own reads are not Squad's
        await (await destLocator(w.page, "squad")).click({ timeout: 6000 });
        let early = 0, looks = 0;
        for (const until = Date.now() + 15000; !hold.answered && Date.now() < until; looks++) {
          early += await w.page.$$eval('[data-testid^="squad-load-"]', (els) => els.length);
          await w.page.waitForTimeout(100);
        }
        ok("THE INJURY STATUS STILL LOADING: the side's readiness and load were asked, and no chip was ever drawn", hold.from > 0 && looks > 10 && early === 0
           && w.asked.some((r) => /^workload\b/.test(r)) && w.asked.includes(`readiness?matchId=${DAY}`), JSON.stringify({ hold, looks, early, asked: w.asked }));
        await w.page.waitForFunction(() => document.querySelector('[data-testid^="squad-load-"][data-word]'), null, { timeout: 8000 }).catch(() => {});
        ok("...answered: every chip", (await chipsOn(w.page)).length === s19.team.length);
        await w.ctx.close();

        const refuse = (code, error) => answer((r) => r.fulfill({ status: code, contentType: "application/json", headers: { "access-control-allow-origin": `http://localhost:${WEB_PORT}`, "access-control-allow-credentials": "true" }, body: JSON.stringify({ error }) }));
        for (const [said, code, error] of [["did not load", 503, "unavailable"], ["was refused", 403, "forbidden"]]) {
          const d = await squadOn(PHONE, (page) => page.route(status, refuse(code, error)));
          ok(`THE INJURY STATUS ${said}: no chip, and the line that says why`, (await chipsOn(d.page)).length === 0 && (await inner(d.page, "squad-load-needs-status")).trim() === LOAD_NEEDS_STATUS
             && !WORDS.test(await inner(d.page, "squad-rows")), await inner(d.page, "squad-load-needs-status"));
          await d.page.unroute(status);
          await tid(d.page, "squad-status-retry").click({ timeout: 4000 }).catch(() => {});
          await afterReads(d.page, 1200);
          ok("...Try again: every chip", (await chipsOn(d.page)).length === s19.team.length);
          await d.ctx.close();
        }
        await q(`insert into feature_suppression (id, key, school_id) values ($1, 'injuries', $2)`, [BACK, HIL]);
        const off = await squadOn(PHONE);
        ok("INJURIES SWITCHED OFF at his school: no chip on Squad, the line, and nothing to try again", (await chipsOn(off.page)).length === 0
           && (await inner(off.page, "squad-load-needs-status")).trim() === LOAD_NEEDS_STATUS && await tid(off.page, "squad-status-retry").count() === 0 && !WORDS.test(await inner(off.page, "squad-rows")));
        await off.ctx.close();
      } finally {
        await q(`delete from feature_suppression where id = $1`, [BACK]);
        await q(`delete from injury where id = $1`, [BACK]);
        await q(`delete from notification where subject_kind = 'injury' and subject_id = $1`, [BACK]);
      }
    }
    // An away week: the side's next fixture is at Westville. Its readiness answered for the host's team alone, so
    // Squad drew no chip and one quiet line (Kameel, 9 Dec: "Hide the chips", no chip before his status is known).
    // It answers for each side's own boys now (the match-day walk, 16 Dec 2026), so an away week draws the chips
    // as a home week does, a restricted boy by his status line, and never before the readiness has answered.
    {
      const AWAYDAY = (await q(`insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, sport, format, overs, status)
                                select $1, '1XI', $2, '1XI', 'Hilton College 1XI', starts_at - interval '30 minutes', 'cricket', 'T20', 20, 'scheduled'
                                  from match where id = $3 returning id`, [WES, HIL, DAY]))[0].id;
      try {
        const aw = await open({ viewport: PHONE });
        await signIn(aw.page, "coach@example.invalid");
        await afterReads(aw.page, 1500);
        aw.asked.length = 0;                       // the Home's own reads are not Squad's
        await go(aw.page, "squad");
        await tid(aw.page, "squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
        await aw.page.waitForFunction(() => document.querySelector('[data-testid^="squad-load-"][data-word]'), null, { timeout: 8000 }).catch(() => {});
        await afterReads(aw.page, 800);
        const gotAway = await aw.page.$$eval('[data-testid^="squad-load-"][data-word]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("squad-load-", ""), text: e.innerText.trim() })));
        ok(`AWAY WEEK: Squad draws the same chips as a home week, on ${s19.team.length} cards`, s19.team.length >= 1 && gotAway.length === s19.team.length
           && s19.team.every((x) => gotAway.find((y) => y.id === x.id)?.text === x.text), JSON.stringify({ want: s19.team, got: gotAway }));
        ok("...and no quiet line in their place", await tid(aw.page, "squad-load-elsewhere").count() === 0);
        const stAway = await aw.page.$$eval('[data-testid^="squad-load-status-"]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").replace("squad-load-status-", ""), text: e.innerText.trim() })));
        const bekkerCard = await inner(aw.page, `squad-row-${BEKKER}`);
        ok(`...T Bekker, restricted, reads "${stAway.find((x) => x.id === BEKKER)?.text}" and is never shown with a load word`,
           stAway.find((x) => x.id === BEKKER)?.text === `Restricted · back ${s19.back[BEKKER]}` && !gotAway.some((y) => y.id === BEKKER)
           && bekkerCard !== "" && !/no load|rested|too little to say|light|steady|rising|spike/i.test(bekkerCard), bekkerCard);
        ok("...and the decided sentence once under the cards", await tid(aw.page, "squad-load-sentence").count() === 1);
        ok("...Squad read the away fixture's readiness, and the side's week", aw.asked.includes(`readiness?matchId=${AWAYDAY}`)
           && aw.asked.some((r) => /^workload\b/.test(r) && /teamCode=1XI/.test(r)), aw.asked.filter((r) => /^(workload|readiness)\b/.test(r)).join());
        if (SHOTS) { await tid(aw.page, "squad-load-sentence").scrollIntoViewIfNeeded().catch(() => {}); await aw.page.screenshot({ path: `${SHOTS}/squad-away-390.png` }); }
        await aw.ctx.close();
      } finally {
        for (const p of await retireMatches(q, [AWAYDAY])) { fail++; console.log("  ✗ teardown:", p); }
      }
    }
    for (const [who, email] of [["the team manager", "manager.cockpit@example.invalid"], ["a pupil", "pillay@example.invalid"], ["a parent", "parent@example.invalid"]]) {
      const s = await open({ viewport: PHONE });
      await signIn(s.page, email);
      const opened = await go(s.page, "squad");
      if (opened) await tid(s.page, "squad-team-1XI").click({ timeout: 3000 }).catch(() => {});
      await afterReads(s.page, 1500);
      ok(`${who}: ${opened ? "Squad opens with" : "no Squad, so"} no load chip and no sentence`, await s.page.$$eval('[data-testid^="squad-load-"]', (e) => e.length) === 0
         && !(await text(s.page)).includes(LOAD_SENTENCE));
      ok(`...and his screens never asked for the week's load`, !s.asked.some((r) => /^(workload|bowler_day)\b/.test(r)), s.asked.filter((r) => /^(workload|bowler_day)\b/.test(r)).join());
      await s.ctx.close();
    }
  }

  // ══ 6 · The Dashboard card ══════════════════════════════════════════════
  group("The match-day card on the Dashboard: a coach with one fixture in the week sees one card, as before");
  // The seed's Michaelhouse fixture is three days off and the coach's: put it
  // beyond the week for this group, so he has the one fixture, tonight's; it
  // comes back below, where he has two.
  const MICH = "77777777-0000-0000-0000-000000000002";
  const michAt = (await q(`select starts_at from match where id = $1`, [MICH]))[0].starts_at;
  await q(`update match set starts_at = starts_at + interval '30 days' where id = $1`, [MICH]);
  const d = await open({ viewport: PHONE });
  await signIn(d.page, "coach@example.invalid");
  await go(d.page, "dashboard");
  await d.page.waitForFunction(() => document.querySelector('[data-testid="matchday-count"]'), null, { timeout: 12000 }).catch(() => {});
  const cardText = await inner(d.page, "day-matchday");
  dbg("CARD", cardText);
  ok("the coach's Dashboard carries the card for the fixture today", await tid(d.page, "day-matchday").count() === 1 && /Verify Cockpit XI/.test(cardText), cardText);
  ok("...one card is exactly one card: titled Match day, no 'n of m', named 'v the opponent' as it always was, nothing folded under Later",
     // Folded into the next fixture's card it is still "v the opponent"; on its own (slice 1) it is the match card,
     // both sides named in full, his first.
     /^MATCH DAY\s/i.test(cardText) && !/\d of \d/.test(cardText) && /(^v |\n)Verify Cockpit XI\b/.test(await inner(d.page, "matchday-line")) && await tid(d.page, "matchday-later").count() === 0, cardText);
  ok("...the count is 'N need you' (or 'Nothing needs you') and every read the card asked for answered, so no 'Couldn't load'",
     /^(\d+ needs? you|Nothing needs you)$/.test((await inner(d.page, "matchday-count")).trim()) && await tid(d.page, "matchday-unread").count() === 0, `${await inner(d.page, "matchday-count")} | ${await tid(d.page, "matchday-unread").count()}`);
  const cardCount = Number((await inner(d.page, "matchday-count")).match(/\d+/)?.[0] ?? 0);
  // One count (redesign slice 11): the card says this fixture's rows on Today's Needs you, the same number.
  await d.page.waitForFunction(() => { const h = document.querySelector('[data-testid="needs-you-header"]'); return !h || !/Reading/.test(h.innerText); }, null, { timeout: 15000 }).catch(() => {});
  const ny = await d.page.$$eval('[data-testid="needs-you-row"]', (els) => els.map((e) => e.getAttribute("data-match")));
  const nyCount = Number((await inner(d.page, "needs-you-header")).match(/^(\d+)/)?.[1] ?? 0);
  ok(`...and the card's count (${cardCount}) is this fixture's rows on Needs you (${ny.filter((m) => m === DAY).length} of ${nyCount} shown)`,
     nyCount <= ny.length ? ny.filter((m) => m === DAY).length === cardCount : cardCount <= nyCount, `${ny.join()} | ${await inner(d.page, "needs-you-header")}`);
  // Kameel, 25 Nov (DESIGN_DIRECTION §3.3): his side plays tonight and has not started, so the match leads and Needs
  // you sits under it.
  const order = await d.page.evaluate(() => { const n = document.querySelector('[data-testid="needs-you"]'), x = document.querySelector('[data-testid="day-next"]');
    return !n ? "no needs-you" : !x ? "no next" : (x.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING ? "match first" : "needs-you first"); });
  ok("match day, before the toss: the match card leads his Today, and Needs you is under it", order === "match first", order);
  ok("...the side in a line: ten named, five to chase, two restricted", /10 named/.test(await inner(d.page, "matchday-side")) && /2 restricted/.test(await inner(d.page, "matchday-side")), await inner(d.page, "matchday-side"));
  // Kameel, 25 Nov (red-team Q1): a restricted boy is a count on Today, his own coach's too; the names are on the side.
  const nyFacts = await d.page.$$eval('[data-testid="needs-you-row"]', (els) => els.map((e) => ({ rule: e.getAttribute("data-rule"), match: e.getAttribute("data-match"),
    named: e.getAttribute("data-named"), fact: e.querySelector('[data-testid="needs-you-fact"]')?.textContent ?? "" })));
  const restrictedNy = nyFacts.filter((r) => /restricted/.test(r.fact));
  ok(`...on Needs you a restricted boy is a count, never his name (${restrictedNy.map((r) => `'${r.fact}'`).join(", ") || "not among the rows shown"})`,
     restrictedNy.every((r) => /^\d+ restricted boys? on the sheet$/.test(r.fact) && r.named !== "true") && !nyFacts.some((r) => /Bekker|Pillay/.test(r.fact) && /restricted/.test(r.fact)), JSON.stringify(nyFacts));
  await tid(d.page, "matchday-signals").click({ timeout: 4000 });
  await afterReads(d.page, 3500);
  ok("one tap on the count opens the Coach tab of that fixture, with the drawer open", await tid(d.page, "mc-coach").count() === 1 && await tid(d.page, "signals").count() === 1);
  // The drawer counts the cockpit's signals, the bowlers' week and the notices among them; the card counts Needs you.
  ok("...and the drawer says its own count of signals", /\d+/.test(await inner(d.page, "signals-count")), await inner(d.page, "signals-count"));
  const f3 = await floors(d.page);
  ok(`the Dashboard and the drawer: nothing under 12px (${f3.small.length}), nothing tapped under 44px (${f3.tiny.length})`, f3.small.length === 0 && f3.tiny.length === 0, [...f3.small, ...f3.tiny].slice(0, 4).join(" · "));
  await d.ctx.close();

  // ══ 6b · The card is a list (match-day queue, phase A0) ═════════════════
  group("The match-day card is a list: a card for each fixture within the week, the rest under Later (queue A0)");
  await q(`update match set starts_at = $2 where id = $1`, [MICH, michAt]);       // back within the week: the coach has two fixtures
  {
    const l = await open({ viewport: PHONE });
    // One read of Michaelhouse's card fails: it must say so, and not say there is nothing to resolve.
    await l.page.route(new RegExp(`/api/read/readiness\\?.*matchId=${MICH}`), (r) => r.abort());
    await signIn(l.page, "coach@example.invalid");
    await go(l.page, "dashboard");
    await l.page.waitForFunction(() => document.querySelectorAll('[data-testid="matchday-count"]').length >= 2, null, { timeout: 15000 }).catch(() => {});
    const on = await l.page.$$eval('[data-testid="day-matchday"]', (els) => els.map((e) => ({ match: e.getAttribute("data-match"), text: e.innerText })));
    dbg("CARDS", on.map((x) => x.text).join("\n=====\n"));
    ok("a coach with two fixtures within the week sees two cards", on.length === 2, on.map((x) => x.match));
    ok("...tonight's first, then Michaelhouse: starts_at order, today's first", on[0]?.match === DAY && on[1]?.match === MICH, on.map((x) => x.match));
    ok("...each says which of two it is, and which side of his plays whom", /1 of 2/i.test(on[0]?.text ?? "") && /2 of 2/i.test(on[1]?.text ?? "") && /Verify Cockpit XI/.test(on[0]?.text ?? "") && /Michaelhouse/.test(on[1]?.text ?? ""), on.map((x) => x.text.slice(0, 80)));
    ok("...two are within the first few: nothing folded under Later", await tid(l.page, "matchday-later").count() === 0);
    const c2 = l.page.locator(`[data-testid="day-matchday"][data-match="${MICH}"]`);
    const c2count = (await c2.locator('[data-testid="matchday-count"]').innerText({ timeout: 3000 }).catch(() => "")).trim();
    const c2unread = await c2.locator('[data-testid="matchday-unread"]').allInnerTexts();
    ok("a failed read is said, one line each: 'Couldn't load who has answered' on the second card", c2unread.join("|") === "Couldn't load who has answered", c2unread);
    ok("...and the count beside it is a number, never 'Nothing needs you'", /^\d+ needs? you$/.test(c2count), c2count);
    const c1 = l.page.locator(`[data-testid="day-matchday"][data-match="${DAY}"]`);
    ok("...the first card read everything: no 'Couldn't load' there, and its own count", await c1.locator('[data-testid="matchday-unread"]').count() === 0 && /^(\d+ needs? you|Nothing needs you)$/.test((await c1.locator('[data-testid="matchday-count"]').innerText()).trim()));
    ok("every card's two buttons are named for its fixture, the visible words first",
       /^Open the Coach tab · .+ v .*Michaelhouse/.test(await c2.locator('[data-testid="matchday-open"]').getAttribute("aria-label") ?? "")
       && /^See the signals · .+ v .*Michaelhouse/.test(await c2.locator('[data-testid="matchday-signals"]').getAttribute("aria-label") ?? ""));
    const f6 = await floors(l.page, '[data-testid="day-matchday"], [data-testid="matchday-later"]');
    ok(`two cards: nothing under 12px (${f6.small.length}), nothing tapped under 44px (${f6.tiny.length})`, f6.small.length === 0 && f6.tiny.length === 0, [...f6.small, ...f6.tiny].slice(0, 4).join(" · "));
    await c2.locator('[data-testid="matchday-open"]').click({ timeout: 4000 });
    await l.page.waitForFunction(() => document.querySelector('[data-testid="mc-coach"]'), null, { timeout: 12000 }).catch(() => {});
    await afterReads(l.page, 800);
    const mv = await inner(l.page, "match-view");
    ok("tapping the second card opens THAT fixture's Coach tab", await tid(l.page, "mc-coach").count() === 1 && /Michaelhouse/.test(mv) && !/Verify Cockpit XI/.test(mv), mv.slice(0, 160));
    await l.ctx.close();
  }
  {
    // More than the first few: three more of his, in the week; five in all.
    const X = [];
    for (const [name, days] of [["Verify Wed XI", 1], ["Verify Thu XI", 2], ["Verify Sun XI", 5]]) {
      X.push((await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
        values ($1, '1XI', $2, (sa_today()::timestamp + make_interval(days => $3::int) + time '10:00') at time zone 'Africa/Johannesburg', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, name, days]))[0].id);
    }
    const f = await open({ viewport: PHONE });
    const asked = [];
    f.page.on("request", (r) => asked.push(r.url()));
    await signIn(f.page, "coach@example.invalid");
    await go(f.page, "dashboard");
    await f.page.waitForFunction(() => document.querySelectorAll('[data-testid="matchday-count"]').length >= 3, null, { timeout: 15000 }).catch(() => {});
    const ids = () => f.page.$$eval('[data-testid="day-matchday"]', (els) => els.map((e) => e.getAttribute("data-match")));
    ok("five fixtures in the week: three cards, tonight first, in order", (await ids()).join() === [DAY, X[0], X[1]].join(), (await ids()).join());
    const tog = tid(f.page, "matchday-later-toggle");
    ok("...and the other two fold under 'Later · 2 fixtures', closed", /Later · 2 fixtures/.test(await tog.innerText()) && await tog.getAttribute("aria-expanded") === "false", await tog.innerText());
    await afterReads(f.page, 1500);
    // Today's "Needs you" now reads the week's fixtures for the queue, as To resolve does (EXPERIENCE_PASS §1.3,
    // Slice 5), so a request naming a fixture no longer says which block asked. The card's own: a folded fixture
    // draws no card, and none of the card's match-day reads (the lifts, logged against the children) is made for it.
    ok("...a folded fixture makes none of its reads until it is opened",
       await f.page.locator(`[data-testid="day-matchday"][data-match="${MICH}"], [data-testid="day-matchday"][data-match="${X[2]}"]`).count() === 0
       && !asked.some((u) => /lift/i.test(u) && (u.includes(MICH) || u.includes(X[2]))));
    const f7 = await floors(f.page, '[data-testid="day-matchday"], [data-testid="matchday-later"]');
    ok(`the fold: nothing under 12px (${f7.small.length}), nothing tapped under 44px (${f7.tiny.length})`, f7.small.length === 0 && f7.tiny.length === 0, [...f7.small, ...f7.tiny].slice(0, 4).join(" · "));
    await tog.click({ timeout: 4000 });
    await f.page.waitForFunction(() => document.querySelectorAll('[data-testid="day-matchday"]').length === 5, null, { timeout: 15000 }).catch(() => {});
    ok("a tap opens the fold: all five, in order, and the toggle says it is open", (await ids()).join() === [DAY, X[0], X[1], MICH, X[2]].join() && await tog.getAttribute("aria-expanded") === "true", (await ids()).join());
    ok("...and now those two are read", asked.some((u) => u.includes(`matchId=${MICH}`)));
    await tog.click({ timeout: 4000 });
    await f.page.waitForTimeout(300);
    ok("a second tap folds them again", (await ids()).length === 3 && await tog.getAttribute("aria-expanded") === "false");
    ok("no page errors on the Dashboard", f.errors.length === 0 && f.refusals.length === 0, [...f.errors, ...f.refusals].join(" | "));
    await f.ctx.close();
    for (const p of await retireMatches(q, X)) { fail++; console.log("  ✗ teardown:", p); }
  }

  // ══ 6c · To resolve (was Readiness): a row opens its fixture's duties ═══
  group("To resolve: each row is a 44px tap whose door is the exact place it promises (queue A0/A1)");
  {
    // The duties row is S8's rule, which speaks within 48 hours of the start: bring Michaelhouse (an umpire on record, no scorer) to tomorrow.
    await q(`update match set starts_at = (sa_today()::timestamp + interval '1 day' + time '10:00') at time zone 'Africa/Johannesburg' where id = $1`, [MICH]);
    const r = await open({ viewport: DESK });
    await signIn(r.page, "sarah@example.invalid");
    ok("the director reaches To resolve", await go(r.page, "readiness") && await tid(r.page, "os-main").getAttribute("data-page") === "readiness");
    await r.page.waitForFunction(() => { const q = document.querySelector('[data-testid="queue"]'); return q && !/Reading/.test(q.innerText); }, null, { timeout: 30000 }).catch(() => {});
    ok("tonight's fixture is a group, and the duty count line is the roster's", await tid(r.page, `readiness-fixture-${DAY}`).count() === 1 && await tid(r.page, `readiness-covered-${DAY}`).count() === 1);
    const coveredText = (await inner(r.page, `readiness-covered-${DAY}`)).trim();
    await r.page.setViewportSize(PHONE);
    await afterReads(r.page, 700);
    const f8 = await floors(r.page);
    ok(`at 390: nothing under 12px (${f8.small.length}), every row at least 44px (${f8.tiny.length})`, f8.small.length === 0 && f8.tiny.length === 0, [...f8.small, ...f8.tiny].slice(0, 4).join(" · "));
    ok("...Michaelhouse's group names the umpire that is on record as not a blocker, and a missing scorer as one", /No scorer on record/.test(await tid(r.page, `readiness-fixture-${MICH}`).innerText()) && !/No umpire on record/.test(await tid(r.page, `readiness-fixture-${MICH}`).innerText()));
    await r.page.locator(`[data-testid="queue-group"][data-match="${MICH}"] [data-rule="O4"] button`).first().click({ timeout: 4000 });
    await afterReads(r.page, 1500);
    const box = await tid(r.page, "duty-roster").boundingBox().catch(() => null);
    // The list rework (16 Dec 2026): the fixture's duties are on its match page's Match details tab.
    ok("tapping a row opens that fixture's duties, on the Match Centre: its Match details tab", await tid(r.page, "os-main").getAttribute("data-page") === "matches"
       && await tid(r.page, "match-details").getAttribute("data-match") === MICH && await tid(r.page, "duty-roster").count() === 1
       && await tid(r.page, "mc-panel-details").count() === 1);
    ok("...the duty roster brought into view on a phone (its top is on the screen)", !!box && box.y < 400 && box.y > -20, JSON.stringify(box));
    // The hold on the roster lets go when he goes elsewhere. Nothing here is a key, a touch or a wheel, each of which
    // already let it go: a screen reader moves focus, and goes back, with none of them. `pulled` puts the top of the page in view,
    // grows the page as a late read would, and says whether the roster was brought back.
    const pulled = () => r.page.evaluate(async () => {
      const wait = (/** @type {number} */ ms) => new Promise((f) => setTimeout(f, ms));
      const top = () => Math.round(document.querySelector('[data-testid="duty-roster"]').getBoundingClientRect().top);
      document.querySelector('[data-testid="mc-back"]').scrollIntoView({ block: "end", behavior: "instant" });
      const before = top();
      const late = document.createElement("div"); late.style.height = "40px";
      document.querySelector('[data-testid="match-view"]').append(late);
      await wait(300);
      const after = top();
      late.remove();
      await wait(100);
      return { before, after, pulled: before - after > 100 };
    });
    const toDuties = async () => {
      await go(r.page, "readiness");
      await r.page.locator(`[data-testid="queue-group"][data-match="${MICH}"] [data-rule="O4"] button`).first().click({ timeout: 15000 });
      await tid(r.page, "duty-roster").waitFor({ timeout: 15000 });
    };
    await toDuties();
    const held = await pulled();
    await r.page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('[data-testid="mc-back"]')).focus({ preventScroll: true }));
    const freed = await pulled();
    ok("...a page still growing brings the roster back, until focus moves elsewhere on it", held.pulled && !freed.pulled, JSON.stringify({ held, freed }));
    await toDuties();
    const held2 = await pulled();
    // Another tab, chosen as a screen reader chooses it (a click with no touch before it), then Back to this one.
    await r.page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('[role="tab"][data-testid^="mc-tab-"]:not([aria-selected="true"])')).click());
    await tid(r.page, "match-details").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    const left = await tid(r.page, "match-details").count() === 0;
    await r.page.evaluate(() => history.back());
    await tid(r.page, "duty-roster").waitFor({ timeout: 5000 }).catch(() => {});
    const again = await tid(r.page, "duty-roster").count() ? await pulled() : null;
    ok("...and leaving the tab lets it go for good: coming back to it does not pull the page", held2.pulled && left && !!again && !again.pulled, JSON.stringify({ held2, left, again }));
    await r.page.setViewportSize(DESK);
    await r.page.waitForTimeout(600);
    ok("back on To resolve, tonight's row opens its own fixture", await go(r.page, "readiness"));
    await r.page.waitForFunction(() => { const q = document.querySelector('[data-testid="queue"]'); return q && !/Reading/.test(q.innerText); }, null, { timeout: 30000 }).catch(() => {});
    await r.page.locator(`[data-testid="queue-group"][data-match="${DAY}"] [data-rule="O4"] button`).first().click({ timeout: 4000 });
    await afterReads(r.page, 1500);
    ok("...tonight's: its details, not Michaelhouse's", await tid(r.page, "match-details").getAttribute("data-match") === DAY && await tid(r.page, "match-details").count() === 1);
    const rosterText = (await inner(r.page, "duty-covered")).trim();
    ok(`...and its duty roster says what the row said ("${coveredText}")`, rosterText === coveredText, rosterText);
    ok("no page errors, no scoping refusals", r.errors.length === 0 && r.refusals.length === 0, [...r.errors, ...r.refusals].join(" | "));
    await r.ctx.close();
  }

  // ══ 6d · Recent matches (pilot item 5) ══════════════════════════════════
  group("Recent matches on the Dashboard: the side's last three finished, the result and totals as the result read says, our boys' figures as the scorecard says, and a corrected ball moves them");
  {
    // A finished match of the walk's own, with a scorecard, two days ago: Hilton bat two
    // overs (Whitfield 4,0,2,6,0,4 = 16 off 6; Bekker 2,2,0,0,4,0 = 8 off 6: even runs, so
    // each faces his whole over), Westville make 9/1 (Naidoo 1 for 8 off his over, Seven
    // 0 for 1). With the seed's two finished 1XI fixtures (...0001, no log; ...0004, a
    // log with no innings_start) these are the coach's last three.
    const FIN = (await q(
      `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, sport, format, overs, status)
       values ($1, '1XI', $2, '1XI', 'Westville Boys'' High 1XI', ${sqlAgo("10 minutes")}, 'cricket', 'T20', 2, 'live') returning id`, [HIL, WES]))[0].id;
    const { inningsStart, inningsEnd, batters, bowler, ball, voidEvent, BALL_TYPE } = await import("@scrbrd/scoring");
    const hil = ["whitfield", "bekker", "naidoo", "seven"].map((k) => ({ id: ids[k], name: names[k] }));
    const opp = ["Opp Alpha", "Opp Bravo", "Opp Charlie"].map((n) => ({ id: n, name: n }));
    const finLog = [];
    const add = (ev, innings) => finLog.push({ ...ev, innings, id: `recent-${finLog.length + 1}`, clientTs: Date.now() - 2 * 86400e3 + finLog.length * 20000 });
    add(inningsStart({ battingTeam: "1XI", bowlingTeam: "Westville Boys' High 1XI", squad: hil, bowlingSquad: opp, overs: 2, captureProfile: "full" }), 0);
    add(batters({ striker: ids.whitfield, nonStriker: ids.bekker }), 0);
    add(bowler({ bowler: "Opp Alpha" }), 0);
    for (const v of [4, 0, 2, 6, 0, 4]) add(ball({ type: BALL_TYPE.RUN, value: v }), 0);
    add(bowler({ bowler: "Opp Bravo" }), 0);
    for (const v of [2, 2, 0, 0, 4, 0]) add(ball({ type: BALL_TYPE.RUN, value: v }), 0);
    add(inningsEnd({ reason: "overs_complete", confirmed: { runs: 24, wickets: 0, balls: 12 } }), 0);
    add(inningsStart({ battingTeam: "Westville Boys' High 1XI", bowlingTeam: "1XI", squad: opp, bowlingSquad: hil, overs: 2, captureProfile: "full" }), 1);
    add(batters({ striker: "Opp Alpha", nonStriker: "Opp Bravo" }), 1);
    add(bowler({ bowler: ids.naidoo }), 1);
    for (const v of [0, 0, 6, 0]) add(ball({ type: BALL_TYPE.RUN, value: v }), 1);
    add(ball({ type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled" }), 1);
    add(batters({ striker: "Opp Charlie" }), 1);
    add(ball({ type: BALL_TYPE.RUN, value: 2 }), 1);
    add(bowler({ bowler: ids.seven }), 1);
    for (const v of [0, 1, 0, 0, 0, 0]) add(ball({ type: BALL_TYPE.RUN, value: v }), 1);
    await writeEvents(q, FIN, finLog);
    await q(`update match set status = 'complete' where id = $1`, [FIN]);
    const SEED_DONE = ["77777777-0000-0000-0000-000000000001", "77777777-0000-0000-0000-000000000004"];
    const notices0 = (await q(`select count(*)::int n from notification`))[0].n;

    // The same result read the card makes, fetched raw with the coach's own token, put in words again here.
    const ovs = (b) => (b % 6 ? `${Math.floor(b / 6)}.${b % 6}` : String(b / 6));
    const sideWords = (r, side) => (r?.innings ?? []).filter((i) => i.side === side && i.superOver == null).sort((a, b) => a.innings - b.innings)
      .map((i) => `${i.wickets >= 10 ? `${i.runs} all out` : `${i.runs}/${i.wickets}`}${i.balls ? ` (${ovs(i.balls)} ov)` : ""}`).join(" & ");
    const expectLine = async (id) => { const r = (await call(`/api/matches/${id}/result`, { token: coach })).body; return { result: r?.result?.text ?? "", ours: sideWords(r, "home"), theirs: sideWords(r, "away") }; };
    const shown = (page) => page.$$eval('[data-testid="day-recent"] li[data-testid^="recent-match-"]', (els) => els.map((e) => ({
      id: e.getAttribute("data-testid").slice("recent-match-".length), result: e.getAttribute("data-result"), ours: e.getAttribute("data-ours"), theirs: e.getAttribute("data-theirs"),
      corrected: !!e.querySelector('[data-testid="recent-corrected"]') })));
    const figure = (page, list, id) => page.locator(`[data-testid="recent-${list}-${id}"]`).first().getAttribute("data-figure", { timeout: 1500 }).catch(() => null);
    const ready = (page) => page.waitForFunction(() => { const c = document.querySelector('[data-testid="day-recent"]'); return c && !c.querySelector('[data-testid="recent-loading"]'); }, null, { timeout: 15000 }).catch(() => {});

    const rc = await open({ viewport: PHONE });
    await signIn(rc.page, "coach@example.invalid");
    await go(rc.page, "dashboard");
    await ready(rc.page);
    const lines = await shown(rc.page);
    const recentText = await inner(rc.page, "day-recent");
    dbg("RECENT", recentText);
    ok("the coach's Dashboard has one Recent matches card, for his side", await tid(rc.page, "day-recent").count() === 1 && /^RECENT MATCHES/i.test(recentText), recentText.slice(0, 200));
    ok("...the last three finished, newest first: the walk's, then the seed's two (no live match, no fixture to come)",
       lines.map((l) => l.id).join() === [FIN, ...SEED_DONE].join(), lines.map((l) => l.id));
    for (const l of lines) {
      const want = await expectLine(l.id);
      ok(`...${l.id === FIN ? "the walk's match" : `seed ${l.id.slice(-4)}`}: the result and both totals are the result read's ("${want.result}"; ${want.ours || "—"} v ${want.theirs || "—"})`,
         l.result === want.result && l.ours === want.ours && l.theirs === want.theirs, JSON.stringify({ shown: l, want }));
    }
    const fin0 = await expectLine(FIN);
    ok("...the walk's match by hand: Hilton 24/0 (2 ov), Westville 9/1 (2 ov), Hilton won by 15 runs",
       fin0.ours === "24/0 (2 ov)" && fin0.theirs === "9/1 (2 ov)" && /won by 15 runs$/.test(fin0.result), JSON.stringify(fin0));
    ok("...the seed's 0004: 172/2 off 16 overs, as the result read files it", lines[2]?.ours === "" && lines[2]?.theirs === "172/2 (16 ov)", JSON.stringify(lines[2]));
    // Slice 18: the coach's card in his voice, "16 off 6"; the overs bare in brackets, "1 for 8 (1)".
    ok("our boys' runs, as the scorecard has them: Whitfield 16 off 6, Bekker 8 off 6",
       await figure(rc.page, "bat", WHITFIELD) === "16 off 6" && await figure(rc.page, "bat", BEKKER) === "8 off 6",
       `${await figure(rc.page, "bat", WHITFIELD)} | ${await figure(rc.page, "bat", BEKKER)}`);
    ok("our wickets: Naidoo 1 for 8 (1); Seven, wicketless, not listed",
       await figure(rc.page, "bowl", NAIDOO) === "1 for 8 (1)" && await rc.page.locator(`[data-testid="recent-bowl-${SEVEN}"]`).count() === 0, await figure(rc.page, "bowl", NAIDOO));
    const otherSide = ["Opp Alpha", "Opp Bravo", "Opp Charlie"].filter((n) => recentText.includes(n));
    ok("no boy of the other school is named, summed or ranked (D8)", otherSide.length === 0, otherSide.join());
    const insBat = (await inner(rc.page, "recent-insight-bat")).trim(), insBowl = (await inner(rc.page, "recent-insight-bowl")).trim();
    ok("insight: the top scorer, plainly counted, the rate held under thirty balls",
       insBat === `Top scorer over the last 3 matches: ${names.whitfield}, 16 runs from 6 balls. No strike rate: 6 balls is fewer than the 30 a rate needs.`, insBat);
    ok("insight: the most wickets, the economy held under thirty balls",
       insBowl === `Most wickets over the last 3 matches: ${names.naidoo}, 1 for 8 (1). No economy rate: 6 balls is fewer than the 30 a rate needs.`, insBowl);
    const src = (await inner(rc.page, "recent-source")).trim();
    ok("the source line names the reads, the denominator (1 of 3 scorecards) and 'as at' the read", /^From each match's result and scorecard; our boys only, from 1 of 3 scorecards · as at \d{2}:\d{2}$/.test(src), src);
    const lk = leaks(recentText);
    ok(`none of the never-words, no injury, no reason, no phone number (${lk.length})`, lk.length === 0, lk.join(" | "));
    const f9 = await floors(rc.page, '[data-testid="day-recent"]');
    ok(`at 390: nothing under 12px (${f9.small.length}), nothing tapped under 44px (${f9.tiny.length})`, f9.small.length === 0 && f9.tiny.length === 0, [...f9.small, ...f9.tiny].slice(0, 4).join(" · "));
    ok("no horizontal scroll at 390", await rc.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await tid(rc.page, `recent-open-${FIN}`).click({ timeout: 4000 });
    await tid(rc.page, "match-view").waitFor({ timeout: 10000 }).catch(() => {});
    ok("'Open the match' opens that fixture in the Match Centre", await tid(rc.page, "match-view").count() === 1 && await tid(rc.page, "os-main").getAttribute("data-page") === "matches");
    ok("no page errors, no scoping refusals", rc.errors.length === 0 && rc.refusals.length === 0, [...rc.errors, ...rc.refusals].join(" | "));
    await rc.ctx.close();

    // The team manager: the side, by capability; no player.performance.read, so no boy's figure.
    const tmp = await open({ viewport: PHONE });
    await signIn(tmp.page, "manager.cockpit@example.invalid");
    await go(tmp.page, "dashboard");
    await ready(tmp.page);
    ok("the team manager: the card with the results and totals", await tid(tmp.page, "day-recent").count() === 1 && (await shown(tmp.page)).length === 3);
    ok("...and no boy's runs or wickets, no insight (player.performance.read is not his)",
       await tid(tmp.page, "recent-bat").count() === 0 && await tid(tmp.page, "recent-bowl").count() === 0 && await tid(tmp.page, "recent-insights").count() === 0);
    await tmp.ctx.close();

    // A parent and a pupil: never the card, nothing that suggests one.
    for (const [who, email] of [["a parent", "parent@example.invalid"], ["a pupil", "pillay@example.invalid"], ["a scorer", "scorer@example.invalid"]]) {
      const s = await open({ viewport: PHONE });
      await signIn(s.page, email);
      await go(s.page, "dashboard");
      await afterReads(s.page, 1500);
      ok(`${who}: no Recent matches card on Home`, await tid(s.page, "day-recent").count() === 0 && !/Recent matches/i.test(await text(s.page).catch(() => "")));
      await s.ctx.close();
    }

    // The correction: an approved amendment voids Whitfield's six (as tools/fixture-matchcentre.mjs writes one).
    const six = finLog.find((e) => e.kind === "ball" && e.value === 6 && e.innings === 0);
    const lastSeq = (await q(`select max(seq)::int s from ball_event where match_id = $1`, [FIN]))[0].s;
    await writeEvents(q, FIN, [{ ...voidEvent({ target: six.id, reason: "amendment" }), amendment: "coach-recent-1", innings: 0, id: "amendment:coach-recent-1", clientTs: Date.now() }], lastSeq);
    const fin1 = await expectLine(FIN);
    ok("the result read moves with the correction: Hilton 18 now, not 24", fin1.ours.startsWith("18/0") && fin1.result !== fin0.result, JSON.stringify(fin1));
    const ra = await open({ viewport: PHONE });
    await signIn(ra.page, "coach@example.invalid");
    await go(ra.page, "dashboard");
    await ready(ra.page);
    const after = (await shown(ra.page)).find((l) => l.id === FIN);
    ok("after the correction the card reads the corrected result and total", after?.result === fin1.result && after?.ours === fin1.ours && after?.theirs === fin1.theirs, JSON.stringify({ after, fin1 }));
    ok("...says the match was corrected", after?.corrected === true);
    ok("...and Whitfield's runs move with the scorecard: 12 off 6, Bekker 6 off 5",
       await figure(ra.page, "bat", WHITFIELD) === "12 off 6" && await figure(ra.page, "bat", BEKKER) === "6 off 5",
       `${await figure(ra.page, "bat", WHITFIELD)} | ${await figure(ra.page, "bat", BEKKER)}`);
    ok("...and the insight with them", (await inner(ra.page, "recent-insight-bat")).includes(`${names.whitfield}, 12 runs from 6 balls.`), await inner(ra.page, "recent-insight-bat"));
    await ra.ctx.close();
    ok("the card notified nobody (D11): no notification written", (await q(`select count(*)::int n from notification`))[0].n === notices0);
  }

  // ══ 7 · The live tab ════════════════════════════════════════════════════
  group("The live tab: the Board, our bowlers with the cap's own words, the strip, the phases, the wheel");
  const bowled = Object.fromEntries(Object.entries(ids).map(([k, id]) => [id, ATTACK.filter((w) => w === k).length * 6]));
  const lv = await open({ viewport: DESK });
  await signIn(lv.page, "coach@example.invalid");
  ok("the coach opens the live fixture", await openMatch(lv.page, FIELD));
  // Slice 10: once a ball is bowled the Summary is the default; Coach stays first; the header says which way round.
  ok("SLICE 10: a ball has been bowled, so it opens on the Summary, the Coach tab still first",
     await tid(lv.page, "mc-tab-summary").getAttribute("aria-selected").catch(() => null) === "true"
     && (await lv.page.$$eval('[role="tablist"][data-testid="mc-tabs"] [role="tab"]', (els) => els.map((e) => e.getAttribute("data-testid"))))[0] === "mc-tab-coach");
  ok(`...and the header says his side's part: "${await inner(lv.page, "mc-our-line").catch(() => "")}"`, /^We're (bowling|batting)$/.test((await inner(lv.page, "mc-our-line").catch(() => "")).trim()));
  await coachTab(lv.page);
  ok("the Board is on it", await tid(lv.page, "coach-board").count() === 1);
  for (const [who, id] of [["Naidoo", NAIDOO], ["Whitfield", WHITFIELD], ["Bekker", BEKKER], ["Seven", SEVEN]]) {
    const want = capWords(bowled[id], PLAY, { unconfirmed: false });
    const got = (await tid(lv.page, `coach-cap-${id}`).first().innerText({ timeout: 1500 }).catch(() => null))?.trim() ?? null;
    ok(`${who} (${bowled[id]} balls): the tab says ${want === null ? "nothing" : `"${want}"`}, as capWords() does for the pad and the Captain tab`, got === want, `${got} v ${want}`);
  }
  ok("OUR BOWLERS · overs left", /Our bowlers · overs left/i.test(await inner(lv.page, "coach-bowlers")));
  ok("...the phases draw", await tid(lv.page, "coach-phase-powerplay").count() === 1, await inner(lv.page, "coach-phases"));
  ok("...the over story, last two", (await lv.page.$$('[data-testid="coach-story"] li')).length === 2);
  ok("...the wheel, and a filter by shot", await tid(lv.page, "coach-wheel").count() >= 1 && await tid(lv.page, "coach-wheel-drive").count() === 1);
  await tid(lv.page, "coach-wheel-drive").click({ timeout: 3000 });
  ok("...filtering to the drive keeps a wheel", await tid(lv.page, "wagon-analysis-wheel").count() >= 1);
  // GA-I28: the Match Centre's wheel filters, over the rows the tab already holds.
  {
    const wheel = tid(lv.page, "coach-wheel").first();
    const spokes = () => wheel.locator("[data-spoke]").count();
    const placedBy = (who) => ATTACK.filter((w, o) => w === who && o % 3 === 0).length; // the seed places one drive in overs 0, 3, 6, 9, 12
    const placed = ATTACK.filter((_, o) => o % 3 === 0).length;
    ok("wheel analysis: the panel is on the Coach tab", await wheel.locator('[data-testid="wagon-analysis"]').count() === 1);
    ok(`...run chips: all, 1, 2, 3, 4 and 6 are there, "all" counts the ${placed} placed shots`,
      (await Promise.all(["all", "1", "2", "3", "4", "6"].map((k) => wheel.locator(`[data-testid="wagon-chip-${k}"]`).count()))).every((c) => c === 1)
      && (await wheel.locator('[data-testid="wagon-chip-all"]').innerText()).includes(String(placed)));
    ok(`...${placed} spokes drawn to start with`, await spokes() === placed, await spokes());
    await wheel.locator('[data-testid="wagon-chip-6"]').click({ timeout: 3000 });
    ok("...a run chip narrows the wheel: the 6s chip leaves no spoke of fours", await spokes() === 0, await spokes());
    await wheel.locator('[data-testid="wagon-chip-4"]').click({ timeout: 3000 });
    ok(`...the 4s chip keeps all ${placed}`, await spokes() === placed, await spokes());
    await wheel.locator('[data-testid="wagon-chip-4"]').click({ timeout: 3000 }); // off again
    ok("...a bowler filter for each of our bowlers who bowled, and only them",
      (await wheel.locator('[data-testid^="wagon-bowler-"]').count()) === 5 && (await wheel.locator('[data-testid="wagon-bowler-all"]').count()) === 1
      && (await Promise.all([NAIDOO, WHITFIELD, BEKKER, SEVEN].map((id) => wheel.locator(`[data-testid="wagon-bowler-${id}"]`).count()))).every((c) => c === 1));
    await wheel.locator(`[data-testid="wagon-bowler-${NAIDOO}"]`).click({ timeout: 3000 });
    ok(`...a bowler narrows the wheel: Naidoo's ${placedBy("naidoo")} placed shots of ${placed}`, await spokes() === placedBy("naidoo"), await spokes());
    await wheel.locator(`[data-testid="wagon-bowler-${WHITFIELD}"]`).click({ timeout: 3000 });
    ok("...a bowler with no placed shot says so, in words, and draws no wheel",
      await spokes() === 0 && await wheel.locator('[data-testid="wagon-analysis-wheel"]').count() === 0 && /No shots placed/.test(await wheel.innerText()));
    await wheel.locator('[data-testid="wagon-bowler-all"]').click({ timeout: 3000 });
    ok("...off side against on side, and the eight named areas",
      /off side/i.test(await wheel.innerText()) && /on side/i.test(await wheel.innerText()) && await wheel.locator('[data-testid^="wagon-area-"]').count() === 8,
      `${await wheel.locator('[data-testid^="wagon-area-"]').count()} areas`);
    ok("...no batter chooser (the wheel is the innings, as before) and no match chooser", await wheel.locator('[data-testid^="wagon-batter-"], [data-testid^="wagon-match-"]').count() === 0);
    ok("...no percentage on the Coach tab's wheel (the never-list)", !/\d\s?%/.test(await wheel.innerText()), await wheel.innerText());
    const fw = await floors(lv.page, '[data-testid="coach-wheel"]');
    ok(`...desktop: nothing under 12px (${fw.small.length}), nothing tapped under 44px (${fw.tiny.length})`, fw.small.length === 0 && fw.tiny.length === 0, [...fw.small, ...fw.tiny].slice(0, 4).join(" · "));
    const wp = await open({ viewport: PHONE });
    await signIn(wp.page, "coach@example.invalid"); await openMatch(wp.page, FIELD); await coachTab(wp.page);
    const pw = await floors(wp.page, '[data-testid="coach-wheel"]');
    ok(`...phone (390): the filters are there, nothing under 12px (${pw.small.length}), nothing tapped under 44px (${pw.tiny.length})`,
      await wp.page.locator('[data-testid="coach-wheel"] [data-testid="wagon-chip-4"]').count() === 1 && pw.small.length === 0 && pw.tiny.length === 0, [...pw.small, ...pw.tiny].slice(0, 4).join(" · "));
    ok("...phone: the page does not scroll sideways", await wp.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    ok("...phone: no page errors", wp.errors.length === 0 && wp.refusals.length === 0, [...wp.errors, ...wp.refusals].join(" | "));
    // Slice 10 (question 7): Today's live card leads his side's coach to the Coach tab; "Open scorer" only if he scores it.
    await go(wp.page, "dashboard");
    await tid(wp.page, "day-now").first().waitFor({ timeout: 10000 }).catch(() => {});
    const nowOpen = (await inner(wp.page, "day-now-open")).trim();
    ok(`SLICE 10: Today's live card leads him to the Coach tab ("${nowOpen}"), with no Open scorer beside it`,
       nowOpen === "Coach tab" && await tid(wp.page, "day-now-scorer").count() === 0, await inner(wp.page, "day-now"));
    ok(`...and says his side's part ("${(await inner(wp.page, "day-now-line")).trim()}")`, /^We're (bowling|batting)$/.test((await inner(wp.page, "day-now-line")).trim()));
    await tid(wp.page, "day-now-open").click({ timeout: 4000 }).catch(() => {});
    await afterReads(wp.page, 2500);
    ok("...one tap opens that fixture's Coach tab", await tid(wp.page, "mc-coach").count() === 1 && await tid(wp.page, "mc-tab-coach").getAttribute("aria-selected").catch(() => null) === "true");
    await wp.ctx.close();
  }
  await openDrawer(lv.page);
  const lcs = await cards(lv.page);
  const s2a = byRule(lcs, "S2a");
  ok("S2a: a card for Naidoo (at the cap), Whitfield (one over left) and Bekker (past it) — the cap's own sentences, verbatim",
     s2a.length === 3 && [[NAIDOO, "Has bowled his 4 overs"], [WHITFIELD, "Has 1 over left (4 an innings)"], [BEKKER, "5 overs; the conditions allow 4"]].every(([id, w]) => s2a.some((x) => x.text.includes(`${nm[id]} · ${w}`))), JSON.stringify(s2a.map((x) => x.text.split("\n")[1])));
  ok("S2a: in play, a card cannot be dismissed (it clears with the over)", s2a.every((x) => /clears by itself/.test(x.text)) && await tid(lv.page, "signal-seen-S2a").count() === 0);
  const lb = leaks(await inner(lv.page, "mc-panel-coach"));
  ok(`the live tab and its drawer: none of the never-words (${lb.length})`, lb.length === 0, lb.join(" | "));
  await lv.page.keyboard.press("Escape");
  // The manager on the same live match: the cap sentences (fixture.read), no spell line.
  const lm = await open({ viewport: DESK });
  await signIn(lm.page, "manager.cockpit@example.invalid"); await openMatch(lm.page, FIELD); await coachTab(lm.page);
  ok("the team manager's live tab has the same cap sentences", (await tid(lm.page, `coach-cap-${NAIDOO}`).first().innerText({ timeout: 1500 }).catch(() => "")).trim() === "Has bowled his 4 overs");
  ok("...and no spell line against the directive", await lm.page.$$eval('[data-testid^="coach-spell-"]', (e) => e.length) === 0);
  await lm.ctx.close();
  // SLICE 19: the limit as a second chip, in the match, at each state. The directive's day for the two boys' own
  // bands (U15 or U16, by the year) is set, for this block only, to Whitfield's overs today, so one render holds all three: Whitfield at his limit,
  // Bekker (more overs) past it, and Seven (Open: the competition's day) under it. Restored after.
  {
    const coachTok = await login("coach@example.invalid");
    const date = (await q(`select (starts_at at time zone 'Africa/Johannesburg')::date::text d from match where id = $1`, [FIELD]))[0].d;
    const dayOf = async () => Object.fromEntries((await rows(coachTok, `bowler_day?date=${date}&teamCode=1XI`)).map((r) => [r.player_id, r]));
    // Whitfield comes on to bowl the fifteenth over (a bowler event, no ball): the spell chip has its bowler on.
    const seqNow = (await q(`select max(seq)::int s from ball_event where match_id = $1`, [FIELD]))[0].s;
    await writeEvents(q, FIELD, [{ ...bowlerEvent({ bowler: WHITFIELD }), innings: 0, id: "cap-0-s19-on", clientTs: Date.now() }], seqNow);
    const d0 = await dayOf();
    const wf = d0[WHITFIELD]?.overs_today ?? 0, bk = d0[BEKKER]?.overs_today ?? 0, sv = d0[SEVEN]?.overs_today ?? 0;
    ok(`the stage: Whitfield ${wf}, Bekker ${bk} and Seven ${sv} overs today, Bekker the most`, wf >= 1 && bk > wf && sv >= 1, JSON.stringify({ wf, bk, sv }));
    const bands = [...new Set([d0[WHITFIELD]?.age_band, d0[BEKKER]?.age_band])];
    const before = await q(`select age_band, max_overs_per_day from bowling_directive where age_band = any($1)`, [bands]);
    ok(`...each on a school band with a day of its own (${bands})`, before.length === bands.length && bands.every((b) => /^U1[3-6]$/.test(b)), JSON.stringify(before));
    await q(`update bowling_directive set max_overs_per_day = $1 where age_band = any($2)`, [wf, bands]);
    try {
      const d1 = await dayOf();
      // The day's limit written again: the directive's (a pace bowler's) against the competition's for his band, the lower.
      const docDay = (band) => PLAY["bowling.limit"]?.[band]?.day ?? null;
      const want = (id) => {
        const r = d1[id]; if (!r) return null;
        const dir = r.pace === true && r.max_overs_per_day != null ? r.max_overs_per_day : null, doc = r.age_band ? docDay(r.age_band) : null;
        const max = dir == null ? doc : doc == null ? dir : Math.min(dir, doc);
        if (max == null) return null;
        const left = max - r.overs_today;
        return left > 0 ? `${left} over${left === 1 ? "" : "s"} left today` : left === 0 ? "At his limit for today" : `Past his limit · ${r.overs_today} of ${max}`;
      };
      const lc = await open({ viewport: DESK });
      await signIn(lc.page, "coach@example.invalid"); await openMatch(lc.page, FIELD); await coachTab(lc.page);
      await lc.page.waitForFunction(() => document.querySelector('[data-testid^="coach-daylimit-"]'), null, { timeout: 8000 }).catch(() => {});
      const dayChip = async (id) => (await tid(lc.page, `coach-daylimit-${id}`).first().innerText({ timeout: 1500 }).catch(() => null))?.trim() ?? null;
      const [w1, b1, s1] = [await dayChip(WHITFIELD), await dayChip(BEKKER), await dayChip(SEVEN)];
      ok(`at the limit: Whitfield reads "${w1}"`, w1 === "At his limit for today" && w1 === want(WHITFIELD), `${w1} v ${want(WHITFIELD)}`);
      ok(`past it: Bekker reads "${b1}"`, b1 === `Past his limit · ${bk} of ${wf}` && b1 === want(BEKKER), `${b1} v ${want(BEKKER)}`);
      ok(`under it: Seven reads "${s1}" (the competition's Open day)`, s1 != null && /^\d+ overs? left today$/.test(s1) && s1 === want(SEVEN), `${s1} v ${want(SEVEN)}`);
      // The spell: the bowler on now, his open spell against the directive's spell, as the read says it.
      const open1 = (await rows(coachTok, `bowling_spells?matchId=${FIELD}`)).filter((r) => r.bowler_id === WHITFIELD && r.innings === 0).sort((a, b) => b.spell_no - a.spell_no)[0];
      const sp = (await tid(lc.page, `coach-spell-${WHITFIELD}`).first().innerText({ timeout: 1500 }).catch(() => null))?.trim() ?? null;
      ok(`the spell chip for the bowler on, Whitfield: "${sp}", his open spell against the directive's`,
         !!open1 && open1.pace === true && open1.max_overs_per_spell != null && sp === `Spell ${open1.overs} of ${open1.max_overs_per_spell}`, `${sp} v ${JSON.stringify(open1)}`);
      ok("...and none for a bowler who is not on", await lc.page.$$eval('[data-testid^="coach-spell-"]', (e) => e.length) === 1);
      const limitChipsAll = await lc.page.$$eval('[data-testid^="coach-daylimit-"], [data-testid^="coach-spell-"]', (els) => els.map((e) => ({ tag: e.tagName, tone: e.getAttribute("data-tone"), mark: !!e.querySelector("svg"), text: e.innerText.trim() })));
      ok("...each a label, never a button, no reason and no guideline", limitChipsAll.length >= 3 && limitChipsAll.every((x) => x.tag === "SPAN" && !/because|guideline|injur|risk|stop/i.test(x.text)), JSON.stringify(limitChipsAll));
      // Kameel, 9 Dec ("Yes, warning tone"): at and past the day's limit, the warning tone and the mark; under it and the spell, neutral. Never red.
      ok("...at and past the day's limit in the warning tone with the mark; under it and the spell neutral",
         limitChipsAll.every((x) => x.tone === (/^(At his limit|Past his limit)/.test(x.text) ? "warning" : "neutral") && x.mark === (x.tone === "warning")), JSON.stringify(limitChipsAll));
      // S2c, the same words, to the side's coaches only (Kameel, 9 Dec: "Both now").
      await openDrawer(lc.page);
      const s2c = byRule(await cards(lc.page), "S2c");
      ok(`S2c: the coach's drawer says the chip's words ("Past his limit · ${bk} of ${wf}", "At his limit for today")`,
         s2c.some((x) => x.text.includes(`${nm[BEKKER]} · Past his limit · ${bk} of ${wf}`)) && s2c.some((x) => x.text.includes(`${nm[WHITFIELD]} · At his limit for today`)), JSON.stringify(s2c.map((x) => x.text.split("\n")[1])));
      await lc.page.keyboard.press("Escape");
      if (SHOTS) {
        await tid(lc.page, "coach-bowlers").first().screenshot({ path: `${SHOTS}/coach-bowlers-1366.png` }).catch(() => {});
        await lc.page.screenshot({ path: `${SHOTS}/coach-live-1366.png` });
        await lc.page.setViewportSize(PHONE); await lc.page.waitForTimeout(500);
        await tid(lc.page, "coach-bowlers").first().screenshot({ path: `${SHOTS}/coach-bowlers-390.png` }).catch(() => {});
      }
      const fl = await floors(lc.page, '[data-testid="coach-bowlers"]');
      ok(`...nothing under 12px (${fl.small.length}), nothing tapped under 44px (${fl.tiny.length})`, fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].slice(0, 4).join(" · "));
      // Hurt while the coach is on the tab: his load goes with the log's next entry, and no reload (Kameel, 23 Dec).
      {
        const HURT = "cccccccc-0000-0000-0000-0000000b1d02";
        // The week's panel is a before-the-match one; what the coach has of a load during it is the weekly signal.
        await openDrawer(lc.page);
        const s11Of = async () => byRule(await cards(lc.page), "S11").map((x) => x.text);
        const before = await s11Of();
        const his = (await rows(coachTok, "workload?teamCode=1XI")).find((w) => before.some((x) => x.includes(`${w.full_name} · `)));
        ok("HURT DURING THE MATCH, before: the drawer has a weekly signal naming him", !!his, JSON.stringify(before));
        try {
          await q(`insert into injury (id, school_id, player_id, injury_type, severity, date_injured, rtw_date, phase, restricted)
                   select $1, school_id, id, 'Side strain walk-b1d', 'minor', current_date, current_date + 9, 'active', true from player where id = $2`, [HURT, his?.player_id]);
          const at = (await q(`select max(seq)::int s from ball_event where match_id = $1`, [FIELD]))[0].s;
          await writeEvents(q, FIELD, [{ ...bowlerEvent({ bowler: WHITFIELD }), innings: 0, id: "cap-0-s19-hurt", clientTs: Date.now() }], at);
          await lc.page.waitForFunction((n) => ![...document.querySelectorAll('[data-testid^="signal-"][data-rule="S11"]')].some((e) => e.innerText.includes(`${n} · `)), his?.full_name, { timeout: 30000 }).catch(() => {});
          const left = await s11Of();
          ok("...recorded as hurt, his signal goes with the log's next entry and no reload, and the others stay", left.length === before.length - 1 && !left.some((x) => x.includes(`${his?.full_name} · `)), JSON.stringify({ before, left }));
          ok("...his limit for the day still stands beside his name: it protects him", byRule(await cards(lc.page), "S2c").length === s2c.length);
          await lc.page.keyboard.press("Escape");
        } finally {
          await q(`delete from injury where id = $1`, [HURT]);
          await q(`delete from notification where subject_kind = 'injury' and subject_id = $1`, [HURT]);
        }
      }
      ok("...no page errors", lc.errors.length === 0, lc.errors.join(" | "));
      await lc.ctx.close();
      // The team manager on the same live match: no limit chip, and no bowler_day asked.
      const lm2 = await open({ viewport: DESK });
      await signIn(lm2.page, "manager.cockpit@example.invalid"); await openMatch(lm2.page, FIELD); await coachTab(lm2.page);
      await lm2.page.waitForTimeout(1200);
      ok("the team manager: no limit chip on the live tab, and no load read asked", await lm2.page.$$eval('[data-testid^="coach-daylimit-"], [data-testid^="coach-spell-"]', (e) => e.length) === 0
         && !lm2.asked.some((r) => /^(workload|bowler_day|bowling_spells)\b/.test(r)), lm2.asked.filter((r) => /^(workload|bowler_day|bowling_spells)\b/.test(r)).join());
      await lm2.ctx.close();
      // The physio: the same chips on her Coach tab, and no longer the S2c card.
      const ph = await open({ viewport: DESK });
      await signIn(ph.page, "medical@example.invalid"); await openMatch(ph.page, FIELD); await coachTab(ph.page);
      await ph.page.waitForFunction(() => document.querySelector('[data-testid^="coach-daylimit-"]'), null, { timeout: 8000 }).catch(() => {});
      const phChip = (await tid(ph.page, `coach-daylimit-${BEKKER}`).first().innerText({ timeout: 1500 }).catch(() => ""))?.trim();
      const phOpened = await openDrawer(ph.page).catch(() => false);
      const phS2c = phOpened ? byRule(await cards(ph.page), "S2c") : [];
      ok(`the physio: her tab's chip reads "${phChip}", and her drawer has no S2c (the side's coaches only)`, phChip === `Past his limit · ${bk} of ${wf}` && phS2c.length === 0, JSON.stringify({ phChip, phOpened, n: phS2c.length }));
      await ph.ctx.close();
    } finally {
      for (const b of before) await q(`update bowling_directive set max_overs_per_day = $1 where age_band = $2`, [b.max_overs_per_day, b.age_band]);
    }
  }
  // After the match: the spells as recorded, and the cap's past-the-cap sentence.
  await q(`update match set status = 'complete' where id = $1`, [FIELD]);
  await backTo(lv.page, "coach@example.invalid", FIELD, false);
  ok("after: the spells as the log recorded them", await tid(lv.page, "coach-spells").count() === 1, await inner(lv.page, "mc-panel-coach"));
  await openDrawer(lv.page);
  const after2 = byRule(await cards(lv.page), "S2a");
  ok("after: only the bowler who went past the cap keeps a card, and it can be marked seen", after2.length === 1 && /Bekker · 5 overs; the conditions allow 4/.test(after2[0].text) && await tid(lv.page, "signal-seen-S2a").count() === 1, JSON.stringify(after2));
  await lv.page.keyboard.press("Escape");
  ok("the live tab raised no error", lv.errors.length === 0 && lv.refusals.length === 0, [...lv.errors, ...lv.refusals].join(" | "));
  await lv.ctx.close();

  // ══ 8 · Both themes, reduced motion ═════════════════════════════════════
  group("Floodlit, and reduced motion");
  {
    const fl = await open({ viewport: PHONE, scheme: "dark", reduced: true });
    await signIn(fl.page, "coach@example.invalid");
    await openMatch(fl.page, DAY); await coachTab(fl.page);
    if (SHOTS) await tid(fl.page, "coach-week").first().screenshot({ path: `${SHOTS}/coach-week-390-floodlit.png` }).catch(() => {});
    const f4 = await floors(fl.page);
    ok(`floodlit, phone: nothing under 12px (${f4.small.length}), nothing tapped under 44px (${f4.tiny.length})`, f4.small.length === 0 && f4.tiny.length === 0, [...f4.small, ...f4.tiny].slice(0, 4).join(" · "));
    await openDrawer(fl.page);
    const f5 = await floors(fl.page);
    ok(`floodlit drawer: nothing under 12px (${f5.small.length}), nothing tapped under 44px (${f5.tiny.length})`, f5.small.length === 0 && f5.tiny.length === 0, [...f5.small, ...f5.tiny].slice(0, 4).join(" · "));
    ok("reduced motion: no animation runs on the tab or the drawer",
       await fl.page.evaluate(() => [...document.querySelectorAll('[data-testid="mc-coach"] *, [data-testid="signals"], [data-testid="signals"] *')]
         .every((n) => getComputedStyle(n).animationName === "none" || getComputedStyle(n).animationDuration === "0s")));
    await fl.ctx.close();
  }

  ok("the API raised nothing unexpected", !apiErr.join("").match(/Unhandled|TypeError|ReferenceError/), apiErr.join("").slice(0, 300));
} catch (e) {
  fail++;
  console.log("  ✗ the walk itself threw", e?.stack ?? e);
} finally {
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill();
  await owner.end().catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
