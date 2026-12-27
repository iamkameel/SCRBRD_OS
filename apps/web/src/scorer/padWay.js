/**
 * The way of scoring chosen on the pad's menu, kept on this phone for the match in hand: a page reloaded with no
 * signal, or a pad left and opened again, asks as it did. One match's, the last; its id, the innings and the choice.
 */
const KEY = "scrbrd:pad-way";

/** @param {string | null | undefined} matchId @returns {{ innings: number, basic: boolean } | null} */
export function keptWay(matchId) {
  try { const w = JSON.parse(localStorage.getItem(KEY) ?? "null"); return matchId && w?.match === matchId ? { innings: w.innings, basic: !!w.basic } : null; }
  catch { return null; }
}

/** @param {string | null | undefined} matchId @param {{ innings: number, basic: boolean }} way */
export function keepWay(matchId, way) {
  try { if (matchId) localStorage.setItem(KEY, JSON.stringify({ match: matchId, ...way })); } catch { /* private window: as long as the page */ }
}
