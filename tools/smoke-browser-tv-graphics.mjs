#!/usr/bin/env node
/**
 * The scoreboard that answers the ball, for somebody watching on a phone
 * (docs/design/TV_GRAPHICS.md §7, built 27 Dec 2026).
 *
 * WHO: a person signed in and watching a live match in the Match Centre, at
 * 390 wide in daylight and at 360 wide under lights, from signing in. The
 * scorer's balls arrive while the page is open (written to the log, as the
 * pad's outbox sends them), and the board answers each:
 *
 *   1. THE WICKET. The wickets move at once; the batter out stays in his
 *      place, greyed, with his final figures, and the other does not move;
 *      his card (what happened, his name, how he went, five rows) stands
 *      clear of the total for about six seconds and the smart line says
 *      nothing under it. He is still greyed when the card has gone.
 *   2. THE NEXT BATTER is named: his card, and his name in the same place.
 *   3. A NEW BOWLER comes on: his card.
 *   4. THE SMART LINE answers a four with the innings' fours and sixes, and
 *      never says again what the board's last-wicket row already says.
 *
 * At both widths: no sideways scroll, nothing under 12px on a card, no
 * console error. The pad shows no card: its board is drawn from the same fold
 * (apps/web/test/one-over.test.mjs draws all three), and nothing on the pad
 * moves for show.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-tv-graphics.mjs
 *   TV_SHOTS=<dir> also saves each step as drawn.
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { deriveMatch, ball, batters, bowler, boundaryHit, BALL_TYPE } from "@scrbrd/scoring";
import { buildMatchCentreFixture, writeEvents } from "./fixture-matchcentre.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5383);
const API_PORT = port(8983);
const API = `http://127.0.0.1:${API_PORT}`;
const SHOTS = process.env.TV_SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 500)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-tv-walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x").pathname;
  let body, type;
  try {
    const f = join("apps/web/dist", url === "/" ? "index.html" : url);
    body = await readFile(f);
    type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch {
    body = await readFile(join("apps/web/dist", "index.html"));
    type = "text/html";
  }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, () => r(null)));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (/** @type {string} */ t, /** @type {any[]} */ p = []) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

/** Every card the page draws, as each is added, measured as it stands (installed before the page's own script). */
const SEE = `window.__cards = [];
  new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) {
      if (!(n instanceof HTMLElement)) continue;
      for (const el of [n, ...n.querySelectorAll('[data-testid="mc-moment"]')]) {
        if (!el.getAttribute || el.getAttribute("data-testid") !== "mc-moment") continue;
        const r = el.getBoundingClientRect(), t = document.querySelector('[data-testid="mc-board-total"]').getBoundingClientRect();
        const line = document.querySelector('[data-testid="mc-board-insight-line"]');
        window.__cards.push({ kind: el.getAttribute("data-kind"), person: el.hasAttribute("data-person"),
          title: el.querySelector('[data-testid="mc-moment-title"]')?.textContent ?? null, name: el.querySelector('[data-testid="mc-moment-name"]')?.textContent ?? null,
          context: el.querySelector('[data-testid="mc-moment-body"]')?.textContent ?? null,
          rows: [...el.querySelectorAll("dt")].map((d) => d.textContent + " " + d.nextElementSibling.textContent),
          said: el.querySelector('[data-testid="mc-moment-said"]')?.textContent ?? null,
          clear: r.right <= t.left || r.bottom <= t.top || r.top >= t.bottom, inside: r.left >= 0 && r.right <= innerWidth,
          small: [...el.querySelectorAll("*")].filter((e) => e.children.length === 0 && e.textContent.trim() && !e.closest(".sr-only") && parseFloat(getComputedStyle(e).fontSize) < 12).length,
          hushed: line ? getComputedStyle(line).visibility === "hidden" : null, wide: document.documentElement.scrollWidth });
      }
    }
  }).observe(document, { childList: true, subtree: true });`;

/** A phone, signed in, with the live match read every second. @param {{width: number, height: number}} viewport @param {"light" | "dark"} scheme */
async function phone(viewport, scheme) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)}; window.__SCRBRD_LIVE_MS__ = 1000;`);
  await page.addInitScript(SEE);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors, w: viewport.width };
}
const until = async (/** @type {any} */ page, /** @type {any} */ fn, ms = 10000, arg = undefined) => {
  try { await page.waitForFunction(fn, arg, { timeout: ms, polling: 50 }); return true; } catch { return false; }
};
const tid = (/** @type {any} */ page, /** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
const click = async (/** @type {any} */ page, /** @type {RegExp} */ re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(/** @type {any} */ page, /** @type {RegExp} */ who) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await click(page, who, 4000);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
async function openMatch(/** @type {any} */ page, /** @type {string} */ id) {
  await page.locator('[data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
  const btn = tid(page, `mc-open-${id}`);
  await btn.first().waitFor({ timeout: 12000 }).catch(() => {});
  if (!(await btn.count())) return false;
  await btn.click({ timeout: 5000 });
  await tid(page, "match-view").waitFor({ timeout: 10000 }).catch(() => {});
  await afterReads(page, 1800);
  return (await tid(page, "mc-board").count()) === 1;
}
/** The board's batters, in the order drawn: is he out, is he on strike, his words without the marks. */
const boxes = (/** @type {any} */ page) => page.$$eval('[data-testid="mc-board-batter"]', (/** @type {Element[]} */ els) => els.map((e) => ({ out: e.getAttribute("data-out") === "true",
  strike: e.getAttribute("data-on-strike") === "true", said: (e.textContent ?? "").replace(/on strike: |out: |●/g, "").trim(), colour: getComputedStyle(e).color })));
const cards = (/** @type {any} */ page) => page.evaluate(() => /** @type {any} */ (window).__cards ?? []);
const card = async (/** @type {any} */ page, /** @type {string} */ kind) => {
  await until(page, (/** @type {string} */ k) => (/** @type {any} */ (window).__cards ?? []).some((/** @type {any} */ c) => c.kind === k), 12000, kind);
  return (await cards(page)).find((/** @type {any} */ c) => c.kind === kind) ?? null;
};
const shot = async (/** @type {any} */ v, /** @type {string} */ name) => { if (SHOTS) { await v.page.waitForTimeout(600); await v.page.screenshot({ path: `${SHOTS}/tv-${name}-${v.w}.png` }); } };

try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const fx = await buildMatchCentreFixture(q);
  /** The log as it grows, and its fold: what the walk expects is worked out from these, never read off the page. */
  const log = [...fx.events[fx.live]];
  let n = 0;
  const send = async (/** @type {any[]} */ evs) => {
    const add = evs.map((e) => ({ ...e, innings: 1, id: `tv-walk-${++n}`, clientTs: Date.now() + n }));
    await writeEvents(q, fx.live, add, log.length);
    log.push(...add);
    return deriveMatch(log).innings[1];
  };
  const nameOf = (/** @type {string} */ id) => Object.entries(fx.players).find(([, v]) => v === id)?.[0] ?? id;

  group("From signing in: the live match, at 390 in daylight and 360 under lights");
  const views = [await phone({ width: 390, height: 844 }, "light"), await phone({ width: 360, height: 760 }, "dark")];
  for (const v of views) {
    ok(`${v.w}: signs in`, await signIn(v.page, /sarah@example\.invalid|Director/));
    ok(`${v.w}: opens the live match, and its board is drawn`, await openMatch(v.page, fx.live));
    await afterReads(v.page, 2500);
    ok(`${v.w}: a fresh load plays no card`, (await cards(v.page)).length === 0, JSON.stringify(await cards(v.page)));
  }
  const inn0 = deriveMatch(log).innings[1];
  const striker = inn0.batsmen.find((/** @type {any} */ b) => b.id === inn0.striker), other = inn0.batsmen.find((/** @type {any} */ b) => b.id === inn0.nonStriker);
  const before = await Promise.all(views.map((v) => boxes(v.page)));

  group("1. The wicket: the score at once, his card, and he in his place, greyed");
  const inn1 = await send([ball({ type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled" })]);
  const out = inn1.batsmen.find((/** @type {any} */ b) => b.id === striker.id);
  const sr = out.balls ? ((out.runs / out.balls) * 100).toFixed(1) : "–";
  for (const [i, v] of views.entries()) {
    const c = await card(v.page, "wicket");
    ok(`${v.w}: his card: WICKET, ${nameOf(striker.id)}, how he went (${JSON.stringify(c)})`, c?.person && c.title === "Wicket" && c.name === nameOf(striker.id) && c.context === out.dismissal);
    ok(`${v.w}: ...five rows, this match's figures as the fold has them`, c?.rows.join("|") === `Runs ${out.runs}|Balls ${out.balls}|Fours ${out.fours}|Sixes ${out.sixes}|Strike rate ${sr}`, c?.rows.join("|"));
    ok(`${v.w}: ...said once to a screen reader, with those figures`, (c?.said ?? "").startsWith(`Wicket. ${nameOf(striker.id)}. ${out.dismissal}. Runs ${out.runs}.`), c?.said);
    ok(`${v.w}: ...clear of the total, inside the screen, nothing under 12px, no sideways scroll (${c?.wide})`, c?.clear && c.inside && c.small === 0 && c.wide <= v.w, JSON.stringify(c));
    ok(`${v.w}: ...and the smart line says nothing while it stands`, c?.hushed !== false, JSON.stringify(c));
    ok(`${v.w}: the wickets have moved (${inn1.wickets})`, (await tid(v.page, "mc-board-wickets").innerText()).trim() === String(inn1.wickets));
    const now = await boxes(v.page), at = before[i].findIndex((b) => b.strike);
    ok(`${v.w}: he is still in his place, greyed, with his final figures (${JSON.stringify(now)})`, before[i].length === 2 && now.length === 2 && at >= 0 && now[at].out
       && now[at].said === `${nameOf(striker.id)} ${out.runs} (${out.balls})` && now[at].colour !== now[1 - at].colour);
    ok(`${v.w}: ...and the other batter has not moved`, !now[1 - at].out && now[1 - at].said === before[i][1 - at].said && now[1 - at].said.startsWith(nameOf(other.id)));
    await shot(v, "wicket");
  }
  for (const [i, v] of views.entries()) {
    ok(`${v.w}: the card goes after about six seconds`, await until(v.page, () => !document.querySelector('[data-testid="mc-moment"]'), 9000));
    const at = before[i].findIndex((b) => b.strike);
    ok(`${v.w}: ...and he is still there, greyed, for as long as the next batter takes`, (await boxes(v.page))[at]?.out === true);
    const row = await tid(v.page, "mc-board-last-wicket").innerText().catch(() => "");
    ok(`${v.w}: the board's last-wicket row has him, in the scorecard's words`, row.includes(`${nameOf(striker.id)} ${out.dismissal} ${out.runs} (${out.balls})`), row);
    // One home for each fact: over three turns of the line, it never names him again.
    const seen = new Set();
    for (let k = 0; k < 20; k++) { seen.add(await tid(v.page, "mc-board-insight-line").innerText().catch(() => "")); await v.page.waitForTimeout(150); }
    ok(`${v.w}: ...so the smart line does not say him again (${JSON.stringify([...seen])})`, ![...seen].some((l) => l.includes(nameOf(striker.id)) || /^Last wicket:/.test(l.replace(/^Insight[^:]*:\s*/, ""))));
  }

  group("2. The next batter is named: his card, and his name in the same place");
  const nextId = inn0.squad?.map((/** @type {any} */ p) => p.id).find((/** @type {string} */ id) => !inn1.batsmen.some((/** @type {any} */ b) => b.id === id))
    ?? fx.players["H Ndlovu"];
  const inn2 = await send([batters({ striker: nextId })]);
  const place = inn2.batsmen.findIndex((/** @type {any} */ b) => b.id === nextId) + 1;
  for (const [i, v] of views.entries()) {
    const c = await card(v.page, "new_batter");
    ok(`${v.w}: his card: NEW BATTER, ${nameOf(nextId)}, "In at No. ${place}", and nothing of another match (${JSON.stringify(c)})`, c?.person && c.title === "New batter" && c.name === nameOf(nextId)
       && c.context === `In at No. ${place}` && c.rows.length === 0 && c.clear && c.small === 0 && c.wide <= v.w);
    const at = before[i].findIndex((b) => b.strike);
    ok(`${v.w}: his name takes the same place, on 0 (0); nobody is greyed`, await until(v.page, (/** @type {any} */ a) => { const b = [...document.querySelectorAll('[data-testid="mc-board-batter"]')];
      return b.length === 2 && !b.some((e) => e.hasAttribute("data-out")) && (b[a.at].textContent ?? "").replace(/on strike: |●/g, "").trim() === `${a.name} 0 (0)`; }, 8000, { at, name: nameOf(nextId) }), JSON.stringify(await boxes(v.page)));
    ok(`${v.w}: ...and the other batter never moved`, (await boxes(v.page))[1 - at].said === before[i][1 - at].said);
    await shot(v, "new-batter");
  }
  for (const v of views) await until(v.page, () => !document.querySelector('[data-testid="mc-moment"]'), 8000);

  group("3. The over ends and a bowler comes on for the first time: his card");
  // Two balls are left in the over (it stood at 4.3; the wicket was its fourth): a dot and a single.
  await send([ball({ value: 0 }), ball({ value: 1 })]);
  const fresh = inn2.bowlingSquad?.map((/** @type {any} */ p) => p.id).find((/** @type {string} */ id) => !inn2.bowlers.some((/** @type {any} */ b) => b.id === id)) ?? fx.players["K Mthembu"];
  const inn3 = await send([bowler({ bowler: fresh })]);
  ok("the fold has the over ended and him named", inn3.balls === 30 && inn3.bowler === fresh, `${inn3.balls} ${inn3.bowler}`);
  for (const v of views) {
    const c = await card(v.page, "new_bowler");
    ok(`${v.w}: his card: NEW BOWLER, ${nameOf(fresh)}, "Into the attack", no rows before he has bowled (${JSON.stringify(c)})`, c?.person && c.title === "New bowler" && c.name === nameOf(fresh)
       && c.context === "Into the attack" && c.rows.length === 0 && c.clear && c.small === 0 && c.wide <= v.w);
    await shot(v, "new-bowler");
  }
  for (const v of views) await until(v.page, () => !document.querySelector('[data-testid="mc-moment"]'), 8000);

  group("4. The smart line answers a four");
  const inn4 = await send([ball({ value: 4 })]);
  const fours = inn4.ballLog.filter((/** @type {any} */ b) => boundaryHit(b) === 4).length, sixes = inn4.ballLog.filter((/** @type {any} */ b) => boundaryHit(b) === 6).length;
  const want = `${fours} ${fours === 1 ? "four" : "fours"}${sixes ? ` and ${sixes} ${sixes === 1 ? "six" : "sixes"}` : ""} this innings`;
  for (const v of views) {
    // A batter or the stand within ten of a landmark comes before it; otherwise it is the first thing the line says.
    const seen = new Set();
    for (let k = 0; k < 130 && !seen.has(want); k++) { seen.add((await tid(v.page, "mc-board-insight-line").innerText().catch(() => "")).replace(/^Insight[^:]*:\s*/, "")); await v.page.waitForTimeout(150); }
    ok(`${v.w}: "${want}" (${JSON.stringify([...seen])})`, seen.has(want));
    ok(`${v.w}: ...and no card but the four's beat came with it`, (await cards(v.page)).map((/** @type {any} */ c) => c.kind).join() === "wicket,new_batter,new_bowler,four", (await cards(v.page)).map((/** @type {any} */ c) => c.kind).join());
    ok(`${v.w}: no sideways scroll at the end (${await v.page.evaluate(() => document.documentElement.scrollWidth)})`, await v.page.evaluate(() => document.documentElement.scrollWidth) <= v.w);
    ok(`${v.w}: no console errors`, v.errors.length === 0, v.errors.join(" | "));
    await shot(v, "four");
    await v.ctx.close();
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", /** @type {any} */ (e)?.stack ?? e);
} finally {
  await browser.close();
  apiProc.kill();
  web.close();
  await pool.end();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\nTV GRAPHICS (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
