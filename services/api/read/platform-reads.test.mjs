// The owner's key off the read path (PLATFORM_CONTROLS slice 6a, db/167):
// what the dispatcher hands log_platform_read() for one answer, and that
// every GET route the dispatcher mounts is decided, logged or not. The rows
// themselves are db/99 §144's; the live routes are tools/smoke-who-read.mjs's.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { uuidsIn, platformReadArgs, platformReadCalls, MAX_SEEN } from "./platform-reads.mjs";

let passes = 0, fails = 0;
/** @param {string} label @param {unknown} cond @param {string} [detail] */
const ok = (label, cond, detail = "") => {
  console.log(`${cond ? "✓" : "✗"} ${label}${cond || !detail ? "" : `\n    ${detail}`}`);
  if (cond) passes++; else fails++;
};

const KID = "aaaaaaaa-0000-0000-0000-000000000005";
const MATCH = "77777777-0000-0000-0000-000000000001";
const ACCT = "88888888-0000-0000-0000-000000000009";

// ── uuidsIn: id-shaped fields only (review S5) ──
const WKID = "bbbbbbbb-0000-0000-0000-000000000001";
const body = { matchId: MATCH, rows: [{ playerId: KID.toUpperCase(), name: "R Pillay" }, { nested: [{ id: KID }] }],
               batter_id: ACCT, recordIds: "not an id", subjectIds: [WKID] };
const { ids: seen, cut: seenCut } = uuidsIn(body);
ok("the ids in id, *Id and *_id fields, nested, once each, lower-cased",
   seen.length === 3 && seen.includes(KID) && seen.includes(MATCH) && seen.includes(ACCT) && !seenCut, JSON.stringify(seen));
// A school user writes another school's child's id into a note, a label or a
// name: it is his words, not a child the answer was about.
const planted = uuidsIn({ note: `see ${WKID}`, title: WKID, body: [WKID], name: WKID, label: `${WKID}` });
ok("an id in free text (a note, a title, a name, a list of words) is never taken", planted.ids.length === 0, JSON.stringify(planted));
ok("...nor one under a key that only ends like an id word (subjectIds)", !seen.includes(WKID));
const labels = uuidsIn({ labels: { [KID]: "R Pillay" } });
ok("a map keyed by id (the ground's labels) gives its keys", labels.ids.length === 1 && labels.ids[0] === KID, JSON.stringify(labels));
ok("a list under an id field gives each id", uuidsIn({ player_ids_x: 1, team_id: [KID, MATCH] }).ids.length === 2);
ok("an answer with no ids gives none", uuidsIn({ rows: [{ name: "R Pillay" }] }).ids.length === 0);
ok("nothing at all gives none", uuidsIn(undefined).ids.length === 0 && uuidsIn(null).ids.length === 0);
const many = { rows: Array.from({ length: MAX_SEEN + 50 }, (_, i) => ({ playerId: `00000000-0000-0000-0000-${String(i).padStart(12, "0")}` })) };
const big = uuidsIn(many);
ok(`at most ${MAX_SEEN} ids are offered, and the cut is said`, big.ids.length === MAX_SEEN && big.cut === true);
ok("...and an answer under the cap says no cut", uuidsIn({ rows: [{ playerId: KID }] }).cut === false);

// ── platformReadArgs ──
{
  const [resource, ids, match, account, squad] = platformReadArgs({ resource: "fixture_sheet", subject: "match", squad: true }, MATCH, { rows: [{ name: "R Pillay" }] });
  ok("a fixture route: the fixture is the subject and among the ids, the sheet asked for",
     resource === "fixture_sheet" && ids.includes(MATCH) && match === MATCH && account === null && squad === true);
}
{
  const [, ids, match, account, squad] = platformReadArgs({ resource: "account_preview", subject: "account" }, ACCT, { active: true });
  ok("an account route: the account is the subject, no fixture, no sheet",
     ids.includes(ACCT) && match === null && account === ACCT && squad === false);
}
{
  const [, ids, match, account, squad, cut] = platformReadArgs({ resource: "public_name" }, KID, { playerId: KID });
  ok("a child's route with no subject kind: his id is offered once, nothing else is asked",
     ids.length === 1 && ids[0] === KID && match === null && account === null && squad === false && cut === false);
}
{
  const [, , , , , cut] = platformReadArgs({ resource: "match_events", subject: "match" }, MATCH, many);
  ok("a cut answer is passed on as cut", cut === true);
}
{
  const [, ids, match] = platformReadArgs({ resource: "x", subject: "match", squad: true }, "not-a-uuid", {});
  ok("a capture group that is no id is not a subject", ids.length === 0 && match === null);
}
{
  const [, , , , squad] = platformReadArgs({ resource: "x", squad: true }, MATCH, {});
  ok("the sheet is asked for only with a fixture subject", squad === false);
}

// ── A list of matches (GET /api/match-cards, review B1): a row per card, under its match ──
{
  const M2 = "77777777-0000-0000-0000-000000000004", M3 = "77777777-0000-0000-0000-000000000002";
  const def = /** @type {const} */ ({ resource: "match_cards", each: "cards" });
  const cards = { cards: [
    { matchId: MATCH, result: { matchId: MATCH, competitionId: null, result: { text: "Hilton won" } } },
    { matchId: M2.toUpperCase(), result: null, lines: { innings: [{ runs: 120, striker: WKID, nonStriker: "Home 3", batsmen: [{ id: KID, name: "R Pillay", runs: 40 }], bowlers: [] }], correctedAt: null } },
    { matchId: M3, result: null, lines: { innings: [], correctedAt: null } },
    { matchId: "nope", result: null },
  ] };
  const calls = platformReadCalls(def, undefined, cards);
  ok("a card with a result and one with an innings each give a row; a card with nothing, and an id that is no id, give none",
     calls.length === 2, JSON.stringify(calls.map((c) => c[2])));
  ok("...each under its own match as the subject (so its schools), lower-cased", calls[0][2] === MATCH && calls[1][2] === M2 && calls[0][3] === null,
     JSON.stringify(calls.map((c) => c[2])));
  ok("...filed as match_cards, never as one row for the whole list", calls.every((c) => c[0] === "match_cards"));
  ok("...the boy on a card's line named on that card's row, and on no other", calls[1][1].includes(KID) && !calls[0][1].includes(KID), JSON.stringify(calls.map((c) => c[1])));
  ok("...and each row names its own match among its ids", calls[0][1].includes(MATCH) && calls[1][1].includes(M2));
  ok("...and the boys an innings names outside its lines (the striker), as the events route's striker_id was; a name that is no id is not taken",
     calls[1][1].includes(WKID) && !calls[1][1].includes("Home 3") && !calls[0][1].includes(WKID), JSON.stringify(calls[1][1]));
  ok("an answer with no cards writes nothing", platformReadCalls(def, undefined, { cards: [] }).length === 0 && platformReadCalls(def, undefined, null).length === 0);
  ok("every other route is still one row, as before", platformReadCalls({ resource: "match_result", subject: "match" }, MATCH, { matchId: MATCH }).length === 1
     && JSON.stringify(platformReadCalls({ resource: "match_result", subject: "match" }, MATCH, { matchId: MATCH })[0]) === JSON.stringify(platformReadArgs({ resource: "match_result", subject: "match" }, MATCH, { matchId: MATCH })));
  const pr = readFileSync(fileURLToPath(new URL("./platform-reads.mjs", import.meta.url)), "utf8");
  ok("the rows of one answer are written in one transaction, and a row that fails throws (503 not_logged)",
     /runAsPrincipal\(pool, secret, bearer, async \(client\) => \{\s*for \(const args of platformReadCalls\(def, id, body\)\)\s*await client\.query\(`select log_platform_read/.test(pr));
}

// ── Every GET route the dispatcher mounts is decided ──
// server.mjs also refuses to start on a route in neither set; this reads the
// source so the omission is named without starting a server.
const src = readFileSync(fileURLToPath(new URL("../server.mjs", import.meta.url)), "utf8");
const block = (/** @type {string} */ from, /** @type {string} */ to) => {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  return a < 0 || b < 0 ? "" : src.slice(a, b);
};
const logged = block("const PLATFORM_LOGGED = new Map(", "]));");
const notLogged = block("const NOT_PLATFORM_LOGGED = new Set([", "]);");
const handlers = [...src.matchAll(/\[\s*\/\^.+?\$\/\s*,\s*"GET"\s*,\s*([A-Za-z]+\.[A-Za-z]+)/g)].map((m) => m[1]);
const named = (/** @type {string} */ text, /** @type {string} */ h) => new RegExp(`(^|[^A-Za-z.])${h.replace(".", "\\.")}([^A-Za-z]|$)`, "m").test(text);
ok(`the route tables mount GET routes (${handlers.length})`, handlers.length >= 60);
const undecided = handlers.filter((h) => !named(logged, h) && !named(notLogged, h));
ok("every GET route is in PLATFORM_LOGGED or NOT_PLATFORM_LOGGED", undecided.length === 0, undecided.join(", "));
const both = handlers.filter((h) => named(logged, h) && named(notLogged, h));
ok("...and none is in both", both.length === 0, both.join(", "));
ok("the cards' read is logged a row per card (review B1)", /\[matchCards\.cards,\s*\{ resource: "match_cards", each: "cards" \}\]/.test(logged));
for (const h of ["publicName.read", "sheet.read", "events.list", "signIn.preview", "signIn.accountSignIns", "potm.state", "results.result", "matchCards.cards"])
  ok(`${h} (a child's data) is logged for the platform`, named(logged, h));
ok("the dispatcher writes the row before the answer leaves, and refuses one it cannot write",
   /logPlatformRead\([\s\S]{0,200}?\);[\s\S]{0,400}not_logged[\s\S]{0,200}out\.flush\(\)/.test(src));
ok("...and asks whether the caller is the platform BEFORE the handler, logging only then (review S2)",
   /const logIt = asPlatform \? await isPlatformReader\([^;]*;\s*await handler\(request, out\);\s*if \(asPlatform && logIt/.test(src));
ok("the ground's names are not read as the fixture's whole side (review S3)",
   /\[groundNames\.read,\s*\{[^}]*\}\]/.test(logged) && !/\[groundNames\.read,\s*\{[^}]*squad: true/.test(logged));

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
