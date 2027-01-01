/**
 * After the match, one boy's shots are his own (Kameel, 27 Dec 2026; db/262).
 * The server sends a match that is over without them, and says so beside the
 * log (`shots`, GET /matches/:id/events). Here is what a screen draws then.
 * Nothing here decides anything: what is held was not sent.
 */

/** The one line where a chart of his would be. */
export const HELD_LINE = "Where he hit it is for him, his family and his coaches once the match is over.";
/** A side's chart that would be nearly one batter's, and a bowler's. */
export const FEW_LINE = "Too few batters scored here to draw it for the side.";

/**
 * What of one innings is held from this reader, or null where nothing is: the
 * match is live, or every batter in it is his to read.
 * @param {{boys: string[], side: any[], bowlers: any[]} | null | undefined} shots  the server's word
 * @param {any} inn  the innings as folded  @param {number} i  its place in the match
 */
export function heldIn(shots, inn, i) {
  if (!shots) return null;
  const his = new Set(shots.boys ?? []);
  if ((inn?.ballLog ?? []).every((/** @type {any} */ b) => his.has(b.strikerId))) return null;
  return {
    /** Is this batter's own chart here? @param {string | null | undefined} id */
    has: (id) => !!id && his.has(id),
    /** The side's, by sector: how many scoring shots; null where no shot was placed. */
    side: (shots.side ?? []).find((c) => c.innings === i) ?? null,
    /** Where each bowler who is this reader's was hit. */
    bowlers: (shots.bowlers ?? []).filter((c) => c.innings === i),
  };
}

/**
 * The side's sectors for the big screen's areas panel, as the public read gives them; null while nothing is held (the fold has them).
 * @param {{side: any[]} | null | undefined} shots
 */
export const sectorsOver = (shots) => (shots ? shots.side.flatMap((c) => c.sectors.map((/** @type {any} */ s) => ({ innings: c.innings, sector: s.sector, shots: s.shots, runs: null }))) : null);
