/**
 * The pad's recorded voice (SCRBRD-043): every line it can say has its
 * recordings, joined from as few as may be, and none of them is a name.
 *
 *   1  everything ballTalk and logTalk say, each kind with every figure it can
 *      hold, against the table of recordings the phone downloads
 *   2  the pieces, and how few
 *   3  the list and the file agree; no word in it but the pad's own
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/voice-clips.test.mjs
 */
import { readFile, stat } from "node:fs/promises";
import {
  INNINGS_END_REASON, KIND, OVER_CALL, UMPIRES_COUNT, ball, battingSide, drinks, overCall, penalty, playResumed, playStopped, retire, revision, voidEvent,
} from "@scrbrd/scoring";
import { SILENT_KINDS, ballTalk, logTalk } from "../src/scorer/ballTalk.js";
import { clipsFor } from "../src/scorer/voiceClips.js";
import { CLIPS } from "../../../tools/pad-voice/clips.mjs";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);

const VOICE = new URL("../src/scorer/voice/", import.meta.url);
const table = JSON.parse(await readFile(new URL("pad.json", VOICE), "utf8"));

/** The clips said one after another, as words again. A number that ends a sentence has no full stop of its own. */
const spoken = (sentences) => sentences.map((s) => s.join(" ").replace(/\.?$/, ".")).join(" ");
const missing = new Set(), kinds = new Set();
let lines = 0, most = { n: 0, of: "" };
/** One line: every word of it recorded, in order, and nothing else. */
const said = (words) => {
  if (!words) return;
  lines += 1;
  const clips = clipsFor(words, table);
  if (spoken(clips) !== words.toLowerCase()) { missing.add(words); return; }
  for (const s of clips) if (s.length > most.n) most = { n: s.length, of: s.join(" | ") };
};
const inn = (o = {}) => ({ runs: 62, wickets: 2, balls: 9, complete: false, freeHit: false, ballLog: [], ...o });
let id = 0;
/** What is said when `evs` take the fold from `before` to `after`. */
const talk = (evs, before, after) => {
  const list = [evs].flat().map((e) => ({ innings: 0, id: `v${++id}`, ...e }));
  for (const e of list) kinds.add(e.kind);
  const at = inn(after);
  if (after?.saved) at.ballLog = list.map((e) => ({ id: e.id, freeHitSaved: true }));
  said(ballTalk(inn(before), at, list));
};
const d = (type, value, o = {}) => ball({ type, value, striker: "a", nonStriker: "b", bowler: "c", ...o });

group("1. Everything the pad can say has its recordings");
{
  // The score: 0 to 999 runs, 0 to 10 wickets, and all out.
  for (let runs = 0; runs <= 999; runs++) {
    for (let wickets = 0; wickets <= 10; wickets++) talk(d("run", 1), {}, { runs, wickets });
    talk(d("W", 0, { dismissal: "bowled" }), {}, { runs, wickets: 10, complete: true, endReason: INNINGS_END_REASON.ALL_OUT });
  }
  for (const runs of [1000, 1001, 1050, 1107, 2342, 12000]) talk(d("run", 1), {}, { runs, wickets: 11 });

  // Every ball, with more runs on it than the pad has keys for, and everything that can follow it.
  const wicket = { dismissal: "run_out" };
  for (let v = 0; v <= 12; v++) {
    for (const after of [{}, { freeHit: true }, { balls: 12 }, { complete: true, balls: 12 }, { saved: true }]) {
      for (const o of [{}, { boundary: false }, { notInOver: "obstructing_batter" }, { notInOver: UMPIRES_COUNT }]) talk(d("run", v, o), {}, after);
      for (const type of ["B", "LB"]) talk(d(type, v), {}, after);
      for (const w of [{}, wicket]) {
        talk(d("Wd", v, w), {}, after);
        for (const nbRuns of [undefined, "byes", "leg_byes"]) talk(d("Nb", v, { nbType: "front_foot", nbRuns, ...w }), {}, after);
      }
      talk(d("W", v, wicket), {}, after);
      talk([d("run", v), penalty({ toBattingTeam: false, reason: "short_running" })], {}, after);
    }
  }
  for (const toBattingTeam of [true, false]) for (const runs of [undefined, 5, 10]) talk(penalty({ runs, toBattingTeam }), {}, {});

  // The umpires' figures: overs, a target, a par.
  for (let n = 1; n <= 200; n++) talk(revision({ overs: n }), {}, {});
  for (let n = 0; n <= 1200; n++) { talk(revision({ target: n }), {}, {}); talk(revision({ par: n }), {}, {}); }
  talk([revision({ overs: 12, target: 120, par: 90 }), playResumed({})], {}, {});

  for (const e of [retire({ batter: "a", reason: "hurt" }), retire({ batter: "a", reason: "out" }), playStopped({ reason: "rain" }), playResumed({}), drinks(),
    overCall({ call: OVER_CALL.OVER, bowler: "c" }), overCall({ call: OVER_CALL.ONE_MORE, bowler: "c" }), battingSide({ size: 10 }), battingSide({ last: true }),
    { kind: KIND.INNINGS_END, reason: INNINGS_END_REASON.DECLARED }, { kind: KIND.INNINGS_END, reason: INNINGS_END_REASON.ALL_OUT }]) {
    for (const [before, after] of [[{}, {}], [{}, { complete: true }], [{ complete: true }, {}], [{ complete: true }, { complete: true }], [{ runs: 61 }, {}]]) talk(e, before, after);
  }
  for (const kind of SILENT_KINDS) talk({ kind }, {}, { runs: 63 });
  const left = Object.values(KIND).filter((k) => !kinds.has(k));
  ok("no kind of event is left out of this walk", left.length === 0, left);

  // Undo, a correction, an undo that did not hold.
  const log = [{ ...d("run", 1), id: "a" }, { ...d("run", 2), id: "b" }], pad = (events) => ({ events: [events], innings: [inn()] });
  const leads = [logTalk(pad(log), pad(log.slice(0, 1))), logTalk(pad(log), pad([...log, { ...voidEvent({ target: "b" }), id: "x" }])),
    logTalk(pad(log), pad(log.slice(1))), logTalk(pad(log), pad(log.slice(0, 1)), "back")];
  ok("the four that are not a ball", leads.map((w) => w.split(".")[0]).join() === "Undone,Undone,Corrected,The undo did not hold, the ball is back", leads);
  leads.forEach(said);
  // The sample (useTalkingPad.js) and the test button's line (voice.js).
  said("This is how it will sound. One hundred and four for nought."); said("Four. Twelve for one.");

  ok(`every word of ${lines} lines is recorded`, lines > 14000 && missing.size === 0, [...missing].slice(0, 8));
}

group("2. Whole little pieces, few joins");
{
  const is = (words, want) => { const got = clipsFor(words, table).map((s) => s.join(" | ")).join(" / "); ok(`${words} -> ${want}`, got === want, got); };
  is("Four. Sixty-two for two.", "four. / sixty-two | for two.");
  is("One run. End of over. One hundred for three.", "one run. / end of over. / one hundred | for three.");
  is("Two hundred and forty-two all out.", "two hundred and | forty-two | all out.");
  is("Wide, and two runs. Eight for nought.", "wide, | and two runs. / eight | for nought.");
  is("Target two hundred and forty-two.", "target | two hundred and | forty-two");
  is("Now fifteen overs.", "now | fifteen | overs.");
  is("No-ball, and two byes. Four hundred and six for eight.", "no-ball, | and | two byes. / four | hundred and | six | for eight.");
  ok("a sentence with a word that is not recorded is not said with a hole in it", JSON.stringify(clipsFor("Four. Sixty-two for tea.", table)) === '[["four."]]');
  ok("never more than six pieces, and that for a score in the thousands", most.n <= 6, most);
}

const WORDS = "a all and back ball batter batters batting boundary bye byes called closed corrected declared did dot drinks eight "
  + "eighteen eighty eleven end fielding fifteen fifty five for forty four fourteen free goes hit hold how hundred in innings "
  + "is it leg more nine nineteen ninety no not nought now of on one out over overs par penalty play resumed retired run runs "
  + "seven seventeen seventy side six sixteen sixty sound stopped target ten the thirteen thirty this thousand three to "
  + "twelve twenty two umpire undo undone wicket wide will";

group("3. The list and the file agree");
{
  ok("every clip in the list is in the table, and no other", JSON.stringify(Object.keys(table)) === JSON.stringify(CLIPS), CLIPS.filter((c) => !table[c]));
  const at = Object.values(table);
  ok("...one after another, each with quiet after it", at.every(([from, ms], i) => ms >= 150 && ms < 4000 && (i === 0 || from >= at[i - 1][0] + at[i - 1][1] + 40)));
  // A new word here is a new recording: read it before it is spoken at a match.
  const words = [...new Set(CLIPS.join(" ").replace(/[.,-]/g, " ").trim().split(/\s+/))].sort().join(" ");
  ok("...and these are all the words there are, none of them anybody's name", words === WORDS, words);
  const { size } = await stat(new URL("pad.mp3", VOICE));
  ok("the recordings are under 700 KB", size < 700 * 1024, size);
}

console.log(`\nVOICE CLIPS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
