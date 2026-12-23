/**
 * Squad: answers first (redesign slice 20, docs/redesign/DESIGN_DIRECTION_SLICES.md §5).
 *
 * The grouping (not answered, asked again, out, doubtful, in; a tap never
 * moves a row), the lead's counts and its one button, and the count to chase
 * held to the queue's own S7 count for the same fixture: one set
 * (lib/cockpit.js unanswered), two reads that carry the same effective status.
 * Then the role in words and the one figure with its floor, and, rendered, a
 * pupil's and a parent's Squad: no fitness, no load, no injury line.
 * Invented names only.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/squad-answers.test.mjs
 */
import { readFileSync } from "node:fs";
import { ROLES, SUBJECT_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { ANSWER_GROUPS, UNLISTED_GROUP, asAsked, figureOf, groupOf, groupRows, leadAction, leadCounts, leadParts, leadWords, roleWords, rowExtras, seesStatusTier, squadBoard, surnameKey } from "../src/lib/squadAnswers.js";
import { unanswered } from "../src/lib/cockpit.js";
import { fixtureRows } from "../src/lib/queue.js";
import { mayReadLoad } from "../src/lib/loadChip.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

// One fixture's truth, invented: each boy's effective status (db/65 availability_effective()).
const HIL = "hil";
const TRUTH = [
  ["p-bekker", "T Bekker", null], ["p-cele", "S Cele", null], ["p-dube", "M Dube", null], ["p-essop", "Y Essop", null],
  ["p-fourie", "J Fourie", "needs_reconfirming"],
  ["p-govender", "K Govender", "unavailable"], ["p-hlongwane", "B Hlongwane", "unavailable"],
  ["p-ismail", "R Ismail", "doubtful"],
  ["p-jacobs", "D Jacobs", "available"], ["p-khumalo", "L Khumalo", "available"], ["p-lamb", "A Lamb", "available"],
  ["p-mokoena", "P Mokoena", "available"], ["p-naidoo", "V Naidoo", "available"], ["p-olivier", "C Olivier", "available"],
  ["p-pillay", "R Pillay", "available"], ["p-qwabe", "N Qwabe", "available"], ["p-reddy", "G Reddy", "available"],
];
// The availability read's rows, as lib/live.js asAvailability adapts them…
const AVAIL = TRUTH.map(([id, name, status]) => ({ playerId: id, name, team: "U15A", status, needsReconfirming: status === "needs_reconfirming",
  saidStatus: status === "needs_reconfirming" ? "available" : status }));
// …and the readiness read's, as asReadiness adapts them: the same boys, the same effective status.
const READY = TRUTH.map(([id, name, status], i) => ({ playerId: id, name, team: "U15A", declaredStatus: status, needsReconfirming: status === "needs_reconfirming",
  selected: i % 2 === 0, side: "home", clinicallyRestricted: id === "p-cele" ? true : null }));
const ROSTER = TRUTH.map(([id, name]) => ({ id, name, team: "U15A" }));

group("The groups: not answered, asked again, out, doubtful, in");
{
  ok("five groups in that order", ANSWER_GROUPS.map((g) => g.key).join() === "none,again,out,doubtful,in"
    && ANSWER_GROUPS.map((g) => g.heading).join() === "Not answered,Asked again,Out,Doubtful,In");
  ok("each status to its group; null and anything unknown are not answered",
    groupOf(null) === "none" && groupOf(undefined) === "none" && groupOf("maybe") === "none" && groupOf("needs_reconfirming") === "again"
    && groupOf("unavailable") === "out" && groupOf("doubtful") === "doubtful" && groupOf("available") === "in");
  const answers = new Map(AVAIL.map((r) => [r.playerId, r]));
  const g = groupRows(ROSTER, answers);
  ok("the side's boys fall in five groups, not answered first", g.map((x) => x.key).join() === "none,again,out,doubtful,in", g.map((x) => x.key));
  ok("...with the right boys in each, by surname", g[0].rows.map((r) => r.player.name).join() === "T Bekker,S Cele,M Dube,Y Essop"
    && g[1].rows.map((r) => r.player.id).join() === "p-fourie" && g[2].rows.map((r) => r.player.name).join() === "K Govender,B Hlongwane"
    && g[3].rows.length === 1 && g[4].rows.length === 9, g.map((x) => x.rows.map((r) => r.player.name)));
  ok("...each row carries his answer", g[4].rows.every((r) => r.answer?.status === "available") && g[0].rows.every((r) => r.answer?.status === null));
  ok("every boy once, and none lost", g.flatMap((x) => x.rows).length === ROSTER.length && new Set(g.flatMap((x) => x.rows.map((r) => r.player.id))).size === ROSTER.length);
  ok("an empty group is not drawn", groupRows(ROSTER.slice(-3), new Map(AVAIL.slice(-3).map((r) => [r.playerId, r]))).map((x) => x.key).join() === "in");
  // Slice 9: a tap never moves a row. The group a boy was first read in holds while the list is open.
  const frozen = new Map(AVAIL.map((r) => [r.playerId, groupOf(r.status)]));
  const after = new Map(answers); after.set("p-bekker", { ...answers.get("p-bekker"), status: "available" });
  const held = groupRows(ROSTER, after, frozen);
  ok("answered while the list is open, he stays in Not answered, his answer now 'available'",
    held[0].rows.some((r) => r.player.id === "p-bekker" && r.answer.status === "available") && !held[4].rows.some((r) => r.player.id === "p-bekker"));
  ok("...and the next visit (nothing frozen) reads him under In", groupRows(ROSTER, after)[4].rows.some((r) => r.player.id === "p-bekker"));
  ok("a boy the read lists who is not in the roster's rows is still drawn, under his answer",
    groupRows(ROSTER.slice(1), answers)[0].rows.some((r) => r.player.id === "p-bekker" && r.player.name === "T Bekker"));
  const unl = groupRows([...ROSTER, { id: "p-new", name: "Z Newboy", team: "U15A" }], answers);
  ok("a roster boy the fixture's read does not list is in a group of his own, headed, after the rest; Not answered holds only the counted four",
    unl.at(-1).key === UNLISTED_GROUP.key && unl.at(-1).heading === "Not on this fixture's list" && unl.at(-1).rows.map((r) => r.player.id).join() === "p-new"
    && unl[0].rows.length === leadCounts(AVAIL, "U15A").none, unl.map((g) => [g.key, g.rows.length]));
  ok("surnames sort past their particles", ["J du Plessis", "A van der Merwe", "L De Villiers", "K Jansen van Rensburg", "T Bekker"].map(surnameKey).join("|")
    === "Plessis|Merwe|Villiers|Jansen van Rensburg|Bekker");
  ok("...so a list reads Bekker, Jansen van Rensburg, van der Merwe, du Plessis, De Villiers",
    groupRows(["J du Plessis", "A van der Merwe", "L De Villiers", "K Jansen van Rensburg", "T Bekker"].map((name, i) => ({ id: `x${i}`, name })), null)[0]
      .rows.map((r) => r.player.name).join() === "T Bekker,K Jansen van Rensburg,A van der Merwe,J du Plessis,L De Villiers");
  ok("no fixture: one group, no heading, by surname", (() => { const n = groupRows(ROSTER, null); return n.length === 1 && n[0].heading === null && n[0].key === "side" && n[0].rows[0].player.name === "T Bekker" && n[0].rows.at(-1).player.name === "G Reddy"; })());
  ok("no boys: no groups", groupRows([], null).length === 0 && groupRows([], new Map()).length === 0);
}

group("The lead: its counts and its one button");
{
  const c = leadCounts(AVAIL, "U15A");
  ok("9 in, 2 out, 1 doubtful, 4 not answered, 1 asked again", c.in === 9 && c.out === 2 && c.doubtful === 1 && c.none === 4 && c.again === 1, c);
  ok("said as '9 in · 2 out · 1 doubtful · 4 not answered · 1 asked again'", leadWords(c) === "9 in · 2 out · 1 doubtful · 4 not answered · 1 asked again", leadWords(c));
  ok("with none doubtful and none asked again, the decided three: '9 in · 2 out · 4 not answered'",
    leadWords({ in: 9, out: 2, doubtful: 0, again: 0, none: 4 }) === "9 in · 2 out · 4 not answered");
  ok("each part keeps its key", leadParts(c).map((p) => p.key).join() === "in,out,doubtful,none,again");
  ok("'Chase 4' while anyone asked has not answered, whoever is reading", leadAction(c, { mayPick: true })?.label === "Chase 4"
    && leadAction(c, { mayPick: false })?.kind === "chase");
  const all = AVAIL.map((r) => ({ ...r, status: r.status ?? "available" }));
  ok("everyone answered: 'Pick the side', for a reader who may pick it", leadAction(leadCounts(all, "U15A"), { mayPick: true })?.label === "Pick the side");
  ok("...and no button for one who may not", leadAction(leadCounts(all, "U15A"), { mayPick: false }) === null);
  ok("a boy asked again is said as such, and is not in the number to chase (the queue's set)", leadCounts(all, "U15A").again === 1 && leadCounts(all, "U15A").none === 0);
  ok("another team's row is not ours", leadCounts([...AVAIL, { playerId: "x", team: "U14B", status: null }], "U15A").none === 4);
  ok("no rows: all zero, and the chase is none", leadWords(leadCounts([], "U15A")) === "0 in · 0 out · 0 not answered" && leadAction(leadCounts(null, "U15A"), { mayPick: false }) === null);
}

group("The count to chase is the queue's, for the same fixture");
{
  ok("the two reads in one shape: asAsked gives unanswered() what it reads", asAsked(AVAIL).every((r, i) => r.declaredStatus === READY[i].declaredStatus && r.team === READY[i].team));
  ok("the lead's count is unanswered()'s over the availability rows", leadCounts(AVAIL, "U15A").none === unanswered(asAsked(AVAIL), "U15A").length);
  const NOW = Date.parse("2026-12-03T08:00:00Z");   // Thursday, two days before
  const SAT = { id: "sat", schoolId: HIL, homeTeam: "U15A", awayTeam: "Riverside High", status: "upcoming", startsAt: "2026-12-05T07:00:00.000Z", date: "2026-12-05" };
  const gate = { school: HIL, teamCode: "U15A", end: "home", role: "coach",
    panels: { side: true, select: true, status: true, load: true, day: true, lifts: false, officials: false, fold: false } };
  const s7 = fixtureRows({ match: SAT, gate, reads: { readiness: READY, squad: [], duties: [], trips: [], conditions: [] }, now: NOW }).rows.find((r) => r.rule === "S7");
  ok("the queue's S7 row for the fixture counts 4", s7?.count === 4, s7);
  ok("...and the Squad's lead says the same 4: 'Chase 4'", s7?.count === leadCounts(AVAIL, "U15A").none && leadAction(leadCounts(AVAIL, "U15A"), { mayPick: true })?.label === `Chase ${s7?.count}`);
  // Move the truth: two more answer, one is asked again. Both screens move together.
  const moved = TRUTH.map(([id, name, st]) => [id, name, id === "p-bekker" ? "available" : id === "p-cele" ? "unavailable" : id === "p-dube" ? "needs_reconfirming" : st]);
  const av2 = moved.map(([id, name, status]) => ({ playerId: id, name, team: "U15A", status }));
  const rd2 = moved.map(([id, name, status]) => ({ playerId: id, name, team: "U15A", declaredStatus: status, selected: true, side: "home" }));
  const s7b = fixtureRows({ match: SAT, gate, reads: { readiness: rd2, squad: [], duties: [], trips: [], conditions: [] }, now: NOW }).rows.find((r) => r.rule === "S7");
  ok("after the truth moves, both say 1", s7b?.count === 1 && leadCounts(av2, "U15A").none === 1, [s7b?.count, leadCounts(av2, "U15A")]);
  const src = readFileSync(new URL("../src/lib/squadAnswers.js", import.meta.url), "utf8");
  ok("the lead's count has no counter of its own: it calls the queue's unanswered()", /none: unanswered\(asAsked\(rows\), team\)\.length/.test(src) && /import \{ unanswered \} from "\.\/cockpit\.js"/.test(src));
}

group("His role in words, never the short forms");
{
  const w = (o) => roleWords(o);
  ok("a right-arm fast bowler", w({ role: "bowler", bowlArm: "R", bowlStyle: "F" }) === "Right-arm fast");
  ok("a left-arm spinner", w({ role: "bowler", bowlArm: "L", bowlStyle: "S" }) === "Left-arm spin");
  ok("a batter by his hand", w({ role: "batter", batHand: "R" }) === "Right-hand bat" && w({ role: "batter", batHand: "L" }) === "Left-hand bat");
  ok("a keeper", w({ role: "keeper", batHand: "R" }) === "Wicketkeeper");
  ok("an all-rounder with his bowling", w({ role: "allrounder", bowlArm: "R", bowlStyle: "M" }) === "All-rounder, right-arm medium" && w({ role: "allrounder" }) === "All-rounder");
  ok("a bowler with no style on record", w({ role: "bowler" }) === "Bowler");
  ok("the demonstration's words too", w({ role: "BOWL", bowlArm: "R", bowlStyle: "F" }) === "Right-arm fast" && w({ role: "WK" }) === "Wicketkeeper");
  ok("nothing on record: nothing", w({}) === null && w({ role: "umpire" }) === null);
  const all = [w({ role: "batter", batHand: "R" }), w({ role: "bowler", bowlArm: "R", bowlStyle: "F" }), w({ role: "allrounder", bowlArm: "L", bowlStyle: "M" })].join(" ");
  ok("never RHB, RAF, LAM or the like", !/\b(RHB|LHB|RA[FMS]|LA[FMS])\b/.test(all), all);
}

group("One figure, in his role's voice, with the floor (slice 18)");
{
  const live = (o) => ({ live: true, innings: 0, runs: 0, ballsFaced: 0, dismissals: 0, wkts: 0, ballsBowled: 0, runsConceded: 0, ...o });
  ok("a batter over the floor: his average and what it rests on",
    figureOf(live({ role: "batter", innings: 14, runs: 437, ballsFaced: 212, dismissals: 14, avg: 31.21 })) === "Average 31.21 · from 14 innings, 212 balls",
    figureOf(live({ role: "batter", innings: 14, runs: 437, ballsFaced: 212, dismissals: 14, avg: 31.21 })));
  ok("...under it, the count and the floor's words", figureOf(live({ role: "batter", innings: 2, runs: 9, ballsFaced: 8, dismissals: 1, avg: 9 })) === "Average (8 balls: a guide, not a figure)",
    figureOf(live({ role: "batter", innings: 2, runs: 9, ballsFaced: 8, dismissals: 1, avg: 9 })));
  ok("a bowler: his wickets and his economy, with its balls",
    figureOf(live({ role: "bowler", wkts: 12, ballsBowled: 96, runsConceded: 84, econ: 5.25 })) === "12 wickets · economy 5.25 · from 96 balls",
    figureOf(live({ role: "bowler", wkts: 12, ballsBowled: 96, runsConceded: 84, econ: 5.25 })));
  ok("...one wicket under the floor", figureOf(live({ role: "bowler", wkts: 1, ballsBowled: 12, runsConceded: 15, econ: 7.5 })) === "1 wicket · economy (12 balls: a guide, not a figure)",
    figureOf(live({ role: "bowler", wkts: 1, ballsBowled: 12, runsConceded: 15, econ: 7.5 })));
  ok("an all-rounder: the discipline with more balls", figureOf(live({ role: "allrounder", innings: 3, ballsFaced: 40, dismissals: 3, runs: 30, avg: 10, wkts: 4, ballsBowled: 90, econ: 6 })).startsWith("4 wickets")
    && figureOf(live({ role: "allrounder", innings: 6, ballsFaced: 140, dismissals: 5, runs: 150, avg: 30, wkts: 1, ballsBowled: 30, econ: 6 })).startsWith("Average 30.00"));
  ok("a bowler who has only batted: his batting", figureOf(live({ role: "bowler", innings: 2, runs: 4, ballsFaced: 10, dismissals: 2, avg: 2 })).startsWith("Average"));
  ok("nothing yet: 'No innings yet this season'", figureOf(live({ role: "batter" })) === "No innings yet this season" && figureOf(live({ role: "bowler" })) === "No innings yet this season");
  ok("missing is not zero: not out yet", figureOf(live({ role: "batter", innings: 2, runs: 60, ballsFaced: 45, dismissals: 0, avg: null })) === "Average — (not out yet)");
  ok("a career read that failed: '—' (the reason is said once, above the list)", figureOf(live({ role: "batter", innings: 9 }), { careerFailed: true }) === "—");
  ok("the demonstration's rows, as they are", figureOf({ role: "BAT", avg: 48.2 }) === "Average 48.2" && figureOf({ role: "BOWL", wkts: 8, econ: 7.2 }) === "8 wickets · economy 7.2");
}

group("Who sees a team-mate's health on Squad: staff with the status tier, never a family");
{
  ok("never a guardian, a pupil's own access or an enquiry", SUBJECT_SCOPED_ROLES.every((r) => !seesStatusTier(r)));
  ok("never a pupil on his side", !seesStatusTier("player"));
  ok("the side's coach and the director of sport do", seesStatusTier("coach") && seesStatusTier("directorofsport"));
  const wrong = ROLES.filter((r) => seesStatusTier(r) !== (!SUBJECT_SCOPED_ROLES.includes(r) && roleGrants(r, "medical.status.read")));
  ok(`for every role, exactly the status tier, never a family's (${wrong.length} wrong)`, wrong.length === 0, wrong);
  ok("...and a pupil or a parent is never asked for the load", !mayReadLoad([{ role: "player", school: HIL, team: "U15A" }], HIL, "U15A")
    && !mayReadLoad([{ role: "guardian", school: HIL, team: "U15A", subjects: ["p-pillay"] }], HIL, "U15A")
    && !mayReadLoad([{ role: "selfaccess", school: HIL, team: "U15A" }], HIL, "U15A"));
}

group("A pupil's and a parent's Squad, rendered: no fitness, no load, no injury line");
{
  const { createElement: h } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { SideWithoutFixture } = await import("../src/views/squadParts.jsx");
  // The maps hold a mark and a line for every boy, as if a read had answered: the gate alone must keep them off.
  const boys = [{ id: "p-bekker", name: "T Bekker", role: "bowler", bowlArm: "R", bowlStyle: "F", live: true, innings: 0, ballsBowled: 0 },
    { id: "p-cele", name: "S Cele", role: "batter", batHand: "R", live: true, innings: 0, ballsBowled: 0 }];
  const injured = new Map([["p-cele", "Injured · back Fri 4 Dec"]]);
  const chip = { word: "spike", label: "Spike", tone: "warning", mark: true, text: "Spike · 14 overs this week" };
  const render = (role, assignments) => {
    const statusTier = seesStatusTier(role);
    const loadOn = mayReadLoad(assignments, HIL, "U15A");
    const rowProps = (p, answer, g) => ({ player: p, answer, group: g, open: false, onOpen: () => {}, panel: null,
      ...rowExtras(p, { statusTier, loadOn, mark: p.id === "p-bekker" ? { restricted: false, chip } : null, injured }) });
    return renderToStaticMarkup(h(SideWithoutFixture, { players: boys, rowProps, addButton: null }));
  };
  const views = {
    "a pupil (player)": render("player", [{ role: "player", school: HIL, team: "U15A" }]),
    "a pupil's own access (selfaccess)": render("selfaccess", [{ role: "selfaccess", school: HIL, team: "U15A", subjects: ["p-bekker"] }]),
    "a parent (guardian)": render("guardian", [{ role: "guardian", school: HIL, team: "U15A", subjects: ["p-bekker"] }]),
  };
  for (const [who, html] of Object.entries(views)) {
    ok(`${who}: the boys as rows`, /data-testid="squad-row-p-bekker"/.test(html) && /Right-arm fast/.test(html));
    ok(`${who}: no load chip, no restricted line`, !/squad-load-/.test(html) && !/Spike/.test(html), html.length);
    ok(`${who}: no injury line, and no fitness`, !/squad-injured-|Injured/.test(html) && !/>(fit|injured|modified)</i.test(html));
  }
  const coach = render("coach", [{ role: "coach", school: HIL, team: "U15A" }]);
  ok("the side's coach, the control: the chip on the bowler, the injured line on the injured boy",
    /data-testid="squad-load-p-bekker"/.test(coach) && /data-testid="squad-injured-p-cele"/.test(coach) && !/squad-load-p-cele/.test(coach) && /Injured · back Fri 4 Dec/.test(coach));
  {
    const both = { statusTier: true, loadOn: true, injured: new Map([["p1", "Injured · back Fri 4 Dec"]]) };
    ok("a returning boy's row says 'Injured · back …' once, and nothing in the chip's place; 'Restricted · back …' stays",
      rowExtras({ id: "p1" }, { ...both, mark: { restricted: true, text: "Injured · back Fri 4 Dec" } }).mark === null
      && rowExtras({ id: "p1" }, { ...both, mark: { restricted: true, text: "Restricted · back Fri 4 Dec" } }).mark?.text === "Restricted · back Fri 4 Dec");
  }
  ok("no keys with no fixture, and no figure invented: 'No innings yet this season'", !/availability-set-/.test(coach) && /No innings yet this season/.test(coach));
  ok("with no fixture: 'No fixture arranged yet'", /No fixture arranged yet/.test(coach));
  ok("nothing under 12px in the rows' own styles", ![...coach.matchAll(/font-size:(\d+)px/g)].some((m) => Number(m[1]) < 12));
  ok("every control in a row is at least 44px tall", [...coach.matchAll(/<button[^>]*style="([^"]*)"/g)].every((m) => /min-height:44px/.test(m[1])));
  const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  ok("Squad takes the row's health and load through rowExtras, under seesStatusTier and mayReadLoad",
    /\.\.\.rowExtras\(p, \{ statusTier: seesFitness, loadOn, mark: rowMark\(p\), injured, careerFailed \}\)/.test(src("../src/views/SquadView.jsx"))
    && /const seesFitness = seesStatusTier\(role\);/.test(src("../src/views/SquadView.jsx")) && /useInjured\(signedIn\(\) && \(seesFitness \|\| loadOn\), role\)/.test(src("../src/views/SquadView.jsx")));
  ok("the walks' squad-card ids are gone with the cards", !/squad-card-/.test(src("../src/views/SquadView.jsx")) && !/squad-card-/.test(src("../src/views/squadParts.jsx")));
}

group("The board's gate: the lead and the answers only for a reader of the answers (review)");
{
  const SAT = { id: "sat", mySide: "home" };
  for (const role of ["player", "scorer", "principal", "medical", "analyst"]) {
    const b = squadBoard(role, SAT, { signedIn: true });
    ok(`${role}: no lead, no keys (no availability.read)`, !roleGrants(role, "availability.read") && b.lead === false && b.keys === false, b);
  }
  ok("the side's coach: the lead and the keys", JSON.stringify(squadBoard("coach", SAT, { signedIn: true })) === '{"lead":true,"keys":true}');
  ok("...signed out (a demonstration): the lead, no keys", JSON.stringify(squadBoard("coach", SAT, { signedIn: false })) === '{"lead":true,"keys":false}');
  ok("...at an away fixture (the read answers for the host's side): no lead", squadBoard("coach", { id: "away", mySide: "away" }, { signedIn: true }).lead === false);
  ok("...no fixture: no lead", squadBoard("coach", null, { signedIn: true }).lead === false);
  ok("a parent reads his own boy's answer: the lead, and keys the server limits to his boy", JSON.stringify(squadBoard("guardian", SAT, { signedIn: true })) === '{"lead":true,"keys":true}');
  const strip = (x) => x.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const sv = strip(readFileSync(new URL("../src/views/SquadView.jsx", import.meta.url), "utf8"));
  const sp = strip(readFileSync(new URL("../src/views/squadParts.jsx", import.meta.url), "utf8"));
  ok("Squad draws the side's answers (the one availability reader on it) only under the board's lead",
    /const board = squadBoard\(role, match, \{ signedIn: signedIn\(\), mayDo: holdsCapability \}\);/.test(sv) && /\{team&&!sideEmpty&&\(leadOn\s*\?\s*<SideWithFixture/.test(sv)
    && /const leadOn = board\.lead;/.test(sv) && /const mayAnswer = board\.keys;/.test(sv)
    && (sp.match(/useFixtureAnswers\(/g) ?? []).length === 1 && !/useLive\("availability"/.test(sv) && !/useLive\("availability"/.test(sp));
}

group("A pupil and a parent, with a fixture, rendered");
{
  const { createElement: h } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { SideWithFixture, SideWithoutFixture } = await import("../src/views/squadParts.jsx");
  const SAT = { id: "m-sat", mySide: "home", date: "2026-12-12", time: "09:00", homeTeam: "U15A", awayTeam: "Riverside High", awayTeamCode: "U15A", startsAt: "2026-12-12T07:00:00Z" };
  const boys = [{ id: "p-pillay", name: "R Pillay", role: "bowler", bowlArm: "R", bowlStyle: "F", live: true, innings: 0, ballsBowled: 0 },
    { id: "p-bekker", name: "T Bekker", role: "batter", batHand: "R", live: true, innings: 0, ballsBowled: 0 }];
  const chip = { word: "spike", label: "Spike", tone: "warning", mark: true, text: "Spike · 14 overs this week" };
  const rowsFor = (role, assignments) => {
    const statusTier = seesStatusTier(role), loadOn = mayReadLoad(assignments, HIL, "U15A");
    return (p, answer, g) => ({ player: p, answer, group: g, open: false, onOpen: () => {}, panel: null,
      ...rowExtras(p, { statusTier, loadOn, mark: { restricted: false, chip }, injured: new Map([["p-pillay", "Injured · back Fri 4 Dec"]]) }) });
  };
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, ...rest) => { asked.push(String(u)); return realFetch ? realFetch(u, ...rest) : new Response("{}"); };
  try {
    // A pupil: the board's gate gives him the boys alone.
    const pb = squadBoard("player", SAT, { signedIn: true });
    const pupil = renderToStaticMarkup(pb.lead
      ? h(SideWithFixture, { role: "player", match: SAT, upcoming: [SAT], onPickFixture: () => {}, team: "U15A", players: boys, mayPick: false, onPickSide: () => {}, mayAnswer: pb.keys, offline: false, rowProps: rowsFor("player", [{ role: "player", school: HIL, team: "U15A" }]), addButton: null })
      : h(SideWithoutFixture, { players: boys, rowProps: rowsFor("player", [{ role: "player", school: HIL, team: "U15A" }]), addButton: null, noFixture: false }));
    ok("a pupil with a fixture: the boys, and no lead, no Chase, no counts", /squad-row-p-pillay/.test(pupil) && !/squad-lead|Chase|not answered/.test(pupil));
    ok("...no keys on his team-mates' rows, and no answer said of them", !/availability-set-|availability-state-/.test(pupil));
    ok("...no 'No fixture arranged yet' (there is one)", !/No fixture arranged yet/.test(pupil));
    ok("...no load, no injury line, no fitness", !/squad-load-|squad-injured-|Spike|Injured/.test(pupil));
    ok("...and no availability request", !asked.some((u) => /availability/.test(u)), asked);
    // A parent: the lead over his own boy's row (the read is his boy's alone), still no health and no load.
    const gb = squadBoard("guardian", SAT, { signedIn: false });
    const parent = renderToStaticMarkup(h(SideWithFixture, { role: "guardian", match: SAT, upcoming: [SAT], onPickFixture: () => {}, team: "U15A", players: [boys[0]],
      mayPick: false, onPickSide: () => {}, mayAnswer: gb.keys, offline: false, rowProps: rowsFor("guardian", [{ role: "guardian", school: HIL, team: "U15A", subjects: ["p-pillay"] }]), addButton: null }));
    ok("a parent with a fixture: the lead names it, over his own boy's row", gb.lead && /squad-lead-fixture/.test(parent) && /v Riverside High/.test(parent) && /squad-row-p-pillay/.test(parent) && !/p-bekker/.test(parent));
    ok("...no load chip, no injury line, no fitness on it", !/squad-load-|squad-injured-|Spike|Injured/.test(parent));
  } finally { globalThis.fetch = realFetch; }
}

group("The pressed key sends nothing (review: a re-send overwrote who said it, and the family's reason)");
{
  const { AnswerKeys } = await import("../src/views/availability.jsx");
  const sent = [];
  const els = [];
  const walk = (e) => { if (!e || typeof e !== "object") return; if (Array.isArray(e)) return e.forEach(walk); if (e.props?.["data-testid"]) els.push(e); walk(e.props?.children); };
  walk(AnswerKeys({ id: "b1", name: "T Bekker", answer: { status: "available" }, onAnswer: (v) => sent.push(v) }));
  const key = (v) => els.find((e) => e.props["data-testid"] === `availability-set-b1-${v}`);
  ok("the pressed key (his answer now) has no action and says it is disabled", key("available")?.props["aria-pressed"] === true && key("available")?.props["aria-disabled"] === true && key("available")?.props.onClick === undefined);
  key("doubtful")?.props.onClick?.();
  ok("...the others send their answer", sent.join() === "doubtful" && key("unavailable")?.props["aria-disabled"] === false);
  const again = []; const e2 = [];
  const walk2 = (e) => { if (!e || typeof e !== "object") return; if (Array.isArray(e)) return e.forEach(walk2); if (e.props?.["data-testid"]) e2.push(e); walk2(e.props?.children); };
  walk2(AnswerKeys({ id: "b2", answer: { status: "needs_reconfirming", needsReconfirming: true, saidStatus: "available" }, onAnswer: (v) => again.push(v) }));
  e2.find((e) => e.props["data-testid"] === "availability-set-b2-available")?.props.onClick?.();
  ok("asked again: no key is pressed, so Available sends (it answers about this fixture)", again.join() === "available");
  const grp = [];
  const walk3 = (e) => { if (!e || typeof e !== "object") return; if (Array.isArray(e)) return e.forEach(walk3); if (e.props?.role === "group") grp.push(e.props["aria-label"]); walk3(e.props?.children); };
  walk3(AnswerKeys({ id: "b1", name: "T Bekker", answer: null, onAnswer: () => {} }));
  ok("the keys' group is named for him: \"T Bekker's answer\"", grp.join() === "T Bekker's answer");
}

group("S7 counts through the one set itself");
{
  const sig = readFileSync(new URL("../src/lib/signals.js", import.meta.url), "utf8");
  ok("signals.js S7: unanswered(c.readiness, c.gate.teamCode), no counter of its own", /const none = unanswered\(c\.readiness, c\.gate\.teamCode \?\? null\)\.length;/.test(sig));
}

console.log(`\n${"─".repeat(52)}\nSQUAD ANSWERS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
