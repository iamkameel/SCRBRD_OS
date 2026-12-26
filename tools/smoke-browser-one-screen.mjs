#!/usr/bin/env node
/**
 * THE PAD ON ONE SCREEN (Kameel, 26 Dec 2026): "I don't want to have to scroll
 * at any point … all the things between the shots played, shot placement, and
 * then runs, all in one easy to manage space."
 *
 * In each way of scoring (Full, Basic Scoring, full capture), on a phone held
 * upright at 412x682, 390x664, 375x600 and 360x640 (a browser's bars showing),
 * and with the person's letters at 130% on the first two: the page is no
 * taller than the screen, every key is whole, on it, and under nothing. Then a
 * whole over is scored by touch with a shot, a place and the runs, each ball
 * moving nothing under the thumb, and undone by the one Undo. At 320 wide the
 * shots may scroll and the runs, wicket, extras, Dot and Undo stay put.
 *
 *   node tools/run-smoke-api.mjs --browser browser-one-screen
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { refuseUnlessLocal } from "./db-url.mjs";
import { stage } from "./walk-demonstration.mjs";
import { textAt } from "./walk-text.mjs";

refuseUnlessLocal("smoke-browser-one-screen");
const SHOTS = process.env.ONE_SCREEN_SHOTS || null;
let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 500)}` : ""); } };
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const st = await stage("one-screen", 5461, 8961);
const SIZES = [[412, 682, 1], [390, 664, 1], [375, 600, 1], [360, 640, 1], [412, 682, 1.3], [390, 664, 1.3]];

/** What a thumb could reach now: the page against the screen, and every key of the pad not whole, too small, or under something. */
const reach = (/** @type {any} */ page) => page.evaluate(() => {
  const pad = document.querySelector('[data-testid="one-pad"],[data-testid="basic-pad"]');
  const keys = [...(pad?.querySelectorAll("button") ?? []), ...document.querySelectorAll('[data-testid="pad-tabs"] button,[data-testid="pad-titlebar"] button')];
  const bad = [];
  for (const b of keys) {
    const r = b.getBoundingClientRect(), name = b.getAttribute("data-testid") || b.innerText;
    if (r.width < 43.9 || r.height < 43.9) bad.push(`${name} is ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
    if (pad?.contains(b) && !b.querySelector("[data-chip]") && (b.scrollWidth > b.clientWidth || b.scrollHeight > b.clientHeight + 2)) bad.push(`${name}: its words do not fit`);
    for (const [x, y] of [[r.left + 6, r.top + 6], [r.right - 6, r.bottom - 6], [r.left + r.width / 2, r.top + r.height / 2]])
      if (!b.contains(document.elementFromPoint(x, y))) { bad.push(`${name} is covered or off the screen`); break; }
  }
  const small = [...document.querySelectorAll('[data-testid="pad-titlebar"] *,.pad-score *,[data-testid="pad-main"] *')].filter((e) => e.getClientRects().length > 0 && !e.closest(".sr-only") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).length;
  return { over: document.documentElement.scrollHeight - innerHeight, side: document.documentElement.scrollWidth - innerWidth, bad, small, keys: keys.length };
});
/** Where the keys stand. */
const stand = (/** @type {any} */ page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="one-pad"] button,[data-testid="basic-pad"] button')].map((b) => { const r = b.getBoundingClientRect(); return `${b.getAttribute("data-testid")}@${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.height)}`; }).join(" "));

try {
  for (const [way, scheme] of /** @type {const} */ ([["Full", "light"], ["Basic", "light"], ["Pro", "light"], ["Full", "dark"]])) {
    console.log(`\n${way}, ${scheme}`);
    const P = await st.phone({ width: 412, height: 682, scheme, scale: SHOTS ? 2 : 1 });
    await P.toSides(way === "Basic" ? "quick" : "full"); await P.toPad();
    if (way === "Pro") { await P.tap("pad-menu"); await P.tap("pad-pro-mode"); await P.page.locator('[data-testid="pad-approach"] button').first().tap(); }
    const pad = way === "Basic" ? "basic-pad" : "one-pad";
    ok(`${way}: the pad opens`, await P.tid(pad).count() === 1);
    ok(`${way}: one undo on the screen`, await P.page.getByRole("button", { name: /undo/i }).count() === 1);
    const total = () => P.tid("board-total").innerText().then((t) => t.replace(/\s/g, ""));
    const over = () => P.tid("board-overs").innerText();
    /** A place on the field, by a finger. */
    const put = async (/** @type {number} */ x, /** @type {number} */ y) => { const b = await P.tid("wagon-capture").first().boundingBox(); if (b) await P.page.touchscreen.tap(b.x + b.width * x, b.y + b.height * y); await P.page.waitForTimeout(80); };
    let runs = 0;
    // The over: a shot, then a place, then the runs; a place first; a shot alone; runs alone; what did not travel.
    const balls = [["shot-drive", [0.25, 0.75], 4], ["shot-pull", [0.8, 0.5], 1, "place first"], ["shot-fwd_def", "area-none", 0], [null, null, 2], ["shot-cut", null, 1], ["shot-loft", [0.55, 0.95], 6]];
    const before = await stand(P.page);
    for (const [i, [shot, place, v, order]] of balls.entries()) {
      if (way !== "Basic") {
        const where = async () => { if (Array.isArray(place)) await put(place[0], place[1]); else if (place) await P.tid(String(place)).tap(); };
        if (order) await where();
        if (shot) await P.tid(String(shot)).tap();
        if (!order) await where();
        if (shot) ok(`${way} ball ${i + 1}: the shot is lit`, await P.tid(String(shot)).getAttribute("aria-pressed") === "true");
        if (place) ok(`${way} ball ${i + 1}: where it went is said`, !/Tap where/.test(await P.tid("area-prompt").innerText()), await P.tid("area-prompt").innerText());
        if (i === 0 && SHOTS) await P.page.screenshot({ path: join(SHOTS, `after-pad-${way.toLowerCase()}-mid-ball${scheme === "dark" ? "-dark" : ""}.png`) });
      }
      await P.tid(v === 0 ? "key-dot" : `run-${v}`).first().tap();
      runs += Number(v);
      await P.page.waitForTimeout(450);
      ok(`${way} ball ${i + 1}: in the book at once`, await total() === `${runs}/0`, `${await total()} not ${runs}/0`);
      if (i < 5) ok(`${way} ball ${i + 1}: nothing moved under the thumb`, await stand(P.page) === before);
      if (i === 3) {
        if (SHOTS) await P.page.screenshot({ path: join(SHOTS, `after-pad-${way.toLowerCase()}${scheme === "dark" ? "-dark" : ""}.png`) });
        for (const [w, h, text] of SIZES) {
          await P.page.setViewportSize({ width: w, height: h }); await textAt(P.page, text); await P.page.waitForTimeout(300);
          const r = await reach(P.page), at = `${way} at ${w}x${h}${text === 1 ? "" : `, letters at ${text * 100}`}`;
          ok(`${at}: nothing scrolls`, r.over <= 0 && r.side <= 0, `${r.over} down, ${r.side} across`);
          ok(`${at}: all ${r.keys} keys whole, 44 and in reach`, r.bad.length === 0 && r.keys > 12, r.bad.join(" · "));
          ok(`${at}: nothing read under 12`, r.small === 0, r.small);
          await textAt(P.page, 1);
        }
        // 320 wide: the shots may pass under them; the keys that finish a ball stay where they are.
        await P.page.setViewportSize({ width: 320, height: 568 }); await P.page.waitForTimeout(300);
        const docked = () => P.page.evaluate(() => { const r = document.querySelector('[data-testid="pad-dock"]')?.getBoundingClientRect(), t = document.querySelector('[data-testid="pad-tabs"]')?.getBoundingClientRect(); return r && t ? [Math.round(r.top), r.bottom <= t.top + 1, document.documentElement.scrollWidth <= innerWidth] : null; });
        const top = await docked(); await P.page.evaluate(() => scrollTo(0, 9999)); await P.page.waitForTimeout(150);
        const foot = await docked();
        ok(`${way} at 320: the runs, the wicket, the extras, Dot and Undo stay put`, top && foot && Math.abs(Number(top[0]) - Number(foot[0])) <= 4 && top[1] && top[2] && foot[1], JSON.stringify([top, foot]));
        await P.page.evaluate(() => scrollTo(0, 0)); await P.page.setViewportSize({ width: 412, height: 682 }); await P.page.waitForTimeout(300);
        if (way === "Pro") {
          await P.tap("pad-more");
          ok("Pro: the drawer holds what the ordinary ball does not need", /Chg Bowler[\s\S]*Penalty[\s\S]*Bat Order/.test(await P.page.locator('[role="dialog"]').innerText()));
          await P.page.keyboard.press("Escape"); await P.page.waitForTimeout(250);
        }
      }
    }
    ok(`${way}: the over is up`, await over() === "1.0", await over());
    // The over's end asks the next bowler; the ball just scored is taken back there, by name.
    await P.tid("sheet-undo").first().tap(); await P.page.waitForTimeout(600);
    ok(`${way}: undone, by name`, await total() === `${runs - 6}/0`, await total());
    if (way === "Full" && scheme === "light") {
      await P.tap("pad-menu");
      ok("the state and the sound are in the title bar", await P.page.locator('[data-testid="pad-titlebar"] [data-testid="pad-state"]').count() === 1 && await P.page.locator('[data-testid="pad-titlebar"] [data-testid="pad-sound"]').count() === 1);
      await P.tap("pad-menu");
    }
    await P.ctx.close();
  }
} catch (e) { ok("the walk ran to its end", false, e instanceof Error ? e.message : e); }
ok("no page threw", st.errors.length === 0, st.errors.join(" | "));
await st.close();
console.log(`\nONE SCREEN: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
