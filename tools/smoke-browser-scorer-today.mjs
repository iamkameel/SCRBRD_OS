#!/usr/bin/env node
/**
 * The scorer's Today and Matches, as Kameel read them on 17 Dec 2026, signed
 * out (the demonstration) and signed in as a scorer, in a real browser:
 *
 *   A. The demonstration, Matches: "Start scoring" on a sample fixture still
 *      to be played (Hilton 1st XI v Durban High School 1st XI) opens that
 *      fixture at the toss, both sides named, not the practice setup.
 *   B. The demonstration, Today: the heading is the menu's word; a fixture
 *      this phone has scored reads Live with its score and its side in full,
 *      never "Not started" or "To be arranged"; the live sample has its
 *      score, says Live once, and is not under This week again; a fixture to
 *      come says "Not started" once; one "Open the pad"; sentence case; the
 *      start words say what happens plainly; matches saved on an earlier day
 *      are under Unfinished on this phone, a practice match's Discard asks on
 *      the page (no window.confirm) and removes it; the DSO card offers no
 *      link that is not set, and says Raise a concern, SAPS and Childline.
 *   C. Signed in as a scorer, Matches: a fixture whose day has passed is under
 *      Needs an outcome, with what is needed and whose it is, never under
 *      Coming up; a match over with no result reads "To confirm", not
 *      "Result"; Start scoring on a scheduled fixture opens it at the toss.
 *   D. Signed in, Today: the heading, the plain start words.
 *
 * SCORER_TODAY_SHOTS=<dir> takes 390 and 1366 screenshots (deviceScaleFactor 2)
 * of Today and Matches, both ways. SCORER_TODAY_DIST=<dir> serves another build
 * (a build of main, to see the walk fail before the fix).
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-scorer-today.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { inningsStart, batters, bowler, ball, BALL_TYPE } from "@scrbrd/scoring";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { retireMatches } from "./retire-match.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5331);
const API_PORT = port(8831);
const API = `http://127.0.0.1:${API_PORT}`;
const DIST = process.env.SCORER_TODAY_DIST || "apps/web/dist";
const SHOTS = process.env.SCORER_TODAY_SHOTS || null;
const HIL = "11111111-1111-1111-1111-111111111111";
const GROUND = "ffffffff-0000-0000-0000-000000000001";
const DAY = 864e5;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".map": "application/json", ".webmanifest": "application/manifest+json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

refuseUnlessLocal("smoke-browser-scorer-today");
const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-scorer-today-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try {
    const f = join(DIST, url === "/" ? "index.html" : url);
    body = await readFile(f);
    type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch {
    body = await readFile(join(DIST, "index.html"));
    type = "text/html";
  }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
/**
 * The walk's own fixtures, put away: their pad credentials and sessions, then each match through retireMatches
 * (db/200: a match whose pen was claimed keeps its scoring_audit, so it is called off, never left live or
 * scheduled). Nothing is swallowed: whatever cannot be put away fails the walk.
 */
async function retireMade() {
  for (const t of ["pad_resume_credential", "scoring_session"]) {
    await dbq(`delete from ${t} where match_id = any($1::uuid[])`, [made]).catch((e) => { fail++; console.log(`  ✗ teardown: ${t}:`, e.message); });
  }
  for (const p of await retireMatches(dbq, made)) { fail++; console.log("  ✗ teardown:", p); }
  made.length = 0;
}
const browser = await chromium.launch({ ...launchOptions() });
const errors = [];
const made = [];

/** A log of one innings in play, `rs` runs a ball: what the pad saves. */
const logOf = (bat, bowl, rs, at) => [[
  inningsStart({ innings: 0, battingTeam: bat, bowlingTeam: bowl, squad: [], bowlingSquad: [], overs: 20, clientTs: at }),
  batters({ innings: 0, striker: "Home No. 1", nonStriker: "Home No. 2", clientTs: at }),
  bowler({ innings: 0, bowler: "Away No. 11", clientTs: at }),
  ...rs.map((v) => ball({ innings: 0, type: BALL_TYPE.RUN, value: v, clientTs: at })),
], []];

async function open({ demo, width = 390, height = 844 }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  // The demonstration has no server: the API base is this static server, which answers every path with the page.
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(demo ? `http://localhost:${WEB_PORT}` : API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const text = () => page.$eval("body", (el) => el.innerText).catch(() => "");
  const inner = (id) => tid(id).first().innerText({ timeout: 1500 }).catch(() => "");
  const until = async (fn, ms = 10000, step = 250) => { for (let t = 0; t < ms; t += step) { if (await fn()) return true; await page.waitForTimeout(step); } return !!(await fn()); };
  const click = async (re, ms = 4000) => {
    const l = page.locator("button:not([disabled])", { hasText: re }).first();
    if (!(await l.count())) return false;
    try { await l.click({ timeout: ms }); } catch { return false; }
    await page.waitForTimeout(300);
    return true;
  };
  const shot = async (name) => {
    if (!SHOTS) return;
    await mkdir(SHOTS, { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(SHOTS, `${name}-${width}.png`), fullPage: true }).catch((e) => console.log("  (shot failed)", name, e.message));
  };
  const nav = async (word) => {
    // The phone's bar, or the side rail at 1366: the menu's word.
    const b = page.locator("nav button, nav a", { hasText: new RegExp(`^\\s*${word}\\s*$`) }).first();
    await b.click({ timeout: 5000 }).catch(() => {});
    await afterReads(page, 900);
  };
  return { ctx, page, tid, text, inner, until, click, shot, nav };
}

/** IndexedDB writes into the app's own stores, as the pad leaves them. */
const putAll = (page, rows) => page.evaluate((rows) => Promise.all(rows.map(([name, store, key, value]) => new Promise((done) => {
  const req = indexedDB.open(name, 1);
  req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store); };
  req.onerror = () => done(null);
  req.onsuccess = () => { const db = req.result; const t = db.transaction(store, "readwrite"); t.objectStore(store).put(value, key); t.oncomplete = () => { db.close(); done(null); }; };
}))), rows);
const keysOf = (page) => page.evaluate(() => new Promise((done) => {
  const req = indexedDB.open("scrbrd", 1);
  req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("kv")) req.result.createObjectStore("kv"); };
  req.onerror = () => done(null);
  req.onsuccess = () => { const db = req.result; const g = db.transaction("kv", "readonly").objectStore("kv").getAllKeys(); g.onsuccess = () => { db.close(); done(g.result); }; };
}));

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  for (const width of [390, 1366]) {
    const wide = width > 900;
    const at = `${width}`;
    // ── A and B: the demonstration ──
    const P = await open({ demo: true, width, height: wide ? 900 : 844 });
    const { page, tid, text, inner, until, click, shot, nav } = P;
    const dialogs = [];
    page.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
    const now = Date.now();
    await putAll(page, [
      // A fixture this phone scored today, 7 for 0 off 3 balls, saved with its sides' full names, its server not asked.
      ["scrbrd", "kv", "match:walk-fx-today", { matchId: "walk-fx-today", savedAt: now - 60e3, curIn: 0, events: logOf("U16B", "Kearsney College", [1, 4, 2], now),
        cfg: { matchId: "walk-fx-today", team1: "U16B", team2: "Kearsney College", overs: 20, live: true, homeLabel: "Hilton College U16B",
               startsAt: new Date(now + 3 * DAY).toISOString(), format: "T20" } }],
      // A practice match saved six days ago, and one twenty days ago: not today's.
      ["scrbrd", "kv", "practice:meta:practice-walk-old", { id: "practice-walk-old", teams: [{ display_name: "Old Practice A" }, { display_name: "Old Practice B" }], match: { overs: 10 }, updatedAt: now - 6 * DAY }],
      ["scrbrd", "kv", "practice:log:practice-walk-old", { matchId: "practice-walk-old", savedAt: now - 6 * DAY, curIn: 0, events: logOf("Old Practice A", "Old Practice B", [1, 1], now - 6 * DAY) }],
      ["scrbrd", "kv", "practice:meta:practice-walk-aged", { id: "practice-walk-aged", teams: [{ display_name: "Aged Practice A" }, { display_name: "Aged Practice B" }], match: { overs: 10 }, updatedAt: now - 20 * DAY }],
      ["scrbrd", "kv", "practice:log:practice-walk-aged", { matchId: "practice-walk-aged", savedAt: now - 20 * DAY, curIn: 0, events: logOf("Aged Practice A", "Aged Practice B", [0, 6], now - 20 * DAY) }],
      // And one from today.
      ["scrbrd", "kv", "practice:meta:practice-walk-new", { id: "practice-walk-new", teams: [{ display_name: "New Practice A" }, { display_name: "New Practice B" }], match: { overs: 10 }, updatedAt: now - 30e3 }],
      ["scrbrd", "kv", "practice:log:practice-walk-new", { matchId: "practice-walk-new", savedAt: now - 30e3, curIn: 0, events: logOf("New Practice A", "New Practice B", [2], now) }],
    ]);
    // The demonstration's sign-in has no scorer; its role list does (as smoke-a11y does it).
    await click(/Get Started|Log In/, 5000);
    await click(/Head Coach/, 4000);
    await click(/^Sign In$/, 5000);
    await page.waitForSelector('[data-testid="header-account"]', { timeout: 8000 }).catch(() => {});
    if (wide && (await tid("topbar-role").count())) await tid("topbar-role").first().click({ timeout: 3000 }).catch(() => {});
    else await tid("header-account").first().click({ timeout: 4000 }).catch(() => {});
    await tid("role-option-scorer").first().click({ timeout: 4000 }).catch(() => {});
    group(`B. The demonstration, Today, at ${at}`);
    ok(`${at}: the scorer lands on Today`, await until(async () => (await tid("scorer-home").count()) === 1), (await text()).slice(0, 200));
    await afterReads(page, 1500);
    await until(async () => (await tid("resume-walk-fx-today").count()) === 1, 6000);
    await shot("demo-today");
    // 13
    ok(`${at}: 13. the heading is the menu's word, Today, not Scoring`,
       /^\s*Today\s*$/.test(await page.locator('[data-testid="scorer-home"] h1').first().innerText().catch(() => "")),
       await page.locator('[data-testid="scorer-home"] h1').first().innerText().catch(() => ""));
    ok(`${at}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
       await page.evaluate(() => `${document.documentElement.scrollWidth} > ${window.innerWidth}`));
    // 4
    const fx = await inner("resume-walk-fx-today");
    ok(`${at}: 4. a fixture this phone scored reads Live, from its log`, (await inner("resume-walk-fx-today-state")).trim().toLowerCase() === "live", await inner("resume-walk-fx-today-state"));
    ok(`${at}: 4. ...never Not started or To be arranged`, !/Not started|To be arranged/i.test(fx), fx);
    ok(`${at}: 4. ...its score from the log, and its side in full`, /7\/0/.test(fx) && /Hilton College U16B/.test(fx), fx);
    // 7
    const nowCard = await inner("scorer-resume");
    ok(`${at}: 7. today's practice match stays in Now`, (await tid("resume-practice-walk-new").count()) === 1 && /New Practice A/.test(nowCard), nowCard.slice(0, 300));
    ok(`${at}: 7. matches saved on an earlier day are not in Now`, !/Old Practice A|Aged Practice A/.test(nowCard), nowCard.slice(0, 300));
    const unf = await inner("scorer-unfinished");
    ok(`${at}: 7. ...they are under Unfinished on this phone, with Resume and Discard`, /Unfinished on this phone/i.test(unf) && /Old Practice A/.test(unf) && /Aged Practice A/.test(unf)
       && (await tid("resume-practice-walk-old-open").count()) === 1 && (await tid("resume-practice-walk-old-discard").count()) === 1,
       `${await tid("resume-practice-walk-old-open").count()} ${await tid("resume-practice-walk-old-discard").count()} ${unf.slice(0, 120)}`);
    // 5, 6, 8
    const live = await inner("now-live-m3");
    ok(`${at}: 5. the live sample shows its score, as Matches does`, /142\/3/.test(live), live);
    ok(`${at}: 6. ...and says Live once`, (live.match(/\blive\b/gi) ?? []).length === 1, live);
    ok(`${at}: 8. ...and is not under This week again`, (await tid("fixture-m3").count()) === 0 && (await tid("now-live-m3").count()) === 1);
    // 9
    // The demonstration scorer's side's fixture still to come, with no time: its sentence says "Not started".
    await until(async () => (await tid("fixture-m5").count()) === 1, 8000);
    const m4 = await inner("fixture-m5");
    ok(`${at}: 9. a fixture to come says Not started once`, (m4.match(/Not started/g) ?? []).length === 1, m4);
    // 10, 11
    const openPads = await page.locator('[data-testid="scorer-home"] button', { hasText: /^\s*Open the pad\s*$/ }).count();
    ok(`${at}: 10. one Open the pad on the page`, openPads <= 1, openPads);
    ok(`${at}: 10. sentence case: Start practice match`, (await inner("scorer-start-pilot")).trim() === "Start practice match", await inner("scorer-start-pilot"));
    const note = await inner("scorer-start-note");
    ok(`${at}: 11. what happens, plainly, not a fault`, /A practice match stays on this phone and isn't sent or counted\./.test(note) && !/could not be asked|not switched on/.test(note), note);
    // 12
    const dso = await inner("dso-card");
    ok(`${at}: 12. the DSO card offers no link that is not set`, (await tid("dso-card-anonymous-unset").count()) === 0 && !/has not been set/.test(dso) && !/Guardian/.test(dso), dso);
    ok(`${at}: 12. ...and says Raise a concern, SAPS 10111 and Childline 116`, (await tid("dso-card-raise").count()) === 1 && /10111/.test(dso) && /116/.test(dso), dso);
    // 7, Discard asks first, on the page
    if (!wide) {
      await tid("resume-practice-walk-old-discard").first().click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(300);
      ok(`${at}: 7. Discard asks first, on the page`, (await tid("resume-practice-walk-old-confirm").count()) === 1 && dialogs.length === 0, dialogs.join(" | "));
      ok(`${at}: 7. ...and the keyboard is on its answer`, await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "resume-practice-walk-old-discard-yes");
      await tid("resume-practice-walk-old-discard-no").first().click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(300);
      ok(`${at}: 7. Keep it keeps it`, (await tid("resume-practice-walk-old").count()) === 1 && (await keysOf(page) ?? []).includes("practice:log:practice-walk-old"));
      await tid("resume-practice-walk-old-discard").first().click({ timeout: 4000 }).catch(() => {});
      await tid("resume-practice-walk-old-discard-yes").first().click({ timeout: 4000 }).catch(() => {});
      const gone = await until(async () => (await tid("resume-practice-walk-old").count()) === 0);
      const left = ((await keysOf(page)) ?? []).filter((k) => String(k).includes("practice-walk-old"));
      const said = await inner("scorer-discard-said");
      ok(`${at}: 7. Discard removes it from this phone, and says so`, gone && left.length === 0 && /Discarded/.test(said), `${gone} [${left}] [${said}]`);
      ok(`${at}: 7. ...no browser dialog at any point`, dialogs.length === 0, dialogs.join(" | "));
      ok(`${at}: 7. ...the other is still there`, (await tid("resume-practice-walk-aged").count()) === 1);
    }

    group(`A. The demonstration, Matches, at ${at}`);
    await nav("Matches");
    ok(`${at}: Matches`, await until(async () => (await tid("mc-list").count()) === 1), (await text()).slice(0, 200));
    await shot("demo-matches");
    ok(`${at}: 1. the sample still to be played offers Start scoring`, /Start scoring/.test(await inner("mc-score-m5")), await inner("mc-score-m5"));
    await tid("mc-score-m5").first().click({ timeout: 4000 }).catch(() => {});
    ok(`${at}: 1. Start scoring opens that fixture at the toss`, await until(async () => (await tid("toss-sheet").count()) === 1, 10000), (await text()).slice(0, 300));
    const pad = await text();
    ok(`${at}: 1. ...both sides named, not the practice setup`, /Hilton 1st XI/.test(pad) && /Durban High School 1st XI/.test(pad)
       && !/Demonstration match/.test(pad) && (await tid("practice-entry").count()) === 0, pad.slice(0, 300));
    await shot("demo-toss");
    await P.ctx.close();

    // ── C and D: signed in as the pilot's scorer ──
    const ids = {};
    ids.past = (await dbq(`insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
      values ($1, '1XI', 'Today Walk Past XI', $2, date_trunc('day', now() at time zone 'Africa/Johannesburg') - interval '8 days' + interval '14 hours', 'T20', 20, 'scheduled')
      returning id`, [HIL, GROUND]))[0].id;
    ids.half = (await dbq(`insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
      values ($1, '1XI', 'Today Walk Half XI', $2, date_trunc('day', now() at time zone 'Africa/Johannesburg') - interval '90 days' + interval '14 hours', 'T20', 20, 'live')
      returning id`, [HIL, GROUND]))[0].id;
    ids.future = (await dbq(`insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
      values ($1, '1XI', 'Today Walk Future XI', $2, now() + interval '2 days', 'T20', 20, 'scheduled') returning id`, [HIL, GROUND]))[0].id;
    // Within the half hour: its pad is open (db/253).
    ids.soon = (await dbq(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
      values ($1, '1XI', 'Today Walk Soon XI', now() + interval '25 minutes', 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
    ids.over = (await dbq(`insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
      values ($1, '1XI', 'Today Walk Unconfirmed XI', $2, now() - interval '40 days', 'T20', 20, 'complete') returning id`, [HIL, GROUND]))[0].id;
    made.push(...Object.values(ids));
    await dbq(`update pilot.switch set enabled = false`);

    const S = await open({ demo: false, width, height: wide ? 900 : 844 });
    group(`C. Signed in as a scorer, Matches, at ${at}`);
    await S.click(/Get Started|Log In/, 5000);
    await S.click(/Scorer/, 4000);
    await S.click(/^Sign In$/, 5000);
    ok(`${at}: he lands on Today`, await S.until(async () => (await S.tid("scorer-home").count()) === 1));
    await afterReads(S.page, 1500);
    await S.shot("signed-in-today");
    group(`D. Signed in, Today, at ${at}`);
    ok(`${at}: 13. the heading is Today`, /^\s*Today\s*$/.test(await S.page.locator('[data-testid="scorer-home"] h1').first().innerText().catch(() => "")));
    const sn = await S.inner("scorer-start-note");
    ok(`${at}: 11. Pilot Matches off: what happens, plainly`, /A practice match stays on this phone and isn't sent or counted\./.test(sn) && !/not switched on/.test(sn), sn);
    const fut = await S.inner(`fixture-${ids.future}`);
    ok(`${at}: 9. a fixture to come does not say Not started twice`, fut.length > 0 && (fut.match(/Not started/g) ?? []).length <= 1, fut);

    // SCRBRD asks: one row for each old one he may score, and the pad asks before it opens on it.
    const old = await S.inner("scorer-past");
    ok(`${at}: Today asks him about the old ones, the latest first`, /No score was kept · .*Today Walk Past XI[\s\S]*Not finished · .*Today Walk Half XI/.test(old), old);
    await S.tid(`scorer-past-${ids.half}`).first().click({ timeout: 4000 }).catch(() => {});
    ok(`${at}: ...Finish it asks first: the day, and a practice match beside it`, await S.until(async () => (await S.tid("old-match-ask").count()) === 1)
       && /This match was on \w+ \d+ \w+( \d{4})?\. Score it anyway\?/.test(await S.inner("old-match-ask")) && /Score a practice match/.test(await S.inner("old-match-ask")), await S.inner("old-match-ask"));
    await S.shot("old-match-asked");
    await S.page.keyboard.press("Escape");
    ok(`${at}: ...and closing it opens nothing`, await S.until(async () => (await S.tid("old-match-ask").count()) === 0) && (await S.tid("pad-titlebar").count()) === 0 && (await S.tid("scorer-home").count()) === 1);
    await S.tid(`scorer-past-${ids.past}`).first().click({ timeout: 4000 }).catch(() => {});
    await S.tid("old-match-practice").first().click({ timeout: 4000 }).catch(() => {});
    ok(`${at}: ...Score a practice match opens the pad's practice start`, await S.until(async () => (await S.tid("start-practice").count()) === 1, 10000), (await S.text()).slice(0, 200));
    await S.tid("exit-scorer").first().click({ timeout: 4000 }).catch(() => {});
    await S.until(async () => (await S.tid("scorer-home").count()) === 1);
    await afterReads(S.page, 800);
    await S.tid(`scorer-past-${ids.past}`).first().click({ timeout: 4000 }).catch(() => {});
    await S.tid("old-match-score").first().click({ timeout: 4000 }).catch(() => {});
    ok(`${at}: ...Score it anyway opens that fixture at the toss`, await S.until(async () => (await S.tid("toss-sheet").count()) === 1, 10000) && /Today Walk Past XI/.test(await S.text()), (await S.text()).slice(0, 300));
    await S.page.keyboard.press("Escape");
    await S.tid("exit-scorer").first().click({ timeout: 4000 }).catch(() => {});
    await S.until(async () => (await S.tid("scorer-home").count()) === 1);

    await S.nav("Matches");
    ok(`${at}: Matches`, await S.until(async () => (await S.tid("mc-list").count()) === 1), (await S.text()).slice(0, 200));
    await afterReads(S.page, 1500);
    await S.shot("signed-in-matches");
    const sec = async (k) => S.page.locator(`[data-testid="mc-section-${k}"] [data-testid="match-card-${ids.past}"]`).count();
    ok(`${at}: 2. a fixture whose day has passed is not under Coming up`, (await sec("coming")) === 0, await S.inner("mc-section-coming"));
    // Kameel, 26 Dec 2026: old is completed, whatever the record says, and the card says what became of it.
    ok(`${at}: 2. ...it is under Completed, in words, and is not offered to score from the list`,
       (await sec("results")) === 1 && /No score was kept/i.test(await S.inner(`match-card-${ids.past}`)) && (await S.tid(`mc-score-${ids.past}`).count()) === 0, await S.inner(`match-card-${ids.past}`));
    ok(`${at}: 2. ...one scored and never closed too: Not finished, never Live`,
       /Not finished/i.test(await S.inner(`match-card-${ids.half}`)) && !/\bLive\b/i.test(await S.inner(`match-card-${ids.half}`)) && (await S.page.locator(`[data-testid="mc-section-live"] [data-testid="match-card-${ids.half}"]`).count()) === 0, await S.inner(`match-card-${ids.half}`));
    const overState = await S.page.locator(`[data-testid="match-card-${ids.over}"] [data-part="state"]`).first().innerText().catch(() => "");
    ok(`${at}: 3. a match over with no result is not labelled Result: To confirm`, /^\s*To confirm\s*$/i.test(overState), overState);
    ok(`${at}: 1. a fixture two days off has no way in, and says when its pad opens`, (await S.tid(`mc-score-${ids.future}`).count()) === 0
       && /^Opens (tomorrow|on \w+) at \d\d:\d\d$/.test(await S.inner(`mc-score-${ids.future}-opens`)), await S.inner(`mc-score-${ids.future}-opens`));
    await S.tid(`mc-score-${ids.soon}`).first().click({ timeout: 4000 }).catch(() => {});
    ok(`${at}: 1. signed in, Start scoring on a scheduled fixture opens it at the toss`, await S.until(async () => (await S.tid("toss-sheet").count()) === 1, 10000), (await S.text()).slice(0, 300));
    ok(`${at}: 1. ...for that fixture`, /Today Walk Future XI/.test(await S.text()), (await S.text()).slice(0, 300));
    await S.ctx.close();

    // ── E: the director puts one right, from the row that asks him ──
    const R = await open({ demo: false, width, height: wide ? 900 : 844 });
    group(`E. The director, asked about an old match, at ${at}`);
    await R.click(/Get Started|Log In/, 5000);
    await R.click(/Director of Sport/, 4000);
    await R.click(/^Sign In$/, 5000);
    await R.until(async () => (await R.tid("nav").count()) > 0 || (await R.text()).length > 200);
    await afterReads(R.page, 2500);
    await R.tid("home-dashboard-section-readiness").first().click({ timeout: 6000 }).catch(() => {});
    ok(`${at}: To resolve has the row`, await R.until(async () => /No score was kept · .*Today Walk Past XI/.test(await R.inner("queue-past")), 10000), await R.inner("queue-past"));
    await R.shot("to-resolve-old");
    await R.tid("queue-past").locator("li", { hasText: "Today Walk Past XI" }).locator("button").first().click({ timeout: 4000 }).catch(() => {});
    ok(`${at}: ...one tap to the match, which says what to do`, await R.until(async () => /This match was on .*Nothing was scored on SCRBRD/.test(await R.inner("past-match")), 10000), await R.inner("past-match"));
    await R.tid("fixture-reschedule-open").first().click({ timeout: 4000 }).catch(() => {});
    await R.tid("fixture-call-off").first().click({ timeout: 4000 }).catch(() => {});
    await R.shot("call-off-old");
    await R.tid("fixture-status-confirm").first().click({ timeout: 4000 }).catch(() => {});
    ok(`${at}: ...called off, on the record`, await R.until(async () => (await dbq(`select status from match where id = $1`, [ids.past]))[0].status === "abandoned", 8000), await R.inner("fixture-reschedule"));
    ok(`${at}: ...and the match asks no more`, await R.until(async () => (await R.tid("past-match").count()) === 0));
    await R.ctx.close();
    // This width's fixtures go before the next width's are written (one ground, one time).
    await retireMade();
  }
  ok("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e?.stack ?? e);
} finally {
  await retireMade();
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  api.kill();
  web.close();
}
console.log(`\n${"─".repeat(52)}\nSCORER TODAY: ${pass} passed, ${fail} failed`);
if (fail && apiErr.length) console.log(apiErr.join("").slice(-800));
process.exit(fail ? 1 : 0);
