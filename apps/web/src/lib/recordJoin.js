/**
 * Two records of one boy, in the office's words (db/236). Every refusal says
 * what to do next. One sentence answers every reason that turns on proof, so the
 * words give nothing away; and nothing here says why a boy's name is off a page.
 */
import { IDENTITY_MESSAGE } from "@scrbrd/policy/identity-number";

const PROOF = "These two records cannot be joined. A join needs the same identity number on both, seen on his document.";
const day = (/** @type {string | null | undefined} */ d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
export const joinDay = day;

/** @type {Record<string, string | ((said: any) => string)>} */
const SAID = {
  not_proved: PROOF,
  number_not_locked: "SCRBRD has to lock this boy's number first. Ask SCRBRD's owner to do it on the Platform page, then ask again.",
  three_wrong: "That was the third wrong number, so this request has ended. Look at his document again before anybody asks again.",
  not_permitted: "Only the school office can do this. Ask a colleague in the office.",
  second_person: "A second person of the office must do this one. Ask a colleague to open it on their own sign-in.",
  office_decides: "The principal is the second person only while one person holds the office's job at the school on SCRBRD, and only for what that person asked. That isn't so here, so the office does this one.",
  own_child: "This is your own child. Ask a colleague in the office.",
  born_missing: "One of the two has no date of birth. Fill it in on his profile first.",
  born_differ: "Their dates of birth differ. Correct the date first.",
  in_one_match: (s) => `Both records are in the ${[s?.home, s?.away].filter(Boolean).join(" v ")} match on ${day(s?.on)}. One boy cannot be both. Correct the book first.`,
  in_play: (s) => `${s?.team ?? "His side"} are playing. Decide after stumps.`,
  settle_first: "There is something to settle first. A parent was taken off one record and is still linked on the other. End that link, or link her again, on his profile.",
  not_yet: "Not yet. The record to be closed has a parent or a sign-in of its own. SCRBRD can't join a pair like that yet. Keep using the record his matches are on.",
  already_in_a_join: "One of these records is already in a join. Finish or undo that one first.",
  keep_the_one_here: "He has left the school on the record you want to keep. Keep the other one.",
  forms_needed: "Name the form for each record, and the day it was signed.",
  form_in_future: "A form can't be signed on a day still to come. Check the date.",
  no_number_in_words: "Leave numbers out of the names. Say what the paper is and who signed it.",
  parent_form_needed: "A parent is linked to the record you keep. Ask her to sign, then ask again with her form.",
  documents_not_seen: "Tick both boxes once you have his document in your hand.",
  numbers_needed: "Type his number twice, once for each record.",
  numbers_not_kept_yet: "This can't be done yet: SCRBRD has a setting for identity numbers to finish first. Nothing was changed.",
  key_wrong: "This can't be done just now: SCRBRD's setting for identity numbers doesn't match the ones on record. Nothing was changed.",
  lapsed: "Nobody decided in 14 days, so this request has ended. Ask again.",
  already_answered: "Somebody has answered this already. Open the list again.",
  not_joined: "These two are not joined any more. Open the list again.",
  undo_asked_already: "Somebody has asked for this already. A second person can confirm it.",
  nobody_asked: "Nobody has asked to undo this. Open the list again.",
  reason_needed: "Choose why.",
  not_undone: "Undo the join first. Then say whose each entry is.",
  who_said: "Write the name of the physio or coach you asked.",
  no_such_entry: "That entry is not on the list any more. Open it again.",
  record_joined: "This record was joined into his other one. Use that one.",
};

/** @param {any} e  an ApiError */
export function joinSaid(e) {
  const code = e?.code ?? "";
  if (Object.hasOwn(SAID, code)) { const w = SAID[code]; return typeof w === "function" ? w(e?.data?.said) : w; }
  return Object.hasOwn(IDENTITY_MESSAGE, code) ? /** @type {any} */ (IDENTITY_MESSAGE)[code] : "That was not saved. Try again.";
}

export const UNDO_WHY = Object.freeze({ two_boys: "They are two different boys", not_sure: "We are not sure any more", by_mistake: "It was done by mistake" });
const LOOK_AGAIN = Object.freeze(/** @type {Record<string, string>} */ ({
  one_match: "Both records are now in one match.", number_changed: "His identity number was changed.", born_changed: "A date of birth was changed." }));

/** One entry written while the two were one, for a person to say whose it is. @param {any} e */
export const entryWords = (e) => ({
  injury: "An injury", hurt_off: "Came off the field hurt", load: "Bowling away from matches", overs: `Overs bowled${e.by ? ` against ${e.by}` : ""}`, breach: "Bowled past his limit",
}[/** @type {"injury"} */ (e.kind)] ?? "An entry") + `, ${day(e.on)}${e.by && e.kind !== "overs" ? `, written by ${e.by}` : ""}${e.endedThen ? ". It was ended while the two were joined." : "."}`;

/** @param {{ fullName: string, teamCode?: string | null, left?: boolean }} b */
export const boyWords = (b) => `${b.fullName}, ${b.left ? "left the school" : b.teamCode ?? "no side"}`;

/**
 * Who the second person is (db/243), to whoever asked or can't be it. Always another person; the principal only while one
 * person holds the office's job. @param {"office" | "principal" | "nobody" | null | undefined} second
 */
export const secondWords = (second) => (second === "principal"
  ? "One person holds the office's job at your school on SCRBRD, so the principal is the second person. SCRBRD asks the principal."
  : second === "nobody"
    ? "Nobody else at your school can be the second person yet, and it always takes two: one asks, and another reads his document and decides. Ask SCRBRD's owner to add a second person to the office, or the principal. A request waits 14 days."
    : "A second person of the office decides. SCRBRD asks them, and they open it on their own sign-in.");
/** Does this one wait for the reader? @param {any} j */
export const waitsForMe = (j) => j.mayDecide === true && ((j.state === "asked" && !j.askedByMe) || ((j.state === "joined" || j.state === "suspended") && !!j.undo && !j.undo.mine));

/** What asking does. @param {string} name  the boy on the record to be closed */
export const closingWords = (name) => `Nothing is moved. ${name}'s record will be closed: nothing new can go on it. What protects him on either record holds on both. His name comes off public pages until a parent says yes again. This can be undone.`;

/** An undo moves nothing back, because nothing was moved; and what it does not put right by itself. */
export const UNDO_WORDS = "They will be two records again. Injuries, overs and loads written since hold for both boys until you say whose each is.";
/** @param {any} j @returns {string[]} */
export const notPutBack = (j) => [
  `${j.joined.fullName} stays off the coming team sheets he came off. Ask his coach to pick him again.`,
  "His name stays off match pages on both records until a parent says yes for each.",
  `Matches scored since the join stay on ${j.kept.fullName}'s record.`,
  `A bowling-limit notice raised from the two together stays, and so does "document seen" on ${j.kept.fullName}'s number.`,
];

/** @param {any} j  a join that stands */
export const standsWords = (j) => `Joined on ${day(j.joinedOn)}. ${j.askedBy} asked and ${j.decidedBy} decided. ${j.joined.fullName}'s record is closed. Use ${j.kept.fullName}'s.`;

/** @param {string} why */
export const lookAgainWords = (why) => `Look at this again. ${LOOK_AGAIN[why] ?? ""} If they are two boys, undo it. If they are one, put that right, undo it and ask again. Until then everything that protects him holds on both.`;

/** @param {number} n  entries nobody has said whose */
export const leftToSort = (n) => (n
  ? `${n === 1 ? "1 entry was" : `${n} entries were`} written while the two were one. Each holds for both boys until you say whose it is. Ask the physio or the coach who wrote it.`
  : "Every entry written while the two were one has been sorted.");
