/**
 * HOW HE BATS AND BOWLS, SAID BY HIM (db/261): what is asked, in what order, and who said what is there. The words are
 * for a boy of nine. views/me/ownHand.jsx draws it; who may say it is the server's answer (`may`, `whyNot`).
 *
 * @typedef {{ bat: "R" | "L" | null, arm: "R" | "L" | null, bowl: "F" | "M" | "S" | "none" | null, batBy: string | null, batOn: string | null,
 *   bowlBy: string | null, bowlOn: string | null, may: boolean, whyNot: string | null }} Hand
 * @typedef {"bat" | "bowl" | "arm"} What
 */
import { dayMonth } from "./recognitionWords.js";

/** Each question's keys. @type {Readonly<Record<What, readonly { to: string, words: string }[]>>} */
export const KEYS = Object.freeze({
  bat: [{ to: "R", words: "Right-hand" }, { to: "L", words: "Left-hand" }],
  bowl: [{ to: "F", words: "Fast" }, { to: "M", words: "Medium" }, { to: "S", words: "Spin" }, { to: "none", words: "I don't bowl" }],
  arm: [{ to: "R", words: "Right arm" }, { to: "L", words: "Left arm" }],
});

/** A key's words, for him or for whoever answers for him. @param {{ to: string, words: string }} k @param {boolean} self */
export const keyWords = (k, self) => (k.to === "none" && !self ? "He doesn't bowl" : k.words);

/** @param {What} what @param {string | null} who  his name where somebody else is answering, null for him */
export const questionWords = (what, who) => (who == null
  ? { bat: "How do you bat?", bowl: "What do you bowl?", arm: "Which arm do you bowl with?" }
  : { bat: `How does ${who} bat?`, bowl: `What does ${who} bowl?`, arm: `Which arm does ${who} bowl with?` })[what];

/** What nobody has said yet, in the order it is asked; the arm only of one who bowls. @param {Hand | null} h @returns {What[]} */
export const notSaid = (h) => (!h ? [] : /** @type {What[]} */ ([!h.bat && "bat", !h.bowl && "bowl", h.bowl && h.bowl !== "none" && !h.arm && "arm"].filter(Boolean)));

/** What there is to answer, once each: the arm only of one who bowls. @param {Hand} h @returns {What[]} */
export const answersOf = (h) => (h.bowl && h.bowl !== "none" ? ["bat", "bowl", "arm"] : ["bat", "bowl"]);

/** What stands, of one question, in the words of its key; null where nobody has said. @param {Hand} h @param {What} what @param {boolean} self */
export function saidWords(h, what, self) {
  const k = KEYS[what].find((x) => x.to === h[what]);
  return k ? keyWords(k, self) : null;
}

/**
 * "Set by you, 31 Dec". Never a name. `self`: the reader is the boy; `family`: a parent of his, else staff.
 * @param {string | null | undefined} by @param {string | null | undefined} on @param {{ self?: boolean, family?: boolean }} [who]
 */
export function setByWords(by, on, { self = false, family = false } = {}) {
  const his = self ? "your" : "his";
  const w = { you: "you", him: self ? "you" : "him", parent: family ? "another parent" : `${his} parent`, coach: `${his} coach`, school: "the school" }[by ?? ""];
  return w ? `Set by ${w}${on ? `, ${dayMonth(on)}` : ""}` : null;
}

/** Who set one question's answer: the arm goes with the bowling. @param {Hand} h @param {What} what @returns {[string | null, string | null]} */
export const setterOf = (h, what) => (what === "bat" ? [h.batBy, h.batOn] : [h.bowlBy, h.bowlOn]);

/** The line beside his facts: who set the last of them, only where it was somebody other than the reader. @param {Hand | null} h @param {{ self?: boolean, family?: boolean }} who */
export function lastSetWords(h, who) {
  if (!h) return null;
  const sets = [[h.batBy, h.batOn], [h.bowlBy, h.bowlOn]].filter(([by]) => by && by !== "you" && !(who.self && by === "him"));
  const [by, on] = sets.sort((a, b) => String(b[1] ?? "").localeCompare(String(a[1] ?? "")))[0] ?? [];
  return by ? setByWords(by, on, who) : null;
}

/** His row with what he has just said on it, so his page says it at once. @param {any} boy @param {Hand | null} h */
export const withHand = (boy, h) => (h ? { ...boy, batHand: h.bat, bowlArm: h.arm, bowlStyle: h.bowl === "none" ? null : h.bowl, noBowl: h.bowl === "none" } : boy);
