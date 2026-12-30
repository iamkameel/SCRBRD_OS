#!/usr/bin/env node
/**
 * Search that finds the right thing (Kameel, 17 Dec 2026), from a browser.
 *
 * The header's search (shell/GlobalSearch.jsx, lib/search.js):
 *   1. A coach finds a boy by his surname first ("whitfield james"), and the
 *      result opens that boy's profile at his address (/app/players/<id>).
 *   2. Enter opens the top result; with nothing to open, Enter still asks
 *      Stats-Magic.
 *   3. Accents do not matter: "zoe" finds "Zoë".
 *   4. The arrow keys move through the results (a combobox over a listbox,
 *      aria-activedescendant), and Enter opens the one chosen.
 *   5. A fixture opens the fixture itself; "Show all" lists a type whole.
 *   6. A member of staff opens his card, a competition opens on itself, a
 *      ground opens at its address.
 *   7. Privacy exactly as before, each "nothing" beside a "something" in the
 *      same session: a Westville coach finds his own boy and his own side,
 *      and no Hilton boy, side or member of staff; a spectator, signed in or
 *      out, finds a fixture and no boy. A signed-in parent is in the family
 *      app, which has no search at all (neither the button nor Ctrl+K); the
 *      demonstration's guardian, the only one with the box, finds her own
 *      child and no other.
 *   8. The list keeps the floors: 44px rows, nothing under 12px.
 *
 * The seed has two schools, Hilton and Westville: the cross-school case is a
 * Westville coach and a Hilton boy.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-search.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5511);
const API_PORT = port(5512);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
// The walk's own boys, picked by a surname no seeded boy has.
const ZOE = "Zoë Searchwalk";
const MANY = ["A Searchwalk", "B Searchwalk", "C Searchwalk", "D Searchwalk"];

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-search-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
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
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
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
  const re = new RegExp(email.replace(/[.]/g, "\\."));
  if (!(await click(page, re, 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await tid(page, "os-main").count()) === 1;
}
/** A demonstration: the shell with no token (as tools/smoke-browser-cleanup.mjs reaches it). */
async function openDemo(role) {
  const c = await open();
  await click(c.page, /Get Started|Log In/, 5000); await c.page.waitForTimeout(500);
  await c.page.evaluate((r) => new Promise((resolve, reject) => {
    // Demo is a choice the device remembers (lib/standing.js), not a shell with no token.
    localStorage.setItem("scrbrd:used", "demo");
    const req = indexedDB.open("scrbrd");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) return resolve("no-kv");
      const put = db.transaction("kv", "readwrite").objectStore("kv")
        .put({ appState: "app", role: r, userName: "Demo Person", page: "dashboard" }, "session");
      put.onsuccess = () => resolve("ok"); put.onerror = () => reject(put.error);
    };
  }), role);
  await c.page.reload({ waitUntil: "networkidle" }); await afterReads(c.page, 1500);
  return c;
}

const FIELD = 'input[aria-label="Search, or ask Stats-Magic"]';
/** Open the search and type; the box stays open for the caller. */
async function typeSearch(page, text) {
  if (!(await page.locator(FIELD).count())) {
    await tid(page, "topbar-search").click({ timeout: 6000 });
    await page.waitForSelector(FIELD, { timeout: 6000 });
  }
  await page.fill(FIELD, "");
  await page.locator(FIELD).pressSequentially(text, { delay: 10 });
  await afterReads(page, 700);
}
const closeSearch = async (page) => { if (await page.locator(FIELD).count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(250); } };
/** The player rows the box shows, by name. */
const playerNames = async (page) => (await page.locator('[data-testid="search-player"]').allInnerTexts()).map((t) => t.split("\n")[0].trim());
/** Search, read the player rows, close. */
async function findPlayers(page, text) {
  await typeSearch(page, text);
  const n = await playerNames(page);
  await closeSearch(page);
  return n;
}
const path = (page) => new URL(page.url()).pathname;
// Read without waiting on what may not be drawn: a missing element is an assertion that goes red, not a walk that stops.
const attr = (loc, name) => loc.first().getAttribute(name, { timeout: 1500 }).catch(() => null);
const textOf = (loc) => loc.first().innerText({ timeout: 1500 }).catch(() => "");
const clickIt = (loc) => loc.first().click({ timeout: 3000 }).then(() => true, () => false);

const all = [];
const scrub = async () => {
  await q(`delete from player where full_name like '%Searchwalk'`);
  await q(`delete from competition where name = 'Searchwalk Cup'`);
};
try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`).then((x) => x.json()); if (r?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await scrub();
  await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
           values ($1, '1XI', $2, 81, 'batter', current_date - interval '16 years')`, [HIL, ZOE]);
  for (const [i, n] of MANY.entries()) {
    await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
             values ($1, '1XI', $2, $3, 'batter', current_date - interval '16 years')`, [HIL, n, 82 + i]);
  }
  // A second competition, Hilton's own, so opening one is not the screen's default.
  await q(`insert into competition (school_id, name, comp_type, format, age_group, gender, season_id)
           select $1, 'Searchwalk Cup', comp_type, format, age_group, gender, season_id from competition where name <> 'Searchwalk Cup' limit 1`, [HIL]);
  // The fixture's day on the SA clock, as the read's asMatch names it, for the "found by its day" case.
  const [westMatch] = await q(`select id, to_char(starts_at at time zone 'Africa/Johannesburg', 'FMDay FMMonth') as day
                                 from match where school_id = $1 and team_code = '1XI' and opponent like 'Westville%' order by starts_at limit 1`, [HIL]);

  // ── 1. Surname first, and the result opens the boy ───────────────
  group("A coach finds a boy by his surname first, and the result opens his profile");
  const coach = await open(); all.push(coach);
  ok("the Hilton 1st XI coach is signed in", await signIn(coach.page, "coach@example.invalid"));
  await typeSearch(coach.page, "whitfield james");
  let names = await playerNames(coach.page);
  ok("\"whitfield james\" finds James Whitfield, first", names[0] === "James Whitfield", names.join(", "));
  ok("...and he is the chosen option (aria-activedescendant names him)",
     await attr(coach.page.locator(FIELD), "aria-activedescendant") === await attr(coach.page.locator('[data-testid="search-player"][data-active="true"]'), "id")
     && (await textOf(coach.page.locator('[data-testid="search-player"][data-active="true"]'))).includes("James Whitfield"));
  ok("the footer says Enter opens", /Enter to open/.test(await textOf(tid(coach.page, "search-enter-says"))));
  await clickIt(coach.page.locator('[data-testid="search-player"]', { hasText: "James Whitfield" }));
  await afterReads(coach.page, 1500);
  ok("a tap on the result opens his address", path(coach.page) === `/app/players/${WHITFIELD}`, path(coach.page));
  ok("...and his profile, not the list", await coach.page.locator('[data-testid="player-page"] [data-testid="profile-head"]').count() === 1
     && (await textOf(tid(coach.page, "os-main"))).includes("James Whitfield"));
  ok("the box closed", await coach.page.locator(FIELD).count() === 0);

  // ── 2. Enter opens the top result ────────────────────────────────
  group("Enter opens the top result; with nothing to open it asks Stats-Magic");
  await typeSearch(coach.page, "pillay r");
  names = await playerNames(coach.page);
  ok("\"pillay r\" puts R Pillay first", names[0] === "R Pillay", names.join(", "));
  await coach.page.keyboard.press("Enter");
  await afterReads(coach.page, 1500);
  ok("Enter opened R Pillay's profile", path(coach.page) === `/app/players/${PILLAY}` && await coach.page.locator(FIELD).count() === 0, path(coach.page));
  await typeSearch(coach.page, "how many runs has nobody scored");
  ok("a question finds nothing to open", await coach.page.locator('[role="option"]:not([aria-disabled="true"])').count() === 0
     && /ask Stats-Magic/.test(await textOf(tid(coach.page, "search-enter-says"))));
  await coach.page.keyboard.press("Enter");
  await coach.page.waitForTimeout(600);
  ok("...and Enter asks Stats-Magic, as before", /STATS-MAGIC/.test(await textOf(coach.page.locator('[role="dialog"]'))));
  await closeSearch(coach.page);

  // ── 3. Accents ───────────────────────────────────────────────────
  group("Accents and case do not matter");
  names = await findPlayers(coach.page, "zoe");
  ok("\"zoe\" finds Zoë", names.includes(ZOE), names.join(", "));
  names = await findPlayers(coach.page, "SEARCHWALK ZOË");
  ok("\"SEARCHWALK ZOË\" finds her, first (word order and case)", names[0] === ZOE, names.join(", "));

  // ── 4. The arrow keys ────────────────────────────────────────────
  group("The arrow keys move through the results; Enter opens the one chosen");
  await typeSearch(coach.page, "searchwalk");
  const opts = coach.page.locator('[role="listbox"] [role="option"]:not([aria-disabled="true"])');
  const firstId = await attr(opts.nth(0), "id");
  const secondId = await attr(opts.nth(1), "id");
  const lastId = await attr(opts.nth(Math.max(0, (await opts.count()) - 1)), "id");
  const active = () => attr(coach.page.locator(FIELD), "aria-activedescendant");
  ok("the field is a combobox over a listbox", await attr(coach.page.locator(FIELD), "role") === "combobox"
     && await attr(coach.page.locator(FIELD), "aria-controls") === "search-results"
     && await attr(coach.page.locator("#search-results"), "role") === "listbox");
  ok("the first option is chosen to begin with", !!firstId && await active() === firstId, `${await active()} vs ${firstId}`);
  await coach.page.keyboard.press("ArrowDown");
  ok("ArrowDown chooses the second", !!secondId && await active() === secondId && await attr(coach.page.locator(`[id="${secondId}"]`), "aria-selected") === "true",
     `${await active()} vs ${secondId}`);
  await coach.page.keyboard.press("ArrowUp");
  await coach.page.keyboard.press("ArrowUp");
  ok("ArrowUp from the first wraps to the last", !!lastId && lastId !== firstId && await active() === lastId, `${await active()} vs ${lastId}`);
  await coach.page.keyboard.press("ArrowDown");
  await coach.page.keyboard.press("ArrowDown");
  const secondName = (await textOf(coach.page.locator(`[id="${secondId}"]`))).split("\n")[0].trim();
  const [second] = await q(`select id from player where full_name = $1`, [secondName]);
  ok("focus stayed in the field", await coach.page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Search, or ask Stats-Magic");
  await coach.page.keyboard.press("Enter");
  await afterReads(coach.page, 1500);
  ok("Enter opened the second result, not the first", !!second && path(coach.page) === `/app/players/${second.id}`, `${secondName} → ${path(coach.page)}`);

  // ── 5. A fixture, and Show all ───────────────────────────────────
  group("A fixture opens the fixture itself; Show all lists a type whole");
  await typeSearch(coach.page, "searchwalk");
  ok("five of the walk's boys: four shown, and Show all 5 players",
     (await playerNames(coach.page)).length === 4 && (await textOf(tid(coach.page, "search-more-player"))).includes("Show all 5 players"));
  await clickIt(tid(coach.page, "search-more-player"));
  await coach.page.waitForTimeout(300);
  ok("...a tap lists all five, and the field keeps focus", (await playerNames(coach.page)).length === 5 && await tid(coach.page, "search-more-player").count() === 0
     && await coach.page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Search, or ask Stats-Magic");
  // The floors, on a list that has rows of each kind it can.
  const fl = await coach.page.$eval("#search-results", (el) => {
    const small = [], tiny = [];
    for (const n of el.querySelectorAll("*")) {
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && parseFloat(getComputedStyle(n).fontSize) < 12) small.push(n.textContent.trim().slice(0, 20));
    }
    for (const n of el.querySelectorAll('[role="option"]')) { const h = n.getBoundingClientRect().height; if (h < 44) tiny.push(Math.round(h)); }
    return { small, tiny };
  }).catch(() => ({ small: ["no list drawn"], tiny: [] }));
  ok("the list's floors: no text under 12px, no row under 44px", !fl.small.length && !fl.tiny.length, JSON.stringify(fl));
  await closeSearch(coach.page);
  ok("a Hilton 1st XI fixture against Westville is seeded", !!westMatch);
  if (westMatch) {
    await typeSearch(coach.page, `${westMatch.day.toLowerCase()} westville`);
    ok(`a fixture is found by its day's words ("${westMatch.day.toLowerCase()} westville")`, await tid(coach.page, "search-match").count() === 1);
    await typeSearch(coach.page, "westville");
    const match = tid(coach.page, "search-match");
    ok("\"westville\" finds the fixture", await match.count() > 0);
    await clickIt(match);
    await afterReads(coach.page, 2000);
    ok("the fixture opens at its own address", path(coach.page) === `/app/matches/${westMatch.id}`, path(coach.page));
    ok("...on the fixture itself, not the list", await tid(coach.page, "match-view").count() === 1);
  }

  // ── 6. A member of staff, a competition, a ground ───────────────
  group("A member of staff opens his card, a competition itself, a ground at its address");
  const dir = await open(); all.push(dir);
  ok("the director of sport is signed in", await signIn(dir.page, "sarah@example.invalid"));
  await typeSearch(dir.page, "hendricks");
  const staffName = (await textOf(tid(dir.page, "search-staff"))).split("\n")[0].trim();
  ok("\"hendricks\" finds the coach on the staff", /Hendricks/.test(staffName), staffName);
  await clickIt(tid(dir.page, "search-staff"));
  await afterReads(dir.page, 1500);
  ok("...and opens his card on Profiles, not the staff list", await tid(dir.page, "coach-profile").count() === 1
     && (await textOf(tid(dir.page, "coach-profile"))).includes(staffName), staffName);
  const comps = await q(`select id, name from competition order by name`);
  for (const c of comps) {
    await typeSearch(coach.page, c.name.toLowerCase());
    ok(`"${c.name}" is a competition result`, await tid(coach.page, "search-competition").count() >= 1);
    await clickIt(tid(coach.page, "search-competition"));
    await afterReads(coach.page, 1500);
    ok(`...which opens on ${c.name} itself`, await attr(tid(coach.page, `competition-${c.id}`), "aria-pressed") === "true");
  }
  const [ground] = await q(`select id, name from ground where name = 'Gordon Sherwood Oval'`);
  ok("a seeded ground to find", !!ground);
  if (ground) {
    await typeSearch(coach.page, "oval gordon");
    ok("\"oval gordon\" finds the ground", (await textOf(tid(coach.page, "search-ground"))).includes(ground.name));
    await clickIt(tid(coach.page, "search-ground"));
    await afterReads(coach.page, 1500);
    ok("...which opens at its address on Fields", path(coach.page) === `/app/grounds/${ground.id}`, path(coach.page));
  }

  // ── 7. Privacy ───────────────────────────────────────────────────
  group("Privacy: the reads' answer, and nothing wider; each nothing beside a something");
  const wes = await open(); all.push(wes);
  ok("the Westville coach is signed in", await signIn(wes.page, "coach.wes@example.invalid"));
  ok("he finds his own boy (so the nothing below is not vacuous)", (await findPlayers(wes.page, "mkhize")).includes("D Mkhize"));
  await typeSearch(wes.page, "westville");
  ok("...and his own side", await tid(wes.page, "search-team").count() >= 1);
  await closeSearch(wes.page);
  for (const n of ["whitfield", "james whitfield", "pillay", "zoe", "searchwalk"]) {
    const got = await findPlayers(wes.page, n);
    ok(`a Westville coach searching "${n}" finds no Hilton boy`, got.length === 0, got.join(", "));
  }
  await typeSearch(wes.page, "hilton");
  ok("a Westville coach searching \"hilton\" finds no Hilton side and no Hilton staff",
     await tid(wes.page, "search-team").count() === 0 && await tid(wes.page, "search-staff").count() === 0 && (await playerNames(wes.page)).length === 0,
     `${await tid(wes.page, "search-team").count()} sides, ${await tid(wes.page, "search-staff").count()} staff`);
  await closeSearch(wes.page);

  const watcher = await open(); all.push(watcher);
  ok("a signed-in spectator is signed in", await signIn(watcher.page, "watcher@example.invalid"));
  await typeSearch(watcher.page, "westville");
  ok("a signed-in spectator finds a fixture (so the nothing below is not vacuous)", await tid(watcher.page, "search-match").count() >= 1);
  await closeSearch(watcher.page);
  for (const n of ["whitfield", "mkhize", "searchwalk"]) {
    const got = await findPlayers(watcher.page, n);
    ok(`...and searching "${n}" finds no boy`, got.length === 0, got.join(", "));
  }

  const out = await openDemo("spectator"); all.push(out);
  await typeSearch(out.page, "westville");
  ok("signed out, a spectator finds a fixture (so the nothing below is not vacuous)", await tid(out.page, "search-match").count() >= 1);
  await closeSearch(out.page);
  for (const n of ["pretorius", "whitfield", "th"]) {
    const got = await findPlayers(out.page, n);
    ok(`...and searching "${n}" finds no boy`, got.length === 0, got.join(", "));
  }

  // The seeded parent, signed in: the family app (step 4), whose bar has no search. Nothing to find with, so nothing
  // found: the box is not drawn and Ctrl+K opens nothing.
  const parent = await open(); all.push(parent);
  ok("the seeded parent is signed in, in the family app", await signIn(parent.page, "parent@example.invalid") && await tid(parent.page, "persona-bar").count() === 1);
  await parent.page.keyboard.press("Control+k");
  await parent.page.waitForTimeout(500);
  ok("...which offers no search: no button, and Ctrl+K opens no box",
     await tid(parent.page, "topbar-search").count() === 0 && await parent.page.locator(FIELD).count() === 0);
  // The demonstration's guardian is the only guardian with the box (a demonstration lays out the staff header).
  const guardian = await openDemo("guardian"); all.push(guardian);
  ok("the demonstration's guardian finds her own child", (await findPlayers(guardian.page, "pretorius")).join("|") === "Theo Pretorius");
  for (const n of ["whitfield", "theo", "th"]) {
    const got = await findPlayers(guardian.page, n);
    ok(`...and searching "${n}" finds no other boy`, got.every((x) => x === "Theo Pretorius"), got.join(", "));
  }
  const demoCoach = await openDemo("coach"); all.push(demoCoach);
  ok("a demonstration's coach still finds his squad", (await findPlayers(demoCoach.page, "whitfield")).includes("James Whitfield"));

  for (const [who, c] of [["coach", coach], ["director", dir], ["Westville coach", wes], ["spectator", watcher], ["signed out", out], ["parent", parent], ["guardian", guardian], ["demonstration coach", demoCoach]]) {
    ok(`the ${who}'s session raised no page errors`, c.errors.length === 0, c.errors.slice(0, 2).join(" · "));
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e);
} finally {
  await scrub().catch(() => {});
  for (const c of all) await c.ctx.close().catch(() => {});
  await browser.close();
  await pool.end();
  web.close();
  apiProc.kill();
}

if (apiErr.join("").match(/Error/)) console.log(apiErr.join("").slice(0, 1500));
console.log("\n" + "─".repeat(52));
console.log(`BROWSER SEARCH: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
