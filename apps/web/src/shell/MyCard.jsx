import { T } from "../design/tokens.js";
import { Icon } from "../ui/icons.jsx";

/** His initials on a disc: first and last name, whatever comes between. One name gives one letter. */
const initials = (/** @type {string} */ name) => {
  const w = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? [w[0], w[w.length - 1]] : w).map((x) => [...x][0].toUpperCase()).join("");
};
export function Face({ name, size = 40 }) {
  const says = initials(name);
  return (
    <span aria-hidden="true" style={{ width: `${size}px`, height: `${size}px`, borderRadius: T.radius.pill, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
      background: T.light.chosen, border: `1px solid ${T.light.chosenEdge}`, color: T.content.primary, fontFamily: T.type.head, fontSize: `${Math.max(12, Math.round(size * 0.36))}px`, fontWeight: 700, lineHeight: 1 }}>
      {says || <Icon name="user"/>}
    </span>
  );
}

/**
 * MY PROFILE, first in the menu for every role, on a phone and on a laptop (Kameel, 30 Dec 2026: "I wasn't able to
 * find My Profile as a player or other users"): his face, his name and what he is here, and one tap to his own page.
 * @param {{ name: string, what: string, active: boolean, onOpen: () => void, menu?: boolean, narrow?: boolean, testid: string }} p
 */
export function MyCard({ name, what, active, onOpen, menu = false, narrow = false, testid }) {
  const role = what && what !== name ? what : "";
  return (
    <button type="button" onClick={onOpen} data-testid={testid} className="pressBtn os-state" {...(menu ? { role: "menuitem", tabIndex: -1 } : {})}
      aria-label={`My profile. ${name}${role ? `, ${role}` : ""}`} aria-current={active ? "page" : undefined}
      style={{ display: "flex", alignItems: "center", gap: "12px", width: narrow ? "44px" : "calc(100% - 12px)", minHeight: narrow ? "44px" : "60px", margin: narrow ? "8px auto 0" : "6px 6px 4px", padding: narrow ? 0 : "8px 10px",
        justifyContent: narrow ? "center" : "flex-start", textAlign: "left", cursor: "pointer", borderRadius: T.radius.md,
        background: active ? T.light.chosen : T.surface.raised, border: `1px solid ${active ? T.light.chosenEdge : T.line.normal}` }}>
      <Face name={name} size={narrow ? 32 : 40}/>
      {!narrow && (
        <span data-testid={`${testid}-says`} style={{ minWidth: 0, flex: 1, display: "grid", gap: "1px", overflowWrap: "anywhere" }}>
          <span style={{ fontFamily: T.type.head, fontSize: "15px", lineHeight: 1.25, fontWeight: 700, color: T.content.primary }}>{name}</span>
          {role && <span style={{ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.35, color: T.content.secondary }}>{role}</span>}
          <span style={{ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.35, fontWeight: 600, color: T.brand.accentText }}>My profile</span>
        </span>
      )}
      {!narrow && <Icon name="chevron-down" style={{ transform: "rotate(-90deg)", color: T.content.tertiary, flexShrink: 0 }}/>}
    </button>
  );
}
