#!/usr/bin/env node
/**
 * A first-aider, for one match (db/239; docs/design/FIRST_AIDER.md, slice 1), on phones 390 wide, each from signing in.
 *
 *   1. Off until the safeguarding officer agrees: the director can put nobody on, and asks her. She reads the page, can't
 *      agree without the school's sentence, and does with it.
 *   2. The director puts one on. Not herself. Not without a certificate, nor with one that runs out before the match
 *      ends, each refused in its own words. A second one too; the officer hears of both and takes the second off.
 *   3. WALK A, with signal. He signs in with Google, says he understands, and taps: a boy, hurt, a knock to the head (the
 *      school's sentence), back on (the sentence again), an ambulance (asked first) and its undo. A visiting boy: "Tell
 *      his coach", and nothing is written. No phone number and no health detail reaches his phone.
 *   4. Who was told: his mother, the coach, the physio, the officer with no name, a team-mate nothing. The coach has the
 *      same buttons.
 *   5. WALK B, no signal before the first tap: kept with its times, counted, then sent once: one record, each notice
 *      once. The coach can't take it back over the first-aider's knock to the head, and is told whom to ask; the physio
 *      does; what has ended is still there to read.
 *   5b. A tap the server refuses is put before him with "Tell his coach now", on both teams and once he is taken off. The
 *      officer takes him off: off the screen, no way back on until she allows it, and then only by the director.
 *   6. His hours end with the phone in his hand: the names go, and nothing reads after.
 *
 *   pnpm build && node tools/run-smoke-api.mjs --browser browser-first-aid
 * Screenshots go to $FIRST_AID_SHOTS (default: ./first-aid-shots), in both themes; and his screen at 320 with text a third larger.
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { generateKeyPairSync, createSign } from "node:crypto";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { HURT, playToday, earlierToday } from "./fixture-hurt.mjs";
import { destByWord } from "./walk-nav.mjs";
import { openDetails, pickTab } from "./walk-tabs.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5398);
const API_PORT = port(8905);
const API = `http://127.0.0.1:${API_PORT}`;
const SHOTS = process.env.FIRST_AID_SHOTS || "first-aid-shots";
const PROJECT = "scrbrd-os-test";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 700)}` : ""); } };
const group = (t) => console.log("\n" + t);

// The walk's own "Google": the server accepts what this key signs, for the walk's project alone.
const dir = await mkdtemp(join(tmpdir(), "scrbrd-first-aid-"));
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
await writeFile(join(dir, "keys.json"), JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "walk-1", alg: "RS256", use: "sig" }] }));
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const idToken = (uid, email, name) => {
  const t = Math.floor(Date.now() / 1000);
  const input = `${b64({ alg: "RS256", kid: "walk-1", typ: "JWT" })}.${b64({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, email, email_verified: true, name, iat: t - 5, exp: t + 3600, auth_time: t - 5, firebase: { sign_in_provider: "google.com" } })}`;
  const s = createSign("RSA-SHA256"); s.update(input);
  return `${input}.${s.sign(privateKey).toString("base64url")}`;
};

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}`, FIREBASE_TEST_KEYS: join(dir, "keys.json"), PUBLIC_TRUST_PROXY_HOPS: "0" },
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

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });
/** @param {{ google?: string }} [as] */
async function open(path = "/", as = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await offline(ctx);
  await ctx.exposeFunction("__walkGoogle", () => (as.google ? { idToken: as.google, email: AIDER } : null));
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  watchReads(page);
  const errors = [], got = [], me = { token: "" };
  page.on("request", (r) => { me.token = r.headers().authorization ?? me.token; });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  page.on("response", async (r) => { if (r.url().startsWith(API)) got.push(`${new URL(r.url()).pathname} ${await r.text().catch(() => "")}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)}; window.__SCRBRD_TEST_GOOGLE__ = () => window.__walkGoogle();`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors, got, me };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (l) => l.first().innerText().catch(() => "");
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
const says = (page, id, re, ms) => until(async () => re.test(await text(tid(page, id))), ms);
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
  if (!(await click(page, new RegExp(email.replace(/[.]/g, "\\.")), 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await tid(page, "os-main").count()) > 0;
}
const as = async (email, path) => { const p = await open(path); ok(`${email} signs in`, await signIn(p.page, email)); return p; };
const leave = async (p, who) => { ok(`no errors: ${who}`, p.errors.length === 0, p.errors.join("; ")); await p.ctx.close(); };
/** Nothing in `id` is under 12px to read or `tap` to tap, and the page doesn't scroll sideways. */
async function floors(page, id, what, tap = 44) {
  const bad = await page.evaluate(([sel, min]) => {
    const out = [], box = document.querySelector(`[data-testid="${sel}"]`);
    if (!box) return ["not drawn"];
    for (const el of box.querySelectorAll("button, select, textarea, input:not([type=checkbox], [type=radio]), label:has(input[type=radio])")) { const r = el.getBoundingClientRect(); if (r.height && r.height < min - 0.01) out.push(`${el.innerText || el.tagName} ${Math.round(r.height)}px`); }
    for (const el of box.querySelectorAll("*")) if (!el.children.length && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 12) out.push(`small: ${el.textContent.trim().slice(0, 24)}`);
    for (const el of box.querySelectorAll("*")) if (el.getBoundingClientRect().right > innerWidth + 1) out.push(`past the edge: ${el.textContent.trim().slice(0, 30)}`);
    if (document.documentElement.scrollWidth > innerWidth || box.scrollWidth > box.clientWidth + 1) out.push("scrolls sideways");
    return out;
  }, [id, tap]);
  ok(`${what}: ${tap}px to tap, 12px to read, nothing off the side`, bad.length === 0, bad.slice(0, 4).join("; "));
}
/** Both themes; `narrow`: and at 320 wide with every letter a third larger, where nothing may leave the side. */
async function shot(page, name, id, narrow = false) {
  const both = async (n) => {
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme }); await page.waitForTimeout(250);
      if (id) await tid(page, id).first().evaluate((el) => el.scrollIntoView({ block: "start" })).catch(() => {});
      await page.screenshot({ path: join(SHOTS, `${n}-${colorScheme}.png`) });
    }
  };
  await both(name);
  if (!narrow) return;
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate((sel) => { for (const [el, px] of [...document.querySelectorAll(`[data-testid="${sel}"] *`)].map((x) => [x, parseFloat(getComputedStyle(x).fontSize)])) { el.dataset.was = el.style.fontSize; el.style.fontSize = `${px * 4 / 3}px`; } }, id);
  await floors(page, id, `${name}, 320 wide with larger text`);
  await both(`${name}-320`);
  await page.evaluate(() => { for (const el of document.querySelectorAll("[data-was]")) { el.style.fontSize = el.dataset.was; delete el.dataset.was; } });
  await page.setViewportSize({ width: 390, height: 844 });
}
const { match: M, school: HIL, whitfield: JAMES, pillay: PILLAY } = HURT;
const WES = "22222222-2222-2222-2222-222222222222", MKHIZE = "bbbbbbbb-0000-0000-0000-000000000001", BOTHA = "bbbbbbbb-0000-0000-0000-000000000002";
const AIDER = "walk.aider@example.invalid", SENTENCE = "He does not go back on, and a doctor sees him before he plays again.";
const sa = (days) => new Date(Date.now() + 7200e3 + days * 864e5).toISOString().slice(0, 10);
/** The standing steps of a boy's records at this match, in order. */
const steps = async (boy) => (await q(`select string_agg(s.kind, ' ' order by s.at, s.received_at) k from hurt_off_step s join hurt_off h on h.id = s.hurt_id where h.player_id = $1 and h.match_id = $2 and s.undone_at is null`, [boy, M]))[0].k ?? "";
/** Who holds a notice with this title about this boy (or about nobody), each as often as he holds it. */
const told = async (title, boy = null) => (await q(`select u.email from notification n join app_user u on u.id = n.recipient_id where n.title = $1 and n.subject_person_id is not distinct from $2 order by 1`, [title, boy])).map((r) => r.email.split("@")[0]).join(" ");
const notices = async (page) => { await (await destByWord(page, "Notices")).click(); await afterReads(page, 600); return page.innerText("main"); };
/** The newest notice with this title, opened: what it says. */
const opened = async (page, title) => { await page.locator(`[data-testid="notice-open"]`, { hasText: new RegExp(`^${title}`) }).first().click(); await afterReads(page, 400); return page.innerText("main"); };

try {
  await rm(SHOTS, { recursive: true, force: true }); await mkdir(SHOTS, { recursive: true });
  ok("the server is up", await until(async () => (await (await fetch(`${API}/api/health`)).json()).db === "ok", 15000));
  await playToday(q);
  // Begun a little while ago, and the other school is on SCRBRD with a sheet of its own.
  const setMatch = (start) => q(`update match set starts_at = $2, away_school_id = $3, away_team_code = '1XI', opponent = 'Westville Boys'' High' where id = $1`, [M, start, WES]);
  await setMatch(new Date(Date.now() - earlierToday(60)));
  for (const [i, p] of [MKHIZE, BOTHA].entries()) await q(`insert into match_squad (match_id, player_id, side, batting_no) values ($1, $2, 'away', $3)`, [M, p, i + 1]);
  await q(`insert into injury (school_id, player_id, injury_type, severity, date_injured, phase) select $1, $2, 'Invented strain', 'minor', sa_today() - 40, 'cleared'`, [HIL, JAMES]);

  group("1. Off, until the safeguarding officer agrees");
  const d = await as("sarah@example.invalid");
  const atMatch = async (page) => { await (await destByWord(page, "Match Centre")).click(); await afterReads(page, 600); await openDetails(page, M); await afterReads(page, 500); await tid(page, "first-aiders-open").click(); await afterReads(page, 400); };
  await atMatch(d.page);
  ok("the director is told the officer must agree first", await says(d.page, "first-aiders", /Nobody is down[\s\S]*must agree to one page first/), await text(tid(d.page, "first-aiders")));
  await floors(d.page, "first-aiders", "the keeper's part, off"); await shot(d.page, "1-keeper-off", "first-aiders");
  await tid(d.page, "first-aider-new").click();
  ok("asking puts nobody on, and asks her", await says(d.page, "first-aiders-refused", /hasn't agreed to first-aiders on SCRBRD yet\. The officer has been asked/) && (await tid(d.page, "first-aider-form").count()) === 0, await text(tid(d.page, "first-aiders")));
  ok("nobody is down", (await q(`select 1 from match_first_aider`)).length === 0);

  let o = await as("dso@example.invalid");
  ok("she has the notice", /A page to read: first-aiders/.test(await notices(o.page)));
  await (await destByWord(o.page, "Safeguarding")).click(); await afterReads(o.page, 600);
  ok("the page is under Safeguarding", await says(o.page, "first-aid-page", /one page to read, and one sentence to give/), await text(tid(o.page, "first-aid-page")));
  await shot(o.page, "1-officer", "first-aid-page");
  await tid(o.page, "first-aid-page-read").first().click();
  ok("it says what they can and can't do", await says(o.page, "first-aid-page-words", /What you are agreeing to[\s\S]*They cannot type anything[\s\S]*no phone number, no health detail[\s\S]*SCRBRD does not stop a boy going back on/), await text(tid(o.page, "first-aid-page-words")));
  await floors(o.page, "first-aid-page", "the officer's page");
  await tid(o.page, "first-aid-page-agree").click();
  ok("she can't agree without the sentence", await says(o.page, "first-aid-page-bad", /Write the school's rule in one sentence first/) && (await q(`select 1 from safeguarding_register`)).length === 0);
  await tid(o.page, "first-aid-page-sentence").fill(SENTENCE);
  await shot(o.page, "1-officer-page", "first-aid-page-words", true);
  await tid(o.page, "first-aid-page-agree").click();
  ok("agreed", await says(o.page, "first-aid-page-said", /Agreed for \d{4}\. The director of sport has been told/) && await says(o.page, "first-aid-page", new RegExp(SENTENCE)), await text(tid(o.page, "first-aid-page")));
  await shot(o.page, "1-officer-agreed", "first-aid-page");

  group("2. The director puts one on");
  const put = async (name, email) => { await tid(d.page, "first-aider-new").click(); await tid(d.page, "first-aider-name").fill(name); await tid(d.page, "first-aider-email").fill(email); await tid(d.page, "first-aider-adult").check(); await tid(d.page, "first-aider-save").click(); await afterReads(d.page, 400); };
  const refusal = (re) => says(d.page, "first-aiders-refused", re);
  const cert = async (from, to) => { await tid(d.page, "first-aider-reference").fill("FA-WALK-1"); await tid(d.page, "first-aider-issued").fill(sa(from)); await tid(d.page, "first-aider-expires").fill(sa(to)); await tid(d.page, "first-aider-save").click(); await afterReads(d.page, 400); };
  await click(d.page, /^Close$/); await tid(d.page, "first-aiders-open").click(); await afterReads(d.page, 400);
  await put("Sarah Mokoena", "sarah@example.invalid");
  ok("not herself", await refusal(/Sarah Mokoena can't be put on as first-aider for this match\./), await text(tid(d.page, "first-aiders")));
  await click(d.page, /^Cancel$/);
  // Two days, for the certificate that runs out on the first of them.
  await q(`update match set format = 'Two-day', overs = null where id = $1`, [M]);
  await put("Invented Aider", AIDER);
  ok("no certificate: refused in its own words", await refusal(/Invented Aider has no first-aid certificate on record that is valid on .+\. Record it, or choose someone else\./) && (await tid(d.page, "first-aider-cert").count()) === 1, await text(tid(d.page, "first-aiders")));
  await cert(-300, 0);
  ok("one nobody says they have seen is none", await refusal(/has no first-aid certificate on record/), await text(tid(d.page, "first-aiders-refused")));
  await tid(d.page, "first-aider-seen").check();
  await cert(-300, 0);
  ok("one that runs out before the match ends: refused in its own words", await refusal(/That certificate doesn't cover .+\. Record one that does, or choose someone else\./), await text(tid(d.page, "first-aiders-refused")));
  await floors(d.page, "first-aiders", "the form"); await shot(d.page, "2-keeper-form", "first-aiders", true);
  ok("and nobody is down", (await q(`select 1 from match_first_aider`)).length === 0);
  await q(`update match set format = 'T20', overs = 20 where id = $1`, [M]);
  await cert(-300, 300);
  ok("with one that does, he is down", await says(d.page, "first-aiders-done", /Invented Aider is down as first-aider\. The safeguarding officer has been told/) && await says(d.page, "first-aider-down", /runs out .+, seen by Sarah Mokoena\.[\s\S]*sign in with Google, or an emailed link, as walk\.aider@example\.invalid/), await text(tid(d.page, "first-aiders")));
  ok("and the keeper reads that SCRBRD can't email yet, so must tell them", await says(d.page, "first-aider-reminder", /SCRBRD can't send email yet\. Tell Invented Aider yourself: the time, the ground and who to report to\./), await text(tid(d.page, "first-aider-down")));
  await put("Invented Second", "walk.second@example.invalid"); await tid(d.page, "first-aider-seen").check(); await cert(-20, 400);
  ok("a second, and no third", await until(async () => (await tid(d.page, "first-aider-down").count()) === 2) && (await tid(d.page, "first-aider-new").count()) === 0, await text(tid(d.page, "first-aiders")));
  await floors(d.page, "first-aiders", "two down"); await shot(d.page, "2-keeper-two", "first-aiders");
  await leave(o, "the officer"); o = await as("dso@example.invalid");
  ok("the officer heard of each", (await told("A first-aider is down")) === "dso dso" && /A first-aider is down/.test(await notices(o.page)) && /Invented (Second|Aider) is down as first-aider for .+\. You can take that person off under Safeguarding/.test(await opened(o.page, "A first-aider is down")), await told("A first-aider is down"));
  await (await destByWord(o.page, "Safeguarding")).click(); await afterReads(o.page, 600);
  await shot(o.page, "2-officer-down", "first-aid-page-down");
  await tid(o.page, "first-aid-page-down").filter({ hasText: "Invented Second" }).locator('[data-testid="first-aid-page-off"]').click();
  ok("she takes the second off, with one tap", await says(o.page, "first-aid-page-said", /Invented Second is off, and stays off until you say so\. The school has been told/) && await until(async () => (await tid(o.page, "first-aid-page-down").count()) === 1), await text(tid(o.page, "first-aid-page")));
  ok("the school hears who is still down", (await q(`select body from notification where title = 'One first-aider now'`)).every((r) => /Invented Second was taken off by the safeguarding officer\. Invented Aider is still down as first-aider for /.test(r.body)) && /sarah/.test(await told("One first-aider now")), await told("One first-aider now"));
  await leave(o, "the officer"); await leave(d, "the director");

  group("3. Walk A: he signs in, and taps what he sees");
  const aider = async () => { const p = await open("/", { google: idToken("walk-aider", AIDER, "Invented Aider") }); await click(p.page, /Get Started|Log In/, 5000); await tid(p.page, "google-button").click(); await afterReads(p.page, 2500); return p; };
  let f = await aider();
  ok("he lands on his duty", await says(f.page, "first-aid-door", /You are the first-aider[\s\S]*Westville Boys' High[\s\S]*Your screen is open until \d\d:\d\d/), await f.page.innerText("body"));
  await floors(f.page, "first-aid-door", "his door", 56); await shot(f.page, "3-door", "first-aid-door", true);
  await tid(f.page, "first-aid-open").click();
  ok("before he understands, nobody's name", await says(f.page, "first-aid-rules", /Record what you see and do\.[\s\S]*Stay in sight of another adult/) && !/Whitfield|Mkhize/.test(await text(tid(f.page, "first-aid-screen")) + f.got.join(" ")));
  await floors(f.page, "first-aid-screen", "what he is told first"); await shot(f.page, "3-rules", "first-aid-screen", true);
  await tid(f.page, "first-aid-understood").click();
  ok("then both sheets, his school's first", await says(f.page, "first-aid-side-ours", /James Whitfield[\s\S]*R Pillay/) && await says(f.page, "first-aid-side-theirs", /D Mkhize[\s\S]*K Botha/), await text(tid(f.page, "first-aid-screen")));
  await floors(f.page, "first-aid-screen", "both sheets"); await shot(f.page, "3-sheets", "first-aid-screen", true);
  const boy = async (name) => { await tid(f.page, "first-aid-boy").filter({ hasText: name }).click(); await f.page.waitForTimeout(200); };
  const back = () => tid(f.page, "first-aid-back").click();
  await boy("D Mkhize");
  ok("a visiting boy: tell his coach, by name", await says(f.page, "first-aid-visitor", /Tell his coach: S Pillay\. Nothing is recorded here/) && (await tid(f.page, "first-aid-off").count()) + (await tid(f.page, "aid-taps").count()) === 0, await text(tid(f.page, "first-aid-screen")));
  await shot(f.page, "3-visitor", "first-aid-screen");
  // With his own session, past the screen.
  const mine = async (path, body) => {
    const r = await fetch(API + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", authorization: f.me.token }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, text: await r.text() };
  };
  const about = async (playerId, word) => mine(`/api/matches/${M}/first-aid`, { key: crypto.randomUUID(), playerId, word, heldMs: 0 });
  const v = await about(MKHIZE, "off");
  ok("and the server writes nothing about him", v.status === 403 && (await q(`select 1 from hurt_off`)).length === 0, JSON.stringify(v));
  await back(); await boy("James Whitfield");
  await tid(f.page, "first-aid-off").click();
  ok("hurt, off: asked first", /Tell his parents and coach, C Hendricks, that James Whitfield is hurt\?/.test(await text(tid(f.page, "first-aid-screen"))), await text(tid(f.page, "first-aid-screen")));
  await shot(f.page, "3-ask-off", "first-aid-screen");
  await tid(f.page, "first-aid-off-no").click(); await afterReads(f.page, 400);
  ok("no: nothing is recorded", (await q(`select 1 from hurt_off`)).length === 0);
  await boy("James Whitfield"); await tid(f.page, "first-aid-off").click(); await tid(f.page, "first-aid-off-yes").click();
  ok("yes: he came off", await says(f.page, "first-aid-off-at", /Hurt, off \d\d:\d\d$/) && await until(async () => (await steps(JAMES)) === "off"), await steps(JAMES));
  ok("his coach rings, and it never says none is held", await says(f.page, "first-aid-coach", /His coach has his parents' number: C Hendricks/) && /This page cannot show you medical details\. That does not mean he has none/.test(await text(tid(f.page, "first-aid-none-held"))));
  await shot(f.page, "3-boy", "first-aid-screen", true);
  const tap = async (word) => { await tid(f.page, `aid-${word}`).click(); await f.page.waitForTimeout(150); };
  ok("no sentence before a knock", (await tid(f.page, "aid-sentence").count()) === 0);
  await tap("head");
  ok("a knock to the head: the school's own sentence", await says(f.page, "aid-sentence", new RegExp(SENTENCE)) && await until(async () => (await steps(JAMES)) === "off head"), await steps(JAMES));
  await floors(f.page, "aid-taps", "what happened"); await shot(f.page, "3-head", "aid-taps");
  await tap("back_on");
  ok("back on: the sentence again, and asked", await says(f.page, "aid-ask-back_on", new RegExp(`${SENTENCE}[\\s\\S]*He went back on\\?`)) && (await steps(JAMES)) === "off head", await text(tid(f.page, "aid-taps")));
  await shot(f.page, "3-back-ask", "aid-ask-back_on", true);
  await tid(f.page, "aid-yes-back_on").click();
  ok("it is recorded, not blocked", await until(async () => (await steps(JAMES)) === "off head back_on") && await says(f.page, "aid-done-back_on", /Back on \d\d:\d\d/), await steps(JAMES));
  await tid(f.page, "aid-off-again").click();
  ok("off again is a step of its own", await until(async () => (await steps(JAMES)) === "off head back_on off") && (await tid(f.page, "aid-sentence").count()) === 1, await steps(JAMES));
  await tap("ambulance");
  ok("an ambulance: the question says what the yes does, and nobody is told before it", /Record that an ambulance was called\? His parents, his coach and the school are told\./.test(await text(tid(f.page, "aid-ask-ambulance"))) && (await told("An ambulance was called", JAMES)) === "", await text(tid(f.page, "aid-ask-ambulance")));
  await shot(f.page, "3-ambulance-ask", "aid-ask-ambulance");
  await tid(f.page, "aid-no-ambulance").click(); await afterReads(f.page, 400);
  ok("no: nothing is recorded, and it says so", await says(f.page, "aid-none-ambulance", /Not recorded\. Nobody was told\./) && !/ambulance/.test(await steps(JAMES)) && (await told("An ambulance was called", JAMES)) === "", await text(tid(f.page, "aid-taps")));
  await shot(f.page, "3-ambulance-no", "aid-taps");
  await tap("ambulance");
  await tid(f.page, "aid-yes-ambulance").click();
  ok("then his mother, the coach, the manager, the physio and the director are, once", await until(async () => (await told("An ambulance was called", JAMES)).split(" ").length === 5), await told("An ambulance was called", JAMES));
  const ambulance = await told("An ambulance was called", JAMES);
  ok("...those five", ambulance.split(" ").sort().join(" ") === "coach medical parent.whitfield sarah walk.manager", ambulance);
  await tid(f.page, "aid-undo-ambulance").click();
  ok("a wrong tap is taken back, and each of them told so", await until(async () => (await told("Recorded by mistake", JAMES)) === ambulance) && await until(async () => (await tid(f.page, "aid-ambulance").count()) === 1) && (await told("Recorded by mistake")) === "dso", `${await told("Recorded by mistake", JAMES)} / ${await told("Recorded by mistake")}`);
  await tap("parent_rung"); await tap("aid_given");
  ok("the rest are one tap", await until(async () => /aid_given/.test(await steps(JAMES)) && /parent_rung/.test(await steps(JAMES))), await steps(JAMES));
  await shot(f.page, "3-tapped", "aid-taps");
  await back();
  ok("he is under Hurt now", await says(f.page, "first-aid-hurt", /Hurt now[\s\S]*James Whitfield[\s\S]*Off \d\d:\d\d/i));
  await shot(f.page, "3-hurt-now", "first-aid-screen");
  const secret = [...(await q(`select phone x from emergency_contact`)), ...(await q(`select injury_type x from injury`)), ...(await q(`select email x from app_user where role in ('parent', 'coach')`))].map((r) => r.x);
  const bare = (s) => s.replace(/[\s-]/g, "");
  const seen = async () => { const all = `${f.got.join("\n")}\n${await f.page.evaluate(() => JSON.stringify({ ...localStorage }))}`; return secret.filter((x) => all.includes(x) || (/^\+?\d/.test(x) && bare(all).includes(bare(x)))); };
  ok("there is something to look for", secret.includes("Invented strain") && secret.some((x) => /^\+27/.test(x)), secret.join(" "));
  ok("no phone number, email or health detail has reached his phone", (await seen()).length === 0, (await seen()).join(" "));

  group("4. Who was told, and the coach's buttons");
  const read = async (email, res) => {
    const p = await as(email), list = await notices(p.page);
    for (const [title, re] of res) { const said = await opened(p.page, title); ok(`${email} reads "${title}"`, re.test(said), said); }
    await shot(p.page, `4-${email.split("@")[0]}`);
    return { ...p, list, all: await p.page.innerText("main") };
  };
  const mum = await read("parent.whitfield@example.invalid", [["A knock to the head", new RegExp(`James Whitfield had a knock to the head at \\d\\d:\\d\\d\\. ${SENTENCE}`)],
    ["Back on after a knock to the head", new RegExp(`James Whitfield went back on at \\d\\d:\\d\\d after a knock to the head at \\d\\d:\\d\\d\\. ${SENTENCE}`)], ["Recorded by mistake", /an ambulance was called for James Whitfield at \d\d:\d\d was a mistake, and has been taken back/]]);
  await (await destByWord(mum.page, "Home")).click().catch(() => {}); await tid(mum.page, "home-injury").first().click();
  if (!(await until(async () => (await tid(mum.page, "health").count()) === 1, 3000))) await click(mum.page, /Health history/);
  ok("his Health says each step, and who tapped it", await says(mum.page, "hurt-steps", /Came off hurt\. The first-aider, Invented Aider\.[\s\S]*A knock to the head\.[\s\S]*An ambulance was called\.[\s\S]*Recorded by mistake, and taken back at/), await text(tid(mum.page, "health")));
  await floors(mum.page, "health", "his Health"); await shot(mum.page, "4-health", "health"); await leave(mum, "his mother");
  await leave(await read("medical@example.invalid", [["Hurt, off the field", /James Whitfield came off hurt at \d\d:\d\d\. 1XI v Westville/], ["Back on after a knock to the head", /James Whitfield went back on at \d\d:\d\d after a knock to the head/]]), "the physio");
  const officer = await read("dso@example.invalid", [["Back on after a knock to the head", /A boy went back on the field after a knock to the head was recorded\./], ["An ambulance was called", /An ambulance was called for a boy at a school match today\. Open SCRBRD\./]]);
  ok("the officer reads no name", !/Whitfield/.test(officer.all + officer.got.filter((x) => x.startsWith("/api/notif")).join(" ")), officer.all); await leave(officer, "the officer");
  const mate = await read("mate@example.invalid", []);
  ok("a team-mate reads nothing", !/Whitfield|knock to the head|ambulance|hurt/i.test(mate.list), mate.list); await leave(mate, "a team-mate");
  const coach = async () => { const p = await as("coach@example.invalid", `/app/matches/${M}`); if (!(await until(async () => (await tid(p.page, "hurt-off").count()) === 1, 4000))) await pickTab(p.page, "coach"); return p; };
  let c = await coach();
  const his = (id) => tid(c.page, `hurt-${id}`);
  ok("the coach has the record, who tapped it, and the same buttons", await until(async () => /The first-aider, Invented Aider/.test(await text(his(JAMES))) && (await his(JAMES).locator('[data-testid="aid-hospital"]').count()) === 1), await text(his(JAMES)));
  await floors(c.page, "hurt-off", "the coach's"); await shot(c.page, "4-coach", "hurt-off", true);
  await his(JAMES).locator('[data-testid="aid-with_parent"]').click();
  ok("his tap is on the same record, under his own name", await until(async () => /Left with his parent\. C Hendricks/.test(await text(his(JAMES)))) && (await q(`select 1 from hurt_off where match_id = $1`, [M])).length === 1, await text(his(JAMES)));

  group("5. Walk B: no signal before the first tap");
  await f.ctx.setOffline(true);
  await boy("R Pillay"); await tid(f.page, "first-aid-off").click(); await tid(f.page, "first-aid-off-yes").click();
  const tapped = Date.now();
  ok("it is there at once, and not sent", await says(f.page, "first-aid-off-at", /Hurt, off \d\d:\d\d\. Not sent yet/), await text(tid(f.page, "first-aid-screen")));
  await tap("head"); await tap("back_on"); await tid(f.page, "aid-yes-back_on").click();
  ok("the foot counts them", await says(f.page, "first-aid-unsent", /3 not sent yet/), await text(tid(f.page, "first-aid-unsent")));
  await floors(f.page, "first-aid-screen", "with no signal"); await shot(f.page, "5-unsent", "first-aid-screen", true);
  ok("nothing has gone", (await steps(PILLAY)) === "");
  ok("what waits on the phone has no name in it", await f.page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("scrbrd:hurt-unsent:")).every(([, x]) => x.length > 2 && !/Pillay/.test(x))));
  await f.page.waitForTimeout(6000);
  await f.ctx.setOffline(false);
  ok("it goes by itself", await until(async () => (await steps(PILLAY)) === "off head back_on", 20000), await steps(PILLAY));
  const [when] = await q(`select max(abs(extract(epoch from s.at) * 1000 - $2)) d, min(extract(epoch from s.received_at - s.at)) late, count(distinct s.hurt_id)::int n from hurt_off_step s join hurt_off h on h.id = s.hurt_id where h.player_id = $1`, [PILLAY, tapped]);
  ok("one record, at the times he tapped", when.n === 1 && Number(when.d) < 5000 && Number(when.late) > 4, JSON.stringify(when));
  await until(async () => (await tid(f.page, "first-aid-unsent").count()) === 0);
  ok("nothing waits now", (await tid(f.page, "first-aid-unsent").count()) === 0);
  for (const [title, who] of [["A knock to the head", "coach medical parent walk.manager"], ["Back on after a knock to the head", "coach medical parent sarah walk.manager"]])
    ok(`"${title}": each once`, (await told(title, PILLAY)) === who, await told(title, PILLAY));
  await leave(c, "the coach"); c = await coach();
  ok("the coach can't take back a knock another adult recorded, and is told whom to ask", await until(async () => /Invented Aider recorded a knock to the head, so you can't take this back\. If it is wrong, ask Invented Aider, the school's medical staff or the director of sport\./.test(await text(his(PILLAY).locator('[data-testid="hurt-held"]')))) && (await his(PILLAY).locator('[data-testid="hurt-mistake"]').count()) === 0, await text(his(PILLAY)));
  await floors(c.page, "hurt-off", "the coach's, held"); await shot(c.page, "5-coach-held", `hurt-${PILLAY}`);
  await leave(c, "the coach");
  const n = await as("medical@example.invalid"); await tid(n.page, "out-look").click();
  const look = tid(n.page, `hurt-look-${PILLAY}`);
  ok("the physio may", await until(async () => (await look.locator('[data-testid="hurt-step-back-off"]').count()) === 1 && (await look.locator('[data-testid="hurt-step-back-head"]').count()) === 1), await text(look));
  await look.locator('[data-testid="hurt-step-back-off"]').click();
  await floors(n.page, "hurt-look", "the physio's"); await shot(n.page, "5-physio-back", `hurt-look-${PILLAY}`);
  await look.locator('[data-testid="hurt-step-back-yes"]').click();
  ok("she takes the whole of it back, that day", await until(async () => (await steps(PILLAY)) === "" && (await told("Not hurt: recorded by mistake", PILLAY)) === "parent"), `${await steps(PILLAY)} / ${await told("Not hurt: recorded by mistake", PILLAY)}`);
  await leave(n, "the physio"); c = await coach();
  await tid(c.page, "hurt-past").locator("summary").click();
  ok("what has ended is still there for the coach, step by step", await says(c.page, "hurt-past", /R Pillay[\s\S]*Recorded by mistake, and taken back\.[\s\S]*A knock to the head\. The first-aider, Invented Aider\./), await text(tid(c.page, "hurt-off")));
  await floors(c.page, "hurt-past", "what has ended"); await shot(c.page, "5-past", "hurt-past");
  await leave(c, "the coach");

  group("5b. A tap that is refused, and the officer takes him off");
  await back(); await boy("James Whitfield");
  await f.ctx.setOffline(true);
  await tap("hospital"); await tid(f.page, "aid-yes-hospital").click(); await back();
  // The record is closed while he has no signal.
  await q(`update hurt_off set ended_at = now(), ended_how = 'mistake', ended_by = (select id from app_user where email = 'coach@example.invalid') where player_id = $1 and match_id = $2`, [JAMES, M]);
  await f.ctx.setOffline(false);
  ok("refused, it is above both teams with his name, his coach's and the time", await says(f.page, "first-aid-not-saved", /Not saved: James Whitfield\s+Gone to hospital, \d\d:\d\d\s+Tell his coach now: C Hendricks\./, 40000) && await f.page.evaluate(() => { const at = (/** @type {string} */ id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().top ?? 0; return at("first-aid-not-saved") < at("first-aid-side-ours"); }), await text(tid(f.page, "first-aid-screen")));
  ok("the foot counts it", await says(f.page, "first-aid-unsent", /1 not saved/), await text(tid(f.page, "first-aid-unsent")));
  await floors(f.page, "first-aid-screen", "one not saved", 48); await shot(f.page, "5b-not-saved", "first-aid-screen", true);
  await tid(f.page, "first-aid-leave-it").click();
  ok("left, it goes", await until(async () => (await tid(f.page, "first-aid-not-saved").count()) === 0));
  await boy("James Whitfield"); await f.ctx.setOffline(true);
  await tid(f.page, "first-aid-off").click(); await tid(f.page, "first-aid-off-yes").click(); await tap("head");
  o = await as("dso@example.invalid"); await (await destByWord(o.page, "Safeguarding")).click(); await afterReads(o.page, 600);
  ok("the officer sees the one she took off before", await says(o.page, "first-aid-page-out", /Invented Second, on .+\. Off for this season at this school unless you allow it\./), await text(tid(o.page, "first-aid-page")));
  await tid(o.page, "first-aid-page-off").click();
  ok("and takes him off", await until(async () => (await tid(o.page, "first-aid-page-out").count()) === 2) && (await tid(o.page, "first-aid-page-down").count()) === 0, await text(tid(o.page, "first-aid-page")));
  await floors(o.page, "first-aid-page", "whom she took off"); await shot(o.page, "5b-officer-out", "first-aid-page-out");
  await f.ctx.setOffline(false);
  ok("his screen is shut, and what he tapped is on it: tell his coach", await says(f.page, "first-aid-shut", /You aren't down as first-aider for this match now/, 40000) && await says(f.page, "first-aid-not-saved", /Not saved: James Whitfield\s+Hurt, off, \d\d:\d\d\s+Knock to the head, \d\d:\d\d\s+Tell his coach now: C Hendricks\./, 40000) && await says(f.page, "first-aid-unsent", /2 not saved/), await text(tid(f.page, "first-aid-screen")));
  await floors(f.page, "first-aid-screen", "shut, with two not saved", 48); await shot(f.page, "5b-shut", "first-aid-screen", true);
  ok("the server wrote none of it, and no name is left on his phone", (await steps(JAMES)) === "" && await f.page.evaluate(() => !/Whitfield|Pillay|Mkhize|Botha/.test(JSON.stringify({ ...localStorage }))));
  await back();
  ok("nor does it go when he closes the screen", await says(f.page, "first-aid-door", /Not saved: a boy on your side[\s\S]*Tell his coach now\./) && await until(async () => (await tid(f.page, "first-aid-open").count()) === 0), await text(tid(f.page, "first-aid-door")));
  await tid(f.page, "first-aid-again").click();
  ok("tried again, it is refused again, and says so", await until(async () => (await tid(f.page, "first-aid-not-saved").count()) === 1 && (await steps(JAMES)) === ""));
  await tid(f.page, "first-aid-leave-it").click();
  const d2 = await as("sarah@example.invalid"); await atMatch(d2.page);
  const again = async () => { await tid(d2.page, "first-aider-new").click(); await tid(d2.page, "first-aider-name").fill("Invented Aider"); await tid(d2.page, "first-aider-email").fill(AIDER); await tid(d2.page, "first-aider-adult").check(); await tid(d2.page, "first-aider-save").click(); await afterReads(d2.page, 400); };
  await again();
  ok("the director can't put him on again", await says(d2.page, "first-aiders-refused", /Invented Aider can't be put on as first-aider for this match\./), await text(tid(d2.page, "first-aiders")));
  await tid(o.page, "first-aid-page-out").filter({ hasText: "Invented Aider" }).locator('[data-testid="first-aid-page-right"]').click();
  ok("until the officer allows it", await says(o.page, "first-aid-page-said", /Invented Aider can be put on again\. The school has been told\./), await text(tid(o.page, "first-aid-page")));
  await tid(d2.page, "first-aider-save").click();
  ok("then she can, with the certificate already seen", await says(d2.page, "first-aiders-done", /Invented Aider is down as first-aider/), await text(tid(d2.page, "first-aiders")));
  await leave(o, "the officer"); await leave(d2, "the director"); await leave(f, "the first-aider"); f = await aider();
  await tid(f.page, "first-aid-open").click(); await tid(f.page, "first-aid-understood").click();
  ok("and his screen opens again", await says(f.page, "first-aid-side-ours", /James Whitfield/), await text(tid(f.page, "first-aid-screen")));

  group("5c. He signs out");
  const named = () => f.page.evaluate(() => /Whitfield|Pillay|Mkhize|Botha/.test(JSON.stringify({ ...localStorage })));
  ok("the names are kept on his phone, for a ground with no signal", await named());
  await back();
  // His screen is read again, and the answer is still on its way when he signs out.
  let answer = () => {}; const held = new Promise((r) => { answer = () => r(null); }); let asked = 0;
  await f.page.route(`**/api/matches/${M}/first-aid`, async (r) => { asked++; const res = await r.fetch().catch(() => null); await held; await (res ? r.fulfill({ response: res }) : r.abort()).catch(() => {}); });
  await tid(f.page, "first-aid-open").click(); await until(async () => asked > 0); await back();
  await tid(f.page, "no-school-sign-out").click();
  ok("signed out, none is left", await until(async () => (await tid(f.page, "no-school-sign-out").count()) === 0) && !(await named()));
  answer(); await afterReads(f.page, 1500);
  ok("nor does the answer that was on its way bring them back", asked > 0 && !(await named()));
  await leave(f, "the first-aider"); f = await aider();
  await tid(f.page, "first-aid-open").click(); ok("signed in again, his screen opens", await says(f.page, "first-aid-side-ours", /James Whitfield/));

  group("6. His hours end");
  ok("still nothing on his phone that it shouldn't have", (await seen()).length === 0, (await seen()).join(" "));
  await back();
  // Three hours of a T20 and two after it, less nine seconds.
  // In the first hours of a year it began last year: she had agreed for that year too.
  await q(`insert into safeguarding_register (school_id, kind, season, version, agreed, body, signed_by)
           select school_id, kind, school_season_of(now() - interval '5 hours'), version, agreed, body, signed_by from safeguarding_register
            where kind = 'first_aider_page' and withdrawn_at is null and season = school_season_of(now()) and school_season_of(now() - interval '5 hours') <> school_season_of(now())`);
  await setMatch(new Date(Date.now() - 5 * 3600e3 + 9000)); await q(`update match_first_aider set put_on_at = now() - interval '1 day', for_day = (select sa_date(starts_at) from match where id = match_id)`);
  await tid(f.page, "first-aid-open").click();
  ok("open, with the names", await says(f.page, "first-aid-side-ours", /James Whitfield/, 5000));
  ok("they end with the phone in his hand", await says(f.page, "first-aid-shut", /Your first-aid duty for this match has ended\. Thank you\./, 15000) && !/Whitfield|Pillay|Mkhize/.test(await text(tid(f.page, "first-aid-screen"))), await text(tid(f.page, "first-aid-screen")));
  await shot(f.page, "6-ended", "first-aid-screen");
  const shut = await mine(`/api/matches/${M}/first-aid`), late = await about(JAMES, "aid_given");
  ok("the server reads him nothing, and takes no tap", shut.status === 403 && late.status === 403 && !/Whitfield/.test(shut.text), JSON.stringify([shut, late]));
  ok("no name is left on his phone", await f.page.evaluate(() => !/Whitfield|Pillay|Mkhize|Botha/.test(JSON.stringify({ ...localStorage }))));
  await leave(f, "the first-aider"); f = await aider();
  ok("nor the way in", await says(f.page, "first-aid-door", /has ended/) && (await tid(f.page, "first-aid-open").count()) === 0, await text(tid(f.page, "first-aid-door")));
  await leave(f, "the first-aider");

  group("7. The day before, and that morning (db/243)");
  // Asked as at an hour of a day from today, whatever the hour is here.
  const remind = async (days, hour) => (await q(`select first_aid_remind_at(((sa_today() + $1::int)::text || ' ' || $2)::timestamp at time zone 'Africa/Johannesburg') as n`, [days, hour]))[0].n;
  const [day] = await q(`select (((sa_today() + 1)::text || ' 14:00')::timestamp at time zone 'Africa/Johannesburg') as at`);
  await q(`update match set status = 'scheduled' where id = $1 and status <> 'scheduled'`, [M]);
  await setMatch(day.at); await q(`update match_first_aider set for_day = sa_today() + 1 where taken_off_at is null and match_id = $1`, [M]);
  for (const season of new Set([(await q(`select school_season_of($1) s`, [day.at]))[0].s])) await q(`insert into safeguarding_register (school_id, kind, season, version, agreed, body, signed_by)
    select $1, 'first_aider_page', $2, first_aid_page_version(), true, $3, (select id from app_user where email = 'dso@example.invalid') where not exists (select 1 from safeguarding_register where school_id = $1 and season = $2 and withdrawn_at is null)`, [HIL, season, SENTENCE]);
  ok("told once the day before", (await remind(0, "05:30")) === 0 && (await remind(0, "09:00")) === 1 && (await remind(0, "12:00")) === 0);
  f = await aider();
  ok("signed in, they read it first: the match, the time, who to report to and the way in", await says(f.page, "no-school-notices", /You are the first-aider tomorrow[\s\S]* v Westville Boys' High.*, \w+ \d+ \w+ at 14:00[\s\S]*Report to C Hendricks\. Your screen opens at 12:00/) && await says(f.page, "first-aid-door", /You are the first-aider[\s\S]*Your screen opens at 12:00/), await f.page.innerText("body"));
  ok("no child, and nobody is he or she", !/Whitfield|Pillay|\b(he|she|his|her)\b/i.test(await text(tid(f.page, "no-school-notices"))), await text(tid(f.page, "no-school-notices")));
  await floors(f.page, "no-school-notices", "the reminder"); await shot(f.page, "7-reminder", "no-school-notices", true);
  await leave(f, "the first-aider");
  const k = await as("sarah@example.invalid"); await atMatch(k.page);
  ok("whoever put them on reads that it is a notice, not an email, and when it went", await says(k.page, "first-aider-reminder", /SCRBRD can't send email yet\. Invented Aider gets a notice inside SCRBRD the day before and that morning, and may not open it\. Tell Invented Aider yourself[\s\S]*Last reminded .+, inside SCRBRD\./), await text(tid(k.page, "first-aiders")));
  await floors(k.page, "first-aiders", "how they are reminded"); await shot(k.page, "7-keeper", "first-aiders", true);
  await leave(k, "the director");
  await q(`update match set status = 'postponed' where id = $1`, [M]); await remind(0, "13:00");
  f = await aider();
  ok("called off: the reminder is gone, and none comes that morning", (await remind(1, "07:00")) === 0 && (await tid(f.page, "no-school-notices").count()) === 0, await text(tid(f.page, "no-school-notices")));
  await leave(f, "the first-aider");

  // Kameel, 30 Dec 2026: "There might just be one for the school for the match day covering all fields" (db/254).
  group("8. One first-aider for the school's match day");
  await q(`update match set status = 'scheduled', starts_at = now() + interval '40 minutes' where id = $1`, [M]);
  await q(`delete from match_first_aider`);
  await q(`update match set starts_at = starts_at + interval '30 days' where id <> $1 and $2 in (school_id, away_school_id) and sa_date(starts_at) = sa_today()`, [M, HIL]);
  const mk = async (team, opponent, inMinutes, status) => (await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status, ground_id)
    select $1, $2, $3, now() + make_interval(mins => $4::int), 'T20', 20, $5::text, $6 returning id`, [HIL, team, opponent, inMinutes, status, (await q(`insert into ground (school_id, name) values ($1, $2) returning id`, [HIL, `Invented Field ${team}`]))[0].id]))[0].id;
  const [{ night }] = await q(`select extract(hour from now() at time zone 'Africa/Johannesburg') >= 22 or extract(hour from now() at time zone 'Africa/Johannesburg') < 1 as night`);
  if (!night) {
    const playing = await mk("U15A", "Invented Visitors U15A", -20, "live"); await mk("U14A", "Invented Visitors U14A", 60, "scheduled");
    const d8 = await as("sarah@example.invalid"); await atMatch(d8.page);
    ok("a match with nobody down is an ordinary one", await says(d8.page, "first-aiders", /Nobody is down, and nobody has to be/), await text(tid(d8.page, "first-aiders")));
    await tid(d8.page, "first-aider-new").click();
    ok("the whole day is offered first: three matches", await tid(d8.page, "first-aider-day").isChecked() && /All 3 of the school's matches on/.test(await text(tid(d8.page, "first-aider-for"))), await text(tid(d8.page, "first-aiders")));
    await tid(d8.page, "first-aider-name").fill("Invented Aider"); await tid(d8.page, "first-aider-email").fill(AIDER); await tid(d8.page, "first-aider-adult").check();
    await floors(d8.page, "first-aiders", "the form for the day"); await shot(d8.page, "8-keeper-day", "first-aider-form", true);
    await tid(d8.page, "first-aider-save").click();
    ok("down for the day", await says(d8.page, "first-aiders-done", /Invented Aider is down as first-aider for the school's whole match day/) && (await q(`select 1 from match_first_aider where taken_off_at is null`)).length === 3, await text(tid(d8.page, "first-aiders")));
    await leave(d8, "the director");
    f = await aider();
    ok("one list, by field, the one in play first", await until(async () => (await tid(f.page, "first-aid-day-match").count()) === 3) && /U15A[\s\S]*In play/.test(await text(tid(f.page, "first-aid-day-match"))), await text(tid(f.page, "first-aid-day")));
    await floors(f.page, "first-aid-day", "the day's list", 44); await shot(f.page, "8-day-list", "first-aid-day", true);
    await tid(f.page, "first-aid-day-match").first().click(); await afterReads(f.page, 600);
    ok("a tap opens that match", /U15A/.test(await f.page.locator('[role="dialog"], #fa-title').first().innerText().catch(() => "")) || /U15A/.test(await f.page.locator("body").innerText()));
    ok("...said once for the day", (await q(`select count(distinct day_id)::int n from match_first_aider where match_id = $1`, [playing]))[0].n === 1);
    await shot(f.page, "8-day-opened", "first-aid-screen", true);
    await leave(f, "the day's first-aider");
  }
} catch (e) {
  ok(`the first-aid walk threw: ${String(e.message).slice(0, 300)}`, false, String(e.stack).split("\n").find((l) => /smoke-browser-first-aid/.test(l)));
} finally {
  await browser.close().catch(() => {});
  web.close(); apiProc.kill("SIGTERM"); await pool.end().catch(() => {}); await rm(dir, { recursive: true, force: true }).catch(() => {});
}
if (fail && apiErr.length) console.log("\nServer stderr:\n" + apiErr.join("").split("\n").slice(0, 10).join("\n"));
console.log(`\n${"─".repeat(52)}\nBROWSER FIRST AID: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
