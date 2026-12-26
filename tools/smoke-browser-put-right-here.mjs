#!/usr/bin/env node
/**
 * Put right where the person stands (db/230; Kameel, 25 Dec 2026), each by the
 * person it is for, on a phone at 390, from signing in.
 *
 *   1. THE COACH moves a session, cancels it and puts it back on; the boy's
 *      parent is told each time, with the old and the new; a marked one says why
 *      it can't be cancelled.
 *   2. THE OFFICE corrects a ground's name; is told what is in the way of retiring
 *      it; retires it once that is moved; and brings it back.
 *   3. THE OFFICE records a coach's check from the register, puts a wrong date
 *      right, and takes one off, saying why.
 *   4. THE OFFICE corrects a mistyped address before anybody signs in; the old one
 *      opens nothing; a signed-in account says what to do instead; and a parent's
 *      goes to a second person again, her link waiting to be checked.
 *   5. THE PRINCIPAL checks that link again on the boy's Edit Profile, records a
 *      coach's check, not her own, and corrects a senior colleague's address.
 *   6. THE SAFEGUARDING OFFICER records the three checks of a parent who offers
 *      lifts, who may then offer one.
 *
 * Leaves the database as it found it.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-put-right-here.mjs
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
import { afterReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4487);
const API_PORT = port(9287);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const SCHOOL = "11111111-1111-1111-1111-111111111111";
const BOY = "aaaaaaaa-0000-0000-0000-000000000005";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

/** A sitting: its page, its errors, and every answer the API sent it. */
async function open({ phone = false, theme = "floodlit", reduced = false } = {}) {
  const ctx = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 900 },
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    ...(reduced ? { reducedMotion: "reduce" } : {}),
  });
  await offline(ctx);
  const page = await ctx.newPage();
  const errors = [], refusals = [], reads = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (/\[scrbrd\] getData\(/.test(t)) refusals.push(t);
    if (m.type() === "error" && !/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  page.on("response", (r) => { if (r.url().startsWith(API)) reads.push(r.text().then((t) => ({ url: r.url(), t }), () => ({ url: r.url(), t: "" }))); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};
    try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch (e) {}`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors, refusals, reads };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).innerText({ timeout: 4000 }).catch(() => "");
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
  await afterReads(page, 2200);
  return /Match Centre|Dashboard|Today|Matches/i.test(await page.$eval("body", (el) => el.innerText)) || (await tid(page, "persona-bar").count()) === 1;
}
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1800);
  // On a phone the accounts and the clearance register open on who there is to chase.
  if (key === "staff") for (const all of ["people-everyone", "clearance-everybody"]) if (await tid(page, all).count()) await tid(page, all).click({ timeout: 5000 });
  return true;
}
/** Text under 12px, and controls under 44px, inside each root, as drawn. */
async function floors(page, roots) {
  return page.evaluate((sel) => {
    const small = [], tiny = [];
    for (const root of document.querySelectorAll(sel)) {
      for (const n of [root, ...root.querySelectorAll("*")]) {
        if (n.closest(".sr-only")) continue;
        const cs = getComputedStyle(n);
        const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
        if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
        if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
          const r = n.getBoundingClientRect();
          if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
        }
      }
    }
    return { small, tiny };
  }, roots);
}
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const fits = async (page, what, roots) => {
  const f = await floors(page, roots);
  ok(`${what}: nothing past the edge, under 12px or tapped under 44px`, (await wide(page)) <= 0 && !f.small.length && !f.tiny.length, JSON.stringify([await wide(page), f]));
};
/** What this person's own notices say, by the API, about one subject. */
async function told(email, subject) {
  const t = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "put-right-here" }) })).json()).token;
  const r = await (await fetch(`${API}/api/read/notifications`, { headers: { authorization: `Bearer ${t}` } })).json();
  if (!t || !Array.isArray(r.rows)) throw new Error(`${email} could not read notices`);   // or "told nothing" proves nothing
  const mine = r.rows.filter((n) => n.subject_id === subject);
  // The list holds the words back until the notice is opened, as every fixture's does.
  return Promise.all(mine.map(async (n) => {
    const o = await (await fetch(`${API}/api/notifications/${n.id}/read`, { method: "POST", headers: { authorization: `Bearer ${t}` } })).json();
    return `${n.title} | ${o.notice?.body}`;
  }));
}

const S1 = "7a717000-0000-0000-0000-0000000230a1", S2 = "7a717000-0000-0000-0000-0000000230a2";
const G1 = "ffffffff-0000-0000-0000-0000000230a1";
const STAFF = "7a717000-0000-0000-0000-0000000230b1", MUM = "7a717000-0000-0000-0000-0000000230b2";
const HEADS = "7a717000-0000-0000-0000-0000000230b3", DRIVES = "7a717000-0000-0000-0000-0000000230b4", DRIVER = "walk.driver@example.invalid";
const ROLE = "7a717000-0000-0000-0000-0000000230c2", LINK = "7a717000-0000-0000-0000-0000000230d2", CLAIM = "7a717000-0000-0000-0000-0000000230e2";
const AGAIN = "A parent link you read is to be read again";
const AGAIN2 = "A parent link you checked is to be checked again";
const COACH = "coach2@example.invalid";
async function cleanup() {
  await q(`delete from notification where title = any($1)`, [[AGAIN, AGAIN2]]);
  await q(`delete from guardian_link_reading where $1 = any(made)`, [LINK]);
  await q(`delete from app_user where id = any($1)`, [[STAFF, MUM, HEADS, DRIVES]]);
  // The lift club as it was: this walk's policy and switch go, and the one it withdrew stands again.
  if ((await q(`delete from lift_policy where body like 'Families arrange lifts between them. %' returning id`)).length) {
    await q(`update lift_policy set withdrawn_at = null, withdrawn_by = null where id = (select id from lift_policy where school_id = $1 order by version desc limit 1)`, [SCHOOL]);
  }
  await q(`delete from feature_grant where key = 'lift_club' and note like 'put-right-here%'`);
  await q(`delete from adult_clearance where kind = 'sexual_offences_register' and person_id = (select id from app_user where email = $1)`, [COACH]);
  await q(`delete from notification where subject_id = any($1)`, [[S1, S2]]);
  await q(`delete from training_session where id = any($1)`, [[S1, S2]]);
  await q(`delete from ground where id = $1`, [G1]);
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`).then((x) => x.json()); if (r?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await cleanup();
  await q(`insert into training_session (id, school_id, team_code, title, starts_at, duration_min, venue, session_type)
           values ($1, $3, '1XI', 'Walk nets', date_trunc('day', now()) + interval '5 days 13 hours', 60, 'Nets 1-3', 'batting'),
                  ($2, $3, '1XI', 'Walk marked', now() - interval '2 days', 60, 'Nets 1-3', 'batting')`, [S1, S2, SCHOOL]);
  await q(`insert into training_attendance (session_id, player_id, status) values ($1, $2, 'present')`, [S2, BOY]);

  // ── 1. The coach, a session ─────────────────────────────────────
  group("1. The coach moves a session, cancels it, and puts it back on");
  const c = await open({ phone: true });
  const C = c.page;
  ok("the 1XI coach signs in at 390", await signIn(C, "coach@example.invalid"));
  ok("Training opens", await go(C, "training"));
  await tid(C, `session-change-${S1}`).click();
  const card = tid(C, `change-session-${S1}`);
  await card.getByLabel("Time").fill("16:30");
  await card.getByLabel("Place").fill("Main Field");
  await tid(C, `session-save-${S1}`).click();
  ok("he is asked once, with the new time and who is told", /16:30, Main Field\? The side, their parents/.test(await inner(C, `session-ask-${S1}`)), await inner(C, `session-ask-${S1}`));
  ok("...and nobody is told before he says yes", (await told("parent@example.invalid", S1)).length === 0);
  await fits(C, "the form", `[data-testid="change-session-${S1}"]`);
  await tid(C, `session-yes-${S1}`).click();
  await afterReads(C, 1200);
  ok("the card reads the new time and place", /16:30.*Main Field/.test(await inner(C, `training-session-${S1}`)));
  let n = await told("parent@example.invalid", S1);
  ok("the boy's parent is told once, the old and the new", n.length === 1 && /at 16:30, Main Field\. It was .*at 15:00, Nets 1-3\./.test(n[0]), n.join(" / "));
  await tid(C, `session-cancel-${S1}`).click();
  await tid(C, `session-yes-${S1}`).click();
  await afterReads(C, 1200);
  ok("cancelled, it stays on the schedule and says so, with no register to take", /Cancelled/i.test(await inner(C, `training-session-${S1}`)) && await tid(C, `register-open-${S1}`).count() === 0);
  await tid(C, `session-back-${S1}`).click();
  await tid(C, `session-yes-${S1}`).click();
  await afterReads(C, 1200);
  ok("put back on, its register can be taken again", await tid(C, `register-open-${S1}`).count() === 1);
  n = await told("parent@example.invalid", S1);
  ok("the parent is told of each, once", n.length === 3 && n.some((x) => /^Training cancelled/.test(x)) && n.some((x) => /^Training back on/.test(x)), n.join(" / "));
  ok("another side's coach is told nothing", (await told("u14coach@example.invalid", S1)).length === 0);
  await tid(C, `session-cancel-${S2}`).click();
  await tid(C, `session-yes-${S2}`).click();
  await C.waitForTimeout(800);
  ok("one with a marked register says it took place", /register is marked/.test(await inner(C, `session-said-${S2}`)), await inner(C, `session-said-${S2}`));
  ok("no errors on the page", c.errors.length === 0, c.errors.join(" | "));
  await c.ctx.close();
  // ── 2. The office, a ground ─────────────────────────────────────
  group("2. The office corrects a ground's name, retires it and brings it back");
  await q(`insert into ground (id, school_id, name) values ($1, $2, 'Walk Feild')`, [G1, SCHOOL]);
  await q(`update training_session set venue = 'Walk Feild' where id = $1`, [S1]);
  const before = (await told("parent@example.invalid", S1)).length;
  const o = await open({ phone: true });
  const O = o.page;
  ok("the office signs in at 390", await signIn(O, "registrar@example.invalid"));
  ok("Fields opens", await go(O, "fields"));
  await click(O, /Walk Feild/);
  await tid(O, "ground-name-open").click();
  await O.getByLabel("The ground's name").fill("Walk Field");
  await fits(O, "the name form", '[data-testid="put-ground-right"]');
  await tid(O, "ground-name-save").click();
  await afterReads(O, 1200);
  ok("the name reads right, on the ground and on its session", await O.getByText("Walk Field", { exact: true }).count() > 0
     && (await q(`select venue from training_session where id = $1`, [S1]))[0].venue === "Walk Field");
  ok("a spelling tells nobody", (await told("parent@example.invalid", S1)).length === before);
  await tid(O, "ground-retire-open").click();
  await tid(O, "ground-retire-yes").click();
  await O.waitForTimeout(900);
  ok("it is not retired, and the screen names what is in the way", /Not retired\. Still to come here: 1XI training, /.test(await inner(O, "ground-said")), await inner(O, "ground-said"));
  await q(`update training_session set venue = 'Nets 1-3', ground_id = null where id = $1`, [S1]);
  await tid(O, "ground-retire-yes").click();
  await afterReads(O, 1200);
  ok("with that moved it is retired, and listed as retired alone", /Walk Field/.test(await inner(O, "retired-grounds")) && await O.locator("button", { hasText: /^Walk Field/ }).count() === 0);
  ok("...and the page opens another ground, not a refusal", await tid(O, "address-refused").count() === 0);
  await fits(O, "the retired grounds", '[data-testid="retired-grounds"]');
  await tid(O, `ground-back-${G1}`).click();
  await afterReads(O, 1200);
  ok("she brings it back", await O.locator("button", { hasText: /^Walk Field/ }).count() === 1 && await tid(O, "retired-grounds").count() === 0);
  ok("no errors on the page", o.errors.length === 0, o.errors.join(" | "));
  await o.ctx.close();
  // ── 3. The office, a clearance ──────────────────────────────────
  group("3. The office records a check, puts a wrong date right, and takes one off");
  const who = (await q(`select id from app_user where email = $1`, [COACH]))[0].id;
  const day = (n) => new Date(Date.now() + 2 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
  const r = await open({ phone: true });
  const R = r.page;
  ok("the office signs in at 390", await signIn(R, "registrar@example.invalid"));
  ok("People opens", await go(R, "staff"));
  await fits(R, "the register", '[data-testid="clearance-register"]');
  const chip = () => inner(R, `clearance-check-${who}-sexual_offences_register`);
  ok("she reads the coach's gap on it", /Sexual Offences Register clearance\s+missing/.test(await chip()), await chip());
  await tid(R, `clearance-open-${who}`).click();
  await afterReads(R, 900);
  await R.getByLabel("What was checked").selectOption("sexual_offences_register");
  await R.getByLabel("The date on it").fill(day(-30));
  await R.getByLabel("Runs out", { exact: true }).fill(day(2000));
  await tid(R, "clearance-record").click();
  await afterReads(R, 900);
  ok("dates past CSA's limit are refused in words, with nothing recorded", /runs at most 731 days/.test(await inner(R, "clearance-said")) && /missing/.test(await chip()), await inner(R, "clearance-said"));
  await R.getByLabel("Runs out", { exact: true }).fill(day(20));
  await tid(R, "clearance-record").click();
  await afterReads(R, 1200);
  ok("recorded, the register says when it runs out", /runs out soon/.test(await chip()), await chip());
  await fits(R, "the form", `[data-testid="clearance-form-${who}"]`);
  const heldId = async () => (await q(`select id from adult_clearance where person_id = $1 and kind = 'sexual_offences_register' and revoked_at is null`, [who])).map((x) => x.id);
  const first = (await heldId())[0];
  await tid(R, `clearance-fix-${first}`).click();
  ok("putting it right starts from what it says", await R.getByLabel("The date on it").inputValue() === day(-30));
  await R.getByLabel("Runs out", { exact: true }).fill(day(600));
  await tid(R, "clearance-record").click();
  await afterReads(R, 1200);
  const now = await heldId();
  ok("the right one stands alone and reads current", now.length === 1 && now[0] !== first && /current/.test(await chip()), await chip());
  ok("...and the wrong one stays on record as taken off", /taken off/.test(await inner(R, `clearance-gone-${first}`)));
  await tid(R, `clearance-off-${now[0]}`).click();
  await R.getByLabel("Why is it taken off?").fill("It was for another person");
  await tid(R, "clearance-off-yes").click();
  await afterReads(R, 1200);
  ok("one taken off, with why, is a gap again", (await heldId()).length === 0 && /taken off/.test(await chip()) && /another person/.test(await inner(R, `clearance-gone-${now[0]}`)), await chip());
  ok("no errors on the page", r.errors.length === 0, r.errors.join(" | "));
  await r.ctx.close();
  // ── 4. The office, an address ───────────────────────────────────
  group("4. The office corrects a mistyped address before anybody signs in");
  const idOf = async (email) => (await q(`select id from app_user where email = $1`, [email]))[0].id;
  const head = await idOf("principal@example.invalid"), dso = await idOf("dso@example.invalid");
  await q(`insert into app_user (id, school_id, email, name, role) values ($1, $3, 'walk.staf@example.invalid', 'Walk Scorer', 'scorer'), ($2, $3, 'walk.mumm@example.invalid', 'Walk Mother', 'guardian')`, [STAFF, MUM, SCHOOL]);
  await q(`insert into role_assignment (person_id, role, school_id, created_by) values ($1, 'scorer', $2, $3)`, [STAFF, SCHOOL, head]);
  await q(`insert into role_assignment (id, person_id, role, school_id, created_by) values ($1, $2, 'guardian', $3, $4)`, [ROLE, MUM, SCHOOL, head]);
  await q(`insert into assignment_subject (id, assignment_id, player_id, relationship, verification_state, verified_by, verified_at, created_by) values ($1, $2, $3, 'parent', 'verified', $4, now(), $5)`, [LINK, ROLE, BOY, head, await idOf("sarah@example.invalid")]);
  await q(`insert into guardian_link_reading (school_id, from_on, to_on, made, ended, read_by) values ($1, sa_today(), sa_today(), array[$2]::uuid[], '{}', $3)`, [SCHOOL, LINK, dso]);
  await q(`insert into login_code (user_id, code_hash, expires_at, issued_by) values ($1, 'walk-not-a-key', now() + interval '1 hour', $2)`, [STAFF, head]);
  const e4 = await open({ phone: true });
  const E = e4.page;
  ok("the office signs in at 390", await signIn(E, "registrar@example.invalid") && await go(E, "staff"));
  const coachId = await idOf(COACH);
  await q(`update app_user set last_seen_at = now() where id = $1`, [coachId]);
  await tid(E, `account-email-${coachId}`).click();
  await afterReads(E, 700);
  ok("one that has signed in is not changed, and she is told what to do instead", /has signed in.*Ways to sign in on Me/.test(await inner(E, "account-email-refused")) && await tid(E, "account-email-input").count() === 0, await inner(E, "account-email-refused"));
  await tid(E, "account-email-cancel").click();
  await tid(E, `account-email-${STAFF}`).click();
  await afterReads(E, 700);
  await tid(E, "account-email-input").fill(COACH);
  await tid(E, "account-email-save").click();
  await afterReads(E, 700);
  ok("an address somebody has is refused, and not whose", /already on another account/.test(await inner(E, "account-email-refused")) && !/Moodley/.test(await inner(E, "account-email-form")), await inner(E, "account-email-refused"));
  await tid(E, "account-email-input").fill("walk.staff@example.invalid");
  await fits(E, "the form", '[data-testid="account-email-form"]');
  await tid(E, "account-email-save").click();
  await afterReads(E, 1500);
  ok("corrected, his row reads the new one and she is told what comes next", /walk\.staff@example\.invalid/.test(await inner(E, `person-row-${STAFF}`))
     && await E.getByText("walk.staf@example.invalid no longer works. A sign-in code given before this no longer works", { exact: false }).count() > 0);
  ok("the code given for the old one is spent", (await q(`select count(*)::int c from login_code where user_id = $1 and used_at is null`, [STAFF]))[0].c === 0);
  await tid(E, `account-email-${MUM}`).click();
  await afterReads(E, 700);
  await tid(E, "account-email-input").fill("walk.mum@example.invalid");
  ok("a parent's says before it is saved that somebody else confirms her", /Somebody else confirms their first sign-in/.test(await inner(E, "account-email-changes")));
  ok("...and that the check of her link is undone", /The check of their link to a child is undone\. It waits until somebody checks it again: not you/.test(await inner(E, "account-email-changes")), await inner(E, "account-email-changes"));
  await fits(E, "the form, with what will change", '[data-testid="account-email-form"]');
  await tid(E, "account-email-save").click();
  await afterReads(E, 1500);
  const linkNow = async () => (await q(`select verification_state || ':' || coalesce((select email from app_user where id = verified_by), '') as s from assignment_subject where id = $1`, [LINK]))[0].s;
  ok("the link waits to be checked again", await linkNow() === "pending:", await linkNow());
  const checker = (await told("principal@example.invalid", SCHOOL)).filter((x) => x.startsWith(AGAIN2));
  ok("whoever had checked it is told once, and no child is named", checker.length === 1 && /neither made the link nor corrected the address/.test(checker[0]) && !/Pillay/.test(checker[0]), checker.join(" / "));
  ok("...and after, that the check of her link is undone", await E.getByText("The check of this parent's link no longer stands", { exact: false }).count() > 0);
  const heard = (await told("dso@example.invalid", SCHOOL)).filter((x) => x.startsWith(AGAIN));
  ok("whoever had read it is told once, and no child is named", heard.length === 1 && /corrected the address can't be the one to read it/.test(heard[0]), heard.join(" / "));
  await q(`insert into pending_claim (id, provider, provider_uid, email, user_id) values ($1, 'google.com', 'walk-uid', 'walk.mum@example.invalid', $2)`, [CLAIM, MUM]);
  const again = await open({ phone: true });
  await signIn(again.page, "registrar@example.invalid");
  await go(again.page, "staff");
  const held = await again.page.locator(`[data-claim="${CLAIM}"]`).innerText({ timeout: 8000 }).catch(() => "");
  ok("her first sign-in is not the same person's to confirm", /You corrected this parent's email address, so somebody else lets her in/.test(held) && !/Confirm it is them/.test(held), held);
  await fits(again.page, "People", '[data-testid="settings-panel-users"]');
  await again.ctx.close();
  const byToken = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "put-right-here" }) })).json()).token;
  const log = await (await fetch(`${API}/api/read/audit_log?kinds=address`, { headers: { authorization: `Bearer ${await byToken("registrar@example.invalid")}` } })).json();
  ok("the log says who, and from what to what", (log.rows ?? []).some((x) => x.action.startsWith("Corrected an email address: walk.mumm@example.invalid to walk.mum@example.invalid. The parent link checked by ") && /Naicker/.test(x.actor)), JSON.stringify(log).slice(0, 200));
  ok("no errors on the page", e4.errors.length === 0, e4.errors.join(" | "));
  await e4.ctx.close();
  // ── 5. The principal ────────────────────────────────────────────
  group("5. The principal checks her link again, records a check, and corrects a senior colleague's address");
  await q(`insert into app_user (id, school_id, email, name, role) values ($1, $2, 'walk.sportt@example.invalid', 'Walk Sport', 'directorofsport')`, [HEADS, SCHOOL]);
  await q(`insert into role_assignment (person_id, role, school_id, created_by) values ($1, 'directorofsport', $2, $3)`, [HEADS, SCHOOL, head]);
  /** One check recorded on the register by whoever has it open. */
  const records = async (page, person, kind) => {
    await tid(page, `clearance-open-${person}`).click();
    await afterReads(page, 900);
    await page.getByLabel("What was checked").selectOption(kind);
    await page.getByLabel("The date on it").fill(day(-30));
    await page.getByLabel("Runs out", { exact: true }).fill(day(300));
    await tid(page, "clearance-record").click();
    await afterReads(page, 1200);
    await fits(page, "the form", `[data-testid="clearance-form-${person}"]`);
    const c = await inner(page, `clearance-check-${person}-${kind}`);
    return [/current/.test(c) && /Recorded\./.test(await inner(page, "clearance-said")), `${c} ${await inner(page, "clearance-said")}`];
  };
  const p5 = await open({ phone: true });
  const P = p5.page;
  ok("the principal signs in at 390, and People opens", await signIn(P, "principal@example.invalid") && await go(P, "staff"));
  await tid(P, `clearance-row-${head}`).waitFor({ timeout: 8000 }).catch(() => {});
  ok("on her own row she records nothing, and is told who does", /Somebody else records yours: the principal, the director of sport/.test(await tid(P, `clearance-row-${head}`).innerText().catch(() => ""))
     && await tid(P, `clearance-open-${head}`).count() === 0);
  const hTok = await byToken("principal@example.invalid");
  const own = await fetch(`${API}/api/clearances`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${hTok}` },
    body: JSON.stringify({ personId: head, schoolId: SCHOOL, kind: "good_standing_declaration", issuedOn: day(-3), expiresOn: day(300) }) });
  ok("...and the server refuses it in words", own.status === 403 && /The principal, the director of sport, the safeguarding officer or a colleague at the office does it/.test((await own.json()).detail ?? ""));
  const [did, saw] = await records(P, who, "sexual_offences_register");
  ok("she records a coach's check", did, saw);
  await fits(P, "the register", '[data-testid="clearance-register"]');
  await tid(P, `account-email-${HEADS}`).click();
  await afterReads(P, 700);
  await tid(P, "account-email-input").fill("walk.sport@example.invalid");
  ok("a colleague's says nothing of a child's link", !/link/.test(await inner(P, "account-email-changes")), await inner(P, "account-email-changes"));
  await tid(P, "account-email-save").click();
  await afterReads(P, 1500);
  ok("she corrects a senior colleague's address", /walk\.sport@example\.invalid/.test(await inner(P, `person-row-${HEADS}`)), await inner(P, `person-row-${HEADS}`));
  ok("a parent's address is the office's to correct, not hers", await tid(P, `account-email-${MUM}`).count() === 0);
  await go(P, "squad");
  await tid(P, "squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
  await afterReads(P, 1200);
  await tid(P, `squad-open-${BOY}`).click({ timeout: 5000 }).catch(() => {});
  await afterReads(P, 900);
  await P.locator('[data-testid="player-edit-profile"], [data-testid="player-page-edit-profile"]').first().click({ timeout: 5000 }).catch(() => {});
  await tid(P, "guardian-links-pick").waitFor({ timeout: 8000 }).catch(() => {});
  await tid(P, "guardian-links-pick").selectOption(MUM).catch(() => {});
  await tid(P, "guardian-links-verify").click({ timeout: 5000 }).catch(() => {});
  await tid(P, "guardian-links-yes").click({ timeout: 5000 }).catch(() => {});
  await afterReads(P, 1500);
  ok("she checks the parent's link again, on the boy's Edit Profile", await linkNow() === "verified:principal@example.invalid", `${await linkNow()} ${await inner(P, "guardian-links")}`);
  ok("no errors on the page", p5.errors.length === 0, p5.errors.join(" | "));
  await p5.ctx.close();
  // ── 6. The safeguarding officer, and a parent who drives ────────
  group("6. The safeguarding officer records the checks of a parent who offers lifts");
  const driver = DRIVES;
  await q(`insert into app_user (id, school_id, email, name, role) values ($1, $2, $3, 'Walk Driver', 'guardian')`, [DRIVES, SCHOOL, DRIVER]);
  await q(`with a as (insert into role_assignment (person_id, role, school_id, created_by) values ($1, 'guardian', $2, $3) returning id)
           insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, created_by, consent_state, consent_version, consent_at)
           select a.id, $4, 'parent', 'verified', $3, now(), $3, 'granted', 'popia-2026-01', now() from a`, [DRIVES, SCHOOL, head, BOY]);
  await q(`insert into feature_grant (key, school_id, granted, note) values ('lift_club', $1, true, 'put-right-here: ' || clock_timestamp()::text)
           on conflict (key, school_id) do update set granted = true, note = excluded.note`, [SCHOOL]);
  const signed = await fetch(`${API}/api/lifts/policy`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${hTok}` },
    body: JSON.stringify({ schoolId: SCHOOL, body: "Families arrange lifts between them. ".repeat(8), requiresClearance: true, allowOneToOne: true }) });
  await q(`insert into lift_driver_declaration (person_id, school_id, vehicle_description, registration, seats, licence_held, insured, roadworthy, belts, code_acknowledged, policy_version, expires_on)
           values ($1, $2, 'White hatchback', 'ND 230', 3, true, true, true, true, true, 1, sa_today() + 300)`, [driver, SCHOOL]);
  const d6 = await open({ phone: true });
  const S = d6.page;
  ok("the school's policy asks for the three checks", signed.status === 200);
  ok("the safeguarding officer signs in at 390, and People opens", await signIn(S, "dso@example.invalid") && await go(S, "staff"));
  await tid(S, `clearance-row-${driver}`).waitFor({ timeout: 8000 }).catch(() => {});
  const line = await inner(S, `clearance-row-${driver}`);
  ok("the parent is on the register for the three, and as what", /Parent who offers lifts/.test(line) && (line.match(/missing/g) ?? []).length === 3, line);
  for (const kind of ["police_clearance", "child_protection", "sexual_offences_register"]) {
    const [done, said] = await records(S, driver, kind);
    ok(`she records ${kind}`, done, said);
    await tid(S, `clearance-open-${driver}`).click();
  }
  const mine = await (await fetch(`${API}/api/lifts/standing?schoolId=${SCHOOL}`, { headers: { authorization: `Bearer ${await byToken(DRIVER)}` } })).json();
  ok("the parent may now offer a lift", mine.mayDrive === true, JSON.stringify(mine).slice(0, 200));
  ok("an address isn't hers to correct, and isn't offered", await tid(S, `account-email-${HEADS}`).count() === 0 && await tid(S, `account-email-${MUM}`).count() === 0);
  ok("no errors on the page", d6.errors.length === 0, d6.errors.join(" | "));
  await d6.ctx.close();
  // ── next ──
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e.message.slice(0, 600));
} finally {
  await cleanup().catch((e) => { fail++; console.log("  ✗ cleanup:", e.message); });
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-800));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
