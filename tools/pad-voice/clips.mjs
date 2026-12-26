#!/usr/bin/env node
/**
 * Every recording the pad's voice is made of (SCRBRD-043), one text a line.
 * The words are ballTalk.js's; scorer/voiceClips.js joins the pieces, and
 * apps/web/test/voice-clips.test.mjs fails if anything the pad can say needs a
 * piece that is not here. NO NAME IS EVER IN THIS LIST.
 *
 * Whole little pieces, so the joins are few: a hundred numbers, not ten and
 * ten. Only what is rare is built smaller. A piece with a full stop is only
 * ever the end of a sentence; a number without one can be either, because the
 * voice says "forty-two" and "forty-two." alike (measured, README.md).
 *
 *   node tools/pad-voice/clips.mjs          the list, as generate.py reads it
 */
import { fileURLToPath } from "node:url";
import { numberWords } from "../../apps/web/src/scorer/ballTalk.js";

const upTo = (from, to, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => numberWords(from + i * step));
const each = (one, words) => words.map((w) => `${w} ${one}${w === "one" ? "" : "s"}`);

/** Said whole: the ball, the over, the innings, an undo. */
const WHOLE = [
  "dot ball.", "four.", "six.", "wicket.", "wide.", "no-ball.", "free hit.", "no runs.",
  "not out, free hit.", "not one of the over.", "end of over.", "end of innings.", "undone.", "corrected.",
  ...each("run", ["one", "two", "three", "five"]).map((w) => `${w}.`), "four runs, not a boundary.", "six runs, not a boundary.",
  ...["bye", "leg bye"].flatMap((b) => each(b, upTo(1, 4))).map((w) => `${w}.`),
  "batter retired.", "play stopped.", "play resumed.", "drinks.", "innings declared.", "innings closed.",
  "one more ball in this over.", "the umpire called over.", "no more batters.", "the innings goes on.",
  "the undo did not hold, the ball is back.", "this is how it will sound.",
];
/** "Wide, and two runs.": the beginning, then the runs on it. */
const AND_RUNS = ["wide,", "no-ball,", "wicket,", "not out, free hit,", ...each("run", upTo(1, 6)).map((w) => `and ${w}.`)];
/** A score: the runs, spoken as a beginning, then "for two." or "all out." */
const SCORE = [...upTo(0, 99), ...upTo(100, 300, 100).flatMap((h) => [h, `${h} and`]), ...upTo(0, 10).map((w) => `for ${w}.`), "all out."];
/** The rare ones, of smaller pieces: "Target two hundred and forty-two.", "Now fifteen overs.", seven leg byes, a score past 400. */
const RARE = ["target", "par", "now", "over.", "overs.", "and", "for", "runs.", "byes.", "leg byes.", "hundred", "hundred and", "thousand", "thousand and",
  "penalty runs to the batting side.", "penalty runs to the fielding side."];

export const CLIPS = [...new Set([...WHOLE, ...AND_RUNS, ...SCORE, ...RARE])];

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(CLIPS.join("\n"));
