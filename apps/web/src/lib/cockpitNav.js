/**
 * Where the Dashboard's match-day card sends the coach (SCRBRD-136): one tap
 * opens the Coach tab of that fixture in the Match Centre, optionally with the
 * feed's drawer open. The Readiness screen's rows (match-day queue, phase A0)
 * open the same fixture's duties: the Match Centre's details panel for it,
 * where the DutyRoster is. The shell has no deep links, so the caller leaves a
 * note here and the Match Centre takes it when it mounts. In memory only: a
 * reload forgets it, which is right.
 */
/** @type {{matchId: string, drawer: boolean, view: "coach" | "duties" | "corrections" | "result", hurt?: string} | null} */
let pending = null;

/** @param {string} matchId @param {boolean} [drawer] */
export function requestCoach(matchId, drawer = false) { pending = { matchId, drawer, view: "coach" }; }

/** The Coach tab with "Hurt, off the field" open on this boy, from the notice that he retired hurt (db/235). @param {string} matchId @param {string} playerId */
export function requestHurt(matchId, playerId) { pending = { matchId, drawer: false, view: "coach", hurt: playerId }; }

/** The fixture's duties, in the Match Centre's details panel. @param {string} matchId */
export function requestDuties(matchId) { pending = { matchId, drawer: false, view: "duties" }; }

/** The fixture's Corrections sheet, from the To-resolve screen's O7 row (GA-I36). @param {string} matchId */
export function requestCorrections(matchId) { pending = { matchId, drawer: false, view: "corrections" }; }

/** The fixture itself, where its Official result panel is, from a results row (OFFICIAL_RESULT). @param {string} matchId */
export function requestResult(matchId) { pending = { matchId, drawer: false, view: "result" }; }

/** Look without taking: the Match Centre waits for its fixtures to load. */
export const peekCoach = () => pending;

/** The note has been acted on. */
export function clearCoach() { pending = null; }

/** @type {{ matchId: string, team: string | null } | null} */
let squad = null;
/** Open Team on this side, about this fixture: who has answered, and who has not. @param {string} matchId @param {string | null} team */
export function requestAnswers(matchId, team) { squad = { matchId, team }; }
/** What Team was asked to open on, without taking it. */
export const peekAnswers = () => squad;
export function clearAnswers() { squad = null; }
