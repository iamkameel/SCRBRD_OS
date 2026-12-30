/**
 * What the office is told when it answers a role request (Management →
 * Requests → Grant / Decline), in the screen's words.
 *
 * POST /api/requests/:id/decide answers a refusal with a code, from
 * decide_role_request() (db/62, db/86) or from the route's own checks. Every
 * code that can come back has a plain sentence here. None names a child.
 * A success is said only after the server's reply.
 */
import { LOCKED_ACT } from "./secondStep.js";
import { ROLES } from "../design/roles.js";
import { NOT_AT_PRESENT } from "./workStop.js";

const UMPIRE_LABEL = ROLES.official.label;

export const DECIDE_WORDS = {
  no_such_request: "That request could not be found. It may have been withdrawn. The list has been read again.",
  already_decided: "Somebody has already answered this request. The list has been read again.",
  second_step_needed: LOCKED_ACT,
  not_permitted: "You cannot answer this request.",
  // db/197: nobody grants himself a role at a school.
  not_at_present: NOT_AT_PRESENT,
  own_request: "This is your own request. Somebody else at the school answers it.",
  // db/216: nor answers a request to be a parent of a boy he is a parent of.
  guardian_own_family: "You are family of this boy, so somebody else at the school answers this request.",
  team_required: "A coach belongs to a side. Choose which side, then grant it.",
  one_side_only: "Only a coach, an assistant or a team manager can be given several sides at once. Choose one.",
  player_required: "Choose which player this is for, then grant it.",
  player_not_at_that_school: "That player is not at this school. Choose the player again.",
  player_date_of_birth_required: "That player has no date of birth on the roster, so a guardian cannot be linked yet. Add it to the roster, then grant it.",
  player_is_an_adult: "That player is 18 or older, so a guardian cannot be linked to them.",
  platform_role_needs_no_school: "That role belongs to the platform, not to a school. A school cannot grant it.",
  grant_required: "That answer was not understood. Try Grant or Decline again.",
  player_invalid: "That player was not understood. Choose the player again.",
  team_code_invalid: "That side was not understood. Choose the side again.",
  // db/176: a pupil's account takes a scorer's or a side's role once it is his own roster row's.
  pupil_needs_his_roster_row: "This is a pupil's account, not yet linked to his row on the roster. Link it to him first, then grant it.",
  // db/252: his own request waits, and is answered there.
  answer_his_request: "This account's own request is waiting under Pupil claims. Answer it there.",
  // db/248: the school's umpires' list is for adults.
  umpire_adult_only: "This account is a pupil's, and the umpires' list is for adults. Decline it, and speak to him.",
  missing_token: "You were signed out. Sign in again to answer requests.",
  token_expired: "You were signed out. Sign in again to answer requests.",
  // db/169 (Q12): the office's tick, "The signed consent form is on file".
  form_no_date_of_birth: "That pupil has no date of birth on the roster, so the signed form cannot open his own page. Add it to the roster first.",
  form_not_permitted: "Only the school office and the principal can record a pupil's signed consent form.",
  // db/169 (Kameel, 20 Nov, D): the form names who signed it and the day.
  form_form_signer_invalid: "Who signed the consent form needs two letters or more, as written on it, or leave it blank.",
  form_form_date_invalid: "The date the form was signed cannot be after today, or before he was born.",
};
/** db/252: a parent who works at the school: a second person says yes too. */
export const SECOND_PERSON = "They work at the school, so a second person says yes too: the safeguarding officer, or the principal. SCRBRD is asking now. Until then they read nothing of the boy.";
const DECIDE_FALLBACK = "That request was not answered. Try again, or ask the platform office.";
const DECIDE_UNREACHABLE = "SCRBRD could not be reached. The request may or may not have been answered. Check the list before trying again.";

/**
 * A refusal in words: by code, else the server's own `detail`, else what we
 * know without it. Never a raw code.
 * @param {any} e
 */
export function decideWords(e) {
  if (e?.code && DECIDE_WORDS[e.code]) return DECIDE_WORDS[e.code];
  if (e?.detail) return e.detail;
  if (e?.status) return DECIDE_FALLBACK;
  return DECIDE_UNREACHABLE;
}

/**
 * The line said after the server's reply.
 * @param {boolean} grant  @param {string} roleLabel  @param {string | string[] | null | undefined} teams  the side, or the sides
 */
export function decidedWords(grant, roleLabel, teams) {
  if (!grant) return "Declined.";
  // db/248, db/254: he sees the school's matches; the director of sport puts him on each he umpires.
  if (roleLabel === UMPIRE_LABEL) return "On your list of umpires, and told. He sees your matches now. The director of sport puts him on a match under Umpires and scorer, on the fixture.";
  const at = [teams ?? []].flat().join(", ");
  return `Granted: ${roleLabel}${at ? ` at ${at}` : ""}.`;
}
