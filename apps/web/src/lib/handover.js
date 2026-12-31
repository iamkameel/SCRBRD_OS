/**
 * SCRBRD — the client side of the scoring-session handover.
 *
 * The protocol itself (arm → code → claim → verify → transfer) is specified
 * in docs/SCORING_HANDOVER_SPEC.md and implemented in
 * services/api/handover/scoring-session.mjs / db/02_schema_scoring.sql. Until
 * SCRBRD-056 this had a full backend, a passing API walk, and no screen —
 * this file and scorer/sheets.jsx's HandoverSheet are that screen. Nothing
 * here computes anything; it is four thin POSTs plus one read of the current
 * session state, all through the same `api()` every other call in this app
 * uses, so RLS and auth apply exactly as they do everywhere else.
 *
 * WHAT THIS DOES NOT DO
 * ──────────────────────
 * It does not pre-fill the verification figures. Step 3 of the protocol is
 * an INDEPENDENT check — the incoming scorer reads the physical scoreboard
 * and types what they see, and the server compares that against its own
 * replay. A UI that suggested the expected numbers would turn the one check
 * that catches a real divergence into a confirm-the-computer's-guess button.
 *
 * A GAP THAT WAS OPEN, AND WHY THE PRE-CHECK STAYS (SCRBRD-059)
 * ──────────────────────────────────────────────────────────────
 * scoring_claim() (the plain, non-handover claim the pad makes when it first
 * opens) used to refuse only an ACTIVE session with someone else's live
 * lease, so a second device that simply opened the scoring screen while a
 * handover was armed took the token outright, bypassing the code and the
 * verification handshake. db/28 closed that in the database: a plain claim
 * is now refused as `handover_pending` (from anyone but the device and user
 * that armed it — see cancelHandover below) or `verifying` (from anyone),
 * the same reasons sync.js's pre-check returns, so the scorer lands on the
 * same "take over" screen whichever of the two answers first.
 * `sessionState()` below is still called before sync.js's initial claim: it
 * no longer carries the guarantee, it just saves a refused round trip.
 */
import { api, PAD_TIMEOUT_MS } from "./api.js";

/**
 * Is a handover already in progress on this match? Read through
 * `match_duties`, which already exposes `scoring_session.state` under
 * `fixture.read` (db/02's `session_read` policy) — broadly enough that any
 * scorer opening the match may see it, and without a second read resource
 * for one field. Never throws: a read that fails here should not block the
 * ordinary claim path that runs right after it.
 */
export async function sessionState(matchId) {
  try {
    const { rows } = await api(`/api/read/match_duties?matchId=${encodeURIComponent(matchId)}`, { timeoutMs: PAD_TIMEOUT_MS });
    const row = (rows || []).find((r) => r.duty === "scoring");
    return row?.state || "idle";
  } catch {
    return null; // unknown — let the caller proceed as it would have anyway
  }
}

/** Step 1 — outgoing device offers the token. Returns the six-digit code. */
export const armHandover = (matchId, { device, pending = 0, ballInFlight = false, to = null }) =>
  api(`/api/matches/${matchId}/session/handover/arm`, {
    method: "POST", body: { device, pending, ballInFlight, to },
  });

/**
 * The outgoing device changing its mind, or recovering from an accidental
 * arm. There is no dedicated cancel route — `scoring_claim` on the SAME
 * device it was armed from bumps the epoch, clears the pending handover
 * fields, and hands the (fresh) token straight back to the caller, which is
 * exactly a cancel. Named for what it does, not for the route it happens to
 * share. db/28 keeps this one plain claim open while a handover is armed —
 * only for the arming device AND user — and refuses it once the incoming
 * scorer has entered the code (`verifying`).
 */
export const cancelHandover = (matchId, { device }) =>
  api(`/api/matches/${matchId}/session/claim`, { method: "POST", body: { device } });

/**
 * The words for a refusal the token functions name. The database decides;
 * this only says it in a sentence a scorer at the boundary can act on. A
 * reason not listed is shown as itself rather than swallowed.
 *
 * `match_complete` (db/33, SCRBRD-034): the fixture's result is declared and
 * scoring has closed — for everyone, whatever they hold. The claim, both
 * handover steps and the lease all refuse it; a ball sent after it goes to
 * quarantine. The remedy is not to retry: a correction to a finished match
 * is an amendment request, which stays open.
 */
export const REFUSAL_WORDS = {
  match_complete: "This match is complete — scoring has closed. A correction now goes through an amendment request.",
  // db/132: a match called off is not scored either.
  match_abandoned: "This match was called off — scoring has closed.",
  // db/133 (Kameel, 4 Nov 2026): called off before play, to be replayed. It
  // is scored once the office gives it a new date.
  match_postponed: "This match is postponed. It can be scored once the school gives it a new date.",
  // db/253 (Kameel, 30 Dec 2026): where the time is known the pad says it (padOpens.js opensWords).
  pad_not_open: "The pad opens 30 minutes before the match.",
  lease_active: "Someone else is scoring this match on another device right now.",
  handover_pending: "A handover is waiting — enter the code from the outgoing scorer.",
  verifying: "A handover is being confirmed on another device.",
  no_capability: "You are not appointed to score this match.",
  // SCRBRD-114: this device folded the log under other playing conditions
  // than the match's; its figures prove nothing until it reads them again.
  conditions_changed: "This match's playing conditions changed since the pad opened it. Reopen the match to read them, then check the scoreboard again.",
  not_pending: "There is no handover waiting on this match.",
  not_token_holder: "This device does not hold the scoring token.",
  unreachable: "Could not reach the server.",
  // A page reopened at the ground sends its balls by the pad's own key, and has nobody signed in.
  signed_out: "Sign in first. This page has been reopened since you signed in: your balls are still sent, but a handover needs you signed in.",
  // db/126 (Kameel, 30 Oct 2026): another phone held this match and its lease
  // lapsed. Taking it is a confirmed take-over, never a plain claim.
  held_elsewhere: "Another phone was scoring this match. Taking it over is a choice you confirm, shown the server's last ball.",
  epoch_moved: "Somebody else took this match while you were deciding. Nothing was taken.",
};
export const refusalWords = (reason) => REFUSAL_WORDS[reason] ?? `Could not complete this (${reason}).`;

/** Why a handover's call threw: nobody signed in on this page, or no answer. @param {any} e */
export const threwBecause = (e) => (e?.status === 401 || e?.message === "session_expired" ? "signed_out" : "unreachable");

/** Step 2 — incoming device claims the pending handover with its code. */
export const claimHandover = (matchId, { device, code }) =>
  api(`/api/matches/${matchId}/session/handover/claim`, {
    method: "POST", body: { device, code },
  });

/**
 * Step 3 — incoming device states what it reads off the physical
 * scoreboard. `balls` is the total legal deliveries bowled this innings
 * (overs × 6 + balls in the current over), not an "14.2" string — the server
 * counts the same way (`ball_event_live`, legal deliveries only).
 */
export const verifyTakeover = (matchId, { device, runs, wickets, balls, conditionsHash }) =>
  api(`/api/matches/${matchId}/session/handover/verify`, {
    // The playing conditions this device folded the log under (SCRBRD-114):
    // the server asks them first. Sent only when the device read them.
    method: "POST", body: { device, runs, wickets, balls, ...(conditionsHash !== undefined ? { conditionsHash } : {}) },
  });
