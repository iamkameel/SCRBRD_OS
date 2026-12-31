/**
 * SCRBRD — "I am a pupil here" (SCRBRD-140, the honesty model, Migration A;
 * db/168). The pure half of the pupil's claim form, his basic view and the
 * office's Pupil claims list: what each state is called, what each refusal
 * says, and what is sent. No React and no network, so apps/web/test holds
 * every sentence to the design.
 *
 * THE RULE THE WORDS KEEP (design §0): what a person says about himself can
 * only narrow what he sees. So nothing here promises a page, a team or a
 * figure: a claim asks for nothing and opens nothing (Q3). Each sentence
 * says exactly what the school has checked, and nothing else:
 *
 *   with the office   "Sent to the school. Somebody there will answer."
 *                     (§2.4's sentence for everyone the school has not
 *                     matched, whatever the reason)
 *   recognised        "Your school knows this is you. A parent or guardian
 *                     needs to say yes before your own page opens."
 *   declined          the school has answered; never why
 *   closed            (db/169) a yes was taken back: "Your own page is
 *                     closed until a parent or guardian says yes again." 
 *
 * HOW A YES COMES, TODAY. Until the honesty model's Migration B, a parent's
 * yes is the school's signed consent form, which the office records when it
 * enrols his account. So the "how" line names the form and the office, and
 * not yet "look under Family", which has nothing to tap until B ships.
 *
 * Q9: the account is kept 30 days from his last claim (or from the school's
 * answer, if later) while the office decides, then removed with the schools
 * he follows; his screen says so from the first day (keepWords()). Nobody
 * asks a parent in Migration A: the words say the office decides, on the
 * signed form, and change with Migration B. An account that raised a
 * safeguarding concern is kept (db/168 B1): no date, and his own Remove
 * answers as any account that is not a claim does, in words that tell
 * whoever holds his phone nothing (re-review S3(a)).
 */
import { LOCKED_ACT } from "./secondStep.js";
import { bornField } from "./joinSchool.js";
import { missWords } from "./twoWords.js";

export const NAME_MAX = 80;
export const YEAR_MAX = 20;

const clean = (/** @type {unknown} */ v) => String(v ?? "").replace(/\s+/g, " ").trim();

/** The join form's pupil kind, under "I am under 18": what is asked, and why. */
export const CLAIM_FORM = Object.freeze({
  title: "Tell your school who you are",
  intro: "Type your name as the school would have it. The school office checks it against the school's own list. Nothing about you is opened by this: not your team, not your matches, not your record.",
  keep: "Sending this tells SCRBRD that this account belongs to a pupil under 18. It then asks for nothing else. It is kept for 30 days while the school office decides: your own page opens only once a parent or guardian says yes, in SCRBRD or on the school's signed consent form. If it has not opened by then, the account is removed, with the schools you follow.",
  under13: "If you are under 13, Google will not give you an account: ask your school office for a sign-in code instead.",
});

/**
 * What his claim sends, or why not yet. The name and the year are what he
 * typed, tidied. His date of birth is optional (db/174, Q2): sent as `born`
 * only when he typed a real day, compared with the school's family list for
 * his verified address and dropped by the server, never kept.
 * @param {string | null} schoolId
 * @param {{ name?: string, year?: string, born?: string }} f
 * @returns {{ ok: true, body: { schoolId: string, name: string, year: string | null, born?: string } } | { ok: false, problem: string }}
 */
export function buildClaim(schoolId, f = {}) {
  if (!schoolId) return { ok: false, problem: "Choose your school first." };
  const name = clean(f.name);
  if (name.length < 2 || !/\p{L}.*\p{L}/u.test(name)) return { ok: false, problem: CLAIM_WORDS.name_required };
  if (name.length > NAME_MAX) return { ok: false, problem: "Keep your name to 80 letters or fewer." };
  const year = clean(f.year);
  if (year.length > YEAR_MAX) return { ok: false, problem: CLAIM_WORDS.year_too_long };
  const born = bornField(f.born);
  return { ok: true, body: { schoolId, name, year: year || null, ...(born ? { born } : {}) } };
}

/** Each refusal of POST /api/pupil/claim, in the screen's words. None says anything about the school's list. */
export const CLAIM_WORDS = Object.freeze({
  name_required: "Type your name, as the school would have it.",
  year_too_long: "Keep your year or team to 20 letters or fewer.",
  born_invalid: "That date of birth cannot be a pupil's. Check it, or leave it out.",
  no_such_school: "That school could not be chosen. Choose it again from the list.",
  sent_too_often: "You have sent this four times today. Try again tomorrow, or ask the school office.",
  request_cooldown: "This account can't send anything to a school yet. Ask the school office.",
  ask_your_school_office: "This account cannot send a pupil's claim. Ask your school office.",
  already_recognised: "Your school already knows this is you.",
  already_answered: "The school has already answered. Ask the school office.",
  // db/249: the school has a parent start it.
  a_parent_starts: "At this school a parent starts this. Ask your parent to sign up on SCRBRD and type your name. Nothing you typed was kept.",
  not_signed_in: "You were signed out. Sign in again to send it.",
  missing_token: "You were signed out. Sign in again to send it.",
  token_expired: "You were signed out. Sign in again to send it.",
});
const CLAIM_FALLBACK = "That was not sent. Try again, or ask your school office.";
const UNREACHABLE = "Could not reach SCRBRD. Check your connection and try again; nothing was sent.";

/** @param {any} e */
export function claimWords(e) {
  if (e?.status === undefined || e?.status === null) return UNREACHABLE;
  return /** @type {Record<string, string>} */ (CLAIM_WORDS)[e?.code] ?? CLAIM_FALLBACK;
}

/** "2026-12-18" → "18 December 2026". Not a Date: the database's own day, as written. */
export function dayWords(/** @type {string | null | undefined} */ day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? ""));
  if (!m) return "";
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** The states a later answer can move on: his phone asks again while he is in one (auth/NoSchool.jsx). */
export const CLAIM_WAITS = Object.freeze(["with_office", "recognised", "school_next", "closed"]);

/**
 * His state in one true sentence, and how a yes comes (§3.3's left column).
 * @param {{ state: string, schoolName?: string } | null} claim
 * @returns {{ title: string, line: string, how: string | null }}
 */
export function stateWords(claim) {
  const at = claim?.schoolName || "your school";
  switch (claim?.state) {
    case "with_office":
      return { title: "Sent to the school", line: `Somebody at ${at} will answer.`, how: null };
    case "recognised":
      return { title: "Your school knows this is you.", line: "A parent or guardian needs to say yes before your own page opens.",
               how: `Show a parent or guardian your two words: they say yes under Family in SCRBRD. Or they give the office at ${at} the school's signed consent form.` };
    // db/252: both have said yes, and what is left is the school's.
    case "school_next":
      return { title: "Your parent said yes. The school is next.", line: `The office at ${at} has one thing left to do before your own page opens. SCRBRD reminds it every day.`, how: null };
    case "declined":
      return { title: "The school has answered", line: "Your own page will not open from this claim. If you think that is wrong, ask the school office.", how: null };
    case "open":
      return { title: "Your own page is open", line: "Your school and your parent have both said yes.", how: null };
    // db/169: no yes is in force: one was taken back (a parent's "Stop his own
    // sign-in", her withdrawal, her link ending, the office's record), or none
    // was ever given (enrolled without the form, N8). He is not signed out. No
    // "again": he may never have been open.
    case "closed":
      return { title: "Your own page is closed", line: "Your own page is closed until a parent or guardian says yes.",
               how: `Ask a parent or guardian to open SCRBRD and look under Family, or ask the school office at ${at}.` };
    default:
      return { title: "", line: "", how: null };
  }
}

/**
 * Q9, from the first day: how long the account is kept, and what then.
 * @param {{ state: string, keepUntil: string | null } | null} claim
 */
export function keepWords(claim) {
  if (!claim?.keepUntil) return null;
  const until = dayWords(claim.keepUntil);
  if (claim.state === "declined") return `This account is kept until ${until}, 30 days from the school's answer. Then it is removed, with the schools you follow.`;
  return `This account is kept until ${until}, 30 days from your last claim, while the school office decides. Your own page opens only once a parent or guardian says yes, in SCRBRD or on the school's signed consent form. If it has not opened by then, the account is removed, with the schools you follow.`;
}

/** "Remove this account" (his own way out, now): the question asked first, and the refusals. */
export const REMOVE_WORDS = Object.freeze({
  ask: "Remove this account now? Its sign-in and the schools you follow go with it. You can sign in with Google again later and start afresh.",
  done: "This account has been removed.",
  // Also what an account kept for a safeguarding concern reads (db/168 B1; the API answers it as this):
  // neutral, because whoever holds his phone may be the adult the concern is about (re-review S3(a)).
  not_a_claim: "This account can't be removed from here. Ask a teacher you trust.",
  fallback: "The account was not removed. Try again.",
});

// ── The office's Pupil claims list ────────────────────────────────────

/** A claim's state, in the office's words. */
export const OFFICE_STATE_WORDS = Object.freeze({
  with_office: "Waiting for you",
  recognised: "Recognised: waiting for a parent's or guardian's yes",
  declined: "Declined",
  open: "Opened",
  closed: "Closed: the yes for his own sign-in was taken back",
  // db/176: a parent's yes is in force and his account waits for the office to open it.
  yes_waits: "A parent's yes is in: his account waits for you to open it",
  // db/252: another account says it is the same boy; and a parent has used her three goes at his two words.
  two_ask: "A parent's yes is in, but another account is waiting in his name: decline the one that is not him",
  words_out: "His parents gave the wrong two words three times each: see him, then give him two new words",
  second_person: "One person here said he was there and recorded the form: a second person says yes next, and SCRBRD has asked them",
});

/** db/176: the office's button on a claim whose yes is in force, and what it says after. */
export const OPEN_WAITING = Object.freeze({
  button: "Open his account",
  done: (/** @type {string} */ name) => `${name}'s account is open.`,
});

/** What the office is told before it decides. */
export const OFFICE_INTRO = "A pupil under 18 signed in with Google and said he is at this school, or his parent set up his phone for him, with a PIN and no email. His own page shows two words: ask him for them, there or on the phone and never by message, or tap \"He is here with me\". Recognising him matches his account to his place on your list: it opens nothing, not his team, his matches or his record. His own page opens when a parent or guardian says yes in SCRBRD, or when you record that the school has their signed consent form. If you do not know him, decline: the school's safeguarding officers are told that a claim was declined, without his name. An account is kept 30 days from its last claim, or from your answer.";

const OFFICE_FALLBACK = "That did not go through. Try again.";
/** Each refusal of recognise and decline, in the office's words. */
export const OFFICE_WORDS = Object.freeze({
  second_step_needed: LOCKED_ACT,
  not_permitted: "Only the school office and the principal answer pupil claims.",
  already_answered: "Somebody has already answered this claim. The list has been read again.",
  player_not_at_that_school: "That pupil is not on this school's list.",
  player_has_an_account: "That pupil already has an account, or another claim is recognised as him. Nothing here joins two accounts: if he is signing in with Google, his own account's request is on the Google sign-ins list.",
  player_is_an_adult: "By the school's list that pupil is 18 or older, so he needs no parent's yes. Enrol his account from People with the address shown here.",
  player_required: "Choose his place on the school's list first.",
  words_required: "Type the two words on his phone, or tap \"He is here with me\".",
  // db/264: a boy with no email, whose parent started it for him.
  phone_other_boy: "His parent started this for one boy on your list, so it can be nobody else. If that is wrong, decline it.",
  not_recognised: "This claim names nobody on your list. Decline it instead.",
});

/** What the office says of a go at his two words, or null. @param {any} r */
export const officeMiss = (r) => (r?.ok === false ? missWords(r, "office") ?? OFFICE_FALLBACK : null);

/** db/252: the office's two new words for him. */
export const NEW_WORDS = Object.freeze({
  button: "Give him two new words",
  done: "His page shows two new words now. His parents are asked again.",
});

/** The list his form offers, and no other (db/252 pupil_year()): his grade, or his side. @param {string | null | undefined} side */
export const yearChoices = (side) => [...(side ? [side] : []), ...Array.from({ length: 12 }, (_, i) => `Grade ${i + 1}`)];

/** db/169 (S10): "This account is not him", asked first, and said after. */
export const NOT_HIM = Object.freeze({
  button: "This account is not him",
  ask: "Take this account off his record? Its pupil roles end and it no longer answers as him, so his own sign-in closes; every yes given for him so far is closed too, and is asked for again. The claim is declined, and the school's safeguarding officers are told, without his name or the address.",
  confirm: "Take it off his record",
  done: "Taken off his record. The safeguarding officers have been told, without his name.",
});

/** @param {any} e */
export function officeWords(e) {
  if (e?.status === undefined || e?.status === null) return "Could not reach SCRBRD. Check your connection and try again.";
  return /** @type {Record<string, string>} */ (OFFICE_WORDS)[e?.code] ?? OFFICE_FALLBACK;
}

/** "N accounts are past their 30 days": the clear button's words. @param {number} n */
export function clearWords(n) {
  return n === 1 ? "Remove 1 account past its 30 days" : `Remove ${n} accounts past their 30 days`;
}

/**
 * The roster rows a claim may be matched to: this school's, searched by the
 * typed letters, in name order. The office reads its own roster; nothing is
 * shown to the pupil.
 * @param {{ id: string, name: string, school?: string, team?: string }[]} players
 * @param {string} school
 * @param {string} q
 */
export function rosterMatches(players, school, q) {
  const t = clean(q).toLowerCase();
  return (players ?? [])
    .filter((p) => p.school === school && (!t || String(p.name ?? "").toLowerCase().includes(t)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .slice(0, 50);
}
