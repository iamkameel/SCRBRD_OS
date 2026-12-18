/**
 * SCRBRD — Firebase, for product analytics only.
 *
 * This project's own data — players, guardians, scores, notes — lives in
 * Postgres, behind capability + scope RLS ("the backend must remain
 * authoritative"). Firebase is not a second backend and must never become
 * one: this file wires up Analytics alone, and nothing here should gain a
 * Firestore or Auth import without deciding on purpose to keep a second copy
 * of data this project already scopes carefully in one place.
 *
 * ONE PROJECT, scrbrd-os, and it is the only Firebase this repository knows
 * about. The earlier prototypes had their own projects and their own
 * Firestore rules; none of that is inherited, referenced, or deployed to from
 * here, and nothing in this build should ever point at another project id.
 * This one starts with nothing collected.
 *
 * Firebase Analytics collects its own generic technical events (session_start
 * and the like) automatically once initialised. Nothing here calls
 * setUserId()/setUserProperties() or logs a custom event carrying a player,
 * guardian, or school identifier — that would hand Google a copy of exactly
 * the scoped data the RLS model exists to contain. Anything added later that
 * logs an app-specific event has to keep to that rule.
 *
 * THE ADDRESS IS SCRUBBED. The app's addresses carry ids (/app/players/<a
 * pupil's id>, /app/matches/<id>, #read-<id>), and gtag's own page_view sends
 * the address whole. So its automatic page_view is off (send_page_view:
 * false), and page_location, page_path, page_referrer and page_title are set
 * explicitly — on the config, as default parameters on every event ("set"),
 * and on the page_view this file logs itself — from lib/analyticsScrub.js,
 * which keeps the screen and drops the id, the query and the hash. Every
 * change of address (pushState, replaceState, Back, a hash) sets them again
 * before gtag reads it, and logs a page_view when the screen changed.
 * GA4's enhanced measurement "page changes based on browser history events"
 * must also stay off in the stream's settings: it is not a switch the page
 * can turn off, and is not needed while this file logs the page_view itself.
 *
 * NOTHING RUNS UNTIL SOMEONE SAYS SO. Analytics used to initialise at boot,
 * for every visitor — a parent, a pupil, a school evaluating the product —
 * before any of them had been asked. Its identifiers are personal
 * information under POPIA, and a child's doubly so. So the SDK is not even
 * imported until a per-device preference says yes (lib/persist.js, key
 * "analytics"; the switch is in the public home page's footer, SCRBRD-142
 * §5.3, which sets the preference and starts nothing there), which keeps ~200 KB
 * of SDK out of the chunk every visitor downloads to reach the login screen.
 * Push messaging still needs the Firebase app object and asks for it lazily.
 */
import { FIREBASE_PROJECT_CONFIG } from "./firebaseProject.js";
import { scrubForAnalytics, scrubbedPath } from "./analyticsScrub.js";

import { getPref, setPref } from "./persist.js";

const CONSENT_KEY = "analytics";

// The app object, made once, on first need — a dynamic import so firebase/app
// is a chunk that only a consenting visitor or a push subscriber fetches.
let _app = null;
export async function firebaseApp() {
  if (!_app) {
    const { initializeApp, getApps } = await import("firebase/app");
    _app = getApps()[0] ?? initializeApp(FIREBASE_PROJECT_CONFIG);
  }
  return _app;
}

/** Has this device said yes to anonymous usage analytics? Default: no. */
export async function analyticsConsented() { return (await getPref(CONSENT_KEY)) === true; }

// Analytics needs a real browser (IndexedDB, cookies) and Firebase's own
// isSupported() is how it says so — a private tab with storage blocked stays
// silent rather than throwing.
let _analytics = null;
async function enableAnalytics(load) {
  if (_analytics) return _analytics;
  try {
    const sdk = await load();
    if (!(await sdk.isSupported())) return null;
    const app = await firebaseApp();
    const here = pageParams(scrubForAnalytics(globalThis.document?.referrer));
    // Before initialising, so the SDK applies them straight after its config:
    // every event from then on, the automatic ones too, carries these.
    sdk.setDefaultEventParameters(here);
    _analytics = sdk.initializeAnalytics(app, { config: { send_page_view: false, ...here } });
    sdk.logEvent(_analytics, "page_view", here);
    watchAddress(sdk, _analytics, here);
  } catch { _analytics = null; }
  return _analytics;
}

/** What analytics may know of the page: the scrubbed address, and a title that names nothing. */
function pageParams(/** @type {string} */ referrer) {
  const page_location = scrubForAnalytics(globalThis.location?.href);
  return { page_location, page_path: scrubbedPath(page_location), page_referrer: referrer, page_title: "SCRBRD" };
}

/**
 * Every change of address, however it is made: the app's navigate(), the
 * views' own pushState/replaceState, Back, a hash. Wrapped here, before gtag
 * loads, so the scrubbed parameters are set before gtag sees the change; a
 * page_view only when the screen itself changed (a hash or a query does not).
 */
let _watching = false;
function watchAddress(sdk, analytics, first) {
  if (_watching || typeof window === "undefined" || !window.history) return;
  _watching = true;
  let last = first.page_location, ref = first.page_referrer;
  const changed = () => {
    const moved = scrubForAnalytics(window.location.href) !== last;
    if (moved) ref = last;
    const now = pageParams(ref);
    last = now.page_location;
    sdk.setDefaultEventParameters(now);
    if (moved) sdk.logEvent(analytics, "page_view", now);
  };
  for (const m of /** @type {const} */ (["pushState", "replaceState"])) {
    const native = window.history[m];
    window.history[m] = function (...args) {
      const r = native.apply(this, args);
      try { changed(); } catch { /* analytics never breaks navigation */ }
      return r;
    };
  }
  window.addEventListener("popstate", changed);
  window.addEventListener("hashchange", changed);
}

/**
 * Called once at boot. Resolves to the Analytics instance only when this device
 * consented earlier; otherwise resolves null WITHOUT loading the SDK. `load` is
 * injectable so a test can prove the SDK is not fetched without consent.
 */
export async function startAnalyticsIfConsented({ load = () => import("firebase/analytics") } = {}) {
  if (!(await analyticsConsented())) return null;
  return enableAnalytics(load);
}

/** The switch. Turning it on starts Analytics now; turning it off stops future boots from starting it. */
export async function setAnalyticsConsent(on, { load = () => import("firebase/analytics") } = {}) {
  await setPref(CONSENT_KEY, on === true);
  if (on) return enableAnalytics(load);
  // The SDK has no "unload"; the honest promise is "not on the next visit",
  // and the switch says so.
  return null;
}
