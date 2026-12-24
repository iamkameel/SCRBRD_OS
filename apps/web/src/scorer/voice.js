/**
 * The talking pad's voice (SCRBRD-043): this phone's own, or none.
 *
 *   - Nothing leaves the phone. Only a voice the browser marks as its own
 *     (`localService`) is used, named on every utterance; a network voice is
 *     never one, and with no local English voice the pad says nothing.
 *   - Off until switched on, remembered on this device like the buzz.
 *   - The newest words cut off the old, so fast scoring never builds a queue.
 *   - It cannot throw, block or delay the next input.
 */
export const SAY_KEY = "scrbrd:say";

/** Is "Say each ball" switched on for this device? Off unless switched on. */
export function sayOn() {
  try { return localStorage.getItem(SAY_KEY) === "on"; } catch { return false; }
}

/** Switch it on or off for this device. Off stores nothing. */
export function setSayOn(on) {
  try {
    if (on) localStorage.setItem(SAY_KEY, "on");
    else localStorage.removeItem(SAY_KEY);
  } catch { /* private window: the choice lasts as long as the page */ }
}

const PREFER = ["en-za", "en-gb"];
// Android writes en_ZA; everyone else en-ZA.
const langOf = (v) => String(v?.lang ?? "").replace("_", "-").toLowerCase();
const rank = (v) => { const at = PREFER.indexOf(langOf(v)); return at < 0 ? PREFER.length : at; };

/** This phone's own English voice: South African, then British, then any. Null when it has none. */
export function localVoice() {
  try {
    return [...(globalThis.speechSynthesis?.getVoices?.() ?? [])]
      .filter((v) => v?.localService === true && /^en(-|$)/.test(langOf(v)))
      // Some engines list their network voices as local, and say so in the name.
      .filter((v) => !/\b(network|online)\b/i.test(`${v.name} ${v.voiceURI}`))
      .sort((a, b) => rank(a) - rank(b))[0] ?? null;
  } catch { return null; }
}

/** Call back when the phone's list of voices arrives or changes. @returns {() => void} */
export function onVoices(fn) {
  try {
    const synth = globalThis.speechSynthesis;
    synth?.addEventListener?.("voiceschanged", fn);
    return () => { try { synth?.removeEventListener?.("voiceschanged", fn); } catch { /* gone */ } };
  } catch { return () => {}; }
}

// Held so the browser cannot collect it mid-word (a long-standing Chrome bug).
const held = { words: null };

/**
 * Say `words` now, over whatever was being said. False when it could not be:
 * no voice of this phone's own, or a browser that refused.
 * @param {string} words  @param {{volume?: number}} [opts]
 */
export function speakWords(words, { volume = 1 } = {}) {
  try {
    const synth = globalThis.speechSynthesis, voice = localVoice();
    if (!voice) return false;
    // Only when there is something to cut off: some phones drop a word spoken straight after an idle cancel.
    if (synth.speaking || synth.pending) synth.cancel();
    const u = new globalThis.SpeechSynthesisUtterance(words);
    u.voice = voice; u.lang = voice.lang; u.volume = volume;
    held.words = u;
    u.onend = () => { if (held.words === u) held.words = null; };
    synth.speak(u);
    return true;
  } catch { return false; }
}

/** Stop talking, mid-word. */
export function hush() {
  held.words = null;
  try { globalThis.speechSynthesis?.cancel?.(); } catch { /* nothing to stop */ }
}
