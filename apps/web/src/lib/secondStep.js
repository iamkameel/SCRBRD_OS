/**
 * The second sign-in step, as the screens hear it.
 *
 * Staff who can open a child's private records pass a second step (a touch of
 * their own phone) before one opens. While it is not passed the server still
 * answers, with less in it, and says so in two headers:
 *
 *   scrbrd-second-step: not_set_up | waiting | stale | code | fresh
 *   scrbrd-covered: medical.nature.read,discipline.read
 *
 * `code` is somebody who passed with a printed code, met by what only the phone
 * opens. `covered` is what this answer's route can keep shut of what she holds,
 * whether there is a record or not.
 *
 * So a list with nothing in it can mean "covered" and not "none", and no
 * screen may draw the one as the other. lib/api.js keeps the two beside each
 * answer (stepOf), the hooks in lib/live.js hand them on as `step`,
 * lib/readState.js calls such a read `covered`, and ui/covered.jsx draws it.
 *
 * With the step on nowhere, and for coaches, families and pupils always, the
 * server sends neither header: `step` is null and every screen is as it was.
 *
 * PURE but for the note beside each answer and the one slot below. No React.
 */
import { CODE_CANT, coveredSentence } from "./readState.js";

/** @typedef {{ state: string, covered: string[] }} SecondStep */

/** What a refusal of an act says, beside the act. */
export const LOCKED_ACT = "Locked. Touch your phone to do this.";
/** The last act refused, was it refused of a printed code? Said for the screens whose words are kept by error code. */
let ofCode = false;
/** What a refused act says, as the last one was refused. */
export const lockedAct = () => (ofCode ? CODE_CANT : LOCKED_ACT);
export const NEEDED = "second_step_needed";

/** The two headers of one answer, or null when it says nothing. @param {{ get: (name: string) => string | null } | null | undefined} headers @returns {SecondStep | null} */
export function stepFrom(headers) {
  const state = headers?.get?.("scrbrd-second-step");
  if (!state) return null;
  return { state, covered: (headers?.get("scrbrd-covered") ?? "").split(",").map((c) => c.trim()).filter(Boolean) };
}

/** @type {WeakMap<object, SecondStep>} */
const notes = new WeakMap();
/** Keep an answer's step beside it, never inside it. @template T @param {T} data @param {SecondStep | null} step @returns {T} */
export function noteStep(data, step) { if (step && data && typeof data === "object") notes.set(data, step); return data; }
/** The step an answer, or a refusal, came with. @param {any} data @returns {SecondStep | null} */
export const stepOf = (data) => (data && typeof data === "object" && notes.get(data)) || null;

/** The step in whatever a screen holds: a read, an answer, a refusal, or the step. @param {any} from @returns {SecondStep | null} */
export const stepIn = (from) => (Array.isArray(from?.covered) ? from : from?.step ?? stepOf(from));

/**
 * Was something kept shut here, and would passing the step open it? With a
 * capability named, was that one? Takes a read (its `step`), an answer or a
 * refusal api() gave, or the step itself.
 * @param {any} from  @param {...string} capabilities  any one of these
 */
export function isCovered(from, ...capabilities) {
  const step = stepIn(from);
  if (!step || step.state === "fresh" || !step.covered?.length) return false;
  return !capabilities.length || capabilities.some((c) => step.covered.includes(c));
}

/** The step an error carries when the step is what refused; null for any other error. @param {any} e @returns {SecondStep | null} */
export const stepNeeded = (e) => (e?.code === NEEDED ? stepOf(e) ?? { state: "stale", covered: [] } : null);

/** A kept-shut answer as an error string, for a list that holds one reason per read (readState.js keptWords). @param {any} from */
export const keptError = (from) => `${NEEDED}:${stepIn(from)?.state ?? "stale"}`;

/** What to say beside an act: the locked words where the step refused it, else the screen's own. @param {any} e @param {string} said */
export const actWords = (e, said) => (e?.code === NEEDED ? stepOf(e)?.state === "code" ? CODE_CANT : LOCKED_ACT : said);

/** One role of the caller's own, as GET /api/second-step/key says it. @typedef {{ role: string, schoolId: string | null, school: string | null, confirmer: string | null, confirmed: boolean }} StepRole */

/** Whose call it is, in words, by the server's word for it (db/212): somebody's role, never a name. @type {Record<string, string>} */
const CONFIRMER = { principal: "your principal", superadmin: "SCRBRD's owner", dso: "another safeguarding officer",
  union: "the union's safeguarding officer", federation: "the federation's safeguarding officer" };
/** Null where nobody could confirm it today. @param {string | null | undefined} c */
export const confirmerWord = (c) => (c && CONFIRMER[c]) || null;

/**
 * Who confirms a phone, in the words of "Waiting for … to confirm your phone.":
 * of the roles that hold what was covered, those not confirmed; else every role.
 * @param {string[]} covered  @param {StepRole[]} roles
 */
export function confirmerWords(covered, roles) {
  const officer = covered.some((c) => c.startsWith("safeguarding."));
  const held = covered.length ? roles.filter((r) => (r.role === "dso") === officer) : roles;
  const some = held.length ? held : roles, waits = some.filter((r) => !r.confirmed);
  const words = [...new Set((waits.length ? waits : some).map((r) => confirmerWord(r.confirmer)).filter(Boolean))];
  return words.length ? words.join(" and ") : undefined;
}

/** The words for a thing kept shut, by state. @param {SecondStep} step @param {StepRole[]} [roles] */
export const coveredWords = (step, roles = []) => coveredSentence(step.state, confirmerWords(step.covered, roles));

/** What an officer reads wherever something is locked, whether or not any wait: how many is behind the lock too. */
export const NOTICES_MAY = "Safeguarding notices may be waiting.";

/**
 * What happened to the step, for whoever draws it: `ready` (the phone can be
 * asked), `passed`, `locked` (by the person), `away` (the page was hidden five
 * minutes), `ended` (the fifteen minutes ran out), `refused` (an act was).
 * @typedef {"ready" | "passed" | "locked" | "away" | "ended" | "refused"} StepNews
 */
/** @type {Set<(news: StepNews) => void>} */
const hearing = new Set();
/** @param {(news: StepNews) => void} fn @returns {() => void} */
export function onStep(fn) { hearing.add(fn); return () => { hearing.delete(fn); }; }
const tell = (/** @type {StepNews} */ news) => { for (const fn of [...hearing]) fn(news); };

/** Has this sign-in passed the step at all: something private may be open on the page. */
let opened = false;
/** When this session's step runs out, in ms; 0 while it is not passed. In this page's memory alone. */
let until = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;
export const passedUntil = () => until;
/** Passed, and until when (the server's own time). @param {string} iso */
export function stepPassed(iso) {
  clearTimeout(timer);
  opened = true;
  until = Date.parse(iso) || 0;
  timer = setTimeout(() => stepShut("ended"), Math.max(0, until - Date.now()));
  tell("passed");
}
/** No longer passed. @param {"locked" | "away" | "ended"} why */
export function stepShut(why) { clearTimeout(timer); until = 0; tell(why); }
/** Another sign-in, or none: what one session passed is never another's. */
export function stepForget() { opened = false; if (until) stepShut("ended"); }
/** The sign-in ran out over a page that may hold what the step opened: it is locked, and the next sign-in starts the step again. */
export function stepSignedOut() { if (opened) { opened = false; stepShut("away"); } }
/** An act the step refused (lib/api.js): the screen's own words stand, and the ask is offered beside them. A printed code still opens what it opened. @param {SecondStep | null} [step] */
export function stepRefusedAct(step) { ofCode = step?.state === "code"; if (until && !ofCode) stepShut("ended"); tell("refused"); }

/** "about 12 minutes left", never a clock. @param {number} at @param {number} [now] */
export function leftWords(at, now = Date.now()) {
  const m = Math.round((at - now) / 60000);
  return m < 1 ? "less than a minute left" : `about ${m} minute${m === 1 ? "" : "s"} left`;
}

/**
 * THE ONE PLACE the ask comes from. views/stepHost.jsx fills it with a function
 * that resolves true once the step is passed, and rejects with words a person
 * can read. Until it does (no address on the server), the words show and no button.
 * @type {null | (() => Promise<boolean>)}
 */
let ask = null;
/** @param {null | (() => Promise<boolean>)} fn */
export function setAsk(fn) { ask = fn; if (fn) tell("ready"); }
export const getAsk = () => ask;

/** Settings opens on "Your phone" the next time it is opened: what the notice on Home asks for. */
let phoneNext = false;
export const openPhoneNext = () => { phoneNext = true; };
export const phoneIsNext = () => phoneNext;
export const phoneOpened = () => { phoneNext = false; };

/**
 * Whose session this is, for the words: lib/session.js fills it, so this
 * module (which the public pages load) needs nothing of it. `asked`: she holds
 * a role the step is for.
 * @type {() => { assignments: { role: string }[], officer: boolean, asked?: boolean }}
 */
let who = () => ({ assignments: [], officer: false, asked: false });
/** @param {typeof who} fn */
export function setWho(fn) { who = fn; }
export const whoIsAsked = () => who();
