/**
 * What a coach needs on the day (db/225), on phones 390 wide, from signing in.
 *
 *   1. The coach who scored a finished match asks for a correction; another coach of the school can't, and the
 *      director, not he, decides it.
 *   2. The ground staff say "Can't play" on his friendly. He calls it off from his Home; a parent reads it and has one
 *      notice; he puts it back on from the fixture.
 *   3. A league match, and one that has been tossed: he is told why not, and whom to ring.
 *
 *   pnpm build && node tools/run-smoke-api.mjs browser-coach-day
 * Screenshots go to $COACH_DAY_SHOTS (default: ./coach-day-shots).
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
import { buildPublicFixture } from "./fixture-public.mjs";
import { openDetails } from "./walk-tabs.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5386);
const API_PORT = port(8886);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const SHOTS = process.env.COACH_DAY_SHOTS || "coach-day-shots";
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


const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
const call = async (path, { method = "GET", token, body } = {}) => {
  const r = await fetch(API + path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const login = async (email) => (await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "coach-day" } })).body?.token;
const shot = async (p, name) => {
  for (const scheme of ["light", "dark"]) {
    await p.page.emulateMedia({ colorScheme: scheme }); await p.page.waitForTimeout(250);
    await p.page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
};
const COACH = "coach@example.invalid", PARENT = "parent@example.invalid";

try {
  await mkdir(SHOTS, { recursive: true });
  await until(async () => (await (await fetch(`${API}/api/health`)).json()).db === "ok", 15000);
  const [{ id: coachId }] = await dbq(`select id from app_user where email = $1`, [COACH]);
  const { pub2 } = await buildPublicFixture(dbq, { uncountedFour: true });
  // He scored it: his hand is on every ball of it.
  await dbq(`alter table ball_event disable trigger user`);
  await dbq(`update ball_event set scorer_user_id = $2 where match_id = $1`, [pub2, coachId]);
  await dbq(`alter table ball_event enable trigger user`);

  group("1. The coach who scored it asks for a correction, and somebody else decides");
  const c = await open(390, `/app/matches/${pub2}`, { hasTouch: true });
  ok("he signs in", await signIn(c.page, COACH));
  ok("he is offered the asking", await until(async () => (await tid(c.page, "mc-confirm-open").count()) === 1));
  await tid(c.page, "mc-confirm-open").click();
  await tid(c.page, "mc-confirm-delivery").selectOption({ index: 1 });
  // What it should have been, as well as why (db/224).
  await tid(c.page, "mc-confirm-kind").selectOption("run");
  await tid(c.page, "mc-confirm-runs").selectOption("0");
  await tid(c.page, "mc-confirm-reason").fill("He played and missed: that ball was a dot.");
  await tid(c.page, "mc-confirm-submit").scrollIntoViewIfNeeded(); await shot(c, "1-asks"); await floors(c.page, "the asking");
  await tid(c.page, "mc-confirm-submit").click();
  ok("it is asked, and he is told it waits", await until(async () => /does not change the score until it is approved/.test(await text(c.page))));
  const [asked] = await dbq(`select id, state, requested_by from scoring_amendment where match_id = $1`, [pub2]);
  ok("...held as his, and waiting", asked?.state === "pending" && asked.requested_by === coachId);
  const coachTok = await login(COACH);
  ok("he can't decide it", (await call(`/api/amendments/${asked.id}/decide`, { method: "POST", token: coachTok, body: { approve: true } })).body?.ok === false);
  ok("the director reads it as hers to decide", (await call(`/api/matches/${pub2}/corrections`, { token: await login("sarah@example.invalid") })).body?.amendments?.[0]?.canDecide === true);
  const wes = await login("coach.wes@example.invalid");
  ok("a coach who didn't score it can't ask", (await call(`/api/matches/${pub2}/amendments`, { method: "POST", token: wes, body: { targetKey: "x", reason: "x" } })).status === 403);
  ok("no console errors", c.errors.length === 0, c.errors.join(" | "));
  await c.ctx.close();

  group("2. The ground can't be played on: he calls his friendly off, and puts it back on");
  const [{ id: ground }] = await dbq(`insert into ground (school_id, name) values ($1, 'Coach Day Oval') returning id`, [HIL]);
  const fixture = async (hour, extra = "null") => (await dbq(
    `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, sport, format, overs, status, competition_id)
     values ($1, '1XI', $2, '1XI', 'Westville', $3, (sa_today() + $4::time) at time zone 'Africa/Johannesburg', 'cricket', 'T20', 20, 'scheduled', ${extra}) returning id`, [HIL, WES, ground, hour]))[0].id;
  const match = await fixture("23:58");
  await dbq(`insert into ground_word (client_key, ground_id, for_day, word, reason, said_by, said_at) values (gen_random_uuid(), $1, sa_today(), 'cant', 'soft', $2, now())`, [ground, coachId]);
  const status = async () => (await dbq(`select status from match where id = $1`, [match]))[0].status;
  const h = await open(390, "/", { hasTouch: true });
  ok("he signs in", await signIn(h.page, COACH));
  const row = h.page.locator(`[data-testid="ground-decide"][data-match-id="${match}"]`);
  await row.waitFor({ timeout: 12000 }).catch(() => {});
  ok("his Home asks him", /can't be played on/.test(await row.innerText().catch(() => "")));
  await row.scrollIntoViewIfNeeded(); await shot(h, "2-home"); await floors(h.page, "his Home");
  await row.locator('[data-testid="ground-decide-off"]').tap();
  await row.locator('[data-testid="ground-decide-off-sure"]').tap();
  ok("he calls it off", await until(async () => (await status()) === "abandoned"));
  const told = async (like) => (await dbq(`select count(*)::int as n from notification where subject_id = $1 and school_id = $2 and title like $3 and retracted_at is null`, [match, HIL, like]))[0].n;
  ok("his side's families hear once", (await told("Called off%")) === 1);
  const mum = await open(390, `/app/matches/${match}`, { hasTouch: true });
  ok("a parent signs in", await signIn(mum.page, PARENT));
  ok("...reads that it is off", await until(async () => /Off: the ground can't be played on/.test(await text(mum.page))));
  ok("...and has nothing to decide", (await tid(mum.page, "day-call").count()) === 0);
  await shot(mum, "2-parent"); await mum.ctx.close();

  const details = async (id) => {
    const p = await open(390, `/app/matches/${id}`, { hasTouch: true });
    await signIn(p.page, COACH);
    await openDetails(p.page, id);
    await tid(p.page, "day-call").waitFor({ timeout: 8000 }).catch(() => {});
    return p;
  };
  const f = await details(match);
  ok("the fixture says it is off, and how to undo it", /If that was a mistake, put it back on/.test(await tid(f.page, "day-call").innerText().catch(() => "")), (await text(f.page)).slice(0, 300));
  await tid(f.page, "day-call").scrollIntoViewIfNeeded(); await shot(f, "3-off"); await floors(f.page, "the fixture");
  await tid(f.page, "day-call-back").tap(); await tid(f.page, "day-call-sure").tap();
  ok("back on", await until(async () => (await status()) === "scheduled"));
  await tid(f.page, "day-call-postpone").waitFor({ timeout: 8000 });
  await shot(f, "3-on");
  await tid(f.page, "day-call-postpone").tap(); await shot(f, "3-sure"); await tid(f.page, "day-call-sure").tap();
  ok("postponed, and the office named for its new date", await until(async () => (await status()) === "postponed" && /Postponed\. The office gives .*Ring /.test(await tid(f.page, "day-call").innerText())));
  ok("no console errors", f.errors.length === 0 && h.errors.length === 0, [...f.errors, ...h.errors].join(" | "));
  await f.ctx.close(); await h.ctx.close();

  group("3. Not his: a league match, and one the umpires have");
  await dbq(`alter table match disable trigger user`);
  await dbq(`update match set status = 'scheduled', competition_id = (select id from competition limit 1) where id = $1`, [match]);
  await dbq(`alter table match enable trigger user`);
  const l = await details(match);
  ok("a league match: why not, and whom to ring", /league match, so the office decides[^]*Ring Sarah Mokoena \(director of sport\)/.test(await tid(l.page, "day-call").innerText().catch(() => "")), await tid(l.page, "day-call").innerText().catch(() => ""));
  ok("...and no button", (await tid(l.page, "day-call").locator("button").count()) === 0);
  await tid(l.page, "day-call").scrollIntoViewIfNeeded(); await shot(l, "4-league"); await l.ctx.close();
  const decide = (token, act = "abandoned") => call(`/api/fixtures/${match}/on-the-day`, { method: "POST", token, body: { act } });
  ok("the server says the same", (await decide(coachTok)).body?.error === "league");
  await dbq(`alter table match disable trigger user`);
  await dbq(`update match set competition_id = null, status = 'live' where id = $1`, [match]);
  await dbq(`alter table match enable trigger user`);
  ok("once the umpires have it, it is theirs", (await decide(coachTok)).body?.error === "umpires");
  ok("the visiting coach decides nothing", (await decide(wes)).status === 403 && (await call(`/api/fixtures/${match}/on-the-day`, { token: wes })).status === 404);
  ok("a word that is no act is refused", (await decide(coachTok, "complete")).status === 400);
  ok("...and the office's own route stays shut to him", (await call(`/api/fixtures/${match}`, { method: "POST", token: coachTok, body: { status: "abandoned" } })).status === 403);
} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (apiErr.length) console.log(apiErr.join("").slice(-1500));
} finally {
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  apiProc.kill();
  web.close();
  console.log("\n" + "─".repeat(52));
  console.log(`BROWSER COACH DAY: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
