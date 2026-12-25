/**
 * One child's identity number, as the office types it and as it is read back
 * (db/232, docs/design/IDENTITY_NUMBERS.md). The checks are the server's own
 * (packages/policy), run as she types; the words for its refusals are here once.
 */
import { resolveBirthDate, BIRTH_DATE_MESSAGE } from "@scrbrd/policy/date-of-birth";
import { IDENTITY_MESSAGE, numberTwiceWords, readIdentityNumber } from "@scrbrd/policy/identity-number";

/** @typedef {{ idKind?: string, idCountry?: string, idNumber?: string }} TypedNumber */
export const NO_NUMBER = Object.freeze({ idKind: "sa_id", idCountry: "", idNumber: "" });

/**
 * A date of birth and a number as typed, together: what may be saved, or the one
 * sentence that says why not. Null when neither is typed.
 * @param {TypedNumber & { born?: string }} v
 */
export function readTyped(v) {
  const id = readIdentityNumber({ kind: v.idKind, country: v.idCountry, number: v.idNumber });
  if (!v.born && !id) return null;
  if (id && !id.ok) return { ok: false, words: IDENTITY_MESSAGE[id.reason] ?? BIRTH_DATE_MESSAGE[id.reason] ?? id.reason };
  const dob = resolveBirthDate({ born: v.born, idNumber: id?.ok && id.kind === "sa_id" ? id.number : null });
  if (!dob.ok) return { ok: false, words: BIRTH_DATE_MESSAGE[dob.reason] ?? dob.reason };
  return { ok: true, born: dob.born, fromNumber: dob.source === "id_number" };
}

/** What a door is sent of it: nothing when no number is typed. @param {TypedNumber} v */
export const numberBody = (v) => (String(v.idNumber ?? "").trim()
  ? { idNumber: v.idNumber, idKind: v.idKind || "sa_id", ...(v.idKind && v.idKind !== "sa_id" ? { idCountry: v.idCountry } : {}) } : {});

/**
 * A door's refusal about a number, in words, and the boy who has it already;
 * null when it is about something else.
 * @param {any} e
 */
export function numberSaid(e) {
  if (e?.code === "number_twice") return { text: numberTwiceWords(e.data?.other), other: e.data?.other ?? null };
  return Object.hasOwn(IDENTITY_MESSAGE, e?.code ?? "") ? { text: IDENTITY_MESSAGE[e.code], other: null } : null;
}

const day = (/** @type {string | null | undefined} */ ts) => {
  const d = ts ? new Date(ts) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" }) : "";
};
const GIVEN = { office: "Given by the office", guardian: "Given by a parent", import: "From the roster import", migration: "Already on record" };

/** "Given by the office, 3 Feb 2027 · Document seen, 4 Feb 2027". @param {{ idGivenBy?: string | null, idGivenAt?: string | null, idSeenAt?: string | null }} p */
export const numberFrom = (p) => [
  p.idGivenBy ? `${GIVEN[/** @type {keyof typeof GIVEN} */ (p.idGivenBy)] ?? "On record"}${p.idGivenBy === "migration" ? "" : `, ${day(p.idGivenAt)}`}` : null,
  p.idSeenAt ? `Document seen, ${day(p.idSeenAt)}` : null].filter(Boolean).join(" · ");

/** Why a number is on the office's list. */
export const DOUBT_WORDS = Object.freeze({
  failed: "One digit looks wrong.",
  disagrees: "It carries a different date of birth to the one on record.",
  duplicate: "The same number is on another record.",
});
