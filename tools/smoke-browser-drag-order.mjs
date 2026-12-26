#!/usr/bin/env node
/**
 * A SIDE PUT IN ORDER BY HOLDING AND DRAGGING (Kameel, 26 Dec 2026): "I like to
 * be able to hold on a player and be able to select and drag and move them."
 *
 * On a phone 412x682, with a finger (the browser's own touch events, not a
 * mouse): the eleven are on the screen together, a player to a line; a swipe
 * scrolls and moves nobody; a hold lifts him, the others make room, and he
 * stays where he is let go; his handle lifts him at once; into and out of the
 * eleven, twelfth man and the bench; near the edge the list scrolls; let go
 * away from the list, or Escape, and nothing has changed. The same moves by a
 * tap and by the keyboard. Then the set-up's other screens: nothing covers
 * anything, and the four steps are on one line.
 *
 *   node tools/run-smoke-api.mjs --browser browser-drag-order
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { refuseUnlessLocal } from "./db-url.mjs";
import { stage } from "./walk-demonstration.mjs";

refuseUnlessLocal("smoke-browser-drag-order");
const SHOTS = process.env.DRAG_ORDER_SHOTS || null;
let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, d = /** @type {any} */ ("")) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 500)}` : ""); } };
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const st = await stage("drag-order", 5462, 8962);
try {
  const P = await st.phone({ width: 412, height: 682, scale: SHOTS ? 2 : 1 });
  const { page, tid } = P;
  const shot = async (/** @type {string} */ n) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${n}.png`) }); };
  /** Is anything of the screen's own words under the way back, and are the four steps on one line? */
  const tidy = () => page.evaluate(() => {
    const key = document.querySelector('[data-testid="exit-scorer"],[data-testid="demo-back"]'), k = key?.getBoundingClientRect(), bar = key?.closest("header");
    const steps = [...document.querySelectorAll('[data-testid^="setup-step-"]')].map((e) => Math.round(e.getBoundingClientRect().top));
    const under = k ? [...document.querySelectorAll("h1,h2,h3,p,button,div")].filter((e) => !bar?.contains(e) && !e.contains(/** @type {Node} */ (bar)) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()))
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.bottom > k.top && r.top < k.bottom && r.right > k.left && r.left < k.right; }).map((e) => e.textContent) : ["no way back"];
    return { bar: !!bar, under, line: new Set(steps).size === 1 && steps.length === 4, side: document.documentElement.scrollWidth - innerWidth };
  });
  const clean = async (/** @type {string} */ name) => { await page.evaluate(() => scrollTo(0, 0)); const t = await tidy(); ok(`${name}: the way back is in a bar and covers nothing; the steps are on one line`, t.bar && t.under.length === 0 && t.line && t.side <= 0, t); };
  await clean("the start");
  await shot("after-setup-1");
  await P.toSides("full");
  await page.waitForTimeout(300);
  await clean("the sides");
  ok("the sides: only the step's own things", !/Start practice match|Practice matches|CRICKET MATCH CENTRE/i.test(await page.innerText("body")));

  const list = tid("practice-squad-0"), rows = list.locator('[data-testid="practice-squad-row"]');
  const order = () => rows.evaluateAll((els) => els.map((e) => `${e.getAttribute("data-place")} ${e.querySelector("button")?.firstChild?.textContent}`));
  const box = async (/** @type {number} */ i) => { const b = await rows.nth(i).boundingBox(); if (!b) throw new Error(`no row ${i}`); return b; };
  const cdp = await page.context().newCDPSession(page);
  const touch = (/** @type {string} */ type, x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type: /** @type {any} */ (type), touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x, y }] });
  /** From one point to another, as a finger goes. */
  const slide = async (/** @type {number[]} */ a, /** @type {number[]} */ b, n = 8) => { for (let i = 1; i <= n; i++) { await touch("touchMove", a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n); await page.waitForTimeout(18); } };
  const first = await order();
  ok("fifteen names: the eleven, the twelfth man and the bench", first.length === 15 && first[10].startsWith("11 ") && first[11].startsWith("12th ") && first[12].startsWith("– "), first);

  // Eleven together, one line each.
  const b0 = await box(0);
  await page.evaluate((y) => scrollTo(0, y), Math.max(0, b0.y - 110));
  await page.waitForTimeout(200);
  const [top, foot] = [await box(0), await box(10)];
  ok("the eleven are on the screen together", top.y >= 52 && foot.y + foot.height <= 682, [top.y, foot.y + foot.height]);
  ok("a player is one line, 44 to the finger", (await rows.evaluateAll((els) => els.slice(0, 11).every((e) => { const h = e.getBoundingClientRect().height; return h >= 43.9 && h <= 50; }))));
  ok("no arrows, no 12th, no bin on the rows", await list.locator("button").count() === 15);
  await shot("after-sides");

  // A swipe scrolls, and moves nobody.
  const y0 = await page.evaluate(() => scrollY), r5 = await box(5);
  await touch("touchStart", 120, r5.y + 20); await slide([120, r5.y + 20], [120, r5.y - 160], 6); await touch("touchEnd"); await page.waitForTimeout(500);
  ok("a swipe scrolls the page", await page.evaluate(() => scrollY) > y0 + 60, [y0, await page.evaluate(() => scrollY)]);
  ok("...and moves nobody", JSON.stringify(await order()) === JSON.stringify(first) && await tid("move-sheet").count() === 0);
  await page.evaluate((y) => scrollTo(0, y), y0); await page.waitForTimeout(200);

  // A hold, then a drag: number 2 to number 6.
  let from = await box(1), to = await box(5);
  await touch("touchStart", 140, from.y + 22); await page.waitForTimeout(420);
  ok("held, he lifts", await page.locator(".drag-lifted").count() === 1);
  await slide([140, from.y + 22], [140, to.y + 26]); await page.waitForTimeout(220);
  const room = await rows.evaluateAll((els) => els.map((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).f)));
  ok("the others make room", room.slice(2, 6).every((v) => v < -40) && room[0] === 0 && room[6] === 0 && room[1] > 150, room);
  const reads = await rows.evaluateAll((els) => els.slice(0, 8).map((e) => e.firstElementChild?.textContent));
  ok("the numbers read as the order will be if he is let go now", reads.join() === "1,6,2,3,4,5,7,8", reads);
  await shot("after-drag-half-way");
  await touch("touchEnd"); await page.waitForTimeout(250);
  const names = (/** @type {string[]} */ l) => l.map((x) => x.replace(/^\S+ /, "")), was = names(first);
  let now = await order();
  ok("let go, he stays: 2 is number 6", JSON.stringify(names(now).slice(0, 7)) === JSON.stringify([was[0], was[2], was[3], was[4], was[5], was[1], was[6]]) && now[5].startsWith("6 "), now);
  ok("...and the tap that ends it opens nothing", await tid("move-sheet").count() === 0);

  // By the handle, at once; away from the list, nothing.
  const handle = async (/** @type {number} */ i) => { const h = await rows.nth(i).locator('[data-testid="practice-squad-handle"]').boundingBox(); if (!h) throw new Error("no handle"); return [h.x + h.width / 2, h.y + h.height / 2]; };
  let h = await handle(0); to = await box(2);
  await touch("touchStart", h[0], h[1]); await slide(h, [h[0], to.y + 28]); await touch("touchEnd"); await page.waitForTimeout(250);
  now = await order();
  ok("by his handle, with no hold: 1 is number 3", names(now)[2] === was[0], now);
  h = await handle(3);
  await touch("touchStart", h[0], h[1]); await slide(h, [h[0], h[1] + 80]); await page.keyboard.press("Escape"); await touch("touchEnd"); await page.waitForTimeout(250);
  ok("Escape half way: nothing changed", JSON.stringify(await order()) === JSON.stringify(now));
  h = await handle(3);
  await touch("touchStart", h[0], h[1]); await slide(h, [h[0], h[1] + 80]); await touch("touchCancel"); await page.waitForTimeout(250);
  ok("the touch lost half way: nothing changed", JSON.stringify(await order()) === JSON.stringify(now));
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200);
  h = await handle(0);
  await touch("touchStart", h[0], h[1]); await slide(h, [h[0], 4], 10); await touch("touchEnd"); await page.waitForTimeout(250);
  ok("let go away from the list: nothing changed", JSON.stringify(await order()) === JSON.stringify(now), await order());

  // Near the foot the list scrolls: number 1 carried to the bench.
  h = await handle(0);
  await touch("touchStart", h[0], h[1]); await slide(h, [h[0], 660], 8);
  const s0 = await page.evaluate(() => scrollY);
  await page.waitForTimeout(700);
  const s1 = await page.evaluate(() => scrollY);
  ok("near the edge the list scrolls under him", s1 > s0 + 40, [s0, s1]);
  const bench = await box(13);
  await slide([h[0], 660], [h[0], Math.min(620, bench.y + 24)], 6); await page.waitForTimeout(120);
  await touch("touchEnd"); await page.waitForTimeout(300);
  const benched = await order();
  ok("from the eleven to the bench, and the first of the bench comes in", benched.length === 15 && benched.findIndex((x) => x.endsWith(names(now)[0])) >= 12 && benched[10] === `11 ${names(now)[12]}`, benched);

  // Onto twelfth man, by a hold.
  await page.evaluate(() => scrollTo(0, 260)); await page.waitForTimeout(200);
  const tenth = names(benched)[9], drinks = names(benched)[11];
  from = await box(9); to = await box(11);
  await touch("touchStart", 140, from.y + 22); await page.waitForTimeout(420); await slide([140, from.y + 22], [140, to.y + 22]); await touch("touchEnd"); await page.waitForTimeout(300);
  now = await order();
  ok("dragged to twelfth man: the old one takes his place in the order", now[11] === `12th ${tenth}` && now[9] === `10 ${drinks}`, now);

  // The other way: a tap, and the keyboard.
  await rows.nth(11).tap(); await page.waitForTimeout(600);   // a sheet ignores a tap that lands as it opens (tapGuard.js)
  ok("a tap opens his sheet", (await tid("move-place").innerText()).startsWith("Twelfth man"));
  await tid("move-to-1").tap(); await page.waitForTimeout(200);
  ok("...to number 1", (await order())[0] === `1 ${tenth}` && (await tid("move-place").innerText()).startsWith("Number 1"), await order());
  await tid("move-down").tap(); await page.waitForTimeout(150);
  ok("...and down one, the sheet still his", (await order())[1] === `2 ${tenth}`);
  await shot("after-move-sheet");
  await page.keyboard.press("Escape"); await page.waitForTimeout(250);
  await rows.nth(0).locator("button").focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(250);
  const gone = names(await order())[0];
  await tid("move-out").focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(250);
  ok("by the keyboard: taken out", !names(await order()).includes(gone) && (await order()).length === 14, await order());
  const xi = (await order()).slice(0, 11).map((x) => x.replace(/^\S+ /, ""));

  // On to the pad: the order he made is the order that bats.
  await P.tap("demo-next"); await clean("the toss");
  ok("the toss: only the step's own things", !/Start practice match/.test(await page.innerText("body")));
  await P.word(/^\s*South Africa/); await page.locator("button[role=radio]", { hasText: /^Bat$/ }).click(); await P.tap("toss-confirm");
  await clean("the openers");
  ok("the openers are offered in the order he made", JSON.stringify(await tid("setup-batter").evaluateAll((els) => els.map((e) => e.lastChild?.textContent))) === JSON.stringify(xi));
  await P.ctx.close();
} catch (e) { ok("the walk ran to its end", false, e instanceof Error ? e.message : e); }
ok("no page threw", st.errors.length === 0, st.errors.join(" | "));
await st.close();
console.log(`\nDRAG ORDER: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
