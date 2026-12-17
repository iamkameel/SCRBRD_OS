// The browser protections (security-headers.mjs): each header present with
// its value, every inline script the site serves allowed by a hash that is
// still its own, and firebase.json carrying the same set. The live check, on
// the running server's answers, is tools/smoke-browser-csp.mjs.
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
ok("frame-ancestors is not in the report-only policy (browsers ignore it there)", !/frame-ancestors/.test(CSP));
ok("no wildcard source anywhere", !/(^|\s)(\*|https:|http:)(\s|;|$)/.test(CSP) && !/\*\./.test(CSP));
ok("Google sign-in's iframe is the project's own auth domain",
   FIREBASE_AUTH_ORIGIN === `https://${FIREBASE_PROJECT_CONFIG.authDomain}` && directive("frame-src").join(" ") === FIREBASE_AUTH_ORIGIN);

// ── Every inline script, by its hash ────────────────────────────
const header = { homeLabel: "Hilton College 1XI", awayLabel: "Michaelhouse 1XI", scores: [] };
/** @type {Record<string, string>} */
const pages = {
  "apps/web/index.html": read("apps/web/index.html"),
  "apps/web/home.html": read("apps/web/home.html"),
  "apps/web/public/recover.html": read("apps/web/public/recover.html"),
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
/** @type {{source: string, headers: {key: string, value: string}[]}[]} */
const rules = firebase.hosting.headers;
const all = rules.find((r) => r.source === "**");
ok("firebase.json has a rule for every path", !!all);
ok("...and it is the first, so a later, narrower rule's value wins",
   rules[0] === all);
const fb = Object.fromEntries((all?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value]));
ok("...carrying exactly security-headers.mjs's set",
   JSON.stringify(Object.entries(fb).sort()) === JSON.stringify(Object.entries(SECURITY_HEADERS).sort()));
const later = (/** @type {string} */ source) => rules.slice(1).find((r) => r.source === source)?.headers
  .find((h) => h.key.toLowerCase() === "referrer-policy")?.value;
ok("the join page keeps no-referrer on Hosting", later("/j/**") === "no-referrer");
ok("the public shells keep no-referrer on Hosting", later("/@(live|scorecard|display|table|fixtures)/**") === "no-referrer");

console.log(`\nSECURITY HEADERS: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
