/**
 * SCRBRD — the match cards of a list, in one read (demo, 4 Dec 2026).
 *
 *   GET /api/match-cards?ids=<id>,<id>,…[&lines=1]
 *
 * WHY. A home that lists matches (Today's "This week", Recent matches, Last
 * match, the scorer's home) asked two routes for EVERY row: the match's
 * result (GET /api/matches/:id/result) and its whole ball log (GET
 * /api/matches/:id/events), to fold the log in the browser for a card that
 * draws two totals and, for a coach, his boys' leading lines. The director
 * of sport's Today made 208 requests on opening; on a small server they
 * queued, and the page took 33 seconds to settle.
 *
 * WHAT. For each match asked, the answer of GET /api/matches/:id/result (the
 * same function, resultBody(), so a card and the Match Centre cannot say two
 * results), and with `lines=1` what the card reads from the fold of the log:
 * each innings' totals and its batting and bowling lines (the scorecard's
 * figures, no ball), and when the log was last corrected. The fold is the
 * one every reader of the log runs (@scrbrd/scoring deriveMatch), over the
 * same rows the events route returns (EVENT_COLUMNS_SEEN) and the same fold
 * context (matchFoldContext): the figures are the Match Centre's.
 *
 * WHO. Nothing is widened. Every query runs as the caller (runAsPrincipal),
 * so `match`, match_result() and ball_event answer under his own row
 * security, exactly as the two routes did; a payload's names are masked by
 * ball_event_payload_seen() as they were. A match he may not read is `null`
 * in the answer, as its own route answered 403 and the card said the read
 * failed. Less leaves than before: no ball, no squad, no device.
 *
 * At most MAX_CARDS ids a request; each is a UUID or the request is refused.
 * WORKERS matches at once, each in its own transaction as the caller, with a
 * savepoint around each read, so one match that cannot be read leaves the rest.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { deriveMatch, fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS_SEEN, matchFoldContext } from "./events-api.mjs";
import { resultBody } from "./results-api.mjs";
import { safeErr } from "../log-safe.mjs";
/** @import { RouteDeps, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The most matches one request may ask for. A list asks in parts above it. */
export const MAX_CARDS = 40;

/** A plain value, kept; anything else (an array, an object) is the fold's working and is left out. @param {unknown} v */
const plain = (v) => v === null || ["string", "number", "boolean"].includes(typeof v);
/** @param {Record<string, any>} o */
const plainOf = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => plain(v)));

/**
 * One innings of deriveMatch(), as a FINISHED match's card reads it (the
 * live match keeps its own read of the log: its in-play sentence reads the
 * ball-by-ball, which is not here): its plain fields (the
 * sides batting and bowling, runs, wickets, balls, overs, target, complete,
 * its end, the super over it belongs to), where play stopped, and the
 * scorecard's lines with their plain fields. Every list a card never reads
 * (the ball log, the overs, partnerships, the squads) is left out.
 * @param {any} inn
 */
export function cardInnings(inn) {
  if (!inn) return inn;
  return {
    ...plainOf(inn),
    stopped: inn.stopped ?? null,
    batsmen: (inn.batsmen ?? []).map(plainOf),
    bowlers: (inn.bowlers ?? []).map(plainOf),
  };
}

/**
 * When a correction last moved this log, as the screens have said it
 * (apps/web/src/lib/corrections.js correctionsOf() and correctedAt()): an
 * approved amendment's void of an event that counts, at its own time, or a
 * recovered event, at the time the server took it. Null when there is none.
 * @param {any[]} events  fromRow()'s  @param {Map<number, number>} recovered  seq → server time
 */
export function correctedAtOf(events, recovered) {
  const counted = new Set();
  for (const e of events) if (e && e.kind !== "void" && e.id != null) counted.add(e.id);
  /** @type {number | null} */
  let at = null;
  const take = (/** @type {number | null | undefined} */ t) => { if (t != null && (at == null || t > at)) at = t; };
  for (const e of events) {
    if (!e) continue;
    if (e.kind === "void") { if (e.amendment != null && counted.has(e.target)) take(e.clientTs ?? null); }
    else if (recovered.has(e.seq)) take(recovered.get(e.seq) ?? null);
  }
  return at;
}

/**
 * The card's lines for one match, from its log, on the caller's connection.
 * @param {{ query: Function }} client  @param {string} id
 */
async function linesOf(client, id) {
  const { rows } = await client.query(
    `select ${EVENT_COLUMNS_SEEN} from ball_event where match_id = $1 and seq > 0 order by seq`, [id]);
  const fold = await matchFoldContext(client, id);
  const events = rows.map(fromRow);
  // Folded as the server folds it and as every screen folds the events route's answer (SCRBRD-113).
  const { innings } = deriveMatch(events, /** @type {any} */ (fold));
  /** @type {Map<number, number>} */
  const recovered = new Map(rows.filter((/** @type {any} */ r) => r.recovered)
    .map((/** @type {any} */ r) => [r.seq, r.server_ts instanceof Date ? r.server_ts.getTime() : Date.parse(r.server_ts)]));
  return { innings: (innings ?? []).map(cardInnings), correctedAt: correctedAtOf(events, recovered) };
}

/** How many of a request's matches are read at once (the pool holds ten connections). */
const WORKERS = 3;

/**
 * One match's card on the caller's connection: its result, and its lines where
 * asked. A match that refuses (403, an error) is null and nothing else moves.
 * @param {{ query: Function }} client  @param {string} id  @param {boolean} lines
 */
async function cardOf(client, id, lines) {
  /** @type {any} */
  let result = null;
  /** @type {any} */
  let got = null;
  await client.query("savepoint card");
  try { result = await resultBody(client, id); await client.query("release savepoint card"); }
  catch { await client.query("rollback to savepoint card"); }
  if (lines) {
    await client.query("savepoint card");
    try { got = await linesOf(client, id); await client.query("release savepoint card"); }
    catch { await client.query("rollback to savepoint card"); }
  }
  return { matchId: id, result, ...(lines ? { lines: got } : {}) };
}

/** The ids a request asks for: UUIDs, lower case, each once. @param {unknown} raw */
export function idsOf(raw) {
  const ids = [...new Set(String(raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (!ids.length) return { error: "ids_required" };
  if (ids.length > MAX_CARDS) return { error: "too_many_ids" };
  if (!ids.every((id) => UUID.test(id))) return { error: "malformed" };
  return { ids };
}

/** @param {RouteDeps} deps @returns {{ cards: Handler }} */
export function matchCardsRoutes({ pool, secret }) {
  return {
    // GET /api/match-cards?ids=…[&lines=1]
    //   → { cards: [{ matchId, result: <GET /matches/:id/result's answer> | null,
    //                 lines?: { innings, correctedAt } | null }] }, in the order asked.
    cards: async (req, res) => {
      const asked = idsOf(req.query?.ids);
      if (asked.error) return res.status(400).json({ error: asked.error });
      const lines = req.query?.lines === "1";
      try {
        const ids = /** @type {string[]} */ (asked.ids);
        /** @type {any[]} */
        const cards = new Array(ids.length);
        // A few matches at once, each in its own transaction as the caller: the database answers them side by
        // side as it answered the per-match requests, without taking the whole pool from everybody else.
        let next = 0;
        const worker = async () => {
          while (next < ids.length) {
            const i = next++;
            cards[i] = await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => cardOf(client, ids[i], lines));
          }
        };
        await Promise.all(Array.from({ length: Math.min(WORKERS, ids.length) }, worker));
        res.json({ cards });
      } catch (/** @type {any} */ e) {
        if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
        const status = e.status || 500;
        if (status >= 500) { console.error("match-cards →", safeErr(e)); return res.status(status).json({ error: "error" }); }
        res.status(status).json({ error: e.message || "error" });
      }
    },
  };
}
