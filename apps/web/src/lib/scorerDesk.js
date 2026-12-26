/**
 * THE SCORER'S DESK (Stitch slice 27, STITCH_FULL_MAP §4, map row 3): the
 * Matches list as a scorer sees it. It builds on slice 25's inspector
 * (lib/matchInspector.js): this file decides the desk's filters, and what the
 * desk's three blocks say; views/matchcentre/inspector/ draws them, one file a
 * block (PhoneBlock, ProvisionalBlock; the officials are the Match details tab's rows, officialLines below).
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
 *   the officials block  a scorer's bundle, while the Officials module is on
 *                        (a coach and the office read the duty roster). The
 *                        umpires, third umpire and referee only: never the
 *                        scorer, who may be a pupil (family/matches.jsx and the
 *                        match_duties read's SCORER_NAME keep his name back too)
 *   the provisional one  anyone who reads the fixture, while its log decides
 *                        it and the coach has not yet confirmed it
 */
import { kindOf } from "./matchDay.js";
import { SCORE_CAPABILITY, scorerLanding } from "./scorerLanding.js";
import { pendingWords } from "./scorerHome.js";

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
  { key: "complete", label: "Completed" },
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
 *   verify    decided on the pad, waiting for the coach to confirm it, and his: appointed, or his to score
 * Live, upcoming and completed are by the day (lib/matchDay.js), as the list's own keys are.
 * @param {string} key  @param {any} m
 * @param {{ appointed?: boolean, scores?: boolean, decided?: boolean, now?: number }} o
 */
export function inFilter(key, m, { appointed = false, scores = false, decided = false, now = Date.now() } = {}) {
  const kind = kindOf(m, now);
  switch (key) {
    case "all": return true;
    case "assigned": return appointed && kind !== "completed";
    case "live": return kind === "live" && !decided;
    case "setup": return m?.status === "upcoming" && kind === "upcoming" && scores;
    case "verify": return m?.status === "live" && decided && (appointed || scores);
    case "upcoming": return m?.status === "upcoming" && kind === "upcoming";
    case "complete": return kind === "completed";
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
 * What this phone still has to send for the fixture, and what it holds back (lib/deviceMatches.js outboxCounts:
 * `pending`, events not yet sent; `held`, events SCRBRD refused or that conflict with another phone's log, waiting
 * on a person). Null when there is nothing to say: this phone holds no log of it and nothing waits.
 *   - Never "All sent" while anything is held, or while the outbox could not be read.
 *   - What waits is said in the scorer's home's own words (lib/scorerHome.js pendingWords): that
 *     they go by themselves, what stopped them, or "No signal" offline; `send` is its third argument). Only the phone that holds the scoring sends, so while another phone holds it
 *     the words say so, and never that the pad sends them.
 * @param {{ pending: number | null, held?: number | null, onPhone: boolean, online?: boolean, elsewhere?: boolean, send?: {alone?: boolean, why?: string|null} }} o
 * @returns {{ words: string, waiting: boolean } | null}
 */
export function sentWords({ pending, held = 0, onPhone, online = true, elsewhere = false, send = undefined }) {
  if (pending == null) return onPhone ? { words: "Could not count what is still to send", waiting: true } : null;
  const h = held ?? 0;
  const parts = [];
  if (pending > 0) {
    parts.push(elsewhere
      ? `${pending} not sent from this phone. Another phone holds the scoring now, and only it sends: open the pad to hand over or take over.`
      : pendingWords(pending, online, send));
  }
  if (h > 0) parts.push(`${h} held for you to check. SCRBRD did not take ${h === 1 ? "it" : "them"}: open the pad to correct or discard each one.`);
  if (parts.length) return { words: parts.join(" "), waiting: true };
  return onPhone ? { words: "All sent", waiting: false } : null;
}

/**
 * The provisional result's words (XP-1, redesign slice 4; DESIGN_DIRECTION Q2). The scorer whose part is done is
 * told so, as the pad and his home tell him; the person who confirms it (the home side's coach or director,
 * lib/session.js couldConfirmResult) is told it waits on him; everyone else reads that it is provisional until
 * the coach confirms. The umpire, who has nothing here to tap, is told whose two steps it waits on
 * (OFFICIAL_RESULT: the coach, then the director).
 * @param {{ scores: boolean, confirms?: boolean, officiates?: boolean }} o
 * @returns {{ lead: string, note: string }}
 */
export function provisionalWords({ scores, confirms = false, officiates = false }) {
  if (confirms) return { lead: "Provisional until you confirm the result.", note: "Open the match to confirm it." };
  if (officiates && !scores) return { lead: "Provisional until the coach confirms.",
    note: "There is nothing for you to confirm: the home side's coach confirms the result, and then the director of sport." };
  return scores
    ? { lead: "Your part is done. The coach confirms the result.", note: "The score reads provisional until then." }
    : { lead: "Provisional until the coach confirms.", note: "The score may still be corrected before then." };
}

/**
 * The officials' duties, in the order a scorecard names them. Never the scorer: a scorer may be a pupil, and his
 * name is kept back wherever a reader beyond his own side might read it (family/matches.jsx, SCORER_NAME).
 */
export const OFFICIAL_DUTIES = Object.freeze([
  ["umpire", "Umpires"], ["third_umpire", "Third umpire"], ["referee", "Match referee"],
]);

/**
 * The officials as labelled lines, from the officials read (match_official, already scoped in Postgres): each
 * duty of OFFICIAL_DUTIES with the names the read gives (any other row, the scorer's above all, is never drawn), a paused duty said so (never why: that is the office's record). A duty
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
