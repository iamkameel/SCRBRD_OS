/**
 * WHO HAS THE GLOVES, when the keeper bowls (Kameel, 30 Dec 2026). Nobody keeps
 * and bowls at once: the fold takes the gloves from a keeper named to bowl
 * (replay.mjs), and until somebody else is named nobody is down as keeping. So
 * the pad asks, in the sheet the bowler was picked in, and only then:
 *
 *   who    the keeper is picked to bowl; or he was, and nobody has been named
 *          since: asked again with each new bowler until somebody is
 *   back   his spell is over (another bowler has his end): is he back behind
 *          the stumps? Once for a spell
 *
 * Pure, and read from the fold alone, so it is the same after a reload, with no
 * signal, and once a change is taken back.
 */
import { keeperOf } from "@scrbrd/scoring";

/** @typedef {{id: string, name: string}} Person */
/** @typedef {{kind: "who", gave: Person} | {kind: "back", gave: Person, keeper: Person, spell: string}} GlovesAsk */

const bowledIn = (/** @type {any} */ inn, /** @type {number} */ over, /** @type {string} */ id) =>
  (inn?.ballLog ?? []).some((/** @type {any} */ b) => b.over === over && b.bowlerId === id);

/** Who gave up the gloves to bowl, with nobody named since. @param {any} inn @returns {Person | null} */
export function glovesOpen(inn) {
  const last = inn?.glovesGiven?.at(-1);
  return last && inn.keeper == null ? { id: last.id, name: last.name } : null;
}

/**
 * Whose spell with the ball ends as `bowler` takes the next over: he gave up
 * the gloves to bowl it, he bowled at this end last time, and it is not his now.
 * @param {any} inn @param {string} bowler @returns {(Person & {spell: string}) | null}
 */
export function spellOver(inn, bowler) {
  const next = Math.floor((inn?.balls ?? 0) / 6);
  for (const g of [...(inn?.glovesGiven ?? [])].reverse()) {
    if (g.id === bowler || g.id === inn.keeper) continue;
    for (let over = next - 2; over >= g.over && bowledIn(inn, over, g.id); over -= 2) {
      if (over === g.over) return { id: g.id, name: g.name, spell: `${g.id}@${g.over}` };
    }
  }
  return null;
}

/**
 * What to ask as this bowler is picked, or null.
 * @param {any} inn  the folded innings, before his event
 * @param {string} bowler
 * @param {{midOver?: boolean, answered?: {has: (spell: string) => boolean}}} [o]  `answered`: spells he was said not to be back after
 * @returns {GlovesAsk | null}
 */
export function glovesAsk(inn, bowler, { midOver = false, answered = new Set() } = {}) {
  const keeper = keeperOf(inn);
  if (keeper?.id === bowler) return { kind: "who", gave: keeper };
  if (midOver) return null;
  const open = glovesOpen(inn);
  if (open) return { kind: "who", gave: open };
  const back = keeper ? spellOver(inn, bowler) : null;
  return back && keeper && !answered.has(back.spell) ? { kind: "back", gave: { id: back.id, name: back.name }, keeper, spell: back.spell } : null;
}

/**
 * The fielding side to choose from, the likely first: whoever kept earlier in
 * this innings, then a keeper on the team sheet, then the rest in their order.
 * The one bowling is not in it. A keeper still in his spell with the ball comes
 * after the others who keep.
 * @param {{inn: any, squad: Person[], bowler: string | null, sheet?: string[]}} o  `sheet`: who the team sheet, or his own record, has as a keeper
 * @returns {(Person & {note: string | null})[]}
 */
export function keeperRows({ inn, squad, bowler, sheet = [] }) {
  const kept = [...(inn?.keepers ?? [])].reverse();
  const spell = inn?.glovesGiven?.at(-1)?.id ?? null;
  const resting = spell != null && !bowledIn(inn, Math.floor((inn?.balls ?? 0) / 6) - 1, spell);
  // A side nobody has listed is the names the innings knows.
  const people = squad.length ? squad : (inn?.bowlers ?? []);
  /** @type {Map<string, Person & {note: string | null, at: number}>} */ const rows = new Map();
  const add = (/** @type {Person} */ p, /** @type {string | null} */ note, /** @type {number} */ at) => {
    if (p.id !== bowler && !rows.has(p.id)) rows.set(p.id, { id: p.id, name: p.name, note, at });
  };
  for (const k of [...kept, ...(inn?.glovesGiven ?? [])]) add(k, "Kept earlier", k.id === spell ? (resting ? 0 : 3) : 1);
  for (const p of people) add(p, sheet.includes(p.id) ? "Keeps wicket" : null, sheet.includes(p.id) ? 2 : 4);
  return [...rows.values()].sort((a, b) => a.at - b.at).map(({ at: _, ...p }) => p);
}
