/**
 * SCRBRD — one identity number for a child: an SA ID number, a passport or
 * another document (docs/design/IDENTITY_NUMBERS.md §2). The checks the API
 * makes before a number is sealed, and the words a screen says; one module, so
 * the form and the door cannot disagree.
 */
import { readSaId, bornFromSaId, maskIdNumber } from "./sa-id.mjs";

/** The kinds, in the office's words. `none` is an answer too, with no reason asked. */
export const IDENTITY_KINDS = Object.freeze({ sa_id: "South African ID", passport: "Passport", other: "Another document" });

/** ISO 3166-1's countries, by their two letters. A screen names them with Intl.DisplayNames. */
export const COUNTRIES = Object.freeze(("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ "
  + "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP "
  + "GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA "
  + "MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA "
  + "RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC "
  + "VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" "));

/** @param {string | null | undefined} code */
export function countryName(code) {
  if (!code) return "";
  try { return new Intl.DisplayNames(["en-ZA"], { type: "region" }).of(code) ?? code; } catch { return code; }
}

/** The number with the spaces and hyphens a form carries taken out, in capitals. @param {unknown} v */
export const tidyNumber = (v) => String(v ?? "").normalize("NFKC").replace(/[\s\-‐-―]/g, "").toUpperCase();

/**
 * @typedef {{ ok: true, kind: "sa_id" | "passport" | "other", country: string, number: string,
 *             shown: string | null, carriesBorn: string | null, checkState: "passed" | "not_checkable", reason?: undefined }} IdentityNumber
 */

/**
 * Read a number as it was typed. Nothing typed is `null`.
 * @param {{ kind?: unknown, country?: unknown, number?: unknown }} typed
 * @param {Date} [today]
 * @returns {IdentityNumber | { ok: false, reason: string } | null}
 */
export function readIdentityNumber({ kind, country, number }, today = new Date()) {
  const n = tidyNumber(number);
  if (!n) return null;
  const k = kind == null || kind === "" ? "sa_id" : String(kind);
  if (k === "sa_id") {
    const read = readSaId(n, today);
    if (!read.ok) return { ok: false, reason: "id_number_unreadable" };
    // The eleventh digit is 0, 1 or 2 (a refugee's); it is looked at and not kept.
    if (!read.checkDigitValid || !"012".includes(n[10])) return { ok: false, reason: "id_number_digit_wrong" };
    return { ok: true, kind: k, country: "ZA", number: n, shown: n.slice(0, 6), carriesBorn: bornFromSaId(n, today), checkState: "passed" };
  }
  if (k !== "passport" && k !== "other") return { ok: false, reason: "id_kind_unknown" };
  const c = String(country ?? "").trim().toUpperCase();
  if (!COUNTRIES.includes(c)) return { ok: false, reason: "id_country_required" };
  if (!/^[A-Z0-9]{5,20}$/.test(n)) return { ok: false, reason: "id_document_unreadable" };
  return { ok: true, kind: k, country: c, number: n, shown: null, carriesBorn: null, checkState: "not_checkable" };
}

/** Each refusal, in the office's words. @type {Readonly<Record<string, string>>} */
export const IDENTITY_MESSAGE = Object.freeze({
  id_number_digit_wrong: "One digit looks wrong. Check the number.",
  id_kind_unknown: "Choose what the number is from: a South African ID, a passport or another document.",
  id_country_required: "Choose the country that gave the document.",
  id_document_unreadable: "A passport or document number is 5 to 20 letters and digits.",
  numbers_not_kept_yet: "Numbers can't be kept yet. Leave the number out and give his date of birth. SCRBRD has a setting to finish first.",
  key_wrong: "Numbers can't be kept just now: SCRBRD's setting doesn't match the numbers already on record. Nothing was saved.",
  number_on_file: "His record already has a different number. Correct it on his profile, under Identity number.",
  number_twice: "A boy with this number is already on the roster.",
  number_in_doubt: "Check the number with the family first, then tick it as seen.",
  no_number: "There is no number on his record to tick.",
  number_twice_in_file: "This number is on two lines. One number is one boy.",
  id_number_needs_the_office: "The school office must record this ID number.",
  id_number_disagrees_with_date_of_birth:
    "The ID number carries a different date of birth to the one on record. One of them belongs to somebody else.",
});

/** "A boy with this number is already on the roster: L. Botha, U15A." @param {{ fullName?: string | null, teamCode?: string | null, left?: boolean } | null | undefined} boy */
export const numberTwiceWords = (boy) => boy?.fullName
  ? `A boy with this number is already on the roster: ${boy.fullName}, ${boy.teamCode || (boy.left ? "left the school" : "no side")}.`
  : IDENTITY_MESSAGE.number_twice;

/**
 * The one line a number is ever shown as: the first six of an SA ID, nothing
 * of any other document.
 * @param {{ kind?: string | null, country?: string | null, shown?: string | null } | null | undefined} n
 */
export function identityLine(n) {
  if (!n?.kind) return "Not on record";
  if (n.kind === "none") return "No number given";
  if (n.kind === "sa_id") return maskIdNumber(`${n.shown ?? ""}0000000`) ?? "";
  return `${n.kind === "passport" ? "Passport" : "Document"} · ${countryName(n.country)} · on record`;
}
