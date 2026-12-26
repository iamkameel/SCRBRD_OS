/**
 * The pad's tap sounds: made on the phone (Web Audio), no file, nothing
 * fetched. One soft tick for a ball in the book, and three that can be told
 * apart without looking: a boundary rises, a wicket falls low and longer, an
 * undo falls short and high. The recorded words (voice.js) play through the
 * same sound.
 *
 *   - A phone lets a page make a sound only from a touch, and for a finger
 *     that is the finger coming up, not going down. `wakeSound()` runs at both,
 *     so the sound is ready when the tap lands, and again after a lock.
 *   - Never late: a phone that took longer than LATE_MS to wake says nothing
 *     for that tap, rather than a tick for the ball before.
 *   - The sound is put down again after a quiet spell, for the battery.
 *   - It cannot throw, block or delay the next input. `testSounds()` is the
 *     one place that waits, and says in words what the phone did.
 */

/** Each sound: how long it lasts, and the notes it moves through ([at ms, Hz]). One oscillator each. */
export const SOUNDS = Object.freeze({
  ball: { ms: 40, wave: "triangle", loud: 0.4, notes: [[0, 1500]] },
  boundary: { ms: 78, wave: "triangle", loud: 0.5, notes: [[0, 1300], [36, 2100]] },
  wicket: { ms: 190, wave: "triangle", loud: 0.65, notes: [[0, 760], [90, 420]] },
  undo: { ms: 70, wave: "sine", loud: 0.45, notes: [[0, 1900], [34, 1100]] },
});
const LATE_MS = 300, SLEEP_MS = 30_000;

/** @type {{ctx: any, quiet: any, last: {at: number, clock: number} | null, until: number}}  `until`: when the last tap falls quiet, on its clock */
const phone = { ctx: null, quiet: null, last: null, until: 0 };

function drop() {
  const old = phone.ctx;
  phone.ctx = null; phone.last = null; phone.until = 0;
  try { old?.close?.()?.catch?.(() => {}); } catch { /* gone already */ }
}

function context() {
  const Make = globalThis.AudioContext ?? /** @type {any} */ (globalThis).webkitAudioContext;
  if (!Make) return null;
  const { ctx, last } = phone;
  // Says it is running and its clock has not moved since the last sound: stuck, as some phones leave it after a lock or a call.
  if (ctx && (ctx.state === "closed" || (ctx.state === "running" && last && Date.now() - last.at > 1000 && ctx.currentTime <= last.clock))) drop();
  phone.ctx ??= new Make();
  return phone.ctx;
}

/** Ready the sound, from the scorer's own touch. */
export function wakeSound() {
  try {
    const ctx = context();
    if (!ctx) return;
    // "suspended", or an iPhone's "interrupted".
    if (ctx.state !== "running") ctx.resume?.()?.catch?.(() => { if (phone.ctx === ctx) drop(); });
    clearTimeout(phone.quiet);
    phone.quiet = setTimeout(() => { phone.last = null; try { ctx.suspend?.()?.catch?.(() => {}); } catch { /* gone */ } }, SLEEP_MS);
    phone.quiet?.unref?.();
  } catch { /* a browser that refuses: no sound */ }
}

/** @param {any} ctx  @param {typeof SOUNDS[keyof typeof SOUNDS]} what */
function sound(ctx, { ms, wave, loud, notes }, after = 0) {
  const t = ctx.currentTime + after, end = t + ms / 1000;
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = wave;
  for (const [at, hz] of notes) osc.frequency.setValueAtTime(hz, t + at / 1000);
  // Up in 3 ms and away to nothing: no click at either end.
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(loud, t + 0.003);
  gain.gain.setValueAtTime(loud, t + (ms * 0.6) / 1000);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain); gain.connect(ctx.destination);
  osc.start(t); osc.stop(end);
  phone.last = { at: Date.now(), clock: ctx.currentTime };
  phone.until = Math.max(phone.until, end);
}

/**
 * The phone's sound, for the words (voice.js): the same one the taps play
 * through, so whatever lets a tap be heard lets a word be. `run` is given it
 * and the moment the last tap falls quiet; `no` is called instead when the
 * browser refuses, or takes longer than `late` ms to wake.
 * @param {(ctx: any, from: number) => void} run  @param {{late: number, no: () => void}} opts
 */
export function withSound(run, { late, no }) {
  try {
    wakeSound();
    const ctx = phone.ctx;
    if (!ctx) { no(); return; }
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      try { run(ctx, Math.max(ctx.currentTime + 0.02, phone.until)); phone.last = { at: Date.now(), clock: ctx.currentTime }; } catch { no(); }
    };
    if (ctx.state === "running") { go(); return; }
    // A refusal is often no answer at all, so the wait has an end of its own.
    setTimeout(() => { if (!done) { done = true; no(); } }, late);
    ctx.resume?.()?.then?.(go)?.catch?.(() => {});
  } catch { no(); }
}

/** One sound now, or none. @param {keyof typeof SOUNDS} kind */
export function tapSound(kind) {
  try {
    const what = SOUNDS[kind];
    wakeSound();
    const ctx = phone.ctx;
    if (!ctx || !what) return;
    if (ctx.state === "running") { sound(ctx, what); return; }
    const asked = Date.now();
    ctx.resume?.()?.then?.(() => { if (Date.now() - asked <= LATE_MS) sound(ctx, what); })?.catch?.(() => {});
  } catch { /* never in the way of the next ball */ }
}

const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
/** What the page cannot see for itself: the volume, and a site the browser has muted. */
export const HEARD_NOTHING = "Heard nothing? Turn up the media volume, not the ringer. Then check the browser has not muted this site (its Settings, Site settings, Sound).";

/**
 * The four sounds, one after another, from a tap on a test button, and what
 * the phone did, in words: they were played, or why not.
 * @returns {Promise<{ok: boolean, words: string}>}
 */
export async function testSounds() {
  try {
    const ctx = context();   // a browser that will not make one says why, below
    wakeSound();
    if (!ctx) return { ok: false, words: "This browser cannot make sounds. Try Chrome." };
    const got = { refused: "" };
    if (ctx.state !== "running") Promise.resolve(ctx.resume?.()).catch((e) => { got.refused = e?.message || e?.name || "no reason given"; });
    const from = ctx.currentTime;
    for (let i = 0; i < 20 && !got.refused && !(ctx.state === "running" && ctx.currentTime > from); i++) await wait(100);
    if (got.refused) return { ok: false, words: `The browser refused to play a sound. It said: ${got.refused}` };
    if (ctx.state !== "running") return { ok: false, words: "The browser is holding sound back on this page. Close other apps that are playing, reload SCRBRD and try again." };
    if (!(ctx.currentTime > from)) { drop(); return { ok: false, words: "The phone's sound did not start. Tap the button again. If it still says this, restart the browser." }; }
    let after = 0.03;
    for (const what of Object.values(SOUNDS)) { sound(ctx, what, after); after += what.ms / 1000 + 0.35; }
    await wait(after * 1000);
    return { ok: true, words: `Played four: a ball, a boundary, a wicket, an undo. ${HEARD_NOTHING}` };
  } catch (e) { return { ok: false, words: `The browser refused to play a sound. It said: ${/** @type {any} */ (e)?.message || "no reason given"}` }; }
}
