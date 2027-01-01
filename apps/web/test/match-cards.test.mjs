/**
 * GET /api/match-cards (match-cards.mjs): a list's cards in one read, with the
 * figures exactly as the per-match reads gave them.
 *
 * Held here, with no database:
 *
 *   - THE SAME FIGURES. For every invented scorebook (packages/scoring
 *     test/scorebook/books, whole matches scored through the pad's event
 *     path) and every result log: the log as the database would hand it
 *     back, folded once the old way (the events route's rows, as JSON, folded
 *     in the browser) and once the new way (the rows folded on the server,
 *     each innings cut to cardInnings(), as JSON). Every figure the homes draw
 *     from them is the same: the card's sentence and both scores
 *     (cardModel, for a finished match: the live one keeps its own read of the
 *     log), our boys' lines and the leaders (matchSummary, leaders),
 *     the last match's words (lastMatchWords), and when it was corrected
 *     (correctedAtOf against lib/corrections.js)
 *   - less leaves: no ball log, no over log, no partnership, no squad
 *   - the ids asked: UUIDs, each once, at most MAX_CARDS, or refused
 *   - wired: one route, a GET, logged under the platform key, and run as the
 *     caller (runAsPrincipal), with GET /result's own function
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/match-cards.test.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deriveMatch, fromRow, toRow } from "@scrbrd/scoring";
import { CARD_LOG, MAX_CARDS, cardInnings, carded, correctedAtOf, idsOf, movedAtOf } from "../../../services/api/write/match-cards.mjs";
import { parseScorebook } from "../../../packages/scoring/test/scorebook/format.mjs";
import { buildLog, contextOf } from "../../../packages/scoring/test/scorebook/harness.mjs";
import { RESULT_LOGS, RESULT_STARTS_AT } from "../../../packages/scoring/test/result-logs.mjs";
import { cardModel, scoresOf } from "../src/lib/matchCard.js";
import { lastMatchWords, leaders, matchSummary } from "../src/lib/recentMatches.js";
import { correctedAt, correctedInnings, correctionsOf } from "../src/lib/corrections.js";
import { matchLine } from "../src/lib/figureWords.js";
import { resultText } from "../src/lib/matchCentre.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(JSON.stringify(d)).slice(0, 400)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const here = join(dirname(fileURLToPath(import.meta.url)), "../../../services/api/write");
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
const NOW = Date.parse("2026-12-04T10:00:00Z");

/**
 * A log as ball_event would hold it: toRow()'s columns, a seq, the server's
 * time, a recovered flag where asked, and pg's types for the two times.
 * @param {any[]} log  @param {Set<number>} [recovered]
 */
function rowsOf(log, recovered = new Set()) {
  return log.map((ev, i) => {
    const r = toRow(ev);
    return { ...r, seq: i + 1, epoch: 0, idempotency_key: ev.id ?? `k-${i + 1}`, client_ts: new Date(r.client_ts),
             server_ts: new Date(Date.parse("2026-11-01T09:00:00Z") + i * 1000), recovered: recovered.has(i + 1) };
  });
}

/** The old way: the events route's answer, as the browser received it, folded there. @param {any[]} rows @param {any} ctx */
function before(rows, ctx) {
  const wire = JSON.parse(JSON.stringify({ events: rows, fold: ctx }));
  const evs = wire.events.map(fromRow);
  const recovered = new Map(wire.events.filter((/** @type {any} */ r) => r.recovered).map((/** @type {any} */ r) => [r.seq, Date.parse(r.server_ts)]));
  const { innings, result } = deriveMatch(evs, wire.fold ?? {}), list = correctionsOf(evs, recovered), by = correctedInnings(evs, list, innings);
  return { innings, result: result ?? null, correctedAt: correctedAt(list), movedAt: innings.map((inn) => by.get(inn) ?? null) };
}

/** The new way: folded on the server from the same rows, cut to the card, sent as JSON. @param {any[]} rows @param {any} ctx */
function after(rows, ctx) {
  const evs = rows.map(fromRow);
  const { innings, result } = deriveMatch(evs, ctx);
  const recovered = new Map(rows.filter((r) => r.recovered).map((r) => [r.seq, r.server_ts.getTime()]));
  return JSON.parse(JSON.stringify({ innings: innings.map(cardInnings), result: result ?? null, correctedAt: correctedAtOf(evs, recovered), movedAt: movedAtOf(evs, recovered) }));
}

/** Every figure a home draws from a match's fold, from one reading of it. @param {any} match @param {any} lines */
function drawn(match, lines) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const end of /** @type {const} */ (["home", "away"])) {
    const s = matchSummary({ match, end, theirName: "Them", route: null, innings: lines.innings, correctedAt: lines.correctedAt });
    out[end] = { summary: s, words: lastMatchWords(s, true), leaders: leaders([s.boys]),
      card: cardModel(/** @type {any} */ ({ match, fold: { innings: lines.innings, result: null }, ownEnd: end, now: NOW })),
      scores: scoresOf(match, lines.innings) };
  }
  return out;
}

/** A family's played row, for every boy of both sides: his line to him and to his parent, the result and the card. @param {any} match @param {any} f */
function familyRow(match, f) {
  const boys = [...new Set(f.innings.flatMap((/** @type {any} */ i) => [...(i?.batsmen ?? []), ...(i?.bowlers ?? [])].map((/** @type {any} */ b) => b.id)))].sort();
  const said = resultText(match, f.result, { innings: f.innings });
  return { boys: boys.map((id) => ["self", "family"].map((voice) => matchLine(f.innings, id, { voice: /** @type {any} */ (voice), movedAt: f.movedAt, clock: (ms) => `at ${ms}` }))), said,
    cards: ["home", "away"].map((end) => cardModel(/** @type {any} */ ({ match, fold: { innings: f.innings, result: f.result }, resultSaid: said, ownEnd: end, now: NOW }))) };
}

group("The same figures, scorebook by scorebook");
{
  const books = join(here, "../../../packages/scoring/test/scorebook/books");
  const files = readdirSync(books).filter((f) => f.endsWith(".scorebook")).sort();
  ok("the invented scorebooks are there", files.length >= 5, files.length);
  for (const f of files) {
    const book = parseScorebook(readFileSync(join(books, f), "utf8"), f);
    const { log } = buildLog(book);
    const ctx = contextOf(book);
    const [home, away] = book.sides;
    const match = { id: f, status: "complete", homeTeam: home, awayTeam: away, date: book.date };
    const rows = rowsOf(log);
    const was = before(rows, ctx), now = after(rows, ctx);
    const a = drawn(match, was), b = drawn(match, now);
    ok(`${book.match}: every figure drawn is the same`, same(a, b), { was: a.home.summary.line, now: b.home.summary.line });
    ok(`${book.match}: ...and there are figures to compare (our boys' lines)`, a.home.summary.boys.length > 0 && a.away.summary.boys.length > 0);
    const totals = (/** @type {any[]} */ xs) => xs.map((i) => [i.runs, i.wickets, i.balls]);
    const fam = familyRow(match, was);
    ok(`${book.match}: a family's played row says the same of every boy`, fam.boys.flat().filter(Boolean).length > 20 && same(fam, familyRow(match, now)));
    ok(`${book.match}: the totals on the card are the fold's`, same(totals(was.innings), totals(now.innings)));
  }
}

group("The same figures, over the result logs (ties, revised targets, abandonments, penalty runs)");
for (const r of RESULT_LOGS) {
  const ctx = { startsAt: RESULT_STARTS_AT, ...(r.play ? { conditions: r.play } : {}) };
  // The cards are a FINISHED match's (Recent matches, Last match): the live match keeps its own read of its log,
  // whose ball-by-ball the in-play sentence reads ("Innings break" before the chase's first ball).
  const match = { id: r.name, status: "complete", calledOff: r.status === "abandoned", homeTeam: "1XI", awayTeam: "Kearsney", date: "2026-10-03" };
  const rows = rowsOf(r.log);
  ok(`${r.name}`, same(drawn(match, before(rows, ctx)), drawn(match, after(rows, ctx))));
  ok(`${r.name}: and in a family's list`, same(familyRow(match, before(rows, ctx)), familyRow(match, after(rows, ctx))));
}

group("When it was corrected: the screens' own rule");
{
  const book = parseScorebook(readFileSync(join(here, "../../../packages/scoring/test/scorebook/books/INV-01.scorebook"), "utf8"), "INV-01");
  const { log } = buildLog(book);
  const ctx = contextOf(book);
  const plain = rowsOf(log);
  ok("a log nobody corrected: none", before(plain, ctx).correctedAt === null && after(plain, ctx).correctedAt === null);
  const rec = rowsOf(log, new Set([7, 20]));
  const b = before(rec, ctx).correctedAt, a = after(rec, ctx).correctedAt;
  ok("a recovered ball: the server's time it was taken, as the card said it", b != null && a === b, { b, a });
  ok("...beside the innings it is in, and no other", same(before(rec, ctx).movedAt, after(rec, ctx).movedAt) && after(rec, ctx).movedAt.filter((/** @type {any} */ t) => t != null).length === 1, after(rec, ctx).movedAt);
  // An approved amendment's void of a ball that counts, at its own time; a void with no amendment (a live undo) is no correction.
  const target = /** @type {any} */ (log.find((e) => e.kind !== "innings_start" && /** @type {any} */ (e).id != null) ?? log[5]);
  const tAt = Date.parse("2026-11-02T10:00:00Z");
  const withVoid = [...log, { kind: "void", innings: target.innings ?? 0, target: target.id, amendment: "amd-1", clientTs: tAt, id: "void-1" },
                            { kind: "void", innings: target.innings ?? 0, target: "nothing", clientTs: tAt + 5000, id: "void-2" }];
  const vr = rowsOf(withVoid);
  ok("an approved amendment's void: its own time, the same both ways", before(vr, ctx).correctedAt === after(vr, ctx).correctedAt
     && same(before(vr, ctx).movedAt, after(vr, ctx).movedAt) && (target.id == null || after(vr, ctx).correctedAt === tAt), { b: before(vr, ctx).correctedAt, a: after(vr, ctx).correctedAt, target: target.id });
}

group("Less leaves: the card's fields, no ball");
{
  const book = parseScorebook(readFileSync(join(here, "../../../packages/scoring/test/scorebook/books/INV-01.scorebook"), "utf8"), "INV-01");
  const { log } = buildLog(book);
  const inn = deriveMatch(log, contextOf(book)).innings[0];
  const c = cardInnings(inn);
  ok("no ball log, over log, partnerships or squads", !("ballLog" in c) && !("overLog" in c) && !("partnerships" in c) && !("squad" in c) && !("bowlingSquad" in c));
  ok("...the innings' totals and sides", c.runs === inn.runs && c.wickets === inn.wickets && c.balls === inn.balls && c.battingTeam === inn.battingTeam && c.complete === inn.complete);
  ok("...and each line's plain figures only", c.batsmen.every((/** @type {any} */ b) => Object.values(b).every((v) => v === null || typeof v !== "object")) && c.batsmen.length === inn.batsmen.length);
  ok("a fold that is not there stays not there", cardInnings(null) === null);
  ok("the card's answer is far smaller than the log it stands for", JSON.stringify(deriveMatch(log, contextOf(book)).innings.map(cardInnings)).length * 3 < JSON.stringify(rowsOf(log)).length);
}

group("The ids asked");
{
  const ID = (/** @type {number} */ n) => `99999999-0000-0000-0000-${String(n).padStart(12, "0")}`;
  ok("none asked: refused", idsOf("").error === "ids_required" && idsOf(undefined).error === "ids_required");
  const odd = idsOf(`${ID(1)},nope`);
  ok("one that is not a UUID does not refuse the list (review N1): taken, and the route answers its card null unread",
     same(odd.ids, [ID(1), "nope"]) && /UUID\.test\(id\) \? await cardOf\(client, id, lines\) : \{ matchId: id, result: null/.test(readFileSync(join(here, "match-cards.mjs"), "utf8")), odd);
  ok(`more than ${MAX_CARDS}: refused`, idsOf(Array.from({ length: MAX_CARDS + 1 }, (_, i) => ID(i)).join(",")).error === "too_many_ids");
  ok(`${MAX_CARDS}: taken`, idsOf(Array.from({ length: MAX_CARDS }, (_, i) => ID(i)).join(",")).ids?.length === MAX_CARDS);
  const got = idsOf(`${ID(1).toUpperCase()}, ${ID(2)},${ID(1)}`);
  ok("each once, lower case, in the order asked", same(got.ids, [ID(1), ID(2)]), got);
}

group("Lines for a finished match only (review N5): a live match is drawn from its own /events");
{
  ok("a finished match's card carries lines", carded({ status: "complete" }) === true);
  for (const status of ["live", "scheduled", "postponed", "abandoned"]) ok(`a ${status} match's does not`, carded({ status }) === false);
  ok("nor one whose result route refused it", carded(null) === false);
  const route = readFileSync(join(here, "match-cards.mjs"), "utf8");
  ok("the route folds lines only where carded()", /if \(lines && carded\(result\)\)/.test(route));
  // What the in-play sentence reads and the card leaves out: why a live card must not be drawn from these.
  const book = parseScorebook(readFileSync(join(here, "../../../packages/scoring/test/scorebook/books/INV-01.scorebook"), "utf8"), "INV-01");
  const inn = cardInnings(deriveMatch(buildLog(book).log, contextOf(book)).innings[1]);
  ok("...which matters: the card's innings has no ball log, extras or interruptions", !("ballLog" in inn) && !("extras" in inn) && !("interruptions" in inn));
}

group("Failures and connections (review S1, S2, N4)");
{
  const route = readFileSync(join(here, "match-cards.mjs"), "utf8");
  ok("a read that failed for any reason but a refusal is logged before its rollback",
     /catch \(e\) \{ failed\("result", e\); await client\.query\("rollback to savepoint card"\); \}/.test(route)
     && /catch \(e\) \{ failed\("lines", e\); await client\.query\("rollback to savepoint card"\); \}/.test(route)
     && /e\?\.code === "42501"[\s\S]{0,80}console\.error\(`match-cards \$\{what\} →`, safeErr\(e\)\)/.test(route));
  ok("one connection a request: a single runAsPrincipal, the matches one after another, no workers",
     (route.match(/runAsPrincipal\(/g) ?? []).length === 1 && /for \(const id of ids\) out\.push/.test(route) && !/WORKERS|Promise\.all/.test(route));
}

group("Wired: one GET, as the caller, logged, with GET /result's own function");
{
  const server = readFileSync(join(here, "../server.mjs"), "utf8");
  const route = readFileSync(join(here, "match-cards.mjs"), "utf8");
  const results = readFileSync(join(here, "results-api.mjs"), "utf8");
  ok("the route: GET /api/match-cards", /\[\/\^\\\/api\\\/match-cards\$\/,\s+"GET",\s+matchCards\.cards\]/.test(server));
  ok("its answer is logged under the platform key, a row per card under its match (review B1)", /\[matchCards\.cards,\s+\{ resource: "match_cards", each: "cards" \}\]/.test(server));
  ok("every query runs as the caller", /runAsPrincipal\(pool, secret, req\.headers\?\.authorization/.test(route) && !/pool\.query\(/.test(route));
  ok("the result is GET /result's own function, used by both", /resultBody\(client, id\)/.test(route) && /runAsPrincipal\(pool, secret, as\(req\), \(client\) => resultBody\(client, id\)\)/.test(results));
  ok("the log is the events route's columns, the payload as this reader may have it", /CARD_LOG, \[id\]/.test(route) && (route.match(/from ball_event\b/g) ?? []).length === 1
     && /in \('retire', 'bowler', 'bowler_suspended'\) then ball_event_payload_seen\(match_id, kind, ball_type, bowler_id, payload\)/.test(CARD_LOG));
  const SHOTS = ["shot", "contact", "trajectory", "seg", "zone", "theta", "radius", "placement_source", "placement_null", "close_position"];
  ok("...and no ball's shot is read for a card: each of its columns is null", SHOTS.every((c) => CARD_LOG.includes(`null as ${c}`)) && (CARD_LOG.match(/null as /g) ?? []).length === SHOTS.length, CARD_LOG);
  ok("and the fold's context is the events route's", /matchFoldContext\(client, id\)/.test(route));
  ok("one match that refuses leaves the rest (a savepoint each)", /savepoint card/.test(route) && /rollback to savepoint card/.test(route));
}

console.log(`\n${"─".repeat(52)}\nMATCH CARDS: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
