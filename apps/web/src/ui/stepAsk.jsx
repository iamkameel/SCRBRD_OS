import { useEffect, useId, useRef, useState } from "react";
import { D, T, inkOn, px, textOn } from "../design/tokens.js";
import { getAsk } from "../lib/secondStep.js";
import { passWithCode, saidOf } from "../lib/phoneStep.js";

const button = (/** @type {boolean} */ first) => ({
  minHeight: px(T.floor.target), padding: "0 18px", borderRadius: D.pill, cursor: "pointer", fontFamily: D.head, fontSize: "13px", fontWeight: 700,
  border: `1px solid ${first ? T.line.strong : D.border}`, background: first ? D.surf3 : "transparent", color: D.textPrimary });
export const stepField = () => ({
  minHeight: px(T.floor.target), padding: "0 12px", borderRadius: D.md, border: `1px solid ${T.line.strong}`, background: D.surf1, color: D.textPrimary,
  fontFamily: D.mono, fontSize: "16px", letterSpacing: "0.06em", minWidth: 0, width: "100%", maxWidth: "240px", boxSizing: /** @type {const} */ ("border-box") });

/** A button of these screens: 44px tall (`lime`: the one thing to do next), and never disabled while it works, so focus stays on it. */
export function StepButton({ children, onClick, busy = false, first = false, danger = false, lime = false, testId, type = "button", ...rest }) {
  return (
    <button type={/** @type {any} */ (type)} className="pressBtn" data-testid={testId} aria-busy={busy || undefined}
      onClick={(e) => { if (busy) { e.preventDefault(); return; } onClick?.(); }} {...rest}
      style={{ ...button(first), ...(lime ? { background: T.light.action, color: T.light.actionInk, borderColor: T.light.actionEdge } : {}), ...(danger ? { background: D.rose, color: inkOn(D.rose), borderColor: D.rose } : {}) }}>{busy ? "Waiting…" : children}</button>
  );
}

/** What went wrong, beside what was pressed. */
export function StepSaid({ children, testId }) {
  return children ? <p role="alert" data-testid={testId} style={{ margin: 0, flexBasis: "100%", fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: textOn(D.rose) }}>{children}</p> : null;
}

/** One printed code, typed. `onCode` sends it; what was typed is dropped whatever the answer. */
export function CodeForm({ onCode, go, danger = false, testId = "step-code" }) {
  const id = useId();
  const [code, setCode] = useState(""), [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const box = useRef(/** @type {HTMLInputElement | null} */ (null));
  useEffect(() => { box.current?.focus(); }, []);
  const send = async (/** @type {import("react").FormEvent} */ e) => {
    e.preventDefault();
    if (busy) return;
    if (!code.trim()) { setSaid("Type one of your printed codes."); return; }
    setBusy(true); setSaid("");
    try { await onCode(code); } catch (x) { setSaid(saidOf(x)); box.current?.focus(); }
    setCode(""); setBusy(false);
  };
  return (
    <form onSubmit={send} autoComplete="off" data-testid={testId} style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", flexBasis: "100%", minWidth: 0 }}>
      <label htmlFor={id} style={{ flexBasis: "100%", fontFamily: D.body, fontSize: "13px", color: D.textPrimary }}>A printed code you have not used</label>
      <input id={id} ref={box} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40}
        data-testid={`${testId}-box`} style={stepField()}/>
      <StepButton type="submit" busy={busy} first danger={danger} testId={`${testId}-go`}>{go}</StepButton>
      <StepSaid testId={`${testId}-said`}>{said}</StepSaid>
    </form>
  );
}

/**
 * The ask: touch the phone, or a printed code beside it. `onPassed` runs once
 * the step is passed; a refusal is said here, with focus left on the button.
 * @param {{ onPassed?: () => void, testId?: string, word?: string, lime?: boolean }} p
 */
export function StepAsk({ onPassed, testId = "step", word = "Touch your phone", lime = false }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(""), [typing, setTyping] = useState(false);
  const touch = async () => {
    setBusy(true); setSaid("");
    try { if (await getAsk()?.()) { onPassed?.(); return; } } catch (e) { setSaid(saidOf(e)); }
    setBusy(false);
  };
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", minWidth: 0 }}>
      <StepButton onClick={touch} busy={busy} first lime={lime} testId={`${testId}-ask`}>{word}</StepButton>
      <StepButton onClick={() => { setSaid(""); setTyping(!typing); }} testId={`${testId}-use-code`} aria-expanded={typing}>Use a printed code</StepButton>
      <StepSaid testId={`${testId}-said`}>{said}</StepSaid>
      {typing && <CodeForm go="Open" onCode={async (c) => { await passWithCode(c); onPassed?.(); }} testId={`${testId}-code`}/>}
    </span>
  );
}
