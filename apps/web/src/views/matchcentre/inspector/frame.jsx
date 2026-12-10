import { T } from "../../../design/tokens.js";

/**
 * One block of the Matches inspector (slice 25): a label and what the block
 * says, on a hairline. Every block draws through this, so the inspector reads
 * as one column of facts, in today's tokens, never a stack of cards.
 * @param {{ label: string, testid: string, children: import("react").ReactNode }} p
 */
export function Block({ label, testid, children }) {
  return (
    // A plain div: its h3 names it; seven landmarks in one panel would be noise to a screen reader.
    <div data-testid={testid}
      style={{ display: "grid", gap: T.space.xs, padding: `${T.space.md} 0`, borderTop: `1px solid ${T.line.subtle}` }}>
      <h3 style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>{label}</h3>
      {children}
    </div>
  );
}

/** A sentence inside a block. @param {{ children: import("react").ReactNode, quiet?: boolean, testid?: string }} p */
export function Said({ children, quiet = false, testid }) {
  return <p data-testid={testid} style={{ ...T.role.body, color: quiet ? T.content.secondary : T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{children}</p>;
}

/**
 * Labelled lines ("Surface  Turf"), only those with a value: the logic in
 * lib/matchInspector.js has already left out what the record does not hold.
 * @param {{ lines: [string, string][], testid?: string }} p
 */
export function Lines({ lines, testid }) {
  if (!lines.length) return null;
  // Pairs, as many to a row as the column holds (.os-inspector-lines, design/tokens.js): a report of seven
  // facts is two short rows beside the list, not seven long ones.
  return (
    <dl data-testid={testid} className="os-inspector-lines">
      {lines.map(([k, v]) => (
        <div key={k} style={{ minWidth: 0 }}>
          <dt style={{ ...T.role.body, fontSize: "13px", color: T.content.secondary }}>{k}</dt>
          <dd style={{ ...T.role.body, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
