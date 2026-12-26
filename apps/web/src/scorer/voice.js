/**
 * The talking pad's voice (SCRBRD-043): recordings of our own, joined.
 *
 *   - It asks nothing of the phone but a speaker: a window with no speech of
 *     its own says every ball too. The recordings hold no name.
 *   - Fetched only once the voice is chosen, then kept by the service worker
 *     (cache first), so a ground with no signal has it.
 *   - It plays through the taps' own sound (tapSound.js).
 *   - The newest words cut off the old, so fast scoring never builds a queue.
 *   - It cannot throw, block or delay the next input. What went wrong is kept
 *     in words for the sound screen (ui/soundChoice.jsx).
 *
 * How the recordings are made: tools/pad-voice/README.md.
 */
import { HEARD_NOTHING, withSound } from "./tapSound.js";
import { clipsFor } from "./voiceClips.js";

export const SAY_KEY = "scrbrd:say";

/** The pad's sound, one choice for this device: "off", "taps" (tapSound.js) or "voice", which is the taps and the words. */
export function soundChoice() {
  try { return { on: "voice", taps: "taps" }[localStorage.getItem(SAY_KEY)] ?? "off"; } catch { return "off"; }
}

/** Keep the choice on this device. Off stores nothing. @param {"off" | "taps" | "voice"} level */
export function keepSoundChoice(level) {
  try {
    if (level === "off") localStorage.removeItem(SAY_KEY);
    else localStorage.setItem(SAY_KEY, level === "voice" ? "on" : "taps");
  } catch { /* private window: the choice lasts as long as the page */ }
}

// One recording of every piece, and where each one is in it: [ms from the mark, ms long].
const SOUND = new URL("./voice/pad.mp3", import.meta.url).href;
const TABLE = new URL("./voice/pad.json", import.meta.url).href;

/** @typedef {"none" | "loading" | "ready" | "failed"} VoiceState */
/** @type {{state: VoiceState, why: string, kept: boolean, buffer: any, mark: number, table: Record<string, [number, number]>, going: Promise<boolean> | null, tried: number}} */
const voice = { state: "none", why: "", kept: false, buffer: null, mark: 0, table: {}, going: null, tried: 0 };
/** @type {Set<() => void>} */
const listeners = new Set();
const now = (/** @type {Partial<typeof voice>} */ is) => { Object.assign(voice, is); for (const fn of listeners) fn(); };

export const voiceState = () => voice.state;
/** Call back when the voice starts to arrive, arrives or fails. @param {() => void} fn  @returns {() => void} */
export function onVoice(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; }

const NO_SOUND = "This browser cannot make sounds. Try Chrome.";
const NO_FILE = "The voice could not be downloaded. It needs the internet once, and is tried again by itself. The taps still sound.";
const NO_PLAY = "This browser could not play the voice. The taps still sound.";

/** Where the voice stands, in words, for the menu and the sound screen. */
export function voiceWords() {
  switch (voice.state) {
    case "ready": return voice.kept ? "The voice is on this phone. It needs no signal." : "The voice is downloaded.";
    case "loading": return "Downloading the voice. The taps sound meanwhile.";
    case "failed": return voice.why;
    default: return "The voice is downloaded once, about half a megabyte, then kept on this phone for when there is no signal.";
  }
}

/** Decoded at the recordings' own rate where the browser will, which is half the memory. @param {ArrayBuffer} bytes */
async function decode(bytes) {
  const Off = globalThis.OfflineAudioContext ?? /** @type {any} */ (globalThis).webkitOfflineAudioContext;
  const at = (/** @type {number} */ rate) => new Promise((yes, no) => { new Off(1, 1, rate).decodeAudioData(bytes.slice(0), yes, no)?.catch?.(no); });
  try { return await at(24000); } catch { return at(44100); }
}

/** Where the file's opening mark is, in seconds: phones differ by some milliseconds in what they drop from the front of an mp3. */
function markOf(/** @type {any} */ buffer) {
  const data = buffer.getChannelData(0), at = data.subarray(0, buffer.sampleRate).findIndex((/** @type {number} */ x) => Math.abs(x) > 0.3);
  if (at < 0) throw new Error("no mark");
  return at / buffer.sampleRate;
}

async function get(/** @type {string} */ url) {
  const res = await fetch(url, { signal: globalThis.AbortSignal?.timeout?.(120_000) });
  // The host answers a file it does not have with the app's page.
  if (!res.ok || /html/.test(res.headers.get("content-type") ?? "")) throw new Error("not the file");
  return res;
}

const keptHere = async () => { try { return !!(await caches.match(SOUND)) && !!(await caches.match(TABLE)); } catch { return false; } };
const AGAIN_MS = 15_000;

/**
 * Fetch the voice, once. True when it can speak. One that failed is tried again
 * when the signal comes back, by the next ball once some seconds have passed,
 * or at once when somebody asks (`asked`).
 * @returns {Promise<boolean>}
 */
export function loadVoice({ asked = false } = {}) {
  if (voice.state === "ready") return Promise.resolve(true);
  if (voice.going) return voice.going;
  if (!asked && voice.state === "failed" && Date.now() - voice.tried < AGAIN_MS) return Promise.resolve(false);
  now({ state: "loading" });
  voice.going = (async () => {
    if (!(globalThis.AudioContext ?? /** @type {any} */ (globalThis).webkitAudioContext)) { now({ state: "failed", why: NO_SOUND }); return false; }
    let why = NO_FILE;
    try {
      const [bytes, table] = await Promise.all([get(SOUND).then((r) => r.arrayBuffer()), get(TABLE).then((r) => r.json())]);
      why = NO_PLAY;
      const buffer = await decode(bytes);
      now({ state: "ready", why: "", buffer, table, mark: markOf(buffer) });
      // The service worker keeps it as it passes; said only once that is so.
      const look = async () => { if (await keptHere()) now({ kept: true }); };
      look(); setTimeout(look, 1500)?.unref?.();
      return true;
    } catch { now({ state: "failed", why }); return false; }
  })().finally(() => { voice.going = null; voice.tried = Date.now(); });
  return voice.going;
}
globalThis.addEventListener?.("online", () => { if (voice.state === "failed" && soundChoice() === "voice") loadVoice({ asked: true }); });

/** What is being said: its volume and its pieces. `turn` counts the lines, so an older one knows it is over. @type {{turn: number, gain: any, playing: any[]}} */
const line = { turn: 0, gain: null, playing: [] };

/** Why the last words were not said, in words, for the sound screen; null when they were, or nothing was tried. */
const last = { trouble: /** @type {string | null} */ (null) };
export const voiceTrouble = () => last.trouble;

const REFUSED = "The browser would not play a sound. Tap once on the screen and try again.";
const STUCK = "The phone's sound did not start. Close other apps that are playing, then try again.";
/** The joins inside a sentence and between two, in seconds; how long a ball's words may be late; when to look whether the sound is moving. */
const JOIN = 0.02, STOP = 0.22, LATE_MS = 1500, LOOK_MS = 500;

/** Stop talking, mid-word, without a click. */
export function hush() {
  line.turn += 1;
  const { gain, playing } = line;
  line.gain = null; line.playing = [];
  try {
    if (!gain) return;
    const t = gain.context.currentTime;
    gain.gain.setValueAtTime(1, t); gain.gain.linearRampToValueAtTime(0, t + 0.012);
    for (const p of playing) p.stop(t + 0.015);
  } catch { /* nothing to stop */ }
}

/**
 * Say `words` now, over whatever was being said. Words for a ball that would
 * come late (the voice still arriving, the phone slow to wake) are not said at
 * all; `wait` is for a sample somebody is waiting to hear.
 * @param {string} words
 * @param {{wait?: boolean, onHeard?: (yes: boolean, why?: string) => void}} [opts]
 */
export function speakWords(words, { wait = false, onHeard = () => {} } = {}) {
  try {
    hush();
    const mine = line.turn, asked = Date.now();
    const tell = (/** @type {boolean} */ yes, why = "") => { if (line.turn !== mine) return; last.trouble = yes ? null : why; onHeard(yes, why); };
    const say = () => withSound((ctx, from) => {
      if (line.turn !== mine) return;
      const gain = ctx.createGain(), playing = [];
      gain.connect(ctx.destination);
      let t = from;
      for (const sentence of clipsFor(words, voice.table)) {
        for (const clip of sentence) {
          const [at, ms] = voice.table[clip], piece = ctx.createBufferSource();
          piece.buffer = voice.buffer; piece.connect(gain);
          piece.start(t, voice.mark + at / 1000, ms / 1000);
          playing.push(piece); t += ms / 1000 + JOIN;
        }
        t += STOP - JOIN;
      }
      line.gain = gain; line.playing = playing;
      const clock = ctx.currentTime;
      setTimeout(() => tell(ctx.currentTime > clock, STUCK), LOOK_MS);
    }, { late: LATE_MS, no: () => tell(false, REFUSED) });
    if (voice.state === "ready") { say(); return; }
    loadVoice({ asked: wait }).then((here) => {
      if (line.turn !== mine) return;
      if (!here) tell(false, voice.why);
      else if (wait || Date.now() - asked <= LATE_MS) say();
    });
  } catch { /* never in the way of the next ball */ }
}

/**
 * One line out loud, from a tap on a test button, and what the phone did, in words.
 * @param {string} [words]  @returns {Promise<{ok: boolean, words: string}>}
 */
export async function testVoice(words = "Four. Twelve for one.") {
  if (!(await loadVoice({ asked: true }))) return { ok: false, words: voice.why };
  return new Promise((done) => {
    speakWords(words, { wait: true, onHeard: (yes, why) => done(yes ? { ok: true, words: `Said: ${words} ${HEARD_NOTHING}` } : { ok: false, words: why || STUCK }) });
    // Cut off by something else said meanwhile: the button is never left waiting.
    setTimeout(() => done({ ok: true, words: "Something else was said over it. Try again." }), LATE_MS + LOOK_MS + 500);
  });
}
