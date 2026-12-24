import { useEffect, useRef, useState } from "react";
import { logTalk, scoreWords, asSentence } from "./ballTalk.js";
import { hush, localVoice, onVoices, speakWords, sayOn, setSayOn } from "./voice.js";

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
 * @param {{events: any[][], innings: any[], off?: boolean}} o  `off`: never, whatever the switch says (the demo)
 */
export function useTalkingPad({ events, innings, off = false }) {
  const [on, setOn] = useState(sayOn);
  const [voice, setVoice] = useState(() => !!localVoice());
  // The browser refused: the screen reader's own lines come back (`talking`).
  const [failed, setFailed] = useState(false);
  useEffect(() => { const look = () => setVoice(!!localVoice()); look(); return onVoices(look); }, []);
  useEffect(() => hush, []);

  const own = useRef(null);
  own.current ??= new WeakMap();
  const talking = !off && on && voice;

  // After a reload a phone wants a touch before the first word (iOS): the
  // first tap on the pad says nothing, out loud. Turning the switch on is that
  // touch, so a tap after it does not cut the sample off.
  const touched = useRef(false);
  useEffect(() => {
    if (!talking || touched.current) return;
    const first = () => { if (!touched.current) { touched.current = true; speakWords("", { volume: 0 }); } };
    document.addEventListener("click", first, { capture: true, once: true });
    return () => document.removeEventListener("click", first, { capture: true });
  }, [talking]);

  const was = useRef({ events, innings });
  useEffect(() => {
    const before = was.current, now = { events, innings };
    was.current = now;
    if (!talking || before.events === events) return;
    const how = own.current.get(events);
    if (!how) return;
    try {
      const words = logTalk(before, now, how);
      if (words) setFailed(!speakWords(words));
    } catch { /* never in the way of the next ball */ }
  }, [events, innings, talking]);

  return {
    /** Is it saying the balls aloud? The live regions that say the same step aside while it is. */
    talking: talking && !failed,
    on: talking,
    /** Asked as the menu opens: some phones never say that their voices have arrived. */
    hasVoice: () => !!localVoice(),
    /** Mark a log as the scorer's own act. @template L @param {L} log @param {"act" | "back"} [how] @returns {L} */
    own: (log, how = "act") => { own.current.set(log, how); return log; },
    /** The switch: on says a sample, which is also the touch a phone wants first; off stops mid-word. */
    set: (next, inn) => {
      const can = next && !!localVoice();
      setSayOn(can); setOn(can); setVoice(!!localVoice()); setFailed(false);
      if (!can) { hush(); return; }
      touched.current = true;
      let score = "";
      try { if (inn) score = ` ${asSentence(scoreWords(inn))}`; } catch { /* the sample does without */ }
      speakWords(`This is how it will sound.${score}`);
    },
  };
}
