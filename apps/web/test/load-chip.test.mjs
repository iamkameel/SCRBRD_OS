/**
 * The bowlers' load chip (redesign slice 19, docs/redesign/DESIGN_DIRECTION_SLICES.md
 * §4; SCRBRD-110 §2.2): every one of the seven words to its label, tone and
 * mark, an unknown word to nothing, the limit chips at each state and their
 * boundaries, the restricted line, and who a screen asks the load for. Then the
 * chip itself, rendered: a label, never a button, never red, the mark beside
 * the two warning words only. What the reads return is the browser walk's
 * (tools/smoke-browser-cockpit.mjs). Invented names only.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/load-chip.test.mjs
 */
import { readFileSync } from "node:fs";
import { ROLES, SUBJECT_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { LOAD_CHIP, LOAD_SENTENCE, LOAD_WORDS, SQUAD_LOAD_ELSEWHERE, weekCount, dayChip, dayLimitOf, limitChips, loadChipOf, loadChipOfRow, LOAD_NEEDS_STATUS, NO_BOWLING_LOAD, ownDayWords, mayReadLoad, mayReadStatus, loadMarks, trainingLoadOrder, restrictedWords, sideLoadMarks, squadLoadView } from "../src/lib/loadChip.js";
import { LOAD_SENTENCE as COCKPIT_SENTENCE, LOAD_WORDS as COCKPIT_WORDS, panelsOf } from "../src/lib/cockpit.js";
import { NEVER_ON_THE_COCKPIT } from "../src/lib/cockpitNever.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

group("The seven words, one source");
{
  ok("seven, exactly db/60 load_word()'s", JSON.stringify(LOAD_WORDS) === JSON.stringify(["no load", "rested", "too little to say", "light", "steady", "rising", "spike"]));
  ok("the cockpit's words and sentence are the chip's, the same objects", COCKPIT_WORDS === LOAD_WORDS && COCKPIT_SENTENCE === LOAD_SENTENCE);
  ok("the chip table has one row per word and no other", JSON.stringify(Object.keys(LOAD_CHIP)) === JSON.stringify(LOAD_WORDS));
  ok("the decided sentence, word for word", LOAD_SENTENCE === "A guide to a conversation, not a diagnosis.");
}

group("His own day, to him and to his parent (Kameel, 24 Dec 2026)");
{
  const his = (n, m) => ownDayWords(n, m, true), hers = (n, m) => ownDayWords(n, m, false);
  ok("under the limit: the count and the limit, no chip", hers(3, 12).line === "Today: 3 overs. The limit for his age group is 12 in a day." && hers(3, 12).chip === null);
  ok("...to him, 'your'", his(1, 12).line === "Today: 1 over. The limit for your age group is 12 in a day.");
  ok("at it and past it: the coaches' own chip, in the warning tone", JSON.stringify(hers(12, 12).chip) === JSON.stringify(dayChip({ overs: 12, max: 12 })) && hers(13, 12).chip?.text === "Past his limit · 13 of 12");
  ok("...to him, 'At your limit for today' and 'Past your limit'", his(12, 12).chip?.text === "At your limit for today" && his(13, 12).chip?.text === "Past your limit · 13 of 12");
  ok("no limit on record: the count alone", hers(2, null).line === "Today: 2 overs." && hers(2, null).chip === null);
  ok("no ratio, percentage or score in any of it", ![his(3, 12), hers(13, 12)].some((x) => /%|ratio|risk|score/i.test(JSON.stringify(x))) && !/%|ratio|risk|score/i.test(NO_BOWLING_LOAD));
}

group("Every word to its label, tone and mark");
{
  const want = {
    "no load": ["No load", "neutral", false], rested: ["Rested", "neutral", false], "too little to say": ["Too little to say", "neutral", false],
    light: ["Light", "neutral", false], steady: ["Steady", "neutral", false], rising: ["Rising", "warning", true], spike: ["Spike", "warning", true],
  };
  for (const w of LOAD_WORDS) {
    const c = loadChipOf({ word: w, overs: 14 });
    const [label, tone, mark] = want[w];
    ok(`"${w}" → "${label}", ${tone}${mark ? ", with the mark" : ", no mark"}`, c && c.word === w && c.label === label && c.tone === tone && c.mark === mark, c);
    ok(`...its text: "${label} · 14 overs this week"`, c?.text === `${label} · 14 overs this week`, c?.text);
  }
  ok("five neutral, two warning", LOAD_WORDS.filter((w) => LOAD_CHIP[w].tone === "neutral").length === 5
    && LOAD_WORDS.filter((w) => LOAD_CHIP[w].tone === "warning").join() === "rising,spike");
  ok("no chip is ever red: no tone but neutral and warning, and no critical token in the component",
    LOAD_WORDS.every((w) => ["neutral", "warning"].includes(LOAD_CHIP[w].tone))
    && !/critical|rose|red/i.test(readFileSync(new URL("../src/ui/loadChip.jsx", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")));
  ok("the mark only beside the two warning words", LOAD_WORDS.filter((w) => LOAD_CHIP[w].mark).join() === "rising,spike");
}

group("An unknown word draws nothing");
{
  for (const w of [null, undefined, "", "Spike", "SPIKE", " steady", "high", "risk", "__proto__", "toString", "constructor", 1.6, true]) {
    ok(`${JSON.stringify(w) ?? "undefined"} → no chip`, loadChipOf({ word: /** @type {any} */ (w), overs: 3 }) === null);
  }
  ok("no row → no chip", loadChipOf(null) === null && loadChipOf(undefined) === null && loadChipOf({}) === null);
}

group("The count: its boundaries, and '(estimate)' a word");
{
  ok("0 overs", loadChipOf({ word: "no load", overs: 0 })?.text === "No load · 0 overs this week");
  ok("1 over (one, not 'overs')", loadChipOf({ word: "light", overs: 1 })?.text === "Light · 1 over this week");
  ok("2 overs", loadChipOf({ word: "steady", overs: 2 })?.text === "Steady · 2 overs this week");
  ok("a count the read did not give is 0, never 'null' or 'NaN'",
    loadChipOf({ word: "rested", overs: null })?.text === "Rested · 0 overs this week" && loadChipOf({ word: "rested" })?.text === "Rested · 0 overs this week"
    && loadChipOf({ word: "rested", overs: -2 })?.text === "Rested · 0 overs this week" && loadChipOf({ word: "rested", overs: 2.7 })?.text === "Rested · 0 overs this week");
  ok("'(estimate)' stays a word, after the word", loadChipOf({ word: "spike", overs: 9, estimate: true })?.text === "Spike (estimate) · 9 overs this week");
  ok("...and only when the figure is an estimate", !/estimate/.test(loadChipOf({ word: "spike", overs: 9, estimate: false })?.text ?? "x"));
}

group("A bowler with no word the database gives keeps his count, without a chip (review, 9 Dec)");
{
  ok("'14 overs this week', '1 over this week', '0 overs this week'", weekCount(14) === "14 overs this week" && weekCount(1) === "1 over this week" && weekCount(null) === "0 overs this week" && weekCount(-1) === "0 overs this week");
  const tab = readFileSync(new URL("../src/views/cockpit/CoachTab.jsx", import.meta.url), "utf8");
  ok("the Coach tab draws the count where his mark has no chip, and only where his load is shown", /\{!mark \? null : mark\.restricted\s*\? <span/.test(tab) && /: mark\.chip\s*\? <LoadChip chip=\{mark\.chip\}/.test(tab) && /coach-week-count-\$\{r\.id\}`\} style=\{fig\(\)\}>\{weekCount\(r\.overs\)\}/.test(tab));
}

group("From the workload row: a pace bowler's word, never the ratio behind it");
{
  const row = { playerId: "p1", name: "T Bekker", pace: true, overs7d: 14, loadWord: "rising", estimated7d: false, acwr: 1.43, ewmaRatio: 1.38, maxSpell: 6, maxDay: 12 };
  const c = loadChipOfRow(row);
  ok("Rising · 14 overs this week", c?.text === "Rising · 14 overs this week", c);
  ok("...no ratio, no decimal, no limit, no 'monitored' in it", !/\d\.\d|1\.4|ratio|monitor|guideline|risk|injur/i.test(c?.text ?? ""), c?.text);
  ok("a spinner has no chip (no directive, no load to show)", loadChipOfRow({ ...row, pace: false }) === null && loadChipOfRow({ ...row, pace: null }) === null);
  ok("a word the server did not send draws nothing", loadChipOfRow({ ...row, loadWord: null }) === null && loadChipOfRow({ ...row, loadWord: "danger" }) === null);
  ok("every chip's text passes the cockpit's never-list",
    LOAD_WORDS.every((w) => !NEVER_ON_THE_COCKPIT.test(loadChipOf({ word: w, overs: 7, estimate: true })?.text ?? "")));
}

group("The limit chips, in the match: each state and its boundaries");
{
  const t = (o) => limitChips(o).map((c) => `${c.kind}:${c.state}:${c.text}`).join(" | ");
  ok("spell under: 'Spell 4 of 6'", t({ spell: { overs: 4, max: 6 } }) === "spell:under:Spell 4 of 6", t({ spell: { overs: 4, max: 6 } }));
  ok("spell at: 'Spell 6 of 6'", t({ spell: { overs: 6, max: 6 } }) === "spell:at:Spell 6 of 6");
  ok("spell past: 'Spell 7 of 6'", t({ spell: { overs: 7, max: 6 } }) === "spell:past:Spell 7 of 6");
  ok("day, two left: '2 overs left today'", t({ day: { overs: 10, max: 12 } }) === "day:under:2 overs left today", t({ day: { overs: 10, max: 12 } }));
  ok("day, one left: '1 over left today'", t({ day: { overs: 11, max: 12 } }) === "day:under:1 over left today");
  ok("day, none bowled: '12 overs left today'", t({ day: { overs: 0, max: 12 } }) === "day:under:12 overs left today");
  ok("day at: 'At his limit for today'", t({ day: { overs: 12, max: 12 } }) === "day:at:At his limit for today");
  ok("day past by one: 'Past his limit · 13 of 12'", t({ day: { overs: 13, max: 12 } }) === "day:past:Past his limit · 13 of 12");
  ok("both, spell first", t({ spell: { overs: 4, max: 6 }, day: { overs: 10, max: 12 } }) === "spell:under:Spell 4 of 6 | day:under:2 overs left today");
  ok("no figure, no chip: a missing or zero limit, or overs that are not a count",
    limitChips({}).length === 0 && limitChips({ spell: { overs: 4, max: null }, day: { overs: 3, max: null } }).length === 0
    && limitChips({ day: { overs: 3, max: 0 } }).length === 0 && limitChips({ day: { overs: /** @type {any} */ (null), max: 12 } }).length === 0
    && limitChips().length === 0);
  // Kameel, 9 Dec ("Yes, warning tone"): at and past the day's limit, the warning tone and the mark; under it, and every spell, neutral.
  const tone = (o) => limitChips(o).map((c) => `${c.kind}:${c.tone}:${c.mark}`).join(" | ");
  ok("day under: neutral, no mark", tone({ day: { overs: 11, max: 12 } }) === "day:neutral:false");
  ok("day at: warning, with the mark", tone({ day: { overs: 12, max: 12 } }) === "day:warning:true");
  ok("day past: warning, with the mark", tone({ day: { overs: 13, max: 12 } }) === "day:warning:true");
  ok("a spell, under, at or past: neutral", ["4", "6", "7"].every((n) => tone({ spell: { overs: Number(n), max: 6 } }) === "spell:neutral:false"));
  ok("no limit chip is red", limitChips({ spell: { overs: 7, max: 6 }, day: { overs: 13, max: 12 } }).every((c) => ["neutral", "warning"].includes(c.tone)));
  ok("dayChip() is the day's chip limitChips() draws (one spelling, the S2c card's too)",
     JSON.stringify(dayChip({ overs: 13, max: 12 })) === JSON.stringify(limitChips({ day: { overs: 13, max: 12 } })[0]) && dayChip(null) === null && dayChip({ overs: 3, max: null }) === null);
  ok("no limit chip names a reason, a guideline or a diagnosis",
    [limitChips({ spell: { overs: 7, max: 6 }, day: { overs: 13, max: 12 } })].flat().every((c) => !NEVER_ON_THE_COCKPIT.test(c.text) && !/guideline|because|stop/i.test(c.text)));
}

group("The day's limit: the S2c rule, tightest wins");
{
  const doc = (n) => () => n;
  ok("the directive's, for a pace bowler", JSON.stringify(dayLimitOf({ pace: true, maxDay: 12, ageBand: "U15" }, null)) === JSON.stringify({ max: 12, whose: "directive" }));
  ok("a spinner has no directive day", dayLimitOf({ pace: false, maxDay: 12, ageBand: "U15" }, null) === null);
  ok("the competition's, where its conditions name one, for any bowler", JSON.stringify(dayLimitOf({ pace: false, maxDay: null, ageBand: "U15" }, doc(10))) === JSON.stringify({ max: 10, whose: "competition" }));
  ok("both: the lower wins (the competition's 10 under the directive's 12)", JSON.stringify(dayLimitOf({ pace: true, maxDay: 12, ageBand: "U15" }, doc(10))) === JSON.stringify({ max: 10, whose: "competition" }));
  ok("both: the directive's 8 under the competition's 10", JSON.stringify(dayLimitOf({ pace: true, maxDay: 8, ageBand: "U15" }, doc(10))) === JSON.stringify({ max: 8, whose: "directive" }));
  ok("a tie is the directive's", dayLimitOf({ pace: true, maxDay: 10, ageBand: "U15" }, doc(10))?.whose === "directive");
  ok("neither: no limit", dayLimitOf({ pace: true, maxDay: null, ageBand: "U15" }, doc(null)) === null && dayLimitOf({}, null) === null);
  const sig = readFileSync(new URL("../src/lib/signals.js", import.meta.url), "utf8");
  ok("S2c reads the same rule (one function, not two copies)", /dayLimitOf\(d, c\.docDayFor\)/.test(sig) && !/Math\.min\(dir, doc\)/.test(sig));
}

group("A restricted boy: his status line in place of the chip, the status tier only");
{
  const day = (d) => (d === "2026-12-04" ? "Fri 4 Dec" : "—");
  ok("'Restricted · back Fri 4 Dec'", restrictedWords("2026-12-04", day, "Restricted", "2026-12-01") === "Restricted · back Fri 4 Dec");
  ok("no date: 'Restricted', and never a date that is not one", restrictedWords(null, day) === "Restricted" && restrictedWords("nonsense", day) === "Restricted");
}

group("Squad: a restricted boy's status line in place of his chip, from the side's next-fixture readiness (Kameel, 9 Dec)");
{
  const work = [
    { playerId: "a", pace: true, loadWord: "spike", overs7d: 5 },
    { playerId: "b", pace: true, loadWord: "steady", overs7d: 3 },
    { playerId: "c", pace: false, loadWord: "steady", overs7d: 2 },
  ];
  const ready = [{ playerId: "a", clinicallyRestricted: true, returnDate: "2026-12-18" }, { playerId: "b", clinicallyRestricted: false, returnDate: null }];
  const all = () => true;
  const read = (rows, o = {}) => ({ rows, live: true, loading: false, error: null, ...o });
  const inj = (player, rtw) => ({ player, open: true, rtw });
  const day = (d) => (d === "2026-12-18" ? "Fri 18 Dec" : "—");
  const m = sideLoadMarks(work, ready, read([inj("a", "2026-12-18")]), all);
  ok("a restricted boy: his status line and his return date, no chip", m.get("a")?.restricted === true && m.get("a")?.back === "2026-12-18" && !("chip" in (m.get("a") ?? {})));
  ok("...said as 'Restricted · back Fri 18 Dec'", restrictedWords(m.get("a")?.back, day, m.get("a")?.said, "2026-12-01") === "Restricted · back Fri 18 Dec");
  ok("a clear boy: his chip", m.get("b")?.restricted === false && m.get("b")?.chip?.text === "Steady · 3 overs this week");
  ok("a spinner: nothing", !m.has("c"));
  // Kameel, 23 Dec: "Hide on both screens until his injury is closed".
  const fit = ready.map((r) => ({ ...r, clinicallyRestricted: false, returnDate: null }));
  const back = sideLoadMarks(work, fit, read([inj("a", "2026-12-18")]), all).get("a");
  ok("cleared to play, his injury still open: no chip on the mark, and never called restricted", back?.restricted === true && !("chip" in back)
     && restrictedWords(back.back, day, back.said, "2026-12-01") === "Injured · back Fri 18 Dec", back);
  ok("two injuries, one closed (the read sends the open one alone): still hidden; both closed: his chip",
     sideLoadMarks(work, fit, read([{ ...inj("a", "2026-12-01"), open: false }, inj("a", null)]), all).get("a")?.restricted === true
     && sideLoadMarks(work, fit, read([{ ...inj("a", "2026-12-01"), open: false }]), all).get("a")?.chip?.word === "spike");
  ok("Squad and Training say the same of every pace bowler, whatever the readiness adds",
     [read([]), read([inj("a", null)]), read([], { loading: true }), read([], { live: false, error: "unreachable" }), read([], { disabled: "injury_status" })].every((s) =>
       ["a", "b"].every((id) => JSON.stringify(sideLoadMarks(work, fit, s, all).get(id)) === JSON.stringify(loadMarks(work, s, all).get(id)))));
  ok("the status still loading, refused, failed, or Injuries switched off: no boy has a mark",
     [read([], { loading: true }), read([], { live: false }), read([], { live: false, error: "forbidden", status: 403 }), read([], { live: false, error: "unreachable" }), read([], { disabled: "injury_status" })]
       .every((s) => sideLoadMarks(work, ready, s, all).size === 0));
  ok("a boy whose status this reader may not read has no chip", !sideLoadMarks(work, fit, read([]), (w) => w.playerId !== "a").has("a"));
  ok("the readiness not read: the injury status alone decides", sideLoadMarks(work, null, read([inj("a", null)]), all).get("a")?.restricted === true
     && sideLoadMarks(work, null, read([]), all).get("a")?.restricted === false);
  const strip = (x) => x.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const squad = strip(readFileSync(new URL("../src/views/SquadView.jsx", import.meta.url), "utf8"));
  ok("Squad reads readiness for the side's next fixture only under the cockpit's gate for it (side panel, either end)",
     /readLive\("readiness", \{ matchId \}\)/.test(squad) && /const chipsPossible = loadOn && !!nextGate\?\.panels\.side;/.test(squad) && /useSideReadiness\(nextFixture\?\.id \?\? null, chipsPossible\)/.test(squad)
     && /sideLoadMarks\(sideLoad\.rows, sideReady\.rows, statusRead, \(w\) => mayReadStatus\(profile\(\)\?\.assignments, w\)\)/.test(squad));
  // Kameel, 9 Dec ("Hide the chips"): no answer draws no chip and one quiet line. An away week draws its chips
  // (the match-day walk, 16 Dec 2026): the readiness read answers for each side's own boys.
  const v = (o) => squadLoadView({ nextEnd: "home", mayAsk: true, readiness: null, done: false, status: read([]), ...o });
  ok("home, readiness answered: the chips", v({ readiness: [], done: true }) === "chips" && v({ readiness: ready, done: true }) === "chips");
  ok("away, readiness answered: the chips, as at home", v({ nextEnd: "away", readiness: ready, done: true }) === "chips" && v({ nextEnd: "away" }) === "wait");
  ok("away, but the reader's grant does not reach the read: no chip, the line", v({ nextEnd: "away", mayAsk: false }) === "coach-tab");
  ok("home, but the reader's grant does not reach the read: no chip, the line", v({ mayAsk: false }) === "coach-tab");
  ok("home, the read failed: no chip, the line", v({ readiness: null, done: true }) === "coach-tab");
  ok("home, still asking: nothing yet (no chip before his status is known)", v({}) === "wait");
  ok("no next fixture: nothing", v({ nextEnd: null }) === "none");
  ok("the readiness answered, the injury status still asked: nothing yet, so no chip is drawn and then taken away",
     v({ readiness: ready, done: true, status: read([], { loading: true }) }) === "wait" && v({ readiness: ready, done: true, status: read([], { live: false }) }) === "wait");
  ok("the injury status failed, refused, or Injuries off: no chip, and the line that says why",
     [read([], { live: false, error: "unreachable" }), read([], { live: false, error: "forbidden" }), read([], { disabled: "injury_status" })].every((status) => v({ readiness: ready, done: true, status }) === "needs-status"));
  ok("the line is short and points to the Coach tab, with no load word in it", SQUAD_LOAD_ELSEWHERE === "The week's load is on the Coach tab."
     && !LOAD_WORDS.some((w) => SQUAD_LOAD_ELSEWHERE.toLowerCase().includes(w)));
  ok("the week's load is asked only where the readiness is: both wait on chipsPossible", /useSideLoad\(loadSchool, team, chipsPossible\)/.test(squad));
  ok("Squad draws chips only in the 'chips' view", /const marks = loadView==="chips" \? sideLoadMarks\(/.test(squad) && /loadView==="coach-tab"&&/.test(squad));
  ok("...and the fitness-badge stopgap is gone", !/p\.fitness!=="fit"/.test(squad) && !/chipFor/.test(squad));
}

group("Training: an injured boy's status line and no load, and no load before it is known who is injured (Kameel, 21 Dec)");
{
  const work = [
    { playerId: "a", pace: true, loadWord: "spike", overs7d: 5 },
    { playerId: "b", pace: true, loadWord: "steady", overs7d: 3 },
    { playerId: "c", pace: false, loadWord: null, overs7d: 2 },
  ];
  const all = () => true;
  const read = (rows, o = {}) => ({ rows, live: true, loading: false, error: null, ...o });
  const inj = (player, rtw) => ({ player, open: true, rtw });
  const m = loadMarks(work, read([inj("a", "2026-12-18")]), all);
  ok("available: his chip", m.get("b")?.restricted === false && m.get("b")?.chip?.text === "Steady · 3 overs this week");
  ok("injured: his return date, and no chip on the mark at all", m.get("a")?.restricted === true && m.get("a")?.back === "2026-12-18" && !("chip" in (m.get("a") ?? {})));
  ok("a spinner: no chip; injured, his status too", m.get("c")?.restricted === false && m.get("c")?.chip === null
    && loadMarks(work, read([inj("c", null)]), all).get("c")?.restricted === true);
  ok("two open injuries: back when the last ends; one with no date, no date said",
    loadMarks(work, read([inj("a", "2026-12-18"), inj("a", "2026-12-30")]), all).get("a")?.back === "2026-12-30"
    && loadMarks(work, read([inj("a", "2026-12-18"), inj("a", null)]), all).get("a")?.back === null);
  ok("left the injury's school: still no load word beside him", loadMarks(work, read([{ ...inj("a", null), leftSchool: true }]), all).get("a")?.restricted === true);
  {
    const list = [{ playerId: "a", name: "Zulu" }, { playerId: "b", name: "Moyo" }, { playerId: "c", name: "Adams" }, { playerId: "d", name: "Botha" }];
    const o = trainingLoadOrder(list, new Map([["a", { restricted: true, back: null }], ["b", { restricted: false, chip: null }], ["d", { restricted: false, chip: null }]]));
    ok("boys with a load keep the server's order; the injured and the unknown follow by name", o.marks.map((m) => m.r.playerId).join("") === "bdca" && o.shown.length === 2);
  }
  {
    // The server's order with a returning boy first (a spike) and last (steady): the list reads the same.
    const list = (first) => [...(first ? ["r"] : []), "x", "y", ...(first ? [] : ["r"])].map((id) => ({ playerId: id, name: { r: "Naidoo", x: "Zulu", y: "Adams" }[id], pace: true, loadWord: id === "r" ? (first ? "spike" : "steady") : "light", overs7d: 1 }));
    const seq = (first) => { const w = list(first); return trainingLoadOrder(w, loadMarks(w, read([inj("r", null)]), all)); };
    ok("a returning boy stands in the same place whatever his load, and is not in the count to look at",
      seq(true).marks.map((m) => m.r.playerId).join("") === "xyr" && seq(false).marks.map((m) => m.r.playerId).join("") === "xyr" && !seq(true).shown.some((m) => m.r.playerId === "r"));
  }
  ok("nobody injured: every boy known, every pace bowler his chip", loadMarks(work, read([]), all).size === 3);
  ok("still asking, not asked yet, asked again: nobody is marked", loadMarks(work, read([], { loading: true }), all).size === 0
    && loadMarks(work, read([], { live: false }), all).size === 0);
  ok("the read failed, or is switched off: nobody is marked", loadMarks(work, read([], { live: false, error: "unreachable" }), all).size === 0
    && loadMarks(work, read([], { disabled: "injury_status" }), all).size === 0);
  ok("a boy whose status this reader may not read is unknown, not fit", !loadMarks(work, read([]), (w) => w.playerId !== "a").has("a"));
  ok("the line gives no load word and no name", !LOAD_WORDS.some((w) => LOAD_NEEDS_STATUS.toLowerCase().includes(w)));

  const w = { playerId: "p1", school: "hil", team: "U15A" };
  const a = (role, o = {}) => ({ role, school: "hil", team: "U15A", ...o });
  ok("his side's coach and the school's physio may read his status", mayReadStatus([a("coach")], w) && mayReadStatus([a("medical", { team: null })], w));
  ok("...not another side's or another school's coach, nor a single fixture's", !mayReadStatus([a("coach", { team: "U14A" })], w)
    && !mayReadStatus([a("coach", { school: "kes" })], w) && !mayReadStatus([a("coach", { fixture: "m1" })], w));
  ok("a boy in no side: his status is not known, to anybody", !mayReadStatus([a("medical", { team: null })], { ...w, team: null })
    && !mayReadStatus([a("selfaccess", { subjects: ["p1"] })], { ...w, team: null }));
  ok("a pupil his own, never a team-mate's, and nobody's when it names nobody", mayReadStatus([a("selfaccess", { subjects: ["p1"] })], w)
    && !mayReadStatus([a("selfaccess", { subjects: ["p2"] })], w) && !mayReadStatus([a("selfaccess")], w));
  ok("not on the status alone: the server sends no row for an open injury once he may play (an enquiry)", roleGrants("enquiry", "medical.status.read") && !mayReadStatus([a("enquiry", { subjects: ["p1"] })], w));
  ok("every role that reads a load may know whose injury is open", ROLES.filter((r) => roleGrants(r, "player.workload.read")).every((r) => roleGrants(r, "medical.status.read") && roleGrants(r, "medical.nature.read")));
  ok("no role without the status tier, and nobody signed out", ROLES.filter((r) => !roleGrants(r, "medical.status.read")).every((r) => !mayReadStatus([a(r)], w))
    && !mayReadStatus([], w) && !mayReadStatus(null, w));
}

group("Who a screen asks the load for (the chip's gate): one assignment, never a person's own");
{
  const HIL = "hil";
  const a = (role, o = {}) => ({ role, school: HIL, team: "U15A", ...o });
  ok("the side's coach", mayReadLoad([a("coach")], HIL, "U15A"));
  ok("...not another side's coach", !mayReadLoad([a("coach", { team: "U14A" })], HIL, "U15A"));
  ok("...not another school's", !mayReadLoad([a("coach", { school: "kes" })], HIL, "U15A"));
  ok("a school-wide holder of the read covers every side of his school", mayReadLoad([a("medical", { team: null })], HIL, "U15A") === roleGrants("medical", "player.workload.read"));
  ok("never a guardian, a pupil's own access or an enquiry, whatever they grant",
    SUBJECT_SCOPED_ROLES.every((r) => !mayReadLoad([a(r), a(r, { team: null })], HIL, "U15A")));
  ok("...selfaccess grants the read (his own) and still draws no chip on a team-mate's screen", roleGrants("selfaccess", "player.workload.read") && !mayReadLoad([a("selfaccess")], HIL, "U15A"));
  ok("a superadmin with no school gets no chip (Kameel, 9 Dec: accepted)", roleGrants("superadmin", "player.workload.read") && !mayReadLoad([{ role: "superadmin", school: null, team: null }], HIL, "U15A"));
  ok("never a pupil on his side (the player role holds no load read), never a parent", !mayReadLoad([a("player")], HIL, "U15A") && !mayReadLoad([a("guardian", { subjects: ["p1"] })], HIL, "U15A"));
  ok("never an assignment that names a person, or a scorer's single fixture", !mayReadLoad([a("coach", { subjects: ["p1"] })], HIL, "U15A") && !mayReadLoad([a("coach", { fixture: "m1" })], HIL, "U15A"));
  ok("no assignments (a demonstration), no school or no team: nothing asked", !mayReadLoad([], HIL, "U15A") && !mayReadLoad(null, HIL, "U15A") && !mayReadLoad([a("coach")], null, "U15A") && !mayReadLoad([a("coach")], HIL, null));
  // Derived over every role: the chip follows the capability, never a title.
  const wrong = ROLES.filter((r) => mayReadLoad([a(r)], HIL, "U15A") !== (!SUBJECT_SCOPED_ROLES.includes(r) && roleGrants(r, "player.workload.read")));
  ok(`for every role in roles.mjs, a chip exactly when it grants player.workload.read and names nobody (${wrong.length} wrong)`, wrong.length === 0, wrong);
  const noRead = ROLES.filter((r) => !roleGrants(r, "player.workload.read"));
  ok(`a role without the read (${noRead.length} of them, the team manager among them) is asked for nothing`, noRead.length > 0 && noRead.every((r) => !mayReadLoad([a(r)], HIL, "U15A")) && noRead.includes("teammanager"));
  ok("the picker's and the Coach tab's gate is the same capability (panelsOf().load)", ROLES.every((r) => panelsOf(r).load === roleGrants(r, "player.workload.read")));
}

group("Each screen asks for the load only behind its gate");
{
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const src = (p) => strip(readFileSync(new URL(p, import.meta.url), "utf8"));
  const pick = src("../src/views/cockpit/PickSide.jsx");
  ok("the picker: the workload read is asked only when panels.load", /wantsLoad = gate\.panels\.load === true/.test(pick)
    && (pick.match(/readLive\("workload"/g) ?? []).length === 2 && /wantsLoad \? readLive\("workload"/.test(pick) && /if \(!loadAgain \|\| !wantsLoad\) return/.test(pick));
  const squad = src("../src/views/SquadView.jsx");
  ok("Squad: the workload read is in one hook, asked only with a key, and the key only when mayReadLoad",
    (squad.match(/readLive\("workload"/g) ?? []).length === 1 && /if \(!key\) return undefined;/.test(squad)
    && /const key = on && school && team/.test(squad) && /loadOn = signedIn\(\) && mayReadLoad\(/.test(squad) && /useSideLoad\(loadSchool, team, chipsPossible\)/.test(squad));
  const page = src("../src/views/profiles/player.jsx");
  ok("his page: the injury status is asked with the load, and his mark is Squad's", /useReadIf\("injury_status", ask \? \{\} : null\)/.test(page) && /sideLoadMarks\(.*readiness, status, \(w\) => mayReadStatus\(assignments, w\)\)/.test(page));
  const tab = src("../src/views/cockpit/CoachTab.jsx");
  ok("the Coach tab: the week is drawn under panels.load, the limit chips under p.load", /panels\.load && <TheWeek/.test(tab) && /p\.load && inPlay \? \(bowlerDay/.test(tab));
  ok("never drawn on the pad, the public page or the ground display: none imports the chip",
    ["../src/scorer/pad.jsx", "../src/views/matchcentre/spectator.jsx"].every((p) => { try { return !/loadChip/.test(readFileSync(new URL(p, import.meta.url), "utf8")); } catch { return true; } }));
}

group("The chip, rendered: a label, never a button, never colour alone");
{
  const { createElement: h } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { LoadChip, LoadSentence } = await import("../src/ui/loadChip.jsx");
  const html = (c) => renderToStaticMarkup(h(LoadChip, { chip: c, testid: "x" }));
  for (const w of LOAD_WORDS) {
    const out = html(loadChipOf({ word: w, overs: 5 }));
    ok(`"${w}": a span, not a button, no role, no tab stop`, /^<span/.test(out) && !/<button|role=|tabindex/i.test(out), out);
    ok(`...its words in the markup`, out.includes(`${LOAD_CHIP[w].label} · 5 overs this week`));
    ok(`...${LOAD_CHIP[w].mark ? "the mark, hidden from a reader (the word says it)" : "no mark"}`,
      LOAD_CHIP[w].mark ? /<svg[^>]*aria-hidden="true"/.test(out) : !/<svg/.test(out), out);
    ok(`...data-tone="${LOAD_CHIP[w].tone}"`, out.includes(`data-tone="${LOAD_CHIP[w].tone}"`));
    ok("...at 13px, over the 12px floor", /font-size:13px/.test(out));
  }
  ok("no chip, nothing drawn", html(null) === "" && html(loadChipOf({ word: "unknown", overs: 1 })) === "");
  ok("the sentence draws once, as written", renderToStaticMarkup(h(LoadSentence, {})).includes(LOAD_SENTENCE));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
