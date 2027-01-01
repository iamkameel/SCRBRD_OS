/**
 * THE MENU, on a phone (Kameel, 26 Dec 2026: "I can't find any hamburger menus or settings options. I'm feeling a
 * little bit lost in terms of how to navigate some of these areas, like wanting to turn dark mode and light mode on,
 * switching user roles"), as each person uses it at 393 with their text as drawn and a step and a half larger, and at 320:
 *
 *   the owner, a coach who is also a parent, a pupil who scores, a scorer, a parent.
 *
 * Each: the header fits, with the Menu on the screen; it opens, says who he is here, and is a finger wide at every
 * line; Raise a concern first; a place the dock does not show, reached; dark on and off, at once; shown as one of his
 * roles and back, with what waits under the others counted, a link still opening, and nothing sent to the server;
 * the phone's Back, Escape and a tap outside close it; and he signs out, which forgets the role he chose.
 * And the owner, whose assignment names no school, calls a live match off from its details.
 * And Raise a concern from Home, a match and Settings in two taps, and from the card on Home without the Menu.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-menu.mjs        MENU_SHOTS=/some/dir keeps a picture of each
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { textAt } from "./walk-text.mjs";
import { pickTab } from "./walk-tabs.mjs";
import { buildMatchCentreFixture } from "./fixture-matchcentre.mjs";

const WEB_PORT = port(4393), API_PORT = port(8943), API = `http://127.0.0.1:${API_PORT}`;
const SHOTS = process.env.MENU_SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const HIL = "11111111-1111-1111-1111-111111111111", BOY = "aaaaaaaa-0000-0000-0000-000000000005";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-menu-walk", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
const made = /** @type {string[]} */ ([]);
const idOf = async (email) => (await q("select id from app_user where email = $1", [email]))[0].id;

const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const pageNow = (page) => tid(page, "os-main").getAttribute("data-page").catch(() => null);
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const shut = (page) => until(async () => (await tid(page, "header-account-menu").count()) === 0);
const openMenu = async (page) => { if (await tid(page, "header-account").getAttribute("aria-expanded") !== "true") await tid(page, "header-account").click({ timeout: 5000 }); await tid(page, "header-account-menu").waitFor({ timeout: 5000 }); await page.waitForTimeout(150); };

async function open(width, text, path = "/") {
  const ctx = await browser.newContext({ viewport: { width, height: 780 }, isMobile: true, hasTouch: true, colorScheme: "light" });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = /** @type {string[]} */ ([]), sent = /** @type {string[]} */ ([]);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on("request", (r) => { if (r.url().startsWith(API)) sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ""} ${JSON.stringify(r.headers())}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors, sent, text };
}
async function signIn(s, email) {
  await s.page.locator("#login-email").fill(email, { timeout: 15000 });
  await s.page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  await s.page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 });
  await afterReads(s.page, 1200);
  await textAt(s.page, s.text);
}

/** What is wrong with a row or a sheet of controls, if anything: off the screen, over one another, cut, too small. */
const faults = (page, root) => page.evaluate((sel) => {
  const el = document.querySelector(sel), out = [];
  if (!el) return ["not on the screen"];
  const seen = [...el.querySelectorAll("button")].map((b) => ({ b, r: b.getBoundingClientRect(), n: b.dataset.testid })).filter((x) => x.r.width > 0);
  for (const { b, r, n } of seen) {
    if (r.left < -0.5 || r.right > window.innerWidth + 0.5) out.push(`${n} off the screen (${Math.round(r.left)} to ${Math.round(r.right)})`);
    if (r.width < 43.9 || r.height < 43.9) out.push(`${n} ${Math.round(r.width)}x${Math.round(r.height)}`);
    if (b.scrollWidth > b.clientWidth + 1) out.push(`${n} cut`);
    if (parseFloat(getComputedStyle(b).fontSize) < 12) out.push(`${n} under 12px`);
  }
  seen.forEach((x, i) => seen.slice(i + 1).forEach((y) => { if (x.r.right > y.r.left + 1 && y.r.right > x.r.left + 1 && x.r.bottom > y.r.top + 1 && y.r.bottom > x.r.top + 1) out.push(`${x.n} over ${y.n}`); }));
  if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push("the page goes sideways");
  return out;
}, root);

const WHO = [
  { who: "the owner", email: "owner@example.invalid", what: /^Owner$/, home: "platform", under: ["squad", "menu-to-training", "training"] },
  { who: "a coach who is also a parent", email: "coach@example.invalid", what: /^Coach, 1XI(, .+)? · Parent of 1$/, home: "dashboard", under: ["squad", "menu-to-training", "training"],
    as: { key: "guardian", words: "Parent of 1", home: "children", dock: "children,fixtures,notices,family", link: "/app/matches", opens: "matches" } },
  { who: "a pupil who scores", email: "pillay@example.invalid", what: /^(Pupil · Scorer, 1XI|Scorer, 1XI · Pupil)$/, home: "myhome",
    as: { key: "scorer", words: "Scorer, 1XI", home: "dashboard", dock: "dashboard,matches,squad", link: null, opens: null } },
  { who: "a scorer", email: "scorer@example.invalid", what: /^Scorer/, home: "dashboard", under: ["matches", "menu-to-calendar", "calendar"] },
  { who: "a parent", email: "parent@example.invalid", what: /^Parent of 1$/, home: "children" },
];

try {
  for (let i = 0; i < 80; i++) { try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); }
  // The coach's own boy, and the pupil's appointment to score: as the office records them.
  const [coach, pupil, by] = await Promise.all([idOf("coach@example.invalid"), idOf("pillay@example.invalid"), idOf("registrar@example.invalid")]);
  const [{ id: g }] = await q("insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id", [coach, HIL]);
  made.push(g);
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
           values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [g, BOY, by]);
  made.push((await q("insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'scorer', $2, '1XI') returning id", [pupil, HIL]))[0].id);

  for (const [width, text] of [[393, 1], [393, 1.3], [320, 1]]) {
    for (const w of WHO) {
      const at = `${w.who}, ${width}${text === 1 ? "" : `, text at ${text * 100}`}`;
      group(at);
      const s = await open(width, text), { page } = s;
      try {
        await signIn(s, w.email);
        ok("lands on his first page", await pageNow(page) === w.home, await pageNow(page));
        const row = await faults(page, "header.os-hdr");
        ok("the header fits: every button on the screen, whole, clear of the next and 44px", row.length === 0, row.join(" · "));
        const ids = await page.$$eval("header.os-hdr button", (els) => els.map((e) => e.getAttribute("data-testid")));
        ok("it is the mark, the search where he has one, the bell and the Menu", ids.filter((x) => x !== "topbar-search").join() === "header-mark,topbar-alerts,header-account", ids.join());
        ok("the button is named Menu", await tid(page, "header-account").getAttribute("aria-label") === "Menu");

        await openMenu(page);
        const what = await page.$$eval('[data-testid="menu-me-says"] > span', (els) => els.map((e) => e.textContent));
        ok("it says who he is, and what he is here", !!what[0] && w.what.test(what[1] ?? ""), what.join(" / "));
        const lines = await page.$$eval('[data-testid="header-account-menu"] [role^="menuitem"]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid"), says: (e.textContent ?? "").trim() })));
        ok("My profile is the first line, and Raise a concern the next, in words, with nothing beside them", lines[0]?.id === "menu-me" && lines[1]?.id === "nav-safeguarding" && lines[1].says === "Raise a concern", JSON.stringify(lines.slice(0, 2)));
        ok("focus goes to the first line", await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "menu-me");
        const dock = await page.$$eval('[data-testid="mnav"] [data-testid^="mnav-"]', (els) => els.map((e) => (e.getAttribute("data-testid") ?? "").slice(5)));
        const homes = lines.map((l) => l.id ?? "").filter((x) => x.startsWith("nav-")).map((x) => x.slice(4));
        ok("every home on the dock is in it", dock.length > 0 && dock.every((k) => k === "me" || homes.includes(k)), `${dock.join()} | ${homes.join()}`);
        ok("light and dark, then Settings and Sign out", ["menu-theme-daylight", "menu-theme-floodlit", "menu-theme-system", "nav-settings", "header-signout"].every((k, i, a) => lines.findIndex((l) => l.id === k) > (i ? lines.findIndex((l) => l.id === a[i - 1]) : 0)));
        for (const b of await tid(page, "header-account-menu").locator('[data-testid^="menu-open-"]').all()) await b.click();
        const sheet = await faults(page, '[data-testid="header-account-menu"]');
        ok("opened out, every line is whole, on the screen and 44px", sheet.length === 0, sheet.join(" · "));
        const foot = await tid(page, "header-account-menu").evaluate((el) => { const r = el.getBoundingClientRect(); return r.bottom <= window.innerHeight && r.left >= 0; });
        ok("the sheet ends on the screen, and scrolls inside", foot);
        if (SHOTS) await page.screenshot({ path: join(SHOTS, `menu-${w.home}-${w.as?.key ?? "one"}-${width}-${text}.png`) });

        await page.keyboard.press("Escape");
        ok("Escape closes it, and focus is on its button again", await shut(page) && await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "header-account");
        await openMenu(page);
        await page.goBack();
        ok("the phone's Back closes it, and he is where he was", await shut(page) && await pageNow(page) === w.home, await pageNow(page));
        await openMenu(page);
        await page.mouse.click(4, 60);
        ok("a tap outside closes it", await shut(page));

        if (w.under) {
          const [home, line, to] = w.under;
          await openMenu(page);
          await tid(page, `menu-open-${home}`).click();
          await tid(page, line).click();
          ok(`${to}, which the dock does not show, is a tap beneath its home`, await until(async () => (await pageNow(page)) === to), await pageNow(page));
          await afterReads(page, 600);
        }

        const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
        await openMenu(page);
        await tid(page, "menu-theme-floodlit").click();
        ok("dark, at once", await theme() === "floodlit" && await tid(page, "menu-theme-floodlit").getAttribute("aria-checked") === "true", await theme());
        const dark = await page.evaluate(() => getComputedStyle(document.querySelector(".os-shell")).backgroundColor);
        if (SHOTS) await page.screenshot({ path: join(SHOTS, `menu-dark-${w.home}-${w.as?.key ?? "one"}-${width}-${text}.png`) });
        await tid(page, "menu-theme-daylight").click();
        ok("light again, and the screen behind it changes with it", await theme() === "daylight" && await page.evaluate(() => getComputedStyle(document.querySelector(".os-shell")).backgroundColor) !== dark);
        await tid(page, "menu-theme-system").click();
        ok("the same as his phone", await theme() === "daylight" && await page.evaluate(() => localStorage.getItem("scrbrd:theme")) === null);

        const choices = await tid(page, "menu-show-as").count();
        ok(w.as ? "he holds two roles, and is asked which to show" : "he holds one role, and is not asked which to show", choices === (w.as ? 1 : 0));
        if (w.as) {
          const before = s.sent.length;
          await tid(page, `menu-show-${w.as.key}`).click();
          ok(`shown as ${w.as.words}: that role's first page`, await until(async () => (await pageNow(page)) === w.as.home), await pageNow(page));
          await afterReads(page, 1500);
          const slots = (await page.$$eval('[data-testid="mnav"] [data-testid^="mnav-"]', (els) => els.map((e) => (e.getAttribute("data-testid") ?? "").slice(5)))).join();
          ok("...and its dock alone", slots === w.as.dock, slots);
          const said = (await tid(page, "showing-as").innerText()).replace(/\s+/g, " ");
          ok("the page says so, with the way back", said.startsWith(`Showing as ${w.as.words}`) && said.endsWith("Show everything"), said);
          ok("the server is told nothing of it", s.sent.slice(before).every((r) => !/show-as|showAs|shownAs/i.test(r)));
          const strip = await faults(page, '[data-testid="showing-as"]');
          ok("...and it fits", strip.length === 0, strip.join(" · "));
          if (SHOTS) await page.screenshot({ path: join(SHOTS, `showing-${w.as.key}-${width}-${text}.png`) });
          await openMenu(page);
          ok("the Menu says it first", (await tid(page, "menu-showing").innerText()).replace(/\s+/g, " ").startsWith(`Showing as ${w.as.words}`));
          ok("...and still opens on Raise a concern's line and Settings", await tid(page, "nav-settings").count() === 1 && await tid(page, "header-account-menu").locator('[data-testid="nav-safeguarding"]').count() === 1);
          await page.keyboard.press("Escape"); await shut(page);
          if (w.as.link) {
            await page.evaluate((to) => { window.history.pushState(null, "", to); window.dispatchEvent(new PopStateEvent("popstate")); }, w.as.link);
            ok("a link to a page his other role reads still opens", await until(async () => (await pageNow(page)) === w.as.opens), await pageNow(page));
            await afterReads(page, 800);
            await tid(page, "header-mark").click();
            await until(async () => (await pageNow(page)) === w.as.home);
            await afterReads(page, 800);
          }
          await tid(page, "show-everything").click();
          ok("Show everything: his whole app again", await until(async () => (await pageNow(page)) === w.home && (await tid(page, "showing-as").count()) === 0), await pageNow(page));
          // Chosen again, and left on: it is this sitting's, and goes when he signs out.
          await openMenu(page); await tid(page, `menu-show-${w.as.key}`).click(); await until(async () => (await pageNow(page)) === w.as.home);
          await afterReads(page, 600);
        }

        await openMenu(page);
        await tid(page, "header-signout").click();
        ok("he signs out", await until(async () => (await page.locator("#login-email").count()) === 1));
        ok("...and the phone forgets the role he chose", await page.evaluate(() => localStorage.getItem("scrbrd:show-as")) === null);
        ok("no error on the page", s.errors.length === 0, s.errors.slice(0, 2).join(" | "));
      } catch (e) { ok(`${at}: the walk threw`, false, /** @type {any} */ (e).message); }
      await s.ctx.close();
    }
  }

  group("What waits under his other roles is still counted");
  {
    // The director of sport, who is also a parent.
    const s = await open(393, 1), { page } = s;
    await signIn(s, "sarah@example.invalid");
    await tid(page, "needs-you-header").waitFor({ timeout: 15000 }).catch(() => {});
    const owed = async () => until(async () => /\d/.test(await tid(page, "needs-you-header").innerText()));
    await owed();
    const all = Number(/(\d+)/.exec(await tid(page, "needs-you-header").innerText().catch(() => ""))?.[1] ?? 0);
    const bell = await tid(page, "topbar-alerts").getAttribute("aria-label");
    ok("she has something to resolve", all > 0, String(all));
    await openMenu(page); await tid(page, "menu-show-guardian").click();
    ok("shown as a parent, the count is said", await until(async () => (await tid(page, "showing-more").innerText()) === `. ${all} more under Everything`, 15000), await tid(page, "showing-as").innerText().catch(() => "nothing"));
    ok("...and the bell counts what it counted", await tid(page, "topbar-alerts").getAttribute("aria-label") === bell, bell);
    await openMenu(page); await tid(page, "menu-show-directorofsport").click();
    await afterReads(page, 2500);
    ok("shown as the director, nothing is owed elsewhere", await tid(page, "showing-as").count() === 1 && await tid(page, "showing-more").count() === 0, await tid(page, "showing-as").innerText().catch(() => ""));
    ok("no error on the page", s.errors.length === 0, s.errors.slice(0, 2).join(" | "));
    await s.ctx.close();
  }

  group("Raise a concern, in two taps from any screen, and from the card on Home");
  for (const [email, who, home, matches] of [["pillay@example.invalid", "a pupil", "myhome", "mymatches"], ["parent@example.invalid", "a parent", "children", "fixtures"]]) {
    const s = await open(393, 1), { page } = s;
    await signIn(s, email);
    const raise = async (from) => {
      await tid(page, "header-account").click(); await tid(page, "nav-safeguarding").click();
      ok(`${who}, from ${from}: the Menu, then Raise a concern`, await until(async () => (await pageNow(page)) === "safeguarding"), await pageNow(page));
      await afterReads(page, 600);
    };
    await raise("Home");
    await tid(page, `mnav-${matches}`).click(); await afterReads(page, 1200);
    const fixture = page.locator('main button', { hasText: /Michaelhouse|Hilton/ }).first();
    if (await fixture.count()) { await fixture.click(); await afterReads(page, 1000); }
    await raise("a match");
    await tid(page, "header-account").click(); await tid(page, "nav-settings").click(); await afterReads(page, 1000);
    ok(`${who} is on Settings`, await pageNow(page) === "settings");
    await raise("Settings");
    await tid(page, `mnav-${home}`).click(); await afterReads(page, 1500);
    const card = tid(page, "dso-card-raise").first();
    await card.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    const r = await card.boundingBox();
    ok(`${who} has it on Home too, in words, a finger tall and on the screen`, (await card.innerText().catch(() => "")).trim() === "Raise a concern" && !!r && r.height >= 43.99 && r.x >= 0 && r.x + r.width <= 393, JSON.stringify(r));
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `concern-card-${home}.png`) });
    await card.click();
    ok(`...and the card opens the same page`, await until(async () => (await pageNow(page)) === "safeguarding"), await pageNow(page));
    ok("no error on the page", s.errors.length === 0, s.errors.slice(0, 2).join(" | "));
    await s.ctx.close();
  }

  group("The owner calls a live match off, from its details");
  {
    const fx = await buildMatchCentreFixture(q);
    const status = async () => (await q("select status, (select count(*)::int from ball_event b where b.match_id = m.id) as balls from match m where id = $1", [fx.live]))[0];
    const before = await status();
    ok("it is live, with balls in it", before.status === "live" && before.balls > 0, JSON.stringify(before));
    const s = await open(393, 1), { page } = s;
    await signIn(s, "owner@example.invalid");
    await openMenu(page); await tid(page, "nav-matches").click(); await afterReads(page, 1500);
    await tid(page, `mc-open-${fx.live}`).click(); await afterReads(page, 1500);
    await pickTab(page, "details"); await afterReads(page, 800);
    ok("he is offered Reschedule or postpone, on a match at a school his key does not name", await until(async () => (await tid(page, "fixture-reschedule-open").innerText()) === "Reschedule or postpone"));
    ok("...and not Wrong side, opponent or overs, once it has begun", await tid(page, "fixture-put-right-open").count() === 0);
    await tid(page, "fixture-reschedule-open").click(); await tid(page, "fixture-call-off").click();
    ok("one press calls nothing off", (await status()).status === "live");
    await tid(page, "fixture-status-confirm").click();
    ok("the second does, and every ball is kept", await until(async () => { const now = await status(); return now.status === "abandoned" && now.balls === before.balls; }), JSON.stringify(await status()));
    ok("...and the screen offers to put it back on", await until(async () => (await tid(page, "fixture-reschedule-open").innerText()) === "Put this match back on"), await tid(page, "fixture-reschedule-refused").innerText().catch(() => ""));
    // A fixture still to be played, at a school he does not name either.
    await tid(page, "mc-back").click().catch(() => {}); await afterReads(page, 1000);
    const [next] = await q("select id from match where status = 'scheduled' and team_code = '1XI' order by starts_at limit 1");
    await tid(page, `mc-open-${next.id}`).click(); await afterReads(page, 1500);
    await pickTab(page, "details").catch(() => {}); await afterReads(page, 800);
    ok("before one begins he is offered both", await until(async () => (await tid(page, "fixture-put-right-open").count()) === 1 && (await tid(page, "fixture-reschedule-open").count()) === 1));
    ok("no error on the page", s.errors.length === 0, s.errors.slice(0, 2).join(" | "));
    await s.ctx.close();
  }

  group("Arrivals: ten fast opens stick nothing, and a loading page holds its place");
  {
    const s = await open(393, 1), { page } = s;
    await signIn(s, "sarah@example.invalid");
    const to = async (home, key) => { await openMenu(page); await tid(page, `menu-open-${home}`).click(); await tid(page, `menu-to-${key}`).click(); };
    const gone = () => page.locator(".os-gone").count();
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
    ok("the menu drops in", (await tid(page, "header-account").click(), await tid(page, "header-account-menu").evaluate((e) => getComputedStyle(e).animationName)) === "osMenuIn");
    await page.keyboard.press("Escape");
    ok("...and leaves a copy that nothing finds or taps, while the real one is already gone",
      await page.evaluate(() => { const g = document.querySelector(".os-gone"); return !!g && g.inert && getComputedStyle(g).pointerEvents === "none" && !g.getAttribute("role") && !document.querySelector('[data-testid="header-account-menu"]'); }));
    for (let i = 0; i < 10; i++) { await tid(page, "header-account").click(); await page.keyboard.press("Escape"); }
    ok("ten fast opens: shut, focus on its button, nothing left behind", await until(async () => (await tid(page, "header-account-menu").count()) === 0 && (await gone()) === 0) && await focused() === "header-account", await focused());
    const home = await pageNow(page);
    await openMenu(page); await page.goBack();
    ok("Back still closes it", await shut(page) && await pageNow(page) === home, await pageNow(page));
    await page.locator('[data-testid^="mnav-"]').nth(1).click({ timeout: 2000 });
    ok("...and the next tap lands at once", await until(async () => (await pageNow(page)) !== home), await pageNow(page));

    await to("dashboard", "news"); await afterReads(page, 1200);
    await tid(page, "news-compose").or(tid(page, "news-empty-compose")).first().click();
    const card = page.locator('[data-testid="modal-backdrop"] .os-modal-card');
    ok("a dialog on a phone keeps its sheet", await card.evaluate((e) => getComputedStyle(e).animationName) === "sheetUp");
    for (let i = 0; i < 10; i++) { await page.keyboard.press("Escape"); await tid(page, "news-compose").or(tid(page, "news-empty-compose")).first().click({ timeout: 2000 }); }
    await page.keyboard.press("Escape");
    ok("ten fast opens of a dialog: shut, and nothing left behind", await until(async () => (await tid(page, "modal-backdrop").count()) === 0 && (await gone()) === 0));

    // Its answer held back, so the loading state can be measured.
    let release = () => {};
    const held = new Promise((r) => { release = r; });
    await page.route(`${API}/api/**`, async (route) => { if (route.request().method() === "GET") await held; await route.fallback(); });
    await to("matches", "officials");
    const loading = page.locator('main [data-state="loading"]').first();
    await loading.waitFor({ timeout: 8000 }).catch(() => {});
    const box = await loading.boundingBox().catch(() => null);
    ok("a loading page holds a sensible height", !!box && box.height >= 160, JSON.stringify(box));
    release();
    ok("...and its bars go once it has loaded, with no copy left", await until(async () => (await page.locator('main [data-state="loading"]').count()) === 0 && (await gone()) === 0, 15000));

    await page.emulateMedia({ reducedMotion: "reduce" });
    await openMenu(page);
    ok("with less motion it simply appears", await tid(page, "header-account-menu").evaluate((e) => getComputedStyle(e).animationName) === "none");
    await page.keyboard.press("Escape");
    ok("...and goes, with no copy", await gone() === 0);
    ok("no error on the page", s.errors.length === 0, s.errors.slice(0, 2).join(" | "));
    await s.ctx.close();
  }

  group("At a desk: the rail keeps the places, and offers the same two choices");
  {
    const s = await open(393, 1), { page } = s;
    await page.setViewportSize({ width: 1366, height: 900 });
    await signIn(s, "coach@example.invalid");
    ok("no Menu button beside the rail, and Raise a concern where it was", await tid(page, "header-account").count() === 0 && (await tid(page, "nav-safeguarding").innerText()).replace(/\s+/g, " ").trim() === "Raise a concern");
    await tid(page, "rail-look").click();
    await tid(page, "menu-theme-floodlit").click();
    ok("dark, from the rail", await page.evaluate(() => document.documentElement.dataset.theme) === "floodlit");
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "rail-dark.png") });
    await tid(page, "menu-theme-system").click();
    await tid(page, "menu-show-guardian").click();
    ok("...and shown as a parent", await until(async () => (await pageNow(page)) === "children" && (await tid(page, "showing-as").count()) === 1), await pageNow(page));
    await afterReads(page, 1000);
    ok("the rail is a parent's", (await page.$$eval('[data-testid="nav"] [data-testid^="nav-"]:not([data-testid^="nav-group"])', (els) => els.map((e) => e.getAttribute("data-testid")))).join() === "nav-children,nav-fixtures,nav-notices,nav-family");
    ok("no error on the page", s.errors.length === 0, s.errors.slice(0, 2).join(" | "));
    await s.ctx.close();
  }
} catch (e) {
  ok("the walk finished", false, /** @type {any} */ (e).stack);
} finally {
  for (const id of made) { await q("delete from assignment_subject where assignment_id = $1", [id]).catch(() => {}); await q("delete from role_assignment where id = $1", [id]).catch(() => {}); }
  ok("no error from the server", apiErr.filter((l) => /error/i.test(l)).length === 0, apiErr.slice(0, 2).join(" "));
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
console.log(`\n${"─".repeat(52)}\nBROWSER MENU: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
