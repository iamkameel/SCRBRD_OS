#!/usr/bin/env node
/**
 * The boys' poster, from a wall to his parent's phone, at 390 (views/invitePoster.jsx, auth/ParentCode.jsx,
 * auth/JoinLink.jsx; the poster's day is db/252's, his request db/168's, the switch db/249's). The walk is its own
 * "Google", as tools/smoke-browser-invite.mjs is. Every person is invented.
 *
 *   1. THE OFFICE says which day and gets that day's own poster: the school, the side, the day, one sentence, the code,
 *      three steps, and no name of anybody. The parents' link is another one. Tomorrow's, scanned today, says its day. It prints on one A4 page with nothing else on it, and fills a hall's screen.
 *   2. A BOY scans it, signs in, says who he is, and reads his thanks: the same words for a name on the school's list and
 *      for one that is on nobody's. Then a code for his parent, with nothing about him in it.
 *   3. HIS PARENT scans that, and lands on the right school and side; she types his name and birthday herself.
 *   4. TWO YESES, in either order: his coach confirms him on Squad, where the name and birthday he typed are the school's
 *      record's; his mother, already on SCRBRD, says "Yes, it is him" on her Home; the second of them opens his page on
 *      the phone in his hand, with no second sign-in. A wrong birthday, and none, read the same one sentence to the
 *      coach. "Not him" ends it. Nobody else is asked.
 *   5. THE NEXT MORNING the poster has ended by itself, says which day it was for, and offers him a way on (its day is
 *      moved back; the clock is never touched). Or it is withdrawn THAT EVENING: its code has ended, and the code already on his phone still takes his
 *      parent to sign-up with the school filled in. One shown before he signed in names no school, and
 *      offers her sign-up. An ended link tells a stranger nothing.
 *   6. THE SWITCH OFF: the poster's code goes straight to "Ask your parent to scan this", with no way to sign in, and a
 *      boy already signed in is asked nothing either. His parent still gets through.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-browser-boys-poster.mjs      POSTER_SHOTS=<dir> for pictures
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
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";
import { qrMatrix, qrPath } from "../apps/web/src/lib/qr.js";

const WEB_PORT = port(4397);
const API_PORT = port(8997);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const PHONE = { width: 390, height: 844 }, SMALL = { width: 320, height: 640 }, DESK = { width: 1366, height: 900 };
const HIL = "11111111-1111-1111-1111-111111111111";
const PROJECT = "scrbrd-os-test";
const RUN = Date.now().toString(36);
const SIDE = "U14D";
const SHOTS = process.env.POSTER_SHOTS;

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

const dir = await mkdtemp(join(tmpdir(), "scrbrd-poster-"));
const keyFile = join(dir, "keys.json");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
await writeFile(keyFile, JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "walk-1", alg: "RS256", use: "sig" }] }));
const b64 = (s) => Buffer.from(s).toString("base64url");
const idToken = (uid, email, name = "Walk Parent") => {
  const t = Math.floor(Date.now() / 1000);
  const payload = { iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, email, email_verified: true, name,
    iat: t - 5, exp: t + 3600, auth_time: t - 5, firebase: { sign_in_provider: "google.com" } };
  const input = `${b64(JSON.stringify({ alg: "RS256", kid: "walk-1", typ: "JWT" }))}.${b64(JSON.stringify(payload))}`;
  const s = createSign("RSA-SHA256"); s.update(input);
  return `${input}.${s.sign(privateKey).toString("base64url")}`;
};

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}`, FIREBASE_TEST_KEYS: keyFile, PUBLIC_TRUST_PROXY_HOPS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const built = buildWebForWalk();
ok("the walk's own build is made", built.ok, built.out);
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join(WEB_TEST_ROOT, url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(WEB_TEST_ROOT, "index.html")); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const browser = await chromium.launch({ ...launchOptions() });

const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;
const login = async (email) => (await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-boys-poster" } })).body?.token;

/** A fresh context, with the walk's Google wired in: set `h.next` before pressing the button. */
async function open(path, { viewport = DESK, scheme = "light" } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, permissions: ["clipboard-read", "clipboard-write"], ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const h = { ctx, next: null, requests: [], errors: [], posts: [] };
  await ctx.exposeFunction("__walkGoogle", () => h.next ? { idToken: h.next, email: JSON.parse(Buffer.from(h.next.split(".")[1], "base64url").toString()).email } : null);
  const page = await ctx.newPage();
  watchReads(page);
  h.page = page;
  page.on("pageerror", (e) => h.errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) h.errors.push(m.text()); });
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.origin === API) h.requests.push(`${r.method()} ${u.pathname}`);
    if (r.method() === "POST" && ["/api/requests", "/api/pupil/claim"].includes(u.pathname)) { try { h.posts.push(JSON.parse(r.postData() ?? "{}")); } catch { /* not json */ } }
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)}; window.__SCRBRD_TEST_GOOGLE__ = () => window.__walkGoogle();`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return h;
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (page) => page.$eval("body", (el) => el.innerText);
const click = async (page, id, ms = 5000) => { try { await tid(page, id).click({ timeout: ms }); } catch (e) { return false; } await page.waitForTimeout(300); return true; };
async function devSignIn(h, email) {
  await h.page.getByRole("button", { name: /Get Started|Log In/ }).first().click({ timeout: 4000 }).catch(() => {});
  await h.page.waitForSelector("#login-email", { timeout: 8000 });
  await h.page.locator("#login-email").fill(email);
  await h.page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  await afterReads(h.page, 2500);
  return (await tid(h.page, "os-main").count()) === 1 || (await tid(h.page, "persona-bar").count()) === 1;
}
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
/** Nothing read under 12px, nothing tapped under 44px, no sideways scroll, inside `region`. */
async function floors(page, region) {
  return page.evaluate((region) => {
    const small = [], tiny = [];
    const root = document.querySelector(region);
    if (!root) return { small: ["no such region " + region], tiny: [], wide: false };
    for (const n of [root, ...root.querySelectorAll("*")]) {
      if (n.closest("svg")) continue;
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
      if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type)) ) {
        const r = n.getBoundingClientRect();
        if (r.height && r.height < 43.5) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
      }
    }
    return { small, tiny, wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  }, region);
}

const OFFICE = "registrar@example.invalid", PRINCIPAL = "principal@example.invalid";
const mail = (tag) => `walk.poster.${tag}.${RUN}@example.invalid`;
const google = (tag, name) => idToken(`walk-poster-${tag}-${RUN}`, mail(tag), name);
const wait = (page, id, ms = 10000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
/** What a camera reads off the screen: the code's own address, once the drawing is shown to be that address. */
const scan = async (page, id) => {
  const url = await tid(page, id).getAttribute("data-url"), drawn = await tid(page, id).locator("path").first().getAttribute("d");
  ok(`${id}: the code drawn is the address it says`, drawn === qrPath(qrMatrix(url)).d, url);
  return url;
};
/** The two words on a boy's own screen. */
const hisWords = async (b) => (await tid(b.page, "pupil-words-two").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const pathOf = (url) => { const u = new URL(url); return u.pathname + u.search; };
/** 390 in the dark and the light, 320 in the light, and the floors on each. */
async function look(h, region, name) {
  const was = h.page.viewportSize();
  for (const [tag, size, scheme] of [["390-dark", PHONE, "dark"], ["390-light", PHONE, "light"], ["320-light", SMALL, "light"]]) {
    await h.page.setViewportSize(size); await h.page.emulateMedia({ colorScheme: scheme }); await h.page.waitForTimeout(350);
    const f = await floors(h.page, region);
    ok(`${name}, ${tag}: 12px, 44px, no sideways scroll`, !f.small.length && !f.tiny.length && !f.wide, [...f.small, ...f.tiny, f.wide ? "sideways" : ""].join(" | "));
    if (SHOTS) await h.page.screenshot({ path: join(SHOTS, `${name}-${tag}.png`), fullPage: true });
  }
  await h.page.setViewportSize(was); await h.page.emulateMedia({ colorScheme: null });
}
const phone = { viewport: PHONE, scheme: "dark" };

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await call("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  const boy = (await q(`insert into player (school_id, team_code, full_name, surname, squad_no, playing_role, born)
    values ($1, $2, 'Walk Posterboy', 'Posterboy', 196, 'batter', (sa_today() - make_interval(years => 13, days => 40))::date) returning id, full_name, born::text as born`, [HIL, SIDE]))[0];
  await q(`delete from feature_grant where key = 'pupil_files_himself'`);
  await q(`update team_invite set withdrawn_at = now(), withdrawn_by = made_by, withdrawn_why = 'withdrawn' where school_id = $1 and team_code = $2 and withdrawn_at is null`, [HIL, SIDE]);
  const claimOf = async (tag) => (await q(`select c.typed_name, c.state, c.invite_id from pupil_claim c join app_user u on u.id = c.user_id where u.email = $1`, [mail(tag)]))[0];

  group("1. The office opens the side's poster");
  let POSTER = "", TOK = "", FAMILY = "";
  const dayOf = async (n) => (await q(`select to_char(sa_today() + $1::int, 'FMDay FMDD FMMonth') d, (sa_today() + $1::int)::text iso`, [n]))[0];
  const today = await dayOf(0), tomorrow = await dayOf(1), yesterday = await dayOf(-1), later = await dayOf(9);
  const o = await open("/");
  {
    ok("the office signs in", await devSignIn(o, OFFICE));
    ok("it opens Management, Invite parents", await go(o.page, "management") && await wait(o.page, "mgmt-tab-invites") && await click(o.page, "mgmt-tab-invites"));
    await afterReads(o.page, 1500);
    await o.page.selectOption('[data-testid="invite-side"]', SIDE);
    ok("it makes the side's link", await wait(o.page, "invite-make") && await click(o.page, "invite-make") && await wait(o.page, "invite-qr"), await text(o.page));
    FAMILY = (await tid(o.page, "invite-url").innerText()).trim();
    ok("the poster is another card, and asks which day", await wait(o.page, "poster-card") && (await tid(o.page, "poster-day-says").innerText()) === `It works on ${today.d} only.`, await tid(o.page, "poster-card").innerText());
    await click(o.page, "poster-day-other");
    ok("another day is hers to pick, and nothing is made before she has", await tid(o.page, "poster-make").isDisabled());
    await tid(o.page, "poster-day-date").fill(later.iso);
    ok("...and it says the day in words", (await tid(o.page, "poster-day-says").innerText()) === `It works on ${later.d} only.`);
    await look(o, '[data-testid="poster-card"]', "1-which-day");
    await click(o.page, "poster-day-tomorrow");
    ok("she makes tomorrow's", await click(o.page, "poster-make") && await wait(o.page, "poster-page") && (await tid(o.page, "poster-day").innerText()) === `Works on ${tomorrow.d} only`, await text(o.page));
    const early = await scan(o.page, "poster-qr");
    await click(o.page, "poster-close");
    ok("closed, she is on that poster's own button", /^poster-open-/.test(await o.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) ?? ""));
    const e = await open(pathOf(early), phone);
    ok("scanned today it says its day, with the school and the side, and takes nobody", await wait(e.page, "join-link-words") && (await text(e.page)).includes(`This poster works on ${tomorrow.d}`) && /Hilton College/.test(await tid(e.page, "join-link-school").innerText())
      && (await tid(e.page, "join-link-side").innerText()) === SIDE && (await tid(e.page, "join-link-google").count()) === 0, await text(e.page));
    await look(e, '[data-testid="join-link"]', "1-scanned-early");
    ok("...and is no dead end", await click(e.page, "join-link-parent") && (await scan(e.page, "parent-code-qr")) === `http://localhost:${WEB_PORT}/app?door=parent` && await click(e.page, "parent-code-done")
      && await e.page.getByRole("button", { name: "Sign in and choose your school" }).click().then(() => wait(e.page, "google-button")), await text(e.page));
    await e.ctx.close();
    ok("she takes tomorrow's back, and the parents' link stands", await click(o.page, "poster-withdraw") && await click(o.page, "poster-withdraw-yes") && await tid(o.page, `poster-row-${tomorrow.iso}`).waitFor({ state: "detached", timeout: 8000 }).then(() => true, () => false)
      && (await tid(o.page, "invite-state").getAttribute("data-state")) === "live" && (await tid(o.page, "invite-url").innerText()).trim() === FAMILY, await text(o.page));
    await click(o.page, "poster-day-today");
    ok("she makes today's", await click(o.page, "poster-make") && await wait(o.page, "poster-page"), await text(o.page));
    const t = await tid(o.page, "poster-page").innerText();
    ok("the school, the side, one sentence and three steps", /Hilton College/.test(t) && /U14D|Under 14D/.test(t) && /Scan to get your own\s+sign-in/.test(t) && (await tid(o.page, "poster-page").locator("li").count()) === 3, t);
    const over = await tid(o.page, "poster-page").evaluate((el) => [el, ...el.children].map((x) => x.scrollHeight - x.clientHeight));
    ok("all of it is on the page: nothing runs off the foot", over.every((x) => x <= 1), over.join());
    ok("no name, no list, no count", !/Posterboy|requests|waiting|\d+ (boys|of)/i.test(t), t);
    ok("it says its day, on the paper and beside it, and that it ends by itself", t.includes(`Works on ${today.d} only`) && (await tid(o.page, "poster-says").innerText()).startsWith(`Works on ${today.d} only, and it ends by itself that night.`), await tid(o.page, "poster-says").innerText());
    POSTER = await scan(o.page, "poster-qr");
    TOK = /\/j\/([A-Za-z0-9_-]{22})\?for=pupil$/.exec(POSTER)?.[1] ?? "";
    const made = (await q(`select team_code, purpose, works_on::text from team_invite where token = $1`, [TOK]))[0];
    ok("the code is that day's own link, held up for a boy, and not the parents'", made?.team_code === SIDE && made.purpose === "poster" && made.works_on === today.iso && !FAMILY.includes(TOK), `${POSTER} ${JSON.stringify(made)}`);
    await o.page.emulateMedia({ media: "print" });
    const shown = await o.page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && getComputedStyle(e).visibility === "visible" && !e.closest('[data-testid="poster-page"]') && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !/^(STYLE|SCRIPT)$/.test(e.tagName); }).map((e) => e.textContent.slice(0, 30)));
    ok("on paper, the poster and nothing else", shown.length === 0, shown.join(" | "));
    const pdf = await o.page.pdf({ preferCSSPageSize: true, printBackground: true });
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    ok("...on one page of A4", pages === 1 && /MediaBox\s*\[0 0 59[45](\.\d+)? 84[12](\.\d+)?\]/.test(pdf.toString("latin1")), `${pages} ${/MediaBox[^\]]*\]/.exec(pdf.toString("latin1"))?.[0]}`);
    if (SHOTS) await writeFile(join(SHOTS, "1-poster.pdf"), pdf);
    await o.page.emulateMedia({ media: null });
    if (SHOTS) await tid(o.page, "poster-page").screenshot({ path: join(SHOTS, "1-poster-page.png") });
    await look(o, '[data-testid="poster"]', "1-poster-screen");
    ok("a hall's screen", await click(o.page, "poster-hall") && await wait(o.page, "poster-wall"));
    ok("...with the same code", (await scan(o.page, "poster-wall-qr")) === POSTER);
    const box = await tid(o.page, "poster-wall-qr").boundingBox();
    ok("...as big as the screen allows, and nothing off it", box.height > 400 && box.y >= 0 && box.y + box.height <= DESK.height && box.x + box.width <= DESK.width, JSON.stringify(box));
    if (SHOTS) await o.page.screenshot({ path: join(SHOTS, "1-hall-1366.png") });
    await click(o.page, "poster-wall-close"); await click(o.page, "poster-close");
    ok("closed, she is back on its button", (await tid(o.page, "poster").count()) === 0 && /^poster-open-/.test(await o.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) ?? ""));
    await look(o, '[data-testid="poster-card"]', "1-poster-made");
    ok("no page errors", o.errors.length === 0, o.errors.join(" | "));
  }

  group("2. A boy scans it, says who he is, and shows his parent");
  const thanks = [];
  let PARENT = "";
  for (const [tag, name] of [["listed", boy.full_name], ["nobody", "Nobody Atall"]]) {
    const b = await open(pathOf(POSTER), phone);
    ok(`${tag}: it is headed for him, with the school and the side`, await wait(b.page, "join-link-steps") && /Get your own sign-in/.test(await text(b.page)) && /Hilton College/.test(await text(b.page)), await text(b.page));
    if (tag === "listed") await look(b, '[data-testid="join-link"]', "2-boy-scans");
    b.next = google(tag, "Walk Pupil");
    ok(`${tag}: he signs in`, await click(b.page, "join-link-google") && await wait(b.page, "join-kind-said"), await text(b.page));
    ok(`${tag}: the form is first, and knows the side and that he is a pupil`, /U14D/.test(await tid(b.page, "join-invite").innerText()) && /pupil/i.test(await tid(b.page, "join-kind-said").innerText()) && (await tid(b.page, "join-form-pupil").count()) === 1);
    await click(b.page, "join-pupil-minor");
    ok(`${tag}: his year is a list, with his side chosen, and he is shown no list of boys`, (await b.page.locator('[data-testid="join-pupil-under18"] select').count()) === 1 && (await tid(b.page, "join-pupil-year").inputValue()) === SIDE && !/Posterboy/.test(await text(b.page)));
    if (tag === "listed") await look(b, '[data-testid="join-school"]', "2-boy-form");
    await tid(b.page, "join-pupil-name").fill(name);
    await tid(b.page, "join-pupil-born").fill(boy.born);
    const asked = b.requests.length;
    ok(`${tag}: he sends it`, await click(b.page, "join-pupil-send") && await wait(b.page, "pupil-thanks"), await text(b.page));
    await b.page.waitForTimeout(600);
    const two = await hisWords(b);
    ok(`${tag}: his two words are on his thanks, big enough to hold up`, /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(two) && await tid(b.page, "pupil-words-two").evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) >= 32, two);
    thanks.push((await text(b.page)).replace(/\s+/g, " ").replace(two, "TWO WORDS"));
    ok(`${tag}: nothing was read for his thanks but his own answer`, b.requests.slice(asked).join() === "POST /api/pupil/claim", b.requests.slice(asked).join());
    ok(`${tag}: his request is the school's, through the poster's link`, (await claimOf(tag))?.typed_name === name && !!(await claimOf(tag))?.invite_id, JSON.stringify(await claimOf(tag)));
    if (tag === "listed") await look(b, '[data-testid="pupil-thanks"]', "2-boy-thanks");
    ok(`${tag}: he shows his parent`, await click(b.page, "pupil-thanks-parent") && await wait(b.page, "parent-code-qr"));
    const url = await scan(b.page, "parent-code-qr"), words = await text(b.page);
    ok(`${tag}: the code has nothing of him in it`, url === `http://localhost:${WEB_PORT}/j/${TOK}?for=parent&school=${HIL}`, url);
    ok(`${tag}: ...nor has the screen`, !words.includes(name) && !words.includes(mail(tag)) && !words.includes(boy.born) && /Hilton College/.test(words), words);
    if (tag === "listed") { PARENT = url; await look(b, '[data-testid="parent-code"]', "2-boy-code"); }
    await click(b.page, "parent-code-done"); await click(b.page, "pupil-thanks-done");
    ok(`${tag}: the same two are on his own page`, await wait(b.page, "pupil-words") && (await hisWords(b)) === two);
    ok(`${tag}: his own page has the code too, for later`, await wait(b.page, "pupil-basic") && await click(b.page, "pupil-show-parent") && (await tid(b.page, "parent-code-qr").getAttribute("data-url")) === url);
    if (tag === "listed") { await click(b.page, "parent-code-done"); await look(b, '[data-testid="pupil-basic"]', "2-boy-page"); }
    ok(`${tag}: no page errors`, b.errors.length === 0, b.errors.join(" | "));
    if (tag === "listed") await b.ctx.close(); else thanks.later = b;
  }
  ok("the same thanks, word for word, for a name on the list and for one on nobody's", thanks[0] === thanks[1] && /Your school and your parent will check\. Nothing opens until they do\./.test(thanks[0]), thanks.join(" // "));

  group("3. His parent scans his phone");
  {
    const m = await open(pathOf(PARENT), phone);
    ok("it is headed for her, with the right school and side", await wait(m.page, "join-link-steps") && /Hilton College/.test(await tid(m.page, "join-link-school").innerText()) && (await tid(m.page, "join-link-side").innerText()).trim() === SIDE && /your child/i.test(await text(m.page)), await text(m.page));
    ok("...and nothing of the boy", !/Posterboy|walk\.poster/.test(await text(m.page)));
    await look(m, '[data-testid="join-link"]', "3-parent-scans");
    m.next = google("mum", "Walk Mum");
    await click(m.page, "join-link-google");
    ok("signed in, the parent's form is open with the school and the side", await wait(m.page, "join-form-parent") && /Hilton College.*U14D/.test(await tid(m.page, "join-invite").innerText()), await text(m.page));
    ok("his name and birthday are hers to type", (await tid(m.page, "join-child").inputValue()) === "" && (await tid(m.page, "join-born").inputValue()) === "");
    await look(m, '[data-testid="join-school"]', "3-parent-form");
    await tid(m.page, "join-child").fill(boy.full_name); await m.page.selectOption('[data-testid="join-relationship"]', "Mother"); await tid(m.page, "join-born").fill(boy.born);
    ok("she sends it", await click(m.page, "join-send") && await wait(m.page, "join-sent"), await text(m.page));
    const r = (await q(`select r.role, r.school_id, i.team_code from role_request r join app_user u on u.id = r.person_id left join team_invite i on i.id = r.invite_id where u.email = $1`, [mail("mum")]))[0];
    ok("it is with the right school, through the poster's link", r?.role === "guardian" && r?.school_id === HIL && r?.team_code === SIDE, JSON.stringify(r));
    ok("no page errors", m.errors.length === 0, m.errors.join(" | "));
    await m.ctx.close();
  }

  group("4. That day and that night: two yeses, in either order");
  {
    const PASS = { a: "Walk Alpha", b: "Walk Bravo", c: "Walk Charlie", d: "Walk Delta", e: "Walk Echo", f: "Walk Foxtrot", g: "Walk Golf" };
    const born = (await q(`select (sa_today() - make_interval(years => 13, days => 90))::date::text d, (sa_today() - make_interval(years => 13, days => 91))::date::text w`))[0];
    const ids = {};
    for (const [k, n] of Object.entries(PASS)) ids[k] = (await q(`insert into player (school_id, team_code, full_name, surname, squad_no, playing_role, born) values ($1, $2, $3, $4, $5, 'batter', $6) returning id`, [HIL, SIDE, n, n.split(" ")[1], 210 + Object.keys(ids).length, born.d]))[0].id;
    const [coach] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Walk Coach', 'coach') returning id`, [HIL, mail("coach")]);
    await q(`insert into role_assignment (person_id, role, school_id, team_code, valid_from) values ($1, 'coach', $2, $3, sa_today() - 30)`, [coach.id, HIL, SIDE]);
    const office = (await q(`select id from app_user where email = $1`, [OFFICE]))[0].id;
    // His mother is on SCRBRD already, for three of them: linked, and the terms agreed.
    const [ma] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Walk Mother', 'guardian') returning id`, [HIL, mail("mother")]);
    const [ra] = await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, sa_today() - 30) returning id`, [ma.id, HIL]);
    const [pa] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Walk Father', 'guardian') returning id`, [HIL, mail("father")]);
    const [rp] = await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, sa_today() - 30) returning id`, [pa.id, HIL]);
    await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at) values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [rp.id, ids.a, office]);
    for (const k of ["a", "b", "d", "f"]) await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at) values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [ra.id, ids[k], office]);

    /** He scans, signs in and says who he is; his phone is left on his own page. */
    const boyAsks = async (k, date) => {
      const b = await open(pathOf(POSTER), phone);
      await wait(b.page, "join-link-google"); b.next = google(`boy-${k}`, "Walk Pupil"); await click(b.page, "join-link-google"); await wait(b.page, "join-kind-said"); await click(b.page, "join-pupil-minor");
      await tid(b.page, "join-pupil-name").fill(PASS[k]); if (date) await tid(b.page, "join-pupil-born").fill(date);
      ok(`${PASS[k]} asks`, await click(b.page, "join-pupil-send") && await wait(b.page, "pupil-thanks"), await text(b.page));
      await click(b.page, "pupil-thanks-done"); await wait(b.page, "pupil-words");
      b.words = await hisWords(b);
      b.id = (await q(`select c.id from pupil_claim c join app_user u on u.id = c.user_id where u.email = $1`, [mail(`boy-${k}`)]))[0]?.id;
      return b;
    };
    /** His phone, untouched: it asks again by itself within 20 seconds. */
    const turns = (b, fn, arg) => b.page.waitForFunction(fn, arg, { timeout: 40000 }).then(() => true, () => false);
    const state = (b, s) => turns(b, (x) => document.querySelector('[data-testid="pupil-basic"]')?.getAttribute("data-state") === x, s);
    const hisOwn = (b) => turns(b, () => !document.querySelector('[data-testid="pupil-basic"]') && !!document.querySelector('[data-testid="persona-bar"], [data-testid="os-main"]'));
    const signedIn = (b) => b.requests.filter((r) => /^POST \/api\/auth\/(firebase|google|exchange)/.test(r)).length;

    const A = await boyAsks("a", born.d), B = await boyAsks("b", born.d), C = await boyAsks("c", born.w), E = await boyAsks("e", null);
    const c = await open("/", phone);
    ok("his coach signs in, and opens his side's boys on Squad", await devSignIn(c, mail("coach")) && await go(c.page, "squad") && await wait(c.page, "squad-invite-open") && /boys to confirm/.test(await tid(c.page, "squad-invite-open").innerText()) && await click(c.page, "squad-invite-open") && await wait(c.page, `boy-to-confirm-${A.id}`), await text(c.page));
    const list = await tid(c.page, "boys-to-confirm").innerText();
    ok("he reads the names they typed, and no birthday or address", ["a", "b", "c", "e"].map((k) => PASS[k]).every((n) => list.includes(n)) && !/@|\d{4}-\d{2}|20\d\d/.test(list), list);
    ok("he is offered no poster to make", (await tid(c.page, "poster-make").count()) === 0 && (await tid(c.page, "poster-card").count()) === 1);
    ok("nor any boy's two words, and he is asked for them", ![A, B, C, E].some((h) => list.toLowerCase().includes(h.words.toLowerCase())) && /What does his phone say\?/.test(list) && /Read them off his phone yourself\. If he rings you, be sure it's his voice\. Never take them by message\./.test(list), list);
    await look(c, '[data-testid="squad-invite"]', "4-coach-list");
    // What one phone says is no use for another; the first two letters bring the word up to tap.
    await tid(c.page, `boy-words-${A.id}`).fill(B.words); await c.page.selectOption(`[data-testid="boy-pick-${A.id}"]`, ids.a); await click(c.page, `boy-confirm-${A.id}`);
    ok("another boy's words are refused, with two goes left, and he stays on the list", await c.page.locator(`[data-testid="boy-to-confirm-${A.id}"] [role="alert"]`).filter({ hasText: "2 more tries" }).waitFor({ timeout: 8000 }).then(() => true, () => false), await tid(c.page, `boy-to-confirm-${A.id}`).innerText());
    {
      const [one, two] = A.words.toLowerCase().split(" "), box = tid(c.page, `boy-words-${A.id}`);
      for (const w of [one, two]) { let k = 1; do { const was = (await box.inputValue()).replace(/[A-Za-z]*$/, ""); await box.fill(was + w.slice(0, k)); await c.page.waitForTimeout(60); k++; } while (k < w.length && !(await tid(c.page, `boy-words-${A.id}-${w}`).count())); await tid(c.page, `boy-words-${A.id}-${w}`).click(); }
      ok("a letter or two, and a tap, for each word", (await box.inputValue()) === A.words && await tid(c.page, `boy-confirm-${A.id}`).isEnabled(), await box.inputValue());
    }
    const confirm = async (h, k) => { await tid(c.page, `boy-words-${h.id}`).fill(h.words); await c.page.selectOption(`[data-testid="boy-pick-${h.id}"]`, ids[k]); await click(c.page, `boy-confirm-${h.id}`); await tid(c.page, `boy-to-confirm-${h.id}`).waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
      return (await tid(c.page, "boy-confirm-said").filter({ hasText: PASS[k] }).innerText().catch(() => "")).replace(`${PASS[k]}: `, ""); };

    // The school's yes first, then hers.
    ok("he confirms the first, whose name and birthday match", (await confirm(A, "a")) === "Confirmed. His own page opens when his parent says yes too.", await text(c.page));
    const wrong = await confirm(C, "c"), none = await confirm(E, "e");
    ok("a wrong birthday, and none, read the same: the office will answer", wrong === "SCRBRD can't match this one: the office will answer." && none === wrong, `${wrong} // ${none}`);
    await look(c, '[data-testid="boys-to-confirm"]', "4-coach-said");
    ok("...and he has had his one go at each", (await tid(c.page, `boy-to-confirm-${C.id}`).count()) === 0 && (await tid(c.page, `boy-to-confirm-${E.id}`).count()) === 0 && (await tid(c.page, `boy-to-confirm-${B.id}`).count()) === 1);
    ok("the first boy's phone says so by itself, and is still not open", await state(A, "recognised"), await text(A.page));
    const plain = async (h, name) => (await tid(h.page, "pupil-state").innerText()).replace(/\s+/g, " ").replace(name, "").replace(h.words, "");
    ok("...and the other two read what every waiting boy reads", await state(C, "with_office") && (await plain(C, PASS.c)) === (await plain(E, PASS.e)), `${await tid(C.page, "pupil-state").innerText()} // ${await tid(E.page, "pupil-state").innerText()}`);
    await look(A, '[data-testid="pupil-basic"]', "4-boy-known");

    const m = await open("/", phone);
    ok("his mother signs in at home", await devSignIn(m, mail("mother")) && await wait(m.page, "signin-ask"), await text(m.page));
    const ask = m.page.locator('[data-testid="signin-ask"]');
    const asked = await ask.allInnerTexts();
    ok("she is asked about her own two, and nobody else's", asked.length === 2 && asked.some((t) => t.includes(`Somebody signed in as ${PASS.a} at Hilton College`) && t.includes("Is this him?")) && asked.some((t) => t.includes(PASS.b)) && !/Charlie|Echo|Delta|Posterboy/.test(asked.join()), asked.join(" // "));
    ok("nor is either phone's word on hers", ![A, B].some((h) => asked.join().toLowerCase().includes(h.words.toLowerCase())) && asked.every((t) => /What does his phone say\?/.test(t) && /Never take them by message/.test(t)));
    ok("she is told that the school's yes was not in person, of the one it has said yes to", asked.filter((t) => /The school has said yes, but not in person/.test(t)).length === 1 && asked.find((t) => /not in person/.test(t)).includes(PASS.a), asked.join(" // "));
    await look(m, '[data-testid="family-home"]', "4-mother-asked");
    const says = async (name, words) => { const card = ask.filter({ hasText: name }); await card.getByTestId("signin-ask-two").fill(words); await card.getByTestId("signin-ask-yes").click(); };
    ok("with no words there is no yes to press", await ask.filter({ hasText: PASS.a }).getByTestId("signin-ask-yes").isDisabled());
    await says(PASS.a, B.words);
    ok("the wrong two are refused, and nothing opens", await wait(m.page, "signin-ask-problem") && /isn't what his phone says.*2 more tries/.test(await tid(m.page, "signin-ask-problem").innerText()) && (await tid(A.page, "pupil-basic").count()) === 1, await text(m.page));
    await look(m, '[data-testid="family-home"]', "4-mother-wrong");
    const before = signedIn(A);
    // He is writing to the safeguarding officers when the second yes comes: his words are never taken from under him.
    ok("he opens the form to raise a concern", await click(A.page, "pupil-raise") && await wait(A.page, "sg-account"));
    await tid(A.page, "sg-account").fill("Walk words, half written");
    ok("she says yes, and reads that it is open", await says(PASS.a, A.words).then(() => wait(m.page, "signin-ask-done")) && /own page is open on his phone/.test(await tid(m.page, "signin-ask-said").innerText()), await text(m.page));
    await A.page.waitForTimeout(24000);
    ok("what he is writing is still there", (await tid(A.page, "sg-account").inputValue().catch(() => "gone")) === "Walk words, half written");
    await A.page.getByRole("button", { name: "Cancel" }).click(); await wait(A.page, "pupil-basic");
    ok("the second yes opens his page on the phone in his hand", await hisOwn(A), await text(A.page));
    await afterReads(A.page, 1500);
    ok("...with no second sign-in, and it is his", signedIn(A) === before && before === 1 && /Alpha/.test(await text(A.page)), `${before} ${signedIn(A)} ${await text(A.page)}`);
    await look(A, "body", "4-boy-in");

    // Hers first, then the school's.
    ok("of the other she says yes first, and is told the school is still to come", await says(PASS.b, B.words).then(() => wait(m.page, "signin-ask-waits")) && /opens once the school has said yes too/.test(await tid(m.page, "signin-ask-waits").innerText()), await text(m.page));
    await look(m, '[data-testid="family-home"]', "4-mother-waits");
    ok("...and it has not opened him", (await tid(B.page, "pupil-basic").count()) === 1);
    ok("his coach confirms him", (await confirm(B, "b")) === "Confirmed. His own page opens when his parent says yes too.");
    ok("...and his page opens, on the phone in his hand", await hisOwn(B) && signedIn(B) === 1, await text(B.page));

    // Somebody else, in her other son's name.
    const Dd = await boyAsks("d", born.d);
    await m.page.reload({ waitUntil: "networkidle" }); if (!(await wait(m.page, "signin-ask", 4000))) await devSignIn(m, mail("mother"));
    ok("somebody signs in as her third, and it is on Family too", await wait(m.page, "signin-ask") && await go(m.page, "family") && await wait(m.page, "signin-ask"), await text(m.page));
    ok("\"Not him\" is asked once more, and says what it does", await click(m.page, "signin-ask-no") && /safeguarding officers are told/.test(await tid(m.page, "signin-ask").innerText()));
    await look(m, '[data-testid="signin-ask"]', "4-mother-not-him");
    ok("...and ends it", await click(m.page, "signin-ask-no-yes") && await wait(m.page, "signin-ask-done") && /turned away/.test(await tid(m.page, "signin-ask-said").innerText()) && (await tid(m.page, "signin-ask").count()) === 0, await text(m.page));
    ok("that phone reads that the school has answered, and not who said it", await state(Dd, "declined") && !/parent said|mother/i.test(await tid(Dd.page, "pupil-state").innerText()), await text(Dd.page));
    // His father said nothing, and reads which account it opened for. He shuts it.
    const f = await open("/", phone);
    ok("his father signs in, and is told his page opened, and for which account", await devSignIn(f, mail("father")) && await wait(f.page, "signin-opened") && /Alpha's own page opened on/.test(await tid(f.page, "signin-opened").innerText())
      && / at \d\d:\d\d[\s\S]*for the account wal\.\.\.@example\.invalid[\s\S]*Ask him whether his page opened today/.test(await tid(f.page, "signin-opened").innerText()) && !(await text(f.page)).includes(mail("boy-a")), await text(f.page));
    await look(f, '[data-testid="family-home"]', "4-father-opened");
    const told = (await q(`select title, body from notification where recipient_id = $1 order by published_at desc limit 1`, [pa.id]))[0];
    ok("his notice names no child", told?.title === "Your child's own page has opened" && !/Alpha|Walk/.test(told.body), JSON.stringify(told));
    ok("\"Not him\" is asked once more", await click(f.page, "signin-opened-no") && /shuts Walk Alpha's page|shuts Alpha's page/.test(await tid(f.page, "signin-opened").innerText()), await tid(f.page, "signin-opened").innerText());
    await look(f, '[data-testid="signin-opened"]', "4-father-not-him");
    ok("...and it is shut at once", await click(f.page, "signin-opened-no-yes") && await wait(f.page, "signin-ask-done") && /no longer opens/.test(await tid(f.page, "signin-ask-said").innerText())
      && (await q(`select count(*)::int n from role_assignment a join app_user u on u.id = a.person_id where u.email = $1 and a.active`, [mail("boy-a")]))[0].n === 0, await text(f.page));
    const shut = await q(`select n.recipient_id, n.body from notification n where n.title = 'Your child''s own page was shut' and n.subject_person_id = $1`, [ids.a]);
    ok("his mother is told that it was shut, by a parent or guardian, and no name", shut.length === 1 && shut[0].recipient_id === ma.id && /by a parent or guardian today/.test(shut[0].body) && !/Walk|Alpha/.test(shut[0].body), JSON.stringify(shut));
    ok("the office is told who shut it", (await q(`select body from notification where school_id = $1 and title = 'A pupil''s page was shut by his family' order by published_at desc limit 1`, [HIL]))[0]?.body.startsWith("Walk Father says"));

    // An account the office adds by hand: his mother reads which, its whole address, and her yes to it opens it. With no parent on SCRBRD, a second person.
    const live = async (tag) => (await q(`select count(*)::int n from assignment_subject g join role_assignment a on a.id = g.assignment_id join app_user u on u.id = a.person_id where u.email = $1 and g.relationship = 'self' and g.consent_state = 'granted'`, [mail(tag)]))[0].n === 1;
    const byHand = async (k, more = {}) => call("/api/users", { method: "POST", token: await login(OFFICE), body: { email: mail(`hand-${k}`), name: PASS[k], role: "player", schoolId: HIL, teamCode: SIDE, playerId: ids[k], ...more } });
    const hf = await byHand("f", { formOnFile: true, formSignedBy: "Walk Mother" });
    ok("the office adds one by hand, with the form, and is told that his parent says yes to it first", hf.status === 200 && hf.body?.pageWaits === "parent" && !(await live("hand-f")), JSON.stringify(hf));
    await m.page.reload({ waitUntil: "networkidle" }); if (!(await wait(m.page, "signin-ask", 4000))) await devSignIn(m, mail("mother"));
    ok("his mother is asked about that account, by its whole address, and for no words", await wait(m.page, "signin-ask") && (await tid(m.page, "signin-ask").innerText()).includes(`Is ${mail("hand-f")} Walk Foxtrot's own account?`) && /B Naicker at Hilton College added it/.test(await tid(m.page, "signin-ask").innerText())
      && (await tid(m.page, "signin-ask-two").count()) === 0, await text(m.page));
    await look(m, '[data-testid="family-home"]', "4-mother-added");
    ok("...and her yes opens it", await click(m.page, "signin-ask-yes") && await wait(m.page, "signin-ask-done") && /own page is open on his phone/.test(await tid(m.page, "signin-ask-said").innerText()) && await live("hand-f"), await text(m.page));
    const hg = await byHand("g", { formOnFile: true, formSignedBy: "Walk Guardian" });
    ok("with no parent on SCRBRD, a second person at the school is next", hg.status === 200 && hg.body?.pageWaits === "second" && !(await live("hand-g")), JSON.stringify(hg));
    const pr = await open("/", phone);
    ok("the principal is asked, on Today", await devSignIn(pr, PRINCIPAL) && await wait(pr.page, "ask-open-page_second", 15000) && await click(pr.page, "ask-open-page_second") && await wait(pr.page, "second-page-row"), await text(pr.page));
    const page2 = pr.page.locator('[data-testid="second-page-row"]').filter({ hasText: "Golf" });
    ok("...with the boy, the address and who did the first half", /B Naicker added the account and recorded the signed form, signed by Walk Guardian/.test(await page2.innerText()) && !(await page2.innerText()).includes(mail("hand-g")), await page2.innerText());
    await look(pr, '[data-testid="asks-mine"]', "4-second-page");
    ok("...and a yes opens it", await page2.getByTestId("second-page-yes").click().then(() => wait(pr.page, "second-page-said")) && await live("hand-g"), await text(pr.page));

    // A teacher the office linked as a parent by hand: the safeguarding officer says yes too, on Today.
    const [te] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Walk Teacher', 'coach') returning id`, [HIL, mail("teacher")]);
    await q(`insert into role_assignment (person_id, role, school_id, team_code, valid_from) values ($1, 'assistantcoach', $2, 'U15A', sa_today() - 30)`, [te.id, HIL]);
    const put = await call("/api/users", { method: "POST", token: await login(OFFICE), body: { userId: te.id, name: "Walk Teacher", role: "guardian", schoolId: HIL, playerId: ids.e } });
    ok("the office links a teacher as a parent, and is told it waits", put.status === 200 && put.body?.waits === true, JSON.stringify(put));
    const d = await open("/", phone);
    ok("the safeguarding officer is asked, on Today", await devSignIn(d, "dso@example.invalid") && await wait(d.page, "ask-open-link_second", 15000) && await click(d.page, "ask-open-link_second") && await wait(d.page, "second-person-row"), await text(d.page));
    const mine = d.page.locator('[data-testid="second-person-row"]').filter({ hasText: "Walk Teacher" });
    ok("...by name, with the boy, who linked them and what they do here", /Is Walk Teacher a parent of Walk Echo\?/.test(await mine.innerText()) && /Assistant Coach/.test(await mine.innerText()) && !(await mine.innerText()).includes(mail("teacher")), await mine.innerText());
    await look(d, '[data-testid="asks-mine"]', "4-second-person");
    ok("...and says yes", await mine.getByTestId("second-person-yes").click().then(() => wait(d.page, "second-person-said")) && (await q(`select g.verification_state s from assignment_subject g join role_assignment a on a.id = g.assignment_id where a.person_id = $1 and a.role = 'guardian'`, [te.id]))[0]?.s === "verified", await text(d.page));
    // She suspends him: the link stands as it was until she pauses it.
    await q(`with n as (insert into notification (school_id, scope_level, kind, title, body) values ($1, 'school', 'system', 'Walk', 'Walk') returning id)
      insert into safeguarding_suspension (person_id, school_id, held_at, set_by, notice_id) select $2, $1, $1, (select id from app_user where email = 'dso@example.invalid'), n.id from n`, [HIL, te.id]);
    const linkIs = async () => (await q(`select g.verification_state s from assignment_subject g join role_assignment a on a.id = g.assignment_id where a.person_id = $1 and a.role = 'guardian'`, [te.id]))[0]?.s;
    ok("she suspends him, and his own child's link is as it was", await go(d.page, "safeguarding") && await wait(d.page, "sg-stop-link", 15000) && /The stop leaves these as they are/.test(await tid(d.page, "sg-stop-links").first().innerText()) && await linkIs() === "verified", await text(d.page));
    const his = d.page.locator('[data-testid="sg-stopped"]').filter({ hasText: "Walk Teacher" });
    await look(d, '[data-testid="sg-stopped-now"]', "4-stop-links");
    await his.getByTestId("sg-link-pause").click();
    ok("she pauses it, and the page keeps who and when", await his.getByTestId("sg-stop-link-word").filter({ hasText: /Paused by .* on / }).waitFor({ timeout: 10000 }).then(() => true, () => false) && await linkIs() === "pending", await his.innerText());
    await look(d, '[data-testid="sg-stopped-now"]', "4-stop-paused");
    await his.getByTestId("sg-link-stand").click();
    ok("...and lets it stand again", await his.getByTestId("sg-stop-link-word").filter({ hasText: /Let stand by .* on / }).waitFor({ timeout: 10000 }).then(() => true, () => false) && await linkIs() === "verified", await his.innerText());
    await q(`update safeguarding_suspension set lifted_at = now(), lifted_by = set_by, lift_note = 'Walk done' where person_id = $1`, [te.id]);
    const all = [A, B, C, Dd, E, c, m, f, d, pr];
    ok("no page errors", all.every((h) => !h.errors.length), all.flatMap((h) => h.errors).join(" | "));
    for (const h of all) await h.ctx.close();
  }

  group("5. The next morning it has ended by itself; or that evening it is withdrawn");
  {
    // Its day is moved back, never the clock.
    const day = (d) => q(`update team_invite set works_on = $2::date, ends_on = $2::date where token = $1`, [TOK, d]);
    await day(yesterday.iso);
    const m = await open(pathOf(POSTER), phone);
    ok("the next morning it says which day it was for, and names no school", await wait(m.page, "join-link-words") && (await text(m.page)).includes(`This code was for ${yesterday.d}`) && !/Hilton|U14D/.test(await text(m.page)) && (await tid(m.page, "join-link-google").count()) === 0, await text(m.page));
    await look(m, '[data-testid="join-link"]', "4-next-morning");
    ok("...with a code for his parent, and a way to sign in without it", await click(m.page, "join-link-parent") && (await scan(m.page, "parent-code-qr")) === `http://localhost:${WEB_PORT}/app?door=parent` && await click(m.page, "parent-code-done")
      && await m.page.getByRole("button", { name: "Sign in and choose your school" }).click().then(() => wait(m.page, "google-button")), await text(m.page));
    ok("no page errors", m.errors.length === 0, m.errors.join(" | "));
    await m.ctx.close();
    const f = await open(new URL(FAMILY).pathname, phone);
    ok("the parents' link is as it was", await wait(f.page, "join-link-google"), await text(f.page));
    await f.ctx.close();
    await day(today.iso);
    await afterReads(o.page, 500);
    ok("the office withdraws it", await click(o.page, "poster-withdraw") && await click(o.page, "poster-withdraw-yes") && await tid(o.page, `poster-row-${today.iso}`).waitFor({ state: "detached", timeout: 8000 }).then(() => true, () => false));
    const late = await open(pathOf(POSTER), phone);
    ok("the poster's code has ended, in words", await wait(late.page, "join-link-words") && /This link has ended/.test(await text(late.page)) && (await tid(late.page, "join-link-google").count()) === 0);
    await late.ctx.close();
    // The code on his phone since this morning, scanned at home tonight.
    const h = await open(pathOf(PARENT), phone);
    ok("the code on his phone since this morning still takes his parent on", await wait(h.page, "google-button") && !/has ended/.test(await text(h.page)), `${h.page.url()} ${await text(h.page)}`);
    h.next = google("home", "Walk Home");
    await click(h.page, "google-button");
    ok("...to sign-up, with the school filled in", await wait(h.page, "join-named-school") && /Hilton College/.test(await tid(h.page, "join-named-school").innerText()) && (await tid(h.page, "join-form-parent").count()) === 1 && !/has ended/.test(await text(h.page)), await text(h.page));
    await look(h, '[data-testid="join-school"]', "4-parent-tonight");
    await tid(h.page, "join-child").fill(boy.full_name); await h.page.selectOption('[data-testid="join-relationship"]', "Mother");
    ok("she sends it", await click(h.page, "join-send") && await wait(h.page, "join-sent"), await text(h.page));
    const hr = (await q(`select r.role, r.school_id, r.invite_id from role_request r join app_user u on u.id = r.person_id where u.email = $1`, [mail("home")]))[0];
    ok("...to the right school, and to no side's link", hr?.role === "guardian" && hr?.school_id === HIL && hr?.invite_id === null, JSON.stringify(hr));
    ok("no page errors", h.errors.length === 0, h.errors.join(" | "));
    await h.ctx.close();
    // Signed in already when she scans it: signed out by the reload, and on a phone that stays signed in.
    for (const [tag, stays] of [["again", false], ["kept", true]]) {
      if (stays) await q(`insert into stay_switch (one) values (true) on conflict do nothing`);
      const a = await open("/", phone);
      await a.page.getByRole("button", { name: /Get Started|Log In/ }).first().click({ timeout: 4000 }).catch(() => {});
      await wait(a.page, "google-button");
      if (stays) { await wait(a.page, "keep-me"); await tid(a.page, "keep-me").check(); }
      a.next = google(tag, "Walk Aunt"); await click(a.page, "google-button"); await wait(a.page, "no-school-title");
      await a.page.goto(PARENT, { waitUntil: "networkidle" });
      if (!stays) { ok("signed out by the reload, she is at the sign-in page and not at an ended link", await wait(a.page, "google-button") && !/has ended/.test(await text(a.page)), await text(a.page)); await click(a.page, "google-button"); }
      ok(`${stays ? "on a phone that stays signed in" : "signed in again"}, the school is filled in, as a parent, and no word of an ended link`, await wait(a.page, "join-named-school")
        && /Hilton College/.test(await tid(a.page, "join-named-school").innerText()) && await wait(a.page, "join-form-parent") && !/has ended/.test(await text(a.page)), `${a.page.url()} ${await text(a.page)}`);
      if (stays) ok("...with no second sign-in", (await tid(a.page, "google-button").count()) === 0);
      ok("no page errors", a.errors.length === 0, a.errors.join(" | "));
      await a.ctx.close();
    }
    await q(`delete from stay_switch`);
    // Shown before he signed in: no school was known to put in it.
    const bare = `/j/${TOK}?for=parent`, n = await open(bare, phone);
    ok("a code that names no school says the link has ended, and offers sign-up", await wait(n.page, "join-link-choose") && /This link has ended/.test(await text(n.page)) && !/Hilton|U14D/.test(await text(n.page)), await text(n.page));
    await look(n, '[data-testid="join-link"]', "4-ended-choose");
    ok("...which opens as a parent's, to choose the school", await click(n.page, "join-link-choose") && await wait(n.page, "google-button"), n.page.url());
    n.next = google("choose", "Walk Choose");
    await click(n.page, "google-button");
    ok("...with the schools to pick from", await wait(n.page, `join-school-${HIL}`) && (await tid(n.page, "join-named-school").count()) === 0 && !/has ended/.test(await text(n.page)), await text(n.page));
    await click(n.page, `join-school-${HIL}`);
    ok("...and the parent's form after it", await wait(n.page, "join-form-parent"));
    await n.ctx.close();
    ok("the server says nothing of whose link it was", JSON.stringify(Object.keys((await call(`/api/join/${TOK}`)).body).sort()) === '["state","words"]');
    const w = await open(`/j/${TOK}?for=parent&school=${"9".repeat(8)}-9999-9999-9999-${"9".repeat(12)}`, phone);
    await wait(w.page, "google-button"); w.next = google("made-up", "Walk Madeup"); await click(w.page, "google-button");
    ok("a school that isn't one chooses none", await wait(w.page, `join-school-${HIL}`) && (await tid(w.page, "join-named-school").count()) === 0 && (await tid(w.page, "join-form-parent").count()) === 0, await text(w.page));
    await w.ctx.close();
    const b = thanks.later;
    await click(b.page, "parent-code-done"); await click(b.page, "pupil-show-parent");
    await b.page.waitForFunction(() => /door=parent/.test(document.querySelector('[data-testid="parent-code-qr"]')?.getAttribute("data-url") ?? ""), null, { timeout: 8000 }).catch(() => {});
    const url = await scan(b.page, "parent-code-qr");
    ok("his parent's code opens the school's own sign-up now", url === `http://localhost:${WEB_PORT}/app?door=parent&school=${HIL}`, url);
    await b.ctx.close();
    const d = await open(pathOf(url), phone);
    ok("his father lands on the sign-in page", await wait(d.page, "google-button"), await text(d.page));
    d.next = google("dad", "Walk Dad");
    await click(d.page, "google-button");
    ok("...and then on the right school, as a parent", await wait(d.page, "join-named-school") && /Hilton College/.test(await tid(d.page, "join-named-school").innerText()) && (await tid(d.page, "join-form-parent").count()) === 1, await text(d.page));
    ok("the school has left the address", !/school=/.test(d.page.url()), d.page.url());
    await look(d, '[data-testid="join-school"]', "4-parent-school");
    await tid(d.page, "join-child").fill("Somebody Else"); await d.page.selectOption('[data-testid="join-relationship"]', "Father");
    ok("he sends it", await click(d.page, "join-send") && await wait(d.page, "join-sent"), await text(d.page));
    ok("no page errors", d.errors.length === 0, d.errors.join(" | "));
    await d.ctx.close();
  }

  group("6. The switch off: a parent starts it");
  {
    const claims = async () => (await q(`select count(*)::int n, md5(string_agg(c::text, '' order by c.id)) s from pupil_claim c`))[0], people = async () => (await q(`select count(*)::int n from app_user`))[0].n;
    const off = await call("/api/admin/modules/pupil_files_himself/grant", { method: "POST", token: await login("owner@example.invalid"), body: { schoolId: HIL, granted: false, reason: `The walk: a parent starts it ${RUN}` } });
    ok("the platform turns it off for the school", off.status === 200, JSON.stringify(off));
    const before = JSON.stringify([await claims(), await people()]);
    await o.page.reload(); await devSignIn(o, OFFICE); await go(o.page, "management"); await click(o.page, "mgmt-tab-invites"); await afterReads(o.page, 1500);
    await o.page.selectOption('[data-testid="invite-side"]', SIDE);
    await wait(o.page, "poster-make"); await click(o.page, "poster-make"); await wait(o.page, "poster-page");
    ok("a poster made now sends him to his parent", /Scan, then show your\s+parent/.test(await tid(o.page, "poster-page").innerText()) && !/Sign in|sign-in/.test(await tid(o.page, "poster-page").innerText()), await tid(o.page, "poster-page").innerText());
    if (SHOTS) await tid(o.page, "poster-page").screenshot({ path: join(SHOTS, "5-poster-page-off.png") });
    const url = await tid(o.page, "poster-qr").getAttribute("data-url");
    const b = await open(pathOf(url), phone);
    ok("he scans it, and is asked nothing: the code for his parent, and no way to sign in", await wait(b.page, "parent-code-qr") && /Ask your parent to scan this/.test(await text(b.page)) && (await b.page.locator("button, input").count()) === 0, await text(b.page));
    await b.page.waitForTimeout(400);
    ok("...nothing was sent", b.requests.every((r) => /^GET \/api\/(join\/|health)/.test(r)), b.requests.join(" | "));
    await look(b, '[data-testid="parent-code"]', "5-ask-your-parent");
    const theirs = await scan(b.page, "parent-code-qr");
    await b.ctx.close();
    ok("...and nothing is kept: no request, no account", JSON.stringify([await claims(), await people()]) === before, JSON.stringify([await claims(), await people()]));
    const p = await open(pathOf(theirs), phone);
    p.next = google("gran", "Walk Gran");
    ok("his parent still gets through", await wait(p.page, "join-link-google") && await click(p.page, "join-link-google") && await wait(p.page, "join-form-parent"), await text(p.page));
    await p.ctx.close();
    // Somebody already signed in with no school, by the ordinary form.
    const s = await open("/");
    await s.page.getByRole("button", { name: /Get Started|Log In/ }).first().click({ timeout: 4000 }).catch(() => {});
    await wait(s.page, "google-button"); s.next = google("late", "Walk Late"); await click(s.page, "google-button");
    await wait(s.page, `join-school-${HIL}`); await click(s.page, `join-school-${HIL}`); await click(s.page, "join-kind-pupil"); await click(s.page, "join-pupil-minor");
    ok("a boy signed in already is asked nothing at that school", await wait(s.page, "join-pupil-parent-starts") && (await tid(s.page, "join-pupil-name").count()) === 0 && (await tid(s.page, "join-pupil-send").count()) === 0, await text(s.page));
    ok("...and shows his parent the code", await click(s.page, "join-pupil-ask-parent") && (await scan(s.page, "parent-code-qr")).endsWith(`door=parent&school=${HIL}`));
    ok("no page errors", !b.errors.length && !s.errors.length && !o.errors.length, [...b.errors, ...s.errors, ...o.errors].join(" | "));
    await s.ctx.close();
  }
  await o.ctx.close();
} catch (e) {
  fail++; console.error(e);
} finally {
  await q(`delete from feature_grant where key = 'pupil_files_himself'`).catch(() => {});
  await q(`delete from stay_switch`).catch(() => {});
  await browser.close().catch(() => {});
  apiProc.kill("SIGKILL"); web.close(); await pool.end().catch(() => {});
  await rm(dir, { recursive: true, force: true });
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-1200));
console.log(`\n${"─".repeat(52)}\nBOYS' POSTER WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
