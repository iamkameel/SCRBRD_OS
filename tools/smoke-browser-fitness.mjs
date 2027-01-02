/**
 * FITNESS TESTS, END TO END IN A BROWSER (db/268; docs/design/SCRBRD-110_workload.md §5)
 *
 * From signing in. Switched off, no screen says a word of them. Switched on, the fitness coach takes a side through a test on a
 * phone, a boy at a time: a boy without a yes and a boy who is out have no box; a figure is saved, put right, and taken back, and
 * both are kept. The boy, his parent, his coach, the physio and the director see his and nobody else's; a team-mate, another
 * side's coach, the office and the scorer are sent nothing. A yes taken back shuts it to the staff and not to the family.
 * The floors at 390, 320, 1366 and 200%, light and dark.
 *
 * Pictures: SHOTS=dir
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
import { narrowAudit } from "./a11y-narrow.mjs";
import { destLocator } from "./walk-nav.mjs";
import { mkdirSync } from "node:fs";

const WEB_PORT = port(4473), API_PORT = port(8973);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const HIL = "11111111-1111-1111-1111-111111111111";
const boyId = (/** @type {number} */ n) => `aaaaaaaa-0000-0000-0000-00000000000${n}`;
const JAMES = boyId(1), BEKKER = boyId(2), PILLAY = boyId(5);   // all Hilton 1st XI, each with a parent who signs in
const FIT = `fit.${Date.now()}@example.invalid`, VERSION = "health-monitoring-2027-01";
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 500)}` : ""); } };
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
  res.writeHead(200, { "content-type": type }); res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

async function open(width, path, scheme = "dark") {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  if (process.env.WALK_CPU_THROTTLE) await (await ctx.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.WALK_CPU_THROTTLE) });
  const errors = [], asked = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  page.on("request", (r) => { if (r.url().includes("/api/")) asked.push(r.url()); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors, asked };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const there = (page, id, ms = 15000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 8000 }).catch(() => "");
async function signIn(page, email) {
  await page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first().click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  const landed = await page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 }).then(() => true, () => false);
  await afterReads(page, 2500);
  return landed;
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const SHOTS = process.env.SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** One part of the page, or the screen as it stands. */
const shot = async (page, name, root = null) => {
  if (!SHOTS) return;
  await page.waitForTimeout(300);
  if (root) await tid(page, root).first().scrollIntoViewIfNeeded().catch(() => {});
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};
async function floors(page, root, label) {
  const a = await narrowAudit(page, { root: `[data-testid="${root}"]` });
  ok(`${label}: it is there`, a.found);
  ok(`${label}: nothing read under 12px, nothing tapped under 44px`, a.small.length === 0 && a.tiny.length === 0, [...a.small, ...a.tiny].join(" · "));
  ok(`${label}: every word clears its contrast`, a.weak.length === 0, a.weak.join(" · "));
  ok(`${label}: nothing sideways or off the screen`, !(await sideways(page)) && a.offscreen.length === 0, a.offscreen.join(" · "));
}
const tokens = new Map();
const token = async (email) => { if (!tokens.has(email)) tokens.set(email, (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "fitness-walk" }) })).json())?.token); return tokens.get(email); };
const ask = async (email, path, body = null) => { const r = await fetch(`${API}${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", authorization: `Bearer ${await token(email)}` }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, cache: r.headers.get("cache-control"), body: await r.json().catch(() => null) }; };
const his = async (email, id = PILLAY) => (await ask(email, `/api/read/fitness?playerId=${id}`)).body?.rows ?? null;
const figures = (rows) => (rows ?? []).filter((r) => r.id).length;
const ago = async (n) => (await q("select (sa_today() - $1::int)::text as d", [n]))[0].d;
/** Squad, on the 1st XI, from wherever she landed. */
async function toSquad(page) {
  await (await destLocator(page, "squad")).click({ timeout: 8000 });
  await there(page, "squad-teams"); await tid(page, "squad-team-1XI").click({ timeout: 8000 }).catch(() => {});
  await afterReads(page, 3000);
}
async function toProfile(page) {
  const own = page.locator('[data-testid="mnav-me"], [data-testid="nav-me"]').first();
  if (await own.count()) await own.click({ timeout: 8000 });
  else { await tid(page, "header-account").click({ timeout: 8000 }); await tid(page, "menu-me").click({ timeout: 8000 }); }
  await there(page, "profile-head"); await afterReads(page, 4000);
}
const SAYS = /fitness test|beep test|10 m sprint/i;
const text = (page) => tid(page, "os-main").innerText();

const wasOut = await q("select id, restricted from injury where player_id = any($1)", [[PILLAY, JAMES]]);
let fitId = null;
const clean = async () => {
  await q("delete from capacity_test where player_id = any($1)", [[PILLAY, JAMES, BEKKER]]).catch(() => {});
  await q("delete from health_monitoring_consent where player_id = any($1)", [[PILLAY, JAMES, BEKKER]]).catch(() => {});
  await q("delete from feature_grant where key = 'fitness_tests'").catch(() => {});
  for (const w of wasOut) await q("update injury set restricted = $2 where id = $1", [w.id, w.restricted]).catch(() => {});
};

try {
  for (let i = 0; i < 60; i++) { if (await fetch(`${API}/api/health`).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 300)); }
  await clean();
  await q("update injury set restricted = false where player_id = any($1)", [[PILLAY, JAMES]]);
  fitId = (await q(`with u as (insert into app_user (school_id, email, name, role) values ($1, $2, 'F Dlamini', 'fitness') returning id)
    insert into role_assignment (person_id, role, school_id) select id, 'fitness', $1 from u returning person_id as id`, [HIL, FIT]))[0].id;

  group("Switched off, as it ships: no screen says a word of them");
  {
    for (const [email, go] of /** @type {[string, (p: any) => Promise<any>][]} */ ([[FIT, toSquad], ["pillay@example.invalid", toProfile]])) {
      const c = await open(390, "/app"), p = c.page;
      ok(`${email} signs in`, await signIn(p, email)); await go(p);
      ok(`${email}: nothing of them`, !SAYS.test(await text(p)), (await text(p)).match(SAYS)?.[0]);
      ok(`${email}: no error`, c.errors.length === 0, c.errors.join(" | ")); await c.ctx.close();
    }
    const c = await open(390, `/app/players/${PILLAY}`), p = c.page;
    await signIn(p, "coach@example.invalid"); await there(p, "player-page"); await afterReads(p, 3000);
    ok("his coach: nothing of them on his page, and nothing asked", !SAYS.test(await text(p)) && !c.asked.some((u) => /read\/fitness/.test(u))); await c.ctx.close();
    const fam = await his("parent@example.invalid"), refused = await ask(FIT, `/api/players/${PILLAY}/fitness-tests`, { kind: "beep", value: 8 });
    ok("...and the server sends nothing and keeps nothing", Array.isArray(fam) && fam.length === 0 && refused.status === 403 && refused.body.error === "switched_off", JSON.stringify([fam, refused]));
  }

  await q("insert into feature_grant (key, school_id, granted, note) values ('fitness_tests', $1, true, 'the walk: ' || clock_timestamp()::text) on conflict (key, school_id) do update set granted = true, note = excluded.note", [HIL]);
  for (const [email, id] of [["parent@example.invalid", PILLAY], ["parent.bekker@example.invalid", BEKKER]]) {
    const r = await ask(email, `/api/players/${id}/consents/health`, { yes: true, version: VERSION });
    ok(`${email} says yes, with only the tests on`, r.status === 200, JSON.stringify(r));
  }

  group("The fitness coach takes the side through a test, on a phone");
  const fit = await open(390, "/app");
  {
    const p = fit.page;
    ok("she signs in", await signIn(p, FIT)); await toSquad(p);
    ok("the card is on Squad, under the side", await there(p, "fitness-sheet"));
    await tid(p, "fitness-open").click(); await there(p, "fitness-kind"); await afterReads(p, 2000);
    const kinds = await tid(p, "fitness-kind").locator("option").allInnerTexts();
    ok("ten tests to pick from, and none of size or shape", kinds.length === 11 && !/weight|height|bmi|fat|waist|mass/i.test(kinds.join()), kinds.join());
    await tid(p, "fitness-kind").selectOption("sprint_10m"); await there(p, `fitness-boy-${PILLAY}`); await afterReads(p, 2000);
    ok("the heading says the test, the side and that it is today", /10 m sprint · .*1.*XI.* · today/.test(await inner(p, "fitness-heading")), await inner(p, "fitness-heading"));
    const names = await p.$$eval('[data-testid^="fitness-boy-"] > span:first-child', (els) => els.map((e) => e.textContent));
    ok("the boys stand by name", names.length > 3 && JSON.stringify(names) === JSON.stringify([...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))), names.join());
    ok("a boy with no yes: said, and no box", /His parent hasn't said yes yet/.test(await inner(p, `fitness-why-${JAMES}`)) && await tid(p, `fitness-box-${JAMES}`).count() === 0);
    ok("a boy who is out: said, no box, and nothing of why", (await inner(p, `fitness-why-${BEKKER}`)) === "He's out" && await tid(p, `fitness-box-${BEKKER}`).count() === 0 && !/shoulder|injur/i.test(await inner(p, "fitness-sheet")));
    const box = tid(p, `fitness-box-${PILLAY}`);
    ok("one box, for a number pad", await box.count() === 1 && await box.getAttribute("inputmode") === "decimal");
    await floors(p, "fitness-sheet", "the sheet, 390 dark"); await shot(p, "sheet-390-dark", `fitness-heading`);
    await box.fill("19.1"); await box.press("Enter");
    ok("a figure nobody runs is asked about, and nothing is kept", /19\.10 s can't be right/.test(await inner(p, `fitness-said-${PILLAY}`)) && (await q("select 1 from capacity_test where player_id = $1", [PILLAY])).length === 0, await inner(p, `fitness-said-${PILLAY}`));
    await box.fill("1,91"); await box.press("Enter"); await there(p, `fitness-done-${PILLAY}`);
    ok("a comma is a point: saved, and it says what", (await inner(p, `fitness-done-${PILLAY}`)) === "1.91 s" && (await inner(p, `fitness-said-${PILLAY}`)) === "Saved: 1.91 s", await inner(p, `fitness-boy-${PILLAY}`));
    await shot(p, "sheet-saved-390-dark", "fitness-heading");
    const again = await ask(FIT, `/api/players/${PILLAY}/fitness-tests`, { kind: "sprint_10m", value: 1.91 });
    ok("the same figure sent twice is one result", again.status === 200 && (await q("select 1 from capacity_test where player_id = $1", [PILLAY])).length === 1, JSON.stringify(again));
    await tid(p, `fitness-fix-${PILLAY}`).click(); ok("putting it right opens it as it stands", await box.inputValue() === "1.91");
    await floors(p, "fitness-sheet", "putting one right, 390 dark"); await shot(p, "sheet-fix-390-dark", "fitness-heading");
    await box.fill("1.9"); await box.press("Enter"); await p.waitForFunction((id) => /Put right/.test(document.querySelector(`[data-testid="fitness-said-${id}"]`)?.textContent ?? ""), PILLAY, { timeout: 8000 }).catch(() => {});
    const both = await q("select value::float8 as v, ended_at is null as stands, ended_by is not null as who, recorded_by = $2 as hers from capacity_test where player_id = $1 order by recorded_at", [PILLAY, fitId]);
    ok("put right: both are kept, with who and when", (await inner(p, `fitness-done-${PILLAY}`)) === "1.90 s" && both.length === 2 && both[0].v === 1.91 && !both[0].stands && both[0].who && both[1].v === 1.9 && both[1].stands && both[1].hers, JSON.stringify(both));
    await tid(p, "fitness-kind").selectOption("hop"); await there(p, "fitness-side-right"); await tid(p, "fitness-side-right").click(); await there(p, `fitness-box-${PILLAY}`); await afterReads(p, 2000);
    ok("a test of each leg asks which", /Single-leg hop, right/.test(await inner(p, "fitness-heading")));
    await box.fill("156"); await tid(p, `fitness-save-${PILLAY}`).click(); await there(p, `fitness-done-${PILLAY}`);
    await tid(p, `fitness-fix-${PILLAY}`).click(); await tid(p, `fitness-take-${PILLAY}`).click(); await there(p, `fitness-box-${PILLAY}`);
    ok("one taken back is not his any more, and is still on record", /Taken back/.test(await inner(p, `fitness-said-${PILLAY}`)) && (await q("select ended_at is not null as gone from capacity_test where player_id = $1 and kind_code = 'hop'", [PILLAY])).every((r) => r.gone));
    await tid(p, "fitness-kind").selectOption("beep"); await there(p, `fitness-box-${PILLAY}`); await afterReads(p, 2000); await box.fill("9.2"); await box.press("Enter"); await there(p, `fitness-done-${PILLAY}`);
    ok("a level is said as it was typed", (await inner(p, `fitness-done-${PILLAY}`)) === "Level 9.2" && (await q("select value::float8 as v from capacity_test where player_id = $1 and kind_code = 'beep'", [PILLAY]))[0].v === 9.02, await inner(p, `fitness-done-${PILLAY}`));
    // An earlier day, from a sheet of paper.
    await tid(p, "fitness-kind").selectOption("sprint_10m"); await tid(p, "fitness-on").fill(await ago(100)); await there(p, `fitness-box-${PILLAY}`); await afterReads(p, 2000);
    await box.fill("1.98"); await box.press("Enter"); await there(p, `fitness-done-${PILLAY}`);
    ok("...and an earlier day's is written on its own day", (await q("select tested_on::text as d from capacity_test where player_id = $1 and value = 1.98", [PILLAY]))[0]?.d === await ago(100));
    ok("no error on her screen", fit.errors.length === 0, fit.errors.join(" | "));
    await fit.ctx.close();
    for (const [w, scheme] of /** @type {[number, "light" | "dark"][]} */ ([[390, "light"], [1366, "dark"], [1366, "light"], [320, "light"], [195, "dark"]])) {
      const c = await open(w, "/app", scheme), pg2 = c.page;
      await signIn(pg2, FIT); await toSquad(pg2); await there(pg2, "fitness-open"); await tid(pg2, "fitness-open").click(); await afterReads(pg2, 1500);
      await tid(pg2, "fitness-kind").selectOption("sprint_20m"); await there(pg2, `fitness-box-${PILLAY}`); await tid(pg2, `fitness-box-${PILLAY}`).fill("3.31");
      await floors(pg2, "fitness-sheet", `the sheet, ${w === 195 ? "390 at 200%" : w} ${scheme}`); await shot(pg2, `sheet-${w}-${scheme}`, "fitness-heading"); await c.ctx.close();
    }
  }

  // More of his own, over the year, and one of a team-mate's who is fit again.
  for (const [kind, side, v, days] of /** @type {[string, string | null, number, number][]} */ ([["sprint_10m", null, 2.02, 300], ["beep", null, 8.04, 150], ["run_2km", null, 531, 40], ["hop", "left", 149, 120], ["hop", "left", 153, 20], ["grip", "right", 33, 20]])) {
    const r = await ask(FIT, `/api/players/${PILLAY}/fitness-tests`, { kind, side, value: v, on: await ago(days) }); ok(`${kind} ${v} is kept`, r.status === 200, JSON.stringify(r));
  }
  const nowOut = await ask(FIT, `/api/players/${BEKKER}/fitness-tests`, { kind: "beep", value: 7.03 }), noYes = await ask(FIT, `/api/players/${JAMES}/fitness-tests`, { kind: "beep", value: 7.03 });
  ok("sent anyway, a boy who is out and a boy with no yes are refused", nowOut.status === 409 && nowOut.body.error === "he_is_out" && noYes.status === 409 && noYes.body.error === "no_yes", JSON.stringify([nowOut, noYes]));

  /** What his tests say, whoever reads them. */
  const reads = async (p, label) => {
    const t = await inner(p, "fitness-tests");
    ok(`${label}: each test he has done, its figure and its day`, ["10 m sprint", "1.90 s", "Beep test", "Level 9.2", "2 km run", "8 min 51 s", "Single-leg hop, left", "153 cm", "Grip strength, right", "33 kg"].every((w) => t.includes(w)), t);
    ok(`${label}: set beside his last, in plain words`, /0\.08 s quicker than in \w+/.test(t) && /It was 8\.4 in \w+/.test(t) && /4 cm further than (in|on) /.test(t), t);
    ok(`${label}: a line from the second result, and none for one`, await tid(p, "fitness-line").count() === 3, String(await tid(p, "fitness-line").count()));
    const ys = await p.locator('[data-testid^="fitness-sprint_10m"] [data-testid="fitness-line"] circle[r]').evaluateAll((cs) => cs.map((c) => Number(c.getAttribute("cy"))));
    ok(`${label}: his sprints got quicker, and the line climbs`, ys.length >= 2 && ys[ys.length - 1] < ys[0], JSON.stringify(ys));
    ok(`${label}: nobody else, and no mark of good or bad`, !/average|rank|percent|better|worse|best|poor|good|side's/i.test(t) && !/Bekker|Whitfield/.test(t), t);
    ok(`${label}: one put right says so`, /Put right on/.test(t));
  };

  const looks = async () => (await q("select count(*)::int as n from access_log where resource = 'fitness' and $1::uuid = any(record_ids)", [PILLAY]))[0].n;
  const first = await looks();
  group("He sees his own");
  for (const [w, scheme] of /** @type {[number, "light" | "dark"][]} */ ([[390, "dark"], [390, "light"], [1366, "dark"], [1366, "light"], [320, "dark"], [195, "light"]])) {
    const c = await open(w, "/app", scheme), p = c.page;
    await signIn(p, "pillay@example.invalid"); await toProfile(p);
    const got = await there(p, "fitness-tests");
    if (w === 390 && scheme === "dark") { ok("they are on his page", got); await reads(p, "him"); ok("he is told who sees them always", /You and your parents always see them/.test(await inner(p, "fitness-who")), await inner(p, "fitness-who")); }
    await tid(p, "fitness-tests").locator("summary").first().click(); await p.waitForTimeout(200);
    await floors(p, "fitness-tests", `his page, ${w === 195 ? "390 at 200%" : w} ${scheme}`);
    await tid(p, "fitness-tests").evaluate((e) => e.scrollIntoView({ block: "start" })); await p.evaluate(() => { const m = document.querySelector(".os-main"); (m && m.scrollHeight > m.clientHeight ? m : window).scrollBy(0, -110); }); await shot(p, `boy-${w}-${scheme}`);
    ok(`his page, ${w} ${scheme}: no error`, c.errors.length === 0, c.errors.join(" | ")); await c.ctx.close();
  }

  group("His parent sees the same");
  for (const [w, scheme] of /** @type {[number, "light" | "dark"][]} */ ([[390, "dark"], [390, "light"], [1366, "dark"], [320, "light"]])) {
    const c = await open(w, "/app", scheme), p = c.page;
    await signIn(p, "parent@example.invalid"); await (await destLocator(p, "family")).click({ timeout: 8000 }).catch(() => {});
    await there(p, `family-open-fitness-${PILLAY}`); await tid(p, `family-open-fitness-${PILLAY}`).click({ timeout: 8000 }).catch(() => {}); await there(p, "fitness-tests");
    if (w === 390 && scheme === "dark") {
      await reads(p, "his parent");
      await tid(p, `family-open-consents-${PILLAY}`).click(); await there(p, "health-consent-words"); await tid(p, "health-consent-words").first().locator("summary").click().catch(() => {});
      ok("the yes she gave says she always sees them", /You always see his fitness tests\. You see the rest when/.test(await text(p)));
      await tid(p, `family-open-fitness-${PILLAY}`).click(); await there(p, "fitness-tests");
    }
    await floors(p, "fitness-tests", `his parent, ${w} ${scheme}`); await tid(p, `family-open-fitness-${PILLAY}`).evaluate((e) => e.scrollIntoView({ block: "start" })); await p.evaluate(() => { const m = document.querySelector(".os-main"); (m && m.scrollHeight > m.clientHeight ? m : window).scrollBy(0, -90); }); await shot(p, `parent-${w}-${scheme}`);
    ok(`his parent, ${w} ${scheme}: no error`, c.errors.length === 0, c.errors.join(" | ")); await c.ctx.close();
  }

  group("His coach sees the same, and each look is written down");
  {
    const before = await looks();
    const c = await open(390, `/app/players/${PILLAY}`), p = c.page;
    ok("no look of his own or his parents' is in that record", before === first, `${first} ${before}`);
    await signIn(p, "coach@example.invalid"); await there(p, "boy-fitness-open"); await afterReads(p, 2500);
    ok("nothing is asked for until he opens it", !c.asked.some((u) => /read\/fitness/.test(u)) && await looks() === before);
    await tid(p, "boy-fitness-open").click(); await there(p, "fitness-tests"); await reads(p, "his coach");
    ok("he can't record, and is told who can", /The physio or the fitness coach records these\./.test(await inner(p, "fitness-who")), await inner(p, "fitness-who"));
    ok("his look is written down, once, by the boy's name", await looks() === before + 1, String(await looks()));
    await floors(p, "fitness-tests", "his coach, 390 dark"); await tid(p, "boy-fitness-open").evaluate((e) => e.scrollIntoView({ block: "start" })); await shot(p, "coach-390-dark");
    ok("no error", c.errors.length === 0, c.errors.join(" | ")); await c.ctx.close();
    const d = await open(1366, `/app/players/${PILLAY}`, "light"), dp = d.page;
    await signIn(dp, "coach@example.invalid"); await there(dp, "boy-fitness-open"); await tid(dp, "boy-fitness-open").click(); await there(dp, "fitness-tests"); await floors(dp, "fitness-tests", "his coach, 1366 light"); await tid(dp, "boy-fitness-open").evaluate((e) => e.scrollIntoView({ block: "start" })); await shot(dp, "coach-1366-light"); await d.ctx.close();
    const m = await open(390, `/app/players/${PILLAY}`), mp = m.page;
    await signIn(mp, "medical@example.invalid"); await there(mp, "boy-fitness-open"); await tid(mp, "boy-fitness-open").click({ timeout: 8000 }).catch(() => {}); await there(mp, "fitness-tests");
    ok("the physio is told where she records them", /You record these on Squad, under Fitness tests/.test(await inner(mp, "fitness-who")), await inner(mp, "fitness-who")); await m.ctx.close();
    ok("the director of sport reads them too", figures(await his("sarah@example.invalid")) === 9, String(figures(await his("sarah@example.invalid"))));
    const r = await ask("coach@example.invalid", `/api/read/fitness?playerId=${PILLAY}`);
    ok("no browser keeps them, and they leave as no file", r.cache === "no-store" && (await ask("coach@example.invalid", "/api/export/fitness")).status >= 400, String(r.cache));
  }

  group("Nobody else");
  {
    for (const email of ["mate@example.invalid", "coach2@example.invalid", "coach.wes@example.invalid", "scorer@example.invalid", "spectator@example.invalid", "analyst@example.invalid", "registrar@example.invalid", "principal@example.invalid", "parent.bekker@example.invalid", "owner@example.invalid", "platform@example.invalid", "dso@example.invalid"]) {
      const rows = await his(email), sheet = (await ask(email, `/api/read/fitness_sheet?schoolId=${HIL}&teamCode=1XI&test=beep`)).body?.rows;
      const put = await ask(email, `/api/players/${PILLAY}/fitness-tests`, { kind: "vertical_jump", value: 40 });
      ok(`${email.split("@")[0]} is sent nothing and writes nothing`, (rows?.length ?? 0) === 0 && (sheet?.length ?? 0) === 0 && put.status === 403, JSON.stringify([rows, sheet, put]));
    }
    const coach = (await ask("coach@example.invalid", `/api/read/fitness_sheet?schoolId=${HIL}&teamCode=1XI&test=beep`)).body?.rows, cput = await ask("coach@example.invalid", `/api/players/${PILLAY}/fitness-tests`, { kind: "vertical_jump", value: 40 });
    ok("his own coach reads, and has no sheet and no pen", coach?.length === 0 && cput.status === 403 && cput.body.error === "not_permitted", JSON.stringify([coach, cput]));
    const open1 = await fetch(`${API}/api/read/fitness?playerId=${PILLAY}`);
    ok("nobody signed out", open1.status === 401, String(open1.status));
    const c = await open(390, "/app"), p = c.page;
    await signIn(p, "mate@example.invalid"); await toProfile(p); await afterReads(p, 2500);
    ok("a team-mate's page says nothing of his", !SAYS.test(await text(p))); await c.ctx.close();
    // A family whose boy has done none yet: what there is to say, and who writes them down.
    const n = await open(390, "/app", "light"), np = n.page;
    await signIn(np, "parent.bekker@example.invalid"); await (await destLocator(np, "family")).click({ timeout: 8000 }); await there(np, `family-open-fitness-${BEKKER}`); await tid(np, `family-open-fitness-${BEKKER}`).click(); await there(np, "fitness-none");
    ok("a boy who has done none: said, with who records them", /He hasn't done a fitness test yet/.test(await inner(np, "fitness-tests")) && /physio or the fitness coach records these/.test(await inner(np, "fitness-who")), await inner(np, "fitness-tests"));
    await floors(np, "fitness-tests", "none yet, 390 light"); await shot(np, "parent-none-390-light", "fitness-tests"); await n.ctx.close();
  }

  group("The yes is taken back: the staff lose them, and the family doesn't");
  {
    const r = await ask("parent@example.invalid", `/api/players/${PILLAY}/consents/health`, { yes: false, version: VERSION }); ok("she says no", r.status === 200, JSON.stringify(r));
    for (const email of ["coach@example.invalid", "medical@example.invalid", FIT, "sarah@example.invalid"]) ok(`${email.split("@")[0]} reads none`, figures(await his(email)) === 0);
    const sheet = (await ask(FIT, `/api/read/fitness_sheet?schoolId=${HIL}&teamCode=1XI&test=beep`)).body?.rows?.find((x) => x.player_id === PILLAY);
    ok("the sheet shows him with no yes, and nothing that was down", sheet?.yes === false && !sheet?.done, JSON.stringify(sheet));
    ok("he and she still see them all", figures(await his("pillay@example.invalid")) === 9 && figures(await his("parent@example.invalid")) === 9);
    const c = await open(390, `/app/players/${PILLAY}`), p = c.page;
    await signIn(p, "coach@example.invalid"); await there(p, "boy-fitness-open"); await tid(p, "boy-fitness-open").click(); await there(p, "fitness-no-yes");
    ok("his coach is told there is no yes, and sees no figure", /hasn't said yes yet/.test(await inner(p, "fitness-tests")) && !/1\.90|Level/.test(await inner(p, "fitness-tests")), await inner(p, "fitness-tests")); await shot(p, "coach-no-yes-390-dark", "fitness-tests"); await c.ctx.close();
    const s = await open(390, "/app"), sp = s.page;
    await signIn(sp, "pillay@example.invalid"); await toProfile(sp); await there(sp, "fitness-no-yes");
    ok("he is told no new ones are recorded", /No new ones are recorded until your parent says yes/.test(await inner(sp, "fitness-no-yes")) && /1\.90 s/.test(await inner(sp, "fitness-tests")), await inner(sp, "fitness-no-yes")); await s.ctx.close();
  }
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", `${e?.message} ${e?.stack}`);
} finally {
  await clean();
  if (fitId) { await q("delete from role_assignment where person_id = $1", [fitId]).catch(() => {}); await q("update app_user set disabled_at = now() where id = $1", [fitId]).catch(() => {}); }
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
if (apiErr.length) console.log(apiErr.join("").split("\n").slice(0, 6).join("\n"));
console.log(`\nFITNESS WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
