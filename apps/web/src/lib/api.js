/**
 * SCRBRD — the browser's seam onto the API.
 *
 * One place that knows the base URL, carries the session token, and turns a
 * non-2xx response into a thrown error. Everything else in the client goes
 * through here, so there is exactly one answer to "are we signed in?" and one
 * place a 401 is noticed.
 *
 * TWO MODES, AND WHY THE DIFFERENCE IS LOUD
 * ─────────────────────────────────────────
 * SCRBRD is both a running product and a demo that has to open on a laptop
 * with no backend. So the client can run in DEMO mode against mock data, and
 * that is legitimate — but it must never be mistaken for the real thing.
 *
 * The rule here is that demo mode is a deliberate state the app enters when no
 * API is configured or reachable, is reported through `apiStatus()`, and is
 * shown in the UI. What must never happen is a signed-in-looking session that
 * silently fell back to mock auth after the real one failed: that is a person
 * believing a permission decision was made when none was. A failed login
 * against a live API is a failed login.
 *
 * Nothing on the scoring path awaits this module. Scoring works with the
 * network down; sync is what needs it.
 */

import { NEEDED, noteStep, stepForget, stepFrom, stepOf, stepRefusedAct } from "./secondStep.js";
import { heardClock } from "./serverClock.js";
import { carriedOn, endingOf, forgetKey, heard, ranOut, signInEnded, signalNow, slowed, standAgain, standOn, unheard } from "./standing.js";

// `window.__SCRBRD_API_BASE__` lets a test point a BUILT bundle at a server on
// an arbitrary port without rebuilding it. It is read once, at module load,
// and only as a fallback behind the build-time variable — so a deployed build
// with VITE_API_BASE set cannot be redirected by anything on the page.
// `import.meta.env` is Vite's, and it is UNDEFINED under plain node — which
// this module now reaches, because rbac/demo.js imports signedIn() from here
// to refuse client-side scoping in a live session. Optional chaining rather
// than a bundler shim: the test runner is node, and a module the client and
// the suites share has to load in both.
const BASE = import.meta.env?.VITE_API_BASE
  ?? (typeof window !== "undefined" ? window.__SCRBRD_API_BASE__ : null)
  ?? "http://localhost:8787";

// Token in module scope, not localStorage: a bearer token in storage is
// readable by any script that gets injected into the page, and this one is
// bound to a device and a person who can score. It is deliberately lost on
// reload — the session restore path signs in again rather than resurrecting a
// credential. What survives a reload is the ball log, which is the part that
// cannot be regenerated.
//
// What a reload may do is ask for another: a phone that is kept signed in holds
// a key that this page can use and cannot read (deviceKey.js, db/220).
//
// The other exception is narrow and is not this token (SCRBRD-078): a live
// pad's resume credential, padKey.js — one match, one device, five routes,
// until midnight, held with a key the page can use but never read. A reload
// keeps the pad scoring; it does not keep anybody signed in.
let _token = null;
let _reachable = null;   // null = not yet asked

// A new sign-in, or none, starts with nothing shared (readShared below): what
// one person read is never another's answer.
// Nor is the phone's key: `sameKey` is for the token that key itself opened.
export function setToken(t, { sameKey = false } = {}) {
  const next = t || null;
  if (next !== _token) { forgetReads(); stepForget(); _since = Date.now(); _line++; if (!sameKey) noKey(); }
  _token = next; standAgain(next != null);
}
/** Counts the sign-ins this page has held. A renewed token is the same one. */
let _line = 0;
export const signInLine = () => _line;
/** How this sign-in gets its next token. @type {{ renew: () => Promise<"renewed" | "over" | "ended">, idle: () => boolean } | null} */
let _key = null;
/** @param {typeof _key} key */
export function renewBy(key) { _key = key; }
const noKey = () => { _key = null; forgetKey(); };
/** The next token of the sign-in held: the same person, so nothing is forgotten. False if that sign-in is over here. @param {string} t @param {number} line */
export function renewToken(t, line) {
  if (line !== _line || _token == null) return false;
  _token = t; _since = Date.now(); standOn();
  return true;
}
export function getToken() { return _token; }
export function signedIn() { return _token != null; }

/**
 * Has this token's own half hour gone by? By this phone's clock from when it
 * was given, so a wrong clock says nothing. Not an ending (only the server
 * names one): it is when App asks, so that a page left open is covered, or with a key renewed.
 */
export const timeIsUp = () => _token != null && (_key ? _key.idle() || Date.now() - _since > RENEW_MS : Date.now() - _since > TOKEN_MS);
const TOKEN_MS = 30 * 60 * 1000;
/** From here on, a phone with a key gets its next token while the old one still works. */
const RENEW_MS = 20 * 60 * 1000;
let _since = 0;

export class ApiError extends Error {
  // `detail` carries a route's own words for a refusal it already named —
  // fixture-api.mjs, for one, passes a Postgres CHECK violation's message
  // through rather than flattening it to a bare code. Optional and additive:
  // no existing caller reads it, so nothing that only used status/code changes.
  constructor(status, code, path, detail) {
    super(`${code || "http_" + status} (${path})`);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.detail = detail ?? null;
  }
}

// How long a request waits. A READ waits longer than a write (demo, 3 Dec
// 2026): on a slow day the demo's database answered the home's burst of reads
// in seven to ten seconds, and the old ten for everything aborted the rest
// exactly at ten, so a screen said "Couldn't load" of a read on its way. A
// write keeps ten. The pad's reads keep ten as well (PAD_TIMEOUT_MS, given by
// the pad's own calls): a scorer at a ground with one bar is better told
// soon, and the pad's own log is on the phone whatever the server says.
export const READ_TIMEOUT_MS = 25000;
export const WRITE_TIMEOUT_MS = 10000;
export const PAD_TIMEOUT_MS = 10000;
// Finishing a match (POST /api/matches/:id/finalise, db/130) does the match's
// whole close at once: completion, the official result's state, milestones and
// notices. On the demo database it ran past ten seconds (4 Dec rehearsal) and
// the page said "Couldn't reach SCRBRD; the result is not confirmed" for a
// finish the server had made. It waits longer, as a read does.
export const FINALISE_TIMEOUT_MS = 45000;

/**
 * One request. Throws ApiError on a non-2xx so callers cannot accidentally
 * treat a refusal as data — the read path in particular must never fall back
 * to mock rows when the server said no, because "no" is an authorization
 * answer and mock rows are not scoped to anybody.
 *
 * `authorize`, when given, replaces the bearer token for this one request:
 * it is handed the exact body text and returns the Authorization header. The
 * pad's resume credential (padKey.js) signs that text, so it has to be the
 * text that is sent. Without it the header is the in-memory token, built
 * before the first await — signOut() relies on that to send its last request
 * with the token it is about to forget.
 *
 * `keepalive` lets the request outlive the page that sent it (a log written as
 * a tap hands the phone to its dialler or to WhatsApp). Off unless asked.
 *
 * `kept`: the caller holds this write on the phone and sends it again itself (lib/groundKept.js), so
 * with no signal the page doesn't say "Not saved".
 */
export async function api(path, { method = "GET", body, timeoutMs, authorize, keepalive = false, kept = false } = {}) {
  // A pad's signed request (padKey.js) keeps the ten seconds it always had.
  if (timeoutMs == null) timeoutMs = method === "GET" && !authorize ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS;
  // A write makes every shared read stale: the screen that wrote re-reads
  // (its nonce) and gets the server's answer, not one from before the write.
  // Forgotten before it is sent and again once it answers, so a read that
  // set out while the write was on its way is not kept either. The phone's
  // key asking for its next token writes nothing that a screen reads.
  const writes = method !== "GET" && !path.startsWith("/api/auth/stay/");
  if (writes) forgetReads();
  const send = () => request(path, method, body, timeoutMs, authorize, keepalive, kept);
  const line = _line;
  try {
    const wait = authorize ? null : due(path, writes);
    if (wait && !(await wait)) throw lapsed(path);
    const answer = await send();
    // What he wrote is sent, so Back need not ask about it (lib/steps.js).
    if (writes) globalThis.dispatchEvent?.(new Event("scrbrd:saved"));
    return answer;
  } catch (/** @type {any} */ e) {
    // Refused because the time ran out: it never ran. The phone's key gets the next token, and it is sent again, once.
    if (e?.ending !== "ranOut") throw e;
    if (_key && e.sent && line === _line && !ranOut() && (e.sent !== _token || await renewed(writes))) {
      return await send().catch((x) => { if (x?.ending === "ranOut" && line === _line) signInEnded("ranOut"); throw x; });
    }
    // With no key, a read waits for the sign-in and is asked again, once
    // (lib/standing.js); a write is refused.
    if (writes) { e.detail ??= NOT_SAVED; throw e; }
    if (!(await carriedOn())) throw e;
    return await send();
  } finally {
    if (writes) forgetReads();
  }
}

const lapsed = (/** @type {string} */ path) => Object.assign(new ApiError(401, "token_expired", path), { ending: "ranOut" });
/** Asked whatever the time says: a sign-in being made, the last word of one, and whether there is a server. */
const ANY_TIME = /^\/api\/(health$|auth\/(firebase|redeem|dev-login|sign-out)\b)/;
let _tried = 0;
/**
 * What a request waits for before it is sent: nothing while the token is good. Late in its half hour the next one is
 * asked for beside it, and only once it is over does anything wait. False: this sign-in is over.
 * @param {string} path @param {boolean} save @returns {Promise<boolean> | null}
 */
function due(path, save) {
  if (!_key || _token == null || ANY_TIME.test(path)) return null;
  if (_key.idle()) signInEnded("ranOut");
  if (ranOut()) return Promise.resolve(false);
  const age = Date.now() - _since;
  if (age > TOKEN_MS) return renewed(save);
  if (age > RENEW_MS && Date.now() - _tried > 10_000) { _tried = Date.now(); _key.renew().catch(() => {}); }
  return null;
}
/** The next token, now. Throws when there was no answer: that ends nothing. @param {boolean} save */
async function renewed(save) {
  const line = _line;
  let how;
  try { how = await /** @type {NonNullable<typeof _key>} */ (_key).renew(); }
  catch (e) { if (!(e instanceof ApiError)) noAnswer(save); throw e; }
  if (line !== _line) return false;
  if (how !== "renewed") signInEnded(how === "ended" ? "ended" : "ranOut");
  return how === "renewed";
}

/** A save refused because the time ran out, read once the person has signed in again. */
const NOT_SAVED = "Not saved: your sign-in had run out. What you typed is still here. Press it again.";

/** The routes that answer about a sign-in being made, not the one held. */
const MAKES_A_SIGN_IN = /^\/api\/auth\/(firebase|redeem|dev-login)\b|^\/api\/auth\/sign-ins$/;

// The requests on their way, and who is waiting for them all to have answered.
let _reading = 0, _asked = 0;
/** @type {Set<() => void>} */
const _waiting = new Set();

/** Is any request on its way? */
export function requestsOut() { return _reading > 0; }

/**
 * Call `fn` once no request is on its way, and two frames after the last
 * answer none has been sent: an answer is drawn, and whatever that drawing
 * asks for is asked, inside those frames.
 * @param {() => void} fn  @returns {() => void}  to stop waiting
 */
export function whenReadsSettle(fn) {
  let off = false;
  const look = () => {
    if (off) return;
    if (_reading) { _waiting.add(look); return; }
    const asked = _asked;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (off) return;
      if (_reading || asked !== _asked) look(); else fn();
    }));
  };
  look();
  return () => { off = true; _waiting.delete(look); };
}

/** Does the server answer at all? One question at a time, outside api(): it is about the signal, and nobody's screen. `up`: it asks the database nothing, so a busy one doesn't keep it waiting. */
let _hearing = /** @type {Promise<boolean> | null} */ (null);
export const serverAnswers = () => (_hearing ??= fetch(`${BASE}/api/health?up=1`, { signal: AbortSignal.timeout(5000) }).then(() => true, () => false).finally(() => { _hearing = null; }));
/**
 * A request got no answer. One read that failed among many that did not is that screen's to say; it is no signal
 * when the phone says so or the server's health gets no answer either. Then it is asked again until it does.
 * A read that ran out of time with the server there is a slow page, and is said as one.
 * @param {boolean} save @param {boolean} [late]  a read, out of time
 */
async function noAnswer(save, late = false) {
  if (navigator.onLine !== false && await serverAnswers()) { if (late) slowed(); return; }
  const known = signalNow().lost;
  unheard(save);
  if (known) return;
  const again = async () => { if (!signalNow().lost) return; if (await serverAnswers()) heard(); else listen(); };
  const listen = () => { /** @type {any} */ (setTimeout(again, 10_000))?.unref?.(); };
  listen();
}

/** One request, as api() describes it. @param {string} path @param {string} method @param {any} body @param {number} timeoutMs @param {any} authorize @param {boolean} [keepalive] @param {boolean} [kept] */
async function request(path, method, body, timeoutMs, authorize, keepalive = false, kept = false) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const text = body === undefined ? undefined : JSON.stringify(body);
  _reading++; _asked++;
  const sent = authorize ? null : _token, sentAt = Date.now();
  try {
    const authorization = authorize ? await authorize(text ?? "") : (sent ? `Bearer ${sent}` : null);
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(authorization ? { authorization } : {}),
      },
      body: text,
      signal: ctl.signal,
      ...(keepalive ? { keepalive: true } : {}),
    }).catch((e) => { if (sent) noAnswer(method !== "GET" && !kept, method === "GET" && ctl.signal.aborted); throw e; });
    if (sent) heard(sentAt);
    heardClock(res.headers);
    const data = await res.json().catch(() => null);
    // What the second sign-in step kept shut, kept beside the answer (secondStep.js).
    const step = stepFrom(res.headers);
    if (!res.ok) {
      const err = new ApiError(res.status, data?.error, path, data?.detail);
      // The refusal's own body (a plan's refused words, a second plan's
      // author), for the one screen that says it in words.
      err.data = data;
      // A resume credential's stale proof is answered with the server's
      // clock, which the pad signs by from then on (padKey.js).
      if (typeof data?.serverTime === "number") err.serverTime = data.serverTime;
      if (err.code === NEEDED && method !== "GET") stepRefusedAct(step);
      // Refused, or not there: his work may have been stopped since he signed in (App asks the session, db/251).
      if (sent && (res.status === 403 || res.status === 404) && path !== "/api/session" && typeof window !== "undefined") window.dispatchEvent?.(new Event("scrbrd:refused"));
      // The one place a sign-in is seen to end: the server named it, of the
      // token still held (a late answer to an older one ends nothing).
      const ending = sent && !(method !== "GET" && MAKES_A_SIGN_IN.test(path)) ? endingOf(err.status, err.code) : null;
      if (ending) {
        /** @type {any} */ (err).ending = ending; /** @type {any} */ (err).sent = sent;
        // Not yet the end where the phone has a key: api() asks it first.
        if (sent === _token && (ending === "ended" || !_key)) signInEnded(ending);
      }
      throw noteStep(err, step);
    }
    return noteStep(data, step);
  } finally {
    clearTimeout(timer);
    if (--_reading === 0) for (const f of [..._waiting]) { _waiting.delete(f); f(); }
  }
}

/**
 * ONE ANSWER PER QUESTION ON A SCREEN (demo, 4 Dec 2026). The director of
 * sport's Today made 208 requests on opening, the same read asked up to four
 * times by the parts of the screen that each wanted it (the results to
 * confirm, the summary, a side's season, one match's result), and on a small
 * server they queued behind each other: 33 seconds before the page settled.
 *
 * readShared() is a GET that the parts of a screen share: a question already
 * on its way is joined, not asked again, and one answered while the screen is
 * still opening is answered again from memory. It is the same request, with
 * the same bearer and the same path, so nothing is read that the caller was
 * not already reading, and the database still decides every answer.
 *
 * WHILE THE SCREEN IS OPENING, AND NO LONGER. A screen opens when the app
 * moves to it, signs in, or has just written (forgetReads), and it has opened
 * once no shared read has been on its way for QUIET_MS. Until then an answer
 * is kept (never past SHARE_MS): the parts that mount as the first answers
 * land (a list drawn once the fixtures arrive) are given what is already
 * known. From then on nothing kept is given, only a question already on its
 * way is joined: a sheet a person opens a moment later, or a card drawn
 * again, reads afresh and sees what changed since.
 *
 *   - Keyed by the sign-in and the path (query included): another sign-in,
 *     another question, never the same answer.
 *   - Forgotten on every write that goes through api() (before it is sent and
 *     once it answers), on a change of sign-in (setToken, resetApi), and by
 *     forgetReads(): the app calls it on a move to another page and on a role
 *     switch, so a screen opened later reads afresh.
 *   - A failure is never kept: the next ask asks again.
 *   - `fresh`: a screen's Retry or its re-read on a clock. A kept answer is
 *     not taken; a question already on its way is still joined.
 *   - Each caller gets its own copy, so a screen that changes what it was
 *     given changes nothing another screen holds.
 *
 * Signed out there is nothing to share (no bearer): it is api() as it was.
 *
 * MEMORY ONLY (review N6). What is kept is a child's data as the server gave
 * it to this sign-in: it lives in this page's memory, per token, at most
 * SHARE_MS and only while the screen opens, and it is never written anywhere
 * (no localStorage, no IndexedDB, no service-worker cache). Keep it so.
 */
export const SHARE_MS = 15000;
/** How long after the last shared read answered the screen counts as still opening. */
export const QUIET_MS = 1000;
/** @type {Map<string, {at: number | null, promise: Promise<any>}>} */
const _shared = new Map();
let _onTheWay = 0;
let _quietSince = 0;
/** Is the screen still opening: nothing has yet gone QUIET_MS without a shared read on its way since the last forget. */
let _opening = true;

/** The screen has opened: nothing kept is given again until the next forgetReads(). */
function opened() { _opening = false; _shared.clear(); for (const f of _forgetting) f(); }

/**
 * Count a shared read on its way, so the screen is known to be opening until
 * it answers. For the stores that keep their own (lib/matchCards.js).
 * @template T @param {Promise<T>} p @returns {Promise<T>}
 */
export function onTheWay(p) {
  _onTheWay++;
  const done = () => {
    _onTheWay--;
    if (_onTheWay > 0) return;
    _onTheWay = 0;
    const since = _quietSince = Date.now();
    // Still quiet QUIET_MS later: the screen has opened.
    const t = setTimeout(() => { if (_onTheWay === 0 && _quietSince === since) opened(); }, QUIET_MS);
    /** @type {any} */ (t)?.unref?.();
  };
  p.then(done, done);
  return p;
}

/**
 * May an answer given at `at` be given again: the screen still opening (a
 * shared read on its way, or the last one answered under QUIET_MS ago), and
 * the answer under SHARE_MS old.
 * @param {number} at
 */
export function stillOpening(at) {
  const now = Date.now();
  if (_opening && _onTheWay === 0 && now - _quietSince >= QUIET_MS) opened();
  return _opening && now - at < SHARE_MS;
}

/** @type {Set<() => void>} */
const _forgetting = new Set();

/** Forget every shared read: a write, a sign-in or out, a new page, a role switch. */
export function forgetReads() { _opening = true; _shared.clear(); for (const f of _forgetting) f(); }

/**
 * A store of reads kept elsewhere (lib/matchCards.js) forgets with these.
 * @param {() => void} f  @returns {() => void}  to stop
 */
export function onForgetReads(f) { _forgetting.add(f); return () => { _forgetting.delete(f); }; }

/** Its own copy, with the same step beside it. @param {any} data */
const copyOf = (data) => (data == null || typeof data !== "object" ? data
  : noteStep(typeof structuredClone === "function" ? structuredClone(data) : JSON.parse(JSON.stringify(data)), stepOf(data)));

/**
 * A GET, shared by every part of the screen that asks the same question.
 * @param {string} path  @param {{timeoutMs?: number, fresh?: boolean}} [o]
 * @returns {Promise<any>}
 */
export function readShared(path, { timeoutMs, fresh = false } = {}) {
  if (_token == null) return api(path, { timeoutMs });
  const key = `${_line}\n${path}`;
  const hit = _shared.get(key);
  if (hit && (hit.at == null || (!fresh && stillOpening(hit.at)))) return hit.promise.then(copyOf);
  /** @type {{at: number | null, promise: Promise<any>}} */
  const entry = { at: null, promise: /** @type {Promise<any>} */ (/** @type {unknown} */ (null)) };
  entry.promise = onTheWay(api(path, { timeoutMs })).then(
    (data) => { if (_shared.get(key) === entry) entry.at = Date.now(); return data; },
    (e) => { if (_shared.get(key) === entry) _shared.delete(key); throw e; });
  _shared.set(key, entry);
  return entry.promise.then(copyOf);
}

/**
 * Is there an API behind this build at all?
 *
 * A YES is remembered. A ground with no signal is NOT the same question:
 * this decides whether the app is a demo or a client, and that does not change
 * when a phone loses reception mid-over.
 *
 * A NO is not remembered (SCRBRD-078). It was, and a phone that opened the app
 * at a ground with no signal therefore decided, once, that it was a demo: when
 * the signal came back its sign-in page still offered the demo and the mock
 * accounts, and a scorer with a pad full of balls to send could only "sign in"
 * to nothing. A failed check is asked again next time; it costs one request.
 *
 * A SLOW SERVER IS NOT NO SERVER (demo, 3 Dec 2026). When the page came from
 * the API itself (same origin: VITE_API_BASE built empty, as every deployed
 * service is), there IS a server, and one three-second try was deciding
 * otherwise: on a cold or busy day health took two seconds and more, and 1 in
 * 13 sign-ins fell into the offline prototype and its mock accounts. So on the
 * same origin health is asked up to three times, eight seconds each, and a
 * health that answered at all (its database failing) is a server: sign-in then
 * fails as a failed sign-in, never as "no account, try a demo". Elsewhere (the
 * laptop prototype, a walk pointed at a dead port) one short try still decides.
 *
 * Screens that ask together share one check, so the sign-in page's two
 * questions (live? dev sign-in?) are one request, not two.
 */
const SAME_ORIGIN = BASE === "";
const HEALTH_TRIES = SAME_ORIGIN ? [8000, 8000, 8000] : [3000];
let _asking = null;

export function apiStatus() {
  if (_reachable?.live) return Promise.resolve(_reachable);
  _asking ??= askHealth().finally(() => { _asking = null; });
  return _asking;
}

async function askHealth() {
  let answered = null;
  for (let i = 0; i < HEALTH_TRIES.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1000));
    try {
      const h = await api("/api/health", { timeoutMs: HEALTH_TRIES[i] });
      if (h?.ok) { _reachable = { live: true, health: h }; return _reachable; }
      if (h && typeof h === "object" && "db" in h) answered = h;
    } catch (e) {
      // A 4xx is a host that answered and has no API (a static server): asking again changes nothing.
      if (e instanceof ApiError && e.status < 500) break;
    }
  }
  if (SAME_ORIGIN && answered) { _reachable = { live: true, health: answered }; return _reachable; }
  return { live: false, health: answered };
}

/** For tests and for signing out on a shared device. */
export function resetApi() { _token = null; _line++; noKey(); standAgain(false); _reachable = null; _asking = null; forgetReads(); }

export const apiBase = () => BASE;
