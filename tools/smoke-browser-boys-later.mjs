#!/usr/bin/env node
/**
 * A boy with no email, later, at 390 (db/267, docs/design/BOY_NO_EMAIL.md, slice 4). Every person is invented.
 *
 *   1. TWO BROTHERS, ONE PHONE: each is added to it, "Who are you?" asks by first name alone, each opens his own page with his
 *      own PIN and with nobody else's, and whatever the phone kept for the one before him is gone. Two tabs, the browser's Back,
 *      no signal, and one of them taken off.
 *   2. HE CHANGES HIS OWN PIN on his page: the old one first, a wrong one is one of the five, and both parents are told that it
 *      changed and not what to. Two changes at once are one.
 *   3. AT EIGHTEEN a parent's New PIN is refused, and his phone asks for the PIN he has and then for one of his own. One nobody at
 *      home has signed up is given his phone sign-in at the office, and chooses his PIN on it.
 *
 *   4. A GOOGLE ACCOUNT added on his page opens nothing, and makes nobody, until his mother says yes to its whole address. His PIN
 *      goes on working, and he is one record throughout.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-browser-boys-later.mjs      BOYS_LATER_SHOTS=<dir> for pictures
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createSign, generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import pg from "pg";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { boyAction, destLocator } from "./walk-nav.mjs";

refuseUnlessLocal("smoke-browser-boys-later");
const HIL = "11111111-1111-1111-1111-111111111111", SIDE = "U15D", RUN = Date.now().toString(36);
const WEB_PORT = port(4533), API_PORT = port(8993), API = `http://127.0.0.1:${API_PORT}`, WEB = `http://localhost:${WEB_PORT}`;
const SHOTS = process.env.BOYS_LATER_SHOTS;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d === "" ? "" : `— ${String(d).replace(/\s+/g, " ").slice(0, 500)}`); } };
const group = (t) => console.log("\n" + t);

// Google's part: a key of the walk's own, and the sign-in it makes (see smoke-browser-signup.mjs).
const PROJECT = "scrbrd-os-test", dir = await mkdtemp(join(tmpdir(), "scrbrd-later-")), keyFile = join(dir, "keys.json");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
await writeFile(keyFile, JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "walk-1", alg: "RS256", use: "sig" }] }));
const idToken = (uid, email) => {
  const t = Math.floor(Date.now() / 1000), b64 = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const input = `${b64({ alg: "RS256", kid: "walk-1", typ: "JWT" })}.${b64({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, email, email_verified: true, name: "Walk Google",
    iat: t - 5, exp: t + 3600, auth_time: t - 5, firebase: { sign_in_provider: "google.com" } })}`;
  const g = createSign("RSA-SHA256"); g.update(input); return `${input}.${g.sign(privateKey).toString("base64url")}`;
};
let nextGoogle = null;

let said = "";
const srv = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
  SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: WEB, FIREBASE_TEST_KEYS: keyFile, PUBLIC_TRUST_PROXY_HOPS: "0" }, stdio: ["ignore", "pipe", "pipe"] });
for (const s of [srv.stdout, srv.stderr]) s.on("data", (d) => { said += d; });
const built = buildWebForWalk();
ok("the walk's own build is made", built.ok, built.out);
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join(WEB_TEST_ROOT, url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(WEB_TEST_ROOT, "index.html")); type = "text/html"; }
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
      const r = n.getBoundingClientRect(); if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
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
  await ctx.exposeFunction("__walkGoogle", () => ({ idToken: nextGoogle }));
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)}; window.__SCRBRD_TEST_GOOGLE__ = () => window.__walkGoogle();`);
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
const mail = (k) => `walk.boyslater.${k}.${RUN}@example.invalid`;

const post = async (token, path, body = {}) => fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const login = async (email, deviceId) => (await post(null, "/api/auth/dev-login", { email, deviceId })).token;
/** Everything this browser keeps, as one string: its storage, and every database it has. */
const keeps = (page) => page.evaluate(async () => {
  const out = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), (await caches.keys()).join(" ")];
  for (const { name } of await indexedDB.databases()) out.push(name, await new Promise((done) => {
    const open = indexedDB.open(name);
    open.onsuccess = () => {
      const db = open.result, names = [...db.objectStoreNames], all = [];
      if (!names.length) { db.close(); return done(""); }
      const tx = db.transaction(names);
      for (const n of names) for (const what of ["getAll", "getAllKeys"]) { const r = tx.objectStore(n)[what](); r.onsuccess = () => all.push(JSON.stringify(r.result)); }
      tx.oncomplete = () => { db.close(); done(all.join(" ")); };
    };
    open.onerror = () => done("");
  }));
  return out.join("\n");
});

try {
  await until(async () => (await fetch(`${API}/api/health`).then((r) => r.json())).db === "ok", 20000);
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  const boys = {};
  for (const [k, first, last, years, no] of [["a", "Sipho", "Olderboy", 14, 171], ["b", "Themba", "Youngerboy", 13, 172]])
    [boys[k]] = (await q(`insert into player (school_id, team_code, full_name, surname, known_as, squad_no, playing_role, born)
      values ($1, $2, $3, $4, $5, $6, 'batter', (sa_today() - make_interval(years => $7, days => $8))::date) returning id, full_name, known_as as first, surname as last`, [HIL, k === "a" ? SIDE : "U14D", `${first} ${last}`, last, first, no, years, 40 + (Math.floor(Date.now() / 1000) % 280)]));
  const [office] = await q("select id from app_user where email = 'registrar@example.invalid'");
  for (const k of ["mum", "dad"]) {
    const [u] = await q("insert into app_user (school_id, email, name, role) values ($1, $2, $3, 'guardian') returning id", [HIL, mail(k), k === "mum" ? "Nomsa Laterboy" : "Vusi Laterboy"]);
    const [r] = await q("insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, sa_today() - 30) returning id", [u.id, HIL]);
    for (const b of Object.values(boys)) await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
      values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [r.id, b.id, office.id]);
  }
  await q("delete from stay_switch"); await q("insert into stay_switch default values");
  const mum = await login(mail("mum"), "later-mum"), reg = await login("registrar@example.invalid", "later-office");
  /** His mother's code, as his phone's camera opens it. */
  const code = async (b) => { const r = await post(mum, `/api/players/${b.id}/phone/code`); return r.code ?? JSON.stringify(r); };
  /** She reads his words and gives him a PIN, and the office says yes. */
  const opened = async (b, pin) => {
    const [c] = await q("select id, user_id, code_words from pupil_claim where match_id = $1 or player_id = $1 order by last_claim_at desc limit 1", [b.id]);
    const y = await post(mum, `/api/players/${b.id}/phone/yes`, { words: c.code_words, pin }), o = await post(reg, `/api/pupil-claims/${c.id}/recognise`, { playerId: b.id, words: c.code_words });
    b.user = c.user_id;
    return y.ok && o.status === 200 ? true : JSON.stringify([y, o]);
  };
  const scan = async (page, b) => { await page.goto("about:blank"); await page.goto(`${WEB}/phone#${await code(b)}`, { waitUntil: "networkidle" }); };
  const pinIn = async (page, pin) => { await tid(page, "pin-input").fill(pin); };
  const inside = (page) => see(page, "os-main", 20000);
  const names = (page) => tid(page, "who-boy").allInnerTexts().then((t) => t.map((x) => x.replace("›", "").trim()).join(" "));
  const iAm = async (page, b) => { await tid(page, "who-boy").filter({ hasText: b.first }).click(); return says(page, "pin-title", b.first); };
  /** What the server sent this phone since it was last asked. */
  const sent = [];

  group("1. Two brothers, one phone");
  const ours = await phone("/app"), P = ours.page;
  P.on("response", async (r) => { if (r.url().startsWith(API)) sent.push(`${r.url()} ${await r.text().catch(() => "")}`); });
  await scan(P, boys.a);
  ok("the older one's is set up on it", await tap(P, "phone-start-go") && await see(P, "pupil-state", 20000), await text(P));
  ok("his mother and the office say yes", (await opened(boys.a, "4826")) === true);
  ok("it opens with his PIN, and asks nobody who they are", await see(P, "pin-input", 40000) && (await read(P, "pin-title")) === "Your PIN?" && await pinIn(P, "4826").then(() => inside(P)), await text(P));
  await P.reload({ waitUntil: "networkidle" });
  ok("alone on it, he opens it again with nothing to type", await inside(P), await text(P));
  await scan(P, boys.a);
  ok("his own code again: his page opens on it already", await says(P, "phone-start-no", "Your page opens on this phone already."), await text(P));
  await scan(P, boys.b);
  ok("his brother's code: it asks to set up his, and says nothing of who is on it", (await read(P, "phone-start-title")) === "Set up SCRBRD on this phone for Themba?" && !/Sipho|Olderboy/.test(await text(P)), await text(P));
  await tap(P, "phone-start-go");
  ok("it asks who is there, by first name and nothing more", await see(P, "who-boy", 20000) && (await names(P)) === "Sipho Themba" && !/Olderboy|Youngerboy|Hilton|U15/.test(await text(P)), await text(P));
  await look(P, '[data-testid="pin-screen"]', "s4-who-are-you");
  ok("the younger one's waits for his mother, and shows his words", await iAm(P, boys.b).then(() => see(P, "pupil-state", 20000)), await text(P));
  ok("she and the office say yes to him", (await opened(boys.b, "7310")) === true);
  await P.reload({ waitUntil: "networkidle" });
  ok("every time it is opened it asks who he is", await see(P, "who-boy") && (await tid(P, "os-main").count()) === 0, await text(P));
  ok("the younger one: his name, then his PIN", await iAm(P, boys.b) && (await read(P, "pin-title")) === "Themba, your PIN?" && await see(P, "pin-input"), await text(P));
  await look(P, '[data-testid="pin-screen"]', "s4-his-pin");
  await pinIn(P, "4826");
  ok("his brother's PIN does not open it", await says(P, "pin-says", "Not right. 4 goes left.") && (await tid(P, "os-main").count()) === 0, await text(P));
  await pinIn(P, "7310");
  ok("his own does", await inside(P), await text(P));
  await P.reload({ waitUntil: "networkidle" });
  sent.length = 0;
  ok("the older one opens his", await see(P, "who-boy") && await iAm(P, boys.a) && await pinIn(P, "4826").then(() => inside(P)), await text(P));
  await afterReads(P, 2000);
  const his = async (page, mine, other) => {
    const t = await text(page), k = await keeps(page), got = sent.join("\n");
    ok(`${mine.first} reads his own page, and nothing of ${other.first}'s`, t.includes(mine.first) && !t.includes(other.first) && !t.includes(other.last), t);
    // The school's own list names every boy to every pupil of it, on any phone, and says no more of him than his side.
    const list = sent.filter((x) => x.includes("/api/read/players")).flatMap((x) => JSON.parse(x.slice(x.indexOf("{"))).rows), him = list.find((x) => x.id === other.id);
    const rest = sent.filter((x) => !x.includes("/api/read/players")), his = rest.find((x) => [other.id, other.user, other.last].some((y) => x.includes(y)));
    ok(`the server sent ${mine.first} nothing of ${other.first}'s`, got.includes(mine.id) && !his && (!him || (him.born === null && him.fitness === null)), his ?? JSON.stringify(him));
    ok(`the phone keeps nothing of ${other.first}'s but his first name`, k.length > 100 && ![other.id, other.user, other.last].some((x) => k.includes(x)), [other.id, other.user, other.last].flatMap((x) => (k.includes(x) ? [k.slice(Math.max(0, k.indexOf(x) - 160), k.indexOf(x) + 60)] : [])).join(" ... "));
  };
  await his(P, boys.a, boys.b);
  for (const page of ["development", "matches", "notices"]) await go(P, page);
  await P.evaluate((id) => { localStorage.setItem(`scrbrd.picture.${id}`, "x"); sessionStorage.setItem("scrbrd:steps", id); localStorage.setItem(`scrbrd:health-consent-prompt:${id}`, "x"); }, boys.a.id);
  const theirs = await q("select id from auth_session where user_id = $1", [boys.a.user]);
  await P.reload({ waitUntil: "networkidle" }); sent.length = 0;
  ok("and the younger one his", await see(P, "who-boy") && await iAm(P, boys.b) && await pinIn(P, "7310").then(() => inside(P)), await text(P));
  await afterReads(P, 2000);
  await his(P, boys.b, boys.a);
  ok("his brother is signed out of it", theirs.length > 0 && (await q("select count(*)::int n from auth_session where user_id = $1", [boys.a.user]))[0].n === 0);
  await look(P, '[data-testid="os-main"]', "s4-his-own-page");

  group("1b. Two tabs, Back, and no signal");
  const two = await ours.ctx.newPage(); watchReads(two);
  await two.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("another tab asks who he is too", await see(two, "who-boy") && await iAm(two, boys.a) && await pinIn(two, "4826").then(() => inside(two)), await text(two));
  ok("and his brother's page in the first tab closes", await see(P, "who-boy", 20000) && (await tid(P, "os-main").count()) === 0, await text(P));
  await two.close();
  await P.goto(`${WEB}/app`, { waitUntil: "networkidle" }); await see(P, "who-boy"); await iAm(P, boys.a); await pinIn(P, "4826"); await inside(P);
  await P.goto(`${WEB}/privacy`, { waitUntil: "networkidle" }); await P.goBack({ waitUntil: "networkidle" });
  ok("the browser's Back shows nobody's page", await see(P, "who-boy", 20000) && (await tid(P, "os-main").count()) === 0, await text(P));
  await iAm(P, boys.a); await pinIn(P, "4826"); await inside(P);
  const signOut = async (page) => {
    await tid(page, "persona-more").or(page.getByRole("button", { name: /menu|more/i })).first().click({ timeout: 6000 }).catch(() => {});
    return page.locator("button", { hasText: /^Sign out$/ }).first().click({ timeout: 6000 }).then(() => true, () => false);
  };
  await P.route(`${API}/**`, (r) => r.abort());
  ok("he signs out with no signal", await signOut(P), await text(P));
  await P.waitForTimeout(1500);
  await P.unroute(`${API}/**`);
  await P.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("the phone asks who he is, and his page is shut", await see(P, "who-boy", 20000) && await iAm(P, boys.a) && await see(P, "pin-input") && (await tid(P, "os-main").count()) === 0, await text(P));
  ok("he is somebody else: back to the names", await tap(P, "pin-not-me") && await see(P, "who-boy"), await text(P));
  {
    // Both open it at the same moment: one page is open on it afterwards, and not two.
    const keys = await q("select k.id, p.pin_mac, k.device_id from auth_device_key k join pupil_pin p on p.user_id = k.user_id where k.user_id = any($1) and k.ended_at is null", [[boys.a.user, boys.b.user]]);
    const open = async (key, i) => { const h = String(i).repeat(64); await pool.query("select stay_challenge_start($1, $2)", [key.id, h]); return (await q("select ok, reason from phone_renew($1, $2, null, 1800, $3)", [key.id, h, key.pin_mac]))[0]; };
    const both = await Promise.all(keys.map((k, i) => open(k, i + 1)));
    const [{ n }] = await q("select count(distinct user_id)::int n from auth_session where device_id = $1 and user_id = any($2) and revoked_at is null and expires_at > now()", [keys[0]?.device_id, [boys.a.user, boys.b.user]]);
    ok("both at the same moment: one page is open on it, not two", keys.length === 2 && keys[0].device_id === keys[1].device_id && both.filter((x) => x.ok).length >= 1 && n === 1, JSON.stringify([both, n]));
  }

  group("1c. A parent on the same phone, and one of them taken off");
  ok("somebody with an email address signs in there", await tap(P, "who-other") && await P.waitForSelector("#login-email", { timeout: 8000 }).then(() => true, () => false), await text(P));
  await P.locator("#login-email").fill(mail("mum")); await P.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click(); await afterReads(P, 2500);
  ok("she is on hers", await inside(P) && await see(P, "persona-bar", 2000).then(() => true), await text(P));
  await P.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("she is kept signed in on it: her own page, and neither of theirs", await inside(P) && (await tid(P, "who-boy").count()) === 0, await text(P));
  ok("she signs out, and it is the boys' phone: her being there opens neither", await signOut(P) && await see(P, "who-boy", 20000) && await iAm(P, boys.b) && await see(P, "pin-input"), await text(P));
  const [k] = await q("select id from auth_device_key where user_id = $1 and ended_at is null", [boys.b.user]);
  ok("she takes the younger one off it", (await post(mum, `/api/players/${boys.b.id}/phone/remove`, { key: k.id })).ok === true);
  await P.goto(`${WEB}/app`, { waitUntil: "networkidle" }); await see(P, "who-boy", 20000); await iAm(P, boys.b);
  ok("it says so to him alone", await says(P, "pin-says", "This phone was removed.", 20000) && (await read(P, "pin-gone")) === "Take it off this phone", await text(P));
  await tap(P, "pin-gone");
  ok("and then it is his brother's phone, as it was before", await until(async () => (await read(P, "pin-title")) === "Your PIN?", 20000) && await pinIn(P, "4826").then(() => inside(P)) && !(await keeps(P)).includes("Themba"), await text(P));

  group("2. He changes his own PIN");
  const told = async (title) => (await q("select u.email, n.body from notification n join app_user u on u.id = n.recipient_id where n.subject_person_id = $1 and n.title = $2", [boys.a.id, title]));
  const change = async (old, next, again = next) => { await tid(P, "my-pin-old").fill(old); await tid(P, "his-pin").fill(next); await tid(P, "his-pin-again").fill(again); return tap(P, "my-pin-save"); };
  ok("Settings has the button", await go(P, "settings") && await see(P, "my-pin", 20000) && await tap(P, "my-pin") && await see(P, "my-pin-form"), await text(P));
  await look(P, '[data-testid="phone-and-pin"]', "s4-change-my-pin");
  ok("a wrong old one is counted, in words", await change("9999", "6042") && await says(P, "my-pin-said", "That is not the PIN you have now. 4 goes left."), await read(P, "my-pin-said"));
  ok("an easy new one is refused, and costs no go", await change("4826", "1234") && await says(P, "my-pin-said", "Choose one that is harder to guess") && (await q("select wrong from pupil_pin where user_id = $1", [boys.a.user]))[0].wrong === 1, await read(P, "my-pin-said"));
  ok("changed, and it says who is told", await change("4826", "6042") && await says(P, "my-pin-said", "Your PIN is changed. Your parents are told that you changed it, and not what it is."), await read(P, "my-pin-said"));
  const notes = await told("Your child changed his own PIN");
  ok("both parents are told, and no notice says what to, or names him", notes.length === 2 && !notes.some((n) => /6042|4826|Sipho/.test(n.body)), JSON.stringify(notes));
  await q("update auth_device_key set pin_at = now() - interval '13 hours' where user_id = $1", [boys.a.user]);
  await P.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("the old one opens nothing now", await see(P, "pin-input", 20000) && await pinIn(P, "4826").then(() => says(P, "pin-says", "Not right. 4 goes left.")), await text(P));
  ok("and the new one does", await pinIn(P, "6042").then(() => inside(P)), await text(P));
  {
    const mac = (c) => c.repeat(64), was = (await q("select pin_mac from pupil_pin where user_id = $1", [boys.a.user]))[0].pin_mac;
    const as = async (sql, p) => { const c = await pool.connect(); try { await c.query("begin"); await c.query("select set_config('app.user_id', $1, true)", [boys.a.user]); const { rows: [r] } = await c.query(sql, p); await c.query("commit"); return r; } catch (e) { await c.query("rollback"); return { reason: e.message }; } finally { c.release(); } };
    const both = await Promise.all([1, 2].map((i) => as("select ok, reason, tries from pupil_pin_change($1, $2)", [was, mac(String(i))])));
    ok("two changes at the same moment are one, and the other is a wrong go", both.filter((r) => r.ok).length === 1 && both.filter((r) => r.reason === "pin_wrong").length === 1, JSON.stringify(both));
    await q("update pupil_pin set pin_mac = $2, wrong = 0 where user_id = $1", [boys.a.user, was]);
    const wrongs = await Promise.all([1, 2, 3, 4].map(() => as("select ok, reason, tries from pupil_pin_change($1, $2)", [mac("a"), mac("b")])));
    ok("four wrong old ones at the same moment are four", wrongs.map((r) => r.tries).sort().join() === "1,2,3,4", JSON.stringify(wrongs));
    await q("update pupil_pin set wrong = 0 where user_id = $1", [boys.a.user]);
  }
  await ours.ctx.close();

  group("3. At eighteen");
  const eighteen = (b) => q("update player set born = (sa_today() - interval '18 years')::date where id = $1", [b.id]);
  /** A younger one who is somebody's child, and one of eighteen whom nobody at home has signed up. */
  for (const [k, first, last, no] of [["c", "Lwazi", "Grownboy", 173], ["d", "Kabelo", "Olderstill", 174]])
    [boys[k]] = await q(`insert into player (school_id, team_code, full_name, surname, known_as, squad_no, playing_role, born)
      values ($1, $2, $3, $4, $5, $6, 'batter', (sa_today() - interval '15 years 50 days')::date) returning id, full_name, known_as as first, surname as last`, [HIL, SIDE, `${first} ${last}`, last, first, no]);
  for (const k of ["mum", "dad"]) await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
    select r.id, $1, 'parent', 'verified', $2, now(), 'granted', 'popia-2026-01', now() from role_assignment r join app_user u on u.id = r.person_id where u.email = $3`, [boys.c.id, office.id, mail(k)]);
  const man = await phone("/app"), C = man.page;
  await scan(C, boys.c); await tap(C, "phone-start-go"); await see(C, "pupil-state", 20000);
  ok("a third boy's phone is set up by his mother", (await opened(boys.c, "7310")) === true && await see(C, "pin-input", 40000) && await pinIn(C, "7310").then(() => inside(C)), await text(C));
  await eighteen(boys.c);
  const late = await post(mum, `/api/players/${boys.c.id}/phone/pin`, { pin: "8264" });
  ok("from his birthday a parent chooses his PIN no more", late.error === "player_is_an_adult", JSON.stringify(late));
  await C.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("his phone asks for the one he has, though he typed it a minute ago", await see(C, "pin-input", 20000) && (await tid(C, "os-main").count()) === 0, await text(C));
  await pinIn(C, "7310");
  ok("and then for one of his own, before anything opens", await says(C, "pin-title", "Choose a PIN only you know") && await says(C, "pin-says", "You are 18, so your PIN is yours alone now.") && (await tid(C, "os-main").count()) === 0, await text(C));
  await look(C, '[data-testid="pin-screen"]', "s4-at-eighteen");
  const own = async (pin) => { await tid(C, "his-pin").fill(pin); await tid(C, "his-pin-again").fill(pin); return tap(C, "pin-save"); };
  ok("the same one is not his own", await own("7310") && await says(C, "pin-says", "That is the PIN you have now."), await read(C, "pin-says"));
  ok("nor is an easy one", await own("1234") && await says(C, "pin-says", "Choose one that is harder to guess"), await read(C, "pin-says"));
  ok("his own opens his page", await own("6042") && await inside(C), await text(C));
  await C.goto(`${WEB}/app`, { waitUntil: "networkidle" });
  ok("and he is asked no more", await inside(C), await text(C));
  await man.ctx.close();

  const desk = await phone("/app"), D = desk.page;
  const sheet = async (b) => {
    await go(D, "squad"); await tap(D, `squad-team-${SIDE}`); await afterReads(D, 800);
    await tap(D, `squad-open-${b.id}`); await afterReads(D, 1200);
    await boyAction(D, "edit-profile").first().click({ timeout: 8000 }).catch(() => {}); return see(D, "office-own-signin");
  };
  await signIn(D, "registrar@example.invalid");
  ok("the office opens one who is fifteen: nothing here sets up his phone", await sheet(boys.d) && await until(async () => /./.test(await read(D, "office-own-signin-words"))) && (await tid(D, "office-new-phone").count()) === 0 && (await post(reg, `/api/players/${boys.d.id}/phone/office/code`, { here: true })).error === "not_eighteen", await text(D));
  await eighteen(boys.d);
  await D.goto(`${WEB}/app`, { waitUntil: "networkidle" }); if (!(await see(D, "os-main", 8000))) await signIn(D, "registrar@example.invalid");
  ok("at eighteen it does, with no parent", await sheet(boys.d) && await says(D, "office-new-phone-words", "He is 18, so he needs no parent for this."), await text(D));
  ok("nothing to press before she says that he is there", await tid(D, "office-new-phone-go").isDisabled() && (await post(reg, `/api/players/${boys.d.id}/phone/office/code`, { here: false })).error === "not_here");
  await tid(D, "office-new-phone-here").check();
  ok("a code for his phone", await tap(D, "office-new-phone-go") && await see(D, "office-new-phone-qr"), await text(D));
  await look(D, '[data-testid="office-phone"]', "s4-office-code");
  let url = await tid(D, "office-new-phone-qr").getAttribute("data-url");
  {
    // Two phones open one code at the same moment: one is his. It was not set up with a real key, so the office starts again.
    const c = url.split("#")[1], jwk = { kty: "EC", crv: "P-256", ...(({ x, y }) => ({ x, y }))(generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ format: "jwk" })) };
    const two = await Promise.all([1, 2].map((i) => post(null, "/api/auth/phone/start", { code: c, deviceId: `walk-race-${i}-${RUN}`, stay: { jwk } })));
    ok("one code on two phones at the same moment is one phone", two.filter((r) => r.status === 200).length === 1 && two.filter((r) => r.error === "code_used").length === 1, JSON.stringify(two));
  }
  await D.reload({ waitUntil: "networkidle" }); if (!(await see(D, "os-main", 8000))) await signIn(D, "registrar@example.invalid");
  await sheet(boys.d); await tid(D, "office-new-phone-here").check(); await tap(D, "office-new-phone-go"); await see(D, "office-new-phone-qr");
  url = await tid(D, "office-new-phone-qr").getAttribute("data-url");
  const grown = await phone("/app"), E = grown.page;
  await E.goto("about:blank"); await E.goto(url, { waitUntil: "networkidle" });
  ok("his phone asks to set up his", (await read(E, "phone-start-title")) === "Set up SCRBRD on this phone for Kabelo?", await text(E));
  ok("and he chooses his PIN on it", await tap(E, "phone-start-go") && await says(E, "pin-title", "Choose a PIN only you know", 20000), await text(E));
  await tid(E, "his-pin").fill("5829"); await tid(E, "his-pin-again").fill("5829");
  ok("his page opens", await tap(E, "pin-save") && await inside(E) && await until(async () => (await text(E)).includes("Kabelo")), await text(E));
  ok("the office sees that it did, and no PIN", await until(async () => /He opens his page on his phone with a PIN\./.test(await read(D, "office-phone-words")), 20000) && !(await D.content()).includes("5829"), await text(D));
  await E.goto("about:blank"); await E.goto(url, { waitUntil: "networkidle" });
  ok("the code works once", await says(E, "phone-start-no", "Your page opens on this phone already.") || await says(E, "phone-start-no", "That code has been used."), await text(E));
  await grown.ctx.close(); await desk.ctx.close();

  group("4. A Google account, added later");
  {
    [boys.e] = await q(`insert into player (school_id, team_code, full_name, surname, known_as, squad_no, playing_role, born)
      values ($1, $2, 'Bongani Laterboy', 'Laterboy', 'Bongani', 175, 'batter', (sa_today() - make_interval(years => 13, days => $3))::date) returning id, full_name, known_as as first, surname as last`, [HIL, SIDE, 40 + (Math.floor(Date.now() / 1000) % 280)]);
    for (const k of ["mum", "dad"]) await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
      select r.id, $1, 'parent', 'verified', $2, now(), 'granted', 'popia-2026-01', now() from role_assignment r join app_user u on u.id = r.person_id where u.email = $3`, [boys.e.id, office.id, mail(k)]);
    await q("delete from pupil_claim_wait");
    const his = await phone("/app"), G = his.page, address = `bongani.own.account.${RUN}@example.test`;
    await scan(G, boys.e); await tap(G, "phone-start-go"); await see(G, "pupil-state", 20000);
    ok("his phone is set up by his mother", (await opened(boys.e, "4826")) === true && await see(G, "pin-input", 40000) && await pinIn(G, "4826").then(() => inside(G)), await text(G));
    ok("Settings has the button, and says who is asked first", await go(G, "settings") && await see(G, "my-google-add", 20000) && await tap(G, "my-google-add") && await see(G, "my-google-form") && /Your parents are asked first\. It opens nothing until one of them says yes/.test(await read(G, "my-google-form")), await text(G));
    await look(G, '[data-testid="my-google"]', "s4-add-google");
    nextGoogle = idToken(`boyslater-${RUN}`, address);
    const add = async (pin) => { await tid(G, "my-google-pin").fill(pin); return tap(G, "my-google-go"); };
    ok("not with a wrong PIN", await add("9999") && await says(G, "my-google-said", "That is not your PIN. 4 goes left."), await read(G, "my-google-said"));
    ok("with his own it waits, and shows the address", await add("4826") && await says(G, "my-google-title", "Waiting for your parent") && (await read(G, "my-google-address")) === address, await text(G));
    await look(G, '[data-testid="my-google"]', "s4-google-waits");
    const sent = await q("select u.email, n.body from notification n join app_user u on u.id = n.recipient_id where n.subject_person_id = $1 and n.title = 'Your child asks to add a Google account'", [boys.e.id]);
    ok("both parents are told, and no notice has his name or the whole address", sent.length === 2 && !sent.some((n) => n.body.includes(address) || /Bongani/.test(n.body)), JSON.stringify(sent));

    const other = await phone("/login"), O = other.page;
    const google = async () => { if (!(await see(O, "google-button", 3000))) await O.getByRole("button", { name: /Get Started|Log In/ }).first().click({ timeout: 4000 }).catch(() => {}); return tap(O, "google-button"); };
    ok("signing in with it opens nothing yet, and says so", await google() && await until(async () => (await text(O)).includes("That Google account is not added yet.")) && (await tid(O, "os-main").count()) === 0, await text(O));
    ok("and it made nobody", (await q("select 1 from app_user where email = $1", [address])).length === 0 && (await q("select 1 from auth_identity where provider_uid = $1", [`boyslater-${RUN}`])).length === 0);
    await q("update auth_device_key set pin_at = now() - interval '13 hours' where user_id = $1", [boys.e.user ?? (await q("select id from app_user where player_id = $1", [boys.e.id]))[0].id]);
    await G.goto(`${WEB}/app`, { waitUntil: "networkidle" });
    ok("his PIN goes on working", await see(G, "pin-input", 20000) && await pinIn(G, "4826").then(() => inside(G)), await text(G));

    const hers = await phone("/app"), M = hers.page;
    await signIn(M, mail("mum"));
    if (!(await see(M, "google-ask", 3000))) await go(M, "family");
    ok("his mother is asked about the whole address", await see(M, "google-ask", 20000) && (await read(M, "google-ask-words")) === `Is ${address} Bongani's own Google account?`, await text(M));
    await tid(M, "google-ask").scrollIntoViewIfNeeded(); await look(M, '[data-testid="google-ask"]', "s4-google-parent");
    ok("she says yes", await tap(M, "google-ask-yes") && await says(M, "google-ask-said", "You said yes. Bongani can open his page with that Google account now, and with his PIN as before."), await text(M));
    await hers.ctx.close();
    await O.goto(`${WEB}/login`, { waitUntil: "networkidle" });
    ok("now it opens his page", await google() && await inside(O) && await until(async () => (await text(O)).includes("Bongani")), await text(O));
    ok("one record of him", (await q("select u.email, (select count(*)::int from auth_identity i where i.user_id = u.id) n from app_user u where u.player_id = $1", [boys.e.id])).map((r) => `${r.email} ${r.n}`).join() === `${address} 1`);
    await G.goto(`${WEB}/app`, { waitUntil: "networkidle" }); if (await see(G, "pin-input", 3000)) await pinIn(G, "4826");
    ok("his own phone says that it does", await inside(G) && await go(G, "settings") && await says(G, "my-google-title", "Google opens your page too", 20000) && (await tid(G, "my-google-add").count()) === 0, `${await read(G, "my-google")} ${(await text(G)).slice(0, 200)}`);
    // On the phone he signed in on with Google: kept signed in as any, and asked for the PIN he has when his phone would be.
    await O.goto(`${WEB}/app`, { waitUntil: "networkidle" });
    ok("where he signed in with Google he is still in when he comes back", await inside(O), await text(O));
    await q("update auth_device_key set pin_at = now() - interval '13 hours' where user_id = (select id from app_user where player_id = $1)", [boys.e.id]);
    await O.goto(`${WEB}/app`, { waitUntil: "networkidle" });
    ok("and later it asks for his PIN, as his phone does", await see(O, "pin-input", 20000) && await pinIn(O, "4826").then(() => inside(O)), await text(O));
    await other.ctx.close(); await his.ctx.close();
    // Two parents at the same moment, and two accounts asked for at the same moment.
    const [{ id: him }] = await q("select id from app_user where player_id = $1", [boys.a.id]), { rows: [{ pin_mac: mac }] } = await pool.query("select pin_mac from pupil_pin where user_id = $1", [him]);
    const as = async (who, sql, p) => { const c = await pool.connect(); try { await c.query("begin"); await c.query("select set_config('app.user_id', $1, true)", [who]); const { rows: [r] } = await c.query(sql, p); await c.query("commit"); return r; } catch (e) { await c.query("rollback"); return { reason: e.code }; } finally { c.release(); } };
    const two = await Promise.all([1, 2].map((i) => as(him, "select ok, reason from pupil_google_ask($1, 'google.com', $2, $3)", [mac, `twice-${i}-${RUN}`, `twice.${i}.${RUN}@example.test`])));
    const waits = await q("select id from pupil_google where user_id = $1 and settled_at is null", [him]);
    ok("two asked for at once: one waits", waits.length === 1 && two.every((r) => r.ok), JSON.stringify(two));
    const [mumId, dadId] = await Promise.all(["mum", "dad"].map(async (k) => (await q("select id from app_user where email = $1", [mail(k)]))[0].id));
    const yes = await Promise.all([[mumId, true], [dadId, true], [mumId, false]].map(([who, y]) => as(who, "select ok, reason from pupil_google_say($1, $2)", [waits[0].id, y])));
    ok("three answers at once are one", yes.filter((r) => r.ok).length === 1 && yes.filter((r) => r.reason === "not_permitted").length === 2, JSON.stringify(yes));
  }

  ok("no PIN was written down by the server", !/4826|7310|6042|5829|8264/.test(said));
  ok("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok("the walk ran to its end", false, e.stack);
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) { console.log(`    page ${i}: ${p.url()} ${(await text(p)).replace(/\s+/g, " ").slice(0, 400)}`); if (SHOTS) await p.screenshot({ path: join(SHOTS, `x-stopped-${i}.png`) }).catch(() => {}); }
}
finally {
  await q("delete from stay_switch").catch(() => {});
  await browser.close().catch(() => {});
  srv.kill("SIGKILL"); web.close(); await pool.end().catch(() => {}); await rm(dir, { recursive: true, force: true }).catch(() => {});
}
if (fail) console.log(said.split("\n").filter((l) => /error/i.test(l)).slice(-8).join("\n").slice(-1500));
console.log(`\n${"─".repeat(52)}\nBOYS LATER WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
