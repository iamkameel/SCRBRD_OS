/**
 * The Board — the score, drawn one way everywhere (DESIGN_DIRECTION §1).
 *
 * Rendered through React's own server renderer, so the claims below are about
 * the markup the component produces, not about its source: that it is black
 * in BOTH themes, that its figures are the mono face and tabular, that it
 * carries every part of a scoreboard it is given, and that a figure turns over
 * when — and only when — its value changes.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/board.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { T, GLOBAL_CSS, applyTheme, contrast } from "../src/design/tokens.js";
import { Board, Figure, nextFigure } from "../src/ui/board.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);
const html = (el) => renderToStaticMarkup(el);
// React writes inline colours as rgb(); the tokens are hex.
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
const colourIn = (markup, hex) => markup.includes(hex) || markup.includes(rgb(hex));

const PROPS = {
  team: "Hilton 1st XI", total: 142, wickets: 3, overs: "14.2",
  sub: "Need 45 off 34 · CRR 9.91",
  batters: [{ name: "D Erasmus", runs: 5, balls: 1, onStrike: true }, { name: "R Pillay", runs: 17, balls: 12 }],
  bowler: { name: "K Naidoo", wickets: 1, runs: 31, overs: "3.2" },
  thisOver: ["·", "·", "4", "1", "5", "3", "·", "3"],
};

group("It is a scoreboard: every part it is given, in words a scorer would say");
const out = html(h(Board, PROPS));
ok("the team", out.includes("Hilton 1st XI"));
ok("the total and the wickets, as figures",
   /data-testid="board-runs"[^>]*>142</.test(out) && /data-testid="board-wickets"[^>]*>3</.test(out));
ok("the overs as the scorer writes them — no \"ov\" beside a figure", /data-testid="board-overs"[^>]*>14\.2</.test(out) && !/>14\.2 ?ov/.test(out));
const textOf = (s) => s.replace(/<[^>]+>/g, "");
ok("the sub-line", textOf(out).includes("Need 45 off 34 · CRR 9.91"));
{
  // The interface review (11 Nov 2026): the line broke before a "·" ("· RRR
  // 8.66") and between "RRR" and its figure. A rate is one unbreakable piece,
  // and each " ·" stays with what is before it; the words are unchanged.
  const chase = html(h(Board, { ...PROPS, sub: "Need 45 off 34 · CRR 9.91 · RRR 7.94" }));
  const sub = chase.match(/data-testid="board-sub"[^>]*>(.*?)<\/span><\/div>/)?.[1] ?? "";
  ok("the sub-line's words are the same, word for word", textOf(sub) === "Need 45 off 34 · CRR 9.91 · RRR 7.94", textOf(sub));
  ok("...a rate keeps its figure: CRR 9.91 and RRR 7.94 each unbreakable",
     /<span style="white-space:nowrap">CRR 9\.91<\/span>/.test(sub) && /<span style="white-space:nowrap">RRR 7\.94<\/span>/.test(sub), sub);
  ok("...and every \" ·\" is held to the part before it, never the start of a line",
     (sub.match(/<span style="white-space:nowrap"> ·<\/span> /g) ?? []).length === 2, sub);
}
ok("both batters, with runs and balls", out.includes("D Erasmus") && out.includes("R Pillay") && out.includes("(12)"));
ok("the on-strike marker, and it is said as well as drawn",
   /data-on-strike="true"[^>]*><svg[^>]*data-testid="strike-bat"/.test(out) && (out.match(/data-testid="strike-bat"/g) ?? []).length === 1 && out.includes("on strike: ") && (out.match(/data-on-strike="true"/g) ?? []).length === 1);
ok("the bowler's figures", out.includes("K Naidoo") && out.includes("1/31") && out.includes("(3.2)"));
ok("this over, ball by ball, and said in words to a screen reader",
   out.includes('<span class="sr-only">This over: dot, dot, 4 runs, 1 run, 5 runs, 3 runs, dot, 3 runs</span>')
   && (out.match(/data-chip="[a-z]+"[^>]*>[·0-9W]</g) ?? []).length === 8);
ok("the board as a whole is named", out.includes('aria-label="Scoreboard: Hilton 1st XI, 142 for 3, 14.2 overs"'));
ok("with only a total it draws only a total",
   (() => { const o = html(h(Board, { total: 0, wickets: 0 })); return !/board-batter|board-bowler|board-over"/.test(o) && /board-runs[^>]*>0</.test(o); })());

group("The striker lit, the other end dim (§10.3)");
{
  const tag = (name) => out.match(new RegExp(`<span[^>]*data-testid="board-batter"[^>]*>(?:(?!data-testid="board-batter").)*?${name}`))?.[0] ?? "";
  const st = tag("D Erasmus"), ns = tag("R Pillay");
  ok("the striker's name and figures are board.figure", colourIn(st.match(/style="[^"]*"/)[0], T.board.figure), st.slice(0, 160));
  ok("...the non-striker's board.dim", colourIn(ns.match(/style="[^"]*"/)[0], T.board.dim), ns.slice(0, 160));
  ok("...and the bat stays, so it is not colour alone", /data-on-strike="true"[^>]*><svg[^>]*data-testid="strike-bat"/.test(out));
  const none = html(h(Board, { ...PROPS, batters: PROPS.batters.map((b) => ({ ...b, onStrike: false })) }));
  ok("with no striker known, neither end is dimmed",
     (none.match(/data-testid="board-batter" style="[^"]*"/g) ?? []).every((s) => colourIn(s, T.board.figure)));
}

group("The partnership under the batters (§10.2)");
{
  const p = html(h(Board, { ...PROPS, partnership: { runs: 43, balls: 27 } }));
  const row = p.match(/data-testid="board-partnership"[\s\S]*?<\/div>/)?.[0] ?? "";
  ok("\"Partnership 43 (27)\": the runs, then the balls", /Partnership/.test(row) && />43</.test(row) && /\(27\)/.test(row), row);
  ok("...under the batters", p.indexOf("board-partnership") > p.lastIndexOf("board-batter"));
  ok("no partnership, no row — not a zero, not a dash", !/board-partnership/.test(out));
}

group("This over as chips, in the palette in force (§10, §3.9)");
{
  const { chipFor, chipFill } = await import("../src/ui/board.jsx");
  const kinds = (marks) => marks.map((m) => chipFor(m).kind).join(" ");
  ok("1 2 3 4 6 take their own colours; a 5, and anything past 6, the four's",
     kinds(["1", "2", "3", "4", "5", "6", "7"]) === "one two three four four six four");
  ok("a dot and nothing are a dot; a 0, hit and no run, is not (Kameel, 27 Dec 2026)", kinds(["·", "", "0"]) === "dot dot nought" && chipFor("0").text === "0" && chipFor("0").say === "no run");
  ok("W is the wicket chip", kinds(["W", "w"]) === "wicket wicket");
  ok("wides, no-balls, byes and leg byes take the wide's, with their word",
     kinds(["wd", "2wd", "nb", "5nb", "2b", "1lb"]) === "extra extra extra extra extra extra");
  ok("...and are said as words", ["wd", "2wd", "nb", "5nb", "2b", "1lb"].map((m) => chipFor(m).say).join("|")
     === "wide|2 wides|no ball|no ball, 5 runs|2 byes|1 leg bye");
  ok("a no-ball's byes and leg byes are an extra chip, said as the no-ball and its byes (Law 21.15)",
     ["nb+4b", "nb+1lb", "nb+2lb"].map((m) => `${chipFor(m).kind}:${chipFor(m).text}:${chipFor(m).say}`).join("|")
     === "extra:nb+4b:no ball, 4 byes|extra:nb+1lb:no ball, 1 leg bye|extra:nb+2lb:no ball, 2 leg byes");
  // Every chip carries its figure or its word: colour is never the only signal.
  for (const m of ["1", "2", "3", "4", "5", "6", "W", "2wd", "nb", "2b", "1lb"])
    ok(`the ${m} chip shows "${m}" on it`, chipFor(m).text === m);
  const all = ["·", "1", "2", "3", "4", "5", "6", "W", "2wd", "nb", "2b", "1lb"];
  for (const v of ["standard", "redgreen", "blueyellow"]) {
    applyTheme("floodlit", v);
    const o = html(h(Board, { ...PROPS, thisOver: all }));
    const chips = [...o.matchAll(/<span aria-hidden="true" data-chip="([a-z]+)" style="([^"]*)">([^<]*)</g)];
    ok(`${v}: every mark is a chip`, chips.length === all.length, String(chips.length));
    const rgbHex = (s) => { const m = s.match(/rgb\((\d+), (\d+), (\d+)\)/); return m ? "#" + m.slice(1).map((x) => Number(x).toString(16).padStart(2, "0")).join("") : s.match(/#[0-9a-f]{6}/i)?.[0]; };
    for (const [, kind, style, text] of chips) {
      const bg = style.match(/background:([^;]+)/)?.[1], fg = style.match(/(?:^|;)color:([^;]+)/)?.[1];
      const size = parseFloat(style.match(/min-width:([\d.]+)px/)?.[1]), tall = parseFloat(style.match(/height:([\d.]+)px/)?.[1]);
      ok(`${v}: the ${text} chip is at least 24px, tabular`, size >= 24 && tall >= 24 && /tabular-nums/.test(style));
      if (kind === "dot") { ok(`${v}: the dot is unfilled and dim`, bg === "transparent" && rgbHex(fg) === T.board.dim); continue; }
      const f = rgbHex(bg), ink = rgbHex(fg);
      ok(`${v}: the ${text} chip is the palette's ${kind} (${f})`, f === chipFill(kind));
      ok(`${v}: its figure reads on it at ${contrast(ink, f).toFixed(2)}:1`, contrast(ink, f) >= 4.5);
      ok(`${v}: ...and the chip is ${contrast(f, T.board.face).toFixed(2)}:1 on the board`, contrast(f, T.board.face) >= 3);
    }
  }
  applyTheme("floodlit", "standard");
  ok("the wicket is a solid white chip with a black W",
     (() => { const m = html(h(Board, { ...PROPS, thisOver: ["W"] })).match(/data-chip="wicket" style="([^"]*)"/)?.[1] ?? "";
              return colourIn(m.match(/background:[^;]+/)[0], T.board.figure) && colourIn(m.match(/;color:[^;]+/)[0], T.board.face); })());
}

group("The Tier 2 line: spectator screens only, and it can be stopped (§10, WCAG 2.2.2)");
{
  const { INSIGHT_MS } = await import("../src/ui/board.jsx");
  const one = html(h(Board, { ...PROPS, insight: ["R Pillay needs 4 for fifty"] }));
  ok("one line is drawn, and needs no button", /R Pillay needs 4 for fifty/.test(one) && !/board-insight-pause/.test(one));
  const two = html(h(Board, { ...PROPS, insight: ["R Pillay needs 4 for fifty", "Projected 168 at 8.40 an over"] }));
  const btn = two.match(/<button[^>]*data-testid="board-insight-pause"[^>]*>/)?.[0] ?? "";
  ok("two lines take turns, the first first, with a pause button", /R Pillay needs 4 for fifty/.test(two) && !/Projected 168/.test(two) && !!btn);
  ok("...a real button, labelled for what it does", /type="button"/.test(btn) && /aria-label="Pause the rotating line"/.test(btn));
  ok("...44px square, the tap floor", /width:44px/.test(btn) && /height:44px/.test(btn));
  ok("...and the icon on it is board.figure on the face", colourIn(btn, T.board.figure) && contrast(T.board.figure, T.board.face) >= 3);
  ok("the line is not a live region (a screen reader is not interrupted every 8 s)", !/board-insight[^>]*aria-live/.test(two));
  ok("...but says where it is", /Insight 1 of 2: /.test(two));
  ok("it moves on every 8 s", INSIGHT_MS === 8000);
  ok("the new line slides in by class, which reduced motion cuts",
     /class="os-insight-in"/.test(two) && /\.os-insight-in\{animation:insightIn/.test(GLOBAL_CSS)
     && /prefers-reduced-motion: reduce\)\{[\s\S]*\.os-insight-in\{animation:none!important\}/.test(GLOBAL_CSS));
  ok("no insight, no row", !/board-insight/.test(out));
}

group("From the fold: one function for the pad and the day sheet");
{
  const { boardBall, boardFromInnings } = await import("../src/scorer/boardData.js");
  ok("a ball is written as the chip says it",
     [{ type: "run", value: 0 }, { type: "run", value: 4 }, { type: "W", value: 0 }, { type: "Wd", value: 0 }, { type: "Wd", value: 1 },
      { type: "Nb", value: 0 }, { type: "Nb", value: 4 }, { type: "B", value: 2 }, { type: "LB", value: 1 }].map(boardBall).join(" ")
     === "· 4 W wd 2wd nb 5nb 2b 1lb");
  ok("...a no-ball's byes and leg byes as the no-ball and its byes, not no-ball runs",
     [{ type: "Nb", value: 4, nbRuns: "byes" }, { type: "Nb", value: 1, nbRuns: "leg_byes" }, { type: "Nb", value: 0, nbRuns: "byes" }]
       .map(boardBall).join(" ") === "nb+4b nb+1lb nb");
  ok("a wicket the free hit saved is drawn as its runs, not a W (the batter is not out)",
     [{ type: "W", value: 0, freeHitSaved: true }, { type: "W", value: 2, freeHitSaved: true }, { type: "W", value: 0 }].map(boardBall).join(" ") === "· 2 W");
  // A wicket on a wide or a no-ball (Law 22.9, 21.17): the extra and the
  // wicket; one the free hit saved, the extra alone.
  const xw = [{ type: "Wd", value: 0, dismissal: "stumped" }, { type: "Wd", value: 1, dismissal: "run_out" },
    { type: "Nb", value: 2, dismissal: "run_out" }, { type: "Wd", value: 0, dismissal: "stumped", freeHitSaved: true }].map(boardBall).join(" ");
  ok("a wicket on a wide or a no-ball is drawn as both: wd+W, 2wd+W, 3nb+W; saved, the wide alone", xw === "wd+W 2wd+W 3nb+W wd", xw);
  const { chipFor } = await import("../src/ui/board.jsx");
  const said = ["wd+W", "2wd+W", "nb+W", "3nb+W"].map((m) => `${chipFor(m).kind}:${chipFor(m).text}:${chipFor(m).say}`).join("|");
  ok("...each the wicket's chip, showing both and saying both", said
     === "wicket:wd+W:wide, and a wicket|wicket:2wd+W:2 wides, and a wicket|wicket:nb+W:no ball, and a wicket|wicket:3nb+W:no ball, 3 runs, and a wicket", said);
  const inn = {
    battingTeam: "Hilton 1st XI", runs: 142, wickets: 3, balls: 86, striker: "a", nonStriker: "b", bowler: "k",
    batsmen: [{ id: "a", name: "D Erasmus", runs: 5, balls: 1 }, { id: "b", name: "R Pillay", runs: 17, balls: 12 }],
    bowlers: [{ id: "k", name: "K Naidoo", wickets: 1, runs: 31, balls: 20 }],
    curPartner: { runs: 43, balls: 27, bat1: "a", bat2: "b" },
    overLog: [{ over: 14, balls: [{ type: "run", value: 4 }, { type: "Wd", value: 1 }] }],
  };
  const p = boardFromInnings(inn, { overs: 20 });
  ok("the partnership is the fold's curPartner, runs then balls", p.partnership?.runs === 43 && p.partnership?.balls === 27);
  ok("the striker is marked", p.batters.find((b) => b.onStrike)?.name === "D Erasmus");
  ok("this over is the current over's balls", p.thisOver.join(" ") === "4 2wd");
  const gone = boardFromInnings({ ...inn, nonStriker: null }, { overs: 20 });
  ok("with one of the pair out and the next not in, there is no partnership row", gone.partnership === undefined);
}

group("The pad's board is compact; every other board is not (§4 rule 1)");
{
  const pad = html(h(Board, { ...PROPS, partnership: { runs: 43, balls: 27 }, compact: true }));
  const day = html(h(Board, { ...PROPS, partnership: { runs: 43, balls: 27 } }));
  ok("compact: 8px above and below, 4px over the batters", /data-testid="board"[^>]*padding:8px 16px/.test(pad) && /padding-top:4px/.test(pad));
  ok("...and not otherwise: 12px, 8px", /data-testid="board"[^>]*padding:12px 16px/.test(day) && !/padding-top:4px/.test(day));
  ok("...with nothing dropped: the partnership, the batters, the bowler and the chips are all there",
     ["board-partnership", "board-batter", "board-bowler", "board-over"].every((t) => pad.includes(`data-testid="${t}"`)));
}

group("Tier 2 lines come from the fold, and say nothing the fold cannot");
{
  const { boardInsights: structured, aboutWhom } = await import("../src/scorer/signals.js");
  const boardInsights = (/** @type {any} */ i, /** @type {any} */ o) => structured(i, o).map((l) => l.text);
  const inn = {
    runs: 142, wickets: 3, balls: 86, complete: false, striker: "a", nonStriker: "b", bowler: "k",
    batsmen: [{ id: "a", name: "D Erasmus", runs: 46, balls: 30 }, { id: "b", name: "R Pillay", runs: 17, balls: 12 }],
    bowlers: [{ id: "k", name: "K Naidoo", wickets: 4, runs: 31, balls: 20 }],
    curPartner: { runs: 43, balls: 27 },
    fow: [{ runs: 99, wickets: 3, batsman: "T Botha", overs: "11.2" }],
    ballLog: [{ type: "run", value: 4 }, ...Array.from({ length: 19 }, () => ({ type: "run", value: 1 }))],
  };
  const lines = boardInsights(inn, { overs: 20 });
  ok("a batter's fifty in reach: \"D Erasmus needs 4 for fifty\"", lines.includes("D Erasmus needs 4 for fifty"), lines.join(" | "));
  ok("...not one ten or more short", !lines.some((l) => /R Pillay needs/.test(l)));
  ok("the stand's fifty in reach", lines.includes("The stand needs 7 for a fifty partnership"));
  ok("a bowler on four", lines.includes("K Naidoo needs one more for five wickets"));
  ok("the projection in a first innings", lines.includes("Projected 198 at 9.91 an over"));
  ok("a boundary drought, in legal balls", lines.includes("No boundary for 19 balls"));
  ok("the last wicket", lines.includes("Last wicket: T Botha at 99/3, 11.2 overs"));
  // GA-I29 A0: in a chase the projection is where the rate so far would take it (S8), never "Projected".
  const chaseLines = boardInsights(inn, { overs: 20, target: 180 });
  ok("no first-innings projection in a chase", !chaseLines.some((l) => /Projected/.test(l)), chaseLines.join(" | "));
  ok('...but the chase\'s own rate, S8: "At their rate so far (9.91 an over): they would get there with 10 balls to spare"',
     chaseLines.includes("At their rate so far (9.91 an over): they would get there with 10 balls to spare"), chaseLines.join(" | "));
  const own = (/** @type {any[]} */ lines) => lines.filter((l) => /^At their rate so far/.test(l));
  ok("...not before twelve legal balls: 11 balls, none; 12, one (A-D8)",
     own(boardInsights({ ...inn, runs: 20, balls: 11 }, { overs: 20, target: 180 })).length === 0
     && own(boardInsights({ ...inn, runs: 20, balls: 12 }, { overs: 20, target: 180 })).length === 1);
  ok("...and the first innings' projection keeps the same minimum: 11 balls, none; 12, one",
     !boardInsights({ ...inn, runs: 20, balls: 11 }, { overs: 20 }).some((l) => /Projected/.test(l))
     && boardInsights({ ...inn, runs: 20, balls: 12 }, { overs: 20 }).includes("Projected 200 at 10.00 an over"));
  ok("a declaration match projects nothing, in either innings",
     !boardInsights(inn, { overs: 20, format: "Two-Day" }).some((l) => /Projected/.test(l))
     && own(boardInsights(inn, { overs: 20, target: 180, format: "Two-Day" })).length === 0);
  ok("...a limited-overs one does", boardInsights(inn, { overs: 20, format: "T20" }).includes("Projected 198 at 9.91 an over"));
  ok("an innings with no balls, or a finished one, says nothing",
     boardInsights({ ...inn, balls: 0 }).length === 0 && boardInsights({ ...inn, complete: true }).length === 0);
  // EXPERIENCE_PASS Q10 (decided 13 Nov): each line says whom it is about, and a family's or a pupil's
  // screen keeps only the lines about nobody and about its own boy.
  const all = structured(inn, { overs: 20 });
  const about = (/** @type {RegExp} */ re) => all.find((l) => re.test(l.text))?.about;
  ok("Q10: a batter's milestone is about him", about(/^D Erasmus needs/) === "a");
  ok("...a bowler's, about him", about(/^K Naidoo needs/) === "k");
  ok("...the stand, the projection and the drought, about nobody",
     about(/^The stand needs/) === null && about(/^Projected/) === null && about(/^No boundary/) === null);
  ok("...the last wicket, with no batter of that name out on the card, about somebody unknown (\"?\")", about(/^Last wicket/) === "?");
  const outInn = { ...inn, batsmen: [...inn.batsmen, { id: "t", name: "T Botha", runs: 30, balls: 25, status: "out" }] };
  ok("...and about him where the card has exactly one batter out by that name",
     structured(outInn, { overs: 20 }).find((l) => /^Last wicket/.test(l.text))?.about === "t");
  ok("aboutWhom with no focus: every line, as text", aboutWhom(all).length === all.length && aboutWhom(all).every((l) => typeof l === "string"));
  const mine = aboutWhom(all, new Set(["a"]));
  ok("...for D Erasmus's family: his own line and the lines about nobody, no other boy's",
     mine.includes("D Erasmus needs 4 for fifty") && mine.includes("The stand needs 7 for a fifty partnership")
     && !mine.some((l) => /K Naidoo|T Botha/.test(l)), mine.join(" | "));
  ok("...an unknown boy's line is never kept on a family screen", !aboutWhom(all, new Set(["a", "?x"])).some((l) => /^Last wicket/.test(l)));
}

group("The pad's moments read the facts (Recognition R2; the hat-trick ball, §10)");
{
  // The pad's milestones are deriveFacts()'s moments, read from the log the
  // ball was just appended to (scorer/milestones.js): the cases the pad's
  // own counter used to hold, now held through the one reducer, and the
  // queue the engine plays them from (panels.jsx momentQueue).
  const { ballMilestones } = await import("../src/scorer/milestones.js");
  const { momentQueue, buildEventCfg, momentWords } = await import("../src/scorer/panels.jsx");
  const { BoardFlash } = await import("../src/scorer/pad.jsx");
  const { inningsStart, batters, bowler, ball } = await import("@scrbrd/scoring");
  const squad = Array.from({ length: 11 }, (_, k) => ({ id: `s${k + 1}`, name: `Batter ${k + 1}` }));
  const bowlers = [{ id: "k", name: "K Naidoo" }, { id: "x", name: "X Other" }];
  const r = (v) => ball({ type: "run", value: v });
  const W = (dismissal = "bowled", o = {}) => ball({ type: "W", value: 0, dismissal, ...o });
  const wd = (o = {}) => ball({ type: "Wd", value: 0, ...o });
  const nb = (v = 0, o = {}) => ball({ type: "Nb", value: v, nbType: "front_foot", ...o });
  // A log as the pad holds it: the innings opened, `first` bowling the first
  // over and the two taking turns; after a wicket, the next batter in (a
  // free hit's save brings nobody, and the walks and the engine agree).
  const logOf = (balls, first = "k") => {
    const other = first === "k" ? "x" : "k";
    const log = [inningsStart({ battingTeam: "Hilton", bowlingTeam: "Visitors", squad, bowlingSquad: bowlers, overs: 20 }),
      batters({ striker: "s1", nonStriker: "s2" }), bowler({ bowler: first })];
    let legal = 0, next = 3, over = 0;
    for (const b of balls) {
      log.push(b);
      if (b.dismissal && !b.freeHit) log.push(batters({ striker: `s${next++}` }));
      if (b.type !== "Wd" && b.type !== "Nb" && ++legal % 6 === 0) log.push(bowler({ bowler: ++over % 2 ? other : first }));
    }
    return log;
  };
  /** The milestones `ev` brings up, appended to the log of `balls`. */
  const on = (balls, ev, first) => ballMilestones({ events: [logOf(balls, first)], curIn: 0, evs: [ev] });
  const types = (balls, ev, first) => on(balls, ev, first).map((m) => m.type);
  const has = (balls, ev, t, first) => types(balls, ev, first).includes(t);

  ok("two in two: HAT-TRICK BALL", has([r(1), W()], W("caught"), "hattrickball"), types([r(1), W()], W("caught")));
  ok("...over a wide in between", has([W(), wd()], W("lbw"), "hattrickball"));
  ok("not when the first was a run out", !has([W("run_out")], W("bowled"), "hattrickball"));
  ok("not when this one is a run out", !has([W()], W("run_out"), "hattrickball"));
  ok("not when the first was saved by a free hit", !has([nb(), W("bowled", { freeHit: true })], W("bowled"), "hattrickball"),
     types([nb(), W("bowled", { freeHit: true })], W("bowled")));
  ok("not another bowler's", !has([r(0), r(0), r(0), r(0), r(0), W()], W("bowled"), "hattrickball", "x"));
  ok("three in three is the hat-trick itself", has([W(), W()], W("bowled"), "hattrick") && !has([W(), W()], W("bowled"), "hattrickball"));
  // A wicket on a wide or a no-ball (Law 22.9, 21.17): his when stumped or
  // hit wicket; no ball of the over, so it neither makes a hat-trick nor puts
  // him on one; a free hit's save is no wicket at all.
  const four = [W(), r(1), W(), r(1), W(), r(1), r(0), r(0), r(0), r(0), r(0), r(0), W()];   // k: four, none in a row
  ok("a stumping off a wide for his fifth: FIFER", has(four, wd({ dismissal: "stumped" }), "fifer"), types(four, wd({ dismissal: "stumped" })));
  ok("...a run out off a no-ball is not his fifth", !has(four, nb(0, { dismissal: "run_out" }), "fifer"));
  ok("...nor is a run out off a W (it never was his)", !has(four, W("run_out"), "fifer"));
  ok("...nor a stumping off a wide the free hit saved", !has([...four, nb()], wd({ dismissal: "stumped", freeHit: true }), "fifer"),
     types([...four, nb()], wd({ dismissal: "stumped", freeHit: true })));
  ok("a stumping off a wide after two in two is no hat-trick", !has([W(), W()], wd({ dismissal: "stumped" }), "hattrick"));
  ok("...nor a hat-trick ball after one", !has([r(1), W()], wd({ dismissal: "stumped" }), "hattrickball"));
  // The hat-trick itself asks what the hat-trick ball asks: three of his,
  // each standing. A run out among them, or a free hit's save, is none.
  ok("no hat-trick when the first of the three was a run out", !has([W("run_out"), W()], W("bowled"), "hattrick"));
  ok("...nor when this one is a run out (a run out after two wickets calls no hat-trick)", !has([W(), W()], W("run_out"), "hattrick"),
     types([W(), W()], W("run_out")));
  ok("...nor when this one the free hit saved", !has([W(), W(), nb()], W("bowled", { freeHit: true }), "hattrick"));
  const nine = [W(), r(0), W(), r(0), W(), r(0), W(), r(0), W(), r(0), W(), r(0), W(), r(0), W(), r(0), W()];
  ok("a free hit's save with nine down is not ALL OUT", !has([...nine, nb()], W("bowled", { freeHit: true }), "allout"));
  ok("...the tenth that stands is", has(nine, W("bowled"), "allout"), types(nine, W("bowled")));
  ok("...and puts nobody on a hat-trick in an innings that is over", !has([...nine.slice(0, -2), r(0), W()], W("bowled"), "hattrickball"),
     types([...nine.slice(0, -2), r(0), W()], W("bowled")));

  // What the pad's own counter got wrong (reconciliation P6).
  // s1: 30 off the first over; s2 takes a single off the second; s1 48, the side 49.
  const fortyEight = [r(6), r(6), r(6), r(6), r(6), r(0), r(1), r(6), r(6), r(6)];
  ok("runs off the bat on a no-ball count: 48, then a no-ball hit for two, is FIFTY",
     has(fortyEight, nb(2), "fifty"), types(fortyEight, nb(2)));
  ok("...its byes do not", !has(fortyEight, nb(2, { nbRuns: "byes" }), "fifty"));
  ok("a sixth wicket is said too, as the commentary says it",
     types([...four, r(0), W()], W("caught")).includes("wickets6"), types([...four, r(0), W()], W("caught")));
  // A super over says no career milestone (SCRBRD-114 phase 3b, §4): two
  // wickets in it would call themselves a hat-trick ball as it ended.
  {
    const main = logOf([r(1)]);
    const so = [inningsStart({ battingTeam: "Hilton", bowlingTeam: "Visitors", squad, bowlingSquad: bowlers, overs: 1, superOver: 1 }),
      batters({ striker: "s1", nonStriker: "s2" }), bowler({ bowler: "k" }), W(), batters({ striker: "s3" })];
    const said = ballMilestones({ events: [main, [], so], curIn: 2, evs: [W("caught")] });
    ok("no milestone in a super over, not even a hat-trick ball", said.length === 0, said);
  }
  ok("nothing at all when nothing was emitted", ballMilestones({ events: [logOf([])], curIn: 0, evs: [] }).length === 0);
  ok("the reader never throws into the ball path", Array.isArray(ballMilestones({ events: null, curIn: 0, evs: [r(1)] })));

  // Two milestones on one ball: both, in order, after the six.
  const two = on(fortyEight, r(2));
  ok("two on one ball: his fifty, then the side's fifty", two.map((m) => m.type).join() === "fifty,team50", two.map((m) => m.type));
  const q2 = momentQueue({ ballValue: 2, miles: two });
  ok("...both queued, in that order, with no four or six before them", q2.map((c) => c.label).join(" | ") === "FIFTY! | 50!", q2.map((c) => c.label));
  const q6 = momentQueue({ ballValue: 6, miles: on([...fortyEight.slice(0, -1), r(2)], r(6)) });   // 44 and 45, then a six
  ok("...a six that brings up two plays the six first", q6.map((c) => c.label).join(" | ") === "SIX! | FIFTY! | 50!", q6.map((c) => c.label));
  ok("...each its own flash on the board", q6.every((c) => /board-flash-label/.test(html(h(BoardFlash, { event: c, onDone() {} })))));
  ok("...non-blocking when a sheet is about to open", momentQueue({ ballValue: 6, miles: two, modalPending: true }).every((c) => c.noBlur === true));

  // A wicket ball that earns two: his fifth and the hat-trick on one ball,
  // both queued behind the wicket (the engine's wicket path used to keep one).
  const onTwo = [W(), r(1), W(), r(1), W(), W(), r(0), r(0), r(0), r(0), r(0), r(0)];
  const wk = on(onTwo, W("bowled"));
  ok("a wicket ball that earns two: FIFER and HAT-TRICK", wk.map((m) => m.type).join() === "fifer,hattrick", wk.map((m) => m.type));
  const qw = momentQueue({ wicket: { label: "WICKET!", sub: "Out" }, miles: wk, modalPending: true });
  ok("...queued behind the wicket, in order", qw.map((c) => c.label).join(" | ") === "WICKET! | FIFER! | HAT-TRICK!", qw.map((c) => c.label));
  ok("...every one non-blocking (a wicket always opens a sheet)", qw.every((c) => c.noBlur === true));

  // The badge (spec §13): an achievement's cue is the milestone pin, dashed,
  // with the word "Tentative" beside it; the side's marks and the hat-trick
  // ball are nobody's honour and carry none.
  const fifty = buildEventCfg(null, two[0]);
  const flash = html(h(BoardFlash, { event: fifty, onDone() {} }));
  ok("a fifty's flash carries the pin, dashed, and the word Tentative",
     /data-testid="badge-pin"/.test(flash) && /data-tentative="true"/.test(flash) && /stroke-dasharray/.test(flash) && />Tentative</.test(flash), flash);
  ok("...the label is still only its words", /data-testid="board-flash-label"[^>]*>FIFTY!</.test(flash));
  ok("...nothing in it under 12px", [...flash.matchAll(/font-size:\s*(\d+)px/g)].every((m) => Number(m[1]) >= 12));
  ok("...and a screen reader is told it is tentative", momentWords(fifty) === "FIFTY. Batter 1 reaches 50. Tentative", momentWords(fifty));
  ok("the side's fifty carries no badge", !/badge-pin/.test(html(h(BoardFlash, { event: buildEventCfg(null, two[1]), onDone() {} }))));
  const htb = on([r(1), W()], W("caught")).find((m) => m.type === "hattrickball");
  ok("nor does the hat-trick ball, and its words are as they were",
     !!htb && !/badge-pin/.test(html(h(BoardFlash, { event: buildEventCfg(null, htb), onDone() {} })))
     && momentWords(buildEventCfg(null, htb)) === "HAT-TRICK BALL. K Naidoo — two in two", htb && momentWords(buildEventCfg(null, htb)));

  // The live region is set once per ball, every moment in one line (S2): a
  // reader that announces only the latest text loses nothing.
  const { ballWords } = await import("../src/scorer/panels.jsx");
  ok("a ball's moments are said once, in order, the fifty tentative",
     ballWords(q6) === "SIX. Maximum! FIFTY. Batter 1 reaches 50. Tentative. 50. Hilton reach 50", ballWords(q6));
  ok("...one moment is its own words, as it always was", ballWords([buildEventCfg(4, null)]) === "FOUR. Boundary"
     && ballWords([{ label: "NOT OUT: FREE HIT", sub: null }]) === "NOT OUT: FREE HIT");
  ok("...the wicket ball's two after the wicket", ballWords(qw) === "WICKET. Out. FIFER. K Naidoo takes 5 wickets. Tentative. HAT-TRICK. K Naidoo — three in three. Tentative",
     ballWords(qw));

  // An undone ball takes its moments with it (S1): undoLastBall drops the
  // queue, the flash and the line, so a FIFTY! queued behind a FOUR! never
  // plays, or is said, for a ball that is gone. The engine is a component
  // too large to render here; its source is held to it, and the browser walk
  // (smoke-browser-pad-moments) undoes a ball that earned two.
  {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/scorer/engine.jsx", import.meta.url), "utf8");
    const fn = (name) => { const i = src.indexOf(`const ${name}=`); return i < 0 ? "" : src.slice(i, src.indexOf("\n  };", i)); };
    const drop = fn("dropMoments");
    ok("dropMoments empties the queue, the flash and the live region's line",
       /milestoneQRef\.current=\[\]/.test(drop) && /setEventOverlay\(null\)/.test(drop) && /setMoment\(""\)/.test(drop), drop);
    ok("...and Undo calls it when it takes something back", /if\(acted\)dropMoments\(\);/.test(fn("undoAtInnings")) && /undoAtInnings\(curIn\)/.test(src));
    ok("the line is set once per ball (playBall), never by the queue's drain", /setMoment\(ballWords\(q\)\)/.test(fn("playBall"))
       && !/setMoment/.test(fn("onOverlayDone")) && (src.match(/setMoment\(/g) ?? []).length === 2);
  }

}
{
  // The scorer's scorecard: a batter stumped off a wide before he faced a
  // legal ball is out on the card, 0 off 0, as the fold has him.
  const { ScorecardPanel } = await import("../src/scorer/panels.jsx");
  const { deriveInnings, inningsStart, batters, bowler, ball } = await import("@scrbrd/scoring");
  const sq = [{ id: "a1", name: "Opener One" }, { id: "a2", name: "Opener Two" }, { id: "a3", name: "Third Man In" }];
  const inn = deriveInnings([inningsStart({ battingTeam: "Hilton", bowlingTeam: "Visitors", squad: sq, bowlingSquad: [{ id: "k", name: "K Bowler" }], overs: 20 }),
    batters({ striker: "a1", nonStriker: "a2" }), bowler({ bowler: "k" }), ball({ type: "run", value: 0 }),
    ball({ type: "Wd", value: 0, dismissal: "stumped" }), batters({ striker: "a3" })]);
  const card = html(h(ScorecardPanel, { innings: [inn], idx: 0 }));
  ok("the scorecard lists the batter stumped off a wide, 0 off 0, and the fall of the wicket", /Opener One/.test(card) && /st .*b K Bowler/.test(card)
     && /1\/1/.test(card) && inn.batsmen.find((b) => b.id === "a1")?.balls === 1, card.slice(0, 200));
  const inn2 = deriveInnings([inningsStart({ battingTeam: "Hilton", bowlingTeam: "Visitors", squad: sq, bowlingSquad: [{ id: "k", name: "K Bowler" }], overs: 20 }),
    batters({ striker: "a1", nonStriker: "a2" }), bowler({ bowler: "k" }), ball({ type: "Wd", value: 0, dismissal: "stumped" }), batters({ striker: "a3" })]);
  const card2 = html(h(ScorecardPanel, { innings: [inn2], idx: 0 }));
  ok("...also when he is out before facing a legal ball at all", /Opener One/.test(card2) && /st .*b K Bowler/.test(card2)
     && inn2.batsmen.find((b) => b.id === "a1")?.balls === 0);
}

group("It is always black (decision 6)");
for (const th of ["floodlit", "daylight"]) {
  applyTheme(th);
  const o = html(h(Board, PROPS));
  ok(`${th}: the face is board.face`, colourIn(o, T.board.face) && T.board.face === "#0b0e0b");
  ok(`${th}: the figures are board.figure, the marker board.lime`, colourIn(o, T.board.figure) && colourIn(o, T.board.lime));
  // Nothing from the theme reaches it: none of the page's surfaces or inks.
  // (Under lights the page's primary and tertiary inks ARE the board's figure
  // and dim — the same hex, chosen that way — so those two are not a leak.)
  const own = new Set(Object.values(T.board));
  const leaked = [T.surface.canvas, T.surface.raised, T.surface.base, T.content.primary, T.content.secondary, T.content.tertiary]
    .filter((c) => !own.has(c) && colourIn(o, c));
  ok(`${th}: nothing of the ${th} theme is drawn on it`, leaked.length === 0, leaked.join(", "));
}
applyTheme("floodlit");
ok("the figures read on the face", ["figure", "lime", "dim"].every((k) => contrast(T.board[k], T.board.face) >= 4.5));

group("Figures are the mono face, tabular");
ok("the board is set in DM Mono with tabular figures", /font-family:&#x27;DM Mono&#x27;,monospace/.test(out) || /font-family:'DM Mono',monospace/.test(out));
ok("every figure is tabular", (out.match(/font-variant-numeric:tabular-nums/g) ?? []).length >= 6);
ok("the total on the pad takes figure.board, 56 → 72 on a tablet, by class",
   /class="os-board-total"/.test(out) && !/font-size:56px/.test(out));
ok("on a card it is figure.lg, inline", /font-size:32px/.test(html(h(Board, { ...PROPS, size: "card" }))));
ok("nothing on the board is under the 12px floor",
   (out.match(/font-size:(\d+)px/g) ?? []).every((m) => parseInt(m.slice(10), 10) >= 12), (out.match(/font-size:(\d+)px/g) ?? []).join(" "));

group("A figure turns over when its value changes, and not before");
const first = html(h(Figure, { value: 142 }));
ok("the first draw does not flip", !/os-board-flip/.test(first) && /data-turn="0"/.test(first));
const s0 = { shown: 142, turn: 0 };
ok("the same value is the same state (no re-render, no flip)", nextFigure(s0, 142) === s0);
const s1 = nextFigure(s0, 146);
ok("a new value turns it over once", s1.shown === 146 && s1.turn === 1);
ok("...and the next change again", nextFigure(s1, 147).turn === 2);
// The class is what carries the animation; the key change is what replays it.
// Through React's renderer: a figure drawn as its value moves on (`was`)
// takes the state update in render, turns once, and carries the class whose
// animation is the flip. The key changes with the turn, which is what replays
// it on the next change.
const turned = html(h(Figure, { value: 146, was: 142 }));
ok("a figure whose value has moved on turns over, once", /class="os-board-flip"/.test(turned) && /data-turn="1"/.test(turned) && />146</.test(turned));
ok("...and one drawn at the value it had does not", !/os-board-flip/.test(html(h(Figure, { value: 142, was: 142 }))));
ok("the flip is motion.flip, 190ms", T.motion.flip === "190ms");

// ── The moment on the pad: a flash on the board, never over the keys ──
{
  const { BoardFlash, FLASH_MS } = await import("../src/scorer/pad.jsx");
  const { buildEventCfg } = await import("../src/scorer/panels.jsx");
  const four = html(h(BoardFlash, { event: buildEventCfg(4, null), onDone() {} }));
  ok("a four flashes on the board, in words", /data-testid="board-flash"/.test(four) && /FOUR!/.test(four));
  ok("...inside the board's own box, taps passing through", /position:absolute;inset:0;pointer-events:none/.test(four.replace(/\s/g, "")));
  ok("...in lime, the accent for the ball just recorded", four.includes(T.board.lime));
  ok("...hidden from a screen reader here (the pad's live region says it)", /aria-hidden="true"/.test(four));
  ok("the milestone's words survive (HAT-TRICK BALL)", /HAT-TRICK BALL/.test(html(h(BoardFlash, {
    event: buildEventCfg(null, { label: "HAT-TRICK BALL", sub: "two in two", color: "#fff", icon: "sparkles" }), onDone() {} }))));
  ok("nothing at all without a moment", html(h(BoardFlash, { event: null, onDone() {} })) === "");
  ok(`about 600ms at most (${FLASH_MS})`, FLASH_MS > 0 && FLASH_MS <= 600);
}

// ── A wicket the free hit saved is not out, on the board and in words ──
{
  const { BoardFlash } = await import("../src/scorer/pad.jsx");
  const { wicketMomentCfg, momentWords } = await import("../src/scorer/panels.jsx");
  const { deriveInnings, inningsStart, batters, bowler, ball } = await import("@scrbrd/scoring");
  const sq = [{ id: "a1", name: "Opener One" }, { id: "a2", name: "Opener Two" }, { id: "a3", name: "Third Man In" }];
  const start = [inningsStart({ battingTeam: "Hilton", bowlingTeam: "Visitors", squad: sq, bowlingSquad: [{ id: "k", name: "K Bowler" }], overs: 20 }),
    batters({ striker: "a1", nonStriker: "a2" }), bowler({ bowler: "k" }), ball({ type: "Nb", value: 0, nbType: "front_foot" })];
  const before = deriveInnings(start);
  // The engine's own question (confirmWicket): did the fold take a wicket?
  const moment = (w) => { const after = deriveInnings([...start, ball({ type: "W", value: 0, freeHit: true, ...w })]);
    return { after, cfg: wicketMomentCfg(after.wickets > before.wickets) }; };
  ok("a no-ball gives a free hit", before.freeHit === true);

  const saved = moment({ dismissal: "bowled" });
  const flash = html(h(BoardFlash, { event: saved.cfg, onDone() {} }));
  ok("bowled on the free hit: the fold keeps the batter in", saved.after.wickets === 0 && saved.after.ballLog.at(-1)?.freeHitSaved === true);
  ok("...the board says not out, the free hit", /NOT OUT: FREE HIT/.test(flash), flash);
  ok("...and never WICKET!", !/WICKET/i.test(flash) && !/\bOut\b/.test(flash.replace("NOT OUT", "")));
  ok(`...the screen reader hears the same ("${momentWords(saved.cfg)}")`, momentWords(saved.cfg) === "NOT OUT: FREE HIT");
  ok("...in the same lime frame as every moment, no colour of its own", flash.includes(T.board.lime) && saved.cfg.color === undefined);

  const runOut = moment({ dismissal: "run_out", dismissed: "a2" });
  ok("a run out on the free hit stands", runOut.after.wickets === 1);
  ok("...and plays WICKET!, Out", runOut.cfg.label === "WICKET!" && momentWords(runOut.cfg) === "WICKET. Out"
     && /WICKET!/.test(html(h(BoardFlash, { event: runOut.cfg, onDone() {} }))));
  ok("a wicket off a fair ball, no free hit, plays WICKET! as it always did", wicketMomentCfg(true).label === "WICKET!");
}

console.log(`\n${"─".repeat(52)}\nBOARD: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
