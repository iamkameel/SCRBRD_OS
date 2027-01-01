/**
 * A PARENT ASKING FROM HOME (docs/design/BOY_NO_EMAIL.md section 2, db/266), the client's small pure part: the letter's
 * code, and the words on both sides of the asking. No React, no network; apps/web/test/parentHome.test.mjs holds it.
 *
 * Nothing here says whether a child was found. The server answers every asking the same, and so do these words.
 */
import { endsLine } from "./invites.js";

/** The letters and figures a code is printed with (db/266 home_letter_code()): none that reads as another. */
const CODE = /^[2-9A-HJ-NP-Z]{8}$/;
const KEY = "scrbrd:invite-for";

/** A code as typed, made whole: "k7mn 4pqr" is K7MN4PQR. @param {string | null | undefined} typed */
export const plainCode = (typed) => String(typed ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
/** As it is printed and shown: "K7MN 4PQR". @param {string | null | undefined} code */
export const showCode = (code) => plainCode(code).replace(/^(.{4})(.+)$/, "$1 $2");
/** What the letter's own square opens: the side's link, and the code after the #, which no server is sent. @param {string} url @param {string} code */
export const letterUrl = (url, code) => `${url}?for=parent#${plainCode(code)}`;

/** The code her phone scanned off a letter, kept with the link at boot (App.jsx), or "". */
export function scannedCode() {
  try { const c = plainCode(/#(.*)$/.exec(globalThis.sessionStorage?.getItem(KEY) ?? "")?.[1]); return CODE.test(c) ? c : ""; } catch { return ""; }
}
/** Used: the next child she asks for has a letter of his own. */
export function dropScanned() {
  try { const was = globalThis.sessionStorage?.getItem(KEY); if (was) globalThis.sessionStorage?.setItem(KEY, was.replace(/#.*$/, "")); } catch { /* nothing to drop */ }
}

/** What stops her sending, or null. @param {{ name: string, born: string, code: string }} f */
export function askProblem(f) {
  if (f.name.trim().replace(/\s+/g, " ").length < 2) return "Type his name and surname.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.born)) return "Choose his date of birth.";
  if (f.code.trim() && !CODE.test(plainCode(f.code))) return "The letter's code is 8 letters and numbers. Leave it empty if you have no letter.";
  return null;
}
/** A refusal, in the route's own sentence. @param {any} e */
export const askWords = (e) => (typeof e?.detail === "string" && e.detail ? e.detail : e?.status === 401 ? "Sign in again." : "That did not go through. Check your connection and try again.");

/** How one asking stands, to her. @type {Record<"waiting" | "in" | "no", { title: string, text: string }>} */
export const ASKED = Object.freeze({
  waiting: { title: "The school has been asked", text: "Somebody at the school says yes, usually by the end of the next school day. There is nothing for you to do. We will tell you here." },
  in: { title: "The school said yes", text: "Next you read the school's terms. Nothing of his opens until you agree." },
  no: { title: "The school said no", text: "Go to the school office with your ID." },
});

/**
 * What ties her to him and what doesn't, a line each, for the second person. `ok` is true, false, or null where there
 * is simply nothing. @param {any} r  a card (services/api/write/parent-home-api.mjs cardRow())
 * @returns {{ key: string, ok: boolean | null, text: string }[]}
 */
export function tieLines(r) {
  const on = (/** @type {string} */ d) => endsLine(d) ?? "";
  return [
    { key: "born", ok: r.bornRight, text: !r.boy ? "No boy at the school has that name." : r.bornRight === true ? "The date of birth they gave is his."
      : r.bornRight === false ? "The date of birth they gave isn't his." : "The school has no date of birth for him." },
    { key: "list", ok: r.listedOn ? true : null, text: r.listedOn ? `On the school's list as his parent since ${on(r.listedOn)}, put there by ${r.listedBy ?? "the office"}.`
      : r.listedToday ? "Put on the school's list today. It counts from tomorrow." : "Not on the school's list as his parent with this address." },
    { key: "letter", ok: r.letter === "right" ? true : r.letter ? false : null, text: r.letter === "right" ? `Has his letter, printed on ${on(r.letterOn)} by ${r.letterBy ?? "the office"}.`
      : r.letter === "date" ? "Typed a letter's code with the wrong date of birth." : r.letter === "other" ? "Typed a code that isn't his letter's."
      : r.letter === "ended" ? "Typed the code of a letter that has ended." : "No letter." },
  ];
}

/** Why a boy gets no letter, and what to do. @type {Record<string, string>} */
export const NO_LETTER = Object.freeze({
  no_born: "No date of birth. Put it on his record, then print his.",
  adult: "He is 18 or older, and asks for himself.",
  in_person: "The office links his parents itself.",
});
