/**
 * A pupil leaving the school, and coming back, in the office's words (Squad →
 * Edit Profile → "Record that he has left"; Squad → "Left the school" → "He
 * has come back"). The doors are POST /api/players/:id/leave and /return
 * (services/api/write/roster-api.mjs, db/180 player_leave() and
 * player_return()); the server decides again. Pure, so the words are tested
 * alone (apps/web/test/player-leave.test.mjs).
 */
import { LOCKED_ACT } from "./secondStep.js";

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
  second_step_needed: LOCKED_ACT,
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
  public_name_off_not_possible: "His name on public pages cannot be taken off here: from 18 it is his own to change, and with no parent linked there is nobody's answer to record.",
  tell_parents_invalid: "The tick about telling his parents was not understood.",
  scoring_now: "He is scoring a match that is live now. Record his leaving once that match is over.",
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
  (e?.code === "refused" && e?.detail ? `${e.detail} Nothing was changed.` : "")
  || LEAVE_SAY[/** @type {keyof typeof LEAVE_SAY} */ (e?.code)] || (typeof e?.code === "string" && e.code.startsWith("public_name_")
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
 * `opts` is the sheet's preview and ticks: whether his parents are told
 * through the app, and whether a school's yes for his own sign-in ends.
 * @param {string} name
 * @param {{ tellParents?: boolean, signinYesEnds?: boolean }} [opts]
 */
export function leavingSays(name, { tellParents = true, signinYesEnds = false } = {}) {
  return [
    `${name} comes off his side's list, and nobody can pick him for a fixture from that day on.`,
    "His coaches stop seeing his injuries, notes, ratings and load.",
    "His seats on lifts to later fixtures are withdrawn, and whoever asked for them is told.",
    "His parents keep their link to his record until his 18th birthday (if he is 18 already, it ends on the day he left). "
      + (tellParents ? "The app tells them he has left." : "The app does not tell them: the office will.")
      + " The reason and your note are not shown to them or to any coach.",
    ...(signinYesEnds
      ? ["The school's permission for his own sign-in ends. Only a parent's own yes in the app lets him keep signing in."]
      : []),
    "Every match he played stays exactly as it was scored.",
  ];
}

/** What recording a return does, said before the tap. */
export const returnSays = Object.freeze([
  "His record is the same one: nothing was lost when he left. His parents' links to him open again where they ran to his 18th birthday.",
  "His pupil role is given back on his new side. Any other role he held at the school, a scorer's say, is not: grant it again if it is wanted.",
  "If he is under 18, he needs a new yes for his own sign-in: a parent's in the app, or the office's from a signed form. The old one does not come back.",
]);

/** A role that will end, in words: "Player (U15A)". */
export const roleEndWords = (/** @type {{ words?: string, role?: string, team?: string|null }} */ r) =>
  `${r?.words || r?.role || "A role"}${r?.team ? ` (${r.team})` : ""}`;
