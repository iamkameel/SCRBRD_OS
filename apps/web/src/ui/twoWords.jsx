import { useId } from "react";
import { T } from "../design/tokens.js";
import { READ_THEM, couldBe, pickWord, capital } from "../lib/twoWords.js";

// ══════════════════════════════════════════════════════
//  THE TWO WORDS ON HIS PHONE  (db/252; lib/twoWords.js)
//
//  TwoWords: "What does his phone say?" One field; a letter or two, and the
//  words it could be are there to tap. ShowWords: his own page's, big enough to
//  read across a table. Nothing here says which are right.
// ══════════════════════════════════════════════════════

/** @param {{ value: string, onChange: (v: string) => void, onEnter?: () => void, label?: string, hint?: string, disabled?: boolean, invalid?: boolean, testid?: string }} p */
export function TwoWords({ value, onChange, onEnter, label = "What does his phone say?", hint = READ_THEM, disabled = false, invalid = false, testid = "two-words" }) {
  const id = useId();
  const could = couldBe(value);
  const small = { ...T.role.body, color: T.content.secondary, margin: 0 };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.xs, minWidth: 0 }}>
      <label htmlFor={id} style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>{label}</label>
      <span id={`${id}-h`} style={small}>{hint}</span>
      <input id={id} value={value} disabled={disabled} maxLength={40} aria-describedby={`${id}-h`} aria-invalid={invalid || undefined} data-testid={testid}
        autoComplete="off" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="done"
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter?.(); } }}
        style={{ ...T.role.control, width: "100%", maxWidth: "360px", minHeight: "48px", boxSizing: "border-box", padding: `0 ${T.space.md}`, borderRadius: T.radius.md,
          border: `1px solid ${invalid ? T.semantic.criticalText : T.line.strong}`, background: T.surface.base, color: T.content.primary, fontSize: "18px", fontWeight: 600 }}/>
      {could.length > 0 && !disabled && (
        <div role="group" aria-label="Words it could be" data-testid={`${testid}-could`} style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
          {could.map((w) => (
            <button key={w} type="button" className="pressBtn os-state" data-testid={`${testid}-${w}`} onClick={() => { onChange(pickWord(value, w)); document.getElementById(id)?.focus(); }}
              style={{ minHeight: "44px", padding: `0 ${T.space.md}`, borderRadius: T.radius.pill, border: `1px solid ${T.line.strong}`, background: T.surface.raised,
                color: T.content.primary, ...T.role.control, fontSize: "16px", cursor: "pointer" }}>{capital(w)}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** His own page's. `alone`: what to do with them is said beside it (db/264). @param {{ words: string, alone?: boolean }} p */
export function ShowWords({ words, alone = false }) {
  const two = words.split(" ").map(capital);
  return (
    <div data-testid="pupil-words" style={{ margin: "14px 0 4px", padding: "18px 16px", borderRadius: "16px", background: T.light.action, color: T.light.actionInk, display: "grid", gap: "6px" }}>
      {!alone && <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: "15px", lineHeight: 1.4, fontWeight: 600 }}>Show this to your mum or dad and to your coach</div>}
      <div data-testid="pupil-words-two" style={{ fontFamily: "'Syne',sans-serif", fontSize: "clamp(32px, 11vw, 48px)", fontWeight: 800, lineHeight: 1.12, overflowWrap: "anywhere" }}>
        <span style={{ display: "block" }}>{two[0]}</span> <span style={{ display: "block" }}>{two[1]}</span>
      </div>
      {!alone && <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: "14px", lineHeight: 1.45 }}>They type these two words to say yes to you. Not with them? Ring them and read the words out. Never send them in a message, and nobody else needs them.</div>}
    </div>
  );
}
