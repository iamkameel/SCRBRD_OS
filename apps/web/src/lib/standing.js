/**
 * Whether somebody is signed in here, was, or chose the demo: the ONE place
 * that knows, with the token itself in lib/api.js.
 *
 *   signedIn() (api.js)  a token is held. It stays held when its time runs
 *                        out, so that nothing under the cover reads the
 *                        demonstration's people while it waits.
 *   ranOut()             the server said the time is up. The page is kept,
 *                        behind the cover (shell/SignInCover.jsx).
 *   inDemo()             somebody pressed Demo on this device, and nobody
 *                        real has signed in since. Kept across a refresh.
 *   usedForReal()        a real person has signed in on this device. That is
 *                        all it says: nothing about who, or when.
 *
 * With neither of the last two and no token there is nobody here, and the app
 * is the sign-in page. "No token" was once read as "demo".
 *
 * ONLY A NAMED REFUSAL ENDS A SIGN-IN. No signal, a timeout, "too many" and a
 * server error end nothing: they are `signal`, below.
 *
 * No React, and no import: lib/api.js calls this, and the public pages load it.
 */

const KEY = "scrbrd:used";
/** Where storage is refused, this page alone remembers. @type {"real" | "demo" | null} */
let used = null;
const read = () => { try { return localStorage.getItem(KEY) ?? used; } catch { return used; } };
/** @param {"real" | "demo"} how */
const write = (how) => { used = how; try { localStorage.setItem(KEY, how); } catch { /* this page remembers */ } };

export const inDemo = () => read() === "demo";
export const usedForReal = () => read() === "real";
export const choseDemo = () => write("demo");
/** Out of the demo, with nobody signed in. */
export const leftDemo = () => { if (inDemo()) { used = null; try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } } };

// ── The phone's own key (lib/deviceKey.js) ──
/** Is one kept on this phone? Asked before that module is fetched, so it says no more than that. */
const KEPT = "scrbrd:stay";
const kept = () => { try { return localStorage.getItem(KEPT); } catch { return null; } };
export const keyKept = () => !!kept();
/** Is it a phone that opens with a PIN (db/264), its owner having no email? */
export const pinPhone = () => kept() === "pin";
/** @param {"1" | "pin"} how */
export const noteKey = (how) => { try { localStorage.setItem(KEPT, how); } catch { /* it asks for a sign-in after a refresh */ } };
/** Gone from this phone, signal or none, and with nothing to fetch first. */
export function forgetKey() {
  try { localStorage.removeItem(KEPT); } catch { /* nothing kept */ }
  try { indexedDB.deleteDatabase("scrbrd-stay"); } catch { /* nothing kept */ }
}

/** The refusals that say this sign-in's time is up, or that its token is one the server no longer reads. */
const RAN_OUT = new Set(["token_expired", "bad_signature", "malformed_token", "bad_payload", "bad_issuer", "bad_audience", "incomplete_claims"]);

/**
 * What an answer to a request sent with this sign-in's own token says of it.
 * @param {number} status @param {string | undefined} code @returns {"ranOut" | "ended" | null}
 */
export function endingOf(status, code) {
  if (status !== 401 || !code) return null;
  return code === "session_revoked" ? "ended" : RAN_OUT.has(code) ? "ranOut" : null;
}

let over = false;
export const ranOut = () => over;

/** `again`: the phone's own key opened a sign-in whose time had run out, with nobody signing in. @typedef {"ranOut" | "ended" | "signal" | "again"} StandingNews */
/** @type {Set<(news: StandingNews) => void>} */
const hearing = new Set();
/** @param {(news: StandingNews) => void} fn @returns {() => void} */
export function onStanding(fn) { hearing.add(fn); return () => { hearing.delete(fn); }; }
const tell = (/** @type {StandingNews} */ news) => { for (const fn of [...hearing]) fn(news); };

/** The server named an ending (lib/api.js). Said once: the reads behind it say the same. @param {"ranOut" | "ended"} how */
export function signInEnded(how) {
  if (how === "ranOut") { if (over) return; over = true; }
  tell(how);
}

/** A new token, or none (lib/api.js setToken, resetApi). @param {boolean} real  somebody signed in */
export function standAgain(real) { over = false; if (real) write("real"); else drop(); }

/** A renewed token (lib/api.js renewToken): the same person, still here. */
export function standOn() { if (!over) return; over = false; tell("again"); }

// ── Reads refused because the time ran out ──
// Such a read never ran. While a page is being kept it waits, and is asked
// again for the person who carries on, so that nothing under the cover turns
// into "sign in again". A WRITE never waits: it is pressed again by a person.
let keeping = false;
/** @type {Set<(again: boolean) => void>} */
const waiting = new Set();
const settle = (/** @type {boolean} */ again) => { const w = [...waiting]; waiting.clear(); for (const f of w) f(again); };
/** Is there a page to keep? Never the pad's: it waits for no sign-in. @param {boolean} on */
export function keepPage(on) { keeping = on; if (!on) settle(false); }
/** True to ask again, false to give the refusal to whoever asked. @returns {Promise<boolean>} */
export const carriedOn = () => (keeping && over ? new Promise((r) => { waiting.add(r); }) : Promise.resolve(false));
/** The same person signed in again: their reads go on. */
export const carryOn = () => settle(true);
/** The page is thrown away: nothing it asked for is asked again. */
export const drop = () => settle(false);

// ── Signal ──
/**
 * `lost`: the last request got no answer. `at`: when one last did. `unsaved`: what got none was a save.
 * `slow`: when a read ran out of time while the server was there: slow, which is not lost. `back` counts the times to
 * ask again what went unanswered: the signal is back, or she pressed Try again.
 */
let signal = { lost: false, unsaved: false, slow: 0, at: /** @type {number | null} */ (null), back: 0 };
export const signalNow = () => signal;
/** A request was answered, whatever the answer. One sent since the slow read ends the slowness. @param {number} [sentAt] */
export function heard(sentAt = 0) {
  if (signal.lost) { signal = { lost: false, unsaved: false, slow: 0, at: Date.now(), back: signal.back + 1 }; tell("signal"); return; }
  signal.at = Date.now();
  if (signal.slow && sentAt > signal.slow) { signal = { ...signal, slow: 0 }; tell("signal"); }
}
/** A request got no answer. @param {boolean} save */
export function unheard(save) {
  if (signal.lost && (signal.unsaved || !save)) return;
  signal = { ...signal, lost: true, slow: 0, unsaved: signal.unsaved || save };
  tell("signal");
}
/** A read ran out of time, and the server answers. */
export function slowed() {
  if (signal.lost) return;
  const said = !!signal.slow;
  signal = { ...signal, slow: Date.now() };
  if (!said) tell("signal");
}
/** Try again, of a slow page: what went unanswered is asked again. */
export function askAgain() {
  if (!signal.slow) return;
  signal = { ...signal, slow: 0, back: signal.back + 1 };
  tell("signal");
}
