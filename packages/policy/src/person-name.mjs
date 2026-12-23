/**
 * What an adult's name may be (db/203, adult_name_refusal()): the same rule for
 * the API, the screen and the database, which decides.
 *
 * Letters of the Latin alphabet with their marks (a look-alike from another
 * alphabet is how one person's name is made to pass for another's), joined by
 * single spaces, hyphens and apostrophes. A full stop ends a word ("Jnr.") or
 * stands between initials ("J.P."), so a web address is not a name. No digit,
 * no control character. 2 to 80 characters.
 *
 * Not the player route's check (roster-api.mjs cleanPlayerName), which takes
 * digits and links: that one is as it was.
 */
export const PERSON_NAME_MAX = 80;

const L = "[A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F\\u1E00-\\u1EFF]";
const G = `(?:${L}[\\u0300-\\u036F]{0,2})`;
const PART = `(?:(?:${G}\\.)+${G}?|['\\u2019]?${G}+(?:['\\u2019]${G}+)*\\.?)`;
const NAME = new RegExp(`^${PART}(?:[ -]${PART})*$`);
const LETTER = new RegExp(L, "g");

/** Trimmed, one space between words, composed accents: what is stored. @param {unknown} v */
export const tidyPersonName = (v) => (typeof v === "string" ? v : "").normalize("NFC").replace(/\s+/g, " ").trim();

/**
 * @param {unknown} v
 * @returns {{ ok: true, name: string } | { ok: false, reason: "name_required" | "name_too_long" | "name_letters" }}
 */
export function cleanPersonName(v) {
  const name = tidyPersonName(v);
  if (name.length < 2) return { ok: false, reason: "name_required" };
  if (name.length > PERSON_NAME_MAX) return { ok: false, reason: "name_too_long" };
  if (!NAME.test(name)) return { ok: false, reason: "name_letters" };
  if ((name.match(LETTER) ?? []).length < 2) return { ok: false, reason: "name_required" };
  return { ok: true, name };
}
