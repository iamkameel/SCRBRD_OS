/**
 * SCRBRD — Scoring write path (Step 4, server)
 *
 * Appends ball events to the append-only log. Authorization is the database's
 * job: the ball_event INSERT policy (schema_scoring.sql) already requires
 * capability + token + matching epoch + a live lease. This layer:
 *   - serialises writes per match (locks the session row),
 *   - dedupes on idempotency_key (retries are free) — and refuses a DIFFERENT
 *     event under a key already used (db/36, the commit fingerprint),
 *   - judges every live event against the Laws before it is written
 *     (lawsRefusal() in packages/scoring, over the fold of the log so far),
 *   - refuses, per event, a value the table cannot hold (SCRBRD-077),
 *   - allocates the authoritative per-match seq,
 *   - routes stale-epoch events to QUARANTINE instead of merging them,
 *   - refreshes the lease on activity (once per request, not once per ball).
 *
 * Every row it writes is stamped with match_school(match_id) rather than a
 * school the session names for itself. The capability check already asks
 * app_can() about the match's own school, so a wrong assertion could not write
 * anything it could not otherwise write — but a scorer assigned at two schools
 * would have stamped their balls with whichever school the token happened to
 * carry, and a ball_event whose school disagrees with its match is invisible to
 * the read policy. Deriving it removes the question.
 *
 * Mirrors MatchSession.append() from scoring-session.mjs, against SQL.
 */
import { runAsPrincipal, who } from "../auth/auth-db.mjs";
import { CLAIM_WAIT } from "./replay.mjs";
import { toRow, fromRow, normaliseDismissal, MatchFold, lawsRefusal, REFUSAL, REFUSAL_TEXT,
         PLACEMENT_SOURCE, PLACEMENT_NULL, CAPTURE_PROFILE, CONDITION, KIND, conditionsOf, isFairBall } from "@scrbrd/scoring";
import { planCorrection, replacementFor, correctionVoids, standing, BALL_TYPE, RUN_OUT_ENDS, NB_RUNS_VALUES, NB_TYPES } from "@scrbrd/scoring";
import { safeErr } from "../log-safe.mjs";
import { standingRows } from "./rejudge.mjs";
// A circle, by design: second-account.mjs reads this module's columns and
// fold; the release route here asks it where a held ball would go. Neither
// uses the other at import time.
import { readAccounts, rowOf, releaseRefusal } from "./second-account.mjs";
import { refuseWhileShut, padNotOpenBody } from "./pad-opens.mjs";
/** @import { Pool, Db, ApiRequest, ApiResponse, Handler, IdHandler, IdRequest, RouteDeps, DressedError } from "../api-types.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs): pg's
// carry a SQLSTATE `code` (and `table`, `constraint`, `detail`), this
// module's own carry an HTTP `status`.

/**
 * A reason that has words in REFUSAL_TEXT (packages/scoring/src/laws.mjs):
 * every Law, the idempotency conflict, and each value the record cannot hold.
 * Typing a refusal this way makes the checker prove it can be put in words.
 * @typedef {keyof typeof REFUSAL_TEXT} RefusalCode
 */

/**
 * The columns an event is stored with, as ONE object, keyed by column name.
 *
 * The insert reads its values out of this object (through
 * jsonb_populate_record, so Postgres coerces them exactly once, one way) and
 * the idempotency check fingerprints this same object. If the two were built
 * separately, a retry of an honest ball could fingerprint differently from the
 * row it matches — a numeric rounded on one side and not the other — and be
 * refused as a conflict. One object, so it cannot.
 *
 * toRow() from @scrbrd/scoring is the ONLY place the camelCase event shape
 * becomes snake_case columns. This used to be a second mapping written out by
 * hand here, and the two had already drifted — it read p.strikerId where the
 * event says striker, so every dismissal arrived with a null batter. Anything
 * the table has no column for rides in payload, so capturing a new dimension
 * needs no migration.
 *
 * Every column toRow() maps is listed here AND in the insert below. `contact`
 * and `trajectory` were not (SCRBRD-071): toRow() took them out of the payload
 * and nothing put them in a column, so they were dropped. Listing them does not
 * move the fingerprint (db/36) of any row stored before: those were stored with
 * both NULL, the pad's ball() sends both as null unless a scorer captured them
 * (it has never offered to), and NULLs are stripped before hashing — so a retry
 * of an old ball still reads as a duplicate.
 *
 * @param {string} matchId
 * @param {IncomingEvent} ev  the envelope {innings, payload, ...}
 * @returns {Record<string, any>}
 */
export function columnsFor(matchId, ev) {
  const row = toRow(ev.payload || {});
  return {
    match_id: matchId,
    innings: row.innings ?? ev.innings ?? 0,
    kind: row.kind || "ball",
    ball_type: row.ball_type ?? null, value: row.value ?? null,
    shot: row.shot ?? null, contact: row.contact ?? null, trajectory: row.trajectory ?? null,
    seg: row.seg ?? null, zone: row.zone ?? null,
    striker_id: row.striker_id ?? null, non_striker_id: row.non_striker_id ?? null,
    bowler_id: row.bowler_id ?? null, dismissed_id: row.dismissed_id ?? null,
    dismissal: row.dismissal ?? null, payload: row.payload ?? {},
    theta: row.theta ?? null, radius: row.radius ?? null,
    placement_source: row.placement_source ?? null, placement_null: row.placement_null ?? null,
    close_position: row.close_position ?? null, capture_profile: row.capture_profile ?? null,
  };
}

/**
 * What the fold is told about the fixture (SCRBRD-113; FoldContext in
 * packages/scoring replay.mjs): its start, which dates the match and so
 * decides the Edition of the Laws it is scored under (edition.mjs), and its
 * format, which decides whether a no-ball gives a free hit (format.mjs). So
 * the server judges and folds by the date the school scheduled and the
 * format it stated, as the pad does for a fixture it opened from here, and
 * as SQL reads the same row (db/54). Asked of match_fold_context() (db/54),
 * which answers a caller who may read the fixture — a scorer, and a pad's
 * resume credential for that match, which cannot read the `match` row
 * itself; anyone else gets nulls, and the fold then dates the match by its
 * first event and gives a free hit after every no-ball, as it does a match
 * with no fixture.
 *
 * AND ITS PLAYING CONDITIONS (SCRBRD-114, db/61): the play part of the
 * match's frozen document and its hash, from match_playing_conditions() —
 * asked of the same caller, under the same fixture.read. `conditions` is
 * given only where a fold applies it (`applies`: the match's frozen row, or
 * the preview of a match with no event yet, which is what its first event
 * will fix); a match scored before db/61 has none, and folds exactly as
 * before. `conditionsFixed`, `conditionsSources` (the play part's) and
 * `conditionsTitle` are for the pad's words; the fold reads only
 * `conditions` and `conditionsHash`.
 * @param {{ query: Function }} client
 * @param {string | null | undefined} matchId
 * @returns {Promise<FoldCtx>}
 */
export async function matchFoldContext(client, matchId) {
  /** @type {FoldCtx} */
  const none = { startsAt: null, format: null, conditions: null, conditionsHash: null, conditionsFixed: false,
                 conditionsSources: null, conditionsTitle: null, conditionsVersion: null };
  if (!matchId) return none;
  /** @type {{ rows: {starts_at: Date | string | null, format: string | null}[] }} */
  const { rows } = await client.query(`select starts_at, format from match_fold_context($1)`, [matchId]);
  const t = rows[0]?.starts_at ?? null;
  const out = { ...none, startsAt: t == null ? null : new Date(t).toISOString(), format: rows[0]?.format ?? null };
  if (!rows.length) return out;
  /** @type {{ rows: {doc: any, sources: any, doc_hash: string, fixed: boolean, applies: boolean, set_title: string | null, set_version: number | null}[] }} */
  const { rows: c } = await client.query(
    `select doc, sources, doc_hash, fixed, applies, set_title, set_version from match_playing_conditions($1)`, [matchId]);
  const pc = c[0];
  if (!pc?.applies) return out;
  const play = pc.doc?.play ?? {};
  /** @type {Record<string, unknown>} */
  const sources = {};
  for (const k of Object.keys(pc.sources ?? {})) if (CONDITION[k]?.part === "play") sources[k] = pc.sources[k];
  return { ...out, conditions: play, conditionsHash: pc.doc_hash, conditionsFixed: pc.fixed === true,
           conditionsSources: sources, conditionsTitle: pc.set_title ?? null, conditionsVersion: pc.set_version ?? null };
}

/**
 * What matchFoldContext() answers: the FoldContext (packages/scoring
 * replay.mjs) plus the words' extras.
 * @typedef {object} FoldCtx
 * @property {string | null} startsAt
 * @property {string | null} format
 * @property {Record<string, unknown> | null} conditions
 * @property {string | null} conditionsHash
 * @property {boolean} conditionsFixed
 * @property {Record<string, unknown> | null} conditionsSources
 * @property {string | null} conditionsTitle
 * @property {number | null} conditionsVersion
 */

// ── SCRBRD-114 phase 3b: a super over the match does not provide (D10) ──
/**
 * Does this match's document provide a super over? An innings_start that
 * carries the marker (`superOver`, present at all) is refused —
 * `super_over_not_provided` — unless the play part the fold was told says
 * `result.tie_break` = `super_over` and `format.kind` = `limited` (design
 * §3.5). The one place a condition refuses an event, outside laws.mjs, and
 * it refuses an innings, never a delivery: the alternative is a public page
 * naming a "super over winner" in a league whose rules have none. A match
 * with no document provides none. An older pad cannot send the key, so
 * nothing already scored is touched.
 * @param {{conditions?: unknown} | null | undefined} ctx  the fold's context (matchFoldContext())
 * @param {Record<string, any>} ev  the event as it will be stored
 * @returns {"super_over_not_provided" | null}
 */
export function superOverRefusal(ctx, ev) {
  if (ev?.kind !== KIND.INNINGS_START || ev.superOver === undefined || ev.superOver === null) return null;
  const c = conditionsOf(ctx);
  return c["result.tie_break"] === "super_over" && c["format.kind"] === "limited" ? null : "super_over_not_provided";
}

/**
 * Fix the match's playing conditions before its first event is written
 * (SCRBRD-114, db/61 match_conditions_fix()): a no-op once fixed, and for a
 * match already scored before db/61 (no backfill, D4). Called inside the
 * per-match lock, by the live path (the pad's resume credential included)
 * and a release from quarantine. Never refuses a delivery (D1): whatever it
 * answers, the caller goes on.
 * @param {{ query: Function }} client @param {string} matchId
 * @returns {Promise<{fixed: boolean, docHash: string | null, reason: string | null}>}
 */
export async function fixMatchConditions(client, matchId) {
  const { rows } = await client.query(`select fixed, doc_hash, reason from match_conditions_fix($1)`, [matchId]);
  return { fixed: rows[0]?.fixed === true, docHash: rows[0]?.doc_hash ?? null, reason: rows[0]?.reason ?? null };
}

/**
 * The placement vocabularies packages/scoring owns, checked at the door
 * (SCRBRD-077). Read from placement.mjs, never listed here: db/07's CHECKs
 * say the same, and the walk (tools/smoke-laws.mjs) fails if the two differ.
 * @type {[column: string, allowed: string[], reason: RefusalCode][]}
 */
const PLACEMENT_VOCABULARY = [
  ["placement_source", Object.values(PLACEMENT_SOURCE), "placement_invalid"],
  ["placement_null", Object.values(PLACEMENT_NULL), "placement_invalid"],
  ["capture_profile", Object.values(CAPTURE_PROFILE), "capture_profile_unknown"],
];

/**
 * Why this event's columns cannot be stored, by packages/scoring's own
 * vocabularies, or null.
 * @param {Record<string, any>} cols  columnsFor()
 * @returns {{reason: RefusalCode, field: string, value: any} | null}
 */
export function vocabularyRefusal(cols) {
  for (const [field, allowed, reason] of PLACEMENT_VOCABULARY) {
    const value = cols[field];
    if (value != null && !allowed.includes(value)) return { reason, field, value };
  }
  return null;
}

/**
 * The database's own answer, as a reason a person can read: the CHECK a row
 * broke is named by its constraint, and the refusal by what the scorer
 * recorded. Each reason has its words in REFUSAL_TEXT (packages/scoring/src/laws.mjs).
 * Keyed by a constraint's name as pg reports it, so any string may index it.
 * @type {Record<string, RefusalCode>}
 */
const CHECK_REASON = {
  ball_event_contact: "contact_unknown",
  ball_event_trajectory: "trajectory_unknown",
  ball_event_trajectory_needs_contact: "trajectory_without_contact",
  ball_event_placement_source: "placement_invalid",
  ball_event_placement_null: "placement_invalid",
  ball_event_theta_range: "placement_invalid",
  ball_event_radius_range: "placement_invalid",
  ball_event_point_is_complete: "placement_invalid",
  ball_event_zone_check: "placement_invalid",
  ball_event_capture_profile: "capture_profile_unknown",
  // db/68's door: what the Laws refuse at commit (Law 39, SCRBRD-126), for a
  // row that reaches the table another way — a held event released.
  ball_event_stumped_by_keeper: "stumped_not_keeper",
  // db/259: nobody keeps and bowls at once.
  ball_event_keeper_is_bowling: "keeper_is_bowling",
  // db/151: a Pilot Match's own screen, raised from inside the write itself
  // (pilot_insert, pilot_hold) when a caller stepped round the API's.
  name_in_event: "name_in_event",
  unknown_slot: "unknown_slot",
  free_text: "free_text",
  // db/150's door (RECOGNITION R12, P2): the fielders a way out may name.
  ball_event_wicket_fielders: "fielders_invalid",
};

/**
 * A write the database refused because of a VALUE in the event — a column
 * CHECK on ball_event (23514), or a value that is not the column's type or
 * does not fit it (SQLSTATE class 22) — as a per-event refusal. Anything else
 * (a policy, a missing function, a lost connection) is not the event's fault
 * and returns null, so the caller rethrows it.
 * @param {any} e  a pg error
 * @returns {{reason: RefusalCode, constraint?: string} | null}
 */
export function valueRefusal(e) {
  if (e?.code === "23514" && e.table === "ball_event") {
    return { reason: CHECK_REASON[e.constraint] ?? "value_refused", constraint: e.constraint };
  }
  if (typeof e?.code === "string" && e.code.startsWith("22")) return { reason: "value_refused" };
  return null;
}

/** The fingerprint of an event that has not been stored: db/36's function over the row it would be. */
export const FINGERPRINT_OF = `ball_event_fingerprint(jsonb_populate_record(null::ball_event, $2::jsonb))`;

/**
 * One event of a POST /matches/:id/events batch: the outbox's envelope
 * (OutboxEvent in packages/sync) around a scoring event whose shape
 * @scrbrd/scoring owns.
 *
 * What a batch is expected to hold, not what has been checked: the route hands
 * the body over as it arrived. appendEvents() checks that the batch is a
 * non-empty array, the dismissal on a wicket and the placement vocabularies;
 * every other field is the database's to judge — a column's type or CHECK
 * refuses the one event, the INSERT policies refuse what the token does not
 * hold.
 * @typedef {object} IncomingEvent
 * @property {number} epoch            the token epoch the device believes it holds
 * @property {string} deviceId
 * @property {string} idempotencyKey   the event's identity (newEventId)
 * @property {number} clientSeq
 * @property {number} [clientTs]       ms since the epoch, on the device
 * @property {number} [innings]        the outbox's own field; the event carries its innings in `payload`
 * @property {string} [scorerId]       carried, not trusted: a row's scorer is app_user_id()
 * @property {Record<string, any>} [payload]  the event itself (a LogEvent), read field by field as toRow() reads it
 */

/**
 * appendEvents()'s answer: every event in the batch in exactly one bucket,
 * named by its idempotency key.
 * @typedef {object} AppendResult
 * @property {{idempotencyKey: string, seq: number}[]} accepted     written now, at `seq`
 * @property {{idempotencyKey: string, seq: number}[]} duplicates   the same event, already written at `seq`
 * @property {{idempotencyKey: string, reason: "match_complete" | "match_abandoned" | "stale_epoch_or_lease" | "no_session"}[]} quarantined  held for a person
 * @property {{idempotencyKey: string, seq: number | null, reason: "idempotency_conflict"}[]} conflicts
 *   the key names another event: `seq` is the stored one's, null when that one is held
 * @property {{idempotencyKey: string, reason: RefusalCode, field?: string, value?: any, constraint?: string}[]} refused
 *   the Laws, or the record, refused it
 * @property {number} [secondAccount]  for the device holding the pen: balls from another phone set aside on
 *   this match and not yet decided (db/135 second_account_waiting); absent for any other sender
 */

/**
 * scoring_lease_check()'s row (db/33): whether the match has a session,
 * whether this caller holds its live lease on this device at this epoch, and
 * the session's epoch and state — 'match_complete' once the match is over,
 * 'match_abandoned' once it is called off (db/132).
 * @typedef {object} LeaseCheck
 * @property {boolean} found
 * @property {boolean} holds
 * @property {number | null} epoch
 * @property {string | null} [state]
 */

/**
 * @param {Pool} pool
 * @param {string} secret
 * @param {string | import("../auth/auth.mjs").Principal | undefined} bearer
 *   the Authorization header, as sent — or a pad resume credential's
 *   principal (auth-db.mjs who())
 * @param {string} matchId
 * @param {IncomingEvent[]} events  the batch: one device's queue, in order
 * @param {unknown} [sentAt]  the phone's own time as it sent them, ms
 * @returns {Promise<AppendResult>}
 *
 * Every event in the batch lands in exactly one bucket. `conflicts` and
 * `refused` are the two where NOTHING was written: the server has no copy,
 * so the device must keep its own and show it to a person (packages/sync
 * holds them durably, apart from the outbox, for exactly that).
 */
export async function appendEvents(pool, secret, bearer, matchId, events, sentAt) {
  checkBatch(events);
  // How far the phone's clock is behind ours, for "retired hurt" alone (db/235): when he came off, whatever it reads.
  const behind = typeof sentAt === "number" && Number.isFinite(sentAt) && events.some((ev) => ev.payload?.kind === "retire") ? Math.round(Date.now() - sentAt) : null;
  return runAsPrincipal(pool, secret, bearer, async (client, principal) => {
    if (behind !== null) await client.query("select set_config('app.sender_behind_ms', $1, true)", [String(behind)]);
    // db/253: a pad whose clock runs fast sends before the match opens. The whole batch is turned away, so nothing is
    // refused ball by ball or set aside: the phone keeps it and sends it when the pad opens.
    await refuseWhileShut(client, matchId);
    return appendBatch(client, principal, FIXTURE_STORE, matchId, events);
  });
}

/**
 * A batch's shape, checked before any transaction opens: a non-empty array,
 * every event with its identity, and a wicket's dismissal from the
 * vocabulary (normalised in place). Throws a 400 naming the first fault;
 * nothing has been written. Every log's batch passes it (pilot-api.mjs too).
 * @param {IncomingEvent[]} events
 */
export function checkBatch(events) {
  if (!Array.isArray(events) || events.length === 0) { const e = /** @type {DressedError} */ (new Error("no_events")); e.status = 400; throw e; }

  // AN EVENT WITHOUT ITS IDENTITY CANNOT BE ANSWERED FOR. Every result bucket
  // is keyed by idempotencyKey, so an event missing its key, its device or its
  // client seq cannot be settled on its own: the INSERT failed its NOT NULL
  // (23502) and the whole batch came back 500 — which a device resends for
  // ever. Refused here instead, before anything is written, as a 400 that names
  // the first one. packages/sync always sets all three; this is for any other
  // producer.
  events.forEach((ev, i) => {
    if (!ev || typeof ev.idempotencyKey !== "string" || ev.idempotencyKey === ""
        || typeof ev.deviceId !== "string" || ev.deviceId === ""
        || !Number.isInteger(ev.clientSeq)) {
      const e = /** @type {DressedError} */ (new Error("malformed_event"));
      e.status = 400; e.detail = { index: i };
      throw e;
    }
  });

  // THE VOCABULARY IS CLOSED AT THIS DOOR. A wicket names how the batter was
  // out from packages/scoring's DISMISSAL, or it is not recorded: the bowler's
  // figures and the free-hit rule both read that value, and a spelling
  // nothing recognises used to credit the bowler with a wicket that was
  // never his. Checked over the whole batch before the transaction opens, so
  // a refusal is a 400 naming the value and nothing was written.
  for (const ev of events) {
    const p = ev.payload || {};
    // A wide or a no-ball carrying a wicket (Law 22.9, 21.17) has its method
    // written canonically too; one the vocabulary does not know, or one the
    // Law does not allow off that extra, is the Laws' to refuse, per event
    // (not_out_off_wide, not_out_off_no_ball) — never a 400 for the batch.
    if ((p.kind ?? "ball") === "ball" && (p.type === "Wd" || p.type === "Nb") && p.dismissal != null) {
      p.dismissal = normaliseDismissal(p.dismissal) ?? p.dismissal;
      continue;
    }
    if ((p.kind ?? "ball") !== "ball" || p.type !== "W") continue;
    const d = normaliseDismissal(p.dismissal);
    if (!d) {
      const e = /** @type {DressedError} */ (new Error("dismissal_unknown")); e.status = 400;
      e.detail = { field: "dismissal", value: p.dismissal ?? null, idempotencyKey: ev.idempotencyKey };
      throw e;
    }
    p.dismissal = d;
  }
}

/**
 * Where a batch's log lives (PILOT_MATCH_PHASE2 §3.1): the things the core
 * below asks of the database, and nothing else. A fixture's is FIXTURE_STORE,
 * today's SQL exactly; a Pilot Match's is pilot-api.mjs's PILOT_STORE, over
 * db/151's functions. The core — the device check, the per-match lock,
 * dedupe by fingerprint, the Laws over the fold, value refusals, the
 * authoritative seq, held for a stale epoch — is one, so a lesson learnt on
 * one log is learnt on both, and there is no second copy to drift.
 * @typedef {object} LogStore
 * @property {(client: any, matchId: string, device: string, epoch: number) => Promise<LeaseCheck>} lease
 *   serialises the match's writes (the lock is held to commit) and refreshes a live lease this device holds
 * @property {(client: any, matchId: string) => Promise<unknown>} prepare  once per batch, for the token's device, before its first event
 * @property {(client: any, matchId: string) => Promise<BallEventRow[]>} log  the log so far, in seq order, as EVENT_COLUMNS reads it
 * @property {(client: any, matchId: string) => Promise<FoldCtx>} foldContext  how the fold is told about the match
 * @property {(client: any, matchId: string, key: string, colsJson: string) =>
 *   Promise<{written?: {seq: number, same: boolean}, held?: {same: boolean}}>} dedupe
 *   the key already written (and whether it is this event), else already held
 * @property {(client: any, matchId: string, ev: IncomingEvent, lease: LeaseCheck, colsJson: string) => Promise<unknown>} hold
 *   held for a person: not the token's device, generation or live lease
 * @property {(client: any, matchId: string, ev: IncomingEvent, colsJson: string) => Promise<number>} insert  written; its seq
 * @property {(client: any, matchId: string, ev: IncomingEvent, cols: Record<string, any>) => Promise<RefusalCode | null>} [screen]
 *   refused before anything else, whoever holds the token (a Pilot Match's names, slots and free text)
 * @property {(client: any, matchId: string, lease: LeaseCheck, result: AppendResult) => Promise<unknown>} [after]
 *   anything the store adds to the answer once the batch is judged
 */

/** @type {LogStore} The fixture's log: ball_event, ball_event_quarantine, scoring_session. */
export const FIXTURE_STORE = {
  // scoring_lease_check(): see the core, where it is asked.
  lease: async (client, matchId, device, epoch) => {
    const { rows: lrows } = await client.query(
      `select * from scoring_lease_check($1, $2, $3)`,
      [matchId, device, epoch]);
    return lrows[0] || { found: false, holds: false, epoch: null };
  },
  prepare: (client, matchId) => fixMatchConditions(client, matchId),
  log: async (client, matchId) => {
    /** @type {{ rows: BallEventRow[] }} */
    const { rows } = await client.query(
      `select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [matchId]);
    return rows;
  },
  foldContext: (client, matchId) => matchFoldContext(client, matchId),
  dedupe: async (client, _matchId, key, colsJson) => {
    const { rows: dup } = await client.query(
      `select seq, fingerprint = ${FINGERPRINT_OF} as same from ball_event where idempotency_key = $1`,
      [key, colsJson]);
    if (dup[0]) return { written: { seq: dup[0].seq, same: dup[0].same } };
    // ...and the same question of a key already HELD. A NULL fingerprint
    // is a row quarantined before db/36, which cannot be fingerprinted in
    // SQL (see there): it is answered as the write path always answered it.
    // A check book's row is never the pen's (db/183 F4: its keys are
    // 'check:…', its own space; asked here too).
    const { rows: held } = await client.query(
      `select fingerprint is null or fingerprint = ${FINGERPRINT_OF} as same
         from ball_event_quarantine where idempotency_key = $1 and kind <> 'check'`,
      [key, colsJson]);
    return held[0] ? { held: { same: held[0].same } } : {};
  },
  hold: (client, matchId, ev, lease, colsJson) => client.query(
    `insert into ball_event_quarantine
       (match_id, school_id, submitted_epoch, current_epoch, scorer_user_id, device_id, idempotency_key, body, fingerprint)
     values ($1, match_school($1), $2, $3, app_user_id(), $4, $5, $6,
             ball_event_fingerprint(jsonb_populate_record(null::ball_event, $7::jsonb)))
     on conflict (idempotency_key) do nothing`,
    [matchId, ev.epoch, lease.epoch, ev.deviceId, ev.idempotencyKey, JSON.stringify(ev), colsJson]),
  insert: async (client, matchId, ev, colsJson) => {
    const { rows: mx } = await client.query(
      `select coalesce(max(seq), 0) + 1 as next from ball_event where match_id = $1`, [matchId]);
    const seq = mx[0].next;
    await client.query(
      `insert into ball_event
         (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id,
          idempotency_key, client_seq, client_ts, kind, ball_type, value, shot, contact, trajectory,
          seg, zone, striker_id, non_striker_id, bowler_id, dismissed_id, dismissal, payload,
          theta, radius, placement_source, placement_null, close_position, capture_profile)
       select $1, match_school($1), $2, $3, r.innings, app_user_id(), $4,
              $5, $6, $7, r.kind, r.ball_type, r.value, r.shot, r.contact, r.trajectory, r.seg, r.zone,
              r.striker_id, r.non_striker_id, r.bowler_id, r.dismissed_id, r.dismissal, r.payload,
              r.theta, r.radius, r.placement_source, r.placement_null, r.close_position, r.capture_profile
         from jsonb_populate_record(null::ball_event, $8::jsonb) r`,
      [matchId, seq, ev.epoch, ev.deviceId,
       ev.idempotencyKey, ev.clientSeq, new Date(ev.clientTs ?? Date.now()), colsJson]);
    return seq;
  },
  // The pen-holder's line (TWO_PHONES R3, db/135): how many balls from
  // another phone are set aside on this match, undecided. Asked only by the
  // device that holds the pen, which is the only one the function answers.
  after: async (client, matchId, lease, result) => {
    if (lease.holds) {
      const { rows: sa } = await client.query(`select second_account_waiting($1) as n`, [matchId]);
      result.secondAccount = sa[0]?.n ?? 0;
    }
  },
};

/**
 * One batch, judged and written inside the caller's transaction: the core
 * every log shares (see LogStore). appendEvents() checks the batch's shape
 * first, then runs this as the caller; pilot-api.mjs does the same for a
 * Pilot Match.
 * @param {{ query: Function }} client  the caller's connection, in its transaction
 * @param {{ deviceId?: string | null }} principal
 * @param {LogStore} store
 * @param {string} matchId
 * @param {IncomingEvent[]} events
 * @returns {Promise<AppendResult>}
 */
export async function appendBatch(client, principal, store, matchId, events) {
  // THE DEVICE IS THE PRINCIPAL'S (SCRBRD-087). It is bound into the token
  // (or the resume credential), never restated by the body. The lease check
  // used to be asked about events[0].deviceId: every write stayed on the
  // token's device (the ball_event INSERT policy), but the same person on a
  // second device could keep the FIRST device's lease alive with a batch
  // that wrote nothing, and that refresh committed. A batch is one device's
  // queue; one that names any other device is not this device's, and is
  // refused whole, before anything — the lease included — is touched.
  const device = principal.deviceId;
  const other = events.findIndex((ev) => ev.deviceId !== device);
  if (!device || other !== -1) {
    const e = /** @type {DressedError} */ (new Error("device_mismatch"));
    e.status = 403; e.detail = { index: Math.max(other, 0) };
    throw e;
  }

  // Serialise all writes for this match, and refresh the lease if this
  // caller holds the token. Both happen inside scoring_lease_check because
  // scoring_session has no UPDATE policy by design, and Postgres will not
  // lock a row FOR UPDATE that the UPDATE policy does not admit — doing it
  // from here silently returned no rows and quarantined a live scorer's
  // whole over. See db/02_schema_scoring.sql.
  //
  // The epoch is taken from the first event: a batch is one device's queue,
  // so they share an epoch, and anything that does not is caught per-event
  // below and routed to quarantine.
  const lease = await store.lease(client, matchId, device, events[0].epoch);

  // THE MATCH'S PLAYING CONDITIONS ARE FIXED FIRST (SCRBRD-114, db/61):
  // inside the per-match lock scoring_lease_check() now holds, before the
  // match's first event can be written, the document is resolved from the
  // version in force on the match's start day and frozen. Here, once per
  // batch and outside the per-event savepoints below, so a first event
  // refused and rolled back cannot take the fix with it while the next is
  // written. Only for the device holding the token, with an event of its
  // generation to write. A no-op once fixed, and for a match scored before
  // db/61 (no backfill, D4). Never a refusal (D1).
  if (lease.holds && events.some((ev) => ev.epoch === lease.epoch)) await store.prepare(client, matchId);

  /** @type {AppendResult} */
  const result = { accepted: [], duplicates: [], quarantined: [], conflicts: [], refused: [] };

  // The match as the Laws read it, folded ONCE, on the first event that
  // needs judging, and extended as each event is accepted — so the fifth
  // ball of a batch is judged against the four before it, not against the
  // log as it stood when the request arrived. Safe to hold across the
  // batch because scoring_lease_check above holds the per-match lock.
  /** @type {MatchFold|null} */
  let fold = null;
  const loadFold = async () =>
    new MatchFold((await store.log(client, matchId)).map(fromRow), await store.foldContext(client, matchId));

  /**
   * Steps 1–4 for one event: everything that touches the database. Run by the
   * loop below inside a savepoint, so a value the table refuses refuses this
   * event and not the batch.
   * @param {IncomingEvent} ev  @param {Record<string, any>} cols  columnsFor(ev)
   */
  const writeOne = async (ev, cols) => {
    const colsJson = JSON.stringify(cols);

    // 0b. What this log refuses before anything else, whoever holds the
    //     token: nothing for a fixture; a Pilot Match's names, unknown
    //     slots and free text (pilot-api.mjs, db/151 pilot_event_refusal).
    const screened = store.screen ? await store.screen(client, matchId, ev, cols) : null;
    if (screened) { result.refused.push({ idempotencyKey: ev.idempotencyKey, reason: screened }); return; }

    // 1. idempotency — is this key already stored, and is it THIS event?
    //    A key is one event's identity (newEventId). The same key with the
    //    same content is a retry and costs nothing. The same key with other
    //    content is two events claiming one identity: it is refused and
    //    reported, because answering "duplicate" would tell the device its
    //    ball was recorded when the server kept a different one.
    const known = await store.dedupe(client, matchId, ev.idempotencyKey, colsJson);
    if (known.written) {
      if (known.written.same) result.duplicates.push({ idempotencyKey: ev.idempotencyKey, seq: known.written.seq });
      else result.conflicts.push({ idempotencyKey: ev.idempotencyKey, seq: known.written.seq, reason: "idempotency_conflict" });
      return;
    }
    // ...and the same question of a key already HELD (the store answers both).
    if (known.held && !known.held.same) {
      result.conflicts.push({ idempotencyKey: ev.idempotencyKey, seq: null, reason: "idempotency_conflict" });
      return;
    }
    // The SAME event, held under a stale token and re-sent now, goes on
    // like any other: if this device holds the token it is judged and
    // written live below, exactly as a new ball would be, and writing it
    // closes the held copy as 'superseded' in the same statement (db/37's
    // trigger) — so nobody is later asked to release a ball already in the
    // log. Answering "duplicate" instead would tell the device its ball was
    // recorded while the log still lacked it, and every ball after it would
    // be judged against a log one short.

    // 2. token/epoch/lease gate (the DB RLS enforces this too; we check here to
    //    ROUTE mismatches to quarantine rather than get an opaque RLS failure).
    const authed = lease.holds && ev.epoch === lease.epoch && ev.deviceId === device;
    if (!authed) {
      await store.hold(client, matchId, ev, lease, colsJson);
      result.quarantined.push({
        idempotencyKey: ev.idempotencyKey,
        // db/33: a ball sent at a complete match is held for a person to
        // decide, and says why — not mistaken for a stale token.
        // db/132: and a called-off match likewise, with its own word.
        reason: lease.state === "match_complete" || lease.state === "match_abandoned" ? lease.state
              : lease.found ? "stale_epoch_or_lease" : "no_session",
      });
      return;
    }

    // 3. The Laws. Judged on the event exactly as it will be stored and read
    //    back (fromRow of these columns), so the fold that judges it and the
    //    fold that later replays it see the same thing.
    //
    //    A refusal is PER EVENT, in `refused`, and the rest of the batch is
    //    still judged — not a 4xx for the whole request. A batch is one
    //    phone's offline queue, sent in order and resent until it settles.
    //    A 4xx would leave every event pending, so the phone would send the
    //    same batch, be refused the same way, and never sync again: one
    //    illegal ball at 11:05 would wedge the whole afternoon behind it,
    //    and a handover (which needs an empty outbox) would become
    //    impossible. Per event, the illegal one is named and handed back —
    //    the device holds it for a person (packages/sync) — and the legal
    //    ones after it are judged on their own against the log without it.
    //    Nothing is dropped: every event lands in exactly one bucket.
    if (!fold) fold = await loadFold();
    const candidate = fromRow({ ...cols, idempotency_key: ev.idempotencyKey });
    const why = lawsRefusal(fold.view(), candidate) ?? superOverRefusal(fold.ctx, candidate);
    if (why) { result.refused.push({ idempotencyKey: ev.idempotencyKey, reason: why }); return; }

    // 4. allocate the authoritative seq and insert (RLS WITH CHECK is the final guard)
    const seq = await store.insert(client, matchId, ev, colsJson);

    fold.push({ ...candidate, seq });
    result.accepted.push({ idempotencyKey: ev.idempotencyKey, seq });
  };

  for (const ev of events) {
    const cols = columnsFor(matchId, ev);

    // 0. A VALUE THE RECORD CANNOT HOLD REFUSES THIS EVENT, NOT THE BATCH
    //    (SCRBRD-077). A contact, trajectory or placement outside a column
    //    CHECK used to make the INSERT throw: the whole batch was a 500, and
    //    the device resent it forever — the wedge step 3 exists to prevent.
    //    Two checks, neither holding a copy of a vocabulary:
    //
    //    - At the door, before the database is touched, the placement
    //      vocabularies packages/scoring owns (placement.mjs:
    //      PLACEMENT_SOURCE, PLACEMENT_NULL, CAPTURE_PROFILE), read from
    //      there. A refused value is refused whether or not the device
    //      holds the token: holding it would only move the failure to the
    //      day somebody tried to release it.
    //    - Everything else the table constrains — contact and trajectory,
    //      whose only vocabulary is db/07's CHECK, theta and radius ranges,
    //      a zone, a malformed number — is judged by those CHECKs
    //      themselves: steps 1-4 run in a savepoint, and a CHECK violation
    //      or malformed value (SQLSTATE 23514, class 22) rolls back that
    //      one event and names it. Anything else still fails the request.
    //      An event routed to quarantine meets them only when released
    //      (quarantineRoutes answers value_refused then, not a 500).
    const bad = vocabularyRefusal(cols);
    if (bad) { result.refused.push({ idempotencyKey: ev.idempotencyKey, ...bad }); continue; }
    await client.query("savepoint event_write");
    try {
      await writeOne(ev, cols);
      await client.query("release savepoint event_write");
    } catch (e) {
      const why = valueRefusal(e);
      if (!why) throw e;
      await client.query("rollback to savepoint event_write");
      result.refused.push({ idempotencyKey: ev.idempotencyKey, ...why });
    }
  }
  // Whatever the store adds once the batch is judged (the fixture's
  // second-account line).
  if (store.after) await store.after(client, matchId, lease, result);
  return result;
}

/**
 * Incremental sync / rebuild: everything after `sinceSeq`.
 *
 * Returns raw rows. The caller turns them back into events with fromRow() from
 * @scrbrd/scoring — the inverse of the mapping used on the way in, and the
 * reason a log that made the round trip replays to the same scorecard.
 */
export const EVENT_COLUMNS = `
  seq, epoch, innings, kind, ball_type, value, shot, contact, trajectory, seg, zone,
  striker_id, non_striker_id, bowler_id, dismissed_id, dismissal, idempotency_key,
  scorer_user_id, device_id, client_ts, server_ts, payload,
  theta, radius, placement_source, placement_null, close_position, capture_profile,
  recovered`;   // a ball released from quarantine says so on the way out

/**
 * The log of match $1 after seq $2, as this reader may have it: match_log_seen()
 * (db/262), EVENT_COLUMNS under his own row security, less two things.
 * A reason (db/118): a retirement that is not a dismissal reads "not out" to a
 * reader outside the retiring boy's school, as the public page says it; a
 * bowler change mid-over keeps its reason only for a reader at the bowler's
 * school. And one boy's shots (db/262): once the match is over, where a ball
 * went and how he met it are his, his family's and his side's staff's.
 * The fold reads either alike. EVERY ANSWER THAT CARRIES THE LOG READS THIS.
 * The handover's rebuild (session-routes.mjs) reads EVENT_COLUMNS: it is the
 * scorer's, of a match still being played.
 */
export const LOG_SEEN = `select ${EVENT_COLUMNS} from match_log_seen($1, $2) order by seq`;

/** A held ball's body (`q`) without its shot, for who may not have it once the match is over (db/262). */
const BODY_HELD = `shot_detail_strip(q.body) || jsonb_build_object('payload', shot_detail_strip(q.body -> 'payload'))`;

/**
 * A ball_event row as EVENT_COLUMNS reads it, through pg's default parsers:
 * smallint and integer arrive as numbers, numeric (radius) as a string,
 * timestamptz as a Date, jsonb parsed. fromRow() turns it into an event.
 * @typedef {object} BallEventRow
 * @property {number} seq
 * @property {number} epoch
 * @property {number} innings
 * @property {string} kind
 * @property {string | null} ball_type
 * @property {number | null} value
 * @property {string | null} shot
 * @property {string | null} contact
 * @property {string | null} trajectory
 * @property {number | null} seg
 * @property {string | null} zone
 * @property {string | null} striker_id
 * @property {string | null} non_striker_id
 * @property {string | null} bowler_id
 * @property {string | null} dismissed_id
 * @property {string | null} dismissal
 * @property {string} idempotency_key
 * @property {string} scorer_user_id
 * @property {string} device_id
 * @property {Date} client_ts
 * @property {Date} server_ts
 * @property {Record<string, any>} payload
 * @property {number | null} theta
 * @property {string | null} radius
 * @property {string | null} placement_source
 * @property {string | null} placement_null
 * @property {string | null} close_position
 * @property {string | null} capture_profile
 * @property {boolean} recovered
 */

/**
 * The log after `sinceSeq` (see above: raw rows, for fromRow()).
 * @param {Pool} pool
 * @param {string} secret
 * @param {string | import("../auth/auth.mjs").Principal | undefined} bearer
 *   the Authorization header, as sent — or a pad resume credential's principal
 * @param {string} matchId
 * @param {number} [sinceSeq]
 * @returns {Promise<BallEventRow[]>}  in seq order
 */
export async function readEvents(pool, secret, bearer, matchId, sinceSeq = 0) {
  return runAsPrincipal(pool, secret, bearer, async client => {
    const { rows } = await client.query(
      LOG_SEEN, [matchId, sinceSeq]);
    return rows;
  });
}

/**
 * What a reader is told about the shots of a match that is over (db/262), or
 * null while nothing is held from him. `boys`: the batters whose own shots he
 * has. `side` and `bowlers`: an innings' chart, and where each bowler who is
 * his to read was hit, as how many scoring shots went to each sector; one that
 * would be nearly one batter's is `held`.
 * @param {Pool} pool @param {string} secret
 * @param {string | import("../auth/auth.mjs").Principal | undefined} bearer
 * @param {string} matchId @param {BallEventRow[]} rows  the log as he was sent it
 * @returns {Promise<{boys: string[], side: ShotChart[], bowlers: (ShotChart & {bowler: string})[]} | null>}
 */
export async function readShotsHeld(pool, secret, bearer, matchId, rows) {
  if (!rows.some((r) => r.kind === KIND.BALL)) return null;
  return runAsPrincipal(pool, secret, bearer, async (client) => {
    const seqs = (await client.query(`select shot_detail_balls($1) as seqs`, [matchId])).rows[0]?.seqs ?? null;
    if (seqs === null) return null;
    const { rows: bat } = await client.query(
      `select distinct striker_id from ball_event_live where match_id = $1 and kind = 'ball' and striker_id is not null and seq = any ($2::int[])`, [matchId, seqs]);
    const { rows: told } = await client.query(`select innings, bowler_id, sector, shots from shot_sectors_over($1)`, [matchId]);
    /** @type {Map<string, any>} */ const charts = new Map();
    for (const r of told) {
      const key = `${r.innings}:${r.bowler_id ?? ""}`;
      const c = charts.get(key) ?? { innings: r.innings, ...(r.bowler_id ? { bowler: r.bowler_id } : {}), held: r.sector == null, sectors: [] };
      if (r.sector != null) c.sectors.push({ sector: r.sector, shots: r.shots });
      charts.set(key, c);
    }
    const all = [...charts.values()];
    return {
      boys: bat.map((r) => r.striker_id),
      side: all.filter((c) => !c.bowler), bowlers: all.filter((c) => c.bowler),
    };
  });
}
/** @typedef {{innings: number, held: boolean, sectors: {sector: number, shots: number}[]}} ShotChart */

/**
 * How to fold this match (matchFoldContext()), as the caller reads the
 * fixture — for the events read, so a reader that folds the log (the pad,
 * the Match Centre) folds it as the server does.
 * @param {Pool} pool @param {string} secret
 * @param {string | import("../auth/auth.mjs").Principal | undefined} bearer
 * @param {string} matchId
 */
export async function readFoldContext(pool, secret, bearer, matchId) {
  return runAsPrincipal(pool, secret, bearer, (client) => matchFoldContext(client, matchId));
}

/**
 * How many of this device's events the server holds for review on this
 * match, not yet released or discarded (SCRBRD-089). The device is the
 * principal's (app_device_id(), set by runAsPrincipal from the token or the
 * pad's resume credential), and the rows are whatever the caller's own
 * policies let him read — so an approver, who can read every held row, is
 * still told only this device's.
 * @param {Pool} pool @param {string} secret
 * @param {string | import("../auth/auth.mjs").Principal | undefined} bearer  a header, or a principal (who(req))
 * @param {string} matchId
 * @returns {Promise<number>}
 */
export async function quarantinedHere(pool, secret, bearer, matchId) {
  return runAsPrincipal(pool, secret, bearer, async (client) => {
    const { rows } = await client.query(
      `select count(*)::int as n
         from ball_event_quarantine
        where match_id = $1 and resolved_at is null and device_id = app_device_id()`, [matchId]);
    return rows[0]?.n ?? 0;
  });
}

// ── Routes ──
/** @param {RouteDeps} deps @returns {Record<string, IdHandler>}  both are /matches/:id/events */
export function eventRoutes({ pool, secret }) {
  return {
    // POST /matches/:id/events  { events: [...], sentAt? }
    append: async (req, res) => {
      try {
        // who(): a pad resume credential's principal (its match, its device)
        // when the dispatcher verified one, else the Authorization header.
        const out = await appendEvents(pool, secret, who(req), req.params.id, req.body?.events || [], req.body?.sentAt);
        res.json(out);
      } catch (/** @type {any} */ e) {
        const early = padNotOpenBody(e);
        if (early) return res.status(409).json(early);
        // 42501: the database refused the caller (no scoring.edit here). Every
        // other route in this file answers that 403 not_permitted; this one
        // answered 500 and logged it as unexpected.
        if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
        if (!e.status) console.error("append →", safeErr(e));
        res.status(e.status || 500).json({ error: e.code || e.message });
      }
    },
    // GET /matches/:id/events?since=seq
    //
    // `quarantined` (SCRBRD-089): how many events THIS device sent that the
    // server holds for review, unresolved — so a pad that reloads can still
    // say "For review N" (the count used to live only in the memory of the
    // session that sent them). Read under the caller's own policies, nothing
    // widened: a scorer reads his own quarantined rows (db/17
    // quarantine_read_own), a pad resume credential those of its own match
    // (db/50 pad_scope_select); the device is the principal's, never the
    // request's. A caller who can read none gets 0.
    list: async (req, res) => {
      try {
        const principal = who(req);
        const since = Number(req.query?.since || 0);
        const rows = await readEvents(pool, secret, principal, req.params.id, since);
        const quarantined = await quarantinedHere(pool, secret, principal, req.params.id);
        // How to fold it (SCRBRD-113): the fixture's start and format, so
        // every reader of the log folds it as the server does.
        const fold = await readFoldContext(pool, secret, principal, req.params.id);
        // The whole log of a match that is over: what is held of it (db/262).
        const shots = since ? null : await readShotsHeld(pool, secret, principal, req.params.id, rows);
        res.json({ matchId: req.params.id, events: rows, quarantined, fold, ...(shots ? { shots } : {}) });
      } catch (/** @type {any} */ e) {
        if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
        res.status(e.status || 500).json({ error: e.code || e.message });
      }
    },
  };
}


/**
 * Amending a completed match.
 *
 * Both handlers do what every write path here does: as little as possible. The
 * INSERT policy on scoring_amendment decides who may ask, and
 * scoring_amendment_decide() checks the approver's authority — and that they
 * are not the requester — before it appends anything. A check in JavaScript
 * would be a second opinion that can drift from the one that runs.
 *
 * AN APPROVED AMENDMENT MEETS THE LAWS (SCRBRD-076), in the release route's
 * order: scoring_amendment_decide() inside a SAVEPOINT decides WHO, and takes
 * the live path's per-match lock before it appends (db/38); the log up to the
 * void is folded and the void judged as it was stored; a refusal rolls the
 * savepoint back — no void, the request still pending — and says why in
 * words. See amendmentRefusal() for which Laws those are.
 */

/**
 * The Laws an amendment's void is judged by: lawsRefusal(), less the one rule
 * that is about live undo and not about the log.
 *
 * An amendment is a correction to a match — usually a COMPLETED one — filed by
 * one person and approved by another (scoring.amend.request, then
 * scoring.amend.approve, never the same person: db/02, db/24). Its void names
 * an OLDER delivery; that is the whole point of it. lawsRefusal() refuses any
 * void but the latest event that still counts (`void_not_latest`), because on
 * the pad an undo is last-in, first-out and anything older "needs an
 * amendment" — its own words. Applied here that rule would refuse every
 * amendment there is. So it is the one refusal an amendment is exempt from;
 * lawsRefusal() itself is not bent, and the live path still enforces it.
 *
 * Every other void rule stands: the target must be an event of this match, in
 * the innings the void is filed under, not a void, not already undone, and not
 * an `innings_start` — voiding the start of an innings leaves its balls with no
 * batting side, squad or overs, and an amendment can only void, never write the
 * replacement, so that is never a correction. In practice the SQL function
 * answers all but the last first, with its own reason (no_such_live_delivery);
 * `void_foundation` is the one the Laws add.
 *
 * This leans on voidRefusal() (packages/scoring/src/laws.mjs) asking the LIFO
 * question LAST — every other void rule is checked before `void_not_latest` is
 * returned, so an exemption from it cannot excuse anything else. The walk
 * (tools/smoke-amend.mjs) approves a non-latest void and refuses an
 * innings_start one, and fails if that order ever changes.
 *
 * What an amendment does to the events AFTER its target: the fold replays them
 * as it always has, and since Kameel's decision of 28 Oct 2026 (the Laws
 * audit Q5, F4) the route re-judges who faced each ball after it in its
 * innings and SQL reads that (rejudge.mjs, db/121). A wicket voided under the
 * batter who came in for it is still the fold's to read; nothing re-judges
 * the batters event that followed it.
 *
 * @param {import("@scrbrd/scoring").MatchView} match  the fold of the log before the void
 * @param {import("@scrbrd/scoring").LogEvent} voidEv  the void, as stored
 * @returns {import("@scrbrd/scoring").Refusal | null}
 */
function amendmentRefusal(match, voidEv) {
  const why = lawsRefusal(match, voidEv);
  // Taking an innings' opening back before play is the pen's own Undo, never an amendment.
  const target = (match.events ?? []).flat().find((e) => e?.id != null && e.id === /** @type {any} */ (voidEv).target);
  if (why === null && target?.kind === KIND.INNINGS_START) return REFUSAL.VOID_FOUNDATION;
  return why === REFUSAL.VOID_NOT_LATEST ? null : why;
}

/** An older request says only that a ball was wrong. Taking it out alone is approved where nothing else moves. */
const ASK_AGAIN = "Other balls or figures would move with this ball, and the request does not say what it should have been. "
  + "Decline it, and ask for the correction again from the Match Centre";

/**
 * What a correction says the ball was, checked (db/224): the whole ball
 * (correction.mjs replacementFor()), "never bowled", or null where the request
 * says neither. Throws what is wrong with it.
 * @param {any} body  @param {any} was  the ball as it stands
 * @returns {{replacement?: any, neverBowled?: true} | null}
 */
export function askedOf(body, was) {
  if (body?.neverBowled === true) return { neverBowled: true };
  const says = body?.ball;
  if (says == null) return null;
  const bad = (/** @type {string} */ code) => Object.assign(new Error(code), { status: 400 });
  if (typeof says !== "object" || was?.kind !== KIND.BALL) throw bad("ball_unknown");
  if (!/** @type {unknown[]} */ (Object.values(BALL_TYPE)).includes(says.type)) throw bad("ball_type_unknown");
  if (!Number.isInteger(says.value) || says.value < 0 || says.value > 7) throw bad("ball_value_unknown");
  const dismissal = says.dismissal == null ? null : normaliseDismissal(says.dismissal);
  if ((says.type === BALL_TYPE.WICKET) !== (dismissal != null) && says.type !== BALL_TYPE.WIDE && says.type !== BALL_TYPE.NO_BALL) throw bad("dismissal_unknown");
  const text = (/** @type {unknown} */ v) => (typeof v === "string" && v.trim() && v.length <= 120 ? v.trim() : null);
  return { replacement: replacementFor(was, {
    type: says.type, value: says.value, dismissal, dismissed: text(says.dismissed), fielder: text(says.fielder),
    outAt: RUN_OUT_ENDS.has(says.outAt) ? says.outAt : null, nbRuns: NB_RUNS_VALUES.has(says.nbRuns) ? says.nbRuns : null,
    nbType: NB_TYPES.has(says.nbType) ? says.nbType : null, boundary: says.boundary === false ? false : null,
  }) };
}

/**
 * What approving a correction writes, over the log as it is: the voids and the
 * rows as they then stand, or why it cannot be, in words (correction.mjs).
 * @param {any[]} rows  the match's log, in order  @param {import("@scrbrd/scoring").FoldContext} ctx
 * @param {{target: string, asked: any, id?: string}} o
 * @returns {{ok: true, voids: any[], rows: any[], head: number} | {ok: false, reason: string, law?: string, text: string, choices?: {id: string, name: string}[]}}
 */
export function correctionOf(rows, ctx, { target, asked, id = "ask" }) {
  const events = rows.map(fromRow);
  const law = amendmentRefusal(new MatchFold(events, ctx).view(), /** @type {any} */ ({ kind: KIND.VOID, target, innings: events.find((e) => e.id === target)?.innings ?? 0 }));
  if (law) return { ok: false, reason: "laws_refused", law, text: REFUSAL_TEXT[law] ?? law };
  const sent = standing(events).find((s) => s.ev.id === target)?.ev;
  // A scorebook's summary is the whole of its innings: taken out so the book can be read again, it moves no ball.
  if (asked == null && sent?.kind === KIND.INNINGS_SUMMARY) {
    const voids = [{ innings: sent.innings ?? 0, target, neverBowled: true }];
    return { ok: true, voids, rows: standingRows(rows, ctx, correctionVoids(/** @type {any} */ (voids), `amendment:${id}`, "amendment")), head: Number(rows[rows.length - 1].seq) };
  }
  const plan = planCorrection(events, ctx, { target, ...(asked ?? { neverBowled: true }) });
  // Nothing else moves: each innings' plan is the one an earlier correction already left.
  const left = (/** @type {number} */ i) => /** @type {any} */ (events.filter((e) => /** @type {any} */ (e).plan != null && (e.innings ?? 0) === i).pop())?.plan ?? { patch: {}, skip: [] };
  const same = (/** @type {any} */ p) => JSON.stringify([Object.entries(p.patch).filter(([k]) => k !== target), p.skip]);
  const plain = plan.ok && plan.voids.every((v) => same(v.plan) === same(left(v.innings)));
  // A fair ball with others bowled after it: taking it out moves their places in the over, and it may only have been another ball.
  const log = standing(events), at = log.findIndex((s) => s.ev.id === target), was = log[at]?.ev;
  const fair = was?.kind === KIND.BALL && isFairBall(was) && log.slice(at + 1).some((s) => s.ev.kind === KIND.BALL && s.ev.innings === was.innings);
  if (asked == null && (fair || !plain)) return { ok: false, reason: "moves_the_overs", text: ASK_AGAIN };
  if (!plan.ok) {
    const { law: why, choices } = /** @type {any} */ (plan);
    return { ok: false, reason: why ? "laws_refused" : plan.why, ...(why ? { law: why } : {}), text: plan.text, ...(choices ? { choices } : {}) };
  }
  // A plan that says nothing is written only where it takes an earlier one's place.
  const said = new Set(events.filter((e) => /** @type {any} */ (e).plan != null).map((e) => e.innings ?? 0));
  const voids = plan.voids.map(({ plan: p, ...v }) => (said.has(v.innings) || Object.keys(p.patch).length || p.skip.length ? { ...v, plan: p } : v));
  return { ok: true, voids, rows: standingRows(rows, ctx, correctionVoids(/** @type {any} */ (voids), `amendment:${id}`, "amendment")), head: Number(rows[rows.length - 1].seq) };
}

/**
 * scoring_amendment_decide()'s row (db/38). `void_key` is the void it wrote,
 * on an approval that succeeded.
 * @typedef {object} AmendmentDecision
 * @property {boolean} ok
 * @property {string | null} reason
 * @property {string | null} [void_key]
 */

/**
 * `onChange` (GA-I36 N2): told `{k: "match", id}` once an approval that wrote
 * a void has committed, so the public page's cache for that fixture drops at
 * once instead of at its TTL (server.mjs passes it through afterCommit, as
 * the publication route's is). A decline, a refusal and a request change no
 * log, and tell nobody. Screens learn of the void on their next poll: there
 * is no push (Kameel, 8 Oct; realtime/realtime.mjs's hub is not mounted).
 * @param {RouteDeps & {onChange?: (note: {k: string, id: string}) => void}} deps
 * @returns {Record<string, IdHandler>}  /matches/:id/amendments, /amendments/:id/decide
 */
export function amendmentRoutes({ pool, secret, onChange }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  /** @param {(req: IdRequest) => Promise<unknown>} fn @returns {IdHandler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };
  return {
    // POST /matches/:id/amendments { targetKey, reason, ball? | neverBowled?, facedNext? }
    //   → { id, state } | { ok: false, reason, text, choices? }   (nothing asked: choices are who may have faced next)
    request: handle(async (req) => {
      const targetKey = (req.body?.targetKey || "").trim();
      const reason = (req.body?.reason || "").trim();
      if (!targetKey) throw err("target_required");
      if (!reason) throw err("reason_required");
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        // db/224: what the ball should have been, tried over the log as it is, so
        // whoever asks hears at once what cannot be, and says who faced next
        // where the change leaves that uncertain. Nothing is told to anybody.
        /** @type {any} */ let asked = null;
        if (req.body?.ball != null || req.body?.neverBowled === true) {
          const { rows: log } = await client.query(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [req.params.id]);
          const was = standing(log.map(fromRow)).find((s) => s.ev.id === targetKey)?.ev;
          if (!was) return { ok: false, reason: "no_such_live_delivery", text: "That ball is not in the scorecard as it stands" };
          asked = askedOf(req.body, was);
          if (asked && typeof req.body?.facedNext === "string") asked.facedNext = req.body.facedNext;
          const can = correctionOf(log, await matchFoldContext(client, req.params.id), { target: targetKey, asked });
          if (!can.ok) return can;
          // Only an answer that was needed is kept.
          if (asked?.facedNext && correctionOf(log, await matchFoldContext(client, req.params.id), { target: targetKey, asked: { ...asked, facedNext: null } }).ok) delete asked.facedNext;
        }
        // school_id comes from the MATCH, not the payload: the policy anchors
        // on it, and a request that names its own tenant is one that can be
        // filed against the wrong school.
        const { rows } = await client.query(
          `insert into scoring_amendment (match_id, school_id, target_key, reason, requested_by, asked)
           select $1, m.school_id, $2, $3, app_user_id(), $4::jsonb
             from match m where m.id = $1
           returning id, state`,
          [req.params.id, targetKey, reason, asked ? JSON.stringify(asked) : null]);
        if (!rows.length) throw err("not_permitted", 403);
        return { id: rows[0].id, state: rows[0].state };
      });
    }),
    // POST /amendments/:id/decide { approve, note? }
    //   → { ok: true, void_key } | { ok: false, reason }
    //   | { ok: false, reason: "laws_refused", law, text }   (nothing written; still pending)
    decide: handle(async (req) => {
      const approve = req.body?.approve === true;
      /** @type {string | null} the match a void was written to, once it stood */
      let changed = null;
      const answer = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        await client.query("savepoint amendment_decide");
        const { rows } = await client.query(
          `select * from scoring_amendment_decide($1, $2, $3)`,
          [req.params.id, approve, req.body?.note ?? null]);
        /** @type {AmendmentDecision} */
        const out = rows[0] ?? { ok: false, reason: "no_result" };
        if (!approve || !out.ok) { await client.query("release savepoint amendment_decide"); return out; }

        // His to approve. Taken back, and done again with what the correction
        // writes worked out first (db/224): the ball as it should have been in
        // the old one's place, and what keeps every other ball as it was bowled.
        // scoring_amendment_plan() takes the match's lock and refuses a log that
        // has moved since it was read, so it is read again.
        for (let tries = 0; tries < 4; tries++) {
          await client.query("rollback to savepoint amendment_decide");
          const { rows: am } = await client.query(`select match_id, target_key, asked from scoring_amendment where id = $1`, [req.params.id]);
          const matchId = am[0]?.match_id;
          const { rows: log } = await client.query(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [matchId]);
          // The approver cannot read the log they would be amending. Nothing
          // can be judged, so nothing is written.
          if (!log.length) return { ok: false, reason: "not_permitted" };
          const can = correctionOf(log, await matchFoldContext(client, matchId), { target: am[0].target_key, asked: am[0].asked, id: req.params.id });
          if (!can.ok) return can;
          const { rows: planned } = await client.query(`select scoring_amendment_plan($1, $2, $3::jsonb, $4::jsonb) as ok`,
            [req.params.id, can.head, JSON.stringify(can.voids), JSON.stringify(can.rows)]);
          if (planned[0]?.ok !== true) continue;
          const { rows: done } = await client.query(`select * from scoring_amendment_decide($1, true, $2)`, [req.params.id, req.body?.note ?? null]);
          if (done[0]?.ok) { changed = matchId; await client.query("release savepoint amendment_decide"); }
          return done[0] ? { ...done[0], ...(done[0].ok ? { rejudged: can.rows.length } : {}) } : { ok: false, reason: "no_result" };
        }
        return { ok: false, reason: "log_moved", text: "The match is being scored while this is decided. Try again in a moment" };
      });
      // Committed (runAsPrincipal has returned): the public entry drops now.
      if (changed) onChange?.({ k: "match", id: String(changed).toLowerCase() });
      return answer;
    }),
  };
}


/**
 * The columns a held ball would be written with: the row the live path would
 * have written. A wide or a no-ball's wicket and a wicket's dismissal are
 * normalised as on the live path (the Laws judge the rest). columnsFor(), the
 * one mapping, so the event's own innings (in its payload) wins over the
 * envelope's. This used to take the envelope's — which the web pad always
 * sends as 0 — so a held second-innings ball was released into the first:
 * refused as innings_closed if that innings was sealed, written into it if
 * not. The same object is what the held copy's fingerprint was taken over, so
 * a resend matches. Throws `dismissal_unknown` (400) for a wicket whose
 * dismissal is no recognised kind; `lenient` keeps it as sent instead (for a
 * reader comparing, not writing: the second-account review).
 * @param {string} matchId @param {any} body  the held envelope
 * @param {{lenient?: boolean}} [o]
 * @returns {Record<string, any>}
 */
export function heldColumns(matchId, body, { lenient = false } = {}) {
  const payload = { ...(body?.payload || {}) };
  if ((payload.kind ?? "ball") === "ball" && (payload.type === "Wd" || payload.type === "Nb") && payload.dismissal != null) {
    payload.dismissal = normaliseDismissal(payload.dismissal) ?? payload.dismissal;
  }
  if ((payload.kind ?? "ball") === "ball" && payload.type === "W") {
    const d = normaliseDismissal(payload.dismissal);
    if (!d && !lenient) { const e = /** @type {DressedError} */ (new Error("dismissal_unknown")); e.status = 400; e.detail = { value: payload.dismissal ?? null }; throw e; }
    if (d) payload.dismissal = d;
  }
  return columnsFor(matchId, { ...body, payload });
}

/** The words of a release the alignment refuses (TWO_PHONES R5.2). */
const RELEASE_REFUSAL_TEXT = {
  pen_has_this_ball: "The pen has a ball here: set it aside, or ask for an amendment.",
  not_a_ball: "This is not a ball the pen missed (a change of bowler or batters, or a ball its own phone undid): set it aside.",
};

/**
 * quarantine_resolve()'s row (db/37). `seq` is where an accepted ball was
 * written.
 * @typedef {object} QuarantineResolution
 * @property {boolean} ok
 * @property {string | null} reason
 * @property {number | null} [seq]
 */

/**
 * The way out of quarantine. See db/14_quarantine_release.sql and
 * db/37_quarantine_loose_ends.sql.
 *
 * Listing is the table's own read policy (scoring.correct over the match).
 * Resolving goes through quarantine_resolve(), which checks its own authority
 * — scoring.amend.approve, and not the submitting scorer. The columns an
 * accepted ball is written with are produced HERE by toRow(), the same mapper
 * the live path uses, so a released delivery and a live one can never be two
 * different readings of the same event.
 *
 * A RELEASED BALL MEETS THE LAWS, the same function as a live one
 * (SCRBRD-071). It used to be written with no judgement at all: a held ball
 * from a bowler bowling his second over running, or one delivered after the
 * match was decided, went straight into the log on an approver's click. SQL
 * cannot run lawsRefusal(), so the order is:
 *
 *   1. quarantine_resolve() inside a SAVEPOINT. It decides WHO may release —
 *      a caller it refuses learns nothing about the match from a Laws verdict
 *      — and takes the live path's per-match lock, held to our commit, before
 *      it writes the ball at the next seq.
 *   2. The log up to that seq is folded (MatchFold, the live path's fold) and
 *      lawsRefusal() is asked about the row exactly as it was stored.
 *   3. Refused: ROLLBACK TO the savepoint. Nothing was written, the held row
 *      is still open, and the answer says why in words. The person deciding
 *      then has two honest choices, both theirs to make: discard it, or leave
 *      it held until the log changes (a bowler named, a batter in) and try
 *      again. Neither is taken for them.
 *
 * `onChange` (GA-I36 N2): as amendmentRoutes' — told `{k: "match", id}` once
 * a release that wrote a ball has committed. A discard writes no ball.
 * @param {RouteDeps & {onChange?: (note: {k: string, id: string}) => void}} deps
 * @returns {Record<string, IdHandler>}  /matches/:id/quarantine, /quarantine/:id/resolve
 */
export function quarantineRoutes({ pool, secret, onChange }) {
  /** @param {(req: IdRequest) => Promise<unknown>} fn @returns {IdHandler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };
  return {
    // GET /matches/:id/quarantine  — unresolved first, oldest first
    list: handle(async (req) => runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
      const { rows } = await client.query(
        `with d as materialized (select shot_detail_balls($1) as seqs)
           select q.id, q.match_id, q.submitted_epoch, q.current_epoch, q.scorer_user_id, u.name as scorer_name,
                q.device_id, q.idempotency_key,
                case when d.seqs is null then q.body else ${BODY_HELD} end as body,
                q.quarantined_at, q.resolved_at, q.resolution
           from ball_event_quarantine q
          cross join d
           left join app_user u on u.id = q.scorer_user_id
          where q.match_id = $1 and q.kind <> 'check'
          order by (q.resolved_at is not null), q.quarantined_at, q.id`, [req.params.id]);
      return { rows };
    })),
    // POST /quarantine/:id/resolve { accept, note? }
    //   → { ok: true, seq } | { ok: false, reason }
    //   | { ok: false, reason: "laws_refused", law, text }   (nothing written; still held)
    resolve: handle(async (req) => {
      const accept = req.body?.accept === true;
      /** @type {string | null} the match a released ball was written to, once it stood */
      let changed = null;
      const answer = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        // The row is read under RLS first: a caller who may not see it may not
        // resolve it, and the function then applies the stricter rule.
        const { rows: q } = await client.query(
          `select match_id, body from ball_event_quarantine where id = $1`, [req.params.id]);
        if (!q.length) { const e = /** @type {DressedError} */ (new Error("no_such_quarantine")); e.status = 404; throw e; }
        // The row the live path would have written (heldColumns()).
        const row = accept ? heldColumns(q[0].match_id, q[0].body) : null;
        // The two books lined up (second-account.mjs), read before anything
        // is written: whether the pen has a ball where this one goes, and the
        // pen's ball it is compared with. The client's word for either is
        // not taken (the red-team's F1 and F5).
        const accounts = await readAccounts(client, q[0].match_id);
        const counterpart = rowOf(accounts, req.params.id)?.counterparts[String(req.params.id)] ?? null;
        await client.query("savepoint quarantine_release");
        // A released ball may be the match's first (every live one held):
        // its playing conditions are fixed before it is written, as the live
        // path fixes them (SCRBRD-114, db/61). Rolled back with the release
        // if the Laws refuse it.
        if (accept) await fixMatchConditions(client, q[0].match_id);
        let rows;
        try {
          // db/136: the pen's ball it was compared with, from the server's
          // own alignment (null: the pen has no ball here).
          ({ rows } = await client.query(
            `select * from quarantine_resolve($1, $2, $3, $4, $5)`,
            [req.params.id, accept, row ? JSON.stringify(row) : null, req.body?.note ?? null, counterpart]));
        } catch (e) {
          // A held ball carrying a value the table cannot hold (SCRBRD-077).
          // The live path refuses one when it writes it; a ball held under a
          // stale token is held before any column CHECK runs, so the first
          // CHECK it meets is this INSERT. Nothing written, still held, and
          // the reason in words — not a 500.
          const bad = valueRefusal(e);
          if (!bad) throw e;
          await client.query("rollback to savepoint quarantine_release");
          return { ok: false, reason: "value_refused", value: bad.reason, text: REFUSAL_TEXT[bad.reason] ?? bad.reason };
        }
        /** @type {QuarantineResolution} */
        const out = rows[0] ?? { ok: false, reason: "no_result" };
        if (!accept || !out.ok) { await client.query("release savepoint quarantine_release"); return out; }

        // Who may release was the function's to say, first. Now WHAT may be
        // released (TWO_PHONES R5.2): only a ball the pen has none at the
        // place of. A ball the pen also has would be counted twice; a change
        // of bowler or batters at the live end would re-credit the pen's next
        // balls. Refused: nothing written, still held.
        const notThis = releaseRefusal(accounts, req.params.id);
        if (notThis) {
          await client.query("rollback to savepoint quarantine_release");
          return { ok: false, reason: notThis, text: RELEASE_REFUSAL_TEXT[notThis] };
        }

        // Written, under the lock. Now the Laws, over the log it landed on.
        /** @type {{ rows: BallEventRow[] }} */
        const { rows: log } = await client.query(
          `select ${EVENT_COLUMNS} from ball_event where match_id = $1 and seq <= $2 order by seq`,
          [q[0].match_id, out.seq]);
        const released = log.find((r) => r.seq === out.seq);
        // `out.seq` is a number wherever `released` was found: it equals that
        // row's seq, a NOT NULL integer. (quarantine_resolve() answers an
        // accepted release with the seq it wrote; its only ok row without
        // one is a rejection, returned above.)
        const ctx = await matchFoldContext(client, q[0].match_id);
        const why = released
          ? lawsRefusal(new MatchFold(log.filter((r) => r.seq < /** @type {number} */ (out.seq)).map(fromRow), ctx).view(), fromRow(released))
            ?? superOverRefusal(ctx, fromRow(released))
          // The approver cannot read the log they would be adding to. Nothing
          // can be judged, so nothing is written.
          : "log_unreadable";
        if (why) {
          await client.query("rollback to savepoint quarantine_release");
          return why === "log_unreadable"
            ? { ok: false, reason: "not_permitted" }
            : { ok: false, reason: "laws_refused", law: why, text: REFUSAL_TEXT[why] ?? why };
        }
        await client.query("release savepoint quarantine_release");
        changed = q[0].match_id;
        return out;
      });
      if (changed) onChange?.({ k: "match", id: String(changed).toLowerCase() });
      return answer;
    }),
  };
}


/**
 * The corrections on a match, as a list (GA-I36 N1). Until this there were
 * only the request and the decision: no screen could show what was waiting.
 *
 * NOTHING HERE WIDENS A READ. Every row comes through a policy that exists:
 * `scoring_amendment` under scoring_amendment_read (the requester, an
 * approver over the match, `audit.read`) and `ball_event_quarantine` under
 * its three (scoring.correct, the approver, the submitting scorer). A reader
 * none of them admits gets two empty lists, which is the same answer as a
 * match with nothing waiting; the public never reaches this route.
 *
 * The reason is returned with every amendment row the policy returns: the
 * policy is exactly D9's audience for it. The requester is a role word on the
 * screen ("the scorer"); his name is returned only to a reader who may decide
 * the match (`requesterName`), and only where app_user lets that reader see
 * it. `canDecide` is a courtesy for drawing the buttons: the decide and
 * resolve functions check their own authority, and refuse the requester or
 * the submitting scorer whatever this says.
 *
 *   GET /api/matches/:id/corrections → {mayAsk, amendments: [...], held: [...]}
 *   GET /api/corrections             → {matches: [{matchId, amendments, held, oldest}]}
 *       every match with something open that the reader's policies show
 *       him: the To-resolve screen's O7 row (counts only, never a reason or
 *       a name).
 * @param {RouteDeps} deps @returns {{forMatch: IdHandler, open: Handler}}
 */
export function correctionRoutes({ pool, secret }) {
  /** @param {any} e @param {ApiResponse} res */
  const fail = (e, res) => {
    if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
    if (e.code === "22P02") return res.status(404).json({ error: "not_found" });
    res.status(e.status || 500).json({ error: e.code || e.message });
  };
  /** May this reader decide the row's match? (the approval capability, as the policies ask it) @param {string} t */
  const decides = (t) => "app_can('scoring.amend.approve', " + t + ".school_id, match_team(" + t + ".match_id), NULL, " + t + ".match_id)";
  return {
    forMatch: async (req, res) => {
      try {
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const { rows: a } = await client.query(
            `with d as materialized (select shot_detail_balls($1) as seqs)
           select a.id, a.target_key, a.reason,
                    -- db/262: its replacement is the whole ball, his shot too (askedOf()), so a coach who asked is not sent that back
                    case when d.seqs is null then a.asked else shot_detail_strip(a.asked) end as asked, a.state, a.requested_at, a.decided_at, a.decided_note, a.applied_key,
                    (a.requested_by = app_user_id()) as mine,
                    (a.requested_by <> app_user_id() and ${decides("a")}) as can_decide,
                    case when ${decides("a")} then u.name end as requester_name,
                    b.innings as target_innings, b.seq as target_seq, b.kind as target_kind
               from scoring_amendment a
              cross join d
               left join app_user u on u.id = a.requested_by
               left join ball_event b on b.match_id = a.match_id and b.idempotency_key = a.target_key
              where a.match_id = $1
              order by (a.state <> 'pending'), a.requested_at desc, a.id`, [req.params.id]);
          const { rows: h } = await client.query(
            `with d as materialized (select shot_detail_balls($1) as seqs)
           select q.id, case when d.seqs is null then q.body else ${BODY_HELD} end as body, q.quarantined_at, q.submitted_epoch, q.current_epoch,
                    (q.scorer_user_id = app_user_id()) as mine,
                    (q.scorer_user_id <> app_user_id() and ${decides("q")}) as can_decide
               from ball_event_quarantine q
              cross join d
              where q.match_id = $1 and q.resolved_at is null and q.kind <> 'check'
              order by q.quarantined_at, q.id`, [req.params.id]);
          const may = (await client.query(`select scoring_amend_asks($1) as asks`, [req.params.id])).rows[0];
          return {
            mayAsk: may?.asks === true,   // db/225: the scorer, and a coach who scored it
            amendments: a.map((r) => ({
              id: r.id, targetKey: r.target_key, reason: r.reason, asked: r.asked ?? null, state: r.state,
              requestedAt: r.requested_at, decidedAt: r.decided_at, decidedNote: r.decided_note, appliedKey: r.applied_key,
              mine: r.mine === true, canDecide: r.can_decide === true,
              ...(r.requester_name ? { requesterName: r.requester_name } : {}),
              target: r.target_seq == null ? null : { innings: r.target_innings, seq: r.target_seq, kind: r.target_kind },
            })),
            held: h.map((r) => ({
              id: r.id, event: r.body?.payload ?? null, heldAt: r.quarantined_at,
              submittedEpoch: r.submitted_epoch, currentEpoch: r.current_epoch,
              mine: r.mine === true, canDecide: r.can_decide === true,
            })),
          };
        });
        res.json({ matchId: req.params.id, ...out });
      } catch (/** @type {any} */ e) { fail(e, res); }
    },
    open: async (req, res) => {
      try {
        const rows = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select match_id, sum(a)::int as amendments, sum(h)::int as held, min(at) as oldest from (
             select match_id, 1 as a, 0 as h, requested_at as at from scoring_amendment where state = 'pending'
             union all
             select match_id, 0, 1, quarantined_at from ball_event_quarantine where resolved_at is null and kind <> 'check'
           ) x group by match_id order by min(at), match_id`)).rows);
        res.json({ matches: rows.map((r) => ({ matchId: r.match_id, amendments: r.amendments, held: r.held, oldest: r.oldest })) });
      } catch (/** @type {any} */ e) { fail(e, res); }
    },
  };
}

/**
 * The squad route's refusals that need no database, in its codes, in the
 * order it asks them; null when the body is a sheet it may try to write.
 * Pure, so it is proved under plain node (squad-route.test.mjs).
 * @param {unknown} side @param {unknown} players @returns {string | null}
 */
export function checkSquadBody(side, players) {
  if (side !== "home" && side !== "away") return "side_must_be_home_or_away";
  if (!Array.isArray(players) || !players.length) return "players_required";
  const ids = players.map((/** @type {any} */ p) => p?.playerId);
  if (ids.some((id) => !id)) return "player_id_required";
  if (new Set(ids).size !== ids.length) return "duplicate_player";
  // captain and keeper are true or false, or absent: anything else is a
  // client that means something this route cannot read, never "false".
  for (const k of ["captain", "keeper"]) {
    if (players.some((/** @type {any} */ p) => p?.[k] !== undefined && typeof p?.[k] !== "boolean")) return `${k}_must_be_true_or_false`;
  }

  // The batting order. Checked here as well as in the database because
  // the constraint violation names a column and an index; a coach needs
  // to be told which position is doubled up, before anything is written.
  const orders = [];
  for (const p of players) {
    if (p?.battingNo == null) continue;    // a reserve, or not placed yet
    const n = Number(p.battingNo);
    if (!Number.isInteger(n) || n < 1 || n > 11) return "batting_no_must_be_1_to_11";
    orders.push(n);
  }
  if (new Set(orders).size !== orders.length) return "duplicate_batting_no";
  // A twelfth man does not bat. Naming one at number six is a mis-tick
  // rather than a plan, and it is cheaper to refuse than to explain later
  // why the scorecard has twelve names in the order.
  if (players.some((p) => p?.twelfth === true && p?.battingNo != null)) {
    return "twelfth_man_has_no_batting_no";
  }
  // The captain and the keeper for the day (db/192): each a boy on this
  // sheet, one of each at most, and never the twelfth man, who does not
  // play. The database holds the same rule (two CHECKs and two partial
  // unique indexes); said here first so a coach is told in words.
  if (players.filter((p) => p?.captain === true).length > 1) return "one_captain";
  if (players.filter((p) => p?.keeper === true).length > 1) return "one_keeper";
  if (players.some((p) => p?.twelfth === true && (p?.captain === true || p?.keeper === true))) {
    return "twelfth_man_cannot_captain_or_keep";
  }
  return null;
}

/**
 * sheet_captain_set()'s refusals (db/194), as the routes answer them: who may
 * not (403), a match already over (409), and a boy the door cannot mark (400).
 * @type {Record<string, number>}
 */
export const CAPTAIN_STATUS = Object.freeze({
  not_permitted: 403, guardian_conflict: 403, match_complete: 409,
  no_such_side: 400, not_on_sheet: 400, twelfth_man: 400, not_eligible: 400,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The pad's one tap (POST /matches/:id/captain): which end, and the boy, or
 * null to clear the end. Pure, so the words are proved under plain node.
 * @param {any} body @returns {string | null}
 */
export function checkCaptainBody(body) {
  if (body?.side !== "home" && body?.side !== "away") return "side_must_be_home_or_away";
  if (!Object.hasOwn(body ?? {}, "playerId")) return "player_id_required";
  if (body.playerId !== null && (typeof body.playerId !== "string" || !UUID_RE.test(body.playerId))) return "player_id_must_be_an_id_or_null";
  return null;
}

/**
 * A database refusal from the squad route, as the route answers it. Pure, so
 * the mapping is proved under plain node (squad-route.test.mjs).
 * @param {any} e @returns {{status: number, body: Record<string, unknown>}}
 */
export function squadRefusal(e) {
  // db/192's two CHECKs: the twelfth man named captain or keeper. The check
  // before the write says it first; this is a caller past it.
  if (e?.code === "23514" && /^match_squad_(captain|keeper)_plays$/.test(e.constraint ?? "")) {
    return { status: 400, body: { error: "twelfth_man_cannot_captain_or_keep" } };
  }
  // His record was joined into his other one (db/236): the coach picks that one.
  if (e?.status === 409 && e.message === "record_joined") return { status: 409, body: { error: "record_joined" } };
  // 23514 is one of the two triggers. Its message names the player and
  // says why, which is the only useful thing to put in front of a coach.
  if (e?.code === "23514") return { status: 400, body: { error: "not_eligible", detail: e.message } };
  // 23505: a unique index. The checks before the write catch a doubled number,
  // captain or keeper within one request; the advisory lock serialises two
  // saves of one side; this is what is left of a race, said as one (409).
  if (e?.code === "23505" && e.constraint === "match_squad_one_captain") return { status: 409, body: { error: "one_captain" } };
  if (e?.code === "23505" && e.constraint === "match_squad_one_keeper") return { status: 409, body: { error: "one_keeper" } };
  if (e?.code === "23505") return { status: 409, body: { error: "duplicate_batting_no" } };
  // 55P03: the wait for the side's save lock ran past lock_timeout (another
  // save of this side held it). Nothing was written, so the same 409 as the
  // race: the coach opens it again and sees what stands.
  if (e?.code === "55P03") return { status: 409, body: { error: "squad_save_in_flight" } };
  const status = e?.code === "42501" ? 403 : (e?.status || 500);
  return { status, body: { error: e?.code === "42501" ? "not_permitted" : (e?.message || "error") } };
}

/** The most boys one check asks about: a school's whole side and those beside it. */
const CHECK_LIMIT = 100;

/**
 * Why a boy cannot be picked, as one word, from the trigger that refused him.
 * The screen has the sentence (apps/web/src/lib/pickSide.js CANT_WORDS).
 * @param {{ constraint?: string, message?: string }} e
 */
export function whyNot(e) {
  const said = String(e.message ?? "");
  if (e.constraint === "player_departed") return "left";
  if (e.constraint === "player_joined") return "joined";
  if (/: not registered to play/.test(said)) return "terms";
  if (/: no date of birth on record/.test(said)) return "no_birthday";
  // "is U15 for 2027 and cannot play U14A", and of a 2026 sheet "is too old to play U14A in 2026" (db/260); the second
  // line is what a database without db/260 says.
  if (/ is (?:(?:U\d+|over U19) for \d{4} and cannot play|too old to play) /.test(said)
      || / on (?:31 December \d{4}, so he(?: is U\d+ and)?|1 January and) cannot play /.test(said)) return "too_old";
  return "other";
}

/**
 * Naming the side, which is where the safeguarding checks actually live.
 *
 * `match_squad` carries two BEFORE triggers — age eligibility and registration
 * — and until this route existed NOTHING IN THE PRODUCT EVER WROTE THAT TABLE.
 * The scorer's setup wizard kept the XI in React state and put it into an
 * `innings_start` event, so a coach could pick a fifteen-year-old for a U13
 * fixture, or a child with no verified guardian and no consent, and the app
 * would score it happily. The rules were correct, tested, and bypassed.
 *
 * REPLACING A SQUAD IS NOT A DELETE. No table in this schema has a DELETE
 * policy for any role, and this one is not the exception: the previous
 * selection is withdrawn and the new one written, inside one transaction, so a
 * squad that is refused half-way leaves the old side intact rather than a side
 * of six.
 *
 * The trigger's own message is returned verbatim. It names the boy and the
 * reason — "is U14 for 2027 and cannot play U13A", his group and never an age — and a
 * coach who is told only "invalid" has to guess which of eleven names is the
 * problem.
 * @param {RouteDeps} deps @returns {Record<string, IdHandler>}  /matches/:id/squad
 */
export function squadRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  /**
   * The gate before anything names a boy: this caller may name this side, and
   * every boy is that side's own school's. Why, where the save calls it below.
   * @param {Db} client @param {string} matchId @param {"home" | "away"} side @param {string[]} ids
   */
  const mayName = async (client, matchId, side, ids) => {
    const gate = (await client.query(
      `select bool_and(pl.id is not null
                and pl.school_id = case when $2 = 'away' then m.away_school_id else m.school_id end
                and app_can('team.select',
                case when $2 = 'away' then m.away_school_id else m.school_id end,
                case when $2 = 'away' then m.away_team_code else m.team_code end,
                p.id, m.id)) as ok,
              bool_or($2 = 'away' and m.away_school_id is null) as no_away
         from match m
         cross join unnest($3::uuid[]) as p(id)
         left join player pl on pl.id = p.id
        where m.id = $1`, [matchId, side, ids])).rows[0];
    if (gate?.no_away === true) {
      throw Object.assign(new Error("this fixture's away side is not a school on SCRBRD, so its team sheet is not ours to name"),
                          { code: "23514" });
    }
    if (gate?.ok !== true) throw err("not_permitted", 403);
  };
  return {
    // POST /matches/:id/squad/check { side, playerIds } → { cannot: [{ playerId, why }] }
    //
    // Who the save would refuse, before the coach picks him. The answer is the
    // save's own: each boy is put on the sheet alone and taken off again, so
    // the triggers that decide a save decide this, and there is no second copy
    // of their rules to drift. Nothing is kept. Behind the save's own gate, and
    // it says less than the save's refusal does: a word for the reason, never
    // an age, a date or which part of the family's record is missing.
    check: async (req, res) => {
      try {
        const side = req.body?.side, ids = req.body?.playerIds;
        const refused = checkSquadBody(side, Array.isArray(ids) ? ids.map((playerId) => ({ playerId })) : ids);
        if (refused) throw err(refused);
        if (ids.length > CHECK_LIMIT || !ids.every((/** @type {unknown} */ id) => UUID_RE.test(String(id)))) throw err("player_id_required");
        const cannot = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          await mayName(client, req.params.id, side, ids);
          /** @type {{ playerId: string, why: string }[]} */
          const out = [];
          await client.query("savepoint one_boy");
          for (const playerId of ids) {
            try {
              await client.query(
                `insert into match_squad (match_id, player_id, side, withdrawn, selected_by, selected_at)
                 values ($1, $2, $3, false, app_user_id(), now()) on conflict (match_id, player_id) do nothing`,
                [req.params.id, playerId, side]);
            } catch (/** @type {any} */ e) {
              if (e.code !== "23514") throw e;
              out.push({ playerId, why: whyNot(e) });
            }
            await client.query("rollback to savepoint one_boy");
          }
          return out;
        });
        res.json({ cannot });
      } catch (/** @type {any} */ e) {
        const r = squadRefusal(e);
        res.status(r.status).json(r.body);
      }
    },

    // POST /matches/:id/squad { side, players: [{ playerId, battingNo?, twelfth?, captain?, keeper? }] }
    select: async (req, res) => {
      try {
        const side = req.body?.side;
        const players = req.body?.players;
        const refused = checkSquadBody(side, players);
        if (refused) throw err(refused);
        const ids = players.map((/** @type {any} */ p) => p.playerId);

        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          // The caller's right to name this side, asked first and for every
          // boy, in the insert policy's own terms (db/09 match_squad_insert).
          // Postgres fires BEFORE triggers ahead of WITH CHECK, so without
          // this a caller with no team.select (a parent, another side's coach)
          // reaches the eligibility trigger, whose message names a boy and his
          // age. Refused here, nobody learns anything but "not permitted". A
          // fixture the caller cannot read answers the same: no row, no ok.
          // One thing is said before it: an away side that is not a school on
          // SCRBRD is nobody's to name (db/08 match_squad_side_exists), which
          // a reader of the fixture can already see on its card.
          //
          // AND EVERY BOY MUST BE THE SIDE'S OWN SCHOOL'S. team.select on a
          // coach's assignment names no person, so app_can() passes it for
          // any player id at all — and the insert policy asks nothing more.
          // Without this a coach at one school who posted another school's
          // boy's id got the trigger's sentence back (his full name, his age,
          // whether his family has consented), or, for an eligible boy, put
          // him on the team sheet. The boy is read under the caller's own
          // policy: every holder of team.select reads his own school's roll
          // (player.roster.read), and a boy he cannot read is refused the
          // same way as one at another school.
          await mayName(client, req.params.id, side, ids);

          // One save of one side at a time. Two coaches saving the same side at
          // once each withdrew the side and wrote their own, and the two sheets
          // could interleave (one's captain left on the other's side). The lock
          // is this match and side's, held to the end of the transaction, so
          // the second save waits and then replaces the first whole. The wait
          // is bounded as replay.mjs bounds its claim (CLAIM_WAIT), and put
          // back at once so nothing after it inherits it; past it the save is
          // refused as a race (squadRefusal, 55P03 → 409). The key is prefixed
          // so it cannot meet another feature's lock on the same text.
          const { rows: [was] } = await client.query(`select current_setting('lock_timeout') as v`);
          await client.query(`select set_config('lock_timeout', $1, true)`, [CLAIM_WAIT]);
          await client.query(`select pg_advisory_xact_lock(hashtextextended('match_squad:' || $1::text || ':' || $2::text, 0))`, [req.params.id, side]);
          await client.query(`select set_config('lock_timeout', $1, true)`, [was.v]);

          // THE CAPTAIN HAS ONE WRITER (db/194, SEASON_ROLLOVER SR-6): the
          // mark gives that boy the captain's view of this match, so it is
          // written by sheet_captain_set() alone — this save and the scorer's
          // tap on the pad meet in the same door, under the same lock, with
          // the same audit row. The rows below never name the column (the
          // database refuses a write of it from anywhere else, 42501). The
          // end's one mark (withdrawn rows included) is read first: when the
          // save changes it, it is cleared before the side is written, so the
          // old captain may come back as the twelfth man or not at all, and
          // the new one is marked once his row is on the sheet. A save that
          // keeps the captain calls nothing and audits nothing.
          const want = players.find((/** @type {any} */ p) => p.captain === true)?.playerId ?? null;
          const { rows: [mark] } = await client.query(
            `select player_id from match_squad where match_id = $1 and side = $2 and captain`, [req.params.id, side]);
          const had = mark?.player_id ?? null;
          const door = async (/** @type {string | null} */ who) => {
            const d = (await client.query(`select * from sheet_captain_set($1, $2, $3)`, [req.params.id, side, who])).rows[0];
            if (!d?.ok) throw err(d?.reason ?? "not_permitted", CAPTAIN_STATUS[d?.reason] ?? 403);
          };
          if (had !== want && had !== null) await door(null);

          // Withdraw the side as it stands. UPDATE rather than DELETE, and the
          // triggers let a withdrawal through unconditionally — a player who
          // became ineligible AFTER selection has to be removable, or the check
          // that should have stopped him getting in now refuses to let him out.
          await client.query(
            `update match_squad set withdrawn = true
              where match_id = $1 and side = $2 and not withdrawn`,
            [req.params.id, side]);

          let written = 0;
          for (const p of players) {
            const r = await client.query(
              `insert into match_squad
                 (match_id, player_id, side, batting_no, twelfth, keeper, withdrawn, selected_by, selected_at)
               values ($1, $2, $3, $4, $5, $6, false, app_user_id(), now())
               on conflict (match_id, player_id) do update
                 set side = excluded.side, batting_no = excluded.batting_no,
                     twelfth = excluded.twelfth, keeper = excluded.keeper,
                     withdrawn = false,
                     selected_by = excluded.selected_by, selected_at = excluded.selected_at
               returning player_id`,
              [req.params.id, p.playerId, side,
               p.battingNo == null ? null : Number(p.battingNo), p.twelfth === true,
               p.keeper === true]);
            // An INSERT's command tag always carries a count; pg's type allows
            // null only for commands that have none.
            written += /** @type {number} */ (r.rowCount);
          }
          // Zero rows with no error means the policy refused every insert.
          // Reported as a refusal rather than a success with nothing in it.
          if (written === 0) throw err("not_permitted", 403);
          // The captain the sheet names, now that his row stands (db/194).
          if (want !== null && had !== want) await door(want);
          return { matchId: req.params.id, side, selected: written };
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        const r = squadRefusal(e);
        res.status(r.status).json(r.body);
      }
    },

    // POST /matches/:id/captain { side, playerId | null } → { matchId, side, captain, changed }
    //
    // The scorer's one tap on the pad (SEASON_ROLLOVER §6.2, D4): who captains
    // this end today. The same door as the coach's save, and nothing else:
    // sheet_captain_set() asks scoring.edit or team.select at that end, the
    // boy live on its sheet and not the twelfth man, the match not yet over,
    // and never a guardian of the boy; it writes scoring_audit. The mark
    // opens that boy's captain's view of this match, and nothing more.
    captain: async (req, res) => {
      try {
        const refused = checkCaptainBody(req.body);
        if (refused) throw err(refused);
        if (!UUID_RE.test(String(req.params.id ?? ""))) throw err("no_such_side", 404);
        const { side, playerId } = req.body;
        const out = await runAsPrincipal(pool, secret, who(req), async (client) => {
          const d = (await client.query(`select * from sheet_captain_set($1, $2, $3)`, [req.params.id, side, playerId])).rows[0];
          if (!d?.ok) throw err(d?.reason ?? "not_permitted", CAPTAIN_STATUS[d?.reason] ?? 403);
          return { matchId: req.params.id, side, captain: d.captain ?? null, changed: d.changed === true };
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        res.status(e?.status || (e?.code === "42501" ? 403 : 500)).json({ error: e?.status ? e.message : (e?.code === "42501" ? "not_permitted" : "error") });
      }
    },
  };
}


/**
 * The toss.
 *
 * Third instance of the same disease as the squad: `match` has carried
 * toss_won_by and toss_decision since the first migration, the scorer's setup
 * wizard collects both on step 3, and nothing ever wrote them. The toss went
 * into React state, decided the innings order for that one browser session,
 * and was gone. A second scorer opening the same match got no toss at all;
 * two devices could disagree about who was batting and neither was wrong,
 * because there was nothing to be wrong against.
 *
 * `wonBy` is 'home' or 'away' — a side in this fixture, not a school's name.
 * That is what makes the innings order derivable (bats_first() in SQL) rather
 * than something the client works out and everyone downstream trusts.
 *
 * Correcting a mistyped toss before the first ball is just an edit. After the
 * first ball the database refuses it, because reversing the innings order
 * under a scorecard people have already read is not an edit — it goes through
 * scoring_amendment, where it needs a second person.
 * @param {RouteDeps} deps @returns {Record<string, IdHandler>}  /matches/:id/toss (POST record, GET read)
 */
export function tossRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  return {
    // GET /matches/:id/toss → { matchId, toss: { id, toss_won_by, toss_decision, bats_first } | null }
    //
    // The toss of ONE match, in the columns the matches read gives it
    // (tossFromRow() in @scrbrd/scoring reads either). The pad used to learn
    // it from /api/read/matches — every fixture the person can see — which a
    // resume credential may not read (SCRBRD-078: its match's log and toss,
    // nothing else). match_toss_read decides who sees it; a toss the caller
    // may not read is the same answer as no toss at all.
    read: async (req, res) => {
      try {
        const rows = await runAsPrincipal(pool, secret, who(req), async (client) =>
          (await client.query(
            `select match_id as id, won_by as toss_won_by, decision as toss_decision,
                    bats_first(won_by, decision) as bats_first
               from match_toss where match_id = $1`, [req.params.id])).rows);
        res.json({ matchId: req.params.id, toss: rows[0] ?? null });
      } catch (/** @type {any} */ e) {
        if (e.code === "22P02") return res.status(404).json({ error: "no_such_match" });
        res.status(e.code === "42501" ? 403 : (e.status || 500)).json({ error: e.code === "42501" ? "not_permitted" : (e.code || e.message) });
      }
    },
    // POST /matches/:id/toss { wonBy: 'home'|'away', decision: 'bat'|'bowl' }
    record: async (req, res) => {
      try {
        const wonBy = req.body?.wonBy;
        const decision = req.body?.decision;
        // Named sides, not school names. A fixture's away team is free text,
        // so a name could never be checked against who is actually playing.
        if (wonBy !== "home" && wonBy !== "away") throw err("won_by_must_be_home_or_away");
        if (decision !== "bat" && decision !== "bowl") throw err("decision_must_be_bat_or_bowl");

        const out = await runAsPrincipal(pool, secret, who(req), async (client, principal) => {
          await refuseWhileShut(client, req.params.id);   // db/253: no toss before the pad opens
          // Under the pad's resume credential (SCRBRD-078; db/126, Kameel
          // 30 Oct 2026): the toss queued on a pad with no signal is sent
          // after the thirty-minute sign-in may have run out. The credential
          // writes it through pad_resume_toss(), which asks that the token
          // is still this person's on this device and then writes under the
          // person's own scoring.start, as below. The table stays closed to
          // the credential otherwise.
          if (principal?.scope === "pad") {
            const p = (await client.query(`select * from pad_resume_toss($1, $2, $3)`, [req.params.id, wonBy, decision])).rows[0];
            if (!p?.ok) throw err(p?.reason ?? "not_permitted", 403);
            return { matchId: req.params.id, wonBy: p.won_by, decision: p.decision, batsFirst: p.bats_first, calledAt: p.called_at };
          }
          // SCORER_MISSING D1 (db/195): the away side's scorer holding the
          // pen records the toss through his own door (never one who only may
          // take it, and never over the host's toss: both 403);
          // match_toss's policies (the generator's) stay the host's.
          const { rows: ap } = await client.query(
            `select not coalesce(app_can('scoring.start', match_school($1), match_team($1), NULL, $1), false)
                    and scoring_away_pen_mine($1) as away`, [req.params.id]);
          if (ap[0]?.away) {
            const t = (await client.query(`select * from scoring_away_pen_toss($1, $2, $3)`, [req.params.id, wonBy, decision])).rows[0];
            return { matchId: req.params.id, wonBy: t.won_by, decision: t.decision, batsFirst: t.bats_first, calledAt: t.called_at };
          }
          // school_id is derived via match_school(), never taken from the
          // caller — same rule as ball_event. A row whose school disagrees
          // with its match is invisible to the read policy.
          const r = await client.query(
            `insert into match_toss (match_id, school_id, won_by, decision, called_by, called_at)
             values ($1, match_school($1), $2, $3, app_user_id(), now())
             on conflict (match_id) do update
               set won_by = excluded.won_by, decision = excluded.decision,
                   called_by = excluded.called_by, called_at = excluded.called_at
             returning won_by, decision,
                       bats_first(won_by, decision) as bats_first, called_at`,
            [req.params.id, wonBy, decision]);
          // No row and no error means the policy refused it.
          if (!r.rowCount) throw err("not_permitted", 403);
          const t = r.rows[0];
          return {
            matchId: req.params.id, wonBy: t.won_by, decision: t.decision,
            // The whole reason for the change: the server says who bats,
            // rather than each client deciding for itself.
            batsFirst: t.bats_first, calledAt: t.called_at,
          };
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        const early = padNotOpenBody(e);
        if (early) return res.status(409).json(early);
        // 23514 is the freeze trigger — play has started. Its message says so
        // and names the amendment route, which is the only way through.
        if (e.code === "23514") return res.status(409).json({ error: "toss_locked", detail: e.message });
        // 23502 = school_id came back NULL, i.e. match_school() found nothing:
        // the match does not exist, or not for this principal.
        // 23502: a derived school_id came back NULL. 23503: the match_id foreign
      // key found nothing. Both mean the same thing to a caller — that match is
      // not there, or not theirs.
      if (e.code === "23502" || e.code === "23503") return res.status(404).json({ error: "no_such_match" });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },
  };
}


/**
 * Appointing the officials.
 *
 * The sixth instance of the pattern this branch keeps closing, and the
 * emptiest: `officiating.assign` has been in the capability table since the
 * first migration and three roles hold it, but no table existed to assign
 * anything in, so the capability could never once be exercised. The scorecard
 * showed a scorer's name read from a mock-only field.
 *
 * REPLACING THE PANEL IS NOT A DELETE, for the same reason naming a squad is
 * not: no table here has a DELETE policy for any role. The standing panel is
 * withdrawn and the new one written inside one transaction, so an appointment
 * sheet that is refused half way leaves the previous officials in place rather
 * than a match with nobody standing.
 */
/**
 * Saying whether a boy can play on Saturday.
 *
 * The route validates the vocabulary and derives the school; everything about
 * WHO may answer for WHOM is the INSERT policy's decision, evaluated against
 * the caller's own assignments. A guardian reaches their child through the
 * person anchor and nobody else's child at all.
 *
 * The school is the boy's SIDE's (db/191): availability_side_school() answers
 * his own school when it is the host or the visiting tenant, and the host's
 * otherwise, so a boy at neither school is still refused by the trigger as
 * `wrong_school`. Each school declares and reads for its own boys only: the
 * row's school picks the side its policies anchor at.
 *
 * declared_by is app_user_id() and is never taken from the request. A coach
 * recording what a boy told them at practice is recording it in their own
 * name — "unavailable, said so himself" and "unavailable, according to the
 * coach" are different degrees of certainty, and letting the caller name
 * somebody else would erase the difference.
 * @param {RouteDeps} deps @returns {Record<string, IdHandler>}  /matches/:id/availability
 */
export function availabilityRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  const STATUS = ["available", "unavailable", "doubtful"];
  const KINDS = ["illness", "family", "academic", "travel", "religious", "other_sport", "other"];

  return {
    // POST /matches/:id/availability { playerId, status, reasonKind?, note? }
    declare: async (req, res) => {
      try {
        const b = req.body || {};
        if (!b.playerId) throw err("player_required");
        if (!STATUS.includes(b.status)) throw err("status_invalid");
        const kind = b.reasonKind == null || b.reasonKind === "" ? null : String(b.reasonKind);
        if (kind && !KINDS.includes(kind)) throw err("reason_kind_invalid");
        const note = b.note == null || String(b.note).trim() === ""
          ? null : String(b.note).trim().slice(0, 280);

        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const r = await client.query(
            `insert into match_availability
               (match_id, player_id, school_id, status, reason_kind, note, declared_by, declared_at)
             values ($1, $2, availability_side_school($1, $2), $3, $4, $5, app_user_id(), now())
             on conflict (match_id, player_id) do update
               set status = excluded.status, reason_kind = excluded.reason_kind,
                   note = excluded.note, declared_by = excluded.declared_by,
                   declared_at = now()
             returning match_id, player_id, status, reason_kind, declared_at`,
            [req.params.id, b.playerId, b.status, kind, note]);
          if (!r.rowCount) throw err("not_permitted", 403);
          return r.rows[0];
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        // 23514 is the belongs-to-this-school trigger almost every time, and
        // its message says which question was actually asked.
        if (e.code === "23514") return res.status(422).json({ error: "wrong_school", detail: e.message });
        if (e.code === "23502" || e.code === "23503") return res.status(404).json({ error: "no_such_match_or_player" });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },
  };
}

/**
 * Buses, trips, and the driver's two marks.
 *
 * Three routes for three different kinds of act, and they are deliberately not
 * one. Adding a vehicle is fleet administration; arranging a trip is fixture
 * logistics; saying the bus has left is a report from the road. The first two
 * are ordinary policy-governed writes. The third goes through trip_mark(),
 * because transport.drive is a capability to REPORT on a trip and not to
 * change one — a driver who could update the row could re-time the departure
 * or swap the vehicle.
 * @param {RouteDeps} deps
 * @returns {Record<string, Handler>}  POST /vehicles has no :id; the trip routes do
 */
export function transportRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  // YYYY-MM-DD or nothing. A cover date typed as "March next year" is refused
  // rather than stored as null, because null means "not recorded" and a
  // coordinator who typed a date would read "unknown" as the system losing it.
  const isoDate = (/** @type {unknown} */ v) => {
    if (v == null || v === "") return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw err("date_must_be_yyyy_mm_dd");
    return String(v);
  };
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      // 23514 is one of the safety checks on the trip — a bus that seats
      // fourteen carrying fifteen, or another school's vehicle. The message
      // names the vehicle and the numbers, so it is passed through.
      if (e.code === "23514") return res.status(422).json({ error: "invalid_trip", detail: e.message });
      if (e.code === "23505") return res.status(409).json({ error: "vehicle_already_on_this_fixture" });
      if (e.code === "23502" || e.code === "23503") return res.status(404).json({ error: "no_such_match_or_vehicle" });
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };

  return {
    // POST /vehicles { schoolId, registration, description, kind, capacity, ... }
    vehicle: handle(async (req) => {
      const b = req.body || {};
      if (!b.schoolId) throw err("school_required");
      if (!b.registration || !String(b.registration).trim()) throw err("registration_required");
      if (!b.description || !String(b.description).trim()) throw err("description_required");
      const cap = Number(b.capacity);
      if (!Number.isInteger(cap) || cap < 1 || cap > 80) throw err("capacity_invalid");
      const kind = b.kind ?? "minibus";
      if (!["bus", "minibus", "van", "car"].includes(kind)) throw err("kind_invalid");
      const cond = b.condition == null || b.condition === "" ? null : String(b.condition);
      if (cond && !["excellent", "good", "fair", "poor", "off_road"].includes(cond)) {
        throw err("condition_invalid");
      }
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const r = await client.query(
          `insert into vehicle (school_id, registration, description, kind, capacity,
                                condition, next_service_on, active, notes,
                                insurance_expires_on, roadworthy_expires_on)
           values ($1, btrim($2), btrim($3), $4, $5, $6, $7, $8, $9, $10, $11)
           on conflict (school_id, upper(btrim(registration))) do update
             set description = excluded.description, kind = excluded.kind,
                 capacity = excluded.capacity, condition = excluded.condition,
                 next_service_on = excluded.next_service_on,
                 active = excluded.active, notes = excluded.notes,
                 insurance_expires_on = excluded.insurance_expires_on,
                 roadworthy_expires_on = excluded.roadworthy_expires_on
           returning id, registration, description, kind, capacity, condition,
                     next_service_on, active, insurance_expires_on, roadworthy_expires_on`,
          [b.schoolId, String(b.registration), String(b.description), kind, cap, cond,
           b.nextServiceOn || null, b.active === false ? false : true,
           b.notes == null ? null : String(b.notes).slice(0, 500),
           // The two dates a minibus of children turns on. Optional: a school
           // that has not recorded them is shown "unknown", not refused.
           isoDate(b.insuranceExpiresOn), isoDate(b.roadworthyExpiresOn)]);
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),

    // POST /matches/:id/trip { vehicleId?, driverId?, departAt?, returnAt?, pickup?, seatsTaken? }
    //
    // school_id comes from the MATCH via match_school(), never from the
    // request, exactly as the toss and the pitch report do.
    trip: handle(async (req) => {
      const b = req.body || {};
      const seats = b.seatsTaken == null || b.seatsTaken === "" ? null : Number(b.seatsTaken);
      if (seats != null && (!Number.isInteger(seats) || seats < 0)) throw err("seats_invalid");

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const r = await client.query(
          `insert into trip (match_id, school_id, vehicle_id, driver_id, depart_at,
                             return_at, pickup, seats_taken, notes, arranged_by, arranged_at)
           values ($1, match_school($1), $2, $3, $4, $5, $6, $7, $8, app_user_id(), now())
           returning id, match_id, vehicle_id, driver_id, depart_at, return_at,
                     pickup, seats_taken, arranged_at`,
          [req.params.id, b.vehicleId || null, b.driverId || null,
           b.departAt || null, b.returnAt || null,
           b.pickup == null ? null : String(b.pickup).slice(0, 200),
           seats, b.notes == null ? null : String(b.notes).slice(0, 500)]);
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),

    // POST /trips/:id/driver { driverId | null }
    //
    // Who drives, named or changed on a trip already booked, until the bus has
    // left. The trip's own update policy (transport.manage) decides the row, and
    // he must be on the list the caller is offered (school_drivers(), db/229).
    // A lapsed clearance is refused by trip_driver_cleared(), as at the booking.
    driver: handle(async (req) => {
      const driverId = req.body?.driverId || null;
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const t = (await client.query(`select school_id, departed_at, cancelled_at from trip where id = $1`, [req.params.id])).rows[0];
        if (!t) throw err("no_such_trip", 404);
        if (t.cancelled_at) throw err("trip_cancelled", 409);
        if (t.departed_at) throw err("already_departed", 409);
        if (driverId && !(await client.query(`select 1 from school_drivers() d where d.id = $1 and d.school_id = $2`, [driverId, t.school_id])).rowCount) {
          throw err("driver_not_offered", 403);
        }
        const r = await client.query(`update trip set driver_id = $2 where id = $1 and departed_at is null and cancelled_at is null returning id, driver_id`,
                                     [req.params.id, driverId]);
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),

    // POST /trips/:id { departAt?, returnAt? (null: not said), vehicleId? }
    //
    // A booked trip put right, until the bus has left: only what is sent changes,
    // so two people at it don't undo each other. The trip's own update policy
    // (transport.manage) decides the row; the vehicle's seats, cover and school are
    // checked as at the booking; trip_change_told() (db/229) tells whoever reads it.
    change: handle(async (req) => {
      const b = req.body || {};
      const has = (/** @type {string} */ k) => Object.hasOwn(b, k);
      const at = (/** @type {string} */ k) => {
        if (!has(k) || (k === "returnAt" && b[k] === null)) return null;
        const d = new Date(typeof b[k] === "string" ? b[k] : NaN);
        if (Number.isNaN(d.getTime())) throw err("time_invalid");
        return d.toISOString();
      };
      const departAt = at("departAt"), returnAt = at("returnAt");
      if (has("vehicleId") && !b.vehicleId) throw err("vehicle_required");
      if (!has("departAt") && !has("returnAt") && !has("vehicleId")) throw err("nothing_to_change");
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const t = (await client.query(`select departed_at, cancelled_at from trip where id = $1`, [req.params.id])).rows[0];
        if (!t) throw err("no_such_trip", 404);
        if (t.cancelled_at) throw err("trip_cancelled", 409);
        if (t.departed_at) throw err("already_departed", 409);
        const r = await client.query(
          `update trip set depart_at = case when $2 then $3::timestamptz else depart_at end,
                           return_at = case when $4 then $5::timestamptz else return_at end,
                           vehicle_id = case when $6 then $7::uuid else vehicle_id end
            where id = $1 and departed_at is null and cancelled_at is null
        returning id, vehicle_id, depart_at, return_at`,
          [req.params.id, has("departAt"), departAt, has("returnAt"), returnAt, has("vehicleId"), b.vehicleId ?? null]);
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),

    // POST /trips/:id/off { off: true | false }
    //
    // The bus called off, or put back on, until it has left. The trip's own update
    // policy (transport.manage) decides the row. Put back on, its vehicle's cover is
    // checked as at the booking, and a driver who may no longer drive is not on it
    // (trip_back_on(), db/229): the answer says who is. trip_change_told() tells the side.
    off: handle(async (req) => {
      const off = req.body?.off;
      if (typeof off !== "boolean") throw err("off_invalid");
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const t = (await client.query(`select departed_at, cancelled_at from trip where id = $1`, [req.params.id])).rows[0];
        if (!t) throw err("no_such_trip", 404);
        if (t.departed_at) throw err("already_departed", 409);
        if (off === Boolean(t.cancelled_at)) throw err(off ? "trip_cancelled" : "trip_is_on", 409);
        const r = await client.query(
          `update trip set cancelled_at = case when $2 then now() end
            where id = $1 and departed_at is null and (cancelled_at is null) = $2 returning id, driver_id, cancelled_at`,
          [req.params.id, off]);
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),

    // POST /trips/:id/return { returnAt }
    //
    // When a bus already on the road is back, by its driver or whoever books it:
    // trip_return_set() (db/229) decides who, how long after, and which times.
    returns: handle(async (req) => {
      const at = new Date(typeof req.body?.returnAt === "string" ? req.body.returnAt : NaN);
      if (Number.isNaN(at.getTime())) throw err("time_invalid");
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const { rows: [r] } = await client.query(`select * from trip_return_set($1, $2)`, [req.params.id, at.toISOString()]);
        if (!r?.ok) throw err(r?.reason || "refused", r?.reason === "no_such_trip" ? 404 : r?.reason === "not_this_driver" ? 403 : 409);
        return { tripId: req.params.id, returnAt: at.toISOString() };
      });
    }),

    // POST /trips/:id/mark { event: "departed" | "arrived" }
    mark: handle(async (req) => {
      const event = req.body?.event;
      if (!["departed", "arrived"].includes(event)) throw err("event_invalid");
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const { rows } = await client.query(`select * from trip_mark($1, $2)`,
                                            [req.params.id, event]);
        /** @type {{ ok: boolean, reason: string | null }}  trip_mark()'s row (db/41) */
        const r = rows[0] ?? { ok: false, reason: "no_result" };
        // The function's own reason, not a flattened refusal: "already
        // departed" and "not this driver" send a person to different places.
        if (r.ok === false) throw err(r.reason || "refused", r.reason === "no_such_trip" ? 404 : 403);
        return { tripId: req.params.id, event };
      });
    }),
  };
}

/**
 * Appointing the officials: the comment that says why is the one headed so,
 * above availabilityRoutes().
 * @param {RouteDeps} deps @returns {Record<string, IdHandler>}  /matches/:id/officials
 */
export function officialRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  const DUTIES = ["umpire", "third_umpire", "scorer", "referee"];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return {
    // POST /matches/:id/officials
    //   { officials: [{ duty, name?, officialId?, personId?, panel? }] }
    //
    // `officialId` names somebody on the register (db/08) and is what turns an
    // appointment from a typed name into a checkable one. It stays OPTIONAL,
    // and that is not laziness: a fixture on Saturday morning that needs an
    // umpire gets one, and a school standing a parent up at short notice must
    // not be blocked because that parent is on nobody's panel.
    appoint: async (req, res) => {
      try {
        const officials = req.body?.officials;
        if (!Array.isArray(officials) || !officials.length) throw err("officials_required");

        for (const o of officials) {
          if (!DUTIES.includes(o?.duty)) throw err("duty_must_be_umpire_third_umpire_scorer_or_referee");
          if (o?.officialId != null && !UUID.test(String(o.officialId))) throw err("official_id_invalid");
          // The name is required even when an account is named, because it is
          // what every reader sees: the read never joins app_user, and a blank
          // name on a scorecard is worse than a refusal here. See the table.
          // The ONE exception is an appointment that names the register, where
          // the name is filled in from it below rather than retyped — retyping
          // it is how two spellings of one umpire got into the data.
          const named = typeof o?.name === "string" && o.name.trim();
          if (!named && o?.officialId == null) throw err("name_required");
        }
        // The same person twice on one duty is a mis-tick. The database has
        // partial unique indexes for this; catching it here names which one,
        // before anything is written.
        const seen = new Set();
        for (const o of officials) {
          const key = `${o.duty}:${(o.officialId || o.personId || o.name.trim().toLowerCase())}`;
          if (seen.has(key)) throw err("duplicate_official");
          seen.add(key);
        }

        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          // A LINKED DUTY RE-SUBMITTED IS KEPT, NOT RE-MADE (SCRBRD-034).
          // A sheet replaces the panel by withdrawing it and writing the new
          // one, and withdrawing a duty the office has linked to an assignment
          // revokes that assignment (db/34). So re-saving the sheet to add a
          // second umpire would silently end the scorer's authority — and the
          // re-made row would be unlinked. A linked appointment whose duty and
          // account are on the new sheet is therefore left standing as it
          // was, link and all; everything else is replaced exactly as before.
          const { rows: linked } = await client.query(
            `select id, duty, person_id from match_official
              where match_id = $1 and not withdrawn and assignment_id is not null`,
            [req.params.id]);
          const keep = new Map();
          for (const o of officials) {
            const hit = o.personId && linked.find((l) => l.duty === o.duty && l.person_id === o.personId && ![...keep.values()].includes(l.id));
            if (hit) keep.set(o, hit.id);
          }
          await client.query(
            `update match_official set withdrawn = true
              where match_id = $1 and not withdrawn and not (id = any($2::uuid[]))`,
            [req.params.id, [...keep.values()]]);

          let written = 0;
          const standing = [];
          for (const o of officials) {
            if (keep.has(o)) continue;
            let name = typeof o.name === "string" ? o.name.trim() : "";
            let panel = o.panel == null ? null : String(o.panel).slice(0, 200);

            if (o.officialId != null) {
              // Read the panel under the caller's own identity, through
              // official_panel() (db/107): the register's table is closed to
              // everybody but its keeper, and the panel names its columns, so
              // a school appointing somebody does not learn their date of
              // birth as a side effect of appointing them. official_conflict()
              // answers the conflict-of-interest question over the role rows
              // the caller could read himself, as this query did before.
              const { rows } = await client.query(
                `select o.id, o.full_name, o.panel, o.active, o.level, o.accreditations, o.linked,
                        official_conflict(o.id, $2) as conflict
                   from official_panel($1) o`,
                [o.officialId, req.params.id]);
              const reg = rows[0];
              if (!reg) throw err("no_such_official", 404);
              // Standing DOWN is a decision somebody made about this person.
              // Appointing them anyway would make it meaningless, and unlike a
              // lapsed grade there is no Saturday-morning argument for it.
              if (!reg.active) throw err("official_not_active", 422);

              if (!name) name = reg.full_name;
              if (panel == null) panel = reg.panel;

              standing.push({
                officialId: reg.id,
                name: reg.full_name,
                level: reg.level,
                // Lapsed and never-accredited are both a null grade and only
                // one of them means "go and renew it".
                lapsed: reg.level == null && Number(reg.accreditations) > 0,
                accredited: reg.level != null,
                // An official with no account here cannot be checked against
                // the school's own people at all, and `null` says so. Matching
                // on the name instead would be the fuzzy merge this codebase
                // refuses everywhere else.
                conflict: reg.linked ? reg.conflict === true : null,
              });
            }

            const r = await client.query(
              `insert into match_official
                 (match_id, school_id, duty, person_name, person_id, official_id, panel, appointed_by, appointed_at)
               values ($1, match_school($1), $2, $3, $4, $5, $6, app_user_id(), now())
               returning id`,
              [req.params.id, o.duty, name, o.personId ?? null, o.officialId ?? null, panel]);
            // An INSERT's command tag always carries a count; pg's type allows
            // null only for commands that have none.
            written += /** @type {number} */ (r.rowCount);
          }
          // Zero rows and no error means the policy refused every insert. A
          // sheet that only re-submitted linked duties wrote nothing either,
          // so it is asked the same question the policy would have asked.
          if (written === 0 && keep.size === 0) throw err("not_permitted", 403);
          if (written === 0) {
            const { rows: [can] } = await client.query(
              `select app_can('officiating.assign', match_school($1), match_team($1),
                              '00000000-0000-0000-0000-000000000000'::uuid, $1) as ok`,
              [req.params.id]);
            if (!can?.ok) throw err("not_permitted", 403);
          }
          // The appointment is made EITHER WAY, and what was wrong with it
          // comes back with it. Refusing a lapsed accreditation outright would
          // block a fixture that has to be played; saying nothing would make
          // the register decorative. So it is recorded, and named, at the one
          // moment somebody is in a position to do something about it.
          return { matchId: req.params.id, appointed: written, kept: keep.size, standing };
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        if (e.code === "23505") return res.status(409).json({ error: "duplicate_official" });
        // 23502: match_school() came back NULL. 23503: the match_id foreign key
        // found nothing. Both mean that match is not there, or not theirs.
        if (e.code === "23502" || e.code === "23503") return res.status(404).json({ error: "no_such_match" });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },
  };
}


/**
 * Conditions: the weather, and the state of the square.
 *
 * Both tables existed with a read query and no way to write them — the fourth
 * and fifth instances of the pattern this branch keeps closing. The scorer's
 * setup wizard showed a weather step that went nowhere.
 *
 * They are separate routes under one factory because they are separate facts
 * with separate authors. Weather is fixture administration (fixture.update) —
 * whoever is deciding whether Saturday goes ahead. The pitch report is the
 * groundsman's (facility.manage) — the person who prepared the square is the
 * one who can describe it. The database enforces both; this layer only maps
 * refusals onto something a human can read.
 *
 * Neither freezes after the first ball, unlike the toss. Conditions CHANGE
 * during a match — that is the whole point of recording them — and a scorer
 * who cannot write "rain arrived at 3pm" because play has started has been
 * given a worse tool than a notebook.
 * @param {RouteDeps} deps
 * @returns {Record<string, IdHandler>}  /matches/:id/weather, /matches/:id/pitch, /grounds/:id/condition
 */
export function conditionsRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });

  // Shared shape for both handlers: derive school from the match, upsert on
  // match_id, report a policy refusal as a refusal rather than a silent no-op.
  /**
   * @template V  the fields build() validated out of the body
   * @param {IdRequest} req
   * @param {ApiResponse} res
   * @param {object} spec
   * @param {string} spec.sql                       $1 is the route's :id
   * @param {(values: V) => unknown[]} spec.params  $2 onwards, in order
   * @param {(req: IdRequest) => V} spec.build      throws err() on a bad field
   */
  const upsert = async (req, res, { sql, params, build }) => {
    try {
      const values = build(req);
      const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const r = await client.query(sql, [req.params.id, ...params(values)]);
        if (!r.rowCount) throw err("not_permitted", 403);
        return { matchId: req.params.id, ...r.rows[0] };
      });
      res.json(out);
    } catch (/** @type {any} */ e) {
      if (e.code === "23514") return res.status(400).json({ error: "invalid_value", detail: e.message });
      // school_id came back NULL: match_school() found nothing, so the match
      // does not exist or is not visible to this principal.
      // 23503: match_weather has no school column, so a match that is not there
      // fails its foreign key instead — the case the weather route's note means.
      if (e.code === "23502" || e.code === "23503") return res.status(404).json({ error: "no_such_match" });
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };

  // Whole numbers only, within a range, or null. The database checks these too;
  // doing it here means the message names the field rather than the constraint.
  /** @param {unknown} v  a body field as sent @param {number} lo @param {number} hi @param {string} field */
  const num = (v, lo, hi, field) => {
    if (v == null || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < lo || n > hi) throw err(`${field}_out_of_range`);
    return n;
  };
  /**
   * @param {any} v  a body field as sent; returned only once it is on the list
   * @param {readonly string[]} allowed
   * @param {string} field
   */
  const oneOf = (v, allowed, field) => {
    if (v == null || v === "") return null;
    if (!allowed.includes(v)) throw err(`${field}_invalid`);
    return v;
  };
  const bool = (/** @type {unknown} */ v) => (v == null ? null : v === true);
  // A calendar date, or nothing. Rejected rather than coerced: `new Date()` of
  // a typo yields Invalid Date, which Postgres refuses with a message about a
  // type rather than about the field the groundsman got wrong.
  /** @param {any} v  a body field as sent; returned only once it reads as a date @param {string} field */
  const date = (v, field) => {
    if (v == null || v === "") return null;
    // typeof first: String(["2026-01-01"]) passes the pattern, and the array
    // then reached Postgres, which answered 22007 — a 500 for a bad field.
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw err(`${field}_must_be_yyyy_mm_dd`);
    if (Number.isNaN(Date.parse(v))) throw err(`${field}_invalid`);
    return v;
  };

  return {
    // POST /matches/:id/weather
    weather: (req, res) => upsert(req, res, {
      // No school_id column here, unlike ball_event and the pitch report:
      // match_weather's policy derives the school with a subquery on the match,
      // so there is nothing to denormalise. A write against a match that does
      // not exist is refused by that policy first (no school to anchor on:
      // 403, which also does not say whether the id exists); the foreign key
      // behind it (23503) is mapped to 404 in upsert() for a caller the policy
      // would admit, so neither case is a 500.
      sql: `insert into match_weather
              (match_id, condition, temp_c, humidity_pct, wind_kph,
               wind_dir, uv_index, rain_chance_pct, forecast, playable, observed_at)
            values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
            on conflict (match_id) do update
              set condition = excluded.condition, temp_c = excluded.temp_c,
                  humidity_pct = excluded.humidity_pct, wind_kph = excluded.wind_kph,
                  wind_dir = excluded.wind_dir, uv_index = excluded.uv_index,
                  rain_chance_pct = excluded.rain_chance_pct, forecast = excluded.forecast,
                  playable = excluded.playable, observed_at = now()
            returning condition, temp_c, humidity_pct, wind_kph, wind_dir,
                      uv_index, rain_chance_pct, forecast, playable, observed_at`,
      build: (r) => {
        const b = r.body || {};
        // `condition` is the one required field: a weather row that does not
        // say what the weather is has recorded nothing.
        if (!b.condition || typeof b.condition !== "string") throw err("condition_required");
        return {
          condition: b.condition.slice(0, 120),
          tempC: num(b.tempC, -20, 60, "temp_c"),
          humidity: num(b.humidityPct, 0, 100, "humidity_pct"),
          wind: num(b.windKph, 0, 200, "wind_kph"),
          windDir: b.windDir == null ? null : String(b.windDir).slice(0, 8),
          uv: num(b.uvIndex, 0, 15, "uv_index"),
          rain: num(b.rainChancePct, 0, 100, "rain_chance_pct"),
          forecast: b.forecast == null ? null : String(b.forecast).slice(0, 500),
          // Defaults to playable. "Nobody said otherwise" and "somebody
          // inspected it and called it off" are different, but the false case
          // is the one that must be stated deliberately.
          playable: b.playable === false ? false : true,
        };
      },
      params: (v) => [v.condition, v.tempC, v.humidity, v.wind, v.windDir,
                      v.uv, v.rain, v.forecast, v.playable],
    }),

    // POST /matches/:id/pitch
    //   Laid over the report as it stands (GROUND_STAFF.md §5): a field left out is kept, one sent as null is cleared.
    pitch: (req, res) => upsert(req, res, {
      sql: `insert into match_pitch_report
              (match_id, school_id, surface, grass, bounce, pace, favours,
               covers_on, notes, bounce_rating, pace_rating, outfield,
               reported_by, reported_at)
            values ($1, match_school($1), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                    app_user_id(), now())
            on conflict (match_id) do update
              set surface = case when 'surface' = any ($12::text[]) then excluded.surface else match_pitch_report.surface end,
                  grass = case when 'grass' = any ($12::text[]) then excluded.grass else match_pitch_report.grass end,
                  bounce = case when 'bounce' = any ($12::text[]) then excluded.bounce else match_pitch_report.bounce end,
                  pace = case when 'pace' = any ($12::text[]) then excluded.pace else match_pitch_report.pace end,
                  favours = case when 'favours' = any ($12::text[]) then excluded.favours else match_pitch_report.favours end,
                  covers_on = case when 'coversOn' = any ($12::text[]) then excluded.covers_on else match_pitch_report.covers_on end,
                  notes = case when 'notes' = any ($12::text[]) then excluded.notes else match_pitch_report.notes end,
                  bounce_rating = case when 'bounceRating' = any ($12::text[]) then excluded.bounce_rating else match_pitch_report.bounce_rating end,
                  pace_rating = case when 'paceRating' = any ($12::text[]) then excluded.pace_rating else match_pitch_report.pace_rating end,
                  outfield = case when 'outfield' = any ($12::text[]) then excluded.outfield else match_pitch_report.outfield end,
                  reported_by = excluded.reported_by, reported_at = now()
            returning surface, grass, bounce, pace, favours, covers_on, notes,
                      bounce_rating, pace_rating, outfield, reported_at`,
      build: (r) => {
        const b = r.body || {};
        const v = {
          surface: oneOf(b.surface, ["hard", "firm", "soft", "damp"], "surface"),
          grass:   oneOf(b.grass,   ["bare", "light", "covered", "green"], "grass"),
          bounce:  oneOf(b.bounce,  ["low", "even", "variable", "steep"], "bounce"),
          pace:    oneOf(b.pace,    ["slow", "medium", "quick"], "pace"),
          favours: oneOf(b.favours, ["seam", "spin", "batting", "even"], "favours"),
          coversOn: bool(b.coversOn),
          notes: b.notes == null ? null : String(b.notes).slice(0, 2000),
          // The degree beside the character — see the column comments. Either
          // may be given without the other: a groundsman who says "two-paced"
          // and declines to put a number on it has still said something.
          bounceRating: num(b.bounceRating, 1, 10, "bounce_rating"),
          paceRating:   num(b.paceRating,   1, 10, "pace_rating"),
          outfield: oneOf(b.outfield, ["fast", "medium", "slow"], "outfield"),
        };
        // Every field is optional, but a report of nothing at all is a row that
        // says a groundsman filed a report when he did not.
        if (Object.values(v).every((x) => x == null)) throw err("empty_report");
        return { ...v, sent: Object.keys(b) };
      },
      params: (v) => [v.surface, v.grass, v.bounce, v.pace, v.favours, v.coversOn, v.notes,
                      v.bounceRating, v.paceRating, v.outfield, v.sent],
    }),

    // POST /grounds/:id/condition
    //
    // The groundsman's standing record of a ground, as opposed to the square
    // prepared for one fixture. Same shape as the pitch report and the same
    // capability, because it is the same person doing the same job — but keyed
    // on the ground, because that is what the facts belong to. Laid over the
    // record as it stands, the same: last rolled, the roller and last mown are the
    // log's to write (db/231), and a form that does not ask them leaves them alone.
    ground: (req, res) => upsert(req, res, {
      sql: `insert into ground_condition
              (ground_id, school_id, moisture_pct, grass_mm, roller, outfield,
               drainage_min, last_rolled, last_mown, notes, reported_by, reported_at)
            select $1, g.school_id, $2, $3, $4, $5, $6, $7, $8, $9, app_user_id(), now()
              from ground g where g.id = $1
            on conflict (ground_id) do update
              set moisture_pct = case when 'moisturePct' = any ($10::text[]) then excluded.moisture_pct else ground_condition.moisture_pct end,
                  grass_mm = case when 'grassMm' = any ($10::text[]) then excluded.grass_mm else ground_condition.grass_mm end,
                  roller = case when 'roller' = any ($10::text[]) then excluded.roller else ground_condition.roller end,
                  outfield = case when 'outfield' = any ($10::text[]) then excluded.outfield else ground_condition.outfield end,
                  drainage_min = case when 'drainageMin' = any ($10::text[]) then excluded.drainage_min else ground_condition.drainage_min end,
                  last_rolled = case when 'lastRolled' = any ($10::text[]) then excluded.last_rolled else ground_condition.last_rolled end,
                  last_mown = case when 'lastMown' = any ($10::text[]) then excluded.last_mown else ground_condition.last_mown end,
                  notes = case when 'notes' = any ($10::text[]) then excluded.notes else ground_condition.notes end,
                  reported_by = excluded.reported_by, reported_at = now()
            returning moisture_pct, grass_mm, roller, outfield, drainage_min,
                      last_rolled, last_mown, notes, reported_at`,
      build: (r) => {
        const b = r.body || {};
        const v = {
          moisture: num(b.moisturePct, 0, 100, "moisture_pct"),
          grassMm:  num(b.grassMm, 0, 100, "grass_mm"),
          roller:   oneOf(b.roller, ["none", "light", "heavy"], "roller"),
          outfield: oneOf(b.outfield, ["fast", "medium", "slow"], "outfield"),
          // The wet-morning question. Ten hours is the ceiling: past that the
          // answer is "not today", which is a decision and not a measurement.
          drainage: num(b.drainageMin, 0, 600, "drainage_min"),
          lastRolled: date(b.lastRolled, "last_rolled"),
          lastMown:   date(b.lastMown, "last_mown"),
          notes: b.notes == null ? null : String(b.notes).slice(0, 2000),
        };
        if (Object.values(v).every((x) => x == null)) throw err("empty_report");
        return { ...v, sent: Object.keys(b) };
      },
      params: (v) => [v.moisture, v.grassMm, v.roller, v.outfield, v.drainage,
                      v.lastRolled, v.lastMown, v.notes, v.sent],
    }),
  };
}
