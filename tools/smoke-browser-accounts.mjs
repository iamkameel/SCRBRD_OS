#!/usr/bin/env node
/**
 * Disable account and Enable account, on Management → Users, from a browser
 * (account lifecycle, slices 1 and 2: the `accounts` read, db/85's two routes
 * with db/90's reason, db/90's preview and the notice on enable, db/81's rule).
 *
 *   1. The office sees Disable account beside a coach, and not beside the
 *      principal, the DSO or itself: the button is drawn only where the server
 *      would allow it.
 *   2. Disable opens a confirmation that says every device is signed out now
 *      and the roles stay, and above the reason what the account has open (the
 *      preview: his devices); Disable waits for a reason of ten characters;
 *      "Keep it active" changes nothing.
 *   3. Confirmed with a reason: the coach's token is dead on its next request,
 *      his row stays on the list marked "Disabled" in words with the day, by
 *      the office, every role chip still live, the "Disabled" filter finds
 *      him, and Postgres agrees, the reason on account_status_change.
 *   4. Enable account opens its own confirmation, which asks why too: the row
 *      is "Active" again, one notice is written to him without the reason,
 *      and the coach signs in from a browser.
 *   5. An account holding a role at a second school, which the office cannot
 *      see: the button is drawn, the preview says before the tap that this
 *      account cannot be disabled from here, in words; no reason is asked and
 *      no Disable offered; nothing moves.
 *   6. The "coming" line is gone; a coach is offered no Disable at all; the
 *      demonstration offers none.
 *   6c. Edit name (db/203): beside a coach and a parent, never beside a pupil,
 *      the principal or the office itself; the name on record first, then what
 *      will change, then Save; a digit refused in words; saved, the list reads
 *      the new name, Postgres holds the row and one notice without the reason,
 *      and the audit log names both; an account with a role at a second school
 *      is refused in words before anything is typed. The principal is offered
 *      it beside the DSO and the office and nobody else, and corrects the DSO's.
 *   7. The floors: no text under 12px, nothing tapped under 44px, at 1280 and
 *      at 390 wide with no sideways scroll; under reduced motion the buttons do
 *      not animate.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-accounts.mjs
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
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4392);
const API_PORT = port(8934);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-accounts-secret",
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
const q = async (text, params) => (await pool.query(text, params)).rows;
const activeOf = async (email) => (await q(`select active from app_user where email = $1`, [email]))[0]?.active;
const nameOf = async (email) => (await q(`select name from app_user where email = $1`, [email]))[0]?.name;
const changesOf = async (email) => (await q(
  `select c.active, c.reason, c.notice_id from account_status_change c join app_user u on u.id = c.user_id
    where u.email = $1 order by c.changed_at, c.id`, [email]));
const rolesOf = async (email) => (await q(
  `select a.role, a.team_code from role_assignment a join app_user u on u.id = a.person_id
    where u.email = $1 and a.active order by a.role, a.team_code`, [email])).map((r) => `${r.role}:${r.team_code ?? ""}`).join(",");

const browser = await chromium.launch({ ...launchOptions() });

async function open({ apiBase = API, viewport = { width: 1280, height: 900 }, reducedMotion = "no-preference" } = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    // A refusal the walk provokes on purpose is the browser logging a 403.
    if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(apiBase)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const text = (page) => page.$eval("body", (el) => el.innerText);
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email, password = "") {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  const re = new RegExp(email.replace(/[.]/g, "\\."));
  if (!(await click(page, re, 3000))) await page.fill("#login-email", email);
  if (password) await page.fill("#login-password", password);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
async function toUsers(page) {
  const nav = (await destLocator(page, "management"));
  if (!(await nav.count())) return false;
  try { await nav.click({ timeout: 6000 }); } catch { return false; }
  try { await tid(page, "people-panel").waitFor({ timeout: 10000 }); } catch { return false; }
  try { await page.locator('[data-testid^="person-row-"]').first().waitFor({ timeout: 10000 }); } catch { return false; }
  await page.waitForTimeout(600);
  return true;
}
const rowOf = (page, email) => page.locator(`[data-testid^="person-row-"][data-email="${email}"]`);
const idOf = async (page, email) => (await rowOf(page, email).getAttribute("data-testid"))?.replace("person-row-", "");
const chipStates = (row) => row.locator('[data-testid="role-chip"]').evaluateAll((els) =>
  els.map((e) => `${e.getAttribute("data-role")}:${e.getAttribute("data-state")}`));

/** Rendered text under 12px, and things tapped under 44px, inside one element. */
const floors = (page, selector) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  if (!root) return { small: ["(no such root)"], taps: ["(no such root)"] };
  const small = [], taps = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
    const px = parseFloat(getComputedStyle(el).fontSize);
    if (px < 12) small.push(`${px}px "${n.nodeValue.trim().slice(0, 30)}"`);
  }
  for (const el of root.querySelectorAll("button, a[href], select, textarea, input:not([type=hidden]), [role=button]")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const box = el.type === "checkbox" ? el.closest("label").getBoundingClientRect() : r;
    if (box.height < 43.5 || box.width < 43.5) taps.push(`${Math.round(box.width)}x${Math.round(box.height)} ${(el.innerText || el.getAttribute("aria-label") || el.type || el.tagName).slice(0, 24)}`);
  }
  return { small, taps };
}, selector);

const OFFICE = "registrar@example.invalid";
const COACH = "coach@example.invalid";          // C Hendricks, 1XI coach
const PRINCIPAL = "principal@example.invalid";
const DSO = "dso@example.invalid";
const SECOND = "second.office@example.invalid";
const LONE = "lone.parent@example.invalid";
const TWO = "two.schools@example.invalid";      // invented for this walk: a coach here, a parent at Westville
const PARENT = "parent.whitfield@example.invalid";
const PUPIL = "pillay@example.invalid";
const HILTON = "11111111-1111-1111-1111-111111111111";

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  // A coach at this school who is also a parent at another: the office cannot
  // read the Westville appointment, so it is offered the button, and the
  // server refuses (db/81: a role this office could not grant stands).
  const [{ id: WESTVILLE }] = await q(`select school_id as id from app_user where email = 'registrar.wes@example.invalid'`);
  await q(`with u as (insert into app_user (school_id, email, name, role) values ($1, $3, 'Two Schools', 'coach') returning id)
           insert into role_assignment (person_id, role, school_id, team_code)
           select id, 'coach', $1, 'U15A' from u union all select id, 'guardian', $2, null from u`, [HILTON, WESTVILLE, TWO]);
  // db/204: a second office account, for the principal to disable; and a parent who is a boy's only one.
  await q(`with u as (insert into app_user (school_id, email, name, role) values ($1, $2, 'T Mabuza', 'schooladmin') returning id)
           insert into role_assignment (person_id, role, school_id) select id, 'schooladmin', $1 from u`, [HILTON, SECOND]);
  await q(`with u as (insert into app_user (school_id, email, name, role) values ($1, $2, 'N Mabuza', 'guardian') returning id),
                a as (insert into role_assignment (person_id, role, school_id) select id, 'guardian', $1 from u returning id),
                b as (insert into player (school_id, team_code, full_name, born) values ($1, 'U13A', 'Themba Mabuza', sa_today() - 4600) returning id)
           insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at)
           select a.id, b.id, 'parent', 'verified', (select id from app_user where email = $3), now() from a, b`, [HILTON, LONE, OFFICE]);

  // The coach, signed in on a phone before anything happens.
  const coachToken = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: COACH, deviceId: "walk-coach-phone" }) })).json()).token;
  const coachSession = async () => (await fetch(`${API}/api/session`, { headers: { authorization: `Bearer ${coachToken}` } })).status;
  ok("the coach is signed in on his phone", (await coachSession()) === 200);

  // ── 1. Where the button is drawn ─────────────────────────────────
  group("The office is offered Disable only where the server would allow it");
  const off = await open();
  ok("the office signs in and reaches Management → Users", await signIn(off.page, OFFICE) && await toUsers(off.page));
  const coachId = await idOf(off.page, COACH);
  const coachRow = rowOf(off.page, COACH);
  ok("the coach's row offers Disable account", await tid(off.page, `account-disable-${coachId}`).count() === 1);
  ok("...named for whom", (await tid(off.page, `account-disable-${coachId}`).getAttribute("aria-label")) === "Disable C Hendricks's account");
  for (const [who, email] of [["the principal", PRINCIPAL], ["the DSO", DSO], ["the office itself", OFFICE]]) {
    const row = rowOf(off.page, email);
    ok(`no Disable or Enable beside ${who}`, await row.count() === 1
       && await row.locator('[data-testid^="account-disable-"], [data-testid^="account-enable-"]').count() === 0);
  }
  ok("the 'coming' line is gone", await tid(off.page, "people-coming").count() === 0
     && !/Suspending an account is coming/.test(await tid(off.page, "people-panel").innerText()));
  const rolesBefore = await rolesOf(COACH);
  const chipsBefore = await chipStates(coachRow);

  // ── 2. The confirmation ──────────────────────────────────────────
  group("Disable asks first, in plain words, and Keep it active changes nothing");
  await tid(off.page, `account-disable-${coachId}`).click({ timeout: 5000 });
  const form = tid(off.page, "account-disable-form");
  ok("the confirmation opens", await form.count() === 1);
  const warning = await tid(off.page, "account-disable-warning").innerText().catch(() => "");
  ok("...it says every device is signed out now and the roles stay",
     warning === "This signs C Hendricks out of every device now and stops them signing in. Their roles stay. To remove them from the school, end their roles first.", warning);
  ok("...Keep it active has the focus: the destructive button is not the default",
     await off.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "account-disable-cancel");
  await tid(off.page, "account-preview").waitFor({ timeout: 8000 }).catch(() => {});
  const lines = await tid(off.page, "account-preview").locator("li").allInnerTexts().catch(() => []);
  ok("...above the reason it says what he has open: his devices, signed out now",
     lines.length >= 1 && lines.some((l) => /^\d+ devices? signed in; all are signed out now\.$/.test(l)), lines.join(" | "));
  ok("...Disable account waits for a reason", await tid(off.page, "account-disable-confirm").isDisabled());
  await tid(off.page, "account-reason").fill("lost it");
  ok("...nine characters will not do", await tid(off.page, "account-disable-confirm").isDisabled());
  const ff = await floors(off.page, '[data-testid="account-disable-form"]');
  ok("...on the 12px and 44px floors", ff.small.length === 0 && ff.taps.length === 0, ff.small.concat(ff.taps).join(" | "));
  await tid(off.page, "account-disable-cancel").click();
  await off.page.waitForTimeout(400);
  ok("Keep it active closes it, and the account is untouched",
     await form.count() === 0 && (await activeOf(COACH)) === true && (await coachSession()) === 200);

  // ── 3. Disabled ──────────────────────────────────────────────────
  group("Disabled: signed out everywhere, still on the list, every role kept");
  const changes0 = (await changesOf(COACH)).length;
  await tid(off.page, `account-disable-${coachId}`).click({ timeout: 5000 });
  ok("...the reason starts empty again", (await tid(off.page, "account-reason").inputValue()) === "");
  await tid(off.page, "account-reason").fill("Phone lost at the away fixture");
  await tid(off.page, "account-disable-confirm").click({ timeout: 5000 });
  await tid(off.page, `account-enable-${coachId}`).waitFor({ timeout: 10000 }).catch(() => {});
  ok("Postgres has the account disabled", (await activeOf(COACH)) === false);
  ok("the coach's phone is signed out on its next request", (await coachSession()) === 401);
  ok("the screen says what was done", /Disabled C Hendricks's account\. They are signed out of every device and cannot sign in\. Their roles stay\./
     .test(await tid(off.page, "people-notice").innerText().catch(() => "")));
  ok("the coach stays on the list, once", await rowOf(off.page, COACH).count() === 1);
  ok("...marked Disabled in words", (await rowOf(off.page, COACH).getAttribute("data-status")) === "inactive"
     && (await rowOf(off.page, COACH).locator('[data-testid="account-disabled"]').innerText()).trim() === "Disabled");
  const said1 = await rowOf(off.page, COACH).locator('[data-testid="account-disabled-on"]').innerText().catch(() => "");
  ok("...with the day, by the school", /^\s*\w{3} \d{1,2} \w{3}, by the school$/.test(said1), said1);
  const ch1 = await changesOf(COACH);
  ok("Postgres has the reason on the record, and no notice", ch1.length === changes0 + 1 && ch1.at(-1)?.active === false
     && ch1.at(-1)?.reason === "Phone lost at the away fixture" && ch1.at(-1)?.notice_id === null, JSON.stringify(ch1));
  ok("...every role chip as it was, live", JSON.stringify(await chipStates(rowOf(off.page, COACH))) === JSON.stringify(chipsBefore)
     && (await rolesOf(COACH)) === rolesBefore, `${await chipStates(rowOf(off.page, COACH))} / ${chipsBefore}`);
  ok("...and Enable account offered in place of Disable", await tid(off.page, `account-enable-${coachId}`).count() === 1
     && await tid(off.page, `account-disable-${coachId}`).count() === 0);
  await tid(off.page, "people-status-filter").selectOption("inactive");
  await off.page.waitForTimeout(300);
  const disabledShown = await off.page.locator('[data-testid^="person-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-email")));
  ok("the Disabled filter finds him, and only him", JSON.stringify(disabledShown) === JSON.stringify([COACH]), disabledShown.join());
  ok("...the filter's word is Disabled", /Disabled/.test(await tid(off.page, "people-status-filter").locator('option[value="inactive"]').innerText()));
  const pf = await floors(off.page, '[data-testid="people-panel"]');
  ok("the list, filtered, is on the 12px and 44px floors", pf.small.length === 0 && pf.taps.length === 0, pf.small.concat(pf.taps).join(" | "));
  await tid(off.page, "people-status-filter").selectOption("all");
  await off.page.waitForTimeout(300);

  const coachTry = await open();
  ok("the coach cannot sign in from a browser while disabled", !(await signIn(coachTry.page, COACH)));
  await coachTry.ctx.close();

  // ── 4. Enabled ───────────────────────────────────────────────────
  group("Enable account: active again, and he signs in");
  await tid(off.page, `account-enable-${coachId}`).click({ timeout: 5000 });
  const enForm = tid(off.page, "account-enable-form");
  ok("Enable opens its own confirmation: nobody is signed back in, he is told, not why",
     await enForm.count() === 1 && /can sign in again; each device signs in afresh\. They are told the account was re-enabled, not why\./
       .test(await tid(off.page, "account-enable-warning").innerText().catch(() => "")));
  ok("...Keep it disabled has the focus, and Enable waits for a reason",
     await off.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "account-enable-cancel"
     && await tid(off.page, "account-enable-confirm").isDisabled());
  ok("...no preview: there is nothing to cut", await tid(off.page, "account-preview").count() === 0);
  const ef = await floors(off.page, '[data-testid="account-enable-form"]');
  ok("...on the 12px and 44px floors", ef.small.length === 0 && ef.taps.length === 0, ef.small.concat(ef.taps).join(" | "));
  await tid(off.page, "account-reason").fill("Phone recovered by the coach");
  await tid(off.page, "account-enable-confirm").click({ timeout: 5000 });
  await tid(off.page, `account-disable-${coachId}`).waitFor({ timeout: 10000 }).catch(() => {});
  ok("Postgres has the account active", (await activeOf(COACH)) === true);
  ok("the screen says so", /Enabled C Hendricks's account\. They can sign in again/.test(await tid(off.page, "people-notice").innerText().catch(() => "")));
  ok("the row reads Active, with Disable account offered again", (await rowOf(off.page, COACH).getAttribute("data-status")) === "active"
     && await rowOf(off.page, COACH).locator('[data-testid="account-disabled"]').count() === 0
     && await tid(off.page, `account-disable-${coachId}`).count() === 1);
  ok("his old phone token stays signed out", (await coachSession()) === 401);
  const ch2 = await changesOf(COACH);
  const notice = ch2.at(-1)?.notice_id
    ? (await q(`select kind, recipient_id, title, body from notification where id = $1`, [ch2.at(-1).notice_id]))[0] : null;
  ok("Postgres has the enable's reason, and one notice to him, without it",
     ch2.length === changes0 + 2 && ch2.at(-1)?.active === true && ch2.at(-1)?.reason === "Phone recovered by the coach"
     && notice?.kind === "system" && notice?.title === "Your account was re-enabled"
     && !notice.body.includes("recovered") && !notice.body.includes("lost"), JSON.stringify([ch2.at(-1), notice]));
  ok("every role he held is still held", (await rolesOf(COACH)) === rolesBefore);
  const coachBack = await open();
  ok("the coach signs in again from a browser", await signIn(coachBack.page, COACH));

  // ── 6. A coach is offered nothing ────────────────────────────────
  group("A coach is offered no Disable at all");
  const coachSees = await toUsers(coachBack.page);
  ok("...on any row he can reach",
     !coachSees || await coachBack.page.locator('[data-testid^="account-disable-"], [data-testid^="account-enable-"]').count() === 0);
  ok("no console errors on the coach's session", coachBack.errors.length === 0, coachBack.errors.join(" | "));
  await coachBack.ctx.close();

  // ── 5. Refused in words ──────────────────────────────────────────
  group("A role at a second school: the preview says before the tap that it cannot be done here");
  // The account was made before the office signed in, so it is on the list
  // already (a reload would sign the office out: the token lives in memory).
  ok("the account is on the office's list", await rowOf(off.page, TWO).count() === 1);
  const twoId = await idOf(off.page, TWO);
  ok("the office sees the account and its role here, not the one at Westville",
     await rowOf(off.page, TWO).count() === 1 && JSON.stringify(await chipStates(rowOf(off.page, TWO))) === JSON.stringify(["coach:live"]));
  await tid(off.page, `account-disable-${twoId}`).click({ timeout: 5000 });
  await tid(off.page, "account-refused").waitFor({ timeout: 8000 }).catch(() => {});
  const said = await tid(off.page, "account-refused").innerText().catch(() => "");
  ok("the refusal is the server's sentence, in words, never a code",
     said === "Also holds roles at another school. This account cannot be disabled from here." && !/other_school/.test(said), said);
  ok("...no reason is asked and no Disable offered", await tid(off.page, "account-disable-confirm").count() === 0
     && await tid(off.page, "account-reason").count() === 0);
  ok("...the confirmation stays open, and nothing moved", await tid(off.page, "account-disable-form").count() === 1 && (await activeOf(TWO)) === true);
  await tid(off.page, "account-disable-cancel").click();

  // ── 6c. Edit name (db/203) ───────────────────────────────────────
  group("Edit name: the current name, what will change, then Save");
  const nameBtn = (id) => tid(off.page, `account-name-${id}`);
  for (const [who, email, n] of [["the coach", COACH, 1], ["a parent", PARENT, 1], ["a pupil", PUPIL, 0], ["the principal", PRINCIPAL, 0], ["the office itself", OFFICE, 0]]) {
    ok(`Edit name is ${n ? "" : "not "}offered beside ${who}`, await nameBtn(await idOf(off.page, email)).count() === n);
  }
  await nameBtn(coachId).click({ timeout: 5000 });
  await tid(off.page, "account-name-input").waitFor({ timeout: 8000 });
  ok("it opens on the name on record", (await tid(off.page, "account-name-current").innerText()).trim() === "Name on record: C Hendricks"
     && (await tid(off.page, "account-name-input").inputValue()) === "C Hendricks");
  ok("...with the cursor in the field, nothing said to change, and Save waiting",
     await off.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "account-name-input"
     && await tid(off.page, "account-name-changes").count() === 0 && await tid(off.page, "account-name-save").isDisabled());
  await tid(off.page, "account-name-input").fill("C Hendricks 2");
  ok("a digit is refused in words, with no Save", /Use letters/.test(await tid(off.page, "account-name-problem").innerText().catch(() => ""))
     && await tid(off.page, "account-name-save").isDisabled());
  await tid(off.page, "account-name-input").fill("Colin Hendrickse");
  const will = await tid(off.page, "account-name-changes").innerText().catch(() => "");
  ok("a new name says what will change, what stays, and that he is told", /“Colin Hendrickse” in place of “C Hendricks”/.test(will)
     && /signed forms and past records keep the old name/.test(will) && /told their name was corrected/.test(will), will);
  await tid(off.page, "account-name-cancel").click();
  ok("Cancel changes nothing", (await nameOf(COACH)) === "C Hendricks" && await tid(off.page, "account-name-form").count() === 0);
  await nameBtn(coachId).click({ timeout: 5000 });
  await tid(off.page, "account-name-input").waitFor({ timeout: 8000 });
  // Somebody else corrects it while the sheet is open; then a parent's own name is typed.
  await q(`update app_user set name = 'Col Hendricks' where id = $1`, [coachId]);
  await tid(off.page, "account-name-input").fill("Colin Hendrickse");
  await tid(off.page, "account-name-save").click({ timeout: 5000 });
  await off.page.locator('[data-testid="account-name-current"]', { hasText: "Col Hendricks" }).waitFor({ timeout: 8000 }).catch(() => {});
  ok("a name changed meanwhile is not written over: said in words, the new one shown, what was typed kept",
     /Somebody else has changed this name/.test(await tid(off.page, "account-name-refused").innerText().catch(() => ""))
     && /Col Hendricks/.test(await tid(off.page, "account-name-current").innerText()) && (await nameOf(COACH)) === "Col Hendricks"
     && (await tid(off.page, "account-name-input").inputValue()) === "Colin Hendrickse");
  await q(`update app_user set name = 'C Hendricks' where id = $1`, [coachId]);
  await tid(off.page, "account-name-cancel").click();
  // Opened again, it reads the name afresh: never a moment of the last sheet, whose field would lose what is typed into it.
  ok("opened a second time, it never shows the last sheet's field", await nameBtn(coachId).evaluate(async (b) => {
    b.click(); await Promise.resolve();
    return !document.querySelector('[data-testid="account-name-input"]') && !!document.querySelector('[data-testid="account-name-form"]');
  }));
  await tid(off.page, "account-name-input").waitFor({ timeout: 8000 });
  const parentName = await nameOf(PARENT);
  await tid(off.page, "account-name-input").fill(parentName);
  await tid(off.page, "account-name-save").click({ timeout: 5000 });
  await tid(off.page, "account-name-refused").waitFor({ timeout: 8000 }).catch(() => {});
  ok("another adult's name: the server's sentence, and Save waits for a reason",
     (await tid(off.page, "account-name-refused").innerText().catch(() => "")) === `There is already a ${parentName} here. Say why, and save again.`
     && await tid(off.page, "account-name-save").isDisabled() && (await nameOf(COACH)) === "C Hendricks");
  await tid(off.page, "account-name-reason").fill("Father and son");
  ok("...and is offered once there is one", await tid(off.page, "account-name-save").isEnabled());
  await tid(off.page, "account-name-input").fill("Colin Hendrickse");
  await tid(off.page, "account-name-reason").fill("Misspelt on the first list");
  const nf = await floors(off.page, '[data-testid="account-name-form"]');
  ok("...on the 12px and 44px floors", nf.small.length === 0 && nf.taps.length === 0, nf.small.concat(nf.taps).join(" | "));
  await tid(off.page, "account-name-save").click({ timeout: 5000 });
  await off.page.locator('[data-testid="people-notice"]', { hasText: "Changed C Hendricks to Colin Hendrickse. They have been told." }).waitFor({ timeout: 10000 }).catch(() => {});
  ok("the screen says what was done", /Changed C Hendricks to Colin Hendrickse\. They have been told\./.test(await tid(off.page, "people-notice").innerText().catch(() => "")));
  await rowOf(off.page, COACH).getByText("Colin Hendrickse", { exact: true }).waitFor({ timeout: 8000 }).catch(() => {});
  ok("the list reads the new name", /Colin Hendrickse/.test(await rowOf(off.page, COACH).innerText()) && (await nameOf(COACH)) === "Colin Hendrickse");
  const [nc] = await q(`select c.was, c.became, c.reason, n.body, n.recipient_id = c.user_id as his from account_name_change c
                          join notification n on n.id = c.notice_id where c.user_id = $1`, [coachId]);
  ok("Postgres has the row, and one notice to him without the reason", nc?.was === "C Hendricks" && nc?.became === "Colin Hendrickse"
     && nc?.reason === "Misspelt on the first list" && nc?.his === true && /corrected to Colin Hendrickse/.test(nc?.body) && !/Misspelt/.test(nc?.body), JSON.stringify(nc));
  await nameBtn(twoId).click({ timeout: 5000 });
  await tid(off.page, "account-name-refused").waitFor({ timeout: 8000 }).catch(() => {});
  const noName = await tid(off.page, "account-name-refused").innerText().catch(() => "");
  ok("a role at a second school: refused in words, naming no school, with nothing to type",
     /holds a role at another school/.test(noName) && !/Westville|other_school/.test(noName) && await tid(off.page, "account-name-input").count() === 0, noName);
  await tid(off.page, "account-name-cancel").click();
  await tid(off.page, "mgmt-tab-audit").click({ timeout: 5000 });
  await tid(off.page, "audit-kind").selectOption("name");
  await off.page.locator('[data-testid="audit-row"][data-kind="name"]').first().waitFor({ timeout: 10000 }).catch(() => {});
  const logged = await tid(off.page, "audit-log").innerText().catch(() => "");
  ok("the audit log, filtered to Names, says both names and never why",
     /Corrected a name: C Hendricks to Colin Hendrickse/.test(logged) && !/Misspelt/.test(logged), logged.slice(0, 300));
  ok("no console errors on the office's session", off.errors.length === 0, off.errors.join(" | "));
  await off.ctx.close();

  group("Edit name, for the principal: his senior staff, and nobody else");
  const hd = await open();
  ok("the principal signs in and opens Users", await signIn(hd.page, PRINCIPAL) && await toUsers(hd.page));
  ok("...and is offered no Sign-in code on any row: he may give roles, and the server issues him no code",
     (await hd.page.locator('[data-testid^="add-role-"]').count()) > 0 && (await hd.page.locator('[data-testid^="issue-code-"]').count()) === 0);
  for (const [who, email, n] of [["the DSO", DSO, 1], ["the office", OFFICE, 1], ["the coach", COACH, 0], ["a parent", PARENT, 0], ["a pupil", PUPIL, 0], ["himself", PRINCIPAL, 0]]) {
    ok(`Edit name is ${n ? "" : "not "}offered beside ${who}`, await tid(hd.page, `account-name-${await idOf(hd.page, email)}`).count() === n);
  }
  const dsoWas = await nameOf(DSO);
  await tid(hd.page, `account-name-${await idOf(hd.page, DSO)}`).click({ timeout: 5000 });
  await tid(hd.page, "account-name-input").waitFor({ timeout: 8000 });
  await tid(hd.page, "account-name-input").fill("Dorothy Verify");
  await tid(hd.page, "account-name-save").click({ timeout: 5000 });
  await tid(hd.page, "people-notice").waitFor({ timeout: 10000 }).catch(() => {});
  ok("he corrects the DSO's, and the screen says so", (await tid(hd.page, "people-notice").innerText().catch(() => "")).includes(`Changed ${dsoWas} to Dorothy Verify. They have been told.`)
     && (await nameOf(DSO)) === "Dorothy Verify");
  group("Disable account, for the principal: his office and his director of sport (db/204)");
  for (const [who, email, n] of [["the second office account", SECOND, 1], ["the DSO", DSO, 0], ["the coach", COACH, 0], ["a parent", PARENT, 0], ["himself", PRINCIPAL, 0]]) {
    ok(`Disable account is ${n ? "" : "not "}offered beside ${who}`, await tid(hd.page, `account-disable-${await idOf(hd.page, email)}`).count() === n);
  }
  const secondId = await idOf(hd.page, SECOND);
  await tid(hd.page, `account-disable-${secondId}`).click({ timeout: 5000 });
  await tid(hd.page, "account-preview").waitFor({ timeout: 8000 }).catch(() => {});
  ok("the sheet says who switches it back on, and what it has open", /Only SCRBRD can switch this account back on\./.test(await tid(hd.page, "account-disable-warning").innerText().catch(() => ""))
     && await tid(hd.page, "account-preview").count() === 1);
  await tid(hd.page, "account-reason").fill("Left the school today");
  const pdf = await floors(hd.page, '[data-testid="account-disable-form"]');
  ok("...on the 12px and 44px floors", pdf.small.length === 0 && pdf.taps.length === 0, pdf.small.concat(pdf.taps).join(" | "));
  await tid(hd.page, "account-disable-confirm").click({ timeout: 5000 });
  await hd.page.locator('[data-testid="people-notice"]', { hasText: "Disabled T Mabuza" }).waitFor({ timeout: 10000 }).catch(() => {});
  ok("it is off, and he is told only SCRBRD can switch it back on", (await activeOf(SECOND)) === false
     && /Only SCRBRD can switch it back on\./.test(await tid(hd.page, "people-notice").innerText().catch(() => "")));
  await rowOf(hd.page, SECOND).locator('[data-testid="account-disabled"]').waitFor({ timeout: 8000 }).catch(() => {});
  ok("...the row reads Disabled, and he is offered no Enable", (await rowOf(hd.page, SECOND).getAttribute("data-status")) !== "active"
     && await tid(hd.page, `account-enable-${secondId}`).count() === 0 && await tid(hd.page, `account-disable-${secondId}`).count() === 0);
  ok("no console errors on the principal's session", hd.errors.length === 0, hd.errors.join(" | "));
  await hd.ctx.close();

  // ── 7. 390 wide, reduced motion ──────────────────────────────────
  group("At 390 wide under reduced motion: no sideways scroll, the floors, no animation");
  // Signed in at desktop width, then narrowed, as smoke-browser-management
  // does: the shell chooses its navigation by width, and the sign-in screen is
  // not what is being measured.
  const ph = await open({ reducedMotion: "reduce" });
  ok("the office signs in", await signIn(ph.page, OFFICE) && await toUsers(ph.page));
  await ph.page.setViewportSize({ width: 390, height: 844 });
  await afterReads(ph.page, 800);
  const loneId = await idOf(ph.page, LONE);
  await tid(ph.page, `account-disable-${loneId}`).click({ timeout: 5000 });
  await tid(ph.page, "account-preview").waitFor({ timeout: 8000 }).catch(() => {});
  ok("a boy's only parent: the sheet says so first, by name, and the act is still offered",
     (await tid(ph.page, "account-preview").locator("li").first().innerText().catch(() => "")) === "N Mabuza is the only parent linked to Themba Mabuza. While this account is off, nobody can answer for him."
     && await tid(ph.page, "account-disable-confirm").count() === 1, await tid(ph.page, "account-preview").innerText().catch(() => "∅"));
  await tid(ph.page, "account-disable-cancel").click();
  const pid = await idOf(ph.page, COACH);
  await tid(ph.page, `account-disable-${pid}`).click({ timeout: 5000 });
  await ph.page.waitForTimeout(300);
  // The shell clips its own overflow; what is asked is that nothing in the
  // list or the confirmation is drawn past the edge of the screen.
  const past = await ph.page.evaluate(() => [...document.querySelectorAll('[data-testid="people-panel"], [data-testid="people-panel"] *')]
    .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > window.innerWidth + 1)
    .map((el) => `${el.tagName}.${el.getAttribute("data-testid") || ""} → ${Math.round(el.getBoundingClientRect().right)}`));
  ok("nothing is drawn past the edge of a 390 screen with the confirmation open, and no sideways scroll",
     past.length === 0 && await ph.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
     past.slice(0, 3).join(" | "));
  const phf = await floors(ph.page, '[data-testid="people-panel"]');
  ok("the list and the confirmation are on the 12px and 44px floors", phf.small.length === 0 && phf.taps.length === 0, phf.small.concat(phf.taps).slice(0, 5).join(" | "));
  const motion = await ph.page.evaluate(() => [...document.querySelectorAll('[data-testid="account-disable-form"] button')]
    .map((b) => parseFloat(getComputedStyle(b).transitionDuration) || 0));
  ok("under reduced motion the buttons do not animate", motion.length === 2 && motion.every((s) => s <= 0.001), motion.join());
  await tid(ph.page, "account-disable-cancel").click();
  ok("...and nothing was disabled", (await activeOf(COACH)) === true);
  await tid(ph.page, `account-name-${pid}`).click({ timeout: 5000 });
  await tid(ph.page, "account-name-input").waitFor({ timeout: 8000 });
  await tid(ph.page, "account-name-input").fill("Colin Bartholomew van der Westhuizen-Hendrickse O'Shaughnessy");
  for (const [w, height] of [[390, 844], [1366, 768]]) {
    await ph.page.setViewportSize({ width: w, height });
    await ph.page.waitForTimeout(300);
    const over = await ph.page.evaluate(() => [...document.querySelectorAll('[data-testid="account-name-form"], [data-testid="account-name-form"] *')]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).map((el) => el.getAttribute("data-testid") || el.tagName));
    const f = await floors(ph.page, '[data-testid="account-name-form"]');
    ok(`Edit name with a long name at ${w}: nothing past the edge, and the floors`,
       over.length === 0 && f.small.length === 0 && f.taps.length === 0, over.concat(f.small, f.taps).join(" | "));
  }
  await ph.page.setViewportSize({ width: 390, height: 844 });
  await tid(ph.page, "account-name-cancel").click();
  await ph.ctx.close();

  // ── 6b. The demonstration ────────────────────────────────────────
  group("Nobody signed in: the demonstration offers no Disable");
  const demo = await open({ apiBase: "http://127.0.0.1:9" });
  ok("the demonstration's super admin gets in", await signIn(demo.page, "admin@hilton.co.za", "admin123"));
  await toUsers(demo.page);
  ok("no Disable or Enable anywhere, and no 'coming' line",
     await demo.page.locator('[data-testid^="account-disable-"], [data-testid^="account-enable-"]').count() === 0
     && await tid(demo.page, "people-coming").count() === 0);
  await demo.ctx.close();
} catch (e) {
  fail++;
  console.log("\n  ✗ the walk threw:", String(e.message).replace(/\s+/g, " ").slice(0, 600), e.stack?.match(/smoke-browser-accounts\.mjs:\d+/)?.[0] ?? "");
} finally {
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill("SIGTERM");
  await pool.end().catch(() => {});
}

if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").split("\n").slice(0, 12).join("\n"));
console.log(`\n${"─".repeat(52)}\nBROWSER ACCOUNTS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
