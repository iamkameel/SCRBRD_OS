/**
 * What a scoring command may be — lawsRefusal() and the fold it reads.
 *
 * Groups A–D translate the AntiGravity spec for its delivery rules
 * (scrbrd_antigravity src/lib/scoring/__tests__/deliveryRules.test.ts) into
 * this event model. Where the two models differ the test says so and asserts
 * what THIS model does, rather than quietly dropping the case:
 *
 *   - AG refuses a bowled on a free hit. Here the fold records the delivery and
 *     saves the batter (SCORING_RULES.md §6), so it is accepted and the wicket
 *     does not stand.
 *   - AG models a wicket ON a no-ball or a wide (extraType + isWicket). Here a
 *     wicket is its own delivery type, W, which is legal — or, since
 *     2026-10-07, a wide or a no-ball carrying one of the ways out the Laws
 *     allow off it (Law 22.9, 21.17): "stumped off a wide" is taken, "caught
 *     off a no-ball" is refused — group S. "A single bye off a no-ball" can be
 *     written since SCRBRD-068 (`nbRuns: "byes"`) — group M.
 *
 * Groups E onwards are the lifecycle and undo rules this repository adds.
 *
 * Every judgement is asked TWICE — of MatchFold.view() (what the server
 * holds) and of deriveInnings() per innings (what the scorer holds) — and the
 * two must agree. A rule that answered differently on the phone and on the
 * server would be the second implementation this exists to prevent.
 *
 *   node packages/scoring/test/laws.test.mjs
 */
import {
  deriveInnings, deriveMatch, MatchFold, lawsRefusal, REFUSAL, REFUSAL_TEXT,
  inningsStart, batters, bowler, ball, retire, penalty, revision, voidEvent, sealInnings, inningsEnd,
  BALL_TYPE, INNINGS_END_REASON, standsOnFreeHit, DISMISSAL,
  deriveInningsList, shortRunning, PENALTY_REASON, PENALTY_REASON_SIDE, PENALTY_REASON_TEXT, normalisePenaltyReason,
  penaltyReasonWords, withoutLawClause,
  bowlerSuspended, suspendedBowlers, suspensionWords, SUSPENSION_REASON, SUSPENSION_REASON_TEXT, scoringReadiness,
} from "../src/index.mjs";
import { PENALTY_REASON_WITHDRAWN } from "../src/index.mjs";

/** @import { LogEvent, InningsStartInput } from "../src/events.mjs" */
/** @import { Innings } from "../src/replay.mjs" */
/** @import { MatchView } from "../src/laws.mjs" */

let pass = 0, fail = 0;
/** @param {string} n  @param {unknown} c  @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d).slice(0, 200)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
/**
 * The value an assertion reads, which the setup guarantees is there: a
 * missing one fails the suite loudly instead of being read as a property.
 * @template T  @param {T} x  @returns {NonNullable<T>}
 */
const must = (x) => { if (x == null) throw new Error("laws.test: expected a value"); return x; };

const SQ_A = ["p1", "p2", "p3", "p4", "p5"].map((id) => ({ id, name: id.toUpperCase() }));
const SQ_B = ["w1", "w2", "w3", "w4", "w5"].map((id) => ({ id, name: id.toUpperCase() }));

let n = 0;
/**
 * Every match here is dated 15 September 2026, under the 3rd Edition of the
 * Laws (SCRBRD-113: the Edition follows the match date, and the fold dates a
 * match with no fixture by its first event), so what these groups prove does
 * not change on 1 October. The 4th Edition's rules, and both Editions side by
 * side, are edition.test.mjs.
 */
const THIRD_EDITION_DAY = Date.parse("2026-09-15T08:00:00Z");
/**
 * Give every event an id and an innings, the way the scorer's emit() does,
 * and the match's date.
 * @param {number} innings
 * @param {...LogEvent} evs
 * @returns {(LogEvent & {innings: number, id: string})[]}
 */
const at = (innings, ...evs) => evs.map((e) => ({ ...e, innings, id: e.id ?? `e${++n}`, clientTs: THIRD_EDITION_DAY }));
const open = (innings = 0, /** @type {InningsStartInput} */ o = {}) => at(innings,
  inningsStart({ battingTeam: innings ? "B" : "A", bowlingTeam: innings ? "A" : "B",
                 squad: innings ? SQ_B : SQ_A, bowlingSquad: innings ? SQ_A : SQ_B, overs: 2, ...o }),
  batters(innings ? { striker: "w1", nonStriker: "w2" } : { striker: "p1", nonStriker: "p2" }),
  bowler({ bowler: innings ? "p5" : "w1" }));
/** @param {number} innings  @param {...number} vs */
const runs = (innings, ...vs) => at(innings, ...vs.map((v) => ball({ type: BALL_TYPE.RUN, value: v })));

/**
 * The scorer's view: per-innings logs, folded by deriveInningsList() — each
 * innings' own fold, with penalty runs to a fielding side credited across
 * innings (SCRBRD-094); deriveInnings() per innings where no such award is
 * in the log, which is every group but N.
 * @param {LogEvent[]} log
 * @returns {MatchView}
 */
function clientView(log) {
  /** @type {LogEvent[][]} */
  const events = [];
  for (const e of log) (events[e.innings ?? 0] ??= []).push(e);
  return { events, innings: deriveInningsList([...events].map((l) => l ?? [])) };
}

/**
 * Ask both sides; report a disagreement as a failure of its own.
 * @param {LogEvent[]} log  @param {LogEvent} ev  @param {string} [label]
 */
function judge(log, ev, label = "") {
  const server = lawsRefusal(new MatchFold(log).view(), ev);
  const client = lawsRefusal(clientView(log), ev);
  ok(`server and scorer agree${label ? ` (${label})` : ""}`, server === client, { server, client });
  return server;
}

// ── A. The AntiGravity delivery rules, in this model ──────────────
group("A. validateDelivery, translated");
{
  const L = [...open(0), ...runs(0, 1)];
  ok("accepts an ordinary delivery", judge(L, at(0, ball({ value: 0 }))[0]) === null);

  const noPartner = at(0, inningsStart({ battingTeam: "A", bowlingTeam: "B", squad: SQ_A, overs: 2 }),
                          batters({ striker: "p1" }), bowler({ bowler: "w1" }));
  ok("needs a non-striker (AG: 'both batters')", judge(noPartner, at(0, ball({}))[0]) === REFUSAL.OPENERS);
  ok("needs a bowler", judge(at(0, inningsStart({ battingTeam: "A", squad: SQ_A }), batters({ striker: "p1", nonStriker: "p2" })),
                             at(0, ball({}))[0]) === REFUSAL.OPENING_BOWLER);

  const fullOver = [...open(0), ...runs(0, 0, 0, 0, 0, 0, 0)];
  ok("refuses the same bowler for consecutive overs",
     judge(fullOver, at(0, bowler({ bowler: "w1" }))[0]) === REFUSAL.CONSECUTIVE_OVERS);
  ok("accepts a change of bowler at the end of the over",
     judge(fullOver, at(0, bowler({ bowler: "w2" }))[0]) === null);
  ok("...and a ball once he is on", judge([...fullOver, ...at(0, bowler({ bowler: "w2" }))], at(0, ball({}))[0]) === null);
  ok("lets the same bowler carry on mid-over", judge([...open(0), ...runs(0, 0, 0)], at(0, ball({}))[0]) === null);

  // Divergence 1: a free hit SAVES here; it is not refused.
  const nb = [...open(0), ...at(0, ball({ type: BALL_TYPE.NO_BALL, value: 0 }))];
  const bowledOnFreeHit = at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))[0];
  ok("a bowled on a free hit is recorded (AG refuses it; the fold saves the batter)", judge(nb, bowledOnFreeHit) === null);
  const saved = deriveInnings([...nb, bowledOnFreeHit]);
  ok("...and the batter is not out", saved.wickets === 0 && saved.ballLog.at(-1)?.freeHitSaved === true);

  const runOutNS = at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "run_out", dismissed: "p2" }))[0];
  ok("accepts a run out of the non-striker on a free hit", judge(nb, runOutNS) === null);
  const ro = deriveInnings([...nb, runOutNS]);
  ok("...and it stands, against the non-striker", ro.wickets === 1 && ro.batsmen.find((b) => b.id === "p2")?.status === "out");

  // Five legal, a no-ball, the legal sixth: the over ends on a legal ball, so
  // the first ball of the next over is not a free hit.
  const endsLegal = [...open(0), ...runs(0, 0, 0, 0, 0, 0), ...at(0, ball({ type: BALL_TYPE.NO_BALL })), ...runs(0, 0),
                     ...at(0, bowler({ bowler: "w2" }))];
  const bowled = at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))[0];
  ok("does not carry a free hit into the next over", judge(endsLegal, bowled) === null
     && deriveInnings([...endsLegal, bowled]).wickets === 1);

  ok("refuses dismissing a player who is not batting",
     judge(L, at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "run_out", dismissed: "p7" }))[0]) === REFUSAL.NOT_AT_CREASE);
}

group("B. isFreeHitPending, as the fold's own free-hit state");
{
  const fh = (/** @type {string[]} */ ...kinds) => deriveInnings([...open(0), ...at(0, ...kinds.map((t) => ball({ type: t })))]).freeHit;
  ok("is false at the start of an over", fh() === false);
  ok("follows a no-ball", fh(BALL_TYPE.NO_BALL) === true);
  ok("carries over a wide bowled on the free hit", fh(BALL_TYPE.NO_BALL, BALL_TYPE.WIDE) === true);
  ok("is used up by a legal delivery", fh(BALL_TYPE.NO_BALL, BALL_TYPE.RUN) === false);
  ok("is renewed by a second no-ball", fh(BALL_TYPE.NO_BALL, BALL_TYPE.NO_BALL) === true);
  ok("does not follow a wide on its own", fh(BALL_TYPE.WIDE) === false);
}

group("C. isDismissalAllowed on a free hit — one set, NON_DELIVERY");
{
  for (const d of [DISMISSAL.BOWLED, DISMISSAL.CAUGHT, DISMISSAL.STUMPED, DISMISSAL.LBW]) {
    ok(`${d} does not stand on a free hit`, standsOnFreeHit(d) === false);
  }
  for (const d of [DISMISSAL.RUN_OUT, DISMISSAL.OBSTRUCTING_FIELD, DISMISSAL.HANDLED_BALL]) {
    ok(`${d} stands on a free hit`, standsOnFreeHit(d) === true);
  }
}

group("D. runsCompleted — the runs that decide strike, as the fold rotates it");
{
  /** @param {string} type  @param {number} value */
  const strikerAfter = (type, value) => deriveInnings([...open(0), ...at(0, ball({ type, value }))]).striker;
  ok("a plain wide is not a run", strikerAfter(BALL_TYPE.WIDE, 0) === "p1");
  ok("a wide the batters ran one on is one run", strikerAfter(BALL_TYPE.WIDE, 1) === "p2");
  ok("five wides to the boundary is four, so no change of ends", strikerAfter(BALL_TYPE.WIDE, 4) === "p1");
  ok("a no-ball hit for a single is one run", strikerAfter(BALL_TYPE.NO_BALL, 1) === "p2");
  ok("byes and leg byes count in full", strikerAfter(BALL_TYPE.BYE, 2) === "p1" && strikerAfter(BALL_TYPE.LEG_BYE, 1) === "p2");
  ok("runs off the bat count in full", strikerAfter(BALL_TYPE.RUN, 3) === "p2");
}

// ── E. The innings, and the match, in order ──────────────────────
group("E. Innings in order; no ball once the match is decided");
{
  const firstDone = [...open(0), ...runs(0, 1, 0, 0, 0, 0, 0), ...at(0, bowler({ bowler: "w2" })), ...runs(0, 0, 0, 0, 0, 0, 0)];
  ok("the first innings is over at 12 balls (2 overs)", deriveInnings(firstDone).complete === true);
  ok("a ball in it now is refused as over", judge(firstDone, at(0, ball({}))[0]) === REFUSAL.INNINGS_OVER);
  const sealed = [...firstDone, ...at(0, sealInnings(deriveInnings(firstDone)))];
  ok("...and as closed once sealed", judge(sealed, at(0, ball({}))[0]) === REFUSAL.INNINGS_CLOSED);

  const early = [...open(0), ...runs(0, 1), ...open(1)];
  ok("the second innings cannot start while the first is open",
     judge(early, at(1, ball({}))[0]) === REFUSAL.PREVIOUS_INNINGS_OPEN);
  const declared = [...early, ...at(0, inningsEnd({ reason: INNINGS_END_REASON.DECLARED, confirmed: { runs: 1, wickets: 0, balls: 1 } }))];
  ok("...and can once it is declared", judge(declared, at(1, ball({}))[0]) === null);

  // The break re-declares the chase with its target (engine.jsx, SCRBRD-063).
  const chase = [...sealed, ...open(1, { target: 2 }), ...runs(1, 1)];
  ok("once the second innings has a ball, the first takes no more play",
     judge(chase, at(0, batters({ striker: "p3" }))[0]) === REFUSAL.LATER_INNINGS_STARTED);

  // Target is 2 (first innings made 1). One more run wins it.
  const won = [...chase, ...runs(1, 1)];
  ok("the chase is won", deriveMatch(won).result?.winner === "B");
  const winningBall = must(won.at(-1));
  ok("no ball after the match is decided (AG recordBallAction)", judge(won, at(1, ball({}))[0]) === REFUSAL.MATCH_DECIDED);
  ok("...but the winning ball can still be undone", judge(won, at(1, voidEvent({ target: winningBall.id }))[0]) === null);
  const undone = [...won, ...at(1, voidEvent({ target: winningBall.id }))];
  ok("...and then play resumes", judge(undone, at(1, ball({}))[0]) === null);
}

group("F. At the crease");
{
  const L = [...open(0), ...runs(0, 0)];
  ok("the same batter at both ends is refused", judge(L, at(0, batters({ striker: "p2" }))[0]) === REFUSAL.SAME_BATTER_BOTH_ENDS);
  ok("...as openers too", judge(at(0, inningsStart({ battingTeam: "A", squad: SQ_A })),
                                 at(0, batters({ striker: "p1", nonStriker: "p1" }))[0]) === REFUSAL.SAME_BATTER_BOTH_ENDS);
  ok("a not-out batter cannot be replaced once play has started",
     judge(L, at(0, batters({ striker: "p3" }))[0]) === REFUSAL.CREASE_OCCUPIED);
  ok("...but the openers can be corrected before the first ball",
     judge(open(0), at(0, batters({ striker: "p3", nonStriker: "p4" }))[0]) === null);
  ok("...and the ends can always be swapped", judge(L, at(0, batters({ striker: "p2", nonStriker: "p1" }))[0]) === null);

  const out = [...L, ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("a new batter fills the empty end", judge(out, at(0, batters({ striker: "p3" }))[0]) === null);
  ok("a dismissed batter cannot come back", judge(out, at(0, batters({ striker: "p1" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);

  const hurt = [...L, ...at(0, retire({ batter: "p2", reason: "hurt" }), batters({ nonStriker: "p3" })),
                ...runs(0, 0), ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("a batter retired hurt may resume (Law 25.4.2)", judge(hurt, at(0, batters({ striker: "p2" }))[0]) === null);
  const retOut = [...L, ...at(0, retire({ batter: "p2", reason: "out" }))];
  ok("a batter retired out may not (Law 25.4.3)", judge(retOut, at(0, batters({ nonStriker: "p2" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);
  ok("only a batter who is in can retire", judge(L, at(0, retire({ batter: "p4" }))[0]) === REFUSAL.NOT_AT_CREASE);

  // Law 17.6, "parts of each of two consecutive overs": a mid-over change bars BOTH bowlers from the next over.
  const shared = [...open(0), ...runs(0, 0, 0, 0), ...at(0, bowler({ bowler: "w3" })), ...runs(0, 0, 0, 0)];
  // SCRBRD-080: accepted with the reason Law 17.7.1 gives; refused without.
  ok("a mid-over change of bowler is accepted with its reason (Law 17.7.1)",
     judge([...open(0), ...runs(0, 0)], at(0, bowler({ bowler: "w3", reason: "injury" }))[0]) === null);
  ok("...and neither man who shared the over may bowl the next",
     judge(shared, at(0, bowler({ bowler: "w1" }))[0]) === REFUSAL.CONSECUTIVE_OVERS
     && judge(shared, at(0, bowler({ bowler: "w3" }))[0]) === REFUSAL.CONSECUTIVE_OVERS
     && judge(shared, at(0, bowler({ bowler: "w2" }))[0]) === null);
}

group("G. Nothing belongs to an innings nobody opened");
{
  for (const [label, ev] of /** @type {[string, LogEvent][]} */ ([
         ["batters", batters({ striker: "p1", nonStriker: "p2" })], ["bowler", bowler({ bowler: "w1" })],
         ["ball", ball({})], ["penalty", penalty({ runs: 5 })], ["revision", revision({ overs: 10 })],
         ["retire", retire({ batter: "p1" })], ["innings_end", inningsEnd({ reason: "abandoned" })]])) {
    ok(`${label} before innings_start is refused`, judge([], at(0, ev)[0], label) === REFUSAL.NO_INNINGS);
  }
  ok("an event kind this build does not know is not refused for being new",
     // @ts-expect-error a kind outside LogEvent is the case under test
     judge(open(0), at(0, { kind: "drinks_break" })[0]) === null);
}

// ── H. Undo is last-in, first-out ─────────────────────────────────
group("H. A live void names the latest event that still counts");
{
  const L = [...open(0), ...runs(0, 1, 4, 6)];
  const [b1, b4, b6] = L.slice(-3);
  ok("the latest ball may be undone", judge(L, at(0, voidEvent({ target: b6.id }))[0]) === null);
  ok("an older one may not — that is an amendment", judge(L, at(0, voidEvent({ target: b1.id }))[0]) === REFUSAL.VOID_NOT_LATEST);
  const once = [...L, ...at(0, voidEvent({ target: b6.id }))];
  ok("after one undo, the next latest is the one before it", judge(once, at(0, voidEvent({ target: b4.id }))[0]) === null);
  ok("the undone one cannot be undone twice", judge(once, at(0, voidEvent({ target: b6.id }))[0]) === REFUSAL.VOID_ALREADY_VOIDED);
  ok("an undo cannot be undone", judge(once, at(0, voidEvent({ target: must(once.at(-1)).id }))[0]) === REFUSAL.VOID_OF_VOID);
  // @ts-expect-error a void with no target is the case under test
  ok("a void must name something", judge(L, at(0, voidEvent({}))[0]) === REFUSAL.VOID_NO_TARGET);
  ok("...that this match has", judge(L, at(0, voidEvent({ target: "nope" }))[0]) === REFUSAL.VOID_UNKNOWN_TARGET);
  ok("...in the innings the void is filed under", judge(L, at(1, voidEvent({ target: b6.id }))[0]) === REFUSAL.VOID_WRONG_INNINGS);
  const onlyStart = at(0, inningsStart({ battingTeam: "A", squad: SQ_A }));
  // An opening goes back while only the choosing stands in the innings (25 Dec 2026).
  const start = (/** @type {LogEvent[]} */ log) => judge(log, at(0, voidEvent({ target: onlyStart[0].id }))[0]);
  const off = (/** @type {LogEvent} */ e) => at(0, voidEvent({ target: must(e.id) }))[0];
  ok("an opening alone may be taken back", start(onlyStart) === null);
  const [pair] = at(0, batters({ striker: "p1", nonStriker: "p2" })), [opens] = at(0, bowler({ bowler: "b1" })), [dot] = at(0, ball({ value: 0 }));
  ok("...not from under the openers", start([...onlyStart, pair]) === REFUSAL.VOID_FOUNDATION);
  ok("...the choosing goes first, last entry first", judge([...onlyStart, pair, opens], off(pair)) === REFUSAL.VOID_NOT_LATEST
    && judge([...onlyStart, pair, opens], off(opens)) === null && start([...onlyStart, pair, opens, off(opens), off(pair)]) === null);
  ok("...never with a ball in it", start([...onlyStart, pair, opens, dot]) === REFUSAL.VOID_FOUNDATION);
  ok("...but once that ball is undone it may go", start([...onlyStart, pair, opens, dot, off(dot), off(opens), off(pair)]) === null);
  ok("...and only once", start([...onlyStart, off(onlyStart[0])]) === REFUSAL.VOID_ALREADY_VOIDED);
  const [next] = at(1, onlyStart[0]);
  ok("...never with a later innings open", start([...onlyStart, next]) === REFUSAL.VOID_FOUNDATION);
  ok("...a later one taken back too is no bar", start([...onlyStart, next, at(1, voidEvent({ target: next.id }))[0]]) === null);
  ok("with it gone, nothing is batting", judge([...onlyStart, off(onlyStart[0])], pair) === REFUSAL.NO_INNINGS);

  const second = [...L, ...at(0, inningsEnd({ reason: "declared", confirmed: { runs: 11, wickets: 0, balls: 3 } })), ...open(1), ...runs(1, 2)];
  ok("the last event of the first innings cannot be undone once the second has play",
     judge(second, at(0, voidEvent({ target: must(second.find((e) => e.kind === "innings_end")).id }))[0]) === REFUSAL.VOID_NOT_LATEST);
  // The scorer opens BOTH innings at setup (engine.jsx startMatch), so an
  // innings_start for innings 1 sits in the log from the first ball. It is not
  // play, and must not freeze undo in innings 0.
  const upfront = [...open(0).slice(0, 1), ...open(1).slice(0, 1), ...open(0).slice(1), ...runs(0, 1)];
  ok("the second innings opened up front does not block undo in the first",
     judge(upfront, at(0, voidEvent({ target: must(upfront.at(-1)).id }))[0]) === null);
}

// ── I. MatchFold is deriveInnings, extended ──────────────────────
group("I. The incremental fold agrees with the full one");
{
  const log = [...open(0), ...runs(0, 1, 4), ...at(0, ball({ type: BALL_TYPE.WIDE, value: 1 }), ball({ type: BALL_TYPE.NO_BALL, value: 2 })),
               ...runs(0, 6)];
  const six = must(log.at(-1));
  const rest = [...at(0, voidEvent({ target: six.id })), ...runs(0, 0, 0, 0), ...at(0, bowler({ bowler: "w2" })),
                ...runs(0, 1, 1), ...at(0, revision({ overs: 1 }))];
  const f = new MatchFold(log);
  for (const e of rest) f.push(e);
  const all = [...log, ...rest];
  const inc = f.view().innings[0];
  const full = deriveInnings(all);
  const same = /** @type {(keyof Innings)[]} */ (["runs", "wickets", "balls", "striker", "nonStriker", "bowler", "freeHit", "complete", "endReason", "voided", "overs"])
    .every((k) => inc[k] === full[k]);
  ok("same figures, crease and state after pushes, a void and a revision", same,
     { inc: [inc.runs, inc.balls, inc.complete, inc.endReason], full: [full.runs, full.balls, full.complete, full.endReason] });
  ok("the voided six is not in it", inc.runs === full.runs && !inc.ballLog.some((b) => b.id === six.id));
  const reopened = new MatchFold(all);
  reopened.push(at(0, revision({ overs: 5 }))[0]);
  ok("a revision can reopen an innings the view had settled as over",
     new MatchFold(all).view().innings[0].complete === true && reopened.view().innings[0].complete === false);
  ok("view() settles on a copy: the live fold is not marked complete", f.byInnings.get(0)?.inn.complete === false);
}

// ── K. Dismissals with no delivery (SCRBRD-081) ─────────────────
group("K. Timed out and retired out: a retire marked W");
{
  const L = [...open(0), ...runs(0, 1, 0)];   // p2 on strike, p1 at the other end
  ok("retired out of a batter who is in is accepted",
     judge(L, at(0, retire({ batter: "p1", reason: "out" }))[0]) === null);
  ok("...of one who is not, refused", judge(L, at(0, retire({ batter: "p4", reason: "out" }))[0]) === REFUSAL.NOT_AT_CREASE);

  const out = [...L, ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("timed out of the batter due in, after a wicket, is accepted",
     judge(out, at(0, retire({ batter: "p3", reason: "timed_out" }))[0]) === null);
  ok("...of a batter at the crease, refused: he got there", judge(out, at(0, retire({ batter: "p1", reason: "timed_out" }))[0]) === REFUSAL.NOT_NEXT_IN);
  ok("...while both ends are filled, refused: nobody is due",
     judge(L, at(0, retire({ batter: "p3", reason: "timed_out" }))[0]) === REFUSAL.NOT_NEXT_IN);
  ok("...of an opener, refused: Law 40 is the incoming batter's",
     judge(at(0, inningsStart({ battingTeam: "A", squad: SQ_A }), batters({ striker: "p1" }), bowler({ bowler: "w1" })),
           at(0, retire({ batter: "p2", reason: "timed_out" }))[0]) === REFUSAL.NOT_NEXT_IN);
  ok("...of a batter already out, refused", judge(out, at(0, retire({ batter: "p2", reason: "timed_out" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);
  const timed = [...out, ...at(0, retire({ batter: "p3", reason: "timed_out" }))];
  ok("a batter timed out does not come in afterwards", judge(timed, at(0, batters({ striker: "p3" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);
  ok("...the next one does", judge(timed, at(0, batters({ striker: "p4" }))[0]) === null);
  const retOut = [...L, ...at(0, retire({ batter: "p1", reason: "out" }))];
  ok("a batter retired out does not come back", judge(retOut, at(0, batters({ nonStriker: "p1" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);

  /** @type {LogEvent} */
  const bowledNoBall = { kind: "retire", batter: "p1", reason: "out", type: "W", dismissal: "bowled" };
  ok("no other way out is recorded without a ball", judge(L, at(0, bowledNoBall)[0]) === REFUSAL.NEEDS_A_DELIVERY);

  // The over does not move, so Law 17.6 reads the same after one.
  const overDone = [...open(0), ...runs(0, 0, 0, 0, 0, 0, 0), ...at(0, retire({ batter: "p1", reason: "out" }), batters({ striker: "p3" }))];
  ok("the over is still over: the same bowler may not start the next",
     judge(overDone, at(0, bowler({ bowler: "w1" }))[0]) === REFUSAL.CONSECUTIVE_OVERS);
  const midOver = [...open(0), ...runs(0, 0, 0), ...at(0, retire({ batter: "p1", reason: "out" }), batters({ striker: "p3" }))];
  ok("...and mid-over the same bowler carries on", judge(midOver, at(0, ball({}))[0]) === null
     && deriveInnings([...midOver, ...at(0, ball({}))]).bowler === "w1");

  // The last man out on no ball ends the innings; nothing more is recorded.
  const small = at(0, inningsStart({ battingTeam: "A", bowlingTeam: "B", squad: SQ_A.slice(0, 2), bowlingSquad: SQ_B, overs: 2 }),
                   batters({ striker: "p1", nonStriker: "p2" }), bowler({ bowler: "w1" }), ball({}));
  const allOut = [...small, ...at(0, retire({ batter: "p2", reason: "out" }))];
  ok("retired out can end an innings", deriveInnings(allOut).complete === true);
  ok("...after which a ball is refused", judge(allOut, at(0, ball({}))[0]) === REFUSAL.INNINGS_OVER);
  ok("...and so is another dismissal without one", judge(allOut, at(0, retire({ batter: "p1", reason: "out" }))[0]) === REFUSAL.INNINGS_OVER);

  // The shape before SCRBRD-081 is still taken: an older build's queue syncs.
  ok("a W delivery naming timed out (the old shape) is still accepted",
     judge(L, at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "timed_out" }))[0]) === null);
  ok("retired hurt is judged as it always was", judge(L, at(0, retire({ batter: "p1", reason: "hurt" }))[0]) === null);
}

// ── L. A mid-over change of bowler says why (SCRBRD-080) ────────
group("L. A bowler replaced during an over: injury or suspended");
{
  const two = [...open(0), ...runs(0, 0, 0, 1)];   // three balls of the first over
  ok("with no reason, refused", judge(two, at(0, bowler({ bowler: "w3" }))[0]) === REFUSAL.MID_OVER_NO_REASON);
  ok("injured, accepted", judge(two, at(0, bowler({ bowler: "w3", reason: "injury" }))[0]) === null);
  ok("suspended, accepted", judge(two, at(0, bowler({ bowler: "w3", reason: "suspended" }))[0]) === null);
  /** @type {LogEvent} */
  const odd = /** @type {LogEvent} */ (/** @type {unknown} */ ({ kind: "bowler", bowler: "w3", reason: "tired" }));
  ok("a reason the model does not know, refused", judge(two, at(0, odd)[0]) === REFUSAL.MID_OVER_NO_REASON);
  let threw = false;
  try { bowler({ bowler: "w3", reason: "tired" }); } catch { threw = true; }
  ok("...and the constructor will not build one", threw);
  ok("naming the bowler already on is no change, and needs none", judge(two, at(0, bowler({ bowler: "w1" }))[0]) === null);
  // A wide is part of the over: a change after it is mid-over too.
  const wide = [...open(0), ...runs(0, 0, 0, 0, 0, 0), ...at(0, bowler({ bowler: "w2" }), ball({ type: BALL_TYPE.WIDE }))];
  ok("after a wide that opened an over, a change is mid-over", judge(wide, at(0, bowler({ bowler: "w3" }))[0]) === REFUSAL.MID_OVER_NO_REASON);
  // Not mid-over: the start of an over, or before the first ball.
  const done = [...open(0), ...runs(0, 0, 0, 0, 0, 0, 0)];
  ok("a new over needs no reason", judge(done, at(0, bowler({ bowler: "w2" }))[0]) === null);
  ok("nor does correcting the opening bowler before a ball", judge(open(0), at(0, bowler({ bowler: "w2" }))[0]) === null);
  // A pad holding balls the server refused for want of a bowler (the held
  // cascade, SCRBRD-070) has balls in an over and nobody on: naming one then
  // replaces nobody.
  const nobodyOn = [...open(0), ...runs(0, 0, 0, 0, 0, 0, 0), ...runs(0, 4)];
  ok("with balls in the over and nobody on, naming a bowler needs no reason",
     deriveInnings(nobodyOn).bowler === null && judge(nobodyOn, at(0, bowler({ bowler: "w2" }))[0]) === null
     && deriveInnings([...nobodyOn, ...at(0, bowler({ bowler: "w2" }))]).bowlerChanges.length === 0);
  // Law 17.6, "parts of each of two consecutive overs", still binds the man who finished the over.
  const finished = [...two, ...at(0, bowler({ bowler: "w3", reason: "injury" })), ...runs(0, 0, 0, 0)];
  ok("the replacement may not bowl the next over", judge(finished, at(0, bowler({ bowler: "w3" }))[0]) === REFUSAL.CONSECUTIVE_OVERS);
  ok("...nor the injured man", judge(finished, at(0, bowler({ bowler: "w1" }))[0]) === REFUSAL.CONSECUTIVE_OVERS);
  // The fold records who took over, when, and why; the balls are his.
  const inn = deriveInnings(finished);
  ok("the fold records the change: over 1, after 3 balls, w1 to w3, injury",
     inn.bowlerChanges.length === 1 && inn.bowlerChanges[0].over === 0 && inn.bowlerChanges[0].ballInOver === 3
     && inn.bowlerChanges[0].from === "w1" && inn.bowlerChanges[0].to === "w3" && inn.bowlerChanges[0].reason === "injury");
  ok("...and splits the over's balls between them",
     inn.bowlers.find((b) => b.id === "w1")?.balls === 3 && inn.bowlers.find((b) => b.id === "w3")?.balls === 3);
  // A log from before the pad asked still replays, and says it did not say.
  const old = deriveInnings([...two, { kind: "bowler", bowler: "w3", innings: 0 }, ...runs(0, 0, 0)]);
  ok("an old mid-over change with no reason replays, its reason unknown",
     old.bowler === "w3" && old.bowlerChanges.length === 1 && old.bowlerChanges[0].reason === null && old.balls === 5);
  ok("a bowler for a new over is not a change", deriveInnings(done).bowlerChanges.length === 0
     && deriveInnings([...done, ...at(0, bowler({ bowler: "w2" }))]).bowlerChanges.length === 0);
}

// ── M. Whose the runs off a no-ball are (SCRBRD-068) ────────────
group("M. No-ball byes and leg byes at commit");
{
  const L = [...open(0), ...runs(0, 1)];
  ok("byes off a no-ball are accepted", judge(L, at(0, ball({ type: BALL_TYPE.NO_BALL, value: 2, nbRuns: "byes" }))[0]) === null);
  ok("leg byes off one too", judge(L, at(0, ball({ type: BALL_TYPE.NO_BALL, value: 1, nbRuns: "leg_byes" }))[0]) === null);
  ok("a no-ball hit for runs, as always", judge(L, at(0, ball({ type: BALL_TYPE.NO_BALL, value: 4 }))[0]) === null);
  const odd = /** @type {LogEvent} */ (/** @type {unknown} */ ({ kind: "ball", type: "Nb", value: 2, nbRuns: "overthrows" }));
  ok("anything else is refused: the fold would read it as off the bat", judge(L, at(0, odd)[0]) === REFUSAL.NB_RUNS_UNKNOWN);
  const onBye = /** @type {LogEvent} */ (/** @type {unknown} */ ({ kind: "ball", type: "B", value: 2, nbRuns: "byes" }));
  ok("...and so is the field on a delivery that is not a no-ball", judge(L, at(0, onBye)[0]) === REFUSAL.NB_RUNS_UNKNOWN);
  // Both folds agree on what it scored.
  const log = [...L, ...at(0, ball({ type: BALL_TYPE.NO_BALL, value: 3, nbRuns: "leg_byes" }))];
  const server = new MatchFold(log).view().innings[0];
  const client = deriveInnings(log);
  ok("the server's fold and the pad's agree on it",
     server.runs === client.runs && server.extras.noBall === client.extras.noBall && server.striker === client.striker
     && server.batsmen.find((b) => b.id === "p2")?.runs === client.batsmen.find((b) => b.id === "p2")?.runs
     && client.batsmen.find((b) => b.id === "p2")?.runs === 0);
}

// ── N. The end a run out happened at (SCRBRD-069) ─────────────
group("N. A run out that completed runs, and the end it was at");
{
  const L = [...open(0), ...runs(0, 0)];
  const ro = at(0, ball({ type: BALL_TYPE.WICKET, value: 1, dismissal: "run_out", dismissed: "p2", outAt: "striker_end" }))[0];
  ok("a run out with its end is accepted", judge(L, ro) === null);
  const bad = /** @type {LogEvent} */ (/** @type {unknown} */ ({ kind: "ball", type: "W", value: 1, dismissal: "run_out", outAt: "long_leg" }));
  ok("an end that is neither is refused", judge(L, at(0, bad)[0]) === REFUSAL.OUT_AT_UNKNOWN);
  const onRun = /** @type {LogEvent} */ (/** @type {unknown} */ ({ kind: "ball", type: "run", value: 1, outAt: "bowler_end" }));
  ok("...and so is an end on a delivery that is not a wicket", judge(L, at(0, onRun)[0]) === REFUSAL.OUT_AT_UNKNOWN);
  let threw = false;
  try { ball({ type: BALL_TYPE.RUN, value: 1, outAt: "bowler_end" }); } catch { threw = true; }
  ok("...which the constructor will not build", threw);
  // Both folds put the survivor at the same end, and the next batter the
  // server takes is the one sent to the empty end.
  const log = [...L, ro];
  const server = new MatchFold(log).view().innings[0];
  const client = deriveInnings(log);
  ok("server and pad agree: the striker's end is empty, p1 at the other",
     server.striker === null && client.striker === null && server.nonStriker === "p1" && client.nonStriker === "p1");
  ok("the new batter goes to the striker's end", judge(log, at(0, batters({ striker: "p3" }))[0]) === null);
  ok("...not over the survivor", judge(log, at(0, batters({ nonStriker: "p3" }))[0]) === REFUSAL.CREASE_OCCUPIED);
}

group("O. Penalty runs: whole runs, a reason from the list, the right side (SCRBRD-090/094)");
{
  const L = [...open(0), ...runs(0, 1)];
  const pen = (/** @type {Parameters<typeof penalty>[0]} */ o) => at(0, penalty(o))[0];
  ok("five to the batting side, for a fielding offence, is taken", judge(L, pen({ reason: "helmet_struck" })) === null);
  ok("five to the fielding side, for a batting offence, is taken",
     judge(L, pen({ toBattingTeam: false, reason: "pitch_damage" })) === null);
  ok("...and one with no reason (a log from elsewhere)", judge(L, pen({})) === null);
  for (const [runs_, label] of /** @type {[unknown, string][]} */ ([["5", "a string"], [2.5, "a fraction"], [0, "nought"], [-5, "negative"]])) {
    const ev = /** @type {LogEvent} */ (/** @type {unknown} */ ({ ...pen({}), runs: runs_ }));
    ok(`runs that are ${label} are refused`, judge(L, ev, label) === REFUSAL.PENALTY_RUNS_INVALID);
  }
  const unknown = /** @type {LogEvent} */ (/** @type {unknown} */ ({ ...pen({}), reason: "being cheeky" }));
  ok("a reason the list does not name is refused", judge(L, unknown) === REFUSAL.PENALTY_REASON_UNKNOWN);
  let threw = false;
  try { penalty({ reason: "being cheeky" }); } catch { threw = true; }
  ok("...which the constructor will not build", threw);
  ok("a batting side's offence awarded to the batting side is refused",
     judge(L, pen({ toBattingTeam: true, reason: "short_running" })) === REFUSAL.PENALTY_REASON_SIDE);
  ok("...and a fielding side's to the fielding side",
     judge(L, pen({ toBattingTeam: false, reason: "helmet_struck" })) === REFUSAL.PENALTY_REASON_SIDE);
  ok("'other' is either side's", judge(L, pen({ toBattingTeam: false, reason: "other" })) === null
     && judge(L, pen({ reason: "other" })) === null);

  // The pad's free text from before the list closed: read, never refused.
  const legacy = /** @type {LogEvent} */ (/** @type {unknown} */ ({ ...pen({}), reason: "Ball hit helmet on field" }));
  ok("the pad's old free-text reasons are read as the reason they are", judge(L, legacy) === null
     && normalisePenaltyReason("Ball going into fielder's clothing") === "illegal_fielding"
     && normalisePenaltyReason("Penalty runs") === "other");
  ok("...'Deliberate time wasting' is whichever side wasted it",
     normalisePenaltyReason("Deliberate time wasting", true) === "fielding_time_wasting"
     && normalisePenaltyReason("Deliberate time wasting", false) === "time_wasting");
  ok("...and the constructor stores the reason, not the text", penalty({ reason: "Changing condition of ball" }).reason === "ball_tampering");
  ok("every reason has a side and words", Object.values(PENALTY_REASON).every((r) => r in PENALTY_REASON_SIDE && typeof PENALTY_REASON_TEXT[r] === "string"));
  // One helper takes the clause numbers off (Kameel is verifying them): the
  // pad's sheet, the held sheet and the commentary all read through it.
  ok("penaltyReasonWords: the words, with no Law clause number, for every reason",
     Object.values(PENALTY_REASON).every((r) => { const w = penaltyReasonWords(r); return w.length > 0 && !/\bLaws?\s+\d/.test(w) && PENALTY_REASON_TEXT[r].startsWith(w); }));
  ok("...'deliberate short running (Law 18.5)' → 'deliberate short running'", penaltyReasonWords("short_running") === "deliberate short running"
     && withoutLawClause("dangerous (Laws 41.6 and 41.7) bowling") === "dangerous bowling");
  ok("...an unknown reason is shown as itself", penaltyReasonWords("brand_new") === "brand_new");
  // The list as the 4th Edition (in force 1 October 2026) has it: docs/laws/CLAUSE_CHECK.md,
  // Law 41 and Law 18.6's sources of penalty runs (Kameel, 2026-09-27).
  const side = (/** @type {boolean | null} */ v) => JSON.stringify(Object.values(PENALTY_REASON).filter((r) => PENALTY_REASON_SIDE[r] === v).sort());
  ok("the batting side's offences, five to the fielding side: short running (18.5), time wasting (41.10), the pitch (41.14), the striker's position (41.15), stealing a run (41.16)",
     side(false) === JSON.stringify(["pitch_damage", "short_running", "stealing_run", "striker_position", "time_wasting"]), side(false));
  ok("the fielding side's, five to the batting side: 24.4, 27.4.2, 28.2, 28.3, 28.6.3, 41.4, 41.5, 41.9, 41.12 and the fielding restrictions",
     side(true) === JSON.stringify(["distracting_striker", "fielder_movement", "fielder_returning", "fielding_pitch_damage",
                                    "fielding_restrictions", "fielding_time_wasting", "helmet_struck", "illegal_fielding",
                                    "keeper_movement", "obstructing_batter"]), side(true));
  ok("either side's: changing the ball (41.3), unfair actions (41.2.1), practice (26.4.2), conduct (Law 42) and other",
     side(null) === JSON.stringify(["ball_tampering", "other", "player_conduct", "practice_on_field", "unfair_play"]), side(null));
  ok("...each is taken for its own side and refused for the other",
     Object.values(PENALTY_REASON).filter((r) => r !== "short_running").every((r) => {
       const own = PENALTY_REASON_SIDE[r];
       const to = (/** @type {boolean} */ bat) => judge(L, pen({ toBattingTeam: bat, reason: r }));
       return own == null ? to(true) === null && to(false) === null
         : to(own) === null && to(!own) === REFUSAL.PENALTY_REASON_SIDE;
     }));

  // Withdrawn: the Laws do not give them. A new award is refused; one
  // already stored folds and reads as it did.
  ok("the withdrawn reasons: obstruction_distraction (Law 37 makes it a dismissal), striking_pitch (no such offence), protected_area (in pitch_damage)",
     JSON.stringify(Object.values(PENALTY_REASON_WITHDRAWN).sort()) === JSON.stringify(["obstruction_distraction", "protected_area", "striking_pitch"])
     && Object.values(PENALTY_REASON_WITHDRAWN).every((r) => !Object.values(PENALTY_REASON).includes(/** @type {any} */ (r))));
  for (const r of Object.values(PENALTY_REASON_WITHDRAWN)) {
    const stored = /** @type {LogEvent} */ (/** @type {unknown} */ ({ ...pen({ toBattingTeam: false, reason: "time_wasting" }), reason: r }));
    ok(`${r}: a new award is refused (penalty_reason_withdrawn), to either side`,
       judge(L, stored) === REFUSAL.PENALTY_REASON_WITHDRAWN
       && judge(L, /** @type {LogEvent} */ ({ ...stored, toBattingTeam: true })) === REFUSAL.PENALTY_REASON_WITHDRAWN);
    let built = true;
    try { penalty({ toBattingTeam: false, reason: r }); } catch { built = false; }
    ok(`${r}: ...and the constructor will not build one`, !built);
    const withOld = new MatchFold([...L, stored]).view().innings[0];
    const withNew = new MatchFold([...L, pen({ toBattingTeam: false, reason: "time_wasting" })]).view().innings[0];
    ok(`${r}: one already stored folds as any award to the fielding side`,
       withOld.penaltyToFielding === 5 && withOld.penaltyToFielding === withNew.penaltyToFielding && withOld.runs === withNew.runs);
    ok(`${r}: ...and reads: its side, its words with no clause number`,
       normalisePenaltyReason(r, false) === r && PENALTY_REASON_SIDE[r] === false
       && penaltyReasonWords(r).length > 0 && penaltyReasonWords(r) !== r && !/\bLaws?\s+\d/.test(penaltyReasonWords(r)));
  }

  // Stealing a run (41.16): dead ball, the batters back at their ends, five to
  // the fielding side. No ball was bowled, so there is no delivery and no run
  // to disallow: the award alone is the whole of it, unlike short running.
  const steal = pen({ toBattingTeam: false, reason: "stealing_run" });
  ok("stealing a run: taken with no delivery before it", judge(L, steal) === null && judge(open(0), at(0, penalty({ toBattingTeam: false, reason: "stealing_run" }))[0]) === null);
  const stolen = new MatchFold([...L, steal]).view().innings[0], before = new MatchFold(L).view().innings[0];
  ok("...five to the fielding side, no ball, no run, the ends as they were",
     stolen.penaltyToFielding === 5 && stolen.balls === before.balls && stolen.runs === before.runs
     && stolen.striker === before.striker && stolen.nonStriker === before.nonStriker);

  // Deliberate short running: the delivery with no run, then the award.
  const [dot, award] = at(0, ...shortRunning({ type: BALL_TYPE.RUN, value: 2 }));
  ok("the short-run delivery is an ordinary ball", judge(L, dot) === null);
  ok("...and its award, straight after it, is taken", judge([...L, dot], award) === null);
  ok("the award with no delivery before it is refused", judge(open(0), award) === REFUSAL.SHORT_RUN_UNMATCHED);
  ok("...and after a delivery that scored", judge([...L, ...runs(0, 2)], award) === REFUSAL.SHORT_RUN_UNMATCHED);
  ok("...and after anything else", judge([...L, dot, ...at(0, penalty({ reason: "helmet_struck" }))], award) === REFUSAL.SHORT_RUN_UNMATCHED);
  const scored = runs(0, 2);
  ok("...a delivery undone is not the one it follows: the one before it that counts is",
     judge([...L, dot, ...scored, ...at(0, voidEvent({ target: scored[0].id }))], award) === null
     && judge([...L, ...runs(0, 1), dot, ...at(0, voidEvent({ target: dot.id }))], award) === REFUSAL.SHORT_RUN_UNMATCHED);

  // Once the match is decided, an award to the fielding side would move a
  // target nobody is chasing any more; short running's belongs to its ball.
  const decided = [...open(0), ...runs(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1), ...open(1, { target: 2 }), ...runs(1, 2)];
  ok("the chase is over", new MatchFold(decided).view().innings[1]?.complete === true);
  ok("an award to the fielding side is refused: the match is decided",
     judge(decided, at(1, penalty({ toBattingTeam: false, reason: "pitch_damage" }))[0]) === REFUSAL.MATCH_DECIDED);
  ok("...an award to the batting side is judged as it always was",
     judge(decided, at(1, penalty({ reason: "helmet_struck" }))[0]) === null);
  const lastBall = [...open(0), ...runs(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1), ...open(1, { target: 3 }), ...runs(1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)];
  const [lastDot, lastAward] = at(1, ...shortRunning({ type: BALL_TYPE.RUN, value: 2 }));
  ok("short running on the last ball: the ball ends the chase", new MatchFold([...lastBall, lastDot]).view().innings[1]?.complete === true);
  ok("...and its award is still taken", judge([...lastBall, lastDot], lastAward) === null);
  const after = new MatchFold([...lastBall, lastDot, lastAward]).view();
  ok("...A's innings rises and the margin with it", after.innings[0].runs === 6
     && deriveMatch([...lastBall, lastDot, lastAward]).result?.margin === "7 runs");

  // Credited across innings on both sides of the wire alike: B open on 5.
  const carried = [...open(0), ...runs(0, 0), ...at(0, penalty({ toBattingTeam: false, reason: "pitch_damage" })),
                   ...runs(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1), ...open(1, { target: 2 })];
  ok("B open on 5 against a target of 2: the chase is over before a ball", new MatchFold(carried).view().innings[1]?.complete === true);
  ok("...so a ball is refused, by the server and by a pad folding the match", judge(carried, at(1, ball({}))[0]) === REFUSAL.MATCH_DECIDED);
}

// ── P. A bowler suspended by the umpires (Law 41, SCRBRD-094 item 2) ──
group("P. A bowler suspended: not again this innings (the match, for ball tampering); the over finished lawfully");
{
  const S = (/** @type {string} */ who, /** @type {string} */ reason) => bowlerSuspended({ bowler: who, reason });
  // The constructor: the scope is the reason's.
  // Under the 3rd Edition, which this group is (the 4th's: edition.test.mjs).
  ok("ball tampering is for the match", bowlerSuspended({ bowler: "w1", reason: "ball_tampering", edition: 3 }).scope === "match"
     && bowlerSuspended({ bowler: "w1", reason: "conduct", edition: 3 }).scope === "match");
  ok("...every other reason for the innings",
     ["beamers", "deliberate_beamer", "short_pitched", "deliberate_no_ball", "protected_area", "fielding_time_wasting", "throwing"]
       .every((r) => bowlerSuspended({ bowler: "w1", reason: r, edition: 3 }).scope === "innings"));
  let threw = 0;
  try { bowlerSuspended({ bowler: "w1", reason: "rudeness" }); } catch { threw++; }
  try { bowlerSuspended({ bowler: "w1", reason: "beamers", scope: "match" }); } catch { threw++; }
  ok("...an unknown reason, or a scope the reason does not carry, is not built", threw === 2);
  ok("every reason has words, and no words carry a Law clause number",
     Object.values(SUSPENSION_REASON).every((r) => typeof SUSPENSION_REASON_TEXT[r] === "string" && !/\bLaws?\s+\d/.test(SUSPENSION_REASON_TEXT[r])
       && !/\bLaws?\s+\d/.test(suspensionWords(bowlerSuspended({ bowler: "w1", reason: r })))));

  // Over 1 by w1; over 2: w2 bowls two, and is suspended.
  const over1 = [...open(0, { overs: 3 }), ...runs(0, 0, 0, 0, 0, 0, 0)];
  const twoIn = [...over1, ...at(0, bowler({ bowler: "w2" })), ...runs(0, 0, 1)];
  const susp = at(0, S("w2", "short_pitched"))[0];
  ok("the bowler on may be suspended", judge(twoIn, susp) === null);
  ok("...nobody else: a bowler not bowling", judge(twoIn, at(0, S("w3", "short_pitched"))[0]) === REFUSAL.NOT_BOWLING);
  /** @type {LogEvent} */
  const oddReason = /** @type {LogEvent} */ (/** @type {unknown} */ ({ kind: "bowler_suspended", bowler: "w2", reason: "rudeness", scope: "innings" }));
  /** @type {LogEvent} */
  const oddScope = { kind: "bowler_suspended", bowler: "w2", reason: "short_pitched", scope: "match" };
  ok("a reason the list does not know is refused", judge(twoIn, at(0, oddReason)[0]) === REFUSAL.SUSPENSION_UNKNOWN);
  /** @type {LogEvent} */
  const noScope = /** @type {LogEvent} */ (/** @type {unknown} */ ({ kind: "bowler_suspended", bowler: "w2", reason: "rudeness" }));
  ok("...with no scope as well", judge(twoIn, at(0, noScope)[0]) === REFUSAL.SUSPENSION_UNKNOWN);
  ok("...and a scope the reason does not carry", judge(twoIn, at(0, oddScope)[0]) === REFUSAL.SUSPENSION_UNKNOWN);
  ok("with no innings open, refused", judge([], at(0, S("w1", "beamers"))[0]) === REFUSAL.NO_INNINGS);

  const suspended = [...twoIn, susp];
  ok("once suspended, a ball from him is refused", judge(suspended, at(0, ball({}))[0]) === REFUSAL.BOWLER_SUSPENDED);
  ok("...and suspending him twice", judge(suspended, at(0, S("w2", "beamers"))[0]) === REFUSAL.BOWLER_SUSPENDED);
  ok("he may not be named again, whatever the reason", judge(suspended, at(0, bowler({ bowler: "w2", reason: "injury" }))[0]) === REFUSAL.BOWLER_SUSPENDED);
  // The replacement: not one who bowled any part of the previous over (Law 17.6).
  ok("a replacement who bowled the previous over is refused",
     judge(suspended, at(0, bowler({ bowler: "w1", reason: "suspended" }))[0]) === REFUSAL.CONSECUTIVE_OVERS);
  ok("...one who did not is taken, with the reason", judge(suspended, at(0, bowler({ bowler: "w3", reason: "suspended" }))[0]) === null);
  ok("...and without one, refused as any change during an over", judge(suspended, at(0, bowler({ bowler: "w3" }))[0]) === REFUSAL.MID_OVER_NO_REASON);

  // w3 finishes the over; the next over is not his, nor w2's.
  const finished = [...suspended, ...at(0, bowler({ bowler: "w3", reason: "suspended" })), ...runs(0, 0, 0, 0, 0)];
  ok("the replacement finishes the over", judge([...suspended, ...at(0, bowler({ bowler: "w3", reason: "suspended" }))], at(0, ball({}))[0]) === null
     && deriveInnings(finished).balls === 12);
  ok("the replacement may not bowl any part of the next over", judge(finished, at(0, bowler({ bowler: "w3" }))[0]) === REFUSAL.CONSECUTIVE_OVERS);
  ok("...nor the suspended bowler — refused as suspended", judge(finished, at(0, bowler({ bowler: "w2" }))[0]) === REFUSAL.BOWLER_SUSPENDED);
  ok("...a third bowler may", judge(finished, at(0, bowler({ bowler: "w4" }))[0]) === null);
  // Later in the innings, still no.
  const later = [...finished, ...at(0, bowler({ bowler: "w4" })), ...runs(0, 0, 0, 0)];
  ok("later in the innings the suspended bowler is still refused", judge(later, at(0, bowler({ bowler: "w2", reason: "injury" }))[0]) === REFUSAL.BOWLER_SUSPENDED);

  // Suspended on the last ball of an over: the ball is dead, nobody is on.
  const lastBall = [...over1];
  ok("the bowler of the last ball, with nobody on yet, may be suspended",
     deriveInnings(lastBall).bowler === null && judge(lastBall, at(0, S("w1", "beamers"))[0]) === null);

  // Ball tampering: the rest of the MATCH, a later innings included. A, then B, then A again.
  const tamper = [...later, ...at(0, S("w4", "ball_tampering"), bowler({ bowler: "w1", reason: "suspended" })), ...runs(0, 0, 0, 0)];
  const inn0 = new MatchFold(tamper).view().innings[0];
  ok("the first innings is over, w1 finishing w4's over", inn0.complete && inn0.balls === 18);
  const B1 = [...at(1, inningsStart({ battingTeam: "B", bowlingTeam: "A", squad: SQ_B, bowlingSquad: SQ_A, overs: 1 }),
                   batters({ striker: "w1", nonStriker: "w2" }), bowler({ bowler: "p5" })), ...runs(1, 0, 0, 0, 0, 0, 0)];
  const A2open = at(2, inningsStart({ battingTeam: "A", bowlingTeam: "B", squad: SQ_A, bowlingSquad: SQ_B, overs: 2 }),
                    batters({ striker: "p1", nonStriker: "p2" }));
  const A2 = [...tamper, ...B1, ...A2open];
  ok("in A's second innings, a bowler suspended for the innings may bowl again", judge(A2, at(2, bowler({ bowler: "w2" }))[0]) === null);
  ok("...one suspended for the match may not", judge(A2, at(2, bowler({ bowler: "w4" }))[0]) === REFUSAL.BOWLER_SUSPENDED);
  // A log that names him anyway (an older build): his ball in a later
  // innings is refused too. Asked in the second innings: a ball in a third
  // is refused before this rule by the Laws' two-innings reading
  // (MATCH_DECIDED once the second is complete), which is not this item's.
  /** @type {LogEvent} */
  const named = { kind: "bowler", bowler: "w4" };
  const B1open = at(1, inningsStart({ battingTeam: "B", bowlingTeam: "A", squad: SQ_B, bowlingSquad: SQ_B, overs: 1 }),
                    batters({ striker: "w3", nonStriker: "w5" }), named);
  ok("...and a ball from him in a later innings, if a log names him anyway",
     judge([...tamper, ...B1open], at(1, ball({}))[0]) === REFUSAL.BOWLER_SUSPENDED);
  ok("...while one suspended for the innings only bowls there",
     judge([...tamper, ...B1open.slice(0, 2), ...at(1, { kind: "bowler", bowler: "w2" })], at(1, ball({}))[0]) === null);
  ok("suspendedBowlers reads the match: w4 for innings 2, not w2",
     suspendedBowlers(new MatchFold(A2).view().innings, 2).has("w4") && !suspendedBowlers(new MatchFold(A2).view().innings, 2).has("w2"));
  // A later innings with play in it: a suspension in an earlier one is too late.
  ok("a suspension in an innings play has moved on from is refused",
     judge([...A2, ...at(2, bowler({ bowler: "w5" })), ...runs(2, 0)], at(0, S("w1", "beamers"))[0]) === REFUSAL.LATER_INNINGS_STARTED);
  ok("the pad's gate says why, in its own words", scoringReadiness(deriveInnings(suspended)).blocked[0]?.code === "bowler_suspended");
}

// ── Q. Retired hurt: when he may resume; no retirement once it is over (SCRBRD-071) ──
group("Q. Retired hurt resumes only at a wicket or another's retirement; none once the innings is over");
{
  // p1 on strike, p2 at the other end, two dots.
  const L = [...open(0), ...runs(0, 0, 0)];
  const hurt = (/** @type {string} */ id) => retire({ batter: id, reason: "hurt" });
  const p2Off = [...L, ...at(0, hurt("p2"))];
  ok("his own vacancy, straight back: refused",
     judge(p2Off, at(0, batters({ nonStriker: "p2" }))[0]) === REFUSAL.RESUME_NOT_YET);
  ok("...at either end", judge(p2Off, at(0, batters({ striker: "p2", nonStriker: "p1" }))[0]) === REFUSAL.RESUME_NOT_YET);
  ok("...while the next batter in is taken", judge(p2Off, at(0, batters({ nonStriker: "p3" }))[0]) === null);

  // The next batter's arrival undone: the end is his own again.
  const arrival = at(0, batters({ nonStriker: "p3" }))[0];
  const undone = [...p2Off, arrival, ...at(0, voidEvent({ target: arrival.id }))];
  ok("the next batter's arrival undone: still his own vacancy, still refused",
     judge(undone, at(0, batters({ nonStriker: "p2" }))[0]) === REFUSAL.RESUME_NOT_YET);

  const p3In = [...p2Off, arrival, ...runs(0, 0)];
  const wicket = [...p3In, ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("after a wicket: taken", judge(wicket, at(0, batters({ striker: "p2" }))[0]) === null);

  const p3Off = [...p3In, ...at(0, hurt("p3"))];
  ok("after another batter's retirement: taken", judge(p3Off, at(0, batters({ nonStriker: "p2" }))[0]) === null);
  ok("...but not the batter who has just retired", judge(p3Off, at(0, batters({ nonStriker: "p3" }))[0]) === REFUSAL.RESUME_NOT_YET);

  const outNoBall = [...p2Off, ...at(0, retire({ batter: "p1", reason: "out" }))];
  ok("after a wicket with no ball (retired out): taken",
     judge(outNoBall, at(0, batters({ striker: "p2", nonStriker: "p3" }))[0]) === null);
  const timedOut = [...p2Off, ...at(0, retire({ batter: "p3", reason: "timed_out" }))];
  ok("after the incoming batter is timed out: taken", judge(timedOut, at(0, batters({ nonStriker: "p2" }))[0]) === null);

  // Two off at once: the first went before the second.
  const bothOff = [...L, ...at(0, hurt("p2"), hurt("p1"))];
  ok("two retired at once: the first may resume, at the second's retirement",
     judge(bothOff, at(0, batters({ striker: "p2", nonStriker: "p3" }))[0]) === null);
  ok("...the second may not", judge(bothOff, at(0, batters({ striker: "p3", nonStriker: "p1" }))[0]) === REFUSAL.RESUME_NOT_YET);
  ok("...nor both together", judge(bothOff, at(0, batters({ striker: "p2", nonStriker: "p1" }))[0]) === REFUSAL.RESUME_NOT_YET);

  // Two retired, one after the other: the first comes back when the second goes.
  const later = [...p3In, ...at(0, hurt("p1"))];
  ok("two retired in turn: the first resumes after the second retires",
     judge(later, at(0, batters({ striker: "p2" }))[0]) === null);
  ok("...and the second, straight back, is refused", judge(later, at(0, batters({ striker: "p1" }))[0]) === REFUSAL.RESUME_NOT_YET);

  // Back once, off again: judged from the second retirement.
  const backAgain = [...wicket, ...at(0, batters({ striker: "p2" })), ...runs(0, 0), ...at(0, hurt("p2"))];
  ok("resumed, retired again, straight back: refused (his latest retirement counts)",
     judge(backAgain, at(0, batters({ striker: "p2" }))[0]) === REFUSAL.RESUME_NOT_YET);
  ok("the fold records each retirement with the wickets when he went",
     JSON.stringify(deriveInnings(backAgain).retirements.map((r) => [r.batter, r.wickets])) === JSON.stringify([["p2", 0], ["p2", 1]]),
     deriveInnings(backAgain).retirements);

  // Retired out does not come back at all (group K); nor at a later wicket.
  const roLater = [...L, ...at(0, retire({ batter: "p2", reason: "out" }), batters({ nonStriker: "p3" })),
                   ...runs(0, 0), ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("retired out, even after a later wicket: out", judge(roLater, at(0, batters({ striker: "p2" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);

  // No retirement once the innings is over or closed.
  const overs = [...open(0), ...runs(0, 1, 0, 0, 0, 0, 0), ...at(0, bowler({ bowler: "w2" })), ...runs(0, 0, 0, 0, 0, 0, 0)];
  ok("the overs are done: a retirement is refused as over", judge(overs, at(0, hurt("p1"))[0]) === REFUSAL.INNINGS_OVER);
  const sealed = [...overs, ...at(0, sealInnings(deriveInnings(overs)))];
  ok("...and as closed once sealed", judge(sealed, at(0, hurt("p1"))[0]) === REFUSAL.INNINGS_CLOSED);
  const small = at(0, inningsStart({ battingTeam: "A", bowlingTeam: "B", squad: SQ_A.slice(0, 2), bowlingSquad: SQ_B, overs: 2 }),
                   batters({ striker: "p1", nonStriker: "p2" }), bowler({ bowler: "w1" }), ball({}),
                   ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }));
  ok("all out: the batter left is refused as over", deriveInnings(small).complete === true
     && judge(small, at(0, hurt("p2"))[0]) === REFUSAL.INNINGS_OVER);
  const early = [...L, ...at(0, inningsEnd({ reason: INNINGS_END_REASON.DECLARED, confirmed: { runs: 0, wickets: 0, balls: 2 } }))];
  ok("declared: refused as closed", judge(early, at(0, hurt("p1"))[0]) === REFUSAL.INNINGS_CLOSED);
  ok("...a retirement in play is taken as it always was", judge(L, at(0, hurt("p1"))[0]) === null);
}

// ── R. Retired out resumes with the opposing captain's consent (Law 25.4.3; SCRBRD-071) ──
group("R. Retired out comes back only with the captain's consent, and only at a wicket or another's retirement");
{
  const L = [...open(0), ...runs(0, 0, 0)];
  const consent = (/** @type {Record<string, string>} */ end) => batters({ ...end, captainConsent: true });
  const roOff = [...L, ...at(0, retire({ batter: "p2", reason: "out" }))];
  ok("with consent, straight back into his own vacancy: refused as too soon",
     judge(roOff, at(0, consent({ nonStriker: "p2" }))[0]) === REFUSAL.RESUME_NOT_YET);
  ok("...without it: out", judge(roOff, at(0, batters({ nonStriker: "p2" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);

  const p3In = [...roOff, ...at(0, batters({ nonStriker: "p3" })), ...runs(0, 0)];
  const wicket = [...p3In, ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("after a wicket, with consent: taken", judge(wicket, at(0, consent({ striker: "p2" }))[0]) === null);
  ok("...without consent: still out", judge(wicket, at(0, batters({ striker: "p2" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);
  const hurtSince = [...p3In, ...at(0, retire({ batter: "p3", reason: "hurt" }))];
  ok("after another batter retires hurt, with consent: taken", judge(hurtSince, at(0, consent({ nonStriker: "p2" }))[0]) === null);

  ok("consent for a new batter: refused as a false record", judge(wicket, at(0, consent({ striker: "p4" }))[0]) === REFUSAL.CONSENT_NOT_RETIRED_OUT);
  ok("consent for a batter bowled: out", judge(wicket, at(0, consent({ striker: "p1" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);
  const hurtWicket = [...L, ...at(0, retire({ batter: "p2", reason: "hurt" }), batters({ nonStriker: "p3" })), ...runs(0, 0),
                      ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("consent for a batter retired HURT: refused — he needs none", judge(hurtWicket, at(0, consent({ striker: "p2" }))[0]) === REFUSAL.CONSENT_NOT_RETIRED_OUT);
  ok("...and he comes back without it", judge(hurtWicket, at(0, batters({ striker: "p2" }))[0]) === null);
  const timed = [...L, ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }), retire({ batter: "p3", reason: "timed_out" }),
                                 retire({ batter: "p2", reason: "hurt" }))];
  ok("consent for a batter timed out: out — timed out is not a retirement", judge(timed, at(0, consent({ striker: "p3" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);
  // An old W delivery naming retired out left no retirement on the record.
  const oldShape = [...L, ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "retired_out" }), batters({ striker: "p3" })), ...runs(0),
                    ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("the old shape (a W delivery) is not resumed with consent", judge(oldShape, at(0, consent({ striker: "p1" }))[0]) === REFUSAL.BATTER_ALREADY_OUT);

  // Over, or closed.
  const small = at(0, inningsStart({ battingTeam: "A", bowlingTeam: "B", squad: SQ_A.slice(0, 2), bowlingSquad: SQ_B, overs: 2 }),
                   batters({ striker: "p1", nonStriker: "p2" }), bowler({ bowler: "w1" }), ball({}), retire({ batter: "p2", reason: "out" }));
  ok("his retirement ended the innings: consent refused as over", deriveInnings(small).complete === true
     && judge(small, at(0, consent({ nonStriker: "p2" }))[0]) === REFUSAL.INNINGS_OVER);
  const played = [...roOff, ...at(0, batters({ nonStriker: "p3" })), ...runs(0, 0, 0, 0, 0), ...at(0, bowler({ bowler: "w2" })),
                  ...runs(0, 0, 0, 0, 0, 0, 0)];
  const sealed = [...played, ...at(0, sealInnings(deriveInnings(played)))];
  ok("...and as closed once sealed", deriveInnings(sealed).sealed === true
     && judge(sealed, at(0, consent({ striker: "p2" }))[0]) === REFUSAL.INNINGS_CLOSED);

  // The 25.4.4 timing counts a wicket even after it is taken back: p2 retires
  // out; p1 retires hurt; p2 comes back with consent (at p1's retirement) —
  // one wicket fewer; then a wicket falls, and p1 may come back at it.
  const chain = [...roOff, ...at(0, batters({ nonStriker: "p3" })), ...runs(0), ...at(0, retire({ batter: "p1", reason: "hurt" }))];
  ok("p2 back with consent at p1's retirement", judge(chain, at(0, consent({ striker: "p2" }))[0]) === null);
  const chain2 = [...chain, ...at(0, consent({ striker: "p2" }))];
  const chain3 = [...chain2, ...runs(0), ...at(0, ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }))];
  ok("...then a wicket falls (wickets back to 1, as when p1 went) and p1 may resume at it",
     deriveInnings(chain3).wickets === 1 && judge(chain3, at(0, batters({ striker: "p1" }))[0]) === null);
}

group("J. Every reason has words for the person who has to clear it");
{
  const missing = Object.values(REFUSAL).filter((r) => typeof REFUSAL_TEXT[r] !== "string");
  ok("REFUSAL_TEXT covers every REFUSAL", missing.length === 0, missing);
}

group("S. A wicket on a wide or a no-ball: only the ways out the Law allows (Law 22.9, Law 21.17)");
{
  const L = [...open(0), ...runs(0, 1)];
  const WD = BALL_TYPE.WIDE, NB = BALL_TYPE.NO_BALL;
  // A wide or no-ball carrying a method, as an older build or a hand-written
  // POST could send it: the constructor refuses these, so they are written raw.
  /** @param {string} type  @param {string} how  @param {object} [o] */
  const raw = (type, how, o = {}) => at(0, /** @type {LogEvent} */ ({ ...ball({ type, value: 0 }), dismissal: how, ...o }))[0];
  for (const how of ["run_out", "stumped", "hit_wicket", "obstructing_field"]) {
    ok(`${how} off a wide is taken`, judge(L, raw(WD, how)) === null, judge(L, raw(WD, how)));
  }
  for (const how of ["run_out", "hit_twice", "obstructing_field"]) {
    ok(`${how} off a no-ball is taken`, judge(L, raw(NB, how)) === null);
  }
  for (const how of ["bowled", "caught", "lbw", "hit_twice", "handled_ball", "retired_out", "timed_out"]) {
    ok(`${how} off a wide is refused — not_out_off_wide`, judge(L, raw(WD, how)) === REFUSAL.NOT_OUT_OFF_WIDE);
  }
  for (const how of ["bowled", "caught", "lbw", "stumped", "hit_wicket", "handled_ball"]) {
    ok(`${how} off a no-ball is refused — not_out_off_no_ball`, judge(L, raw(NB, how)) === REFUSAL.NOT_OUT_OFF_NO_BALL);
  }
  ok("...a spelling the vocabulary does not know is refused too", judge(L, raw(WD, "nonsense")) === REFUSAL.NOT_OUT_OFF_WIDE);
  ok("...and the words say which ways out there are", /run out, stumped, hit wicket or obstructing the field/.test(REFUSAL_TEXT.not_out_off_wide)
     && /run out, hit the ball twice or obstructing the field/.test(REFUSAL_TEXT.not_out_off_no_ball));
  ok("a plain wide and no-ball are taken as always", judge(L, at(0, ball({ type: WD, value: 2 }))[0]) === null
     && judge(L, at(0, ball({ type: NB, value: 1 }))[0]) === null);
  // The rules every wicket answers to.
  ok("a run out off a no-ball of a batter not in — not_at_crease", judge(L, raw(NB, "run_out", { dismissed: "p5" })) === REFUSAL.NOT_AT_CREASE);
  ok("...the end he was out at is taken on it", judge(L, raw(NB, "run_out", { dismissed: "p2", outAt: "bowler_end" })) === null);
  ok("...but not on a no-ball with no wicket — out_at_unknown", judge(L, at(0, /** @type {LogEvent} */ ({ ...ball({ type: NB, value: 1 }), outAt: "bowler_end" }))[0]) === REFUSAL.OUT_AT_UNKNOWN);
  const kept = [...L, ...at(0, /** @type {LogEvent} */ ({ kind: "keeper", keeper: "w3" }))];
  ok("a stumping off a wide credited to a fielder not keeping — stumped_not_keeper", judge(kept, raw(WD, "stumped", { fielder: "w4" })) === REFUSAL.STUMPED_NOT_KEEPER);
  ok("...by the keeper — taken", judge(kept, raw(WD, "stumped", { fielder: "w3" })) === null);
  // The fold reads what the Laws take, and nothing they refuse.
  const ro = deriveInnings([...L, at(0, ball({ type: NB, value: 1, dismissal: "run_out", dismissed: "p1", outAt: "striker_end" }))[0]]);
  ok("a run out off a no-ball: a wicket, no ball of the over", ro.wickets === 1 && ro.balls === 1 && ro.runs === 3);

  // After it, as after any wicket: the empty end is filled before the next
  // ball; the wicket can be undone while it is the latest event, and the
  // ball recorded again as it happened.
  const [nbro] = at(0, ball({ type: NB, value: 0, dismissal: "run_out", dismissed: "p1", outAt: "striker_end" }));
  const afterRo = [...L, nbro];
  ok("after a run out off a no-ball, the next ball waits for the batter coming in", judge(afterRo, at(0, ball({ value: 0 }))[0]) !== null);
  const [inComes] = at(0, batters({ striker: "p3" }));
  ok("...who is taken", judge(afterRo, inComes) === null);
  ok("...and then the ball", judge([...afterRo, inComes], at(0, ball({ value: 0 }))[0]) === null);
  const [undo] = at(0, voidEvent({ target: nbro.id }));
  ok("undo: a void of the run out off the no-ball, the latest event, is taken", judge(afterRo, undo) === null);
  const [stWd] = at(0, ball({ type: WD, value: 0, dismissal: "stumped" }));
  ok("...and the ball recorded again as it happened, a stumping off a wide, is taken", judge([...afterRo, undo], stWd) === null);
  const [undoOld] = at(0, voidEvent({ target: nbro.id }));
  ok("...but not a void of it once something follows: an amendment's", judge([...afterRo, inComes], undoOld) === REFUSAL.VOID_NOT_LATEST);
}

console.log("\n" + "─".repeat(52));
console.log(`LAWS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
