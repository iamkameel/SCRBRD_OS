#!/usr/bin/env node
/**
 * Every route the server mounts has a screen that calls it, or a reason.
 *
 * A route with no caller in apps/web/src is work nobody can do: it was built,
 * tested and never given a door. This reads the routes out of
 * services/api/server.mjs (tools/mounted-routes.mjs) and the addresses out of
 * the app's own source, and fails on a route with no caller unless NO_SCREEN
 * below says why in one line. It fails the other way too: a line here whose
 * route has since got a screen, or has gone, must be taken out.
 *
 * What counts as a caller: the address as the source writes it, in quotes or
 * a template. A `${…}` in it stands for an id, or for a word that is written
 * in quotes in the same file (`/api/second-step/${what}` and "challenge").
 * The named reads behind GET /api/read/:resource are held to the same, by name:
 * a screen that asks for one writes its name in quotes, or in the address.
 * The pad's `${this.base}` is a match or a pilot match (lib/sync.js). A comment
 * is not a caller. This says that a screen asks, not who may, and it does not
 * tell a GET from a POST on one address.
 *
 *   node tools/check-doors.mjs            the check
 *   node tools/check-doors.mjs --list     every route and where it is called
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { mountedRoutes } from "./mounted-routes.mjs";
import { READ_QUERIES } from "../services/api/read/read-api.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "apps", "web", "src");
/** The pad's own calls to the server (its claim, heartbeat and release) are in the sync package it is built on. */
const SYNC = join(ROOT, "packages", "sync", "src");

/** Routes no screen calls, each with why. @type {Record<string, string>} */
const NO_SCREEN = {
  "POST /api/auth/owner/recover": "by hand, with the owner's recovery secret (docs, not a screen)",
  "POST /api/matches/:id/session/force-release": "by hand, for a pen left held; the takeover on the pad is the everyday way",
  "GET /api/matches/:id/quarantine": "the panel reads /api/read/quarantine; this is the per-match form of it",
  "POST /api/matches/:id/check-book/close": "the check book closes with the match; closing it early has no screen yet",
  "POST /api/matches/:id/pad-credentials/revoke": "ends with the pen; ending one by hand has no screen yet",
  "POST /api/matches/:id/weather": "a match's weather has no screen yet",
  "POST /api/admin/reward-weights/:id": "the platform's own setting, set by hand",
  "POST /api/matches/:id/broadcast": "the broadcast overlay has no screen yet",
  "POST /api/matches/:id/officials": "the older form; the fixture names an umpire or a scorer through officials/add",
  "POST /api/notifications/:id/push": "closed for good (410): a notice reaches phones by itself",
  "GET /api/schools/:id/date-of-birth/links": "the links a corrected date of birth dated: no screen yet",
  "POST /api/clearances": "recording an adult's clearance has no screen yet",
  "POST /api/clearances/:id/revoke": "goes with recording one",
  "POST /api/honours": "an honour other than Colours and Player of the Match has no screen yet",
  "POST /api/honours/:id/withdraw": "goes with giving one",
  "POST /api/honours/:id/public": "goes with giving one",
  "POST /api/cap-baselines": "caps won before the school joined: no screen yet",
  "POST /api/record-minimums": "a record board's minimum: no screen yet",
  "GET /api/rewards": "the rewards figure has no screen yet",
  "POST /api/equipment": "adding kit to the register has no screen yet; issuing it has",
  "POST /api/load-entry": "entering a session's load has no screen yet",
  "POST /api/competitions/:id/divisions": "a league in divisions has no screen yet",
  "POST /api/competition-entrants/:id/division": "goes with divisions",
  "POST /api/matches/:id/playing-conditions/override": "one match played under other conditions: no screen yet",
  "POST /api/grounds/:id/parent": "one ground inside another: no screen yet",
  "GET /api/competitions/:id/progression": "the bracket reads who went through from its own read",
  "POST /api/matches/:id/progression/clear": "clearing who went through has no screen yet",
  "POST /api/players/:id/access-request": "one coach asking another about a boy: no screen yet",
  "POST /api/access-requests/:id/decide": "goes with asking",
  "POST /api/players/:id/guardians/revoke": "the older form; the screens end one link by its id, with a reason",
  "POST /api/players/:id/guardians/withdraw": "the older form; the family's screens carry consent now",
  "PATCH /api/notes/:id": "a note is withdrawn and written again, not edited",
  "POST /api/schools/:id/safeguarding-phone": "set once for each union, by hand",
  "POST /api/safeguarding/appointments/:id/end": "no screen yet; a role is ended on People",
  "POST /api/lifts/:id": "changing a lift that is offered: it is cancelled and offered again",
  "POST /api/lifts/watch": "asked by a clock, not a person",
  "POST /api/scouts/accreditation": "scouting has no screens yet",
  "POST /api/scouts/:id/accreditation/decide": "scouting has no screens yet",
  "POST /api/notifications": "writing a notice by hand has no screen; news and the app's own notices do",
  "POST /api/scorebook/purge": "asked by a clock, not a person",
  "GET /api/export/players": "a spreadsheet for whoever runs the school's data, by hand",
  "GET /api/export/matches": "a spreadsheet for whoever runs the school's data, by hand",
};

/** Files whose one address ends in a word their caller passes in. */
const HELPERS = ["lib/phoneStep.js"];

/** Named reads no screen asks for, each with why. @type {Record<string, string>} */
const NO_READER = {
  live_score: "the score is folded from the ball log on the phone",
  shot_points: "the wagon wheel draws from the ball log; the stored points have no screen yet",
  shot_point_coverage: "goes with the stored points",
  competition_divisions: "a league in divisions has no screen yet",
  competition_discipline: "a league organiser's view of conduct has no screen yet",
  side_discipline: "a coach's view of his side's conduct has no screen yet",
  scouting_candidates: "scouting has no screens yet",
  broadcast_state: "the broadcast overlay has no screen yet",
  availability_history: "the answers a new answer replaced: no screen yet",
  roster_on: "the side as it stood on another day: no screen yet",
  trip_contacts: "who to ring for each boy on a bus: no screen yet",
  load_weeks: "a boy's weekly load as a chart: no screen yet",
  bowling_breaches: "the over limits passed, as a list: no screen yet",
  clearance_requirements: "the register already says which checks each person needs",
  memberships: "which sides a boy has been in, by date: no screen yet",
  band_changes: "who changes age group this year: no screen yet",
  my_terms_due: "her Family page asks for the terms from the read of her children",
};

/** The source with its comments blanked, so a route named in one is not a caller. */
const code = (/** @type {string} */ s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

/** Every address in a file: `/api/…` up to its closing quote, each `${…}` kept as its expression. */
function addresses(/** @type {string} */ src) {
  /** @type {{ parts: (string | { expr: string })[] }[]} */
  const out = [];
  // "…" + x + "…" is a template written another way.
  const text = src.replace(/(["'])\s*\+\s*([\w.()[\]]+)\s*\+\s*\1/g, (_, _q, x) => "$" + `{${x}}`).replace(/(["'])\s*\+\s*([\w.()[\]]+)(?=\s*[,);])/g, (_, q, x) => "$" + `{${x}}${q}`);
  for (let i = text.indexOf("/api/"); i !== -1; i = text.indexOf("/api/", i + 5)) {
    /** @type {(string | { expr: string })[]} */
    const parts = [""];
    for (let k = i; k < text.length; k++) {
      if (text[k] === "$" && text[k + 1] === "{") {
        let depth = 1, e = k + 2;
        while (e < text.length && depth) { if (text[e] === "{") depth++; else if (text[e] === "}") depth--; e++; }
        parts.push({ expr: text.slice(k + 2, e - 1) }, "");
        k = e - 1;
      } else if (/["'`\s?]/.test(text[k])) break;
      else parts[parts.length - 1] += text[k];
    }
    out.push({ parts });
  }
  return out;
}

const ID = "00000000-0000-0000-0000-000000000000";

/**
 * Whether an address as written can be this route's.
 * @param {(string | { expr: string })[]} parts  @param {string} path  @param {Set<string>} words quoted in the file
 */
function matches(parts, path, words) {
  const go = (/** @type {number} */ p, /** @type {string} */ rest) => {
    if (p === parts.length) return rest === "";
    const part = parts[p];
    if (typeof part === "string") return rest.startsWith(part) && go(p + 1, rest.slice(part.length));
    // An expression: nothing (a query string), an id, or words the file writes in quotes.
    if (go(p + 1, rest)) return true;
    if (rest.startsWith(ID) && go(p + 1, rest.slice(ID.length))) return true;
    for (let n = 1; n <= rest.length; n++) if (words.has(rest.slice(0, n)) && go(p + 1, rest.slice(n))) return true;
    return false;
  };
  return go(0, path);
}

/** @type {string[]} */
const files = [];
const walk = (/** @type {string} */ d) => {
  for (const f of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, f.name);
    if (f.isDirectory()) walk(p); else if (/\.(jsx?|mjs|tsx?)$/.test(f.name) && !/\.test\./.test(f.name)) files.push(p);
  }
};
walk(APP);
walk(SYNC);
const sources = files.map((f) => {
  const src = code(readFileSync(f, "utf8"));
  return { file: relative(APP, f), src, at: ["matches", "pilot"].flatMap((on) => addresses(src.replaceAll("$" + "{this.base}/", `/api/${on}/$` + "{id}/"))), words: new Set([...src.matchAll(/(["'`])([\w/-]{1,40})\1/g)].map((m) => m[2])) };
});
// A helper that is handed the last word of its address: the words are in the files that import it.
for (const h of HELPERS) {
  const own = sources.find((s) => s.file === h);
  const named = h.replace(/^.*\//, "");
  for (const s of sources) if (own && s !== own && s.src.includes(named)) for (const w of s.words) own.words.add(w);
}


const routes = mountedRoutes({ id: ID }).map((r) => ({ ...r, path: r.path.replace(/\([^()]*\)/g, ID) }));
const name = (/** @type {{ method: string, path: string }} */ r) => `${r.method} ${r.path.replaceAll(ID, ":id")}`;
const seen = new Map();
for (const r of routes) seen.set(name(r), sources.filter((s) => s.at.some((a) => matches(a.parts, r.path, r.from === "inline" ? new Set([...s.words, "players", "matches"]) : s.words))).map((s) => s.file));

if (process.argv.includes("--list")) for (const [r, by] of seen) console.log(`${r} => ${by.slice(0, 4).join(" ") || "NO SCREEN"}`);

const shut = [...seen].filter(([, by]) => !by.length).map(([r]) => r);
const asked = (/** @type {string} */ n) => sources.some((s) => new RegExp(`["'\`]${n}["'\`]|/api/read/${n}\\b`).test(s.src));
const reads = Object.keys(READ_QUERIES), unread = reads.filter((n) => !asked(n));
const problems = [
  ...unread.filter((n) => !NO_READER[n]).map((n) => `no screen asks for the read ${n}: give it one, or say why not in tools/check-doors.mjs`),
  ...Object.keys(NO_READER).filter((n) => !unread.includes(n)).map((n) => `the read ${n} is excused and ${reads.includes(n) ? "a screen asks for it" : "the server has none"}: take its line out`),
  ...shut.filter((r) => !NO_SCREEN[r]).map((r) => `no screen calls ${r}: give it one, or say why not in tools/check-doors.mjs`),
  ...Object.keys(NO_SCREEN).filter((r) => !seen.has(r)).map((r) => `${r} is excused and the server does not mount it: take its line out`),
  ...Object.keys(NO_SCREEN).filter((r) => seen.get(r)?.length).map((r) => `${r} is excused and ${seen.get(r)[0]} calls it: take its line out`),
];
for (const p of problems) console.log(`  ✗ ${p}`);
console.log(`\n${seen.size + reads.length - problems.length} passed, ${problems.length} failed (${shut.length} of ${seen.size} routes and ${unread.length} of ${reads.length} reads have no screen, each with its reason)`);
process.exit(problems.length ? 1 : 0);
