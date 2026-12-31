/**
 * What this phone holds sends itself, for a match whose pad is closed.
 *
 * A scorer keys an innings with no signal, closes the pad and is on Today when
 * the signal returns. While SCRBRD is open and he is signed in, on any screen,
 * his balls go: every match on this phone, one after the other, by the pad's
 * own code (PadSync, SyncEngine, tryAttach) and so by its rules: the same
 * order, device, token and gate; the toss first; a refused or held event stays
 * for a person and is never sent again.
 *
 * IT IS NARROWER THAN THE PAD, because nobody is looking at the match:
 *   - his own balls only: every queued event names who scored it, and one that
 *     names someone else, or nobody, leaves the whole queue where it is (a
 *     Pilot Match or a check book somebody else began goes only when he signs
 *     in, from its pad too);
 *   - his sign-in only, never the pad's resume credential: signed out, or
 *     another person signed in, nothing goes;
 *   - it never changes what the pad has saved: a log that differs from the
 *     server's, either way, waits for the pad (tryAttach, intent "send");
 *   - it never takes over: a pen that moved on, a handover, a finished match
 *     or another toss stops it, and is not asked about again until he has been
 *     in that match's pad or opened SCRBRD afresh. Today says why.
 *   - a Pilot Match goes only once its own pad has put it on SCRBRD.
 * The open pad wins (lib/oneSender.js).
 *
 * WHY THERE IS NO SERVICE WORKER SEND OR BACKGROUND SYNC. The sign-in is in the
 * page's memory and nowhere else (lib/api.js), so a worker woken after the app
 * is closed has nobody to send as; giving it one would leave a working key to a
 * school's match on a phone nobody is holding. And Background Sync is not in
 * Safari or Firefox, so an iPhone at the ground would be promised what it does
 * not do. So balls go while SCRBRD is open, and Today says so. An installed app
 * would add the rest: a key in the phone's own keystore, and the system waking
 * the app to send when signal returns, with it closed or the phone locked.
 */
import { RETRY } from "@scrbrd/sync";
import { signedIn } from "../lib/api.js";
import { CheckBookSync } from "../lib/checkBook.js";
import { outboxCounts } from "../lib/deviceMatches.js";
import { forgetSaid, padIsOpen, saidOf, sendsAlone, whileFree, whyWaits } from "../lib/oneSender.js";
import { isPilotId, loadMatch } from "../lib/persist.js";
import { loadPilot } from "../lib/pilot.js";
import { profile } from "../lib/session.js";
import { PadSync } from "../lib/sync.js";

/** With no answer from the server: how long to the next try. A signal that returns is tried at once. */
const AGAIN_MS = [3000, 5000, 15000, 30000, 60000];
/** Reasons that time or a sign-in lifts; any other waits for a person. */
const LATER = new Set([...RETRY, "pad_not_open", "offline", "not_signed_in", "session_expired", "pad_opened", "outbox_unavailable"]);
const CHECK = "#check";

const me = () => (signedIn() ? profile()?.user?.id ?? null : null);
const stop = (/** @type {string} */ why) => new Error(why, { cause: null });

/** The pad's connection with nobody at the pad. */
export class HeldSync extends PadSync {
  /** @param {any} args  PadSync's, and `cut`: rejects when a pad opens on this match */
  constructor({ cut, ...args }) { super({ ...args, intent: "send" }); this.cut = cut; }

  /** The turn is already this send's (lib/oneSender.js whileFree). */
  takeTurn() { return null; }
  holdWake() {}
  /** Balls for the lead's review go from the pad, where the person is told. */
  forReview() { return null; }
  async padRecord() { return null; }
  ensurePad() { return null; }

  /** @param {string} path @param {any} [opts] */
  async call(path, opts) {
    await Promise.race([this.cut, null]);
    if (me() !== this.userId) throw stop("not_signed_in");
    const answer = super.call(path, opts);
    // A read is dropped when a pad opens. A claim or balls on their way are waited for (the pad gives them two
    // seconds): one that lands after the pad's own claim would look like another phone's.
    return opts?.method === "POST" && !path.endsWith("/heartbeat") ? answer : Promise.race([answer, this.cut]);
  }
}

/** The same, for a check book. */
class HeldBook extends CheckBookSync {
  /** @param {any} args */
  constructor({ cut, ...args }) { super(args); this.cut = cut; }
  takeTurn() { return null; }
  /** @param {string} id @param {any[]} batch */
  async send(id, batch) {
    await Promise.race([this.cut, null]);
    if (me() !== this.userId) throw stop("not_signed_in");
    return super.send(id, batch);
  }
}

/**
 * One queue, sent as far as it goes.
 * @param {string} key   the queue's name: a match's id, or a check book's (`<id>#check`)
 * @param {string} userId
 * @param {Promise<never>} cut
 * @returns {Promise<string | null>}  null: all of it is on the server; else why not
 */
export async function sendQueue(key, userId, cut) {
  const book = key.endsWith(CHECK);
  const matchId = book ? key.slice(0, -CHECK.length) : key;
  const pilot = isPilotId(matchId) ? await loadPilot(matchId) : null;
  if (pilot?.pilot?.by && pilot.pilot.by !== userId) return "theirs";
  // Its first contact, and whether its names may go, are its pad's.
  if (isPilotId(matchId) && pilot?.pilot?.server !== "created") return "first_time";
  const log = book ? [] : (await loadMatch(matchId))?.events ?? [];

  /** @type {any} */
  const s = book
    ? new HeldBook({ matchId, userId, cut, onStatus: () => {} })
    : new HeldSync({
      matchId, userId, cut,
      // Created already, and its names left alone: of PadSync's parts for a Pilot Match, only these two are asked.
      pilot: pilot ? { roster: () => pilot.pilot.roster, state: async () => ({ ...pilot.pilot, namesMayGo: false }) } : undefined,
      hooks: { padLog: () => log, adopt: () => false, restore: () => {}, onStatus: () => {},
        // The server's toss is another: the pad opens the innings again from it, so the pad does.
        followToss: () => { throw stop("toss_differs"); } },
    });
  try {
    const engine = await s.open();
    if (!engine) return s.reason ?? "outbox_unavailable";
    if (!engine.pending.length) return null;
    if (engine.pending.some((/** @type {any} */ e) => e.scorerId !== userId)) {
      const first = engine.pending[0].scorerId;
      return book && first && first !== userId ? "theirs" : "not_yours";
    }
    if (!book) {
      await s.attach();
      if (!engine.attached) return s.reason ?? "unreachable";
    }
    /** @type {any} */ let r;
    do { r = await engine.sync(); } while (r.flushed > 0 && r.remaining > 0 && engine.attached);
    if (engine.pendingCount) return (s.halted && s.reason) || engine.lastError || "unreachable";
    return engine.rejected.length ? "review" : null;
  } finally { s.stop(); }
}

/** @type {Promise<boolean> | null} */
let round = null;
/** Every queue here that may go. True: some of it is still to go, by itself. */
const sendAll = () => (round ??= (async () => {
  const who = me();
  if (!who || !sendsAlone()) return false;
  const counts = await outboxCounts();
  let left = false;
  for (const [key, n] of counts?.pending ?? []) {
    if (!n || padIsOpen(key) || whyWaits(key)) continue;
    if (me() !== who) return false;
    const why = await whileFree(key, (cut) => sendQueue(key, who, cut).catch((e) => e?.message || "unreachable").then((w) => ({ why: w })));
    // Another tab has it, or a pad has just opened on it: look again later.
    if (!why) { left = true; continue; }
    const later = why.why != null && LATER.has(why.why);
    if (later) left = true;
    saidOf(key, later ? null : why.why);
    // The server did not answer for this one: it will not for the next.
    if (later && why.why !== "pad_opened") break;
  }
  return left;
})().catch(() => true).finally(() => { round = null; }));

/** For the app's life, while somebody is signed in. @returns {() => void} */
export function sendWhileOpen() {
  let off = false, tries = 0;
  /** @type {any} */ let timer;
  const go = async () => {
    clearTimeout(timer);
    const left = await sendAll();
    if (off || !left) { tries = 0; return; }
    clearTimeout(timer);
    timer = setTimeout(go, AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)]);
  };
  const now = () => { tries = 0; go(); };
  const seen = () => { if (document.visibilityState === "visible") now(); };
  const on = ["online", "scrbrd:signed-in", "scrbrd:pad-closed"];
  for (const e of on) window.addEventListener(e, now);
  document.addEventListener("visibilitychange", seen);
  go();
  return () => {
    off = true;
    clearTimeout(timer);
    for (const e of on) window.removeEventListener(e, now);
    document.removeEventListener("visibilitychange", seen);
    forgetSaid();
  };
}
