/**
 * An amendment re-judges who faced (Kameel, 28 Oct 2026, the Laws audit Q5,
 * F4).
 *
 * The fold never reads the striker the pad stamped on a ball: it tracks the
 * crease itself (replay.mjs). So when an approved amendment voids an OLDER
 * delivery — a single that was a dead ball — the fold replays every ball after
 * it and may put a different batter on strike for each. SQL's careers read
 * the stamp (ball_event.striker_id), and the two disagreed: the scorecard
 * said A made the four, his career said B. Kameel: the server follows the
 * corrected order. The balls after the corrected one in its innings are
 * re-judged, and SQL reads the fold's answer, not the pad's.
 *
 * This is the fold's half: rejudgedStrikers() says, for the balls after the
 * amendment's target in its innings, which striker the fold now gives where
 * it is not the stamp. standingRows() adds each row the correction itself
 * changes. The amendment route hands them to scoring_amendment_plan() (db/224),
 * in the transaction that approves it, and ball_event_live reads the result. tools/smoke-fold-figures.mjs holds
 * every career reader to the fold after such a void.
 */
import { MatchFold, fromRow, toRow, isPlayerId, standing } from "@scrbrd/scoring";

/**
 * The balls after `afterSeq` in `innings` whose striker, as the fold gives it
 * over the log `rows` (the match's ball_event rows in seq order, voids
 * included), is not the one stamped on the row. A striker SCRBRD holds no row
 * for — a typed name — is `null`, as ball_event.striker_id has it. A ball the
 * fold has nobody on strike for is left as stamped.
 *
 * @param {Record<string, any>[]} rows
 * @param {import("@scrbrd/scoring").FoldContext} ctx
 * @param {{innings: number, afterSeq: number}} where
 * @returns {{seq: number, striker_id: string | null}[]}
 */
export function rejudgedStrikers(rows, ctx, { innings, afterSeq }) {
  const view = new MatchFold(rows.map(fromRow), ctx).view();
  const inn = view.innings[innings];
  /** @type {Map<number, string | null>} */
  const stamped = new Map();
  for (const r of rows) if (r.kind === "ball" && r.innings === innings && r.seq > afterSeq) stamped.set(r.seq, r.striker_id ?? null);
  /** @type {{seq: number, striker_id: string | null}[]} */
  const out = [];
  for (const e of inn?.ballLog ?? []) {
    const seq = /** @type {any} */ (e).seq;
    if (typeof seq !== "number" || !stamped.has(seq)) continue;
    // A fold that does not know who is on strike (no batters event before
    // the ball: a log written by hand, or from elsewhere) re-judges nothing:
    // the stamp is the only word there is.
    if (e.strikerId == null) continue;
    const faced = isPlayerId(e.strikerId) ? /** @type {string} */ (e.strikerId).toLowerCase() : null;
    const stamp = stamped.get(seq);
    if (faced !== (stamp == null ? null : String(stamp).toLowerCase())) out.push({ seq, striker_id: faced });
  }
  return out;
}

/**
 * The rows of the match as they stand once these voids are in its log
 * (db/224's scoring_amendment_plan()): each corrected or patched event whole,
 * each that counts for nobody `{gone: true}`, and who faced each ball after the
 * corrected one in its innings, where it is not the pad's stamp.
 * ball_event_live reads them; toRow() is the one mapping of an event to a row.
 *
 * @param {Record<string, any>[]} rows  the match's log, in seq order
 * @param {import("@scrbrd/scoring").FoldContext} ctx
 * @param {any[]} voids  correctionVoids(), the target's first
 * @returns {{seq: number, striker_id: string | null, standing?: any}[]}
 */
export function standingRows(rows, ctx, voids) {
  const head = Number(rows[rows.length - 1].seq);
  const after = [...rows, ...voids.map(({ kind, innings, id, ...payload }, k) => ({ kind, innings, seq: head + 1 + k, idempotency_key: id, payload }))];
  const events = after.map(fromRow);
  /** @type {Map<number, any>} who faced, as the fold has it */
  const faced = new Map();
  for (const inn of new MatchFold(events, ctx).view().innings) for (const b of inn?.ballLog ?? []) faced.set(Number(/** @type {any} */ (b).seq), b.strikerId);
  const uuid = (/** @type {any} */ v) => (isPlayerId(v) ? String(v).toLowerCase() : null);
  /** @type {Map<number, any>} */ const plans = new Map();
  /** @type {Set<string>} */ const replaced = new Set();
  for (const e of /** @type {any[]} */ (events)) if (e.kind === "void") {
    if (e.plan != null) plans.set(e.innings, e.plan);
    if (e.replacement != null) replaced.add(e.target);
  }
  const patch = Object.assign({}, ...[...plans.values()].map((p) => p.patch));
  const skip = new Set([...plans.values()].flatMap((p) => p.skip));
  const byKey = new Map(rows.map((r) => [r.idempotency_key, r]));
  /** @type {Map<number, any>} */ const out = new Map();
  for (const key of skip) { const r = byKey.get(key); out.set(Number(r?.seq), { seq: Number(r?.seq), striker_id: r?.striker_id ?? null, standing: { gone: true } }); }
  for (const { ev } of standing(events)) {
    const e = /** @type {any} */ (ev);
    if (e.id == null || !(replaced.has(e.id) || patch[e.id] != null)) continue;
    const row = byKey.get(e.id), seq = Number(row?.seq);
    const on = faced.get(seq) ?? null;
    const { kind: _k, innings: _i, client_ts: _t, striker_id: _s, non_striker_id: _n, bowler_id: _b, ...cols } = toRow(e);
    if (patch[e.id]?.overCall) cols.payload.overCall = patch[e.id].overCall;
    if (on != null) { if (uuid(on)) delete cols.payload.striker; else cols.payload.striker = on; }
    out.set(seq, { seq, striker_id: on == null ? row?.striker_id ?? null : uuid(on), standing: cols });
  }
  const target = byKey.get(voids[0].target);
  for (const x of rejudgedStrikers(after, ctx, { innings: target?.innings, afterSeq: Number(target?.seq) })) if (!out.has(x.seq)) out.set(x.seq, x);
  return [...out.values()].sort((a, b) => a.seq - b.seq);
}
