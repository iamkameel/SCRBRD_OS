/**
 * SCRBRD — turning alerts on for this phone, and nothing more than that.
 *
 * This file registers a device and retires it. It does NOT decide what the
 * device receives, cache anything it received, or hold any notion of what its
 * owner is allowed to know: the server re-asks the notice's own policy, as the
 * person, every time it sends. So a registration can only ever REDUCE what
 * somebody receives, by not existing, which is why it needs no capability and
 * nobody can enrol somebody else's phone.
 *
 * A CHOICE, AND WHOSE IT IS (NOTIFICATIONS.md D15). The browser's permission is
 * the phone's; the choice is a person's. This device keeps who has switched
 * alerts on here, by account id, and whose registration it holds now. Every
 * time one of them opens the app signed in, it is registered again, quietly:
 * Firebase has no event for a token it replaced. Nobody is asked anything by
 * that; the browser's question comes only from his own tap in Settings. The
 * next person to sign in on a shared phone gets nothing until he taps too.
 *
 * Firebase's messaging code is fetched only to register: never by a person who
 * has not switched alerts on, nor by Settings to say what it could do.
 */
import { api, signedIn } from "./api.js";
import { firebaseApp } from "./firebase.js";
import { getPref, setPref } from "./persist.js";
import { profile } from "./session.js";
import { PUSH_SCOPE, dropPushHere, dropped, pushLeave } from "./pushLeave.js";

// The public half of the VAPID pair. Public by design — it identifies the
// project to the browser's push service and is safe in a bundle. The PRIVATE
// half lives with the sender and never comes near this repository.
const VAPID = import.meta.env?.VITE_FCM_VAPID_KEY || null;
/** Was this build given the key? Without it no phone can register, whatever the server says. */
export const pushKeyed = () => !!VAPID;

/** An iPhone or iPad: an iPad calls itself a Mac, and is told apart by its touch screen. */
export const onIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const fromHomeScreen = () => /** @type {any} */ (navigator).standalone === true
  || ["standalone", "fullscreen"].some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);

/**
 * What this browser can do about alerts, asked of the browser and not of
 * Firebase. On an iPhone they exist only in an app opened from the Home Screen
 * (iOS 16.4; Apple, "Sending web push notifications in web apps and browsers").
 * @returns {import("./pushWords.js").BrowserSays}
 */
export function browserSays() {
  if (onIos() && !fromHomeScreen()) return "ios_browser";
  const can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && "indexedDB" in window;
  if (!can) return onIos() ? "ios_old" : "unsupported";
  return Notification.permission === "denied" ? "blocked" : "ready";
}

// ── The choice ──────────────────────────────────────────────────────
/** @typedef {{ people: string[], owner: string | null, id: string | null }} Choice  `id` is the server's row for this phone. */
const PREF = "alerts";
const me = () => (signedIn() ? profile()?.user?.id ?? null : null);
/** @returns {Promise<Choice>} */
const choice = async () => {
  const c = await getPref(PREF);
  return { people: Array.isArray(c?.people) ? c.people : [], owner: c?.owner ?? null, id: c?.id ?? null };
};
/** The server's row for the registration this page made or renewed. @type {{ id: string | null }} */
const held = { id: null };
/** Moved by every sign-out and switch-off: a registration still on its way when it moves is thrown away. */
let turn = 0;

/** The registering that opening the app began. */
let opening = Promise.resolve();
/**
 * Are alerts on here for the person signed in now, and which of his devices is
 * this? On is chosen AND registered: a choice this phone has not managed to
 * register is an alert that would not come. An open's own registering is given
 * a moment to finish first.
 */
export async function alertsHere() {
  await Promise.race([opening, new Promise((r) => setTimeout(r, 3000))]);
  const who = me(), c = await choice();
  const id = who && c.owner === who && c.people.includes(who) ? c.id : null;
  return { on: !!id, id };
}

const retire = (/** @type {string} */ id) => api("/api/devices/retire", { method: "POST", body: { id } });

pushLeave.now = () => {
  turn++;
  held.id = null;
  void choice().then((c) => (c.owner ? setPref(PREF, { ...c, owner: null, id: null }) : null));
};

// ── Registering ─────────────────────────────────────────────────────
/** The push worker, ready: Firebase subscribes at once, and a worker not yet active has nothing to subscribe. */
async function pushWorker() {
  const r = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: PUSH_SCOPE });
  const w = r.active ? null : r.installing ?? r.waiting;
  if (w) {
    await new Promise((resolve, reject) => {
      const look = () => { if (w.state === "activated") resolve(null); else if (w.state === "redundant") reject(new Error("worker_failed")); };
      w.addEventListener("statechange", look);
      look();
    });
  }
  return r;
}

/** Token, server, choice. Permission is already granted. @param {string} who */
async function register(who) {
  const mine = turn;
  const still = () => mine === turn && me() === who;
  await dropped();
  const serviceWorkerRegistration = await pushWorker();
  const { getMessaging, getToken } = await import("firebase/messaging");
  const token = await getToken(getMessaging(await firebaseApp()), { vapidKey: /** @type {string} */ (VAPID), serviceWorkerRegistration });
  if (!still()) { await dropPushHere(); return null; }
  // The platform is what this code can actually vouch for. A user agent
  // string could say more and would be guessing.
  const row = await api("/api/devices", { method: "POST", body: { token, platform: "web", label: navigator.platform || null } });
  if (!still()) { await dropPushHere(); return null; }
  held.id = row.id;
  const c = await choice();
  await setPref(PREF, { people: [...new Set([...c.people, who])], owner: who, id: row.id });
  return row.id;
}

/**
 * His tap in Settings. The browser is asked FIRST, before anything is awaited:
 * Safari answers only a question asked from the tap itself.
 * @returns {Promise<{ ok: true, id: string } | { ok: false, reason: string }>}
 */
export async function enablePush() {
  const who = me();
  if (!who || !VAPID || !["ready", "blocked"].includes(browserSays())) return { ok: false, reason: "unsupported" };
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, reason: permission === "denied" ? "declined" : "dismissed" };
  try {
    const id = await register(who);
    return id ? { ok: true, id } : { ok: false, reason: "signed_out" };
  } catch (/** @type {any} */ e) {
    return { ok: false, reason: e?.code || "registration_failed" };
  }
}

/** Off, on this phone, for the person signed in now. Nothing more arrives even if the server could not be told. */
export async function disablePush() {
  const who = me();
  turn++;
  const c = await choice();
  const id = held.id ?? (c.owner === who ? c.id : null);
  held.id = null;
  await setPref(PREF, { people: c.people.filter((p) => p !== who), owner: null, id: null });
  await Promise.all([id ? retire(id).catch(() => {}) : null, dropPushHere()]);
}

/**
 * On every open, signed in (D15). Silent whatever happens: a phone with no
 * signal is still registered from the last time.
 *
 * A phone he signed out from another device (Settings, My devices) stays out:
 * opening the app on it does not bring it back, and Settings here says off.
 */
export function openPush() { return (opening = reopen()); }
async function reopen() {
  const who = me();
  if (!who || !("serviceWorker" in navigator)) return;
  try {
    // Before 23 Dec 2026 the push worker was registered over sw.js's scope: an address from then reaches a worker that shows nothing.
    for (const r of await navigator.serviceWorker.getRegistrations())
      if (!r.scope.endsWith(PUSH_SCOPE)) await (await r.pushManager?.getSubscription())?.unsubscribe();
    const c = await choice();
    if (c.owner && c.owner !== who) {
      // Somebody else's registration, left by a session that ran out rather than signed out.
      await dropPushHere();
      await setPref(PREF, { ...c, owner: null, id: null });
      c.owner = c.id = null;
    }
    if (!c.people.includes(who) || !VAPID || browserSays() !== "ready" || Notification.permission !== "granted") return;
    held.id = c.id;
    if (c.id) {
      const { rows } = await api("/api/read/my_devices");
      if (rows.find((/** @type {any} */ d) => d.id === c.id)?.retired_reason === "signed_out") { await disablePush(); return; }
    }
    await register(who);
  } catch { /* the next open asks again */ }
}
