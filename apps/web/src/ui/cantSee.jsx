import { T } from "../design/tokens.js";
import { Icon } from "./iconCore.jsx";

/**
 * "YOU CAN'T SEE THIS PAGE" (redesign slice 24c, docs/redesign/DESIGN_DIRECTION_SLICES.md §9, States): the one
 * screen an address draws when its reader may not open what it names. The same words whether the thing exists or
 * not, so the screen never says which: a boy another school's coach may not read and an id that names nobody read
 * alike, and nothing of either is on it (no name, no side, no count).
 *
 * It decides nothing. The screen that draws it has asked its existing read, and the server refused or returned
 * nothing; this only says so. One action at most, the way back to what the reader can open.
 *
 * @param {{testid?: string, action?: {label: string, onClick: () => void, testid?: string} | null}} p
 */
export function CantSeePage({ testid = "cant-see", action = null }) {
  return (
    <section data-testid={testid} aria-labelledby="cant-see-h" style={{
      display: "grid", gap: T.space.md, justifyItems: "start", padding: `${T.space.xl} ${T.space.lg}`,
      background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, boxSizing: "border-box", maxWidth: "560px",
    }}>
      <span aria-hidden="true" style={{ color: T.content.secondary, fontSize: "24px", lineHeight: 1 }}><Icon name="lock" size="24px"/></span>
      <h2 id="cant-see-h" role="status" style={{ ...T.role.title.md, color: T.content.primary, margin: 0 }}>You can&apos;t see this page</h2>
      <p style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>
        It is not one this account can open, or there is nothing at this address. If you think you should see it, ask your school&apos;s office.
      </p>
      {action && (
        <button type="button" className="pressBtn" data-testid={action.testid ?? `${testid}-back`} onClick={action.onClick} style={{
          minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
          border: `1px solid ${T.line.strong}`, background: "transparent", color: T.content.primary, ...T.role.control, fontWeight: 600,
        }}>{action.label}</button>
      )}
    </section>
  );
}
