#!/usr/bin/env node
/**
 * Every role's Saturday, done on a phone. The role tour (smoke-browser-role-tour)
 * proves every screen opens; this proves each person can do the job the day asks
 * of them, from the first screen he lands on, tapping only what is on it.
 *
 * One fixture, one school, from the evening before to the result, in the order
 * the day runs: what one person does is what the next one finds. Every job ends
 * on its outcome (the record, or the next person's screen), never on a page that
 * opened. The taps each job took are printed at the end.
 *
 * Boarding house staff have no sign-in of their own (BOARDING_HOUSE.md slice 1),
 * so their Saturday is the day sheet the office prints them.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-saturday.mjs
 *   SATURDAY_SHOTS=<dir>   a picture at the end of every job
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

refuseUnlessLocal("the Saturday walk");
const PORT = port(8877), BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SATURDAY_SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** Three hours on, and never past midnight here: the day's screens are the day's. */
const START = "least(now() + interval '3 hours', (sa_today() + time '23:59') at time zone 'Africa/Johannesburg')";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 900)}` : ""); } };
const group = (t) => console.log("\n" + t);

// ── The school, the evening before ──────────────────────────────
const HIL = "11111111-1111-1111-1111-111111111111";
const OVAL = "ffffffff-0000-0000-0000-000000000001";
const BEKKER = "aaaaaaaa-0000-0000-0000-000000000002", PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
const PEOPLE = {
  coach: { name: "Bongani Hadebe", role: "coach", team: "1XI" },
  assistant: { name: "Craig Venter", role: "assistantcoach", team: "1XI" },
  manager: { name: "Lindiwe Zuma", role: "teammanager", team: "1XI" },
  scorer: { name: "Ruan Botha", role: "scorer" },
  umpire: { name: "Ashwin Reddy", role: "official", at: "match" },
  groundsman: { name: "Sipho Mkhize", role: "facilities" },
  transport: { name: "Nomsa Dube", role: "transportcoordinator" },
  driver: { name: "Themba Ngcobo", role: "driver" },
  office: { name: "Bronwyn Naicker", role: "schooladmin" },
  director: { name: "Mark Oosthuizen", role: "directorofsport" },
  principal: { name: "Helen Marais", role: "principal" },
  dso: { name: "Thandi Shezi", role: "dso" },
  physio: { name: "Priya Govender", role: "medical" },
  parent: { name: "Anita Pillay", role: "guardian", boy: PILLAY },
  pupil: { name: "R Pillay", role: "player", team: "1XI", boy: PILLAY },
  captain: { name: "T Bekker", role: "player", team: "1XI", boy: BEKKER },
};
const emailOf = (p) => `saturday.${p}@example.invalid`;
const BOYS = ["L Mokoena", "D Fourie", "A Khoza", "W Steyn", "N Maharaj", "P Zondi", "G Lourens", "S Gumede", "H Joubert"];
async function seed(q) {
  const M = (await q(`insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
    values ($1, '1XI', 'Kearsney College', $2, ${START}, 'T20', 1, 'scheduled') returning id`, [HIL, OVAL]))[0].id;
  await q(`update match set ground_id = $1 where school_id = $2 and starts_at > now() and ground_id is null`, [OVAL, HIL]);
  const boys = [];
  for (const [i, n] of BOYS.entries()) boys.push((await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, '1XI', $2, $3, $4, '2010-03-02') returning id`,
    [HIL, n, 10 + i, i % 3 ? "batter" : "bowler"]))[0].id);
  const who = {};
  for (const [p, t] of Object.entries(PEOPLE)) {
    const id = who[p] = (await q(`insert into app_user (school_id, email, name, role, teams) values ($1, $2, $3, $4, $5) returning id`, [HIL, emailOf(p), t.name, t.role, t.team ? [t.team] : []]))[0].id;
    for (const r of t.role === "player" ? ["player", "selfaccess"] : [t.role]) {
      const a = (await q(`insert into role_assignment (person_id, role, school_id, team_code, fixture_id) values ($1, $2, $3, $4, $5) returning id`, [id, r, HIL, r === "selfaccess" ? null : t.team ?? null, t.at === "match" ? M : null]))[0].id;
      if (p === "umpire") await q(`insert into match_official (match_id, school_id, duty, person_name, person_id, assignment_id) values ($1, $2, 'umpire', $3, $4, $5)`, [M, HIL, t.name, id, a]);
      if (t.boy && r !== "player") await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
        values ($1, $2, $3, 'verified', (select id from app_user where email = 'registrar@example.invalid'), now(), 'granted', 'popia-2026-01', now())`, [a, t.boy, r === "guardian" ? "parent" : "self"]);
    }
  }
  // Every boy but the restricted one has a family that agreed; M Cele's (the seed's) has not, so he can't be picked.
  const fam = (await q(`insert into app_user (school_id, email, name, role) values ($1, 'saturday.families@example.invalid', 'F Mokoena', 'guardian') returning id`, [HIL]))[0].id;
  const fa = (await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [fam, HIL]))[0].id;
  for (const b of boys.slice(0, 8)) await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
    values ($1, $2, 'parent', 'verified', (select id from app_user where email = 'registrar@example.invalid'), now(), 'granted', 'popia-2026-01', now())`, [fa, b]);
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'scorer', $3, $4)`, [M, HIL, PEOPLE.scorer.name, who.scorer]);
  await q(`update honour set withdrawn_at = now(), withdrawn_reason = 'The walk names another' where school_id = $1 and team_code = '1XI' and kind = 'captain' and withdrawn_at is null`, [HIL]);
  await q(`insert into honour (player_id, school_id, team_code, kind, name, season_id) values ($1, $2, '1XI', 'captain', null, (select id from season where level = 'school' and sa_today() between starts_on and ends_on limit 1))`, [BEKKER, HIL]);
  await q(`insert into injury (school_id, player_id, injury_type, severity, date_injured, phase, restricted, next_review_on) values ($1, $2, 'Hamstring', 'moderate', current_date - 9, 'active', true, sa_today())`, [HIL, boys[8]]);
  // One house, and the boy who boards there, so its staff have a sheet.
  await q(`insert into feature_grant (key, school_id, granted, note) values ('boarding', $1, true, 'the Saturday walk') on conflict (key, school_id) do update set granted = true`, [HIL]);
  const house = (await q(`insert into boarding_house (school_id, name) values ($1, 'Founders') returning id`, [HIL]))[0].id;
  await q(`insert into boarder (player_id, school_id, house_id, kind, valid_from) values ($1, $2, $3, 'full', sa_today() - 30)`, [PILLAY, HIL, house]);
  await q(`update injury set restricted = false, phase = 'cleared', rtw_date = current_date - 1 where player_id = any($1)`, [[BEKKER, PILLAY]]);
  return { M, who, boys };
}

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p = []) => (await pool.query(t, p)).rows;

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", SESSION_SECRET: "walk-not-a-key", ALLOW_DEV_LOGIN: "1",
         PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "saturday-walk-not-a-key-but-long-enough", PUBLIC_TRUST_PROXY_HOPS: "1", SERVE_CLIENT: "apps/web/dist" },
  stdio: ["ignore", "ignore", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

// ── A person, and his thumb ─────────────────────────────────────
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const until = async (f, ms = 12000) => { const end = Date.now() + ms; do { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)); } while (Date.now() < end); return false; };
const seen = (page, id, ms) => until(() => tid(page, id).count(), ms);
/** What is on the screen: the open sheet's words, or the page's. */
const text = (page) => page.evaluate(() => {
  const sheet = [...document.querySelectorAll('[role="dialog"]')].filter((e) => e.getBoundingClientRect().height > 0).pop();
  return (sheet ?? document.querySelector('[data-testid="os-main"]') ?? document.body).innerText.replace(/\s*\n\s*/g, " | ");
});
/** @type {any} */ let browser = null;
/** @type {Record<string, any>} */ const P = {};
const errors = [], jobs = [];
let M = "", now = null, shotN = 0;
async function person(p) {
  if (P[p]) return P[p];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Africa/Johannesburg", locale: "en-ZA", reducedMotion: "reduce" });
  await offline(ctx);
  const page = P[p] = await ctx.newPage();
  watchReads(page);
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
  page.on("pageerror", (e) => errors.push(`${p}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${p}: ${m.text().slice(0, 200)}`); });
  page.on("response", async (r) => { const m = r.request().method(); if (r.url().startsWith(`${BASE}/api/`) && !["GET", "OPTIONS"].includes(m) && r.status() >= 400) errors.push(`${p}: ${r.status()} ${m} ${r.url().slice(BASE.length)} ${(await r.text().catch(() => "")).slice(0, 160)}`); });
  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  const start = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
  if (await start.count()) await start.click().catch(() => {});
  await page.locator("#login-email").fill(emailOf(p));
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click();
  await page.waitForSelector('[data-testid="os-main"]', { timeout: 25000 });
  await afterReads(page, 1200);
  return page;
}
const words = (w) => (w instanceof RegExp ? w : new RegExp(`^\\s*${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"));
/**
 * One tap on what is on the screen: "#a-test-id", or the words on it. It counts. What isn't there, is under 44 px
 * where a thumb needs it, or is dead fails the job by name.
 */
async function tap(what, nth = 0) {
  const { page } = now;
  const l = what instanceof RegExp || !what.startsWith("#")
    ? page.locator('button:visible, a:visible, summary:visible, [role="tab"]:visible, [role="button"]:visible', { hasText: words(what) })
    : page.locator(`[data-testid="${what.slice(1)}"]:visible`);
  if (!(await until(async () => (await l.count()) > nth))) throw new Error(`"${what}" is not on the screen: ${(await text(page)).slice(0, 500)}`);
  const b = l.nth(nth);
  await b.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const box = await b.boundingBox();
  if (box && Math.round(box.height) < 44) now.small.push(`${what} ${Math.round(box.width)}x${Math.round(box.height)}`);
  await b.click({ timeout: 6000 });
  now.taps++;
  await afterReads(page, 350);
}
/** A choice in a list, or words typed: two taps at the least on a phone, counted as one act. */
const choose = async (id, o) => { await tid(now.page, id).selectOption(o); now.taps++; };
const type = async (id, v) => { await tid(now.page, id).fill(v); now.taps++; };
/** Home, the way the dock's first button goes; what others did meanwhile is read again. */
const home = async (page) => { const d = page.locator('[data-testid="mnav"] [data-testid^="mnav-"]:visible'); await d.nth(1).click(); await afterReads(page, 250); await d.first().click(); await afterReads(page, 500); };
/** On the screen, waited for; its words when it is not. */
async function shows(n, re) { const { page } = now; const got = await until(async () => re.test(await text(page))); ok(`${now.who}: ${n}`, got, got ? "" : (await text(page)).slice(0, 800)); return got; }
/** A job, from the person's first screen. */
async function job(who, what, f) {
  const page = await person(who);
  await home(page);
  now = { who, page, taps: 0, small: [] };
  const before = fail;
  try { await f(page); } catch (e) { ok(`${who}: ${what}`, false, String(e.message).split("\n")[0]); }
  ok(`${who}, ${what}: every control is 44 px high`, now.small.length === 0, now.small.join(", "));
  jobs.push({ who, what, taps: now.taps, ok: fail === before });
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${String(++shotN).padStart(2, "0")}-${who}-${what.replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}.png`), fullPage: true }).catch(() => {});
}

// ── The pad (as tools/smoke-browser-matchday-kit.mjs clears it) ──
// ── The pad (as tools/smoke-browser-live-from-pad.mjs and the kit's first walk clear it) ──
const balls = async () => q(`select innings, kind, ball_type from ball_event where match_id = $1 order by seq`, [M]);
const legal = (rows, inn) => rows.filter((r) => r.innings === inn && r.kind === "ball" && !["Wd", "Nb"].includes(r.ball_type)).length;
/** Until the pad asks nothing more: the toss, the openers, a bowler, a batter. True when the keys are free. */
async function padReady(page) {
  let typed = 0;
  for (let i = 0; i < 20; i++) {
    if (await tid(page, "innings-review").count()) return true;
    const dialog = (await page.locator('[role="dialog"]').count()) > 0;
    const t = dialog ? await text(page) : "";
    if (await tid(page, "toss-sheet").count()) {
      await tid(page, "toss-won-home").click({ timeout: 3000 }).catch(() => {});
      await tid(page, "toss-decision-bat").click({ timeout: 3000 }).catch(() => {});
      await tid(page, "toss-confirm").click({ timeout: 3000 }).catch(() => {});
      await afterReads(page, 600); continue;
    }
    const bowler = page.locator('[data-testid="bowler-choice"]:not([disabled])');
    if (await bowler.count()) { await bowler.first().click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
    // A side the pad cannot read is typed as it comes in (a late run: the away side's names come only with the check book).
    const bowlerName = page.locator("input[aria-label='Bowler name']");
    if (dialog && await bowlerName.count() && /Nobody listed/.test(t)) {
      await bowlerName.first().fill("K Bowler");
      await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 3000 }).catch(() => {});
      await afterReads(page, 400); continue;
    }
    const batterName = page.locator('input[aria-label="Player name"]');
    if (await batterName.count()) { await batterName.first().fill(`K Batter ${++typed}`); await batterName.first().press("Enter"); await afterReads(page, 400); continue; }
    if (dialog && /Available to Bat|Batting Order|Opening/i.test(t)) {
      const pick = page.locator('[role="dialog"] button:not([disabled])', { hasText: /^\s*\d+\s*\n?\s*[A-Z]/ }).first();
      if (await pick.count()) { await pick.click({ timeout: 1500 }).catch(() => {}); await afterReads(page, 400); continue; }
    }
    const next = page.locator('[role="dialog"] button:not([disabled])', { hasText: /\bNEXT\b|Next\s*$|^Start|Confirm/i });
    if (dialog && await next.count()) { await next.first().click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
    if (!dialog && await tid(page, "scoring-blocked-fix").count()) { await tid(page, "scoring-blocked-fix").click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
    if (!dialog && !(await tid(page, "scoring-blocked").count()) && await tid(page, "basic-pad").count()) return true;
    if (!dialog && !(await tid(page, "basic-pad").count())) {
      await tid(page, "pad-menu").click({ timeout: 2000 }).catch(() => {});
      await tid(page, "pad-basic-scoring").click({ timeout: 2000 }).catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
    }
    await afterReads(page, 400);
  }
  return (await tid(page, "basic-pad").count()) > 0;
}
/** An innings: each run key in turn, each ball waited for on the server, then the review gate confirmed. */
async function innings(page, inn, runs) {
  for (const [i, r] of runs.entries()) {
    await padReady(page);
    await tid(page, `run-${r}`).first().click({ timeout: 5000 });
    if (!(await until(async () => legal(await balls(), inn) >= i + 1, 12000))) throw new Error(`ball ${i + 1} of innings ${inn + 1} did not reach the server`);
  }
  if (!(await seen(page, "innings-review", 12000))) throw new Error(`innings ${inn + 1} did not reach its review gate`);
  await tid(page, "review-confirm").click({ timeout: 5000 });
  await afterReads(page, 800);
}

const local = (d) => new Date(d.getTime() + 2 * 3600e3).toISOString().slice(0, 16);
const answerOf = async (boy) => (await q(`select status from match_availability where match_id = $1 and player_id = $2`, [M, boy]))[0]?.status;

try {
  for (let i = 0; i < 160 && !(await fetch(`${BASE}/api/health`).then((r) => r.json()).then((j) => j.db === "ok", () => false)); i++) await new Promise((r) => setTimeout(r, 250));
  const S = await seed(q);
  M = S.M;
  browser = await chromium.launch({ ...launchOptions() });

  group("The evening before");
  await job("parent", "says her son can play", async () => {
    await shows("the fixture, its time and its ground are the first thing", /NEXT FIXTURE.*Kearsney College.*Gordon Sherwood Oval/);
    await tap("Available");
    await shows("it says where the answer went", /Sent to the coach/);
    ok("the answer is on record", await until(async () => (await answerOf(PILLAY)) === "available"));
  });
  await job("captain", "says he can play", async () => { await tap("Available"); ok("his answer is on record", await until(async () => (await answerOf(BEKKER)) === "available")); });
  await job("pupil", "sees his mother has answered for him", async () => { await shows("who said it", /YOUR ANSWER.*Said by Anita Pillay/); });
  await job("manager", "chases the boys who have not answered", async (page) => {
    await tap(/Chase ›/);
    await shows("the boys are named, each with his answer to tap", /v Kearsney College.*NOT ANSWERED.*Available \| Doubtful \| Unavailable/);
    for (const b of S.boys.slice(0, 8)) await tap(`#availability-set-${b}-available`);
    ok("every one is on record", await until(async () => (await q(`select count(*)::int n from match_availability where match_id = $1 and status = 'available'`, [M]))[0].n === 10));
    await home(page);
    await shows("Today asks for what is left, by name", /have not answered|has not answered/);
  });
  await job("coach", "picks the side", async (page) => {
    await tap(/Pick the side ›/);
    ok("coach: one tap from Today is the picker itself", await seen(page, "pick-side-save"));
    for (let i = 0; i < 11; i++) { await page.locator('[data-testid^="pick-xi-"]:not([disabled])', { hasText: /^Pick$/ }).first().click({ timeout: 5000 }); now.taps++; }
    await choose("pick-captain", { label: "T Bekker" });
    await choose("pick-keeper", { label: "D Fourie" });
    await tap("#pick-side-save");
    await shows("the side is there to read", /11 named/);
    ok("eleven are on the sheet", (await q(`select count(*)::int n from match_squad where match_id = $1 and side = 'home'`, [M]))[0].n === 11);
  });
  await job("transport", "books the bus and names its driver", async () => {
    await tap("Transport ·");
    await shows("today's fixture is the first with no bus", /FIXTURES WITH NO BUS YET \| Hilton College 1XI v Kearsney College/);
    await tap(`#trip-open-${M}`);
    await choose("trip-vehicle", { index: 2 });
    await choose("trip-driver", { label: PEOPLE.driver.name });
    const [{ at }] = await q(`select least(now() + interval '1 hour', (sa_today() + time '23:58') at time zone 'Africa/Johannesburg') at`);
    await type("trip-departs", local(at));
    await type("trip-returns", local(new Date(at.getTime() + 7 * 3600e3)));
    await type("trip-pickup", "Main gate");
    await type("trip-seats", "14");
    await tap("Book this trip"); await tap("Yes, book it");
    await shows("the trip is on the page with its driver", /Booked\..*Themba Ngcobo/);
  });
  await job("groundsman", "says the ground is ready and what was done", async () => {
    await tap("Ready");
    await shows("his word is on the ground", /The ground is ready, said at/);
    await tap("Water");
    await shows("the work is on the log", /Watered/);
    ok("the word is on record", (await q(`select count(*)::int n from ground_word where ground_id = $1`, [OVAL]))[0].n >= 1);
  });
  await job("groundsman", "files the pitch report and says which strip", async (page) => {
    await tap("#gk-open-pitch-form");
    await tap("#gk-pitch-surface-hard"); await tap("#gk-pitch-pace-quick"); await tap("#gk-pitch-favours-seam"); await tap("#gk-pitch-coversOn-false");
    await tap("File pitch report");
    ok("the report is on record", await until(async () => (await q(`select count(*)::int n from match_pitch_report where match_id = $1`, [M]))[0].n === 1), await text(page));
    await tap("#gk-open-square"); await tap("#gk-strip-add"); await tap("#gk-strip-save"); await tap("#gk-strip-cancel");
    await tap("#gk-strip-which"); await tap("#gk-strip-pick-1");
    ok("the strip is on record for the match", await until(async () => (await q(`select count(*)::int n from match_strip where match_id = $1`, [M]))[0].n === 1), await text(page));
  });
  await job("physio", "looks at the boy due a review", async (page) => {
    await tap("Open Who's out");
    await tap(/^\s*H Joubert.*Review due/s);
    await tap("Review this injury");
    ok("physio: the form is on the screen, not under it", await tid(page, "review-phase").evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }));
    await tap("+7"); await tap("Save review");
    ok("the review is on record", await until(async () => (await q(`select count(*)::int n from injury_review r join injury i on i.id = r.injury_id where i.player_id = $1`, [S.boys[8]]))[0].n === 1));
  });

  await job("office", "prints the boarding house's day sheet", async (page) => {
    await tap("School"); await tap("#home-staff-section-management"); await tap("#mgmt-tab-boarding");
    await tap("#sheet-show");
    await shows("the boy who boards, and the match he is at", /Founders.*R Pillay.*Kearsney/s);
    ok("office: ...on paper for the house", (await tid(page, "sheet-paper").count()) === 1);
  });
  await job("parent", "tells the DSO something is wrong", async (page) => {
    await tap("#nav-safeguarding"); await tap(/^\s*Raise a concern\s*$/); await tap("#sg-about-child");
    await shows("the kinds", /bullying/i);
    await tap("#sg-nature-bullying"); await tap("#sg-certainty-suspicion"); await tap("#sg-how-told");
    await type("sg-account", "An invented worry for the Saturday walk, about nobody.");
    await tap(/^Send to the DSO/);
    ok("parent: it says it went, with its number", await seen(page, "sg-reference"), await text(page));
  });
  await job("dso", "reads what came in and answers it", async (page) => {
    await tap("#nav-safeguarding");
    await shows("the inbox holds it", /SG-/);
    await tap(/SG-/);
    await shows("her account, word for word", /An invented worry for the Saturday walk/);
    await type("sg-note-body", "Phoned her at eight. Seeing the boy on Monday.");
    await tap(/^Add to the record$/);
    ok("the note is on record", await until(async () => (await q(`select count(*)::int n from safeguarding_concern_note where body like 'Phoned her%'`))[0].n === 1), await text(page));
  });

  group("The morning");
  await job("driver", "drives the bus there", async () => {
    await shows("where, when, from where and for whom", /Departure.*Kearsney College.*To Gordon Sherwood Oval.*Main gate/);
    await tap("Who is on the bus");
    await shows("who is on it, and whom to ring", /11 boys are on the team sheet.*\+27/);
    await tap("We've left");
    ok("the bus is on its way", await until(async () => (await q(`select departed_at from trip where match_id = $1`, [M]))[0]?.departed_at));
    await tap("We've arrived");
    ok("...and there", await until(async () => (await q(`select arrived_at from trip where match_id = $1`, [M]))[0]?.arrived_at));
  });
  await job("parent", "sees he is picked, and where the bus is", async () => { await shows("the side and the bus", /The bus has arrived.*named, batting \d+.*R Pillay · your child/); });
  await job("captain", "reads his side", async () => { await shows("his card", /CAPTAIN · HILTON COLLEGE 1XI.*11 named in the side/); await tap("Match day"); await shows("the side", /T Bekker/); });
  await job("assistant", "reads the side", async () => { await tap("Open the Coach tab"); await shows("the side", /11 named.*T Bekker/); });
  await job("umpire", "finds his match", async () => { await shows("where and when", /YOU ARE DOWN FOR.*Kearsney College.*Umpire\. .*Gordon Sherwood Oval/); await tap("Open the match"); await shows("the match", /Kearsney College/); });

  group("The match");
  await job("scorer", "scores the match to its end", async (page) => {
    await tap("Start scoring");
    ok("scorer: the pad asks the toss", await seen(page, "toss-sheet"));
    await padReady(page);
    await innings(page, 0, [4, 1, 0, 6, 1, 2]);
    await page.locator("button:not([disabled])", { hasText: /Start 2nd Innings/ }).first().click({ timeout: 6000 });
    await innings(page, 1, [1, 0, 1, 0, 1, 0]);
    await shows("the match is over", /Match Complete/i);
    ok("every ball is with the server", await until(async () => legal(await balls(), 0) === 6 && legal(await balls(), 1) === 6));
  });

  group("The result");
  await job("coach", "confirms the match is finished", async (page) => {
    await shows("the board has stopped asking for runs", /won by 11 runs · provisional/);
    ok("coach: nobody is on strike in a match that is over", !/on strike|Need \d+ off/.test(await text(page)), await text(page));
    await tap("Confirm the result");
    await tap("Confirm the result");
    ok("the match is finished", await until(async () => (await q(`select status from match where id = $1`, [M]))[0].status === "complete"), await text(page));
  });
  await job("umpire", "confirms the result", async (page) => {
    await tap("Confirm the result");
    await tap("#mc-official-confirm"); await tap("#mc-official-confirm-go");
    ok("it is confirmed", await until(async () => (await q(`select count(*)::int n from match_result_confirmation where match_id = $1`, [M]))[0].n === 1), await text(page));
  });
  await job("director", "makes the result official", async (page) => {
    await shows("the result waits for him on Today", /NEEDS YOU.*Kearsney College/);
    await page.locator(`[data-testid^="needs-you-open-"][data-testid*="${M}"]`).first().click({ timeout: 5000 }); now.taps++; await afterReads(page, 500);
    await tap("#mc-official-acknowledge"); await tap("#mc-official-acknowledge-go");
    await shows("it says so", /Official/);
  });
  await job("captain", "names the Player of the Match", async (page) => {
    await tap("Open v Kearsney College"); await tap("#mc-more"); await tap("#mc-tab-captain");
    await shows("the choice is his, and who decides", /Nominate one team-mate\. .* decides\./);
    await page.locator('[data-testid="mc-captain-potm-suggestions"] label').first().click(); now.taps++;
    await tap("#mc-captain-potm-nominate"); await tap("#mc-captain-potm-confirm-go");
    ok("his choice is on record", await until(async () => (await q(`select count(*)::int n from recognition_nomination where match_id = $1`, [M]))[0].n === 1), await text(page));
  });
  await job("coach", "awards the Player of the Match", async (page) => {
    await shows("the captain's choice waits for him on Today", /Player of the Match to decide/);
    await page.locator('[data-testid^="needs-you-open-"]').first().click({ timeout: 5000 }); now.taps++; await afterReads(page, 500);
    await tap("#mc-potm-nomination-confirm"); await tap("#mc-potm-nomination-go");
    ok("the award is made", await until(async () => (await q(`select count(*)::int n from honour where match_id = $1 and withdrawn_at is null`, [M]))[0].n === 1), await text(page));
  });
  await job("parent", "reads the result", async () => { await shows("won, and the score", /Hilton College 1XI won by 11 runs/); });
  await job("principal", "reads the result", async () => { await shows("the result", /Hilton College 1XI won by 11 runs/); });
  await job("driver", "says when they are back", async (page) => {
    const [{ was }] = await q(`select return_at was from trip where match_id = $1`, [M]);
    await tap("#trip-return-open");
    await type("trip-return-at", local(new Date(was.getTime() + 30 * 60e3)));
    await tap("#trip-return-save"); await tap("#trip-return-yes");
    await shows("the families are told", /Saved\. The side's families are told\./);
    ok("the new time is on the trip", await until(async () => (await q(`select return_at > $2 later from trip where match_id = $1`, [M, was]))[0].later), await text(page));
  });
  await job("parent", "sees when to fetch him", async () => { const [{ t }] = await q(`select to_char(return_at at time zone 'Africa/Johannesburg', 'HH24:MI') t from trip where match_id = $1`, [M]); await tap("Notices"); await shows("the new time back", new RegExp(t)); });

} catch (e) {
  console.error(e); fail++;
} finally {
  await browser?.close().catch(() => {});
  api.kill("SIGKILL");
  await pool.end();
}
ok("no page threw, and nothing a person was offered was refused", errors.length === 0, errors.join(" | "));
console.log("\nThe jobs, and the taps each took");
for (const j of jobs) console.log(`  ${j.ok ? "✓" : "✗"} ${j.who} · ${j.what} · ${j.taps}`);
if (fail && apiErr.length) console.log(apiErr.join("").slice(-1500));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
