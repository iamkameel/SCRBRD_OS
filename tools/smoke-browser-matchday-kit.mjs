#!/usr/bin/env node
/**
 * The match-day kit, walked (docs/pilot/MATCH_DAY_REHEARSAL.md;
 * tools/demo/matchday.mjs). RUN BY HAND, on a database of your own on this
 * machine, never in CI:
 *
 *   unset SCRBRD_DB; export SCRBRD_DB=scrbrd_<yours> SCRBRD_PORT_OFFSET=<yours>
 *   flock /tmp/scrbrd-db.lock node tools/migrate.mjs --reset --seed
 *   VITE_API_BASE= pnpm build
 *   node tools/smoke-browser-matchday-kit.mjs [--out ./matchday-shots]
 *
 * WHAT IT BUILDS FIRST, as the owner, only what is missing: the local stand-in
 * for the 330 invented players (tools/demo/local-330.mjs: the real file is kept
 * out of the repository), the demo cast (tools/demo-cast.mjs, its own file,
 * unchanged), then the kit itself (tools/demo/matchday.mjs, its own file,
 * unchanged), at the first whole hour Westville Main is free, five overs.
 *
 * THEN ONE BROWSER PER ROLE, each through its own step, as Kameel will on the
 * demo (sign in by email, the code left blank):
 *
 *   1  the coach (coach.wes.1xi) sees the fixture on his Match day card
 *   2  the parent (WES number 1's) sees the fixture and her son's two lifts
 *   3  the driver: the driving parent (number 2's) sees her two lifts; the
 *      minibus driver (driver.wes) sees his trip on his day screen
 *   4  the scorer (scorer1.wes) opens the pad and scores an over
 *   5  the umpire (official.wes) sees his duty on the match page
 *   6  the spectator, signed out, sees the public page
 *
 * AND FOUR FACTS, reported as found (nothing here fixes them):
 *   (a) the collection handover at the end of the lift home: in the car, left,
 *       handed over, and the parent's "Confirm collected"
 *   (b) a notice's link: the parent's "A seat on a lift is confirmed", opened,
 *       and where "See the fixture" lands, before the start and once live
 *   (c) the manhattan on the public match page's Analytics, beside the
 *       signed-in Match Centre's
 *   (d) the captain's view for the pupil captain (pupil.wes.1xi): his card,
 *       and the Captain section on this fixture, before the start and once live
 *
 * One line a step (OK or FAIL, what was seen), a screenshot a step in --out.
 * Exit 1 if any of the six steps fails; the facts are facts, not failures.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal, dbName } from "./db-url.mjs";
import { local330Sql } from "./demo/local-330.mjs";

refuseUnlessLocal("smoke-browser-matchday-kit");
const argv = process.argv.slice(2);
const OUT = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : "./matchday-shots";
mkdirSync(OUT, { recursive: true });
const PORT = port(8996);
const BASE = `http://127.0.0.1:${PORT}`;
const WAIT = 20000;
const GROUND = "ffffffff-0000-0000-0000-000000000002";

const owner = new pg.Client({ connectionString: ownerUrl() });
await owner.connect();
const q = async (t, p = []) => (await owner.query(t, p)).rows;
const run = (cmd, args) => new Promise((res, rej) => {
  const c = spawn(process.execPath, [cmd, ...args], { stdio: ["ignore", "pipe", "pipe"] });
  let err = ""; c.stderr.on("data", (d) => { err += d; });
  c.on("exit", (code) => (code === 0 ? res() : rej(new Error(`${cmd} exited ${code}: ${err.slice(-400)}`))));
});
const tmp = `/tmp/scrbrd-matchday-kit-${dbName()}`;
mkdirSync(tmp, { recursive: true });

// ── 0 · The ground under the kit, built as far as this machine can ──
console.log(`Database ${dbName()}: building what is missing`);
if ((await q(`select count(*)::int n from player where id::text like 'de300000-0000-4000-8000-%'`))[0].n === 0) {
  await owner.query(local330Sql());
  console.log("  the local stand-in for the 330: loaded (tools/demo/local-330.mjs)");
}
if (!(await q(`select 1 from app_user where email = 'coach.wes.1xi@example.invalid'`)).length) {
  await run("tools/demo-cast.mjs", [join(tmp, "cast.sql")]);
  await owner.query(readFileSync(join(tmp, "cast.sql"), "utf8"));
  console.log("  the demo cast: pasted (tools/demo-cast.mjs, as generated)");
}
// The first whole hour, at least 30 minutes away and still today (the pad scores a fixture on its own day),
// that Westville Main is free for five overs (db/133's clash).
const [slot] = await q(`
  SELECT to_char(g AT TIME ZONE 'Africa/Johannesburg', 'YYYY-MM-DD') AS d, to_char(g AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') AS t
    FROM generate_series(date_trunc('hour', now() + interval '30 minutes', 'Africa/Johannesburg') + interval '1 hour',
                         (sa_today() + time '23:00') AT TIME ZONE 'Africa/Johannesburg', interval '1 hour') g
   WHERE NOT EXISTS (SELECT 1 FROM match m WHERE m.ground_id = $1 AND m.status NOT IN ('postponed', 'abandoned')
                       AND m.starts_at < fixture_ends_at(g, 'cricket', 'T20', 5)
                       AND fixture_ends_at(m.starts_at, m.sport, m.format, m.overs) > g)
   ORDER BY g LIMIT 1`, [GROUND]);
if (!slot) {
  console.error("✗ Westville Main has no free hour left today (each run of this walk books one). Reset the database (see the header), or run it tomorrow.");
  await owner.end();
  process.exit(2);
}
await run("tools/demo/matchday.mjs", [join(tmp, "md.sql"), "--at", slot.t, "--date", slot.d, "--overs", "5"]);
const results = await owner.query(readFileSync(join(tmp, "md.sql"), "utf8"));
const summary = [].concat(results).find((r) => r.fields?.some((f) => f.name === "what"))?.rows ?? [];
const M = summary.find((r) => r.what === "Fixture id")?.value;
if (!M) { console.error("✗ the kit made no fixture"); process.exit(1); }
const who = (re) => summary.find((r) => re.test(r.what))?.value;
const PARENT = who(/^Parent of WES 1XI number 1\b/), DRIVER_PARENT = who(/^Parent of WES 1XI number 2\b/);
console.log(`  the kit: fixture ${M}, ${slot.d} ${slot.t} (Johannesburg), 5 overs; parent ${PARENT}, driving parent ${DRIVER_PARENT}`);
const offers = Object.fromEntries((await q(`select leg, id from lift_offer where match_id = $1 and state in ('open','closed')`, [M])).map((r) => [r.leg, r.id]));
const seats = await q(`select s.id, s.leg, s.player_id, p.squad_no from lift_seat s join player p on p.id = s.player_id
                        where s.match_id = $1 and s.state = 'confirmed' order by s.leg, p.squad_no`, [M]);
const [trip] = await q(`select id from trip where match_id = $1`, [M]);

// ── The API, as the demo service runs (dev sign-in, public pages, the client served) ──
const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "smoke-matchday-kit-secret", PUBLIC_PAGES: "on", PUBLIC_NAME_INITIALS: "on",
         PUBLIC_PSEUDONYM_SECRET: "smoke-matchday-kit-pseudonyms-0123456789abcdef", PUBLIC_TRUST_PROXY_HOPS: "1",
         SERVE_CLIENT: "apps/web/dist" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(String(d)));
for (let i = 0; i < 120; i++) {
  try { const r = await fetch(`${BASE}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 250));
}

// ── The walk ──
/** @type {import("playwright-core").Browser} */
let browser;
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = WAIT) {
  const end = Date.now() + ms;
  for (;;) { let v = null; try { v = await fn(); } catch { /* moved */ } if (v) return v; if (Date.now() > end) return v; await sleep(300); }
}
let failed = 0, n = 0;
const facts = {};
/** One step: fn returns what was seen, or throws. Photographs `page`. */
async function step(name, page, fn, { fact = null } = {}) {
  n += 1;
  let ok = true, seen = "";
  try { seen = String((await fn()) ?? ""); } catch (e) { ok = false; seen = String(e?.message ?? e); }
  if (page) await page.screenshot({ path: join(OUT, `${String(n).padStart(2, "0")}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}.png`) }).catch(() => {});
  if (fact) { facts[fact] = `${ok ? "" : "NOT AS EXPECTED: "}${seen}`; console.log(`FACT ${fact} ${name} — ${squash(seen).slice(0, 400)}`); return; }
  if (!ok) failed += 1;
  console.log(`${ok ? "OK  " : "FAIL"} ${String(n).padStart(2, "0")} ${name} — ${squash(seen).slice(0, 300)}`);
}
const need = (v, what) => { if (!v) throw new Error(`not seen: ${what}`); return v; };

/** A person in a browser of his own, signed in through the sign-in screen by email, the code left blank. */
async function person(email, viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
  await ctx.route(/(firebaseinstallations|firebase\.googleapis|google-analytics|googletagmanager|firebaselogging|fonts\.g)/, (r) => r.abort("blockedbyclient"));
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
  await page.locator("button:not([disabled]), a", { hasText: /Get Started|Log In/ }).first().click({ timeout: 8000 }).catch(() => {});
  await page.locator("#login-email").fill(email, { timeout: 8000 });
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 8000 });
  const inside = await until(() => tid(page, "os-main").count(), WAIT);
  await afterReads(page, 1500);
  return { email, ctx, page, errors, inside };
}
async function go(p, key) {
  const l = await destLocator(p.page, key);
  need(await l.count(), `${key} in ${p.email}'s menu`);
  await l.click({ timeout: 8000 });
  await afterReads(p.page, 1200);
}
async function openMatch(p) {
  await go(p, "matches");
  const b = tid(p.page, `mc-open-${M}`);
  need(await until(() => b.count()), `the fixture on ${p.email}'s Match Centre`);
  await b.first().click({ timeout: 8000 });
  need(await until(() => tid(p.page, "match-view").count()), "the match page");
  await afterReads(p.page, 1200);
}

try {
  browser = await chromium.launch({ ...launchOptions() });

  // 1 · The coach
  const coach = await person("coach.wes.1xi@example.invalid");
  await step("Coach sees the fixture on his Match day card", coach.page, async () => {
    need(coach.inside, "signed in");
    const card = tid(coach.page, "day-matchday").and(coach.page.locator(`[data-match="${M}"]`));
    // The first few fixtures of the week are drawn; the rest fold under "Later" (MatchDayCard.jsx).
    if (!(await until(() => card.count(), 8000))) await tid(coach.page, "matchday-later-toggle").first().click({ timeout: 4000 }).catch(() => {});
    need(await until(() => card.count()), `day-matchday for ${M.slice(0, 8)}`);
    return `card: "${squash(await card.first().innerText()).slice(0, 160)}"`;
  });
  await coach.ctx.close();

  // 2 · The parent: the fixture and her son's lifts
  const parent = await person(PARENT);
  await step("Parent sees her son's two lifts on her Home", parent.page, async () => {
    need(parent.inside, "signed in");
    const out = tid(parent.page, `lift-day-family-${offers.out}`), back = tid(parent.page, `lift-day-family-${offers.back}`);
    need(await until(() => out.count()), "the lift there");
    need(await back.count(), "the lift home");
    return `there: "${squash(await out.innerText()).slice(0, 110)}" · home: "${squash(await back.innerText()).slice(0, 110)}"`;
  });
  await step("Parent sees the fixture in her Matches", parent.page, async () => {
    await go(parent, "fixtures");
    const row = tid(parent.page, `fixture-row-${M}`);
    need(await until(() => row.count()), `fixture-row-${M.slice(0, 8)}`);
    return squash(await row.innerText()).slice(0, 160);
  });

  // 3 · The drivers
  const driver = await person(DRIVER_PARENT);
  await step("Driving parent sees her two lifts", driver.page, async () => {
    need(driver.inside, "signed in");
    const out = tid(driver.page, `lift-day-driver-${offers.out}`), back = tid(driver.page, `lift-day-driver-${offers.back}`);
    need(await until(() => out.count()), "her lift there");
    need(await back.count(), "her lift home");
    return `there: "${squash(await out.innerText()).slice(0, 120)}"`;
  });
  const bus = await person("driver.wes@example.invalid");
  await step("Minibus driver sees his trip on his day screen", bus.page, async () => {
    need(bus.inside, "signed in");
    const t = bus.page.locator(`[data-testid="driver-trip"][data-trip-id="${trip.id}"]`);
    need(await until(() => t.count()), `driver-trip ${trip.id.slice(0, 8)}`);
    return squash(await t.innerText()).slice(0, 160);
  });
  await bus.ctx.close();

  // (b) a notice's link: the parent's seat-confirmed notice → "See the fixture"
  //     (the fixture's page before the start; its match page once it is live)
  const noticeLink = (when) => step(`the parent's lift notice opens the fixture (${when})`, parent.page, async () => {
    await go(parent, "notices");
    // The family's own Notices (family.jsx: article "notice"), newest first: this fixture's is the first.
    const row = parent.page.locator('[data-testid="notice-row"], [data-testid="notice"]', { hasText: /A seat on a lift is confirmed/ }).first();
    need(await until(() => row.count()), 'the notice "A seat on a lift is confirmed"');
    await row.locator('[data-testid="notice-open"]').first().click({ timeout: 6000 }).catch(() => {});
    await parent.page.waitForTimeout(500);
    const link = row.locator('[data-testid="notice-subject"]');
    need(await until(() => link.count(), 6000), "a link on the opened notice");
    const words = squash(await link.first().innerText());
    await link.first().click({ timeout: 6000 });
    await afterReads(parent.page, 1500);
    const landed = parent.page.locator('[data-testid="fixture-detail"], [data-testid="match-view"]');
    const got = await until(() => landed.count(), 10000);
    const at = got ? await landed.first().getAttribute("data-match") : null;
    const kind = got ? await landed.first().getAttribute("data-testid") : null;
    return `"${words}" → ${got ? `${kind === "match-view" ? "the match page" : "the fixture page"} of ${at === M ? "THIS fixture" : `another fixture (${String(at).slice(0, 8)})`}` : "nothing opened"}`;
  }, { fact: `b ${when}` });
  await noticeLink("before the start");

  // (d) the captain's view, before the start: his card, and the Captain section on this fixture
  const cap = await person("pupil.wes.1xi@example.invalid");
  await step("the captain's card on the pupil captain's Home", cap.page, async () => {
    need(cap.inside, "signed in");
    const card = tid(cap.page, "captain-card");
    const got = await until(() => card.count());
    if (got) return `captain card: "${squash(await card.first().innerText()).slice(0, 200)}"`;
    return `NO captain card; his Home reads "${squash(await cap.page.$eval("body", (el) => el.innerText)).slice(0, 160)}"`;
  }, { fact: "d card" });
  await step("the Captain section on this fixture, before the start", cap.page, async () => {
    await go(cap, "mymatches");
    const row = tid(cap.page, `fixture-row-${M}`);
    need(await until(() => row.count()), "this fixture in his Matches");
    await row.first().click({ timeout: 6000 });
    await afterReads(cap.page, 1500);
    const got = await until(() => tid(cap.page, "captain-section").count(), 10000);
    if (!got) return "NO Captain section on the fixture";
    const sheet = await tid(cap.page, "side-sheet").locator("li").count();
    const pitch = squash(await tid(cap.page, "captain-pitch").first().innerText().catch(() => ""));
    return `Captain section: side sheet ${sheet} named; pitch "${pitch.slice(0, 120)}"`;
  }, { fact: "d fixture" });

  // 4 · The scorer
  const scorer = await person("scorer1.wes@example.invalid");
  await step("Scorer opens the pad and scores an over", scorer.page, async () => {
    need(scorer.inside, "signed in");
    await openMatch(scorer);
    need(await until(() => tid(scorer.page, "mc-enter-scoring").count()), "Enter scoring on the match page");
    await tid(scorer.page, "mc-enter-scoring").first().click({ timeout: 8000 });
    await afterReads(scorer.page, 2500);
    const page = scorer.page;
    const body = () => page.$eval("body", (el) => el.innerText).catch(() => "");
    // The pad's blockers, as tools/demo/rehearsal.mjs clears them: the toss, the bowler, the next batter.
    const clear = async () => {
      for (let i = 0; i < 12; i++) {
        const t = await body();
        if (/The toss/.test(t) && (await tid(page, "toss-sheet").count())) {
          await tid(page, "toss-won-home").click({ timeout: 3000 }).catch(() => {});
          await tid(page, "toss-decision-bat").click({ timeout: 3000 }).catch(() => {});
          await tid(page, "toss-confirm").click({ timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(800); continue;
        }
        if (/Opening Bowler|Over \d+ Complete|who bowls/i.test(t)) {
          const c = page.locator('[data-testid="bowler-choice"]:not([disabled])').first();
          if (await c.count()) { await c.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(500); continue; }
        }
        const next = page.locator("button:not([disabled])", { hasText: /\bNEXT\b/i });
        if (await next.count()) { await next.first().click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(500); continue; }
        if (/Available to Bat|Batting Order/i.test(t)) {
          const pick = page.locator("button:not([disabled])", { hasText: /^\s*\d+\s*\n?\s*[A-Z]/ }).first();
          if (await pick.count()) { await pick.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(500); continue; }
        }
        return;
      }
    };
    const board = async () => squash(await page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / }).first().textContent({ timeout: 1500 }).catch(() => ""));
    await clear();
    if (!(await tid(page, "basic-pad").count())) {
      await tid(page, "pad-menu").click({ timeout: 2500 }).catch(() => {});
      await tid(page, "pad-basic-scoring").click({ timeout: 2500 }).catch(() => {});
    }
    need(await until(() => tid(page, "basic-pad").count()), "the pad's keys");
    for (const f of ["1", "0", "4", "0", "1", "2"]) {
      let took = false;
      for (let a = 0; a < 4 && !took; a++) {
        await clear();
        const before = await board();
        const k = page.locator('[data-testid="basic-pad"] button:not([disabled])', { hasText: new RegExp(`^${f}$`) }).first();
        if (!(await k.count())) { await page.waitForTimeout(500); continue; }
        await k.click({ timeout: 2500 }).catch(() => {});
        await page.waitForTimeout(400);
        took = (await board()) !== before;
      }
      need(took, `the pad took "${f}"`);
    }
    await clear();
    await afterReads(page, 2500);
    const [{ balls }] = await q(`select count(*)::int balls from ball_event where match_id = $1`, [M]);
    return `board "${await board()}", ${balls} events in the log`;
  });

  // 5 · The umpire (a laptop, as on the day: he reads the match page)
  const umpire = await person("official.wes@example.invalid", { width: 1280, height: 800 });
  await step("Umpire sees his duty on the match page", umpire.page, async () => {
    need(umpire.inside, "signed in");
    await openMatch(umpire);
    const text = squash(await umpire.page.$eval("body", (el) => el.innerText));
    need(/Umpire/i.test(text), "the word Umpire on the match page");
    return `match page open; officials ${/WES Umpire \(demo\)/.test(text) ? "name him (WES Umpire (demo))" : "do not name him"}`;
  });

  // 6 · The spectator
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pub = await anon.newPage();
  await step("Spectator sees the public match page", pub, async () => {
    const r = await pub.goto(`${BASE}/live/${M}`, { waitUntil: "domcontentloaded" });
    need(r?.status() === 200, `/live/${M.slice(0, 8)} answered ${r?.status()}`);
    const seen = await until(async () => { const t = squash(await pub.$eval("body", (el) => el.innerText)); return /Westville/.test(t) && /Kearsney/.test(t) ? t : null; });
    need(seen, "Westville and Kearsney on the public page");
    return seen.slice(0, 160);
  });

  // (c) the manhattan: the public Analytics tab, then the signed-in Match Centre's
  await step("the public Analytics tab: is there a manhattan?", pub, async () => {
    await pub.goto(`${BASE}/live/${M}/analytics`, { waitUntil: "domcontentloaded" });
    await until(async () => (await tid(pub, "mc-analytics").count()) || (await tid(pub, "mc-analytics-empty").count()));
    const t = squash(await pub.$eval("body", (el) => el.innerText));
    const man = (await tid(pub, "source-line-manhattan").count()) + (/manhattan/i.test(t) ? 1 : 0);
    return `public /live/:id/analytics: ${/run rate/i.test(t) ? "run rate, dot balls, boundaries, extras" : "no figures"}`
      + `${(await tid(pub, "mc-sectors-none").count()) ? ", no sector wheel (no placement)" : (await tid(pub, "mc-team-wheel").count()) ? ", the team wheel" : ""}; manhattan ${man ? "DRAWN" : "NOT drawn"}`;
  }, { fact: "c public" });
  await step("the signed-in Match Centre's Analytics: is there a manhattan?", umpire.page, async () => {
    await tid(umpire.page, "mc-tab-analytics").first().click({ timeout: 8000 });
    await afterReads(umpire.page, 1500);
    const has = await until(() => tid(umpire.page, "source-line-manhattan").count(), 10000);
    return `signed-in Match Centre (the umpire's): manhattan ${has ? "drawn (source-line-manhattan)" : "NOT drawn"}`;
  }, { fact: "c signed-in" });
  await anon.close();
  await umpire.ctx.close();
  await scorer.ctx.close();

  // (b) and (d) again, now the match is live
  await noticeLink("once live");
  await step("the captain's view once the match is live", cap.page, async () => {
    // He is still on the fixture's page: Home, then Matches, so the list is drawn (and read) afresh.
    await go(cap, "myhome");
    await go(cap, "mymatches");
    const row = tid(cap.page, `live-row-${M}`);
    need(await until(() => row.count()), "this fixture under Live now in his Matches");
    await row.first().click({ timeout: 6000 });
    await afterReads(cap.page, 1500);
    const sec = await tid(cap.page, "captain-section").count();
    return `the live fixture opens ${(await tid(cap.page, "match-view").count()) ? "its match page" : "a page"}; Captain section ${sec ? "there" : "NOT there"}`;
  }, { fact: "d live" });
  await cap.ctx.close();

  // (a) the collection handover, at the end of the lift home
  const backSeats = seats.filter((s) => s.leg === "back");
  const mine = backSeats.find((s) => s.squad_no === 1);
  await step("the collection handover at the end of the lift home", driver.page, async () => {
    // No reload: a reload signs a tab out (lib/api.js). Her Home still holds the card from step 3.
    const card = tid(driver.page, `lift-day-driver-${offers.back}`);
    need(await until(() => card.count()), "her lift home");
    const said = [];
    for (const s of backSeats) {
      const b = tid(driver.page, `lift-board-${s.id}`);
      need(await until(() => b.count(), 8000), `In the car for seat ${s.squad_no}`);
      await b.click({ timeout: 6000 }); await afterReads(driver.page, 900);
    }
    said.push(`in the car ×${backSeats.length}`);
    const left = tid(driver.page, `lift-left-${offers.back}`);
    need(await until(() => left.count(), 8000), "We have left");
    await left.click({ timeout: 6000 }); await afterReads(driver.page, 900);
    said.push("we have left");
    const hand = tid(driver.page, `lift-handover-${mine.id}`);
    need(await until(() => hand.count(), 8000), "Handed over for number 1");
    await hand.click({ timeout: 6000 }); await afterReads(driver.page, 900);
    said.push("handed over (number 1)");
    // The parent: "Confirm collected" on her Home, read afresh (away to Matches and back).
    await go(parent, "fixtures").catch(() => {});
    await go(parent, "children").catch(() => {});
    const btn = tid(parent.page, `lift-collected-${mine.id}`);
    need(await until(() => btn.count(), WAIT), `"Confirm collected" for number 1 on the parent's Home`);
    await btn.click({ timeout: 6000 }); await afterReads(parent.page, 1200);
    const [s] = await q(`select acknowledged_at is not null ack, handover_kind from lift_seat where id = $1`, [mine.id]);
    const marks = squash(await tid(parent.page, `lift-day-marks-${mine.id}`).first().innerText().catch(() => ""));
    return `${said.join(", ")}; the parent's "Confirm collected": seat acknowledged ${s.ack ? "yes" : "NO"} (handover ${s.handover_kind}); her card reads "${marks}"`;
  }, { fact: "a" });
  await parent.ctx.close();
  await driver.ctx.close();
} catch (e) {
  failed += 1;
  console.log("FAIL the walk stopped:", e?.stack ?? e);
} finally {
  await browser?.close().catch(() => {});
  api.kill();
  await owner.end();
  rmSync(tmp, { recursive: true, force: true });
  if (failed && apiErr.length) console.log("\nAPI stderr (tail):\n" + apiErr.join("").slice(-1200));
  const steps = n - Object.keys(facts).length;
  console.log(`\n${"─".repeat(60)}\nMATCH-DAY KIT WALK: ${steps - failed} of ${steps} steps passed, ${failed} failed, ${Object.keys(facts).length} facts · fixture ${M}`);
  process.exit(failed ? 1 : 0);
}
