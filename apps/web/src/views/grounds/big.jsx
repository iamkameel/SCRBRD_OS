/**
 * Big controls for a hand in a glove, in the sun (docs/design/GROUND_STAFF.md §1): every target at least 64px high, a
 * picture and a word together, the dark ink on the light ground (or the other way round after dark), and what is
 * chosen turned inside out, so it is told by more than its colour.
 */
import { useEffect, useRef } from "react";
import { D, T, inkOn } from "../../design/tokens.js";
import { Icon } from "../../ui/icons.jsx";

export const BIG_TARGET = 64;

/** The words of this screen: 14px at the least, in the primary ink. @param {any} [sx] */
export const sayStyle = (sx) => ({ fontFamily: D.body, fontSize: "15px", lineHeight: 1.45, color: D.textPrimary, margin: "0 0 10px", ...sx });

/** The pictures nobody else draws, on the icons' own 24 grid: a boot stud in ground that takes it more or less, a roller, speed. */
const DRAWN = {
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2",
  hard: "M2 14h20 M9 4h6l-3 9z",
  firm: "M2 14h7l3 3 3-3h7 M9 6h6l-3 9z",
  soft: "M2 12h5l5 8 5-8h5 M8 6h8l-4 11z",
  slow: "M9 5l7 7-7 7",
  medium: "M5 5l7 7-7 7 M12 5l7 7-7 7",
  quick: "M2 5l6 7-6 7 M9 5l6 7-6 7 M16 5l6 7-6 7",
  even: "M4 9h16 M4 15h16",
  light: "M12 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 15l8-10 M2 19h20",
  heavy: "M9 7a6 6 0 1 0 0 12 6 6 0 0 0 0-12z M9 13L21 4 M2 19h20",
  mow: "M3 20h18 M5 20v-5 M9 20v-5 M13 20v-9 M17 20V9 M21 20v-8",
  strip: "M8 3h8v18H8z M8 7h8 M8 17h8",
  mark: "M4 6v12 M20 6v12 M4 12h16",
  sprinkler: "M12 21v-9 M8 21h8 M12 9V3 M7 10L3 6 M17 10l4-4 M5 14H2 M22 14h-3",
  borehole: "M4 21h16 M9 21V9h6v12 M12 9V4h6v4 M18 11v1",
  nowater: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z M4 4l16 17",
};

/** @param {{ name: string, size?: number }} p */
export function Picture({ name, size = 28 }) {
  const d = DRAWN[name];
  if (!d) return <Icon name={name} size={size}/>;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d}/>
    </svg>
  );
}

const face = (/** @type {boolean} */ on) => ({
  background: on ? D.textPrimary : D.surf2, color: on ? T.surface.canvas : D.textPrimary,
  border: `2px solid ${on ? D.textPrimary : T.line.strong}`,
});

/** Held this long, a button opens its details instead of doing its one thing. */
const HOLD_MS = 500;

/**
 * A picture over its word; `on` undefined for one that acts rather than chooses. `onHold`, where it has more to say:
 * held, it opens that and not the tap's one thing (whoever cannot hold has a button in words for the same).
 * @param {{ picture: string, word: string, on?: boolean, onClick: () => void, onHold?: () => void, testid?: string }} p
 */
export function PictureButton({ picture, word, on, onClick, onHold, testid }) {
  const timer = useRef(/** @type {any} */ (null)), held = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const holding = onHold ? {
    onPointerDown: () => { held.current = false; stop(); timer.current = setTimeout(() => { held.current = true; onHold(); }, HOLD_MS); },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop, onContextMenu: (/** @type {any} */ e) => e.preventDefault(),
  } : {};
  return (
    <button type="button" className="pressBtn" aria-pressed={on} {...holding} data-testid={testid}
      onClick={() => { stop(); if (held.current) { held.current = false; return; } onClick(); }} style={{
        ...face(on === true), minHeight: "76px", minWidth: 0, padding: "8px 2px", borderRadius: D.md, cursor: "pointer", display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center", gap: "6px", fontFamily: D.body, fontSize: "15px", fontWeight: 600, lineHeight: 1.2,
        ...(onHold ? { userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", touchAction: "manipulation" } : {}),
      }}>
      <Picture name={picture}/>{word}
    </button>
  );
}

/**
 * One question, its answers side by side. Tapping the chosen one again takes it back.
 * @param {{ label: string, options: { value: any, word: string, picture: string }[], value: any, onChange: (v: any) => void, testid: string }} p
 */
export function PictureRow({ label, options, value, onChange, testid }) {
  return (
    <div role="group" aria-label={label} style={{ marginBottom: "16px" }}>
      <div aria-hidden="true" style={sayStyle({ fontWeight: 700, marginBottom: "6px" })}>{label}</div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(${BIG_TARGET}px, 1fr))`, gap: "8px" }}>
        {options.map((o) => (
          <PictureButton key={String(o.value)} picture={o.picture} word={o.word} on={value === o.value} testid={`${testid}-${o.value}`}
            onClick={() => onChange(value === o.value ? null : o.value)}/>
        ))}
      </div>
    </div>
  );
}

/**
 * A number by big minus and plus, from what it last was. With nothing held, the first tap lands on `start`.
 * @param {{ label: string, value: number | null, words: (n: number) => string, step: number, min: number, max: number, start: number, onChange: (n: number) => void, testid: string }} p
 */
export function Stepper({ label, value, words, step, min, max, start, onChange, testid }) {
  const go = (/** @type {number} */ by) => onChange(value == null ? start : Math.min(max, Math.max(min, value + by)));
  const key = (/** @type {string} */ sign, /** @type {number} */ by, /** @type {string} */ name) => (
    <button type="button" className="pressBtn" aria-label={`${label}: ${name}`} onClick={() => go(by)} data-testid={`${testid}-${name}`} style={{
      ...face(false), width: "76px", height: `${BIG_TARGET}px`, borderRadius: D.md, fontFamily: D.head, fontSize: "30px", fontWeight: 700, cursor: "pointer",
    }}>{sign}</button>
  );
  return (
    <div role="group" aria-label={label} style={{ marginBottom: "16px" }}>
      <div aria-hidden="true" style={sayStyle({ fontWeight: 700, marginBottom: "6px" })}>{label}</div>
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        {key("−", -step, "less")}
        <output data-testid={testid} style={{ flex: 1, textAlign: "center", fontFamily: D.head, fontSize: "20px", fontWeight: 700, color: D.textPrimary }}>
          {value == null ? "Not said" : words(value)}
        </output>
        {key("+", step, "more")}
      </div>
    </div>
  );
}

/**
 * A wide button. `main` is the one that sends, `stop` the one that closes the ground.
 * @param {{ children: any, onClick: () => void, kind?: "main" | "stop" | "quiet", disabled?: boolean, [k: string]: any }} p
 */
export function BigButton({ children, onClick, kind = "quiet", disabled = false, ...rest }) {
  const fill = kind === "main" ? D.textPrimary : kind === "stop" ? D.rose : D.surf2;
  return (
    <button type="button" className="pressBtn" onClick={onClick} disabled={disabled} {...rest} style={{
      minHeight: `${BIG_TARGET}px`, width: "100%", padding: "10px 14px", borderRadius: D.md, cursor: disabled ? "not-allowed" : "pointer",
      background: fill, color: kind === "main" ? T.surface.canvas : kind === "stop" ? inkOn(D.rose) : D.textPrimary,
      border: `2px solid ${kind === "quiet" ? T.line.strong : fill}`, opacity: disabled ? 0.5 : 1,
      fontFamily: D.head, fontSize: "16px", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", textAlign: "center",
    }}>{children}</button>
  );
}

/**
 * A note, and no keyboard until it is asked for. `reads` says who will read it, beside the box.
 * @param {{ value: string | null, open: boolean, onOpen: () => void, onChange: (v: string) => void, reads: string, id: string, testid: string, label?: string }} p
 */
export function Note({ value, open, onOpen, onChange, reads, id, testid, label = "Note" }) {
  if (!open) {
    return (
      <div style={{ marginBottom: "16px" }}>
        {value && <p style={sayStyle()}>{label.replace(/\?$/, "")}: {value}</p>}
        <BigButton onClick={onOpen} data-testid={`${testid}-open`}><Picture name="pencil" size={22}/>{label !== "Note" ? label : value ? "Change the note" : "Add a note"}</BigButton>
      </div>
    );
  }
  return (
    <div style={{ marginBottom: "16px" }}>
      <label htmlFor={id} style={{ ...sayStyle({ fontWeight: 700, marginBottom: "6px" }), display: "block" }}>{label}</label>
      <textarea id={id} data-testid={testid} value={value ?? ""} onChange={(e) => onChange(e.target.value)} rows={3} maxLength={2000} aria-describedby={`${id}-reads`}
        style={{ width: "100%", padding: "12px", background: D.surf2, border: `2px solid ${T.content.tertiary}`, borderRadius: D.md, color: D.textPrimary,
          fontFamily: D.body, fontSize: "16px", boxSizing: "border-box", resize: "vertical" }}/>
      <p id={`${id}-reads`} style={sayStyle({ margin: "6px 0 0" })}>{reads}</p>
    </div>
  );
}
