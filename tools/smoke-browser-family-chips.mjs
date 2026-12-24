#!/usr/bin/env node
/**
 * The parent's chip per child (Stitch wave 5, the XP-4 follow-up), from a
 * browser. STITCH_FULL_MAP Q2, Kameel 9 Dec 2026: "Chip jumps to his
 * section" — both children stay on the page; the chip scrolls to the one
 * tapped. DESIGN_DIRECTION §6: two children are two sections, never one list.
 *
 *   1. Two children at two schools (Sarah, db/98's two-school guardian, who is
 *      also staff and reads whole sides): two chips, one per child, and two
 *      sections, each under its own school, neither naming the other nor any
 *      child her staff role reads. A tap scrolls to the tapped child's section
 *      and moves focus to it, smoothly; the other section stays on the page.
 *      Each chip's count is the count his card on Family carries.
 *   2. His count on Family opens Home at his section, focus on it.
 *   3. The floors at 390 and 1366, light and dark: every chip named and at
 *      least 44 px tall, nothing under 12 px, no sideways scroll. With reduced
 *      motion asked for, the jump is not smooth.
 *   4. One child (D Pillay): no chip row, one section, his.
 *   5. A family of the walk's own: a live child, a child behind the terms, a
 *      link waiting on the office and a revoked one. Two chips, the live and
 *      the gated child; the gated chip jumps to his terms card. The waiting
 *      and the revoked links are said on Family as they are today, plainly,
 *      and are never a chip or a section, and name nobody.
 *   6. With scroll anchoring off, as Safari has none, and the first child's
 *      reads held back until after the tap: the tapped section still ends at
 *      the top under the header. A person who scrolls before the reads land
 *      is left where they put the page.
 *
 * Leaves the database as it found it. CHIPS_SHOTS=<dir> keeps a picture of
 * the top of her Home at each width and theme.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-family-chips.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { clearAccessLog } from "./clear-access-log.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4399);
const API_PORT = port(8939);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";   // R Pillay, 1XI; his mother is parent@
const KD = "aaaaaaaa-0000-0000-0000-000000000006";       // Sarah's Hilton child
const DM = "bbbbbbbb-0000-0000-0000-000000000001";       // Sarah's Westville child
const REGISTRAR = "88888888-0000-0000-0000-00000000000c";
// Every other seeded boy her staff role reads, at either school: never on her family's Home.
const OTHERS = /Pillay|Bekker|Naidoo|Cele|Whitfield|Botha|Khumalo|Mahlangu|Sithole/;

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-family-chips-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

/**
 * A page, at a width and a theme, with reduced motion asked for or not. Every
 * scrollIntoView on a child's section is recorded with its behaviour, so the
 * walk can say whether the jump was smooth.
 */
async function open({ width = 1366, scheme = "light", reduced = false } = {}) {
  const ctx = await browser.newContext({ colorScheme: scheme, reducedMotion: reduced ? "reduce" : "no-preference",
    viewport: { width, height: width < 600 ? 844 : 900 }, ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });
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
  await page.addInitScript(() => {
    const was = Element.prototype.scrollIntoView;
    /** @type {any} */ (window).__jumps = [];
    Element.prototype.scrollIntoView = function (o) {
      if (/^family-section-/.test(this.id)) /** @type {any} */ (window).__jumps.push({ id: this.id, behavior: o && typeof o === "object" ? o.behavior : null });
      return was.call(this, o);
    };
  });
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle", timeout: 30000 });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (loc) => loc.first().innerText({ timeout: 6000 }).catch(() => "");
const section = (page, id) => page.locator(`[data-testid="family-home-body"][data-child="${id}"], [data-testid="family-home-gated"][data-child="${id}"]`);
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
  await page.locator("#login-email").fill(email, { timeout: 6000 }).catch(() => {});
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2500);
}
async function go(page, key) {
  const l = (await destLocator(page, key));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1800);
  return true;
}
/** Home has answered: a section drawn, or a refusal said. */
const homeDrawn = (page) => page.locator('[data-testid="family-home-body"], [data-testid="family-home-gated"], [data-testid="family-none"]:not(:has-text("Reading your family"))')
  .first().waitFor({ timeout: 15000 }).catch(() => {});
/** Every child id the parent's Home draws, in sections and on chips. */
const childrenDrawn = (page) => page.evaluate(() => ({
  sections: [...document.querySelectorAll('[data-testid="family-home"] [data-child]')].map((e) => e.getAttribute("data-child")),
  chips: [...document.querySelectorAll('[data-testid="child-chips"] [data-testid^="child-chip-"]')]
    .map((e) => e.getAttribute("data-testid")).filter((t) => !/^child-chip-count-/.test(t)).map((t) => t.replace(/^child-chip-/, "")),
}));
/**
 * Tap his chip, then wait until his section is in view near the top, or the
 * page has scrolled as far as it goes with his section in view, and focus is
 * on his section. Returns what was found.
 */
async function jump(page, id) {
  await tid(page, `child-chip-${id}`).click({ timeout: 4000 }).catch(() => {});
  const there = await page.waitForFunction((id) => {
    const el = document.getElementById(`family-section-${id}`);
    if (!el || document.activeElement !== el) return false;
    const r = el.getBoundingClientRect();
    const main = document.querySelector('[data-testid="os-main"]');
    const atEnd = !!main && main.scrollTop + main.clientHeight >= main.scrollHeight - 2;
    return (r.top >= 0 && r.top <= window.innerHeight / 3) || (atEnd && r.top >= 0 && r.top < window.innerHeight);
  }, id, { timeout: 6000 }).then(() => true).catch(() => false);
  const state = await page.evaluate((id) => {
    const el = document.getElementById(`family-section-${id}`);
    return { top: el ? Math.round(el.getBoundingClientRect().top) : null, focus: document.activeElement?.id ?? null,
      jumps: /** @type {any} */ (window).__jumps.filter((j) => j.id === `family-section-${id}`) };
  }, id);
  return { there, ...state };
}

// ── The walk's own family (group 5) ─────────────────────────────────
const made = { players: [], users: [], assignments: [] };
async function child(name) {
  const [p] = await q(`insert into player (school_id, team_code, full_name, surname, squad_no, playing_role, born)
                       values ($1, 'U13F', $2, $3, $4, 'batter', '2013-03-01') returning id`, [HIL, name, name.split(" ").pop(), 960 + made.players.length]);
  made.players.push(p.id);
  return p.id;
}
/** A guardian link in one of four states: live, behind the terms, waiting on the office, revoked. */
async function link(person, player, state) {
  const [a] = await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, current_date - 30) returning id`, [person, HIL]);
  made.assignments.push(a.id);
  const verified = state === "live" || state === "gated";
  const granted = state === "live";
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                           consent_state, consent_version, consent_at, created_by, valid_from)
           values ($1, $2, 'parent', $3, $4, $5, $6, $7, $8, $9, current_date - 30)`,
          [a.id, player, verified ? "verified" : state === "revoked" ? "revoked" : "pending", verified ? REGISTRAR : null, verified ? new Date() : null,
           granted ? "granted" : "pending", granted ? "popia-2026-01" : null, granted ? new Date() : null, REGISTRAR]);
}

try {
  // ── 1. Two children at two schools ──────────────────────────────
  group("1. Two children at two schools: two chips, two sections, a tap jumps and focuses");
  {
    const s = await open();
    await signIn(s.page, "sarah@example.invalid");
    await go(s.page, "children");
    await homeDrawn(s.page);
    await afterReads(s.page, 1500);
    const drawn = await childrenDrawn(s.page);
    ok("two chips, one per child, hers alone", drawn.chips.length === 2 && drawn.chips.includes(KD) && drawn.chips.includes(DM), JSON.stringify(drawn));
    ok("...and both sections on the page, his and his", drawn.sections.length === 2 && drawn.sections.includes(KD) && drawn.sections.includes(DM), JSON.stringify(drawn));
    ok("the parent never sees another family's child: every child drawn is hers",
       [...drawn.sections, ...drawn.chips].every((id) => id === KD || id === DM), JSON.stringify(drawn));
    const kd = await inner(section(s.page, KD)), dm = await inner(section(s.page, DM));
    ok("K Dlamini's section is his, at Hilton College, naming nobody else", /K Dlamini/.test(kd) && /Hilton College/.test(kd)
       && !/D Mkhize|Westville/.test(kd) && !OTHERS.test(kd), (kd.match(OTHERS)?.[0] ?? "") + " " + kd.slice(0, 200));
    ok("D Mkhize's section is his, at Westville, naming nobody else", /D Mkhize/.test(dm) && /Westville/.test(dm)
       && !/K Dlamini|Hilton College/.test(dm) && !OTHERS.test(dm), (dm.match(OTHERS)?.[0] ?? "") + " " + dm.slice(0, 200));
    const chips = await inner(tid(s.page, "child-chips"));
    ok("...the chips name only her two children", /K Dlamini/.test(chips) && /D Mkhize/.test(chips) && !OTHERS.test(chips), chips);
    ok("no chip is lit: the chip jumps, it does not switch", await s.page.locator('[data-testid="child-chips"] [aria-pressed]').count() === 0);

    const before = await s.page.evaluate((id) => Math.round(document.getElementById(`family-section-${id}`)?.getBoundingClientRect().top ?? -1), DM);
    const d = await jump(s.page, DM);
    ok("a tap on D Mkhize's chip brings his section into view and focus to it", d.there && d.focus === `family-section-${DM}`, JSON.stringify({ before, ...d }));
    ok("...smoothly, where reduced motion is not asked for", d.jumps.length > 0 && d.jumps.at(-1).behavior === "smooth", JSON.stringify(d.jumps));
    ok("...and K Dlamini's section stays on the page", await section(s.page, KD).count() === 1 && await section(s.page, DM).count() === 1);
    const k = await jump(s.page, KD);
    ok("a tap on K Dlamini's chip brings his back, focus on it", k.there && k.focus === `family-section-${KD}`, JSON.stringify(k));
    ok("the tapped child is remembered on this device, as the switcher did, for Matches",
       await s.page.evaluate(() => { try { return localStorage.getItem("scrbrd.family.child"); } catch { return null; } }) === KD);

    // Each chip's count is his own To-do count: the number his card on Family carries, never a sum.
    const chipCount = async (id) => (await tid(s.page, `child-chip-count-${id}`).count()) ? Number(await inner(tid(s.page, `child-chip-count-${id}`))) : 0;
    const onChip = { [KD]: await chipCount(KD), [DM]: await chipCount(DM) };
    const labels = { [KD]: await tid(s.page, `child-chip-${KD}`).getAttribute("aria-label").catch(() => ""),
                     [DM]: await tid(s.page, `child-chip-${DM}`).getAttribute("aria-label").catch(() => "") };
    ok("...each count said in words to a screen reader, after his name",
       [KD, DM].every((id) => (onChip[id] ? labels[id] === `${id === KD ? "K Dlamini" : "D Mkhize"}, ${onChip[id]} to do` : labels[id] === (id === KD ? "K Dlamini" : "D Mkhize"))),
       JSON.stringify(labels));
    await go(s.page, "family");
    for (const id of [KD, DM]) {
      await s.page.waitForFunction((id) => !/Reading/.test(document.querySelector(`[data-testid="family-todo-count-${id}"]`)?.textContent ?? "Reading"),
        id, { timeout: 12000 }).catch(() => {});
    }
    const onFamily = {};
    for (const id of [KD, DM]) { const m = /^(\d+) to do/.exec((await inner(tid(s.page, `family-todo-count-${id}`))).trim()); onFamily[id] = m ? Number(m[1]) : 0; }
    ok("each chip's count is the count his card on Family carries", onChip[KD] === onFamily[KD] && onChip[DM] === onFamily[DM],
       JSON.stringify({ onChip, onFamily }));

    // ── 2. The door from Family ──
    group("2. His count on Family opens Home at his section");
    await tid(s.page, `family-todo-${DM}`).click({ timeout: 4000 }).catch(() => {});
    await homeDrawn(s.page);
    const landed = await s.page.waitForFunction((id) => document.activeElement?.id === `family-section-${id}`, DM, { timeout: 8000 }).then(() => true).catch(() => false);
    ok("D Mkhize's count opens Home with focus on his section", landed && await s.page.evaluate(() => /** @type {any} */ (window).location.pathname) !== "",
       await s.page.evaluate(() => document.activeElement?.id ?? document.activeElement?.tagName));
    ok("...with both sections still on the page", await section(s.page, KD).count() === 1 && await section(s.page, DM).count() === 1);
    ok("no page errors for her", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
  }

  // ── 3. Floors, both widths and both themes; reduced motion ───────
  group("3. The chips at 390 and 1366, light and dark; reduced motion is not smooth");
  for (const [width, scheme, reduced] of [[390, "light", false], [390, "dark", true], [1366, "light", true], [1366, "dark", false]]) {
    const s = await open({ width, scheme, reduced });
    const at = `${width} ${scheme}${reduced ? " reduced" : ""}`;
    await signIn(s.page, "sarah@example.invalid");
    await go(s.page, "children");
    await homeDrawn(s.page);
    await tid(s.page, "child-chips").waitFor({ timeout: 8000 }).catch(() => {});
    const f = await s.page.evaluate(() => {
      const root = document.querySelector('[data-testid="child-chips"]');
      if (!root) return { missing: true };
      const chips = [...root.querySelectorAll("button")];
      return {
        chips: chips.length,
        unnamed: chips.filter((el) => !(el.getAttribute("aria-label") || el.textContent || "").trim()).length,
        short: chips.filter((el) => el.getBoundingClientRect().height < 43.99).length,
        small: [...root.querySelectorAll("*")].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
          && parseFloat(getComputedStyle(el).fontSize) < 12).length,
        sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    // CHIPS_SHOTS=<dir> keeps a picture of the top of her Home, at each width and theme.
    if (process.env.CHIPS_SHOTS) await s.page.screenshot({ path: join(process.env.CHIPS_SHOTS, `family-chips-${width}-${scheme}.png`) }).catch(() => {});
    ok(`${at}: two chips, each named and at least 44 px tall, nothing under 12 px, no sideways scroll (${JSON.stringify(f)})`,
       !f.missing && f.chips === 2 && f.unnamed === 0 && f.short === 0 && f.small === 0 && !f.sideways);
    const d = await jump(s.page, DM);
    ok(`${at}: the tap brings D Mkhize's section into view, focus on it`, d.there && d.focus === `family-section-${DM}`, JSON.stringify(d));
    ok(`${at}: ...${reduced ? "with no smooth scroll" : "smoothly"}`, d.jumps.length > 0 && d.jumps.at(-1).behavior === (reduced ? "auto" : "smooth"), JSON.stringify(d.jumps));
    ok(`${at}: no page error`, s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
  }

  // ── 4. One child ────────────────────────────────────────────────
  group("4. One child: no chip row");
  {
    const s = await open({ width: 390 });
    await signIn(s.page, "parent@example.invalid");
    await go(s.page, "children");
    await homeDrawn(s.page);
    await afterReads(s.page, 1200);
    const drawn = await childrenDrawn(s.page);
    ok("no chip row", await tid(s.page, "child-chips").count() === 0 && drawn.chips.length === 0, JSON.stringify(drawn));
    ok("...one section, his", drawn.sections.length === 1 && drawn.sections[0] === PILLAY, JSON.stringify(drawn));
    const home = await inner(tid(s.page, "family-home"));
    ok("...and no other family's child on her Home", !/K Dlamini|D Mkhize|Whitfield|Bekker/.test(home), home.slice(0, 300));
    ok("no page error", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
  }

  // ── 5. A live child, one behind the terms, a waiting link and a revoked one ──
  group("5. The walk's own family: live, gated, waiting and revoked links");
  {
    const live = await child("Chipwalk Live"), gated = await child("Chipwalk Gated");
    const waiting = await child("Chipwalk Waiting"), revoked = await child("Chipwalk Revoked");
    const [mum] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'chips.mum@example.invalid', 'C Chipwalk', 'guardian') returning id`, [HIL]);
    made.users.push(mum.id);
    await link(mum.id, live, "live");
    await link(mum.id, gated, "gated");
    await link(mum.id, waiting, "waiting");
    await link(mum.id, revoked, "revoked");
    const s = await open({ width: 390 });
    await signIn(s.page, "chips.mum@example.invalid");
    await go(s.page, "children");
    await homeDrawn(s.page);
    await afterReads(s.page, 1500);
    const drawn = await childrenDrawn(s.page);
    ok("two chips: the live child and the child behind the terms", drawn.chips.length === 2 && drawn.chips.includes(live) && drawn.chips.includes(gated), JSON.stringify(drawn));
    ok("...the waiting and the revoked links are never a chip or a section", ![waiting, revoked].some((id) => drawn.chips.includes(id) || drawn.sections.includes(id)), JSON.stringify(drawn));
    const home = await inner(tid(s.page, "family-home"));
    ok("...and name nobody on Home", !/Chipwalk Waiting|Chipwalk Revoked/.test(home), home.slice(0, 300));
    ok("the gated child's section is his terms card alone", await section(s.page, gated).locator(`[data-testid="family-gate-${gated}"]`).count() === 1
       && await s.page.locator(`[data-testid="family-home-body"][data-child="${gated}"]`).count() === 0);
    const g = await jump(s.page, gated);
    ok("his chip jumps to it, focus on it", g.there && g.focus === `family-section-${gated}`, JSON.stringify(g));
    ok("Home says nothing of her other links, as today", await tid(s.page, "family-link").count() === 0);
    await go(s.page, "family");
    await tid(s.page, "family-other-links").waitFor({ timeout: 8000 }).catch(() => {});
    const kinds = await s.page.locator('[data-testid="family-link"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
    const other = await inner(tid(s.page, "family-other-links"));
    ok("Family says the waiting link and the revoked one plainly, as today", kinds.includes("pending") && kinds.includes("ended")
       && /is with the office/.test(other) && /ended/.test(other), `${kinds.join()} · ${other.slice(0, 300)}`);
    ok("...naming no child", !/Chipwalk/.test(other), other);
    ok("no page error", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
  }

  // ── 6. No scroll anchoring, and reads that land after the tap ─────
  group("6. Cards above load after the jump, with no scroll anchoring (Safari)");
  for (const person of [false, true]) {
    const s = await open({ width: 390 });
    await signIn(s.page, "sarah@example.invalid");
    await s.page.addStyleTag({ content: "* { overflow-anchor: none !important }" });
    // Hold back every read about the child whose section comes first.
    let release = () => {};
    const gate = new Promise((r) => { release = () => r(undefined); });
    let first = null, held = 0;
    await s.page.route(`${API}/api/read/**`, async (route) => {
      if (route.request().url().includes(DM)) { held++; await gate; }
      await route.continue().catch(() => {});
    });
    await (await destLocator(s.page, "children")).click({ timeout: 6000 });
    await tid(s.page, "child-chips").waitFor({ timeout: 15000 });
    first = (await childrenDrawn(s.page)).sections[0];
    await s.page.waitForTimeout(2500);
    const top = () => s.page.evaluate((id) => {
      const main = /** @type {HTMLElement} */ (document.querySelector('[data-testid="os-main"]'));
      const el = /** @type {HTMLElement} */ (document.getElementById(`family-section-${id}`));
      // Whichever of the two scrolls at this width: the page, or the main column.
      const page = /** @type {Element} */ (document.scrollingElement), r = el.getBoundingClientRect();
      // Under the header: what is drawn at the section's top is the section, with nothing over it.
      const seen = el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 4));
      return { off: Math.round(r.top - parseFloat(getComputedStyle(el).scrollMarginTop)), seen,
        scroll: Math.round(main.scrollTop + page.scrollTop), height: main.scrollHeight + page.scrollHeight, focus: document.activeElement?.id ?? null };
    }, KD);
    const d = await jump(s.page, KD);
    await s.page.waitForTimeout(800);
    const jumped = await top();
    ok("the first child's section is the one held, and the tap lands before it has loaded", first === DM && held > 0 && d.there, JSON.stringify({ first, held, d }));
    let put = jumped.scroll;
    if (person) {
      await s.page.mouse.move(195, 500);
      await s.page.mouse.wheel(0, -150);
      await s.page.waitForTimeout(500);
      put = (await top()).scroll;
      ok("...the person then scrolls the page", put !== jumped.scroll, JSON.stringify({ jumped, put }));
    }
    release();
    await afterReads(s.page, 2000);
    const after = await top();
    ok("...the held cards then grow the page", after.height > jumped.height + 40, JSON.stringify({ jumped, after }));
    if (person) ok("a page the person has scrolled is left where they put it", after.scroll === put, JSON.stringify({ put, after }));
    else ok("the tapped child's section ends at the top under the header, focus still on it",
      Math.abs(after.off) <= 2 && after.seen && after.focus === `family-section-${KD}`, JSON.stringify({ jumped, after }));
    ok("...no page error", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e.message);
} finally {
  const u = made.users, p = made.players;
  await q(`delete from notification where recipient_id = any($1)`, [u]).catch(() => {});
  await q(`delete from assignment_subject where assignment_id = any($1) or player_id = any($2)`, [made.assignments, p]).catch(() => {});
  await q(`delete from role_assignment where id = any($1) or person_id = any($2)`, [made.assignments, u]).catch(() => {});
  await clearAccessLog(pool, `where person_id = any($1)`, [u]).catch(() => {});
  await q(`delete from app_user where id = any($1)`, [u]).catch(() => {});
  await q(`delete from player where id = any($1)`, [p]).catch(() => {});
  await browser.close();
  web.close();
  apiProc.kill();
  await pool.end();
}

if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\n${"─".repeat(52)}\nBROWSER FAMILY CHIPS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
