#!/usr/bin/env node
/**
 * One boy never on the roster twice (db/232, docs/design/IDENTITY_NUMBERS.md),
 * by the school office on her phone at 390, from signing in.
 *
 *   1. WITHOUT THE KEYS the app works: she is told a number can't be kept yet,
 *      and adds a boy by his date of birth.
 *   2. With them, she adds a boy with a number, and reads six digits of it.
 *   3. A second record with the same number under another name is refused, and
 *      says who has it.
 *   4. Two boys of one name go in with two numbers, one birthday apart at first
 *      and then on the same birthday, asked once.
 *   5. A boy entered twice: the number is refused on his second record, and she
 *      reads the two side by side, and may ask to join them (db/236).
 *   6. She corrects a number, ticks the document as seen, records a passport, and
 *      no number given.
 *   7. The parent reads six digits on her child's file. The director of sport is
 *      asked for no number.
 *   8. A parent on the school's family list joins on her phone: her child's
 *      number with one digit wrong is refused in plain words and nothing is sent;
 *      the right one links her at once. She agrees to the terms and reads six
 *      digits of it, and no more, on his record.
 *   No answer the pages were sent, and no line of the server's, holds a number.
 *
 * Every number is invented. Leaves the database as it found it, but for the use
 * log, which nothing may empty, and the parent's account, shut.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-identity-number.mjs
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
import { noKeys, walkKeys } from "./walk-keys.mjs";
import { luhnCheckDigit } from "@scrbrd/policy/sa-id";

const WEB_PORT = port(4488);
const API_PORT = port(9288);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const SCHOOL = "11111111-1111-1111-1111-111111111111";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiErr = [], apiOut = [];
let apiProc;
/** The API with these keys, or with none. */
async function serve(keys) {
  if (apiProc) { apiProc.kill(); await new Promise((r) => apiProc.once("exit", r)); }
  apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
    env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ...keys,
           ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
  apiProc.stdout.on("data", (d) => apiOut.push(d.toString()));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${API}/api/health`)).ok) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 200)); }
  throw new Error("the API did not start");
}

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
const token = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) })).json()).token;

const OFFICE = "registrar@example.invalid", DIRECTOR = "sarah@example.invalid";
/** An invented SA ID number for a birthday: a good check digit, nobody's. */
const saId = (born, seq) => { const b = born.replace(/-/g, "").slice(2) + seq + "08"; return b + luhnCheckDigit(b); };
const Y = new Date().getUTCFullYear() - 14;
const D1 = `${Y}-03-14`, D2 = `${Y}-09-02`;
const N1 = saId(D1, "5821"), N2 = saId(D1, "5822"), N3 = saId(D2, "5823"), N4 = saId(D1, "5824"), PASS = "WALKPP7731";
const MUM = `walk.idnumber.${Date.now().toString(36)}@example.invalid`;
const NAMES = ["Walk Nokeys", "Walk Themba", "Walk T. Temba", "Walk Samename", "Walk Second"];
const were = (await q(`select player_id from player_identity_number`)).map((r) => r.player_id);
const cleanup = async () => {
  const ids = (await q(`select id from player where school_id = $1 and full_name = any ($2)`, [SCHOOL, NAMES])).map((r) => r.id);
  await q(`delete from team_membership where player_id = any ($1)`, [ids]);
  await q(`delete from feature_grant where key = 'family_list_links' and school_id = $1 and note = 'the identity number walk'`, [SCHOOL]);
  await q(`delete from player where id = any ($1)`, [ids]);
  await q(`update app_user set active = false where email = $1`, [MUM]);
  await q(`delete from player_identity_number where player_id <> all ($1::uuid[])`, [were]);
};
const boy = async (name) => (await q(`select p.id, p.id_number, to_char(p.born, 'YYYY-MM-DD') as born, n.kind, n.shown, n.sealed, n.check_state
  from player p left join player_identity_number n on n.player_id = p.id where p.school_id = $1 and p.full_name = $2 order by p.created_at`, [SCHOOL, name]));

/** Add a player, on the form. Leaves the form as the server left it. */
async function add(page, name, { born = "", kind = "", country = "", number = "" }) {
  if (!(await page.getByLabel("Full Name").count())) { await click(page, /^Not now$/i); await tid(page, "squad-add").click(); await afterReads(page, 900); }
  await page.getByLabel("Full Name").fill(name);
  await page.getByLabel("Date of birth", { exact: true }).fill(born);
  if (await tid(page, "add-player-number-kind").count()) {
    await tid(page, "add-player-number-kind").selectOption(kind || "sa_id");
    if (country) await tid(page, "add-player-number-country").selectOption(country);
    await tid(page, "add-player-number-value").fill(number);
  }
  await page.locator('[role="dialog"] button', { hasText: /^Add a player$/ }).click({ timeout: 3000 }).catch(() => {});
  await afterReads(page, 1200);
}
const everything = [];
try {
  await cleanup();
  group("1. Without the keys, she is told so, and still adds a boy");
  await serve(noKeys());
  ok("the server says numbers are not kept", /identity numbers: NOT KEPT/.test(apiOut.join("")), apiOut.join("").slice(0, 200));
  const a = await open({ phone: true }); everything.push(a.reads);
  ok("the office signs in", await signIn(a.page, OFFICE));
  ok("she opens Squad", await go(a.page, "squad"));
  await tid(a.page, "squad-add").click(); await afterReads(a.page, 900);
  ok("the form says a number can't be kept yet, and asks for none", /can't be kept yet/.test(await inner(a.page, "add-player-number-not-kept")) && await tid(a.page, "add-player-number-value").count() === 0);
  await fits(a.page, "the form without the keys", '[data-testid="add-player-number-not-kept"]');
  await add(a.page, NAMES[0], { born: D1 });
  ok("he is on the roster by his date of birth", (await boy(NAMES[0])).length === 1);
  const bare = await fetch(`${API}/api/players`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${await token(OFFICE)}` },
    body: JSON.stringify({ schoolId: SCHOOL, fullName: NAMES[1], teamCode: "U15A", idNumber: N1 }) });
  ok("a number sent all the same is refused, and nothing of it kept", bare.status === 503 && (await bare.json()).error === "numbers_not_kept_yet" && (await boy(NAMES[1])).length === 0);
  await a.ctx.close();

  group("2. With them: a boy with a number, and six digits of it");
  await serve(walkKeys());
  const o = await open({ phone: true }); everything.push(o.reads);
  const P = o.page;
  ok("the office signs in", await signIn(P, OFFICE));
  await go(P, "squad");
  await add(P, NAMES[1], { number: N1.slice(0, 12) + ((Number(N1[12]) + 1) % 10) });
  ok("one digit wrong is said beside the field", /One digit looks wrong/.test(await inner(P, "add-player-dob-note")), await inner(P, "add-player-dob-note"));
  await fits(P, "the form with a number", '[data-testid="add-player-number"], [data-testid="add-player-dob-note"]');
  await add(P, NAMES[1], { number: N1 });
  const [t] = await boy(NAMES[1]);
  ok("he is on the roster, born on the day his number carries", t?.born === D1, JSON.stringify(t));
  ok("the number is sealed, and the plain column is empty", t?.kind === "sa_id" && t.id_number === null && t.shown === N1.slice(0, 6) && !t.sealed.includes(N1));

  group("3. The same number under another name");
  await add(P, NAMES[2], { number: N1 });
  const said = await inner(P, "number-said");
  ok("is refused, with who has it", said.includes(`A boy with this number is already on the roster: ${NAMES[1]}`), said);
  ok("and no second record is made", (await boy(NAMES[2])).length === 0);

  group("4. Two boys of one name, two numbers");
  await add(P, NAMES[3], { number: N2 });
  ok("the first goes in", (await boy(NAMES[3])).length === 1, await inner(P, "number-said"));
  await add(P, NAMES[3], { number: N3 });
  ok("the second goes in with nobody asked: their numbers say they are two", (await boy(NAMES[3])).length === 2);
  await add(P, NAMES[3], { number: N4 });
  ok("a third, of the first one's birthday too, is asked about once", /There is already a Walk Samename at the school/i.test(await P.locator('[role="dialog"]').innerText()) && (await boy(NAMES[3])).length === 2);
  await click(P, /A different boy/); await afterReads(P, 1200);
  ok("...and goes in", (await boy(NAMES[3])).length === 3, await P.locator('[role="dialog"]').innerText().catch(() => ""));

  group("5. One boy entered twice");
  await add(P, NAMES[4], { born: D1 });
  const profile = async (name) => {
    await click(P, /^Not now$/i);
    await go(P, "squad");
    const search = P.locator("select", { has: P.locator("option", { hasText: name }) });
    if (await search.count()) await search.first().selectOption({ label: name });
    else await P.locator(`text=${name}`).first().click();
    await afterReads(P, 900);
    await tid(P, "player-edit-profile").first().click(); await afterReads(P, 1200);
  };
  await profile(NAMES[4]);
  ok("his profile says no number is on record", /Not on record/.test(await inner(P, "edit-number-line")), await inner(P, "edit-number"));
  await tid(P, "edit-number-open").click();
  await tid(P, "edit-number-form-value").fill(N1); await tid(P, "edit-number-save").click(); await afterReads(P, 900);
  ok("the number is refused, with who has it", (await inner(P, "number-said")).includes(NAMES[1]), await inner(P, "number-said"));
  await tid(P, "number-said-beside").click(); await afterReads(P, 900);
  const both = await inner(P, "same-number");
  ok("the two records are side by side, and what each holds", await tid(P, "same-number-record").count() === 2 && both.includes(NAMES[4]) && both.includes(NAMES[1]) && /Matches/.test(both) && /Is this the same boy\? Ask to join them\./.test(both), both);
  await fits(P, "the two records", '[data-testid="edit-number"]');
  if (process.env.WALK_SHOTS) await P.screenshot({ path: `${process.env.WALK_SHOTS}/beside.png`, fullPage: true });

  group("6. Put right, seen, a passport, and none");
  await tid(P, "edit-number-form-kind").selectOption("passport");
  await tid(P, "edit-number-form-country").selectOption("ZW");
  await tid(P, "edit-number-form-value").fill(PASS); await tid(P, "edit-number-save").click(); await afterReads(P, 900);
  ok("a passport reads as its country, and nothing of its number", (await inner(P, "edit-number-line")).trim() === "Passport · Zimbabwe · on record", await inner(P, "edit-number"));
  await tid(P, "edit-number-seen").click(); await afterReads(P, 700);
  ok("the document is ticked as seen", /Document seen/.test(await inner(P, "edit-number-from")), await inner(P, "edit-number"));
  const N5 = saId(D1, "5825");
  await tid(P, "edit-number-open").click(); await tid(P, "edit-number-form-value").fill(N5); await tid(P, "edit-number-save").click(); await afterReads(P, 900);
  ok("corrected, it reads six digits, and the tick is asked again", (await inner(P, "edit-number-line")).trim() === `${N5.slice(0, 6)}•••••••` && await tid(P, "edit-number-seen").count() === 1, await inner(P, "edit-number"));
  if (process.env.WALK_SHOTS) await P.screenshot({ path: `${process.env.WALK_SHOTS}/profile.png`, fullPage: true });
  await tid(P, "edit-number-open").click(); await tid(P, "edit-number-remove").click(); await afterReads(P, 900);
  ok("taken off, he has none and still plays", (await inner(P, "edit-number-line")).trim() === "No number given" && (await boy(NAMES[4]))[0].kind === "none", await inner(P, "edit-number"));
  await profile(NAMES[1]);
  ok("the first boy's profile, read again, is six digits", (await inner(P, "edit-number-line")).trim() === `${N1.slice(0, 6)}•••••••`, await inner(P, "edit-number"));
  await go(P, "staff");
  ok("People counts who has one", /with a number on record/.test(await inner(P, "numbers-counts")), await inner(P, "identity-numbers"));
  await fits(P, "the office's card", '[data-testid="identity-numbers"]');
  ok("no errors on the page", o.errors.length === 0, o.errors.join(" | "));
  await o.ctx.close();

  group("7. His parent, and the director of sport");
  const [kid] = await q(`select s.player_id, p.full_name, to_char(p.born, 'YYYY-MM-DD') as born, p.id_number, u.email from assignment_subject s join role_assignment r on r.id = s.assignment_id
    join app_user u on u.id = r.person_id join player p on p.id = s.player_id where u.id = '88888888-0000-0000-0000-000000000005' and r.role = 'guardian' and r.active limit 1`);
  const tok = await token(kid.email);
  const rows = (await (await fetch(`${API}/api/read/players`, { headers: { authorization: `Bearer ${tok}` } })).json()).rows ?? [];
  const his = rows.find((r) => r.id === kid.player_id);
  ok("his parent reads six digits or none, and of nobody else's", rows.filter((r) => r.id_number || r.id_kind).every((r) => r.id === kid.player_id) && (!his?.id_number || /^\d{6}•{7}$/.test(his.id_number)), JSON.stringify(his));
  const d = await open({ phone: true }); everything.push(d.reads);
  ok("the director signs in", await signIn(d.page, DIRECTOR));
  await go(d.page, "squad"); await tid(d.page, "squad-add").click(); await afterReads(d.page, 900);
  ok("he adds a boy, and is asked for no number", await d.page.getByLabel("Full Name").count() === 1 && await tid(d.page, "add-player-number").count() === 0 && await tid(d.page, "add-player-number-not-kept").count() === 0);
  await d.ctx.close();

  group("8. A parent types her child's number when she joins");
  const [boyOne] = await boy(NAMES[1]);
  await q(`insert into feature_grant (key, school_id, granted, note) values ('family_list_links', $1, true, 'the identity number walk')`, [SCHOOL]);
  await q(`insert into family_register (school_id, player_id, email, kind, relationship, valid_until, uploaded_by, upload_id)
           select $1, $2, $3, 'guardian', 'parent', sa_today() + 30, u.id, gen_random_uuid() from app_user u where u.email = $4`, [SCHOOL, boyOne.id, MUM, OFFICE]);
  // Her own account, made by Google's sign-in, which browser-signup walks.
  await q(`with u as (insert into app_user (email, name, role, active) values ($1, 'Walk Numbers Mum', 'none', true) returning id)
           insert into auth_identity (user_id, provider, provider_uid, email_at_link, linked_how) select u.id, 'google.com', $1, $1, 'new_account' from u`, [MUM]);
  const m = await open({ phone: true }); everything.push(m.reads);
  const M = m.page;
  await signIn(M, MUM);
  await tid(M, `join-school-${SCHOOL}`).click({ timeout: 10000 });
  await tid(M, "join-kind-parent").click();
  await tid(M, "join-child").fill(NAMES[1]);
  await tid(M, "join-relationship").selectOption("Mother");
  await tid(M, "join-born").fill(D1);
  await tid(M, "join-number-value").waitFor({ timeout: 8000 });
  ok("the form says what the number is for, and that it is not kept", /checked and not kept/.test(await inner(M, "join-number")), await inner(M, "join-number"));
  await fits(M, "the join form with a number", '[data-testid="join-form-parent"]');
  const asked = async () => (await q(`select r.state from role_request r join app_user u on u.id = r.person_id where u.email = $1`, [MUM])).length;
  await tid(M, "join-number-value").fill(N1.slice(0, 12) + ((Number(N1[12]) + 1) % 10));
  await tid(M, "join-send").click(); await afterReads(M, 900);
  ok("one digit wrong is refused in plain words", (await inner(M, "join-problem")).trim() === "One digit of the identity number looks wrong. Check it, or leave it out.", await inner(M, "join-problem"));
  ok("...nothing is sent, and what she typed is still there", (await asked()) === 0 && (await tid(M, "join-child").inputValue()) === NAMES[1]);
  if (process.env.WALK_SHOTS) await M.screenshot({ path: `${process.env.WALK_SHOTS}/parent-digit.png`, fullPage: true });
  await tid(M, "join-number-value").fill(`${N1.slice(0, 6)} ${N1.slice(6, 10)} ${N1.slice(10)}`);
  ok("putting it right takes the words away", (await tid(M, "join-problem").count()) === 0);
  await tid(M, "join-send").click();
  await tid(M, "join-linked").waitFor({ timeout: 10000 }).catch(() => {});
  ok("the right one, spaces and all, links her at once", /You're linked/.test(await inner(M, "join-linked")) && (await asked()) === 1, await M.$eval("body", (el) => el.innerText));
  const shows = async () => (await M.$eval("body", (el) => el.innerText + [...el.querySelectorAll("input")].map((i) => i.value).join(" "))).replace(/\s/g, "");
  ok("...and the number is gone from the screen", !(await shows()).includes(N1.slice(6)));
  await tid(M, "join-linked-continue").click(); await afterReads(M, 1500);
  await go(M, "family");
  await M.locator('[data-testid$="-read"][data-testid*="gate"], [data-testid^="family-open-terms-"]').first().click({ timeout: 8000 });
  await tid(M, "family-terms-text").waitFor({ timeout: 8000 });
  await tid(M, "family-terms-text").evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event("scroll")); });
  await M.locator('[data-testid="family-terms-agree"]:not([disabled])').click({ timeout: 6000 });
  await afterReads(M, 1500);
  await go(M, "family");
  await tid(M, `family-open-record-${boyOne.id}`).click({ timeout: 8000 }); await afterReads(M, 900);
  const drawn = await tid(M, "record-id").locator('[aria-hidden="true"]').innerText({ timeout: 5000 }).catch(() => "");
  ok("agreed, she reads six digits of it on his record", drawn === `${N1.slice(0, 6)}•••••••`, drawn);
  ok("...and nowhere the other seven", !(await shows()).includes(N1.slice(6)));
  if (process.env.WALK_SHOTS) await M.screenshot({ path: `${process.env.WALK_SHOTS}/parent-record.png`, fullPage: true });
  ok("her request says nothing of the number, and what was compared is in the use log",
    (await q(`select 1 from role_request r join app_user u on u.id = r.person_id where u.email = $1 and r.note like '%' || $2 || '%'`, [MUM, N1.slice(6)])).length === 0
    && (await q(`select 1 from identity_number_use where player_id = $1 and why = 'family_list' and result = 'match'`, [boyOne.id])).length === 1);
  ok("no errors on her pages", m.errors.length === 0, m.errors.join(" | "));
  await m.ctx.close();

  group("No number leaves the server");
  const sent = (await Promise.all(everything.flat())).map((r) => r.t).join("\n") + apiOut.join("") + apiErr.join("");
  const kept = [N1, N2, N3, N4, N5, PASS].filter((n) => sent.includes(n) || sent.includes(n.slice(-7)));
  ok("none in an answer, and none in the server's log", kept.length === 0, `${kept.length} found`);
  const uses = await q(`select count(*)::int as n from identity_number_use where why in ('add_player', 'profile') and at > now() - interval '30 minutes'`);
  ok("each comparison is in the use log", uses[0].n >= 8, JSON.stringify(uses));
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e.message.slice(0, 600));
} finally {
  await cleanup().catch((e) => { fail++; console.log("  ✗ cleanup:", e.message); });
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-800));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
