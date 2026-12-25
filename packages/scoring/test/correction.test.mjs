/**
 * A corrected older ball stands in the old one's place and every other ball
 * stays as it was bowled (correction.mjs).
 */
import * as S from "../src/index.mjs";
import { Pad, squadOf } from "./umpire-pad.mjs";
import { randomCorrection, card } from "./correction-logs.mjs";

let pass = 0, fail = 0;
/** @type {(n: string, c: unknown, detail?: unknown) => void} */
const ok = (n, c, d) => { if (c) pass++; else { fail++; if (fail < 12) console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const squads = [squadOf("A", 11), squadOf("B", 11)];
/** @param {any[]} log @param {any} ask @param {string} id */
const approve = (log, ask, id = "am") => {
  const r = /** @type {any} */ (S.planCorrection(log, {}, ask));
  return r.ok ? { ...r, log: [...log, ...S.correctionVoids(r.voids, id, "amendment")] } : r;
};
/** The ask, and the scorer's word on who faced next where he is asked for it. @param {any} c @param {any} [log] */
const asked = (c, log = c.log) => {
  /** @type {any} */ const ask = { target: c.target, ...(c.right ? { replacement: S.replacementFor(c.was, c.right) } : { neverBowled: true }) };
  const first = /** @type {any} */ (S.planCorrection(log, {}, ask));
  if (first.why !== "who_faced_next") return ask;
  const said = c.seen.flatMap((/** @type {Map<string, any>} */ m) => [...m]).find((/** @type {any} */ [k]) => first.next.endsWith(`:${k}`))[1];
  return { ...ask, facedNext: said.striker };
};
const diff = (/** @type {any} */ a, /** @type {any} */ b) => {
  if (a.result !== b.result) return { result: [a.result, b.result] };
  for (const [i, x] of a.innings.entries()) for (const k of Object.keys(x)) if (JSON.stringify(x[k]) !== JSON.stringify(b.innings[i]?.[k])) return { i, k, corrected: x[k], truth: b.innings[i]?.[k] };
  return null;
};

/** A no-ball given or taken away, or the free hit it gave spent or not, and a boy bowled off the ball after it: he was out, or he was not. @param {any} c */
const freeHitWicket = (c) => {
  const fair = (/** @type {any} */ b) => b != null && b.type !== "Wd" && b.type !== "Nb";
  if ((c.was.type === "Nb") === (c.right?.type === "Nb") && fair(c.was) === fair(c.right)) return false;
  for (const e of c.log.slice(c.log.findIndex((/** @type {any} */ x) => x.id === c.target) + 1)) {
    if (e.kind !== "ball") continue;
    if (e.type === "W") return true;
    if (e.type !== "Wd" && e.type !== "Nb") return false;
  }
  return false;
};

group("A. A thousand matches with one ball keyed wrong read, corrected, as if it had been keyed right");
{
  const seen = { asked: 0, longer: 0, shorter: 0, target: 0, early: 0, going: 0, never: 0, moved: 0 };
  for (let s = 1; s <= Number(process.env.CORRECTION_MATCHES ?? 1000); s++) {
    const c = /** @type {any} */ (randomCorrection(s * 7919, { squads, never: s % 5 === 0 }));
    const ask = asked(c);
    const r = approve(c.log, ask);
    if (!r.ok) {
      // The chase stopped at a win that was not one: nothing can make up the balls never bowled.
      const chase = /** @type {any} */ (S.deriveMatch(c.log).innings[1]);
      const fair = r.why === "still_going" ? chase.endReason === "target_reached"
        : r.why === "only_ball_of_its_over" || (r.why === "does_not_fit" && freeHitWicket(c));
      ok(`match ${s}: refused only where it must be`, fair, { why: r.why, text: r.text, key: c.key, was: [c.was.type, c.was.value], right: c.right, end: chase.endReason });
      if (r.why === "still_going") seen.going++;
      continue;
    }
    const got = S.deriveMatch(r.log), want = S.deriveMatch(c.truth), was = S.deriveMatch(c.log);
    const d = diff(card(got), card(want));
    ok(`match ${s}: the corrected card is the true one`, d == null, { d, key: c.key, was: [c.was.type, c.was.value], right: c.right });
    // The incremental fold, and the narration's, say the same.
    const view = new S.MatchFold(r.log, {}).view().innings;
    ok(`match ${s}: the server's running fold agrees`, view.every((x, i) => x.runs === got.innings[i].runs && x.balls === got.innings[i].balls && x.sealed === got.innings[i].sealed));
    const patches = r.voids.flatMap((/** @type {any} */ v) => Object.values(v.plan.patch));
    if (ask.facedNext) seen.asked++;
    if (patches.some((/** @type {any} */ p) => p.notInOver)) seen.longer++;
    if (patches.some((/** @type {any} */ p) => p.overCall === "over")) seen.shorter++;
    if (patches.some((/** @type {any} */ p) => p.target != null)) seen.target++;
    if (r.wonEarlier) seen.early++;
    if (!c.right) seen.never++;
    if (got.result?.text !== was.result?.text) seen.moved++;
    // The confirmed figures are kept beside the corrected ones.
    const seals = patches.filter((/** @type {any} */ p) => p.confirmed);
    ok(`match ${s}: a moved seal keeps what was confirmed`, seals.every((/** @type {any} */ p) => p.confirmedWas != null));
  }
  console.log("  ", JSON.stringify(seen));
  ok("every rule was met in the thousand", Object.values(seen).every((n) => n > 5), seen);
}

group("B. A second correction, of the same ball or another");
{
  let n = 0;
  for (let s = 1; s <= 300; s++) {
    const c = /** @type {any} */ (randomCorrection(s * 104729, { squads }));
    const r1 = approve(c.log, asked(c), "am1");
    if (!r1.ok) continue;
    // Put back as it was keyed: the match is the one it was.
    const back = { ...c, right: { type: c.was.type, value: c.was.value } };
    const ask = asked(back, r1.log);
    const r2 = approve(r1.log, ask, "am2");
    if (!r2.ok) { ok(`match ${s}: put back`, r1.wonEarlier || r2.why === "still_going", { why: r2.why, text: r2.text }); continue; }
    n++;
    const d = diff(card(S.deriveMatch(r2.log)), card(S.deriveMatch(c.log)));
    ok(`match ${s}: corrected and put back is as it was`, d == null, { d, key: c.key, was: [c.was.type, c.was.value], right: c.right });
  }
  ok("most could be put back", n > 200, n);
}

group("C. A wicket put right");
{
  const p = new Pad().runs(0, 1);
  p.must({ kind: "ball", type: "W", value: 0, dismissal: "run_out", dismissed: "A2" });
  const wicket = p.log[p.log.length - 1].id;
  const end = p.inn.striker == null ? "striker" : "nonStriker";
  p.must(S.batters({ [end]: "A3" }));
  p.runs(4, 0);
  const says = (/** @type {any} */ x) => S.replacementFor(p.log.find((e) => e.id === wicket), { type: "W", value: 0, dismissal: "run_out", ...x });
  const other = /** @type {any} */ (S.planCorrection(p.log, {}, { target: wicket, replacement: says({ dismissed: "A1" }) }));
  ok("the other boy was run out: who faced next has to be said, of the two who were in", other.why === "who_faced_next" && other.choices.map((/** @type {any} */ x) => x.id).sort().join() === "A2,A3", other);
  const r = approve(p.log, { target: wicket, replacement: says({ dismissed: "A1" }), facedNext: "A3" });
  const i = /** @type {any} */ (r.ok && S.deriveMatch(r.log).innings[0]);
  ok("A1 is out, A2 bats on, and the four is A3's", r.ok && i.batsmen.find((/** @type {any} */ b) => b.id === "A1").status === "out" && i.nonStriker === "A2" && i.batsmen.find((/** @type {any} */ b) => b.id === "A3").runs === 4, r);
  const none = /** @type {any} */ (S.planCorrection(p.log, {}, { target: wicket, replacement: { type: "run", value: 0 } }));
  ok("nobody was out, and yet a third boy batted: refused in words", none.ok === false && none.why === "does_not_fit" && none.text.includes("not out was replaced"), none);
  ok("a boy who was not in cannot be out", /** @type {any} */ (S.planCorrection(p.log, {}, { target: wicket, replacement: says({ dismissed: "A9" }) })).ok === false);
}

{
  const was = { type: "run", value: 4, notInOver: [...S.NOT_IN_OVER][0], facesNext: "striker" };
  const dot = S.replacementFor(was, { type: "run", value: 0 }), wide = S.replacementFor(was, { type: "Wd", value: 0 });
  ok("a ball the umpire did not count is still not counted when its runs are put right", dot.notInOver === was.notInOver && dot.facesNext === was.facesNext, dot);
  ok("...and made a wicket, the offence's mark goes", S.replacementFor(was, { type: "W", value: 0, dismissal: "run_out" }).notInOver == null);
  ok("...a wide was never one of the over's", wide.notInOver == null && wide.facesNext == null, wide);
}

group("D. What a removal used to leave wrong: two overs a side, A 16, B 12, A won by 4 runs");
{
  const match = () => {
    const p = new Pad({ overs: 2 });
    /** @type {Record<string, string>} */ const at = {};
    const ball = (/** @type {any} */ x) => { p.next(); p.ball(x); return p.log[p.log.length - 1].id; };
    ball({ value: 1 }); at.wide = ball({ type: "Wd", value: 0 }); at.noBall = ball({ type: "Nb", value: 1 });
    for (let k = 0; k < 3; k++) ball({ value: 1 });
    p.must(S.batters({ striker: p.inn.nonStriker, nonStriker: p.inn.striker })); at.swap = p.log[p.log.length - 1].id;
    for (let k = 0; k < 7; k++) ball({ value: 1 });
    at.lastA = ball({ value: 2 });
    p.seal(); p.cur = 1; p.open(2, p.m.innings[0].runs + 1);
    for (let k = 0; k < 12; k++) at.lastB = ball({ value: 1 });
    p.seal();
    return { p, at };
  };
  const { p, at } = match();
  const m0 = /** @type {any} */ (p.m), bats = (/** @type {any} */ m) => m.innings[0].batsmen.map((/** @type {any} */ b) => `${b.id} ${b.runs}`).join();
  ok("as scored", m0.result.text === "A won by 4 runs" && m0.innings[0].runs === 16 && m0.innings[1].runs === 12, [m0.result.text, m0.innings[0].runs]);
  /** Taken out; who faced next is whoever the book had. @param {string} target @param {string} text @param {(m: any) => boolean} more */
  const row = (target, text, more) => {
    const first = /** @type {any} */ (S.planCorrection(p.log, {}, { target, neverBowled: true }));
    const had = first.next && m0.innings[0].ballLog.find((/** @type {any} */ b) => b.id === first.next)?.strikerId;
    const r = approve(p.log, { target, neverBowled: true, facedNext: had ?? null });
    const m = /** @type {any} */ (r.ok ? S.deriveMatch(r.log) : null);
    ok(text, m != null && m.innings.every((/** @type {any} */ i) => i.sealed && i.complete && i.balls === 12) && more(m), m ? [m.result.text, m.innings.map((/** @type {any} */ i) => [i.runs, i.balls, i.sealed]), bats(m0), bats(m)] : r);
    return first;
  };
  row(at.lastA, "the first innings' last ball: 14 off two overs, won by 2", (m) => m.result.text === "A won by 2 runs" && m.innings[0].runs === 14);
  row(at.lastB, "the chase's last ball: won by 5", (m) => m.result.text === "A won by 5 runs");
  row(at.wide, "a wide: won by 3, no batter's figure moved", (m) => m.result.text === "A won by 3 runs" && bats(m) === bats(m0));
  const nb = row(at.noBall, "a no-ball run for one: won by 2, and only its own batter loses the run", (m) => {
    const was = Object.fromEntries(m0.innings[0].batsmen.map((/** @type {any} */ b) => [b.id, b.runs]));
    return m.result.text === "A won by 2 runs" && m.innings[0].batsmen.every((/** @type {any} */ b) => was[b.id] - b.runs === (b.id === "A2" ? 1 : 0));
  });
  const ends = row(at.swap, "a change of ends: the same two boys' runs, once who faced next is said", (m) => m.result.text === "A won by 4 runs" && bats(m) === bats(m0));
  ok("and it is said by name for both", nb.why === "who_faced_next" && ends.why === "who_faced_next" && ends.choices.every((/** @type {any} */ c) => c.name));
  // Bowled off a free hit, he batted on for twelve: without the no-ball he was out.
  const f = new Pad({ overs: 2 });
  f.ball({ type: "Nb", value: 0 }); const nbId = f.log[f.log.length - 1].id;
  f.ball({ type: "W", value: 0, dismissal: "bowled" }); f.runs(4, 4, 4);
  const hit = /** @type {any} */ (S.planCorrection(f.log, {}, { target: nbId, neverBowled: true }));
  ok("a no-ball whose free hit saved a wicket: refused in words", !hit.ok && hit.why === "does_not_fit" && hit.text.length > 40, hit);
  // Nobody left to come in, and the innings confirmed on it.
  const l = new Pad({ overs: 5 });
  l.runs(1); l.ball({ type: "W", value: 0, dismissal: "bowled" });
  l.must(S.battingSide({ last: true })); const lastIn = l.log[l.log.length - 1].id; l.seal();
  const all = /** @type {any} */ (S.planCorrection(l.log, {}, { target: lastIn, neverBowled: true }));
  ok("no more batters, after the seal: refused in words", all.why === "still_going", all);
  const call = new Pad({ overs: 5 }).runs(0, 0, 0, 0, 0); call.over();
  ok("the umpire's word on an over is not taken out", /** @type {any} */ (S.planCorrection(call.log, {}, { target: call.log[call.log.length - 1].id, neverBowled: true })).why === "the_umpires_over");
}

group("E. A log with events that have no id, or with nobody named at the crease");
{
  const p = new Pad({ overs: 5 }).runs(0, 1, 2, 0, 4);
  const balls = p.log.filter((e) => e.kind === "ball");
  // Everything after the corrected ball is from before events had ids.
  const older = p.log.map((e) => { if (e.kind !== "ball" || balls.indexOf(e) < 2) return e; const { id: _id, ...rest } = e; return rest; });
  const says = (/** @type {number} */ k, /** @type {number} */ value) => ({ target: balls[k].id, replacement: S.replacementFor(balls[k], { type: "run", value }) });
  const r = approve(older, says(0, 2)), whole = approve(p.log, says(0, 2));
  ok("a ball no other ball hangs on is put right", r.ok && diff(card(S.deriveMatch(r.log)), card(S.deriveMatch(whole.log)))?.k === "overs", r);
  const turned = /** @type {any} */ (S.planCorrection(older, {}, says(1, 2)));
  ok("one that would have to say who faced a ball with no id is refused in words, asking nothing", turned.why === "no_name" && turned.choices == null, turned);
  const bare = [{ kind: "ball", innings: 0, id: "b1", type: "Nb", value: 6, striker: "A1" }, { kind: "ball", innings: 0, id: "b2", type: "run", value: 1, striker: "A1" }, { kind: "ball", innings: 0, type: "run", value: 1, striker: "A1" }];
  ok("balls with no start and no batters: the first can be taken out", approve(bare, { target: "b1", neverBowled: true }).ok === true);
  const end = new Pad({ overs: 1 }).runs(0, 1, 2, 0, 4, 0); end.seal();
  ok("the close of an innings is not a ball to take out", /** @type {any} */ (S.planCorrection(end.log, {}, { target: end.log[end.log.length - 1].id, neverBowled: true })).why === "not_a_ball");
}

group("F. Words");
{
  const c = /** @type {any} */ (randomCorrection(11, { squads }));
  const start = c.log[0].id;
  ok("only a ball can be corrected", /** @type {any} */ (S.planCorrection(c.log, {}, { target: start, neverBowled: true })).why === "not_a_ball");
  const sent = (/** @type {any} */ more) => S.lawsRefusal(new S.MatchFold(c.log, {}).view(), { ...S.voidEvent({ target: c.target }), innings: Number(c.key[0]), ...more });
  ok("a pad's undo cannot carry a ball, or a plan", sent({ replacement: { type: "run", value: 6 } }) === "not_an_undo" && sent({ plan: { patch: {}, skip: [] } }) === "not_an_undo" && sent({}) !== "not_an_undo");
  ok("a void with no plan reads as it always did", S.standing([...c.log, S.voidEvent({ target: c.target })]).length === c.log.length - 1);
}

console.log(`\nCORRECTION: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
