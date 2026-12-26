/**
 * What the ground staff say from a phone (lib/groundKept.js; docs/design/GROUND_STAFF.md, slice 0): saving one field
 * keeps the others, for both rows; one unsent copy of each is kept on the phone and sent once; the screen makes eight
 * reads and no more.
 */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const shelf = new Map();
globalThis.localStorage = /** @type {any} */ ({
  getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => { shelf.set(k, String(v)); }, removeItem: (k) => { shelf.delete(k); },
});
const { GROUND_KEYS, PITCH_KEYS, dropKept, forgetInHand, keepChanges, keepClosure, keepWord, keptFor, laidOver, sendKept, tapped, unrefuse, stillToSend, wholeRow } =
  await import("../src/lib/groundKept.js");

const T0 = Date.parse("2026-12-19T06:00:00Z");
const DESK = { surface: "hard", grass: "green", bounce: "steep", pace: "quick", favours: "seam", outfield: "fast", coversOn: true, bounceRating: 8, paceRating: 7,
  notes: "Rolled on Tuesday.", reportedAt: "2026-12-18T10:00:00Z" };
const GROUND = { moisturePct: 22, grassMm: 12, roller: "heavy", outfield: "fast", drainageMin: 45, lastRolled: "2026-12-17", lastMown: "2026-12-16", notes: "Sprinkler 3 leaks.",
  reportedAt: "2026-12-17T10:00:00Z" };
const drop = () => Object.assign(new Error("fetch failed"));
const no = (status, code) => Object.assign(new Error(code), { status, code });

/** A server holding one row of each, and a wire to it whose signal can be cut. */
function server({ pitch = null, ground = null, closures = [] } = {}) {
  const s = { pitch, ground, closures: [...closures], posts: [], down: false, loseAnswer: false, refuse: null };
  const up = () => { if (s.down) throw drop(); };
  s.wire = {
    pitch: async () => { up(); return s.pitch; },
    ground: async () => { up(); return s.ground; },
    closures: async () => { up(); return s.closures; },
    post: async (path, body) => {
      up();
      if (s.refuse) throw s.refuse;
      s.posts.push({ path, body });
      let answer = { reported_at: "2026-12-19T06:01:00Z" };
      if (path.endsWith("/pitch")) s.pitch = { ...body, reportedAt: answer.reported_at };
      else if (path.endsWith("/condition")) s.ground = { ...body, reportedAt: answer.reported_at };
      else if (path.endsWith("/closures")) s.closures.push(answer = { id: `c${s.closures.length + 1}`, ...body });
      else if (path.endsWith("/remove")) s.closures = s.closures.filter((c) => !path.includes(`/${c.id}/`));
      if (s.loseAnswer) { s.loseAnswer = false; throw drop(); }
      return answer;
    },
  };
  return s;
}
beforeEach(() => { shelf.clear(); forgetInHand(); });

test("saving one field keeps the others: the pitch report, for every field", () => {
  for (const k of PITCH_KEYS) {
    const body = wholeRow(PITCH_KEYS, DESK, { [k]: null });
    for (const other of PITCH_KEYS) assert.deepEqual(body[other], other === k ? null : DESK[other], `${k} changed, ${other} kept`);
  }
});

test("...and the ground's record, for every field", () => {
  for (const k of GROUND_KEYS) {
    const body = wholeRow(GROUND_KEYS, GROUND, { [k]: null });
    for (const other of GROUND_KEYS) assert.deepEqual(body[other], other === k ? null : GROUND[other], `${k} changed, ${other} kept`);
  }
});

test("covers off, and a playable-in of nought, are answers and are not blanked", () => {
  assert.equal(wholeRow(PITCH_KEYS, { coversOn: true }, { coversOn: false }).coversOn, false);
  assert.equal(wholeRow(GROUND_KEYS, { drainageMin: 0 }, { outfield: "slow" }).drainageMin, 0);
});

test("a tap put back to what is held is no change, and a cleared field is one", () => {
  assert.deepEqual(tapped(DESK, { surface: "soft" }, "surface", "hard"), {});
  assert.deepEqual(tapped(DESK, {}, "surface", null), { surface: null });
  assert.deepEqual(tapped(null, {}, "surface", null), {});
});

test("a phone report sent over a desk report filed since keeps every field he did not tap", async () => {
  const s = server();
  s.down = true;
  keepChanges("p1", "pitch", "m1", { surface: "soft", coversOn: false }, null, T0);
  assert.deepEqual(await sendKept("p1", s.wire), []);
  s.down = false; s.pitch = { ...DESK, surface: null, coversOn: null };
  const [sent] = await sendKept("p1", s.wire);
  assert.deepEqual(s.posts[0].body, wholeRow(PITCH_KEYS, DESK, { surface: "soft", coversOn: false }));
  assert.deepEqual(sent.stood, []);
  assert.equal(stillToSend(keptFor("p1")), false);
});

test("where somebody changed the same field after he said it, theirs stands and is named; his other taps go", () => {
  const entry = { at: T0, changes: { surface: "soft", pace: "slow" }, base: { surface: "hard", pace: "quick" } };
  const later = laidOver(PITCH_KEYS, { ...DESK, surface: "damp", reportedAt: "2026-12-19T08:00:00Z" }, entry);
  assert.deepEqual([later.body.surface, later.body.pace, later.stood], ["damp", "slow", ["surface"]]);
  const earlier = laidOver(PITCH_KEYS, { ...DESK, surface: "damp" }, entry);
  assert.deepEqual([earlier.body.surface, earlier.stood], ["soft", []]);
});

test("his own first report, landed with its answer lost, is not somebody else's word against his second", async () => {
  const s = server({ ground: GROUND });
  s.loseAnswer = true;
  keepChanges("p1", "ground", "g1", { grassMm: 11 }, GROUND, T0);
  await sendKept("p1", s.wire);
  assert.equal(s.ground.grassMm, 11);
  keepChanges("p1", "ground", "g1", { grassMm: 9 }, GROUND, T0 + 1000);   // before the server's stamp on the first
  const [sent] = await sendKept("p1", s.wire);
  assert.equal(s.ground.grassMm, 9);
  assert.deepEqual(sent.stood, []);
});

test("what is kept outlives a closed page, and is one person's alone", async () => {
  keepChanges("p1", "ground", "g1", { outfield: "slow" }, GROUND, T0);
  forgetInHand();
  assert.deepEqual(keptFor("p1").ground.g1.changes, { outfield: "slow" });
  assert.equal(stillToSend(keptFor("p2")), false);
  const s = server({ ground: GROUND });
  await sendKept("p1", s.wire);
  assert.deepEqual(s.posts[0].body, wholeRow(GROUND_KEYS, GROUND, { outfield: "slow" }));
  forgetInHand();
  assert.equal(stillToSend(keptFor("p1")), false);
  assert.equal(shelf.size, 0);
});

test("said twice before it is sent, it is one entry with both", async () => {
  const s = server({ pitch: DESK });
  keepChanges("p1", "pitch", "m1", { surface: "soft" }, DESK, T0);
  keepChanges("p1", "pitch", "m1", { pace: "slow" }, DESK, T0 + 1);
  await sendKept("p1", s.wire);
  assert.equal(s.posts.length, 1);
  assert.deepEqual([s.pitch.surface, s.pitch.pace, s.pitch.bounceRating], ["soft", "slow", 8]);
});

test("the server's no is kept and said, not sent for ever; tried again on his word, or thrown away", async () => {
  const s = server({ pitch: DESK });
  s.refuse = no(403, "not_permitted");
  keepChanges("p1", "pitch", "m1", { surface: "soft" }, DESK, T0);
  await sendKept("p1", s.wire);
  assert.equal(keptFor("p1").pitch.m1.refused, "not_permitted");
  s.refuse = null;
  await sendKept("p1", s.wire);
  assert.equal(s.posts.length, 0);
  unrefuse("p1", "pitch", "m1");
  await sendKept("p1", s.wire);
  assert.equal(s.posts.length, 1);
  s.refuse = no(401, "unauthorized");
  keepChanges("p1", "pitch", "m1", { surface: "firm" }, DESK, T0);
  await sendKept("p1", s.wire);
  assert.equal(keptFor("p1").pitch.m1.refused, undefined, "a lapsed sign-in is not a no");
  dropKept("p1", "pitch", "m1");
  assert.equal(stillToSend(keptFor("p1")), false);
});

const SHUT = { from: "2026-12-19T06:00:00.000Z", to: "2026-12-19T22:00:00.000Z", reason: "Standing water" };

test("a closure that landed with its answer lost is not made twice", async () => {
  const s = server();
  s.loseAnswer = true;
  keepClosure("p1", "g1", SHUT, T0);
  await sendKept("p1", s.wire);
  assert.equal(stillToSend(keptFor("p1")), true);
  const [sent] = await sendKept("p1", s.wire);
  assert.equal(s.closures.length, 1);
  assert.equal(sent.row.id, "c1");
});

test("two sends at once make one closure", async () => {
  const s = server();
  keepClosure("p1", "g1", SHUT, T0);
  await Promise.all([sendKept("p1", s.wire), sendKept("p1", s.wire)]);
  assert.equal(s.closures.length, 1);
});

test("opened again while its closure was on its way, the ground is open", async () => {
  const s = server();
  keepClosure("p1", "g1", SHUT, T0);
  const post = s.wire.post;
  s.wire.post = async (path, body) => { const r = await post(path, body); if (path.endsWith("/closures")) dropKept("p1", "closure", "g1"); return r; };
  assert.deepEqual(await sendKept("p1", s.wire), []);
  assert.equal(s.closures.length, 0);
});

test("the ground staff's screen makes its eight reads and no other", () => {
  const src = ["keeperday", "kept", "worklog", "strips"].map((f) => readFileSync(new URL(`../src/views/grounds/${f}.jsx`, import.meta.url), "utf8")).join("\n");
  const live = [...src.matchAll(/\b(?:useLive|useRows|readLive|readOnce|row)\("([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(live)].sort(), ["ground_conditions", "grounds", "matches", "pitch_report"]);
  assert.match(src, /useGroundWords\(\)/, "the sixth, through the page's one read of it (lib/groundWord.js)");
  const paths = [...src.matchAll(/`(\/api\/[^`]+)`/g)].map((m) => m[1].replace(/\$\{[^}]+\}/g, ":id"));
  assert.deepEqual(paths.sort(), ["/api/ground-closures/:id/remove", "/api/ground-strips:id", "/api/ground-work?days=:id:id", "/api/grounds/:id/closures"]);
});

test("two words said with no signal both go, in the order said, each with how long it waited", async () => {
  const s = server();
  /** @type {any[]} */ const sent = [];
  s.wire.post = async (path, body) => { sent.push({ path, ...body }); return { wordId: "w", stands: true }; };
  const now = Date.now();
  keepWord("p1", { groundId: "g1", day: "2026-12-19", word: "not_yet", nextAt: "2026-12-19T05:30:00.000Z" }, now - 600000);
  keepWord("p1", { groundId: "g1", day: "2026-12-19", word: "ready" }, now - 60000);
  assert.equal(stillToSend(keptFor("p1")), true);
  await sendKept("p1", s.wire);
  assert.deepEqual(sent.map((x) => x.word), ["not_yet", "ready"]);
  assert.ok(sent[0].heldMs >= 600000 && sent[0].heldMs < 660000 && sent[1].heldMs < 120000, "the time he said it, not the time it went");
  assert.notEqual(sent[0].key, sent[1].key);
  assert.equal(stillToSend(keptFor("p1")), false);
});

test("a word whose answer was lost is sent again under the same key", async () => {
  const s = server();
  /** @type {string[]} */ const keys = [];
  s.wire.post = async (_path, body) => { keys.push(body.key); if (keys.length === 1) throw new Error("lost"); return { wordId: "w" }; };
  keepWord("p1", { groundId: "g1", day: "2026-12-19", word: "ready" }, Date.now());
  await sendKept("p1", s.wire); await sendKept("p1", s.wire);
  assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
});
