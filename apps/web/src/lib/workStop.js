/**
 * The words of a stop (db/251; docs/design/SAFEGUARDING_DSO.md §5): the safeguarding officer stops an adult's
 * work with children at one school, and lifts it.
 *
 * What SHE reads names him and says what stops. What anybody else reads never says why, and never that there is
 * a concern. PURE: no React and no request, so each sentence is one the tests hold.
 */

/** @typedef {{ personId: string, name: string, roles: string[], duties: number, trips: number, lifts: number, liftsOnTheRoad: number, parent: boolean, pupil: boolean }} StopPerson */

/** Said wherever work can't be given to somebody at this school now: a role, a match, a trip. Never why. */
export const NOT_AT_PRESENT = "This person can't be given work at this school at present.";

const several = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
const listed = (/** @type {string[]} */ xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** What stops, before the press. @param {StopPerson} p @param {string} school @returns {string[]} */
export function stopsWords(p, school) {
  const down = [...several(p.duties, "match or first aid duty", "match or first aid duties"), ...several(p.trips, "school trip", "school trips"), ...several(p.lifts, "lift", "lifts")];
  const n = p.duties + p.trips + p.lifts;
  return [
    `Everything ${p.name} does with children at ${school}, from the moment you press Stop. The app closes to ${p.name} for this school.`,
    ...(down.length ? [`${listed(down)} still to come ${n === 1 ? "needs" : "need"} somebody else, and the school is asked to find them.`] : []),
  ];
}
/** What doesn't. @param {StopPerson} p @returns {string[]} */
export const staysWords = (p) => [
  ...(p.parent ? ["Their own child's page, as a parent."] : []),
  "Anything they do at another school.",
];
/** Who is told what. @param {string} school */
export const toldWords = (school) => `Nobody is told why. They are told that their work at ${school} is suspended and to speak to the DSO. The principal and the office see the word "suspended", and since when.`;
/** Children are in the car now. @param {StopPerson} p */
export const onTheRoadWords = (p) => (p.liftsOnTheRoad > 0 ? `Children are in ${p.name}'s car now. The school is asked to see them in. Phone as well, to be sure they get there.` : null);

/** The server's refusals, each saying that nothing changed. @param {string | undefined} code @param {string} name */
export function stopRefused(code, name) {
  const why = {
    concern_closed: "This concern is closed, and work is stopped only from an open one.",
    not_yourself: "You can't stop yourself. Ask the provincial DSO.",
    not_an_adult: "This is a pupil's account. Only an adult's work can be stopped here.",
    no_such_person: "They don't work at this school now.",
    no_such_concern: "This concern is not one you can stop work from.",
    not_permitted: "You can't do this at this school.",
  }[code ?? ""] ?? "SCRBRD didn't take it. Try again.";
  return `${name} is not stopped. ${why}`;
}
/** @param {string | undefined} code @param {string} name */
export function liftRefused(code, name) {
  const why = {
    note_required: "Write a note first: two letters or more, and no more than 2,000.",
    no_such_suspension: "This stop is not one you can lift.",
  }[code ?? ""] ?? "SCRBRD didn't take it. Try again.";
  return `${name} is still stopped. ${why}`;
}

/** One stop the person's own session names. @typedef {{ school: string, schoolName: string, since: string }} WorkStop */

/** The stops a session names, as one word: another school or another day is another word. */
export const stopKeys = (/** @type {WorkStop[] | undefined | null} */ stops) => (stops ?? []).map((w) => `${w.school} ${w.since}`).sort().join("|");

/** What a session holds, for telling one from the next. @param {any} p */
export const heldKeys = (p) => (p?.assignments ?? []).map((/** @type {any} */ a) => a.id).sort().join("|");

const FAMILY = ["guardian", "selfaccess", "player"];
/**
 * What the stopped adult still has, in his own words: his child's page, his other schools. Empty when nothing is left.
 * @param {any} p  the session's answer
 */
export function leftWords(p) {
  const held = p?.assignments ?? [];
  const school = (/** @type {any} */ a) => a.schoolName || "your other school";
  const own = held.filter((/** @type {any} */ a) => FAMILY.includes(a.role)), work = held.filter((/** @type {any} */ a) => !FAMILY.includes(a.role));
  return [
    ...(own.length ? ["Your own child's page, as before."] : []),
    ...[...new Set(work.map(school))].map((s) => `Your work at ${s}, as before.`),
  ];
}
