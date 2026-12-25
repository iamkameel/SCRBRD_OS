/**
 * One way to set up a match (redesign slice 21; DESIGN_DIRECTION_SLICES §6).
 *
 *   A  The words: four steps, in one order; one primary per step named for
 *      what it does next; Back names the step it returns to; the toss read
 *      back on its button ("Northfield bat first").
 *   B  The toss is never filled in (Q12): a blank setup holds no answer, half
 *      an answer is none, and a draft kept before slice 21 asks it again.
 *      The setup's numbers and the fixture's rule (battingFirst) agree on
 *      who bats for every answer.
 *   C  GOLDEN: for a fixed set of answers, the opening events from the new
 *      flow equal the ones origin/main's code wrote, frozen in
 *      match-setup.golden.json: the demonstration, a Practice Match by
 *      position, one with typed names, a Pilot Match, and a fixture (its
 *      first innings_start, firstInningsSides).
 *   D  "Same as last match": steps 1 and 2 from the last match on this
 *      phone, never the toss or the openers. A Practice Match gets last
 *      time's names back; a Pilot Match comes back BY POSITION, and no name
 *      reaches what is sent until "Add last time's names" is tapped
 *      (question 4, settled 2 Dec). A Pilot Match past its names' date
 *      brings back nothing to add.
 *   E  A fixture's first two steps, read, not asked.
 *
 *   node apps/web/test/match-setup.test.mjs
 */
import { readFileSync } from "node:fs";

const disk = new Map();
const ls = {};
for (const [k, f] of Object.entries({
  getItem: (/** @type {string} */ key) => (disk.has(key) ? disk.get(key) : null),
  setItem: (/** @type {string} */ key, /** @type {unknown} */ v) => { disk.set(key, String(v)); /** @type {any} */ (ls)[key] = String(v); },
  removeItem: (/** @type {string} */ key) => { disk.delete(key); delete /** @type {any} */ (ls)[key]; },
})) Object.defineProperty(ls, k, { value: f, enumerable: false });
globalThis.localStorage = /** @type {any} */ (ls);
globalThis.fetch = async () => { throw new Error("no network in this suite"); };
// Slot ids made deterministic, as they were when the golden file was frozen.
let seq = 0;
Object.defineProperty(globalThis.crypto, "randomUUID", { value: () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, configurable: true });

const practice = await import("../src/lib/practice.js");
const P = await import("../src/lib/pilot.js");
const M = await import("../src/lib/matchSetup.js");
const { openingEvents } = await import("../src/scorer/opening.js");
const { INT_TEAMS } = await import("../src/scorer/teams.js");
const { battingFirst, firstInningsSides, inningsStart } = await import("@scrbrd/scoring");

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
/** Events as the log would hold them, less the clock each was made at (two builds a millisecond apart are the same events). @param {any} x */
const timeless = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k === "clientTs" ? undefined : v)));
const sameEvents = (/** @type {unknown} */ a, /** @type {unknown} */ b) => same(timeless(a), timeless(b));
const ANSWERS = /** @type {const} */ ([
  { wonBy: "home", decision: "bat" }, { wonBy: "home", decision: "bowl" },
  { wonBy: "away", decision: "bat" }, { wonBy: "away", decision: "bowl" },
]);

group("A. The words");
{
  ok("four steps, in one order", M.SETUP_STEPS.join(" | ") === "The match | The sides | The toss | The openers");
  ok("a step's line: Step 2 of 4 · The sides", M.stepLine(1) === "Step 2 of 4 · The sides");
  ok("Back names the step it returns to", M.backWords(0) === "Back to the match" && M.backWords(2) === "Back to the toss");
  ok("one primary per step, named for what it does next",
     M.NEXT_WORDS.match === "Next: the sides" && M.NEXT_WORDS.sides === "Next: the toss" && M.NEXT_WORDS.start === "Start the match");
  ok("the toss read back on its button", M.tossReadBack("Northfield") === "Northfield bat first");
}

group("B. The toss is never filled in");
{
  const d = practice.blankDraft();
  ok("a blank setup holds no answer", d.toss === null && d.bat === null && M.firstIndex(d) === null);
  ok("half an answer is none", same(M.tossIndex({ wonBy: "home", decision: null }), { toss: null, bat: null })
     && same(M.tossIndex({ wonBy: null, decision: "bowl" }), { toss: null, bat: null }));
  for (const a of ANSWERS) {
    const n = M.tossIndex(a);
    ok(`${a.wonBy} won and chose to ${a.decision}: the setup and the fixture's rule agree on who bats`,
       M.firstIndex(n) === (battingFirst(a) === "home" ? 0 : 1) && same(M.tossAnswer(n), a), JSON.stringify(n));
  }
  const v1 = { v: 1, step: 3, teams: d.teams, squads: [[], []], toss: 0, bat: 0 };
  const m1 = practice.draftFromV1(v1);
  ok("a draft kept before slice 21, on its second squad, reopens on the sides with its toss unasked",
     m1.v === 2 && m1.step === 1 && m1.toss === null && m1.bat === null);
  const m5 = practice.draftFromV1({ ...v1, step: 5, toss: 1, bat: 0 });
  ok("...one already on its openers keeps the toss it answered, on the openers", m5.step === 3 && m5.toss === 1 && m5.bat === 0);
  ok("...one on its toss is asked it again", practice.draftFromV1({ ...v1, step: 4 }).toss === null && practice.draftFromV1({ ...v1, step: 4 }).step === 2);
}

group("C. Golden: the same answers open the events origin/main's code opened");
{
  // Frozen from origin/main's code (dd53b412) for all five paths, before
  // slice 21 touched them: match-setup.golden.json. The branch's own flow
  // builds each path's config from the same answers; its events must equal
  // the frozen ones. Slot ids are made deterministic on both sides.
  const golden = JSON.parse(readFileSync(new URL("./match-setup.golden.json", import.meta.url), "utf8")).events;
  const key = (/** @type {string} */ path, /** @type {any} */ a) => `${path}:${a.wonBy}-${a.decision}`;
  const against = (/** @type {string} */ path, /** @type {any} */ a, /** @type {any} */ events) => {
    const want = golden[key(path, a)];
    // One key since (24 Dec 2026, Law 13.4): the scorer's own list is the side.
    const starts = events.flat().filter((/** @type {any} */ e) => e.kind === "innings_start");
    // (A fixture opens its innings in engine.jsx, from the side its coach named: the browser walk reads that one.)
    if (path !== "fixture") ok(`${path}, ${a.wonBy} ${a.decision}: each innings says whether its list is the side`, starts.length === 2 && starts.every((/** @type {any} */ e) => e.side === (e.squad.length >= 2 ? "named" : "listed")));
    for (const e of starts) delete e.side;
    ok(`${path}, ${a.wonBy} won and chose to ${a.decision}: the opening events origin/main wrote`,
       !!want && sameEvents(events, want), JSON.stringify(timeless(events)).slice(0, 300));
  };
  ok("the frozen file holds all five paths, four answers each", Object.keys(golden).length === 20);

  // ── The demonstration: its sides from the roster, the toss as answered ──
  for (const a of ANSWERS) {
    const { toss, bat } = /** @type {{toss: number, bat: number}} */ (M.tossIndex(a));
    const first = /** @type {number} */ (M.firstIndex({ toss, bat }));
    const keys = ["Australia", "India"];
    const squads = keys.map((k) => M.rosterSquad(INT_TEAMS[k]));
    const xi = squads.map((sq) => practice.lineUp(sq).xi);
    const cfg = M.demoCfg({ team1: keys[0], team2: keys[1], overs: 20, toss, bat, captureProfile: "full", squads, opener1: xi[first][0], opener2: xi[first][1], openBowler: xi[1 - first][7] });
    against("demonstration", a, openingEvents(cfg, { intTeams: INT_TEAMS }));
  }

  // ── A Practice Match: by position, and with typed names ──
  const HOME = Array.from({ length: 11 }, (_, i) => `Alpha ${i + 1}`);
  const AWAY = HOME.map((n) => n.replace("Alpha", "Bravo"));
  const base = { ...practice.blankDraft(), teams: [{ school: "Hilton", division: "U13", cls: "B" }, { school: "Kearsney", division: "U13", cls: "B" }], overs: 20 };
  for (const [path, squads] of /** @type {const} */ ([["practice-by-position", [[], []]], ["practice-typed", [practice.addNames([], HOME), practice.addNames([], AWAY)]]])) {
    for (const a of ANSWERS) {
      const d = { ...base, squads, ...M.tossIndex(a) };
      const lu = practice.playingSquads(squads).map(practice.lineUp);
      const f = /** @type {number} */ (M.firstIndex(d));
      against(path, a, openingEvents(practice.practiceCfg(d, { id: "practice-golden", opener1: lu[f].xi[0], opener2: lu[f].xi[1], openBowler: lu[1 - f].xi[0] })));
    }
  }

  // ── A Pilot Match ──
  for (const a of ANSWERS) {
    seq = 0;
    const d = { ...base, squads: [practice.addNames([], HOME), []], ...M.tossIndex(a) };
    const slots = P.pilotSlots(d);
    const lu = practice.playingSquads(d.squads).map(practice.lineUp);
    const f = /** @type {number} */ (M.firstIndex(d));
    against("pilot", a, openingEvents(P.pilotCfg(d, { id: "pilot-00000000-0000-4000-8000-000000000000", opener1: lu[f].xi[0], opener2: lu[f].xi[1], openBowler: lu[1 - f].xi[0] }, slots)));
  }

  // ── A school fixture: the toss sheet's answer opens the innings by the rule it always has ──
  {
    const fixture = { team1: "HIL 1XI", team2: "Kearsney College", teamKey1: "HIL 1XI", teamKey2: "Kearsney College" };
    const homeSquad = [{ id: "p1", name: "T Bekker" }, { id: "p2", name: "S Naidoo" }];
    for (const a of ANSWERS) {
      against("fixture", a, [[inningsStart({ ...firstInningsSides({ batsFirst: /** @type {any} */ (battingFirst(a)), fixture, homeSquad, awaySquad: null }), overs: 20, captureProfile: "quick" })]]);
    }
  }
}

group("D. Same as last match");
{
  const HOME = ["Qa Canarytest", "Alpha Two", "Alpha Three", "Alpha Four", "Alpha Five", "Alpha Six", "Alpha Seven", "Alpha Eight", "Alpha Nine", "Alpha Ten", "Alpha Eleven", "Alpha Twelve"];
  const AWAY = HOME.map((n, i) => `Bravo ${i + 1}`);
  const lastDraft = {
    ...practice.blankDraft(),
    teams: [{ school: "Hilton", division: "U13", cls: "B" }, { school: "Kearsney", division: "U13", cls: "B" }],
    overs: 30, oversText: "30", venue: { name: "Main Oval", lat: -29.5, lon: 30.2, accuracy_m: 10 },
    squads: [practice.toggleTwelfth(practice.addNames([], HOME), 11), practice.addNames([], AWAY.slice(0, 11))],
    toss: 1, bat: 0,
  };
  const lastPractice = practice.practiceRecord(lastDraft, "practice-last", 1794400000000);
  const fresh = practice.blankDraft();

  const pr = M.sameAsLast(fresh, lastPractice, { pilot: false });
  ok("a Practice Match: the sides, the overs and the ground come back", same(pr.teams, lastDraft.teams) && pr.overs === 30 && pr.oversCustom === false && pr.venue.name === "Main Oval");
  ok("...and last time's names, in their order, the twelfth man marked",
     same(pr.squads[0].map((p) => p.name), HOME) && pr.squads[0][11].twelfth === true && pr.squads[1].length === 11 && !pr.squads.flat().some(practice.isPosition));
  ok("...never the toss, never the openers, never the phone's position or the weather",
     pr.toss === null && pr.bat === null && !("opener1" in pr) && pr.venue.lat === null && pr.weather.condition === null);
  ok("...and it said what it would bring back", M.lastMatchWords(lastPractice) === "Hilton U13B v Kearsney U13B · 30 overs");

  const pl = M.sameAsLast(fresh, lastPractice, { pilot: true });
  ok("a Pilot Match comes back BY POSITION: no name in its squads", pl.squads.every((sq) => sq.length === 11 && sq.every(practice.isPosition)) && same(pl.teams, lastDraft.teams));
  {
    const started = { ...pl, ...M.tossIndex({ wonBy: "home", decision: "bat" }) };
    const slots = P.pilotSlots(started);
    const typedAny = practice.hasTypedNames(started.squads[0]) || practice.hasTypedNames(started.squads[1]);
    const rec = P.pilotRecord(started, "pilot-00000000-0000-4000-8000-000000000001", slots, 1794400000000, { namesMayGo: typedAny }); // the server says names may go (true), and the scorer typed some
    const sent = JSON.stringify([P.createBody(rec, { sidesMayGo: rec.pilot.namesMayGo }), P.namesBody(rec)]);
    ok("...so nothing about it that could be sent holds a name nobody chose today",
       !rec.pilot.namesMayGo && P.namesBody(rec).rows.length === 0 && !HOME.concat(AWAY).some((n) => sent.includes(n)), sent.slice(0, 300));
  }
  ok("...and last time's names are one tap away", M.lastHasNames(lastPractice));
  const named = M.withLastNames(pl, lastPractice);
  ok("\"Add last time's names\" puts them back, chosen", same(named.squads[0].map((p) => p.name), HOME) && named.toss === null);
  {
    const started = { ...named, ...M.tossIndex({ wonBy: "home", decision: "bat" }) };
    const slots = P.pilotSlots(started);
    const rec = P.pilotRecord(started, "pilot-00000000-0000-4000-8000-000000000002", slots, 1794400000000, { namesMayGo: true });
    ok("...and only then are they offered to SCRBRD (where the server says names may go)", P.namesBody(rec).rows.some((r) => r.name === "Qa Canarytest"));
  }

  // The race (the review's HIGH, 11 Dec): the pilot status arrives up to 4s
  // late, so the set-up first draws as a Practice Match, and "Same as last
  // match" tapped then brings back names. Nothing may send them.
  {
    const SERVER_SAYS_NAMES = true;
    const sendable = (/** @type {any} */ d, /** @type {string} */ id) => {
      const slots = M.chosenNamesOnly(P.pilotSlots(d), d);
      const rec = P.pilotRecord(d, id, slots, 1794400000000, { namesMayGo: SERVER_SAYS_NAMES && slots.names });
      return { rec, text: JSON.stringify([P.createBody(rec, { sidesMayGo: rec.pilot.namesMayGo }), P.namesBody(rec)]) };
    };
    const noName = (/** @type {string} */ t) => !HOME.concat(AWAY).some((n) => t.includes(n));
    const early = M.fillSameAsLast(fresh, lastPractice, { live: false });
    ok("tapped while drawn as a Practice Match: last time's names, the mode fixed as practice, both sides flagged",
       early.mode === "practice" && same(M.fromLastOf(early), [true, true]) && same(early.squads[0].map((p) => p.name), HOME));
    ok("...so the status arriving after (mode ?? \"pilot\") does not make it live", (early.mode ?? "pilot") !== "pilot");
    const live = M.unchosenToPositions({ ...early, mode: "pilot" });
    ok("chosen live after: both sides back to positions, their flags cleared",
       live.squads.every((sq) => sq.every(practice.isPosition)) && same(M.fromLastOf(live), [false, false]));
    {
      const { rec, text } = sendable({ ...live, ...M.tossIndex({ wonBy: "home", decision: "bat" }) }, "pilot-00000000-0000-4000-8000-000000000011");
      ok("...and nothing that could be sent holds a name", !rec.pilot.namesMayGo && P.namesBody(rec).rows.length === 0 && noName(text), text.slice(0, 300));
    }
    // Belt and braces: the screens failed to put them back, and the match went live with them.
    {
      const { rec, text } = sendable({ ...early, mode: "pilot", ...M.tossIndex({ wonBy: "home", decision: "bat" }) }, "pilot-00000000-0000-4000-8000-000000000012");
      ok("the send path refuses a flagged side's names even so: no name in the roster, namesMayGo off",
         !rec.pilot.namesMayGo && P.namesBody(rec).rows.length === 0 && noName(text), text.slice(0, 300));
    }
    // An edit to one side keeps the other's flag (the review: setSquad cleared both).
    {
      const edited = { ...early, squads: [practice.addNames(practice.removeAt(early.squads[0], 0), ["Zulu New"]), early.squads[1]] };
      ok("an edit to one side leaves both flags", same(M.fromLastOf(edited), [true, true]));
      const { rec, text } = sendable({ ...edited, mode: "pilot", ...M.tossIndex({ wonBy: "away", decision: "bowl" }) }, "pilot-00000000-0000-4000-8000-000000000013");
      ok("...so neither side's names go, the edited one included", P.namesBody(rec).rows.length === 0 && noName(text) && !text.includes("Zulu New"), text.slice(0, 300));
    }
    // One side chosen, the other not: only the chosen side's names may go.
    {
      const half = { ...M.addLastNames(early, lastPractice), fromLast: [false, true] };
      const { rec } = sendable({ ...half, mode: "pilot", ...M.tossIndex({ wonBy: "home", decision: "bat" }) }, "pilot-00000000-0000-4000-8000-000000000014");
      const rows = P.namesBody(rec).rows.map((r) => r.name);
      ok("one side flagged, the other chosen: only the chosen side's names are offered", rec.pilot.namesMayGo && rows.includes("Qa Canarytest") && !rows.some((n) => AWAY.includes(n)), rows.join(","));
    }
    ok("\"Add last time's names\" clears both flags", same(M.fromLastOf(M.addLastNames(early, lastPractice)), [false, false]));
    ok("tapped while live: by position, nothing flagged", same(M.fromLastOf(M.fillSameAsLast(fresh, lastPractice, { live: true })), [false, false]) && M.fillSameAsLast(fresh, lastPractice, { live: true }).mode === "pilot");
    ok("a draft kept with the old single flag reads it for both sides", same(M.fromLastOf({ fromLast: true }), [true, true]) && same(M.fromLastOf({}), [false, false]));
  }

  // A Pilot Match on this phone as last time: its record, then past its names' date.
  const pilotDraft = { ...lastDraft, mode: "pilot" };
  const pslots = P.pilotSlots(pilotDraft);
  const pilotRec = P.pilotRecord(pilotDraft, "pilot-00000000-0000-4000-8000-000000000003", pslots, 1794400000000, { namesMayGo: false });
  ok("a Pilot Match as last time: its names come back to a Practice Match, which never leaves the phone",
     same(M.sameAsLast(fresh, pilotRec, { pilot: false }).squads[0].map((p) => p.name), HOME));
  const purged = P.withoutNames(pilotRec, null).rec;
  ok("...past its names' date, it comes back by position and has no name to add",
     !M.lastHasNames(purged) && M.lastSquads(purged).flat().every((p) => p.position === true) && M.lastSquads(purged)[0][0].name === "Home No. 1");

  ok("the last match is the most recent with two sides", M.lastMatchOf([
    { id: "a", savedAt: 5, meta: lastPractice }, { id: "b", savedAt: 9, meta: { teams: [] } }, { id: "c", savedAt: 7, meta: pilotRec },
  ])?.id === "c");
  ok("...and none on a phone with none", M.lastMatchOf([]) === null);
}

group("E. A fixture's first two steps, read, not asked");
{
  ok("the match", M.fixtureMatchWords({ home: "Northfield College U15A", away: "Riverside High U15A", format: "T20", overs: 20, when: "Sat 5 Dec, 09:30" })
     === "Northfield College U15A v Riverside High U15A · T20 · Sat 5 Dec, 09:30");
  ok("...with no format, the overs", M.fixtureMatchWords({ home: "A", away: "B", overs: 40, when: null }) === "A v B · 40 overs");
  ok("the sides: ours from the team sheet, theirs as they come in",
     M.fixtureSidesWords({ home: "Northfield", away: "Riverside", homeCount: 11, awayCount: 0 }) === "Northfield: 11 from the team sheet · Riverside: names typed as they come in");
}

console.log(`\n${"─".repeat(52)}\nMATCH SETUP SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
