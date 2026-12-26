import { useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { SoundChoice } from "../ui/soundChoice.jsx";
import { Sheet } from "./ui.jsx";

const TOLD_KEY = "scrbrd:sound-told", TOLD_MS = 6000;

/**
 * The pad's speaker button, at the end of the sync line in every way of
 * scoring: what the pad's sound is, and one tap to change it. Drawn 28 and
 * tapped at 44, as the refused pill beside it is, so the line keeps its height.
 * The first time a pad opens on this phone with the sound off, the button says
 * so for a few seconds, and never again. A phone that is not saying the balls
 * is said here too, once, until it is tapped: the tests are one tap in. So is
 * a voice still being downloaded. The words are in the button, so nothing on
 * the pad moves.
 * @param {{level: "off" | "taps" | "voice", speaks: boolean, loading: boolean, silent: boolean, onOpen: () => void}} props
 *   `speaks`: the voice was chosen and works here; `loading`: it is on its way; `silent`: it was chosen and does not
 */
export function SoundKey({ level, speaks, loading, silent, onOpen }) {
  const [telling, setTelling] = useState(() => {
    try { return level === "off" && localStorage.getItem(TOLD_KEY) === null; } catch { return false; }
  });
  useEffect(() => {
    if (!telling) return undefined;
    const t = setTimeout(() => { setTelling(false); try { localStorage.setItem(TOLD_KEY, "1"); } catch { /* said again next time */ } }, TOLD_MS);
    return () => clearTimeout(t);
  }, [telling]);
  const [seen, setSeen] = useState(false);
  const warn = silent && !seen;
  const word = warn ? "No voice: test" : level === "off" ? (telling ? "Sound is off" : "Off") : speaks ? "Voice" : loading ? "Voice coming" : "Taps";
  const said = level === "off" ? "Sound: off." : speaks ? "Sound: taps and voice." : loading ? "Sound: taps. Downloading the voice." : level === "voice" ? "Sound: taps only. The voice is not working." : "Sound: taps.";
  return (
    <button type="button" onClick={() => { if (silent) setSeen(true); onOpen(); }} className="pressBtn" data-testid="pad-sound" aria-label={`${said} Change it`}
      style={{ display: "inline-flex", alignItems: "center", flexShrink: 0, minHeight: "44px", minWidth: "44px", margin: `var(--pad-held-up,-${T.space.sm}) 0 -${T.space.sm} auto`,
        padding: `0 0 0 ${T.space.sm}`, background: "none", border: "none", cursor: "pointer" }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: T.space.xs, minHeight: "28px", padding: `0 ${T.space.sm}`, boxSizing: "border-box", borderRadius: T.radius.pill,
        background: T.surface.raised, border: `1px solid ${T.line.strong}`, ...T.role.body, lineHeight: "24px", fontWeight: 600, color: T.content.primary }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/>
          {level === "off" ? <path d="M16 9.5l5 5M21 9.5l-5 5"/> : <path d={speaks ? "M15.5 9.5a4 4 0 0 1 0 5M18.5 7a8 8 0 0 1 0 10" : "M15.5 9.5a4 4 0 0 1 0 5"}/>}
        </svg>
        <span>{word}</span>
      </span>
      <span className="sr-only" role="status">{warn ? "This phone is not saying the balls aloud. The taps carry on. The sound button has a test." : ""}</span>
    </button>
  );
}

/** What the button opens: the same choice Settings has, and its test buttons. It records nothing. */
export function SoundSheet({ level, onChoose, onClose }) {
  return (
    <Sheet title="Sound on the pad" onClose={onClose}>
      <div data-testid="pad-sound-sheet" style={{ paddingTop: T.space.sm }}><SoundChoice level={level} onChoose={onChoose}/></div>
    </Sheet>
  );
}
