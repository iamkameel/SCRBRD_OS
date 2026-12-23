/**
 * The parts of alerts the first download needs, and no more: taking them away
 * from this phone when a person signs out, and the guard on what an address or
 * a push may name. Nothing here loads Firebase.
 */

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** A notice's id, or null for anything else (D16): never a path, a link or words. @param {unknown} v */
export const noticeId = (v) => (typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null);

/**
 * The push worker's own scope (public/firebase-messaging-sw.js), the one
 * Firebase uses by default. Never "/": a scope has one worker, and "/" is
 * sw.js's, which is what opens the pad with no signal.
 */
export const PUSH_SCOPE = "/firebase-cloud-messaging-push-scope";

/** What lib/push.js, once loaded, forgets as a person leaves. */
export const pushLeave = { /** @type {null | (() => void)} */ now: null };

let dropping = Promise.resolve();
/** Until a drop under way has finished, nothing registers. */
export const dropped = () => dropping;

/**
 * This phone receives nothing more, whoever holds it next, signal or none: what
 * is on show is closed, and the browser's push address is given up, so Google
 * and the school's server are left with one that reaches nobody.
 */
export function dropPushHere() {
  dropping = dropping.then(async () => {
    try {
      for (const r of await navigator.serviceWorker.getRegistrations()) {
        if (!r.scope.endsWith(PUSH_SCOPE)) continue;
        for (const n of await r.getNotifications().catch(() => [])) n.close();
        await r.pushManager?.getSubscription().then((s) => s?.unsubscribe()).catch(() => {});
        await r.unregister();
      }
    } catch { /* no service workers here, so nothing to give up */ }
  });
  return dropping;
}

/** Signing out (lib/session.js). The server retires its row in the same request that ends the session (pad-resume.mjs signOut). */
export function leavePush() {
  pushLeave.now?.();
  void dropPushHere();
}
