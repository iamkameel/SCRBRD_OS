#!/usr/bin/env node
/**
 * SWIPES ON THE PAD (Kameel, 27 Dec 2026: "how we can use our swiping
 * mechanisms left, right, up, down"), with a real finger's touches
 * (CDP Input.dispatchTouchEvent), at 412x682 and 360x600:
 *
 *   A  right goes back a step, left goes on without choosing, and what was
 *      chosen stays; none of them records a ball, wherever it starts, a run
 *      key and the wicket among them; one from the screen's side is the
 *      phone's own Back, and does nothing here;
 *   B  on the field, press, draw and lift: the place is named as the finger
 *      moves, and a lift on the pitch chooses nothing;
 *   C  THE TRAP: a tap straight after every kind of swipe records once, never
 *      none and never twice; a double tap after one is still one ball;
 *   D  the keys do what the swipes do, for a keyboard;
 *   E  nought and dot: 0 is a ring with 0 in the over, Dot the dot.
 *
 *   node tools/run-smoke-api.mjs --browser browser-pad-swipes
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { refuseUnlessLocal } from "./db-url.mjs";
import { stage } from "./walk-demonstration.mjs";

refuseUnlessLocal("smoke-browser-pad-swipes");
const SHOTS = process.env.PAD_SWIPES_SHOTS || null;
let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, d = /** @type {any} */ ("")) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${JSON.stringify(d).slice(0, 400)}` : ""); } };
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const st = await stage("pad-swipes", 5462, 8962);

try {
  for (const [w, h, scheme] of /** @type {const} */ ([[412, 682, "light"], [360, 600, "dark"]])) {
    const at = `${w}x${h}`;
    console.log(`\n${at}, ${scheme}`);
    const P = await st.phone({ width: w, height: h, scheme, scale: SHOTS ? 2 : 1 });
    const { page, tid } = P;
    await P.toSides("full"); await P.toPad();
    const cdp = await page.context().newCDPSession(page);
    const send = (/** @type {string} */ type, x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type: /** @type {any} */ (type), touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const spot = async (/** @type {string} */ id, fx = 0.5, fy = 0.5) => { const b = await tid(id).first().boundingBox(); if (!b) throw new Error(`no ${id}`); return /** @type {const} */ ([b.x + b.width * fx, b.y + b.height * fy]); };
    /** A finger down, across and up. It does not wait after: what follows is a tap straight after it. */
    const drag = async (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2, hold = /** @type {null | (() => Promise<void>)} */ (null)) => {
      await send("touchStart", x1, y1);
      for (let i = 1; i <= 6; i++) { await send("touchMove", x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6); await page.waitForTimeout(16); }
      if (hold) await hold();
      await send("touchEnd");
    };
    const tapAt = async (/** @type {readonly [number, number]} */ [x, y]) => { await send("touchStart", x, y); await page.waitForTimeout(30); await send("touchEnd"); };
    const rest = () => page.waitForTimeout(450);
    const tap = async (/** @type {string} */ id) => { await tapAt(await spot(id)); await rest(); };
    const step = () => tid("one-pad").getAttribute("data-step");
    const total = () => tid("board-total").innerText().then((t) => t.replace(/\s/g, ""));
    const balls = () => page.locator('[data-testid="board-over"] [data-chip]').allInnerTexts();
    const mid = h * 0.5, L = 70, R = w - 70;
    const back = () => drag(L, mid, L + 190, mid + 6), on = () => drag(R, mid, R - 190, mid + 6);
    let book = 0, bowled = /** @type {string[]} */ ([]);
    const as = async (/** @type {string} */ n, /** @type {number} */ runs, /** @type {string} */ chip) => { book += runs; bowled = [...bowled, chip]; const b = await balls();
      ok(`${at}: ${n}: one ball, once`, await total() === `${book}/0` && b.join() === bowled.join() && await tid("held-tap").count() === 0, [await total(), book, b, bowled]); };

    // ── A ──
    await on(); await rest(); ok(`${at}: left goes on without choosing`, await step() === "2" && await tid("one-pad").getAttribute("data-ball") === "new", await step());
    await on(); await rest(); ok(`${at}: ...and on to the runs`, await step() === "3", await step());
    await on(); await rest(); ok(`${at}: ...and no further`, await step() === "3" && await total() === "0/0");
    for (const k of ["run-4", "run-1", "key-wicket", "run-0"]) { const [x, y] = await spot(k); await drag(x, y, x + (x > w / 2 ? -150 : 150), y + 4); await rest(); if (await step() !== "3") await tap("step-3"); }
    ok(`${at}: a swipe that starts on a run or the wicket records nothing`, await total() === "0/0" && (await balls()).length === 0 && await page.locator('[role="dialog"]').count() === 0, [await total(), await balls()]);
    await back(); await rest(); ok(`${at}: right goes back a step`, await step() === "2", await step());
    await back(); await rest(); await back(); await rest(); ok(`${at}: ...to the shot, and no further`, await step() === "1" && await tid("pad-board").count() === 1, await step());
    await tap("shot-drive"); await back(); await rest();
    ok(`${at}: what was chosen stays when he goes back`, await step() === "1" && await tid("shot-drive").getAttribute("aria-pressed") === "true" && await total() === "0/0");
    await on(); await rest(); await drag(8, mid, 210, mid); await rest(); ok(`${at}: from the screen's side is the phone's own Back: nothing here`, await step() === "2", await step());
    await drag(L, mid - 40, L + 20, mid - 38); await rest(); ok(`${at}: a nudge is no swipe`, await step() === "2", await step());

    // ── B ──
    const [cx, cy] = await spot("wagon-capture"), box = await tid("wagon-field").boundingBox(), r = (box?.width ?? 0) * 0.41;
    const prompt = () => tid("area-prompt").innerText();
    ok(`${at}: the line asks if he hit it clean`, /^Hit it clean\? Draw or tap where it went$/.test(await prompt()), await prompt());
    let named = "";
    await drag(cx, cy, cx - r * 0.55, cy + r * 0.7, async () => { named = await prompt(); if (SHOTS) await page.screenshot({ path: join(SHOTS, `draw-${w}-${scheme}.png`) }); });
    ok(`${at}: the place is named while he draws: "${named}"`, /cover|mid-off|long off/i.test(named), named);
    await tapAt(await spot("run-1").catch(() => [cx, cy])); await rest();   // too soon to be meant: the field's own second touch (400 ms)
    ok(`${at}: a lift brings the runs, and its place is on the tab`, await step() === "3" && named.startsWith((await tid("step-2").innerText()).trim()) && await total() === "0/0", [await step(), await tid("step-2").innerText(), await total()]);
    await back(); await rest();
    let none = "";
    await drag(cx + r * 0.6, cy, cx, cy, async () => { none = await prompt(); }); await rest();
    ok(`${at}: brought back to the pitch it says so, and chooses nothing new`, none === "Lift here to choose nothing" && await step() === "2" && (await tid("step-2").innerText()).trim() === "Field", [none, await step()]);

    // ── C ──
    await tap("step-3"); const one = await spot("run-1"), four = await spot("run-4"), dot = await spot("key-dot"), nought = await spot("run-0");
    await tap("run-1"); await as("a tap", 1, "1");
    await on(); await rest(); await on(); await tapAt(four); await rest(); await as("a tap straight after a swipe left", 4, "4");
    await tap("step-3"); await drag(L, mid, L + 40, mid + 3); await tapAt(one); await rest(); await as("...after a swipe too short to count", 1, "1");
    await tap("step-3"); await drag(w / 2, mid, w / 2 + 4, mid - 90); await tapAt(nought); await rest(); await as("...after one up the pad", 0, "0");
    await tap("step-2"); await back(); await tapAt(dot); await rest(); await as("...after a swipe right, on the Dot", 0, "·");
    const cut = tid("shot-cut");
    await on(); await rest(); await back(); await tapAt(await (async () => { const b = await cut.boundingBox(); return /** @type {const} */ ([(b?.x ?? 0) + 30, (b?.y ?? 0) + 20]); })()); await rest();
    ok(`${at}: a tap on a shot straight after a swipe chooses it, once`, await step() === "2" && (await tid("step-1").innerText()).trim() === "Cut", [await step(), await tid("step-1").innerText()]);
    const [fx, fy] = await spot("wagon-capture"); await drag(fx, fy, fx + r * 0.8, fy + r * 0.2); await page.waitForTimeout(420); await tapAt(one); await rest();
    await page.waitForTimeout(300);
    book += 1;
    ok(`${at}: a run straight after a drawn shot is one ball, and the over is up`, await total() === `${book}/0` && await tid("board-overs").innerText() === "1.0", [await total(), await tid("board-overs").innerText()]);
    ok(`${at}: between overs the row says what it cost`, /^Last over 7 runs$/.test((await tid("board-over-last").innerText().catch(() => "")).trim()), await tid("board-over").innerText());
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `over-${w}-${scheme}.png`) });
    await page.locator('[role="dialog"]').waitFor({ timeout: 4000 }); await rest();
    if (await tid("bowler-likely").count()) await tid("bowler-choice").and(page.locator("[data-likely]")).tap(); else await tid("bowler-choice").and(page.locator(":not([disabled])")).nth(1).tap();
    await page.locator('[role="dialog"]').waitFor({ state: "detached", timeout: 4000 }); await rest();
    bowled = [];
    ok(`${at}: six empty places for the next over`, await page.locator('[data-testid="board-over"] [data-to-come]').count() === 6 && (await balls()).length === 0);
    await on(); await rest(); await on(); await tapAt(one); await tapAt(one); await rest();
    ok(`${at}: a double tap straight after a swipe is one ball, and it is asked about`, await total() === `${book + 1}/0` && await tid("held-tap").count() + Number((await balls()).length === 1) >= 1, [await total(), await balls()]);

    // ── D ──
    await page.waitForTimeout(6200);
    const was = await total();
    await tid("step-1").focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(200); ok(`${at}: a keyboard goes to any step`, await step() === "1");
    await tid("shot-pull").focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(200);
    await tid("met-inside_edge").focus(); await page.keyboard.press("Space"); await page.waitForTimeout(200);
    ok(`${at}: ...presses every key of the field step`, await tid("met-inside_edge").getAttribute("aria-pressed") === "true" && /^Off the inside edge: draw or tap where it went$/.test(await prompt()), await prompt());
    await tid("area-none").focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(200);
    await tid("run-0").focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    ok(`${at}: ...and scores: hit, and no run, is a 0`, await total() === was && (await balls()).at(-1) === "0", [await total(), await balls()]);
    await P.ctx.close();
  }
} catch (e) { ok("the walk ran to its end", false, e instanceof Error ? e.stack : e); }
ok("no page threw", st.errors.length === 0, st.errors.join(" | "));
await st.close();
console.log(`\nPAD SWIPES: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
