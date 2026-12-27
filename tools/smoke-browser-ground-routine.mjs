/**
 * Work on one strip, and the groundsman's own routine (docs/design/GROUND_STAFF.md §2.3, §2.4, slice 4; db/247), on
 * phones 390 wide, from signing in.
 *
 *   1. He signs in with no routine: SCRBRD says how it fills and suggests nothing. He logs a roll on strip 3 alone.
 *   2. Two matches' work logged before them, and he is offered it. He takes it.
 *   3. Today's task, one tap: done, with his usual amount. Undone, the pump is off: "Can't: pump off", never missed.
 *      Working again, and with no signal, one tap again: kept, then sent.
 *   4. It rained: he is asked about the water, and nothing is left out until he says so.
 *   5. He adds a line of his own, and takes one out.
 *   6. The director reads the routine, the work on the strip and the pump, by name, and cannot change the routine. The
 *      coach, a scorer, a parent, a pupil and the visiting school read none of it.
 *
 *   pnpm build && node tools/run-smoke-api.mjs browser-ground-routine
 * Screenshots go to $ROUTINE_SHOTS (default: ./ground-routine-shots).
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

const WEB_PORT = port(5384), API_PORT = port(8884);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
const SHOTS = process.env.ROUTINE_SHOTS || "ground-routine-shots";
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
/** The screen in both themes at 390, 360 and 320: targets, words, contrast, nothing cut off or over anything else. */
async function look(p, what, root, { tap = 63.9, floor = 14 } = {}) {
  for (const scheme of ["dark", "light"]) {
    await p.page.emulateMedia({ colorScheme: scheme });
    await p.page.waitForTimeout(250);
    await p.page.screenshot({ path: join(SHOTS, `${what.replace(/[^a-z0-9]+/gi, "-")}-${scheme}.png`), fullPage: true });
    for (const width of [320, 360, 390]) {
      await p.page.setViewportSize({ width, height: 844 });
      const a = await narrowAudit(p.page, { root, tap, floor });
      const small = a.small.filter((x) => !/<span ground-status-|"T20"/.test(x));
      const bad = [...a.sideways, ...a.offscreen, ...a.clipped, ...a.overlap, ...a.tiny, ...a.weak, ...small, ...await smallFieldType(p.page, { root })];
      ok(`${what}, ${scheme}, @${width}: ${tap > 60 ? 64 : 44}px targets, ${floor}px words, contrast, nothing cut off or overlapping`, a.found && bad.length === 0, bad.slice(0, 5).join(" · "));
    }
  }
}
const HIS = "routine.ground@example.invalid", VISITOR = "routine.visitor@example.invalid";
const HIS_SCREEN = '[data-testid="dayof-groundskeeper"]';
const post = async (path, token, body) => {
  const r = await fetch(API + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const tokenOf = async (email) => (await post("/api/auth/dev-login", null, { email, deviceId: "ground-routine" })).body.token;

try {
  await mkdir(SHOTS, { recursive: true });
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const [{ id: ground }] = await dbq(`insert into ground (school_id, name, end_a_name, end_b_name) values ($1, 'Routine Walk Oval', 'Pavilion End', 'School End') returning id`, [HIL]);
  const match = async (days, status, opponent) => (await dbq(
    `insert into match (school_id, team_code, opponent, ground_id, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, $3, (sa_today() + $4::int + time '09:00') at time zone 'Africa/Johannesburg', 'cricket', 'T20', 20, $5) returning id`, [HIL, opponent, ground, days, status]))[0].id;
  const person = async (school, email, name, role) => {
    const [{ id }] = await dbq(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`, [school, email, name, role]);
    await dbq(`insert into role_assignment (person_id, role, school_id) values ($1, $2, $3)`, [id, role, school]);
    return id;
  };
  const him = await person(HIL, HIS, "Routine Walk Groundsman", "facilities");
  await person(WES, VISITOR, "Routine Walk Visitor", "directorofsport");
  const [strip3] = await Promise.all([3, 4].map(async (n) => (await dbq(`insert into ground_strip (id, ground_id, kind, number, surface, state, state_since, said_by, said_at) values (gen_random_uuid(), $1, 'strip', $2, 'turf', 'in_use', sa_today() - 40, $3, now() - interval '40 days') returning id`, [ground, n, him]))[0].id));
  for (const [days, status] of [[-9, "complete"], [-2, "complete"], [3, "scheduled"]]) {
    const m = await match(days, status, `Routine Walk ${days}`);
    await dbq(`insert into match_strip (id, match_id, strip_id, said_by, said_at) values (gen_random_uuid(), $1, $2, $3, now() - interval '20 days')`, [m, strip3, him]);
  }
  const token = await tokenOf(HIS);
  const log = async (days, entry) => (await post(`/api/grounds/${ground}/work`, token, { key: crypto.randomUUID(), heldMs: 0, agoMs: days * 86400000, ...entry })).status;
  const water = { kind: "water", method: "sprinkler", stripId: strip3 }, roll = { kind: "roll", method: "heavy", stripId: strip3 };
  const onStrip = async (kind) => dbq(`select w.minutes, w.undone_at is not null as undone, w.said_at from ground_work w where w.strip_id = $1 and w.kind = $2 and w.done_at >= sa_today()::timestamp at time zone 'Africa/Johannesburg' order by w.said_at`, [strip3, kind]);
  const routineNow = async () => (await dbq(`select lines from ground_routine where ground_id = $1 and strip_id = $2 order by said_at desc limit 1`, [ground, strip3]))[0]?.lines ?? null;

  group("1. With no routine, SCRBRD suggests nothing; and he logs work on one strip");
  const gk = await open();
  const p = gk.page;
  const tap = async (id) => { await tid(p, id).first().tap(); await p.waitForTimeout(250); };
  const mine = p.locator(`[data-ground-id="${ground}"]`), top = tid(p, "gk-routine-today");
  const says = async (l) => (await l.innerText().catch(() => "")).replace(/\s+/g, " ");
  const opened = async () => { await tid(p, "dayof-groundskeeper").waitFor({ timeout: 12000 }); await top.waitFor({ timeout: 12000 }); };
  const openGround = async () => { await p.locator('[data-testid="gk-quiet"]', { hasText: "Routine Walk Oval" }).tap(); await p.waitForTimeout(300); };
  ok("he signs in", await signIn(p, HIS));
  await opened();
  ok("he has none, kindly said, and how it fills", /You have no routine yet, and that's fine\..*after two matches SCRBRD shows you what you did before them/.test(await says(top)), await says(top));
  ok("...and nothing is suggested", await top.locator('[data-testid="gk-routine-task"], [data-testid="gk-routine-line"]').count() === 0);
  ok("the line that says who reads him is on the screen he records on", (await says(tid(p, "gk-school-sees"))) === "The school sees what you record here, with your name.");
  await look(gk, "no routine", HIS_SCREEN);
  await openGround();
  await mine.locator('[data-testid="gk-open-square"]').tap(); await mine.locator('[data-testid="gk-strip-tile-strip-3"]').tap(); await tap("gk-strip-worked");
  const sheet = tid(p, "gk-strip-work");
  ok("on strip 3, the log for it alone, with no gauge", await until(async () => /What did you do to strip 3\?/.test(await says(sheet))) && await sheet.locator('[data-testid="gk-log-rain"]').count() === 0 && await sheet.locator('[data-testid="gk-log-roll"]').count() === 1);
  await sheet.locator('[data-testid="gk-log-roll"]').tap();
  ok("one tap: rolled, on that strip", await until(async () => (await onStrip("roll")).length === 1), JSON.stringify(await onStrip("roll")));
  ok("...in the strip's own history", await until(async () => /Rolled, strip 3/.test(await says(sheet))), await says(sheet));
  ok("...and in the ground's, which says which strip", await until(async () => /Rolled, strip 3/.test(await says(mine.locator('[data-testid="gk-log"]').first()))));
  await look(gk, "work on one strip", HIS_SCREEN);
  await sheet.locator('[data-testid="gk-log-open"]').first().tap(); await sheet.locator('[data-testid="gk-log-undo"]').tap();
  ok("undone there, and kept struck through", await until(async () => (await onStrip("roll"))[0].undone));
  await mine.locator('[data-testid="gk-log-mow"]').first().tap();
  ok("the square's own button is the whole square's still", await until(async () => (await dbq(`select strip_id from ground_work where ground_id = $1 and kind = 'mow'`, [ground]))[0]?.strip_id === null));
  await mine.locator('[data-testid="gk-open-routine"]').tap();
  ok("his routine is empty, and he may add to it", /It is yours to change\. The director and the office read it, with your name, and can't change it\..*Nothing in it yet/.test(await says(mine)));

  group("2. What he did before the last matches is offered, and he takes it");
  ok("two matches' work, logged as he did it", (await Promise.all([log(12, { ...water, minutes: 30 }), log(10, { ...roll, minutes: 20 }), log(5, { ...water, minutes: 25 }), log(3, { ...roll, minutes: 20 })])).every((x) => x === 200));
  await p.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  if (!(await tid(p, "dayof-groundskeeper").count())) await signIn(p, HIS);
  await opened();
  const offer = top.locator('[data-testid="gk-routine-offer"]');
  ok("he is asked, on his own home", await until(async () => /This is what you did before the last two matches on this strip\. Use it as your routine\?/.test(await says(offer))), await says(top));
  ok("...with what he did, the last amount, and nothing else", (await offer.locator('[data-testid="gk-routine-line"]').allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).join(" | ") === "3 days before: Water, sprinkler, 25 min | The day before: Roll, heavy roller, 20 min", (await offer.locator('[data-testid="gk-routine-line"]').allInnerTexts()).join(" | "));
  ok("nothing is his routine until he says so", await routineNow() === null && await top.locator('[data-testid="gk-routine-task"]').count() === 0);
  await look(gk, "the offer", HIS_SCREEN);
  await tap("gk-routine-use");
  ok("taken: two lines, from his log", await until(async () => (await routineNow())?.length === 2) && (await routineNow()).every((l) => l.from === "log"), JSON.stringify(await routineNow()));

  group("3. Today's task in one tap; the pump off; and no signal");
  const task = top.locator('[data-testid="gk-routine-task"]');
  ok("three days before the match, today is the water, and only that", await until(async () => await task.count() === 1) && /Water, sprinkler, 25 min.*Routine Walk Oval, strip 3 · for \w{3}, 1XI/.test(await says(task)), await says(top));
  await look(gk, "todays task", HIS_SCREEN);
  await task.tap();
  ok("one tap: done on that strip, with his usual amount", await until(async () => { const w = await onStrip("water"); return w.length === 1 && w[0].minutes === 25; }) && await until(async () => /Water, sprinkler, 25 min: done at \d\d:\d\d/.test(await says(top))), await says(top));
  await look(gk, "done", HIS_SCREEN);
  await tap("gk-routine-undo");
  ok("undone beside it, and it is there to do again", await until(async () => (await onStrip("water"))[0].undone) && await until(async () => await task.count() === 1));
  await openGround();
  await mine.locator('[data-testid="gk-stop-open"]').tap(); await tap("gk-stop-pump_off");
  await look(gk, "what stops the work", HIS_SCREEN);
  await tap("gk-stop-save");
  ok("the pump is off, since now", await until(async () => (await dbq(`select count(*)::int as n from ground_limit where ground_id = $1 and kind = 'pump_off' and ends_at is null`, [ground]))[0].n === 1));
  ok("the task says can't, and why", await until(async () => /Water, sprinkler, 25 min Can't: pump off/.test(await says(top))) && await task.count() === 0, await says(top));
  ok("nothing says he missed it, and the ground is not closed", !/missed|overdue|not done/i.test(await says(tid(p, "dayof-groundskeeper"))) && (await dbq(`select count(*)::int as n from ground_closure where ground_id = $1`, [ground]))[0].n === 0);
  await look(gk, "the pump is off", HIS_SCREEN);

  group("4. The director reads it, and cannot change it");
  const dir = await open(`/app/grounds/${ground}`);
  ok("the director signs in on a phone", await signIn(dir.page, "sarah@example.invalid"));
  const card = tid(dir.page, "ground-routine");
  await card.waitFor({ timeout: 12000 });
  ok("she reads the routine, and where each line came from", await until(async () => /The ground staff's routine It is theirs to change, and yours to read\..*Strip 3.*3 days before: Water, sprinkler, 25 min From the last matches here/.test(await says(card))), await says(card));
  ok("...by whom", /Last changed by Routine Walk Groundsman/.test(await says(card)));
  ok("...and the pump, since when and who said so", /Pump off Since .* Routine Walk Groundsman/.test(await says(card)), await says(card));
  ok("nothing on it changes the routine", await card.locator('[data-testid="gk-routine-add"], [data-testid="gk-routine-open"], [data-testid="gk-routine-use"], [data-testid="gk-routine-task"]').count() === 0);
  const dirToken = await tokenOf("sarah@example.invalid");
  const change = (t) => post(`/api/grounds/${ground}/routine`, t, { key: crypto.randomUUID(), stripId: strip3, lines: [], heldMs: 0 });
  ok("...and the server refuses her", (await change(dirToken)).status === 403 && (await routineNow()).length === 2);
  await look(dir, "the director's routine", '[data-testid="ground-routine"]', { tap: 43.9, floor: 12 });
  await dir.page.locator('[data-testid="ground-strips"] [data-testid="gk-strip-tile-strip-3"]').tap(); await dir.page.locator('[data-testid="gk-strip-worked"]').tap();
  ok("she reads what was done to strip 3, by name, and has no buttons to log it", await until(async () => /Watered, strip 3, sprinkler, 30 min/.test(await says(tid(dir.page, "gk-strip-work"))) && /Routine Walk Groundsman/.test(await says(tid(dir.page, "gk-strip-work")))) && await tid(dir.page, "gk-strip-work").locator('[data-testid="gk-log-roll"]').count() === 0, await says(tid(dir.page, "gk-strip-work")));
  await look(dir, "the director's strip", '[data-testid="ground-strips"]', { tap: 43.9, floor: 12 });

  group("5. Working again, no signal, the rain, and a line of his own");
  await tap("gk-stop-back");
  ok("working again, and the water is there to do", await until(async () => await task.count() === 1));
  await gk.ctx.setOffline(true);
  await task.tap();
  ok("with no signal, one tap: done, and kept on this phone", await until(async () => /done at \d\d:\d\d\. Kept on this phone/.test(await says(top))) && (await onStrip("water")).length === 1, await says(top));
  await gk.ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event("online")));
  ok("with signal, it goes, once", await until(async () => (await onStrip("water")).filter((w) => !w.undone).length === 1));
  await until(async () => await tid(p, "gk-routine-undo").count() === 1); await tap("gk-routine-undo"); await until(async () => await task.count() === 1);
  await mine.locator('[data-testid="gk-log-rain"]').first().tap();
  const rain = top.locator('[data-testid="gk-routine-rain"]');
  ok("he logs rain, and is asked", await until(async () => /Rain, \w{3} \d\d:\d\d\. Skip today's water on strip 3\?/.test(await says(rain))), await says(top));
  ok("...and the water is still there to do", await task.count() === 1);
  await look(gk, "the rain asks", HIS_SCREEN);
  await tap("gk-routine-rain-yes");
  ok("yes: left out, and it says why", await until(async () => /Water, sprinkler, 25 min: left out, because it rained/.test(await says(top))) && await task.count() === 0 && await rain.count() === 0, await says(top));
  await tap("gk-routine-after-all");
  ok("he changes his mind, and is not asked again", await until(async () => await task.count() === 1) && await rain.count() === 0);
  await mine.locator('[data-testid="gk-open-routine"]').tap();
  const place = mine.locator('[data-testid="gk-routine-place"][data-strip="3"]');
  await place.locator('[data-testid="gk-routine-add"]').tap(); await place.locator('[data-testid="gk-routine-add-mark"]').tap();
  ok("no number of days is put in for him", await place.locator('[data-testid="gk-log-save"]').isDisabled() && /Not said/.test(await says(place)));
  await place.locator('[data-testid="gk-log-before-more"]').tap(); await place.locator('[data-testid="gk-log-before-less"]').tap();
  await look(gk, "a line of his own", HIS_SCREEN);
  await place.locator('[data-testid="gk-log-save"]').tap();
  ok("creases, on the day: \"You set this\"", await until(async () => (await routineNow()).some((l) => l.kind === "mark" && l.before === 0 && l.from === "set")) && await until(async () => /On the day of the match, \w{3}: Mark, creases You set this/.test(await says(place))), await says(place));
  await place.locator('[data-testid="gk-routine-open"]').first().tap(); await place.locator('[data-testid="gk-routine-out"]').tap();
  ok("and the water taken out: today has nothing", await until(async () => !(await routineNow()).some((l) => l.kind === "water")) && await until(async () => /Nothing from your routine today\. Next: /.test(await says(top))), await says(top));
  ok("every routine he had is kept", (await dbq(`select count(*)::int as n from ground_routine where ground_id = $1`, [ground]))[0].n === 3);
  await look(gk, "his routine", HIS_SCREEN);

  group("6. Who does not read it");
  for (const [who, email] of [["the home coach", "coach@example.invalid"], ["the scorer", "scorer@example.invalid"], ["a parent", "parent@example.invalid"], ["a pupil", "pillay@example.invalid"], ["the visiting director", VISITOR]]) {
    const x = await open(`/app/grounds/${ground}`);
    ok(`${who} signs in`, await signIn(x.page, email));
    await afterReads(x.page, 1500);
    // (the visiting director's page is her own school's ground, with its own empty card)
    ok(`${who} is shown no routine of it`, (who === "the visiting director" || await tid(x.page, "ground-routine").count() === 0) && !/Water, sprinkler|Roll, heavy|From (your|the) last matches/.test(await text(x.page)) && !/Pump off|Routine Walk Groundsman/.test(await text(x.page)));
    const t = await tokenOf(email), r = await fetch(`${API}/api/ground-routine?groundId=${ground}`, { headers: { authorization: `Bearer ${t}` } });
    ok("...and refused it, to read or to change", r.status === 403 && (await change(t)).status === 403, String(r.status));
    ok(`no console errors (${who})`, x.errors.length === 0, x.errors.join(" | ")); await x.ctx.close();
  }
  const NO = /ERR_INTERNET_DISCONNECTED|Failed to fetch/;
  for (const [who, x] of [["the groundsman", gk], ["the director", dir]]) {
    const e = x.errors.filter((m) => !NO.test(m));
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
  console.log(`BROWSER GROUND ROUTINE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
