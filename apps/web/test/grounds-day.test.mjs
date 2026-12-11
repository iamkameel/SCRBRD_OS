import test from "node:test";
import assert from "node:assert/strict";
import { onGround, fixturesAt, groundStatus, clashesOn, nextAfter, closuresOn, lastPitchReport } from "../src/lib/groundsDay.js";

const g = { id: "g1", name: "Oval" };
const at = (iso, extra = {}) => ({ id: iso, venue: "Oval", startsAt: iso, status: "upcoming", calledOff: false, ...extra });
const DAY = "2026-12-16";

test("a ground with a closure over the day is Closed, one with a fixture is In use, else Free", () => {
  const m = [at("2026-12-16T09:00:00Z")];
  const c = [{ from: "2026-12-15T22:00:00Z", to: "2026-12-16T22:00:00Z", reason: "Reseeding" }];
  assert.equal(groundStatus(g, { day: DAY, matches: m, closures: c }).word, "Closed");
  assert.equal(groundStatus(g, { day: DAY, matches: m, closures: [] }).word, "In use today");
  assert.equal(groundStatus(g, { day: DAY, matches: [], closures: [] }).word, "Free");
});

test("called-off and finished fixtures are not on the ground's schedule", () => {
  const m = [at("2026-12-16T09:00:00Z", { calledOff: true }), at("2026-12-16T10:00:00Z", { status: "complete" })];
  assert.equal(fixturesAt(g, m).length, 0);
});

test("a finished match today still reads In use today, but is not next or in the schedule", () => {
  const m = [at("2026-12-16T05:00:00Z", { status: "complete" })];
  assert.equal(groundStatus(g, { day: DAY, matches: m, closures: [] }).word, "In use today");
  assert.equal(fixturesAt(g, m).length, 0);
  assert.equal(nextAfter(g, [at("2026-12-17T05:00:00Z", { status: "complete" })], DAY), null);
  assert.equal(fixturesAt(g, [at("2026-12-16T05:00:00Z", { calledOff: true })], { includeComplete: true }).length, 0);
});

test("two schools' same-named grounds are not mixed: by id, else by name and school", () => {
  const a = { id: "ga", name: "Main Oval", school_id: "s1" };
  const b = { id: "gb", name: "Main Oval", school_id: "s2" };
  const byId = at("2026-12-16T09:00:00Z", { venue: "Main Oval", groundId: "gb", schoolId: "s1" });
  assert.equal(onGround(a, byId), false);
  assert.equal(onGround(b, byId), true);
  const byName = at("2026-12-16T09:00:00Z", { venue: "Main Oval", schoolId: "s2" });
  assert.equal(onGround(a, byName), false);
  assert.equal(onGround(b, byName), true);
  assert.equal(groundStatus(a, { day: DAY, matches: [byName], closures: [] }).word, "Free");
});

test("a fixture that starts before a closure but runs into it is flagged", () => {
  const m = [at("2026-12-16T06:00:00Z", { overs: 20 })]; // rough end 06:00 + 190 min
  const c = [{ from: "2026-12-16T08:00:00Z", to: "2026-12-16T12:00:00Z", reason: "Rolling" }];
  const out = clashesOn(g, { day: DAY, matches: m, closures: c });
  assert.equal(out.length, 1);
  assert.match(out[0], /may run into a closure.*Rolling/);
  const far = [{ from: "2026-12-16T10:00:00Z", to: "2026-12-16T12:00:00Z", reason: "Rolling" }];
  assert.deepEqual(clashesOn(g, { day: DAY, matches: m, closures: far }), []);
});

test("a fixture on another ground is not this ground's", () => {
  assert.equal(fixturesAt(g, [at("2026-12-16T09:00:00Z", { venue: "Nets" })]).length, 0);
});

test("clashes: a fixture inside a closure, and two starts under four hours apart", () => {
  const m = [at("2026-12-16T07:00:00Z"), at("2026-12-16T09:00:00Z")];
  const c = [{ from: "2026-12-16T06:00:00Z", to: "2026-12-16T08:00:00Z", reason: "Rolling" }];
  const out = clashesOn(g, { day: DAY, matches: m, closures: c });
  assert.equal(out.length, 2);
  assert.match(out[0], /closure: Rolling/);
  assert.match(out[1], /under four hours/);
  assert.deepEqual(clashesOn(g, { day: DAY, matches: [at("2026-12-16T05:00:00Z"), at("2026-12-16T11:00:00Z")], closures: [] }), []);
});

test("the next fixture after the day, and a closure only on the days it touches", () => {
  const m = [at("2026-12-16T09:00:00Z"), at("2026-12-19T08:00:00Z")];
  assert.equal(nextAfter(g, m, DAY).id, "2026-12-19T08:00:00Z");
  assert.equal(closuresOn([{ from: "2026-12-17T22:00:00Z", to: "2026-12-18T22:00:00Z" }], DAY).length, 0);
});

test("the last pitch report is the latest filed on this ground's fixtures", () => {
  const m = [at("2026-12-10T09:00:00Z", { id: "a" }), at("2026-12-12T09:00:00Z", { id: "b" }), at("2026-12-13T09:00:00Z", { id: "c", venue: "Nets" })];
  const r = [{ matchId: "a", reportedAt: "2026-12-09T10:00:00Z" }, { matchId: "b", reportedAt: "2026-12-11T10:00:00Z" }, { matchId: "c", reportedAt: "2026-12-12T10:00:00Z" }];
  assert.equal(lastPitchReport(g, m, r).report.matchId, "b");
  assert.equal(lastPitchReport(g, m, []), null);
});
