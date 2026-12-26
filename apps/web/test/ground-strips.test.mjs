/**
 * The strips of a square in words, and as a phone with no signal has them (lib/groundStrips.js; db/234): rest is what he
 * typed or how long since it was played on, and never a figure of the app's; a choice said here stands before it is sent.
 */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

const shelf = new Map();
globalThis.localStorage = /** @type {any} */ ({ getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => { shelf.set(k, String(v)); }, removeItem: (k) => { shelf.delete(k); } });
const { dayAfter, laidStrips, monthBack, monthsSince, nextNumber, oversWords, stripFace, stripLine, warnWords } = await import("../src/lib/groundStrips.js");
const { forgetInHand, keepChoice, keepStrip, keptFor, landedFor, readBack, sendKept, unrefuse } = await import("../src/lib/groundKept.js");
beforeEach(() => { shelf.clear(); forgetInHand(); });

const TODAY = "2026-12-26";
const strip = (over = {}) => ({ id: "s1", groundId: "g", kind: "strip", number: 3, surface: "turf", state: "in_use", stateSince: "2026-12-01", restUntil: null, relaidOn: null, saidBy: "Him", saidAt: "2026-12-01T08:00:00Z",
  lastOn: null, lastBalls: null, yearBalls: 0, yearMatches: 0, nextMatch: null, nextAt: null, nextSide: null, ...over });

test("balls as a scorebook says them", () => {
  assert.deepEqual([0, 1, 5, 6, 7, 12, 117, 240].map(oversWords), ["0 balls", "1 ball", "5 balls", "1 over", "1.1 overs", "2 overs", "19.3 overs", "40 overs"]);
});

test("one line for a strip: what he said of it, and what was played on it", () => {
  assert.equal(stripLine(strip(), TODAY), "Not played on in the last year.");
  assert.equal(stripLine(strip({ lastOn: "2026-12-26", lastBalls: 6, yearBalls: 6, yearMatches: 1 }), TODAY), "Played on today: 1 over.");
  assert.equal(stripLine(strip({ lastOn: "2026-12-14", lastBalls: 240, yearBalls: 480, yearMatches: 2 }), TODAY), "Last played on Mon, 14 Dec, 12 days ago: 40 overs. This year: 80 overs in 2 matches.");
  assert.match(stripLine(strip({ lastOn: "2026-12-25", lastBalls: 240 }), TODAY), /, yesterday: 40 overs/);
  assert.match(stripLine(strip({ state: "resting", restUntil: "2027-01-03" }), TODAY), /^Resting until Sun, 0?3 Jan\. /);
  assert.match(stripLine(strip({ state: "repair", restUntil: "2027-02-01", relaidOn: "2026-09-01" }), TODAY), /^Under repair, not before Mon, 0?1 Feb\. .*Relaid Sep(t)? 2026\.$/);
  assert.match(stripLine(strip({ nextAt: "2026-12-27T07:00:00Z", nextSide: "U15A" }), TODAY), /^Down for Sun, U15A\. /);
  assert.match(stripLine(strip({ state: "preparing", nextAt: "2026-12-27T07:00:00Z", nextSide: "U15A" }), TODAY), /^Being prepared for Sun, U15A\. /);
  assert.equal(stripLine(strip({ kind: "lane", surface: "matting" }), TODAY), "Matting. In use.");
});

test("rest is only his to say: no strip is called fresh, or rested enough, by the app; and an artificial one counts no days", () => {
  for (const lastOn of [null, "2026-12-25", "2026-11-01", "2026-02-01"]) for (const state of ["in_use", "preparing", "resting"])
    assert.doesNotMatch(stripLine(strip({ lastOn, lastBalls: 60, state }), TODAY), /fresh|ready|needs|should|enough|recommend/i);
  assert.doesNotMatch(stripLine(strip({ lastOn: "2026-12-14", lastBalls: 60, surface: "artificial" }), TODAY), /days ago/);
});

test("a resting strip is told of, for the day of the match, and is still his to use", () => {
  const resting = strip({ state: "resting", restUntil: "2026-12-30" });
  assert.equal(warnWords(resting, "2026-12-27"), "Strip 3 is resting until Wed, 30 Dec. You can still use it.");
  assert.equal(warnWords(resting, "2026-12-30"), "", "his own date has come");
  assert.equal(warnWords(strip({ state: "resting" }), "2026-12-27"), "Strip 3 is resting. You can still use it.");
  assert.equal(warnWords(strip(), "2026-12-27"), "");
});

test("the picture says it in a word as well as a colour", () => {
  assert.deepEqual([strip(), strip({ state: "resting" }), strip({ state: "winter" }), strip({ nextAt: "2026-12-27T07:00:00Z" }), strip({ lastOn: TODAY, nextAt: "2026-12-27T07:00:00Z" })].map((s) => stripFace(s, TODAY)),
    [{ word: "In use", tone: "green" }, { word: "Resting", tone: "amber" }, { word: "Winter rest", tone: "grey" }, { word: "For Sun", tone: "blue" }, { word: "In use today", tone: "green" }]);
});

test("numbers and dates", () => {
  assert.equal(nextNumber([strip({ number: 1 }), strip({ number: 3 }), strip({ number: 2, state: "retired" }), strip({ kind: "lane", number: 2 })], "strip"), 2);
  assert.equal(dayAfter("2026-12-26", 7), "2027-01-02");
  assert.equal(monthBack("2026-12-31", 3), "2026-09-01"); assert.equal(monthsSince("2025-11-01", TODAY), 13);
});

const MATCH = { id: "m", status: "upcoming", startsAt: "2026-12-27T07:00:00Z", homeTeam: "U15A" };
test("with no signal: a strip added, chosen, put right and rested, as his phone has it, and sent in that order", async () => {
  const read = { strips: [strip({ id: "a", number: 1, nextMatch: "m", nextAt: MATCH.startsAt, nextSide: "U15A" })], choices: [{ id: "c1", matchId: "m", stripId: "a", saidBy: "Him", saidAt: "2026-12-25T08:00:00Z", current: true }] };
  keepStrip("p", "g", { stripId: "b", kind: "strip", number: 2, surface: "turf" }, 1000);
  keepChoice("p", "g", "m", "b", 2000);
  keepStrip("p", "g", { stripId: "a", state: "resting", restUntil: "2027-01-03" }, 3000);
  const mine = laidStrips(read, landedFor("p", "strip"), keptFor("p").strip, "Me", [MATCH]);
  assert.deepEqual(mine.strips.map((s) => [s.number, s.state, s.nextSide, s.unsent]), [[1, "resting", null, true], [2, "in_use", "U15A", true]]);
  assert.deepEqual(mine.choices.map((c) => [c.stripId, c.saidBy, c.current]), [["b", "Me", true], ["a", "Him", false]]);
  /** @type {any[]} */ const posts = [];
  const wire = /** @type {any} */ ({ post: async (path, body) => { posts.push([path, body]); return {}; } });
  await sendKept("p", wire);
  assert.deepEqual(posts.map(([p]) => p), ["/api/grounds/g/strips", "/api/matches/m/strip", "/api/grounds/g/strips"]);
  assert.ok(posts.every(([, b]) => b.heldMs > 0) && posts[1][1].stripId === "b" && posts[1][1].key);
  // Gone, and not read back yet: still on his screen; read again, the server's word is the one shown.
  assert.equal(laidStrips(read, landedFor("p", "strip"), keptFor("p").strip, "Me", [MATCH]).strips.length, 2);
  readBack("p", Object.keys(landedFor("p", "strip")));
  assert.equal(laidStrips(read, landedFor("p", "strip"), keptFor("p").strip, "Me", [MATCH]).strips.length, 1);
});

test("one the server refuses changes nothing on his screen, and waits for him to try again or let it go", async () => {
  keepStrip("p", "g", { stripId: "b", kind: "strip", number: 1 }, 1000);
  const no = Object.assign(new Error("number_taken"), { status: 409, code: "number_taken" });
  await sendKept("p", /** @type {any} */ ({ post: async () => { throw no; } }));
  const [id] = Object.keys(keptFor("p").strip);
  assert.equal(keptFor("p").strip[id].refused, "number_taken");
  assert.equal(laidStrips({ strips: [], choices: [] }, {}, keptFor("p").strip, "Me", []).strips.length, 0);
  unrefuse("p", "strip", id);
  assert.equal(laidStrips({ strips: [], choices: [] }, {}, keptFor("p").strip, "Me", []).strips.length, 1);
});
