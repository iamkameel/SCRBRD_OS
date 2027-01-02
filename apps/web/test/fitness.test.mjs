/** Fitness tests in words (lib/fitness.js, db/268): what is typed, what is kept, what is said. */
import { typedAs, byTest, changeWords, figureWords, fitnessRefusal, lineHeights, noBox, readFigure, testName } from "../src/lib/fitness.js";
import { NO_RESULTS, asFitness, asFitnessKind, asSheetBoy, recorderLine } from "../src/lib/fitness.js";
import { readFileSync, readdirSync } from "node:fs";

let pass = 0, fail = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [extra] */
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`  ${cond ? "✓" : "✗"} ${name}${cond ? "" : ` ${JSON.stringify(extra)}`}`); };
const s10 = { unit: "s", label: "10 m sprint", lowest: 1.4, highest: 5, step: 0.01 }, beep = { unit: "level", label: "Beep test", lowest: 1, highest: 21.16, mostShuttles: 16 };
const run = { unit: "clock", label: "2 km run", lowest: 330, highest: 1500 }, jump = { unit: "cm", label: "Standing long jump", lowest: 50, highest: 350 }, grip = { unit: "kg", label: "Grip strength", lowest: 3, highest: 90 };
const v = (/** @type {any} */ k, /** @type {string} */ t) => /** @type {any} */ (readFigure(k, t)).value;

ok("seconds, with a point or a comma", v(s10, "1.82") === 1.82 && v(s10, " 1,82 ") === 1.82 && v(s10, "1.8") === 1.8 && v(s10, "2") === 2);
ok("level 9 shuttle 2 is not level 9 shuttle 20, and 12.1 is not 12.10", v(beep, "9.2") === 9.02 && v(beep, "12.10") === 12.1 && v(beep, "12.1") === 12.01 && v(beep, "9") === 9);
ok("...and each is said as it was typed", ["9.2", "12.10", "12.1", "9"].every((t) => typedAs(beep, v(beep, t)) === t && figureWords(beep, v(beep, t)) === `Level ${t}`));
ok("a shuttle no level has is not one", v(beep, "9.17") === undefined);
ok("minutes and seconds, three ways", ["7.45", "7:45", "7,45"].every((t) => v(run, t) === 465) && figureWords(run, 465) === "7 min 45 s" && typedAs(run, 465) === "7.45" && figureWords(run, 425) === "7 min 05 s");
ok("...and nothing that could be read two ways", ["7.5", "7", "465", "7.75"].every((t) => /like 7\.45/.test(/** @type {any} */ (readFigure(run, t)).problem)));
ok("centimetres are whole, kilograms to one place", v(jump, "212") === 212 && v(jump, "212.0") === 212 && /whole number/.test(/** @type {any} */ (readFigure(jump, "212.5")).problem) && v(grip, "31.5") === 31.5 && figureWords(grip, 31) === "31 kg" && /after the point/.test(/** @type {any} */ (readFigure(grip, "31.55")).problem));
ok("a figure out of reach is asked about, in its own words", /18\.20 s can't be right/.test(/** @type {any} */ (readFigure(s10, "18.2")).problem));
ok("nothing else is a figure", ["", " ", "-1.8", "1.8.2", "fast", "1e1", "١"].every((t) => "problem" in readFigure(s10, t)));

/** @param {any} p */
const r = (p) => ({ id: "x", kind: "sprint_10m", label: "10 m sprint", unit: "s", side: null, lowerIsOn: true, putRightOn: null, ...p });
ok("quicker than in March", changeWords(r({ on: "2026-09-02", value: 1.82 }), r({ on: "2026-03-02", value: 1.9 })) === "0.08 s quicker than in March");
ok("slower, and the year when it is another", changeWords(r({ on: "2026-09-02", value: 1.9 }), r({ on: "2025-11-02", value: 1.88 })) === "0.02 s slower than in November 2025");
const up = (/** @type {number[]} */ v, /** @type {boolean} */ lowerIsOn) => lineHeights(v.map((value) => r({ value, lowerIsOn }))).map((x) => Math.round(x * 100) / 100).join(" ");
ok("the line climbs as a sprint gets quicker, and dips where he was slower", up([2.02, 1.96, 1.91], true) === "0 0.55 1" && up([10.94, 10.71, 10.8], true) === "0 1 0.61");
ok("...and as a jump gets longer; all the same is level", up([196, 201, 207], false) === "0 0.45 1" && up([33, 33], false) === "0.5 0.5" && up([1.9, 1.9], true) === "0.5 0.5");
ok("the day, in one month", changeWords(r({ on: "2026-09-22", value: 1.9 }), r({ on: "2026-09-02", value: 1.9 })) === "The same as on 2 September");
ok("a level is not taken away from a level", changeWords(r({ kind: "beep", unit: "level", on: "2026-09-02", value: 9.02 }), r({ kind: "beep", unit: "level", on: "2026-03-02", value: 8.04 })) === "It was 8.4 in March");
ok("further, higher, more, by the clock", changeWords(r({ kind: "long_jump", unit: "cm", on: "2026-09-02", value: 210 }), r({ kind: "long_jump", unit: "cm", on: "2026-03-02", value: 206 })) === "4 cm further than in March"
  && changeWords(r({ kind: "vertical_jump", unit: "cm", on: "2026-09-02", value: 40 }), r({ on: "2026-03-02", value: 42 })) === "2 cm lower than in March"
  && changeWords(r({ kind: "grip", unit: "kg", on: "2026-09-02", value: 31.5 }), r({ on: "2026-03-02", value: 30 })) === "1.5 kg more than in March"
  && changeWords(r({ kind: "run_2km", unit: "clock", on: "2026-09-02", value: 465 }), r({ on: "2026-03-02", value: 540 })) === "1 min 15 s quicker than in March"
  && changeWords(r({ kind: "run_2km", unit: "clock", on: "2026-09-02", value: 465 }), r({ on: "2026-03-02", value: 477 })) === "12 s quicker than in March");

const rows = [r({ id: "a", on: "2026-03-02", value: 1.9 }), r({ id: "b", on: "2026-09-02", value: 1.82 }), r({ id: "c", kind: "hop", label: "Single-leg hop", unit: "cm", side: "left", on: "2026-09-02", value: 150 }), r({ id: "d", kind: "hop", label: "Single-leg hop", unit: "cm", side: "right", on: "2026-09-02", value: 155 })];
const g = byTest(rows);
ok("each test on its own, a leg at a time, its last result first", g.map((x) => `${x.name}:${x.all.length}:${x.last.id}:${x.before?.id ?? "-"}`).join(" ") === "10 m sprint:2:b:a Single-leg hop, left:1:c:- Single-leg hop, right:1:d:-", g);
ok("a test's name", testName({ label: "Grip strength", side: "right" }) === "Grip strength, right");

ok("no box without a yes, and none for a boy who is out; a yes comes first", noBox({ yes: false, adult: false, out: true }) === "His parent hasn't said yes yet" && noBox({ yes: false, adult: true, out: false }) === "He hasn't said yes yet" && noBox({ yes: true, adult: false, out: true }) === "He's out" && noBox({ yes: true, adult: false, out: false }) === null);
ok("each refusal says nothing was saved; no answer does not", ["not_permitted", "switched_off", "no_yes", "he_is_out", "already_changed", "out_of_range", "not_yet", "too_long_ago", "odd"].every((code) => /Nothing was saved/.test(fitnessRefusal({ status: 409, code }))) && /may not be saved/.test(fitnessRefusal(new Error("x"))));
ok("who records is said, and when nobody can", /physio or the fitness coach/.test(recorderLine({ recorderHere: true })) && /doesn't have/.test(recorderLine({ recorderHere: false })));
ok("nothing yet, to each reader", /You haven't/.test(NO_RESULTS(true)) && /He hasn't/.test(NO_RESULTS(false)));

const here = asFitness({ player_id: "p", school_id: "s", mine: false, yes: true, adult: false, may_record: true, recorder_here: true, id: null, kind: null, label: null, unit: null, lower_is_on: null, side: null, tested_on: null, value: null, put_right_on: null });
ok("a boy with none is a row with no result in it", here.playerId === "p" && here.result === null && here.yes && here.mayRecord && here.recorderHere);
const one = asFitness({ player_id: "p", mine: true, yes: true, id: "t", kind: "beep", label: "Beep test", unit: "level", lower_is_on: false, side: null, tested_on: "2026-09-02", value: 9.02, put_right_on: "2026-09-03" });
ok("one with one", one.mine && one.result?.id === "t" && one.result.on === "2026-09-02" && one.result.value === 9.02 && one.result.putRightOn === "2026-09-03");
ok("the sheet's boy carries whether he is out and nothing of why", Object.keys(asSheetBoy({ player_id: "p", school_id: "s", full_name: "A Boy", yes: true, adult: false, is_out: true, done: [{ id: "t", side: null, value: 1.9, putRight: false }] })).sort().join() === "adult,done,id,name,out,schoolId,yes");
ok("a kind's limits come with it", asFitnessKind({ code: "beep", label: "Beep test", unit: "level", per_side: false, lower_is_on: false, lowest: 1, highest: 21.16, step: 0.01, most_shuttles: 16 }).mostShuttles === 16);

const src = (/** @type {string} */ p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const drawn = [src("lib/fitness.js"), src("views/fitnesssheet.jsx"), src("views/family/fitness.jsx")].join("\n").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
ok("no screen of it marks a boy, or sets him beside another", !/\b(average|percentile|rank(ed|ing)?|poor|worse|better|best|personal best|improve|decline|below|above)\b/i.test(drawn), drawn.match(/\b(average|percentile|rank(ed|ing)?|poor|worse|better|best|improve|decline|below|above)\b/i)?.[0]);
ok("...and none uses red for a figure", !/rose|critical/i.test(src("views/family/fitness.jsx")));

const words = src("views/healthconsent.jsx");
ok("the consent's words and its version moved together, and only the one sentence", /HEALTH_CONSENT_VERSION = "health-monitoring-2027-01"/.test(words)
  && words.includes("He reads his own. You always see his fitness tests. You see the rest when the physio or his coach chooses to share it with you.")
  && words.includes("The physio, his coach and the fitness coach read it; the director of sport only when he asks, and every read is on the record."));
const root = new URL("../src/", import.meta.url);
const says = readdirSync(root, { recursive: true }).map(String).filter((p) => /\.jsx?$/.test(p) && /fitness_tests|fitness_sheet|fitness_kinds|capacity_test|lib\/fitness\.js|["/]fitness(sheet)?\.jsx"/.test(readFileSync(new URL(p, root), "utf8"))).sort();
ok("only these files know of them: no captain's view, no comparing, no selection, no rating, no notice", says.join(" ") === "lib/live.js views/SquadView.jsx views/family/childfile.jsx views/family/fitness.jsx views/family/pupil.jsx views/fitnesssheet.jsx views/profiles/boyPage.jsx", says);

console.log(`\nFITNESS WORDS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
