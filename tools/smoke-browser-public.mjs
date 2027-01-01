#!/usr/bin/env node
/**
 * The public match page, signed out, in a browser (SCRBRD-083 phase 1).
 *
 * The API serves everything from one origin, as a single-container
 * deployment does (SERVE_CLIENT=apps/web/dist): the /live and /scorecard
 * shells, the /public-app.js bundle, and /api/public/*. Nobody signs in; the
 * browser holds no token and sends none.
 *
 *   1. The live page and the scorecard render the fixture from the redacted
 *      log, with the shared tabs: the board, the scorecard, the commentary,
 *      the partnerships, the team's sectors, the details.
 *   2. Names follow the rule: "D Erasmus" and "L Botha" (consented, their
 *      side published); every other Hilton boy "Batter" (a never-public mark,
 *      nothing recorded, names off for his age group); Westville's boys
 *      positions until Westville publishes; the typed fielder never named.
 *      No full name, no first name, no date, no "hurt", anywhere in the DOM.
 *   3. `noindex`: the robots meta in the page, X-Robots-Tag on the response.
 *   4. The office withdraws a consent, and a reload well inside the cache's
 *      60 seconds shows the position.
 *   5. An unpublished fixture's page is the same 404 as a missing one's.
 *   6. The rate limit answers 429.
 *   7. The page asks for nothing but /api/public/ and its own bundle, with no
 *      Authorization header; no console errors.
 *   8. The shot and where it went (SCRBRD-139, db/78): the Commentary tab
 *      reads "The bowler to D Erasmus, driven through cover for four"; an
 *      unconsented boy's placed ball names the place and not him; and no
 *      response the page received carried a coordinate.
 *  10. EXPERIENCE_PASS Slice 2: Share hands the system sheet the page's own
 *      link, the sides and the status sentence, and no child's name, as the
 *      link's preview (the shell's og tags) names none (Q18); a Ground display
 *      link where the home side has published, none where only the away side
 *      has (Q19, SCRBRD-133 D2); and no scorecard figure opens one boy's
 *      balls (Q9: signed in only).
 *  11. SCRBRD-133 §5.2 row 13 (review S3): a chase won while the page is
 *      open gives the result its card, the result's words and nobody's name.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-public.mjs
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import pg from "pg";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { buildPublicFixture, EXPECTED, HIL, KEARSNEY, PEOPLE, TYPED_FIELDER } from "./fixture-public.mjs";
import { buildDayFixture, writeEvents } from "./fixture-matchcentre.mjs";
import { ball, batters, bowler, inningsStart, BALL_TYPE } from "@scrbrd/scoring";
import { RATE } from "../services/api/public/public-api.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { sqlAgo } from "./walk-fixture.mjs";

const PORT = port(8848);
const BASE = `http://127.0.0.1:${PORT}`;
const MISSING = "77777777-0000-0000-0000-0000000fffff";
const DEBUG = !!process.env.BROWSER_PUBLIC_DEBUG;
/** PUBLIC_SHOTS=<dir> saves the live page and the scorecard as drawn. */
const SHOTS = process.env.PUBLIC_SHOTS || null;

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", SESSION_SECRET: "browser-public-secret",
         PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "browser-public-pseudonyms-0123456789abcdef", PUBLIC_TRUST_PROXY_HOPS: "1",
         SERVE_CLIENT: "apps/web/dist" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));
api.stdout.on("data", (d) => { if (DEBUG) process.stdout.write(d); });

const owner = new pg.Pool({ connectionString: ownerUrl() });
const app = new pg.Pool({ connectionString: appUrl() });
const q = async (/** @type {string} */ t, /** @type {any[]} */ p = []) => (await owner.query(t, p)).rows;
async function as(/** @type {string} */ user, /** @type {string} */ text, /** @type {any[]} */ params = []) {
  const c = await app.connect();
  try {
    await c.query("BEGIN");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.device_id', 'browser-public', true)", [user]);
    const r = (await c.query(text, params)).rows;
    await c.query("COMMIT");
    return r;
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
}
const userId = async (/** @type {string} */ email) => (await q(`select id from app_user where email = $1`, [email]))[0].id;

const browser = await chromium.launch({ ...launchOptions() });
let ipN = 0;
/** A fresh visitor: a context of its own, from an address of its own, signed out. */
async function visit(/** @type {string} */ path, { width = 1280, init = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": `10.84.0.${++ipN}` } });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  if (init) await page.addInitScript(init);
  const errors = [];
  const requests = [];
  /** Every /api/public/ body the page received (SCRBRD-139: no coordinate in any). */
  const bodies = /** @type {Promise<{url: string, body: string}>[]} */ ([]);
  page.on("response", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/public/")) bodies.push(r.text().then((body) => ({ url: r.url(), body }), () => ({ url: r.url(), body: "" })));
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  page.on("request", (r) => requests.push({ url: r.url(), auth: r.headers().authorization ?? null }));
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, res, errors, requests, bodies };
}
/**
 * The placement keys no public answer may carry (PUBLIC_DATA L7 as amended):
 * what the pad records of where a ball went, and db/78's `place`.
 */
const COORDINATES = ["theta", "radius", "seg", "zone", "place", "placement", "placementSource", "placementNull", "closePosition",
  "captureProfile", "contact", "trajectory", "bowlerApproach"];
/** Every key anywhere in a JSON value. @param {unknown} v @returns {string[]} */
const keysIn = (v) => (Array.isArray(v) ? v.flatMap(keysIn)
  : v != null && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keysIn(x)]) : []);
/** @param {string} body */
const coordinatesIn = (body) => { try { return [...new Set(keysIn(JSON.parse(body)).filter((k) => COORDINATES.includes(k)))]; } catch { return []; } };
const tid = (/** @type {any} */ page, /** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
const tab = async (/** @type {any} */ page, /** @type {string} */ id) => { await tid(page, `mc-tab-${id}`).click({ timeout: 4000 }); await page.waitForTimeout(400); };
const text = (/** @type {any} */ page) => page.$eval("body", (/** @type {any} */ el) => el.innerText);

/** Every word the page must not show, whichever tab is open. */
const NEVER = ["Daniel", "Liam", "Pieter", "Markham", "Sipho", "Ndaba", "Thabo", "Nkosi", "Musa", "Zulu", "Warren", "Guest",
  "Gareth", "Oakes", "Henry", "Bramwell", "Twelfth", "Mansfield", "hurt", "injur", "unavail", "suspend", "Ruan"];
const leaks = (/** @type {string} */ s, /** @type {string[]} */ also = [], asText = true) => [...NEVER, ...also].filter((w) => s.includes(w))
  .concat(/\b(19|20)\d\d-\d\d-\d\d\b/.test(s) ? ["a date"] : [])
  // A pseudonym is an id, never a name: the page must not show one as text
  // (a scorecard line once did, "c d20bf7b8e52a b Bowler", before foldable()
  // learned the fielder).
  .concat(asText && /\b[0-9a-f]{12}\b/.test(s) ? [`a pseudonym shown as text (${s.match(/\b[0-9a-f]{12}\b/)?.[0]})`] : []);

try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const fx = await buildPublicFixture(q);
  const { pub, pub2, ids } = fx;
  const SARAH = await userId("sarah@example.invalid");
  const REGISTRAR = await userId("registrar@example.invalid");
  for (const key of Object.keys(fx.guardians)) await as(fx.guardians[key], `select * from public_name_consent_set($1, true, 'public-names-2026-09')`, [ids[key]]);
  await as(SARAH, `select * from player_never_public_set($1, 'a protection order')`, [ids.markham]);
  const [{ grp }] = await q(`select birth_age_group(born) as grp from player where id = $1`, [ids.nkosi]);
  await as(SARAH, `select * from public_names_off_set($1, $2, true)`, [HIL, grp]);
  await as(SARAH, `select * from fixture_publish($1, 'home', true)`, [pub]);
  await as(SARAH, `select * from fixture_publish($1, 'home', true)`, [pub2]);

  group("1–3. The live page, signed out");
  const v = await visit(`/live/${pub}`);
  ok("the shell answers 200 with X-Robots-Tag: noindex, nofollow", v.res?.status() === 200 && /noindex/.test(v.res?.headers()["x-robots-tag"] ?? ""),
     `${v.res?.status()} ${v.res?.headers()["x-robots-tag"]}`);
  ok("the page carries the robots meta", /noindex/.test(await v.page.$eval('meta[name="robots"]', (/** @type {any} */ m) => m.content).catch(() => "")));
  await v.page.waitForSelector('[data-testid="public-match"]', { timeout: 10000 }).catch(() => {});
  ok("the match renders", await tid(v.page, "public-match").count() === 1, (await text(v.page)).slice(0, 300));
  const title = await tid(v.page, "mc-title").innerText().catch(() => "");
  ok("both sides are named in full", /Hilton College 1XI/.test(title) && /Westville Boys' High 1XI/.test(title), title);
  ok("it says Live", (await tid(v.page, "mc-status").textContent().catch(() => "")) === "Live");
  ok("the board is drawn", await tid(v.page, "mc-board").count() === 1);
  const region = await tid(v.page, "public-announcer").evaluate((e) => ({ role: e.getAttribute("role"), live: e.getAttribute("aria-live"),
    atomic: e.getAttribute("aria-atomic"), text: e.textContent, hidden: getComputedStyle(e).position === "absolute" && e.getBoundingClientRect().width <= 1 })).catch(() => null);
  ok("a polite, atomic live region, visually hidden", region?.role === "status" && region.live === "polite" && region.atomic === "true" && region.hidden, JSON.stringify(region));
  ok("...and EMPTY on first load: the log as it stands is not read out", region?.text === "", JSON.stringify(region));
  ok("six tabs, in the Match Centre's order", (await v.page.locator('[role="tab"]').allInnerTexts()).join("|") === "Summary|Scorecard|Commentary|Partnerships|Analytics|Match details");
  let body = await text(v.page);
  ok("Summary: nothing the rule forbids", leaks(body).length === 0, leaks(body).join(","));
  if (SHOTS) await v.page.screenshot({ path: `${SHOTS}/public-live-summary.png`, fullPage: true });
  if (SHOTS) {
    // Redesign slice 14: the shell's pages at 390 and 1366, both themes (PUBLIC_SHOTS=<dir>).
    for (const width of [390, 1366]) for (const theme of ["floodlit", "daylight"]) {
      const shot = async (/** @type {string} */ name, /** @type {string} */ path, /** @type {(p: any) => Promise<void>} */ prep, /** @type {(p: any) => Promise<void>} */ settle) => {
        const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, extraHTTPHeaders: { "x-forwarded-for": `10.84.1.${++ipN}` } });
        const page = await ctx.newPage();
        await page.addInitScript((t) => { try { localStorage.setItem("scrbrd:theme", t); } catch { /* none */ } }, theme);
        await prep(page);
        await page.goto(`${BASE}${path}`, { waitUntil: "commit" });
        await settle(page);
        await page.screenshot({ path: `${SHOTS}/s14-${name}-${width}-${theme}.png`, fullPage: true });
        await ctx.close();
      };
      const none = async () => {};
      await shot("live", `/live/${pub}`, none, async (p) => { await p.waitForSelector('[data-testid="public-match"]', { timeout: 10000 }); await p.waitForTimeout(600); });
      await shot("missing", `/live/${MISSING}`, none, async (p) => { await p.waitForSelector('[data-testid="public-header"]', { timeout: 10000 }); await p.waitForTimeout(300); });
      await shot("loading", `/live/${pub}`, async (p) => { await p.route("**/api/public/matches/**", () => {}); },
        async (p) => { await p.waitForSelector('[data-testid="public-skeleton"]', { timeout: 10000 }); await p.waitForTimeout(300); });
      await shot("error", `/live/${pub}`, async (p) => { await p.route("**/api/public/matches/**", (r) => r.abort()); },
        async (p) => { await p.waitForSelector('[data-testid="public-error"]', { timeout: 10000 }); await p.waitForTimeout(300); });
      await shot("homewait", "/", async (p) => { await p.route("**/api/public/live", async (r) => { await new Promise((x) => setTimeout(x, 2500)); await r.continue(); }); },
        async (p) => { await p.waitForSelector('[data-testid="home-waiting"]', { timeout: 10000 }); await p.waitForTimeout(300); });
    }
  }

  group("2. Names by the rule, tab by tab");
  await tab(v.page, "scorecard");
  await tid(v.page, "mc-innings-0").click({ timeout: 3000 }).catch(() => {});
  await v.page.waitForTimeout(300);
  const rows = await v.page.locator('[data-testid="mc-bat-row"]').allInnerTexts();
  const names = rows.map((r) => r.split("\n")[0].replace("*", "").trim());
  ok("the scorecard names D Erasmus and L Botha", names.includes(EXPECTED.erasmus) && names.includes(EXPECTED.botha), names.join(" | "));
  ok("...and the marked, the unconsented and the U-age-group boy are each 'Batter'", names.filter((x) => x === "Batter").length === 3, names.join(" | "));
  ok("the retired boy reads 'retired, not out' — never 'hurt'", rows.some((r) => /retired, not out/.test(r)) && !rows.some((r) => /hurt/i.test(r)));
  const bowlers = await v.page.locator('[data-testid="mc-bowling"] [role="rowheader"]').allInnerTexts();
  ok("Westville's bowlers are 'Bowler' (Westville has not published)", bowlers.length === 2 && bowlers.every((b) => b === "Bowler"), bowlers.join(","));
  ok("nothing opens a player's row or profile", await v.page.locator('[data-testid="mc-bat-open"]').count() === 0);
  if (SHOTS) await v.page.screenshot({ path: `${SHOTS}/public-live-scorecard.png`, fullPage: true });
  body = await text(v.page);
  ok("Scorecard: no full name, no first name, no date, no reason", leaks(body).length === 0, leaks(body).join(","));
  // Redesign slice 24b: at 390 a public row opens to its folded figures (4s, 6s, SR; a bowler's M and Econ) and
  // nothing else: no run counts, wheel, commentary line, profile or passport. The page never scrolls sideways.
  {
    const nv = await visit(`/live/${pub}`, { width: 390 });
    await tab(nv.page, "scorecard");
    await tid(nv.page, "mc-innings-0").click({ timeout: 3000 }).catch(() => {});
    await nv.page.waitForTimeout(300);
    await tid(nv.page, "mc-bat-open").first().click({ timeout: 4000 }).catch(() => {});
    await nv.page.waitForTimeout(300);
    const row = tid(nv.page, "mc-player-row").first();
    const folded = await row.locator('[data-testid="mc-bat-folded"]').innerText().catch(() => "");
    ok("24b, public at 390: a batter's row opens to Fours, Sixes and Strike rate", /Fours/.test(folded) && /Sixes/.test(folded) && /Strike rate/.test(folded), folded);
    const extra = await row.evaluate((el) => ({
      counts: !!el.querySelector('[data-testid="mc-run-counts"]'), wheel: !!el.querySelector("svg"),
      line: !!el.querySelector('[data-testid="mc-dismissal-line"], [data-testid="mc-dismissal-link"]'),
      passport: !!el.querySelector('[data-testid="mc-passport-open"]'), profile: /Open profile/.test(el.textContent) })).catch(() => null);
    ok("24b, public at 390: ...and nothing else: no run counts, wheel, commentary line, profile or passport",
       !!extra && !extra.counts && !extra.wheel && !extra.line && !extra.passport && !extra.profile, JSON.stringify(extra));
    const bowled = tid(nv.page, "mc-bowl-row").first();
    const bw = await bowled.locator('[role="cell"]').allInnerTexts();
    ok("24b, public at 390: a bowler's five figures are in his row, and no passport",
       bw.length === 5 && await nv.page.locator('[data-testid="mc-bowling"] [data-testid="mc-passport-open"]').count() === 0, bw.join(" "));
    ok("...and no strip, share or list of scores that only a signed-in reader has",
       await nv.page.locator('[data-testid="mc-fow-place"], [data-testid="stand-share"], [data-testid*="top-scores"]').count() === 0);
    const over = await nv.page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
    ok("24b, public at 390: the page never scrolls sideways", over <= 0, `${over}px`);
    const nb = await text(nv.page);
    ok("24b, public at 390: still no name part beyond the rule", leaks(nb).length === 0, leaks(nb).join(","));
    await nv.ctx.close();
  }
  await tab(v.page, "commentary");
  const lines = await v.page.locator('[data-testid="mc-line"]').allInnerTexts();
  ok("Commentary: the generator's lines are there", lines.length > 5, String(lines.length));
  body = await text(v.page);
  ok("...naming D Erasmus, and nobody the rule does not name", /D Erasmus/.test(body) && leaks(body).length === 0, leaks(body).join(","));
  ok("...and never a pseudonym as a name", !/\b[0-9a-f]{12}\b/.test(body));
  // SCRBRD-139: the shot and where it went, named by the rule.
  ok("...naming the shot and where it went: \"The bowler to D Erasmus, driven through cover for four.\"",
     lines.some((t) => t.includes("The bowler to D Erasmus, driven through cover for four.")), lines.slice(-8).join(" | "));
  ok("...and an unconsented boy's placed two names the place, never him",
     lines.some((t) => /The bowler to the striker, to deep mid-wicket, (two runs|they come back for two)\./.test(t)), lines.join(" | ").slice(0, 600));
  await tab(v.page, "partnerships");
  body = await text(v.page);
  ok("Partnerships: pairs by label", await v.page.locator('[data-testid="mc-partnership"]').count() > 0 && leaks(body).length === 0, leaks(body).join(","));
  await tab(v.page, "analytics");
  await v.page.waitForSelector('[data-testid="mc-team-wheel"]', { timeout: 5000 }).catch(() => {});
  ok("Analytics: the side's sectors, not a batter's wheel", await tid(v.page, "mc-team-wheel").count() === 1 && await v.page.locator('[aria-label="Whose shots"]').count() === 0);
  await tab(v.page, "details");
  body = await text(v.page);
  ok("Match details: the ground and the toss, no official, no weather", /Gordon Sherwood Oval/.test(body) && /won the toss/.test(body) && !/Umpire|Scorer|Referee/.test(body));
  const html = await v.page.content();
  ok("the whole DOM, attributes and all, leaks nothing", leaks(html, [], false).length === 0, leaks(html, [], false).join(","));
  // Its own origin: the shell, the bundle and /api/public/ — and the app's
  // font sheet, as every SCRBRD page asks for (no credentials, no cookie).
  const allowed = (/** @type {string} */ u) => u.startsWith("https://fonts.googleapis.com/") || u.startsWith("https://fonts.gstatic.com/")
    || (u.startsWith(BASE) && /^\/(live|scorecard)\/|^\/public-app\.js$|^\/assets\/|^\/api\/public\//.test(new URL(u).pathname));
  ok("the page asked for nothing but its shell, its bundle and /api/public/", v.requests.every((r) => allowed(r.url)),
     v.requests.map((r) => r.url).filter((u) => !allowed(u)).join(" "));
  ok("...and sent no Authorization header, ever", v.requests.every((r) => r.auth == null));
  const got = await Promise.all(v.bodies);
  const carrying = got.map((b) => ({ url: b.url, keys: coordinatesIn(b.body) })).filter((b) => b.keys.length);
  ok(`no coordinate in any of the ${got.length} /api/public/ responses the page received`,
     got.length >= 3 && got.some((b) => /"area":"cover"/.test(b.body)) && carrying.length === 0,
     carrying.map((b) => `${b.url}: ${b.keys.join(",")}`).join(" | ") || `${got.length} bodies`);
  ok("no console errors", v.errors.length === 0, v.errors.join(" | "));
  await v.ctx.close();

  group("1. The scorecard, at phone width");
  const s = await visit(`/scorecard/${pub2}`, { width: 390 });
  await s.page.waitForSelector('[data-testid="public-match"]', { timeout: 10000 }).catch(() => {});
  ok("/scorecard/ opens on the Scorecard tab", await tid(s.page, "mc-panel-scorecard").count() === 1);
  ok("it says Result", (await tid(s.page, "mc-status").textContent().catch(() => "")) === "Result");
  const sRows = (await s.page.locator('[data-testid="mc-bat-row"]').allInnerTexts()).map((r) => r.split("\n")[0].replace("*", "").trim());
  ok("D Erasmus and L Botha by name against a side not on SCRBRD", sRows.includes(EXPECTED.erasmus) && sRows.includes(EXPECTED.botha), sRows.join("|"));
  const kBowl = await s.page.locator('[data-testid="mc-bowling"] [role="rowheader"]').allInnerTexts();
  ok("the typed opposition bowler is 'Bowler', never his typed name", kBowl.length === 1 && kBowl[0] === "Bowler", kBowl.join(","));
  ok("nothing wider than the phone", await s.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  body = await text(s.page);
  ok("the scorecard's text shows no pseudonym, no name, no date", leaks(body).length === 0, leaks(body).join(","));
  body = await s.page.content();
  ok("the scorecard's DOM leaks nothing", leaks(body, [], false).length === 0, leaks(body, [], false).join(","));
  const partsOf = async (/** @type {import("playwright").Page} */ pg) => { await tid(pg, "mc-part").first().waitFor({ timeout: 8000 }).catch(() => {}); return (await tid(pg, "mc-part").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim()); };
  const five = await partsOf(s.page);
  ok("under the card, the innings in its parts: the whole side's runs, wickets and rate", five.length >= 2 && /^\d+\/\d Opening overs 1–\d \d+\.\d\d an over$/.test(five[0]), five.join(" | "));
  await s.ctx.close();
  {
    // A day match, over: its sessions, and no name, no date and no time of day with them.
    const { day } = await buildDayFixture(q);
    await as(SARAH, `select * from fixture_publish($1, 'home', true)`, [day]);
    const d = await visit(`/scorecard/${day}`, { width: 390 });
    await d.page.waitForSelector('[data-testid="mc-innings-0"]', { timeout: 10000 }).catch(() => {});
    await tid(d.page, "mc-innings-0").click({ timeout: 3000 }).catch(() => {});
    const three = await partsOf(d.page), card = await tid(d.page, "mc-parts").innerText().catch(() => "");
    ok("a day match's innings, session by session", three.length === 3 && three.every((x, i) => x.includes(`Session ${i + 1} `)) && ["15 overs", "16 overs", "9 overs"].every((w, i) => three[i].includes(w)), three.join(" | "));
    ok("...with no name, no date and no time of day", leaks(card).length === 0 && !/\d\d:\d\d|Erasmus|Batter/.test(card), card.replace(/\s+/g, " "));
    ok("...nothing wider than the phone", await d.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await d.ctx.close();
  }

  group("4. A withdrawal reaches the page on a reload");
  {
    const t0 = Date.now();
    const [w] = await as(REGISTRAR, `select ok, reason from public_name_consent_set($1, false, 'public-names-2026-09', $2)`, [ids.erasmus, fx.guardians.erasmus]);
    ok("the office withdraws Daniel Erasmus's consent", w.ok === true, w.reason);
    const r = await visit(`/scorecard/${pub2}`);
    await r.page.waitForSelector('[data-testid="mc-bat-row"]', { timeout: 10000 }).catch(() => {});
    const after = (await r.page.locator('[data-testid="mc-bat-row"]').allInnerTexts()).map((x) => x.split("\n")[0].replace("*", "").trim());
    ok(`reloaded ${Date.now() - t0} ms later (the finished page's cache holds 60 s): he is 'Batter'`, !after.includes(EXPECTED.erasmus) && after[0] === "Batter", after.join("|"));
    ok("...and L Botha is still named", after.includes(EXPECTED.botha));
    await r.ctx.close();
  }

  group("4b. The 18 Nov names: \"R ••••••\" where the deployment switches it on; production keeps its positions");
  {
    // Kameel, 18 Nov 2026 (PUBLIC_DATA, after D4): a boy without public consent is his initial and six dots on every
    // public surface, never-public boys alike; production after counsel. server.mjs PUBLIC_NAME_INITIALS=on, in
    // development only. Two more servers on this database: the demo's (on) and production's (on, and refused).
    const DOTS = "\u2022".repeat(6);
    const boot = async (/** @type {number} */ at, /** @type {Record<string, string>} */ env) => {
      const child = spawn(process.execPath, ["services/api/server.mjs"], {
        env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(at), PUBLIC_PAGES: "on", PUBLIC_TRUST_PROXY_HOPS: "1", SERVE_CLIENT: "apps/web/dist",
               SESSION_SECRET: "browser-public-initials-session-0123456789abcdef", PUBLIC_PSEUDONYM_SECRET: "browser-public-initials-pseudonyms-0123456789abcdef", ...env },
        stdio: ["ignore", "pipe", "pipe"] });
      const said = /** @type {string[]} */ ([]);
      child.stderr.on("data", (d) => said.push(d.toString()));
      for (let i = 0; i < 80; i++) {
        try { const r = await fetch(`http://127.0.0.1:${at}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
        await new Promise((r) => setTimeout(r, 250));
      }
      return { child, said, base: `http://127.0.0.1:${at}` };
    };
    const people = async (/** @type {string} */ base) => (await (await fetch(`${base}/api/public/matches/${pub}/log`, { headers: { "x-forwarded-for": "10.85.0.1" } })).json()).people ?? {};
    const demo = await boot(PORT + 1, { NODE_ENV: "development", PUBLIC_NAME_INITIALS: "on" });
    const prod = await boot(PORT + 2, { NODE_ENV: "production", PUBLIC_NAME_INITIALS: "on" });
    try {
      const on = Object.values(await people(demo.base)).sort();
      ok("on (the demo): the public read sends the unconsented, the marked, the names-off and the withdrawn boy as an initial and six dots",
         JSON.stringify(on) === JSON.stringify(["D " + DOTS, "L Botha", "P " + DOTS, "S " + DOTS, "T " + DOTS].sort()), on.join(" | "));
      ok("...and no first name, surname or reason with them", leaks(JSON.stringify(on)).length === 0, leaks(JSON.stringify(on)).join(","));
      const off = Object.values(await people(BASE)).sort();
      ok("off (this walk's own server, as before): the read names L Botha alone; everyone else is a position", JSON.stringify(off) === JSON.stringify(["L Botha"]), off.join(" | "));
      const pr = Object.values(await people(prod.base)).sort();
      ok("production with PUBLIC_NAME_INITIALS=on: refused, the read is today's, name for name", JSON.stringify(pr) === JSON.stringify(off), pr.join(" | "));
      ok("...and it says so as it starts", prod.said.join("").includes("PUBLIC_NAME_INITIALS=on is ignored in production"), prod.said.join("").slice(0, 300));

      // The screen draws what it is sent.
      const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": "10.85.0.2" } });
      await offline(ctx);
      const page = await ctx.newPage();
      await page.goto(`${demo.base}/scorecard/${pub}`, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-testid="mc-bat-row"]', { timeout: 10000 }).catch(() => {});
      await tid(page, "mc-innings-0").click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(300);
      const shown = (await page.locator('[data-testid="mc-bat-row"]').allInnerTexts()).map((r) => r.split("\n")[0].replace("*", "").trim());
      ok("on: the scorecard shows the boys without consent as \"S ••••••\", never \"Batter\"",
         shown.includes("S " + DOTS) && shown.includes("P " + DOTS) && shown.includes(EXPECTED.botha) && !shown.includes("Batter"), shown.join(" | "));
      const bowl = await page.locator('[data-testid="mc-bowling"] [role="rowheader"]').allInnerTexts();
      ok("...Westville, unpublished, still 'Bowler': the dots are for a side whose school published", bowl.length === 2 && bowl.every((b) => b === "Bowler"), bowl.join(","));
      ok("...the note says how the rest are shown", (await tid(page, "public-note").getAttribute("data-names")) === "initials"
         && /by an initial/.test(await tid(page, "public-note").innerText()));
      const all = await text(page);
      ok("...and the page leaks no name part", leaks(all).length === 0, leaks(all).join(","));
      await page.goto(`${demo.base}/display/${pub}`, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-testid="display-bowler"]', { timeout: 10000 }).catch(() => {});
      // Westville bat now, and Westville has not published: its pair stay positions. Hilton bowl, and its bowler is
      // named or dotted, never "Bowler".
      const shownOn = await page.evaluate(() => ({
        bowler: document.querySelector('[data-testid="display-bowler"] .dv-name')?.textContent ?? null,
        pair: [...document.querySelectorAll('[data-testid="display-batter"] .dv-name')].map((n) => n.textContent),
        titles: [...document.querySelectorAll('[data-testid="display-title"]')].map((n) => n.textContent),
        batting: document.querySelector('[data-testid="display-title"] [data-batting="true"][data-end]')?.getAttribute("data-end") ?? null,
      }));
      ok("on: the ground display's bowler, a Hilton boy, is named or dotted, never 'Bowler'",
         shownOn.bowler === EXPECTED.botha || String(shownOn.bowler).endsWith(" " + DOTS), JSON.stringify(shownOn));
      ok("...the unpublished side's pair stay 'Batter'", shownOn.pair.length === 2 && shownOn.pair.every((n) => n === "Batter"), JSON.stringify(shownOn.pair));
      ok("...under one title naming both sides, the side batting marked", shownOn.titles.length === 1 && /Hilton College 1XI/.test(shownOn.titles[0])
         && /Westville Boys' High 1XI/.test(shownOn.titles[0]) && shownOn.batting === "away", JSON.stringify(shownOn));
      await page.goto(`${prod.base}/scorecard/${pub}`, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-testid="mc-bat-row"]', { timeout: 10000 }).catch(() => {});
      await tid(page, "mc-innings-0").click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(300);
      const prodRows = (await page.locator('[data-testid="mc-bat-row"]').allInnerTexts()).map((r) => r.split("\n")[0].replace("*", "").trim());
      ok("production: the scorecard's positions, as today, and no dot on the page", prodRows.filter((x) => x === "Batter").length === 4 && prodRows.includes(EXPECTED.botha)
         && !(await text(page)).includes(DOTS) && (await tid(page, "public-note").getAttribute("data-names")) === "positions", prodRows.join(" | "));
      await ctx.close();
    } finally {
      demo.child.kill();
      prod.child.kill();
    }
  }

  group("7. The ball, said: a live region that speaks only what arrives");
  {
    // Ten dot balls first, so the chase is at twelve legal balls and the scenario panel (GA-I29) is drawn
    // beside the page's live region: its <output> must not count as a second region speaking.
    {
      const last = Number((await q(`select max(seq) as s from ball_event where match_id = $1`, [pub]))[0].s);
      const dots = [...Array.from({ length: 4 }, () => ball({ type: BALL_TYPE.RUN, value: 0 })), bowler({ bowler: ids.erasmus }),
                    ...Array.from({ length: 6 }, () => ball({ type: BALL_TYPE.RUN, value: 0 }))];
      await writeEvents(q, pub, dots.map((ev, k) => ({ ...ev, innings: 1, id: `pub-dots-${k}`, clientTs: Date.now() - 60000 + k })), last);
    }
    // Read every 5 s (the page's floor), from the API's 5 s live cache.
    const lv = await visit(`/live/${pub}`, { init: `window.__SCRBRD_LIVE_MS__ = 1000;` });
    await lv.page.waitForSelector('[data-testid="public-match"]', { timeout: 10000 }).catch(() => {});
    const said = () => tid(lv.page, "public-announcer").evaluate((/** @type {any} */ e) => e.textContent);
    /** Wait for the region to hold exactly `want`. */
    const heard = async (/** @type {string} */ want, ms = 30000) => {
      try { await lv.page.waitForFunction((/** @type {string} */ w) => document.querySelector('[data-testid="public-announcer"]')?.textContent === w, want, { timeout: ms, polling: 100 }); return true; } catch { return false; }
    };
    /** The region's span, to tell a new announcement from the same words left standing. */
    const mark = () => lv.page.evaluate(() => { /** @type {any} */ (window).__said = document.querySelector('[data-testid="public-announcer"] > span'); });
    const replaced = async (ms = 30000) => {
      try { await lv.page.waitForFunction(() => { const s = document.querySelector('[data-testid="public-announcer"] > span'); return s && s !== /** @type {any} */ (window).__said; }, null, { timeout: ms, polling: 100 }); return true; } catch { return false; }
    };
    const put = async (/** @type {number} */ n, /** @type {any} */ ev) => {
      const last = Number((await q(`select max(seq) as s from ball_event where match_id = $1`, [pub]))[0].s);
      await writeEvents(q, pub, [{ ...ev, innings: 1, id: `pub-said-${n}`, clientTs: Date.now() + n }], last);
    };
    const heardAll = [];
    ok("a fresh load says nothing", (await said()) === "");
    ok("the chase's board has no \"At this rate\": it shows the required rate", /Need \d+ off \d+/.test(await tid(lv.page, "mc-board-sub").innerText().catch(() => ""))
       && !/At this rate/.test(await tid(lv.page, "mc-board-sub").innerText().catch(() => "")));
    await afterReads(lv.page, 6500);
    ok("...and a re-read or two with nothing new says nothing either", (await said()) === "", await said());

    await put(1, ball({ type: BALL_TYPE.RUN, value: 4 }));
    ok("a new four is announced: \"Four runs\"", await heard("Four runs"), await said());
    heardAll.push(await said());
    // The scenario panel is drawn here (the chase is past twelve balls), so its aria-live="off" <output> is on the page.
    ok("the chase's scenario panel is on the page, its outcome an <output> that does not speak",
       await tid(lv.page, "mc-scenario").count() === 1 && await tid(lv.page, "mc-scenario-outcome").getAttribute("aria-live") === "off");
    ok("...and it is the only live region on the page speaking (the moment on the board is drawn, not said again)",
       // Speaking: a region with words in it. The page's other region (the
       // "Updated · refresh" line, GA-I36) is there and silent while current.
       // aria-live="off" (the scenario panel's <output>, GA-I29) is not a region that speaks.
       await lv.page.evaluate(() => [...document.querySelectorAll('[data-testid="public-match"] [role="status"], [data-testid="public-match"] [aria-live]:not([aria-live="off"])')]
         .filter((el) => el.textContent.trim() !== "").length) === 1);

    await mark();
    await put(2, ball({ type: BALL_TYPE.RUN, value: 4 }));
    ok("the same words again are announced again (a new node in the region, not an unchanged one)", await replaced() && (await said()) === "Four runs");

    await put(3, ball({ type: BALL_TYPE.WIDE, value: 0 }));
    ok("a wide: \"Wide\"", await heard("Wide"), await said());
    heardAll.push(await said());

    await put(4, ball({ type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled" }));
    ok("a wicket: \"Wicket — bowled\"", await heard("Wicket — bowled"), await said());
    heardAll.push(await said());

    ok("nothing it said names a boy or shows a pseudonym", heardAll.every((s) => leaks(s).length === 0 && !/Batter|Bowler|Fielder/.test(s)), heardAll.join(" | "));
    ok("no console errors (live region)", lv.errors.length === 0, lv.errors.join(" | "));
    await lv.ctx.close();
  }

  group("8. \"At this rate\", on a first innings still being played");
  {
    // No ground: the shared fixture's T10 is live on the Oval now, and db/133
    // refuses two fixtures on one ground at once. This section is about the rate.
    const liveId = (await q(
      `insert into match (school_id, team_code, opponent, ground_id, starts_at, sport, format, overs, status)
       values ($1, '1XI', 'Kearsney College 1XI', $2, ${sqlAgo("1 hour")}, 'cricket', 'T10', 10, 'live') returning id`, [HIL, null]))[0].id;
    await as(SARAH, `select * from fixture_publish($1, 'home', true)`, [liveId]);
    const OAKES = "Gareth Oakes";
    let n = 0;
    const at = (/** @type {any} */ ev) => ({ ...ev, innings: 0, id: `pub-rate-${++n}`, clientTs: Date.parse("2026-09-30T08:00:00Z") + n * 1000 });
    const squad = ["erasmus", "botha", "markham"].map((k) => ({ id: ids[k], name: k }));
    await writeEvents(q, liveId, [
      at(inningsStart({ battingTeam: "1XI", bowlingTeam: "Kearsney College 1XI", teamKey: "1XI", bowlingTeamKey: "Kearsney College 1XI",
        squad, bowlingSquad: [{ id: OAKES, name: OAKES }], overs: 10 })),
      at(batters({ striker: ids.erasmus, nonStriker: ids.botha })), at(bowler({ bowler: OAKES })),
      // Eleven legal balls, 13 runs: one short of the twelve every projection waits for (GA-I29 A-D8).
      ...[4, 1, 0, 2, 1, 1].map((v) => at(ball({ type: BALL_TYPE.RUN, value: v }))),
      at(bowler({ bowler: OAKES })),
      ...[0, 1, 2, 1, 0].map((v) => at(ball({ type: BALL_TYPE.RUN, value: v }))),
    ]);
    // Worked out here, from the same balls, not read back from the page.
    const rate = (/** @type {number} */ runs, /** @type {number} */ balls) => Math.round(runs + (runs / balls) * (10 * 6 - balls));
    const r = await visit(`/live/${liveId}`, { init: `window.__SCRBRD_LIVE_MS__ = 1000;` });
    await r.page.waitForSelector('[data-testid="mc-board-sub"]', { timeout: 10000 }).catch(() => {});
    const sub = () => tid(r.page, "mc-board-sub").innerText().catch(() => "");
    ok('13 off 11 balls: the run rate alone, "CRR 7.09", and no projection yet', (await sub()) === "CRR 7.09", await sub());
    ok("...and no scenario panel", await tid(r.page, "mc-scenario").count() === 0);
    await writeEvents(q, liveId, [at(ball({ type: BALL_TYPE.RUN, value: 6 }))], 15);
    ok(`the twelfth ball, a six: 19 off 12 is "At this rate: ${rate(19, 12)}", beside the run rate`,
       await r.page.waitForFunction((/** @type {string} */ w) => document.querySelector('[data-testid="mc-board-sub"]')?.textContent === w, `CRR 9.50 · At this rate: ${rate(19, 12)}`,
         { timeout: 30000, polling: 100 }).then(() => true, () => false), await sub());
    ok("...and it names nobody", leaks(await sub()).length === 0);
    ok(`...the scenario panel says the same figure: "At their rate so far (9.50 an over): ${rate(19, 12)} off 10 overs"`,
       await r.page.waitForFunction((/** @type {string} */ w) => document.querySelector('[data-testid="mc-scenario-own"]')?.textContent === w,
         `At their rate so far (9.50 an over): ${rate(19, 12)} off 10 overs`, { timeout: 10000, polling: 100 }).then(() => true, () => false),
       await tid(r.page, "mc-scenario-own").innerText().catch(() => ""));
    ok("...and names nobody either", leaks(await tid(r.page, "mc-scenario").innerText().catch(() => "")).length === 0);
    // Full time (GA-I29 A4): the fixture finished, the Summary is the result, and the panel is gone.
    await q(`update match set status = 'complete' where id = $1`, [liveId]);
    let gone = false;
    for (let i = 0; i < 12 && !gone; i++) {
      await r.page.waitForTimeout(1500);
      await r.page.reload({ waitUntil: "networkidle" });
      await r.page.waitForTimeout(800);
      gone = await tid(r.page, "mc-summary").getAttribute("data-view").catch(() => null) === "result" && await tid(r.page, "mc-scenario").count() === 0;
    }
    ok("at full time the Summary is the result, and the scenario panel is gone", gone);
    ok("no console errors (at this rate)", r.errors.length === 0, r.errors.join(" | "));
    await r.ctx.close();
  }

  group("9. Official or provisional, and never \"under review\" (OFFICIAL_RESULT D11, Q3; db/114)");
  {
    const label = async (page) => {
      await page.waitForSelector('[data-testid="public-match"]', { timeout: 10000 }).catch(() => {});
      await page.waitForFunction(() => !!document.querySelector('[data-testid="public-official"] [data-state]'), null, { timeout: 8000 }).catch(() => {});
      return { state: await page.locator('[data-testid="public-official"] [data-state]').getAttribute("data-state").catch(() => null),
               words: (await tid(page, "public-official").innerText().catch(() => "")).replace(/\s+/g, " ").trim() };
    };
    const a = await visit(`/live/${pub2}`);
    const before = await label(a.page);
    // CRI-1.7: a finished fixture's public Summary is its result view, and it names nobody the rule does not.
    await a.page.waitForSelector('[data-testid="mc-result-view"]', { timeout: 10000 }).catch(() => {});
    const rv = await text(a.page);
    ok("the finished fixture's public Summary is its result view: the result, the totals, the match in figures",
       await tid(a.page, "mc-summary").getAttribute("data-view").catch(() => null) === "result" && await tid(a.page, "mc-result-row").count() >= 1
       && await tid(a.page, "mc-result-facts").count() === 1 && await tid(a.page, "mc-board").count() === 0);
    ok("...naming in it only whom the rule names, as the scorecard does: no first name, no pseudonym, no date", leaks(rv).length === 0, leaks(rv).join(","));
    ok("a finished fixture nobody has confirmed: Provisional", before.state === "provisional" && /^Provisional$/.test(before.words.trim()), JSON.stringify(before));
    await a.ctx.close();
    // Made official as the owner here: the door, its rules and its refusals are db/99 §91's and smoke-official's.
    const [{ id: conf }] = await q(`insert into match_result_confirmation (match_id, head_seq, result_hash, confirmed_by, confirmed_as, window_closes_at)
      select $1, match_head_seq($1), (select r.result_hash from match_result_compute($1) r), $2, 'home_school', now() + interval '7 days' returning id`, [pub2, SARAH]);
    const b = await visit(`/live/${pub2}`);
    const after = await label(b.page);
    ok("confirmed: Official result, and when — never who", after.state === "official" && /^Official result · confirmed \d\d:\d\d/.test(after.words.trim())
       && !/director|principal|school|Sarah|Mokoena/i.test(after.words), JSON.stringify(after));
    const box = await b.page.locator('[data-testid="public-official"] [data-state]').evaluate((e) => parseFloat(getComputedStyle(e).fontSize)).catch(() => 0);
    ok("...at 12px or more, in a polite live region", box >= 12 && (await tid(b.page, "public-official").getAttribute("aria-live")) === "polite", box);
    await b.ctx.close();
    await q(`update match_result_confirmation set disputed_by = $2, disputed_at = now(), disputed_as = 'away_school',
             dispute_note = 'Verify: a dispute the public must never read' where id = $1`, [conf, SARAH]);
    const c = await visit(`/live/${pub2}`);
    const under = await label(c.page);
    const all = await text(c.page);
    ok("disputed: the public page reads Provisional, and no word of a review, a dispute or its note",
       under.state === "provisional" && !/review|dispute|never read/i.test(all), JSON.stringify(under));
    ok("no console errors (official)", a.errors.length + b.errors.length + c.errors.length === 0, [...a.errors, ...b.errors, ...c.errors].join(" | "));
    await c.ctx.close();
  }

  group("5. Not published is not found");
  {
    await as(SARAH, `select * from fixture_publish($1, 'home', false)`, [pub2]);
    const gone = await visit(`/live/${pub2}`);
    const missing = await visit(`/live/${MISSING}`);
    const unseeded = await visit(`/scorecard/77777777-0000-0000-0000-000000000002`);
    const [g, m, u] = await Promise.all([gone, missing, unseeded].map((x) => x.res?.text() ?? ""));
    ok("a withdrawn fixture, a missing one and a never-published one: 404, the same page",
       gone.res?.status() === 404 && missing.res?.status() === 404 && unseeded.res?.status() === 404 && g === m && m === u);
    ok("...which says it is not available, and says noindex", /not available/.test(await text(gone.page)) && /noindex/.test(gone.res?.headers()["x-robots-tag"] ?? ""));
    ok("...with the public header (the mark to the home page, Log in) and \"See today's matches\", to the home page",
       await gone.page.locator('[data-testid="public-header"] a[href="/"]').count() === 1
       && await gone.page.locator('[data-testid="public-header"] a[href="/app"]').count() === 1
       && await gone.page.locator('[data-testid="public-see-today"][href="/"]').count() === 1);
    for (const x of [gone, missing, unseeded]) await x.ctx.close();
  }

  group("5b. A failed read offers Retry, which re-runs the same read (glossary review item 5)");
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    watchReads(page);
    let failing = true;
    const asked = /** @type {string[]} */ ([]);
    await page.route(`**/api/public/matches/${pub}**`, (r) => {
      asked.push(new URL(r.request().url()).pathname);
      return failing ? r.fulfill({ status: 503, contentType: "application/json", body: "{}" }) : r.continue();
    });
    await page.goto(`${BASE}/live/${pub}`, { waitUntil: "networkidle" });
    await tid(page, "public-error").waitFor({ timeout: 10000 }).catch(() => {});
    ok("the read fails: \"Couldn't load this match\", with Retry", /Couldn't load this match/.test(await tid(page, "public-error").innerText().catch(() => ""))
       && (await tid(page, "public-retry").innerText().catch(() => "")).trim() === "Retry", (await text(page)).slice(0, 200));
    const box = await tid(page, "public-retry").boundingBox().catch(() => null);
    ok("...a 44px target", !!box && box.height >= 43.99 && box.width >= 43.99, JSON.stringify(box));
    const failed = await text(page);
    ok("...and nothing more than before: no score, no name", await tid(page, "public-match").count() === 0 && leaks(failed).length === 0
       && failed.replace(/\s+/g, " ").trim() === "Log in Couldn't load this match. Retry See today's matches"
       // The name is the flip-board logo, drawn (ui/logo.jsx): the link says it, and the logo is there.
       && await tid(page, "public-header-mark").getAttribute("aria-label") === "SCRBRD, home"
       && await tid(page, "public-header-mark").locator('[data-testid="logo"]').isVisible().catch(() => false), failed);
    const before = asked.length;
    failing = false;
    await tid(page, "public-retry").click({ timeout: 4000 }).catch(() => {});
    await page.waitForSelector('[data-testid="public-match"]', { timeout: 10000 }).catch(() => {});
    const again = asked.slice(before);
    ok("Retry asks the same two reads once more, and the match renders",
       again.includes(`/api/public/matches/${pub}`) && again.includes(`/api/public/matches/${pub}/log`) && await tid(page, "public-match").count() === 1, again.join(", "));
    await ctx.close();
  }

  group("6. The rate limit");
  {
    const ctx = await browser.newContext();
    const hit = () => ctx.request.get(`${BASE}/api/public/matches/${pub}`, { headers: { "x-forwarded-for": "10.84.9.9" } }).then((r) => r.status());
    // Fired at once: the bucket refills at RATE.perMinute / 60 a second while
    // they run, a token or two, which a slow sequential loop would multiply.
    const codes = await Promise.all(Array.from({ length: RATE.burst + 10 }, hit));
    const answered = codes.filter((c) => c === 200).length;
    const page = await ctx.newPage();
    watchReads(page);
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "10.84.9.9" });
    // The page itself, opened with the bucket empty: drained again first,
    // each try, so a token that refilled since does not let it through.
    let res = null;
    for (let i = 0; i < 5 && res?.status() !== 429; i++) {
      await Promise.all(Array.from({ length: 10 }, hit));
      res = await page.goto(`${BASE}/live/${pub}`);
    }
    ok(`one address, ${RATE.burst + 10} at once: the burst of ${RATE.burst} answered (${answered}), the rest 429`,
       answered >= RATE.burst && answered <= RATE.burst + 3 && codes.every((c) => c === 200 || c === 429), codes.join(","));
    ok("...and the page itself answers 429 with Retry-After", res?.status() === 429 && Number(res?.headers()["retry-after"]) >= 1);
    await ctx.close();
  }

  group("10. Slice 2: Share names no child; the ground display's link only where it is served; no boy's balls in public (Q9, Q18, Q19)");
  {
    // Every name a boy in this fixture has, whole and by its parts, and the labels the rule gives the consented.
    const childWords = [...new Set([...Object.values(PEOPLE).map((x) => String(x[0])), ...KEARSNEY, TYPED_FIELDER, "Twelfth Mansfield"]
      .flatMap((n) => [n, ...n.split(" ")]).concat(Object.values(EXPECTED)))];
    const named = (/** @type {string} */ s) => childWords.filter((w) => s.includes(w));
    const SHARE = `window.__shared = []; Object.defineProperty(navigator, "share", { configurable: true, value: async (d) => { window.__shared.push(d); } });`;
    const v = await visit(`/live/${pub}`, { width: 390, init: SHARE });
    await v.page.waitForSelector('[data-testid="mc-share"]', { timeout: 10000 }).catch(() => {});
    const href = await tid(v.page, "mc-ground-display").getAttribute("href").catch(() => null);
    ok("Hilton has published: a Ground display link, to the display's own address", href === `/display/${pub}`, String(href));
    const boxes = await v.page.evaluate(() => ["mc-share", "mc-ground-display"].map((t) => document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect().height ?? 0));
    ok("...beside Share, each 44px tall", boxes.every((h) => h >= 43.99), boxes.join(","));
    await tid(v.page, "mc-share").click({ timeout: 4000 }).catch(() => {});
    await v.page.waitForTimeout(300);
    const shared = /** @type {any[]} */ (await v.page.evaluate(() => /** @type {any} */ (window).__shared));
    ok("Share hands the system's sheet the page's own link", shared?.length === 1 && shared[0].url === `${BASE}/live/${pub}`, JSON.stringify(shared));
    ok("...with the two sides and the status sentence the page shows", shared?.[0]?.title === "Hilton College 1XI v Westville Boys' High 1XI"
       && shared[0].text === await v.page.locator('[data-testid="mc-status-line"], [data-testid="mc-result"]').first().innerText().catch(() => "∅"),
       JSON.stringify(shared?.[0]));
    // (The link carries the fixture's own uuid, which is no pseudonym: the words are checked as text, the whole for names.)
    const words = JSON.stringify(shared ?? []);
    const said = `${shared?.[0]?.title ?? ""} ${shared?.[0]?.text ?? ""}`;
    ok("...and names no child, consented or not", named(words).length === 0 && leaks(said).length === 0, [...named(words), ...leaks(said)].join(","));
    // The preview a chat app draws from the link: the shell's own tags.
    const shell = await (await fetch(`${BASE}/live/${pub}`, { headers: { "x-forwarded-for": "10.84.7.7" } })).text();
    const og = [...shell.matchAll(/<meta property="og:[a-z]+" content="([^"]*)"/g)].map((m) => m[1]).join(" | ");
    ok(`the link's preview names the sides, and no child: "${og}"`, /Hilton College 1XI v Westville Boys/.test(og) && named(og).length === 0, og);
    await tab(v.page, "scorecard");
    await tid(v.page, "mc-innings-0").click({ timeout: 3000 }).catch(() => {});
    await v.page.waitForTimeout(300);
    ok("Q9: no batter's runs and no bowler's figures open a list of one boy's balls",
       await tid(v.page, "mc-bat-row").count() > 0 && await tid(v.page, "mc-bat-balls").count() === 0 && await tid(v.page, "mc-bowl-balls").count() === 0);
    ok("no console errors (share)", v.errors.length === 0, v.errors.join(" | "));
    await v.ctx.close();
    // Published by the away side alone: the live page is served, its display is not (SCRBRD-133 D2).
    const WESPUB = await userId("publisher.wes@example.invalid");
    await as(SARAH, `select * from fixture_publish($1, 'home', false)`, [pub]);
    await as(WESPUB, `select * from fixture_publish($1, 'away', true)`, [pub]);
    let shown = null;
    for (let i = 0; i < 20; i++) {
      shown = await visit(`/live/${pub}`);
      await shown.page.waitForSelector('[data-testid="mc-share"]', { timeout: 8000 }).catch(() => {});
      if (await tid(shown.page, "mc-ground-display").count() === 0) break;
      await shown.ctx.close();
      await new Promise((r) => setTimeout(r, 500));
    }
    const disp = await fetch(`${BASE}/display/${pub}`, { headers: { "x-forwarded-for": "10.84.7.8" } });
    ok("Westville alone has published: the live page and Share, and no Ground display link",
       await tid(shown.page, "public-match").count() === 1 && await tid(shown.page, "mc-share").count() === 1 && await tid(shown.page, "mc-ground-display").count() === 0);
    ok("...as the server says: its /display is not found", disp.status === 404, String(disp.status));
    await shown.ctx.close();
  }

  group("11. The result, decided while the public page is open, is a card (§5.2 row 13)");
  {
    // One over a side, no ground: Hilton 6, then Kearsney need 7 and get there with the page open.
    const rid = (await q(
      `insert into match (school_id, team_code, opponent, ground_id, starts_at, sport, format, overs, status)
       values ($1, '1XI', 'Kearsney College 1XI', $2, ${sqlAgo("1 hour")}, 'cricket', 'T10', 1, 'live') returning id`, [HIL, null]))[0].id;
    await as(SARAH, `select * from fixture_publish($1, 'home', true)`, [rid]);
    let k = 0;
    const at = (/** @type {any} */ ev, /** @type {number} */ inn) => ({ ...ev, innings: inn, id: `pub-res-${++k}`, clientTs: Date.parse("2026-09-30T08:00:00Z") + k * 1000 });
    const squad = ["erasmus", "botha", "markham"].map((x) => ({ id: ids[x], name: x }));
    const opp = KEARSNEY.map((nm) => ({ id: nm, name: nm }));
    const first = [at(inningsStart({ battingTeam: "1XI", bowlingTeam: "Kearsney College 1XI", teamKey: "1XI", bowlingTeamKey: "Kearsney College 1XI",
      squad, bowlingSquad: opp, overs: 1 }), 0), at(batters({ striker: ids.erasmus, nonStriker: ids.botha }), 0), at(bowler({ bowler: KEARSNEY[0] }), 0),
      ...[1, 1, 1, 1, 1, 1].map((v) => at(ball({ type: BALL_TYPE.RUN, value: v }), 0))];
    const second = [at(inningsStart({ battingTeam: "Kearsney College 1XI", bowlingTeam: "1XI", teamKey: "Kearsney College 1XI", bowlingTeamKey: "1XI",
      squad: opp, bowlingSquad: squad, overs: 1, target: 7 }), 1), at(batters({ striker: KEARSNEY[0], nonStriker: KEARSNEY[1] }), 1),
      at(bowler({ bowler: ids.erasmus }), 1), at(ball({ type: BALL_TYPE.RUN, value: 6 }), 1)];
    await writeEvents(q, rid, [...first, ...second]);
    const SEEN = `window.__cards = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) {
      if (!(n instanceof HTMLElement)) continue; for (const el of [n, ...n.querySelectorAll('[data-testid="mc-moment"]')])
        if (el.getAttribute && el.getAttribute("data-testid") === "mc-moment") window.__cards.push({ kind: el.getAttribute("data-kind"), text: el.innerText }); } })
      .observe(document, { childList: true, subtree: true }); window.__SCRBRD_LIVE_MS__ = 1000;`;
    const r = await visit(`/live/${rid}`, { width: 390, init: SEEN });
    await r.page.waitForSelector('[data-testid="mc-board"]', { timeout: 10000 }).catch(() => {});
    await r.page.waitForTimeout(2500);
    ok("the chase under way: the board, and no card on load", await tid(r.page, "mc-board").count() === 1
       && (await r.page.evaluate(() => /** @type {any} */ (window).__cards)).length === 0);
    await writeEvents(q, rid, [at(ball({ type: BALL_TYPE.RUN, value: 1 }), 1)], first.length + second.length);
    const came = await r.page.waitForFunction(() => (/** @type {any} */ (window).__cards ?? []).some((c) => c.kind === "result"), null,
      { timeout: 20000, polling: 100 }).then(() => true, () => false);
    const card = (await r.page.evaluate(() => /** @type {any} */ (window).__cards)).find((c) => c.kind === "result");
    ok(`the winning run: the result's card, in the result's words ("${card?.text ?? ""}")`, came && /Kearsney College 1XI won by/.test(card?.text ?? ""));
    ok("...naming nobody", leaks(card?.text ?? "").length === 0 && !/Erasmus|Botha|Oakes|Bramwell/.test(card?.text ?? ""));
    ok("...over the Summary's result view", await tid(r.page, "mc-summary").getAttribute("data-view").catch(() => null) === "result");
    ok("no console errors (the result card)", r.errors.length === 0, r.errors.join(" | "));
    await r.ctx.close();
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", /** @type {any} */ (e)?.stack ?? e);
} finally {
  await browser.close();
  api.kill();
  await owner.end();
  await app.end();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\nPUBLIC PAGES (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
