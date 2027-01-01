#!/usr/bin/env node
/**
 * A parent signing up from home, on three people's phones at 390 (db/266, docs/design/BOY_NO_EMAIL.md, slice 3): hers,
 * his, and the second person's at the school. Every person is invented.
 *
 *   1. THE OFFICE prints letters home for the side: one A4 page a boy, his own code, no other boy and no date of birth on
 *      it; whoever can't have one is named, with what to do.
 *   2. SHE SCANS HIS LETTER, signs in with Google, and is asked which child she is here for. A boy the school hasn't got,
 *      a wrong date of birth and the right one read the same and take the same time. She reads nothing of him.
 *   3. THE SECOND PERSON is asked on Today: what ties her to him and what is missing. Whoever printed the letter can't answer.
 *   4. SHE IS LET IN: his father is told with it; she reads the terms, agrees, and gives him his own sign-in.
 *   5. HIS PAGE OPENS on his own phone, with a PIN.
 *   6. A NO says to come to the office with her ID, and names nobody.
 *   7. SOMEBODY AT THE SCHOOL ALREADY, a coach, taps the link, and is asked the same on Today.
 *   8. AT ONCE: one letter used by two people, four askings together, two second persons together.
 *   9. THE SWITCH is off: the link opens the ordinary sign-up, and there are no letters.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-browser-parent-home.mjs      PARENT_HOME_SHOTS=<dir> for pictures
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { generateKeyPairSync, createSign } from "node:crypto";
import pg from "pg";
import { appUrl, ownerUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

refuseUnlessLocal("smoke-browser-parent-home");
const WEB_PORT = port(4523), API_PORT = port(8983), API = `http://127.0.0.1:${API_PORT}`, WEB = `http://localhost:${WEB_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".map": "application/json" };
const HIL = "11111111-1111-1111-1111-111111111111", SIDE = "U14E", RUN = Date.now().toString(36), PROJECT = "scrbrd-os-test", SHOTS = process.env.PARENT_HOME_SHOTS, FONTS = process.env.PARENT_HOME_FONTS;
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d === "" ? "" : `— ${String(d).replace(/\s+/g, " ").slice(0, 500)}`); } };
const group = (t) => console.log("\n" + t);

const dir = await mkdtemp(join(tmpdir(), "scrbrd-parent-home-")), keyFile = join(dir, "keys.json");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
await writeFile(keyFile, JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "walk-1", alg: "RS256", use: "sig" }] }));
const b64 = (s) => Buffer.from(s).toString("base64url");
const idToken = (uid, email, name) => {
  const t = Math.floor(Date.now() / 1000);
  const input = `${b64(JSON.stringify({ alg: "RS256", kid: "walk-1", typ: "JWT" }))}.${b64(JSON.stringify({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, email, email_verified: true, name,
    iat: t - 5, exp: t + 3600, auth_time: t - 5, firebase: { sign_in_provider: "google.com" } }))}`;
  const s = createSign("RSA-SHA256"); s.update(input);
  return `${input}.${s.sign(privateKey).toString("base64url")}`;
};
let said = "";
const srv = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key",
  WEB_ORIGIN: WEB, FIREBASE_TEST_KEYS: keyFile, PUBLIC_TRUST_PROXY_HOPS: "0" }, stdio: ["ignore", "pipe", "pipe"] });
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
const fonts = FONTS ? await readFile(FONTS, "utf8") : null;

const call = async (path, { method = "GET", token, body } = {}) => {
  const at = Date.now();
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, body: (() => { try { return JSON.parse(text); } catch { return null; } })(), ms: Date.now() - at };
};
const login = async (email) => (await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: `walk-${email}`.slice(0, 60) } })).body?.token;
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const see = (page, id, ms = 12000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
const read = (page, id) => tid(page, id).first().innerText().then((s) => s.replace(/\s+/g, " ").trim(), () => "");
const until = async (fn, ms = 12000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await fn().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return !!(await fn().catch(() => false)); };
const tap = async (page, id) => { try { await tid(page, id).first().click({ timeout: 8000 }); return true; } catch { return false; } };
const text = (page) => page.$eval("body", (el) => el.innerText).catch(() => "");
const floors = (page, region) => page.evaluate((region) => {
  const small = [], tiny = [], root = document.querySelector(region);
  if (!root) return ["no such region " + region];
  for (const n of [root, ...root.querySelectorAll("*")]) {
    if (n.closest("svg") || n.closest(".hl-page")) continue;
    const cs = getComputedStyle(n), own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (own && cs.display !== "none" && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
    if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
      const r = n.getBoundingClientRect(); if (r.height && r.height < 43.5) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
    }
  }
  return [...small, ...tiny, ...(document.documentElement.scrollWidth > window.innerWidth + 1 ? ["sideways"] : [])];
}, region);
const errors = [];
/** 390 in both themes and 320 in the light, and the floors on each. `el`: the picture is of this part alone. */
async function look(page, region, name, el = false) {
  const was = page.viewportSize();
  for (const [tag, width, height, colorScheme] of [["390-dark", 390, 844, "dark"], ["390-light", 390, 844, "light"], ["320-light", 320, 640, "light"]]) {
    await page.setViewportSize({ width, height }); await page.emulateMedia({ colorScheme }); await page.waitForTimeout(350);
    const f = await floors(page, region);
    ok(`${name}, ${tag}: 12px, 44px, no sideways scroll`, f.length === 0, f.join(" | "));
    if (SHOTS && width === 390) await (el ? page.locator(region).first() : page).screenshot({ path: join(SHOTS, `s3-${name}-${tag}.png`), fullPage: !el && !region.includes("sheet") });
  }
  await page.setViewportSize(was); await page.emulateMedia({ colorScheme: null });
}
async function phone(path, { google = null } = {}) {
  const ctx = await browser.newContext({ colorScheme: "light", reducedMotion: "reduce", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1 });
  await offline(ctx);
  if (fonts) await ctx.route(/fonts\.googleapis/, (r) => r.fulfill({ contentType: "text/css", body: fonts }));
  await ctx.exposeFunction("__walkGoogle", () => (google ? { idToken: idToken(google.uid, google.email, google.name), email: google.email } : null));
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)}; window.__SCRBRD_TEST_GOOGLE__ = () => window.__walkGoogle();`);
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  await page.goto(WEB + path, { waitUntil: "networkidle" });
  return page;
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
const mail = (k) => `walk.parenthome.${k}.${RUN}@example.invalid`;
const told = async (k, like) => Number((await q("select count(*) n from notification n join app_user u on u.id = n.recipient_id where u.email = $1 and n.title ilike $2", [k.includes("@") ? k : mail(k), like]))[0].n);
/** A new day: nobody has asked yet today. */
const newDay = () => q("with a as (update parent_asking set asked_at = asked_at - interval '1 day' returning 1) delete from pupil_claim_wait where what = 'home'");
const fill = async (page, name, born, code = null) => { await tid(page, "parent-home-name").fill(name); await tid(page, "parent-home-born").fill(born); if (code !== null) await tid(page, "parent-home-code").fill(code); };

try {
  await until(async () => (await fetch(`${API}/api/health`).then((r) => r.json())).db === "ok", 20000);
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  const boys = {};
  for (const [k, first, no] of [["a", "Sipho", 181], ["b", "Themba", 182], ["c", "Lwazi", 183]])
    [boys[k]] = await q(`insert into player (school_id, team_code, full_name, surname, known_as, squad_no, playing_role, born)
      values ($1, $2, $3, 'Homeboy', $4, $5, 'batter', (sa_today() - make_interval(years => 13, days => $6))::date) returning id, full_name, known_as, born::text as born, to_char(born, 'FMDD FMMonth YYYY') as said`, [HIL, SIDE, `${first} Homeboy`, first, no, 40 + no]);
  const [grown] = await q(`insert into player (school_id, team_code, full_name, surname, known_as, squad_no, playing_role, born) values ($1, $2, 'Grown Homeboy', 'Homeboy', 'Grown', 184, 'batter', (sa_today() - interval '18 years 2 days')::date) returning id`, [HIL, SIDE]);
  const [registrar] = await q("select id from app_user where email = 'registrar@example.invalid'");
  // His father is his parent already.
  const [dad] = await q("insert into app_user (school_id, email, name, role) values ($1, $2, 'Vusi Homeboy', 'guardian') returning id", [HIL, mail("dad")]);
  const [dr] = await q("insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, sa_today() - 30) returning id", [dad.id, HIL]);
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at) values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [dr.id, boys.a.id, registrar.id]);
  // His coach, whose own boy is Lwazi.
  const [coach] = await q("insert into app_user (school_id, email, name, role) values ($1, $2, 'Bheki Homeboy', 'coach') returning id", [HIL, mail("coach")]);
  await q("insert into role_assignment (person_id, role, school_id, team_code, valid_from) values ($1, 'coach', $2, $3, sa_today() - 200)", [coach.id, HIL, SIDE]);
  await q("insert into auth_identity (user_id, provider, provider_uid, email_at_link, linked_how) values ($1, 'google.com', $2, $3, 'new_account')", [coach.id, `ph-coach-${RUN}`, mail("coach")]);
  await q("insert into stay_switch select where not exists (select 1 from stay_switch)");
  await q("insert into feature_grant (key, school_id, granted, note) values ('parent_from_home', $1, true, 'smoke-browser-parent-home: a walk') on conflict (key, school_id) do update set granted = true, note = excluded.note", [HIL]);

  group("1. The office prints the letters home");
  const O = await phone("/app");
  ok("the registrar opens Invite parents", await signIn(O, "registrar@example.invalid") && await go(O, "management") && await tap(O, "mgmt-tab-invites") && await see(O, "invite-panel"), await text(O));
  const office = await login("registrar@example.invalid");
  await O.selectOption('[data-testid="invite-side"]', SIDE).catch(() => {});
  ok("before there is a link there are no letters", await see(O, "invite-make") && (await tid(O, "home-letters").count()) === 0, await text(O));
  ok("a link, and then the letters are offered", await tap(O, "invite-make") && await see(O, "letters-ask"), await text(O));
  ok("who gets one, and who doesn't", await tap(O, "letters-ask") && await see(O, "letters-make") && (await read(O, "letters-make")) === "Print 3 letters" && /Grown Homeboy.*18 or older/.test(await read(O, "letters-none")) && /Print letters home for U14E\?/.test(await read(O, "home-letters")), await read(O, "home-letters"));
  await look(O, '[data-testid="home-letters"]', "O5-letters-home", true);
  ok("three pages", await tap(O, "letters-make") && await see(O, "letters-sheet") && (await tid(O, "letter-page").count()) === 3, await text(O));
  const pages = await tid(O, "letter-page").evaluateAll((els) => els.map((e) => ({ text: e.innerText.replace(/\s+/g, " "), code: e.querySelector('[data-testid="letter-code"]')?.textContent, url: e.querySelector('[data-testid="letter-qr"]')?.getAttribute("data-url") })));
  const his = pages.find((p) => p.text.includes("Sipho")) ?? pages[0];
  ok("each names its own boy and no other", ["Sipho", "Themba", "Lwazi"].every((n) => pages.filter((p) => p.text.includes(n)).length === 1) && !pages.some((p) => p.text.includes("Grown")), JSON.stringify(pages.map((p) => p.text)));
  ok("no date of birth on any, nor in its square", pages.every((p) => !Object.values(boys).some((b) => p.text.includes(b.said) || p.text.includes(b.born) || p.url.includes(b.born))));
  ok("its own code, in the square after the #", new Set(pages.map((p) => p.code)).size === 3 && pages.every((p) => p.url.endsWith(`?for=parent#${p.code.replace(" ", "")}`) && p.url.startsWith(`${WEB}/j/`)), JSON.stringify(pages.map((p) => p.url)));
  await look(O, '[data-testid="letters-sheet"]', "O5-letters-sheet");
  const pdf = await O.pdf({ preferCSSPageSize: true, printBackground: true });
  ok("it prints on three A4 pages and no more", (pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length === 3 && /\/MediaBox\s*\[\s*0 0 59[45](\.\d+)? 84[12]/.test(pdf.toString("latin1")), (pdf.toString("latin1").match(/\/MediaBox[^\]]*\]/g) ?? []).join(" "));
  await O.setViewportSize({ width: 794, height: 1123 }); await O.emulateMedia({ media: "print", colorScheme: "light" }); await O.waitForTimeout(400);
  const fit = await tid(O, "letter-page").first().evaluate((page) => {
    const P = page.getBoundingClientRect(), X = P.left + P.width / 2, Y = P.top + P.height / 2, out = [];
    const box = (s) => page.querySelector(s).getBoundingClientRect();
    for (const s of [".hl-qr", ".hl-code b"]) { const r = box(s); if ((r.left < X && r.right > X) || (r.top < Y && r.bottom > Y)) out.push(`${s} on a fold`); }
    const parts = [".hl-top", ".hl-words", ".hl-qr", ".hl-steps", ".hl-foot"].map((s) => [s, box(s)]);
    for (let i = 1; i < parts.length; i++) if (parts[i][1].top < parts[i - 1][1].bottom - 1) out.push(`${parts[i][0]} over ${parts[i - 1][0]}`);
    for (const e of page.querySelectorAll("p,h3,li,b,span")) { const r = e.getBoundingClientRect(); if (r.right > P.right || r.bottom > P.bottom + 1) out.push(`${e.textContent.slice(0, 20)} runs off`); if (parseFloat(getComputedStyle(e).fontSize) < 14 && e.textContent.trim()) out.push(`${e.textContent.slice(0, 20)} ${getComputedStyle(e).fontSize}`); }
    const w = box(".hl-words"), last = page.querySelector(".hl-words").lastElementChild.getBoundingClientRect(); if (last.bottom > w.bottom + 1) out.push("the words run into the square");
    if (box(".hl-code b").right > box(".hl-foot").right + 1) out.push("the code runs into the margin");
    return out;
  });
  ok("on paper: the square and the code clear of the folds, nothing over anything, nothing too small", fit.length === 0, fit.join(" | "));
  if (SHOTS) { await tid(O, "letter-page").first().screenshot({ path: join(SHOTS, "s3-letter-as-it-prints.png") }); await writeFile(join(SHOTS, "s3-letters.pdf"), pdf); }
  await O.emulateMedia({ media: null, colorScheme: null }); await O.setViewportSize({ width: 390, height: 844 });
  await tap(O, "letters-close");

  group("2. She scans his letter");
  const at = new URL(his.url), code = his.code.replace(" ", "");
  const H = await phone(at.pathname + at.search + at.hash, { google: { uid: `ph-mum-${RUN}`, email: mail("mum"), name: "Nomsa Homeboy" } });
  ok("the side's own page, headed for her", await see(H, "join-link-google") && (await read(H, "join-link-side")) === SIDE && /Your child plays here/.test(await text(H)) && !/Homeboy/.test(await text(H)), await text(H));
  ok("signed in, she is asked one thing", await tap(H, "join-link-google") && await see(H, "parent-home-ask", 20000) && /Which child are you here for\?/.test(await read(H, "parent-home-ask")) && (await tid(H, "join-school").count()) === 0, await text(H));
  ok("the letter's code is there, and nothing of his", (await tid(H, "parent-home-code").inputValue()) === `${code.slice(0, 4)} ${code.slice(4)}` && !/Sipho|Homeboy, U/.test(await text(H)), await text(H));
  await look(H, '[data-testid="parent-home-ask"]', "J1-which-child");
  ok("nothing typed: said", await tap(H, "parent-home-send") && /name and surname/.test(await read(H, "parent-home-problem")));
  await fill(H, "Nobody Atall", boys.a.born, "");
  const card = async () => (await read(H, "parent-home-asked")).replace(/Nobody Atall|Sipho Homeboy/g, "X");
  ok("a boy the school hasn't got: the school has been asked", await tap(H, "parent-home-send") && await see(H, "parent-home-row") && /The school has been asked/.test(await read(H, "parent-home-row")), await text(H));
  const miss = await card();
  await tap(H, "parent-home-again"); await see(H, "parent-home-ask");
  await q("delete from parent_asking where person_id = (select id from app_user where email = $1)", [mail("mum")]);
  await fill(H, "Sipho Homeboy", boys.a.born, code);
  ok("the right one, with his letter: the same words", await tap(H, "parent-home-send") && await until(async () => (await card()) === miss), `${miss} / ${await card()}`);
  await look(H, '[data-testid="pending-requests"]', "J3-asked");
  const [asking] = await q("select a.id, a.born_right, a.letter_said, a.player_id, to_jsonb(a)::text as all from parent_asking a join app_user u on u.id = a.person_id where u.email = $1 and a.state = 'waiting'", [mail("mum")]);
  ok("kept: which boy, and that both agreed; not the date she typed", asking?.player_id === boys.a.id && asking.born_right && asking.letter_said === "right" && !asking.all.includes(boys.a.born), JSON.stringify(asking));
  const mum = (await call("/api/auth/dev-login", { method: "POST", body: { email: mail("mum"), deviceId: "walk-mum" } })).body?.token;
  const him = [`/api/read/players`, `/api/read/matches`, `/api/read/child_links`, `/api/players/${boys.a.id}/own-signin`];
  const gets = await Promise.all(him.map((p) => call(p, { token: mum })));
  ok("she reads nothing of him", gets.every((r) => !/Sipho|Homeboy/.test(r.text)) && (await call("/api/parent-askings", { token: mum })).body?.rows?.length === 0, gets.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(" | "));
  ok("and the terms to read while she waits", await see(H, "waiting-terms-open"), await text(H));

  // How long an answer takes, a boy the school has beside one it hasn't, in turn.
  const TOKEN = at.pathname.split("/").pop(), took = { hit: [], miss: [] }, bodies = new Set();
  for (let i = 0; i < 12; i++) {
    const hit = i % 2 === 0;
    await q("delete from pupil_claim_wait where what = 'home'"); await q("delete from parent_asking where person_id = $1", [coach.id]);
    const r = await call(`/api/join/${TOKEN}/child`, { method: "POST", token: await login(mail("coach")), body: hit ? { name: "Themba Homeboy", born: boys.b.born } : { name: `Nobody ${i}`, born: "2012-02-03" } });
    took[hit ? "hit" : "miss"].push(r.ms); bodies.add(`${r.status} ${r.text}`);
  }
  const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`  a boy the school has: ${took.hit.join(", ")} ms; one it hasn't: ${took.miss.join(", ")} ms`);
  ok("the same answer, in the same time", bodies.size === 1 && [...bodies][0] === '200 {"ok":true}' && Math.abs(mid(took.hit) - mid(took.miss)) < 40 && Math.min(...took.hit, ...took.miss) >= 690, `${[...bodies].join(" ")} ${mid(took.hit)} ${mid(took.miss)}`);
  await q("delete from parent_asking where person_id = $1", [coach.id]);

  group("3. The second person at the school");
  const asked = (await q("select u.email from ask_open(now(), null) o join app_user u on u.id = o.person_id where o.kind = 'parent_home' and o.item_id = $1", [asking.id])).map((r) => r.email);
  ok("somebody is asked at once, and never whoever printed it", asked.length >= 1 && !asked.includes("registrar@example.invalid"), asked.join(" "));
  const own = (await call("/api/parent-askings", { token: office })).body?.rows?.find((r) => r.id === asking.id);
  ok("whoever printed it may say neither, and reads why", own && !own.mayYes && !own.mayNo && /You printed the letter/.test(own.detail) && (await call(`/api/parent-askings/${asking.id}`, { method: "POST", token: office, body: { yes: true } })).status === 403, JSON.stringify(own));
  const S = await phone("/app");
  ok("it is on Today", await signIn(S, asked[0]) && await see(S, "ask-open-parent_home", 15000) && await tap(S, "ask-open-parent_home") && await see(S, "home-parent-row"), await text(S));
  const row = S.locator('[data-testid="home-parent-row"]', { hasText: "Nomsa Homeboy" });
  const r0 = await row.innerText().then((s) => s.replace(/\s+/g, " "), () => "");
  ok("who she is, her whole address, which boy, and what ties her to him", r0.startsWith("Is Nomsa Homeboy a parent of Sipho Homeboy?") && r0.includes(mail("mum")) && /date of birth they gave is his/.test(r0) && /Not on the school's list/.test(r0) && /Has his letter, printed on/.test(r0) && !r0.includes(boys.a.said), r0);
  await look(S, '[data-testid="asks-mine"]', "O1-second-person", true);

  group("4. She is let in");
  ok("the second person's yes", await row.getByTestId("home-parent-yes").click().then(() => until(async () => /agrees the terms next/.test(await read(S, "home-parent-said"))), () => false), await text(S));
  await look(S, '[data-testid="asks-mine"]', "O1-let-in", true);
  ok("his father is told with it", await told("dad", "A parent or guardian was linked") === 1);
  const hour = Number((await q("select extract(hour from now() at time zone 'Africa/Johannesburg')::int as h"))[0].h);
  ok("she is told by day, and not by night", await told("mum", "The school has answered your request") === (hour >= 6 && hour < 21 ? 1 : 0), hour);
  ok("her page says so by itself", await until(async () => /The school said yes/.test(await read(H, "parent-home-row")), 45000), await text(H));
  await look(H, '[data-testid="parent-home-asked"]', "J3-yes");
  ok("she still reads nothing of his", !(await call("/api/read/matches", { token: mum })).text.includes("Sipho") && !/Sipho/.test((await call("/api/read/players", { token: mum })).text));
  ok("one tap, and the terms are what she reads", await tap(H, "parent-home-open") && await until(async () => (await H.locator('[data-testid="family-gate-read"]').count()) > 0 || (await tid(H, "os-main").count()) > 0, 20000) && await go(H, "family") && await see(H, "family-gate-read"), await text(H));
  await look(H, `[data-testid="family-gate-${boys.a.id}"]`, "J2-terms");
  await tap(H, "family-gate-read"); await see(H, "family-terms-text");
  await tid(H, "family-terms-text").evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event("scroll")); });
  ok("she agrees, and his section opens", await H.locator('[data-testid="family-terms-agree"]:not([disabled])').click({ timeout: 8000 }).then(() => see(H, `family-open-signin-${boys.a.id}`, 20000), () => false), await text(H));
  if (SHOTS) for (const c of ["dark", "light"]) { await H.emulateMedia({ colorScheme: c }); await H.waitForTimeout(500); await H.screenshot({ path: join(SHOTS, `s3-family-after-${c}.png`) }); }
  ok("and she may give him his own sign-in", await tap(H, `family-open-signin-${boys.a.id}`) && await see(H, "boys-phone-give") && (await read(H, "boys-phone-give")) === "Give Sipho his own sign-in", await text(H));

  group("5. His own phone, and his page");
  ok("no email: a code for his camera", await tap(H, "boys-phone-give") && await tap(H, "his-phone-no-email") && await see(H, "his-phone-qr"), await text(H));
  const hisUrl = new URL(await tid(H, "his-phone-qr").getAttribute("data-url"));
  const B = await phone(hisUrl.pathname + hisUrl.hash);
  ok("his phone: two words", await tap(B, "phone-start-go") && await see(B, "pupil-words-two", 20000), await text(B));
  const words = (await read(B, "pupil-words-two")).toLowerCase();
  ok("she types them and a PIN", await see(H, "his-words", 30000) && await (async () => { await tid(H, "his-words").fill(words); await tid(H, "his-pin").fill("4826"); await tid(H, "his-pin-again").fill("4826"); return tap(H, "his-phone-yes"); })() && await see(H, "his-phone-done"), await text(H));
  ok("he types it", await see(B, "pin-input", 40000) && await tid(B, "pin-input").fill("4826").then(() => see(B, "pupil-words-two", 20000)), await text(B));
  const now = (await read(B, "pupil-words-two")).toLowerCase();
  const claims = (await call(`/api/pupil-claims?schoolId=${HIL}`, { token: office })).body?.rows ?? [], claim = claims.find((c) => JSON.stringify(c).includes("Sipho Homeboy"));
  const yes = await call(`/api/pupil-claims/${claim?.id}/recognise`, { method: "POST", token: office, body: { playerId: boys.a.id, words: now } });
  ok("the office sees his phone and says yes", yes.status === 200, `${yes.status} ${yes.text}`);
  ok("his page opens", await until(async () => (await tid(B, "os-main").count()) === 1 || (await tid(B, "persona-bar").count()) === 1, 45000), await text(B));
  await afterReads(B, 3000);
  if (SHOTS) for (const c of ["dark", "light"]) { await B.emulateMedia({ colorScheme: c }); await B.waitForTimeout(500); await B.screenshot({ path: join(SHOTS, `s3-his-page-${c}.png`) }); }

  group("6. A no");
  const X = await phone(`${at.pathname}?for=parent`, { google: { uid: `ph-other-${RUN}`, email: mail("other"), name: "Zanele Other" } });
  ok("somebody else, with no letter, asks for Themba", await tap(X, "join-link-google") && await see(X, "parent-home-ask", 20000) && (await fill(X, "Themba Homeboy", boys.b.born), true) && await tap(X, "parent-home-send") && await see(X, "parent-home-row"), await text(X));
  // Nobody printed her a letter, so the office itself is asked about her.
  const T = await phone("/app");
  ok("the office is asked", await signIn(T, "registrar@example.invalid") && await see(T, "ask-open-parent_home", 15000) && await tap(T, "ask-open-parent_home"), await text(T));
  const row2 = T.locator('[data-testid="home-parent-row"]', { hasText: "Zanele Other" });
  ok("the card says what is missing, and there is no yes to press", await row2.waitFor({ timeout: 12000 }).then(() => true, () => false) && /Nothing ties them to him yet/.test(await row2.innerText()) && (await row2.getByTestId("home-parent-yes").count()) === 0, await text(T));
  await look(T, '[data-testid="asks-mine"]', "O1-nothing-ties", true);
  ok("No, asked twice", await row2.getByTestId("home-parent-no").click().then(() => tap(T, "home-parent-no-yes"), () => false) && await until(async () => /come to the office with their ID/.test(await read(T, "home-parent-said"))), await text(T));
  ok("she is told to come with her ID, and not who said so", await until(async () => /The school said no.*Go to the school office with your ID\./.test(await read(X, "parent-home-row")), 45000) && !/Sarah|Themba Homeboy, U/.test(await read(X, "parent-home-asked")), await text(X));
  await look(X, '[data-testid="pending-requests"]', "J3-no");

  group("7. Somebody at the school already");
  const C = await phone(at.pathname, { google: { uid: `ph-coach-${RUN}`, email: mail("coach"), name: "Bheki Homeboy" } });
  ok("a coach who taps it is asked the same, on Today", await tap(C, "join-link-google") && await see(C, "parent-home-ask", 25000), await text(C));
  await look(C, '[data-testid="parent-home-ask"]', "J1-at-the-school", true);
  await fill(C, "Lwazi Homeboy", boys.c.born, pages.find((p) => p.text.includes("Lwazi")).code);
  ok("asked", await tap(C, "parent-home-send") && /The school has been asked/.test(await until(() => see(C, "parent-home-row", 3000)).then(() => read(C, "parent-home-row"))), await text(C));
  const two = await login(asked[0]), coachs = (await call("/api/parent-askings", { token: two })).body?.rows?.find((r) => r.asks === "Bheki Homeboy");
  const waits = await call(`/api/parent-askings/${coachs?.id}`, { method: "POST", token: two, body: { yes: true } });
  ok("the yes waits for the safeguarding officer, and he reads nothing as a parent", waits.body?.waits === true && (await q("select g.verification_state from assignment_subject g join role_assignment a on a.id = g.assignment_id where a.person_id = $1 and g.player_id = $2", [coach.id, boys.c.id]))[0]?.verification_state === "pending", `${waits.text} ${JSON.stringify(coachs)}`);

  group("8. At once");
  await newDay();
  const people = {};
  for (const k of ["p1", "p2"]) { const [u] = await q("insert into app_user (email, name, role) values ($1, $2, 'none') returning id", [mail(k), `Race ${k}`]); people[k] = u.id; await q("insert into auth_identity (user_id, provider, provider_uid, email_at_link, linked_how) values ($1, 'google.com', $2, $3, 'new_account')", [u.id, `ph-${k}-${RUN}`, mail(k)]); }
  const tok = { p1: await login(mail("p1")), p2: await login(mail("p2")) }, his2 = { name: "Themba Homeboy", born: boys.b.born, code: pages.find((p) => p.text.includes("Themba")).code };
  const both = await Promise.all(["p1", "p2"].map((k) => call(`/api/join/${TOKEN}/child`, { method: "POST", token: tok[k], body: his2 })));
  const used = await q("select letter_said, count(*)::int as n from parent_asking where person_id = any($1) group by 1 order by 1", [Object.values(people)]);
  ok("one letter, two people at once: both read the same, and one has used it", both.every((r) => r.text === '{"ok":true}') && JSON.stringify(used) === '[{"letter_said":"ended","n":1},{"letter_said":"right","n":1}]', `${both.map((r) => r.text)} ${JSON.stringify(used)}`);
  await newDay();
  const four = await Promise.all([1, 2, 3, 4, 5].map((i) => call(`/api/join/${TOKEN}/child`, { method: "POST", token: tok.p1, body: { name: `Nobody ${"abcde"[i - 1]}`, born: "2012-02-03" } })));
  ok("five askings together: three, and no more", four.filter((r) => r.status === 200).length === 3 && four.filter((r) => r.body?.error === "try_tomorrow").length === 2, four.map((r) => r.text).join(" "));
  const [link] = (await q("select id from team_invite where token = $1", [TOKEN]));
  const prints = await Promise.all([1, 2, 3].map(() => call(`/api/invites/${link.id}/letters`, { method: "POST", token: office })));
  ok("print pressed three times at once: one code a boy, and never the used one", prints.every((r) => r.status === 200 && r.text === prints[0].text)
    && Number((await q("select count(*) n from (select player_id from team_invite where of_invite = $1 and purpose = 'home' and home_letter_live(id) group by 1 having count(*) > 1) x", [link.id]))[0].n) === 0
    && !prints[0].text.includes(his2.code.replace(" ", "")) && !prints[0].text.includes(his2.code), prints.map((r) => `${r.status} ${r.text.slice(0, 200)}`).join(" | "));
  const [w] = await q("select id from parent_asking where letter_said = 'right' and person_id = any($1)", [Object.values(people)]);
  const second = [two, await login(asked[0] === "principal@example.invalid" ? "sarah@example.invalid" : "principal@example.invalid")];
  const race = await Promise.all([true, false].map((y, i) => call(`/api/parent-askings/${w.id}`, { method: "POST", token: second[i], body: { yes: y } })));
  ok("two second persons at once, a yes and a no: one of them", race.filter((r) => r.status === 200).length === 1 && race.filter((r) => r.body?.error === "already_answered").length === 1, race.map((r) => r.text).join(" "));

  group("9. The switch is off");
  await q("delete from feature_grant where key = 'parent_from_home'");
  const Z = await phone(at.pathname, { google: { uid: `ph-z-${RUN}`, email: mail("z"), name: "Ordinary Person" } });
  ok("the link opens the ordinary sign-up", await tap(Z, "join-link-google") && await see(Z, "join-school", 20000) && (await tid(Z, "parent-home-ask").count()) === 0, await text(Z));
  ok("no letters, and no asking", (await call(`/api/schools/${HIL}/invites`, { token: office })).body?.home === undefined && (await call(`/api/join/${TOKEN}/child`, { method: "POST", token: tok.p2, body: his2 })).body?.error === "link_ended");

  ok("no name, date or code was written down by the server", !/Homeboy|Nomsa/.test(said) && !said.includes(boys.a.born) && !said.includes(code));
  ok("no page errors", errors.length === 0, errors.join(" | "));
  void grown;
} catch (e) {
  ok("the walk ran to its end", false, e.stack);
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) { console.log(`    page ${i}: ${p.url()} ${(await text(p)).replace(/\s+/g, " ").slice(0, 300)}`); if (SHOTS) await p.screenshot({ path: join(SHOTS, `x-stuck-${i}.png`) }).catch(() => {}); }
} finally {
  await q("delete from stay_switch").catch(() => {}); await q("delete from feature_grant where key = 'parent_from_home'").catch(() => {});
  await browser.close().catch(() => {});
  srv.kill("SIGKILL"); web.close(); await pool.end().catch(() => {}); await rm(dir, { recursive: true, force: true }).catch(() => {});
}
if (fail) console.log(said.split("\n").filter((l) => /error|→/i.test(l)).slice(-8).join("\n").slice(-1500));
console.log(`\n${"─".repeat(52)}\nPARENT FROM HOME WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
