#!/usr/bin/env node
/**
 * The Training screen, from a browser (Stitch slice 33, "Who's out, and
 * Training"). There was no walk of Training on its own; this is it.
 *
 *   1. THE COACH (1XI) at 1366, under reduced motion. Training is three parts,
 *      Schedule, Drills and Register, each a button that says which is on.
 *      The schedule draws the seed's sessions. The load panel is DD-19's chip
 *      for each pace bowler, one of the seven words, with SCRBRD-110's
 *      sentence under it: no ratio, no "18 / 20", no figure out of a limit.
 *      An injured boy has his status line and no load (Kameel, 21 Dec 2026): a
 *      seeded pace bowler is injured here, by hand, and loses his chip. When
 *      the status read fails, nobody has one and the panel says so.
 *      Drills draws the library from the server. Register lists each session
 *      and who was there in the register's four words, never a health word;
 *      he takes one there and the server keeps it.
 *   2. THE COACH on a phone at 390, in Daylight: the three parts and the load
 *      panel fit, nothing past the edge, nothing under 12px or tapped under 44px.
 *   3. THE PARENT, if he is offered Training: no load panel, no Plan or
 *      Register button, and every register row and load row he was SENT is
 *      his own child's.
 *   4. THE BOY, if he is offered Training: every load and register row he was
 *      sent is his own.
 *
 * Leaves the database as it found it.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-training.mjs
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
import { afterReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";
import { LOAD_NEEDS_STATUS, LOAD_SENTENCE, LOAD_WORDS } from "../apps/web/src/lib/loadChip.js";

const WEB_PORT = port(4433);
const API_PORT = port(9233);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";      // the pupil, and the parent's son

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-training-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

/** A sitting: its page, its errors, and every answer the API sent it. */
async function open({ phone = false, theme = "floodlit", reduced = false } = {}) {
  const ctx = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 900 },
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    ...(reduced ? { reducedMotion: "reduce" } : {}),
  });
  await offline(ctx);
  const page = await ctx.newPage();
  const errors = [], refusals = [], reads = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (/\[scrbrd\] getData\(/.test(t)) refusals.push(t);
    if (m.type() === "error" && !/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  page.on("response", (r) => { if (r.url().startsWith(API)) reads.push(r.text().then((t) => ({ url: r.url(), t }), () => ({ url: r.url(), t: "" }))); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};
    try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch (e) {}`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors, refusals, reads };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).innerText({ timeout: 4000 }).catch(() => "");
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
  const re = new RegExp(email.replace(/[.]/g, "\\."));
  if (!(await click(page, re, 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2200);
  return /Match Centre|Dashboard|Today|Matches/i.test(await page.$eval("body", (el) => el.innerText)) || (await tid(page, "persona-bar").count()) === 1;
}
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1800);
  return true;
}
/** Text under 12px, and controls under 44px, inside each root, as drawn. */
async function floors(page, roots) {
  return page.evaluate((sel) => {
    const small = [], tiny = [];
    for (const root of document.querySelectorAll(sel)) {
      for (const n of [root, ...root.querySelectorAll("*")]) {
        if (n.closest(".sr-only")) continue;
        const cs = getComputedStyle(n);
        const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
        if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
        if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
          const r = n.getBoundingClientRect();
          if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
        }
      }
    }
    return { small, tiny };
  }, roots);
}
/** The rows of every answer to one read this sitting was sent. */
const rowsSent = async (reads, resource) => (await Promise.all(reads)).filter((r) => new RegExp(`/api/read/${resource}(\\?|$)`).test(r.url))
  .flatMap((r) => { try { return JSON.parse(r.t)?.rows ?? []; } catch { return []; } });
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
/** No ratio and no figure out of a limit: the load is a word. */
const numberAsLoad = (t) => t.match(/\b\d+\.\d+\b|\b\d+\s*\/\s*\d+\b|acwr|ratio/i)?.[0] ?? null;

/** The words that would be a boy's load: the seven, a count of overs or sessions, a breach. */
const loadIn = (t) => t.match(new RegExp(`\\b(${LOAD_WORDS.join("|")})\\b|this week|limit in the last`, "i"))?.[0] ?? null;
const isOut = `exists (select 1 from injury i where i.player_id = p.id and coalesce(i.phase <> 'cleared', i.restricted, false))`;
const HURT = "cccccccc-0000-0000-0000-0000000b6a01";       // the injury this walk records, and removes
const NATURE = "Side strain walk-b6a";

const before = await q(`select session_id, player_id from training_attendance`);
const seeded = new Set(before.map((r) => `${r.session_id}:${r.player_id}`));
async function heal() {
  await q(`delete from injury where id = $1`, [HURT]);
  await q(`delete from notification where subject_kind = 'injury' and subject_id = $1`, [HURT]);
}
async function cleanup() {
  await heal();
  const now = await q(`select session_id, player_id from training_attendance`);
  for (const r of now) if (!seeded.has(`${r.session_id}:${r.player_id}`)) {
    await q(`delete from training_attendance where session_id = $1 and player_id = $2`, [r.session_id, r.player_id]).catch(() => {});
  }
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`).then((x) => x.json()); if (r?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── 1. The coach at 1366, reduced motion ────────────────────────
  group("1. The coach: Schedule, Drills and Register, and the load as a word");
  const c = await open({ reduced: true });
  const C = c.page;
  ok("the 1XI coach signs in", await signIn(C, "coach@example.invalid"));
  ok("Training opens", await go(C, "training"));
  await afterReads(C, 1200);
  ok("it is three parts: Schedule, Drills and Register",
     await tid(C, "training-part-schedule").count() === 1 && await tid(C, "training-part-drills").count() === 1 && await tid(C, "training-part-register").count() === 1
     && /^Schedule$/i.test((await inner(C, "training-part-schedule")).trim()) && /^Register$/i.test((await inner(C, "training-part-register")).trim()));
  ok("...each says whether it is the one showing", (await tid(C, "training-part-schedule").getAttribute("aria-pressed")) === "true"
     && (await tid(C, "training-part-register").getAttribute("aria-pressed")) === "false");
  // The sessions the server sent him (his own side's), each drawn.
  const sessions = (await rowsSent(c.reads, "training")).filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i).map((r) => ({ id: r.id, title: r.title }));
  const body1 = await C.$eval("body", (el) => el.innerText);
  ok("the schedule draws every session he was sent", sessions.length >= 1 && sessions.every((s) => body1.includes(s.title)), sessions.map((s) => s.title).join(" | "));

  // The load panel: DD-19's chip, a word.
  ok("the load panel is drawn for the coach", await tid(C, "load-panel").count() === 1);
  const panel = await inner(C, "load-panel");
  ok("...headed in words, with SCRBRD-110's sentence once", /Bowlers' load this week/.test(panel) && panel.split(LOAD_SENTENCE).length === 2);
  const words = await C.$$eval('[data-testid^="load-chip-"]', (els) => els.map((e) => e.getAttribute("data-word")));
  ok("...each chip is one of the seven words", words.length >= 1 && words.every((w) => LOAD_WORDS.includes(w)), words.join());
  ok("...and no load is a number: no ratio, no figure out of a limit", numberAsLoad(panel) === null, numberAsLoad(panel));
  // One row a boy: a sitting may ask for the load more than once (Home, then Training).
  const sent = (await rowsSent(c.reads, "workload")).filter((r, i, a) => a.findIndex((x) => x.player_id === r.player_id) === i);
  const pace = sent.filter((r) => r.pace === true && LOAD_WORDS.includes(r.load_word));
  const outIds = new Set((await q(`select p.id from player p where p.id = any($1::uuid[]) and ${isOut}`, [sent.map((r) => r.player_id)])).map((r) => r.id));
  const fitPace = pace.filter((r) => !outIds.has(r.player_id));
  ok("...one chip for each pace bowler who is not injured and has a word, and none for anyone else", words.length === fitPace.length, `${words.length} chips, ${fitPace.length} fit pace rows`);
  ok(`...an injured boy has his status line and no load beside it (${outIds.size})`, outIds.size >= 1
     && (await Promise.all([...outIds].map(async (id) => /^Injured( · back \w{3} \d{1,2} \w{3}( \d{4})?)?$/.test((await inner(C, `load-status-${id}`)).trim())
          && loadIn(await inner(C, `load-row-${id}`)) === null))).every(Boolean));
  const chipless = sent.filter((r) => r.pace !== true).map((r) => r.player_id);
  ok("...every boy sent has a row, and a boy under no directive has no chip",
     (await C.$$eval('[data-testid^="load-row-"]', (els) => els.length)) === sent.length
     && (await Promise.all(chipless.map((id) => tid(C, `load-chip-${id}`).count()))).every((n) => n === 0), `${chipless.length} without a directive`);

  const tr = await C.$eval('[data-testid="training-part-drills"]', (b) => parseFloat(getComputedStyle(b).transitionDuration)).catch(() => 9);
  ok("under reduced motion the part buttons do not animate", tr <= 0.001, String(tr));
  const f1 = await floors(C, '[data-testid="training-parts"], [data-testid="load-panel"]');
  ok(`the parts and the load: nothing under 12px (${f1.small.length}), nothing tapped under 44px (${f1.tiny.length})`, f1.small.length === 0 && f1.tiny.length === 0, [...f1.small, ...f1.tiny].slice(0, 4).join(" · "));

  // Drills.
  await tid(C, "training-part-drills").click();
  await afterReads(C, 1200);
  ok("Drills shows, and says so", (await tid(C, "training-part-drills").getAttribute("aria-pressed")) === "true");
  const drills = await q(`select name from drill where school_id is null or school_id = (select school_id from player where id = $1) order by name limit 3`, [PILLAY]);
  const body2 = await C.$eval("body", (el) => el.innerText);
  ok("...the library from the server", drills.length >= 1 && drills.some((d) => body2.includes(d.name)), drills.map((d) => d.name).join(" | "));
  ok("...and no load panel there", await tid(C, "load-panel").count() === 0);

  // Register.
  await tid(C, "training-part-register").click();
  await afterReads(C, 1000);
  const regCards = await C.$$eval('[data-testid^="register-part-"]', (els) => els.map((e) => e.getAttribute("data-testid")));
  ok("Register shows each session", await tid(C, "register-part").count() === 1 && sessions.every((s) => regCards.includes(`register-part-${s.id}`)), regCards.join());
  const regText = await inner(C, "register-part");
  ok("...in the register's own words, never a health word", !/injur|hurt|sick|ill\b|medical/i.test(regText), regText.match(/.{0,30}injur.{0,30}/i)?.[0]);
  const s0 = sessions[sessions.length - 1];
  ok("...and offers him the register to take", await tid(C, `register-take-${s0.id}`).count() === 1);
  await tid(C, `register-take-${s0.id}`).click({ timeout: 6000 }).catch(() => {});
  await tid(C, "register-sheet").waitFor({ timeout: 8000 }).catch(() => {});
  ok("the register sheet opens", await tid(C, "register-sheet").count() === 1);
  const first = await C.$$eval('[data-testid^="register-row-"]', (els) => els.map((e) => e.getAttribute("data-testid").slice("register-row-".length)));
  ok("...with the side's boys to mark", first.length >= 1);
  const boy = first[0];
  await tid(C, `register-${boy}-late`).click().catch(() => {});
  await tid(C, "register-save").click().catch(() => {});
  await tid(C, "register-sheet").waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await afterReads(C, 1500);
  ok("the server keeps the mark", (await q(`select status from training_attendance where session_id = $1 and player_id = $2`, [s0.id, boy]))[0]?.status === "late");
  if ((await tid(C, "register-part").count()) === 0) await tid(C, "training-part-register").click().catch(() => {});
  await afterReads(C, 800);
  ok("...and the Register part shows it, in its word", /Late/.test(await inner(C, `register-mark-${s0.id}-${boy}`)), await inner(C, `register-part-${s0.id}`));
  const f2 = await floors(C, '[data-testid="register-part"]');
  ok(`Register: nothing under 12px (${f2.small.length}), nothing tapped under 44px (${f2.tiny.length})`, f2.small.length === 0 && f2.tiny.length === 0, [...f2.small, ...f2.tiny].slice(0, 4).join(" · "));
  ok("no page error", c.errors.length === 0 && c.refusals.length === 0, [...c.errors, ...c.refusals].join(" | "));
  await c.ctx.close();

  // ── 1b. A pace bowler is injured; then the status read fails ─────
  group("1b. The coach: an injured pace bowler has his status line and no load word (Kameel, 21 Dec)");
  // A pace bowler with a word, injured: the word goes, his status line comes, and nothing of the injury.
  const bowler = fitPace[0]?.player_id;
  await q(`insert into injury (id, school_id, player_id, injury_type, severity, date_injured, rtw_date, phase, restricted, notes, physio)
           select $1, school_id, id, $3, 'minor', current_date, current_date + 9, 'rehab', true, 'Clinical: walk-b6a', 'Physio: walk-b6a' from player where id = $2`, [HURT, bowler, NATURE]);
  const h = await open();
  const H = h.page;
  ok("Training opens", await signIn(H, "coach@example.invalid") && await go(H, "training"));
  await afterReads(H, 1200);
  const hurtRow = await inner(H, `load-row-${bowler}`);
  ok("his status line stands in the chip's place", /^Injured · back \w{3} \d{1,2} \w{3}( \d{4})?$/.test((await inner(H, `load-status-${bowler}`)).trim()), hurtRow);
  ok("...with no load word, no count and no breach line", hurtRow !== "" && loadIn(hurtRow) === null && await tid(H, `load-chip-${bowler}`).count() === 0
     && await tid(H, `load-breach-${bowler}`).count() === 0, hurtRow);
  ok("...and never what the injury is, on the screen", !/walk-b6a|strain|rehab/i.test(await H.$eval("body", (el) => el.innerText)));
  ok("no page error", h.errors.length === 0 && h.refusals.length === 0, [...h.errors, ...h.refusals].join(" | "));
  await h.ctx.close();
  await heal();

  // Cleared to play, his injury still open (Kameel, 23 Dec: "Hide on both screens until his injury is closed").
  await q(`insert into injury (id, school_id, player_id, injury_type, severity, date_injured, rtw_date, phase, restricted)
           select $1, school_id, id, $3, 'minor', current_date - 9, current_date + 9, 'rehab', false from player where id = $2`, [HURT, bowler, NATURE]);
  const b = await open();
  ok("he may play again, his injury still open: Training opens", await signIn(b.page, "coach@example.invalid") && await go(b.page, "training"));
  await afterReads(b.page, 1200);
  const backRow = await inner(b.page, `load-row-${bowler}`);
  ok("...his status line, and no word, count or breach line", /Injured · back/.test(await inner(b.page, `load-status-${bowler}`)) && loadIn(backRow) === null
     && await tid(b.page, `load-chip-${bowler}`).count() === 0, backRow);
  const listed = await b.page.$$eval('[data-testid^="load-row-"]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").slice(9), hidden: !!e.querySelector('[data-testid^="load-status-"]'), name: e.innerText.split("\n")[0] })));
  const hiddenRows = listed.slice(listed.findIndex((r) => r.hidden));
  ok("...listed by name after every boy whose load is shown, so his place says nothing of it", hiddenRows.every((r) => r.hidden) && hiddenRows.some((r) => r.id === bowler)
     && hiddenRows.map((r) => r.name).join() === hiddenRows.map((r) => r.name).sort((x, y) => x.localeCompare(y)).join(), JSON.stringify(listed));
  ok("no page error", b.errors.length === 0 && b.refusals.length === 0, [...b.errors, ...b.refusals].join(" | "));
  await b.ctx.close();
  await heal();

  // The status read fails: nobody has a load, and the panel says why. Then Retry.
  const d = await open();
  const X = d.page;
  const down = (r) => r.fulfill({ status: 503, contentType: "application/json", headers: { "access-control-allow-origin": `http://localhost:${WEB_PORT}`, "access-control-allow-credentials": "true" }, body: JSON.stringify({ error: "unavailable" }) });
  await X.route("**/api/read/injury_status*", (r) => (r.request().method() === "OPTIONS" ? r.fallback() : down(r)));
  ok("the injury status will not load: Training opens", await signIn(X, "coach@example.invalid") && await go(X, "training"));
  await afterReads(X, 1500);
  const blind = await inner(X, "load-panel");
  ok("...the panel says so, and why there is no load", await tid(X, "load-status-read-state").count() === 1
     && (await inner(X, "load-needs-status")).trim() === LOAD_NEEDS_STATUS, blind);
  const blindRows = await X.$$eval('[data-testid^="load-row-"]', (els) => els.map((e) => e.innerText));
  ok("...every boy is listed, with no chip, count, breach line or status", blindRows.length === sent.length && blindRows.every((t) => loadIn(t) === null && !/Injured/.test(t)), blind);
  await X.unroute("**/api/read/injury_status*");
  await tid(X, "load-status-read-state").locator("button").first().click().catch(() => {});
  await afterReads(X, 1500);
  ok("Retry: the chips are back, the bowler's among them", (await X.$$eval('[data-testid^="load-chip-"]', (els) => els.length)) === fitPace.length
     && await tid(X, `load-chip-${bowler}`).count() === 1 && await tid(X, "load-needs-status").count() === 0, await inner(X, "load-panel"));
  await d.ctx.close();

  // ── 2. The coach on a phone, Daylight ───────────────────────────
  group("2. The coach on a phone at 390, in Daylight");
  const m = await open({ phone: true, theme: "daylight" });
  const M = m.page;
  ok("he signs in on a phone", await signIn(M, "coach@example.invalid"));
  ok("Training opens", await go(M, "training"));
  await afterReads(M, 1200);
  ok("...in Daylight", await M.evaluate(() => document.documentElement.dataset.theme) === "daylight");
  ok("the three parts and the load panel fit 390: nothing past the edge", (await wide(M)) <= 0, String(await wide(M)));
  const f3 = await floors(M, '[data-testid="training-parts"], [data-testid="load-panel"]');
  ok(`...nothing under 12px (${f3.small.length}), nothing tapped under 44px (${f3.tiny.length})`, f3.small.length === 0 && f3.tiny.length === 0, [...f3.small, ...f3.tiny].slice(0, 4).join(" · "));
  await tid(M, "training-part-register").click().catch(() => {});
  await afterReads(M, 800);
  ok("Register fits 390", await tid(M, "register-part").count() === 1 && (await wide(M)) <= 0, String(await wide(M)));
  ok("no page error", m.errors.length === 0 && m.refusals.length === 0, [...m.errors, ...m.refusals].join(" | "));
  await m.ctx.close();

  // ── 3. The parent ───────────────────────────────────────────────
  group("3. The parent: his own child, or nothing");
  const p = await open({ phone: true });
  const P = p.page;
  ok("the parent signs in", await signIn(P, "parent@example.invalid"));
  if (await go(P, "training")) {
    await afterReads(P, 1200);
    ok("his Training has no load panel of the side", await tid(P, "load-panel").count() === 0
       || (await rowsSent(p.reads, "workload")).every((r) => r.player_id === PILLAY));
    ok("...and no Plan, Register or take-the-register button",
       await P.locator('[data-testid^="plan-open-"], [data-testid^="register-open-"], [data-testid^="register-take-"]').count() === 0);
    if (await tid(P, "training-part-register").count()) {
      await tid(P, "training-part-register").click();
      await afterReads(P, 800);
      const marks = await P.$$eval('[data-testid^="register-mark-"]', (els) => els.map((e) => e.getAttribute("data-testid")));
      ok("...a Register part, if drawn, marks his child alone", marks.every((t) => t.endsWith(PILLAY)), marks.join());
    }
  } else ok("the parent is not offered Training", true);
  const pReg = await rowsSent(p.reads, "training_attendance");
  const pLoad = await rowsSent(p.reads, "workload");
  ok("every register row the parent was sent is his own child's", pReg.every((r) => r.player_id === PILLAY), JSON.stringify(pReg.map((r) => r.player_id)));
  ok("every load row the parent was sent is his own child's", pLoad.every((r) => r.player_id === PILLAY), JSON.stringify(pLoad.map((r) => r.player_id)));
  ok("no page error", p.errors.length === 0 && p.refusals.length === 0, [...p.errors, ...p.refusals].join(" | "));
  await p.ctx.close();

  // ── 4. The boy ──────────────────────────────────────────────────
  group("4. The boy: himself, or nothing");
  const u = await open({ phone: true, theme: "daylight" });
  const U = u.page;
  ok("the boy signs in", await signIn(U, "pillay@example.invalid"));
  if (await go(U, "training")) {
    await afterReads(U, 1200);
    const rows = await U.$$eval('[data-testid^="load-row-"]', (els) => els.map((e) => e.getAttribute("data-testid").slice("load-row-".length)));
    ok("a load panel, if drawn, has his row alone", rows.every((id) => id === PILLAY), rows.join());
    ok("...and no Plan, Register or take-the-register button",
       await U.locator('[data-testid^="plan-open-"], [data-testid^="register-open-"], [data-testid^="register-take-"]').count() === 0);
    ok("...nothing past the edge", (await wide(U)) <= 0);
  } else ok("the boy is not offered Training", true);
  const uReg = await rowsSent(u.reads, "training_attendance");
  const uLoad = await rowsSent(u.reads, "workload");
  ok("every register row the boy was sent is his own", uReg.every((r) => r.player_id === PILLAY), JSON.stringify(uReg.map((r) => r.player_id)));
  ok("every load row the boy was sent is his own", uLoad.every((r) => r.player_id === PILLAY), JSON.stringify(uLoad.map((r) => r.player_id)));
  ok("no page error", u.errors.length === 0 && u.refusals.length === 0, [...u.errors, ...u.refusals].join(" | "));
  await u.ctx.close();
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e.message);
} finally {
  await cleanup();
  await browser.close();
  web.close();
  apiProc.kill();
  await pool.end();
}

if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\n${"─".repeat(52)}\nBROWSER TRAINING: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
