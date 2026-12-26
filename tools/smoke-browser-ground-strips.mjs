/**
 * The strips of the square (docs/design/GROUND_STAFF.md slice 3; db/234), on phones 390 wide, from signing in.
 *
 *   1. The groundsman draws his square once: three strips, one of them with no signal, and a net lane.
 *   2. He chooses strip 2 for Saturday's match. An over is scored there: "Played on today: 1 over".
 *   3. It was strip 3: he puts it right, both choices are kept, and the over is on strip 3.
 *   4. He rests a strip until the day he says; it is told of when he chooses it, and never refused, and nothing is closed.
 *   5. He retires a strip, and brings it back.
 *   6. The director reads the strips, both choices and by whom; the home coach reads the strips and their overs, and no
 *      name. A scorer, a parent, a pupil and the visiting school are shown none, and refused when they ask.
 *
 *   pnpm build && node tools/run-smoke-api.mjs browser-ground-strips
 * Screenshots go to $STRIP_SHOTS (default: ./ground-strip-shots).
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
import { scoreAnOver } from "./walk-over.mjs";

const WEB_PORT = port(5383), API_PORT = port(8883);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
const SHOTS = process.env.STRIP_SHOTS || "ground-strip-shots";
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
const HIS = "strips.ground@example.invalid", VISITOR = "strips.visitor@example.invalid";
const HIS_SCREEN = '[data-testid="dayof-groundskeeper"]';
const post = async (path, token, body) => {
  const r = await fetch(API + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const tokenOf = async (email) => (await post("/api/auth/dev-login", null, { email, deviceId: "ground-strips" })).body.token;

try {
  await mkdir(SHOTS, { recursive: true });
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const [{ id: ground }] = await dbq(`insert into ground (school_id, name, end_a_name, end_b_name) values ($1, 'Strip Walk Oval', 'Pavilion End', 'School End') returning id`, [HIL]);
  const [{ id: match }] = await dbq(
    `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, '1XI', 'Westville Boys'' High', $3, (sa_today() + 2 + time '09:00') at time zone 'Africa/Johannesburg', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, WES, ground]);
  const [{ day, dow }] = await dbq(`select (sa_today() + 2)::text as day, to_char(sa_today() + 2, 'Dy') as dow`);
  const person = async (school, email, name, role) => {
    const [{ id }] = await dbq(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`, [school, email, name, role]);
    await dbq(`insert into role_assignment (person_id, role, school_id) values ($1, $2, $3)`, [id, role, school]);
  };
  await person(HIL, HIS, "Strip Walk Groundsman", "facilities");
  await person(WES, VISITOR, "Strip Walk Visitor", "directorofsport");
  const rows = async () => dbq(`select id, kind, number, state, surface, rest_until::text from ground_strip where ground_id = $1 order by kind desc, number`, [ground]);
  const choices = async () => dbq(`select s.number from match_strip c left join ground_strip s on s.id = c.strip_id where c.match_id = $1 order by c.said_at, c.received_at`, [match]);

  group("1. He draws his square, once");
  const gk = await open();
  const p = gk.page;
  const tap = async (id) => { await tid(p, id).first().tap(); await p.waitForTimeout(250); };
  const opened = async (when) => {
    await tid(p, "dayof-groundskeeper").waitFor({ timeout: 12000 });
    if (when) await tap(`gk-day-${when}`);
    if (!(await p.locator(`[data-testid="gk-ground"][data-ground-id="${ground}"]`).count())) await p.locator('[data-testid="gk-quiet"]', { hasText: "Strip Walk Oval" }).tap();
    await p.waitForTimeout(300);
  };
  const mine = p.locator(`[data-ground-id="${ground}"]`);
  const line = async (n, kind = "strip") => (await mine.locator(`[data-testid="gk-strip-line"][data-strip="${kind}-${n}"]`).innerText().catch(() => "")).replace(/\s+/g, " ");
  ok("he signs in", await signIn(p, HIS));
  await opened(day);
  ok("with no strips down, the fixture asks him nothing about one", await mine.locator('[data-testid="gk-strip"]').count() === 0);
  await mine.locator('[data-testid="gk-open-square"]').tap();
  ok("he is told who reads them", /Your coaches, the director and the office read the strips\. The visiting school does not\./.test(await tid(p, "gk-strips-reads").innerText()));
  await tap("gk-strip-add");
  ok("the first is number 1, on turf", /Add strip 1/.test(await tid(p, "gk-strip-save").innerText()) && await tid(p, "gk-strip-surface-turf").getAttribute("aria-pressed") === "true");
  await tap("gk-strip-save");
  ok("the next is offered at once", await until(async () => /Add strip 2/.test(await tid(p, "gk-strip-save").innerText())));
  await tap("gk-strip-save"); await until(async () => (await rows()).length === 2);
  await gk.ctx.setOffline(true);
  await tap("gk-strip-save");
  ok("with no signal the third is on his screen, kept on this phone", await until(async () => /Kept on this phone/.test(await line(3))), await line(3));
  ok("...and not on the server", (await rows()).length === 2);
  await look(gk, "adding strips", HIS_SCREEN);
  await gk.ctx.setOffline(false);
  await p.evaluate(() => window.dispatchEvent(new Event("online")));
  ok("with signal, it goes", await until(async () => (await rows()).length === 3));
  await tap("gk-strip-cancel");
  await tap("gk-lane-add"); await tap("gk-strip-surface-artificial"); await tap("gk-strip-save"); await tap("gk-strip-cancel");
  ok("a net lane, of artificial grass", await until(async () => (await rows()).some((r) => r.kind === "lane" && r.surface === "artificial")) && await until(async () => /Lane 1 · Artificial\. In use\./.test(await line(1, "lane"))), await line(1, "lane"));
  ok("the square is drawn between its two ends", /Pavilion End[\s\S]*School End/.test(await tid(p, "gk-square-strip").innerText()) && await mine.locator('[data-testid^="gk-strip-tile-strip-"]').count() === 3);
  ok("a strip nobody has played on says so, and is not called fresh", /Not played on in the last year/.test(await line(1)) && !/fresh/i.test(await mine.innerText()));
  await look(gk, "his square", HIS_SCREEN);

  group("2. He chooses strip 2 for the match, and an over is scored on it");
  const strip = mine.locator('[data-testid="gk-strip"]');
  await strip.locator('[data-testid="gk-strip-which"]').tap();
  await look(gk, "which strip", HIS_SCREEN);
  await strip.locator('[data-testid="gk-strip-pick-2"]').tap();
  ok("on strip 2, on the fixture", await until(async () => (await choices()).length === 1) && /On strip 2/.test(await strip.innerText()), await strip.innerText());
  ok("...and on the square: down for that match", await until(async () => new RegExp(`Strip 2 · Down for ${dow}, 1XI\\.`).test(await line(2))), await line(2));
  await mine.locator('[data-testid="gk-strip-tile-strip-2"]').tap();
  ok("with that match to come, it can't be retired, and he is told why", /It is down for .*1XI\. Put that match on another strip/.test(await tid(p, "gk-strip-held").innerText().catch(() => "")) && await tid(p, "gk-strip-retire").count() === 0);
  await tap("gk-strip-cancel");
  // Match day comes.
  await dbq(`update match set starts_at = now() where id = $1`, [match]);
  const over = await scoreAnOver(post, await tokenOf("scorer@example.invalid"), match, "ground-strips");
  ok("the scorer's over: a wide, one undone, and six", over.accepted === over.sent, over.said);
  await p.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  ok("he signs in on match day", await signIn(p, HIS));
  await opened();
  await mine.locator('[data-testid="gk-open-square"]').tap();
  ok("1 over on strip 2", await until(async () => /Strip 2 · Played on today: 1 over\./.test(await line(2))), await line(2));
  ok("...and none on the others", /Not played on in the last year/.test(await line(1)) && /Not played on in the last year/.test(await line(3)));

  group("3. It was strip 3: he puts it right");
  await strip.locator('[data-testid="gk-strip-which"]').tap(); await strip.locator('[data-testid="gk-strip-pick-3"]').tap();
  ok("on strip 3", await until(async () => (await choices()).length === 2) && await until(async () => /On strip 3/.test(await strip.innerText())), await strip.innerText());
  ok("...the first choice kept, struck through, with his name", (await strip.locator('[data-testid="gk-strip-said"] li').count()) === 2 && /Strip 3, Strip Walk Groundsman[\s\S]*Strip 2, Strip Walk Groundsman/.test(await strip.innerText())
     && await strip.locator('[data-testid="gk-strip-said"] li').nth(1).evaluate((el) => getComputedStyle(el).textDecorationLine) === "line-through");
  ok("the over is on strip 3, and off strip 2", await until(async () => /1 over\./.test(await line(3)) && /Not played on/.test(await line(2))), `${await line(3)} / ${await line(2)}`);
  await look(gk, "put right", HIS_SCREEN);

  group("4. A strip rested until the day he says");
  const tile = (n) => mine.locator(`[data-testid="gk-strip-tile-strip-${n}"]`);
  await tile(1).tap(); await tap("gk-strip-state-resting"); await tap("gk-strip-week-more"); await tap("gk-strip-week-more"); await tap("gk-strip-day-more");
  await look(gk, "his strip", HIS_SCREEN);
  await tap("gk-strip-save");
  ok("nine days, by his own taps", await until(async () => (await dbq(`select rest_until - sa_today() as n from ground_strip where ground_id = $1 and number = 1 and kind = 'strip'`, [ground]))[0].n === 9));
  ok("the square says it is resting, and until when", /Resting until/.test(await line(1)) && await tile(1).getAttribute("data-tone") === "amber");
  await strip.locator('[data-testid="gk-strip-which"]').tap();
  ok("choosing, he is told", /is resting until .*You can still use it/.test(await strip.locator('[data-testid="gk-strip-pick-1"]').innerText()));
  await strip.locator('[data-testid="gk-strip-pick-1"]').tap();
  ok("...and it is his to choose", await until(async () => (await choices()).at(-1).number === 1) && /On strip 1[\s\S]*resting until/.test(await strip.innerText()));
  ok("nothing is closed by it", (await dbq(`select count(*)::int as n from ground_closure where ground_id = $1`, [ground]))[0].n === 0 && !/Closed/.test(await mine.innerText()));
  await strip.locator('[data-testid="gk-strip-which"]').tap(); await strip.locator('[data-testid="gk-strip-pick-3"]').tap(); await until(async () => (await choices()).at(-1).number === 3);

  group("5. He retires a strip, and brings it back");
  await tile(2).tap(); await tap("gk-strip-retire");
  ok("retired, and off the square", await until(async () => (await rows()).find((r) => r.number === 2).state === "retired") && await until(async () => (await tile(2).count()) === 0));
  await tap("gk-strips-retired");
  await look(gk, "retired", HIS_SCREEN);
  ok("...and not offered for a match", await (async () => { await strip.locator('[data-testid="gk-strip-which"]').tap(); const n = await strip.locator('[data-testid="gk-strip-pick-2"]').count(); await strip.locator("button", { hasText: "Cancel" }).tap(); return n === 0; })());
  await tap("gk-strip-retired"); await tap("gk-strip-back");
  ok("brought back", await until(async () => (await rows()).find((r) => r.number === 2).state === "in_use") && await until(async () => (await tile(2).count()) === 1));

  group("6. Who reads it, and who does not");
  const dir = await open(`/app/grounds/${ground}`);
  ok("the director signs in on a phone", await signIn(dir.page, "sarah@example.invalid"));
  const card = tid(dir.page, "ground-strips");
  await card.waitFor({ timeout: 12000 });
  ok("she reads the strips and their overs", await until(async () => /Strip 3 · Played on today: 1 over\./.test((await card.innerText()).replace(/\s+/g, " "))), (await card.innerText()).slice(0, 500));
  const read = await card.innerText();
  ok("...who last said it, and every choice for the match, by whom", /Last said by Strip Walk Groundsman/.test(read) && (read.match(/Strip \d, Strip Walk Groundsman/g) ?? []).length === 4, read);
  await look(dir, "the director's strips", '[data-testid="ground-strips"]', { tap: 43.9, floor: 12 });
  const coach = await open(`/app/grounds/${ground}`);
  ok("the home coach signs in on a phone", await signIn(coach.page, "coach@example.invalid"));
  const his = tid(coach.page, "ground-strips");
  await his.waitFor({ timeout: 12000 });
  ok("he reads the strips and their overs", await until(async () => /Strip 3 · Played on today: 1 over\./.test((await his.innerText()).replace(/\s+/g, " "))) && /Strip 1 · Resting until/.test((await his.innerText()).replace(/\s+/g, " ")), await his.innerText());
  ok("...with nobody's name, and nothing to tap", !/Strip Walk Groundsman/.test(await his.innerText()) && await his.locator("button").count() === 0);
  await look(coach, "the coach's strips", '[data-testid="ground-strips"]', { tap: 43.9, floor: 12 });
  for (const [who, email] of [["the scorer", "scorer@example.invalid"], ["a parent", "parent@example.invalid"], ["a pupil", "pillay@example.invalid"], ["the visiting director", VISITOR], ["the visiting coach", "coach.wes@example.invalid"]]) {
    const x = await open(`/app/grounds/${ground}`);
    ok(`${who} signs in`, await signIn(x.page, email));
    await afterReads(x.page, 1500);
    ok(`${who} is shown no strips of it`, !/Played on today|Strip Walk Groundsman/.test(await text(x.page)) && !(await tid(x.page, "ground-strips").filter({ hasText: "Played on" }).count()));
    const r = await fetch(`${API}/api/ground-strips?groundId=${ground}`, { headers: { authorization: `Bearer ${await tokenOf(email)}` } });
    ok("...and refused them when they are asked for", r.status === 403, String(r.status));
    ok(`no console errors (${who})`, x.errors.length === 0, x.errors.join(" | ")); await x.ctx.close();
  }
  const NO = /ERR_INTERNET_DISCONNECTED|Failed to fetch/;
  for (const [who, x] of [["the groundsman", gk], ["the director", dir], ["the coach", coach]]) {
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
  console.log(`BROWSER GROUND STRIPS: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
