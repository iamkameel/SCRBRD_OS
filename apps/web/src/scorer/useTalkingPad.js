import { useEffect, useRef, useState } from "react";
import { logTalk, scoreWords, asSentence } from "./ballTalk.js";
import { hapticTick } from "./haptic.js";
import { tapSound, wakeSound } from "./tapSound.js";
import { hush, keepSoundChoice, loadVoice, onVoice, soundChoice, speakWords, voiceState, voiceWords } from "./voice.js";

/**
 * The talking pad (SCRBRD-043): after each thing the scorer records, the pad
 * says what the book now holds (ballTalk.js), in SCRBRD's recorded voice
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
  const on = !off && level === "voice", taps = !off && level !== "off";
  const [voice, setVoice] = useState(voiceState);
  // The browser refused: the screen reader's own lines come back (`talking`).
  const [failed, setFailed] = useState(false);
  useEffect(() => { const look = () => setVoice(voiceState()); look(); return onVoice(look); }, []);
  // From this phone's own copy after the first time, signal or none.
  useEffect(() => { if (on) loadVoice(); }, [on]);
  useEffect(() => hush, []);

  const own = useRef(null);
  own.current ??= new WeakMap();
  const talking = on && voice === "ready" && !failed;

  // The finger readies the sound: a phone allows it only from a touch, and puts it to sleep when it locks.
  useEffect(() => {
    if (!taps) return undefined;
    if (navigator.userActivation?.hasBeenActive) wakeSound();
    const kinds = ["pointerdown", "pointerup", "keydown"];
    for (const k of kinds) document.addEventListener(k, wakeSound, true);
    return () => { for (const k of kinds) document.removeEventListener(k, wakeSound, true); };
  }, [taps]);

  const was = useRef({ events, innings });
  useEffect(() => {
    const before = was.current, now = { events, innings };
    was.current = now;
    if (!on || before.events === events) return;
    const how = own.current.get(events);
    if (!how) return;
    try {
      const words = logTalk(before, now, how);
      if (words) speakWords(words, { onHeard: (yes) => setFailed(!yes) });
    } catch { /* never in the way of the next ball */ }
  }, [events, innings, on]);

  return {
    /** Is it saying the balls aloud? The live regions that say the same step aside while it is. */
    talking,
    /** The voice was chosen, whether or not it is here yet: the menu's switch. */
    on,
    /** The voice was chosen and is on its way to this phone. */
    loading: on && (voice === "loading" || voice === "none"),
    /** The voice was chosen and this phone is not saying the balls: the speaker button says so (soundKey.jsx). */
    silent: on && (failed || voice === "failed"),
    /** Where the voice stands, in words, while it is not saying the balls; null when all is well. */
    trouble: on && voice !== "ready" ? voiceWords() : null,
    /** Mark a log as the scorer's own act. @template L @param {L} log @param {"act" | "back"} [how] @returns {L} */
    own: (log, how = "act") => { own.current.set(log, how); return log; },
    /** The choice on this phone: "off", "taps" or "voice" (which plays as taps until the voice is here). */
    level: off ? "off" : level,
    /** A ball went into the book: the buzz, and the sound that says the same. @param {"ball" | "boundary" | "wicket"} kind */
    felt: (kind) => { hapticTick(); if (taps) tapSound(kind); },
    /** A ball was taken back. */
    undone: () => { if (taps) tapSound("undo"); },
    hush,
    /** Choose. It sounds at once: a tick, which is also the touch a phone wants first, and for the voice a sample as soon as it is here. */
    choose: (next, inn) => {
      keepSoundChoice(next); setLevel(next); setFailed(false);
      if (next !== "off") tapSound("ball");
      if (next !== "voice") { hush(); return; }
      let score = "";
      try { if (inn) score = ` ${asSentence(scoreWords(inn))}`; } catch { /* the sample does without */ }
      speakWords(`This is how it will sound.${score}`, { wait: true, onHeard: (yes) => setFailed(!yes) });
    },
  };
}
