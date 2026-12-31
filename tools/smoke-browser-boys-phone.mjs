#!/usr/bin/env node
/**
 * A boy with no email, on two phones at 390 (db/264, docs/design/BOY_NO_EMAIL.md, slice 1): his mother's, already on
 * SCRBRD, and his own, which has nothing on it. Every person is invented.
 *
 *   1. HER FAMILY PAGE offers him his own sign-in; an email of his own sends him to Google; none shows a code.
 *   2. HIS PHONE'S CAMERA opens it: his first name, one button, and two words. An ended or a used code says so.
 *   3. SHE TYPES HIS TWO WORDS and a PIN twice: other words and an easy PIN are refused in words. Nothing opens.
 *   4. HE TYPES HIS PIN and reads whom he shows his words to next.
 *   5. THE OFFICE reads "Phone and PIN, no email" and which boy it is for, sees his phone, and says yes. His page opens.
 *   6. FIVE WRONG PINS lock his phone, his parents are told at three, and she chooses a new one with him.
 *   6b. THE OFFICE LETS HIM CHOOSE a new PIN (db/265), with him there; both parents are told; he chooses it on his own phone.
 *   7a. SHE ADDS A PHONE for him, with nobody at the school: his PIN as it is, then a new one; never a third.
 *   7c. HER LINK IS PAUSED: the phones she added open nothing until his father, or the office with him there, says they are his.
 *   7d. Two at once: two yeses add one phone, and two new PINs are one.
 *   7. SHE REMOVES the phone, and it opens nothing. THE OTHER ORDER: the school first, then her yes opens it.
 *   8. While phones can't stay signed in (db/220 off), she is told, and nothing is made.
 *   9. With no parent on SCRBRD to tell, the PIN he chose waits for a second person at the school.
 *   10. FROM THE SIDE'S POSTER, on its day and no other: his name and date of birth, two words, his coach, and that evening his
 *       mother's card asks for the words and his PIN together.
 *   11. HIS COACH says yes to a phone his mother set up, by its two words. He was told that it waits.
 *   12. ONE BUTTON for his own sign-in on his panel, and "Yes, Google" records her yes.
 *   13. WITH NO PARENT ON SCRBRD: the poster, the office with him there, his first PIN on his own phone, the signed form, and
 *       nothing opens until a second person has said yes.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-boys-phone.mjs      BOYS_PHONE_SHOTS=<dir> for pictures
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { boyAction, destLocator } from "./walk-nav.mjs";
import { qrMatrix, qrPath } from "../apps/web/src/lib/qr.js";
import { WORDS } from "../apps/web/src/lib/twoWords.js";

refuseUnlessLocal("smoke-browser-boys-phone");
const HIL = "11111111-1111-1111-1111-111111111111", SIDE = "U14D", RUN = Date.now().toString(36);
const WEB_PORT = port(4517), API_PORT = port(8977), API = `http://127.0.0.1:${API_PORT}`, WEB = `http://localhost:${WEB_PORT}`;
const SHOTS = process.env.BOYS_PHONE_SHOTS;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d === "" ? "" : `— ${String(d).replace(/\s+/g, " ").slice(0, 500)}`); } };
const group = (t) => console.log("\n" + t);

let said = "";
const srv = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
  SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: WEB, PUBLIC_TRUST_PROXY_HOPS: "0" }, stdio: ["ignore", "pipe", "pipe"] });
for (const s of [srv.stdout, srv.stderr]) s.on("data", (d) => { said += d; });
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

const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const see = (page, id, ms = 12000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
const read = (page, id) => tid(page, id).first().innerText().then((s) => s.replace(/\s+/g, " ").trim(), () => "");
const until = async (fn, ms = 12000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await fn().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return !!(await fn().catch(() => false)); };
const says = (page, id, words, ms) => until(async () => (await read(page, id)).includes(words), ms);
const tap = async (page, id) => { try { await tid(page, id).first().click({ timeout: 8000 }); return true; } catch { return false; } };
const text = (page) => page.$eval("body", (el) => el.innerText).catch(() => "");
/** Nothing read under 12px, nothing tapped under 44px, no sideways scroll, inside `region`. */
const floors = (page, region) => page.evaluate((region) => {
  const small = [], tiny = [], root = document.querySelector(region);
  if (!root) return ["no such region " + region];
  for (const n of [root, ...root.querySelectorAll("*")]) {
    if (n.closest("svg")) continue;
    const cs = getComputedStyle(n), own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (own && cs.display !== "none" && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
    if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
      const r = n.getBoundingClientRect(); if (r.height && r.height < 43.5) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
    }
  }
  return [...small, ...tiny, ...(document.documentElement.scrollWidth > window.innerWidth + 1 ? ["sideways"] : [])];
}, region);
const errors = [];
/** 390 in both themes and 320 in the light, and the floors on each. */
async function look(page, region, name) {
  const was = page.viewportSize();
  for (const [tag, width, height, colorScheme] of [["390-dark", 390, 844, "dark"], ["390-light", 390, 844, "light"], ["320-light", 320, 640, "light"]]) {
    await page.setViewportSize({ width, height }); await page.emulateMedia({ colorScheme }); await page.waitForTimeout(350);
    const f = await floors(page, region);
    ok(`${name}, ${tag}: 12px, 44px, no sideways scroll`, f.length === 0, f.join(" | "));
    if (SHOTS) await (/own-signin|signin-|office-phone|boys-to-confirm|asks-mine/.test(region) ? page.locator(region).first() : page).screenshot({ path: join(SHOTS, `${name}-${tag}.png`), fullPage: !region.includes("his-phone") });
  }
  await page.setViewportSize(was); await page.emulateMedia({ colorScheme: null });
}
async function phone(path, { desk = false, dark = false } = {}) {
  const ctx = await browser.newContext({ colorScheme: dark ? "dark" : "light", reducedMotion: "reduce", ...(desk ? { viewport: { width: 1366, height: 900 } } : { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }) });
  await offline(ctx);
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  await page.goto(WEB + path, { waitUntil: "networkidle" });
  return { ctx, page };
}
async function signIn(page, email) {
  await page.getByRole("button", { name: /Get Started|Log In/ }).first().click({ timeout: 4000 }).catch(() => {});
  await page.waitForSelector("#login-email", { timeout: 8000 });
  await page.locator("#login-email").fill(email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  await afterReads(page, 2500);
  return see(page, "os-main");
}
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
const mail = (k) => `walk.boysphone.${k}.${RUN}@example.invalid`;

try {
  await until(async () => (await fetch(`${API}/api/health`).then((r) => r.json())).db === "ok", 20000);
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  const boys = {};
  for (const [k, first, no] of [["a", "Sipho", 191], ["b", "Thabo", 192], ["c", "Lwazi", 193], ["d", "Andile", 194], ["e", "Bandile", 195], ["f", "Unathi", 196]])
    [boys[k]] = await q(`insert into player (school_id, team_code, full_name, surname, known_as, squad_no, playing_role, born)
      values ($1, $2, $3, 'Phoneboy', $4, $5, 'batter', (sa_today() - make_interval(years => 13, days => $6))::date) returning id, full_name, to_char(born, 'DDMM') as easy, born::text as born`, [HIL, SIDE, `${first} Phoneboy`, first, no, 40 + (Date.now() % 280)]);
  const [office] = await q("select id from app_user where email = 'registrar@example.invalid'");
  for (const k of ["mum", "dad"]) {
    const [u] = await q("insert into app_user (school_id, email, name, role) values ($1, $2, $3, 'guardian') returning id", [HIL, mail(k), k === "mum" ? "Nomsa Phoneboy" : "Vusi Phoneboy"]);
    const [r] = await q("insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, sa_today() - 30) returning id", [u.id, HIL]);
    for (const b of Object.values(boys)) if (b !== boys.f) await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
      values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [r.id, b.id, office.id]);
  }
  await q("delete from stay_switch");
  const panel = async (page, b) => { await tid(page, `family-open-signin-${b.id}`).click(); return see(page, `boys-phone-${b.id}`); };
  const told = async (k, like) => Number((await q("select count(*) n from notification n join app_user u on u.id = n.recipient_id where u.email = $1 and n.title ilike $2", [mail(k), like]))[0].n);

  const her = await phone("/app", { dark: true }), H = her.page;
  ok("his mother signs in and opens Family", await signIn(H, mail("mum")) && await go(H, "family") && await see(H, `family-open-signin-${boys.a.id}`), await text(H));

  /** Her page read again; signed in again where the reload asks (she is not on a kept phone until the switch is on). */
  const herAgain = async () => { await H.reload({ waitUntil: "networkidle" }); if (!(await see(H, "os-main", 5000))) await signIn(H, mail("mum")); await go(H, "family"); };

  group("8. Before phones can stay signed in, she is told, and nothing is made");
  ok("no button, and a sentence that says so", await panel(H, boys.a) && await see(H, "boys-phone-no") && /not switched on yet/.test(await read(H, "boys-phone-no")) && (await tid(H, "boys-phone-give").count()) === 0, await text(H));
  await q("insert into stay_switch default values");
  await herAgain();

  group("1. Her Family page gives him his own sign-in");
  ok("his panel says it by his name", await panel(H, boys.a) && (await read(H, "boys-phone-give")) === "Give Sipho his own sign-in", await text(H));
  await look(H, `[data-testid="own-signin-${boys.a.id}"]`, "P0-family-panel");
  ok("one question first", await tap(H, "boys-phone-give") && (await read(H, "his-phone-title")) === "Does Sipho have an email address of his own?", await text(H));
  await look(H, '[data-testid="his-phone"]', "P1-has-he-an-email");
  ok("he has: he signs in himself, and nothing is made", await tap(H, "his-phone-google") && /signs in with Google/.test(await read(H, "his-phone-google-how")));
  await H.goBack(); await H.waitForTimeout(400);
  ok("Back goes to the question", /email address/.test(await read(H, "his-phone-title")), await text(H));
  ok("he has none: a code, with ten minutes on it", await tap(H, "his-phone-no-email") && await see(H, "his-phone-qr") && /^(10:00|9:5\d)/.test(await read(H, "his-phone-left")), await read(H, "his-phone-left"));
  const url = await tid(H, "his-phone-qr").getAttribute("data-url");
  ok("the code drawn is his phone's address, with the code after the #", (await tid(H, "his-phone-qr").locator("path").first().getAttribute("d")) === qrPath(qrMatrix(url)).d && url.startsWith(`${WEB}/phone#`), url);
  ok("and it says nothing about him", !/sipho|phoneboy/i.test(url) && !url.includes(boys.a.id));
  await look(H, '[data-testid="his-phone"]', "P2-point-his-camera");

  group("2. His phone's camera opens it");
  const his = await phone(new URL(url).pathname + new URL(url).hash), B = his.page;
  ok("his first name and one button, and nothing else of his", await see(B, "phone-start-go") && (await read(B, "phone-start-title")) === "Set up SCRBRD on this phone for Sipho?" && !/Phoneboy|Hilton/.test(await text(B)), await text(B));
  await look(B, '[data-testid="phone-start"]', "H1-set-up-this-phone");
  ok("Start: two words, for his mum or dad", await tap(B, "phone-start-go") && await see(B, "pupil-words-two", 20000) && (await read(B, "pupil-state")).includes("Show these two words to your mum or dad") && (await text(B)).includes("Don't send them to anybody."), await text(B));
  const words = (await read(B, "pupil-words-two")).toLowerCase();
  await look(B, '[data-testid="pupil-basic"]', "H2-two-words");
  ok("the code is gone from the address bar", !B.url().includes("#"), B.url());
  ok("no Google, no email, no way out that would lose his place", !/Google|@|invalid/.test(await text(B)) && (await tid(B, "no-school-sign-out").count()) === 0, await text(B));
  const second = await phone(new URL(url).pathname + new URL(url).hash);
  ok("the same code on another phone is over", await see(second.page, "phone-start-no") || (await tap(second.page, "phone-start-go") && await see(second.page, "phone-start-problem")), await text(second.page));
  ok("...in words", /has been used|has ended/.test(await text(second.page)), await text(second.page));
  await second.ctx.close();
  const junk = await phone(`/phone#${"A".repeat(91)}`);
  ok("a code that is not one says it has ended", await see(junk.page, "phone-start-no") && /That code has ended\. Ask your parent to show it again\./.test(await read(junk.page, "phone-start-no")), await text(junk.page));
  await look(junk.page, '[data-testid="phone-start"]', "H1-code-ended");
  await junk.ctx.close();

  group("3. She types his two words and chooses his PIN");
  ok("her page goes on by itself", await until(async () => /What two words does his phone show/.test(await read(H, "his-phone-title"))) && await see(H, "his-words") && /Read them off his phone yourself\. Never take them by message\./.test(await text(H)), await text(H));
  await look(H, '[data-testid="his-phone"]', "P3-his-words-and-pin");
  const answer = async (page, w, a, b = a) => { await tid(page, "his-words").fill(w); await tid(page, "his-pin").fill(a); await tid(page, "his-pin-again").fill(b); };
  await answer(H, words, "4826", "4827");
  ok("two PINs that differ: said, and nothing to press", /not the same/.test(await text(H)) && await tid(H, "his-phone-yes").isDisabled());
  await answer(H, words, "1234");
  ok("1234 is refused in words, and no go is taken", await tap(H, "his-phone-yes") && await says(H, "his-phone-problem", "Choose a PIN that is harder to guess: not his birthday, not 1234."), await text(H));
  await answer(H, words, boys.a.easy);
  ok("so is his birthday", await tap(H, "his-phone-yes") && await says(H, "his-phone-problem", "harder to guess"), await text(H));
  await answer(H, WORDS.filter((w) => !words.includes(w)).slice(0, 2).join(" "), "4826");
  ok("other words: two goes left", await tap(H, "his-phone-yes") && await says(H, "his-phone-problem", "Those aren't the words on his phone. 2 goes left."), await text(H));
  await look(H, '[data-testid="his-phone"]', "P3-wrong-words");
  await answer(H, words, "4826");
  ok("the right ones: her yes is in, and the school is next", await tap(H, "his-phone-yes") && await says(H, "his-phone-done", "The school has to see his phone too"), await text(H));
  await look(H, '[data-testid="his-phone"]', "P4-her-yes-is-in");
  ok("the PIN is nowhere on her page", !(await H.content()).includes("4826"));
  await tap(H, "his-phone-close");
  ok("her Family page lists his phone, and says who is next", await see(H, "boys-phone-row") && /Added by you/.test(await read(H, "boys-phone-row")) && /shows his two words to his coach, or at the school office/.test(await read(H, "boys-phone-school-next")), await text(H));

  group("4. He types his PIN");
  ok("his page asks for it by itself", await see(B, "pin-input", 40000) && (await read(B, "pin-title")) === "Your PIN?", await text(B));
  await look(B, '[data-testid="pin-screen"]', "H4-your-pin");
  await tid(B, "pin-input").fill("0000");
  ok("a wrong one is counted", await says(B, "pin-says", "Not right. 4 goes left."), await text(B));
  await look(B, '[data-testid="pin-screen"]', "H4-not-right");
  await tid(B, "pin-input").fill("4826");
  ok("the right one: whom he shows his words to next, and no page yet", await see(B, "pupil-words-two", 20000) && /Your parent has said yes/.test(await read(B, "pupil-state")) && /the office at school/.test(await read(B, "pupil-state")), await text(B));
  await look(B, '[data-testid="pupil-basic"]', "H3-show-the-school");

  group("5. The office sees his phone and says yes");
  const o = await phone("/app", { desk: true }), O = o.page;
  ok("the office opens School, People, Pupil claims", await signIn(O, "registrar@example.invalid") && await go(O, "staff") && await see(O, "pupil-claims"), await text(O));
  const row = (b) => O.locator('[data-testid="pupil-claim"]', { hasText: b.full_name }).first();
  await row(boys.a).waitFor({ timeout: 8000 }).catch(() => {});
  const r = await row(boys.a).innerText().catch(() => "");
  ok("Phone and PIN, no email; who started it; which boy; and nobody to look for", /^Sipho Phoneboy\n/.test(r) && /Phone and PIN, no email/.test(r) && /started by Nomsa Phoneboy/.test(r) && /On your list: Sipho Phoneboy/.test(r) && !/@|Google/.test(r) && (await row(boys.a).locator('[data-testid="pupil-claim-search"]').count()) === 0, r);
  if (SHOTS) { await row(boys.a).scrollIntoViewIfNeeded(); await row(boys.a).screenshot({ path: join(SHOTS, "O1-office-row-1366-light.png") }); }
  const nowWords = (await read(B, "pupil-words-two")).toLowerCase();
  await row(boys.a).locator('[data-testid="pupil-claim-words"]').fill(nowWords);
  await row(boys.a).locator('[data-testid="pupil-claim-recognise"]').click();
  ok("his page opens on his phone by itself", await until(async () => (await tid(B, "os-main").count()) === 1 || (await tid(B, "persona-bar").count()) === 1, 45000), await text(B));
  await afterReads(B, 4000);
  if (SHOTS) for (const colorScheme of ["dark", "light"]) { await B.emulateMedia({ colorScheme }); await B.waitForTimeout(600); await B.screenshot({ path: join(SHOTS, `H5-his-page-390-${colorScheme}.png`) }); }
  ok("both his parents are told", await told("mum", "%own%") >= 1 && await told("dad", "%own%") >= 1, JSON.stringify(await q("select u.email, n.title from notification n join app_user u on u.id = n.recipient_id where u.email like $1", [`%${RUN}%`])));

  group("6. Five wrong PINs lock it, and she chooses a new one");
  const HIS = "(select user_id from pupil_claim where player_id = $1 and state = 'open')";
  await q(`update auth_device_key set pin_at = now() - interval '13 hours' where user_id = ${HIS}`, [boys.a.id]);
  await q(`delete from auth_session where user_id = ${HIS}`, [boys.a.id]);
  await B.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("the next morning his phone asks for his PIN, and shows nothing of his page", await see(B, "pin-input") && (await tid(B, "os-main").count()) === 0, await text(B));
  for (let i = 1; i <= 5; i++) {
    await tid(B, "pin-input").fill("0000").catch(() => {});
    ok(`wrong ${i}`, await says(B, "pin-says", i < 5 ? `Not right. ${5 - i} go` : "Too many wrong goes. Ask your parent for a new PIN, or go to the school office."), await text(B));
    if (i === 3) ok("at three both parents are told", await told("mum", "%PIN%") >= 1 && await told("dad", "%PIN%") >= 1);
  }
  ok("there is nothing to type in", (await tid(B, "pin-input").count()) === 0);
  await look(B, '[data-testid="pin-screen"]', "H4-locked");
  await herAgain(); await panel(H, boys.a);
  ok("her page says it is locked", await see(H, "boys-phone-locked"), await text(H));
  await look(H, `[data-testid="own-signin-${boys.a.id}"]`, "P5-locked");
  ok("she taps New PIN and chooses one", await tap(H, "boys-phone-new-pin") && await see(H, "his-pin"));
  await tid(H, "his-pin").fill("7391"); await tid(H, "his-pin-again").fill("7391");
  await look(H, `[data-testid="own-signin-${boys.a.id}"]`, "P5-new-pin");
  ok("saved", await tap(H, "boys-phone-pin-save") && await says(H, "boys-phone-said", "His phone asks for the new PIN now."), await text(H));
  ok("his phone asks again by itself", await see(B, "pin-input", 40000), await text(B));
  await tid(B, "pin-input").fill("4826");
  ok("the old one is not it", await says(B, "pin-says", "Not right"), await text(B));
  await tid(B, "pin-input").fill("7391");
  ok("the new one opens his page", await see(B, "os-main", 20000), await text(B));

  group("6b. The office lets him choose a new PIN, with him there");
  /** The office signs in and opens one boy's sheet, at 390. */
  const sheet = async (b) => {
    const { page } = await phone("/app");
    await signIn(page, "registrar@example.invalid"); await go(page, "squad"); await tap(page, `squad-team-${SIDE}`); await afterReads(page, 800);
    await tap(page, `squad-open-${b.id}`); await afterReads(page, 1200);
    await boyAction(page, "edit-profile").first().click({ timeout: 8000 }).catch(() => {}); await see(page, "office-phone");
    return page;
  };
  const F = await sheet(boys.a);
  ok("the office opens him on Squad: his phone and PIN", /He opens his page on his phone with a PIN\./.test(await read(F, "office-phone-words")), await text(F));
  ok("nothing to press before she says that he is there", await tid(F, "office-phone-new-pin").isDisabled());
  await tid(F, "office-phone").scrollIntoViewIfNeeded(); await look(F, '[data-testid="office-phone"]', "O3-is-he-here");
  await tid(F, "office-phone-here").check();
  ok("she ticks it and lets him: ten minutes, and his parents are told", await tap(F, "office-phone-new-pin") && await see(F, "office-phone-choosing") && /You don't see it\. His parents have been told that you did this, and when\. (10:00|9:5\d) left\./.test(await read(F, "office-phone-choosing")), await text(F));
  await look(F, '[data-testid="office-phone"]', "O3-he-is-choosing");
  ok("both of them, with who and when", await told("mum", "Your child is choosing a new PIN") === 1 && await told("dad", "Your child is choosing a new PIN") === 1);
  await B.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("his phone asks him to choose one only he knows", await see(B, "his-pin") && (await read(B, "pin-title")) === "Choose a PIN only you know" && (await tid(B, "os-main").count()) === 0, await text(B));
  await look(B, '[data-testid="pin-screen"]', "H6-choose-a-pin");
  const choose = async (page, a) => { await tid(page, "his-pin").fill(a); await tid(page, "his-pin-again").fill(a); return tap(page, "pin-save"); };
  ok("his birthday is refused in words", await choose(B, boys.a.easy) && await says(B, "pin-says", "Choose one that is harder to guess: not your birthday, not 1234."), await text(B));
  await look(B, '[data-testid="pin-screen"]', "H6-too-easy");
  ok("his own opens his page", await choose(B, "6042") && await see(B, "os-main", 20000), await text(B));
  ok("the office sees that it is done, and no PIN", await until(async () => /with a PIN\./.test(await read(F, "office-phone-words")) && (await tid(F, "office-phone-choosing").count()) === 0) && !(await F.content()).includes("6042"), await text(F));

  group("7. She removes his phone");
  ok("she is asked first", await tap(H, "boys-phone-remove") && await see(H, "boys-phone-remove-yes"));
  await look(H, `[data-testid="own-signin-${boys.a.id}"]`, "P5-remove");
  ok("removed", await tap(H, "boys-phone-remove-yes") && await see(H, "boys-phone-gone"), await text(H));
  await B.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("his phone opens nothing, and says why", await says(B, "pin-says", "This phone was removed. Ask your parent to add it again.") && (await tid(B, "os-main").count()) === 0, await text(B));
  await look(B, '[data-testid="pin-screen"]', "H4-removed");

  group("7a. She adds a phone for him, with nobody at the school");
  await look(H, `[data-testid="own-signin-${boys.a.id}"]`, "P5-no-phone");
  await q("delete from pupil_claim_wait");
  /** Her code on Family, and the address it is. */
  const addCode = async (page) => { await tap(page, "boys-phone-add"); await see(page, "his-phone-qr"); const u = new URL(await tid(page, "his-phone-qr").getAttribute("data-url")); return u.pathname + u.hash; };
  ok("Family says to add one, and her code is up with no question first", (await read(H, "boys-phone-gone")).includes("Add one here") && /^\/phone#/.test(await addCode(H)) && /Use Sipho's new phone, with him beside you\./.test(await read(H, "his-phone-new")), await text(H));
  await look(H, '[data-testid="his-phone"]', "P7-new-phone-code");
  const n1 = await phone(new URL(await tid(H, "his-phone-qr").getAttribute("data-url")).pathname + new URL(await tid(H, "his-phone-qr").getAttribute("data-url")).hash), N = n1.page;
  ok("his new phone: the same one question", await see(N, "phone-start-go") && (await read(N, "phone-start-title")) === "Set up SCRBRD on this phone for Sipho?", await text(N));
  ok("Start: two words for his mum or dad, and nothing of his page", await tap(N, "phone-start-go") && await see(N, "pupil-words-two", 20000) && await says(N, "pin-says", "Show these two words to your mum or dad. Don't send them to anybody.") && (await tid(N, "os-main").count()) === 0 && (await tid(N, "pin-input").count()) === 0, await text(N));
  await look(N, '[data-testid="pin-screen"]', "H1-new-phone-two-words");
  const w3 = (await read(N, "pupil-words-two")).toLowerCase();
  ok("her page goes on by itself, and keeps the PIN he has", await see(H, "his-words") && await see(H, "his-phone-keeps-pin"), await text(H));
  await look(H, '[data-testid="his-phone"]', "P7-its-words");
  await tid(H, "his-words").fill(WORDS.filter((w) => !w3.includes(w)).slice(0, 2).join(" "));
  ok("other words: two goes left", await tap(H, "his-phone-yes") && await says(H, "his-phone-problem", "2 goes left."), await text(H));
  await tid(H, "his-words").fill(w3);
  ok("the right ones: it is his, with the PIN he has", await tap(H, "his-phone-yes") && await says(H, "his-phone-done", "Sipho's page opens on this phone too, with his PIN. His other parents and the school office have been told."), await text(H));
  await look(H, '[data-testid="his-phone"]', "P7-added");
  await tap(H, "his-phone-close");
  ok("his new phone asks for his PIN by itself, and opens", await see(N, "pin-input", 40000) && await tid(N, "pin-input").fill("6042").then(() => see(N, "os-main", 20000)), await text(N));
  const office2 = async (title) => Number((await q("select count(*) n from notification where school_id = $1 and title = $2 and body like '%Phoneboy%'", [HIL, title]))[0].n);
  ok("his father is told, she is not, and the office is", await told("dad", "A phone was added for your child") === 1 && await told("mum", "A phone was added for your child") === 0 && await office2("A phone was added to a pupil's sign-in") === 1);
  ok("the phone that was removed is set up again from a new code", await (async () => { await B.goto("about:blank"); await B.goto(WEB + await addCode(H), { waitUntil: "networkidle" }); return await tap(B, "phone-start-go") && await see(B, "pupil-words-two", 20000); })(), await text(B));
  await see(H, "his-words"); await tid(H, "his-words").fill(await read(B, "pupil-words-two"));
  await tap(H, "his-phone-new-pin"); await tid(H, "his-pin").fill("5193"); await tid(H, "his-pin-again").fill("5193");
  await look(H, '[data-testid="his-phone"]', "P7-a-new-pin-with-it");
  ok("with a new PIN, for both his phones", await tap(H, "his-phone-yes") && await says(H, "his-phone-done", "with his new PIN"), await text(H));
  await tap(H, "his-phone-close");
  await N.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  for (const [k, page] of [["the new one", N], ["the old one", B]]) ok(`${k} opens with it`, await see(page, "pin-input", 40000) && await tid(page, "pin-input").fill("5193").then(() => see(page, "os-main", 20000)), await text(page));
  ok("and he has two: no third", await says(H, "boys-phone-add-no", "He has two phones. Remove one first.") && (await tid(H, "boys-phone-add").count()) === 0 && (await tid(H, "boys-phone-row").count()) === 2, await text(H));
  await look(H, `[data-testid="own-signin-${boys.a.id}"]`, "P5-two-phones");

  group("7c. The link of the parent who added them is paused");
  const pause = (state) => q("update assignment_subject g set verification_state = $3 from role_assignment r join app_user u on u.id = r.person_id where r.id = g.assignment_id and u.email = $1 and g.player_id = $2", [mail("mum"), boys.a.id, state]);
  await pause("pending");
  await B.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("his phone opens nothing, and says whom to ask", await says(B, "pin-says", "Somebody has to say that this phone is yours before it opens your page. Ask your parent, or go to the school office with it.", 20000) && (await tid(B, "os-main").count()) === 0 && (await tid(B, "pin-input").count()) === 0, await text(B));
  await look(B, '[data-testid="pin-screen"]', "H7-whose-phone");
  const dadsPhone = await phone("/app"), D = dadsPhone.page;
  ok("his father was told, and is asked on Family", await told("dad", "Is this your child's phone?") === 2 && await signIn(D, mail("dad")) && await go(D, "family") && await panel(D, boys.a) && (await tid(D, "boys-phone-his").count()) === 2, await text(D));
  await look(D, `[data-testid="own-signin-${boys.a.id}"]`, "P8-is-this-his-phone");
  const oldRow = tid(D, "boys-phone-row").first();
  ok("he says that one is his", await oldRow.getByTestId("boys-phone-his").click().then(() => says(D, "boys-phone-said", "That phone opens his page again."), () => false), await text(D));
  ok("the yes to his page was hers alone, so his father says his own", /Until you say yes/.test(await read(D, `own-signin-${boys.a.id}`)) && await tap(D, "own-signin-allow") && await until(async () => (await tid(D, "own-signin-allow").count()) === 0), await text(D));
  const K = await sheet(boys.a);
  ok("the office is asked about the other, and presses nothing before the tick", (await tid(K, "office-phone-asked").count()) === 1 && /added by Nomsa Phoneboy/.test(await read(K, "office-phone-asked")) && await tid(K, "office-phone-his").isDisabled(), await text(K));
  await look(K, '[data-testid="office-phone"]', "O4-is-this-his-phone");
  await tid(K, "office-phone-here").check();
  ok("with him there it says that it is his", await tap(K, "office-phone-his") && await until(async () => (await tid(K, "office-phone-asked").count()) === 0), await text(K));
  ok("both open again with his PIN", await see(B, "pin-input", 40000) && await tid(B, "pin-input").fill("5193").then(() => see(B, "os-main", 20000)) && await N.goto(`${WEB}/app`, { waitUntil: "networkidle" }).then(() => see(N, "pin-input", 40000)) && await tid(N, "pin-input").fill("5193").then(() => see(N, "os-main", 20000)), await text(N));
  await pause("verified");
  await see(H, "boys-phone-row"); await q("delete from pupil_claim_wait");

  group("7d. Two at once");
  {
    const sql = async (t, p) => (await q(t, p))[0];
    const as = {};
    for (const k of ["mum", "dad"]) as[k] = (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: mail(k), deviceId: `race-${k}` }) }).then((r) => r.json())).token;
    const post = (k, path, body, headers = {}) => fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(k ? { authorization: `Bearer ${as[k]}` } : {}), ...headers }, body: JSON.stringify(body) }).then((r) => r.json());
    const at = `/api/players/${boys.a.id}/phone`, HIM = await sql("select user_id from pupil_claim where player_id = $1 and state = 'open'", [boys.a.id]);
    const [old] = await q("select k.id from auth_device_key k where k.user_id = $1 and k.ended_at is null order by k.made_at limit 1", [HIM.user_id]);
    await post("dad", `${at}/remove`, { key: old.id });
    const waiting = {};
    for (const k of ["mum", "dad"]) {
      const { code } = await post(k, `${at}/code`, {}), pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
      const r = await post(null, "/api/auth/phone/start", { code, deviceId: `race-his-${k}`, stay: { jwk: { kty, crv, x, y } } });
      ok(`${k}'s code gives a phone a key and no sign-in`, !!r.stay?.key && !("token" in r), JSON.stringify(r));
      waiting[k] = { key: r.stay?.key, words: (await sql("select words from pupil_phone_added where key_id = $1", [r.stay?.key]))?.words };
    }
    const both = await Promise.all(["mum", "dad", "mum", "dad"].map((k) => post(k, `${at}/yes`, { words: waiting[k].words })));
    const live = await sql("select count(*)::int n from auth_device_key k where k.user_id = $1 and k.ended_at is null and not exists (select 1 from pupil_phone_added a where a.key_id = k.id and a.confirmed_at is null)", [HIM.user_id]);
    ok("both parents say yes to another phone at the same moment, each twice: one is added", both.filter((r) => r.ok === true).length === 1 && live.n === 2, `${JSON.stringify(both)} ${live.n}`);
    await q("insert into pupil_pin_reset (user_id, player_id, school_id, opened_by, until, second) values ($1, $2, $3, $4, now() + interval '10 minutes', false)", [HIM.user_id, boys.a.id, HIL, office.id]);
    const keys = await q("select k.id from auth_device_key k join pupil_phone_added a on a.key_id = k.id and a.confirmed_at is not null where k.user_id = $1 and k.ended_at is null union select k.id from auth_device_key k where k.user_id = $1 and k.ended_at is null and not exists (select 1 from pupil_phone_added a where a.key_id = k.id)", [HIM.user_id]);
    const mac = (i) => String(i).repeat(64), hash = (i) => `${i}${"c".repeat(63)}`;
    for (const [i, k] of keys.entries()) await q("insert into stay_challenge (hash, key_id, expires_at) values ($1, $2, now() + interval '1 minute')", [hash(i), k.id]);
    const chose = await Promise.all(keys.map((k, i) => sql("select ok, reason from phone_choose($1, $2, null, 1800, $3)", [k.id, hash(i), mac(i + 1)])));
    const kept = await sql("select pin_mac from pupil_pin where user_id = $1", [HIM.user_id]);
    ok("he chooses a PIN on both his phones at the same moment: one of them is his PIN", keys.length === 2 && chose.filter((r) => r.ok).length === 1 && kept.pin_mac === mac(chose.findIndex((r) => r.ok) + 1), JSON.stringify(chose));
  }

  group("7b. The other order: the school first, then his mother");
  await herAgain(); await panel(H, boys.b);
  await tap(H, "boys-phone-give"); await tap(H, "his-phone-no-email"); await see(H, "his-phone-qr");
  const u2 = new URL(await tid(H, "his-phone-qr").getAttribute("data-url"));
  const t = await phone(u2.pathname + u2.hash, { dark: true });
  await tap(t.page, "phone-start-go"); await see(t.page, "pupil-words-two", 20000);
  const w2 = (await read(t.page, "pupil-words-two")).toLowerCase();
  await O.reload({ waitUntil: "networkidle" }); if (!(await see(O, "os-main", 5000))) await signIn(O, "registrar@example.invalid"); if (!(await see(O, "pupil-claims", 4000))) await go(O, "staff");
  await row(boys.b).waitFor({ timeout: 8000 }).catch(() => {});
  await row(boys.b).locator('[data-testid="pupil-claim-words"]').fill(w2);
  await row(boys.b).locator('[data-testid="pupil-claim-recognise"]').click();
  ok("the school has said yes, and his page is still not open: no PIN", await see(O, "pupil-claims-done") && await says(t.page, "pupil-state", "Your school has said yes", 40000), await text(t.page));
  await herAgain();
  await see(H, "signin-ask"); await look(H, '[data-testid="signin-ask"]', "P3-her-card-school-first");
  ok("her card on Family asks for his two words, and opens the same screen", await tap(H, "signin-ask-phone") && await see(H, "his-words"), await text(H));
  await answer(H, w2, "5820");
  ok("her yes and the PIN open it", await tap(H, "his-phone-yes") && await says(H, "his-phone-done", "he types his PIN"), await text(H));
  ok("his phone asks for the PIN", await see(t.page, "pin-input", 40000), await text(t.page));
  await tid(t.page, "pin-input").fill("5820");
  ok("and his page is open", await see(t.page, "os-main", 20000), await text(t.page));
  {
    // Four goes at once, each on its own connection: every one is counted.
    const [k] = await q("select k.id from auth_device_key k join pupil_claim c on c.user_id = k.user_id where c.player_id = $1 and k.ended_at is null", [boys.b.id]);
    const hash = (i) => String(i).repeat(64), none = "0".repeat(64);
    for (const i of [1, 2, 3, 4]) await q("insert into stay_challenge (hash, key_id, expires_at) values ($1, $2, now() + interval '1 minute')", [hash(i), k.id]);
    const goes = await Promise.all([1, 2, 3, 4].map((i) => q("select reason, tries from pupil_pin_try($1, $2, $3)", [k.id, hash(i), none])));
    const n = goes.map((g) => g[0].tries).sort().join();
    ok("four wrong PINs at the same moment are four, not one", n === "1,2,3,4" && goes.every((g) => g[0].reason === "pin_wrong"), JSON.stringify(goes));
  }
  // Signing out on a phone that opens with a PIN shuts it, and gives nothing back but the PIN. A reload soon after his PIN asks for nothing.
  await t.page.reload({ waitUntil: "networkidle" });
  ok("opened again soon after, he is on his page with nothing to type", await see(t.page, "os-main", 20000) && (await tid(t.page, "pin-screen").count()) === 0, await text(t.page));
  await tid(t.page, "persona-more").or(t.page.getByRole("button", { name: /menu|more/i })).first().click({ timeout: 6000 }).catch(() => {});
  await t.page.locator("button", { hasText: /^Sign out$/ }).first().click({ timeout: 6000 }).catch((e) => errors.push(`no Sign out: ${e.message.slice(0, 120)}`));
  ok("he signs out: his PIN is asked, and nobody else can sign in over it", await see(t.page, "pin-input", 20000) && (await tid(t.page, "os-main").count()) === 0 && (await t.page.locator("#login-email").count()) === 0, await text(t.page));
  await tid(t.page, "pin-input").fill("5820");
  ok("his PIN opens it again", await see(t.page, "os-main", 20000), await text(t.page));
  await herAgain(); await see(H, "signin-opened");
  const openedFor = await tid(H, "signin-opened").allInnerTexts();
  await look(H, '[data-testid="signin-opened"]', "P6-opened");

  group("9. With no parent on SCRBRD to tell, a second person says yes to his new PIN");
  const G = await sheet(boys.b); await tap(G, "office-own-signin-form"); await tid(G, "office-own-signin-signed-by").fill("Walk Guardian"); await tap(G, "office-own-signin-form-save"); await see(G, "office-own-signin-said");
  await q("update assignment_subject set consent_state = 'pending', consent_at = null, consent_version = null where player_id = $1 and relationship = 'parent'", [boys.b.id]);
  await tid(G, "office-phone-here").check();
  ok("the office is told that somebody else has to say yes", await tap(G, "office-phone-new-pin") && await says(G, "office-phone-choosing", "a second person at the school says yes on Today before it works"), await text(G));
  await t.page.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("he chooses it, and it waits", await see(t.page, "his-pin") && await choose(t.page, "8053") && await says(t.page, "pin-says", "It works when a second person at your school has said yes to it."), await text(t.page));
  await look(t.page, '[data-testid="pin-screen"]', "H6-waits-for-a-second");
  const pr = await phone("/app"), P = pr.page;
  ok("the principal is asked, on Today", await signIn(P, "principal@example.invalid") && await see(P, "ask-open-page_second", 15000) && await tap(P, "ask-open-page_second") && await see(P, "second-page-row"), await text(P));
  const wait = P.locator('[data-testid="second-page-row"]', { hasText: boys.b.full_name });
  ok("who let him, when, and why somebody else is asked", /Did Thabo Phoneboy.* choose a new PIN himself\?/.test(await wait.innerText()) && /said that he was at the office/.test(await wait.innerText()) && /Never ask what the PIN is/.test(await wait.innerText()), await wait.innerText());
  await look(P, '[data-testid="asks-mine"]', "S1-second-person");
  ok("the principal's yes", await wait.getByTestId("second-page-yes").click().then(() => see(P, "second-page-said"), () => false));
  ok("his phone asks for his PIN by itself, and the one he chose opens his page", await see(t.page, "pin-input", 40000) && await tid(t.page, "pin-input").fill("8053").then(() => see(t.page, "os-main", 20000)), await text(t.page));

  group("10. From the side's poster, with no email address");
  const reg = (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "registrar@example.invalid", deviceId: "poster-maker" }) }).then((r) => r.json())).token;
  await q("delete from feature_grant where key = 'pupil_files_himself'");
  const made = await fetch(`${API}/api/posters`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${reg}` }, body: JSON.stringify({ schoolId: HIL, teamCode: SIDE }) }).then((r) => r.json());
  const [poster] = await q("select id, token from team_invite where id = $1", [made.id ?? null]);
  const accounts = async () => (await q("select count(*)::int n from pupil_pin"))[0].n;
  const move = (days) => q("update team_invite set works_on = sa_today() + $2::int, ends_on = sa_today() + $2::int where id = $1", [poster.id, days]);
  const before = await accounts(), pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]), { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const asks = (over = {}) => fetch(`${API}/api/auth/phone/poster`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: poster.token, name: boys.c.full_name, born: boys.c.born, deviceId: "poster-off-day", stay: { jwk: { kty, crv, x, y } }, ...over }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  for (const d of [1, -1]) { await move(d); const r = await asks(); ok(`the day ${d > 0 ? "before" : "after"} it, the poster makes no account`, r.error === "poster_day" && await accounts() === before, JSON.stringify(r)); }
  const early = await phone(`/j/${poster.token}?for=pupil`);
  ok("and its page has no way to start one", await see(early.page, "join-link-words") && (await tid(early.page, "join-link-no-email").count()) === 0, await text(early.page));
  await early.ctx.close(); await move(0);
  ok("nor with no name, or no day he was born", (await asks({ name: "" })).error === "name_required" && (await asks({ born: "2013-02-31" })).error === "born_invalid" && await accounts() === before);
  const p1 = await phone(`/j/${poster.token}?for=pupil`), L = p1.page;
  ok("on its day the poster asks: no email address?", await see(L, "join-link-no-email"), await text(L));
  await look(L, '[data-testid="join-link"]', "H1-poster");
  ok("his name and the day he was born, and nothing else", await tap(L, "join-link-no-email") && await see(L, "poster-phone-go") && await L.locator('[data-testid="poster-phone"] input').count() === 2, await text(L));
  await tid(L, "poster-phone-name").fill(boys.c.full_name.toLowerCase()); await tid(L, "poster-phone-born").fill(boys.c.born);
  await look(L, '[data-testid="poster-phone"]', "H1-poster-who-are-you");
  ok("Start: two words, for his coach or the office, and his parent tonight", await tap(L, "poster-phone-go") && await see(L, "pupil-words-two", 20000) && /Show these two words to your coach or the school office/.test(await read(L, "pupil-state")) && /Tonight, show them to your mum or dad too/.test(await text(L)), await text(L));
  await look(L, '[data-testid="pupil-basic"]', "H2-poster-two-words");
  const w4 = (await read(L, "pupil-words-two")).toLowerCase();
  const [walker] = await q("insert into app_user (school_id, email, name, role) values ($1, $2, 'Walk Coach', 'coach') returning id", [HIL, mail("coach")]);
  await q("insert into role_assignment (person_id, role, school_id, team_code, valid_from) values ($1, 'coach', $2, $3, sa_today() - 30)", [walker.id, HIL, SIDE]);
  const coaching = async () => { const { page } = await phone("/app"); await signIn(page, mail("coach")); await go(page, "squad"); await tap(page, "squad-invite-open"); await see(page, "boys-to-confirm"); return page; };
  const C = await coaching(), atC = C.locator('[data-testid^="boy-to-confirm-"]', { hasText: /lwazi/i });
  ok("his coach finds him on the side's list", await atC.waitFor({ timeout: 15000 }).then(() => true, () => false), await text(C));
  await atC.locator("input").first().fill(w4); await atC.locator("select").selectOption(boys.c.id);
  ok("and says yes to his phone", await atC.locator('[data-testid^="boy-confirm-"]').click().then(() => says(C, "boy-confirm-said", "Confirmed."), () => false), await text(C));
  ok("his page is not open: his parent is next", await says(L, "pupil-state", "Your school has said yes", 40000) && (await tid(L, "persona-bar").count()) === 0, await text(L));
  await herAgain(); await see(H, "signin-ask");
  const card = H.locator('[data-testid="signin-ask"]', { hasText: "Lwazi" });
  ok("that evening his mother's card asks, and says how he signs in", /A phone was set up as lwazi phoneboy/i.test(await card.innerText()) && /no email address/.test(await card.innerText()), await text(H));
  await look(H, '[data-testid="signin-ask"]', "P3-her-card-poster");
  ok("one screen: his two words and his PIN together", await card.getByTestId("signin-ask-phone").click().then(() => see(H, "his-words"), () => false) && await see(H, "his-pin"), await text(H));
  await answer(H, w4, boys.c.easy);
  ok("his birthday is no PIN here either", await tap(H, "his-phone-yes") && await says(H, "his-phone-problem", "harder to guess"), await text(H));
  await answer(H, w4, "7264");
  ok("her yes and the PIN open his page", await tap(H, "his-phone-yes") && await says(H, "his-phone-done", "he types his PIN"), await text(H));
  await tap(H, "his-phone-close");
  ok("with his PIN, on his phone", await see(L, "pin-input", 40000) && await tid(L, "pin-input").fill("7264").then(() => see(L, "os-main", 20000)), await text(L));

  group("11. His coach says yes to a phone his mother set up");
  await q("delete from pupil_claim_wait"); await herAgain(); await panel(H, boys.d);
  await tap(H, "boys-phone-give"); await tap(H, "his-phone-no-email"); await see(H, "his-phone-qr");
  const u4 = new URL(await tid(H, "his-phone-qr").getAttribute("data-url")), p2 = await phone(u4.pathname + u4.hash), A = p2.page;
  await tap(A, "phone-start-go"); await see(A, "pupil-words-two", 20000);
  const w5 = (await read(A, "pupil-words-two")).toLowerCase();
  await see(H, "his-words"); await answer(H, w5, "3951"); await tap(H, "his-phone-yes");
  ok("her yes is in, and his coach is told that a phone waits, with no name", await says(H, "his-phone-done", "to his coach, or at the school office") && (await q("select count(*)::int n from notification where recipient_id = $1 and title = 'A boy has his phone to show you' and body not like '%Andile%'", [walker.id]))[0].n === 1, await text(H));
  await tap(H, "his-phone-close");
  const C2 = await coaching(), atD = C2.locator('[data-testid^="boy-to-confirm-"]', { hasText: "Andile" });
  ok("he is on the coach's list, and there is nobody to pick", await atD.waitFor({ timeout: 15000 }).then(() => true, () => false) && await atD.locator("select").count() === 0 && /A parent of his set up his phone/.test(await atD.innerText()), await text(C2));
  await look(C2, '[data-testid="boys-to-confirm"]', "C1-boys-to-confirm");
  await atD.locator("input").first().fill(WORDS.filter((w) => !w5.includes(w)).slice(0, 2).join(" ")); await atD.locator('[data-testid^="boy-confirm-"]').click();
  ok("other words are refused, and counted", await until(async () => /2 more tries/.test(await atD.innerText())), await text(C2));
  await atD.locator("input").first().fill(w5); await atD.locator('[data-testid^="boy-confirm-"]').click();
  ok("the right ones: he is confirmed", await says(C2, "boy-confirm-said", "Confirmed."), await text(C2));
  ok("and his page opens with his PIN", await see(A, "pin-input", 40000) && await tid(A, "pin-input").fill("3951").then(() => see(A, "os-main", 20000)), await text(A));

  group("12. One button for his sign-in, and Google says what the older one said");
  await herAgain(); await panel(H, boys.e);
  ok("Give him his own sign-in is there, and no second button beneath it", await see(H, "boys-phone-give") && (await tid(H, "own-signin-allow").count()) === 0, await text(H));
  ok("Yes, Google: her yes is recorded, and it says so", await tap(H, "boys-phone-give") && await tap(H, "his-phone-google") && await see(H, "his-phone-allowed") && /signs in with Google/.test(await read(H, "his-phone-google-how"))
    && (await q("select count(*)::int n from pupil_signin_consent where player_id = $1 and answer = 'yes'", [boys.e.id]))[0].n === 1, await text(H));
  await look(H, '[data-testid="his-phone"]', "P1-google");
  await tap(H, "his-phone-close"); await tap(H, "his-phone-close");
  ok("and she can stop it on his panel", await tap(H, "own-signin-stop") && await until(async () => /cannot sign in to his own page/.test(await read(H, "own-signin-words"))) && (await tid(H, "own-signin-allow").count()) === 0, await text(H));

  group("13. A boy with no parent on SCRBRD");
  const p3 = await phone(`/j/${poster.token}?for=pupil`), U = p3.page;
  await tap(U, "join-link-no-email"); await tid(U, "poster-phone-name").fill(boys.f.full_name); await tid(U, "poster-phone-born").fill(boys.f.born); await tap(U, "poster-phone-go");
  ok("he sets himself up from the poster", await see(U, "pupil-words-two", 20000), await text(U));
  await O.reload({ waitUntil: "networkidle" }); if (!(await see(O, "os-main", 5000))) await signIn(O, "registrar@example.invalid"); if (!(await see(O, "pupil-claims", 4000))) await go(O, "staff");
  const his6 = row(boys.f);
  ok("the office's list says how he signs in, and that he came by the poster", await his6.waitFor({ timeout: 15000 }).then(() => true, () => false) && /Phone and PIN, no email · from his side's poster/.test(await his6.innerText()), await text(O));
  await his6.getByTestId("pupil-claim-search").fill("Unathi"); await his6.getByTestId("pupil-claim-pick").selectOption(boys.f.id); await his6.getByTestId("pupil-claim-here").check();
  await his6.getByTestId("pupil-claim-recognise").click();
  ok("the office recognises him, there with his phone", await see(O, "pupil-claims-done") && await says(U, "pupil-state", "Your school has said yes", 40000), await text(O));
  const V = await sheet(boys.f);
  ok("on his sheet: he has no PIN, nobody at home can choose it with him, and what his page waits for", /has no PIN yet\. No parent of his on SCRBRD/.test(await read(V, "office-phone-words")) && /a second person at the school has said yes/.test(await read(V, "office-phone-words")) && await tid(V, "office-phone-new-pin").isDisabled(), await text(V));
  await tid(V, "office-phone-here").check();
  await look(V, '[data-testid="office-phone"]', "O3-first-pin");
  ok("Let him choose his PIN", (await read(V, "office-phone-new-pin")) === "Let him choose his PIN" && await tap(V, "office-phone-new-pin") && await says(V, "office-phone-choosing", "You don't see it. His page opens when a second person"), await text(V));
  ok("his own phone asks him for it, and he chooses it", await see(U, "his-pin", 40000) && await choose(U, "9046") && await see(U, "pupil-state", 20000) && (await tid(U, "persona-bar").count()) === 0, await text(U));
  await V.reload({ waitUntil: "networkidle" }); await V.close();
  const V2 = await sheet(boys.f);
  await tap(V2, "office-own-signin-form"); await tid(V2, "office-own-signin-signed-by").fill("Walk Aunt"); await tap(V2, "office-own-signin-form-save");
  ok("the signed form is recorded, and his page is still shut", await see(V2, "office-own-signin-said") && await says(U, "pupil-state", "Your page opens when a second person at your school has said yes too.", 40000), await text(U));
  await look(U, '[data-testid="pupil-basic"]', "H5-second-person-next");
  await P.reload({ waitUntil: "networkidle" }); if (!(await see(P, "os-main", 5000))) await signIn(P, "principal@example.invalid");
  await see(P, "ask-open-page_second", 15000); await tap(P, "ask-open-page_second");
  const w6 = P.locator('[data-testid="second-page-row"]', { hasText: boys.f.full_name });
  ok("the principal is asked about that phone, and reads who saw him and who signed", await w6.waitFor({ timeout: 15000 }).then(() => true, () => false) && /Is this Unathi Phoneboy.*'s own phone\?/.test(await w6.innerText()) && /signed by Walk Aunt/.test(await w6.innerText()) && /to that phone/.test(await w6.innerText()), await text(P));
  await look(P, '[data-testid="asks-mine"]', "S1-second-person-no-parent");
  ok("the principal's yes", await w6.getByTestId("second-page-yes").click().then(() => says(P, "second-page-said", "own page opens with his PIN"), () => false), await text(P));
  ok("and his page opens, with the PIN he chose", await until(async () => (await tid(U, "pin-input").count()) > 0 || (await tid(U, "persona-bar").count()) > 0 || (await tid(U, "os-main").count()) > 0, 45000)
    && ((await tid(U, "pin-input").count()) === 0 || await tid(U, "pin-input").fill("9046").then(() => see(U, "os-main", 20000))) && await until(async () => (await tid(U, "pupil-state").count()) === 0), await text(U));

  ok("her page says which account it opened for, in words", openedFor.some((x) => /It opened for the account on his phone, with a PIN and no email\./.test(x)), await text(H));
  ok("no PIN was written down by the server", !/4826|7391|5820|6042|8053|5193|7264|3951|9046/.test(said));
  ok("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok("the walk ran to its end", false, e.stack);
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) { console.log(`    page ${i}: ${p.url()} ${(await text(p)).replace(/\s+/g, " ").slice(0, 400)}`); if (SHOTS) await p.screenshot({ path: join(SHOTS, `x-stopped-${i}.png`) }).catch(() => {}); }
}
finally {
  await q("delete from stay_switch").catch(() => {});
  await browser.close().catch(() => {});
  srv.kill("SIGKILL"); web.close(); await pool.end().catch(() => {});
}
if (fail) console.log(said.split("\n").filter((l) => /error/i.test(l)).slice(-8).join("\n").slice(-1500));
console.log(`\n${"─".repeat(52)}\nBOYS' PHONE WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
