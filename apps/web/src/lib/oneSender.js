/**
 * One sender for one match on this phone, and what the last send said.
 *
 * A match's balls leave this phone by one of two roads: its open pad
 * (lib/sync.js PadSync, lib/checkBook.js) or the app itself, for a match whose
 * pad is closed (scorer/heldSend.js). Never both: they share one queue on disk,
 * and a ball the app is sending must not look unsent to the pad, where an undo
 * would cut it from the log while the server keeps it.
 *
 *   THE OPEN PAD WINS. It says so here before it reads its queue. The app
 *   asks nothing more for that match; the pad waits up to two seconds for
 *   balls already on their way, then goes on.
 *   ACROSS TABS a Web Lock per match says the same: every open pad holds it
 *   shared (two pads on one match are two pads, as before), the app takes it
 *   exclusive and only when it is free. A pad in another tab is heard over a
 *   BroadcastChannel. A browser without Web Locks sends from the pad only.
 *
 * Small on purpose: the pad, Today and the shell read it; what sends is
 * fetched only by a phone that holds a match.
 */

/** A tab that will not let go in this long is asleep: the pad does not wait for it. */
const WAIT_MS = 2000;
const lockName = (/** @type {string} */ key) => `scrbrd-send:${key}`;
const locks = () => (typeof navigator === "undefined" ? null : navigator.locks ?? null);
const tell = (/** @type {string} */ name) => { if (typeof window !== "undefined") window.dispatchEvent(new Event(name)); };

/** The queue's name on disk → how many pads are open on it in this tab. @type {Map<string, number>} */
const pads = new Map();
/** The queue's name → the send under way in this tab. @type {Map<string, {cut: () => void, done: Promise<unknown>}>} */
const sending = new Map();

/** @type {BroadcastChannel | null} */
let channel = null;
/** Heard only by a tab that sends: opened with the first send. */
function listen() {
  if (channel || typeof BroadcastChannel === "undefined") return;
  channel = new BroadcastChannel("scrbrd-send");
  channel.onmessage = (e) => { sending.get(e.data)?.cut(); };
}

/** Can the app send for a closed pad here? Without Web Locks it could not tell that another tab's pad is open. */
export const sendsAlone = () => !!locks();

/** Is a pad open on this queue in this tab? @param {string} key */
export const padIsOpen = (key) => (pads.get(key) ?? 0) > 0;

/**
 * A pad is opening on this queue. `ready` resolves when nothing else is
 * sending it; `release(after)` when the pad has closed and what it had under
 * way has settled.
 * @param {string} key
 * @returns {{ready: Promise<void>, release: (after?: Promise<unknown>) => void}}
 */
export function padTakes(key) {
  pads.set(key, (pads.get(key) ?? 0) + 1);
  const mine = sending.get(key);
  mine?.cut();
  if (typeof BroadcastChannel !== "undefined") { const c = new BroadcastChannel("scrbrd-send"); c.postMessage(key); c.close(); }
  /** @type {() => void} */ let letGo = () => {};
  const closed = new Promise((r) => { letGo = () => r(undefined); });
  /** @type {any} */ let timer;
  const held = new Promise((r) => {
    const l = locks();
    if (!l) { r(undefined); return; }
    l.request(lockName(key), { mode: "shared" }, () => { r(undefined); return closed; }).catch(() => r(undefined));
  });
  const late = new Promise((r) => { timer = setTimeout(r, WAIT_MS); });
  const ready = Promise.race([Promise.all([held, mine?.done]), late]).then(() => { clearTimeout(timer); });
  let gone = false;
  const release = (/** @type {Promise<unknown> | undefined} */ after) => {
    if (gone) return;
    gone = true;
    Promise.resolve(after).catch(() => {}).then(() => {
      pads.set(key, Math.max(0, (pads.get(key) ?? 1) - 1));
      letGo();
      // What a person had to settle, he may have settled there: ask again.
      said.delete(key);
      tell("scrbrd:pad-closed");
    });
  };
  return { ready, release };
}

/**
 * The app sends this queue, if no pad is open on it in any tab and no other
 * tab is sending it. `fn` is given the promise that rejects when a pad opens.
 * Null: not now.
 * @template T
 * @param {string} key
 * @param {(cut: Promise<never>) => Promise<T>} fn
 * @returns {Promise<T | null>}
 */
export async function whileFree(key, fn) {
  const l = locks();
  if (!l || padIsOpen(key) || sending.has(key)) return null;
  listen();
  /** @type {() => void} */ let cut = () => {};
  const quit = new Promise((_, no) => { cut = () => no(new Error("pad_opened", { cause: null })); });
  quit.catch(() => {});
  const done = l.request(lockName(key), { ifAvailable: true }, async (lock) => (!lock || padIsOpen(key) ? null : fn(/** @type {Promise<never>} */ (quit))));
  sending.set(key, { cut, done: done.catch(() => {}) });
  try { return await done; } finally { sending.delete(key); }
}

// ── What the last send said ──────────────────────────────────────────

/** The queue's name → why its balls wait for a person. @type {Map<string, string>} */
const said = new Map();

/** Why this queue's balls wait for a person, or null when they go by themselves. @param {string} key */
export const whyWaits = (key) => said.get(key) ?? null;

/** The app has sent, or stopped: what it holds has changed. @param {string} key @param {string | null} why */
export function saidOf(key, why) {
  if (why) said.set(key, why); else said.delete(key);
  tell("scrbrd:held-sent");
}

/** Nobody's answers are left for the next person. */
export function forgetSaid() { said.clear(); }

const OTHER_PHONE = "Another phone has the scoring now, so these stay on this one.";
const DIFFERS = "This match is not the same on SCRBRD as on this phone, so nothing was sent.";
/** @type {Record<string, string>} */
const WHY = {
  moved_on: OTHER_PHONE, token_moved: OTHER_PHONE, held_elsewhere: OTHER_PHONE, lease_active: OTHER_PHONE,
  handover_pending: "A handover is under way, so these wait.", verifying: "A handover is under way, so these wait.",
  fork: DIFFERS, behind: DIFFERS,
  match_complete: "This match is finished on SCRBRD, so these were not added to it.",
  match_abandoned: "This match was called off on SCRBRD, so these were not added to it.",
  no_capability: "You are no longer down to score this match, so nothing was sent.",
  not_permitted: "You are no longer down to score this match, so nothing was sent.",
  toss_differs: "The toss on SCRBRD is not the one answered on this phone, so nothing was sent.",
  toss_locked: "The toss on SCRBRD is not the one answered on this phone, so nothing was sent.",
  toss_conflict: "The toss on SCRBRD is not the one answered on this phone, so nothing was sent.",
  not_yours: "Someone else scored these, or nobody was signed in, so they do not go by themselves.",
  theirs: "Someone else scored these. They go when that person signs in on this phone.",
  first_time: "SCRBRD does not have this match yet.",
  review: "Another phone scored this match too, so some balls went for someone to check.",
};
/** What a person reads about balls that wait for him. @param {string} why */
export const whyWords = (why) => (WHY[why] ?? "SCRBRD did not take these.") + (why === "theirs" ? "" : " Open the pad to settle it.");

/** What stopped a match on this phone, in words, or null. @param {{matchId: string, checkBook?: boolean}} it */
export const whyOfItem = (it) => { const w = whyWaits(it.checkBook ? `${it.matchId}#check` : it.matchId); return w ? whyWords(w) : null; };

/** Hear every send, or stop: what this phone holds has changed. @param {() => void} fn @returns {() => void} */
export function onHeldSent(fn) { window.addEventListener("scrbrd:held-sent", fn); return () => window.removeEventListener("scrbrd:held-sent", fn); }
