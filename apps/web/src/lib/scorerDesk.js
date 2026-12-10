/**
 * THE SCORER'S DESK (Stitch slice 27, STITCH_FULL_MAP §4, map row 3): the
 * Matches list as a scorer sees it. It builds on slice 25's inspector
 * (lib/matchInspector.js): this file decides the desk's filters, and what the
 * desk's three blocks say; views/matchcentre/inspector/ draws them, one file a
 * block (PhoneBlock, OfficialsBlock, ProvisionalBlock).
 *
 * A READ-ONLY VIEW OF THE PAD'S STATE. Nothing here writes, sends, claims or
 * clears. Which phone holds the scoring is the server's word (the match_duties
 * `scoring` row's `held`, worked out against the caller's own token); what is
 * still to send is this phone's own outbox (lib/deviceMatches.js, the count
 * the scorer's home already shows). The pad, the sync engine and the scoring
 * events are untouched: the pad is where a claim, a take-over and sending
 * happen, and "Resume scoring" (lib/matchInspector.js inspectorAction) opens it.
 *
 * Who sees what is decided by capability, never by a role name:
 *   the desk's filters   a scorer's bundle (lib/scorerLanding.js: may start
 *                        scoring, picks no side, reads no roster), and the
 *                        fixtures read; everyone else keeps All, Live,
 *                        Upcoming, Complete
 *   the phone block      a reader who may score THIS fixture
 *                        (lib/enterScoring.js mayEnterScoring, the list row's
 *                        own check), while the fixture is live: before the
 *                        toss no phone holds it, and the pad's set-up says so
 *   the officials block  a scorer's bundle (a coach and the office read the
 *                        duty roster, which names the same officials)
 *   the provisional one  anyone who reads the fixture, while its log decides
 *                        it and the coach has not yet confirmed it
 */
import { SCORE_CAPABILITY, scorerLanding } from "./scorerLanding.js";

/** The desk's filters, in the order a scorer's day asks them (map row 3: "the right order"). */
export const DESK_FILTERS = Object.freeze([
  { key: "all", label: "All" },
  { key: "assigned", label: "Assigned" },
  { key: "live", label: "Live" },
  { key: "setup", label: "Set-up" },
  { key: "verify", label: "To verify" },
]);

/** Everyone else's, as the list has always had them. */
export const LIST_FILTERS = Object.freeze([
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "upcoming", label: "Upcoming" },
  { key: "complete", label: "Complete" },
]);

/** Does this reader get the scorer's desk: a scorer's bundle, and the fixtures read. @param {(cap: string) => boolean} holds */
export const isDeskReader = (holds) => scorerLanding(holds) && holds("fixture.read");

/** The filters this reader is drawn. @param {(cap: string) => boolean} holds */
export const filtersFor = (holds) => (isDeskReader(holds) ? DESK_FILTERS : LIST_FILTERS);

/**
 * Is fixture `m` in filter `key`? Pure.
 *   assigned  he is appointed to score it (lib/scorerHome.js appointmentOf: the office's duty or an assignment
 *             narrowed to it), and it is not yet finished
 *   live      in play, and not yet decided on the pad
 *   setup     still to come, and he may score it (its set-up is the pad's, as it stands until DD-21)
 *   verify    decided on the pad, waiting for the coach to confirm it
 * The list's own keys (all, live, upcoming, complete) keep their meaning.
 * @param {string} key  @param {any} m
 * @param {{ appointed?: boolean, scores?: boolean, decided?: boolean }} o
 */
export function inFilter(key, m, { appointed = false, scores = false, decided = false } = {}) {
  switch (key) {
    case "all": return true;
    case "assigned": return appointed && m?.status !== "complete" && m?.status !== "abandoned" && !m?.calledOff;
    case "live": return m?.status === "live" && !decided;
    case "setup": return m?.status === "upcoming" && scores && !m?.calledOff;
    case "verify": return m?.status === "live" && decided;
    default: return m?.status === key;
  }
}

/** What each filter says when it holds nothing. @param {string} key */
export const emptyWords = (key) => ({
  assigned: "You are not appointed to score a fixture still to finish.",
  setup: "No fixture of yours is waiting to be set up.",
  verify: "Nothing is waiting for the coach to confirm.",
}[key] ?? null);

/**
 * Which phone holds the scoring, in the desk's words, from the scorer's home's
 * state for the fixture (lib/scorerHome.js fixtureState). Never a name: the
 * duty roster names the scorer, to staff.
 * @param {string} state
 * @returns {string | null}  null: nothing to say (complete, or decided: the provisional block says it)
 */
export function phoneWords(state) {
  return ({
    held_here: "Scoring on this phone",
    held_you: "Scoring on your other phone",
    held_other: "Scoring on another phone",
    handover: "A handover between phones is under way",
    lapsed: "No phone is scoring now. Open the pad to take over.",
    live: "Live. No phone has said it is scoring.",
    not_started: "Not started. Scoring starts on the pad, at the toss.",
  })[state] ?? null;
}

/**
 * What this phone still has to send for the fixture (lib/deviceMatches.js outboxCounts), or null when there is
 * nothing to say: this phone holds no log of it and nothing waits. Each outbox entry is one event of the log:
 * a ball, or one of the few things said between balls (a new bowler, the end of an innings).
 * @param {{ pending: number | null, onPhone: boolean }} o  `pending` null: the outbox could not be read
 * @returns {{ words: string, waiting: boolean } | null}
 */
export function sentWords({ pending, onPhone }) {
  if (pending == null) return onPhone ? { words: "Could not count what is still to send", waiting: true } : null;
  if (pending > 0) return { words: `${pending} waiting to send on this phone. They're safe here; the pad sends them.`, waiting: true };
  return onPhone ? { words: "All sent", waiting: false } : null;
}

/**
 * The provisional result's words (XP-1, redesign slice 4; DESIGN_DIRECTION Q2): the scorer whose part is done is
 * told so, as the pad and his home tell him; everyone else reads that it is provisional until the coach confirms.
 * @param {{ scores: boolean }} o
 * @returns {{ lead: string, note: string }}
 */
export function provisionalWords({ scores }) {
  return scores
    ? { lead: "Your part is done. The coach confirms the result.", note: "The score reads provisional until then." }
    : { lead: "Provisional until the coach confirms.", note: "The score may still be corrected before then." };
}

/** The officials' duties, in the order a scorecard names them. */
const OFFICIAL_DUTIES = Object.freeze([
  ["umpire", "Umpires"], ["third_umpire", "Third umpire"], ["referee", "Match referee"], ["scorer", "Scorers"],
]);

/**
 * The officials as labelled lines, from the officials read (match_official, already scoped in Postgres): each
 * duty with the names the read gives, a paused duty said so (never why: that is the office's record). A duty
 * nobody holds is left out, never printed as "—".
 * @param {any[]} rows  officials, adapted (lib/live.js asOfficial)  @param {string} matchId
 * @returns {[string, string][]}
 */
export function officialLines(rows, matchId) {
  const mine = (rows ?? []).filter((r) => r?.matchId == null || r.matchId === matchId);
  /** @type {[string, string][]} */
  const out = [];
  for (const [duty, label] of OFFICIAL_DUTIES) {
    const names = mine.filter((r) => r.duty === duty && r.name).map((r) => (r.suspended ? `${r.name} (paused)` : r.name));
    if (names.length) out.push([label, names.join(", ")]);
  }
  return out;
}

export { SCORE_CAPABILITY };
