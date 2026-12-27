/**
 * The ground staff's log (docs/design/GROUND_STAFF.md slice 2; db/231), on phones 390 wide, from signing in.
 *
 *   1. The groundsman records ten things with no signal; another man signs in on the same phone and sends none of
 *      them; he signs in again with signal: ten rows, in the order he tapped, with the times he did them, once each.
 *   2. He undoes one. He sprays, and everyone at the school is told to keep off, until the time he sets, and then not.
 *   3. The match-day list is ticked from what he logged; he taps the rest.
 *   4. The next day he corrects one: both are kept. "Same as yesterday" does it again.
 *   5. The director reads what was done, when and by whom; the office enters one for him, and it shows both names.
 *   6. A parent, a pupil and the visiting school are shown no log, and refused it when they ask.
 *
 *   pnpm build && node tools/run-smoke-api.mjs browser-ground-log
 * Screenshots go to $LOG_SHOTS (default: ./ground-log-shots).
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { narrowAudit, smallFieldType } from "./a11y-narrow.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5381), API_PORT = port(8881);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
const SHOTS = process.env.LOG_SHOTS || "ground-log-shots";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });
async function open(path = "/") {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: "light" });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (page) => page.$eval("body", (el) => el.innerText);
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
  if (!(await click(page, new RegExp(email.replace(/[.]/g, "\\.")), 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await tid(page, "os-main").count()) > 0;
}
const until = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
/** The screen in both themes at 390 and 320: targets, words, contrast, nothing cut off or over anything else. */
async function look(p, what, root, { tap = 63.9, floor = 14 } = {}) {
  for (const scheme of ["dark", "light"]) {
    await p.page.emulateMedia({ colorScheme: scheme });
    await p.page.waitForTimeout(250);
    await p.page.screenshot({ path: join(SHOTS, `${what.replace(/[^a-z0-9]+/gi, "-")}-${scheme}.png`), fullPage: true });
    for (const width of [320, 390]) {
      await p.page.setViewportSize({ width, height: 844 });
      const a = await narrowAudit(p.page, { root, tap, floor });
      const small = a.small.filter((x) => !/<span ground-status-|"T20"/.test(x));
      const bad = [...a.sideways, ...a.offscreen, ...a.clipped, ...a.overlap, ...a.tiny, ...a.weak, ...small, ...await smallFieldType(p.page, { root })];
      ok(`${what}, ${scheme}, @${width}: ${tap > 60 ? 64 : 44}px targets, ${floor}px words, contrast, nothing cut off or overlapping`, a.found && bad.length === 0, bad.slice(0, 5).join(" · "));
    }
  }
}
const HIS = "loggs.ground@example.invalid", OTHER = "loggs.second@example.invalid", OFFICE = "loggs.office@example.invalid", VISITOR = "loggs.visitor@example.invalid";
const HIS_SCREEN = '[data-testid="dayof-groundskeeper"]';

try {
  await mkdir(SHOTS, { recursive: true });
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const [{ id: ground }] = await dbq(`insert into ground (school_id, name) values ($1, 'Log Walk Oval') returning id`, [HIL]);
  const [{ id: match }] = await dbq(
    `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, '1XI', 'Westville Boys'' High', $3, date_trunc('minute', now()) + interval '20 hours', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, WES, ground]);
  const [{ day }] = await dbq(`select (starts_at at time zone 'Africa/Johannesburg')::date::text as day from match where id = $1`, [match]);
  const person = async (school, email, name, role) => {
    const [{ id }] = await dbq(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`, [school, email, name, role]);
    await dbq(`insert into role_assignment (person_id, role, school_id) values ($1, $2, $3)`, [id, role, school]);
    return id;
  };
  const hisId = await person(HIL, HIS, "Log Walk Groundsman", "facilities");
  await person(HIL, OTHER, "Log Walk Second Man", "facilities");
  await person(HIL, OFFICE, "Log Walk Office", "sportsadmin");
  await person(WES, VISITOR, "Log Walk Visitor", "directorofsport");
  const rows = async () => dbq(`select w.id, kind, part, method, minutes, answer, done_at, said_at, received_at, undone_at, corrects, done_by, entered_by, keep_off_until from ground_work w where ground_id = $1 order by done_at, received_at`, [ground]);
  const record = async () => (await dbq(`select roller, last_rolled::text, last_mown::text from ground_condition where ground_id = $1`, [ground]))[0] ?? null;

  group("1. Ten things done with no signal, on his own phone");
  const gk = await open();
  ok("he signs in", await signIn(gk.page, HIS));
  await tid(gk.page, "dayof-groundskeeper").waitFor({ timeout: 12000 });
  // A ground with nothing on today is one line; it opens out to the same buttons.
  const quiet = gk.page.locator('[data-testid="gk-quiet"]', { hasText: "Log Walk Oval" });
  const opened = async () => { if (!(await tid(gk.page, "gk-log").count())) await quiet.tap(); await tid(gk.page, "gk-log").first().waitFor({ timeout: 8000 }); };
  await opened();
  const tap = async (id) => { await tid(gk.page, id).first().tap(); await gk.page.waitForTimeout(250); };
  ok("the screen says who reads it, beside the buttons", /The director reads what you did and when, with your name/.test(await tid(gk.page, "gk-log-reads").innerText()));
  ok("eight picture buttons", await gk.page.locator('[data-testid="gk-log"] button:has(svg)').count() === 8);
  await look(gk, "his log", HIS_SCREEN);
  await gk.ctx.setOffline(true);
  // Held, a button opens the rest; and Details does it for whoever cannot hold.
  // (a mouse does not scroll: his work for today, above the grounds, has put the buttons lower: db/247)
  await tid(gk.page, "gk-log-roll").evaluate((el) => el.scrollIntoView({ block: "center" })); await gk.page.waitForTimeout(200);
  const box = await tid(gk.page, "gk-log-roll").boundingBox();
  await gk.page.mouse.move(box.x + 20, box.y + 20); await gk.page.mouse.down(); await gk.page.waitForTimeout(700); await gk.page.mouse.up(); await gk.page.waitForTimeout(200);
  ok("held, Roll asks the rest and records nothing yet", await tid(gk.page, "gk-log-form").count() === 1 && await tid(gk.page, "gk-log-row").count() === 0);
  await look(gk, "his roller details", HIS_SCREEN);
  await tap("gk-log-method-heavy"); await tap("gk-log-minutes-more"); await tap("gk-log-minutes-more"); await tap("gk-log-save");
  await tap("gk-log-details"); await tap("gk-log-water");
  await tap("gk-log-method-sprinkler"); await tap("gk-log-save");
  const TAPS = ["mow", "covers", "mark", "repair", "feed_spray", "rain", "roll", "covers"];
  for (const k of TAPS) { await tap(`gk-log-${k}`); await gk.page.waitForTimeout(350); }
  await tap("gk-log-all");
  ok("ten entries on his screen, each kept on this phone", await gk.page.locator('[data-testid="gk-log-row"][data-state="kept"]').count() === 10, String(await tid(gk.page, "gk-log-row").count()));
  ok("...none of them on the server", (await rows()).length === 0);
  ok("one more tap of Roll is how he did it last: heavy, 20 minutes", /Rolled, heavy roller, 20 min/.test(await tid(gk.page, "gk-log-row").nth(1).innerText()), await tid(gk.page, "gk-log-row").nth(1).innerText());
  await look(gk, "his ten kept", HIS_SCREEN);

  group("...another man on the same phone sends none of them");
  const signOut = async () => { await tid(gk.page, "header-account").tap(); await tid(gk.page, "header-signout").tap(); return until(async () => (await tid(gk.page, "os-main").count()) === 0); };
  ok("he signs out with no signal", await signOut());
  await gk.ctx.setOffline(false); await gk.page.waitForTimeout(2500);
  ok("signed out, with signal, nothing goes", (await rows()).length === 0);
  await gk.page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  ok("the second man signs in", await signIn(gk.page, OTHER));
  await tid(gk.page, "dayof-groundskeeper").waitFor({ timeout: 12000 });
  await opened(); await gk.page.waitForTimeout(1500);
  ok("he is shown none of the first man's", await tid(gk.page, "gk-log-row").count() === 0);
  ok("...and none is sent as him", (await rows()).length === 0);
  await signOut();
  await gk.page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  ok("he signs in again, with signal", await signIn(gk.page, HIS));
  await tid(gk.page, "dayof-groundskeeper").waitFor({ timeout: 12000 });
  ok("ten rows", await until(async () => (await rows()).length === 10), String((await rows()).length));
  const ten = await rows();
  ok("...in the order he did them", ten.map((r) => r.kind).join() === ["roll", "water", ...TAPS].join(), ten.map((r) => r.kind).join());
  ok("...all his", ten.every((r) => r.done_by === hisId && r.entered_by === hisId));
  ok("...with the time he did them, not the time they arrived", ten.every((r) => r.received_at - r.done_at > 5000 && Math.abs(r.done_at - r.said_at) < 5) && ten.every((r, i) => i === 0 || r.done_at > ten[i - 1].done_at), JSON.stringify(ten.map((r) => r.received_at - r.done_at)));
  ok("...covers on, then off", ten.filter((r) => r.kind === "covers").map((r) => r.method).join() === "on,off");
  const [{ today }] = await dbq(`select sa_today()::text as today`);
  ok("the ground's own record follows: rolled and mown", (await record())?.roller === "heavy" && (await record())?.last_mown === today, JSON.stringify(await record()));

  group("2. He undoes one, and children are told to keep off what he sprayed");
  await opened();
  await until(async () => (await gk.page.locator('[data-testid="gk-log-row"][data-state="sent"]').count()) > 0);
  await tap("gk-log-all");
  const rowOf = (kind) => gk.page.locator(`[data-testid="gk-log-row"][data-id="${ten.find((r) => r.kind === kind).id}"]`);
  await rowOf("mow").locator('[data-testid="gk-log-open"]').tap(); await rowOf("mow").locator('[data-testid="gk-log-undo"]').tap();
  ok("undone on the server, and kept", await until(async () => (await rows()).find((r) => r.kind === "mow").undone_at != null) && (await rows()).length === 10);
  ok("...struck through on his screen", await rowOf("mow").getAttribute("data-state") === "undone" && /Undone at/.test(await rowOf("mow").innerText()));
  ok("...and the ground's record is put back", (await record()).last_mown === null);
  const own = await tid(gk.page, "gk-keep-off").innerText();
  ok("sprayed with no time given: he is told so, and not to ask himself", /^\s*(Fed or sprayed|Sprayed) \w{3} \d\d:\d\d\. You gave no time to keep off until\./.test(own) && !/Ask the groundsman/.test(own), own);
  const mum = await open(`/app/matches/${match}`);
  ok("a parent signs in", await signIn(mum.page, "parent@example.invalid"));
  await tid(mum.page, "keep-off").first().waitFor({ timeout: 10000 }).catch(() => {});
  ok("the fixture's page tells a parent to ask first", /Ask the groundsman before using this field/.test(await tid(mum.page, "keep-off").first().innerText().catch(() => "")));
  await rowOf("feed_spray").locator('[data-testid="gk-log-open"]').tap(); await rowOf("feed_spray").locator('[data-testid="gk-log-correct"]').tap();
  await tap("gk-log-method-sprayed");
  const safe = tid(gk.page, "gk-log-safe").last();
  const safeWords = (await safe.innerText()).trim();
  await safe.tap(); await look(gk, "his spray", HIS_SCREEN); await tap("gk-log-save");
  ok("he sets the time children may walk on it", await until(async () => (await rows()).some((r) => r.keep_off_until)));
  const coach = await open();
  ok("the home coach signs in", await signIn(coach.page, "coach@example.invalid"));
  await tid(coach.page, "keep-off").first().waitFor({ timeout: 12000 }).catch(() => {});
  const said = (await tid(coach.page, "keep-off").first().innerText().catch(() => "")).trim();
  ok("the coach's match day says until when", new RegExp(`^Sprayed \\w{3} \\d\\d:\\d\\d: keep off until ${safeWords}\\.$`).test(said), `${said} / ${safeWords}`);
  ok("...on the match-day card itself", (await tid(coach.page, "day-matchday").filter({ has: tid(coach.page, "keep-off") }).count()) + (await tid(coach.page, "day-next-card").filter({ has: tid(coach.page, "keep-off") }).count()) > 0);
  await coach.page.screenshot({ path: join(SHOTS, "coach-keep-off.png"), fullPage: true });
  await click(coach.page, /^To resolve$/); await tid(coach.page, `readiness-fixture-${match}`).waitFor({ timeout: 8000 }).catch(() => {});
  ok("...and in his queue, on the fixture", (await tid(coach.page, `readiness-fixture-${match}`).locator('[data-testid="keep-off"]').innerText().catch(() => "")).trim() === said);

  group("3. The match-day list, ticked from what he logged");
  await tid(gk.page, `gk-day-${day}`).tap(); await gk.page.waitForTimeout(500);
  await tap("gk-ready-list");
  const line = (l) => tid(gk.page, `gk-ready-${l}`);
  ok("the boundary, the pitch and the covers are ticked by the log", (await Promise.all(["boundary", "pitch", "covers"].map((l) => line(l).getAttribute("data-answer")))).join() === "ok,ok,ok", await tid(gk.page, "gk-ready-lines").innerText());
  ok("...and say what he did", /Marked, creases and boundary \w{3} \d\d:\d\d · You/.test(await line("boundary").innerText()), await line("boundary").innerText());
  ok("the outfield is not: the mowing was undone", await line("outfield").getAttribute("data-answer") === "");
  await tap("gk-ready-toilets-ok"); await tap("gk-ready-ambulance-not_ok");
  ok("a blocked way in for an ambulance tells him to say so now", await tid(gk.page, "gk-ready-shut").count() === 1);
  ok("his answers are held, by him", await until(async () => (await rows()).filter((r) => r.kind === "check").length === 2) && await line("toilets").getAttribute("data-answer") === "ok");
  await look(gk, "his match-day list", HIS_SCREEN);
  await tap("gk-ready-ambulance-ok");
  ok("...cleared by his next answer", await until(async () => (await tid(gk.page, "gk-ready-shut").count()) === 0));

  group("4. The next day: corrected, not undone; and the same as yesterday");
  // Night falls: what he did is moved a day back, as the owner, with the log's own guard lifted for it.
  await until(async () => (await rows()).filter((r) => r.kind === "check").length === 3);
  await dbq(`begin; alter table ground_work disable trigger ground_work_kept;
    update ground_work set done_at = done_at - interval '1 day', said_at = said_at - interval '1 day', undone_at = undone_at - interval '1 day' where ground_id = '${ground}';
    alter table ground_work enable always trigger ground_work_kept; commit`);
  await gk.page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  ok("he signs in the next day", await signIn(gk.page, HIS));
  await tid(gk.page, "dayof-groundskeeper").waitFor({ timeout: 12000 });
  await opened(); await tid(gk.page, "gk-log-earlier").waitFor({ timeout: 8000 }); await tap("gk-log-earlier");
  await rowOf("water").locator('[data-testid="gk-log-open"]').tap();
  ok("yesterday's can't be undone, only corrected", await rowOf("water").locator('[data-testid="gk-log-undo"]').count() === 0 && await rowOf("water").locator('[data-testid="gk-log-correct"]').count() === 1);
  await rowOf("water").locator('[data-testid="gk-log-correct"]').tap();
  ok("the form starts from what he said", await tid(gk.page, "gk-log-method-sprinkler").getAttribute("aria-pressed") === "true");
  await tap("gk-log-method-by_hand"); await tap("gk-log-save");
  ok("a new entry that names the old one, both kept, the time it was done unmoved", await until(async () => (await rows()).some((r) => r.corrects === ten[1].id))
     && (await rows()).filter((r) => r.kind === "water").map((r) => r.method).sort().join() === "by_hand,sprinkler");
  const [w1, w2] = (await rows()).filter((r) => r.kind === "water");
  ok("...at the same time", +w1.done_at === +w2.done_at);
  ok("...the old one struck through on his screen", await until(async () => await rowOf("water").getAttribute("data-state") === "corrected"));
  await look(gk, "his earlier days", HIS_SCREEN);
  await tap("gk-same");
  const sames = await tid(gk.page, "gk-same-row").allInnerTexts();
  ok("the same as yesterday offers what stands, with the correction, and no rain or covers", sames.some((s) => /Watered, by hand/.test(s)) && !sames.some((s) => /Rain|Covers|sprinkler/i.test(s)), sames.join(" / "));
  await look(gk, "his same as yesterday", HIS_SCREEN);
  const ticked = await gk.page.locator('[data-testid="gk-same-row"][aria-pressed="true"]').count();
  const before = (await rows()).length;
  await tap("gk-same-save");
  ok("one tap records the ticked ones, done now; the spray is not among them", await until(async () => (await rows()).length === before + ticked) && (await rows()).slice(-ticked).every((r) => Date.now() - r.done_at < 60000 && r.kind !== "feed_spray"), `${ticked}`);
  await tap("gk-safe-now");
  ok("he says it is safe, and nobody is told to keep off", await until(async () => (await tid(gk.page, "gk-keep-off").count()) === 0));
  await mum.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await mum.page.waitForTimeout(1200);
  ok("...the parent's page has no such line", await tid(mum.page, "keep-off").count() === 0);

  group("5. The director reads it by name; the office enters one for him");
  const dir = await open(`/app/grounds/${ground}`);
  ok("the director signs in on a phone", await signIn(dir.page, "sarah@example.invalid"));
  const card = tid(dir.page, "ground-log");
  await card.waitFor({ timeout: 12000 });
  await until(async () => /Rolled/.test(await card.innerText()));
  const read = await card.innerText();
  ok("what was done, when and by whom", /Rolled, heavy roller, 20 min\s+\w{3} \d\d:\d\d|Rolled, heavy roller, 20 min\s+\d\d:\d\d · Log Walk Groundsman/.test(read) && (read.match(/Log Walk Groundsman/g) ?? []).length > 10, read.slice(0, 600));
  ok("...what was undone and corrected, struck through and said", /Undone at \d\d:\d\d/.test(read) && /Corrected\./.test(read) && /Corrects: Watered, sprinkler/.test(read));
  const ready = await tid(dir.page, "ground-log-ready").innerText().catch(() => "");
  ok("...the match-day list, ticked from today's work", /Match-day list, tomorrow|Match-day list, today/.test(ready) && /Pitch: OK · Rolled/.test(ready) && /Boundary marked: OK/.test(ready), ready);
  ok("...and what he looked at", /Toilets: OK/.test(read) && /Way in for an ambulance: OK/.test(read));
  ok("...no place he was, and nothing counted against him", !/location|GPS|missed|not done|overdue/i.test(read));
  await look(dir, "the director's page", '[data-testid="ground-log"]', { tap: 43.9, floor: 12 });
  await dir.page.screenshot({ path: join(SHOTS, "director.png"), fullPage: true });
  const off = await open(`/app/grounds/${ground}`);
  ok("the office signs in on a phone", await signIn(off.page, OFFICE));
  await tid(off.page, "ground-log-enter").waitFor({ timeout: 12000 });
  await tid(off.page, "ground-log-enter").tap();
  await tid(off.page, "ground-log-who").first().waitFor({ timeout: 8000 });
  ok("no button to tap until she says who did it", await tid(off.page, "gk-log-water").count() === 0);
  await off.page.locator('[data-testid="ground-log-who"]', { hasText: "Log Walk Groundsman" }).tap();
  const twoAgo = new Date(Date.now() - 26 * 3600000 + 2 * 3600000).toISOString().slice(0, 16);
  await tid(off.page, "ground-log-when").fill(twoAgo);
  await look(off, "the office entering it", '[data-testid="ground-log"]', { tap: 43.9, floor: 12 });
  await tid(off.page, "gk-log-repair").tap();
  ok("entered", await until(async () => (await rows()).some((r) => r.kind === "repair" && r.entered_by !== hisId)));
  const hers = (await rows()).find((r) => r.kind === "repair" && r.entered_by !== hisId);
  ok("...as his work, at the time she gave", hers.done_by === hisId && Math.abs(hers.done_at - Date.parse(`${twoAgo}:00+02:00`)) < 60000, JSON.stringify(hers));
  await tid(off.page, "ground-log-who-other").tap(); await tid(off.page, "ground-log-name").fill("Mr Log Walk"); await tid(off.page, "gk-log-mark").tap();
  ok("...and one for a man with no account", await until(async () => (await rows()).some((r) => r.kind === "mark" && r.done_by === null)));
  await tid(off.page, "ground-log-done").tap(); await off.page.waitForTimeout(500);
  const both = await tid(off.page, "ground-log").innerText();
  ok("both rows show both names", /Log Walk Groundsman, entered by you/.test(both) && /Mr Log Walk, entered by you/.test(both), both.slice(0, 500));
  await dir.page.goto(`http://localhost:${WEB_PORT}/app/grounds/${ground}`, { waitUntil: "networkidle" }); await signIn(dir.page, "sarah@example.invalid"); await until(async () => /entered by Log Walk Office/.test(await card.innerText().catch(() => "")));
  ok("...and the director reads both", /Log Walk Groundsman, entered by Log Walk Office/.test(await card.innerText()));

  group("6. A parent, a pupil and the visiting school are refused");
  for (const [who, email] of [["a parent", "parent@example.invalid"], ["a pupil", "pillay@example.invalid"], ["the visiting director", VISITOR], ["the visiting coach", "coach.wes@example.invalid"]]) {
    const p = await open(`/app/grounds/${ground}`);
    ok(`${who} signs in`, await signIn(p.page, email));
    await afterReads(p.page, 1500);
    const seen = await text(p.page);
    ok(`${who} is shown no log of it`, !/Rolled, heavy|Log Walk Groundsman|Log Walk Office/.test(seen) && !(await tid(p.page, "ground-log").filter({ hasText: "Rolled" }).count()));
    const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "ground-log" }) })).json();
    const r = await fetch(`${API}/api/ground-work?groundId=${ground}`, { headers: { authorization: `Bearer ${token}` } });
    ok(`...and refused when it is asked for`, r.status === 403, String(r.status));
    ok(`no console errors (${who})`, p.errors.length === 0, p.errors.join(" | ")); await p.ctx.close();
  }
  const NO = /ERR_INTERNET_DISCONNECTED|Failed to fetch/;
  for (const [who, p] of [["the groundsman", gk], ["the parent", mum], ["the coach", coach], ["the director", dir], ["the office", off]]) {
    const e = p.errors.filter((x) => !NO.test(x));
    ok(`no console errors (${who})`, e.length === 0, e.join(" | "));
  }
} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (apiErr.length) console.log(apiErr.join("").slice(-1500));
} finally {
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  apiProc.kill();
  web.close();
  console.log("\n" + "─".repeat(52));
  console.log(`BROWSER GROUND LOG: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
