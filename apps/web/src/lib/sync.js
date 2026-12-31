/**
 * SCRBRD — the scorer's connection to the server.
 *
 * Runs a durable outbox: every ball is written to IndexedDB before it counts
 * as recorded, sent when this device holds the scoring token and has a
 * connection, and retried when it does not.
 *
 * WHAT THIS MODULE PROMISES, AND WHAT IT DOES NOT
 * ──────────────────────────────────────────────
 * It promises that a ball the scorer taps is never lost. It does NOT promise
 * that the ball has reached the server, and the scoring surface must never
 * wait for it to. A school ground has no signal; the board updates on tap and
 * the outbox catches up later. Everything here is best-effort by design.
 *
 * There are two separate durable stores under the scorer and they are not
 * redundant:
 *
 *   persist.js  keeps the WHOLE LOG so a reload rebuilds the match. It is what
 *               the scorer is looking at.
 *   this outbox keeps the events NOT YET ACKNOWLEDGED so a reload does not
 *               forget to send them. It is what the rest of the school is
 *               waiting for.
 *
 * A match that is fully synced has an empty outbox and a full log; a phone that
 * has been offline all afternoon has both. Losing either one loses something
 * different.
 *
 * THE OUTBOX EXISTS BEFORE THE TOKEN (SCRBRD-078)
 * ──────────────────────────────────────────────
 * It used to be created only once a claim succeeded, and the claim ran once,
 * on mount. A pad that opened with no signal therefore recorded into its log
 * and nowhere else, and never tried again when the signal came back. Now the
 * outbox opens with the pad, UNATTACHED: everything recorded is queued on disk
 * at once, stamped with the token generation this device last held, and sent
 * only after the device holds the token again — which it keeps trying for,
 * on `online` and on a backing-off timer, for as long as the reason is the
 * network. A refusal (someone else is scoring, a handover is waiting, the
 * match is finished, two logs have forked) is said in words and not asked
 * again on a timer. The rules for attaching are packages/sync attach.mjs.
 *
 * A TAKE-OVER IS A PERSON'S ACT (db/126, Kameel 30 Oct 2026)
 * ─────────────────────────────────────────────────────────
 * A claim over a match another device held is refused by the database,
 * `held_elsewhere`, however long ago its lease lapsed. The pad says so with
 * the time of the server's last ball and offers "Take over"; only that press
 * (attach("takeover")) takes it, over the generation shown, and the server
 * writes an audit row. Opening the fixture, or "Try again", never does.
 *
 * THE LEASE (SCRBRD-078)
 * ─────────────────────
 * The server keeps a device's lease for 90 s after the last write it took,
 * or the last heartbeat. The pad HEARTBEATS while it is attached and the page
 * is in view (every HEARTBEAT_MS, the match-day audit's B1, Kameel 30 Oct
 * 2026): a wicket, drinks or the innings break no longer let the lease lapse
 * under a phone that is still scoring. And while attached it holds a screen
 * wake lock where the browser has one, so the screen does not lock between
 * balls (a browser without the Wake Lock API simply goes without).
 *
 * The server keeps a device's lease for 90 s after the last write it took.
 * A phone that was offline for longer sent everything it had queued straight
 * into quarantine — the lease check failed for the whole batch — and was told
 * "Sent". Every flush now passes the gate below first: a lease not known to
 * be fresh is checked, a lapsed lease that is still this device's (nobody has
 * claimed since: the generation has not moved) is taken back and the queue
 * goes out under it, and anything else is a stop, in words.
 *
 * THE SESSION (SCRBRD-078)
 * ───────────────────────
 * The API token lives in memory only (lib/api.js says why) and a reload
 * loses it; it also expires. A pad that is signed out says so — "sign in to
 * send 5 balls" — keeps everything queued, and never falls back to anything
 * that is not the server.
 *
 * THE RESUME CREDENTIAL (SCRBRD-078 option B)
 * ─────────────────────────────────────────
 * Unless it holds this match's resume credential (lib/padKey.js): issued
 * right after a claim made signed in, it signs this match's heartbeat,
 * claim, events and toss read, and nothing else. Once the pad has one, those
 * five go out under it whether or not anybody is signed in — so a reload, or
 * a token that ran out mid-match, changes nothing: the pad re-attaches and
 * sends by itself. When the server says it has ended (midnight, the token
 * moved, the match over, a sign-out, the office), the pad forgets it and
 * falls back to the sign-in if there is one, and otherwise says, in words,
 * that scoring on this phone has ended until somebody signs in. The rest of
 * the app is signed out throughout: nothing else can use it.
 *
 * A PILOT MATCH (PILOT_MATCH_PHASE2 §3.1, slice 3)
 * ───────────────────────────────────────────────
 * The same engine, the same gate, heartbeat, wake lock and take-over, with
 * three things injected (`pilot`): the routes (/api/pilot/:uuid/…, not
 * /api/matches/:id/…), the transport, which puts every event through
 * lib/pilotWire.js before it leaves (one that would carry a name is held on
 * this phone as `name_on_wire`, never sent), and first contact: before its
 * first claim, the match is created on the server (pilot_create), then its
 * names are put — only when the server says names may go (the counsel
 * fallback, §14 item 1). A refusal of the create (no grant, phase 2 off)
 * is `pilot_refused`: nothing is sent, and the pad keeps the match as a
 * Practice Match (§3.3 step 2). A Pilot Match has no resume credential yet
 * (slice 3b): signed out, it says "sign in to send", as any pad does.
 * A practice id is refused by both locks below before any of this is read.
 */
import { SyncEngine, indexedDbStorage, tryAttach, tossDecision, padLogFrom, RETRY } from "@scrbrd/sync";
import { fromRow, tossFromRow, standing } from "@scrbrd/scoring";
import { api, signedIn, PAD_TIMEOUT_MS } from "./api.js";
import { deviceId } from "./device.js";
import { profile } from "./session.js";
import { padTakes } from "./oneSender.js";
import { isPracticeId, isPilotId } from "./persist.js";
import { PAD_NOT_OPEN } from "./padOpens.js";
import { pilotWire, pilotUnwire } from "./pilotWire.js";
import { padResumeSupported, loadPadCredential, mintPadCredential, forgetPadCredential, padApi, padEnded } from "./padKey.js";

const RETRY_MS = 4000;
/** Backoff for an attach that failed for want of the network, capped. */
const ATTACH_BACKOFF = [2000, 5000, 15000, 30000, 60000];
/** How often a signed-out pad with no server asks again whether there is one. */
const REACH_MS = 5000;
/**
 * How long after the server last extended the lease the gate trusts it. The
 * lease is 90 s. Any loss of signal, or a request that got no answer, ends
 * the trust at once.
 */
const LEASE_TRUST_MS = 45000;
/**
 * How often an attached pad in view tells the server it is still scoring.
 * The lease is 90 s; SCORING_HANDOVER_SPEC §3 asks for ~20 s, which leaves
 * three missed beats of room. A beat is skipped when a send has just
 * refreshed the lease.
 */
const HEARTBEAT_MS = 20000;

/**
 * What went wrong with a request, as a reason the pad can say.
 * `api()` throws ApiError on a non-2xx and the fetch's own error when there
 * was no answer at all (no signal, a timeout).
 * @param {any} e
 * @returns {string}
 */
export function failureReason(e) {
  // Our own Error(reason), thrown by send() and the gate with a reason the
  // pad already says ("unreachable", "pad_ended", …), is that reason.
  if (e && e.name === "Error" && /^[a-z][a-z_]*$/.test(e.message ?? "") && e.cause !== undefined) return e.message;
  if (e?.name === "ApiError") {
    // The resume credential has ended (SCRBRD-078): only a sign-in changes that.
    if (padEnded(e)) return "pad_ended";
    if (e.status === 401) return "session_expired";
    if (e.status >= 500) return "server_error";
    return e.code || `http_${e.status}`;
  }
  if (e?.message === "session_expired") return "session_expired";
  return "unreachable";
}

const online = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

/**
 * One pad's connection to the server: its outbox, and the token.
 *
 * `hooks.padLog()` is the pad's log as it is now; `hooks.adopt(log)` replaces
 * it with the server's; `hooks.restore(orphans)` puts back queued events its
 * saved log lost; `hooks.followToss(serverToss)` re-opens the first innings
 * from the server's toss; `hooks.forked(reconcile)` writes the pad's log aside
 * when it has forked from the server's (P5); `hooks.onStatus(status)` is told
 * everything the pad shows. None of them may throw.
 */
/**
 * What a Pilot Match's pad gives PadSync (lib/pilot.js keeps the record).
 * @typedef {object} PilotMode
 * @property {() => import("./pilotWire.js").PilotRoster} roster   slot id to name, and the sides' names
 * @property {() => Promise<{server: string, namesSent: boolean, namesMayGo?: boolean, namesPurged?: boolean} | null>} state  where it stands with the server
 * @property {(o: {sidesMayGo: boolean}) => any} createBody   pilot_create's body (lib/pilot.js createBody)
 * @property {() => {rows: {slot: string, name: string}[]}} namesBody
 * @property {() => Promise<unknown>} created   pilot_create said yes
 * @property {() => Promise<unknown>} namesPut  the names are on the server
 * @property {(reason: string) => Promise<unknown>} onRefused  the server will not take it: it stays on this phone
 */

export class PadSync {
  /**
   * @param {object} args
   * @param {string} args.matchId
   * @param {string|undefined} args.userId
   * @param {"open"|"restore"|"takeover"|"send"} args.intent
   * @param {{padLog: () => any[][], adopt: (log: any[][]) => boolean, restore: (orphans: any[]) => void,
   *          followToss: (toss: any) => void, onStatus: (s: any) => void,
   *          forked?: (reconcile: any) => void | Promise<void>}} args.hooks
   * @param {PilotMode} [args.pilot]  a Pilot Match (its id starts `pilot-`): the routes, the wire, first contact
   */
  constructor({ matchId, userId, intent, hooks, pilot }) {
    this.matchId = matchId;
    /**
     * A Pilot Match's injected parts, or null for a fixture. Only for a
     * `pilot-` id: anything else given one is a fixture, as before.
     * @type {PilotMode | null}
     */
    this.pilot = pilot && isPilotId(matchId) ? pilot : null;
    /** Where this match's pad routes are: a fixture's, or a Pilot Match's (by its uuid). */
    this.base = this.pilot ? `/api/pilot/${matchId.slice("pilot-".length)}` : `/api/matches/${matchId}`;
    this.userId = userId;
    this.intent = intent;
    this.hooks = hooks;
    /** @type {SyncEngine|null} */
    this.engine = null;
    this.stopped = false;
    /** Why the device is not attached, or why it stopped sending: a reason the pad says in words. */
    /** @type {string | null} */ this.opensAt = null;
    this.reason = null;
    /** A stop no timer lifts: a person acts (refusals, a fork, a toss conflict). */
    this.halted = false;
    this.attempt = 0;
    this.leaseAt = 0;
    this.attaching = null;
    this.conflict = null;
    /**
     * The server's count of this device's events held for review, at the last
     * read of its log, and how many this session's engine had then (SCRBRD-089;
     * serverLog(), status()). null until the server has been asked.
     * @type {{server: number, seen: number} | null}
     */
    this.review = null;
    /**
     * This match's resume credential (lib/padKey.js): undefined until the
     * store has been asked, null when there is none (or it has ended).
     * @type {any}
     */
    this.pad = undefined;
    /** Why the server ended the last one ("expired", "token_moved", …), or null. */
    this.padEnd = null;
    /** An issue in flight, so two claims do not ask twice. */
    this.minting = null;
    this.timer = null;
    this.retryTimer = null;
    this.hbTimer = null;
    /** A heartbeat in flight. */
    this.beating = false;
    /** This pad's turn to send (lib/oneSender.js), from open() to stop(). @type {ReturnType<typeof padTakes> | null} */
    this.turn = null;
    /** This device put the pen down from the end screen (db/171, release()). */
    this.released = false;
    /** Taking the pen again after a release: restamp every queued event to the new generation. */
    this.rebaseAfterRelease = false;
    /** The screen wake lock while attached (navigator.wakeLock), and a request in flight. */
    this.wakeLock = null;
    this.waking = false;
    /**
     * The server's last ball, from the last read of its log: its time
     * (server_ts, the figure match_live_score.last_ball_at reports) and seq.
     * @type {{at: string|null, seq: number|null} | null}
     */
    this.serverLast = null;
    /**
     * A refusal a person may confirm past (db/126): another device held this
     * match and its lease lapsed. The generation the person is shown, which
     * is the one "Take over" asks for, and the server's last ball then.
     * @type {{epoch: number|null, at: string|null, seq: number|null} | null}
     */
    this.heldElsewhere = null;
    /**
     * The incoming scorer's note (the audit's P4): this device now holds a
     * match another device scored, and this is how far the server's log got.
     * Shown until the scorer says they have checked it.
     * @type {{at: string|null, seq: number|null} | null}
     */
    this.takeoverNote = null;
    /** Why the outbox could not open (P6): this phone cannot queue anything. */
    this.outboxError = null;
    /** Balls sent for a person's review (P5/P7) in flight, and why the last try failed. */
    this.reviewing = null;
    this.reviewError = null;
    /**
     * For the device holding the pen (TWO_PHONES R3, db/135): balls from
     * another phone set aside on this match, not yet decided — as the last
     * heartbeat or send said. 0 until the server says otherwise.
     */
    this.secondAccount = 0;
    /**
     * Whether the server answered the last time a signed-out pad asked
     * (/api/health, which needs no session): null before it has asked.
     * `navigator.onLine` alone is not the signal: it is true on a phone with
     * a connection that reaches nothing (a ground's weak signal, a captive
     * portal) and, under some browsers, in a tab its service worker serves.
     * A pad that is signed out cannot learn it from a failed claim — it never
     * makes one — so it asks, and offers a sign-in only when the server is
     * there to take it.
     * @type {boolean|null}
     */
    this.reachable = null;
    this.onOnline = () => {
      if (this.stopped) return;
      this.reachable = null;
      if (this.engine?.attached) { if (!this.halted) this.engine.sync().catch(() => {}); }
      else if (!this.halted) this.attach();
      this.status();
    };
    // Losing the signal changes what the pad can offer (no sign-in without
    // it), so the pad is told. And the lease is no longer known to be live —
    // the server lets it lapse 90 s after the last write it took — so the
    // next flush asks before it sends, however soon the signal comes back.
    this.onOffline = () => {
      if (this.stopped) return;
      this.leaseAt = 0;
      if (!this.engine?.attached && !this.halted && this.reason !== "not_signed_in" && this.reason !== "session_expired") this.reason = "offline";
      this.status();
    };
  }

  /**
   * Open the outbox (unattached) from disk, then try to attach.
   *
   * NEVER FOR A PRACTICE MATCH. Its names stay on the phone (lib/practice.js):
   * a pad on one has no outbox, takes no token and sends nothing. The pad does
   * not make one for it; this is the second lock, so that an id that starts
   * `practice-` cannot be put in a queue by any caller, and call() below is
   * the third.
   */
  async open() {
    if (isPracticeId(this.matchId)) { this.stopped = true; return null; }
    // The app may be sending this match (scorer/heldSend.js): it stops, and only then is the queue read.
    this.turn = this.takeTurn();
    if (this.turn) await this.turn.ready;
    if (this.stopped) return null;
    const device = deviceId();
    const engine = new SyncEngine({
      matchId: this.matchId, deviceId: device, scorerId: this.userId ?? "", epoch: null, innings: 0,
      storage: indexedDbStorage({ matchId: this.matchId, deviceId: device }),
      isOnline: online,
      transport: (id, batch) => this.send(id, batch),
      gate: () => this.gate(),
      settleToss: (toss) => this.settleToss(toss),
      onChange: () => this.status(),
    });
    // The outbox not opening is said, not swallowed (the audit's P6): a
    // storage fault here used to leave the pad saying "On device" all
    // afternoon, queueing nothing and sending nothing, with nobody told.
    // The pad still records into its saved log (persist.js); it says that
    // this phone cannot send, and to score on the other one.
    try {
      await engine.init();
    } catch (e) {
      if (this.stopped) return null;
      this.outboxError = /** @type {any} */ (e)?.name || /** @type {any} */ (e)?.message || "storage_fault";
      this.reason = "outbox_unavailable";
      this.halted = true;
      this.status();
      return null;
    }
    if (this.stopped) return null;
    this.engine = engine;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onOnline);
      // The phone's own key signed her in under the pad (session.js resumeHere).
      window.addEventListener("scrbrd:signed-in", this.onOnline);
      window.addEventListener("offline", this.onOffline);
    }
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisible);
    this.timer = setInterval(() => {
      if (this.stopped || this.halted || !engine.attached) return;
      if (engine.pendingCount || engine.toss) engine.sync().catch(() => {});
    }, RETRY_MS);
    this.hbTimer = setInterval(() => { this.heartbeat(); }, HEARTBEAT_MS);
    this.status();
    return engine;
  }

  /** This pad sends its match, and nothing else does while it is open. */
  takeTurn() { return padTakes(this.matchId); }

  /** The page came back into view: the screen lock and the lease, at once. */
  onVisible = () => {
    if (this.stopped || typeof document === "undefined" || document.visibilityState !== "visible") return;
    this.heartbeat({ now: true });
    this.status();
  };

  /**
   * The heartbeat (B1): while attached, not halted, in view and online, tell
   * the server this device is still scoring. The gate does the asking — a
   * live lease is extended, this device's own lapsed one is taken back, and
   * a token another device holds now stops the pad in words — so a beat and
   * a flush judge the token by one rule. Skipped while a flush is out, or
   * when a send has just refreshed the lease.
   * @param {{now?: boolean}} [opts]
   */
  async heartbeat({ now = false } = {}) {
    const engine = this.engine;
    if (this.stopped || this.halted || !engine?.attached || this.beating || engine.syncing) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (!online()) return;
    if (!now && Date.now() - this.leaseAt < HEARTBEAT_MS - 5000) return;
    this.beating = true;
    try {
      this.leaseAt = 0;
      const g = await this.gate();
      if (g.ok && g.epoch != null && g.epoch !== engine.epoch) await engine.attach(g.epoch);
      if (g.ok && (engine.pendingCount || engine.toss)) engine.sync().catch(() => {});
    } catch { /* no answer: the next beat, or the next flush, asks again */ }
    finally { this.beating = false; this.status(); }
  }

  /**
   * Hold the screen awake while this device holds the token (Kameel, 30 Oct
   * 2026: the Wake Lock API, a browser API, not a dependency). The browser
   * lets it go when the page is hidden; it is asked again when the page is
   * back. A browser without it, or one that refuses, goes on without it.
   */
  holdWake() {
    if (this.stopped || this.wakeLock || this.waking) return;
    if (typeof navigator === "undefined" || typeof navigator.wakeLock?.request !== "function") return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    this.waking = true;
    navigator.wakeLock.request("screen").then((lock) => {
      if (this.stopped || !this.engine?.attached) { lock.release().catch(() => {}); return; }
      this.wakeLock = lock;
      lock.addEventListener?.("release", () => { if (this.wakeLock === lock) this.wakeLock = null; });
    }).catch(() => { /* refused (battery saver, no permission): the pad works without it */ })
      .finally(() => { this.waking = false; });
  }

  releaseWake() {
    const lock = this.wakeLock;
    this.wakeLock = null;
    lock?.release?.().catch?.(() => {});
  }

  /**
   * Try to take the token and attach. Safe to call at any time: one attempt
   * runs at once, an attached pad does nothing, and a failure for want of
   * the network schedules the next try.
   * @param {"open"|"restore"|"takeover"} [intent]  a person's "score on this device" passes "open";
   *        "takeover" only from the confirmed Take over (db/126), over heldElsewhere's generation
   */
  attach(intent) {
    if (intent) { this.intent = intent; this.halted = false; }
    if (this.stopped || !this.engine || this.engine.attached || this.attaching) return this.attaching;
    this.attaching = this._attach().finally(() => { this.attaching = null; });
    return this.attaching;
  }

  async _attach() {
    const engine = /** @type {SyncEngine} */ (this.engine);
    clearTimeout(this.retryTimer);
    // Signed out, with no credential to sign by: a sign-in is the only way
    // on — and when the credential this pad had has ended, the pad says so.
    if (!signedIn() && !(await this.padRecord())) {
      this.reason = this.padEnd ? "pad_ended" : "not_signed_in";
      this.halted = false; this.status(); await this.checkReach(); return;
    }
    if (!online()) { this.reason = "offline"; this.status(); return; }
    this.reason = "attaching"; this.status();
    // A Pilot Match is created on the server before its first claim, and
    // its names put after (§3.3 steps 2–3). A refusal ends here, in words.
    if (this.pilot) {
      let first;
      try { first = await this.firstContact(); }
      catch (e) { first = { ok: false, reason: failureReason(e) }; }
      if (this.stopped) return;
      if (!first.ok) {
        this.reason = first.reason;
        if (RETRY.has(first.reason)) {
          const wait = ATTACH_BACKOFF[Math.min(this.attempt, ATTACH_BACKOFF.length - 1)];
          this.attempt += 1;
          this.retryTimer = setTimeout(() => this.attach(), wait);
        } else {
          this.halted = true;
        }
        this.status();
        if (first.reason === "pilot_refused") { try { await this.pilot.onRefused(first.detail ?? "not_granted"); } catch { /* the pad says it */ } }
        return;
      }
    }
    let r;
    const intent = this.intent;
    // A take-over is asked once, for the press that confirmed it: a retry
    // on a timer, or the next attach, is a plain claim again.
    if (intent === "takeover") this.intent = "open";
    try {
      r = await tryAttach({
        engine, intent, takeoverEpoch: intent === "takeover" ? (this.heldElsewhere?.epoch ?? null) : null,
        server: {
          probe: (epoch) => this.probe(epoch),
          log: () => this.serverLog(),
          claim: (opts) => this.claimCall(opts),
        },
        padLog: () => this.hooks.padLog(),
        adopt: (log) => this.hooks.adopt(log),
        restore: (orphans) => this.hooks.restore(orphans),
      });
    } catch (e) {
      r = { ok: false, reason: failureReason(e) };
    }
    if (this.stopped) return;
    this.lastAttach = r;
    if (r.ok) {
      if (this.rebaseAfterRelease) { this.rebaseAfterRelease = false; await engine.attach(engine.epoch ?? r.epoch, { rebase: true }); }
      this.reason = null; this.halted = false; this.attempt = 0;
      this.leaseAt = Date.now();
      this.heldElsewhere = null;
      // The incoming scorer is told how far the server got (P4): this device
      // took the server's log, or the session had moved on since it last
      // held it — a take-over, a claim after a force-release.
      if ((r.adopted || r.followed) && this.serverLast?.at) this.takeoverNote = { ...this.serverLast };
      this.status();
      engine.sync().catch(() => {});
      return;
    }
    if (r.reason === PAD_NOT_OPEN) { this.waitToOpen(r); return; }
    if (intent === "takeover" && r.reason === "held_elsewhere") this.intent = "open";
    if (r.reason === "held_elsewhere") this.heldElsewhere = { epoch: r.sessionEpoch ?? null, ...(this.serverLast ?? { at: null, seq: null }) };
    // A fork keeps this device's balls for the lead: written aside at once
    // (Kameel, 30 Oct 2026, as the handover path does), listed in words.
    if (r.reason === "fork" && r.reconcile) { try { await this.hooks.forked?.(r.reconcile); } catch { /* the banner still lists them */ } }
    // A finished match takes nothing more into its log; what this device
    // still has queued goes to the lead's review rather than nowhere (P7).
    // A called-off match likewise (db/132).
    if ((r.reason === "match_complete" || r.reason === "match_abandoned") && engine.pendingCount) this.forReview();
    this.reason = r.reason;
    if (RETRY.has(r.reason)) {
      this.halted = false;
      const wait = ATTACH_BACKOFF[Math.min(this.attempt, ATTACH_BACKOFF.length - 1)];
      this.attempt += 1;
      this.retryTimer = setTimeout(() => this.attach(), wait);
    } else {
      // An answer a person acts on — a refusal, or a session that has ended
      // (only a sign-in, which reopens the pad, changes that).
      this.halted = true;
    }
    this.status();
  }

  /**
   * A Pilot Match's first contact (§3.3 steps 2–3), at each attach until it
   * has happened: pilot_create, idempotent for the owner; then the names,
   * once, and only when the server says names may go. `pilot_refused` when
   * the server will not take this match from this account.
   * @returns {Promise<{ok: true} | {ok: false, reason: string, detail?: string}>}
   */
  async firstContact() {
    const p = /** @type {PilotMode} */ (this.pilot);
    const state = await p.state();
    if (!state) return { ok: false, reason: "pilot_record_missing" };
    // Another person's, on a phone they share: created and sent under this sign-in it would be this person's
    // match, and its scorer would be told it is not his. A record from before it said whose asks the queue.
    const me = profile()?.user?.id ?? this.userId, by = state.by ?? this.engine?.pending[0]?.scorerId;
    if (me && by && by !== me) return { ok: false, reason: "not_yours" };
    // Asked now, of the server, never from what this phone remembers: the
    // names — and the sides' real names with them — go only while the server
    // says names may (§14 item 1), and only if the notice the scorer read
    // said they would (§3.6).
    let names = false;
    if (state.namesMayGo === true && !state.namesPurged && (state.server !== "created" || !state.namesSent)) {
      try { names = (await this.call("/api/pilot/status"))?.names === true; } catch { names = false; }
    }
    if (state.server !== "created") {
      const r = await this.call("/api/pilot/matches", { method: "POST", body: p.createBody({ sidesMayGo: names }) });
      if (r?.ok !== true) {
        // A refusal by the server's own rule is the match's answer: it
        // stays on this phone. Anything else (a malformed match) is said.
        if (r?.reason === "not_granted" || r?.reason === "pilot_off" || r?.reason === "not_found") {
          return { ok: false, reason: "pilot_refused", detail: r.reason };
        }
        return { ok: false, reason: r?.reason ? `pilot_${r.reason}` : "pilot_create_failed" };
      }
      await p.created();
    }
    if (names && !state.namesSent) {
      const body = p.namesBody();
      if (body.rows.length) {
        const r = await this.call(`${this.base}/names`, { method: "POST", body });
        if (r?.ok === true) await p.namesPut();
      } else await p.namesPut();
    }
    return { ok: true };
  }

  /**
   * Signed out: is the server there? Asked of /api/health, and asked again
   * every REACH_MS for as long as it is not (one small unauthenticated GET).
   * The pad then says "no signal" rather than offering a sign-in that cannot
   * reach anyone, and offers it the moment the server answers. A sign-in
   * reopens the pad, which ends this.
   */
  async checkReach() {
    if (!online()) { this.reachable = false; this.status(); return; }
    let ok;
    try { await api("/api/health", { timeoutMs: 3000 }); ok = true; } catch { ok = false; }
    if (this.stopped || signedIn()) return;
    this.reachable = ok;
    this.status();
    if (!ok) {
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => { if (!this.stopped && !signedIn()) this.checkReach(); }, REACH_MS);
    }
  }

  /**
   * The session as the server has it, changing nothing: the heartbeat, which
   * refreshes only a live lease this device already holds.
   * @param {number|null} epoch
   */
  async probe(epoch) {
    const r = await this.call(`${this.base}/session/heartbeat`, {
      method: "POST", body: { device: deviceId(), epoch: epoch ?? 0 },
    });
    if (r?.ok && Number.isInteger(r?.secondAccount)) this.secondAccount = r.secondAccount;
    return { ok: !!r?.ok, epoch: r?.epoch ?? null, state: r?.state ?? null, reason: r?.reason ?? null };
  }

  /**
   * The server's log for this match, as events, in its order.
   *
   * It also says how many of this device's events the server holds for
   * review (SCRBRD-089): the count the pill's "For review N" is, which used
   * to live only in the memory of the session that sent them. Taken as of
   * this read, beside how many this session's engine had counted by then, so
   * the pill is the server's count plus whatever this session sends to
   * review after it — never the same event twice (see status()).
   */
  async serverLog() {
    const r = await this.call(`${this.base}/events`);
    if (Number.isInteger(r?.quarantined)) {
      this.review = { server: r.quarantined, seen: this.engine?.rejected?.length ?? 0 };
    }
    const rows = r?.events ?? [];
    // The server's last ball, as the read gave it (P4, B1): its server time
    // and seq. fromRow keeps neither — the pad's events do not carry them.
    const last = [...rows].reverse().find((x) => x?.kind === "ball") ?? null;
    this.serverLast = last ? { at: last.server_ts ?? null, seq: last.seq ?? null } : { at: null, seq: null };
    // A Pilot Match's log has positions where the pad shows names: they are
    // put back from this phone's roster (pilotWire.js), positions where it
    // has none.
    if (this.pilot) { const roster = this.pilot.roster(); return rows.map((x) => pilotUnwire(fromRow(x), roster)); }
    return rows.map(fromRow);
  }

  /**
   * The gate every flush passes (SCRBRD-078): is this device's lease live,
   * and if it lapsed, is the token still this device's to take back?
   */
  async gate() {
    const engine = /** @type {SyncEngine} */ (this.engine);
    if (Date.now() - this.leaseAt < LEASE_TRUST_MS) return { ok: true };
    let hb;
    try { hb = await this.probe(engine.epoch); }
    catch (e) { throw new Error(failureReason(e), { cause: e }); }
    if (hb.ok) { this.leaseAt = Date.now(); return { ok: true }; }
    if (hb.reason === "match_complete" || hb.reason === "match_abandoned") {
      // A result declared while this pad still had balls to send (P7): they
      // never reach the log, but they reach the lead — sent for review, where
      // the server files them under match_complete, rather than kept on this
      // phone with no road anywhere. The flush stops here; the review send
      // waits for it.
      // A called-off match likewise (db/132), under its own word.
      const r = this.stop_(hb.reason);
      if (engine.pendingCount) this.forReview();
      return r;
    }
    if (hb.state === "handover_pending" || hb.state === "verifying") return { ok: false, reason: hb.state };
    if (hb.epoch === engine.epoch && hb.state === "active") {
      // Lapsed, and nobody has claimed since: the generation has not moved,
      // so this is still this device's token. Take it back; the queue goes
      // out under the new generation (the epoch rule in engine.attach).
      let c;
      try { c = await this.claimCall(); }
      catch (e) {
        const why = failureReason(e);
        if (why === "pad_ended") return this.stop_(why);
        throw new Error(why, { cause: e });
      }
      if (c?.reason === PAD_NOT_OPEN) { this.waitToOpen(c); return { ok: false, reason: PAD_NOT_OPEN }; }
      if (!c?.ok || c.epoch == null) return this.stop_(c?.reason ?? "claim_refused");
      this.leaseAt = Date.now();
      return { ok: true, epoch: c.epoch };
    }
    // Somebody else holds the token now. Nothing more goes out from here.
    return this.stop_("token_moved");
  }

  /**
   * The token is not this device's to use: stop sending, keep everything
   * queued, and say why.
   * @param {string} reason
   */
  stop_(reason) {
    this.halted = true;
    this.reason = reason;
    this.engine?.detach(reason);
    this.releaseWake();
    return { ok: /** @type {false} */ (false), reason };
  }

  /**
   * The server says the pad is not open yet (db/253): this phone's clock ran fast with no signal, or the match was given
   * a later time. Everything recorded stays queued, nothing is refused, and it asks again by itself: at the opening, by
   * the server's clock, and each minute until then, in case the match is brought forward.
   * @param {{opensAt?: string | null, opensInMs?: number | null} | null | undefined} o
   */
  waitToOpen(o) {
    if (this.stopped) return;
    this.engine?.detach(PAD_NOT_OPEN);
    this.releaseWake();
    this.opensAt = o?.opensAt ?? null;
    this.reason = PAD_NOT_OPEN;
    this.halted = false; this.attempt = 0;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.attach(), Math.min(60e3, Math.max(1000, (o?.opensInMs ?? 60e3) + 500)));
    this.status();
  }

  /**
   * What this device still has queued, sent for a person's review (P5, P7):
   * unattached and as stamped, so the server writes it to quarantine, where
   * the lead sees it, releases it or rejects it. Only after the server has
   * said the match is complete, or that its log holds another device's
   * events this one lacks (a fork). One at a time.
   */
  forReview() {
    const engine = this.engine;
    if (!engine || this.stopped || this.reviewing) return this.reviewing;
    this.reviewing = (async () => {
      try { await engine.sendForReview(); this.reviewError = null; }
      catch (e) { this.reviewError = failureReason(e); }
      finally { this.reviewing = null; this.status(); }
    })();
    this.status();
    return this.reviewing;
  }

  /**
   * A fork, settled from this phone (P5): its balls the server lacks go to
   * the lead's review (quarantine), its whole log stays written aside (the
   * fork already did that), and the pad takes the server's log and asks to
   * score on it — a plain claim, so a take-over is still a person's
   * confirmed act. Nothing is merged: the balls reach the scorebook only if
   * the lead releases them, or somebody types them in on the holding phone.
   */
  async settleFork() {
    const engine = this.engine;
    if (!engine || this.stopped || engine.attached || this.reason !== "fork") return;
    const r = this.lastAttach?.reconcile;
    this.reason = "fork_settling"; this.status();
    try {
      if (r) await this.hooks.forked?.(r);
      // The toss this phone answered belongs to the log it sets aside.
      await engine.setTossAside();
      if (engine.pendingCount) await engine.sendForReview();
      // Every ball is the lead's now, or it stays here: a refusal (held) or a
      // ball the server did not reach keeps the pad on its own log.
      if (engine.pendingCount) throw new Error("not_all_sent");
      const server = await this.serverLog();
      await engine.markSent(server.map((e) => e?.id).filter((id) => id != null));
      if ((await this.hooks.adopt(padLogFrom(server))) === false) throw new Error("busy");
    } catch (e) {
      const m = /** @type {any} */ (e)?.message;
      this.reviewError = m === "not_all_sent" || m === "busy" ? m : failureReason(e);
      this.reason = "fork"; this.halted = true; this.status();
      return;
    }
    this.reviewError = null;
    this.attach("open");
  }

  /** The incoming scorer has checked the server's last ball against the book. */
  dismissNote() { this.takeoverNote = null; this.status(); }

  /**
   * One batch to the server. A 401 is a session that has ended (a reload, or
   * the token's own expiry) and says so; everything the server did not take
   * as this device's (quarantine) makes the gate ask about the lease next time.
   * @param {string} id
   * @param {any[]} batch
   */
  async send(id, batch) {
    // A Pilot Match's events leave through pilotWire() (§3.2): slot ids, no
    // names, no free text. One that would carry a name is not sent: it is
    // answered here as refused, `name_on_wire`, and the engine holds it on
    // this phone for a person — the server never sees it.
    /** @type {any[]} */
    const kept = [];
    if (this.pilot) {
      const roster = this.pilot.roster();
      const wire = [];
      for (const ev of batch) {
        const w = pilotWire(ev.payload ?? {}, roster);
        if (w.ok) { const out = { ...ev }; out.payload = w.event; wire.push(out); }
        else kept.push({ idempotencyKey: ev.idempotencyKey, reason: w.reason });
      }
      batch = wire;
      if (!batch.length) return { accepted: [], duplicates: [], quarantined: [], conflicts: [], refused: kept };
    }
    let res;
    try { res = await this.call(`${this.base}/events`, { method: "POST", body: { events: batch, sentAt: Date.now() } }); }
    catch (e) {
      const why = failureReason(e);
      // The session has ended, or the resume credential has: nothing will
      // send until the scorer signs in again (which reopens the pad), so the
      // timer stops asking.
      if (why === "session_expired" || why === "pad_ended") { this.reason = why; this.halted = true; }
      if (why === PAD_NOT_OPEN) this.waitToOpen(/** @type {any} */ (e)?.data);
      // No answer: the lease may have lapsed meanwhile, so it is asked about
      // before the next try.
      this.leaseAt = 0;
      throw new Error(why, { cause: e });
    }
    if ((res?.quarantined ?? []).length) this.leaseAt = 0;
    else if ((res?.accepted ?? []).length) this.leaseAt = Date.now();
    if (Number.isInteger(res?.secondAccount)) this.secondAccount = res.secondAccount;
    if (kept.length) res = { ...res, refused: [...(res?.refused ?? []), ...kept] };
    return res;
  }

  /**
   * A toss answered on this pad, settled against the server's before any
   * event goes out (SCRBRD-075). The rule is tossDecision's.
   * @param {{wonBy: "home"|"away", decision: "bat"|"bowl", after?: string, replaces?: {wonBy: "home"|"away", decision: "bat"|"bowl"}[]}} mine
   */
  async settleToss(mine) {
    // A Pilot Match's toss went with its create (§3.3 step 2): nothing to settle.
    if (this.pilot) return { settled: /** @type {true} */ (true) };
    // This match's toss only — which the resume credential may read, where
    // every fixture's (/api/read/matches) it may not.
    let row;
    try { ({ toss: row } = await this.call(`/api/matches/${this.matchId}/toss`)); }
    catch (e) { throw new Error(failureReason(e), { cause: e }); }
    const server = tossFromRow(row);
    let serverHasEvents = false;
    if (!server || server.wonBy !== mine.wonBy || server.decision !== mine.decision) {
      try { serverHasEvents = standing(await this.serverLog()).length > 0; }
      catch (e) { throw new Error(failureReason(e), { cause: e }); }
    }
    const d = tossDecision({ mine, server, serverHasEvents, log: this.hooks.padLog() });
    if (d.action === "settled") return { settled: /** @type {true} */ (true) };
    if (d.action === "send") {
      // Written under whichever credential call() picks: the resume
      // credential may write its match's toss while the token is this
      // device's (db/126, Kameel 30 Oct 2026), so a toss answered with no
      // signal no longer waits for a sign-in that ran out mid-innings. With
      // neither a credential nor a sign-in, the pad asks for a sign-in.
      if (!signedIn() && !(await this.padRecord())) return { settled: /** @type {false} */ (false), reason: "toss_needs_sign_in" };
      try {
        await this.call(`/api/matches/${this.matchId}/toss`, { method: "POST", body: { wonBy: mine.wonBy, decision: mine.decision } });
        return { settled: /** @type {true} */ (true) };
      } catch (e) {
        // Frozen between the read and the write: something reached the
        // match first. A person settles it; nothing is sent after it.
        if (/** @type {any} */ (e)?.code === "toss_locked" || (/** @type {any} */ (e)?.status === 409 && !/** @type {any} */ (e)?.code)) {
          return this.tossStop({ mine, server: null, serverHasEvents: true }, "toss_locked");
        }
        // The token moved under the credential: nothing more goes from here.
        if (/** @type {any} */ (e)?.code === "token_moved") return { settled: /** @type {false} */ (false), reason: this.stop_("token_moved").reason };
        const why = failureReason(e);
        if (why === PAD_NOT_OPEN) this.waitToOpen(/** @type {any} */ (e)?.data);
        if (why === "session_expired" || why === "pad_ended") { this.reason = why; this.halted = true; }
        throw new Error(why, { cause: e });
      }
    }
    if (d.action === "follow") {
      this.conflict = { mine, server, serverHasEvents, reason: "toss_followed" };
      this.hooks.followToss(server);
      this.status();
      return { settled: /** @type {true} */ (true) };
    }
    return this.tossStop({ mine, server, serverHasEvents }, d.reason);
  }

  /**
   * Two tosses and no rule to choose: stop sending, keep everything, say so.
   * @param {{mine: any, server: any, serverHasEvents: boolean}} c
   * @param {string} reason
   */
  tossStop(c, reason) {
    this.conflict = { ...c, reason };
    this.halted = true;
    this.reason = reason;
    this.status();
    return { settled: /** @type {false} */ (false), reason };
  }

  /**
   * The device now holds the token under this generation without a claim of
   * its own here: a completed takeover (verifyTakeover's epoch), or the
   * arming device's cancel (its claim's epoch). What the server has is
   * marked, so nothing it sent is queued again. `rebase` when what is queued
   * here is this device's continuation of the server's log — its own cancel,
   * or a takeover where the server had nothing the pad lacked; not when the
   * pad took the server's log over its own, where anything queued under an
   * older token goes to quarantine by the epoch rule (engine.jsx decides).
   * @param {number} epoch
   * @param {any[]} [serverEvents]
   * @param {{rebase?: boolean}} [opts]
   */
  async reattach(epoch, serverEvents = [], { rebase = false } = {}) {
    const engine = this.engine;
    if (!engine || this.stopped) return;
    clearTimeout(this.retryTimer);
    await engine.markSent(serverEvents.map((e) => e?.id).filter((x) => x != null));
    await engine.attach(epoch, { rebase });
    this.reason = null; this.halted = false; this.attempt = 0;
    this.leaseAt = Date.now();
    this.status();
    engine.sync().catch(() => {});
    // A takeover is a claim: this device holds the token now, signed in.
    if (!(await this.padRecord()) && signedIn()) this.ensurePad();
  }

  // ── The resume credential (SCRBRD-078 option B) ─────────────────

  /** This match's credential, read from the device once. */
  async padRecord() {
    // A Pilot Match has no resume credential until slice 3b.
    if (this.pilot) return (this.pad = null);
    if (this.pad === undefined) this.pad = await loadPadCredential(this.matchId);
    return this.pad;
  }

  /**
   * One request to this match's pad routes: under the resume credential when
   * the pad has one, else under the sign-in. A credential the server says has
   * ended is forgotten here, and the request goes again signed in if somebody
   * is — or fails as "pad_ended" if nobody is.
   * @param {string} path
   * @param {{method?: string, body?: any}} [opts]
   */
  async call(path, opts = {}) {
    if (isPracticeId(this.matchId)) throw new Error("practice_match_stays_on_this_phone");
    // The pad's ten seconds, reads included (api.js: a read elsewhere waits longer).
    opts = { timeoutMs: PAD_TIMEOUT_MS, ...opts };
    const rec = await this.padRecord();
    if (rec) {
      try { return await padApi(rec, path, opts); }
      catch (e) {
        if (!padEnded(e)) throw e;
        this.endPad(/** @type {any} */ (e));
        if (!signedIn()) throw e;
      }
    }
    return api(path, opts);
  }

  /**
   * The claim, under whichever credential call() picks. One made signed in
   * is followed by an issue: that is the moment the pad earns a credential,
   * holding the token on this device.
   */
  /** @param {{takeover: true, epoch: number|null}} [opts] */
  async claimCall(opts) {
    const r = await this.call(`${this.base}/session/claim`, { method: "POST", body: { device: deviceId(), ...(opts ?? {}) } });
    if (r?.ok && !this.pad && signedIn() && !this.pilot) this.ensurePad();
    return r;
  }

  /** The server ended the credential: forget it here too, and remember why. @param {any} e */
  endPad(e) {
    this.pad = null;
    this.padEnd = e?.detail || e?.code || "ended";
    forgetPadCredential(this.matchId).catch(() => {});
  }

  /** Ask for a credential, once at a time; a page that cannot hold one says so (status). */
  ensurePad() {
    if (this.pilot) return null;
    if (this.minting || this.stopped || !padResumeSupported()) { this.status(); return this.minting; }
    this.minting = mintPadCredential(this.matchId)
      .then((rec) => { if (rec && !this.stopped) { this.pad = rec; this.padEnd = null; } })
      .catch(() => { /* the pad goes on signed in; a reload will ask it to sign in again */ })
      .finally(() => { this.minting = null; this.status(); });
    return this.minting;
  }

  /**
   * Put the pen down (db/171, redesign slice 4): the match is over on this
   * pad and everything it recorded is the server's, so the coach's "Confirm
   * the result" need not wait out this device's 90 s lease. Only while
   * attached, with nothing queued, held, unsent or on its way; the server
   * asks the same of the holder (this person, this device, this generation,
   * `pending` 0) and moves the generation on, so anything still in flight is
   * set aside, never lost. A Pilot Match has no such route: its lease lapses
   * as before. Resolves whether the pen is down.
   * @returns {Promise<boolean>}
   */
  async release() {
    const e = this.engine;
    if (this.stopped || this.pilot || this.released || !e?.attached || e.epoch == null) return false;
    if (e.pendingCount || e.heldCount || e.toss || e.syncing) return false;
    let r;
    try {
      r = await this.call(`${this.base}/session/release`, { method: "POST", body: { epoch: e.epoch, pending: e.pendingCount } });
    } catch { return false; }
    if (!r?.ok || this.stopped) return false;
    this.released = true;
    this.reason = "released";
    e.detach("released");
    this.releaseWake();
    this.status();
    return true;
  }

  /**
   * The pen again, before anything is recorded (Undo of an innings' closing,
   * from the result): the match may have been confirmed since this device put
   * the pen down. True: this device holds it, and nobody can confirm under it.
   * With no answer it stays as it was, the pen down.
   * @returns {Promise<"held" | "finished" | "no_answer">}
   */
  async takeAgain() {
    if (this.stopped || !this.engine) return "no_answer";
    if (this.engine.attached) return "held";
    const was = this.released, reason = this.reason;
    if (was) { this.released = false; this.reason = null; this.rebaseAfterRelease = true; }
    await this.attach("open");
    if (this.engine?.attached) return "held";
    if (this.reason === "match_complete" || this.reason === "match_abandoned") return "finished";
    if (was) { clearTimeout(this.retryTimer); this.released = true; this.reason = reason; this.rebaseAfterRelease = false; this.status(); }
    return "no_answer";
  }

  /** This device handed the match over: it sends nothing more. */
  handedOver() {
    this.halted = true;
    this.reason = "handed_over";
    this.engine?.detach("handed_over");
    this.releaseWake();
    this.status();
  }

  /** Tell the pad what to say. */
  status() {
    if (this.stopped) return;
    const e = this.engine;
    // Something recorded after the pen was put down (an undo, a late ball):
    // the pad takes the pen again, as a plain claim of an idle match, and
    // sends it. Never as "restore": the generation moved because this device
    // moved it.
    if (this.released && e && (e.pendingCount || e.toss) && !e.attached && !this.attaching) {
      this.released = false;
      this.reason = null;
      // The release moved the generation on, and the claim moves it again:
      // what this device recorded since is restamped to the new one, all of
      // it, so nothing of its own is set aside as a stale ball.
      this.rebaseAfterRelease = true;
      this.attach("open");
    }
    if (e?.attached) this.holdWake(); else this.releaseWake();
    this.hooks.onStatus({
      pilot: !!this.pilot,
      open: !!e,
      // The outbox could not open (P6): the banner says this phone cannot send.
      outboxUnavailable: !!this.outboxError,
      attached: !!e?.attached,
      attaching: this.reason === "attaching",
      reason: e?.attached ? (e.lastError ?? null) : this.reason,
      halted: this.halted,
      // When the pad opens, while the server says it has not (waitToOpen).
      opensAt: !e?.attached && this.reason === PAD_NOT_OPEN ? this.opensAt : null,
      // Signed out, "online" also means the server answered (checkReach):
      // the pad offers a sign-in only then.
      online: online() && (signedIn() || !!this.pad || this.reachable !== false),
      signedIn: signedIn(),
      // The resume credential: "live" (the pad sends by itself after a
      // reload), "none", or "unavailable" (no secure context: a reload asks
      // for a sign-in); and why the last one ended, if it did.
      padResume: !padResumeSupported() ? "unavailable" : this.pad ? "live" : "none",
      padEnd: this.padEnd,
      pending: e?.pendingCount ?? 0,
      pendingList: e ? e.pending.slice() : [],
      held: e?.heldCount ?? 0,
      heldList: e ? e.held.slice() : [],
      heldReason: e?.held?.length ? e.held[e.held.length - 1].reason : null,
      // For review: the server's count at the last read of its log, plus what
      // this session has sent to review since (SCRBRD-089). With no read yet,
      // what this session sent.
      rejected: this.review
        ? this.review.server + Math.max(0, (e?.rejected?.length ?? 0) - this.review.seen)
        : e?.rejected?.length ?? 0,
      syncing: !!e?.syncing,
      tossPending: !!e?.toss,
      conflict: this.conflict,
      reconcile: this.lastAttach?.reconcile ?? null,
      cleared: !!e?.cleared,
      released: this.released,
      // B1/P4: the server's last ball, a take-over a person may confirm, and
      // the incoming scorer's note.
      serverLast: this.serverLast,
      heldElsewhere: this.heldElsewhere,
      takeoverNote: e?.attached ? this.takeoverNote : null,
      // P5/P7: balls going to the lead's review, and why the last try did not.
      reviewing: !!this.reviewing,
      reviewError: this.reviewError,
      // TWO_PHONES R3: what this device sent that the server set aside, each
      // with its reason (the second phone's sheet counts them); and, for the
      // device holding the pen, another phone's balls set aside here.
      rejectedList: e ? e.rejected.slice() : [],
      secondAccount: e?.attached ? this.secondAccount : 0,
    });
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearInterval(this.hbTimer);
    clearTimeout(this.retryTimer);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onOnline);
      window.removeEventListener("scrbrd:signed-in", this.onOnline);
      window.removeEventListener("offline", this.onOffline);
    }
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisible);
    this.releaseWake();
    // What is under way settles first: then the app may send what is left.
    this.turn?.release(Promise.allSettled([this.attaching, this.reviewing, this.engine?._inflight]));
  }
}
