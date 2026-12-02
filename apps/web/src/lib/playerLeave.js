/**
 * A pupil leaving the school, and coming back, in the office's words (Squad →
 * Edit Profile → "Record that he has left"; Squad → "Left the school" → "He
 * has come back"). The doors are POST /api/players/:id/leave and /return
 * (services/api/write/roster-api.mjs, db/180 player_leave() and
 * player_return()); the server decides again. Pure, so the words are tested
 * alone (apps/web/test/player-leave.test.mjs).
 */

/** The kinds of departure (db/180's CHECK), each as the office reads it. */
export const LEAVE_KINDS = Object.freeze([
  ["finished", "He finished school"],
  ["moved", "His family moved away"],
  ["withdrawn", "His parents withdrew him"],
  ["transferred", "He moved to another school on SCRBRD"],
  ["other", "Another reason"],
]);

/** The longest note the office may keep (db/180: 300). */
export const NOTE_MAX = 300;

/** How far back a leaving or a return may be dated (Q4: 30 days). */
export const BACK_DAYS = 30;

/** The words for one kind. */
export const kindWords = (/** @type {string} */ k) => (LEAVE_KINDS.find(([c]) => c === k) ?? [k, k])[1];

/** Every refusal either door gives, in plain words. */
export const LEAVE_SAY = Object.freeze({
  not_signed_in: "Your session has ended. Sign in again; nothing was changed.",
  not_permitted: "Only the school office may record that a pupil has left or come back.",
  public_name_not_permitted: "Only the office member who manages parents' links may take his name off public pages.",
  already_left: "He is already recorded as having left.",
  not_departed: "He is not recorded as having left.",
  left_on_required: "Give the day he left.",
  left_on_invalid: "That day is not a date.",
  left_on_in_future: "Record a leaving on the day it happens, not before.",
  left_on_too_early: "A leaving can be recorded up to 30 days after the day.",
  kind_not_allowed: "Say why he left.",
  to_school_required: "Choose the school he moved to.",
  to_school_not_for_kind: "A school is named only when he moved to another school on SCRBRD.",
  to_school_unknown: "That is not a school on SCRBRD.",
  note_too_long: "Keep the note to 300 characters.",
  public_name_off_invalid: "The public pages tick was not understood.",
  left_before_joining: "He joined his side after that day. Choose a later day.",
  joined_on_required: "Give the day he came back.",
  joined_on_invalid: "That day is not a date.",
  joined_on_in_future: "Record a return on the day it happens, not before.",
  joined_on_too_early: "A return can be recorded up to 30 days after the day.",
  joined_before_left: "He cannot come back before the day he left.",
  joined_before_season: "A side cannot be joined before this season began.",
  team_required: "Choose his side.",
  refused: "The change was refused.",
});

/** The words for a refusal (an api() error), or the server's own detail. */
export const leaveRefusal = (/** @type {any} */ e) =>
  LEAVE_SAY[/** @type {keyof typeof LEAVE_SAY} */ (e?.code)] || (typeof e?.code === "string" && e.code.startsWith("public_name_")
    ? "His name could not be taken off public pages, so nothing was recorded."
    : e?.detail || LEAVE_SAY.refused);

/** A yyyy-mm-dd day in words: "30 November 2026". */
export function dayWords(/** @type {string|null|undefined} */ iso) {
  const d = iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00Z`) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
}

/** The school's day (Johannesburg), yyyy-mm-dd, and the day n days before it. */
export const schoolToday = (now = Date.now()) => new Date(now + 2 * 3600 * 1000).toISOString().slice(0, 10);
export const daysBefore = (/** @type {string} */ iso, /** @type {number} */ n) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

/**
 * What recording a leaving does, said before the tap (D7): one sentence each.
 * @param {string} name
 */
export function leavingSays(name) {
  return [
    `${name} comes off his side's list, and nobody can pick him for a fixture after that day.`,
    "His coaches stop seeing his injuries, notes, ratings and load.",
    "His seats on lifts to later fixtures are withdrawn, and whoever asked for them is told.",
    "His parents keep their link to his record until his 18th birthday (if he is 18 already, it ends on the day he left), and are told he has left. The reason and your note are not shown to them or to any coach.",
    "Every match he played stays exactly as it was scored.",
  ];
}
