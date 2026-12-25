import { D, T, textOn } from "../design/tokens.js";
import { Btn } from "../ui/primitives.jsx";

/**
 * The office's question where a name is already another boy's: who has it, and
 * "A different boy". Shared by adding a player and correcting a name.
 * @param {{ said: { ask: boolean, text: string, others: string[] }, busy?: boolean, onDifferent: () => void }} p
 */
export function SameName({ said, busy = false, onDifferent }) {
  return (
    <div role="alert" data-testid="same-name" style={{ borderLeft: `3px solid ${said.ask ? D.amber : D.rose}`, padding: "4px 0 4px 12px", margin: "0 0 12px" }}>
      <p style={{ ...T.role.body, fontSize: "14px", color: said.ask ? D.textPrimary : textOn(D.rose), margin: "0 0 4px", overflowWrap: "anywhere" }}>{said.text}</p>
      {said.others.map((o, i) => <p key={i} data-testid="same-name-other" style={{ ...T.role.body, fontSize: "14px", color: D.textSecondary, margin: "0 0 4px" }}>{o}</p>)}
      {said.ask && <>
        <p style={{ ...T.role.body, fontSize: "14px", color: D.textSecondary, margin: "0 0 8px" }}>If this is somebody else, he gets his own record. A squad number helps a scorer tell them apart.</p>
        <Btn data-testid="different-boy" disabled={busy} onClick={onDifferent}>A different boy</Btn>
      </>}
    </div>
  );
}
