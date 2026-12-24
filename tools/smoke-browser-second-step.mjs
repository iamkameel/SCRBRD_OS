#!/usr/bin/env node
/**
 * The second sign-in step, on the screens (lib/secondStep.js, ui/covered.jsx).
 *
 * The step is turned on for the platform and for Hilton, with nobody passed.
 * Each screen it keeps something shut on is opened by the role that has it:
 * it must say "Locked. Touch your phone to open this." and must not say any of
 * the words it says when there is nothing ("Nothing has been raised.", …).
 * Then the sessions are stamped as passed, and each opens. A coach, a parent
 * and a pupil are shown none of it.
 *
 * The step is turned off at the end, whatever fails.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-second-step.mjs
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
import { boyAction, destLocator, openSettingsPart } from "./walk-nav.mjs";

const WEB_PORT = port(4499);
const API_PORT = port(8951);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
const DEBUG = !!process.env.BROWSER_SECOND_STEP_DEBUG;
const SHOTS = process.env.BROWSER_SECOND_STEP_SHOTS;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const LOCKED = "Locked. Touch your phone to open this.";
const LOCKED_ACT = "Locked. Touch your phone to do this.";
/** What the same screens say when there is nothing: never while something is kept shut. */
const NONE = /Nothing has been raised|Nothing is due|No matters on record|None is on record|No pupil has sent a claim|Nothing on the audit log|No coach has written a note|Nothing is on record yet|could not be read|Couldn.t load|second_step_needed|No verified guardian|Nobody is missing/;

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  \u2717", n, d ? `\u2014 ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-second-step-walk",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
const switchOff = () => q(`delete from second_step_switch`);
const stamp = (on) => q(`update auth_session set step_at = ${on ? "now()" : "null"}, step_by = ${on ? "'key'" : "null"}`);

const browser = await chromium.launch({ ...launchOptions() });
async function open(viewport = { width: 1366, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const words = (page, id) => (id ? tid(page, id).first() : page.locator("body")).innerText({ timeout: 6000 }).catch(() => "");
const see = (page, id, ms = 10000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
async function press(page, id) {
  if (!(await see(page, id))) return false;
  try { await tid(page, id).first().click({ timeout: 5000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
const click = async (page, re) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 4000 }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email) {
  await click(page, /Get Started|Log In/);
  await page.waitForTimeout(500);
  if (!(await click(page, new RegExp(email.replace(/[.]/g, "\\."))))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/);
  await afterReads(page, 2000);
}
async function nav(page, id) {
  let l = await destLocator(page, id);
  for (let i = 0; i < 4 && !(await l.count()); i++) { await afterReads(page, 1000); l = await destLocator(page, id); }
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
async function profileOf(page) {
  if (!(await nav(page, "profiles"))) return false;
  if (!(await press(page, `roster-player-${PILLAY}`))) return false;
  return true;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); };

/** @type {{name: string, email: string, screens: {name: string, go: (page: any) => Promise<any>, shut: string, open?: string}[]}[]} */
const PEOPLE = [
  { name: "the safeguarding officer", email: "dso@example.invalid", screens: [
    { name: "the inbox", go: (p) => nav(p, "safeguarding"), shut: "sg-inbox-covered", open: "sg-inbox-row" },
    { name: "the notices", go: (p) => nav(p, "notifications"), shut: "notifications-covered|notifications-read-state", open: "notice-row" },
  ] },
  { name: "the physio", email: "medical@example.invalid", screens: [
    { name: "who is out", go: (p) => nav(p, "injuries"), shut: "injuries-covered" },
    { name: "the reviews due", go: async () => {}, shut: "reviews-due-covered", open: "reviews-due" },
    { name: "one injury and its history", go: async (p) => { await p.locator('[aria-label="Injuries"] button').first().click({ timeout: 6000 }); await afterReads(p, 1500); }, shut: "injury-clinical-covered", open: "injury-detail" },
    { name: "...its past reviews", go: async () => {}, shut: "injury-history-covered", open: "injury-history" },
  ] },
  { name: "the office", email: "registrar@example.invalid", screens: [
    { name: "his conduct", go: async (p) => (await profileOf(p)) && press(p, "profile-tab-conduct"), shut: "conduct-covered", open: "conduct-list" },
    { name: "the staff list", go: (p) => openSettingsPart(p, "users"), shut: "people-covered", open: "people-list" },
    { name: "the pupil claims", go: async () => {}, shut: "pupil-claims-covered", open: "pupil-claims-school" },
    { name: "the family list", go: async () => {}, shut: "family-list-covered" },
  ] },
  { name: "the principal", email: "principal@example.invalid", screens: [
    { name: "the coaches' notes", go: async (p) => (await profileOf(p)) && press(p, "profile-tab-coaches-notes"), shut: "profile-notes-read-state", open: "profile-coach-notes" },
    { name: "conduct", go: (p) => press(p, "profile-tab-conduct"), shut: "conduct-covered", open: "conduct-list" },
  ] },
  { name: "the director of sport", email: "sarah@example.invalid", screens: [
    { name: "what an officer shared", go: (p) => nav(p, "safeguarding"), shut: "sg-shared-covered", open: "sg-shared-row" },
  ] },
];
const any = (id) => id.split("|").map((x) => `[data-testid="${x}"]`).join(", ");

try {
  for (let i = 0; i < 80; i++) {
    try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await switchOff();
  const login = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "device-browser-second-step" }) })).json()).token;
  const post = async (token, path, body) => { const r = await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const id = Object.fromEntries((await q(`select email, id from app_user`)).map((r) => [r.email, r.id]));

  group("Something behind each door, with the step on nowhere");
  const raised = await post(await login("parent@example.invalid"), "/api/safeguarding/concerns", { schoolId: HIL, aboutKind: "child", nature: ["other"], certainty: "suspicion",
    howLearned: "told", subjectPlayerId: PILLAY, account: "An invented concern, raised for this walk alone, long enough to be taken." });
  ok("a concern is raised", raised.status === 200, JSON.stringify(raised));
  const reference = raised.body.reference;
  const [{ id: CONCERN }] = await q(`select id from safeguarding_concern where reference = $1`, [reference]);
  const shared = await post(await login("dso@example.invalid"), `/api/safeguarding/concerns/${CONCERN}/shares`, { withPersonId: id["sarah@example.invalid"], what: ["summary"],
    openUntil: new Date(Date.now() + 86400000).toISOString(), reason: "An invented reason, for this walk alone" });
  ok("...and shared", shared.status === 200, JSON.stringify(shared));
  const filed = await post(await login("sarah@example.invalid"), `/api/players/${PILLAY}/discipline`, { body: "An invented matter, for this walk alone." });
  ok("a matter is filed", filed.status === 200, JSON.stringify(filed));
  await q(`update injury set next_review_on = sa_today() - 1`);
  await q(`insert into injury_review (school_id, player_id, injury_id, reviewed_by, phase_after, restricted_after, rtw_date_after, next_review_on, note)
           select school_id, player_id, id, $1, coalesce(phase, 'rehab'), true, coalesce(rtw_date, sa_today() + 20), sa_today() + 7, 'An invented review.' from injury`, [id["medical@example.invalid"]]);
  await q(`insert into pupil_claim (user_id, school_id, typed_name, said_under_18_on) values ($1, $2, 'Walk Pupil', sa_today())`, [id["mate@example.invalid"], HIL]);
  const [{ id: REQUEST }] = await q(`insert into role_request (person_id, role, school_id) values ($1, 'coach', $2) returning id`, [id["mate@example.invalid"], HIL]);
  await q(`insert into player_never_public (player_id, reason, set_on, set_by) values ($1, 'An invented reason.', sa_today(), $2)`, [PILLAY, id["dso@example.invalid"]]);

  await q(`insert into second_step_switch (school_id) values ($1), (null)`, [HIL]);

  group("The other two faces: no phone set up, and one waiting to be confirmed");
  const face = async (email) => {
    const o = await open({ width: 390, height: 844 });
    await signIn(o.page, email); await nav(o.page, "injuries"); await see(o.page, "injuries-covered");
    const t = await words(o.page, "injuries-covered-sentence");
    await o.ctx.close();
    return t;
  };
  ok("no phone set up", (await face("medical@example.invalid")) === "Set up your phone to open this.");
  await q(`insert into second_step_key (person_id) select id from app_user where email = any($1)`, [PEOPLE.map((p) => p.email)]);
  const waits = await face("medical@example.invalid");
  ok("waiting, and for whom", waits === "Waiting for your principal to confirm your phone.", waits);
  await q(`insert into second_step_confirmation (key_id, role, school_id)
           select distinct k.id, a.role, a.school_id from second_step_key k join role_assignment a on a.person_id = k.person_id and a.active`);

  const pages = [];
  for (const who of PEOPLE) {
    group(`${who.name}, not passed`);
    const o = await open(who === PEOPLE[0] || who === PEOPLE[3] ? { width: 390, height: 844 } : undefined);
    pages.push({ who, ...o });
    await signIn(o.page, who.email);
    for (const s of who.screens) {
      await s.go(o.page);
      const l = o.page.locator(any(s.shut)).first();
      await l.waitFor({ timeout: 10000 }).catch(() => {});
      const said = await l.innerText({ timeout: 1000 }).catch(() => "");
      const all = await words(o.page, "");
      ok(`${s.name}: says it is locked`, said.includes(LOCKED), said || all.replace(/\s+/g, " ").slice(0, 400));
      ok(`${s.name}: and never that there is nothing, or that it failed`, !NONE.test(all), all.match(NONE)?.[0]);
      ok(`${s.name}: nothing of the concern itself`, !all.includes(reference) && !all.includes("An invented matter"));
      ok(`${s.name}: no button until something fills it`, (await l.locator("button").count()) === 0);
      if (!/field|clinical/.test(s.shut)) ok(`${s.name}: announced`, (await l.getAttribute("role").catch(() => null)) === "status");
      const small = await l.evaluate((el) => [...el.querySelectorAll("span")].some((x) => x.textContent && parseFloat(getComputedStyle(x).fontSize) < 12)).catch(() => true);
      ok(`${s.name}: nothing under 12px, and no sideways scroll`, !small && await o.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      await shot(o.page, `${who.email.split("@")[0]}-${PEOPLE.indexOf(who)}-${who.screens.indexOf(s)}`);
    }
    if (who.email.startsWith("dso")) {
      await nav(o.page, "safeguarding");
      await see(o.page, "covered-notices");
      ok("the officer is told how many notices wait", /^\d+ safeguarding notices? (is|are) waiting\.$/.test(await words(o.page, "covered-notices")), await words(o.page, "covered-notices"));
    } else ok("nobody else is told of a safeguarding notice", (await tid(o.page, "covered-notices").count()) === 0);
  }

  group("The office, on one boy's edit sheet");
  const office = pages[2].page;
  await profileOf(office);
  await nav(office, "squad");
  await tid(office, `squad-open-${PILLAY}`).click({ timeout: 8000 }).catch(() => {});
  await afterReads(office, 1200);
  await boyAction(office, "edit-profile").first().click({ timeout: 8000 }).catch(() => {});
  await afterReads(office, 1500);
  ok("whether he is never named in public is locked, not blank", (await words(office, "public-name-covered")).includes(LOCKED), (await words(office, "")).slice(0, 300));

  for (const t of ["family-links-covered", "office-own-signin-shut", "edit-dob-shut"]) ok(`${t}: says it is locked`, (await words(office, t)).includes(LOCKED), await words(office, "family-links"));

  group("An act the step refuses");
  await office.keyboard.press("Escape");
  await nav(office, "matches");
  await nav(office, "management");
  ok("who is asking is locked, not absent", (await words(office, "requests-covered")).includes(LOCKED));
  await stamp(true);
  await nav(office, "matches"); await nav(office, "management");
  ok("passed, the request can be read", await see(office, `request-row-${REQUEST}`), (await words(office, "")).replace(/\s+/g, " ").slice(250, 900));
  // The fifteen minutes run out with the page open.
  await stamp(false);
  await press(office, `request-decline-${REQUEST}`);
  await see(office, `request-refused-${REQUEST}`);
  ok("answering it says it is locked, beside the request", (await words(office, `request-refused-${REQUEST}`)) === LOCKED_ACT, await words(office, `request-refused-${REQUEST}`));
  ok("...and the request, with what was chosen on it, is still there", (await tid(office, `request-row-${REQUEST}`).count()) === 1);
  ok("...and nothing was answered", (await q(`select state from role_request where id = $1`, [REQUEST]))[0].state === "pending");

  group("Recording an injury while it is locked");
  const physio = pages[1].page;
  await press(physio, "record-injury-open");
  ok("the form is there", await see(physio, "record-injury-form"));
  await tid(physio, "record-player").selectOption(PILLAY);
  await tid(physio, "record-type").fill("Invented walk strain");
  await tid(physio, "record-severity").selectOption({ index: 1 });
  await tid(physio, "record-notes").fill("An invented clinical note.");
  await tid(physio, "next-review-plus-7").first().click();
  await press(physio, "record-save");
  ok("it is recorded", await see(physio, "injury-saved") && (await q(`select 1 from injury where injury_type = 'Invented walk strain'`)).length === 1, await words(physio, "record-refused"));
  ok("...and what was typed is not drawn again", await see(physio, "injuries-covered") && !/Invented walk strain|invented clinical note/.test(await words(physio, "")));

  group("A coach, a parent and a pupil are shown none of it");
  for (const email of ["coach@example.invalid", "parent@example.invalid", "pillay@example.invalid"]) {
    const o = await open({ width: 390, height: 844 });
    await signIn(o.page, email);
    let seen = await words(o.page, "");
    for (const d of ["injuries", "notifications", "skills", "safeguarding"]) if (await nav(o.page, d)) seen += await words(o.page, "");
    ok(`${email.split("@")[0]}: no word of it`, !/Touch your phone|Set up your phone|to confirm your phone/.test(seen) && (await o.page.locator('[data-state="covered"]').count()) === 0);
    await o.ctx.close();
  }

  group("Passed, each opens");
  await stamp(true);
  for (const { who, page, errors, ctx } of pages) {
    await nav(page, "matches");
    for (const s of who.screens) {
      await s.go(page);
      if (s.open) ok(`${who.name}: ${s.name} opens`, await see(page, s.open), (await words(page, "")).replace(/\s+/g, " ").slice(0, 200));
      ok(`${who.name}: ${s.name} no longer says it is locked`, (await page.locator(any(s.shut)).filter({ hasText: LOCKED }).count()) === 0);
    }
    ok(`${who.name}: no page error`, errors.length === 0, errors[0]);
    await ctx.close();
  }
} catch (/** @type {any} */ e) {
  ok(`the walk threw: ${e.message?.slice(0, 200)}`, false);
  if (DEBUG) console.log(e.stack);
} finally {
  await switchOff().catch(() => {});
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill("SIGTERM");
  await pool.end();
}
if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").split("\n").slice(0, 12).join("\n"));
console.log(`\n${"\u2500".repeat(52)}\nBROWSER SECOND STEP: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
