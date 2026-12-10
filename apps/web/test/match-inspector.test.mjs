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
import { BLOCKS, STAFF_CAPS, inspectorAction, inspectorBlocks, isFixtureStaff, pitchLines, readinessChips,
  transportLines, tripsToShow } from "../src/lib/matchInspector.js";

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
  const ALL = ["competition", "ground", "readiness", "pitch", "duties", "transport", "weather"];
  // Slice 27 adds the scorer's desk's three (phone and provisional first, officials after the ground); who sees
  // them is apps/web/test/scorer-desk.test.mjs. Neither needs a fixture this reader scores or a decided log here.
  ok("BLOCKS is the drawing order", eq(BLOCKS.map((b) => b.key), ["phone", "provisional", "competition", "ground", "officials", "readiness", "pitch", "duties", "transport", "weather"]));
  ok("every block names the read it stands on", BLOCKS.every((b) => typeof b.read === "string" && b.read.length > 0));
  ok("a director of sport: every block", eq(blocksFor("directorofsport"), ALL), blocksFor("directorofsport"));
  ok("a coach: every block", eq(blocksFor("coach"), ALL), blocksFor("coach"));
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
