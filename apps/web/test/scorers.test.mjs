// When a scorer is missing on match day (docs/design/SCORER_MISSING.md; Kameel,
// 11 Dec 2026: "Accept all eight as recommended"): the words of the "Scorers"
// line (D2), the books (§1.1, §1.4), the late check book (D3), the coach's S8
// row (the stand-in, then the paper book) and "No live score for this match"
// on the card (D5). Pure; the server derives every fact (db/195).
//   node apps/web/test/scorers.test.mjs
import { ASK_THE_OFFICE, NO_LIVE_SCORE, SCORERS_WORDS, booksLine, booksWords, padScorersWords, scorersWords } from "../src/lib/scorers.js";
import { checkLine, lateStart } from "../src/lib/checkBook.js";
import { cardModel } from "../src/lib/matchCard.js";
import { ruleS8 } from "../src/lib/signals.js";
import { deriveInnings } from "@scrbrd/scoring";
import { asPublicMatch } from "../src/public/publicLog.js";

let pass = 0, fail = 0;
/** @param {string} n @param {boolean} c @param {any} [d] */
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, typeof d === "string" ? d : JSON.stringify(d)); } };

// ── D2: the line, the same words everywhere ──
ok("the five wordings of §3, word for word",
   scorersWords("both") === "Scorers: home and away"
   && scorersWords("home_only") === "Scorers: home only · one book"
   && scorersWords("away_only") === "Scorers: away only · one book"
   && scorersWords("home_away_not_yet") === "Scorers: home on record · away not yet"
   && scorersWords("nobody") === "No one is scoring on SCRBRD · keep the paper book");
ok("nothing on record before the start names the stand-in path", scorersWords("none_yet")?.endsWith(ASK_THE_OFFICE) === true);
ok("a line the server does not send, or none, says nothing (never a raw code)", scorersWords(null) === null && scorersWords("toString") === null && scorersWords("bogus") === null);
ok("no wording names a person or says why a scorer is missing",
   Object.values(SCORERS_WORDS).every((w) => !/because|absent|sick|late|didn|name/i.test(w)));
ok("the pen's pad, one book: 'Only you are scoring today · one book. The match can start.'",
   padScorersWords("home_only") === "Only you are scoring today · one book. The match can start."
   && padScorersWords("away_only") === padScorersWords("home_only") && padScorersWords("home_away_not_yet") === padScorersWords("home_only"));
ok("...two books: the line", padScorersWords("both") === "Scorers: home and away" && padScorersWords(null) === null);
ok("the umpire's confirm screen: 'Scorers' books: one book' (or two)", booksWords("one") === "Scorers' books: one book" && booksWords("two") === "Scorers' books: two books" && booksWords(null) === null);

// ── §1.1: the check book stopped; D3: the late joiner ──
ok("the keeper closed his book at over 30: 'One scorer from over 31 · check book stopped'",
   booksLine({ stopped: { over: 31 } }) === "One scorer from over 31 · check book stopped");
ok("a book kept from over 14: 'Two books from over 14 · 26 overs compared'",
   booksLine({ from: { innings: 0, over: 13 }, compared: 26 }) === "Two books from over 14 · 26 overs compared");
ok("one over compared is said in the singular", booksLine({ from: { innings: 0, over: 0 }, compared: 1 }) === "Two books from over 1 · 1 over compared");
ok("a book from ball one says neither", booksLine({ from: null, overs: [] }) === null && booksLine(null) === null);
const agree = (over) => ({ innings: 0, over, label: `Over ${over + 1}`, state: "agree" });
const one = (over) => ({ innings: 0, over, label: `Over ${over + 1}`, state: "one" });
ok("the pen's line once the book stopped, never 'waiting for the other book'",
   checkLine({ books: 2, open: false, overs: [agree(0)], stopped: { over: 31 }, current: { mineDone: 31, otherDone: 30 } }, { party: "pen" })?.words === "One scorer from over 31 · check book stopped");
ok("the late book's pads: earlier overs are one book, then the books from over 14",
   checkLine({ books: 2, open: true, overs: [one(0), one(12)], from: { innings: 0, over: 13 }, compared: 0 }, { party: "check" })?.words === "Two books from over 14 · 0 overs compared");
ok("...and once an over agrees, both said",
   checkLine({ books: 2, open: true, overs: [one(12), agree(13)], from: { innings: 0, over: 13 }, compared: 1 }, { party: "pen" })?.words === "Two books from over 14 · 1 over compared · Over 14 agrees");

// The late joiner's start (lib/checkBook.js lateStart over the scoring package's fold).
let seq = 0;
const ev = (o) => ({ seq: ++seq, innings: 0, id: `e${seq}`, ...o });
const start = ev({ kind: "innings_start", battingTeam: "A", bowlingTeam: "B", squad: ["a1", "a2", "a3"], bowlingSquad: ["b1"], overs: 20 });
const pair = ev({ kind: "batters", striker: "a1", nonStriker: "a2" });
const bowl = ev({ kind: "bowler", bowler: "b1" });
const balls = (n) => Array.from({ length: n }, () => ev({ kind: "ball", type: "run", value: 1, striker: "a1", nonStriker: "a2", bowler: "b1" }));
ok("nothing bowled yet: a book from ball one, as built", lateStart([start, pair], deriveInnings) === null);
const mid = [start, pair, bowl, ...balls(8)];
const m = lateStart(mid, deriveInnings);
ok("an over in play (1.2): he waits, and joins from over 3", m?.waiting === true && m.over === 3, m);
const end = [start, pair, bowl, ...balls(12)];
const e = lateStart(end, deriveInnings);
ok("two overs done: he joins from over 3 at once, from the log's last seq", e?.waiting === false && e.over === 3 && e.fromSeq === end[end.length - 1].seq, e);

// ── D5: no live score, on the card the public page and the families draw ──
// The card goes by the day (lib/matchDay.js): this is that morning.
Date.now = () => Date.parse("2026-12-16T11:30:00+02:00");
const fixture = { id: "m1", status: "upcoming", date: "2026-12-16", time: "10:00", homeTeam: "1XI", awayTeam: "Away", venue: "The Oval" };
ok("an hour after the start, no ball, no pen: 'No live score for this match', never why",
   cardModel({ match: { ...fixture, noLiveScore: true } }).sentence.text === NO_LIVE_SCORE && NO_LIVE_SCORE === "No live score for this match");
ok("...and before it, the start as before", cardModel({ match: fixture }).sentence.text === "Starts at 10:00 · The Oval");
ok("the public page's match carries the server's boolean, and nothing else of why",
   asPublicMatch({ id: "m", status: "scheduled", noLiveScore: true }).noLiveScore === true && asPublicMatch({ id: "m", status: "scheduled" }).noLiveScore === false
   && cardModel({ match: asPublicMatch({ id: "m", status: "scheduled", noLiveScore: true, startsAt: "2026-12-16T08:00:00.000Z" }) }).sentence.text === NO_LIVE_SCORE);
ok("a live match is never 'no live score', whatever the flag", cardModel({ match: { ...fixture, status: "live", noLiveScore: true } }).sentence.text !== NO_LIVE_SCORE);

// ── The coach's S8 row: the stand-in path, then the paper book ──
const SAT = { id: "m1", status: "upcoming", startsAt: "2026-12-12T08:00:00.000Z", date: "2026-12-12" };
const THU = Date.parse("2026-12-10T08:00:00Z"), AT_START = Date.parse("2026-12-12T08:05:00Z");
const ctx = (duties, now) => ({ gate: { panels: { day: true } }, duties, match: SAT, now });
const before = ruleS8(ctx([{ duty: "umpire" }], THU));
ok("days before: 'No scorer on record for 12 Dec', then the stand-in path", before.length === 1 && before[0].lines[0] === "No scorer on record for 12 Dec" && before[0].lines[1] === ASK_THE_OFFICE, before);
const atStart = ruleS8(ctx([{ duty: "umpire" }], AT_START));
ok("at the start with no pen held: 'No one is scoring on SCRBRD · keep the paper book', and the office still",
   atStart.length === 1 && atStart[0].lines[0] === "No one is scoring on SCRBRD · keep the paper book" && atStart[0].lines[1] === ASK_THE_OFFICE, atStart);
const appointed = ruleS8(ctx([{ duty: "umpire" }, { duty: "scorer" }, { duty: "scoring", state: "idle" }], AT_START));
ok("a scorer appointed who has not taken the pen at the start: the paper book, no office line",
   appointed.length === 1 && appointed[0].lines.join("|") === "No one is scoring on SCRBRD · keep the paper book", appointed);
const scoring = ruleS8(ctx([{ duty: "umpire" }, { duty: "scorer" }, { duty: "scoring", state: "active", held: "this_device" }], AT_START));
ok("a pen held at the start: nothing to say", scoring.length === 0, scoring);
const lapsed = ruleS8(ctx([{ duty: "umpire" }, { duty: "scorer" }, { duty: "scoring", state: "active", held: "lapsed" }], AT_START));
ok("a lapsed lease is nobody's pen: the paper book", lapsed.length === 1 && lapsed[0].lines[0] === SCORERS_WORDS.nobody, lapsed);

console.log(`\n${"─".repeat(52)}\nSCORERS (SCORER_MISSING words): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
