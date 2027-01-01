/**
 * WHERE HE HITS IT, AND HOW HE MEETS IT. END TO END ON A PHONE (docs/design/PLAYING_AREAS.md)
 *
 * Two matches: one played today, with a left-hander in the side, an edge, a miss, a ball left, one off the pads, a no-ball,
 * a leg bye and a ball taken back; and one from last month, all right-handers, scored before the pad asked how the bat met
 * it. Five people open them from signing in, at 390: the boy, his parent, his side's coach, a team-mate and the other
 * school's coach. First live, then over. What the SERVER sent each of them is read before what his screen drew, and every
 * figure on a chart is set against what this walk put in the book, counted here and not by the app.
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
import { deriveInnings, placementFromTap, sealInnings } from "@scrbrd/scoring";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { narrowAudit } from "./a11y-narrow.mjs";
import { scoreInnings, writeEvents, HIL, WES } from "./fixture-matchcentre.mjs";

const WEB_PORT = port(4417);
const API_PORT = port(8967);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const boy = (/** @type {number} */ n) => `aaaaaaaa-0000-0000-0000-00000000000${n}`;
const [WHITFIELD, BEKKER, NAIDOO, CELE, PILLAY] = [1, 2, 3, 4, 5].map(boy);
const [MKHIZE, BOTHA] = ["bbbbbbbb-0000-0000-0000-000000000001", "bbbbbbbb-0000-0000-0000-000000000002"];
const HILTON = [PILLAY, WHITFIELD, BEKKER, NAIDOO, CELE];
const LINE = "Where he hit it is for him, his family and his coaches once the match is over.";
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 500)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
const q = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });
const SHOTS = process.env.SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);

/** Somebody on his own phone, signed in. */
async function phone(email, scheme = "dark", width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: scheme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await offline(ctx);
  const page = await ctx.newPage(), errors = [];
  watchReads(page);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/app`, { waitUntil: "networkidle" });
  await page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first().click({ timeout: 5000 }).catch(() => {});
  await page.locator("#login-email").fill(email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click();
  ok(`${email} signs in`, await page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 }).then(() => true, () => false));
  await afterReads(page, 3000);
  return { ctx, page, errors };
}
/** To the match's charts, the way his own app goes: its address for the staff, his Matches for a family. */
async function charts(page, id) {
  await page.evaluate((p) => { history.pushState({}, "", p); dispatchEvent(new PopStateEvent("popstate")); }, `/app/matches/${id}/analytics`);
  await tid(page, "match-view").waitFor({ timeout: 6000 }).catch(() => {});
  if (!(await tid(page, "match-view").count())) {
    await page.locator('[data-testid="mnav-fixtures"], [data-testid="mnav-mymatches"]').first().click({ timeout: 5000 }).catch(() => {});
    await afterReads(page, 1500);
    await page.locator(`[data-testid="live-row-${id}"], [data-testid="played-row-${id}"]`).first().click({ timeout: 6000 }).catch(() => {});
    await tid(page, "match-view").waitFor({ timeout: 8000 }).catch(() => {});
  }
  await afterReads(page, 1500);
  if (!(await tid(page, "mc-analytics").count())) {
    if (!(await tid(page, "mc-tab-analytics").count())) await tid(page, "mc-more").click({ timeout: 4000 }).catch(() => {});
    await tid(page, "mc-tab-analytics").first().click({ timeout: 5000 }).catch(() => {});
  }
  await tid(page, "mc-analytics").waitFor({ timeout: 10000 }).catch(() => {});
  await tid(page, "mc-innings-toggle").locator("button").first().click({ timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(500);
}
/** What a chart says: its figure, and every area's balls, runs and how many for no run, read off the page. */
async function read(page, id) {
  const card = tid(page, id).first();
  if (!(await card.count())) return null;
  return card.evaluate((el) => ({
    text: el.innerText, switches: el.querySelectorAll('[data-testid="areas-every"], [data-testid="areas-scoring"]').length,
    areas: Object.fromEntries([...el.querySelectorAll('[data-testid="areas-list"] > li')].map((li) => [li.dataset.area, [li.dataset.balls, li.dataset.runs, li.dataset.none].map((x) => (x == null ? null : Number(x)))])),
    drawn: [...el.querySelectorAll('[data-testid="areas-field"] [data-area]')].filter((g) => g.querySelector('[data-part="none"]')).map((g) => g.dataset.area),
    field: el.querySelector('[data-testid="areas-field"]')?.getAttribute("data-hand") ?? null, said: el.querySelector('[data-testid="areas-field"]')?.getAttribute("aria-label") ?? null,
  }));
}
const every = async (page, id) => { await tid(page, id).first().locator('[data-testid="areas-every"]').click({ timeout: 5000 }); await page.waitForTimeout(250); return read(page, id); };
const same = (got, want) => JSON.stringify(Object.entries(got ?? {}).sort()) === JSON.stringify(Object.entries(want).sort());
async function floors(page, root, label) {
  const a = await narrowAudit(page, { root: `[data-testid="${root}"]` });
  ok(`${label}: nothing under 12px, tapped under 44px, off the screen or too faint`, a.found && !a.small.length && !a.tiny.length && !a.offscreen.length && !a.weak.length, JSON.stringify([a.found, a.small, a.tiny, a.offscreen, a.weak]));
  const svg = await tid(page, root).first().locator("svg text").evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(), s = e.ownerSVGElement.getBoundingClientRect(); return parseFloat(getComputedStyle(e).fontSize) * (s.width / e.ownerSVGElement.viewBox.baseVal.width) < 11.99 || r.left < s.left - 1 || r.right > s.right + 1 || r.top < s.top - 1 || r.bottom > s.bottom + 1; }).map((e) => e.textContent));
  ok(`${label}: and none of its words on the drawing small or cut off`, !svg.length, svg.join());
}
const shot = async (page, id, name) => {
  if (!SHOTS) return;
  await page.addStyleTag({ content: '[data-testid="mnav"],.os-dock{display:none!important}' });
  await tid(page, id).first().screenshot({ path: join(SHOTS, `${name}.png`) }).catch((e) => console.log("  picture", name, e.message.slice(0, 120)));
};
/** @type {Record<string, string>} */ const tokens = {};
async function get(email, path) {
  tokens[email] ??= (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: `areas-${email}` }) })).json())?.token;
  const r = await fetch(`${API}/api/${path}`, { headers: { authorization: `Bearer ${tokens[email]}` } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const KEYS = ["shot", "contact", "trajectory", "seg", "zone", "theta", "radius", "placementSource", "placementNull", "closePosition"];
const COLUMNS = ["shot", "contact", "trajectory", "seg", "zone", "theta", "radius", "placement_source", "placement_null", "close_position"];
const said = (/** @type {any} */ e) => COLUMNS.some((k) => e[k] != null) || KEYS.some((k) => k in (e.payload ?? {}) || k in (e.payload?.replacement ?? {}));
/** How many of one boy's balls in what the server sent say anything of the shot. */
const his = (body, id) => (body?.events ?? []).filter((e) => e.kind === "ball" && (e.striker_id ?? e.payload?.striker) === id && said(e)).length;

// ── The book: what each ball was, and what it comes to, counted here ──
/** Where a ball goes, batter-relative, and the area that is. */
const PLACE = { cover: 240, mid_wicket: 120, point: 285, square_leg: 75, straight: 180, fine_leg: 30, third: 330 };
const left = new Set([NAIDOO]);
/** One after another for each boy: the stroke, how he met it and where it went, for a ball that scored and for one that did not. */
const SCORED = [["drive", "middle", "cover"], ["pull", "middle", "mid_wicket"], ["cut", "outside_edge", "third"], ["drive", "middle", "straight"], ["flick", "middle", "square_leg"]];
const NOUGHT = [["drive", "middle", "cover"], ["cut", "outside_edge", "point"], ["drive", "beat", null], ["leave", null, null], ["fwd_def", "middle", null], ["flick", "body", "square_leg"], ["pull", "top_edge", "fine_leg"]];
const book = () => ({ areas: {}, hit: 0, scored: 0, runs: 0, none: 0, pads: 0, meets: {} });
/** Dress a log's balls, and say what each boy's come to. `told` false: as scored before the pad asked how the bat met it. */
function dress(log, { told = true } = {}) {
  /** @type {Record<string, any>} */ const of = {}, turn = {};
  /** @type {any[]} */ const out = [];
  const stands = new Set(deriveInnings(log).ballLog.map((b) => b.id));
  for (const e of log) {
    if (e.kind !== "ball") { out.push(e); continue; }
    const at = deriveInnings(out), id = at.striker, b = (of[id] ??= book());
    const t = (turn[id] ??= { s: 0, n: 0 });
    let x = { ...e, striker: at.striker, nonStriker: at.nonStriker, bowler: at.bowler };
    const caught = e.type === "W" && e.dismissal === "caught";
    if ((e.type ?? "run") === "run" || caught || e.type === "LB" || e.type === "Nb") {
      const [shotId, contact, where] = e.type === "LB" ? ["flick", "body", "square_leg"] : caught ? ["drive", "middle", "cover"] : e.type === "Nb" ? ["pull", "middle", "mid_wicket"]
        : e.value > 0 ? SCORED[t.s++ % SCORED.length] : NOUGHT[t.n++ % NOUGHT.length];
      const hand = left.has(id) ? "L" : "R", d = where ? PLACE[where] : 0;
      x = { ...x, shot: shotId, ...(told && contact ? { contact } : {}),
        ...(where && (told || contact !== "body") ? placementFromTap({ angle: hand === "L" ? 360 - d : d, radius: e.value === 4 ? 1 : 0.7, batHand: hand }) : { placementNull: contact === "beat" || contact === null ? "no_contact" : "not_applicable", captureProfile: "full" }) };
      const hit = e.type !== "LB" && e.type !== "Nb" && !["beat", "body", null].includes(contact) && (told || where);
      if (stands.has(e.id) && told && contact) b.meets[shotId] = (b.meets[shotId] ?? 0) + 1;
      if (stands.has(e.id) && hit) {
        b.hit += 1; if (e.value > 0) { b.scored += 1; b.runs += e.value; } else b.none += 1;
        if (where) { const a = (b.areas[where] ??= [0, 0, 0, 0]); a[0] += 1; if (e.value > 0) { a[1] += e.value; a[3] += 1; } else a[2] += 1; if (caught) a[4] = (a[4] ?? 0) + 1; }
      } else if (stands.has(e.id) && contact === "body" && e.type === "run" && where && told) b.pads += 1;
    }
    out.push(x);
  }
  return { log: out, of };
}
/** What a chart's list should hold: every ball hit, or the scoring shots alone (`rows` the server's own, which has no runs). */
const wants = (books, view) => {
  /** @type {Record<string, any[]>} */ const o = {};
  for (const b of books) for (const [k, [n, runs, none, scored]] of Object.entries(b.areas)) { const a = (o[k] ??= [0, 0, 0]); a[0] += view === "every" ? n : scored; a[1] += runs; a[2] += none; }
  return Object.fromEntries(Object.entries(o).filter(([, a]) => a[0] > 0).map(([k, a]) => [k, view === "every" ? a : [a[0], view === "over" ? null : a[1], null]]));
};
const plus = (...books) => books.filter(Boolean);
const total = (books, k) => books.reduce((n, b) => n + b[k], 0);
let match = "", old = "";

try {
  for (let i = 0; i < 60; i++) { try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }
  const fixture = async (ago, status) => (await q(`insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, '1XI', 'Westville Boys'' High 1XI', now() - $3::interval, 'cricket', 'T10', 10, $4) returning id`, [HIL, WES, ago, status]))[0].id;
  match = await fixture("2 hours", "live");
  old = await fixture("30 days", "live");
  const names = Object.fromEntries((await q(`select id, full_name from player where id = any($1::uuid[])`, [[...HILTON, MKHIZE, BOTHA]])).map((r) => [r.id, r.full_name]));
  const squad = (ids) => ids.map((id) => ({ id, name: names[id] ?? id, batHand: left.has(id) ? "L" : "R" }));
  const GUESTS = [MKHIZE, BOTHA, "J Guest", "K Guest", "L Guest"];
  const innings = (idp, openers, order, toks) => scoreInnings({ innings: 0, idp, start: { battingTeam: "1XI", bowlingTeam: "Westville Boys' High 1XI", teamKey: "1XI", bowlingTeamKey: "Westville Boys' High 1XI",
    squad: squad(HILTON), bowlingSquad: squad(GUESTS), overs: 10, captureProfile: "full" }, openers, order, attack: [MKHIZE, BOTHA], tokens: toks });
  const today = dress(innings("area", [PILLAY, NAIDOO], [WHITFIELD, BEKKER, CELE], ["4", "0", "0", "2", "0", "1", /* */ "0", "4", "0", "2", "0", "2", /* */ "0", "4", "undo", "4", "0", "4", "2", "0", /* */
    "0", "nb4", "2", "0", "0", "lb1", "0", /* */ "0", "2", "W:caught:bbbbbbbb-0000-0000-0000-000000000002", "0", "2", "1", /* */ "2", "0", "4", "W:bowled", "2", "2", /* */ "4", "2", "0", "1", "2", "1"]));
  const first = [...today.log];
  first.push({ ...sealInnings(deriveInnings(first), "declared"), innings: 0, id: "area-0-seal", clientTs: Date.now() });
  await writeEvents(q, match, first);
  const before = dress(innings("areb", [PILLAY, WHITFIELD], [BEKKER, CELE], ["4", "0", "2", "0", "4", "1", /* */ "4", "2", "0", "1", "2", "1", /* */ "W:bowled", "4", "2", "2", "0", "1", /* */ "2", "W:lbw", "4", "2", "2", "1"]), { told: false });
  await writeEvents(q, old, [...before.log, { ...sealInnings(deriveInnings(before.log), "declared"), innings: 0, id: "areb-0-seal", clientTs: Date.now() }]);
  await q(`update match set status = 'complete' where id = $1`, [old]);
  const P = today.of[PILLAY], side = Object.values(today.of), balls = first.filter((e) => e.kind === "ball" && e.striker === PILLAY).length;
  ok("the stage: the boy hit balls for runs and for none, and a left-hander batted too", P.scored >= 6 && P.none >= 3 && P.pads >= 1 && today.of[NAIDOO].areas.cover?.[0] > 0 && first.some((e) => e.type === "Nb" && e.striker === PILLAY) && first.some((e) => e.dismissal === "caught" && e.striker === PILLAY), JSON.stringify([P, today.of[NAIDOO]]));

  const WHO = { boy: "pillay@example.invalid", parent: "parent@example.invalid", coach: "coach@example.invalid", mate: "mate@example.invalid", westville: "coach.wes@example.invalid" };
  /** His own, in one match: the switch, the areas, and how he met each shot. */
  const own = async (page, who, self, when, pic = false) => {
    const card = "innings-areas", s = await read(page, card);
    ok(`${when}: ${who} has the chart of his scoring shots, area by area`, !!s && same(s.areas, wants([P], "scoring")) && new RegExp(`\\b${P.scored}\\s+scoring shots`).test(s.text), JSON.stringify([s?.areas, wants([P], "scoring")]));
    ok(`${when}: ...in words for ${self ? "himself" : "him"}`, !!s && (self ? /Every ball you hit/ : /Every ball he hit/).test(s.text));
    if (pic) await shot(page, card, `a1-${pic}-scoring`);
    const e = await every(page, card);
    ok(`${when}: ${who} switches to every ball he hit: the same runs, and the balls for no run with them`, same(e.areas, wants([P], "every")) && new RegExp(`\\b${P.hit}\\s+balls hit`).test(e.text) && e.text.includes(`${P.scored} scored ${P.runs} runs. ${P.none} went for no run.`), JSON.stringify([e.areas, wants([P], "every"), e.text.slice(0, 200)]));
    ok(`${when}: ...drawn apart, and not by colour: hatched where a ball went for no run, and nowhere else`, e.drawn.sort().join() === Object.entries(P.areas).filter(([, a]) => a[2] > 0).map(([k]) => k).sort().join(), e.drawn.join());
    const lost = P.hit - Object.values(P.areas).reduce((n, a) => n + a[0], 0);
    ok(`${when}: ...and how many had no place, said once`, lost > 0 && (e.text.match(/no place recorded/g) ?? []).length === 1 && new RegExp(`${lost} balls? had no place recorded`).test(e.text), e.text);
    ok(`${when}: ...the runs off his no-ball are said, not added`, /4 runs off no-balls are not counted here/.test(e.text), e.text);
    if (pic) await shot(page, card, `a1-${pic}-every`);
    const rows = await tid(page, "meets-row").evaluateAll((els) => els.map((li) => ({ shot: li.dataset.shot, n: Number(li.dataset.n), marks: li.querySelectorAll("[data-mark]").length, missed: li.querySelectorAll('[data-mark="missed"]').length, text: li.innerText })));
    ok(`${when}: how he met each shot: a mark a ball, out of how many`, rows.length >= 4 && rows.every((r) => r.marks === r.n && new RegExp(`of ${r.n} middled`).test(r.text)) && rows.find((r) => r.shot === "drive")?.missed >= 1, JSON.stringify(rows));
    ok(`${when}: ...a ball he left is not a shot`, !rows.some((r) => r.shot === "leave"));
    if (pic) await shot(page, "meets-shots", `a1-${pic}-meets`);
    await floors(page, card, `${when}: ${who}'s field`);
    await floors(page, "meets-shots", `${when}: ${who}'s shots`);
  };
  const mine = async (page) => { await page.locator('[aria-label="Whose shots"] button', { hasText: names[PILLAY] }).click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(300); };

  group("It is live: everybody who may open it is sent all of it");
  for (const [who, email] of Object.entries(WHO)) { const r = await get(email, `matches/${match}/events`); ok(`live: the ${who} is sent every ball of the boy's, as it was scored`, his(r.body, PILLAY) === balls, `${r.status} ${his(r.body, PILLAY)} of ${balls}`); }
  /** @type {Record<string, any>} */ const open = {};
  for (const who of ["boy", "coach", "mate", "westville"]) { open[who] = await phone(WHO[who]); await charts(open[who].page, match); }
  await mine(open.boy.page);
  await own(open.boy.page, "the boy", true, "live");
  for (const who of ["coach", "westville"]) {
    const { page } = open[who], s = await read(page, "side-areas");
    ok(`live: the ${who}: where the side scores`, !!s && same(s.areas, wants(side, "scoring")), JSON.stringify([s?.areas, wants(side, "scoring")]));
    const e = await every(page, "side-areas");
    ok(`live: the ${who}: and where it hits for no run; a left-hander's cover is cover`, same(e.areas, wants(side, "every")) && e.field === "R" && /left-handers' shots mirrored/.test(e.said ?? ""), JSON.stringify([e.areas, wants(side, "every"), e.said]));
    await floors(page, "side-areas", `live: the ${who}'s side`);
    if (who === "coach") { await shot(page, "side-areas", "a1-side-dark"); await mine(page); ok("live: the coach picks the boy: his own", same((await read(page, "innings-areas"))?.areas, wants([P], "scoring"))); await page.locator('[aria-label="Whose shots"] button', { hasText: "Whole innings" }).click().catch(() => {}); }
  }
  ok("live: a team-mate's Charts has no chart of one boy's shots, as before; and where the side hits it, all of it, as everybody may while it is played", same((await every(open.mate.page, "side-areas").catch(() => null))?.areas, wants(side, "every")) && await open.mate.page.locator('[data-testid="innings-areas"], [data-testid="meets-shots"], [aria-label="Whose shots"]').count() === 0 && await tid(open.mate.page, "mc-analytics").count() === 1);
  ok("live: the boy has the side's beside his own", same((await every(open.boy.page, "side-areas").catch(() => null))?.areas, wants(side, "every")));

  group("It is over: what the server sends, first");
  await q(`update match set status = 'complete' where id = $1`, [match]);
  for (const [who, email] of Object.entries(WHO)) {
    const keeps = ["boy", "parent", "coach"].includes(who), r = await get(email, `matches/${match}/events`), w = await get(email, `read/player_shot_points?playerId=${PILLAY}`), m = await get(email, `read/player_shot_meets?playerId=${PILLAY}`), pts = await get(email, `read/shot_points?matchId=${match}`);
    ok(`over: the ${who} is ${keeps ? "still sent" : "sent nothing of"} the boy's shots: no place, no contact, no stroke`, his(r.body, PILLAY) === (keeps ? balls : 0), his(r.body, PILLAY));
    ok(`over: ...nor across his innings, nor in the match's points`, (w.body.rows ?? []).some((x) => x.match_id === match) === keeps && (pts.body.rows ?? []).some((x) => x.striker_id === PILLAY) === keeps, `${(w.body.rows ?? []).length} ${(pts.body.rows ?? []).length}`);
    ok(`over: ...nor how he meets each shot`, keeps ? (m.body.rows ?? []).filter((x) => x.contact && x.shot).reduce((n, x) => n + x.n, 0) === Object.values(P.meets).reduce((n, x) => n + x, 0) : m.status === 200 && !(m.body.rows ?? []).some((x) => x.contact), JSON.stringify([m.status, m.body.rows, P.meets]));
    if (!keeps) ok(`over: ...and the side's chart the ${who} is sent has no ball for no run, no runs and no name`, (r.body.shots?.side ?? []).every((c) => c.sectors.every((s) => Object.keys(s).sort().join() === "sector,shots")), JSON.stringify(r.body.shots));
  }

  group("...and what they see");
  for (const who of ["mate", "westville"]) await open[who].ctx.close();
  {
    const { page } = open.boy = await phone(WHO.boy); await charts(page, match); await mine(page);
    await own(page, "the boy", true, "over", "boy-match-dark");
    const par = open.parent = await phone(WHO.parent, "light"); await charts(par.page, match); await mine(par.page);
    await own(par.page, "his parent", false, "over", "parent-match-light");
    await charts(open.coach.page, match);
    ok("over: his side's coach keeps the side's chart whole", same((await every(open.coach.page, "side-areas"))?.areas, wants(side, "every")));
    await mine(open.coach.page);
    await own(open.coach.page, "his side's coach", false, "over");
    const mate = open.mate = await phone(WHO.mate); await charts(mate.page, match);
    ok("over: a team-mate has no chart of anybody's shots", await mate.page.locator('[data-testid="innings-areas"], [data-testid="side-areas"], [data-testid="meets-shots"], [data-testid="areas-list"]').count() === 0 && await tid(mate.page, "mc-analytics").count() === 1);
    const wes = open.westville = await phone(WHO.westville); await charts(wes.page, match);
    const held = await tid(wes.page, "held-shots").innerText().catch(() => "");
    ok("over: the other school's coach has how many scoring shots, and the line that says why", held.includes(LINE) && await tid(wes.page, "mc-team-wheel").count() === 1, held);
    ok("over: ...both hands batted, so no area is named", await tid(wes.page, "held-hands").count() === 1 && !/Cover\n|Mid-wicket|Square leg|Third man/.test(held), held);
    ok("over: ...no ball for no run, nobody to pick, and no switch", !/no run|every ball/i.test(held) && await wes.page.locator('[data-testid="areas-every"], [data-testid="side-areas"], [data-testid="innings-areas"], [data-testid="meets-shots"], [aria-label="Whose shots"], [data-testid^="wagon-"]').count() === 0, held);
    await floors(wes.page, "held-shots", "over: the other school's coach");
    await charts(wes.page, old);
    const named = await read(wes.page, "mc-team-wheel"), all = Object.values(before.of);
    ok("over, all right-handers: the areas by name, scoring shots only, no runs", !!named && same(named.areas, wants(all, "over")) && named.switches === 0 && !/\brun/i.test(named.text), JSON.stringify([named, wants(all, "over")]));
    await tid(wes.page, "mc-team-wheel").locator("li button").first().click().catch(() => {});
    ok("over: ...a tap lights an area and says nothing more", (await read(wes.page, "mc-team-wheel"))?.text === named?.text);
    await shot(wes.page, "held-shots", "a1-side-over-dark");
    await floors(wes.page, "held-shots", "over: the side's areas by name");
  }

  group("The Coach tab: where they hit it");
  {
    const { page } = open.westville;
    await charts(page, match);
    if (!(await tid(page, "mc-tab-coach").count())) await tid(page, "mc-more").click({ timeout: 4000 }).catch(() => {});
    await tid(page, "mc-tab-coach").first().click({ timeout: 5000 }).catch(() => {});
    await tid(page, "coach-wheel").first().waitFor({ timeout: 8000 }).catch(() => {});
    ok("over: held there too", await tid(page, "coach-wheel").locator('[data-testid="shots-held"]').count() === 1 && await tid(page, "coach-wheel").locator('[data-testid="side-areas"], [data-testid="areas-every"]').count() === 0);
    for (const s of ["abandoned", "scheduled", "live"]) await q(`update match set status = $2 where id = $1`, [match, s]);
    const back = await phone(WHO.westville, "light"); await charts(back.page, match);
    if (!(await tid(back.page, "mc-tab-coach").count())) await tid(back.page, "mc-more").click({ timeout: 4000 }).catch(() => {});
    await tid(back.page, "mc-tab-coach").first().click({ timeout: 5000 }).catch(() => {});
    await tid(back.page, "side-areas").first().waitFor({ timeout: 8000 }).catch(() => {});
    const e = await every(back.page, "side-areas").catch(() => null);
    ok("put back on: where they hit it, every ball", same(e?.areas, wants(side, "every")), JSON.stringify(e?.areas));
    await shot(back.page, "side-areas", "a1-side-light");
    await floors(back.page, "side-areas", "the Coach tab in daylight");
    ok("nothing broke", !back.errors.length, back.errors.join(" | "));
    await back.ctx.close();
    await q(`update match set status = 'complete' where id = $1`, [match]);
  }

  group("Across his innings: My profile, his parent's page of him, his coach's");
  {
    const Q = before.of[PILLAY], both = plus(P, Q);
    const career = (view) => wants(both, view);
    const runs = total(both, "runs"), line = Number((await get(WHO.boy, `read/career?playerId=${PILLAY}`)).body.rows?.[0]?.runs);
    const check = async (page, who, self, pic) => {
      await tid(page, "career-areas").first().waitFor({ timeout: 20000 }).catch(() => {});
      const s = await read(page, "career-areas");
      ok(`${who}: both matches' scoring shots, each once, the ball taken back in neither`, !!s && same(s.areas, career("scoring")), JSON.stringify([s?.areas, career("scoring")]));
      ok(`${who}: his runs here beside the runs on his career line, and why they differ`, line !== runs && !!s && s.text.includes(`These are ${runs} of ${self ? "your" : "his"} ${line} runs.`), `${runs} ${line} ${s?.text.slice(-300)}`);
      await shot(page, "career-areas", `a1-${pic}-scoring`);
      const e = await every(page, "career-areas");
      ok(`${who}: every ball he hit`, same(e.areas, career("every")) && (self ? /Every ball you hit/ : /Every ball he hit/).test(e.text), JSON.stringify([e.areas, career("every")]));
      const met = await tid(page, "meets-row").evaluateAll((els) => Object.fromEntries(els.map((li) => [li.dataset.shot, Number(li.dataset.n)])));
      ok(`${who}: how ${self ? "you meet" : "he meets"} each shot, of the match that recorded it, the missed ones with them`, same(met, P.meets) && /missed/.test(await tid(page, "meets-shots").first().innerText().catch(() => "")), JSON.stringify([met, P.meets]));
      await shot(page, "meets-shots", `a1-${pic}-meets`);
      await floors(page, "meets-shots", `${who}'s shots`);
      await shot(page, "career-areas", `a1-${pic}-every`);
      await floors(page, "career-areas", who);
      ok(`${who}: the page does not scroll sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    };
    for (const [scheme, pic] of [["dark", "boy-dark"], ["light", "boy-light"]]) {
      const p = await phone(WHO.boy, scheme);
      await tid(p.page, "header-account").click(); await tid(p.page, "menu-me").click(); await afterReads(p.page, 4000);
      await check(p.page, `the boy's own profile, ${scheme}`, true, pic);
      ok("...nothing broke", !p.errors.length, p.errors.join(" | "));
      await p.ctx.close();
    }
    for (const [who, label, pic] of [[open.parent, "his parent", "parent-light"], [open.coach, "his side's coach", "coach-dark"]]) {
      if (who === open.parent) { await tid(who.page, "header-account").click(); await tid(who.page, "menu-me").click(); await afterReads(who.page, 4000); await tid(who.page, "my-child").first().click({ timeout: 5000 }).catch(() => {}); }
      else await who.page.evaluate((p) => { history.pushState({}, "", p); dispatchEvent(new PopStateEvent("popstate")); }, `/app/players/${PILLAY}`);
      await afterReads(who.page, 4000);
      await who.page.locator("button", { hasText: /^career$/i }).first().click({ timeout: 3000 }).catch(() => {});
      await check(who.page, label, false, pic);
      ok(`${label}: nothing broke`, !who.errors.length, who.errors.join(" | "));
    }
    // Nobody has written down which hand he bats; then a handful of balls, one, and none.
    const few = async (label, check2) => {
      const p = await phone(WHO.boy); await tid(p.page, "header-account").click(); await tid(p.page, "menu-me").click(); await afterReads(p.page, 4000);
     
      await check2(p.page, await read(p.page, "career-areas"));
      ok(`${label}: nothing broke, and nothing reads NaN or undefined`, !p.errors.length && !/NaN|undefined/.test(await tid(p.page, "os-main").first().innerText()), p.errors.join(" | "));
      await p.ctx.close();
    };
    const style = (await q("select batting_style from player where id = $1", [PILLAY]))[0].batting_style;
    try {
      await q("update player set batting_style = null where id = $1", [PILLAY]);
      await few("no hand recorded", async (_, c) => ok("no hand recorded: it says it is drawn right-handed, and that nobody has recorded his", /Nobody has recorded which hand you bat, so this is drawn right-handed/.test(c?.text ?? ""), c?.text.slice(-400)));
    } finally { await q("update player set batting_style = $2 where id = $1", [PILLAY, style]); }
    for (const [n, label] of [[3, "three balls"], [1, "one ball"], [0, "no ball at all"]]) {
      // His page is answered with its first few rows, as it would be after his first over.
      const cut = async (route) => { const r = await route.fetch(), b = await r.json(); await route.fulfill({ response: r, json: { ...b, rows: (b.rows ?? []).filter((x) => x.value > 0).slice(0, n) } }); };
      const was = browser.newContext.bind(browser);
      browser.newContext = async (o) => { const c = await was(o); await c.route(/read\/player_shot_points/, cut); return c; };
      await few(label, async (page, c) => {
        if (n === 0) ok(`${label}: no chart, and the page stands`, c === null && await tid(page, "profile-jumps").count() === 1);
        else {
          ok(`${label}: listed, not drawn, and said so`, c?.field === null && /listed, not drawn/.test(c?.text ?? "") && Object.values(c?.areas ?? {}).reduce((k, a) => k + a[0], 0) === n, JSON.stringify(c));
          await floors(page, "career-areas", label);
        }
      });
      browser.newContext = was;
    }
    // A season of it is a bar a shot, not a wall of marks; and the charts on the smallest phone, and with the page at twice its size.
    for (const width of [320, 188]) {
      const p = await phone(WHO.boy, "dark", width);
      await p.ctx.route(/read\/player_shot_meets/, async (route) => { const r = await route.fetch(), b = await r.json(); await route.fulfill({ response: r, json: { ...b, rows: (b.rows ?? []).map((x) => ({ ...x, n: x.n * 15 })) } }); });
      await tid(p.page, "header-account").click(); await tid(p.page, "menu-me").click(); await afterReads(p.page, 4000);
      await tid(p.page, "meets-row").first().waitFor({ timeout: 15000 }).catch(() => {});
      const bars = await tid(p.page, "meets-row").evaluateAll((els) => els.map((li) => { const ls = [...li.querySelectorAll("[data-length]")].map((e) => e.getBoundingClientRect()), box = li.getBoundingClientRect(); return { n: Number(li.dataset.n), long: ls.reduce((k, r) => k + r.width, 0), marks: li.querySelectorAll("[data-mark]").length, in: ls.every((r) => r.right <= box.right + 1 && r.width >= 4) }; }));
      ok(`${width} wide, a season: a bar a shot, the most played the longest, none off the side`, bars.length >= 4 && bars.every((b, i) => b.marks === 0 && b.in && b.long > 0 && (i === 0 || b.long <= bars[i - 1].long + 4)), JSON.stringify(bars));
      for (const id of ["career-areas", "meets-shots"]) {
        await floors(p.page, id, `${width} wide: ${id}`);
        const cut = await tid(p.page, id).first().evaluate((el) => [...el.querySelectorAll("*")].filter((e) => !e.closest("svg") && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).overflowX !== "visible").map((e) => e.textContent?.slice(0, 40)));
        ok(`${width} wide: ${id}: no words cut by their box`, !cut.length, cut.join(" | "));
      }
      if (width === 320) await shot(p.page, "meets-shots", "a1-season-320");
      ok(`${width} wide: the page does not scroll sideways, and nothing broke`, !p.errors.length && await p.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), p.errors.join(" | "));
      await p.ctx.close();
    }
    for (const who of ["mate", "westville"]) {
      const { page, errors } = open[who];
      await page.evaluate((p) => { history.pushState({}, "", p); dispatchEvent(new PopStateEvent("popstate")); }, `/app/players/${PILLAY}`);
      await afterReads(page, 2500);
      ok(`the ${who}: no such chart of his`, await page.locator('[data-testid="career-areas"], [data-testid="areas-list"]').count() === 0);
      ok(`the ${who}: nothing broke`, !errors.length, errors.join(" | "));
    }
  }
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e.stack ?? e);
} finally {
  for (const m of [match, old].filter(Boolean)) await q(`update match set status = 'complete' where id = $1`, [m]).catch(() => {});
  if (apiErr.length) console.log("api stderr:", apiErr.join("").slice(-1500));
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  web.close();
  apiProc.kill();
}
console.log("\n────────────────────────────────────────");
console.log(`AREAS BROWSER: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
