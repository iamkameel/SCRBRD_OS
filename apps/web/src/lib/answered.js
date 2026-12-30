/**
 * The notices that say somebody has been answered, by their titles, which the
 * database writes word for word (db/161 school_answered_words(), db/248
 * answer_words()); apps/web/test/answered.test.mjs holds the two together.
 * Each has at most one door on the no-school screen (auth/NoSchool.jsx).
 */

/** Title → its door there: `open` the school, `find` it in the list, `ask` again, `requests` his own list, or none. */
export const ANSWERED = Object.freeze({
  "The school has answered your request": "requests",
  "You're in": "open",
  "You're on the umpires' list": "open",
  "Your school is on SCRBRD": "find",
  "About the school you asked for": "ask",
});

/** A pupil's, said by the card that leads his own view (auth/PupilBasic.jsx). */
export const PUPIL_ANSWERED = Object.freeze(["Your school knows you", "Your own page is open", "The school has answered"]);

export const DOOR_WORDS = Object.freeze({ requests: "See your requests", open: "Open the school", find: "Find your school", ask: "Ask again" });

/** @param {{ type?: string, title?: string } | null | undefined} n */
export const isAnswer = (n) => n?.type === "system" && Object.hasOwn(ANSWERED, n?.title ?? "");
/** @param {{ type?: string, title?: string } | null | undefined} n */
export const isPupilAnswer = (n) => n?.type === "system" && PUPIL_ANSWERED.includes(n?.title ?? "");
