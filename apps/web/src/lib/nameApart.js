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
