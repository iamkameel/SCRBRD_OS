#!/usr/bin/env node
/**
 * A coach looks up a boy at his school (db/250; docs/design/GA-I26a_assessment_history.md §3.1).
 * Kameel, 29 Dec 2026: "A coach from the same school can see ratings."
 *
 * Over the API, GET /api/read/coach_lookup?playerId=:
 *   - the coach of another side reads one row: the boy's own coach's figures, and the newest standing score of
 *     each skill with its day; no score taken back, no note, no injury, nothing else about him, no-store
 *   - another school's coach, the assistant coach, the scorer, another boy's parent, his own parent, a pupil and
 *     the owner's key get no row; without his id it is refused
 *   - he still reads none of the boy's history, targets, notes or injuries, and may not rate him; the office finds who looked
 *
 * On a phone, 390 wide, from signing in, as that coach (the 2XI's, looking up a boy of the 1XI):
 *   - he finds him by the header's search, and reads his figures, his form and his ratings on one page, with the
 *     one line saying his own coaches keep their notes; and no button to anything else about him
 *   - he finds him from Squad, under the 1XI: a card with the one door to the same page
 *   - a boy nobody has rated, a read that failed (and Try again), and a boy the server does not open each say so
 *   - on Skills he is not listed as "Not assessed yet"
 *   - the boy's own coach opens the full page, as before
 *
 * Whose birth dates a coach reads (db/260; Kameel, 30 Dec 2026: "Yes, own side only."), on the same phone, as the
 * U14A's coach and its team manager: a boy of the 1XI is "Under 17" and no date or age, on his page, on his card and
 * in what the server sends; a boy of their own is his date of birth.
 * Floors: 12px, 44px, and nothing wider than the phone at 320. SHOTS=<dir> keeps pictures at 390 and 320.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-coach-lookup.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4497), API_PORT = port(9097);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg" };
const SHOTS = process.env.SHOTS || null;
const HIL = "11111111-1111-1111-1111-111111111111";
const HIM = "aaaaaaaa-0000-0000-0000-000000000002";      // T Bekker, 1XI
const OWN = "coach@example.invalid", OTHER = "coach2@example.invalid", ASST = "lookup.assistant@example.invalid";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 400)}`); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type }); res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const owner = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await owner.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });

const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, cache: res.headers.get("cache-control"), body: await res.json().catch(() => null) };
};
const login = async (email) => (await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-lookup" } })).body?.token;
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const textOf = (loc) => loc.first().innerText({ timeout: 4000 }).catch(() => "");

async function open({ width = 390, theme = "floodlit" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)}; try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch (e) {}`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
async function signIn(page, email) {
  await page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first().click({ timeout: 8000 }).catch(() => {});
  await page.locator("#login-email").fill(email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 8000 });
  try { await tid(page, "os-main").waitFor({ timeout: 12000 }); await afterReads(page, 1500); return true; } catch { return false; }
}
const FIELD = 'input[aria-label="Search, or ask Stats-Magic"]';
/** Find him by the header's search, and tap him. */
async function find(page, name) {
  if (!(await page.locator(FIELD).count())) { await tid(page, "topbar-search").click({ timeout: 6000 }); await page.waitForSelector(FIELD, { timeout: 6000 }); }
  await page.fill(FIELD, name);
  await afterReads(page, 700);
  await page.locator('[data-testid="search-player"]').first().click({ timeout: 6000 });
  await afterReads(page, 1200);
}
const go = async (page, key) => { const l = await destLocator(page, key); await l.click({ timeout: 6000 }); await afterReads(page, 1200); };
/** The floors over the page, and anything wider than the phone. */
const floors = (page) => page.evaluate(() => {
  const bad = [], main = document.querySelector('[data-testid="lookup-page"]');
  for (const n of main ? main.querySelectorAll("*") : []) {
    const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (own && parseFloat(getComputedStyle(n).fontSize) < 12) bad.push(`small: ${n.textContent.trim().slice(0, 30)}`);
    const r = n.getBoundingClientRect();
    if (r.width && r.right > innerWidth + 1) bad.push(`wide: ${n.tagName} ${Math.round(r.right)}`);
    if (n.tagName === "BUTTON" && r.height < 43.5) bad.push(`tap: ${n.textContent.trim().slice(0, 30)}`);
  }
  if (document.documentElement.scrollWidth > innerWidth) bad.push(`page ${document.documentElement.scrollWidth}`);
  return bad;
});
/** The whole page in one picture, the menu at its foot: the phone made as tall as the page. */
const shot = async (page, name) => {
  if (!SHOTS) return;
  const was = page.viewportSize();
  await mkdir(SHOTS, { recursive: true });
  await page.setViewportSize({ width: was.width, height: Math.max(was.height, await page.evaluate(() => document.documentElement.scrollHeight)) });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  await page.setViewportSize(was);
};

try {
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); }

  group("The stage: a boy of the 1XI with scores of three groups, one taken back, a note and an injury");
  const [{ id: coachId }] = await q(`select id from app_user where email = $1`, [OWN]);
  const score = (category, metric, n, days) => q(`insert into player_skill (player_id, assessed_on, category, metric, score, assessed_by) values ($1, sa_today() - $2::int, $3, $4, $5, $6) returning id`, [HIM, days, category, metric, n, coachId]);
  await score("technical", "shotRange", 9, 120);
  for (const [c, m, n] of [["technical", "shotRange", 14], ["technical", "footwork", 11], ["technical", "againstPace", 3], ["mental", "temperament", 12], ["physical", "speed", 16]]) await score(c, m, n, 40);
  const [{ id: wrong }] = await score("technical", "footwork", 19, 2);
  await q(`insert into development_note (school_id, player_id, author_id, body) values ($1, $2, $3, 'Walk: a quiet word about home')`, [HIL, HIM, coachId]);
  await q(`insert into injury (school_id, player_id, injury_type, date_injured) values ($1, $2, 'Walk ankle', sa_today() - 5)`, [HIL, HIM]);
  await q(`with u as (insert into app_user (school_id, email, name, role) values ($1, $2, 'L Assist', 'assistantcoach') returning id)
           insert into role_assignment (person_id, role, school_id, team_code) select id, 'assistantcoach', $1, '2XI' from u`, [HIL, ASST]);
  const own = await login(OWN), other = await login(OTHER);
  const took = await call(`/api/skills/${wrong}/withdraw`, { method: "POST", token: own, body: { reason: "Walk: the wrong boy" } });
  ok("his own coach takes one score back", took.status === 200 || took.status === 201, `${took.status} ${JSON.stringify(took.body)}`);

  group("The read: the coach of another side, and nobody else");
  const path = `/api/read/coach_lookup?playerId=${HIM}`;
  const got = await call(path, { token: other });
  const row = got.body?.rows?.[0];
  ok("the 2XI's coach reads one row about him", got.status === 200 && got.body.rows.length === 1 && row.player_id === HIM && row.team_code === "1XI", JSON.stringify(got.body).slice(0, 300));
  const his = (await call(`/api/read/career?playerId=${HIM}`, { token: own })).body.rows[0];
  const SAME = ["runs", "balls_faced", "fours", "sixes", "dismissals", "runs_conceded", "balls_bowled", "wides", "no_balls", "wickets", "bat_matches", "bowl_matches"];
  ok("...the figures his own coach reads, and there are some", Number(row?.runs) > 0 && SAME.every((k) => String(row?.[k]) === String(his?.[k])), JSON.stringify({ row, his }));
  const stands = Object.fromEntries((row?.ratings ?? []).map((s) => [s.metric, s.score]));
  ok("...where each skill stands today: the newest score, never the one taken back", JSON.stringify(stands) === JSON.stringify({ temperament: 12, speed: 16, againstPace: 3, footwork: 11, shotRange: 14 }), JSON.stringify(stands));
  ok("...each with its day and nothing else", (row?.ratings ?? []).every((s) => Object.keys(s).sort().join() === "category,metric,on,score" && /^\d{4}-\d\d-\d\d$/.test(s.on)));
  ok("...and no note, reason, injury or coach's name in it", !/quiet word|wrong boy|ankle|Hendricks|assess|note|injur|born|phone/i.test(JSON.stringify(got.body.rows)), JSON.stringify(got.body.rows));
  ok("...kept by no browser", /no-store/.test(got.cache ?? ""), got.cache);
  for (const [who, email] of [["another school's coach", "coach.wes@example.invalid"], ["the assistant coach of another side", ASST], ["the scorer", "scorer@example.invalid"], ["another boy's parent", "parent.whitfield@example.invalid"],
    ["his own parent", "parent.bekker@example.invalid"], ["a pupil", "pillay@example.invalid"], ["the principal", "principal@example.invalid"], ["the owner's key", "owner@example.invalid"]]) {
    const t = await login(email), r = await call(path, { token: t });
    ok(`${who}: no row`, (!t && r.status === 401) || (r.status === 200 && r.body.rows.length === 0), `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  }
  ok("signed out: refused", (await call(path)).status === 401);
  ok("without his id: refused, so nobody asks for the school at once", (await call("/api/read/coach_lookup", { token: other })).status === 400);
  for (const r of ["skills_history", "targets", "notes", "coaching_points"]) {
    const a = await call(`/api/read/${r}?playerId=${HIM}`, { token: other });
    ok(`he still reads none of the boy's ${r}`, a.status === 200 && a.body.rows.filter((x) => x.player_id === HIM).length === 0, `${a.status} ${a.body?.rows?.length}`);
  }
  ok("...nor his injury", !JSON.stringify((await call("/api/read/injuries", { token: other })).body).includes("Walk ankle"));
  const rate = await call("/api/assessments", { method: "POST", token: other, body: { playerId: HIM, scores: { "technical.shotRange": 20 }, scoresList: [{ category: "technical", metric: "shotRange", score: 20 }] } });
  ok("...and may not rate him", rate.status >= 400 && (await q(`select 1 from player_skill where player_id = $1 and score = 20`, [HIM])).length === 0, `${rate.status}`);
  const office = await login("registrar@example.invalid");
  const logged = (await call(`/api/read/access_log?playerId=${HIM}`, { token: office })).body?.rows?.filter((r) => r.resource === "coach_lookup") ?? [];
  ok("the office asks who read his record, and finds the coach's look and nobody's refusal", logged.length === 1 && logged[0].fields.join() === "figures,ratings" && logged[0].school_id === HIL, JSON.stringify(logged));

  group("On his phone, from signing in: the header's search");
  const a = await open();
  ok("the 2XI's coach signs in", await signIn(a.page, OTHER));
  await find(a.page, "bekker");
  await tid(a.page, "lookup-ratings-technical").waitFor({ timeout: 10000 }).catch(() => {});
  const page = await textOf(tid(a.page, "lookup-page"));
  ok("he reads who the boy is, and his side", /Bekker/.test(await textOf(tid(a.page, "lookup-name"))) && /1st XI/.test(await textOf(tid(a.page, "lookup-side"))), page);
  ok("the one line says whose the notes are", (await textOf(tid(a.page, "lookup-line"))) === "You see his figures and ratings. His own coaches keep their notes.");
  ok("his figures, with what they were made from", new RegExp(`${row.runs} runs`).test(await textOf(tid(a.page, "lookup-bat"))), await textOf(tid(a.page, "lookup-figures")));
  ok("his last innings, with their days", (await tid(a.page, "lookup-form").locator("li").count()) === row.last_innings.length && row.last_innings.length > 0);
  ok("his ratings, each with its score and its day", /3\s+\d{1,2} \w{3} 20\d\d$/.test((await textOf(tid(a.page, "lookup-rating-againstPace"))).trim()) && /14/.test(await textOf(tid(a.page, "lookup-rating-shotRange"))), await textOf(tid(a.page, "lookup-ratings-technical")));
  const colours = await a.page.$$eval('[data-testid^="lookup-rating-"] span[aria-hidden="true"] > span', (els) => [...new Set(els.map((e) => e.style.background))]);
  ok("a 3 is drawn in the colour of a 16", colours.length === 1, colours.join(" / "));
  ok("no verdict on him, and nothing he may not read", !/excellent|poor|average\b(?! \d)|weak|improv|declin|focus|target|injur|ankle|quiet|absent|born|\bage \d/i.test(page), page);
  ok("no button and no link on the page: there is nothing else to open", (await tid(a.page, "lookup-page").locator("button, a").count()) === 0);
  ok("the full page is not behind it", (await tid(a.page, "player-page").count()) + (await tid(a.page, "player-record").count()) === 0);
  ok("the floors hold at 390", (await floors(a.page)).length === 0, (await floors(a.page)).join("; "));
  await shot(a.page, "lookup-390-dark");

  group("From Squad, under the 1XI");
  await go(a.page, "squad");
  await tid(a.page, `squad-row-${HIM}`).waitFor({ timeout: 3000 }).catch(() => {});
  if (!(await tid(a.page, `squad-row-${HIM}`).count())) {
    const sides = a.page.locator('[data-testid="squad-other-sides"], button:has-text("Other sides")').first();
    if (await sides.count()) await sides.click({ timeout: 3000 }).catch(() => {});
    const sel = a.page.locator("select", { has: a.page.locator('option[value="1XI"]') }).first();
    if (await sel.count()) await sel.selectOption("1XI"); else await a.page.locator("button", { hasText: /^1st XI/ }).first().click({ timeout: 4000 }).catch(() => {});
    await afterReads(a.page, 1000);
  }
  await tid(a.page, `squad-row-${HIM}`).locator("button").first().click({ timeout: 6000 }).catch(() => {});
  await tid(a.page, "squad-lookup").waitFor({ timeout: 6000 }).catch(() => {});
  ok("his card there has one door, and no figure, availability or skill of its own", (await tid(a.page, "squad-lookup").count()) === 1 && (await tid(a.page, "squad-panel").count()) === 0
     && (await tid(a.page, "squad-lookup").locator("button").count()) === 2, await textOf(tid(a.page, "squad-rows")));
  ok("...and no row of theirs says he has no innings", !/No innings/.test(await textOf(tid(a.page, "squad-rows"))));
  await shot(a.page, "squad-card-390-dark");
  await tid(a.page, "squad-lookup-open").click({ timeout: 6000 }).catch(() => {});
  await tid(a.page, "lookup-ratings-technical").waitFor({ timeout: 10000 }).catch(() => {});
  ok("...and it opens the same page", /Bekker/.test(await textOf(tid(a.page, "lookup-name"))));

  group("Every other answer, said");
  await find(a.page, "naidoo");
  await tid(a.page, "lookup-unrated").waitFor({ timeout: 10000 }).catch(() => {});
  ok("a boy nobody has rated", /Nobody has rated him yet/.test(await textOf(tid(a.page, "lookup-unrated"))), await textOf(tid(a.page, "lookup-page")));
  await shot(a.page, "unrated-390-dark");
  await go(a.page, "skills");
  ok("Skills does not list the 1XI's boys to him as not assessed", !/Bekker|Naidoo/.test(await textOf(tid(a.page, "os-main"))), await textOf(tid(a.page, "os-main")));
  ok("no error on the way", a.errors.length === 0, a.errors.join(" | "));
  await a.ctx.close();

  const b = await open({ width: 320, theme: "daylight" });
  ok("again at 320, in daylight", await signIn(b.page, OTHER));
  let how = "fail";
  await b.page.route(/\/api\/read\/coach_lookup/, (r) => (how === "fail" ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"walk"}' })
    : how === "none" ? r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"rows":[]}' }) : r.continue()));
  await find(b.page, "bekker");
  await tid(b.page, "lookup-read-state").waitFor({ timeout: 10000 }).catch(() => {});
  ok("a read that failed says so, with Try again", /couldn.t|could not/i.test(await textOf(tid(b.page, "lookup-read-state"))) && (await tid(b.page, "lookup-read-state").locator("button").count()) === 1, await textOf(tid(b.page, "lookup-page")));
  ok("...within the floors", (await floors(b.page)).length === 0, (await floors(b.page)).join("; "));
  await shot(b.page, "failed-320-light");
  how = "ok";
  await tid(b.page, "lookup-read-state").locator("button").click({ timeout: 4000 }).catch(() => {});
  await tid(b.page, "lookup-ratings-technical").waitFor({ timeout: 10000 }).catch(() => {});
  ok("...and Try again brings him", /3/.test(await textOf(tid(b.page, "lookup-rating-againstPace"))));
  ok("the floors hold at 320, and nothing is wider than the phone", (await floors(b.page)).length === 0, (await floors(b.page)).join("; "));
  await shot(b.page, "lookup-320-light");
  how = "none";
  await find(b.page, "naidoo");
  await tid(b.page, "lookup-refused").waitFor({ timeout: 10000 }).catch(() => {});
  ok("a boy the server does not open says only that", /can.t see this page/.test(await textOf(tid(b.page, "lookup-refused"))) && !/Naidoo/.test(await textOf(tid(b.page, "lookup-refused"))));
  await shot(b.page, "refused-320-light");
  ok("no error on the way", b.errors.length === 0, b.errors.join(" | "));
  await b.ctx.close();

  group("Whose birth dates: the U14A's coach, and its team manager");
  const Y = Number((await q(`select extract(year from sa_today())::int as y`))[0].y);
  const [{ id: mine }] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, 'U14A', 'P Walkfourteen', 61, 'batter', make_date($2, 3, 9)) returning id`, [HIL, Y - 14]);
  await q(`update player set born = make_date($2, 8, 23) where id = $1`, [HIM, Y - 17]);
  // Thirteen until 9 March, fourteen from then: his age today, whatever day this runs.
  const HIS_AGE = (await q(`select extract(year from age(sa_today(), born))::int as n from player where id = $1`, [mine]))[0].n;
  for (const [email, name, role] of [["lookup.u14@example.invalid", "U Fourteen", "coach"], ["lookup.u14mgr@example.invalid", "M Fourteen", "teammanager"]]) {
    await q(`with u as (insert into app_user (school_id, email, name, role, teams) values ($1, $2, $3, $4, '{U14A}') returning id)
             insert into role_assignment (person_id, role, school_id, team_code) select id, $4, $1, 'U14A' from u`, [HIL, email, name, role]);
  }
  const overview = async (page) => { await page.locator("button, [role=tab]", { hasText: /^overview$/i }).first().click({ timeout: 4000 }).catch(() => {}); await afterReads(page, 600); };
  const DATE = /23 Aug|\b(?:19|20)\d\d-\d\d|\bage \d|\bborn\b/i;
  for (const [email, who] of [["lookup.u14@example.invalid", "coach"], ["lookup.u14mgr@example.invalid", "manager"]]) {
    const rows = (await call("/api/read/players", { token: await login(email) })).body.rows, his = rows.find((r) => r.id === HIM), own14 = rows.find((r) => r.id === mine);
    ok(`the U14A's ${who} is sent the 1XI boy's group and no date`, his?.born == null && his?.age_group === 17, JSON.stringify(his));
    ok("...his own boy's date, and no other side's", own14?.born != null && rows.every((r) => r.team_code === "U14A" || r.born == null), JSON.stringify(own14));
    const d = await open();
    ok(`the ${who} signs in`, await signIn(d.page, email));
    await go(d.page, "squad");
    await d.page.locator(`[data-testid="squad-row-${mine}"] button`).first().click({ timeout: 6000 }).catch(() => {});
    await afterReads(d.page, 800);
    ok("on Squad his own boy is his age", new RegExp(`Age\\s*${HIS_AGE}|${HIS_AGE}\\s*Age`, "i").test(await textOf(tid(d.page, "os-main"))), await textOf(tid(d.page, "os-main")));
    await shot(d.page, `dates-${who}-own-squad-390`);
    if (who === "manager") {                            // the coach has the one door instead, walked above
      await d.page.locator("button", { hasText: /^(?:1XI|1st XI)$/ }).first().click({ timeout: 4000 }).catch(() => {});
      await afterReads(d.page, 800);
      await d.page.locator(`[data-testid="squad-row-${HIM}"] button`).first().click({ timeout: 6000 }).catch(() => {});
      await tid(d.page, "squad-panel").waitFor({ timeout: 6000 }).catch(() => {});
      const card = await textOf(tid(d.page, "squad-panel"));
      ok("...and a 1XI boy's card says \"Under 17\", with no date or age", /Under 17/.test(card) && !DATE.test(card) && !/hidden|not allowed|restricted/i.test(card), card);
      await shot(d.page, "dates-manager-other-squad-390");
    }
    await find(d.page, "walkfourteen");
    await overview(d.page);
    ok("on his own boy's page, the date he was born", new RegExp(`9 Mar(?:ch)? ${Y - 14}`).test(await textOf(tid(d.page, "os-main"))), await textOf(tid(d.page, "os-main")));
    await shot(d.page, `dates-${who}-own-page-390`);
    await find(d.page, "bekker");
    if (who === "manager") await overview(d.page);
    const seen = await textOf(tid(d.page, "os-main"));
    ok("on the 1XI boy's page, \"Under 17\"", /Bekker/.test(seen) && /Under 17/.test(seen), seen);
    ok("...and no date, year or age, and nothing that says there is one", !DATE.test(seen) && !new RegExp(String(Y - 17)).test(seen) && !/hidden|not allowed|restricted/i.test(seen), seen);
    ok("...nothing wider than the phone", (await d.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) === true);
    await shot(d.page, `dates-${who}-other-page-390`);
    ok("no error on the way", d.errors.length === 0, d.errors.join(" | "));
    await d.ctx.close();
  }

  group("His own coach");
  const c = await open();
  await signIn(c.page, OWN);
  await find(c.page, "bekker");
  await tid(c.page, "player-page").waitFor({ timeout: 10000 }).catch(() => {});
  ok("opens the full page, as before", (await tid(c.page, "player-page").count()) === 1 && (await tid(c.page, "lookup-page").count()) === 0);
  await c.ctx.close();
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e.stack?.split("\n").slice(0, 4).join("\n"));
} finally {
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill("SIGTERM");
  await owner.end();
}
if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").split("\n").slice(0, 12).join("\n"));
console.log(`\n${"─".repeat(52)}\nBROWSER COACH LOOKUP SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
