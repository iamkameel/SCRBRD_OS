import { useState } from "react";
import { T, inkOn } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { stepWords, tapRefusal } from "../../lib/firstAid.js";

/**
 * What was tapped about a boy who came off hurt, each with its time and who tapped it (db/239), to whoever already reads
 * the record: his family, the school's medical staff, whoever picks the side, and who closes it. Drawn only where there
 * is more to say than when he came off and went back on, which the line above it says already.
 *
 * `onUndone`: away from the match, for the medical staff and the director of sport, who may take back a knock to the head,
 * an ambulance or a hospital that somebody else tapped, until the end of the next day, or the whole record, that day. What each may take back is the
 * server's to say (`mayUndo`).
 * @param {{ steps: any[], onUndone?: ((words: string) => void) | null }} props
 */
export function HurtSteps({ steps, onUndone = null }) {
  const [sure, setSure] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState("");
  if (!steps?.some((s) => s.firstAider || s.undoneAt || (s.kind !== "off" && s.kind !== "back_on"))) return null;
  const back = async (/** @type {any} */ s) => {
    if (busy) return;
    setBusy(true); setBad("");
    try { await api(`/api/first-aid/steps/${s.id}/take-back`, { method: "POST", body: { heldMs: 0 } }); setSure(null); onUndone?.("Taken back. Everybody who was told has been told."); }
    catch (e) { setBad(tapRefusal(/** @type {any} */ (e)?.code)); } finally { setBusy(false); }
  };
  const btn = { minHeight: "44px", padding: `0 ${T.space.lg}`, background: "transparent", color: T.content.primary, border: `1px solid ${T.line.strong}`, borderRadius: T.radius.pill, cursor: "pointer", fontFamily: T.type.body, fontSize: "15px", fontWeight: 600 };
  return (
    <ol data-testid="hurt-steps" style={{ ...T.role.body, fontSize: "15px", color: T.content.secondary, margin: 0, padding: 0, listStyle: "none", display: "grid", gap: T.space.xs }}>
      {steps.map((s) => (
        <li key={s.id} style={{ overflowWrap: "anywhere", display: "grid", gap: T.space.xs, justifyItems: "start" }}>
          <span>{stepWords(s)}</span>
          {onUndone && s.mayUndo && sure !== s.id && <button type="button" className="os-state" style={btn} data-testid={`hurt-step-back-${s.kind}`} aria-label={`Take back: ${stepWords(s)}`} onClick={() => { setSure(s.id); setBad(""); }}>Take back</button>}
          {onUndone && sure === s.id && (
            <span role="group" aria-label="Take back" style={{ display: "grid", gap: T.space.sm }}>
              <span style={{ color: T.content.primary }}>{s.kind === "off" ? "He wasn't hurt? All of this is taken back" : "Take it back"}, and everybody who was told is told it was a mistake.</span>
              {bad && <span role="alert" style={{ color: T.semantic.criticalText }}>{bad}</span>}
              <span style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
                <button type="button" className="os-state" disabled={busy} style={{ ...btn, border: "none", background: T.content.primary, color: inkOn(T.content.primary) }} data-testid="hurt-step-back-yes" onClick={() => back(s)}>Yes, take it back</button>
                <button type="button" className="os-state" style={btn} onClick={() => setSure(null)}>Keep it</button>
              </span>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
