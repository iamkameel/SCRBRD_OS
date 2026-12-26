// The pad's tap sounds: which note is played, when none is, and what the test button says.
import { SOUNDS, tapSound, testSounds, wakeSound } from "../src/scorer/tapSound.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let made = [], started = [], mode = "allowed";
class FakeContext {
  constructor() { if (mode === "throws") throw new Error("too many"); made.push(this); this.state = "suspended"; this.born = Date.now(); this.destination = {}; }
  get currentTime() { return this.state === "running" && mode !== "stuck" ? (Date.now() - this.born) / 1000 : 0; }
  resume() {
    if (mode === "refused") return Promise.reject(new Error("no gesture"));
    if (mode === "held") return new Promise(() => {});
    if (mode === "slow") return wait(450).then(() => { this.state = "running"; });
    this.state = "running"; return Promise.resolve();
  }
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  close() { this.state = "closed"; return Promise.resolve(); }
  createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  createOscillator() { const o = { hz: [], frequency: { setValueAtTime: (v) => o.hz.push(v) }, connect() {}, start: (t) => started.push({ hz: o.hz, t }), stop: (t) => { started.at(-1).ms = Math.round((t - started.at(-1).t) * 1000); } }; return o; }
}
const fresh = async (m) => { mode = "allowed"; for (const c of made) c.state = "closed"; made = []; started = []; mode = m; };

tapSound("ball"); wakeSound();
ok("a browser with no Web Audio: nothing, and no throw", started.length === 0);
ok("...and the test says so", /cannot make sounds/.test((await testSounds()).words));
globalThis.AudioContext = FakeContext;

await fresh("allowed");
for (const k of ["ball", "boundary", "wicket", "undo"]) tapSound(k);
ok("one oscillator a tap, one context for them all", started.length === 4 && made.length === 1, JSON.stringify([started.length, made.length]));
ok("the four can be told apart", new Set(started.map((s) => s.hz.join())).size === 4);
ok("under 80 ms, a wicket under 200", started.every((s, i) => s.ms < (i === 2 ? 200 : 80)), JSON.stringify(started));
ok("a boundary rises; a wicket and an undo fall", SOUNDS.boundary.notes[1][1] > SOUNDS.boundary.notes[0][1] && SOUNDS.wicket.notes[1][1] < SOUNDS.wicket.notes[0][1] && SOUNDS.undo.notes[1][1] < SOUNDS.undo.notes[0][1]);
tapSound("nothing of the sort"); ok("a kind it does not know is silent", started.length === 4);

made[0].state = "interrupted"; tapSound("ball");
ok("after a lock, the next tap wakes it and sounds", started.length === 5 && made.length === 1);
made[0].state = "closed"; tapSound("ball");
ok("a context the browser closed is made again", made.length === 2 && started.length === 6);

await fresh("slow"); tapSound("ball"); await wait(600);
ok("a phone too slow to wake says nothing for that tap: never late", started.length === 0 && made.length === 1);
tapSound("ball"); ok("...and the next one sounds", started.length === 1);
for (const m of ["refused", "held", "throws"]) {
  await fresh(m); let threw = false;
  try { tapSound("ball"); await wait(5); } catch { threw = true; }
  ok(`${m}: silent, and nothing thrown`, !threw && started.length === 0);
}

await fresh("allowed"); let r = await testSounds();
ok("the test plays the four, and says what to do if nothing was heard", r.ok && started.length === 4 && /^Played four/.test(r.words) && /media volume, not the ringer/.test(r.words), r.words);
await fresh("refused"); r = await testSounds(); ok("a refusal, in the browser's own words", !r.ok && /refused.*no gesture/.test(r.words), r.words);
await fresh("held"); r = await testSounds(); ok("held back, in words", !r.ok && /holding sound back/.test(r.words), r.words);
await fresh("stuck"); r = await testSounds(); ok("a clock that never moves, in words", !r.ok && /did not start/.test(r.words), r.words);
await fresh("throws"); r = await testSounds(); ok("a browser that throws, in words", !r.ok && /refused/.test(r.words), r.words);

console.log(`\nTAP SOUND: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
