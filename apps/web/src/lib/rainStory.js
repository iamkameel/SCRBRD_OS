/**
 * Does the record say rain stopped this match, or ended it with no result? Only the scorer's own stop says
 * why (the rain sheet, scorer/rainSheet.jsx): a revision, bad light, a wet ground or a fixture merely called off
 * say nothing of rain, and are answered null.
 * @param {any} inn  the board's innings (the fold's), or null
 * @param {string | null | undefined} outcome  the match's: the server's decision, else the fold's
 * @returns {"stopped" | "ended" | null}
 */
export function rainStory(inn, outcome) {
  if (inn?.stopped) return inn.stopped.reason === "rain" ? "stopped" : null;
  const last = inn?.interruptions?.[inn.interruptions.length - 1];
  // Sealed with play still stopped: the stop ended the innings (oversAtResume null).
  if (!last || last.reason !== "rain" || last.oversAtResume !== null) return null;
  return outcome === "no_result" || outcome === "abandoned" ? "ended" : null;
}
