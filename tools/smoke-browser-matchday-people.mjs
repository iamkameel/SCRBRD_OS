#!/usr/bin/env node
/**
 * Who stands where on a school's match day (db/254), on phones 390 wide, each from signing in.
 *
 *   1. The day before. The director puts a pupil on as first-aider for the school's day: from the list, with his
 *      certificate, though he is playing, and with an adult beside him, because he is under eighteen. His mother reads it on her Home.
 *   2. The 1XI's only coach is down to umpire. His Today asks him who looks after the side; one tap answers it, and that
 *      adult's Today says so.
 *   3. The day. The pupil's Home has the bag: who is with him, the names on the sheet, a boy hurt, a knock to the head. It
 *      says nothing of who has been told. The adult beside him is told with no name, and records an ambulance. The adult
 *      who looks after the side records another boy.
 *   4. The adult beside him can't stay: the pupil's screen shuts at once. The director names another, and it opens.
 *   5. His mother says no: he is off everything. She says yes again, and only then may he be put on.
 *
 *   pnpm build && node tools/run-smoke-api.mjs --browser browser-matchday-people
 * Screenshots go to $MATCHDAY_SHOTS (default: ./matchday-shots), in both themes.
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir, rm } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { HURT } from "./fixture-hurt.mjs";
import { destByWord } from "./walk-nav.mjs";
import { openDetails } from "./walk-tabs.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { sqlAgo } from "./walk-fixture.mjs";

const WEB_PORT = port(5441), API_PORT = port(8987), API = `http://127.0.0.1:${API_PORT}`;
const SHOTS = process.env.MATCHDAY_SHOTS || "matchday-shots";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 700)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}`, PUBLIC_TRUST_PROXY_HOPS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
const built = buildWebForWalk();
ok("the walk's own build is made", built.ok, built.out);
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join(WEB_TEST_ROOT, url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(WEB_TEST_ROOT, "index.html")); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });

const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (l) => l.first().innerText().catch(() => "");
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
const says = (page, id, re, ms) => until(async () => re.test(await text(tid(page, id))), ms);
const click = async (page, re, ms = 4000) => { const l = page.locator("button:not([disabled])", { hasText: re }).first(); if (!(await l.count())) return false; try { await l.click({ timeout: ms }); } catch { return false; } await page.waitForTimeout(300); return true; };
/** Signed in on a phone of his own. */
async function as(email) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await offline(ctx);
  const page = await ctx.newPage(); page.setDefaultTimeout(12000); watchReads(page);
  const errors = [], got = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  page.on("response", async (r) => { if (r.url().startsWith(API)) got.push(`${new URL(r.url()).pathname} ${await r.text().catch(() => "")}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  await click(page, /Get Started|Log In/, 5000); await page.waitForTimeout(500);
  if (!(await click(page, new RegExp(email.replace(/[.]/g, "\\.")), 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000); await afterReads(page, 2000);
  ok(`${email} signs in`, (await tid(page, "os-main").count()) > 0);
  return { ctx, page, errors, got };
}
const leave = async (p, who) => { ok(`no errors: ${who}`, p.errors.length === 0, p.errors.join("; ")); await p.ctx.close(); };
/** Nothing in `id` is under 12px to read or 44 to tap, and nothing leaves the side. */
async function floors(page, id, what) {
  const bad = await page.evaluate((sel) => {
    const out = [], box = document.querySelector(`[data-testid="${sel}"]`);
    if (!box) return ["not drawn"];
    for (const el of box.querySelectorAll("button, select, input:not([type=checkbox], [type=radio])")) { const r = el.getBoundingClientRect(); if (r.height && r.height < 43.99) out.push(`${el.innerText || el.tagName} ${Math.round(r.height)}px`); }
    for (const el of box.querySelectorAll("*")) if (!el.children.length && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 12) out.push(`small: ${el.textContent.trim().slice(0, 24)}`);
    for (const el of box.querySelectorAll("*")) if (el.getBoundingClientRect().right > innerWidth + 1) out.push(`past the edge: ${el.textContent.trim().slice(0, 30)}`);
    if (document.documentElement.scrollWidth > innerWidth) out.push("scrolls sideways");
    return out;
  }, id);
  ok(`${what}: 44px to tap, 12px to read, nothing off the side`, bad.length === 0, bad.slice(0, 4).join("; "));
}
async function shot(page, name, id) {
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme }); await page.waitForTimeout(250);
    if (id) await tid(page, id).first().evaluate((el) => { el.style.scrollMarginTop = "72px"; el.scrollIntoView({ block: "start" }); }).catch(() => {});
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(SHOTS, `${name}-${colorScheme}.png`) });
  }
}

const { match: M, school: HIL, whitfield: JAMES, pillay: PILLAY, bekker: BEKKER } = HURT;
const sa = (days) => new Date(Date.now() + 7200e3 + days * 864e5).toISOString().slice(0, 10);
const steps = async (boy) => (await q(`select string_agg(s.kind, ' ' order by s.at, s.received_at) k from hurt_off_step s join hurt_off h on h.id = s.hurt_id where h.player_id = $1 and s.undone_at is null`, [boy]))[0].k ?? "";

try {
  await rm(SHOTS, { recursive: true, force: true }); await mkdir(SHOTS, { recursive: true });
  ok("the server is up", await until(async () => (await (await fetch(`${API}/api/health`)).json()).db === "ok", 15000));
  // Tomorrow: the 1XI at nine, the 2XI at two; and the officer has agreed to the page.
  await q(`update match set starts_at = starts_at + interval '40 days' where $1 in (school_id, away_school_id) and status = 'scheduled' and id <> $2`, [HIL, M]);
  await q(`update match set starts_at = (sa_today() + 1)::timestamp at time zone 'Africa/Johannesburg' + interval '9 hours', ground_id = (select id from ground where school_id = $2 order by name limit 1) where id = $1`, [M, HIL]);
  const [{ id: M2 }] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status) values ($1, 'U16B', 'Invented Visitors', (sa_today() + 1)::timestamp at time zone 'Africa/Johannesburg' + interval '14 hours', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]);
  // The boy with the bag is in the eleven: "one of the boys playing is the first aider".
  for (const [i, p] of [JAMES, PILLAY, BEKKER].entries()) await q(`insert into match_squad (match_id, player_id, side, batting_no) values ($1, $2, 'home', $3)`, [M, p, i + 1]);
  for (const y of [...new Set([sa(0).slice(0, 4), sa(1).slice(0, 4)])]) await q(`insert into safeguarding_register (school_id, kind, season, version, agreed, body, signed_by, signed_at) values ($1, 'first_aider_page', $2, 2, true, 'He does not go back on, and a doctor sees him.', (select id from app_user where email = 'dso@example.invalid'), now() - interval '1 day')`, [HIL, y]);

  group("1. The day before: a pupil with the bag");
  let d = await as("sarah@example.invalid");
  const atMatch = async (page) => { await (await destByWord(page, "Match Centre")).click(); await afterReads(page, 600); await openDetails(page, M); await afterReads(page, 500); await tid(page, "first-aiders-open").click(); await afterReads(page, 400); };
  await atMatch(d.page);
  await tid(d.page, "first-aider-new").click(); await tid(d.page, "first-aider-pupil").check(); await afterReads(d.page, 400);
  ok("the school's pupils with a sign-in of their own, playing or not", await until(async () => /T Bekker, 1XI \(playing\)/.test(await text(tid(d.page, "first-aider-boy")))) && !(await d.page.locator(`[data-testid="first-aider-boy"] option[value="${BEKKER}"]`).evaluate((o) => o.disabled)), await text(tid(d.page, "first-aider-boy")));
  await tid(d.page, "first-aider-boy").selectOption(BEKKER); await afterReads(d.page, 400);
  ok("he plays, so the adult has the phone", await says(d.page, "first-aider-playing", /T Bekker is playing, so has no phone in the middle/));
  ok("under eighteen, so an adult is asked for, and his certificate", await tid(d.page, "first-aider-beside").count() === 1 && await tid(d.page, "first-aider-cert").count() === 1 && await tid(d.page, "first-aider-save").isDisabled());
  await tid(d.page, "first-aider-beside").selectOption({ label: await d.page.locator('[data-testid="first-aider-beside"] option', { hasText: "U14A" }).first().innerText() });
  await tid(d.page, "first-aider-reference").fill("SJA-WALK-1"); await tid(d.page, "first-aider-issued").fill(sa(-100)); await tid(d.page, "first-aider-expires").fill(sa(200)); await tid(d.page, "first-aider-seen").check();
  await floors(d.page, "first-aiders", "the form for a pupil"); await shot(d.page, "1-director-pupil", "first-aider-form");
  await tid(d.page, "first-aider-save").click();
  ok("down for the day, his parents told", await says(d.page, "first-aiders-done", /T Bekker is down as first-aider for the school's whole match day[\s\S]*so have their parents/) && (await q(`select 1 from match_first_aider where taken_off_at is null`)).length === 2, await text(tid(d.page, "first-aiders")));
  ok("...and who is with him is there", await says(d.page, "first-aider-with", /A pupil, and playing\. .+ is with them, off the field, and has the phone/), await text(tid(d.page, "first-aiders")));
  await shot(d.page, "1-director-down", "first-aiders"); await leave(d, "the director");
  const mum = "parent.bekker@example.invalid";
  let m = await as(mum);
  ok("his mother reads it on her Home, with who is beside him", await says(m.page, "family-aid", /T Bekker is a first-aider[\s\S]*is the adult with T Bekker/), await text(tid(m.page, "os-main")));
  await floors(m.page, "family-aid", "his mother's card"); await shot(m.page, "1-parent", "family-aid"); await leave(m, "his mother");

  group("2. The coach umpires: who looks after the side?");
  const coach = (await q(`select id, name from app_user where email = 'coach@example.invalid'`))[0], two = (await q(`select id, name from app_user where email = 'coach2@example.invalid'`))[0];
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'umpire', $3, $4)`, [M, HIL, coach.name, coach.id]);
  let c = await as("coach@example.invalid");
  ok("his Today asks him, and says why", await says(c.page, "side-adult", /Who looks after the 1XI\?[\s\S]*You are down to umpire\./), await text(tid(c.page, "os-main")));
  ok("he isn't offered himself, nor a pupil", !new RegExp(`${coach.name}|Bekker`).test((await tid(c.page, "side-adult-name").allInnerTexts()).join()));
  ok("and who the first-aider is, with whom", await says(c.page, "side-adult-aider", /First-aider: T Bekker, with .+\./));
  await floors(c.page, "side-adult", "the question"); await shot(c.page, "2-coach-asked", "side-adult");
  const named = tid(c.page, "side-adult-name").filter({ hasText: two.name });
  if (!(await named.count())) await tid(c.page, "side-adult-all").click();
  await named.first().click();
  ok("one tap answers it", await until(async () => (await c.page.locator('[data-testid="side-adult"][data-answered="true"]').count()) === 1) && await says(c.page, "side-adult", new RegExp(`${two.name} looks after the 1XI`)), await text(tid(c.page, "side-adult")));
  await shot(c.page, "2-coach-answered", "side-adult"); await leave(c, "the coach who umpires");
  let b = await as("coach2@example.invalid");
  ok("the adult he named is told on his Today", await says(b.page, "adult-door", /You look after the 1XI[\s\S]*Your screen opens at/), await text(tid(b.page, "os-main")));
  await floors(b.page, "adult-door", "the adult's card, before"); await shot(b.page, "2-adult-before", "adult-door"); await leave(b, "the adult, before");

  group("3. The day: the boy with the bag, and the adult beside him");
  await q(`update match set starts_at = ${sqlAgo("20 minutes")}, status = 'live' where id = $1`, [M]); await q(`update match set starts_at = now() + interval '1 minute' where id = $1`, [M2]);
  await q(`update match_first_aider set for_day = sa_today(), taken_off_at = null, taken_off_by = null, taken_off_how = null, put_on_at = now() - interval '1 day'`); await q(`update match_adult set for_day = sa_today()`);
  let bag = await as("mate@example.invalid");
  ok("his Home has the bag, and who is with him", await says(bag.page, "first-aid-door", /You are the first-aider[\s\S]*is with you, off the field/), await text(tid(bag.page, "os-main")));
  await floors(bag.page, "first-aid-door", "his card"); await shot(bag.page, "3-pupil-home", "first-aid-door");
  await bag.page.locator('[data-testid="first-aid-day-match"][data-playing="true"]').click(); await afterReads(bag.page, 500);
  ok("before he starts: fetch the adult first", await says(bag.page, "first-aid-rules", /is with you\. Fetch them first: never be alone/)); await shot(bag.page, "3-pupil-rules");
  await tid(bag.page, "first-aid-understood").click(); await afterReads(bag.page, 500);
  await tid(bag.page, "first-aid-boy").filter({ hasText: "James Whitfield" }).click();
  ok("fetch him now, by name", await says(bag.page, "first-aid-fetch", /^Fetch .+ now\.$/));
  await tid(bag.page, "first-aid-off").click(); await tid(bag.page, "first-aid-off-yes").click();
  ok("recorded", await until(async () => (await steps(JAMES)) === "off"), await steps(JAMES));
  await tid(bag.page, "aid-head").click(); ok("a knock to the head, and the school's rule", await until(async () => (await steps(JAMES)) === "off head") && await says(bag.page, "aid-sentence", /He does not go back on/));
  await afterReads(bag.page, 500); await floors(bag.page, "first-aid-screen", "his screen"); await shot(bag.page, "3-pupil-boy");
  ok("nothing about who has been told, no number, no health detail", (await tid(bag.page, "first-aid-nobody-told").count()) === 0 && !bag.got.some((g) => /"parentsTold":(true|false)|"phone"|"diagnosis"/.test(g)), bag.got.filter((g) => /parentsTold/.test(g)).slice(0, 1).join());
  ok("he can't tap himself", (await tid(bag.page, "first-aid-back").click(), await tid(bag.page, "first-aid-boy").filter({ hasText: "James Whitfield" }).count()) === 1 && (await tid(bag.page, "first-aid-boy").filter({ hasText: "T Bekker" }).count()) === 0);
  const u14 = await as("u14coach@example.invalid");
  ok("the adult beside him was told, with no name", (await q(`select n.body from notification n join app_user u on u.id = n.recipient_id where u.email = 'u14coach@example.invalid' and n.title = 'Hurt, off the field'`)).every((n) => /T Bekker, is with him\. Go to them now/.test(n.body) && !/Whitfield/.test(n.body)));
  ok("his Today has the match", await says(u14.page, "adult-door", /You are with T Bekker/), await text(tid(u14.page, "os-main")));
  await shot(u14.page, "3-adult-home", "adult-door");
  await tid(u14.page, "adult-open").first().click(); await afterReads(u14.page, 700);
  ok("he sees who is hurt, and what was tapped", await says(u14.page, "adult-screen", /James Whitfield[\s\S]*knock to the head[\s\S]*T Bekker/i), await text(tid(u14.page, "adult-screen")));
  await floors(u14.page, "adult-screen", "the adult's screen"); await shot(u14.page, "3-adult-screen");
  await tid(u14.page, "aid-ambulance").click(); await tid(u14.page, "aid-yes-ambulance").click();
  ok("he records an ambulance", await until(async () => (await steps(JAMES)) === "off head ambulance"), await steps(JAMES));
  group("3b. The boy with the bag is the one hurt");
  await tid(u14.page, "hurt-open").click(); await tid(u14.page, "hurt-who").selectOption(BEKKER); await tid(u14.page, "hurt-save").click();
  ok("the adult beside him records it", await until(async () => (await steps(BEKKER)) === "off"), await steps(BEKKER));
  await afterReads(u14.page, 500); await tid(u14.page, `hurt-${BEKKER}`).evaluate((el) => el.scrollIntoView({ block: "start" })); await shot(u14.page, "3-adult-first-aider-hurt");
  await leave(bag, "the pupil, before he is hurt"); bag = await as("mate@example.invalid");
  ok("his own screen rests with him", await says(bag.page, "first-aid-door", /You are hurt, so .+ sees to everything until you are back on/), await text(tid(bag.page, "os-main"))); await shot(bag.page, "3-pupil-hurt", "first-aid-door");
  await u14.page.locator(`[data-testid="hurt-${BEKKER}"] [data-testid="aid-back_on"]`).click();
  ok("back on, and it is his again", await until(async () => (await steps(BEKKER)) === "off back_on")); await leave(bag, "the pupil, hurt"); bag = await as("mate@example.invalid");
  ok("...on his Home", (await bag.page.locator('[data-testid="first-aid-day"][data-state="open"]').count()) === 1, await text(tid(bag.page, "first-aid-door")));
  c = await as("coach@example.invalid"); await (await destByWord(c.page, "Match Centre")).click(); await afterReads(c.page, 600); await openDetails(c.page, M); await afterReads(c.page, 500);
  await c.page.getByRole("tab", { name: /^Coach$/ }).first().click().catch(() => {}); await afterReads(c.page, 700);
  ok("the coach in the middle reads who it is", await says(c.page, "first-aider-here", /T Bekker[\s\S]*a pupil, with /), await text(tid(c.page, "os-main"))); await shot(c.page, "3-coach-in-the-middle", "hurt-off"); await leave(c, "the coach in the middle");
  b = await as("coach2@example.invalid");
  await tid(b.page, "adult-open").first().click(); await afterReads(b.page, 700); await tid(b.page, "hurt-open").click();
  await tid(b.page, "hurt-who").selectOption(PILLAY); await tid(b.page, "hurt-save").click();
  ok("the adult who looks after the side records another boy, and his parents are told", await until(async () => (await steps(PILLAY)) === "off") && (await q(`select 1 from notification where subject_person_id = $1 and title = 'Hurt, off the field'`, [PILLAY])).length > 0, await steps(PILLAY));
  await afterReads(b.page, 500); await shot(b.page, "3-side-adult-screen"); await leave(b, "the adult who looks after the side");

  group("4. He can't stay");
  await tid(u14.page, "adult-back").click(); await tid(u14.page, "adult-leave").click(); await tid(u14.page, "adult-leave-yes").click();
  ok("his card goes", await until(async () => (await tid(u14.page, "adult-door").count()) === 0)); await leave(u14, "the adult beside him");
  await leave(bag, "the pupil"); bag = await as("mate@example.invalid");
  ok("the pupil is not first-aider alone, and is told what to do", await says(bag.page, "first-aid-door", /^First aid[\s\S]*No adult is down to be with you now[\s\S]*tell his coach/), await text(tid(bag.page, "os-main")));
  await shot(bag.page, "4-pupil-alone", "first-aid-door");
  d = await as("sarah@example.invalid");
  ok("the director is told, and names another on the match", (await q(`select 1 from notification where title = 'A pupil first-aider needs an adult'`)).length > 0); await atMatch(d.page);
  ok("...where it says so", await says(d.page, "first-aider-with", /no adult is with T Bekker now/), await text(tid(d.page, "first-aiders")));
  await until(async () => (await tid(d.page, "first-aider-beside").locator("option").count()) > 1);
  await tid(d.page, "first-aider-beside").selectOption({ index: 1 }); await tid(d.page, "first-aider-beside-save").click();
  ok("named", await says(d.page, "first-aider-with", /is with them, off the field, and has the phone/), await text(tid(d.page, "first-aiders"))); await leave(d, "the director, again");
  await leave(bag, "the pupil, alone"); bag = await as("mate@example.invalid");
  ok("and his screen is open again", (await bag.page.locator('[data-testid="first-aid-day"][data-state="open"]').count()) === 1, await text(tid(bag.page, "first-aid-door")));

  group("5. His mother says no");
  m = await as(mum); await tid(m.page, "family-aid-no").click(); await tid(m.page, "family-aid-no-yes").click();
  ok("he is off everything", await says(m.page, "family-aid", /isn't a first-aider[\s\S]*You said no/) && (await q(`select 1 from match_first_aider where taken_off_at is null`)).length === 0, await text(tid(m.page, "family-aid")));
  await shot(m.page, "5-parent-no", "family-aid");
  await leave(bag, "the pupil, with another adult"); bag = await as("mate@example.invalid");
  ok("his Home says he isn't one now", /tell his coach/.test(await text(tid(bag.page, "first-aid-door"))) && !/Open the match the boy is playing in/.test(await text(tid(bag.page, "os-main"))), await text(tid(bag.page, "first-aid-door"))); await leave(bag, "the pupil");
  await tid(m.page, "family-aid-yes").click(); ok("her yes takes it back, and puts him on nothing", await until(async () => (await tid(m.page, "family-aid").count()) === 0) && (await q(`select 1 from match_first_aider where taken_off_at is null`)).length === 0);
  await leave(m, "his mother, again");
} catch (e) {
  ok(`the walk threw: ${String(e.message).slice(0, 300)}`, false, String(e.stack).split("\n").find((l) => /smoke-browser-matchday-people/.test(l)));
} finally {
  await browser.close().catch(() => {});
  web.close(); apiProc.kill("SIGTERM"); await pool.end().catch(() => {});
}
if (fail && apiErr.length) console.log("\nServer stderr:\n" + apiErr.join("").split("\n").slice(0, 10).join("\n"));
console.log(`\n${"─".repeat(52)}\nBROWSER MATCHDAY PEOPLE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
