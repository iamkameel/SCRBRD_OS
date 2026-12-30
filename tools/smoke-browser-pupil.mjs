#!/usr/bin/env node
/**
 * The pupil's app, from a browser, signed in as the pupil (redesign step 4,
 * phase A; docs/design/STEP4_parent_pupil.md §2.2, §8).
 *
 * R Pillay holds `player` on the 1st XI and `selfaccess` on his own record
 * (db/98). His app is Home · Matches · Passport · Me: his next fixture with
 * his team-sheet line, his bus and HIS answer; his side's matches; his
 * passport, figures first; and his own file. What the walk proves:
 *
 *   - Home shows his team-sheet line and his own availability, and no
 *     team-mate's answer, reason or name;
 *   - he answers for himself from his fixture, and the row says he did;
 *   - Passport shows his figures — a scorebook innings he played — and the
 *     Wheel tab (SCRBRD-102) draws;
 *   - his personal bests (RECOGNITION R5): School Records first, in the
 *     spec's empty-state words, Friendly under the filter, never a rank;
 *   - the Match Centre lights his own row and offers a wheel for him only;
 *   - Me shows his own injury record, the nature and the physio's notes
 *     (selfaccess), and his conduct record only when he asks for it (§9 Q6);
 *   - THE FLIPPED ASSERTION (K3, db/55): no team-mate's injury, fitness or
 *     return date reaches him — not on the team sheet, and not through the
 *     reads behind it;
 *   - nothing read under 12px and nothing tapped under 44px, at phone width;
 *   - NO ORDERED LIST OF TEAM-MATES IS DRAWN (recognition R5b, D23, A15): not
 *     on any of his four screens, and not for a pupil who holds `player`
 *     with no file of his own (the seed's spectator@ account), whose menu is
 *     the staff one and reaches Competitions and Leagues: no Top Performers
 *     card, no Top Performers or Awards tab, no MVP, though his reads carry
 *     his side's figures;
 *   - no scoping refusals, no page errors;
 *   - A TEAM-MATE'S FIGURES ARE REFUSED (REACH-D2, Kameel 7 Nov 2026; the
 *     two exceptions of 11 Nov, and 12 Nov's "career and match-ups too"):
 *     unnamed, his reads are his own; a team-mate NAMED, as "Me v a
 *     team-mate" names him, gives his career, every season and his batting
 *     match-ups, and never his wheel, bests or dismissal breakdown; a boy of
 *     another side named gives nothing; the captain reads his side's season
 *     rows for his season and nothing lifetime, and loses them with the
 *     honour;
 *   - THE CAPTAIN'S VIEW (SCRBRD-138 phase A): the seed's pupil is awarded
 *     `captain` for the walk and it is withdrawn after. With it, his Home
 *     carries the card, his fixture the section, his match the tab; a
 *     team-mate without the honour has none of them; after the withdrawal
 *     they are gone on the next load; so they are when the honour's side is
 *     not his; a vice-captain has the same view under his own label. The tab
 *     says overs left in the cap's own words (the pad's sentence, from the
 *     scoring package), says no injury, fitness word, guideline,
 *     availability or reason, offers no row to open, and puts no child of
 *     another school on screen beyond the log's own names.
 *   - THE COACH'S PLAN (SCRBRD-138 phase B, docs/design/SCRBRD-138_phaseB.md
 *     §7.3): the coach writes a plan with "physio" in it and is refused with
 *     the word on the screen, read out, his words kept (and the server's own
 *     refusal shows the same way); writes a clean one; the captain's card
 *     shows the line; a team-mate's fixture screen and a parent's show the
 *     block, above the captain's section, each naming the coach who wrote it
 *     (db/103: "Plan from C Hendricks"), and every one of them found behind
 *     101 newer posts, read narrowed to the fixture; a boy of another side
 *     has no plan in his Home or his reads, nor its author;
 *     the Captain tab's row opens; the coach withdraws;
 *     the block, the line and the row are gone on the next load, Notices says
 *     it was withdrawn, and no notification row carries a recipient.
 *

 * Every fixture here takes an explicit date.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-pupil.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { bookCard, writeBookInnings } from "./book-innings.mjs";
import { capWords } from "@scrbrd/scoring";
import { saDate } from "../apps/web/src/lib/saTime.js";
import { ATTACK, buildCaptainFixtures, fixConditions, PLAY } from "./fixture-captain.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { pickTab, tabIds } from "./walk-tabs.mjs";
import { rankingsOnScreen } from "./walk-rankings.mjs";
import { rowLinks, sheetChecks } from "./walk-passport.mjs";
import { destLocator, destByWord, openAbout } from "./walk-nav.mjs";

const WEB_PORT = port(4366);
const API_PORT = port(8966);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 220)}`); } };
const group = (t) => console.log("\n" + t);

const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";      // the pupil
const WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";   // a team-mate
const BEKKER = "aaaaaaaa-0000-0000-0000-000000000002";      // a team-mate, injured (rtw 2026-10-10)
const NAIDOO = "aaaaaaaa-0000-0000-0000-000000000003";
const OVAL = "ffffffff-0000-0000-0000-000000000001";
// A team-mate's health, in every form it could leak in: the injury, the tier
// word, the fitness column's words, the return date written either way.
// (Not "unavailable": it is one of his own three answer keys on this screen.)
// The team-mate's return date is the seed's current_date + 9 (db/98), so it is
// read from the database below and added there, never pinned here: a pinned
// "10 Oct" outlived it and became the pupil's own fixture day (9 Oct).
let HEALTH = /shoulder|impingement|rehab|injur|fitness|not fit/i;

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-pupil-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

const owner = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await owner.query(text, params)).rows;
// BEKKER's return date, in each form a screen could print it: "18 Oct",
// "2026-10-18", "Back Sun 18".
const [RTW] = await q(`select to_char(rtw_date, 'FMDD Mon') as dm, to_char(rtw_date, 'Dy FMDD') as dd, rtw_date::text as iso
                         from injury where id = 'cccccccc-0000-0000-0000-000000000002'`);
const RTW_WORDS = `${RTW.dm}|${RTW.iso}|Back ${RTW.dd}`;
HEALTH = new RegExp(`${HEALTH.source}|${RTW_WORDS}`, "i");
const browser = await chromium.launch({ ...launchOptions() });

/** A fresh context per sitting; a phone by default. `reads` records the conduct record's read. */
async function open({ phone = true } = {}) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [], refusals = [], reads = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (/\[scrbrd\] getData\(/.test(t)) refusals.push(t);
    if (m.type() === "error" && !/Failed to load resource/.test(t)) errors.push(t);
  });
  page.on("request", (r) => { if (r.url().includes("/api/read/disciplinary_records")) reads.push(r.url()); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors, refusals, reads };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
/** Open every attribute's history: the dots stand behind the line under each bar. */
async function openHistories(page) {
  await page.locator('[data-testid^="history-toggle-"]').first().waitFor({ timeout: 12000 }).catch(() => {});
  const shut = page.locator('[data-testid^="history-toggle-"][aria-expanded="false"]');
  for (let n = await shut.count(); n > 0; n--) await shut.first().click({ timeout: 4000 }).catch(() => {});
}
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 5000 }).catch(() => "");
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
/** A dev-login token, and one read's rows as that reader: the screen's checks compare with these. */
const devToken = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, deviceId: "pupil-walk-trend" }) })).json())?.token;
const readRows = async (token, path) => (await (await fetch(`${API}/api/read/${path}`, { headers: { authorization: `Bearer ${token}` } })).json().catch(() => null))?.rows ?? [];
/**
 * GA-I23 B2: the season-trend panel under `root`, against the read's own
 * rows for that boy: the season it opened on, a point per innings of it,
 * the runs, the scorebook's points; the table behind "Show as table"; the
 * spoken summary; and at 320px nothing wider than the screen.
 */
async function trendChecks(page, root, rows, who) {
  const panel = page.locator(`[data-testid="${root}"] [data-testid="season-trend"]`).first();
  await page.waitForFunction((r) => { const el = document.querySelector(`[data-testid="${r}"] [data-testid="season-trend"]`); return el && el.getAttribute("data-state") !== "loading"; },
    root, { timeout: 15000 }).catch(() => {});
  ok(`${who}: the innings-by-innings panel draws`, await panel.count() === 1);
  const current = rows.find((r) => r.current_season)?.season ?? "";
  ok(`${who}: it opens on this season, the read's own label`, (await panel.getAttribute("data-season").catch(() => null)) === current, `${current} · ${await panel.getAttribute("data-season").catch(() => "")}`);
  const these = rows.filter((r) => r.season === current);
  const points = await panel.locator('[data-testid="season-trend-point"]').evaluateAll((els) => els.map((e) => ({ runs: e.getAttribute("data-runs"), source: e.getAttribute("data-source"), out: e.getAttribute("data-out") })));
  if (!current) {
    ok(`${who}: no innings this season, said in words, no chart`, /Did not bat this season\./.test(await panel.innerText()) && points.length === 0);
    return;
  }
  ok(`${who}: a point per innings the read returned, in its order`, JSON.stringify(points) === JSON.stringify(these.map((r) => ({ runs: String(r.runs), source: r.source, out: r.out ? "true" : "false" }))),
     JSON.stringify(points) + " vs " + JSON.stringify(these.map((r) => [r.runs, r.source, r.out])));
  const runs = (await panel.locator('[data-figure="Runs"]').innerText().catch(() => "")).trim();
  ok(`${who}: the season's runs are the read's sum`, runs === String(these.reduce((s, r) => s + Number(r.runs), 0)), runs);
  const said = (await panel.innerText()).replace(/\s+/g, " ");
  if (these.length < 6) ok(`${who}: under 6 innings, no line, and the basis says so in B3's words`,
    await panel.getAttribute("data-line") === "none" && new RegExp(`Only ${these.length} innings, fewer than the 6 this needs\\. A guide, not a result\\.`).test(said), said.slice(0, 300));
  if (these.some((r) => r.source === "scorebook")) ok(`${who}: a scorebook innings is a point of its own, and the note says it is the book's`, points.some((p) => p.source === "scorebook") && /from a scorebook/.test(said), said.slice(0, 300));
  ok(`${who}: no verdict words (Q9)`, !/\b(in form|improving|declining|best|struggling)\b/i.test(said), said.slice(0, 200));
  const summary = await panel.locator('[data-testid="season-trend-summary"]').textContent().catch(() => "");
  ok(`${who}: a spoken summary, read out for the chart and hidden on screen`, new RegExp(`${these.length} innings`).test(summary ?? "")
     && await panel.locator('[data-testid="season-trend-summary"].sr-only').count() === 1
     && (await panel.locator('[data-testid="season-trend-chart"]').getAttribute("aria-describedby")) === await panel.locator('[data-testid="season-trend-summary"]').getAttribute("id"), summary);
  const toggle = panel.locator('[data-testid="season-trend-table-toggle"]');
  await toggle.click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(200);
  const tableRows = await panel.locator('[data-testid="season-trend-table"] tbody tr').count();
  ok(`${who}: Show as table opens a table, a row per innings`, await toggle.getAttribute("aria-expanded") === "true" && tableRows === these.length, tableRows);
  const tb = await toggle.boundingBox();
  ok(`${who}: ...its button 44px`, (tb?.height ?? 0) >= 43.5, tb?.height);
  await toggle.click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(200);
  ok(`${who}: ...and Hide table closes it`, await panel.locator('[data-testid="season-trend-table"]').count() === 0 && await toggle.getAttribute("aria-expanded") === "false");
  await page.setViewportSize({ width: 320, height: 720 });
  await page.waitForTimeout(400);
  const fit = await page.evaluate((r) => {
    const el = document.querySelector(`[data-testid="${r}"]`);
    const wide = el ? [...el.querySelectorAll("*")].filter((n) => n.getBoundingClientRect().right > window.innerWidth + 0.5).map((n) => n.tagName + (n.getAttribute("data-testid") ? `#${n.getAttribute("data-testid")}` : "")) : ["no panel"];
    return { page: document.documentElement.scrollWidth, inner: window.innerWidth, wide };
  }, root);
  ok(`${who}: at 320px nothing overflows, the page or the panel`, fit.page <= fit.inner && fit.wide.length === 0, JSON.stringify(fit).slice(0, 300));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
}
async function signIn(page) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await click(page, /pillay@example\.invalid/, 4000);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2200);
  return (await tid(page, "persona-bar").count()) === 1;
}
async function go(page, key) {
  const l = (await destLocator(page, key));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1800);
  return (await tid(page, "os-main").getAttribute("data-page")) === key;
}
/** §3.2 and §3.5 over the main area, the header and the bar. */
async function floors(page, roots = '[data-testid="os-main"], [data-testid="persona-bar"], [data-testid="mnav"]') {
  return page.evaluate((sel) => {
    const small = [], tiny = [];
    for (const root of document.querySelectorAll(sel)) {
      for (const n of [root, ...root.querySelectorAll("*")]) {
        if (n.closest(".sr-only")) continue;
        const cs = getComputedStyle(n);
        const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
        if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
        if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
          const r = n.getBoundingClientRect();
          if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
        }
      }
    }
    return { small, tiny };
  }, roots);
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── When the walk's fixtures are ──
  // His figures, his side's and his captaincy are all of the season the run is
  // in (a school season is the calendar year, in SAST), so each played fixture
  // is dated `ago(k)`: k days back, or k fortieths of the season so far when it
  // is not yet forty days old. What is to come is dated `ahead`.
  const CLOCK = (await q(`select (extract(epoch from now()) * 1000)::float8 as now,
                                 (extract(epoch from date_trunc('year', now(), 'Africa/Johannesburg')) * 1000)::float8 as start`))[0];
  const ago = (/** @type {number} */ k) => new Date(CLOCK.now - k * Math.min(86400e3, (CLOCK.now - CLOCK.start) / 40)).toISOString();
  /** The SA day `days` from `ms`: "2027-02-20". */
  const saDay = (/** @type {number} */ ms, days = 0) => new Date(ms + 2 * 3600e3 + days * 86400e3).toISOString().slice(0, 10);
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  /** "2027-02-20" → { dow: "Sat", day: 20, month: "Feb", year: "2027" }, as the app's dates are worded. */
  const worded = (/** @type {string} */ iso) => ({ dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${iso}T00:00:00Z`).getUTCDay()],
    day: Number(iso.slice(8)), month: MONTHS[Number(iso.slice(5, 7)) - 1], year: iso.slice(0, 4) });
  const NEXT_DAY = saDay(CLOCK.now, 60), LATER_DAY = saDay(CLOCK.now, 150), RTW = saDay(CLOCK.now, 73);
  const PLAYED_AT = ago(9), R4_AT = ago(16);

  // ── The fixture: his side's next, with a team sheet, a bus and answers ──
  const NEXT = (await q(
    `insert into match (school_id, team_code, opponent, starts_at, format, overs, status, ground_id)
     values ($1, '1XI', 'Verify Pupil XI', $3, 'T20', 20, 'scheduled', $2) returning id`, [HIL, OVAL, `${NEXT_DAY} 07:00+02`]))[0].id;
  // His side's next, whatever the clock: dated well ahead, and the seeded
  // fixtures moved past it.
  await q(`update match set starts_at = $3 where school_id = $1 and team_code = '1XI' and status = 'scheduled' and id <> $2`, [HIL, NEXT, `${LATER_DAY} 09:00+02`]);
  await q(`update match set starts_at = $2 where id = $1`, [NEXT, `${NEXT_DAY} 09:00+02`]);
  await q(`insert into match_squad (match_id, player_id, side, batting_no) values
             ($1, $2, 'home', 4), ($1, $3, 'home', 1), ($1, $4, 'home', 2), ($1, $5, 'home', 3)`, [NEXT, PILLAY, WHITFIELD, BEKKER, NAIDOO]);
  await q(`insert into trip (match_id, school_id, depart_at, pickup) values ($1, $2, $3, 'the Chapel car park')`, [NEXT, HIL, `${NEXT_DAY} 07:15+02`]);
  const coachId = (await q(`select id from app_user where email = 'coach@example.invalid'`))[0].id;
  const pupilId = (await q(`select id from app_user where email = 'pillay@example.invalid'`))[0].id;
  // A team-mate's answer, with its reason: his home life, not the pupil's to read.
  await q(`insert into match_availability (match_id, player_id, school_id, status, reason_kind, note, declared_by)
           values ($1, $2, $3, 'unavailable', 'family', 'A family funeral', $4)`, [NEXT, WHITFIELD, HIL, coachId]);
  // His own innings, from a scorebook, on a date of its own.
  const scorer = (await q(`select id from app_user where email = 'scorer@example.invalid'`))[0].id;
  const players = [PILLAY, WHITFIELD, BEKKER, NAIDOO, "aaaaaaaa-0000-0000-0000-000000000004", "aaaaaaaa-0000-0000-0000-000000000011"];
  const PLAYED = await writeBookInnings(owner, { school: HIL, startsAt: PLAYED_AT, scorerUserId: scorer,
                                                card: bookCard(players), ours: "Hilton 1XI", opponent: "Verify Book XI",
                                                squad: (await q(`select id, full_name as name from player where id = any($1::uuid[])`, [players])) });

  group("The pupil's app: Home · Matches · My profile");
  const s = await open();
  // GA-I20 A1 (D12): what his own To-do list asks the server for.
  const asked = [];
  s.page.on("request", (r) => { if (r.url().includes("/api/")) asked.push(new URL(r.url()).pathname); });
  ok("the pupil signs in, to his own app's header", await signIn(s.page));
  ok("...and lands on his Home", await tid(s.page, "os-main").getAttribute("data-page") === "myhome");
  const bar = await s.page.$$eval('[data-testid^="mnav-"]', (els) => els.map((e) => e.getAttribute("data-testid")));
  ok("the bar is his three, in order, with no More", bar.join() === "mnav-myhome,mnav-mymatches,mnav-me", bar.join());
  ok("...and no drawer", await tid(s.page, "mnav-more").count() === 0 && await tid(s.page, "drawer").count() === 0);

  group("Home: his next fixture, his line on the sheet, his own answer — and no team-mate's");
  const home = await inner(s.page, "pupil-home");
  ok("his next fixture first", /Verify Pupil XI/.test(await inner(s.page, "next-fixture-title")));
  ok("his team-sheet line: in the side, batting 4", /You're in the side · batting 4/.test(await inner(s.page, "teamsheet-line")));
  ok("the bus", /Bus leaves 07:15 · the Chapel car park/.test(await inner(s.page, "bus-line")));
  ok("his own answer: not given yet, the three keys under one label, none pressed",
     await tid(s.page, `availability-state-${PILLAY}`).first().getAttribute("data-status").catch(() => "") === "none"
     && /No answer yet/.test(await inner(s.page, `availability-by-${PILLAY}`)) && /Your answer/i.test(await inner(s.page, `availability-${PILLAY}`))
     && await s.page.locator(`[data-testid="availability-state-${PILLAY}"] [aria-pressed="true"]`).count() === 0);
  ok("no team-mate's answer, reason or name is on his Home",
     !/Whitfield|Bekker|Naidoo|funeral|family/i.test(home) && await tid(s.page, `availability-state-${WHITFIELD}`).count() === 0, home.slice(0, 300));
  ok("what the coach and the school posted is on his Home (§1.2 job 6)", await tid(s.page, "news-card").count() === 1);
  // Redesign slice 8, Kameel's question 6 (a): his open injury is one line, "Injured · back …", no diagnosis on Home.
  {
    const own = await q(`select injury_type, rtw_date from injury where player_id = $1 and phase <> 'cleared'`, [PILLAY]);
    const line = (await tid(s.page, "home-injury").innerText({ timeout: 4000 }).catch(() => "")).replace(/\s+/g, " ").trim();
    const homeNow = await inner(s.page, "pupil-home");
    ok("his open injury: one line under his name, 'Injured', with the return date where there is one",
       own.length > 0 ? /^Injured( · back \w{3} \d{1,2} \w{3}( \d{4})?)?\b/.test(line) : await tid(s.page, "home-injury").count() === 0, [own.length, line]);
    ok("...and no diagnosis on Home: not the injury's name, anywhere on it",
       own.every((r) => !r.injury_type || !new RegExp(String(r.injury_type).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(homeNow)) && !/hamstring|strain|Grade 2/i.test(homeNow), homeNow.match(/hamstring|strain|Grade 2/i)?.[0]);
    const reads = asked.filter((u) => u.includes("/api/read/")).map((u) => u.replace(/^.*\/api\/read\//, ""));
    ok("...read from `injury_status`, and his Home never asks for the clinical `injuries` read",
       reads.includes("injury_status") && !reads.includes("injuries"), reads.join());
  }
  const fh = await floors(s.page);
  ok(`Home at phone width: nothing read under 12px (${fh.small.length})`, fh.small.length === 0, fh.small.slice(0, 4).join(" · "));
  ok(`...nothing tapped under 44px (${fh.tiny.length})`, fh.tiny.length === 0, fh.tiny.slice(0, 4).join(" · "));

  group("His own To-do list (GA-I20 A1, D12): his answers, and no lift, consent or contact row");
  {
    await s.page.waitForFunction(() => { const e = document.querySelector('[data-testid="todo-count"]'); return !!e && !/^Reading/.test(e.innerText); }, null, { timeout: 9000 }).catch(() => {});
    const card = await inner(s.page, "todo-card");
    const order = await s.page.$$eval('[data-testid="pupil-home"] > *', (els) => els.map((e) => e.getAttribute("data-testid")).filter(Boolean));
    ok("'To do for you', under his next fixture", /To do for you/i.test(card) && order.indexOf("todo-card") === order.indexOf("next-fixture") + 1, order.join());
    // Every fixture of his side is months away (dated so above): the window is fourteen days, and the rest fold.
    ok("nothing inside fourteen days, said for the window; his unanswered fixtures folded under 'Later'",
       /Nothing to do for you in the next 14 days/.test(card) && /Later · \d+ to answer/.test(card), card);
    await tid(s.page, "todo-later").click({ timeout: 4000 }).catch(() => {});
    await s.page.waitForTimeout(300);
    const rows = await s.page.$$eval('[data-testid="todo-card"] [data-testid^="todo-row-"]', (els) => els.map((e) => e.getAttribute("data-testid")));
    // Redesign slice 8 (§2.6): the next fixture's answer is in its own card above, so it is not asked a second time here.
    const others = rows.filter((r) => r !== `todo-row-${NEXT}`);
    ok("...unfolded: one row per later fixture, each his own answer (R1), worded to him", others.length > 0 && rows.every((r) => !/^todo-row-R\d/.test(r))
       && /Answer for \w{3} v /.test(await inner(s.page, others[0])) && /you or your parents/.test(await inner(s.page, others[0])), rows);
    ok("...and not his next fixture's: its answer is asked once, in its own card (slice 8)", !rows.includes(`todo-row-${NEXT}`)
       && /No answer yet/.test(await inner(s.page, "next-fixture")) && await tid(s.page, "next-fixture-open").count() === 1, rows);
    ok("no lift, consent or contact row, and no 'What you have agreed' card", !/seat|lift|consent|public pages|Health monitoring|number|ring/i.test(await inner(s.page, "todo-card"))
       && await tid(s.page, "todo-record").count() === 0);
    ok("...and his list never asked for a contact count, a lift, a driver's requests or the public-name answer",
       !asked.some((p) => /emergency_contact|\/matches\/[^/]+\/lifts|lifts\/requests|public-name/.test(p)), asked.filter((p) => /emergency_contact|\/matches\/[^/]+\/lifts|lifts\/requests|public-name/.test(p)));
    ok("no team-mate's name on it", !/Whitfield|Bekker|Naidoo/.test(await inner(s.page, "todo-card")));
    await tid(s.page, "todo-later").click({ timeout: 4000 }).catch(() => {});
  }

  // Redesign slice 9, Kameel's question 6 (a): a fixture before his return
  // date suggests Not available, which he (or his parent) still sends or
  // changes. A suggestion on the screen only: nothing is written until a tap,
  // and what is written is the answer alone. His injury's return date is moved
  // past the fixture for this group and put back after it.
  group("Injured: Not available suggested before his return, sent only by his tap, with nothing of the injury (slice 9)");
  {
    const was = await q(`select id, rtw_date::text as rtw from injury where player_id = $1 and phase <> 'cleared'`, [PILLAY]);
    await q(`update injury set rtw_date = $2 where player_id = $1 and phase <> 'cleared'`, [PILLAY, RTW]);
    // "Fri 5 Mar", with the year only when it is not this one.
    const w = worded(RTW);
    const back = `${w.dow} ${w.day} ${w.month}${w.year === saDay(CLOCK.now).slice(0, 4) ? "" : ` ${w.year}`}`;
    // Away and back, so his Home reads again (a reload signs a pupil out of the app's state).
    await go(s.page, "mymatches");
    await go(s.page, "myhome");
    await afterReads(s.page, 1200);
    const key = (v) => tid(s.page, `availability-set-${PILLAY}-${v}`);
    const by = (await inner(s.page, `availability-by-${PILLAY}`)).replace(/\s+/g, " ").trim();
    ok("his Home's lead suggests Not available, saying why in the injury line's own words, no diagnosis",
       was.length > 0 && await key("unavailable").getAttribute("data-suggested").catch(() => null) === "true"
       && by === `Injured · back ${back}. Not available is suggested; nothing is sent until you tap an answer.`
       && !/hamstring|strain|Grade/i.test(await inner(s.page, "next-fixture")), by);
    ok("...suggested is not answered: no key pressed, and the server holds no answer of his",
       await s.page.locator(`[data-testid="availability-state-${PILLAY}"] [aria-pressed="true"]`).count() === 0
       && (await q(`select 1 from match_availability where match_id = $1 and player_id = $2`, [NEXT, PILLAY])).length === 0);
    const coachToken = await devToken("coach@example.invalid");
    const coachRow = async () => (await readRows(coachToken, `availability?matchId=${NEXT}`)).find((r) => r.player_id === PILLAY) ?? null;
    ok("...and the coach's read of him is still no answer", (await coachRow())?.status === null);
    const boxBefore = await tid(s.page, `availability-state-${PILLAY}`).first().boundingBox();
    const orderBefore = await s.page.$$eval('[data-testid="pupil-home"] > *', (els) => els.map((e) => e.getAttribute("data-testid")).filter(Boolean));
    await key("unavailable").click({ timeout: 4000 }).catch(() => {});
    await s.page.waitForFunction((id) => /Sent to the coach/.test(document.querySelector(`[data-testid="availability-by-${id}"]`)?.innerText ?? ""), PILLAY, { timeout: 8000 }).catch(() => {});
    await afterReads(s.page, 800);
    const sent = (await inner(s.page, `availability-by-${PILLAY}`)).replace(/\s+/g, " ").trim();
    ok("one tap: Not available stays pressed, ticked, 'Sent to the coach · <the day>'",
       await key("unavailable").getAttribute("aria-pressed") === "true" && /^Sent to the coach · \w{3} \d{1,2} \w{3}$/.test(sent)
       && await tid(s.page, `availability-state-${PILLAY}`).first().getAttribute("data-status") === "unavailable", sent);
    const boxAfter = await tid(s.page, `availability-state-${PILLAY}`).first().boundingBox();
    const orderAfter = await s.page.$$eval('[data-testid="pupil-home"] > *', (els) => els.map((e) => e.getAttribute("data-testid")).filter(Boolean));
    ok("...the keys have not moved, and the lead is where it was",
       !!boxBefore && !!boxAfter && Math.abs(boxBefore.y - boxAfter.y) < 1 && Math.abs(boxBefore.x - boxAfter.x) < 1 && orderBefore[0] === orderAfter[0] && orderAfter.indexOf("next-fixture") === orderBefore.indexOf("next-fixture"),
       [boxBefore?.y, boxAfter?.y, orderBefore.join(), orderAfter.join()]);
    const r = (await q(`select status, reason_kind, note, declared_by from match_availability where match_id = $1 and player_id = $2`, [NEXT, PILLAY]))[0];
    ok("...the row is the answer alone: unavailable, no reason, no note, said by him", r?.status === "unavailable" && r?.reason_kind === null && r?.note === null && r?.declared_by === pupilId, JSON.stringify(r));
    const c = await coachRow();
    ok("...and the coach reads 'unavailable, said by him' and nothing of the injury on it", c?.status === "unavailable" && c?.self_declared === true && c?.reason_kind === null && c?.note === null, JSON.stringify(c));
    for (const w of was) await q(`update injury set rtw_date = $2 where id = $1`, [w.id, w.rtw]);
  }

  group("He answers for himself, from the fixture");
  await tid(s.page, "next-fixture-open").click({ timeout: 4000 }).catch(() => {});
  await afterReads(s.page, 1500);
  ok("the fixture opens", /Verify Pupil XI/.test(await inner(s.page, "fixture-title")));
  ok("...and Back names where he came from, in his menu's word: Home (slice 12b)", /^Home$/.test((await inner(s.page, "family-back")).trim()), await inner(s.page, "family-back"));
  const sheet = await inner(s.page, "side-sheet");
  ok("the team sheet: his side, by name and place", /R Pillay/.test(sheet) && /James Whitfield/.test(sheet) && /T Bekker/.test(sheet));
  {
    // REACH R-H (db/131): S3's card is the side's names and order, read as
    // fixture_sheet() answers him (GET /api/matches/:id/sheet), under his own
    // line, which stays first.
    const rows = (await s.page.locator('[data-testid="side-sheet-row"]').allInnerTexts().catch(() => [])).map((r) => r.replace(/\s+/g, " ").trim());
    ok("...in batting order, from the sheet read, under his own line",
       rows.join(" | ") === "1 James Whitfield | 2 T Bekker | 3 S Naidoo | 4 R Pillay · you"
       && asked.some((p) => p === `/api/matches/${NEXT}/sheet`)
       && /You're in the side · batting 4/.test(await inner(s.page, "teamsheet-line")), rows.join(" | "));
  }
  // K3 (db/55), the flipped assertion: before db/55 a pupil read every
  // team-mate's injury status. The sheet is names and places, and nothing on
  // the fixture says who is hurt, how, or until when.
  const fixtureText = await inner(s.page, "os-main");
  ok("...and no team-mate's injury, fitness or return date anywhere on it (K3)", !HEALTH.test(fixtureText), fixtureText.match(HEALTH)?.[0]);
  ok("...nor a team-mate's answer or its reason", await tid(s.page, `availability-state-${WHITFIELD}`).count() === 0 && !/funeral|family/i.test(fixtureText));
  {
    // Kameel, 25 Nov: a note for the coach is its writer's and the staff's. His mother answers, with a reason and a
    // note; his screen says she answered, and neither offers her words again nor sends them under his name.
    const motherId = (await q(`select id from app_user where email = 'parent@example.invalid'`))[0].id;
    await q(`update match_availability set status = 'unavailable', reason_kind = 'family', note = 'For the coach: a family matter at home', declared_by = $3, declared_at = now()
              where match_id = $1 and player_id = $2`, [NEXT, PILLAY, motherId]);
    const mine = (await readRows(await devToken("pillay@example.invalid"), `availability?matchId=${NEXT}`)).find((r) => r.player_id === PILLAY) ?? null;
    ok("his mother's answer, read as him: 'unavailable, said by D Pillay', with no reason and no note", mine?.status === "unavailable" && mine?.declared_by_name === "D Pillay"
       && mine?.reason_kind === null && mine?.note === null, JSON.stringify(mine));
    // Away and back, so his Home and the fixture read again.
    await go(s.page, "mymatches");
    await go(s.page, "myhome");
    await afterReads(s.page, 1200);
    await tid(s.page, "next-fixture-open").click({ timeout: 4000 }).catch(() => {});
    await afterReads(s.page, 1500);
    ok("...his fixture says she answered: 'Said by D Pillay'", /Said by D Pillay/.test(await inner(s.page, `availability-by-${PILLAY}`)), await inner(s.page, `availability-by-${PILLAY}`));
    const why = tid(s.page, `availability-why-${PILLAY}`);
    ok("...offers to add a reason, not to change hers", (await why.innerText().catch(() => "")).trim() === "Add a reason for the coach", await why.innerText().catch(() => ""));
    await why.click({ timeout: 4000 }).catch(() => {});
    const reasonNow = await s.page.locator(`[data-testid="availability-reason-${PILLAY}"]`).inputValue().catch(() => null);
    const noteNow = await s.page.locator(`[data-testid="availability-note-${PILLAY}"]`).inputValue().catch(() => null);
    ok("...and its form is empty: her reason and her note are not his to send", reasonNow === "" && noteNow === "", JSON.stringify([reasonNow, noteNow]));
    ok("...her words are nowhere on his screen", !/a family matter at home/i.test(await inner(s.page, "os-main")));
    await tid(s.page, `availability-why-cancel-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
  }
  // He changes the answer he sent from Home: one tap, then a reason for the coach.
  await tid(s.page, `availability-set-${PILLAY}-doubtful`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(s.page, 1200);
  ok("he changes it to doubtful in one tap: pressed, and sent", await tid(s.page, `availability-set-${PILLAY}-doubtful`).getAttribute("aria-pressed") === "true"
     && await tid(s.page, `availability-set-${PILLAY}-unavailable`).getAttribute("aria-pressed") === "false"
     && /Sent to the coach/.test(await inner(s.page, `availability-by-${PILLAY}`)));
  await tid(s.page, `availability-why-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
  await s.page.selectOption(`[data-testid="availability-reason-${PILLAY}"]`, "illness").catch(() => {});
  await tid(s.page, `availability-send-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(s.page, 1500);
  ok("...adds a reason, and the screen still says he sent it",
     await tid(s.page, `availability-state-${PILLAY}`).first().getAttribute("data-status") === "doubtful" && /^Sent to the coach · /.test((await inner(s.page, `availability-by-${PILLAY}`)).trim()));
  const row = (await q(`select status, reason_kind, declared_by from match_availability where match_id = $1 and player_id = $2`, [NEXT, PILLAY]))[0];
  ok("...the row is his own declaration", row?.status === "doubtful" && row?.reason_kind === "illness" && row?.declared_by === pupilId, JSON.stringify(row));
  ok("...and the team-mate's answer is untouched", (await q(`select status from match_availability where match_id = $1 and player_id = $2`, [NEXT, WHITFIELD]))[0]?.status === "unavailable");

  group("Matches: his side's, his line on a played match, and the Match Centre lighting him");
  ok("Matches opens", await go(s.page, "mymatches"));
  ok("...the fixture coming up, his answer on its row", /Doubtful/.test(await inner(s.page, `fixture-chip-${NEXT}`)));
  ok("...the played match, with his line in words and no other name in it",
     /^You made 34 off 40, caught$/.test((await inner(s.page, `played-line-${PLAYED}`)).trim()), await inner(s.page, `played-line-${PLAYED}`));
  await tid(s.page, `played-row-${PLAYED}`).click({ timeout: 4000 }).catch(() => {});
  await s.page.waitForTimeout(2000);
  await tid(s.page, "mc-tab-scorecard").click({ timeout: 4000 }).catch(() => {});
  await afterReads(s.page, 800);
  const lit = await s.page.$$eval('[data-testid="mc-bat-row"][data-focus="true"]', (els) => els.map((e) => e.innerText));
  ok("the scorecard lights his row, and only his, with a word", lit.length === 1 && /R Pillay/.test(lit[0]) && /\bYou\b/i.test(lit[0]), lit.join(" | "));
  // CRI-3.2 (REACH-D2): his own row offers his passport, and no team-mate's does.
  {
    const links = await rowLinks(s.page);
    ok("CRI-3.2: his own row offers his passport, no team-mate's row does", links.bat.join() === "R Pillay" && links.bowl.length === 0, JSON.stringify(links));
    const mine = s.page.locator('[data-testid="mc-bat-row"][data-focus="true"]');
    await mine.locator('[data-testid="mc-bat-open"]').click({ timeout: 4000 });
    ok("CRI-3.2 (N1): his Passport button is named with his name for a screen reader",
       await mine.locator('[data-testid="mc-passport-open"]').getAttribute("aria-label") === "Passport, R Pillay");
    await sheetChecks(s.page, mine.locator('[data-testid="mc-passport-open"]'), ok, { who: "CRI-3.2, the pupil", name: /^R Pillay$/ });
    await mine.locator('[data-testid="mc-bat-open"]').click({ timeout: 4000 });
  }
  await pickTab(s.page, "analytics").catch(() => {});
  await afterReads(s.page, 800);
  const whose = await s.page.$$eval('[aria-label="Whose shots"] button', (els) => els.map((e) => e.innerText.trim()));
  // CRI-2.5 (b): a pupil's three charts keep his own wheel, by his name alone, and no whole-innings wheel.
  ok("Analytics offers his own wheel only: no whole innings, nobody else's", whose.join() === "R Pillay", whose.join());
  await tid(s.page, "mc-back").click({ timeout: 4000 }).catch(() => {});
  await s.page.waitForTimeout(600);

  // RECOGNITION R4 (db/140): a half colours of his, withdrawn; and a five-for
  // (five in five, so a hat-trick too) in a played match the scorer has not
  // sealed. Staged after Matches, whose checks are about other fixtures.
  const R4_SEASON = (await q(`select id from season where level = 'school' and label = '2026'`))[0].id;
  const R4W = (await q(`insert into honour (player_id, kind, season_id) values ($1, 'half_colours', $2) returning id`, [PILLAY, R4_SEASON]))[0].id;
  // The day it was withdrawn, as the app says it: the database's SA day of the
  // stamp itself (sa_date, db/117), never this process's clock read later.
  const R4W_ON = (await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'the walk: awarded in error' where id = $1
                           returning sa_date(withdrawn_at)::text as d`, [R4W]))[0].d;
  const R4M = (await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
                        values ($1, '1XI', 'Verify R4 XI', $2, 'T20', 20, 'complete') returning id`, [HIL, R4_AT]))[0].id;
  for (let g = 1; g <= 5; g++) {
    await q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts,
                                     kind, ball_type, value, bowler_id, dismissal, payload)
             values ($1, $2, $3, 0, 1, $4, 'r4-walk', $5, $3, now(), 'ball', 'W', 0, $6, 'bowled', '{}')`, [R4M, HIL, g, scorer, `r4-walk-${g}`, PILLAY]);
  }
  const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // "2026-11-20" → "20 Nov", as lib/recognitionWords.js's dayMonth() says a date.
  const dayMonth = (/** @type {string} */ iso) => { const [, m, d] = iso.split("-").map(Number); return `${d} ${MON3[m - 1]}`; };
  const DMY = `${dayMonth(R4W_ON)} ${R4W_ON.slice(0, 4)}`;

  group("Passport: his figures, on the board; the Wheel tab");
  ok("My profile opens", await go(s.page, "me"));
  // The board and the season tab say "Reading your career figures…" and
  // "Reading your seasons…" until career and career_by_season answer. go()
  // judges on a fixed 1.8 s, and those reads take longer than that here (as
  // the pupil, 2.3 s for career on this machine, 1.8 s of it the
  // JIT compiling the RLS-heavy plan, measured with EXPLAIN
  // ANALYZE), so the checks read the placeholder. Wait for both reads to
  // answer, whatever they say; a read that fails leaves its own words, which
  // the checks below then print.
  await s.page.waitForFunction(() => !/Reading your (career figures|seasons)/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  const runsSaid = await inner(s.page, "passport-runs");
  ok("the board: his 34 runs from the scorebook innings", runsSaid.trim() === "34", `${runsSaid} · ${(await inner(s.page, "passport-board")).replace(/\n/g, " / ")}`);
  const boardSaid = await inner(s.page, "passport-board");
  ok("...and his average, figures first", /34\.00\s+Average/i.test(boardSaid), boardSaid.replace(/\n/g, " / "));
  const seasonSaid = await inner(s.page, "profile-seasons");
  ok("the season tab carries his season", /34 runs/.test(seasonSaid), seasonSaid.replace(/\n/g, " / "));
  {
    // GA-I23 B2 (B5, Q7): his own season, innings by innings, through his
    // self link; a team-mate's line he never reads, by screen or by the read.
    const pupilTok = await devToken("pillay@example.invalid");
    const own = await readRows(pupilTok, `innings_by_season?playerId=${PILLAY}`);
    ok("B2: his own innings read back to him (the scorebook innings included)", own.length >= 1 && own.some((r) => r.source === "scorebook"), JSON.stringify(own).slice(0, 200));
    await trendChecks(s.page, "passport-trend", own, "his Passport");
    const mine = await inner(s.page, "passport-trend");
    ok("B2: his panel names no team-mate", !/Whitfield|Bekker|Naidoo|Cele/.test(mine), mine.slice(0, 200));
    for (const [name, boy] of [["Whitfield", WHITFIELD], ["Bekker", BEKKER]]) {
      ok(`B2: the read gives him no team-mate's innings (${name})`, (await readRows(pupilTok, `innings_by_season?playerId=${boy}`)).length === 0);
    }
    ok("B2: and his app offers no Analytics, so no picker of another boy's line",
       await s.page.locator('[data-testid="mnav-analytics"], [data-testid="nav-analytics"], [data-testid="season-trend-player"]').count() === 0);
    const tm = await devToken("mate@example.invalid");
    ok("B2: a team-mate pupil (mate@, `player` on the 1st XI) reads none of his innings", !!tm && (await readRows(tm, `innings_by_season?playerId=${PILLAY}`)).length === 0);
  }
  {
    // Kameel, 28 Dec 2026: his highest scores, on his own Career tab; what there is, no empty row, no word of a rank.
    await tid(s.page, "passport-top-scores-row").first().waitFor({ timeout: 20000 }).catch(() => {});
    const want = (await readRows(await devToken("pillay@example.invalid"), `innings_by_season?playerId=${PILLAY}`)).map((r) => Number(r.runs)).sort((a, b) => b - a).slice(0, 5);
    const got = await tid(s.page, "passport-top-scores-row").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-runs"))));
    const said = await inner(s.page, "passport-top-scores-card");
    ok("his Career tab lists his highest scores, highest first, and only as many as he has", got.length > 0 && got.join() === want.join(), `${got.join()} want ${want.join()}`);
    ok("...with no team-mate named and no rank", !/Whitfield|Bekker|Naidoo|Cele/.test(said) && !/\b(rank|best|worst|1st|2nd)\b/i.test(said.replace(/1st XI/gi, "")), said.slice(0, 300));
  }
  await afterReads(s.page, 1500);
  // A wheel with no shot on it is said in a line, not drawn empty (browser-my-profile draws one with shots on it).
  const placed = (await q("select count(*)::int as n from ball_event_career where striker_id = $1 and kind = 'ball' and (theta is not null or seg is not null)", [PILLAY]))[0].n;
  ok(`his own wheel where a shot is placed, and a line where none is (SCRBRD-102; ${placed} placed)`, await tid(s.page, placed ? "career-wagon-wheel" : "profile-wheel-none").count() === 1);
  await afterReads(s.page, 1200);
  ok("the honours part draws", await tid(s.page, "passport-milestones").count() === 1 && await tid(s.page, "passport-honours").count() === 1);
  {
    // R4 (D6, §7): where each mark came from, in words beside its mark.
    const miles = await inner(s.page, "passport-milestones");
    ok("R4: his five-for says the scorer has not sealed it yet", new RegExp(`Five-for \\(5 wickets\\) · v Verify R4 XI · ${worded(saDay(Date.parse(R4_AT))).dow} ${worded(saDay(Date.parse(R4_AT))).day} ${worded(saDay(Date.parse(R4_AT))).month}( ${worded(saDay(Date.parse(R4_AT))).year})? · not yet sealed by the scorer`).test(miles), miles);
    ok("...beside a dashed star, hidden from a screen reader (the words say it)",
       await s.page.locator('[data-testid="passport-milestone-seal"][data-sealed="false"][aria-hidden="true"]').count() >= 1);
    // D3, D4: his withdrawn honour stays on his own passport, its date and no reason.
    const hon = await inner(s.page, "passport-honours");
    ok("R4: his withdrawn half colours stays on his passport, with its date", hon.includes(`Half colours 2026 · withdrawn ${DMY}`), hon);
    ok("...and never the reason", !/awarded in error|the walk/i.test(hon), hon);
  }
  // RECOGNITION R5 (D23, D24): his bests, School Records the headline group.
  // His one innings is the scorebook's, a friendly: so School Records holds
  // nothing yet, said in the spec's words, and the filter opens Friendly.
  const bestsSaid = await inner(s.page, "passport-bests");
  ok("his personal bests card draws, School Records first, in the spec's words",
     /Personal bests/i.test(bestsSaid) && /Not enough eligible data/.test(bestsSaid), bestsSaid.replace(/\n/g, " / "));
  ok("...with the filter saying which group is shown",
     await tid(s.page, "passport-bests-group-school_records").getAttribute("aria-pressed") === "true");
  await tid(s.page, "passport-bests-group-friendly").click({ timeout: 4000 }).catch(() => {});
  await s.page.waitForTimeout(300);
  const friendlySaid = await inner(s.page, "passport-bests");
  ok("...Friendly: his best, his words, the group named",
     /Your best: 34\*? v Verify Book XI · Friendly/.test(friendlySaid) && new RegExp(`in verified SCRBRD matches since ${worded(saDay(Date.parse(PLAYED_AT))).month} ${worded(saDay(Date.parse(PLAYED_AT))).year}`).test(friendlySaid),
     friendlySaid.replace(/\n/g, " / "));
  ok("...and never a rank (D23)", !/\b(\d+(st|nd|rd|th)|rank(ed)?|place)\b/i.test(friendlySaid + bestsSaid));
  const fp = await floors(s.page);
  ok(`Passport at phone width: nothing read under 12px (${fp.small.length})`, fp.small.length === 0, fp.small.slice(0, 4).join(" · "));
  ok(`...nothing tapped under 44px (${fp.tiny.length})`, fp.tiny.length === 0, fp.tiny.slice(0, 4).join(" · "));

  group("Me: his own injury record, the nature and the notes (selfaccess); his conduct only when he asks");
  ok("Me opens, folded on My profile", await go(s.page, "me")); await openAbout(s.page);
  const health = await inner(s.page, "me-health");
  ok("his injury, by its nature", /Grade 2 hamstring strain/.test(health));
  ok("...and only his: no team-mate's", !/shoulder|Wrist/i.test(health));
  const inj = await s.page.$eval('[data-testid^="injury-open-"]', (e) => e.getAttribute("data-testid")).catch(() => null);
  if (inj) await tid(s.page, inj).click({ timeout: 4000 }).catch(() => {});
  await s.page.waitForTimeout(400);
  const notes = (await q(`select notes from injury where player_id = $1`, [PILLAY]))[0]?.notes;
  ok("...and the physio's notes, which are his to read", !!notes && (await inner(s.page, "injury-notes")).includes(notes.slice(0, 20)), notes);
  ok("his conduct record was not read before he asked for it (§9 Q6)", s.reads.length === 0, s.reads.join(" "));
  await tid(s.page, "me-conduct-show").click({ timeout: 4000 }).catch(() => {});
  await afterReads(s.page, 1500);
  ok("...and is, when he does", s.reads.length === 1 && await tid(s.page, "me-conduct").count() === 1);
  await tid(s.page, "me-record-show").click({ timeout: 4000 }).catch(() => {});
  await s.page.waitForTimeout(1500);
  // The seed's birthdays are relative to today (db/98), so the day is read, not pinned.
  const bornWords = (await q(`select to_char(born, 'FMDD Mon YYYY') as d from player where full_name = 'R Pillay'`))[0]?.d;
  // READERS_child_data Q16 (db/116): his ID number is never drawn on his own
  // screen, not even behind a tap; the office gives it to him on request.
  ok(`his own record: his date of birth (${bornWords}), and no ID number at all`,
     !!bornWords && (await inner(s.page, "their-record")).includes(bornWords) && await tid(s.page, "record-id").count() === 0 && await tid(s.page, "record-id-show").count() === 0);
  const fm = await floors(s.page);
  ok(`Me at phone width: nothing read under 12px (${fm.small.length})`, fm.small.length === 0, fm.small.slice(0, 4).join(" · "));
  ok(`...nothing tapped under 44px (${fm.tiny.length})`, fm.tiny.length === 0, fm.tiny.slice(0, 4).join(" · "));
  // ── Redesign slice 17 (DESIGN_DIRECTION §2.1, Flow C): the pupil has the bell, and Notices opens from it ──
  group("Notices: the bell opens his Notices, its count is the bell's, and it lists what the server sends him");
  {
    // One notice of his side's, about his next fixture, written for the walk and removed after it.
    const [n17] = await q(`insert into notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id)
                           values ($1, '1XI', 'team', 'fixture', 'low', 'Verify 17: start moved to 09:30', 'Verify 17: the toss at 09:00.', 'fixture.read', false, 'match', $2)
                           returning id`, [HIL, NEXT]);
    const bell = s.page.locator('[data-testid="persona-bar"] [data-testid="topbar-alerts"]');
    ok("he sees the bell in his header", await bell.count() === 1);
    await bell.click({ timeout: 4000 }).catch(() => {});
    await afterReads(s.page, 2000);
    ok("the bell opens his Notices", await tid(s.page, "os-main").getAttribute("data-page") === "notifications"
       && /^Notices$/.test((await s.page.locator('[data-testid="os-main"] h2').first().textContent().catch(() => "")).trim()));
    await s.page.locator('[data-testid="notice-row"]', { hasText: "Verify 17" }).first().waitFor({ timeout: 8000 }).catch(() => {});
    const tok = await devToken("pillay@example.invalid");
    const served = await readRows(tok, "notifications");
    const counted = (await readRows(tok, "summary"))[0]?.unread_alerts;
    const badge = async () => (await bell.locator('[data-testid="topbar-alerts-badge"]').innerText().catch(() => "")).trim();
    const sub = async () => (await s.page.locator('[data-testid="os-main"] h2').first().locator("xpath=../..").innerText().catch(() => "")).replace(/\s+/g, " ");
    const b0 = await badge(), line0 = await sub();
    ok("...whose count is the bell's, and the server's", b0 !== "" && b0 === String(counted) && new RegExp(`\\b${b0} unread\\b`).test(line0)
       && (await bell.getAttribute("aria-label")) === `Notices, ${b0} unread`, `${b0} | ${counted} | ${line0.slice(0, 80)} | ${await bell.getAttribute("aria-label")}`);
    // Exactly what my_notifications returns to him, and nothing more: the screen filters nothing and adds nothing.
    const titles = await s.page.$$eval('[data-testid="notice-row"] [data-testid="notice-open"]', (els) => els.map((e) => (e.childNodes[0]?.textContent ?? "").trim()));
    ok(`...the list is the server's to him, row for row (${served.length})`, titles.length === served.length
       && JSON.stringify([...titles].sort()) === JSON.stringify(served.map((r) => r.title).sort()), `${titles.length} drawn, ${served.length} served`);
    // Day groups, by Johannesburg's day, newest first.
    const days = await s.page.$$eval('[data-testid="notice-day"]', (els) => els.map((e) => e.getAttribute("data-day")));
    const want = [...new Set(served.map((r) => saDate(r.published_at)))];
    ok("...in day groups, by Johannesburg's day, newest first", days.join() === want.join(), `${days.join()} vs ${want.join()}`);
    const words = await s.page.$$eval('[data-testid="notice-day-words"]', (els) => els.map((e) => e.textContent.trim()));
    ok("...each said as Today, Yesterday, or the weekday and the date in words", words[0] === "Today"
       && words.every((w) => /^(Today|Yesterday|(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)( \d{4})?)$/.test(w)), words.join(" · "));
    // The dot, and the word a screen reader hears.
    const row = s.page.locator('[data-testid="notice-row"]', { hasText: "Verify 17" }).first();
    ok("an unread notice carries the dot, and its title's button says Unread", await row.getAttribute("data-unread") === "true"
       && await row.locator('[data-testid="notice-dot"][aria-hidden="true"]').count() === 1
       && /Verify 17: start moved to 09:30\. Unread$/.test((await row.locator('[data-testid="notice-open"]').textContent().catch(() => "")).trim()));
    ok("...and every unread row does, and no read one", await s.page.locator('[data-testid="notice-row"][data-unread="true"]').count() === served.filter((r) => !r.read).length
       && await s.page.locator('[data-testid="notice-row"]:not([data-unread]) [data-testid="notice-dot"]').count() === 0);
    ok("...a fixture's notice, which nobody wrote, carries no Report", await row.locator('[data-testid="notice-report"]').count() === 0);
    // Opening it marks it read, through the one store, and the bell and the server agree again.
    await row.locator('[data-testid="notice-open"]').click({ timeout: 4000 }).catch(() => {});
    await afterReads(s.page, 1500);
    const counted1 = (await readRows(tok, "summary"))[0]?.unread_alerts;
    const b1 = await badge();
    ok("opening it marks it read: the dot goes, and the bell's count and the server's fall by one together",
       await row.getAttribute("data-unread") === null && counted1 === counted - 1 && (counted1 === 0 ? b1 === "" : b1 === String(counted1)), `${counted} → ${counted1} | ${b1}`);
    // Its subject, in his own app: See the fixture, on his Matches, opened on that fixture.
    const link = row.locator('[data-testid="notice-subject"]');
    ok("...and it links to its subject in his own app: See the fixture, to his Matches", (await link.textContent().catch(() => "")).startsWith("See the fixture")
       && await link.getAttribute("data-to") === "mymatches");
    const fn = await floors(s.page);
    ok(`Notices at phone width: nothing read under 12px (${fn.small.length})`, fn.small.length === 0, fn.small.slice(0, 4).join(" · "));
    ok(`...nothing tapped under 44px (${fn.tiny.length})`, fn.tiny.length === 0, fn.tiny.slice(0, 4).join(" · "));
    await link.click({ timeout: 4000 }).catch(() => {});
    await afterReads(s.page, 2000);
    ok("...which opens his Matches on that fixture, as his own list would", await tid(s.page, "os-main").getAttribute("data-page") === "mymatches"
       && await tid(s.page, "fixture-detail").first().getAttribute("data-match").catch(() => null) === NEXT);
    // Slice 12b: he came from Notices, so Back says so, and goes there.
    ok(`...and its Back names where he came from: Notices ("${(await inner(s.page, "family-back")).trim()}")`, /^Notices$/.test((await inner(s.page, "family-back")).trim()));
    await tid(s.page, "family-back").click({ timeout: 4000 }).catch(() => {});
    await afterReads(s.page, 1200);
    ok("...which goes back to Notices, not to his Matches list", await tid(s.page, "os-main").getAttribute("data-page") === "notifications"
       && await tid(s.page, "fixture-detail").count() === 0, await tid(s.page, "os-main").getAttribute("data-page"));
    await q(`delete from notification where id = $1`, [n17.id]);
  }
  group("No ordered list of team-mates is drawn for him (recognition R5b: D23, A15)");
  for (const key of ["myhome", "mymatches", "me"]) {
    const opened = await go(s.page, key);
    const ranked = opened ? await rankingsOnScreen(s.page) : [];
    ok(`${key}: no list of players ordered by a figure`, opened && ranked.length === 0, opened ? ranked.join(" · ") : "did not open");
  }
  ok("no scoping refusals in his session", s.refusals.length === 0, s.refusals[0]);
  ok("no page errors in his session", s.errors.length === 0, s.errors.join(" | "));
  await s.ctx.close();

  // A pupil who holds `player` and no `selfaccess` is not the pupil persona
  // (design/roles.js): his menu is the staff one, and it reaches Competitions
  // and Leagues because `player` holds competition.read. His reads carry his
  // side's figures, so the screen is what must not rank them (D23).
  group("A pupil with no file of his own reaches Leagues, and no ordered list of team-mates is drawn (R5b)");
  {
    const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "mate@example.invalid", deviceId: "pupil-walk-ranks" }) })).json();
    // REACH-D2 (Kameel, 7 Nov 2026): his reads no longer carry his side's
    // figures. He has no file of his own, so they carry nobody's.
    const getRows = async (r) => (await (await fetch(`${API}/api/read/${r}`, { headers: { authorization: `Bearer ${token}` } })).json()).rows ?? [];
    const career = await getRows("career");
    ok("his career read carries no boy's figures: no team-mate's, and he has no file (REACH-D2)", career.length === 0, JSON.stringify(career.slice(0, 3)));
    ok("...nor his seasons read", (await getRows("career_by_season")).length === 0);
    const r = await open({ phone: false });
    await click(r.page, /Get Started|Log In/, 5000);
    await r.page.waitForTimeout(500);
    // Not one of the login screen's pilot buttons: typed, as any account is.
    await r.page.locator('input[type="email"]').first().fill("mate@example.invalid").catch(() => {});
    await click(r.page, /^Sign In$/, 5000);
    await afterReads(r.page, 2200);
    const comps = await destByWord(r.page, /^Competitions\d*$/);
    ok("he signs in, to the staff shell (no persona bar, the staff menu)", (await tid(r.page, "os-main").count()) === 1
       && (await tid(r.page, "persona-bar").count()) === 0 && (await r.page.locator("nav button", { hasText: /^\s*(Dashboard|Today)$/ }).count()) > 0);
    const reached = (await comps.count()) > 0 && await comps.click({ timeout: 6000 }).then(() => true, () => false);
    await afterReads(r.page, 1800);
    ok("Competitions is on his menu, and opens", reached && await tid(r.page, "os-main").getAttribute("data-page") === "competitions");
    let ranked = await rankingsOnScreen(r.page);
    ok("Competitions: no Top Performers card, no list of players ordered by a figure", ranked.length === 0, ranked.join(" · "));
    const leagues = r.page.locator('[data-testid="home-competitions-sections"] button', { hasText: /^Leagues$/ }).first();
    const opened = (await leagues.count()) > 0 && await leagues.click({ timeout: 6000 }).then(() => true, () => false);
    const drawn = opened && await r.page.waitForFunction(() => /League Management/.test(document.body.innerText)
      && !!document.querySelector('[data-testid^="league-tab-"]'), null, { timeout: 15000 }).then(() => true, () => false);
    await afterReads(r.page, 1500);
    const tabs = await r.page.$$eval('[data-testid^="league-tab-"]', (els) => els.map((e) => e.getAttribute("data-testid").replace("league-tab-", "")));
    ok("Leagues opens, with its tabs", drawn && tabs.length > 0, tabs.join());
    ok("...and neither Top Performers nor Awards is among them", !tabs.includes("performers") && !tabs.includes("awards"), tabs.join());
    for (const t of tabs) {
      await tid(r.page, `league-tab-${t}`).click({ timeout: 4000 }).catch(() => {});
      await afterReads(r.page, 1200);
      ranked = await rankingsOnScreen(r.page);
      ok(`Leagues · ${t}: no list of players ordered by a figure, no MVP`, ranked.length === 0, ranked.join(" · "));
    }
    ok("no page errors in his session", r.errors.length === 0, r.errors.join(" | "));
    await r.ctx.close();
  }

  // ── K3 (db/55), at the reads behind the screens ──
  // The flipped assertion, where a screen cannot hide it: his session's own
  // reads return no team-mate's injury row, and no team-mate's fitness.
  group("K3: no team-mate's injury, fitness or return date reaches him through the reads");
  {
    const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "pillay@example.invalid", deviceId: "pupil-walk" }) })).json();
    const read = async (r) => (await (await fetch(`${API}/api/read/${r}`, { headers: { authorization: `Bearer ${token}` } })).json()).rows ?? [];
    const injuries = await read("injuries");
    ok("injuries: his own row and nobody else's", injuries.length >= 1 && injuries.every((i) => i.player_id === PILLAY), JSON.stringify(injuries.map((i) => i.player_id)));
    const roster = await read("players");
    const mates = roster.filter((p) => p.id !== PILLAY);
    ok("players: his side by name", mates.some((p) => p.id === BEKKER) && mates.some((p) => p.id === WHITFIELD));
    ok("...and no team-mate's fitness, which is health (db/58)", mates.every((p) => p.fitness == null), JSON.stringify(mates.map((p) => p.fitness)));
    const avail = await read(`availability?matchId=${NEXT}`);
    ok("availability: his own answer and no team-mate's", avail.every((a) => a.player_id === PILLAY || a.status == null) && !avail.some((a) => a.reason_kind === "family"),
       JSON.stringify(avail.map((a) => [a.player_id.slice(-2), a.status, a.reason_kind])));
  }

  // ══ SCRBRD-138 phase A: the captain's view ══════════════════════════════
  // Dated in this season (`ago`, above), so the captaincy awarded below covers
  // them. The one "tomorrow" fixture is within a week of the Home card's test,
  // and on 31 December it is held to the last minute of the year.
  // Nothing is pinned to a birthday the seed computes.
  group("The captain's view (SCRBRD-138): set the stage");
  const WES = "22222222-2222-2222-2222-222222222222";
  const MKHIZE = "bbbbbbbb-0000-0000-0000-000000000001";   // Westville's, the other school's child
  const SEASON = (await q(`select id, label from season_for(sa_today(), 'school')`))[0];
  // Two more on the sheet: of age (eighteen), because a minor needs a verified guardian link and consent before he may be selected.
  const SIX = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                        values ($1, '1XI', 'V Mate Six', 66, 'batter', current_date - interval '19 years') returning id`, [HIL]))[0].id;
  const SEVEN = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                          values ($1, '1XI', 'V Mate Seven', 67, 'bowler', current_date - interval '19 years') returning id`, [HIL]))[0].id;
  await q(`update player set bowling_style = 'F' where id = $1`, [NAIDOO]);
  const nm = Object.fromEntries((await q(`select id, full_name from player where id = any($1::uuid[])`,
    [[PILLAY, WHITFIELD, BEKKER, NAIDOO, SEVEN, SIX]])).map((r) => [r.id, r.full_name]));
  const ids = { pillay: PILLAY, whitfield: WHITFIELD, bekker: BEKKER, naidoo: NAIDOO, seven: SEVEN, six: SIX };
  const names = { pillay: nm[PILLAY], whitfield: nm[WHITFIELD], bekker: nm[BEKKER], naidoo: nm[NAIDOO], seven: nm[SEVEN], six: nm[SIX] };
  const { field: FIELD, bat: BAT } = await buildCaptainFixtures(q, { school: HIL, ids, names, westville: WES, fieldAt: new Date(CLOCK.now - 3 * 60e3).toISOString(), batAt: new Date(CLOCK.now - 2 * 60e3).toISOString() });
  // Tomorrow: with the day's terms, a report, a sheet, and a team-mate's answer and injury he must not learn.
  const DAY = (await q(
    `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, '1XI', 'Westville Boys'' High 1XI',
             least(now() + interval '1 day', date_trunc('year', now(), 'Africa/Johannesburg') + interval '1 year - 1 minute'),
             'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, WES]))[0].id;
  await fixConditions(q, DAY);
  await q(`insert into match_squad (match_id, player_id, side, batting_no) values
             ($1, $2, 'home', 1), ($1, $3, 'home', 2), ($1, $4, 'home', 3), ($1, $5, 'home', 4), ($1, $6, 'home', 5), ($1, $7, 'home', 6)`,
    [DAY, WHITFIELD, BEKKER, NAIDOO, PILLAY, SEVEN, SIX]);
  await q(`insert into match_pitch_report (match_id, school_id, surface, grass, bounce, pace, favours) values ($1, $2, 'firm', 'covered', 'even', 'quick', 'seam')`, [DAY, HIL]);
  await q(`insert into match_availability (match_id, player_id, school_id, status, reason_kind, note, declared_by)
           values ($1, $2, $3, 'unavailable', 'illness', 'Shoulder impingement, physio says rest', $4)`, [DAY, BEKKER, HIL, coachId]);
  // Batter against bowler: R Pillay faced a team-mate (fast) six times and Westville's D Mkhize three times.
  const MU = (await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status) values ($1, '1XI', 'Verify Nets XI', $2, 'T20', 20, 'complete') returning id`, [HIL, ago(15)]))[0].id;
  const scorerId = (await q(`select id from app_user where email = 'scorer@example.invalid'`))[0].id;
  let seq = 0;
  for (const [bowl, v] of [[NAIDOO, 1], [NAIDOO, 0], [NAIDOO, 4], [NAIDOO, 0], [NAIDOO, 1], [NAIDOO, 2], [MKHIZE, 1], [MKHIZE, 1], [MKHIZE, 0]]) {
    seq += 1;
    await q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts, kind, ball_type, value, striker_id, bowler_id, payload)
             values ($1, $2, $3, 1, 0, $4, 'device-cap', $5, $3, now(), 'ball', 'run', $6, $7, $8, '{}'::jsonb)`, [MU, HIL, seq, scorerId, `cap-mu-${seq}`, v, PILLAY, bowl]);
  }
  // A team-mate with an account of his own and no honour but last season's colours.
  const MATE_EMAIL = "mate.pupil@example.invalid";
  const MATE_USER = "cafe0000-0000-0000-0000-0000000000a1";
  await q(`insert into app_user (id, school_id, email, name, role, player_id, teams) values ($1, $2, $3, 'James Whitfield', 'player', $4, '{1XI}')`, [MATE_USER, HIL, MATE_EMAIL, WHITFIELD]);
  await q(`insert into role_assignment (id, person_id, role, school_id, team_code) values
             ('a5510000-0000-0000-0000-0000000000a1', $1, 'player', $2, '1XI'), ('a5510000-0000-0000-0000-0000000000a2', $1, 'selfaccess', $2, NULL)`, [MATE_USER, HIL]);
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at, created_by)
           values ('a5510000-0000-0000-0000-0000000000a2', $1, 'self', 'verified', '88888888-0000-0000-0000-00000000000c', now(), 'granted', 'popia-2026-01', now(), '88888888-0000-0000-0000-00000000000c')`, [WHITFIELD]);
  // db/169: he is 16 and was enrolled the way the office did before db/169 (his own
  // link stamped 'granted'). The paste carried that stamp over as the school's yes
  // for his own sign-in (db/169 §6); db/173 carries over only stamps from before
  // db/169's first paste, so the walk writes that yes itself.
  await q(`insert into pupil_signin_consent (player_id, answer, how, given_by, given_by_name, terms_version, given_at, school_id)
           values ($1, 'yes', 'enrolled', '88888888-0000-0000-0000-00000000000c', 'The office', 'popia-2026-01', now(), $2)`, [WHITFIELD, HIL]);

  // What the tab may never say (§4): the walk's own list, kept apart from the screen's.
  const NEVER = new RegExp(String.raw`injur|fitness|\bfit\b|physio|rehab|restrict|return date|guideline|workload|wellness|available|unavailable|doubtful|\breason|because|\bwhy\b|threat|probab|win chance|shoulder|impingement|hamstring|funeral|${RTW_WORDS}`, "i");
  async function signInAs(page, email) {
    await click(page, /Get Started|Log In/, 5000);
    await page.waitForTimeout(500);
    await page.locator("#login-email").fill(email);
    await click(page, /^Sign In$/, 5000);
    await afterReads(page, 2200);
    return (await tid(page, "persona-bar").count()) === 1;
  }
  /**
   * Where the captain's view shows, read off a fresh sitting: the card on Home,
   * the section on `day`'s fixture screen, the tab on `live`'s match.
   */
  async function surfaces(email, { day = DAY, live = FIELD } = {}) {
    const x = await open();
    const out = { signedIn: await signInAs(x.page, email) };
    await afterReads(x.page, 800);
    out.card = await tid(x.page, "captain-card").count() === 1;
    out.cardText = out.card ? await inner(x.page, "captain-card") : "";
    await go(x.page, "mymatches");
    await tid(x.page, `fixture-row-${day}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(x.page, 1500);
    out.section = await tid(x.page, "captain-section").count() === 1;
    await tid(x.page, "family-back").click({ timeout: 4000 }).catch(() => {});
    await x.page.waitForTimeout(500);
    await tid(x.page, `live-row-${live}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(x.page, 2000);
    // CRI-1.3: on a phone his own tab is under More (tools/walk-tabs.mjs reads the strip and the menu).
    out.tabs = await tabIds(x.page);
    out.tab = out.tabs.includes("captain");
    out.errors = x.errors.length; out.refusals = x.refusals.length;
    await x.ctx.close();
    return out;
  }

  group("A team-mate's figures are refused to a pupil (REACH-D2), and his own are his");
  {
    const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "pillay@example.invalid", deviceId: "pupil-reach-d2" }) })).json();
    const get = async (r) => { const res = await fetch(`${API}/api/read/${r}`, { headers: { authorization: `Bearer ${token}` } }); return { status: res.status, rows: (await res.json()).rows ?? [] }; };
    const SEASON_NOW = (await q(`select label from season_for(sa_today(), 'school')`))[0].label;
    const own = await get("career");
    ok("his career read answers, with his own row", own.status === 200 && own.rows.some((r) => r.player_id === PILLAY), JSON.stringify(own.rows.map((r) => r.player_id)));
    ok("...and no team-mate's", own.rows.every((r) => r.player_id === PILLAY), JSON.stringify(own.rows.map((r) => r.full_name)));
    // Named, as the Compare card names him (Kameel, 12 Nov): his career and
    // his seasons. (Every season of his is §130's to prove: this walk's pupil
    // reads only the fixtures of the side he is dated to, db/117.)
    const namedCareer = await get(`career?playerId=${NAIDOO}`);
    ok("...and named on career, his row alone", namedCareer.rows.length === 1 && namedCareer.rows[0].player_id === NAIDOO, JSON.stringify(namedCareer.rows.map((r) => r.full_name)));
    const seasons = await get("career_by_season");
    ok("his seasons: his own rows and nobody else's", seasons.rows.length > 0 && seasons.rows.every((r) => r.player_id === PILLAY), JSON.stringify(seasons.rows.map((r) => `${r.full_name}@${r.season}`)));
    // One measured shot of his own, in a fixture of the walk's, so his wheel has a ball to return
    // (off a bowler with no record here, so no match-up the captain's walk below counts moves).
    const scorer = (await q(`select id from app_user where email = 'scorer@example.invalid'`))[0].id;
    const WHEELM = (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
                             values ($1, '1XI', 'Verify Reach XI', $2, 'cricket', 'T20', 20, 'complete') returning id`, [HIL, ago(30)]))[0].id;
    await q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts,
                                     kind, ball_type, value, striker_id, bowler_id, theta, radius, placement_source, capture_profile)
             values ($1, $2, 1, 1, 1, $3, 'd-reach', $4, 1, now(), 'ball', 'run', 2, $5, null, 40, 0.5, 'point', 'full')`,
            [WHEELM, HIL, scorer, `reach-${WHEELM}-1`, PILLAY]);
    const theirs = (await q(`select count(*)::int as n from ball_event_career where striker_id = $1 and kind = 'ball' and (theta is not null or seg is not null)`, [PILLAY]))[0].n;
    const wheel = await get(`player_shot_points?playerId=${PILLAY}`);
    ok("his own wheel is read, every placed ball of his", wheel.status === 200 && wheel.rows.length > 0 && wheel.rows.length === theirs, `${wheel.rows.length} of ${theirs}`);
    for (const mate of [NAIDOO, WHITFIELD]) {
      ok(`a team-mate's wheel is refused (${mate.slice(-2)})`, (await get(`player_shot_points?playerId=${mate}`)).rows.length === 0);
      ok(`...his bests (${mate.slice(-2)})`, (await get(`personal_bests?playerId=${mate}`)).rows.length === 0);
      // The card's own read: named as the batter, his pairs and nothing else.
      ok(`...named as the batter, his match-ups are his pairs only (${mate.slice(-2)})`,
         (await get(`matchups?batterId=${mate}`)).rows.every((r) => r.batter_id === mate));
    }
    const how = await get("dismissal_breakdown");
    ok("how he is out: his own rows only", how.rows.every((r) => r.player_id === PILLAY), JSON.stringify(how.rows.map((r) => r.full_name)));
    const pairs = await get("matchups");
    ok("match-ups unnamed: every pair is one of his", pairs.rows.every((r) => r.batter_id === PILLAY || r.bowler_id === PILLAY), JSON.stringify(pairs.rows.map((r) => `${r.batter_name}>${r.bowler_name}`)));
    // "Me v a team-mate": one team-mate, named, every season of his.
    const mateSeason = await get(`career_by_season?playerId=${NAIDOO}`);
    ok("Me v a team-mate: naming one team-mate reads his seasons, and no other boy's",
       mateSeason.rows.length > 0 && mateSeason.rows.every((r) => r.player_id === NAIDOO) && mateSeason.rows.some((r) => r.season === SEASON_NOW),
       JSON.stringify(mateSeason.rows.map((r) => `${r.full_name}@${r.season}`)));
    const elsewhere = (await q(`select id from player where school_id = $1 and team_code is distinct from '1XI' and id in
                                 (select player_id from player_batting_by_season union select player_id from player_bowling_by_season) limit 1`, [HIL]))[0]?.id;
    if (elsewhere) ok("...and naming a boy of another side reads nothing", (await get(`career_by_season?playerId=${elsewhere}`)).rows.length === 0
       && (await get(`career?playerId=${elsewhere}`)).rows.length === 0);
  }

  group("Without the honour: no card, no section, no tab — and nothing suggests one is missing");
  {
    const none = await surfaces("pillay@example.invalid");
    ok("R Pillay with no captaincy: no Home card, no section, no tab", none.signedIn && !none.card && !none.section && !none.tab, JSON.stringify(none));
    ok("...and his tabs are the six, as built", none.tabs.join() === "summary,scorecard,commentary,partnerships,analytics,details", none.tabs.join());
  }

  const honourId = (await q(`insert into honour (player_id, kind, season_id, citation) values ($1, 'captain', $2, 'the walk') returning id`, [PILLAY, SEASON.id]))[0].id;
  const stamped = (await q(`select school_id, team_code, withdrawn_at from honour where id = $1`, [honourId]))[0];
  ok("the honour is his side's, stamped at the award: Hilton, the 1XI, live", stamped.school_id === HIL && stamped.team_code === "1XI" && stamped.withdrawn_at === null, JSON.stringify(stamped));

  group("Captain: the card on Home, the section on the fixture, the tab in the match");
  const c = await open();
  ok("R Pillay signs in", await signInAs(c.page, "pillay@example.invalid"));
  await afterReads(c.page, 1200);
  // Redesign slice 8, Kameel's question 5 (a): once his match is live the board leads, his captain's block under it.
  ok("his match live: the board leads his Home, his captain's block inside it, under the board, and his next fixture after",
     await c.page.$$eval('[data-testid="live-card"], [data-testid="captain-card"], [data-testid="next-fixture"]', (els) => els.map((e) => e.getAttribute("data-testid")).join()) === "live-card,captain-card,next-fixture"
     && await c.page.locator('[data-testid="live-card"] [data-testid="captain-card"][data-place="under"]').count() === 1
     && await c.page.locator('[data-testid="pupil-home"] > *').first().evaluate((e) => e.tagName === "HEADER")
     && (await c.page.$$eval('[data-testid="pupil-home"] > [data-testid]', (els) => els.map((e) => e.getAttribute("data-testid"))))[0] === "live-card");
  const card = await inner(c.page, "captain-card");
  const dbg = (t, v) => { if (process.env.CAPTAIN_DEBUG) console.log(`\n--- ${t}\n${v}`); };
  dbg("CARD", card);
  ok("the block says Captain and his side; the board above it says the match, so the block does not again", /^CAPTAIN/i.test(card) && /1XI/i.test(card)
     && !/live now|v Westville/.test(card) && /Westville/.test(await inner(c.page, "live-card")) && /Open the match/.test(card), card);
  ok("...a count of the side and no name on it", /\d+ named in the side/.test(card) && !/Whitfield|Bekker|Naidoo|Seven|Mate Six/.test(card), card);
  ok("...no plan line while no plan is out, and no place held for one", !/plan/i.test(card) && await tid(c.page, "captain-card-plan").count() === 0);
  const f1 = await floors(c.page);
  ok(`Home with the card: nothing read under 12px (${f1.small.length}), nothing tapped under 44px (${f1.tiny.length})`, f1.small.length === 0 && f1.tiny.length === 0, [...f1.small, ...f1.tiny].slice(0, 4).join(" · "));

  // C2 — the fixture's Captain section.
  ok("Matches opens", await go(c.page, "mymatches"));
  await tid(c.page, `fixture-row-${DAY}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(c.page, 2200);
  const sec = await inner(c.page, "captain-section");
  dbg("SECTION", sec);
  // The day line fills in two steps (the format first, then the conditions'
  // cap and free hit), so wait for the second rather than a fixed pause.
  await c.page.waitForFunction(() => /Free hit/.test(document.querySelector('[data-testid="captain-day-line"]')?.innerText ?? ""), null, { timeout: 9000 }).catch(() => {});
  const dayLine = await inner(c.page, "captain-day-line");
  ok("the fixture carries a Captain section", await tid(c.page, "captain-section").count() === 1 && /^CAPTAIN/i.test(sec), sec.slice(0, 80));
  ok("...the day: the format and overs, the document's own words (cap, free hit)",
     /T20/.test(dayLine) && /20 overs/.test(dayLine) && /4 overs a bowler/.test(dayLine) && /Free hit after a no-ball/.test(dayLine), dayLine);
  ok("...the band's one line for the side, for every bowler", (await inner(c.page, "captain-band-rule")).trim() === "Open rule: 6-over spells, 12 a day, for every bowler", await inner(c.page, "captain-band-rule"));
  ok("...the groundsman's report, written for him", /firm, good grass cover, even bounce, quick pace, favours seam/.test(await inner(c.page, "captain-pitch")), await inner(c.page, "captain-pitch"));
  const side = await inner(c.page, "captain-side");
  ok("...the side, by name and place, once on the screen", /6 named/i.test(side) && [WHITFIELD, BEKKER, NAIDOO, PILLAY, SEVEN, SIX].every((id) => side.includes(nm[id])) && await tid(c.page, "side-sheet").count() === 1, side);
  ok("...this season's figures for a boy on the sheet, in the figure line", /inns · \d+ runs · avg \d/.test(await inner(c.page, `captain-season-${PILLAY}`)), await inner(c.page, `captain-season-${PILLAY}`));
  ok("...no plan block while no plan is out, and no place held for one; the section never holds one", !/plan/i.test(sec) && await tid(c.page, "plan-block").count() === 0);
  // His OWN answer's line may say his own injury (slice 9: Not available suggested before his return); the
  // assertion is about team-mates, so his own line is left out of the text it reads.
  const secAll = (await inner(c.page, "os-main")).replace(await inner(c.page, `availability-by-${PILLAY}`), "");
  ok("...and no team-mate's injury, answer or reason anywhere on the screen (D7, K3)",
     !HEALTH.test(secAll) && !/physio says rest|illness/i.test(secAll) && await tid(c.page, `availability-state-${BEKKER}`).count() === 0, secAll.match(HEALTH)?.[0]);
  ok("the section itself says no injury, fitness word, guideline, availability or reason", !NEVER.test(sec), sec.match(NEVER)?.[0]);
  const f2 = await floors(c.page);
  ok(`the fixture with the section: nothing under 12px (${f2.small.length}), nothing tapped under 44px (${f2.tiny.length})`, f2.small.length === 0 && f2.tiny.length === 0, [...f2.small, ...f2.tiny].slice(0, 4).join(" · "));

  // C4 — fielding.
  await tid(c.page, "family-back").click({ timeout: 4000 }).catch(() => {});
  await c.page.waitForTimeout(500);
  await tid(c.page, `live-row-${FIELD}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(c.page, 2200);
  const tabs = await tabIds(c.page);
  // Kameel, 26 Dec 2026: on a phone the strip is Summary, Captain, Scorecard; his tab is not under More.
  ok("the Match Centre has a Captain tab, second in the strip", tabs.join() === "summary,captain,scorecard,commentary,partnerships,analytics,details", tabs.join());
  await pickTab(c.page, "captain").catch(() => {});
  await afterReads(c.page, 1500);
  const field = await c.page.$eval('[data-testid="mc-panel-captain"]', (e) => e.innerText).catch(() => "");
  dbg("FIELDING", field);
  ok("the tab is labelled for what he is", /^CAPTAIN/i.test(await inner(c.page, "mc-captain-label")), await inner(c.page, "mc-captain-label"));
  ok("the Board is on it", await tid(c.page, "mc-captain-board").count() === 1);
  ok("OUR BOWLERS · overs left", /Our bowlers/i.test(field));
  // The cap's own words, against the scoring package's — the pad's sentence for the same balls.
  // Six legal balls an over; the fixture records who bowled each (ATTACK), so the balls are counted from it, not read back off the screen.
  const bowled = Object.fromEntries(Object.entries(ids).map(([k, id]) => [id, ATTACK.filter((w) => w === k).length * 6]));
  for (const [who, id] of [["Naidoo", NAIDOO], ["Whitfield", WHITFIELD], ["Bekker", BEKKER], ["Seven", SEVEN]]) {
    const want = capWords(bowled[id], PLAY, { unconfirmed: false });
    const got = (await tid(c.page, `mc-captain-cap-${id}`).first().innerText({ timeout: 1500 }).catch(() => null))?.trim() ?? null;
    ok(`${who} (${bowled[id]} balls): the screen says ${want === null ? "nothing" : `"${want}"`}, as capWords() does for the pad`, got === want, `${got} v ${want}`);
  }
  ok("...the three sentences are the three, verbatim",
     capWords(24, PLAY) === "Has bowled his 4 overs" && capWords(18, PLAY) === "Has 1 over left (4 an innings)" && capWords(30, PLAY) === "5 overs; the conditions allow 4");
  ok("not yet bowled: the boy who has not, by name", new RegExp(`Not yet bowled:.*${nm[PILLAY]}`).test(field), field.slice(0, 300));
  ok("where they have scored: the side's wheel, with no batter named in its place", await tid(c.page, "mc-captain-wheel").count() === 1);
  ok("nothing on the tab is an injury, a fitness word, a guideline, an availability, a reason, a win chance or a threat level", !NEVER.test(field), field.match(NEVER)?.[0]);
  ok("no per-boy limit, spell count or source of one", !/spell|directive|limit|guideline/i.test(field), field.match(/spell|directive|limit/i)?.[0]);
  ok("no row of the tab opens: nothing on it is a button or a link",
     await c.page.$$eval('[data-testid="mc-panel-captain"] button, [data-testid="mc-panel-captain"] a, [data-testid="mc-panel-captain"] [role="button"]', (e) => e.length) === 0);
  ok("no other school's child by name beyond the log's own opposition names", !/Mkhize|Botha/.test(field));
  const f3 = await floors(c.page);
  ok(`the tab fielding: nothing under 12px (${f3.small.length}), nothing tapped under 44px (${f3.tiny.length})`, f3.small.length === 0 && f3.tiny.length === 0, [...f3.small, ...f3.tiny].slice(0, 4).join(" · "));

  // C3 — batting.
  await tid(c.page, "mc-back").click({ timeout: 4000 }).catch(() => {});
  await c.page.waitForTimeout(500);
  await tid(c.page, `live-row-${BAT}`).click({ timeout: 4000 }).catch(() => {});
  await c.page.waitForTimeout(2200);
  await pickTab(c.page, "captain").catch(() => {});
  await afterReads(c.page, 1500);
  const batTab = await c.page.$eval('[data-testid="mc-panel-captain"]', (e) => e.innerText).catch(() => "");
  dbg("BATTING", batTab);
  const nextInText = await inner(c.page, "mc-captain-next-in");
  ok("next in is the sheet minus the batted: the fourth to the sixth", nextInText.includes(nm[PILLAY]) && nextInText.includes(nm[SEVEN]) && nextInText.includes(nm[SIX])
     && !nextInText.includes(nm[WHITFIELD]) && !nextInText.includes(nm[BEKKER]) && !nextInText.includes(nm[NAIDOO]), nextInText);
  ok("...in the sheet's order", nextInText.indexOf(nm[PILLAY]) < nextInText.indexOf(nm[SEVEN]) && nextInText.indexOf(nm[SEVEN]) < nextInText.indexOf(nm[SIX]), nextInText);
  ok("our batters today: the two in and the one out", /Our batters today/i.test(batTab) && batTab.includes(nm[WHITFIELD]) && batTab.includes(nm[NAIDOO]), batTab.slice(0, 300));
  ok("fielding sections are not drawn while his side bats (no bowlers of his own)", !/Our bowlers/i.test(batTab));
  ok("the tab batting says no injury, fitness word, guideline, availability or reason", !NEVER.test(batTab), batTab.match(NEVER)?.[0]);
  const f4 = await floors(c.page);
  ok(`the tab batting: nothing under 12px (${f4.small.length}), nothing tapped under 44px (${f4.tiny.length})`, f4.small.length === 0 && f4.tiny.length === 0, [...f4.small, ...f4.tiny].slice(0, 4).join(" · "));

  // C5 — after: his batters in words, and against bowling types.
  await tid(c.page, "mc-back").click({ timeout: 4000 }).catch(() => {});
  await c.page.waitForTimeout(500);
  await tid(c.page, `played-row-${PLAYED}`).click({ timeout: 4000 }).catch(() => {});
  await c.page.waitForTimeout(2200);
  await pickTab(c.page, "captain").catch(() => {});
  await afterReads(c.page, 2000);
  const after = await c.page.$eval('[data-testid="mc-panel-captain"]', (e) => e.innerText).catch(() => "");
  dbg("AFTER", after);
  ok("after the match: his batters' innings in words", /Our innings, in words/i.test(after) && after.includes(nm[PILLAY]), after.slice(0, 300));
  ok("...a blank in the paper scorebook is said as a blank, never drawn as a number", /balls not recorded/.test(after) && !/off null|\(\)/.test(after), after.match(/.*(null|\(\)).*/)?.[0]);
  const mu = await inner(c.page, "mc-captain-matchups");
  ok("his batter against pace: 8 off 6 balls, not out — from the team-mate who bowled at him", /v pace: 8 off 6 balls, not out/.test(mu) && mu.includes(nm[PILLAY]), mu);
  ok("...and no row for Westville's bowler: nothing names him, and no type is drawn for him", !after.includes("Mkhize") && !/spin/.test(mu), mu);
  ok("...and no bowler is named in a matchup", !mu.includes(nm[NAIDOO]));
  ok("no overs-left words on a finished match", !/over left|bowled his|conditions allow/.test(after));
  ok("after: nothing is an injury, a fitness word, a guideline, an availability or a reason", !NEVER.test(after), after.match(NEVER)?.[0]);
  const f5 = await floors(c.page);
  ok(`the tab after: nothing under 12px (${f5.small.length}), nothing tapped under 44px (${f5.tiny.length})`, f5.small.length === 0 && f5.tiny.length === 0, [...f5.small, ...f5.tiny].slice(0, 4).join(" · "));
  ok("no scoping refusals and no page errors in the captain's sitting", c.refusals.length === 0 && c.errors.length === 0, c.refusals[0] ?? c.errors.join(" | "));
  await c.ctx.close();

  group("A team-mate without the honour has none of it");
  {
    const mate = await surfaces(MATE_EMAIL);
    ok("a team-mate with only last season's colours: no card, no section, no tab", mate.signedIn && !mate.card && !mate.section && !mate.tab, JSON.stringify(mate));
    ok("...he has the six tabs, as built", mate.tabs.join() === "summary,scorecard,commentary,partnerships,analytics,details", mate.tabs.join());
  }

  group("The reads behind it: no other school's child reaches him");
  {
    const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "pillay@example.invalid", deviceId: "pupil-captain-walk" }) })).json();
    const read = async (r) => (await (await fetch(`${API}/api/read/${r}`, { headers: { authorization: `Bearer ${token}` } })).json()).rows ?? [];
    const rows = await read(`matchups?batterId=${PILLAY}`);
    ok("matchups for his batter: the team-mate's row", rows.some((r) => r.bowler_id === NAIDOO && r.balls === 6), JSON.stringify(rows.map((r) => [r.bowler_id?.slice(-2), r.balls])));
    ok("...and no row naming Westville's bowler, though the log holds three balls to him",
       !rows.some((r) => r.bowler_id === MKHIZE) && (await q(`select count(*)::int as n from ball_event where striker_id = $1 and bowler_id = $2`, [PILLAY, MKHIZE]))[0].n === 3);
    const players = await read("players");
    ok("players: nobody of Westville's", players.every((p) => p.school_id === HIL), JSON.stringify(players.filter((p) => p.school_id !== HIL).map((p) => p.id)));
    const honours = await read("honours");
    ok("honours: his own live captaincy is on the read, as a row of the side", honours.some((h) => h.player_id === PILLAY && h.kind === "captain" && h.team_code === "1XI" && h.school_id === HIL));
  }

  group("The captain's reads (REACH-D2's exception, 11 Nov): his side's season figures, nothing else");
  {
    const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "pillay@example.invalid", deviceId: "pupil-captain-reach" }) })).json();
    const get = async (r) => (await (await fetch(`${API}/api/read/${r}`, { headers: { authorization: `Bearer ${token}` } })).json()).rows ?? [];
    const rows = await get("career_by_season");
    const mates = rows.filter((r) => r.player_id !== PILLAY);
    ok("his side's season rows reach him: team-mates of the 1XI", mates.length > 0 && mates.every((r) => r.team_code === "1XI" && r.school_id === HIL),
       JSON.stringify(rows.map((r) => `${r.full_name}@${r.season}`)));
    ok("...for the season he holds the captaincy only", mates.every((r) => r.season === SEASON.label), JSON.stringify(mates.map((r) => r.season)));
    ok("nothing lifetime: his career read is his own row", (await get("career")).every((r) => r.player_id === PILLAY));
    ok("...no team-mate's wheel, breakdown or match-ups", (await get(`player_shot_points?playerId=${NAIDOO}`)).length === 0
       && (await get("dismissal_breakdown")).every((r) => r.player_id === PILLAY)
       && (await get("matchups")).every((r) => r.batter_id === PILLAY || r.bowler_id === PILLAY));
  }

  group("Withdrawn: gone on the next load");
  await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'the walk: withdrawn' where id = $1`, [honourId]);
  {
    const gone = await surfaces("pillay@example.invalid");
    ok("after the withdrawal: no card, no section, no tab", gone.signedIn && !gone.card && !gone.section && !gone.tab, JSON.stringify(gone));
    const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "pillay@example.invalid", deviceId: "pupil-captain-walk2" }) })).json();
    const hs = (await (await fetch(`${API}/api/read/honours`, { headers: { authorization: `Bearer ${token}` } })).json()).rows ?? [];
    ok("...the read no longer returns it", !hs.some((h) => h.player_id === PILLAY && h.kind === "captain"));
    const cbs = (await (await fetch(`${API}/api/read/career_by_season`, { headers: { authorization: `Bearer ${token}` } })).json()).rows ?? [];
    ok("...and his seasons read is his own rows again (REACH-D2)", cbs.length > 0 && cbs.every((r) => r.player_id === PILLAY), JSON.stringify(cbs.map((r) => r.full_name)));
  }

  group("A vice-captain has the same view, under his own label");
  const viceId = (await q(`insert into honour (player_id, kind, season_id) values ($1, 'vice_captain', $2) returning id`, [PILLAY, SEASON.id]))[0].id;
  {
    const v = await surfaces("pillay@example.invalid");
    ok("the card, the section and the tab", v.signedIn && v.card && v.section && v.tab, JSON.stringify(v));
    ok("...the card says Vice-captain, not Captain", /^VICE-CAPTAIN/i.test(v.cardText), v.cardText);
  }
  await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'the walk: withdrawn' where id = $1`, [viceId]);

  group("Last season's captaincy, and another side's, switch nothing on");
  const lastSeason = (await q(`select id from season where level = 'school' and label = ($1::int - 1)::text`, [SEASON.label]))[0].id;
  const oldId = (await q(`insert into honour (player_id, kind, season_id) values ($1, 'captain', $2) returning id`, [PILLAY, lastSeason]))[0].id;
  {
    const old = await surfaces("pillay@example.invalid");
    ok("a captaincy of last season: no card, no section, no tab", old.signedIn && !old.card && !old.section && !old.tab, JSON.stringify(old));
  }
  await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'the walk: withdrawn' where id = $1`, [oldId]);
  // A captaincy of the 2XI, awarded while he was on it, and then he moved up to the 1XI: "an honour does not
  // move sides when he does" (db/08), so on the 1XI's fixtures it is not the side's captaincy.
  await q(`update player set team_code = '2XI' where id = $1`, [PILLAY]);
  const kept = (await q(`insert into honour (player_id, kind, season_id) values ($1, 'captain', $2) returning id, team_code`, [PILLAY, SEASON.id]))[0];
  await q(`update player set team_code = '1XI' where id = $1`, [PILLAY]);
  try {
    ok("the honour is stamped with the side he was on when it was awarded: the 2XI", kept.team_code === "2XI", kept.team_code);
    const moved = await surfaces("pillay@example.invalid");
    ok("a live captaincy of this season at his school, for a side that is not his: no card, no section, no tab",
       moved.signedIn && !moved.card && !moved.section && !moved.tab, JSON.stringify(moved));
    ok("...and the 1XI's fixtures were there to be seen (the gate, not an empty list, is what refused)", moved.signedIn && moved.tabs.length === 6, moved.tabs.join());
  } finally {
    await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'the walk: withdrawn' where id = $1`, [kept.id]);
  }

  // SEASON_ROLLOVER SR-6 (db/194; Kameel, 11 Dec 2026: "now"): the sheet's mark
  // names the captain of THAT fixture. It gives the marked boy the fixture's
  // section and the match's tab for that fixture alone, and takes them from
  // the honour-holder for that fixture; the Home card stays the honour's.
  group("The sheet's captain mark: that boy's view of that fixture, and only that one (db/194)");
  {
    const capH = (await q(`insert into honour (player_id, kind, season_id) values ($1, 'captain', $2) returning id`, [PILLAY, SEASON.id]))[0].id;
    const login = async (email, device) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, deviceId: device }) })).json()).token;
    const coachT = await login("coach@example.invalid", "pupil-mark-coach");
    const mateT = await login(MATE_EMAIL, "pupil-mark-mate");
    const mark = async (token, match, playerId) => {
      const res = await fetch(`${API}/api/matches/${match}/captain`, { method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ side: "home", playerId }) });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    };
    const asks = async (token, match) => (await (await fetch(`${API}/api/matches/${match}/captaincy`, { headers: { authorization: `Bearer ${token}` } })).json()).captaincy;
    try {
      const self = await mark(mateT, DAY, WHITFIELD);
      ok("a pupil cannot mark himself captain (403)", self.status === 403 && self.body.error === "not_permitted", JSON.stringify(self));
      const m = await mark(coachT, DAY, WHITFIELD);
      ok("the coach marks J Whitfield captain of tomorrow's fixture, through the one door", m.status === 200 && m.body.captain === WHITFIELD && m.body.changed === true, JSON.stringify(m));
      const audit = (await q(`select detail from scoring_audit where match_id = $1 and event = 'sheet_captain_set' order by id desc limit 1`, [DAY]))[0]?.detail;
      ok("...the mark is audited: nobody to him, by the coach", audit?.to === WHITFIELD && audit?.from === null && audit?.as === "coach", JSON.stringify(audit));
      ok("...he is told he captains tomorrow's fixture, and not the live one", JSON.stringify(await asks(mateT, DAY)) === JSON.stringify({ side: "home", kind: "captain" })
         && (await asks(mateT, FIELD)) === null);
      const mate = await surfaces(MATE_EMAIL);
      ok("J Whitfield, marked: the section on that fixture, no tab on the other match, no Home card (the season is the honour's)",
         mate.signedIn && mate.section && !mate.tab && !mate.card, JSON.stringify(mate));
      const capt = await surfaces("pillay@example.invalid");
      ok("R Pillay, the season's captain: his Home card and the live match's tab, but not tomorrow's section, where another boy is marked",
         capt.signedIn && capt.card && capt.tab && !capt.section, JSON.stringify(capt));
      ok("no scoping refusals and no page errors in either sitting", mate.errors === 0 && capt.errors === 0 && mate.refusals === 0 && capt.refusals === 0, JSON.stringify({ mate, capt }));
      const u = await mark(coachT, DAY, null);
      ok("the coach clears the mark", u.status === 200 && u.body.captain === null && u.body.changed === true, JSON.stringify(u));
      const after = await surfaces(MATE_EMAIL);
      ok("unmarked, J Whitfield has no section, no tab, no card", after.signedIn && !after.section && !after.tab && !after.card, JSON.stringify(after));
      ok("...and R Pillay has tomorrow's section back", (await surfaces("pillay@example.invalid")).section);
    } finally {
      await q(`update match_squad set captain = false where match_id = $1 and captain`, [DAY]);
      await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'the walk: withdrawn' where id = $1`, [capH]);
    }
  }

  group("Reduced motion: the captain's tab does not animate");
  const keptAgain = (await q(`insert into honour (player_id, kind, season_id) values ($1, 'captain', $2) returning id`, [PILLAY, SEASON.id]))[0].id;
  {
    const rm = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    await offline(rm);
    const page = await rm.newPage();
    watchReads(page);
    await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
    await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
    await signInAs(page, "pillay@example.invalid");
    await go(page, "mymatches");
    await tid(page, `live-row-${BAT}`).click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(2000);
    await pickTab(page, "captain").catch(() => {});
    await afterReads(page, 1500);
    ok("the device asks for reduced motion", await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches));
    const anims = await page.evaluate(() => {
      const p = document.querySelector('[data-testid="mc-panel-captain"]');
      return p ? p.getAnimations({ subtree: true }).filter((a) => a.playState === "running" && (a.effect?.getComputedTiming?.().iterations ?? 1) !== 1).length : -1;
    });
    ok("...and nothing in the tab loops or pulses", anims === 0, anims);
    await rm.close();
  }
  // ══ SCRBRD-138 phase B: the coach's plan to the side ════════════════════
  // docs/design/SCRBRD-138_phaseB.md §7.3. The honour from the group above is
  // still live. The two live fixtures of phase A are played out first, so the
  // captain's card is for DAY (tomorrow, upcoming), where the plan is written
  // in the browser; the played FIELD match carries a second plan, written
  // through the API, for the Captain tab's row (an upcoming fixture has no
  // match screen on the pupil's app, and a live one no fixture screen).
  group("The coach's plan (SCRBRD-138 phase B): refused with the word, sent, read by the side, withdrawn");
  {
    const PLAN_TEXT = "Bat first if we win the toss. Whitfield and Naidoo open the bowling, Seven first change. The bus leaves at 07:15: be at the Chapel car park by 07:00.";
    const FIELD_TEXT = "Keep the field up for the first six overs, then spread it.";
    const OTHER_EMAIL = "otherside.pupil@example.invalid";
    const OTHER_USER = "cafe0000-0000-0000-0000-0000000000b1";
    await q(`update match set status = 'complete' where id = any($1::uuid[])`, [[FIELD, BAT]]);
    // A boy of the 2XI, with an account of his own: another side at the same school.
    const TWO = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                          values ($1, '2XI', 'V Other Side', 77, 'batter', current_date - interval '19 years') returning id`, [HIL]))[0].id;
    await q(`insert into app_user (id, school_id, email, name, role, player_id, teams) values ($1, $2, $3, 'V Other Side', 'player', $4, '{2XI}')`, [OTHER_USER, HIL, OTHER_EMAIL, TWO]);
    await q(`insert into role_assignment (id, person_id, role, school_id, team_code) values
               ('a5510000-0000-0000-0000-0000000000b1', $1, 'player', $2, '2XI'), ('a5510000-0000-0000-0000-0000000000b2', $1, 'selfaccess', $2, NULL)`, [OTHER_USER, HIL]);
    await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at, created_by)
             values ('a5510000-0000-0000-0000-0000000000b2', $1, 'self', 'verified', '88888888-0000-0000-0000-00000000000c', now(), 'granted', 'popia-2026-01', now(), '88888888-0000-0000-0000-00000000000c')`, [TWO]);
    const plans = () => q(`select id, kind, fixture_id, school_id, team_code, published_at, urgency, author_id from news_post where kind = 'plan' and fixture_id = any($1::uuid[]) order by created_at`, [[DAY, FIELD]]);
    const orderOf = (page) => page.$$eval("[data-testid]", (els) => els.map((e) => e.getAttribute("data-testid")));
    const tokenFor = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, deviceId: "plan-walk" }) })).json()).token;

    // ── The coach writes it, in the browser ──
    const co = await open();
    await signInAs(co.page, "coach@example.invalid");
    ok("the coach signs in", await tid(co.page, "os-main").count() === 1);
    ok("...the Matches list opens his fixture", await go(co.page, "matches") && await tid(co.page, `mc-open-${DAY}`).count() === 1);
    await tid(co.page, `mc-open-${DAY}`).click({ timeout: 5000 }).catch(() => {});
    await co.page.waitForTimeout(1800);
    await pickTab(co.page, "coach").catch(() => {});
    await afterReads(co.page, 1500);
    ok("the Coach tab offers 'Write the plan' and draws no block (none is out)", await tid(co.page, "plan-write").count() === 1 && await tid(co.page, "plan-block").count() === 0);
    await tid(co.page, "plan-write").click({ timeout: 4000 }).catch(() => {});
    await afterReads(co.page, 1200);
    ok("the composer opens, with the field focused", await tid(co.page, "plan-composer").count() === 1
       && await co.page.evaluate(() => document.activeElement?.id) === "plan-body");
    ok("...its title is made for him: the fixture, v Westville, with the day", /^The plan: v Westville.*, \w{3} \d{1,2} \w{3}$/.test((await inner(co.page, "plan-title")).trim()), await inner(co.page, "plan-title"));
    const sheetLine = await inner(co.page, "plan-sheet");
    ok("...the side he published, read-only, by name and place", [WHITFIELD, BEKKER, NAIDOO, PILLAY, SEVEN, SIX].every((id) => sheetLine.includes(nm[id])) && await tid(co.page, "plan-sheet").locator("input, textarea, button").count() === 0, sheetLine);
    const honesty = await inner(co.page, "plan-honesty");
    ok("...the honesty line above Send: every boy and parent, kept, a DSO, the other side's boys",
       /Read by every boy in the side and their parents\. Kept with the fixture; a DSO can open it\. Name the other side's boys only as the public scorecard does\./.test(honesty), honesty);
    ok("...no per-boy field and no attachment", await tid(co.page, "plan-composer").locator("input[type=file], select").count() === 0);
    const f6 = await floors(co.page, '[data-testid="mc-coach"]');
    ok(`the composer at phone width: nothing under 12px (${f6.small.length}), nothing tapped under 44px (${f6.tiny.length})`, f6.small.length === 0 && f6.tiny.length === 0, [...f6.small, ...f6.tiny].slice(0, 4).join(" · "));

    // The refusal: physio. The word is on the screen, read out, and his words stay.
    await co.page.locator("#plan-body").fill("Naidoo is on four overs, physio says no more.");
    await co.page.waitForFunction(() => /physio/.test(document.querySelector('[data-testid="plan-refusal-message"]')?.innerText ?? ""), null, { timeout: 5000 }).catch(() => {});
    const said = await inner(co.page, "plan-refusal");
    ok("refused with the word on the screen: this can't go to the side with physio in it", /This can't go to the side with physio in it\./.test(said) && /A boy's health is not for it\./.test(said), said);
    ok("...the refused word is named", /Words to change: physio/.test(await inner(co.page, "plan-refused-words")));
    ok("...it is read out: a polite live region, which the field is described by",
       await tid(co.page, "plan-refusal").getAttribute("aria-live") === "polite" && /plan-refusal/.test(await co.page.locator("#plan-body").getAttribute("aria-describedby") ?? "")
       && await co.page.locator("#plan-body").getAttribute("aria-invalid") === "true");
    ok("...Send and Save are off until the words change", await tid(co.page, "plan-send").isDisabled() && await tid(co.page, "plan-save").isDisabled());
    ok("...and what he typed is still there", (await co.page.locator("#plan-body").inputValue()).includes("physio says no more"));
    ok("...nothing was written: no plan, no draft, no notice", (await plans()).length === 0);

    // The server's own refusal (a list longer than this bundle's) is shown the same way, with his words kept.
    const isNews = (u) => u.pathname === "/api/news";
    const refuse = (route) => route.request().method() !== "POST" ? route.fallback()
      : route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "refused_words", words: [{ word: "catchy", cls: "derisive" }],
        message: "This can't go to the side with catchy in it. A plan is read by every boy in the side and their parents. The side reads this about a team-mate. Change the words and send again." }) });
    await co.page.route(isNews, refuse);
    await co.page.locator("#plan-body").fill("A catch is a catch.");
    await tid(co.page, "plan-send").click({ timeout: 4000 }).catch(() => {});
    await co.page.waitForFunction(() => /catchy/.test(document.querySelector('[data-testid="plan-refusal-message"]')?.innerText ?? ""), null, { timeout: 5000 }).catch(() => {});
    ok("the server's refusal is on the screen too, its word named, and his words are kept",
       /with catchy in it/.test(await inner(co.page, "plan-refusal")) && /Words to change: catchy/.test(await inner(co.page, "plan-refused-words"))
       && (await co.page.locator("#plan-body").inputValue()) === "A catch is a catch.");
    await co.page.unroute(isNews, refuse);

    // A clean plan goes.
    await co.page.locator("#plan-body").fill(PLAN_TEXT);
    await afterReads(co.page, 700);
    ok("a clean plan: no refusal, Send is on", (await inner(co.page, "plan-refusal")).trim() === "" && !(await tid(co.page, "plan-send").isDisabled()));
    await tid(co.page, "plan-send").click({ timeout: 4000 }).catch(() => {});
    await co.page.waitForFunction(() => !!document.querySelector('[data-testid="plan-block"]'), null, { timeout: 8000 }).catch(() => {});
    const sentRows = await plans();
    const sent = sentRows.find((r) => r.fixture_id === DAY);
    ok("it is sent: one plan, to the 1XI of Hilton, for the fixture, in the app only", sentRows.length === 1 && sent?.team_code === "1XI" && sent?.school_id === HIL
       && sent?.published_at != null && sent?.urgency === "low" && sent?.author_id === coachId, JSON.stringify(sentRows));
    const mine = await inner(co.page, "plan-block");
    ok("...the coach's tab now draws THE PLAN: his name, the whole body", /C Hendricks/i.test(mine) && mine.includes(PLAN_TEXT.slice(0, 40)) && mine.includes("07:00."), mine);
    ok("...with Withdraw, and no Edit (there is no edit route), no Report on his own", await tid(co.page, "plan-withdraw").count() === 1
       && await co.page.locator("button", { hasText: /^Edit$/ }).count() === 0 && await tid(co.page, "plan-report").count() === 0);
    ok("...and nothing to write another with", await tid(co.page, "plan-write").count() === 0);
    const noticeOf = (await q(`select id, recipient_id, subject_kind, urgency from notification where subject_id = $1 and kind = 'notice'`, [sent.id]));
    ok("its notice is the post's own: no recipient, no child", noticeOf.length === 1 && noticeOf[0].recipient_id === null && noticeOf[0].subject_kind === "news", JSON.stringify(noticeOf));

    // The plan for the played FIELD match, for the Captain tab's row: through the API, as the coach.
    const coachToken = await tokenFor("coach@example.invalid");
    const fieldPost = await (await fetch(`${API}/api/news`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${coachToken}` },
      body: JSON.stringify({ scope: "team", schoolId: HIL, teamCode: "1XI", kind: "plan", fixtureId: FIELD, title: "The plan: v Westville (field)", body: FIELD_TEXT, publish: true }) })).json();
    ok("the plan for the played match is sent through the API", !!fieldPost.id && fieldPost.kind === "plan", JSON.stringify(fieldPost));

    // ── The plan behind more than 100 newer posts (db/103's follow-up) ──
    // The unnarrowed news read is the newest 100, so 101 newer school posts
    // push both plans out of it; every screen below finds its plan through the
    // read narrowed to the fixture (lib/captain.js planRead). Written as the
    // owner (no author, no child), and removed with their notices at the end.
    const FILLER = (await q(`insert into news_post (scope, school_id, title, body, published_at)
                             select 'school', $1, 'Nets on the bottom field, week ' || g, 'Nets at three.', now()
                               from generate_series(1, 101) g returning id`, [HIL])).map((r) => r.id);
    const capToken = await tokenFor("pillay@example.invalid");
    const parentToken = await tokenFor("parent@example.invalid");
    /** @param {string} token @param {string} [fixture] */
    const newsOf = async (token, fixture) => (await (await fetch(`${API}/api/read/news${fixture ? `?fixtureId=${fixture}` : ""}`,
      { headers: { authorization: `Bearer ${token}` } })).json()).rows ?? [];
    ok("101 newer posts push the plan out of the newest 100: the unnarrowed read no longer has it", FILLER.length === 101
       && !(await newsOf(capToken)).some((n) => n.id === sent.id) && !(await newsOf(parentToken)).some((n) => n.id === sent.id));
    for (const [who, token] of [["the captain", capToken], ["the parent", parentToken]]) {
      const day = await newsOf(token, DAY);
      ok(`...read for the fixture, ${who} has the plan, its author named and nothing else of him`,
         day.length === 1 && day[0].id === sent.id && day[0].kind === "plan" && day[0].author_name === "C Hendricks"
         && !Object.keys(day[0]).some((key) => /email|phone|author_id|role/i.test(key)), JSON.stringify(day.map((n) => [n.title, n.author_name])));
    }

    // ── The captain's card shows the line; his fixture shows the block above his section ──
    const cap = await open();
    ok("R Pillay (the captain) signs in", await signInAs(cap.page, "pillay@example.invalid"));
    await afterReads(cap.page, 1500);
    // A pupil and a parent hold no user.read; the news read names a live plan's author to its readers all the same (db/103, SG-9).
    ok("his card says Plan from the coach, by name, and the day, after the count of the side", /^Plan from C Hendricks · \w{3}$/.test((await inner(cap.page, "captain-card-plan")).trim())
       && (await orderOf(cap.page)).join().includes("captain-card-side,captain-card-plan"), await inner(cap.page, "captain-card-plan"));
    ok("...the card names no boy and no word of the plan", !/Whitfield|Naidoo|Seven|toss|bus/i.test(await inner(cap.page, "captain-card")));
    const f7 = await floors(cap.page);
    ok(`Home with the line: nothing under 12px (${f7.small.length}), nothing tapped under 44px (${f7.tiny.length})`, f7.small.length === 0 && f7.tiny.length === 0, [...f7.small, ...f7.tiny].slice(0, 4).join(" · "));
    await tid(cap.page, "captain-card-open").click({ timeout: 4000 }).catch(() => {});
    await afterReads(cap.page, 2200);
    const order = await orderOf(cap.page);
    ok("his fixture draws THE PLAN under the team sheet and above his Captain section",
       order.indexOf("fixture-teamsheet") < order.indexOf("plan-block") && order.indexOf("plan-block") < order.indexOf("captain-section") && order.indexOf("plan-block") > -1, order.join());
    const capPlan = await inner(cap.page, "plan-block");
    ok("...the author by name, the time and the whole body; and a Report, which is the post's own", /^THE PLAN · C HENDRICKS · \w{3} \d\d:\d\d/i.test(capPlan) && !/office/i.test(capPlan) && capPlan.includes(PLAN_TEXT.slice(-40)) && await tid(cap.page, "plan-report").count() === 1, capPlan);
    ok("...the Captain section holds no second copy of it", !(await inner(cap.page, "captain-section")).includes("open the bowling"));
    ok("...no reply, no reaction, no Edit anywhere on it", await tid(cap.page, "plan-block").locator("textarea, input, select").count() === 0 && !/>Edit<|reply|seen by/i.test(await tid(cap.page, "plan-block").innerHTML()));
    const f8 = await floors(cap.page);
    ok(`his fixture with the block: nothing under 12px (${f8.small.length}), nothing tapped under 44px (${f8.tiny.length})`, f8.small.length === 0 && f8.tiny.length === 0, [...f8.small, ...f8.tiny].slice(0, 4).join(" · "));

    // ── The Captain tab's row, on the played match ──
    await tid(cap.page, "family-back").click({ timeout: 4000 }).catch(() => {});
    await cap.page.waitForTimeout(500);
    await go(cap.page, "mymatches");
    await tid(cap.page, `played-row-${FIELD}`).click({ timeout: 4000 }).catch(() => {});
    await cap.page.waitForTimeout(2200);
    await pickTab(cap.page, "captain").catch(() => {});
    await afterReads(cap.page, 1500);
    const tabOrder = await orderOf(cap.page);
    ok("the Captain tab has the plan's row after the Board, closed", tabOrder.indexOf("mc-captain-board") > -1 && tabOrder.indexOf("mc-captain-board") < tabOrder.indexOf("mc-captain-plan-row")
       && await tid(cap.page, "mc-captain-plan-row").getAttribute("aria-expanded") === "false" && await tid(cap.page, "mc-captain-plan-body").count() === 0, tabOrder.join());
    ok("...a row of 44px or more, labelled THE PLAN with the author", (await tid(cap.page, "mc-captain-plan-row").boundingBox())?.height >= 43.99 && /^The plan · C Hendricks\s*(Open)?$/i.test((await inner(cap.page, "mc-captain-plan-row")).replace(/\s+/g, " ").trim()), await inner(cap.page, "mc-captain-plan-row"));
    await tid(cap.page, "mc-captain-plan-row").click({ timeout: 4000 }).catch(() => {});
    await cap.page.waitForTimeout(400);
    ok("it opens to the whole body (aria-expanded), as a cut", await tid(cap.page, "mc-captain-plan-row").getAttribute("aria-expanded") === "true"
       && (await inner(cap.page, "mc-captain-plan-body")).includes(FIELD_TEXT));
    ok("...and the whole tab, row open, still says nothing it never says", !NEVER.test(await cap.page.$eval('[data-testid="mc-panel-captain"]', (e) => e.innerText).catch(() => "")));
    const f9 = await floors(cap.page);
    ok(`the tab with the row open: nothing under 12px (${f9.small.length}), nothing tapped under 44px (${f9.tiny.length})`, f9.small.length === 0 && f9.tiny.length === 0, [...f9.small, ...f9.tiny].slice(0, 4).join(" · "));
    ok("no scoping refusals and no page errors in the captain's sitting", cap.refusals.length === 0 && cap.errors.length === 0, cap.refusals[0] ?? cap.errors.join(" | "));
    await cap.ctx.close();

    // ── A team-mate (no honour) reads the same block ──
    const tm = await open();
    ok("a team-mate signs in", await signInAs(tm.page, MATE_EMAIL));
    await afterReads(tm.page, 1200);
    ok("...no card, so no line", await tid(tm.page, "captain-card").count() === 0 && await tid(tm.page, "captain-card-plan").count() === 0);
    await go(tm.page, "mymatches");
    await tid(tm.page, `fixture-row-${DAY}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(tm.page, 2000);
    const tmPlan = await inner(tm.page, "plan-block");
    ok("his fixture screen shows the block: the coach by name, the whole body, and never 'the office'", /^THE PLAN · C HENDRICKS · \w{3} \d\d:\d\d/i.test(tmPlan) && !/office/i.test(tmPlan) && tmPlan.includes(PLAN_TEXT.slice(0, 40)) && tmPlan.includes("07:00."), tmPlan);
    ok("...and no Captain section", await tid(tm.page, "captain-section").count() === 0);
    const f10 = await floors(tm.page);
    ok(`the team-mate's fixture: nothing under 12px (${f10.small.length}), nothing tapped under 44px (${f10.tiny.length})`, f10.small.length === 0 && f10.tiny.length === 0, [...f10.small, ...f10.tiny].slice(0, 4).join(" · "));
    ok("no scoping refusals and no page errors", tm.refusals.length === 0 && tm.errors.length === 0, tm.refusals[0] ?? tm.errors.join(" | "));
    await tm.ctx.close();

    // ── The parent reads it too, and reports it in one tap ──
    const pa = await open();
    ok("a parent signs in", await signInAs(pa.page, "parent@example.invalid"));
    await pa.page.waitForTimeout(1200);
    await pa.page.locator("nav button", { hasText: /^Matches$/ }).first().click({ timeout: 6000 }).catch(() => {});
    await pa.page.waitForTimeout(1500);
    await tid(pa.page, `fixture-row-${DAY}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(pa.page, 2000);
    const paPlan = await inner(pa.page, "plan-block");
    ok("her fixture screen shows the same block, the coach by name", /^THE PLAN · C HENDRICKS · \w{3} \d\d:\d\d/i.test(paPlan) && !/office/i.test(paPlan) && paPlan.includes(PLAN_TEXT.slice(0, 40)), paPlan);
    await tid(pa.page, "plan-report").click({ timeout: 4000 }).catch(() => {});
    await afterReads(pa.page, 1500);
    ok("...she reports it in one tap, and is told where it went", /Reported to the school's safeguarding officer|Reported, but your school has no safeguarding officer/.test(await inner(pa.page, "plan-report-said")), await inner(pa.page, "plan-report-said"));
    ok("no scoping refusals and no page errors", pa.refusals.length === 0 && pa.errors.length === 0, pa.refusals[0] ?? pa.errors.join(" | "));
    await pa.ctx.close();

    // ── A boy on another side sees none ──
    const ot = await open();
    ok("a boy of the 2XI signs in", await signInAs(ot.page, OTHER_EMAIL));
    await afterReads(ot.page, 1200);
    const otHome = await inner(ot.page, "os-main");
    ok("his Home has no plan and no line", !/The plan|Plan from|open the bowling/i.test(otHome) && await tid(ot.page, "plan-block").count() === 0 && await tid(ot.page, "captain-card-plan").count() === 0);
    const otToken = await tokenFor(OTHER_EMAIL);
    const otNews = (await (await fetch(`${API}/api/read/news`, { headers: { authorization: `Bearer ${otToken}` } })).json()).rows ?? [];
    ok("...and the news read hands him no plan, nor any notice of one", !otNews.some((n) => n.kind === "plan") && !otNews.some((n) => /^The plan/.test(n.title)), JSON.stringify(otNews.map((n) => n.title)));
    ok("...nor does it read for the fixture: no row, so no author's name", (await newsOf(otToken, DAY)).length === 0 && (await newsOf(otToken, FIELD)).length === 0);
    const otNotices = (await (await fetch(`${API}/api/read/notifications`, { headers: { authorization: `Bearer ${otToken}` } })).json()).rows ?? [];
    ok("...his notices carry none either", !otNotices.some((n) => n.subject_id === sent.id || n.subject_id === fieldPost.id));
    ok("no scoping refusals and no page errors", ot.refusals.length === 0 && ot.errors.length === 0, ot.refusals[0] ?? ot.errors.join(" | "));
    await ot.ctx.close();

    // ── The coach withdraws ──
    await tid(co.page, "plan-withdraw").click({ timeout: 4000 }).catch(() => {});
    await co.page.waitForTimeout(400);
    ok("Withdraw asks once, and says the side will be told", /Withdraw this plan\? The side will be told it was withdrawn\./.test(await inner(co.page, "plan-withdraw-ask")));
    await tid(co.page, "plan-withdraw-yes").click({ timeout: 4000 }).catch(() => {});
    await afterReads(co.page, 1800);
    ok("...and the block is gone from his own tab, the plan his draft again, to send as it stands",
       await tid(co.page, "plan-block").count() === 0 && await tid(co.page, "plan-draft").count() === 1 && /Withdrawn\. The side has been told\./.test(await inner(co.page, "plan-said"))
       && await tid(co.page, "plan-draft-send").count() === 1 && await co.page.locator("button", { hasText: /^Edit$/ }).count() === 0);
    ok("the row is withdrawn, not deleted: unpublished, and its notice retracted", (await q(`select published_at from news_post where id = $1`, [sent.id]))[0].published_at === null
       && (await q(`select count(*)::int as n from notification where subject_id = $1 and kind = 'notice' and retracted_at is not null`, [sent.id]))[0].n === 1);
    // db/110 (Kameel, 15 Oct): a withdrawn plan is his to change and send again, never to delete.
    ok("the withdrawn plan says it is kept, and offers Send again and Change it, and no Delete",
       /^YOUR WITHDRAWN PLAN/i.test((await inner(co.page, "plan-draft")).trim()) && /cannot be deleted/.test(await inner(co.page, "plan-draft-state"))
       && /^Send again$/.test((await inner(co.page, "plan-draft-send")).trim()) && await tid(co.page, "plan-draft-edit").count() === 1
       && await tid(co.page, "plan-draft-delete").count() === 0, await inner(co.page, "plan-draft"));
    await tid(co.page, "plan-draft-edit").click({ timeout: 4000 }).catch(() => {});
    await co.page.waitForFunction(() => !!document.querySelector('[data-testid="plan-composer"]'), null, { timeout: 5000 }).catch(() => {});
    ok("Change it opens the composer on the plan's own words, to Send again",
       /^CHANGE THE PLAN/i.test((await inner(co.page, "plan-composer")).trim()) && (await co.page.locator("#plan-body").inputValue()) === PLAN_TEXT
       && /^Send again$/.test((await inner(co.page, "plan-send")).trim()) && /^Save changes$/.test((await inner(co.page, "plan-save")).trim()));
    const f11 = await floors(co.page, '[data-testid="plan-composer"]');
    ok(`the composer, changing: nothing under 12px (${f11.small.length}), nothing tapped under 44px (${f11.tiny.length})`, f11.small.length === 0 && f11.tiny.length === 0, [...f11.small, ...f11.tiny].slice(0, 4).join(" · "));
    await tid(co.page, "plan-cancel").click({ timeout: 4000 }).catch(() => {});
    await co.page.waitForTimeout(400);
    ok("...Cancel closes it with nothing changed, focus back on Change it", await tid(co.page, "plan-composer").count() === 0 && await tid(co.page, "plan-draft").count() === 1
       && await co.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "plan-draft-edit"
       && (await q(`select body from news_post where id = $1`, [sent.id]))[0].body === PLAN_TEXT);
    ok("no coach page errors", co.errors.length === 0 && co.refusals.length === 0, co.refusals[0] ?? co.errors.join(" | "));
    await co.ctx.close();
    const wf = await (await fetch(`${API}/api/news/${fieldPost.id}/withdraw`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${coachToken}` }, body: "{}" })).json();
    ok("the played match's plan is withdrawn through the API", wf.published === false, JSON.stringify(wf));

    // ── Gone on the next load, and Notices says it was withdrawn ──
    const gone = await open();
    ok("the captain signs in again", await signInAs(gone.page, "pillay@example.invalid"));
    await afterReads(gone.page, 1500);
    ok("his card has no plan line", await tid(gone.page, "captain-card").count() === 1 && await tid(gone.page, "captain-card-plan").count() === 0);
    ok("...Notices says it was withdrawn", /withdrawn/i.test(await inner(gone.page, "notices-card")), await inner(gone.page, "notices-card"));
    // Slice 17b: his Notices card links to his Notices (the bell's screen), as a parent's does.
    const allN = tid(gone.page, "notices-open");
    const allBox = await allN.first().boundingBox().catch(() => null);
    ok("...'All notices' is on his card, at least 44px tall", await allN.count() === 1 && /all notices/i.test(await inner(gone.page, "notices-open")) && !!allBox && allBox.height >= 43.99, JSON.stringify(allBox));
    await allN.first().click({ timeout: 4000 }).catch(() => {});
    await afterReads(gone.page, 1500);
    ok("...it opens his Notices screen, titled Notices", await tid(gone.page, "notices-card").count() === 0 && await gone.page.getByText("Notices", { exact: true }).first().isVisible().catch(() => false)
       && (await tid(gone.page, "notice-row").count() > 0 || await tid(gone.page, "notifications-mark-all").count() > 0 || await tid(gone.page, "notifications-read-state").count() > 0));
    await go(gone.page, "myhome");
    await afterReads(gone.page, 1200);
    await tid(gone.page, "captain-card-open").click({ timeout: 4000 }).catch(() => {});
    await afterReads(gone.page, 2000);
    ok("...his fixture has no block, and no place held for one", await tid(gone.page, "plan-block").count() === 0 && await tid(gone.page, "captain-section").count() === 1);
    await tid(gone.page, "family-back").click({ timeout: 4000 }).catch(() => {});
    await go(gone.page, "mymatches");
    await tid(gone.page, `played-row-${FIELD}`).click({ timeout: 4000 }).catch(() => {});
    await gone.page.waitForTimeout(2000);
    await pickTab(gone.page, "captain").catch(() => {});
    await afterReads(gone.page, 1200);
    ok("...and the Captain tab has no row", await tid(gone.page, "mc-captain-plan-row").count() === 0 && await tid(gone.page, "mc-captain-board").count() === 1);
    await gone.ctx.close();
    const tm2 = await open();
    await signInAs(tm2.page, MATE_EMAIL);
    await go(tm2.page, "mymatches");
    await tid(tm2.page, `fixture-row-${DAY}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(tm2.page, 1800);
    ok("the team-mate's fixture has no block either", await tid(tm2.page, "fixture-title").count() === 1 && await tid(tm2.page, "plan-block").count() === 0);
    await tm2.ctx.close();

    // ── No notice of a plan names a child ──
    const ids = [sent.id, fieldPost.id];
    const named = await q(`select count(*)::int as n from notification n where n.recipient_id is not null
                            and (n.subject_id = any($1::uuid[]) or n.retracts_id in (select id from notification where subject_id = any($1::uuid[])))`, [ids]);
    ok("no notification row of either plan, or of its withdrawal, carries a recipient_id", named[0].n === 0, named[0].n);

    // ── The 101 newer posts go, with their notices ──
    await q(`delete from notification where subject_kind = 'news' and subject_id = any($1::uuid[])`, [FILLER]);
    await q(`delete from news_post where id = any($1::uuid[])`, [FILLER]);
    ok("the walk's 101 newer posts are gone, and their notices", (await q(`select count(*)::int as n from news_post where id = any($1::uuid[])`, [FILLER]))[0].n === 0
       && (await q(`select count(*)::int as n from notification where subject_id = any($1::uuid[])`, [FILLER]))[0].n === 0);

    // ── RECOGNITION R4: the family's card, before and after the seal (D3, D6, §7) ──
    const fam = await open();
    ok("R4: his parent signs in", await signInAs(fam.page, "parent@example.invalid"));
    await afterReads(fam.page, 1500);
    const before = (await inner(fam.page, "season-milestone")).trim();
    ok("her card: his five-for, in her words, not yet sealed by the scorer",
       /^R Pillay's (first )?(five-for · 5 wickets|hat-trick ·) v Verify R4 XI · not yet sealed by the scorer$/.test(before), before);
    ok("...beside a dashed star", await fam.page.locator('[data-testid="season-milestone-seal"][data-sealed="false"]').count() === 1);
    const famHon = await inner(fam.page, "family-honours");
    ok("her card: his withdrawn half colours, its date, and that the school can say why",
       famHon.includes(`Half colours 2026 · withdrawn ${DMY} · the school can say why`) && !/awarded in error|the walk/i.test(famHon), famHon);
    ok("she has not been told of it on the ball", !/R Pillay's (first )?(five-for|hat-trick)/.test(await inner(fam.page, "notices-card")));
    const fh = await floors(fam.page);
    ok(`her Home: nothing under 12px (${fh.small.length}), nothing tapped under 44px (${fh.tiny.length})`, fh.small.length === 0 && fh.tiny.length === 0, [...fh.small, ...fh.tiny].slice(0, 4).join(" · "));
    ok("no scoping refusals and no page errors", fam.refusals.length === 0 && fam.errors.length === 0, fam.refusals[0] ?? fam.errors.join(" | "));
    await fam.ctx.close();
    // The scorer seals the innings: the figures he read back are the log's.
    // The day the seal stands for is the SA day of this row's server_ts
    // (milestone_seal_at, db/140, through sa_date): read back from the row,
    // not from a clock read when the walk began. A run that started before
    // midnight in Johannesburg seals after it, and the card is right to say
    // the later day (CI, 19 Nov 22:15 UTC: "20 Nov", the walk expected 19).
    const SEALED_ON = (await q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts, kind, payload)
             values ($1, $2, 6, 0, 1, $3, 'r4-walk', 'r4-walk-6', 6, now(), 'innings_end',
                     '{"reason":"declared","confirmed":{"runs":0,"wickets":5,"balls":5}}')
             returning sa_date(server_ts)::text as d`, [R4M, HIL, scorer]))[0].d;
    const sealed = await open();
    await signInAs(sealed.page, "parent@example.invalid");
    await afterReads(sealed.page, 1500);
    const after = (await inner(sealed.page, "season-milestone")).trim();
    ok("sealed: her card says so, and when, in §7's words",
       new RegExp(`^R Pillay's (first )?(five-for · 5 wickets|hat-trick ·) v Verify R4 XI · sealed by the scorer, ${dayMonth(SEALED_ON)}$`).test(after), after);
    ok("...beside the medal", await sealed.page.locator('[data-testid="season-milestone-seal"][data-sealed="true"]').count() === 1);
    ok("...and she is told, now and not before", /R Pillay's (first )?(five-for|hat-trick)/.test(await inner(sealed.page, "notices-card")), await inner(sealed.page, "notices-card"));
    await sealed.ctx.close();
    const toKids = await q(`select count(*)::int as n from notification n join app_user u on u.id = n.recipient_id
                             where n.subject_id = $1 and u.player_id is not null`, [R4M]);
    ok("nothing about it went to a child alone", toKids[0].n === 0, toKids[0].n);
  }
  {
    // GA-I23 B2 (Q8): his parent sees his innings-by-innings line on his own
    // Home, one child at a time, read for him alone; no team-mate's.
    group("B2: his parent sees his season, innings by innings, on his Home");
    const parentTok = await devToken("parent@example.invalid");
    const hers = await readRows(parentTok, `innings_by_season?playerId=${PILLAY}`);
    ok("B2: the read gives his parent his innings", hers.length >= 1, hers.length);
    ok("B2: ...and no team-mate's", (await readRows(parentTok, `innings_by_season?playerId=${WHITFIELD}`)).length === 0);
    const tp = await open();
    ok("B2: his parent signs in", await signInAs(tp.page, "parent@example.invalid"));
    await afterReads(tp.page, 1500);
    await trendChecks(tp.page, "family-trend", hers, "his parent's Home");
    const scope = await inner(tp.page, "family-trend");
    ok("B2: her panel is her child's, by name, and nobody else's", /One player: /.test(scope) && !/Whitfield|Bekker|Naidoo|Cele/.test(scope), scope.slice(0, 200));
    const ft = await floors(tp.page);
    ok(`B2: her Home with the panel: nothing under 12px (${ft.small.length}), nothing tapped under 44px (${ft.tiny.length})`, ft.small.length === 0 && ft.tiny.length === 0, [...ft.small, ...ft.tiny].slice(0, 4).join(" · "));
    ok("B2: no scoping refusals and no page errors", tp.refusals.length === 0 && tp.errors.length === 0, tp.refusals[0] ?? tp.errors.join(" | "));
    await tp.ctx.close();
  }
  {
    // Kameel, 24 Dec 2026: "Parents must be able to see what a child can see" (db/207).
    // One boy, two readers: his Me, and his mother's file on him. A second son
    // (Whitfield, for the walk) has figures of his own that must never be on the first's.
    group("What he sees, his parent sees: skills, bowling load and conduct, on his Me and on her file on him");
    const COACHES = { note: "Verify note: drops his head at the crease", point: "Verify point: bowl fuller to him", why: "Verify why: he hangs back" };
    const [mum] = await q(`select a.id, a.person_id from role_assignment a join assignment_subject s on s.assignment_id = a.id
                            where a.role = 'guardian' and s.player_id = $1 and s.verification_state = 'verified' limit 1`, [PILLAY]);
    const by = scorer;
    const style = (await q(`select bowling_style from player where id = $1`, [PILLAY]))[0].bowling_style;
    const link = (await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at, created_by)
                           values ($1, $2, 'parent', 'verified', '88888888-0000-0000-0000-00000000000c', now(), 'granted', 'popia-2026-01', now(), '88888888-0000-0000-0000-00000000000c') returning id`, [mum.id, WHITFIELD]))[0].id;
    await q(`update player set bowling_style = 'F' where id = $1`, [PILLAY]);
    for (const [who, metric, score] of [[PILLAY, "footwork", 13], [PILLAY, "timing", 11], [PILLAY, "shotSelection", 9], [WHITFIELD, "footwork", 19]])
      await q(`insert into player_skill (player_id, assessed_on, category, metric, score, assessed_by, note) values ($1, sa_today(), 'technical', $2, $3, $4, 'par207 walk')`, [who, metric, score, by]);
    const notes = [];
    // The second stands on evidence, which makes it a coaching point.
    for (const [k, b] of Object.entries(COACHES)) notes.push((await q(`insert into development_note (player_id, school_id, author_id, body, evidence_read, evidence_as_of)
      values ($1, $2, $3, $4, case when $5 then 'skills_history' end, case when $5 then now() end) returning id`, [PILLAY, HIL, by, b, k === "point"]))[0].id);
    const target = (await q(`insert into development_target (player_id, school_id, category, metric, target_score, note_id, set_by, due_on) values ($1, $2, 'technical', 'footwork', 16, $3, $4, sa_today() + 30) returning id`, [PILLAY, HIL, notes[2], by]))[0].id;
    const matters = [];
    for (const [who, body] of [[PILLAY, "Verify matter: late for the bus twice"], [WHITFIELD, "Verify matter: the other son's"]])
      matters.push((await q(`insert into disciplinary_record (player_id, school_id, recorded_by, body) values ($1, $2, $3, $4) returning id`, [who, HIL, by, body]))[0].id);
    const phases = await q(`select id, phase, restricted from injury where player_id = $1 and phase <> 'cleared'`, [PILLAY]);

    const text = async (page, id) => (await inner(page, id)).replace(/\s+/g, " ").trim();
    const skillsOf = async (page, root) => {
      await tid(page, "skills-tab-technical").first().click({ timeout: 8000 }).catch(() => {});
      await openHistories(page);
      await tid(page, "target-line").first().waitFor({ timeout: 8000 }).catch(() => {});
      return page.evaluate((r) => {
        const el = document.querySelector(`[data-testid="${r}"]`);
        return el ? { rows: [...el.querySelectorAll('[data-testid^="history-technical-"]')].map((n) => `${n.getAttribute("data-testid")} ${n.parentElement.innerText.replace(/\s+/g, " ")}`),
          targets: [...el.querySelectorAll('[data-testid="target-line"]')].map((n) => n.innerText), all: el.innerText,
          labels: [...el.querySelectorAll("[aria-label]")].map((n) => n.getAttribute("aria-label")).join(" ") } : null;
      }, root);
    };
    const hisPage = async () => { const o = await open(); await signIn(o.page); await go(o.page, "me"); await openAbout(o.page); await afterReads(o.page, 1500); return o; };
    const herPage = async () => { const o = await open(); await signInAs(o.page, "parent@example.invalid"); await go(o.page, "family"); await afterReads(o.page, 1500); return o; };
    const openRow = async (page, k, who = PILLAY) => { await tid(page, `family-open-${k}-${who}`).click({ timeout: 6000 }).catch(() => {}); await afterReads(page, 1800); };

    const his = await hisPage();
    const hisRatings = await text(his.page, "me-ratings-line"), hidden = await text(his.page, "me-bowling");
    ok("an open injury hides his load on his Me: his status line and nothing else", /^My bowling (Injured|Restricted)( · back [\w ]+)?$/i.test(hidden), hidden);
    const hers = await herPage();
    const asked = [];
    hers.page.on("request", (r) => { if (r.url().includes("/api/read/")) asked.push(new URL(r.url()).pathname.split("/").pop()); });
    ok("her Family screen draws a file for each son", await tid(hers.page, `family-child-${PILLAY}`).count() === 1 && await tid(hers.page, `family-child-${WHITFIELD}`).count() === 1);
    ok("...and has not read a conduct record", hers.reads.length === 0, hers.reads.join(" "));
    await openRow(hers.page, "bowling");
    ok("...and on her file on him, the same words", (await text(hers.page, `bowling-load-${PILLAY}`)) === hidden.replace(/^My bowling /i, "") && await tid(hers.page, "bowling-load-chip").count() === 0, await text(hers.page, `bowling-load-${PILLAY}`));
    ok("...and today's overs were not asked for", !asked.includes("bowler_day"), asked.join());

    await tid(his.page, "me-skills-open").click({ timeout: 6000 }).catch(() => {});
    await afterReads(his.page, 1800);
    const hisSkills = await skillsOf(his.page, "skills-self");
    await openRow(hers.page, "skills");
    const herRatings = await text(hers.page, `child-ratings-line-${PILLAY}`);
    const herSkills = await skillsOf(hers.page, "skills-child");
    ok("her ratings line for him is his own", !!hisRatings && herRatings === hisRatings, `${hisRatings} vs ${herRatings}`);
    ok("every score, with its date, and every target are the ones he sees", hisSkills?.rows.length >= 3 && JSON.stringify(herSkills?.rows) === JSON.stringify(hisSkills.rows)
       && /target 16 · by /.test(herSkills.targets.join()) && JSON.stringify(herSkills.targets) === JSON.stringify(hisSkills.targets), JSON.stringify([hisSkills?.rows, herSkills?.rows]));
    ok("...said of 'his coach', and never 'your coach' or 'you'", /rated by his coach/.test(herSkills?.labels ?? "") && !/\byou(r|rs)?\b/i.test(`${herSkills?.all} ${herSkills?.labels}`), `${herSkills?.all} ${herSkills?.labels}`.match(/.{30}\byou(r|rs)?\b.{20}/i)?.[0]);
    ok("...with no Set target, and no other boy listed", await hers.page.locator('[data-testid^="set-target-"]').count() === 0 && !/Whitfield/.test(herSkills?.all ?? ""));
    await hers.page.locator('[data-testid="skills-child"] [data-testid^="history-dot-"]').first().click({ timeout: 4000 }).catch(() => {});
    const sheet = await text(hers.page, "dot-sheet");
    ok("...and a score opens as 'by his coach', nobody named", /^Rated \d+ on .* by his coach\./.test(sheet), sheet);
    await tid(hers.page, "dot-sheet").getByRole("button", { name: "Close" }).click({ timeout: 4000 }).catch(() => {});
    const never = async (o) => { const all = await o.page.evaluate(() => document.body.innerText); return Object.values(COACHES).filter((b) => all.includes(b)); };
    ok("no note, point or reasoning is anywhere on her page, or his", (await never(hers)).length === 0 && (await never(his)).length === 0);
    ok("...and her page never asks for the notes or the points", !asked.includes("notes") && !asked.includes("coaching_points"), asked.join());

    await openRow(hers.page, "conduct");
    const herMatter = await text(hers.page, `child-conduct-${PILLAY}`);
    ok("his conduct record, on her tap, and only his", /late for the bus twice/.test(herMatter) && !/the other son's/.test(await hers.page.evaluate(() => document.body.innerText))
       && hers.reads.length === 1 && hers.reads[0].includes(PILLAY), `${herMatter} · ${hers.reads.join(" ")}`);
    await his.ctx.close();
    const his2 = await hisPage();
    await tid(his2.page, "me-conduct-show").click({ timeout: 4000 }).catch(() => {});
    await afterReads(his2.page, 1500);
    ok("...in the words he reads", (await text(his2.page, `me-matter-${matters[0]}`)) === (await text(hers.page, `child-matter-${matters[0]}`)) && herMatter.length > 0);
    await his2.ctx.close();
    await openRow(hers.page, "skills", WHITFIELD);
    const other = await tid(hers.page, `family-child-${WHITFIELD}`).innerText().catch(() => "");
    const first = await tid(hers.page, `family-child-${PILLAY}`).innerText().catch(() => "");
    ok("her other son's file opens on his own figures, and neither son is on the other's", /19/.test(other) && !/Pillay|bus twice/.test(other) && !/Whitfield|the other son's/.test(first));

    // His injury closed: the load, on both, the same.
    await q(`update injury set phase = 'cleared', restricted = false where id = any($1)`, [phases.map((p) => p.id)]);
    const his3 = await hisPage(), hers3 = await herPage();
    await tid(his3.page, "bowling-load-today").waitFor({ timeout: 8000 }).catch(() => {});
    await openRow(hers3.page, "bowling");
    await tid(hers3.page, "bowling-load-today").waitFor({ timeout: 8000 }).catch(() => {});
    const chips = [await text(his3.page, "bowling-load-chip"), await text(hers3.page, "bowling-load-chip")];
    ok("his injury closed: the load word and the week's overs, the same on both", /\d+ overs? this week$/.test(chips[0]) && chips[0] === chips[1], chips.join(" vs "));
    const days = [await text(his3.page, "bowling-load-today"), await text(hers3.page, "bowling-load-today")];
    ok("...today against his day limit, 'your' to him and 'his' to her", /^Today: \d+ overs?\. The limit for your age group is \d+ in a day\.$/.test(days[0]) && days[1] === days[0].replace("your", "his"), days.join(" vs "));
    const loads = [await text(his3.page, "me-bowling"), await text(hers3.page, `bowling-load-${PILLAY}`)];
    ok("...the decided sentence once on each, and no ratio, percentage or score", loads.every((l) => l.split("A guide to a conversation, not a diagnosis.").length === 2 && !/%|ratio|risk|score/i.test(l)), loads.join(" | "));
    for (const [w, h] of [[390, 844], [1366, 900]]) {
      await hers3.page.setViewportSize({ width: w, height: h });
      for (const k of ["skills", "conduct", "bowling"]) {
        await openRow(hers3.page, k);
        const f = await floors(hers3.page);
        const wide = await hers3.page.evaluate((id) => { const c = document.querySelector(`[data-testid="family-child-${id}"]`).getBoundingClientRect();
          return [document.documentElement.scrollWidth - window.innerWidth, [...document.querySelectorAll(`[data-testid="skills-child"] > div > div > *`)].filter((n) => n.getBoundingClientRect().right > c.right + 0.5).length]; }, PILLAY);
        ok(`${k} at ${w}: nothing under 12px, nothing tapped under 44px, nothing wider than the card`, f.small.length === 0 && f.tiny.length === 0 && wide[0] <= 0 && wide[1] === 0, [...f.small, ...f.tiny, ...wide].slice(0, 5).join(" · "));
        if (process.env.PAR207_SHOTS) await tid(hers3.page, `family-child-${PILLAY}`).screenshot({ path: `${process.env.PAR207_SHOTS}/${k}-${w}.png` }).catch(() => {});
      }
    }
    ok("no scoping refusals and no page errors", [his, his2, his3, hers, hers3].every((o) => o.refusals.length === 0 && o.errors.length === 0), [his, his2, his3, hers, hers3].flatMap((o) => [...o.refusals, ...o.errors])[0]);
    await his3.ctx.close(); await hers3.ctx.close(); await hers.ctx.close();

    // The walk's rows go, and what it moved goes back.
    for (const p of phases) await q(`update injury set phase = $2, restricted = $3 where id = $1`, [p.id, p.phase, p.restricted]);
    await q(`update player set bowling_style = $2 where id = $1`, [PILLAY, style]);
    await q(`delete from development_target where id = $1`, [target]);
    await q(`delete from development_note where id = any($1)`, [notes]);
    await q(`delete from disciplinary_record where id = any($1)`, [matters]);
    await q(`delete from player_skill where note = 'par207 walk'`);
    await q(`delete from assignment_subject where id = $1`, [link]);
  }
  await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'the walk: withdrawn' where id = $1`, [keptAgain]);
  ok("the walk leaves no live captaincy of his behind", (await q(`select count(*)::int as n from honour where player_id = $1 and withdrawn_at is null`, [PILLAY]))[0].n === 0);
} catch (e) {
  ok(`the pupil walk threw: ${e.message?.slice(0, 200)}`, false);
} finally {
  await browser.close().catch(() => {});
  await owner.end().catch(() => {});
  api.kill("SIGTERM");
  web.close();
}

if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER PUPIL SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
