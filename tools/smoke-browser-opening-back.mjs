/**
 * A scorer who confirmed the toss wrong, or started the next innings too soon,
 * puts it right where he stands (Kameel, 25 Dec 2026; db/227), at 390 wide, on a
 * real fixture attached to the server: from the openers' sheet, after a reload,
 * and with the phone in flight mode; and the toss again in the three-step pad
 * and in full capture. Also: the start of the 2nd innings taken back in those
 * two; what the coach's Match Centre and the public match page say between
 * the toss taken back and answered again; and the pen handed to a second
 * phone in that same gap.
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
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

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
      while (card.parentElement && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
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
const says = (id) => tid(id).first().innerText().catch(() => "");
const checked = async (id) => (await tid(id).first().getAttribute("aria-checked").catch(() => null)) === "true";
const settle = () => page.waitForTimeout(2500);
const answer = async (won, chose) => { await tap(`toss-won-${won}`); await tap(`toss-decision-${chose}`); await tap("toss-confirm"); await page.waitForTimeout(900); };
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
      body: JSON.stringify({ schoolId: HIL, teamCode: "1XI", opponent, startsAt: new Date(Date.now() + 5 * 60e3).toISOString(), overs: 1, format: "T20" }) });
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
  ok("...in reach, 44px", (await tid("opening-back").boundingBox())?.height >= 44);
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
  ok("a ball in it: no key", !(await tid("opening-back").count()));
  ok("nothing has reached the server", (await serverEvents(M)).length === n0);
  await ctx.setOffline(false); await page.waitForTimeout(6000);
  const log = await serverEvents(M), kinds = log.slice(n0).map((e) => e.kind).join(" ");
  ok("with signal: the undos, then the toss, then the new innings", /^(void ){4}innings_start batters batters bowler ball$/.test(kinds) && await tossOf() === "away bowl", `${kinds} · ${await tossOf()} · ${await text()}`);
  ok("nothing was lost: every start is in the log", log.filter((e) => e.kind === "innings_start").length === 3);
  ok("one innings in the live score", JSON.stringify(await dbq(`select innings, runs::int from match_live_score where match_id = $1`, [M])) === '[{"innings":0,"runs":4}]');
  ok("and the match is live", (await dbq(`select status from match where id = $1`, [M]))[0].status === "live");

  group("D. The 2nd innings started too soon, taken back to the break, and the last one opened");
  for (let i = 0; i < 5; i++) { await page.locator('[data-testid="run-0"], [data-testid="run-dot"]').first().click({ timeout: 6000 }); await page.waitForTimeout(500); }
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
  for (const [mode, opp, drawn] of [["three", "Harrowdene College", () => tid("phase-shot").count()],
                                    ["full", "Stillwater High", () => page.locator(".pro-score-grid").count()]]) {
    ok(`${mode}: the fixture opens on the toss`, await openFixture(opp) && await tid("toss-sheet").count() > 0, await text());
    await page.waitForTimeout(500); await answer("home", "bat");
    await choose("One"); await choose("Two"); await choose("Three"); await settle();
    await menu(mode === "three" ? "pad-basic-scoring" : "pad-pro-mode"); await settle();
    ok(`${mode}: the pad is drawn in that mode, with the key`, await drawn() > 0 && /Undo: the toss/.test(await says("opening-back")), await text());
    await tap("opening-back"); await page.waitForTimeout(600); await tap("opening-back-confirm"); await settle();
    ok(`${mode}: the toss is asked again, his answer in it`, await tid("toss-sheet").count() > 0 && await checked("toss-won-home") && await checked("toss-decision-bat"), `${await text()} · ${errors.join(" | ")}`);
    if (!(await tid("toss-sheet").count())) break;   // the pad is gone: nothing further to walk
    await answer("away", "bowl"); await choose("Four"); await choose("Five"); await choose("Six"); await settle();
    ok(`${mode}: the new answer stands, the pad still in that mode`, await drawn() > 0 && (await dbq(`select t.won_by || ' ' || t.decision as t from match_toss t join match m on m.id = t.match_id where m.opponent = $1`, [opp]))[0]?.t === "away bowl");

    // The 2nd innings: the first is bowled out on Basic's keys, and the pad is back in the mode before the take-back.
    const id = (await dbq(`select id from match where school_id = $1 and opponent = $2`, [HIL, opp]))[0].id;
    if (mode === "full") await menu("pad-pro-mode");   // out of full capture
    if (!(await tid("run-0").count())) await menu("pad-basic-scoring");
    for (let i = 0; i < 6; i++) { await page.locator('[data-testid="run-0"], [data-testid="run-dot"]').first().click({ timeout: 6000 }); await page.waitForTimeout(500); }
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
  await tap("opening-back"); await page.waitForTimeout(600); await tap("opening-back-confirm"); await settle();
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
  await tap("opening-back"); await page.waitForTimeout(600); await tap("opening-back-confirm"); await settle();
  await page.keyboard.press("Escape"); await page.waitForTimeout(600);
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
    for (const id of ["toss-won-away", "toss-decision-bat", "toss-confirm"]) await on2(id);
    await two.waitForTimeout(2500);
    const Q = (await dbq(`select id from match where school_id = $1 and opponent = $2`, [HIL, "Quarrymead College"]))[0].id;
    const toss = async () => (await dbq(`select won_by || ' ' || decision as t from match_toss where match_id = $1`, [Q])).map((r) => r.t).join(" + ");
    const sides = async () => standing(await serverEvents(Q)).filter(({ ev }) => ev.kind === "innings_start").map(({ ev }) => ev.battingTeam).join();
    ok("her answer stands: one toss, and the visitors in", await toss() === "away bat" && await sides() === "Quarrymead College", `${await toss()} · ${await sides()} · ${await text2()}`);
    await page.waitForTimeout(6000);
    ok("...and still does after the first phone has had its say", await toss() === "away bat" && await sides() === "Quarrymead College", `${await toss()} · ${await sides()}`);
    ok("the first phone no longer offers to hand over", !(await tid("open-handover").count()), await text());
  }
  await ctx2.close();

  ok("no errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok(`the browser walk threw: ${e.message?.slice(0, 160)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
} finally {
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
