/**
 * A player's page (redesign slice 24c, docs/redesign/DESIGN_DIRECTION_SLICES.md §9 "24c · A profile").
 *
 * The words (lib/playerPage.js): his side and role, the monogram (his number, never a photograph), his figures in
 * the reader's voice with the floor kept, his form last innings first with each match to link to, and his skills
 * as the coach's score per skill with nothing totalled. Then, rendered, the two forms of the one component: the
 * page and the 320 panel; "Open his profile" only where the host offers it; the load chip and the skills only where
 * the host gives them; and the shared "You can't see this page" screen, whose words name nobody. Invented names only.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/player-page.test.mjs
 */
import { FIGURE_WORDS, figureLines, formRows, formWords, metricWords, monogramOf, sideWords, skillGroups } from "../src/lib/playerPage.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

group("Who he is, in words");
{
  ok("school, side and role", sideWords({ schoolName: "Kloof High", team: "1XI", role: "batter", batHand: "L" }) === "Kloof High · 1st XI · Left-hand bat",
    sideWords({ schoolName: "Kloof High", team: "1XI", role: "batter", batHand: "L" }));
  ok("an age group keeps its code", sideWords({ team: "U15A", role: "bowler", bowlArm: "R", bowlStyle: "F" }) === "U15A · Right-arm fast",
    sideWords({ team: "U15A", role: "bowler", bowlArm: "R", bowlStyle: "F" }));
  ok("a part the read does not carry is left out", sideWords({ team: "2XI" }) === "2nd XI" && sideWords({}) === "");
  ok("the monogram is his number", JSON.stringify(monogramOf({ squadNo: 7, name: "Tom Bekk" })) === JSON.stringify({ text: "7", number: true }));
  ok("...else his initials, first and last", JSON.stringify(monogramOf({ squadNo: null, name: "Tom van der Bekk" })) === JSON.stringify({ text: "TB", number: false }));
  ok("...and a number that is not one is not drawn as one", monogramOf({ squadNo: "7a", name: "Sam" }).number === false && monogramOf({ name: "" }).text === "?");
}

group("His figures in the reader's voice (slice 18), the floor kept");
{
  const row = { live: true, innings: 14, runs: 412, dismissals: 12, avg: 34.33, ballsFaced: 400, sr: 103, wkts: 3, ballsBowled: 96, runsConceded: 84, econ: 5.25 };
  const f = figureLines(row);
  ok("the batting sentence, with the innings and the balls", /^He has made 412 runs in 14 innings · average 34\.33 · from 400 balls/.test(f?.bat ?? ""), f?.bat);
  ok("the strike rate with its balls", f?.sr === "Strike rate 103.00 · from 400 balls", f?.sr);
  ok("the bowling sentence and the economy with its balls", f?.bowl === "He has taken 3 wickets" && /economy 5\.25 · from 96 balls/.test(f?.econ ?? ""), f);
  const few = figureLines({ live: true, innings: 2, runs: 9, dismissals: 2, avg: 4.5, ballsFaced: 8, sr: 112.5, wkts: 0, ballsBowled: 0 });
  ok("under thirty balls: the count and a guide, not a figure", /8 balls: a guide, not a figure/.test(few?.bat ?? "") && /a guide, not a figure/.test(few?.sr ?? ""), few);
  ok("no bowling: no bowling line", few?.bowl === null);
  ok("a row with no figures (the demonstration's) draws no figures", figureLines({ name: "X" }) === null && figureLines(null) === null);
  const none = figureLines({ live: true, innings: 0, runs: 0, dismissals: 0, ballsFaced: 0, wkts: 0, ballsBowled: 0 });
  ok("no innings yet: neither line, so the page says so", none?.bat === null && none?.bowl === null && FIGURE_WORDS.none === "No innings on record yet");
}

group("His form: last innings first, each with its match");
{
  const inns = [
    { matchId: "m1", innings: 1, startsAt: "2026-10-03T08:00:00Z", runs: 12, ballsFaced: 20, out: true, source: "scored" },
    { matchId: "m2", innings: 1, startsAt: "2026-10-10T08:00:00Z", runs: 40, ballsFaced: null, out: false, source: "scorebook" },
    { matchId: "m3", innings: 1, startsAt: "2026-10-17T08:00:00Z", runs: 0, ballsFaced: 3, out: true, source: "scored" },
    { matchId: "m3", innings: 2, startsAt: "2026-10-17T08:00:00Z", runs: 22, ballsFaced: 19, out: false, source: "scored" },
  ];
  const r = formRows(inns, 3);
  ok("newest first, the second innings of a match before its first", r.map((x) => x.key).join() === "m3:2,m3:1,m2:1", r.map((x) => x.key));
  ok("each row carries its match for the link", r.every((x) => typeof x.matchId === "string" && x.matchId.length > 0));
  ok("the words: off the balls, out or not out", formWords(inns[0]) === "12 off 20, out" && r[0].words === "22 off 19, not out", r.map((x) => x.words));
  ok("a scorebook innings: balls not recorded, never 0", r[2].words === "40 (balls not recorded), not out" && r[2].scorebook === true, r[2]);
  ok("the panel's three, the page's five, none", formRows(inns, 5).length === 4 && formRows([], 5).length === 0 && formRows(null, 3).length === 0);
}

group("His skills: the coach's score per skill, nothing totalled");
{
  ok("a metric in words", metricWords("shotRange") === "Shot range" && metricWords("lineAndLength") === "Line and length" && metricWords("technical") === "Technical");
  const g = skillGroups({ technical: { footwork: 17, timing: 16 }, mental: { composure: 14 }, physical: {} });
  ok("one group per category with a score, in the read's order", g.map((x) => x.label).join() === "Technical,Mental", g);
  ok("each skill its own score", g[0].items.map((s) => `${s.label} ${s.score}`).join() === "Footwork 17,Timing 16");
  ok("no total, mean or overall anywhere in it", !JSON.stringify(g).match(/total|overall|mean|average/i));
  ok("nothing to show for nothing read", skillGroups(null).length === 0);
}

group("Rendered: the page and the panel");
{
  const { createElement: h } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: PlayerPage } = await import("../src/views/profiles/player.jsx");
  const { CantSeePage } = await import("../src/ui/cantSee.jsx");
  const boy = { id: "p-test-1", name: "Sam Okafor-Lee", team: "U15A", school: "s-test", schoolName: "Kloof High", squadNo: 11,
    role: "allrounder", batHand: "R", bowlArm: "L", bowlStyle: "S", fitness: "injured",
    live: true, innings: 6, runs: 140, dismissals: 5, avg: 28, ballsFaced: 160, sr: 87.5, wkts: 4, ballsBowled: 72, runsConceded: 60, econ: 5 };
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, ...rest) => { asked.push(String(u)); return realFetch ? realFetch(u, ...rest) : new Response("{}"); };
  try {
    const page = renderToStaticMarkup(h(PlayerPage, { player: boy, role: "coach", form: "page" }));
    ok("the page form says so", /data-testid="player-page" data-form="page"/.test(page));
    ok("his name, his side and role in words", page.includes("Sam Okafor-Lee") && page.includes("Kloof High · U15A · All-rounder, left-arm spin"));
    ok("the monogram is his number, and there is no photograph", /data-testid="player-page-monogram"[^>]*data-number="true"[^>]*>11</.test(page) && !/<img/i.test(page));
    ok("his figures in the reader's voice", page.includes("He has made 140 runs in 6 innings") && page.includes("He has taken 4 wickets"));
    ok("no skills section for a reader the host gives none", !page.includes("player-page-skills"));
    ok("no fitness word for a reader without the status tier", !page.includes("player-page-fitness") && !/injured/i.test(page));
    ok("no load section when the host gives no mark and nobody may ask", !page.includes("player-page-load"));
    ok("no \"Open his profile\" on his page", !page.includes("player-page-open"));

    const panel = renderToStaticMarkup(h(PlayerPage, { player: boy, role: "coach", form: "panel", onOpenPage: () => {}, onClose: () => {},
      mayReadSkills: true, skills: { technical: { footwork: 15, timing: 12 }, mental: { composure: 18 } },
      load: { restricted: false, chip: { text: "Steady · 14 overs this week", tone: "neutral", mark: false, word: "steady" } } }));
    ok("the panel form, 320 wide", /data-form="panel"/.test(panel) && /max-width:320px/.test(panel));
    ok("\"Open his profile\" where the host offers it, and a close", panel.includes("player-page-open") && panel.includes("Open his profile") && panel.includes("player-page-close"));
    ok("the host's load chip, with the decided sentence", panel.includes("Steady · 14 overs this week") && panel.includes("A guide to a conversation, not a diagnosis."));
    ok("his skills: each score, out of 20, no total or overall", panel.includes("Footwork") && />15</.test(panel) && panel.includes("Composure")
      && !/overall|total/i.test(panel.slice(panel.indexOf("player-page-skills"))));
    const restricted = renderToStaticMarkup(h(PlayerPage, { player: boy, role: "coach", form: "panel", load: { restricted: true, back: null } }));
    ok("a restricted boy: his status line in the chip's place, no load word", restricted.includes("player-page-restricted") && restricted.includes("Restricted")
      && !/steady|rising|spike/i.test(restricted));
    ok("a demonstration writes nothing: no actions without a session", !page.includes("player-page-set-availability") && !page.includes("player-page-edit-profile"));
    ok("signed out, nothing was asked of the server", asked.length === 0, asked);
  } finally { globalThis.fetch = realFetch; }

  const cant = renderToStaticMarkup(h(CantSeePage, { testid: "address-refused" }));
  ok("the can't-see screen: its words, and the walk's testid", cant.includes("You can&#x27;t see this page") && cant.includes('data-testid="address-refused"'), cant);
  ok("...which name nobody and say nothing of whether he exists", !/\b(player|boy|his|he)\b/i.test(cant.replace(/<[^>]+>/g, " ")), cant.replace(/<[^>]+>/g, " "));
}

group("Who opens the short page: a coach of another side at his school (db/250)");
{
  const { onlyLooksUp } = await import("../src/lib/held.js");
  const boy = { id: "b1", school: "kloof", team: "U15A" };
  const as = (...a) => onlyLooksUp(boy, a);
  const coach = (o = {}) => ({ role: "coach", school: "kloof", team: "1XI", ...o });
  ok("the 1XI's coach at his school", as(coach()) === true);
  ok("...not his own side's coach, nor one who coaches both", !as(coach({ team: "U15A" })) && !as(coach(), coach({ team: "U15A" })));
  ok("...not another school's, nor one there for a single match, nor one named to other boys",
    !as(coach({ school: "far" })) && !as(coach({ fixture: "m1" })) && !as(coach({ subjects: ["b2"] })));
  ok("...not a coach who is his parent, or who also directs sport: they open the full page",
    !as(coach(), { role: "guardian", school: "kloof", subjects: ["b1"], liveSubjects: ["b1"] }) && !as(coach(), { role: "directorofsport", school: "kloof" }));
  ok("...and a coach who is another boy's parent still only looks him up", as(coach(), { role: "guardian", school: "kloof", subjects: ["b2"], liveSubjects: ["b2"] }) === true);
  ok("no other role has the door, and a boy on no side has none",
    ["assistantcoach", "teammanager", "fitness", "scorer", "player"].every((role) => !as({ role, school: "kloof", team: "1XI" })) && !onlyLooksUp({ ...boy, team: null }, [coach()]) && !as());
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
