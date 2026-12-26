/** The ground staff's log in words (lib/groundLog.js), and what of it is kept on the phone (lib/groundKept.js; db/231). */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const shelf = new Map();
globalThis.localStorage = /** @type {any} */ ({ getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => { shelf.set(k, String(v)); }, removeItem: (k) => { shelf.delete(k); } });
const { KINDS, LINES, sameAgain, keepOffOwnWords, keepOffWords, keepingOff, laidLog, oneTap, readyLines, stands, workWords, yesterdays } = await import("../src/lib/groundLog.js");
const { dropKept, forgetInHand, keepWork, keptFor, sendKept, undoWork } = await import("../src/lib/groundKept.js");
beforeEach(() => { shelf.clear(); forgetInHand(); });

const at = (s) => new Date(`2026-12-${s}:00+02:00`).toISOString();
let n = 0;
const e = (when, kind, more = {}) => ({ id: `e${++n}`, groundId: "g", kind, doneAt: at(when), saidAt: at(when), doneBy: "Sam", enteredBy: null, mine: true, own: true, corrects: null, correctedBy: null, undoneAt: null, ...more });
const newestFirst = (...x) => x.sort((a, b) => Date.parse(b.doneAt) - Date.parse(a.doneAt));

test("an entry in words", () => {
  assert.equal(workWords({ kind: "roll", method: "heavy", minutes: 20, weightKg: 900 }), "Rolled, heavy roller, 900 kg, 20 min");
  assert.equal(workWords({ kind: "covers", method: "on", part: "pitch", wet: true }), "Covers on, pitch, wet underneath");
  assert.equal(workWords({ kind: "mark" }), "Marked, creases and boundary");
  assert.equal(workWords({ kind: "rain", mm: 12.5 }), "Rain, 12.5 mm");
  assert.equal(workWords({ kind: "rain" }), "Rain");
  assert.equal(workWords({ kind: "check", part: "toilets", answer: "not_ok" }), "Toilets: not OK");
  for (const k of KINDS) assert.ok(workWords(oneTap(k.kind, [], () => true)).length > 3, k.kind);
});

test("one tap records how he last did it, and never a reading, a time or somebody else's answer", () => {
  const log = newestFirst(e("20T08:00", "roll", { method: "light", minutes: 10, own: false }), e("19T08:00", "roll", { method: "heavy", minutes: 20 }), e("18T08:00", "rain", { mm: 12 }),
    e("18T09:00", "feed_spray", { method: "sprayed", note: "x", keepOffUntil: at("19T09:00") }));
  assert.deepEqual(oneTap("roll", log, (x) => x.own), { kind: "roll", method: "heavy", minutes: 20 });
  assert.deepEqual(oneTap("rain", log, (x) => x.own), { kind: "rain" });
  assert.deepEqual(oneTap("feed_spray", log, (x) => x.own), { kind: "feed_spray", method: "sprayed" });
  assert.deepEqual(oneTap("water", log, (x) => x.own), { kind: "water" });
});

test("covers go the other way from how they are, whoever left them", () => {
  assert.equal(oneTap("covers", [], () => true).method, "on");
  assert.equal(oneTap("covers", [e("20T08:00", "covers", { method: "on", own: false })], (x) => x.own).method, "off");
  assert.equal(oneTap("covers", [e("20T08:00", "covers", { method: "on", undoneAt: at("20T08:01") })], (x) => x.own).method, "on");
});

test("the same as yesterday: what stands, but no rain, covers or match-day line, and no old time", () => {
  const log = newestFirst(e("19T08:00", "water", { minutes: 30, note: "x" }), e("19T09:00", "roll", { undoneAt: at("19T09:01") }), e("19T10:00", "rain", { mm: 3 }), e("19T11:00", "covers", { method: "on" }),
    e("19T12:00", "mow", { part: "pitch" }), e("18T08:00", "mark"), e("20T06:00", "roll"));
  assert.deepEqual(yesterdays(log, "2026-12-20").map(sameAgain), [{ kind: "water", minutes: 30 }, { kind: "mow", part: "pitch" }]);
});

test("the match-day list is ticked from the log, his own tap wins when it is later, and an old answer is only shown", () => {
  const log = newestFirst(e("19T15:00", "mark", { part: "boundary" }), e("19T09:00", "mow", { part: "outfield" }), e("20T07:00", "check", { part: "outfield", answer: "not_ok" }), e("12T07:00", "check", { part: "toilets", answer: "ok" }),
    e("17T09:00", "roll"), e("20T06:00", "mark", { part: "creases" }), e("20T06:30", "covers", { method: "off", undoneAt: at("20T06:31") }));
  const by = Object.fromEntries(readyLines(log, "2026-12-20").map((l) => [l.line, l]));
  assert.equal(by.boundary.answer, "ok");
  assert.equal(by.outfield.answer, "not_ok");
  assert.equal(by.pitch.answer, null);
  assert.equal(by.covers.answer, null);
  assert.equal(by.toilets.answer, null);
  assert.equal(by.toilets.last.answer, "ok");
  assert.equal(LINES.length, 12);
});

test("keep off, in the server's own sentence, until its time passes or he says it is safe", () => {
  const now = Date.parse(at("22T16:00")), s = e("22T15:00", "feed_spray", { method: "sprayed" });
  assert.equal(keepOffWords(s, now), "Sprayed Tue 15:00. Ask the groundsman before using this field.");
  assert.equal(keepOffWords({ ...s, keepOffUntil: at("23T15:00") }, now), "Sprayed Tue 15:00: keep off until Wed 15:00.");
  // The groundsman is not told to ask himself.
  assert.equal(keepOffOwnWords(s, now), "Sprayed Tue 15:00. You gave no time to keep off until.");
  assert.equal(keepOffOwnWords({ ...s, keepOffUntil: at("23T15:00") }, now), "Sprayed Tue 15:00: keep off until Wed 15:00.");
  assert.equal(keepingOff([s], now).length, 1);
  assert.equal(keepingOff([{ ...s, keepOffUntil: at("22T15:30") }], now).length, 0);
  assert.equal(keepingOff([{ ...s, correctedBy: "x" }], now).length, 0);
});

test("what is kept is laid over the server's: unsent entries, corrections and undos", () => {
  const T = Date.parse(at("20T10:00")), a = e("20T08:00", "roll"), b = e("20T07:00", "water", { own: false, doneBy: "Lee" });
  const kept = { k1: { v: 1, at: T, groundId: "g", entry: { kind: "mow", agoMs: 3600000 } }, k2: { v: 2, at: T + 1, groundId: "g", entry: { kind: "water", method: "by_hand", corrects: b.id } }, k3: { v: 3, at: T + 2, groundId: "g", undo: a.id } };
  const log = laidLog([a, b], kept, {}, "Sam"), get = (id) => log.find((x) => x.id === id);
  assert.equal(get("k1").doneAt, at("20T09:00"));
  assert.equal(get("k1").unsent, true);
  assert.deepEqual([get("k2").doneAt, get("k2").doneBy, get("k2").enteredBy, get(b.id).correctedBy], [b.doneAt, "Lee", "Sam", "k2"]);
  assert.ok(get(a.id).undoneAt && !stands(get(a.id)));
  assert.deepEqual(laidLog([a, { ...b }], {}, {}, "Sam").map((x) => x.undoneAt), [null, null], "the read itself is not written on");
  const refused = laidLog([a, b], { k2: { ...kept.k2, refused: "already_corrected" }, k3: { ...kept.k3, refused: "day_over" } }, {}, "Sam");
  assert.equal(refused.find((x) => x.id === b.id).correctedBy, null);
  assert.deepEqual(refused.find((x) => x.id === a.id).undoRefused, { id: "k3", code: "day_over" });
});

/** A server that keeps what it is sent, by its key. */
function server() {
  const s = { rows: new Map(), order: [], undone: [], down: false, lose: false };
  s.wire = { pitch: async () => null, ground: async () => null, closures: async () => [], post: async (path, body) => {
    if (s.down) throw new Error("no signal");
    if (path.endsWith("/undo")) { const id = path.split("/")[3]; if (!s.rows.has(id)) throw Object.assign(new Error("x"), { status: 404, code: "no_such_entry" }); s.undone.push(id); return { ok: true }; }
    if (!s.rows.has(body.key)) { s.rows.set(body.key, body); s.order.push(body.kind); }
    if (s.lose) throw new Error("answer lost");
    return { id: body.key };
  } };
  return s;
}

test("ten with no signal, then ten rows in the order he tapped; a lost answer is not a second row", async () => {
  const s = server(); s.down = true;
  const kinds = ["water", "roll", "mow", "covers", "mark", "repair", "feed_spray", "rain", "roll", "covers"];
  for (const [i, kind] of kinds.entries()) keepWork("him", "g", { kind }, 1000 + i);
  await sendKept("him", s.wire);
  forgetInHand();   // the page is closed and opened again
  assert.equal(Object.keys(keptFor("him").work).length, 10);
  assert.equal(Object.keys(keptFor("her").work).length, 0, "nobody else's phone session has them");
  s.down = false; s.lose = true;
  await sendKept("him", s.wire);
  s.lose = false;
  await sendKept("him", s.wire);
  assert.deepEqual(s.order, kinds);
  assert.equal(shelf.size, 0);
});

test("undone before it left the phone it never goes; tried and undone, it goes and is undone", async () => {
  const s = server();
  const a = keepWork("him", "g", { kind: "roll" }, 1), c = keepWork("him", "g", { kind: "roll", corrects: a }, 2);
  undoWork("him", "g", a, 3);
  assert.equal(keptFor("him").work[a] ?? keptFor("him").work[c], undefined);
  s.down = true;
  const b = keepWork("him", "g", { kind: "mow" }, 4);
  await sendKept("him", s.wire);
  undoWork("him", "g", b, 5);
  s.down = false;
  await sendKept("him", s.wire);
  assert.deepEqual([s.order, s.undone], [["mow"], [b]]);
  undoWork("him", "g", "never-landed", 6);
  await sendKept("him", s.wire);
  assert.equal(Object.keys(keptFor("him").work).length, 0);
});

test("undone while it was on its way, it is undone there too", async () => {
  const s = server(), post = s.wire.post;
  const a = keepWork("him", "g", { kind: "roll" }, 1);
  s.wire.post = async (path, body) => { const r = await post(path, body); if (path.endsWith("/work")) dropKept("him", "work", a); return r; };
  await sendKept("him", s.wire);
  assert.deepEqual(s.undone, [a]);
});

test("the log's own words ask for no place and count nothing missed", () => {
  for (const f of ["lib/groundLog.js", "views/grounds/worklog.jsx"]) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/\/\*[^]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(src, /geolocation|latitude|missed|overdue|not done yet/i, f);
  }
});
