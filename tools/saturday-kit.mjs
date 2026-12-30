/**
 * What the two Saturday walks share (smoke-browser-saturday, smoke-browser-saturday-more): the school the evening
 * before, sixteen people, a person and his thumb, and the pad. A walk begins, runs its jobs, and finishes.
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

refuseUnlessLocal("the Saturday walks");
const PORT = port(8877);
/** An IP address has no phones (WebAuthn): a walk that touches one is served at localhost, and asks for its port first. */
export const BASE = `http://${process.env.WALK_HOST ?? "127.0.0.1"}:${PORT}`;
const SHOTS = process.env.SATURDAY_SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** Three hours on, and never past midnight here: the day's screens are the day's. */
const START = "least(now() + interval '3 hours', (sa_today() + time '23:59') at time zone 'Africa/Johannesburg')";

let pass = 0, fail = 0;
export const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 900)}` : ""); } };
export const group = (t) => console.log("\n" + t);

// ── The school, the evening before ──────────────────────────────
export const HIL = "11111111-1111-1111-1111-111111111111";
export const OVAL = "ffffffff-0000-0000-0000-000000000001";
export const BEKKER = "aaaaaaaa-0000-0000-0000-000000000002", PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
export const PEOPLE = {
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
export const emailOf = (p) => `saturday.${p}@example.invalid`;
const BOYS = ["L Mokoena", "D Fourie", "A Khoza", "W Steyn", "N Maharaj", "P Zondi", "G Lourens", "S Gumede", "H Joubert"];
async function seed(q) {
  const M = (await q(`insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
    values ($1, '1XI', 'Kearsney College', $2, ${START}, 'T20', 1, 'scheduled') returning id`, [HIL, OVAL]))[0].id;
  await q(`update match set ground_id = $1 where school_id = $2 and starts_at > now() and ground_id is null`, [OVAL, HIL]);
  // Fifteen when this year began, whenever the walk is run: a bowler is on the U15 limit.
  const boys = [];
  for (const [i, n] of BOYS.entries()) boys.push((await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, '1XI', $2, $3, $4, make_date(extract(year from sa_today())::int - 16, 3, 2)) returning id`,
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
export const q = async (t, p = []) => (await pool.query(t, p)).rows;

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", SESSION_SECRET: "walk-not-a-key", ALLOW_DEV_LOGIN: "1",
         PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "saturday-walk-not-a-key-but-long-enough", PUBLIC_TRUST_PROXY_HOPS: "1", SERVE_CLIENT: "apps/web/dist" },
  stdio: ["ignore", "ignore", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

// ── A person, and his thumb ─────────────────────────────────────
export const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
export const until = async (f, ms = 12000) => { const end = Date.now() + ms; do { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)); } while (Date.now() < end); return false; };
export const seen = (page, id, ms) => until(() => tid(page, id).count(), ms);
/** What is on the screen: the open sheet's words, or the page's. */
export const text = (page) => page.evaluate(() => {
  const sheet = [...document.querySelectorAll('[role="dialog"]')].filter((e) => e.getBoundingClientRect().height > 0).pop();
  return (sheet ?? document.querySelector('[data-testid="os-main"]') ?? document.body).innerText.replace(/\s*\n\s*/g, " | ");
});
/** @type {any} */ let browser = null;
/** @type {Record<string, any>} */ const P = {};
const errors = [], jobs = [];
/** A refusal a walk makes on purpose, by its words: the one thing `finish` does not count. @type {RegExp[]} */
export const onPurpose = [];
/** The match, and the person whose job is running: read by the walks, set here alone. @type {any} */
export let M = "", now = null;
let shotN = 0;
/** Somebody whose first sign-in is with a code the office or the owner gave: person -> { email, code }. A walk sets it before his first job. @type {Record<string, { email: string, code: string }>} */
export const withCode = {};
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
  await page.locator("#login-email").fill(withCode[p]?.email ?? emailOf(p));
  if (withCode[p]) await page.locator("#login-password").fill(withCode[p].code);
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
export async function tap(what, nth = 0) {
  const { page } = now;
  // On a phone Raise a concern and Settings are in the header's Menu: the first of his two taps opens it.
  if (["#nav-safeguarding", "#nav-settings"].includes(what) && !(await page.locator(`[data-testid="${what.slice(1)}"]:visible`).count()) && (await tid(page, "header-account").count())) await tap("#header-account");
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
export const choose = async (id, o) => { await tid(now.page, id).selectOption(o); now.taps++; };
export const type = async (id, v) => { await tid(now.page, id).fill(v); now.taps++; };
/** Home, the way the dock's first button goes; what others did meanwhile is read again. */
/** The day comes round to the scorer's part: his pad opens 30 minutes before the match, never earlier (db/253). */
export const padTime = () => q(`update match set starts_at = least(starts_at, now() + interval '20 minutes') where id = $1`, [M]);
export const home = async (page) => { if (await tid(page, "exit-scorer").count()) { await tid(page, "exit-scorer").click(); await afterReads(page, 800); } const d = page.locator('[data-testid="mnav"] [data-testid^="mnav-"]:visible'); await d.nth(1).click(); await afterReads(page, 250); await d.first().click(); await afterReads(page, 500); };
/** On the screen, waited for; its words when it is not. */
export async function shows(n, re) { const { page } = now; const got = await until(async () => re.test(await text(page))); ok(`${now.who}: ${n}`, got, got ? "" : (await text(page)).slice(0, 800)); return got; }
/** A job, from the person's first screen; or, with `stay`, from the screen his phone was left on. */
export async function job(who, what, f, { stay = false } = {}) {
  const page = await person(who);
  if (!stay) await home(page);
  now = { who, page, taps: 0, small: [] };
  const before = fail;
  try { await f(page); } catch (e) { ok(`${who}: ${what}`, false, String(e.message).split("\n")[0]); }
  ok(`${who}, ${what}: every control is 44 px high`, now.small.length === 0, now.small.join(", "));
  jobs.push({ who, what, taps: now.taps, ok: fail === before });
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${String(++shotN).padStart(2, "0")}-${who}-${what.replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}.png`), fullPage: true }).catch(() => {});
}

// ── The pad (as tools/smoke-browser-live-from-pad.mjs and the kit's first walk clear it) ──
export const balls = async () => q(`select innings, kind, ball_type from ball_event where match_id = $1 order by seq`, [M]);
export const legal = (rows, inn) => rows.filter((r) => r.innings === inn && r.kind === "ball" && !["Wd", "Nb"].includes(r.ball_type)).length;
/** Until the pad asks nothing more: the toss, the openers, a bowler, a batter. True when the keys are free. */
export async function padReady(page) {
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
export async function innings(page, inn, runs) {
  for (const [i, r] of runs.entries()) {
    await padReady(page);
    await tid(page, (r ? `run-${r}` : "key-dot")).first().click({ timeout: 5000 });
    if (!(await until(async () => legal(await balls(), inn) >= i + 1, 12000))) throw new Error(`ball ${i + 1} of innings ${inn + 1} did not reach the server`);
  }
  if (!(await seen(page, "innings-review", 12000))) throw new Error(`innings ${inn + 1} did not reach its review gate`);
  await tid(page, "review-confirm").click({ timeout: 5000 });
  await afterReads(page, 800);
}

export const local = (d) => new Date(d.getTime() + 2 * 3600e3).toISOString().slice(0, 16);
export const answerOf = async (boy) => (await q(`select status from match_availability where match_id = $1 and player_id = $2`, [M, boy]))[0]?.status;

/** The school as it stands the evening before, the server up and a browser open. */
export async function begin() {
  for (let i = 0; i < 160 && !(await fetch(`${BASE}/api/health`).then((r) => r.json()).then((j) => j.db === "ok", () => false)); i++) await new Promise((r) => setTimeout(r, 250));
  const S = await seed(q);
  M = S.M;
  browser = await chromium.launch({ ...launchOptions() });
  return S;
}
/** Everything shut, what a person was refused said, the jobs and their taps printed. @param {unknown} [threw] */
export async function finish(threw) {
  if (threw) { console.error(threw); fail++; }
  await browser?.close().catch(() => {});
  api.kill("SIGKILL");
  await pool.end();
  const wrong = errors.filter((e) => !onPurpose.some((re) => re.test(e)));
  ok("no page threw, and nothing a person was offered was refused", wrong.length === 0, wrong.join(" | "));
  console.log("\nThe jobs, and the taps each took");
  for (const j of jobs) console.log(`  ${j.ok ? "✓" : "✗"} ${j.who} · ${j.what} · ${j.taps}`);
  if (fail && apiErr.length) console.log(apiErr.join("").slice(-1500));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
