/**
 * A push that arrives while the app is open (NOTIFICATIONS.md D16): no system
 * notification, one quiet bar (shell/PushGate.jsx).
 *
 * The push worker asks the open window first, and shows its own notification
 * unless the app answers yes (public/firebase-messaging-sw.js). The app
 * answers yes when a signed-in person has it open, or when the pad is up,
 * signed in or not: nothing is shown over a pad while scoring, and the bar
 * waits until it closes. The message is an id and nothing else; the words a
 * person reads come from his own governed read.
 */
import { asNoticeId } from "./pushLeave.js";

/** @type {string | null} The notice the bar is about, or null. */
let waiting = null;
/** @type {Set<() => void>} */
const listeners = new Set();
const set = (/** @type {string | null} */ id) => { waiting = id; for (const l of listeners) l(); };
export const waitingNotice = () => waiting;
export const onWaiting = (/** @type {() => void} */ l) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const dismissWaiting = () => set(null);

/**
 * What to do with a worker's message, and what to answer it.
 * @param {any} data  the message
 * @param {{ signedIn: boolean, onPad: boolean }} here
 * @returns {{ answer: boolean, act: null | "wait" | "recall" | "open", id: string | null }}
 */
export function receive(data, { signedIn, onPad }) {
  const id = asNoticeId(data?.id);
  switch (data?.scrbrdPush) {
    case "new": return id && (signedIn || onPad) ? { answer: true, act: "wait", id } : { answer: false, act: null, id: null };
    case "recall": return { answer: false, act: id ? "recall" : null, id };
    // Signed out, the tap opens the notice's own address, which asks him to sign in and then goes there.
    case "open": return signedIn ? { answer: true, act: "open", id } : { answer: false, act: null, id: null };
    default: return { answer: false, act: null, id: null };
  }
}

/** Do it to the bar. @param {ReturnType<typeof receive>} r */
export function take(r) {
  if (r.act === "wait") set(r.id);
  else if ((r.act === "recall" || r.act === "open") && waiting === r.id) set(null);
}
