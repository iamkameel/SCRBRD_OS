#!/usr/bin/env node
/**
 * The phone, on the screens (lib/phoneStep.js, views/yourphone.jsx, stepHost.jsx,
 * ownerstep.jsx), with Chromium's virtual authenticator for each person's phone.
 *
 * In the order a school does it: with the step on nowhere, only "Your phone" is
 * new, and only for the roles it is for; the owner sets his up and types his
 * secret; the principal reads six digits to the owner, the physio to the
 * principal; the owner turns the platform on and is refused a school that is
 * not ready, by name. Then the days after: a locked record opened with a touch,
 * an act refused and pressed again with nothing lost, Lock now, five minutes
 * hidden, printed codes, a phone lost by a code and one ended by the confirmer.
 * And the refusals: stopped, a device with no fingerprint, face or PIN, a
 * browser that cannot ask.
 *
 * It leaves the step off and no key behind, whatever happened.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-second-step-phone.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator, openSettingsPart } from "./walk-nav.mjs";

refuseUnlessLocal("smoke-browser-second-step-phone");
const WEB_PORT = port(4501);
const API_PORT = port(8953);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const OWNER_SECRET = "walk-not-a-key";
const SHOTS = process.env.BROWSER_SECOND_STEP_SHOTS;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const LOCKED = "Locked. Touch your phone to open this.";
const PHONE = { width: 390, height: 844 }, DESK = { width: 1366, height: 900 };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  \u2717", n, d ? `\u2014 ${String(d).replace(/\s+/g, " ").slice(0, 500)}` : ""); } };
const group = (t) => console.log("\n" + t);

let said = "";
const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-second-step-phone-walk",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}`, SECOND_STEP_RP_ID: "localhost", SECOND_STEP_ORIGINS: `http://localhost:${WEB_PORT}`,
         OWNER_KEY_SECRET_HASH: createHash("sha256").update(OWNER_SECRET).digest("hex") },
  stdio: ["ignore", "pipe", "pipe"],
});
for (const s of [apiProc.stdout, apiProc.stderr]) s.on("data", (d) => { said += d; });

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
/** The step off, and no key, code or try left: a confirmation is never deleted but in a walk. */
async function clean() {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("delete from second_step_switch");
    await c.query("alter table second_step_confirmation disable trigger second_step_confirmation_kept");
    for (const t of ["second_step_confirmation", "second_step_key", "second_step_code", "second_step_challenge", "second_step_try"]) await c.query(`delete from ${t}`);
    await c.query("alter table second_step_confirmation enable trigger second_step_confirmation_kept");
    await c.query("update role_assignment set active = false where role = 'dso' and person_id = (select id from app_user where email = 'sarah@example.invalid')");
    await c.query("update auth_session set step_at = null, step_by = null where step_at is not null");
    await c.query("commit");
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}

const browser = await chromium.launch({ ...launchOptions() });
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const see = (page, id, ms = 10000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
const words = (page, id) => (id ? tid(page, id).first() : page.locator("body")).innerText({ timeout: 6000 }).catch(() => "");
const says = async (page, id, re, ms = 10000) => { await tid(page, id).filter({ hasText: re }).first().waitFor({ timeout: ms }).catch(() => {}); return re.test(await words(page, id)); };
async function press(page, id) {
  if (!(await see(page, id))) return false;
  try { await tid(page, id).first().click({ timeout: 5000 }); } catch { return false; }
  await afterReads(page, 700);
  return true;
}
const click = async (page, re) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 4000 }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
/** A page, its person's phone in it. @param {{ uv?: boolean } | null} device */
async function open(email, viewport, device = {}) {
  const ctx = await browser.newContext({ viewport });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  const phone = async ({ uv = true } = {}) => (await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: uv, isUserVerified: uv, automaticPresenceSimulation: true } })).authenticatorId;
  await cdp.send("WebAuthn.enable", { enableUI: false });
  const me = { email, ctx, page, errors, cdp, phone, authenticator: device ? await phone(device) : null };
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  await signIn(me);
  return me;
}
async function signIn({ page, email }) {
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
async function yourPhone(page) {
  await nav(page, "dashboard"); await openSettingsPart(page, "me");
  if (!(await see(page, "settings-row-phone", 6000))) return false;
  await press(page, "settings-row-phone");
  return see(page, "your-phone");
}
const state = (page) => tid(page, "your-phone").getAttribute("data-state", { timeout: 5000 }).catch(() => "");
const until = async (page, want) => { for (let i = 0; i < 40; i++) { if (await state(page) === want) return true; await page.waitForTimeout(150); } return false; };
const digitsOn = async (page) => (await see(page, "phone-digits-shown")) ? (await words(page, "phone-digits-shown")).replace(/\D/g, "") : "";
/** Text at 12px or more, targets at 44, and no sideways scroll, on what these screens draw. */
async function floors(page, id, name) {
  const bad = await tid(page, id).first().evaluate((el) => {
    const out = [];
    for (const x of el.querySelectorAll("*")) {
      const r = x.getBoundingClientRect();
      if (!r.width || x.closest(".sr-only")) continue;
      if ([...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(x).fontSize) < 12) out.push(`small ${x.textContent.slice(0, 20)}`);
      if (/^(BUTTON|INPUT|SELECT|A)$/.test(x.tagName) && r.height < 43.5) out.push(`${x.tagName} ${Math.round(r.height)}px ${x.textContent.slice(0, 20)}`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push("sideways scroll");
    // The words, not the printed codes: those are drawn at random, and one can spell "2FA".
    const said = /** @type {Element} */ (el.cloneNode(true)); said.querySelectorAll('[data-testid="phone-code"]').forEach((x) => x.remove());
    if (/passkey|credential|webauthn|2fa/i.test(said.textContent)) out.push("a technical word");
    return out;
  }).catch((e) => [e.message]);
  ok(`${name}: 12px, 44px, no sideways scroll, plain words`, !bad.length, bad.join("; "));
}
const shot = async (page, name) => { if (SHOTS) for (const [size, v] of [["390", PHONE], ["1366", DESK]]) {
  const was = page.viewportSize(); await page.setViewportSize(v); await page.waitForTimeout(250);
  await page.screenshot({ path: join(SHOTS, `${name}-${size}.png`) }); await page.setViewportSize(was); await page.waitForTimeout(150); } };
/** The digits, a code, the secret: in no address, no store, no cache of this page. */
const kept = (page, secret) => page.evaluate(async (s) => {
  const has = (t) => String(t).includes(s);
  const dbs = await indexedDB.databases();
  const rows = [];
  for (const d of dbs) await new Promise((done) => { const r = indexedDB.open(d.name); r.onerror = done; r.onsuccess = async () => { const db = r.result;
    for (const n of db.objectStoreNames) await new Promise((next) => { const g = db.transaction(n).objectStore(n).getAll(); g.onsuccess = () => { try { rows.push(JSON.stringify(g.result)); } catch { /* a key */ } next(); }; g.onerror = next; }); db.close(); done(); }; });
  const cached = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) cached.push(r.url);
  return [has(location.href), has(JSON.stringify({ ...localStorage })), has(JSON.stringify({ ...sessionStorage })), rows.some(has), cached.some((u) => u.includes("second-step"))].some(Boolean);
}, secret);
const hide = (page, ms) => page.evaluate((away) => {
  const set = (v) => { Object.defineProperty(document, "visibilityState", { value: v, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
  const now = Date.now; set("hidden"); Date.now = () => now() + away; set("visible"); Date.now = now;
}, ms);
const sql = {
  passed: async (email) => (await q(`select 1 from auth_session s join app_user u on u.id = s.user_id where u.email = $1 and s.step_at is not null`, [email])).length > 0,
  confirm: async (email) => { await q(`insert into second_step_confirmation (key_id, role, school_id) select distinct k.id, a.role, a.school_id from second_step_key k join role_assignment a on a.person_id = k.person_id and a.active
    join app_user u on u.id = k.person_id where u.email = $1 and k.ended_at is null`, [email]); await q(`update second_step_key set waiting = false, digits_hash = null where person_id = (select id from app_user where email = $1) and ended_at is null`, [email]); },
};
const MEDIC = "medical@example.invalid", HEAD = "principal@example.invalid", OFFICE = "registrar@example.invalid", OWNER = "owner@example.invalid", DIRECTOR = "sarah@example.invalid", LATE = "platform@example.invalid";

try {
  for (let i = 0; i < 80; i++) {
    try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await clean();
  const id = Object.fromEntries((await q(`select email, id from app_user`)).map((r) => [r.email, r.id]));

  group("On nowhere: one new row, and only for the roles it is for");
  for (const email of ["coach@example.invalid", "parent@example.invalid"]) {
    const o = await open(email, PHONE);
    const asked = []; o.page.on("request", (r) => { if (/second-step/.test(r.url())) asked.push(r.url()); });
    await nav(o.page, "settings"); await openSettingsPart(o.page, "me");
    ok(`${email.split("@")[0]}: nothing of it`, !(await see(o.page, "settings-row-phone", 1500)) && !/Set up your phone|Touch your phone|Phones to confirm/.test(await words(o.page, "")) && !asked.length, asked.join() || await words(o.page, ""));
    await o.ctx.close();
  }

  group("The owner sets up, and types his secret");
  const owner = await open(OWNER, DESK);
  await nav(owner.page, "platform");
  ok("before a phone, the owner's part says to set one up", await see(owner.page, "owner-step-no-phone"), await words(owner.page, "platform-home"));
  ok("Your phone is in Settings", await yourPhone(owner.page));
  ok("no notice on Home while it is on nowhere", (await tid(owner.page, "step-notice").count()) === 0);
  await floors(owner.page, "your-phone", "set up");
  await shot(owner.page, "1-set-up");
  await press(owner.page, "phone-set-up");
  const od = await digitsOn(owner.page);
  ok("six digits are shown", od.length === 6, await words(owner.page, "your-phone"));
  await nav(owner.page, "platform");
  ok("his secret is asked for", await see(owner.page, "owner-secret"), await words(owner.page, "platform-home"));
  await tid(owner.page, "owner-secret-box").fill("walk-wrong"); await press(owner.page, "owner-secret-go");
  ok("a wrong one is refused in words, and dropped", await says(owner.page, "owner-secret-said", /not the secret/) && (await tid(owner.page, "owner-secret-box").inputValue()) === "", await words(owner.page, "owner-secret-said"));
  await shot(owner.page, "2-owner-secret");
  await tid(owner.page, "owner-secret-box").fill(OWNER_SECRET); await press(owner.page, "owner-secret-go");
  ok("the right one confirms it, and turning on is offered", await see(owner.page, "turn-on"), await words(owner.page, "platform-home"));
  ok("the secret is kept nowhere", !(await kept(owner.page, OWNER_SECRET)));

  group("The principal, by six digits on a call");
  const head = await open(HEAD, PHONE);
  await yourPhone(head.page);
  await head.page.evaluate(() => { const real = navigator.credentials.create.bind(navigator.credentials); let n = 0;
    navigator.credentials.create = (o) => (n++ ? real(o) : Promise.reject(new DOMException("The operation either timed out or was not allowed. See: https://www.w3.org", "NotAllowedError"))); });
  await press(head.page, "phone-set-up");
  ok("stopped: said plainly, and never the browser's words", await says(head.page, "phone-said", /You stopped before it finished/) && !/w3\.org|allowed/i.test(await words(head.page, "phone-said")), await words(head.page, "phone-said"));
  ok("...with focus still on the button", await head.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "phone-set-up");
  await press(head.page, "phone-set-up");
  const hd = await digitsOn(head.page);
  ok("shown in two threes", hd.length === 6 && /^\d{3} \d{3}$/.test((await words(head.page, "phone-digits-shown")).trim()));
  ok("read out one by one", (await tid(head.page, "phone-digits-spoken").textContent()) === [...hd].join(", "));
  ok("who confirms is said by role", /SCRBRD's owner|principal/.test(await words(head.page, "phone-who")), await words(head.page, "phone-who"));
  await floors(head.page, "your-phone", "waiting"); await shot(head.page, "3-digits");
  ok("the digits are kept nowhere", !(await kept(head.page, hd)));
  await yourPhone(owner.page);
  const row = owner.page.locator(`[data-testid="phone-row"][data-person="${id[HEAD]}"]`);
  await row.waitFor({ timeout: 8000 }).catch(() => {});
  ok("the owner sees the person, role, school and when", /Principal/.test(await row.innerText().catch(() => "")) && /Phone set up/.test(await row.innerText().catch(() => "")), await words(owner.page, "phones-waiting"));
  await floors(owner.page, "phones-waiting", "phones to confirm"); await shot(owner.page, "4-to-confirm");
  const type = async (who, r, d) => { await r.locator('[data-testid="phone-row-digits"]').fill(d); await r.locator('[data-testid="phone-row-confirm"]').click(); await afterReads(who.page, 700); };
  const wrong = String((Number(hd) + 1) % 1_000_000).padStart(6, "0");
  await type(owner, row, wrong);
  ok("he is asked for his own phone first", await see(owner.page, "phone-row-first-ask"), await row.innerText().catch(() => ""));
  await press(owner.page, "phone-row-first-ask");
  await type(owner, row, wrong);
  ok("wrong digits: refused, with the tries left", await says(owner.page, "phone-row-said", /4 tries left/), await words(owner.page, "phone-row-said"));
  await type(owner, row, `${hd.slice(0, 3)} ${hd.slice(3)}`);
  ok("the right ones confirm", await says(owner.page, "phones-done", /is confirmed/), await words(owner.page, "phones-waiting"));
  if (await state(head.page) !== "confirmed") await press(head.page, "phone-check");
  ok("the principal's page says so, and the digits are gone", await until(head.page, "confirmed") && (await tid(head.page, "phone-digits").count()) === 0);

  group("The physio, by the principal; a new number after the first");
  const medic = await open(MEDIC, PHONE);
  await yourPhone(medic.page); await press(medic.page, "phone-set-up");
  const first = await digitsOn(medic.page);
  await press(medic.page, "phone-new-digits");
  // The touch and two answers from the server: as long as they take, not a fixed wait.
  let second = first;
  for (let i = 0; i < 50 && (second === first || second.length !== 6); i++) { await medic.page.waitForTimeout(200); second = await digitsOn(medic.page); }
  ok("Show new digits: one press, one touch, a new number", second.length === 6 && second !== first, `${first} ${second} ${await words(medic.page, "phone-said")}`);
  ok("the medic confirms nobody", (await tid(medic.page, "phones-waiting").count()) === 0);
  await press(head.page, "phones-again");
  const mrow = head.page.locator(`[data-testid="phone-row"][data-person="${id[MEDIC]}"]`);
  await type(head, mrow, second); await press(head.page, "phone-row-first-ask"); await type(head, mrow, second);
  ok("confirmed", await says(head.page, "phones-done", /is confirmed/), await words(head.page, "phones-waiting"));

  group("One phone, two roles: a director of sport who is a safeguarding officer");
  await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'dso', $2)`, [id[DIRECTOR], HIL]);
  const both = await open(DIRECTOR, PHONE), bp = both.page;
  const line = (r) => bp.locator(`[data-testid="phone-role"][data-role="${r}"]`).first().innerText({ timeout: 6000 }).catch(() => "");
  const rowOf = (who, name) => who.page.locator(`[data-testid="phone-row"][data-person="${id[DIRECTOR]}"]`, { hasText: name });
  await yourPhone(bp); await see(bp, "phone-roles");
  ok("before a phone, each role says whose call it is", /principal/.test(await line("directorofsport")) && /SCRBRD's owner/.test(await line("dso")), await words(bp, "your-phone"));
  await press(bp, "phone-set-up");
  const d1 = await digitsOn(bp);
  ok("one line for each role, with its school", (await tid(bp, "phone-role").count()) === 2 && /Hilton/.test(await line("dso")) && /ring you/.test(await line("directorofsport")), await words(bp, "your-phone"));
  await floors(bp, "your-phone", "two roles waiting"); await shot(bp, "4b-two-roles");
  await yourPhone(owner.page); await press(owner.page, "phones-again");
  const mine = rowOf(owner, "Safeguarding");
  ok("the owner's row says he confirms the first officer only", /first safeguarding officer only/.test(await mine.innerText({ timeout: 6000 }).catch(() => "")), await words(owner.page, "phones-waiting"));
  ok("...and the director's other role is not his", (await owner.page.locator(`[data-testid="phone-row"][data-person="${id[DIRECTOR]}"]`).count()) === 1);
  await press(head.page, "phones-again");
  await type(head, rowOf(head, "Director"), d1);
  if (await tid(head.page, "phone-row-first-ask").count()) { await press(head.page, "phone-row-first-ask"); await type(head, rowOf(head, "Director"), d1); }
  ok("the principal confirms the first role", await says(head.page, "phones-done", /is confirmed/), await words(head.page, "phones-waiting"));
  await tid(bp, "phone-digits").waitFor({ state: "detached", timeout: 12000 }).catch(() => {});
  ok("her screen hears it by itself: the used number goes, one role is confirmed and one waits", (await tid(bp, "phone-digits").count()) === 0 && /Confirmed\./.test(await line("directorofsport")) && /SCRBRD's owner/.test(await line("dso")), await words(bp, "your-phone"));
  await press(owner.page, "phones-again");
  ok("...and the owner's row says there is no number yet", /no numbers to read out/.test(await rowOf(owner, "Safeguarding").innerText({ timeout: 6000 }).catch(() => "")), await words(owner.page, "phones-waiting"));
  await press(bp, "phone-new-digits"); await bp.waitForTimeout(800);
  const d2 = await digitsOn(bp);
  ok("new digits on a phone already confirmed", d2.length === 6 && d2 !== d1, await words(bp, "your-phone"));
  await floors(bp, "your-phone", "one role waiting"); await shot(bp, "4c-second-role");
  await press(owner.page, "phones-again");
  await type(owner, rowOf(owner, "Safeguarding"), d2);
  if (await tid(owner.page, "phone-row-first-ask").count()) { await press(owner.page, "phone-row-first-ask"); await type(owner, rowOf(owner, "Safeguarding"), d2); }
  ok("the owner confirms the second", await says(owner.page, "phones-done", /is confirmed/), await words(owner.page, "phones-waiting"));
  await tid(bp, "phone-digits").waitFor({ state: "detached", timeout: 12000 }).catch(() => {});
  ok("both confirmed, one phone", /set up and confirmed/.test(await words(bp, "phone-mine")) && (await q("select 1 from second_step_confirmation c join second_step_key k on k.id = c.key_id where k.person_id = $1 and k.ended_at is null and c.ended_at is null", [id[DIRECTOR]])).length === 2, await words(bp, "your-phone"));
  await both.ctx.close();
  await q(`update role_assignment set active = false where person_id = $1 and role = 'dso'`, [id[DIRECTOR]]);

  group("The only owner, and somebody he may not confirm");
  await q("insert into login_code (user_id, code_hash, expires_at, issued_by) values ($1, 'walk-phone-late', now(), $2)", [id[LATE], id[OWNER]]);
  await q("insert into second_step_key (person_id, credential_id, public_key, waiting) values ($1, 'walk-phone-late', decode(repeat('00', 40), 'hex'), true)", [id[LATE]]);
  await press(owner.page, "phones-again");
  ok("he is shown why, and no box to type in", /sign-in code in the last 30 days/.test(await words(owner.page, "phone-row-ruled-out")) && (await tid(owner.page, "phone-row-ruled-out").locator("input").count()) === 0, await words(owner.page, "phones-waiting"));
  await floors(owner.page, "phones-waiting", "ruled out"); await shot(owner.page, "4d-ruled-out");
  await q("delete from login_code where code_hash = 'walk-phone-late'"); await q("delete from second_step_key where credential_id = 'walk-phone-late'");

  group("Turning it on");
  await nav(owner.page, "platform"); await see(owner.page, "turn-on");
  ok("it says there is no off button", await says(owner.page, "turn-on-no-off", /no off button/));
  ok("nothing can be turned on before it is looked at", (await tid(owner.page, "turn-on-go").count()) === 0);
  await press(owner.page, "turn-on-look");
  ok("a look says who would be locked out, and turns nothing on", await see(owner.page, "turn-on-ready") && !(await q("select 1 from second_step_switch")).length, await words(owner.page, "turn-on"));
  await tid(owner.page, "turn-on-name").fill("scrbrd"); await press(owner.page, "turn-on-go");
  ok("a name not typed exactly turns nothing on", await says(owner.page, "turn-on-said", /exactly/) && !(await q("select 1 from second_step_switch")).length);
  await tid(owner.page, "turn-on-name").fill("SCRBRD platform"); await press(owner.page, "turn-on-go");
  ok("the platform is on", await says(owner.page, "turn-on-done", /on for the platform/) && (await q("select 1 from second_step_switch where school_id is null")).length === 1, await words(owner.page, "turn-on"));
  ok("then a school is offered", await see(owner.page, "turn-on-school"));
  const [{ name: SCHOOL }] = await q("select name from school where id = $1", [HIL]);
  await tid(owner.page, "turn-on-school").selectOption(HIL); await press(owner.page, "turn-on-look");
  ok("a school that is not ready is refused, with no way to press on", (await tid(owner.page, "turn-on-go").count()) === 0);
  ok("...and says why", await says(owner.page, "turn-on-said", /Nothing was turned on.*two safeguarding officers/) && !(await q("select 1 from second_step_switch where school_id = $1", [HIL])).length, await words(owner.page, "turn-on"));
  const [{ name: OFFICER }] = await q("select name from app_user where email = 'dso@example.invalid'");
  ok("...and who is missing is named", (await words(owner.page, "turn-on-missing")).includes(OFFICER), await words(owner.page, "turn-on-missing"));
  await floors(owner.page, "platform-part-second-step", "turning on");
  await tid(owner.page, "platform-part-second-step").scrollIntoViewIfNeeded(); await shot(owner.page, "5-turn-on");

  group("On at the school: the notice, and a locked record opened with a touch");
  await q("insert into second_step_switch (school_id) values ($1)", [HIL]);
  const office = await open(OFFICE, DESK);
  ok("the office, with no phone, has one notice on Home", await see(office.page, "step-notice"));
  await shot(office.page, "6-notice");
  await press(office.page, "step-notice-open");
  ok("...which opens Your phone", await see(office.page, "your-phone"));
  await press(office.page, "phone-set-up"); ok("the office sets up", (await digitsOn(office.page)).length === 6, await words(office.page, "phone-said"));
  await sql.confirm(OFFICE);
  await q("update auth_session set step_at = null, step_by = null");
  const m = medic.page;
  await nav(m, "injuries");
  ok("locked, with the button and the code beside it", (await words(m, "injuries-covered-sentence")) === LOCKED && await see(m, "injuries-covered-ask") && await see(m, "injuries-covered-use-code"), await words(m, ""));
  await floors(m, "injuries-covered", "the covered face"); await shot(m, "7-covered");
  await medic.cdp.send("WebAuthn.setUserVerified", { authenticatorId: medic.authenticator, isUserVerified: false });
  await press(m, "injuries-covered-ask"); await see(m, "injuries-covered-said", 15000);
  ok("no fingerprint, face or PIN: refused in words, and still locked", /^[A-Z].*\.$/.test(await words(m, "injuries-covered-said")) && !/Error|w3|not allowed/.test(await words(m, "injuries-covered-said")) && !(await sql.passed(MEDIC)), await words(m, "injuries-covered-said"));
  await medic.cdp.send("WebAuthn.setUserVerified", { authenticatorId: medic.authenticator, isUserVerified: true });
  await press(m, "injuries-covered-ask");
  await tid(m, "injuries-covered").first().waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  ok("touched: it opens, on the same screen", (await tid(m, "injuries-covered").count()) === 0 && await sql.passed(MEDIC), await words(m, "injuries-covered"));
  ok("...with focus kept in the page", await m.evaluate(() => document.activeElement !== document.body));

  group("Lock now, and five minutes hidden");
  await press(m, "header-account");
  ok("the account menu has it, with the minutes in words", /about 1[45] minutes left/.test(await words(m, "lock-now")), await words(m, "lock-now"));
  await shot(m, "8-lock-now");
  if (!(await see(m, "lock-now", 1000))) await press(m, "header-account");
  await press(m, "lock-now");
  ok("locked on the server, and on the page", !(await sql.passed(MEDIC)) && await see(m, "injuries-covered"), await words(m, ""));
  await press(m, "header-account"); ok("...and gone from the menu", (await tid(m, "lock-now").count()) === 0); await m.keyboard.press("Escape");
  await press(m, "injuries-covered-ask"); await tid(m, "injuries-covered").first().waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  await press(m, "record-injury-open"); await see(m, "record-injury-form"); await tid(m, "record-type").fill("Invented walk strain");
  await hide(m, 290_000); await m.waitForTimeout(500);
  ok("nearly five minutes away changes nothing", await sql.passed(MEDIC) && (await tid(m, "step-away").count()) === 0);
  await hide(m, 301_000); await see(m, "step-away"); await m.waitForTimeout(500);
  ok("five minutes: locked on the server, and nothing of the page to be read", /hidden for five minutes/.test(await words(m, "step-away")) && !(await sql.passed(MEDIC)) && !(await tid(m, "record-type").isVisible()), await words(m, ""));
  await floors(m, "step-away", "the page that came back"); await shot(m, "9-away");
  await press(m, "step-away-ask"); await tid(m, "step-away").waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  ok("touched: back where it was, with what was typed", (await tid(m, "record-type").inputValue().catch(() => "")) === "Invented walk strain");

  group("An act the step refuses");
  const [{ id: REQUEST }] = await q(`insert into role_request (person_id, role, school_id) values ($1, 'coach', $2) returning id`, [id["mate@example.invalid"], HIL]);
  const o = office.page;
  await nav(o, "management"); await press(o, "requests-covered-ask");
  ok("the requests open", await see(o, `request-row-${REQUEST}`), await words(o, ""));
  ok("the rail has Lock now", await see(o, "lock-now"));
  await q("update auth_session set step_at = null, step_by = null");
  await press(o, `request-decline-${REQUEST}`);
  ok("refused, the phone is offered beside it", await see(o, "step-act-ask"), await words(o, ""));
  await floors(o, "step-act", "the refused act"); await shot(o, "10-act");
  await press(o, "step-act-ask"); await tid(o, "step-act").waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  ok("touched: the row is still there, and nothing was sent for her", (await tid(o, `request-row-${REQUEST}`).count()) === 1 && (await q(`select state from role_request where id = $1`, [REQUEST]))[0].state === "pending");
  await press(o, `request-decline-${REQUEST}`); await o.waitForTimeout(500);
  ok("pressed again, it is done", (await q(`select state from role_request where id = $1`, [REQUEST]))[0].state !== "pending", await words(o, `request-row-${REQUEST}`));

  ok("...and the rail counted its minutes only while they were true", (await words(o, "lock-now")).includes("minutes left"));

  group("An officer at a locked screen is given the union's number");
  // The one union of the province, made for this walk where there is none.
  const [was] = await q("select u.id, u.safeguarding_phone as phone from school u join school s on s.id = $1 and lower(btrim(s.province)) = lower(btrim(u.province)) where u.kind = 'union' and u.archived_at is null", [HIL]);
  if (was) await q("update school set safeguarding_phone = '031 555 0100' where id = $1", [was.id]);
  else await q("insert into school (code, name, kind, province, safeguarding_phone) select 'WALKUN', 'Walk Union', 'union', province, '031 555 0100' from school where id = $1", [HIL]);
  try {
    const post = async (path, body, token) => (await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();
    const { token } = await post("/api/auth/dev-login", { email: "parent@example.invalid", deviceId: "device-second-step-phone" });
    const raised = await post("/api/safeguarding/concerns", { schoolId: HIL, aboutKind: "child", nature: ["other"], certainty: "suspicion", howLearned: "told",
      subjectPlayerId: "aaaaaaaa-0000-0000-0000-000000000005", account: "An invented concern, raised for this walk alone, long enough to be taken." }, token);
    ok("something waits behind it", !!raised.reference, JSON.stringify(raised));
    const dso = await open("dso@example.invalid", PHONE, null);
    await nav(dso.page, "safeguarding"); await see(dso.page, "sg-inbox-covered");
    ok("there, to tap", await says(dso.page, "sg-inbox-covered", /ring .* on 031 555 0100/), await words(dso.page, "sg-inbox-covered"));
    await floors(dso.page, "sg-inbox-covered", "the officer's covered face"); await shot(dso.page, "13-union");
    await dso.ctx.close();
  } finally {
    if (was) await q("update school set safeguarding_phone = $2 where id = $1", [was.id, was.phone]);
    else await q("delete from school where code = 'WALKUN'");
  }

  group("Printed codes");
  await yourPhone(m); await until(m, "confirmed"); await press(m, "phone-print"); await see(m, "phone-codes-sheet");
  const codes = (await tid(m, "phone-code").allInnerTexts()).map((c) => c.trim());
  ok("eight, with where to keep them", codes.length === 8 && /not in the office safe/.test(await words(m, "phone-codes-sheet")), codes.length);
  await floors(m, "phone-codes-sheet", "the codes"); if (SHOTS) { await m.emulateMedia({ media: "print" }); await m.screenshot({ path: join(SHOTS, "11-codes-print.png") }); await m.emulateMedia({ media: null }); }
  ok("on paper, the codes and not the buttons", await m.emulateMedia({ media: "print" }).then(async () => { const r = await tid(m, "phone-code").first().isVisible() && !(await tid(m, "phone-codes-print").isVisible()); await m.emulateMedia({ media: null }); return r; }));
  ok("kept nowhere", !(await kept(m, codes[0])));
  await press(m, "phone-codes-done");
  ok("shown once", !(await words(m, "")).includes(codes[0]));
  await press(m, "header-account"); await press(m, "lock-now");
  await nav(m, "injuries"); await press(m, "injuries-covered-use-code"); await tid(m, "injuries-covered-code-box").fill("0000-0000-0000"); await press(m, "injuries-covered-code-go");
  ok("a wrong code is refused in words, and dropped", await says(m, "injuries-covered-code-said", /not right/) && (await tid(m, "injuries-covered-code-box").inputValue()) === "");
  await tid(m, "injuries-covered-code-box").fill(codes[0].toLowerCase()); await press(m, "injuries-covered-code-go");
  await tid(m, "injuries-covered").first().waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  ok("a printed one opens it", (await tid(m, "injuries-covered").count()) === 0 && await sql.passed(MEDIC));

  group("A lost phone: by a code, and by the confirmer");
  await yourPhone(m); await until(m, "confirmed"); await press(m, "phone-at-home");
  ok("at home: the phone stays", /stays set up/.test(await words(m, "phone-without")));
  await press(m, "phone-lost");
  ok("lost: says what it ends, and when not to", /signs you out everywhere, the scoring pad too, so do not do it during play/.test(await words(m, "phone-without")), await words(m, "phone-without"));
  await floors(m, "phone-without", "without the phone"); await shot(m, "12-lost");
  await tid(m, "phone-lost-code-box").fill(codes[1]); await press(m, "phone-lost-code-go");
  ok("the phone is switched off", await see(m, "phone-gone") && !(await q(`select 1 from second_step_key where person_id = $1 and ended_at is null`, [id[MEDIC]])).length, await words(m, "your-phone"));
  await press(m, "phone-gone-signin"); await m.waitForTimeout(800);
  await signIn(medic);
  ok("signed in again, with nothing set up", await yourPhone(m) && await until(m, "none"), await words(m, ""));
  await medic.cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: medic.authenticator });
  const bare = await medic.phone({ uv: false });
  await press(m, "phone-set-up"); await see(m, "phone-said", 15000);
  ok("a device with no fingerprint, face or PIN is refused in words", /^[A-Z].*\.$/.test(await words(m, "phone-said")) && !/Error|w3/.test(await words(m, "phone-said")) && await state(m) === "none", await words(m, "phone-said"));
  await medic.cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: bare });
  medic.authenticator = await medic.phone();
  await press(m, "phone-set-up"); ok("a new phone", (await digitsOn(m)).length === 6, await words(m, "phone-said"));
  await sql.confirm(MEDIC);
  const h = head.page;
  await yourPhone(h); await press(h, "lost-for-open"); await see(h, "lost-for-who");
  await press(h, "lost-for-end"); ok("nobody chosen, nothing ended", await says(h, "lost-for-said", /Choose/));
  if (!(await tid(h, "lost-for-who").locator(`option[value="${id[MEDIC]}"]`).count())) {
    await tid(h, "lost-for-who").selectOption({ index: 1 }); await press(h, "lost-for-end"); await press(h, "lost-for-first-ask"); await h.waitForTimeout(1500);
  }
  await tid(h, "lost-for-who").selectOption(id[MEDIC]).catch(() => {}); await press(h, "lost-for-end");
  if (await see(h, "lost-for-first-ask", 1500)) { await press(h, "lost-for-first-ask"); await h.waitForTimeout(800); await tid(h, "lost-for-who").selectOption(id[MEDIC]).catch(() => {}); await press(h, "lost-for-end"); }
  ok("the principal ends it for her", await says(h, "lost-for-done", /switched off/) && !(await q(`select 1 from second_step_key where person_id = $1 and ended_at is null`, [id[MEDIC]])).length, await words(h, "lost-for"));

  group("A browser that cannot ask, and nothing left in a log");
  await h.evaluate(() => { delete window.PublicKeyCredential; });
  await press(h, "phone-print");
  await q("update auth_session set step_at = null, step_by = null");
  await press(h, "phone-codes-done"); await press(h, "phone-print");
  ok("said in one sentence", await says(h, "phone-said", /This browser can't ask your phone/), await words(h, "your-phone"));
  ok("no digits, code or secret in the server's log", ![od, hd, second, codes[0], codes[1], OWNER_SECRET].some((x) => said.includes(x)));
  for (const p of [owner, head, medic, office]) ok(`${p.email.split("@")[0]}: no page error`, !p.errors.length, p.errors[0]);
} catch (/** @type {any} */ e) {
  ok(`the walk threw: ${e.message?.slice(0, 300)}`, false);
} finally {
  await clean().catch((e) => ok(`the clean-up failed: ${e.message}`, false));
  await q(`delete from role_request where person_id = (select id from app_user where email = 'mate@example.invalid')`).catch(() => {});
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill("SIGTERM");
  await pool.end();
}
console.log(`\n${"\u2500".repeat(52)}\nBROWSER SECOND STEP PHONE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
