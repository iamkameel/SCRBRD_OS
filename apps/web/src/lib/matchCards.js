/**
 * A LIST'S MATCH CARDS, IN ONE READ (demo, 4 Dec 2026).
 *
 * A screen that lists finished matches used to ask, for every row, the
 * match's result (GET /api/matches/:id/result) and, where it counted our
 * boys or said when a scorecard was corrected, the whole ball log (GET
 * /api/matches/:id/events) to fold in the browser. The director of sport's
 * Today opened with 208 requests that way. Now the rows ask
 * GET /api/match-cards (services/api/write/match-cards.mjs): the same result
 * route's answer for each match, and with `lines` the fold's totals and
 * scorecard lines from the same log, folded by the same function, under the
 * reader's own row security. Nothing new is read.
 *
 * ONE REQUEST FOR THE SCREEN. Every card asked for in the same moment (the
 * parts of a screen mounting together: This week, Last match, Recent
 * matches) goes together: results in one request, at most MAX_IDS a request;
 * those with a scorecard in parts, in the order asked. A match asked for twice
 * is asked once. An answer is kept, per match, for as long as the
 * screen's other shared reads are (lib/api.js readShared: while the screen is
 * still opening, and forgotten on a write, a new page, a role switch, or
 * another sign-in), so a part mounting a moment later is answered from it. A
 * failed read is never kept. `fresh` (a Retry) takes no kept answer.
 *
 * What a card holds, per match:
 *   result  GET /api/matches/:id/result's answer, or null where that route
 *           would have refused (the card then says the result could not be read)
 *   lines   { innings, result, correctedAt, movedAt }: deriveMatch()'s result and innings, each with its
 *           plain fields and its batting and bowling lines, and the time a
 *           correction last moved the log, and each innings of it; null where the log could not be read.
 *           For a FINISHED match's card: the live match keeps its own read of
 *           its log (DashboardView useLiveScore, lib/liveFolds.js), whose
 *           in-play sentence reads the ball-by-ball this leaves out
 */
import { useEffect, useState } from "react";
import { api, getToken, onForgetReads, onTheWay, signedIn, stillOpening } from "./api.js";

/** The server's own ceiling (match-cards.mjs MAX_CARDS). */
export const MAX_IDS = 40;
/** Cards with a scorecard cost the server a whole log each, so they are asked in parts, one part after another: the
 * screen's first three (a side's card), then six at a time. The first is drawn while the rest are read. */
export const FIRST_PART = 3, NEXT_PART = 6;

/** @typedef {{result: any, lines: {innings: any[], result?: any, correctedAt: number | null, movedAt?: (number | null)[]} | null}} Card */
/** @typedef {{at: number | null, lines: boolean, promise: Promise<Card>}} Kept */

/** Each asker its own copy, as lib/api.js readShared gives: a screen that changes a card changes nobody else's. @param {Card} c */
const copy = (c) => (typeof structuredClone === "function" ? structuredClone(c) : JSON.parse(JSON.stringify(c)));

/** @type {Map<string, {lines: boolean, token: string | null, resolve: (c: Card) => void, reject: (e: unknown) => void}[]>} the moment's asks, by match, each with the sign-in it was asked under */
let waiting = new Map();
let flushing = false;

/** @type {Map<string, Kept>} keyed by bearer and match */
const kept = new Map();
onForgetReads(() => kept.clear());

/** Send the moment's asks: one request per MAX_IDS matches, lines where any ask wanted them. */
function flush() {
  flushing = false;
  const all = waiting;
  waiting = new Map();
  // An ask queued under another sign-in than the one now is never sent under this one (review N2): it is told it
  // was not read, and its screen (the last person's) is gone or going.
  const now = getToken() ?? null;
  /** @type {typeof all} */
  const asks = new Map();
  for (const [id, list] of all) {
    const mine = list.filter((a) => a.token === now);
    for (const a of list) if (a.token !== now) a.reject(new Error("signed_in_again"));
    if (mine.length) asks.set(id, mine);
  }
  const ids = [...asks.keys()];
  const withLines = ids.filter((id) => asks.get(id)?.some((a) => a.lines));
  const without = ids.filter((id) => !withLines.includes(id));
  /** One request, its askers answered. @param {string[]} part @param {boolean} lines */
  const ask = (part, lines) => {
      // Signed out, or somebody else signed in, since the part before it: never asked as them (review N2).
      if ((getToken() ?? null) !== now) { for (const id of part) for (const a of asks.get(id) ?? []) a.reject(new Error("signed_in_again")); return Promise.resolve(); }
      return onTheWay(api(`/api/match-cards?ids=${part.join(",")}${lines ? "&lines=1" : ""}`)).then((b) => {
        /** @type {Map<string, any>} */
        const by = new Map((b?.cards ?? []).map((/** @type {any} */ c) => [String(c.matchId).toLowerCase(), c]));
        for (const id of part) {
          const c = by.get(id);
          const card = { result: c?.result ?? null, lines: lines ? (c?.lines ?? null) : null };
          for (const a of asks.get(id) ?? []) a.resolve(card);
        }
      }, (e) => { for (const id of part) for (const a of asks.get(id) ?? []) a.reject(e); });
  };
  for (let i = 0; i < without.length; i += MAX_IDS) void ask(without.slice(i, i + MAX_IDS), false);
  void (async () => {
    for (let i = 0, n = FIRST_PART; i < withLines.length; i += n, n = NEXT_PART) await ask(withLines.slice(i, i + n), true);
  })();
}

/**
 * One match's card, asked with the screen's other cards.
 * @param {string} id  @param {{lines?: boolean, fresh?: boolean}} [o]
 * @returns {Promise<Card>}
 */
export function cardOf(id, { lines = false, fresh = false } = {}) {
  const match = String(id).toLowerCase();
  const key = `${getToken() ?? ""}\n${match}`;
  const hit = kept.get(key);
  // A kept card with lines answers an ask without; one without does not answer an ask with.
  if (hit && (hit.lines || !lines) && (hit.at == null || (!fresh && stillOpening(hit.at)))) return hit.promise.then(copy);
  /** @type {Kept} */
  const entry = { at: null, lines, promise: /** @type {Promise<Card>} */ (/** @type {unknown} */ (null)) };
  entry.promise = new Promise((resolve, reject) => {
    const list = waiting.get(match) ?? [];
    list.push({ lines, token: getToken() ?? null, resolve, reject });
    waiting.set(match, list);
    if (!flushing) { flushing = true; setTimeout(flush, 0); }
  }).then((c) => { if (kept.get(key) === entry) entry.at = Date.now(); return /** @type {Card} */ (c); },
    (e) => { if (kept.get(key) === entry) kept.delete(key); throw e; });
  kept.set(key, entry);
  return entry.promise.then(copy);
}

/** Nothing yet: one object, so a screen's memo over it does not run on every render. */
const NONE = Object.freeze(/** @type {Record<string, Card | null>} */ ({}));

/**
 * The cards of the matches a list shows, by id: absent while asking, null for
 * a match whose read failed. Signed in only: the demo has no server to ask.
 * @param {string[]} ids  @param {{lines?: boolean, nonce?: number}} [o]  `nonce`: a Retry, read again
 * @returns {Record<string, Card | null>}
 */
export function useMatchCards(ids, { lines = false, nonce = 0 } = {}) {
  const key = signedIn() ? ids.filter(Boolean).join(",") : "";
  const [got, setGot] = useState(/** @type {{key: string, cards: Record<string, Card | null>}} */ ({ key: "", cards: {} }));
  useEffect(() => {
    if (!key) return undefined;
    let off = false;
    Promise.all(key.split(",").map((id) => cardOf(id, { lines, fresh: nonce > 0 })
      .then((c) => /** @type {[string, Card | null]} */ ([id, c]), () => /** @type {[string, Card | null]} */ ([id, null]))))
      .then((pairs) => { if (!off) setGot({ key, cards: Object.fromEntries(pairs) }); });
    return () => { off = true; };
  }, [key, lines, nonce]);
  // Only the answer for the ids asked now: a list that changed is never drawn from the last list's cards.
  return got.key === key ? got.cards : NONE;
}
