#!/usr/bin/env node
/**
 * The narrow-screen, keyboard and daylight pass (gap analysis I32), on the real stack.
 *
 * Match day is scorers, coaches and parents on phones, outdoors in sun. tools/smoke-a11y.mjs holds the screens it can
 * draw without a server (the pad, the cockpit, the ground display, the staff shell) to the same lists at 320; this walk
 * holds the ones that need a database, signed in as the seed's own people:
 *
 *   the parent     Home with her action list, Matches, Notices, Family
 *   a parent whose terms are not agreed on her own link: the card on Home, Matches and Family, and the terms opened from it
 *   the pupil      Home, Matches, Passport, Me
 *   the coach      Dashboard, the Match Centre list, a live fixture's six tabs, and the Coach tab
 *   wide tables    (slice 24b) at 390: the scorecard and Squad never scroll the page sideways; the name holds
 *   the scorer     his home, with the Resume card and the fixtures
 *
 * at 320, 375 and 414 in Daylight, at 320 under lights, and at 200% zoom (a 375 phone with the page zoomed, which is
 * 188px of layout). Each screen is measured by tools/a11y-narrow.mjs and every list it keeps must be empty: nothing
 * sideways, off the screen, clipped or drawn over; nothing under 12px or 44px; no text, field edge, placeholder or icon
 * under its contrast. Then the keyboard: Tab from the top of each person's Home, every stop in view and with a ring
 * whose colour is 3:1 against what is behind it. Then (redesign slice 6) the tap floor alone on EVERY place the parent,
 * the pupil, the coach, the scorer and the spectator reach from the bar, at 390 and 1366: nothing under 44 x 44.
 *
 * Names are the seed's illustrative ones (db/98) and the Match Centre fixture's (tools/fixture-matchcentre.mjs).
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-narrow.mjs
 *   NARROW_DEBUG=1 NARROW_SHOTS=/some/dir node tools/smoke-browser-narrow.mjs     print every list, keep a picture of each
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { buildMatchCentreFixture } from "./fixture-matchcentre.mjs";
import { narrowAudit, smallFieldType, tabPath } from "./a11y-narrow.mjs";
import { T } from "../apps/web/src/design/tokens.js";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { moreMenuKeys, pickTab } from "./walk-tabs.mjs";
import { destLocator } from "./walk-nav.mjs";
import { textAt } from "./walk-text.mjs";

const WEB_PORT = port(5420);
const API_PORT = port(8920);
const API = `http://127.0.0.1:${API_PORT}`;
const DEBUG = !!process.env.NARROW_DEBUG;
const SHOTS = process.env.NARROW_SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 360)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-narrow-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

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
const q = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });

/** What each of narrowAudit's lists means, for the failure line. */
const WORDS = {
  sideways: "no sideways scroll", offscreen: "nothing off the screen", clipped: "no text cut off", overlap: "nothing drawn over anything else",
  small: "no text under 12px", tiny: "nothing tapped under 44px", weak: "every text, field edge and icon clears its contrast",
};

/** A phone of this width; `zoom` 2 is the page zoomed to 200%: half the layout width at twice the pixels. */
async function open({ width, scheme, zoom = 1 }) {
  const ctx = await browser.newContext({ viewport: { width: Math.round(width / zoom), height: Math.round(720 / zoom) }, deviceScaleFactor: zoom,
    isMobile: true, hasTouch: true, colorScheme: scheme });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
async function signIn(page, email) {
  const lg = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
  if (await lg.count()) { await lg.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500); }
  await page.locator("#login-email").fill(email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 }).catch(() => {});
  await page.waitForSelector('[data-testid="os-main"]', { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1500);
}
// A screen is judged once what it reads has answered: no "Loading…" or
// "Reading…" sentence left (15 s bound, as everywhere in the walks; 8 s let
// the passport's "Reading your career figures…" be judged mid-read on a
// loaded runner, #170), and no request to the API still on the wire.
const loaded = (page) => page.waitForFunction(() => !/Loading|Reading/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});

/** One screen, held to every list. */
async function check(page, label, screen, { root = null } = {}) {
  await loaded(page);
  await afterReads(page, 400);
  const r = await narrowAudit(page, { root });
  ok(`${label} ${screen}: the screen is on the page`, r.found);
  for (const k of /** @type {const} */ (Object.keys(WORDS))) {
    ok(`${label} ${screen}: ${WORDS[k]}`, r[k].length === 0, `${r[k].length}: ${r[k].slice(0, 4).join(" · ")}`);
    if (DEBUG && r[k].length) for (const x of r[k].slice(0, 14)) console.log(`   [${label} ${screen}] ${k}: ${x}`);
  }
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${label.replace(/[^a-z0-9]+/gi, "-")}-${screen}.png`) }).catch(() => {});
  return r;
}

/** Tab through a screen: every stop is on the screen and shows a ring. */
async function keyboard(page, label, screen) {
  const stops = await tabPath(page, 60);
  ok(`${label} ${screen}: Tab reaches ${stops.length} controls`, stops.length > 0);
  const hidden = stops.filter((s) => !s.on);
  ok(`${label} ${screen}: every stop is brought into view`, hidden.length === 0, hidden.slice(0, 3).map((s) => s.label).join(" · "));
  const bare = stops.filter((s) => !s.ring && !s.shadow);
  ok(`${label} ${screen}: every stop shows a focus ring`, bare.length === 0, bare.slice(0, 3).map((s) => s.label).join(" · "));
}


try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (SHOTS) await mkdir(SHOTS, { recursive: true });

  // A live fixture with a real log, for the Match Centre's tabs (the same one smoke-browser-matchcentre.mjs reads).
  const fx = await buildMatchCentreFixture(q);

  const mnav = (page, key) => page.locator(`[data-testid="mnav-${key}"]`).first().click({ timeout: 5000 }).then(() => page.waitForTimeout(1200)).catch(() => false);
  const PERSONAS = {
    parent: { email: "parent@example.invalid", screens: [["home", null], ["matches", "fixtures"], ["notices", "notices"], ["family", "family"]] },
    // N Cele's link is verified and the terms are not agreed (db/98): his section is the card, everywhere.
    gated: { email: "parent.cele@example.invalid", screens: [["home", null], ["matches", "fixtures"], ["family", "family"]] },
    pupil: { email: "pillay@example.invalid", screens: [["home", null], ["matches", "mymatches"], ["passport", "passport"], ["me", "me"]] },
    scorer: { email: "scorer@example.invalid", screens: [["home", null]] },
    coach: { email: "coach@example.invalid", screens: [["dashboard", null], ["matches", "matches"]] },
  };
  /** The runs: [label, width, scheme, zoom, the size of the person's text] */
  const RUNS = [
    ["Daylight @320", 320, "light", 1], ["Daylight @375", 375, "light", 1], ["Daylight @414", 414, "light", 1],
    ["Floodlit @320", 320, "dark", 1], ["Daylight 200% of 375", 375, "light", 2],
    // Kameel's own phone, 26 Dec 2026: 393 wide, its text a step above normal.
    ["Daylight @393, text at 130", 393, "light", 1, 1.3],
  ];

  for (const [label, width, scheme, zoom, text = 1] of RUNS.filter(([l]) => !process.env.NARROW_ONLY || l.includes(process.env.NARROW_ONLY))) {
    group(`${label}`);
    for (const [who, p] of Object.entries(PERSONAS)) {
      const { ctx, page, errors } = await open({ width, scheme, zoom });
      try {
        await signIn(page, p.email);
        if (text !== 1) await textAt(page, text);
        ok(`${label} ${who}: signs in`, await page.locator('[data-testid="os-main"]').count() === 1);
        for (const [screen, key] of p.screens) {
          if (key) await mnav(page, key);
          await check(page, `${label} ${who}`, screen);
        }
        if (who === "gated") {
          // The card on each screen, then the whole text opened from it on Home. Nothing is agreed: the seed's state stays.
          await mnav(page, "children");
          await page.locator('[data-testid="family-gate-read"]').click({ timeout: 5000 }).catch(() => {});
          await page.locator('[data-testid="family-terms-text"]').waitFor({ timeout: 5000 }).catch(() => {});
          ok(`${label} gated: the card opens the terms in place`, await page.locator('[data-testid="family-terms-text"]').count() === 1);
          await check(page, `${label} gated`, "terms");
          await page.locator('[data-testid="family-terms-close"]').click({ timeout: 4000 }).catch(() => {});
        }
        if (who === "coach") {
          // The Match Centre's live fixture: every tab, and the Coach tab.
          await mnav(page, "matches");
          await page.locator(`[data-testid="mc-open-${fx.live}"]`).click({ timeout: 6000 }).catch(() => {});
          await afterReads(page, 1800);
          ok(`${label} coach: the live fixture opens`, await page.locator('[data-testid="match-view"]').count() === 1);
          // CRI-1.3: on a phone Partnerships, Analytics and Match details are under More; slice 10: his strip leads
          // with the Coach tab, with Commentary under More.
          for (const t of ["summary", "scorecard", "commentary", "partnerships", "analytics", "details"]) {
            await pickTab(page, t).catch(() => {});
            await page.waitForTimeout(600);
            await check(page, `${label} coach`, `match-${t}`);
          }
          if (await pickTab(page, "coach").then(() => true, () => false)) {
            await page.waitForTimeout(1800);
            await check(page, `${label} coach`, "match-coach");
          }
          // Back to the list, so the keyboard pass below starts where it always has (the Match Centre's address is the list's).
          await page.locator('[data-testid="mc-back"]').click({ timeout: 4000 }).catch(() => {});
          await page.locator('[data-testid="match-view"]').waitFor({ state: "detached", timeout: 4000 }).catch(() => {});
        }
        if (width === 320 && zoom === 1) {
          // The keyboard, from the top of the person's first screen.
          await page.reload({ waitUntil: "networkidle" });
          await page.waitForTimeout(1800);
          await keyboard(page, `${label} ${who}`, p.screens[0][0]);
        }
        ok(`${label} ${who}: no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
      } catch (e) {
        ok(`${label} ${who}: the walk threw`, false, /** @type {any} */ (e).message);
      } finally {
        await ctx.close();
      }
    }
  }
  // ── The pad, where the text is large or the phone small ──
  // Its title bar keeps the way out, Hand over and the menu on the screen, the match whole under them or beside them;
  // its four tabs keep each word inside its own tab.
  group("The pad's bars at every width, with text at 100, 130 and 150");
  if (!process.env.NARROW_ONLY) {
    const { ctx, page, errors } = await open({ width: 393, scheme: "light" });
    try {
      await signIn(page, PERSONAS.coach.email);
      await mnav(page, "matches");
      await page.locator("main button", { hasText: /^\s*Resume scoring/ }).first().click({ timeout: 6000 });
      await page.waitForSelector('[data-testid="pad-titlebar"]', { timeout: 10000 });
      const take = page.locator("button", { hasText: /Take over scoring/ }).first();
      await take.waitFor({ timeout: 6000 }).catch(() => {});
      if (await take.count()) await take.click();
      await page.waitForSelector('[data-testid="pad-tabs"]', { timeout: 10000 });
      for (const text of [1, 1.3, 1.5]) {
        for (const width of [320, 360, 393, 412]) {
          await textAt(page, 1);
          await page.setViewportSize({ width, height: 720 });
          await textAt(page, text);
          // Its letters changed under it: the bar asks again, as it does when it is next drawn.
          await page.evaluate(() => window.dispatchEvent(new Event("resize")));
          await page.waitForTimeout(150);
          const bad = await page.evaluate(() => {
            const out = [], bar = document.querySelector('[data-testid="pad-titlebar"]'), tabs = document.querySelector('[data-testid="pad-tabs"]');
            for (const b of [...bar.querySelectorAll("button"), ...tabs.querySelectorAll("button")]) {
              const r = b.getBoundingClientRect();
              if (r.left < 0 || r.right > window.innerWidth + 0.5) out.push(`${b.textContent} off the screen`);
              if (r.height < 43.9 || r.width < 43.9) out.push(`${b.textContent} ${Math.round(r.width)}x${Math.round(r.height)}`);
            }
            for (const b of tabs.querySelectorAll("button")) {
              const r = b.getBoundingClientRect(), w = b.lastElementChild.getBoundingClientRect();
              if (w.left < r.left - 0.5 || w.right > r.right + 0.5) out.push(`${b.textContent} wider than its tab`);
            }
            const words = document.createTreeWalker(bar.querySelector("[data-title]"), NodeFilter.SHOW_TEXT);
            for (let n; (n = words.nextNode());) {
              if (!n.parentElement?.checkVisibility()) continue;
              for (const m of n.data.matchAll(/\S+/g)) {
                const g = document.createRange();
                g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length);
                const r = g.getBoundingClientRect();
                if (new Set([...g.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(`"${m[0]}" is cut in pieces`);
                if (r.right > window.innerWidth) out.push(`"${m[0]}" off the screen`);
              }
            }
            return out;
          });
          ok(`the pad at ${width}, text at ${text * 100}: every key and word of its bars whole and on the screen`, bad.length === 0, bad.join(" · "));
        }
      }
      ok("the pad: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
    } catch (e) { ok("the pad's bars: the walk threw", false, /** @type {any} */ (e).message); }
    await ctx.close();
  }

  // ── CRI-1.3: every tab in two taps at 360, with nothing cut ──
  // The coach has the most tabs (the six and his own). The strip and the menu are measured in the page, as
  // narrowAudit measures: each control inside the screen and its strip, its words not cut by its own box, 44px
  // to tap and 12px to read. Then each tab is reached from the Summary, counting the taps.
  group("Every tab in two taps at 360 (CRI-1.3)");
  {
    const { ctx, page, errors } = await open({ width: 360, scheme: "light" });
    try {
      await signIn(page, "coach@example.invalid");
      await mnav(page, "matches");
      await page.locator(`[data-testid="mc-open-${fx.live}"]`).click({ timeout: 6000 }).catch(() => {});
      await afterReads(page, 1800);
      ok("360 coach: the live fixture opens", await page.locator('[data-testid="match-view"]').count() === 1);
      /** Every control of the strip, or of the open menu, measured where it is drawn. */
      const measure = (/** @type {string} */ sel) => page.evaluate(({ sel, tap, read }) => {
        const box = document.querySelector(sel);
        if (!box) return null;
        const W = window.innerWidth, b = box.getBoundingClientRect();
        const ctrls = [...box.querySelectorAll('[role="tab"], [data-testid="mc-more"], [role="menuitemradio"]')];
        return {
          names: ctrls.map((e) => (e.textContent ?? "").trim()),
          cut: ctrls.filter((e) => { const r = e.getBoundingClientRect(); return r.left < Math.max(0, b.left) - 1 || r.right > Math.min(W, b.right) + 1 || e.scrollWidth > e.clientWidth + 1; })
            .map((e) => (e.textContent ?? "").trim()),
          scrolls: box.scrollWidth > box.clientWidth + 1,
          floors: ctrls.filter((e) => { const r = e.getBoundingClientRect(); return r.height < tap || r.width < tap || parseFloat(getComputedStyle(e).fontSize) < read; })
            .map((e) => (e.textContent ?? "").trim()),
          animation: getComputedStyle(box).animationName,
        };
      }, { sel, tap: T.floor.target, read: T.floor.read });
      const strip = await measure('[data-testid="mc-tabs-row"]');
      // Slice 10 (question 7, §2.5): where his assignment covers this side (lib/cockpit.js cockpitGate), his strip is
      // Coach, Summary, Scorecard; everyone else's Summary, Scorecard, Commentary.
      const hasCoach = strip?.names[0] === "Coach";
      ok(`360: the strip is ${hasCoach ? "Coach, Summary, Scorecard" : "Summary, Scorecard, Commentary"} and More`,
         strip?.names.join(" · ") === (hasCoach ? "Coach · Summary · Scorecard · More" : "Summary · Scorecard · Commentary · More"), strip?.names.join(" · "));
      ok("360: none of them cut, and the strip does not scroll sideways", !!strip && strip.cut.length === 0 && !strip.scrolls, strip?.cut.join(" · "));
      ok("360: each 44px to tap and 12px or more to read", !!strip && strip.floors.length === 0, strip?.floors.join(" · "));
      // Open, and still: drawn, with its drop-in (mcMenuIn, a scale) run out, so what is measured is the menu at rest.
      const menuOpen = () => page.waitForFunction(() => {
        const m = document.querySelector('[data-testid="mc-more-menu"]');
        return !!m && m.getAnimations({ subtree: true }).every((a) => a.playState === "finished");
      }, null, { timeout: 4000 }).catch(() => {});
      await page.locator('[data-testid="mc-more"]').tap({ timeout: 4000 }).catch(() => {});
      await menuOpen();
      const menu = await measure('[data-testid="mc-more-menu"]');
      ok(`360: More opens ${hasCoach ? "Commentary, " : ""}Partnerships, Analytics, Match details`,
         menu?.names.join(" · ") === [...(hasCoach ? ["Commentary"] : []), "Partnerships", "Analytics", "Match details"].join(" · "), menu?.names.join(" · "));
      ok("360: the menu's items on the screen, uncut, 44px to tap and 12px to read", !!menu && menu.cut.length === 0 && menu.floors.length === 0, [...(menu?.cut ?? []), ...(menu?.floors ?? [])].join(" · "));
      ok("360: the menu drops in (mcMenuIn)", menu?.animation === "mcMenuIn", menu?.animation);
      await page.keyboard.press("Escape");
      await page.locator('[data-testid="mc-more-menu"]').waitFor({ state: "detached", timeout: 4000 }).catch(() => {});
      ok("360: Escape closes it and gives focus back to More", await page.locator('[data-testid="mc-more-menu"]').count() === 0
         && await page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "mc-more");
      // The rest by keyboard, as the WAI-ARIA APG's menu button has it (Kameel, 29 Oct): the arrows, End and Home move
      // within the menu, Escape gives focus back to More, and Tab and Shift+Tab leave it and close it, never kept inside.
      for (const c of await moreMenuKeys(page)) ok(`360: ${c.name}`, c.pass, c.detail);

      const LABEL = { summary: "Summary", coach: "Coach", scorecard: "Scorecard", commentary: "Commentary", partnerships: "Partnerships", analytics: "Analytics", details: "Match details" };
      const far = [];
      for (const t of Object.keys(LABEL).filter((k) => k !== "coach" || hasCoach)) {
        // From the Summary each time: one tap there, then count.
        await page.locator('[data-testid="mc-tab-summary"]').tap({ timeout: 4000 }).catch(() => {});
        await page.locator('[data-testid="mc-panel-summary"]').waitFor({ timeout: 4000 }).catch(() => {});
        let taps = 0;
        const direct = page.locator(`[data-testid="mc-tab-${t}"]`);
        if (await direct.count()) { await direct.tap({ timeout: 4000 }).catch(() => {}); taps = 1; }
        else {
          await page.locator('[data-testid="mc-more"]').tap({ timeout: 4000 }).catch(() => {});
          await menuOpen();
          await page.locator(`[data-testid="mc-tab-${t}"]`).tap({ timeout: 4000 }).catch(() => {});
          taps = 2;
        }
        await page.locator(`[data-testid="mc-panel-${t}"]`).waitFor({ timeout: 4000 }).catch(() => {});
        await afterReads(page, 0);
        const open = await page.locator(`[data-testid="mc-panel-${t}"]`).count() === 1;
        const said = taps === 2 ? (await page.locator('[data-testid="mc-more"]').innerText().catch(() => "")).trim() : LABEL[t];
        if (!open || said !== LABEL[t]) far.push(`${t}: ${taps} taps, panel ${open ? "open" : "not open"}, More says "${said}"`);
        if (taps === 2) {
          const after = await measure('[data-testid="mc-tabs-row"]');
          if (!after || after.cut.length) far.push(`${t}: with More naming it, cut: ${after?.cut.join(" · ")}`);
        }
      }
      ok("360: every tab opens in two taps or fewer, and More names the one chosen under it, uncut", far.length === 0, far.join(" | "));
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.locator('[data-testid="mc-more"]').tap({ timeout: 4000 }).catch(() => {});
      await menuOpen();
      ok("360, reduced motion: the menu simply appears", (await measure('[data-testid="mc-more-menu"]'))?.animation === "none");
      ok("360 coach: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
    } catch (e) {
      ok("360: the walk threw", false, /** @type {any} */ (e).message);
    } finally {
      await ctx.close();
    }
  }
  // ── Redesign slice 24b: wide tables at 390 ──
  // The page never scrolls sideways; the name column holds, inside the screen; the scorecard keeps R and B beside
  // the name and opens 4s, 6s and SR in the row; every short head has its full name for a screen reader. Squad's
  // rows are a list, held to the same page rule. The standings are held in smoke-browser-results (its league).
  group("Wide tables at 390 (redesign slice 24b)");
  {
    const { ctx, page, errors } = await open({ width: 390, scheme: "light" });
    /** The page's sideways overflow, and any name cell outside the screen. */
    const pageFits = (/** @type {string} */ names) => page.evaluate((sel) => {
      const W = document.documentElement.clientWidth;
      const over = document.scrollingElement.scrollWidth - W;
      const out = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < -0.5 || r.right > W + 0.5); })
        .map((e) => e.textContent.trim().slice(0, 30));
      return { over, out, n: document.querySelectorAll(sel).length };
    }, names);
    try {
      await signIn(page, "coach@example.invalid");
      await mnav(page, "matches");
      await page.locator(`[data-testid="mc-open-${fx.live}"]`).click({ timeout: 6000 }).catch(() => {});
      await afterReads(page, 1800);
      await pickTab(page, "scorecard").catch(() => {});
      await page.locator('[data-testid="mc-scorecard"]').waitFor({ timeout: 6000 }).catch(() => {});
      await afterReads(page, 400);
      const sc = await pageFits('[data-testid="mc-bat-open"], [data-testid="mc-bowl-row"] [role="rowheader"]');
      ok("390 scorecard: no sideways page scroll", sc.over <= 0, `${sc.over}px`);
      ok("390 scorecard: every name holds inside the screen", sc.n > 0 && sc.out.length === 0, `${sc.n} names; out: ${sc.out.join(" · ")}`);
      const heads = await page.$$eval('[data-testid="mc-scorecard"] [role="columnheader"][aria-label]', (els) => els.map((e) => `${e.textContent.trim()}=${e.getAttribute("aria-label")}`));
      ok("390 scorecard: R and B beside the name, each head with its full name", heads.includes("R=Runs") && heads.includes("B=Balls faced") && !heads.some((h) => /^(4s|6s|SR)=/.test(h)), heads.join(" "));
      ok("390 scorecard: the bowling keeps all five, each head with its full name (28 Dec 2026)", ["O=Overs", "M=Maidens", "R=Runs conceded", "W=Wickets", "Econ=Economy rate"].every((h) => heads.includes(h)), heads.join(" "));
      await page.locator('[data-testid="mc-bat-open"]').first().click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(300);
      const folded = await page.locator('[data-testid="mc-bat-folded"]').first().innerText().catch(() => "");
      ok("390 scorecard: his row opens to Fours, Sixes and Strike rate", /Fours/.test(folded) && /Sixes/.test(folded) && /Strike rate/.test(folded), folded);
      const bowled = await page.locator('[data-testid="mc-bowl-row"]').first().locator('[role="cell"]').allInnerTexts();
      const bowlHeads = await page.locator('[data-testid="mc-bowling"] [role="columnheader"]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")).filter(Boolean));
      ok("390 scorecard: a bowler's five figures are all in his row, maidens and economy too", bowled.length === 5 && bowlHeads.join() === "Overs,Maidens,Runs conceded,Wickets,Economy rate", `${bowled.join(" ")} / ${bowlHeads.join()}`);
      const after = await pageFits('[data-testid="mc-bat-open"]');
      ok("390 scorecard: rows open, still no sideways page scroll", after.over <= 0, `${after.over}px`);
      await check(page, "Daylight @390 coach", "scorecard-folded");
      await page.locator('[data-testid="mc-back"]').click({ timeout: 4000 }).catch(() => {});
      await page.locator('[data-testid="match-view"]').waitFor({ state: "detached", timeout: 4000 }).catch(() => {});
      // Squad's rows, on the coach's side.
      const sq = await destLocator(page, "squad");
      if (await sq.count()) { await sq.click({ timeout: 6000 }).catch(() => {}); await afterReads(page, 1500); }
      await page.locator('[data-testid="squad-rows"]').waitFor({ timeout: 8000 }).catch(() => {});
      const sr = await pageFits('[data-testid^="squad-open-"]');
      ok("390 Squad: no sideways page scroll", sr.over <= 0, `${sr.over}px`);
      ok("390 Squad: every boy's name holds inside the screen", sr.n > 0 && sr.out.length === 0, `${sr.n} rows; out: ${sr.out.join(" · ")}`);
      ok("390 coach (slice 24b): no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
    } catch (e) {
      ok("390 (slice 24b): the walk threw", false, /** @type {any} */ (e).message);
    } finally {
      await ctx.close();
    }
  }
  // ── Redesign slice 6: the tap floor on every pilot screen ──
  // The lists above hold each person's first screens to everything at 320. This holds EVERY place a pilot person
  // reaches from the bar to the one floor: each bar item, its sections and the links beside them, each row the
  // family page opens, Settings, the concern page and the alerts, at 390 (a phone) and 1366 (the rail). Nothing
  // tapped under 44 x 44 (T.floor.target, through narrowAudit). Only the tap list is asked here; a calendar month
  // that runs off a phone is another slice's. TAP_CEILING is a screen's known allowance: none, every one is 0.
  group("The tap floor on every pilot screen (redesign slice 6)");
  {
    /** @type {Record<string, number>} "<person> <screen>" → targets under 44 it may still have. */
    const TAP_CEILING = {};
    const TAP_PERSONAS = {
      parent: { email: "parent@example.invalid", min: 6 },
      pupil: { email: "pillay@example.invalid", min: 5 },
      coach: { email: "coach@example.invalid", min: 14 },
      scorer: { email: "scorer@example.invalid", min: 8 },
      spectator: { email: "spectator@example.invalid", min: 8 },
    };
    /** The test ids of the visible buttons (or anything, with `any`) matching `sel`, once each, in page order. */
    const visible = (/** @type {string} */ sel, /** @type {RegExp | null} */ skip = null, any = false) =>
      async (/** @type {import("playwright-core").Page} */ page) => {
        const found = await page.$$eval(sel, (els) => els.map((e) => ({ id: /** @type {HTMLElement} */ (e).dataset.testid ?? "", button: e.tagName === "BUTTON", shown: e.getBoundingClientRect().width > 0 })));
        return [...new Set(found.filter((f) => f.id && f.shown && (any || f.button) && !(skip && skip.test(f.id))).map((f) => f.id))];
      };
    const bar = visible('[data-testid^="mnav-"], [data-testid^="nav-"], [data-testid="topbar-alerts"]', /badge|group|signout/);
    const sections = visible('[data-testid*="-section-"]');
    const links = visible('[data-testid^="home-"][data-testid*="-link-"]');
    const opens = visible('[data-testid^="family-open-"]', null, true);
    const go = async (/** @type {import("playwright-core").Page} */ page, /** @type {string} */ id) => {
      await page.locator(`[data-testid="${id}"]`).first().click({ timeout: 5000 }).catch(() => {});
      await loaded(page);
      await afterReads(page, 300);
    };
    for (const width of [390, 1366]) {
      for (const [who, p] of Object.entries(TAP_PERSONAS)) {
        const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: "light",
          ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });
        await offline(ctx);
        const page = await ctx.newPage();
        watchReads(page);
        await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
        try {
          await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
          await signIn(page, p.email);
          /** @type {[string, string[]][]} */
          const seen = [];
          const judge = async (/** @type {string} */ screen) => {
            await loaded(page);
            // At rest: a card still easing in (News's newsIn) is measured mid-transform, a fraction under its 44.
            await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity), null, { timeout: 3000 }).catch(() => {});
            const { tiny } = await narrowAudit(page);
            const key = `${who} ${screen}`;
            seen.push([key, tiny]);
            ok(`@${width} ${key}: nothing tapped under 44px (ceiling ${TAP_CEILING[key] ?? 0})`, tiny.length <= (TAP_CEILING[key] ?? 0), `${tiny.length}: ${tiny.slice(0, 4).join(" · ")}`);
            if (DEBUG && tiny.length) for (const x of tiny) console.log(`   [@${width} ${key}] ${x}`);
            // The type in a field is 16px or more (T.floor.control), so a phone does not zoom on focus. None allowed.
            const fieldType = await smallFieldType(page);
            ok(`@${width} ${key}: the type in every field is ${T.floor.control}px or more (ceiling 0)`, fieldType.length === 0, `${fieldType.length}: ${fieldType.slice(0, 4).join(" · ")}`);
            if (DEBUG && fieldType.length) for (const x of fieldType) console.log(`   [@${width} ${key}] ${x}`);
          };
          await judge("first");
          for (const n of await bar(page)) {
            const area = n.replace(/^(mnav-|nav-|topbar-)/, "");
            await go(page, n);
            await judge(area);
            for (const sct of (await sections(page)).slice(1)) { await go(page, sct); await judge(`${area}/${sct.split("-section-")[1]}`); }
            await go(page, n);
            for (const o of await opens(page)) {
              await go(page, o);
              await judge(`${area}/${o.replace(/-[0-9a-f-]{36}$/, "")}`);
              await go(page, o);
            }
            for (const l of await links(page)) { await go(page, n); await go(page, l); await judge(`${area}/${l.split("-link-")[1]}`); }
          }
          // On a phone Raise a concern and Settings are in the header's Menu: the sheet, measured open, and then each.
          // At 1366 the header and the rail's foot carry them, and the sweep above reached them.
          if (await page.locator('[data-testid="header-account"]').count()) {
            await page.locator('[data-testid="header-account"]').click({ timeout: 5000 }).catch(() => {});
            await page.waitForTimeout(300);
            await judge("account-sheet");
            await go(page, "nav-safeguarding");
            await judge("safeguarding");
            await go(page, "header-account");
            await go(page, "nav-settings");
            await judge("settings");
          }
          ok(`@${width} ${who}: the walk reached ${seen.length} screens (at least ${p.min})`, seen.length >= p.min, seen.map(([k]) => k).join(", "));
        } catch (e) {
          ok(`@${width} ${who}: the tap-floor walk threw`, false, /** @type {any} */ (e).message);
        } finally {
          await ctx.close();
        }
      }
    }
  }
  ok("the API wrote nothing to stderr", apiErr.join("").trim() === "", apiErr.join("").slice(0, 200));
} finally {
  await browser.close();
  api.kill();
  web.close();
  await pool.end();
}

console.log(`\n${"─".repeat(52)}\nNARROW SMOKE (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
