/** An innings' opening taken back on the pad (25 Dec 2026): scorer/openingBack.js. */
import { batters, bowler, ball, deriveInningsList, inningsStart, undoLast, voidEvent } from "@scrbrd/scoring";
import { answeredAgain, mirrorOf, openingAgain, openingName, openingSteps, swapOpenings, tossToAsk } from "../src/scorer/openingBack.js";
import { closeToTakeBack } from "../src/scorer/takeBack.js";
import { inningsInPlay } from "@scrbrd/sync";
import { demoMatch } from "../src/demo/match.js";
import { boardOfLog } from "../src/lib/boardOfLog.js";
import { summarise } from "../src/lib/practice.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : JSON.stringify(d)); } };
const id = (e, i) => ({ ...e, id: i });
const H = [{ id: "h1", name: "H1" }, { id: "h2", name: "H2" }], A = [{ id: "a1", name: "A1" }, { id: "a2", name: "A2" }];
const fixture = { team1: "Home 1XI", team2: "Away 1XI", teamKey1: "H", teamKey2: "A", overs: 20 };
const start = id(inningsStart({ battingTeam: "Home 1XI", bowlingTeam: "Away 1XI", teamKey: "H", bowlingTeamKey: "A", squad: H, bowlingSquad: A, overs: 12, captureProfile: "full" }), "s");
const chosen = [start, id(batters({ striker: "h1", nonStriker: "h2" }), "b"), id(bowler({ bowler: "a1" }), "w")];
const note = inningsStart({ innings: 1, battingTeam: "Away 1XI", bowlingTeam: "Home 1XI", squad: A, bowlingSquad: H });
const off = (e) => id(voidEvent({ target: e.id }), `x-${e.id}`);

ok("the toss: its start, the openers and the bowler", openingSteps([chosen, []], 0) === 3);
ok("not with a ball in it", openingSteps([[...chosen, id(ball({ value: 0 }), "1")], []], 0) === 0);
ok("the pad's own note of the next innings holds nothing", openingSteps([chosen, [note]], 0) === 3);
ok("...and is not an opening itself", openingSteps([chosen, [note]], 1) === 0);
ok("...nor taken with one", openingSteps([chosen, [note, id(note, "s2")]], 1) === 1);
ok("a later innings opened holds it", openingSteps([chosen, [id(note, "s2")]], 0) === 0);
let l = [note, id(note, "s2")];
for (let n = openingSteps([chosen, l], 1); n > 0; n--) l = undoLast(l, { opening: true, isSynced: () => true, voidId: "v" }).events;
ok("taken back on the server's log, the note stands", l.length === 3 && openingSteps([chosen, l], 1) === 0);

const back = [...chosen, ...[...chosen].reverse().map(off)];
const sealed = [...chosen, id(ball({ value: 4 }), "1"), id({ kind: "innings_end", reason: "declared", confirmed: { runs: 4, wickets: 0, balls: 1 } }, "e")];
ok("a second innings taken back: the closing is the next thing Undo takes", closeToTakeBack([sealed, [id(note, "s2"), off({ id: "s2" })]], 1) === 0);
ok("...not while it stands", closeToTakeBack([sealed, [id(note, "s2")]], 1) === null);
ok("...and the pad opens at the break", inningsInPlay([sealed, [id(note, "s2"), off({ id: "s2" })]]) === 1);
ok("an innings taken back is no innings", deriveInningsList([back, []]).every((x) => x === null));

const mine = { wonBy: "away", decision: "bat" }, first = { wonBy: "home", decision: "bat" };
ok("answered again: behind the last undo, in place of the first", JSON.stringify(answeredAgain(mine, back, [first])) === JSON.stringify({ ...mine, after: "x-s", replaces: [first] }));
ok("...with nothing to wait for where the opening never left", answeredAgain(mine, [], [first]).after === undefined);
const other = openingAgain(start, { fixture, batsFirst: "away", homeIn: true, side: "named" });
ok("the other side in, with its own squad, the overs and the declaration kept",
  other.battingTeam === "Away 1XI" && other.teamKey === "A" && other.squad[0].id === "a1" && other.bowlingSquad[0].id === "h1" && other.overs === 12 && other.captureProfile === "full" && other.id === undefined);
ok("the same side in again", openingAgain(start, { fixture, batsFirst: "home", homeIn: true, side: "named" }).squad[0].id === "h1");
const [s0, s1] = swapOpenings(start, note);
ok("a match set up on this phone: the two change places", s0.battingTeam === "Away 1XI" && s0.innings === 0 && s1.battingTeam === "Home 1XI" && s1.innings === 1 && s1.id === undefined);
ok("the other innings of a note", mirrorOf(note).battingTeam === "Home 1XI" && mirrorOf(note).squad[0].id === "h1");
ok("the toss is asked again: a log sent, and one kept on this phone", tossToAsk([back, [note]]) && tossToAsk([[], [note]]) && !tossToAsk([chosen, [note]]));
ok("nobody is in between: no line on the list, no board on Today", summarise({ id: "m" }, { events: [back, [note]] }).lines.length === 0 && boardOfLog([back, [note]], { curIn: 0 }) === null
  && summarise({ id: "m" }, { events: [chosen, [note]] }).lines.length === 2);
const demo = demoMatch("Home 1XI").events, [opening] = demo;
ok("the demonstration: the same rule, once its balls are taken back", openingSteps(demo, 0) === 0 && openingSteps([opening.slice(0, 3), demo[1]], 0) === 3);
ok("...and its innings' closing too", closeToTakeBack([[...opening, id({ kind: "innings_end", reason: "declared", confirmed: {} }, "e")], demo[1]], 0) === 0);
ok("its name", openingName(0) === "the toss" && openingName(1) === "starting the 2nd innings" && openingName(2, { superOver: true }) === "starting the super over");

console.log(`\nOPENING BACK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
