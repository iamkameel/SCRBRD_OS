/**
 * Stitch slice 25: the Matches inspector's logic (lib/matchInspector.js) —
 * which blocks, for whom and in what order; its one filled button by reach;
 * and what the readiness, pitch and transport blocks say. Reach is the policy's
 * own roleGrants() for each role, never a list of roles typed here. The
 * browser half is tools/smoke-browser-matchcentre.mjs.
 *
 *   node apps/web/test/match-inspector.test.mjs
 */
import { ROLES, SUBJECT_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { readFileSync } from "node:fs";
import { BLOCKS, REVIEW_DAYS, STAFF_CAPS, inCoachFilter, inspectorAction, inspectorBlocks, isFixtureStaff, otherSide, pitchLines,
  readinessChips, selectionWords, transportLines, tripsToShow } from "../src/lib/matchInspector.js";
import { cockpitGate, withSwitches } from "../src/lib/cockpit.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const holdsOf = (role) => (cap) => roleGrants(role, cap);
const UPCOMING = { id: "m1", status: "upcoming", date: "2026-12-12", time: "09:30", venue: "Main Oval", competitionId: "c1" };
const LIVE = { ...UPCOMING, id: "m2", status: "live" };
const DONE = { ...UPCOMING, id: "m3", status: "complete" };
const OFF = { ...UPCOMING, id: "m4", status: "complete", calledOff: true };
const blocksFor = (role, match = UPCOMING, off = {}) => inspectorBlocks({ holds: holdsOf(role), match, off });

group("Staff is a capability, and no family, pupil, spectator or analyst holds one");
{
  for (const role of Object.keys(ROLES)) {
    const staff = isFixtureStaff(holdsOf(role));
    if (SUBJECT_SCOPED_ROLES.includes(role) || ["player", "spectator", "analyst", "guardian"].includes(role)) {
      ok(`${role} is not staff (holds none of ${STAFF_CAPS.join(", ")})`, !staff);
    }
  }
  for (const role of ["directorofsport", "coach", "assistantcoach", "teammanager", "scorer", "official", "schooladmin"]) {
    ok(`${role} is staff`, isFixtureStaff(holdsOf(role)));
  }
}

group("The blocks, in order, per reader");
{
  // Slice 27 adds the scorer's desk's three (phone and provisional first, officials after the ground); who sees
  // them is apps/web/test/scorer-desk.test.mjs. Neither needs a fixture this reader scores or a decided log here.
  ok("BLOCKS is the drawing order", eq(BLOCKS.map((b) => b.key),
    ["phone", "provisional", "competition", "ground", "officials", "report", "potm", "selection", "readiness", "pitch", "other", "duties", "transport", "weather"]));
  ok("every block names the read it stands on", BLOCKS.every((b) => typeof b.read === "string" && b.read.length > 0));
  // With no gate handed in (slice 26's Selection and award need one); the other side is opposition.read's.
  const WITH_OTHER = ["competition", "ground", "readiness", "pitch", "other", "duties", "transport", "weather"];
  ok("a director of sport: every block", eq(blocksFor("directorofsport"), WITH_OTHER), blocksFor("directorofsport"));
  ok("a coach: every block", eq(blocksFor("coach"), WITH_OTHER), blocksFor("coach"));
  ok("a scorer: no transport (he holds no transport.read), the rest, and the desk's officials (slice 27)",
     eq(blocksFor("scorer"), ["competition", "ground", "officials", "readiness", "pitch", "duties", "weather"]), blocksFor("scorer"));
  ok("a parent: competition, ground, pitch and the bus; no readiness, no roster, no weather",
     eq(blocksFor("guardian"), ["competition", "ground", "pitch", "transport"]), blocksFor("guardian"));
  ok("a pupil: as his parent", eq(blocksFor("player"), ["competition", "ground", "pitch", "transport"]), blocksFor("player"));
  ok("a spectator: competition, ground and pitch only",
     eq(blocksFor("spectator"), ["competition", "ground", "pitch"]), blocksFor("spectator"));
  ok("a driver, who reads no fixture, has no fixture blocks", eq(blocksFor("driver"), ["transport"]), blocksFor("driver"));
  ok("nobody gets a block for no fixture", eq(inspectorBlocks({ holds: holdsOf("directorofsport"), match: null }), []));
}

group("Staff-only lines stay staff-only, for every role the policy has");
{
  for (const role of Object.keys(ROLES)) {
    const b = blocksFor(role, LIVE);
    const staff = isFixtureStaff(holdsOf(role));
    if (!staff) ok(`${role}: no readiness, duty roster or weather`, !b.includes("readiness") && !b.includes("duties") && !b.includes("weather"), b);
  }
}

group("What the fixture and the school's switches change");
{
  ok("a played fixture asks nothing of readiness; its roster and weather stay",
     !blocksFor("directorofsport", DONE).includes("readiness") && blocksFor("directorofsport", DONE).includes("duties") && blocksFor("directorofsport", DONE).includes("weather"));
  ok("a fixture called off asks nothing of readiness either", !blocksFor("directorofsport", OFF).includes("readiness"));
  ok("a friendly has no competition block", !blocksFor("coach", { ...UPCOMING, competitionId: null }).includes("competition"));
  ok("a fixture with no ground this reader may name has no ground block", !blocksFor("coach", { ...UPCOMING, venue: null }).includes("ground"));
  ok("Logistics off: no transport block", !blocksFor("coach", UPCOMING, { logistics: true }).includes("transport"));
  ok("Fields off: no pitch report block", !blocksFor("coach", UPCOMING, { fields: true }).includes("pitch"));
  ok("a demonstration fixture's `competition` counts as its competition",
     blocksFor("coach", { ...UPCOMING, competitionId: undefined, competition: "c9" }).includes("competition"));
}

group("One filled button, by reach");
{
  const a = (role, match, o = {}) => inspectorAction({ match, holds: holdsOf(role), ...o });
  ok("a scorer who scores a live fixture: Resume scoring, Open match beside it",
     eq(a("scorer", LIVE, { scores: true }), { primary: { kind: "score", label: "Resume scoring" }, also: { kind: "open", label: "Open match" } }));
  ok("...one still to come: Start scoring", a("scorer", UPCOMING, { scores: true }).primary.label === "Start scoring");
  ok("...one decided on the pad: Open match, for the coach to confirm", eq(a("scorer", LIVE, { scores: true, decided: true }), { primary: { kind: "open", label: "Open match" }, also: null }));
  ok("...a played one: Open match", a("scorer", DONE, { scores: true }).primary.kind === "open");
  ok("a coach who does not score this one: Open match", eq(a("coach", LIVE), { primary: { kind: "open", label: "Open match" }, also: null }));
  ok("a director of sport, a fixture called off: Arrange a fixture, Open match beside it",
     eq(a("directorofsport", OFF), { primary: { kind: "arrange", label: "Arrange a fixture" }, also: { kind: "open", label: "Open match" } }));
  ok("a coach, a fixture called off (no fixture.create): Open match", a("coach", OFF).primary.kind === "open");
  ok("a parent: Open match", a("guardian", LIVE).primary.kind === "open" && a("guardian", OFF).primary.kind === "open");
  ok("a spectator: Open match, whatever the fixture", [UPCOMING, LIVE, DONE, OFF].every((m) => a("spectator", m).primary.kind === "open"));
  ok("a called-off fixture is never offered for scoring", a("directorofsport", { ...OFF, status: "upcoming" }, { scores: true }).primary.kind === "arrange");
}

group("The readiness chips: Today's four words, the ones not done first");
{
  const none = readinessChips([]);
  ok("nothing on record: four chips, each saying so",
     none.length === 4 && none.every((c) => !c.on) && none.find((c) => c.key === "squad").words === "Team sheet · nothing on record", none);
  ok("...officials name the duty nobody holds", /No .* on record/.test(none.find((c) => c.key === "officials").words), none.find((c) => c.key === "officials").words);
  const ump = readinessChips([], { holds: (c) => roleGrants("official", c) });
  ok("the umpire is told the sheet and the bus are not shown to him, never that there is none", ump.find((c) => c.key === "squad").words === "Team sheet · not shown to you"
     && ump.find((c) => c.key === "transport").words === "Transport · not shown to you" && ump.find((c) => c.key === "ground").words === "Ground report · nothing on record", ump);
  ok("...and a coach, whose none is none, is told so", readinessChips([], { holds: (c) => roleGrants("coach", c) }).filter((c) => /nothing on record$/.test(c.words)).length === 3);
  const some = readinessChips([{ duty: "squad" }, { duty: "ground" }]);
  ok("the done ones go last", eq(some.map((c) => c.key), ["transport", "officials", "squad", "ground"]), some.map((c) => c.key));
  ok("...and say on record", some.find((c) => c.key === "squad").words === "Team sheet · on record");
  ok("Logistics off: no transport chip", !readinessChips([], { logisticsOff: true }).some((c) => c.key === "transport"));
  ok("no chip carries a name or a figure", readinessChips([{ duty: "umpire", who: "G. Vance" }]).every((c) => !/Vance|\d+%/.test(c.words)));
}

group("The pitch report: only what the report holds");
{
  ok("no report: null", pitchLines(null) === null);
  ok("an empty report: null", pitchLines({ matchId: "m1" }) === null);
  const p = pitchLines({ surface: "turf", grass: "light", bounce: "even", pace: null, favours: "even", coversOn: false, notes: "  Hard and true. " });
  ok("labelled lines, in order, the empty ones left out",
     eq(p.lines, [["Surface", "Turf"], ["Grass", "Light grass"], ["Bounce", "Even"], ["Favours", "An even contest"], ["Covers", "Off"]]), p.lines);
  ok("...and the notes, trimmed", p.notes === "Hard and true.");
}

group("Transport: the driver and the registration to staff alone");
{
  const trip = { id: "t1", matchId: "m1", departAt: "2026-12-12T10:15:00Z", returnAt: "2026-12-12T16:30:00Z", pickup: "Main gate",
    vehicleDescription: "School coach, 28 seats", reg: "ND 123-456", driverName: "M. Hendricks", state: "scheduled" };
  const staff = transportLines(trip, { staff: true, day: "2026-12-12" });
  const family = transportLines(trip, { staff: false, day: "2026-12-12" });
  ok("staff: when, from where, the vehicle with its registration, the driver, where it is",
     eq(staff, [["Departs", "12:15"], ["Returns", "18:30"], ["From", "Main gate"], ["Vehicle", "School coach, 28 seats · ND 123-456"], ["Driver", "M. Hendricks"], ["Where it is", "Arranged"]]), staff);
  ok("a parent: the same, with no driver and no registration",
     eq(family, [["Departs", "12:15"], ["Returns", "18:30"], ["From", "Main gate"], ["Vehicle", "School coach, 28 seats"], ["Where it is", "Arranged"]]), family);
  ok("no adult's name reaches a non-staff reader", !JSON.stringify(family).includes("Hendricks"));
  ok("a return on another day carries its day", /^[A-Z][a-z]{2} 13 Dec · 18:30$/.test(transportLines({ ...trip, returnAt: "2026-12-13T16:30:00Z" }, { staff: false, day: "2026-12-12" })[1][1]),
     transportLines({ ...trip, returnAt: "2026-12-13T16:30:00Z" }, { staff: false, day: "2026-12-12" })[1]);
  ok("a cancelled trip beside a running one is not shown", eq(tripsToShow([{ id: "a", state: "cancelled" }, { id: "b", state: "scheduled" }]).map((t) => t.id), ["b"]));
  ok("...but alone, it is, and says so", tripsToShow([{ id: "a", state: "cancelled" }]).length === 1
     && transportLines({ id: "a", state: "cancelled" }, { staff: true }).some(([k, v]) => k === "Where it is" && v === "Cancelled"));
}

group("Slice 26: the coach's blocks, by the gate over THIS fixture");
{
  const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
  const H = 3600e3, NOW = Date.parse("2026-12-10T10:00:00Z");
  const fx = (o = {}) => ({ id: "s26", status: "upcoming", schoolId: HIL, homeTeam: "1XI", awaySchoolId: WES, awayTeamCode: "1XI",
    startsAt: new Date(NOW + 48 * H).toISOString(), venue: "Main Oval", competitionId: null, ...o });
  const READERS = {
    "the side's coach":       [{ role: "coach", school: HIL, team: "1XI" }],
    "another coach":          [{ role: "coach", school: HIL, team: "2XI" }],
    "the director of sport":  [{ role: "directorofsport", school: HIL, team: null }],
    "a parent":               [{ role: "guardian", school: HIL, team: null, subjects: ["boy-1"], children: ["boy-1"] }],
    "a pupil of the side":    [{ role: "player", school: HIL, team: "1XI" }],
    "a spectator":            [{ role: "spectator", school: HIL, team: null }],
  };
  const holdsAll = (as) => (cap) => as.some((a) => roleGrants(a.role, cap));
  const blocksOf = (who, match, features = {}) => {
    const as = READERS[who];
    return inspectorBlocks({ holds: holdsAll(as), match, gate: withSwitches(cockpitGate(as, match), features),
      off: { opposition: features.opposition === false } });
  };
  const COACHY = ["selection", "other"];
  const up = fx(), done = fx({ status: "complete", startsAt: new Date(NOW - 48 * H).toISOString() });
  ok("the side's coach, before the match: Selection and the other side", COACHY.every((k) => blocksOf("the side's coach", up).includes(k)), blocksOf("the side's coach", up));
  ok("the director of sport, school-wide: the same", COACHY.every((k) => blocksOf("the director of sport", up).includes(k)));
  for (const who of ["another coach", "a parent", "a pupil of the side", "a spectator"]) {
    const b = blocksOf(who, up);
    ok(`${who}, before the match: no Selection`, !b.includes("selection"), b);
  }
  // The other side is reached by opposition.read alone; opposition_context decides the side, and answers a reader
  // with no standing on this fixture with no row, which draws nothing (OtherSideBlock, otherSide() below).
  ok("another coach (opposition.read, another side): the block is reached, and the read decides", blocksOf("another coach", up).includes("other"));
  for (const who of ["a parent", "a pupil of the side", "a spectator"]) {
    ok(`${who}, who holds no opposition.read: no other side`, !blocksOf(who, up).includes("other"), blocksOf(who, up));
  }
  READERS["the analyst"] = [{ role: "analyst", school: HIL, team: null }];
  const an = blocksOf("the analyst", up);
  ok(`the analyst, whom the dossier is for and who enters no cockpit: the other side, no Selection (${an.join(", ")})`,
     an.includes("other") && !an.includes("selection") && !an.includes("potm"));
  ok("the side's coach, after it: the report and Player of the Match", ["report", "potm"].every((k) => blocksOf("the side's coach", done).includes(k)));
  ok("the director of sport, after it: the same", ["report", "potm"].every((k) => blocksOf("the director of sport", done).includes(k)));
  for (const who of ["another coach", "a parent", "a pupil of the side", "a spectator"]) {
    const b = blocksOf(who, done);
    ok(`${who}, after it: the report (the match page's own, open to every reader of the fixture), no Player of the Match`,
       b.includes("report") && !b.includes("potm"), b);
  }
  for (const who of Object.keys(READERS)) {
    ok(`${who}: no Selection, other side, report or award once the match is over or before it starts respectively`,
       !blocksOf(who, done).some((k) => k === "selection" || k === "other") && !blocksOf(who, up).some((k) => k === "report" || k === "potm"));
  }
  ok("a fixture called off: no report, no award, no selection", (() => { const b = blocksOf("the side's coach", fx({ status: "complete", calledOff: true })); return !["report", "potm", "selection", "other"].some((k) => b.includes(k)); })());
  ok("the away side's coach on SCRBRD has his end's blocks", COACHY.every((k) => inspectorBlocks({ holds: holdsAll([{ role: "coach", school: WES, team: "1XI" }]), match: up,
    gate: cockpitGate([{ role: "coach", school: WES, team: "1XI" }], up) }).includes(k)));
  ok("Opposition switched off: no other-side block, Selection stays",
     !blocksOf("the side's coach", up, { opposition: false }).includes("other") && blocksOf("the side's coach", up, { opposition: false }).includes("selection"));
  ok("no gate handed in (signed out, the demonstration): no Selection and no award",
     !inspectorBlocks({ holds: holdsAll(READERS["the side's coach"]), match: up }).some((k) => ["selection", "potm"].includes(k)));

  group("Selection: counts, never names; or when it is due");
  const sheet = [...Array.from({ length: 11 }, (_, i) => ({ matchId: "s26", playerId: `p${i}`, side: "home", twelfth: false, name: `Boy ${i}` })),
    { matchId: "s26", playerId: "p12", side: "home", twelfth: true, name: "Boy Twelve" }, { matchId: "s26", playerId: "q1", side: "away", twelfth: false, name: "Their Boy" }];
  const sw = selectionWords(sheet, { match: up, end: "home", now: NOW });
  ok(`eleven and a twelfth: "${sw.words}"`, sw.named && sw.words === "11 picked · 12th named");
  ok("...no boy is named", !/Boy|Their/.test(sw.words));
  ok("the other end's sheet is not ours", selectionWords(sheet, { match: up, end: "away", now: NOW }).words === "1 picked");
  const due = selectionWords([], { match: up, end: "home", now: NOW });
  ok(`nothing picked: when it is due, the day before on the SA clock ("${due.words}")`, !due.named && due.words === "Due Fri 12:00", due.words);
  const late = selectionWords([], { match: fx({ startsAt: new Date(NOW + 6 * H).toISOString() }), end: "home", now: NOW });
  ok(`past the day before: before the toss ("${late.words}")`, /^Due before the toss \(18:00\)$/.test(late.words), late.words);

  group("The other side: opposition_context alone, a link or why not, never an excerpt");
  ok("no row (no standing): nothing", otherSide([], "s26") === null);
  ok("open: a link, and only when it closes", eq(otherSide([{ matchId: "s26", open: true, closesAt: "x", gamesAnalysed: 4, deliveriesAnalysed: 300 }], "s26"), { open: true, closesAt: "x" }));
  ok("shut: the reason, when it opens and closes, no counts", eq(otherSide([{ matchId: "s26", open: false, reason: "not_yet_open", opensAt: "y", closesAt: "z", gamesAnalysed: null }], "s26"), { open: false, reason: "not_yet_open", opensAt: "y", closesAt: "z" }));
  ok("the matched row, not the first", eq(otherSide([{ matchId: "other", open: true, closesAt: "a" }, { matchId: "s26", open: false, reason: "fixture_started", opensAt: null, closesAt: "b" }], "s26"),
    { open: false, reason: "fixture_started", opensAt: null, closesAt: "b" }));
  const lib = readFileSync(new URL("../src/lib/matchInspector.js", import.meta.url), "utf8");
  const block = readFileSync(new URL("../src/views/matchcentre/inspector/OtherSideBlock.jsx", import.meta.url), "utf8");
  ok("the block reads opposition_context and never opposition_squad", /useLive\("opposition_context"/.test(block) && !/opposition_squad"/.test(block) && !/useLive\("opposition_squad"|readLive\("opposition_squad"/.test(lib));
  ok("...and draws no count the context carries", !/gamesAnalysed|deliveriesAnalysed/.test(block));

  group("The coach's filters");
  const g = cockpitGate(READERS["the side's coach"], up);
  ok("Selection due: his side, this week, no sheet on record", inCoachFilter("selection", up, { gate: g, sheetOnRecord: false, now: NOW }));
  ok("...not once a sheet is on record", !inCoachFilter("selection", up, { gate: g, sheetOnRecord: true, now: NOW }));
  ok("...not while the duties read has not answered", !inCoachFilter("selection", up, { gate: g, sheetOnRecord: null, now: NOW }));
  ok("...not a fortnight away", !inCoachFilter("selection", fx({ startsAt: new Date(NOW + 14 * 24 * H).toISOString() }), { gate: g, sheetOnRecord: false, now: NOW }));
  ok("...not for a reader with no gate here (another coach, a parent)", !inCoachFilter("selection", up, { gate: cockpitGate(READERS["another coach"], up), sheetOnRecord: false, now: NOW })
     && !inCoachFilter("selection", up, { gate: cockpitGate(READERS["a parent"], up), sheetOnRecord: false, now: NOW }));
  ok("To review: his side's match played to a result this fortnight", inCoachFilter("review", done, { gate: g, now: NOW }));
  ok(`...not one older than ${REVIEW_DAYS} days`, !inCoachFilter("review", fx({ status: "complete", startsAt: new Date(NOW - 20 * 24 * H).toISOString() }), { gate: g, now: NOW }));
  ok("...not one called off", !inCoachFilter("review", fx({ status: "complete", calledOff: true, startsAt: done.startsAt }), { gate: g, now: NOW }));
  ok("...not for another coach", !inCoachFilter("review", done, { gate: cockpitGate(READERS["another coach"], done), now: NOW }));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
