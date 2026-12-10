import { D, T, inkOn } from "../design/tokens.js";
import { useDock } from "../lib/homeNav.js";
import { invitationsWords } from "../lib/invitationCount.js";
import { Icon } from "../ui/icons.jsx";

/**
 * THE DOCK (slice 31; STITCH_FULL_MAP §3): on a phone, the person's homes in one floating bar, 56px tall, that
 * never changes with the page. It replaces the phone's bar and its "More" drawer. Which slots, and their words, is
 * lib/dock.js (the menu, drawn as a bar; it decides nothing about who may see what); this draws them.
 *
 * - Each slot is an icon over a 12px word, at least 44px each way. The current home is marked by more than colour:
 *   a bar above its icon, a filled ground and a heavier word, and aria-current="page".
 * - The bell, "Raise a concern" and the person's name are in the header on every screen (shell/AppHeader.jsx),
 *   never here. What the dock leaves out is listed under the name on a phone.
 * - Not drawn on the pad, which is a full-screen takeover with its own key strip at the bottom (App.jsx padView,
 *   scorer/pad.jsx), as the phone's bar before it was not; nor on the ground display or a public page, which do not
 *   draw the shell (the signed-out spectator's are those).
 * - The page is padded by its height (design/tokens.js, `.os-shell[data-dock]`), so it never hides content. Its
 *   only motion is the lit slot's ground settling, which reduced motion makes a cut.
 *
 * Test ids are the phone bar's: `mnav` for the bar, `mnav-<key>` for each slot, `mnav-invites-badge`.
 *
 * @param {{ role: string, active: string | null, onNav: (key: string) => void, invites?: number }} props
 */
function Dock({ role, active, onNav, invites = 0 }) {
  const { slots, active: lit, invitesOn, ready } = useDock(role, active);
  if (!slots.length) return null;
  // The lit icon and its bar in the primary ink: a role's colour fails contrast in Daylight (a sports admin's, 1.4:1).
  const tone = T.content.primary;
  return (
    <nav aria-label="Main" className="os-dock" data-testid="mnav" data-menu-ready={ready ? "true" : "false"} data-slots={slots.length}>
      {slots.map(({ key, word, icon }) => {
        const on = lit === key;
        const waiting = key === invitesOn ? invites : 0;
        return (
          <button key={key} type="button" onClick={() => onNav(key)} className="pressBtn os-dock-slot"
            data-testid={`mnav-${key}`} aria-current={on ? "page" : undefined}
            // Named outright, so it is announced once, as its word (and what waits on it), not as an icon and a word.
            aria-label={waiting > 0 ? `${word}, ${invitationsWords(waiting)}` : word}>
            <span className="os-dock-mark" aria-hidden="true" style={on ? { background: tone } : undefined}/>
            <span className="os-dock-icon" aria-hidden="true" style={on ? { color: tone } : undefined}><Icon name={icon}/></span>
            <span className="os-dock-word" aria-hidden="true">{word}</span>
            {waiting > 0 && (
              <span data-testid="mnav-invites-badge" aria-hidden="true" style={{ position: "absolute", top: "2px", right: "calc(50% - 22px)",
                background: T.semantic.warning, color: inkOn(T.semantic.warning), borderRadius: D.pill, padding: "0 5px",
                fontFamily: D.mono, fontSize: "12px", lineHeight: 1.25, fontWeight: 700, minWidth: "16px", textAlign: "center" }}>{waiting}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

export { Dock };
