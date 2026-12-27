/**
 * The pad's premium-feel items (SCRBRD-100, "Left, on the pad").
 *
 *   1. EVERY EXTRA IS THE EVENT IT WAS. An extra is two taps now — its kind
 *      on the strip, then its runs. Each one is built both ways, byte for
 *      byte: the way the pad recorded it before (the old pad's call into the
 *      engine, through the engine's delivery code as it stood at 0f31ee0,
 *      copied below as LEGACY), and the way it records it now (extraCall()
 *      in extras.js, through delivery.js, which that code moved to). Every
 *      kind, every run the pad offers, a free hit and not, the pro hub's
 *      approach and shot left over, on Basic Scoring, the idle three-phase
 *      pad and the outcome phase. A wide with runs has no one-tap path
 *      before; its "before" is the engine's own onScore("Wd", n), the same
 *      commitBall. The engine's wiring from each call to its builder is read
 *      from engine.jsx and pad.jsx, so a test that passed with the wiring
 *      changed underneath it cannot happen.
 *   2. The new-over prompt lists the likely bowler first — the one who
 *      bowled the over before last, when the Laws let him — then the rest of
 *      the rotation as they first bowled, then those who have not; anyone
 *      the Laws refuse stays, unavailable, with the reason in words (and a
 *      refusal code this build has never seen is honoured, as the Laws
 *      batch's suspended bowler will be). The new-batter prompt lists the
 *      batting order's next name first.
 *   3. Undo says what it will take back, in words, with names from the
 *      fold and never an id.
 *   4. The pad as drawn: the 0 and the Dot, the one by the strip, the extras on the
 *      strip, undo's label, the haptic tick off under reduced motion.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/pad-feel.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  deriveInnings, inningsStart, batters, bowler, ball, penalty, retire, lawsRefusal, lastUndoableIndex,
  ball as ballEvent, noPlacement, NO_CONTACT_SHOTS, PLACEMENT_NULL, PLACEMENT_SOURCE, CAPTURE_PROFILE,
  BALL_TYPE, REFUSAL_TEXT,
} from "@scrbrd/scoring";
import { shortRunEvents } from "../src/scorer/penalty.js";
import { deliveryEvents, noBallEvent, extraWicketEvent } from "../src/scorer/delivery.js";
import { winsOnCall } from "../src/scorer/extras.js";
import { chaseOvers } from "../src/scorer/opening.js";
import { deriveInnings as foldInnings, inningsStart as startOf, revision as revise } from "@scrbrd/scoring";
import { TAP_GAP_MS, isSecondTap, landedAt } from "../src/scorer/tapGuard.js";
import { EXTRAS, extraCall, NB_TYPES, NB_FROM } from "../src/scorer/extras.js";
import { bowlerChoices, batterChoices, undoWords, unavailableWords, noClause } from "../src/scorer/prompts.js";
import { hapticTick, setHapticOn, HAPTIC_KEY } from "../src/scorer/haptic.js";
import { Pad, asksOneTap } from "../src/scorer/pad.jsx";
import { PadClosed, PadKeys, closedReason, closedWords } from "../src/scorer/padClosed.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const src = (f) => readFileSync(join(ROOT, f), "utf8");

// A fixed clock: an event's clientTs is Date.now() when it is built.
const realNow = Date.now;
Date.now = () => 1790000000000;

const UUID = "0b7c2d5e-1f3a-4b6c-9d8e-7f6a5b4c3d2e";
const SQ = [["a1", "R Pillay"], ["a2", "D Erasmus"], ["a3", "S Mokoena"], ["a4", "T Dlamini"], ["a5", "J Botha"], ["a6", "L Naidoo"], [UUID, UUID]]
  .map(([id, name]) => ({ id, name }));
const BW = [["b1", "K Naidoo"], ["b2", "M Botha"], ["b3", "P Ngcobo"], ["b4", "T van Rooyen"], ["b5", "L Govender"]].map(([id, name]) => ({ id, name }));
const open = () => [
  inningsStart({ battingTeam: "Hilton", bowlingTeam: "Kearsney", squad: SQ, bowlingSquad: BW, overs: 20 }),
  batters({ striker: "a1", nonStriker: "a2" }),
  bowler({ bowler: "b1" }),
];
const run = (v) => ball({ type: BALL_TYPE.RUN, value: v });
const over = (by, balls = [0, 0, 0, 0, 0, 0]) => [bowler({ bowler: by }), ...balls.map(run)];

// ── LEGACY: the pad's delivery code at 0f31ee0, as it was ──────────────
// engine.jsx commitBall()'s event, and the no-ball sheet's confirm.
const legacyCrease = (i) => ({ striker: i?.striker ?? null, nonStriker: i?.nonStriker ?? null, bowler: i?.bowler ?? null });
function legacyCommitBall({ curIn, before, freeHit }, type, value, shot, seg, zone, approach, placement, { shortRun = false } = {}) {
  const place = placement ?? (seg != null
    ? { seg, zone, placementSource: PLACEMENT_SOURCE.SECTOR, captureProfile: CAPTURE_PROFILE.STANDARD }
    : noPlacement(
        NO_CONTACT_SHOTS.has(shot) ? PLACEMENT_NULL.NO_CONTACT : PLACEMENT_NULL.NOT_REQUIRED,
        CAPTURE_PROFILE.QUICK));
  const delivery = {
    type, value, shot, bowlerApproach: approach || null, freeHit,
    ...legacyCrease(before),
    ...place,
  };
  return shortRun ? shortRunEvents(curIn, delivery) : [ballEvent(delivery)];
}
function legacyNoBall({ inn, selShot, selSeg }, nbType, runs, nbRuns) {
  return [ballEvent({ type: "Nb", value: runs, shot: selShot,
    seg: selSeg?.seg ?? null, zone: selSeg?.zone ?? null, nbType, ...(nbRuns ? { nbRuns } : {}),
    ...legacyCrease(inn) })];
}
// The old pad's calls, as pad.jsx made them at 0f31ee0, into the engine as it
// was: Strip onWide → onWide() → commitBall("Wd",0,…,hubApproach); the engine's
// onScore("Wd",n) → commitBall("Wd",n,…,hubApproach); the no-ball sheet's
// onConfirm(type, runs, runs > 0 ? whose : null); Basic Scoring's byes
// (basicExtra → onCommitDetailed(t,n,null,null,null)) and the outcome phase's
// (commitExtra → onCommitDetailed(t,n,shot,seg,zone)) → commitBall(…,null).
const LEGACY = {
  wide: (st, n) => legacyCommitBall(st, "Wd", n, null, null, null, st.hubApproach),
  noBall: (st, type, n, from) => legacyNoBall(st, type, n, n > 0 ? from : null),
  basicBye: (st, t, n) => legacyCommitBall(st, t, n, null, null, null, null),
  outcomeBye: (st, t, n, shot, area) => legacyCommitBall(st, t, n, shot, area?.seg ?? null, area?.zone ?? null, null),
};

// ── NOW: the pad's second tap, through the engine's wiring, to delivery.js ──
const ENGINE = {
  wide: (st, runs) => deliveryEvents({ curIn: st.curIn, before: st.before, freeHit: st.freeHit, type: "Wd", value: runs,
    shot: null, seg: null, zone: null, approach: st.hubApproach }),
  noBall: (st, nbType, runs, nbRuns, notBoundary = false) => [noBallEvent({ inn: st.inn, nbType, runs, nbRuns, selShot: st.selShot, selSeg: st.selSeg, notBoundary })],
  commit: (st, type, value, shot, seg, zone) => deliveryEvents({ curIn: st.curIn, before: st.before, freeHit: st.freeHit, type, value,
    shot, seg, zone, approach: null }),
};
const now = (st, kind, n, pad) => {
  const call = extraCall(kind, n, pad);
  return ENGINE[call.to](st, ...call.args);
};
const bytes = (evs) => JSON.stringify(evs);

group("1. Every extra, both ways: the same bytes");
{
  const evs = [...open(), run(1), run(0), run(4)];
  const inn = deriveInnings(evs);
  const states = [];
  for (const freeHit of [false, true]) for (const hubApproach of [null, "over"]) for (const sel of [false, true]) {
    states.push({ curIn: 0, before: inn, inn, freeHit, hubApproach,
      selShot: sel ? "drive" : null, selSeg: sel ? { seg: 3, zone: "outer" } : null });
  }
  let compared = 0;
  const differ = [];
  const same = (label, a, b) => { compared++; if (bytes(a) !== bytes(b)) differ.push(`${label}: ${bytes(a).slice(0, 120)} ≠ ${bytes(b).slice(0, 120)}`); };
  const extra = (k) => EXTRAS.find((x) => x.kind === k);
  for (const st of states) {
    for (const basic of [true, false]) {
      // A wide: the old one-tap wide is runs 0; with runs, the engine's own onScore("Wd", n).
      for (const n of extra("Wd").runs) same(`wide ${n} basic=${basic}`, LEGACY.wide(st, n), now(st, "Wd", n, { basic }));
      // A wide mid-ball, after a shot and an area: it drops them, as it always did.
      same("wide mid-ball", LEGACY.wide(st, 0), now(st, "Wd", 0, { basic: false, shot: "pull", area: { seg: 5, zone: "boundary" } }));
      // A no-ball: every type, every run, whose the runs are.
      for (const t of NB_TYPES) for (const f of NB_FROM) for (const n of extra("Nb").runs) {
        same(`no-ball ${t.id} ${n} ${f.id}`, LEGACY.noBall(st, t.id, n, f.id), now(st, "Nb", n, { basic, nb: { type: t.id, from: f.id } }));
      }
    }
    // Byes and leg byes: Basic Scoring's, the idle three-phase pad's (nothing
    // chosen: Basic Scoring's call), and the outcome phase's with its shot and area.
    for (const k of ["B", "LB"]) for (const n of extra(k).runs) {
      same(`${k} ${n} basic`, LEGACY.basicBye(st, k, n), now(st, k, n, { basic: true }));
      same(`${k} ${n} idle three-phase`, LEGACY.basicBye(st, k, n), now(st, k, n, { basic: false, shot: null, area: null }));
      for (const [shot, area] of [["missed", null], ["padded", { seg: 2, zone: "inner" }], ["drive", { seg: 0, zone: "boundary" }]]) {
        same(`${k} ${n} outcome ${shot}`, LEGACY.outcomeBye(st, k, n, shot, area), now(st, k, n, { basic: false, shot, area }));
      }
    }
  }
  console.log(`  (${compared} extras built both ways; ${differ.length} differ)`);
  ok(`${compared} extras built both ways: byte-identical`, compared > 400 && differ.length === 0, differ.slice(0, 2).join(" | "));
  // The same, the other way round: something that is NOT the old event does not pass.
  const st = states[0];
  ok("...and the comparison can fail: a wide of 1 is not the old one-tap wide", bytes(LEGACY.wide(st, 0)) !== bytes(now(st, "Wd", 1, {})));
  ok("...nor a no-ball whose runs were said to be byes with no runs taken, written as byes",
     bytes(LEGACY.noBall(st, "front_foot", 0, "byes")) === bytes(now(st, "Nb", 0, { nb: { type: "front_foot", from: "byes" } }))
     && !("nbRuns" in now(st, "Nb", 0, { nb: { type: "front_foot", from: "byes" } })[0]));
  // The short run and a sector through commitBall, the same code moved.
  for (const shortRun of [false, true]) {
    const a = legacyCommitBall(st, "run", 0, "drive", 4, "outer", "round", undefined, { shortRun });
    const b = deliveryEvents({ curIn: 0, before: st.before, freeHit: st.freeHit, type: "run", value: 0, shot: "drive", seg: 4, zone: "outer", approach: "round", shortRun });
    ok(`commitBall's events, moved to delivery.js, are the same${shortRun ? " for a short run" : ""}`, bytes(a) === bytes(b));
  }

  // The wiring the comparison assumes is the wiring the pad and the engine have.
  const eng = src("apps/web/src/scorer/engine.jsx"), pad = src("apps/web/src/scorer/pad.jsx");
  ok("engine: recordWide(runs) is commitBall(\"Wd\",runs,null,null,null,hubApproach)",
     /const recordWide=\(runs\)=>\{\s*if\(!guardReady\(\)\)return;\s*commitBall\("Wd",runs,null,null,null,hubApproach\);/.test(eng));
  // Full capture's extras are the pad's own two taps (26 Dec 2026): one pad, one pair of handlers, in every way of scoring.
  ok("engine: every way of scoring hands the pad the same wide, no-ball and wicket on an extra",
     (eng.match(/onWide=\{recordWide\} onNoBall=\{recordNoBall\} onExtraWicket=\{openExtraWicket\}/g) ?? []).length === 2);
  ok("engine: onCommitDetailed is commitBall(type,value,shot,seg,zone,null,placement)",
     /const onCommitDetailed=\(type,value,shot,seg,zone,placement\)=>\{\s*if\(!guardReady\(\)\)return;\s*commitBall\(type,value,shot,seg,zone,null,placement\);/.test(eng));
  // RECOGNITION R12 (P8): one more argument, false unless the scorer said
  // a four or six off the bat was all run.
  ok("engine: recordNoBall emits noBallEvent({inn,nbType,runs,nbRuns,selShot,selSeg,notBoundary})",
     /const recordNoBall=\(nbType,runs,nbRuns,notBoundary=false\)=>\{\s*const nb=noBallEvent\(\{inn,nbType,runs,nbRuns,selShot,selSeg,notBoundary\}\);\s*emit\(nb\);/.test(eng));
  ok("engine: the no-ball sheet confirms through the same recordNoBall, or — a wicket too — the wicket sheet",
     /<NoBallSheet\s+edition=\{lawsEdition\(\{innings,events\}\)\} freeHits=\{inn\?\.freeHits!==false\}\s+onConfirm=\{\(nbType,runs,nbRuns,wicket,notBoundary=false\)=>wicket\?openExtraWicket\("Nb",runs,nbType,nbRuns,notBoundary\):recordNoBall\(nbType,runs,nbRuns,notBoundary\)\}/.test(eng));
  // P8: a no-ball's four or six off the bat, all run. Untouched, the call and
  // its event are the ones above, byte for byte; said, the same event with
  // `boundary: false` and nothing else, and the fold's four or six goes.
  {
    const st = states[0];
    const said = (n, from = null) => now(st, "Nb", n, { nb: { type: "front_foot", from, notBoundary: true } });
    const asItWas = (n, from = null) => LEGACY.noBall(st, "front_foot", n, from);
    const strip = (/** @type {object} */ e) => { const { boundary, ...rest } = /** @type {any} */ (e); return rest; };
    ok("P8: a no-ball's four all run is the no-ball it was, with boundary: false and nothing else",
       said(4)[0].boundary === false && bytes([strip(said(4)[0])]) === bytes(asItWas(4)));
    ok("...a six too", said(6)[0].boundary === false && bytes([strip(said(6)[0])]) === bytes(asItWas(6)));
    ok("...but no other runs, and never byes or leg byes: those are the events they were",
       [0, 1, 2, 3, 5].every((n) => bytes(said(n)) === bytes(asItWas(n)))
       && bytes(said(4, "byes")) === bytes(asItWas(4, "byes")) && bytes(said(4, "leg_byes")) === bytes(asItWas(4, "leg_byes")));
    ok("...and the call says it only then: three arguments otherwise, as before",
       extraCall("Nb", 4, { nb: { type: "front_foot", from: null } }).args.length === 3
       && extraCall("Nb", 4, { nb: { type: "front_foot", from: null, notBoundary: true } }).args[3] === true
       && extraCall("Nb", 3, { nb: { type: "front_foot", from: null, notBoundary: true } }).args.length === 3);
    const fold = (/** @type {any[]} */ evs) => deriveInnings([...open(), ...evs]);
    const keyed = fold(asItWas(4)).batsmen.find((b) => b.runs === 4);
    const allRun = fold(said(4)).batsmen.find((b) => b.runs === 4);
    ok("...the fold: the four off a no-ball keyed is a four; all run, the same runs and no four",
       keyed?.fours === 1 && allRun?.fours === 0 && fold(said(4)).runs === fold(asItWas(4)).runs);
    const nbw = extraWicketEvent({ inn: st.inn, extra: { type: "Nb", runs: 4, nbType: "front_foot", nbRuns: null, notBoundary: true },
      wicket: { dismissal: "run_out", fielder: null, dismissed: null, outAt: "bowler_end" } });
    ok("...and a wicket on it carries the same: the four all run, then the run out", nbw.boundary === false && nbw.dismissal === "run_out");
    ok("pad: the no-ball panel's toggle says it, and the wicket path passes it on",
       /data-testid="nb-not-boundary"/.test(pad) && /onExtraWicket\("Nb", n, nb\.type, n > 0 \? nb\.from : null, \.\.\.\(nbNotBoundary\(nb, n\) \? \[true\] : \[\]\)\)/.test(pad));
  }
  // A wicket on a wide or a no-ball (Law 22.9, 21.17): the same extra, byte
  // for byte, carrying the wicket — and nothing else changed.
  {
    const wk = { dismissal: "run_out", fielder: "S Mokoena", dismissed: "a2", outAt: "bowler_end" };
    // The fields in one order: ball() writes the wicket where it always sits.
    const byKey = (/** @type {object} */ o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
    for (const st0 of states) {
      const st = { ...st0, selShot: null, selSeg: null };
      const wd = extraWicketEvent({ inn: st.inn, extra: { type: "Wd", runs: 1 }, wicket: wk, freeHit: st.freeHit, approach: st.hubApproach });
      same("wide + wicket", [byKey({ ...LEGACY.wide(st, 1)[0], ...wk })], [byKey(wd)]);
      const nb = extraWicketEvent({ inn: st.inn, extra: { type: "Nb", runs: 2, nbType: "height", nbRuns: "byes" }, wicket: wk });
      same("no-ball + wicket", [byKey({ ...LEGACY.noBall(st, "height", 2, "byes")[0], ...wk })], [byKey(nb)]);
    }
    ok("a wicket on a wide or a no-ball is that extra's event, with the wicket on it", differ.length === 0, differ.slice(0, 2).join(" | "));
    ok("engine: the wicket sheet builds it through extraWicketEvent", /extraWicketEvent\(\{inn,extra:offExtra,freeHit,approach:hubApproach,/.test(eng));
    ok("pad: a wide or no-ball with the wicket key on goes to onExtraWicket", /onExtraWicket\("Nb", n, nb\.type, n > 0 \? nb\.from : null/.test(pad)
       && /onExtraWicket\("Wd", n\)/.test(pad) && /onExtraWicket=\{openExtraWicket\}/.test(eng));
  }
  ok("engine: commitBall builds through deliveryEvents with the engine's own state",
     /const evs=deliveryEvents\(\{curIn,before,freeHit,type,value,shot,seg,zone,approach,placement,shortRun,nbType,facesNext,disallowed,notInOver,notBoundary\}\);/.test(eng));
  ok("engine: the pad's wide and no-ball are those two", /onWide=\{recordWide\} onNoBall=\{recordNoBall\}/.test(eng));
  ok("pad: an extra's second tap dispatches extraCall() as named",
     /if \(call\.to === "wide"\) onWide\(\.\.\.call\.args\);\s*else if \(call\.to === "noBall"\) onNoBall\(\.\.\.call\.args\);\s*else onCommitDetailed\(\.\.\.call\.args\);/.test(pad)
     && /extraCall\(extra, n, \{ basic, shot, area: place, nb \}\)/.test(pad));
}

group("2. The new-over prompt: the likely bowler first");
{
  const roster = BW.map((b) => ({ ...b, role: "BOWL" }));
  // Overs: b1, b2, b1, b2, b3 — the sixth is next; b3 bowled the last one.
  const evs = [...open(), 0, 0, 0, 0, 0, 0].map((x) => (typeof x === "number" ? run(x) : x))
    .concat(over("b2"), over("b1"), over("b2"), over("b3"));
  const inn = deriveInnings(evs);
  const refuses = (id) => lawsRefusal({ innings: [inn], events: [evs] }, bowler({ bowler: id }));
  const c = bowlerChoices({ inn, roster, refuses });
  const order = c.rows.map((r) => `${r.id}${r.refusal ? "!" : ""}`).join(" ");
  ok(`the one who bowled the over before last is first and marked likely (${order})`, c.likelyId === "b2" && c.rows[0].id === "b2" && c.rows[0].likely);
  ok("...then the rest of the rotation as they first bowled, then those who have not",
     order === "b2 b1 b3! b4 b5", order);
  ok("...the last over's bowler stays in place, unavailable, in words", c.rows.find((r) => r.id === "b3").refusal === "consecutive_overs"
     && unavailableWords("consecutive_overs") === "Bowled the last over");
  ok("...and his figures ride along", c.rows[0].figures?.balls === 12 && c.rows.find((r) => r.id === "b4").figures === null);

  // A rule the Laws add later — a suspended bowler — is honoured without a line here.
  const suspended = (id) => (id === "b2" ? "bowler_suspended" : refuses(id));
  const s = bowlerChoices({ inn, roster, refuses: suspended });
  ok("a bowler the Laws refuse for any reason is not the likely one", s.likelyId === null && s.rows[0].id === "b1");
  ok("...he stays listed, unavailable, with the suspension in words",
     s.rows.find((r) => r.id === "b2").refusal === "bowler_suspended" && /suspended/.test(unavailableWords("bowler_suspended")));
  ok("...and a code this build does not know still reads in words", unavailableWords("a_code_from_a_later_build") === "Cannot bowl this over");
  ok("REFUSAL_TEXT's words are used where they exist, without a clause number",
     unavailableWords("mid_over_no_reason") === "Say injury or suspended first"
     && unavailableWords("same_batter_both_ends") === "The same batter was named at both ends"
     && noClause("the bowler was changed without saying why (Law 17.8.1)") === "the bowler was changed without saying why"
     && noClause("not two overs running, Law 17.8") === "not two overs running");
  ok("every REFUSAL_TEXT reason reads with no clause number",
     Object.keys(REFUSAL_TEXT).every((k) => !/\bLaws?\s*\d/.test(unavailableWords(k))));

  const first = deriveInnings([...open()]);
  const o = bowlerChoices({ inn: { ...first, bowlers: [] }, roster, refuses: () => null });
  ok("the opening bowler: nobody is likely, the squad in its order", o.likelyId === null && o.rows.map((r) => r.id).join() === "b1,b2,b3,b4,b5");
  const two = deriveInnings([...open(), ...[0, 0, 0, 0, 0, 0].map(run)]);
  ok("the second over: there is no over before last, so nobody is likely", bowlerChoices({ inn: two, roster, refuses: () => null }).likelyId === null);
  const mid = deriveInnings([...evs, run(0)]);
  ok("a change during an over: nobody is likely", bowlerChoices({ inn: mid, roster, refuses: () => null, midOver: true }).likelyId === null);
  // A change during the over before last: the one who finished it is the rotation.
  const swap = [...open(), ...[0, 0, 0].map(run), bowler({ bowler: "b4", reason: "injury" }), ...[0, 0, 0].map(run), ...over("b2")];
  const sw = deriveInnings(swap);
  ok("a change in the over before last: the one who finished it is likely",
     bowlerChoices({ inn: sw, roster, refuses: (id) => lawsRefusal({ innings: [sw], events: [swap] }, bowler({ bowler: id })) }).likelyId === "b4");
}

group("2. The new-batter prompt: the batting order's next name first");
{
  const bats = [{ id: "a1", status: "out" }, { id: "a2", status: "batting" }, { id: "a3", status: "batting" }, { id: "a5", status: "dnb" }];
  const c = batterChoices({ squad: SQ, batsmen: bats });
  ok(`next in the order is first and marked (${c.map((p) => `${p.pos}${p.next ? "*" : ""}`).join(" ")})`,
     c[0].id === "a4" && c[0].next && c.filter((p) => p.next).length === 1);
  ok("...then the rest in order, a did-not-bat included, nobody at the crease or out",
     c.map((p) => p.id).join() === ["a4", "a5", "a6", UUID].join() && c[0].pos === 4);
  ok("bare names read as names", batterChoices({ squad: ["X One", "X Two"], batsmen: [] })[0].name === "X One");
}

group("3. Undo says what it will take back");
{
  // As the pad records them: every event has an id (emit() stamps one).
  const evs = [...open(), run(4)].map((e, i) => ({ ...e, id: `e${i}` }));
  const inn = deriveInnings(evs);
  const words = (e, i = inn) => undoWords(e, i);
  const last = evs[lastUndoableIndex(evs)];
  ok(`a four ("Undo: ${words(last)}")`, words(last) === "4 to R Pillay");
  const at = { striker: "a2", nonStriker: "a1", bowler: "b1" };
  ok("a dot", words(ball({ type: "run", value: 0, ...at })) === "dot ball to D Erasmus");
  ok("a wide, and a wide with runs", words(ball({ type: "Wd", value: 0 })) === "wide" && words(ball({ type: "Wd", value: 2 })) === "wide and 2 runs");
  ok("a no-ball: alone, off the bat, byes, leg byes",
     words(ball({ type: "Nb", value: 0 })) === "no ball" && words(ball({ type: "Nb", value: 1, ...at })) === "no ball and 1 to D Erasmus"
     && words(ball({ type: "Nb", value: 2, nbRuns: "byes" })) === "no ball and 2 byes" && words(ball({ type: "Nb", value: 1, nbRuns: "leg_byes" })) === "no ball and 1 leg bye");
  ok("byes and leg byes", words(ball({ type: "B", value: 1 })) === "1 bye" && words(ball({ type: "LB", value: 3 })) === "3 leg byes");
  ok("a wicket", words(ball({ type: "W", dismissal: "caught", ...at })) === "wicket, D Erasmus caught");
  // A wicket on a wide or a no-ball (Law 22.9, 21.17): undo takes both, and says both.
  const stWd = words(ball({ type: "Wd", value: 0, dismissal: "stumped", ...at }));
  const roNb = words(ball({ type: "Nb", value: 1, dismissal: "run_out", dismissed: "a1", outAt: "striker_end", ...at }));
  ok(`a stumping off a wide, a run out off a no-ball ("${stWd}", "${roNb}")`,
     stWd === "wide, wicket, D Erasmus stumped" && roNb === "no ball and 1 run, wicket, R Pillay run out");
  const inAndOn = [...evs, ball({ type: "W", dismissal: "bowled" }), batters({ striker: "a3" }), ...[0, 0, 0, 0].map(run), bowler({ bowler: "b2" })];
  const io = deriveInnings(inAndOn);
  ok("a batter in, a bowler on", words(batters({ striker: "a3" }), io) === "S Mokoena in" && words(bowler({ bowler: "b2" }), io) === "M Botha to bowl");
  ok("penalty runs, a retirement", words(penalty({ runs: 5, toBattingTeam: false })) === "5 penalty runs to the fielding side"
     && words(retire({ batter: "a1", reason: "hurt" })) === "R Pillay retired hurt");
  const anon = deriveInnings([inningsStart({ battingTeam: "H", bowlingTeam: "K", squad: [{ id: UUID, name: UUID }, { id: "a2", name: "D Erasmus" }], bowlingSquad: BW }),
    batters({ striker: UUID, nonStriker: "a2" }), bowler({ bowler: "b1" }), run(2)]);
  const w = undoWords(ball({ type: "run", value: 2, striker: UUID }), anon);
  ok(`never an id: a player known only by one is "the batter" (${w})`, w === "2 to the batter" && !w.includes(UUID));
  const old = { ...run(6), id: "e-old" };
  const olderLog = [...open(), old];
  ok("an older ball with no striker on it: the fold's own log says who faced it",
     undoWords(old, deriveInnings(olderLog)) === "6 to R Pillay");
  ok("nothing to undo: no words", undoWords(null, inn) === null);
}

group("4. The pad as drawn");
{
  const inn = deriveInnings([...open(), run(4)]);
  const noop = () => {};
  const html = (props) => renderToStaticMarkup(h(Pad, { inn, onCommitDetailed: noop, onWicketCtx: noop, onWide: noop, onNoBall: noop, onUndo: noop, ...props }));
  const tall = (markup, id) => Number(new RegExp(`data-testid="${id}"[^>]*style="[^"]*min-height:(\\d+)px`).exec(markup)?.[1]
    ?? new RegExp(`style="[^"]*min-height:(\\d+)px[^"]*"[^>]*data-testid="${id}"`).exec(markup)?.[1]);
  const basic = html({ basic: true, undoWhat: "4 to R Pillay" });
  // How large each is drawn is the walk's to measure (browser-padfeel): the keys grow with the screen.
  ok("every run key and the wicket is 56 tall at least", ["run-1", "run-2", "run-3", "run-4", "run-6", "key-wicket"].every((k) => tall(basic, k) === 56));
  ok("Basic Scoring has the 0, he hit it, by the runs, and the Dot, it went past him, on the strip", (basic.match(/data-testid="run-0"/g) ?? []).length === 1 && /missed or left/.test(basic) && (basic.match(/data-testid="key-dot"/g) ?? []).length === 1);
  ok("the one is drawn in the last row, next to the strip, the wicket in the row above", basic.indexOf('data-testid="run-1"') > basic.indexOf('data-testid="run-6"')
     && basic.indexOf('data-testid="run-1"') < basic.indexOf('data-testid="pad-strip"')
     && basic.indexOf('data-testid="key-wicket"') < basic.indexOf('data-testid="run-1"'));
  ok("the four extras are on the strip, in order", /data-testid="pad-extras"[\s\S]*key-wide[\s\S]*key-noball[\s\S]*key-byes[\s\S]*key-legbyes/.test(basic));
  ok("...and the outcome keys no longer carry byes of their own", (basic.match(/data-testid="key-byes"/g) ?? []).length === 1);
  ok("undo's name and label say what it takes back", /aria-label="Undo: 4 to R Pillay"[^>]*data-testid="key-undo"|data-testid="key-undo"[^>]*aria-label="Undo: 4 to R Pillay"/.test(basic)
     && /data-testid="key-undo-what"[^>]*>4 to R Pillay</.test(basic));
  ok("with nothing to undo it says so", /aria-label="Undo: nothing to undo"/.test(html({ basic: true })));
  const three = html({ basic: false, undoWhat: "4 to R Pillay" });
  ok("the three-step pad opens on the shot alone, with the same foot", /data-testid="pad-shots"/.test(three) && !/data-testid="area-field"/.test(three) && !/data-testid="pad-runs"/.test(three) && /data-testid="pad-extras"/.test(three)
     && /data-testid="key-dot"/.test(three));
  const small = [...three.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1])).filter((n) => n < 12);
  ok("nothing on it under 12px", small.length === 0, small.join());
}

group("3b. A match that has closed: the keys off, Undo gone, the reason said (27 Nov 2026)");
{
  const inn = deriveInnings([...open(), run(1)]);
  const noop = () => {};
  const pad = (onUndo) => h(Pad, { inn, basic: false, onCommitDetailed: noop, onWicketCtx: noop, onWide: noop, onNoBall: noop, onUndo, undoWhat: "1 to R Pillay" });
  const st = { reason: "match_abandoned", rejected: 1 };
  const why = closedReason(st);
  const keys = renderToStaticMarkup(h(PadKeys, { off: !!why }, pad(why ? null : noop)));
  ok("the server's called off closes the pad", why === "match_abandoned");
  ok("...complete closes it too, a plain refusal does not", closedReason({ reason: "match_complete" }) === "match_complete"
     && closedReason({ reason: "lease_active" }) === null && closedReason(null) === null);
  ok("...and a Pilot Match called off on this phone", closedReason({ reason: null }, { pilotCalledOff: true }) === "match_abandoned");
  ok("the keys' fieldset is disabled", /<fieldset[^>]*disabled=""[^>]*data-testid="pad-keys"/.test(keys), keys.slice(0, 200));
  ok("...the extras and Dot are inside it", /data-testid="pad-keys"[\s\S]*key-wide[\s\S]*key-dot/.test(keys));
  ok("...and Undo is not there at all", !/key-undo/.test(keys));
  const live = renderToStaticMarkup(h(PadKeys, { off: false }, pad(noop)));
  ok("an open match: keys live, Undo there", !/<fieldset[^>]*disabled/.test(live) && /data-testid="key-undo"/.test(live));
  const said = renderToStaticMarkup(h(PadClosed, { reason: why, rejected: st.rejected, onOut: noop, outWords: "Back to Matches" }));
  ok("the reason beside the keys, in plain words", /This match was called off\. Scoring has closed\./.test(said), said);
  ok("...the ball not recorded, said what it means", /1 ball not recorded: the match was called off\. It is with the match-day lead for review\./.test(said), said);
  ok("...and one way out", (said.match(/<button/g) ?? []).length === 1 && /data-testid="pad-closed-out"[^>]*>Back to Matches</.test(said), said);
  ok("the pill's words for it", closedWords("match_abandoned", 1).pill === "1 not recorded" && closedWords("match_abandoned", 0).pill === null);
  const done = renderToStaticMarkup(h(PadClosed, { reason: "match_complete" }));
  ok("a complete match: its own words, the amendment road, no review line", /This match is complete\. Scoring has closed\./.test(done)
     && /amendment request/.test(done) && !/not recorded/.test(done));
  const small = [...said.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1])).filter((n) => n < 12);
  ok("nothing on it under 12px, the way out 44px tall", small.length === 0 && /data-testid="pad-closed-out"[^>]*style="[^"]*min-height:44px/.test(said), small.join());
}

group("4. The haptic tick: fire and forget, never under reduced motion");
{
  const calls = [];
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  let reduce = false;
  globalThis.matchMedia = (q) => ({ matches: reduce && /reduce/.test(q) });
  Object.defineProperty(globalThis, "navigator", { value: { vibrate: (ms) => { calls.push(ms); return true; } }, configurable: true });
  hapticTick();
  ok("a recorded ball: one 10 ms tick", calls.length === 1 && calls[0] === 10);
  reduce = true; hapticTick();
  ok("...none while the device asks for reduced motion", calls.length === 1);
  reduce = false; setHapticOn(false); hapticTick();
  ok("...none once switched off on the pad's menu, which is remembered", calls.length === 1 && store.get(HAPTIC_KEY) === "off");
  setHapticOn(true); hapticTick();
  ok("...and back on stores nothing", calls.length === 2 && !store.has(HAPTIC_KEY));
  Object.defineProperty(globalThis, "navigator", { value: { vibrate: () => { throw new Error("no"); } }, configurable: true });
  let threw = false;
  try { hapticTick(); } catch { threw = true; }
  ok("a device whose vibrate throws does not stop the pad", !threw);
  Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
  try { hapticTick(); } catch { threw = true; }
  ok("...nor one with none", !threw);
}

group("Runs first (redesign slice 3, question 1): how the pad asks, never what it records");
{
  ok("an innings that declared nothing opens on one tap a ball", asksOneTap(null) === true && asksOneTap(undefined) === true);
  ok("...and so does one declared quick", asksOneTap("quick") === true);
  ok("an innings declared full or standard asked for the shot and the field: the three phases",
     asksOneTap("full") === false && asksOneTap("standard") === false);
  ok("the menu's switch wins either way, for this innings",
     asksOneTap(null, false) === false && asksOneTap("full", true) === true && asksOneTap("quick", false) === false);
  // A one-tap ball is the call Basic Scoring always made: no shot, no
  // placement, the quick profile, and nothing else on the event.
  const st = deriveInnings(open());
  const [ev] = deliveryEvents({ curIn: 0, before: st, freeHit: false, type: "run", value: 4, shot: null, seg: null, zone: null, approach: null });
  ok("a one-tap four carries no shot and no field, rather than invented ones",
     ev.shot == null && ev.seg == null && ev.zone == null && ev.theta == null && ev.radius == null
       && ev.placementSource == null && ev.captureProfile === "quick" && ev.placementNull === "not_required", JSON.stringify(ev));
  const after = deriveInnings([...open(), ev]);
  ok("...and folds like any other ball: four to the striker, one legal ball",
     after.runs === 4 && after.balls === 1 && after.batsmen.find((b) => b.id === "a1")?.runs === 4);
  // The fixture's first innings declares quick on the innings_start it has
  // always written (no new event, no new field); Full or Standard chosen on
  // the opener sheet before the first ball is a later declaration, and wins.
  const SQ0 = { battingTeam: "Hilton", bowlingTeam: "Kearsney", squad: SQ, bowlingSquad: BW, overs: 20 };
  const quickStart = inningsStart({ ...SQ0, captureProfile: CAPTURE_PROFILE.QUICK });
  ok("the default is the quick profile on innings_start, its kind and fields as ever",
     quickStart.kind === "innings_start" && quickStart.captureProfile === "quick" && deriveInnings([quickStart]).declaredProfile === "quick");
  for (const p of ["full", "standard"]) {
    const chosen = deriveInnings([quickStart, inningsStart({ ...SQ0, captureProfile: p })]);
    ok(`...a ${p} choice after it, before the first ball, stays ${p}, and asks the three phases`,
       chosen.declaredProfile === p && asksOneTap(chosen.declaredProfile) === false);
  }
  const historic = deriveInnings([inningsStart(SQ0)]);
  ok("an innings that declared nothing still folds to null, and still opens on one tap",
     historic.declaredProfile === null && asksOneTap(historic.declaredProfile) === true);
  const dflt = deriveInnings([...[quickStart, batters({ striker: "a1", nonStriker: "a2" }), bowler({ bowler: "b1" })], ev]);
  const plain = deriveInnings([...open(), ev]);
  const strip = (/** @type {any} */ i) => { const { declaredProfile, ...rest } = i; return JSON.stringify(rest); };
  ok("...and the declaration changes nothing else the fold says", strip(dflt) === strip(plain) && dflt.declaredProfile === "quick");
  const engine = src("apps/web/src/scorer/engine.jsx");
  ok("both places a fixture's first innings opens declare what it asks, and quick when it asks nothing",
     engine.includes("captureProfile: askedRef.current ?? CAPTURE_PROFILE.QUICK,")
       && engine.includes("captureProfile:askedRef.current??CAPTURE_PROFILE.QUICK,"));
  // Pro mode (db/170; review S4): what the fixture asks is read fresh, from
  // the row the toss comes from when the pad opens and again when the toss is
  // answered, and the list's answer stands only with no row.
  ok("...read fresh: from the list at first, then the row at opening and at the toss",
     engine.includes("const askedRef = useRef(resume?.cfg?.captureProfile ?? null);")
       && engine.includes("askedRef.current = askedOf(row, askedRef.current);")
       && /const row=await liveFixtureRow\(match,2500\);\s*askedRef\.current=askedOf\(row,askedRef\.current\);\s*\}\s*openFirstInnings\(batsFirst\);/.test(engine)
       && engine.includes("const askedOf = (row, known) => (row ? (row.capture_profile ?? null) : (known ?? null));"));
  ok("the engine asks asksOneTap, with the menu's choice for this innings only",
     /const wayChosen=basicChoice\?\?keptChoice;\s*const basic=asksOneTap\(inn\?\.declaredProfile,wayChosen\?\.innings===curIn\?wayChosen\.basic:null\);/.test(engine));
}

Date.now = realNow;
{
  console.log("\nA double tap is one ball, and a real second ball is never lost");
  const finger = { pointerType: "touch", detail: 1 }, mouse = (/** @type {number} */ detail) => ({ pointerType: "mouse", detail });
  ok("the first ball of all is never a second tap", isSecondTap(null, 5, finger) === false);
  ok("a finger that lands again 120 ms after a ball is held", isSecondTap(1000, 1120, finger) === true);
  ok("...and one that lands 400 ms after is a ball", TAP_GAP_MS === 400 && isSecondTap(1000, 1400, finger) === false);
  ok("a browser that does not say what pressed is timed as a finger", isSecondTap(1000, 1120, { detail: 0 }) === true && isSecondTap(1000, 1120) === true);
  ok("a mouse's double click is held; two single clicks are two balls", isSecondTap(1000, 1120, mouse(2)) === true && isSecondTap(1000, 1120, mouse(1)) === false);
  ok("a touch that landed before the ball was recorded, and waited its turn, is held", isSecondTap(1000, 900, finger) === true);
  ok("a slow phone: two touches 90 ms apart, the second answered a second late, are one ball", isSecondTap(landedAt({ timeStamp: 5000 }, 5010), landedAt({ timeStamp: 5090 }, 6100), finger) === true);
  ok("...and two half a second apart, both answered late together, are two", isSecondTap(landedAt({ timeStamp: 5000 }, 6000), landedAt({ timeStamp: 5500 }, 6010), finger) === false);
  ok("a press that says no time, or one it can't have, landed now", landedAt({}, 700) === 700 && landedAt({ timeStamp: 0 }, 700) === 700 && landedAt({ timeStamp: 1.7e12 }, 700) === 700 && landedAt(null, 700) === 700);
}

{
  console.log("\nFive byes and five leg byes (one run and four overthrows)");
  for (const k of ["B", "LB"]) {
    const call = extraCall(k, 5, { basic: true, shot: null, area: null, nb: null });
    ok(`${k}: five is offered, last, and is one ball of five`, EXTRAS.find((x) => x.kind === k)?.runs.at(-1) === 5 && call?.to === "commit" && call.args[0] === k && call.args[1] === 5, call);
  }
}

{
  console.log("\nA wide or a no-ball that wins it offers nothing after the call (Law 16.5.1)");
  const at = (/** @type {number} */ runs, over = {}) => ({ runs, target: 7, complete: false, ...over });
  ok("one to win: the penalty is enough", winsOnCall(at(6)) === true);
  ok("...two to win: it is not, and the runs are asked", winsOnCall(at(5)) === false);
  ok("...no target, or the match over: never", winsOnCall(at(6, { target: null })) === false && winsOnCall(at(7, { complete: true })) === false);
  const Panel = (/** @type {any} */ inn) => renderToStaticMarkup(h(Pad, { inn, basic: true, preset: { extra: "Nb" }, onCommitDetailed() {}, onWicketCtx() {}, onWide() {}, onNoBall() {}, onExtraWicket() {}, onUndo() {}, guard: () => true }));
  const won = Panel(at(6)), more = Panel(at(5));
  ok("the no-ball panel then offers 0 alone, no wicket, and says why", /extra-run-0/.test(won) && !/extra-run-1|extra-wicket/.test(won) && /wins it/.test(won), won.length);
  ok("...and every run and the wicket when it is not enough", /extra-run-6/.test(more) && /extra-wicket/.test(more) && !/extra-wins/.test(more));
}

{
  console.log("\nThe chase after a cut first innings starts from its overs");
  const start = startOf({ innings: 0, battingTeam: "A", bowlingTeam: "B", overs: 50 });
  const cut = foldInnings([start, revise({ innings: 0, overs: 30, reason: "rain" })]);
  ok("cut from 50 to 30: the chase opens at 30, and says from what", JSON.stringify(chaseOvers(cut, 50)) === JSON.stringify({ overs: 30, cutFrom: 50 }), chaseOvers(cut, 50));
  ok("not cut: the match's overs, and nothing said", JSON.stringify(chaseOvers(foldInnings([start]), 50)) === JSON.stringify({ overs: 50, cutFrom: null }));
  ok("a chase already shorter keeps its own", chaseOvers(cut, 20).overs === 20);
}

{
  console.log("\nThe free-hit banner reads the fold");
  const src = readFileSync(new URL("../src/scorer/engine.jsx", import.meta.url), "utf8");
  ok("no second copy of the free hit is kept", !/setFreeHit\(/.test(src) && /const freeHit=!!inn\?\.freeHit&&!inn\.complete;/.test(src));
}

console.log(`\nPAD FEEL: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
