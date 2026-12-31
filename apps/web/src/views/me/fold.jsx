import { useId } from "react";
import { T } from "../../design/tokens.js";
import { Icon } from "../../ui/icons.jsx";

/** A part of My profile kept folded: what is in it, in a line, and one tap to open it. What is inside asks for nothing until it is opened. */
export function Fold({ open, onToggle, words, testid, children }) {
  const id = useId();
  return (
    <>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={open ? id : undefined} data-testid={`${testid}-open`} className="pressBtn os-state"
        style={{ width: "100%", minHeight: "56px", display: "flex", alignItems: "center", gap: T.space.md, textAlign: "left", padding: `${T.space.md} ${T.space.lg}`, cursor: "pointer",
          background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, color: T.content.primary, ...T.role.body }}>
        <span style={{ flex: 1, minWidth: 0 }}>{words}</span>
        <Icon name="chevron-down" style={{ transform: open ? "rotate(180deg)" : "none", color: T.content.secondary, flexShrink: 0 }}/>
      </button>
      {open && <div id={id} data-testid={testid} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md }}>{children}</div>}
    </>
  );
}
