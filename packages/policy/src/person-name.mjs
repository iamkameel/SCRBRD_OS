/**
 * What an adult's name may be (db/203, adult_name_refusal()): the same rule for
 * the API, the screen and the database, which decides.
 *
 * A letter is A to Z, or one of Æ Œ Ø Đ Ł ß, with up to two of the marks names
 * are written with. Refused, because each passes for another letter or strikes
 * it out: other alphabets, the click letters ǀ ǁ ǂ ǃ, a dotless i, a long s, a
 * stroke laid over a letter; and a name with no A to Z in it. A click is
 * written with one "!" straight before a letter (!Xóbile, N!xau). Words are joined by
 * single spaces, hyphens and apostrophes. A full stop ends a word ("Jnr.") or
 * stands between initials ("J.P."), so a web address is not a name. No digit,
 * no control character. 2 to 80 characters.
 *
 * Not the player route's check (roster-api.mjs cleanPlayerName), which takes
 * digits and links: that one is as it was.
 */
export const PERSON_NAME_MAX = 80;

// Asked of the decomposed name, so a letter is told from its marks.
const B = "[A-Za-z\\u00C6\\u00E6\\u0152\\u0153\\u00D8\\u00F8\\u0110\\u0111\\u0141\\u0142\\u00DF]";
const M = "[\\u0300-\\u0304\\u0306-\\u030C\\u031B\\u0323\\u0326-\\u0328\\u032D\\u0331]";
const G = `(?:(?![ij][\\u0300-\\u036F]?\\u0307)${B}${M}{0,2})`;
const W = `(?:(?:${G}*!)?${G}+)`;
const PART = `(?:(?:${G}\\.)+${G}?|['\\u2019]?${W}(?:['\\u2019]${W})*\\.?)`;
const NAME = new RegExp(`^${PART}(?:[ -]${PART})*$`);
const LETTER = new RegExp(B, "g");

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
  const d = name.normalize("NFD");
  if (!NAME.test(d) || !/[A-Za-z]/.test(d)) return { ok: false, reason: "name_letters" };
  if ((d.match(LETTER) ?? []).length < 2) return { ok: false, reason: "name_required" };
  return { ok: true, name };
}
