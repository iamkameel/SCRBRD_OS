/**
 * POST /api/policy-report: where a browser says what the content policy
 * (security-headers.mjs, report-only) would have refused.
 *
 * Signed out, 204 whatever comes, no database. What is kept is a count, in
 * this process's memory, for each (directive, what was refused, page shape),
 * and a log line when that count is 1, 10, 100 or 1000:
 *
 *   content policy: would refuse img-src https://cdn.example.com on /app/matches/:x (seen 1)
 *
 * Every word of the line is from a list here, or is the origin that was
 * refused. Nothing else in a report is read into it or kept: not the full
 * address, its query or fragment, the page before, the script's own text, the
 * browser, the caller's address, a cookie or an account.
 */
import { isIP } from "node:net";
import { RateLimit, limitAddress } from "./public/public-api.mjs";

/** @typedef {import("node:http").IncomingMessage} IncomingMessage */
/** @typedef {import("node:http").ServerResponse} ServerResponse */
/** @typedef {{ directive: string, blocked: string, page: string }} Refused */

/** The most of a body that is read. */
export const REPORT_MAX = 8 * 1024;
/** How many different lines one server start may write; the rest are counted together. */
export const REPORT_KINDS = 200;
/** A page that breaks the policy sends one report for each thing it loads. */
export const REPORT_RATE = Object.freeze({ perMinute: 60, burst: 60 });

const TAKEN = /^application\/(csp-report|reports\+json|json)\s*(;|$)/i;
const EXTENSION = /^(chrome|moz|safari-web)-extension(:|$)/i;
const SAID_AT = new Set([1, 10, 100, 1000]);

const DIRECTIVES = new Set(["default-src", "script-src", "script-src-elem", "script-src-attr", "style-src", "style-src-elem", "style-src-attr",
  "font-src", "img-src", "media-src", "connect-src", "frame-src", "child-src", "worker-src", "manifest-src", "object-src", "base-uri", "form-action"]);
/** A browser's own words for something refused that has no address. */
const WORDS = new Set(["inline", "eval", "wasm-eval", "data", "blob", "self"]);

/** The site's own first words, and the app's second. A new page's word is added here; until then it reads :x. */
const FIRST = new Set(["app", "j", "phone", "live", "scorecard", "display", "table", "fixtures", "privacy", "me", "platform", "passport", "api",
  "home.html", "app.html", "index.html", "recover.html", "try-your-lock.html", "sw.js", "firebase-messaging-sw.js"]);
const IN_APP = new Set(["demo", "matches", "players", "teams", "grounds", "me", "platform", "passport"]);

/** @param {unknown} address @returns {URL | null} */
const urlOf = (address) => { try { return typeof address === "string" ? new URL(address) : null; } catch { return null; } };

/**
 * The page, as a shape: a word on the list where the list expects it, and :x
 * for everything else, so an id, a token or a name can't be in it.
 * @param {unknown} address
 */
export function pageShape(address) {
  const u = urlOf(address);
  if (!u || !/^https?:$/.test(u.protocol)) return ":x";
  const segs = u.pathname.split("/").filter(Boolean).slice(0, 4);
  return `/${segs.map((s, i) => ((i === 0 && FIRST.has(s)) || (i === 1 && segs[0] === "app" && IN_APP.has(s)) ? s : ":x")).join("/")}`;
}

/** What was refused: its origin, "self" for the page's own, or the browser's word. @param {unknown} blocked @param {unknown} page */
export function blockedWord(blocked, page) {
  if (typeof blocked === "string" && WORDS.has(blocked)) return blocked;
  const u = urlOf(blocked);
  if (u?.protocol === "data:" || u?.protocol === "blob:") return u.protocol.slice(0, -1);
  if (!u || !/^(https?|wss?):$/.test(u.protocol)) return "other";
  if (u.origin === urlOf(page)?.origin) return "self";
  if (isIP(u.hostname.replace(/^\[|\]$/g, ""))) return "an address by number";
  return u.origin.length <= 100 ? u.origin : "other";
}

/**
 * The policy reports in a body, in either form a browser sends; none for
 * anything else, and none for what a browser extension did to the page.
 * @param {Buffer} raw @returns {Refused[]}
 */
export function reportsIn(raw) {
  /** @type {any} */ let body;
  try { body = JSON.parse(raw.toString("utf8")); } catch { return []; }
  /** @type {Refused[]} */
  const out = [];
  for (const r of Array.isArray(body) ? body : [body]) {
    const old = r?.["csp-report"], now = r?.type === "csp-violation" ? r.body : null;
    const [asked, blocked, page, source] = old
      ? [old["effective-directive"] || old["violated-directive"], old["blocked-uri"], old["document-uri"], old["source-file"]]
      : [now?.effectiveDirective, now?.blockedURL, now?.documentURL, now?.sourceFile];
    const directive = typeof asked === "string" ? asked.split(" ")[0] : "";
    if (!DIRECTIVES.has(directive) || [blocked, source].some((x) => typeof x === "string" && EXTENSION.test(x))) continue;
    out.push({ directive, blocked: blockedWord(blocked, page), page: pageShape(page) });
  }
  return out;
}

/** The body up to REPORT_MAX, or null: larger, or the caller went away. @param {IncomingMessage} req @returns {Promise<Buffer | null>} */
const bodyOf = (req) => new Promise((done) => {
  /** @type {Buffer[]} */ const chunks = [];
  let size = 0;
  req.on("data", (/** @type {Buffer} */ c) => {
    size += c.length;
    if (size > REPORT_MAX) { req.pause(); done(null); } else chunks.push(c);
  });
  req.on("end", () => done(Buffer.concat(chunks)));
  req.on("error", () => done(null));
  req.on("close", () => done(null));
});

/**
 * The route. One for the life of the server: the counts and the limit are its memory.
 * @param {{ trustProxyHops?: number, production?: boolean, now?: () => number, log?: (line: string) => void }} [deps]
 * @returns {(req: IncomingMessage, res: ServerResponse) => Promise<void>}
 */
export function policyReports({ trustProxyHops = 0, production = process.env.NODE_ENV === "production", now = Date.now, log = (l) => console.log(l) } = {}) {
  const limit = new RateLimit(now, REPORT_RATE);
  /** @type {Map<string, number>} */
  const seen = new Map();
  let others = 0;
  const count = (/** @type {Refused} */ r) => {
    const what = `${r.directive} ${r.blocked} on ${r.page}`;
    const known = seen.has(what) || seen.size < REPORT_KINDS;
    const n = known ? (seen.get(what) ?? 0) + 1 : ++others;
    if (known) seen.set(what, n);
    if (SAID_AT.has(n)) log(`content policy: would refuse ${known ? what : `others, past ${REPORT_KINDS} kinds`} (seen ${n})`);
  };
  return async (req, res) => {
    // An address that can't be trusted shares one limit: a report not taken locks nobody out.
    const may = !limit.take(limitAddress(req, trustProxyHops, production) ?? "everyone")
      && TAKEN.test(req.headers["content-type"] ?? "") && !(Number(req.headers["content-length"]) > REPORT_MAX);
    const raw = may ? await bodyOf(req) : null;
    // A body left unread ends the connection with the answer.
    res.writeHead(204, raw ? {} : { connection: "close" });
    res.end();
    if (raw) for (const r of reportsIn(raw)) count(r);
  };
}
