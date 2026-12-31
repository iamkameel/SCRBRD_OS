/**
 * What the Match Centre works out before it draws (lib/matchCentre.js,
 * redesign step 3c): the sides named in full and by code, the match line,
 * where the match is, the scorecard's parts from the fold, the innings
 * break, the commentary grouped by over, and the reader's names for the
 * commentary generator. Pure: no DOM, no database.
 */
import {
  inningsStart, batters, bowler, ball, penalty, retire, deriveInnings, deriveMatch, deriveCommentary, BALL_TYPE, keeper,
  revision, playStopped,
} from "@scrbrd/scoring";
import {
  nameCode, sideName, sidesOf, sideOfTeam, teamOf, inningsPhase, ageGroupOf, matchLine, nameBook, fowLines,
  didNotBat, extrasOf, runCounts, dismissalKey, inningsBreak, commentaryByOver, oversOf, boardInnings,
  resultText, revisionNotice, upcomingAndRecent, listSections, nextFixtureOf, keepersOfSide,
  inningsSides, withSides, fieldingTeamOf, winnerSideOf, teamNamer, statusSentence, namedInnings, shownName, isUnnamed,
  figureBand, replayAgrees, logStamp, otherLiveGames, playStartedUnder, checkBookAsked, offersCheckBook,
} from "../src/lib/matchCentre.js";
import { scoresOf } from "../src/lib/matchCard.js";
import { deliveryOptions } from "../src/lib/correctionEffect.js";
import { rainStory } from "../src/lib/rainStory.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

group("A side's name: in full, and by code");
ok("a short name is its own code", nameCode("Hilton") === "Hilton");
ok("three words or more: initials", nameCode("Westville Boys' High") === "WBH" && nameCode("Durban High School") === "DHS");
ok("two long words: the first", nameCode("Maritzburg College") === "Maritzburg");
ok("school.code and the side, where the read gave the code",
   JSON.stringify(sideName({ label: "Hilton College 1XI", schoolCode: "HIL", team: "1XI" })) === JSON.stringify({ full: "Hilton College 1XI", short: "HIL 1XI" }));
ok("...the name's initials where it did not", sideName({ label: "Westville Boys' High 1XI", team: "1XI" }).short === "WBH 1XI");
ok("a free-text opponent keeps its side", sideName({ fallback: "Durban High School 1st XI" }).short === "DHS 1XI");
const live = { homeTeam: "1XI", homeLabel: "Hilton College 1XI", homeCode: "HIL", awayTeam: "Westville Boys' High 1XI",
  awayLabel: "Westville Boys' High 1XI", awayCode: null, awayTeamCode: "1XI", venue: "Gordon Sherwood Oval", date: "2026-09-26", time: "10:00" };
ok("both sides of a live fixture", sidesOf(live).home.short === "HIL 1XI" && sidesOf(live).away.full === "Westville Boys' High 1XI");
ok("a demonstration fixture (no labels)", JSON.stringify(sidesOf({ homeTeam: "Hilton 1st XI", awayTeam: "Michaelhouse 1st XI" }))
   === JSON.stringify({ home: { full: "Hilton 1st XI", short: "Hilton 1XI" }, away: { full: "Michaelhouse 1st XI", short: "Michaelhouse 1XI" } }));
ok("the pad's innings names find their side", sideOfTeam(live, "1XI") === "home" && sideOfTeam(live, "Westville Boys' High 1XI") === "away");
ok("...and a name that is neither is named as it is", teamOf(live, "Somebody XI").full === "Somebody XI");

group("The match line, and where the match is");
ok("the age group of a side", ageGroupOf("U16B") === "U16" && ageGroupOf("1XI") === "1st XI" && ageGroupOf("Hilton 1st XI") === null);
ok("competition · age group · ground · start · weather (the innings is the status sentence's, CRI-1.2)",
   matchLine({ match: live, competition: "KZN Super League", weather: { tempC: 25, condition: "Sunny" } })
   === "KZN Super League · 1st XI · Gordon Sherwood Oval · Sat 26 Sep · 10:00 · 25° sunny");
ok("a part the fixture does not have is left out, not dashed", matchLine({ match: { homeTeam: "1XI", homeLabel: "Hilton 1XI" } }) === "1st XI");
const open = [inningsStart({ battingTeam: "1XI", bowlingTeam: "Opp", squad: [{ id: "a", name: "A One" }, { id: "b", name: "B Two" }, { id: "c", name: "C Three" }, { id: "d", name: "D Four" }], overs: 1 }),
  batters({ striker: "a", nonStriker: "b" }), bowler({ bowler: "Typed Bowler" })];
const one = deriveInnings([...open, ball({ value: 1 })]);
ok("one innings under way", inningsPhase([one]) === "1st innings");
const done = deriveInnings([...open, ...[4, 6, 1, 0, 2, 2].map((v) => ball({ value: v }))]);
ok("the first innings over: the break", inningsPhase([done]) === "Innings break");
ok("...still the break with the second opened and no ball bowled", inningsPhase([done, deriveInnings([inningsStart({ battingTeam: "Opp" })])]) === "Innings break");
ok("a result", inningsPhase([done, done], { winner: "x" }) === "Result");
ok("the board shows the innings in play", boardInnings([done, one]).index === 1);
ok("...and at the break, the one just finished", JSON.stringify(boardInnings([done])) === JSON.stringify({ index: 0, atBreak: true }));

group("The scorecard's parts, from the fold");
const log = [...open, ball({ value: 4 }), ball({ value: 1 }), ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }),
  batters({ striker: "c" }), penalty({ runs: 5, toBattingTeam: true, reason: "helmet_struck" }), ball({ type: BALL_TYPE.WIDE, value: 0 }),
  ball({ type: BALL_TYPE.NO_BALL, value: 0 }), ball({ value: 2 })];
const withIds = log.map((e, i) => ({ ...e, id: `e${i}` }));
const inn = deriveInnings(withIds);
ok("the fall of wickets as the prototype writes it", fowLines(inn)[0] === "5/1 · B Two · 0.3", fowLines(inn));
ok("did not bat: the squad nobody has a line for", JSON.stringify(didNotBat(inn).map((p) => p.name)) === JSON.stringify(["D Four"]));
const ex = extrasOf(inn);
ok("extras as NB · WD · B · LB · PEN", ex.parts.NB === 1 && ex.parts.WD === 1 && ex.parts.PEN === 5 && ex.total === 7, ex);
ok("a batter's 1s to 6s, off the bat", JSON.stringify(runCounts(inn, "a")) === JSON.stringify({ 1: 1, 2: 0, 3: 0, 4: 1, 6: 0 }), runCounts(inn, "a"));
ok("the key of the line that tells his dismissal", dismissalKey(inn, "b") === "e:e5");
const r = deriveInnings([...open, { ...retire({ batter: "a", reason: "out" }), id: "r1" }]);
ok("...a retirement's, for a wicket with no ball", dismissalKey(r, "a", [{ ...retire({ batter: "a", reason: "out" }), id: "r1" }]) === "e:r1");
ok("overs as a card writes them", oversOf(60) === "10" && oversOf(33) === "5.3");

group("The innings break");
const brk = inningsBreak(done);
ok("top scorers, most first", brk.topScorers[0].runs >= (brk.topScorers[1]?.runs ?? 0));
ok("best bowling", brk.bestBowling.length === 1 && brk.bestBowling[0].id === "Typed Bowler");
ok("most boundaries", brk.boundaries?.fours + brk.boundaries?.sixes >= 1);
ok("best strike rate needs ten balls", brk.strikeRate === null);

group("The commentary, newest first, by over; and the reader's names");
const evs = [...open.map((e, i) => ({ ...e, id: `x${i}` })), ...[1, 4, 0, 0, 1, 2, 6].map((v, i) => ({ ...ball({ value: v }), id: `b${i}` }))];
const items = deriveCommentary(evs, { nameOf: nameBook(deriveMatch(evs).innings) });
const groups = commentaryByOver(items);
ok("the latest over first", groups[0].over === 1 && groups[1].over === 0);
ok("its lines newest first", groups[1].lines.at(-1).kind === "innings_start" && groups[0].lines.filter((l) => l.kind !== "innings_end")[0].key === "e:b6");
ok("the over's summary heads its group", groups[1].end?.kind === "over_end" && !groups[1].lines.some((l) => l.kind === "over_end"));
const names = nameBook([deriveInnings(evs)], [{ id: "0a1b2c3d-0000-4000-8000-00000000000f", name: "Roster Name" }]);
ok("names from the squads the log carries", names("a") === "A One");
ok("...then the reader's roster", names("0a1b2c3d-0000-4000-8000-00000000000f") === "Roster Name");
ok("...a typed name as typed", names("Typed Bowler") === "Typed Bowler");
ok("...and an id nobody names is nobody, never the id", names("0a1b2c3d-0000-4000-8000-0000000000ff") === null);
ok("the generator then says the role", deriveCommentary([{ ...batters({ striker: "0a1b2c3d-0000-4000-8000-0000000000ff", nonStriker: "b" }), id: "q" }],
  { nameOf: names })[0].text.startsWith("The striker"));

group("SCRBRD-100: the result in one clear moment");
ok("a winner and the margin, in words", resultText(live, { winner: "1XI", margin: "23 runs" }) === "Hilton College 1XI won by 23 runs");
ok("...4 wickets, the fold's own words", resultText(live, { winner: "Westville Boys' High 1XI", margin: "4 wickets" })
   === "Westville Boys' High 1XI won by 4 wickets");
ok("a tie", resultText(live, { winner: null, margin: "tie" }) === "Match tied");
ok("no result yet", resultText(live, null) === null);
// SCRBRD-114 phase 3a: the outcome shape, the fold's or match_result()'s.
ok("a fold's win, named by side as the Match Centre names it",
   resultText(live, { outcome: "away_win", marginKind: "wickets", marginValue: 4, winnerSide: "away", winnerKey: "Westville Boys' High 1XI",
                      playOutcome: "away_win", decision: null, decisionApplied: false }) === "Westville Boys' High 1XI won by 4 wickets");
ok("...told no sides, by the innings' own name",
   resultText(live, { outcome: "win", marginKind: "runs", marginValue: 1, winnerSide: null, winnerKey: "1XI",
                      playOutcome: "win", decision: null, decisionApplied: false }) === "Hilton College 1XI won by 1 run");
ok("a no result is \"No result\", never \"Match tied (no result)\"",
   resultText(live, { outcome: "no_result", winner: null, margin: "no result", playOutcome: "no_result", decision: null, decisionApplied: false }) === "No result");
const walk = { outcome: "home_win", marginKind: "walkover", winnerSide: "home", playOutcome: "in_progress", decisionApplied: true,
               decision: { kind: "walkover", side: "home", reason: "Westville did not arrive" } };
ok("a walkover", resultText(live, walk) === "Walkover to Hilton College 1XI");
const award = { outcome: "tie", winnerSide: "away", playOutcome: "tie", decisionApplied: true,
                decision: { kind: "awarded", side: "away", reason: "the higher seed goes through" } };
ok("an award beside a tie, with the reason signed in and without it on the public page",
   resultText(live, award) === "Match tied; awarded to Westville Boys' High 1XI by the organiser: the higher seed goes through"
   && resultText(live, award, { reasons: false }) === "Match tied; awarded to Westville Boys' High 1XI by the organiser");

group("SCRBRD-100: a rain delay or interruption");
ok("overs and target both revised", JSON.stringify(revisionNotice({ revised: { overs: 42, target: 180, reason: "rain" } }))
   === JSON.stringify({ label: "Rain delay", text: "Overs revised to 42; target 180" }));
ok("overs alone", revisionNotice({ revised: { overs: 15, target: null, reason: "ground unfit" } }).text === "Overs revised to 15");
ok("target alone", revisionNotice({ revised: { overs: null, target: 90, reason: "bad_light" } }).text === "Target revised to 90");
ok("a reason with no mapped word: still says a status", revisionNotice({ revised: { overs: 10, target: null, reason: "other" } }).label === "Play interrupted");
ok("no revision on record: nothing to say", revisionNotice({ revised: null }) === null && revisionNotice(null) === null);

group("SCRBRD-100: no live matches — upcoming and recent, from the list's own read");
const MS = [
  { id: "u1", status: "upcoming", date: "2026-10-05" }, { id: "u2", status: "upcoming", date: "2026-10-01" },
  { id: "c1", status: "complete", date: "2026-09-01" }, { id: "c2", status: "complete", date: "2026-09-20" },
  { id: "l1", status: "live", date: "2026-09-27" },
];
const MS_NOW = Date.parse("2026-09-27T12:00:00+02:00");
const ur = upcomingAndRecent(MS, { limit: 3, now: MS_NOW });
ok("upcoming, soonest first", ur.upcoming.map((m) => m.id).join() === "u2,u1");
ok("recent results, latest first", ur.recent.map((m) => m.id).join() === "c2,c1");

group("SCRBRD-100: the full-time screen links onward");
const withNext = [...MS, { id: "n1", status: "upcoming", date: "2026-10-10", homeLabel: "Hilton College 1XI" },
  { id: "n2", status: "upcoming", date: "2026-10-02", homeLabel: "Hilton College 1XI" }];
ok("a side's own next fixture, soonest first", nextFixtureOf(withNext, { label: "Hilton College 1XI" }).id === "n2");
ok("never the fixture itself", nextFixtureOf(withNext, { label: "Hilton College 1XI", excludeId: "n2" }).id === "n1");
ok("a side that never appears as a home label: nothing to find, honestly", nextFixtureOf(withNext, { label: "Some Other School 1st XI" }) === null);
ok("no label at all (an untenanted opponent)", nextFixtureOf(withNext, { label: null }) === null);

group("SCRBRD-100: the amendment flow's delivery picker");
const commentary100 = deriveCommentary(evs, { nameOf: nameBook(deriveMatch(evs).innings) });
const opts = deliveryOptions(commentary100, 0);
ok("every real delivery, oldest first", opts.length > 0 && opts.every((o, i) => i === 0 || opts[i - 1].over < o.over || (opts[i - 1].over === o.over && opts[i - 1].ball <= o.ball)));
ok("...the balls and nothing that opened the innings or named a boy", opts.length === deriveMatch(evs).innings[0].ballLog.length && opts.every((o) => evs.find((e) => e.id === o.targetKey).kind === "ball"));
ok("no milestone or over-end line among them", opts.every((o) => !/#/.test(o.key)));
ok("the target key is the raw event id, with no e: prefix", opts[0].targetKey === opts[0].key.slice(2));
ok("a wicket's dismissal is not among the deliveries of an innings never played", deliveryOptions(commentary100, 9).length === 0);

group("SCRBRD-126: the wicket-keeper's mark");
{
  const TS = Date.parse("2026-09-15T08:00:00Z");
  const A = [{ id: "a1", name: "A One" }, { id: "a2", name: "A Two" }], B = [{ id: "b1", name: "B One" }, { id: "b2", name: "B Two" }];
  const kevs = [
    inningsStart({ innings: 0, battingTeam: "Aside", bowlingTeam: "Bside", squad: A, bowlingSquad: B, overs: 2, clientTs: TS }),
    keeper({ innings: 0, keeper: "b2", clientTs: TS }),
    inningsStart({ innings: 1, battingTeam: "Bside", bowlingTeam: "Aside", squad: B, bowlingSquad: A, overs: 2, clientTs: TS }),
    // Each keeps for a ball: named and changed before one, he never kept (30 Dec 2026).
    keeper({ innings: 1, keeper: "a1", clientTs: TS }), ball({ innings: 1, type: "run", value: 0, clientTs: TS }), keeper({ innings: 1, keeper: "a2", clientTs: TS }),
  ];
  const kinns = deriveMatch(kevs).innings;
  ok("the side batting in the first innings kept with a1 and a2 when it fielded", [...keepersOfSide(kinns, 0)].join() === "a1,a2");
  ok("the side batting second kept with b2", [...keepersOfSide(kinns, 1)].join() === "b2");
  ok("no keeper recorded: nobody marked", keepersOfSide(deriveMatch(evs).innings, 0).size === 0 && keepersOfSide([], 0).size === 0);
}


// ── 1XI v 1XI (Kameel's screenshot, 8 Dec): both innings were "Hilton College 1XI innings" ──
group("1XI v 1XI: each innings is named by the side that batted it, not by a code both sides share");
{
  const TS = Date.parse("2026-12-05T08:00:00Z");
  // Both schools' first XIs: the pad wrote "1XI" for each side, and the away side's text is "1XI" too.
  const same = { homeTeam: "1XI", homeLabel: "Hilton College 1XI", homeCode: "HIL", awayTeam: "1XI", awayLabel: "Westville Boys' High 1XI",
    awayCode: "WBH", awayTeamCode: "1XI", status: "complete" };
  const H = Array.from({ length: 11 }, (_, i) => ({ id: `h${i}`, name: `H Boy ${i + 1}` }));
  const W = Array.from({ length: 11 }, (_, i) => ({ id: `w${i}`, name: `W Boy ${i + 1}` }));
  /** One over of runs, each innings its own log. */
  const innLog = (n, bat, bowl, runs, extra = {}) => [
    inningsStart({ innings: n, battingTeam: "1XI", bowlingTeam: "1XI", teamKey: "1XI", bowlingTeamKey: "1XI", squad: bat, bowlingSquad: bowl, overs: 1, clientTs: TS, ...extra }),
    batters({ innings: n, striker: bat[0].id, nonStriker: bat[1].id, clientTs: TS }),
    bowler({ innings: n, bowler: bowl[10].id, clientTs: TS }),
    ...runs.map((v) => ball({ innings: n, type: BALL_TYPE.RUN, value: v, clientTs: TS })),
  ];
  // Hilton bat first and make 9; Westville chase and reach 10 off five balls.
  const evs = [...innLog(0, H, W, [1, 2, 0, 4, 0, 2]), ...innLog(1, W, H, [4, 4, 1, 1, 0], { target: 10 })];
  const m = deriveMatch(evs);
  ok("the name alone says neither side now, never the home side by default", sideOfTeam(same, "1XI") === null);
  ok("by the squads and the order of play: Hilton first, Westville second", inningsSides(same, m.innings).join() === "home,away", inningsSides(same, m.innings));
  ok("...the toss on the fixture says who batted first when nothing else does",
     inningsSides({ ...same, tossWonBy: "away", tossDecision: "bat" }, [{ battingTeam: "1XI" }, { battingTeam: "1XI" }]).join() === "away,home");
  ok("...and the side that put the other in", inningsSides({ ...same, tossWonBy: "away", tossDecision: "bowl" }, [{ battingTeam: "1XI" }, { battingTeam: "1XI" }]).join() === "home,away");
  ok("...nothing at all to go on: home first, then alternate", inningsSides(same, [{ battingTeam: "1XI" }, { battingTeam: "1XI" }]).join() === "home,away");
  // Two innings a side with the follow-on: Westville bat twice in a row. The squads say so, not the order.
  const fo = [{ battingTeam: "1XI", squad: W, bowlingSquad: H }, { battingTeam: "1XI", squad: H, bowlingSquad: W },
              { battingTeam: "1XI", squad: H, bowlingSquad: W }, { battingTeam: "1XI", squad: W, bowlingSquad: H }];
  ok("the follow-on: the squads say who batted, not the order (toss: Westville chose to bat)",
     inningsSides({ ...same, tossWonBy: "away", tossDecision: "bat" }, fo).join() === "away,home,home,away", inningsSides({ ...same, tossWonBy: "away", tossDecision: "bat" }, fo));
  withSides(same, m.innings);
  ok("the scorecard's and the card's headers: Hilton, then Westville",
     teamOf(same, m.innings[0]).full === "Hilton College 1XI" && teamOf(same, m.innings[1]).full === "Westville Boys' High 1XI",
     m.innings.map((x) => teamOf(same, x).full));
  ok("the fielding side of each, for the innings break's \"need N to win\"",
     fieldingTeamOf(same, m.innings[0]).full === "Westville Boys' High 1XI" && fieldingTeamOf(same, m.innings[1]).short === "HIL 1XI");
  ok("the fold's own winner is a name both share", m.result?.winner === "1XI" && m.result?.winnerSide == null, m.result);
  ok("...so the winner is the side that won, by the engine's own rule over the innings' sides", winnerSideOf(same, m.innings, m.result) === "away");
  ok("the result in words names Westville, not Hilton",
     resultText(same, m.result, { innings: m.innings }) === "Westville Boys' High 1XI won by 10 wickets", resultText(same, m.result, { innings: m.innings }));
  ok("the status sentence says the same", statusSentence(same, { innings: m.innings, result: m.result }).text === "Westville Boys' High 1XI won by 10 wickets",
     statusSentence(same, { innings: m.innings, result: m.result }));
  ok("the innings break, mid-match: Westville need 10", statusSentence({ ...same, status: "live" }, { innings: [m.innings[0]], result: null }).text.startsWith("Innings break: Westville Boys' High 1XI need 10"),
     statusSentence({ ...same, status: "live" }, { innings: [m.innings[0]], result: null }));
  const card = scoresOf({ ...same, status: "live" }, m.innings);
  ok("the match card's two scores, one a side", card.home === "9/0 · 1 over" && card.away === "10/0 · 0.5 overs", card);
  const name = teamNamer(same, m.innings, m.result);
  const words = deriveCommentary(evs, { teamName: name }).map((c) => c.text).join(" | ");
  ok("the commentary: Westville need 10, and Westville win", words.includes("Westville Boys' High 1XI need 10 to win") && words.includes("Westville Boys' High 1XI win by 10 wickets"), words.slice(-400));
  ok("...and never says Hilton chased", !words.includes("Hilton College 1XI reach the target"));
  // A fixture whose names do tell the sides apart is read by name, as before.
  const named = { ...same, awayTeam: "Westville Boys' High 1XI" };
  const dn = [{ battingTeam: "1XI" }, { battingTeam: "Westville Boys' High 1XI" }];
  ok("names that differ: by name, as before (the home code that is also the away code leans home)",
     inningsSides(named, dn).join() === "home,away" && sideOfTeam(named, "1XI") === "home" && sideOfTeam(named, "Westville Boys' High 1XI") === "away");
  ok("...and the away side first by name", inningsSides(named, [...dn].reverse()).join() === "away,home");
  // The keepers follow the side, not the shared code.
  const kinns = deriveMatch([
    inningsStart({ innings: 0, battingTeam: "1XI", bowlingTeam: "1XI", squad: H, bowlingSquad: W, overs: 2, clientTs: TS }), keeper({ innings: 0, keeper: "w3", clientTs: TS }),
    inningsStart({ innings: 1, battingTeam: "1XI", bowlingTeam: "1XI", squad: W, bowlingSquad: H, overs: 2, clientTs: TS }), keeper({ innings: 1, keeper: "h4", clientTs: TS }),
  ]).innings;
  withSides(same, kinns);
  ok("each side's keeper is its own", [...keepersOfSide(kinns, 0)].join() === "h4" && [...keepersOfSide(kinns, 1)].join() === "w3");
}

// ── Names, never ids (Kameel's screenshot, 8 Dec: de300000-…-000000000168 on the card) ──
group("Every boy is named as the scorecard names him for this reader, never by his id");
{
  const TS = Date.parse("2026-12-05T08:00:00Z");
  const uid = (n) => `de300000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const ours = Array.from({ length: 11 }, (_, i) => ({ id: uid(100 + i), name: `Our Boy ${i + 1}` }));
  // The other school's boys: their ids on the log, no name this reader holds, one of them typed by the scorer.
  const theirs = Array.from({ length: 11 }, (_, i) => ({ id: uid(160 + i) }));
  const evs = [
    inningsStart({ innings: 0, battingTeam: "1XI", bowlingTeam: "1XI", squad: theirs, bowlingSquad: ours, overs: 2, clientTs: TS }),
    batters({ innings: 0, striker: uid(160), nonStriker: uid(161), clientTs: TS }),
    bowler({ innings: 0, bowler: uid(110), clientTs: TS }),
    ball({ innings: 0, type: BALL_TYPE.RUN, value: 4, clientTs: TS }),
    ball({ innings: 0, type: BALL_TYPE.WICKET, value: 0, dismissal: "caught", fielder: uid(105), clientTs: TS }),
    batters({ innings: 0, striker: uid(168), clientTs: TS }),
    ball({ innings: 0, type: BALL_TYPE.RUN, value: 6, clientTs: TS }),
    ball({ innings: 0, type: BALL_TYPE.RUN, value: 1, clientTs: TS }),
    inningsStart({ innings: 1, battingTeam: "1XI", bowlingTeam: "1XI", squad: ours, bowlingSquad: theirs, overs: 2, clientTs: TS }),
    batters({ innings: 1, striker: uid(100), nonStriker: uid(101), clientTs: TS }),
    bowler({ innings: 1, bowler: uid(168), clientTs: TS }),
    ball({ innings: 1, type: BALL_TYPE.RUN, value: 2, clientTs: TS }),
    bowler({ innings: 1, bowler: "K Typedname", clientTs: TS }),
    ball({ innings: 1, type: BALL_TYPE.WICKET, value: 0, dismissal: "bowled", clientTs: TS }),
  ];
  const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const raw = deriveMatch(evs).innings;
  ok("the fold names a boy it has no name for by his id (the screenshot's cause)", raw[0].batsmen.some((b) => b.name === uid(168)));
  // This reader's roster read names one of the other school's boys (he may read him); the rest he may not.
  const inns = namedInnings(deriveMatch(evs).innings, [{ id: uid(161), name: "Read Boy" }]);
  const names = inns.flatMap((x) => [...x.batsmen, ...x.bowlers].map((b) => b.name));
  ok("no name is an id", names.every((n) => !UUID_ANY.test(n)), names);
  ok("a boy the reader's own roster names is named", inns[0].batsmen.find((b) => b.id === uid(161))?.name === "Read Boy");
  ok("a boy nobody names here is his place in the order", inns[0].batsmen.find((b) => b.id === uid(168))?.name === "Batter 3", inns[0].batsmen.map((b) => b.name));
  ok("...and as a bowler, his place in the attack", inns[1].bowlers.find((b) => b.id === uid(168))?.name === "Bowler 1", inns[1].bowlers.map((b) => b.name));
  ok("a name the scorer typed stands", inns[1].bowlers.some((b) => b.name === "K Typedname"));
  ok("the squads' names stand", inns[0].bowlers[0].name === "Our Boy 11" && inns[1].batsmen[0].name === "Our Boy 1");
  ok("the fall of wickets, the partnerships and the dismissals carry no id either",
     !UUID_ANY.test(JSON.stringify(inns.map((x) => [x.fow, x.partnerships, x.batsmen.map((b) => b.dismissal)]))),
     inns.map((x) => [x.fow, x.partnerships, x.batsmen.map((b) => b.dismissal)]));
  ok("the last guard: an id is never shown where a name goes", shownName(uid(1), "Batter") === "Batter" && shownName("D Erasmus", "Batter") === "D Erasmus"
     && isUnnamed(null) && isUnnamed("  ") && !isUnnamed("K Typedname"));
}


group("The spectator's header (Stitch batch 1): the band of labelled figures, the ball-log stamp, the games on now");
{
  const TS = Date.parse("2026-12-05T08:00:00Z");
  const fx = { homeTeam: "1XI", homeLabel: "Hilton College 1XI", homeCode: "HIL", awayTeam: "Kearsney College 1XI", awayLabel: "Kearsney College 1XI",
    awayTeamCode: "1XI", status: "live", overs: 5, format: "T5", schoolId: "s-hil", awaySchoolId: "s-kea" };
  const H = Array.from({ length: 11 }, (_, i) => ({ id: `h${i}`, name: `H Boy ${i + 1}` }));
  const K = Array.from({ length: 11 }, (_, i) => ({ id: `k${i}`, name: `K Boy ${i + 1}` }));
  const start = (n, bat, bowl, teamKey, extra = {}) => [
    inningsStart({ innings: n, battingTeam: teamKey, bowlingTeam: teamKey === "1XI" ? "Kearsney College 1XI" : "1XI", squad: bat, bowlingSquad: bowl, overs: 5, clientTs: TS, ...extra }),
    batters({ innings: n, striker: bat[0].id, nonStriker: bat[1].id, clientTs: TS }),
    bowler({ innings: n, bowler: bowl[10].id, clientTs: TS }),
  ];
  const runs = (n, list) => list.map((v) => ball({ innings: n, type: BALL_TYPE.RUN, value: v, clientTs: TS }));
  const labels = (b) => b.map((x) => x.label).join(" · ");
  const fig = (b, key) => b.find((x) => x.key === key)?.value;

  // Hilton bat: 1 over and 2 balls, 14 runs, one wide.
  const first = [...start(0, H, K, "1XI"), ...runs(0, [1, 4, 0, 2, 1, 0]), ball({ innings: 0, type: BALL_TYPE.WIDE, value: 0, clientTs: TS }), ...runs(0, [4, 1])];
  const f1 = deriveMatch(first);
  const b1 = figureBand(fx, f1);
  ok("first innings: Run rate · Partnership · Extras · Overs left", labels(b1) === "Run rate · Partnership · Extras · Overs left", b1);
  ok("...the run rate is the fold's, to two places (14 off 8 balls)", fig(b1, "crr") === "10.50", b1);
  ok("...the stand in runs (balls), said in words", fig(b1, "partnership") === "14 (8)"
     && b1.find((x) => x.key === "partnership").say === "14 runs off 8 balls", b1);
  ok("...the extras, and the overs left of five", fig(b1, "extras") === "1" && fig(b1, "left") === "3.4", b1);
  ok("...team-level only: no boy's name anywhere in it", !/Boy/.test(JSON.stringify(b1)));
  ok("nothing before a ball is bowled (no innings)", figureBand(fx, { innings: [] }).length === 0);
  ok("nothing without a fold (a list card)", figureBand(fx, null).length === 0);

  // Hilton make 34 in five overs: the break.
  const full = [...start(0, H, K, "1XI"), ...runs(0, [1, 1, 1, 1, 1, 1, 2, 2, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1])];
  const fb = deriveMatch(full);
  const bb = figureBand(fx, fb);
  ok("the innings break: Target · Overs · Required rate", labels(bb) === "Target · Overs · Required rate", bb);
  ok("...35 to win from 5 overs, at 7.00", fig(bb, "target") === "35" && fig(bb, "overs") === "5" && fig(bb, "rrr") === "7.00", bb);

  // Kearsney chase: 2 overs bowled, 12 runs.
  const chase = [...full, ...start(1, K, H, "Kearsney College 1XI", { target: 35 }), ...runs(1, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1])];
  const fc = deriveMatch(chase);
  const bc = figureBand(fx, fc);
  ok("the chase: Target · Run rate · Required rate · Partnership", labels(bc) === "Target · Run rate · Required rate · Partnership", bc);
  ok("...23 needed off 18 balls is 7.67 an over", fig(bc, "target") === "35" && fig(bc, "crr") === "6.00" && fig(bc, "rrr") === "7.67", bc);
  // ...and into the last two overs: 10 needed off 11 balls.
  const late = deriveMatch([...chase, ...runs(1, [2, 2, 2, 2, 2, 2, 1])]);
  const bl = figureBand(fx, late);
  ok("the chase's last two overs: no required rate, the balls left (SCRBRD-133 §3.3)", labels(bl) === "Target · Run rate · Balls left · Partnership"
     && fig(bl, "left") === "11", bl);
  // ...and won.
  const won = deriveMatch([...chase, ...runs(1, [6, 6, 6, 6])]);
  ok("once play has decided it, no band", figureBand(fx, won).length === 0, won.result);
  ok("...nor for a fixture that is over", figureBand({ ...fx, status: "complete" }, fc, { result: "Hilton College 1XI won by 9 runs" }).length === 0);
  ok("no over limit (a declaration match): no overs left and no required rate",
     labels(figureBand({ ...fx, format: "declaration", overs: null }, deriveMatch(first.map((e) => (e.kind === "innings_start" ? { ...e, overs: null } : e))))) === "Run rate · Partnership · Extras");

  const srv = fc.innings.map((x) => ({ runs: x.runs, wickets: x.wickets, balls: x.balls }));
  ok("the replay agrees with the server's fold: same innings, runs, wickets, balls", replayAgrees(fc.innings, srv));
  ok("...not when a ball differs", !replayAgrees(fc.innings, srv.map((x, k) => (k === 1 ? { ...x, balls: x.balls + 1 } : x))));
  ok("...not when an innings is missing, or the server has none", !replayAgrees(fc.innings, srv.slice(0, 1)) && !replayAgrees(fc.innings, null) && !replayAgrees([], []));
  ok("the stamp: \"Scorebook entry 44 · score checked\" where they agree", logStamp({ head: 44, innings: fc.innings, server: srv })?.text === "Scorebook entry 44 · score checked");
  ok("...the log entry alone where they do not (no claim on half an answer)", logStamp({ head: 44, innings: fc.innings, server: null })?.text === "Scorebook entry 44"
     && logStamp({ head: 44, innings: fc.innings, server: null })?.verified === false);
  ok("...and nothing with no log", logStamp({ head: 0 }) === null && logStamp({}) === null);

  // ── The review's cases (PR #463) ──
  ok("nothing at all before a ball or an extra", figureBand(fx, deriveMatch(start(0, H, K, "1XI"))).length === 0);
  const wideOnly = figureBand(fx, deriveMatch([...start(0, H, K, "1XI"), ball({ innings: 0, type: BALL_TYPE.WIDE, value: 0, clientTs: TS })]));
  ok("...a first-ball wide is on the board: its extra, and no run rate off no ball", labels(wideOnly) === "Partnership · Extras · Overs left" && fig(wideOnly, "extras") === "1", wideOnly);
  const stopped = deriveMatch([...first, playStopped({ innings: 0, reason: "rain", clientTs: TS })]);
  ok("play stopped: the band holds the figures where play stopped", stopped.innings[0].stopped != null
     && statusSentence(fx, stopped).state === "stopped" && labels(figureBand(fx, stopped)) === "Run rate · Partnership · Extras · Overs left", figureBand(fx, stopped));
  const revised = deriveMatch([...chase, revision({ innings: 1, overs: 4, target: 30, reason: "rain", clientTs: TS })]);
  const br = figureBand(fx, revised);
  ok("a target the umpires revised: \"Revised target\", its own figure", br[0]?.label === "Revised target" && fig(br, "target") === "30", br);
  ok("...a target nobody revised stays \"Target\"", bc[0]?.label === "Target");
  // The 12- and 13-ball boundary: 13 left still has a required rate; 12 left is the balls.
  const at = (/** @type {number} */ n) => figureBand(fx, deriveMatch([...chase, ...runs(1, Array(n).fill(0))]));
  ok("13 balls left (5 bowled after 12): the required rate", fig(at(5), "rrr") != null && fig(at(5), "left") == null, at(5));
  ok("12 balls left: no required rate, \"Balls left 12\"", fig(at(6), "rrr") == null && fig(at(6), "left") === "12", at(6));
  ok("no result, or abandoned: no band", figureBand({ ...fx, calledOff: true }, fc).length === 0 && figureBand({ ...fx, status: "abandoned" }, fc).length === 0);
  ok("two innings a side: no band (the lead is the status sentence's)", figureBand(fx, { innings: fc.innings, result: null, conditions: { "format.innings_per_side": 2 } }).length === 0);
  // A super over in play: the match is tied, the super over's block is the Board's.
  const tied = deriveMatch([...full, ...start(1, K, H, "Kearsney College 1XI", { target: 35 }),
    ...runs(1, [6, 6, 6, 6, 6, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])]);
  const so = { ...tied, result: null, innings: [...tied.innings, { ...tied.innings[1], superOver: 1, balls: 2, runs: 3, complete: false, sealed: false }] };
  ok("a super over in play: no band", tied.innings[1].runs === 34 && statusSentence(fx, so).state === "super_over" && figureBand(fx, so).length === 0, statusSentence(fx, so));
  // replayAgrees over super overs: each innings in order, the super overs' included.
  const withSo = [...fc.innings, { runs: 9, wickets: 1, balls: 6, superOver: 1 }, { runs: 8, wickets: 0, balls: 6, superOver: 1 }];
  const srvSo = withSo.map((x) => ({ runs: x.runs, wickets: x.wickets, balls: x.balls, superOver: x.superOver ?? null }));
  ok("the replay agrees with super overs on both sides", replayAgrees(withSo, srvSo));
  ok("...not when the server has not yet got the super over", !replayAgrees(withSo, srvSo.slice(0, 3)));
  // The flicker (review 1): a ball arrives, the log moves, and the server's answer is one log behind.
  const v44 = logStamp({ head: 44, innings: fc.innings, server: srv, at: 44, seenAt: 44 });
  ok("an answer for this very log that agrees: verified", v44?.verified === true && v44.text === "Scorebook entry 44 · score checked");
  const behind = logStamp({ head: 45, innings: fc.innings, server: srv, at: 45, seenAt: 44, last: v44 });
  ok("an answer one log behind keeps the last verified stamp, never drops it", behind === v44, behind);
  ok("...and with no verified stamp before it, the log entry alone: no \"verified\" across two heads, even where the totals agree",
     logStamp({ head: 45, innings: fc.innings, server: srv, at: 45, seenAt: 44 })?.text === "Scorebook entry 45");
  ok("this log's answer arrives and agrees: the new head, verified", logStamp({ head: 45, innings: fc.innings, server: srv, at: 45, seenAt: 45, last: v44 })?.text === "Scorebook entry 45 · score checked");
  ok("...and one that disagrees: the log entry alone, the old stamp not kept", logStamp({ head: 45, innings: fc.innings, server: srv.slice(0, 1), at: 45, seenAt: 45, last: v44 })?.text === "Scorebook entry 45");

  const list = [fx, { ...fx, id: "u16", homeTeam: "U16A", schoolId: "s-hil", awaySchoolId: null },
    { ...fx, id: "u14", status: "upcoming", schoolId: "s-hil" }, { ...fx, id: "other", schoolId: "s-dhs", awaySchoolId: "s-mic" },
    { ...fx, id: "away-home", schoolId: "s-mic", awaySchoolId: "s-kea" }];
  fx.id = "this";
  const games = otherLiveGames(list, fx).map((m) => m.id);
  ok("the games on now: other live fixtures sharing a school with this one, in the read's order", games.join() === "u16,away-home", games);
  ok("...never this fixture, nor one still to start, nor another school's", !games.includes("this") && !games.includes("u14") && !games.includes("other"));
  ok("...and none for a fixture with no school (a demonstration)", otherLiveGames(list, { id: "x" }).length === 0);
  // Two children at two schools (GA-I20): a family's screen keeps to its own child's school.
  ok("a family's screen: its child's school alone, never the other school's games through a shared fixture",
     otherLiveGames(list, fx, { school: "s-hil" }).map((m) => m.id).join() === "u16");
  ok("...his school unknown: nothing", otherLiveGames(list, fx, { school: null }).length === 0);
}


group("The Matches list in sections: Live, Today, Coming up, Results (the list rework, 16 Dec 2026)");
{
  const T0 = "2026-12-16";
  const rows = [
    { id: "r-old", status: "complete", date: "2026-12-01", time: "10:00" },
    { id: "c-far", status: "upcoming", date: "2026-12-30", time: "09:00" },
    { id: "l-2", status: "live", date: T0, time: "13:00" },
    { id: "t-late", status: "upcoming", date: T0, time: "14:30" },
    { id: "r-new", status: "complete", date: "2026-12-15", time: "10:00" },
    { id: "off", status: "complete", calledOff: true, date: "2026-12-14", time: "10:00" },
    { id: "c-near", status: "upcoming", date: "2026-12-18", time: "09:00" },
    { id: "l-1", status: "live", date: T0, time: "09:30" },
    { id: "t-early", status: "upcoming", date: T0, time: "09:00" },
    { id: "p", status: "postponed", date: "2026-12-20", time: null },
    { id: "overdue", status: "upcoming", date: "2026-12-10", time: "09:00" },
    { id: "r-today", status: "complete", date: T0, time: "08:00" },
  ];
  const NOON = Date.parse(`${T0}T12:00:00+02:00`);
  const s = listSections(rows, NOON);
  const ids = (k) => (s.find((x) => x.key === k)?.rows ?? []).map((m) => m.id);
  ok("four sections, in order, each with its words", JSON.stringify(s.map((x) => [x.key, x.label])) === JSON.stringify([["live", "Live"], ["today", "Today"], ["coming", "Coming up"], ["results", "Completed"]]));
  ok("Live: in play, the first to start first", JSON.stringify(ids("live")) === JSON.stringify(["l-1", "l-2"]));
  ok("Today: still to play today, soonest first", JSON.stringify(ids("today")) === JSON.stringify(["t-early", "t-late"]));
  // Kameel, 26 Dec 2026: a fixture whose day has passed is completed, whatever its record says (lib/matchDay.js).
  ok("Coming up: soonest first, a postponed fixture among them, and no day passed",
     JSON.stringify(ids("coming")) === JSON.stringify(["c-near", "p", "c-far"]), ids("coming"));
  ok("...by the SA day, never UTC's: yesterday 23:30 SA is yesterday, today 00:30 SA is today",
     listSections([{ id: "y", status: "upcoming", date: "2026-12-15", time: "23:30" }, { id: "z", status: "upcoming", date: T0, time: "00:30" }], NOON)
       .map((x) => `${x.key}:${x.rows.map((m) => m.id)}`).join(" ") === "today:z results:y");
  ok("...a postponed fixture whose old day has passed waits for its new one, under Coming up",
     listSections([{ id: "pp-old", status: "postponed", date: "2026-12-01" }], NOON)[0]?.key === "coming");
  ok("Completed: the latest first, called off and one whose day has gone by among them, a match finished today too",
     JSON.stringify(ids("results")) === JSON.stringify(["r-today", "r-new", "off", "overdue", "r-old"]), ids("results"));
  ok("every row once", s.reduce((n, x) => n + x.rows.length, 0) === rows.length);
  ok("an empty section is left out", JSON.stringify(listSections(rows.filter((m) => m.status === "complete"), NOON).map((x) => x.key)) === JSON.stringify(["results"]));
  ok("nothing: no section", listSections([], NOON).length === 0);
  ok("no day known: still to play is Coming up, never Today", listSections(rows, null).every((x) => x.key !== "today"));
  const pp = listSections([{ id: "pp-today", status: "postponed", date: T0, time: "10:00" }, { id: "up-today", status: "upcoming", date: T0, time: "11:00" }], NOON);
  ok("a fixture postponed today is Coming up, not Today",
     JSON.stringify(pp.map((x) => [x.key, x.rows.map((m) => m.id)])) === JSON.stringify([["today", ["up-today"]], ["coming", ["pp-today"]]]), pp);
  const nd = listSections([{ id: "no-day", status: "upcoming", date: null, time: null }, { id: "late", status: "upcoming", date: "2027-01-30", time: "09:00" },
    { id: "soon", status: "upcoming", date: "2026-12-20", time: "09:00" }, { id: "no-day-2", status: "postponed", date: null }], NOON);
  ok("a fixture with no day yet goes last in Coming up, in the read's order",
     JSON.stringify(nd[0].rows.map((m) => m.id)) === JSON.stringify(["soon", "late", "no-day", "no-day-2"]), nd[0].rows.map((m) => m.id));
  ok("ties keep the read's order", JSON.stringify(listSections([{ id: "a", status: "complete", date: T0 }, { id: "b", status: "complete", date: T0 }], NOON)[0].rows.map((m) => m.id)) === JSON.stringify(["a", "b"]));
}

group("A match page opened before play, left open through it (the match-day bug of 16 Dec 2026)");
{
  const before = { id: "m1", status: "upcoming" };
  const bowledInn = [{ balls: 1, ballLog: [{ runs: 1 }] }];
  ok("no ball on the log: the page's fixture agrees", playStartedUnder(before, []) === false && playStartedUnder(before, [{ balls: 0, ballLog: [] }]) === false);
  ok("the toss's setup alone (an innings with no ball) is not play", playStartedUnder(before, [{ balls: 0, ballLog: [], openers: ["a", "b"] }]) === false);
  ok("a ball on the log of a fixture held as upcoming: play has started under the page", playStartedUnder(before, bowledInn) === true);
  ok("...a ball counted by the fold alone says so too", playStartedUnder(before, [{ balls: 2 }]) === true);
  ok("...not once the page holds it live, or finished", playStartedUnder({ ...before, status: "live" }, bowledInn) === false
     && playStartedUnder({ ...before, status: "complete" }, bowledInn) === false);
  ok("...and never for a demonstration", playStartedUnder(before, bowledInn, { demo: true }) === false);
  const kept = { may: "away", party: "check", mine: false };
  ok("the check book is asked about before play and during it", checkBookAsked(before, { provisional: false }) && checkBookAsked({ status: "live" }, { provisional: false }));
  ok("...not once the result is the coach's to confirm, nor after", !checkBookAsked({ status: "live" }, { provisional: true }) && !checkBookAsked({ status: "complete" }, { provisional: false }));
  ok("...nor for a demonstration", !checkBookAsked(before, { provisional: false, demo: true }));
  ok("Keep the check book is offered while it is asked and the server says he may", offersCheckBook(true, kept) === true);
  ok("...NOT on an answer read before play, once the result is to confirm", offersCheckBook(checkBookAsked({ status: "live" }, { provisional: true }), kept) === false);
  ok("...never to the pen's own scorer, nor where the server said no", offersCheckBook(true, { may: "home", party: "pen" }) === false
     && offersCheckBook(true, { may: false }) === false && offersCheckBook(true, null) === false);
}

console.log("\nRain, only where the record says rain");
{
  const S = await import("@scrbrd/scoring");
  const opening = [S.inningsStart({ battingTeam: "A", bowlingTeam: "B", squad: [{ id: "a", name: "A" }, { id: "b", name: "B" }], overs: 20 }),
    S.batters({ striker: "a", nonStriker: "b" }), S.bowler({ bowler: "Bowler" }), S.ball({ value: 1 })];
  const inn = (/** @type {any[]} */ more) => S.deriveMatch([...opening, ...more].map((e, i) => ({ ...e, innings: 0, id: `r${i}` }))).innings[0];
  const stop = (/** @type {string} */ reason) => inn([S.playStopped({ reason })]);
  const ended = (/** @type {string} */ reason) => inn([S.playStopped({ reason }), S.inningsEnd({ reason: "abandoned", confirmed: { runs: 1, wickets: 0, balls: 1 } })]);
  ok("stopped for rain: stopped", rainStory(stop("rain"), "in_progress") === "stopped");
  ok("bad light or a wet ground is not rain", rainStory(stop("bad_light"), null) === null && rainStory(stop("wet_ground"), null) === null);
  ok("resumed: nothing", rainStory(inn([S.playStopped({ reason: "rain" }), S.playResumed({})]), "no_result") === null);
  ok("ended at a rain stop with no result, or called off: ended", rainStory(ended("rain"), "no_result") === "ended" && rainStory(ended("rain"), "abandoned") === "ended");
  ok("...but not where the match has a result, nor for another reason", rainStory(ended("rain"), "home_win") === null && rainStory(ended("bad_light"), "no_result") === null);
  ok("a match with no log, or no rain in it, says nothing", rainStory(null, "abandoned") === null && rainStory(inn([]), "no_result") === null);
}

{
  const { readFileSync, readdirSync } = await import("node:fs");
  const root = new URL("../src/", import.meta.url);
  const users = readdirSync(root, { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f) && /rainArt\.jsx|weather\.webp/.test(readFileSync(new URL(f, root), "utf8"))).sort();
  ok("the rain drawing is the signed-in Match Centre's alone: never the pad, the public page or the ground display",
     users.join() === "views/matchcentre/MatchView.jsx,views/matchcentre/rainArt.jsx", users);
}

console.log(`\n${"─".repeat(52)}\nMATCH CENTRE SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
