#!/usr/bin/env node
/**
 * THE PAD'S THREE STEPS (Kameel, 26 Dec 2026): "after I click on the shot, then
 * that section moves on to the next tab, and then I choose where I place the
 * ball … and then the scoring pad comes up, and then I score the runs." And
 * nothing scrolls.
 *
 * In each way of scoring (Full, full capture, and Basic Scoring, which is the
 * runs alone), on a phone, by a finger:
 *
 *   A  on every step, at 412x682, 390x664, 375x600 and 360x640, and with the
 *      person's letters at 130% on the first two: the page is no longer than
 *      the screen, and every key is whole, 44, on it and under nothing. At 320
 *      wide the space scrolls in itself, its everyday shots in view, and the
 *      foot covers nothing;
 *   B  a whole over, three taps a ball, each step bringing the next, and on
 *      every frame of it the title bar, the foot and the tabs stand still;
 *   C  a double tap on a shot, on the field or on a run counts once;
 *   D  Undo takes back one choice at a time and names it, then the last ball;
 *   E  Escape and the phone's Back go back a step; focus goes with the step,
 *      and the step is named to a screen reader;
 *   F  the ball kept on the phone is the event the choices make: the shot, the
 *      point, the runs, and nothing said that was not chosen. (That every
 *      choice makes the same bytes as before is runs-only.test.mjs.);
 *   G  the phone's Back closes a sheet, the menu and an extra's runs as their
 *      own way out does, records nothing, and with none of them open leaves for
 *      the page he came from; "It was another ball" is its runs alone, whatever
 *      is in hand for the next; another batter facing clears the shot and the
 *      place; and a second touch within 400 ms of the field, wherever it lands,
 *      is no run, while a run 450 ms after it is one.
 *
 *   node tools/run-smoke-api.mjs --browser browser-pad-steps
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { refuseUnlessLocal } from "./db-url.mjs";
import { stage } from "./walk-demonstration.mjs";
import { textAt } from "./walk-text.mjs";

refuseUnlessLocal("smoke-browser-pad-steps");
const SHOTS = process.env.PAD_STEPS_SHOTS || null;
let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, d = /** @type {any} */ ("")) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 500)}` : ""); } };
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const st = await stage("pad-steps", 5461, 8961);
const SIZES = [[412, 682, 1], [390, 664, 1], [375, 600, 1], [360, 640, 1], [412, 682, 1.3], [390, 664, 1.3]];
const PAD = '[data-testid="one-pad"],[data-testid="basic-pad"]';

/** The page against the screen, and every key not whole, too small, or under something. */
const reach = (/** @type {any} */ page) => page.evaluate((/** @type {string} */ sel) => {
  const pad = document.querySelector(sel), bad = [];
  const keys = [...(pad?.querySelectorAll("button") ?? []), ...document.querySelectorAll('[data-testid="pad-tabs"] button,[data-testid="pad-titlebar"] button')];
  for (const b of keys) {
    const r = b.getBoundingClientRect(), name = b.getAttribute("data-testid") || b.innerText;
    if (r.width < 43.9 || r.height < 43.9) bad.push(`${name} is ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
    const word = b.querySelector(".shot-word");
    if (word) { const w = document.createRange(); w.selectNodeContents(word); const q = w.getBoundingClientRect(); if (q.left < r.left + 1 || q.right > r.right - 1) bad.push(`${name}: its word reaches the edge`); }
    else if (pad?.contains(b) && (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1)) bad.push(`${name}: its words do not fit`);
    for (const [x, y] of [[r.left + 6, r.top + 6], [r.right - 6, r.bottom - 6], [r.left + r.width / 2, r.top + r.height / 2]])
      if (!b.contains(document.elementFromPoint(x, y))) { bad.push(`${name} is covered or off the screen`); break; }
  }
  const field = document.querySelector('[data-testid="one-pad"] [data-testid="wagon-field"]')?.getBoundingClientRect(), foot = document.querySelector('[data-testid="pad-dock"]')?.getBoundingClientRect();
  if (field && foot && field.bottom > foot.top) bad.push("the field is under the foot");
  const small = [...document.querySelectorAll('[data-testid="pad-titlebar"] *,.pad-score *,[data-testid="pad-main"] *')].filter((e) => e.getClientRects().length > 0 && !e.closest(".sr-only,.pro-side") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).length;
  return { down: document.documentElement.scrollHeight - innerHeight, side: document.documentElement.scrollWidth - innerWidth, bad, small, keys: keys.length, field: field ? Math.round(field.width) : null };
}, PAD);

try {
  for (const [way, scheme] of /** @type {const} */ ([["Full", "light"], ["Pro", "dark"], ["Basic", "light"]])) {
    console.log(`\n${way}, ${scheme}`);
    const P = await st.phone({ width: 412, height: 682, scheme, scale: SHOTS ? 2 : 1 });
    const { page, tid } = P, basic = way === "Basic";
    await P.toSides(basic ? "quick" : "full"); await P.toPad();
    if (way === "Pro") { await P.tap("pad-menu"); await P.tap("pad-pro-mode"); await tid("pad-approach").tap(); }
    const at = async () => basic ? "3" : await tid("one-pad").getAttribute("data-step");
    const total = () => tid("board-total").innerText().then((t) => t.replace(/\s/g, ""));
    const names = (/** @type {string} */ id) => tid(id).getAttribute("aria-label");
    const shot = async (/** @type {string} */ n) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${n}-${way.toLowerCase()}.png`) }); };
    /** A finger, on a key or on a place in the field; twice, as fast as a finger bounces. */
    const touch = async (/** @type {string} */ id, x = 0.5, y = 0.5, times = 1) => {
      const b = await tid(id).first().boundingBox(); if (!b) throw new Error(`no ${id}`);
      for (let i = 0; i < times; i++) await page.touchscreen.tap(b.x + b.width * x + i, b.y + b.height * y);
      await page.waitForTimeout(430);   // past the moment a second tap in the same place is the first one's bounce
    };
    ok(`${way}: it opens on ${basic ? "the runs" : "the shot"}, and one Undo`, await tid(basic ? "pad-runs" : "pad-shots").count() === 1 && await page.getByRole("button", { name: /^undo/i }).count() === 1);

    // ── A ──
    const sizes = async (/** @type {string} */ step) => {
      for (const [w, h, text] of SIZES) {
        await page.setViewportSize({ width: w, height: h }); await textAt(page, text); await page.waitForTimeout(300);
        const r = await reach(page), where = `${way}, ${step}, ${w}x${h}${text === 1 ? "" : `, letters at ${text * 100}`}`;
        ok(`${where}: nothing scrolls`, r.down <= 0 && r.side <= 0, `${r.down} down, ${r.side} across`);
        ok(`${where}: all ${r.keys} keys whole, 44 and in reach`, r.bad.length === 0 && r.keys > 12, r.bad.join(" · "));
        ok(`${where}: nothing read under 12`, r.small === 0, r.small);
        if (r.field != null) ok(`${where}: a field to place a point on (${r.field} across)`, r.field >= 200);
        await textAt(page, 1);
      }
      await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(300);
      const small = await page.evaluate((/** @type {string} */ sel) => {
        const box = document.querySelector(".step-box"), foot = document.querySelector('[data-testid="pad-dock"]')?.getBoundingClientRect(), tabs = document.querySelector('[data-testid="pad-tabs"]')?.getBoundingClientRect();
        if (!box || !foot || !tabs) return null;
        const seen = () => [...box.querySelectorAll("button")].filter((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).map((b) => b.getAttribute("data-testid"));
        const first = seen(); box.scrollTop = 0; const top = seen(); box.scrollTop = box.scrollHeight; const end = seen();
        return { page: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth], under: box.getBoundingClientRect().bottom - foot.top, foot: foot.bottom <= tabs.top,
          all: new Set([...top, ...end]).size === box.querySelectorAll("button").length, day: ["shot-drive", "shot-cut", "shot-pull", "shot-flick", "shot-glance"].every((k) => first.includes(k)),
          feet: [...document.querySelectorAll(`[data-testid="pad-dock"] button`)].every((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), pad: !!document.querySelector(sel) };
      }, PAD);
      ok(`${way}, ${step}, 320 wide: the page stands, the foot covers nothing, and every key can be brought into view`, small && small.page.every((v) => v <= 0) && small.under <= 0 && small.foot && small.feet && small.all, small);
      if (step === "Shot") ok(`${way}, 320 wide: the everyday shots are the ones in view`, small?.day, small);
      await page.setViewportSize({ width: 412, height: 682 }); await page.waitForTimeout(300);
    };

    // ── B ── every frame, while a ball goes through
    const watch = () => page.evaluate(() => {
      const w = /** @type {any} */ (window); w.__seen = []; w.__on = true;
      const place = (/** @type {string} */ id) => { const b = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect(); return b ? [b.left, b.top, b.width, b.height].map((v) => v.toFixed(1)).join() : "-"; };
      const look = () => { w.__seen.push([`tabs ${place("pad-tabs")}`, `foot ${place("pad-dock")}`, `bar ${place("pad-titlebar")}`, `screen ${innerWidth}x${innerHeight} ${window.visualViewport?.scale}`, `page ${document.documentElement.scrollWidth}x${document.documentElement.scrollHeight}`]); if (w.__on) requestAnimationFrame(look); };
      look();
    });
    const seen = async () => { const all = await page.evaluate(() => { const w = /** @type {any} */ (window); w.__on = false; return w.__seen; }); return { frames: all.length, moved: all[0].map((/** @type {any} */ _, /** @type {number} */ k) => [...new Set(all.map((/** @type {any} */ f) => f[k]))]).filter((/** @type {any[]} */ v) => v.length > 1) }; };
    let runs = 0;
    for (const [i, [s, where, v]] of /** @type {[string, [number, number] | null, number][]} */ ([["drive", [0.25, 0.75], 4], ["flick", [0.8, 0.5], 1], ["fwd_def", null, 0], ["cut", [0.15, 0.4], 2], ["pull", [0.85, 0.62], 1]]).entries()) {
      await watch();
      if (!basic) {
        await touch(`shot-${s}`);
        ok(`${way} ball ${i + 1}: the shot brings the field`, await at() === "2" && await tid("wagon-field").first().isVisible() && await tid("pad-shots").count() === 0, await at());
        if (i === 0) { await seen(); await shot("step-2-field"); await sizes("Field"); await watch(); }
        if (where) await touch("wagon-capture", ...where); else await touch("area-none");
        ok(`${way} ball ${i + 1}: the place brings the runs`, await at() === "3" && await tid("pad-runs").count() === 1, await at());
        if (i === 0) { await seen(); await shot("step-3-runs"); await sizes("Runs"); await watch(); }
      }
      await touch(v === 0 ? "key-dot" : `run-${v}`); runs += v;
      ok(`${way} ball ${i + 1}: scored, and ready for the next`, await total() === `${runs}/0` && (basic || await at() === "1"), await total());
      const still = await seen();
      ok(`${way} ball ${i + 1}: the bar, the foot and the tabs stood still on all ${still.frames} frames`, still.moved.length === 0 && still.frames > 15, still.moved);
      if (i === 0) { await shot("step-1-shot"); await sizes(basic ? "Runs" : "Shot"); }
    }

    // ── C, D, E ──
    if (!basic) {
      await touch("shot-drive", 0.4, 0.4, 2);
      ok(`${way}: a double tap on a shot is one shot`, await at() === "2" && (await tid("step-1").innerText()).trim() === "Drive" && (await tid("step-2").innerText()).trim() === "Field", [await at(), await tid("step-2").innerText()]);
      ok(`${way}: focus is on the step, by its name`, (await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Field: where did it go?");
      await touch("wagon-capture", 0.24, 0.62, 2);
      const place = (await tid("step-2").innerText()).trim();
      ok(`${way}: a double tap on the field is one place, and no runs`, await at() === "3" && await total() === `${runs}/0` && place.length > 3 && place !== "Field", place);
      ok(`${way}: Undo names the place`, await names("key-undo") === `Undo: ${place}`, await names("key-undo"));
      await touch("key-undo");
      ok(`${way}: ...and takes back that alone`, await at() === "2" && (await tid("step-1").innerText()).trim() === "Drive" && await names("key-undo") === "Undo: Drive", await names("key-undo"));
      await touch("key-undo");
      ok(`${way}: ...then the shot`, await at() === "1" && await tid("one-pad").getAttribute("data-ball") === "new" && await total() === `${runs}/0`);
      ok(`${way}: ...and names the last ball next`, /^Undo: 1 to /.test(await names("key-undo") ?? ""), await names("key-undo"));
      await touch("shot-cut"); await touch("wagon-capture", 0.2, 0.4);
      await page.goBack(); await page.waitForTimeout(300);
      ok(`${way}: the phone's Back goes back a step, not out`, await at() === "2" && await tid("pad-board").count() === 1, await at());
      await page.keyboard.press("Escape"); await page.waitForTimeout(300);
      ok(`${way}: Escape too`, await at() === "1", await at());
      await touch("step-3");
      ok(`${way}: a step may be passed over`, await at() === "3");
      await touch("step-1"); await touch("shot-pull");
      ok(`${way}: the shot changed, and what was answered is not asked again`, await at() === "3" && (await tid("step-1").innerText()).trim() === "Pull");
      await touch("key-undo"); await touch("key-undo");
      await touch("step-3");
    }
    // The last ball of the over, tapped twice.
    await touch("run-6", 0.4, 0.4, 2); runs += 6;
    ok(`${way}: a double tap on a run is one ball, and the over is up`, await total() === `${runs}/0` && await tid("board-overs").innerText() === "1.0", [await total(), await tid("board-overs").innerText()]);

    // ── F ──
    const log = () => page.evaluate(async () => {
      const out = /** @type {any[]} */ ([]);
      for (const { name } of await indexedDB.databases()) {
        if (!name) continue;
        const db = await new Promise((res, rej) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
        for (const s of db.objectStoreNames) out.push(...await new Promise((res) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); }));
        db.close();
      }
      const logs = out.map((r) => r?.events).filter(Array.isArray).map((e) => e.flat().filter((/** @type {any} */ x) => x?.kind === "ball"));
      return logs.sort((a, b) => b.length - a.length)[0] ?? null;
    });
    const kept = await log();
    if (kept?.length) {
      const say = kept.map((/** @type {any} */ b) => [b.type, b.value, b.shot, b.placementSource ?? b.placementNull, b.bowlerApproach ?? null].join(" "));
      const ap = way === "Pro" ? "Over the wicket" : "";
      const want = basic ? ["run 4  not_required ", "run 1  not_required ", "run 0  not_required ", "run 2  not_required ", "run 1  not_required ", "run 6  not_required "]
        : [`run 4 drive point ${ap}`, `run 1 flick point ${ap}`, `run 0 fwd_def not_applicable ${ap}`, `run 2 cut point ${ap}`, `run 1 pull point ${ap}`, `run 6  not_required ${ap}`];
      ok(`${way}: the over's six events say what was chosen, and no more`, JSON.stringify(say) === JSON.stringify(want), say);
    } else ok(`${way}: the over is kept on the phone`, false, "no log found");

    // ── G ──
    const back = async () => { await page.goBack().catch(() => null); await page.waitForTimeout(350); };
    const same = async (/** @type {string} */ n) => ok(`${way}: Back ${n}, and the match is as it was`, await tid("pad-board").count() === 1 && await total() === `${runs}/0`, await total().catch(() => "the pad is gone"));
    const sheet = () => page.locator('[role="dialog"]');
    await sheet().waitFor({ timeout: 4000 });
    await back(); await same("closes the next over's sheet"); ok(`${way}: ...it is closed`, await sheet().count() === 0);
    if (await tid("pad-board").count() === 0) throw new Error("Back left the match with a sheet open");
    await touch("run-1").catch(() => touch("key-dot")); await sheet().waitFor({ timeout: 4000 });
    ok(`${way}: ...and the next tap asks it again`, await total() === `${runs}/0`);
    await page.waitForTimeout(430);
    if (await tid("bowler-likely").count()) await tid("bowler-choice").and(page.locator("[data-likely]")).tap(); else await tid("bowler-choice").and(page.locator(":not([disabled])")).nth(1).tap();
    await sheet().waitFor({ state: "detached", timeout: 4000 });
    if (!basic && await at() !== "1") await touch("step-1");
    await touch("pad-menu"); await back(); await same("closes the menu"); ok(`${way}: ...it is closed`, await tid("pad-menu-panel").count() === 0);
    await touch("pad-menu"); await tid("pad-display").tap(); await sheet().waitFor(); await back(); await same("closes a sheet the menu opened"); ok(`${way}: ...it is closed`, await sheet().count() === 0);
    await touch("key-wide"); await back(); await same("puts an extra's runs away"); ok(`${way}: ...they are away`, await tid("extra-panel").count() === 0);

    // A dot tapped twice; the next ball's shot and place chosen; then the second was a ball.
    await touch("key-dot", 0.4, 0.4, 2);
    ok(`${way}: a dot tapped twice is asked about`, await tid("held-tap").count() === 1);
    if (!basic) { await touch("shot-cut"); await touch("wagon-capture", 0.2, 0.4); }
    const said = basic ? null : [await tid("step-1").innerText(), await tid("step-2").innerText()].join();
    const overs = await tid("board-overs").innerText();
    await touch("held-tap-count");
    const added = (await log())?.at(-1);
    ok(`${way}: "It was another ball" adds the dot and nothing of the next ball's`, overs === "1.1" && await tid("board-overs").innerText() === "1.2" && added?.type === "run" && added.value === 0 && !added.shot && added.placementNull === "not_required" && !added.bowlerApproach, added);
    if (!basic) ok(`${way}: ...whose shot and place stay chosen`, await at() === "3" && [await tid("step-1").innerText(), await tid("step-2").innerText()].join() === said, [await at(), said]);

    if (!basic) {
      // Another batter faces: the shot and the place go.
      await touch("step-1"); await touch("shot-cut"); await touch("step-2"); await touch("wagon-capture", 0.2, 0.4);
      await tid("pad-menu").tap(); await tid("pad-retire-hurt").tap(); await tid("retire-pick-striker").waitFor(); await page.waitForTimeout(430);
      await tid("retire-pick-striker").tap(); await tid("retire-confirm").tap();
      await tid("retire-sheet").waitFor({ state: "detached" }); await page.waitForTimeout(430);
      await tid("batter-choice").first().tap(); await page.waitForTimeout(500);
      ok(`${way}: another batter facing clears the shot and the place`, await tid("one-pad").getAttribute("data-ball") === "new" && await at() === "1" && await sheet().count() === 0, [await at(), await tid("step-1").innerText(), await tid("step-2").innerText()]);

      // The field, then a second touch elsewhere: a bounce within 400 ms; a quick scorer's run after it.
      const spot = async (/** @type {string} */ id, x = 0.5, y = 0.5) => { const b = await tid(id).first().boundingBox(); if (!b) throw new Error(`no ${id}`); return [b.x + b.width * x, b.y + b.height * y]; };
      await touch("step-3"); const one = await spot("run-1");
      for (const [gap, counts] of /** @type {const} */ ([[350, false], [450, true]])) {
        await touch("step-1"); await touch("shot-drive"); await touch("step-2");
        const field = await spot("wagon-capture", 0.2, 0.3);
        await page.waitForTimeout(1100);   // the two touches below are dated a second back, after every one before them
        // The finger's own times, told to the page: a slow machine is not a slow thumb.
        await page.evaluate(([f, r, g]) => {
          const fire = (/** @type {number[]} */ at, /** @type {number} */ t) => {
            const el = document.elementFromPoint(at[0], at[1]);
            for (const type of ["pointerdown", "pointerup", "click"]) {
              const e = new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: at[0], clientY: at[1], pointerType: "touch", isPrimary: true, detail: type === "click" ? 1 : 0 });
              Object.defineProperty(e, "timeStamp", { value: t }); el?.dispatchEvent(e);
            }
          };
          const t = performance.now() - 1000;
          fire(/** @type {number[]} */ (f), t);
          return new Promise((res) => setTimeout(() => { fire(/** @type {number[]} */ (r), t + /** @type {number} */ (g)); res(null); }, 60));
        }, [field, one, gap]);
        await page.waitForTimeout(430);
        if (counts) runs += 1;
        ok(`${way}: a run ${gap} ms after the field ${counts ? "is a ball" : "is the same touch"}`, await total() === `${runs}/0` && await at() === (counts ? "1" : "3"), [await total(), await at()]);
      }
      // Step 3, 2, 1, then out.
      await touch("shot-cut"); await touch("wagon-capture", 0.2, 0.4);
      await back(); ok(`${way}: Back, from the runs to the field`, await at() === "2", await at());
      await back(); ok(`${way}: ...to the shot`, await at() === "1", await at());
    }
    await same("records nothing");
    await back();
    ok(`${way}: ...and then out, to the page he came from`, await tid("pad-board").count() === 0 && await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).count() > 0 && page.url().startsWith(st.ORIGIN), page.url());
    await P.ctx.close();
  }
} catch (e) { ok("the walk ran to its end", false, e instanceof Error ? e.stack : e); }
ok("no page threw", st.errors.length === 0, st.errors.join(" | "));
await st.close();
console.log(`\nPAD STEPS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
