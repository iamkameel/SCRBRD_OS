/**
 * The family and pupil apps' plain parts (redesign step 4, phase A): the
 * helpers that keep a screen about ONE child (lib/family.js), the words per
 * tenant and sport (G15, lib/words.js), the child switcher, and the Match
 * Centre's family mode (G13). No DOM beyond server rendering, no database:
 * what the reads return is the walks' (tools/smoke-browser-read.mjs, the
 * guardian group; tools/smoke-browser-pupil.mjs) and db/99 §49's.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/family.test.mjs
 */
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inningsStart, batters, bowler, ball, retire, deriveInnings, BALL_TYPE } from "@scrbrd/scoring";
import {
  howOutWord, fixturesOf, isTheirs, opponentOf, chooseChild, noticesFor, linkEndWords, longDate,
  pendingWords, linkWords, doorTo, takeDoor, termsGated, forgetChild, recallChild, rememberChild,
  homeDoorTo, takeHomeDoor, sectionId, jumpToSection,
  hasLeft, atSchool, closedCardWords, noChildAtSchoolWords, shortDate, endOf,
} from "../src/lib/family.js";
import { healthPromptKey } from "../src/lib/childKeys.js";
import { matchLine } from "../src/lib/figureWords.js";
import { TermsGate } from "../src/views/family/terms.jsx";
import { asLink } from "../src/lib/live.js";
import { todoOf, countWords } from "../src/lib/todo.js";
import { tenantWords } from "../src/lib/words.js";
import { AvailabilityBlock, ChildChips, ChildSwitcher, answerIsMine, isHisRow, ownWords, sheetName, stateWords } from "../src/views/family/parts.jsx";
import { basisWords } from "../src/lib/compare.js";
import { ScorecardTab } from "../src/views/matchcentre/scorecard.jsx";
import { AnalyticsTab } from "../src/views/matchcentre/tabs.jsx";
import {
  captaincyOf, currentSchoolSeason, fixtureCaptaincyOf, sheetOf, nextIn, inningsOf, bowlerRows, notYetBowled, bandOfTeam, bandLine, pitchWords,
  bowlingType, matchupTypes, matchupWords, termsOf, overStory, NEVER_ON_THE_TAB,
  planOf, draftPlanOf, planLine, planLabel, planRead, planTitle, planRefusal,
} from "../src/lib/captain.js";
import { PlanBlock } from "../src/views/family/plan.jsx";
import { CaptainCardView } from "../src/views/family/captain.jsx";
import { bowlerCapWords } from "../src/scorer/conditionsLine.jsx";
import { bowlingLimit } from "@scrbrd/scoring";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

// Every fixture here takes an explicit date; the clock is passed in.
const NOW = Date.parse("2026-10-03T06:00:00Z");
const HIL = "hil", WES = "wes";
const ROHAN = { id: "p-rohan", name: "R Pillay", team: "1XI", school: HIL };
const ANIKA = { id: "p-anika", name: "D Mkhize", team: "1XI", school: WES };

group("How he was out: a method, never a name (§3.1)");
for (const [line, want] of [["c Bekker b Naidoo", "caught"], ["c & b Naidoo", "caught and bowled"], ["b Naidoo", "bowled"],
  ["lbw b Naidoo", "lbw"], ["st Whitfield b Naidoo", "stumped"], ["run out (Bekker)", "run out"], ["hit wicket b Naidoo", "hit wicket"],
  ["retired hurt", "retired hurt"], ["retired out", "retired out"], ["timed out", "timed out"],
  // A reason masked for the reader (db/118) is a retirement, never a dismissal.
  ["retired not out", "retired"], ["retired", "retired"], ["", "out"], [null, "out"]]) {
  const got = howOutWord(line);
  ok(`"${line}" → "${want}"`, got === want, got);
}
ok("...and no dismissal line's names survive", !/Bekker|Naidoo|Whitfield/.test(
  ["c Bekker b Naidoo", "st Whitfield b Naidoo", "run out (Bekker)"].map(howOutWord).join(" ")));

group("His line in a match, from the fold: his figures and nobody else's name (in his parent's voice, slice 18)");
const lineFor = (innings, id) => matchLine(innings, id, { voice: "family" });
{
  const squad = [{ id: "p-rohan", name: "R Pillay" }, { id: "p-two", name: "T Bekker" }, { id: "p-three", name: "S Naidoo" }];
  const opp = [{ id: "o-1", name: "Opp Bowler" }];
  const inn = deriveInnings([
    inningsStart({ battingTeam: "1XI", bowlingTeam: "Opp", squad, bowlingSquad: opp, overs: 2 }),
    batters({ striker: "p-rohan", nonStriker: "p-two" }), bowler({ bowler: "o-1" }),
    ball({ value: 4 }), ball({ value: 1 }), ball({ value: 2 }), ball({ value: 0 }), ball({ value: 6 }),
    ball({ type: BALL_TYPE.WICKET, dismissal: "bowled" }),
  ].map((e, i) => ({ ...e, id: `e${i}` })));
  const line = lineFor([inn], "p-two");
  ok("a batter who was out: runs off balls, and how", line === "He made 8 off 4, bowled", line);
  ok("...and it names nobody", !/Pillay|Naidoo|Opp/.test(line ?? ""));
  ok("a player who neither batted nor bowled has no line", lineFor([inn], "p-three") === null);
  ok("no player, no line", lineFor([inn], null) === null);
  const bowled = { batsmen: [], bowlers: [{ id: "p-rohan", name: "R Pillay", runs: 18, balls: 24, wickets: 2 }] };
  ok("a bowler: wickets for runs in overs", lineFor([bowled], "p-rohan") === "He took 2 for 18 in 4 overs", lineFor([bowled], "p-rohan"));
  const notOut = { batsmen: [{ id: "p-rohan", name: "R Pillay", runs: 63, balls: 58, status: "not_out" }], bowlers: [] };
  ok("not out says so", lineFor([notOut], "p-rohan") === "He made 63 off 58, not out", lineFor([notOut], "p-rohan"));
  // Retired hurt, read by a reader the reason is masked for: the fold writes
  // "retired not out", and his line says "retired", never "retired out".
  const masked = deriveInnings([
    inningsStart({ battingTeam: "1XI", bowlingTeam: "Opp", squad, bowlingSquad: opp, overs: 2 }),
    batters({ striker: "p-rohan", nonStriker: "p-two" }), bowler({ bowler: "o-1" }),
    ball({ value: 4 }), retire({ batter: "p-rohan", reason: "not out" }),
  ].map((e, i) => ({ ...e, id: `r${i}` })));
  ok("a masked retirement reads \"retired\"", lineFor([masked], "p-rohan") === "He made 4 off 1, retired", lineFor([masked], "p-rohan"));
  const hurt = deriveInnings([
    inningsStart({ battingTeam: "1XI", bowlingTeam: "Opp", squad, bowlingSquad: opp, overs: 2 }),
    batters({ striker: "p-rohan", nonStriker: "p-two" }), bowler({ bowler: "o-1" }),
    ball({ value: 4 }), retire({ batter: "p-rohan", reason: "hurt" }),
  ].map((e, i) => ({ ...e, id: `h${i}` })));
  ok("...and with the reason, \"retired hurt\"", lineFor([hurt], "p-rohan") === "He made 4 off 1, retired hurt", lineFor([hurt], "p-rohan"));
}

group("His side's fixtures, at either end of a shared one");
{
  const M = [
    { id: "m1", schoolId: HIL, homeTeam: "1XI", status: "upcoming", startsAt: "2026-10-04T07:00:00Z", awayTeam: "Michaelhouse" },
    { id: "m2", schoolId: HIL, homeTeam: "U16B", status: "upcoming", startsAt: "2026-10-03T07:00:00Z", awayTeam: "Kearsney" },
    { id: "m3", schoolId: WES, homeTeam: "1XI", status: "upcoming", startsAt: "2026-10-10T07:00:00Z", awaySchoolId: HIL, awayTeamCode: "1XI",
      homeLabel: "Westville Boys' High 1XI", awayLabel: "Hilton College 1XI", awayTeam: "Hilton" },
    { id: "m4", schoolId: HIL, homeTeam: "1XI", status: "complete", startsAt: "2026-09-24T07:00:00Z", awayTeam: "Westville" },
    { id: "m5", schoolId: HIL, homeTeam: "1XI", status: "complete", startsAt: "2026-09-17T07:00:00Z", awayTeam: "Maritzburg" },
    { id: "m6", schoolId: HIL, homeTeam: "1XI", status: "upcoming", startsAt: "2026-09-01T07:00:00Z", awayTeam: "Stale" },
  ];
  const f = fixturesOf(M, ROHAN, NOW);
  ok("upcoming: his side's, soonest first, at home and away", f.upcoming.map((m) => m.id).join() === "m1,m3", f.upcoming.map((m) => m.id));
  ok("...another side of his school's is not his", !isTheirs(M[1], ROHAN));
  ok("...nor a fixture whose day long passed while still marked upcoming", !f.upcoming.some((m) => m.id === "m6"));
  ok("played: latest first — the passed, unclosed one among them", f.played.map((m) => m.id).join() === "m4,m5,m6", f.played.map((m) => m.id));
  ok("the opponent of an away fixture is the home side, named", opponentOf(M[2], ROHAN) === "Westville Boys' High 1XI", opponentOf(M[2], ROHAN));
  ok("the child the app opens on: the one remembered on this device", chooseChild([ROHAN, ANIKA], M, ANIKA.id, NOW) === ANIKA);
  ok("...else the one with the nearest fixture", chooseChild([ANIKA, ROHAN], M, null, NOW) === ROHAN);
  ok("...a remembered child who is no longer linked is not chosen", chooseChild([ANIKA, ROHAN], M, "gone", NOW) === ROHAN);
  ok("...and no children, no child", chooseChild([], M, null, NOW) === null);
  // db/133: a postponed fixture is still to come whatever day it was set for,
  // listed apart: never the next fixture, never among the played.
  const P = [...M, { id: "m7", schoolId: HIL, homeTeam: "1XI", status: "postponed", startsAt: "2026-09-01T07:00:00Z", awayTeam: "Rained Off" }];
  const g = fixturesOf(P, ROHAN, NOW);
  ok("postponed: listed apart, though its day has passed", g.postponed.map((m) => m.id).join() === "m7", g.postponed.map((m) => m.id));
  ok("...not the next fixture, nor played", g.upcoming[0]?.id === "m1" && !g.played.some((m) => m.id === "m7"));
}

group("A Home's notices: about this child, or about nobody in particular at his place");
{
  const N = [
    { id: 1, title: "About him", subjectPerson: ROHAN.id, school: HIL, team: "1XI" },
    { id: 2, title: "About another boy", subjectPerson: "p-other", school: HIL, team: "1XI" },
    { id: 3, title: "School-wide", subjectPerson: null, school: HIL, team: null },
    { id: 4, title: "Another side", subjectPerson: null, school: HIL, team: "U16B" },
    { id: 5, title: "Another school", subjectPerson: null, school: WES, team: null },
    { id: 6, title: "The league", subjectPerson: null, school: null, team: null },
  ];
  ok("his, his place's and the league's; never another child's, side's or school's",
     noticesFor(N, ROHAN).map((n) => n.id).join() === "1,3,6", noticesFor(N, ROHAN).map((n) => n.id));
}

group("The guardianship line: the link's own end date, never a birthday (G11, §3.3)");
{
  ok("a dated link says the date", linkEndWords({ name: "R Pillay", until: "2029-03-14" }, tenantWords()) ===
    "Your link to R Pillay on SCRBRD ends on 14 Mar 2029.");
  const open = linkEndWords({ name: "R Pillay", until: null }, tenantWords({ kind: "club" }));
  ok("an open link (db/62) says it stays open while the child is at the place, in the tenant's word", /stays open while R Pillay is at the club/.test(open), open);
  ok("dates are written as a person reads them", longDate("2026-09-01") === "1 Sep 2026" && longDate(null) === null);
}

group("Words per tenant and sport (G15)");
{
  const s = tenantWords({ kind: "school" }), c = tenantWords({ kind: "club" }), a = tenantWords({ kind: "academy", sport: "swimming" });
  ok("a school's pupil", s.place === "school" && s.member === "pupil");
  ok("a club's player", c.place === "club" && c.member === "player" && c.Place === "Club");
  ok("an academy's gala, for swimming", a.place === "academy" && a.match === "gala");
  ok("a parent, unless the link says guardian", tenantWords({ relationship: "parent" }).guardian === "parent"
     && tenantWords({ relationship: "guardian" }).guardian === "guardian" && tenantWords({ relationship: "grandparent" }).guardian === "guardian");
  ok("an unknown kind or sport falls back to plain words, not a blank", tenantWords({ kind: "nope", sport: "nope" }).place === "school"
     && tenantWords({ sport: "nope" }).match === "match");
}

group("The child switcher (§3.1): hidden with one child, one lit chip per child with two");
{
  ok("one child: no switcher", renderToStaticMarkup(h(ChildSwitcher, { kids: [ROHAN], chosen: ROHAN, onChoose: () => {} })) === "");
  const two = renderToStaticMarkup(h(ChildSwitcher, { kids: [ROHAN, ANIKA], chosen: ANIKA, onChoose: () => {} }));
  ok("two children: two chips", (two.match(/data-testid="child-chip-/g) ?? []).length === 2);
  ok("...the chosen one pressed, the other not",
     /data-testid="child-chip-p-anika" aria-pressed="true"/.test(two) && /data-testid="child-chip-p-rohan" aria-pressed="false"/.test(two));
  ok("...a group a screen reader names", /role="group" aria-label="Which child"/.test(two));
}

group("The parent's chip per child on Home (Stitch wave 5, XP-4; Q2: the chip jumps to his section)");
{
  ok("one child: no chip row", renderToStaticMarkup(h(ChildChips, { kids: [ROHAN], counts: { [ROHAN.id]: 2 }, onJump: () => {} })) === "");
  ok("no children: no chip row", renderToStaticMarkup(h(ChildChips, { kids: [], onJump: () => {} })) === "");
  const two = renderToStaticMarkup(h(ChildChips, { kids: [ROHAN, ANIKA], counts: { [ROHAN.id]: 2, [ANIKA.id]: 0 }, onJump: () => {} }));
  ok("two children: two chips, one per child", (two.match(/data-testid="child-chip-p-/g) ?? []).length === 2
     && /R Pillay/.test(two) && /D Mkhize/.test(two));
  ok("...a count where something is due, and none where nothing is",
     /data-testid="child-chip-count-p-rohan"[^>]*>2</.test(two) && !/child-chip-count-p-anika/.test(two));
  ok("...the count said in words to a screen reader, after his name", /aria-label="R Pillay, 2 to do"/.test(two) && /aria-label="D Mkhize"/.test(two));
  ok("...nothing lit: a jump, not a switch, so no chip is pressed", !/aria-pressed/.test(two));
  ok("...a group a screen reader names", /role="group" aria-label="Go to a child"/.test(two));
  const reading = renderToStaticMarkup(h(ChildChips, { kids: [ROHAN, ANIKA], counts: { [ROHAN.id]: null }, onJump: () => {} }));
  ok("a count still being read draws no number", !/child-chip-count-/.test(reading));
  const many = renderToStaticMarkup(h(ChildChips, { kids: [ROHAN, ANIKA], counts: { [ROHAN.id]: 140 }, onJump: () => {} }));
  ok("a huge count stays one short mark", /child-chip-count-p-rohan"[^>]*>99\+</.test(many));

  ok("his section's id is his own", sectionId("p-rohan") === "family-section-p-rohan" && sectionId("p-anika") !== sectionId("p-rohan"));
  const calls = [];
  const el = { scrollIntoView: (o) => calls.push(["scroll", o]), focus: (o) => calls.push(["focus", o]) };
  ok("the jump scrolls his section to the top, smoothly, then moves focus without a second scroll",
     jumpToSection(el, false) && calls[0][0] === "scroll" && calls[0][1].behavior === "smooth" && calls[0][1].block === "start"
     && calls[1][0] === "focus" && calls[1][1].preventScroll === true);
  calls.length = 0;
  ok("...with reduced motion asked for, no smooth scroll", jumpToSection(el, true) && calls[0][1].behavior === "auto");
  ok("...and no section, no jump", jumpToSection(null, false) === false);

  homeDoorTo("p-anika");
  ok("Family's door to Home names his section, once", takeHomeDoor() === "p-anika" && takeHomeDoor() === null);
  homeDoorTo("p-anika");
  forgetChild("p-anika", null);
  ok("...and a child whose section closes takes his door with him", takeHomeDoor() === null);
}

group("A state is a word, never a colour alone (§3.7)");
for (const s of ["available", "doubtful", "unavailable", "needs_reconfirming", null]) {
  ok(`${s ?? "no answer"} reads as words`, typeof stateWords(s).word === "string" && stateWords(s).word.length > 3);
}

group("The Match Centre in family mode (G13): his rows lit, a wheel offered for him only");
{
  const squad = [{ id: "p-rohan", name: "R Pillay" }, { id: "p-two", name: "T Bekker" }, { id: "p-three", name: "S Naidoo" }];
  const inn = deriveInnings([
    inningsStart({ battingTeam: "1XI", bowlingTeam: "Opp", squad, bowlingSquad: [{ id: "o-1", name: "Opp Bowler" }], overs: 2 }),
    batters({ striker: "p-rohan", nonStriker: "p-two" }), bowler({ bowler: "o-1" }),
    ball({ value: 4 }), ball({ value: 1 }), ball({ value: 2 }), ball({ value: 1 }),
  ].map((e, i) => ({ ...e, id: `e${i}` })));
  const match = { id: "m", homeTeam: "1XI", awayTeam: "Opp" };
  const base = { match, innings: [inn], inningsSel: 0, setInningsSel: () => {}, commentary: [], events: [], overs: 2 };
  const plain = renderToStaticMarkup(h(ScorecardTab, base));
  ok("without family mode no row is lit", !/data-focus="true"/.test(plain) && !/mc-focus-tag/.test(plain));
  const fam = renderToStaticMarkup(h(ScorecardTab, { ...base, focus: new Set(["p-rohan"]), focusLabel: "Your child" }));
  ok("in family mode exactly his batting row is lit", (fam.match(/data-testid="mc-bat-row"[^>]*data-focus="true"/g) ?? []).length === 1);
  ok("...with a word beside his name, not a colour alone", /mc-focus-tag[^>]*>Your child</.test(fam));
  const aPlain = renderToStaticMarkup(h(AnalyticsTab, base));
  const aFam = renderToStaticMarkup(h(AnalyticsTab, { ...base, focus: new Set(["p-rohan"]) }));
  const chips = (html) => [...html.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]+)</g)].map((m) => m[1]);
  ok("Analytics offers every batter's wheel to a staff reader", ["R Pillay", "T Bekker"].every((n) => chips(aPlain).includes(n)), chips(aPlain));
  ok("...and to a family only the whole innings and his own", chips(aFam).includes("R Pillay") && !chips(aFam).includes("T Bekker")
     && chips(aFam).includes("Whole innings"), chips(aFam));
}

// ── SCRBRD-138 phase A: the captain's view ──────────────
// Names are the seed's illustrative ones; no date is pinned to a clock.

group("The captain's gate (§1.2): five tests, and each refuses on its own");
{
  const ME = { id: "p-rohan", school: HIL, team: "1XI" };
  const H = { playerId: "p-rohan", school: HIL, team: "1XI", kind: "captain", season: "2026", withdrawnAt: null };
  ok("his live captain honour, this season, this side, this school: the view", captaincyOf([H], ME, "2026")?.label === "Captain");
  ok("a vice-captain has the same view, labelled for what he is (D1)", captaincyOf([{ ...H, kind: "vice_captain" }], ME, "2026")?.label === "Vice-captain");
  ok("holding both, the captain's label wins, whichever order the read gives them", captaincyOf([{ ...H, kind: "vice_captain" }, H], ME, "2026")?.label === "Captain" && captaincyOf([H, { ...H, kind: "vice_captain" }], ME, "2026")?.label === "Captain");
  ok("the kind alone: colours are not a captaincy", captaincyOf([{ ...H, kind: "colours" }], ME, "2026") === null);
  ok("...nor half colours, honours, player of the season or an award",
     ["half_colours", "honours", "player_of_season", "award"].every((k) => captaincyOf([{ ...H, kind: k }], ME, "2026") === null));
  ok("live alone: a withdrawn honour is not a captaincy", captaincyOf([{ ...H, withdrawnAt: "2026-09-30T08:00:00Z" }], ME, "2026") === null);
  ok("this season alone: last season's captaincy is last season's", captaincyOf([{ ...H, season: "2025" }], ME, "2026") === null);
  ok("this side alone: an honour does not move sides when he does", captaincyOf([{ ...H, team: "2XI" }], ME, "2026") === null);
  ok("...whichever way the sides differ: he moved down", captaincyOf([H], { ...ME, team: "2XI" }, "2026") === null);
  ok("his school alone", captaincyOf([{ ...H, school: WES }], ME, "2026") === null);
  ok("it must be HIS honour: a team-mate's is not his", captaincyOf([{ ...H, playerId: "p-other" }], ME, "2026") === null);
  ok("a team-mate with no honour at all has no view", captaincyOf([], ME, "2026") === null && captaincyOf(null, ME, "2026") === null);
  ok("no season to ask about, no view (fails closed)", captaincyOf([H], ME, null) === null && captaincyOf([H], ME, undefined) === null);
  ok("no player, no view", captaincyOf([H], null, "2026") === null && captaincyOf([H], { ...ME, team: null }, "2026") === null);
  ok("the season is the school's current one, from the calendar's own flag",
     currentSchoolSeason([{ level: "club", label: "2025/26", current: true }, { level: "school", label: "2025", current: false },
       { level: "school", label: "2026", current: true }]) === "2026" && currentSchoolSeason([]) === null);
}

group("The captain of THIS match (db/194; SEASON_ROLLOVER §6.3): the server's answer, for his own end only");
{
  ok("the server names him captain of his end: the view, labelled Captain", fixtureCaptaincyOf({ side: "home", kind: "captain" }, "home")?.label === "Captain");
  ok("...the vice-captain leading the side that day: labelled for what he is", fixtureCaptaincyOf({ side: "away", kind: "vice_captain" }, "away")?.label === "Vice-captain");
  ok("no answer (not him, a parent, a team-mate): no view", fixtureCaptaincyOf(null, "home") === null && fixtureCaptaincyOf(undefined, "home") === null);
  ok("an answer for the other end of the match is not his: no view", fixtureCaptaincyOf({ side: "away", kind: "captain" }, "home") === null);
  ok("no end of his in the match: no view (fails closed)", fixtureCaptaincyOf({ side: "home", kind: "captain" }, null) === null);
  ok("a kind that does not lead a side is no view", ["colours", "player_of_match", "", "__proto__"].every((k) => fixtureCaptaincyOf({ side: "home", kind: k }, "home") === null)
     && fixtureCaptaincyOf({ side: "home" }, "home") === null);
}

group("Next in: the sheet's order minus those who have batted (C3)");
{
  const rows = [
    { playerId: "p6", side: "home", battingNo: 6, twelfth: false, name: "J Smith" },
    { playerId: "p2", side: "home", battingNo: 2, twelfth: false, name: "R Pillay" },
    { playerId: "p1", side: "home", battingNo: 1, twelfth: false, name: "D Erasmus" },
    { playerId: "p12", side: "home", battingNo: null, twelfth: true, name: "T Cele" },
    { playerId: "p7", side: "home", battingNo: null, twelfth: false, name: "K Naidoo" },
    { playerId: "p3", side: "home", battingNo: 3, twelfth: false, name: "M Khan" },
    { playerId: "x1", side: "away", battingNo: 1, twelfth: false, name: "Other Side" },
  ];
  const sheet = sheetOf(rows, "home");
  ok("the sheet: his end only, in batting order, the unnumbered then the twelfth last", sheet.map((r) => r.playerId).join() === "p1,p2,p3,p6,p7,p12", sheet.map((r) => r.playerId));
  const out = nextIn(sheet, [{ id: "p1" }, { id: "p2" }]);
  ok("next in is the sheet minus the batted, in the sheet's order", out.map((r) => r.playerId).join() === "p3,p6,p7", out.map((r) => r.playerId));
  ok("...the twelfth man does not bat", !out.some((r) => r.twelfth));
  ok("...nobody has batted: the whole order", nextIn(sheet, []).map((r) => r.playerId).join() === "p1,p2,p3,p6,p7");
  ok("...everybody has: nobody", nextIn(sheet, sheet.map((r) => ({ id: r.playerId }))).length === 0);
  ok("...and the batted list is the fold's: a name not on the sheet changes nothing", nextIn(sheet, [{ id: "zz" }]).length === 5);
  ok("not yet bowled is the sheet minus the bowlers", notYetBowled(sheet, [{ id: "p3" }]).map((r) => r.playerId).join() === "p1,p2,p6,p7");
}

group("Overs left, in the cap's own words (D4): the pad's sentence, or no line");
{
  const doc = { "bowling.max_overs_per_bowler_innings": 4 };
  const info = { conditions: doc, sources: { "bowling.max_overs_per_bowler_innings": { from: "set", status: "confirmed" } } };
  const inn = { bowlers: [
    { id: "b1", name: "K Naidoo", balls: 24, runs: 18, wickets: 2, maidens: 0 },
    { id: "b2", name: "J Smith", balls: 18, runs: 21, wickets: 0, maidens: 0 },
    { id: "b3", name: "T Cele", balls: 12, runs: 12, wickets: 1, maidens: 1 },
    { id: "b4", name: "M Khan", balls: 30, runs: 19, wickets: 0, maidens: 0 },
    { id: "b5", name: "Not Bowled", balls: 0, runs: 0, wickets: 0, maidens: 0 },
  ] };
  const rows = bowlerRows(inn, (balls) => bowlerCapWords(info, balls), true);
  const say = Object.fromEntries(rows.map((r) => [r.id, r.words]));
  ok("at the cap: 'Has bowled his 4 overs'", say.b1 === "Has bowled his 4 overs", say.b1);
  ok("one over short: 'Has 1 over left (4 an innings)'", say.b2 === "Has 1 over left (4 an innings)", say.b2);
  ok("nothing worth saying earlier in his spell: no line", say.b3 === null);
  ok("past the cap: recorded, and said", say.b4 === "5 overs; the conditions allow 4", say.b4);
  ok("...each is the pad's own sentence for the same balls, word for word",
     rows.every((r) => r.words === bowlerCapWords(info, inn.bowlers.find((b) => b.id === r.id).balls)));
  ok("a bowler who has not bowled is not listed", !rows.some((r) => r.id === "b5") && rows.length === 4);
  ok("his figures are overs-maidens-runs-wickets", rows[0].figures === "4-0-18-2" && rows[2].figures === "2-1-12-1", rows.map((r) => r.figures));
  const none = bowlerRows(inn, (balls) => bowlerCapWords({ conditions: {}, sources: null }, balls), true);
  ok("a document with no cap: no line for any bowler", none.every((r) => r.words === null) && none.length === 4);
  ok("no document at all: no line either", bowlerRows(inn, (balls) => bowlerCapWords(null, balls), true).every((r) => r.words === null));
  ok("an innings no longer in play says nothing about overs left", bowlerRows(inn, (balls) => bowlerCapWords(info, balls), false).every((r) => r.words === null));
  const unconf = bowlerRows(inn, (balls) => bowlerCapWords({ conditions: doc, sources: null }, balls), true);
  ok("an unconfirmed figure carries the pad's own tail", unconf[0].words === "Has bowled his 4 overs (platform default, unconfirmed)", unconf[0].words);
  const every = rows.map((r) => `${r.name} ${r.figures} ${r.words ?? ""}`).join(" ");
  ok("...and nothing in them is a reason or a per-boy limit", !NEVER_ON_THE_TAB.test(every) && !/spell/i.test(every), every);
}

group("The band's one line for the side (D4), and the groundsman's words");
{
  ok("U15A is the U15 band; the open sides are open; a code nobody can read has none",
     bandOfTeam("U15A") === "U15" && bandOfTeam("U16B") === "U16" && bandOfTeam("1XI") === "open" && bandOfTeam("2nd XI") === "open"
     && bandOfTeam("U12A") === null && bandOfTeam("Colts") === null && bandOfTeam(null) === null);
  const doc = { "bowling.limit": { U15: { spell: 6, day: 12 } } };
  ok("the competition's document first: 'U15 rule: 6-over spells, 12 a day, for every bowler'",
     bandLine(bowlingLimit(doc, "U15"), { maxSpell: 5, maxDay: 10 }, "U15") === "U15 rule: 6-over spells, 12 a day, for every bowler");
  ok("else the platform's directive for the band", bandLine(null, { maxSpell: 5, maxDay: 10 }, "U15") === "U15 rule: 5-over spells, 10 a day, for every bowler");
  ok("neither names a figure: no line", bandLine(null, { maxSpell: null, maxDay: null }, "open") === null && bandLine(null, null, "U15") === null && bandLine(null, { maxSpell: 5, maxDay: 10 }, null) === null);
  ok("the line is for every bowler: it names no boy and no source", !/[A-Z] [A-Z][a-z]+|physio|guideline/.test(bandLine(null, { maxSpell: 5, maxDay: 10 }, "U15")));
  ok("the pitch, in a line a captain reads on the bus",
     pitchWords({ surface: "firm", grass: "covered", bounce: "even", pace: "quick", favours: "seam", notes: null }) === "firm, good grass cover, even bounce, quick pace, favours seam");
  ok("...nothing reported, nothing said", pitchWords(null) === null && pitchWords({ surface: null, grass: null, bounce: null, pace: null, favours: null }) === null);
}

group("Matchups: bowling types only, and no row the read cannot fill (D8)");
{
  ok("pace and spin from the style a record carries", bowlingType("Right-arm fast-medium") === "pace" && bowlingType("Left-arm orthodox") === "spin"
     && bowlingType("Leg-break googly") === "spin" && bowlingType("S") === "spin" && bowlingType("F") === "pace");
  ok("a style that says nothing names no type, and its row is dropped", bowlingType(null) === null && bowlingType("") === null && bowlingType("Underarm") === null);
  const rows = [
    { bowlingStyle: "Right-arm fast", balls: 12, runs: 15, dismissals: 1 },
    { bowlingStyle: "Right-arm medium", balls: 6, runs: 9, dismissals: 0 },
    { bowlingStyle: "Off-break", balls: 10, runs: 7, dismissals: 2 },
    { bowlingStyle: null, balls: 30, runs: 40, dismissals: 3 },
    { bowlingStyle: "Left-arm orthodox", balls: 0, runs: 0, dismissals: 0 },
  ];
  const t = matchupTypes(rows);
  ok("folded by type: pace 18 balls, spin 10; the unnamed and the empty are not offered",
     t.length === 2 && t[0].type === "pace" && t[0].balls === 18 && t[0].runs === 24 && t[0].out === 1 && t[1].type === "spin" && t[1].balls === 10 && t[1].out === 2, JSON.stringify(t));
  ok("...in words, naming no bowler", matchupWords(t[0]) === "24 off 18 balls, out once" && matchupWords(t[1]) === "7 off 10 balls, out 2 times" && matchupWords({ balls: 1, runs: 0, out: 0 }) === "0 off 1 ball, not out");
  ok("a batter nobody has bowled to has nothing to offer", matchupTypes([]).length === 0 && matchupTypes(undefined).length === 0);
}

group("What the tab never says (§4), and the terms the fold hands over");
{
  for (const w of ["Has 1 over left (4 an innings)", "Has bowled his 4 overs", "5 overs; the conditions allow 4", "K Naidoo 4-0-18-2", "Next in", "D Erasmus 23 off 18, 3 fours; caught"]) {
    ok(`allowed: "${w}"`, !NEVER_ON_THE_TAB.test(w), w);
  }
  for (const w of ["Physio restricted", "shoulder injury", "not fit", "guideline set by the physio", "Unavailable, family", "doubtful", "no reason given", "threat level high", "win probability 62%", "workload 8.0", "rehab", "Back Sat 10 Oct, return date"]) {
    ok(`refused: "${w}"`, NEVER_ON_THE_TAB.test(w), w);
  }
  ok("the terms are the document's play part, its sources and its title; none, none", termsOf({ conditions: { "format.free_hit": true }, conditionsTitle: "U15 League", conditionsVersion: 2 })?.title === "U15 League"
     && termsOf({ conditions: null }) === null && termsOf(null) === null && termsOf({}) === null);
  const items = [
    { innings: 0, over: 0, kind: "over_end", key: "a", text: "End of over 1: 6 runs", ball: 6 },
    { innings: 0, over: 1, kind: "over_end", key: "b", text: "End of over 2: 9 runs", ball: 6 },
    { innings: 0, over: 2, kind: "ball", key: "c", text: "no summary yet", ball: 2 },
    { innings: 1, over: 0, kind: "over_end", key: "d", text: "End of over 1 (chase)", ball: 6 },
  ];
  ok("the over story: finished overs of one innings, newest first, the over in play left out",
     overStory(items, 0).map((o) => o.over).join() === "2,1" && overStory(items, 1).map((o) => o.over).join() === "1");
  ok("...the last N", overStory(items, 0, 1).map((o) => o.over).join() === "2");
}

group("Which innings are his side's: by the side the innings names, else by his own players");
{
  const me = { id: "p-rohan", school: HIL, team: "1XI" };
  const match = { id: "m", schoolId: HIL, homeTeam: "1XI", awayTeam: "Westville", awaySchoolId: WES, awayTeamCode: "1XI", homeLabel: "Hilton College 1XI", awayLabel: "Westville 1XI" };
  const ours = new Set(["p-rohan", "p-two"]);
  const mk = (battingTeam, batIds, bowlIds) => ({ battingTeam, batsmen: batIds.map((id) => ({ id })), bowlers: bowlIds.map((id) => ({ id })) });
  const byName = inningsOf(match, me, [mk("1XI", [], []), mk("Westville 1XI", [], [])], ours);
  ok("by name: the home side batting is his, the other's is his bowling", byName.map((x) => x.side).join() === "batting,bowling");
  const byIds = inningsOf(match, me, [mk("Hilton 1XI", ["p-two"], ["o-1"]), mk("Somebody", ["o-1"], ["p-rohan"])], ours);
  ok("by ids when the name says nothing", byIds.map((x) => x.side).join() === "batting,bowling");
  const none = inningsOf(match, me, [mk("Somebody", ["o-1"], ["o-2"])], ours);
  ok("an innings neither says is neither: nothing 'ours' is drawn from it", none[0].side === null);
  const away = inningsOf({ ...match, schoolId: WES, homeTeam: "1XI", awaySchoolId: HIL, awayTeamCode: "1XI", homeLabel: "Westville 1XI", awayLabel: "Hilton College 1XI" },
    me, [mk("Westville 1XI", [], []), mk("Hilton College 1XI", [], [])], ours);
  ok("at the away end the sides turn over", away.map((x) => x.side).join() === "bowling,batting");
  ok("a super over is no part of it", inningsOf(match, me, [{ ...mk("1XI", [], []), superOver: 1 }], ours)[0].side === null);
}


group("GA-I20 A2: her links that are not live, in §4.3's words, naming no child (D9, §3.3, §3.4)");
{
  const NOW_L = Date.parse("2026-10-08T10:00:00Z");
  const raw = (o = {}) => ({ id: "l-1", school_id: "s1", school_name: "Hilton College", relationship: "parent",
    verification_state: "revoked", consent_state: "granted", status: "ended", player_id: null, full_name: null,
    valid_from: "2026-01-10", valid_until: "2026-10-03", verified_at: "2026-01-10T08:00:00Z", asked_on: "2026-01-09",
    ended_on: "2026-10-03", current: true, ...o });
  const L = (o) => asLink(raw(o));
  ok("the adapter keeps the school, the state and the days, and no child where the read gave none",
     L().schoolName === "Hilton College" && L().status === "ended" && L().endedOn === "2026-10-03" && L().askedOn === "2026-01-09"
     && L().childId === null && L().childName === null && L().current === true);
  ok("...and `current` is only ever a true the read said", asLink(raw({ current: null })).current === false);
  const said = (o) => linkWords([L(o)], NOW_L);
  ok("revoked: the design's sentence, the school and the day",
     said()[0]?.kind === "ended" && said()[0]?.words === "Your link to a child at Hilton College ended on 3 Oct 2026. The school office can say why; the platform does not.",
     said()[0]?.words);
  ok("ran out (verified, end date past): the same sentence",
     said({ verification_state: "verified", ended_on: "2026-09-30" })[0]?.words.startsWith("Your link to a child at Hilton College ended on 30 Sep 2026."));
  ok("rejected: the office did not verify her request, on the day she asked",
     said({ verification_state: "rejected", status: "rejected", ended_on: null, asked_on: "2026-09-12" })[0]?.words
       === "The school office did not verify your request of 12 Sep 2026. Ask them.");
  const pend = said({ verification_state: "pending", status: "pending", ended_on: null, asked_on: "2026-10-04" })[0];
  ok("pending without a request: the pending sentence, never approved",
     pend?.kind === "pending" && pend.words === "Your request to be linked to a child at Hilton College is with the office · asked 4 days ago. "
       + "This does not mean it was approved. When the office verifies the link, your child appears here.", pend?.words);
  ok("a live link, one not yet begun, and one replaced by another of hers are not said",
     linkWords([L({ status: "live", player_id: "p1", full_name: "R Pillay" }), L({ status: "starts" }), L({ current: false })], NOW_L).length === 0);
  ok("a read that has not answered says nothing", linkWords(null, NOW_L).length === 0 && linkWords(undefined, NOW_L).length === 0);
  ok("no sentence names a child or carries a reason, even where a row wrongly held one",
     linkWords([L({ full_name: "R Pillay", verified_note: "custody order" })], NOW_L).every((x) => !/Pillay|custody|player/i.test(x.words)));
  ok("no school name in the row: 'the school', not a blank", said({ school_name: null })[0]?.words.startsWith("Your link to a child at the school ended"));
}

group("GA-I20 A1: a pending link is said as pending, never as approved, and names no child (§3.3)");
{
  const NOW_P = Date.parse("2026-10-08T10:00:00Z");
  const req = (o = {}) => ({ id: "rq-1", mine: true, state: "pending", role: "guardian", schoolName: "Hilton College", requestedAt: "2026-10-04T08:00:00Z",
    note: "For my son in the U15A", name: "N Mother", playerId: null, ...o });
  const p = pendingWords([req()], NOW_P);
  ok("her own pending request: one sentence, the school's name and how long ago",
     p.length === 1 && p[0].words === "Your request to be linked to a child at Hilton College is with the office · asked 4 days ago. "
       + "This does not mean it was approved. When the office verifies the link, your child appears here.", p[0]?.words);
  ok("...her own note beside it, as she wrote it", p[0].note === "For my son in the U15A");
  ok("asked today, and asked one day ago", pendingWords([req({ requestedAt: "2026-10-08T07:00:00Z" })], NOW_P)[0].words.includes("· asked today.")
     && pendingWords([req({ requestedAt: "2026-10-07T08:00:00Z" })], NOW_P)[0].words.includes("· asked 1 day ago."));
  ok("the sentence names no child and no person, even where the row carries a player or her own name",
     !/N Mother|Pillay|player/i.test(pendingWords([req({ playerId: "aaaaaaaa-0000-0000-0000-000000000005" })], NOW_P)[0].words));
  ok("a request decided, withdrawn or rejected is not pending: nothing said here (the revoked and rejected words are A2's)",
     ["granted", "declined", "withdrawn", "rejected"].every((st) => pendingWords([req({ state: st })], NOW_P).length === 0));
  ok("a request that is not hers (the office's read lists others'), or not for a guardian's link, is not said",
     pendingWords([req({ mine: false }), req({ role: "coach" })], NOW_P).length === 0);
  ok("a read that has not answered says nothing", pendingWords(null, NOW_P).length === 0 && pendingWords(undefined, NOW_P).length === 0);
  ok("the words pass the never-words of the tab (no reason, no 'why')", p.every((x) => !NEVER_ON_THE_TAB.test(x.words)), p.map((x) => x.words));
}

group("GA-I20 A1: a door from the list opens one panel on his card, once, and only his");
{
  doorTo("p-rohan", "ring");
  ok("another child's card takes nothing", takeDoor("p-anika") === null);
  ok("his card takes the panel the door asked for", takeDoor("p-rohan") === "ring");
  ok("...once: a second look takes nothing", takeDoor("p-rohan") === null);
}

group("GA-I20 A1: each child's count on Family is his own; nothing sums them (D1, D10)");
{
  const at = (iso, o) => ({ id: iso, schoolId: HIL, homeTeam: "1XI", awayTeamCode: null, awaySchoolId: null, homeLabel: "Hilton College 1st XI",
    awayLabel: "Kearsney College 1st XI", status: "upcoming", startsAt: `${iso}.000Z`, date: iso.slice(0, 10), time: iso.slice(11, 16), ...o });
  const hil = at("2026-10-07T07:00:00", { id: "hil" }), wes = at("2026-10-07T08:00:00", { id: "wes", schoolId: WES });
  const answers = { hil: [{ playerId: ROHAN.id, status: null }], wes: [{ playerId: ANIKA.id, status: null }] };
  const reads = { matches: [hil, wes], answers, now: NOW, contacts: [{ playerId: ROHAN.id, active: 0 }, { playerId: ANIKA.id, active: 2 }] };
  const a = todoOf({ ...reads, child: ROHAN }), b = todoOf({ ...reads, child: ANIKA });
  ok("R Pillay '2 to do' (his answer and his missing number); D Mkhize '1 to do' (his answer)", countWords(a) === "2 to do" && countWords(b) === "1 to do", [countWords(a), countWords(b)]);
  ok("...and the words of each count are his own: no '3 to do' anywhere", ![countWords(a), countWords(b)].includes("3 to do"));
}

group("The terms gate: a child's section is closed while the terms are not agreed on her own link (GA-I20 D7)");
{
  ok("never agreed: closed", termsGated({ ...ROHAN, consent: "pending" }) === true);
  ok("agreed: open", termsGated({ ...ROHAN, consent: "granted", consentVersion: "popia-2026-01" }) === false);
  ok("agreed under an older version: open (she keeps reading, Q2)", termsGated({ ...ROHAN, consent: "granted", consentVersion: "popia-2025-09" }) === false);
  ok("withdrawn: open (she keeps sight of his record, Q1)", termsGated({ ...ROHAN, consent: "withdrawn" }) === false);
  ok("an answer the link cannot hold, or none: closed", termsGated({ ...ROHAN, consent: "maybe" }) && termsGated({ ...ROHAN, consent: undefined }) && termsGated({ ...ROHAN, consent: null }));
  ok("no child: nothing to close", termsGated(null) === false && termsGated(undefined) === false);
  // One child's state is his own: a sibling's agreement opens nothing of his.
  const kids = [{ ...ROHAN, consent: "granted" }, { ...ANIKA, consent: "pending" }];
  ok("two children, one agreed: only the other is closed", kids.filter(termsGated).map((c) => c.id).join() === ANIKA.id);

  // What the device keeps of a closed child is dropped; another child's is left alone.
  const mem = new Map();
  const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  mem.set("scrbrd.family.child", ANIKA.id); mem.set(healthPromptKey(ANIKA.id), "1"); mem.set(healthPromptKey(ROHAN.id), "1");
  doorTo(ANIKA.id, "consents");
  forgetChild(ANIKA.id, store);
  ok("forgetting him drops the child chosen on Home, his 'Not now' and the door to his card", !mem.has("scrbrd.family.child") && !mem.has(healthPromptKey(ANIKA.id)) && takeDoor(ANIKA.id) === null);
  ok("...and leaves his brother's", mem.get(healthPromptKey(ROHAN.id)) === "1");
  mem.set("scrbrd.family.child", ROHAN.id);
  forgetChild(ANIKA.id, store);
  ok("...and a brother chosen on Home stays chosen", mem.get("scrbrd.family.child") === ROHAN.id);
  doorTo(ROHAN.id, "ring"); forgetChild(ANIKA.id, store);
  ok("...and a door to the brother's card stays open", takeDoor(ROHAN.id) === "ring");
  const thrower = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
  let threw = false; try { forgetChild(ANIKA.id, thrower); forgetChild(ANIKA.id, null); } catch { threw = true; }
  ok("...storage refused or absent: nothing thrown", !threw);
  ok("recallChild and rememberChild are untouched by it (no storage here: null, quietly)", recallChild() === null && rememberChild("x") === undefined);

  // The card, drawn: whose terms, which school, what opens, one button; nothing else of his.
  const gated = { ...ANIKA, knownAs: "Anika", schoolName: "Westville Boys' High", team: "U15A", consent: "pending",
                  relationship: "parent", verification: "verified", from: "2026-01-12" };
  const html = renderToStaticMarkup(h(TermsGate, { child: gated, w: tenantWords({ kind: "school" }) }));
  const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ").trim();
  ok("the card says whose terms, at which school, and what opens", text === "Anika · Westville Boys' High Read and agree to the school's terms for Anika. Anika's fixtures, answers and record open here when you agree. Read the terms", text);
  ok("...and nothing else of his: no team, no date, no other name, and the text itself waits for the tap", !/U15A|2026|Mkhize|Pillay|Rohan/.test(html) && !/family-terms-text/.test(html), html);
  ok("...one button, 'Read the terms', at the 44px floor", (html.match(/<button/g) ?? []).length === 1 && /min-height:44px/.test(html) && /data-testid="family-gate-read"/.test(html));
  ok("...the card is his by id, for the walks", html.includes(`data-testid="family-gate-${ANIKA.id}"`));
  const club = renderToStaticMarkup(h(TermsGate, { child: { ...gated, schoolName: "Durban Cricket Academy" }, w: tenantWords({ kind: "academy" }) }));
  ok("...in the place's own word", /the academy&#x27;s terms for Anika|the academy's terms for Anika/.test(club), club);
}

group("SCRBRD-138 phase B: the coach's plan is the live one for the fixture and the side, and nothing else");
{
  const row = (o = {}) => ({ id: "n1", kind: "plan", fixtureId: "m-sat", schoolId: HIL, teamCode: "1XI", title: "The plan: v Kearsney, Sat 3 Oct",
    body: "Bat first if we win it.", authorName: "Mr Dlamini", publishedAt: "2026-10-01T18:10:00Z", mine: false, draft: false, noticeId: "nt1", ...o });
  const side = { school: HIL, team: "1XI" };
  const rows = [row(), row({ id: "n0", kind: "post", fixtureId: null, title: "Training moved" }), row({ id: "n2", fixtureId: "m-other", body: "Another fixture." })];
  ok("the live plan for the fixture", planOf(rows, "m-sat", side)?.id === "n1" && planOf(rows, "m-sat")?.body === "Bat first if we win it.");
  ok("...nothing for another fixture, and nothing for none", planOf(rows, "m-none", side) === null && planOf(rows, null, side) === null && planOf(rows, undefined) === null);
  ok("...an ordinary post is never a plan, even with the fixture's id on it", planOf([row({ kind: "post" })], "m-sat", side) === null);
  ok("...a withdrawn plan (his draft again: no publishedAt) is not live, and a draft is no plan", planOf([row({ publishedAt: null, draft: true, mine: true })], "m-sat", side) === null);
  ok("...the other side's plan for the same fixture is not this side's", planOf([row({ teamCode: "2XI" })], "m-sat", side) === null
     && planOf([row({ schoolId: WES })], "m-sat", side) === null && planOf([row({ teamCode: "2XI" })], "m-sat", { school: HIL, team: "2XI" })?.id === "n1");
  ok("...of two sent, the newest", planOf([row({ id: "old", publishedAt: "2026-10-01T10:00:00Z" }), row({ id: "new", publishedAt: "2026-10-02T10:00:00Z" })], "m-sat")?.id === "new");
  ok("no rows, no plan", planOf([], "m-sat", side) === null && planOf(null, "m-sat", side) === null);
  const mine = draftPlanOf([row({ id: "d1", publishedAt: null, mine: true })], "m-sat", side);
  ok("his own unsent plan is his draft; a live plan and somebody else's are not", mine?.id === "d1" && draftPlanOf([row()], "m-sat", side) === null
     && draftPlanOf([row({ publishedAt: null, mine: false })], "m-sat", side) === null);
  ok("the byline: the author and the day, SA time", planLine(planOf(rows, "m-sat")) === "Plan from Mr Dlamini · Thu" && planLabel(planOf(rows, "m-sat")) === "The plan · Mr Dlamini · Thu 20:10", planLabel(planOf(rows, "m-sat")));
  const nameless = planOf([row({ authorName: null })], "m-sat");
  ok("a plan with no name (the author's account gone) says nothing about who, and never 'the office'",
     planLine(nameless) === "Plan for the side · Thu" && planLabel(nameless) === "The plan · Thu 20:10" && !/office/i.test(planLine(nameless) + planLabel(nameless)));
  ok("the fixture's plan is read narrowed to that fixture, so the newest 100 posts cannot hide it; no fixture, no narrowing",
     JSON.stringify(planRead("m-sat")) === '{"fixtureId":"m-sat"}' && planRead(null) === null && planRead(undefined) === null && planRead("") === null);
  ok("...the title the screen makes is the fixture, never the coach's", planTitle("Kearsney", Date.parse("2026-10-03T07:00:00Z")) === "The plan: v Kearsney, Sat 3 Oct"
     && planTitle("", null) === "The plan: v the opposition");
}

group("SCRBRD-138 phase B: a refusal is said in words, with the refused words, and nothing is lost");
{
  const r = planRefusal({ code: "refused_words", data: { words: [{ word: "physio", cls: "health" }], message: "This can't go to the side with physio in it." } });
  ok("the list's refusal: its message and its words", r.words[0].word === "physio" && /physio/.test(r.message));
  ok("a second plan names who wrote the first", /Mr Dlamini/.test(planRefusal({ code: "plan_exists", data: { message: "The side already has a plan for this fixture, by Mr Dlamini, Thu 20:10." } }).message));
  ok("too long: the limit, spaced, and nothing cut", /1 000 characters/.test(planRefusal({ code: "body_too_long", data: { max: 1000 } }).message) && /Nothing has been cut/.test(planRefusal({ code: "body_too_long", data: { max: 1000 } }).message));
  ok("the guard's codes are sentences, never a code", ["fixture_not_this_side", "plan_fixed", "plan_needs_team_and_fixture", "fixture_only_for_plan", "kind_invalid", "not_permitted"]
     .every((c) => { const m = planRefusal({ code: c }).message; return m.includes(" ") && !m.includes("_"); }));
  ok("an unknown failure keeps the coach's words", /still here/.test(planRefusal({ code: "x" }).message) && /still here/.test(planRefusal(null).message));
}

group("SCRBRD-138 phase B: THE PLAN block and C1's line");
{
  const plan = { id: "n1", title: "t", body: "Bat first if we win it.\nNaidoo and Smith open the bowling.", author: "Mr Dlamini", publishedAt: "2026-10-01T18:10:00Z", mine: false, noticeId: "nt1", schoolId: HIL, teamCode: "1XI" };
  const html = renderToStaticMarkup(h(PlanBlock, { plan }));
  ok("the block: label with author and time, the whole body, a Report", /data-testid="plan-block"/.test(html) && /Mr Dlamini/.test(html) && /Thu 20:10/.test(html)
     && /Naidoo and Smith open the bowling/.test(html) && /data-testid="plan-report"/.test(html));
  ok("...no Edit, no reply, no 'seen'", !/>Edit</.test(html) && !/reply|reaction|seen/i.test(html));
  ok("...its author is not offered Report on his own plan", !/plan-report/.test(renderToStaticMarkup(h(PlanBlock, { plan: { ...plan, mine: true } }))));
  ok("...a reader the notice does not reach has nothing to report", !/plan-report/.test(renderToStaticMarkup(h(PlanBlock, { plan: { ...plan, noticeId: null } }))));
  const next = { id: "m-sat", schoolId: HIL, homeTeam: "1XI", awayTeam: "Kearsney", status: "upcoming", startsAt: "2026-10-03T07:00:00Z", date: "2026-10-03", time: "09:00" };
  const me = { id: "p-rohan", name: "R Pillay", school: HIL, schoolName: "Hilton College", team: "1XI" };
  const card = (plan_) => renderToStaticMarkup(h(CaptainCardView, { cap: { label: "Captain" }, next, me, named: 11, plan: plan_, onOpen: () => {} }));
  ok("the card draws the line with a plan, after the count of the side", /data-testid="captain-card-plan"/.test(card(plan)) && /Plan from Mr Dlamini · Thu/.test(card(plan))
     && card(plan).indexOf("captain-card-side") < card(plan).indexOf("captain-card-plan"));
  ok("...and no line, and no place held for one, without a plan", !/captain-card-plan|plan/i.test(card(null)) && card(null) === card(undefined));
  ok("...the line names no player and passes the never-words", !/Naidoo|Smith/.test(card(plan)) && !NEVER_ON_THE_TAB.test(planLine(plan)));
}

group("Q16's exception: a pupil outside the pupil's app keeps his consent in Settings → Me");
{
  const { keepsConsentInSettings } = await import("../src/lib/family.js");
  ok("a pupil who also coaches (no pupil persona) keeps it", keepsConsentInSettings([{ role: "player" }, { role: "selfaccess" }, { role: "coach" }], null));
  ok("...so does one with only his own record", keepsConsentInSettings([{ role: "selfaccess" }, { role: "teammanager" }], null));
  ok("the pupil in his own app does not: his Me has it", !keepsConsentInSettings([{ role: "player" }, { role: "selfaccess" }], "pupil"));
  ok("a parent, or a coach, does not", !keepsConsentInSettings([{ role: "guardian" }], "family") && !keepsConsentInSettings([{ role: "coach" }], null));
}

group("Slice 9: the answer stays pressed, confirms in place, and a suggestion is never a write");
{
  ok("'No answer yet' is still the state's word", stateWords(null).word === "No answer yet");
  ok("the third answer is 'Not available' (§3.1 Flow A 1)", stateWords("unavailable").word === "Not available");
  ok("Doubtful carries a neutral mark, not the warning triangle (§3.1 Flow A 3)", stateWords("doubtful").icon === "circle-help" && stateWords("needs_reconfirming").icon === "triangle-alert");
  const draw = (child, role = "guardian", self = false) => renderToStaticMarkup(h(AvailabilityBlock, { match: { id: "m-s9", date: "2026-11-28" }, child, role, self }));
  const kid = { id: "p-s9", name: "R Pillay" };
  const parent = draw(kid), own = draw(kid, "player", true);
  ok("one label: 'Your answer' on his own, the child's name on his parent's", /Your answer/.test(own) && !/You:/.test(own) && /R Pillay&#x27;s answer|R Pillay's answer/.test(parent));
  ok("three keys, each saying whether it is pressed, one group named by the label",
     ["available", "doubtful", "unavailable"].every((v) => new RegExp(`data-testid="availability-set-p-s9-${v}"[^>]*aria-pressed|aria-pressed="(true|false)"[^>]*data-testid="availability-set-p-s9-${v}"`).test(parent))
     && /role="group" aria-labelledby="availability-label-p-s9-m-s9"/.test(parent));
  ok("the line under the keys is always drawn, and says nothing has been answered", /data-testid="availability-by-p-s9"[^>]*>No answer yet</.test(parent));
  const src = readFileSync(new URL("../src/views/family/parts.jsx", import.meta.url), "utf8");
  const block = src.slice(src.indexOf("export function AvailabilityBlock"), src.indexOf("// ── The team sheet line"));
  ok("no answer is written without a tap: the block has no effect, and its one POST carries the answer, a reason and a note alone",
     !/useEffect/.test(block) && (block.match(/method: "POST"/g) ?? []).length === 1 && /body: \{ playerId: pid, status, reasonKind: reasonKind \|\| null, note: text \|\| null \}/.test(block));
  ok("the suggestion reads only whose, open and the return date: no injury's name, severity, notes or physio",
     /injuredAnswer\(injuries\.rows, child, match\.date\)/.test(block) && !/\.(type|severity|notes|physio)\b/.test(block));
  ok("a key is never disabled while an answer is on its way (a faded key is not a pressed one)", !/disabled=\{(busy|sending)/.test(block));
}

group("Kameel, 25 Nov: a note for the coach is its writer's and the staff's");
{
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const hers = { status: "unavailable", reasonKind: "family", note: "A family matter", selfDeclared: false, declaredByName: "D Pillay" };
  const his = { status: "doubtful", reasonKind: "illness", note: "Flu", selfDeclared: true, declaredByName: "R Pillay" };
  const none = { reasonKind: null, note: null };
  ok("her own answer: her reason and note are offered again on her screen", answerIsMine(hers, false, "D Pillay") && eq(ownWords(hers, false, "D Pillay"), { reasonKind: "family", note: "A family matter" }));
  ok("...never on the boy's screen: his form is not filled with her words, and 'Still not available' sends none of them", !answerIsMine(hers, true, "R Pillay") && eq(ownWords(hers, true, "R Pillay"), none));
  ok("...nor on the other guardian's", !answerIsMine(hers, false, "K Pillay") && eq(ownWords(hers, false, "K Pillay"), none));
  ok("his own answer is his on his screen, and not his parent's to send again", eq(ownWords(his, true, "R Pillay"), { reasonKind: "illness", note: "Flu" }) && eq(ownWords(his, false, "D Pillay"), none));
  ok("...an answer the coach recorded is nobody's on the family's screens", eq(ownWords({ ...hers, declaredByName: "S Coach" }, false, "D Pillay"), none) && eq(ownWords({ ...hers, declaredByName: "S Coach" }, true, "R Pillay"), none));
  ok("...one just sent from this screen is the sender's", eq(ownWords({ ...hers, mine: true, declaredByName: null }, true, "R Pillay"), { reasonKind: "family", note: "A family matter" }));
  ok("...and no row, no words", eq(ownWords(null, false, "D Pillay"), none));
  const src = readFileSync(new URL("../src/views/family/parts.jsx", import.meta.url), "utf8");
  const block = src.slice(src.indexOf("export function AvailabilityBlock"), src.indexOf("// ── The team sheet line"));
  ok("the block fills its form and answers again only from ownWords, never from the row's reason or note", !/row\??\.(reasonKind|note)\b/.test(block) && /send\(row\.saidStatus, own\.reasonKind, own\.note\)/.test(block), block.match(/row\??\.(reasonKind|note)\b/g));
}

group("Q10 (Kameel, 15 Nov): the eleven, her child's row marked");
{
  const kid = { id: "p1", name: "R Pillay" };
  const rows = [{ side: "home", battingNo: 3, twelfth: false, name: "T Bekker" }, { side: "home", battingNo: 4, twelfth: false, name: "R Pillay" },
                { side: "home", battingNo: null, twelfth: true, name: "R Pillay" }];
  ok("his row by his own place on the sheet", rows.filter((r) => isHisRow(r, kid, { battingNo: 4 })).length === 1 && isHisRow(rows[1], kid, { battingNo: 4 }));
  ok("the sheet marks the day's captain (c) and keeper (wk) after the name, and the twelfth (12th)",
    sheetName({ name: "A Dummy", captain: true }) === "A Dummy (c)" && sheetName({ name: "B Dummy", keeper: true }) === "B Dummy (wk)"
    && sheetName({ name: "C Dummy", captain: true, keeper: true }) === "C Dummy (c) (wk)" && sheetName({ name: "D Dummy", twelfth: true }) === "D Dummy (12th)"
    && sheetName({ name: "E Dummy" }) === "E Dummy" && sheetName({ name: "F Dummy", captain: false, keeper: false }) === "F Dummy");
  ok("...the twelfth man by the mark and his name", rows.filter((r) => isHisRow(r, kid, { twelfth: true })).length === 1 && isHisRow(rows[2], kid, { twelfth: true }));
  ok("...another boy's row is never his", !isHisRow(rows[0], kid, { battingNo: 4 }) && !isHisRow(rows[0], kid, null));
}

group("Q12: the passport board's source line (§3.4)");
{
  ok("the counts are always said", basisWords({ innings: 1, ballsFaced: 3, ballsBowled: 0, bookInnings: 0, inningsWithoutBalls: 0 })
     === "Worked out from 1 innings: 3 balls faced, 0 balls bowled.");
  ok("a scorebook innings is said, with what it lacks", basisWords({ innings: 14, ballsFaced: 212, ballsBowled: 96, bookInnings: 2, inningsWithoutBalls: 2 })
     === "Worked out from 14 innings: 212 balls faced, 96 balls bowled. 2 of 14 innings came from a scorebook; for 2 of them the balls were not recorded.");
  ok("no career row: no line", basisWords(null) === null);
}

group("db/187: a child who has left his school (DEPARTED_FAMILY §6)");
{
  const ROHAN = { id: "p-rohan", name: "Rohan Pillay", knownAs: "Rohan", school: "hil", schoolName: "Hilton College", team: null,
                  standing: "left", leftOn: "2026-11-30", until: "2029-03-14" };
  const ASHA = { id: "p-asha", name: "Asha Pillay", knownAs: "Asha", school: "hil", schoolName: "Hilton College", team: "U13A", standing: "enrolled" };
  const AWAY = { ...ASHA, id: "p-kiran", knownAs: "Kiran", school: "wes", schoolName: "Westville BHS" };
  ok("the server's word decides: 'left' has left, anything else has not", hasLeft(ROHAN) && !hasLeft(ASHA) && !hasLeft({ standing: null }) && !hasLeft(null));
  ok("the switcher's children are the ones at a school", atSchool([ROHAN, ASHA]).map((c) => c.id).join() === "p-asha" && atSchool(null).length === 0);
  ok("the day in the card's words", shortDate("2026-11-30") === "30 Nov 2026" && shortDate(null) === null);
  const c = closedCardWords(ROHAN, [ROHAN]);
  ok("the closed card's heading and line, §6's words",
     c.title === "Rohan · left Hilton College"
     && c.line === "Left on 30 Nov 2026. His record there stays yours to read until his 18th birthday, 14 Mar 2029. Nothing new is added to it.", c);
  ok("no other child of hers at the school: the school's line, once",
     c.schoolLine === "Hilton College's fixtures, news and lifts are no longer shown to you. Its public page still shows its matches.");
  ok("a sibling still at Hilton: no school line", closedCardWords(ROHAN, [ROHAN, ASHA]).schoolLine === null);
  ok("a child at another school does not keep Hilton's line away", closedCardWords(ROHAN, [ROHAN, AWAY]).schoolLine !== null);
  ok("the card never says how he left, where he went, or who recorded it",
     !/moved|withdrawn|transferred|finished|Westville|office|recorded/i.test(Object.values(c).join(" ")));
  ok("Home and Matches with no child at a school: §6's sentence",
     noChildAtSchoolWords([ROHAN]) === "No child of yours is at a school on SCRBRD now. Rohan's record is in Family.");
  ok("...two who have left are both named", noChildAtSchoolWords([ROHAN, { ...ROHAN, id: "x", knownAs: "Dev" }])
     === "No child of yours is at a school on SCRBRD now. Rohan's and Dev's records are in Family.");
  ok("...and nothing is said while a child of hers is at a school, or with no children", noChildAtSchoolWords([ROHAN, ASHA]) === null && noChildAtSchoolWords([]) === null);
  const M = (id, o) => ({ id, schoolId: "hil", homeTeam: "U15A", awaySchoolId: null, awayTeamCode: null, status: "complete",
                          startsAt: "2026-10-01T10:00:00Z", ...o });
  const his = { ...ROHAN, sheets: ["m-picked"] };
  const f = fixturesOf([M("m-picked"), M("m-not"), M("m-next", { status: "upcoming", startsAt: "2027-02-01T10:00:00Z" })], his, Date.parse("2026-12-04T10:00:00Z"));
  ok("his matches are the sheets that named him, not his old side's", f.played.map((m) => m.id).join() === "m-picked" && f.upcoming.length === 0);
  ok("...and none without the sheets read", !isTheirs(M("m-picked"), ROHAN));
  ok("...his end is his school's", endOf(M("m-picked"), his) === "home" && endOf(M("m-away", { schoolId: "kes", awaySchoolId: "hil" }), his) === "away");
}

console.log(`\n${"─".repeat(52)}\nFAMILY APPS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
