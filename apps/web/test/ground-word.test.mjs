import { test } from "node:test";
import assert from "node:assert/strict";
import { hasWord, lookAgain, toDecide, wordAt } from "../src/lib/groundWord.js";

const T = (/** @type {string} */ s) => Date.parse(`${s}+02:00`);
const row = (/** @type {any} */ o) => ({ matchId: "m", groundId: "g", day: "2026-12-19", wordId: "w", word: "not_yet", sentence: "In doubt: next word from the ground at 07:30.",
  saidAt: null, nextAt: "2026-12-19T05:30:00.000Z", lapsed: false, reason: null, saidBy: null, stoodAt: null, stoodBy: null, decide: true, closureId: null, ...o });

test("the time he gave passes on an open page: silence, never ready and never off", () => {
  assert.equal(wordAt(row({}), T("2026-12-19T07:29:59")).sentence, "In doubt: next word from the ground at 07:30.");
  const late = wordAt(row({}), T("2026-12-19T07:30:00"));
  assert.deepEqual([late.word, late.lapsed, late.sentence], ["not_yet", true, "No word yet from the ground. It was due at 07:30."]);
  assert.equal(wordAt(row({ saidAt: "2026-12-18T15:00:00.000Z" }), T("2026-12-19T08:00:00")).sentence, "No word yet from the ground. It was due at 07:30 on Sat.");
});
test("he is offered an hour from now, and the times of the day of the match that are still to come", () => {
  const said = (/** @type {string} */ at, /** @type {string} */ day) => lookAgain(T(at), day).map((t) => `${t.word} ${new Date(t.at).toISOString()}`);
  assert.deepEqual(said("2026-12-19T06:40:00", "2026-12-19"), ["In 1 hour 2026-12-19T05:40:00.000Z", "07:30 2026-12-19T05:30:00.000Z", "Noon 2026-12-19T10:00:00.000Z"]);
  assert.deepEqual(said("2026-12-18T05:00:00", "2026-12-19").slice(1), ["06:00 2026-12-19T04:00:00.000Z", "07:30 2026-12-19T05:30:00.000Z", "Noon 2026-12-19T10:00:00.000Z"], "the evening or the morning before: the match's own morning");
  assert.deepEqual(said("2026-12-19T23:30:00", "2026-12-19"), []);
});
test("the undecided can't comes first, then a missed time; ready and off are nobody's work", () => {
  const now = T("2026-12-19T07:00:00");
  const rows = [row({ matchId: "wait" }), row({ matchId: "late", nextAt: "2026-12-19T04:00:00Z" }), row({ matchId: "stood", word: "cant", nextAt: null, stoodAt: "x" }), row({ matchId: "cant", word: "cant", nextAt: null }),
    row({ matchId: "ready", word: "ready", nextAt: null }), row({ matchId: "off", word: "off", nextAt: null }), row({ matchId: "none", word: null, nextAt: null }), row({ matchId: "theirs", word: "cant", nextAt: null, decide: false })];
  assert.deepEqual(toDecide(rows, now).map((r) => r.matchId), ["cant", "late", "stood", "wait"]);
});
test("only today's and tomorrow's fixtures have a ground to speak of, and none in play", () => {
  const now = T("2026-12-19T07:00:00");
  const m = (/** @type {string} */ s, status = "upcoming") => ({ startsAt: new Date(T(s)).toISOString(), status });
  assert.deepEqual([m("2026-12-19T09:00:00"), m("2026-12-20T09:00:00"), m("2026-12-21T09:00:00"), m("2026-12-18T09:00:00"), m("2026-12-19T09:00:00", "live")].map((x) => hasWord(x, now)), [true, true, false, false, false]);
});
