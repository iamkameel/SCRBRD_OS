/**
 * SCRBRD — undo, and the boundary that makes it safe.
 *
 * There are two correct ways to undo a ball, and which one applies depends on
 * something the scorer cannot see: whether the server already has it.
 *
 *   NOT SYNCED — the event has only ever existed on this device. Drop it and
 *     re-derive. Exact, unlimited in depth, and leaves no trace, which is
 *     right: a mis-tap corrected two seconds later is not part of the match's
 *     history. "Only ever existed on this device" is narrower than "not yet
 *     acknowledged": it is an event still in the device's outbox that has
 *     never been put in a request (packages/sync SyncEngine.isUnsent). One in
 *     flight, or in a request that never answered, may already be in the
 *     server's log, and is SYNCED for this purpose. And the outbox copy has
 *     to go too, or it is sent anyway and the server records a ball the pad
 *     no longer shows (SCRBRD-074): a `truncate` is the caller's cue to
 *     withdraw it (SyncEngine.withdraw) BEFORE it saves the shorter log.
 *
 *   SYNCED — the server has it, its log is append-only (no UPDATE, no DELETE,
 *     enforced by trigger and by the absence of a policy), and a second device
 *     may already have replayed it. Dropping it locally would leave two devices
 *     disagreeing about history while each stayed internally consistent, with
 *     no evidence left to reconcile them. So the correction is itself an event:
 *     a `void` naming the ball it undoes, appended like any other.
 *
 *   HELD — the server answered for the event and wrote nothing: it refused it
 *     under the Laws, or already holds a different event under its id (db/36;
 *     packages/sync keeps these apart as `held`). It never reached the
 *     server's log and is never sent again, so it is dropped, from wherever it
 *     sits — a void would name an event the server does not have, and be
 *     refused and held in its turn (SCRBRD-071). Dropping it out of the middle
 *     renumbers nothing: every event after it that the server accepted was
 *     judged against a log without it.
 *
 * This is the one place that rule is written. The held sheet's discard
 * (packages/sync held.mjs) is the same move made by hand, and the pad's undo
 * asks this function with the device's outbox (held.mjs `undoOnPad`), whose
 * two answers — held, and never sent — are read here and nowhere else
 * (`boundaryOf`). A device that cannot see its outbox gets the safe answer:
 * everything may be on the server, so every undo is a void.
 *
 * Getting this wrong is not a subtle bug. It is the failure mode where a
 * scorecard is quietly wrong at the end of a match and nobody can say why.
 *
 * The rule lives here rather than in the scoring screen because it is not a UI
 * concern: it will apply identically on a second device during a handover, and
 * two implementations of it would be one too many.
 */
import { KIND } from "./events.mjs";
import { voidEvent } from "./events.mjs";

/** @import { LogEvent } from "./events.mjs" */

/** Events Undo does not walk past one at a time: the innings would lose its
 *  squads. An innings' opening goes only as a whole (openingToTakeBack).
 *  @type {ReadonlySet<string>} */
const FOUNDATION = new Set([KIND.INNINGS_START]);

/** What an innings is chosen with, before a ball: the openers, the opening bowler, the keeper.
 *  @type {ReadonlySet<string>} */
const CHOOSING = new Set([KIND.BATTERS, KIND.BOWLER, KIND.KEEPER]);

/**
 * What a device's outbox knows about an event, by id: the two facts undo
 * needs. packages/sync's SyncEngine is one.
 * @typedef {object} OutboxView
 * @property {(id: string) => boolean} isHeld    the server answered for it and wrote nothing
 * @property {(id: string) => boolean} isUnsent  queued here and never put in a request
 */

/**
 * The outbox of a device with nowhere to send: a match with no server
 * behind it. Nothing it records ever leaves, so every undo may truncate.
 * @type {OutboxView}
 */
export const LOCAL_ONLY = Object.freeze({ isHeld: () => false, isUnsent: () => true });

/**
 * The undo boundary, read off an outbox — the one place its two answers
 * become undoLast's two questions.
 *
 * `null` is a device that cannot see its outbox (a live match whose claim
 * has not succeeded this session): an earlier session may have queued,
 * sent or had refused any event in its log, so everything is SYNCED and
 * every undo is a void. A void is always correct; it only leaves a trace.
 *
 * @param {OutboxView | null} outbox
 * @returns {{isSynced: (ev: LogEvent) => boolean, isHeld: (ev: LogEvent) => boolean}}
 */
export function boundaryOf(outbox) {
  if (!outbox) return { isSynced: () => true, isHeld: () => false };
  return {
    isHeld: (ev) => ev.id != null && outbox.isHeld(ev.id),
    // No id: nothing the outbox could answer for. SYNCED, the safe side
    // (and undoLast cannot void it either, so it reports "none").
    isSynced: (ev) => ev.id == null || !outbox.isUnsent(ev.id),
  };
}

/** What a correction says instead of the ball, and what it leaves as it was: read off the log's voids.
 *  @param {LogEvent[]} events */
function corrections(events) {
  /** @type {Map<string, any>} */ const last = new Map();
  /** @type {any[]} */ const plans = [];   // each innings' last
  for (const { kind, target, innings = 0, replacement, plan } of /** @type {any[]} */ (events)) {
    if (kind !== KIND.VOID) continue;
    if (target != null) last.set(target, replacement);
    if (plan) plans[innings] = plan;
  }
  /** @type {Record<string, any>} */ const patch = Object.assign({}, ...plans.map((p) => p.patch));
  /** @type {Set<string>} */ const gone = new Set(plans.flatMap((p) => p.skip));
  for (const [id, r] of last) if (r) gone.delete(id); else gone.add(id);
  return { last, patch, gone };
}

/**
 * Ids this log has already undone. A ball an approved correction replaced
 * still counts, in its own place; one bowled after the chase was won does not.
 * @param {LogEvent[]} [events]
 * @returns {Set<string>}
 */
export const voidedIds = (events = []) => corrections(events).gone;

/** What a ball keeps when a correction replaces it: where and when it was bowled, and by whom. */
const PLACE = "id seq innings kind clientTs striker nonStriker bowler".split(" ");

/**
 * THE LOG AS IT COUNTS: one innings' events (or a match's) in order, with the
 * voids applied. The one reading of a void: every fold is of this list.
 *
 * An undo's void takes its event out. An approved correction's void carries
 *   replacement  the ball as it should have been. It stands in the old one's
 *                place, under its id; the last approved word on a ball stands.
 *   plan         what keeps every other ball as it was bowled (correction.mjs
 *                works it out). The innings' last plan is the whole of it:
 *     patch[id]    fields one event reads with: a seal's corrected figures, a
 *                  chase's target, the mark on a ball the umpire's count added
 *                  (Law 17.5), and
 *                    pair      who was at each end for this ball: said, by name
 *                    overCall  the umpire's word on the over straight after it
 *     skip[]       events that count for nobody: balls bowled after a chase
 *                  was already won (Law 16.6)
 * `pair` and `overCall` become the events the pad writes for the same facts, so
 * the fold has no second rule. Those carry no id, and `index` is their ball's.
 *
 * @param {LogEvent[]} events
 * @returns {{ev: LogEvent, index: number}[]}
 */
export function standing(events) {
  const { last, patch, gone } = corrections(events);
  /** @type {{ev: any, index: number}[]} */
  const out = [];
  events.forEach((/** @type {any} */ ev, index) => {
    const { id, innings } = ev;
    if (ev.kind === KIND.VOID || gone.has(id)) return;
    const r = last.get(id);
    if (r) {
      /** @type {any} */ const was = ev;
      ev = { ...r };
      for (const k of PLACE) ev[k] = was[k];
    }
    const { pair, overCall: call, ...rest } = patch[id] ?? {};
    if (pair) out.push({ ev: { kind: KIND.BATTERS, innings, ...pair }, index });
    out.push({ ev: patch[id] ? { ...ev, ...rest } : ev, index });
    if (call) out.push({ ev: { kind: KIND.OVER_CALL, innings, call }, index });
  });
  return out;
}

/**
 * How many entries taking this innings' opening back takes with it (Kameel,
 * 25 Dec 2026: a slip is put right where the person stands). The opening is
 * the innings_start, or each of them where the capture was declared again, and
 * the choosing after it. 0 where it may not be taken back: nothing is open, or
 * a ball, a penalty, a wicket or anything else but the choosing stands. Then
 * it is a correction. An entry already undone does not stand.
 * @param {LogEvent[]} [events]  the innings' log
 * @returns {number}
 */
export function openingToTakeBack(events = []) {
  const left = standing(events).map(({ ev }) => ev.kind);
  if (!left.some((k) => FOUNDATION.has(k))) return 0;
  return left.every((k) => FOUNDATION.has(k) || CHOOSING.has(k)) ? left.length : 0;
}

/**
 * The index of the last event that still counts — the one undo should target.
 *
 * Skips voids and anything they have already undone, so pressing undo three
 * times walks back three balls rather than undoing its own corrections.
 * Returns -1 when there is nothing left that may be undone.
 *
 * @param {LogEvent[]} [events]
 * @param {boolean} [opening]  the innings' opening is being taken back, so its
 *   innings_start may be the answer, where openingToTakeBack() lets it go
 * @returns {number}
 */
export function lastUndoableIndex(events = [], opening = false) {
  const voided = voidedIds(events);
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (ev.kind === KIND.VOID) continue;
    if (ev.id != null && voided.has(ev.id)) continue;
    if (FOUNDATION.has(ev.kind)) return opening && openingToTakeBack(events) > 0 ? i : -1;
    return i;
  }
  return -1;
}

/**
 * Undo one event.
 *
 * @param {LogEvent[]} [events]  the innings log
 * @param {object} [opts]
 * @param {OutboxView | null} [opts.outbox]  the device's outbox; when given
 *   (null included), isSynced and isHeld are read from it (`boundaryOf`) and
 *   the two below are ignored. The pad asks this way.
 * @param {(ev: LogEvent) => boolean} [opts.isSynced]  may the server have
 *   this event? False only for one that has never left the device (NOT
 *   SYNCED above). Defaults to treating everything as synced, which is the
 *   SAFE default: it produces a void, and a void is always correct.
 *   Truncation is the optimisation, and an optimisation applied by mistake is
 *   what corrupts a match.
 * @param {(ev: LogEvent) => boolean} [opts.isHeld]  did the server answer
 *   for this event and write nothing? Defaults to no, which leaves every
 *   event to the two rules above. Yes is only for an event the server has
 *   already refused or conflicted on — not one still waiting to be sent, which
 *   the outbox will still deliver.
 * @param {boolean} [opts.opening]  one step of taking the innings' opening
 *   back: asked openingToTakeBack() times, last entry first, as every undo is
 * @param {string} [opts.reason]  carried on the void
 * @param {string} [opts.voidId]  the id the void is recorded under, minted by
 *   the caller (newEventId). A void with no id cannot be sent: the outbox
 *   takes events by id, and the pad offers it only what has one.
 * @returns {{events: LogEvent[], action: "truncate" | "drop" | "void" | "none", target: LogEvent | null}}
 *   `truncate`: an event that never left the device; the caller withdraws
 *   its outbox copy before saving the log. `drop`: a held event taken out of
 *   the log; the caller lets its held copy go.
 */
export function undoLast(events = [], opts = {}) {
  const { reason = "scorer_undo", voidId } = opts;
  const { isSynced = () => true, isHeld = () => false } =
    opts.outbox !== undefined ? boundaryOf(opts.outbox) : opts;
  const i = lastUndoableIndex(events, opts.opening === true);
  if (i < 0) return { events, action: "none", target: null };
  const target = events[i];

  // Held: never on the server, never to be. Out of the log wherever it is,
  // last or not, and no void — see HELD above.
  if (isHeld(target)) return { events: events.filter((_, k) => k !== i), action: "drop", target };

  // Truncation is only available when the event is both unsynced AND the last
  // thing in the log. An unsynced event with voids sitting after it cannot be
  // spliced out without renumbering what the server may already hold, so it
  // gets a void like any other.
  if (i === events.length - 1 && !isSynced(target)) {
    return { events: events.slice(0, -1), action: "truncate", target };
  }

  // An event with no id cannot be named by a void, so it cannot be undone once
  // it has left the device. This is reported rather than silently ignored: a
  // scoring surface that mints ids for some events and not others is a bug
  // that would otherwise only surface as an undo button that does nothing.
  if (target.id == null) return { events, action: "none", target };

  return {
    events: [...events, voidEvent({ target: target.id, innings: target.innings ?? 0, reason, ...(voidId != null ? { id: voidId } : {}) })],
    action: "void",
    target,
  };
}

/**
 * The log, one list per innings, in innings order, from either shape a caller
 * holds: a match's flat log (each event's `innings` says which) or the pad's
 * list of logs by innings. An innings whose opening was taken back is no
 * innings yet, as deriveMatch() has it: nothing in it stands, so it is left out.
 * @param {LogEvent[] | LogEvent[][]} events
 * @returns {Map<number, LogEvent[]>}
 */
export function byInningsOf(events) {
  /** @type {Map<number, LogEvent[]>} */
  const out = new Map();
  if (events.some((e) => Array.isArray(e))) {
    /** @type {LogEvent[][]} */ (events).forEach((evs, i) => { if (evs?.length) out.set(i, evs); });
  } else {
    for (const ev of /** @type {LogEvent[]} */ (events)) {
      const i = ev.innings ?? 0;
      const list = out.get(i);
      if (list) list.push(ev); else out.set(i, [ev]);
    }
  }
  return new Map([...out].filter(([, evs]) => standing(evs).length).sort((a, b) => a[0] - b[0]));
}
