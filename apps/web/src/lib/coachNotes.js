/**
 * A coach's note, and the copy of it he shares with a boy and his parents
 * (db/208, docs/design/SHARED_NOTE_AND_TERMS.md). The words the screens say,
 * kept apart from the markup so a unit test holds them.
 */
import { api } from "./api.js";
import { shortDate } from "./assessmentHistory.js";

/** Who reads a note nobody has shared, said once on the note form (Kameel, 24 Dec 2026). */
export const WHO_READS_A_NOTE =
  "The principal, the director of sport and his other coaches can read this. He and his parents can't, unless you share it with them.";

/** What the share step says, above the exact words. Neither names nor counts the readers. */
export const WHO_READS_A_SHARE =
  "He and every parent linked to him will read these words as from his coach, with the date. While he is under 18, he reads them once a parent can.";
export const NOT_FOR_SHARING =
  "Not for sharing: his health or an injury (the physio's record), his conduct (the school's record), or a worry about him or his home.";
export const SHARE_TICK = "This names and describes no other child.";

/** The reasons a coach picks from. Staff read them; the family never does. */
export const TAKE_BACK_REASONS = Object.freeze([
  ["wrong_words", "The words were wrong"],
  ["names_another_child", "It names another child"],
  ["not_for_family", "It wasn't for a family"],
  ["other", "Another reason"],
]);
const REASON_WORDS = Object.freeze({ ...Object.fromEntries(TAKE_BACK_REASONS), note_withdrawn: "The note was withdrawn" });

/** @type {Record<string, string>} */
const REFUSED = {
  confirm_required: "Tick the box first.",
  words_changed: "The note has changed since you opened this. Close it and read the words again.",
  forbidden_word: "This reads like health or risk. A note with those words can't be shared. Write a plain one.",
  already_shared: "They can already read these words.",
  no_such_note: "This note can't be shared.",
  no_such_share: "This isn't yours to take back.",
  already_taken_back: "It was already taken back.",
  reason_required: "Pick a reason.",
  module_off: "Skills is switched off at your school, so nothing can be shared.",
};
/** A refusal as a sentence for the coach. @param {any} e */
export function shareWords(e) {
  if (e?.code === "names_another_boy") {
    return `"${e.detail}" is another boy's name, here or at a school you play. Write a note without it to share.`;
  }
  return REFUSED[e?.code] ?? "That didn't save. Try again.";
}

/**
 * What a note's own list says about its share, or null for one never shared.
 * @param {{ shareId?: string | null, sharedOn?: string | null, takenBackOn?: string | null, takenBackReason?: string | null, shareBody?: string | null, body?: string }} n
 */
export function shareState(n) {
  if (!n?.shareId) return null;
  if (n.takenBackOn) {
    const why = REASON_WORDS[n.takenBackReason ?? ""];
    return { live: false, words: `Taken back ${shortDate(n.takenBackOn)}${why ? `. ${why}.` : ""}` };
  }
  return { live: true, words: `Shared ${shortDate(n.sharedOn)}`, older: n.shareBody !== n.body };
}

/**
 * Who wrote it, on what day and about what, as his scores name a coach to a family.
 * @param {{ observedOn: string, discipline?: string | null, formerCoach?: boolean }} n  @param {boolean} self  to the boy himself
 */
export const sharedByline = (n, self) =>
  [n.formerCoach ? "A former coach" : self ? "Your coach" : "His coach", shortDate(n.observedOn), n.discipline ? `about ${self ? "your" : "his"} ${n.discipline}` : null].filter(Boolean).join(" · ");

/** The line a share taken back leaves with the family (Q3): two dates and nothing else. */
export const takenBackLine = (/** @type {{ sharedOn: string, takenBackOn: string }} */ n) =>
  `A note shared on ${shortDate(n.sharedOn)} was taken back on ${shortDate(n.takenBackOn)}.`;

/** @param {string} noteId @param {string} words  the ones on the screen */
export const shareNote = (noteId, words) => api(`/api/notes/${noteId}/share`, { method: "POST", body: { words, confirmed: true } });
/** @param {string} shareId @param {string} reason */
export const takeBackShare = (shareId, reason) => api(`/api/note-shares/${shareId}/take-back`, { method: "POST", body: { reason } });
