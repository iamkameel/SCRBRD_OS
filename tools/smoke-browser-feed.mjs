#!/usr/bin/env node
/**
 * NEWS ON THE FIRST SCREEN, as each person meets it on a phone at 390 (docs/design/NEWSFEED.md slices 1 and 2).
 *
 * Slice 1, the platform: the owner signs in and lands on Platform; News is under the sections that hold something and
 * over the grey lines; "Northridge College joined" says who wrote it and lands on Schools; Health, the switches and
 * the support sessions are where they were; a log that cannot be read is said with Retry, and then nothing says
 * "nothing new"; and with nothing new, the quiet sentence.
 *
 * Slice 2, Today: a coach on a day with no match is led by the News (Last time out, Next with the answers so far,
 * Training), a tap on it is the fixture and back is Today; on his match day the Board and Needs you are first and
 * have not moved, the News under them; a read that fails is said with Retry and never "Nothing new"; a finance clerk,
 * somebody asking about one boy and a union's selector have the one sentence and no error; a spectator's three
 * headlines open; "All news" has SCRBRD's own items beside the posts. And every seeded person who lands on a screen
 * with News, with a notice of each kind that may never be listed in his bell: none of it is in any feed.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-feed.mjs
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { sqlAgo } from "./walk-fixture.mjs";
import { HIL, scoreInnings, writeEvents } from "./fixture-matchcentre.mjs";
import { deriveInnings, sealInnings, voidEvent } from "@scrbrd/scoring";

refuseUnlessLocal("smoke-browser-feed");
const WEB_PORT = port(4519), API_PORT = port(8994), API = `http://127.0.0.1:${API_PORT}`, WEB = `http://localhost:${WEB_PORT}/`;
const SHOTS = process.env.BROWSER_FEED_SHOTS;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d === "" ? "" : `— ${(typeof d === "string" ? d : JSON.stringify(d)).replace(/\s+/g, " ").slice(0, 500)}`); } };
const group = (t) => console.log("\n" + t);

const srv = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-feed-walk", WEB_ORIGIN: WEB.slice(0, -1), PUBLIC_PAGES: "" }, stdio: "ignore" });
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  // The app and the API at one address, as it is deployed: only then does the app ask the public page.
  if (url.startsWith("/api/")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await fetch(`${API}${req.url}`, { method: req.method, headers: { "content-type": "application/json", ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }); res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type }); res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const pool = new pg.Pool({ connectionString: ownerUrl(), options: "-c statement_timeout=20000" });
const q = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const see = (page, id, ms = 15000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false }); };
const errors = [];

/** Signed in, on the first screen, with the feed answered. `cut`: paths whose answer never comes. `live`: what the public page says today, with the app and the API at one address. */
async function open(email, { dark = false, desk = false, still = false, cut = null, wait = true, live = null } = {}) {
  const ctx = await browser.newContext({ colorScheme: dark ? "dark" : "light", reducedMotion: still ? "reduce" : "no-preference", ...(desk ? { viewport: { width: 1366, height: 900 } } : { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }) });
  await offline(ctx);
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(live ? WEB.slice(0, -1) : API)};`);
  const page = await ctx.newPage();
  watchReads(page);
  page.cut = cut;
  await page.route((u) => u.href.startsWith(API) && !!page.cut?.test(u.pathname), (r) => (r.request().method() === "OPTIONS" ? r.continue() : r.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"error":"error"}' })));
  if (live) await page.route("**/api/public/live", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ fixtures: live }) }));
  page.on("pageerror", (e) => errors.push(`${email}: ${e.message}`));
  await page.goto(WEB, { waitUntil: "networkidle" });
  await see(page, "login-title");
  const known = page.locator("button:not([disabled])", { hasText: email }).first();
  if (await known.count()) await known.click(); else await page.fill("#login-email", email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click();
  await tid(page, "os-main").first().waitFor({ timeout: 20000 }).catch(() => {});
  await afterReads(page, 1500);
  if (wait) await settled(page);
  return page;
}
const settled = (page) => page.locator('[data-testid="day-news"][data-feed="ready"]').first().waitFor({ timeout: 20000 }).then(() => true, () => false);
/** The feed as it is drawn: each item's lane, words, and where its block stands. */
const feed = (page) => page.evaluate(() => {
  const el = document.querySelector('[data-testid="day-news"]');
  if (!el) return null;
  const t = (n, id) => n.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
  return { top: el.getBoundingClientRect().top, text: el.textContent, quiet: t(el, "feed-quiet"), failed: t(el, "feed-failed"), all: !!el.querySelector('[data-testid="day-news-all"]'),
    items: [...el.querySelectorAll("[data-feed-lane]")].map((n) => ({ lane: n.dataset.feedLane, key: n.dataset.feedKey, match: n.dataset.matchId ?? null, word: t(n, "feed-word"), kicker: t(n, "feed-kicker"), text: t(n, "feed-text"), under: t(n, "feed-under"), by: t(n, "feed-by"), fresh: !!n.querySelector('[data-testid="feed-new"]'), door: !!n.querySelector("button") })) };
});
const topOf = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().top + (document.getElementById("os-content")?.scrollTop ?? 0) : null; }, sel);
/** Proof 7, of this block alone: 12px, 44px, nothing cut at the side, and nothing in it animating. */
async function floors(page, who) {
  const f = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="day-news"]');
    if (!el) return null;
    const small = [], short = [], wide = [];
    for (const n of el.querySelectorAll("*")) {
      const r = n.getBoundingClientRect();
      if (!r.width) continue;
      if ([...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(n).fontSize) < 12) small.push(n.textContent.slice(0, 30));
      if (n.matches("button,a") && Math.min(r.width, r.height) < 43.99) short.push(`${n.textContent.slice(0, 30)} ${r.width}x${r.height}`);
      if (r.right > innerWidth + 0.5 || r.left < -0.5) wide.push(n.textContent.slice(0, 30));
    }
    return { small, short, wide, moving: el.getAnimations({ subtree: true }).length, page: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  ok(`${who}: nothing under 12px, no tap under 44, nothing off the side, nothing moving`, f && !f.small.length && !f.short.length && !f.wide.length && !f.page && !f.moving, f);
}
const close = (page) => page.context().close();

try {
  for (let i = 0; i < 60; i++) { if (await fetch(`${API}/api/health`).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 300)); }

  // ══ Slice 1: the platform's feed ═════════════════════════════════════
  const PARTS = "health,stay,support,schools,features,log,requests,dls,roadmap,frozen,clocks";
  const partsOf = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid^="platform-part-"]')].map((e) => e.dataset.testid.slice(14)).join());
  group("── The owner, from signing in ──");
  const [who] = await q("select id from app_user where email = 'watcher@example.invalid'");
  const [owner] = await q("select id from app_user where email = 'owner@example.invalid'");
  await q("insert into school_add_request (person_id, school_name, town, job, state, decided_by, decided_at) values ($1, 'Northridge College', 'Northridge', 'office', 'added', $2, now() - interval '2 hours')", [who.id, owner.id]);
  await q("insert into school_add_request (person_id, school_name, town, job) values ($1, 'Waiting Hill School', 'Waiting Hill', 'office')", [who.id]);
  await q(`insert into control_change (kind, key, before, after, reason, changed_by, changed_at) values ('feature_flag', 'analytics', '{"enabled":false}', '{"enabled":true}', 'The pilot schools asked for the figures pages.', $1, now() - interval '3 hours')`, [owner.id]);
  {
    const page = await open("owner@example.invalid");
    ok("she lands on Platform, and News is on it", await see(page, "platform-home") && await see(page, "day-news"));
    const f = await feed(page);
    ok("three items at the most", f.items.length > 0 && f.items.length <= 3, f.items);
    const x = f.items.filter((i) => i.lane === "X");
    ok("a school joined, and every line of the platform's says who wrote it", x[0]?.text === "Northridge College joined" && x.every((i) => i.by.startsWith("SCRBRD · from the platform's record")), f.items);
    ok("a school still waiting is not news, nor is the reason for a switch", !/Waiting Hill|figures pages/.test(f.text));
    ok("every section is there, in its order", (await partsOf(page)) === PARTS, await partsOf(page));
    const tops = Object.fromEntries(await Promise.all(["platform-part-health", "platform-part-support", "platform-part-roadmap", "day-news", "platform-part-frozen"].map(async (t) => [t, await topOf(page, `[data-testid="${t}"]`)])));
    ok("News is under the sections that hold something and over the grey lines", tops["platform-part-health"] < tops["platform-part-support"] && tops["platform-part-roadmap"] < tops["day-news"] && tops["day-news"] < tops["platform-part-frozen"], tops);
    const joined = page.locator('[data-testid^="feed-open-X:"]', { hasText: "Northridge College joined" });
    await joined.scrollIntoViewIfNeeded();
    await shot(page, "owner-390");
    await floors(page, "the owner at 390");
    await joined.click();
    await page.waitForFunction(() => document.activeElement?.dataset?.testid === "platform-part-schools", null, { timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => { const r = document.querySelector('[data-testid="platform-part-schools"]').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2; }, null, { timeout: 5000 }).catch(() => {});
    const on = await page.evaluate(() => { const r = document.querySelector('[data-testid="platform-part-schools"]').getBoundingClientRect(); return { focus: document.activeElement?.dataset?.testid, seen: r.top < innerHeight && r.bottom > 0 }; });
    ok("a tap on it is on Schools", on.focus === "platform-part-schools" && on.seen, on);
    await tid(page, "day-news-all").click();
    ok("All news is the News page, and back is Platform", await see(page, "news-list") && (await page.goBack(), await see(page, "platform-home")));
    await settled(page);
    ok("what was New when she came is not New once the feed was opened", (await feed(page)).items.filter((i) => i.lane === "X").every((i) => !i.fresh), (await feed(page)).items);
    await close(page);
  }
  group("── A platform administrator ──");
  {
    const page = await open("platform@example.invalid", { dark: true, still: true });
    const f = await feed(page), parts = (await partsOf(page)).split(",");
    ok("lines only from panels on the same page", f.items.length > 0 && f.items.filter((i) => i.lane === "X").every((i) => (/joined$/.test(i.text) ? parts.includes("requests") : parts.includes("log"))), { f: f.items, parts });
    await floors(page, "a platform administrator at 390, dark, Reduce motion");
    await close(page);
    const desk = await open("platform@example.invalid", { desk: true });
    const [news, health] = await Promise.all(["day-news", "platform-part-health"].map((t) => tid(desk, t).boundingBox()));
    ok("at 1366 it has the right third, from the top", news.x > health.x + health.width && Math.abs(news.y - health.y) < 2 && news.width < health.width, { news, health });
    await shot(desk, "platform-1366");
    await floors(desk, "a platform administrator at 1366");
    await close(desk);
  }
  group("── A log that cannot be read, and a day with nothing new ──");
  {
    const page = await open("owner@example.invalid", { cut: /control-log/ });
    const f = await feed(page);
    ok("the other lines are drawn, and the one that failed is said", f.items.some((i) => i.text === "Northridge College joined") && /^The control log could not be read just now\./.test(f.failed ?? "") && !f.quiet, f);
    page.cut = null;
    await tid(page, "feed-retry").click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="feed-failed"]') && document.querySelector('[data-testid="day-news"]')?.dataset.feed === "ready", null, { timeout: 15000 }).catch(() => {});
    ok("Retry asks again, and it is there", !(await feed(page)).failed && (await feed(page)).items.length > f.items.length - 1);
    await close(page);
    await q("update school_add_request set decided_at = now() - interval '70 days', requested_at = now() - interval '71 days' where school_name = 'Northridge College'");
    await q("alter table control_change disable trigger user");
    await q("update control_change set changed_at = now() - interval '70 days' where changed_by is not null");
    await q("alter table control_change enable trigger user");
    await q("update news_post set published_at = published_at - interval '90 days', created_at = created_at - interval '90 days' where published_at is not null");
    const calm = await open("owner@example.invalid");
    const s = await feed(calm);
    ok("nothing new: one sentence, and since when", s.items.length === 0 && /^No school joined and nothing was switched since \w{3} \d/.test(s.quiet ?? "") && !s.failed, s);
    await floors(calm, "the quiet sentence");
    await close(calm);
    await q("update news_post set published_at = published_at + interval '90 days', created_at = created_at + interval '90 days' where published_at is not null");
  }

  // ══ Slice 2: Today ════════════════════════════════════════════════════
  /** One short match of Hilton's 2XI, won by ten wickets, scored and sealed as the pad would have left it. */
  const XI = Array.from({ length: 11 }, (_, i) => ({ id: `Walk Batter ${i + 1}`, name: `Walk Batter ${i + 1}` }));
  const THEM = Array.from({ length: 11 }, (_, i) => ({ id: `Walk Visitor ${i + 1}`, name: `Walk Visitor ${i + 1}` }));
  const match = async (team, opponent, at, status) => (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status) values ($1, $2, $3, ${at}, 'cricket', 'T5', 5, $4) returning id`, [HIL, team, opponent, status]))[0].id;
  const innings = (n, idp, bat, bowl, ours, tokens, target) => {
    const log = scoreInnings({ innings: n, idp, start: { battingTeam: bat, bowlingTeam: bowl, teamKey: bat, bowlingTeamKey: bowl, squad: ours ? XI : THEM, bowlingSquad: ours ? THEM : XI, overs: 5, ...(target ? { target } : {}) },
      openers: [(ours ? XI : THEM)[0].id, (ours ? XI : THEM)[1].id], order: [], attack: (ours ? THEM : XI).slice(7).map((p) => p.id), tokens });
    return log;
  };
  const sealed = (log, n, idp) => { const d = deriveInnings(log); return [...log, { ...sealInnings(d, d.endReason ?? "overs_complete"), innings: n, id: `${idp}-${n}-seal`, clientTs: Date.parse("2026-09-26T09:00:00Z") }]; };
  const score = async (id, team, opponent, idp, { half = false } = {}) => {
    const a = sealed(innings(0, idp, opponent, team, false, Array(30).fill("1")), 0, idp);
    const b = innings(1, idp, team, opponent, true, half ? ["6", "1", "0", "4"] : Array(6).fill("6"), 31);
    await writeEvents(q, id, [...a, ...(half ? b : sealed(b, 1, idp))]);
  };
  await q("delete from notification");
  await q("update news_post set published_at = published_at - interval '90 days', created_at = created_at - interval '90 days' where published_at is not null");
  const last = await match("2XI", "Northridge College 2XI", "now() - interval '13 days'", "complete");
  await score(last, "2XI", "Northridge College 2XI", "feed-last");
  const next = await match("2XI", "Oakfield College 2XI", "now() + interval '12 days'", "scheduled");
  await q("insert into training_session (school_id, team_code, title, starts_at, duration_min, session_type) values ($1, '2XI', 'Nets', now() + interval '11 days', 90, 'skills')", [HIL]);
  const boys = (await q("insert into player (school_id, team_code, full_name, squad_no, playing_role, born) select $1, '2XI', 'Walk Boy ' || n, n, 'batter', current_date - interval '17 years' from generate_series(1, 11) n returning id", [HIL])).map((r) => r.id);
  for (const [i, id] of boys.entries()) if (i < 9) await q("insert into match_availability (match_id, player_id, school_id, status) values ($1, $2, $3, $4)", [next, id, HIL, i < 7 ? "available" : "unavailable"]);

  group("── A coach, on a day with no match ──");
  // His clearance is in date, so SCRBRD has nothing to ask of him and the day is empty.
  await q(`insert into adult_clearance (person_id, school_id, kind, issued_on, expires_on, verified_by, verified_at)
    select u.id, $1, 'police_clearance', sa_today() - 30, sa_today() + 300, p.id, now() from app_user u, app_user p where u.email = 'coach2@example.invalid' and p.email = 'principal@example.invalid'`, [HIL]);
  const below = (page) => page.evaluate(() => { const y = (t) => document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect().top ?? null; return { news: y("day-news"), next: y("day-next"), board: y("day-board"), needs: y("needs-you"), out: y("day-out"), dso: y("dso-card") }; });
  {
    const page = await open("coach2@example.invalid");
    await page.waitForFunction(() => { const y = (t) => document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect().top; return y("day-news") < y("day-next"); }, null, { timeout: 12000 }).catch(() => {});
    const y = await below(page), f = await feed(page), line = (w) => f.items.find((i) => i.word === w);
    ok("the News leads, over the next fixture", y.news < y.next && y.needs == null, { y, f: f.items });
    ok("last time out, in the scorecard's words", /^Hilton College 2XI beat Northridge College 2XI by 10 wickets$/.test(line("Last time out")?.text ?? "") && line("Last time out")?.by.startsWith("SCRBRD · from the scorecard"), f.items);
    ok("what is next, and the answers so far", / · Hilton College 2XI v Oakfield College 2XI · home · in 12 days$/.test(line("Next")?.text ?? "") && line("Next")?.under === "7 yes · 2 no · 2 not yet", line("Next"));
    ok("when training starts again", /^2XI training starts again \w{3} \d/.test(line("Training")?.text ?? ""), line("Training"));
    ok("no boy is named in it", !/Walk B/.test(f.text));
    await shot(page, "coach-quiet-390");
    await floors(page, "a coach at 390");
    await page.locator(`[data-testid="feed-open-U:${next}"]`).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="os-main"]')?.dataset.page === "matches", null, { timeout: 10000 }).catch(() => {});
    const at = await page.evaluate(() => document.querySelector('[data-testid="os-main"]')?.dataset.page);
    await page.locator("#os-content").getByText(/Oakfield College/).first().waitFor({ timeout: 15000 }).catch(() => {});
    const shown = await page.locator("#os-content").innerText();
    ok("a tap on it is the fixture", at === "matches" && /Oakfield College/.test(shown), `${at} ${shown.slice(0, 300)}`);
    await shot(page, "fixture-390");
    for (let i = 0; i < 3 && (await page.evaluate(() => document.querySelector('[data-testid="os-main"]')?.dataset.page)) !== "dashboard"; i++) { await page.goBack(); await page.waitForTimeout(400); }
    ok("and back is Today", await see(page, "day-sheet"));
    await settled(page);
    await tid(page, "day-news-all").click();
    const whole = page.locator('[data-testid="news-scrbrd"][data-feed="ready"]');
    await whole.waitFor({ timeout: 15000 }).catch(() => {});
    ok("All news has SCRBRD's own items beside the posts", (await whole.locator("[data-feed-lane]").count()) > 0 && await tid(page, "news-list").count() === 1);
    await shot(page, "news-390");
    await close(page);
    const desk = await open("coach2@example.invalid", { desk: true, dark: true });
    const [news, sheet] = await Promise.all(["day-news", "day-next"].map((t) => tid(desk, t).boundingBox()));
    ok("at 1366 it has the right third", news.x >= sheet.x + sheet.width && news.width < sheet.width, { news, sheet });
    await shot(desk, "coach-quiet-1366");
    await floors(desk, "a coach at 1366, dark");
    await close(desk);
  }

  group("── A read that fails ──");
  {
    const page = await open("coach2@example.invalid", { cut: /\/match-cards/ });
    const f = await feed(page);
    ok("the other lines are drawn, and the results are said to have failed", f.items.some((i) => i.word === "Next") && /^The results could not be read just now\./.test(f.failed ?? "") && !f.quiet, f);
    page.cut = null;
    await tid(page, "feed-retry").click();
    await page.waitForFunction(() => /Last time out/.test(document.querySelector('[data-testid="day-news"]')?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
    ok("Retry reads them", /Last time out/.test((await feed(page)).text));
    await close(page);
    const none = await open("coach2@example.invalid", { cut: /\/read\/matches/ });
    const g = await feed(none);
    ok("with no fixtures read, it says so and never 'Nothing new'", /The results could not be read just now/.test(g.failed ?? "") && !g.quiet && !/Nothing new/.test(g.text), g);
    await close(none);
  }

  group("── What is taken back is gone at the next read ──");
  {
    // A fifty for a boy of the side, and the school's post: each told as the database tells them.
    await q("select milestone_notify_as($1::uuid, 'fifty', $2::uuid, 1::smallint, 52, false)", [boys[0], last]);
    const honour = (await q("select id from notification where kind = 'recognition' and subject_person_id = $1 and retracts_id is null", [boys[0]]))[0]?.id;
    const as = async (path, token, body = {}) => (await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();
    const token = (await as("/api/auth/dev-login", null, { email: "sarah@example.invalid", deviceId: "device-feed-post" })).token;
    const posted = await as("/api/news", token, { scope: "school", schoolId: HIL, title: "Walk kit day", body: "On the top field.", publish: true });
    const post = (await q("select id, published_at from news_post where title = 'Walk kit day'"))[0];
    ok("the stage: an honour is told to the side, and a post to the school", !!honour && !!post?.published_at, posted);
    const whole = async (email) => {
      const page = await open(email);
      const today = await feed(page);
      await tid(page, "day-news-all").click();
      await page.locator('[data-testid="news-scrbrd"][data-feed="ready"]').waitFor({ timeout: 15000 }).catch(() => {});
      const more = tid(page, "news-scrbrd-more");
      if (await more.count()) await more.click();
      await tid(page, "news-list").first().waitFor({ timeout: 15000 }).catch(() => {});
      const all = await page.evaluate(() => document.getElementById("os-content")?.innerText ?? "");
      await close(page);
      return { today: today?.text ?? "", all };
    };
    const before = await whole("coach2@example.invalid"), otherBefore = await whole("coach@example.invalid");
    ok("both are in his News", /Fifty for Walk Boy 1/.test(before.all) && /Walk kit day/.test(before.all), before.all.slice(0, 900));
    ok("and the result is the first one", /Hilton College 2XI beat Northridge College 2XI by 10 wickets/.test(before.all));
    // Every line he can open, opened from Today, and Back is where he was.
    {
      const page = await open("coach2@example.invalid"), went = [];
      for (let n = 0; n < 3; n++) {
        // Asked again each time: a line he has read may give its place to another.
        const now = (await feed(page)).items, key = now.find((i) => !went.some((w) => w.key === i.key))?.key;
        if (!key) break;
        await page.locator(`[data-feed-key="${key}"] button`).first().click();
        await page.waitForFunction(() => document.querySelector('[data-testid="os-main"]')?.dataset.page !== "dashboard", null, { timeout: 10000 }).catch(() => {});
        await afterReads(page, 1200);
        const at = await page.evaluate(() => document.querySelector('[data-testid="os-main"]')?.dataset.page);
        let steps = 0;
        while (steps < 3 && !(await see(page, "day-sheet", 1500))) { await page.goBack(); steps++; await page.waitForTimeout(500); }
        await settled(page);
        went.push({ key, at, steps });
      }
      ok("each line opens its page, and Back is Today", went.length === 3 && new Set(went.map((w) => w.key[0])).size === 3 && went.every((w) => w.at !== "dashboard" && w.steps >= 1 && w.steps <= 2), went);
      console.log(`    ${went.map((w) => `${w.key[0]} ${w.at} ${w.steps}`).join(" · ")}`);
      await close(page);
    }
    // The last two sixes did not happen: the chase is 24, and it ran its five overs.
    const chase = (tokens) => sealed(innings(1, "feed-last", "2XI", "Northridge College 2XI", true, tokens, 31), 1, "feed-last");
    const wrong = chase(Array(6).fill("6")), right = chase([...Array(4).fill("6"), ...Array(26).fill("0")]);
    const voids = wrong.slice(-3).reverse().map((ev, i) => voidEvent({ id: `feed-last-void-${i}`, innings: 1, clientTs: Date.now(), target: ev.id, reason: "scorer_correction" }));
    await writeEvents(q, last, [...voids, ...right.slice(wrong.length - 3).map((ev) => ({ ...ev, id: `${ev.id}-again` }))], 900);
    await q("select notification_retract($1, 'correction', true)", [honour]);
    await as(`/api/news/${post.id}/withdraw`, token);
    const after = await whole("coach2@example.invalid");
    ok("a corrected scorecard: the new result, and not the old", /Northridge College 2XI beat Hilton College 2XI by 6 runs/.test(after.all) && !/by 10 wickets/.test(after.today + after.all), after.all.slice(0, 900));
    ok("an honour taken back is gone, and its withdrawal is said to the side", !/Withdrawn/.test(before.all) && /WITHDRAWN/i.test(after.all) && /'Fifty for Walk Boy 1' was withdrawn/.test(after.all) && !/\nFifty for Walk Boy 1/.test(after.all), after.all.slice(0, 900));
    ok("a post withdrawn is gone from both", !/Walk kit day/.test(after.today + after.all));
    const other = await whole("coach@example.invalid");
    ok("another side's coach was not told of the honour, and is not told it was withdrawn", !/Walk Boy 1/.test(otherBefore.today + otherBefore.all + other.today + other.all) && !/was withdrawn/.test(other.all), other.all.slice(0, 600));
  }

  group("── The same coach, on a match day ──");
  {
    const now = await match("2XI", "Corrie College 2XI", sqlAgo("1 hour"), "live");
    await score(now, "2XI", "Corrie College 2XI", "feed-live", { half: true });
    const page = await open("coach2@example.invalid");
    await see(page, "day-board");
    await afterReads(page, 1500);
    const y = await below(page), f = await feed(page);
    ok("the board is first, the News under the day's work and over who is out", y.board < y.next && y.next < y.news && (y.out == null || y.news < y.out), y);
    ok("the News does not say the match the board shows", !f.items.some((i) => i.match === now), f.items);
    const where = (page_) => topOf(page_, '[data-testid="day-board"]');
    const with_ = await where(page);
    await page.addStyleTag({ content: '[data-testid="day-news"]{display:none!important}' });
    ok("the board stands where it would with no News at all", with_ != null && Math.abs(with_ - await where(page)) < 0.5);
    await shot(page, "coach-match-390");
    await close(page);
    await q("update match set status = 'abandoned' where id = $1", [now]);
  }

  group("── Nobody else's first screen is without it ──");
  // A selector belongs to a union, never to a school.
  const union = (await q("select id from school where kind = 'union' and lower(btrim(province)) = 'kwazulu-natal' and archived_at is null order by id limit 1"))[0]?.id
    ?? (await q("insert into school (code, name, kind, province) values ('FEEDKZN', 'Feed Walk Union', 'union', 'KwaZulu-Natal') returning id"))[0].id;
  for (const [role, email, of] of [["finance", "walk.finance@example.invalid", HIL], ["enquiry", "walk.enquiry@example.invalid", HIL], ["unionselector", "walk.selector@example.invalid", union]]) {
    const [p] = await q("insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id", [of, email, `Walk ${role}`, role]);
    await q("insert into role_assignment (person_id, role, school_id) values ($1, $2, $3)", [p.id, role, of]);
    const page = await open(email);
    const f = await feed(page);
    ok(`${role}: the one sentence, and no error`, f && f.items.length === 0 && !f.failed && f.quiet === "Nothing new. When there is a match, a result or a post, it will be here.", f);
    await floors(page, role);
    await close(page);
  }
  {
    const page = await open("walk.enquiry@example.invalid", { live: [{ id: "00000000-0000-4000-8000-00000000f00d", status: "complete", startsAt: new Date().toISOString(), home: { label: "Corrie College 1XI" }, away: { label: "Dunmore College 1XI" }, result: "Corrie College 1XI won by 12 runs" }] });
    const f = await feed(page);
    ok("with a match on the public page, he sees it as anybody does", f?.items.length === 1 && /Corrie College 1XI v Dunmore College 1XI · Corrie College 1XI won by 12 runs/.test(f.items[0].text) && f.items[0].by === "SCRBRD · from the public page", f);
    await close(page);
  }
  await q("update news_post set published_at = published_at + interval '90 days', created_at = created_at + interval '90 days' where published_at is not null");
  {
    const page = await open("spectator@example.invalid");
    const heads = await page.locator('[data-testid="day-news"] [data-testid^="news-headline-open-"]').count();
    ok("a spectator has headlines, and no more than three items", heads > 0 && (await feed(page)).items.length <= 3, heads);
    await shot(page, "spectator-390");
    await floors(page, "a spectator");
    for (let i = 0; i < heads; i++) {
      await page.locator('[data-testid="day-news"] [data-testid^="news-headline-open-"]').nth(i).click();
      ok(`headline ${i + 1} opens its post`, await see(page, "news-read"));
      await page.goBack();
      await settled(page);
    }
    await close(page);
  }

  group("── What may never be listed, for every seeded person ──");
  const kinds = ["injury", "welfare", "safeguarding", "availability", "lift", "system", "compromise"];
  // Worse than the record ever does: each is addressed to the whole school, so every one of them has it in his bell.
  for (const k of kinds) await q("insert into notification (school_id, scope_level, kind, title, body) values ($1, 'school', $2, $3, 'Quillon is out: 3 concerns.')", [HIL, k, `Quillon ${k}`]);
  await q("insert into notification (school_id, scope_level, kind, title, body) values ($1, 'school', 'fixture', 'Quillon XI is decided. Confirm the result.', 'Quillon')", [HIL]);
  await q("insert into injury (player_id, school_id, injury_type, severity, date_injured, restricted) values ('aaaaaaaa-0000-0000-0000-000000000003', $1, 'Quillon strain', 'moderate', sa_today() - 3, true)", [HIL]);
  const everyone = (await q("select distinct u.email from app_user u join role_assignment r on r.person_id = u.id and r.active where u.active and u.email not like 'walk.%' order by 1")).map((r) => r.email);
  let fed = 0;
  for (const email of everyone) {
    const page = await open(email, { wait: false });
    const has = await tid(page, "day-news").first().waitFor({ timeout: 3000 }).then(() => true, () => false);
    if (has) {
      fed++;
      await settled(page);
      const f = await feed(page);
      ok(`${email}: nothing of it, and every line says who wrote it`, f && !/Quillon|concern|injur|hurt|consent/i.test(f.text) && f.items.every((i) => i.by), f);
      if (f.all) {
        await tid(page, "day-news-all").click();
        await see(page, "news-list");
        await page.locator('[data-testid="news-scrbrd"][data-feed="ready"]').waitFor({ timeout: 8000 }).catch(() => {});
        const more = tid(page, "news-scrbrd-more");
        if (await more.count()) await more.click();
        const t = await tid(page, "news-scrbrd").allInnerTexts();
        ok(`${email}: nor in the full feed`, !/Quillon|concern|injur|hurt|consent/i.test(t.join(" ")), t);
      }
    }
    await close(page);
  }
  ok("most of them have News on the first screen", fed >= 12, fed);

  ok("no page error", errors.length === 0, errors);
} catch (e) { fail++; console.log("  ✗ threw", e?.stack ?? e); }
finally { await browser.close(); web.close(); srv.kill(); await pool.end(); }
console.log(`\n${"─".repeat(52)}\nBROWSER FEED: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
