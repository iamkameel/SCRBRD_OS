/**
 * SEARCH THAT FINDS THE RIGHT THING (Kameel, 17 Dec 2026): the matching and
 * the ranking behind the header's search (shell/GlobalSearch.jsx), kept pure
 * so they can be tested without a browser.
 *
 *   - Case, accents and punctuation do not matter: "zoe" finds "Zoë", "obrien"
 *     finds "O'Brien" (Unicode NFD, the combining marks stripped).
 *   - Word order does not matter: "smith john" finds "John Smith". Every word
 *     typed must be found; a word that is not narrows to nothing, so a
 *     question ("what is James's strike rate") finds no row and Enter still
 *     asks Stats-Magic.
 *   - Ranked in three tiers: the whole name, in any order; then every word
 *     typed starting a word of the item; then every word typed somewhere in
 *     it. Ties go by type (TYPE_ORDER), then as the read listed them.
 *   - Capped per type (CAPS), with how many more each type holds, so the box
 *     can offer "Show all".
 *
 * WHAT IS SEARCHED IS THE CALLER'S. This module ranks the rows it is handed
 * and reads nothing: the box hands it only the rows the reader's own reads
 * returned (lib/live.js useRows, row-scoped and masked by the server), so it
 * can find nothing the reader could not already read. No typo tolerance: at
 * two letters a near miss is a different boy.
 */
import { sideLabel } from "./newsFeed.js";

/** The order a tie goes in: the person first, then the side, the people around it, the fixtures, then places. */
export const TYPE_ORDER = Object.freeze(["player", "team", "staff", "match", "competition", "ground", "school"]);

/** How many of each type the box shows before "Show all". */
export const CAPS = Object.freeze({ player: 4, team: 3, staff: 3, match: 3, competition: 2, ground: 2, school: 2 });

/** The shortest query searched, in letters and digits. */
export const MIN_QUERY = 2;

/** Letters NFD leaves whole: written as they are read aloud in English. */
const WHOLE = /** @type {Record<string, string>} */ ({ "ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "đ": "d", "ð": "d", "ł": "l", "þ": "th", "ı": "i" });

/**
 * A string as search compares it: lower case, no accents, apostrophes
 * dropped ("O'Brien" is "obrien"), anything else that is not a letter, a
 * mark or a digit a space, the spaces single. Only the Latin accents go (the
 * combining diacritics, U+0300–U+036F): another script's vowel signs are its
 * letters, so "राम" and "रमा" stay two names.
 * @param {unknown} s
 */
export function foldForSearch(s) {
  return String(s ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]+/g, "")
    .toLowerCase()
    .replace(/[ßæœøđðłþı]/g, (c) => WHOLE[c] ?? c)
    .replace(/['’‘`ʼ]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

/** The words of a string, folded. @param {unknown} s */
export const searchWords = (s) => { const f = foldForSearch(s); return f ? f.split(" ") : []; };

/** Is the query long enough to search? Two letters or digits, as before. @param {unknown} query */
export const searchable = (query) => foldForSearch(query).replace(/ /g, "").length >= MIN_QUERY;

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * A fixture's day as the words someone might type for it: "saturday sat 5
 * december dec 2026", and the date as written. The day is the read's own SA
 * day (asMatch's `date`, "YYYY-MM-DD"), never recomputed from an instant.
 * @param {unknown} day
 */
export function dateWords(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day ?? ""));
  if (!m) return "";
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const month = MONTHS[mo - 1];
  if (!month || d < 1 || d > 31) return "";
  const wd = DAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${wd} ${wd.slice(0, 3)} ${d} ${month} ${month.slice(0, 3)} ${y} ${m[0]}`;
}

/** A side's name to search and show: its school's name and the side ("Hilton College 1st XI"). @param {string | null | undefined} schoolName @param {string} code */
export const sideSearchName = (schoolName, code) => [schoolName, sideLabel(code)].filter(Boolean).join(" ");

/**
 * How well a query matches an item: 3 the whole name, in any order; 2 every
 * word starting a word of it; 1 every word inside it; 0 no match.
 * `other` is what else the item is known by (a fixture's ground, its day,
 * its competition), searched for tiers 2 and 1, never for 3.
 * @param {string[]} q  the query's words, folded
 * @param {unknown} name  @param {unknown[]} [other]
 */
export function tierOf(q, name, other = []) {
  if (!q.length) return 0;
  const nameW = searchWords(name);
  if (!nameW.length && !other.length) return 0;
  if (nameW.length === q.length && [...nameW].sort().join(" ") === [...q].sort().join(" ")) return 3;
  const all = nameW.concat(...other.map(searchWords));
  if (q.every((w) => all.some((x) => x.startsWith(w)))) return 2;
  const hay = all.join(" ");
  if (q.every((w) => hay.includes(w))) return 1;
  return 0;
}

/**
 * @template {{ type: string, name: unknown, other?: unknown[] }} I
 * @param {string} query  @param {I[]} items
 * @returns {(I & { tier: number })[]}  the matches, best first
 */
export function rankFound(query, items) {
  if (!searchable(query)) return [];
  const q = searchWords(query);
  const order = (/** @type {string} */ t) => { const i = TYPE_ORDER.indexOf(t); return i < 0 ? TYPE_ORDER.length : i; };
  return items
    .map((it, i) => ({ it, i, tier: tierOf(q, it.name, it.other ?? []) }))
    .filter((x) => x.tier > 0)
    .sort((a, b) => b.tier - a.tier || order(a.it.type) - order(b.it.type) || a.i - b.i)
    .map((x) => ({ ...x.it, tier: x.tier }));
}

/**
 * The ranked matches with each type held to its cap, unless that type has
 * been opened in full; and, for each type held back, how many it holds.
 * @template {{ type: string }} R
 * @param {R[]} ranked  @param {string[]} [all]  the types shown in full
 * @returns {{ shown: R[], more: { type: string, total: number }[] }}
 */
export function capped(ranked, all = []) {
  /** @type {Record<string, number>} */ const seen = {};
  /** @type {Record<string, boolean>} */ const held = {};
  const shown = [];
  for (const r of ranked) {
    const n = (seen[r.type] = (seen[r.type] ?? 0) + 1);
    if (all.includes(r.type) || n <= (CAPS[/** @type {keyof typeof CAPS} */ (r.type)] ?? 3)) shown.push(r);
    else held[r.type] = true;
  }
  const types = TYPE_ORDER.concat(Object.keys(held).filter((t) => !TYPE_ORDER.includes(t)));
  return { shown, more: types.filter((t) => held[t]).map((t) => ({ type: t, total: seen[t] })) };
}

/** A type's name for "Show all": "players", "staff", "matches". @param {string} type */
export const typePlural = (type) => ({ staff: "staff", match: "matches" })[type] ?? `${type}s`;
