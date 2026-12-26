#!/usr/bin/env node
/**
 * A scorer slips, and puts it right where he stands (25 Dec 2026, after a
 * scorer picked the wrong score in full capture and could not find Undo).
 *
 * The likeliest slips on a phone, 390 wide, in the three ways of scoring. Each
 * is made on purpose, and each asks the same four things: is the way back on
 * the screen in front of him, uncovered and big enough for a thumb; does it
 * say what it takes back; is it one tap; and is the book then exactly as it
 * was before he slipped.
 *
 *   Basic       a four for a one; a wide for a no-ball; a dot that ended the
 *               over; a wicket that wasn't; the wrong next batter; the wrong
 *               bowler; a run seen to be wrong three balls later; play stopped;
 *               a bowler suspended; deliberate short running
 *   The chase   the wrong opener, and who faces first
 *   Three steps the wrong shot, and the wrong runs
 *   Full        Skip shot keeps the next step on the screen; the wrong runs;
 *               the wrong boy sent in from Bat Order
 *
 * A practice match on the built client: nothing here needs the server.
 *
 *   pnpm build && node tools/smoke-browser-slips.mjs
 *   SLIPS_SHOTS=/some/dir node tools/smoke-browser-slips.mjs
 */
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { port } from "./db-url.mjs";

const PORT = port(4437);
const DIST = "apps/web/dist";
const TYPES = /** @type {Record<string, string>} */ ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg" });
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x").pathname;
  let body, type;
  try { const f = join(DIST, url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(DIST, "index.html")); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => server.listen(PORT, () => r(null)));

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const browser = await chromium.launch({ ...launchOptions() });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 844 }, hasTouch: true });
await offline(ctx);
const page = await ctx.newPage();
const errors = /** @type {string[]} */ ([]);
page.on("pageerror", (e) => errors.push(e.message));

const tid = (/** @type {string} */ id) => page.locator(`[data-testid="${id}"]`);
const has = async (/** @type {string} */ id) => (await tid(id).count()) > 0;
const tap = async (/** @type {string} */ id) => { await tid(id).first().tap({ timeout: 6000 }); await page.waitForTimeout(450); };
const words = async (/** @type {RegExp | string} */ t, root = "") => { await page.locator(`${root} button:not([disabled])`, { hasText: t }).first().tap({ timeout: 6000 }); await page.waitForTimeout(450); };
const sheet = (/** @type {RegExp | string} */ t) => words(t, '[role="dialog"]');
const menu = async (/** @type {string} */ id) => { await tap("pad-menu"); await tap(id); if (await has("pad-menu-panel")) await tap("pad-menu"); };
const runs = async (/** @type {number[]} */ ...ns) => { for (const n of ns) await tap((n ? `run-${n}` : "key-dot")); };
let shots = 0;
const shot = async (/** @type {string} */ n) => { if (process.env.SLIPS_SHOTS) await page.screenshot({ path: join(process.env.SLIPS_SHOTS, `${String(++shots).padStart(2, "0")}-${n.replace(/\W+/g, "-")}.png`) }); };
/** The book as the board has it: the score, the overs, both batters and who is on strike, the bowler, the over. A moment's flash is not the book. */
const book = async () => { await page.waitForFunction(() => !document.querySelector('[data-testid="board-flash"]'), null, { timeout: 8000 }).catch(() => {});
  return (await tid("pad-board").innerText()).replace(/\s+/g, " ").trim(); };

/** The way back: on the screen now, nothing over it, 44px, and saying what it takes back. */
async function wayBack(/** @type {string} */ slip, /** @type {string} */ id, /** @type {RegExp} */ says) {
  await shot(slip);
  const at = await tid(id).first().evaluate((el) => {
    const r = el.getBoundingClientRect(), on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { seen: r.top >= 0 && r.bottom <= window.innerHeight && el.contains(on), h: r.height, off: el.matches(":disabled"), says: /** @type {HTMLElement} */ (el).innerText.replace(/\s+/g, " ") };
  }, undefined, { timeout: 4000 }).catch(() => null);
  ok(`${slip}: the way back is on the screen in front of him`, at?.seen && !at.off && at.h >= 43.5, JSON.stringify(at));
  ok(`${slip}: ...and says what it takes back`, says.test(at?.says ?? ""), at?.says);
}
/** One slip, put right in one tap: `make` it, look, take it back, and the book is as it was. */
async function slip(/** @type {string} */ name, /** @type {string} */ id, /** @type {RegExp} */ says, /** @type {() => Promise<unknown>} */ make) {
  const before = await book();
  await make();
  await wayBack(name, id, says);
  await tap(id);
  const after = await book();
  ok(`${name}: ...one tap, and the book is as it was`, after === before, `${before}  →  ${after}`);
}

try {
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle" });
  if (!(await page.locator("#login-email").count())) await words(/Get Started|Log In/);
  await words(/Head Coach/); await words(/^Sign In$/);
  await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 10000 });
  await words(/Practice match/);
  await tid("start-practice").waitFor({ timeout: 15000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await tap("start-practice"); await tap("practice-overs-custom"); await tid("practice-overs-input").fill("2");
  for (const i of [0, 1]) { await tid(`practice-school-${i}`).fill(i ? "Kearsney" : "Hilton"); await tid(`practice-division-${i}`).selectOption("U15"); await tap(`practice-class-${i}-A`); }
  await tap("practice-next");
  for (const [i, side] of ["Alpha", "Bravo"].entries()) {
    await tid(`practice-paste-${i}`).fill(Array.from({ length: 11 }, (_, n) => `${n + 1}. ${side} ${String.fromCharCode(65 + n)}`).join("\n"));
    await tap(`practice-add-${i}`);
  }
  await tap("practice-next");
  await page.locator("button[role=radio]", { hasText: "Hilton U15A" }).first().tap(); await page.locator("button[role=radio]", { hasText: /^Bat$/ }).first().tap();
  await tap("toss-confirm");
  await words("Alpha A"); await words("Alpha B"); await tap("openers-next"); await words("Bravo A"); await tap("setup-start");
  await tid("pad-board").waitFor({ timeout: 8000 });
  if (!(await has("basic-pad"))) await menu("pad-basic-scoring");
  ok("the pad is open on Basic Scoring", await has("basic-pad"));

  group("The toss confirmed wrong, in a practice match");
  const batsNow = async () => /Kearsney/.test(await tid("pad-board").innerText()) ? "Kearsney" : "Hilton";
  const again = async (/** @type {string} */ side, /** @type {string} */ o, /** @type {string} */ b) => {
    await page.locator('[data-testid="toss-sheet"] button[role=radio]', { hasText: side }).first().tap(); await tap("toss-confirm");
    await sheet(`${o} A`); await sheet(`${o} B`); await sheet(`${b} A`);
    if (await has("bowler-confirm")) await tap("bowler-confirm");
  };
  await tap("pad-menu");
  ok("the pad names it, before a ball", /Undo: the toss/.test(await tid("opening-back").first().innerText().catch(() => "")));
  await tap("opening-back"); await tap("opening-back-confirm");
  ok("the toss again, his answer in it", await tid("toss-won-home").getAttribute("aria-checked") === "true" && await tid("toss-decision-bat").getAttribute("aria-checked") === "true");
  await again("Kearsney", "Bravo", "Alpha");
  ok("the other side in, with its own boys", /Bravo A/.test(await book()), await book());
  for (const w of [/Undo Alpha A to bowl/, /Undo Bravo B in/, /Undo Bravo A in/]) { ok(`the pad's own Undo: ${w.source}`, w.test((await tid("key-undo").first().getAttribute("aria-label") ?? "").replace(":", "")), await tid("key-undo").first().getAttribute("aria-label")); await tap("key-undo"); }
  ok("...then the toss", /the toss/.test(await tid("key-undo").first().getAttribute("aria-label") ?? ""));
  await tap("key-undo"); await tap("opening-back-confirm");
  await again("Hilton", "Alpha", "Bravo");
  ok("and back as it was", /Alpha A/.test(await book()) && await batsNow() === "Hilton", await book());

  group("Basic Scoring");
  await runs(1);
  await slip("a four for a one", "key-undo", /Undo 4 to Alpha B/, () => runs(4));
  await slip("a wide for a no-ball", "key-undo", /Undo wide/, async () => { await tap("key-wide"); await tap("extra-run-0"); });
  await slip("play stopped by mistake", "sheet-undo", /Undo: play stopped/, async () => { await menu("pad-play-stopped"); await sheet(/^Rain/); await sheet(/^Stop play/); });
  ok("...and the keys are on again", await tid("run-1").isEnabled());
  await slip("the wrong bowler suspended", "sheet-undo", /Undo: the umpires suspending Bravo A/, async () => { await menu("pad-suspend"); await sheet(/A deliberate non-landing/); await sheet(/^Record|Suspend/); });
  await slip("short running that wasn't", "key-undo", /Undo the ball and 5 penalty runs/, async () => { await menu("pad-short-run"); await sheet(/Alpha A/); await sheet(/Record|Award/); });
  await slip("a wicket that wasn't", "sheet-undo", /Undo: wicket, Alpha B bowled/, async () => { await tap("key-wicket"); await tap("wicket-mode-bowled"); await tap("wicket-confirm"); });
  await tap("key-wicket"); await tap("wicket-mode-bowled"); await tap("wicket-confirm");
  await sheet("Alpha D"); await wayBack("the wrong boy sent in", "key-undo", /Undo Alpha D in/);
  await tap("key-undo"); await tap("scoring-blocked-fix"); await sheet("Alpha C");
  ok("the wrong boy sent in: ...and the right one is, from the button that asks for him", /on strike: Alpha C/.test(await book()), await book());
  // A two he sees was a one, three balls on: each Undo names its ball until it is his.
  const three = await book();
  await runs(2, 0, 0);
  for (const says of [/dot ball to Alpha C/, /dot ball to Alpha C/, /2 to Alpha C/]) { await wayBack("a run wrong three balls back", "key-undo", says); await tap("key-undo"); }
  ok("a run wrong three balls back: ...three taps, and the book is as it was", (await book()) === three, await book());
  await runs(0, 0, 0);
  await slip("the dot that ended the over", "sheet-undo", /Undo: dot ball to Alpha C/, () => runs(0));
  await runs(0); await sheet("Bravo B"); await wayBack("the wrong bowler", "key-undo", /Undo Bravo B to bowl/);
  await tap("key-undo"); await tap("scoring-blocked-fix"); await sheet("Bravo C");
  ok("the wrong bowler: ...and the right one has the ball", /Bravo C 0\/0/.test(await book()), await book());

  group("The shot, the place and the runs on one screen");
  await menu("pad-basic-scoring");
  await tap("shot-drive"); await wayBack("the wrong shot", "key-undo", /Undo[: ]+start this ball again, Drive|Undo\s+Drive/); await tap("key-undo");
  ok("the wrong shot: ...and nothing is chosen", await tid("one-pad").getAttribute("data-ball") === "new");
  await slip("the wrong runs, runs only", "key-undo", /Undo 3 to Alpha A/, async () => { await runs(3); });

  group("Full capture");
  await menu("pad-pro-mode");
  await tid("pad-approach").locator("button").first().tap();
  await wayBack("full capture, before the ball", "key-undo", /Undo:? Bravo C to bowl/);
  const field = async () => { const box = await page.locator(".pro-score-grid svg").evaluateAll((all) => { const r = all.map((s) => s.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height)[0]; return { x: r.left + r.width * 0.35, y: r.top + r.height * 0.4, in: r.top >= 0 && r.top < window.innerHeight }; });
    ok("...and the field it asks for next is there too", box.in, JSON.stringify(box)); await page.touchscreen.tap(box.x, box.y); await page.waitForTimeout(500); };
  await slip("the wrong runs", "key-undo", /Undo:? 3 to Alpha A/, async () => { await field(); await tap("run-3"); });
  await slip("the wrong boy, from Bat Order", "key-undo", /Undo:? Alpha E in/, async () => { await tap("pad-more"); await words(/Bat Order/); await sheet("Alpha E"); });

  group("The chase");
  await menu("pad-pro-mode"); if (!(await has("basic-pad"))) await menu("pad-basic-scoring");
  await runs(0, 0, 0, 0, 0, 0);
  ok("the innings is over: the review", await has("innings-review"));
  await tap("review-confirm"); await words(/Start 2nd Innings/);
  await sheet("Bravo C"); await wayBack("the wrong opener", "sheet-undo", /Wrong batter\? Undo: Bravo C in/); await tap("sheet-undo");
  ok("the wrong opener: ...and he is asked again, on the same sheet", (await tid("openers-hint").count()) > 0 && !/Bravo C/.test(await book()), await book());
  await sheet("Bravo A"); await sheet("Bravo D"); await wayBack("the other opener", "sheet-undo", /Undo: Bravo D in/); await tap("sheet-undo"); await sheet("Bravo B");
  await tap("faces-first-swap"); await tap("faces-first-swap");
  await sheet("Alpha A");
  ok("the chase opens with the right two", /on strike: Bravo A .*Bravo B/.test(await book()), await book());
  ok("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  fail++; console.log("  ✗ the walk threw:", String(e).slice(0, 500)); await shot("threw");
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${"─".repeat(52)}\nSLIPS BROWSER WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
