/**
 * HIS TWO WORDS (db/252). A boy's request has two plain words of its own, which only his own signed-in page shows. Whoever
 * says yes to it, his parent, his coach or the office, gives them: so the yes is to the phone in his hand. The list is the
 * database's own (pupil_words()); a test holds the two to each other. Which two are his is never sent to whoever is asked.
 *
 * Pure: no React, no DOM.
 */
export const WORDS = Object.freeze(["airport", "anchor", "apple", "arrow", "basket", "bicycle", "bridge", "button", "cactus", "camera", "carpet", "castle",
  "cloud", "compass", "dolphin", "dragon", "eagle", "engine", "feather", "garden", "giraffe", "guitar", "hammer", "helmet", "island", "jacket", "kettle", "kite",
  "ladder", "lantern", "lemon", "lion", "magnet", "mango", "mirror", "mountain", "ocean", "orange", "parrot", "pencil", "penguin", "piano", "pyramid", "rabbit",
  "rainbow", "river", "rocket", "sandwich", "shadow", "spider", "telescope", "tiger", "tomato", "tractor", "trumpet", "umbrella", "violin", "volcano", "walnut",
  "whistle", "window", "yellow", "zebra"]);

/** Under every field that takes them. */
export const READ_THEM = "Read them off his phone yourself. If he rings you, be sure it's his voice. Never take them by message.";

const parts = (/** @type {string} */ typed) => String(typed ?? "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
export const capital = (/** @type {string} */ w) => w.charAt(0).toUpperCase() + w.slice(1);

/** Both words, once two of the list are there; else null. @param {string} typed */
export function bothWords(typed) {
  const p = parts(typed);
  return p.length === 2 && p[0] !== p[1] && p.every((w) => WORDS.includes(w)) ? p.join(" ") : null;
}

/** What the letters typed so far could be: a few of the list, to tap. @param {string} typed @returns {string[]} */
export function couldBe(typed) {
  const p = parts(typed), last = p[p.length - 1] ?? "";
  if (!last || p.length > 2 || /[^a-z]$/i.test(typed)) return [];
  const found = WORDS.filter((w) => w.startsWith(last) && w !== last && w !== p[p.length - 2]);
  return found.length > 6 ? [] : found;
}

/** The field once one of them is tapped. @param {string} typed @param {string} word */
export const pickWord = (typed, word) => [...parts(typed).slice(0, -1), word].map(capital).join(" ") + (parts(typed).length < 2 ? " " : "");

/** What a miss says, to whoever gave the words. @param {{ reason?: string, tries?: number | null }} r @param {"parent" | "office"} who */
export function missWords(r, who = "parent") {
  if (r?.reason === "words_wrong") {
    const left = r.tries === 1 ? " One more try." : r.tries ? ` ${r.tries} more tries.` : "";
    return `That isn't what his phone says. Look at it again with him.${left}`;
  }
  if (r?.reason === "words_used_up") {
    return who === "office" ? "Three goes, and none was what his phone says. Somebody else at the office takes it from here: they see him, or give him two new words."
      : "That was the third go, so the school office takes it from here. If you don't know who signed in, tap \"Not him\".";
  }
  return null;
}
