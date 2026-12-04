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

// `window.__SCRBRD_API_BASE__` lets a test point a BUILT bundle at a server on
// an arbitrary port without rebuilding it. It is read once, at module load,
// and only as a fallback behind the build-time variable — so a deployed build
// with VITE_API_BASE set cannot be redirected by anything on the page.
// `import.meta.env` is Vite's, and it is UNDEFINED under plain node — which
// this module now reaches, because rbac/index.js imports signedIn() from here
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
// The one exception is narrow and is not this token (SCRBRD-078): a live
// pad's resume credential, padKey.js — one match, one device, five routes,
// until midnight, held with a key the page can use but never read. A reload
// keeps the pad scoring; it does not keep anybody signed in.
let _token = null;
let _reachable = null;   // null = not yet asked

export function setToken(t) { _token = t || null; }
export function getToken() { return _token; }
export function signedIn() { return _token != null; }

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
 */
export async function api(path, { method = "GET", body, timeoutMs, authorize } = {}) {
  // A pad's signed request (padKey.js) keeps the ten seconds it always had.
  if (timeoutMs == null) timeoutMs = method === "GET" && !authorize ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const text = body === undefined ? undefined : JSON.stringify(body);
  try {
    const authorization = authorize ? await authorize(text ?? "") : (_token ? `Bearer ${_token}` : null);
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(authorization ? { authorization } : {}),
      },
      body: text,
      signal: ctl.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new ApiError(res.status, data?.error, path, data?.detail);
      // The refusal's own body (a plan's refused words, a second plan's
      // author), for the one screen that says it in words.
      err.data = data;
      // A resume credential's stale proof is answered with the server's
      // clock, which the pad signs by from then on (padKey.js).
      if (typeof data?.serverTime === "number") err.serverTime = data.serverTime;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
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
export function resetApi() { _token = null; _reachable = null; _asking = null; }

export const apiBase = () => BASE;
