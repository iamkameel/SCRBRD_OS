/**
 * THE SIDES A SCHOOL FIELDS (db/242), the pure half: what the office can add,
 * the list by age, what a place that picks a side offers, and the words.
 *
 * The list decides nothing. A picker offers the school's own sides first and,
 * after them, every code it offered before: choosing one that is not on the
 * list still works, and it joins the list by itself. So a list that is empty,
 * or could not be read, takes nothing away.
 */
import { compareTeams, teamLabel, teamsForLevel } from "@scrbrd/policy/teams";
import { AGE_GROUP_CHOICES, OPEN, SCHOOL_SIDES, ageGroupOf } from "./fixtureSides.js";

/** @typedef {{ school: string, code: string }} Listed */
/** @typedef {{ code: string, boys: number, coaches: string[], nextOn: string | null, addedAt: string | null, addedBy: string | null, retiredAt: string | null, retiredBy: string | null }} Side */

/** The groups the office adds in, the open sides first, and each one's codes: db/242 takes no other. */
export const GROUPS = AGE_GROUP_CHOICES;
/** How many open sides are drawn before "More": a school with a 7th XI exists, and one with a 20th does not need it first. */
export const OPEN_FIRST = 6;
/** @param {string} group */
export const codesOf = (group) => SCHOOL_SIDES.filter((c) => ageGroupOf(c) === group);

/**
 * The codes a place that picks a side offers: this school's own (every school's he reads, where none is said), then the rest.
 * @param {Listed[]} listed  @param {{ school?: string | null, extra?: (string | null | undefined)[], base?: string[] }} [o]
 * @returns {{ code: string, label: string, own: boolean }[]}
 */
export function sideChoices(listed, { school = null, extra = [], base = teamsForLevel("school") } = {}) {
  const own = new Set([...listed.filter((r) => !school || r.school === school).map((r) => r.code), .../** @type {string[]} */ (extra.filter(Boolean))]);
  const rest = base.filter((c) => !own.has(c)).sort(compareTeams);
  return [...[...own].sort(compareTeams).map((code) => ({ code, label: teamLabel(code), own: true })),
    ...rest.map((code) => ({ code, label: own.size ? `${teamLabel(code)} (not on your list yet)` : teamLabel(code), own: false }))];
}

/** The sides in use, by group, in reading order. @param {Side[]} sides @returns {{ group: string, title: string, sides: Side[] }[]} */
export function byAge(sides) {
  /** @type {Map<string, Side[]>} */ const m = new Map();
  for (const s of [...sides].sort((a, b) => compareTeams(a.code, b.code))) { const g = ageGroupOf(s.code); m.set(g, [...(m.get(g) ?? []), s]); }
  return [...m].map(([group, list]) => ({ group, title: group === OPEN ? "Open sides" : `Under ${group.slice(1)}`, sides: list }));
}

const n = (/** @type {number} */ k, /** @type {string} */ one, /** @type {string} */ many) => (k === 1 ? `1 ${one}` : `${k} ${many}`);
export const boysWords = (/** @type {number} */ k) => (k ? n(k, "boy", "boys") : "No boys yet");
export const coachWords = (/** @type {string[]} */ names) => (names.length ? `Coach: ${names.join(", ")}` : "No coach yet");

/**
 * What stands on a side, one line each, and where each is moved off it.
 * @param {string} code  @param {{ boys?: number, people?: { name: string, role: string }[], fixtures?: { id: string, on: string, opponent: string | null }[] } | null} d
 * @param {{ role: (r: string) => string, day: (iso: string) => string }} say
 * @returns {{ words: string, to: "squad" | "staff" | "matches", door: string }[]}
 */
export function standsWords(code, d, say) {
  const out = /** @type {{ words: string, to: "squad" | "staff" | "matches", door: string }[]} */ ([]);
  if (d?.boys) out.push({ words: `${n(d.boys, "boy is", "boys are")} in the ${teamLabel(code)}. Move ${d.boys === 1 ? "him" : "them"} first.`, to: "squad", door: "Open Team" });
  for (const p of d?.people ?? []) out.push({ words: `${p.name} is its ${say.role(p.role).toLowerCase()}. End that role first.`, to: "staff", door: "Open People" });
  const f = d?.fixtures ?? [];
  if (f.length) out.push({ words: `It plays ${f.slice(0, 3).map((x) => `${x.opponent ?? "a fixture"} on ${say.day(x.on)}`).join(", ")}${f.length > 3 ? `, and ${f.length - 3} more` : ""}. Call ${f.length === 1 ? "it" : "them"} off, or give ${f.length === 1 ? "it" : "them"} to another side.`, to: "matches", door: "Open Matches" });
  return out;
}

/** @type {Record<string, string>} */
const WORDS = {
  not_permitted: "Only the school's office, its director of sport or its principal changes this list.",
  side_required: "Tick a side first.",
  side_not_offered: "That is not a side SCRBRD offers yet.",
  no_such_side: "That side is not on the list any more.",
  side_in_use: "It can't be retired yet:",
};
/** @param {any} e */
export const sideRefused = (e) => (e?.status == null ? "Could not reach SCRBRD. Nothing was changed." : WORDS[e?.code] ?? "Nothing was changed. Try again.");
export const addedSides = (/** @type {string[]} */ codes) => `${codes.map(teamLabel).join(", ")} ${codes.length === 1 ? "is" : "are"} on the list, and can be chosen wherever a side is picked.`;
