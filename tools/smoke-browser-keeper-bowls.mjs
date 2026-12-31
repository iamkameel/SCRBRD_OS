#!/usr/bin/env node
/**
 * WHEN THE KEEPER BOWLS, SOMEBODY ELSE HAS THE GLOVES (Kameel, 30 Dec 2026), on
 * a scorer's phone against a real server.
 *
 *   A  the keeper is picked to bowl: the same sheet asks "Who's keeping now?",
 *      the likely first and the bowler not among them, whole at 390x844 and
 *      360x600. With no signal. "Not sure yet" goes on scoring.
 *   B  a stumping before anybody has said asks there and then; it is the new
 *      keeper's, and the wicket the bowler's.
 *   C  he bowls two overs; another bowler takes his end: "Back behind the
 *      stumps?" Yes, and the next stumping is his. (Once for a spell, and
 *      never for a No, is apps/web/test/gloves.test.mjs.)
 *   D  Undo takes the change of bowler and the gloves back together.
 *   E  what the phone sent, the server's fold, db/259's keeper_at() and both
 *      boys' career figures say the same; so do the scorecard and their pages.
 *
 *   node tools/run-smoke-api.mjs --browser browser-keeper-bowls
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { deriveInnings, fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

const WEB_PORT = port(5393), API_PORT = port(8893), API = `http://127.0.0.1:${API_PORT}`;
const MATCH = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse: nothing scored in the seed
const player = (/** @type {number} */ n) => `aaaaaaaa-0000-0000-0000-00000000000${n}`;
const CELE = player(4), SHOTS = process.env.KEEPER_SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, d = /** @type {any} */ ("")) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 400)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "browser-keeper-bowls-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` }, stdio: ["ignore", "ignore", "pipe"] });
const apiErr = /** @type {string[]} */ ([]);
api.stderr.on("data", (d) => apiErr.push(d.toString()));
const web = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x").pathname;
  try {
    const body = await readFile(join("apps/web/dist", url === "/" ? "index.html" : url));
    res.writeHead(200, { "content-type": /** @type {any} */ (TYPES)[extname(url === "/" ? "index.html" : url)] ?? "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(200, { "content-type": "text/html" }); res.end(await readFile("apps/web/dist/index.html")); }
});
await new Promise((r) => web.listen(WEB_PORT, () => r(null)));

const pool = new pg.Pool({ connectionString: ownerUrl(), statement_timeout: 60000 });
const q = async (/** @type {string} */ text, /** @type {any[]} */ params = []) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });
const errors = /** @type {string[]} */ ([]);
async function phone(width = 390, height = 844) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: "dark", deviceScaleFactor: SHOTS ? 2 : 1 });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  const tid = (/** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
  const tap = async (/** @type {string} */ id) => { await tid(id).first().click({ timeout: 8000 }); await page.waitForTimeout(350); };
  const button = (/** @type {RegExp} */ re) => page.locator("button:not([disabled])", { hasText: re }).first();
  const press = async (/** @type {RegExp} */ re, ms = 4000) => { try { await button(re).click({ timeout: ms }); } catch { return false; } await page.waitForTimeout(300); return true; };
  const signIn = async (/** @type {RegExp | string} */ who, path = "/") => {
    await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
    await press(/Get Started|Log In/, 8000); await page.waitForTimeout(500);
    if (typeof who === "string") await page.locator("#login-email").fill(who); else await press(who, 6000);
    await press(/^Sign In$/, 8000); await afterReads(page, 2000);
  };
  return { ctx, page, tid, tap, press, button, signIn, text: () => page.$eval("body", (el) => el.innerText) };
}

try {
  for (let i = 0; i < 80; i++) { try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); }
  await padOpensOn(MATCH);   // the pad opens 30 minutes before the match (db/253)
  await q(`insert into match_toss (match_id, school_id, won_by, decision) select id, school_id, 'home', 'bowl' from match where id = $1 on conflict (match_id) do nothing`, [MATCH]);
  const names = Object.fromEntries((await q(`select id, full_name from player where id = any($1)`, [[1, 2, 3, 4, 5].map(player)])).map((r) => [r.id, r.full_name]));

  const P = await phone(), { page, tid, tap, press } = P;
  await P.signIn(/Scorer/);
  await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 8000 });
  await afterReads(page, 1200);
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "")), null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => {
    const isBtn = (/** @type {Element} */ b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
    for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
      /** @type {Element} */ let card = b;
      while (card.parentElement && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
      if (/Michaelhouse/i.test(card.textContent || "")) { b.click(); return; }
    }
  });
  await page.waitForTimeout(2500);

  /** The next batter in, typed: Michaelhouse has no roster. */
  let bat = 0;
  const batter = async () => {
    const field = page.locator('input[aria-label="Player name"]');
    await field.waitFor({ timeout: 8000 });
    await field.fill(`Batter ${++bat}`);
    await P.button(/^Go$/).click({ timeout: 4000 });
    await page.waitForTimeout(500);
  };
  const pickBowler = async (/** @type {string} */ id) => { await page.locator(`[data-testid="bowler-choice"][data-id="${id}"]`).click({ timeout: 8000 }); await page.waitForTimeout(450); };
  const dots = async (/** @type {number} */ n) => { for (let i = 0; i < n; i++) { await P.button(/^·/).click({ timeout: 6000 }); await page.waitForTimeout(380); } };
  const title = () => page.locator('[role="dialog"]').last().innerText().catch(() => "");
  const asked = async () => (await tid("gloves-who").count()) ? "who" : (await tid("gloves-back").count()) ? "back" : "nothing";
  const settle = () => page.waitForTimeout(2800);
  const server = async () => {
    const rows = await q(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 and innings = 0 order by seq`, [MATCH]);
    return { rows, inn: deriveInnings(rows.map(fromRow)) };
  };
  /** What the server holds, once it holds what the pad was told: a busy machine sends later. Twenty seconds, and then it is judged as it stands. */
  const serverWhen = async (/** @type {(s: Awaited<ReturnType<typeof server>>) => boolean} */ there) => {
    let s = await server();
    for (const end = Date.now() + 20_000; !there(s) && Date.now() < end; s = await server()) await page.waitForTimeout(400);
    return s;
  };
  /** The sheet as it stands: every button and word, whole, on the screen, and big enough. */
  const fits = (/** @type {string} */ id) => page.evaluate((/** @type {string} */ sel) => {
    const box = document.querySelector(`[data-testid="${sel}"]`), bad = [];
    if (!box) return ["it is not there"];
    for (const b of box.querySelectorAll("button")) {
      const r = b.getBoundingClientRect(), name = (b.textContent || "").trim();
      if (r.height < 43.9 || r.width < 43.9) bad.push(`${name} is ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (b.scrollWidth > b.clientWidth + 1) bad.push(`${name}: its words do not fit`);
    }
    for (const e of box.querySelectorAll("*")) if (e.childElementCount === 0 && e.textContent && parseFloat(getComputedStyle(e).fontSize) < 12) bad.push(`${e.textContent} is small`);
    const seen = (/** @type {Element | null} */ e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
    const must = sel === "gloves-who" ? [box.querySelector('[data-testid="keeper-choice"]'), box.querySelectorAll('[data-testid="keeper-choice"]')[2], box.querySelector('[data-testid="gloves-not-sure"]')] : [...box.querySelectorAll("button")];
    must.forEach((e) => { if (!seen(e ?? null)) bad.push(`${(e?.textContent || "a choice").trim()} is not on the screen`); });
    if (document.documentElement.scrollWidth > innerWidth) bad.push("the page scrolls sideways");
    return bad;
  }, id);
  /** Held to the floors at each size, and photographed in both themes. */
  const everywhere = async (/** @type {string} */ id, /** @type {string} */ shot) => {
    for (const [w, h] of [[360, 600], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(500);
      const bad = await fits(id);
      ok(`${shot} at ${w}x${h}: whole, 44 to tap, nothing under 12, the answers on the screen`, bad.length === 0, bad.join(" · "));
      if (SHOTS) for (const scheme of /** @type {const} */ (["light", "dark"])) {
        await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(500);
        await page.screenshot({ path: join(SHOTS, `${shot}-${w}x${h}-${scheme}.png`) });
      }
    }
  };

  group("The innings opens: Cele keeps, and another opens the bowling");
  if (await tid("scoring-blocked-fix").count()) await tap("scoring-blocked-fix");
  await batter(); await batter();
  await tap("keeper-open");
  await page.locator(`[data-testid="keeper-choice"][data-id="${CELE}"]`).click({ timeout: 6000 });
  await page.waitForTimeout(400);
  await pickBowler(player(3));
  ok("a bowler who isn't keeping: nothing is asked", await asked() === "nothing" && await tid("bowler-choice").count() === 0);
  if (!(await tid("basic-pad").count())) { await tap("pad-menu"); await tap("pad-basic-scoring"); }
  await dots(6);

  group("A. The keeper picked to bowl, with no signal");
  await settle();
  await P.ctx.setOffline(true);
  await pickBowler(CELE);
  ok("the same sheet asks who's keeping now", await asked() === "who" && /Who.s keeping now\?/i.test(await title()), await title());
  ok("...in plain words, naming the bowler", (await tid("gloves-why").innerText()).includes(`${names[CELE]} is bowling`), await tid("gloves-why").innerText());
  const offered = await tid("keeper-choice").evaluateAll((els) => els.map((e) => e.getAttribute("data-id")));
  ok("...the fielding side by name, without him", offered.length === 4 && !offered.includes(CELE), offered);
  await everywhere("gloves-who", "who-keeps-now");
  await tap("gloves-other-bowler");
  ok("picked by mistake: back to the bowlers, nothing in the book", await tid("bowler-choice").count() > 0 && await asked() === "nothing");
  await pickBowler(CELE);
  await tap("gloves-not-sure");
  ok("not sure yet: the sheet is gone and the ball can be scored", await asked() === "nothing" && await tid("bowler-choice").count() === 0);
  await dots(1);

  group("B. A stumping before anybody has said who has the gloves");
  await press(/Wicket/);
  await tap("wicket-mode-caught");
  ok("caught: the keeper is one of the answers", await tid("wicket-caught-behind").count() === 1);
  await tap("wicket-mode-stumped");
  ok("stumped: it asks there and then", await tid("wicket-gloves").count() === 1 && await tid("wicket-gloves").locator(`[data-id="${CELE}"]`).count() === 0);
  const NEW = /** @type {string} */ (await tid("wicket-gloves").locator('[data-testid="keeper-choice"]').first().getAttribute("data-id"));
  if (SHOTS) { await tid("wicket-gloves").scrollIntoViewIfNeeded(); await page.screenshot({ path: join(SHOTS, "stumped-asks-390x844-dark.png") }); }
  await tid("wicket-gloves").locator(`[data-id="${NEW}"]`).click({ timeout: 4000 });
  await tap("wicket-confirm"); await page.waitForTimeout(500);
  await batter();
  await dots(4);
  await P.ctx.setOffline(false);

  group("C. Two overs, and back behind the stumps");
  await pickBowler(player(3));
  ok("the over between: nothing is asked", await asked() === "nothing");
  await dots(6);
  await pickBowler(CELE);
  ok("his second over: nothing is asked", await asked() === "nothing");
  await dots(6);
  await settle();
  const two = await serverWhen((s) => s.inn.balls >= 24);
  ok("the phone's overs with no signal are on the server", two.inn.balls === 24 && two.inn.wickets === 1, `${two.inn.balls} balls, ${two.inn.wickets} out`);
  ok("...the stumping the new keeper's, the wicket the bowler's, and nobody's while nobody was named",
     two.inn.keepers.map((k) => `${k.id}:${k.stumpings}`).join() === `${CELE}:0,${NEW}:1` && two.inn.bowlers.find((b) => b.id === CELE)?.wickets === 1
     && JSON.stringify(two.inn.ballLog.slice(6, 9).map((b) => b.keeperId ?? null)) === JSON.stringify([null, NEW, NEW]), two.inn.keepers);
  await pickBowler(player(3)); await dots(6);
  await pickBowler(player(2));
  ok("another has his end: is he back behind the stumps?", await asked() === "back" && (await title()).includes(`${names[CELE]} back behind the stumps?`), await title());
  ok("...yes, or the one who has them stays", (await tid("gloves-back-no").innerText()).trim() === `No, ${names[NEW]} stays`, await tid("gloves-back-no").innerText());
  await everywhere("gloves-back", "back-behind-the-stumps");
  await tap("gloves-back-yes");
  ok("one tap, and scoring goes on", await asked() === "nothing" && await tid("bowler-choice").count() === 0);
  await dots(1);
  await press(/Wicket/); await tap("wicket-mode-stumped");
  ok("the next stumping is his, with nothing to ask", await tid("wicket-gloves").count() === 0 && (await tid("wicket-keeper").innerText()).includes(names[CELE]));
  await tap("wicket-confirm"); await page.waitForTimeout(500);
  await batter();
  await dots(4);

  group("D. Taken back: the gloves go back with the bowler");
  await pickBowler(player(3)); await dots(6);
  await pickBowler(CELE);
  ok("he bowls again: asked again", await asked() === "who");
  ok("...whoever kept earlier is at the top, and marked", await tid("keeper-choice").first().getAttribute("data-id") === NEW && /Kept earlier/.test(await tid("keeper-choice").first().innerText()));
  await tid("keeper-choice").first().click(); await page.waitForTimeout(500);
  await settle();
  const both = await serverWhen((s) => s.inn.keeper === NEW && s.inn.bowler === CELE);
  ok("both are on the server", both.inn.keeper === NEW && both.inn.bowler === CELE, { keeper: both.inn.keeper, bowler: both.inn.bowler });
  await page.getByRole("button", { name: /^undo/i }).first().click({ timeout: 5000 }); await page.waitForTimeout(900);
  await settle();
  const back = await serverWhen((s) => s.inn.bowler === null);
  ok("one Undo: nobody is on to bowl, and Cele has the gloves", back.inn.keeper === CELE && back.inn.bowler === null, { keeper: back.inn.keeper, bowler: back.inn.bowler });
  if (await tid("scoring-blocked-fix").count()) await tap("scoring-blocked-fix");
  await pickBowler(player(2));
  ok("...and the bowler who was meant is asked nothing", await asked() === "nothing");
  await dots(1); await settle();

  group("E. The server, the scorecard and both boys' pages");
  const end = await serverWhen((s) => s.inn.ballLog.length >= 43);
  const sql = await q(`select b.seq, k.keeper_ref from ball_event_live b left join lateral keeper_at(b.match_id, b.innings, b.seq) k on true where b.match_id = $1 and b.kind = 'ball' order by b.seq`, [MATCH]);
  ok(`the keeper at every ball: the fold and SQL agree (${sql.length})`, sql.length === 43 && JSON.stringify(sql.map((r) => r.keeper_ref)) === JSON.stringify(end.inn.ballLog.map((b) => b.keeperId ?? null)));
  const kept = Object.fromEntries((await q(`select player_id, innings_kept::int i, catches::int c, stumpings::int s from player_keeping_career where player_id = any($1)`, [[CELE, NEW]])).map((r) => [r.player_id, `${r.i}/${r.c}/${r.s}`]));
  ok("each kept in one innings and stumped one", kept[CELE] === "1/0/1" && kept[NEW] === "1/0/1", kept);

  // Their coach's phone, signed in at each address.
  const at = async (/** @type {string} */ path) => { const c = await phone(); await c.signIn("coach@example.invalid", path); await afterReads(c.page, 1800); return c; };
  for (const [id, who] of [[CELE, "the first keeper"], [NEW, "the one who took over"]]) {
    const C = await at(`/app/players/${id}`);
    // A batter who kept has the gloves on their own page of his story.
    if (await C.tid("story-half-keep").count()) { await C.tid("story-half-keep").first().click(); await C.page.waitForTimeout(500); }
    const said = (await C.text()).replace(/\s+/g, " ");
    const keptSays = (await C.tid("profile-kept").first().innerText().catch(() => "")).replace(/\s+/g, " ");
    // One whose board leads with his keeping has it on the flaps, "1 stumping in 1 innings", and it is not said again below.
    const inAll = (await C.tid("profile-innings").first().innerText({ timeout: 500 }).catch(() => "")).trim();
    ok(`${who}'s page: one stumping, one innings kept`, (/1/.test(keptSays) && /Stumping/i.test(said)) || (inAll === "1" && /1 stumping in 1 innings/.test(said)), keptSays || said.slice(0, 300));
    if (SHOTS) { await C.tid("profile-kept").first().evaluate((e) => e.scrollIntoView({ block: "center" })).catch(() => {}); await C.page.waitForTimeout(600); await C.page.screenshot({ path: join(SHOTS, `page-${id === CELE ? "first-keeper" : "took-over"}-390x844-dark.png`) }); }
  }
  const C = await at(`/app/matches/${MATCH}`);
  await C.press(/^Scorecard$/); await C.page.locator('[role="tab"]', { hasText: /Scorecard/ }).first().click({ timeout: 4000 }).catch(() => {}); await C.page.waitForTimeout(900);
  const card = (await C.tid("mc-keepers").first().innerText().catch(() => "")).replace(/\s+/g, " ");
  ok("the scorecard names both keepers", card.includes(names[CELE]) && card.includes(names[NEW]) && /Wicket-keepers/.test(card), card || (await C.text()).slice(0, 300));
  const cardText = (await C.text()).replace(/\s+/g, " ");
  ok("...and who stumped whom", cardText.includes(`st ${names[NEW]} b ${names[CELE]}`) && cardText.includes(`st ${names[CELE]} b ${names[player(2)]}`), cardText.slice(0, 600));
  if (SHOTS) { await C.tid("mc-keepers").first().scrollIntoViewIfNeeded().catch(() => {}); await C.page.screenshot({ path: join(SHOTS, "scorecard-390x844-dark.png") }); }
  ok("no error on any page", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok("the walk ran to its end", false, /** @type {any} */ (e).stack);
  if (SHOTS) for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: join(SHOTS, "stopped-here.png") }).catch(() => {});
} finally {
  await browser.close(); web.close(); api.kill(); await pool.end();
}
if (fail) console.log(apiErr.join("").slice(0, 1500));
console.log(`\nBROWSER KEEPER BOWLS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
