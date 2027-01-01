#!/usr/bin/env node
/**
 * NEWS FOR A FAMILY, as a parent and a pupil meet it on a phone at 390 (docs/design/NEWSFEED.md slice 3).
 *
 * A mother of two boys at two schools, whose sides played each other on the way here: two blocks, each with its own
 * school on every line, and nothing of one boy in the other's but that one match. She opens a result and is back on
 * Home, opens a post and is back on Home; All news is child by child. How he gets there is a bus time and "Lift
 * confirmed", and never who drives. The sealed notice of her son's fifty is hers: his father has the side's own line,
 * and the boy has no more than the side's. A mother whose second link waits, or whose terms are not agreed, or whose
 * link ended since she last looked, sees nothing of that school and is told nothing of it by the feed. A pupil opens
 * the post he could only read the title of. One phone, first his and then hers: no child is kept on it. A coach who is
 * also a parent has one line at the end of Today's news. And with a notice of every kind sent to each of them alone,
 * none of it is a line.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-feed-family.mjs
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

refuseUnlessLocal("smoke-browser-feed-family");
const WEB_PORT = port(4521), API_PORT = port(8992), API = `http://127.0.0.1:${API_PORT}`, WEB = `http://localhost:${WEB_PORT}/`;
const SHOTS = process.env.BROWSER_FEED_SHOTS;
const WES = "22222222-2222-2222-2222-222222222222", REGISTRAR = "88888888-0000-0000-0000-00000000000c";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005", CELE = "aaaaaaaa-0000-0000-0000-000000000004", MKHIZE = "bbbbbbbb-0000-0000-0000-000000000001";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d === "" ? "" : `— ${(typeof d === "string" ? d : JSON.stringify(d)).replace(/\s+/g, " ").slice(0, 700)}`); } };
const group = (t) => console.log("\n" + t);

const srv = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-feed-family-walk", WEB_ORIGIN: WEB.slice(0, -1), PUBLIC_PAGES: "" }, stdio: "ignore" });
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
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
  await ctx.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  return ctx;
};
/** Signed in, on the first screen, with every block answered. `ctx`: a phone somebody has used. `cut`: paths that fail. */
async function open(email, { ctx = null, cut = null, wait = true, ...look } = {}) {
  const page = await (ctx ?? await phone(look)).newPage();
  watchReads(page);
  page.cut = cut;
  page.asked = [];
  page.on("request", (r) => { if (r.url().startsWith(API) && r.method() === "GET") page.asked.push(r.url().slice(API.length)); });
  await page.route((u) => u.href.startsWith(API) && !!page.cut?.test(u.pathname), (r) => (r.request().method() === "OPTIONS" ? r.continue() : r.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"error":"error"}' })));
  page.on("pageerror", (e) => errors.push(`${email}: ${e.message}`));
  await page.goto(WEB, { waitUntil: "networkidle" });
  await see(page, "login-title");
  await page.fill("#login-email", email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click();
  await tid(page, "os-main").first().waitFor({ timeout: 20000 }).catch(() => {});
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
/** Every "Show more" on the page, pressed. */
const more = async (page) => { for (let n = 0; n < 6 && await tid(page, "news-scrbrd-more").count(); n++) await tid(page, "news-scrbrd-more").first().click(); };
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
const match = async (o) => (await q(`insert into match (school_id, team_code, opponent, away_school_id, away_team_code, starts_at, sport, format, overs, status)
  values ($1, '1XI', $2, $3, $4, now() + $5::interval, 'cricket', 'T5', 5, $6) returning id`, [o.school, o.opponent, o.away ?? null, o.away ? "1XI" : null, o.at, o.status]))[0].id;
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
const person = async (email, name) => (await q("insert into app_user (email, name, role) values ($1, $2, 'guardian') returning id", [email, name]))[0].id;
/** A mother's link in one of its states: live, its terms not agreed, or waiting for the office. */
async function link(who, school, player, state) {
  const [a] = await q("insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, current_date - 30) returning id", [who, school]);
  const sure = state !== "pending", yes = state === "live";
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at, created_by, valid_from)
    values ($1, $2, 'parent', $3, $4, $5, $6, $7, $8, $9, current_date - 30)`, [a.id, player, sure ? "verified" : "pending", sure ? REGISTRAR : null, sure ? new Date() : null, yes ? "granted" : "pending", yes ? "popia-2026-01" : null, yes ? new Date() : null, REGISTRAR]);
  return a.id;
}
const post = (school, title, o = {}) => q(`insert into news_post (school_id, scope, team_code, title, body, author_id, published_at, created_at) select $1, $2, $3, $4, $5, id, now() - interval '5 hours', now() - interval '5 hours' from app_user where email = 'principal@example.invalid' returning id`,
  [school, o.team ? "team" : "school", o.team ?? null, title, `The whole of it: ${title.toLowerCase()}, on the top field.`]).then((r) => r[0].id);
const SECRET = "Zachariah";

try {
  for (let i = 0; i < 60; i++) { if (await fetch(`${API}/api/health`).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 300)); }
  await q("delete from notification");
  await q("update news_post set published_at = published_at - interval '90 days', created_at = created_at - interval '90 days' where published_at is not null");
  const derby = await match({ school: HIL, opponent: "Westville Boys' High 1XI", away: WES, at: "-3 days", status: "complete" });
  const lastH = await match({ school: HIL, opponent: "Corrie College 1XI", at: "-1 day", status: "complete" }), lastW = await match({ school: WES, opponent: "Dunmore College 1XI", at: "-1 day", status: "complete" });
  await score(derby, "Westville Boys' High 1XI", "fam-derby"); await score(lastH, "Corrie College 1XI", "fam-h"); await score(lastW, "Dunmore College 1XI", "fam-w");
  const nextH = await match({ school: HIL, opponent: "Oakfield College 1XI", at: "2 days", status: "scheduled" }), nextW = await match({ school: WES, opponent: "Ferndale College 1XI", at: "2 days", status: "scheduled" });
  const mum = await person("walk.mother@example.invalid", "Walk Mother"), half = await person("walk.waiting@example.invalid", "Walk Waiting");
  const hilton = await link(mum, HIL, PILLAY, "live"), westville = await link(mum, WES, MKHIZE, "live");
  await link(half, HIL, PILLAY, "live"); const waiting = await link(half, WES, MKHIZE, "pending");
  const kit = await post(HIL, "Hilton kit day"), tour = await post(WES, "Westville tour dates"); await post(HIL, "Second side only", { team: "2XI" });
  // His bus, and his confirmed seat in another family's car, with two more boys in it.
  await q("insert into trip (match_id, school_id, depart_at, pickup, driver_id) select $1, $2, (starts_at at time zone 'Africa/Johannesburg')::date::timestamp at time zone 'Africa/Johannesburg' + interval '7 hours 15 minutes', 'the Chapel car park', (select id from app_user where email = 'driver@example.invalid') from match where id = $1", [nextH, HIL]).catch(async (e) => { console.log("    (the trip has no driver:", e.message, ")");
    await q("insert into trip (match_id, school_id, depart_at, pickup) select $1, $2, (starts_at at time zone 'Africa/Johannesburg')::date::timestamp at time zone 'Africa/Johannesburg' + interval '7 hours 15 minutes', 'the Chapel car park' from match where id = $1", [nextH, HIL]); });
  await q("insert into feature_grant (key, school_id, granted, note) select 'lift_club', unnest($1::uuid[]), true, 'browser-feed-family' on conflict (key, school_id) do update set granted = true", [[HIL, WES]]);
  await q("insert into lift_policy (school_id, version, body, signed_by) select unnest($1::uuid[]), 1, repeat('Every driver signs the code before a boy is in the car. ', 6), id from app_user where email = 'principal@example.invalid'", [[HIL, WES]]);
  const [offer] = await q(`with d as (insert into lift_driver_declaration (person_id, school_id, vehicle_description, registration, seats, licence_held, insured, roadworthy, belts, code_acknowledged, policy_version, expires_on)
      select id, $1, 'silver walk car', 'ND 77', 4, true, true, true, true, true, 1, sa_today() + 300 from app_user where email = 'parent.whitfield@example.invalid' returning id, person_id)
    insert into lift_offer (school_id, match_id, team_code, leg, driver_id, declaration_id, seats, meet_kind, meet_at, fixture_starts_at)
    select $1, m.id, '1XI', 'out', d.person_id, d.id, 4, 'school', m.starts_at - interval '90 minutes', m.starts_at from d, match m where m.id = $2 returning id`, [HIL, nextH]);
  for (const [who, by] of [[PILLAY, mum], ["aaaaaaaa-0000-0000-0000-000000000002", null]])
    await q(`insert into lift_seat (offer_id, player_id, consent_by, guardian_assignment_id, guardian_link_id, requested_by, guardian_ok_version, driver_ok_version, state)
      select $1, $2, 'guardian', g.assignment_id, g.id, a.person_id, 1, 1, 'confirmed' from assignment_subject g join role_assignment a on a.id = g.assignment_id where g.player_id = $2 and ($3::uuid is null or a.person_id = $3) and a.role = 'guardian' limit 1`, [offer.id, who, by]);
  // The side is told of two marks; the sealed one is told to each mother of his who was there to be told, and his father was not.
  await q("select milestone_notify_as($1::uuid, 'fifty', $2::uuid, 1::smallint, 63, false)", [PILLAY, lastH]);
  await q("select milestone_notify_as($1::uuid, 'hundred', $2::uuid, 1::smallint, 104, false)", [CELE, lastH]);
  const tell = (to, o) => q(`insert into notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, subject_person_id, recipient_id)
    values ($1, $2, 'team', $3, 'low', $4, $5, 'news.read', false, $6, $7, $8, $9)`, [o.school ?? HIL, "1XI", o.kind, o.title, o.body, o.match ? "match" : null, o.match ?? null, o.about ?? null, to]);
  await tell(mum, { kind: "recognition", title: "R Pillay's first fifty", body: "63 v Corrie College 1XI · sealed by the scorer, 3 Mar", match: lastH, about: PILLAY });
  const users = Object.fromEntries((await q("select email, id from app_user where email in ('parent@example.invalid', 'pillay@example.invalid', 'sarah@example.invalid')")).map((r) => [r.email.split("@")[0], r.id]));
  let sent = 0;
  for (const to of [mum, users.parent, users.pillay, users.sarah]) for (const kind of KINDS) for (const title of [`${SECRET} ${kind}`, `Your lift · ${SECRET}`, `${SECRET}'s 500 career runs`])
    await tell(to, { kind, title, body: `${SECRET} is hurt, was absent, and 3 families have not agreed. sealed by the scorer`, match: nextH, about: PILLAY }).then(() => { sent++; }, () => {});
  ok("the stage: a notice of every kind is sent to each of them alone", sent >= KINDS.length * 4, sent);
  const never = (/** @type {string} */ t) => !new RegExp(`${SECRET}|hurt|injur|absent|agreed|concern|career runs|silver walk|ND 77|Whitfield|Bekker`, "i").test(t);

  group("── A mother of two, at two schools ──");
  {
    const page = await open("walk.mother@example.invalid");
    ok("she lands on Home, with News in each child's section", await see(page, "family-home") && await page.locator('[data-testid="family-home-body"] [data-testid="family-news"]').count() === 2);
    const a = await feed(page, PILLAY), b = await feed(page, MKHIZE);
    console.log(`    his: ${a.items.map((i) => `${i.lane} ${i.text}${i.under ? ` (${i.under})` : ""}`).join(" | ")}\n    the other's: ${b.items.map((i) => `${i.lane} ${i.text}`).join(" | ")}`);
    ok("three items at the most in each", [a, b].every((x) => x.items.length > 1 && x.items.length <= 3 && !x.failed), { a, b });
    ok("each says its own side and school, and only its own", a.items.every((i) => i.kicker === "1XI · Hilton College" || i.kicker === "Whole school · Hilton College") && b.items.every((i) => i.kicker === "1XI · Westville Boys' High" || i.kicker === "Whole school · Westville Boys' High"), { a: a.items, b: b.items });
    ok("nothing of one is in the other's, but the match the two schools played", a.items.filter((i) => b.items.some((j) => j.key === i.key)).every((i) => i.key === `R:${derby}`) && b.items.some((i) => i.key === `R:${derby}`) && !/Mkhize|Dunmore|Ferndale|tour/.test(a.text) && !/Pillay|Corrie|Oakfield|kit day|Bus|Lift/.test(b.text), { a: a.text, b: b.text });
    const go = a.items.find((i) => i.lane === "U");
    ok("how he gets there: the bus and the lift, in words, and nobody's name", go?.key === `U:${nextH}` && go.under === "Bus 07:15 · Lift confirmed", a.items);
    ok("the other's next match is on its card, and is not said twice", !b.items.some((i) => i.key === `U:${nextW}`), b.items);
    ok("nothing sent to her alone is a line, but her sealed notice", never(a.text + b.text), a.text + b.text);
    ok("News is under the day's work and under the notices", await page.evaluate((kid) => { const s = document.querySelector(`[data-testid="family-home-body"][data-child="${kid}"]`), y = (t) => s.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect().top ?? -Infinity; return ["next-fixture", "last-match", "notices-card", "season-card"].every((t) => y(t) < y("family-news")); }, PILLAY));
    const times = (/** @type {RegExp} */ re) => page.asked.filter((u) => re.test(u)).length;
    const asked = { posts: times(/read\/news(\?|$)/), fixtures: times(/read\/matches(\?|$)/), children: times(/read\/my_children/), trips: times(new RegExp(`read/trips\\?.*${nextH}`)), lifts: times(new RegExp(`matches/${nextH}/lifts$`)) };
    ok("no read is made twice", Object.values(asked).every((n) => n === 1), asked);
    await floors(page, "her Home at 390");
    await shot(page, "f3-parent-two-light", `[data-child="${PILLAY}"] [data-testid="family-news"]`);

    await page.locator(`[data-child="${MKHIZE}"] [data-testid="feed-open-R:${derby}"]`).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="family-home"]'), null, { timeout: 8000 }).catch(() => {});
    ok("a tap on the result is the match", /Westville Boys' High/.test(await screen(page)) && (await where(page)) === "children", await where(page));
    ok("and the phone's Back is Home", await backTo(page, "family-home") === 1);
    await settled(page);
    await page.locator(`[data-child="${PILLAY}"] [data-testid="feed-open-U:${nextH}"]`).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="family-home"]'), null, { timeout: 8000 }).catch(() => {});
    await afterReads(page, 1500);
    ok("his next match opens his fixture, where the lifts are", /Oakfield/.test(await screen(page)) && /lift/i.test(await screen(page)), await screen(page));
    ok("and back is Home", await backTo(page, "family-home") === 1);
    await settled(page);
    await page.locator(`[data-child="${MKHIZE}"] [data-testid="news-headline-open-${tour}"]`).click();
    ok("a tap on a post is the whole of it", await see(page, "news-read", 8000) && /on the top field/.test(await screen(page)), await screen(page));
    ok("and back is Home", await backTo(page, "family-home") === 1);
    await settled(page);

    await page.locator(`[data-child="${PILLAY}"] [data-testid="day-news-all"]`).click();
    ok("All news is the News page", await see(page, "news-list") && await settled(page) && (await where(page)) === "news");
    await more(page);
    const wa = await feed(page, PILLAY), wb = await feed(page, MKHIZE), list = await tid(page, "news-list").innerText();
    ok("child by child, under his own name", /^R Pillay/.test(wa?.text ?? "") && /^D Mkhize/.test(wb?.text ?? ""), { wa: wa?.text, wb: wb?.text });
    ok("her sealed notice is there, once; the side's line of the same fifty is not, and she is sent no other boy's", wa.items.filter((i) => /fifty/i.test(i.text)).map((i) => i.text).join() === "R Pillay's first fifty" && !/hundred|Cele/i.test(wa.text) && !/fifty|hundred/i.test(wb.text), wa.items.map((i) => `${i.key.slice(0, 6)} ${i.text}`));
    ok("each keeps to his own here too", !/Mkhize|Dunmore|Ferndale/.test(wa.text) && !/Pillay|Corrie|Oakfield|Cele|Bus/.test(wb.text) && never(wa.text + wb.text), { wa: wa.text, wb: wb.text });
    ok("the posts are both schools', and not another side's", /Hilton kit day/i.test(list) && /Westville tour dates/i.test(list) && !/Second side only/i.test(list), list);
    await floors(page, "All news at 390");
    await shot(page, "f3-parent-all-news-light");
    await page.locator(`[data-testid="news-child"][data-child="${MKHIZE}"] [data-testid="feed-open-R:${lastW}"]`).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="os-main"]')?.dataset.page === "fixtures", null, { timeout: 8000 }).catch(() => {});
    await afterReads(page, 1500);
    ok("a match there is his Matches, on that match", (await where(page)) === "fixtures" && /Dunmore/.test(await screen(page)), (await screen(page)).slice(0, 300));
    const steps = await backTo(page, "news-list");
    ok("back is News, and back again is Home", steps != null && await backTo(page, "family-home") != null, steps);
    // The feed was opened: what was New is not, and the phone holds a time and no child.
    await settled(page);
    ok("what was New is not New once the feed was opened", (await feed(page, MKHIZE)).items.filter((i) => i.lane === "R").every((i) => !i.fresh) && b.items.some((i) => i.fresh), (await feed(page, MKHIZE)).items);

    // ── The link ends while she is away from the phone. ──
    await q("update assignment_subject set verification_state = 'revoked', valid_until = current_date where assignment_id = $1", [westville]);
    const again = await open("walk.mother@example.invalid", { ctx: page.context() });
    const left = await screen(again), kept = await again.evaluate(() => JSON.stringify(Object.entries(localStorage)) + JSON.stringify(Object.entries(sessionStorage)));
    ok("a link that ended: one block, and nothing of that school on it", (await again.locator('[data-testid="day-news"]').count()) === 1 && !/Mkhize|Westville (?!Boys' High 1XI)|tour|Dunmore|Ferndale/.test((await feed(again)).text), (await feed(again)).text);
    ok("with one school left, no line says which", (await feed(again)).items.every((i) => !i.kicker), (await feed(again)).items);
    ok("the feed says nothing of the link", !/link|ended|office|waiting/i.test((await feed(again)).text) && !/Mkhize/.test(left), left.slice(0, 400));
    ok("the phone holds no child, no item and no post", !/Mkhize|Pillay|tour|Dunmore|beat|fifty/i.test(kept), kept.slice(0, 700));
    await tid(again, "day-news-all").click();
    await see(again, "news-list"); await settled(again);
    const gone = (await screen(again)).match(/.{0,60}(Mkhize|tour dates|Dunmore|Ferndale).{0,40}/i);
    ok("nor is it in All news", !gone, gone?.[0]);
    await close(page);
    await q("update assignment_subject set verification_state = 'verified', valid_until = null where assignment_id = $1", [westville]);
  }

  group("── A mother whose second link waits for the office, and then for her terms ──");
  {
    for (const state of ["waiting", "terms"]) {
      if (state === "terms") await q("update assignment_subject set verification_state = 'verified', verified_by = $2, verified_at = now() where assignment_id = $1", [waiting, REGISTRAR]);
      const page = await open("walk.waiting@example.invalid", { dark: true });
      const f = await feed(page);
      ok(`${state}: one block, her own boy's, and nothing of the other school`, (await page.locator('[data-testid="day-news"]').count()) === 1 && f.items.length > 0 && !/Mkhize|tour|Dunmore|Ferndale/.test(f.text) && f.items.every((i) => !i.kicker), f);
      ok(`${state}: the feed says nothing about the link`, !/link|terms|office|waiting|agree/i.test(f.text), f.text);
      await tid(page, "day-news-all").click();
      await see(page, "news-list"); await settled(page);
      const whole = await screen(page);
      ok(`${state}: nor is anything of it in All news`, /Hilton kit day/i.test(whole) && !/Mkhize|tour dates|Dunmore|Ferndale/i.test(whole) && await tid(page, "news-child").count() === 1, whole.slice(0, 1200));
      await page.goto(`${WEB}#read-${tour}`).catch(() => {});
      await close(page);
    }
  }

  group("── His other parent ──");
  {
    const page = await open("parent@example.invalid");
    const f = await feed(page);
    await tid(page, "day-news-all").click(); await see(page, "news-list"); await settled(page);
    await more(page);
    const w = await feed(page, PILLAY);
    ok("what was sent to one parent is not the other's: he has the side's own line", !/first fifty|sealed/.test(f.text + w.text) && w.items.some((i) => i.text === "Fifty for R Pillay"), w.items);
    ok("and nothing sent to him alone", never(f.text + w.text), f.text + w.text);
    await close(page);
  }

  group("── A pupil, then his mother on the same phone ──");
  {
    const ctx = await phone();
    const page = await open("pillay@example.invalid", { ctx });
    ok("News is where Posted was, once", await see(page, "pupil-home") && await tid(page, "news-card").count() === 1 && await page.locator('[data-testid="news-card"] [data-testid="day-news"]').count() === 1);
    const f = await feed(page);
    console.log(`    his own: ${f.items.map((i) => `${i.lane} ${i.text}${i.under ? ` (${i.under})` : ""}`).join(" | ")}`);
    ok("his side's result and the post are there, and no line says which school", f.items.some((i) => i.key === `R:${derby}`) && f.items.some((i) => i.key === `P:${kit}`) && f.items.every((i) => !i.kicker), f.items);
    ok("he is told of the bus and of no lift, and nothing of hers", !/Lift/.test(f.text) && !/sealed|first fifty/.test(f.text) && never(f.text), f.text);
    await floors(page, "his Home at 390");
    await shot(page, "f3-pupil-light", '[data-testid="news-card"]');
    await page.locator(`[data-testid="news-headline-open-${kit}"]`).click();
    ok("he opens the post he could only read the title of", await see(page, "news-read", 8000) && /on the top field/.test(await screen(page)));
    ok("and back is his Home", await backTo(page, "pupil-home") === 1);
    await settled(page);
    await page.locator(`[data-testid="feed-open-R:${derby}"]`).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="pupil-home"]'), null, { timeout: 8000 }).catch(() => {});
    ok("a result opens the match, and back is his Home", /Westville/.test(await screen(page)) && await backTo(page, "pupil-home") === 1);
    await settled(page);
    await tid(page, "day-news-all").click(); await see(page, "news-list"); await settled(page);
    await more(page);
    const w = await feed(page, PILLAY);
    ok("All news is his: his fifty as his side was told, a side-mate's, and nothing sent to him or to her alone", w.items.some((i) => i.text === "Fifty for R Pillay") && w.items.some((i) => i.text === "Hundred for M Cele") && !/sealed|first fifty/.test(w.text) && never(w.text) && !/Mkhize|Dunmore/.test(w.text), w.items);
    await page.locator(`[data-testid="news-child"] [data-testid="feed-open-R:${lastH}"]`).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="os-main"]')?.dataset.page === "mymatches", null, { timeout: 8000 }).catch(() => {});
    await afterReads(page, 1500);
    ok("a match there is his own Matches, on that match, and back is News", (await where(page)) === "mymatches" && /Corrie/.test(await screen(page)) && await backTo(page, "news-list") != null);
    const her = await open("walk.mother@example.invalid", { ctx });
    const k = await feed(her, PILLAY);
    ok("she signs in on the same phone: what he opened is still New to her", k.items.some((i) => i.fresh && "RU".includes(i.lane)) || (await feed(her, MKHIZE)).items.some((i) => i.fresh && i.lane === "R"), k.items);
    const keys = await her.evaluate(() => Object.entries(localStorage).filter(([n]) => /feed/.test(n)));
    ok("one time each, and no item", keys.length >= 1 && keys.every(([n, v]) => /^scrbrd\.feed\.seen\.v1:[0-9a-f-]{36}$/.test(n) && /^\d+$/.test(v)), keys);
    await ctx.close();
  }

  group("── A coach who is also a parent ──");
  {
    const page = await open("sarah@example.invalid");
    const f = await feed(page), line = tid(page, "day-news-home");
    ok("Today's news ends with one line, whose news is on Home", await line.count() === 1 && /^(K Dlamini's and D Mkhize's|D Mkhize's and K Dlamini's) news is on Home›$/.test((await line.textContent()) ?? ""), (await line.textContent().catch(() => "")) ?? "");
    ok("and nothing of the school only her child is at", !/tour|Dunmore|Ferndale/.test(f.text) && f.items.every((i) => !i.kicker) && never(f.text), f.items);
    await floors(page, "her Today at 390");
    await shot(page, "f3-coach-parent-light", '[data-testid="day-news-home"]');
    await line.click();
    ok("a tap is Home, with each child's own block", await see(page, "family-home") && await settled(page) && await page.locator('[data-testid="family-news"]').count() === 2);
    ok("and back is Today", await backTo(page, "day-sheet") === 1);
    await close(page);
  }

  group("── A read that fails, and a day with nothing ──");
  {
    const page = await open("parent@example.invalid", { cut: /\/read\/news$/ });
    const f = await feed(page);
    ok("the posts could not be read: it says so, with what did answer", f.items.length > 0 && /^The posts could not be read just now\./.test(f.failed ?? "") && !f.quiet, f);
    page.cut = null;
    await tid(page, "feed-retry").click();
    ok("Retry reads them", await page.waitForFunction(() => !document.querySelector('[data-testid="feed-failed"]') && document.querySelector('[data-testid="day-news"]')?.dataset.feed === "ready", null, { timeout: 15000 }).then(() => true, () => false));
    await close(page);
    const none = await open("parent@example.invalid", { cut: /\/read\/(matches|news)$/ });
    const g = await feed(none);
    ok("with no fixtures read, it never says Nothing new", /could not be read just now/.test(g?.failed ?? "") && !/Nothing new/.test(g?.text ?? ""), g);
    await close(none);
    await q("delete from notification"); await q("delete from news_post where id = any($1)", [[kit, tour]]); await q("update match set starts_at = starts_at - interval '90 days' where id = any($1)", [[derby, lastH, lastW]]);
    await q("update news_post set published_at = published_at - interval '90 days', created_at = created_at - interval '90 days' where published_at > now() - interval '60 days'");
    await q("delete from trip"); await q("delete from lift_offer"); await q("delete from training_session");
    const calm = await open("pillay@example.invalid", { dark: true, still: true });
    const s = await feed(calm);
    console.log(`    a quiet day: ${s.quiet ?? s.items.map((i) => `${i.word} ${i.text}`).join(" | ")}`);
    ok("nothing but what his cards say: one sentence, or what else is true", !!s.quiet === (s.items.length === 0) && !s.failed && (s.quiet == null || s.quiet.startsWith("Nothing new.")), s);
    await floors(calm, "a pupil's, dark, Reduce motion");
    await close(calm);
  }
  ok("no error on any page", errors.length === 0, errors);
} catch (e) { fail++; console.log("  ✗ the walk stopped:", e.stack?.slice(0, 900)); } finally {
  await browser.close(); web.close(); srv.kill(); await pool.end();
}
console.log("\n" + "─".repeat(52));
console.log(`BROWSER FEED, FAMILY: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
