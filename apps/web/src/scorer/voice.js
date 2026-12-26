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

/** The voice that last began to speak on this device: a phone can list a voice it has not downloaded, so being listed proves nothing. */
export const VOICE_KEY = "scrbrd:voice";
const nameOf = (v) => String(v.voiceURI || v.name || langOf(v));
const nameIn = (v) => v.name || langOf(v);
const spoke = () => { try { return localStorage.getItem(VOICE_KEY); } catch { return null; } };
/** Voices that were asked and said nothing since the page opened: tried last. @type {Set<string>} */
const dumb = new Set();

/**
 * This phone's own English voices, in the order they are tried: the one that
 * last spoke here, then South African, then British, then any; one that has
 * said nothing goes to the back. THE choice of voice is made here and nowhere else.
 */
function ownVoices() {
  const known = spoke(), at = (v) => (dumb.has(nameOf(v)) ? 100 : nameOf(v) === known ? -1 : rank(v));
  return voices().filter((v) => isEnglish(v) && isOwn(v)).sort((a, b) => at(a) - at(b));
}
/** The one to speak in now. Null when the phone has none. */
export const localVoice = () => ownVoices()[0] ?? null;
function itSpoke(voice) {
  dumb.delete(nameOf(voice));
  try { if (spoke() !== nameOf(voice)) localStorage.setItem(VOICE_KEY, nameOf(voice)); } catch { /* private window */ }
}

const onAndroid = () => /android/i.test(globalThis.navigator?.userAgent ?? "");
const ADD_ONE = "Add one in Settings, General management, Text-to-speech.";

/** Which voice this phone will say the balls in, or why it has none and what to do, in words. */
export function voiceWords() {
  const v = localVoice();
  if (v) return `This phone will use its own voice: ${nameIn(v)}.`;
  // Android's browsers all speak; a window inside another app (a WebView) has no speech at all.
  if (!globalThis.speechSynthesis) return onAndroid() ? "This window can't speak. Open SCRBRD in Chrome to hear the words. The taps still sound here." : "This browser cannot speak. The taps still sound.";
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
// `primed`: the engine was last given primeVoice()'s empty word, which is never something to cut off.
const held = { words: null, primed: false };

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
const NEVER_BEGAN = "The phone took the words and never began to speak, twice.";
/** How long a phone may take to begin before it is asked again, and the pause between stopping it and asking. */
const BEGIN_MS = 2500, AGAIN_MS = 250;

/** Why the last words were not said, in words, for the sound screen; null when they were, or nothing was tried. */
const last = { trouble: null };
export const voiceTrouble = () => last.trouble;

/**
 * How an utterance is given its voice: the ONE place, so a phone that will not
 * speak in a voice named this way is put right here. The voice is always one
 * of this phone's own (localVoice()). The language is written as the web
 * writes it, en-ZA: Android's list says en_ZA, which is not a language tag.
 */
function utterance(words, voice, volume = 1) {
  const u = new globalThis.SpeechSynthesisUtterance(words);
  u.voice = voice; u.lang = String(voice.lang).replace("_", "-"); u.volume = volume;
  return u;
}

/**
 * Say `words` now, over whatever was being said. False when it could not be:
 * no voice of this phone's own, or a browser that refused. A phone that takes
 * the words and never begins, or whose voice fails (an engine left stuck, a
 * word dropped straight after a cancel, a voice listed and not downloaded), is
 * stopped and asked once more after a pause, in its next own English voice when
 * it has one; if it still says nothing, `onHeard(false)` says so.
 * @param {string} words
 * @param {{onHeard?: (yes: boolean, why?: string) => void}} [opts]
 */
export function speakWords(words, { onHeard = () => {} } = {}) {
  try {
    const synth = globalThis.speechSynthesis, voice = localVoice();
    if (!voice) return false;
    // Only when there is something to cut off: some phones drop a word spoken straight after an idle cancel.
    if ((synth.speaking || synth.pending) && !held.primed) synth.cancel();
    held.primed = false;
    const tell = (yes, why) => { last.trouble = yes ? null : why; onHeard(yes, why); };
    const say = (/** @type {any} */ v, /** @type {boolean} */ again) => {
      const u = utterance(words, v);
      held.words = u;
      // The newest words are still these: a later ball, or hush(), has not taken their place.
      const mine = () => held.words === u;
      let over = false;   // it began, or it was given up on
      const silent = (/** @type {string} */ why) => {
        if (over || !mine()) return;
        over = true; clearTimeout(slow);
        dumb.add(nameOf(v));
        if (ownVoices().every((x) => dumb.has(nameOf(x)))) { dumb.clear(); if (!again) dumb.add(nameOf(v)); }
        if (again) { tell(false, why); return; }
        try { synth.cancel(); } catch { /* asked again all the same */ }
        setTimeout(() => {
          if (!mine()) return;
          try { say(localVoice() ?? v, true); } catch (e) { tell(false, failedWords(e)); }
        }, AGAIN_MS);
      };
      const slow = setTimeout(() => silent(NEVER_BEGAN), BEGIN_MS);
      const began = () => { if (!over) { over = true; clearTimeout(slow); itSpoke(v); tell(true); } };
      u.onstart = began;
      u.onend = () => { began(); if (mine()) held.words = null; };
      u.onerror = (e) => {
        // Cut off by the next ball is no fault: that is how the newest words win.
        if (["interrupted", "canceled"].includes(e?.error)) return;
        // The browser's own no is the page's, not this voice's: another voice would be refused too.
        if (e?.error === "not-allowed") { clearTimeout(slow); if (mine()) { over = true; held.words = null; tell(false, refusalWords(e.error)); } return; }
        silent(refusalWords(e?.error));
      };
      synth.speak(u);
    };
    say(voice, false);
    return true;
  } catch (e) { last.trouble = failedWords(e); return false; }
}
const failedWords = (/** @type {any} */ e) => `The phone's voice failed. It said: ${e?.message ?? "nothing"}.`;

/**
 * An iPhone lets a page speak only once it has spoken from a touch, so the
 * first touch says an empty word. No other phone is given one: any tap will do
 * there, and an empty word may never end and leave the engine stuck.
 */
export function primeVoice() {
  try {
    const nav = globalThis.navigator, voice = localVoice();
    if (!voice || !(/iphone|ipad|ipod/i.test(nav.userAgent) || (/macintosh/i.test(nav.userAgent) && nav.maxTouchPoints > 1))) return;
    held.primed = true;
    globalThis.speechSynthesis.speak(utterance("", voice, 0));
  } catch { /* the first ball tries for itself */ }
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
    const took = speakWords(line, { onHeard: (yes, why) => done(yes ? { ok: true, words: `Said it, in ${nameIn(localVoice() ?? voice)}. Heard nothing? Turn up the media volume, not the ringer.` } : { ok: false, words: why ?? NEVER_BEGAN }) });
    if (!took) done({ ok: false, words: last.trouble ?? voiceWords() });
  });
}

/** Stop talking, mid-word. */
export function hush() {
  held.words = null;
  try { globalThis.speechSynthesis?.cancel?.(); } catch { /* nothing to stop */ }
}
