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
 *      flow equal today's (scorer/opening.js openingEvents), for the
 *      demonstration (its config built as setup.jsx built it before slice
 *      21), a Practice Match by position, one with typed names, a Pilot
 *      Match, and a fixture (its first innings_start, firstInningsSides).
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
const disk = new Map();
const ls = {};
for (const [k, f] of Object.entries({
  getItem: (/** @type {string} */ key) => (disk.has(key) ? disk.get(key) : null),
  setItem: (/** @type {string} */ key, /** @type {unknown} */ v) => { disk.set(key, String(v)); /** @type {any} */ (ls)[key] = String(v); },
  removeItem: (/** @type {string} */ key) => { disk.delete(key); delete /** @type {any} */ (ls)[key]; },
})) Object.defineProperty(ls, k, { value: f, enumerable: false });
globalThis.localStorage = /** @type {any} */ (ls);
globalThis.fetch = async () => { throw new Error("no network in this suite"); };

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

group("C. Golden: the same answers open the same events");
{
  // ── The demonstration, its config as setup.jsx built it before slice 21 ──
  // Step 1 Australia v India, 20 overs, full; "Auto-pick XI" on both (the
  // first eleven in roster order, the twelfth as twelfth man); the toss; then
  // the first two of the batting side's order and the first bowler.
  const before = (/** @type {string} */ t1, /** @type {string} */ t2, /** @type {number} */ toss, /** @type {number} */ bat, /** @type {string[]} */ picks) => {
    const auto = (/** @type {string} */ k) => INT_TEAMS[k].players.slice(0, 11).map((/** @type {any} */ p) => p.name);
    const tw = (/** @type {string} */ k) => INT_TEAMS[k].players[11]?.name || null;
    const order1 = auto(t1), order2 = auto(t2), twelfth1 = tw(t1), twelfth2 = tw(t2);
    const first = bat === 0 ? toss : 1 - toss;
    const [opener1, opener2, openBowler] = picks;
    return {
      team1: t1, team2: t2, overs: 20, toss, bat, captureProfile: "full",
      squad1: first === 0 ? order1 : order2, squad2: first === 0 ? order2 : order1,
      twelfth1: first === 0 ? twelfth1 : twelfth2, twelfth2: first === 0 ? twelfth2 : twelfth1,
      teamKey1: first === 0 ? t1 : t2, teamKey2: first === 0 ? t2 : t1,
      opener1, opener2, openBowler,
    };
  };
  for (const a of ANSWERS) {
    const { toss, bat } = /** @type {{toss: number, bat: number}} */ (M.tossIndex(a));
    const first = M.firstIndex({ toss, bat });
    const keys = ["Australia", "India"];
    const squads = keys.map((k) => M.rosterSquad(INT_TEAMS[k]));
    const xi = squads.map((sq) => practice.lineUp(sq).xi);
    const picks = [xi[/** @type {number} */ (first)][0], xi[/** @type {number} */ (first)][1], xi[1 - /** @type {number} */ (first)][7]];
    const old = before(keys[0], keys[1], toss, bat, picks);
    const now = M.demoCfg({ team1: keys[0], team2: keys[1], overs: 20, toss, bat, captureProfile: "full", squads, opener1: picks[0], opener2: picks[1], openBowler: picks[2] });
    ok(`the demonstration, ${a.wonBy} ${a.decision}: the config is today's`, same(now, old), JSON.stringify(now).slice(0, 300));
    ok(`...and so are its opening events`, sameEvents(openingEvents(now, { intTeams: INT_TEAMS }), openingEvents(old, { intTeams: INT_TEAMS })));
  }

  // ── A Practice Match: by position, and with typed names ──
  const HOME = Array.from({ length: 11 }, (_, i) => `Alpha ${i + 1}`);
  const AWAY = HOME.map((n) => n.replace("Alpha", "Bravo"));
  const base = { ...practice.blankDraft(), teams: [{ school: "Hilton", division: "U13", cls: "B" }, { school: "Kearsney", division: "U13", cls: "B" }], overs: 20 };
  for (const [label, squads] of /** @type {const} */ ([["by position", [[], []]], ["with typed names", [practice.addNames([], HOME), practice.addNames([], AWAY)]]])) {
    for (const a of ANSWERS) {
      const { toss, bat } = M.tossIndex(a);
      // Today's setup kept the toss as the index of the winner and 0 to bat.
      const todays = { ...base, squads, toss: a.wonBy === "home" ? 0 : 1, bat: a.decision === "bat" ? 0 : 1 };
      const nows = { ...base, squads, toss, bat };
      const lu = practice.playingSquads(squads).map(practice.lineUp);
      const f = /** @type {number} */ (M.firstIndex(nows));
      const pick = { id: "practice-golden", opener1: lu[f].xi[0], opener2: lu[f].xi[1], openBowler: lu[1 - f].xi[0] };
      ok(`a Practice Match ${label}, ${a.wonBy} ${a.decision}: the same opening events`,
         sameEvents(openingEvents(practice.practiceCfg(nows, pick)), openingEvents(practice.practiceCfg(todays, pick))));
    }
  }
  {
    const lu = practice.playingSquads([[], []]).map(practice.lineUp);
    const cfg = practice.practiceCfg({ ...base, squads: [[], []], ...M.tossIndex({ wonBy: "away", decision: "bowl" }) },
      { id: "practice-golden", opener1: lu[0].xi[0], opener2: lu[0].xi[1], openBowler: lu[1].xi[0] });
    const [o1, o2] = openingEvents(cfg);
    ok("...by position: Hilton bat first, Home No. 1 and 2 open, Away No. 1 bowls",
       o1[0].battingTeam === "Hilton U13B" && o1[1].striker === "Home No. 1" && o1[1].nonStriker === "Home No. 2" && o1[2].bowler === "Away No. 1" && o2[0].battingTeam === "Kearsney U13B");
  }

  // ── A Pilot Match ──
  {
    const draft = { ...base, squads: [practice.addNames([], HOME), []] };
    const slots = P.pilotSlots(draft);
    for (const a of ANSWERS) {
      const nows = { ...draft, ...M.tossIndex(a) };
      const todays = { ...draft, toss: a.wonBy === "home" ? 0 : 1, bat: a.decision === "bat" ? 0 : 1 };
      const lu = practice.playingSquads(draft.squads).map(practice.lineUp);
      const f = /** @type {number} */ (M.firstIndex(nows));
      const pick = { id: "pilot-00000000-0000-4000-8000-000000000000", opener1: lu[f].xi[0], opener2: lu[f].xi[1], openBowler: lu[1 - f].xi[0] };
      ok(`a Pilot Match, ${a.wonBy} ${a.decision}: the same opening events`,
         sameEvents(openingEvents(P.pilotCfg(nows, pick, slots)), openingEvents(P.pilotCfg(todays, pick, slots))));
    }
  }

  // ── A school fixture: the toss sheet's answer opens the innings by the rule it always has ──
  {
    const fixture = { team1: "HIL 1XI", team2: "Kearsney College", teamKey1: "HIL 1XI", teamKey2: "Kearsney College" };
    const homeSquad = [{ id: "p1", name: "T Bekker" }, { id: "p2", name: "S Naidoo" }];
    for (const a of ANSWERS) {
      const open = inningsStart({ ...firstInningsSides({ batsFirst: /** @type {any} */ (battingFirst(a)), fixture, homeSquad, awaySquad: null }), overs: 20, captureProfile: "quick" });
      const bats = battingFirst(a) === "home" ? "HIL 1XI" : "Kearsney College";
      ok(`a fixture, ${a.wonBy} ${a.decision}: the side the answer put in opens the innings`, open.battingTeam === bats, open.battingTeam);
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
