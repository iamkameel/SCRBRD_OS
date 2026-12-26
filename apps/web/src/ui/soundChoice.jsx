import { useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { tapSound, testSounds } from "../scorer/tapSound.js";
import { hush, keepSoundChoice, onVoices, soundChoice, testVoice, voiceTrouble, voiceWords } from "../scorer/voice.js";

/** The three, and what each does. */
const CHOICES = [
  { value: "off", label: "Off", hint: "The pad makes no sound." },
  { value: "taps", label: "Taps", hint: "A tick for each ball. A boundary, a wicket and an undo each have their own." },
  { value: "voice", label: "Taps and voice", hint: "The taps, then the ball and the score out loud. Never a name." },
];
/** An iPhone's silent switch stops a page's sounds; an Android's ringer does not. */
const volumeWords = () => (/iphone|ipad/i.test(navigator.userAgent)
  ? "They follow the media volume. An iPhone on silent stays silent."
  : "They follow the phone's media volume, not the ringer.");

const line = () => ({ ...T.role.body, margin: 0, color: T.content.secondary, overflowWrap: "anywhere" });

/**
 * Sound on the scoring pad: Off, Taps, Taps and voice — one choice, kept on
 * this phone, drawn on the pad's speaker button and in Settings. Under it what
 * the phone can do, and two test buttons that say in words what happened: a
 * phone that stays silent is found out here, not in the middle of an over.
 * @param {{level?: "off" | "taps" | "voice", onChoose?: (level: any) => void}} props  with none, it keeps the choice itself
 */
export function SoundChoice({ level, onChoose }) {
  const [own, setOwn] = useState(soundChoice);
  const value = level ?? own;
  const choose = onChoose ?? ((/** @type {any} */ next) => { keepSoundChoice(next); setOwn(next); if (next !== "off") tapSound("ball"); });
  const [voice, setVoice] = useState(voiceWords);
  const [trouble] = useState(voiceTrouble);
  const [busy, setBusy] = useState(""), [said, setSaid] = useState("");
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; hush(); }; }, []);
  // The voices can arrive late, and some phones never say so: ask again for a few seconds.
  useEffect(() => {
    const look = () => setVoice(voiceWords());
    look();
    const again = [500, 1500, 4000].map((ms) => setTimeout(look, ms)), stop = onVoices(look);
    return () => { again.forEach(clearTimeout); stop(); };
  }, []);
  const test = async (/** @type {string} */ name, /** @type {() => Promise<{words: string}>} */ run) => {
    setBusy(name); setSaid("");
    const r = await run();
    if (!here.current) return;
    setVoice(voiceWords()); setSaid(r.words); setBusy("");
  };
  const onKey = (/** @type {any} */ e) => {
    const step = /^Arrow(Down|Right)$/.test(e.key) ? 1 : /^Arrow(Up|Left)$/.test(e.key) ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = CHOICES[(CHOICES.findIndex((c) => c.value === value) + step + CHOICES.length) % CHOICES.length].value;
    choose(next);
    e.currentTarget.querySelector(`[data-value="${next}"]`)?.focus();
  };
  const key = (/** @type {string} */ name, /** @type {string} */ words, /** @type {() => Promise<{words: string}>} */ run) => (
    <button type="button" data-testid={`sound-test-${name}`} className="pressBtn os-state" aria-disabled={!!busy} onClick={() => { if (!busy) test(name, run); }}
      style={{ flex: "1 1 140px", minHeight: "48px", padding: `${T.space.xs} ${T.space.md}`, borderRadius: T.radius.md, cursor: "pointer",
        background: T.surface.raised, border: `1px solid ${T.line.strong}`, ...T.role.body, fontWeight: 600, color: T.content.primary }}>
      {busy === name ? "Playing…" : words}
    </button>
  );
  return (
    <div data-testid="sound-choice" style={{ display: "grid", gap: T.space.md, minWidth: 0 }}>
      <div role="radiogroup" aria-label="Sound on the scoring pad" onKeyDown={onKey} style={{ display: "grid", gap: T.space.xs }}>
        {CHOICES.map((c) => {
          const on = c.value === value;
          return (
            <button key={c.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} data-value={c.value}
              data-testid={`sound-${c.value}`} onClick={() => choose(c.value)} className="pressBtn os-state" data-selected={on}
              style={{ width: "100%", minHeight: "48px", padding: `${T.space.sm} ${T.space.md}`, borderRadius: T.radius.md, cursor: "pointer", textAlign: "left",
                display: "flex", alignItems: "center", gap: T.space.md, background: on ? T.surface.raised : T.surface.base,
                border: `1px solid ${on ? T.content.primary : T.line.normal}`, color: T.content.primary }}>
              <span aria-hidden="true" style={{ flexShrink: 0, width: "20px", height: "20px", boxSizing: "border-box", borderRadius: "50%",
                border: `${on ? 6 : 2}px solid ${on ? T.content.primary : T.line.strong}` }}/>
              <span style={{ minWidth: 0, display: "grid", gap: "2px" }}>
                <span style={{ ...T.role.body, fontWeight: 600 }}>{c.label}</span>
                <span style={{ ...T.role.body, fontSize: "13px", lineHeight: 1.35, color: T.content.secondary }}>{c.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p style={line()} data-testid="sound-can">{voice}</p>
      {trouble && !said && <p style={{ ...line(), color: T.content.primary }} data-testid="sound-trouble">The last ball was not said aloud. {trouble}</p>}
      <p style={line()}>{volumeWords()} Kept on this phone.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
        {key("taps", "Play a test sound", testSounds)}
        {key("voice", "Say something", () => testVoice())}
      </div>
      <p role="status" data-testid="sound-said" style={{ ...line(), color: T.content.primary }}>{said}</p>
    </div>
  );
}
