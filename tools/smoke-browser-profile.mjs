#!/usr/bin/env node
/**
 * A player's page, from a browser (redesign slice 24c, docs/redesign/DESIGN_DIRECTION_SLICES.md §9 "24c · A
 * profile"), against the seeded schools:
 *
 *   1. THE PANEL, at 1366 (both themes). The coach of Hilton's 1st XI opens R Pillay's address: his page stands as
 *      the 320 panel beside the players list, his record beside it. Name, side and role in words; his answer for the
 *      walk's next fixture; his form, last innings first, the scorebook innings a link to its match, which opens the
 *      Match Centre on it; Set availability opens its keys. Nothing read under 12px, nothing tapped under 44px,
 *      every word clears its contrast, no sideways scroll.
 *   2. THE PAGE, at 390 (both themes). The same address is his page alone: the list is behind "All players", the
 *      page never scrolls sideways, the floors hold; "All players" leaves the address and brings the list back.
 *   3. ANOTHER SCHOOL'S COACH. Westville's coach opening R Pillay's address, and an id that names nobody, draws the
 *      shared "You can't see this page", the same words both times, with his name nowhere and no read keyed on him;
 *      at 390 too. A Westville boy's address opens his page.
 *   4. A PARENT SEES ONLY HIS OWN CHILD. D Pillay's reads behind the page (the roster and the innings) hold his son
 *      and no other boy; opening his son's address and a team-mate's leaves him in his own app at /app alike (review
 *      S1 of slice 5: a persona's app opens no staff screen by address), with the team-mate named nowhere.
 *
 * Its own fixtures, removed (or called off) at the end.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-profile.mjs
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
import { bookCard, writeBookInnings } from "./book-innings.mjs";

const WEB_PORT = port(4397);
const API_PORT = port(8947);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";      // R Pillay, Hilton 1st XI; D Pillay's son
const WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";   // a team-mate
const WES_BOY = "bbbbbbbb-0000-0000-0000-000000000001";     // a Westville boy
const NOBODY = "cccccccc-0000-4000-8000-0000000000ff";      // an id that names nobody
const made = { matches: /** @type {string[]} */ ([]) };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-profile-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
/** The floors inside his page: nothing read under 12px, nothing tapped under 44px, no word under its contrast, nothing sideways. */
async function floors(page, label) {
  const a = await narrowAudit(page, { root: '[data-testid="player-page"]' });
  ok(`${label}: his page found`, a.found);
  ok(`${label}: nothing read under 12px`, a.small.length === 0, a.small.join(" · "));
  ok(`${label}: nothing tapped under 44px`, a.tiny.length === 0, a.tiny.join(" · "));
  ok(`${label}: every word clears its contrast`, a.weak.length === 0, a.weak.join(" · "));
  ok(`${label}: nothing in it sideways or off the screen`, a.sideways.length === 0 && a.offscreen.length === 0, [...a.sideways, ...a.offscreen].join(" · "));
}

try {
  // The API this walk spawned must be listening before anybody signs in.
  for (let i = 0; i < 60; i++) { try { await fetch(`${API}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }

  // ── The walk's fixtures: his side's next, which he has answered, and an innings from a scorebook ──
  const coachId = (await q(`select id from app_user where email = 'coach@example.invalid'`))[0].id;
  const scorer = (await q(`select id from app_user where email = 'scorer@example.invalid'`))[0].id;
  const [next] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
    values ($1, '1XI', 'Profile Walk XI', now() + interval '20 hours', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]);
  made.matches.push(next.id);
  await q(`insert into match_availability (match_id, player_id, school_id, status, declared_by) values ($1, $2, $3, 'available', $4)`, [next.id, PILLAY, HIL, coachId]);
  const batters = [PILLAY, WHITFIELD, "aaaaaaaa-0000-0000-0000-000000000002", "aaaaaaaa-0000-0000-0000-000000000003",
    "aaaaaaaa-0000-0000-0000-000000000004", "aaaaaaaa-0000-0000-0000-000000000011"];
  const PLAYED = await writeBookInnings(pool, { school: HIL, startsAt: "2026-11-21 09:00+02", scorerUserId: scorer, card: bookCard(batters),
    ours: "Hilton 1XI", opponent: "Profile Book XI", squad: await q(`select id, full_name as name from player where id = any($1::uuid[])`, [batters]) });
  made.matches.push(PLAYED);
  const [pillay] = await q(`select full_name from player where id = $1`, [PILLAY]);
  const [whitfield] = await q(`select full_name from player where id = $1`, [WHITFIELD]);
  const [wesBoy] = await q(`select full_name from player where id = $1`, [WES_BOY]);

  group("1. His page at 1366: beside the list, the page he has himself");
  for (const scheme of ["dark", "light"]) {
    const c = await open(1366, `/app/players/${PILLAY}`, scheme);
    await signIn(c.page, "coach@example.invalid");
    await tid(c.page, "player-page").first().waitFor({ timeout: 15000 }).catch(() => {});
    await tid(c.page, "player-page-answer").first().waitFor({ timeout: 10000 }).catch(() => {});
    await tid(c.page, "profile-innings-row").first().waitFor({ timeout: 10000 }).catch(() => {});
    await afterReads(c.page, 1500);
    const box = await tid(c.page, "player-page").first().boundingBox().catch(() => null);
    const list = await tid(c.page, "profiles-list").first().boundingBox().catch(() => null);
    const head = await tid(c.page, "profile-head").first().boundingBox().catch(() => null), board = await tid(c.page, "passport-board").first().boundingBox().catch(() => null);
    const now = await tid(c.page, "boy-now").first().boundingBox().catch(() => null);
    ok(`${scheme}: his address opens his page`, await pageNow(c.page) === "profiles"
       && (await tid(c.page, "player-page").first().getAttribute("data-form").catch(() => null)) === "page", await pageNow(c.page));
    ok(`${scheme}: beside the players list`, !!list && !!box && list.x + list.width <= box.x + 1 && box.width <= 721, JSON.stringify({ list, box }));
    ok(`${scheme}: his banner, his board, then what his coach needs of him`, !!head && !!board && !!now && head.y < board.y && board.y + board.height <= now.y + 1, JSON.stringify({ head, board, now }));
    ok(`${scheme}: his name, his side and his role in words`, (await tid(c.page, "profile-head").locator("h1").innerText().catch(() => "")).trim() === pillay.full_name
       && /1st XI/.test(await inner(c.page, "profile-head")) && /All-rounder/.test(await inner(c.page, "boy-about")), await inner(c.page, "profile-head"));
    ok(`${scheme}: his picture is drawn, no photograph, and not his coach's to change`, await tid(c.page, "picture-change").count() === 0 && await tid(c.page, "player-page-monogram").count() === 0);
    ok(`${scheme}: nothing twice: one board, one list of honours, one of his innings`, await tid(c.page, "passport-board").count() === 1 && await tid(c.page, "passport-honours").count() === 1 && await tid(c.page, "profile-batting").count() === 1
       && await c.page.locator('[data-testid="recognition-card"], [data-testid="profile-journey"], [data-testid="player-page-figures"], [data-testid^="profile-tab-"]').count() === 0);
    ok(`${scheme}: his answer for the next fixture`, /Profile Walk XI/.test(await inner(c.page, "player-page-next"))
       && (await tid(c.page, "player-page-answer").first().getAttribute("data-status").catch(() => null)) === "available", await inner(c.page, "player-page-next"));
    const link = tid(c.page, "profile-innings-row").filter({ hasText: "Profile Book XI" }).locator("button").first();
    ok(`${scheme}: every innings, the scorebook's a way to its match`, /balls not recorded|\d+ balls?/.test(await link.innerText().catch(() => "")), await inner(c.page, "profile-batting"));
    ok(`${scheme}: no figure says a ratio, and no word is a diagnosis`, !/ratio|acute|chronic/i.test(await inner(c.page, "player-page")));
    await floors(c.page, `${scheme} @1366`);
    ok(`${scheme}: no sideways scroll`, !(await sideways(c.page)));
    if (scheme === "dark") {
      if (await tid(c.page, "player-page-set-availability").count()) {
        await tid(c.page, "player-page-set-availability").first().click({ timeout: 4000 }).catch(() => {});
        await afterReads(c.page, 1200);
        ok("Set availability opens his keys for the next fixture", await c.page.locator('[data-testid="player-page"] [data-testid="set-availability"]').count() === 1);
      } else ok("the coach of his side may set his availability", false, "no Set availability");
      await link.click({ timeout: 4000 }).catch(() => {});
      await afterReads(c.page, 2000);
      ok("an innings opens the Match Centre on that match, by its address", await pageNow(c.page) === "matches" && pathOf(c.page) === `/app/matches/${PLAYED}`, pathOf(c.page));
    }
    ok(`${scheme}: no page error`, c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  group("2. The page at 390: his page alone, the list behind All players");
  for (const scheme of ["light", "dark"]) {
    const m = await open(390, `/app/players/${PILLAY}`, scheme);
    await signIn(m.page, "coach@example.invalid");
    await tid(m.page, "player-page").first().waitFor({ timeout: 15000 }).catch(() => {});
    await afterReads(m.page, 2000);
    ok(`${scheme}: his address is his page, in its page form`, (await tid(m.page, "player-page").first().getAttribute("data-form").catch(() => null)) === "page");
    ok(`${scheme}: the list is behind All players`, !(await tid(m.page, "profiles-list").first().isVisible().catch(() => true))
       && await tid(m.page, "profiles-all-players").first().isVisible().catch(() => false));
    const box = await tid(m.page, "player-page").first().boundingBox().catch(() => null);
    ok(`${scheme}: the page fits the screen`, !!box && box.x >= 0 && box.x + box.width <= 390 + 1, JSON.stringify(box));
    ok(`${scheme}: the page never scrolls sideways`, !(await sideways(m.page)));
    await floors(m.page, `${scheme} @390`);
    const back = await tid(m.page, "profiles-all-players").first().boundingBox().catch(() => null);
    ok(`${scheme}: All players is 44px to tap`, !!back && back.height >= 43.99, JSON.stringify(back));
    await tid(m.page, "profiles-all-players").first().click({ timeout: 4000 }).catch(() => {});
    await afterReads(m.page, 1200);
    ok(`${scheme}: All players leaves his address and brings the list back`, pathOf(m.page) === "/app"
       && await tid(m.page, "profiles-list").first().isVisible().catch(() => false) && await tid(m.page, "player-page").count() === 0, pathOf(m.page));
    ok(`${scheme}: no page error`, m.errors.length === 0, m.errors.join(" | "));
    await m.ctx.close();
  }

  group("3. Another school's coach: You can't see this page, whether he exists or not");
  {
    const words = [];
    for (const [who, id] of [["R Pillay's address", PILLAY], ["an id that names nobody", NOBODY]]) {
      for (const width of [1366, 390]) {
        const w = await open(width, `/app/players/${id}`);
        await signIn(w.page, "coach.wes@example.invalid");
        await tid(w.page, "address-refused").first().waitFor({ timeout: 12000 }).catch(() => {});
        await afterReads(w.page, 1500);
        const said = (await inner(w.page, "address-refused")).replace(/\s+/g, " ").trim();
        words.push(said.replace(/Back to the players$/, "").trim());
        ok(`${who} @${width}: the can't-see screen`, /You can.t see this page/.test(said) && await tid(w.page, "player-page").count() === 0, said);
        ok(`${who} @${width}: his name nowhere on the screen`, !(await w.page.innerText("body")).includes(pillay.full_name));
        ok(`${who} @${width}: no read keyed on the id`, !w.keyed.some((u) => u.includes(id)), w.keyed.filter((u) => u.includes(id)).join(" | "));
        if (width === 390) ok(`${who} @390: the screen alone, the list behind All players`, !(await tid(w.page, "profiles-list").first().isVisible().catch(() => true)));
        ok(`${who} @${width}: no sideways scroll, no page error`, !(await sideways(w.page)) && w.errors.length === 0, w.errors.join(" | "));
        await w.ctx.close();
      }
    }
    ok("the same words whether he exists or not", new Set(words).size === 1, words.join(" || "));
    const o = await open(1366, `/app/players/${WES_BOY}`);
    await signIn(o.page, "coach.wes@example.invalid");
    await tid(o.page, "player-page").first().waitFor({ timeout: 15000 }).catch(() => {});
    await afterReads(o.page, 1500);
    ok("a boy of his own school opens his page", (await tid(o.page, "profile-head").locator("h1").innerText().catch(() => "")).trim() === wesBoy.full_name && await tid(o.page, "address-refused").count() === 0,
       await inner(o.page, "os-main"));
    await o.ctx.close();
  }

  group("4. A parent sees only his own child");
  {
    const token = await devToken("parent@example.invalid");
    const roster = await readRows(token, "players");
    ok("the roster read behind the page holds his son", roster.some((r) => r.id === PILLAY), roster.map((r) => r.id).join());
    ok("...and no other boy", roster.length > 0 && roster.every((r) => r.id === PILLAY), roster.map((r) => r.full_name).join());
    const his = await readRows(token, `innings_by_season?playerId=${PILLAY}`);
    const theirs = await readRows(token, `innings_by_season?playerId=${WHITFIELD}`);
    ok("his son's innings are his to read; a team-mate's are not", his.length > 0 && his.every((r) => r.player_id === PILLAY) && theirs.length === 0,
       `${his.length} / ${theirs.length}`);
    // Kameel, 28 Dec 2026: his highest scores, on his page for the coach of his side and on his parent's.
    const want = his.map((r) => Number(r.runs)).sort((a, b) => b - a).slice(0, 5).join();
    for (const [who, email, path, id] of [["his coach", "coach@example.invalid", `/app/players/${PILLAY}`, "passport-top-scores"], ["his parent", "parent@example.invalid", "/app", "family-top-scores"]]) {
      const t = await open(320, path, "light");
      await signIn(t.page, email);
      await tid(t.page, `${id}-row`).first().waitFor({ timeout: 25000 }).catch(() => {});
      const rows = await tid(t.page, `${id}-row`).evaluateAll((els) => els.map((e) => ({ runs: Number(e.getAttribute("data-runs")), words: (e.textContent ?? "").trim() })));
      ok(`${who} reads his highest scores, from those same innings, highest first`, rows.length > 0 && rows.map((r) => r.runs).join() === want, `${JSON.stringify(rows)} want ${want}`);
      ok("...each with who it was against, and no empty row", rows.length > 0 && rows.every((r) => /v \S/.test(r.words)), JSON.stringify(rows));
      ok("...and at 320 the page does not scroll sideways", await t.page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth) <= 0);
      await t.ctx.close();
    }
    const seen = [];
    for (const id of [PILLAY, WHITFIELD]) {
      const p = await open(390, `/app/players/${id}`, "light");
      await signIn(p.page, "parent@example.invalid");
      await afterReads(p.page, 1500);
      seen.push(`${pathOf(p.page)} ${await pageNow(p.page)}`);
      ok(`a parent opening ${id === PILLAY ? "his son's" : "a team-mate's"} address stays in his own app, at /app`, pathOf(p.page) === "/app"
         && await tid(p.page, "persona-bar").count() === 1 && await pageNow(p.page) !== "profiles" && await tid(p.page, "player-page").count() === 0, seen.at(-1));
      ok("...with the team-mate named nowhere", !(await p.page.innerText("body")).includes(whitfield.full_name));
      ok("...and no page error", p.errors.length === 0, p.errors.join(" | "));
      await p.ctx.close();
    }
    ok("his son's address and a team-mate's land alike", seen[0] === seen[1], seen.join(" | "));
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e.message);
} finally {
  await q(`delete from match_availability where match_id = any($1::uuid[])`, [made.matches]).catch(() => {});
  // A fixture with scoring rows is retired, never deleted (tools/retire-match.mjs).
  for (const p of await retireMatches(q, made.matches)) { fail++; console.log("  ✗ teardown:", p); }
  await browser.close();
  web.close();
  apiProc.kill();
  await pool.end();
}

if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\n${"─".repeat(52)}\nBROWSER PROFILE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
