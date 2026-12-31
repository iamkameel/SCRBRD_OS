import { useId, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { PIN_TWICE } from "../lib/boysPhone.js";

// ══════════════════════════════════════════════════════
//  FOUR BOXES FOR A PIN  (db/264)
//
//  One field under four boxes, so the phone's number pad, a paste and a screen
//  reader all meet an ordinary field. A dot for each digit: who is beside him
//  sees how many he has typed, and not which.
// ══════════════════════════════════════════════════════

/**
 * @param {{ value: string, onChange: (v: string) => void, label: string, hideLabel?: boolean, disabled?: boolean, bad?: boolean, says?: string, testid?: string, inputRef?: import("react").RefObject<HTMLInputElement | null>, size?: number }} p
 *   `says`: the id of the words that go with it.
 */
export function PinBoxes({ value, onChange, label, hideLabel = false, disabled = false, bad = false, says, testid = "pin", inputRef, size = 60 }) {
  const id = useId(), own = useRef(/** @type {HTMLInputElement | null} */ (null)), ref = inputRef ?? own;
  return (
    <div style={{ display: "grid", gap: "8px", justifyItems: "start", minWidth: 0 }}>
      {!hideLabel && <label htmlFor={id} style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>{label}</label>}
      <div className="pin-boxes" style={{ position: "relative", display: "grid", gridTemplateColumns: `repeat(4, minmax(0, ${size}px))`, gap: "10px", width: "100%", maxWidth: `${size * 4 + 30}px` }}>
        {[0, 1, 2, 3].map((i) => {
          const next = !disabled && i === Math.min(value.length, 3);
          return (
            <span key={i} aria-hidden="true" data-next={next || undefined} className="pin-box"
              style={{ height: `${size}px`, boxSizing: "border-box", borderRadius: "14px", display: "grid", placeItems: "center", background: T.surface.base,
                border: `${bad || value[i] ? 2 : 1}px solid ${bad ? T.semantic.criticalText : value[i] ? T.content.primary : T.line.strong}`, opacity: disabled ? 0.55 : 1 }}>
              {value[i] && <span style={{ width: "14px", height: "14px", borderRadius: "50%", background: T.content.primary }}/>}
            </span>
          );
        })}
        <input ref={ref} id={id} type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="off" data-1p-ignore="" data-lpignore="true"
          aria-label={hideLabel ? label : undefined} aria-describedby={says} aria-invalid={bad || undefined} disabled={disabled} value={value} data-testid={testid}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", boxSizing: "border-box", opacity: 0, border: 0, padding: 0, margin: 0, fontSize: "16px", cursor: disabled ? "default" : "pointer" }}/>
      </div>
      <style>{`.pin-boxes:focus-within .pin-box[data-next]{outline:3px solid ${T.focus.ring};outline-offset:2px}`}</style>
    </div>
  );
}

/** Four digits twice. `onPin` gets them when both are the same, or null. @param {{ onPin: (pin: string | null) => void, disabled: boolean, label: string }} p */
export function TwoPins({ onPin, disabled, label }) {
  const [a, setA] = useState(""), [b, setB] = useState("");
  const second = useRef(/** @type {HTMLInputElement | null} */ (null));
  const differ = b.length === 4 && a.length === 4 && a !== b;
  const put = (/** @type {string} */ x, /** @type {string} */ y) => { setA(x); setB(y); onPin(x.length === 4 && x === y ? x : null); };
  return (
    <div style={{ display: "grid", gap: "14px" }}>
      <PinBoxes value={a} onChange={(v) => { put(v, b); if (v.length === 4) second.current?.focus(); }} label={label} disabled={disabled} testid="his-pin" size={52}/>
      <PinBoxes value={b} onChange={(v) => put(a, v)} label="The same PIN again" disabled={disabled} bad={differ} says="his-pin-differ" testid="his-pin-again" inputRef={second} size={52}/>
      <div role="status" id="his-pin-differ">{differ && <p data-testid="his-pin-differ" style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>{PIN_TWICE}</p>}</div>
    </div>
  );
}
