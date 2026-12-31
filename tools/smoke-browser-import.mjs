#!/usr/bin/env node
/**
 * Settings → Import, and the Staff screen on the school's own staff, from a
 * browser, against a real server and database.
 *
 * The importer is the server's (services/api/io/import-api.mjs: a dry run is
 * the default, a file with any error is never committed, every row is a write
 * under the caller's own policy). This walk asks what the office asks of the
 * screen over it:
 *
 *   1. WHO SEES IT. The school office has an Import tab; a coach, who holds no
 *      player.profile.manage, has none. Held against the policy itself, not
 *      against a list in this file. Signed out (the demonstration), the panel
 *      asks for a sign-in, offers no form, and posts nothing.
 *   2. THE TEMPLATE downloads, as a file named for the kind, with the
 *      importer's own columns.
 *   3. A FILE WITH ONE BAD LINE shows that line, in the route's words, with its
 *      line number, says how many problems and that nothing was written, and
 *      leaves Import disabled; the database has none of its boys.
 *   4. A CLEAN FILE: "3 rows clean" and Import enabled, and still nothing in the
 *      database. Choosing another file takes Import away again until that file
 *      is checked. Import writes the three, says so, and goes disabled; the
 *      boys are in Postgres and on Squad. The same file checked again says the
 *      three are already there, to be updated.
 *   5. STAFF is the school's role assignments: the people who hold a staff role
 *      at the school, checked against role_assignment itself; not a parent, not
 *      a pupil; a person who is also a parent once, as a coach; a filter by
 *      role; a card opens a detail; a coach is not offered the screen.
 *   6. The floors: no rendered text under 12px, nothing tapped under 44px, at
 *      1280 and at 390 wide, with no sideways page scroll.
 *
 * Names in the files are invented, and carry a suffix for this run.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-import.mjs
 *   BROWSER_IMPORT_DEBUG=1 node tools/smoke-browser-import.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { roleGrants } from "../packages/policy/src/roles.mjs";
import { seasonInHand } from "../packages/policy/src/teams.mjs";
import { IMPORTS } from "../services/api/io/import-api.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator, openSettingsPart } from "./walk-nav.mjs";

const WEB_PORT = port(4386);
const API_PORT = port(8917);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DEBUG = !!process.env.BROWSER_IMPORT_DEBUG;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const VERBOSE = !!process.env.BROWSER_IMPORT_VERBOSE;
const ok = (n, c, d = "") => { if (c) { pass++; if (VERBOSE) console.log("  ✓", n); } else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-import-secret",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

const pool = new pg.Pool({ connectionString: DB });
const q = async (text, params) => (await pool.query(text, params)).rows;

const browser = await chromium.launch({ ...launchOptions() });

async function open(apiBase = API, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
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
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(apiBase)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const text = (page) => page.$eval("body", (el) => el.innerText);
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email, password = "") {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  const re = new RegExp(email.replace(/[.]/g, "\\."));
  if (!(await click(page, re, 3000))) await page.fill("#login-email", email);
  if (password) await page.fill("#login-password", password);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
/** To a sidebar destination, by the nav's own test id. */
async function nav(page, key) {
  const n = (await destLocator(page, key));
  if (!(await n.count())) {
    if (DEBUG) console.log(`  (no nav-${key}; there is: ${(await page.locator('[data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).join(" ")})`);
    return false;
  }
  try { await n.click({ timeout: 6000 }); } catch { return false; }
  await page.waitForTimeout(500);
  return true;
}
const tabsOf = (page) => page.locator('[role="tablist"][aria-label="Settings sections"] [role="tab"]').evaluateAll((els) => els.map((e) => e.id.replace("settings-tab-", "")));
/** School, People: Settings' Import part, under the staff register's screen (EXPERIENCE_PASS §1.6, Slice 6). */
async function toImport(page) {
  if (!(await openSettingsPart(page, "import"))) return false;
  if (!(await tid(page, "settings-panel-import").count())) return false;
  try { await tid(page, "import-panel").waitFor({ timeout: 8000 }); } catch { return false; }
  return true;
}

/** Rendered text under 12px, and things tapped under 44px, inside one element. */
const floors = (page, selector) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  if (!root) return { small: ["(no such root)"], taps: ["(no such root)"] };
  const small = [], taps = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
    const px = parseFloat(getComputedStyle(el).fontSize);
    if (px < 12) small.push(`${px}px "${n.nodeValue.trim().slice(0, 30)}"`);
  }
  for (const el of root.querySelectorAll("button, a[href], select, textarea, input:not([type=hidden]), [role=button]")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.height < 43.5 || r.width < 43.5) taps.push(`${Math.round(r.width)}x${Math.round(r.height)} ${(el.innerText || el.getAttribute("aria-label") || el.type || el.tagName).slice(0, 24)}`);
  }
  return { small, taps };
}, selector);
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const OFFICE = "registrar@example.invalid";       // schooladmin: player.profile.manage, user.read
const COACH = "coach@example.invalid";            // C Hendricks, 1XI: neither
const HEADER = IMPORTS.players.template.join(",");
const RUN = Date.now().toString(36).toUpperCase().slice(-4);
const NAMES = [`Walktest Alpha ${RUN}`, `Walktest Bravo ${RUN}`, `Walktest Charlie ${RUN}`];
const rowFor = (name, born) => `${name},U14A,,batter,R,R,M,${born},,,,`;
// Boys of the side's own age group, whatever year the walk runs in: U14 is the season's year less fourteen (db/240).
const SEASON = seasonInHand(new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10)).season;
const U14 = SEASON - 14, YOUNG = SEASON - 6;
const CLEAN = [HEADER, rowFor(NAMES[0], `${U14}-05-05`), rowFor(NAMES[1], `${U14}-08-09`), rowFor(NAMES[2], `${U14}-11-23`)].join("\r\n") + "\r\n";
// Line 3 (the second boy) has a birthday in the day/month order the importer will not guess.
const BAD = [HEADER, rowFor(NAMES[0], `${U14}-05-05`), rowFor(NAMES[1], `09/08/${U14}`), rowFor(NAMES[2], `${U14}-11-23`)].join("\r\n") + "\r\n";
const OTHER = [HEADER, rowFor(`Walktest Delta ${RUN}`, `${U14}-02-02`)].join("\r\n") + "\r\n";
const file = (name, csv) => ({ name, mimeType: "text/csv", buffer: Buffer.from(csv, "utf8") });
const boysNamed = () => q(`select full_name from player where full_name like $1 order by full_name`, [`Walktest % ${RUN}`]);

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── 1. Who sees it ───────────────────────────────────────────────
  group("The office has an Import tab, and a coach does not");
  ok("the policy says the office may import and a coach may not",
     roleGrants("schooladmin", "player.profile.manage") && !roleGrants("coach", "player.profile.manage"));
  const co = await open();
  ok("the coach signs in", await signIn(co.page, COACH));
  ok("...and opens Settings", await nav(co.page, "settings"));
  // Slice 6: Settings is his own (Me); Import is School, People's, which he does not reach.
  const coachTabs = await tabsOf(co.page);
  ok("his own Settings is drawn, and Import is not in it", (await tid(co.page, "own-settings").count()) === 1 && !coachTabs.includes("import")
     && (await tid(co.page, "settings-panel-import").count()) === 0, coachTabs.join());
  ok("...and no Staff destination either (no user.read)", await tid(co.page, "nav-staff").count() === 0);
  ok("no console errors for the coach", co.errors.length === 0, co.errors.join(" | "));
  await co.ctx.close();

  const off = await open();
  const posts = [];
  off.page.on("request", (r) => { if (r.method() === "POST" && /\/api\/import\//.test(r.url())) posts.push(r.url()); });
  ok("the office signs in", await signIn(off.page, OFFICE));
  ok("...opens School, People → Import", await toImport(off.page));
  ok("Import is on the office's School, People", (await tid(off.page, "home-staff-section-staff").getAttribute("aria-pressed")) === "true"
     && (await tid(off.page, "settings-panel-import").count()) === 1);
  // The office holds both kinds' capabilities, so it is offered a choice,
  // players first; the rest of this walk imports players.
  const kindOpts = await tid(off.page, "import-kind").locator("option").allInnerTexts().catch(() => []);
  ok("the kinds are offered, from the list the screen was given", kindOpts.join("|") === "Players|Guardians", kindOpts);
  ok("...with Players chosen", await tid(off.page, "import-kind").inputValue().catch(() => "") === "players");
  ok("the school is named", /At: .*Hilton/i.test(await tid(off.page, "import-school-one").innerText().catch(() => "")));
  ok("with no file chosen, Check and Import are both disabled",
     await tid(off.page, "import-check").isDisabled() && await tid(off.page, "import-run").isDisabled());

  // ── 2. The template ──────────────────────────────────────────────
  group("The template downloads");
  {
    const [dl] = await Promise.all([off.page.waitForEvent("download", { timeout: 8000 }), tid(off.page, "import-template").click()]);
    const body = await readFile(await dl.path(), "utf8");
    ok("it opens in columns in any Excel: its first line names its mark", body.startsWith("sep=,\r\n"), body.slice(0, 20));
    ok("it is named for the kind", dl.suggestedFilename() === "scrbrd-players-template.csv", dl.suggestedFilename());
    ok("its header is the importer's own columns, in order", body.split(/\r?\n/)[1] === HEADER, body.split(/\r?\n/)[1]);
    ok("...and it carries the example row", body.split(/\r?\n/)[2] === IMPORTS.players.example, body.split(/\r?\n/)[2]);
  }

  // ── 3. One bad line ──────────────────────────────────────────────
  group("A file with one bad line: that line, in the route's words, and Import stays disabled");
  await tid(off.page, "import-file").setInputFiles(file("boys.csv", BAD));
  await off.page.waitForTimeout(300);
  ok("after choosing it, Check is enabled and Import is not", !(await tid(off.page, "import-check").isDisabled()) && await tid(off.page, "import-run").isDisabled());
  await tid(off.page, "import-check").click();
  await tid(off.page, "import-report").waitFor({ timeout: 10000 });
  const errs = await off.page.locator('[data-testid="import-error"]').evaluateAll((els) => els.map((e) => ({ line: e.getAttribute("data-line"), text: e.innerText })));
  ok("exactly one error is listed", errs.length === 1, JSON.stringify(errs));
  ok("...on line 3, which is the second boy's line in the file", errs[0]?.line === "3" && /^Line 3, born:/.test(errs[0]?.text), JSON.stringify(errs));
  ok("...in the route's own words", /must be a date like 2011-04-07/.test(errs[0]?.text ?? ""));
  ok("the summary counts one problem and says nothing was written", /^1 problem to fix\. Nothing was written\.$/.test((await tid(off.page, "import-problems").innerText()).trim()));
  ok("Import is still disabled", await tid(off.page, "import-run").isDisabled());
  ok("no boy of this file is in the database", (await boysNamed()).length === 0);
  const badFloors = await floors(off.page, '[data-testid="import-panel"]');
  ok("the panel with an error is on the 12px floor", badFloors.small.length === 0, badFloors.small.join(" | "));
  ok("...and the 44px floor", badFloors.taps.length === 0, badFloors.taps.join(" | "));

  // ── 3b. The file a South African Excel saves ─────────────────────
  group("Semicolons and slashes, with a birth year that does not fit the side: clean, and said");
  await tid(off.page, "import-file").setInputFiles(file("excel.csv", "\uFEFF" + [HEADER, rowFor(NAMES[0], `${YOUNG}/05/05`), rowFor(NAMES[1], `${U14}/08/09`)].map((l) => l.replaceAll(",", ";")).join("\r\n") + "\r\n"));
  await tid(off.page, "import-check").click();
  await tid(off.page, "import-clean").waitFor({ timeout: 10000 }).catch(() => {});
  ok("it says 2 rows clean", /^2 rows clean \(2 new\)\./.test((await tid(off.page, "import-clean").innerText().catch(() => "")).trim()));
  const oddWords = (await tid(off.page, "import-warnings").innerText().catch(() => "")).trim();
  ok("...one line worth a second look, with his age, and Import is offered", oddWords.startsWith(`Line 2, born: ${YOUNG}-05-05 makes him 5 on 1 January ${SEASON}, which is young for the U14A.`) && !/Line 3/.test(oddWords) && await tid(off.page, "import-run").isEnabled(), oddWords);
  if (process.env.SHOTS) {
    const was = off.page.viewportSize();
    await off.page.setViewportSize({ width: 390, height: 844 });
    for (const scheme of ["light", "dark"]) { await off.page.emulateMedia({ colorScheme: scheme }); await tid(off.page, "import-panel").scrollIntoViewIfNeeded(); await off.page.waitForTimeout(400); await tid(off.page, "import-panel").screenshot({ path: `${process.env.SHOTS}/import-390-${scheme}.png` }); }
    if (was) await off.page.setViewportSize(was);
  }

  // ── 4. A clean file ──────────────────────────────────────────────
  group("A clean file: Check, then Import, and the boys are on Squad");
  await tid(off.page, "import-file").setInputFiles(file("boys.csv", CLEAN));
  await off.page.waitForTimeout(300);
  ok("choosing another file clears the old report", await tid(off.page, "import-report").count() === 0);
  ok("...and Import is disabled until it is checked", await tid(off.page, "import-run").isDisabled());
  await tid(off.page, "import-check").click();
  await tid(off.page, "import-clean").waitFor({ timeout: 10000 });
  ok("it says 3 rows clean", /^3 rows clean \(3 new\)\./.test((await tid(off.page, "import-clean").innerText()).trim()), await tid(off.page, "import-clean").innerText());
  ok("Import is now enabled", !(await tid(off.page, "import-run").isDisabled()));
  ok("a Check wrote nothing", (await boysNamed()).length === 0);
  await tid(off.page, "import-file").setInputFiles(file("other.csv", OTHER));
  await off.page.waitForTimeout(300);
  ok("another file takes Import away again", await tid(off.page, "import-run").isDisabled());
  await tid(off.page, "import-file").setInputFiles(file("boys.csv", CLEAN));
  await off.page.waitForTimeout(300);
  ok("...and going back to the first does not bring it back unchecked", await tid(off.page, "import-run").isDisabled());
  await tid(off.page, "import-check").click();
  await tid(off.page, "import-clean").waitFor({ timeout: 10000 });
  await tid(off.page, "import-run").click();
  await tid(off.page, "import-result").waitFor({ timeout: 10000 });
  ok("the result line says three were added", (await tid(off.page, "import-result").innerText()).trim() === "Imported 3 rows: 3 added.", await tid(off.page, "import-result").innerText());
  ok("Import is disabled again", await tid(off.page, "import-run").isDisabled());
  const inDb = (await boysNamed()).map((r) => r.full_name);
  ok("the three boys are in Postgres", inDb.length === 3 && NAMES.every((n) => inDb.includes(n)), inDb.join(" | "));
  const [{ n: hilton }] = await q(`select count(*)::int as n from player p join school s on s.id = p.school_id where p.full_name like $1 and s.name ilike '%Hilton%'`, [`Walktest % ${RUN}`]);
  ok("...at the office's own school", hilton === 3, String(hilton));
  ok("the screen made exactly the posts it should: a bad check, three clean checks and one import", posts.length === 5, posts.join(","));

  // Checked again, the same file is three updates and no duplicates.
  await tid(off.page, "import-file").setInputFiles(file("boys.csv", CLEAN));
  await off.page.waitForTimeout(300);
  await tid(off.page, "import-check").click();
  await tid(off.page, "import-clean").waitFor({ timeout: 10000 });
  ok("the same file again is three already there, to be updated", /^3 rows clean \(3 already there, to be updated\)/.test((await tid(off.page, "import-clean").innerText()).trim()), await tid(off.page, "import-clean").innerText());
  ok("...and nothing was duplicated", (await boysNamed()).length === 3);

  // db/173: a line whose first date makes a boy 18 waits for the office's tick.
  {
    const [{ adult }] = await q(`select to_char(sa_today() - interval '19 years', 'YYYY-MM-DD') adult`);
    const ADULTS = [HEADER, rowFor(`Walktest Echo ${RUN}`, adult)].join("\r\n") + "\r\n";
    await tid(off.page, "import-file").setInputFiles(file("adult.csv", ADULTS));
    await off.page.waitForTimeout(300);
    await tid(off.page, "import-check").click();
    await tid(off.page, "import-adults").waitFor({ timeout: 10000 }).catch(() => {});
    const asked = await tid(off.page, "import-adults").innerText().catch(() => "");
    ok("a line making a boy 18 is named, with the office's tick (db/173)",
       /Line 2: Walktest Echo .* is 18 by this date/.test(asked) && /checked this date of birth against the school's register/.test(asked), asked);
    ok("...and Import waits for it", await tid(off.page, "import-run").isDisabled());
    await tid(off.page, "import-adults-tick").check();
    ok("ticked, Import is offered", !(await tid(off.page, "import-run").isDisabled()));
    const tickFloors = await floors(off.page, '[data-testid="import-panel"]');
    ok("...on the 12px and 44px floors", tickFloors.small.length === 0 && tickFloors.taps.length === 0, tickFloors.small.concat(tickFloors.taps).join(" | "));
    await tid(off.page, "import-run").click();
    await tid(off.page, "import-result").waitFor({ timeout: 10000 });
    ok("...and the boy goes in on it", (await boysNamed()).length === 4, (await boysNamed()).map((r) => r.full_name).join());
  }

  // db/188: "After a correction" beside it. Two boys who left school ten
  // days ago as adults, each mother's link ended that day; the owner's write
  // re-dates them sixteen and a half (the same after-step as the office's),
  // so each link waits for the office's tap.
  const [{ office_school: OFFICE_SCHOOL }] = await q(`select school_id as office_school from app_user where email = $1`, [OFFICE]);
  const ADULTS_LEFT = [];
  for (const tag of ["One", "Two"]) {
    const [{ id: boy }] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                                   values ($1, 'U16A', $2, 188, 'batter', (sa_today() - interval '18 years 6 months')::date) returning id`,
                                  [OFFICE_SCHOOL, `Walktest Redate ${tag} ${RUN}`]);
    const [{ id: mum }] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, 'guardian') returning id`,
                                  [OFFICE_SCHOOL, `walk.redate.${tag.toLowerCase()}.${RUN.toLowerCase()}@example.invalid`, `Walktest Mother ${tag}`]);
    const [{ id: asg }] = await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, sa_today() - 900) returning id`,
                                  [mum, OFFICE_SCHOOL]);
    await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                             consent_state, consent_version, consent_at, created_by, valid_from)
             select $1, $2, 'parent', 'verified', u.id, now(), 'granted', 'popia-2026-01', now(), u.id, sa_today() - 900
               from app_user u where u.email = $3`, [asg, boy, OFFICE]);
    await q(`update team_membership set joined_on = least(joined_on, sa_today() - 40), left_on = sa_today() - 10 where player_id = $1 and left_on is null`, [boy]);
    await q(`select guardian_links_close_on_leaving($1, sa_today() - 10)`, [boy]);
    await q(`update player set born = (sa_today() - interval '16 years 6 months')::date where id = $1`, [boy]);
    ADULTS_LEFT.push(boy);
  }
  // The list was read when Settings first drew: away and back reads it again.
  await nav(off.page, "squad");
  await afterReads(off.page, 800);
  await toImport(off.page);
  await tid(off.page, "after-correction-row").first().waitFor({ timeout: 10000 }).catch(() => {});
  const acRows = await off.page.locator('[data-testid="after-correction-row"][data-what="link_to_reopen"]').count();
  ok("the office's After a correction lists each link that waits for its tap (db/188)", acRows >= 2, String(acRows));
  ok("...in words naming the mother and the boy, never his date of birth",
     /Walktest Mother One's link to Walktest Redate One .* ended on .*By the corrected date it should be open/.test(await tid(off.page, "after-correction").innerText().catch(() => ""))
     && !/born /.test(await tid(off.page, "after-correction").innerText().catch(() => "")));
  const acFloors = await floors(off.page, '[data-testid="after-correction"]');
  ok("...on the 12px and 44px floors at 1366", acFloors.small.length === 0 && acFloors.taps.length === 0, acFloors.small.concat(acFloors.taps).join(" | "));
  const firstWaiting = off.page.locator('[data-testid="after-correction-row"]', { hasText: "Walktest Mother One" });
  await firstWaiting.getByTestId("after-correction-leave").click();
  ok("Leave it ended asks a reason first", await firstWaiting.getByTestId("after-correction-leave-save").isDisabled());
  await firstWaiting.getByTestId("after-correction-reason").fill("too short");
  ok("...of ten characters", await firstWaiting.getByTestId("after-correction-leave-save").isDisabled());
  await firstWaiting.getByTestId("after-correction-reopen").click();
  await tid(off.page, "after-correction-said").waitFor({ timeout: 8000 }).catch(() => {});
  ok("Reopen her link reopens it, said once the server answered",
     /^Reopened: the link now runs to /.test(await tid(off.page, "after-correction-said").innerText().catch(() => ""))
     && (await off.page.locator('[data-testid="after-correction-row"]', { hasText: "Walktest Mother One" }).count()) === 0,
     await tid(off.page, "after-correction-said").innerText().catch(() => ""));
  ok("...and the link is open to his corrected 18th birthday",
     (await q(`select s.valid_until = majority_on(p.born) as ok from assignment_subject s join player p on p.id = s.player_id where s.player_id = $1`,
              [ADULTS_LEFT[0]]))[0]?.ok === true);

  // db/173: "Coming of age" on the office's same page: the seed's boys whose
  // date nobody at the office checked, each with "Confirm his date".
  await toImport(off.page);
  await tid(off.page, "coming-of-age-row").first().waitFor({ timeout: 10000 }).catch(() => {});
  const coaRows = await tid(off.page, "coming-of-age-row").count();
  ok("the office's Coming of age lists the seed's unchecked dates", coaRows >= 1, String(coaRows));
  const coaFloors = await floors(off.page, '[data-testid="coming-of-age"]');
  ok("...on the 12px and 44px floors at 1366", coaFloors.small.length === 0 && coaFloors.taps.length === 0, coaFloors.small.concat(coaFloors.taps).join(" | "));
  await tid(off.page, "coming-of-age-confirm").first().click();
  await tid(off.page, "coming-of-age-said").waitFor({ timeout: 8000 }).catch(() => {});
  ok("...and Confirm his date takes him off it", /^Confirmed /.test(await tid(off.page, "coming-of-age-said").innerText().catch(() => ""))
     && (await tid(off.page, "coming-of-age-row").count()) === coaRows - 1);

  // The floors with the result on show, then on a phone.
  const okFloors = await floors(off.page, '[data-testid="import-panel"]');
  ok("the clean panel is on the 12px and 44px floors", okFloors.small.length === 0 && okFloors.taps.length === 0, okFloors.small.concat(okFloors.taps).join(" | "));
  await off.page.setViewportSize({ width: 390, height: 844 });
  await off.page.waitForTimeout(400);
  ok("at 390 wide there is no sideways scroll", await noSideways(off.page));
  const phone = await floors(off.page, '[data-testid="import-panel"]');
  ok("...and the panel is on the floors", phone.small.length === 0 && phone.taps.length === 0, phone.small.concat(phone.taps).join(" | "));
  const coaPhone = await floors(off.page, '[data-testid="coming-of-age"]');
  ok("...and Coming of age at 390", coaPhone.small.length === 0 && coaPhone.taps.length === 0, coaPhone.small.concat(coaPhone.taps).join(" | "));
  const acPhone = await floors(off.page, '[data-testid="after-correction"]');
  ok("...and After a correction at 390", acPhone.small.length === 0 && acPhone.taps.length === 0
     && (await tid(off.page, "after-correction-row").count()) >= 1, acPhone.small.concat(acPhone.taps).join(" | "));
  // The other theme (the page starts in the one the browser prefers), on a
  // fresh phone page signed in as the office.
  const themeNow = await off.page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  const other = await open(API, { width: 390, height: 844 });
  await other.page.evaluate((t) => { try { localStorage.setItem("scrbrd:theme", t); } catch { /* no storage */ } }, themeNow === "daylight" ? "floodlit" : "daylight");
  await other.page.reload({ waitUntil: "networkidle" });
  ok("the office signs in on a phone in the other theme", await signIn(other.page, OFFICE));
  await toImport(other.page);
  await tid(other.page, "after-correction-row").first().waitFor({ timeout: 10000 }).catch(() => {});
  const themed = await other.page.evaluate(() => {
    const el = document.querySelector('[data-testid="after-correction-row"]');
    const cs = el ? getComputedStyle(el) : null;
    return { theme: document.documentElement.getAttribute("data-theme"), bg: cs?.backgroundColor, fg: el ? getComputedStyle(el.firstElementChild).color : null };
  });
  const acOther = await floors(other.page, '[data-testid="after-correction"]');
  ok(`...and in the other theme (${themed.theme}), at 390, its words drawn on their own colour`,
     themed.theme !== themeNow && themed.fg && themed.bg && themed.fg !== themed.bg
       && acOther.small.length === 0 && acOther.taps.length === 0, JSON.stringify(themed) + " " + acOther.small.concat(acOther.taps).join(" | "));
  ok("...with no sideways scroll, and no console errors", await noSideways(other.page) && other.errors.length === 0, other.errors.join(" | "));
  await other.ctx.close();
  ok("no console errors for the office", off.errors.length === 0, off.errors.join(" | "));
  await off.ctx.close();

  // The boys on Squad: the side's own tab, in a fresh page at desktop width.
  const sq = await open();
  ok("the office signs in again", await signIn(sq.page, OFFICE));
  ok("...and opens Squad", await nav(sq.page, "squad"));
  await sq.page.waitForTimeout(1500);
  const sideBtn = sq.page.locator("button", { hasText: /^U14A$/ }).first();
  ok("the side the file named is a tab on Squad", await sideBtn.count() === 1);
  await sideBtn.click({ timeout: 5000 });
  await afterReads(sq.page, 800);
  const squadText = await text(sq.page);
  ok("the three imported boys appear on Squad", NAMES.every((n) => squadText.includes(n)), NAMES.filter((n) => !squadText.includes(n)).join(" | "));

  // ── 5. Staff ─────────────────────────────────────────────────────
  group("Staff is the school's role assignments");
  const [{ school_id: HILTON }] = await q(`select school_id from app_user where email = $1`, [OFFICE]);
  const NOT = ["guardian", "parent", "player", "selfaccess", "spectator", "enquiry", "superadmin", "platformadmin"];
  const expected = (await q(
    `select distinct u.name from role_assignment a join app_user u on u.id = a.person_id
      where u.active and a.active and a.school_id = $1 and a.role <> all($2)
        and (a.valid_from is null or a.valid_from <= current_date) and (a.valid_until is null or a.valid_until > current_date)
      order by u.name`, [HILTON, NOT])).map((r) => r.name);
  ok("the seed has staff to show (so an empty screen would be a failure)", expected.length >= 8, expected.join(" | "));
  ok("the office opens Staff", await nav(sq.page, "staff"));
  try { await sq.page.locator('[data-testid="staff-card"]').first().waitFor({ timeout: 10000 }); } catch { /* checked next */ }
  const shownNames = await sq.page.locator('[data-testid="staff-name"]').allInnerTexts();
  ok("every person who holds a staff role at the school is on the screen, and nobody else",
     JSON.stringify([...shownNames].sort()) === JSON.stringify([...expected].sort()), `screen ${shownNames.join(" | ")} / db ${expected.join(" | ")}`);
  ok("the seed's coach, physio, scorer and driver are there", ["C Hendricks", "L van Wyk", "A Wessels", "B Ngcobo"].every((n) => shownNames.includes(n)));
  ok("a parent and a pupil are not", !shownNames.includes("D Pillay") && !shownNames.includes("R Pillay"));
  ok("the screen does not say there is no one", await tid(sq.page, "staff-none").count() === 0);
  const sarahCards = sq.page.locator('[data-testid="staff-card"]', { hasText: "Sarah Mokoena" });
  ok("a director of sport who is also a parent and a coach is one card", await sarahCards.count() === 1);
  const sarahRoles = await sarahCards.first().locator('[data-testid="staff-role"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-role")).sort().join());
  ok("...with her staff roles and no guardian role", sarahRoles === "coach,directorofsport", sarahRoles);
  ok("the old fake detail is gone: no invented qualifications", !/QUALIFICATIONS|EXPERIENCE|Concussion Protocol/i.test(await text(sq.page)));

  const coachCards = await q(
    `select distinct u.name from role_assignment a join app_user u on u.id = a.person_id
      where u.active and a.active and a.school_id = $1 and a.role = 'coach' order by u.name`, [HILTON]);
  await tid(sq.page, "staff-filter-coach").click({ timeout: 5000 });
  await sq.page.waitForTimeout(300);
  const coachNames = await sq.page.locator('[data-testid="staff-name"]').allInnerTexts();
  ok("the Coach filter shows the coaches", JSON.stringify([...coachNames].sort()) === JSON.stringify(coachCards.map((r) => r.name).sort()), coachNames.join(" | "));
  await tid(sq.page, "staff-filter-all").click({ timeout: 5000 });
  await sq.page.locator('[data-testid="staff-card"]', { hasText: "L van Wyk" }).first().click({ timeout: 5000 });
  await tid(sq.page, "staff-detail").waitFor({ timeout: 5000 });
  const detail = await tid(sq.page, "staff-detail").innerText();
  ok("a card opens its detail, with the email the read gives", /medical@example\.invalid/.test(detail) && /medical staff/i.test(detail), detail);
  const staffFloors = await floors(sq.page, '[data-testid="staff-view"]');
  ok("Staff is on the 12px floor", staffFloors.small.length === 0, staffFloors.small.slice(0, 5).join(" | "));
  ok("...and the 44px floor", staffFloors.taps.length === 0, staffFloors.taps.slice(0, 5).join(" | "));
  await tid(sq.page, "staff-close").click({ timeout: 5000 });
  await sq.page.setViewportSize({ width: 390, height: 844 });
  await sq.page.waitForTimeout(400);
  ok("Staff at 390 wide has no sideways scroll", await noSideways(sq.page));
  const staffPhone = await floors(sq.page, '[data-testid="staff-view"]');
  // On a phone School > People opens on who there is to chase, and a search; everybody else is one tap away.
  const tall = () => sq.page.evaluate(() => document.querySelector('[data-testid="os-main"]').scrollHeight);
  const folded = await tall();
  ok("on a phone the staff are folded away behind one button that counts them", await sq.page.locator('[data-testid="staff-card"]').count() === 0 && /\(\d+\)/.test(await tid(sq.page, "staff-everyone").innerText().catch(() => "")));
  const lines = await sq.page.locator('[data-testid^="clearance-row-"]').allInnerTexts();
  ok("...the register opens on people with something to chase, six at most", lines.length > 0 && lines.length <= 6 && lines.every((t) => /missing|expired|taken off|runs out soon/.test(t)), lines.join(" | "));
  await tid(sq.page, "clearance-everybody").click({ timeout: 5000 });
  ok("...one tap shows everybody on it", await sq.page.locator('[data-testid^="clearance-row-"]').count() > lines.length);
  await tid(sq.page, "staff-find").fill("wyk");
  const foundNames = await sq.page.locator('[data-testid="staff-name"]').allInnerTexts();
  ok("...a search finds one person by name", foundNames.length === 1 && /van Wyk/.test(foundNames[0]), foundNames.join());
  await tid(sq.page, "staff-find").fill("");
  await tid(sq.page, "staff-everyone").click({ timeout: 5000 });
  ok("...and everybody is one tap away", await sq.page.locator('[data-testid="staff-card"]').count() === shownNames.length);
  // 9,500 until a pupil's request asked for the two words on his page, or that he is there in person (db/252).
  ok("...and the whole page stays under 9,900 px (it was 20,000 and more)", folded < 9900, `${folded}px`);
  ok("...and is on the floors", staffPhone.small.length === 0 && staffPhone.taps.length === 0, staffPhone.small.concat(staffPhone.taps).slice(0, 5).join(" | "));
  ok("no console errors on Staff", sq.errors.length === 0, sq.errors.join(" | "));
  await sq.ctx.close();

  // ── 6. Demonstration ─────────────────────────────────────────────
  group("Nobody signed in: no form, and nothing posted");
  const demoPosts = [];
  const demo = await open("http://127.0.0.1:9");
  demo.page.on("request", (r) => { if (r.method() === "POST") demoPosts.push(r.url()); });
  ok("the demonstration's super admin gets in", await signIn(demo.page, "admin@hilton.co.za", "admin123"));
  ok("...and reaches School, People → Import", await toImport(demo.page));
  ok("it asks for a sign-in", /Sign in to the live platform to import/.test(await tid(demo.page, "import-panel").innerText()));
  ok("...and offers no file, Check or Import", await demo.page.locator('[data-testid="import-file"], [data-testid="import-check"], [data-testid="import-run"]').count() === 0);
  ok("nothing was posted", demoPosts.length === 0, demoPosts.join(","));
  ok("no console errors in the demonstration", demo.errors.length === 0, demo.errors.join(" | "));
  await demo.ctx.close();
} finally {
  await browser.close();
  web.close();
  apiProc.kill();
  await pool.end();
}

if (DEBUG && apiErr.length) console.log("[api stderr]", apiErr.join("").slice(0, 2000));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
