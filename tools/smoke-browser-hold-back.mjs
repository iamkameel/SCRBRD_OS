/**
 * AFTER THE MATCH, ONE BOY'S SHOTS ARE HIS OWN. END TO END IN A BROWSER (db/262)
 *
 * One match, watched by seven people: a team-mate, the boy, his parent, his coach, another school's coach, a coach of
 * another side at his school, and its scorer. It is live, and each is sent every ball with its shot. It is over, and what
 * the SERVER sends each of them is read ball by ball, before what the screen draws. The scorer asks for a correction and has
 * the whole match until it is decided. The match is put back on, and everybody has it again.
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
import { mkdirSync } from "node:fs";
import pg from "pg";
import { deriveInnings, sealInnings } from "@scrbrd/scoring";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { narrowAudit } from "./a11y-narrow.mjs";
import { scoreInnings, writeEvents, HIL, WES } from "./fixture-matchcentre.mjs";

const WEB_PORT = port(4409);
const API_PORT = port(8959);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const boy = (/** @type {number} */ n) => `aaaaaaaa-0000-0000-0000-00000000000${n}`;
const [WHITFIELD, BEKKER, NAIDOO, CELE, PILLAY] = [1, 2, 3, 4, 5].map(boy);
const [MKHIZE, BOTHA] = ["bbbbbbbb-0000-0000-0000-000000000001", "bbbbbbbb-0000-0000-0000-000000000002"];
const HILTON = [PILLAY, WHITFIELD, BEKKER, NAIDOO, CELE];
const LINE = "Where he hit it is for him, his family and his coaches once the match is over.";
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
         PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "hold-back-pseudonyms-0123456789abcdef", PUBLIC_TRUST_PROXY_HOPS: "1", SERVE_CLIENT: "apps/web/dist" },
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
const SHOTS = process.env.SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const click = async (page, re, ms = 5000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  return true;
};
/** Somebody at the match, on his own screen; `sent` is every whole log the server gave it, in order. */
async function open(email, path, width = 390, base = `http://localhost:${WEB_PORT}`) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: "dark" });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  /** @type {any[]} */ const sent = []; const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", async (r) => { if (/\/api\/matches\/[^/]+\/events$/.test(r.url()) && r.request().method() === "GET" && r.ok()) sent.push(await r.json().catch(() => null)); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  if (email) {
    await click(page, /Get Started|Log In/);
    await page.locator("#login-email").fill(email);
    await click(page, /^Sign In$/);
    ok(`${email} signs in`, await page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 }).then(() => true, () => false));
  }
  await afterReads(page, 4000);
  // A family's app opens a match from its own Matches.
  if (email && !(await tid(page, "match-view").waitFor({ timeout: 6000 }).then(() => true, () => false)) && path.includes("/matches/")) {
    await page.locator('[data-testid="mnav-fixtures"], [data-testid="nav-fixtures"], [data-testid="mnav-mymatches"], [data-testid="nav-mymatches"]').first().click({ timeout: 5000 }).catch(() => {});
    await afterReads(page, 1500);
    await page.locator(`[data-testid="live-row-${match}"], [data-testid="played-row-${match}"]`).first().click({ timeout: 6000 }).catch(() => {});
    await tid(page, "match-view").waitFor({ timeout: 8000 }).catch(() => {});
    await afterReads(page, 1500);
    await tab(page, "analytics").catch(() => {});
  }
  return { ctx, page, sent, errors };
}
const tab = async (page, id) => {
  if (!(await tid(page, `mc-tab-${id}`).count())) await tid(page, "mc-more").click({ timeout: 4000 }).catch(() => {});
  await tid(page, `mc-tab-${id}`).first().click({ timeout: 5000 });
  await page.waitForTimeout(600);
};
/** The first innings: every boy of the home side batted in it. */
const home = async (page) => { await tid(page, "mc-innings-toggle").locator("button").first().click({ timeout: 6000 }).catch(() => {}); await page.waitForTimeout(500); };
const shot = async (page, name) => {
  if (!SHOTS) return;
  const size = page.viewportSize();
  const tall = await page.evaluate(() => Math.ceil(Math.max(document.querySelector(".os-main")?.scrollHeight ?? 0, document.documentElement.scrollHeight) + 120));
  await page.setViewportSize({ width: size.width, height: Math.min(6000, Math.max(size.height, tall)) });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  await page.setViewportSize(size);
};
const floors = async (page, root, label) => {
  const a = await narrowAudit(page, { root: `[data-testid="${root}"]` });
  ok(`${label}: nothing under 12px, tapped under 44px, off the screen or too faint`, a.found && !a.small.length && !a.tiny.length && !a.offscreen.length && !a.weak.length,
    JSON.stringify([a.found, a.small, a.tiny, a.offscreen, a.weak]));
};

/** @type {Record<string, string>} */ const tokens = {};
async function get(email, path, init = {}) {
  tokens[email] ??= (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, deviceId: `hold-back-${email}` }) })).json())?.token;
  const r = await fetch(`${API}/api/${path}`, { ...init, headers: { authorization: `Bearer ${tokens[email]}`, "content-type": "application/json" } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const COLUMNS = ["shot", "contact", "trajectory", "seg", "zone", "theta", "radius", "placement_source", "placement_null", "close_position"];
const KEYS = ["shot", "contact", "trajectory", "seg", "zone", "theta", "radius", "placementSource", "placementNull", "closePosition"];
const said = (/** @type {any} */ e) => COLUMNS.some((k) => e[k] != null) || KEYS.some((k) => k in (e.payload ?? {}) || k in (e.payload?.replacement ?? {}));
/** Whose shots are in what was sent. @param {any} body */
const whose = (body) => [...new Set((body?.events ?? []).filter(said).map((e) => e.striker_id ?? e.payload?.striker))].sort();
/** Who was in, on every ball, as the pad sends it. @param {any[]} log */
const crease = (log) => log.map((e, i) => { if (e.kind !== "ball") return e; const at = deriveInnings(log.slice(0, i)); return { ...e, striker: at.striker, nonStriker: at.nonStriker, bowler: at.bowler }; });
const list = (...ids) => [...ids].sort().join();
let match = "";

try {
  for (let i = 0; i < 60; i++) { try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }

  // ── The match ──
  match = (await q(`insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, '1XI', 'Westville Boys'' High 1XI', now() - interval '2 hours', 'cricket', 'T10', 10, 'live') returning id`, [HIL, WES]))[0].id;
  await q(`insert into match_toss (match_id, school_id, won_by, decision) values ($1, $2, 'home', 'bat')`, [match, HIL]);
  const office = (await q(`select id from app_user where email = 'registrar@example.invalid'`))[0].id;
  await q(`insert into fixture_publication (match_id, side, school_id, team_code, published, set_by) values ($1, 'home', $2, '1XI', true, $3)`, [match, HIL, office]);
  const names = Object.fromEntries((await q(`select id, full_name from player where id = any($1::uuid[])`, [[...HILTON, MKHIZE, BOTHA]])).map((r) => [r.id, r.full_name]));
  const squad = (ids) => ids.map((id) => ({ id, name: names[id] ?? id }));
  const GUESTS = [MKHIZE, BOTHA, "J Guest", "K Guest", "L Guest"];
  const first = crease(scoreInnings({ innings: 0, idp: "hold", start: { battingTeam: "1XI", bowlingTeam: "Westville Boys' High 1XI", teamKey: "1XI", bowlingTeamKey: "Westville Boys' High 1XI",
      squad: squad(HILTON), bowlingSquad: squad(GUESTS), overs: 10, captureProfile: "full" },
    openers: [PILLAY, WHITFIELD], order: [BEKKER, NAIDOO, CELE], attack: [MKHIZE, BOTHA],
    tokens: ["4:drive:270:1:middle", "0:defence:90:0.4:outside_edge", "1:flick:30:0.6:middle", "2:cut:300:0.8:outside_edge", "1:drive:200:0.7:middle", "0",
      "1:pull:80:0.8:middle", "1:drive:240:0.7:middle", "4:cut:300:1:middle", "2:drive:250:0.8:middle", "W:bowled", "1:flick:40:0.6:middle",
      "2:drive:210:0.8:middle", "2:pull:90:0.8:outside_edge", "4:drive:230:1:middle", "W:lbw", "4:cut:290:1:middle", "2:flick:20:0.7:middle",
      "2:drive:260:0.8:middle", "4:pull:70:1:middle", "W:bowled", "4:drive:220:1:middle", "2:cut:310:0.8:middle", "2:flick:50:0.7:outside_edge"] }));
  first.push({ ...sealInnings(deriveInnings(first), "declared"), innings: 0, id: "hold-0-seal", clientTs: Date.now() });
  const second = crease(scoreInnings({ innings: 1, idp: "hold", start: { battingTeam: "Westville Boys' High 1XI", bowlingTeam: "1XI", teamKey: "Westville Boys' High 1XI", bowlingTeamKey: "1XI",
      squad: squad(GUESTS), bowlingSquad: squad(HILTON), overs: 10, target: deriveInnings(first).runs + 1, captureProfile: "full" },
    openers: [MKHIZE, BOTHA], order: ["J Guest", "K Guest", "L Guest"], attack: [WHITFIELD, CELE],
    tokens: ["4:drive:270:1:middle", "1:cut:300:0.7:outside_edge", "2:pull:80:0.8:middle", "0:defence:90:0.3:outside_edge", "1:drive:200:0.6:middle", "0"] }));
  await writeEvents(q, match, [...first, ...second]);
  const scored = first.filter((e) => e.kind === "ball" && e.type === "run" && e.value > 0 && e.seg != null).length;
  const everybody = list(...new Set([...deriveInnings(first).ballLog, ...deriveInnings(second).ballLog].filter((b) => b.shot && /^[0-9a-f-]{36}$/.test(b.strikerId)).map((b) => b.strikerId)));

  /** Who they are, and whose shots each keeps once it is over; null where the match is shut to him. */
  const WHO = {
    "mate@example.invalid": ["a team-mate", ""],
    "pillay@example.invalid": ["the boy", list(PILLAY)],
    "parent@example.invalid": ["his parent", list(PILLAY)],
    "parent.whitfield@example.invalid": ["another boy's parent", list(WHITFIELD)],
    "coach@example.invalid": ["his coach", list(...HILTON)],
    "coach.wes@example.invalid": ["the other school's coach", list(MKHIZE, BOTHA)],
    "coach2@example.invalid": ["a coach of another side", ""],
    "scorer@example.invalid": ["the scorer with nothing open", ""],
    "principal@example.invalid": ["the principal", ""],
  };
  const sweep = async (/** @type {string} */ when, /** @type {(email: string, keeps: string) => string} */ expect, held) => {
    for (const [email, [who, keeps]] of Object.entries(WHO)) {
      const r = await get(email, `matches/${match}/events`);
      if (r.status !== 200 || !r.body.events?.length) { ok(`${when}: ${who} is sent nothing at all`, email === "coach2@example.invalid", `${r.status}`); continue; }
      const want = expect(email, keeps);
      ok(`${when}: ${who} is sent whose shots are for ${who === "the boy" ? "him" : "them"}`, whose(r.body).join() === want, `${whose(r.body).map((x) => names[x] ?? x).join()} not ${want.split(",").map((x) => names[x] ?? x).join()}`);
      ok(`${when}: ...and every ball with its runs`, r.body.events.filter((e) => e.kind === "ball").length === [...first, ...second].filter((e) => e.kind === "ball").length);
      ok(`${when}: ...and is told what is held`, !!r.body.shots === (held && want !== everybody), JSON.stringify(r.body.shots ?? null).slice(0, 200));
    }
  };

  group("It is live: each of them is sent every shot, as before");
  await sweep("live", () => everybody, false);
  const m = await open("mate@example.invalid", `/app/matches/${match}/analytics`);
  const c = await open("scorer@example.invalid", `/app/matches/${match}/analytics`);
  await home(c.page);
  await c.page.locator('[aria-label="Whose shots"] button', { hasText: names[PILLAY] }).click({ timeout: 6000 }).catch(() => {});
  ok("the scorer picks the boy, and his wheel is drawn", await c.page.locator('[aria-label="Whose shots"] button').count() === 6 && await tid(c.page, "shot-wheel").count() === 1 && await tid(c.page, "shots-held").count() === 0);
  await shot(c.page, "live-scorer");

  group("It is over: the server sends each boy's to him, his family and his own side's staff");
  await q(`update match set status = 'complete' where id = $1`, [match]);
  await sweep("over", (_, keeps) => keeps, true);
  {
    const zero = (await get("mate@example.invalid", `matches/${match}/events`)).body.events.find((e) => e.kind === "ball" && e.striker_id === PILLAY && e.value === 0);
    ok("his 0 is a ball with no runs, and nothing says it went anywhere", !!zero && !said(zero), JSON.stringify(zero));
    const { shots } = (await get("mate@example.invalid", `matches/${match}/events`)).body;
    ok("the side's chart is told, every shot in it, and no bowler's", shots.side.find((c) => c.innings === 0).sectors.reduce((n, s) => n + s.shots, 0) === scored && shots.bowlers.length === 0, JSON.stringify(shots));
    const w = (await get("coach.wes@example.invalid", `matches/${match}/events`)).body.shots;
    ok("the other school's coach is told where his own bowlers were hit", w.bowlers.length > 0 && w.bowlers.every((b) => [MKHIZE, BOTHA].includes(b.bowler)), JSON.stringify(w));
  }
  for (const [email, [who, keeps]] of Object.entries(WHO)) {
    const rows = (await get(email, `read/player_shot_points?playerId=${PILLAY}`)).body.rows ?? [];
    ok(`his wheel across his innings: ${who} has this match's ${keeps.includes(PILLAY) ? "" : "not"}`, rows.some((r) => r.match_id === match) === keeps.includes(PILLAY), rows.length);
    const pts = (await get(email, `read/shot_points?matchId=${match}`)).body.rows ?? [];
    ok(`the match's points: ${who}'s own only`, [...new Set(pts.map((r) => r.striker_id ?? r.player_id))].filter(Boolean).every((id) => keeps.includes(id)), JSON.stringify(pts[0] ?? null));
  }
  {
    const log = JSON.stringify(await (await fetch(`${API}/api/public/matches/${match}/log`)).json().catch(() => null));
    ok("the public page's log says no shot of anybody's", log.length > 200 && !/"(shot|contact|hit|place|seg|theta|zone)":(?!null|false)/.test(log), log.slice(0, 300));
    const pub = await (await fetch(`${API}/api/public/matches/${match}/shots`)).json().catch(() => null);
    ok("...and its side's chart has counts and no runs", pub?.sectors?.length > 0 && pub.sectors.every((s) => s.runs == null), JSON.stringify(pub).slice(0, 300));
  }

  group("...and the page that was open says so");
  await tid(c.page, "shots-held").first().waitFor({ timeout: 60000 }).catch(() => {});
  for (const [who, p] of [["the team-mate's", m], ["the scorer's", c]]) ok(`${who} open page is sent the match again, without the boy's`, p.sent.length > 1 && whose(p.sent.at(-1)).join() === "", `${p.sent.length} reads, ${whose(p.sent.at(-1)).length}`);
  ok("one line where the charts were, and the side's chart", (await tid(c.page, "shots-held").allInnerTexts()).join() === LINE && await tid(c.page, "mc-team-wheel").count() === 1);
  ok("nobody to pick, and no chart of the balls", await c.page.locator('[aria-label="Whose shots"]').count() === 0 && await c.page.locator('[data-testid="shot-wheel"], [data-testid="wagon-analysis"]').count() === 0);
  await floors(c.page, "mc-analytics", "the scorer's analytics at 390");
  await shot(c.page, "over-scorer");
  await tid(c.page, "mc-innings-toggle").locator("button").last().click();
  await c.page.waitForTimeout(400);
  ok("where too few batted to be a side, the chart is not drawn and it says why", await tid(c.page, "shots-few").count() === 1 && await tid(c.page, "mc-team-wheel").count() === 0);
  await tab(c.page, "scorecard");
  await home(c.page);
  const row = c.page.locator('[data-testid="mc-bat-row"]', { hasText: names[PILLAY] });
  await row.locator('[data-testid="mc-bat-open"]').click({ timeout: 6000 }).catch(() => {});
  ok("the boy's line on the scorecard: his runs, and one line for the wheel", await row.locator('[data-testid="shots-held"]').count() === 1 && await row.locator('[data-testid="mc-run-counts"]').count() === 1);
  await floors(c.page, "mc-scorecard", "the scorecard at 390");
  await shot(c.page, "over-scorer-scorecard");
  ok("nothing broke on the scorer's page", !c.errors.length, c.errors.join(" | "));
  await c.ctx.close();
  ok("the team-mate is shown no chart of the boy's, and no empty box", await tid(m.page, "mc-shot-placement").count() === 0);
  await shot(m.page, "over-mate");
  await tab(m.page, "commentary");
  const talk = await tid(m.page, "mc-panel-commentary").innerText().catch(() => m.page.innerText("body"));
  const lines = talk.split("\n").filter((l) => /Pillay/.test(l));
  ok("the commentary names no direction and no contact of his", lines.length > 0 && !/\b(edged?|middled|cover|point|mid-?wicket|square leg|fine leg|third|long[- ]o[nf]f?|mid-o[nf]f?|driv|cuts?|pull|flick)\b/i.test(lines.join(" ")), lines.slice(0, 4).join(" | "));

  for (const [email, who, sees, width] of [["pillay@example.invalid", "the boy himself", names[PILLAY], 390], ["parent@example.invalid", "his parent", names[PILLAY], 390], ["coach.wes@example.invalid", "the other school's coach", null, 1366], ["coach@example.invalid", "his coach", "all", 1366]]) {
    const p = await open(email, `/app/matches/${match}/analytics`, width);
    await tid(p.page, "mc-analytics").waitFor({ timeout: 10000 }).catch(() => {});
    await p.page.waitForTimeout(600);
    await home(p.page);
    const btns = await p.page.locator('[aria-label="Whose shots"] button').allInnerTexts();
    if (sees === "all") ok(`${who}: every batter to pick, and no line`, btns.length === 1 + 5 && await tid(p.page, "shots-held").count() === 0, btns.join());
    else ok(`${who}: ${sees ? "the boy to pick, and nobody else" : "the side's chart and one line, nobody to pick"}`,
      await tid(p.page, "shots-held").count() === (await tid(p.page, "held-shots").count()) && (sees ? btns.includes(sees) && !btns.some((b) => HILTON.some((h) => h !== PILLAY && names[h] === b)) : !btns.length && await tid(p.page, "shots-held").count() === 1), btns.join());
    if (sees && sees !== "all") {
      await p.page.locator('[aria-label="Whose shots"] button', { hasText: sees }).click({ timeout: 5000 }).catch(() => {});
      await p.page.waitForTimeout(400);
      ok(`${who}: his own is drawn as before`, await tid(p.page, "held-shots").count() === 0 && await tid(p.page, "mc-analytics").locator("svg").count() > 0 && await p.page.locator('[aria-label="Whose shots"] button[aria-pressed="true"]').innerText().catch(() => "") === sees);
    }
    ok(`${who}: nothing broke`, !p.errors.length, p.errors.join(" | "));
    await shot(p.page, `over-${email.split("@")[0]}`);
    if (width === 1366) await floors(p.page, "mc-analytics", `${who} at 1366`);
    if (email.startsWith("coach")) {
      await tab(p.page, "coach");
      const wheel = tid(p.page, "coach-wheel");
      await wheel.first().waitFor({ timeout: 8000 }).catch(() => {});
      await shot(p.page, `over-${email.split("@")[0]}-tab`);
      ok(`${who}: where the other side scored, on the Coach tab: the side's chart, one line, and no filter that finds one boy`, await wheel.count() === 1
        && await wheel.locator('[data-testid="shots-held"]').count() === 1 && await wheel.locator('[data-testid="wagon-analysis"], [data-testid^="coach-wheel-"]').count() === 0, await wheel.count());
    }
    await p.ctx.close();
  }
  {
    const p = await open("principal@example.invalid", `/app/players/${PILLAY}`, 390);
    await p.page.waitForTimeout(1500);
    ok("the principal opens the boy: no empty wheel", await p.page.getByText("No shots placed yet").count() === 0, "");
    ok("...and nothing broke", !p.errors.length, p.errors.join(" | "));
    await shot(p.page, "over-principal-boy");
    await p.ctx.close();
    const s = await open(null, `/live/${match}`, 390, API);
    await tab(s.page, "analytics").catch(() => {});
    await home(s.page);
    await tid(s.page, "mc-team-wheel").waitFor({ timeout: 8000 }).catch(() => {});
    ok("the public page: the side's chart, by how many", /scoring shots with a placement, by where they went/.test(await tid(s.page, "mc-team-wheel").innerText().catch(() => "")), await s.page.innerText("body").then((t) => t.slice(0, 300)));
    await shot(s.page, "over-public");
    await s.ctx.close();
  }

  group("The scorer asks for a correction: the whole match is his until it is decided, and nobody else's");
  const ask = await get("scorer@example.invalid", `matches/${match}/amendments`, { method: "POST", body: JSON.stringify({ targetKey: first.find((e) => e.kind === "ball").id, reason: "Walk: one run, not four" }) });
  ok("he asks", ask.status === 200 && !!ask.body.id, JSON.stringify(ask));
  ok("he is sent every shot", whose((await get("scorer@example.invalid", `matches/${match}/events`)).body).join() === everybody);
  ok("the team-mate and the other school's coach are not", whose((await get("mate@example.invalid", `matches/${match}/events`)).body).join() === ""
    && whose((await get("coach.wes@example.invalid", `matches/${match}/events`)).body).join() === list(MKHIZE, BOTHA));
  await q(`update scoring_amendment set state = 'declined', decided_by = $2, decided_at = now() where id = $1`, [ask.body.id, office]);
  ok("it is decided, and it is held from him again", whose((await get("scorer@example.invalid", `matches/${match}/events`)).body).join() === "");

  group("The match is put back on: everybody has it again");
  for (const s of ["abandoned", "scheduled", "live"]) await q(`update match set status = $2 where id = $1`, [match, s]);
  await sweep("back on", () => everybody, false);
  ok("nothing broke on the team-mate's page", !m.errors.length, m.errors.join(" | "));
  await m.ctx.close();
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e.stack ?? e);
} finally {
  if (apiErr.length) console.log("api stderr:", apiErr.join("").slice(-1500));
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  web.close();
  apiProc.kill();
}
console.log("\n────────────────────────────────────────");
console.log(`HOLD BACK BROWSER: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
