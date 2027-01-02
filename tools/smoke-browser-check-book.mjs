#!/usr/bin/env node
/**
 * Two scorers, two schools, two books: the check book, from two browsers.
 * docs/design/SECOND_SCORER.md §6.4, with Kameel's answers of 2 Dec 2026:
 * Q1/Q2/Q4 as recommended, Q3 "The umpire settles", 23:25 (settle at each
 * over's end; a difference waived comes up at the next drinks, dismissal or
 * stoppage), 23:35 (the umpire may coach one of the sides; staff see it).
 *
 * A Hilton 1XI v Westville 1XI fixture today, 5 overs, the check book's
 * switch on at Hilton, both sides named, an umpire appointed who also
 * coaches Westville's 1XI (every name invented):
 *
 *   A  Hilton's scorer opens the pad and holds the pen.
 *   B  Westville's scorer opens the match page: "Keep the check book". His pad
 *      scores the same balls; it never claims the pen.
 *   1  Over 1 the same on both: both lines read "Over 1 · books agree".
 *   2  Over 2: A has 4 at 1.3, B has 6. Both lines read "Over 2 · books
 *      differ · Confer"; no card opens by itself and the keys do not move
 *      (Kameel, 3 Dec, K3). Each scorer taps the line: the card with that
 *      ball, naming nobody. B: "Settled"; A's line then reads "settled on the
 *      other book" (F6: settled needs both), and A settles too. B undoes to
 *      1.3 and scores it again; both lines read "Over 2 · books agree".
 *   3  Over 3: A has 4 at 2.2, B has 6. A, from his line: "Carry on, take it
 *      to the umpires". Both pads carry "1 difference for the umpires · over
 *      3". The pen scores on throughout.
 *   3b Drinks (Kameel, 11 Dec): A taps Drinks in his menu. A drinks event
 *      enters the log and the score does not move; his own tap opens "Take
 *      these to the umpires"; his flag reads "Drinks: take to the umpires".
 *      B's pad reads it from the pen's book: the same flag, no card (K3). A:
 *      "Still open, carry on", recorded at the drinks break. B, with no
 *      signal, taps Drinks: his card opens, his drinks waits on his phone,
 *      then reaches his check book (never the log) when the signal is back.
 *   4  Over 4: B goes offline and scores it ("Check book saved on this
 *      phone"), then catches up. A wicket at 3.6 on both pads: the flag says
 *      "Wicket: take to the umpires"; each taps it, "Take these to the
 *      umpires": "Settled with the umpires" — the record says settled at the
 *      dismissal, by both.
 *   5  Over 5: A has 1 at 4.6, B has 2, left open.
 *   6  The match is finished. Nothing of the check book is in the log; the
 *      live score is the pen's book alone. The result answers ball_held. The
 *      umpire (also Westville's coach) opens the match page, on screen (the
 *      rehearsal's gap, 3 Dec): the result says a ball is held, no Confirm;
 *      "Scorers' books: 2 balls differ · to be decided before you can
 *      confirm". He taps "Pen stands for the N that agree"; the differences
 *      open only on his tap (K3), with K1's words; he decides each, pen
 *      stands, with a reason. "Scorers' books: settled", and Confirm result
 *      is offered at once; he confirms and publishes. The director of sport
 *      acknowledges: the result is official. The staff view says who
 *      decided, "the umpire", "also coach of Westville …". Every settlement
 *      is in the audit with who, when, which over and which moment, in the
 *      server's words. The pen-holder's own reads (the set-aside list, the
 *      corrections) carry no check ball (F1).
 *   7  A second fixture (db/205, 24 Dec): Westville's scorer opens its check
 *      book, names the batters and the bowler, and never scores a ball. After
 *      the match the umpire is asked to settle nothing: no ball is held, no
 *      "Scorers' books", and Confirm result is offered. He confirms. What the
 *      empty book sent stays on the record, undecided, with who opened it.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-check-book.mjs
 *   BROWSER_CHECK_BOOK_DEBUG=1 node tools/smoke-browser-check-book.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { deriveInnings, fromRow } from "@scrbrd/scoring";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(4383);
const API_PORT = port(8983);
const API = `http://127.0.0.1:${API_PORT}`;
const DEBUG = !!process.env.BROWSER_CHECK_BOOK_DEBUG;
const DB = ownerUrl();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const MATCH = "77777777-0000-0000-0000-000000000183";
const EMPTY = "77777777-0000-0000-0000-000000000205";
const WES_SCORER = "v183.wes.scorer@example.invalid";
const UMPIRE = "v183.umpire@example.invalid";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const pool = new pg.Pool({ connectionString: DB });
const dbq = async (text, params) => (await pool.query(text, params)).rows;

// ── The fixture, as the owner ─────────────────────────────────────
await dbq(`
  INSERT INTO match (id, school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, format, overs, status)
  VALUES ($1, $2, '1XI', $3, '1XI', 'Westville Boys'' High', 'ffffffff-0000-0000-0000-000000000001', now(), 'T20', 5, 'scheduled')`, [MATCH, HIL, WES]);
await dbq(`INSERT INTO match_toss (match_id, school_id, won_by, decision, called_at) VALUES ($1, $2, 'home', 'bat', now())`, [MATCH, HIL]);
await dbq(`INSERT INTO match_squad (match_id, player_id, side, batting_no) VALUES
  ($1, 'aaaaaaaa-0000-0000-0000-000000000001', 'home', 1), ($1, 'aaaaaaaa-0000-0000-0000-000000000002', 'home', 2),
  ($1, 'aaaaaaaa-0000-0000-0000-000000000003', 'home', 3), ($1, 'aaaaaaaa-0000-0000-0000-000000000005', 'home', 4),
  ($1, 'bbbbbbbb-0000-0000-0000-000000000001', 'away', 1), ($1, 'bbbbbbbb-0000-0000-0000-000000000002', 'away', 2)`, [MATCH]);
await dbq(`INSERT INTO feature_grant (key, school_id, granted, note) VALUES ('check_book', $1, true, 'The check book walk: on at Hilton')`, [HIL]);
const [wes] = await dbq(`INSERT INTO app_user (school_id, email, name, role, teams) VALUES ($1, $2, 'R Moodley', 'scorer', '{1XI}') RETURNING id`, [WES, WES_SCORER]);
await dbq(`INSERT INTO role_assignment (person_id, role, school_id, team_code) VALUES ($1, 'scorer', $2, '1XI')`, [wes.id, WES]);
const [ump] = await dbq(`INSERT INTO app_user (school_id, email, name, role) VALUES ($1, $2, 'J Venter', 'official') RETURNING id`, [HIL, UMPIRE]);
const [umpFor] = await dbq(`INSERT INTO role_assignment (person_id, role, school_id, team_code, fixture_id) VALUES ($1, 'official', $2, NULL, $3) RETURNING id`, [ump.id, HIL, MATCH]);
await dbq(`INSERT INTO role_assignment (person_id, role, school_id, team_code) VALUES ($1, 'coach', $2, '1XI')`, [ump.id, WES]);
await dbq(`INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, assignment_id) VALUES ($1, $2, 'umpire', 'J Venter', $3, $4)`, [MATCH, HIL, ump.id, umpFor.id]);

// ── The servers ───────────────────────────────────────────────────
const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-check-book-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try {
    const f = join("apps/web/dist", url === "/" ? "index.html" : url);
    body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type }); res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
for (let i = 0; i < 60; i++) { try { if ((await fetch(`${API}/api/health`)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 250)); }

const browser = await chromium.launch({ ...launchOptions() });
const until = async (page, fn, ms = 20000, step = 400) => {
  for (let t = 0; t < ms; t += step) { if (await fn()) return true; await page.waitForTimeout(step); }
  return !!(await fn());
};

/** One phone, signed in by email (dev login), with its own storage and console trap. */
async function phone(email, label) {
  const ctx = await browser.newContext();
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/Failed to load resource|ERR_INTERNET_DISCONNECTED|403/.test(t)) return;
    errors.push(`console.error: ${t}`);
  });
  const sends = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/api\/matches\/[^/]+\/events$/.test(new URL(r.url()).pathname)) {
      try { sends.push(JSON.parse(r.postData() || "{}")); } catch { /* none */ }
    }
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  const click = async (re, ms = 4000) => {
    const l = page.locator("button:not([disabled])", { hasText: re }).first();
    if (!(await l.count())) return false;
    try { await l.click({ timeout: ms }); } catch { return false; }
    await page.waitForTimeout(260);
    return true;
  };
  await click(/Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.fill("#login-email", email).catch(() => {});
  await click(/^Sign In$/, 5000);
  await afterReads(page, 2200);
  return { ctx, page, errors, sends, click, label, text: () => page.$eval("body", (el) => el.innerText).catch(() => "") };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);

/** Clear what the pad asks before it takes a delivery: the bowler, the batters, an over's end. */
async function clearBlockers(who) {
  const page = who.page;
  for (let i = 0; i < 12; i++) {
    const body = await who.text();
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
/** The pad's board, "20 for 0, 1.5 overs". */
const board = async (who) => ((await who.page.locator('[role="status"][aria-live="polite"]').filter({ hasText: / for \d+, / })
  .first().textContent({ timeout: 1500 }).catch(() => "")) || "").trim();
/** One delivery: a run face ("1", "2", "4", "6"), tried again if the pad took nothing (a sheet still closing). */
async function face(who, f) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await clearBlockers(who);
    await basic(who);
    const before = await board(who);
    const btn = who.page.locator('[data-testid="basic-pad"] button:not([disabled])', { hasText: new RegExp(`^${f}$`) }).first();
    if (!(await btn.count())) continue;
    try { await btn.click({ timeout: 2500 }); } catch { continue; }
    await who.page.waitForTimeout(350);
    if ((await board(who)) !== before) return true;
  }
  return false;
}
async function wicket(who) {
  await clearBlockers(who);
  await tid(who.page, "key-wicket").first().click({ timeout: 3000 });
  await tid(who.page, "wicket-mode-bowled").click({ timeout: 3000 });
  await tid(who.page, "wicket-confirm").click({ timeout: 3000 }).catch(() => {});
  await who.page.waitForTimeout(600);
  await clearBlockers(who);
}
/** Undo on the pad until its board reads `at` overs (the bowler named for the next over goes first). */
async function undoTo(who, at) {
  for (let i = 0; i < 10; i++) {
    if ((await board(who)).includes(`, ${at} overs`)) return true;
    if (await who.page.locator('[role="dialog"]').count()) { await who.page.keyboard.press("Escape"); await who.page.waitForTimeout(300); }
    await tid(who.page, "key-undo").first().click({ timeout: 3000 }).catch(() => {});
    await who.page.waitForTimeout(450);
    await who.click(/^Undo$|^Yes, undo/i, 800);
  }
  return (await board(who)).includes(`, ${at} overs`);
}
const over = async (who, faces) => { for (const f of faces) ok(`${who.label}: a ${f} taken`, await face(who, f)); };
const line = async (who) => ((await tid(who.page, "check-line").first().innerText({ timeout: 800 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
const flagged = async (who) => ((await tid(who.page, "check-flagged").first().innerText({ timeout: 800 }).catch(() => "")) || "").replace(/\s+/g, " ").trim();
const card = async (who) => ((await tid(who.page, "confer-card").first().innerText({ timeout: 800 }).catch(() => "")) || "");
// 40 s: the other pad learns of a settlement at its own next ask, every 30 s
// (engine.jsx), so a wait shorter than the poll races it on a slow runner.
const waitLine = (who, re, ms = 40000) => until(who.page, async () => re.test(await line(who)), ms);
// The card waits behind the next over's bowler sheet (a sheet over the pad), so
// the bowler is named first, as the scorer would.
const waitCard = async (who, ms = 25000) => {
  await clearBlockers(who);
  return until(who.page, async () => {
    // The innings' end sheet, likewise: closed, and the card is under it.
    if (await who.page.locator('[role="dialog"]').count()) await who.page.keyboard.press("Escape").catch(() => {});
    return (await tid(who.page, "confer-card").count()) > 0;
  }, ms);
};
// K3: the card opens on the scorer's tap only — the line ("… · Confer") at an
// over's end, or the flag ("… for the umpires") at a wicket.
// A sheet the pad put up (the next bowler, the innings' end) is answered or
// put away first, as the scorer would, then the line is tapped.
const tapOn = async (who, testid) => {
  await clearBlockers(who);
  for (let i = 0; i < 4 && (await who.page.locator('[role="dialog"]').count()); i++) {
    await who.page.keyboard.press("Escape").catch(() => {});
    await who.page.waitForTimeout(300);
  }
  await tid(who.page, testid).first().click({ timeout: 3000 }).catch(() => {});
  return waitCard(who, 8000);
};
const tapLine = async (who, re = /· Confer/) => (await waitLine(who, re)) && tapOn(who, "check-line");
const tapFlag = async (who, re = /for the umpires/) =>
  (await until(who.page, async () => re.test(await flagged(who)), 25000)) && tapOn(who, "check-flagged");
const keysY = async (who) => (await tid(who.page, "basic-pad").first().boundingBox().catch(() => null))?.y ?? null;
const checkRows = () => dbq(`select idempotency_key, resolved_at, resolution from ball_event_quarantine where match_id = $1 and kind = 'check' order by id`, [MATCH]);
const settlements = () => dbq(`select actor_id, at, detail from scoring_audit where match_id = $1 and event = 'check_book_settlement' order by at, id`, [MATCH]);

let A, B, U, D, E, V;
try {
  group("A opens the pad and holds the pen; B keeps the check book from the match page");
  A = await phone("scorer@example.invalid", "pen");
  await A.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(A.page, 1500);
  const opened = await A.page.evaluate(() => {
    const btns = [...document.querySelectorAll("button")].filter((b) => /Start Scoring|Resume Scoring|Open Live Scorer/i.test(b.textContent || ""));
    for (const b of btns) {
      let c = b;
      while (c.parentElement && c.getAttribute("role") !== "listitem" && [...c.parentElement.querySelectorAll("button")].filter((x) => /Start Scoring|Resume Scoring|Open Live Scorer/i.test(x.textContent || "")).length === 1) c = c.parentElement;
      if (/Westville/.test(c.textContent || "") && !/complete|Result/i.test(c.textContent || "")) { b.click(); return true; }
    }
    return false;
  });
  ok("A finds today's fixture and opens the pad", opened);
  await afterReads(A.page, 2500);
  await clearBlockers(A);
  ok("A holds the pen", await until(A.page, async () => (await dbq(`select 1 from scoring_session where match_id = $1 and state = 'active'`, [MATCH])).length === 1));

  B = await phone(WES_SCORER, "check");
  // In the app (a reload would lose the session's token): Matches, then today's fixture.
  await B.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(B.page, 1500);
  const shown = await B.page.locator(`[data-testid="mc-open-${MATCH}"]`).first().click({ timeout: 5000 }).then(() => true, () => false);
  ok("B opens today's fixture from his Match Centre", shown, (await B.text()).slice(0, 400));
  await afterReads(B.page, 2500);
  ok("B, Westville's scorer, is offered Keep the check book", await until(B.page, async () => (await tid(B.page, "mc-keep-check-book").count()) > 0, 15000), (await B.text()).slice(0, 300));
  ok("...and not Enter scoring", (await tid(B.page, "mc-enter-scoring").count()) === 0);
  await tid(B.page, "mc-keep-check-book").click({ timeout: 4000 }).catch(() => {});
  await afterReads(B.page, 3000);
  await clearBlockers(B);
  const [book] = await dbq(`select keeper_id, side from match_check_book where match_id = $1 and closed_at is null`, [MATCH]);
  await tid(A.page, "pad-menu").click({ timeout: 4000 }); await tid(B.page, "pad-menu").click({ timeout: 4000 });
  ok("A, who holds the scoring, is offered Hand over", await until(A.page, async () => (await tid(A.page, "open-handover").count()) === 1 && /Hand over/.test(await tid(A.page, "open-handover").innerText())));
  ok("...and B, whose book is his own, is not", (await tid(B.page, "pad-menu-panel").count()) === 1 && (await tid(B.page, "open-handover").count()) === 0);
  await tid(A.page, "pad-menu").click({ timeout: 4000 }); await tid(B.page, "pad-menu").click({ timeout: 4000 });
  ok("the check book is open, Westville's, kept by B", book?.side === "away" && book?.keeper_id === wes.id, JSON.stringify(book));
  ok("B's pad never claimed the pen", (await dbq(`select holder_user_id from scoring_session where match_id = $1`, [MATCH]))[0]?.holder_user_id !== wes.id);

  group("1 · Over 1 the same on both pads: books agree");
  await over(A, ["1", "2", "1", "2", "1", "2"]);
  await over(B, ["1", "2", "1", "2", "1", "2"]);
  ok("A's line: Over 1 · books agree", await waitLine(A, /Over 1 · books agree/), await line(A));
  ok("B's line: Over 1 · books agree", await waitLine(B, /Over 1 · books agree/), await line(B));
  ok("B's balls are held as the check book, none in the log",
     (await checkRows()).length >= 6 && (await dbq(`select count(*)::int n from ball_event b where b.match_id = $1 and b.device_id <> (select holder_device from scoring_session where match_id = $1)`, [MATCH]))[0].n === 0);
  ok("every send from B is marked book: check", B.sends.length > 0 && B.sends.every((s) => (s.events ?? []).every((e) => e.book === "check")));
  ok("no send from A is marked", A.sends.length > 0 && A.sends.every((s) => (s.events ?? []).every((e) => !("book" in e))));
  ok("no second-account notice was raised", (await dbq(`select count(*)::int n from notification where subject_id = $1 and title like 'Second account%'`, [MATCH]))[0].n === 0);

  group("2 · Over 2: 1.3 differs; the line on both pads; each opens the card; settled by both; B corrects his own book");
  await clearBlockers(A);
  const yBefore = await keysY(A);
  await over(A, ["1", "2", "4", "2", "1", "2"]);
  await over(B, ["1", "2", "6", "2", "1", "2"]);
  ok("A's line: Over 2 · books differ · Confer", await waitLine(A, /Over 2 · books differ · Confer/), await line(A));
  ok("B's line too", await waitLine(B, /Over 2 · books differ · Confer/), await line(B));
  await A.page.waitForTimeout(1500);
  ok("no card opened by itself on either pad (K3)", (await tid(A.page, "confer-card").count()) === 0 && (await tid(B.page, "confer-card").count()) === 0);
  await clearBlockers(A);
  ok("the pen's keys did not move", yBefore !== null && (await keysY(A)) === yBefore, `${yBefore} → ${await keysY(A)}`);
  ok("A taps his line: the confer card", await tapLine(A));
  ok("...the keys still where they were, under the card", (await keysY(A)) === yBefore, `${yBefore} → ${await keysY(A)}`);
  ok("B taps his: the card", await tapLine(B));
  const cA = await card(A), cB = await card(B);
  ok("...naming the ball and each book, no player", /Over 2: the two books differ/.test(cA) && /1\.3 · this book: 4 runs · the other book: 6 runs/.test(cA), cA);
  ok("...the same ball from B's side", /1\.3 · this book: 6 runs · the other book: 4 runs/.test(cB), cB);
  ok("...with no name of a boy in it", !/Bekker|Pillay|Mkhize|Botha|Cele|Naidoo/.test(cA + cB));
  await tid(B.page, "confer-settled").first().click({ timeout: 3000 });
  await B.page.waitForTimeout(800);
  const s1 = await settlements();
  ok("the settlement is recorded: over 2, settled at the over's end, by B, in the server's words", s1.length === 1 && s1[0].detail.over === 1 && s1[0].detail.outcome === "settled"
     && s1[0].detail.trigger === "over_end" && s1[0].actor_id === wes.id && s1[0].detail.note === "settled at the end of over 2", JSON.stringify(s1));
  if (await tid(A.page, "confer-card").count()) await tid(A.page, "confer-later").click({ timeout: 2000 }).catch(() => {});
  ok("one scorer's settled is not settled: A's line asks him (F6)", await waitLine(A, /Over 2 · settled on the other book · Confer/), await line(A));
  ok("...and A opens it and settles too", await tapLine(A, /settled on the other book · Confer/));
  await tid(A.page, "confer-settled").first().click({ timeout: 3000 });
  await A.page.waitForTimeout(800);
  ok("both words recorded", (await settlements()).filter((x) => x.detail.over === 1 && x.detail.outcome === "settled").length === 2, JSON.stringify((await settlements()).map((x) => x.detail)));
  ok("B undoes his own book back to 1.2", await undoTo(B, "1.2"), await board(B));
  await over(B, ["4", "2", "1", "2"]);
  ok("B's line: Over 2 · books agree, after his correction", await waitLine(B, /Over 2 · books agree/), await line(B));
  ok("A's line agrees too", await waitLine(A, /Over 2 · books agree/), await line(A));

  group("3 · Over 3: 2.2 differs; carried on, for the umpires; the pen scores on");
  await over(A, ["1", "4", "1", "2", "1", "2"]);
  await over(B, ["1", "6", "1", "2", "1", "2"]);
  ok("A's card for over 3, from his line", await tapLine(A, /Over 3 · books differ · Confer/) && /Over 3: the two books differ/.test(await card(A)), await card(A));
  await tid(A.page, "confer-waive").first().click({ timeout: 3000 });
  await A.page.waitForTimeout(800);
  ok("A's pad flags it: 1 difference for the umpires · over 3", await until(A.page, async () => /1 difference for the umpires · over 3/.test(await flagged(A))), await flagged(A));
  ok("B's pad flags it too", await until(B.page, async () => /1 difference for the umpires · over 3/.test(await flagged(B))), await flagged(B));

  group("3b · Drinks (11 Dec): A marks the break; the difference for the umpires comes up on both pads; B marks it with no signal");
  await clearBlockers(A);
  const boardBefore = await board(A);
  const drinksTap = async (who) => {
    await clearBlockers(who);
    for (let i = 0; i < 4 && (await who.page.locator('[role="dialog"]').count()); i++) { await who.page.keyboard.press("Escape").catch(() => {}); await who.page.waitForTimeout(300); }
    await tid(who.page, "pad-menu").click({ timeout: 2500 }).catch(() => {});
    const offered = (await tid(who.page, "pad-drinks").count()) > 0;
    await tid(who.page, "pad-drinks").first().click({ timeout: 2500 }).catch(() => {});
    await who.page.waitForTimeout(500);
    return offered;
  };
  ok("A's menu offers Drinks, and he taps it", await drinksTap(A));
  ok("...his own tap opens the card: Take these to the umpires, over 3", await waitCard(A, 8000) && /Take these to the umpires/.test(await card(A)) && /Over 3/.test(await card(A)), await card(A));
  ok("...his flag: Drinks: take to the umpires", await until(A.page, async () => /Drinks: take to the umpires · 1 difference for the umpires · over 3/.test(await flagged(A)), 8000), await flagged(A));
  ok("...the score does not move", (await board(A)) === boardBefore, `${boardBefore} → ${await board(A)}`);
  ok("the drinks break is in the match's log: one drinks event, no ball in it", await until(A.page, async () =>
     (await dbq(`select count(*)::int n from ball_event where match_id = $1 and kind = 'drinks' and ball_type is null and value is null`, [MATCH]))[0].n === 1, 15000));
  ok("B's flag says so too, from the pen's book: Drinks: take to the umpires", await until(B.page, async () => /Drinks: take to the umpires · 1 difference for the umpires · over 3/.test(await flagged(B)), 40000), await flagged(B));
  ok("...and no card opened by itself on B's pad (K3)", (await tid(B.page, "confer-card").count()) === 0);
  await tid(A.page, "confer-waive").first().click({ timeout: 3000 });
  await A.page.waitForTimeout(800);
  const sD = await settlements();
  ok("A: still open, carry on: recorded at the drinks break, in the server's words", sD.some((x) => x.detail.over === 2 && x.detail.outcome === "waived" && x.detail.trigger === "drinks"
     && x.detail.note === "still open after the drinks break" && x.actor_id !== wes.id), JSON.stringify(sD.map((x) => x.detail)));
  ok("...and the flag stays on both pads", /1 difference for the umpires · over 3/.test(await flagged(A)) && /1 difference for the umpires · over 3/.test(await flagged(B)));
  // Offline: B marks Drinks in his own book with no signal. It is saved on
  // his phone, his card opens on his tap from what his pad last read, and
  // it is sent when the signal is back. It changes no over's comparison.
  await B.ctx.setOffline(true);
  ok("B, with no signal, taps Drinks", await drinksTap(B));
  ok("...his card opens: Take these to the umpires", await waitCard(B, 8000) && /Take these to the umpires/.test(await card(B)), await card(B));
  // His drinks, and the bowler he named for over 4 before it, wait on his phone.
  ok("...and his drinks waits on his phone", await until(B.page, async () => /Check book saved on this phone · \d+ to send/.test(await line(B)), 8000), await line(B));
  await tid(B.page, "confer-later").first().click({ timeout: 2000 }).catch(() => {});
  await B.ctx.setOffline(false);
  await B.page.evaluate(() => window.dispatchEvent(new Event("online")));
  ok("B's drinks reaches his check book once the signal is back, never the log", await until(B.page, async () =>
     (await dbq(`select count(*)::int n from ball_event_quarantine where match_id = $1 and kind = 'check' and body->'payload'->>'kind' = 'drinks'`, [MATCH]))[0].n === 1, 20000)
     && (await dbq(`select count(*)::int n from ball_event where match_id = $1 and kind = 'drinks'`, [MATCH]))[0].n === 1);
  ok("...nothing left to send", await until(B.page, async () => !/to send/.test(await line(B)), 15000), await line(B));

  group("4 · Over 4: B offline and back; a wicket brings the card up; settled with the umpires");
  await B.ctx.setOffline(true);
  await over(A, ["1", "2", "1", "2", "1"]);
  await over(B, ["1", "2", "1", "2", "1"]);
  ok("B, offline: Check book saved on this phone", await until(B.page, async () => /Check book saved on this phone · \d+ to send/.test(await line(B)), 8000), await line(B));
  await B.ctx.setOffline(false);
  await B.page.evaluate(() => window.dispatchEvent(new Event("online")));
  await wicket(A);
  await wicket(B);
  ok("A's flag: Wicket: take to the umpires", await until(A.page, async () => /Wicket: take to the umpires · 1 difference for the umpires · over 3/.test(await flagged(A)), 15000), await flagged(A));
  ok("...and no card opened by itself (K3)", (await tid(A.page, "confer-card").count()) === 0);
  ok("A taps it: Take these to the umpires", await tapFlag(A) && /Take these to the umpires/.test(await card(A)), await card(A));
  ok("B taps his: the card too", await tapFlag(B) && /Take these to the umpires/.test(await card(B)), await card(B));
  ok("B caught up: nothing left to send", await until(B.page, async () => !/to send/.test(await line(B)), 15000), await line(B));
  await tid(B.page, "confer-settled").first().click({ timeout: 3000 });
  await B.page.waitForTimeout(800);
  await tid(A.page, "confer-settled").first().click({ timeout: 3000 });
  await A.page.waitForTimeout(800);
  const s2 = await settlements();
  ok("recorded: over 3 settled with the umpires at the dismissal, by both", s2.filter((s) => s.detail.over === 2 && s.detail.outcome === "settled" && s.detail.trigger === "dismissal"
     && s.detail.note === "settled with the umpires at the dismissal").length === 2, JSON.stringify(s2.map((s) => s.detail)));

  group("5 · Over 5: 4.6 differs and is left open");
  await over(A, ["1", "2", "1", "2", "1", "1"]);
  await over(B, ["1", "2", "1", "2", "1", "2"]);
  ok("A's card for over 5, from his line", await tapLine(A, /Over 5 · books differ · Confer/) && /Over 5/.test(await card(A)), `${await line(A)} | ${await card(A)}`);
  await tid(A.page, "confer-waive").first().click({ timeout: 3000 }).catch(() => {});

  group("6 · The match finished: the record is the pen's; the umpire decides what is left");
  const [ownRow] = await dbq(`select count(*)::int n from ball_event b join ball_event_quarantine q using (idempotency_key) where b.match_id = $1 and q.kind = 'check'`, [MATCH]);
  ok("no check ball reached the log", ownRow.n === 0);
  const log = await dbq(`select * from ball_event where match_id = $1 order by seq`, [MATCH]);
  const inn = deriveInnings(log.filter((r) => r.innings === 0).map(fromRow), {});
  const [live] = await dbq(`select runs::int, wickets::int, legal_balls::int from match_live_score where match_id = $1`, [MATCH]);
  ok("the live score is the pen's book alone", live?.runs === inn.runs && live?.wickets === inn.wickets && live?.legal_balls === inn.balls,
     `${JSON.stringify(live)} vs ${inn.runs}/${inn.wickets} ${inn.balls}`);
  // F1: the pen-holder's own reads carry no check ball.
  const tokA = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "scorer@example.invalid", deviceId: "v183-pen-api" }) })).json()).token;
  const qA = await (await fetch(`${API}/api/matches/${MATCH}/quarantine`, { headers: { authorization: `Bearer ${tokA}` } })).json();
  const cA2 = await (await fetch(`${API}/api/matches/${MATCH}/corrections`, { headers: { authorization: `Bearer ${tokA}` } })).json();
  ok("the pen-holder's set-aside list has no check ball (F1)", Array.isArray(qA.rows) && !qA.rows.some((r) => String(r.idempotency_key ?? "").startsWith("check:")), JSON.stringify(qA).slice(0, 200));
  ok("...nor his corrections list", Array.isArray(cA2.held) && cA2.held.length === 0, JSON.stringify(cA2).slice(0, 200));
  const [{ n: inDb }] = await dbq(`select count(*)::int n from ball_event_quarantine where match_id = $1 and kind = 'check'`, [MATCH]);
  ok("...while the check book holds its balls, each in its own key space", inDb > 20
     && (await checkRows()).every((r) => r.idempotency_key.startsWith("check:")), inDb);
  const [ds] = await dbq(`select id from app_user where email = 'sarah@example.invalid'`);
  await dbq(`update match set status = 'complete' where id = $1`, [MATCH]);
  await dbq(`insert into match_result_decision (match_id, kind, side, reason, decided_by) values ($1, 'conceded', 'away', 'The walk: the away side conceded after one innings', $2)`, [MATCH, ds.id]);
  const [blk] = await dbq(`select result_confirm_blocker($1) as b`, [MATCH]);
  ok("the result cannot be confirmed: ball_held", blk.b === "ball_held", blk.b);

  U = await phone(UMPIRE, "umpire");
  const [stateU] = await dbq(`select check_book_umpired($1) as u`, [MATCH]);
  ok("an umpire is appointed on SCRBRD (db/182's test)", stateU.u === true);
  const tok = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: UMPIRE, deviceId: "v183-ump-api" }) })).json()).token;
  const read = await (await fetch(`${API}/api/matches/${MATCH}/second-account`, { headers: { authorization: `Bearer ${tok}` } })).json();
  const acct = (read.accounts ?? []).find((a) => a.kind === "check");
  ok("the umpire reads the comparison: the check book, named by its role", acct?.sender === "The check book" && acct.open > 0, JSON.stringify(read).slice(0, 300));
  const agreeing = acct.rows.filter((r) => r.status === "agrees" && !r.afterDrift).length;
  const differing = acct.rows.filter((r) => r.status !== "agrees" || r.afterDrift).length;

  // The practice match day, 2 Jan 2027: the match was over, the result waited for him, and nobody was told.
  ok("the umpire's Today says it is his turn, and what to do", await until(U.page, async () => (await tid(U.page, "down-for-books").count()) > 0)
     && /The match is over and it is your turn/.test(await U.text()) && (await tid(U.page, "down-for-open").first().innerText()).trim() === "Settle the books", (await U.text()).slice(0, 300));
  {
    const dt = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "sarah@example.invalid", deviceId: "v183-dos-api" }) })).json()).token;
    const r = (await (await fetch(`${API}/api/results/to-confirm`, { headers: { authorization: `Bearer ${dt}` } })).json()).rows?.find((x) => x.matchId === MATCH);
    ok("...and the director's list says it waits for the umpire, not the director", r?.kind === "blocked" && r.blockedBy === "ball_held" && r.umpireSettles === true, JSON.stringify(r));
  }

  // On screen (the rehearsal's gap, 3 Dec): the umpire settles on the match page, then confirms.
  await U.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(U.page, 1500);
  ok("the umpire opens the finished fixture from his Match Centre",
     await tid(U.page, `mc-open-${MATCH}`).first().click({ timeout: 8000 }).then(() => true, () => false), (await U.text()).slice(0, 300));
  await afterReads(U.page, 2500);
  const offText = async () => ((await tid(U.page, "mc-official").first().innerText().catch(() => "")) || "").replace(/\s+/g, " ");
  ok("the result says what it waits for", await until(U.page, async () => /the scorers' books are still to be settled/.test(await offText())), await offText());
  ok("...and he is not offered Confirm", (await tid(U.page, "mc-official-confirm").count()) === 0);
  const booksLine = async () => ((await tid(U.page, "mc-books-line").first().innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
  const nDiffer = `${differing} ball${differing === 1 ? "" : "s"} ${differing === 1 ? "differs" : "differ"}`;
  ok(`the scorers' books, in the design's line: ${nDiffer} · to be decided before you can confirm`,
     await until(U.page, async () => (await booksLine()) === `Scorers' books: ${nDiffer} · to be decided before you can confirm`), await booksLine());
  ok("...naming no boy and no scorer", !/Bekker|Pillay|Mkhize|Botha|Cele|Naidoo|Moodley/.test(await tid(U.page, "mc-books").first().innerText().catch(() => "")));
  ok("no difference opened by itself (K3)", (await tid(U.page, "mc-books-differ").count()) === 0);
  const agreeBtn = ((await tid(U.page, "mc-books-agree").first().innerText().catch(() => "")) || "").trim();
  ok(`one tap: "Pen stands for the ${agreeing} that agree"`, agreeBtn === `Pen stands for the ${agreeing} that agree`, agreeBtn);
  await tid(U.page, "mc-books-agree").first().click({ timeout: 4000 });
  ok("the agreeing balls close; the differences are left", await until(U.page, async () => (await tid(U.page, "mc-books-agree").count()) === 0
     && (await booksLine()).startsWith(`Scorers' books: ${nDiffer}`)), await booksLine());
  ok("...closed in the record: only the differences still held",
     (await checkRows()).filter((r) => r.resolved_at == null).length === acct.rows.filter((r) => r.status !== "agrees" || r.afterDrift).flatMap((r) => r.heldIds).length);
  await tid(U.page, "mc-books-differ-open").first().click({ timeout: 4000 });
  ok("on his tap, the differences, one card a ball, with K1's words", await until(U.page, async () => (await tid(U.page, "mc-books-differ").count()) === 1)
     && /the director of sport then confirms the result, not you/.test(await tid(U.page, "mc-books-differ").first().innerText()));
  const rowIds = async () => U.page.$$eval('[data-testid^="mc-books-row-"][data-status]', (els) => els.map((e) => e.getAttribute("data-testid").slice("mc-books-row-".length)));
  const first = (await rowIds())[0];
  ok("Pen stands asks why first", first && await tid(U.page, `mc-books-row-${first}-pen-stands`).first().isDisabled());
  for (let i = 0; i < 6; i++) {
    const ids = await rowIds();
    if (!ids.length) break;
    const k = ids[0];
    await tid(U.page, `mc-books-row-${k}-note`).first().fill("The umpire: the pen's ball stands, as the paper book says");
    await tid(U.page, `mc-books-row-${k}-pen-stands`).first().click({ timeout: 4000 });
    await until(U.page, async () => !(await rowIds()).includes(k), 15000);
  }
  ok("he decides each difference: pen stands; the books are settled", await until(U.page, async () => /Scorers' books: settled/.test(await booksLine())), await booksLine());
  const [blkUi] = await dbq(`select result_confirm_blocker($1) as b`, [MATCH]);
  ok("the result no longer answers ball_held", blkUi.b !== "ball_held", blkUi.b);
  ok("Confirm result is offered to him now, without a reload", await until(U.page, async () => (await tid(U.page, "mc-official-confirm").count()) > 0), await offText());
  await tid(U.page, "mc-official-confirm").first().click({ timeout: 4000 });
  ok("...in the umpire's words", /This confirms the result and publishes it\. The director of sport acknowledges it\./.test(
     await tid(U.page, "mc-official-confirm-words").first().innerText().catch(() => "")));
  await tid(U.page, "mc-official-confirm-go").first().click({ timeout: 4000 });
  ok("the umpire confirms: Confirmed and published", await until(U.page, async () => /Confirmed and published/.test(await tid(U.page, "mc-official-said").first().innerText().catch(() => ""))),
     await tid(U.page, "mc-official-said").first().innerText().catch(() => ""));
  ok("...the header: confirmed by the umpire, awaiting the director of sport", await until(U.page, async () => /confirmed by the umpire.*awaiting the director of sport/.test(await offText())), await offText());

  D = await phone("sarah@example.invalid", "director");
  await D.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(D.page, 1500);
  ok("the director of sport opens the fixture", await tid(D.page, `mc-open-${MATCH}`).first().click({ timeout: 8000 }).then(() => true, () => false));
  await afterReads(D.page, 2500);
  ok("...and is offered Acknowledge", await until(D.page, async () => (await tid(D.page, "mc-official-acknowledge").count()) > 0),
     ((await tid(D.page, "mc-official").first().innerText().catch(() => "")) || "").replace(/\s+/g, " "));
  ok("...with no books left for him to settle", (await tid(D.page, "mc-books-agree").count()) === 0);
  await tid(D.page, "mc-official-acknowledge").first().click({ timeout: 4000 });
  await tid(D.page, "mc-official-acknowledge-go").first().click({ timeout: 4000 });
  ok("the director acknowledges: the result is official", await until(D.page, async () => /Acknowledged: the result is official/.test(await tid(D.page, "mc-official-said").first().innerText().catch(() => ""))),
     await tid(D.page, "mc-official-said").first().innerText().catch(() => ""));
  const [cf] = await dbq(`select confirmed_as, confirmed_by, acknowledged_by from match_result_confirmation
                            where match_id = $1 and lapsed_at is null and withdrawn_at is null`, [MATCH]);
  ok("...in the record: confirmed as the umpire, by him; acknowledged by the director",
     cf?.confirmed_as === "umpire" && cf.confirmed_by === ump.id && cf.acknowledged_by === ds.id, JSON.stringify(cf));
  const after = await (await fetch(`${API}/api/matches/${MATCH}/second-account`, { headers: { authorization: `Bearer ${tok}` } })).json();
  ok("staff read who decided: the umpire, also coach of Westville", (after.decisions ?? []).some((d) => d.asUmpire && /also coach of Westville/.test(d.also ?? "")),
     JSON.stringify(after.decisions?.[0]));
  const tokB = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: WES_SCORER, deviceId: "v183-wes-api" }) })).json()).token;
  const mine = await (await fetch(`${API}/api/matches/${MATCH}/second-account`, { headers: { authorization: `Bearer ${tokB}` } }));
  ok("B, a keeper, may not read the decider's screen", mine.status === 403, mine.status);
  const s3 = await settlements();
  ok("every settlement in the audit has who, when, which over and which moment",
     s3.length >= 3 && s3.every((s) => s.actor_id && s.at && Number.isInteger(s.detail.over) && ["over_end", "drinks", "dismissal", "stoppage"].includes(s.detail.trigger)), JSON.stringify(s3.map((s) => s.detail)));

  group("7 · A check book opened and never scored in: nothing to settle (db/205)");
  await dbq(`
    INSERT INTO match (id, school_id, team_code, away_school_id, away_team_code, opponent, starts_at, format, overs, status)
    VALUES ($1, $2, '1XI', $3, '1XI', 'Westville Boys'' High', now(), 'T20', 5, 'scheduled')`, [EMPTY, HIL, WES]);
  await dbq(`INSERT INTO match_toss (match_id, school_id, won_by, decision, called_at) VALUES ($1, $2, 'home', 'bat', now())`, [EMPTY, HIL]);
  await dbq(`INSERT INTO match_squad (match_id, player_id, side, batting_no) SELECT $1, player_id, side, batting_no FROM match_squad WHERE match_id = $2`, [EMPTY, MATCH]);
  await dbq(`INSERT INTO role_assignment (person_id, role, school_id, team_code, fixture_id) VALUES ($1, 'official', $2, NULL, $3)`, [ump.id, HIL, EMPTY]);
  await dbq(`INSERT INTO match_official (match_id, school_id, duty, person_name, person_id) VALUES ($1, $2, 'umpire', 'J Venter', $3)`, [EMPTY, HIL, ump.id]);
  E = await phone(WES_SCORER, "empty book");
  await E.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(E.page, 1500);
  ok("Westville's scorer opens the second fixture", await tid(E.page, `mc-open-${EMPTY}`).first().click({ timeout: 8000 }).then(() => true, () => false));
  ok("...and is offered Keep the check book", await until(E.page, async () => (await tid(E.page, "mc-keep-check-book").count()) > 0, 15000));
  await tid(E.page, "mc-keep-check-book").click({ timeout: 4000 }).catch(() => {});
  await afterReads(E.page, 3000);
  await clearBlockers(E);
  const emptyRows = () => dbq(`select body->'payload'->>'kind' as kind, resolved_at from ball_event_quarantine where match_id = $1 and kind = 'check' order by id`, [EMPTY]);
  const kinds = async () => (await emptyRows()).map((r) => r.kind);
  ok("his pad sends the innings, the batters and the bowler, each held", await until(E.page, async () => {
    await E.click(/Choose the opening (batters|bowler)/, 1500);
    await clearBlockers(E);
    const k = await kinds(); return ["innings_start", "batters", "bowler"].every((x) => k.includes(x));
  }), JSON.stringify(await kinds()));
  ok("...and no ball", !(await kinds()).includes("ball"), JSON.stringify(await kinds()));
  await dbq(`update match set status = 'complete' where id = $1`, [EMPTY]);
  await dbq(`insert into match_result_decision (match_id, kind, side, reason, decided_by) values ($1, 'conceded', 'away', 'The walk: the away side conceded', $2)`, [EMPTY, ds.id]);
  const [blkE] = await dbq(`select result_confirm_blocker($1) as b`, [EMPTY]);
  ok("nothing blocks the result", blkE.b === null, blkE.b);
  const readE = await (await fetch(`${API}/api/matches/${EMPTY}/second-account`, { headers: { authorization: `Bearer ${tok}` } })).json();
  ok("the umpire's comparison has no book for him to settle", Array.isArray(readE.accounts) && readE.accounts.length === 0 && readE.open === 0, JSON.stringify(readE).slice(0, 300));
  V = await phone(UMPIRE, "umpire, again");
  await V.page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(V.page, 1500);
  ok("the umpire opens the second fixture", await tid(V.page, `mc-open-${EMPTY}`).first().click({ timeout: 8000 }).then(() => true, () => false), (await V.text()).slice(0, 300));
  await afterReads(V.page, 2500);
  const offV = async () => ((await tid(V.page, "mc-official").first().innerText().catch(() => "")) || "").replace(/\s+/g, " ");
  ok("Confirm result is offered to him at once", await until(V.page, async () => (await tid(V.page, "mc-official-confirm").count()) > 0), await offV());
  ok("...no ball is said to be held, and no scorers' books are shown", !/held for a decision/.test(await offV()) && (await tid(V.page, "mc-books").count()) === 0, await offV());
  await tid(V.page, "mc-official-confirm").first().click({ timeout: 4000 });
  await tid(V.page, "mc-official-confirm-go").first().click({ timeout: 4000 });
  ok("he confirms: Confirmed and published", await until(V.page, async () => /Confirmed and published/.test(await tid(V.page, "mc-official-said").first().innerText().catch(() => ""))),
     await tid(V.page, "mc-official-said").first().innerText().catch(() => ""));
  const keptRows = await emptyRows();
  const [openedBy] = await dbq(`select actor_id from scoring_audit where match_id = $1 and event = 'check_book_opened'`, [EMPTY]);
  ok("the record keeps the empty book: its rows undecided, and who opened it",
     keptRows.length >= 3 && keptRows.every((r) => r.resolved_at == null) && openedBy?.actor_id === wes.id, JSON.stringify(keptRows));

  for (const w of [A, B, U, D, E, V]) if (w) ok(`no console errors on ${w.label}'s phone`, w.errors.length === 0, w.errors.slice(0, 3).join(" | "));
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", e?.stack ?? e);
  if (DEBUG) for (const w of [A, B, U, D, E, V]) if (w) console.log(`[${w.label}]`, (await w.text()).slice(0, 800));
} finally {
  if (apiErr.length && DEBUG) console.log(apiErr.join("").slice(-2000));
  await browser.close().catch(() => {});
  apiProc.kill();
  web.close();
  await pool.end();
}
console.log(`\n${"─".repeat(52)}\nCHECK BOOK (browser): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
