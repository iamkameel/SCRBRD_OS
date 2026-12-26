import { useEffect, useRef, useState } from "react";
import { logTalk, scoreWords, asSentence } from "./ballTalk.js";
import { hapticTick } from "./haptic.js";
import { tapSound, wakeSound } from "./tapSound.js";
import { hush, keepSoundChoice, localVoice, onVoices, primeVoice, soundChoice, speakWords } from "./voice.js";

/**
 * The talking pad (SCRBRD-043): after each thing the scorer records, the pad
 * says what the book now holds (ballTalk.js), in this phone's own voice
 * (voice.js), when the scorer has switched it on.
 *
 * It watches the log and its fold, after the fact, and nothing waits for it:
 * whatever it does or fails to do, the ball is already recorded.
 *
 * IT SPEAKS ONLY FOR A LOG THE SCORER'S OWN ACT MADE. The pad's log is also
 * replaced whole: read from the phone on a reload, taken from the server at a
 * handover. Those are not balls being scored, so the pad stays silent and
 * starts from them. The engine passes each log its own acts make through
 * `own()`; one that did not come that way is never spoken for.
 *
 * THE TAPS (tapSound.js) are the other half of the same choice: Off, Taps, or
 * Taps and voice. They sound where the buzz does (`felt`), from the tap itself.
 *
 * @param {{events: any[][], innings: any[], off?: boolean}} o  `off`: never, whatever the switch says (the demo)
 */
export function useTalkingPad({ events, innings, off = false }) {
  const [level, setLevel] = useState(soundChoice);
  const on = level === "voice", taps = !off && level !== "off";
  const [voice, setVoice] = useState(() => !!localVoice());
  // The browser refused: the screen reader's own lines come back (`talking`).
  const [failed, setFailed] = useState(false);
  useEffect(() => { const look = () => setVoice(!!localVoice()); look(); return onVoices(look); }, []);
  useEffect(() => hush, []);

  const own = useRef(null);
  own.current ??= new WeakMap();
  const talking = !off && on && voice;

  // After a reload an iPhone wants a touch before the first word. Turning the
  // switch on is that touch, so a tap after it does not cut the sample off.
  const touched = useRef(false);
  useEffect(() => {
    if (!talking || touched.current) return undefined;
    const first = () => { if (!touched.current) { touched.current = true; primeVoice(); } };
    document.addEventListener("click", first, { capture: true, once: true });
    return () => document.removeEventListener("click", first, { capture: true });
  }, [talking]);

  // A voice that has not arrived a few seconds after the pad opened is a missing one.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const t = setTimeout(() => setWaited(true), 5000); return () => clearTimeout(t); }, []);

  // The finger readies the taps: a phone allows sound only from a touch, and puts it to sleep when it locks.
  // It looks for the voice again too: some phones never say that theirs has arrived.
  useEffect(() => {
    if (!taps) return undefined;
    const ready = () => { wakeSound(); if (on) setVoice(!!localVoice()); };
    if (navigator.userActivation?.hasBeenActive) ready();
    const kinds = ["pointerdown", "pointerup", "keydown"];
    for (const k of kinds) document.addEventListener(k, ready, true);
    return () => { for (const k of kinds) document.removeEventListener(k, ready, true); };
  }, [taps, on]);

  const was = useRef({ events, innings });
  useEffect(() => {
    const before = was.current, now = { events, innings };
    was.current = now;
    if (!talking || before.events === events) return;
    const how = own.current.get(events);
    if (!how) return;
    try {
      const words = logTalk(before, now, how);
      if (words) setFailed(!speakWords(words, { onHeard: (yes) => setFailed(!yes) }));
    } catch { /* never in the way of the next ball */ }
  }, [events, innings, talking]);

  return {
    /** Is it saying the balls aloud? The live regions that say the same step aside while it is. */
    talking: talking && !failed,
    on: talking,
    /** The voice was chosen and this phone is not saying the balls: the speaker button says so (soundKey.jsx). */
    silent: !off && on && (failed || (!voice && waited)),
    /** Asked as the menu opens: some phones never say that their voices have arrived. */
    hasVoice: () => !!localVoice(),
    /** Mark a log as the scorer's own act. @template L @param {L} log @param {"act" | "back"} [how] @returns {L} */
    own: (log, how = "act") => { own.current.set(log, how); return log; },
    /** The choice on this phone: "off", "taps" or "voice" (which a phone with no voice of its own plays as taps). */
    level: off ? "off" : level,
    /** A ball went into the book: the buzz, and the sound that says the same. @param {"ball" | "boundary" | "wicket"} kind */
    felt: (kind) => { hapticTick(); if (taps) tapSound(kind); },
    /** A ball was taken back. */
    undone: () => { if (taps) tapSound("undo"); },
    hush,
    /** Choose. It sounds at once: a tick, and for the voice a sample, which is also the touch a phone wants first. */
    choose: (next, inn) => {
      keepSoundChoice(next); setLevel(next); setVoice(!!localVoice()); setFailed(false);
      if (next !== "off") tapSound("ball");
      if (next !== "voice" || !localVoice()) { hush(); return; }
      touched.current = true;
      let score = "";
      try { if (inn) score = ` ${asSentence(scoreWords(inn))}`; } catch { /* the sample does without */ }
      setFailed(!speakWords(`This is how it will sound.${score}`, { onHeard: (yes) => setFailed(!yes) }));
    },
  };
}
