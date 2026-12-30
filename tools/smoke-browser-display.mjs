#!/usr/bin/env node
/**
 * The ground display, signed out, in a browser (SCRBRD-133 G1).
 *
 * The API serves everything from one origin (SERVE_CLIENT=apps/web/dist): the
 * /display shell, /public-app.js and its lazy display chunk, /api/public/*.
 * Nobody signs in; the browser holds no token and sends none. At 1920×1080,
 * 1024×768 and 390×844:
 *
 *   1. Names only under the rule (the consent cases of smoke-browser-public):
 *      L Botha (consented, Hilton published) is named; Westville's consenting
 *      boy is "Batter" until Westville publishes and "R Visser" after; the
 *      office withdraws L Botha's consent and the OPEN display shows "Bowler"
 *      within a read or two (the display's reads are incremental, and a names
 *      map that changed is a full read). No full name, no first name, no
 *      date, no reason, no pseudonym, anywhere in the DOM.
 *   2. No token and no API client: the page asks for its shell, its bundle,
 *      /api/public/ and the font sheet, never with an Authorization header;
 *      no cookie, nothing in storage.
 *   3. No text under 12px at any of the three sizes, on every panel the
 *      rotation shows and on every hold.
 *   4. An unpublished fixture's /display is the one 404; a publication
 *      withdrawn while the display is open says so and stops reading.
 *   5. The rotation skips an empty panel (no pair in: no partnership) and,
 *      after a wicket, shows its fall and then resumes where it was.
 *   6. The innings break and the result hold through dwell after dwell.
 *   7. Full time: the result holds, then the display sleeps — dims, and makes
 *      no further request.
 *   8. Daylight lifts the dim token, rules the rows at 2px; Reduce motion
 *      marks the root; nothing on the page can be tapped or focused.
 *   8b. Par and pressure (G2, design §3): at a ground of the walk's own with
 *      six innings (par 80), a first innings 6 ahead says so on the Board's
 *      second line, the rate track draws par and score with "+6", and the
 *      worm panel draws the par dashed and labelled "Par here 80 (6
 *      innings)"; a chase says what it needs and that the required rate is
 *      climbing, its track the two rates, its worm the target solid; at a
 *      ground with no par nothing is said about par and no track or par line
 *      is drawn; the /par read is no-store, team-level, and an unpublished
 *      fixture's is the one 404; Reduce motion makes the ticks a cut. No
 *      pressure percentage anywhere.
 *   9. The setup section on the fixture's Publication panel, signed in as
 *      the director of sport: the link and its QR code, the three settings
 *      in the link, and "N of M named on public surfaces · K shown by
 *      position" — the count the live page itself shows, and no name.
 *  11. SCRBRD-133 G3 (EXPERIENCE_PASS Slice 2): a six that brings up a fifty
 *      is one card, FIFTY "with a six", never a six's; a four's card comes
 *      once and never on a reload; seven deliveries in one read cut to the
 *      state with no card; Reduce motion leaves nothing animating.
 *  23. Redesign slice 23 (Kameel, 9 Dec, Q3: one panel, Stitch's top band):
 *      the band — the state of the match, the total, CRR, RRR and par
 *      with its margin — at 1366 and 2560 wide; before the first ball; a stale
 *      feed and an unreachable one; and CRI-1.8's par estimate, labelled, only
 *      where par defines one, with no other percentage anywhere (group 3's
 *      sweep, 8b and the CRI-1.8 group).
 *  12. TV graphics (docs/design/TV_GRAPHICS.md §7, 27 Dec 2026): the wicket
 *      (group 5: the batter out greyed in his place until the next is named,
 *      who takes it); a person's three cards, out, in and a new bowler, one
 *      layout, by position where the rule says so, clear of the total, the
 *      smart line quiet under them; one table for the bowlers (group 5); the
 *      innings break's pages (how it was built, how the wickets fell), the
 *      match summary and the whole side's runs by area (group 13).
 *  10. EXPERIENCE_PASS Slice 2 (Q18, Q19), signed in: the Match Centre links
 *      the ground display for a fixture Hilton has published and for none it
 *      has withdrawn, and its Share hands over the public page's link where
 *      there is one, else its own, naming no child either way.
 *
 * The test hooks are the page's own: window.__SCRBRD_LIVE_MS__ (the poll),
 * __SCRBRD_DISPLAY_DWELL_MS__ (the dwell) and __SCRBRD_DISPLAY_SLEEP_MS__.
 * Every date here is relative to now() or fixed in the past; none is pinned
 * to a day a seed computes.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-display.mjs
 *   DISPLAY_SHOTS=<dir> also saves each size as drawn.
 */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import pg from "pg";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { buildPublicFixture, EXPECTED, HIL, KEARSNEY, PEOPLE, TYPED_FIELDER } from "./fixture-public.mjs";
import { writeEvents } from "./fixture-matchcentre.mjs";
import { ball, batters, bowler, inningsStart, sealInnings, deriveInnings, BALL_TYPE, INNINGS_END_REASON, parEstimate } from "@scrbrd/scoring";
import { openDetails } from "./walk-tabs.mjs";
import { sqlAgo } from "./walk-fixture.mjs";

const PORT = port(8849);
const BASE = `http://127.0.0.1:${PORT}`;
const MISSING = "77777777-0000-0000-0000-0000000fffff";
const SHOTS = process.env.DISPLAY_SHOTS || null;
const DEBUG = !!process.env.BROWSER_DISPLAY_DEBUG;
const SIZES = [[1920, 1080], [1024, 768], [390, 844]];

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 500)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", SESSION_SECRET: "browser-display-secret",
         PUBLIC_PAGES: "on", PUBLIC_PSEUDONYM_SECRET: "browser-display-pseudonyms-0123456789abcdef", PUBLIC_TRUST_PROXY_HOPS: "1",
         SERVE_CLIENT: "apps/web/dist", ALLOW_DEV_LOGIN: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));
api.stdout.on("data", (d) => { if (DEBUG) process.stdout.write(d); });

const owner = new pg.Pool({ connectionString: ownerUrl() });
const app = new pg.Pool({ connectionString: appUrl() });
const q = async (/** @type {string} */ t, /** @type {any[]} */ p = []) => (await owner.query(t, p)).rows;
async function as(/** @type {string} */ user, /** @type {string} */ text, /** @type {any[]} */ params = []) {
  const c = await app.connect();
  try {
    await c.query("BEGIN");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.device_id', 'browser-display', true)", [user]);
    const r = (await c.query(text, params)).rows;
    await c.query("COMMIT");
    return r;
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
}
const userId = async (/** @type {string} */ email) => (await q(`select id from app_user where email = $1`, [email]))[0].id;
const lastSeq = async (/** @type {string} */ m) => Number((await q(`select coalesce(max(seq), 0) as s from ball_event where match_id = $1`, [m]))[0].s);

const browser = await chromium.launch({ ...launchOptions() });
let ipN = 0;
/**
 * A fresh TV: a context of its own, from an address of its own, signed out,
 * with the page's test hooks set before its script runs.
 * @param {string} path @param {{width?: number, height?: number, hooks?: Record<string, number>, script?: string, unreachable?: boolean}} [o]
 */
async function tv(path, { width = 1920, height = 1080, hooks = {}, script = "", unreachable = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, extraHTTPHeaders: { "x-forwarded-for": `10.85.0.${++ipN}` } });
  await offline(ctx);
  // A TV whose reads never arrive (slice 23's "could not read"): the shell and bundle load, /api/public/ does not.
  if (unreachable) await ctx.route("**/api/public/**", (r) => r.abort());
  const page = await ctx.newPage();
  const init = Object.entries({ __SCRBRD_LIVE_MS__: 1000, ...hooks }).map(([k, v]) => `window.${k} = ${JSON.stringify(v)};`).join("\n");
  await page.addInitScript(init);
  // A script of the walk's own, before the page's: it is there from the first paint, and on every reload.
  if (script) await page.addInitScript(script);
  const errors = [], requests = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  page.on("request", (r) => requests.push({ url: r.url(), auth: r.headers().authorization ?? null, at: Date.now() }));
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
  return { ctx, page, res, errors, requests };
}
const tid = (/** @type {any} */ page, /** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
const panelOf = (/** @type {any} */ page) => page.evaluate(() => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel") ?? null);
/** Wait for `fn` to hold in the page. */
const until = async (/** @type {any} */ page, /** @type {any} */ fn, ms = 15000, arg = undefined) => {
  try { await page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }); return true; } catch { return false; }
};
/** Every panel the display shows over `ms`, in order, without repeats. */
async function watch(/** @type {any} */ page, ms) {
  const seen = [];
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const p = await panelOf(page);
    if (seen[seen.length - 1] !== p) seen.push(p);
    await sleep(100);
  }
  return seen;
}
/** Visible text under 12px: [size, text] for each, sr-only text excepted (as smoke-a11y counts it). */
const smallText = (/** @type {any} */ page) => page.evaluate(() => {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || el.closest(".sr-only, svg, script, style, noscript")) continue;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (cs.visibility === "hidden" || cs.display === "none" || r.width < 1 || r.height < 1) continue;
    const size = parseFloat(cs.fontSize);
    if (size < 12) out.push(`${size}px "${n.nodeValue.trim().slice(0, 24)}"`);
  }
  return out;
});
/** Anything that can be pressed or focused. */
const tappable = (/** @type {any} */ page) => page.evaluate(() => [...document.querySelectorAll(
  "a[href], button, input, select, textarea, summary, [tabindex], [role=button], [role=link], [role=tab], [onclick], [contenteditable]")]
  .map((e) => e.outerHTML.slice(0, 80)));
const text = (/** @type {any} */ page) => page.$eval("body", (/** @type {any} */ el) => el.innerText);

/** Every word the display must not show (smoke-browser-public's list). */
const NEVER = ["Daniel", "Liam", "Pieter", "Markham", "Sipho", "Ndaba", "Thabo", "Nkosi", "Musa", "Zulu", "Warren", "Guest",
  "Gareth", "Oakes", "Henry", "Bramwell", "Twelfth", "Mansfield", "hurt", "injur", "unavail", "suspend", "Ruan", "Typed"];
const leaks = (/** @type {string} */ s, /** @type {string[]} */ also = [], asText = true) => [...NEVER, ...also].filter((w) => s.includes(w))
  .concat(/\b(19|20)\d\d-\d\d-\d\d\b/.test(s) ? ["a date"] : [])
  .concat(asText && /\b[0-9a-f]{12}\b/.test(s) ? ["a pseudonym shown as text"] : []);

/** A side of eleven whose names were typed: shown by position on any public page (L6). Nobody real. */
const typedXI = (/** @type {string} */ p) => Array.from({ length: 11 }, (_, i) => ({ id: `Typed ${p} ${i + 1}`, name: `Typed ${p} ${i + 1}` }));

try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await sleep(250);
  }
  const fx = await buildPublicFixture(q);
  const { pub, pub2, ids } = fx;
  const SARAH = await userId("sarah@example.invalid");
  const REGISTRAR = await userId("registrar@example.invalid");
  const WESPUB = await userId("publisher.wes@example.invalid");
  for (const key of Object.keys(fx.guardians)) await as(fx.guardians[key], `select * from public_name_consent_set($1, true, 'public-names-2026-09')`, [ids[key]]);
  await as(SARAH, `select * from player_never_public_set($1, 'a protection order')`, [ids.markham]);
  await as(SARAH, `select * from fixture_publish($1, 'home', true)`, [pub]);

  /** A fixture of this walk's own, Hilton at home, published, with typed sides. */
  let n = 0;
  const fixture = async (/** @type {string} */ status, /** @type {(at: (ev: any, inn: number) => any) => any[]} */ build,
                         // No ground unless the case is about one (par): db/133 refuses two
                         // fixtures on one ground at once, and these are live together.
                         { ground = null, ago = "1 hour", publish = true, format = "T10" } = {}) => {
    const id = (await q(
      `insert into match (school_id, team_code, opponent, ground_id, starts_at, sport, format, overs, status)
       values ($1, '1XI', 'Kearsney College 1XI', $2, now() - $4::interval, 'cricket', $5, 10, $3) returning id`, [HIL, ground, status, ago, format]))[0].id;
    if (publish) await as(SARAH, `select * from fixture_publish($1, 'home', true)`, [id]);
    const at = (/** @type {any} */ ev, /** @type {number} */ inn) => ({ ...ev, innings: inn, id: `disp-${++n}`, clientTs: Date.parse("2026-09-30T08:00:00Z") + n * 30_000 });
    await writeEvents(q, id, build(at));
    return { id, at };
  };
  const H = typedXI("Hilton"), K = typedXI("Kearsney");
  const open0 = (/** @type {any} */ at) => [
    at(inningsStart({ battingTeam: "1XI", bowlingTeam: "Kearsney College 1XI", teamKey: "1XI", bowlingTeamKey: "Kearsney College 1XI", squad: H, bowlingSquad: K, overs: 10 }), 0),
    at(batters({ striker: H[0].id, nonStriker: H[1].id }), 0), at(bowler({ bowler: K[0].id }), 0)];
  // ROT: live, an over and two balls bowled, a pair in — every panel of the cycle has something.
  const ROT = await fixture("live", (at) => [...open0(at),
    ...[1, 0, 4, 0, 2, 1].map((v) => at(ball({ value: v }), 0)), at(bowler({ bowler: K[1].id }), 0),
    at(ball({ value: 0 }), 0), at(ball({ value: 1 }), 0)]);
  // BRK: the first innings over, the second not begun.
  // Ten overs of singles, the two bowlers turn about, and the seal.
  const firstInnings = (/** @type {any} */ at) => {
    const all = [...open0(at)];
    for (let o = 0; o < 10; o++) {
      if (o) all.push(at(bowler({ bowler: K[o % 2].id }), 0));
      for (let b = 0; b < 6; b++) all.push(at(ball({ value: 1 }), 0));
    }
    return [...all, at(sealInnings(deriveInnings(all), "overs"), 0)];
  };
  const BRK = await fixture("live", (at) => firstInnings(at));
  // FT: live in the header (nobody has finalised it), and the chase reached in the log: play has decided it.
  const FT = await fixture("live", (at) => {
    const first = firstInnings(at);
    const runs = deriveInnings(first.filter((e) => e.kind !== "innings_end")).runs;
    const need = runs + 1;
    const chase = [at(inningsStart({ battingTeam: "Kearsney College 1XI", bowlingTeam: "1XI", teamKey: "Kearsney College 1XI", bowlingTeamKey: "1XI",
      squad: K, bowlingSquad: H, overs: 10, target: need }), 1), at(batters({ striker: K[0].id, nonStriker: K[1].id }), 1), at(bowler({ bowler: H[0].id }), 1)];
    let got = 0, legal = 0;
    while (got < need) {
      if (legal && legal % 6 === 0) chase.push(at(bowler({ bowler: H[(legal / 6) % 2].id }), 1));
      chase.push(at(ball({ value: 6 }), 1)); got += 6; legal++;
    }
    return [...first, ...chase];
  });

  // ── G2: par and pressure. Two grounds of this walk's own, new each run so
  // a database walked before cannot move the figures. PAR_G: five complete
  // T10 matches with first innings of 70, 75, 80, 85 and 90, and PARC's
  // sealed 80 — six innings, par round(480 ÷ 6) = 80. FEW_G: none.
  /** Hilton's first innings of `runs` off 60 balls (twos, a one when odd, dots), the bowlers turning about. */
  const innings60 = (/** @type {any} */ at, /** @type {number} */ runs, seal = true) => {
    const all = [...open0(at)];
    const steps = [...Array(Math.floor(runs / 2)).fill(2), ...(runs % 2 ? [1] : [])];
    while (steps.length < 60) steps.push(0);
    steps.forEach((v, k) => { if (k && k % 6 === 0) all.push(at(bowler({ bowler: K[(k / 6) % 2].id }), 0)); all.push(at(ball({ value: v }), 0)); });
    // Sealed "overs_complete", the fold's own reason, which venue par's pool reads (db/74).
    return seal ? [...all, at(sealInnings(deriveInnings(all), INNINGS_END_REASON.OVERS), 0)] : all;
  };
  const PAR_G = (await q(`insert into ground (school_id, name) values ($1, $2) returning id`, [HIL, `Display par oval ${Date.now()}`]))[0].id;
  const FEW_G = (await q(`insert into ground (school_id, name) values ($1, $2) returning id`, [HIL, `Display new oval ${Date.now()}`]))[0].id;
  for (const [k, runs] of [70, 75, 80, 85, 90].entries()) {
    await fixture("complete", (at) => innings60(at, runs), { ground: PAR_G, ago: `${k + 2} days`, publish: false });
  }
  // PAR1: a first innings at three overs, 30 (ten an over): par here
  // round(80 × 18 ÷ 60) = 24, so "6 ahead"; CRR 10.00.
  const PAR1 = await fixture("live", (at) => {
    const all = [...open0(at)];
    for (let o = 0; o < 3; o++) {
      if (o) all.push(at(bowler({ bowler: K[o % 2].id }), 0));
      for (const v of [2, 2, 2, 2, 1, 1]) all.push(at(ball({ value: v }), 0));
    }
    return all;
  }, { ground: PAR_G });
  // PARC: Hilton 80 sealed; Kearsney need 81 and have 12 off three overs:
  // 69 off 42 — RRR 69 × 6 ÷ 42 = 9.86, against 81 × 6 ÷ 60 = 8.10 at the
  // start: climbing.
  const PARC = await fixture("live", (at) => {
    const chase = [at(inningsStart({ battingTeam: "Kearsney College 1XI", bowlingTeam: "1XI", teamKey: "Kearsney College 1XI", bowlingTeamKey: "1XI",
      squad: K, bowlingSquad: H, overs: 10, target: 81 }), 1), at(batters({ striker: K[0].id, nonStriker: K[1].id }), 1), at(bowler({ bowler: H[0].id }), 1)];
    for (let o = 0; o < 3; o++) {
      if (o) chase.push(at(bowler({ bowler: H[o % 2].id }), 1));
      for (const v of [2, 2, 0, 0, 0, 0]) chase.push(at(ball({ value: v }), 1));
    }
    return [...innings60(at, 80), ...chase];
    // Started before PAR1, so the two are not on the par ground at once (db/133).
  }, { ground: PAR_G, ago: "3 hours" });
  // FEW: the same first innings at a ground with no record: nothing about par.
  const FEW = await fixture("live", (at) => {
    const all = [...open0(at)];
    for (let o = 0; o < 3; o++) {
      if (o) all.push(at(bowler({ bowler: K[o % 2].id }), 0));
      for (const v of [2, 2, 2, 2, 1, 1]) all.push(at(ball({ value: v }), 0));
    }
    return all;
  }, { ground: FEW_G });

  group("1. Names only under the rule, at three sizes");
  for (const [w, h] of SIZES) {
    const v = await tv(`/display/${pub}`, { width: w, height: h });
    ok(`${w}×${h}: the shell answers 200, noindex`, v.res?.status() === 200 && /noindex/.test(v.res?.headers()["x-robots-tag"] ?? ""));
    ok(`${w}×${h}: the display draws the Board`, await until(v.page, () => !!document.querySelector('[data-testid="display-total"]')), (await text(v.page)).slice(0, 200));
    const bowl = await tid(v.page, "display-bowler").innerText().catch(() => "");
    ok(`${w}×${h}: the bowler on is L Botha (consented, Hilton published)`, /^L Botha\b/.test(bowl), bowl);
    const bats = await v.page.locator('[data-testid="display-batter"]').allInnerTexts();
    ok(`${w}×${h}: Westville's batters are "Batter" — R Visser consented, but Westville has not published`,
       bats.length === 2 && bats.every((b) => /^●?\s*(on strike: )?Batter\b/.test(b.replace(/\n/g, " "))), bats.join(" | "));
    const body = await text(v.page), html = await v.page.content();
    ok(`${w}×${h}: nothing the rule forbids, in the text or the DOM`, leaks(body).length === 0 && leaks(html, ["Visser"], false).length === 0,
       [...leaks(body), ...leaks(html, ["Visser"], false)].join(","));
    if (SHOTS) await v.page.screenshot({ path: `${SHOTS}/display-pub-${w}x${h}.png` });
    ok(`${w}×${h}: no console errors`, v.errors.length === 0, v.errors.join(" | "));
    await v.ctx.close();
  }
  {
    // One display stays open while the rule's inputs change under it.
    const v = await tv(`/display/${pub}`);
    await until(v.page, () => !!document.querySelector('[data-testid="display-bowler"]'));
    await as(WESPUB, `select * from fixture_publish($1, 'away', true)`, [pub]);
    ok("Westville publishes: the open display names R Visser within a few reads",
       await until(v.page, () => [...document.querySelectorAll('[data-testid="display-batter"]')].some((e) => /R Visser/.test(e.textContent)), 20000),
       (await v.page.locator('[data-testid="display-batter"]').allInnerTexts()).join(" | "));
    const [w] = await as(REGISTRAR, `select ok, reason from public_name_consent_set($1, false, 'public-names-2026-09', $2)`, [ids.botha, fx.guardians.botha]);
    ok("the office withdraws L Botha's consent", w.ok === true, w.reason);
    ok("...and the OPEN display shows \"Bowler\" — a changed names map is a full read, never a label held from before",
       await until(v.page, () => /^Bowler\b/.test(document.querySelector('[data-testid="display-bowler"]')?.textContent ?? ""), 20000),
       await tid(v.page, "display-bowler").innerText().catch(() => ""));
    ok("...and \"Botha\" is nowhere on it", !(await v.page.content()).includes("Botha"));
    ok("no console errors (names changing under an open display)", v.errors.length === 0, v.errors.join(" | "));

    group("2. No token, no API client");
    const allowed = (/** @type {string} */ u) => u.startsWith("https://fonts.googleapis.com/") || u.startsWith("https://fonts.gstatic.com/")
      || (u.startsWith(BASE) && /^\/display\/|^\/public-app\.js$|^\/assets\/|^\/api\/public\/matches\//.test(new URL(u).pathname));
    ok(`the display asked for nothing but its shell, its bundle and /api/public/ (${v.requests.length} requests)`,
       v.requests.length > 5 && v.requests.every((r) => allowed(r.url)), v.requests.map((r) => r.url).filter((u) => !allowed(u)).join(" "));
    ok("...never with an Authorization header", v.requests.every((r) => r.auth == null));
    ok("...its live reads are incremental: /log?since=", v.requests.some((r) => /\/log\?since=\d+$/.test(r.url)));
    const held = await v.page.evaluate(() => ({ cookie: document.cookie, local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
    ok("no cookie, nothing in local or session storage", held.cookie === "" && held.local.length === 0 && held.session.length === 0, JSON.stringify(held));
    await v.ctx.close();
  }

  group("3. No text under 12px, at three sizes, on every panel and hold");
  for (const [w, h] of SIZES) {
    const small = new Set();
    const seen = new Set();
    const odds = new Set(), estimates = new Set();
    for (const [id, label] of [[ROT.id, "the cycle"], [BRK.id, "the break"], [FT.id, "the result"], [PAR1.id, "par"], [PARC.id, "the chase"]]) {
      const v = await tv(`/display/${id}`, { width: w, height: h, hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 1200 } });
      await until(v.page, () => !!document.querySelector('[data-testid="display"]'));
      // Fourteen looks half a second apart: the four panels of the cycle at a 1.2 s dwell, with room.
      for (let i = 0; i < 14; i++) {
        const key = `${label}:${await panelOf(v.page)}`;
        if (SHOTS && !seen.has(key)) await v.page.screenshot({ path: `${SHOTS}/display-${key.replace(/\W+/g, "-")}-${w}x${h}.png` });
        seen.add(key);
        for (const s of await smallText(v.page)) small.add(s);
        // CRI-1.8 (Kameel, 23 Oct; as shipped): the par estimate, labelled, where par defines one (the par ground's two
        // live innings); no other percentage on any panel or hold, and nowhere else an estimate.
        const t = await text(v.page);
        // Read in the page, not by locator: a locator waits for an element that may rightly never come.
        const est = (await v.page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('[data-testid="display-estimate"]'))?.innerText ?? "")).trim();
        if (est) estimates.add(label);
        const rest = t.split("\n").filter((l) => l.trim() && l.trim() !== est);
        if (est && !/^Par estimate: \S.* \d+% · \S.* \d+%$/.test(est)) odds.add(`${key}: unlabelled "${est}"`);
        if (est && !["par", "the chase"].includes(label)) odds.add(`${key}: an estimate where par defines none`);
        for (const l of rest) if (/estimate|probab|\d\s?%/i.test(l)) odds.add(`${key}: ${l}`);
        await sleep(500);
      }
      const box = await v.page.evaluate(() => {
        const t = document.querySelector('[data-testid="display-total"]')?.getBoundingClientRect();
        return { overflow: document.documentElement.scrollWidth > innerWidth + 1, total: t ? t.right <= innerWidth + 1 && t.bottom <= innerHeight + 1 : null };
      });
      ok(`${w}×${h} (${label}): nothing wider than the screen, the total wholly on it`, !box.overflow && box.total !== false, JSON.stringify(box));
      await v.ctx.close();
    }
    ok(`${w}×${h}: no text under 12px across ${[...seen].join(", ")}`, small.size === 0, [...small].slice(0, 8).join(" · "));
    ok(`${w}×${h}: the par estimate, labelled, only where par defines one (${[...estimates].join(", ")}), and no other percentage`,
       odds.size === 0 && estimates.has("par") && estimates.has("the chase"), [...odds].slice(0, 4).join(" · "));
    ok(`${w}×${h}: the walk saw all three panels of the cycle and both holds`,
       ["the cycle:partnership", "the cycle:overs", "the cycle:bowling", "the break:break", "the result:result"].every((p) => seen.has(p)), [...seen].join(", "));
    ok(`${w}×${h}: ...and the worm, with its par line and the rate track, in the sweep (G2)`,
       ["par:worm", "the chase:worm"].every((p) => seen.has(p)), [...seen].join(", "));
  }

  group("4. Not published is not found");
  {
    const unpub = (await q(`insert into match (school_id, team_code, opponent, ground_id, starts_at, sport, format, overs, status)
      values ($1, '1XI', 'Kearsney College 1XI', $2, ${sqlAgo("1 hour")}, 'cricket', 'T10', 10, 'live') returning id`, [HIL, null]))[0].id;
    const a = await tv(`/display/${unpub}`), b = await tv(`/display/${MISSING}`), c = await tv(`/live/${MISSING}`);
    const [ta, tb, tc] = await Promise.all([a, b, c].map((x) => x.res?.text() ?? ""));
    ok("an unpublished fixture's /display: 404, the same page as a missing one's and as /live's", a.res?.status() === 404 && b.res?.status() === 404
       && ta === tb && tb === tc, `${a.res?.status()} ${b.res?.status()}`);
    ok("...noindex, no-store", /noindex/.test(a.res?.headers()["x-robots-tag"] ?? "") && a.res?.headers()["cache-control"] === "no-store");
    ok("...and no bundle was loaded for it", !a.requests.some((r) => /public-app\.js/.test(r.url)));
    const pu = await fetch(`${BASE}/api/public/matches/${unpub}/par`, { headers: { "x-forwarded-for": "10.85.2.9" } });
    const pm = await fetch(`${BASE}/api/public/matches/${MISSING}/par`, { headers: { "x-forwarded-for": "10.85.2.9" } });
    ok("...its par read (G2) is the same 404 as a missing fixture's", pu.status === 404 && pm.status === 404 && (await pu.text()) === (await pm.text()));
    for (const x of [a, b, c]) await x.ctx.close();
  }

  group("5. The rotation: an empty panel skipped; a wicket, then where it was");
  {
    const v = await tv(`/display/${ROT.id}`, { hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 1500 } });
    await until(v.page, () => !!document.querySelector('[data-testid="display-panel"] section'));
    const before = await watch(v.page, 7000);
    ok(`a pair in: the cycle shows all three (${before.join(" → ")})`, ["partnership", "overs", "bowling"].every((p) => before.includes(p)));
    // Hold the cycle on bowling, the third, with a long dwell, then the wicket.
    ok("the cycle reaches bowling", await until(v.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel") === "bowling", 10000));
    // ONE TABLE FOR THE BOWLERS (TV_GRAPHICS §10): K[0] bowled the first over (9 off it), K[1] is two balls into the second (1 off them).
    const bowl = await v.page.$$eval('[data-testid="display-panel-bowling"] tbody tr', (/** @type {Element[]} */ trs) => trs.map((tr) => ({ now: tr.getAttribute("data-now") === "true",
      cells: [...tr.children].map((c) => (c.textContent ?? "").replace(/●|bowling now: /g, "").trim()).join(" "), colour: getComputedStyle(tr).color,
      mark: getComputedStyle(/** @type {Element} */ (tr.querySelector(".dv-mark"))).color })));
    ok(`the bowlers are one table, in the order they came on, by position (${JSON.stringify(bowl.map((b) => b.cells))})`, bowl.length === 2
       && bowl[0].cells === "Bowler 1.0 0 8 0 8.00" && bowl[1].cells === "Bowler 0.2 0 1 0 3.00" && (await v.page.locator('[data-testid="display-panel-bowling"] table').count()) === 1);
    ok("...the one bowling now is lit, with the board's lime mark; the other dim", !bowl[0].now && bowl[1].now && bowl[0].colour !== bowl[1].colour && bowl[0].mark !== bowl[1].mark, JSON.stringify(bowl));
    if (SHOTS) await v.page.screenshot({ path: `${SHOTS}/display-bowlers-1920x1080.png` });
    await v.page.evaluate(() => { /** @type {any} */ (window).__SCRBRD_DISPLAY_DWELL_MS__ = 600000; });
    // THE WICKET (TV_GRAPHICS §10): each batter's box, as drawn: is he out, is he on strike, and his words without the marks.
    const boxes = () => v.page.$$eval('[data-testid="display-batter"]', (/** @type {Element[]} */ els) => els.map((e) => ({ out: e.getAttribute("data-out") === "true",
      strike: /on strike: /.test(e.textContent ?? ""), said: (e.textContent ?? "").replace(/on strike: |out: |●/g, "").trim() })));
    const pair0 = await boxes(), struck = pair0.findIndex((b) => b.strike), wkts0 = Number((await tid(v.page, "display-total").innerText()).split("/")[1]);
    await writeEvents(q, ROT.id, [ROT.at(ball({ type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled" }), 0)], await lastSeq(ROT.id));
    ok("a wicket: the fall of the wicket, within a read", await until(v.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel") === "fow", 10000),
       await panelOf(v.page));
    const pair1 = await boxes(), faced = (/** @type {string} */ t) => t.replace(/\((\d+)\)$/, (_, n) => `(${Number(n) + 1})`);
    ok("...the wickets have moved at once", Number((await tid(v.page, "display-total").innerText()).split("/")[1]) === wkts0 + 1);
    ok("...and the batter who is out is still in his place, greyed, with his final figures", pair0.length === 2 && pair1.length === 2 && struck >= 0
       && pair1[struck].out && !pair1[struck].strike && pair1[struck].said === faced(pair0[struck].said), JSON.stringify([pair0, pair1]));
    ok("...the other batter where he was, not out", !pair1[1 - struck].out && pair1[1 - struck].said === pair0[1 - struck].said, JSON.stringify(pair1));
    const dim = await v.page.$$eval('[data-testid="display-batter"]', (/** @type {Element[]} */ els) => els.map((e) => getComputedStyle(e).color));
    ok("...he in the board's dim, the other at full strength", dim[struck] !== dim[1 - struck], dim.join(" | "));
    if (SHOTS) await v.page.screenshot({ path: `${SHOTS}/display-wicket-1920x1080.png` });
    const fow = await tid(v.page, "display-panel-fow").innerText().catch(() => "");
    ok("...by position, with how he went and the score at the fall", /Batter/.test(fow) && /\bb Bowler\b/.test(fow) && /Score at the fall/.test(fow) && leaks(fow).length === 0, fow);
    const said = await tid(v.page, "display-fow-line").innerText().catch(() => "");
    ok(`...and the generator's own line for it, nobody named who is not ("${said}")`, /bowled/i.test(said) && /the striker/i.test(said) && leaks(said).length === 0);
    const t0 = Date.now();
    ok("...then BOWLING again, where the cycle was — not its start", await until(v.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel") === "bowling", 20000),
       await panelOf(v.page));
    const took = Date.now() - t0;
    ok(`...after his card's six seconds and the fall's eight (${Math.round(took / 100) / 10} s more)`, took > 8000 && took < 17000, String(took));
    await v.page.evaluate(() => { /** @type {any} */ (window).__SCRBRD_DISPLAY_DWELL_MS__ = 1500; });
    const noPair = await watch(v.page, 7000);
    ok(`no pair in (the next batter not yet out): the partnership is skipped (${noPair.join(" → ")})`,
       !noPair.includes("partnership") && noPair.includes("overs") && noPair.includes("bowling"));
    ok("...and he is still there, however long the next batter takes", (await boxes())[struck]?.out === true);
    await writeEvents(q, ROT.id, [ROT.at(batters({ striker: H[2].id }), 0)], await lastSeq(ROT.id));
    ok("the next batter is named: he takes the same place, on 0 (0), and nobody is greyed",
       await until(v.page, (/** @type {number} */ i) => { const b = [...document.querySelectorAll('[data-testid="display-batter"]')]; return b.length === 2 && !b.some((e) => e.hasAttribute("data-out")) && /0 \(0\)$/.test(b[i].textContent ?? ""); }, 10000, struck),
       JSON.stringify(await boxes()));
    ok("...the other batter never moved", (await boxes())[1 - struck].said === pair0[1 - struck].said);
    ok("the next batter in: the partnership is back in the cycle",
       await until(v.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel") === "partnership", 12000));
    ok("no console errors (the rotation)", v.errors.length === 0, v.errors.join(" | "));
    await v.ctx.close();
  }

  group("5b. Scenario controls (GA-I29 A2): the scenario line in the rotation, and no stepper");
  {
    // Over three and two balls of a first innings (20 legal balls, past the 12-ball minimum), a pair in.
    const live = (/** @type {any} */ at) => {
      const all = [...open0(at)];
      for (let o = 0; o < 3; o++) {
        if (o) all.push(at(bowler({ bowler: K[o % 2].id }), 0));
        for (const v of [1, 2, 0, 1, 0, 2]) all.push(at(ball({ value: v }), 0));
      }
      all.push(at(bowler({ bowler: K[1].id }), 0));
      for (const v of [1, 0]) all.push(at(ball({ value: v }), 0));
      return all;
    };
    const SCN = await fixture("live", live);
    // A chase: Hilton 60 sealed (target 61), Kearsney 18 off three overs.
    const SCC = await fixture("live", (at) => {
      const first = firstInnings(at);
      const need = deriveInnings(first.filter((e) => e.kind !== "innings_end")).runs + 1;
      const chase = [at(inningsStart({ battingTeam: "Kearsney College 1XI", bowlingTeam: "1XI", teamKey: "Kearsney College 1XI", bowlingTeamKey: "1XI",
        squad: K, bowlingSquad: H, overs: 10, target: need }), 1), at(batters({ striker: K[0].id, nonStriker: K[1].id }), 1), at(bowler({ bowler: H[0].id }), 1)];
      for (let o = 0; o < 3; o++) {
        if (o) chase.push(at(bowler({ bowler: H[o % 2].id }), 1));
        for (const v of [1, 2, 0, 1, 0, 2]) chase.push(at(ball({ value: v }), 1));
      }
      return [...first, ...chase];
    });
    // Eight legal balls: under the minimum. Same shape as live(), cut short.
    const SCY = await fixture("live", (at) => [...open0(at), ...[1, 2, 0, 1, 0, 2, 1, 0].map((v) => at(ball({ value: v }), 0))]);
    // A declaration match, past 12 balls: nothing is projected.
    const SCD = await fixture("live", live, { format: "One-Day Declaration" });
    const SCEN = /^Projected \d+ at \d+\.\d\d an over$|^At their rate so far \(\d+\.\d\d an over\): /;
    /** Every insight line the rotation shows over `ms`. */
    const insights = async (/** @type {any} */ page, /** @type {number} */ ms) => {
      const seen = new Set();
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const t = await tid(page, "display-insight").innerText().catch(() => "");
        if (t) seen.add(t);
        await sleep(200);
      }
      return [...seen];
    };
    const scenarioLines = (/** @type {string[]} */ ls) => ls.filter((l) => SCEN.test(l));
    const SIZES2 = [[1024, 768], [320, 640]];
    for (const [w, h] of SIZES2) {
      const v = await tv(`/display/${SCN.id}`, { width: w, height: h, hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 60000 } });
      ok(`${w}px: the display draws`, await until(v.page, () => !!document.querySelector('[data-testid="display-panel"] section')));
      const ls = await insights(v.page, 26000);
      ok(`${w}px: a first innings past 12 balls: the rotation shows "Projected N at X an over" (${JSON.stringify(ls)})`, scenarioLines(ls).some((l) => /^Projected \d+ at /.test(l)));
      const nav = await v.page.evaluate(() => ({
        buttons: document.querySelectorAll("button").length, output: document.querySelectorAll("output").length,
        panel: document.querySelectorAll('[data-testid*="scenario"], [aria-label*="cenario"]').length,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
      ok(`${w}px: no stepper: no buttons, no <output>, no scenario panel (${JSON.stringify(nav)})`, nav.buttons === 0 && nav.output === 0 && nav.panel === 0);
      ok(`${w}px: nothing overflows sideways (${nav.over}px)`, nav.over <= 0);
      ok(`${w}px: nothing under 12px`, (await smallText(v.page)).length === 0, (await smallText(v.page)).join(", "));
      ok(`${w}px: nothing to press or focus`, (await tappable(v.page)).length === 0);
      ok(`${w}px: no console errors`, v.errors.length === 0, v.errors.join(" | "));
      await v.ctx.close();
    }
    {
      const v = await tv(`/display/${SCC.id}`, { hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 60000 } });
      await until(v.page, () => !!document.querySelector('[data-testid="display-panel"] section'));
      const ls = await insights(v.page, 26000);
      ok(`a chase past 12 balls: the rotation shows "At their rate so far (X an over): ..." (${JSON.stringify(ls)})`, ls.some((l) => /^At their rate so far \(\d+\.\d\d an over\): .*(short|spare|last ball|finish|get there)/.test(l)));
      ok("...and still no stepper", (await v.page.evaluate(() => document.querySelectorAll("button, output").length)) === 0);
      await v.ctx.close();
    }
    for (const [label, id] of [["before 12 balls (8 bowled)", SCY.id], ["a declaration match past 12 balls", SCD.id]]) {
      const v = await tv(`/display/${id}`, { hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 60000 } });
      await until(v.page, () => !!document.querySelector('[data-testid="display-panel"] section'));
      const ls = await insights(v.page, 12000);
      ok(`${label}: no scenario line (${JSON.stringify(ls)})`, scenarioLines(ls).length === 0 && !ls.some((l) => /Projected|At their rate|At this rate/.test(l)));
      await v.ctx.close();
    }
  }

  group("6. The break and the result hold");
  {
    const b = await tv(`/display/${BRK.id}`, { hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 1000 } });
    await until(b.page, () => !!document.querySelector('[data-testid="display-panel-break"]'));
    const seenB = await watch(b.page, 5000);
    ok(`the innings break holds through five dwells (${seenB.join(" → ")})`, seenB.join() === "break");
    // TV_GRAPHICS §10: the break turns through its pages a dwell each. The first: the target, how the innings was built, the top scorers.
    await until(b.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-page") === "break", 6000);
    const words = await tid(b.page, "display-panel-break").innerText().catch(() => "");
    ok("...the chase's target in words, the top scorers and the best bowling", /Kearsney College 1XI need \d+ to win from 10 overs/.test(words) && /Top scorers/i.test(words) && /Best bowling/i.test(words), words);
    // Ten overs of singles: the opening overs 1-3 (18), the middle 4-8 (30), the last 9-10 (12), each at six an over (phases.mjs phasesFor(10)).
    const built = await b.page.$$eval('[data-testid="display-break-built"] tbody tr', (/** @type {Element[]} */ trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent).join(" ")));
    ok(`...and how it was built: opening, middle and last overs (${built.join(" | ")})`, built.join(" | ") === "Opening overs 1-3 18 0 6.00 | Middle overs 4-8 30 0 6.00 | Last overs 9-10 12 0 6.00");
    ok("...no wicket fell, so there is no page of them: the summary is next", await until(b.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-page") === "summary", 6000)
       && !(await watch(b.page, 2500)).some((p) => p !== "break"));
    await b.ctx.close();
    const r = await tv(`/display/${FT.id}`, { hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 1000 } });
    await until(r.page, () => !!document.querySelector('[data-testid="display-panel-result"]'));
    const seenR = await watch(r.page, 5000);
    ok(`the result holds through five dwells (${seenR.join(" → ")})`, seenR.join() === "result");
    ok("...in the result's words", /won by \d+ wickets?/.test(await tid(r.page, "display-result-words").innerText().catch(() => "")),
       await tid(r.page, "display-result-words").innerText().catch(() => ""));
    await r.ctx.close();
  }

  group("7. Full time: the result holds, then the display sleeps and stops reading");
  {
    const v = await tv(`/display/${FT.id}`, { hooks: { __SCRBRD_DISPLAY_SLEEP_MS__: 5000 } });
    await until(v.page, () => !!document.querySelector('[data-testid="display-panel-result"]'));
    const reads = () => v.requests.filter((x) => /\/api\/public\//.test(x.url)).length;
    const r0 = reads();
    await sleep(2500);
    ok(`before it sleeps it is still reading (${reads() - r0} reads in 2.5 s)`, reads() > r0);
    ok("after the sleep time it sleeps", await until(v.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-sleeping") === "true", 8000));
    const dim = await v.page.evaluate(() => getComputedStyle(document.querySelector(".dv-board")).opacity);
    await sleep(1300);
    ok(`...the Board dims (opacity ${await v.page.evaluate(() => getComputedStyle(document.querySelector(".dv-board")).opacity)})`,
       Number(await v.page.evaluate(() => getComputedStyle(document.querySelector(".dv-board")).opacity)) <= 0.41, dim);
    ok("...the result still on it", await tid(v.page, "display-panel-result").isVisible());
    const r1 = reads();
    await sleep(6000);
    ok(`...and in six seconds it makes no request at all (${reads() - r1})`, reads() === r1);
    await v.ctx.close();
  }

  group("8. Daylight, Reduce motion, and nothing to press");
  {
    const read = async (/** @type {string} */ qs) => {
      const v = await tv(`/display/${ROT.id}${qs}`);
      await until(v.page, () => !!document.querySelector(".dv-overs small"));
      const got = await v.page.evaluate(() => ({
        dim: getComputedStyle(document.querySelector(".dv-overs small")).color,
        rule: getComputedStyle(document.querySelector(".dv-row")).borderTopWidth,
        figure: getComputedStyle(document.querySelector('[data-testid="display-total"]')).color,
        face: getComputedStyle(document.querySelector('[data-testid="display"]')).backgroundColor,
        theme: document.querySelector('[data-testid="display"]').getAttribute("data-theme-display"),
        reduce: document.documentElement.hasAttribute("data-reduce-motion"),
        dwell: document.querySelector('[data-testid="display"]').getAttribute("data-dwell"),
      }));
      return { v, got };
    };
    const flood = await read("");
    const day = await read("?theme=daylight&dwell=long&motion=reduce");
    ok(`Floodlit: board.dim as built (${flood.got.dim}), 1px rules`, flood.got.dim === "rgb(138, 148, 165)" && flood.got.rule === "1px" && flood.got.theme === "floodlit");
    ok(`Daylight lifts the dim token (${day.got.dim}) and rules the rows at 2px`, day.got.dim === "rgb(184, 192, 204)" && day.got.rule === "2px" && day.got.theme === "daylight");
    ok("...and the board's black and white do not move", day.got.face === flood.got.face && day.got.figure === flood.got.figure && day.got.face === "rgb(11, 14, 11)");
    ok("Long dwell and Reduce motion from the same address", day.got.dwell === "long" && day.got.reduce === true && flood.got.reduce === false);
    for (const x of [flood, day]) {
      ok(`nothing to tap or focus (${x.got.theme})`, (await tappable(x.v.page)).length === 0, (await tappable(x.v.page)).join(" "));
      await x.v.page.keyboard.press("Tab");
      ok(`...Tab lands nowhere (${x.got.theme})`, await x.v.page.evaluate(() => document.activeElement === document.body || document.activeElement == null));
      const url = x.v.page.url();
      await x.v.page.mouse.click(400, 400);
      await sleep(200);
      ok(`...a click goes nowhere (${x.got.theme})`, x.v.page.url() === url);
      await x.v.ctx.close();
    }
  }

  group("8b. Par and pressure (G2), in the band (slice 23): the band's figures, the rate track, the worm's par");
  {
    /** The band's figures as drawn: "CRR 10.00 | Par 24+6" — each label, its figure and its note. */
    const band = (/** @type {any} */ page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="display-band"] > div')]
      .map((d) => `${d.querySelector("dt")?.textContent} ${d.querySelector("dd")?.textContent}`).join(" | "));
    const bandIs = (/** @type {string} */ w) => document.querySelector('[data-testid="display-band"]')
      && [...document.querySelectorAll('[data-testid="display-band"] > div')].map((d) => `${d.querySelector("dt")?.textContent} ${d.querySelector("dd")?.textContent}`).join(" | ") === w;
    const p1 = await tv(`/display/${PAR1.id}`, { hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 1500 } });
    const want1 = "CRR 10.00 | Par 24+6";
    ok(`a first innings at 30 after three overs, par here 24: the band says "${want1}"`,
       await until(p1.page, bandIs, 15000, want1), await band(p1.page));
    const rt = await p1.page.evaluate(() => {
      const t = document.querySelector('[data-testid="display-rate-track"]');
      return t && { kind: t.getAttribute("data-kind"), from: t.querySelector('[data-testid="display-rate-track-from"]')?.textContent,
        to: t.querySelector('[data-testid="display-rate-track-to"]')?.textContent, gap: t.querySelector('[data-testid="display-rate-track-gap"]')?.textContent,
        marks: [...t.querySelectorAll("[data-mark]")].map((m) => m.getAttribute("data-mark")).join(), said: t.querySelector(".sr-only")?.textContent };
    });
    ok('...the rate track: par 24 a bar, the score 30 a dot, "+6", and the same in words for a reader',
       rt?.kind === "par" && rt.from === "par 24" && /\b30$/.test(rt.to ?? "") && rt.gap === "+6" && rt.marks === "bar,dot"
       && /par 24, .*30: 6 ahead of par for this ground/.test(rt.said ?? ""), JSON.stringify(rt));
    ok("...the worm panel comes round", await until(p1.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel") === "worm", 12000));
    const worm1 = await p1.page.evaluate(() => ({
      par: !!document.querySelector('[data-testid="display-worm-par"]'),
      dash: document.querySelector('[data-testid="display-worm-par"]')?.getAttribute("stroke-dasharray"),
      label: document.querySelector('[data-testid="display-worm-par-label"]')?.textContent,
      legend: document.querySelector('[data-testid="display-worm-legend"]')?.textContent,
      said: document.querySelector('[data-testid="display-worm"] [role="img"]')?.getAttribute("aria-label"),
    }));
    ok('...the par dashed, "Par here 80 (6 innings)", the legend saying what it is',
       worm1.par && !!worm1.dash && worm1.label === "Par here 80 (6 innings)" && /Par: this ground, 6 innings \(dashed\) · proportion of overs; no DLS table loaded/.test(worm1.legend ?? "")
       && /Par here 80 \(6 innings\), dashed/.test(worm1.said ?? ""), JSON.stringify(worm1));
    const body1 = await text(p1.page);
    // D4, as CRI-1.8 changed it (Kameel, 23 Oct): no pressure figure, and the one percentage is the par estimate, labelled.
    const pcts = body1.split("\n").filter((l) => /\d\s?%/.test(l));
    ok("...no pressure figure, and no percentage but the par estimate's own line (D4, as CRI-1.8 changed it)",
       !/pressure/i.test(body1) && pcts.length === 1 && /^Par estimate: /.test(pcts[0].trim()) && leaks(body1).length === 0, pcts.join(" | ") || body1.slice(0, 300));
    const parRead = p1.requests.find((r) => /\/api\/public\/matches\/[^/]+\/par$/.test(r.url));
    ok("...read from /api/public/…/par, with no Authorization header", !!parRead && parRead.auth == null);
    const pj = await fetch(`${BASE}/api/public/matches/${PAR1.id}/par`, { headers: { "x-forwarded-for": "10.85.2.8" } });
    const pb = await pj.text();
    const pv = JSON.parse(pb);
    ok("the read: no-store, the ground's par 80 from 6 and par here 24, team-level — no innings list, no ground, no name",
       pj.headers.get("cache-control") === "no-store" && pv.venue?.par === 80 && pv.venue.n === 6 && pv.venue.parAt === 24
       && !/innings"|breakdown|ground|match_id|"name"/.test(JSON.stringify(pv.venue)) && !/cells|resource|"name"|ground/.test(pb)
       // (asText off: the answer carries the fixture's own uuid, which is no pseudonym.)
       && leaks(pb, [], false).length === 0, pb.slice(0, 300));
    ok("no console errors (par, first innings)", p1.errors.length === 0, p1.errors.join(" | "));
    await p1.ctx.close();

    const pc = await tv(`/display/${PARC.id}`, { hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 1500 } });
    const wantC = "CRR 4.00 | RRR 9.86climbing";
    ok(`a chase of 81 at 12 after three overs: the band says "${wantC}"`, await until(pc.page, bandIs, 15000, wantC), await band(pc.page));
    // Beside the total, in the scoreboard's words (TV_GRAPHICS §9), and so not said again in a sentence over it.
    const sentC = await tid(pc.page, "display-state").innerText().catch(() => "");
    ok(`...and the chase beside the total: "${sentC}"`, sentC === "Need 69 off 42", sentC);
    ok("...once: no sentence over it says it again", await tid(pc.page, "display-sentence").count() === 0);
    const pubC = await (await tv(`/live/${PARC.id}`, { width: 390, height: 844 })).page;
    await until(pubC, () => !!document.querySelector('[data-testid="mc-status-line"], [data-testid="mc-result"]'), 15000);
    const liveC = await pubC.evaluate(() => (document.querySelector('[data-testid="mc-status-line"], [data-testid="mc-result"]')?.textContent ?? "").trim());
    ok(`...the figures of the public page's own sentence: "${liveC}"`, liveC === "Kearsney College 1XI need 69 runs off 42 balls", `${liveC} | ${sentC}`);
    await pubC.context().close();
    const rc = await pc.page.evaluate(() => {
      const t = document.querySelector('[data-testid="display-rate-track"]');
      return t && { kind: t.getAttribute("data-kind"), from: t.querySelector('[data-testid="display-rate-track-from"]')?.textContent,
        to: t.querySelector('[data-testid="display-rate-track-to"]')?.textContent, gap: t.querySelector('[data-testid="display-rate-track-gap"]')?.textContent };
    });
    ok('...the rate track: CRR 4.00 against RRR 9.86, "climbing"', rc?.kind === "rate" && rc.from === "CRR 4.00" && rc.to === "RRR 9.86" && rc.gap === "climbing", JSON.stringify(rc));
    ok("...the worm comes round", await until(pc.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel") === "worm", 12000));
    const wormC = await pc.page.evaluate(() => ({
      target: document.querySelector('[data-testid="display-worm-target-label"]')?.textContent,
      lines: [...document.querySelectorAll('[data-testid="display-worm-line"]')].map((l) => l.getAttribute("data-tone")).join(),
      par: document.querySelector('[data-testid="display-worm-par-label"]')?.textContent,
    }));
    ok('...the target solid, "Target 81"; the first innings dim; the ground\'s par dashed (drawn, not said)',
       wormC.target === "Target 81" && wormC.lines === "dim,main" && wormC.par === "Par here 80 (6 innings)", JSON.stringify(wormC));
    ok("no console errors (par, the chase)", pc.errors.length === 0, pc.errors.join(" | "));
    await pc.ctx.close();

    const pf = await tv(`/display/${FEW.id}`, { hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 1500 } });
    ok('a ground with no record: the band is "CRR 10.00" alone — nothing about par',
       await until(pf.page, bandIs, 15000, "CRR 10.00") && !/par/i.test(await band(pf.page)), await band(pf.page));
    ok("...no rate track", await tid(pf.page, "display-rate-track").count() === 0);
    ok("...the worm draws no par line", await until(pf.page, () => document.querySelector('[data-testid="display"]')?.getAttribute("data-panel") === "worm", 12000)
       && await tid(pf.page, "display-worm-par").count() === 0 && await tid(pf.page, "display-worm-line").count() === 1);
    const fj = await (await fetch(`${BASE}/api/public/matches/${FEW.id}/par`, { headers: { "x-forwarded-for": "10.85.2.8" } })).json();
    ok("...its read says nothing of par: no venue, no track", fj.venue === null && fj.track.length === 0 && fj.trackOf === null, JSON.stringify(fj));
    await pf.ctx.close();

    // Reduce motion: the ticks are a cut, not a slide (§3.5, §4.3).
    const tick = async (/** @type {string} */ qs) => {
      const v = await tv(`/display/${PAR1.id}${qs}`);
      await until(v.page, () => !!document.querySelector('[data-testid="display-rate-track"] .os-tick'));
      const t = await v.page.evaluate(() => { const c = getComputedStyle(document.querySelector('[data-testid="display-rate-track"] .os-tick')); return `${c.transitionProperty} ${c.transitionDuration}`; });
      await v.ctx.close();
      return t;
    };
    const moving = await tick(""), still = await tick("?motion=reduce");
    ok(`the ticks slide by transform (${moving}); under Reduce motion they cut (${still})`,
       /transform/.test(moving) && !/^(none|all) 0s$/.test(moving) && (/^none\b/.test(still) || / 0s$/.test(still)), `${moving} | ${still}`);
  }

  group("23. Slice 23: the band at 1366 and on a large screen; before the first ball; a stale feed; could not read");
  {
    // The band (Kameel, 9 Dec, Q3: "One panel, Stitch's top band"), readable from the boundary: the chase.
    for (const [w, h] of [[1366, 768], [1024, 768], [2560, 1440]]) {
      const v = await tv(`/display/${PARC.id}`, { width: w, height: h, hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 60000 } });
      ok(`${w}×${h}: the band draws`, await until(v.page, () => !!document.querySelector('[data-testid="display-band-rrr"]'), 15000));
      const m = await v.page.evaluate(() => {
        const r = (/** @type {string} */ id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect() ?? null;
        const fs = (/** @type {string} */ sel) => { const e = document.querySelector(sel); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; };
        const inView = (/** @type {DOMRect | null} */ b) => !!b && b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1;
        const band = r("display-band"), total = r("display-total"), sentence = r("display-state");
        const vmin = Math.min(innerWidth, innerHeight);
        return {
          vmin, inView: inView(band) && inView(total) && inView(sentence),
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
          apart: !!band && !!total && (band.right <= total.left + 1 || band.bottom <= total.top + 1),
          total: fs('[data-testid="display-total"]'), sentence: fs('[data-testid="display-state"]'),
          figure: fs('[data-testid="display-band-rrr"] .dv-bfig'), label: fs('[data-testid="display-band-rrr"] dt'),
          figures: [...document.querySelectorAll('[data-testid="display-band"] > div')].map((d) => d.getAttribute("data-testid")),
          panels: document.querySelectorAll('[data-testid="display-panel"] > div').length,
        };
      });
      ok(`${w}×${h}: the state of the match, the total and the band all on the screen, apart, nothing wider than it (${JSON.stringify({ inView: m.inView, apart: m.apart, overflow: m.overflow })})`,
         m.inView && m.apart && !m.overflow);
      ok(`${w}×${h}: big from the boundary — total ${m.total}px, the state ${m.sentence}px, a band figure ${m.figure}px, its label ${m.label}px`,
         m.total >= 0.25 * m.vmin && m.sentence >= 0.045 * m.vmin && m.figure >= 0.05 * m.vmin && m.label >= Math.max(12, 0.02 * m.vmin), JSON.stringify(m));
      ok(`${w}×${h}: CRR and RRR in the band (no par in a chase that rain did not touch), one panel beneath it (${m.figures.join()}; ${m.panels})`,
         m.figures.join() === "display-band-crr,display-band-rrr" && m.panels <= 1);
      // One panel beneath the band, and the whole of it on the screen: the worm (the cycle's first) down to its source line.
      ok(`${w}×${h}: the worm comes round`, await until(v.page, () => !!document.querySelector('[data-testid="source-line-display-worm"]'), 15000));
      const foot = await v.page.evaluate(() => {
        const els = [...document.querySelectorAll('[data-testid="display-panel-worm"] *')].filter((e) => e.children.length === 0 && (e.textContent ?? "").trim());
        const low = Math.max(...els.map((e) => e.getBoundingClientRect().bottom));
        // The panel clips (overflow hidden): what is below its own bottom edge is not drawn.
        const edge = /** @type {Element} */ (document.querySelector('[data-testid="display-panel"]')).getBoundingClientRect().bottom;
        return { low: Math.round(low), edge: Math.round(edge), h: innerHeight };
      });
      ok(`${w}×${h}: ...all of it drawn, its source line too (lowest text at ${foot.low}, the panel's edge ${foot.edge}, of ${foot.h})`,
         foot.low <= Math.min(foot.edge, foot.h), JSON.stringify(foot));
      if (SHOTS) await v.page.screenshot({ path: `${SHOTS}/display-band-${w}x${h}.png` });
      ok(`${w}×${h}: no console errors`, v.errors.length === 0, v.errors.join(" | "));
      await v.ctx.close();
    }

    // Before the first ball: both sides large, the card's words, and what happens next.
    const PRE = await fixture("scheduled", () => [], { ago: "-2 hours" });
    for (const [w, h] of [[1366, 768], [390, 844]]) {
      const v = await tv(`/display/${PRE.id}`, { width: w, height: h });
      ok(`${w}×${h} before the first ball: the board opens on the sides`, await until(v.page, () => !!document.querySelector('[data-testid="display-opens"]'), 15000),
         (await text(v.page)).slice(0, 200));
      const pre = await v.page.evaluate(() => ({
        sides: [...document.querySelectorAll('[data-testid^="display-side-"]')].map((e) => e.textContent),
        sideSize: parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('[data-testid="display-side-home"]'))).fontSize),
        sentence: document.querySelector('[data-testid="display-sentence"]')?.textContent ?? null,
        opens: document.querySelector('[data-testid="display-opens"]')?.textContent ?? null,
        total: !!document.querySelector('[data-testid="display-total"]'), band: !!document.querySelector('[data-testid="display-band"]'),
        vmin: Math.min(innerWidth, innerHeight),
      }));
      ok(`...both sides, large (${pre.sideSize}px), "${pre.sentence}", "${pre.opens}"`, pre.sides.length === 2 && /Hilton College 1XI/.test(pre.sides[0] ?? "")
         && /Kearsney College 1XI/.test(pre.sides[1] ?? "") && pre.sideSize >= Math.max(20, 0.05 * pre.vmin)
         && /^Starts at \d\d:\d\d/.test(pre.sentence ?? "") && pre.opens === "The board opens with the first ball.", JSON.stringify(pre));
      ok("...no total and no band before there is a ball", !pre.total && !pre.band);
      const live = await tv(`/live/${PRE.id}`, { width: 390, height: 844 });
      await until(live.page, () => !!document.querySelector('[data-testid="mc-status-line"]'), 15000);
      const said = (await tid(live.page, "mc-status-line").innerText().catch(() => "")).trim();
      ok(`...the public page's own words: "${said}"`, said === pre.sentence, `${said} | ${pre.sentence}`);
      await live.ctx.close();
      ok("no console errors (before the first ball)", v.errors.length === 0, v.errors.join(" | "));
      await v.ctx.close();
    }

    // A stale feed: the reads stop arriving; the board holds and says how old it is, then recovers.
    {
      const v = await tv(`/display/${PARC.id}`, { hooks: { __SCRBRD_DISPLAY_STALE_MS__: 2000, __SCRBRD_DISPLAY_DWELL_MS__: 60000 } });
      await until(v.page, () => !!document.querySelector('[data-testid="display-band"]'), 15000);
      ok("a live read in: nothing said about staleness", await tid(v.page, "display-stale").count() === 0);
      await v.ctx.route("**/api/public/**", (r) => r.abort());
      ok("the reads stop: \"Last updated HH:MM · reconnecting\"", await until(v.page, () => /^Last updated \d\d:\d\d · reconnecting$/.test(
        document.querySelector('[data-testid="display-stale"]')?.textContent ?? ""), 15000), await tid(v.page, "display-stale").innerText().catch(() => ""));
      const held = await v.page.evaluate(() => ({ stale: document.querySelector('[data-testid="display"]')?.getAttribute("data-stale"),
        total: !!document.querySelector('[data-testid="display-total"]'), band: !!document.querySelector('[data-testid="display-band"]'),
        size: parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('[data-testid="display-stale"]'))).fontSize) }));
      ok(`...the board holds what it last read, marked stale, the notice ${held.size}px`, held.stale === "true" && held.total && held.band && held.size >= 12, JSON.stringify(held));
      await v.ctx.unroute("**/api/public/**");
      ok("the reads come back: the notice goes by itself", await until(v.page, () => !document.querySelector('[data-testid="display-stale"]'), 15000));
      await v.ctx.close();
    }

    // Could not read at all: one plain line that says it keeps trying.
    {
      const v = await tv(`/display/${PARC.id}`, { unreachable: true });
      ok("could not read: \"The display could not reach the match. It keeps trying.\"",
         await until(v.page, () => document.querySelector('[data-testid="display-error"]')?.textContent === "The display could not reach the match. It keeps trying.", 15000),
         (await text(v.page)).slice(0, 200));
      ok("...and nothing on it to press", (await tappable(v.page)).length === 0);
      await v.ctx.close();
    }
  }

  group("CRI-1.8: the par estimate, labelled, on the ground display, the public page and the signed-in Summary — and nothing where par is not defined");
  {
    // What the estimate must say, from the server's own par read (the same report each surface reads) and the fold.
    const expectOf = async (/** @type {string} */ id, /** @type {boolean} */ chasing) => {
      const r = await (await fetch(`${BASE}/api/public/matches/${id}/par`, { headers: { "x-forwarded-for": "10.85.2.7" } })).json();
      const evs = (await q(`select kind, payload, innings, seq from ball_event where match_id = $1 order by seq`, [id]));
      return { r, chasing, evs: evs.length };
    };
    const P1 = await expectOf(PAR1.id, false);
    // PAR1: par here 24 of 80 (six innings, 70 to 90): σ = 20 ÷ d2(6) = 20 ÷ 2.534; 30 runs, 6 ahead, f = 56 ÷ 80.
    const e1 = parEstimate({ report: P1.r, inn: { runs: 30, balls: 18, wickets: 0, overs: 10 }, chasing: false });
    ok(`PAR1's estimate, from its par read (par ${P1.r.venue?.parAt} of ${P1.r.venue?.par}, ${P1.r.venue?.n} innings, ${P1.r.venue?.range?.low}–${P1.r.venue?.range?.high}): ${e1?.batting} / ${e1?.fielding}`,
       e1?.batting === 70 && e1.fielding === 30, JSON.stringify(e1));
    const C = await expectOf(PARC.id, true);
    const ec = parEstimate({ report: C.r, inn: { runs: 12, balls: 18, wickets: 0, overs: 10 }, chasing: true, target: 81 });
    ok(`PARC's, the chase: 69 needed where par leaves 56 — ${ec?.batting} / ${ec?.fielding}, never below ${5}`, ec?.batting === 5 && ec.fielding === 95, JSON.stringify(ec));
    const said = async (/** @type {any} */ page, /** @type {string} */ testid) => (await tid(page, testid).innerText({ timeout: 15000 }).catch(() => "")).trim();
    for (const [id, want, label] of [[PAR1.id, /^Par estimate: \S.* 70% · \S.* 30%$/, "a first innings"], [PARC.id, /^Par estimate: \S.* 5% · \S.* 95%$/, "the chase"]]) {
      const d = await tv(`/display/${id}`);
      await until(d.page, () => !!document.querySelector('[data-testid="display-estimate"]'), 15000);
      const w = await said(d.page, "display-estimate");
      ok(`the ground display, ${label}: "${w}"`, want.test(w), w);
      ok("...team names only: no player, no pseudonym", leaks(w).length === 0 && !/Typed/.test(w));
      const under = await d.page.evaluate(() => {
        const b = document.querySelector('[data-testid="display-band"]'), e = document.querySelector('[data-testid="display-estimate"]');
        return !!b && !!e && (b.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      });
      ok("...under the band, as before slice 23", under);
      await d.ctx.close();
      const l = await tv(`/live/${id}`, { width: 390, height: 844 });
      await until(l.page, () => !!document.querySelector('[data-testid="mc-board-estimate"]'), 15000);
      const lw = await said(l.page, "mc-board-estimate");
      ok(`the public live page's board, ${label}, at 390: "${lw}"`, want.test(lw) && leaks(lw).length === 0, lw);
      const fs = await tid(l.page, "mc-board-estimate").evaluate((e) => parseFloat(getComputedStyle(e).fontSize)).catch(() => 0);
      ok("...on the 12px floor", fs >= 12, fs);
      ok("no console errors (estimate, public)", d.errors.length === 0 && l.errors.length === 0, [...d.errors, ...l.errors].join(" | "));
      await l.ctx.close();
    }
    for (const [id, label] of [[FEW.id, "a ground with no record"], [BRK.id, "a ground-less fixture at the innings break"]]) {
      const d = await tv(`/display/${id}`);
      await until(d.page, () => !!document.querySelector('[data-testid="display-total"]'), 15000);
      await sleep(1500);
      ok(`${label}: no estimate on the ground display, and no percentage at all`, await tid(d.page, "display-estimate").count() === 0 && !/\d\s?%/.test(await text(d.page)));
      await d.ctx.close();
      const l = await tv(`/live/${id}`);
      await until(l.page, () => !!document.querySelector('[data-testid="mc-board-total"]'), 15000);
      await sleep(1500);
      ok(`${label}: none on the public page either`, await tid(l.page, "mc-board-estimate").count() === 0);
      await l.ctx.close();
    }
    // Signed in: the director of sport's Summary of the same fixture.
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": `10.85.1.${++ipN}` } });
    await offline(ctx);
    const page = await ctx.newPage();
    await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
    await page.goto(`${BASE}/app/matches/${PAR1.id}`, { waitUntil: "networkidle" });
    const press = async (/** @type {RegExp} */ re) => {
      const b = page.locator("button:not([disabled])", { hasText: re }).first();
      if (await b.count()) { await b.click({ timeout: 5000 }).catch(() => {}); await sleep(500); }
    };
    await press(/Get Started|Log In/); await press(/sarah@example\.invalid|Director/); await press(/^Sign In$/);
    await until(page, () => !!document.querySelector('[data-testid="mc-board-estimate"]'), 20000);
    const sw = await said(page, "mc-board-estimate");
    ok(`the signed-in Summary's board says the same, by the sides' full names: "${sw}"`, /^Par estimate: Hilton College 1XI 70% · .+ 30%$/.test(sw), sw);
    await tid(page, "mc-bigscreen-open").click({ timeout: 5000 }).catch(() => {});
    await until(page, () => !!document.querySelector('[data-testid="mc-bigscreen-estimate"]'), 15000);
    const bw = await said(page, "mc-bigscreen-estimate");
    ok(`...and its Big screen: "${bw}"`, /^Par estimate: \S.* 70% · \S.* 30%$/.test(bw), bw);
    await ctx.close();
  }

  group("9. The setup section, signed in as the director of sport");
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": `10.85.1.${++ipN}` } });
    await offline(ctx);
    const page = await ctx.newPage();
    await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    // The app is at /app since SCRBRD-142; / is the public home page.
    await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
    const press = async (/** @type {RegExp} */ re) => {
      const l = page.locator("button:not([disabled])", { hasText: re }).first();
      if (await l.count()) { await l.click({ timeout: 5000 }).catch(() => {}); await sleep(500); }
    };
    await press(/Get Started|Log In/); await press(/sarah@example\.invalid|Director/); await press(/^Sign In$/);
    await sleep(1500);
    await page.locator('[data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await sleep(1500);
    await tid(page, `match-card-${pub}`).waitFor({ timeout: 6000 }).catch(() => {});
    await openDetails(page, pub);
    const shown = await until(page, () => !!document.querySelector('[data-testid="display-setup"]'), 15000);
    ok("the fixture's Publication panel carries the Ground display section (Hilton has published)", shown, (await text(page)).slice(0, 300));
    const link = () => tid(page, "display-setup-link").innerText().catch(() => "");
    const qr = () => page.locator('[data-testid="display-setup-qr"] path').getAttribute("d").catch(() => "");
    ok("the link is the display's own address, plain", (await link()) === `${BASE}/display/${pub}`, await link());
    const qr0 = await qr();
    ok("...with a QR code drawn for it", (qr0 ?? "").length > 500);
    // Slice 23: three plain steps and one primary.
    const steps = await page.locator('[data-testid="display-setup-steps"] > li').allInnerTexts();
    ok(`three steps: publish, open the link, leave it (${steps.length})`, steps.length === 3 && /^Publish the fixture\./.test(steps[0])
       && /^Open this link on the screen\./.test(steps[1])
       && steps[2] === "Leave it. It runs itself, updates every 15 seconds, and sleeps ten minutes after the result.", steps.join(" | "));
    const prim = await page.evaluate(() => [...document.querySelectorAll('[data-testid="display-setup"] button')].map((b) => b.textContent));
    ok(`one button, the primary: "Copy the display link" (${JSON.stringify(prim)})`, prim.length === 1 && prim[0] === "Copy the display link");
    ok("...and the quiet \"Open it here\", at the display's address", (await tid(page, "display-setup-open").getAttribute("href")) === `${BASE}/display/${pub}`
       && (await tid(page, "display-setup-open").innerText()).trim() === "Open it here");
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE }).catch(() => {});
    await tid(page, "display-setup-copy").click();
    ok("Copy says it copied", await until(page, () => /^Copied\./.test(document.querySelector('[data-testid="display-setup-copied"]')?.textContent ?? ""), 4000),
       await tid(page, "display-setup-copied").innerText().catch(() => ""));
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => null));
    ok("...the display's link, exactly", clip === null || clip === `${BASE}/display/${pub}`, String(clip));
    const sw = await page.evaluate(() => [...document.querySelectorAll('[data-testid="display-setup"] label')].map((l) => l.innerText.replace(/\n+/g, " — ")));
    ok(`three switches, each with one line (${JSON.stringify(sw)})`, sw.length === 3 && /^Daylight — \S/.test(sw[0]) && /^Long panels \(24 seconds\) — \S/.test(sw[1])
       && /^Reduce motion — \S/.test(sw[2]));
    ok("...and the one sentence: \"No sign-in. It shows only what the public page shows.\"",
       (await tid(page, "display-setup-promise").innerText()).trim() === "No sign-in. It shows only what the public page shows.");
    const taps = await page.evaluate(() => [...document.querySelectorAll('[data-testid="display-setup"] button, [data-testid="display-setup"] a, [data-testid="display-setup"] label, [data-testid="display-setup"] summary')]
      .map((e) => [e.textContent?.trim().slice(0, 24), Math.round(e.getBoundingClientRect().height)]).filter(([, hgt]) => hgt < 44));
    ok(`every tap 44px or more (${JSON.stringify(taps)})`, taps.length === 0);
    await tid(page, "display-setup-daylight").check();
    await tid(page, "display-setup-long").check();
    await tid(page, "display-setup-motion").check();
    ok("Daylight, Long panels and Reduce motion travel in the link", (await link()) === `${BASE}/display/${pub}?theme=daylight&dwell=long&motion=reduce`, await link());
    ok("...and the QR code follows the link", (await qr()) !== qr0);
    ok("...the switches say they are on", await tid(page, "display-setup-daylight").getAttribute("role") === "switch"
       && await tid(page, "display-setup-daylight").isChecked() && await tid(page, "display-setup-long").isChecked());
    // What the live page names of Hilton's side right now, from the public answer itself.
    const l = await (await fetch(`${BASE}/api/public/matches/${pub}/log`, { headers: { "x-forwarded-for": "10.85.2.1" } })).json();
    const s0 = l.events.find((/** @type {any} */ e) => e.kind === "innings_start" && e.innings === 0);
    const hilton = (s0?.squad ?? []).map((/** @type {any} */ m) => m.label);
    const named = hilton.filter((/** @type {string} */ x) => x !== "Batter").length;
    const line = await tid(page, "display-setup-names-home").innerText().catch(() => "");
    ok(`"${line}" — the live page's own count (${named} of ${hilton.length})`,
       line === `Home side: ${named} of ${hilton.length} named on public surfaces · ${hilton.length - named} shown by position`, line);
    ok("...no count for Westville's side (Sarah may not publish it)", await tid(page, "display-setup-names-away").count() === 0);
    const setup = await tid(page, "display-setup").innerText();
    // (asText off: the section's link carries the fixture's own uuid, which is no pseudonym.)
    ok("...and no boy's name in the section", leaks(setup, ["Erasmus", "Visser", "Botha", "Nkosi"], false).length === 0,
       leaks(setup, ["Erasmus", "Visser", "Botha", "Nkosi"], false).join(","));
    ok("...which points at consent as the way a boy is named", /consent/i.test(await tid(page, "display-setup-consent").textContent() ?? ""));
    ok("no page errors (the setup section)", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  group("4b. A publication withdrawn while the display is open");
  {
    const v = await tv(`/display/${ROT.id}`);
    await until(v.page, () => !!document.querySelector('[data-testid="display-total"]'));
    await as(SARAH, `select * from fixture_publish($1, 'home', false)`, [ROT.id]);
    ok("Hilton withdraws its side: \"This display is no longer available\"", await until(v.page, () => !!document.querySelector('[data-testid="display-gone"]'), 15000));
    const r1 = v.requests.length;
    await sleep(4000);
    ok("...and it stops reading", v.requests.length === r1, String(v.requests.length - r1));
    await v.ctx.close();
  }

  group("10. Slice 2: the signed-in Match Centre's Ground display link, published fixtures only, and its Share (Q18, Q19)");
  {
    const childWords = [...new Set([...Object.values(PEOPLE).map((x) => String(x[0])), ...KEARSNEY, TYPED_FIELDER]
      .flatMap((n) => [n, ...n.split(" ")]).concat(Object.values(EXPECTED)))];
    const SHARE = `window.__shared = []; Object.defineProperty(navigator, "share", { configurable: true, value: async (d) => { window.__shared.push(d); } });`;
    /** Sarah, signed in, on one fixture's Match Centre (a reload signs out, so each address signs in afresh). */
    const at = async (/** @type {string} */ id) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": `10.85.1.${++ipN}` } });
      await offline(ctx);
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
      await page.addInitScript(SHARE);
      await page.goto(`${BASE}/app/matches/${id}`, { waitUntil: "networkidle" });
      const press = async (/** @type {RegExp} */ re) => {
        const b = page.locator("button:not([disabled])", { hasText: re }).first();
        if (await b.count()) { await b.click({ timeout: 5000 }).catch(() => {}); await sleep(500); }
      };
      await press(/Get Started|Log In/); await press(/sarah@example\.invalid|Director/); await press(/^Sign In$/);
      await until(page, () => !!document.querySelector('[data-testid="match-view"]'), 20000);
      // Slice 10 (Kameel, 25 Nov): on a phone Share and the ground display always sit under the page's More.
      await until(page, () => !!document.querySelector('[data-testid="mc-tools-open"]'), 10000);
      if (await tid(page, "mc-tools-open").count()) {
        await tid(page, "mc-tools-open").click({ timeout: 4000 }).catch(() => {});
        await until(page, () => !!document.querySelector('[data-testid="mc-share"]'), 4000);
      }
      return { ctx, page, errors };
    };
    const a = await at(pub);
    const href = await tid(a.page, "mc-ground-display").getAttribute("href").catch(() => null);
    ok("Hilton has published: the Match Centre links the ground display, at its own address", href === `/display/${pub}`, String(href));
    await tid(a.page, "mc-share").click({ timeout: 4000 }).catch(() => {});
    await sleep(300);
    const shared = /** @type {any[]} */ (await a.page.evaluate(() => /** @type {any} */ (window).__shared));
    ok("...and Share hands over the public page's link, whose preview names no child", shared?.length === 1 && shared[0].url === `${BASE}/live/${pub}`, JSON.stringify(shared));
    const words = JSON.stringify(shared ?? []);
    ok("...with the sides and the sentence, and no child's name", /Hilton College 1XI v /.test(shared?.[0]?.title ?? "")
       && childWords.every((w) => !words.includes(w)) && leaks(`${shared?.[0]?.title ?? ""} ${shared?.[0]?.text ?? ""}`).length === 0, words);
    ok("no page errors (published)", a.errors.length === 0, a.errors.join(" | "));
    await a.ctx.close();
    // ROT's publication was withdrawn above (4b): no display is served, so no link.
    const b = await at(ROT.id);
    await sleep(800);
    ok("a fixture Hilton has withdrawn: no Ground display link", await tid(b.page, "match-view").count() === 1 && await tid(b.page, "mc-ground-display").count() === 0);
    await tid(b.page, "mc-share").click({ timeout: 4000 }).catch(() => {});
    await sleep(300);
    const own = /** @type {any[]} */ (await b.page.evaluate(() => /** @type {any} */ (window).__shared));
    ok("...and Share hands over the Match Centre's own address, nothing public", own?.length === 1 && own[0].url === `${BASE}/app/matches/${ROT.id}`, JSON.stringify(own));
    ok("no page errors (withdrawn)", b.errors.length === 0, b.errors.join(" | "));
    await b.ctx.close();
  }

  group("11. G3: the moment cards — one card a ball, once, none for a gap, and Reduce motion animates nothing");
  {
    // MOM: H[0] on 44, the stand on 46, H[0] on strike in the third over.
    const MOM = await fixture("live", (at) => [...open0(at), ...[4, 4, 4, 4, 4, 4].map((v) => at(ball({ value: v }), 0)),
      at(bowler({ bowler: K[1].id }), 0), at(ball({ value: 1 }), 0), ...[4, 4, 4, 4, 4].map((v) => at(ball({ value: v }), 0)),
      at(bowler({ bowler: K[0].id }), 0), at(ball({ value: 1 }), 0)]);
    /**
     * Every card the page draws, by kind and words, as each is added: installed before the page's own script
     * (review S4), so a card drawn in the first paint after a load or a reload is caught, not missed.
     */
    const WATCH = `window.__cards = [];
      new MutationObserver((ms) => {
        for (const m of ms) for (const n of m.addedNodes) {
          if (!(n instanceof HTMLElement)) continue;
          for (const el of [n, ...n.querySelectorAll('[data-testid="mc-moment"]')])
            if (el.getAttribute && el.getAttribute("data-testid") === "mc-moment") window.__cards.push({ kind: el.getAttribute("data-kind"), text: el.innerText });
        }
      }).observe(document, { childList: true, subtree: true });`;
    const cards = (/** @type {any} */ page) => page.evaluate(() => /** @type {any} */ (window).__cards ?? []);
    const v = await tv(`/display/${MOM.id}`, { script: WATCH });
    await until(v.page, () => !!document.querySelector('[data-testid="display-total"]'));
    await sleep(2500);
    ok("on load: no card (nothing is replayed)", (await cards(v.page)).length === 0, JSON.stringify(await cards(v.page)));
    await writeEvents(q, MOM.id, [MOM.at(ball({ value: 6 }), 0)], await lastSeq(MOM.id));
    ok("a six that brings up a fifty: a card", await until(v.page, () => (/** @type {any} */ (window).__cards ?? []).length > 0, 10000));
    await sleep(5000);
    const fifty = await cards(v.page);
    ok(`...one card, FIFTY "with a six", never a six's of its own (${JSON.stringify(fifty)})`, fifty.length === 1 && fifty[0].kind === "fifty"
       && /with a six/.test(fifty[0].text) && /Fifty/.test(fifty[0].text) && leaks(fifty[0].text).length === 0);
    await writeEvents(q, MOM.id, [MOM.at(ball({ value: 4 }), 0)], await lastSeq(MOM.id));
    ok("a four: its beat", await until(v.page, () => (/** @type {any} */ (window).__cards ?? []).some((c) => c.kind === "four"), 10000));
    const t0 = Date.now();
    ok("...gone after its two and a half seconds", await until(v.page, () => !document.querySelector('[data-testid="mc-moment"]'), 6000));
    const held = Date.now() - t0;
    await sleep(3000);
    const fours = (await cards(v.page)).filter((c) => c.kind === "four");
    ok(`...shown once, though the page read the log again since (${fours.length})`, fours.length === 1 && held < 4000, `${fours.length} cards, ${held} ms after it was seen`);
    await v.page.reload({ waitUntil: "domcontentloaded" });
    await until(v.page, () => !!document.querySelector('[data-testid="display-total"]'));
    await sleep(3500);
    ok("a reload: the four's card is not shown again", (await cards(v.page)).length === 0, JSON.stringify(await cards(v.page)));
    // Seven deliveries in one read: the third over's last three, a bowler, four more.
    await writeEvents(q, MOM.id, [...[1, 0, 4].map((x) => MOM.at(ball({ value: x }), 0)), MOM.at(bowler({ bowler: K[1].id }), 0),
      ...[4, 0, 6, 1].map((x) => MOM.at(ball({ value: x }), 0))], await lastSeq(MOM.id));
    // 46 before the six, then 6 and 4, then 1 + 0 + 4 and 4 + 0 + 6 + 1: worked out here, not read off the page.
    const runsNow = 46 + 6 + 4 + 5 + 11;
    ok(`seven deliveries in one read: the board cuts to the score (${runsNow})`,
       await until(v.page, (/** @type {number} */ r) => (document.querySelector('[data-testid="display-total"]')?.textContent ?? "").includes(String(r)), 10000, runsNow),
       await tid(v.page, "display-total").innerText().catch(() => ""));
    await sleep(3000);
    ok("...and no card for any of them", (await cards(v.page)).length === 0, JSON.stringify(await cards(v.page)));
    ok("no console errors (the cards)", v.errors.length === 0, v.errors.join(" | "));
    await v.ctx.close();
    // Reduce motion: the card appears, holds and goes; nothing slides.
    const r = await tv(`/display/${MOM.id}?motion=reduce`, { script: WATCH });
    await until(r.page, () => !!document.querySelector('[data-testid="display-total"]'));
    await sleep(1500);
    await writeEvents(q, MOM.id, [MOM.at(ball({ value: 4 }), 0)], await lastSeq(MOM.id));
    ok("Reduce motion: the four's card still comes", await until(r.page, () => !!document.querySelector('[data-testid="mc-moment"]'), 10000));
    const anim = await r.page.evaluate(() => ({
      running: document.getAnimations().filter((a) => a.playState === "running").map((a) => /** @type {any} */ (a).animationName ?? "?"),
      name: getComputedStyle(/** @type {Element} */ (document.querySelector('[data-testid="mc-moment"]'))).animationName,
    }));
    ok(`...with no animation on the page (${JSON.stringify(anim)})`, anim.running.length === 0 && anim.name === "none");
    await r.ctx.close();
  }

  group("12. TV graphics: a person's three cards, one layout, and the line quiet under them (TV_GRAPHICS §3, §10)");
  {
    // CRD: Hilton 11/0 after an over (4, 1, 0, 0, 6, 0); every name typed, so the public screen says positions.
    const CRD = await fixture("live", (at) => [...open0(at), ...[4, 1, 0, 0, 6, 0].map((v) => at(ball({ value: v }), 0))]);
    /** Every card as it is added: its kind, whether it is a person's, its words, its rows, and whether it lies clear of the total. */
    const SEE = `window.__people = [];
      new MutationObserver((ms) => {
        for (const m of ms) for (const n of m.addedNodes) {
          if (!(n instanceof HTMLElement)) continue;
          for (const el of [n, ...n.querySelectorAll('[data-testid="mc-moment"]')]) {
            if (!el.getAttribute || el.getAttribute("data-testid") !== "mc-moment") continue;
            const r = el.getBoundingClientRect(), t = document.querySelector('[data-testid="display-total"]').getBoundingClientRect();
            const line = document.querySelector('[data-testid="display-insight"]');
            window.__people.push({ kind: el.getAttribute("data-kind"), person: el.hasAttribute("data-person"), text: el.innerText.replace(/\\s+/g, " "),
              title: el.querySelector('[data-testid="mc-moment-title"]')?.textContent, name: el.querySelector('[data-testid="mc-moment-name"]')?.textContent,
              rows: [...el.querySelectorAll("dt")].map((d) => d.textContent + " " + d.nextElementSibling.textContent),
              clear: r.right <= t.left || r.bottom <= t.top || r.top >= t.bottom, inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
              small: [...el.querySelectorAll("*")].filter((e) => e.children.length === 0 && e.textContent.trim() && !e.closest(".sr-only") && parseFloat(getComputedStyle(e).fontSize) < 12).length,
              // A person's card stands under the Board and hides none of it (TV_GRAPHICS §2), and nothing on it is cut off.
              under: r.top >= document.querySelector('[data-testid="display-board"]').getBoundingClientRect().bottom, whole: el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
              lineHushed: line ? getComputedStyle(line).visibility === "hidden" : null });
          }
        }
      }).observe(document, { childList: true, subtree: true });`;
    const people = (/** @type {any} */ page) => page.evaluate(() => /** @type {any} */ (window).__people ?? []);
    const card = async (/** @type {any} */ page, /** @type {string} */ kind) => {
      await until(page, (/** @type {string} */ k) => (/** @type {any} */ (window).__people ?? []).some((/** @type {any} */ c) => c.kind === k), 10000, kind);
      return (await people(page)).find((/** @type {any} */ c) => c.kind === kind) ?? null;
    };
    for (const [w, h] of [[1920, 1080], [1366, 768], [390, 844]]) {
      const C = w === 1920 ? CRD : await fixture("live", (at) => [...open0(at), ...[4, 1, 0, 0, 6, 0].map((v) => at(ball({ value: v }), 0))]);
      const v = await tv(`/display/${C.id}`, { width: w, height: h, script: SEE, hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 600000 } });
      await until(v.page, () => !!document.querySelector('[data-testid="display-total"]'));
      await sleep(2000);
      ok(`${w}: on load, no card`, (await people(v.page)).length === 0, JSON.stringify(await people(v.page)));
      await writeEvents(q, C.id, [C.at(bowler({ bowler: K[1].id }), 0)], await lastSeq(C.id));
      const nb = await card(v.page, "new_bowler");
      ok(`${w}: a bowler comes on: his card, by position, "Into the attack", no rows before he has bowled (${JSON.stringify(nb)})`, nb?.person && nb.title === "New bowler" && nb.name === "Bowler"
         && /Into the attack/.test(nb.text) && nb.rows.length === 0 && leaks(nb.text).length === 0);
      if (SHOTS) { await sleep(700); await v.page.screenshot({ path: `${SHOTS}/display-card-bowler-${w}x${h}.png` }); }
      await until(v.page, () => !document.querySelector('[data-testid="mc-moment"]'), 8000);
      await writeEvents(q, C.id, [C.at(ball({ value: 0 }), 0), C.at(ball({ type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled" }), 0)], await lastSeq(C.id));
      const out = await card(v.page, "wicket");
      // H[0] hit 4, 1; H[1] 0, 0, 6, 0; the over ends, H[0] faces: 0, then bowled. 5 off 4, one four.
      ok(`${w}: a batter out: WICKET, his name by the rule, how he went, and five rows of this match (${JSON.stringify(out)})`, out?.person && out.title === "Wicket" && out.name === "Batter" && /b Bowler/.test(out.text)
         && out.rows.join("|") === "Runs 5|Balls 4|Fours 1|Sixes 0|Strike rate 125.0" && leaks(out.text).length === 0);
      ok(`${w}: ...clear of the total, inside the screen, nothing under 12px`, out?.clear && out.inside && out.small === 0, JSON.stringify(out));
      ok(`${w}: ...under the Board, covering nothing on it, and nothing on the card cut off`, out?.under && out.whole && nb?.under && nb.whole, JSON.stringify([out, nb]));
      ok(`${w}: ...and the smart line says nothing while the card stands`, out?.lineHushed !== false, JSON.stringify(out));
      if (SHOTS) { await sleep(700); await v.page.screenshot({ path: `${SHOTS}/display-card-out-${w}x${h}.png` }); }
      const t0 = Date.now();
      ok(`${w}: ...gone after about six seconds`, await until(v.page, () => !document.querySelector('[data-testid="mc-moment"]'), 9000) && Date.now() - t0 > (SHOTS ? 2300 : 3000), String(Date.now() - t0));
      ok(`${w}: the line speaks again: the wicket in the scorecard's words, by position`, await until(v.page, () => { const l = document.querySelector('[data-testid="display-insight"]');
        return !!l && getComputedStyle(l).visibility !== "hidden" && /^Batter b Bowler 5 \(4\)$/.test(l.textContent ?? ""); }, 8000), await tid(v.page, "display-insight").innerText().catch(() => ""));
      await writeEvents(q, C.id, [C.at(batters({ striker: H[2].id }), 0)], await lastSeq(C.id));
      const inb = await card(v.page, "new_batter");
      ok(`${w}: the next batter is named: his card, this match alone: his place in the order (${JSON.stringify(inb)})`, inb?.person && inb.title === "New batter" && inb.name === "Batter"
         && /In at No\. 3/.test(inb.text) && inb.rows.length === 0 && !/\b(age|average|career|season|matches)\b/i.test(inb.text) && inb.clear && inb.small === 0);
      if (SHOTS) { await sleep(700); await v.page.screenshot({ path: `${SHOTS}/display-card-in-${w}x${h}.png` }); }
      const all = await people(v.page);
      ok(`${w}: three cards, one each, no child's photograph on any (${all.map((/** @type {any} */ c) => c.kind).join()})`, all.map((/** @type {any} */ c) => c.kind).join() === "new_bowler,wicket,new_batter"
         && (await v.page.locator('[data-testid="mc-moment"] img').count()) === 0);
      ok(`${w}: no console errors (the cards)`, v.errors.length === 0, v.errors.join(" | "));
      await v.ctx.close();
    }
  }

  group("13. TV graphics: the innings break's pages, the match summary and the side's runs by area (TV_GRAPHICS §10)");
  {
    const pageIs = (/** @type {any} */ page, /** @type {string} */ name, ms = 8000) => until(page, (/** @type {string} */ n) => document.querySelector('[data-testid="display"]')?.getAttribute("data-page") === n, ms, name);
    /** Does the panel's page lie inside the panel (nothing cut off), and inside the screen's width? */
    const fits = (/** @type {any} */ page) => page.evaluate(() => {
      const box = /** @type {Element} */ (document.querySelector('[data-testid="display-panel"]')).getBoundingClientRect();
      const last = [...document.querySelectorAll('[data-testid="display-panel"] section *')].filter((e) => e.children.length === 0 && (e.textContent ?? "").trim());
      const low = Math.max(0, ...last.map((e) => e.getBoundingClientRect().bottom));
      return { ok: low <= box.bottom + 1 && document.documentElement.scrollWidth <= innerWidth, low: Math.round(low), bottom: Math.round(box.bottom) };
    });
    // BRW: Hilton's ten overs with two wickets. Over 1: 1, bowled (1/1 at 0.2), the next in, 4, 0, 0, 1; then singles; over 3 begins with a wicket (12/2 at 2.1).
    const wicketInnings = (/** @type {any} */ at) => {
      const all = [...open0(at), at(ball({ value: 1 }), 0), at(ball({ type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled" }), 0), at(batters({ striker: H[2].id }), 0),
        ...[4, 0, 0, 1].map((v) => at(ball({ value: v, ...(v === 4 ? { seg: 8 } : {}) }), 0))];
      for (let o = 1; o < 10; o++) {
        all.push(at(bowler({ bowler: K[o % 2].id }), 0));
        if (o === 2) all.push(at(ball({ type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled" }), 0), at(batters({ striker: H[3].id }), 0));
        for (let b = o === 2 ? 1 : 0; b < 6; b++) all.push(at(ball({ value: 1, ...(o === 1 ? { seg: 3 } : {}) }), 0));
      }
      return [...all, at(sealInnings(deriveInnings(all), "overs"), 0)];
    };
    const BRW = await fixture("live", (at) => wicketInnings(at));
    // FTW: the same first innings, and Kearsney get there in sixes: play has decided it.
    const FTW = await fixture("live", (at) => {
      const first = wicketInnings(at);
      const need = deriveInnings(first.filter((e) => e.kind !== "innings_end")).runs + 1;
      const chase = [at(inningsStart({ battingTeam: "Kearsney College 1XI", bowlingTeam: "1XI", teamKey: "Kearsney College 1XI", bowlingTeamKey: "1XI",
        squad: K, bowlingSquad: H, overs: 10, target: need }), 1), at(batters({ striker: K[0].id, nonStriker: K[1].id }), 1), at(bowler({ bowler: H[0].id }), 1)];
      for (let got = 0, legal = 0; got < need; got += 6, legal++) {
        if (legal && legal % 6 === 0) chase.push(at(bowler({ bowler: H[(legal / 6) % 2].id }), 1));
        chase.push(at(ball({ value: 6 }), 1));
      }
      return [...first, ...chase];
    });
    // 1 + 4 + 1 in the first over, 6 in the second, 5 in the third, 6 in each of the other seven: 59 for 2.
    for (const [w, h] of [[1920, 1080], [1366, 768]]) {
      const b = await tv(`/display/${BRW.id}`, { width: w, height: h, hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 2500 } });
      ok(`${w}: the break's first page: how it was built, above the top scorers`, await pageIs(b.page, "break") && await until(b.page, () => !!document.querySelector('[data-testid="display-break-built"]'), 4000));
      const built = await b.page.$$eval('[data-testid="display-break-built"] tbody tr', (/** @type {Element[]} */ trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent).join(" ")));
      ok(`${w}: ...opening, middle and last overs, their runs and the wickets in each (${built.join(" | ")})`, built.join(" | ") === "Opening overs 1-3 17 2 5.67 | Middle overs 4-8 30 0 6.00 | Last overs 9-10 12 0 6.00");
      ok(`${w}: ...all of it inside the panel (${JSON.stringify(await fits(b.page))})`, (await fits(b.page)).ok);
      if (SHOTS) await b.page.screenshot({ path: `${SHOTS}/display-break-built-${w}x${h}.png` });
      ok(`${w}: then how the wickets fell`, await pageIs(b.page, "fell"));
      const fell = await b.page.$$eval('[data-testid="display-break-fell"] li', (/** @type {Element[]} */ ls) => ls.map((l) => ({ fell: l.getAttribute("data-fell") === "true", text: (l.textContent ?? "").replace(/\s+/g, " ").trim() })));
      ok(`${w}: ...all of them, by over, in ten places; by position, with the score at each (${JSON.stringify(fell.slice(0, 3))})`, fell.length === 10 && fell.filter((f) => f.fell).length === 2
         && /^11\/10\.2 ovBatter$/.test(fell[0].text) && /^212\/22\.1 ovBatter$/.test(fell[1].text) && fell.slice(2).every((f) => !f.fell));
      ok(`${w}: ...the target still at its head, nothing cut off, nothing under 12px`, /need 60 to win from 10 overs/.test(await tid(b.page, "display-panel-break").innerText()) && (await fits(b.page)).ok
         && (await smallText(b.page)).length === 0, JSON.stringify([await fits(b.page), await smallText(b.page)]));
      if (SHOTS) await b.page.screenshot({ path: `${SHOTS}/display-break-fell-${w}x${h}.png` });
      ok(`${w}: then the match summary`, await pageIs(b.page, "summary"));
      const sum = await tid(b.page, "display-panel-summary").innerText().catch(() => "");
      ok(`${w}: ...the innings so far, its batters beside its bowlers, and the target as its line (${sum.replace(/\s+/g, " ").slice(0, 160)})`, /Hilton College 1XI\s+59\/2/.test(sum) && /need 60 to win/.test(sum)
         && (await b.page.locator('[data-testid="display-summary-batters"] li').count()) === 4 && (await b.page.locator('[data-testid="display-summary-bowlers"] li').count()) === 2 && leaks(sum).length === 0);
      // The logo turning over (28 Dec 2026): the break's last page, inside the panel, with the score still on the Board above it.
      ok(`${w}: then the logo, turning over to read SCRBRD, inside the panel and under the score`, await pageIs(b.page, "logo")
         && await b.page.locator('[data-testid="display-panel-logo"] [role="img"][aria-label="SCRBRD"][data-turns="true"]').count() === 1
         && (await tid(b.page, "display-total").innerText()).replace(/\s/g, "") === "59/2" && (await fits(b.page)).ok, JSON.stringify(await fits(b.page)));
      if (SHOTS) { await sleep(1700); await b.page.screenshot({ path: `${SHOTS}/display-break-logo-${w}x${h}.png` }); }
      ok(`${w}: ...the break still holds, and its first page comes round again`, (await panelOf(b.page)) === "break" && await pageIs(b.page, "break"));
      ok(`${w}: no console errors (the break)`, b.errors.length === 0, b.errors.join(" | "));
      await b.ctx.close();

      const r = await tv(`/display/${FTW.id}`, { width: w, height: h, hooks: { __SCRBRD_DISPLAY_DWELL_MS__: 2500 } });
      ok(`${w}: full time: the result first`, await pageIs(r.page, "result") && await until(r.page, () => !!document.querySelector('[data-testid="display-result-words"]'), 4000));
      ok(`${w}: then the match summary`, await pageIs(r.page, "summary"));
      const inns = await r.page.$$eval('[data-testid="display-summary-innings"]', (/** @type {Element[]} */ els) => els.map((e) => ({
        head: (e.querySelector("h2")?.textContent ?? "").replace(/\s+/g, " "), bat: e.querySelectorAll('[data-testid="display-summary-batters"] li').length,
        bowl: e.querySelectorAll('[data-testid="display-summary-bowlers"] li').length, first: (e.querySelector('[data-testid="display-summary-batters"] li')?.textContent ?? "").replace(/\s+/g, " ") })));
      ok(`${w}: ...both innings, one under the other, four batters and four bowlers at most (${JSON.stringify(inns)})`, inns.length === 2 && /^Hilton College 1XI59\/2 \(10\)$/.test(inns[0].head)
         && /^Kearsney College 1XI60\/0 \(1\.4\)$/.test(inns[1].head) && inns.every((x) => x.bat >= 1 && x.bat <= 4 && x.bowl >= 1 && x.bowl <= 4));
      ok(`${w}: ...a batter not out has his star, and is shown by position`, /^Batter\d+\* not out \(\d+\)$/.test(inns[1].first), inns[1].first);
      ok(`${w}: ...one line on the state of the match: the result`, /won by 10 wickets/.test(await tid(r.page, "display-summary-line").innerText().catch(() => "")));
      ok(`${w}: ...inside the panel, nothing under 12px, no name the rule forbids (${JSON.stringify(await fits(r.page))})`, (await fits(r.page)).ok && (await smallText(r.page)).length === 0
         && leaks(await text(r.page)).length === 0);
      if (SHOTS) await r.page.screenshot({ path: `${SHOTS}/display-summary-${w}x${h}.png` });
      ok(`${w}: then the whole side's runs by area`, await pageIs(r.page, "areas"));
      const areas = await r.page.$$eval('[data-testid="display-areas-side"]', (/** @type {Element[]} */ els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ")));
      // A four through sector 8 and the second over's six singles through sector 3: 10 runs from 7 scoring shots.
      ok(`${w}: ...the side's, never a pupil's: one wheel, its count in words, and nobody named (${JSON.stringify(areas)})`, areas.length === 1 && /^Hilton College 1XI10 runs from 7 scoring shots with a place$/.test(areas[0])
         && !/Batter|Bowler/.test(await tid(r.page, "display-panel-areas").innerText()));
      ok(`${w}: ...inside the panel (${JSON.stringify(await fits(r.page))})`, (await fits(r.page)).ok && (await smallText(r.page)).length === 0);
      if (SHOTS) await r.page.screenshot({ path: `${SHOTS}/display-areas-${w}x${h}.png` });
      ok(`${w}: ...the result holds throughout, and comes round again`, (await panelOf(r.page)) === "result" && await pageIs(r.page, "result"));
      ok(`${w}: ...read from the public page's own /shots, with no token`, r.requests.some((x) => /\/api\/public\/matches\/[^/]+\/shots$/.test(x.url)) && r.requests.every((x) => x.auth == null));
      ok(`${w}: no console errors (the result's pages)`, r.errors.length === 0, r.errors.join(" | "));
      await r.ctx.close();
    }
  }
  void pub2;
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", /** @type {any} */ (e)?.stack ?? e);
} finally {
  await browser.close();
  api.kill();
  await owner.end();
  await app.end();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\nGROUND DISPLAY (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
