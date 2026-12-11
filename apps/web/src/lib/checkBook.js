/**
 * SCRBRD — the check book's connection to the server (SECOND_SCORER, db/183).
 *
 * The check book is a second scorer's book of every ball: the away side's
 * scorer (or the home side's standby) scores each ball on his own pad and his
 * balls are held beside the match's log, never in it. This is its outbox: the
 * one engine (@scrbrd/sync SyncEngine) in its check mode — no token, no claim,
 * no take-over, no handover, no toss; every event marked `book: "check"` —
 * on its own storage namespace, so it never shares a queue with a pen's pad on
 * the same phone. The pen's connection (lib/sync.js PadSync) is not touched.
 *
 * It also carries the words the two pads say about the books (Kameel, 2 Dec
 * 2026, 23:25): the line at each over's end, the differences waived for the
 * umpires, and when they come up again (a drinks break, a dismissal, play
 * stopped: on this pad from its own log, and drinks from the other pad's book
 * too). Pure helpers, proved under node (apps/web/test/check-book.test.mjs).
 */
import { SyncEngine, indexedDbStorage } from "@scrbrd/sync";
import { api, signedIn } from "./api.js";
import { failureReason } from "./sync.js";
import { deviceId } from "./device.js";

const RETRY_MS = 4000;
const online = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

/** Refusals that no retry lifts: a person acts. */
const STOPS = new Set(["not_permitted", "one_book_each", "check_book_closed", "check_book_full", "no_check_book", "other_device", "device_mismatch", "mixed_books"]);

export class CheckBookSync {
  /**
   * @param {{matchId: string, userId?: string, onStatus: (s: any) => void}} args
   */
  constructor({ matchId, userId, onStatus }) {
    this.matchId = matchId;
    this.userId = userId;
    this.onStatus = onStatus;
    /** @type {SyncEngine | null} */
    this.engine = null;
    this.stopped = false;
    this.reason = null;
    this.halted = false;
    this.timer = null;
    this.onOnline = () => { if (!this.stopped && !this.halted) this.engine?.sync().catch(() => {}); this.status(); };
    this.onOffline = () => this.status();
  }

  async open() {
    const device = deviceId();
    const engine = new SyncEngine({
      matchId: this.matchId, deviceId: device, scorerId: this.userId ?? "", epoch: null, innings: 0, book: "check",
      // Its own namespace: never the pen's queue for this match on this phone.
      storage: indexedDbStorage({ matchId: `${this.matchId}#check`, deviceId: device }),
      isOnline: online,
      transport: (id, batch) => this.send(id, batch),
      onChange: () => this.status(),
    });
    try { await engine.init(); }
    catch { this.reason = "outbox_unavailable"; this.halted = true; this.status(); return null; }
    if (this.stopped) return null;
    this.engine = engine;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onOnline);
      window.addEventListener("offline", this.onOffline);
    }
    this.timer = setInterval(() => {
      if (this.stopped || this.halted) return;
      if (engine.pendingCount) engine.sync().catch(() => {});
    }, RETRY_MS);
    this.status();
    return engine;
  }

  /** @param {string} id @param {any[]} batch */
  async send(id, batch) {
    if (!signedIn()) { this.reason = "not_signed_in"; throw new Error("not_signed_in"); }
    try {
      const res = await api(`/api/matches/${id}/events`, { method: "POST", body: { events: batch } });
      this.reason = null;
      return res;
    } catch (e) {
      const why = failureReason(e);
      if (STOPS.has(why)) { this.reason = why; this.halted = true; }
      throw new Error(why, { cause: e });
    }
  }

  // The pen's doors: a check book has none. Here so the pad can call them blind.
  attach() {} settleFork() {} forReview() {} handedOver() {} reattach() {} dismissNote() {} release() {}

  status() {
    if (this.stopped) return;
    const e = this.engine;
    this.onStatus({
      checkBook: true, open: !!e, attached: !!e, halted: this.halted,
      reason: this.reason ?? e?.lastError ?? null,
      online: online(), signedIn: signedIn(),
      pending: e?.pendingCount ?? 0, pendingList: e ? e.pending.slice() : [],
      held: e?.heldCount ?? 0, heldList: e ? e.held.slice() : [],
      heldReason: e?.held?.length ? e.held[e.held.length - 1].reason : null,
      rejected: 0, rejectedList: [], syncing: !!e?.syncing, tossPending: false, secondAccount: 0,
    });
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onOnline);
      window.removeEventListener("offline", this.onOffline);
    }
  }
}

// ── The words (pure) ──────────────────────────────────────────────

/** The moments a waived difference comes up again (Kameel, 23:25). */
export const SETTLE_TRIGGER = Object.freeze({ OVER_END: "over_end", DRINKS: "drinks", DISMISSAL: "dismissal", STOPPAGE: "stoppage" });

/**
 * Each over the books differ on, with the scorers' last word on it:
 *   open     differs, and nobody has said anything: the line asks them to confer
 *   waived   "carry on, take it to the umpires", or one scorer's "settled"
 *            alone (db/183 F6: settled needs both): flagged on both pads
 *   settled  both agreed which book was right; the correction is still to come
 * An over whose books now agree has nothing to say, whatever was recorded.
 * @param {{overs?: any[], flags?: any[]}} r  GET /check-book/overs
 */
export function differences(r) {
  const flags = new Map((r?.flags ?? []).map((f) => [`${f.innings}:${f.over}`, f]));
  return (r?.overs ?? []).filter((o) => o.state === "differ").map((o) => {
    const f = flags.get(`${o.innings}:${o.over}`);
    return { ...o, key: `${o.innings}:${o.over}`, status: !f ? "open" : f.outcome === "waived" ? "waived" : "settled", flag: f ?? null };
  });
}

/**
 * The line beside the pad's state, in words (text with an icon, never colour
 * alone; it changes only when an over ends).
 * @param {any} r  GET /check-book/overs, or null before the first answer
 * @param {{party: "pen"|"check", pending?: number, offline?: boolean, stopped?: string|null}} o
 * @returns {{words: string, tone: "quiet"|"differ"|"waiting", flagged: string|null} | null}
 */
export function checkLine(r, { party, pending = 0, offline = false, stopped = null }) {
  if (party === "check" && stopped) {
    const why = stopped === "check_book_closed" ? "the check book has closed"
      : stopped === "one_book_each" ? "you hold the pen: one book each"
      : stopped === "check_book_full" ? "the check book is full"
      : stopped === "not_signed_in" || stopped === "session_expired" ? "sign in to send" : "this phone may not send it";
    return { words: `Check book stopped: ${why}${pending ? ` · ${pending} on this phone` : ""}`, tone: "differ", flagged: flaggedWords(r) };
  }
  if (party === "check" && offline && pending > 0) {
    return { words: `Check book saved on this phone · ${pending} to send`, tone: "waiting", flagged: flaggedWords(r) };
  }
  if (!r) return party === "check" ? { words: "Check book · waiting for the first over", tone: "quiet", flagged: null } : null;
  if (party === "pen" && r.books === 1 && !r.open) return { words: "One scorer · no check book", tone: "quiet", flagged: null };
  const flagged = flaggedWords(r);
  if (r.waiting) {
    const n = r.current?.mineDone ?? 0;
    return { words: `Over ${n} · waiting for the other book`, tone: "waiting", flagged };
  }
  const last = (r.overs ?? [])[r.overs.length - 1];
  if (!last) return { words: party === "pen" ? "Check book open · no over compared yet" : "Check book · no over compared yet", tone: "quiet", flagged };
  const d = differences(r).find((x) => x.key === `${last.innings}:${last.over}`);
  if (last.state === "agree") return { words: `${last.label} · books agree`, tone: "quiet", flagged };
  if (d?.status === "settled") return { words: `${last.label} · settled · waiting for the correction`, tone: "waiting", flagged };
  // One scorer has said settled, this one not yet: it stays for the umpires
  // until he says so too (F6).
  const mineWord = d?.flag?.[party] ?? null, otherWord = d?.flag?.[party === "pen" ? "check" : "pen"] ?? null;
  if (d?.status === "waived" && otherWord === "settled" && mineWord !== "settled")
    return { words: `${last.label} · settled on the other book · Confer`, tone: "differ", flagged };
  if (d?.status === "waived") return { words: `${last.label} · books differ · for the umpires`, tone: "differ", flagged };
  return { words: `${last.label} · books differ · Confer`, tone: "differ", flagged };
}

/** "1 difference for the umpires · over 7", or null. @param {any} r */
export function flaggedWords(r) {
  const w = differences(r).filter((d) => d.status === "waived");
  if (!w.length) return null;
  const overs = w.map((d) => String(d.over + 1));
  return `${w.length} ${w.length === 1 ? "difference" : "differences"} for the umpires · over${w.length === 1 ? "" : "s"} ${overs.join(", ")}`;
}

/**
 * Which moment, if any, the pad's own log has just reached that brings the
 * waived differences up again: play stopped, drinks (the `drinks` event the
 * pad menu's Drinks writes, 11 Dec 2026) or a wicket. Compared between the
 * log as last seen and as now, so it works with no signal.
 * @param {any[]} before  the current innings' events, last look
 * @param {any[]} after   the current innings' events, now
 * @returns {"dismissal" | "stoppage" | "drinks" | null}
 */
export function triggerBetween(before, after) {
  const seen = new Set((before ?? []).map((e) => e?.id));
  const fresh = (after ?? []).filter((e) => e?.id && !seen.has(e.id));
  if (fresh.some((e) => e.kind === "play_stopped")) return "stoppage";
  if (fresh.some((e) => e.kind === "drinks")) return "drinks";
  if (fresh.some((e) => (e.kind ?? "ball") === "ball" && (e.type === "W" || (e.dismissal != null && e.dismissed != null)))) return "dismissal";
  return null;
}

/**
 * Drinks marked on the OTHER pad since the last look (11 Dec 2026): the
 * break is the match's, so either scorer's tap brings the waived
 * differences up on both phones. GET /check-book/overs answers how many
 * drinks each book holds (`drinks: {pen, check}`), never where or whose
 * phone; a count that grows is a new break. The first answer only sets the
 * mark (null before it), so opening a pad mid-match raises nothing.
 * @param {number | null} seen   the other book's count at the last look
 * @param {any} r                GET /check-book/overs
 * @param {"pen" | "check"} party  this pad's book
 * @returns {{now: number | null, fresh: boolean}}
 */
export function otherDrinks(seen, r, party) {
  const n = r?.drinks?.[party === "pen" ? "check" : "pen"];
  if (!Number.isInteger(n)) return { now: seen, fresh: false };
  return { now: n, fresh: seen != null && n > seen };
}

/** The flag's lead words for each moment. @type {Readonly<Record<string, string>>} */
export const MOMENT_WORDS = Object.freeze({ dismissal: "Wicket", stoppage: "Play stopped", drinks: "Drinks" });

// The server's doors are lib/checkBookApi.js, in their own module so a page
// that only offers the door (the match page) never pulls the outbox in.
