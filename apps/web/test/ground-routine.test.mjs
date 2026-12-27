/**
 * The ground staff's own routine (lib/groundRoutine.js; db/247): counted back from the next match, done by the log,
 * stopped and never "missed", and the rain asking and never deciding; and as a phone with no signal has it.
 */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const shelf = new Map();
globalThis.localStorage = /** @type {any} */ ({ getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => { shelf.set(k, String(v)); }, removeItem: (k) => { shelf.delete(k); } });
const { entryOf, fromWords, laidRoutine, limitWords, nextTasks, offerWords, rainAsks, rainWords, stopsTask, tasksOn } = await import("../src/lib/groundRoutine.js");
const { STRIP_KINDS, laidLog, oneTap, readyLines, sameAgain, todoWords, workWords } = await import("../src/lib/groundLog.js");
const { forgetInHand, keepRoutine, keepStrip, keepWork, keptFor, landedFor, sendKept } = await import("../src/lib/groundKept.js");
beforeEach(() => { shelf.clear(); forgetInHand(); });

const TODAY = "2026-12-30", NOW = Date.parse("2026-12-30T09:00:00+02:00"), SAT = "2027-01-02T09:00:00+02:00";
const G = { id: "g", name: "Main Oval", school: "s" };
const S3 = /** @type {any} */ ({ id: "s3", groundId: "g", kind: "strip", number: 3, state: "in_use", nextAt: SAT, nextSide: "U15A" });
const line = (over) => ({ before: 3, kind: "water", method: "sprinkler", minutes: 25, from: "log", ...over });
const work = (over) => ({ id: "w", groundId: "g", doneAt: "2026-12-30T07:00:00+02:00", saidAt: "2026-12-30T07:00:00+02:00", doneBy: "Him", mine: true, own: true, ...over });
const limit = (over) => ({ id: "l", schoolId: "s", groundId: "g", kind: "pump_off", startsAt: "2026-12-30T06:00:00+02:00", endsAt: null, saidBy: "Him", saidAt: "2026-12-30T06:00:00+02:00", mine: true, ...over });
const ctx = ({ lines = [line({})], stripId = /** @type {string | null} */ ("s3"), log = [], limits = [], skips = [], strips = [S3], matches = [] } = {}) => /** @type {any} */ ({ grounds: [G], stripsOf: () => strips, logOf: () => log, matches, today: TODAY, now: NOW,
  said: { routines: [{ id: "r", groundId: "g", stripId, lines, saidBy: "Him", saidAt: "2026-12-01T08:00:00Z" }], offers: [], skips, limits } });
const states = (c, day) => tasksOn(c, day).map((t) => `${t.line.kind} ${t.state}`);

test("with no routine there is nothing to do, and nothing is suggested", () => {
  assert.deepEqual(tasksOn(ctx({ lines: [] })), []);
  assert.equal(nextTasks(ctx({ lines: [] })), null);
  const src = readFileSync(new URL("../src/views/grounds/routine.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /recommend|we suggest|missed|overdue|\blate\b/i, "the screen names no advice, and no fault");
});

test("the days count back from the next match on that strip, or on the ground", () => {
  const c = ctx({ lines: [line({}), line({ before: 1, kind: "roll", method: "heavy" })] });
  assert.deepEqual(states(c), ["water todo"]);
  assert.deepEqual(states(c, "2027-01-01"), ["roll todo"]);
  assert.deepEqual(states(c, "2026-12-31"), []);
  assert.deepEqual(nextTasks(c), { day: "2027-01-01", tasks: tasksOn(c, "2027-01-01") });
  assert.deepEqual(states(ctx({ strips: [{ ...S3, nextAt: null }] })), [], "no match on it");
  assert.deepEqual(states(ctx({ strips: [{ ...S3, state: "retired" }] })), []);
  const matches = [{ id: "r", groundId: "g", sport: "rugby", status: "upcoming", startsAt: "2027-01-01T09:00:00+02:00" }, { id: "m", groundId: "g", sport: "cricket", status: "upcoming", startsAt: SAT, homeTeam: "1XI" }];
  assert.deepEqual(tasksOn(ctx({ stripId: null, matches })).map((t) => [t.line.kind, t.next.side, t.strip]), [["water", "1XI", null]]);
});

test("the log says it is done: on that strip or the whole square, once for each entry", () => {
  const two = [line({}), line({ minutes: 10 })];
  assert.deepEqual(states(ctx({ log: [work({ kind: "water", stripId: "s3" })], lines: two })), ["water done", "water todo"]);
  assert.deepEqual(states(ctx({ log: [work({ kind: "water" })] })), ["water done"]);
  assert.deepEqual(states(ctx({ log: [work({ kind: "water", stripId: "s1" })] })), ["water todo"], "another strip");
  assert.deepEqual(states(ctx({ log: [work({ kind: "water", stripId: "s3", undoneAt: "2026-12-30T08:00:00+02:00" })] })), ["water todo"], "undone");
  assert.deepEqual(states(ctx({ lines: [line({ kind: "covers", method: "off", minutes: undefined })], log: [work({ kind: "covers", method: "on", stripId: "s3" })] })), ["covers todo"], "on is not off");
});

test("what stops the work turns a task to can't, and never says it was missed", () => {
  const [t] = tasksOn(ctx({ limits: [limit({})] }));
  assert.equal(t.state, "cant"); assert.equal(limitWords(/** @type {any} */ (t.limit)), "pump off");
  assert.deepEqual(states(ctx({ limits: [limit({ endsAt: "2026-12-30T08:00:00+02:00" })] })), ["water todo"], "over");
  assert.deepEqual(states(ctx({ limits: [limit({ groundId: "other" })] })), ["water todo"]);
  assert.deepEqual(states(ctx({ limits: [limit({ groundId: null })] })), ["water cant"], "all the school's grounds");
  assert.deepEqual(states(ctx({ limits: [limit({})], log: [work({ kind: "water" })] })), ["water done"], "he did it all the same");
  assert.deepEqual([["pump_off", "tanker"], ["water_restriction", "by_hand"], ["water_restriction", "sprinkler"], ["no_power", undefined]].map(([kind, method]) => stopsTask(/** @type {any} */ ({ kind }), { kind: "water", method })), [false, false, true, true]);
  assert.ok(stopsTask({ kind: "broken", machine: "roller" }, { kind: "roll" }) && !stopsTask({ kind: "broken", machine: "roller" }, { kind: "water" }) && !stopsTask({ kind: "broken", machine: "other" }, { kind: "roll" }));
  assert.equal(limitWords({ kind: "broken", machine: "roller" }), "roller broken");
});

test("rain asks, once, and leaves nothing out by itself", () => {
  const rain = work({ id: "rain", kind: "rain", mm: 12 });
  const c = ctx({ log: [rain] }), ask = /** @type {any} */ (rainAsks(c));
  assert.equal(rainWords(ask, TODAY, NOW), "Rain, 12 mm, Wed 07:00. Skip today's water on strip 3?");
  assert.deepEqual(states(c), ["water todo"], "asked, not left out");
  const said = (skip) => [{ id: "k", groundId: "g", stripId: "s3", day: TODAY, rainId: "rain", skip, saidBy: "Him", saidAt: "2026-12-30T08:00:00+02:00" }];
  assert.deepEqual([states(ctx({ log: [rain], skips: said(true) })), rainAsks(ctx({ log: [rain], skips: said(true) }))], [["water skipped"], null]);
  assert.deepEqual([states(ctx({ log: [rain], skips: said(false) })), rainAsks(ctx({ log: [rain], skips: said(false) }))], [["water todo"], null]);
  assert.match(rainWords(/** @type {any} */ (rainAsks(ctx({ log: [rain], lines: [line({ before: 2 })] }))), TODAY, NOW), /Skip tomorrow's water/);
  assert.equal(rainAsks(ctx({ log: [work({ ...rain, mm: 0 })] })), null);
  assert.equal(rainAsks(ctx({ log: [work({ ...rain, doneAt: "2026-12-28T07:00:00+02:00" })] })), null, "long past");
});

test("one tap is the line with his usual amount, on that strip; and each line says where it came from", () => {
  assert.deepEqual(entryOf(line({}), S3), { kind: "water", method: "sprinkler", minutes: 25, stripId: "s3", stripKind: "strip", stripNumber: 3 });
  assert.equal(todoWords(line({ kind: "roll", method: "heavy", minutes: 20 })), "Roll, heavy roller, 20 min");
  assert.deepEqual([todoWords({ kind: "covers", method: "off" }), todoWords({ kind: "feed_spray", method: "fed" }), todoWords({ kind: "mow" })], ["Covers off", "Feed", "Mow"]);
  assert.deepEqual([todoWords(line({ kind: "mark", method: undefined, minutes: undefined }), true), todoWords(line({ kind: "mark", method: undefined, minutes: undefined }))], ["Mark, creases", "Mark, creases and boundary"], "a strip has no boundary");
  assert.deepEqual([fromWords(line({})), fromWords(line({ from: "set" }))], ["From your last matches here", "You set this"]);
  assert.deepEqual([fromWords(line({}), false), fromWords(line({ from: "set" }), false)], ["From the last matches here", "They set this"]);
  assert.equal(offerWords({ groundId: "g", stripId: "s3", matches: 3, lines: [] }, S3), "This is what you did before the last three matches on this strip. Use it as your routine?");
});

test("work on one strip: said so, tapped as he last did it, and never an outfield", () => {
  assert.equal(workWords({ kind: "roll", method: "heavy", minutes: 20, stripId: "s3", stripKind: "strip", stripNumber: 3 }), "Rolled, strip 3, heavy roller, 20 min");
  assert.equal(workWords({ kind: "mark", stripId: "s3", stripKind: "strip", stripNumber: 3 }), "Marked, strip 3, creases");
  assert.deepEqual(STRIP_KINDS.map((k) => k.kind), ["water", "roll", "mow", "covers", "mark", "repair", "feed_spray"]);
  const log = /** @type {any} */ ([work({ id: "a", kind: "mow", part: "outfield", heightMm: 12 }), work({ id: "b", kind: "roll", method: "light" }), work({ id: "c", kind: "roll", method: "heavy", stripId: "s3" }), work({ id: "d", kind: "covers", method: "on" })]);
  assert.deepEqual([oneTap("mow", log, () => true, "s3"), oneTap("roll", log, () => true, "s3"), oneTap("roll", log, () => true), oneTap("covers", log, () => true, "s3")],
    [{ kind: "mow", heightMm: 12 }, { kind: "roll", method: "heavy" }, { kind: "roll", method: "light" }, { kind: "covers", method: "off" }]);
  assert.equal(oneTap("covers", [/** @type {any} */ (work({ kind: "covers", method: "on", stripId: "s3" }))], () => true).method, "on", "one strip's covers are not the square's");
  assert.equal(readyLines(/** @type {any} */ ([work({ kind: "roll", stripId: "s3" })]), TODAY).find((l) => l.line === "pitch")?.answer, null, "a roll of one strip ticks no pitch");
  assert.equal(sameAgain(log[2]).stripId, "s3");
  const fixed = laidLog(/** @type {any} */ ([work({ id: "c", kind: "roll", stripId: "s3", stripKind: "strip", stripNumber: 3 })]), { n: { v: 1, at: NOW, groundId: "g", entry: { kind: "roll", minutes: 5, corrects: "c" } } }, {}, "Me");
  assert.equal(fixed.find((e) => e.id === "n")?.stripNumber, 3, "a correction stays on its strip");
});

test("with no signal: a strip, work on it, a routine, a limit and its end, as his phone has them, sent in that order and once", async () => {
  keepWork("p", "g", { kind: "roll", stripId: "s3", stripNumber: 3 }, 1000);
  keepStrip("p", "g", { stripId: "s3", kind: "strip", number: 3 }, 500);
  keepRoutine("p", "g", { routine: { stripId: "s3", lines: [line({})] } }, 2000);
  keepRoutine("p", "g", { limit: { kind: "no_power", agoMs: 1000, everywhere: true } }, 3000);
  const [id] = Object.entries(keptFor("p").routine).find(([, e]) => e.limit) ?? [];
  const read = /** @type {any} */ ({ routines: [], offers: [{ groundId: "g", stripId: "s3", matches: 2, lines: [] }, { groundId: "g", stripId: null, matches: 2, lines: [] }], skips: [], limits: [] });
  const has = () => laidRoutine(read, landedFor("p", "routine"), keptFor("p").routine, "Me", () => "s");
  assert.deepEqual([has().routines.map((r) => [r.stripId, r.saidBy, r.unsent]), has().offers.map((o) => o.stripId), has().limits.map((l) => [l.kind, l.groundId, l.schoolId, l.endsAt])], [[["s3", "Me", true]], [null], [["no_power", null, "s", null]]]);
  keepRoutine("p", "g", { end: id }, 4000);
  assert.equal(has().limits[0].endsAt, new Date(4000).toISOString());
  /** @type {any[]} */ const posts = [];
  await sendKept("p", /** @type {any} */ ({ post: async (path, body) => { posts.push([path, body]); return {}; } }));
  assert.deepEqual(posts.map(([p]) => p), ["/api/grounds/g/strips", "/api/grounds/g/work", "/api/grounds/g/routine", "/api/grounds/g/limits", `/api/ground-limits/${id}/end`]);
  assert.equal(posts[3][1].key, id); assert.ok(posts.every(([, b]) => b.heldMs > 0));
  assert.equal(has().routines.length, 1, "gone, and not read back yet: still on his screen");
});

test("a limit tapped by mistake that never left the phone just goes", () => {
  keepRoutine("p", "g", { limit: { kind: "pump_off" } }, 1000);
  const [id] = Object.keys(keptFor("p").routine);
  keepRoutine("p", "g", { end: id }, 1500); keepRoutine("p", "g", { undo: id }, 2000);
  assert.deepEqual(keptFor("p").routine, {});
});
