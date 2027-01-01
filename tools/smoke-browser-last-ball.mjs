#!/usr/bin/env node
/**
 * THE LAST BALL (Kameel, 27 Dec 2026: "an easy way to toggle to last ball to
 * ensure that the placement was correct").
 *
 *   A  on a practice match, with a real finger's touches, at 412x682 and
 *      360x600: the small field and its words at the left of the over; a tap,
 *      or a swipe down, opens it; left and right walk this over; a swipe up,
 *      Back, Escape and its key put it away; the first ball moves nothing; a tap
 *      on the pad straight after any of them is one ball, and a double tap on
 *      Save or its key is none; what may be chosen follows the runs; and the
 *      score, the striker and the over stand through every change
 *   B  the scorer, at 390 wide, from signing in, on a real fixture: a ball put
 *      in the wrong place, seen, and put right; then one put right with no
 *      signal. The server has each ball standing once, with its new place, and
 *      the Match Centre reads it
 *   C  not in Basic Scoring
 *
 *   node tools/run-smoke-api.mjs --browser browser-last-ball
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import { ownerUrl, refuseUnlessLocal } from "./db-url.mjs";
import { stage } from "./walk-demonstration.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

// The pad opens 30 minutes before the match (db/253), and the seed's are days ahead.
await padOpensOn("77777777-0000-0000-0000-000000000002");

refuseUnlessLocal("smoke-browser-last-ball");
const SHOTS = process.env.LAST_BALL_SHOTS || null;
const MATCH = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse: nothing scored in the seed
let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, d = /** @type {any} */ ("")) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${JSON.stringify(d).slice(0, 400)}` : ""); } };
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const st = await stage("last-ball", 5463, 8963);
const pool = new pg.Pool({ connectionString: ownerUrl() });

/** A finger, and what the pad says. @param {any} P @param {number} w @param {number} h */
async function hands(P, w, h) {
  const { page, tid } = P;
  const cdp = await page.context().newCDPSession(page);
  const send = (/** @type {string} */ type, x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type: /** @type {any} */ (type), touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const spot = async (/** @type {string} */ id, fx = 0.5, fy = 0.5) => { const b = await tid(id).first().boundingBox(); if (!b) throw new Error(`no ${id}`); return /** @type {const} */ ([b.x + b.width * fx, b.y + b.height * fy]); };
  const drag = async (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2) => {
    await send("touchStart", x1, y1);
    for (let i = 1; i <= 6; i++) { await send("touchMove", x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6); await page.waitForTimeout(16); }
    await send("touchEnd");
  };
  const tapAt = async (/** @type {readonly [number, number]} */ [x, y]) => { await send("touchStart", x, y); await page.waitForTimeout(30); await send("touchEnd"); };
  const rest = (ms = 450) => page.waitForTimeout(ms);
  const tap = async (/** @type {string} */ id) => { await tapAt(await spot(id)); await rest(); };
  /** A line drawn on the field on screen, as a fraction of its rope. */
  const draw = async (/** @type {number} */ fx, /** @type {number} */ fy) => {
    const [cx, cy] = await spot("wagon-capture"), r = ((await tid("wagon-field").first().boundingBox())?.width ?? 0) * 0.41;
    await drag(cx, cy, cx + r * fx, cy + r * fy); await rest();
  };
  const said = async (/** @type {string} */ id) => ((await tid(id).first().innerText({ timeout: 1500 }).catch(() => "")) || "").trim();
  const open = async () => await tid("last-ball-sheet").count() === 1;
  /** All of the board that must not move: its words, less the last ball's own. */
  const board = () => page.evaluate(() => { const b = /** @type {HTMLElement} */ (document.querySelector('[data-testid="pad-board"]')?.cloneNode(true)); b.querySelector('[data-testid="last-ball"]')?.remove(); return b.innerText.replace(/\s+/g, " ").trim(); });
  // On the field a finger draws, as on the pad: a swipe starts off it, here at the foot of the ball.
  const foot = async () => { const b = await tid("last-ball-sheet").boundingBox(); return b ? b.y + b.height - 26 : h * 0.55; };
  return { page, tid, spot, drag, tapAt, rest, tap, draw, said, open, board, w,
    down: async () => { const [x, y] = await spot("board-total"); await drag(x - 60, y, x - 58, y + 120); },
    up: async () => { const y = await foot(); await drag(w / 2, y, w / 2 + 3, y - 150); },
    right: async () => { const y = await foot(); await drag(70, y, 260, y + 5); }, left: async () => { const y = await foot(); await drag(w - 70, y, w - 260, y + 5); } };
}
const COVER = /** @type {const} */ ([-0.62, 0.5]), LEG = /** @type {const} */ ([0.7, 0.35]);

try {
  for (const [w, h, scheme, shotsOnly] of /** @type {const} */ ([[412, 682, "light", false], [360, 600, "dark", false], [412, 682, "dark", true], [360, 600, "light", true], [375, 600, "light", false]])) {
    if (shotsOnly && !SHOTS) continue;
    const at = `${w}x${h}`;
    console.log(`\nA. ${at}, ${scheme}`);
    const P = await st.phone({ width: w, height: h, scheme, scale: SHOTS ? 2 : 1 });
    await P.toSides("full"); await P.toPad();
    const H = await hands(P, w, h), { page, tid, tap, tapAt, spot, rest, draw, said, open, board } = H;
    const shot = async (/** @type {string} */ n) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${scheme}-${w}-${n}.png`) }); };
    const strip = async () => (await tid("pad-steps").boundingBox())?.y;

    const before = await strip();
    ok(`${at}: before a ball there is none to show`, await tid("last-ball").count() === 0);
    await tap("shot-drive"); await draw(...LEG); await tap("run-1");
    ok(`${at}: the first ball moves nothing`, await strip() === before, [before, await strip()]);
    ok(`${at}: the board has the last ball, its line and its words`, await tid("last-ball-field").getAttribute("data-placed") === "" && /mid-wicket|mid-on|square leg|long on|cow corner/i.test(await said("last-ball-words")), await said("last-ball-words"));
    ok(`${at}: every shot is whole, none of them under the strip`, await page.evaluate(() => { const top = document.querySelector('[data-testid="pad-shots"]')?.closest(".step-box")?.getBoundingClientRect().top ?? 0; return [...document.querySelectorAll('[data-testid^="shot-"]')].every((b) => b.getBoundingClientRect().top >= top - 1); }));
    const k = await tid("last-ball").boundingBox();
    ok(`${at}: a key of 44 or more, its words whole, at 12px or more`, k && k.height >= 43.99 && k.width >= 43.99 && await tid("last-ball-words").evaluate((e) => parseFloat(getComputedStyle(e).fontSize) >= 12 && e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1), k);
    await shot("1-board");

    // Open and put away, every way.
    const was = await board();
    const pads = [["a tap", () => tap("last-ball")], ["a swipe down the board", async () => { await H.down(); await rest(); }]];
    const aways = [["a swipe up", async () => { await H.up(); await rest(); }], ["its key", () => tap("last-ball-close")], ["the phone's Back", async () => { await page.goBack(); await rest(); }], ["Escape", async () => { await page.keyboard.press("Escape"); await rest(); }], ["the board's key again", () => tap("last-ball")]];
    for (const [i, [an, away]] of /** @type {any[]} */ (aways).entries()) {
      const [on, go] = /** @type {any} */ (pads[i % 2]);
      await go(); const up = await open(); await away();
      ok(`${at}: ${on} opens it, ${an} puts it away, and the pad is where it was`, up && !await open() && await tid("pad-shots").count() === 1 && await board() === was, [up, await open(), await board()]);
    }
    ok(`${at}: under the board, over all the pad, and the score in sight`, await (async () => { await tap("last-ball"); const s = await tid("last-ball-sheet").boundingBox(), b = await tid("pad-board").boundingBox(), t = await tid("pad-tabs").boundingBox(); return s && b && t && s.y >= b.y + b.height && s.y + s.height <= t.y + 1 && s.x >= 0 && s.x + s.width <= w; })());
    await shot("2-open");
    const small = await tid("last-ball-sheet").evaluate((el) => [...el.querySelectorAll("button")].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 43.99 || r.height < 43.99 || r.bottom > innerHeight || r.right > innerWidth; }).map((b) => b.getAttribute("data-testid")));
    const tiny = await tid("last-ball-sheet").evaluate((el) => [...el.querySelectorAll("*")].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent));
    ok(`${at}: every key 44 or more, and nothing under 12px`, !small.length && !tiny.length, [small, tiny]);
    ok(`${at}: a run off the bat offers an edge, and no miss or pad`, await tid("met-top_edge").count() === 1 && await tid("met-beat").count() === 0 && await tid("met-body").count() === 0 && await tid("last-ball-save").isDisabled());
    const wide = (await tid("last-ball-sheet").locator('[data-testid="wagon-field"]').boundingBox())?.width ?? 0;
    ok(`${at}: a field to draw on (${Math.round(wide)} across)`, wide >= 180, wide);

    // Put right: the place, then the shot, one Save.
    await draw(...COVER);
    ok(`${at}: drawn, the words say the new place and nothing is saved`, /^Drive, .*(cover|mid-off)/i.test(await said("last-ball-now")) && await board() === was && !await tid("last-ball-save").isDisabled(), await said("last-ball-now"));
    await tap("last-ball-asks-shot");
    ok(`${at}: Left is not for a ball he ran on`, await tid("last-ball-sheet").locator('[data-testid="shot-leave"]').isDisabled());
    await shot("3-shot");
    await tid("last-ball-sheet").locator('[data-testid="shot-cut"]').tap(); await rest(); await tap("last-ball-asks-field");
    await shot("4-moved");
    const now = await said("last-ball-now"), save = await spot("last-ball-save");
    await tapAt(save); await page.waitForTimeout(60); await tapAt(save); await rest();
    ok(`${at}: Save tapped twice puts it right and scores nothing: "${now}"`, !await open() && await board() === was && await tid("last-ball").getAttribute("aria-label").then((l) => l?.includes(now)), [await board(), was, await tid("last-ball").getAttribute("aria-label")]);
    ok(`${at}: ...and it is said, with the score as it was`, /^Put right: Cut, .*The score is as it was\.$/.test(await said("last-ball-said")), await said("last-ball-said"));
    await shot("5-right");

    // The tap straight after a swipe on the board or the ball is one ball.
    const runs = async () => (await said("board-total")).replace(/\s/g, "");
    await tap("step-3"); const one = await spot("run-1"), nought = await spot("run-0"), dot = await spot("key-dot");
    await H.down(); await rest(); await H.up(); await tapAt(one); await rest();
    ok(`${at}: a tap on a run straight after a swipe up is one ball`, await runs() === "2/0" && !await open() && await page.locator('[data-testid="board-over"] [data-chip]').count() === 2, await runs());

    // A dot, turned into a ball he hit; and a miss, where everything is offered.
    await tapAt(dot); await rest(); const two = await board();
    ok(`${at}: a dot says so: "${await said("last-ball-words")}"`, /^Missed or left$/.test(await said("last-ball-words")));
    await H.down(); await rest();
    ok(`${at}: with no run, anything may be chosen`, await tid("met-beat").count() === 1 && await tid("met-body").count() === 1);
    await tap("last-ball-asks-shot"); await tid("last-ball-sheet").locator('[data-testid="shot-pull"]').tap(); await rest();
    ok(`${at}: a dot with a shot is that shot, missed`, await said("last-ball-now") === "Pull, Missed", await said("last-ball-now"));
    await tap("last-ball-save");
    ok(`${at}: ...and the board stands`, await board() === two && await said("last-ball-words") === "Pull, Missed", [await board(), two]);

    // This over, ball by ball.
    await tap("last-ball"); await H.right(); await rest();
    ok(`${at}: right goes to the ball before, shown only, with the way to a correction`, await said("last-ball-which") === "Ball 2 of 3" && await tid("last-ball-save").count() === 0 && /Ask for a correction/.test(await said("last-ball-why")), await said("last-ball-which"));
    await H.right(); await rest(); await shot("6-older");
    ok(`${at}: ...and the first, no further`, await said("last-ball-which") === "Ball 1 of 3" && await tid("last-ball-older").isDisabled() && /^Cut, /.test(await said("last-ball-now")), await said("last-ball-now"));
    await tap("last-ball-newer"); await H.left(); await rest();
    ok(`${at}: left, and its key, come back to the last`, await said("last-ball-which") === "Last ball", await said("last-ball-which"));
    await H.up(); await rest();

    // Byes: missed or left, and no place.
    await tap("key-byes"); await tap("extra-run-1"); await tap("last-ball");
    ok(`${at}: a bye keeps Missed or Left, and has no place to give`, await tid("met-beat").count() === 1 && await tid("met-top_edge").count() === 0 && await tid("area-none").count() === 0 && await tid("last-ball-sheet").locator('[data-testid="wagon-capture"]').count() === 0);
    await shot("7-bye"); await tap("last-ball-close");
    // A wide: shown, and no shot is asked of it.
    await tap("key-wide"); await tap("extra-run-0"); await tap("last-ball");
    ok(`${at}: a wide is shown only`, /No shot is asked of a wide/.test(await said("last-ball-why")) && await said("last-ball-now") === "Wide", await said("last-ball-why"));
    await tap("last-ball-close");
    // Undo takes back one ball, the one that stands.
    await tap("key-undo"); await tap("key-undo"); await tap("key-undo");
    ok(`${at}: Undo after a ball put right takes back that ball, once`, await runs() === "2/0" && await page.locator('[data-testid="board-over"] [data-chip]').count() === 2, [await runs()]);
    await tapAt(nought); await rest(700);
    // Six balls, and the next bowler named: the last ball is shown, no longer changed.
    for (let i = 0; i < 6 && await page.locator('[role="dialog"]').count() === 0; i++) { if (await tid("run-1").count() === 0) await tap("step-3"); await tapAt(one); await rest(800); }
    if (await tid("bowler-likely").count()) await tid("bowler-choice").and(page.locator("[data-likely]")).tap(); else await tid("bowler-choice").and(page.locator(":not([disabled])")).nth(1).tap();
    await rest(700); await tap("last-ball");
    ok(`${at}: once the next bowler is named it is shown only, in words`, /Something has been recorded since/.test(await said("last-ball-why")), await said("last-ball-why"));
    await tap("last-ball-close"); await shot("8-next-over");
    await P.ctx.close();
  }

  // ── B ──
  console.log("\nB. A scorer at 390 wide, from signing in, on a real fixture");
  {
    await pool.query("insert into match_toss (match_id, school_id, won_by, decision) select id, school_id, 'home', 'bat' from match where id = $1 on conflict (match_id) do nothing", [MATCH]);
    const { page, ctx, tid, word, at } = await st.phoneIn({ width: 390, height: 664 });
    await at();
    const opened = await page.evaluate(() => {
      const isBtn = (/** @type {Element} */ b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
      for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
        let card = /** @type {Element} */ (b);
        while (card.parentElement && card.getAttribute("role") !== "listitem" && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
        if (/Michaelhouse/i.test(card.textContent || "")) { b.click(); return true; }
      }
      return false;
    });
    ok("the fixture offers the scorer", opened);
    await page.waitForTimeout(2500);
    for (let i = 0; i < 12; i++) {
      const pick = page.locator('[data-testid="batter-choice"]:not([disabled])'), name = page.locator("input[placeholder*='name' i], input[placeholder*='Search bowler' i]");
      if (await pick.count()) { const m = pick.filter({ hasText: /James Whitfield/ }); await ((await m.count()) ? m : pick.filter({ hasText: /S Naidoo/ })).first().click({ timeout: 2000 }).catch(() => {}); }
      else if (await name.count()) { await name.last().fill("Bowler One"); await word(/^Go$/, 2000).catch(() => {}); }
      else if (await tid("scoring-blocked-fix").count()) await tid("scoring-blocked-fix").first().click({ timeout: 2000 }).catch(() => {});
      else break;
      await page.waitForTimeout(700);
    }
    ok("C. in Basic Scoring, where no place is asked, there is no last ball", await tid("basic-pad").count() === 1 && await tid("last-ball").count() === 0);
    await tid("run-0").click(); await page.waitForTimeout(500);
    ok("C. ...nor after a ball", await tid("last-ball").count() === 0 && await page.locator('[data-testid="board-over"] [data-chip]').count() === 1);
    await tid("pad-menu").click(); await tid("pad-basic-scoring").click(); await page.waitForTimeout(400);
    if (await tid("pad-menu-panel").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
    const H = await hands({ page, tid }, 390, 664), { tap, draw, said, board, rest } = H;
    /** The server's log: the balls that stand, by its own voids, and how many it was sent. */
    const book = async () => {
      const rows = (await pool.query("select kind, idempotency_key as id, theta, shot, contact, value, striker_id, payload from ball_event where match_id = $1 order by seq", [MATCH])).rows;
      const gone = new Set(rows.filter((r) => r.kind === "void").map((r) => r.payload?.target)), balls = rows.filter((r) => r.kind === "ball");
      return { sent: balls.length, voids: gone.size, stand: balls.filter((r) => !gone.has(r.id)) };
    };
    const until = async (/** @type {(b: any) => boolean} */ f) => { let b = await book(); for (let i = 0; i < 30 && !f(b); i++) { await page.waitForTimeout(400); b = await book(); } return b; };

    await tap("shot-drive"); await draw(...LEG); await tap("run-2");
    let b = await until((x) => x.stand.length === 2); const wrong = Number(b.stand[1]?.theta), was = await board();
    ok("a two is sent, put on the leg side by mistake", b.stand.length === 2 && wrong > 0 && wrong < 180, b);
    ok(`he sees it on the board: "${await said("last-ball-words")}"`, !/cover|off/i.test(await said("last-ball-words")) && (await said("last-ball-words")).length > 3);
    await tap("last-ball"); await draw(...COVER); await tap("last-ball-save");
    b = await until((x) => x.voids === 1 && x.stand.length === 2);
    ok("he puts it right: the server has that ball once, on the off side, the same runs, batter and shot", b.sent === 3 && b.voids === 1 && b.stand.length === 2 && Number(b.stand[1].theta) > 180 && b.stand[1].value === 2 && b.stand[1].shot === "drive" && b.stand[1].contact === "middle", b);
    ok("...and the board never moved", await board() === was, [await board(), was]);

    await ctx.setOffline(true); await rest(300);
    await tap("shot-pull"); await draw(...COVER); await tap("run-1"); const off = await board();
    await tap("last-ball"); await draw(...LEG); await tap("last-ball-save");
    ok("with no signal it is put right on the phone", /^Pull, /.test(await said("last-ball-now").then(async (x) => x || (await tid("last-ball").getAttribute("aria-label"))?.replace("Last ball: ", "") || "")) && (await board()).slice(0, 40) === off.slice(0, 40), await tid("last-ball").getAttribute("aria-label"));
    ok("...and nothing has been sent", (await book()).sent === 3);
    await ctx.setOffline(false);
    b = await until((x) => x.stand.length === 3 && x.voids === 2);
    ok("with signal again the server has it once, in its new place", b.stand.length === 3 && b.stand[2].shot === "pull" && Number(b.stand[2].theta) < 180 && b.stand.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + r.value, 0) === 3, b);
    await rest(1200);

    await tid("exit-scorer").first().click(); await page.waitForTimeout(1500);
    await page.locator('[data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await tid(`mc-open-${MATCH}`).first().click({ timeout: 6000 }); await page.waitForTimeout(2200);
    await tid("mc-tab-commentary").first().click({ timeout: 5000 }); await page.waitForTimeout(1200);
    const lines = (await page.locator('[data-testid="mc-line"]').allInnerTexts()).map((l) => l.replace(/\s+/g, " "));
    const drive = lines.filter((l) => /driv/i.test(l)), pull = lines.filter((l) => /pull/i.test(l));
    ok("the Match Centre has the two once, where he put it right", drive.length === 1 && /cover|mid-off|long off/i.test(drive[0]) && !/mid-wicket|mid-on|long on|square leg/i.test(drive[0]), lines);
    ok("...and the single, once, on the leg side", pull.length === 1 && /mid-wicket|mid-on|long on|square leg|cow corner/i.test(pull[0]), lines);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "match-centre-390.png") });
    await ctx.close();
  }
} catch (e) { ok("the walk ran to its end", false, e instanceof Error ? e.stack : e); }
ok("no page threw", st.errors.length === 0, st.errors.join(" | "));
await st.close(); await pool.end();
console.log(`\nLAST BALL: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
