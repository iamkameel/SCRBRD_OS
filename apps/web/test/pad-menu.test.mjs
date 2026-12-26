/**
 * The pad's "⋯" menu, ordered by what happened (redesign slice 22, DESIGN_DIRECTION_SLICES §7).
 *
 * padMenuGroups() is one pure function of the innings state; this lists what it holds in each state the design
 * names (first innings, chase, super over, stopped, a declaration format, Practice) and a few the pad has since
 * (a fixture, a Pilot Match, a suspension). Then it holds engine.jsx to it: every item the model can offer has a
 * handler, and each handler is the very code the item had before the regrouping, pinned by text, so moving an
 * item cannot change what it does or what it writes.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/pad-menu.test.mjs
 */
import { readFileSync } from "node:fs";
import { undoWords } from "../src/scorer/prompts.js";
import { PAD_MENU_GROUPS, padMenuGroups } from "../src/scorer/padMenuModel.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

/** "Group: id id · Group: id" — the menu as a line a person can read. */
const listOf = (s) => padMenuGroups(s).map((g) => `${g.title}: ${g.items.map((i) => i.id).join(" ")}`).join(" · ");
const itemOf = (s, id) => padMenuGroups(s).flatMap((g) => g.items).find((i) => i.id === id);

const inn = (over = {}) => ({ runs: 87, wickets: 3, complete: false, sealed: false, freeHits: true, ...over });
const base = { inn: inn(), superOver: false, stopped: false, practice: false, pilot: false, fixture: true, bookFlagged: false,
  keeper: "S Naidoo", offStrike: "B Cole", suspensions: 0, basic: true, pro: false, basicHint: "One tap a ball.",
  say: { on: false, trouble: null } };
const PHONE = "This phone: pad-basic-scoring pad-pro-mode pad-say pad-display";
const FIELD = "On the field: pad-changed-ends pad-retire-hurt pad-keeper pad-not-boundary pad-penalty pad-short-run pad-suspend";

group("The groups, in the design's order");
{
  ok("On the field, The innings, This match, This phone", PAD_MENU_GROUPS.join() === "On the field,The innings,This match,This phone");
  ok("...and every state keeps that order", padMenuGroups(base).map((g) => g.title).join() === PAD_MENU_GROUPS.join());
}

group("First innings of a fixture");
{
  ok("the field first, the innings, the captains, then this phone",
     listOf(base) === `${FIELD} · The innings: pad-play-stopped pad-drinks revise-innings pad-side · This match: pad-captains · ${PHONE}`, listOf(base));
  ok("...the keeper by name", itemOf(base, "pad-keeper").hint === "S Naidoo is keeping. The gloves can change hands at any time.");
  ok("...with none named, the question", itemOf({ ...base, keeper: null }, "pad-keeper").hint === "Who is keeping wicket? A stumping is his alone.");
  ok("...the two ways of scoring are switches, Basic on", itemOf(base, "pad-basic-scoring").checked === true && itemOf(base, "pad-pro-mode").checked === false);
  ok("...Basic Scoring's hint is the pad's own", itemOf(base, "pad-basic-scoring").hint === "One tap a ball.");
  ok("...Say each ball is a switch, off", itemOf(base, "pad-say").checked === false && !itemOf(base, "pad-say").disabled);
  ok("...on when it is on", itemOf({ ...base, say: { on: true, trouble: null } }, "pad-say").checked === true);
  const coming = itemOf({ ...base, say: { on: true, trouble: "Downloading the voice." } }, "pad-say");
  ok("...on while the voice is still coming, and says so: never greyed out", !coming.disabled && coming.checked === true && coming.hint === "Downloading the voice.");
  ok("...and the demo has none", !itemOf({ ...base, demo: true }, "pad-say"));
  ok("...Display and feel is an action, not a switch", itemOf(base, "pad-display").checked === undefined);
}

group("Batters changed ends");
{
  const i = itemOf(base, "pad-changed-ends");
  ok("the menu says who it puts on strike, and that one short comes here too", i?.hint.startsWith("Puts B Cole on strike.") && /one short/.test(i.hint), i?.hint);
  ok("...not with an end empty, nor once the innings is over",
     !itemOf({ ...base, offStrike: null }, "pad-changed-ends") && !itemOf({ ...base, inn: inn({ complete: true }) }, "pad-changed-ends"));
  ok("undo says what it is", undoWords({ kind: "batters", striker: "b", nonStriker: "a" }, { ballLog: [{}], batsmen: [] }) === "the change of ends"
     && undoWords({ kind: "batters", striker: "b", nonStriker: "a" }, { ballLog: [], batsmen: [{ id: "a", name: "A One" }, { id: "b", name: "B Two" }] }) === "B Two and A One in");
}

group("The umpire's over, and a side that isn't eleven");
{
  ok("neither of his words is on the menu until the Laws would take it", !itemOf(base, "pad-umpire-over") && !itemOf(base, "pad-one-more"));
  ok("The umpire called over, mid-over", itemOf({ ...base, overCall: true }, "pad-umpire-over")?.label === "The umpire called over");
  ok("...first in The innings: On the field stays whole on a small phone", padMenuGroups({ ...base, overCall: true })[1].items[0].id === "pad-umpire-over"
     && padMenuGroups({ ...base, overCall: true })[0].items.length === padMenuGroups(base)[0].items.length);
  ok("One more ball in this over, once it has closed", itemOf({ ...base, oneMoreBall: true }, "pad-one-more")?.label === "One more ball in this over");
  ok("the side says how many it is, until the innings is confirmed", itemOf({ ...base, inn: inn({ sideSize: 10 }) }, "pad-side")?.hint === "10 are batting. Say how many, and who is absent."
     && !!itemOf({ ...base, inn: inn({ complete: true }) }, "pad-side") && !itemOf({ ...base, inn: inn({ complete: true, sealed: true }) }, "pad-side"));
  ok("undo says what each was", undoWords({ kind: "over_call", call: "over" }, {}) === "the umpire calling over"
     && undoWords({ kind: "over_call", call: "one_more" }, {}) === "the umpire's one more ball"
     && undoWords({ kind: "batting_side", last: true }, {}) === "no more batters" && undoWords({ kind: "batting_side", size: 10 }, {}) === "how many are batting");
}

group("The chase");
{
  // The pad's chase is an ordinary innings to the menu: the same items, Revise asks the target in its sheet.
  const s = { ...base, inn: inn({ runs: 12, wickets: 0 }) };
  ok("the same items as the first innings", listOf(s) === listOf(base), listOf(s));
  ok("...Revise is offered, for the overs or the target", itemOf(s, "revise-innings").disabled === false);
}

group("A super over");
{
  const s = { ...base, superOver: true };
  ok("no stoppage, no drinks, no declaration; Revise stays, with its reason",
     listOf(s) === `${FIELD} · The innings: revise-innings · This match: pad-captains · ${PHONE}`, listOf(s));
  ok("...Revise is disabled, and says why", itemOf(s, "revise-innings").disabled === true
     && itemOf(s, "revise-innings").hint === "A super over is not shortened. If it cannot be finished, it is left incomplete.");
}

group("Play stopped");
{
  const s = { ...base, stopped: true };
  ok("Resume play in place of Play stopped, and no drinks",
     listOf(s) === `${FIELD} · The innings: pad-play-resume revise-innings pad-side · This match: pad-captains · ${PHONE}`, listOf(s));
}

group("A declaration format (no free hits)");
{
  const s = { ...base, inn: inn({ freeHits: false }) };
  ok("Declare the innings, last in The innings",
     listOf(s) === `${FIELD} · The innings: pad-play-stopped pad-drinks revise-innings pad-side pad-declare · This match: pad-captains · ${PHONE}`, listOf(s));
  ok("...at the score now", itemOf(s, "pad-declare").hint === "The captain closes the innings at 87 for 3.");
  ok("...not once the innings is over", !itemOf({ ...s, inn: inn({ freeHits: false, complete: true }) }, "pad-declare"));
}

group("A Practice match");
{
  const s = { ...base, fixture: false, practice: true };
  ok("Weather and Save the scorecard under This match, no captains",
     listOf(s) === `${FIELD} · The innings: pad-play-stopped pad-drinks revise-innings pad-side · This match: pad-practice-weather pad-practice-save · ${PHONE}`, listOf(s));
  const p = { ...s, pilot: true };
  ok("...a Pilot Match has no drinks", !itemOf(p, "pad-drinks") && !!itemOf(p, "pad-play-stopped"));
}

group("The check book, and nothing set up yet");
{
  const s = { ...base, fixture: false };
  ok("the check book's pad has no This match", listOf(s) === `${FIELD} · The innings: pad-play-stopped pad-drinks revise-innings pad-side · ${PHONE}`, listOf(s));
  const none = { ...base, inn: null, keeper: null };
  ok("before an innings: no keeper, no stoppage; Revise and the field's acts stay",
     listOf(none) === "On the field: pad-retire-hurt pad-not-boundary pad-penalty pad-short-run pad-suspend · The innings: revise-innings · This match: pad-captains · " + PHONE, listOf(none));
}

group("A suspension, and the books flagged");
{
  const s = { ...base, suspensions: 1, bookFlagged: true };
  ok("the Umpires' report, last on the field", padMenuGroups(s)[0].items.at(-1).id === "pad-suspend-report");
  ok("...Drinks says the differences come up", itemOf(s, "pad-drinks").hint.startsWith("Marks the drinks break. The differences left for the umpires come up"));
}

group("Labels and hints are the ones the menu always had");
{
  const all = padMenuGroups({ ...base, suspensions: 1, inn: inn({ freeHits: false }) }).flatMap((g) => g.items)
    .concat(padMenuGroups({ ...base, stopped: true, practice: true }).flatMap((g) => g.items));
  const words = Object.fromEntries(all.map((i) => [i.id, i.label]));
  ok("each label, word for word", JSON.stringify(words) === JSON.stringify({
    "pad-changed-ends": "Batters changed ends", "pad-retire-hurt": "Batter retired hurt", "pad-keeper": "Change keeper", "pad-not-boundary": "Runs, not a boundary",
    "pad-penalty": "Penalty runs", "pad-short-run": "Deliberate short running", "pad-suspend": "Umpire suspended the bowler",
    "pad-suspend-report": "Umpires' report", "pad-play-stopped": "Play stopped", "pad-drinks": "Drinks",
    "revise-innings": "Revise overs or target", "pad-side": "Not eleven batting?", "pad-declare": "Declare the innings", "pad-captains": "Captains today",
    "pad-basic-scoring": "Basic Scoring", "pad-pro-mode": "Pro mode — full capture", "pad-say": "Say each ball", "pad-display": "Display and feel",
    "pad-play-resume": "Resume play", "pad-practice-weather": "Weather", "pad-practice-save": "Save the scorecard",
  }), words);
}

group("engine.jsx: every item has its handler, and each handler is the one it had");
{
  const src = readFileSync(new URL("../src/scorer/engine.jsx", import.meta.url), "utf8");
  const at = src.indexOf("<PadMenu>{close=>{");
  const body = src.slice(at, src.indexOf("}}</PadMenu>", at));
  ok("the change of ends is the two at the crease, swapped", /const changeEnds=\(\)=>\{[\s\S]{0,120}battersEvent\(\{striker:inn\.nonStriker,nonStriker:inn\.striker\}\);\s*if\(asks\(ev\)\)return;\s*emit\(ev\);/.test(src));
  ok("the menu is drawn from padMenuGroups()", at > 0 && /padMenuGroups\(\{/.test(body));
  // The handlers as they stood on main (0f228ce9) before the regrouping, and the one new row.
  const HANDLERS = {
    "pad-basic-scoring": "{toggleBasic();close();}",
    "pad-pro-mode": '{setUiMode(m=>m==="pro"?"focus":"pro");setActiveTab("score");close();}',
    "pad-captains": '{close();setModal("captains");}',
    "pad-play-stopped": '{close();setModal("stop");}',
    "pad-drinks": "{close();markDrinks();}",
    "pad-play-resume": '{close();setModal("resume");}',
    "revise-innings": '{close();setModal("revise");}',
    "pad-declare": '{close();setModal("declare");}',
    "pad-penalty": '{close();setModal("penalty");}',
    "pad-short-run": '{close();setModal("shortRun");}',
    "pad-changed-ends": "{close();changeEnds();}",
    "pad-umpire-over": "{close();umpireAsk(calls.over);}",
    "pad-one-more": "{close();umpireAsk(calls.oneMore);}",
    "pad-side": '{close();setModal("side");}',
    "pad-not-boundary": '{close();if(guardReady())setModal("notBoundary");}',
    "pad-suspend": '{close();setModal("suspend");}',
    "pad-retire-hurt": '{close();setModal("retire");}',
    "pad-keeper": '{close();setModal("keeper");}',
    "pad-suspend-report": '{close();setModal("suspendReport");}',
    "pad-practice-weather": '{close();setModal("practiceWeather");}',
    "pad-practice-save": "{close();saveScorecard();}",
    "pad-say": 'talk.choose(talk.on?"taps":"voice",inn)',
    "pad-display": '{close();setModal("display");}',
    "demo-start-again": "{close();onStartAgain?.();}",
    "opening-back": "{close();askOpeningBack();}",
    "open-handover": '{close();setModal("handover");}',
  };
  for (const [id, h] of Object.entries(HANDLERS)) ok(`${id}: ${h}`, body.includes(`"${id}":()=>${h},`));
  const offered = new Set(Object.keys(HANDLERS));
  const keys = [...body.matchAll(/^\s*"([a-z-]+)":\(\)=>/gm)].map((m) => m[1]);
  ok("...and no handler beyond them", keys.length === offered.size && keys.every((k) => offered.has(k)), keys);
  ok("the Display and feel sheet records nothing: it only closes", /modal==="display"\)return <DisplaySheet onClose=\{\(\)=>setModal\(null\)\}\/>/.test(src));
}

console.log(`\n${"─".repeat(52)}\nPAD MENU: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
