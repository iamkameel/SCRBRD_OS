/**
 * A scorer who confirmed the toss wrong, or started the next innings too soon,
 * puts it right where he stands (Kameel, 25 Dec 2026; db/227), at 390 wide, on a
 * real fixture attached to the server: from the openers' sheet, after a reload,
 * and with the phone in flight mode; and the toss again in the three-step pad
 * and in full capture.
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
         PUBLIC_PSEUDONYM_SECRET: "walk-not-a-key-walk-not-a-key-walk-not-a-key", PUBLIC_TRUST_PROXY_HOPS: "1" },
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
const serverOpen = async (match) => (await serverEvents(match)).find((e) => e.kind === "innings_start") ?? null;
/** The home side's players, by id — what the pad's roster read can return. */
const rosterIds = async (team) => new Set((await dbq(
  `select id from player where school_id = $1 and team_code = $2`, [HIL, team])).map((r) => r.id));

const browser = await chromium.launch({ ...launchOptions() });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
await offline(ctx);
const page = await ctx.newPage();
watchReads(page);
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() !== "error") return;
  const t = m.text();
  if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
});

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

/** The pad's saved log for a match (persist.js: `kv` in `scrbrd`). */
const readSaved = (match) => page.evaluate((key) => new Promise((resolve, reject) => {
  const req = indexedDB.open("scrbrd", 1);
  req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("kv")) req.result.createObjectStore("kv"); };
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const g = db.transaction("kv", "readonly").objectStore("kv").get(key);
    g.onsuccess = () => { db.close(); resolve(g.result ?? null); };
    g.onerror = () => { db.close(); reject(g.error); };
  };
}), `match:${match}`);
const padOpen = async (match) => ((await readSaved(match))?.events?.[0] ?? []).find((e) => e.kind === "innings_start") ?? null;

/** Open a fixture's scorer from the Match Centre, by the opponent's name. */
async function openFixture(opponent) {
  await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(page, 1200);
  const opened = await page.evaluate((name) => {
    const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
    for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
      let card = b;
      while (card.parentElement && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
      if (new RegExp(name, "i").test(card.textContent || "")) { b.click(); return true; }
    }
    return false;
  }, opponent);
  // The roster and the toss are read, the match claimed, the log offered.
  await afterReads(page, 4000);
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
  await fixture("Harrowdene College"); await fixture("Stillwater High"); await fixture("Amberfield College");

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
    await exitScorer();
  }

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
