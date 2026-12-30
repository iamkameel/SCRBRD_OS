/**
 * The words of a stop (db/251; docs/design/SAFEGUARDING_DSO.md §5): the safeguarding officer stops an adult's
 * work with children at one school, and lifts it.
 *
 * What SHE reads names him and says what stops. What anybody else reads never says why, and never that there is
 * a concern. PURE: no React and no request, so each sentence is one the tests hold.
 */

/** @typedef {{ personId: string, name: string, roles: string[], duties: number, trips: number, lifts: number, liftsOnTheRoad: number, busOnTheRoad?: number, owner?: boolean, parent: boolean, pupil: boolean }} StopPerson */

/** Said wherever work can't be given to somebody at this school now: a role, a match, a trip. Never why. */
export const NOT_AT_PRESENT = "This person can't be given work at this school at present.";

const several = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
const listed = (/** @type {string[]} */ xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** What stops, before the press. @param {StopPerson} p @param {string} school @returns {string[]} */
export function stopsWords(p, school) {
  // One already on the road is said on its own (busWords, onTheRoadWords): nobody takes it over.
  const trips = Math.max(0, p.trips - (p.busOnTheRoad ?? 0)), lifts = Math.max(0, p.lifts - p.liftsOnTheRoad);
  const down = [...several(p.duties, "match or first aid duty", "match or first aid duties"), ...several(trips, "school trip", "school trips"), ...several(lifts, "lift", "lifts")];
  const n = p.duties + trips + lifts;
  return [
    !p.roles.length ? `Lifts for other children, and any work at ${school}, from the moment you press Stop. ${p.name} holds no work there now.`
      : `Everything ${p.name} does with children at ${school}, from the moment you press Stop. SCRBRD closes to them for this school.`,
    ...(down.length ? [`${listed(down)} still to come ${n === 1 ? "needs" : "need"} somebody else, and the school is asked to find them.`] : []),
  ];
}
/** What doesn't. @param {StopPerson} p @returns {string[]} */
export const staysWords = (p) => [
  ...(p.parent ? ["Their own child's page, as a parent."] : []),
  "Anything they do at another school.",
];
/** Who is told what. @param {StopPerson} p @param {string} school */
export const toldWords = (p, school) => (p.roles.length
  ? `Nobody is told why. They are told that their work at ${school} is suspended and to speak to the DSO. The principal and the office see the word "suspended", and since when.`
  : `Nobody is told why. They are told that they can't give lifts or take on work at ${school} at present, and to speak to the DSO.`);
/**
 * Who above the school hears of it: always where he is not the one the concern names, and where he runs the school's
 * office or is an officer himself. Null where nobody is told, or there is nobody above. @param {StopPerson} p @param {boolean} named @param {string[]} above
 */
export function aboveWords(p, named, above) {
  if (!above.length) return null;
  const who = `${listed(above)}, the DSO above the school,`;
  if (!named) return `${who} is told that ${p.name} was stopped and by whom, not why.`;
  return p.roles.some((r) => /^(principal|school admin|safeguarding)/i.test(r)) ? `${who} may be told that ${p.name} was stopped and by whom, not why.` : null;
}
/** Nobody at a school can stop SCRBRD's owner: whom to phone. @param {StopPerson} p @param {string[]} above */
export const ownerWords = (p, above) => `${p.name} runs SCRBRD itself, so this can't be done from a school. ${above.length ? `Phone ${listed(above)}, the DSO above the school.` : "Phone Cricket South Africa's safeguarding office, or use The Guardian's app."}`;
/** Children are in his bus now. @param {StopPerson} p */
export const busWords = (p) => ((p.busOnTheRoad ?? 0) > 0 ? `${p.name} is driving a school bus now. It isn't left without a driver: whoever runs transport can ring ${p.name} and mark the bus in, and ${p.name} is told only then. If it can't wait, phone transport.` : null);
/** Children are in the car now. @param {StopPerson} p */
export const onTheRoadWords = (p) => (p.liftsOnTheRoad > 0 ? `Children are in ${p.name}'s car now. The school is asked to see them in. Phone as well, to be sure they get there.` : null);

const ENDED = "Your sign-in has ended. Sign in again, then do this.";
/** A sign-in that ended, by any of its names. */
const SIGNED_OUT = { not_signed_in: ENDED, missing_token: ENDED, token_expired: ENDED, session_revoked: ENDED };

/** The server's refusals, each saying that nothing changed. @param {string | undefined} code @param {string} name */
export function stopRefused(code, name) {
  const why = {
    ...SIGNED_OUT,
    concern_closed: "This concern is closed, and work is stopped only from an open one.",
    not_yourself: "You can't stop yourself. Ask the provincial DSO.",
    platform_owner: "They run SCRBRD itself, so this can't be done from a school. Phone the DSO above the school.",
    not_an_adult: "This is a pupil's account. Only an adult's work can be stopped here.",
    no_such_person: "They don't work at this school now.",
    no_such_concern: "This concern is not one you can stop work from.",
    not_permitted: "You can't do this at this school.",
  }[/** @type {"not_signed_in"} */ (code ?? "")] ?? "SCRBRD didn't take it. Try again.";
  return `${name} is not stopped. ${why}`;
}
/** @param {string | undefined} code @param {string} name */
export function liftRefused(code, name) {
  const why = {
    ...SIGNED_OUT,
    note_required: "Write a note first: two letters or more, and no more than 2,000.",
    no_such_suspension: "This stop is not one you can lift.",
  }[/** @type {"not_signed_in"} */ (code ?? "")] ?? "SCRBRD didn't take it. Try again.";
  return `${name} is still stopped. ${why}`;
}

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

/** "30 December". @param {string | null | undefined} since */
export const sinceDay = (since) => (since ? new Date(since).toLocaleDateString("en-ZA", { day: "numeric", month: "long" }) : "");
