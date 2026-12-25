/**
 * TWO BOYS OF ONE NAME (Kameel, 24 Dec 2026).
 *
 * The server says what tells a boy from another of his name at his school
 * (db/223 player_name_mark(): his side, then his squad number or his age
 * group; never a date of birth), and writes it after his name in every read:
 * "A Botha (1XI, no. 7)". The players read alone sends it apart, as
 * `name_mark`, beside the name as recorded, which is the one the office edits.
 *
 * Pure, so it is proved under plain node (apps/web/test/name-apart.test.mjs).
 */

/** The name with its mark, held on one line by no-break spaces, as the server writes it. @param {{full_name?: any, name_mark?: any}} r */
export const nameApart = (r) => (r?.full_name && r?.name_mark ? `${r.full_name}\u00a0(${String(r.name_mark).replace(/ /g, "\u00a0")})` : r?.full_name);

/** The name alone, for initials and for a sentence that carries no mark. @param {unknown} name */
export const bareName = (name) => String(name ?? "").replace(/\u00a0\([^()]*\)$/, "");

/** The people in a list a typed name might be: the name alone, whatever the case. @template {{id: string, name: string}} P @param {string} name @param {P[]} people @returns {P[]} */
export const calledIt = (name, people) => {
  const n = bareName(name.trim()).toLowerCase();
  return people.filter((p, i) => bareName(p.name).toLowerCase() === n && people.findIndex((o) => o.id === p.id) === i);
};

/** The next boy of a name typed on the pad, where a typed name is all he is known by: "A Botha (2)". @param {string} name @param {{id: string, name: string}[]} people */
export const nextCalledIt = (name, people) => {
  let n = 2;
  while (people.some((p) => p.id === `${name}\u00a0(${n})`)) n += 1;
  return `${name}\u00a0(${n})`;
};

/**
 * What the office is asked or told when a name is already another boy's
 * (services/api/write/roster-add-api.mjs sameName()).
 * @type {Record<string, (name: string) => string>}
 */
const SAID = {
  same_name: (n) => `There is already a ${n} at the school.`,
  same_boy: (n) => `${n}, with this date of birth, is already on the roster. That is the same boy. Open his page to change anything.`,
  other_boy_has_no_birth: (n) => `The other ${n} has no date of birth on record. Record his first, so the two can be told apart.`,
  this_boy_has_no_birth: (n) => `This boy has no date of birth on record. Record it first, so the two called ${n} can be told apart.`,
};

/**
 * A refusal about a shared name, ready to show; null for any other error.
 * `ask` is true where "A different boy" may be answered.
 * @param {any} e  an ApiError @param {string} name
 * @returns {{ ask: boolean, text: string, others: string[] } | null}
 */
export function sameNameSaid(e, name) {
  const say = Object.hasOwn(SAID, e?.code ?? "") ? SAID[e.code] : null;
  if (!say) return null;
  const others = (Array.isArray(e.data?.others) ? e.data.others : []).map((/** @type {any} */ o) => [
    o.teamCode ? `In ${o.teamCode}` : o.left ? "Has left the school" : "In no side",
    o.squadNo != null ? `no. ${o.squadNo}` : null, o.bornYear != null ? `born in ${o.bornYear}` : null].filter(Boolean).join(", "));
  return { ask: e.code === "same_name", text: say(name), others };
}
