/**
 * One match's log, folded — for a family card that needs one child's line
 * or the board (step 4 P1, P2, S1, S2).
 *
 * The same read and the same fold the Match Centre uses (`GET
 * /api/matches/:id/events` → deriveMatch(), MatchView.jsx), so a parent's
 * "17 off 12, run out" and the scorecard cannot disagree. §5 G7: one fetch
 * per played match, kept for the life of the page — a finished match's log
 * does not change under a family reading it — and refetched on the Match
 * Centre's own cadence while the match is live.
 */
import { useEffect, useState } from "react";
import { deriveMatch, fromRow } from "@scrbrd/scoring";
import { api, getToken, signedIn } from "../../lib/api.js";
import { liveRefreshMs } from "../matchcentre/live.js";
import { correctedInnings, correctionsOf } from "../../lib/corrections.js";
import { cardOf } from "../../lib/matchCards.js";

/** matchId → { innings, result } for a match already finished. Signed-out has none. */
const done = new Map();
/** The bearer the cache was filled under. */
let doneFor = /** @type {string | null} */ (null);

/**
 * The cache, for this session only. Signing out does not reload the page, so
 * a module-level cache would outlive it: the next person on a shared tablet
 * would be served the last person's children's lines. Keyed to the bearer, as
 * the notices are (lib/notifications.js sessionKey), so a sign-out, an expired
 * session or a different person signing in all start from nothing.
 */
export function foldCache() {
  const who = signedIn() ? getToken() : null;
  if (who !== doneFor) { done.clear(); doneFor = who; }
  return done;
}

/** Forget the cache (tests). */
export function forgetFolds() { done.clear(); doneFor = null; }

/**
 * Read and fold one match for the session that asked. The answer belongs to
 * the bearer the request went out under: if the session changed while it was
 * on its way (a sign-out, an expiry, someone else signing in), it is dropped,
 * neither cached nor returned, so it cannot land in the next person's cache or
 * on their screen. Resolves null when dropped; an error from a session that
 * has gone is dropped the same way.
 * @param {string} id @param {string | undefined} status
 * @param {(path: string) => Promise<any>} [read]
 */
export async function loadFold(id, status, read = api) {
  const who = getToken();
  let body;
  try {
    body = await read(`/api/matches/${id}/events`);
  } catch (e) {
    if (getToken() !== who) return null;
    throw e;
  }
  if (getToken() !== who) return null;
  const rows = body?.events || [];
  const events = rows.map(fromRow);
  const m = deriveMatch(events, body?.fold ?? {});
  const innings = (m.innings ?? []).filter(Boolean);
  // Redesign slice 18 (experience C14): when a correction last moved each innings, read off the log as the
  // Match Centre reads it (lib/corrections.js), so his line from that innings says "corrected", once.
  const recovered = new Map(rows.filter((/** @type {any} */ r) => r?.recovered).map((/** @type {any} */ r) => [r.seq, Date.parse(r.server_ts)]));
  const byInnings = correctedInnings(events, correctionsOf(events, recovered), m.innings ?? []);
  const out = { innings, result: m.result ?? null, movedAt: innings.map((inn) => byInnings.get(inn) ?? null) };
  if (status === "complete") foldCache().set(id, out);
  return out;
}

/**
 * @param {{ id: string, status: string } | null} match
 * @returns {{ loading: boolean, error: string | null, innings: any[], result: any, movedAt?: (number | null)[] }}
 */
export function useFold(match) {
  const id = match?.id ?? null;
  const live = match?.status === "live";
  // The session this render belongs to: a different one refetches, and the
  // old request's answer is dropped (loadFold) and never set here (cancelled).
  const who = signedIn() ? getToken() : null;
  const [tick, setTick] = useState(0);
  const [state, setState] = useState(() => (id && foldCache().has(id) ? { loading: false, error: null, ...foldCache().get(id) }
    : { loading: !!id && signedIn(), error: null, innings: [], result: null }));

  useEffect(() => {
    if (!live || !signedIn()) return undefined;
    const t = setInterval(() => { if (!document.hidden) setTick((x) => x + 1); }, liveRefreshMs());
    return () => clearInterval(t);
  }, [live]);

  useEffect(() => {
    if (!id || !signedIn()) { setState({ loading: false, error: null, innings: [], result: null }); return undefined; }
    if (!live && foldCache().has(id)) { setState({ loading: false, error: null, ...foldCache().get(id) }); return undefined; }
    let cancelled = false;
    (async () => {
      try {
        const out = await loadFold(id, match?.status);
        if (!cancelled && out) setState({ loading: false, error: null, ...out });
      } catch (e) {
        if (!cancelled) setState({ loading: false, error: e.code || "unreachable", innings: [], result: null });
      }
    })();
    return () => { cancelled = true; };
    // A status change (live → complete) refetches, and is cached once complete.
  }, [id, live, tick, match?.status, who]);

  return state;
}

/** A list's row asks for its match once it is this near the screen, so it is there by the time it is scrolled to: the page's
 * own scroll on a phone (rootMargin), and the panel's on a wide screen (scrollMargin). */
const NEAR = "400px 0px";

/**
 * A finished match's row: both totals, the result and his line, from the
 * match's card (GET /api/match-cards: the same log under the same row
 * security, folded by the server, and no ball sent), asked when the row comes
 * near the screen. A season's list read every match's whole log as it opened,
 * and the match she tapped waited behind them all. Kept for the session beside
 * the folds, under a name of its own: a card has no ball in it, so it never
 * stands in for a fold.
 * @param {string} id
 * @returns {{ fold: { innings: any[], result: any, movedAt?: (number | null)[] }, near: (el: HTMLElement | null) => void }}
 */
export function useRowFold(id) {
  const key = `row:${id}`, who = signedIn() ? getToken() : null;
  const [el, near] = useState(/** @type {HTMLElement | null} */ (null));
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  const [got, setGot] = useState(/** @type {{ key: string, who: string | null, fold: any } | null} */ (null));
  const held = foldCache().get(key) ?? (got?.key === key && got.who === who ? got.fold : null);
  useEffect(() => {
    if (!el || seen) return undefined;
    const io = new IntersectionObserver((all) => { if (all.some((e) => e.isIntersecting)) setSeen(true); }, /** @type {any} */ ({ rootMargin: NEAR, scrollMargin: NEAR }));
    io.observe(el);
    return () => io.disconnect();
  }, [el, seen]);
  useEffect(() => {
    if (!seen || !who || foldCache().has(key)) return undefined;
    let off = false;
    cardOf(id, { lines: true }).then((c) => {
      // The answer is the session's that asked (loadFold's rule): another's is neither kept nor drawn.
      if (getToken() !== who || !c?.lines) return;
      const all = c.lines.innings ?? [], times = c.lines.movedAt ?? [], at = all.flatMap((inn, i) => (inn ? [i] : []));
      const fold = { innings: at.map((i) => all[i]), result: c.lines.result ?? null, movedAt: at.map((i) => times[i] ?? null) };
      foldCache().set(key, fold);
      if (!off) setGot({ key, who, fold });
    }, () => {});
    return () => { off = true; };
  }, [id, key, seen, who]);
  return { fold: held ?? NOTHING, near };
}
const NOTHING = Object.freeze({ innings: [], result: null });
