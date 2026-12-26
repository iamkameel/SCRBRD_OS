/**
 * The talking pad (SCRBRD-043): what it says, and that it can do no harm.
 *
 *   1  a table of every event kind the pad can record, folded by the pad's own
 *      fold, and the words for each; a new kind fails here until somebody
 *      decides what it says
 *   2  undo, a corrected ball, an undo that did not hold, a log replaced
 *   3  no name, whoever is batting, bowling, out, hurt or suspended
 *   4  the voice: our own recordings, fetched once, the newest words over the
 *      old, and a broken or missing one that throws nothing and says why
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
import { tapSound } from "../src/scorer/tapSound.js";
import { SAY_KEY, hush, keepSoundChoice, loadVoice, soundChoice, speakWords, testVoice, voiceState, voiceTrouble, voiceWords } from "../src/scorer/voice.js";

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

group("4. The voice: SCRBRD's own recordings, through the taps' sound");
{
  const table = { "four.": [200, 500], "sixty-two": [800, 600], "for two.": [1500, 400], "one run.": [2000, 500], "this is how it will sound.": [3000, 900], "twelve": [4000, 300], "for one.": [4400, 300] };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let net = "ok", asked = [], started = [], stopped = 0, mode = "allowed", made = 0, /** @type {any} */ phone = null;
  globalThis.fetch = async (url) => {
    asked.push(url.split("/").at(-1));
    if (net === "down") throw new TypeError("no signal");
    if (net === "slow") await wait(300);
    const type = net === "page" ? "text/html" : "x";
    return { ok: true, headers: { get: () => type }, json: async () => table, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  class Sound {
    constructor() { made += 1; phone = this; this.state = "running"; this.born = Date.now(); this.destination = {}; }
    get currentTime() { return mode === "stuck" ? 0 : (Date.now() - this.born) / 1000; }
    resume() { return mode === "held" ? new Promise(() => {}) : Promise.resolve().then(() => { this.state = "running"; }); }
    createGain() { return { context: this, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() { return { frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
    createBufferSource() {
      if (mode === "broken") throw new Error("no");
      return { connect() {}, start: (t, at, ms) => started.push({ t, clip: Object.keys(table).find((k) => Math.abs(table[k][0] / 1000 + 0.105 - at) < 1e-6 && table[k][1] / 1000 === ms) }), stop: () => { stopped += 1; } };
    }
  }
  // The recording: silence, and its opening mark 105 ms in.
  const track = new Float32Array(24000); track[2520] = 0.8;
  let decodes = true;
  globalThis.OfflineAudioContext = class { decodeAudioData(_, yes, no) { if (decodes) yes({ sampleRate: 24000, getChannelData: () => track }); else no(new Error("no")); } };
  const heard = () => { const h = started.map((s) => s.clip); started = []; return h.join(" | "); };
  let told = [];
  const say = async (words, o = {}) => { told = []; speakWords(words, { ...o, onHeard: (yes, why) => told.push([yes, why]) }); await wait(20); };

  hush();
  ok("nothing is fetched until the voice is chosen", voiceState() === "none" && asked.length === 0 && /downloaded once/.test(voiceWords()), voiceWords());
  ok("a browser with no Web Audio: said in words, nothing fetched", (await loadVoice()) === false && /cannot make sounds/.test(voiceWords()) && asked.length === 0, voiceWords());
  globalThis.AudioContext = Sound;

  net = "down";
  ok("no signal the first time: a plain line, and the taps still sound", (await loadVoice({ asked: true })) === false && /could not be downloaded.*tried again by itself.*taps still sound/.test(voiceWords()), voiceWords());
  asked = []; await say("Four. Sixty-two for two.");
  ok("...the next ball says nothing, tells the pad, and does not ask again at once", heard() === "" && told.length === 1 && told[0][0] === false && asked.length === 0, told);
  net = "page"; ok("the app's page in the file's place is not the voice", !(await loadVoice({ asked: true })) && voiceState() === "failed");
  net = "ok"; decodes = false; ok("a browser that cannot play it, in words", !(await loadVoice({ asked: true })) && /could not play the voice/.test(voiceWords()), voiceWords());
  decodes = true; net = "slow"; asked = [];
  const both = [loadVoice({ asked: true }), loadVoice()];
  ok("while it comes: Downloading the voice", voiceState() === "loading" && /^Downloading the voice\./.test(voiceWords()), voiceWords());
  speakWords("One run."); speakWords("Four. Sixty-two for two.");
  ok("one download, however often it is asked for", (await Promise.all(both)).every(Boolean) && asked.sort().join() === "pad.json,pad.mp3", asked);
  await wait(20);
  is("...and the newest words are said as it arrives, not the older", heard(), "four. | sixty-two | for two.");
  ok("then it is ready, and fetched no more", voiceState() === "ready" && (await loadVoice()) && asked.length === 2);

  speakWords("Four. Sixty-two for two."); await wait(5);
  const t = started.map((s) => s.t);
  ok("20 ms inside a sentence, 220 between two", Math.abs(t[1] - t[0] - 0.72) < 1e-6 && Math.abs(t[2] - t[1] - 0.62) < 1e-6, t);
  heard(); stopped = 0; tapSound("wicket"); speakWords("One run."); await wait(5);
  ok("a new ball cuts off every piece of the old", stopped === 3, stopped);
  ok("...on the taps' own sound, once the tap is quiet", made === 1 && started[0].t - phone.currentTime > 0.15 && started[0].t - phone.currentTime < 0.2, started);
  heard(); await wait(550);
  await say("One run."); await wait(550);
  ok("said: no trouble", told.length === 1 && told[0][0] === true && voiceTrouble() === null, told);
  heard();

  const log = [...mid], was = JSON.stringify(log);
  mode = "broken"; let threw = false;
  try { await say(logTalk(pad(log), pad([...log, ...stamp([run(4)])]))); hush(); } catch { threw = true; }
  ok("a sound that throws harms nothing, and says so", !threw && told[0]?.[0] === false && JSON.stringify(log) === was, told);
  mode = "stuck"; let r = await testVoice();
  ok("a sound that never moves, in words", !r.ok && /did not start/.test(r.words) && voiceTrouble() === r.words, r.words);
  mode = "allowed"; heard(); await wait(1100); r = await testVoice();
  ok("the test line, and what to do if nothing was heard", r.ok && heard() === "four. | twelve | for one." && /media volume, not the ringer/.test(r.words) && voiceTrouble() === null, r.words);

  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  ok("off until switched on", soundChoice() === "off");
  keepSoundChoice("voice"); ok("...kept on this phone", soundChoice() === "voice" && store.get(SAY_KEY) === "on");
  keepSoundChoice("taps"); ok("...the taps alone", soundChoice() === "taps");
  keepSoundChoice("off"); ok("...and off leaves nothing behind", soundChoice() === "off" && store.size === 0);
  globalThis.localStorage = { getItem() { throw new Error("private"); }, setItem() { throw new Error("private"); }, removeItem() { throw new Error("private"); } };
  threw = false; try { keepSoundChoice("voice"); ok("a private window reads off", soundChoice() === "off"); } catch { threw = true; }
  ok("...and throws nothing", !threw);
}

console.log(`\n${"─".repeat(52)}\nBALL TALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
