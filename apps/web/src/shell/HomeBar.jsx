import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HOMES } from "../design/homes.js";
import { useHome } from "../lib/homeNav.js";
import { D, T, inkOn } from "../design/tokens.js";
import { useIsMobile } from "./MobileNav.jsx";
import { invitationsWords } from "../lib/invitationCount.js";

/* ══════════════════════════════════════════════════════
   HOME BAR (GA-I30)

   The one strip a domain's home draws under its header: the home's sections
   as a switch, and the links to the neighbouring screens of the same area.

   It decides nothing. `useHome` answers with the sections and links whose
   source destination this reader reaches — the same list, narrowed by the
   same capability check and the same module switch, that draws the menu — and
   this only draws them. A link is offered where its target is in the reach,
   so it can never lead somewhere the menu would not.

   Floors: 12px text, 44px targets. No motion of its own.
   ══════════════════════════════════════════════════════ */

/**
 * Which section is on show: the one asked for if this reader has it, else the
 * first they do. Following `requested` when it changes, so a link from another
 * screen that names a section opens it.
 * @returns {[string | null, (key: string) => void]}
 */
export function useHomeSection(role, home, requested) {
  const { sections } = useHome(role, home, requested);
  const [chosen, setChosen] = useState(requested ?? null);
  useEffect(() => { if (requested) setChosen(requested); }, [requested]);
  const active = (sections.find((s) => s.key === chosen) ?? sections[0])?.key ?? null;
  return [active, setChosen];
}

// The chosen section is lime in every home (Kameel, 28 Dec 2026), not the home's own colour.
const pill = (on) => ({
  padding: "6px 16px", minHeight: "44px", borderRadius: D.pill, cursor: "pointer", boxSizing: "border-box",
  border: `1px solid ${on ? D.chosenEdge : D.border}`, background: on ? D.chosen : "transparent",
  fontFamily: D.body, fontSize: "12px", fontWeight: on ? 600 : 400, color: on ? D.textPrimary : D.textMuted,
});

/**
 * @param {{ home: string, role: string, section?: string | null, onSection?: (key: string) => void,
 *           onNav?: (page: string, section?: string) => void, scroll?: boolean, invites?: number }} props
 *   `invites`: league invitations waiting, said on the link to Competitions as the menu says them (the menu's own count)
 *   `scroll`: the section switch keeps to one row and scrolls sideways on a phone rather than wrapping to
 *   three (the Team home's seven sections, EXPERIENCE_PASS §1.3); the cut pill at its edge says there is more
 */
export function HomeBar({ home, role, section = null, onSection, onNav, scroll = false, invites = 0 }) {
  const { sections, links } = useHome(role, home, section);
  const title = HOMES[home].title;
  const shownLinks = onNav ? links : [];
  const switchOn = sections.length > 1 && !!onSection;
  // On a phone the links wrap to a line of their own, and start where every line starts.
  const phone = useIsMobile();
  // The one chosen is on the screen, whatever opened it: the strip alone is moved, never the page.
  const strip = useRef(/** @type {HTMLDivElement | null} */ (null));
  useLayoutEffect(() => {
    const el = strip.current, on = /** @type {HTMLElement | null | undefined} */ (el?.querySelector('[aria-pressed="true"]'));
    if (!el || !on || !scroll) return;
    const a = el.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.left < a.left || b.right > a.right) el.scrollLeft += (b.left + b.right - a.left - a.right) / 2;
  }, [section, scroll, sections.length]);
  if (!switchOn && shownLinks.length === 0) return null;
  return (
    <div data-testid={`home-${home}`} style={{display:"flex",gap:"6px",marginBottom:"16px",flexWrap:"wrap",alignItems:"center"}}>
      {switchOn && (
        <div ref={strip} role="group" aria-label={`${title}: sections`} data-testid={`home-${home}-sections`} className={scroll ? "os-strip" : undefined}
          style={scroll ? {display:"flex",gap:"6px",flexWrap:"nowrap",overflowX:"auto",maxWidth:"100%",minWidth:0,paddingBottom:"2px"} : {display:"flex",gap:"6px",flexWrap:"wrap"}}>
          {sections.map((s) => (
            <button key={s.key} type="button" aria-pressed={section === s.key} data-testid={`home-${home}-section-${s.key}`}
              onClick={() => onSection(s.key)} className="pressBtn" style={{...pill(section === s.key), ...(scroll ? {flexShrink:0,whiteSpace:"nowrap"} : {})}}>{s.label}</button>
          ))}
        </div>
      )}
      {shownLinks.length > 0 && (
        <div role="group" aria-label={`${title}: also in this area`} data-testid={`home-${home}-links`}
          style={{display:"flex",gap:"6px",flexWrap:"wrap",marginLeft:switchOn && !phone ? "auto" : 0}}>
          {shownLinks.map((l) => (
            <button key={l.to + (l.section ?? "")} type="button" data-testid={`home-${home}-link-${l.to}${l.section ? "-" + l.section : ""}`}
              aria-label={l.to === "competitions" && invites > 0 ? `${l.label}, ${invitationsWords(invites)}` : undefined}
              onClick={() => onNav(l.to, l.section)} className="pressBtn" style={pill(false)}>
              {l.label}
              {l.to === "competitions" && invites > 0 && (
                <span data-testid={`home-${home}-link-invites`} aria-hidden="true" style={{ marginLeft: "6px", padding: "0 6px", borderRadius: D.pill, background: T.semantic.warning,
                  color: inkOn(T.semantic.warning), fontFamily: D.mono, fontSize: "12px", fontWeight: 700 }}>{invites}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
