/**
 * The talking pad's voice (SCRBRD-043): this phone's own, or none.
 *
 *   - Nothing leaves the phone. Only a voice the browser marks as its own
 *     (`localService`) is used, named on every utterance; a network voice is
 *     never one, and with no local English voice the pad says nothing.
 *   - Off until switched on, remembered on this device like the buzz.
 *   - The newest words cut off the old, so fast scoring never builds a queue.
 *   - It cannot throw, block or delay the next input.
 *   - A phone that says nothing is found out, and the reason kept in words
 *     for the sound screen (ui/soundChoice.jsx).
 */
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

const PREFER = ["en-za", "en-gb"];
// Android writes en_ZA; everyone else en-ZA.
const langOf = (v) => String(v?.lang ?? "").replace("_", "-").toLowerCase();
const rank = (v) => { const at = PREFER.indexOf(langOf(v)); return at < 0 ? PREFER.length : at; };

const isEnglish = (v) => /^en(-|$)/.test(langOf(v));
// Some engines list their network voices as local, and say so in the name.
const isOwn = (v) => v?.localService === true && !/\b(network|online)\b/i.test(`${v.name} ${v.voiceURI}`);
const voices = () => { try { return [...(globalThis.speechSynthesis?.getVoices?.() ?? [])]; } catch { return []; } };

/** This phone's own English voice: South African, then British, then any. Null when it has none. */
export function localVoice() {
  return voices().filter((v) => isEnglish(v) && isOwn(v)).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

const onAndroid = () => /android/i.test(globalThis.navigator?.userAgent ?? "");
const ADD_ONE = "Add one in Settings, General management, Text-to-speech.";

/** Which voice this phone will say the balls in, or why it has none and what to do, in words. */
export function voiceWords() {
  const v = localVoice();
  if (v) return `This phone will use its own voice: ${v.name || langOf(v)}.`;
  if (!globalThis.speechSynthesis) return "This browser cannot speak. The taps still sound.";
  const what = voices().some(isEnglish)
    ? "The only English voices here speak over the internet, and SCRBRD never sends a match to one."
    : `Your ${onAndroid() ? "phone" : "device"} has no English voice of its own.`;
  return onAndroid() ? `${what} ${ADD_ONE}` : `${what} The taps still sound.`;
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

/** The phone's own refusals (SpeechSynthesisErrorEvent), in words. */
const REFUSED = {
  "not-allowed": "The browser would not let this page speak. Tap once on the screen and try again.",
  "audio-busy": "Something else on the phone is using the sound. Close it and try again.",
  "audio-hardware": "The phone's speaker did not answer.",
  network: "That voice needs the internet, so SCRBRD will not use it.",
  "synthesis-unavailable": "The phone's speech is switched off or not installed.",
  "language-unavailable": "The phone's English voice is not downloaded yet.",
  "voice-unavailable": "The phone's English voice is not downloaded yet.",
};
const refusalWords = (/** @type {string | undefined} */ why) => {
  const said = (why && REFUSED[why]) ?? `The phone's voice failed${why ? `. It said: ${why}` : ""}.`;
  return onAndroid() && /unavailable|failed/.test(`${why} ${said}`) ? `${said} Look in Settings, General management, Text-to-speech.` : said;
};
const NEVER_BEGAN = "The phone took the words and never began to speak.";
const BEGIN_MS = 4000;

/** Why the last words were not said, in words, for the sound screen; null when they were, or nothing was tried. */
const last = { trouble: null };
export const voiceTrouble = () => last.trouble;

/**
 * Say `words` now, over whatever was being said. False when it could not be:
 * no voice of this phone's own, or a browser that refused. A phone that takes
 * the words and says nothing is heard of later, through `heard(false)`.
 * @param {string} words
 * @param {{volume?: number, heard?: (yes: boolean, why?: string) => void}} [opts]
 */
export function speakWords(words, { volume = 1, heard = () => {} } = {}) {
  try {
    const synth = globalThis.speechSynthesis, voice = localVoice();
    if (!voice) return false;
    // Only when there is something to cut off: some phones drop a word spoken straight after an idle cancel.
    if (synth.speaking || synth.pending) synth.cancel();
    const u = new globalThis.SpeechSynthesisUtterance(words);
    u.voice = voice; u.lang = voice.lang; u.volume = volume;
    held.words = u;
    let begun = false;
    const done = (yes, why) => { last.trouble = yes ? null : why; heard(yes, why); };
    const began = () => { if (!begun) { begun = true; clearTimeout(slow); done(true); } };
    const slow = setTimeout(() => { if (held.words === u && !begun) done(false, NEVER_BEGAN); }, BEGIN_MS);
    u.onstart = began;
    u.onend = () => { began(); if (held.words === u) held.words = null; };
    // Cut off by the next ball is no fault: that is how the newest words win.
    u.onerror = (e) => { clearTimeout(slow); if (held.words === u && !["interrupted", "canceled"].includes(e?.error)) { held.words = null; done(false, refusalWords(e?.error)); } };
    synth.speak(u);
    return true;
  } catch (e) { last.trouble = `The phone's voice failed. It said: ${e?.message ?? "nothing"}.`; return false; }
}

/**
 * One line out loud, from a tap on a test button, and what the phone did, in
 * words. The list of voices can arrive late (Android fetches it when first
 * asked), so an empty one is asked again before it is believed.
 * @param {string} [line]  @returns {Promise<{ok: boolean, words: string}>}
 */
export async function testVoice(line = "Four. Twelve for one.") {
  for (let i = 0; i < 12 && !localVoice() && !voices().length && globalThis.speechSynthesis; i++) await new Promise((r) => setTimeout(r, 250));
  const voice = localVoice();
  if (!voice) return { ok: false, words: voiceWords() };
  return new Promise((done) => {
    const took = speakWords(line, { heard: (yes, why) => done(yes ? { ok: true, words: `Said “${line}” in ${voice.name || langOf(voice)}.` } : { ok: false, words: why ?? NEVER_BEGAN }) });
    if (!took) done({ ok: false, words: last.trouble ?? voiceWords() });
  });
}

/** Stop talking, mid-word. */
export function hush() {
  held.words = null;
  try { globalThis.speechSynthesis?.cancel?.(); } catch { /* nothing to stop */ }
}
