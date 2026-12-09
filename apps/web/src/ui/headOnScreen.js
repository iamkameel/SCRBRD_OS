import { useEffect } from "react";
import { PHONE_TABLE_QUERY } from "../lib/wideTable.js";

/**
 * CRI-1.6: on a phone, the table's header row held at the top of the screen
 * while the table's rows pass under it, and let go with the table's end.
 *
 * Not `position: sticky`: the shell's column and its <main> are boxes that
 * clip (overflow hidden, overflow-y auto) and never scroll — the document
 * does — so a sticky row holds to a box that never moves and never sticks.
 * Changing the shell would change every screen. So the row is moved, by a
 * transform, to the top of the screen — under the top bar where the bar
 * stays on screen — on every scroll, at most once a frame. Nothing animates:
 * it is a position, so reduced motion has nothing to stop. Wider than a phone,
 * and in a table that scrolls sideways in its own box (under 300px), the row
 * stays where it is.
 * Shared (slice 24b): the scorecard's head row, and the standings' thead.
 * @param {{current: HTMLElement | null}} ref  the table
 * @param {string} [headSelector]  the head, inside the table
 */
export function useHeadOnScreen(ref, headSelector = ":scope > .mc-head") {
  useEffect(() => {
    const table = ref.current;
    if (!table || typeof window === "undefined" || !window.matchMedia) return undefined;
    // One threshold with the folded tables (slice 24b): under 600px.
    const phone = window.matchMedia(PHONE_TABLE_QUERY);
    let frame = 0;
    const place = () => {
      frame = 0;
      const head = /** @type {HTMLElement | null} */ (table.querySelector(headSelector));
      if (!head) return;
      const own = /(auto|scroll)/.test(getComputedStyle(table).overflowX) && table.scrollWidth > table.clientWidth;
      let shift = 0;
      if (phone.matches && !own) {
        const bar = document.querySelector('[data-testid="topbar"], [data-testid="persona-bar"]')?.getBoundingClientRect();
        const top = bar && bar.top <= 0.5 && bar.bottom > 0 ? bar.bottom : 0;
        const t = table.getBoundingClientRect();
        // Down to the top of the screen, and no further than the table's own last row: it leaves with the table.
        shift = Math.max(0, Math.min(top - t.top, t.height - head.offsetHeight));
      }
      head.style.transform = shift > 0 ? `translateY(${shift}px)` : "";
      // While held it is a bar on the screen, as a sticky one is, and says so to the page (the narrow and a11y
      // walks treat a sticky bar as drawn over what scrolls under it); at rest it is a row of the table.
      head.style.position = shift > 0 ? "sticky" : "";
      if (shift > 0) head.setAttribute("data-stuck", "true"); else head.removeAttribute("data-stuck");
    };
    const ask = () => { if (!frame) frame = requestAnimationFrame(place); };
    place();
    window.addEventListener("scroll", ask, { passive: true, capture: true });
    window.addEventListener("resize", ask);
    phone.addEventListener?.("change", ask);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask, { capture: true });
      window.removeEventListener("resize", ask);
      phone.removeEventListener?.("change", ask);
    };
  }, [ref, headSelector]);
}
