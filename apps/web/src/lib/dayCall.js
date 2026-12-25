/**
 * The words of the coach's call on the day (db/225), for the two places he meets it: the fixture's details
 * (views/dayCall.jsx) and the ground in doubt on his Home (views/grounds/worddecide.jsx).
 */

/** Why he may not, by the server's code. @type {Record<string, string>} */
export const DAY_WHY = {
  league: "This is a league match, so the office decides whether it is played.",
  umpires: "The toss is done, so the umpires decide now.",
  office_decided: "The office called this match off, so the office puts it back on.",
  back_on_needs_date: "The office gives a postponed match its new date.",
  not_today: "You can only decide this on the day of the match.",
  not_permitted: "You can't decide this match.",
};
/** @type {Record<string, string>} */
const JOB = { directorofsport: "director of sport", sportsadmin: "sports administrator", schooladmin: "school office" };
/** @param {{ name: string, role: string }[]} ring */
export const ringWords = (ring) => (ring.length ? `Ring ${ring.slice(0, 3).map((r) => `${r.name} (${JOB[r.role]})`).join(" or ")}.` : "Ring the school office.");
