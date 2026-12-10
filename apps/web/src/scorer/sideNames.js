/**
 * A side's name for a person, kept apart from its key.
 *
 * On a fixture the Match Centre opens, the pad's `team1` / `team2` are the
 * home side's team code ("1XI") and the away side's text, and those are the
 * keys the ball log writes (innings_start's battingTeam and teamKey, through
 * firstInningsSides and opening.js). The fold, the Match Centre's side
 * matching, results and careers all read them back, so they never change.
 * What a person reads on the pad is the side's full name instead, worked out
 * by the Match Centre's own rule (lib/matchCentre.js sidesOf), so the pad and
 * the Match Centre name a side the same way: "Westville Boys' High 1XI".
 *
 * Practice, the Pilot Match and the demonstration's setup carry no labels:
 * there a side's name is its key, and the namer hands it back unchanged.
 * Pure but for the context: the namer is a function of the pad's config.
 */
import { createContext, useContext } from "react";
import { sidesOf } from "../lib/matchCentre.js";

/** @typedef {(name: any) => any} SideNamer */

/** @type {SideNamer} */
const asIs = (x) => x;

/**
 * The fixture's two sides in full, from the pad's config: the labels and
 * codes App.jsx passes beside team1 / team2. Null for a side with no name.
 * @param {any} match  the pad's config
 * `form` "short" is the Match Centre's code form ("HIL 1XI"), for where a
 * full name has no room: the title bar on a phone, up to 480px.
 * @param {"full" | "short"} [form]
 * @returns {{home: string | null, away: string | null}}
 */
export function padSides(match, form = "full") {
  const s = sidesOf({
    homeTeam: match?.team1, awayTeam: match?.team2,
    homeLabel: match?.homeLabel ?? null, awayLabel: match?.awayLabel ?? null,
    homeCode: match?.homeCode ?? null, awayCode: match?.awayCode ?? null,
    awayTeamCode: match?.awayTeamCode ?? null,
  });
  const named = (/** @type {string} */ x) => (x && x !== "—" ? x : null);
  return { home: named(s.home[form]), away: named(s.away[form]) };
}

/**
 * A function that names a side for a person, given whatever the pad holds
 * for it: a key, or an innings' battingTeam / bowlingTeam. A name that is
 * neither side's key, or that both sides share, is handed back as it is.
 * @param {any} match  the pad's config
 * @param {"full" | "short"} [form]
 * @returns {SideNamer}
 */
export function sideNamer(match, form = "full") {
  if (!match || (!match.homeLabel && !match.awayLabel)) return asIs;
  const t1 = match.team1, t2 = match.team2;
  const { home, away } = padSides(match, form);
  return (x) => {
    if (x == null || x === "" || t1 === t2) return x;
    if (x === t1) return home ?? x;
    if (x === t2) return away ?? x;
    return x;
  };
}

/**
 * The innings as a person reads them: battingTeam and bowlingTeam named in
 * full, the keys (teamKey, bowlingTeamKey) and everything else as they are.
 * For words only — what the pad writes is built from the innings as folded,
 * never from these. The same array back when there is nothing to rename.
 * @template T
 * @param {T[]} innings  @param {SideNamer} namer  @returns {T[]}
 */
export function nameInnings(innings, namer) {
  if (namer === asIs || !Array.isArray(innings)) return innings;
  return innings.map((x) => (x ? { ...x, battingTeam: namer(/** @type {any} */ (x).battingTeam), bowlingTeam: namer(/** @type {any} */ (x).bowlingTeam) } : x));
}

/** The pad's namer, for the sheets and panels under it. Outside the pad a name is its own. */
export const SideNameContext = createContext(asIs);

/** @returns {SideNamer} */
export const useSideName = () => useContext(SideNameContext);
