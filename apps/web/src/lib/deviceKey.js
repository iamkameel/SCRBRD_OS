/**
 * SCRBRD: a phone's own key, which gets its owner's next token and does nothing else
 * (db/220, services/api/auth/stay.mjs, docs/design/STAYING_SIGNED_IN.md).
 *
 * Made inside a sign-in (newKey), its public half sent with it. The private half is a
 * CryptoKey made with extractable = false: this page can sign with it, and no script
 * can read it out. "Keep me signed in" puts it in IndexedDB, one person at a time;
 * otherwise it lives in this page's memory and a refresh asks for a sign-in.
 *
 * FETCHED WHEN NEEDED: at a sign-in, or on a phone that has a key (standing.js
 * keyKept). api.js asks it for the next token (renewBy), and decides when.
 *
 * WHAT ENDS A SIGN-IN is the server's named refusal and nothing else: `over`, the page
 * is kept behind the sign-in; `ended`, it goes. No answer, "too many" and a server's
 * error are thrown, and end nothing.
 *
 * TWO TABS share the key and ask in turn. A tab whose key is no longer the one kept
 * here (somebody signed in or out in another) renews no more.
 *
 * A PHONE THAT OPENS WITH A PIN (db/264, a boy with no email) has a key of this kind, marked `pin`. The server
 * asks for the PIN beside the key's proof, and says so in a refusal that ends nothing: `pin`, and the page is opened
 * afresh on the screen that asks (auth/PinScreen.jsx). Signing out there locks it: the key stays, because
 * nothing else signs him in.
 *
 * TWO BOYS ON ONE PHONE (db/267): each has a key of his own, kept beside the other's. "Who are you?" puts one of
 * them where the page's own is, and the server asks for his PIN every time. Whatever the phone kept for the one before
 * him goes as he opens it (nothingLeft.js), and a page of the other's that is still open closes.
 *
 * The pad's key (padKey.js) is another thing, and nothing here touches it.
 */
import { newPadKeyPair, padCryptoAvailable, padPublicJwk } from "@scrbrd/sync/pad-proof";
import { api, getToken, renewBy, renewToken, signInLine } from "./api.js";
import { boysHere, firstOf, lastOpen, noteBoys, noteOpened } from "./boysHere.js";
import { noteKey, pinPhone, ranOut } from "./standing.js";
import { stepForget, whoIsAsked } from "./secondStep.js";

/** @typedef {{ key: string, privateKey: CryptoKey, kept: boolean, over?: boolean, pin?: boolean, first?: string }} DeviceKey  `first`: the name a boy was added to this phone under */
/** @typedef {"renewed" | "over" | "ended" | "pin"} How */
/** @typedef {{ how: How, token?: string, resumed?: boolean, why?: string, tries?: number | null, words?: string }} Answer */

/** How long a page may be left untouched where that counts (idle). */
export const IDLE_MS = 30 * 60 * 1000;

// ── Where a kept one is ──
/** @template T @param {IDBTransactionMode} mode @param {(s: IDBObjectStore) => IDBRequest<T>} fn @param {string} [name] @returns {Promise<T>} */
async function inStore(mode, fn, name = "scrbrd-stay") {
  const db = await new Promise((/** @type {(d: IDBDatabase) => void} */ resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore("key"); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("key", mode), req = fn(tx.objectStore("key"));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
/** @returns {Promise<DeviceKey | undefined>} */
const stored = () => inStore("readonly", (s) => s.get("me"));

// ── The boys of a phone that opens with a PIN ──
// Each boy's key, by its own name, where signing somebody else in does not reach it.
const BOYS = "scrbrd-boys";
/** @param {DeviceKey} k @param {string} first */
async function keepBoy(k, first) {
  const list = boysHere(), at = list.findIndex((b) => b.key === k.key);
  await inStore("readwrite", (s) => s.put({ key: k.key, privateKey: k.privateKey, kept: true, pin: true }, k.key), BOYS);
  noteBoys(at < 0 ? [...list, { key: k.key, first }] : list.map((b, i) => (i === at ? { ...b, first: b.first || first } : b)));
}
/** The boys this phone opens, one from before it kept a list among them. */
export async function boys() {
  const k = pinPhone() ? await stored().catch(() => undefined) : undefined;
  if (k?.pin && !boysHere().some((b) => b.key === k.key)) await keepBoy(k, "");
  return boysHere();
}
/** He said which he is: his key is the page's own from here on, and his PIN is asked for. @param {string} key @returns {Promise<boolean>}  false: the phone has lost it */
export async function choose(key) {
  const k = await inStore("readonly", (s) => s.get(key), BOYS);
  if (!k) { await letGo(key); return false; }
  await inStore("readwrite", (s) => s.put(k, "me")); noteKey("pin");
  return true;
}
/** One of them opens nothing here any more: his key goes, and the others stay. @param {string | null} [key]  his who is here now, unless it is said @returns {Promise<number>}  how many are left */
export async function letGo(key = mine?.key ?? null) {
  const here = await stored().catch(() => undefined), gone = key ?? here?.key;
  if (gone) {
    if (here?.pin && here.key === gone) await inStore("readwrite", (s) => s.delete("me")).catch(() => {});
    noteBoys(boysHere().filter((b) => b.key !== gone));
    await inStore("readwrite", (s) => s.delete(gone), BOYS).catch(() => {});
  }
  return boysHere().length;
}
/** He opens it: nothing of whoever had it before him is left on it. @param {DeviceKey} k @param {boolean} added  this is the day he was added to it */
async function opens(k, added) {
  const last = lastOpen();
  if (last !== k.key && (added || last || boysHere().length > 1)) await (await import("./nothingLeft.js")).nothingLeft();
  noteOpened(k.key);
}

// ── The one this page uses ──
/** @type {DeviceKey | null} */
let mine = null;
let touched = Date.now(), lapsed = false, asked = false, listening = false;

/**
 * Left untouched too long: a device not kept, and a member of staff the second step is for. For him the server has the
 * last word once somebody touches the page again (touch): with the step on he is in for twelve hours.
 */
const idle = () => !!mine && (lapsed || ((!mine.kept || whoIsAsked().asked) && Date.now() - touched > IDLE_MS));

function touch() {
  const gap = Date.now() - touched;
  touched = Date.now();
  if (!mine || !signInLine()) return;
  if (!mine.kept && gap > IDLE_MS) lapsed = true;
  if (ranOut() && mine.kept && !mine.over && !asked) { asked = true; renew().catch(() => { asked = false; }); }
}

/** From here on this key gets the next token. @param {DeviceKey} key */
function start(key) {
  mine = key; touched = Date.now(); lapsed = asked = false;
  renewBy({ renew, idle });
  // What a refresh with no signal shows: fetched while there is one.
  if (key.kept) import("../shell/Opening.jsx").catch(() => {});
  if (listening) return;
  listening = true;
  // His brother opened the phone in another tab, or this page came back from behind another: it is not shown again.
  addEventListener("storage", (e) => { if (mine?.pin && e.key === "scrbrd:open" && e.newValue !== mine.key) location.reload(); });
  addEventListener("pageshow", (e) => { if (mine?.pin && e.persisted) location.reload(); });
  for (const e of ["pointerdown", "keydown"]) addEventListener(e, touch, { capture: true, passive: true });
}

/** A key pair for a sign-in to be sent with; null where the page can hold none. @returns {Promise<{ jwk: any, privateKey: CryptoKey } | null>} */
export async function newKey() {
  if (!padCryptoAvailable()) return null;
  const pair = await newPadKeyPair();
  return { jwk: await padPublicJwk(pair), privateKey: pair.privateKey };
}

/** Can this browser keep one? Asked before a sign-in that is nothing without it: a private window may refuse. */
export async function canKeep() {
  try { await inStore("readwrite", (s) => s.put(1, "try")); await inStore("readwrite", (s) => s.delete("try")); localStorage.setItem("scrbrd:try", "1"); localStorage.removeItem("scrbrd:try"); return true; } catch { return false; }
}

/** The sign-in took it. @param {DeviceKey} key */
export async function hold(key) {
  const line = signInLine();
  if (key.kept) {
    // Refused storage: it serves this page, and a refresh asks for a sign-in.
    try { await inStore("readwrite", (s) => s.put(key, "me")); noteKey(key.pin ? "pin" : "1"); if (key.pin) { await keepBoy(key, key.first ?? ""); await opens(key, true); } } catch { key = { ...key, kept: false }; }
  }
  // Somebody with an email signs in on a boy's phone: what it keeps for her goes when he next opens it.
  if (!key.pin && boysHere().length) noteOpened(key.key);
  if (line === signInLine()) start(key);
}

// ── Asking ──
const b64 = (/** @type {ArrayBuffer} */ b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const post = (/** @type {string} */ what, /** @type {any} */ body) => api(`/api/auth/stay/${what}`, { method: "POST", body, authorize: async () => null });
/** The session a token names. @param {string | null} token @returns {string | null} */
const sessionOf = (token) => { try { return JSON.parse(atob(String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sid ?? null; } catch { return null; } };

/** What a phone that opens with a PIN may be answered. */
const PIN_ASKS = new Set(["pin_needed", "pin_wrong", "pin_locked", "pin_not_set", "phone_removed", "pin_choose", "pin_weak", "pin_own", "pin_same", "pin_second", "phone_waits", "phone_asked"]);

/** @param {DeviceKey} k @param {string | null} session @param {string | null} [pin] @param {boolean | { own: string }} [choose]  the PIN is a new one, not a go; `own`: it is a go, and this is the one he chooses at eighteen (db/267) @returns {Promise<Answer>} */
async function exchange(k, session, pin = null, choose = false) {
  for (let again = false; ; again = true) {
    try {
      const { challenge } = await post("challenge", { key: k.key });
      // The same words as services/api/auth/stay.mjs stayWords().
      const sig = b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, new TextEncoder().encode(`scrbrd-stay-1.${k.key}.${challenge}.${session ?? "-"}`)));
      const r = await post("renew", { key: k.key, challenge, session, sig, ...(pin ? { pin } : {}), ...(choose === true ? { choose } : choose || {}) });
      return { how: "renewed", token: r.token, resumed: r.resumed };
    } catch (/** @type {any} */ e) {
      const code = e?.status === 401 ? e.code : null;
      if (code === "stay_proof" && !again) continue;
      if (code === "session_revoked") return { how: "ended" };
      if (PIN_ASKS.has(code)) return { how: "pin", why: code, tries: e.data?.tries ?? null, ...(e.data?.words ? { words: e.data.words } : {}) };
      if (code !== "stay_over") throw e;
      // Kept in its place, so that another tab still sees its own key there; no refresh asks with it again.
      k.over = true;
      if (k.kept && (await stored().catch(() => undefined))?.key === k.key) await inStore("readwrite", (s) => s.put(k, "me")).catch(() => {});
      return { how: "over" };
    }
  }
}

/** One tab at a time; one that the phone has put to sleep holds nobody up for long. @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
async function inTurn(fn) {
  if (!navigator.locks) return fn();
  let ran = false;
  const go = () => { ran = true; return fn(); };
  try { return await navigator.locks.request("scrbrd-stay", { signal: AbortSignal.timeout(8000) }, go); }
  catch (e) { if (ran) throw e; return go(); }
}

/** @type {Promise<How> | null} */
let going = null;
/** The next token of the sign-in held. Throws when nobody answered. @returns {Promise<How>} */
export const renew = () => (going ??= inTurn(once).finally(() => { going = null; }));
async function once() {
  const k = mine, line = signInLine();
  if (!k || k.over) return "over";
  if (k.kept) {
    // A phone that cannot read its storage just now says nothing about who is signed in.
    const here = await stored().then((r) => r?.key === k.key, () => true);
    if (!here) { k.over = true; return "over"; }
  }
  const r = await exchange(k, sessionOf(getToken()));
  // His PIN is asked for on a page of its own, with nothing of his behind it.
  if (r.how === "pin" || (k.pin && r.how === "over")) { location.reload(); return new Promise(() => {}); }
  if (r.token && renewToken(r.token, line)) {
    asked = false;
    // Another session: what the last one's second step opened is shut.
    if (r.resumed) stepForget();
  }
  return r.how;
}

/**
 * After a refresh: a token by the key kept here. It is held by nobody until
 * session.js enter() has asked whose it is; then resumed() keeps it going.
 * @param {string | null} [pin]  what he typed, on a phone that opens with one
 * @param {boolean | { own: string }} [chosen]  it is the new PIN he chose, and not a go at the old one (db/265); `own`: beside the old one, the one he chooses at eighteen
 * @returns {Promise<Omit<Answer, "resumed"> & { resumed?: (name?: string) => void }>}  `resumed`: with his name, as the server has it
 */
export async function resume(pin = null, chosen = false) {
  let k = await stored();
  // Nobody is signed in on it, and one boy's page opens here: it is his.
  const only = boysHere();
  if (!k && only.length === 1 && await choose(only[0].key)) k = await stored();
  if (!k || k.over) return { how: "over" };
  const his = k;
  const r = await inTurn(async () => {
    // He signed out with no signal: that is done first, and then he is asked.
    if (isLocked(his.key)) {
      const was = await exchange(his, null);
      if (was.token) await signOutOf(was.token);
      setLocked(his.key, false);
    }
    return exchange(his, null, pin, chosen);
  });
  if (r.token && his.pin) await opens(his, false);
  return { ...r, resumed: (name) => { start(his); if (his.pin) keepBoy(his, firstOf(name)).catch(() => {}); } };
}

// ── Signing out of a phone that opens with a PIN ──
const LOCKED = "scrbrd:locked";
/** The keys that were locked with no signal. "1": one from before a phone could hold two. */
const locked = () => { try { return (localStorage.getItem(LOCKED) ?? "").split(" ").filter(Boolean); } catch { return []; } };
const isLocked = (/** @type {string} */ key) => locked().some((k) => k === key || k === "1");
function setLocked(/** @type {string} */ key, /** @type {boolean} */ on) {
  const now = [...locked().filter((k) => k !== key && k !== "1"), ...(on ? [key] : [])];
  try { if (now.length) localStorage.setItem(LOCKED, now.join(" ")); else localStorage.removeItem(LOCKED); } catch { /* the server was told */ }
}
const signOutOf = (/** @type {string | null} */ token) => api("/api/auth/sign-out", { method: "POST", authorize: async () => `Bearer ${token}`, timeoutMs: 4000 });
/** The next to open it is asked for the PIN, signal or none; its key stays. */
export async function lock() {
  const key = mine?.key ?? (await stored().catch(() => undefined))?.key ?? "1";
  setLocked(key, true);
  try { await signOutOf(getToken()); setLocked(key, false); } catch { /* done when it is next opened (resume) */ }
  if (boysHere().length > 1) await (await import("./nothingLeft.js")).nothingLeft().catch(() => {});
  location.reload();
}
