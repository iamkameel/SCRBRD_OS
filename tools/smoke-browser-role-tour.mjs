#!/usr/bin/env node
/**
 * Every role, signed in on a phone, and every door it is given.
 *
 * For each role in packages/policy/src/roles.mjs (read from the file, so a new
 * role fails here until TOUR below knows it) this walk makes an account that
 * holds that role and nothing else at the seeded school, gives it something to
 * do (a trip for the driver, a fixture for the umpire, an injury for the
 * medical room), signs in at 390 wide, reads its menu, and opens every
 * destination, every section and tab, and the first row of every list. It
 * fails on:
 *
 *   - a request a screen made that was refused or fell over (4xx, 5xx)
 *   - an error in the page's console, an uncaught one, or a panel that fell over
 *   - a screen with no heading, or still loading once its reads are done
 *   - a section of a home with nothing under its bar
 *   - an empty list whose words say neither what will be there nor who fills it
 *   - a button the server refuses to the person it is offered to (401, 403)
 *   - a menu entry that leads somewhere else, or back to /app
 *   - a role that never sees the one real thing it was given (`sees`)
 *
 * EACH ROLE HAS A COPY OF ITS OWN. The database is copied afresh for each role
 * and dropped after it, so a button can be pressed and the server's own answer
 * heard, and nothing one person did is on the next one's screens.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-role-tour.mjs            every role
 *   node tools/smoke-browser-role-tour.mjs 1/14                     its share of them (CI's shards)
 *   node tools/smoke-browser-role-tour.mjs coach,driver             these
 *   TOUR_OUT=<dir>   write what each role saw there (JSON), and its screens (PNG)
 *   TOUR_DEBUG=1     print each stop
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { ROLES } from "../packages/policy/src/roles.mjs";
import { HOMES, UNDER } from "../apps/web/src/design/homes.js";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, dbName, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { sqlIn } from "./walk-fixture.mjs";

refuseUnlessLocal("the role tour");

const PORT = port(8873);
const BASE = `http://127.0.0.1:${PORT}`;
const GOLD = `${dbName()}_tour_gold`, SCRATCH = `${dbName()}_tour_copy`;
const OUT = process.env.TOUR_OUT ?? "";
const DEBUG = !!process.env.TOUR_DEBUG;
/** The most controls pressed for one role. Reaching it is reported and fails: a tour cut short is not a tour. */
const MOST = 600;
/** How many presses from a menu entry it still looks for new controls. */
const DEEP = Number(process.env.TOUR_DEEP ?? 5);

const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
const CELE = "aaaaaaaa-0000-0000-0000-000000000004";
const OVAL = "ffffffff-0000-0000-0000-000000000001";
const SCORED = "77777777-0000-0000-0000-000000000004"; // 1XI v Maritzburg College, complete, with a ball log

/**
 * What each role is given, and the one real thing it must then see.
 *   at      which assignment: "school" (the default), "team" (1XI), "none" (no school), "match", "union"
 *   also    roles held with it, where one alone is nobody's account
 *   subject the boys it names
 *   chooses a list box the screen asks for before it shows anybody, by its test id, and the words of the choice
 *   sees    words from the seed that must be on one of its screens
 * @type {Record<string, { at?: string, also?: string[], subject?: string[], chooses?: Record<string, string>, sees: RegExp }>}
 */
const TOUR = {
  superadmin:           { at: "none", sees: /Hilton College/ },
  platformadmin:        { at: "none", sees: /Tour Valley High/ },
  principal:            { sees: /Tour Day XI/ },
  directorofsport:      { sees: /Tour Day XI/ },
  schooladmin:          { sees: /Tour Day XI/ },
  sportsadmin:          { sees: /Tour Day XI/ },
  coach:                { at: "team", sees: /Tour Day XI/ },
  assistantcoach:       { at: "team", sees: /Tour Day XI/ },
  teammanager:          { at: "team", sees: /Tour Day XI/ },
  // A pupil's account is always the two together (enrol gives both).
  player:               { at: "team", also: ["selfaccess"], subject: [PILLAY], sees: /Tour Day XI/ },
  guardian:             { subject: [PILLAY], sees: /R Pillay/ },
  spectator:            { sees: /Tour Day XI/ },
  selfaccess:           { subject: [PILLAY], sees: /R Pillay/ },
  enquiry:              { subject: [PILLAY], sees: /R Pillay/ },
  scorer:               { sees: /Tour Day XI/ },
  official:             { at: "match", sees: /You are the umpire/ },
  analyst:              { sees: /Tour Day XI/ },
  scout:                { sees: /R Pillay/ },
  medical:              { sees: /R Pillay/ },
  fitness:              { sees: /R Pillay/ },
  transportcoordinator: { sees: /Tour gate/ },
  driver:               { sees: /Tour gate/ },
  facilities:           { sees: /Gordon Sherwood Oval/ },
  finance:              { sees: /invoice/i },
  sponsorship:          { sees: /Tour Outfitters/ },
  media:                { sees: /Tour Day XI/ },
  competitionadmin:     { at: "none", sees: /KZN Schools T20 League/ },
  // Every boy listed to a selector is a read his family is shown, so the list waits for a school and his tap.
  unionselector:        { at: "union", chooses: { "selection-school": "Hilton College" }, sees: /R Pillay/ },
  dso:                  { sees: /SG-TOUR-0001/ },
};

/**
 * The findings that are right as they are, each with why. Matched on role
 * ("*" for any), kind and words; one that matches nothing in a full tour is
 * reported, so this table cannot outlive its reasons.
 * @type {{ role: string, kind: string, what: RegExp, why: string }[]}
 */
const EXPECTED = [
  { role: "finance", kind: "never sees what it was given", what: /invoice/, why: "invoicing is not built" },
  { role: "scout", kind: "never sees what it was given", what: /Pillay/, why: "scouting has its reads and no screen yet (tools/check-doors.mjs)" },
  { role: "*", kind: "request failed", what: /^404 GET \/api\/demo\/match /, why: "the sign-in page asks whether this is a demonstration copy, and one that is not says 404 (browser-demo-start)" },
  { role: "player", kind: "request failed", what: /^404 GET \/api\/players\/:id\/hand /, why: "this is a second account over a boy who has his own sign-in, and only his own says how he bats (browser-own-hand walks his)" },
  { role: "selfaccess", kind: "request failed", what: /^404 GET \/api\/players\/:id\/hand /, why: "this is a second account over a boy who has his own sign-in, and only his own says how he bats (browser-own-hand walks his)" },
  { role: "*", kind: "request failed", what: /^403 GET \/api\/matches\/:id\/scorebook /, why: "the fixture asks what this person may do with a paper scorebook, and draws nothing for who may do nothing" },
  { role: "*", kind: "request failed", what: /^403 GET \/api\/matches\/:id\/scorers /, why: "the Scorers line is the fixture's staff's; the server decides who that is and the line is left out" },
  { role: "*", kind: "request failed", what: /^403 GET \/api\/matches\/:id\/check-book\/(sides|overs) /, why: "a second scorer's book is switched off at the seeded school, and the pad reads the sides as it did before there was one" },
  { role: "*", kind: "request failed", what: /^403 GET \/api\/(matches\/:id\/lifts|lifts\/standing) /, why: "lifts are switched off at the seeded school, and the panel draws nothing" },
];

/**
 * What each role's tour takes, in seconds (25 Dec 2026, on a busy machine).
 * A part's length is the sum, so the split has to know the long ones; a role
 * not named here costs the middle of them. A wrong figure costs balance only.
 * @type {Record<string, number>}
 */
const SECONDS = {
  directorofsport: 570, superadmin: 500, schooladmin: 430, coach: 430, sportsadmin: 370, principal: 340, assistantcoach: 310,
  teammanager: 290, dso: 190, fitness: 190, analyst: 180, medical: 170, scorer: 160, platformadmin: 150, media: 150,
  guardian: 140, facilities: 140, competitionadmin: 120, transportcoordinator: 120, player: 100, spectator: 100, official: 100,
  scout: 100, selfaccess: 70, sponsorship: 70, finance: 50, enquiry: 50, driver: 50, unionselector: 30,
};
/** Part i of n: the longest first, each to the shortest part so far, so every role is in exactly one. */
function share(/** @type {number} */ i, /** @type {number} */ n) {
  const cost = (/** @type {string} */ r) => SECONDS[r] ?? 150, load = new Array(n).fill(0);
  /** @type {string[]} */
  const mine = [];
  for (const r of [...ROLES].sort((a, b) => cost(b) - cost(a) || ROLES.indexOf(a) - ROLES.indexOf(b))) {
    const k = load.indexOf(Math.min(...load));
    load[k] += cost(r);
    if (k === i - 1) mine.push(r);
  }
  return mine;
}

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 600)}` : ""); } };

// ── Which roles this run is for ─────────────────────────────────
const arg = process.argv[2] ?? process.env.TOUR_ROLES ?? "";
const part = /^(\d+)\/(\d+)$/.exec(arg);
/** @type {string[]} */
const roles = part ? share(Number(part[1]), Number(part[2]))
  : arg ? arg.split(",").map((r) => r.trim()).filter(Boolean) : [...ROLES];
ok("every role in the policy is on the tour", ROLES.every((r) => TOUR[r]), ROLES.filter((r) => !TOUR[r]).join(", "));
ok("the tour knows no role the policy does not", Object.keys(TOUR).every((r) => ROLES.includes(r)));
ok("the roles asked for exist", roles.every((r) => TOUR[r]), roles.filter((r) => !TOUR[r]).join(", "));

// ── What they are given to work on ──────────────────────────────
const emailOf = (/** @type {string} */ role) => `tour.${role}@example.invalid`;
const adminUrl = () => { const u = new URL(ownerUrl()); u.pathname = "/postgres"; return u.href; };
const onDb = (/** @type {string} */ url, /** @type {string} */ name) => { const u = new URL(url); u.pathname = `/${name}`; return u.href; };

async function seed() {
  const c = new pg.Client({ connectionString: ownerUrl() });
  await c.connect();
  const q = async (/** @type {string} */ t, /** @type {any[]} */ p = []) => (await c.query(t, p)).rows;
  await q("begin");
  const union = (await q(`select id from school where kind = 'union' and lower(btrim(province)) = 'kwazulu-natal' and archived_at is null order by id limit 1`))[0]?.id
    ?? (await q(`insert into school (code, name, kind, province) values ('TOURKZN', 'Tour KZN Union', 'union', 'KwaZulu-Natal') returning id`))[0].id;
  // Today's fixture, its side named, on the Oval; later today, so it is still to come.
  const day = (await q(`insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status)
    values ($1, '1XI', 'Tour Day XI', $2, least(now() + interval '3 hours', (sa_today() + time '23:58') at time zone 'Africa/Johannesburg'), 'T20', 20, 'scheduled') returning id`, [HIL, OVAL]))[0].id;
  /** @type {Record<string, string>} */
  const who = {};
  for (const [role, t] of Object.entries(TOUR)) {
    const school = t.at === "none" ? null : t.at === "union" ? union : HIL;
    const team = t.at === "team" ? "1XI" : null;
    const id = who[role] = (await q(`insert into app_user (school_id, email, name, role, player_id, teams) values ($1, $2, $3, $4, null, $5) returning id`,
      [school, emailOf(role), `Tour ${role[0].toUpperCase()}${role.slice(1)}`, role, team ? [team] : []]))[0].id;
    for (const r of [role, ...(t.also ?? [])]) {
      const a = (await q(`insert into role_assignment (person_id, role, school_id, team_code, fixture_id) values ($1, $2, $3, $4, $5) returning id`,
        [id, r, school, r === role ? team : null, t.at === "match" ? day : null]))[0].id;
      if (role === "official") await q(`insert into match_official (match_id, school_id, duty, person_name, person_id, assignment_id) values ($1, $2, 'umpire', 'Tour Official', $3, $4)`, [day, HIL, id, a]);
      if (["guardian", "selfaccess", "enquiry"].includes(r)) for (const boy of t.subject ?? [])
        await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
                 values ($1, $2, $3, 'verified', (select id from app_user where email = 'registrar@example.invalid'), now(), 'granted', 'popia-2026-01', now())`, [a, boy, r === "guardian" ? "parent" : r === "enquiry" ? "enquiry" : "self"]);
    }
  }
  // The umpire has also stood in the match that was scored, whose result is his to confirm.
  const stood = (await q(`insert into role_assignment (person_id, role, school_id, fixture_id) values ($1, 'official', $2, $3) returning id`, [who.official, HIL, SCORED]))[0].id;
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id, assignment_id) values ($1, $2, 'umpire', 'Tour Official', $3, $4)`, [SCORED, HIL, who.official, stood]);
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'scorer', 'Tour Scorer', $3)`, [day, HIL, who.scorer]);
  await q(`insert into match_squad (match_id, player_id, side, batting_no) select $1, player_id, side, batting_no from match_squad where match_id = (select match_id from match_squad where side = 'home' group by match_id order by count(*) desc, match_id limit 1) and side = 'home'`, [day]);
  await q(`insert into trip (match_id, school_id, vehicle_id, driver_id, depart_at, return_at, pickup, seats_taken)
           select $1, $2, (select id from vehicle where school_id = $2 and active order by capacity desc limit 1), $3, ${sqlIn("1 hour")}, now() + interval '8 hours', 'Tour gate', 14`, [day, HIL, who.driver]);
  const sponsor = (await q(`insert into sponsor (school_id, name, category) select $1, 'Tour Outfitters', name from sponsor_category where permitted order by name limit 1 returning id`, [HIL]))[0].id;
  await q(`insert into sponsorship (school_id, sponsor_id, placement, starts_on, ends_on) values ($1, $2, 'scorecard_footer', current_date - 5, current_date + 90)`, [HIL, sponsor]);
  await q(`insert into scout_accreditation (person_id, organisation, scout_role, verification_status, verified_by, verified_at) values ($1, 'Tour Cricket Union', 'regional_selector', 'verified', $2, now())`, [who.scout, who.platformadmin]);
  const mother = (await q(`select id from app_user where email = 'parent@example.invalid'`))[0].id;
  await q(`insert into player_scouting_consent (player_id, consent_state, decided_by, decided_at) values ($1, 'granted', $2, now()) on conflict (player_id) do update set consent_state = 'granted'`, [PILLAY, mother]);
  // Who gave it is the signed-in person's, whatever the row says.
  await q(`select set_config('app.user_id', $1, true)`, [mother]);
  await q(`insert into passport_consent (player_id, to_school_id) values ($1, $2)`, [PILLAY, union]);
  await q(`select set_config('app.user_id', '', true)`);
  await q(`insert into safeguarding_concern (reference, tenant_id, school_id, about_kind, subject_text, nature, certainty, account)
           values ('SG-TOUR-0001', $1, $1, 'unknown', 'Somebody at the nets', '{other}', 'suspicion', 'An invented concern for the role tour, about nobody.')`, [HIL]);
  await q(`insert into school_add_request (person_id, school_name, town, job) values ($1, 'Tour Valley High', 'Howick', 'coach')`, [who.spectator]);
  await q(`insert into match_availability (match_id, player_id, school_id, status, declared_by, fixture_starts_at) select $1, $2, $3, 'available', $4, starts_at from match where id = $1`, [day, CELE, HIL, mother]);
  await q("commit");
  await c.end();
}

// ── The server, on this role's copy ─────────────────────────────
/** @type {string[]} */
const apiErr = [];
function serve(/** @type {string} */ url) {
  const p = spawn(process.execPath, ["services/api/server.mjs"], {
    env: { ...process.env, DATABASE_URL: url, PORT: String(PORT), NODE_ENV: "development", SESSION_SECRET: "role-tour-secret", ALLOW_DEV_LOGIN: "1",
           PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "role-tour-pseudonyms-0123456789abcdef", PUBLIC_TRUST_PROXY_HOPS: "1", SERVE_CLIENT: "apps/web/dist" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  p.stderr.on("data", (d) => apiErr.push(d.toString()));
  return p;
}
async function up() {
  for (let i = 0; i < 160; i++) {
    try { if ((await (await fetch(`${BASE}/api/health`)).json()).db === "ok") return true; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
const ended = (/** @type {import("node:child_process").ChildProcess} */ p) => new Promise((r) => { if (p.exitCode !== null || p.signalCode) return r(null); p.on("exit", r); p.kill("SIGKILL"); });
/** @type {import("node:child_process").ChildProcess | null} */
let api = null;
async function asAdmin(/** @type {string[]} */ sql) {
  const c = new pg.Client({ connectionString: adminUrl() });
  await c.connect();
  try { for (const s of sql) await c.query(s); } finally { await c.end(); }
}
/** A fresh copy for this role: what the last one's presses did to it is gone. */
async function freshCopy() {
  if (api) await ended(api);
  await asAdmin([`drop database if exists "${SCRATCH}" with (force)`, `create database "${SCRATCH}" template "${GOLD}"`]);
  api = serve(onDb(appUrl(), SCRATCH));
  return up();
}

// ── What is found ───────────────────────────────────────────────
/** @typedef {{ role: string, at: string, kind: string, what: string }} Finding */
/** @type {Finding[]} */
const findings = [];
/** @type {Record<string, any>} */
const saw = {};

const tid = (/** @type {any} */ page, /** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
const bare = (/** @type {string} */ s) => s.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id").replace(/\d+/g, "#");

/** Words for an empty list that name nothing: not what would be here, nor who puts it here. Or one word. */
const SAYS_NOTHING = /^(nothing( is)?( here| to show| yet| recorded| to see)*|none( yet)?|no (data|results?|records?|items?)( yet| found| available)?|empty|n\/a|[—–-]*)[.!]?$/i;
const saysNothing = (/** @type {string} */ e) => SAYS_NOTHING.test(e) || e.split(/\s+/).length < 2;

/** One look at the screen that is up. */
async function look(/** @type {any} */ s) {
  // A list still on the wire after the reads are done gets a little longer, then it is a finding.
  const loading = () => s.page.evaluate(() => {
    const seen = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    return [...document.querySelectorAll('[data-testid="skeleton"], [data-state="loading"]')].filter(seen).length + Number(/Reading this page…/.test(document.body.innerText));
  }).catch(() => 0);
  for (let i = 0; i < 20 && await loading(); i++) await s.page.waitForTimeout(300);
  const got = await s.page.evaluate(() => {
    const seen = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
    const main = document.querySelector('[data-testid="os-main"]') ?? document.body;
    const dialog = [...document.querySelectorAll('[role="dialog"]')].filter(seen).pop();
    // A dialog named for a screen reader has its title there.
    const named = dialog?.getAttribute("aria-label") ?? "";
    const heads = [...document.querySelectorAll('h1, h2, h3, h4, [role="heading"]')].filter((e) => seen(e) && (e.textContent ?? "").trim());
    return {
      url: location.pathname, page: main.getAttribute("data-page"), shell: !!document.querySelector('[data-testid="os-main"]'),
      heading: [...(named ? [named] : []), ...heads.map((e) => (e.textContent ?? "").trim().slice(0, 60))].slice(0, 6),
      text: /** @type {HTMLElement} */ (dialog ?? main).innerText.replace(/\s*\n\s*/g, "\n").trim(),
      loading: [...document.querySelectorAll('[data-testid="skeleton"], [data-state="loading"]')].filter(seen).length,
      empties: [...document.querySelectorAll('[data-testid="empty-state"], [data-testid$="-empty"]')].filter(seen).map((e) => /** @type {HTMLElement} */ (e).innerText.trim().replace(/\s+/g, " ")),
      forbidden: [...document.querySelectorAll('[data-state="forbidden"]')].filter(seen).map((e) => /** @type {HTMLElement} */ (e).innerText.trim().replace(/\s+/g, " ").slice(0, 120)),
      failed: [...document.querySelectorAll('[data-state="failed"], [data-state="partial"]')].filter(seen).map((e) => /** @type {HTMLElement} */ (e).innerText.trim().replace(/\s+/g, " ").slice(0, 120)),
      broke: [...document.querySelectorAll('[data-testid="panel-error"]')].map((e) => e.getAttribute("data-panel") ?? "(unnamed)"),
    };
  }).catch((/** @type {Error} */ e) => ({ url: "", page: null, shell: false, heading: ["?"], text: String(e.message), loading: 0, empties: [], forbidden: [], failed: [], broke: [] }));
  if (!got.heading.length) s.find("no heading", got.text.slice(0, 80) || "(blank)");
  if (got.loading) s.find("still loading", got.text.slice(0, 80));
  if (got.text.length < 12) s.find("blank", got.text || "(nothing drawn)");
  for (const p of got.broke) s.find("panel fell over", p);
  for (const f of got.failed) s.find("a read that failed, on screen", f);
  // "Your role may not read …" is an honest panel and not a fault; it is kept, since a screen of them is no use to him.
  for (const f of got.forbidden) if (!s.notes.includes(f)) s.notes.push(f);
  for (const e of got.empties) if (saysNothing(e)) s.find("empty, and does not say what will be here or who fills it", e || "(no words)");
  s.stops.push({ at: s.at(), section: BAR.test(s.trail.at(-1)?.key ?? ""), url: got.url, page: got.page, heading: got.heading, text: got.text.slice(0, 1500), empties: got.empties });
  if (DEBUG) console.log(`    · ${s.role} ${s.at()} (${got.page ?? "no shell"}) ${got.heading[0] ?? ""}`);
  return got;
}

/** Never pressed: the ways out of the session, the shell's own menu (toured on its own), and the phone's file chooser. */
const NEVER = /^(sign(ed)? out|log out|sign out everywhere|switch role|remove this account)/i;
const NEVER_ID = /signout|sign-out|^(sidebar-|rail-|mnav|nav-|drawer|topbar-|header-|role-option|persona-|panel-error|skip-link|demo-banner)/;
/** Pressed last on a screen, since what it does may change the screen: what the words say it writes. */
const WRITES = /save|submit|delete|retire|revoke|withdraw|publish|send|remove|cancel|approve|reject|declare|record|confirm|agree|accept|decline|dispute|finish|finalise|end |mark|claim|disable|enable|depart|arriv|appoint|issue|return/i;

/** The controls a finger could press here now, each with a key that is the same for every row of one list. */
async function controls(/** @type {any} */ page) {
  return page.evaluate(([/** @type {string} */ never, /** @type {string} */ neverId]) => {
    const N = new RegExp(never, "i"), NI = new RegExp(neverId);
    const bare = (/** @type {string} */ s) => s.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id").replace(/\d+/g, "#");
    const seen = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter(seen);
    const root = dialogs.pop() ?? document.querySelector('[data-testid="os-main"]');
    if (!root) return [];
    const out = [], keys = new Set();
    for (const e of root.querySelectorAll('button:not([disabled]), [role="tab"], [role="button"], summary')) {
      if (!seen(e) || e.getAttribute("aria-disabled") === "true") continue;
      const id = e.getAttribute("data-testid") ?? "";
      const t = ((e.textContent ?? "").trim() || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").slice(0, 60);
      if (N.test(t) || (id && NI.test(id))) continue;
      // A row of a list is the same control as its neighbours: same id but for the row, or the same shape under the same parent.
      const kids = e.parentElement ? [...e.parentElement.children].filter((k) => k.tagName === e.tagName) : [];
      const listed = !id && kids.length > 4 && !e.getAttribute("role") && !e.hasAttribute("aria-pressed");
      const key = id ? bare(id) : listed ? `row:${bare((kids[0].textContent ?? "").trim()).slice(0, 24)}` : bare(t);
      if (!key || keys.has(key)) continue;
      keys.add(key);
      e.setAttribute("data-tour", key);
      out.push({ key, id, t });
    }
    return out;
  }, [NEVER.source, NEVER_ID.source]).catch(() => []);
}

async function signIn(/** @type {any} */ s) {
  await s.page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  const start = s.page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
  if (await start.count()) await start.click({ timeout: 5000 }).catch(() => {});
  await s.page.locator("#login-email").fill(emailOf(s.role), { timeout: 15000 }).catch(() => {});
  await s.page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
  const landed = await s.page.waitForSelector('[data-testid="os-main"]', { timeout: 25000 }).then(() => true, () => false);
  await afterReads(s.page, 1200);
  await s.page.waitForSelector('[data-testid="mnav"][data-menu-ready="true"]', { timeout: 15000 }).catch(() => null);
  return landed;
}

/** The menu: the dock, then what the header's Menu holds beside the dock's own homes (Raise a concern first), and the bell. */
async function menuOf(/** @type {any} */ page) {
  const list = (/** @type {string} */ sel) => page.$$eval(sel, (/** @type {Element[]} */ els) => els.map((e) => ({ id: e.getAttribute("data-testid") ?? "", word: (/** @type {HTMLElement} */ (e).innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ") }))).catch(() => []);
  const dock = (await list('[data-testid="mnav"] [data-testid^="mnav-"]')).filter((/** @type {any} */ e) => !/badge/.test(e.id));
  const name = tid(page, "header-account").first();
  /** @type {any[]} */
  let under = [];
  if (await name.count()) {
    await name.click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(300);
    under = (await list('[data-testid="header-account-menu"] [data-testid^="nav-"]')).filter((/** @type {any} */ e) => !dock.some((/** @type {any} */ d) => d.id === `m${e.id}`));
    await page.keyboard.press("Escape").catch(() => {});
  }
  const head = await list('[data-testid="topbar-search"], [data-testid="topbar-live"], [data-testid="topbar-alerts"], [data-testid="nav-safeguarding"], [data-testid^="persona-"][data-testid$="alerts"]');
  return { dock, under, head };
}

/** Closes what is open. A page shown on the whole screen is left by its own button or the phone's back; a key sent to the page does not do it. */
async function closeAll(/** @type {any} */ page, times = 1) {
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : null)).catch(() => {});
  for (let i = 0; i < times; i++) await page.keyboard.press("Escape").catch(() => {});
}

/** Opens a menu entry the way a thumb does. */
async function openEntry(/** @type {any} */ page, /** @type {{ id: string }} */ e, /** @type {Record<string, string>} */ chooses = {}) {
  await closeAll(page);
  const l = () => tid(page, e.id).first();
  if (!(await l().isVisible().catch(() => false))) {
    await tid(page, "header-account").first().click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
  const did = await l().click({ timeout: 6000 }).then(() => true, () => false);
  await afterReads(page, 500);
  for (const [id, label] of Object.entries(chooses)) if (await tid(page, id).count()) {
    await tid(page, id).selectOption({ label }, { timeout: 4000 }).catch(() => {});
    await afterReads(page, 200);
  }
  return did;
}

async function press(/** @type {any} */ s, /** @type {{ key: string }} */ c) {
  // The screen may have redrawn since it was read: mark it again, then press the first of that key.
  await controls(s.page);
  const l = s.page.locator(`[data-tour="${c.key.replace(/["\\]/g, "\\$&")}"]`).first();
  if (!(await l.isVisible().catch(() => false))) return false;
  // To the middle of the screen first, as a thumb scrolls it: the dock floats over the last inch.
  await l.evaluate((/** @type {Element} */ e) => e.scrollIntoView({ block: "center" })).catch(() => {});
  const tap = () => l.click({ timeout: 2500 }).then(() => true, () => false);
  // An open menu lies over what is under it until it is closed, as it does for a thumb.
  const did = await tap() || (await closeAll(s.page), await tap());
  await afterReads(s.page, 200);
  return did;
}

/** Back to the entry, along the path that led here. False when the way is gone. */
async function back(/** @type {any} */ s, /** @type {any} */ entry, /** @type {{ key: string }[]} */ path) {
  await closeAll(s.page, 3);
  if (!(await tid(s.page, "os-main").count())) {
    await tid(s.page, "exit-scorer").first().click({ timeout: 3000 }).catch(() => {});
    await afterReads(s.page, 600);
    if (!(await tid(s.page, "os-main").count()) && !(await signIn(s))) return false;
  }
  // By way of another screen, so this one opens as it does from the menu and not where it was left.
  if (s.away && s.away.id !== entry.id) await openEntry(s.page, s.away);
  else if (s.other) await openEntry(s.page, s.other);
  if (!(await openEntry(s.page, entry, TOUR[s.role].chooses))) return false;
  for (const c of path) if (!(await press(s, c))) return false;
  return true;
}

/** A home's bar: its sections, and the screens that sit under it. */
const BAR = /^home-[a-z]+-(section|link)-/;

/** Every control reached from here that this role has not pressed yet on this destination; the openers before the writers. */
async function explore(/** @type {any} */ s, /** @type {any} */ entry, /** @type {{ key: string, t: string }[]} */ path) {
  const page = await tid(s.page, "os-main").getAttribute("data-page", { timeout: 1000 }).catch(() => "");
  // The same control on the same screen, reached another way, is pressed once.
  // A home's own bar is the same bar on every section.
  const at = (/** @type {{ key: string }} */ c) => (BAR.test(c.key) ? c.key : `${page}|${c.key}`);
  const here = await controls(s.page);
  const fresh = here.filter((/** @type {any} */ c) => !s.pressed.has(at(c)));
  const last = (/** @type {{ t: string }} */ c) => (/^(‹|←|×|back\b|close\b|cancel$)/i.test(c.t) ? 2 : WRITES.test(c.t) ? 1 : 0);
  fresh.sort((/** @type {any} */ a, /** @type {any} */ b) => last(a) - last(b));
  for (const c of fresh) {
    const k = at(c);
    if (s.pressed.has(k)) continue;
    if (s.pressed.size >= MOST) { if (!s.cut) s.find("the tour was cut short", `${MOST} controls pressed`); s.cut = true; return; }
    s.pressed.add(k);
    s.trail = [...path, c];
    let did = await press(s, c);
    if (!did) { s.trail = path; if (await back(s, entry, path)) { s.trail = [...path, c]; did = await press(s, c); } }
    // Never passed over in silence: what is there and cannot be pressed is a fault, what has gone is counted.
    if (!did) {
      s.missed.push(s.at());
      if (await s.page.locator(`[data-tour="${c.key.replace(/["\\]/g, "\\$&")}"]`).first().isVisible().catch(() => false)) s.find("a button that cannot be pressed", c.t || c.key);
      s.trail = path;
      continue;
    }
    const got = await look(s);
    // A row that opens another screen's page (Today's fixture, in Matches) is looked at here, and toured from its own entry.
    const elsewhere = got.page !== page && !BAR.test(c.key) && s.toured.has(got.page);
    if (path.length < DEEP && !elsewhere) {
      const after = (await controls(s.page)).filter((/** @type {any} */ x) => !s.pressed.has(at(x)) && !here.some((/** @type {any} */ h) => h.key === x.key));
      if (after.length) await explore(s, entry, [...path, c]);
    }
    s.trail = path;
    // Still on the same screen with the next control in reach is the common case; a page, a sheet or the pad is walked back from.
    const now = await controls(s.page);
    if (!got.shell || !here.every((/** @type {any} */ h) => now.some((/** @type {any} */ n) => n.key === h.key))) if (!(await back(s, entry, path))) return;
  }
}

async function tour(/** @type {any} */ browser, /** @type {string} */ role) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Africa/Johannesburg", locale: "en-ZA", reducedMotion: "reduce" });
  await offline(ctx);
  const page = await ctx.newPage();
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
  watchReads(page);
  /** @type {any} */
  const s = { role, page, stops: [], pressed: new Set(), toured: new Set(), notes: [], missed: [], trail: [], entry: "sign in", writes: [], cut: false };
  s.at = () => [s.entry, ...s.trail.map((/** @type {any} */ c) => c.t || c.key)].join(" > ");
  s.find = (/** @type {string} */ kind, /** @type {string} */ what, at = s.at()) => {
    if (!findings.some((f) => f.role === role && f.kind === kind && f.what === what)) findings.push({ role, at, kind, what });
  };
  page.on("pageerror", (/** @type {Error} */ e) => s.find("page error", String(e.message).slice(0, 200)));
  page.on("console", (/** @type {any} */ m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) s.find("console error", m.text().slice(0, 200)); });
  page.on("dialog", (/** @type {any} */ d) => d.accept().catch(() => {}));
  page.on("response", async (/** @type {any} */ r) => {
    const u = r.url(), m = r.request().method(), at = s.at();
    if (!u.startsWith(`${BASE}/api/`) || m === "OPTIONS") return;
    const what = `${m} ${bare(u.slice(BASE.length).split("?")[0])}`, status = r.status();
    const body = status >= 400 ? (await r.text().catch(() => "")).slice(0, 160) : "";
    // A module this person has just switched off, on this tour, is refused from then on: that is the switch working.
    const off = /"error":"module_disabled","module":"(\w+)"/.exec(body)?.[1];
    if (off && s.writes.some((/** @type {any} */ w) => w.status < 400 && w.what === `POST /api/admin/modules/${off}/suppress`)) return;
    if (m === "GET") { if (status >= 400) s.find("request failed", `${status} ${what} ${body}`, at); return; }
    s.writes.push({ at, what, status, body });
    // The server's bare not_found is a route it does not have.
    if ([401, 403, 405].includes(status) || status >= 500 || (status === 404 && (!body || body === '{"error":"not_found"}'))) s.find("offered, and the server refuses it", `${status} ${what} ${body}`, at);
  });
  try {
    if (!(await signIn(s))) { s.find("could not sign in", (await page.locator("body").innerText().catch(() => "")).slice(0, 200)); return s; }
    s.entry = "home";
    const home = await look(s);
    if (OUT) await page.screenshot({ path: join(OUT, `${role}-home.png`), fullPage: true }).catch(() => {});
    const menu = await menuOf(page);
    s.menu = menu;
    const entries = [...menu.dock, ...menu.under, ...menu.head].filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i);
    // What the menu reaches by itself: each entry, and the sections folded under it.
    for (const e of entries) { const k = e.id.replace(/^(mnav|nav)-/, ""); for (const x of [k, ...(HOMES[k]?.absorbs ?? []), ...Object.entries(UNDER).filter(([, up]) => up === k).map(([d]) => d)]) s.toured.add(x); }
    [s.away, s.other] = menu.dock;
    if (!menu.dock.length) s.find("no menu", home.text.slice(0, 80));
    for (const e of entries) {
      s.entry = e.word.split(/ \d/)[0] || e.id; s.trail = [];
      if (!(await tid(page, "os-main").count()) && !(await signIn(s))) break;
      const t0 = Date.now();
      if (!(await openEntry(page, e, TOUR[role].chooses))) { s.find("a menu entry that does not open", e.id); continue; }
      const got = await look(s);
      const key = e.id.replace(/^(mnav|nav)-/, "");
      if (/^(mnav|nav)-/.test(e.id) && !["dashboard", "children", "myhome"].includes(key) && ["dashboard", "children", "myhome", null].includes(got.page)) s.find("a menu entry that leads back to /app", `${e.id} is at ${got.url} (${got.page})`);
      if (OUT) await page.screenshot({ path: join(OUT, `${role}-${key}.png`), fullPage: true }).catch(() => {});
      await explore(s, e, []);
      if (DEBUG) console.log(`  ${role} ${s.entry}: ${Math.round((Date.now() - t0) / 1000)} s, ${s.pressed.size} pressed`);
    }
    // A section that draws the bar and stops: another section of the same page has all of its words, and more.
    for (const x of s.stops.filter((/** @type {any} */ y) => y.section && y.text.length < 300))
      if (s.stops.some((/** @type {any} */ y) => y.page === x.page && y.text.startsWith(`${x.text}\n`))) s.find("a section with nothing under it", x.heading[0] ?? "", x.at);
    const all = s.stops.map((/** @type {any} */ x) => x.text).join("\n");
    if (!TOUR[role].sees.test(all)) s.find("never sees what it was given", String(TOUR[role].sees));
    return s;
  } finally { await ctx.close(); }
}

/** @type {any} */
let browser = null;
// Stopped by hand: the server this started goes with it.
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { api?.kill("SIGKILL"); process.exit(130); });
try {
  if (OUT) mkdirSync(OUT, { recursive: true });
  await seed();
  await asAdmin([`drop database if exists "${GOLD}" with (force)`, `create database "${GOLD}" template "${dbName()}"`]);
  browser = await chromium.launch({ ...launchOptions() });
  for (const role of roles) {
    const t0 = Date.now();
    ok(`${role}: the server is up on a copy of its own`, await freshCopy());
    const s = await tour(browser, role).catch((/** @type {Error} */ e) => { findings.push({ role, at: "", kind: "the tour itself fell over", what: String(e.message).split("\n")[0] }); return null; });
    const mine = findings.filter((f) => f.role === role);
    const bad = mine.filter((f) => !EXPECTED.some((x) => (x.role === "*" || x.role === role) && x.kind === f.kind && x.what.test(f.what)));
    if (s) {
      saw[role] = { menu: s.menu, stops: s.stops, pressed: [...s.pressed], writes: s.writes, notes: s.notes, missed: s.missed, findings: mine };
      if (OUT) writeFileSync(join(OUT, `${role}.json`), JSON.stringify(saw[role], null, 1));
    }
    console.log(`${bad.length ? "✗" : "✓"} ${role}: ${(s?.menu ? [...s.menu.dock, ...s.menu.under] : []).map((/** @type {any} */ e) => e.word).join(" · ")} (${s?.stops.length ?? 0} screens, ${s?.pressed.size ?? 0} pressed, ${s?.missed.length ?? 0} gone before they could be, ${Math.round((Date.now() - t0) / 1000)} s)`);
    if (!bad.length) pass++;
    for (const f of bad) ok(`${role} at ${f.at}: ${f.kind}`, false, f.what);
  }
  if (roles.length === ROLES.length) for (const x of EXPECTED)
    ok(`an exception still has something to excuse: ${x.role}, ${x.kind}, ${x.what}`, findings.some((f) => (x.role === "*" || x.role === f.role) && x.kind === f.kind && x.what.test(f.what)));
} catch (e) {
  console.error(e); fail++;
} finally {
  await browser?.close().catch(() => {});
  if (api) await ended(api);
  await asAdmin([`drop database if exists "${SCRATCH}" with (force)`, `drop database if exists "${GOLD}" with (force)`]).catch(() => {});
  if (fail && DEBUG) console.log(apiErr.join("").slice(-3000));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
