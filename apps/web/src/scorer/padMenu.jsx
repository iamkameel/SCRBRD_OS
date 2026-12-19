import { useEffect, useId, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { ThemeChoice, VisionChoice } from "../ui/ThemeChoice.jsx";
import { hapticOn, hapticUnavailable, setHapticOn } from "./haptic.js";
import { Sheet } from "./ui.jsx";

/**
 * The pad's menu — the "⋯" at the end of its title bar.
 *
 * The pad's occasional things live here, so the title bar is one row that
 * fits a phone (DESIGN_DIRECTION §4): how the pad asks (Basic Scoring, pro
 * mode), what the umpires change (revise the overs or the target, penalty
 * runs), and the theme (§3.1, decision 2) — the pad is the screen used in
 * direct sun, and a scorer who needs Daylight should not have to leave the
 * match to find Settings — with the colour-vision palette beside it (§3.9).
 * Since slice 22 the items come grouped by what happened (padMenuModel.js),
 * and the theme, the colours and the buzz sit one row down, in Display and
 * feel (DisplaySheet, below), so the menu fits a phone.
 *
 * A disclosure, not an ARIA menu: what opens is a small panel of ordinary
 * buttons and a radiogroup, which Tab reaches and arrow keys drive. Escape or
 * a tap outside closes it and focus returns to the button. `children` is a
 * function given `close`, so an item that opens a sheet closes the menu
 * first. The menu itself records nothing: every item is a handler the pad
 * already had.
 */
const PANEL_WIDTH = 340, GUTTER = 12;

export function PadMenu({ children }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const button = useRef(null);
  const panel = useRef(null);
  // Where the panel sits: under the button, but never off the screen.
  const [at, setAt] = useState(null);
  const toggle = () => {
    const r = button.current?.getBoundingClientRect();
    if (r) {
      const vw = window.innerWidth, w = Math.min(PANEL_WIDTH, vw - 2 * GUTTER);
      // The panel ends above the pad's bottom bar, not under it: the bar is
      // painted over it (the panel sits in the title bar's stacking context),
      // and the menu's last item and its words could never be scrolled into
      // view (interface review, 11 Nov 2026). The bar is measured, so a phone's
      // safe-area inset is in it.
      const bar = document.querySelector('[data-testid="pad-tabs"]')?.getBoundingClientRect();
      const floor = bar && bar.top > r.bottom ? bar.top : window.innerHeight;
      setAt({ top: r.bottom + 8, left: Math.max(GUTTER, Math.min(r.right - w, vw - w - GUTTER)), width: w,
              maxHeight: Math.max(200, floor - r.bottom - 8 - GUTTER) });
    }
    setOpen((o) => !o);
  };

  // Which kind of input is driving the page right now — read when the menu
  // closes, to decide whether the button's returning focus should ring.
  // Tracked globally rather than asked of the closing click itself: an item
  // in the panel is a different element from the button focus is about to
  // land back on, and by the time its onClick calls close() the pointerdown
  // or keydown that led here has already happened.
  const inputModality = useRef("keyboard");
  useEffect(() => {
    const onPointer = () => { inputModality.current = "pointer"; };
    const onKeyDown = () => { inputModality.current = "keyboard"; };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  const close = () => {
    setOpen(false);
    const btn = button.current;
    if (!btn) return;
    if (inputModality.current === "pointer") {
      // A tap or a click already showed what happened. `:focus-visible`
      // still rings a script-focused element the pointer itself never
      // touched — this focus() lands on the "…" button, not on whatever was
      // tapped in the panel — so this one return is quieted inline, never in
      // the stylesheet, so a keyboard choice (Enter/Space on a menu item, or
      // Escape) still gets its ring exactly as :focus-visible intends.
      btn.style.outline = "none";
      btn.style.boxShadow = "none";
      btn.focus({ preventScroll: true });
      const clear = () => { btn.style.outline = ""; btn.style.boxShadow = ""; };
      btn.addEventListener("blur", clear, { once: true });
    } else {
      btn.focus({ preventScroll: true });
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    const onDown = (e) => {
      if (panel.current?.contains(e.target) || button.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open]);

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <button ref={button} type="button" onClick={toggle} className="pressBtn os-state"
        data-testid="pad-menu" aria-label="Pad menu" aria-expanded={open} aria-controls={open ? panelId : undefined}
        style={{ width: "44px", height: "44px", padding: 0, borderRadius: T.radius.md, cursor: "pointer",
          display: "flex", alignItems: "center", justifyContent: "center",
          background: open ? T.surface.interactive : "transparent", border: `1px solid ${T.line.normal}`,
          fontFamily: T.type.body, fontSize: "22px", fontWeight: 700, lineHeight: 1, color: T.content.primary }}>
        <span aria-hidden="true">⋯</span>
      </button>
      {open && (
        <div ref={panel} id={panelId} data-testid="pad-menu-panel" role="group" aria-label="Pad menu"
          style={{ position: "fixed", top: at ? `${at.top}px` : "60px", left: at ? `${at.left}px` : `${GUTTER}px`, zIndex: 300,
            width: at ? `${at.width}px` : `min(${PANEL_WIDTH}px, calc(100vw - ${2 * GUTTER}px))`,
            maxHeight: at ? `${at.maxHeight}px` : "80vh", overflowY: "auto", overscrollBehavior: "contain",
            padding: T.space.md, borderRadius: T.radius.lg, background: T.surface.overlay,
            border: `1px solid ${T.line.normal}`, boxShadow: T.elevation.lg, display: "grid", gap: T.space.md }}>
          {children?.(close)}
        </div>
      )}
    </div>
  );
}

/**
 * Display and feel (redesign slice 22): Appearance, Colours and "Buzz on
 * every ball", in one sheet the menu's "Display and feel" row opens, so the
 * menu itself fits a phone. Each choice is kept on this device; none is
 * recorded in the match. Leaving is the ✕ in the title, Escape or the scrim;
 * there is nothing to confirm, so there is no button at the foot.
 *
 * `onClose` is held in a ref: the Sheet re-runs its focus effect whenever its
 * onClose changes, and a theme switch re-renders the pad, which would pull
 * focus off the radio the scorer is driving with the arrow keys.
 */
export function DisplaySheet({ onClose }) {
  const latest = useRef(onClose);
  latest.current = onClose;
  const [close] = useState(() => () => latest.current?.());
  return (
    <Sheet title="Display and feel" onClose={close}>
      <div data-testid="pad-display-sheet" style={{ display: "grid", gap: T.space.lg, paddingTop: T.space.sm }}>
        <section aria-label="Appearance">
          <h3 style={menuHeading()}>Appearance</h3>
          <ThemeChoice testid="pad-theme-choice" label="Pad appearance" tall={48}/>
        </section>
        <section aria-label="Colours">
          <h3 style={menuHeading()}>Colours</h3>
          <VisionChoice testid="pad-vision-choice" label="Pad colours" tall={48}/>
        </section>
        <section aria-label="Feel">
          <h3 style={menuHeading()}>Feel</h3>
          <HapticSwitch/>
        </section>
      </div>
    </Sheet>
  );
}

/**
 * The haptic tick on every recorded ball (SCRBRD-100 item 4), on or off for
 * this device, like the theme and the colours beside it. The hint says when
 * the device will not buzz whatever the switch says.
 */
function HapticSwitch() {
  const [on, setOn] = useState(hapticOn);
  const why = hapticUnavailable();
  return (
    <MenuItem testid="pad-haptic" label="Buzz on every ball" checked={on}
      hint={why ?? "A short buzz when a ball is recorded. Kept on this device."}
      onClick={() => { setHapticOn(!on); setOn(!on); }}/>
  );
}

const menuHeading = () => ({ ...T.role.label, color: T.content.secondary, margin: `0 0 ${T.space.sm}` });

/** A titled group of items in the menu. */
export function MenuSection({ title, children }) {
  return (
    <section aria-label={title}>
      <h3 style={menuHeading()}>{title}</h3>
      <div style={{ display: "grid", gap: T.space.xs }}>{children}</div>
    </section>
  );
}

/**
 * One item. `checked` makes it a switch (role="switch"), for a way of scoring
 * that is on or off; without it, an action that opens a sheet.
 */
export function MenuItem({ label, hint, checked, onClick, testid, disabled = false }) {
  const isSwitch = typeof checked === "boolean";
  // `disabled` (SCRBRD-114 phase 3b): an action the Laws refuse in this
  // innings (a super over is not shortened). It stays in the menu with its
  // reason in the hint, rather than vanishing without a word.
  return (
    <button type="button" data-testid={testid} onClick={disabled ? undefined : onClick} className="pressBtn os-state"
      aria-disabled={disabled || undefined}
      role={isSwitch ? "switch" : undefined} aria-checked={isSwitch ? checked : undefined}
      style={{ width: "100%", minHeight: "48px", padding: `${T.space.sm} ${T.space.md}`, borderRadius: T.radius.md,
        cursor: disabled ? "not-allowed" : "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: T.space.md,
        background: T.surface.base, border: `1px solid ${isSwitch && checked ? T.content.primary : T.line.normal}`,
        color: disabled ? T.content.secondary : T.content.primary }}>
      <span style={{ flex: 1, minWidth: 0, display: "grid", gap: "2px" }}>
        <span style={{ fontFamily: T.type.body, fontSize: "16px", fontWeight: 600 }}>{label}</span>
        {hint && <span style={{ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.35, color: T.content.secondary }}>{hint}</span>}
      </span>
      {isSwitch && (
        <span aria-hidden="true" style={{ flexShrink: 0, width: "40px", height: "24px", borderRadius: T.radius.pill, position: "relative",
          background: checked ? T.content.primary : T.fill.track, border: `1px solid ${T.line.strong}` }}>
          <span style={{ position: "absolute", top: "2px", left: checked ? "18px" : "2px", width: "18px", height: "18px",
            borderRadius: "50%", background: checked ? T.surface.canvas : T.content.secondary,
            transition: `left ${T.motion.micro} ${T.motion.swift}` }}/>
        </span>
      )}
    </button>
  );
}
