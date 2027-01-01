/**
 * MY PROFILE, END TO END IN A BROWSER (Kameel, 30 Dec 2026: "i wasn't able to find My Profile as a player or other
 * users. I couldn't show them a players entire career").
 *
 * A boy with 40 innings over three seasons, written into the log as a scorer's pad writes them; then each person signs
 * in on a phone 390 wide and opens My profile from the menu in one tap: the boy (his whole career), his parent (her own
 * page, and his career), a coach (his page, and the boy's), a scorer, an umpire and the office. Then a boy with nothing
 * yet, the widths from 320 to 1366 in both themes, a long name, and one read failing without taking the page down.
 *
 * Pictures: SHOTS=dir
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { retireMatches } from "./retire-match.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { narrowAudit } from "./a11y-narrow.mjs";
import { mkdirSync } from "node:fs";

const WEB_PORT = port(4399);
const API_PORT = port(8949);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";      // R Pillay, Hilton 1st XI; D Pillay's son
const WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";   // a team-mate
const WES = "22222222-2222-2222-2222-222222222222", WES_PACE = "bbbbbbbb-0000-0000-0000-000000000001";
const KHUMALO = "aaaaaaaa-0000-0000-0000-000000000013", NAIDOO = "aaaaaaaa-0000-0000-0000-000000000003";   // medium, spin
const made = { matches: /** @type {string[]} */ ([]) };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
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

async function open(width, path, scheme = "dark") {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  if (process.env.WALK_CPU_THROTTLE) await (await ctx.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.WALK_CPU_THROTTLE) });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  const keyed = [];
  // Reads only: the document itself is at the address.
  page.on("request", (r) => { if (r.url().includes("/api/")) keyed.push(r.url()); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors, keyed };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 8000 }).catch(() => "");
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  return true;
};
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  const landed = await page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 }).then(() => true, () => false);
  await afterReads(page, 2500);
  return landed;
}
const pageNow = (page) => tid(page, "os-main").getAttribute("data-page").catch(() => null);
const pathOf = (page) => new URL(page.url()).pathname;
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const devToken = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, deviceId: "profile-walk" }) })).json())?.token;
const readRows = async (token, path) => (await (await fetch(`${API}/api/read/${path}`, { headers: { authorization: `Bearer ${token}` } })).json().catch(() => null))?.rows ?? [];

const SHOTS = process.env.SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** The whole page in one picture: the shell scrolls inside, so the window is made as tall as what is in it. */
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.waitForFunction(() => !document.querySelector('[data-testid="profile-shape"]'), null, { timeout: 20000 }).catch(() => {});
  const size = page.viewportSize();
  const tall = await page.evaluate(() => { const m = document.querySelector(".os-main"); return Math.ceil(Math.max(m?.scrollHeight ?? 0, document.documentElement.scrollHeight) + 120); });
  await page.setViewportSize({ width: size.width, height: Math.min(9000, Math.max(size.height, tall)) });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  await page.setViewportSize(size);
};
/** One chart alone, for the pictures of it. */
const CHARTS = process.env.CHART_SHOTS ?? null;
if (CHARTS) mkdirSync(CHARTS, { recursive: true });
const chart = async (page, id, name) => { if (!CHARTS || !(await tid(page, id).count())) return; const css = await page.addStyleTag({ content: '[data-testid="mnav"]{visibility:hidden}' }); await tid(page, id).first().screenshot({ path: join(CHARTS, `${name}.png`) }); await css.evaluate((e) => e.remove()); };
async function floors(page, root, label) {
  const a = await narrowAudit(page, { root: `[data-testid="${root}"]` });
  ok(`${label}: the page is there`, a.found);
  ok(`${label}: nothing read under 12px, nothing tapped under 44px`, a.small.length === 0 && a.tiny.length === 0, [...a.small, ...a.tiny].join(" · "));
  ok(`${label}: every word clears its contrast`, a.weak.length === 0, a.weak.join(" · "));
  ok(`${label}: nothing sideways or off the screen`, !(await sideways(page)) && a.offscreen.length === 0, a.offscreen.join(" · "));
}
/** From wherever he is, on a phone: the Menu, then its first line. */
async function toProfile(page) {
  await tid(page, "header-account").click();
  await tid(page, "header-account-menu").waitFor({ timeout: 5000 });
  const first = await page.$eval('[data-testid="header-account-menu"] [role="menuitem"]', (e) => e.getAttribute("data-testid"));
  await tid(page, "menu-me").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="os-main"]')?.getAttribute("data-page") === "me", null, { timeout: 8000 }).catch(() => {});
  await afterReads(page, 4000);
  return first;
}

// He has been in this side since 2023: a pupil reads a match his membership of the side covers, and the seed's begins this year.
const joined = await q("select id, joined_on::text as joined_on from team_membership where player_id = $1", [PILLAY]);
await q("update team_membership set joined_on = '2023-01-10' where player_id = $1", [PILLAY]);
// His coach has rated him in all four groups; a team-mate stays as the seed has him.
for (const [cat, metric, score] of [["technical", "footwork", 14], ["technical", "timing", 16], ["mental", "concentration", 12], ["tactical", "strikeRotation", 13], ["physical", "fielding", 11]])
  await q("insert into player_skill (player_id, assessed_on, assessed_by, category, metric, score) values ($1, current_date - 20, (select id from app_user where email = 'coach@example.invalid'), $2, $3, $4)", [PILLAY, cat, metric, score]);
// ── Three seasons of his cricket ─────────────────────────────────
const SEASONS = [2024, 2025, 2026], PER = [12, 14, 14];
const SCORES = [23, 0, 51, 8, 34, 12, 67, 4, 41, 19, 28, 104, 15, 9];
const WAYS = ["bowled", "caught", "lbw", "run_out", null, "stumped", "caught"];
const OPP = ["Hill College", "Valley High", "St Oswin's", "Riverside", "Northfield College and Preparatory School"];
const U = (await q("select id from app_user where email = 'coach@example.invalid'"))[0].id;
let n = 0;
for (const [s, year] of SEASONS.entries()) for (let i = 0; i < PER[s]; i++, n++) {
  const day = new Date(Date.UTC(year, 1, 3 + i * 7, 8));
  if (year === 2026 && day > new Date()) continue;
  const id = `d0d0d0d0-0000-4000-8000-${String(n + 1).padStart(12, "0")}`;
  made.matches.push(id);
  // One in four is against a school on SCRBRD, whose own bowler (pace) is on the sheet; one in four an inter-house match, his
  // own school's medium pacer and spinner bowling to him; in the rest nobody has said who bowled.
  const westville = n % 4 === 1, house = n % 4 === 3;
  await q("insert into match (id, school_id, team_code, opponent, away_school_id, away_team_code, starts_at, status, sport, format, overs) values ($1,$2,'1XI',$3,$4,$5,$6,'complete','cricket','T20',20)",
    [id, HIL, westville ? "Westville Boys' High" : OPP[n % OPP.length], westville ? WES : null, westville ? "1XI" : null, day]);
  const by = (/** @type {number} */ k) => (westville ? WES_PACE : house ? (k % 2 ? KHUMALO : NAIDOO) : null);
  let seq = 0;
  const ev = (inns, kind, f = {}) => q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts, kind, ball_type, value, striker_id, bowler_id, dismissal, payload, theta, radius, placement_source, capture_profile)
    values ($1,$2,$3,1,$4,$5,'walk-pad',$6,$3,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`, [id, HIL, ++seq, inns, U, `walk-${n}-${seq}`, day, kind, f.type ?? null, f.value ?? null, f.striker ?? null, f.bowler ?? null, f.out ?? null, f.payload ?? {}, f.at ?? null, f.at == null ? null : 0.8, f.at == null ? null : "point", f.at == null ? null : "full"]);
  // His side is on the sheet of it, so the scorecard has his row.
  await ev(1, "innings_start", { payload: { battingTeam: "Hilton", teamKey: "home", overs: 20, squad: [{ id: PILLAY, name: "R Pillay" }, { id: WHITFIELD, name: "James Whitfield" }], bowlingSquad: [] } });
  await ev(1, "batters", { striker: PILLAY, payload: { nonStriker: WHITFIELD } });
  let left = SCORES[n % SCORES.length];
  while (left > 0) { const v = left >= 6 ? [6, 1, 4, 2][seq % 4] : 1; await ev(1, "ball", { type: "run", value: v, striker: PILLAY, bowler: by(seq), at: (n * 47 + seq * 71) % 360 }); left -= v; }
  const way = WAYS[n % WAYS.length];
  if (way) await ev(1, "ball", { type: "W", value: 0, striker: PILLAY, bowler: by(seq), out: way }); else await ev(1, "ball", { type: "run", value: 0, striker: PILLAY });
  const hilton = SCORES[n % SCORES.length], wickets = way ? 1 : 0;
  // A side of eleven scores more than one boy: the rest of the innings, by nobody named.
  for (let x = 0; x < 6; x++) await ev(1, "ball", { type: "run", value: 4 });
  await ev(1, "innings_end", { payload: { reason: "overs_complete", confirmed: { runs: hilton + 24, wickets, balls: seq - 1 } } });
  await ev(2, "innings_start", { payload: { battingTeam: "Opposition", teamKey: "away", overs: 20, target: hilton + 25 } });
  let theirs = 0, down = 0, faced = 0;
  // He holds one catch in five, two in one match, and is in two run outs.
  const held = [...(n % 5 === 1 ? ["caught"] : []), ...(n === 21 ? ["caught"] : []), ...(n % 20 === 7 ? ["run_out"] : [])];
  for (const out of held) { down++; faced++; await ev(2, "ball", { type: "W", value: 0, out, payload: { fielder: PILLAY, fielders: [PILLAY] } }); }
  if (n % 3 === 0) for (let b = 0; b < 12; b++) { const w = b % 5 === 4 && b / 5 < (n % 4); if (w) down++; else theirs += b % 3; faced++; await ev(2, "ball", { type: w ? "W" : "run", value: w ? 0 : b % 3, bowler: PILLAY, out: w ? "bowled" : null }); }
  // They pass it two times in five, and fall short the rest.
  const goal = n % 5 < 2 ? hilton + 25 : Math.max(theirs, Math.floor((hilton + 24) / 2));
  while (theirs < goal) { const v = Math.min(6, goal - theirs); theirs += v; faced++; await ev(2, "ball", { type: "run", value: v }); }
  // Short of it, they bat their overs out, so the match has a result.
  if (theirs < hilton + 25) while (faced < 120) { faced++; await ev(2, "ball", { type: "run", value: 0 }); }
  await ev(2, "innings_end", { payload: { reason: theirs >= hilton + 25 ? "target_reached" : "overs_complete", confirmed: { runs: theirs, wickets: down, balls: faced } } });
  // The scorer who kept it and the umpire who stood.
  for (const [duty, who] of [["scorer", "scorer@example.invalid"], ["umpire", "e.ndlovu@example.invalid"]]) if (n % 2 === 0 || duty === "scorer")
    await q(`with him as (select id, name from app_user where email = $4),
                  a as (insert into role_assignment (person_id, role, school_id, fixture_id) select id, $5, $2, $1 from him returning id, person_id)
             insert into match_official (match_id, school_id, duty, person_name, person_id, assignment_id) select $1, $2, $3, him.name, him.id, a.id from him, a`,
            [id, HIL, duty, who, duty === "scorer" ? "scorer" : "official"]);
}

try {
  const token = await devToken("pillay@example.invalid");
  const career = (await readRows(token, `career?playerId=${PILLAY}`))[0], lines = await readRows(token, `innings_by_season?playerId=${PILLAY}`);
  const figures = await readRows(token, `innings_figures?playerId=${PILLAY}`);
  {
    // Pace, medium and spin (db/258): worked out here from the balls themselves, and given alike to whoever reads his career.
    const want = (await q(`select coalesce(case w.bowling_style when 'F' then 'pace' when 'M' then 'medium' when 'S' then 'spin' end, 'not recorded') as kind, count(*)::int as balls, sum(case when b.ball_type = 'run' then b.value else 0 end)::int as runs
        from ball_event b left join player w on w.id = b.bowler_id where b.kind = 'ball' and b.striker_id = $1 group by 1 order by 1`, [PILLAY])).map((r) => `${r.kind} ${r.balls}/${r.runs}`).join(", ");
    const who = /** @type {Record<string, string>} */ ({});
    for (const [k, email] of Object.entries({ himself: "pillay@example.invalid", parent: "parent@example.invalid", coach: "coach@example.invalid", office: "registrar@example.invalid", mate: "mate@example.invalid", spectator: "spectator@example.invalid", westville: "coach.wes@example.invalid", otherParent: "parent.whitfield@example.invalid" })) {
      const rows = await readRows(await devToken(email), `kinds_of_bowling?playerId=${PILLAY}`);
      who[k] = rows.map((r) => `${r.kind} ${r.balls}/${r.runs}`).sort().join(", ");
      if (k === "himself") ok("the read says the kind, the balls, the runs and the times out, and nothing else", rows.length > 1 && rows.every((r) => Object.keys(r).sort().join() === "balls,kind,player_id,runs,times_out"), JSON.stringify(rows[0]));
    }
    ok(`himself, his parent, his coach and the office are given the same, another school's bowlers with it (${want})`, /pace [1-9]/.test(want) && [who.himself, who.parent, who.coach, who.office].every((x) => x === want), JSON.stringify(who));
    ok("...a team-mate, a follower, the other school's coach and another boy's parent are given nothing", !who.mate && !who.spectator && !who.westville && !who.otherParent, JSON.stringify(who));
  }
  // Every match he played: the team sheets' (what a cap counts) and the log's; never fewer than his caps, nor than he batted in.
  const played = (await q(`select count(*)::int as n from (select match_id from team_appearance where player_id = $1 union select match_id from ball_event where kind = 'ball' and (striker_id = $1 or bowler_id = $1 or payload -> 'fielders' ? $1::text)) x`, [PILLAY]))[0].n, capped = (await q("select coalesce(max(appearances), 0)::int as n from team_cap where player_id = $1", [PILLAY]))[0].n;
  ok(`the matches he played are all of them (${career.matches_played}), never fewer than his caps (${capped})`, career.matches_played === played && played >= capped && played >= new Set(lines.map((l) => l.match_id)).size, `${career.matches_played} ${played} ${capped}`);
  ok(`three seasons of him are in the log (${lines.length} innings)`, lines.length >= 40 && new Set(lines.map((l) => l.season)).size >= 3);

  group("The boy: his whole career, one tap from the menu, at 390");
  {
    const { ctx, page, errors } = await open(390, "/app", "light");
    ok("he signs in", await signIn(page, "pillay@example.invalid"));
    ok("his bar is Home, Matches, My profile", (await page.$$eval('[data-testid="mnav"] [data-testid^="mnav-"]', (e) => e.map((x) => x.textContent.trim()))).join() === "Home,Matches,My profile");
    ok("My profile is the menu's first line", await toProfile(page) === "menu-me");
    ok("...and opens his page, at its own address", await pageNow(page) === "me" && pathOf(page) === "/app/me", pathOf(page));
    ok("his name, and since when", /Pillay/.test(await inner(page, "profile-head")) && /^since \w+ 2024$/.test(await inner(page, "profile-since")), await inner(page, "profile-since"));
    ok("the board has his runs and wickets, as the reads give them", await inner(page, "passport-runs") === String(career.runs) && await inner(page, "passport-wickets") === String(career.wickets), `${await inner(page, "passport-runs")} ${career.runs}`);
    ok("...his highest, his hundreds and his innings", /^\d+\*?$/.test(await inner(page, "profile-highest")) && await inner(page, "profile-hundreds") === String(lines.filter((l) => l.runs >= 100).length) && await inner(page, "profile-innings") === String(lines.length));
    ok("every season he has played", await tid(page, "passport-season").count() === new Set([...lines, ...figures].map((l) => l.season)).size);
    ok("ten innings, then a button that says how many", await tid(page, "profile-innings-row").count() === 10 && (await inner(page, "profile-innings-list-all")) === `Show all ${lines.length} innings`);
    await chart(page, "profile-schools", "against-each-school-light"); await chart(page, "profile-radar", "skills-shape-light");
    await shot(page, "player-first-390-light");
    await tid(page, "profile-innings-list-all").click();
    const rows = await tid(page, "profile-innings-row").allInnerTexts();
    ok("...and every one of them, each with balls, how he was out and the day", rows.length === lines.length && rows.filter((r) => /ball/.test(r) && /\d{4}/.test(r)).length === rows.length, rows.find((r) => !/ball/.test(r)));
    await shot(page, "player-whole-page-390-light");
    ok("his wheel, with his shots on it", await tid(page, "career-wagon-wheel").count() === 1 && await tid(page, "profile-wheel-none").count() === 0);
    ok("the ways out are a scorecard's words", ["bowled", "caught", "lbw", "run out", "not out", "stumped"].every((w) => rows.some((r) => r.includes(w))));
    ok("his bowling, every time", (await tid(page, "profile-bowling-row").count()) === Math.min(10, figures.filter((f) => f.bowled).length) && await tid(page, "profile-best-row").count() === 5);
    ok("nothing reads NaN, undefined or null", !/NaN|undefined|null/.test(await inner(page, "pupil-me")));
    {
      // In the field: his season's figures, and his best match from the read of one boy, match by match.
      const field = await readRows(token, `fielding_by_match?playerId=${PILLAY}`), sum = (/** @type {string} */ k) => field.reduce((t, r) => t + Number(r[k]), 0);
      const bySeason = (await readRows(token, `career_by_season?playerId=${PILLAY}`)).reduce((t, r) => t + r.catches + r.run_outs, 0);
      ok("his fielding a match a row comes to his seasons' (catches and run outs)", sum("catches") === 9 && sum("run_outs") === 2 && bySeason === 11, `${sum("catches")} ${sum("run_outs")} ${bySeason}`);
      ok("the board has his catches", await inner(page, "profile-catches") === "9", await inner(page, "profile-catches"));
      ok("he turns the page to Fielding; it offers no Keeping, as he has not kept", await tid(page, "story-half-field").click().then(() => true) && await tid(page, "story-half-keep").count() === 0);
      ok("...his catches and run outs, and every season's", /9 catches/.test(await inner(page, "story-hands")) && /2 run outs/.test(await inner(page, "story-hands")) && await tid(page, "story-hands-season").count() === 3, await inner(page, "story-hands"));
      ok("...his best match: two catches, with the side and the day", /2 catches/.test(await inner(page, "story-hands-best")) && /v .+\d{4}/.test(await inner(page, "story-hands-best")), await inner(page, "story-hands-best"));
      await floors(page, "pupil-me", "his fielding at 390, light");
      await tid(page, "story-half-bat").click();
    }
    await floors(page, "pupil-me", "his page at 390, light");
    await tid(page, "profile-jump-bowling").click(); await page.waitForFunction(() => { const y = document.getElementById("profile-bowling-h").getBoundingClientRect().top; return y > 40 && y < 260; }, null, { timeout: 6000 }).catch(() => {});
    ok("a jump link brings its part to the top", await page.evaluate(() => { const y = document.getElementById("profile-bowling-h").getBoundingClientRect().top; return y > 40 && y < 260; }));
    ok("About me is folded, and opens", await tid(page, "me-health").count() === 0 && await tid(page, "me-about-open").click().then(() => true) && await tid(page, "me-health").count() === 1);
    ok("...with Share my record in it", /Share my record/.test(await inner(page, "me-passport")));
    await tid(page, "profile-innings-row").first().locator("button").click();
    ok("an innings opens its scorecard", await page.waitForFunction(() => document.querySelector('[data-testid="os-main"]')?.getAttribute("data-page") === "mymatches", null, { timeout: 8000 }).then(() => true, () => false));
    await afterReads(page, 2500);
    ok("...that match, not the list", /Hill College|Valley High|Oswin|Riverside|Northfield/.test(await inner(page, "os-main")));
    ok("no error in the console", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }
  {
    // The three screens a person sees first, on a phone in the dark: the pictures Kameel is shown.
    const { ctx, page } = await open(390, "/app", "dark");
    await signIn(page, "pillay@example.invalid"); await toProfile(page); await afterReads(page, 5000);
    ok("his band has a drawing, and every chart keeps what it rests on a tap away", await tid(page, "profile-head").locator("img").count() === 2 && await tid(page, "person-picture").count() === 1 && await page.locator('[data-testid="pupil-me"] details').count() > 0);
    ok("one wheel, in his own words", await page.locator('[data-testid="wagon-analysis-wheel"]').count() === 1 && /Where you score/i.test(await inner(page, "profile-part-wheel")) && /Where you make contact/i.test(await inner(page, "profile-part-wheel")));
    const marks = await tid(page, "passport-milestone").allInnerTexts(), marksOf = await inner(page, "profile-full");
    ok("firsts and landmarks, each once, not every fifty", marks.filter((m) => /First fifty/.test(m)).length === 1 && marks.length <= 14 && ["First hundred", "First wicket", "500 runs", "1000 runs", "Best bowling"].every((w) => marks.some((m) => m.includes(w))), marks.join(" | "));
    ok("every career figure in one place", await tid(page, "profile-full").count() === 1 && ["Balls faced", "Bowling average", "Balls bowled", "Times out", "Fours"].every((k) => marksOf.includes(k.toUpperCase()) || marksOf.includes(k)), marksOf);
    const full = (/** @type {string} */ k) => tid(page, "profile-full").locator(`[data-figure="${k}"]`).first().innerText();
    ok("...its runs, average and strike rate the board's own, and no row of noughts", await full("Runs") === await inner(page, "passport-runs") && (await inner(page, "passport-avg")).includes(await full("Average")) && (await inner(page, "passport-sr")).includes(await full("Strike rate"))
       && !(await tid(page, "profile-full").locator("dd").allInnerTexts()).includes("0"), marksOf);
    await tid(page, "passport-card-open").click();
    const conf = await inner(page, "passport-card");
    ok("each line of his record says how it is known, in plain words", /Worked out from|Confirmed by/.test(conf) && !/\b(derived|verified|asserted|seeded)\b/i.test(conf), conf);
    const squares = await tid(page, "schools-cell").evaluateAll((e) => e.map((x) => Number(x.getAttribute("data-v"))));
    ok("against each school: a square for each season they met, adding up to his runs", squares.reduce((n, v) => n + v, 0) === Number(career.runs) && await tid(page, "schools-row").count() >= 5, `${squares.reduce((n, v) => n + v, 0)} ${career.runs}`);
    await tid(page, "schools-cell").first().click();
    ok("...and a tap shows those matches", await tid(page, "schools-open").locator("li button").count() > 0);
    await tid(page, "schools-bowl").click();
    ok("his coach's ratings as a shape, with their figures and no word that judges him", await tid(page, "profile-radar").count() === 1 && !/\b(poor|average|good|excellent)\b/i.test((await inner(page, "profile-radar")).replace("the average of the", "")), await inner(page, "profile-radar"));
    ok("...his wickets by the same grid", (await tid(page, "schools-cell").evaluateAll((e) => e.map((x) => Number(x.getAttribute("data-v"))))).reduce((n, v) => n + v, 0) === Number(career.wickets));
    await tid(page, "schools-bat").click(); await tid(page, "schools-cell").first().click();
    const kinds = await inner(page, "profile-kinds");
    ok("against pace, medium and spin, his own: another school's bowlers in it, none of them named", await tid(page, "kinds-row").count() === 3 && Number(await page.locator('[data-kind="Pace"]').first().getAttribute("data-balls")) > 0 && !/Khumalo|Naidoo|Mkhize/.test(kinds) && /of the \d+ balls you faced have no bowling kind recorded/.test(kinds), kinds);
    await chart(page, "profile-kinds", "his-own-pace-medium-spin-dark");
    await floors(page, "pupil-me", "his page with the charts, 390 dark");
    await chart(page, "profile-schools", "against-each-school-dark"); await chart(page, "profile-radar", "skills-shape-dark"); await chart(page, "profile-full", "career-in-full-dark");
    if (SHOTS) for (let i = 0; i < 3; i++) { await page.evaluate((y) => { (document.scrollingElement.scrollHeight > innerHeight + 50 ? document.scrollingElement : document.querySelector(".os-main")).scrollTop = y; }, i * 640); await page.waitForTimeout(400); await page.screenshot({ path: join(SHOTS, `player-screen-${i + 1}-390-dark.png`) }); }
    await shot(page, "player-whole-page-390-dark");
    await ctx.close();
  }
  group("The flaps stand in the middle of the board, one figure or five, still or turning");
  for (const [runs, width] of [[7, 390], [26, 390], [283, 390], [1021, 390], [12345, 390], [283, 320], [12345, 320], [1021, 360], [7, 1366], [1021, 1366]]) {
    const { ctx, page } = await open(width, "/app/me", "dark");
    await ctx.route(/\/api\/read\/career\?/, async (r) => { const a = await r.fetch(), b = await a.json(); for (const x of b.rows ?? []) x.runs = runs; await r.fulfill({ response: a, json: b }); });
    // The furthest the middle of the flaps has been from the middle of the board, on every frame from the first they are drawn.
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__off = 0; w.__seen = 0; const mid = (/** @type {Element} */ e) => { const b = e.getBoundingClientRect(); return b.left + b.width / 2; };
      const look = () => { const f = document.querySelector('[data-testid="flip-figures"]'), b = document.querySelector('[data-testid="passport-board"]'); if (f && b) { w.__seen++; w.__off = Math.max(w.__off, Math.abs(mid(f) - mid(b))); } requestAnimationFrame(look); }; look(); });
    await signIn(page, "pillay@example.invalid");
    await page.locator('[data-testid="flip-figures"] .fb-1').nth(String(runs).length - 1).waitFor({ timeout: 25000 }).catch(() => {});
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="flip-figures"] .fb-1').length === n && document.querySelector('[data-testid="passport-runs"]')?.textContent !== "", String(runs).length, { timeout: 25000 }).catch(() => {});
    await afterReads(page, 1800);
    const at = await page.evaluate(() => { const box = (/** @type {Element | null} */ e) => { const b = e?.getBoundingClientRect(); return b ? { x: b.left + b.width / 2, l: b.left, r: b.right } : null; };
      const board = document.querySelector('[data-testid="passport-board"]'), row = board?.querySelector('[data-testid="passport-with-bat"]'), line = board?.querySelector("p"), words = document.createRange(); if (line) words.selectNodeContents(line);
      return { board: box(board), page: box(board?.closest('[data-testid="pupil-me"]') ?? null), flaps: box(document.querySelector('[data-testid="flip-figures"]')), line: line ? words.getBoundingClientRect().left + words.getBoundingClientRect().width / 2 : null, column: box(row?.children[1] ?? null), columns: row?.children.length,
        n: document.querySelectorAll('[data-testid="flip-figures"] .fb-1').length, off: /** @type {any} */ (window).__off, seen: /** @type {any} */ (window).__seen }; });
    const near = (/** @type {number | null | undefined} */ x) => x != null && at.board != null && Math.abs(x - at.board.x) <= 1;
    ok(`${runs} at ${width}: ${at.n} flaps, their middle within 1px of the board's`, at.n === String(runs).length && near(at.flaps?.x) && at.flaps.l >= at.board.l && at.flaps.r <= at.board.r, JSON.stringify(at));
    ok("...and on every frame they turned", at.seen > 10 && at.off <= 1, `${at.off} over ${at.seen}`);
    ok("...the line under them, the middle column and the page on the same line", near(at.line) && at.columns === 3 && near(at.column?.x) && near(at.page?.x), JSON.stringify(at));
    await ctx.close();
  }

  group("The scorecard's quick look: Profile, his picture, his board, and his whole page");
  for (const scheme of ["dark", "light"]) {
    const { ctx, page } = await open(390, `/app/matches/${made.matches[made.matches.length - 1]}`, scheme);
    await signIn(page, "coach@example.invalid"); await afterReads(page, 5000);
    await page.locator('button, [role="tab"]', { hasText: /^Scorecard$/ }).first().click({ timeout: 5000 }).catch(() => {});
    await afterReads(page, 2500);
    // The card opens on the last innings, and he batted in the first.
    await tid(page, "mc-innings-0").first().click({ timeout: 5000 }).catch(() => {}); await afterReads(page, 1000);
    const row = page.locator('[data-testid="mc-bat-row"]', { hasText: /Pillay/ }).first();
    await row.locator("button").first().click({ timeout: 6000 }).catch(() => {});
    const link = page.locator('[data-testid="mc-passport-open"]').first();
    await link.waitFor({ timeout: 6000 }).catch(() => {});
    ok(`${scheme}: the row's link says Profile, and there is one way to him, not two`, /^Profile/.test((await link.innerText().catch(() => "")).trim()) && await page.locator("button", { hasText: /^Open profile$/ }).count() === 0, await link.innerText().catch(() => "none"));
    await link.click({ timeout: 5000 }).catch(() => {});
    await tid(page, "quick-board").waitFor({ timeout: 12000 }).catch(() => {});
    ok("...it opens on his name, his drawing and his board", /Pillay/.test(await inner(page, "passport-sheet-name")) && await tid(page, "passport-sheet").locator("img").count() === 1 && (await inner(page, "quick-board")).includes(String(career.runs)), await inner(page, "quick-board"));
    ok("...and says passport nowhere", !/passport/i.test(await inner(page, "passport-sheet")));
    await floors(page, "passport-sheet", `the quick look, ${scheme}`);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `scorecard-quick-look-390-${scheme}.png`) });
    await tid(page, "quick-whole-page").click({ timeout: 5000 }).catch(() => {}); await afterReads(page, 5000);
    ok("...and opens his whole page", await tid(page, "player-page").count() === 1 && pathOf(page) === `/app/players/${PILLAY}`, pathOf(page));
    await ctx.close();
  }
  group("Old addresses, and one read that fails");
  for (const at of ["/passport", "/me", "/app/passport"]) {
    const { ctx, page } = await open(390, at);
    await signIn(page, "pillay@example.invalid");
    ok(`${at} lands on My profile`, await pageNow(page) === "me" && pathOf(page) === "/app/me", `${await pageNow(page)} ${pathOf(page)}`);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(390, "/app");
    let down = true;
    await page.route("**/api/read/innings_by_season**", (r) => (down ? r.abort() : r.continue()));
    await signIn(page, "pillay@example.invalid"); await toProfile(page); await afterReads(page, 4000);
    const part = tid(page, "profile-batting");
    ok("his innings say they did not load, with a way to try again", await part.locator("button").count() > 0 && !/not batted/.test(await part.innerText()), await part.innerText());
    ok("...and the rest of the page stands", await inner(page, "passport-runs") === String(career.runs) && await tid(page, "profile-bowling-row").count() > 0);
    down = false; await part.locator("button").first().click(); await afterReads(page, 4000);
    ok("tried again, they come", await tid(page, "profile-innings-row").count() === 10);
    await ctx.close();
  }

  group("Every width, both themes");
  for (const [w, scheme] of [[320, "light"], [320, "dark"], [768, "light"], [1366, "dark"], [1366, "light"]]) {
    const { ctx, page } = await open(w, "/app/me", scheme);
    await signIn(page, "pillay@example.invalid"); await afterReads(page, 4000);
    if (w > 900) ok(`${w}: the card is first in the rail, and lit`, await tid(page, "rail-me").getAttribute("aria-current") === "page" && /My profile/.test(await inner(page, "rail-me")));
    await floors(page, "pupil-me", `${w}, ${scheme}`);
    await shot(page, `player-${w}-${scheme}`);
    await ctx.close();
  }

  group("His parent, a coach, a scorer, an umpire and the office: each their own page, one tap from the menu");
  const umpire = (await q("select u.email from role_assignment a join app_user u on u.id = a.person_id where a.role = 'official' and a.active limit 1"))[0]?.email;
  for (const [who, email, wants] of [["parent", "parent@example.invalid", "my-children"], ["coach", "coach@example.invalid", "my-side-figures"], ["scorer", "scorer@example.invalid", "my-duties-figures"],
    ...(umpire ? [["umpire", umpire, "my-duties-figures"]] : []), ["office", "registrar@example.invalid", "my-papers"]]) {
    const { ctx, page, errors } = await open(390, "/app", "dark");
    if (!(await signIn(page, email))) { ok(`${who} signs in`, false, email); await ctx.close(); continue; }
    ok(`${who}: My profile is the menu's first line, and opens`, await toProfile(page) === "menu-me" && await pageNow(page) === "me");
    ok(`${who}: the page has what is his (${wants})`, await tid(page, wants).count() > 0, (await inner(page, "my-profile")).slice(0, 300));
    ok(`${who}: his roles in words, and his account`, (await inner(page, "profile-head")).split("\n").filter(Boolean).length > 1 && await tid(page, "my-account-settings").count() === 1);
    ok(`${who}: nothing reads NaN, undefined or null`, !/NaN|undefined|null/.test(await inner(page, "my-profile")));
    await floors(page, "my-profile", who);
    await shot(page, `${who}-own-390-dark`);
    ok(`${who}: no error in the console`, errors.length === 0, errors.join(" | "));
    if (who === "parent") {
      await tid(page, "my-child").first().click(); await afterReads(page, 4000);
      ok("her child's card opens his career", await inner(page, "passport-runs") === String(career.runs) && await tid(page, "profile-innings-row").count() === 10, await inner(page, "os-main").then((t) => t.slice(0, 200)));
      ok("...and against pace, medium and spin, as he has it", await tid(page, "kinds-row").count() === 3 && /balls he faced/.test(await inner(page, "profile-kinds")), await inner(page, "profile-kinds"));
      ok("...in her words, not his", !/\bYou have made\b|\byour\b/i.test(await inner(page, "family-career")), (/.{0,40}\byour\b.{0,40}/i.exec(await inner(page, "family-career")) ?? [""])[0]);
      await floors(page, "family-career", "his career, as she has it"); await shot(page, "parent-his-career-390-dark");
    }
    if (who === "coach") {
      ok("the coach's record is a real one: matches, won and lost", (await inner(page, "my-side-season")).match(/won [1-9]\d* · lost [1-9]/) !== null || /won [1-9]/.test(await inner(page, "my-side")), await inner(page, "my-side"));
      await page.evaluate((id) => { window.history.pushState(null, "", `/app/players/${id}`); window.dispatchEvent(new PopStateEvent("popstate")); }, PILLAY);
      await afterReads(page, 5000);
      ok("the boy's page for his coach has his whole career", await inner(page, "passport-runs") === String(career.runs) && await tid(page, "profile-innings-row").count() === 10);
      const kinds = await inner(page, "profile-kinds");
      ok("his coach has him against each kind of bowling, no bowler named, and the balls with no kind said", await tid(page, "kinds-row").count() === 3 && /Pace\s+[1-9]\d* runs?/.test(kinds) && !/Khumalo|Naidoo|Mkhize/.test(kinds) && /have no bowling kind recorded/.test(kinds), kinds);
      await chart(page, "profile-kinds", "against-pace-medium-spin-dark");
      ok("...the page he has himself: his banner and his board, once, and what his coach needs under them", await tid(page, "profile-head").count() === 1 && await tid(page, "passport-board").count() === 1 && await tid(page, "boy-now").count() === 1 && await tid(page, "passport-honours").count() === 1 && await tid(page, "picture-change").count() === 0);
      await floors(page, "player-page", "a boy, as his coach has him"); await shot(page, "coach-on-a-boy-390-dark");
    }
    await ctx.close();
  }

  group("Every other role: My profile first in the menu, one tap, and a part about their own work");
  const made2 = /** @type {string[]} */ ([]);
  /** The login page's people, by the address the seed has for each role; a role with nobody in it is given somebody for this walk. */
  const ROLES = ["directorofsport", "principal", "schooladmin", "sportsadmin", "assistantcoach", "teammanager", "dso", "medical", "fitness", "transportcoordinator", "driver", "facilities", "media", "analyst",
    "finance", "sponsorship", "competitionadmin", "scout", "unionselector", "platformadmin", "superadmin", "spectator"];
  const WANTS = { directorofsport: "work-sides", principal: "work-school", schooladmin: "work-school", sportsadmin: "work-school", assistantcoach: "my-side", teammanager: "my-side", dso: "work-dso", medical: "work-out",
    transportcoordinator: "work-trips", driver: "work-trips", facilities: "my-grounds", media: "work-posts", competitionadmin: "work-competitions", superadmin: "work-schools", platformadmin: "work-schools", spectator: "work-follower" };
  const seen = [];
  for (const r of ROLES) {
    let email = (await q("select u.email from role_assignment a join app_user u on u.id = a.person_id where a.role = $1 and a.active order by (select count(*) from role_assignment b where b.person_id = u.id), u.email limit 1", [r]))[0]?.email;
    if (!email) {
      if (r === "unionselector") continue;   // a union's own reader, with a walk of his own (browser-passport-union)
      email = `${r}.walk@example.invalid`;
      const id = (await q("insert into app_user (school_id, email, name, role) values ($1, $2, $3, 'coach') returning id", [HIL, email, "Nomathemba van der Westhuizen"]))[0].id;
      made2.push(id);
      await q("insert into role_assignment (person_id, role, school_id, team_code) values ($1, $2, $3, $4)", [id, r, HIL, ["assistantcoach", "teammanager"].includes(r) ? "1XI" : null]);
    }
    const { ctx, page, errors } = await open(390, "/app", "dark");
    if (!(await signIn(page, email))) { ok(`${r} signs in`, false, email); await ctx.close(); continue; }
    ok(`${r}: My profile is the menu's first line, and one tap opens it`, await toProfile(page) === "menu-me" && await pageNow(page) === "me");
    await afterReads(page, 3000);
    const want = WANTS[r] ?? "work-pages", text = await inner(page, "my-profile");
    ok(`${r}: a part about their own work (${want})`, await tid(page, want).count() > 0, text.slice(0, 260));
    ok(`${r}: ...with something in it`, !(await tid(page, "my-work").count()) || (await inner(page, "my-work")).trim().length > 12);
    ok(`${r}: nothing reads undefined, NaN or null, and nothing is a dash`, !/NaN|undefined|\bnull\b|\u2014/.test(text), (/.{0,40}(NaN|undefined|null|\u2014).{0,40}/.exec(text) ?? [""])[0]);
    if (r === "dso") ok("the officer's page counts no concern", !/\d+ (concern|open|raised|new)/i.test(text));
    if (r === "medical") ok("the physio's page names no boy", !/Pillay|Whitfield|Naidoo|Bekker|Cele/.test(text));
    await floors(page, "my-profile", r);
    ok(`${r}: no error in the console`, errors.length === 0, errors.join(" | "));
    await shot(page, `role-${r}-390-dark`); seen.push(r);
    await ctx.close();
  }
  console.log(`  ${seen.length} roles: ${seen.join(", ")}`);
  for (const id of made2) { await q("delete from role_assignment where person_id = $1", [id]).catch(() => {}); await q("update app_user set active = false where id = $1", [id]).catch(() => {}); }
  if (SHOTS) {
    // One sheet, every role side by side.
    const { readFileSync } = await import("node:fs");
    const ctx = await browser.newContext({ viewport: { width: 5 * 410 + 20, height: 1000 } }), page = await ctx.newPage();
    await page.setContent(`<body style="margin:10px;background:#333;color:#fff;font:600 20px sans-serif;display:grid;grid-template-columns:repeat(5,390px);gap:20px;align-items:start">${seen.map((r) =>
      `<figure style="margin:0"><figcaption style="padding:8px 0">${r}</figcaption><img style="width:390px;display:block" src="data:image/png;base64,${readFileSync(join(SHOTS, `role-${r}-390-dark.png`)).toString("base64")}"></figure>`).join("")}</body>`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(SHOTS, "every-role-390-dark.png"), fullPage: true });
    await ctx.close();
  }

  group("A boy who has not played, with a very long name");
  {
    const LONG = "Christopher-Bartholomew Nkosinathi van der Westhuizen-Mbatha";
    const was = (await q("select full_name from player where id = $1", [WHITFIELD]))[0].full_name;
    const has = (await readRows(await devToken("coach@example.invalid"), `innings_by_season?playerId=${WHITFIELD}`)).length;
    ok(`(the seed gives him ${has} innings)`, has === 0);
    await q("update player set full_name = $2 where id = $1", [WHITFIELD, LONG]);
    try {
      const { ctx, page } = await open(320, "/app", "light");
      await signIn(page, "parent.whitfield@example.invalid"); await toProfile(page);
      if (await tid(page, "my-child").count()) {
        await tid(page, "my-child").first().click(); await afterReads(page, 4000);
        ok("a kind page that says what will be here, and no dashes", await tid(page, "profile-new").count() === 1 && await tid(page, "passport-board").count() === 0 && !/—/.test(await inner(page, "family-career")));
        await floors(page, "family-career", "the new boy at 320"); await shot(page, "new-boy-320-light");
      } else ok("his parent has his card", false, (await inner(page, "my-profile")).slice(0, 200));
      await ctx.close();
    } finally { await q("update player set full_name = $2 where id = $1", [WHITFIELD, was]); }
  }

  group("A keeper asked to bowl an over, and a batter handed the gloves, while the match is played");
  {
    const CELE = "aaaaaaaa-0000-0000-0000-000000000004", WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001", day = "d0d0d0d0-0000-4000-8000-0000000000d1";
    const role = Object.fromEntries((await q("select id, playing_role from player where id = any($1::uuid[])", [[CELE, WHITFIELD]])).map((r) => [r.id, r.playing_role]));
    ok("the two boys: a keeper and a batter", role[CELE] === "keeper" && role[WHITFIELD] === "batter", JSON.stringify(role));
    made.matches.push(day);
    await q("insert into match (id, school_id, team_code, opponent, starts_at, status, sport, format, overs) values ($1, $2, '1XI', 'Riverside', now() - interval '1 hour', 'live', 'cricket', 'T20', 20)", [day, HIL]);
    let seq = 0;
    const ball = (kind, type = null, value = null, bowler = null, payload = {}) => q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts, kind, ball_type, value, bowler_id, payload)
      values ($1, $2, $3, 1, 1, $4, 'walk-day', $5, $3, now(), $6, $7, $8, $9, $10)`, [day, HIL, ++seq, U, `walk-day-${seq}`, kind, type, value, bowler, payload]);
    await ball("innings_start", null, null, null, { battingTeam: "Riverside", teamKey: "away", overs: 20 });
    /** What the page says he does: the tabs, the board's rows, the season, Career in full, the jumps, what it opens on and his headline. */
    const says = (page) => page.evaluate(() => { const all = (/** @type {string} */ s) => [...document.querySelectorAll(s)], id = (/** @type {string} */ x) => document.querySelector(`[data-testid="${x}"]`);
      return { tabs: all('[data-testid^="story-half-"]').map((e) => e.textContent).join(), rows: all('[data-testid="passport-board"] > dl').map((e) => (e.getAttribute("data-testid") ?? "").replace("passport-", "")).join(), season: `${all('[data-testid="passport-season-bowl"]').length}/${all('[data-testid="passport-season-keep"]').length}`,
        full: all('[data-testid^="profile-full-"] h3').map((e) => e.textContent).join(), jump: !!id("profile-jump-bowling"), out: !!id("passport-how-wickets"), kind: id("story")?.getAttribute("data-kind") ?? "", runs: id("passport-runs")?.textContent ?? "" }; });
    const until = async (page, /** @type {(s: any) => boolean} */ want) => { let s = await says(page); for (let i = 0; i < 80 && !want(s); i++) { await page.waitForTimeout(1000); s = await says(page); } return s; };
    const his = await open(390, `/app/players/${CELE}`, "dark"), bat = await open(320, `/app/players/${WHITFIELD}`, "light");
    for (const p of [his, bat]) { await signIn(p.page, "coach@example.invalid"); await tid(p.page, "passport-board").waitFor({ timeout: 25000 }).catch(() => {}); await afterReads(p.page, 5000); }
    const whole = (/** @type {any} */ s) => s.full !== "" && s.kind !== "" && s.runs !== "", k0 = await until(his.page, whole), b0 = (await tid(bat.page, "profile-new").waitFor({ timeout: 25000 }).catch(() => {}), await says(bat.page));
    ok("before: a keeper's page says nothing of bowling, a batter's who has never batted has no figures at all", await tid(bat.page, "profile-new").count() === 1 && b0.runs === "" && !/Bowling/.test(k0.tabs + k0.full) && !k0.rows.includes("with-ball") && k0.season.startsWith("0/") && !k0.jump && !k0.out && !/Keeping|Bowling/.test(b0.tabs + b0.full) && !/gloves|with-ball/.test(b0.rows), JSON.stringify([k0, b0]));
    await ball("keeper", null, null, null, { keeper: WHITFIELD }); await ball("ball", "run", 1, CELE);
    // The season's line is a read of its own, and arrives by itself: each is waited for, and then the whole page is asked about at once.
    const k1 = await until(his.page, (s) => /Bowling/.test(s.tabs) && s.season.startsWith("1/")), b1 = await until(bat.page, (s) => /Keeping/.test(s.tabs) && s.season.endsWith("/1"));
    ok("his first ball, with the match still on and the page not reloaded: the tab, the board's row, the season, Career in full and the headings together", /,Bowling$/.test(k1.tabs) && /with-ball$/.test(k1.rows) && k1.season.startsWith("1/") && /Batting,Bowling/.test(k1.full) && k1.jump && k1.out, JSON.stringify(k1));
    ok("...what he is for stays first, and his headline as it was", k1.kind === k0.kind && k1.runs === k0.runs && k1.tabs.startsWith(k0.tabs), JSON.stringify([k0, k1]));
    ok("the gloves for an innings: the tab last, the page open on it, and the season's line", /,Keeping$/.test(b1.tabs) && b1.season.endsWith("/1") && b1.kind === "keep", JSON.stringify([b0, b1]));
    ok("...and until he bats his board leads with what he has done, no nought and no batting row", b1.rows === "" && b1.runs === "" && /innings kept/.test(await inner(bat.page, "passport-board")) && !/\bruns\b|Average|Strike rate|0 balls/i.test(await inner(bat.page, "passport-board")), await inner(bat.page, "passport-board"));
    ok("...and the drawing is a keeper, in the frame and on the green", await bat.page.locator('img[src*="calendar"]').count() === 2, await bat.page.locator('img[src*=".webp"]').evaluateAll((x) => x.map((i) => i.getAttribute("src"))));
    ok("...the innings counted, and no catch made of it", (await inner(bat.page, "passport-hands")) === "1" && await tid(bat.page, "profile-caught-behind").count() === 0);
    const last = `walk-day-${seq}`; await ball("void", null, null, null, { target: last });
    const k2 = await until(his.page, (s) => JSON.stringify(s) === JSON.stringify(k0));
    ok("the only ball undone: every one of them gone again", JSON.stringify(k2) === JSON.stringify(k0), JSON.stringify([k0, k2]));
    for (const v of [0, 1, 0, 4, 0, 1]) await ball("ball", "run", v, CELE);
    await until(his.page, (s) => /Bowling/.test(s.tabs));
    ok("one over: counts, and no rate made of six balls nor a sentence in its place", (await inner(his.page, "passport-econ")) === "1" && /1\s*Over\b/.test(await inner(his.page, "passport-with-ball")) && !/a guide, not a figure/.test(await inner(his.page, "player-page")) && (await inner(his.page, "passport-wickets")) === "0" && (await inner(his.page, "profile-best")) === "0/6", await inner(his.page, "passport-with-ball"));
    await his.page.setViewportSize({ width: 320, height: 844 }); await his.page.waitForTimeout(500);
    const fit = await tid(his.page, "story-half").locator("button").evaluateAll((bs) => bs.map((b) => { const w = document.createRange(); w.selectNodeContents(b); const t = w.getBoundingClientRect(), r = b.getBoundingClientRect(); return { word: b.textContent, w: Math.round(r.width), h: Math.round(r.height), in: t.left >= r.left - 0.5 && t.right <= r.right + 0.5 && b.scrollWidth <= b.clientWidth + 1 }; }));
    ok("four parts at 320: each word whole in its button, each 44 to tap", fit.length === 4 && fit.every((f) => f.in && f.w >= 43.99 && f.h >= 43.99), JSON.stringify(fit));
    await tid(his.page, "story-half-bowl").click(); await tid(bat.page, "story-half-keep").click(); await his.page.waitForTimeout(500);
    ok("turned to it, his one over is there for what it is, and so is the one innings with the gloves", /bowling so far\s+0\/6\s+in 1 over/i.test(await inner(his.page, "story-best")) && /innings with the gloves/.test(await inner(bat.page, "story-hands")), `${await inner(his.page, "story-best")} | ${await inner(bat.page, "story-hands")}`);
    await floors(his.page, "player-page", "a keeper who bowled, 320 dark"); await floors(bat.page, "player-page", "a batter who kept, 320 light");
    ok("no error on either page", his.errors.length + bat.errors.length === 0, [...his.errors, ...bat.errors].join(" | "));
    await his.ctx.close(); await bat.ctx.close();
  }
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e?.stack ?? e);
} finally {
  for (const m of joined) await q("update team_membership set joined_on = $2 where id = $1", [m.id, m.joined_on]).catch(() => {});
  await retireMatches(pool, made.matches).catch((e) => console.log("retire:", e.message));
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
if (apiErr.length) console.log(apiErr.join("").split("\n").slice(0, 6).join("\n"));
console.log(`\nMY PROFILE WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
