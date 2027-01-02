/**
 * SCRBRD — the signed-out pages (SCRBRD-083 phase 1).
 *
 * docs/design/SCRBRD-083_public_pages.md §2. Every route here runs as the
 * ANONYMOUS principal whatever the request carries: an Authorization header,
 * a staff token, a pad credential — none of it is read, so a signed-in coach
 * who opens a public link sees exactly what a stranger sees, byte for byte
 * (§2.1). Anonymous, every row-level policy in db/ denies, and the only data
 * reachable is what db/59's public_*() functions return: the header, the
 * log, the people the log names (for the formatter, never sent), and the
 * team's shot sectors. redact.mjs applies the rule to the log before
 * anything is serialised.
 *
 *   GET /api/public/matches/:id           the header (team level)
 *   GET /api/public/matches/:id/log       the redacted log (?since=seq)
 *   GET /api/public/matches/:id/shots     the team's sectors (L7)
 *   GET /api/public/matches/:id/par       par and pressure for the innings in play
 *                                         (SCRBRD-133 G2, db/88): the ground's par at
 *                                         this point and its track, the DLS par after
 *                                         rain in a chase, the required rate's trend.
 *                                         Team figures; never a name, a cell or a
 *                                         resource (parLeaks() holds the shape)
 *   GET /api/public/live                  the home page's strip (SCRBRD-142, db/82):
 *                                         today's fixtures of the schools that list,
 *                                         each published by a listing school —
 *                                         team facts, no ground, no boy (§2.2)
 *   GET /api/public/news                  the home page's news (SCRBRD-142 §3, db/83):
 *                                         posts a listing school's publisher approved —
 *                                         school, side, title, words, date; no author
 *   GET /api/public/competitions/:id/standings  a published competition's table
 *                                         (SCRBRD-114 phase 3a, db/69): sides and
 *                                         figures, never a boy, never a reason (A1)
 *   GET /live/:id, /scorecard/:id         the HTML shells (noindex; OG title)
 *   GET /live/:id/commentary, …/partnerships, …/analytics, …/details
 *                                         the live shell again, the page on that tab (CRI-1.3)
 *   GET /display/:id                      the ground display's shell (SCRBRD-133 G1):
 *                                         the same public bundle, its own lazy
 *                                         chunk, reading exactly the three reads
 *                                         above — no credential, nothing more
 *   GET /table/:id, /fixtures/:id         phase 2: answered as not found
 *
 * OFF UNTIL SWITCHED ON. `enabled` comes from PUBLIC_PAGES=on (server.mjs);
 * off, every one of these paths is the same 404 an unknown fixture gets,
 * because go-live waits on the information officer's written confirmation
 * of PUBLIC_DATA.md (the design's phase 1 "before live").
 *
 * AND THE IN-APP SWITCH (PLATFORM_CONTROLS §4.4, D16; db/179). With the
 * variable on, every request also asks `inApp` — platform_public_on(), the
 * platform's switch — through publicSwitch(): one read shared by every
 * request, held SWITCH_TTL_MS, and read as OFF when the database errs or
 * does not answer within SWITCH_READ_MS (fail closed; the failure is held
 * only SWITCH_FAIL_TTL_MS). Both must say on. Switched off in the app, every
 * public path answers 404 with one line instead of the not-found body: the
 * JSON {"error":"not_available"}, the shells "Not available right now."
 * (§5: the pavilion screen shows that line, and the public is owed no
 * reason). The same answer for every path, so it says nothing about any
 * fixture. A change through the platform's own route forgets the held answer
 * before it replies (`switchChanged()`), and db/179's trigger tells every
 * other instance through the same LISTEN, so a switch takes effect on the
 * next request with no restart.
 *
 * NOT FOUND IS ONE ANSWER. An unpublished fixture, a fixture that does not
 * exist, an id that is not a uuid and a switched-off deployment all get the
 * same status, the same headers and the same body (principle 10).
 *
 * CACHING (§2.6). Each read is cached per fixture for 5 s while it is live and
 * 60 s otherwise (doubled while one fixture takes more than HOT_PER_MINUTE
 * requests a minute, except the log, which carries labels: cacheTtl()), and dropped at once when db/59's triggers say something
 * it depends on changed (LISTEN public_data_changed): a withdrawn consent, a
 * never-public mark, a names-off switch, a publication, a guardian link, a
 * surname. If the LISTEN connection is down the TTL is the ceiling, and on
 * reconnecting everything is dropped (a notification may have been missed).
 * The notification is asynchronous: it reaches this process on the LISTEN
 * connection whenever the listening backend sends it, which under load is
 * after the writer's own request has been answered. So a change made through
 * this API's own routes (a side published or withdrawn) also calls
 * `changed()` once it has committed and before it answers, and the next read
 * in this process is never the old entry (publication-api.mjs).
 * At the edge: `no-store` on the log (it carries labels) and on every 404,
 * 429 and shell; `public, max-age=30` on the header, the sectors and the
 * news, which are team facts.
 *
 * RATE LIMIT (§2.8). A token bucket per client address: 360 a minute, bursts
 * of 60, then 429 with Retry-After. SCRBRD-133 A4: a pavilion's phones share
 * the school's one address, and the ground display polls the log every 5 s
 * from the same one — the display ~13 a minute (a log read every 5 s, the
 * header every 60 s), each phone on /live 8 (header and log every 15 s). The
 * 120/30 this started at carried the display and 13 phones; 360/60 carries
 * the display and 43, and 19 phones opening the page in the same second
 * (3 requests each). The cache, not this, protects the database: a fixture's
 * reads are one query per part per TTL however many ask (public.test.mjs
 * holds the arithmetic). The address is the socket's, or — behind
 * `trustProxyHops` proxies that append to X-Forwarded-For (Cloud Run, Render,
 * Firebase Hosting) — the one that many hops from the right, which a client
 * cannot forge by sending its own header.
 *
 * No access log row is written (there is no principal to log against) and
 * nothing is counted per page (§9 Q8, decided no).
 */
import pg from "pg";
import { isIP } from "node:net";
import { ANON, withPrincipal } from "../auth/auth.mjs";
import { dbConfig } from "../db-tls.mjs";
import { ROBOTS } from "@scrbrd/policy/public";
import { projectLog } from "./redact.mjs";
import { resultFromRow, resultWords, parReport, formatKind, dlsTable, DLS_STATUS, PAR_AT_LABEL, PAR_AT_METHOD, PAR_TRACK, RRR_TREND } from "@scrbrd/scoring";
import { safeErr } from "../log-safe.mjs";
/** @import { IncomingMessage, ServerResponse } from "node:http" */
/** @import { Pool, Db } from "../api-types.mjs" */
/** @import { PublicLog, PersonRow, LogRow } from "./redact.mjs" */

export const LIVE_TTL_MS = 5_000;
export const SETTLED_TTL_MS = 60_000;
export const HOT_PER_MINUTE = 2_000;

/**
 * How long one cached part lives: 5 s while the fixture is live, 60 s
 * otherwise, doubled while the fixture is hot — EXCEPT a part that carries a
 * label (a child's initial and surname: the log's `people`). That is never
 * doubled, so with the listener down a name switched off is gone within 60 s,
 * the ceiling 083 §2.6 accepted (PUBLIC_BY_TERMS §2.4 and must-never 11,
 * slice 2). Team facts may still double.
 * @param {{status?: string, hot: boolean, labelled: boolean}} part
 * @returns {number} milliseconds
 */
export function cacheTtl({ status, hot, labelled }) {
  return (status === "live" ? LIVE_TTL_MS : SETTLED_TTL_MS) * (hot && !labelled ? 2 : 1);
}
export const RATE = Object.freeze({ perMinute: 360, burst: 60 });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API = /^\/api\/public\/matches\/([^/]+)(\/log|\/shots|\/par)?$/;
/** The home page's strip (SCRBRD-142 §2.2): the one public read with no id. */
const LIVE = "/api/public/live";
/** Its one cache entry, under a key no fixture id can be. */
export const LIVE_KEY = "live";
/**
 * At the edge: ten seconds (D14). Team facts with no label, so the edge may
 * hold them; a withdrawn publication still 404s the match page — where the
 * names are, `no-store` — on the next request.
 */
export const LIVE_EDGE = "public, max-age=10";
/** The home page's news (SCRBRD-142 §3.2): the second public read with no id. */
const NEWS = "/api/public/news";
/** Its one cache entry, under a key no fixture id can be. */
export const NEWS_KEY = "news";
/** How many posts the home page is sent: the five it shows (§3.5). */
export const NEWS_LIMIT = 5;
/** A published competition's table (SCRBRD-114 phase 3a). */
const STANDINGS = /^\/api\/public\/competitions\/([^/]+)\/standings$/;
/**
 * The shells, and the live page's tabs (CRI-1.3, apps/web/src/lib/matchTabs.js
 * PUBLIC_LIVE_TABS): /live/:id/commentary and the like are the same live shell,
 * the page reading its tab from the address. A tab after any other shell is
 * the same not found an unknown fixture gets.
 */
const SHELL = /^\/(live|scorecard|display|table|fixtures)\/([^/]+)(?:\/(commentary|partnerships|analytics|details))?$/;
/**
 * The shells served: phase 1's two and the ground display (SCRBRD-133 G1, D1,
 * D2: on exactly when the live page is — the fixture published, read as
 * nobody); the other two answer not found until phase 2.
 */
const SERVED_SHELLS = new Set(["live", "scorecard", "display"]);

/** Is this a path the public router answers (on or off)? @param {string} path */
export const isPublicPath = (path) => path.startsWith("/api/public/") || SHELL.test(path);

// ── Headers ─────────────────────────────────────────────────────

/** Every public response carries these (D1, §2.7). */
export const PUBLIC_HEADERS = Object.freeze({
  "x-robots-tag": ROBOTS,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
});
/** The shells say nofollow too, as the robots meta in them does. */
const SHELL_ROBOTS = `${ROBOTS}, nofollow`;
export const NO_STORE = "no-store";
export const TEAM_LEVEL = "public, max-age=30";

/** The one not-found body, for every reason a public read has nothing. */
export const NOT_FOUND = JSON.stringify({ error: "not_found" });
/** Every public path while the platform has switched the pages off in the app (§4.4). */
export const NOT_AVAILABLE = JSON.stringify({ error: "not_available" });
/** A public path that cannot be answered now: the database, or the platform's switch unread (K6). */
export const UNAVAILABLE = JSON.stringify({ error: "unavailable" });

// ── The in-app switch (PLATFORM_CONTROLS §4.4, db/179) ─────────────

/** How long one answer of the in-app switch is held. */
export const SWITCH_TTL_MS = 5_000;
/** How long a failed read is held as off before the database is asked again. */
export const SWITCH_FAIL_TTL_MS = 1_000;
/** A read slower than this is a failure: off. */
export const SWITCH_READ_MS = 2_000;

/**
 * What the platform's switch says: "on"; "off" (it says off, or there is no
 * row); or "unreadable" (the database erred or did not answer in time). Only
 * "on" serves anything (Kameel, 2 Dec 2026, K6: fail closed, but tell an
 * outage from a decision).
 * @typedef {"on" | "off" | "unreadable"} SwitchState
 */

/**
 * The platform's switch, read once for every request in a few seconds and
 * FAILING CLOSED: only an answer of exactly `true` is on; an error, or no
 * answer within `readMs`, is "unreadable", which serves nothing either. One
 * read at a time; requests meanwhile wait on it. `forget()` drops what is
 * held (a change through this process, or another instance's notification),
 * and a read already under way when it is called is not held afterwards, nor
 * answered to any request that arrives after it.
 *
 * THE CLOCK IS MONOTONIC by default (performance.now()): a wall clock stepped
 * back cannot stretch a held answer. A clock that is injected and goes back
 * anyway drops what is held, and the switch is asked again.
 * @param {{read: () => Promise<boolean>, now?: () => number, ttlMs?: number, failTtlMs?: number, readMs?: number}} o
 */
export function publicSwitch({ read, now = () => performance.now(), ttlMs = SWITCH_TTL_MS, failTtlMs = SWITCH_FAIL_TTL_MS, readMs = SWITCH_READ_MS }) {
  /** @type {{state: SwitchState, at: number, until: number} | null} */
  let held = null;
  /** @type {Promise<SwitchState> | null} */
  let inflight = null;
  let gen = 0;
  /** What is held and still good, or null. */
  const fresh = () => {
    if (!held) return null;
    const t = now();
    return t >= held.at && t < held.until ? held.state : null;
  };
  const ask = () => {
    const g = gen;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), readMs); });
    const p = (async () => {
      /** @type {SwitchState} */
      let state = "unreadable";
      let ttl = failTtlMs;
      try {
        const got = await Promise.race([Promise.resolve().then(read), late]);
        if (got !== "late") { state = got === true ? "on" : "off"; ttl = ttlMs; }
      } catch { /* unreadable: the database could not answer */ }
      clearTimeout(timer);
      if (g === gen) { const at = now(); held = { state, at, until: at + ttl }; }
      return state;
    })();
    inflight = p;
    p.finally(() => { if (inflight === p) inflight = null; });
    return p;
  };
  /** @returns {Promise<SwitchState>} */
  const state = async () => fresh() ?? inflight ?? ask();
  return {
    /** What the switch says now: "on" | "off" | "unreadable". Never throws. */
    state,
    /** Are the pages on, as far as the platform's switch says? Never throws. */
    on: async () => (await state()) === "on",
    /** What is held now, or null: never waits on a read. */
    peek: () => fresh(),
    forget: () => { gen++; held = null; inflight = null; },
  };
}

/**
 * platform_public_on() (db/179), as the application role with nobody's
 * identity: a definer that answers one boolean.
 * @param {Pool} pool
 */
export const readPlatformPublicOn = async (pool) =>
  (await pool.query("select platform_public_on() as on")).rows[0]?.on === true;

// ── The cache ───────────────────────────────────────────────────

/**
 * @template T
 * @typedef {{value: T, at: number, ttl: number}} Held
 */
/**
 * One fixture's cached answers, and what they depend on.
 * @typedef {object} Entry
 * @property {Held<any> | undefined} [header]
 * @property {Held<any> | undefined} [log]      a PublicLog
 * @property {Held<any> | undefined} [shots]
 * @property {Held<any> | undefined} [standings]  a competition's table, keyed by its id
 * @property {Held<any> | undefined} [live]  the home page's list, under LIVE_KEY
 * @property {Held<any> | undefined} [sides]  under LIVE_KEY: each listed fixture's two schools, by code (db/160's filter)
 * @property {Held<any> | undefined} [news]  the home page's news, under NEWS_KEY
 * @property {Held<any> | undefined} [parInputs]  the ground's par and the DLS table (db/88), server-side only
 * @property {Held<any> | undefined} [par]  the par report, with the log's `last` it was made from
 * @property {Set<string>} players   the real player ids its log names
 * @property {Map<string, Promise<any>>} inflight
 */

/**
 * How many fixtures the cache holds at once. A request for any well-formed
 * id makes an entry (a "not found" is cached like an answer, so a missing
 * fixture and an unpublished one cost the same), so without a bound a script
 * walking random ids from many addresses would grow it without end. The
 * oldest entry goes first; a school's busy Saturday is a few hundred.
 */
export const MAX_ENTRIES = 5_000;

/**
 * The per-fixture cache. `drop()` is what a notification calls.
 */
export class PublicCache {
  /** @param {() => number} now @param {number} [max] */
  constructor(now, max = MAX_ENTRIES) {
    this.now = now;
    this.max = max;
    /** @type {Map<string, Entry>} */
    this.entries = new Map();
    /** @type {Map<string, number>} requests this minute, per fixture */
    this.hits = new Map();
    this.minute = -1;
  }

  /** @param {string} matchId @returns {Entry} */
  entry(matchId) {
    let e = this.entries.get(matchId);
    if (!e) {
      e = { players: new Set(), inflight: new Map() };
      this.entries.set(matchId, e);
      // A Map iterates in insertion order: the first key is the oldest.
      while (this.entries.size > this.max) this.entries.delete(/** @type {string} */ (this.entries.keys().next().value));
    }
    return e;
  }

  /** Count a request for a fixture; true while it is hot. @param {string} matchId */
  hit(matchId) {
    const minute = Math.floor(this.now() / 60_000);
    // One minute's counts at a time, so the map never outlives the minute.
    if (minute !== this.minute) { this.hits.clear(); this.minute = minute; }
    const n = (this.hits.get(matchId) ?? 0) + 1;
    this.hits.set(matchId, n);
    return n > HOT_PER_MINUTE;
  }

  /**
   * The cached answer for `part`, or a fresh one from `load()` — one load at
   * a time per fixture and part, however many requests arrive together.
   * @template T
   * @param {string} matchId @param {"header" | "log" | "shots" | "standings" | "live" | "sides" | "news" | "parInputs" | "par"} part
   * @param {number} ttl @param {() => Promise<T>} load
   * @returns {Promise<T>}
   */
  async get(matchId, part, ttl, load) {
    const e = this.entry(matchId);
    const held = e[part];
    if (held && this.now() - held.at < held.ttl) return held.value;
    const pending = e.inflight.get(part);
    if (pending) return pending;
    const p = (async () => {
      try {
        const value = await load();
        // Stored only if nothing dropped this fixture while it loaded: a
        // notification that arrived mid-query must not be undone by the
        // answer that was already on its way.
        if (this.entries.get(matchId) === e) {
          e[part] = { value, at: this.now(), ttl };
          if (part === "log") for (const id of /** @type {PublicLog} */ (value)?.playerIds ?? []) e.players.add(id);
        }
        return value;
      } finally {
        e.inflight.delete(part);
      }
    })();
    e.inflight.set(part, p);
    return p;
  }

  /**
   * A change the database announced. A fixture's own change drops it, and
   * the home page's list (SCRBRD-142: a publication, a status, a start — any
   * of them moves a card); a player's drops every fixture whose log names
   * him (the list names nobody); a news post's or its approval's (db/83)
   * drops the news and nothing else, which reads nothing but posts; anything
   * else (a school's names-off or listing switch, a competition, a message
   * this build does not know) drops everything, which is always safe.
   * @param {{k?: unknown, id?: unknown} | null} note
   */
  drop(note) {
    const id = typeof note?.id === "string" ? note.id.toLowerCase() : null;
    if (note?.k === "news") { this.entries.delete(NEWS_KEY); return; }
    if (note?.k === "match" && id) { this.entries.delete(id); this.entries.delete(LIVE_KEY); return; }
    if (note?.k === "player" && id) {
      for (const [m, e] of this.entries) if (e.players.has(id)) this.entries.delete(m);
      return;
    }
    this.entries.clear();
  }
}

// ── The rate limit ──────────────────────────────────────────────

/** A token bucket per client address. */
export class RateLimit {
  /** @param {() => number} now @param {{perMinute: number, burst: number}} [rate] */
  constructor(now, rate = RATE) {
    this.now = now;
    this.rate = rate;
    /** @type {Map<string, {tokens: number, at: number}>} */
    this.buckets = new Map();
    this.swept = now();
  }

  /**
   * Take one token for `ip`. 0 when allowed; otherwise the whole seconds to
   * wait before the next token.
   * @param {string} ip
   */
  take(ip) {
    const t = this.now();
    const perMs = this.rate.perMinute / 60_000;
    const b = this.buckets.get(ip) ?? { tokens: this.rate.burst, at: t };
    b.tokens = Math.min(this.rate.burst, b.tokens + (t - b.at) * perMs);
    b.at = t;
    this.buckets.set(ip, b);
    this.sweep(t);
    if (b.tokens >= 1) { b.tokens -= 1; return 0; }
    return Math.max(1, Math.ceil((1 - b.tokens) / perMs / 1000));
  }

  /** Forget buckets that have refilled: they hold nothing a new one would not. @param {number} t */
  sweep(t) {
    if (t - this.swept < 60_000) return;
    this.swept = t;
    const full = (this.rate.burst / this.rate.perMinute) * 60_000;
    for (const [ip, b] of this.buckets) if (t - b.at > full) this.buckets.delete(ip);
  }
}

/**
 * The one refusal a limit answers with, on every route that has one: 429
 * { error: "rate_limited", detail }. Thrown; the route's catch sends it.
 */
export const RATE_LIMITED_DETAIL = "Too many tries in a short time. Wait a minute, then try again.";
export const rateLimited = () =>
  Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429, detail: RATE_LIMITED_DETAIL });

/** X-Forwarded-For's entries, as sent. @param {IncomingMessage} req @returns {string[]} */
function forwardedChain(req) {
  const raw = req.headers["x-forwarded-for"];
  return String(Array.isArray(raw) ? raw.join(",") : raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/**
 * The client's address. With `hops` trusted proxies in front, each of which
 * appends the address it received from to X-Forwarded-For, the client is the
 * entry `hops` from the right; whatever the client wrote itself is further
 * left and is never read. With none, the socket's.
 * @param {IncomingMessage} req @param {number} hops
 */
export function clientAddress(req, hops) {
  const socket = req.socket?.remoteAddress ?? "unknown";
  if (!hops) return socket;
  const chain = forwardedChain(req);
  return chain.length >= hops ? chain[chain.length - hops] : socket;
}

/**
 * Is this an address no limit should be keyed on: loopback, private (RFC
 * 1918, fc00::/7), link-local, carrier-grade NAT (100.64/10), or unreadable?
 * Behind a proxy with PUBLIC_TRUST_PROXY_HOPS unset, every request carries
 * the proxy's own address, which is one of these.
 * @param {string} address
 */
export function isPrivateAddress(address) {
  const a = String(address ?? "").trim().toLowerCase().replace(/^::ffff:/, "");
  const kind = isIP(a);
  if (kind === 4) {
    const [x, y] = a.split(".").map(Number);
    return x === 10 || x === 127 || x === 0 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168)
        || (x === 169 && y === 254) || (x === 100 && y >= 64 && y <= 127);
  }
  if (kind === 6) return a === "::1" || a === "::" || /^f[cd]/.test(a) || /^fe[89ab]/.test(a);
  return true;
}

/**
 * The client's address for a sign-in, join-link, pad or AI limit, or null when it cannot be
 * trusted: no proxy hops configured in production (every caller would be the
 * proxy, and one bucket would lock out a whole school or the platform), or an
 * address in a private or proxy range. Null means: skip the per-address
 * limit, and keep the per-account or per-email one.
 * @param {any} req @param {number} hops @param {boolean} production
 */
export function limitAddress(req, hops, production) {
  if (production && !hops) return null;
  const a = clientAddress(req, hops);
  return isPrivateAddress(a) ? null : a;
}

/**
 * What the server says at start when no address can be trusted: every
 * per-address limit that is off, and those that stand. Null when none is off.
 * A new limit keyed through limitAddress() is named here.
 * @param {number} hops @param {boolean} production
 */
export function limitsOffWarning(hops, production) {
  if (!production || hops) return null;
  return "limits: PUBLIC_TRUST_PROXY_HOPS is 0 in production — the per-address limits on the code redeem, the Google sign-in, "
    + "the signed-out join link, the owner's recovery, the second sign-in step, the email doors, the pad's signed requests, a pupil's phone from a parent's code and the AI routes (commentary, Stats-Magic, the scorebook reader) are off; "
    + "the per-email, per-Google-account and per-account limits stand, and the public pages' and the content policy reports' limits each count every visitor as one address";
}

/** How many forwarded requests proxyCheck() reads before it says what it saw, and how many without the header it waits through. */
export const PROXY_CHECK = Object.freeze({ forwarded: 5, bare: 50 });

/**
 * Is PUBLIC_TRUST_PROXY_HOPS right? One line, once per start, from the first
 * few requests that came through a proxy: how many entries the chain had (the
 * smallest number is what the proxies themselves add, as a client may write
 * more), the count configured, and whether the entry chosen was a public
 * address. Counts only, never an address.
 * @param {number} hops @param {(line: string) => void} log
 * @returns {(req: any) => void}
 */
export function proxyCheck(hops, log) {
  let seen = 0, bare = 0, min = Infinity, max = 0, open = 0, done = false;
  return (req) => {
    if (done) return;
    const entries = forwardedChain(req).length;
    if (entries) {
      seen += 1; min = Math.min(min, entries); max = Math.max(max, entries);
      if (!isPrivateAddress(clientAddress(req, hops))) open += 1;
    } else bare += 1;
    if (seen < PROXY_CHECK.forwarded && bare < PROXY_CHECK.bare) return;
    done = true;
    log(`limits: proxy check — X-Forwarded-For entries: ${seen ? (min === max ? `${min}` : `${min} to ${max}`) : "none"} `
      + `(${seen} requests with the header, ${bare} without); PUBLIC_TRUST_PROXY_HOPS: ${hops}; `
      + `the entry chosen: public in ${open}, private or unreadable in ${seen - open}`);
  };
}

// ── The shells ──────────────────────────────────────────────────

const esc = (/** @type {unknown} */ s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/**
 * The theme's first decision, before anything paints — the same few lines as
 * apps/web/index.html's (public.test.mjs holds them equal), so a public page
 * opened in daylight does not flash the dark one.
 */
export const THEME_BOOT = `(function () {
        var t = "floodlit", m;
        try {
          var p = localStorage.getItem("scrbrd:theme");
          if (p === "daylight" || p === "floodlit") t = p;
          else if (window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches) t = "daylight";
        } catch (e) {
          try { if (matchMedia("(prefers-color-scheme: light)").matches) t = "daylight"; } catch (e2) { /* floodlit */ }
        }
        var d = document.documentElement, bg = t === "daylight" ? "#eef0ea" : "#05070a";
        d.setAttribute("data-theme", t);
        d.style.colorScheme = t === "daylight" ? "light" : "dark";
        d.style.background = bg;
        m = document.querySelector('meta[name="theme-color"]');
        if (m) m.setAttribute("content", bg);
      })();`;

/**
 * The ground display is the board's black whatever the theme (SCRBRD-133 §2.6:
 * the board never changes): painted before the bundle loads, so a pavilion TV
 * never flashes the daylight canvas.
 */
const DISPLAY_BOOT = `
      document.documentElement.style.background = "#0b0e0b";`;

/**
 * "Hilton College 1XI v Westville Boys' High 1XI" and the score by innings:
 * the WhatsApp preview (D3). Team facts only.
 * @param {any} h  the header
 */
export function shellTitle(h) {
  const { sides, score } = shellParts(h);
  return score ? `${sides} · ${score}` : sides;
}

/** The title's two halves: the sides by their public labels, and the score by innings ("" before a ball). @param {any} h */
function shellParts(h) {
  const sides = `${h.homeLabel ?? h.homeTeam ?? "Home"} v ${h.awayLabel ?? "Away"}`;
  const score = (h.scores ?? []).map((/** @type {any} */ s) => `${s.runs ?? 0}/${s.wickets ?? 0}`).join(" & ");
  return { sides, score };
}

/**
 * What #root holds until the bundle draws (CRI-2.4): the title's own words —
 * the sides and the score by innings, team facts only, nothing the title does
 * not already say — so a phone on a weak signal has the score as soon as the
 * page arrives and never a blank screen while the bundle downloads. React's
 * first render replaces it. The phone's own type: no web font is waited for.
 * @param {any} h  @param {string} what  "Live score", "Scorecard", "Ground display"
 */
export function shellPlaceholder(h, what) {
  const { sides, score } = shellParts(h);
  return `<main data-testid="public-shell" style="max-width:960px;margin:0 auto;padding:24px 16px;font-family:system-ui,sans-serif">`
    + `<p style="font-size:16px;margin:0">${esc(sides)}</p>`
    + (score ? `<p data-testid="public-shell-score" style="font-size:28px;font-weight:700;margin:8px 0 0">${esc(score)}</p>` : "")
    + `<p style="font-size:14px;margin:8px 0 0">${esc(what)} · loading…</p></main>`;
}

/**
 * The page a shell serves: the public bundle, told which fixture and which
 * view, and nothing about any child.
 * @param {{view: string, matchId: string, header: any}} o
 */
// CRI-2.4: the web fonts' sheet does not hold up the first paint (media="print" until it loads): on a weak
// signal a third party's stylesheet would keep the score below off the screen for seconds.
export function shellHtml({ view, matchId, header }) {
  const title = shellTitle(header);
  const what = view === "scorecard" ? "Scorecard" : view === "display" ? "Ground display" : "Live score";
  return `<!doctype html>
<html lang="en-ZA">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="${SHELL_ROBOTS}" />
    <meta name="referrer" content="no-referrer" />
    <meta name="theme-color" content="#05070a" />
    <meta name="color-scheme" content="dark light" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(what)} · SCRBRD" />
    <title>${esc(title)} · SCRBRD</title>
    <script>
      ${THEME_BOOT}${view === "display" ? DISPLAY_BOOT : ""}
    </script>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Syne:wght@700;800&family=DM+Sans:wght@400;500;700&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet" media="print" onload="this.media='all'" />
  </head>
  <body>
    <div id="root" data-view="${esc(view)}" data-match="${esc(matchId)}">${shellPlaceholder(header, what)}</div>
    <script type="module" src="/public-app.js"></script>
  </body>
</html>
`;
}

/**
 * The one not-found page: the same for every reason there is nothing, and it
 * still leads somewhere (redesign slice 14, DESIGN_DIRECTION §2.1, §3.5): in
 * the reader's theme (THEME_BOOT, as every public page), under the slim public
 * header (the mark to the home page, "Log in"), with "See today's matches".
 * Plain HTML and no script but the theme's: nothing here says whether a match
 * exists, and the page loads no bundle. Mirrors apps/web/src/public/shell.jsx.
 */
export const NOT_FOUND_HTML = `<!doctype html>
<html lang="en-ZA">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="${SHELL_ROBOTS}" />
    <meta name="theme-color" content="#05070a" />
    <meta name="color-scheme" content="dark light" />
    <title>Not found · SCRBRD</title>
    <script>
      ${THEME_BOOT}
    </script>
    <style>
      :root{--bg:#05070a;--ink:#e8ecef;--dim:#a4adb3;--line:#2b343b}
      :root[data-theme="daylight"]{--bg:#eef0ea;--ink:#12171b;--dim:#3f4a50;--line:#b9c0b8}
      body{margin:0;font-family:system-ui,sans-serif;background:var(--bg);color:var(--ink)}
      .bar{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:960px;margin:0 auto;padding:0 16px}
      header{border-bottom:1px solid var(--line)}
      a{color:var(--ink);text-decoration:none;display:inline-flex;align-items:center;min-height:44px;min-width:44px;box-sizing:border-box}
      .mark{font-size:18px;font-weight:800}
      .pill{padding:0 16px;border:1px solid var(--line);font-size:14px;font-weight:600}
      main{max-width:960px;margin:0 auto;padding:32px 16px}
      h1{font-size:20px;margin:0 0 8px}
      p{font-size:15px;line-height:1.5;color:var(--dim);margin:0 0 16px}
    </style>
  </head>
  <body>
    <header data-testid="public-header"><div class="bar"><a class="mark" href="/" aria-label="SCRBRD, home">SCRBRD</a><a class="pill" href="/app" rel="nofollow">Log in</a></div></header>
    <main>
      <h1>This page is not available.</h1>
      <p>The link may be wrong, or the match may not be public.</p>
      <a class="pill" href="/" data-testid="public-see-today">See today's matches</a>
    </main>
  </body>
</html>
`;

/**
 * Every shell while the platform has switched the pages off in the app (§5:
 * "Not available right now." Nothing else; the public is owed no reason).
 */
export const NOT_AVAILABLE_HTML = NOT_FOUND_HTML
  // A pavilion screen left on this page looks again each minute, and is back when the pages are.
  .replace("<title>Not found · SCRBRD</title>", `<meta http-equiv="refresh" content="60" />
    <title>Not available · SCRBRD</title>`)
  .replace(/<main>[\s\S]*<\/main>/, `<main>
      <h1 data-testid="public-not-available">Not available right now.</h1>
    </main>`);

// ── The router ──────────────────────────────────────────────────

/**
 * @typedef {object} PublicOptions
 * @property {Pool} pool
 * @property {boolean} enabled          PUBLIC_PAGES=on
 * @property {string | null} secret     PUBLIC_PSEUDONYM_SECRET (required when enabled)
 * @property {number} [trustProxyHops]  PUBLIC_TRUST_PROXY_HOPS
 * @property {string | null} [listenUrl] where to LISTEN; none, no notifications (tests)
 * @property {() => number} [now]
 * @property {{perMinute: number, burst: number}} [rate]
 * @property {boolean} [initials]       the 18 Nov rule (PUBLIC_NAME_INITIALS, server.mjs):
 *                                      a boy the rule does not name is "R ••••••" in the log,
 *                                      not a position. Off unless switched on
 * @property {() => Promise<boolean>} [inApp] the platform's switch (db/179 platform_public_on(),
 *                                      readPlatformPublicOn): required when enabled, so a
 *                                      server cannot serve the pages without asking it
 */

/** @param {PublicOptions} o */
export function publicPages({ pool, enabled, secret, trustProxyHops = 0, listenUrl = null, now: given, rate = RATE, initials = false, inApp }) {
  if (enabled && !secret) throw new Error("public pages need PUBLIC_PSEUDONYM_SECRET");
  if (enabled && typeof inApp !== "function") throw new Error("public pages need the platform's in-app switch (inApp)");
  const now = given ?? Date.now;
  const cache = new PublicCache(now);
  const limit = new RateLimit(now, rate);
  // The switch keeps its own monotonic clock unless a test gives one.
  const gate = publicSwitch({ read: inApp ?? (async () => false), ...(given ? { now: given } : {}) });
  /** A note from db/59's triggers, or db/179's: the cache drops, and a switch's change is forgotten. @param {any} note */
  const noted = (note) => {
    cache.drop(note);
    if (note == null || note?.k === "control") gate.forget();
  };
  const listener = enabled && listenUrl ? listen(listenUrl, noted) : null;

  /** Run `fn` as nobody: RLS denies every table, and only db/59's definers answer. @template T @param {(c: Db) => Promise<T>} fn */
  const asNobody = async (fn) => {
    const client = await pool.connect();
    try { return await withPrincipal(client, ANON, fn); } finally { client.release(); }
  };

  /** @param {any} h @param {boolean} hot */
  const ttlFor = (h, hot) => cacheTtl({ status: h?.status, hot, labelled: false });

  /**
   * The header, or null for a fixture that is not served. Its `servedOn` is
   * the day every label in the log is judged on, so it is held as a labelled
   * part: never doubled, and a withdrawal just past midnight is not judged on
   * yesterday for two minutes (PUBLIC_BY_TERMS §2.4).
   * @param {string} id @param {boolean} hot
   */
  const header = (id, hot) => cache.get(id, "header", cacheTtl({ hot, labelled: true }), async () => {
    const { rows } = await asNobody((c) => c.query(`select * from public_match_header($1)`, [id]));
    const r = rows[0];
    if (!r) return null;
    // The match's frozen playing conditions (SCRBRD-114, db/61), so the page
    // folds the log as the server does: a league with no free hit stands the
    // wicket there too. None for a match with no document.
    const { rows: pc } = await asNobody((c) => c.query(`select play, doc_hash from public_match_conditions($1)`, [id]));
    // The result as the server reads it (SCRBRD-114 phase 3a, db/69): who won
    // and by what, and a decision's kind and side — never its reason.
    const { rows: pr } = await asNobody((c) => c.query(`select * from public_match_result($1)`, [id]));
    // SCORER_MISSING D5 (db/195): an hour after the start, no ball and no pen held:
    // "No live score for this match". The one boolean; never why.
    const { rows: nl } = await asNobody((c) => c.query(`select match_no_live_score($1) as x`, [id]));
    // What the ground staff said of the ground (db/221): the one sentence, no name. Null once it is tossed, or unsaid.
    const { rows: gw } = await asNobody((c) => c.query(`select public_ground_word($1) as x`, [id]));
    return {
      conditions: pc[0]?.play ?? null, conditionsHash: pc[0]?.doc_hash ?? null,
      id,
      homeLabel: r.home_label, homeCode: r.home_code, homeTeam: r.home_team,
      awayLabel: r.away_label, awayCode: r.away_code, awayTeam: r.away_team, awayOnPlatform: r.away_on_platform,
      sport: r.sport, format: r.format, overs: r.overs,
      startsAt: r.starts_at ? new Date(r.starts_at).toISOString() : null,
      ground: r.ground, status: r.status,
      tossWonBy: r.toss_won_by, tossDecision: r.toss_decision,
      published: { home: r.home_published === true, away: r.away_published === true },
      scores: (r.scores ?? []).map((/** @type {any} */ s) => ({
        innings: Number(s.innings), runs: s.runs == null ? null : Number(s.runs),
        wickets: Number(s.wickets ?? 0), balls: Number(s.balls ?? 0) })),
      servedOn: r.served_on,
      noLiveScore: nl[0]?.x === true, groundWord: gw[0]?.x ?? null,
      result: publicResult(pr[0], { home: r.home_label ?? r.home_team ?? "Home", away: r.away_label ?? "Away" }),
    };
  }).then(async (h) => {
    // A live fixture's header lives 5 s, not 60: re-read once the short TTL is up.
    if (h && h.status === "live") {
      const e = cache.entry(id);
      if (e.header) e.header.ttl = cacheTtl({ status: h.status, hot, labelled: true });
    }
    return h;
  });

  /** @param {string} id @param {any} h @param {boolean} hot @returns {Promise<PublicLog>} */
  // The log carries labels (`people`): its life is never doubled, so a
  // switch turned off reaches it within SETTLED_TTL_MS with the listener
  // down (PUBLIC_BY_TERMS §2.4, slice 2).
  const log = (id, h, hot) => cache.get(id, "log", cacheTtl({ status: h?.status, hot, labelled: true }), async () => {
    const { people, rows } = await asNobody(async (c) => {
      // People first: an event that arrives between the two reads names
      // someone this set lacks, and he is shown as a position until the next
      // read — never the other way round.
      // Each boy's facts for the surface the fixture's status gives, live or
      // card, and that surface beside them (db/155); none while the
      // per-surface rule is switched off, which is the read before db/155.
      const people = /** @type {PersonRow[]} */ ((await c.query(
        `select x.*, s.surface from public_name_surface($1) s(surface) cross join lateral public_match_people($1, s.surface) x`,
        [id])).rows);
      const rows = /** @type {LogRow[]} */ ((await c.query(`select * from public_match_log($1, 0)`, [id])).rows);
      return { people, rows };
    });
    // The fold context the page is sent (foldContext()), so the words for
    // where each ball went come from the fold the page itself runs.
    // The names are judged on the day public_match_people() itself served
    // (its served_on, sa_today() in the same read as the facts), not on the
    // cached header's: just past midnight the header can hold yesterday for
    // its own 60 s, and the two lives would add up to 120 s of names judged
    // on yesterday (must-never 11). With nobody on the sheet there is no name
    // to judge, and the header's day stands.
    const day = people[0]?.served_on ?? h.servedOn;
    return projectLog({ rows, people, secret: /** @type {string} */ (secret), matchId: id, on: day, ctx: foldContext(h),
      initials: initials === true });
  });

  /** @param {string} id @param {any} h @param {boolean} hot */
  const shots = (id, h, hot) => cache.get(id, "shots", ttlFor(h, hot), async () => {
    const { rows } = await asNobody((c) => c.query(`select * from public_shot_sectors($1)`, [id]));
    // Once the match is over: how many shots and no runs, and a side's chart that would be one boy's has no sector (db/262).
    const num = (/** @type {unknown} */ v) => (v == null ? null : Number(v));
    return rows.map((r) => ({ innings: Number(r.innings), sector: num(r.sector), shots: num(r.shots), runs: num(r.runs) }));
  });

  /**
   * SCRBRD-133 G2: what the par read is made from — the ground's par
   * (db/88 public_venue_par(): a published fixture's, team-level, nothing
   * below the floor) and the DLS table the fixture reads (public_dls_table():
   * its cells, to this process and no further, D6). A minute at a time: a
   * ground's record moves when an innings there is sealed, not with a ball.
   * @param {string} id @param {boolean} hot
   */
  const parInputs = (id, hot) => cache.get(id, "parInputs", cacheTtl({ hot, labelled: false }), async () => {
    const { venueRows, tableRows } = await asNobody(async (c) => ({
      venueRows: (await c.query(`select * from public_venue_par($1)`, [id])).rows,
      tableRows: (await c.query(`select * from public_dls_table($1)`, [id])).rows,
    }));
    const v = venueRows[0], t = tableRows[0];
    return {
      venue: v ? { par: v.par ?? null, n: Number(v.n), sufficient: v.sufficient === true, median: v.median == null ? null : Number(v.median),
                   low: v.low ?? null, high: v.high ?? null, firstSeason: v.first_season ?? null, lastSeason: v.last_season ?? null } : null,
      table: t ? dlsTable({ id: t.id, version: t.version, grain: t.grain, maxBalls: t.max_balls, rows: t.cells ?? [] }) : null,
    };
  });

  /**
   * The par report for the innings in play (@scrbrd/scoring parReport()),
   * folded from the SAME cached log the page folds — so its `at` is the
   * position the page's own fold stands at — and made again only when that
   * log has grown. Its words change with every ball: no-store at the edge.
   * @param {string} id @param {any} h @param {boolean} hot
   */
  const parOf = async (id, h, hot) => {
    const l = await log(id, h, hot);
    const load = async () => {
      const { venue, table } = await parInputs(id, hot);
      const ctx = foldContext(h);
      const g50 = Number.isInteger(h.conditions?.["target.g50"]) ? h.conditions["target.g50"] : null;
      return { last: l.last, report: parReport({ events: l.events, ctx, venue, table, g50, limited: limitedFormat(h) }) };
    };
    let held = await cache.get(id, "par", ttlFor(h, hot), load);
    if (held.last !== l.last) {
      const e = cache.entry(id);
      if (e.par?.value === held) e.par = undefined;
      held = await cache.get(id, "par", ttlFor(h, hot), load);
    }
    return held.report;
  };

  /** A published competition's table, or null. @param {string} id @param {boolean} hot */
  const standings = (id, hot) => cache.get(id, "standings", cacheTtl({ hot, labelled: false }), async () => {
    const { rows } = await asNobody((c) => c.query(`select * from public_competition_standing($1)`, [id]));
    if (!rows.length) return null;
    return rows.map((r) => ({
      rank: r.rank, division: r.division ?? null, side: r.side, played: r.played, won: r.won, lost: r.lost, tied: r.tied,
      drawn: r.drawn, noResult: r.no_result, points: r.points == null ? null : Number(r.points),
      nrr: r.nrr == null ? null : Number(r.nrr), basis: r.basis,
      // OFFICIAL_RESULT (db/114): the table's count of results not yet official, on every row.
      provisionalResults: Number(r.provisional_results ?? 0),
    }));
  });

  /**
   * Today's listed fixtures (db/82 public_live_fixtures(), db/159's two
   * columns with it), as the home page's
   * cards read them. One entry for everybody; 5 s while any card is live, 60 s
   * otherwise. The result is worded as the match page words it, each side by
   * its school and team; the score carries the side that batted.
   */
  const live = () => cache.get(LIVE_KEY, "live", SETTLED_TTL_MS, async () => {
    const { rows, day } = await asNobody(async (c) => ({
      rows: (await c.query(`select * from public_live_fixtures()`)).rows,
      day: (await c.query(`select to_char(sa_today(), 'YYYY-MM-DD') as d`)).rows[0]?.d ?? null,
    }));
    const name = (/** @type {any} */ label, /** @type {any} */ code) => [label, code].filter(Boolean).join(" ") || null;
    return {
      asOf: day,
      fixtures: rows.map((r) => {
        const home = name(r.home_label, r.home_code) ?? "Home", away = name(r.away_label, r.away_code) ?? "Away";
        const result = publicResult(r.result, { home, away });
        return {
          id: r.match_id,
          home: { label: r.home_label, code: r.home_code ?? null },
          away: { label: r.away_label, code: r.away_code ?? null, onPlatform: r.away_on_platform === true },
          status: r.status, format: r.format, overs: r.overs,
          startsAt: r.starts_at ? new Date(r.starts_at).toISOString() : null,
          scores: (r.scores ?? []).map((/** @type {any} */ s) => ({
            innings: Number(s.innings), runs: s.runs == null ? null : Number(s.runs),
            wickets: Number(s.wickets ?? 0), balls: Number(s.balls ?? 0),
            side: s.side === "home" || s.side === "away" ? s.side : null })),
          result: result && result.outcome !== "in_progress" ? result.text ?? null : null,
          // db/159 (EXPERIENCE_PASS Q14): the chase's target, the fold's (the
          // umpires' revised one where they revised it), null outside a chase;
          // and `revised`, true once any innings of the match was revised (an
          // event, a typed target, or a chase on overs not the fixture's),
          // inside a chase or not. A team fact each.
          target: Number.isInteger(r.target) && r.target > 0 ? r.target : null,
          revised: r.revised === true,
        };
      }),
    };
  }).then((l) => {
    // While a card is live, the list lives 5 s, not 60.
    const e = cache.entry(LIVE_KEY);
    if (e.live && l.fixtures.some((/** @type {any} */ f) => f.status === "live")) e.live.ttl = LIVE_TTL_MS;
    return l;
  });

  /**
   * Each listed fixture's two schools, by code: { [fixtureId]: [homeCode,
   * awayCode?] }, read from the public match header (db/59), as nobody. A
   * school's code is on that header already; the live read names a side by
   * its school's name and team, and two schools may share a name. Held under
   * LIVE_KEY beside the list, so a notification drops both together; read
   * again whenever the list holds a fixture it has not mapped.
   * @param {string[]} ids
   */
  const sidesOf = async (ids) => {
    const read = () => asNobody(async (c) => Object.fromEntries((await c.query(
      `select x.id::text as id, h.home_code, h.away_code
         from unnest($1::uuid[]) x(id) cross join lateral public_match_header(x.id) h`, [ids])).rows
      .map((/** @type {any} */ r) => [r.id, [r.home_code, r.away_code].filter((c) => typeof c === "string" && c)])));
    const held = await cache.get(LIVE_KEY, "sides", LIVE_TTL_MS, read);
    return ids.every((id) => Object.hasOwn(held, id)) ? held : read();
  };

  /**
   * A follower's Today (EXPERIENCE_PASS Q8, §3.8; db/160): the home page's
   * list exactly as the public read answers it, kept to the fixtures one of
   * whose schools is on the follower's own list. The read itself knows no
   * account; the list never reaches it. A school that stops listing, or a
   * fixture it withdraws, has left the list already. Null while the public
   * pages are off.
   * @param {string[]} codes the follower's schools, by code (followed_schools())
   */
  const followedToday = async (codes) => {
    if (!enabled || !(await gate.on())) return null;
    const want = new Set(codes.filter((c) => typeof c === "string" && c));
    const l = await live();
    if (!want.size || !l.fixtures.length) return { asOf: l.asOf, fixtures: [] };
    const sides = await sidesOf(l.fixtures.map((/** @type {any} */ f) => f.id));
    return { asOf: l.asOf, fixtures: l.fixtures.filter((/** @type {any} */ f) => (sides[f.id] ?? []).some((/** @type {string} */ c) => want.has(c))) };
  };

  /**
   * The home page's news (db/83 public_news()): approved, unwithdrawn,
   * unedited posts of the schools that list, newest first. One entry for
   * everybody, 60 s, dropped on every post's or approval's notification.
   * Named field by field: no author, whatever the database hands back.
   */
  const news = () => cache.get(NEWS_KEY, "news", SETTLED_TTL_MS, async () => {
    const { rows } = await asNobody((c) => c.query(`select id, school, team_code, title, body, published_at from public_news($1)`, [NEWS_LIMIT]));
    return {
      posts: rows.map((r) => ({
        id: r.id, school: r.school ?? null, team: r.team_code ?? null, title: r.title, body: r.body,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
      })),
    };
  });

  /**
   * @param {ServerResponse} res @param {number} status @param {string} body
   * @param {{type?: string, cache: string, robots?: string, extra?: Record<string, string>}} h
   * @param {boolean} head
   */
  const send = (res, status, body, { type = "application/json; charset=utf-8", cache: cc, robots, extra = {} }, head) => {
    res.writeHead(status, {
      ...PUBLIC_HEADERS, ...(robots ? { "x-robots-tag": robots } : {}),
      "content-type": type, "cache-control": cc, "content-length": Buffer.byteLength(body), ...extra,
    });
    res.end(head ? undefined : body);
  };
  /** @param {ServerResponse} res @param {boolean} shell @param {boolean} head */
  const notFound = (res, shell, head) => (shell
    ? send(res, 404, NOT_FOUND_HTML, { type: "text/html; charset=utf-8", cache: NO_STORE, robots: SHELL_ROBOTS }, head)
    : send(res, 404, NOT_FOUND, { cache: NO_STORE }, head));
  /** Switched off in the app: every path, the same one line. @param {ServerResponse} res @param {boolean} shell @param {boolean} head */
  const notAvailable = (res, shell, head) => (shell
    ? send(res, 404, NOT_AVAILABLE_HTML, { type: "text/html; charset=utf-8", cache: NO_STORE, robots: SHELL_ROBOTS }, head)
    : send(res, 404, NOT_AVAILABLE, { cache: NO_STORE }, head));
  /**
   * The switch could not be read (K6): nothing served, 503, the public's
   * words unchanged; health tells it from a decision.
   * @param {ServerResponse} res @param {boolean} shell @param {boolean} head
   */
  const switchUnreadable = (res, shell, head) => (shell
    ? send(res, 503, NOT_AVAILABLE_HTML, { type: "text/html; charset=utf-8", cache: NO_STORE, robots: SHELL_ROBOTS }, head)
    : send(res, 503, UNAVAILABLE, { cache: NO_STORE }, head));
  /**
   * Ask the switch; answer for it unless it says on. True when answered.
   * @param {ServerResponse} res @param {boolean} shell @param {boolean} head
   */
  const switchedAway = async (res, shell, head) => {
    const s = await gate.state();
    if (s === "on") return false;
    if (s === "off") notAvailable(res, shell, head); else switchUnreadable(res, shell, head);
    return true;
  };

  /**
   * Answer a request if it is a public one. Returns false for every other
   * path, having touched nothing.
   * @param {IncomingMessage} req @param {ServerResponse} res
   * @returns {Promise<boolean>}
   */
  async function handle(req, res) {
    const url = new URL(/** @type {string} */ (req.url), "http://public.invalid");
    const path = url.pathname;
    if (!isPublicPath(path)) return false;
    const shellMatch = SHELL.exec(path);
    const shell = !!shellMatch;
    const head = req.method === "HEAD";
    if (!enabled || (req.method !== "GET" && !head)) { notFound(res, shell, head); return true; }
    // The platform's switch, on every request (held a few seconds; nothing
    // served when it says off, or cannot be read).
    if (await switchedAway(res, shell, head)) return true;

    const wait = limit.take(clientAddress(req, trustProxyHops));
    if (wait) {
      send(res, 429, shell ? "Too many requests. Try again shortly.\n" : JSON.stringify({ error: "rate_limited" }),
        { type: shell ? "text/plain; charset=utf-8" : "application/json; charset=utf-8", cache: NO_STORE,
          extra: { "retry-after": String(wait) } }, head);
      return true;
    }

    if (path === LIVE) {
      try {
        send(res, 200, JSON.stringify(await live()), { cache: LIVE_EDGE }, head);
      } catch (/** @type {any} */ err) {
        console.error(`GET ${path} (public) →`, safeErr(err));
        send(res, 503, JSON.stringify({ error: "unavailable" }), { cache: NO_STORE }, head);
      }
      return true;
    }
    if (path === NEWS) {
      // Team-level words a school approved, with no label: the edge may hold
      // them 30 s (§3.4), so a withdrawn post outlives its withdrawal there by
      // 30 s at most.
      try {
        send(res, 200, JSON.stringify(await news()), { cache: TEAM_LEVEL }, head);
      } catch (/** @type {any} */ err) {
        console.error(`GET ${path} (public) →`, safeErr(err));
        send(res, 503, JSON.stringify({ error: "unavailable" }), { cache: NO_STORE }, head);
      }
      return true;
    }
    const standingsMatch = STANDINGS.exec(path);
    if (standingsMatch) {
      const cid = standingsMatch[1].toLowerCase();
      if (!UUID.test(cid)) { notFound(res, false, head); return true; }
      try {
        const rows = await standings(cid, cache.hit(cid));
        if (!rows) { notFound(res, false, head); return true; }
        send(res, 200, JSON.stringify({ competitionId: cid, rows, provisionalResults: rows[0]?.provisionalResults ?? 0 }),
          { cache: TEAM_LEVEL }, head);
      } catch (/** @type {any} */ err) {
        console.error(`GET ${path} (public) →`, safeErr(err));
        send(res, 503, JSON.stringify({ error: "unavailable" }), { cache: NO_STORE }, head);
      }
      return true;
    }
    const apiMatch = API.exec(path);
    const id = (shellMatch ? shellMatch[2] : apiMatch?.[1] ?? "").toLowerCase();
    if (!UUID.test(id) || (shellMatch && (!SERVED_SHELLS.has(shellMatch[1]) || (shellMatch[3] && shellMatch[1] !== "live"))) || (!shellMatch && !apiMatch)) {
      notFound(res, shell, head); return true;
    }
    try {
      const hot = cache.hit(id);
      const h = await header(id, hot);
      if (!h) { notFound(res, shell, head); return true; }
      // SCRBRD-133 D2: the ground display is switched on by the HOME side's
      // publication — the fixture is the home school's to put on a pavilion
      // screen. Published by the away side alone, its live page is served and
      // its display is the one not found.
      if (shellMatch?.[1] === "display" && h.published?.home !== true) { notFound(res, true, head); return true; }
      // Asked again before anything is sent that the database was read for:
      // a switch that went off while this request waited answers it (F11).
      if (await switchedAway(res, shell, head)) return true;
      if (shellMatch) {
        send(res, 200, shellHtml({ view: shellMatch[1], matchId: id, header: h }),
          { type: "text/html; charset=utf-8", cache: NO_STORE, robots: SHELL_ROBOTS }, head);
      } else if (!apiMatch?.[2]) {
        const { servedOn: _day, conditions: _conditions, conditionsHash: _hash, ...match } = h;
        send(res, 200, JSON.stringify({ match, fold: foldContext(h) }), { cache: TEAM_LEVEL }, head);
      } else if (apiMatch[2] === "/log") {
        const l = await log(id, h, hot);
        // The log carries labels: the switch once more, after its read (F11).
        if (await switchedAway(res, shell, head)) return true;
        const since = Math.max(0, Number.parseInt(url.searchParams.get("since") ?? "0", 10) || 0);
        send(res, 200, JSON.stringify({
          matchId: id, servedOn: h.servedOn, last: l.last,
          events: since ? l.events.filter((e) => e.seq > since) : l.events,
          people: l.people,
        }), { cache: NO_STORE }, head);
      } else if (apiMatch[2] === "/par") {
        // SCRBRD-133 G2. Held to its shape before it is sent: a key nobody
        // listed — a name, a cell, a resource — and nothing is sent at all.
        const body = { matchId: id, ...(await parOf(id, h, hot)) };
        const leaked = parLeaks(body);
        if (leaked.length) {
          console.error(`GET ${path} (public) → par refused: ${leaked.join("; ")}`);
          send(res, 503, JSON.stringify({ error: "unavailable" }), { cache: NO_STORE }, head);
        } else send(res, 200, JSON.stringify(body), { cache: NO_STORE }, head);
      } else {
        send(res, 200, JSON.stringify({ matchId: id, sectors: await shots(id, h, hot) }), { cache: TEAM_LEVEL }, head);
      }
    } catch (/** @type {any} */ err) {
      console.error(`GET ${path} (public) →`, safeErr(err));
      send(res, 503, JSON.stringify({ error: "unavailable" }), { cache: NO_STORE }, head);
    }
    return true;
  }

  return {
    handle,
    cache,
    /**
     * A committed change, told by this process's own write path: dropped at
     * once, as the notification will drop it again when it arrives.
     * @param {{k?: unknown, id?: unknown} | null} note
     */
    changed: (note) => noted(note),
    /** The platform switched the pages in this process: the next request asks again. */
    switchChanged: () => { gate.forget(); cache.drop(null); },
    /**
     * Whether the pages are served now, for /api/health: "off" for the
     * variable, else the in-app switch as last read ("on" | "off" |
     * "unreadable"), read now when nothing is held. Never throws.
     * @returns {Promise<SwitchState>}
     */
    switchState: async () => (!enabled ? "off" : gate.state()),
    /** A follower's Today: the public list kept to his schools (db/160). */
    followedToday,
    /** Stop listening (tests, shutdown). */
    close: () => listener?.close(),
    /** Whether the LISTEN connection is up, for /api/health. */
    listening: () => listener?.up() ?? false,
  };
}

/**
 * The fixture's fold context, as the page folds the log with it: its start,
 * its format and its frozen playing conditions where it has them. The header
 * route sends it as `fold`; the log's words are made under the same one.
 * @param {any} h  the cached header
 */
export function foldContext(h) {
  return { startsAt: h.startsAt, format: h.format,
    ...(h.conditions ? { conditions: h.conditions, conditionsHash: h.conditionsHash } : {}) };
}

/**
 * Is this a limited-overs match, one innings a side — the only kind a par is
 * reckoned for (venue par's pool is; SCRBRD-130 §6.2)? The frozen conditions'
 * word where the match has them, else its format's.
 * @param {any} h  the cached header
 */
export function limitedFormat(h) {
  const c = h?.conditions ?? {};
  if (c["format.kind"] != null) return c["format.kind"] === "limited" && c["format.innings_per_side"] !== 2;
  return formatKind(h?.format) !== "declaration";
}

const UUID_OR_NULL = (/** @type {unknown} */ v) => v === null || (typeof v === "string" && UUID.test(v));
const INT = (/** @type {unknown} */ v) => Number.isInteger(v);
const INT_OR_NULL = (/** @type {unknown} */ v) => v === null || Number.isInteger(v);
const NUM = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
const NUM_OR_NULL = (/** @type {unknown} */ v) => v === null || NUM(v);
const ONE_OF = (/** @type {readonly unknown[]} */ xs) => (/** @type {unknown} */ v) => xs.includes(v);
/**
 * Every key the par read may send, and what each may hold (SCRBRD-133 G2,
 * §3.2). A figure is a number, a word is one of a closed list, an id is the
 * table's; nothing else is a string, so no name can ride in one.
 * @type {Record<string, any>}
 */
export const PAR_SHAPE = Object.freeze({
  matchId: (/** @type {unknown} */ v) => typeof v === "string" && UUID.test(v),
  at: { nullable: true, keys: { innings: INT, balls: INT, wickets: INT, overs: INT_OR_NULL, stops: INT } },
  venue: { nullable: true, keys: {
    par: INT, n: INT, sufficient: (/** @type {unknown} */ v) => v === true,
    seasons: { keys: { first: INT_OR_NULL, last: INT_OR_NULL } },
    median: NUM_OR_NULL, range: { keys: { low: INT_OR_NULL, high: INT_OR_NULL } },
    parAt: INT, method: ONE_OF(Object.values(PAR_AT_METHOD)), label: ONE_OF(Object.values(PAR_AT_LABEL)),
    shortened: (/** @type {unknown} */ v) => typeof v === "boolean",
  } },
  dls: { nullable: true, keys: { parAt: INT_OR_NULL, status: ONE_OF(Object.values(DLS_STATUS)), tableId: UUID_OR_NULL } },
  track: { list: { keys: { balls: INT, parAt: INT } } },
  trackOf: (/** @type {unknown} */ v) => v === null || Object.values(PAR_TRACK).includes(/** @type {any} */ (v)),
  rrr: { nullable: true, keys: { now: NUM, threeOversAgo: NUM, trend: (/** @type {unknown} */ v) => v === null || Object.values(RRR_TREND).includes(/** @type {any} */ (v)) } },
});

/**
 * What in a par answer is not on PAR_SHAPE — a key nobody listed, a value of
 * the wrong kind — as a list of paths; empty when nothing is. The route sends
 * nothing at all rather than an answer this finds anything in.
 * @param {unknown} body
 * @returns {string[]}
 */
export function parLeaks(body) {
  /** @type {string[]} */
  const out = [];
  /** @param {unknown} v @param {any} rule @param {string} at */
  const walk = (v, rule, at) => {
    // The path and what kind of value broke the rule, never the value: this
    // list is written to the log, and a value that broke its shape is exactly
    // the one that might be a name.
    if (typeof rule === "function") {
      if (!rule(v)) out.push(`${at}: fails its rule (${v === null ? "null" : Array.isArray(v) ? "a list" : typeof v})`);
      return;
    }
    if (v === null && rule.nullable) return;
    if (rule.list) {
      if (!Array.isArray(v)) { out.push(`${at}: not a list`); return; }
      v.forEach((x, i) => walk(x, rule.list, `${at}[${i}]`));
      return;
    }
    if (v === null || typeof v !== "object" || Array.isArray(v)) { out.push(`${at}: not an object`); return; }
    // The path to it, never the key's own name: a key nobody listed may be one.
    for (const k of Object.keys(v)) if (!(k in rule.keys)) out.push(`${at}: a key not on the list`);
    for (const [k, r] of Object.entries(rule.keys)) walk(/** @type {any} */ (v)[k], r, `${at}.${k}`);
  };
  walk(body, { keys: PAR_SHAPE }, "par");
  return out;
}

/**
 * The result on the public page (SCRBRD-114 phase 3a): public_match_result()'s
 * row as structure and words, each side named by its label. A decision's
 * reason is not in the row and so not in the words (PUBLIC_DATA §3).
 * @param {any} row  @param {{home: string, away: string}} names
 */
export function publicResult(row, names) {
  if (!row) return null;
  const r = resultFromRow({ ...row, decision: row.decision_kind ? { kind: row.decision_kind, side: row.decision_side,
                                                                     overrides_play: row.decision_overrides_play === true } : null });
  if (!r) return null;
  return {
    outcome: r.outcome, marginKind: r.marginKind, margin: r.marginValue, decidedBy: r.decidedBy, winnerSide: r.winnerSide,
    playOutcome: r.playOutcome, playWinnerSide: r.playWinnerSide, playMarginKind: r.playMarginKind, playMargin: r.playMarginValue,
    decisionApplied: r.decisionApplied,
    decision: r.decision ? { kind: r.decision.kind, side: r.decision.side, overridesPlay: r.decision.overridesPlay === true } : null,
    text: resultWords(r, { reasons: false, nameOf: (key, side) => (side === "away" ? names.away : names.home) }),
    // SCRBRD-114 phase 3b (db/71): each super over's number, state, and the
    // sides — who batted first, who won it. No figure, no boy.
    superOvers: (r.superOvers ?? []).map((p) => ({ n: p.n, state: p.state, first: p.first, winner: p.winner })),
    // OFFICIAL_RESULT (db/114, D11, Q3): official or not, and when — never who,
    // never a reason, never "under review" (a disputed result is not official).
    official: row.official === true,
    officialAt: row.official === true && row.official_at ? new Date(row.official_at).toISOString() : null,
  };
}

/**
 * LISTEN public_data_changed on a connection of its own, and drop what each
 * notification touches. Reconnects after a failure; on (re)connecting the
 * whole cache is dropped, because a change may have happened while nobody
 * was listening (and the in-app switch's held answer with it).
 * @param {string} url @param {(note: any) => void} noted  what each note is told to
 */
function listen(url, noted) {
  /** @type {pg.Client | null} */
  let client = null;
  let up = false;
  let closed = false;
  /** @type {NodeJS.Timeout | null} */
  let timer = null;
  const retry = () => {
    up = false;
    if (closed || timer) return;
    timer = setTimeout(() => { timer = null; connect(); }, 5_000);
    timer.unref?.();
  };
  const connect = async () => {
    if (closed) return;
    const c = new pg.Client(dbConfig(url));
    client = c;
    c.on("error", () => { c.end().catch(() => {}); retry(); });
    c.on("end", retry);
    c.on("notification", (n) => {
      if (n.channel !== "public_data_changed") return;
      /** @type {any} */
      let note;
      try { note = JSON.parse(n.payload ?? "null"); } catch { note = null; }
      noted(note);
    });
    try {
      await c.connect();
      await c.query("LISTEN public_data_changed");
      noted(null);
      up = true;
    } catch {
      c.end().catch(() => {});
      retry();
    }
  };
  connect();
  return {
    up: () => up,
    close: () => { closed = true; if (timer) clearTimeout(timer); up = false; client?.end().catch(() => {}); },
  };
}
