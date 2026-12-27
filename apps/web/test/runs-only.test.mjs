/**
 * Two small changes to the scorer pad (16 Dec 2026).
 *
 *   A  ONE SPACE, THREE STEPS (Kameel, 26 Dec 2026): Shot, Field, Runs. It moves
 *      on by itself; any step may be gone to, or passed over. Every
 *      shot, with a point and with "Didn't travel", for every run, in both
 *      orders, in Full and in full capture (Pro), is built the way the pad
 *      built it before and the way it does now, and held to the same bytes.
 *      A run with nothing chosen is Basic Scoring's (what "Runs only" was).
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
 * Falsified: by the outcome after it passing an area or a shot (A2, A3 red); by the engine starting a live fixture
 * on "setup" (B3 red); by the opening's words leaving role="status" (B1 red).
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/runs-only.test.mjs
 */
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import {
  ball as ballEvent, batters, bowler, deriveInnings, inningsStart, placementEvidence, placementFromTap, PLACEMENT_FIELD, PLACEMENT_NULL, CAPTURE_PROFILE, BALL_TYPE,
} from "@scrbrd/scoring";
import { Pad } from "../src/scorer/pad.jsx";
import { deliveryOf } from "../src/scorer/delivery.js";
import { boardBall } from "../src/scorer/boardData.js";
import { CONTACTS, PAD_SHOTS } from "../src/scorer/shots.js";
import { wagonAnalysis } from "../src/scorer/wagonAnalysis.mjs";
import { PadOpening, openingTitle, openingWords } from "../src/scorer/padOpening.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);
const src = (f) => readFileSync(new URL(`../src/scorer/${f}`, import.meta.url), "utf8");

// ── A hook driver: Pad rendered as React would, its state kept between renders ──
const Dispatcher = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
// `effects`: run useEffect after each render (deps compared), for PadOpening,
// whose effects decide what is announced and where focus goes; Pad's effects
// move the page and are not run. A host element's ref is given the drawn node,
// whose focus() is recorded as `focused`.
function drive(Comp, props, { effects = false } = {}) {
  const store = new Map();
  let tree = null, pending = [], dirty = false, focused = null;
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
          return [slots[k], (v) => { slots[k] = typeof v === "function" ? v(slots[k]) : v; dirty = true; }]; },
        useRef: (init) => { const k = i++; if (!(k in slots)) slots[k] = { current: init }; return slots[k]; },
        useEffect: (f, deps) => { const k = i++;
          if (!effects) return;
          const was = slots[k];
          if (!was || !deps || deps.some((d, j) => !Object.is(d, was.deps[j]))) { slots[k] = { deps: deps ?? [] }; pending.push(f); } },
        useLayoutEffect: () => { i++; },
        useMemo: (f) => { i++; return f(); }, useCallback: (f) => { i++; return f; },
        useContext: (c) => c._currentValue,
      };
      let out;
      try { out = el.type(el.props); } finally { Dispatcher.current = prev; }
      const drawn = expand(out, at);
      if (drawn && typeof drawn === "object" && !Array.isArray(drawn)) drawn.from ??= el.props;
      return drawn;
    }
    const kids = el.props?.children;
    const node = { type: el.type, props: { ...el.props, children: kids === undefined ? undefined : expand(kids, `${path}/${String(el.type?.toString?.() ?? el.type)}`) },
      focus() { focused = node; } };
    if (el.ref && typeof el.ref === "object") el.ref.current = node;
    return node;
  };
  const render = () => {
    for (let n = 0; n < 10; n++) {
      dirty = false; pending = [];
      tree = expand(h(Comp, props), "root");
      for (const f of pending) f();
      if (!dirty) break;
    }
    return api;
  };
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
    /** The props of the component that drew this element, where it is a function's root. */
    at: (id) => find(id)?.from,
    tap: (id) => { const n = find(id); if (!n?.props?.onClick) throw new Error(`no key ${id}`); taps++; n.props.onClick(); return render(); },
    get taps() { return taps; },
    get focused() { return focused?.props?.["data-testid"] ?? null; },
    rerender: (next = {}) => { props = { ...props, ...next }; return render(); },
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
    onExtraWicket: spy("extraWicket"), onUndo: spy("undo"), guard: () => true, undoWhat: null, ...extra });
  return { p, calls };
};
const basicCall = (key) => {
  const { p, calls } = padWith({ basic: true });
  p.tap(key);
  return calls[0];
};

// ── What the pad recorded before the one screen, for the same choices ──
const POINT = placementFromTap({ angle: 305, radius: 0.82, batHand: "R" });
const SHOTS = PAD_SHOTS.map((s) => s.id);
/**
 * What the pad records for three answers (Kameel, 27 Dec 2026), written out here and not read from the pad:
 * runs off a miss or a ball left are byes, off the pads leg byes; a place with nothing said of the bat was hit clean.
 */
const wants = (kind, shot, met, place, v) => {
  const left = shot === "leave", past = left || met === "beat";
  const type = v <= 0 ? "run" : met === "body" ? "LB" : past ? "B" : "run";
  const none = (reason) => ({ theta: null, radius: null, placementSource: null, placementNull: reason, closePosition: null, captureProfile: "full", seg: null, zone: null });
  const at = past ? none("no_contact") : place === "none" ? none(met === "body" ? "no_contact" : "not_applicable") : POINT;
  return ballEvent({ type, value: v, shot, bowlerApproach: kind === "pro" ? "Over the wicket" : null, freeHit: false, ...crease, ...at, contact: left ? null : met ?? "middle" });
};
/** The field's own onPlace, as the wheel calls it when the finger lifts. */
const placeOn = (p) => { const walk = (n) => { if (Array.isArray(n)) { for (const c of n) { const f = walk(c); if (f) return f; } return null; } if (!n || typeof n !== "object") return null;
  if (n.props?.["data-testid"] === "wagon-capture") return n; return walk(n.props?.children); };
  return walk(p.find("area-field")); };
const asPro = ([type, value, shot = null, , , placement]) =>
  ballEvent(deliveryOf({ type, value, shot, approach: "Over the wicket", freeHit: false, crease, seg: null, zone: null, placement }));
const PRO = { approach: "Over the wicket", onApproach() {}, onMore() {} };

group("A1. One space that moves on by itself: Shot, Field, Runs");
{
  const { p, calls } = padWith();
  const foot = ["key-wide", "key-noball", "key-byes", "key-legbyes", "key-dot", "key-undo"], step = () => p.attr("one-pad", "data-step");
  ok("it opens on the shot, every shot on it, nothing chosen", step() === 1 && SHOTS.length === 16 && SHOTS.every((s) => p.has(`shot-${s}`)) && p.attr("one-pad", "data-ball") === "new");
  ok("...and only the shot: no field and no runs beside it", !p.has("area-field") && !p.has("pad-runs"));
  p.tap("shot-drive");
  ok("a shot brings the field, and the strip says it", step() === 2 && p.has("area-field") && !p.has("pad-shots") && p.text("step-1-value") === "Drive" && foot.every((k) => p.has(k)));
  p.tap("area-none");
  ok("a place brings the runs, and the strip says both", step() === 3 && p.has("pad-runs") && !p.has("area-field") && p.text("step-1-value") === "Drive" && p.text("step-2-value") === "Didn’t travel" && foot.every((k) => p.has(k)));
  p.tap("run-1");
  ok("the runs score the ball and bring the shots back", calls.length === 1 && step() === 1 && p.attr("one-pad", "data-ball") === "new");
  p.tap("step-3");
  ok("ahead without choosing", step() === 3 && p.attr("one-pad", "data-ball") === "new");
  p.tap("step-1"); p.tap("shot-cut"); p.tap("area-none"); p.tap("step-1"); p.tap("shot-pull");
  ok("back to change the shot: what is answered is not asked again", step() === 3 && p.text("step-1-value") === "Pull" && p.text("step-2-value") === "Didn’t travel");
  p.tap("key-undo");
  ok("Undo takes back the last choice alone", step() === 2 && p.text("step-1-value") === "Pull" && !p.has("step-2-value") && calls.length === 1);
}

group("A2. The same choices, the same event, byte for byte, in either order");
{
  let n = 0; const differ = [];
  const check = (name, got, want) => { n++; if (!same(got, want)) differ.push(name); };
  for (const kind of ["full", "pro"]) for (const shot of [null, ...SHOTS]) for (const met of [null, ...CONTACTS.map((c) => c.id)]) for (const place of ["point", "none"]) for (const first of ["shot", "place"])
    for (const v of kind === "pro" ? [0, 1, 4, 5] : [0, 1, 4]) {
      if (shot === "leave" && (met || first === "place")) continue;   // a ball left has nothing more to ask
      const { p, calls } = padWith(kind === "pro" ? { pro: PRO } : {});
      // A point needs a screen to be tapped; the field's own answer is given to the step here.
      const where = () => { if (met) p.tap("step-2"), p.tap(`met-${met}`); if (met === "beat") return; p.tap("step-2");
        if (place === "none") p.tap("area-none"); else { p.at("area-field").onArea(POINT); p.rerender(); } };
      if (first === "place") { where(); p.tap("step-1"); }
      if (shot) p.tap(`shot-${shot}`);
      if (first === "shot" && shot !== "leave") where();
      p.tap("step-3"); p.tap(`run-${v}`);
      check(`${kind} ${shot} ${met} ${place} ${first} ${v}`, (kind === "pro" ? asPro : asEngine)(calls[0][1]), wants(kind, shot, met, place, v));
    }
  ok(`${n} balls, each the three answers and no more`, n > 2000 && differ.length === 0, differ.slice(0, 5));
  ok("the comparison can fail: a ball off the pads is not one off the bat", !same(wants("full", "drive", "body", "point", 1), wants("full", "drive", null, "point", 1)));
  ok("the field hands on the whole point, unsnapped", !!placeOn(padWith({ preset: { step: 2 } }).p) && /onPlace=\{\(p\) => \{ setPreview\(null\); if \(!onPitch\(p\)\) onArea\(p\); \}\}/.test(src("pad.jsx"))
     && /onArea=\{\(a\) => \{ setArea\(a\); if \(met === "beat"\) setMet\(null\); on\(STEP\.RUNS\); \}\}/.test(src("pad.jsx")));
}
{
  // Nothing chosen: Basic Scoring's ball.
  for (const [mine, basic] of [["run-1", "run-1"], ["run-4", "run-4"], ["run-6", "run-6"], ["run-0", "run-0"], ["key-dot", "key-dot"]]) {
    const { p, calls } = padWith(); p.tap("step-3"); p.tap(mine);
    const e = asEngine(calls[0][1]);
    ok(`${mine} with nothing chosen is Basic's`, same(e, asEngine(basicCall(basic)[1])) && e.placementSource === null && e.contact === null && e.placementNull === (mine === "run-0" ? PLACEMENT_NULL.NOT_APPLICABLE : mine === "key-dot" ? PLACEMENT_NULL.NO_CONTACT : PLACEMENT_NULL.NOT_REQUIRED) && e.captureProfile === CAPTURE_PROFILE.QUICK, e);
  }
  // Nought is not a dot, and which it was is read from the ball.
  const of = (...taps) => { const { p, calls } = padWith(); for (const t of taps) p.tap(t); return asEngine(calls[0][1]); };
  const mark = (...taps) => boardBall(of(...taps));
  ok("the 0 is a ring with 0, in both ways of scoring; the Dot is the dot", mark("step-3", "run-0") === "0" && mark("key-dot") === "·"
     && boardBall(asEngine(basicCall("run-0")[1])) === "0" && boardBall(asEngine(basicCall("key-dot")[1])) === "·");
  ok("Dot with a shot in hand is that shot, missed", of("shot-cut", "key-dot").contact === "beat" && mark("shot-cut", "key-dot") === "·");
  ok("Dot with nothing in hand claims nothing of the bat", of("key-dot").contact === null && of("key-dot").shot === null);
  ok("Dot with a place in hand is the 0", mark("shot-cut", "area-none", "key-dot") === "0" && of("shot-cut", "area-none", "key-dot").contact === "middle");
  ok("Left goes straight to the runs; Dot after it is a ball left", of("shot-leave", "key-dot").shot === "leave" && of("shot-leave", "key-dot").contact === null && mark("shot-leave", "run-0") === "·");
  ok("runs off a miss are byes, off the pads leg byes, and the step says so", of("shot-drive", "met-beat", "run-2").type === "B" && of("shot-drive", "met-body", "area-none", "run-1").type === "LB"
     && (() => { const { p } = padWith(); p.tap("shot-drive"); p.tap("met-beat"); return /byes/.test(p.text("runs-note")); })());
  ok("an edge, chosen and taken back, is a clean hit", of("shot-drive", "met-top_edge", "met-top_edge", "area-none", "run-1").contact === "middle");
  ok("Undo takes back the last thing said: where, then how, then the shot", (() => { const { p } = padWith(); p.tap("shot-drive"); p.tap("met-top_edge"); p.tap("area-none"); const said = [];
    for (let k = 0; k < 3; k++) { said.push(p.text("key-undo-what")); p.tap("key-undo"); } return said.join() === "Didn’t travel,Top edge,Drive" && p.attr("one-pad", "data-ball") === "new"; })());
  // A shot and no place, or a place and no shot, blocks nothing.
  const { p, calls } = padWith(); p.tap("shot-drive"); p.tap("step-3"); p.tap("run-2");
  const e = asEngine(calls[0][1]);
  ok("a shot with no place is recorded, its place not required", calls.length === 1 && e.shot === "drive" && e.value === 2 && e.placementSource === null && e.placementNull === PLACEMENT_NULL.NOT_REQUIRED, e);
  ok("...and the next ball starts with nothing chosen", p.attr("one-pad", "data-ball") === "new");
}
for (const taps of [["key-wide", "extra-run-1"], ["key-noball", "nb-type-height", "nb-runs-leg_byes", "extra-run-2"], ["key-wide", "extra-wicket", "extra-run-0"], ["key-byes", "extra-run-2"], ["key-legbyes", "extra-run-3"]]) {
  const run = (o) => { const { p, calls } = padWith(o); for (const t of taps) p.tap(t); return JSON.stringify(calls); };
  ok(`${taps.join(", ")}: one call, the same in every way of scoring`, run({}) === run({ basic: true }) && run({}) === run({ pro: PRO }) && JSON.parse(run({})).length === 1, run({}));
}
ok("the engine passes the pad's call on as commitBall(type,value,shot,seg,zone,null,placement)",
   /const onCommitDetailed=\(type,value,shot,seg,zone,placement\)=>\{\s*if\(!guardReady\(\)\)return;\s*commitBall\(type,value,shot,seg,zone,null,placement\);/.test(src("engine.jsx")));
ok("...and full capture's with the bowler's approach", /const onProCommit=[^}]*commitBall\(type,value,shot,null,null,plain\?null:hubApproach,placement\);/.test(src("engine.jsx")));

group("A3. The charts count it as not placed");
{
  const { p, calls } = padWith();
  for (const v of [1, 4]) { p.tap("step-3"); p.tap(`run-${v}`); await new Promise((r) => setTimeout(r, 450)); }   // two balls, not a double tap
  const log = [...start("full"), ...calls.map((c) => asEngine(c[1]))];
  const folded = deriveInnings(log);
  const balls = folded.ballLog.filter((b) => b.type === BALL_TYPE.RUN || b.type === "run");
  ok("two balls on the log, 5 runs", folded.runs === 5 && balls.length === 2, folded.runs);
  const ev = placementEvidence(balls, { need: PLACEMENT_FIELD.POINT, declared: "full" });
  ok("a full innings: both carried no point — missing, not drawn, not 'never asked for'", ev.n === 0 && ev.missing === 2 && ev.notCaptured === 0, ev);
  const wa = wagonAnalysis(balls);
  ok("the wagon analysis: both unplaced, no area credited", wa.excluded.unplaced === 2 && wa.sides.total === 0 && wa.areas.every((a) => a.runs === 0), wa.excluded);
}

group("A4. Undo, the double tap, the readiness gate");
{
  const { p, calls } = padWith({ undoWhat: "4 to R Pillay" });
  ok("one Undo, naming the last thing in the book", p.text("key-undo-what") === "4 to R Pillay");
  p.tap("shot-drive"); p.tap("key-undo");
  ok("part-way through a ball it takes back what was chosen, and nothing else", p.attr("one-pad", "data-ball") === "new" && calls.length === 0);
  p.tap("key-undo");
  ok("...and then the last thing in the book", calls.length === 1 && calls[0][0] === "undo");
}
{
  const { p, calls } = padWith();
  p.tap("key-dot"); p.tap("key-dot");
  ok("two Dots in a blink are one ball, and it is said", calls.length === 1 && p.has("held-tap"));
  p.tap("held-tap-count");
  ok("...it was another ball: one more tap", calls.length === 2 && !p.has("held-tap") && JSON.stringify(calls[0][1].slice(0, 6)) === JSON.stringify(calls[1][1].slice(0, 6)), calls);
  p.tap("shot-cut"); p.tap("key-dot");
  ok("a Dot after a shot is a ball, however quick", calls.length === 3 && calls[2][1][2] === "cut");
}
{
  const { p: blocked, calls } = padWith({ guard: () => false });
  blocked.tap("shot-drive"); blocked.tap("step-3"); blocked.tap("run-4");
  ok("a pad that cannot score records nothing, and keeps what was chosen", calls.length === 0 && blocked.attr("one-pad", "data-ball") === "begun");
}

group("B1. The opening, while the pad reads the match");
{
  const cfg = { matchId: "m-1", team1: "1XI", team2: "Kearsney 1XI", homeLabel: "Westville Boys' High", live: true };
  const title = openingTitle(cfg);
  ok("the fixture by name, home first", /v Kearsney/.test(title) && /^Westville/.test(title), title);
  const w = openingWords(cfg);
  ok("Opening {Home} v {Away}. Reading the match from the server…", w.head === `Opening ${title}.` && w.body === "Reading the match from the server…", w);
  const html = renderToStaticMarkup(h(PadOpening, { cfg, onExit: () => {}, backTo: "Today" }));
  ok("a polite live region, drawn empty", /tabindex="-1" role="status" data-testid="pad-opening-words"[^>]*><\/div>/.test(html), html);
  const d = drive(PadOpening, { cfg, onExit: () => {}, backTo: "Today" }, { effects: true });
  ok("...still empty as it arrives", d.text("pad-opening-words") === "");
  await new Promise((r) => setTimeout(r, 5));
  d.rerender();
  ok("...and filled on the next tick, so it is announced", d.text("pad-opening-words") === `Opening ${title}.Reading the match from the server…`, d.text("pad-opening-words"));
  ok("no focus taken while it reads", d.focused === null);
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
  const f = drive(PadOpening, { cfg, failed: false, onRetry: () => { tried++; }, onExit: () => {} }, { effects: true });
  await new Promise((r) => setTimeout(r, 5));
  f.rerender({ failed: true });
  ok("it says so in plain words, in the same polite live region",
     f.text("pad-opening-words") === "Hilton 1XI v Kearsney 1XI did not open.The pad could not read this match. Try again, or go back.", f.text("pad-opening-words"));
  ok("focus goes to Try again", f.focused === "pad-opening-retry", f.focused);
  f.tap("pad-opening-retry");
  f.rerender({ failed: false });
  ok("Try again: focus goes to the words saying it is opening again, Try again gone",
     f.focused === "pad-opening-words" && !f.has("pad-opening-retry") && /^Opening /.test(f.text("pad-opening-words")) && f.attr("pad-opening-words", "tabIndex") === -1, f.focused);
  f.rerender({ failed: true }); f.rerender({ failed: false });
  ok("...only after Try again: a failure cleared without it moves no focus", f.focused === "pad-opening-retry", f.focused);
  tried = 0;
  ok("Try again and Back, each 44px", /data-testid="pad-opening-retry"[^>]*style="[^"]*min-height:44px[^"]*"[^>]*>Try again</.test(html)
     && /data-testid="pad-opening-exit"[^>]*aria-label="Back to Today: leave the scorer"[^>]*style="[^"]*min-height:44px[^"]*"[^>]*>Back to Today</.test(html), html);
  const d = drive(PadOpening, { cfg, failed: true, onRetry: () => { tried++; }, onExit: () => { left++; } });
  d.tap("pad-opening-retry"); d.tap("pad-opening-exit");
  ok("each does what it says", tried === 1 && left === 1);
}

group("B3. The engine: a live fixture opens on it; practice and the rest as before");
{
  const eng = src("engine.jsx");
  ok("a live fixture (and the demo) starts on \"opening\"; otherwise practice or setup, as before",
     /useState\(demo\|\|isLiveFixture\(resume\?\.cfg\)\?"opening":homeOnly&&padEntry\?\.start==="pilot"\?"practice":"setup"\)/.test(eng));
  ok("live is the one test the pad already used", /const isLiveFixture=\(cfg\)=>cfg\?\.live===true&&!!cfg\?\.matchId&&!isPracticeId\(cfg\.matchId\);/.test(eng)
     && /const fixtureLive = isLiveFixture\(resume\?\.cfg\);/.test(eng));
  ok("hydration moves it to the match, as it moved the start screen", /setScreen\("match"\);\s*hydratedRef\.current = true;\s*hydration\.current\.done\(\);\s*\}\)\(\)\.catch/.test(eng));
  ok("a failure is said only for a live fixture; every other pad's is thrown as before",
     /\.catch\(\(err\) => \{[\s\S]{0,300}if \(!fixtureLive\) throw err;\s*if \(cancelled\) return;[\s\S]{0,120}setOpenFailed\(true\);/.test(eng));
  ok("Try again re-runs the reading", /\}, \[openTry\]\);/.test(eng) && /onRetry=\{\(\)=>\{setOpenFailed\(false\);setOpenTry\(t=>t\+1\);\}\}/.test(eng));
  ok("the opening is drawn with the way back while it reads", /if\(screen==="opening"\)return \(<><GS\/>\{!openFailed&&<ExitBar onExit=\{onExit\} to=\{backTo\}\/>\}<PadOpening cfg=\{resume\?\.cfg\} failed=\{openFailed\}/.test(eng));
  ok("the start screen's offers wait for the start screen", /if\(screen!=="setup"\)return undefined;/.test(eng));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
