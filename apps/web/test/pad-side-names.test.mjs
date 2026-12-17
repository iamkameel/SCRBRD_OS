/**
 * A side's name on the pad, apart from its key (scorer/sideNames.js).
 *
 * A fixture the Match Centre opens hands the pad `team1` (the home side's
 * team code, "1XI") and `team2` (the away side's text). Those are the keys
 * the ball log writes and everything downstream reads: the fold, the Match
 * Centre's side matching, results and careers. The pad now shows each side
 * by its full name, by the Match Centre's rule (lib/matchCentre.js sidesOf),
 * and this holds that the log does not move by a byte:
 *
 *   A. A live fixture scored through the pad's own emission (the toss's
 *      first innings, a few balls, a wicket, the innings break's start):
 *      every team field of every event is what main writes, and the log is
 *      byte-identical with the names present and absent.
 *   B. engine.jsx's emission, read from its own text: no call that builds an
 *      event is handed a name, and App.jsx still passes the keys.
 *   C. The namer: full names where the fixture has them, the key back where
 *      it has none (practice, the Pilot Match, setup), keys never renamed.
 *   D. As drawn: the toss sheet, the pad's board, the sync banner's words and
 *      the result's words name the sides in full.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/pad-side-names.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  inningsStart, batters as battersEvent, bowler as bowlerEvent, ball as ballEvent, firstInningsSides,
  describeResult, DISMISSAL, CAPTURE_PROFILE,
} from "@scrbrd/scoring";
import { deliveryEvents, crease } from "../src/scorer/delivery.js";
import { foldPad } from "../src/scorer/penalty.js";
import { sidesOf } from "../src/lib/matchCentre.js";
import { SideNameContext, nameInnings, padSides, sideNamer } from "../src/scorer/sideNames.js";
import { TossSheet } from "../src/scorer/toss.jsx";
import { PadBoard } from "../src/scorer/pad.jsx";
import { bannerFor } from "../src/scorer/syncBanner.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 600)}`); } };
const group = (t) => console.log("\n" + t);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

// Invented sides: a home team code, the away side's text, and the labels the
// matches read gives (fixture_side_label on the server).
const HOME_KEY = "1XI", AWAY_KEY = "Riverside College";
const HOME_FULL = "Westville Boys' High 1XI", AWAY_FULL = "Riverside College 1st XI";
/** The fixture as lib/live.js asMatch shapes it. */
const FIXTURE = { id: "00000000-0000-4000-8000-00000000c0de", homeTeam: HOME_KEY, awayTeam: AWAY_KEY, overs: 20, format: "T20",
  homeLabel: HOME_FULL, awayLabel: AWAY_FULL, homeCode: "WBH", awayCode: "RSC", awayTeamCode: "1XI", live: true };
/** App.jsx openScorer's cfg for it, field for field. */
const cfgOf = (m) => ({
  matchId: m.id, team1: m.homeTeam, team2: m.awayTeam, teamCode: m.homeTeam, overs: m.overs ?? 20, live: true,
  ...(m.format ? { format: m.format } : {}),
  ...(m.homeLabel ? { homeLabel: m.homeLabel } : {}),
  ...(m.awayLabel ? { awayLabel: m.awayLabel } : {}),
  ...(m.homeCode ? { homeCode: m.homeCode } : {}),
  ...(m.awayCode ? { awayCode: m.awayCode } : {}),
  ...(m.awayTeamCode ? { awayTeamCode: m.awayTeamCode } : {}),
});
const CFG = cfgOf(FIXTURE);
const BARE = cfgOf({ ...FIXTURE, homeLabel: null, awayLabel: null });

/**
 * The pad scoring a live fixture: the toss puts `batsFirst` in (openFirstInnings),
 * the openers and the bowler, a few balls and a wicket through delivery.js,
 * then the innings break's start (engine.jsx, modal "innings2", the
 * real-fixture path with no innings[1] yet) and two balls of the chase.
 */
function padLog(match, batsFirst) {
  const realNow = Date.now;
  Date.now = () => 1_765_000_000_000;
  try {
    const events = [[], []];
    const emitAt = (at, ...evs) => { events[at] = [...events[at], ...evs.map((e) => ({ ...e, innings: at }))]; };
    const innings = () => foldPad(events, {});
    const homeSquad = Array.from({ length: 11 }, (_, k) => ({ id: `h${k + 1}`, name: `Home ${k + 1}` }));
    // engine.jsx openFirstInnings, as written there.
    emitAt(0, { ...inningsStart({
      ...firstInningsSides({ batsFirst, fixture: match, homeSquad, awaySquad: null }),
      overs: match.overs ?? 20, captureProfile: CAPTURE_PROFILE.QUICK }) });
    const inn0 = innings()[0];
    const bat0 = inn0.squad.length ? inn0.squad : [{ id: "A", name: "A" }, { id: "B", name: "B" }, { id: "C", name: "C" }];
    emitAt(0, battersEvent({ striker: bat0[0].id, nonStriker: bat0[1].id }));
    emitAt(0, bowlerEvent({ bowler: inn0.bowlingSquad[0]?.id ?? "Bowler One" }));
    const commit = (at, type, value) => {
      const before = innings()[at];
      emitAt(at, ...deliveryEvents({ curIn: at, before, freeHit: before.freeHit, type, value, shot: null, seg: null, zone: null,
        approach: null, placement: null, shortRun: false, nbType: null, facesNext: null, disallowed: null, notInOver: null, notBoundary: false }));
    };
    for (const [t, v] of [["run", 1], ["run", 4], ["run", 0], ["Wd", 1], ["run", 2], ["run", 6]]) commit(0, t, v);
    const w = innings()[0];
    emitAt(0, ballEvent({ type: "W", value: 0, shot: null, seg: null, zone: null, dismissal: DISMISSAL.BOWLED, fielder: null, freeHit: w.freeHit, ...crease(w) }));
    // engine.jsx's innings break (modal "innings2"), the fixture path: innings[1] not yet folded.
    const inns = innings();
    emitAt(1, inningsStart({
      battingTeam: inns[1]?.battingTeam || inns[0]?.bowlingTeam || match?.team2,
      bowlingTeam: inns[1]?.bowlingTeam || inns[0]?.battingTeam || match?.team1,
      teamKey: inns[1]?.teamKey || inns[0]?.bowlingTeamKey || match?.teamKey2 || match?.team2,
      bowlingTeamKey: inns[1]?.bowlingTeamKey || inns[0]?.teamKey || match?.teamKey1 || match?.team1,
      squad: inns[1]?.squad?.length ? inns[1].squad : (inns[0]?.bowlingSquad ?? []),
      bowlingSquad: inns[1]?.bowlingSquad?.length ? inns[1].bowlingSquad : (inns[0]?.squad ?? []),
      twelfthMan: inns[1]?.twelfthMan ?? null,
      overs: inns[1]?.overs || match?.overs || 20,
      target: (inns[0]?.runs || 0) + 1,
      captureProfile: undefined,
    }));
    const inn1 = innings()[1];
    const bat1 = inn1.squad.length ? inn1.squad : [{ id: "X" }, { id: "Y" }];
    emitAt(1, battersEvent({ striker: bat1[0].id, nonStriker: bat1[1].id }));
    emitAt(1, bowlerEvent({ bowler: inn1.bowlingSquad[0]?.id ?? "Bowler Two" }));
    commit(1, "run", 1); commit(1, "run", 4);
    return events;
  } finally { Date.now = realNow; }
}
const TEAM_FIELDS = ["battingTeam", "bowlingTeam", "teamKey", "bowlingTeamKey"];
const teamFieldsOf = (events) => events.flat().filter((e) => TEAM_FIELDS.some((f) => f in e))
  .map((e) => Object.fromEntries(TEAM_FIELDS.map((f) => [f, e[f]])));

group("A. The ball log's team keys are main's, byte for byte");
for (const batsFirst of ["home", "away"]) {
  const log = padLog(CFG, batsFirst);
  const bare = padLog(BARE, batsFirst);
  const [bat, bowl] = batsFirst === "home" ? [HOME_KEY, AWAY_KEY] : [AWAY_KEY, HOME_KEY];
  // What main writes: team1 / team2 as App.jsx passes them, on both innings.
  const MAIN = [
    { battingTeam: bat, bowlingTeam: bowl, teamKey: bat, bowlingTeamKey: bowl },
    { battingTeam: bowl, bowlingTeam: bat, teamKey: bowl, bowlingTeamKey: bat },
  ];
  ok(`${batsFirst} bats first: every event's team fields are main's`, JSON.stringify(teamFieldsOf(log)) === JSON.stringify(MAIN), teamFieldsOf(log));
  ok(`${batsFirst} bats first: the log is byte-identical with the full names given and not`, JSON.stringify(log) === JSON.stringify(bare));
  const text = JSON.stringify(log);
  ok(`${batsFirst} bats first: no full name anywhere in the log`, !text.includes(HOME_FULL) && !text.includes(AWAY_FULL));
  ok(`${batsFirst} bats first: balls were scored (the fold sees them)`, foldPad(log, {})[0].balls === 6 && foldPad(log, {})[1].runs === 5,
     { b: foldPad(log, {})[0].balls, r: foldPad(log, {})[1].runs });
  // The fold's side matching still finds the home side by its key.
  const folded = foldPad(log, {});
  ok(`${batsFirst} bats first: the folded innings carry the keys`, folded[0].teamKey === bat && folded[1].teamKey === bowl);
}

group("B. engine.jsx: nothing that builds an event is handed a name");
{
  const engine = read("apps/web/src/scorer/engine.jsx");
  /** Each call of `fn(` in the text, to its closing parenthesis. */
  const callsOf = (src, fn) => {
    const out = [];
    let at = 0;
    for (;;) {
      const i = src.indexOf(fn + "(", at);
      if (i < 0) return out;
      let depth = 0, j = i + fn.length;
      for (; j < src.length; j++) { if (src[j] === "(") depth++; else if (src[j] === ")" && --depth === 0) break; }
      out.push(src.slice(i, j + 1));
      at = j;
    }
  };
  const NAMES = /nameSide|shownInnings|offerShown|sideNamer|nameInnings/;
  for (const fn of ["inningsStart", "firstInningsSides", "superOverFirstStart", "superOverChaseStart", "emit", "emitAt"]) {
    const calls = callsOf(engine, fn).filter((c) => !c.startsWith(fn + "()"));
    ok(`${fn}(…): found in engine.jsx`, calls.length > 0 || fn === "superOverChaseStart", fn);
    const named = calls.filter((c) => NAMES.test(c));
    ok(`${fn}(…): no call is handed a display name`, named.length === 0, named.map((c) => c.slice(0, 160)));
  }
  const start = engine.slice(engine.indexOf("const startSuperOver="), engine.indexOf("const startSuperOver=") + 400);
  ok("a super over starts from the engine's own offer, never the one drawn", /superOverFirstStart\(offer,/.test(start) && !/offerShown/.test(start));
  ok("the innings break still falls back to team1 / team2 as keys",
     engine.includes("teamKey: innings[1]?.teamKey || innings[0]?.bowlingTeamKey || match?.teamKey2 || match?.team2,")
     && engine.includes("bowlingTeam: innings[1]?.bowlingTeam || innings[0]?.battingTeam || match?.team1,"));
  ok("the home side is still found by its key (the toss followed, the fixture's end)",
     engine.includes("const homeKey=fixture.teamKey1??fixture.team1;") && engine.includes("homeKey:match?.teamKey1??match?.team1}"));
  // The fixture's config for the pad is built in lib/padOpen.js (17 Dec 2026), which App.jsx's openScorer calls.
  const app = read("apps/web/src/App.jsx") + read("apps/web/src/lib/padOpen.js");
  ok("App.jsx still hands the pad the keys as team1 / team2", app.includes("matchId: m.id, team1: m.homeTeam, team2: m.awayTeam,"));
  ok("a reload's restore keeps the labels: from the matches read, and from the session saved on the device",
     app.includes("homeLabel: r.home_label ?? null, awayLabel: r.away_label ?? null,")
     && app.includes("homeLabel: c.homeLabel ?? null, awayLabel: c.awayLabel ?? null,")
     && app.includes("...(c.homeLabel ? { homeLabel: c.homeLabel } : {}), ...(c.awayLabel ? { awayLabel: c.awayLabel } : {}),"));
  ok("...and the codes beside them, for the short form", app.includes("...(m.homeCode ? { homeCode: m.homeCode } : {}),")
     && app.includes("homeCode: r.home_code ?? null, awayCode: r.away_code ?? null, awayTeamCode: r.away_team_code ?? null,"));
  ok("the title bar has both forms, and the narrow phone's rule picks one",
     engine.includes('<span className="pad-sides-full">{nameSide(match?.team1)} v {nameSide(match?.team2)}</span>')
     && engine.includes('<span className="pad-sides-short">{codeSide(match?.team1)} v {codeSide(match?.team2)}</span>')
     && read("apps/web/src/scorer/ui.jsx").includes("@media(max-width:480px){.pad-sides-full{display:none}.pad-sides-short{display:inline}}"));
  ok("...and the labels beside them", app.includes("...(m.homeLabel ? { homeLabel: m.homeLabel } : {}),") && app.includes("...(m.awayLabel ? { awayLabel: m.awayLabel } : {}),"));
}

group("C. The namer");
{
  const n = sideNamer(CFG);
  const mc = sidesOf(FIXTURE);
  ok("the home side by the Match Centre's full name", n(HOME_KEY) === HOME_FULL && n(HOME_KEY) === mc.home.full, n(HOME_KEY));
  ok("the away side by the Match Centre's full name", n(AWAY_KEY) === AWAY_FULL && n(AWAY_KEY) === mc.away.full, n(AWAY_KEY));
  const short = sideNamer(CFG, "short");
  ok("the short form is the Match Centre's code form, for the title bar on a narrow phone",
     short(HOME_KEY) === "WBH 1XI" && short(HOME_KEY) === mc.home.short && short(AWAY_KEY) === "RSC 1XI" && short(AWAY_KEY) === mc.away.short,
     [short(HOME_KEY), short(AWAY_KEY), mc.home.short, mc.away.short]);
  ok("padSides says both", JSON.stringify(padSides(CFG)) === JSON.stringify({ home: HOME_FULL, away: AWAY_FULL }));
  const noAway = sideNamer(cfgOf({ ...FIXTURE, awayLabel: null }));
  ok("an opponent not on SCRBRD keeps its own text", noAway(AWAY_KEY) === AWAY_KEY && noAway(HOME_KEY) === HOME_FULL);
  ok("a name that is neither side's comes back as it is", n("Someone else") === "Someone else" && n(null) === null && n("") === "");
  const same = sideNamer({ team1: "1XI", team2: "1XI", homeLabel: "A 1XI", awayLabel: "B 1XI" });
  ok("two sides with one key: neither is renamed (which is which cannot be told)", same("1XI") === "1XI");
  const practice = { practice: true, team1: "Dolphins", team2: "Sharks", teamKey1: "Sharks", teamKey2: "Dolphins" };
  const p = sideNamer(practice);
  ok("practice, the Pilot Match and setup: a side's name is its key", p("Dolphins") === "Dolphins" && p("Sharks") === "Sharks");
  ok("no match: names as they are", sideNamer(null)("1XI") === "1XI");
  const folded = foldPad(padLog(CFG, "away"), {});
  const shown = nameInnings(folded, n);
  ok("nameInnings renames battingTeam and bowlingTeam for the eye",
     shown[0].battingTeam === AWAY_FULL && shown[0].bowlingTeam === HOME_FULL && shown[1].battingTeam === HOME_FULL);
  ok("...and leaves the keys and the figures", shown[0].teamKey === AWAY_KEY && shown[0].bowlingTeamKey === HOME_KEY && shown[0].runs === folded[0].runs);
  ok("...and never touches the fold it was given", folded[0].battingTeam === AWAY_KEY);
  ok("...and is the same array where nothing is renamed", nameInnings(folded, p) === folded);
}

group("D. As drawn: both sides in full");
{
  const n = sideNamer(CFG);
  const toss = renderToStaticMarkup(h(TossSheet, { home: n(CFG.team1), away: n(CFG.team2), onConfirm() {}, onClose() {} }));
  ok("the toss sheet names the home side in full", toss.includes("Westville Boys&#x27; High 1XI"), toss.slice(0, 400));
  ok("the toss sheet names the away side in full", toss.includes(AWAY_FULL));
  ok("...and never the bare code alone", !/>1XI</.test(toss));
  const inn = foldPad(padLog(CFG, "home"), {})[0];
  const board = renderToStaticMarkup(h(SideNameContext.Provider, { value: n }, h(PadBoard, { inn, match: CFG, target: null })));
  ok("the pad's board names the batting side in full", board.includes("Westville Boys&#x27; High 1XI"), board.slice(0, 300));
  const bare = renderToStaticMarkup(h(PadBoard, { inn, match: CFG, target: null }));
  ok("outside the pad (no namer) the board shows the innings' name as before", !bare.includes("Westville Boys") && bare.includes("1XI"));
  const say = bannerFor({ open: true, attached: false, reason: "toss_conflict", pending: 0, pendingList: [],
    conflict: { server: { wonBy: "home", decision: "bat" }, mine: { wonBy: "away", decision: "bowl" } } }, CFG);
  ok("the sync banner's toss words name both sides in full", say?.text?.includes(HOME_FULL) && say.text.includes(AWAY_FULL), say);
  const folded = foldPad(padLog(CFG, "away"), {});
  const res = describeResult(nameInnings(folded, n), {});
  const raw = describeResult(folded, {});
  ok("the result's words are worked out the same, the names in full", JSON.stringify(res?.outcome) === JSON.stringify(raw?.outcome)
     && res?.winnerKey === raw?.winnerKey, { res, raw });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
