/**
 * A scorer who confirmed the toss wrong, or started the next innings too soon,
 * puts it right where he stands (Kameel, 25 Dec 2026; db/227), at 390 wide, on a
 * real fixture attached to the server: from the openers' sheet, after a reload,
 * and with the phone in flight mode; and the toss again in the three-step pad
 * and in full capture. Also: the start of the 2nd innings taken back in those
 * two; what the coach's Match Centre and the public match page say between
 * the toss taken back and answered again; and the pen handed to a second
 * phone in that same gap. The same key in a Pilot Match, in all three ways of
 * scoring, with signal and without, after the app was closed, and on a second
 * phone; in the demonstration match; and in /app/demo.
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { fromRow, standing } from "@scrbrd/scoring";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";
import { pilotOff, pilotOn, recordOn, startPilot } from "./pilot-walk.mjs";
import { msIn, padOpensOn, sqlAgo } from "./walk-fixture.mjs";

// The pad opens 30 minutes before the match (db/253), and the seed's are days ahead.
await padOpensOn("77777777-0000-0000-0000-000000000002", "77777777-0000-0000-0000-000000000003");

const WEB_PORT = port(5298);
const API_PORT = port(8798);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DEBUG = !!process.env.BROWSER_TOSS_DEBUG;
const HIL = "11111111-1111-1111-1111-111111111111";
const MICHAELHOUSE = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse: no toss, nothing scored
const KEARSNEY = "77777777-0000-0000-0000-000000000003";       // U16B v Kearsney College: the same
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}`, PUBLIC_PAGES: "on",
         PUBLIC_PSEUDONYM_SECRET: "walk-not-a-key-walk-not-a-key-walk-not-a-key", PUBLIC_TRUST_PROXY_HOPS: "1",
         SERVE_CLIENT: "apps/web/dist" },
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

// It turns the Pilot Match's switch on: only ever in a database on this machine.
refuseUnlessLocal("smoke-browser-opening-back");
const pool = new pg.Pool({ connectionString: DB });
const dbq = async (text, params) => (await pool.query(text, params)).rows;

/** Every event the server holds for a match, as the fold reads them. */
const serverEvents = async (match) =>
  (await dbq(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [match])).map(fromRow);
const browser = await chromium.launch({ ...launchOptions() });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
await offline(ctx);
const page = await ctx.newPage();
const errors = [];
const watch = (p, who = "") => {
  watchReads(p);
  p.on("pageerror", (e) => errors.push(`${who}pageerror: ${e.message}`));
  p.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource/.test(t)) errors.push(`${who}console.error: ${t}`);
  });
};
watch(page);

const text = () => page.$eval("body", (el) => el.innerText);
const click = async (re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
const tid = (id) => page.locator(`[data-testid="${id}"]`);
const tap = async (id, ms = 4000) => { await tid(id).first().click({ timeout: ms }); await page.waitForTimeout(350); };

/** Open a fixture's scorer from the Match Centre, by the opponent's name. */
async function openFixture(opponent, p = page) {
  await p.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(p, 1200);
  const opened = await p.evaluate((name) => {
    const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
    for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
      let card = b;
      while (card.parentElement && card.getAttribute("role") !== "listitem" && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
      if (new RegExp(name, "i").test(card.textContent || "")) { b.click(); return true; }
    }
    return false;
  }, opponent);
  // The roster and the toss are read, the match claimed, the log offered.
  await afterReads(p, 4000);
  return opened;
}
async function exitScorer() {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await page.locator("button.os-exit-scorer").first().click({ timeout: 4000 });
  await page.waitForTimeout(800);
}

async function signIn() {
  await click(/Get Started|Log In|Sign in to SCRBRD|^Sign in$/i, 5000);
  await page.waitForTimeout(600);
  await click(/Scorer/, 4000);
  await click(/^Sign In$/, 5000);
  await afterReads(page, 2200);
}

const M = MICHAELHOUSE;
/** Before a ball the pad's menu holds the opening's undo (its one Undo names the last choice); on the openers' sheet it is a key. */
const inMenu = async (id) => { if (await tid(id).count() || await page.locator('[role="dialog"]').count() || !(await tid("pad-menu").count())) return; if (!(await tid("pad-menu-panel").count())) { await tid("pad-menu").first().click({ timeout: 4000 }); await page.waitForTimeout(250); } };
const shut = async () => { if (await tid("pad-menu-panel").count()) { await tid("pad-menu").first().click({ timeout: 4000 }); await page.waitForTimeout(200); } };
const says = (id) => tid(id).first().innerText().catch(() => "");
const checked = async (id) => (await tid(id).first().getAttribute("aria-checked").catch(() => null)) === "true";
const settle = () => page.waitForTimeout(2500);
const answer = async (won, chose) => { if (await tid("toss-anyway").count()) await tap("toss-anyway");   // not today: said yes to first
  await tap(`toss-won-${won}`); await tap(`toss-decision-${chose}`); await tap("toss-confirm"); await page.waitForTimeout(900); };
const stands = async () => standing(await serverEvents(M)).map(({ ev }) => ev);
const tossOf = async () => (await dbq(`select won_by || ' ' || decision as t from match_toss where match_id = $1`, [M])).map((r) => r.t).join(" + ");
/** Name the next player: typed where the list allows it, else the first name still offered. */
const choose = async (name) => {
  const box = page.locator('[role="dialog"] input[aria-label="Player name"], [role="dialog"] input[aria-label="Bowler name"]').first();
  if (await box.count()) { await box.fill(name); await box.press("Enter"); }
  else { console.log("  (list)", (await page.locator('[role="dialog"]').innerText()).slice(0, 600)); }
  await page.waitForTimeout(600);
};

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });

  const login = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "registrar@example.invalid", deviceId: "opening-back-office" }) })).json();
  /** A fixture of the home side's for today, made by the office through its route. */
  const fixture = async (opponent) => {
    await fetch(`${API}/api/fixtures`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${login.token}` },
      body: JSON.stringify({ schoolId: HIL, teamCode: "1XI", opponent, startsAt: new Date(msIn(5 * 60e3)).toISOString(), overs: 1, format: "T20" }) });
    return (await dbq(`select id from match where school_id = $1 and opponent = $2`, [HIL, opponent]))[0].id;
  };
  await fixture("Harrowdene College"); await fixture("Stillwater High");
  const SHOWN = await fixture("Elmsworth Academy");
  await fixture("Quarrymead College");
  const director = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "sarah@example.invalid", deviceId: "opening-back-director" }) })).json()).token;
  await fetch(`${API}/api/matches/${SHOWN}/publication`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${director}` },
    body: JSON.stringify({ side: "home", published: true }) });

  group("Signing in");
  await signIn();
  ok("a seeded scorer gets in", (await page.locator('[data-testid="os-main"]').count()) > 0);
  ok("neither fixture has a toss or a ball yet",
     (await dbq(`select 1 from match_toss where match_id = any($1)`, [[MICHAELHOUSE, KEARSNEY]])).length === 0
     && (await dbq(`select 1 from ball_event where match_id = any($1)`, [[MICHAELHOUSE, KEARSNEY]])).length === 0);

  group("A. The toss confirmed wrong, put right on the openers' sheet");
  await dbq(`update match set overs = 1 where id = $1`, [M]);
  ok("the pad opens on the toss", await openFixture("Michaelhouse") && await tid("toss-sheet").count() > 0);
  await answer("home", "bat");
  ok("the openers' sheet names what can go", /Undo: the toss/.test(await says("opening-back")), await text());
  ok("...in reach, 44px", (await tid("opening-back").boundingBox())?.height >= 43.99);
  await tap("opening-back");
  ok("it is read back once", /Undo: the toss\?/.test(await text()) && /asked again, with your answer in it/.test(await says("opening-back-goes")));
  await tap("opening-back-cancel");
  ok("Keep it goes back to the openers", await tid("opening-back").count() > 0 && !(await tid("opening-back-sheet").count()));
  await tap("opening-back"); await tap("opening-back-confirm"); await settle();
  ok("the toss again, his answer in it", await checked("toss-won-home") && await checked("toss-decision-bat"));
  ok("the server has no innings, and one toss", (await stands()).length === 0 && await tossOf() === "home bat");

  group("B. The pad closed before it is answered: it asks the toss again");
  await page.reload({ waitUntil: "networkidle" }); await afterReads(page, 2500);
  if (!(await tid("toss-sheet").count())) await openFixture("Michaelhouse");
  ok("the toss, his answer in it", await checked("toss-won-home") && await checked("toss-decision-bat"), await text());
  await answer("away", "bat"); await settle();
  ok("the server has the new toss, once, and the other side in", await tossOf() === "away bat" && (await stands()).map((e) => e.battingTeam).join() === "Michaelhouse", JSON.stringify([await tossOf(), await stands()]));

  group("C. The openers and the bowler chosen, then taken back with no signal");
  await choose("One"); await choose("Two"); await choose("Three"); await settle();
  await inMenu("opening-back");
  ok("the pad has the key too, before a ball", /Undo: the toss/.test(await says("opening-back")), await text());
  const n0 = (await serverEvents(M)).length;
  await ctx.setOffline(true);
  await tap("opening-back");
  ok("it says who goes with it", /One/.test(await says("opening-back-goes")) && /Two/.test(await says("opening-back-goes")), await says("opening-back-goes"));
  await tap("opening-back-confirm");
  ok("the answer given last is in it", await checked("toss-won-away"));
  await answer("away", "bowl");
  await choose("Four"); await choose("Five"); await choose("Six");
  await page.locator('[data-testid="run-4"]').first().click({ timeout: 6000 }); await page.waitForTimeout(500);
  await inMenu("opening-back");
  ok("a ball in it: no key", await tid("pad-menu-panel").count() === 1 && !(await tid("opening-back").count()));
  await shut();
  ok("nothing has reached the server", (await serverEvents(M)).length === n0);
  await ctx.setOffline(false); await page.waitForTimeout(6000);
  const log = await serverEvents(M), kinds = log.slice(n0).map((e) => e.kind).join(" ");
  ok("with signal: the undos, then the toss, then the new innings", /^(void ){4}innings_start batters batters bowler ball$/.test(kinds) && await tossOf() === "away bowl", `${kinds} · ${await tossOf()} · ${await text()}`);
  ok("nothing was lost: every start is in the log", log.filter((e) => e.kind === "innings_start").length === 3);
  ok("one innings in the live score", JSON.stringify(await dbq(`select innings, runs::int from match_live_score where match_id = $1`, [M])) === '[{"innings":0,"runs":4}]');
  ok("and the match is live", (await dbq(`select status from match where id = $1`, [M]))[0].status === "live");

  group("D. The 2nd innings started too soon, taken back to the break, and the last one opened");
  for (let i = 0; i < 5; i++) { await page.locator('[data-testid="key-dot"], [data-testid="run-dot"]').first().click({ timeout: 6000 }); await page.waitForTimeout(500); }
  await click(/That is right/); await settle();
  await click(/Start (the )?(chase|2nd innings)/i); await settle();
  ok("the openers' sheet names it", /Undo: starting the 2nd innings/.test(await says("opening-back")), await text());
  await choose("Seven");
  await tap("opening-back"); await tap("opening-back-confirm"); await settle();
  ok("the break again, with its own Undo", await tid("take-back-close").count() > 0, await text());
  // Two undos, two sends: the second goes when the first has been answered.
  const from = Date.now(), back = async () => (await stands()).every((e) => (e.innings ?? 0) === 0);
  while (!(await back()) && Date.now() - from < 12000) await page.waitForTimeout(250);
  ok("the server is back at the first innings", await back());
  if (DEBUG) console.log(`  (after ${Date.now() - from} ms)`);
  await tap("take-back-close"); await settle();
  ok("the innings is open again, its review up", (await stands()).at(-1)?.kind === "ball" && /That is right/.test(await text()), await text());
  await click(/That is right/); await click(/Start (the )?(chase|2nd innings)/i);
  await choose("Seven"); await choose("Eight"); await choose("Nine");
  await page.locator('[data-testid="run-1"]').first().click({ timeout: 6000 }); await settle();
  ok("and the chase is scored", JSON.stringify(await dbq(`select innings, runs::int from match_live_score where match_id = $1 order by 1`, [M])) === '[{"innings":0,"runs":4},{"innings":1,"runs":1}]');

  group("E. The same two take-backs in the three-step pad and in full capture");
  await exitScorer();
  // The reload in B left him signed out behind the open pad: he signs in again, as he would.
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  await signIn();
  const menu = async (id) => { await tap("pad-menu"); await tap(id); if (await tid("pad-menu-panel").count()) await tap("pad-menu"); };
  for (const [mode, opp, drawn] of [["three", "Harrowdene College", () => tid("pad-shots").count()],
                                    ["full", "Stillwater High", () => page.locator(".pro-score-grid").count()]]) {
    ok(`${mode}: the fixture opens on the toss`, await openFixture(opp) && await tid("toss-sheet").count() > 0, await text());
    await page.waitForTimeout(500); await answer("home", "bat");
    await choose("One"); await choose("Two"); await choose("Three"); await settle();
    await menu(mode === "three" ? "pad-basic-scoring" : "pad-pro-mode"); await settle();
    await inMenu("opening-back");
    ok(`${mode}: the pad is drawn in that mode, with the key`, await drawn() > 0 && /Undo: the toss/.test(await says("opening-back")), await text());
    await tap("opening-back"); await page.waitForTimeout(600); await tap("opening-back-confirm"); await settle();
    ok(`${mode}: the toss is asked again, his answer in it`, await tid("toss-sheet").count() > 0 && await checked("toss-won-home") && await checked("toss-decision-bat"), `${await text()} · ${errors.join(" | ")}`);
    if (!(await tid("toss-sheet").count())) break;   // the pad is gone: nothing further to walk
    await answer("away", "bowl"); await choose("Four"); await choose("Five"); await choose("Six"); await settle();
    ok(`${mode}: the new answer stands, the pad still in that mode`, await drawn() > 0 && (await dbq(`select t.won_by || ' ' || t.decision as t from match_toss t join match m on m.id = t.match_id where m.opponent = $1`, [opp]))[0]?.t === "away bowl");

    // The 2nd innings: the first is bowled out on Basic's keys, and the pad is back in the mode before the take-back.
    const id = (await dbq(`select id from match where school_id = $1 and opponent = $2`, [HIL, opp]))[0].id;
    if (mode === "full") await menu("pad-pro-mode");   // out of full capture
    if (!(await tid("basic-pad").count())) await menu("pad-basic-scoring");
    for (let i = 0; i < 6; i++) { await page.locator('[data-testid="key-dot"], [data-testid="run-dot"]').first().click({ timeout: 6000 }); await page.waitForTimeout(500); }
    await click(/That is right/); await settle();
    await click(/Start (the )?(chase|2nd innings)/i); await settle();
    await page.keyboard.press("Escape"); await page.waitForTimeout(600);
    await menu(mode === "three" ? "pad-basic-scoring" : "pad-pro-mode"); await settle();
    if (!(await tid("opening-back").count())) { await tap("scoring-blocked-fix"); await page.waitForTimeout(600); }
    ok(`${mode}: the 2nd innings' openers name the key`, await drawn() > 0 && /Undo: starting the 2nd innings/.test(await says("opening-back")), await text());
    await tap("opening-back"); await page.waitForTimeout(600); await tap("opening-back-confirm"); await settle();
    const gone = async () => standing(await serverEvents(id)).every(({ ev }) => (ev.innings ?? 0) === 0);
    for (let i = 0; i < 48 && !(await gone()); i++) await page.waitForTimeout(250);
    ok(`${mode}: the break again, and the server is back at the first innings`, await tid("take-back-close").count() > 0 && await gone(), `${await text()} · ${errors.join(" | ")}`);
    await exitScorer();
  }

  group("F. What others read between the toss taken back and answered again, and after");
  /** A context of its own, at 390, read once: what the match page says. */
  const readPage = async (who, open) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, extraHTTPHeaders: { "x-forwarded-for": `10.88.0.${who === "coach" ? 1 : 2}` } });
    await offline(c);
    const p = await c.newPage();
    watch(p, `${who}: `);
    try {
      await open(p);
      const one = async (id) => ((await p.locator(`[data-testid="${id}"]`).first().innerText({ timeout: 1500 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
      const said = { status: await one("mc-status"), scores: await one("mc-scores"), card: await one("mc-card"),
        all: (await p.$eval("body", (el) => el.innerText)).replace(/\s+/g, " ") };
      if (DEBUG) console.log(`  (${who}) ${said.status} | ${said.scores} | ${said.card}`);
      return said;
    } finally { await c.close(); }
  };
  const coachReads = () => readPage("coach", async (p) => {
    await p.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
    await p.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
    await p.locator("button", { hasText: /Get Started|Log In|Sign in to SCRBRD|^Sign in$/i }).first().click({ timeout: 5000 });
    await p.fill("#login-email", "coach@example.invalid");
    await p.locator("button", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
    await afterReads(p, 2200);
    await (await destLocator(p, "matches")).click({ timeout: 6000 });
    await afterReads(p, 1200);
    await p.locator(`[data-testid="mc-open-${SHOWN}"]`).first().click({ timeout: 10000 });
    await p.locator('[data-testid="match-view"]').waitFor({ timeout: 8000 });
    await afterReads(p, 2000);
  });
  const publicReads = () => readPage("public", async (p) => {
    await p.goto(`${API}/live/${SHOWN}`, { waitUntil: "networkidle" });
    await p.locator('[data-testid="public-match"]').waitFor({ timeout: 8000 });
    await p.waitForTimeout(800);
  });
  const TOSS = /(Hilton College 1XI|Elmsworth Academy) won the toss and chose to (bat|bowl)/;
  const noPlay = (r) => !/\d+\s*\/\s*\d+/.test(r.scores) && r.status !== "Live" && !/batting/i.test(r.card);

  ok("the pad opens on the toss", await openFixture("Elmsworth Academy") && await tid("toss-sheet").count() > 0, await text());
  await page.waitForTimeout(500); await answer("home", "bat");
  await choose("One"); await choose("Two"); await choose("Three"); await settle();
  await inMenu("opening-back"); await tap("opening-back"); await page.waitForTimeout(600); await tap("opening-back-confirm"); await settle();
  // The take-back's undos go one send at a time, as in D.
  for (let i = 0; i < 48 && standing(await serverEvents(SHOWN)).length; i++) await page.waitForTimeout(250);
  ok("taken back: the server has no innings", standing(await serverEvents(SHOWN)).length === 0);
  // The public page is first read here: a fixture not live is kept 60 s (public-api.mjs), so this read is what the server holds now.
  for (const [who, read] of [["the coach's card", coachReads], ["the public page", publicReads]]) {
    const r = await read();
    ok(`between: ${who} shows no innings, score or side batting`, noPlay(r), `${r.status} | ${r.scores} | ${r.card}`);
    console.log(`  · between, ${who}'s toss line: ${TOSS.exec(r.all)?.[0] ?? "(none)"}`);
  }
  await answer("away", "bat"); await choose("Four"); await choose("Five"); await choose("Six");
  await page.locator('[data-testid="run-1"]').first().click({ timeout: 6000 }); await settle();
  // The toss, the three names and the ball go one send at a time: waited for, as the take-back is above, not timed.
  for (let i = 0; i < 48 && standing(await serverEvents(SHOWN)).at(-1)?.ev.kind !== "ball"; i++) await page.waitForTimeout(250);
  ok("the new answer, and a ball, reach the server", standing(await serverEvents(SHOWN)).at(-1)?.ev.kind === "ball"
     && standing(await serverEvents(SHOWN))[0]?.ev.battingTeam === "Elmsworth Academy");
  /** Up to the public cache's 60 s for the page to catch up. */
  const caughtUp = async (read) => {
    const end = Date.now() + 80_000;
    for (;;) { const r = await read(); if (/1\/0/.test(r.scores) || Date.now() > end) return r; await page.waitForTimeout(8000); }
  };
  for (const [who, read] of [["the coach's card", coachReads], ["the public page", publicReads]]) {
    const r = await caughtUp(read);
    // One score on the page, and it is the visitors': the card names the sides, the score follows the one batting.
    ok(`after: ${who} has the visitors batting, 1/0, and nothing for Hilton`,
       /Elmsworth( Academy)?( batting)? 1\/0/.test(r.scores) && (r.scores.match(/\d+\/\d+/g) ?? []).length === 1, r.scores);
    ok(`after: ${who} has the new toss`, /Elmsworth Academy won the toss and chose to bat/.test(r.all) && !/Hilton College 1XI won the toss/.test(r.all), TOSS.exec(r.all)?.[0]);
    console.log(`  · after, ${who}'s toss line: ${TOSS.exec(r.all)?.[0] ?? "(none)"}`);
  }
  await exitScorer();

  group("G. The pen handed to a second phone with the toss taken back and not yet answered");
  ok("the pad opens on the toss", await openFixture("Quarrymead College") && await tid("toss-sheet").count() > 0, await text());
  await page.waitForTimeout(500); await answer("home", "bat");
  await choose("One"); await choose("Two"); await choose("Three"); await settle();
  await inMenu("opening-back"); await tap("opening-back"); await page.waitForTimeout(600); await tap("opening-back-confirm"); await settle();
  await page.keyboard.press("Escape"); await page.waitForTimeout(600);
  await inMenu("open-handover");
  ok("the toss closed unanswered, the pad offers Hand over", !(await tid("toss-sheet").count()) && await tid("open-handover").count() > 0, await text());
  await tap("open-handover"); await page.waitForTimeout(600); await tap("handover-arm");
  await tid("handover-code").waitFor({ timeout: 8000 });
  const code = (await tid("handover-code").innerText()).trim();

  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await offline(ctx2);
  const two = await ctx2.newPage();
  watch(two, "second phone: ");
  const t2 = (id) => two.locator(`[data-testid="${id}"]`);
  const on2 = async (id) => { await t2(id).first().click({ timeout: 6000 }); await two.waitForTimeout(600); };
  const text2 = () => two.$eval("body", (el) => el.innerText);
  await two.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await two.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  await two.locator("button", { hasText: /Get Started|Log In|Sign in to SCRBRD|^Sign in$/i }).first().click({ timeout: 5000 });
  await two.fill("#login-email", "sarah@example.invalid");
  await two.locator("button", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  await afterReads(two, 2200);
  // A run that began before midnight is on another day by now: the fixture is today's again, as at the start.
  await dbq(`update match set starts_at = greatest(starts_at, ${sqlAgo("5 minutes")}) where school_id = $1 and opponent = $2`, [HIL, "Quarrymead College"]);
  ok("the second scorer opens the fixture", await openFixture("Quarrymead College", two), await text2());
  ok("...on the other-phone screen", await t2("other-phone").count() > 0, await text2());
  await on2("other-phone-code");
  await two.fill('[data-testid="handover-code-entry"]', code);
  await on2("handover-claim");
  for (const f of ["runs", "wickets", "overs", "balls"]) await two.fill(`[data-testid="handover-verify-${f}"]`, "0");
  await on2("handover-verify-confirm"); await afterReads(two, 3000);
  const pen = await t2("toss-sheet").count();
  ok("the second phone opens on the toss sheet", pen > 0, await text2());
  {
    // Where it did not, the pad's own way on: so the rest (does her answer stand) is still walked.
    if (!pen) { await on2("scoring-blocked-fix"); console.log(`  · "Open the innings" opens the toss sheet: ${await t2("toss-sheet").count() > 0}`); }
    if (await t2("toss-anyway").count()) await on2("toss-anyway");
    for (const id of ["toss-won-away", "toss-decision-bat", "toss-confirm"]) await on2(id);
    await two.waitForTimeout(2500);
    const Q = (await dbq(`select id from match where school_id = $1 and opponent = $2`, [HIL, "Quarrymead College"]))[0].id;
    const toss = async () => (await dbq(`select won_by || ' ' || decision as t from match_toss where match_id = $1`, [Q])).map((r) => r.t).join(" + ");
    const sides = async () => standing(await serverEvents(Q)).filter(({ ev }) => ev.kind === "innings_start").map(({ ev }) => ev.battingTeam).join();
    ok("her answer stands: one toss, and the visitors in", await toss() === "away bat" && await sides() === "Quarrymead College", `${await toss()} · ${await sides()} · ${await text2()}`);
    await page.waitForTimeout(6000);
    ok("...and still does after the first phone has had its say", await toss() === "away bat" && await sides() === "Quarrymead College", `${await toss()} · ${await sides()}`);
    await inMenu("open-handover");
    ok("the first phone no longer offers to hand over", !(await tid("open-handover").count()), await text());
  }
  await ctx2.close();

  group("H. A Pilot Match: the same key, words and rule, in all three ways of scoring");
  await pilotOn(dbq, ["scorer@example.invalid"]);
  /** What the server holds of a Pilot Match, as the fold reads it. */
  const pilotLog = async (id) => (await dbq(`select * from pilot.ball_event where match_id = $1 order by seq`, [id])).map(fromRow);
  /** A phone of his own at 390, signed in and on Today; every request it makes to a fixture's routes is kept. */
  const phoneOf = async (who) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await offline(c);
    await c.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
    const p = await c.newPage(), wrote = [], name = `${who}: `;
    watch(p, name);
    p.on("request", (r) => { if (r.method() !== "GET" && /\/api\/matches\//.test(r.url())) wrote.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    const t = (id) => p.locator(`[data-testid="${id}"]`);
    const P = { c, p, t, wrote,
      on: async (id) => { await t(id).first().click({ timeout: 8000 }); await p.waitForTimeout(400); },
      says: (id) => t(id).first().innerText({ timeout: 1500 }).catch(() => ""),
      has: async (id) => await t(id).count() > 0,
      ticked: async (id) => (await t(id).first().getAttribute("aria-checked").catch(() => null)) === "true",
      text: () => p.$eval("body", (el) => el.innerText),
      word: async (re) => { await p.locator("button:not([disabled])", { hasText: re }).first().click({ timeout: 6000 }); await p.waitForTimeout(400); },
      inSheet: async (name) => { await p.locator('[role="dialog"] button:not([disabled])', { hasText: name }).first().click({ timeout: 6000 }); await p.waitForTimeout(500); },
      menu: async (id) => { await P.on("pad-menu"); await P.on(id); if (await P.has("pad-menu-panel")) await P.on("pad-menu"); },
      out: async () => { await p.keyboard.press("Escape"); await p.waitForTimeout(300); await p.locator(".os-exit-scorer").first().click({ timeout: 4000 }); await p.waitForTimeout(1000); },
      look: async (id) => { if (await t(id).count() || await p.locator('[role="dialog"]').count() || !(await t("pad-menu").count())) return; if (!(await t("pad-menu-panel").count())) await P.on("pad-menu"); },
      back: async () => { await P.look("opening-back"); await P.on("opening-back"); await P.on("opening-back-confirm"); await p.waitForTimeout(600); },
      again: async (won, chose, names) => {
        if (await P.has("toss-anyway")) await P.on("toss-anyway");
        await P.on(`toss-won-${won}`); await P.on(`toss-decision-${chose}`); await P.on("toss-confirm"); await p.waitForTimeout(600);
        for (const n of names) await P.inSheet(n);
        if (await P.has("bowler-confirm")) await P.on("bowler-confirm");
      },
      signIn: async () => {
        await p.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
        await p.locator("button", { hasText: /Get Started|Log In|Sign in to SCRBRD|^Sign in$/i }).first().click({ timeout: 5000 });
        await P.login();
      },
      login: async () => {
        await p.fill("#login-email", "scorer@example.invalid");
        await p.locator("button", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
        await afterReads(p, 2200);
      },
      record: (kind) => recordOn(p, kind),
      start: () => startPilot(p) };
    return P;
  };
  const inSoon = async (fn, ms = 20000) => { for (let i = 0; i < ms; i += 250) { if (await fn()) return true; await page.waitForTimeout(250); } return !!(await fn()); };
  const kindsOf = (l) => l.map((e) => e.kind).join(" ");
  const sideIn = (l) => standing(l).filter(({ ev }) => ev.kind === "innings_start" && !ev.innings).map(({ ev }) => ev.battingTeam).join();
  const A = await phoneOf("pilot");
  await A.signIn();
  for (const mode of ["basic", "three", "full"]) {
    // In three steps the whole of it is before first contact: the match is made on SCRBRD with the toss as put right.
    if (mode === "three") await A.c.setOffline(true);
    await A.start();
    const rec = await A.record("pilot"), id = rec.id.slice("pilot-".length);
    if (mode === "three" && await A.has("basic-pad")) await A.menu("pad-basic-scoring");
    if (mode === "full") await A.menu("pad-pro-mode");
    if (mode === "basic" && !(await A.has("basic-pad"))) await A.menu("pad-basic-scoring");
    const drawn = () => mode === "basic" ? A.has("basic-pad") : mode === "three" ? A.has("pad-shots") : A.p.locator(".pro-score-grid").count().then((n) => n > 0);
    if (mode !== "three") ok(`${mode}: the match and its choosing are on SCRBRD`, await inSoon(async () => (await pilotLog(id)).length === 3), kindsOf(await pilotLog(id)));
    await A.look("opening-back");
    ok(`${mode}: the pad has the key, 44px, before a ball`, await drawn() && /Undo: the toss/.test(await A.says("opening-back")) && (await A.t("opening-back").first().boundingBox())?.height >= 43.99, await A.text());
    await A.on("opening-back");
    ok(`${mode}: ...it is read back, with who goes with it`, /Undo: the toss\?/.test(await A.text()) && /Alpha One/.test(await A.says("opening-back-goes")) && /with your answer in it/.test(await A.says("opening-back-goes")), await A.says("opening-back-goes"));
    await A.on("opening-back-confirm");
    ok(`${mode}: ...the toss again, his answer in it`, await A.ticked("toss-won-home") && await A.ticked("toss-decision-bat"), await A.text());
    if (mode === "basic") {
      ok("...every entry is kept, and taken back by a void", await inSoon(async () => kindsOf(await pilotLog(id)) === "innings_start batters bowler void void void"), kindsOf(await pilotLog(id)));
      // The app closed there, and opened again.
      await A.p.reload({ waitUntil: "networkidle" }); await afterReads(A.p, 1500);
      const card = await A.text();
      ok("the app closed before he answers, and opened again: the match is there, with nobody in", /Hilton U13B v Kearsney U13B/.test(card) && !/0\/0/.test(card), card);
      await A.on("practice-resume"); await A.p.waitForTimeout(1500);
      ok("...and his pad asks the toss again, his answer in it", await A.ticked("toss-won-home") && await A.ticked("toss-decision-bat"), await A.text());
    }
    await A.again("away", "bat", [/Bravo One/, /Bravo Two/, /Alpha One/]);
    if (mode === "basic" && !(await A.has("basic-pad"))) await A.menu("pad-basic-scoring");   // the pad opened afresh asks as the match declares
    ok(`${mode}: the other side is in, with its own boys, the pad still in that mode`, await drawn() && /Bravo One/.test(await A.text()) && /Kearsney/i.test(await A.says("pad-board")), await A.text());
    ok(`${mode}: ...and the match's record says the new toss`, JSON.stringify((await A.record("pilot")).match.toss) === '{"won_by":"away","decision":"bat"}', JSON.stringify((await A.record("pilot")).match.toss));
    if (mode === "three") await A.c.setOffline(false);
    if (mode === "basic") {
      // The opening left him signed out: he signs in, and his pad sends what he answered meanwhile.
      await A.on("sync-signin"); await A.login();
      await A.on("practice-resume"); await A.p.waitForTimeout(1500);
    }
    const tail = "innings_start batters bowler";
    ok(`${mode}: SCRBRD has the new innings, after what was taken back`, await inSoon(async () => sideIn(await pilotLog(id)) === "away" && kindsOf(await pilotLog(id)).replace("batters batters", "batters").endsWith(tail)), kindsOf(await pilotLog(id)));
    if (mode === "three") ok("three: made on SCRBRD with the toss as put right", JSON.stringify(await dbq(`select toss_won_by w, toss_decision d from pilot.match where id = $1`, [id])) === '[{"w":"away","d":"bat"}]');
    if (mode === "full") await A.menu("pad-pro-mode");
    if (!(await A.has("basic-pad"))) await A.menu("pad-basic-scoring");
    // Asked after the first ball: after the sixth the innings' review is over the pad, and its menu with it.
    await A.on("run-1");
    await A.look("opening-back");
    ok(`${mode}: a ball in it: no key`, await A.has("pad-menu-panel") && !(await A.has("opening-back")));
    await A.on("pad-menu");
    for (let i = 1; i < 6; i++) await A.on("key-dot");
    await A.word(/That is right/); await A.p.waitForTimeout(600);
    await A.word(/Start (the )?(chase|2nd innings)/i); await A.p.waitForTimeout(800);
    if (!(await A.has("opening-back"))) { console.log("  (chase)", (await A.text()).slice(0, 500)); }
    ok(`${mode}: the 2nd innings started too soon names itself`, /Undo: starting the 2nd innings/.test(await A.says("opening-back")), await A.text());
    await A.back();
    ok(`${mode}: ...and is back at the break, with its own Undo`, await A.has("take-back-close"), await A.text());
    ok(`${mode}: ...SCRBRD has only the first innings standing`, await inSoon(async () => standing(await pilotLog(id)).every(({ ev }) => !ev.innings)), kindsOf(await pilotLog(id)));
    await A.out();
  }

  group("I. The toss taken back and not yet answered, and the match opened on a second phone");
  await A.start();
  const left = (await A.record("pilot")).id.slice("pilot-".length);
  await inSoon(async () => (await pilotLog(left)).length === 3);
  await A.back(); await inSoon(async () => (await pilotLog(left)).length === 6);
  await A.p.keyboard.press("Escape"); await A.out();
  const today = await A.text();
  ok("Today has the match, with nobody in", /Hilton U13B v Kearsney U13B/.test(today) && !/0 for 0/.test(today), today);
  ok("no fixture was written to", A.wrote.length === 0, A.wrote.join(" | "));
  await A.c.close();
  await dbq(`update pilot.session set lease_until = now() - interval '1 second' where match_id = $1`, [left]);
  /** The scorer's start screen, where My Pilot Matches and the demonstration match are. */
  const startScreen = async (P) => {
    await P.p.setViewportSize({ width: 1280, height: 800 });
    await P.p.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }); await P.p.waitForTimeout(1200);
    await P.word(/Practice match/); await P.p.waitForTimeout(1500);
    await P.p.setViewportSize({ width: 390, height: 844 });
  };
  const Z = await phoneOf("second pilot phone");
  await Z.signIn(); await startScreen(Z);
  await Z.on("pilot-list-open"); await afterReads(Z.p, 1200);
  await Z.p.locator(`[data-testid="pilot-server-row"][data-id="${left}"] [data-testid="pilot-open-here"]`).click({ timeout: 6000 }); await afterReads(Z.p, 2500);
  ok("it does not say the toss that was taken back", (await Z.record("pilot"))?.id === `pilot-${left}` && (await Z.record("pilot")).match.toss === null, JSON.stringify((await Z.record("pilot"))?.match));
  ok("the pen is asked for before the toss", await Z.has("sync-confirm-takeover") && !(await Z.has("toss-sheet")), await Z.text());
  await Z.on("sync-confirm-takeover"); await afterReads(Z.p, 2000);
  await Z.on("scoring-blocked-fix");
  ok("then the toss, unanswered", await Z.has("toss-sheet") && !(await Z.ticked("toss-won-home")) && !(await Z.ticked("toss-won-away")), await Z.text());
  await Z.again("home", "bowl", [/Away No\. 1/, /Away No\. 2/, /Home No\. 1/]);
  if (!(await Z.has("basic-pad"))) await Z.menu("pad-basic-scoring");
  await Z.on("run-4");
  ok("the visitors are in, and the ball is on SCRBRD", await inSoon(async () => sideIn(await pilotLog(left)) === "away" && standing(await pilotLog(left)).at(-1)?.ev.kind === "ball"), kindsOf(await pilotLog(left)));
  await Z.c.close();

  group("J. The demonstration match, and /app/demo");
  const D = await phoneOf("demonstration");
  await D.signIn(); await startScreen(D);
  await D.t("demo-team-0").selectOption("Australia"); await D.t("demo-team-1").selectOption("India");
  await D.on("demo-next"); await D.on("demo-next");
  await D.word(/^\s*Australia/); await D.p.locator("button[role=radio]", { hasText: /^Bat$/ }).click(); await D.on("toss-confirm");
  const pick = async (n) => { await D.p.locator("button:not([disabled])", { hasText: n }).first().click({ timeout: 6000 }); await D.p.waitForTimeout(300); };
  await pick(/David Warner/); await pick(/Travis Head|Steve Smith|Steven Smith|Marnus/); await D.on("openers-next"); await pick(/Bumrah/); await D.on("setup-start");
  await inSoon(() => D.has("pad-menu"), 6000); await D.look("opening-back");
  ok("the demonstration's pad has the key", await inSoon(async () => /Undo: the toss/.test(await D.says("opening-back")), 6000), await D.text());
  await D.back();
  ok("...the toss is asked again", await D.has("toss-sheet"), await D.text());
  await D.on("toss-won-away"); await D.on("toss-decision-bat"); await D.on("toss-confirm"); await D.p.waitForTimeout(500);
  ok("...and India's openers", /Rohit|Kohli|Gill/.test(await D.text()) && /Undo: the toss/.test(await D.says("opening-back")), await D.text());
  await D.p.goto(`http://localhost:${WEB_PORT}/app/demo`, { waitUntil: "networkidle" });
  await D.t("pad-board").first().waitFor({ timeout: 8000 });
  let taps = 0;
  for (; taps < 90 && !/the toss/.test(await D.t("key-undo").first().getAttribute("aria-label").catch(() => "") ?? ""); taps++) { await D.t("key-undo").first().click({ timeout: 6000 }); await D.p.waitForTimeout(60); if (await D.p.locator('[role="dialog"]').count()) await D.p.keyboard.press("Escape"); }
  await D.p.waitForTimeout(400);
  await D.look("opening-back");
  ok("/app/demo, taken back to its choosing: the same key", /the toss/.test(await D.t("key-undo").first().getAttribute("aria-label") ?? "") && /Undo: the toss/.test(await D.says("opening-back")), `${taps} taps · ${await D.text()}`);
  await D.back();
  await D.again("away", "bat", [/Penhaligon/, /Harcourt/, /Thorburn/]);
  ok("...answered again: the visitors are in, with their own boys", /Penhaligon/.test(await D.text()) && /Visitors/i.test(await D.says("pad-board")), await D.text());
  ok("neither wrote to a fixture", D.wrote.length === 0, D.wrote.join(" | "));
  await D.c.close();

  ok("no errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok(`the browser walk threw: ${e.message?.slice(0, 160)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
} finally {
  await pilotOff(dbq).catch(() => {});
  await ctx.close().catch(() => {});
  await browser.close();
  web.close();
  api.kill("SIGTERM");
  await pool.end();
}

if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 10).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER OPENING BACK SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
