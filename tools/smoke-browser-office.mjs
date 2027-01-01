#!/usr/bin/env node
/**
 * EXPERIENCE_PASS Slice 6, "The office", from a browser
 * (docs/redesign/EXPERIENCE_PASS.md, "Slice 6", the Walks and "You'll know"
 * rows), against the seeded school:
 *
 *   1. §1.7, §1.8. The office's and the director's menus are their five homes,
 *      Today, Matches, Team, Logistics, School; on a phone all five on the bar
 *      and no More. The platform's are Today, Competitions, School, Platform
 *      and the Rulebook; a coach and a parent reach neither home.
 *   2. §1.3, §1.6. The School home: People (the staff screen with Settings'
 *      People and Import under it), Access (Management with Settings' Roles),
 *      Record (Settings' School), Modules and Sponsors, each section only where
 *      its gate holds (the director has no Modules). The Platform home
 *      (PLATFORM_CONTROLS §7, slice 5): the platform account lands on its
 *      Overview, in §7's order, then School requests, Support access, the DLS
 *      table, What's built and the Pitch deck last, for the platform alone.
 *   3. You'll know: the demo parent taps her name and gets her own Settings,
 *      with no People tab and nobody else's accounts read. So does a coach.
 *   3b. Slice 24d: a coach's Settings → Me is a list of rows, each opening its
 *      own page with the part it drew before, by its own test id; Back returns
 *      to the list, focus on the row; nothing of a part is read until it is
 *      opened; at 390 and 1366, in both themes, 12px, 44px and no sideways
 *      scroll. A parent's Me has no rows: her parts are drawn whole, as before.
 *   4. You'll know: the office on a phone. Five seconds: "A parent is waiting" is
 *      the first Needs you row. Two steps to the claim's pupil when the request
 *      names him (the row lands on her request, his name chosen, Grant offered);
 *      three when it names him in free text (no child chosen, Grant held back).
 *   5. New: a new school's Today shows the set-up list, each line opening its fix
 *      and going as it becomes true; opening Today reads nothing for it.
 *   6. Q7. The DSO lands on Today; nothing on it says a concern exists; the bell's
 *      high safeguarding notice opens his inbox in one tap; the DSO card is last.
 *   7. Stitch wave 5, the XP-6 follow-up: the office's tiles on Today. Each count is
 *      the database's for that reader (and the reader's own read of it); each action
 *      opens its place; no child is named; the floors hold at 390 and 1366, in both
 *      themes and under reduced motion; a coach, a parent and a pupil get none.
 *      "Guardians agreed" (Kameel, 23 Dec 2026) says how many boys have a guardian
 *      who has agreed to the terms; opening Today asks for no name; its door opens
 *      the list of who is missing, and each boy's door is where it is put right.
 *
 * Its own school, accounts, requests, register row, players and fixtures, all
 * removed at the end (a concern raised is the safeguarding record's, and stays).
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-office.mjs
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
import { retireMatches } from "./retire-match.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator, openSettingsRow } from "./walk-nav.mjs";

const WEB_PORT = port(4383);
const API_PORT = port(8933);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";   // R Pillay, Hilton 1XI
/** What the walk made, removed at the end. */
const made = { requests: /** @type {string[]} */ ([]), users: /** @type {string[]} */ ([]), assignments: /** @type {string[]} */ ([]),
  schools: /** @type {string[]} */ ([]), players: /** @type {string[]} */ ([]), matches: /** @type {string[]} */ ([]), register: /** @type {string[]} */ ([]) };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-office-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

async function open(width = 1280, path = "/", o = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, ...o });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 8000 }).catch(() => "");
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2500);
}
/** The menu as drawn: the rail's entries on a laptop, the bar's on a phone, by key and word. */
const menuOf = (page, phone = false) => page.$$eval(phone ? '[data-testid="mnav"] [data-testid^="mnav-"]' : '[data-testid="nav"] [data-testid^="nav-"]:not([data-testid^="nav-group-"])',
  (els) => els.filter((e) => !/badge/.test(e.getAttribute("data-testid") ?? "")).map((e) => ({ key: e.getAttribute("data-testid"), word: (e.innerText || e.getAttribute("aria-label") || "").trim() })));
const words = async (page, phone = false) => (await menuOf(page, phone)).map((e) => e.word.replace(/\s+\d+$/, "").trim());
const pageNow = (page) => tid(page, "os-main").getAttribute("data-page").catch(() => null);
const sections = (page, home) => page.$$eval(`[data-testid="home-${home}-sections"] button`, (els) => els.map((e) => e.textContent.trim())).catch(() => []);
const tap = async (page, id, ms = 1500) => { await tid(page, id).first().click({ timeout: 6000 }).catch(() => {}); await afterReads(page, ms); };

try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  group("1. The menus of §1.7 after: five homes for the office and the director, no More on a phone");
  {
    const s = await open();
    await signIn(s.page, "registrar@example.invalid");
    ok("the office: Today · Matches · Team · Logistics · School", (await words(s.page)).join(" · ") === "Today · Matches · Team · Logistics · School", (await words(s.page)).join(" · "));
    await s.ctx.close();
    const m = await open(390);
    await signIn(m.page, "registrar@example.invalid");
    ok("...on a phone, all five on the bar and no More", (await menuOf(m.page, true)).length === 5 && await tid(m.page, "mnav-more").count() === 0 && await tid(m.page, "mnav-staff").count() === 1,
      (await menuOf(m.page, true)).map((e) => e.key).join());
    ok("...no console errors", m.errors.length === 0, m.errors.join(" | "));
    await m.ctx.close();
    // The seeded director of sport is also a parent at the school, so the family's Home and Family stand beside her
    // five homes (roles.js PERSONA_NAV `alongside`, step 4): seven, and a phone keeps More for the family's two.
    const d = await open();
    await signIn(d.page, "sarah@example.invalid");
    ok("the director of sport (also a parent): her five homes, then the family's Home and Family",
       (await words(d.page)).join(" · ") === "Today · Matches · Team · Logistics · School · Home · Family", (await words(d.page)).join(" · "));
    await d.ctx.close();
    const dm = await open(390);
    await signIn(dm.page, "sarah@example.invalid");
    // The dock holds five (slice 31, lib/dock.js): the family's Family leaves first (her Home opens it), then Logistics
    // (a match's Transport chip, and the sidebar at a desk). No More.
    ok("...on her phone the dock: Today · Matches · Team · School · Home, and no More",
       (await words(dm.page, true)).join(" · ") === "Today · Matches · Team · School · Home" && await tid(dm.page, "mnav-more").count() === 0, (await words(dm.page, true)).join(" · "));
    // What the dock leaves out is in the header's Menu, which lists all her homes: Logistics and Family among them.
    await tap(dm.page, "header-account", 400);
    const sheet = (await dm.page.$$eval('[data-testid="header-account-menu"] [role="menuitem"]', (els) => els.map((e) => e.getAttribute("data-testid")))).filter((x) => !x?.startsWith("menu-open-"));
    ok("...and in the Menu: My profile, Raise a concern, her seven homes, Settings, Sign out", sheet.join() === "menu-me,nav-safeguarding,nav-dashboard,nav-matches,nav-squad,nav-logistics,nav-staff,nav-children,nav-family,nav-settings,header-signout", sheet.join());
    const tall = await dm.page.$$eval('[data-testid="header-account-menu"] [role="menuitem"]', (els) => els.map((e) => e.getBoundingClientRect().height));
    ok("...each 44px to tap", tall.length >= sheet.length && tall.every((hgt) => hgt >= 44), tall.join());
    await tap(dm.page, "nav-logistics", 1500);
    ok("...Logistics opens from it, at 390", await pageNow(dm.page) === "logistics" && await tid(dm.page, "header-account-menu").count() === 0, await pageNow(dm.page));
    await tap(dm.page, "header-account", 400);
    await tap(dm.page, "nav-family", 1500);
    ok("...and so does Family", await pageNow(dm.page) === "family", await pageNow(dm.page));

    await dm.ctx.close();
    const p = await open();
    await signIn(p.page, "platform@example.invalid");
    ok("the platform: Today · Competitions · School · Platform · Rulebook", (await words(p.page)).join(" · ") === "Today · Competitions · School · Platform · Rulebook", (await words(p.page)).join(" · "));
    await p.ctx.close();
    const c = await open();
    await signIn(c.page, "coach@example.invalid");
    ok("a coach reaches neither School nor Platform", await tid(c.page, "nav-staff").count() === 0 && await tid(c.page, "nav-platform").count() === 0);
    await c.ctx.close();
    // Review SF4: the transport coordinator keeps §1.8's menu; the lift purge he oversees is on Logistics, Transport.
    const [tc] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'office.walk.transport@example.invalid', 'Office Walk Transport', 'transportcoordinator') returning id`, [HIL]);
    made.users.push(tc.id);
    const [tca] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'transportcoordinator', $2) returning id`, [tc.id, HIL]);
    made.assignments.push(tca.id);
    const t = await open();
    await signIn(t.page, "office.walk.transport@example.invalid");
    ok("the transport coordinator: Today · Matches · Logistics, and no School or Record", (await words(t.page)).join(" · ") === "Today · Matches · Logistics"
       && await tid(t.page, "nav-staff").count() === 0 && await tid(t.page, "nav-record").count() === 0, (await words(t.page)).join(" · "));
    await tap(t.page, "nav-logistics", 2500);
    ok("...and the lift purge is drawn for him on Logistics, Transport", await pageNow(t.page) === "logistics" && await tid(t.page, "logistics-lift-purge").count() === 1);
    ok("...no console errors", t.errors.length === 0, t.errors.join(" | "));
    await t.ctx.close();
    const co = await open();
    await signIn(co.page, "coach@example.invalid");
    await tap(co.page, "nav-logistics", 2000);
    ok("a coach's Transport has no lift purge (no transport.lift.oversee)", await tid(co.page, "logistics-lift-purge").count() === 0);
    await co.ctx.close();
  }

  group("2. The School and Platform homes, each section under its own gate");
  {
    const o = await open();
    await signIn(o.page, "registrar@example.invalid");
    await tap(o.page, "nav-staff", 2500);
    ok("School opens on People, the staff screen, with Settings' People part under it", await pageNow(o.page) === "staff" && await tid(o.page, "part-people").count() === 1
       && (await sections(o.page, "staff")).join() === "People,Access,Record,Modules,Sponsors", (await sections(o.page, "staff")).join());
    ok("...and Import with the staff register (Settings' Import part)", await tid(o.page, "settings-panel-import").count() === 1 && await tid(o.page, "import-panel").count() === 1);
    ok("...the no-account figure with its denominator", /of \d+ cannot sign in yet/.test(await inner(o.page, "part-people")));
    await tap(o.page, "staff-to-import", 1500);
    ok("...the link at the top of the page lands on Import, with focus", await o.page.evaluate(() => {
      const el = document.querySelector('[data-testid="import-panel"]'), r = el?.getBoundingClientRect();
      // The page scrolls by whole pixels and the panel's top is at a fraction of one, so it can rest a part of a pixel over.
      return !!el && document.activeElement === el && r.top > -1 && r.top < innerHeight;
    }));
    await tap(o.page, "home-staff-section-management", 2500);
    ok("Access is Management, with Settings' Roles as its reference", await pageNow(o.page) === "management" && await tid(o.page, "part-roles").count() === 1 && await tid(o.page, "roles-tab").count() === 1);
    ok("...and no school requests there any more (the platform's)", await tid(o.page, "school-requests-panel").count() === 0);
    await tap(o.page, "home-staff-section-record", 2500);
    ok("Record is Settings' School, with the audit (audit.read)", await pageNow(o.page) === "record" && await tid(o.page, "part-record").count() === 1);
    ok("School stays lit on the rail", await tid(o.page, "nav-staff").getAttribute("aria-current") === "page");
    ok("no console errors for the office", o.errors.length === 0, o.errors.join(" | "));
    await o.ctx.close();

    const d = await open();
    await signIn(d.page, "sarah@example.invalid");
    await tap(d.page, "nav-staff", 2500);
    ok("the director's School: People, Access, Record, Sponsors (no Modules: he cannot hide one)", (await sections(d.page, "staff")).join() === "People,Access,Record,Sponsors", (await sections(d.page, "staff")).join());
    await tap(d.page, "home-staff-section-record", 2500);
    ok("...his Record carries the names-off switches (broadcast.publish)", await d.page.locator(`[data-testid="names-off-${HIL}"]`).count() === 1);
    await d.ctx.close();

    const p = await open();
    await signIn(p.page, "platform@example.invalid");
    // PLATFORM_CONTROLS §7, slice 5: she lands on the platform's home, not on Today, and it leads with §7's order.
    // The address follows where the app lives: /app/platform under /app (Hosting); a preview serving the app at / keeps /.
    const pfPath = new URL(p.page.url()).pathname;
    ok("the platform account lands on the platform's home, at /app/platform", await pageNow(p.page) === "platform" && await tid(p.page, "platform-home").count() === 1
       && (pfPath === "/app/platform" || !pfPath.startsWith("/app")), `${await pageNow(p.page)} ${p.page.url()}`);
    const partsNow = await p.page.$$eval('[data-testid^="platform-part-"]', (els) => els.map((e) => e.getAttribute("data-testid").slice("platform-part-".length))).catch(() => []);
    ok("...Health, Support sessions live, Schools, Features, Control log, School requests, DLS table, What's built, and last the two that hold nothing yet, Frozen now and Clocks running",
       partsNow.join() === "health,support,schools,features,log,requests,dls,roadmap,frozen,clocks", partsNow.join());
    // Frozen now and Clocks running are not built yet: one quiet line each. The Control log is built (4 Dec): a panel, not a quiet line.
    ok("...the two not built yet are one quiet line each, Frozen now and Clocks running",
       await p.page.locator('[data-testid="platform-part-frozen"][data-quiet="true"], [data-testid="platform-part-clocks"][data-quiet="true"]').count() === 2);
    ok("...and the Control log is a panel, not a quiet line", await p.page.locator('[data-testid="platform-part-log"]:not([data-quiet="true"])').count() === 1);
    ok("...and its health is the server's answer", await tid(p.page, "platform-health-db").count() === 1);
    ok("Platform: Overview, School requests, Support access, DLS table, What's built, Pitch deck", (await sections(p.page, "platform")).join() === "Overview,School requests,Support access,DLS table,What's built,Pitch deck",
      (await sections(p.page, "platform")).join());
    await tap(p.page, "home-platform-section-requests", 2000);
    ok("...School requests says when nobody is waiting", await tid(p.page, "part-requests").count() === 1
       && (await tid(p.page, "school-requests-none").count() === 1 || await tid(p.page, "school-requests-panel").count() === 1));
    await tap(p.page, "home-platform-section-support", 2000);
    ok("...Support access is the platform's panel", await tid(p.page, "support-access").count() === 1);
    await tap(p.page, "home-platform-section-roadmap", 1500);
    ok("...What's built is the roadmap", await tid(p.page, "roadmap-shipped").count() === 1);
    await tap(p.page, "nav-settings", 1500);
    ok("...and her own Settings no longer holds them", await tid(p.page, "own-settings").count() === 1 && await p.page.locator("#settings-tab-support, #settings-tab-dls, #settings-tab-upgrades").count() === 0);
    await p.ctx.close();
  }

  group("3. You'll know: the parent taps her name, and gets her own settings, no People tab");
  {
    const s = await open(390);
    const asked = [];
    s.page.on("request", (r) => asked.push(r.url()));
    await signIn(s.page, "parent@example.invalid");
    const before = asked.length;
    // The Menu holds Settings and Sign out, for her as for everybody (Kameel, 26 Dec 2026).
    await tap(s.page, "header-account", 400);
    const menuNow = (await inner(s.page, "header-account-menu")).replace(/\s+/g, " ").trim();
    ok("the Menu says who she is, then My profile, Raise a concern, her four homes, light or dark, Settings and Sign out",
       /Parent of 1 My profile Raise a concern Home Matches Notices Family Light or dark .*Same as my phone Settings Sign out$/i.test(menuNow), menuNow);
    await tap(s.page, "nav-settings", 2500);
    const read = asked.slice(before).filter((u) => /\/api\/read\/(users|staff|coaches|dob_gaps|sign_in_claims)\b/.test(u));
    ok("the Menu opens her own Settings", await pageNow(s.page) === "settings" && await tid(s.page, "own-settings").count() === 1);
    ok("...with no People tab, and no accounts, roster or claims part", await s.page.locator("#settings-tab-users, #settings-tab-roles, #settings-tab-school, #settings-tab-import").count() === 0
       && await tid(s.page, "part-people").count() === 0 && !/\bPeople\b/.test(await inner(s.page, "own-settings")));
    ok("...and reads nobody else's accounts to draw it", read.length === 0, read.join(" "));
    // DESIGN_DIRECTION §5 Q4 (a): Appearance with Colours, Alerts and quiet hours, Ways to sign in, Sign out
    // everywhere; no access list, no boundaries, and no clearances until she offers to drive (the seed's lift club is off).
    await s.page.waitForSelector('[data-testid="alert-prefs"]', { timeout: 6000 }).catch(() => {});
    const mine = await s.page.$$eval('[data-testid="own-settings"] [data-testid]', (els) => els.map((e) => e.getAttribute("data-testid")));
    ok("...Me is hers: appearance with colours, alerts and quiet hours, ways to sign in, sign out everywhere",
       ["appearance", "appearance-colours", "alert-prefs", "ways-to-sign-in", "sign-out-everywhere"].every((t) => mine.includes(t)), mine.join());
    ok("...and nothing else: no access list, no boundaries, no clearances, and no staff rows (slice 24d)",
       !["my-clearances", "boundaries-open", "boundaries-section", "settings-rows"].some((t) => mine.includes(t)) && !/My access|Where your access stops|My clearances/.test(await inner(s.page, "own-settings")));
    ok("...Ways to sign in is one line, then More, which opens the list", await tid(s.page, "sign-ins").count() === 0
       && await (async () => { await tap(s.page, "ways-to-sign-in-more-toggle", 1200); return await tid(s.page, "sign-ins").count() === 1; })());
    ok("no console errors for the parent", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
    const c = await open();
    await signIn(c.page, "coach@example.invalid");
    await tap(c.page, "nav-settings", 2000);
    ok("a coach's name opens his own Settings, no People tab either", await tid(c.page, "own-settings").count() === 1 && await c.page.locator("#settings-tab-users").count() === 0);
    await c.ctx.close();
  }

  group("3b. A coach's Me is a list of rows, each opening its own page (slice 24d)");
  {
    // Each row, and the part its page draws, by the test id the part had on Me before.
    const PARTS = [["clearances", "my-clearances"], ["appearance", "appearance"], ["pad-sound", "pad-sound-setting"], ["sign-in", "sign-ins"],
                   ["sign-out", "sign-out-everywhere"], ["alerts", "alert-prefs"], ["access", "settings-page-access"]];
    const measure = (page, sel) => page.evaluate((s) => {
      const small = [], tiny = [];
      for (const root of document.querySelectorAll(s)) {
        for (const n of [root, ...root.querySelectorAll("*")]) {
          const cs = getComputedStyle(n);
          if (cs.display === "none" || n.closest(".sr-only")) continue;
          const own = [...n.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim());
          if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
          if (/^(BUTTON|SELECT)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
            const r = n.getBoundingClientRect();
            if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
          }
        }
      }
      return { small, tiny, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    }, sel);
    for (const width of [390, 1366]) {
      const c = await open(width);
      const clearanceReads = [];
      c.page.on("request", (r) => { if (/\/api\/read\/my_clearances\b/.test(r.url())) clearanceReads.push(r.url()); });
      await signIn(c.page, "coach@example.invalid");
      const l = await destLocator(c.page, "settings");
      await l.click({ timeout: 6000 }).catch(() => {});
      await afterReads(c.page, 1500);
      await tid(c.page, "settings-rows").first().waitFor({ timeout: 8000 }).catch(() => {});
      const rows = await c.page.$$eval('[data-testid="settings-rows"] [data-testid^="settings-row-"]', (els) => els.map((e) => e.getAttribute("data-testid").replace("settings-row-", ""))).catch(() => []);
      ok(`at ${width}: his Me is a list of rows, clearances first, in the order the parts were drawn`,
         rows.join() === PARTS.map(([r]) => r).join(), rows.join());
      ok(`...no part drawn on the list, and no clearance read until its row is opened`,
         await c.page.locator('[data-testid="my-clearances"], [data-testid="appearance"], [data-testid="sign-ins"], [data-testid="sign-out-everywhere"], [data-testid="alert-prefs"]').count() === 0
         && clearanceReads.length === 0, clearanceReads.join());
      ok(`...and "Where your access stops" stays the row it was, under the list`, await tid(c.page, "boundaries-open").count() === 1);
      for (const theme of ["light", "dark"]) {
        await c.page.emulateMedia({ colorScheme: theme });
        await c.page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
        await c.page.waitForTimeout(200);
        const m = await measure(c.page, '[data-testid="settings-rows"]');
        ok(`...the list at ${width}, ${theme}: 12px (${m.small.length}), 44px (${m.tiny.length}), no sideways scroll (${m.sideways})`,
           m.small.length === 0 && m.tiny.length === 0 && m.sideways <= 0, [...m.small, ...m.tiny].slice(0, 4).join(" · "));
      }
      for (const [row, part] of PARTS) {
        const opened = await openSettingsRow(c.page, row);
        await tid(c.page, part).first().waitFor({ timeout: 8000 }).catch(() => {});
        ok(`${row}: its row opens its own page, with the part it drew before (${part}), and the list is gone`,
           opened && await tid(c.page, part).count() >= 1 && await tid(c.page, "settings-rows").count() === 0
           && await c.page.evaluate(() => document.activeElement?.id === "settings-page-title"));
        if (row === "clearances") ok("...and his clearances are read now, on opening it", clearanceReads.length >= 1);
        for (const theme of ["light", "dark"]) {
          await c.page.emulateMedia({ colorScheme: theme });
          await c.page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
          await c.page.waitForTimeout(150);
          const m = await measure(c.page, `[data-testid="settings-page-${row}"]`);
          ok(`...its page at ${width}, ${theme}: 12px (${m.small.length}), 44px (${m.tiny.length}), no sideways scroll (${m.sideways})`,
             m.small.length === 0 && m.tiny.length === 0 && m.sideways <= 0, [...m.small, ...m.tiny].slice(0, 4).join(" · "));
        }
        await tid(c.page, "settings-page-back").click({ timeout: 4000 }).catch(() => {});
        await tid(c.page, "settings-rows").first().waitFor({ timeout: 6000 }).catch(() => {});
        ok(`...Back returns to the list, focus on its row`,
           await c.page.evaluate((r) => document.activeElement?.getAttribute("data-testid") === `settings-row-${r}`, row));
      }
      ok(`no console errors for the coach at ${width}`, c.errors.length === 0, c.errors.join(" | "));
      await c.ctx.close();
    }
  }

  group("4. You'll know: the office, \"A parent is waiting\" first; two steps to the pupil named, three in free text");
  {
    const mkParent = async (email, name) => {
      const [u] = await q(`insert into app_user (email, name, role) values ($1, $2, 'parent') returning id`, [email, name]);
      made.users.push(u.id);
      return u.id;
    };
    const named = await mkParent("office.walk.named@example.invalid", "Office Walk Named");
    const free = await mkParent("office.walk.free@example.invalid", "Office Walk Free");
    const [r1] = await q(`insert into role_request (person_id, role, school_id, player_id, requested_at) values ($1, 'guardian', $2, $3, now() - interval '3 days') returning id`, [named, HIL, PILLAY]);
    const [r2] = await q(`insert into role_request (person_id, role, school_id, note, requested_at) values ($1, 'guardian', $2, 'My son is in the U13s, his name is on the sheet', now() - interval '1 day') returning id`, [free, HIL]);
    made.requests.push(r1.id, r2.id);

    const s = await open(390);
    await signIn(s.page, "registrar@example.invalid");
    await tid(s.page, "needs-you-row").first().waitFor({ timeout: 12000 }).catch(() => {});
    await afterReads(s.page, 2000);
    const first = s.page.locator('[data-testid="needs-you-row"]').first();
    const fact = (await first.locator('[data-testid="needs-you-fact"]').innerText().catch(() => "")).trim();
    ok("five seconds: the first Needs you row is the parents waiting", fact === "2 parents are waiting", fact);
    const box = await first.boundingBox().catch(() => null);
    ok("...on the first screen of a phone", !!box && box.y + box.height <= 844, JSON.stringify(box));
    ok("...naming no child", !/Pillay|U13/.test(await inner(s.page, "needs-you")));
    await first.locator("button").first().click({ timeout: 4000 }).catch(() => {});
    await afterReads(s.page, 3000);
    const row = tid(s.page, `request-row-${r1.id}`);
    ok("step one: the row lands on Access, on the oldest parent's request", await pageNow(s.page) === "management" && await row.getAttribute("data-fix") === "here");
    const chosen = await row.locator('select[aria-label="Which player"]').evaluate((e) => e.options[e.selectedIndex]?.textContent ?? "").catch(() => "");
    ok("...the request names the pupil, so he is chosen already", /Pillay/.test(chosen), chosen);
    ok("...and step two is Grant, offered", await tid(s.page, `request-grant-${r1.id}`).isEnabled().catch(() => false));
    ok("the free-text request has no child chosen and holds Grant back: the third step is the office finding him (SCRBRD-140 D5)",
       await tid(s.page, `request-grant-${r2.id}`).isDisabled().catch(() => false)
       && (await tid(s.page, `request-row-${r2.id}`).locator('select[aria-label="Which player"]').inputValue().catch(() => "x")) === "");
    ok("no console errors for the office", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
    await q(`delete from role_request where id = any($1)`, [made.requests]);
    made.requests = [];
  }

  group("5. New: a new school's Today shows the set-up list, each line going as it becomes true");
  {
    const [school] = await q(`insert into school (code, name) values ('OFW', 'Office Walk High') returning id`);
    made.schools.push(school.id);
    const [u] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'office.walk.new@example.invalid', 'Office Walk Registrar', 'schooladmin') returning id`, [school.id]);
    made.users.push(u.id);
    // The office and the director of sport at once: "Decide what is public" is a broadcast.publish holder's line.
    for (const role of ["schooladmin", "directorofsport"]) {
      const [a] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, $2, $3) returning id`, [u.id, role, school.id]);
      made.assignments.push(a.id);
    }
    const s = await open();
    const asked = [];
    s.page.on("request", (r) => asked.push(r.url()));
    await signIn(s.page, "office.walk.new@example.invalid");
    await tid(s.page, "setup-list").first().waitFor({ timeout: 12000 }).catch(() => {});
    await afterReads(s.page, 2000);
    const lines = async () => s.page.$$eval('[data-testid="setup-row"]', (els) => els.map((e) => e.getAttribute("data-key"))).catch(() => []);
    ok("Today leads with the set-up list, in a first evening's order", (await lines()).join() === "dso,staff,pupils,teams,ground,fixture,public", (await lines()).join());
    ok("...each says whose it is: the office, and the safeguarding officer the principal's", /The office/.test(await inner(s.page, "setup-list"))
       && /The principal/.test(await s.page.locator('[data-testid="setup-row"][data-key="dso"]').innerText().catch(() => "")));
    const listOrder = await s.page.evaluate(() => {
      const l = document.querySelector('[data-testid="setup-list"]'); const n = document.querySelector('[data-testid="day-next"]');
      return l && n ? l.getBoundingClientRect().top < n.getBoundingClientRect().top : !!l;
    });
    ok("...above the day sheet's next fixture", listOrder);
    // The registrar on her own phone, from signing in: the ground's line, the form it opens, a name, and the line is gone.
    for (const [width, colorScheme] of /** @type {const} */ ([[390, "dark"], [320, "light"]])) {
      const m = await open(width, "/", { colorScheme });
      const shot = async (/** @type {string} */ name, fullPage = false) => { if (process.env.SHOTS) await m.page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage }); };
      await signIn(m.page, "office.walk.new@example.invalid");
      await tid(m.page, "setup-list").first().waitFor({ timeout: 12000 }).catch(() => {});
      await afterReads(m.page, 2000);
      await shot("setup", true);
      await tid(m.page, "setup-open-ground").click({ timeout: 4000 }).catch(() => {});
      await tid(m.page, "add-ground-name").waitFor({ timeout: 8000 }).catch(() => {});
      await afterReads(m.page, 2000);
      await shot("setup-ground");
      if (width === 390) {
        await tid(m.page, "add-ground-name").fill("Office Walk Phone Oval");
        await tid(m.page, "add-ground-save").click({ timeout: 4000 }).catch(() => {});
        await tid(m.page, "add-ground-added").waitFor({ timeout: 8000 }).catch(() => {});
        await tid(m.page, "mnav-dashboard").click({ timeout: 4000 }).catch(() => {});
        await tid(m.page, "setup-list").first().waitFor({ timeout: 8000 }).catch(() => {});
        await afterReads(m.page, 2000);
        ok("on her phone she adds the ground from the list, and the line is gone",
           await m.page.locator('[data-testid="setup-row"]').count() > 0 && await m.page.locator('[data-testid="setup-row"][data-key="ground"]').count() === 0);
        await q(`delete from ground where school_id = $1`, [school.id]);
      }
      await m.ctx.close();
    }
    // (The shell reads the account directory at sign-in for every staff screen, as before; the list adds nothing.)
    const forList = asked.filter((u) => /\/api\/register\/|\/listing\b|\/api\/read\/(staff|school_register)\b/.test(u));
    ok("...and opening Today read nothing for it (the register, the listing, the staff)", forList.length === 0, forList.join(" "));

    await tap(s.page, "setup-open-dso", 3000);
    ok("'Appoint your safeguarding officer' opens School, People", await pageNow(s.page) === "staff" && await tid(s.page, "people-search").getAttribute("data-fix") === "here");
    const [dso] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'office.walk.dso@example.invalid', 'Office Walk Officer', 'staff') returning id`, [school.id]);
    made.users.push(dso.id);
    const [da] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'dso', $2) returning id`, [dso.id, school.id]);
    made.assignments.push(da.id);
    await tap(s.page, "nav-dashboard", 3500);
    ok("...once one is appointed, the line goes", !(await lines()).includes("dso") && (await lines()).includes("staff"), (await lines()).join());

    await tap(s.page, "setup-open-ground", 3000);
    ok("'Add your ground' opens Fields with the form up, on the name", await pageNow(s.page) === "fields" && await tid(s.page, "add-ground-name").getAttribute("data-fix") === "here");
    await tid(s.page, "add-ground-name").fill("Office Walk Oval");
    await tid(s.page, "add-ground-save").click({ timeout: 4000 }).catch(() => {});
    await tid(s.page, "add-ground-added").waitFor({ timeout: 8000 }).catch(() => {});
    await tap(s.page, "nav-dashboard", 3500);
    ok("...once the school has a ground, the line goes", !(await lines()).includes("ground"), (await lines()).join());

    await tap(s.page, "setup-open-staff", 3000);
    ok("'List your staff' opens School, People at the register", await pageNow(s.page) === "staff" && await tid(s.page, "register-panel").getAttribute("data-fix") === "here");
    const [reg] = await q(`insert into school_register (school_id, email, name, role, valid_until, uploaded_by, upload_id)
      values ($1, 'office.walk.coach@example.invalid', 'Office Walk Coach', 'coach', current_date + 200, $2, gen_random_uuid()) returning id`, [school.id, u.id]);
    made.register.push(reg.id);
    await tap(s.page, "home-staff-section-record", 1500);
    await tap(s.page, "home-staff-section-staff", 3000);
    await s.page.locator('[data-testid="register-list-section"]').first().waitFor({ timeout: 8000 }).catch(() => {});
    await afterReads(s.page, 1500);
    await tap(s.page, "nav-dashboard", 3000);
    ok("...once the register lists a row, the line goes", !(await lines()).includes("staff") && (await lines()).includes("pupils"), (await lines()).join());

    await tap(s.page, "setup-open-pupils", 3000);
    ok("'Bring in your pupils' opens School, People at Import", await pageNow(s.page) === "staff" && await tid(s.page, "import-panel").getAttribute("data-fix") === "here");
    const [pl] = await q(`insert into player (school_id, full_name, born) values ($1, 'Office Walk Pupil', '2012-03-04') returning id`, [school.id]);
    made.players.push(pl.id);
    await tap(s.page, "nav-dashboard", 3000);
    ok("...a pupil on the roster: that line goes, and 'Make your teams' stays (no side yet)", !(await lines()).includes("pupils") && (await lines()).includes("teams"), (await lines()).join());
    await q(`update player set team_code = 'U14A' where id = $1`, [pl.id]);
    await tap(s.page, "home-dashboard-section-news", 1500);
    await tap(s.page, "home-dashboard-section-dashboard", 3000);
    ok("...a side with a squad: 'Make your teams' goes", !(await lines()).includes("teams"), (await lines()).join());

    // A parent asks to be linked to the new pupil: the parents line comes, opens her request, and goes once answered.
    const [gp] = await q(`insert into app_user (email, name, role) values ('office.walk.newparent@example.invalid', 'Office Walk New Parent', 'parent') returning id`);
    made.users.push(gp.id);
    const [gr] = await q(`insert into role_request (person_id, role, school_id, player_id) values ($1, 'guardian', $2, $3) returning id`, [gp.id, school.id, pl.id]);
    made.requests.push(gr.id);
    await tap(s.page, "home-dashboard-section-news", 1500);
    await tap(s.page, "home-dashboard-section-dashboard", 3500);
    ok("a parent waiting: 'A parent is waiting' joins the list", (await lines()).includes("parents")
       && /A parent is waiting/.test(await s.page.locator('[data-testid="setup-row"][data-key="parents"]').innerText().catch(() => "")), (await lines()).join());
    await tap(s.page, "setup-open-parents", 3000);
    ok("...it opens Access at the requests", await pageNow(s.page) === "management" && await tid(s.page, "requests-panel").getAttribute("data-fix") === "here");
    await q(`update role_request set state = 'withdrawn' where id = $1`, [gr.id]);
    await tap(s.page, "nav-dashboard", 3500);
    ok("...and goes once nobody waits (she withdrew it)", !(await lines()).includes("parents"), (await lines()).join());

    await tap(s.page, "setup-open-public", 3000);
    ok("'Decide what is public' opens School, Record at the listing", await pageNow(s.page) === "record" && await s.page.locator('[data-testid^="listing-"][data-fix="here"]').count() === 1);
    await tid(s.page, "listing-switch").first().click({ timeout: 4000 }).catch(() => {});
    await afterReads(s.page, 1500);
    await tap(s.page, "home-staff-section-staff", 1200);
    await tap(s.page, "home-staff-section-record", 2500);
    await tap(s.page, "nav-dashboard", 3000);
    ok("...the school chose: that line goes", !(await lines()).includes("public"), (await lines()).join());

    const [m] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
      values ($1, 'U14A', 'Office Walk Visitors', now() + interval '3 days', 'cricket', 'T20', 20, 'scheduled') returning id`, [school.id]);
    made.matches.push(m.id);
    await tap(s.page, "home-dashboard-section-news", 1500);
    await tap(s.page, "home-dashboard-section-dashboard", 3500);
    ok("a first fixture: the list is gone", await tid(s.page, "setup-list").count() === 0);
    ok("no console errors for the new school's office", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
  }

  group("6. Q7: the DSO's route: Today, then the bell's notice, then the inbox");
  {
    const raise = await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "parent@example.invalid", deviceId: "browser-office" }) }).then((r) => r.json());
    const r = await fetch(`${API}/api/safeguarding/concerns`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${raise.token}` },
      body: JSON.stringify({ schoolId: HIL, aboutKind: "unknown", nature: ["other"], certainty: "suspicion", howLearned: "witness",
        account: "A boy on the boundary looked frightened of the man collecting him and would not say why." }) }).then((x) => x.json());
    ok("a concern is raised (the walk's setup)", !!r.reference, JSON.stringify(r));

    const d = await open(390);
    await signIn(d.page, "dso@example.invalid");
    await tid(d.page, "dso-card").first().waitFor({ timeout: 10000 }).catch(() => {});
    await afterReads(d.page, 2000);
    ok("the DSO lands on Today, like everyone", await pageNow(d.page) === "dashboard");
    const today = await inner(d.page, "os-main");
    ok("...nothing on it says a concern exists: no notice title, no count, no inbox", !/concern has been raised|concerns? (open|waiting)|\d+ concerns?|Inbox/i.test(today) && await tid(d.page, "sg-inbox").count() === 0,
      today.slice(0, 400));
    const last = await d.page.evaluate(() => {
      const main = document.querySelector('[data-testid="os-main"]');
      const all = main ? [...main.querySelectorAll("[data-testid]")].filter((e) => e.getBoundingClientRect().height > 0) : [];
      const card = main?.querySelector('[data-testid="dso-card"]');
      return !!card && all.every((e) => card.contains(e) || e.contains(card) || e.getBoundingClientRect().top <= card.getBoundingClientRect().top);
    });
    ok("...the DSO card is last", last);
    // On his phone it is the first line of the Menu.
    await tap(d.page, "header-account", 400);
    ok("...and the Menu's Raise a concern carries no mark", await d.page.evaluate(() => {
      const near = document.querySelector('[data-testid="nav-safeguarding"]');
      return near ? near.querySelectorAll("[data-testid*='badge'], [data-testid*='count']").length === 0 && !/\d/.test(near.textContent ?? "") : false;
    }));
    await d.page.keyboard.press("Escape"); await d.page.waitForTimeout(300);
    await tap(d.page, "topbar-alerts", 2500);
    const notice = d.page.locator('[data-testid="notice-row"]', { hasText: "A safeguarding concern has been raised" }).first();
    ok("the bell lists the high safeguarding notice, which names nobody", await notice.count() === 1 && !/Pillay|frightened/.test(await notice.innerText().catch(() => "")));
    await notice.locator('[data-testid="notice-open-inbox"]').click({ timeout: 4000 }).catch(() => {});
    await afterReads(d.page, 2500);
    ok("...and one tap on it opens his inbox, landed on: brought into view and focused (review SF2)", await pageNow(d.page) === "safeguarding" && await tid(d.page, "sg-inbox").count() === 1
       && await tid(d.page, "sg-inbox").getAttribute("data-fix") === "here"
       && await d.page.evaluate(() => { const el = document.querySelector('[data-testid="sg-inbox"]'); const r = el?.getBoundingClientRect();
            return !!el && document.activeElement === el && r.top < window.innerHeight && r.bottom > 0; })
       && await d.page.locator(`[data-testid="sg-inbox-row"][data-reference="${r.reference}"]`).count() === 1);
    ok("no console errors for the DSO", d.errors.length === 0, d.errors.join(" | "));
    await d.ctx.close();

    const c = await open();
    await signIn(c.page, "coach@example.invalid");
    await tap(c.page, "topbar-alerts", 2000);
    ok("a coach's notices hold no safeguarding notice, and no inbox door", await tid(c.page, "notice-open-inbox").count() === 0
       && !/safeguarding concern has been raised/i.test(await inner(c.page, "os-main")));
    await c.ctx.close();
  }

  group("7. The office's tiles (Stitch wave 5, XP-6 follow-up): a count each, the database's for that reader, and one door");
  {
    /** The reader's own read, as the app makes it: the database decides what comes back to him. */
    const tokenOf = async (email) => (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, deviceId: "browser-office-tiles" }), signal: AbortSignal.timeout(8000) }).then((r) => r.json())).token;
    const readAs = async (tok, path) => (await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(8000) }).then((r) => r.json())).rows ?? null;
    const tiles = (page) => page.$$eval('[data-testid="office-tile"]', (els) => els.map((e) => ({ key: e.getAttribute("data-key"), state: e.getAttribute("data-state"),
      count: e.getAttribute("data-count"), kind: e.getAttribute("data-kind"), text: e.innerText }))).catch(() => []);
    const waitTiles = async (page) => {
      await tid(page, "office-tile").first().waitFor({ timeout: 12000 }).catch(() => {});
      await page.waitForFunction(() => !document.querySelector('[data-testid="office-tile"][data-state="reading"]'), null, { timeout: 12000 }).catch(() => {});
    };

    const [p1] = await q(`insert into app_user (email, name, role) values ('office.tiles.p1@example.invalid', 'Office Tiles One', 'parent') returning id`);
    const [p2] = await q(`insert into app_user (email, name, role) values ('office.tiles.p2@example.invalid', 'Office Tiles Two', 'parent') returning id`);
    const [c1] = await q(`insert into app_user (email, name, role) values ('office.tiles.c1@example.invalid', 'Office Tiles Coach', 'coach') returning id`);
    made.users.push(p1.id, p2.id, c1.id);
    const [t1] = await q(`insert into role_request (person_id, role, school_id, player_id, requested_at) values ($1, 'guardian', $2, $3, now() - interval '3 days') returning id`, [p1.id, HIL, PILLAY]);
    const [t2] = await q(`insert into role_request (person_id, role, school_id, note, requested_at) values ($1, 'guardian', $2, 'My son plays U13', now() - interval '1 day') returning id`, [p2.id, HIL]);
    const [t3] = await q(`insert into role_request (person_id, role, school_id, requested_at) values ($1, 'coach', $2, now() - interval '2 days') returning id`, [c1.id, HIL]);
    made.requests.push(t1.id, t2.id, t3.id);

    // What the database holds for the office at Hilton, and what his own reads answer him.
    const tok = await tokenOf("registrar@example.invalid");
    const [db] = await q(`select count(*) filter (where role = 'guardian')::int as parents, count(*) filter (where role <> 'guardian')::int as others
                            from role_request where state = 'pending' and school_id = $1`, [HIL]);
    const reqs = (await readAs(tok, "/api/read/role_requests")) ?? [];
    const mine = reqs.filter((r) => r.state === "pending" && r.decidable === true && (r.school_id == null || r.school_id === HIL));
    const claims = ((await readAs(tok, "/api/read/sign_in_claims")) ?? []).filter((c) => c.school_id == null || c.school_id === HIL);
    const pupilsRow = await readAs(tok, `/api/read/pupil_accounts_waiting?schoolId=${HIL}`);
    const want = { parents: mine.filter((r) => r.role === "guardian").length, requests: mine.filter((r) => r.role !== "guardian").length,
      signins: claims.length, pupils: Number(pupilsRow?.[0]?.n ?? 0) };
    ok("the office's own reads agree with the database: parents and other requests waiting", want.parents === db.parents && want.requests === db.others,
      `${JSON.stringify(want)} db ${JSON.stringify(db)}`);

    // The guardians' agreement: the database's boys under 18 here now, and those with a live guardian who has agreed.
    const terms = (await q(`select p.id, p.full_name, exists (select 1 from assignment_subject g join role_assignment a on a.id = g.assignment_id
                                where g.player_id = p.id and a.role = 'guardian' and a.active and g.verification_state = 'verified' and g.consent_state = 'granted'
                                  and (g.valid_until is null or g.valid_until > current_date)) as yes,
                              exists (select 1 from assignment_subject g join role_assignment a on a.id = g.assignment_id
                                where g.player_id = p.id and a.role = 'guardian' and a.active and g.verification_state in ('pending', 'verified')
                                  and (g.valid_until is null or g.valid_until > current_date)) as linked
                              from player p where p.school_id = $1 and p.born > current_date - interval '18 years'
                               and not exists (select 1 from player_departure d where d.player_id = p.id and d.returned_on is null) order by p.full_name`, [HIL]));
    const lacking = terms.filter((x) => !x.yes), unlinked = lacking.filter((x) => !x.linked), silent = lacking.filter((x) => x.linked);
    ok("the seed has a boy with nobody linked and one whose guardian has not agreed", unlinked.length > 0 && silent.length > 0, JSON.stringify(lacking));
    Object.assign(want, { terms: terms.length - lacking.length });

    const s = await open(1366);
    const asked = [];
    s.page.on("request", (x) => asked.push(x.url()));
    await signIn(s.page, "registrar@example.invalid");
    await waitTiles(s.page);
    await afterReads(s.page, 1500);
    const got = await tiles(s.page);
    ok("the office gets five tiles: parents, requests, sign-ins, pupils, guardians agreed", got.map((t) => t.key).join() === "parents,requests,signins,pupils,terms", got.map((t) => t.key).join());
    const gt = got.find((t) => t.key === "terms");
    ok(`...Guardians agreed says "${want.terms} of ${terms.length} boys", and what it means`, !!gt?.text.includes(`${want.terms} of ${terms.length} boys`) && /agreed to the terms/.test(gt.text), gt?.text);
    ok("...and opening Today asks for the two numbers, never the list of names", asked.some((u) => /guardian_terms_count/.test(u)) && !asked.some((u) => /guardian_terms_missing/.test(u)));
    for (const k of Object.keys(want)) {
      const t = got.find((x) => x.key === k);
      ok(`...${k}: the tile's count is the database's for the office (${want[k]})`, !!t && Number(t.count) === want[k] && t.state === (want[k] > 0 ? "open" : "none"), JSON.stringify(t));
    }
    ok("...each says its source and its owner", got.every((t) => /from the (requests to join|sign-ins|pupils' accounts|parent links|family links)/.test(t.text) && /the office/.test(t.text)));
    ok("...a list with something in it says no deadline, and its age", /no deadline · oldest 3 days/.test(got.find((t) => t.key === "parents")?.text ?? ""));
    ok("...and no tile names a child or a parent", ![/Pillay|Office Tiles|U13/, ...terms.map((x) => new RegExp(x.full_name))].some((re) => re.test(got.map((t) => t.text).join(" "))));
    const order = await s.page.evaluate(() => {
      const n = document.querySelector('[data-testid="needs-you"]'), t = document.querySelector('[data-testid="office-tiles"]');
      return !!n && !!t && n.getBoundingClientRect().top < t.getBoundingClientRect().top;
    });
    ok("...under Needs you, which still leads", order);
    const wide = await s.page.$$eval('[data-testid="office-tile"]', (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size).catch(() => 0);
    ok("...one row of tiles at 1366", wide === 1, String(wide));
    if (process.env.SHOTS) await tid(s.page, "office-tiles").screenshot({ path: `${process.env.SHOTS}/tiles-1366.png` }).catch(() => {});

    // Each action opens the place it is dealt with.
    await tap(s.page, "office-tile-open-parents", 3000);
    ok("Parents waiting · Decide opens Access on the oldest parent's request", await pageNow(s.page) === "management"
       && await tid(s.page, `request-row-${t1.id}`).getAttribute("data-fix", { timeout: 6000 }).catch(() => null) === "here");
    await tap(s.page, "nav-dashboard", 2500); await waitTiles(s.page);
    await tap(s.page, "office-tile-open-requests", 3000);
    ok("Requests to decide · Decide opens Access at the requests", await pageNow(s.page) === "management"
       && await tid(s.page, "requests-panel").getAttribute("data-fix", { timeout: 6000 }).catch(() => null) === "here");
    await tap(s.page, "nav-dashboard", 2500); await waitTiles(s.page);
    await tap(s.page, "office-tile-open-signins", 3000);
    ok("Sign-ins to confirm · Confirm opens School, People", await pageNow(s.page) === "staff");
    await tap(s.page, "nav-dashboard", 2500); await waitTiles(s.page);
    await tap(s.page, "office-tile-open-pupils", 3000);
    ok("Pupil accounts to open · Open opens School, People", await pageNow(s.page) === "staff");
    await tap(s.page, "nav-dashboard", 2500); await waitTiles(s.page);
    ok("nobody's list was read until it was opened", !asked.some((u) => /guardian_terms_missing/.test(u)));
    await tap(s.page, "office-tile-open-terms", 3000);
    await tid(s.page, "terms-missing-boy").first().waitFor({ timeout: 10000 }).catch(() => {});
    const group = (page, id) => page.$$eval(`[data-testid="terms-missing-${id}"] [data-testid="terms-missing-boy"]`, (els) => els.map((e) => e.getAttribute("data-player")).sort().join()).catch(() => "");
    const ids = (rows) => rows.map((x) => x.id).sort().join();
    ok("Guardians agreed · See who is missing opens School, People, on the list, opened", await pageNow(s.page) === "staff"
       && await tid(s.page, "terms-missing-open").getAttribute("data-fix", { timeout: 6000 }).catch(() => null) === "here" && asked.some((u) => /guardian_terms_missing/.test(u)));
    await afterReads(s.page, 1500);
    ok("...and the list is in view once the page above it has loaded", await tid(s.page, "terms-missing-open").evaluate((e) => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight; }).catch(() => false));
    ok("...the boys with nobody linked, and those whose guardian has not agreed, each in his group", await group(s.page, "link") === ids(unlinked) && await group(s.page, "agree") === ids(silent),
      `${await group(s.page, "link")} | ${await group(s.page, "agree")}`);
    if (process.env.SHOTS) await s.page.screenshot({ path: `${process.env.SHOTS}/list-1366.png` });
    await s.page.locator(`[data-testid="terms-missing-boy"][data-player="${unlinked[0].id}"] button`).click({ timeout: 6000 }).catch(() => {});
    await s.page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "family-list-email", null, { timeout: 6000 }).catch(() => {});
    ok("a boy with nobody linked: his door puts him in the family list's row, the address next to type",
      await tid(s.page, "family-list-child").first().inputValue().catch(() => null) === unlinked[0].id
      && await s.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "family-list-email");
    await s.page.locator(`[data-testid="terms-missing-boy"][data-player="${silent[0].id}"] button`).click({ timeout: 6000 }).catch(() => {});
    await s.page.locator('[data-testid="guardian-links"][data-fix="here"]').waitFor({ timeout: 12000 }).catch(() => {});
    ok("a boy whose guardian has not agreed: his door opens his page at his guardian links", await pageNow(s.page) === "profiles"
       && (await tid(s.page, "profile-head").innerText().catch(() => "")).includes(silent[0].full_name)
       && await tid(s.page, "guardian-links").getAttribute("data-fix").catch(() => null) === "here");
    ok("no console errors for the office's tiles", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();

    // The count looks at every boy at the school. While it is on its way the rest of Today is drawn, and its tile holds its place.
    {
      const h = await open(1366);
      let free = () => {};
      const held = new Promise((done) => { free = () => done(undefined); });
      await h.page.route(/guardian_terms_count/, async (route) => { await held; await route.fallback(); });
      await signIn(h.page, "registrar@example.invalid");
      await tid(h.page, "office-tile").first().waitFor({ timeout: 12000 }).catch(() => {});
      const before = await tiles(h.page), w = before.find((x) => x.key === "terms");
      ok("the guardians' count still on its way: the other four tiles are drawn, and its own says Reading, with no figure", before.length === 5 && before.filter((x) => x.key !== "terms").every((x) => x.count !== "")
         && w?.state === "reading" && w.count === "" && /Reading/.test(w.text) && !/\d/.test(w.text), JSON.stringify(before));
      free();
      await waitTiles(h.page);
      ok("...then the figure, in the same place", (await tiles(h.page)).findIndex((x) => x.key === "terms" && x.count === String(want.terms)) === before.findIndex((x) => x.key === "terms"));
      await h.ctx.close();
    }

    // A count that could not be read is said so on its own tile, never as a 0.
    {
      const b = await open(1366);
      await b.page.route(/guardian_terms_count/, (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"boom"}' }));
      await signIn(b.page, "registrar@example.invalid");
      await waitTiles(b.page);
      const t = (await tiles(b.page)).find((x) => x.key === "terms");
      ok("the guardians' count failing to load is said as failed, with Try again, never as 0", t?.state === "could_not_read" && t.count === "" && /Couldn't load the guardians' agreements/.test(t.text) && /Try again/.test(t.text), JSON.stringify(t));
      await b.page.unroute(/guardian_terms_count/);
      await tap(b.page, "office-tile-open-terms", 2500);
      await b.page.locator('[data-testid="office-tile"][data-key="terms"][data-state="open"]').waitFor({ timeout: 10000 }).catch(() => {});
      ok("...and Try again reads it", (await tiles(b.page)).find((x) => x.key === "terms")?.count === String(want.terms));
      await b.ctx.close();
    }

    // The floors at 390, in both themes, and nothing moving under reduced motion.
    for (const colorScheme of /** @type {const} */ (["dark", "light"])) {
      const m = await open(390, "/", { colorScheme, reducedMotion: "reduce" });
      await signIn(m.page, "registrar@example.invalid");
      await waitTiles(m.page);
      await afterReads(m.page, 1500);
      if (process.env.SHOTS) await tid(m.page, "office-tiles").screenshot({ path: `${process.env.SHOTS}/tiles-390-${colorScheme}.png` }).catch(() => {});
      const f = await m.page.evaluate(() => {
        const els = [...document.querySelectorAll('[data-testid="office-tile"]')];
        const texts = [...document.querySelectorAll('[data-testid="office-tiles"] *')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
        const btn = els.map((e) => e.querySelector("button")).filter(Boolean);
        const count = document.querySelector('[data-testid="office-tile-count"]');
        const card = document.querySelector('[data-testid="office-tiles"]');
        return { n: els.length, cols: new Set(els.map((e) => Math.round(e.getBoundingClientRect().left))).size,
          minFont: Math.min(...texts.map((e) => parseFloat(getComputedStyle(e).fontSize))),
          minTap: Math.min(...btn.map((b) => Math.min(b.getBoundingClientRect().height, b.getBoundingClientRect().width))),
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          moving: els.some((e) => getComputedStyle(e).animationName !== "none"),
          theme: document.documentElement.getAttribute("data-theme"),
          ink: count ? getComputedStyle(count).color : null, ground: card ? getComputedStyle(card).backgroundColor : null };
      });
      ok(`390, ${colorScheme}: five tiles, two across, no sideways scroll`, f.n === 5 && f.cols === 2 && !f.overflow, JSON.stringify(f));
      ok(`...nothing read under 12px, nothing tapped under 44px`, f.minFont >= 12 && f.minTap >= 44, JSON.stringify(f));
      ok(`...nothing animates under reduced motion`, !f.moving);
      ok(`...drawn in the ${colorScheme === "light" ? "daylight" : "floodlit"} theme, the count's ink not its ground`,
        f.theme === (colorScheme === "light" ? "daylight" : "floodlit") && !!f.ink && f.ink !== f.ground, JSON.stringify(f));
      await tap(m.page, "office-tile-open-terms", 3000);
      await tid(m.page, "terms-missing-boy").first().waitFor({ timeout: 10000 }).catch(() => {});
      const l = await m.page.evaluate(() => {
        const box = document.querySelector('[data-testid="terms-missing"]');
        const texts = [...(box?.querySelectorAll("*") ?? [])].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
        const btn = [...(box?.querySelectorAll("button") ?? [])].map((b) => b.getBoundingClientRect());
        return { boys: box?.querySelectorAll('[data-testid="terms-missing-boy"]').length ?? 0, minFont: Math.min(...texts.map((e) => parseFloat(getComputedStyle(e).fontSize))),
          minTap: Math.min(...btn.map((b) => Math.min(b.width, b.height))), overflow: document.documentElement.scrollWidth > window.innerWidth };
      });
      ok(`...the list of who is missing: every boy, nothing under 12px or 44px, no sideways scroll`, l.boys === lacking.length && l.minFont >= 12 && l.minTap >= 44 && !l.overflow, JSON.stringify(l));
      if (process.env.SHOTS) await m.page.screenshot({ path: `${process.env.SHOTS}/list-390-${colorScheme}.png` });
      ok(`no console errors at 390, ${colorScheme}`, m.errors.length === 0, m.errors.join(" | "));
      await m.ctx.close();
    }

    // The director: the same lists he works, and the results he may confirm.
    const dtok = await tokenOf("sarah@example.invalid");
    const results = (await readAs(dtok, "/api/results/to-confirm")) ?? [];
    const d = await open(1366);
    await signIn(d.page, "sarah@example.invalid");
    await waitTiles(d.page);
    await d.page.locator('[data-testid="office-tile"][data-key="results"]').first().waitFor({ timeout: 10000 }).catch(() => {});
    const dt = await tiles(d.page);
    // He is sent only the sign-ins he may confirm, so with none of them the tile is not his to say zero on (finding 24).
    const dclaims = ((await readAs(dtok, "/api/read/sign_in_claims")) ?? []).filter((c) => c.school_id == null || c.school_id === HIL);
    const dkeys = dclaims.length ? "parents,requests,signins,results" : "parents,requests,results";
    ok("the director: parents, requests, the sign-ins only where one is his to confirm, and results (no pupils: not his to open)", dt.map((t) => t.key).join() === dkeys, `${dt.map((t) => t.key).join()} for ${dclaims.length} claims`);
    // His own read is the database for him: the requests he may decide (role_requests' `decidable`, app_may_grant_at).
    const dreqs = ((await readAs(dtok, "/api/read/role_requests")) ?? []).filter((r) => r.state === "pending" && r.decidable === true && (r.school_id == null || r.school_id === HIL));
    // The database's own answer for him: the pending requests at Hilton he may grant, asked as him (app.user_id).
    const cl = await pool.connect();
    let ddb = null;
    try {
      await cl.query("begin");
      await cl.query(`select set_config('app.user_id', (select id::text from app_user where email = 'sarah@example.invalid'), true)`);
      ddb = (await cl.query(`select count(*) filter (where r.role = 'guardian')::int as parents, count(*) filter (where r.role <> 'guardian')::int as others
                               from role_request r where r.state = 'pending' and r.school_id = $1 and app_may_grant_at(r.role, r.school_id)`, [HIL])).rows[0];
    } finally { await cl.query("rollback").catch(() => {}); cl.release(); }
    const dwant = { parents: dreqs.filter((r) => r.role === "guardian").length, requests: dreqs.filter((r) => r.role !== "guardian").length };
    ok("...his own read agrees with the database: only what he may grant", !!ddb && (ddb.parents === dwant.parents && ddb.others === dwant.requests), `${JSON.stringify(dwant)} db ${JSON.stringify(ddb)}`);
    ok(`...his parents and requests are what he may decide (${dwant.parents}, ${dwant.requests}), not the office's (${db.parents})`,
      Number(dt.find((t) => t.key === "parents")?.count) === dwant.parents && Number(dt.find((t) => t.key === "requests")?.count) === dwant.requests,
      JSON.stringify(dt.filter((t) => t.key === "parents" || t.key === "requests")));
    ok(`...his results tile is his own read of the results to confirm (${results.length})`, Number(dt.find((t) => t.key === "results")?.count) === results.length,
      JSON.stringify(dt.find((t) => t.key === "results")));
    const rk = dt.find((t) => t.key === "results")?.kind;
    await tap(d.page, "office-tile-open-results", 3000);
    ok("...and its action opens the fixture (one) or To resolve (several, or none)", results.length === 1 ? rk === "result" && await pageNow(d.page) === "matches"
      : rk === "resolve" && await pageNow(d.page) === "readiness", `${rk} ${await pageNow(d.page)}`);
    ok("no console errors for the director's tiles", d.errors.length === 0, d.errors.join(" | "));
    await d.ctx.close();

    // A coach, a parent and a pupil get no tiles.
    for (const email of ["coach@example.invalid", "parent@example.invalid", "pillay@example.invalid"]) {
      const x = await open(390);
      await signIn(x.page, email);
      await afterReads(x.page, 2500);
      ok(`${email.split("@")[0]} gets no tiles`, await pageNow(x.page) !== null && await tid(x.page, "office-tiles").count() === 0 && await tid(x.page, "office-tile").count() === 0);
      await x.ctx.close();
    }
    await q(`delete from role_request where id = any($1)`, [made.requests]);
    made.requests = [];
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e.message);
} finally {
  await q(`delete from role_request where id = any($1)`, [made.requests]).catch(() => {});
  // A fixture whose pen was claimed cannot be deleted (db/200): retireMatches calls it off, never leaves it live.
  for (const p of await retireMatches(q, made.matches)) { fail++; console.log("  ✗ teardown:", p); }
  await q(`delete from school_register where id = any($1)`, [made.register]).catch(() => {});
  await q(`delete from player where id = any($1)`, [made.players]).catch(() => {});
  await q(`delete from ground where school_id = any($1)`, [made.schools]).catch(() => {});
  await q(`delete from public_listing where school_id = any($1)`, [made.schools]).catch(() => {});
  await q(`delete from role_assignment where id = any($1)`, [made.assignments]).catch(() => {});
  await q(`delete from app_user where id = any($1)`, [made.users]).catch(() => {});
  await q(`delete from school where id = any($1)`, [made.schools]).catch(() => {});
  await browser.close();
  web.close();
  apiProc.kill();
  await pool.end();
}

if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\n${"─".repeat(52)}\nBROWSER OFFICE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
