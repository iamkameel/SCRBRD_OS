/**
 * The groundsman's word (docs/design/GROUND_STAFF.md slice 1; db/221), on phones 390 wide, from signing in.
 *
 *   1. The groundsman says "Not yet, 07:30".
 *   2. A parent of each side, the visiting coach, the appointed umpire, the director and the public page read the one sentence.
 *   3. He says it can't be played on. The director lets it stand, then calls it off: everybody reads "Off", and the
 *      notices of the doubt are gone.
 *   4. Back on, and "Ready" said with no signal: it goes when there is some, with the time he said it, and the row clears.
 *
 *   pnpm build && node tools/run-smoke-api.mjs browser-word
 * Screenshots go to $WORD_SHOTS (default: ./word-shots).
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5380);
const API_PORT = port(8880);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const SHOTS = process.env.WORD_SHOTS || "word-shots";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", SERVE_CLIENT: "apps/web/dist", PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "walk-not-a-key-for-names-on-pages", PUBLIC_TRUST_PROXY_HOPS: "1", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });
async function open(width, path = "/", extra = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, ...extra });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(path.startsWith("/") ? `http://localhost:${WEB_PORT}${path}` : path, { waitUntil: "networkidle" });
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
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  const re = new RegExp(email.replace(/[.]/g, "\\."));
  if (!(await click(page, re, 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
/** Every tappable control is at least 44px, and no text is under 12px. */
async function floors(page, what) {
  const small = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('[data-testid="os-main"] button, [data-testid="os-main"] a')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height && r.height < 43.99) bad.push(`${(el.innerText || el.getAttribute("aria-label") || "").slice(0, 24)} ${Math.round(r.height)}px`);
    }
    return bad;
  });
  const tiny = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('[data-testid="os-main"] *')) {
      if (el.children.length === 0 && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 12) bad.push(el.textContent.trim().slice(0, 24));
    }
    return bad;
  });
  ok(`${what}: every control is 44px to tap`, small.length === 0, small.slice(0, 4).join("; "));
  ok(`${what}: no text under 12px`, tiny.length === 0, tiny.slice(0, 4).join("; "));
}


const HIS = "word.ground@example.invalid", THEIRS = "word.mum@example.invalid";
/** His phone, taken out of his pocket: the page wakes and reads again. */
const wake = async (p) => { await p.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await p.page.waitForTimeout(900); };
/** The word on the fixture this phone has open. */
async function reads(p) {
  await wake(p);
  const line = tid(p.page, "ground-word").first();
  await line.waitFor({ timeout: 8000 }).catch(() => {});
  return (await line.count()) ? (await line.innerText()).trim() : "(nothing)";
}

try {
  await mkdir(SHOTS, { recursive: true });
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const [{ day }] = await dbq(`select (sa_today() + 1)::text as day`);
  const [{ id: ground }] = await dbq(`insert into ground (school_id, name) values ($1, 'Word Walk Oval') returning id`, [HIL]);
  const [{ id: match }] = await dbq(
    `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, '1XI', 'Westville Boys'' High', $3, ($4::date + time '09:00') at time zone 'Africa/Johannesburg', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, WES, ground, day]);
  const [{ id: SARAH }] = await dbq(`select id from app_user where email = 'sarah@example.invalid'`);
  await dbq(`insert into fixture_publication (match_id, side, school_id, team_code, published, set_by) values ($1, 'home', $2, '1XI', true, $3)`, [match, HIL, SARAH]);
  const [{ id: gkId }] = await dbq(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Word Walk Groundsman', 'facilities') returning id`, [HIL, HIS]);
  await dbq(`insert into role_assignment (person_id, role, school_id) values ($1, 'facilities', $2)`, [gkId, HIL]);
  // A mother of a boy in the visiting side, linked and verified.
  const [{ id: mum }] = await dbq(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Word Walk Mother', 'guardian') returning id`, [WES, THEIRS]);
  const [{ id: link }] = await dbq(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [mum, WES]);
  await dbq(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
             select $1, p.id, 'parent', 'verified', $2, now(), 'granted', 'popia-2026-01', now() from player p where p.school_id = $3 and p.team_code = '1XI' order by p.id limit 1`, [link, SARAH, WES]);
  const [{ id: ump }] = await dbq(`select id from app_user where email = 'e.ndlovu@example.invalid'`);
  await dbq(`insert into role_assignment (person_id, role, school_id, fixture_id) values ($1, 'official', $2, $3)`, [ump, HIL, match]);
  await dbq(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'umpire', 'E Ndlovu', $3)`, [match, HIL, ump]);

  const status = async () => (await dbq(`select status from match where id = $1`, [match]))[0].status;
  const said = async () => dbq(`select word, reason, next_at, said_at from ground_word where ground_id = $1 order by received_at`, [ground]);
  /** The notices his words have sent this fixture's two sides: still standing, and all of them. */
  const told = async () => (await dbq(`select count(*) filter (where n.retracted_at is null)::int as open, count(*)::int as all, string_agg(n.title || ' ' || n.body, ' ') filter (where n.retracted_at is null) as words
     from ground_word_notice k join notification n on n.id = k.notification_id where k.match_id = $1`, [match]))[0];
  const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
  const shot = async (p, name) => {
    for (const scheme of ["light", "dark"]) {
      await p.page.emulateMedia({ colorScheme: scheme }); await p.page.waitForTimeout(250);
      await p.page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`), fullPage: name.startsWith("his") });
    }
  };

  group("1. The groundsman signs in on his phone and says Not yet, 07:30");
  const gk = await open(390, "/", { hasTouch: true });
  ok("he signs in", await signIn(gk.page, HIS));
  await tid(gk.page, "dayof-groundskeeper").waitFor({ timeout: 12000 });
  await tid(gk.page, `gk-day-${day}`).click();
  const g = gk.page.locator(`[data-testid="gk-ground"][data-ground-id="${ground}"]`);
  const tap = async (id) => { await g.locator(`[data-testid="${id}"]`).tap(); await gk.page.waitForTimeout(250); };
  await g.locator('[data-testid="gk-word"]').waitFor({ timeout: 8000 });
  ok("nobody has said anything: silence, in words", /No word yet from the ground\./.test(await g.innerText()));
  ok("he is told that the school sees it, with his name", await tid(gk.page, "gk-school-sees").count() === 1);
  await shot(gk, "his-1-asked"); await floors(gk.page, "his screen");
  await tap("gk-not-yet");
  ok("he is told who hears it before he says it", /both sides' families.*told it is in doubt/.test(await g.innerText()));
  await shot(gk, "his-2-again");
  await tap("gk-again-0730");
  ok("the word is held, with the time he will look again", await until(async () => (await said()).length === 1) && (await said())[0].word === "not_yet");
  await gk.page.waitForTimeout(800);
  const SENTENCE = (await g.locator('[data-testid="gk-word-stands"]').innerText()).trim();
  ok("his screen says what everybody reads", /^In doubt: next word from the ground at 07:30/.test(SENTENCE), SENTENCE);
  ok("both sides are told, by a notice with nobody's name", (await told()).open === 2 && !/Groundsman|Mother/.test((await told()).words));
  await shot(gk, "his-3-said");

  group("2. Everybody reads the same sentence, on a phone of their own");
  const people = [["a home parent", "parent@example.invalid"], ["a visiting parent", THEIRS], ["the visiting coach", "coach.wes@example.invalid"], ["the umpire", "e.ndlovu@example.invalid"], ["the director", "sarah@example.invalid"]];
  /** @type {Record<string, any>} */ const phone = {};
  for (const [who, email] of people) {
    const p = phone[who] = await open(390, who === "the director" ? "/" : `/app/matches/${match}`, { hasTouch: true });
    ok(`${who} signs in`, await signIn(p.page, email));
    if (who === "the director") continue;
    const line = await reads(p);
    ok(`${who} reads it`, line === SENTENCE, line);
    ok(`...and not who said it`, !/Word Walk Groundsman/.test(await text(p.page)));
    await shot(p, `reads-${who.replace(/ /g, "-")}`);
  }
  const dir = phone["the director"];
  const row = dir.page.locator(`[data-testid="ground-decide"][data-match-id="${match}"]`);
  await row.waitFor({ timeout: 12000 }).catch(() => {});
  ok("the director's Today has it at the top, with who said it", (await row.innerText().catch(() => "")).includes(SENTENCE) && /by Word Walk Groundsman/.test(await row.innerText().catch(() => "")));
  await shot(dir, "decides-1-not-yet");
  const pub = await open(390, `${API}/live/${match}`);
  await afterReads(pub.page, 1500);
  const pubText = await text(pub.page);
  ok("the public page of a published fixture says it too, with no name", pubText.includes(SENTENCE) && !/Word Walk/.test(pubText.replace(/Word Walk Oval/g, "")), pubText.slice(0, 200));
  await shot(pub, "public");

  group("3. He says it can't be played on; the director lets it stand, then calls it off");
  await tap("gk-cant-play"); await shot(gk, "his-4-why"); await tap("gk-why-waves");
  ok("held, and the match is as it was", await until(async () => (await said()).length === 2) && (await status()) === "scheduled");
  ok("the earlier notices are gone, two new ones stand", await until(async () => (await told()).all === 4) && (await told()).open === 2);
  await wake(dir); await until(async () => /The school is deciding/.test(await row.innerText()));
  ok("the director is asked", /The school is deciding[^]*Standing water/.test(await row.innerText()) && await row.getAttribute("data-urgent") === "true");
  await row.scrollIntoViewIfNeeded(); await shot(dir, "decides-2-cant"); await floors(dir.page, "the director's Today");
  await row.locator('[data-testid="ground-decide-wait"]').tap();
  ok("he lets it stand", await until(async () => /The school is waiting for the next word/.test(await row.innerText())));
  ok("a parent reads that", /waiting for the next word/.test(await reads(phone["a home parent"])));
  await row.locator('[data-testid="ground-decide-off"]').tap(); await shot(dir, "decides-3-sure");
  await row.locator('[data-testid="ground-decide-off-sure"]').tap();
  ok("he calls it off, from his phone", await until(async () => (await status()) === "abandoned"));
  ok("the row clears", await until(async () => (await row.count()) === 0));
  ok("no notice of the doubt is left", (await told()).open === 0);
  const off = (await dbq(`select count(*)::int as n from notification where subject_id = $1 and title like 'Called off%' and retracted_at is null and recipient_id is null`, [match]))[0].n;
  ok("each side has one that says it is called off", off === 2, String(off));
  for (const [who] of people.filter(([w]) => w !== "the director")) {
    const line = await reads(phone[who]);
    ok(`${who} reads Off`, line === "Off: the ground can't be played on.", line);
  }
  await shot(phone["a visiting parent"], "reads-off");

  group("4. The other way: put back on, the ground is ready, and the row clears");
  await dbq(`update match set status = 'scheduled' where id = $1`, [match]);
  await wake(dir); await row.waitFor({ timeout: 12000 }).catch(() => {});
  ok("back on, it is in doubt again, and the director is shown it", await row.count() === 1 && (await told()).open === 2);
  await wake(gk);
  await gk.ctx.setOffline(true);
  await tap("gk-ready");
  ok("with no signal it is kept on his phone, with the time", await tid(gk.page, "gk-word-kept").count() === 1 && (await said()).length === 2);
  ok("...and the page doesn't say it was lost", !/Not saved/.test(await text(gk.page)));
  await shot(gk, "his-5-kept");
  await gk.page.waitForTimeout(2500);
  await gk.ctx.setOffline(false);
  ok("it goes when the signal is back", await until(async () => (await said()).length === 3, 40000));
  const last = (await dbq(`select extract(epoch from received_at - said_at) as held from ground_word where ground_id = $1 and word = 'ready'`, [ground]))[0];
  ok("...with the time he said it, not the time it arrived", Number(last?.held) >= 2, String(last?.held));
  ok("what his word closed is open", (await dbq(`select count(*)::int as n from ground_closure where ground_id = $1`, [ground]))[0].n === 0);
  await wake(dir);
  ok("the director's row has gone", await row.count() === 0);
  for (const who of ["a home parent", "a visiting parent", "the visiting coach", "the umpire"]) {
    const line = await reads(phone[who]);
    ok(`${who} reads that it is ready`, /^The ground is ready, said at \d\d:\d\d/.test(line), line);
  }
  await gk.page.waitForTimeout(500); await shot(gk, "his-6-ready");
  const NO = "ERR_INTERNET_DISCONNECTED|Failed to fetch";
  for (const [who, p] of [["the groundsman", gk], ["the public page", pub], ...Object.entries(phone)]) {
    const e = p.errors.filter((/** @type {string} */ x) => !new RegExp(NO).test(x));
    ok(`no console errors (${who})`, e.length === 0, e.join(" | "));
  }
} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (apiErr.length) console.log(apiErr.join("").slice(-1500));
} finally {
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  apiProc.kill();
  web.close();
  console.log("\n" + "─".repeat(52));
  console.log(`BROWSER WORD: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
