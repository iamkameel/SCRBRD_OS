import { givesFreeHit } from "@scrbrd/scoring";

/**
 * An extra in two taps (SCRBRD-100 item 3): the kind, then the runs.
 *
 * The kinds are on the pad's strip, on every phase and under Basic Scoring;
 * a kind opens its runs in the pad's own space, one of them marked as the
 * likely answer — 0 for a wide or a no-ball, 1 for a bye or a leg bye (the
 * least a bye can be, and the commonest) — and a tap on any of them records.
 * The no-ball asks its type (a front-foot no-ball is a free hit) and
 * whose the runs are on the same panel, each already set to the commonest
 * answer, so a front-foot no-ball is still two taps and a height no-ball
 * three.
 *
 * WHAT A TAP RECORDS IS NOT DECIDED HERE. extraCall() names the engine
 * handler and the arguments the pad passed to it before the two taps, so
 * each extra is the event it always was (apps/web/test/pad-feel.test.mjs
 * builds every one both ways and compares the bytes):
 *
 *   wide      recordWide(runs)          → commitBall("Wd", runs, …, hubApproach),
 *                                          the one-tap wide at runs 0
 *   no-ball   recordNoBall(type, runs, whose)  the no-ball sheet's own confirm
 *   bye, leg bye  onCommitDetailed(kind, runs, shot, seg, zone)  the outcome
 *             phase's byes (with the shot and area chosen so far) and Basic
 *             Scoring's (with none)
 */

/** The kinds, in the strip's order. `runs` are the keys offered; `likely` is marked. */
export const EXTRAS = Object.freeze([
  { kind: "Wd", label: "Wide", runs: [0, 1, 2, 3, 4], likely: 0 },
  { kind: "Nb", label: "No ball", runs: [0, 1, 2, 3, 4, 5, 6], likely: 0 },
  { kind: "B", label: "Bye", runs: [1, 2, 3, 4, 5], likely: 1 },
  { kind: "LB", label: "Leg bye", runs: [1, 2, 3, 4, 5], likely: 1 },
]);
export const extraOf = (kind) => EXTRAS.find((e) => e.kind === kind) ?? null;

/**
 * The no-ball's two questions, each with its commonest answer first.
 * "Waist high" is a full toss that passed above the striker's waist without
 * landing — never a bouncer: from 1 October 2026 (the Laws' 4th Edition,
 * SCRBRD-113) a bouncer over head height is a wide, and the Wide panel says
 * so. The bare "Height" read as either.
 */
export const NB_TYPES = Object.freeze([
  { id: "front_foot", label: "Front foot" },
  { id: "height", label: "Waist high" },
  { id: "beamer", label: "Beamer" },
]);
export const NB_FROM = Object.freeze([
  { id: null, label: "Off the bat" },
  { id: "byes", label: "Byes" },
  { id: "leg_byes", label: "Leg byes" },
]);
export const NB_DEFAULT = Object.freeze({ type: "front_foot", from: null });
/**
 * Four or six off a no-ball that did not reach the rope (RECOGNITION R12,
 * P8): all run, or with overthrows. The scorer says so with one tap on the
 * panel ("All run, not a boundary"); untouched, a four or six off the bat is
 * a boundary, as the run keys' "Four, boundary" and "Six, maximum" are. Only
 * runs off the bat that are four or six carry it: byes are no boundary of
 * the batter's, and no other figure is one.
 * @param {{from?: string|null, notBoundary?: boolean} | null | undefined} nb  @param {number} runs
 */
export const nbNotBoundary = (nb, runs) => nb?.notBoundary === true && nb.from == null && (runs === 4 || runs === 6);
/**
 * Whether this kind of no-ball earns a free hit: a front-foot one only
 * (Kameel, 28 Oct 2026, the Laws audit Q2 and F12), the engine's own rule
 * (givesFreeHit(), FREE_HIT_NB_TYPES), so the panel's note and the fold's
 * free hit cannot disagree. It used to say a height no-ball or a beamer.
 */
export const nbFreeHit = (type) => givesFreeHit({ type: "Nb", nbType: type });

/**
 * Does the one-run penalty of a wide or a no-ball win it on its own? Then the
 * match ended on the call (Law 16.5.1): no run after it is anyone's, and no
 * wicket falls, so the panels offer neither.
 * @param {{runs?: number, target?: number | null, complete?: boolean} | null | undefined} inn
 */
export const winsOnCall = (inn) => inn?.target != null && !inn.complete && (inn.runs ?? 0) + 1 >= inn.target;
export const winsOnCallWords = (kind) => `The ${kind === "Nb" ? "no ball" : "wide"} wins it. The match is over on the call, so nothing after it counts.`;

/**
 * The runs of an extra, in words: its key's accessible name and the
 * panel's question.
 */
export function runsWords(kind, n) {
  const pl = (one, many) => `${n} ${n === 1 ? one : many}`;
  switch (kind) {
    case "Wd": return n === 0 ? "Wide: 1 to extras, no run taken" : `Wide and ${pl("run", "runs")}: ${n + 1} to extras`;
    case "Nb": return n === 0 ? "No ball: 1 to extras, no runs off it" : `No ball and ${pl("run", "runs")}: ${n + 1} in all`;
    case "B": return pl("bye", "byes");
    case "LB": return pl("leg bye", "leg byes");
    default: return String(n);
  }
}

/**
 * What a wide's or a no-ball's runs key says: what the score goes up by, and
 * under it the runs taken. The call is one run on its own, whether or not
 * they ran (Laws 21.13, 22.6), so its first key is +1 and never "+0", which
 * read as though the wide gave nothing (Kameel, 30 Dec 2026). Byes and leg
 * byes have no run of their own: null.
 * @param {string} kind  @param {number} n  @returns {{adds: string, off: string} | null}
 */
export const extraFace = (kind, n) => (kind === "Wd" || kind === "Nb"
  ? { adds: `+${n + 1}`, off: n === 0 ? "no run" : `${n} run${n === 1 ? "" : "s"}` } : null);

/**
 * The engine call an extra's second tap makes: `{to, args}`, where `to` is
 * "wide" (recordWide), "noBall" (recordNoBall) or "commit"
 * (onCommitDetailed).
 *
 * @param {"Wd"|"Nb"|"B"|"LB"} kind
 * @param {number} runs
 * @param {{basic?: boolean, shot?: string|null, area?: {seg: number, zone: string}|null,
 *          nb?: {type: string, from: string|null, notBoundary?: boolean}}} [pad]  what the pad knows so far
 */
export function extraCall(kind, runs, { basic = false, shot = null, area = null, nb = NB_DEFAULT } = {}) {
  switch (kind) {
    case "Wd": return { to: "wide", args: [runs] };
    // Whose the runs are is asked only of runs there are (SCRBRD-068): with
    // none, the answer is not written, whatever the panel showed.
    // A four or six all run is said only when the scorer said it (P8): the
    // call is otherwise the three arguments it always was.
    case "Nb": return { to: "noBall", args: [nb.type, runs, runs > 0 ? nb.from : null, ...(nbNotBoundary(nb, runs) ? [true] : [])] };
    case "B":
    case "LB":
      // Basic Scoring never has a shot or an area; the three phases carry
      // what was chosen before the extra (nothing, on the idle pad).
      return basic
        ? { to: "commit", args: [kind, runs, null, null, null] }
        // A point from the Area step (SCRBRD-101) goes on whole, as the runs'
        // does; a bare {seg, zone} is a sector, recorded as it always was.
        : { to: "commit", args: [kind, runs, shot, area?.seg ?? null, area?.zone ?? null,
            ...(area?.placementSource || area?.placementNull ? [area] : [])] };
    default: return null;
  }
}
