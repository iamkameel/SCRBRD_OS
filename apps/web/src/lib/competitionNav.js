/**
 * Which competition the Competitions screen opens on, when something sends a
 * person to one (the header's search, Kameel 17 Dec 2026). A competition has
 * no address of its own, so the sender leaves a note here, as the Match
 * Centre's are left in lib/cockpitNav.js: taken when the screen mounts, or at
 * once by a screen already open (the event). In memory only: a reload forgets
 * it. An id names nothing the reader's own read does not hold: the screen
 * opens it only if its competitions read has it, and otherwise its first.
 */
/** @type {string | null} */
let pending = null;
const ASKED = "scrbrd:competition";

/** @param {string} id */
export function requestCompetition(id) {
  pending = id;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ASKED));
}

/** The competition asked for, once: the note is gone after it is taken. */
export function takeCompetition() {
  const id = pending;
  pending = null;
  return id;
}

/** Call `fn` whenever a competition is asked for while the screen is open. @param {() => void} fn */
export function onCompetitionAsked(fn) {
  window.addEventListener(ASKED, fn);
  return () => window.removeEventListener(ASKED, fn);
}
