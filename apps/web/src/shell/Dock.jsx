import { useLayoutEffect, useRef } from "react";
import { D, T, inkOn } from "../design/tokens.js";
import { useDock } from "../lib/homeNav.js";
import { invitationsWords } from "../lib/invitationCount.js";
import { Icon } from "../ui/icons.jsx";

// Measured in a browser only: a server's drawing (the unit suite's) has nothing to measure.
const useDrawn = typeof document === "undefined" ? () => {} : useLayoutEffect;

/**
 * THE DOCK (slice 31; STITCH_FULL_MAP §3): on a phone, the person's homes in one floating bar, 56px tall, that
 * never changes with the page. It replaces the phone's bar and its "More" drawer. Which slots, and their words, is
 * lib/dock.js (the menu, drawn as a bar; it decides nothing about who may see what); this draws them.
 *
 * - Each slot is an icon over a 12px word, at least 44px each way. The current home is marked by more than colour:
 *   a lime bar above its icon, the lime wash and its edge, a heavier word, and aria-current="page".
 * - The bell, "Raise a concern" and the person's name are in the header on every screen (shell/AppHeader.jsx),
 *   never here. What the dock leaves out is listed under the name on a phone.
 * - Not drawn on the pad, which is a full-screen takeover with its own key strip at the bottom (App.jsx padView,
 *   scorer/pad.jsx), as the phone's bar before it was not; nor on the ground display or a public page, which do not
 *   draw the shell (the signed-out spectator's are those).
 * - The page is padded by its height (design/tokens.js, `.os-shell[data-dock]`), so it never hides content. Its
 *   motion: the one bar slides to the slot tapped and the wash fades in; reduced motion makes both a cut.
 *
 * Test ids are the phone bar's: `mnav` for the bar, `mnav-<key>` for each slot, `mnav-invites-badge`.
 *
 * @param {{ role: string, active: string | null, onNav: (key: string) => void, invites?: number }} props
 */
function Dock({ role, active, onNav, invites = 0 }) {
  const { slots, active: lit, invitesOn, ready } = useDock(role, active);
  // The bar is one element, set over the lit slot by measure: slots differ in number and width. It slides only from
  // one slot to another; first drawn, or moved by the screen's width or a word's, it is simply there.
  const nav = useRef(/** @type {HTMLElement | null} */ (null));
  const place = () => {
    const mark = /** @type {HTMLElement | null | undefined} */ (nav.current?.querySelector(".os-dock-mark"));
    const on = /** @type {HTMLElement | null | undefined} */ (nav.current?.querySelector('[aria-current="page"]'));
    if (!mark || !on) return;
    // The centre from the drawn boxes, not offsetLeft's whole pixels; the press's scale leaves a centre where it is.
    const el = /** @type {HTMLElement} */ (nav.current), box = on.getBoundingClientRect();
    const x = box.left + box.width / 2 - el.getBoundingClientRect().left - el.clientLeft;
    const key = mark.dataset.slot ?? "", to = `translate(${Math.round(x * 100) / 100}px,${on.offsetTop}px)`;
    if (mark.dataset.was === key && mark.dataset.at === to) return;
    mark.toggleAttribute("data-slides", !!mark.dataset.was && mark.dataset.was !== key);
    mark.dataset.was = key; mark.dataset.at = to;
    mark.style.transform = to;
  };
  useDrawn(place);
  useDrawn(() => {
    if (!nav.current || typeof ResizeObserver === "undefined") return undefined;
    const seen = new ResizeObserver(place);
    for (const el of [nav.current, ...nav.current.querySelectorAll("button")]) seen.observe(el);
    return () => seen.disconnect();
  }, [slots.length]);
  if (!slots.length) return null;
  // The lit icon in the primary ink: a role's colour fails contrast in Daylight (a sports admin's, 1.4:1).
  const tone = T.content.primary;
  return (
    <nav ref={nav} aria-label="Main" className="os-dock" data-testid="mnav" data-menu-ready={ready ? "true" : "false"} data-slots={slots.length}>
      {slots.map(({ key, word, icon }) => {
        const on = lit === key;
        const waiting = key === invitesOn ? invites : 0;
        return (
          <button key={key} type="button" onClick={() => onNav(key)} className="pressBtn os-dock-slot"
            data-testid={`mnav-${key}`} aria-current={on ? "page" : undefined}
            // Named outright, so it is announced once, as its word (and what waits on it), not as an icon and a word.
            aria-label={waiting > 0 ? `${word}, ${invitationsWords(waiting)}` : word}>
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
      {slots.some((s) => s.key === lit) && <span className="os-dock-mark" aria-hidden="true" data-slot={lit}/>}
    </nav>
  );
}

export { Dock };
