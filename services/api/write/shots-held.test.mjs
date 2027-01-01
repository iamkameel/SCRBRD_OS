/**
 * After the match, one boy's shots are his own (db/262): the server's half.
 *
 *   · every place in services/api that reads a ball's shot from the database is
 *     one of those below, each with why it may: a new one is red until somebody
 *     says whose shots it gives and to whom (LOG_SEEN, or shot_detail_balls()
 *     in its own SQL);
 *   · readShotsHeld()'s words for a match that is over, and none while nothing is held.
 *
 *   node services/api/write/shots-held.test.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { signToken } from "../auth/auth.mjs";
import { readShotsHeld, LOG_SEEN } from "./events-api.mjs";

const API = join(dirname(fileURLToPath(import.meta.url)), "..");
const SECRET = "shots-held-secret";
let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d = "") => { if (c) { pass++; return; } fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 600)}` : ""); };

// ── Who reads a shot ──
/** @type {Record<string, [number, string]>}  file → how many, and why it may */
const KNOWN = {
  "read/rain-api.mjs": [3, "par and the target: figures and words leave, no ball"],
  "realtime/session-routes.mjs": [1, "the handover's rebuild: the next scorer's, of a match still being played"],
  "write/check-book-api.mjs": [1, "the overs two books agree on: figures"],
  "write/match-cards.mjs": [1, "a card's totals and lines: no ball leaves, and its shots are not read at all (CARD_LOG)"],
  "write/scorebook-api.mjs": [2, "what an innings has, and the Laws over what was typed"],
  "write/second-account.mjs": [1, "two books lined up: the scoring facts and words, never a shot (facts())"],
  "write/events-api.mjs": [4, "what is sent and what is written: the Laws, a correction and a release folded on the server; what leaves is LOG_SEEN"],
};
const files = (/** @type {string} */ dir) => /** @type {string[]} */ (readdirSync(dir, { recursive: true })).map(String)
  .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && !f.includes("node_modules"));
/** @type {Record<string, number>} */ const found = {};
for (const f of files(API)) {
  const n = (readFileSync(join(API, f), "utf8").match(/\$\{EVENT_COLUMNS[\s\S]{0,420}?\bfrom\s+ball_event/g) ?? []).length;
  if (n) found[relative(".", f)] = n;
}
ok("the whole log is read from the table only where it is known to stay on the server",
  JSON.stringify(Object.entries(found).sort()) === JSON.stringify(Object.entries(KNOWN).map(([f, [n]]) => [f, n]).sort()), JSON.stringify(found));

/** A ball's shot named in a statement: b.shot, b.theta … */
const NAMED = /\bb\.(shot|contact|trajectory|seg|zone|theta|radius|placement_source|placement_null|close_position)\b/;
const reads = readFileSync(join(API, "read/read-api.mjs"), "utf8");
/** Each read's own text, by its name, without its comments. */
const texts = reads.split(/^ {2}(?=\w+: \{$)/m).slice(1).map((t) => ({ name: String(t.match(/^\w+/)?.[0]), text: t.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "") }));
const naming = texts.filter((t) => NAMED.test(t.text));
ok("reads were found at all", texts.length > 100, texts.length);
// Pulled up into the query it would be asked again of every ball: a minute for a match (the phases read, 31 Dec 2026).
for (const f of ["services/api/write/events-api.mjs", "services/api/read/read-api.mjs"]) {
  const asks = [...readFileSync(f, "utf8").matchAll(/(.{0,30})\(select shot_detail_balls\(/g)];
  ok(`${f}: each query asks it once, and not of every row`, asks.length > 0 && asks.every((a) => a[1].endsWith("with d as materialized ")), asks.map((a) => a[1]));
}
ok("every read that names a ball's shot asks whose it is", naming.map((t) => t.name).join() === "shot_points,player_shot_points,player_shot_meets,phases" && naming.every((t) => /shot_detail_(balls|matches)\(\$1\)/.test(t.text)),
  naming.map((t) => t.name).join(" "));
for (const f of files(API).filter((x) => x !== "read/read-api.mjs")) {
  const at = [...readFileSync(join(API, f), "utf8").matchAll(/`[^`]*`/g)].map((m) => m[0]).filter((s) => /\bselect\b/i.test(s) && NAMED.test(s));
  ok(`${f}: no statement of its own names a ball's shot`, at.length === 0, at[0]);
}

// ── What a reader is told is held ──
/** @param {number[] | null} seqs */
const fake = (seqs) => ({
  connect: async () => ({
    release() {},
    /** @param {string} text */
    query: async (text) => /shot_detail_balls/.test(text) ? { rows: [{ seqs }] }
      : /shot_sectors_over/.test(text) ? { rows: [
        { innings: 0, bowler_id: null, sector: 2, shots: 3 }, { innings: 0, bowler_id: null, sector: 5, shots: 4 },
        { innings: 0, bowler_id: "w", sector: null, shots: null }, { innings: 1, bowler_id: null, sector: null, shots: null }] }
      : /ball_event_live/.test(text) ? { rows: [{ striker_id: "a" }] } : { rows: [{}], rowCount: 1 },
  }),
});
const BALLS = /** @type {any} */ ([{ kind: "ball", seq: 1, striker_id: "a" }, { kind: "ball", seq: 2, striker_id: "b" }]);
const who = `Bearer ${signToken({ userId: "u", deviceId: "d", sessionId: "5e551011-0000-4000-8000-000000000001", epoch: 0 }, SECRET)}`;
const told = await readShotsHeld(/** @type {any} */ (fake([1])), SECRET, who, "m", BALLS);
ok("over: whose he has, each innings' chart by sector, and one that is held said as held", JSON.stringify(told) === JSON.stringify({
  boys: ["a"],
  side: [{ innings: 0, held: false, sectors: [{ sector: 2, shots: 3 }, { sector: 5, shots: 4 }] }, { innings: 1, held: true, sectors: [] }],
  bowlers: [{ innings: 0, bowler: "w", held: true, sectors: [] }],
}), JSON.stringify(told));
ok("live: nothing is said", await readShotsHeld(/** @type {any} */ (fake(null)), SECRET, who, "m", BALLS) === null);
ok("a match with no ball: nothing is asked", await readShotsHeld(/** @type {any} */ (null), SECRET, who, "m", []) === null);
ok("the log is asked of the database's own answer", /from match_log_seen\(\$1, \$2\)/.test(LOG_SEEN));

console.log(`\nSHOTS HELD: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
