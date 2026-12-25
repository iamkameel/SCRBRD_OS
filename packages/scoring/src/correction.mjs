/**
 * AN APPROVED CORRECTION OF AN OLDER BALL.
 *
 * The ball as it should have been goes in the old one's place, and every other
 * ball stays as it was bowled. This works out what that takes, once, when the
 * correction is asked for and again when it is approved; the void that records
 * it carries the answer, and every fold reads it there (undo.mjs standing()).
 *
 *   THE OVER the umpire bowled stands (Law 17.5): its balls, its bowler and
 *     everything after it. A wide that was a fair ball makes a seven-ball over,
 *     the reverse a five-ball one, said with over_call as the pad says it.
 *   WHO FACED NEXT follows the corrected ball. Where that is not who the book
 *     had, nobody can work it out: whoever asks for the correction says, by name.
 *   A CLOSED INNINGS stays closed on the corrected figures; those the scorer
 *     confirmed are kept beside them (`confirmedWas`).
 *   THE CHASE'S TARGET follows the first innings, unless it was typed.
 *   A CHASE WON EARLIER than the book had it ends there: what was bowled after
 *     stays in the log and counts for nobody (Law 16.6).
 *   AN IMPOSSIBLE MATCH is refused, in words: whatever stood before the
 *     correction and the Laws would refuse after it.
 */
import { KIND, BALL_TYPE, OVER_CALL, UMPIRES_COUNT, INNINGS_END_REASON, DERIVED_END_REASONS, countsInOver } from "./events.mjs";
import { MatchFold, overOf } from "./replay.mjs";
import { lawsRefusal, REFUSAL_TEXT } from "./laws.mjs";
import { conditionsOf } from "./conditions.mjs";
import { standing } from "./undo.mjs";

/**
 * @typedef {{patch: Record<string, any>, skip: string[]}} CorrectionPlan
 * @typedef {{innings: number, target?: string, replacement?: any, neverBowled?: true, plan: CorrectionPlan}} CorrectionVoid
 * @typedef {{ok: true, voids: CorrectionVoid[], wonEarlier: boolean}
 *   | {ok: false, why: string, text: string, choices?: {id: string, name: string}[], next?: string}} CorrectionAnswer
 */

/** Why a correction cannot stand, in words. */
export const CORRECTION_TEXT = /* @__PURE__ */ Object.freeze({
  not_a_ball: "Only a ball that stands in the scorecard can be put right this way",
  the_umpires_over: "The umpire's count of the over stands, so his word on it is not taken out",
  who_faced_next: "Say who faced the next ball",
  who_was_in: "With this change the two batters who were in for the next ball cannot be worked out",
  only_ball_of_its_over: "It was the only ball of its over, so the over would never have been bowled",
  still_going: "With this change the innings would not have ended when it did",
  no_name: "This match was scored before each ball had a name of its own, so this ball cannot be put right without moving the others",
  does_not_fit: "What was scored after this ball does not fit with it",
});

/** What the hands and the eye recorded of a stroke: kept where the corrected ball still came off the bat. */
const STROKE = ["shot", "contact", "trajectory", "seg", "zone", "theta", "radius", "placementSource", "placementNull", "closePosition"];
/** What a correction may say of a ball. */
const SAYS = ["type", "value", "dismissal", "dismissed", "fielder", "outAt", "nbRuns", "nbType", "boundary", "facesNext", "notInOver"];
/** An event's name; one recorded before events had ids is itself. A plan can only change what has an id. @param {any} e */
const nameOf = (e) => e.id ?? e;
const STRUCK = /* @__PURE__ */ new Set([BALL_TYPE.RUN, BALL_TYPE.WICKET, BALL_TYPE.NO_BALL]);

/**
 * The whole ball a correction writes, from the one in the book and what is said of it.
 * @param {any} was  the ball as it stands  @param {any} says  @returns {any}
 */
export function replacementFor(was, says) {
  /** @type {any} */ const out = {};
  for (const k of SAYS) if (says?.[k] != null) out[k] = says[k];
  if (out.type == null) out.type = was.type ?? BALL_TYPE.RUN;
  if (out.value == null) out.value = 0;
  if (STRUCK.has(out.type) && STRUCK.has(was.type ?? BALL_TYPE.RUN)) for (const k of STROKE) if (was[k] != null) out[k] = was[k];
  // What it does not say, of a ball still of that kind, is as it was.
  if (out.type === was.type) {
    if (out.type === BALL_TYPE.NO_BALL && out.nbType == null && was.nbType != null) out.nbType = was.nbType;
    if (out.dismissal != null && out.dismissal === was.dismissal) {
      if (out.fielder == null && was.fielder != null) out.fielder = was.fielder;
      if (out.dismissed == null && was.dismissed != null) out.dismissed = was.dismissed;
      if (out.outAt == null && was.outAt != null && out.dismissed === was.dismissed) out.outAt = was.outAt;
    }
  }
  // Whether the ball was one of the over's is the umpire's word, whatever was scored off it; and who faced next, where the
  // batters chose. After an offence no wicket falls (the Laws refuse the two together), so a wicket says neither.
  if (out.notInOver == null && was.notInOver != null && out.type !== BALL_TYPE.WIDE && out.type !== BALL_TYPE.NO_BALL
      && (was.notInOver === UMPIRES_COUNT || out.type !== BALL_TYPE.WICKET)) {
    out.notInOver = was.notInOver;
    if (out.facesNext == null && was.facesNext != null) out.facesNext = was.facesNext;
  }
  return out;
}

/** The first innings' runs and one more, or two innings a side's sum: the target this innings' start would freeze.
 *  @param {any[]} innings  @param {number} i  @param {any} start  @param {import("./replay.mjs").FoldContext} ctx */
function chaseTarget(innings, i, start, ctx) {
  const key = start.teamKey ?? start.battingTeam;
  const pair = start.superOver ?? null;
  const two = conditionsOf(ctx)["format.innings_per_side"] === 2;
  if (two && i !== 3) return null;
  let sum = 1, any = false;
  for (let j = two ? 0 : i - 1; j < i; j++) {
    const x = innings[j];
    if (!x || (x.superOver ?? null) !== pair) continue;
    any = true;
    sum += (x.teamKey ?? x.battingTeam) === key ? -x.runs : x.runs;
  }
  return any ? sum : null;
}

/**
 * What approving this correction would write, or why it cannot be.
 *
 * @param {import("./events.mjs").LogEvent[]} events  the match's log, in order, voids and earlier corrections included
 * @param {import("./replay.mjs").FoldContext} ctx
 * @param {{target: string, replacement?: any, neverBowled?: boolean, facedNext?: string | null}} ask
 *   replacement: the whole ball (replacementFor()); neverBowled: it is taken out, and nothing replaces it (a ball never bowled, or any other event)
 * @returns {CorrectionAnswer}
 */
export function planCorrection(events, ctx, { target, replacement = null, neverBowled = false, facedNext = null }) {
  const no = (/** @type {keyof typeof CORRECTION_TEXT} */ why, /** @type {any} */ more = {}) =>
    /** @type {CorrectionAnswer} */ ({ ok: false, why, text: CORRECTION_TEXT[why], ...more });
  const now = standing(events).map((s) => s.ev);
  const old = now.find((e) => e.id === target);
  // An event that is no ball (a change of ends, an award) can be taken out, and nothing can take its place.
  if (target == null || !old || old.kind === KIND.INNINGS_START || old.kind === KIND.INNINGS_END || (!neverBowled && (old.kind !== KIND.BALL || replacement == null))) return no("not_a_ball");
  if (old.kind === KIND.OVER_CALL) return no("the_umpires_over");
  const at = old.innings ?? 0;

  // ── As the book has it: each ball's over, and what the Laws say of each event ──
  const before = new MatchFold([], ctx);
  /** @type {Map<any, any>} */ const was = new Map();
  /** @type {Map<any, {striker: any, nonStriker: any}>} */ const crease = new Map();
  /** @type {any} */ let last = null;
  for (const ev of now) {
    const v = before.view(), i = ev.innings ?? 0, inn = v.innings[i];
    /** @type {any} */ const note = { why: ev.id == null && ev.kind !== KIND.BALL ? null : lawsRefusal(v, ev), complete: inn?.complete === true,
                                       chase: ev.kind === KIND.INNINGS_START ? chaseTarget(v.innings, i, ev, before.ctx) : null };
    crease.set(nameOf(ev), { striker: inn?.striker ?? null, nonStriker: inn?.nonStriker ?? null });
    before.push(ev);
    const live = /** @type {any} */ (before.byInnings.get(i)).inn;
    if (ev.kind === KIND.BALL) { note.over = `${i}/${live.overLog[live.overLog.length - 1].over}`; note.done = closed(live); last = note; }
    // The umpire's word may follow the over's last ball.
    else if (ev.kind === KIND.OVER_CALL && last) last.done = closed(live);
    if (ev.kind === KIND.INNINGS_END) { note.sealed = live.sealed === true; note.reason = live.endReason; }
    was.set(nameOf(ev), note);
  }

  // The log with this correction in it and no plan yet: the plan is worked out whole each time.
  // Who faced a ball, said for an earlier correction, still stands; the ball after this one is asked again.
  /** @type {Record<string, any>} */ const saidPairs = {};
  for (const ev of /** @type {any[]} */ (events)) {
    if (ev.kind !== KIND.VOID || ev.plan == null) continue;
    const i = ev.innings ?? 0;
    for (const k of Object.keys(saidPairs)) if (saidPairs[k].innings === i) delete saidPairs[k];
    for (const [k, p] of Object.entries(ev.plan.patch ?? {})) if (/** @type {any} */ (p).pair) saidPairs[k] = { innings: i, pair: /** @type {any} */ (p).pair };
  }
  const bare = events.map((ev) => (ev.kind === KIND.VOID && /** @type {any} */ (ev).plan != null ? { ...ev, plan: undefined } : ev));
  /** @type {any[]} */
  const log = standing([...bare, /** @type {any} */ ({ kind: KIND.VOID, innings: at, target, ...(neverBowled ? {} : { replacement }) })]).map((s) => s.ev);
  const from = now.indexOf(old);
  const since = new Set(now.slice(from + 1).map(nameOf));
  const later = new Set(now.slice(from + 1).filter((e) => e.kind === KIND.BALL && (e.innings ?? 0) === at).map(nameOf));
  const next = log.find((e) => later.has(nameOf(e))) ?? null;
  if (next?.id != null) delete saidPairs[next.id];

  // Who opened is who opened, whoever took the first ball that stands.
  /** @type {Set<any>} */ const openers = new Set();
  /** @type {Set<number>} */ const begun = new Set();
  for (const e of events) {
    if (e.kind === KIND.BALL) begun.add(e.innings ?? 0);
    else if (e.kind === KIND.BATTERS && !begun.has(e.innings ?? 0)) openers.add(e.id);
  }

  /** Fold it again, each other ball as it was bowled. @param {{striker: string, nonStriker: string} | null} said */
  const walk = (said) => {
    const fold = new MatchFold([], ctx);
    /** @type {Record<string, any>} */ const patch = {};
    /** @type {Set<string>} */ const skip = new Set();
    let unnamed = false;
    const put = (/** @type {string} */ id, /** @type {any} */ p) => { if (id == null) unnamed = true; else patch[id] = { ...patch[id], ...p }; };
    const drop = (/** @type {string} */ id) => { if (id == null) unnamed = true; else skip.add(id); };
    /** @type {Record<string, any>} */ const pairs = Object.fromEntries(Object.entries(saidPairs).map(([k, x]) => [k, x.pair]));
    if (next?.id != null && said) pairs[next.id] = said;
    // A pair that was said takes the place of the batters events between its ball and the one before.
    for (const id of Object.keys(pairs)) {
      const k = log.findIndex((e) => e.id === id);
      for (let j = k - 1; j >= 0 && !(log[j].kind === KIND.BALL && log[j].innings === log[k].innings); j--) {
        if (log[j].kind === KIND.BATTERS && log[j].innings === log[k].innings && log[j].captainConsent !== true && !openers.has(log[j].id)) drop(log[j].id);
      }
    }
    /** @type {string | null} */ let bad = null;
    /** @type {{id: string, name: string}[] | null} */ let choices = null;
    /** @type {Set<string>} */ let could = new Set();
    let wonEarlier = false;
    const atCrease = (/** @type {any} */ inn) => [inn.striker, inn.nonStriker].filter((x) => x != null);
    const start = crease.get(target);
    if (neverBowled && start) could = new Set(atCrease(start));

    for (let k = 0; k < log.length; k++) {
      let ev = log[k];
      const i = ev.innings ?? 0, note = was.get(nameOf(ev)) ?? {};
      if (ev.id != null && skip.has(ev.id)) continue;
      let v = fold.view(), inn = /** @type {any} */ (v.innings[i]);
      // Won already, and not in the book: nobody's.
      if (inn?.complete && inn.endReason === INNINGS_END_REASON.TARGET && !inn.sealed && !note.complete && ev.kind !== KIND.INNINGS_END) {
        drop(ev.id); wonEarlier = true; continue;
      }
      if (ev.kind === KIND.INNINGS_START && ev.target != null && note.chase === ev.target) {
        const t = chaseTarget(v.innings, i, ev, fold.ctx);
        if (t != null && t !== ev.target) { put(ev.id, { target: t }); ev = { ...ev, target: t }; }
      }
      if (ev === next && said == null) {
        const c = /** @type {any} */ (crease.get(nameOf(ev)));
        // Taking out the innings' first ball can leave nobody named yet.
        if ((inn?.striker ?? null) !== c.striker || (inn?.nonStriker ?? null) !== c.nonStriker) {
          if (ev.id == null) unnamed = true;
          choices = [...could].map((id) => ({ id, name: inn?.batsmen.find((/** @type {any} */ b) => b.id === id)?.name ?? id }));
          return { patch, skip, bad, choices, wonEarlier, unnamed };
        }
      }
      if (ev.kind === KIND.BALL && pairs[ev.id]) {
        put(ev.id, { pair: pairs[ev.id] });
        fold.push(/** @type {any} */ ({ kind: KIND.BATTERS, innings: i, ...pairs[ev.id] }));
        v = fold.view(); inn = v.innings[i];
      }
      if (ev.kind === KIND.BALL && inn?.overReopened && countsInOver(ev)) {
        put(ev.id, { notInOver: UMPIRES_COUNT }); ev = { ...ev, notInOver: UMPIRES_COUNT };
      }
      if (ev.kind === KIND.INNINGS_END && note.sealed) {
        // Closed on the figures as they now are, and those confirmed kept beside them.
        const reason = inn.complete ? inn.endReason : ev.reason;
        if (DERIVED_END_REASONS.has(ev.reason) && !inn.complete) return { patch, skip, bad: "still_going", choices, wonEarlier, unnamed };
        const c = ev.confirmed;
        if (c.runs !== inn.runs || c.wickets !== inn.wickets || c.balls !== inn.balls || reason !== ev.reason) {
          const p = { confirmed: { ...c, runs: inn.runs, wickets: inn.wickets, balls: inn.balls }, confirmedWas: { ...(ev.confirmedWas ?? c) }, reason };
          put(ev.id, p); ev = { ...ev, ...p };
        }
      }
      const why = ev.id == null && ev.kind !== KIND.BALL ? null : lawsRefusal(v, ev);
      if (why && !note.why && bad == null) bad = why;
      if (bad != null && ev === next) return { patch, skip, bad, choices, wonEarlier, unnamed };
      if (bad != null && !(next && log.indexOf(next) > k)) return { patch, skip, bad, choices, wonEarlier, unnamed };
      if (ev.kind === KIND.BATTERS && i === at && since.has(nameOf(ev))) for (const id of [ev.striker, ev.nonStriker]) if (id != null && start && id !== start.striker && id !== start.nonStriker) could.add(id);
      fold.push(ev);
      const live = /** @type {any} */ (fold.byInnings.get(i)).inn;
      if (ev.id === target) could = new Set(atCrease({ ...live }));
      if (ev.kind !== KIND.BALL) continue;
      // ── The over, as the umpire bowled it ──
      const rest = log.slice(k + 1);
      const more = rest.findIndex((e) => e.kind === KIND.BALL && was.get(nameOf(e))?.over === note.over);
      const says = (/** @type {string} */ call) => {
        const upto = rest.findIndex((e) => e.kind === KIND.BALL && (e.innings ?? 0) === i);
        return (upto < 0 ? rest : rest.slice(0, upto)).some((e) => e.kind === KIND.OVER_CALL && (e.innings ?? 0) === i && e.call === call);
      };
      /** @type {string | null} */ let call = null;
      if (closed(live) && more >= 0 && !says(OVER_CALL.ONE_MORE)) call = OVER_CALL.ONE_MORE;
      else if (!closed(live) && more < 0 && !says(OVER_CALL.OVER) && doneIn(note.over)) call = OVER_CALL.OVER;
      // A chase won or a side all out on this ball: the over goes no further.
      if (call) { const x = fold.view().innings[i]; if (x.complete && x.endReason !== INNINGS_END_REASON.OVERS) call = null; }
      if (call) { put(ev.id, { overCall: call }); fold.push(/** @type {any} */ ({ kind: KIND.OVER_CALL, innings: i, call })); }
    }
    return { patch, skip, bad, choices, wonEarlier, unnamed };
  };
  /** Had the book this over finished? @param {string} over */
  const doneIn = (over) => { for (const n of was.values()) if (n.over === over && n.done) return true; return false; };

  if (neverBowled && old.kind === KIND.BALL) {
    const over = was.get(target)?.over;
    if (doneIn(over) && ![...was].some(([id, n]) => id !== target && n.over === over)) return no("only_ball_of_its_over");
  }
  let out = walk(null);
  if (out.unnamed) return no("no_name");
  if (out.choices) {
    if (out.choices.length !== 2) return no("who_was_in");
    const said = out.choices.find((c) => c.id === facedNext);
    if (!said) return no("who_faced_next", { choices: out.choices, next: next.id });
    const other = /** @type {{id: string}} */ (out.choices.find((c) => c !== said));
    out = walk({ striker: said.id, nonStriker: other.id });
    if (out.unnamed) return no("no_name");
  }
  if (out.bad === "still_going") return no("still_going");
  if (out.bad) return no("does_not_fit", { law: out.bad, text: `${CORRECTION_TEXT.does_not_fit}: ${REFUSAL_TEXT[/** @type {keyof typeof REFUSAL_TEXT} */ (out.bad)] ?? out.bad}` });

  // One void for the ball, and one for any other innings the change reaches
  // (or an earlier correction's plan did): an innings' last plan is the whole of it.
  const inningsOf = new Map(events.filter((e) => e.id != null).map((e) => [e.id, e.innings ?? 0]));
  const planned = new Set(events.filter((e) => /** @type {any} */ (e).plan != null).map((e) => e.innings ?? 0));
  /** @param {number} i @returns {CorrectionPlan} */
  const planOf = (i) => ({
    patch: Object.fromEntries(Object.entries(out.patch).filter(([id]) => inningsOf.get(id) === i)),
    skip: [...out.skip].filter((id) => inningsOf.get(id) === i),
  });
  /** @type {CorrectionVoid[]} */
  const voids = [{ innings: at, target, ...(neverBowled ? { neverBowled: /** @type {const} */ (true) } : { replacement }), plan: planOf(at) }];
  for (const i of [...new Set(inningsOf.values())].sort((a, b) => a - b)) {
    if (i === at) continue;
    const plan = planOf(i);
    if (planned.has(i) || Object.keys(plan.patch).length || plan.skip.length) voids.push({ innings: i, plan });
  }
  return { ok: true, voids, wonEarlier: out.wonEarlier };
}

/** Has the over its last ball was in ended? @param {any} inn */
function closed(inn) {
  const over = inn.overLog[inn.overLog.length - 1]?.over;
  return over != null && overOf(inn) !== over;
}

/** The voids an approval writes, as events. @param {CorrectionVoid[]} voids  @param {string} id  @param {string} reason */
export const correctionVoids = (voids, id, reason) =>
  voids.map((v, k) => /** @type {any} */ ({ kind: KIND.VOID, id: k ? `${id}:${v.innings}` : id, reason, ...v }));
