/**
 * Two small changes to the scorer pad (16 Dec 2026).
 *
 *   A  RUNS ONLY (Kameel, 16 Dec: Full stays the default). On the three-phase
 *      pad's Shot step, one key skips the shot and the area: the outcome is
 *      reached in two taps, and the ball records NO placement — the call
 *      Basic Scoring makes, byte for byte, so the event is Basic's: no shot,
 *      no point, no sector, placementSource null. The charts count it as a
 *      ball with no point (placementEvidence's `missing` in a full innings,
 *      wagonAnalysis's `unplaced`), never as a placed one.
 *   B  AN HONEST OPENING (audit slice 2). A live fixture opens on "Opening
 *      {Home} v {Away}. Reading the match from the server…", in a polite live
 *      region, with the way back — never the start screen's practice and
 *      demonstration — and says plainly when it could not open, with Try
 *      again and Back. Practice, the demonstration and a homeOnly pad open as
 *      they did.
 *
 * The pad is driven with real taps through a small hook driver below (no
 * DOM): it renders Pad as React would, keeps its state between renders, and
 * calls the onClick of the key a scorer would tap. Effects are not run; none
 * of them decides what a tap records (they move the page).
 *
 * Falsified: by the Runs only key going to the Area step (A1 red); by the
 * outcome after it passing an area or a shot (A2, A3 red); by the stepper
 * calling it "Didn't travel" (A1 red); by the engine starting a live fixture
 * on "setup" (B3 red); by the opening's words leaving role="status" (B1 red).
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/runs-only.test.mjs
 */
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import {
  ball as ballEvent, batters, bowler, deriveInnings, inningsStart, placementEvidence, PLACEMENT_FIELD, PLACEMENT_NULL, CAPTURE_PROFILE, BALL_TYPE,
} from "@scrbrd/scoring";
import { Pad, RUNS_ONLY, padCommit } from "../src/scorer/pad.jsx";
import { deliveryOf } from "../src/scorer/delivery.js";
import { extraCall } from "../src/scorer/extras.js";
import { wagonAnalysis } from "../src/scorer/wagonAnalysis.mjs";
import { PadOpening, openingTitle, openingWords } from "../src/scorer/padOpening.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);
const src = (f) => readFileSync(new URL(`../src/scorer/${f}`, import.meta.url), "utf8");

// ── A hook driver: Pad rendered as React would, its state kept between renders ──
const Dispatcher = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
function drive(Comp, props) {
  const store = new Map();
  let tree = null;
  const expand = (el, path) => {
    if (Array.isArray(el)) return el.map((c, i) => expand(c, `${path}.${c?.key ?? i}`));
    if (!el || typeof el !== "object" || !("type" in el)) return el;
    if (typeof el.type === "function") {
      const at = `${path}>${el.type.name || "anon"}`;
      const slots = store.get(at) ?? []; store.set(at, slots);
      let i = 0;
      const prev = Dispatcher.current;
      Dispatcher.current = {
        useState: (init) => { const k = i++; if (!(k in slots)) slots[k] = typeof init === "function" ? init() : init;
          return [slots[k], (v) => { slots[k] = typeof v === "function" ? v(slots[k]) : v; }]; },
        useRef: (init) => { const k = i++; if (!(k in slots)) slots[k] = { current: init }; return slots[k]; },
        useEffect: () => { i++; }, useLayoutEffect: () => { i++; },
        useMemo: (f) => { i++; return f(); }, useCallback: (f) => { i++; return f; },
        useContext: (c) => c._currentValue,
      };
      let out;
      try { out = el.type(el.props); } finally { Dispatcher.current = prev; }
      return expand(out, at);
    }
    const kids = el.props?.children;
    return { type: el.type, props: { ...el.props, children: kids === undefined ? undefined : expand(kids, `${path}/${String(el.type?.toString?.() ?? el.type)}`) } };
  };
  const render = () => { tree = expand(h(Comp, props), "root"); return api; };
  const findIn = (id, t) => {
    if (Array.isArray(t)) { for (const c of t) { const f = findIn(id, c); if (f) return f; } return null; }
    if (!t || typeof t !== "object") return null;
    if (t.props?.["data-testid"] === id) return t;
    return findIn(id, t.props?.children);
  };
  const find = (id) => findIn(id, tree);
  let taps = 0;
  const api = {
    find, has: (id) => !!find(id),
    attr: (id, a) => find(id)?.props?.[a],
    text: (id) => { const n = find(id); const walk = (x) => Array.isArray(x) ? x.map(walk).join("") : x == null || typeof x === "boolean" ? "" : typeof x === "object" ? walk(x.props?.children) : String(x); return n ? walk(n.props.children) : null; },
    tap: (id) => { const n = find(id); if (!n?.props?.onClick) throw new Error(`no key ${id}`); taps++; n.props.onClick(); return render(); },
    get taps() { return taps; },
  };
  return render();
}

const SQ = [["a1", "R Pillay"], ["a2", "D Erasmus"], ["a3", "S Mokoena"]].map(([id, name]) => ({ id, name }));
const BW = [["b1", "K Naidoo"], ["b2", "M Botha"]].map(([id, name]) => ({ id, name }));
const start = (captureProfile) => [
  inningsStart({ battingTeam: "Hilton", bowlingTeam: "Kearsney", squad: SQ, bowlingSquad: BW, overs: 20, ...(captureProfile ? { captureProfile } : {}) }),
  batters({ striker: "a1", nonStriker: "a2" }),
  bowler({ bowler: "b1" }),
];
const inn = deriveInnings(start("full"));
const crease = { striker: "a1", nonStriker: "a2", bowler: "b1" };
/** The engine's onCommitDetailed(type,value,shot,seg,zone,placement) → commitBall(...,null,placement) → deliveryOf. */
const asEngine = ([type, value, shot = null, seg = null, zone = null, placement]) =>
  ballEvent(deliveryOf({ type, value, shot, approach: null, freeHit: false, crease, seg, zone, placement }));
const same = (a, b) => { const { clientTs: _a, id: _i, ...x } = a; const { clientTs: _b, id: _j, ...y } = b; return JSON.stringify(x) === JSON.stringify(y); };

/** A pad with spies on every engine call. */
const padWith = (extra = {}) => {
  const calls = [];
  const spy = (name) => (...args) => { calls.push([name, args]); };
  const p = drive(Pad, { inn, basic: false, onCommitDetailed: spy("commit"), onWicketCtx: spy("wicket"), onWide: spy("wide"), onNoBall: spy("noBall"),
    onUndo: spy("undo"), guard: () => true, undoWhat: null, ...extra });
  return { p, calls };
};
const basicCall = (key) => {
  const { p, calls } = padWith({ basic: true });
  p.tap(key);
  return calls[0];
};

group("A1. Runs only: one tap from the Shot step to the outcome");
{
  const { p, calls } = padWith();
  ok("the three-phase pad opens on the shot, with the Runs only key on it",
     p.attr("three-phase-pad", "data-phase") === 1 && p.has("phase-shot") && p.text("shot-runs-only") === "Runs only");
  ok("...which says what it does", p.attr("shot-runs-only", "aria-label") === "Runs only: no shot or area for this ball, straight to the runs");
  p.tap("shot-runs-only");
  ok("one tap: the outcome, not the area", p.attr("three-phase-pad", "data-phase") === 3 && p.has("phase-outcome") && !p.has("phase-area"));
  ok("...and nothing recorded by it", calls.length === 0, calls);
  ok("the stepper says what was skipped: Runs only, Not placed — never \"Didn’t travel\"",
     p.text("step-1-value") === "Runs only" && p.text("step-2-value") === "Not placed", [p.text("step-1-value"), p.text("step-2-value")]);
  ok("the state it leaves is RUNS_ONLY", RUNS_ONLY.phase === 3 && RUNS_ONLY.shot === null && RUNS_ONLY.area === null && Object.isFrozen(RUNS_ONLY));
  p.tap("run-1");
  ok("the second tap records the ball: two taps in all", p.taps === 2 && calls.length === 1 && calls[0][0] === "commit", calls);
  ok("...and the pad is back on the shot for the next ball", p.attr("three-phase-pad", "data-phase") === 1 && p.text("shot-runs-only") === "Runs only");
}

group("A2. The ball is Basic Scoring's: no shot, no point, no sector");
{
  for (const v of [0, 1, 2, 3, 4, 6]) {
    const { p, calls } = padWith();
    p.tap("shot-runs-only"); p.tap(`run-${v}`);
    const mine = calls[0], basic = basicCall(`run-${v}`);
    const e = asEngine(mine[1]), b = asEngine(basic[1]);
    ok(`${v}: the same call as Basic Scoring's`, mine[0] === "commit" && basic[0] === "commit"
       && JSON.stringify(mine[1].filter((x) => x !== undefined)) === JSON.stringify(basic[1]), [mine[1], basic[1]]);
    ok(`${v}: the same event, byte for byte`, same(e, b), [e, b]);
    ok(`${v}: no placement recorded`, e.placementSource === null && e.theta == null && e.radius == null && e.seg == null && e.zone == null && e.shot == null
       && e.placementNull === PLACEMENT_NULL.NOT_REQUIRED && e.captureProfile === CAPTURE_PROFILE.QUICK, e);
  }
  {
    const { p, calls } = padWith();
    p.tap("shot-runs-only"); p.tap("key-dot");
    ok("Dot mid-ball is Basic's dot", same(asEngine(calls[0][1]), asEngine(basicCall("key-dot")[1])));
  }
  {
    const { p, calls } = padWith();
    p.tap("shot-runs-only"); p.tap("key-wicket");
    const basic = basicCall("key-wicket");
    ok("the wicket key opens the wicket sheet with nothing chosen, as Basic's does",
       calls[0][0] === "wicket" && basic[0] === "wicket"
       && JSON.stringify(calls[0][1].map((x) => x ?? null)) === JSON.stringify([null, null, null, null]) && basic[1].every((x) => x == null), [calls, basic]);
  }
  for (const kind of [["key-byes", "B"], ["key-legbyes", "LB"]]) {
    const { p, calls } = padWith();
    p.tap("shot-runs-only"); p.tap(kind[0]); p.tap("extra-run-2");
    const { p: bp, calls: bc } = padWith({ basic: true });
    bp.tap(kind[0]); bp.tap("extra-run-2");
    ok(`${kind[1]} after Runs only: the same call as Basic Scoring's`,
       JSON.stringify(calls[0]) === JSON.stringify(bc[0]) && JSON.stringify(extraCall(kind[1], 2, { basic: false, shot: null, area: null }).args) === JSON.stringify(extraCall(kind[1], 2, { basic: true }).args),
       [calls[0], bc[0]]);
  }
  ok("padCommit with no shot and no area hands the engine nothing to place",
     JSON.stringify(padCommit("run", 4, RUNS_ONLY.shot, RUNS_ONLY.area).slice(2, 5)) === "[null,null,null]" && padCommit("run", 4, null, null)[5] === undefined);
  ok("the engine passes the pad's call on as commitBall(type,value,shot,seg,zone,null,placement)",
     /const onCommitDetailed=\(type,value,shot,seg,zone,placement\)=>\{\s*if\(!guardReady\(\)\)return;\s*commitBall\(type,value,shot,seg,zone,null,placement\);/.test(src("engine.jsx")));
}

group("A3. The charts count it as not placed");
{
  const { p, calls } = padWith();
  for (const v of [1, 4]) { p.tap("shot-runs-only"); p.tap(`run-${v}`); }
  const log = [...start("full"), ...calls.map((c) => asEngine(c[1]))];
  const folded = deriveInnings(log);
  const balls = folded.ballLog.filter((b) => b.type === BALL_TYPE.RUN || b.type === "run");
  ok("two balls on the log, 5 runs", folded.runs === 5 && balls.length === 2, folded.runs);
  const ev = placementEvidence(balls, { need: PLACEMENT_FIELD.POINT, declared: "full" });
  ok("a full innings: both carried no point — missing, not drawn, not 'never asked for'", ev.n === 0 && ev.missing === 2 && ev.notCaptured === 0, ev);
  const wa = wagonAnalysis(balls);
  ok("the wagon analysis: both unplaced, no area credited", wa.excluded.unplaced === 2 && wa.sides.total === 0 && wa.areas.every((a) => a.runs === 0), wa.excluded);
}

group("A4. The way back, the readiness gate, the floors");
{
  const { p } = padWith();
  p.tap("shot-runs-only"); p.tap("step-1");
  ok("stepping back to Shot forgets Runs only", p.attr("three-phase-pad", "data-phase") === 1 && !p.has("pad-stepper"));
  p.tap("shot-runs-only"); p.tap("key-undo");
  ok("Undo mid-ball starts the ball again", p.attr("three-phase-pad", "data-phase") === 1);
  p.tap("shot-runs-only"); p.tap("step-2");
  ok("stepping back to Area asks where it went, with no shot (the Pro hub's Skip shot ball)", p.attr("three-phase-pad", "data-phase") === 2 && p.has("phase-area")
     && p.text("step-1-value") === "—" && p.text("step-2-value") === "Now", [p.text("step-1-value"), p.text("step-2-value")]);
  let asked = 0;
  const { p: blocked, calls } = padWith({ guard: () => { asked += 1; return false; } });
  blocked.tap("shot-runs-only");
  ok("a pad that cannot score opens the fix, not the runs", asked === 1 && blocked.attr("three-phase-pad", "data-phase") === 1 && calls.length === 0);
  const noop = () => {};
  const html = renderToStaticMarkup(h(Pad, { inn, basic: false, onCommitDetailed: noop, onWicketCtx: noop, onWide: noop, onNoBall: noop, onUndo: noop }));
  ok("the key is 44px tall at least", /data-testid="shot-runs-only"[^>]*style="[^"]*min-height:44px/.test(html) || /style="[^"]*min-height:44px[^"]*"[^>]*data-testid="shot-runs-only"/.test(html));
  const small = [...html.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1])).filter((n) => n < 12);
  ok("nothing on the Shot step under 12px", small.length === 0, small.join());
  const basic = renderToStaticMarkup(h(Pad, { inn, basic: true, onCommitDetailed: noop, onWicketCtx: noop, onWide: noop, onNoBall: noop, onUndo: noop }));
  ok("Basic Scoring has no Runs only key: it is runs only already", !/shot-runs-only/.test(basic));
  const deck = renderToStaticMarkup(h(Pad, { inn, basic: false, preset: RUNS_ONLY, onCommitDetailed: noop, onWicketCtx: noop, onWide: noop, onNoBall: noop, onUndo: noop }));
  ok("a preset can open it (the pitch deck's showcase)", /data-phase="3"/.test(deck) && /data-testid="step-2-value"[^>]*>Not placed</.test(deck));
}

group("B1. The opening, while the pad reads the match");
{
  const cfg = { matchId: "m-1", team1: "1XI", team2: "Kearsney 1XI", homeLabel: "Westville Boys' High", live: true };
  const title = openingTitle(cfg);
  ok("the fixture by name, home first", /v Kearsney/.test(title) && /^Westville/.test(title), title);
  const w = openingWords(cfg);
  ok("Opening {Home} v {Away}. Reading the match from the server…", w.head === `Opening ${title}.` && w.body === "Reading the match from the server…", w);
  const html = renderToStaticMarkup(h(PadOpening, { cfg, onExit: () => {}, backTo: "Today" }));
  ok("in a polite live region", /role="status"[^>]*data-testid="pad-opening-words"[\s\S]*Opening [\s\S]*Reading the match from the server…/.test(html), html);
  ok("no practice, no international setup, no start screen", !/Practice|Cricket Match Centre|International|demonstration/i.test(html));
  ok("no Try again while it is still reading", !/pad-opening-retry/.test(html) && /data-state="opening"/.test(html));
  ok("nameless sides still say what is opening", openingWords({ live: true, matchId: "x" }).head === "Opening the match.");
  const small = [...html.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1])).filter((n) => n < 12);
  ok("nothing under 12px", small.length === 0, small.join());
}

group("B2. When it could not open");
{
  const cfg = { matchId: "m-1", team1: "Hilton 1XI", team2: "Kearsney 1XI", live: true };
  let tried = 0, left = 0;
  const html = renderToStaticMarkup(h(PadOpening, { cfg, failed: true, onRetry: () => { tried++; }, onExit: () => { left++; }, backTo: "Today" }));
  ok("it says so in plain words", /Hilton 1XI v Kearsney 1XI did not open\./.test(html) && /The pad could not read this match\. Try again, or go back\./.test(html), html);
  ok("...in the same polite live region", /role="status"[^>]*data-testid="pad-opening-words"[\s\S]*did not open/.test(html));
  ok("Try again and Back, each 44px", /data-testid="pad-opening-retry"[^>]*style="[^"]*min-height:44px[^"]*"[^>]*>Try again</.test(html)
     && /data-testid="pad-opening-exit"[^>]*aria-label="Back to Today: leave the scorer"[^>]*style="[^"]*min-height:44px[^"]*"[^>]*>Back to Today</.test(html), html);
  const d = drive(PadOpening, { cfg, failed: true, onRetry: () => { tried++; }, onExit: () => { left++; } });
  d.tap("pad-opening-retry"); d.tap("pad-opening-exit");
  ok("each does what it says", tried === 1 && left === 1);
}

group("B3. The engine: a live fixture opens on it; practice and the rest as before");
{
  const eng = src("engine.jsx");
  ok("a live fixture starts on \"opening\"; otherwise practice or setup, as before",
     /useState\(isLiveFixture\(resume\?\.cfg\)\?"opening":homeOnly&&padEntry\?\.start==="pilot"\?"practice":"setup"\)/.test(eng));
  ok("live is the one test the pad already used", /const isLiveFixture=\(cfg\)=>cfg\?\.live===true&&!!cfg\?\.matchId&&!isPracticeId\(cfg\.matchId\);/.test(eng)
     && /const fixtureLive = isLiveFixture\(resume\?\.cfg\);/.test(eng));
  ok("hydration moves it to the match, as it moved the start screen", /setScreen\("match"\);\s*hydratedRef\.current = true;\s*hydration\.current\.done\(\);\s*\}\)\(\)\.catch/.test(eng));
  ok("a failure is said only for a live fixture; every other pad's is thrown as before",
     /\.catch\(\(err\) => \{[\s\S]{0,300}if \(!fixtureLive\) throw err;\s*if \(cancelled\) return;[\s\S]{0,120}setOpenFailed\(true\);/.test(eng));
  ok("Try again re-runs the reading", /\}, \[openTry\]\);/.test(eng) && /onRetry=\{\(\)=>\{setOpenFailed\(false\);setOpenTry\(t=>t\+1\);\}\}/.test(eng));
  ok("the opening is drawn with the way back while it reads", /if\(screen==="opening"\)return \(<><GS\/><PadOpening cfg=\{resume\?\.cfg\} failed=\{openFailed\}[\s\S]{0,200}\{!openFailed&&<ExitKey onExit=\{onExit\} to=\{backTo\}\/>\}/.test(eng));
  ok("the start screen's offers wait for the start screen", /if\(screen!=="setup"\)return undefined;/.test(eng));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
