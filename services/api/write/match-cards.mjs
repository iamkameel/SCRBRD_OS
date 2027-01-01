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
 * same rows the events route returns, less the shots (CARD_LOG), and the same
 * fold context (matchFoldContext): the figures are the Match Centre's.
 *
 * WHO. Nothing is widened. Every query runs as the caller (runAsPrincipal),
 * so `match`, match_result() and ball_event answer under his own row
 * security, exactly as the two routes did; a payload's names are masked by
 * ball_event_payload_seen() as they were. A match he may not read is `null`
 * in the answer, as its own route answered 403 and the card said the read
 * failed. Less leaves than before: no ball, no squad, no device.
 *
 * At most MAX_CARDS ids a request; one that is not a UUID is not read, and its
 * card is null. One transaction (one connection) for the request, the matches
 * one after another, a savepoint around each read, so one match that cannot
 * be read leaves the rest; a failure that is not a refusal is logged.
 *
 * FINISHED MATCHES ONLY. The lines are cut for a finished match's card (see
 * cardInnings): the live match is drawn from its own GET /events read.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { deriveMatch, fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS, matchFoldContext } from "./events-api.mjs";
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
 *
 * NEVER FOR A LIVE CARD: the in-play sentence (statusSentence, inPlay,
 * inningsPhase) reads `ballLog`, `extras` and `interruptions`, which are not
 * here. carded() gives lines only for a finished match, and the test holds it.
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
  const at = movedAtOf(events, recovered).filter((t) => t != null);
  return at.length ? Math.max(.../** @type {number[]} */ (at)) : null;
}

/**
 * The same, innings by innings in the fold's order (corrections.js correctedInnings()): a family's line from an innings
 * says "corrected 18:42" beside that innings alone.
 * @param {any[]} events  @param {Map<number, number>} recovered  @returns {(number | null)[]}
 */
export function movedAtOf(events, recovered) {
  const counted = new Set();
  for (const e of events) if (e && e.kind !== "void" && e.id != null) counted.add(e.id);
  const numbers = [...new Set(events.map((e) => e?.innings ?? 0))].sort((a, b) => a - b);
  /** @type {(number | null)[]} */
  const at = numbers.map(() => null);
  const take = (/** @type {any} */ e, /** @type {number | null | undefined} */ t) => { const i = numbers.indexOf(e.innings ?? 0), was = at[i]; if (t != null && (was == null || t > was)) at[i] = t; };
  for (const e of events) {
    if (!e) continue;
    if (e.kind === "void") { if (e.amendment != null && counted.has(e.target)) take(e, e.clientTs); }
    else if (recovered.has(e.seq)) take(e, recovered.get(e.seq));
  }
  return at;
}

/**
 * A log as a card needs it: EVENT_COLUMNS under the reader's own row security, with no shot and every reason as he may
 * have it (LOG_SEEN's rule, db/118). What a ball's shot was decides nothing a card says, and no ball leaves, so nobody
 * is asked whose shots he may have: that was a third of the read.
 */
const SHOT = /^(shot|contact|trajectory|seg|zone|theta|radius|placement_source|placement_null|close_position)$/;
export const CARD_LOG = `select ${EVENT_COLUMNS.split(",").map((c) => c.trim()).map((c) => SHOT.test(c) ? `null as ${c}`
  : c === "payload" ? `case when kind in ('retire', 'bowler', 'bowler_suspended') then ball_event_payload_seen(match_id, kind, ball_type, bowler_id, payload) else payload end as payload` : c).join(", ")}
  from ball_event where match_id = $1 order by seq`;

/**
 * The card's lines for one match, from its log, on the caller's connection.
 * @param {{ query: Function }} client  @param {string} id
 */
async function linesOf(client, id) {
  const { rows } = await client.query(
    CARD_LOG, [id]);
  const fold = await matchFoldContext(client, id);
  const events = rows.map(fromRow);
  // Folded as the server folds it and as every screen folds the events route's answer (SCRBRD-113).
  const { innings, result } = deriveMatch(events, /** @type {any} */ (fold));
  /** @type {Map<number, number>} */
  const recovered = new Map(rows.filter((/** @type {any} */ r) => r.recovered)
    .map((/** @type {any} */ r) => [r.seq, r.server_ts instanceof Date ? r.server_ts.getTime() : Date.parse(r.server_ts)]));
  return { innings: (innings ?? []).map(cardInnings), result: result ?? null,
    correctedAt: correctedAtOf(events, recovered), movedAt: movedAtOf(events, recovered) };
}

/**
 * A card read that failed: a refusal (42501, or a route's own 4xx such as
 * not_permitted) is the card's null, as its own route answered it; anything
 * else (a timeout, a missing function, a fold that threw) is also null for
 * the card, but said in the server's log first, as the per-match routes said
 * their 500s (review S1).
 * @param {string} what  @param {any} e
 */
function failed(what, e) {
  if (e?.code === "42501" || (typeof e?.status === "number" && e.status < 500)) return;
  console.error(`match-cards ${what} →`, safeErr(e));
}

/**
 * Does this match get scorecard lines: its result route answered, and the
 * match is finished (`complete`; a match called off is `abandoned` and has no
 * card of figures). A live, upcoming or postponed match never does.
 * @param {any} result  resultBody()'s answer, or null
 */
export function carded(result) {
  return result?.status === "complete";
}

/**
 * One match's card on the caller's connection: its result, and its lines where
 * asked. A match that refuses (403, an error) is null and nothing else moves:
 * each read under its own savepoint, so a failed one is rolled back alone.
 * @param {{ query: Function }} client  @param {string} id  @param {boolean} lines
 */
async function cardOf(client, id, lines) {
  /** @type {any} */
  let result = null;
  /** @type {any} */
  let got = null;
  await client.query("savepoint card");
  try { result = await resultBody(client, id); await client.query("release savepoint card"); }
  catch (e) { failed("result", e); await client.query("rollback to savepoint card"); }
  // Lines for a finished match only (review N5): a live match's card is drawn from its own GET /events read,
  // whose ball-by-ball the in-play sentence needs and cardInnings() leaves out; a match not read (refused, or
  // not there) has no lines to give.
  if (lines && carded(result)) {
    await client.query("savepoint card");
    try { got = await linesOf(client, id); await client.query("release savepoint card"); }
    catch (e) { failed("lines", e); await client.query("rollback to savepoint card"); }
  }
  return { matchId: id, result, ...(lines ? { lines: got } : {}) };
}

/**
 * The ids a request asks for: lower case, each once, at most MAX_CARDS.
 * One that is not a UUID is not read and its card is null (review N1): a
 * stray id in a list blanks its own card, never the list's.
 * @param {unknown} raw
 * @returns {{ ids: string[], error?: undefined } | { error: string, ids?: undefined }}
 */
export function idsOf(raw) {
  const ids = [...new Set(String(raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (!ids.length) return { error: "ids_required" };
  if (ids.length > MAX_CARDS) return { error: "too_many_ids" };
  return { ids };
}

/** @param {RouteDeps} deps @returns {{ cards: Handler }} */
export function matchCardsRoutes({ pool, secret }) {
  return {
    // GET /api/match-cards?ids=…[&lines=1]
    //   → { cards: [{ matchId, result: <GET /matches/:id/result's answer> | null,
    //                 lines?: { innings, result, correctedAt, movedAt } | null }] }, in the order asked.
    //   lines.result is the log's own (deriveMatch), lines.movedAt when each innings was last corrected, or null.
    cards: async (req, res) => {
      const asked = idsOf(req.query?.ids);
      if (asked.error) return res.status(400).json({ error: asked.error });
      const lines = req.query?.lines === "1";
      try {
        const ids = /** @type {string[]} */ (asked.ids);
        // ONE connection and one transaction for the request, the matches one after another, each read under its
        // own savepoint (review S2): a home opening on match day never takes more than one of the pool's ten from
        // the pads' uploads. A malformed id is not read.
        const cards = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const out = [];
          for (const id of ids) out.push(UUID.test(id) ? await cardOf(client, id, lines) : { matchId: id, result: null, ...(lines ? { lines: null } : {}) });
          return out;
        });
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
