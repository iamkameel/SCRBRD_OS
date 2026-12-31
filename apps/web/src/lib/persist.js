/**
 * SCRBRD — local durability.
 *
 * A scorer's phone locks, runs out of battery, gets a call, or the browser
 * reloads the tab to reclaim memory. On a school ground with no signal there is
 * nowhere else the match exists. So every change to the ball log is written to
 * disk before anything else happens, and the log is rehydrated on return.
 *
 * Why IndexedDB and not localStorage
 * ──────────────────────────────────
 * localStorage is synchronous — it blocks the main thread on every write, which
 * on the scoring path means a stutter on every tap — and browsers cap it around
 * 5 MB. A full innings of richly-captured deliveries is comfortably under that,
 * but a season of matches on a shared school device is not. IndexedDB is
 * asynchronous, far larger, and survives the same events. localStorage remains
 * the fallback for private-mode contexts where IndexedDB is blocked, and an
 * in-memory map is the last resort so the app still runs (without durability)
 * rather than throwing.
 *
 * Scope note: this is LOCAL durability only — it is what makes a refresh
 * lossless. Getting the log off the device is the sync path (SyncEngine, in
 * services/api/write), and that path is live: tools/smoke-sync.mjs proves an
 * over scored with no signal reaches the server and replays to the same
 * scorecard.
 *
 * The undo/sync boundary IS enforced: until an event has synced, undo drops
 * it; once the server has it, undo appends a `void` naming it, because the
 * server's log is append-only and a second device may already have replayed
 * it. The rule lives in packages/scoring/src/undo.mjs so that it is the same
 * rule on both devices during a handover.
 */

const DB_NAME = "scrbrd";
const STORE = "kv";
const VERSION = 1;

let _backend = null;

// ── IndexedDB ────────────────────────────────────────────
function idbAvailable() {
  try { return typeof indexedDB !== "undefined" && indexedDB !== null; } catch { return false; }
}

function idbBackend() {
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("indexeddb_blocked"));
  });

  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      let out;
      Promise.resolve(fn(t.objectStore(STORE))).then((v) => { out = v; });
      // Resolve on `oncomplete`, not on the request callback: the write is not
      // durable until the transaction commits, and that is the whole promise
      // this module makes.
      t.oncomplete = () => { db.close(); resolve(out); };
      t.onerror = () => { db.close(); reject(t.error); };
      t.onabort = () => { db.close(); reject(t.error); };
    });
  };

  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  return {
    name: "indexeddb",
    put: (k, v) => tx("readwrite", (os) => os.put(v, k)),
    get: (k) => tx("readonly", (os) => req(os.get(k)).then((v) => v ?? null)),
    del: (k) => tx("readwrite", (os) => os.delete(k)),
    keys: () => tx("readonly", (os) => req(os.getAllKeys())),
  };
}

// ── Fallbacks ────────────────────────────────────────────
function localBackend() {
  const P = "scrbrd:";
  return {
    name: "localstorage",
    async put(k, v) { localStorage.setItem(P + k, JSON.stringify(v)); },
    async get(k) { const s = localStorage.getItem(P + k); return s == null ? null : JSON.parse(s); },
    async del(k) { localStorage.removeItem(P + k); },
    async keys() { return Object.keys(localStorage).filter((k) => k.startsWith(P)).map((k) => k.slice(P.length)); },
  };
}

function memoryBackend() {
  const m = new Map();
  return {
    name: "memory",
    async put(k, v) { m.set(k, v); },
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async del(k) { m.delete(k); },
    async keys() { return [...m.keys()]; },
  };
}

/** Pick a backend once, verifying it actually works rather than trusting feature detection. */
async function backend() {
  if (_backend) return _backend;
  if (idbAvailable()) {
    try {
      const b = idbBackend();
      await b.put("__probe", 1);
      await b.del("__probe");
      _backend = b;
      return _backend;
    } catch { /* blocked in private mode, or quota-denied */ }
  }
  try {
    const b = localBackend();
    // Awaited, or the probe cannot fail: put() is async, so a thrown
    // ReferenceError (no localStorage at all) or a quota error became a
    // rejected promise nobody looked at, and a backend that cannot write was
    // chosen over the one that can.
    await b.put("__probe", 1); await b.del("__probe");
    _backend = b;
  } catch {
    _backend = memoryBackend();
  }
  return _backend;
}

/**
 * This page keeps nothing (/app/demo, demo/index.jsx): every read and write
 * below goes to a map that dies with the page, so nothing it does can reach a
 * match, a practice match, a Pilot Match or the session this phone holds.
 * Called before anything is drawn, and never undone: leaving is a page load.
 */
export function keepNothing() { _backend = memoryBackend(); }

/** Which store is in use — surfaced in the UI so "saved" is never a lie. */
export async function storageKind() { return (await backend()).name; }

// ── The two things worth persisting ──────────────────────

/**
 * Practice matches (apps/web/src/lib/practice.js) are scored on the real pad
 * and saved by the real saveMatch() below, but into their own namespace:
 * every key of theirs starts with `practice:`, so "everything of theirs" is
 * one prefix, a delete-all is one sweep, and nothing that looks for a
 * `match:` key can ever find one. Their ids all start `practice-`.
 */
export const PRACTICE_ID_PREFIX = "practice-";
export const isPracticeId = (id) => typeof id === "string" && id.startsWith(PRACTICE_ID_PREFIX);
/**
 * Pilot Matches (PILOT_MATCH_PHASE2 §3.3; lib/pilot.js) are a Practice Match
 * with phase 2 on: their ids start `pilot-` and every key of theirs starts
 * `pilot:`, beside the practice namespace and never in it. The two prefixes
 * never both match an id, and nothing converts one into the other except
 * pilot.js demoteToPractice(), which goes from pilot to practice and never back.
 */
export const PILOT_ID_PREFIX = "pilot-";
export const isPilotId = (id) => typeof id === "string" && id.startsWith(PILOT_ID_PREFIX);
const matchKey = (id) => (isPracticeId(id) ? `practice:log:${id}` : isPilotId(id) ? `pilot:log:${id}` : `match:${id}`);

/**
 * Save an in-progress innings log.
 *
 * The whole log is written, not a delta: it is the source of truth, it is small
 * (a T20 innings is a few hundred small objects), and a partial write is how a
 * scorecard ends up unreconcilable. Correctness beats cleverness here.
 */
export async function saveMatch(matchId, snapshot) {
  if (!matchId) return false;
  try {
    const b = await backend();
    await b.put(matchKey(matchId), { ...snapshot, matchId, savedAt: Date.now() });
    return true;
  } catch {
    return false; // never let a failed save break scoring
  }
}

export async function loadMatch(matchId) {
  if (!matchId) return null;
  try { return await (await backend()).get(matchKey(matchId)); } catch { return null; }
}

export async function clearMatch(matchId) {
  try { await (await backend()).del(matchKey(matchId)); return true; } catch { return false; }
}

/**
 * Every fixture's saved log on this device, for the scorer's home (GA-I13):
 * what it can offer to resume. Only `match:` keys, so never a practice match
 * (those are `practice:log:`, and stay the pad's) nor a Pilot Match (`pilot:log:`). Null when the store could
 * not be read at all, which the home says as that, never as "nothing saved".
 */
export async function savedMatchLogs() {
  try {
    const b = await backend();
    const keys = (await b.keys()).filter((k) => typeof k === "string" && k.startsWith("match:"));
    return (await Promise.all(keys.map((k) => b.get(k)))).filter((v) => v && v.matchId);
  } catch { return null; }
}

/**
 * Does this device hold any match's saved log at all: a fixture's, a Pilot Match's or a practice match's? The keys
 * alone are asked, so the sign-in page fetches the card that reads them only where there is something to read.
 */
export async function holdsAnyMatch() {
  try { return (await (await backend()).keys()).some((k) => /^(match|pilot:log|practice:log|kept-side):/.test(String(k))); } catch { return false; }
}

/**
 * Does this device hold a fixture's saved log (redesign slice 10: is this phone
 * the one scoring it)? The key alone is asked, never the log, so nothing of
 * the log (its sides, its boys' names) leaves this module. False when the
 * store could not be read: the caller offers nothing on a guess.
 * @param {string} matchId
 * @returns {Promise<boolean>}
 */
export async function hasMatchLog(matchId) {
  if (!matchId || isPracticeId(matchId) || isPilotId(matchId)) return false;
  try { return (await (await backend()).keys()).includes(matchKey(matchId)); } catch { return false; }
}

// ── Plain records, for the stores built on this backend ──────────────
//
// A thin door onto the same backend (IndexedDB, then localStorage, then
// memory) for a store that keeps its own small records under its own key
// prefix — practice matches today. Same promises as above: a failed write is
// reported, never thrown into the scoring path.
export async function putRecord(key, value) {
  try { await (await backend()).put(key, value); return true; } catch { return false; }
}
export async function getRecord(key) {
  try { return await (await backend()).get(key); } catch { return null; }
}
export async function deleteRecord(key) {
  try { await (await backend()).del(key); return true; } catch { return false; }
}
/** Every key that starts with `prefix`, or null when the store could not be read. */
export async function recordKeys(prefix) {
  try { return (await (await backend()).keys()).filter((k) => typeof k === "string" && k.startsWith(prefix)); }
  catch { return null; }
}

/** What a scorer's phone keeps of a match before it (scorer/keptSides.js), by the fixture's id. */
const KEPT = "kept-side:";
export const keepSide = (/** @type {string} */ id, /** @type {any} */ rec) => putRecord(KEPT + id, rec);
export const keptSide = (/** @type {string} */ id) => getRecord(KEPT + id);
export const dropSide = (/** @type {string} */ id) => deleteRecord(KEPT + id);
/** The fixtures kept, by id. */
export const keptIds = async () => ((await recordKeys(KEPT)) ?? []).map((k) => k.slice(KEPT.length));
/** All of it, gone: he signed out, or his sign-in was ended (lib/session.js). */
export async function forgetKeptSides() { for (const k of (await recordKeys(KEPT)) ?? []) await deleteRecord(k); }

/**
 * Keep a pad's log that is about to be replaced by the server's, beside it
 * rather than over it (SCRBRD-075: the incoming side of a handover takes the
 * server's log, and anything this device had that the server does not must
 * not be lost with it). Never read back automatically: it is evidence for a
 * person reconciling two logs, not a second truth.
 */
export async function saveAside(matchId, snapshot) {
  if (!matchId) return false;
  try {
    await (await backend()).put(`aside:${matchId}:${Date.now()}`, { ...snapshot, matchId, savedAt: Date.now() });
    return true;
  } catch {
    return false;
  }
}

/**
 * The shell's own state — which role, which page, whether the scorer was open.
 *
 * Without this a reload drops the scorer back to the landing page mid-over.
 * The match itself would survive, but the person holding the phone has to find
 * their way back into it while play continues, which in practice means balls
 * get missed. Session state is a convenience; the match log above is the data.
 */
export async function saveSession(session) {
  try { await (await backend()).put("session", { ...session, savedAt: Date.now() }); return true; }
  catch { return false; }
}

export async function loadSession() {
  try { return await (await backend()).get("session"); } catch { return null; }
}

export async function clearSession() {
  try { await (await backend()).del("session"); return true; } catch { return false; }
}

// ── Preferences ──────────────────────────────────────────
//
// Small, per-device choices the person made on purpose — today, whether
// anonymous usage analytics may run. Namespaced so a preference can never
// collide with a match log or the session row.
export async function getPref(key) {
  try { return await (await backend()).get(`pref:${key}`); } catch { return null; }
}
export async function setPref(key, value) {
  try { await (await backend()).put(`pref:${key}`, value); return true; } catch { return false; }
}
