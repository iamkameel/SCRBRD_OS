#!/usr/bin/env node
/**
 * The demo's core story, end to end, in four browsers: a rehearsal to run at
 * 08:00 on Friday 4 December 2026 against the demo site, on the SPARE fixture
 * that tools/demo/rehearsal-fixture.sql makes (not the 14:00 one).
 *
 *   1  Two phones score one match (SECOND_SCORER.md, db/183): scorer1.wes@
 *      holds the pen; scorer1.kea@ keeps the check book from the match page.
 *   2  Both score two short overs a side, with a boundary and a wicket. At
 *      each over's end both pads say whether the books agree.
 *   3  The match ends. The scorer's part is done; the director of sport,
 *      dos.wes@, confirms the result on the match page ("Confirm the
 *      result": the match is finished, db/130). The appointed umpire,
 *      official.wes@, settles the books on the match page ("Pen stands for
 *      the N that agree", db/183), then confirms the result; it reads
 *      Provisional, confirmed by the umpire, awaiting the director (db/182).
 *   4  The director of sport, dos.wes@, acknowledges it; it is the official
 *      result (OFFICIAL_RESULT.md).
 *
 *   node tools/demo/rehearsal.mjs --match <fixture id> \
 *        [--base https://scrbrd-demo.onrender.com] [--out ./rehearsal-shots] \
 *        [--api <api origin>]   (only if the API is on another origin: local walks)
 *        [--at 16:00]           (the spare fixture's start, as the match page shows it; default 08:30)
 *        [--phone]              (the umpire and director on phones too; each screen checked for phone layout)
 *
 * Sign-in is the email with the code left blank (the demo's dev login). Every
 * name is invented (@example.invalid). It scores ONLY the match it is given,
 * and first checks that match is Westville v Kearsney, at --at (08:30), with nothing
 * scored yet; otherwise it stops before touching anything.
 *
 * One line a step: OK or FAIL, what was seen, the seconds taken. A screenshot
 * a step, in --out. A step waits up to 40 s for what it is waiting on (the
 * demo is slower than a laptop). A failed step ends the run (every step stands
 * on the one before); exit code 1.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launchOptions } from "../chromium.mjs";
import { afterReads, watchReads } from "../walk-wait.mjs";
import { destLocator } from "../walk-nav.mjs";

// ── arguments ──────────────────────────────────────────────────────
const args = process.argv.slice(2);
const arg = (name, dflt = null) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith("--")) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : dflt;
};
const BASE = arg("base", "http://localhost:5173").replace(/\/+$/, "");
const API = (arg("api") ?? "").replace(/\/+$/, "");
const MATCH = arg("match");
const OUT = arg("out", "./rehearsal-shots");
// The spare fixture's start as the match page shows it: a second rehearsal on one day needs another time.
const AT = arg("at", "08:30");
// --phone: the umpire and the director on phones too (390 x 844), and every photographed screen checked for
// what breaks on a phone: the page scrolling sideways, text under 12px, a tap target under 44px. Reported, never a FAIL.
const PHONE = args.includes("--phone");
/** @type {string[]} */ const layoutNotes = [];
if (!/^\d{2}:\d{2}$/.test(AT)) { console.error("--at is a time like 08:30"); process.exit(2); }
const WAIT = 40000;
if (!MATCH || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(MATCH)) {
  console.error("usage: node tools/demo/rehearsal.mjs --match <fixture id> [--base <url>] [--out <dir>] [--api <url>]\n"
    + "The fixture id is printed by tools/demo/rehearsal-fixture.sql (REHEARSAL FIXTURE ID).");
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const WES_SCORER = "scorer1.wes@example.invalid";
const KEA_SCORER = "scorer1.kea@example.invalid";
const UMPIRE = "official.wes@example.invalid";
const DOS = "dos.wes@example.invalid";

// ── the step runner ────────────────────────────────────────────────
let stepNo = 0, failed = false;
const t00 = Date.now();
const pad2 = (n) => String(n).padStart(2, "0");
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
const people = {};

/** Run one step; `fn` returns what was seen (a string) or throws. `who` are the phones to photograph. */
async function step(name, who, fn) {
  stepNo += 1;
  const t0 = Date.now();
  let ok = true, seen = "";
  try { seen = String((await fn()) ?? ""); } catch (e) { ok = false; seen = String(e?.message ?? e); }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  for (const k of who) {
    const p = people[k]?.page;
    if (p) await p.screenshot({ path: join(OUT, `${pad2(stepNo)}-${slug(name)}-${k}${ok ? "" : "-FAIL"}.png`), fullPage: false }).catch(() => {});
    if (p && PHONE) {
      const l = await p.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const wide = document.documentElement.scrollWidth > vw + 1;
        const shown = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
        const small = [...document.querySelectorAll("body *")].filter((e) => shown(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12)
          .slice(0, 3).map((e) => `${e.textContent.trim().slice(0, 30)} ${getComputedStyle(e).fontSize}`);
        const taps = [...document.querySelectorAll("button, a[href], [role=button], input, select")].filter((e) => shown(e) && !e.closest("[aria-hidden=true]"))
          // A control inside a <label> is tapped anywhere on the label: measure that.
          .filter((e) => { const r = (e.closest("label") ?? e).getBoundingClientRect(); return r.height < 44 || r.width < 44; })
          .slice(0, 3).map((e) => { const r = e.getBoundingClientRect(); return `${(e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 24)} ${Math.round(r.width)}x${Math.round(r.height)}`; });
        const over = [...document.querySelectorAll("body *")].filter((e) => shown(e) && e.getBoundingClientRect().right > vw + 1).slice(0, 2).map((e) => `${e.tagName.toLowerCase()}${e.getAttribute("data-testid") ? "#" + e.getAttribute("data-testid") : ""}`);
        return { wide, small, taps, over };
      }).catch(() => null);
      if (l && (l.wide || l.small.length || l.taps.length)) layoutNotes.push(`${pad2(stepNo)} ${k}: ${l.wide ? `SCROLLS SIDEWAYS (${l.over.join(", ")}) ` : ""}${l.small.length ? `small text: ${l.small.join("; ")} ` : ""}${l.taps.length ? `small taps: ${l.taps.join("; ")}` : ""}`);
    }
  }
  console.log(`${ok ? "OK  " : "FAIL"} ${pad2(stepNo)} ${name} — ${seen.replace(/\s+/g, " ").slice(0, 300)} (${secs}s)`);
  if (!ok) { failed = true; throw new StopRun(); }
}
class StopRun extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Poll `fn` until it answers something truthy (returned), or ms pass (returns the last answer, falsy). */
async function until(fn, ms = WAIT, step = 400) {
  const end = Date.now() + ms;
  for (;;) {
    let v = null;
    try { v = await fn(); } catch { /* the page moved; ask again */ }
    if (v) return v;
    if (Date.now() > end) return v;
    await sleep(step);
  }
}
const need = (v, what) => { if (!v) throw new Error(`not seen within ${WAIT / 1000}s: ${what}`); return v; };

// ── the browsers ───────────────────────────────────────────────────
const browser = await chromium.launch({ ...launchOptions() });
const local = /^https?:\/\/(localhost|127\.0\.0\.1)\b/.test(BASE);
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const bodyText = (page) => page.$eval("body", (el) => el.innerText).catch(() => "");
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/** One person, one browser context (own storage, own sign-in), signed in by email with the code left blank. */
async function person(key, email, viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, deviceScaleFactor: 2 });
  // Keep the page off Google's analytics and Firebase; the app's own origin and fonts go through.
  await ctx.route(/(firebaseinstallations|firebase\.googleapis|google-analytics|googletagmanager|firebaselogging)/, (r) => r.abort("blockedbyclient"));
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  if (API) await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle", timeout: WAIT }).catch(() => {});
  const click = async (re, ms = 4000) => {
    const l = page.locator("button:not([disabled])", { hasText: re }).first();
    if (!(await l.count())) return false;
    try { await l.click({ timeout: ms }); } catch { return false; }
    await page.waitForTimeout(260);
    return true;
  };
  await click(/Get Started|Log In/, 8000);
  await page.waitForTimeout(500);
  await page.fill("#login-email", email, { timeout: 8000 });
  await click(/^Sign In$/, 8000);
  await afterReads(page, 2200);
  const p = { key, email, ctx, page, errors, click, sends: [], text: () => bodyText(page) };
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/api\/matches\/[^/]+\/events$/.test(new URL(r.url()).pathname)) {
      try { p.sends.push(JSON.parse(r.postData() || "{}")); } catch { /* none */ }
    }
  });
  people[key] = p;
  return p;
}

/** Match Centre, then this fixture's card (the app, not a deep link: a reload would lose the session). */
async function openMatchPage(who) {
  const l = await destLocator(who.page, "matches");
  need(await l.count(), `${who.key}: no Matches in the menu`);
  await l.click({ timeout: 8000 }).catch(() => {});
  await afterReads(who.page, 1500);
  const btn = tid(who.page, `mc-open-${MATCH}`);
  await btn.first().waitFor({ timeout: WAIT }).catch(() => {});
  need(await btn.count(), `${who.key}: the fixture ${MATCH.slice(0, 8)} is not on his Match Centre`);
  await btn.first().click({ timeout: 6000 });
  need(await until(() => tid(who.page, "match-view").count(), 15000), `${who.key}: the match page`);
  await afterReads(who.page, 1200);
}

// ── the pad (patterns from tools/smoke-browser-check-book.mjs) ─────
async function clearBlockers(who) {
  const page = who.page;
  for (let i = 0; i < 12; i++) {
    const body = await who.text();
    if (/The toss/.test(body) && (await tid(page, "toss-sheet").count())) {
      await tid(page, "toss-won-home").click({ timeout: 3000 }).catch(() => {});
      await tid(page, "toss-decision-bat").click({ timeout: 3000 }).catch(() => {});
      await tid(page, "toss-confirm").click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(800);
      continue;
    }
    if (/Opening Bowler|Over \d+ Complete|who bowls/i.test(body)) {
      const choice = page.locator('[data-testid="bowler-choice"]:not([disabled])').first();
      if (await choice.count()) { try { await choice.click({ timeout: 1500 }); } catch { /* next */ } await page.waitForTimeout(500); continue; }
    }
    const nextBat = page.locator("button:not([disabled])", { hasText: /\bNEXT\b/i });
    if (await nextBat.count()) { try { await nextBat.first().click({ timeout: 1500 }); } catch { /* next */ } await page.waitForTimeout(500); continue; }
    if (/Available to Bat|Batting Order/i.test(body)) {
      const pick = page.locator("button:not([disabled])", { hasText: /^\s*\d+\s*\n?\s*[A-Z]/ }).first();
      if (await pick.count()) { try { await pick.click({ timeout: 1500 }); } catch { /* next */ } await page.waitForTimeout(500); continue; }
    }
    return;
  }
}
async function basic(who) {
  if (await tid(who.page, "basic-pad").count()) return;
  await tid(who.page, "pad-menu").click({ timeout: 2500 }).catch(() => {});
  await tid(who.page, "pad-basic-scoring").click({ timeout: 2500 }).catch(() => {});
  await who.page.waitForTimeout(400);
}
const board = async (who) => squash(await who.page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / })
  .first().textContent({ timeout: 1500 }).catch(() => ""));
/** One delivery by its run face, tried again if the pad took nothing. */
async function face(who, f) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await clearBlockers(who);
    await basic(who);
    const before = await board(who);
    const btn = who.page.locator('[data-testid="basic-pad"] button:not([disabled])', { hasText: new RegExp(`^${f}$`) }).first();
    if (!(await btn.count())) { await who.page.waitForTimeout(500); continue; }
    try { await btn.click({ timeout: 2500 }); } catch { continue; }
    await who.page.waitForTimeout(350);
    if ((await board(who)) !== before) return true;
  }
  return false;
}
async function wicket(who) {
  await clearBlockers(who);
  await tid(who.page, "key-wicket").first().click({ timeout: 4000 });
  await tid(who.page, "wicket-mode-bowled").click({ timeout: 4000 });
  await tid(who.page, "wicket-confirm").click({ timeout: 4000 }).catch(() => {});
  await who.page.waitForTimeout(700);
  await clearBlockers(who);
  return true;
}
/** A list of deliveries: run faces, or "W" for a bowled wicket. */
async function deliveries(who, list) {
  for (const f of list) {
    const done = f === "W" ? await wicket(who) : await face(who, f);
    if (!done) throw new Error(`${who.key}'s pad took no "${f}" (${await board(who)})`);
  }
  return board(who);
}
const line = async (who) => squash(await tid(who.page, "check-line").first().innerText({ timeout: 800 }).catch(() => ""));
/** Wait for the pad's check line to read `re`, naming what it said. */
async function lineIs(who, re, label) {
  const got = await until(async () => { const l = await line(who); return re.test(l) ? l : null; });
  if (!got) throw new Error(`${who.key}'s check line never read ${label} (it read "${await line(who) || "nothing"}")`);
  return got;
}

// ── the story ──────────────────────────────────────────────────────
const [OVER1, OVER2] = [["1", "4", "1", "0", "1", "1"], ["2", "W", "1", "1", "0", "1"]];   // innings 1: a boundary, then a wicket
const [CHASE1, CHASE2] = [["1", "0", "1", "0", "1", "0"], ["0", "1", "0", "1", "0", "1"]];  // the reply: quiet, short of the target
let A, B, U, D;
try {
  await step("Four people sign in (email, code blank)", [], async () => {
    // One at a time: the demo is slow, and a person's sign-in is not the thing being timed.
    A = await person("pen", WES_SCORER);
    B = await person("check", KEA_SCORER);
    U = await person("umpire", UMPIRE, PHONE ? undefined : { width: 1280, height: 800 });
    D = await person("dos", DOS, PHONE ? undefined : { width: 1280, height: 800 });
    const ins = await Promise.all([A, B, U, D].map((p) => until(() => tid(p.page, "os-main").count(), WAIT)));
    need(ins.every(Boolean), `signed in: ${[A, B, U, D].map((p, i) => `${p.key}=${ins[i] ? "yes" : "NO"}`).join(" ")}`);
    return "pen (scorer1.wes), check book (scorer1.kea), umpire (official.wes), director of sport (dos.wes) are in";
  });
  // sign-in screenshots were taken after the fact: that is the app they landed on.
  for (const p of [A, B, U, D]) await p.page.screenshot({ path: join(OUT, `01-signed-in-${p.key}.png`) }).catch(() => {});

  await step("Safety: this is the spare fixture, nothing scored yet", ["pen"], async () => {
    await openMatchPage(A);
    const t = await A.text();
    if (!/Westville/i.test(t) || !/Kearsney/i.test(t)) throw new Error(`the match page is not Westville v Kearsney: "${squash(t).slice(0, 160)}"`);
    if (!t.includes(AT)) throw new Error(`the match page does not say ${AT} (not the spare fixture; refusing to score it): "${squash(t).slice(0, 200)}"`);
    if (/\b(Live|Provisional|Official result|Complete)\b/.test(squash(await tid(A.page, "mc-status").first().textContent().catch(() => "")))) {
      throw new Error(`the match is already under way (${squash(await tid(A.page, "mc-status").first().textContent())}); refusing to score it`);
    }
    return `Westville v Kearsney, ${AT}, status "${squash(await tid(A.page, "mc-status").first().textContent().catch(() => "?"))}"`;
  });

  await step("Pen: scorer1.wes enters scoring, calls the toss, holds the pen", ["pen"], async () => {
    need(await until(() => tid(A.page, "mc-enter-scoring").count(), 15000), "Enter scoring on the match page");
    await tid(A.page, "mc-enter-scoring").first().click({ timeout: 6000 });
    await afterReads(A.page, 2500);
    await clearBlockers(A);
    await basic(A);
    need(await until(() => tid(A.page, "basic-pad").count(), WAIT), "the pad (basic scoring keys)");
    return `pad open: "${await board(A)}"`;
  });

  await step("Check book: scorer1.kea is offered Keep the check book, and keeps it", ["check"], async () => {
    await openMatchPage(B);
    need(await until(() => tid(B.page, "mc-keep-check-book").count(), WAIT), "Keep the check book on the match page");
    if ((await tid(B.page, "mc-enter-scoring").count()) !== 0) throw new Error("scorer1.kea was offered Enter scoring as well");
    await tid(B.page, "mc-keep-check-book").click({ timeout: 6000 });
    await afterReads(B.page, 3000);
    await clearBlockers(B);
    await basic(B);
    need(await until(() => tid(B.page, "basic-pad").count(), WAIT), "the check book's pad");
    return `check-book pad open: "${await board(B)}"`;
  });

  // Each over: both phones score the same balls; then both lines are read.
  const overBoth = async (name, faces, expectRe, label) => {
    await step(name, ["pen", "check"], async () => {
      const [a, b] = [await deliveries(A, faces), await deliveries(B, faces)];
      const la = await lineIs(A, expectRe, label), lb = await lineIs(B, expectRe, label);
      return `pen "${la}" · check book "${lb}" · boards ${a} | ${b}`;
    });
  };
  await overBoth("Innings 1, over 1 (a boundary): both pads say the books agree", OVER1, /Over 1 · books agree/, '"Over 1 · books agree"');
  await overBoth("Innings 1, over 2 (a wicket): both pads say the books agree", OVER2, /Over 2 · books agree/, '"Over 2 · books agree"');

  const toNext = async (who) => {
    need(await until(async () => { await clearBlockers(who); return tid(who.page, "innings-review").count(); }, WAIT), `${who.key}: the innings review`);
    await tid(who.page, "review-confirm").click({ timeout: 6000 });
    await afterReads(who.page, 1500);
    const start = who.page.locator("button:not([disabled])", { hasText: /Start 2nd Innings/ }).first();
    if (await until(() => start.count(), 8000)) { await start.click({ timeout: 6000 }); await afterReads(who.page, 1200); }
    await clearBlockers(who);
    await basic(who);
  };
  await step("Innings 1 ends on both pads; the reply opens on both", ["pen", "check"], async () => {
    await toNext(A); await toNext(B);
    return `pen "${await board(A)}" · check book "${await board(B)}"`;
  });
  await overBoth("Reply, over 1: both pads say the books agree", CHASE1, /Over 1 · books agree/, '"Over 1 · books agree"');
  await step("Reply, over 2: the match is decided on both pads", ["pen", "check"], async () => {
    await deliveries(A, CHASE2);
    await deliveries(B, CHASE2);
    // The reply's last over ends the match: the review gate, then the result.
    for (const w of [A, B]) {
      need(await until(async () => { await clearBlockers(w); return tid(w.page, "innings-review").count(); }, WAIT), `${w.key}: the reply's review`);
      await tid(w.page, "review-confirm").click({ timeout: 6000 });
      await afterReads(w.page, 1500);
    }
    need(await until(async () => /Match Complete|Your part is done/i.test(await A.text()), WAIT), "the pen's result screen");
    return `pen's end: "${squash(await tid(A.page, "pad-done-lead").first().innerText().catch(() => ""))}", boards ${await board(A)} | ${await board(B)}`;
  });

  await step("The pen puts the pen down: every ball sent", ["pen"], async () => {
    need(await until(async () => (await tid(A.page, "pad-finish-panel").first().getAttribute("data-released").catch(() => null)) === "true", WAIT), "the end screen releasing the pen");
    return squash(await tid(A.page, "pad-done-said").first().innerText().catch(() => ""));
  });

  await step("Director of sport finishes the match (the home side's confirm after the last ball)", ["dos"], async () => {
    // A match decided on the pad is still "live" to the server until someone who holds scoring.finalise at the
    // home side finishes it (db/130); only then is there a result for the umpire to confirm (db/182).
    await openMatchPage(D);
    need(await until(() => tid(D.page, "mc-finish").count(), WAIT), "Confirm the result (finish the match), offered to the director of sport");
    await tid(D.page, "mc-finish").first().click({ timeout: 8000 });
    const said = await until(async () => {
      const t = squash(await tid(D.page, "mc-finish-said").first().textContent().catch(() => ""));
      return /Confirmed\. The match is finished\./.test(t) ? t : null;
    }, WAIT);
    return need(said, '"Confirmed. The match is finished."');
  });

  await step("Umpire: official.wes opens the match; the books' balls are held, and Confirm is not offered", ["umpire"], async () => {
    // db/183: every ball of the check book is held until the appointed umpire settles it, agreeing or not, and a
    // held ball blocks the result ("the scorers' books are still to be settled"); nobody is offered Confirm until then.
    await openMatchPage(U);
    const books = need(await until(async () => {
      const l = squash(await tid(U.page, "mc-books-line").first().textContent().catch(() => ""));
      return /^Scorers' books: /.test(l) ? l : null;
    }, WAIT), "the scorers' books on the match page (\"Scorers' books: …\")");
    const head = squash(await tid(U.page, "mc-official").first().innerText().catch(() => ""));
    if ((await tid(U.page, "mc-official-confirm").count()) !== 0) throw new Error(`Confirm is offered while the books are held (header "${head}")`);
    if (!/two books · all balls agree/.test(books)) throw new Error(`the books differ ("${books}"): the umpire must decide those; the rehearsal does not`);
    return `"${books}" · header "${head}"`;
  });

  await step("Umpire settles: Pen stands for the balls that agree (one tap)", ["umpire"], async () => {
    const agree = tid(U.page, "mc-books-agree").first();
    need(await until(() => agree.count(), WAIT), "Pen stands for the N that agree");
    const label = squash(await agree.innerText());
    await agree.click({ timeout: 6000 });
    const said = need(await until(async () => {
      const l = squash(await tid(U.page, "mc-books-line").first().textContent().catch(() => ""));
      return /Scorers' books: settled/.test(l) ? l : null;
    }, WAIT), "\"Scorers' books: settled\"");
    return `tapped "${label}" · "${said}"`;
  });

  await step("Umpire: on the same page, the result is his to confirm", ["umpire"], async () => {
    // Already on the match page: the official result is read again after the settling, so Confirm appears there.
    need(await until(() => tid(U.page, "mc-official-confirm").count(), WAIT), "Confirm result, offered to the umpire");
    const head = squash(await tid(U.page, "mc-official").first().innerText().catch(() => ""));
    const status = squash(await tid(U.page, "mc-status").first().textContent().catch(() => ""));
    if (!/yours to confirm|Provisional/i.test(`${head} ${status}`)) throw new Error(`the result is not offered to him to confirm: status "${status}", header "${head}"`);
    return `status "${status}", header "${head}"`;
  });

  await step("Umpire confirms and publishes the result", ["umpire"], async () => {
    await tid(U.page, "mc-official-confirm").click({ timeout: 6000 });
    const words = squash(await until(async () => tid(U.page, "mc-official-confirm-words").first().innerText().catch(() => ""), 10000));
    if (!/This confirms the result and publishes it/.test(words)) throw new Error(`the confirm sheet does not read the umpire's words: "${words}"`);
    await tid(U.page, "mc-official-confirm-go").click({ timeout: 6000 });
    need(await until(async () => /Confirmed and published/.test(await tid(U.page, "mc-official-said").first().textContent().catch(() => "")), WAIT), "\"Confirmed and published\"");
    const head = await until(async () => {
      const h = squash(await tid(U.page, "mc-official").first().textContent().catch(() => ""));
      return /confirmed by the umpire/.test(h) && /awaiting the director of sport/.test(h) ? h : null;
    }, WAIT);
    need(head, "header: Provisional, confirmed by the umpire, awaiting the director of sport");
    return `the umpire's header: "${head}"`;
  });

  await step("Director of sport: dos.wes opens the match and is offered Acknowledge", ["dos"], async () => {
    await openMatchPage(D);
    need(await until(() => tid(D.page, "mc-official-acknowledge").count(), WAIT), "Acknowledge, offered to the director of sport");
    return `header "${squash(await tid(D.page, "mc-official").first().innerText().catch(() => ""))}"`;
  });

  await step("Director of sport acknowledges; the result becomes official", ["dos", "umpire"], async () => {
    await tid(D.page, "mc-official-acknowledge").click({ timeout: 6000 });
    await tid(D.page, "mc-official-acknowledge-go").click({ timeout: 6000 });
    need(await until(async () => /Acknowledged: the result is official/.test(await tid(D.page, "mc-official-said").first().textContent().catch(() => "")), WAIT), "\"Acknowledged: the result is official\"");
    const head = await until(async () => {
      const el = tid(D.page, "mc-official").first();
      const st = await el.locator("[data-state]").first().getAttribute("data-state").catch(() => null);
      const h = squash(await el.textContent().catch(() => ""));
      return st === "official" && /confirmed by the umpire, acknowledged/.test(h) ? h : null;
    }, WAIT);
    need(head, "header: Official result, confirmed by the umpire, acknowledged");
    return `"${head}"`;
  });

  await step("No console errors on any of the four phones", [], async () => {
    const bad = Object.values(people).filter((p) => p.errors.length);
    if (bad.length) throw new Error(bad.map((p) => `${p.key}: ${p.errors.slice(0, 2).join(" | ")}`).join(" ; "));
    return `clean; ${local ? "local run" : "demo run"}, ${((Date.now() - t00) / 60000).toFixed(1)} minutes in all`;
  });
} catch (e) {
  if (!(e instanceof StopRun)) { failed = true; console.log(`FAIL ${pad2(++stepNo)} the rehearsal stopped — ${String(e?.stack ?? e).slice(0, 400)}`); }
} finally {
  await browser.close().catch(() => {});
}
if (PHONE) console.log(layoutNotes.length ? `\nON A PHONE (${layoutNotes.length} screens to look at):\n${layoutNotes.join("\n")}` : "\nON A PHONE: every screen fits, nothing under 12px, no tap under 44px");
console.log(`\n${failed ? "REHEARSAL FAILED" : "REHEARSAL PASSED"} — ${stepNo} steps, ${((Date.now() - t00) / 1000).toFixed(0)}s, screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
