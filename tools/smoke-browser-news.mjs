#!/usr/bin/env node
/**
 * The Newsfeed's masthead and filters (Stitch slice 34, views/NewsView.jsx,
 * lib/newsFilters.js), from a browser, on the seed's people. The posts are
 * the walk's own, invented. What it proves:
 *
 *   1. THE MASTHEAD AND THE FILTERS at 1366 and 390, light and dark: the day,
 *      the paper's name, All / My school / My team on 44px targets, nothing
 *      under 12px, no sideways scroll, and the cards still rising in (and not
 *      with reduced motion).
 *   2. EACH FILTER SHOWS ONLY THE READER'S OWN POSTS, for three readers: the
 *      2nd XI coach, a 1st XI pupil, and a director of sport who coaches the
 *      U16B and is a parent at Westville (her My team is the U16B's and her
 *      boy's side's, not every side she can read). No filter ever shows a
 *      post the reader's All does not.
 *   3. PUBLISHING still works for a reader allowed to: the coach posts to his
 *      side from the masthead's button, and the post is on his feed and
 *      under My team, written as him. The deep link (#read-<id>) opens and
 *      the back button closes it.
 *   4. A READER NOT ALLOWED to post has no button: the pupil on the Newsfeed;
 *      a parent, who is offered no Newsfeed at all (the posts reach him as
 *      notices), finds none anywhere.
 *   5. SIGNED OUT, the home page's news (/api/public/news, db/83) shows the
 *      side's approved post and no pupil's name: a post naming a boy is
 *      refused at approval, and none of the seed's players' names is on the
 *      page or in the public read.
 *
 *   pnpm build
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-browser-news.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const PORT = port(8964);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const PHONE = { width: 390, height: 844 }, DESK = { width: 1366, height: 900 };

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => {
  if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 400)}`); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "browser-news-secret", WEB_ORIGIN: BASE,
         PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "browser-news-pseudonyms-0123456789abcdef", PUBLIC_TRUST_PROXY_HOPS: "1",
         SERVE_CLIENT: "apps/web/dist" },
  stdio: ["ignore", "pipe", "pipe"],
});
/** @type {string[]} */
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

const owner = new pg.Pool({ connectionString: ownerUrl() });
const app = new pg.Pool({ connectionString: appUrl() });
const q = async (/** @type {string} */ t, /** @type {unknown[]} */ p = []) => (await owner.query(t, p)).rows;
/** SQL as one person, through the application role, as the API runs it. */
async function as(/** @type {string} */ user, /** @type {string} */ text, /** @type {unknown[]} */ params = []) {
  const c = await app.connect();
  try {
    await c.query("BEGIN");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.device_id', 'browser-news', true)", [user]);
    const r = (await c.query(text, params)).rows;
    await c.query("COMMIT");
    return r;
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
}
/** @param {string} path @param {{ method?: string, token?: string, body?: unknown }} [o] */
const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const tokenOf = async (/** @type {string} */ email) =>
  /** @type {string} */ ((await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: `device-news-${email}` } })).body?.token);

const browser = await chromium.launch({ ...launchOptions() });
let ipN = 0;

/** Signed in at /app as `email`, on the Newsfeed, at this width and scheme. */
async function reader(/** @type {string} */ email, /** @type {{width: number, height: number}} */ viewport, /** @type {"light" | "dark"} */ scheme) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, extraHTTPHeaders: { "x-forwarded-for": `10.86.0.${++ipN}` },
    ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  /** @type {string[]} */ const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
  await page.goto(`${BASE}/app`, { waitUntil: "networkidle", timeout: 20000 });
  await page.getByRole("button", { name: /Get Started|Log In|Sign in/ }).first().click({ timeout: 3000 }).catch(() => {});
  await page.locator("#login-email").fill(email, { timeout: 8000 });
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  await page.waitForFunction(() => /Match Centre|Dashboard|Newsfeed|Today|Matches|Family/i.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  await afterReads(page, 3000).catch(() => {});
  const bar = await destLocator(page, "news");
  await bar.click({ timeout: 6000 }).catch(() => {});
  await page.waitForSelector('[data-testid="news-masthead"]', { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('[data-testid="news-list"] article', { timeout: 10000 }).catch(() => {});
  await afterReads(page, 3000).catch(() => {});
  return { ctx, page, errors };
}
const tid = (/** @type {import("playwright-core").Page} */ page, /** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
/** The post ids on the feed, in order. */
const idsOn = (/** @type {import("playwright-core").Page} */ page) =>
  page.$$eval('[data-testid="news-list"] article[data-testid^="news-"]', (els) => els.map((e) => String(e.getAttribute("data-testid")).slice(5)));
/** Press a filter and wait for its pressed state. */
async function press(/** @type {import("playwright-core").Page} */ page, /** @type {string} */ key) {
  await tid(page, `news-filter-${key}`).click({ timeout: 4000 });
  await page.waitForFunction((k) => document.querySelector(`[data-testid="news-filter-${k}"]`)?.getAttribute("aria-pressed") === "true", key, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(150);
}
/**
 * The floors inside `sel`: visible text 12px or more (outside drawings and
 * what is hidden from assistive technology), every button 44px tall and
 * named, and no sideways scroll on the page.
 */
const floors = (/** @type {import("playwright-core").Page} */ page, /** @type {string} */ sel) => page.evaluate((s) => {
  const out = [];
  for (const root of document.querySelectorAll(s)) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.nodeValue?.trim() || el.closest("svg, .sr-only, [aria-hidden=true]")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 12) out.push(`${size}px "${n.nodeValue.trim().slice(0, 30)}"`);
    }
    for (const c of root.querySelectorAll("button, a[href]")) {
      if (c.closest("[aria-hidden=true]")) continue;
      const r = c.getBoundingClientRect();
      if (r.height && Math.round(r.height) < 44) out.push(`${r.height.toFixed(1)}px tall: ${(c.textContent ?? "").trim().slice(0, 30)}`);
      if (!(c.getAttribute("aria-label") || c.textContent || "").trim()) out.push("a control with no name");
    }
  }
  if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`sideways scroll: ${document.documentElement.scrollWidth} > ${window.innerWidth}`);
  return out;
}, sel);
const MASTHEAD_AND_FILTERS = '[data-testid="news-masthead"], [data-testid="news-filters"], [data-testid="news-list"]';

/** The masthead's parts and the three filters, as `label` reads them. */
async function mastheadAt(/** @type {import("playwright-core").Page} */ page, /** @type {string} */ label, /** @type {string[]} */ want) {
  const title = (await tid(page, "news-masthead-title").innerText().catch(() => "")).trim();
  const date = (await tid(page, "news-masthead-date").innerText().catch(() => "")).trim();
  ok(`${label}: the masthead names the paper and the day`, title === "Newsfeed" && /^[A-Z]+DAY \d{1,2} [A-Z]+ \d{4}$/i.test(date), `${title} | ${date}`);
  const keys = await page.$$eval('[data-testid="news-filters"] [data-testid^="news-filter-"]', (els) => els.map((e) => String(e.getAttribute("data-testid")).slice(12)));
  ok(`${label}: the filters are ${want.join(", ")}, in that order, All pressed`, JSON.stringify(keys) === JSON.stringify(want)
     && (await tid(page, "news-filter-all").getAttribute("aria-pressed")) === "true", keys);
  const labels = await page.$$eval('[data-testid="news-filters"] [data-testid^="news-filter-"]', (els) => els.map((e) => (e.textContent ?? "").replace(/\d+$/, "").trim()));
  ok(`${label}: ...worded All, My school, My team (no Saved)`, labels.every((l) => ["All", "My school", "My team"].includes(l)) && !/Saved/.test(labels.join()), labels);
  // NEWS_SHOTS=<dir>: a picture of each width and scheme, for review; nothing is asserted on it.
  if (process.env.NEWS_SHOTS) await page.screenshot({ path: `${process.env.NEWS_SHOTS}/${label.replace(/[^a-z0-9]+/gi, "-")}.png` }).catch(() => {});
  const f = await floors(page, MASTHEAD_AND_FILTERS);
  ok(`${label}: nothing under 12px, nothing tapped under 44px, no sideways scroll`, f.length === 0, f.slice(0, 5));
}

/**
 * Every filter against what the reader holds: All is the feed; each filter
 * a subset of it; My school the posts of his schools; My team the posts to
 * `sides` (school|TEAM), or to any side at `familySchools`.
 */
async function filtersHold(/** @type {import("playwright-core").Page} */ page, /** @type {string} */ label,
  /** @type {{ schools: string[], sides: string[], familySchools?: string[], mustTeam?: string[], mustNotTeam?: string[] }} */ want) {
  const all = await idsOn(page);
  const rows = all.length ? await q(`select id::text, scope, school_id::text, team_code from news_post where id = any($1::uuid[])`, [all]) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  ok(`${label}: All is the whole feed (${all.length} posts)`, all.length > 0 && rows.length === all.length, all.length);
  /** @type {Record<string, string[]>} */ const seen = {};
  for (const key of ["school", "team"]) {
    if (!(await tid(page, `news-filter-${key}`).count())) continue;
    await press(page, key);
    seen[key] = await idsOn(page);
    const count = Number(((await tid(page, `news-filter-${key}`).innerText().catch(() => "")).match(/(\d+)\s*$/) ?? [])[1]);
    ok(`${label}: ${key === "school" ? "My school" : "My team"}'s count is what it shows`, count === seen[key].length, `${count} vs ${seen[key].length}`);
    ok(`${label}: ...and shows nothing All does not`, seen[key].every((id) => all.includes(id)), seen[key]);
  }
  if (seen.school) {
    const expect = all.filter((id) => want.schools.includes(byId.get(id)?.school_id));
    ok(`${label}: My school is exactly his schools' posts, no league post`, JSON.stringify(seen.school) === JSON.stringify(expect)
       && seen.school.every((id) => byId.get(id)?.scope !== "competition"), { shown: seen.school.length, expect: expect.length });
  }
  if (seen.team) {
    const mine = (/** @type {any} */ r) => r?.scope === "team" && (want.sides.includes(`${r.school_id}|${r.team_code}`) || (want.familySchools ?? []).includes(r.school_id));
    const expect = all.filter((id) => mine(byId.get(id)));
    ok(`${label}: My team is exactly his sides' posts`, JSON.stringify(seen.team) === JSON.stringify(expect), { shown: seen.team, expect });
    for (const id of want.mustTeam ?? []) ok(`${label}: ...including ${id.slice(0, 8)}`, seen.team.includes(id));
    for (const id of want.mustNotTeam ?? []) ok(`${label}: ...and not ${id.slice(0, 8)}, another side's`, !seen.team.includes(id) && all.includes(id), { inAll: all.includes(id) });
  }
  await press(page, "all");
  ok(`${label}: All again shows everything`, JSON.stringify(await idsOn(page)) === JSON.stringify(all));
  return { all, seen };
}

/** Every word of every player's name the database holds, of four letters or more. */
let NAMES = /** @type {string[]} */ ([]);
const namesIn = (/** @type {string} */ s) => NAMES.filter((w) => new RegExp(`\\b${w}\\b`).test(s));

try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const players = await q(`select full_name, surname, known_as from player`);
  NAMES = [...new Set(players.flatMap((p) => [p.full_name, p.surname, p.known_as].filter(Boolean).flatMap((s) => String(s).split(/[\s,()"'-]+/))))]
    .filter((w) => w.length >= 4 && /^[A-Z]/.test(w) && !/^(Hilton|College|Westville|Boys|High|School)$/.test(w));
  const user = async (/** @type {string} */ email) => (await q(`select id from app_user where email = $1`, [email]))[0].id;
  const COACH = await user("coach@example.invalid"), COACH2 = await user("coach2@example.invalid"), SARAH = await user("sarah@example.invalid");
  const WESCOACH = await user("coach.wes@example.invalid");
  /** A post written as the person who may write it, `ago` before now. */
  const post = async (/** @type {string} */ who, /** @type {string} */ scope, /** @type {string} */ school, /** @type {string | null} */ team,
    /** @type {string} */ title, /** @type {string} */ body, /** @type {string} */ ago) =>
    /** @type {string} */ ((await as(who, `insert into news_post (scope, school_id, team_code, title, body, published_at)
                                         values ($1, $2, $3, $4, $5, now() - $6::interval) returning id`, [scope, school, team, title, body, ago]))[0].id);
  const FIRST = await post(COACH, "team", HIL, "1XI", "First XI win by six wickets at the Oval",
    "A chase paced from the first over: the First XI reached 162 with nine balls left.", "1 hour");
  const SECOND = await post(COACH2, "team", HIL, "2XI", "Second XI nets move to the back lanes",
    "Tuesday's nets are on the back lanes; the front square is being rolled.", "2 hours");
  const U16B = await post(SARAH, "team", HIL, "U16B", "U16B fixture against Maritzburg confirmed",
    "Saturday at 09:00 on the lower field. The bus leaves at 07:45.", "3 hours");
  const SCHOOL = await post(SARAH, "school", HIL, null, "Cricket dinner: tickets on sale",
    "Friday in the dining hall at 18:30. Every side's families are welcome.", "1 day");
  const WESPOST = await post(WESCOACH, "team", WES, "1XI", "Westville First XI training moves indoors",
    "Wednesday's session is in the hall.", "4 hours");
  const NAMED = (await q(`select full_name from player where school_id = $1 and full_name ~ '^[A-Z][a-z]+ [A-Z][a-z]+$' order by id limit 1`, [HIL]))[0]?.full_name;
  ok("the seed has a Hilton pupil's full name to write into a post", !!NAMED);

  group("1. The 2nd XI coach at 1366, light: the masthead, the filters, and his side's posts");
  {
    const c = await reader("coach2@example.invalid", DESK, "light");
    try {
      await mastheadAt(c.page, "coach, 1366 light", ["all", "school", "team"]);
      ok("the masthead names his school", /Hilton College/i.test(await tid(c.page, "news-masthead-school").innerText().catch(() => "")));
      ok("...and offers him the desk's button: Post a notice", (await tid(c.page, "news-compose").count()) === 1);
      const held = await filtersHold(c.page, "coach", { schools: [HIL], sides: [`${HIL}|2XI`], mustTeam: [SECOND] });
      ok("the school's own post is under My school and not My team", held.seen.school?.includes(SCHOOL) && !held.seen.team?.includes(SCHOOL));
      ok("Westville's side post never reaches him", !(await idsOn(c.page)).includes(WESPOST));
      await c.page.emulateMedia({ reducedMotion: "reduce" });
      const still = await c.page.$$eval(".os-news-in", (els) => els.length > 0 && els.every((e) => getComputedStyle(e).animationName === "none"));
      await c.page.emulateMedia({ reducedMotion: "no-preference" });
      ok("with reduced motion the cards do not move", still);

      group("3. Publishing still works, and the deep link");
      await tid(c.page, "news-compose").click({ timeout: 4000 });
      await c.page.waitForSelector('[data-testid="news-compose-readers"]', { timeout: 6000 }).catch(() => {});
      const TITLE = "Second XI kit collection on Friday";
      await c.page.getByLabel("Side").fill("2XI", { timeout: 4000 });
      await c.page.getByLabel("Headline").fill(TITLE, { timeout: 4000 });
      await c.page.locator("#news-compose-body").fill("Collect your playing shirts from the kit room after school on Friday.", { timeout: 4000 });
      await c.page.getByRole("button", { name: /^Post$/ }).click({ timeout: 4000 });
      await c.page.waitForSelector('[data-testid="news-compose-readers"]', { state: "detached", timeout: 8000 }).catch(() => {});
      await afterReads(c.page, 3000).catch(() => {});
      const [made] = await q(`select n.id::text, n.scope, n.team_code, n.published_at is not null as sent, u.email from news_post n join app_user u on u.id = n.author_id where n.title = $1`, [TITLE]);
      ok("the post is written, sent, to his side, as him", made?.sent === true && made?.scope === "team" && made?.team_code === "2XI" && made?.email === "coach2@example.invalid", made);
      await c.page.waitForSelector(`[data-testid="news-${made?.id}"]`, { timeout: 8000 }).catch(() => {});
      ok("...on his feed as the lead story", (await idsOn(c.page))[0] === made?.id);
      await press(c.page, "team");
      ok("...and under My team", (await idsOn(c.page)).includes(made?.id));
      await tid(c.page, `news-open-${SECOND}`).click({ timeout: 4000 });
      await c.page.waitForSelector('[data-testid="news-read"]', { timeout: 6000 }).catch(() => {});
      ok("Read more opens the whole post at #read-<id>", new URL(c.page.url()).hash === `#read-${SECOND}`
         && /back lanes/.test(await tid(c.page, "news-read-body").innerText().catch(() => "")), c.page.url());
      await c.page.goBack({ timeout: 8000 });
      await c.page.waitForSelector('[data-testid="news-list"]', { timeout: 6000 }).catch(() => {});
      ok("...the browser's back closes it, on the filter he left", (await tid(c.page, "news-read").count()) === 0 && !/#read-/.test(c.page.url())
         && (await tid(c.page, "news-filter-team").getAttribute("aria-pressed").catch(() => null)) === "true");
      ok("no console errors for the coach", c.errors.length === 0, c.errors);
    } finally { await c.ctx.close(); }
  }

  group("2. A 1st XI pupil at 390, dark: his side's posts under My team, and no button");
  {
    const p = await reader("mate@example.invalid", PHONE, "dark");
    try {
      await mastheadAt(p.page, "pupil, 390 dark", ["all", "school", "team"]);
      ok("4. a pupil is not offered Post a notice", (await tid(p.page, "news-compose").count()) === 0 && (await tid(p.page, "news-empty-compose").count()) === 0);
      await filtersHold(p.page, "pupil", { schools: [HIL], sides: [`${HIL}|1XI`], mustTeam: [FIRST] });
      ok("the 2nd XI's and the U16B's posts never reach him", !(await idsOn(p.page)).some((id) => [SECOND, U16B, WESPOST].includes(id)));
      ok("no console errors for the pupil", p.errors.length === 0, p.errors);
    } finally { await p.ctx.close(); }
  }

  group("4. A 1st XI pupil's parent at 390, light: no Newsfeed, so no button (his boy's side's posts reach him as notices)");
  {
    const g = await reader("parent@example.invalid", PHONE, "light");
    try {
      ok("a parent is offered no Newsfeed, and so no Post a notice", (await (await destLocator(g.page, "news")).count()) === 0
         && (await tid(g.page, "news-masthead").count()) === 0 && (await tid(g.page, "news-compose").count()) === 0);
      ok("no console errors for the parent", g.errors.length === 0, g.errors);
    } finally { await g.ctx.close(); }
  }

  group("2. The director of sport at 1366, dark: My team is the side she coaches, not every side she reads");
  {
    const d = await reader("sarah@example.invalid", DESK, "dark");
    try {
      await mastheadAt(d.page, "director, 1366 dark", ["all", "school", "team"]);
      ok("she is offered Post a notice", (await tid(d.page, "news-compose").count()) === 1);
      await filtersHold(d.page, "director", { schools: [HIL, WES], sides: [`${HIL}|U16B`], familySchools: [WES], mustTeam: [U16B], mustNotTeam: [FIRST, SECOND] });
      ok("no console errors for the director", d.errors.length === 0, d.errors);
    } finally { await d.ctx.close(); }
  }

  group("5. Signed out: the home page's news names no pupil");
  {
    const coach2 = await tokenOf("coach2@example.invalid"), sarah = await tokenOf("sarah@example.invalid");
    const NAMED_POST = await post(COACH2, "team", HIL, "2XI", "A hundred for the Second XI",
      `${NAMED} made a hundred off 88 balls against Maritzburg.`, "30 minutes");
    await as(SARAH, `select * from public_listing_set($1, true)`, [HIL]);
    try {
      for (const id of [SECOND, NAMED_POST]) ok(`the coach asks for ${id === SECOND ? "the side's post" : "the post naming a boy"} on the home page`,
        (await call(`/api/news/${id}/public/request`, { method: "POST", token: coach2 })).status === 200);
      ok("the director approves the side's post", (await call(`/api/news/${SECOND}/public/approve`, { method: "POST", token: sarah })).status === 200);
      const refused = await call(`/api/news/${NAMED_POST}/public/approve`, { method: "POST", token: sarah });
      ok("...and cannot approve the one naming a boy", refused.status >= 400 && refused.body?.error === "names_pupils", refused);
      const pub = await call("/api/public/news");
      const pubText = JSON.stringify(pub.body ?? "");
      ok("/api/public/news carries the side's post", pub.status === 200 && pubText.includes("Second XI nets move"), pub.status);
      ok("...and no pupil's name, nor the refused post", namesIn(pubText).length === 0 && !pubText.includes("A hundred for"), namesIn(pubText));

      const ctx = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, extraHTTPHeaders: { "x-forwarded-for": `10.86.1.${++ipN}` } });
      await offline(ctx);
      const page = await ctx.newPage();
      /** @type {{ url: string, auth: string | null }[]} */ const requests = [];
      page.on("request", (r) => requests.push({ url: r.url(), auth: r.headers().authorization ?? null }));
      let shown = 0;
      for (let i = 0; i < 20 && !shown; i++) {
        await page.goto(`${BASE}/`, { waitUntil: "networkidle", timeout: 20000 });
        shown = await page.locator('[data-testid="home-news-post"]', { hasText: "Second XI nets move" }).count();
        if (!shown) await page.waitForTimeout(500);
      }
      const all = await page.$eval("body", (el) => /** @type {HTMLElement} */ (el).innerText);
      ok("a stranger at / sees the side's approved post", shown === 1);
      ok("...and no pupil's name anywhere on the page, nor the refused post", namesIn(all).length === 0 && !all.includes("A hundred for") && !all.includes(String(NAMED)), namesIn(all));
      ok("...read signed out, with no Authorization header", requests.every((r) => !r.auth));
      await ctx.close();
    } finally {
      await as(SARAH, `select * from public_listing_set($1, false)`, [HIL]);
    }
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", /** @type {any} */ (e)?.stack ?? e);
} finally {
  await browser.close().catch(() => {});
  api.kill();
  await owner.end();
  await app.end();
}

if (apiErr.length && fail) console.log(apiErr.join("").slice(-2000));
console.log(`\nNEWS (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
