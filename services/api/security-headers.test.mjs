// The browser protections (security-headers.mjs): each header present with
// its value, every inline script the site serves allowed by a hash that is
// still its own, and firebase.json carrying the same set. The live check, on
// the running server's answers, is tools/smoke-browser-csp.mjs.
import { wakingPage } from "../../apps/web/src/ui/wakingPage.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  SECURITY_HEADERS, CSP, CSP_ENFORCED, CSP_DIRECTIVES, INLINE_SCRIPT_HASHES, INLINE_HANDLER_HASHES,
  FIREBASE_AUTH_ORIGIN, setSecurityHeaders,
} from "./security-headers.mjs";
import { shellHtml, NOT_FOUND_HTML, NOT_AVAILABLE_HTML } from "./public/public-api.mjs";
import { FIREBASE_PROJECT_CONFIG } from "../../apps/web/src/lib/firebaseProject.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passes = 0, fails = 0;
/** @param {string} label @param {unknown} cond @param {unknown} [detail] */
const ok = (label, cond, detail = "") => {
  console.log(`${cond ? "✓" : "✗"} ${label}${cond || !detail ? "" : `\n    ${String(detail)}`}`);
  if (cond) passes++; else fails++;
};
const sha = (/** @type {string} */ s) => `'sha256-${createHash("sha256").update(s, "utf8").digest("base64")}'`;
/** The text of each inline (no src) <script>, exactly as the browser hashes it. @param {string} html */
const inlineScripts = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
/** Each inline event handler's text. @param {string} html */
const inlineHandlers = (html) => [...html.matchAll(/\son[a-z]+="([^"]*)"/gi)].map((m) => m[1]);
const read = (/** @type {string} */ p) => readFileSync(join(ROOT, p), "utf8");

// ── Each header, and its value ──────────────────────────────────
const set = /** @type {Record<string, string>} */ ({});
setSecurityHeaders(/** @type {any} */ ({ setHeader: (/** @type {string} */ k, /** @type {string} */ v) => { set[k.toLowerCase()] = v; } }));
ok("HSTS: a year, subdomains too", set["strict-transport-security"] === "max-age=31536000; includeSubDomains");
ok("nosniff", set["x-content-type-options"] === "nosniff");
ok("Referrer-Policy strict-origin-when-cross-origin", set["referrer-policy"] === "strict-origin-when-cross-origin");
ok("X-Frame-Options DENY", set["x-frame-options"] === "DENY");
ok("an enforcing CSP that refuses every frame", set["content-security-policy"] === "frame-ancestors 'none'" && CSP_ENFORCED === "frame-ancestors 'none'");
ok("Permissions-Policy turns off camera and microphone, and keeps geolocation to the site itself",
   set["permissions-policy"] === "camera=(), microphone=(), geolocation=(self)");
ok("the CSP goes out report-only", set["content-security-policy-report-only"] === CSP);
ok("...and nothing else is set", Object.keys(set).length === 7);

// ── The report-only policy ──────────────────────────────────────
const directive = (/** @type {string} */ name) => CSP_DIRECTIVES.find((d) => d[0] === name)?.slice(1) ?? [];
ok("default-src is the site's own origin", directive("default-src").join(" ") === "'self'");
ok("no script from anywhere by 'unsafe-inline' or eval",
   !/unsafe-inline|unsafe-eval|wasm-unsafe-eval/.test(directive("script-src").join(" ")));
ok("no plugin, no <base> elsewhere, no form posted elsewhere",
   directive("object-src").join(" ") === "'none'" && directive("base-uri").join(" ") === "'self'"
   && directive("form-action").join(" ") === "'self'");
ok("what it would refuse is reported to the server's own door, on whichever origin served the page", directive("report-uri").join(" ") === "/api/policy-report");
const swFonts = readFileSync(new URL("../../apps/web/public/sw.js", import.meta.url), "utf8").match(/const FONTS = new Set\(\[([^\]]+)\]/)?.[1].match(/https:[^"]+/g) ?? [];
ok("the fonts sw.js fetches to keep for no signal are among what may be fetched", swFonts.length === 2 && swFonts.every((x) => directive("connect-src").includes(x)));
ok("frame-ancestors is not in the report-only policy (browsers ignore it there)", !/frame-ancestors/.test(CSP));
ok("no wildcard source anywhere", !/(^|\s)(\*|https:|http:)(\s|;|$)/.test(CSP) && !/\*\./.test(CSP));
const scriptSrc = directive("script-src");
ok("Google's shared script hosts are allowed by path, never whole",
   !scriptSrc.some((x) => /^https:\/\/www\.(gstatic|googletagmanager)\.com\/?$/.test(x))
   && scriptSrc.includes("https://www.googletagmanager.com/gtag/js"));
/** Would script-src allow this URL? A source ending in / allows its path and below; any other path, that path exactly. @param {string} url */
const scriptAllowed = (url) => { const u = new URL(url); return scriptSrc.some((x) => {
  if (!/^https:\/\//.test(x)) return false;
  const a = new URL(x);
  return a.origin === u.origin && (a.pathname === "/" || (a.pathname.endsWith("/") ? u.pathname.startsWith(a.pathname) : u.pathname === a.pathname));
}); };
const swImports = read("apps/web/public/firebase-messaging-sw.js").match(/\bimportScripts\b/g) ?? [];
ok("the push worker imports no script, and Firebase's script host is not allowed", swImports.length === 0 && !scriptAllowed("https://www.gstatic.com/firebasejs/12.18.0/firebase-app-compat.js"));
ok("push reaches the two Firebase services a registration needs, from the page", ["https://firebaseinstallations.googleapis.com", "https://fcmregistrations.googleapis.com"].every((h) => directive("connect-src").includes(h)));
ok("consented analytics' gtag script is allowed", scriptAllowed("https://www.googletagmanager.com/gtag/js?id=G-TEST"));
ok("...but not another tag container on the same host", !scriptAllowed("https://www.googletagmanager.com/gtm.js?id=GTM-OTHER"));
ok("Google sign-in's iframe is the project's own auth domain",
   FIREBASE_AUTH_ORIGIN === `https://${FIREBASE_PROJECT_CONFIG.authDomain}` && directive("frame-src").join(" ") === FIREBASE_AUTH_ORIGIN);

// ── Every inline script, by its hash ────────────────────────────
const header = { homeLabel: "Hilton College 1XI", awayLabel: "Michaelhouse 1XI", scores: [] };
/** @type {Record<string, string>} */
const pages = {
  "apps/web/index.html": read("apps/web/index.html"),
  "apps/web/home.html": read("apps/web/home.html"),
  "apps/web/public/recover.html": read("apps/web/public/recover.html"),
  "apps/web/public/try-your-lock.html": read("apps/web/public/try-your-lock.html"),
  "the waiting page": wakingPage(),
  "the live shell": shellHtml({ view: "live", matchId: "m", header }),
  "the scorecard shell": shellHtml({ view: "scorecard", matchId: "m", header }),
  "the ground display's shell": shellHtml({ view: "display", matchId: "m", header }),
  "the not-found page": NOT_FOUND_HTML,
  "the not-available page": NOT_AVAILABLE_HTML,
};
const allowed = new Set(directive("script-src"));
/** @type {Set<string>} */
const used = new Set();
for (const [name, html] of Object.entries(pages)) {
  const scripts = inlineScripts(html);
  ok(`${name}: each inline script is allowed by its hash`, scripts.every((s) => allowed.has(sha(s))),
     scripts.map(sha).filter((h) => !allowed.has(h)).join(" "));
  for (const s of scripts) used.add(sha(s));
  const handlers = inlineHandlers(html);
  ok(`${name}: each inline handler is allowed by its hash`, handlers.every((s) => allowed.has(sha(s))),
     handlers.map(sha).filter((h) => !allowed.has(h)).join(" "));
  for (const s of handlers) used.add(sha(s));
}
for (const [what, h] of Object.entries({ ...INLINE_SCRIPT_HASHES, ...INLINE_HANDLER_HASHES }))
  ok(`the hash named ${what} still allows a script the site serves`, used.has(h));
ok("'unsafe-hashes' is there for the handler, and no handler goes without its hash",
   allowed.has("'unsafe-hashes'") && Object.values(INLINE_HANDLER_HASHES).every((h) => allowed.has(h)));

// ── firebase.json: the same set on Hosting ──────────────────────
const firebase = JSON.parse(read("firebase.json"));
/** @type {{source?: string, regex?: string, headers: {key: string, value: string}[]}[]} */
const rules = firebase.hosting.headers;
/** A Hosting glob as a RegExp: **, *, and @(a|b), the forms firebase.json uses. @param {string} glob */
const globRe = (glob) => new RegExp(`^${glob.replace(/[.+^${}[\]\\]/g, "\\$&").replace(/@\(([^)]*)\)/g, "($1)")
  .split("**").map((part) => part.replace(/\*/g, "[^/]*")).join(".*")}$`);
/** Does a header rule cover this path? @param {(typeof rules)[number]} r @param {string} path */
const covers = (r, path) => (r.regex !== undefined ? new RegExp(r.regex).test(path) : globRe(/** @type {string} */ (r.source)).test(path));
const all = rules[0];
ok("firebase.json's first header rule is the security set, so a later, narrower rule's value wins",
   !!all && all.headers.some((h) => h.key.toLowerCase() === "strict-transport-security"));
ok("...and it covers every path of the site", ["/", "/app", "/app/x", "/privacy", "/home.html", "/assets/a.js", "/sw.js",
  "/firebase-messaging-sw.js", "/live/m", "/display/m", "/j/t", "/api/health", "/_x", "/__x"].every((p) => covers(all, p)));
ok("...in RE2's syntax, which Hosting uses (no lookaround)", all.regex === undefined || !/\(\?[=!<]/.test(all.regex));
// Firebase's reserved paths serve the sign-in iframe that the app frames
// (/__/auth/iframe): a DENY or frame-ancestors 'none' there ends Google sign-in.
const RESERVED = ["/__/auth/iframe", "/__/auth/handler", "/__/auth/iframe.js", "/__/auth/experiments.js", "/__/firebase/init.js", "/__/firebase/init.json"];
const onReserved = rules.filter((r) => RESERVED.some((p) => covers(r, p)));
ok("no header rule covers Firebase's reserved paths (/__/)", onReserved.length === 0,
   onReserved.map((r) => r.source ?? r.regex).join(" "));
const fb = Object.fromEntries((all?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value]));
ok("...carrying exactly security-headers.mjs's set",
   JSON.stringify(Object.entries(fb).sort()) === JSON.stringify(Object.entries(SECURITY_HEADERS).sort()));
const later = (/** @type {string} */ source) => rules.slice(1).find((r) => r.source === source)?.headers
  .find((h) => h.key.toLowerCase() === "referrer-policy")?.value;
ok("the join page keeps no-referrer on Hosting", later("/j/**") === "no-referrer");
ok("and so does the page a parent's code opens on a boy's phone", later("/phone") === "no-referrer");
ok("the public shells keep no-referrer on Hosting", later("/@(live|scorecard|display|table|fixtures)/**") === "no-referrer");

console.log(`\nSECURITY HEADERS: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
