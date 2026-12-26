/**
 * Hurt, off the field, from a phone (db/226; lib/hurtKept.js, lib/hurt.js): kept with the time it happened, sent once
 * and in the order it was said, taken back unsent where nobody was told; what the coach is shown of it; and what a
 * boy's availability says while it stands.
 */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

const shelf = new Map();
// Object.keys() of it is what is kept, as a browser's is.
globalThis.localStorage = /** @type {any} */ (new Proxy({
  getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => { shelf.set(k, String(v)); }, removeItem: (k) => { shelf.delete(k); },
}, { ownKeys: (t) => [...Reflect.ownKeys(t), ...shelf.keys()], getOwnPropertyDescriptor: (t, k) => (shelf.has(k) ? { value: shelf.get(k), enumerable: true, configurable: true } : { ...Reflect.getOwnPropertyDescriptor(t, k), enumerable: false }) }));
const { dropHurt, forgetHurtInHand, hurtKept, keepHurt, keepUndo, sendHurt, unrefuseHurt } = await import("../src/lib/hurtKept.js");
const { hurtNow, lookWords, todayAt, whenWords } = await import("../src/lib/hurt.js");
const { TAPS, dropUnless, heldWords, keepSheet, keptSheet, notSaved, sinceOff, stepsNow, tapWords, unsentCount } = await import("../src/lib/firstAid.js");
const { sideRows } = await import("../src/lib/cockpit.js");
const { loadMarks, statusOfRows } = await import("../src/lib/loadChip.js");
const { injuredAnswer, injuredLine } = await import("../src/lib/injury.js");

const ME = "coach", HIM = { matchId: "m1", playerId: "p1" }, MATE = { matchId: "m1", playerId: "p2" };
/** A server whose signal can be cut before a post lands, or after it has. */
function server() {
  const s = { got: [], down: false, loseAnswer: false, refuse: null };
  s.post = async (path, body) => {
    if (s.down) throw new Error("fetch failed");
    if (s.refuse) throw Object.assign(new Error(s.refuse), { status: 422, code: s.refuse });
    s.got.push({ path, ...body });
    if (s.loseAnswer) throw new Error("fetch failed");
  };
  return s;
}
beforeEach(() => { shelf.clear(); forgetHurtInHand(); });

test("kept with no signal, there after the page closes, and sent with how long ago it happened", async () => {
  const s = server(); s.down = true;
  keepHurt(ME, { ...HIM, word: "off" }, Date.now() - 40 * 60000);
  assert.equal(await sendHurt(ME, s.post), 0);
  forgetHurtInHand();
  assert.equal(hurtKept(ME).length, 1);
  assert.equal(hurtKept("somebody else").length, 0);
  s.down = false;
  assert.equal(await sendHurt(ME, s.post), 1);
  assert.equal(s.got[0].path, "/api/matches/m1/hurt");
  assert.ok(Math.abs(s.got[0].heldMs - 40 * 60000) < 5000);
  assert.equal(shelf.size, 0);
});
test("no name is kept, only ids and the word", () => {
  keepHurt(ME, { ...HIM, word: "off" }, Date.now());
  assert.deepEqual(Object.keys(JSON.parse([...shelf.values()][0])[0]).sort(), ["at", "key", "matchId", "playerId", "word"]);
});
test("sent in the order he said it, and a resend is the same key", async () => {
  const s = server(); s.loseAnswer = true;
  keepHurt(ME, { ...HIM, word: "off" }, Date.now()); keepHurt(ME, { ...HIM, word: "back_on" }, Date.now());
  await sendHurt(ME, s.post); s.loseAnswer = false; await sendHurt(ME, s.post);
  assert.deepEqual(s.got.map((g) => g.word), ["off", "off", "back_on"]);
  assert.equal(s.got[0].key, s.got[1].key);
});
test("a mistake never sent takes back what is kept and sends nothing; one that may have landed is taken back there", async () => {
  const s = server(); keepHurt(ME, { ...MATE, word: "off" }, Date.now());
  keepHurt(ME, { ...HIM, word: "off" }, Date.now()); keepHurt(ME, { ...HIM, word: "mistake" }, Date.now());
  assert.deepEqual(hurtKept(ME).map((e) => e.playerId), ["p2"]);
  s.loseAnswer = true; await sendHurt(ME, s.post); keepHurt(ME, { ...MATE, word: "mistake" }, Date.now());
  s.loseAnswer = false; await sendHurt(ME, s.post);
  assert.equal(s.got.at(-1).word, "mistake");
});
test("the server's no is kept to be read, doesn't stop the next one, and can be tried again or left", async () => {
  const s = server(); s.refuse = "not_in_side";
  keepHurt(ME, { ...HIM, word: "off" }, Date.now()); await sendHurt(ME, s.post);
  s.refuse = null; keepHurt(ME, { ...MATE, word: "off" }, Date.now()); await sendHurt(ME, s.post);
  assert.deepEqual(s.got.map((g) => g.playerId), ["p2"]);
  const [e] = hurtKept(ME); assert.equal(e.refused, "not_in_side");
  assert.equal(hurtNow([], hurtKept(ME), "m1")[0].refused, e);
  unrefuseHurt(ME, e.key); await sendHurt(ME, s.post); assert.equal(hurtKept(ME).length, 0);
  keepHurt(ME, { ...HIM, word: "off" }, Date.now()); dropHurt(ME, hurtKept(ME)[0].key); assert.equal(hurtKept(ME).length, 0);
});
test("the coach's list is the server's with his own unsent words over it", () => {
  const row = { matchId: "m1", playerId: "p1", name: "A Boy", offAt: "2026-12-26T09:20:00Z", backAt: null };
  const at = Date.parse("2026-12-26T09:40:00Z"), e = (o, word) => ({ key: word, ...o, word, at });
  const [r] = hurtNow([row], [e(HIM, "back_on")], "m1");
  assert.equal(whenWords(r), "Came off at 11:20 and went back on at 11:40"); assert.equal(r.waiting, true);
  assert.equal(hurtNow([row], [e(HIM, "mistake")], "m1").length, 0);
  assert.equal(hurtNow([row], [e({ matchId: "m2", playerId: "p9" }, "off")], "m1").length, 1);
  assert.equal(lookWords({ ...row, team: "1XI" }), "Came off hurt on Sat 26 Dec at 11:20, playing for the 1XI. Did not go back on.".replace("Sat 26 Dec", new Date(row.offAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Johannesburg" })));
});
test("the time he gives is today's in South Africa, and never later than now", () => {
  const now = Date.parse("2026-12-26T09:40:30Z");
  assert.equal(todayAt("11:20", now), Date.parse("2026-12-26T09:20:00Z"));
  assert.ok(/** @type {number} */ (todayAt("11:40", now)) <= now);
  assert.equal(todayAt("11:50", now), null); assert.equal(todayAt("", now), null);
});
test("while it stands he can't be picked yet: on the sheet, for his load, and on his line; it suggests no answer", () => {
  const ready = [{ playerId: "p1", name: "A Boy", selected: true, side: "home", clinicallyRestricted: true, hurt: true, returnDate: "2026-12-30", declaredStatus: "available" }];
  assert.equal(sideRows(ready, "home", { status: true })[0].words, "can't be picked yet");
  assert.equal(sideRows(ready, "home", { status: true })[0].back, null);
  assert.equal(sideRows(ready, "home", { status: false })[0].words, "available");
  const status = [{ player: "p1", open: true, hurt: true, rtw: null }, { player: "p1", open: true, hurt: false, rtw: "2026-12-30" }];
  assert.deepEqual(loadMarks([{ playerId: "p1" }], statusOfRows(status), () => true).get("p1"), { restricted: true, back: null, said: "Can't be picked yet" });
  assert.equal(injuredLine(status, { id: "p1" }, (d) => d), "Can't be picked yet");
  assert.equal(injuredAnswer([status[0]], { id: "p1" }, "2026-12-28"), null);
  assert.deepEqual(injuredAnswer(status, { id: "p1" }, "2026-12-28"), { status: "unavailable", back: "2026-12-30" });
});
test("his parents are rung about him, not chased for an answer; the message for them doesn't say he is hurt", async () => {
  const { hurtLead, hurtMessage } = await import("../src/lib/contactParent.js");
  const fixture = { opponent: "Kearsney College", startsAt: "2026-12-26T07:00:00Z" };
  assert.equal(hurtLead("A Boy", fixture), "A Boy came off hurt, v Kearsney College, Sat 26 Dec. Ring a parent:");
  const m = hurtMessage({ sender: "Sipho", team: "U15A", school: "Hilton College", boyFirst: "Adam", fixture });
  assert.equal(m, "Hi, it's Sipho (U15A, Hilton). Please ring me about Adam as soon as you can. We're at the match v Kearsney College, Sat 26 Dec.");
});
test("what is tapped of what happened goes to the first-aid door, after his \"off\" and in order (db/239)", async () => {
  const s = server();
  keepHurt(ME, { ...HIM, word: "off", aid: true }, 1000);
  keepHurt(ME, { ...HIM, word: "head", aid: true }, 2000);
  keepHurt(ME, { ...HIM, word: "back_on", aid: true }, 3000);
  const off = hurtKept(ME)[0].key;
  assert.equal(await sendHurt(ME, s.post), 3);
  assert.deepEqual(s.got.map((g) => `${g.path} ${g.word}`), ["off", "head", "back_on"].map((w) => `/api/matches/m1/first-aid ${w}`));
  keepUndo(ME, { ...HIM, step: off }, 4000);
  await sendHurt(ME, s.post);
  assert.equal(s.got.at(-1).path, `/api/first-aid/steps/${off}/take-back`);
});
test("an undo of a tap that never left the phone tells nobody: the tap goes, and a whole \"off\" takes what followed it", async () => {
  keepHurt(ME, { ...HIM, word: "off", aid: true }, 1000);
  keepHurt(ME, { ...HIM, word: "ambulance", aid: true }, 2000);
  keepHurt(ME, { ...MATE, word: "off", aid: true }, 2500);
  keepUndo(ME, { ...HIM, step: hurtKept(ME)[1].key }, 3000);
  assert.deepEqual(hurtKept(ME).map((e) => e.word), ["off", "off"]);
  keepHurt(ME, { ...HIM, word: "head", aid: true }, 4000);
  keepUndo(ME, { ...HIM, step: hurtKept(ME)[0].key }, 5000);
  assert.deepEqual(hurtKept(ME).map((e) => e.playerId), [MATE.playerId]);
});
test("one that was tried may have landed, so its undo is sent after it", async () => {
  const s = server(); s.loseAnswer = true;
  keepHurt(ME, { ...HIM, word: "ambulance", aid: true }, 1000);
  await sendHurt(ME, s.post);
  keepUndo(ME, { ...HIM, step: hurtKept(ME)[0].key }, 2000);
  assert.deepEqual(hurtKept(ME).map((e) => e.word), ["ambulance", "undo"]);
});
test("his screen lays what waits over what the server holds; back on is over once he comes off again", () => {
  const at = (/** @type {number} */ m) => new Date(Date.UTC(2026, 11, 26, 8, m)).toISOString();
  const held = [{ id: "s1", kind: "off", at: at(0), mayUndo: true }, { id: "s2", kind: "head", at: at(1), mayUndo: true }, { id: "s3", kind: "ambulance", at: at(2), mayUndo: true, undoneAt: at(3) }];
  const kept = /** @type {any[]} */ ([{ key: "k1", ...HIM, word: "back_on", aid: true, at: Date.parse(at(4)) }, { key: "k2", ...HIM, word: "not_ambulance", aid: true, at: Date.parse(at(5)) }]);
  assert.deepEqual(stepsNow(held, kept, "m1", "p1").map((s) => `${s.kind}${s.waiting ? " waiting" : ""}`), ["off", "head", "back_on waiting"]);
  assert.equal(unsentCount(kept, "m1"), 1);
  const again = stepsNow(held, [...kept, { key: "k3", ...HIM, word: "off", aid: true, at: Date.parse(at(6)) }], "m1", "p1");
  assert.equal(sinceOff(again).of("back_on"), null);
  assert.equal(sinceOff(again).of("head"), null);
  assert.match(lookWords({ offAt: at(0), backAt: null, team: "1XI", steps: [{ kind: "back_on", undoneAt: null }] }), /Went back on, and came off again\.$/);
  assert.match(lookWords({ offAt: at(0), backAt: null, team: "1XI", steps: [{ kind: "back_on", undoneAt: at(1) }] }), /Did not go back on\.$/);
});
test("a first-aider's tap that is refused stays to be read, whichever boy it was; a refused \"No\" says nothing", async () => {
  const s = server(); s.refuse = "not_permitted";
  for (const word of /** @type {const} */ (["off", "ambulance", "not_hospital"])) keepHurt(ME, { ...HIM, word, aid: true, duty: true }, 1000);
  keepUndo(ME, { ...MATE, step: "s9", duty: true }, 2000);
  keepHurt(ME, { ...MATE, word: "head", aid: true }, 3000);                // the coach's own is on his own page
  await sendHurt(ME, s.post);
  assert.deepEqual(notSaved(hurtKept(ME)).map(tapWords), ["Hurt, off", "Ambulance called", "Taking something back"]);
  assert.deepEqual(notSaved(hurtKept(ME), "m2"), []);
  assert.equal(unsentCount(hurtKept(ME), "m1"), 0);
  forgetHurtInHand(); assert.equal(notSaved(hurtKept(ME)).length, 3);       // a closed page loses none of it
  s.refuse = null; for (const e of notSaved(hurtKept(ME))) unrefuseHurt(ME, e.key);
  await sendHurt(ME, s.post); assert.equal(notSaved(hurtKept(ME)).length, 0);
  assert.deepEqual(s.got.map((g) => g.word), ["off", "ambulance", undefined]);
});
test("an ambulance and a hospital: the question says what the yes does", () => {
  for (const word of ["ambulance", "hospital"]) assert.match(/** @type {any} */ (TAPS.find((t) => t.word === word)).asks, /^Record that .+\? His parents, his coach and the school are told\.$/);
});
test("why a coach can't take a record back, and whom he asks", () => {
  const s = (/** @type {string} */ kind, /** @type {any} */ o = {}) => ({ kind, who: "An Aider", ...o });
  assert.equal(heldWords([s("off"), s("head"), s("ambulance", { undoneAt: "x" }), s("hospital", { who: "Himself", mayUndo: true })]),
    "An Aider recorded a knock to the head, so you can't take this back. If it is wrong, ask An Aider, the school's medical staff or the director of sport.");
});
test("he signs out: the names go from the phone, his and anybody's who had it before; nothing else of the phone's does", async () => {
  const { signOut } = await import("../src/lib/session.js");
  const sheet = { closesAt: new Date(Date.now() + 60000).toISOString(), sides: [{ side: "home", mine: true, boys: [{ id: "p1", name: "V Boy", no: 1 }] }] };
  keepSheet(ME, "m1", sheet); keepSheet("somebody-else", "m2", sheet); shelf.set("scrbrd:theme", "dark");
  assert.match(JSON.stringify([...shelf]), /V Boy/);
  signOut();
  assert.doesNotMatch(JSON.stringify([...shelf]), /V Boy|first-aid/); assert.equal(shelf.get("scrbrd:theme"), "dark");
  shelf.clear();
});
test("the names go from the phone unless his screen is open for that match", () => {
  const sheet = { closesAt: new Date(Date.now() + 60000).toISOString(), sides: [] };
  keepSheet(ME, "m1", sheet); dropUnless(ME, ["m1"]); assert.deepEqual(keptSheet(ME, "m1"), sheet);
  dropUnless(ME, ["m2"]); assert.equal(keptSheet(ME, "m1"), null); assert.equal(shelf.size, 0);
});
