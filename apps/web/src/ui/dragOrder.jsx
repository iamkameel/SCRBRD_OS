import { useCallback, useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { Icon } from "./icons.jsx";

/**
 * A LIST PUT IN ORDER BY HOLDING AND DRAGGING (Kameel, 26 Dec 2026): "hold on a
 * player and be able to select and drag and move them". One piece, for every
 * list of a side: a setup's (scorer/practice.jsx) and the team sheet's
 * (views/cockpit/PickSide.jsx).
 *
 * Hold a row for HOLD_MS, or take it by its handle, and it lifts; the others
 * make room; let go and it stays. A plain swipe scrolls the page, because a
 * finger that moves before the hold is up was never holding. Near the edge the
 * list scrolls. Let go away from the list, press Escape or Back, or lose the
 * touch, and nothing has changed. Pointer events only, no dependency.
 *
 * Dragging is never the only way (WCAG 2.5.7): a tap on the row opens the
 * list's own sheet, which moves him by buttons.
 *
 * The rows stay where they are in the document while one is dragged: they are
 * shifted by transform, and the order is written once, when it is let go. A
 * list has zones (the eleven, the twelfth man, the bench), each an element
 * with `zoneProps(name)`; `onDrop(id, zone, at)` says where he was let go.
 */
export const HOLD_MS = 330;
const SLOP = 8, EDGE = 64, OUTSIDE = 72;

const buzz = () => { try { if (!matchMedia("(prefers-reduced-motion: reduce)").matches && localStorage.getItem("scrbrd:haptic") !== "off") navigator.vibrate?.(12); } catch { /* no buzz here */ } };
/** What scrolls under a row: its nearest scrolling box, or the page. @param {HTMLElement} el */
function scroller(el) {
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
  }
  return null;
}

/**
 * @param {{ onDrop: (id: string, zone: string, at: number) => void, allow?: (id: string, zone: string) => boolean, onTap?: (id: string) => void }} o
 */
export function useDragOrder({ onDrop, allow, onTap }) {
  const rows = useRef(/** @type {Map<string, {el: HTMLElement, zone: string}>} */ (new Map()));
  const zones = useRef(/** @type {Map<string, HTMLElement>} */ (new Map()));
  const [drag, setDrag] = useState(/** @type {{id: string, dy: number, h: number, from: string, was: number, zone: string | null, at: number} | null} */ (null));
  const live = useRef(/** @type {any} */ (null));
  const latest = useRef({ onDrop, allow, onTap });
  useEffect(() => { latest.current = { onDrop, allow, onTap }; });
  const tapped = useRef(0);   // when a drag ended: the click that follows it is not a tap

  const end = useCallback((/** @type {boolean} */ keep) => {
    const d = live.current;
    if (!d) return;
    live.current = null;
    clearTimeout(d.timer); cancelAnimationFrame(d.raf);
    d.off();
    if (!d.lifted) return;
    tapped.current = performance.now();
    const to = d.to;
    setDrag(null);
    if (keep && to?.zone && !(to.zone === d.from && to.at === d.was)) { buzz(); latest.current.onDrop(d.id, to.zone, to.at); }
  }, []);
  useEffect(() => () => end(false), [end]);
  // Once he is lifted the finger is his, not the page's. It listens for as long as the list is drawn: an iPhone may
  // not let a listener added after the finger is down stop the page from scrolling, and the scroll takes the drag.
  useEffect(() => {
    const onTouch = (/** @type {TouchEvent} */ t) => { if (live.current?.lifted && t.cancelable) t.preventDefault(); };
    document.addEventListener("touchmove", onTouch, { passive: false });
    return () => document.removeEventListener("touchmove", onTouch);
  }, []);

  const start = useCallback((/** @type {string} */ id, /** @type {PointerEvent} */ e, /** @type {boolean} */ byHandle) => {
    if (live.current || (e.pointerType === "mouse" && e.button !== 0) || !e.isPrimary) return;
    const row = rows.current.get(id);
    if (!row) return;
    const d = live.current = { id, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, lifted: false, from: row.zone, was: 0, to: /** @type {any} */ (null), timer: 0, raf: 0, off: () => {} };
    const box = scroller(row.el);
    const scrolled = () => (box ? box.scrollTop : scrollY);
    let y0 = 0, tops = /** @type {{id: string, zone: string, mid: number}[]} */ ([]), places = /** @type {{name: string, top: number, bottom: number, left: number, right: number}[]} */ ([]), h = 0;
    const place = () => {
      const y = d.cy + scrolled(), dy = y - y0;
      const inside = places.find((z) => y >= z.top && y < z.bottom) ?? places.map((z) => ({ z, far: Math.min(Math.abs(y - z.top), Math.abs(y - z.bottom)) })).sort((a, b) => a.far - b.far).filter((q) => q.far <= OUTSIDE)[0]?.z;
      const near = inside && d.cx >= inside.left - OUTSIDE && d.cx <= inside.right + OUTSIDE;
      const zone = near && (inside.name === d.from || (latest.current.allow?.(id, inside.name) ?? true)) ? inside.name : null;
      const at = zone ? tops.filter((r) => r.zone === zone && r.id !== id && r.mid < y).length : 0;
      const to = { zone, at };
      if (d.to && zone && (d.to.zone !== zone || d.to.at !== at)) buzz();
      d.to = to;
      setDrag({ id, dy, h, from: d.from, was: d.was, zone, at });
    };
    const roll = () => {
      if (live.current !== d) return;
      const r = box?.getBoundingClientRect(), top = (r?.top ?? 0) + EDGE, foot = (r ? r.bottom : innerHeight) - EDGE;
      // Only as far as the list goes: past its own top or foot there is nowhere to put him.
      const y = d.cy + scrolled(), first = Math.min(...places.map((z) => z.top)), last = Math.max(...places.map((z) => z.bottom));
      const by = d.cy < top && y > first + 8 ? -Math.ceil((top - d.cy) / 6) : d.cy > foot && y < last - 8 ? Math.ceil((d.cy - foot) / 6) : 0;
      if (by) { const before = scrolled(); (box ?? window).scrollBy(0, Math.max(-12, Math.min(12, by))); if (scrolled() !== before) place(); }
      d.raf = requestAnimationFrame(roll);
    };
    const lift = () => {
      if (live.current !== d || d.lifted) return;
      d.lifted = true;
      const at = scrolled();
      h = row.el.getBoundingClientRect().height + 2;
      y0 = d.y + at;
      tops = [...rows.current].filter(([, r]) => r.el.isConnected).map(([k, r]) => { const b = r.el.getBoundingClientRect(); return { id: k, zone: r.zone, mid: b.top + b.height / 2 + at }; }).sort((a, b) => a.mid - b.mid);
      places = [...zones.current].filter(([, el]) => el.isConnected).map(([name, el]) => { const b = el.getBoundingClientRect(); return { name, top: b.top + at, bottom: b.bottom + at, left: b.left, right: b.right }; });
      d.was = tops.filter((r) => r.zone === d.from).findIndex((r) => r.id === id);
      buzz(); place();
      d.raf = requestAnimationFrame(roll);
    };
    const onMove = (/** @type {PointerEvent} */ m) => {
      if (m.pointerId !== e.pointerId) return;
      d.cx = m.clientX; d.cy = m.clientY;
      if (!d.lifted) {
        if (Math.hypot(d.cx - d.x, d.cy - d.y) < (byHandle ? 3 : SLOP)) return;
        // Moved before the hold was up: a swipe, and the page's. A mouse has no swipe, and a handle is for this.
        if (byHandle || m.pointerType === "mouse") lift(); else end(false);
        return;
      }
      place();
    };
    const onUp = (/** @type {PointerEvent} */ u) => { if (u.pointerId === e.pointerId) end(true); };
    const onOff = () => end(false);
    const onKey = (/** @type {KeyboardEvent} */ k) => { if (k.key === "Escape" && d.lifted) { k.preventDefault(); k.stopPropagation(); end(false); } };
    const onMenu = (/** @type {Event} */ c) => c.preventDefault();
    addEventListener("pointermove", onMove); addEventListener("pointerup", onUp); addEventListener("pointercancel", onOff);
    addEventListener("popstate", onOff); addEventListener("blur", onOff); addEventListener("keydown", onKey, true);
    addEventListener("contextmenu", onMenu);
    d.off = () => {
      removeEventListener("pointermove", onMove); removeEventListener("pointerup", onUp); removeEventListener("pointercancel", onOff);
      removeEventListener("popstate", onOff); removeEventListener("blur", onOff); removeEventListener("keydown", onKey, true);
      removeEventListener("contextmenu", onMenu);
    };
    if (!byHandle) d.timer = /** @type {any} */ (setTimeout(lift, HOLD_MS));
  }, [end]);

  /** How far a row stands from its place while another is dragged. */
  const shift = (/** @type {string} */ zone, /** @type {number} */ i) => {
    if (!drag || drag.zone == null) return 0;
    let by = 0;
    const same = zone === drag.from;
    if (same && i > drag.was) by -= drag.h;                                    // the gap he left closes
    const k = same && i > drag.was ? i - 1 : i;
    if (zone === drag.zone && k >= drag.at) by += drag.h;                      // and room is made where he is
    return by;
  };
  /** The place a row would have if he were let go now, so the numbers read as they will. */
  const landing = (/** @type {string} */ id, /** @type {string} */ zone, /** @type {number} */ i) => {
    if (!drag || drag.zone == null) return i;
    if (drag.id === id) return drag.zone === zone ? drag.at : i;
    const k = zone === drag.from && i > drag.was ? i - 1 : i;
    return zone === drag.zone && k >= drag.at ? k + 1 : k;
  };
  return {
    landing, dragging: drag?.id ?? null, over: drag?.zone ?? null, at: drag?.at ?? null, from: drag?.from ?? null,
    zoneProps: (/** @type {string} */ name) => ({ ref: (/** @type {HTMLElement | null} */ el) => { if (el) zones.current.set(name, el); else zones.current.delete(name); }, "data-zone": name }),
    /** A row: `i` is its place in its zone. */
    rowProps: (/** @type {string} */ id, /** @type {string} */ zone, /** @type {number} */ i) => {
      const me = drag?.id === id, by = me ? drag.dy : shift(zone, i);
      return {
        ref: (/** @type {HTMLElement | null} */ el) => { if (el) rows.current.set(id, { el, zone }); else rows.current.delete(id); },
        className: `drag-row${me ? " drag-lifted" : drag ? " drag-room" : ""}`,
        style: by ? { transform: `translateY(${by}px)${me ? " scale(1.02)" : ""}` } : undefined,
        onPointerDown: (/** @type {import("react").PointerEvent} */ e) => start(id, e.nativeEvent, false),
        onClick: () => { if (performance.now() - tapped.current > 150) latest.current.onTap?.(id); },
      };
    },
    handleProps: (/** @type {string} */ id) => ({ onPointerDown: (/** @type {import("react").PointerEvent} */ e) => { e.stopPropagation(); start(id, e.nativeEvent, true); } }),
  };
}

export const dragCss = () => `
  .drag-row{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:pan-y;position:relative}
  .drag-room{transition:transform 160ms cubic-bezier(.2,0,0,1)}
  .drag-lifted{z-index:5;box-shadow:${T.elevation.lg};border-color:${T.content.primary}!important;cursor:grabbing}
  .drag-handle{touch-action:none;cursor:grab;width:44px;align-self:stretch;min-height:44px;display:grid;place-items:center;flex:0 0 auto;color:${T.content.secondary}}
  @media(prefers-reduced-motion:reduce){.drag-room{transition:none}}
`;

/** The six dots: a drag at once, with no hold. The row's own button is the way without a drag, so it is not announced. */
export function DragHandle({ testid, ...rest }) {
  return (
    <span aria-hidden="true" className="drag-handle" data-testid={testid} {...rest}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        {[3, 8, 13].flatMap((y) => [5, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5"/>))}
      </svg>
    </span>
  );
}

/**
 * What a tap on a player opens: the same moves by buttons. It stays open while
 * he is moved up and down, and says where he stands.
 * @param {{ place: string, count: number, no: number | null, onUp?: (() => void) | null, onDown?: (() => void) | null, onPlace?: (n: number) => void, children?: any }} p
 */
export function MoveButtons({ place, count, no, onUp, onDown, onPlace, children }) {
  const key = (/** @type {boolean} */ on = false) => ({ minHeight: "48px", minWidth: "44px", padding: `0 ${T.space.sm}`, borderRadius: T.radius.md, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: T.space.sm,
    fontFamily: T.type.body, fontSize: "16px", fontWeight: 600, color: on ? T.surface.canvas : T.content.primary, background: on ? T.content.primary : T.surface.interactive, border: `1px solid ${on ? T.content.primary : T.line.strong}` });
  return (
    <div data-testid="move-sheet" style={{ display: "grid", gap: T.space.md, paddingBottom: T.space.sm }}>
      <p role="status" data-testid="move-place" style={{ ...T.role.body, margin: 0, color: T.content.primary }}>{place}</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: T.space.sm }}>
        <button type="button" className="pressBtn os-state" data-testid="move-up" disabled={!onUp} onClick={onUp ?? undefined} style={key()}><Icon name="chevron-down" size={20} style={{ transform: "rotate(180deg)" }}/>Move up</button>
        <button type="button" className="pressBtn os-state" data-testid="move-down" disabled={!onDown} onClick={onDown ?? undefined} style={key()}><Icon name="chevron-down" size={20}/>Move down</button>
      </div>
      {onPlace && count > 0 && (
        <div role="group" aria-label="Move to a place" style={{ display: "grid", gap: T.space.xs }}>
          <p style={{ ...T.role.body, fontSize: "14px", margin: 0, color: T.content.secondary }}>To a place</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6,minmax(44px,1fr))", gap: T.space.xs }}>
            {Array.from({ length: count }, (_, i) => (
              <button key={i} type="button" className="pressBtn os-state" data-testid={`move-to-${i + 1}`} aria-pressed={no === i + 1} aria-label={`To number ${i + 1}`} onClick={() => onPlace(i + 1)} style={key(no === i + 1)}>{i + 1}</button>
            ))}
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
