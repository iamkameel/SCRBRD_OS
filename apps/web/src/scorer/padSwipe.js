/**
 * Swipes on the pad (Kameel, 27 Dec 2026): right goes back a step, left goes on
 * without choosing. Every swipe has a key that does the same (the three tabs),
 * and A SWIPE NEVER RECORDS A BALL: runs, wickets and extras are a tap.
 *
 * A finger only, and one that starts clear of the screen's sides, which are the
 * phone's own Back. Drawing on the field is the field's (panels.jsx).
 *
 * THE TAP AFTER A SWIPE. Chrome may hold back the click of the first tap after
 * a finger has moved: on this pad, a ball lost. So for that one tap the press
 * is given as the finger lifts, and the browser's own click for it, if it comes
 * after all, is not a second one. Every other tap is the browser's, as always:
 * tapGuard.js times them both alike.
 */
import { useRef } from "react";

export const SIDE_PX = 24, SLOP_PX = 14;
/** Far enough to mean it: 64 across, or 32 and quick. @param {number} far @param {number} ms */
export const meant = (far, ms) => far > 64 || (far > 32 && far / Math.max(1, ms) > 0.5);

/** One for every surface that swipes: the tap after a swipe on the board (lastBallSheet.jsx) is as likely to be on the pad. */
const swept = { after: false };

/**
 * @param {{ onRight?: () => void, onLeft?: () => void, onDown?: () => void, onUp?: () => void, onStart?: () => void, follow?: () => HTMLElement | null }} a
 *   what each swipe does (none: that way does nothing); `onStart` once a touch is a swipe and no tap; `follow` what moves with a swipe across
 */
export function useSwipe(a) {
  const at = useRef(a); at.current = a;
  const s = useRef(/** @type {any} */ ({ g: null, given: null })).current;
  const settle = () => { const el = at.current.follow?.(); if (el) el.style.transform = ""; };
  return {
    onPointerDown: (/** @type {any} */ e) => {
      s.given = null;
      if (e.pointerType !== "touch" || !e.isPrimary) { s.g = null; return; }
      const field = !!e.target.closest?.('[data-testid="wagon-capture"]');
      s.g = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, key: e.target.closest?.("button") ?? null, axis: null, field,
        off: field || e.clientX < SIDE_PX || e.clientX > innerWidth - SIDE_PX };
    },
    onPointerMove: (/** @type {any} */ e) => {
      const g = s.g; if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) >= SLOP_PX) g.moved = true;
      if (g.off || !g.moved) return;
      if (!g.axis) {
        g.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : Math.abs(dy) > Math.abs(dx) * 1.3 ? "y" : null;
        if (!g.axis) return;
        at.current.onStart?.();
      }
      const way = dx > 0 ? at.current.onRight : at.current.onLeft, el = g.axis === "x" ? at.current.follow?.() : null;
      if (el && !matchMedia("(prefers-reduced-motion: reduce)").matches) el.style.transform = way ? `translateX(${Math.max(-60, Math.min(60, dx * 0.5))}px)` : "";
    },
    onPointerUp: (/** @type {any} */ e) => {
      const g = s.g; if (!g || e.pointerId !== g.id) return;
      s.g = null; settle();
      if (g.moved) {
        swept.after = true;
        const dx = e.clientX - g.x, dy = e.clientY - g.y, across = g.axis === "x";
        if (g.axis && meant(Math.abs(across ? dx : dy), e.timeStamp - g.t)) (across ? (dx > 0 ? at.current.onRight : at.current.onLeft) : (dy > 0 ? at.current.onDown : at.current.onUp))?.();
        return;
      }
      if (!swept.after || g.field) return;
      swept.after = false;
      const k = g.key;
      if (!k || k.disabled || !k.isConnected || !k.contains(document.elementFromPoint(e.clientX, e.clientY))) return;
      const press = new PointerEvent("click", { bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY, pointerType: "touch", pointerId: e.pointerId, isPrimary: true, detail: 1 });
      s.given = press;
      k.dispatchEvent(press);
    },
    onPointerCancel: () => { if (s.g?.moved) swept.after = true; s.g = null; settle(); },
    /** The browser's own click for a press already given is the same press. */
    onClick: (/** @type {any} */ e) => {
      if (s.given && e.nativeEvent !== s.given && e.nativeEvent.isTrusted && e.detail > 0) { s.given = null; e.preventDefault(); e.stopPropagation(); return; }
      if (e.nativeEvent !== s.given) swept.after = false;
    },
  };
}
