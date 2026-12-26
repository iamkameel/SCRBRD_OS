/**
 * The talking pad (SCRBRD-043): what it says, and that it can do no harm.
 *
 *   1  a table of every event kind the pad can record, folded by the pad's own
 *      fold, and the words for each; a new kind fails here until somebody
 *      decides what it says
 *   2  undo, a corrected ball, an undo that did not hold, a log replaced
 *   3  no name, whoever is batting, bowling, out, hurt or suspended
 *   4  the voice: the phone's own or none, the newest words over the old, and
 *      a broken or missing one that throws nothing and records nothing
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/ball-talk.test.mjs
 */
import {
  KIND, OVER_CALL, UMPIRES_COUNT, ball, batters, battingSide, bowler, bowlerSuspended, drinks, inningsStart, keeper, notInOverDelivery, overCall, penalty,
  playResumed, playStopped, retire, revision, shortRunning, voidEvent, sealInnings,
} from "@scrbrd/scoring";
import { withoutEvents } from "@scrbrd/sync";
import { SILENT_KINDS, ballTalk, logTalk, numberWords, scoreWords } from "../src/scorer/ballTalk.js";
import { foldPad } from "../src/scorer/penalty.js";
import { SAY_KEY, VOICE_KEY, hush, keepSoundChoice, localVoice, onVoices, soundChoice, primeVoice, speakWords, testVoice, voiceTrouble, voiceWords } from "../src/scorer/voice.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);
const is = (n, got, want) => ok(`${n}: ${want}`, got === want, got);

const NAMES = ["Quagga Alpha", "Quagga Bravo", "Quagga Charlie", "Quagga Delta", "Quagga Echo"];
const [A, B, C, D, BOWLER] = NAMES, E = BOWLER;
let n = 0;
const stamp = (evs) => evs.flat().map((e) => ({ ...e, innings: e.innings ?? 0, id: e.id ?? `e${++n}` }));
const open = (over = {}) => stamp([inningsStart({ battingTeam: "Side One", bowlingTeam: "Side Two", teamKey: "one", bowlingTeamKey: "two",
  squad: NAMES, bowlingSquad: NAMES, overs: 20, ...over }), batters({ striker: A, nonStriker: B }), bowler({ bowler: BOWLER })]);
const run = (value = 0, o = {}) => ball({ type: "run", value, striker: A, nonStriker: B, bowler: BOWLER, ...o });
const wicket = (o = {}) => ball({ type: "W", value: 0, dismissal: "bowled", striker: A, nonStriker: B, bowler: BOWLER, ...o });
/** A pad: the log and its fold. */
const pad = (log, ctx = {}) => ({ events: [log], innings: foldPad([log], ctx) });
/** What the pad says when `evs` are appended to `log`. */
const after = (log, evs, ctx) => { const next = [...log, ...stamp([evs])]; return logTalk(pad(log, ctx), pad(next, ctx)); };

// 58 for 2 after 9.2 overs or so: a start every row can stand on.
const at58 = (() => {
  const log = open();
  const add = (...e) => log.push(...stamp(e));
  add(wicket()); add(batters({ striker: C }));
  add(wicket({ striker: C })); add(batters({ striker: D }));
  for (let i = 0; i < 9; i++) add(run(6));
  add(run(4));
  return log;   // 12 legal balls: the over is done
})();
const mid = [...at58, ...stamp([bowler({ bowler: BOWLER }), run(0)])];   // 2.1 overs, 58 for 2

group("0. Figures, as they are said");
{
  for (const [v, w] of [[0, "nought"], [7, "seven"], [13, "thirteen"], [20, "twenty"], [62, "sixty-two"], [100, "one hundred"],
    [104, "one hundred and four"], [342, "three hundred and forty-two"], [1000, "one thousand"], [1050, "one thousand and fifty"]]) is(String(v), numberWords(v), w);
  is("the start of an innings", scoreWords({ runs: 0, wickets: 0 }), "nought for nought");
  is("runs first, never wickets first", scoreWords(pad(mid).innings[0]), "fifty-eight for two");
}

group("1. Every kind of event the pad records");
{
  const noBall = (o = {}) => ball({ type: "Nb", value: 0, nbType: "front_foot", striker: A, nonStriker: B, bowler: BOWLER, ...o });
  const extra = (type, value = 0, o = {}) => ball({ type, value, striker: A, nonStriker: B, bowler: BOWLER, ...o });
  const ROWS = [
    ["a dot ball", run(0), "Dot ball. Fifty-eight for two."],
    ["a single", run(1), "One run. Fifty-nine for two."],
    ["three", run(3), "Three runs. Sixty-one for two."],
    ["a four", run(4), "Four. Sixty-two for two."],
    ["a six", run(6), "Six. Sixty-four for two."],
    ["four, all run", run(4, { boundary: false }), "Four runs, not a boundary. Sixty-two for two."],
    ["a wide", extra("Wd"), "Wide. Fifty-nine for two."],
    ["a wide and two", extra("Wd", 2), "Wide, and two runs. Sixty-one for two."],
    ["a no-ball, and the free hit", noBall(), "No-ball. Free hit. Fifty-nine for two."],
    ["a no-ball hit for four", noBall({ value: 4 }), "No-ball, and four runs. Free hit. Sixty-three for two."],
    ["a no-ball and a bye", noBall({ value: 1, nbRuns: "byes" }), "No-ball, and one bye. Free hit. Sixty for two."],
    ["a no-ball and leg-byes", noBall({ value: 2, nbRuns: "leg_byes" }), "No-ball, and two leg byes. Free hit. Sixty-one for two."],
    ["a no-ball that gives none", noBall({ nbType: "height" }), "No-ball. Fifty-nine for two."],
    ["two byes", extra("B", 2), "Two byes. Sixty for two."],
    ["a leg-bye", extra("LB", 1), "One leg bye. Fifty-nine for two."],
    ["a wicket", wicket({ striker: D }), "Wicket. Fifty-eight for three."],
    ["a run out after one run", wicket({ dismissal: "run_out", value: 1, dismissed: B }), "Wicket, and one run. Fifty-nine for three."],
    ["a stumping off a wide", extra("Wd", 0, { dismissal: "stumped" }), "Wide. Wicket. Fifty-nine for three."],
    ["a run out off a no-ball", noBall({ dismissal: "run_out", value: 1 }), "No-ball, and one run. Wicket. Free hit. Sixty for three."],
    ["short running", shortRunning(run(2)), "No runs. Five penalty runs to the fielding side. Fifty-eight for two."],
    ["a ball not in the over", notInOverDelivery(run(1), "obstructing_batter"),
      "One run. Not one of the over. Five penalty runs to the batting side. Sixty-four for two."],
    ["five to the batting side", penalty({ reason: null }), "Five penalty runs to the batting side. Sixty-three for two."],
    ["five to the fielding side", penalty({ toBattingTeam: false }), "Five penalty runs to the fielding side. Fifty-eight for two."],
    ["retired hurt, and not that he is hurt", retire({ batter: A, reason: "hurt" }), "Batter retired. Fifty-eight for two."],
    ["retired out", retire({ batter: A, reason: "out" }), "Wicket. Fifty-eight for three."],
    ["timed out", retire({ batter: C, reason: "timed_out" }), "Wicket. Fifty-eight for three."],
    ["play stopped", playStopped({ reason: "rain" }), "Play stopped. Fifty-eight for two."],
    ["drinks", drinks(), "Drinks. Fifty-eight for two."],
    ["the overs cut, and a target", revision({ overs: 15, target: 120 }), "Now fifteen overs. Target one hundred and twenty. Fifty-eight for two."],
    ["the umpires' par", revision({ par: 90 }), "Par ninety. Fifty-eight for two."],
    ["the keeper", keeper({ keeper: C }), null],
    ["a bowler suspended", bowlerSuspended({ bowler: BOWLER, reason: "deliberate_no_ball" }), null],
    ["a bowler", bowler({ bowler: D, reason: "injury" }), null],
    ["the umpire calls over early, and not \"end of over\" too", overCall({ call: OVER_CALL.OVER, bowler: BOWLER }), "The umpire called over. Fifty-eight for two."],
    ["how many are batting", battingSide({ size: 10 }), null],
    ["...and who is absent is never said", battingSide({ size: 10, absent: [E] }), null],
    ["an innings opened", inningsStart({ battingTeam: "x", bowlingTeam: "y" }), null],
  ];
  const seen = new Set();
  for (const [name, evs, want] of ROWS) { for (const e of [evs].flat()) seen.add(e.kind); is(name, after(mid, evs), want); }
  is("a batter in after a wicket", after([...mid, ...stamp([wicket({ striker: D })])], batters({ striker: C })), null);
  seen.add(KIND.BATTERS);
  const wet = [...mid, ...stamp([playStopped({ reason: "rain" })])];
  is("play resumed, with the umpires' overs", after(wet, [revision({ overs: 12 }), playResumed({})]), "Now twelve overs. Play resumed. Fifty-eight for two.");
  seen.add(KIND.PLAY_RESUMED);
  is("a declaration", after(mid, sealInnings(pad(mid).innings[0], "declared")), "Innings declared. Fifty-eight for two.");
  seen.add(KIND.INNINGS_END); seen.add(KIND.VOID);   // a void is an undo: part 2
  // An imported card is never the pad's own act; every other kind is in the table.
  const missing = Object.values(KIND).filter((k) => !seen.has(k) && k !== KIND.INNINGS_SUMMARY);
  ok("no kind is left out of the table", missing.length === 0, missing);
  ok("...and each silent kind is one the scoring package has", [...SILENT_KINDS].every((k) => Object.values(KIND).includes(k)));

  const noFree = { conditions: { "format.free_hit": false } };
  is("no free hit where the conditions give none", after(mid, noBall(), noFree), "No-ball. Fifty-nine for two.");
  const onFree = [...mid, ...stamp([noBall()])];
  is("bowled off a free hit", after(onFree, wicket({ freeHit: true, striker: D })), "Not out, free hit. Fifty-nine for two.");
  is("a wide off a free hit: it is still to come", after(onFree, extra("Wd")), "Wide. Free hit. Sixty for two.");

  const five = [...mid, ...stamp([run(0), run(0), run(0), run(0)])];
  is("the end of an over", after(five, run(4)), "Four. End of over. Sixty-two for two.");
  is("...not on a wide after five", after(five, extra("Wd")), "Wide. Fifty-nine for two.");
  const short = open({ overs: 1 });
  const fiveOfOne = [...short, ...stamp([run(1), run(0), run(0), run(0), run(0)])];
  is("the end of an innings, and not the over too", after(fiveOfOne, run(4)), "Four. End of innings. Five for nought.");
  const over = [...fiveOfOne, ...stamp([run(4)])];
  is("...closed on the review sheet", after(over, sealInnings(pad(over).innings[0])), "Innings closed. Five for nought.");
  const chase = open({ target: 5 });
  is("a chase won off a no-ball: no free hit to come", after([...chase, ...stamp([run(4)])], noBall()), "No-ball. End of innings. Five for nought.");
  ok("nothing recorded, nothing said", ballTalk(pad(mid).innings[0], pad(mid).innings[0], []) === null);
}

group("The umpire's over (Law 17.5), and nobody left to bat (Law 13.4)");
{
  const oneMore = overCall({ call: OVER_CALL.ONE_MORE, bowler: BOWLER });
  const seventh = (value = 0, o = {}) => run(value, { notInOver: UMPIRES_COUNT, ...o });
  const six = [...mid, ...stamp([run(0), run(0), run(0), run(0), run(0)])];
  is("one more ball is to come", after(six, oneMore), "One more ball in this over. Fifty-eight for two.");
  const open7 = [...six, ...stamp([oneMore])];
  is("the seventh ball ends the over, and is no offence", after(open7, seventh(4)), "Four. End of over. Sixty-two for two.");
  is("...a wicket off it", after(open7, wicket({ striker: D, notInOver: UMPIRES_COUNT })), "Wicket. End of over. Fifty-eight for three.");
  is("...a wide leaves it to come", after(open7, ball({ type: "Wd", value: 0, striker: A, nonStriker: B, bowler: BOWLER })), "Wide. Fifty-nine for two.");
  is("...or he thinks better of it", after(open7, overCall({ call: OVER_CALL.OVER, bowler: BOWLER })), "The umpire called over. Fifty-eight for two.");
  is("his word undone", logTalk(pad(open7), pad(six)), "Undone. Fifty-eight for two.");
  // The next over after a five-ball one still ends on its sixth ball.
  const called = [...mid, ...stamp([overCall({ call: OVER_CALL.OVER, bowler: BOWLER }), bowler({ bowler: D }), run(0), run(0), run(0), run(0), run(0)])];
  is("the over after a short one ends on its sixth", after(called, run(1)), "One run. End of over. Fifty-nine for two.");

  const last = open({ overs: 1 });
  const fiveOfOne = [...last, ...stamp([run(1), run(0), run(0), run(0), run(0)])];
  is("the last over, called early", after(fiveOfOne, overCall({ call: OVER_CALL.OVER, bowler: BOWLER })), "The umpire called over. End of innings. One for nought.");
  const sixOfOne = [...fiveOfOne, ...stamp([run(0)])];
  is("one more ball in the last over", after(sixOfOne, oneMore), "One more ball in this over. One for nought.");
  is("...and the innings ends on it", after([...sixOfOne, ...stamp([oneMore])], seventh(2)), "Two runs. End of innings. Three for nought.");

  const down = [...mid, ...stamp([wicket({ striker: D })])];
  is("nobody left to come in", after(down, battingSide({ last: true, absent: [E] })), "No more batters. End of innings. Fifty-eight all out.");
  is("fewer batting than it took: that ends it", after(down, battingSide({ size: 4 })), "End of innings. Fifty-eight all out.");
  const out = [...down, ...stamp([battingSide({ size: 4 })])];
  is("...and another batter to come opens it again", after(out, battingSide({ size: 5 })), "The innings goes on. Fifty-eight for three.");
}

group("All out is said as all out");
{
  const spare = Array.from({ length: 11 }, (_, i) => `Quagga ${i}`);
  let log = stamp([inningsStart({ battingTeam: "Side One", bowlingTeam: "Side Two", squad: spare, bowlingSquad: spare, overs: 20 }),
    batters({ striker: spare[0], nonStriker: spare[10] }), bowler({ bowler: "b" })]);
  let said = null;
  for (let i = 0; i < 10; i++) {
    const w = [wicket({ striker: spare[i] })];
    said = after(log, w); log = [...log, ...stamp([w])];
    if (i < 9) log.push(...stamp([batters({ striker: spare[i + 1] }), ...((i + 1) % 6 ? [] : [bowler({ bowler: "c" })])]));
  }
  is("the tenth wicket", said, "Wicket. End of innings. Nought all out.");
}

group("2. Undo, a correction, and a log that is not the scorer's");
{
  const four = [...mid, ...stamp([run(4)])];
  const target = four.at(-1);
  is("undo: the ball cut from the log", logTalk(pad(four), pad(mid)), "Undone. Fifty-eight for two.");
  const voided = [...four, ...stamp([voidEvent({ target: target.id })])];
  is("undo: a void, once the ball has been sent", logTalk(pad(four), pad(voided)), "Undone. Fifty-eight for two.");
  const dot = voided.filter((e) => e.kind === KIND.BALL).at(-2);
  const twice = [...voided, ...stamp([voidEvent({ target: dot.id })])];
  is("undo twice: each said from the book", logTalk(pad(voided), pad(twice)), "Undone. Fifty-eight for two.");
  const three = [...twice, ...stamp([voidEvent({ target: twice.filter((e) => e.kind === KIND.BOWLER).at(-1).id })])];
  is("undoing a bowler: no name", logTalk(pad(twice), pad(three)), "Undone. Fifty-eight for two.");
  is("a wicket undone", logTalk(pad([...mid, ...stamp([wicket()])]), pad(mid)), "Undone. Fifty-eight for two.");
  is("the undo that did not hold", logTalk(pad(mid), pad(four), "back"), "The undo did not hold, the ball is back. Sixty-two for two.");

  const six = mid.find((e) => e.kind === KIND.BALL && e.value === 6);
  const [without] = withoutEvents([mid], [six.id]);
  is("an earlier ball taken out", logTalk(pad(mid), pad(without)), "Corrected. Fifty-two for two.");
  is("...and recorded again at the end", logTalk(pad(mid), pad([...without, { ...six, id: "again" }])), "Corrected. Fifty-eight for two.");
  is("...or put back where it was: never read as a new ball", logTalk(pad(without), pad(mid)), "Corrected. Fifty-eight for two.");
  ok("the same log says nothing", logTalk(pad(mid), pad([...mid])) === null);
  // Before the innings is set up there is no fold to speak from.
  ok("no innings, nothing said", logTalk({ events: [[]], innings: [null] }, { events: [stamp([run(1)])], innings: [null] }) === null);

  // The second innings: its own score, not the first's.
  const both = (second) => { const events = [mid, second]; return { events, innings: foldPad(events, {}) }; };
  const s2 = open({ target: 59 }).map((e) => ({ ...e, innings: 1 }));
  is("the second innings' own score", logTalk(both(s2), both([...s2, { ...run(2), innings: 1, id: "s2" }])), "Two runs. Two for nought.");
}

group("3. No name, ever");
{
  const heard = [];
  const acts = [run(1), run(4), wicket({ striker: D, fielder: C, dismissal: "caught" }), wicket({ dismissal: "run_out", dismissed: B, fielder: C }),
    retire({ batter: A, reason: "hurt" }), retire({ batter: A, reason: "out" }), keeper({ keeper: C }), bowler({ bowler: C, reason: "injury" }),
    bowlerSuspended({ bowler: BOWLER, reason: "deliberate_no_ball" }), playStopped({ reason: "other", note: `${A} was hurt` }),
    battingSide({ size: 4, absent: [E] }), overCall({ call: OVER_CALL.OVER, bowler: BOWLER })];
  for (const a of acts) {
    const next = [...mid, ...stamp([a])];
    heard.push(logTalk(pad(mid), pad(next)), logTalk(pad(next), pad(mid)), logTalk(pad(mid), pad(next), "back"));
  }
  const words = heard.filter(Boolean).join(" ");
  ok("not a batter, a bowler, a fielder, a side or a note", !/quagga|side one|side two|alpha|bravo|charlie|delta|echo/i.test(words), words);
  ok("...nor how he got out, nor that anyone is hurt or suspended", !/hurt|injur|caught|bowled|run out|timed|suspend|stump|absent/i.test(words), words);
}

group("4. The voice: this phone's own, or none");
{
  const V = (lang, localService = true, name = lang) => ({ lang, localService, name, voiceURI: name });
  let voices = [], calls = [], speaking = false, broken = null;
  const synth = {
    getVoices: () => { if (broken === "voices") throw new Error("no"); return voices; },
    speak: (u) => { if (broken === "speak") throw new Error("no"); calls.push(["speak", u.text, u.voice?.name]); speaking = true; },
    cancel: () => { if (broken === "cancel") throw new Error("no"); calls.push(["cancel"]); speaking = false; },
    get speaking() { return speaking; }, pending: false,
  };
  globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  ok("a browser with no speech at all", localVoice() === null && speakWords("Four.") === false);
  hush(); onVoices(() => {})();
  globalThis.speechSynthesis = synth;

  voices = [V("en-US"), V("en-GB"), V("en-ZA"), V("af-ZA")];
  is("South African first", localVoice().name, "en-ZA");
  voices = [V("en-US"), V("en_GB")];
  is("...then British, as Android spells it", localVoice().name, "en_GB");
  voices = [V("de-DE"), V("en-AU")];
  is("...then any English", localVoice().name, "en-AU");
  voices = [V("en-ZA", false), V("en-GB", null), V("en-US", true, "English US network"), V("af-ZA"), V("enm")];
  ok("a network voice is never one, whatever it is called", localVoice() === null);
  ok("...and with no other, nothing is said", speakWords("Four.") === false && calls.length === 0);

  voices = [V("en-ZA")];
  ok("it speaks in that voice", speakWords("Four.") && calls.at(-1).join() === "speak,Four.,en-ZA");
  calls = [];
  speakWords("One run."); speakWords("Two runs.");
  ok("a new ball cuts off the old words", calls.map((c) => c.slice(0, 2).join(" ")).join() === "cancel,speak One run.,cancel,speak Two runs.", calls);

  const log = [...mid], was = JSON.stringify(log);
  for (const b of ["voices", "speak", "cancel"]) {
    broken = b; speaking = true;
    let threw = false, said = true;
    try { said = speakWords(logTalk(pad(log), pad([...log, ...stamp([run(4)])]))); hush(); } catch { threw = true; }
    ok(`a voice broken at "${b}" throws nothing and says so`, !threw && said === false);
  }
  ok("...and the log is untouched", JSON.stringify(log) === was);
  broken = null;

  // A silent phone is found out, and says why in words.
  const say = synth.speak;
  const answers = (how) => { synth.speak = (u) => { say(u); setTimeout(() => how(u), 1); }; };
  answers((u) => { u.onstart(); u.onend(); });
  let r = await testVoice();
  ok("the test line is said, and the voice named", r.ok && r.words === "Said it, in en-ZA. Heard nothing? Turn up the media volume, not the ringer." && calls.at(-1)[1] === "Four. Twelve for one.", r.words);
  answers((u) => u.onerror({ error: "not-allowed" }));
  r = await testVoice();
  ok("the browser's refusal, in words", !r.ok && /would not let this page speak/.test(r.words) && voiceTrouble() === r.words, r.words);
  answers((u) => u.onerror({ error: "interrupted" }));
  const before = voiceTrouble(); let told = null;
  speakWords("One run.", { onHeard: (y) => { told = y; } }); await new Promise((d) => setTimeout(d, 10));
  ok("words cut off by the next ball are no fault", told === null && voiceTrouble() === before);
  answers(() => {});
  calls = []; speaking = false;
  r = await testVoice();
  ok("never begins: stopped, asked once more, then said so in words", !r.ok && /never began to speak/.test(r.words) && voiceTrouble() === r.words
     && calls.map((c) => c[0]).join() === "speak,cancel,speak", JSON.stringify([r.words, calls]));
  let tries = 0;
  answers((u) => { tries += 1; if (tries === 2) u.onstart(); });
  calls = []; speaking = false;
  r = await testVoice();
  ok("begins only on the second try: said, and no trouble left", r.ok && tries === 2 && voiceTrouble() === null, r.words);
  // A phone stuck: it says it is speaking, and drops everything until it is cancelled with a pause after it.
  let stuckTill = Infinity; const cancel = synth.cancel;
  synth.cancel = () => { cancel(); stuckTill = Date.now() + 100; };
  synth.speak = (u) => { say(u); if (Date.now() >= stuckTill) setTimeout(() => u.onstart(), 1); };
  calls = []; speaking = true; stuckTill = Infinity;
  r = await testVoice();
  ok("stuck, and deaf to a word straight after a cancel: it comes back by itself", r.ok, JSON.stringify(calls));
  synth.cancel = cancel;
  // Fast balls: each cuts off the last, nobody is told the phone is silent, and no old ball is said again.
  answers(() => {}); calls = []; speaking = false; const alarms = [];
  for (const w of ["One run.", "Two runs.", "Three runs."]) { speakWords(w, { onHeard: (y) => alarms.push([w, y]) }); await new Promise((d) => setTimeout(d, 900)); }
  answers((u) => { setTimeout(() => u.onstart(), 1); });
  speakWords("Four.", { onHeard: (y) => alarms.push(["Four.", y]) }); await new Promise((d) => setTimeout(d, 3200));
  ok("fast balls cut off the old words, with no false alarm", JSON.stringify(alarms) === '[["Four.",true]]' && calls.filter((c) => c[0] === "speak").length === 4, JSON.stringify([alarms, calls]));
  hush();
  // Listed is not downloaded: the next own voice is tried, and the one that spoke is remembered.
  {
    const kept = new Map(), was = voices;
    globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
    voices = [V("en-US", true, "English US network"), V("en-AU", true, "AU"), V("en-GB", true, "GB"), V("en-ZA", true, "ZA"), V("en-GB", false, "Cloud GB")];
    const works = (...names) => { synth.speak = (u) => { say(u); setTimeout(() => (names.includes(u.voice.name) ? u.onstart() : u.voice.name === "GB" ? u.onerror({ error: "voice-unavailable" }) : 0), 1); }; };
    const asked = () => calls.filter((c) => c[0] === "speak").map((c) => c[2]).join();
    works("GB"); calls = []; speaking = false;
    r = await testVoice();
    ok("South African never begins: British is tried, and says so", r.ok && asked() === "ZA,GB" && /^Said it, in GB\./.test(r.words), JSON.stringify([asked(), r.words]));
    ok("...remembered on this device, and first next time", kept.get(VOICE_KEY) === "GB" && localVoice().name === "GB");
    calls = []; await testVoice(); ok("...so the next ball is said at once", asked() === "GB", asked());
    works("AU"); calls = []; await testVoice(); const one = asked(); calls = []; await testVoice();
    ok("two that fail: the third is reached on the next ball, never a network voice", one === "GB,AU" || (one === "GB,ZA" && asked() === "AU"), `${one} / ${asked()}`);
    ok("...and it is the one kept", kept.get(VOICE_KEY) === "AU" && localVoice().name === "AU", kept.get(VOICE_KEY));
    works(); calls = []; r = await testVoice();
    ok("none of them speaks: said in words", !r.ok && voiceTrouble() === r.words, r.words);
    delete globalThis.localStorage; voices = was;
  }
  // The first touch: an iPhone's empty word, which is never something to cut off; nobody else gets one.
  const as = (userAgent) => Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent, maxTouchPoints: 5 } });
  synth.speak = say; calls = []; speaking = false;
  as("Mozilla/5.0 (Linux; Android 14; SM-S918B) Chrome/140"); primeVoice();
  ok("no empty word on Android", calls.length === 0);
  as("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)"); primeVoice(); speakWords("Four.");
  ok("an iPhone is primed, and the primer still going is not cut off", calls.map((c) => c.slice(0, 2).join(":")).join() === "speak:,speak:Four.", JSON.stringify(calls));
  hush();
  synth.speak = say;
  voices = []; setTimeout(() => { voices = [V("en-ZA")]; }, 300); answers((u) => u.onstart());
  ok("voices that arrive late are waited for", (await testVoice()).ok);
  synth.speak = say;
  voices = [V("en-GB", false)];
  ok("only a network voice: never used, and said so", /over the internet, and SCRBRD never sends/.test(voiceWords()) && !(await testVoice()).ok);
  voices = [V("de-DE")];
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Mozilla/5.0 (Linux; Android 14; SM-S918B) Chrome/140" } });
  ok("no English voice on an Android phone: what to do", voiceWords() === "Your phone has no English voice of its own. Add one in Settings, General management, Text-to-speech.", voiceWords());
  delete globalThis.speechSynthesis;
  ok("a window inside another app, with no speech at all: what to do, and the taps carry on", voiceWords() === "This window can't speak. Open SCRBRD in Chrome to hear the words. The taps still sound here."
     && (await testVoice()).words === voiceWords(), voiceWords());
  globalThis.speechSynthesis = synth;
  voices = [V("en-ZA")];

  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  ok("off until switched on", soundChoice() === "off");
  keepSoundChoice("voice"); ok("...kept on this phone", soundChoice() === "voice" && store.get(SAY_KEY) === "on");
  keepSoundChoice("taps"); ok("...the taps alone", soundChoice() === "taps");
  keepSoundChoice("off"); ok("...and off leaves nothing behind", soundChoice() === "off" && store.size === 0);
  globalThis.localStorage = { getItem() { throw new Error("private"); }, setItem() { throw new Error("private"); }, removeItem() { throw new Error("private"); } };
  let threw = false; try { keepSoundChoice("voice"); ok("a private window reads off", soundChoice() === "off"); } catch { threw = true; }
  ok("...and throws nothing", !threw);
}

console.log(`\n${"─".repeat(52)}\nBALL TALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
