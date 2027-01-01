#!/usr/bin/env node
/**
 * The whole match day, end to end, in CI (The Plan, t09): one fixture made by
 * the match-day kit, every step of docs/pilot/MATCH_DAY_REHEARSAL.md §4 in
 * the order of docs/pilot/MATCH_DAY_SCRIPTS.md's running order (rows 0 to
 * 36), each role in a browser of its own, signed in as the scripts say (the
 * address, the code left blank). Thin on purpose: one or two checks an act,
 * the act's visible outcome for the role that does it and its effect where the
 * next role reads it. The step walks prove each piece in depth.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-matchday-kit.mjs [--out ./matchday-shots]
 *   (either build: VITE_API_BASE empty, or unset as CI builds it; every page is told the walk's own API)
 *   MATCHDAY_DEBUG=1 node tools/smoke-browser-matchday-kit.mjs     (a failed check prints its page)
 *
 * In CI through tools/run-smoke-api.mjs --browser. A screenshot a step only
 * with --out (the rehearsal's by-hand use).
 *
 * 0  THE GROUND, as the owner, as on a demo copy: the local stand-in for the
 *    330 (tools/demo/local-330.mjs), the demo cast (tools/demo-cast.mjs), and
 *    the kit (tools/demo/matchday.mjs, --date and --at pinned here, one over a
 *    side). The cast's own fixture today at Westville Main is moved forty
 *    days on first, so the kit's fixture has the ground (db/133). The office
 *    asks, through its route, for one more parent link (parent.003 to WES 1XI
 *    number 14), left waiting for step 6. tools/demo/matchday-check.mjs is
 *    run: every step ready but the three that need a finished match (13, 14,
 *    15), which are ready at the end.
 *  1 Fixture        dos.wes and dos.kea find it; coach.wes.1xi's Match day card
 *  2 Ground staff   groundstaff.wes: the fixture on his day screen
 *  3 Pick the side  manager.wes.1xi: "Chase 1", answers for the boy; coach.wes.1xi
 *                   moves number 1 down a place and saves; coach.kea.1xi: his XI
 *  4 Captain        pupil.wes.1xi: his captain card, the Captain section
 *  5 Players        pupil.wes.1xi: Available, and the coach's order ("batting 2")
 *  6 Parents        parent.001: lifts, the fixture, the coach's order on her
 *                   sheet, a notice's link; parent.166: Kearsney's end;
 *                   registrar.wes made a link; principal.wes: Verify the link
 *  7 Transport      parent.002 and driver.wes see their lift and trip; after
 *                   the match, the lift home: In the car, We have left, Handed
 *                   over, and parent.001's Confirm collected
 *  8 Pre-match      official.wes named; dos.wes: Ready for the day; scorer1.wes:
 *                   Enter scoring and the toss; scorer1.kea: Keep the check book
 *  9 Live scoring   scorer1.wes scores both innings, an over each
 * 10 During play    coach.wes.1xi's Coach tab, parent.001's live row, the
 *                   notice's link now opening the match; a concern raised by
 *                   parent.001 and closed by dso.wes (Close the concern)
 * 11 Spectating     signed out: /live/<id> follows the pen
 * 12 Results        the scorer's Match Complete; the result confirmed; dos.wes
 *                   Acknowledge
 * 13 Past results   coach.wes.1xi: Matches, Complete; parent.001 and the
 *                   pupil: Played
 * 14 Stats          analyst.wes: the phases of today's twelve balls
 * 15 Charts         the signed-in manhattan; the public Analytics, no manhattan
 * 16 Deep links     the public Share: "Link copied", the link opens the page;
 *                   parent.001: Mark all read
 * END               the public page and every role's view say the same result;
 *                   matchday-check: all sixteen steps ready.
 *
 * PRIVACY, asserted along the way: no boy's name anywhere on the public page
 * or in what it received; a parent reads her own child and nobody else's
 * (the players read, the concern form's pupils, the sheet); Kearsney's parent
 * and coach read no Westville boy.
 *
 * THE CLOCK. The fixture is on the server's South African day, whatever hour
 * CI runs: --date and --at are worked out here from the database's clock, 22
 * minutes ahead on a five-minute mark (the kit refuses under 20), and never
 * before 01:00 (the minibus leaves an hour before, on the same day). The
 * server reads "today" too, not only the browser: the check book, and with it
 * the away side's names on the pad, is a fixture's only on its own day until
 * play starts (db/183 check_book_may). So the first ball has to fall on that
 * day, and a browser clock moved ahead (as smoke-browser-cockpit.mjs does)
 * would not do: after 23:33 the walk waits for midnight instead, at most 27
 * minutes, as smoke-browser-listing.mjs waits out its last ten. After the
 * first ball the match is live and nothing reads the day. No sleep stands in
 * for a state: every wait is on what is drawn or stored. Nothing here reads
 * an age, a birthday or a date a new year moves. This walk writes no match
 * status and no ball in SQL (tools/run-smoke-shard.test.mjs holds it to
 * that): a person makes each one.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { boyAction, destLocator } from "./walk-nav.mjs";
import { openDetails } from "./walk-tabs.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal, dbName } from "./db-url.mjs";
import { local330Sql } from "./demo/local-330.mjs";
import { initialAndSurname } from "@scrbrd/policy/public";

refuseUnlessLocal("smoke-browser-matchday-kit");
const argv = process.argv.slice(2);
const OUT = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : null;
if (OUT) mkdirSync(OUT, { recursive: true });
const DEBUG = !!process.env.MATCHDAY_DEBUG;
const PORT = port(8996);
const BASE = `http://127.0.0.1:${PORT}`;
// The client finds its API at VITE_API_BASE, else this, else localhost:8787 (apps/web/src/lib/api.js). CI builds
// with no VITE_API_BASE, so without this every page looks for a server that is not there and opens as the demo
// ("No account for that email"), as the other walks that serve the built client say too.
const API_BASE = `window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`;
const WAIT = 20000;
const GROUND = "ffffffff-0000-0000-0000-000000000002";   // Westville Main
const WES = "22222222-2222-2222-2222-222222222222";
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 800 };
const BOY = /\bBoy \d{3}\b/;                                // tools/demo/local-330.mjs names every boy "WES Boy 001" and so on
const RUNS = [1, 0, 4, 0, 1, 2];                             // the first innings: 8 runs, no wicket
const em = (local) => `${local}@example.invalid`;
const AHEAD = 22 * 60e3;          // the kit refuses a start under 20 minutes away (tools/demo/matchday.mjs)

let pass = 0, fail = 0, shot = 0;
// Where the walk is, for the watchdog below: the group, then the act.
let at = "the start";
/**
 * THE WATCHDOG. Every wait in this walk has its own bound, and the whole walk has one more: past WALK_LIMIT_MS it
 * says where it stopped and exits, failed, so a hang reads as a failure in minutes and never holds a CI shard for
 * hours (19 Dec 2026: shard 2/4 sat in this walk for over an hour). Its children (the API, the browser) go with it.
 */
const WALK_LIMIT_MS = Number(process.env.MATCHDAY_LIMIT_MS) || 20 * 60e3;
setTimeout(() => {
  console.log(`  ✗ the walk did not finish in ${WALK_LIMIT_MS / 60e3} minutes: it stopped at ${at}`);
  console.log(`\n${"─".repeat(60)}\nMATCH DAY, END TO END: ${pass} passed, ${fail + 1} failed · stopped at ${at}`);
  try { api?.kill("SIGKILL"); } catch { /* gone */ }
  process.exit(1);
}, WALK_LIMIT_MS).unref();
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail !== "" ? ` — ${String(detail).replace(/\s+/g, " ").slice(0, 400)}` : ""}`); }
  return !!cond;
};
const group = (t) => { at = t; console.log(`\n${t}`); };
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// A query that waits on a lock fails in two minutes, with its words, rather than holding the shard (CI, 19 Dec: a
// shard sat in this walk for over an hour with nothing to say).
const owner = new pg.Client({ connectionString: ownerUrl(), options: "-c lock_timeout=120000" });
await owner.connect();
const q = async (t, p = []) => (await owner.query(t, p)).rows;
/** A tool of the kit's, run to its end: three minutes at most, then stopped and said. */
const node = (cmd, args, ms = 180e3) => new Promise((res, rej) => {
  const c = spawn(process.execPath, [cmd, ...args], { stdio: ["ignore", "pipe", "pipe"] });
  let err = ""; c.stderr.on("data", (d) => { err += d; });
  const stop = setTimeout(() => { c.kill("SIGKILL"); rej(new Error(`${cmd} did not finish in ${ms / 1000} s: ${err.slice(-400)}`)); }, ms);
  c.on("exit", (code) => { clearTimeout(stop); code === 0 ? res() : rej(new Error(`${cmd} exited ${code}: ${err.slice(-400)}`)); });
});
const tmp = `/tmp/scrbrd-matchday-kit-${dbName()}`;
mkdirSync(tmp, { recursive: true });

/** tools/demo/matchday-check.mjs, read-only, as the owner: one row a step. */
async function readiness() {
  await node("tools/demo/matchday-check.mjs", [join(tmp, "check.sql"), "--school", "WES"]);
  const r = await owner.query(readFileSync(join(tmp, "check.sql"), "utf8"));
  return [].concat(r).at(-1).rows;
}

// ══ 0 · The ground under the kit ══════════════════════════════════════════
group(`0 · The ground: the 330, the cast, the kit (database ${dbName()})`);
if ((await q(`select count(*)::int n from player where id::text like 'de300000-0000-4000-8000-%'`))[0].n === 0) await owner.query(local330Sql());
if (!(await q(`select 1 from app_user where email = $1`, [em("coach.wes.1xi")])).length) {
  await node("tools/demo-cast.mjs", [join(tmp, "cast.sql")]);
  await owner.query(readFileSync(join(tmp, "cast.sql"), "utf8"));
}
// The cast's own 1XI fixture today (14:30, or later in the day) holds Westville Main for three hours:
// forty days on, it is out of the kit's way and off every list of today's and this week's.
await q(`update match set starts_at = starts_at + interval '40 days'
          where ground_id = $1 and starts_at > now() - interval '1 day' and starts_at < now() + interval '2 days'`, [GROUND]);

// The clock: the fixture and its first ball on one South African day, the server's (see the header).
const SA = 2 * 3600e3, MIN = 60e3, DAY = 24 * 3600e3;
const nowMs = async () => (await q(`select (extract(epoch from now()) * 1000)::float8 as ms`))[0].ms;
const saDay = (ms) => new Date(ms + SA).toISOString().slice(0, 10);
const saClock = (ms) => new Date(ms + SA).toISOString().slice(11, 16);
const dayStart = (ms) => Date.parse(`${saDay(ms)}T00:00:00Z`) - SA;
const NOW = await nowMs();
// LATE: after 23:33 no start 22 minutes ahead is left today, so the fixture is tomorrow at 01:00 and every browser's
// clock reads 00:05 that day (as smoke-browser-cockpit.mjs does). The server keeps its clock and its day, and the
// check book is a fixture's only on its own day until play (db/183 check_book_may): in the late window the walk skips
// Keep the check book and the check that an empty one asks nothing (db/205), and says so. That also changes the pad: without the check book's
// sides it cannot read Kearsney's eleven (the away side's names reach the pen only through them), so the scorer types
// Kearsney's bowler ("K Bowler") and batters ("K Batter 1", "K Batter 2") as they come in, and the scorecard names
// them so. Every other act and check is the same.
const LATE = NOW > dayStart(NOW) + DAY - AHEAD - 5 * MIN || !!process.env.MATCHDAY_FORCE_LATE;
// Ahead by AHEAD, on a five-minute mark, and not before 01:00: the minibus leaves an hour before, on the same day.
const START = LATE ? dayStart(NOW) + DAY + 60 * MIN : Math.max(Math.ceil((NOW + AHEAD) / (5 * MIN)) * 5 * MIN, dayStart(NOW) + 60 * MIN);
/** A late run's browsers: 00:05 on the fixture's day, or now if that is later. */
const browserNow = () => Math.max(Date.now(), dayStart(START) + 5 * MIN);
if (LATE) console.log(`  the clock: ${saClock(NOW)} in Johannesburg is too late for a fixture today: tomorrow at 01:00, the browsers at 00:05; the check book is skipped (the server's day is not the fixture's)`);
console.log(`  the clock: the fixture ${saDay(START)} ${saClock(START)}, Johannesburg (now ${saClock(NOW)})`);
await node("tools/demo/matchday.mjs", [join(tmp, "md.sql"), "--at", saClock(START), "--date", saDay(START), "--overs", "1"]);
const results = await owner.query(readFileSync(join(tmp, "md.sql"), "utf8"));
const summary = [].concat(results).find((r) => r.fields?.some((f) => f.name === "what"))?.rows ?? [];
const M = summary.find((r) => r.what === "Fixture id")?.value;
const who = (re) => summary.find((r) => re.test(r.what))?.value;
const PARENT = who(/^Parent of WES 1XI number 1\b/), DRIVER_PARENT = who(/^Parent of WES 1XI number 2\b/);
const KEA_PARENT = who(/^Parent of KEA 1XI number 1\b/);
if (!ok(`the kit makes the fixture, ${saDay(START)} ${saClock(START)}, one over a side`, !!M && !!PARENT && !!DRIVER_PARENT && !!KEA_PARENT, JSON.stringify(summary).slice(0, 300))) {
  await owner.end(); process.exit(1);
}
const xi = async (side) => (await q(`select ms.player_id id, ms.batting_no no, p.full_name name from match_squad ms join player p on p.id = ms.player_id
                                       where ms.match_id = $1 and ms.side = $2 and not ms.withdrawn order by ms.batting_no`, [M, side]));
const HOME = await xi("home"), AWAY = await xi("away");
const [B1, B2] = HOME;                                       // WES 1XI numbers 1 (the captain, parent.001's son) and 2
const [K1] = AWAY;
const [B14] = await q(`select id, full_name name from player where school_id = $1 and team_code = '1XI' and squad_no = 14
                         and id::text like 'de300000-0000-4000-8000-%'`, [WES]);
const offers = Object.fromEntries((await q(`select leg, id from lift_offer where match_id = $1 and state in ('open','closed')`, [M])).map((r) => [r.leg, r.id]));
const seats = await q(`select s.id, s.leg, p.squad_no from lift_seat s join player p on p.id = s.player_id
                        where s.match_id = $1 and s.state = 'confirmed' order by s.leg, p.squad_no`, [M]);
const [trip] = await q(`select id from trip where match_id = $1`, [M]);
const userId = async (email) => (await q(`select id from app_user where email = $1`, [email]))[0]?.id;

// ── The API, as the demo service runs (dev sign-in, public pages, the client served) ──
const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "smoke-matchday-kit-secret", PUBLIC_PAGES: "on", PUBLIC_NAME_INITIALS: "on",
         PUBLIC_PSEUDONYM_SECRET: "smoke-matchday-kit-pseudonyms-0123456789abcdef", PUBLIC_TRUST_PROXY_HOPS: "1",
         SERVE_CLIENT: "apps/web/dist" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(String(d)));
for (let i = 0; i < 120; i++) {
  try { const r = await fetch(`${BASE}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 250));
}
const tokenFor = async (email) => (await (await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, deviceId: `matchday-kit-${email}` }) })).json())?.token;
const apiAs = async (email, path, body = null) => {
  const r = await fetch(`${BASE}${path}`, { method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${await tokenFor(email)}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

// The office asks for one more link, through its route (POST /api/players/:id/guardians): parent.003 for
// WES 1XI number 14, a second son. It waits for the principal's check in step 6.
const P3 = await userId(em("parent.003"));
const est = await apiAs(em("registrar.wes"), `/api/players/${B14.id}/guardians`, { guardianId: P3 });
const linkOf = async () => (await q(`select s.verification_state v, u.email by from assignment_subject s join role_assignment a on a.id = s.assignment_id
                                       left join app_user u on u.id = s.verified_by
                                      where a.person_id = $1 and a.role = 'guardian' and s.player_id = $2`, [P3, B14.id]))[0] ?? null;
ok(`the office asks for parent.003's link to number 14: waiting (${est.status})`, est.status === 200 && (await linkOf())?.v === "pending", JSON.stringify(est.body));

const before = await readiness();
const notReady = before.filter((r) => r.ready !== "ready");
ok(`matchday-check, at the start: every step ready but 13 to 15, which need a finished match (${notReady.map((r) => r.step).join(", ") || "none"} not)`,
  before.length === 16 && notReady.every((r) => [13, 14, 15].includes(r.step) && /no finished fixture yet|no fixture has balls yet/.test(r["why not"])),
  notReady.map((r) => `${r.step} ${r["match-day step"]}: ${r["why not"]}`).join(" | "));

// ══ The browsers ══════════════════════════════════════════════════════════
/** @type {import("playwright-core").Browser} */
let browser;
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (page) => page.$eval("body", (el) => el.innerText).catch(() => "");
const inner = async (page, id) => squash(await tid(page, id).first().innerText({ timeout: 2000 }).catch(() => ""));
async function until(fn, ms = WAIT) {
  const end = Date.now() + ms;
  for (;;) { let v = null; try { v = await fn(); } catch { /* the page moved */ } if (v) return v; if (Date.now() > end) return v; await new Promise((r) => setTimeout(r, 250)); }
}
const seen = (page, id, ms = WAIT) => until(async () => (await tid(page, id).count()) > 0, ms);
const opened = [];

/** A person in a browser of his own, signed in through the sign-in screen, the code left blank. */
async function person(email, { size = PHONE } = {}) {
  const ctx = await browser.newContext({ viewport: size, timezoneId: "Africa/Johannesburg", ...(size === PHONE ? { isMobile: true, hasTouch: true } : {}) });
  if (LATE) await ctx.clock.install({ time: browserNow() });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(API_BASE);
  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  await page.locator("button:not([disabled]), a", { hasText: /Get Started|Log In/ }).first().click({ timeout: 8000 }).catch(() => {});
  await page.locator("#login-email").fill(email, { timeout: 8000 });
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 8000 });
  const inside = await seen(page, "os-main");
  await afterReads(page, 1200);
  const p = { email, ctx, page, errors, inside };
  opened.push(p);
  return p;
}
/** Signed out, as anybody: a page of its own. */
async function stranger(path, init = "") {
  const ctx = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, timezoneId: "Africa/Johannesburg" });
  if (LATE) await ctx.clock.install({ time: browserNow() });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const bodies = [], errors = [];
  // Everything the page receives, the shell, its scripts and every read, not only /api/public/.
  // Each body with its kind: a script or a stylesheet is read for names, but not for the loose "W 001" shape, which an
  // SVG path in a bundle ("M 120") would match.
  page.on("response", (r) => { const kind = r.request().resourceType();
    if (!["image", "font", "media"].includes(kind)) bodies.push(r.text().then((t) => ({ kind, t }), () => ({ kind, t: "" }))); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(`${API_BASE} window.__SCRBRD_LIVE_MS__ = 1000; window.__SCRBRD_SOON_MS__ = 2000; ${init}`);
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
  const p = { email: "signed out", ctx, page, errors, bodies, status: res?.status() };
  opened.push(p);
  return p;
}
const close = async (p) => { await p?.ctx.close().catch(() => {}); };
async function go(p, key) {
  // The menu is drawn from reads that may still be answering just after the sign-in: wait for the entry, not a clock.
  const l = await until(async () => { const x = await destLocator(p.page, key); return (await x.count()) ? x : null; }, 10000);
  if (!l) throw new Error(`${key} is not in ${p.email}'s menu`);
  await l.click({ timeout: 8000 });
  await afterReads(p.page, 1000);
}
/**
 * Matches, then the fixture. Matches read afresh: the Match Centre keeps its list while it stays open, and opens a
 * fixture as that list last read it (MatchCentreView.jsx `fresh`), so a person who stayed in it from before the first
 * ball would open the fixture as it was then. Today first, then Matches, as a person coming back to it does.
 */
async function openMatch(p) {
  if (await tid(p.page, "match-view").count() || await tid(p.page, "mc-list").count()) await go(p, "dashboard").catch(() => {});
  await go(p, "matches");
  const b = tid(p.page, `mc-open-${M}`);
  if (!(await until(() => b.count()))) throw new Error(`the fixture is not on ${p.email}'s Match Centre`);
  await b.first().click({ timeout: 8000 });
  if (!(await seen(p.page, "match-view"))) throw new Error("the match page did not open");
  await afterReads(p.page, 1000);
}
async function snap(p, name) {
  if (!OUT || !p) return;
  shot += 1;
  await p.page.screenshot({ path: join(OUT, `${String(shot).padStart(2, "0")}-${name}.png`) }).catch(() => {});
}
/** One act: its checks, and a throw counted as one failure, with the page when MATCHDAY_DEBUG is set. */
async function act(name, p, fn) {
  at = `${at.split(" › ")[0]} › ${name}`;
  try { await fn(); } catch (e) {
    ok(`${name}: the walk could not go on`, false, e?.message ?? e);
    if (DEBUG && p) console.log(`    [${p.email}] ${squash(await text(p.page)).slice(0, 1200)}`);
  }
  await snap(p, name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40));
}
/** How a public scorecard row may name a boy it does not name: by position, or his initial and the dots (NAME_DOTS). */
const UNNAMED = /^(?:(?:Batter|Bowler|Fielder)(?: \d+)?|[A-Z] \u2022+)$/;
/** "W 001" and the like: an initial and a surname, as initialAndSurname() draws a boy (the shape the dots replace). */
const INITIAL_SURNAME = /\b[A-Z] \d{3}\b/;
/**
 * The public rule, on the Scorecard (open): it draws batter rows; every batter's and bowler's row reads a position or
 * an initial and the dots, never more; and no boy's full name, nor his initialAndSurname() form ("W 001"), nor "Boy 001",
 * nor the loose initial-and-surname shape, is on the page or in anything the page received.
 */
async function nameless(pub) {
  // Each body read with a bound: a response still loading when the page moved on is read as nothing, never waited for.
  const bounded = (/** @type {Promise<{kind: string, t: string}>} */ b) => Promise.race([b, new Promise((r) => setTimeout(() => r({ kind: "", t: "" }), 10e3))]);
  const bodies = await Promise.all(pub.bodies.map(bounded));
  const got = bodies.map((b) => b.t).join("\n");
  const data = bodies.filter((b) => !["script", "stylesheet"].includes(b.kind)).map((b) => b.t).join("\n");
  const page = await text(pub.page);
  const forms = [...HOME, ...AWAY].flatMap((b) => [b.name, initialAndSurname(b.name)]).filter((f) => f && f.length > 2);
  const named = forms.filter((n) => page.includes(n) || got.includes(n));
  const loose = BOY.exec(page) ?? BOY.exec(got) ?? INITIAL_SURNAME.exec(page) ?? INITIAL_SURNAME.exec(data);
  const rows = await pub.page.$$eval('[data-testid="mc-bat-row"] [role="rowheader"], [data-testid="mc-bowl-row"] [role="rowheader"]',
    (els) => els.map((e) => (e.innerText.split("\n")[0] ?? "").replace(/[*\u2020]/g, "").replace(/\((?:c|wk)\)/g, "").replace(/\s+/g, " ").trim()));
  const odd = rows.filter((r) => !UNNAMED.test(r));
  const batter = (await tid(pub.page, "mc-bat-row").count()) > 0;
  return { ok: batter && got.length > 0 && named.length === 0 && !loose && rows.length > 0 && odd.length === 0,
    said: `batter line ${batter ? "drawn" : "NOT drawn"}; ${rows.length} rows, ${odd.length ? `these name more: ${odd.join(" | ")}` : "each a position or an initial and dots"}; `
      + `${[...named, loose?.[0]].filter(Boolean).join(", ") || "no name"}` };
}

// ── The pad (as tools/smoke-browser-live-from-pad.mjs and the kit's first walk clear it) ──
const balls = async () => q(`select innings, kind, ball_type from ball_event where match_id = $1 order by seq`, [M]);
const legal = (rows, inn) => rows.filter((r) => r.innings === inn && r.kind === "ball" && !["Wd", "Nb"].includes(r.ball_type)).length;
/** Until the pad asks nothing more: the toss, the openers, a bowler, a batter. True when the keys are free. */
async function padReady(page) {
  let typed = 0;
  for (let i = 0; i < 20; i++) {
    if (await tid(page, "innings-review").count()) return true;
    const dialog = (await page.locator('[role="dialog"]').count()) > 0;
    const t = dialog ? await text(page) : "";
    if (await tid(page, "toss-sheet").count()) {
      await tid(page, "toss-won-home").click({ timeout: 3000 }).catch(() => {});
      await tid(page, "toss-decision-bat").click({ timeout: 3000 }).catch(() => {});
      await tid(page, "toss-confirm").click({ timeout: 3000 }).catch(() => {});
      await afterReads(page, 600); continue;
    }
    const bowler = page.locator('[data-testid="bowler-choice"]:not([disabled])');
    if (await bowler.count()) { await bowler.first().click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
    // A side the pad cannot read is typed as it comes in (a late run: the away side's names come only with the check book).
    const bowlerName = page.locator("input[aria-label='Bowler name']");
    if (dialog && await bowlerName.count() && /Nobody listed/.test(t)) {
      await bowlerName.first().fill("K Bowler");
      await page.locator("button:not([disabled])", { hasText: /^Go$/ }).first().click({ timeout: 3000 }).catch(() => {});
      await afterReads(page, 400); continue;
    }
    const batterName = page.locator('input[aria-label="Player name"]');
    if (await batterName.count()) { await batterName.first().fill(`K Batter ${++typed}`); await batterName.first().press("Enter"); await afterReads(page, 400); continue; }
    if (dialog && /Available to Bat|Batting Order|Opening/i.test(t)) {
      const pick = page.locator('[role="dialog"] button:not([disabled])', { hasText: /^\s*\d+\s*\n?\s*[A-Z]/ }).first();
      if (await pick.count()) { await pick.click({ timeout: 1500 }).catch(() => {}); await afterReads(page, 400); continue; }
    }
    const next = page.locator('[role="dialog"] button:not([disabled])', { hasText: /\bNEXT\b|Next\s*$|^Start|Confirm/i });
    if (dialog && await next.count()) { await next.first().click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
    if (!dialog && await tid(page, "scoring-blocked-fix").count()) { await tid(page, "scoring-blocked-fix").click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
    if (!dialog && !(await tid(page, "scoring-blocked").count()) && await tid(page, "basic-pad").count()) return true;
    if (!dialog && !(await tid(page, "basic-pad").count())) {
      await tid(page, "pad-menu").click({ timeout: 2000 }).catch(() => {});
      await tid(page, "pad-basic-scoring").click({ timeout: 2000 }).catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
    }
    await afterReads(page, 400);
  }
  return (await tid(page, "basic-pad").count()) > 0;
}
/** An innings: each run key in turn, each ball waited for on the server, then the review gate confirmed. */
async function innings(page, inn, runs) {
  for (const [i, r] of runs.entries()) {
    await padReady(page);
    await tid(page, (r ? `run-${r}` : "key-dot")).first().click({ timeout: 5000 });
    if (!(await until(async () => legal(await balls(), inn) >= i + 1, 12000))) throw new Error(`ball ${i + 1} of innings ${inn + 1} did not reach the server`);
  }
  if (!(await seen(page, "innings-review", 12000))) throw new Error(`innings ${inn + 1} did not reach its review gate`);
  await tid(page, "review-confirm").click({ timeout: 5000 });
  await afterReads(page, 800);
}

let coach, parent, cap, driver, scorer, umpire, dosW, pub;
try {
  browser = await chromium.launch({ ...launchOptions() });

  // ══ 1 · Fixture (rows 1, 2, 6) ════════════════════════════════════════
  group("1 · Fixture: both directors find it; the coach's Match day card");
  dosW = await person(em("dos.wes"), { size: LAPTOP });
  await act("dos.wes finds the fixture", dosW, async () => {
    ok("dos.wes signs in", dosW.inside);
    await go(dosW, "matches");
    ok("the fixture is on his Match Centre", await until(() => tid(dosW.page, `mc-open-${M}`).count()));
  });
  const dosK = await person(em("dos.kea"), { size: LAPTOP });
  await act("dos.kea finds the fixture", dosK, async () => {
    await go(dosK, "matches");
    ok("dos.kea finds the same fixture, from the away end", await until(() => tid(dosK.page, `mc-open-${M}`).count()));
  });
  await close(dosK);
  coach = await person(em("coach.wes.1xi"), { size: LAPTOP });
  await act("the coach's Match day card", coach, async () => {
    const card = tid(coach.page, "day-matchday").and(coach.page.locator(`[data-match="${M}"]`));
    if (!(await until(() => card.count(), 8000))) await tid(coach.page, "matchday-later-toggle").first().click({ timeout: 4000 }).catch(() => {});
    ok("coach.wes.1xi: the fixture's Match day card on Today", await until(() => card.count()), squash(await text(coach.page)).slice(0, 300));
  });

  // ══ 2 · Ground staff (row 3) ═══════════════════════════════════════════
  group("2 · Ground staff: the fixture on his day screen");
  const ground = await person(em("groundstaff.wes"));
  await act("the ground staff's day", ground, async () => {
    ok("groundstaff.wes: this fixture on his day screen, with the pitch-report form",
      await until(() => ground.page.locator(`[data-testid="gk-fixture"][data-match-id="${M}"]`).count()), squash(await text(ground.page)).slice(0, 300));
  });
  await close(ground);

  // ══ 3 · Pick the side (rows 5, 6, 7) ═══════════════════════════════════
  group("3 · Pick the side: the manager chases; the coach moves number 1 down and saves; Kearsney's XI");
  const manager = await person(em("manager.wes.1xi"));
  await act("the manager chases", manager, async () => {
    await go(manager, "squad");
    if (await tid(manager.page, "squad-team-1XI").count()) await tid(manager.page, "squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
    if (await manager.page.locator('select[aria-label="Which fixture"]').count()) {
      await manager.page.selectOption('select[aria-label="Which fixture"]', M).catch(() => {});
      await afterReads(manager.page, 800);
    }
    // The side's boys with no answer: the kit leaves the last of the 330's 1XI, and the seed's own Westville 1XI boys have none.
    const waiting = await q(`select p.id, p.id::text like 'de300000-0000-4000-8000-%' as kit from player p where p.school_id = $1 and p.team_code = '1XI'
                               and not exists (select 1 from match_availability a where a.match_id = $2 and a.player_id = p.id) order by kit desc`, [WES, M]);
    const N = waiting.length;
    ok(`"Chase ${N}": the ${N} who have not answered ("${await inner(manager.page, "squad-lead-action")}")`,
      N > 0 && await until(async () => (await inner(manager.page, "squad-lead-action")) === `Chase ${N}`), await inner(manager.page, "squad-lead"));
    await tid(manager.page, "squad-lead-action").click({ timeout: 4000 });
    const last = waiting[0];
    await tid(manager.page, `availability-set-${last.id}-unavailable`).click({ timeout: 6000 });
    ok("he answers for the kit's last boy: Saved", await until(async () => (await inner(manager.page, `availability-saved-${last.id}`)) === "Saved"));
    ok(`...and the lead counts one fewer`, await until(async () => (await inner(manager.page, "squad-lead-action")) === (N > 1 ? `Chase ${N - 1}` : "")
      || (N === 1 && !/^Chase/.test(await inner(manager.page, "squad-lead-action")))), await inner(manager.page, "squad-lead"));
  });
  await close(manager);
  await act("the coach picks the side", coach, async () => {
    await openMatch(coach);
    if (!(await seen(coach.page, "pick-side-open", 5000))) await tid(coach.page, "mc-tab-coach").first().click({ timeout: 4000 }).catch(() => {});
    await tid(coach.page, "pick-side-open").click({ timeout: 8000 });
    ok("Pick the side opens with the eleven", await until(async () => (await coach.page.locator('[data-testid="pick-side"] li[data-picked="xi"]').count()) === 11));
    await tid(coach.page, `pick-open-${B1.id}`).click({ timeout: 4000 }); await tid(coach.page, "move-down").click({ timeout: 4000 });
    await tid(coach.page, "pick-side-save").click({ timeout: 4000 });
    ok("Save the team sheet: it closes", await until(async () => (await tid(coach.page, "pick-side").count()) === 0));
    ok("the sheet holds number 1's boy at 2 and number 2's at 1", await until(async () => {
      const s = await xi("home");
      return s.find((r) => r.id === B1.id)?.no === 2 && s.find((r) => r.id === B2.id)?.no === 1;
    }, 8000), JSON.stringify((await xi("home")).slice(0, 2)));
  });
  // Kearsney's coach: the fixture from the away end, and no Westville boy on it. (His Coach tab's "The side" says no
  // sheet is published although the kit named his eleven: the readiness read draws the host's boys only,
  // services/api/read/read-api.mjs `readiness`. Reported, not asserted.)
  const coachK = await person(em("coach.kea.1xi"), { size: LAPTOP });
  await act("Kearsney's coach", coachK, async () => {
    await go(coachK, "squad");
    if (await tid(coachK.page, "squad-team-1XI").count()) await tid(coachK.page, "squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
    const missing = await until(async () => { const t = await text(coachK.page); const m = AWAY.filter((b) => !t.includes(b.name)); return m.length ? null : []; });
    const page = await text(coachK.page);
    ok("coach.kea.1xi: his own eleven, by name, on his Team page", !!missing, `missing: ${AWAY.filter((b) => !page.includes(b.name)).map((b) => b.name).join(", ")}`);
    ok("...and no Westville boy among them", !/WES Boy \d{3}/.test(await text(coachK.page)));
    await openMatch(coachK);
    ok("the fixture's page, from the away end", /Kearsney College 1XI/.test(await inner(coachK.page, "mc-title")), await inner(coachK.page, "mc-title"));
    ok("...and no Westville boy on it", !/WES Boy \d{3}/.test(await text(coachK.page)));
  });
  await close(coachK);

  // ══ 4, 5 · Captain and players (row 9) ═════════════════════════════════
  group("4, 5 · The captain: his card, his answer, the coach's order, the Captain section");
  cap = await person(em("pupil.wes.1xi"));
  await act("the captain's card", cap, async () => {
    ok("pupil.wes.1xi signs in (his parent opened his page)", cap.inside);
    ok("his captain card on Home", await seen(cap.page, "captain-card"), squash(await text(cap.page)).slice(0, 200));
  });
  await act("the captain's fixture", cap, async () => {
    await go(cap, "mymatches");
    const row = tid(cap.page, `fixture-row-${M}`);
    if (!(await until(() => row.count()))) throw new Error("the fixture is not in his Matches");
    await row.first().click({ timeout: 6000 });
    await seen(cap.page, "fixture-detail");
    ok(`his answer: Available ("${(await inner(cap.page, "fixture-availability")).slice(0, 80)}")`, /Available/.test(await inner(cap.page, "fixture-availability")));
    ok(`the coach's order reaches him: batting 2 ("${await inner(cap.page, "teamsheet-line")}")`,
      await until(async () => /batting 2\b/.test(await inner(cap.page, "teamsheet-line"))), await inner(cap.page, "teamsheet-line"));
    ok("the Captain section, before the start", await seen(cap.page, "captain-section", 10000));
  });

  // ══ 6 · Parents (rows 10, 11, 12) ══════════════════════════════════════
  group("6 · Parents: her son's lifts, the coach's order on her sheet, her own child only; Kearsney's end; the office verifies a link");
  parent = await person(PARENT);
  await act("the parent's Home and Matches", parent, async () => {
    ok("parent.001: her son's lift there and lift home on Home",
      await until(() => tid(parent.page, `lift-day-family-${offers.out}`).count()) && await tid(parent.page, `lift-day-family-${offers.back}`).count() > 0);
    await go(parent, "fixtures");
    const row = tid(parent.page, `fixture-row-${M}`);
    if (!(await until(() => row.count()))) throw new Error("the fixture is not in her Matches");
    await row.first().click({ timeout: 6000 });
    await seen(parent.page, "fixture-detail");
    ok(`the coach's order on her sheet: "${await inner(parent.page, "teamsheet-line")}"`,
      await until(async () => /named, batting 2\b/.test(await inner(parent.page, "teamsheet-line"))), await inner(parent.page, "teamsheet-line"));
    const sheet = await until(async () => { const t = await inner(parent.page, "fixture-teamsheet"); return t.includes(`${B1.name} (c)`) ? t : null; });
    ok("...the side's sheet marks her son the captain, and names no Kearsney boy", !!sheet && !/KEA Boy/.test(sheet), sheet ?? await inner(parent.page, "fixture-teamsheet"));
    const players = await apiAs(PARENT, "/api/read/players");
    ok("she reads her own child and nobody else's (the players read)", players.status === 200 && players.body?.rows?.length === 1 && players.body.rows[0].id === B1.id,
      JSON.stringify(players.body?.rows?.map((r) => r.id)));
  });
  /** (16) A parent's lift notice: "See the fixture" opens the fixture before the start, the match once live. */
  const noticeLink = async (when, want) => act(`the notice's link ${when}`, parent, async () => {
    await go(parent, "notices");
    const row = parent.page.locator('[data-testid="notice-row"], [data-testid="notice"]', { hasText: /A seat on a lift is confirmed/ }).first();
    if (!(await until(() => row.count()))) throw new Error('no notice "A seat on a lift is confirmed"');
    await row.locator('[data-testid="notice-open"]').first().click({ timeout: 6000 }).catch(() => {});
    const link = row.locator('[data-testid="notice-subject"]');
    if (!(await until(() => link.count(), 6000))) throw new Error("no link on the opened notice");
    await link.first().click({ timeout: 6000 });
    const landed = parent.page.locator(`[data-testid="${want}"][data-match="${M}"]`);
    ok(`"See the fixture", ${when}, opens ${want === "match-view" ? "the match" : "the fixture"}`, await until(() => landed.count()), squash(await text(parent.page)).slice(0, 200));
  });
  await noticeLink("before the start", "fixture-detail");
  const parentK = await person(KEA_PARENT);
  await act("Kearsney's parent", parentK, async () => {
    await go(parentK, "fixtures");
    const row = tid(parentK.page, `fixture-row-${M}`);
    if (!(await until(() => row.count()))) throw new Error("the fixture is not in his Matches");
    await row.first().click({ timeout: 6000 });
    await seen(parentK.page, "fixture-detail");
    ok(`parent.166: his son named at Kearsney's end ("${await inner(parentK.page, "teamsheet-line")}")`,
      await until(async () => /named, batting 1\b/.test(await inner(parentK.page, "teamsheet-line"))), await inner(parentK.page, "teamsheet-line"));
    ok(`...the side's sheet names his son (${K1.name})`, await until(async () => (await inner(parentK.page, "fixture-teamsheet")).includes(K1.name)),
      await inner(parentK.page, "fixture-teamsheet"));
    ok("...and no Westville boy on his page", !/WES Boy \d{3}/.test(await text(parentK.page)), (/WES Boy \d{3}/.exec(await text(parentK.page)) ?? [""])[0]);
    const players = await apiAs(KEA_PARENT, "/api/read/players");
    ok("...nor in his players read: his son alone", players.body?.rows?.length === 1 && players.body.rows[0].id === K1.id, JSON.stringify(players.body?.rows?.map((r) => r.id)));
  });
  await close(parentK);
  // Two people for every parent (db/216): the office made this link, so the office is told who checks it, and the principal does.
  const checksLink = async (/** @type {any} */ who) => {
    await go(who, "squad");
    if (await tid(who.page, "squad-team-1XI").count()) await tid(who.page, "squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
    await tid(who.page, `squad-open-${B14.id}`).click({ timeout: 8000 });
    await boyAction(who.page, "edit-profile").click({ timeout: 8000 });
    if (!(await seen(who.page, "guardian-links-pick"))) throw new Error("no Guardian links on his Edit Profile");
    await tid(who.page, "guardian-links-pick").selectOption(P3);
    await tid(who.page, "guardian-links-verify").click({ timeout: 4000 });
    await tid(who.page, "guardian-links-yes").click({ timeout: 4000 });
  };
  const office = await person(em("registrar.wes"), { size: LAPTOP });
  await act("the office's own link", office, async () => {
    await checksLink(office);
    ok("registrar.wes, who made the link: told somebody else checks it, and nothing changed",
      await until(async () => /somebody else checks it: the principal/.test(await inner(office.page, "guardian-links"))) && (await linkOf())?.v === "pending",
      `${await inner(office.page, "guardian-links")} · ${JSON.stringify(await linkOf())}`);
  });
  await close(office);
  const head = await person(em("principal.wes"), { size: LAPTOP });
  await act("the principal verifies the link", head, async () => {
    await checksLink(head);
    ok("principal.wes: Verify the link, Yes, verify: verified, by them", await until(async () => (await linkOf())?.v === "verified") && (await linkOf())?.by === em("principal.wes"),
      `${await inner(head.page, "guardian-links")} · ${JSON.stringify(await linkOf())}`);
  });
  await close(head);
  const p3 = await person(em("parent.003"));
  await act("the verified parent sees her second son", p3, async () => {
    if (!(await until(async () => (await text(p3.page)).includes(B14.name), 8000))) await go(p3, "children").catch(() => {});
    ok(`parent.003: her second son, ${B14.name}, now hers to see`, await until(async () => (await text(p3.page)).includes(B14.name)), squash(await text(p3.page)).slice(0, 300));
  });
  await close(p3);

  // ══ 7 · Transport, before play (rows 13, 17) ═══════════════════════════
  group("7 · Transport: the driving parent's lifts; the minibus driver's trip");
  driver = await person(DRIVER_PARENT);
  await act("the driving parent", driver, async () => {
    ok("parent.002: her lift there and lift home on Home",
      await until(() => tid(driver.page, `lift-day-driver-${offers.out}`).count()) && await tid(driver.page, `lift-day-driver-${offers.back}`).count() > 0);
  });
  const bus = await person(em("driver.wes"));
  await act("the minibus driver", bus, async () => {
    ok("driver.wes: the trip under Today on his day screen",
      await until(() => bus.page.locator(`[data-testid="driver-trip"][data-trip-id="${trip.id}"]`).count()), squash(await text(bus.page)).slice(0, 200));
  });
  await close(bus);

  // ══ 8 · Pre-match (rows 18, 19, 20; Ready for the day) ═════════════════
  group("8 · Pre-match: the umpire named; Ready for the day; Enter scoring and the toss; Keep the check book");
  umpire = await person(em("official.wes"), { size: LAPTOP });
  await act("the umpire's duty", umpire, async () => {
    await openMatch(umpire);
    ok("official.wes: named as umpire on the match page", /WES Umpire \(demo\)/.test(await text(umpire.page)));
  });
  await act("Ready for the day", dosW, async () => {
    await go(dosW, "matches");
    await openDetails(dosW.page, M);                          // the fixture's Match details tab (tools/walk-tabs.mjs)
    if (!(await seen(dosW.page, "mi-readiness"))) throw new Error("no Ready for the day in Match details");
    const chips = await until(async () => {
      const v = await dosW.page.$$eval('[data-testid^="mi-ready-"][data-on]', (els) => els.map((e) => [e.getAttribute("data-testid").slice(9), e.getAttribute("data-on")]));
      return v.length >= 4 && v.every(([, on]) => on === "true") ? v : null;
    });
    ok(`dos.wes: Ready for the day, every chip on record (${await inner(dosW.page, "mi-readiness")})`, !!chips, await inner(dosW.page, "mi-readiness"));
  });
  scorer = await person(em("scorer1.wes"));
  // A pad opens 30 minutes before its match, by the server's clock (db/253). From 23:33 to 00:30 the fixture is at
  // 01:00, which is longer off: the director brings it to 20 minutes from now, on its own day still, each driver
  // says the lift is still offered and each parent agrees again, as the app asks of them (db/70).
  if (START > (await nowMs()) + 29 * MIN) {
    const near = new Date(Math.max((await nowMs()) + 20 * MIN, dayStart(START) + 6 * MIN)).toISOString();
    const r = await apiAs(em("dos.wes"), `/api/fixtures/${M}`, { startsAt: near });
    const said = [];
    for (const o of await q(`select o.id, o.version, u.email from lift_offer o join app_user u on u.id = o.driver_id where o.match_id = $1 and o.state in ('open','closed')`, [M]))
      said.push((await apiAs(o.email, `/api/lifts/${o.id}/reaffirm`, { version: o.version })).status);
    for (const x of await q(`select s.id, u.email from lift_seat s join lift_offer o on o.id = s.offer_id join role_assignment g on g.id = s.guardian_assignment_id join app_user u on u.id = g.person_id
                              where o.match_id = $1 and s.state = 'confirmed'`, [M]))
      said.push((await apiAs(x.email, `/api/lift-seats/${x.id}/reconfirm`, {})).status);
    ok(`dos.wes: near midnight, the match brought to ${saClock(Date.parse(near))}, each driver still offers the lift and each parent still agrees`, r.status === 200 && said.every((x) => x === 200), JSON.stringify([r, said]));
  }
  await act("Enter scoring and the toss", scorer, async () => {
    await openMatch(scorer);
    if (!(await seen(scorer.page, "mc-enter-scoring"))) throw new Error("no Enter scoring on his match page");
    await tid(scorer.page, "mc-enter-scoring").first().click({ timeout: 8000 });
    ok("scorer1.wes: the pad asks the toss", await seen(scorer.page, "toss-sheet"));
    ok("...called, the openers and the bowler named: the keys are free", await padReady(scorer.page));
    ok("...the toss is on the server", (await q(`select 1 from match_toss where match_id = $1`, [M])).length === 1);
  });
  const checker = LATE ? null : await person(em("scorer1.kea"));
  if (LATE) console.log("  · Keep the check book: skipped, a late run (the server's day is not the fixture's; db/183 check_book_may)");
  else await act("Keep the check book", checker, async () => {
    await openMatch(checker);
    if (!(await seen(checker.page, "mc-keep-check-book"))) throw new Error("no Keep the check book on his match page");
    ok("scorer1.kea: Keep the check book, and not Enter scoring", (await tid(checker.page, "mc-enter-scoring").count()) === 0);
    await tid(checker.page, "mc-keep-check-book").click({ timeout: 4000 });
    const kea = await userId(em("scorer1.kea"));
    ok("...the check book is open, kept by him", await until(async () => (await q(`select 1 from match_check_book where match_id = $1 and keeper_id = $2 and closed_at is null`, [M, kea])).length === 1));
    // His pad opens its own book (its innings_start) at once; waited for here, so the book is there, and empty, for step 12.
    ok("...his pad's first entry is held in the check book, never the log", await until(async () =>
      (await q(`select 1 from ball_event_quarantine where match_id = $1 and kind = 'check' and scorer_user_id = $2`, [M, kea])).length > 0, 15000));
  });
  await close(checker);

  // ══ 9, 11 · The first innings; the spectator ═══════════════════════════
  group("9, 11 · The first innings: one over, eight runs; the public page follows it, naming nobody");
  pub = await stranger(`/live/${M}`);
  await act("the spectator before the first ball", pub, async () => {
    ok(`/live/${M.slice(0, 8)}…, signed out: the page (${pub.status})`, pub.status === 200 && await seen(pub.page, "public-match"));
  });
  await act("the first innings", scorer, async () => {
    await innings(scorer.page, 0, RUNS);
    ok("six balls on the server, and the fixture is live: nobody wrote it", legal(await balls(), 0) === 6 && (await q(`select status from match where id = $1`, [M]))[0].status === "live");
  });
  await act("the spectator follows the pen", pub, async () => {
    ok(`the public page says Live, 8/0 ("${await inner(pub.page, "mc-scores")}")`, await until(async () => /\b8\/0\b/.test(await inner(pub.page, "mc-scores"))), await inner(pub.page, "mc-scores"));
    // The Scorecard draws each batter's line: by position, not by name.
    await tid(pub.page, "mc-tab-scorecard").first().click({ timeout: 6000 });
    await until(async () => (await tid(pub.page, "mc-bat-row").count()) > 0);
    const n = await nameless(pub);
    ok(`...its Scorecard: ${n.said}, on the page or in what it received`, n.ok, n.said);
  });

  // ══ 10 · During play (rows 25, 26) ═════════════════════════════════════
  group("10 · During play: the Coach tab, the live row, the notice now opens the match; a concern raised and closed");
  await act("the coach's live board", coach, async () => {
    await openMatch(coach);                                   // Matches, then the fixture: a live match refreshes by itself
    if (!(await seen(coach.page, "mc-coach", 5000))) await tid(coach.page, "mc-tab-coach").first().click({ timeout: 4000 }).catch(() => {});
    ok(`coach.wes.1xi: the Coach tab, and the score in his header (${await inner(coach.page, "mc-scores")})`,
      await until(async () => (await tid(coach.page, "mc-coach").count()) > 0 && /\b8\/0\b/.test(await inner(coach.page, "mc-scores"))), await inner(coach.page, "match-view"));
  });
  await act("the parent's live row", parent, async () => {
    await go(parent, "children").catch(() => {});
    await go(parent, "fixtures");
    ok("parent.001: the fixture under Live now in her Matches", await until(() => tid(parent.page, `live-row-${M}`).count()));
  });
  await noticeLink("once live", "match-view");
  await act("a concern raised", parent, async () => {
    await go(parent, "safeguarding");
    await parent.page.locator('[data-testid="os-main"] button:not([disabled])', { hasText: /^Raise a concern$/ }).first().click({ timeout: 6000 });
    await seen(parent.page, "sg-form");
    await tid(parent.page, "sg-about-child").click();
    // The child list fills from her reads after the choice is made: wait for it (it was read at once, and found
    // empty on a slow runner, 18 Dec), then read it as it stands.
    const options = () => parent.page.$$eval("#sg-child option", (os) => os.map((o) => o.value).filter(Boolean)).catch(() => []);
    await until(async () => (await options()).length > 0);
    const pupils = await options();
    ok("the form offers her own son, and no other pupil", pupils.length === 1 && pupils[0] === B1.id, JSON.stringify(pupils));
    await tid(parent.page, "sg-nature-bullying").click();
    await tid(parent.page, "sg-certainty-suspicion").click();
    await tid(parent.page, "sg-how-told").click();
    await tid(parent.page, "sg-account").fill("A rehearsal: an invented example, raised to walk the route (the match-day walk).");
    await parent.page.locator("button:not([disabled])", { hasText: /^Send to the DSO$/ }).first().click({ timeout: 6000 });
    ok("parent.001: Send to the DSO, and a reference", await until(async () => /^SG-[0-9A-Z]{4}-\d{4}$/.test(await inner(parent.page, "sg-reference"))));
    parent.reference = await inner(parent.page, "sg-reference");
    await parent.page.locator("button:not([disabled])", { hasText: /^Done$/ }).first().click({ timeout: 4000 }).catch(() => {});
  });
  const dso = await person(em("dso.wes"), { size: LAPTOP });
  await act("the DSO closes it", dso, async () => {
    await go(dso, "safeguarding");
    const row = dso.page.locator(`[data-testid="sg-inbox-row"][data-reference="${parent.reference}"]`);
    ok("dso.wes: the concern in her Inbox", await until(() => row.count()));
    await row.first().click({ timeout: 6000 });
    await seen(dso.page, "sg-concern");
    await dso.page.locator("#sg-outcome").selectOption("no_action");
    await dso.page.locator('[data-testid="sg-concern"] label', { hasText: /^No$/ }).first().click({ timeout: 4000 });
    await dso.page.locator("button:not([disabled])", { hasText: /^Close the concern$/ }).first().click({ timeout: 6000 });
    ok("...Close the concern: closed", await until(async () => (await q(`select state from safeguarding_concern where reference = $1`, [parent.reference]))[0]?.state === "closed"),
      JSON.stringify(await q(`select state from safeguarding_concern where reference = $1`, [parent.reference])));
  });
  await close(dso);

  // ══ 9, 12 · The reply, and the result ══════════════════════════════════
  group("9, 12 · The reply: one over, six dots; Match Complete; the result confirmed and acknowledged");
  await act("the second innings", scorer, async () => {
    await afterReads(scorer.page, 400);
    await scorer.page.locator("button:not([disabled])", { hasText: /Start 2nd Innings/ }).first().click({ timeout: 6000 }).catch(() => {});
    await innings(scorer.page, 1, [0, 0, 0, 0, 0, 0]);
    ok("Match Complete: the scorer's part is done", await until(async () => (await inner(scorer.page, "pad-done-lead")) === "Your part is done."), squash(await text(scorer.page)).slice(0, 300));
    ok("...everything sent, the pen put down", await until(async () => (await tid(scorer.page, "pad-finish-panel").first().getAttribute("data-released").catch(() => null)) === "true"));
  });
  // The scripts give the umpire "Confirm result" and "Confirmed. The match is finished." (row 29). That is the
  // coach's (fulltime.jsx ConfirmResultPanel: the home side's coach, director of sport or sports administrator);
  // the umpire's is the official result's confirm after it (db/182), which the director then acknowledges.
  await act("the coach confirms the result", coach, async () => {
    await openMatch(coach);
    if (!(await seen(coach.page, "mc-finish"))) throw new Error(`no Confirm the result: ${await inner(coach.page, "match-view")}`);
    await tid(coach.page, "mc-finish").first().click({ timeout: 6000 });
    ok(`coach.wes.1xi: Confirm the result ("${await inner(coach.page, "mc-finish-said")}")`,
      await until(async () => (await inner(coach.page, "mc-finish-said")) === "Confirmed. The match is finished.", 30000), await inner(coach.page, "mc-finish-said"));
    ok("the fixture is complete", await until(async () => (await q(`select status from match where id = $1`, [M]))[0].status === "complete", 8000));
  });
  await act("the umpire confirms the official result", umpire, async () => {
    await openMatch(umpire);
    // scorer1.kea opened a check book and scored no ball in it, so there is nothing to settle (db/205): the umpire is
    // asked for no decision on it. The settling of a book with balls is smoke-browser-check-book.mjs's to prove.
    if (LATE) console.log("  · the empty check book: skipped, a late run kept none");
    else ok("the check book with no ball asks official.wes to settle nothing", (await seen(umpire.page, "mc-official-confirm"))
      && (await tid(umpire.page, "mc-books-agree").count()) === 0, await inner(umpire.page, "mc-books-line"));
    if (!(await seen(umpire.page, "mc-official-confirm"))) throw new Error(`no Confirm result: ${await inner(umpire.page, "mc-official")}`);
    await tid(umpire.page, "mc-official-confirm").first().click({ timeout: 4000 });
    await tid(umpire.page, "mc-official-confirm-go").first().click({ timeout: 4000 });
    ok("official.wes: Confirm result: confirmed and published", await until(async () => /Confirmed and published/.test(await inner(umpire.page, "mc-official-said"))), await inner(umpire.page, "mc-official"));
  });
  await act("the director acknowledges", dosW, async () => {
    await openMatch(dosW);
    if (!(await seen(dosW.page, "mc-official-acknowledge"))) throw new Error(`no Acknowledge: ${await inner(dosW.page, "mc-official")}`);
    await tid(dosW.page, "mc-official-acknowledge").first().click({ timeout: 4000 });
    await tid(dosW.page, "mc-official-acknowledge-go").first().click({ timeout: 4000 });
    ok("dos.wes: Acknowledge: the official result", await until(async () => /Acknowledged: the result is official/.test(await inner(dosW.page, "mc-official-said"))), await inner(dosW.page, "mc-official"));
  });

  // ══ 13 · Past results (rows 32, 33) ════════════════════════════════════
  group("13 · Past results: the coach's Complete filter; Played for the parent and the pupil");
  const said13 = {};
  await act("the coach's Complete filter", coach, async () => {
    await go(coach, "matches");
    await tid(coach.page, "mc-filter-complete").click({ timeout: 6000 });
    const card = tid(coach.page, `match-card-${M}`);
    ok("coach.wes.1xi: Matches, Complete: today's match is there", await until(() => card.count()));
    const states = await coach.page.$$eval('[data-testid^="match-card-"][data-state]', (els) => els.map((e) => e.getAttribute("data-state")));
    // "past": its day has gone by and nobody closed it (lib/matchDay.js).
    ok(`...and only finished matches are, and old ones nobody closed (${[...new Set(states)].join(", ")})`, states.includes("result") && states.every((v) => v === "result" || v === "past"), JSON.stringify(states));
    said13.coach = await inner(coach.page, `mc-card-status-${M}`);
  });
  await act("the parent's Played", parent, async () => {
    await go(parent, "children").catch(() => {});
    await go(parent, "fixtures");
    ok("parent.001: under Played", await until(() => tid(parent.page, `played-row-${M}`).count()));
    said13.parent = await inner(parent.page, `played-row-${M}`);
  });
  await act("the pupil's Played", cap, async () => {
    await go(cap, "myhome");
    await go(cap, "mymatches");
    ok("pupil.wes.1xi: under Played", await until(() => tid(cap.page, `played-row-${M}`).count()));
    said13.pupil = await inner(cap.page, `played-row-${M}`);
  });

  // ══ 14 · Stats (row 34) ════════════════════════════════════════════════
  group("14 · Stats: the analyst's phases, from today's twelve balls");
  const analyst = await person(em("analyst.wes"), { size: LAPTOP });
  await act("the analyst's figures", analyst, async () => {
    await go(analyst, "analytics");
    await tid(analyst.page, "analytics-view-phases").click({ timeout: 6000 });
    if (await until(() => tid(analyst.page, `phases-match-${M}`).count(), 10000)) await tid(analyst.page, `phases-match-${M}`).click({ timeout: 4000 });
    ok(`analyst.wes: both innings, folded from the twelve balls (${await inner(analyst.page, "source-line-phases")})`,
      await until(async () => (await tid(analyst.page, "phases-innings-2").count()) > 0 && /\b12 balls\b/.test(await inner(analyst.page, "source-line-phases"))),
      await inner(analyst.page, "phases"));
  });
  await close(analyst);

  // ══ 15 · Charts (row 35) ═══════════════════════════════════════════════
  group("15 · Charts: the manhattan signed in; the public Analytics, and no manhattan");
  await act("the signed-in manhattan", umpire, async () => {
    await tid(umpire.page, "mc-tab-analytics").first().click({ timeout: 8000 });
    ok("official.wes: Analytics draws the manhattan", await seen(umpire.page, "source-line-manhattan"));
  });
  await act("the public charts", pub, async () => {
    await pub.page.goto(`${BASE}/live/${M}/analytics`, { waitUntil: "domcontentloaded" });
    ok("the public Analytics: the side's run rate", await until(async () => /run rate/i.test(await text(pub.page))));
    ok("...and no manhattan, by design", (await tid(pub.page, "source-line-manhattan").count()) === 0 && !/manhattan/i.test(await text(pub.page)));
  });

  // ══ 16 · Deep links (row 36) ═══════════════════════════════════════════
  group("16 · Deep links: the public Share copies the link; the parent marks all read");
  // No system share sheet here, so Share copies the link (pageLinks.jsx): the clipboard is allowed and read back.
  const sharer = await stranger(`/live/${M}`, `Object.defineProperty(navigator, "share", { configurable: true, value: undefined });`);
  await act("Share: Link copied", sharer, async () => {
    await sharer.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
    if (!(await seen(sharer.page, "mc-share"))) throw new Error("no Share on the public page");
    await tid(sharer.page, "mc-share").first().click({ timeout: 4000 });
    ok(`the spectator: Share says "Link copied"`, await until(async () => (await inner(sharer.page, "mc-share-said")) === "Link copied"), await inner(sharer.page, "mc-share-said"));
    const link = await sharer.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    ok(`...the page's own link (${link})`, link === `${BASE}/live/${M}`);
    const again = await stranger(new URL(link || `${BASE}/`).pathname);
    ok("...pasted in a new window, the same page", again.status === 200 && await seen(again.page, "public-match")
      && (await until(async () => (await inner(again.page, "mc-scores")) === (await inner(pub.page, "mc-scores")))));
    await close(again);
  });
  await close(sharer);
  await act("Mark all read", parent, async () => {
    await go(parent, "notices");
    if (!(await seen(parent.page, "family-notices-mark-all", 10000))) throw new Error("no Mark all read: nothing unread?");
    await tid(parent.page, "family-notices-mark-all").click({ timeout: 4000 });
    ok("parent.001: Mark all read: nothing left unread", await until(async () => (await tid(parent.page, "family-notices-mark-all").count()) === 0));
    const allRead = async () => { const n = await apiAs(PARENT, "/api/read/notifications"); return n.status === 200 && (n.body?.rows ?? []).length > 0 && n.body.rows.every((r) => r.read === true); };
    ok("...on the server too", await until(allRead, 10000));
  });

  // ══ 7 · The lift home, after play (rows 15, 16 at the day's end) ═══════
  group("7 · The lift home: In the car, We have left, Handed over; the parent's Confirm collected");
  await act("the lift home", driver, async () => {
    const back = seats.filter((s) => s.leg === "back");
    const mine = back.find((s) => s.squad_no === 1);
    for (const s of back) {
      if (!(await until(() => tid(driver.page, `lift-board-${s.id}`).count(), 10000))) throw new Error(`no In the car for seat ${s.squad_no}`);
      await tid(driver.page, `lift-board-${s.id}`).click({ timeout: 6000 });
      await afterReads(driver.page, 600);
    }
    if (!(await until(() => tid(driver.page, `lift-left-${offers.back}`).count(), 10000))) throw new Error("no We have left");
    await tid(driver.page, `lift-left-${offers.back}`).click({ timeout: 6000 });
    await afterReads(driver.page, 600);
    if (!(await until(() => tid(driver.page, `lift-handover-${mine.id}`).count(), 10000))) throw new Error("no Handed over for number 1");
    await tid(driver.page, `lift-handover-${mine.id}`).click({ timeout: 6000 });
    ok("parent.002: In the car, We have left, Handed over", await until(async () => (await q(`select handover_kind from lift_seat where id = $1`, [mine.id]))[0]?.handover_kind != null));
    await go(parent, "fixtures");
    await go(parent, "children");
    if (!(await until(() => tid(parent.page, `lift-collected-${mine.id}`).count()))) throw new Error('no "Confirm collected" on her Home');
    await tid(parent.page, `lift-collected-${mine.id}`).click({ timeout: 6000 });
    ok(`parent.001: Confirm collected ("${await inner(parent.page, `lift-day-marks-${mine.id}`)}")`,
      await until(async () => (await q(`select acknowledged_at is not null ack from lift_seat where id = $1`, [mine.id]))[0]?.ack === true));
  });

  // ══ END · One result, everywhere ═══════════════════════════════════════
  group("END · The public page and every role's view say the same result; every step ready");
  const [{ r: official }] = await q(`select count(*)::int r from match_result_confirmation where match_id = $1 and acknowledged_by is not null
                                       and lapsed_at is null and withdrawn_at is null`, [M]);
  await act("one result", pub, async () => {
    await pub.page.goto(`${BASE}/live/${M}`, { waitUntil: "domcontentloaded" });
    const said = await until(async () => { const t = await inner(pub.page, "mc-result"); return /won by 8 runs/.test(t) ? t : null; });
    ok(`the public page: "${said ?? await inner(pub.page, "mc-result")}", ${await inner(pub.page, "mc-status")}`, !!said && /^result$/i.test(await inner(pub.page, "mc-status"))
      && !/provisional/i.test(said), await inner(pub.page, "public-official"));
    ok("...the result acknowledged, on record", official === 1);
    await tid(pub.page, "mc-tab-scorecard").first().click({ timeout: 6000 });
    await until(async () => (await tid(pub.page, "mc-bat-row").count()) > 0);
    const n = await nameless(pub);
    ok("...and still no boy's name", n.ok, n.said);
    const views = { coach: said13.coach, parent: said13.parent, pupil: said13.pupil };
    await openMatch(umpire);
    views.umpire = await inner(umpire.page, "mc-result");
    views.director = (await openMatch(dosW), await inner(dosW.page, "mc-result"));
    const wrong = Object.entries(views).filter(([, v]) => !/won by 8 runs/.test(v ?? ""));
    ok(`...and every role's view says the same: ${Object.keys(views).join(", ")}`, wrong.length === 0, JSON.stringify(wrong));
  });
  const after = await readiness();
  ok("matchday-check, at the end: all sixteen steps ready", after.length === 16 && after.every((r) => r.ready === "ready"),
    after.filter((r) => r.ready !== "ready").map((r) => `${r.step}: ${r["why not"]}`).join(" | "));
  const errs = opened.flatMap((p) => p.errors.map((e) => `${p.email}: ${e}`));
  ok("no page error in any browser", errs.length === 0, errs.slice(0, 4).join(" | "));
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", e?.stack ?? e);
} finally {
  for (const p of opened) await close(p);
  await browser?.close().catch(() => {});
  api.kill();
  await owner.end().catch(() => {});
  rmSync(tmp, { recursive: true, force: true });
}
if (fail && apiErr.length) console.log("\nAPI stderr (tail):\n" + apiErr.join("").slice(-1200));
console.log(`\n${"─".repeat(60)}\nMATCH DAY, END TO END: ${pass} passed, ${fail} failed · fixture ${M}`);
process.exit(fail ? 1 : 0);
