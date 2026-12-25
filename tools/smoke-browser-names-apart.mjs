#!/usr/bin/env node
/**
 * Two boys of one name at one school, on a 390 × 844 phone (Kameel, 24 Dec
 * 2026; db/223). Each person signs in:
 *
 *   1. THE OFFICE adds a second boy with a name in use. The same date of birth
 *      is refused; another date shows the other boy and "A different boy".
 *   2. THE COACH picks both for one side and can tell them apart.
 *   3. THE SCORER types the shared name at the openers and is asked which; both
 *      boys bat, one is bowled, the other bowls (the name typed again asks
 *      which) and takes a wicket. The log holds each on his own id.
 *   4. EACH BOY'S PARENT sees her own son and his figures only.
 *   5. A SCOREBOOK: two opposition boys typed alike stay two, and a third cell
 *      with the name asks which one.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-names-apart.mjs
 *   NAMES_DEBUG=1 NAMES_SHOTS=/some/dir node tools/smoke-browser-names-apart.mjs
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { deriveInnings, fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { jpegWithMetadata } from "../services/api/io/test-images.mjs";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destByWord, destLocator } from "./walk-nav.mjs";
import { openDetails, pickTab } from "./walk-tabs.mjs";

const PORT = port(8977);
const BASE = `http://127.0.0.1:${PORT}`;
const DEBUG = !!process.env.NAMES_DEBUG;
const SHOTS = process.env.NAMES_SHOTS || null;
const HIL = "11111111-1111-1111-1111-111111111111";
const NAME = "Sipho Twinfield";
const OTHER = "Jo Alike";
const OPPONENT = "Twin Walk College";
const RUN = Date.now().toString(36);
const PARENT_A = `twin.a.${RUN}@example.invalid`, PARENT_B = `twin.b.${RUN}@example.invalid`;

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = "") => {
  if (c) { pass++; if (DEBUG) console.log("  ✓", n); } else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);

const STORE = mkdtempSync(join(tmpdir(), "scrbrd-walk-names-"));
const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", SESSION_SECRET: "browser-names-apart-secret",
         ALLOW_DEV_LOGIN: "1", SERVE_CLIENT: "apps/web/dist", SCOREBOOK_STORE_DIR: STORE, SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "",
         ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", SCOREBOOK_READER_API_KEY: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = /** @type {string[]} */ ([]);
api.stderr.on("data", (d) => apiErr.push(d.toString()));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (/** @type {string} */ t, /** @type {any[]} */ p = []) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });
const errors = /** @type {string[]} */ ([]);

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: "light" });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_LIVE_MS__ = 1000; window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });
  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  return { ctx, page };
}
const waitFor = async (/** @type {() => Promise<unknown>} */ fn, ms = 10000) => {
  for (const end = Date.now() + ms; ;) { if (await fn()) return true; if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 200)); }
};
const at = (/** @type {any} */ page, /** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
const words = async (/** @type {any} */ loc) => ((await loc.first().innerText({ timeout: 4000 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
const body = async (/** @type {any} */ page) => (await page.$eval("body", (/** @type {any} */ el) => el.innerText)).replace(/\s+/g, " ");
const button = (/** @type {any} */ page, /** @type {RegExp} */ re) => page.locator("button:not([disabled])", { hasText: re }).first();
async function signIn(/** @type {any} */ page, /** @type {string} */ email) {
  await waitFor(async () => (await page.locator("#login-email").count()) > 0 || (await button(page, /Get Started|Log In/).count()) > 0, 8000);
  if (!(await page.locator("#login-email").count())) await button(page, /Get Started|Log In/).tap({ timeout: 8000 });
  await page.locator("#login-email").fill(email, { timeout: 8000 });
  await button(page, /^Sign In$/).tap({ timeout: 5000 });
  await at(page, "os-main").first().waitFor({ timeout: 15000 }).catch(() => {});
  await afterReads(page, 2000);
}
const call = async (/** @type {string} */ path, /** @type {string} */ token, /** @type {any} */ payload) => {
  const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(payload) });
  return { status: r.status, body: /** @type {any} */ (await r.json().catch(() => ({}))) };
};
const tokenFor = async (/** @type {string} */ email) => (await call("/api/auth/dev-login", "", { email, deviceId: `names-${email}` })).body?.token;

let shotN = 0;
/** The phone as it is held, light and dark. */
const shot = async (/** @type {any} */ page, /** @type {string} */ name) => {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  const n = String(++shotN).padStart(2, "0");
  for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
    await page.emulateMedia({ colorScheme }); await page.waitForTimeout(300);
    await page.screenshot({ path: join(SHOTS, `${n}-${name}-${colorScheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: "light" }); await page.waitForTimeout(150);
};
/** No sideways scroll at 390. */
const fits = async (/** @type {any} */ page, /** @type {string} */ what) =>
  ok(`${what}: nothing wider than the phone`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

/** Both his row and the other's, as one string with the mark held by no-break spaces. */
const marked = (/** @type {string} */ no) => new RegExp(`${NAME}\\s*\\(no\\.\\s*${no},\\s*1XI\\)`);

try {
  ok("the server is up", await waitFor(async () => { try { return (/** @type {any} */ (await (await fetch(`${BASE}/api/health`)).json())).db === "ok"; } catch { return false; } }, 20000), apiErr.join("").slice(0, 300));

  group("Set up: one Sipho Twinfield on the roster, nine team-mates, a fixture today, two parents");
  await q(`delete from player where school_id = $1 and full_name = $2 and id not in (select player_id from match_squad)`, [HIL, NAME]);
  ok("no boy of this name is left over from an earlier run", (await q(`select 1 from player where school_id = $1 and full_name = $2`, [HIL, NAME])).length === 0);
  const office = await tokenFor("registrar@example.invalid");
  const principal = await tokenFor("principal@example.invalid");
  const born = `${new Date().getUTCFullYear() - 16}-03-09`, born2 = `${new Date().getUTCFullYear() - 16}-07-21`;
  const first = await call("/api/players", office, { schoolId: HIL, fullName: NAME, teamCode: "1XI", squadNo: "91", playingRole: "allrounder", battingStyle: "R", bowlingArm: "R", bowlingStyle: "M", born });
  const A = (await q(`select id from player where school_id = $1 and full_name = $2`, [HIL, NAME]))[0]?.id;
  ok("the first boy is on the roster", !!A, JSON.stringify(first.body));
  const mates = /** @type {string[]} */ ([]);
  for (const [i, n] of ["Acacia", "Baobab", "Cycad", "Dombeya", "Euphorbia", "Ficus", "Grewia", "Heteropyxis", "Ilex"].entries()) {
    mates.push((await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, '1XI', $2, $3, 'batter', current_date - interval '16 years 6 months') returning id`, [HIL, `Twinmate ${n}`, 40 + i]))[0].id);
  }
  const midnight = (() => { const d = new Date(Date.now() + 2 * 3600e3); d.setUTCHours(24, 0, 0, 0); return d.getTime() - 2 * 3600e3; })();
  const startsAt = new Date(Math.min(Math.ceil((Date.now() + 10 * 60e3) / 60e3) * 60e3, midnight - 60e3)).toISOString();
  await call("/api/fixtures", office, { schoolId: HIL, teamCode: "1XI", opponent: OPPONENT, startsAt, overs: 1, format: "T20" });
  const MATCH = (await q(`select id from match where school_id = $1 and opponent = $2 order by created_at desc limit 1`, [HIL, OPPONENT]))[0]?.id;
  ok("the fixture is arranged", !!MATCH);
  /** A parent account, linked to one boy and checked by the office. */
  const parentOf = async (/** @type {string} */ email, /** @type {string} */ name, /** @type {string} */ player) => {
    const [{ id }] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, 'parent') returning id`, [HIL, email, name]);
    await call(`/api/players/${player}/guardians`, principal, { guardianId: id, relationship: "parent" });
    const v = await call(`/api/players/${player}/guardians/verify`, office, { guardianId: id, consentVersion: "popia-2026-01" });
    ok(`${name} is linked and consent given`, v.status === 200, JSON.stringify(v.body));
  };
  for (const m of mates) {
    const [{ id }] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'A Mate Parent', 'parent') returning id`, [HIL, `mate.${m.slice(0, 8)}.${RUN}@example.invalid`]);
    await call(`/api/players/${m}/guardians`, principal, { guardianId: id, relationship: "parent" });
    await call(`/api/players/${m}/guardians/verify`, office, { guardianId: id, consentVersion: "popia-2026-01" });
  }

  // ══ 1. The office ═══════════════════════════════════════════════
  group("1. The office adds a second boy of the name, on a phone");
  const o = await open();
  await signIn(o.page, "registrar@example.invalid");
  await (await destLocator(o.page, "squad")).tap({ timeout: 8000 });
  await afterReads(o.page, 1500);
  await at(o.page, "squad-add").tap({ timeout: 10000 });
  await o.page.locator('[role="dialog"]').getByLabel("Full Name").fill(NAME);
  await o.page.locator('[role="dialog"]').getByLabel("Date of birth", { exact: true }).fill(born);
  await o.page.locator('[role="dialog"]').getByLabel("Squad No (optional)").selectOption("92");
  await o.page.locator('[role="dialog"]').getByLabel("Team").selectOption("1XI");
  const add = o.page.locator('[role="dialog"] button', { hasText: /^Add a player$/ });
  await add.tap({ timeout: 5000 });
  ok("the same name and date of birth is refused, and says why", await waitFor(async () => /is already on the roster/.test(await words(at(o.page, "same-name")))), await body(o.page));
  ok("...with no \"A different boy\" to tap", (await at(o.page, "different-boy").count()) === 0);
  await at(o.page, "same-name").scrollIntoViewIfNeeded().catch(() => {});
  await shot(o.page, "office-same-boy-refused");
  ok("...and no second record", (await q(`select 1 from player where school_id = $1 and full_name = $2`, [HIL, NAME])).length === 1);
  await o.page.locator('[role="dialog"]').getByLabel("Date of birth", { exact: true }).fill(born2);
  await add.tap({ timeout: 5000 });
  ok("another date of birth: the office is told there is already one", await waitFor(async () => (await at(o.page, "different-boy").count()) > 0), await body(o.page));
  const saw = await words(at(o.page, "same-name-other"));
  ok(`...and sees the other boy (${saw})`, /In 1XI, no\. 91, born in \d{4}/.test(saw), saw);
  await at(o.page, "different-boy").scrollIntoViewIfNeeded().catch(() => {});
  await shot(o.page, "office-a-different-boy");
  await fits(o.page, "the office's question");
  await at(o.page, "different-boy").tap({ timeout: 5000 });
  ok("he has his own record", await waitFor(async () => (await q(`select 1 from player where school_id = $1 and full_name = $2`, [HIL, NAME])).length === 2));
  const B = (await q(`select id from player where school_id = $1 and full_name = $2 and id <> $3`, [HIL, NAME, A]))[0]?.id;
  if (await waitFor(async () => (await at(o.page, "add-parent-later").count()) > 0, 5000)) await at(o.page, "add-parent-later").tap();
  await afterReads(o.page, 1500);
  const list = await body(o.page);
  ok("the squad list tells them apart", marked("91").test(list) && marked("92").test(list), list.slice(0, 500));
  await o.page.locator("text=" + NAME).first().scrollIntoViewIfNeeded().catch(() => {});
  await shot(o.page, "office-squad-list");
  await o.ctx.close();
  await parentOf(PARENT_A, "Twin Parent One", A);
  await parentOf(PARENT_B, "Twin Parent Two", B);

  // ══ 2. The coach ════════════════════════════════════════════════
  group("2. The coach picks both for one side");
  const c = await open();
  await signIn(c.page, "coach@example.invalid");
  await (await destLocator(c.page, "matches")).tap({ timeout: 8000 });
  await afterReads(c.page, 1500);
  await openDetails(c.page, MATCH);
  await afterReads(c.page, 800);
  await at(c.page, "pick-side-entry").tap({ timeout: 10000 });
  await at(c.page, `pick-xi-${A}`).waitFor({ timeout: 10000 });
  const rowA = await words(at(c.page, `pick-${A}`)), rowB = await words(at(c.page, `pick-${B}`));
  ok("each row carries its own mark", marked("91").test(rowA) && marked("92").test(rowB), `${rowA} | ${rowB}`);
  await at(c.page, `pick-${A}`).scrollIntoViewIfNeeded().catch(() => {});
  await shot(c.page, "coach-pick-list");
  // Each pick is drawn before the next tap: the list shortens under the finger.
  for (const id of [A, B, ...mates]) {
    await at(c.page, `pick-xi-${id}`).tap({ timeout: 5000 });
    await c.page.locator(`[data-testid="pick-xi-${id}"][aria-pressed="true"]`).waitFor({ timeout: 5000 });
  }
  await at(c.page, "pick-order").scrollIntoViewIfNeeded().catch(() => {});
  await shot(c.page, "coach-batting-order");
  const captains = await at(c.page, "pick-captain").locator("option").allInnerTexts();
  ok("the captain's list tells them apart", captains.filter((t) => t.includes(NAME)).length === 2 && new Set(captains).size === captains.length, captains.join(" | "));
  await fits(c.page, "Pick the side");
  await at(c.page, "pick-side-save").tap({ timeout: 8000 });
  ok("the side is saved with both", await waitFor(async () => (await q(`select 1 from match_squad where match_id = $1 and player_id = any($2::uuid[]) and not withdrawn`, [MATCH, [A, B]])).length === 2));

  // ══ 3. The scorer ═══════════════════════════════════════════════
  group("3. The scorer has both on the pad in one match");
  const sc = await open();
  const P = sc.page;
  const touch = async (/** @type {string} */ id, ms = 8000) => { await at(P, id).first().tap({ timeout: ms }); await P.waitForTimeout(500); };
  const has = async (/** @type {string} */ id) => (await at(P, id).count()) > 0;
  /** The pad's typed field: behind "Not in the named side?" where the side is named. */
  const typeName = async (/** @type {string} */ label, /** @type {string} */ name) => {
    if (await has("off-side-open")) { await touch("off-side-open"); await touch("off-side-confirm"); }
    await P.locator(`input[aria-label="${label}"]`).first().fill(name);
    await button(P, /^Go$/).tap({ timeout: 5000 }); await P.waitForTimeout(500);
  };
  const fold = async (/** @type {number} */ innings) => {
    const rows = await q(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [MATCH]);
    return deriveInnings(/** @type {any} */ (rows.map(fromRow).filter((e) => (e.innings ?? 0) === innings)));
  };
  await signIn(P, "scorer@example.invalid");
  await at(P, `fixture-${MATCH}-open`).first().waitFor({ timeout: 15000 });
  await touch(`fixture-${MATCH}-open`);
  await waitFor(() => has("toss-sheet"));
  await P.waitForTimeout(500); // a sheet ignores a finger that lands as it opens (tapGuard.js)
  await touch("toss-won-home"); await touch("toss-decision-bat"); await touch("toss-confirm");
  await afterReads(P, 800);
  await waitFor(() => has("batter-choice"));
  const choices = await at(P, "batter-choice").allInnerTexts();
  ok("the openers' list tells them apart", choices.filter((t) => t.includes(NAME)).length === 2 && choices.some((t) => marked("91").test(t)) && choices.some((t) => marked("92").test(t)), choices.join(" | ").replace(/\s+/g, " "));
  await shot(P, "scorer-openers-list");
  await typeName("Player name", NAME);
  ok("a typed name two boys share asks which one", await waitFor(async () => (await has("which-of-the-name"))), await body(P));
  const sames = await at(P, "the-same-boy").allInnerTexts();
  ok("...offering each boy, told apart", sames.length === 2 && sames.some((t) => marked("91").test(t)) && sames.some((t) => marked("92").test(t)), sames.join(" | "));
  await at(P, "which-of-the-name").scrollIntoViewIfNeeded().catch(() => {});
  await shot(P, "scorer-which-batter");
  await at(P, "the-same-boy").filter({ hasText: "91" }).first().tap(); await P.waitForTimeout(600);
  await at(P, "batter-choice").filter({ hasText: marked("92") }).first().tap(); await P.waitForTimeout(600);
  const field = P.locator("input[aria-label='Bowler name']");
  await waitFor(async () => (await field.count()) > 0, 8000);
  await field.first().fill("P Oakes"); await P.waitForTimeout(500); await button(P, /^Go$/).tap(); await P.waitForTimeout(600);
  if (!(await has("basic-pad"))) { await touch("pad-menu"); await touch("pad-basic-scoring"); }
  ok("A is on strike, B at the other end", await waitFor(async () => { const f = await fold(0); return f.striker === A && f.nonStriker === B; }), JSON.stringify([(await fold(0)).striker, (await fold(0)).nonStriker]));
  await shot(P, "scorer-pad-both-in");
  await touch("run-4"); await touch("run-1");      // A 5, ends changed
  await touch("run-6");                            // B 6
  await touch("key-wicket"); await touch("wicket-mode-bowled");
  await shot(P, "scorer-wicket");
  await touch("wicket-confirm");
  await waitFor(() => has("batter-choice"));
  await P.waitForTimeout(500); // as above
  await at(P, "batter-choice").first().tap(); await P.waitForTimeout(600);
  await touch("key-dot"); await touch("key-dot");
  ok("the innings ends after its one over", await waitFor(() => has("innings-review")), await body(P));
  await shot(P, "scorer-first-innings-review");
  const f0 = await fold(0);
  const bat = (/** @type {any} */ f, /** @type {string} */ id) => f.batsmen.find((/** @type {any} */ b) => b.id === id);
  ok("in the log: A 5 not out, B 6 and out", bat(f0, A)?.runs === 5 && bat(f0, A)?.status !== "out" && bat(f0, B)?.runs === 6 && bat(f0, B)?.status === "out",
     JSON.stringify([bat(f0, A), bat(f0, B)]));
  await touch("review-confirm");
  await button(P, /Start 2nd Innings/).tap({ timeout: 8000 }); await P.waitForTimeout(600);
  let typed = 0;
  for (let i = 0; i < 6 && !(await has("bowler-choice")); i++) {
    const name = P.locator('input[aria-label="Player name"]');
    if (await name.count()) { await name.first().fill(`Visitor ${++typed}`); await name.first().press("Enter"); await P.waitForTimeout(600); }
    else if (await has("scoring-blocked-fix")) await touch("scoring-blocked-fix");
    else await P.waitForTimeout(500);
  }
  const bowlers = await at(P, "bowler-choice").allInnerTexts();
  ok("the bowler list tells them apart", bowlers.some((t) => marked("91").test(t)) && bowlers.some((t) => marked("92").test(t)), bowlers.join(" | ").replace(/\s+/g, " "));
  await shot(P, "scorer-bowler-list");
  await typeName("Bowler name", NAME);
  ok("the typed bowler's name asks which boy", await waitFor(() => has("which-of-the-name")), await body(P));
  await at(P, "which-of-the-name").scrollIntoViewIfNeeded().catch(() => {});
  await shot(P, "scorer-which-bowler");
  await at(P, "the-same-boy").filter({ hasText: "92" }).first().tap(); await P.waitForTimeout(600);
  if (!(await has("basic-pad"))) { await touch("pad-menu"); await touch("pad-basic-scoring"); }
  await touch("key-wicket"); await touch("wicket-mode-bowled"); await touch("wicket-confirm");
  for (let i = 0; i < 4 && !(await P.locator('input[aria-label="Player name"]').count()); i++) await P.waitForTimeout(500);
  const nextName = P.locator('input[aria-label="Player name"]');
  if (await nextName.count()) { await nextName.first().fill(`Visitor ${++typed}`); await nextName.first().press("Enter"); await P.waitForTimeout(600); }
  await shot(P, "scorer-after-wicket");
  for (let i = 0; i < 5; i++) await touch("key-dot");
  ok("the chase ends", await waitFor(() => has("innings-review")), await body(P));
  const f1 = await fold(1);
  const bowl = (/** @type {string} */ id) => f1.bowlers.find((/** @type {any} */ b) => b.id === id);
  ok("in the log: the wicket is B's, and A has bowled nothing", bowl(B)?.wickets === 1 && !bowl(A), JSON.stringify(f1.bowlers));
  await touch("review-confirm");
  ok("the pad finishes", await waitFor(() => has("pad-finish-panel")));
  await shot(P, "scorer-result");
  ok("...and the phone lets go of the match", await waitFor(async () => (await at(P, "pad-finish-panel").first().getAttribute("data-released")) === "true", 30000));
  await sc.ctx.close();

  group("The coach confirms; each boy's figures are on his own record");
  await c.page.reload({ waitUntil: "networkidle" });
  await signIn(c.page, "coach@example.invalid");
  await (await destLocator(c.page, "matches")).tap({ timeout: 8000 });
  await afterReads(c.page, 1500);
  await at(c.page, `mc-open-${MATCH}`).first().tap({ timeout: 10000 });
  await at(c.page, "mc-finish").first().tap({ timeout: 20000 });
  ok("confirmed", await waitFor(async () => /^Confirmed\./.test(await words(at(c.page, "mc-finish-said"))), 30000), await words(at(c.page, "mc-finish-said")));
  await waitFor(async () => (await at(c.page, "mc-potm-suggestions").count()) > 0, 10000);
  const potm = (await c.page.locator('[data-testid^="mc-potm-option-"]').allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  ok("Player of the Match tells the two apart", potm.some((t) => marked("91").test(t)) && potm.some((t) => marked("92").test(t)), potm.join(" | "));
  await at(c.page, "mc-potm-choose").first().scrollIntoViewIfNeeded().catch(() => {});
  await shot(c.page, "coach-player-of-the-match");
  await pickTab(c.page, "scorecard");
  await c.page.waitForTimeout(1000);
  await at(c.page, "mc-innings-0").first().tap({ timeout: 3000 }).catch(() => {});
  const card = await body(c.page);
  ok("the coach's scorecard: both batters, each with his mark", marked("91").test(card) && marked("92").test(card), card.slice(0, 900));
  await c.page.locator("text=" + NAME).first().scrollIntoViewIfNeeded().catch(() => {});
  await shot(c.page, "coach-scorecard-home-batting");
  await at(c.page, "mc-innings-1").first().tap({ timeout: 3000 }).catch(() => {});
  await c.page.waitForTimeout(600);
  const rows = (await at(c.page, "mc-bowl-row").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  ok("...and the bowling is under B's mark, not A's", rows.some((t) => marked("92").test(t)) && !rows.some((t) => marked("91").test(t)), rows.join(" | "));
  await c.page.locator('[data-testid="mc-bowl-row"]').first().scrollIntoViewIfNeeded().catch(() => {});
  await shot(c.page, "coach-scorecard-home-bowling");
  await c.ctx.close();

  // ══ 4. The parents ══════════════════════════════════════════════
  group("4. Each boy's parent sees her own son and his figures");
  for (const [email, mine, theirs, runs, label] of /** @type {const} */ ([[PARENT_A, A, B, 5, "one"], [PARENT_B, B, A, 6, "two"]])) {
    const s = await open();
    await signIn(s.page, email);
    await waitFor(async () => (await at(s.page, "family-home-body").count()) > 0, 15000);
    await afterReads(s.page, 2000);
    const kids = await s.page.evaluate(() => [...document.querySelectorAll("[data-child]")].map((e) => e.getAttribute("data-child")));
    ok(`parent ${label}: one child drawn, her own`, kids.length > 0 && kids.every((k) => k === mine) && !kids.includes(theirs), JSON.stringify(kids));
    const home = await body(s.page);
    if (DEBUG) console.log(`  · parent ${label}:`, home.slice(0, 1500));
    ok(`parent ${label}: the other boy's mark is nowhere`, !marked(label === "one" ? "92" : "91").test(home), home.slice(0, 500));
    await shot(s.page, `parent-${label}-home`);
    await at(s.page, "family-trend").first().scrollIntoViewIfNeeded().catch(() => {});
    await shot(s.page, `parent-${label}-figures`);
    const other = runs === 5 ? 6 : 5;
    ok(`parent ${label}: his ${runs} runs, not the other's ${other}`,
       new RegExp(`He made ${runs} off 2\\b`).test(home) && new RegExp(`made ${runs} runs in 1 innings`).test(home)
       && !new RegExp(`made ${other} (off|runs)`).test(home), home.slice(0, 1200));
    ok(`parent ${label}: ${label === "two" ? "his wicket" : "no wicket, he never bowled"}`, /took 1 for 0|taken 1 wicket/.test(home) === (label === "two"), home.slice(0, 1200));
    await fits(s.page, `parent ${label}'s home`);
    await s.ctx.close();
  }

  // ══ 5. The scorebook ════════════════════════════════════════════
  group("5. A scorebook: two opposition boys typed alike stay two, and the name asks which");
  await q(`insert into feature_grant (key, school_id, granted, note) values ('scorebook_import', $1, true, 'smoke-browser-names-apart')`, [HIL]);
  const [{ id: PAST }] = await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
     values ($1, '1XI', 'Twin Book Prep', (sa_today() - 2)::timestamp AT TIME ZONE 'Africa/Johannesburg' + interval '10 hours', 'T20', 20, 'scheduled') returning id`, [HIL]);
  const jpg = join(STORE, "page-one.jpg");
  writeFileSync(jpg, jpegWithMetadata({ salt: 5 }));
  const sb = await open();
  const R = sb.page;
  const rt = async (/** @type {string} */ id) => { await at(R, id).first().tap({ timeout: 8000 }); await R.waitForTimeout(300); };
  await signIn(R, "scorer@example.invalid");
  await (await destByWord(R, /^Matches$|^Match Centre$/)).tap({ timeout: 8000 });
  await afterReads(R, 1500);
  await openDetails(R, PAST);
  await afterReads(R, 1200);
  await rt("sb-start");
  await at(R, "sb-upload").waitFor({ timeout: 8000 });
  await R.setInputFiles('[data-testid="sb-file"]', jpg);
  await at(R, "sb-thumb-1").waitFor({ timeout: 15000 });
  await rt("sb-next");
  await rt("sb-add-innings-go");
  await rt("sb-add-bowler-0"); await rt("sb-add-bowler-0");
  await rt("sb-add-batter-0");
  const options = await at(R, "sb-in-0.batting.0.ref").locator("option").allInnerTexts();
  ok("the school's boys in the book's list are told apart", options.some((t) => marked("91").test(t)) && options.some((t) => marked("92").test(t)), options.join(" | ").replace(/\s+/g, " "));
  const name = async (/** @type {string} */ cell) => { const el = at(R, `sb-in-${cell}`); await el.fill(OTHER); await el.press("Tab"); await R.waitForTimeout(250); };
  await at(R, "sb-in-0.batting.0.ref").selectOption(A);
  await at(R, "sb-in-0.batting.0.howOut").selectOption("caught");
  await name("0.bowling.0.ref"); await name("0.bowling.1.ref");
  await name("0.batting.0.fielderRef");
  const which = at(R, "sb-which-0.batting.0.fielderRef");
  ok("a third cell with the name asks which one", await waitFor(async () => (await which.count()) > 0), await body(R));
  const opts = await which.locator("option").allInnerTexts();
  ok("...offering each by his place, or another boy", opts.some((t) => /bowler no\. 1/.test(t)) && opts.some((t) => /bowler no\. 2/.test(t)) && opts.some((t) => /Another boy/.test(t)), opts.join(" | "));
  await which.scrollIntoViewIfNeeded().catch(() => {});
  await shot(R, "scorebook-which");
  await fits(R, "the scorebook card");
  await at(R, "sb-in-0.bowling.1.ref").scrollIntoViewIfNeeded().catch(() => {});
  await shot(R, "scorebook-two-bowlers");
  await sb.ctx.close();

  ok("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e, apiErr.join("").slice(-800));
} finally {
  await q(`delete from feature_grant where key = 'scorebook_import' and school_id = $1 and note = 'smoke-browser-names-apart'`, [HIL]).catch(() => {});
  await browser.close();
  api.kill();
  await pool.end();
  rmSync(STORE, { recursive: true, force: true });
}

console.log(`\n${"─".repeat(52)}\nNAMES-APART BROWSER WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
