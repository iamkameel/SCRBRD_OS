/**
 * The browser protections every response carries: the API's JSON, the pages
 * it serves (the public shells, the client under SERVE_CLIENT) and, through
 * firebase.json, the same set on Firebase Hosting. security-headers.test.mjs
 * holds firebase.json to this file, and each script hash below to the inline
 * script it allows.
 *
 * ENFORCED NOW
 *   Strict-Transport-Security  a year, subdomains too: a browser that has seen
 *                              the site once never tries plain http again.
 *                              Browsers ignore it on http://localhost.
 *   X-Content-Type-Options     nosniff: a file is what its content-type says.
 *   Referrer-Policy            strict-origin-when-cross-origin: another site
 *                              is told the origin, never the path (a join
 *                              token, a match id). The public and join pages
 *                              keep their stricter no-referrer, set after
 *                              this one.
 *   X-Frame-Options            DENY, and Content-Security-Policy
 *                              frame-ancestors 'none' (frame-ancestors is
 *                              ignored in a report-only policy, so it goes in
 *                              an enforcing one of its own): nothing frames
 *                              the app, so nobody can trick a tap through it.
 *   Permissions-Policy         camera and microphone off: the app uses
 *                              neither (a scorebook photo is a file input, not
 *                              the camera API). Geolocation to the site itself
 *                              only: the practice scorer's "find me"
 *                              (lib/practice.js locate) asks for it; no frame
 *                              or other origin may.
 *
 * REPORTED ONLY, FOR NOW
 *   Content-Security-Policy-Report-Only  CSP below. The browser says what it
 *                              would have blocked and blocks nothing. To
 *                              enforce it, the same string goes out as
 *                              Content-Security-Policy (with frame-ancestors
 *                              folded in) once the walks and a week of
 *                              production show nothing it would block.
 *   Its reports go to POST /api/policy-report (policy-report.mjs): a count, and a log line at 1, 10, 100 and 1000.
 *   Never kept: the full address, query, fragment, referrer, script text, browser, caller's address, cookie or account.
 */

/** Every inline <script> the site serves, by the sha256 of its exact text. */
export const INLINE_SCRIPT_HASHES = Object.freeze({
  // The theme boot: apps/web/index.html (the app), apps/web/home.html, and the
  // public shells and not-found page (public-api.mjs THEME_BOOT), byte for byte.
  theme: "'sha256-Y+J90o4fYDPX0I6jBMB8qqN//M+p3zpsgTgj3wiSOJg='",
  // The ground display's shell: the theme boot and DISPLAY_BOOT.
  display: "'sha256-R78vzcQLJRHrRhMDSzMOqVu1l0suqkREJIoM1Pax7kM='",
  // apps/web/public/recover.html: the owner's way back in.
  recover: "'sha256-70NFSwneHX9pCGhCKsbiJlOcZ/N+LISNezcIuasO8qw='",
  // The waiting page while the server wakes (apps/web/src/ui/wakingPage.js).
  waking: "'sha256-ZHnGas1Dm+uQ4GeIKEtPPMZLtJBbaBF802jDkQlEoxI='",
});

/**
 * Inline event handlers, allowed by hash with 'unsafe-hashes'. One: the public
 * shells load the web fonts' sheet without holding up the first paint
 * (`onload="this.media='all'"`, public-api.mjs shellHtml).
 */
export const INLINE_HANDLER_HASHES = Object.freeze({
  fontsOnload: "'sha256-MhtPZXr7+LpJUY5qtMutB+qWfQtMaPccfe7QXtCcEYc='",
});

/** The Firebase project the client signs in with (apps/web/src/lib/firebaseProject.js). */
export const FIREBASE_AUTH_ORIGIN = "https://scrbrd-os.firebaseapp.com";

/** What the site loads, directive by directive. */
export const CSP_DIRECTIVES = Object.freeze([
  ["default-src", "'self'"],
  ["script-src", "'self'", ...Object.values(INLINE_SCRIPT_HASHES), "'unsafe-hashes'", ...Object.values(INLINE_HANDLER_HASHES),
    // Google sign-in: Firebase Auth loads Google's iframe library into the page.
    "https://apis.google.com",
    // Product analytics, on a device that said yes (lib/firebase.js): gtag's
    // one script. Not the host, which serves anyone's tag container (gtm.js).
    "https://www.googletagmanager.com/gtag/js"],
  // Inline style attributes and the not-found page's <style>: no script runs from a style.
  ["style-src", "'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
  ["font-src", "'self'", "https://fonts.gstatic.com", "data:"],
  // A scorebook page previewed from its blob before upload; analytics' beacon image.
  ["img-src", "'self'", "data:", "blob:", "https://www.google-analytics.com", "https://www.googletagmanager.com"],
  ["connect-src", "'self'",
    // Firebase Auth's sign-in and token refresh.
    "https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com",
    // Push: Firebase installations and the FCM registration.
    "https://firebaseinstallations.googleapis.com", "https://fcmregistrations.googleapis.com",
    // Product analytics, on a device that said yes: Firebase's config and GA4's collection.
    "https://firebase.googleapis.com", "https://www.google-analytics.com", "https://region1.google-analytics.com",
    "https://analytics.google.com",
    // The web fonts, which sw.js fetches itself to keep them for a phone with no signal.
    "https://fonts.googleapis.com", "https://fonts.gstatic.com"],
  // Firebase Auth's hidden iframe on the project's auth domain.
  ["frame-src", FIREBASE_AUTH_ORIGIN],
  ["worker-src", "'self'"],
  ["manifest-src", "'self'"],
  ["object-src", "'none'"],
  ["base-uri", "'self'"],
  ["form-action", "'self'"],
  // Where the browser says what it would have refused.
  ["report-uri", "/api/policy-report"],
]);

/** The policy as one header value. */
export const CSP = CSP_DIRECTIVES.map((d) => d.join(" ")).join("; ");

/** The enforcing policy: framing only, until CSP above is switched to enforce. */
export const CSP_ENFORCED = "frame-ancestors 'none'";

/** On every response, set before anything else so a route's own value wins. */
export const SECURITY_HEADERS = Object.freeze({
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=(self)",
  "content-security-policy": CSP_ENFORCED,
  "content-security-policy-report-only": CSP,
});

/**
 * Put the set on a response. setHeader, not writeHead: a route that writes its
 * own value for one of these (the public pages' no-referrer, the scorebook
 * page's sandbox policy) overrides it.
 * @param {import("node:http").ServerResponse} res
 */
export function setSecurityHeaders(res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
}
