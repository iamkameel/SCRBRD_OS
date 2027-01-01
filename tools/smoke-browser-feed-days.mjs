#!/usr/bin/env node
/**
 * NEWS UNDER THE DAYS, AND WITH NO SCHOOL, on a phone at 390 from signing in (docs/design/NEWSFEED.md slice 4).
 *
 * The scorer's Today, the driver's trips and the ground staff's grounds keep their work first and have News last. A
 * scorer is told what was confirmed, and on a quiet day since when nothing is new. A driver with three trips has his
 * week in a line and nobody on the bus; with none, his quiet line and the school's last post, which opens. Ground
 * staff have the week's matches on the fields they keep, the rain in the forecast, a field closed since before today
 * and never why. Somebody with no school has the public page's matches under his requests, or one honest sentence. And
 * with a notice of every kind sent to each of them alone, none of it is a line.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-feed-days.mjs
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
import { HIL, scoreInnings, writeEvents } from "./fixture-matchcentre.mjs";
import { deriveInnings, sealInnings } from "@scrbrd/scoring";
import { KINDS } from "@scrbrd/policy/notifications";

refuseUnlessLocal("smoke-browser-feed-days");
const WEB_PORT = port(4525), API_PORT = port(8989), API = `http://127.0.0.1:${API_PORT}`, WEB = `http://localhost:${WEB_PORT}/`;
const SHOTS = process.env.BROWSER_FEED_SHOTS;
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005", OVAL = "ffffffff-0000-0000-0000-000000000001";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d === "" ? "" : `— ${(typeof d === "string" ? d : JSON.stringify(d)).replace(/\s+/g, " ").slice(0, 700)}`); } };
const group = (t) => console.log("\n" + t);

const srv = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-feed-days-walk", WEB_ORIGIN: WEB.slice(0, -1), PUBLIC_PAGES: "" }, stdio: "ignore" });
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  // The app and its API at one address, as they are in the school's hands: the public page's answer is asked only then.
  if (url.startsWith("/api/")) {
    const body = []; for await (const c of req) body.push(c);
    const { host, connection, "content-length": n, ...headers } = req.headers;
    const r = await fetch(API + req.url, { method: req.method, headers, ...(body.length ? { body: Buffer.concat(body) } : {}) }).catch(() => null);
    res.writeHead(r?.status ?? 502, { "content-type": r?.headers.get("content-type") ?? "application/json" }); res.end(r ? Buffer.from(await r.arrayBuffer()) : "");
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
const shot = async (page, name, sel = null) => {
  if (!SHOTS) return;
  if (sel) { await page.locator(sel).first().evaluate((e) => { e.style.scrollMarginBottom = "96px"; e.scrollIntoView({ block: "end" }); }).catch(() => {}); await page.waitForTimeout(300); }
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  if (!name.endsWith("-light")) return;
  await page.emulateMedia({ colorScheme: "dark" }); await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name.slice(0, -5)}dark.png`) });
  await page.emulateMedia({ colorScheme: "light" }); await page.waitForTimeout(200);
};
const errors = [];
const phone = async ({ dark = false, desk = false, still = false } = {}) => {
  const ctx = await browser.newContext({ colorScheme: dark ? "dark" : "light", reducedMotion: still ? "reduce" : "no-preference", ...(desk ? { viewport: { width: 1366, height: 900 } } : { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }) });
  await offline(ctx);
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(WEB.slice(0, -1))};`);
  return ctx;
};
/** Signed in, on the first screen, with every block answered. `ctx`: a phone somebody has used. `cut`: paths that fail. */
async function open(email, { ctx = null, cut = null, live = null, wait = true, ...look } = {}) {
  const page = await (ctx ?? await phone(look)).newPage();
  watchReads(page);
  page.cut = cut;
  page.asked = [];
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/api/") && r.method() === "GET") page.asked.push(r.url().slice(WEB.length - 1)); });
  await page.route((u) => u.pathname.startsWith("/api/") && !!page.cut?.test(u.pathname), (r) => (r.request().method() === "OPTIONS" ? r.continue() : r.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"error":"error"}' })));
  if (live) await page.route("**/api/public/live", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ fixtures: live }) }));
  page.on("pageerror", (e) => errors.push(`${email}: ${e.message}`));
  await page.goto(WEB, { waitUntil: "networkidle" });
  await see(page, "login-title");
  await page.fill("#login-email", email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click();
  await page.locator('[data-testid="os-main"], [data-testid="no-school-title"]').first().waitFor({ timeout: 20000 }).catch(() => {});
  await afterReads(page, 1500);
  if (wait) await settled(page);
  return page;
}
/** Every block on the page has answered, and there is one. */
const settled = (page) => page.waitForFunction(() => { const all = [...document.querySelectorAll('[data-testid="day-news"], [data-testid="news-child"]')]; return all.length > 0 && all.every((e) => e.dataset.feed === "ready"); }, null, { timeout: 20000 }).then(() => true, () => false);
/** One block as it is drawn: a child's on Home (`id`), or the only one. */
const feed = (page, id = null) => page.evaluate((kid) => {
  const el = document.querySelector(`${kid ? `[data-testid="family-home-body"][data-child="${kid}"] ` : ""}[data-testid="day-news"]`) ?? document.querySelector(`[data-testid="news-child"][data-child="${kid}"]`);
  if (!el) return null;
  const t = (n, x) => n.querySelector(`[data-testid="${x}"]`)?.textContent ?? null;
  return { text: el.textContent, quiet: t(el, "feed-quiet"), failed: t(el, "feed-failed"), all: !!el.querySelector('[data-testid="day-news-all"]'),
    items: [...el.querySelectorAll("[data-feed-lane]")].map((n) => ({ lane: n.dataset.feedLane, key: n.dataset.feedKey, word: t(n, "feed-word"), kicker: t(n, "feed-kicker"), text: t(n, "feed-text"), under: t(n, "feed-under"), by: t(n, "feed-by"), fresh: !!n.querySelector('[data-testid="feed-new"]'), door: !!n.querySelector("button") })) };
}, id);
const where = (page) => page.evaluate(() => document.querySelector('[data-testid="os-main"]')?.dataset.page);
const screen = (page) => page.evaluate(() => document.getElementById("os-content")?.innerText ?? "");
/** Proof 7, of every block on the page: 12px, 44px, nothing cut at the side, nothing moving. */
async function floors(page, who) {
  const f = await page.evaluate(() => [...document.querySelectorAll('[data-testid="day-news"], [data-testid="news-child"]')].map((el) => {
    const small = [], short = [], wide = [];
    for (const n of el.querySelectorAll("*")) {
      const r = n.getBoundingClientRect();
      if (!r.width) continue;
      if ([...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(n).fontSize) < 12) small.push(n.textContent.slice(0, 30));
      if (n.matches("button,a") && Math.min(r.width, r.height) < 43.99) short.push(`${n.textContent.slice(0, 30)} ${r.width}x${r.height}`);
      if (r.right > innerWidth + 0.5 || r.left < -0.5) wide.push(n.textContent.slice(0, 30));
    }
    return { small, short, wide, moving: el.getAnimations({ subtree: true }).length, page: document.documentElement.scrollWidth > innerWidth + 1 };
  }));
  ok(`${who}: nothing under 12px, no tap under 44, nothing off the side, nothing moving`, f.length && f.every((x) => !x.small.length && !x.short.length && !x.wide.length && !x.page && !x.moving), f);
}
const close = (page) => page.context().close();
/** Back, by the phone's own, until this is on the page: how many steps it took, or null. */
async function backTo(page, id) {
  for (let n = 1; n <= 3; n++) { await page.goBack(); await page.waitForTimeout(500); if (await see(page, id, 2500)) return n; }
  return null;
}

// ── The stage ───────────────────────────────────────────────────────
const squad = (who) => Array.from({ length: 11 }, (_, i) => ({ id: `${who} ${i + 1}`, name: `${who} ${i + 1}` }));
const US = squad("Walk Batter"), THEM = squad("Walk Visitor");
const match = async (o) => (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status, ground_id)
  values ($1, '1XI', $2, now() + $3::interval, 'cricket', 'T5', 5, $4, $5) returning id`, [HIL, o.opponent, o.at, o.status ?? "scheduled", o.ground ?? null]))[0].id;
/** The visitors' thirty, and the home side home in the first over: won by ten wickets, both innings sealed. */
async function score(id, opponent, idp) {
  const one = (n, bat, bowl, ours, tokens, target) => {
    const log = scoreInnings({ innings: n, idp, start: { battingTeam: bat, bowlingTeam: bowl, teamKey: bat, bowlingTeamKey: bowl, squad: ours ? US : THEM, bowlingSquad: ours ? THEM : US, overs: 5, ...(target ? { target } : {}) },
      openers: [(ours ? US : THEM)[0].id, (ours ? US : THEM)[1].id], order: [], attack: (ours ? THEM : US).slice(7).map((p) => p.id), tokens });
    const d = deriveInnings(log);
    return [...log, { ...sealInnings(d, d.endReason ?? "overs_complete"), innings: n, id: `${idp}-${n}-seal`, clientTs: Date.now() }];
  };
  await writeEvents(q, id, [...one(0, opponent, "1XI", false, Array(30).fill("1")), ...one(1, "1XI", opponent, true, Array(6).fill("6"), 31)]);
}
const person = async (email, name, role) => {
  const [u] = await q("insert into app_user (email, name, role) values ($1, $2, $3) returning id", [email, name, role]);
  if (role !== "none") await q("insert into role_assignment (person_id, role, school_id) values ($1, $2, $3)", [u.id, role, HIL]);
  return u.id;
};
const post = (title) => q(`insert into news_post (school_id, scope, title, body, author_id, published_at, created_at) select $1, 'school', $2, $3, id, now() - interval '5 hours', now() - interval '5 hours' from app_user where email = 'principal@example.invalid' returning id`,
  [HIL, title, `The whole of it: ${title.toLowerCase()}, on the top field.`]).then((r) => r[0].id);
const SECRET = "Zachariah";
const never = (t) => !new RegExp(`${SECRET}|hurt|injur|absent|agreed|concern|career runs|Walk Batter|Walk Visitor|Pillay|flooded`, "i").test(t);
/** News stands under all of these. */
const under = (page, ids) => page.evaluate((list) => { const y = (t) => document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect(), n = y("day-news"); return !!n && list.every((t) => !y(t) || y(t).top < n.top); }, ids);
const once = (page, re) => page.asked.filter((u) => re.test(u)).length;

try {
  for (let i = 0; i < 60; i++) { if (await fetch(`${API}/api/health`).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 300)); }
  await q("delete from notification");
  const back = (t, c) => q(`update ${t} set ${c} = ${c} - interval '90 days' where ${c} > now() - interval '89 days' and ${c} < now()`);
  await q("update news_post set published_at = published_at - interval '90 days', created_at = created_at - interval '90 days' where published_at is not null");
  await back("match", "starts_at");
  await q("update match set starts_at = starts_at + interval '60 days' where starts_at > now()");
  const keeper = await person("walk.keeper@example.invalid", "Walk Keeper", "facilities"), alone = await person("walk.alone@example.invalid", "Walk Alone", "none");
  const ids = Object.fromEntries((await q("select email, id from app_user where email in ('scorer@example.invalid', 'driver@example.invalid')")).map((r) => [r.email.split("@")[0], r.id]));
  const [{ id: two }] = await q("insert into ground (school_id, name) values ($1, 'Walk Field 2') returning id", [HIL]);
  const won = await match({ opponent: "Corrie College 1XI", at: "-3 days", status: "complete" });
  await score(won, "Corrie College 1XI", "days-won");
  const first = await match({ opponent: "Oakfield College 1XI", at: "1 day", ground: OVAL }), wet = await match({ opponent: "Ferndale College 1XI", at: "3 days", ground: OVAL }), last = await match({ opponent: "Dunmore College 1XI", at: "4 days", ground: two });
  await match({ opponent: "Elsewhere College 1XI", at: "2 days" });
  await q("insert into match_weather (match_id, rain_chance_pct, condition) values ($1, 70, 'cloudy') on conflict (match_id) do update set rain_chance_pct = 70", [wet]);
  await q("insert into ground_closure (ground_id, closed_from, closed_to, reason) values ($1, now() - interval '2 days', now() + interval '2 days', 'flooded')", [two]);
  const kit = await post("Hilton kit day");
  for (const [m, who] of [[first, ids.driver], [wet, ids.driver], [last, ids.driver], [won, null]])
    await q("insert into trip (match_id, school_id, depart_at, pickup, driver_id, notes) select $1, $2, starts_at - interval '90 minutes', 'the Chapel car park', $3, 'Zachariah is hurt' from match where id = $1", [m, HIL, who]);
  let sent = 0;
  for (const to of [ids.scorer, ids.driver, keeper, alone]) for (const kind of KINDS) for (const title of [`${SECRET} ${kind}`, `Your lift · ${SECRET}`, `${SECRET}'s 500 career runs`, `Fifty for ${SECRET}`])
    await q(`insert into notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id)
      values ($1, '1XI', 'team', $2, 'low', $3, $4, 'news.read', false, 'match', $5, $6)`, [HIL, kind, title, `${SECRET} is hurt, was absent, and 3 families have not agreed.`, first, to]).then(() => { sent++; }, () => {});
  ok("the stage: a notice of every kind is sent to each of them alone", sent >= KINDS.length * 4, sent);

  group("── A scorer ──");
  {
    const page = await open("scorer@example.invalid");
    const f = await feed(page);
    console.log(`    ${f?.items.map((i) => `${i.lane} ${i.word ?? ""} ${i.text} (${i.by})`).join(" | ")}`);
    ok("he lands on his Today, with News under what is his to do", await see(page, "scorer-home") && await under(page, ["scorer-resume", "scorer-start", "scorer-fixtures", "scorer-past"]));
    const r = f.items.find((i) => i.key === `R:${won}`);
    ok("the match the school confirmed, in the scorecard's words", r?.word === "Confirmed" && /beat Corrie College 1XI by 10 wickets$/.test(r.text) && /^SCRBRD · from the scorecard/.test(r.by), f);
    ok("the post with it, and no match he still has to score", f.items.some((i) => i.key === `P:${kit}`) && !f.items.some((i) => i.lane === "U" || i.lane === "H") && f.items.length <= 3, f.items);
    ok("nobody's name, and nothing sent to him alone", never(f.text), f.text);
    ok("no read is made twice for it", once(page, /read\/news(\?|$)/) === 1 && once(page, /read\/matches(\?|$)/) === 1, page.asked);
    await floors(page, "his Today at 390");
    await shot(page, "f4-scorer-light", '[data-testid="day-news"]');
    await tid(page, `feed-open-R:${won}`).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="os-main"]')?.dataset.page === "matches", null, { timeout: 8000 }).catch(() => {});
    await afterReads(page, 1500);
    ok("a tap is the match, and back is his Today", /Corrie/.test(await screen(page)) && await backTo(page, "scorer-home") != null);
    await close(page);
  }

  group("── A driver ──");
  {
    const page = await open("driver@example.invalid");
    const f = await feed(page);
    console.log(`    ${f?.items.map((i) => `${i.lane} ${i.text} (${i.by})`).join(" | ")}`);
    ok("he lands on his trips, with News under them", await see(page, "dayof-driver") && await under(page, ["driver-trip-upcoming"]) && await tid(page, "driver-trip-upcoming").count() === 3);
    const t = f.items.find((i) => i.lane === "T");
    ok("his week in a line: how many, and when the first leaves", /^3 trips this week · first leaves (today|tomorrow|\w{3}) \d\d:\d\d$/.test(t?.text ?? "") && t.by === "SCRBRD · from the trips", f);
    ok("and the school's post; no match, no result, and nobody on the bus", f.items.map((i) => i.lane).join() === "T,P" && never(f.text), f.items);
    ok("no read is made twice for it", once(page, /read\/news(\?|$)/) === 1 && once(page, /read\/trips(\?|$)/) === 1, page.asked);
    await floors(page, "his trips at 390");
    await shot(page, "f4-driver-light", '[data-testid="day-news"]');
    await close(page);
    await q("delete from trip where driver_id = $1", [ids.driver]);
    await q("update news_post set published_at = now() - interval '40 days', created_at = now() - interval '40 days' where id = $1", [kit]);
    const none = await open("driver@example.invalid", { dark: true });
    const g = await feed(none);
    ok("with no trips, his own quiet line stays, and under it the school's last post, however old", /No trips for you yet/.test(await screen(none)) && g.items.length === 1 && g.items[0].key === `P:${kit}` && !g.quiet, g);
    await floors(none, "his trips, dark");
    await tid(none, `news-headline-open-${kit}`).click();
    ok("it opens, and back is his trips", await see(none, "news-read", 8000) && /on the top field/.test(await screen(none)) && await backTo(none, "dayof-driver") === 1);
    await settled(none);
    ok("read, it is still there and no longer New", (await feed(none)).items.length === 1 && !(await feed(none)).items[0].fresh, await feed(none));
    await close(none);
    await q("update news_post set published_at = now() - interval '5 hours', created_at = now() - interval '5 hours' where id = $1", [kit]);
  }

  group("── Ground staff ──");
  {
    const page = await open("walk.keeper@example.invalid");
    const f = await feed(page);
    console.log(`    ${f?.items.map((i) => `${i.lane} ${i.word ?? ""} ${i.text}${i.under ? ` (${i.under})` : ""}`).join(" | ")}`);
    ok("he lands on his grounds, with News last", await see(page, "dayof-groundskeeper") && await under(page, ["gk-week", "gk-ground", "gk-quiet", "gk-no-fixtures"]));
    const g = f.items.find((i) => i.key === "G:week");
    ok("the week on the fields he keeps, and the rain the forecast gives", g?.text === "3 matches on your fields this week" && /^Rain likely \w{3}, 70 in 100$/.test(g.under ?? "") && g.by === "SCRBRD · from the fixture list and the forecast", f);
    ok("the field closed since before today, and never why", f.items.some((i) => /^Walk Field 2 can't be played on since \w{3} \d+ \w{3}/.test(i.text)) && !/flooded/.test(f.text), f.items);
    ok("fields and matches, and no boy; a match that is not on his fields is not here", never(f.text) && !/Elsewhere/.test(f.text) && f.items.every((i) => "GCUP".includes(i.lane)), f.items);
    ok("no read is made twice for it", ["news", "matches", "weather", "grounds"].every((r) => once(page, new RegExp(`read/${r}(\\?|$)`)) === 1) && once(page, new RegExp(`grounds/${two}/closures`)) === 1, page.asked);
    await floors(page, "his grounds at 390");
    await shot(page, "f4-grounds-light", '[data-testid="day-news"]');
    await close(page);
    const wetless = await open("walk.keeper@example.invalid", { cut: /\/read\/weather$/, dark: true });
    const w = await feed(wetless);
    ok("a forecast that could not be read is said, with what did answer", w.items.some((i) => i.key === "G:week" && !i.under) && /^The forecast could not be read just now\./.test(w.failed ?? ""), w);
    wetless.cut = null;
    await tid(wetless, "feed-retry").click();
    ok("and Retry reads it", await wetless.waitForFunction(() => /Rain likely/.test(document.querySelector('[data-testid="day-news"]')?.textContent ?? ""), null, { timeout: 15000 }).then(() => true, () => false));
    await floors(wetless, "his grounds, dark");
    await close(wetless);
    await q("update match set starts_at = starts_at + interval '20 days' where id = any($1)", [[first, wet, last]]);
    await q("delete from ground_closure where ground_id = $1", [two]);
    await q("delete from news_post where id = $1", [kit]);
    const calm = await open("walk.keeper@example.invalid", { still: true });
    const c = await feed(calm);
    ok("nothing on his fields this week: the next match there", c.items.length >= 1 && c.items[0].key === `U:${first}` && c.items[0].word === "Next" && /in 21 days$/.test(c.items[0].text), c);
    await floors(calm, "a quiet week, Reduce motion");
    await close(calm);
  }

  group("── A scorer's quiet day, and a driver's with nothing at all ──");
  {
    await q("update match set starts_at = starts_at - interval '20 days' where id = $1", [won]);
    const page = await open("scorer@example.invalid");
    const f = await feed(page);
    ok("nothing new, and since when", f.items.length === 0 && /^Nothing new since \w{3} \d+ \w{3}( \d{4})?\.$/.test(f.quiet ?? ""), f);
    page.cut = /\/read\/news$/;
    await close(page);
    const lost = await open("scorer@example.invalid", { cut: /\/read\/news$/ });
    const l = await feed(lost);
    ok("the posts could not be read: that, and never Nothing new", /^The posts could not be read just now/.test(l.failed ?? "") && !l.quiet, l);
    await close(lost);
    const none = await open("driver@example.invalid");
    ok("no trips and no post: the one sentence", (await feed(none)).quiet === "Nothing new. When there is a match, a result or a post, it will be here.", await feed(none));
    await close(none);
  }

  group("── Somebody with no school ──");
  {
    const at = new Date().toISOString(), side = (label) => ({ label });
    const live = [{ id: "o1", status: "live", startsAt: at, home: side("Northridge College 1XI"), away: side("Ashdown College 1XI"), striker: `${SECRET} V` }, { id: "o2", status: "complete", startsAt: at, home: side("Birchwood College 1XI"), away: side("Oakfield College 1XI"), result: "Birchwood College 1XI won by 12 runs" },
      { id: "o3", status: "scheduled", startsAt: at, home: side("Ferndale College 1XI"), away: side("Dunmore College 1XI") }, { id: "o4", status: "abandoned", startsAt: at, home: side("Corrie College 1XI"), away: side("Zeta College 1XI") }];
    const page = await open("walk.alone@example.invalid", { live });
    const f = await feed(page);
    console.log(`    ${f?.items.map((i) => `${i.word} ${i.text}`).join(" | ")}`);
    ok("he lands on his own page: the form, his requests, then what schools on SCRBRD play today", await see(page, "no-school-title") && await under(page, ["join-school", "no-school-requests"]) && /^From schools on SCRBRD/.test(f?.text ?? ""));
    ok("three, at team level, by the public page, and nobody in them", f.items.length === 3 && f.items.every((i) => i.lane === "O" && i.by === "SCRBRD · from the public page" && !i.door) && f.items.some((i) => i.text === "Birchwood College 1XI v Oakfield College 1XI · Birchwood College 1XI won by 12 runs") && never(f.text), f.items);
    await floors(page, "his page at 390");
    await shot(page, "f4-no-school-light", '[data-testid="day-news"]');
    await tid(page, "open-news-more").click();
    ok("the rest is a tap away", (await feed(page)).items.length === 4);
    ok("it is asked once, and asked as anybody", once(page, /public\/live/) === 1, page.asked);
    await close(page);
    const none = await open("walk.alone@example.invalid", { dark: true });
    const g = await feed(none);
    ok("with no public page: the one sentence", g.quiet === "Nothing here yet. When a school adds you, its news will be here." && !g.failed, g);
    await floors(none, "his page, dark");
    await shot(none, "f4-no-school-quiet-dark", '[data-testid="day-news"]');
    await close(none);
    const lost = await open("walk.alone@example.invalid", { cut: /\/public\/live$/ });
    ok("a public page that did not answer is said", /^The public page could not be read just now/.test((await feed(lost)).failed ?? "") && !(await feed(lost)).quiet, await feed(lost));
    await close(lost);
  }
  ok("no error on any page", errors.length === 0, errors);
} catch (e) { fail++; console.log("  ✗ the walk stopped:", e.stack?.slice(0, 900)); } finally {
  await browser.close(); web.close(); srv.kill(); await pool.end();
}
console.log("\n" + "─".repeat(52));
console.log(`BROWSER FEED, THE DAYS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
