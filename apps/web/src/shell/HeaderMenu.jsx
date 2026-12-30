import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ROLES, ROLE_FAMILIES, canonicalRole } from "../design/roles.js";
import { T } from "../design/tokens.js";
import { THEME_CHOICES, useTheme } from "../design/theme.js";
import { homeOf } from "../design/homes.js";
import { usePlaces } from "../lib/homeNav.js";
import { rolesHeld, useShownAs, whatHeIs } from "../lib/showAs.js";
import { Icon } from "../ui/icons.jsx";
import { LockNow } from "../ui/lockNow.jsx";
import { useLeaves } from "../ui/arrive.js";

/**
 * THE MENU, on a phone (Kameel, 26 Dec 2026: "I can't find any hamburger menus or settings options. I'm feeling a
 * little bit lost in terms of how to navigate some of these areas, like wanting to turn dark mode and light mode on,
 * switching user roles"). One button at the right of the header, the same for staff, a parent and a pupil: three
 * lines, named Menu. It opens a sheet, in this order: who he is here; Raise a concern; every home he reaches, with
 * what is beneath each; light or dark; which of his roles SCRBRD is shown as; Settings, Lock now, Sign out. The
 * laptop's rail holds the homes itself, and offers light or dark and the roles at its foot (LookAndRole, below).
 *
 * It decides nothing: the homes are lib/homeNav.js's, the same narrowed reach the dock is drawn from.
 */

/**
 * A menu that opens from a button: focus moves to its first item (or, for a list of choices, the chosen one), the arrows and Home and End
 * move within it, Escape closes it and gives focus back to the button, and a tap outside or a Tab away closes it.
 * @param {boolean} open @param {() => void} close
 * @param {import("react").RefObject<HTMLElement | null>} btn @param {import("react").RefObject<HTMLElement | null>} menu
 */
export function useMenuKeys(open, close, btn, menu, toChecked = false) {
  useEffect(() => {
    if (!open) return undefined;
    const items = () => /** @type {HTMLElement[]} */ ([...(menu.current?.querySelectorAll('[role^="menuitem"]') ?? [])]);
    ((toChecked ? /** @type {HTMLElement | null} */ (menu.current?.querySelector('[aria-checked="true"]')) : null) ?? items()[0])?.focus();
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "Escape") { e.stopPropagation(); close(); btn.current?.focus(); return; }
      if (e.key === "Tab") { close(); return; }
      const all = items();
      const at = all.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      const to = e.key === "ArrowDown" ? (at + 1) % all.length : e.key === "ArrowUp" ? (at - 1 + all.length) % all.length
        : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -1;
      if (to < 0 || !all.length) return;
      e.preventDefault();
      all[to].focus();
    };
    const away = (/** @type {Event} */ e) => { const t = /** @type {Node} */ (e.target); if (!menu.current?.contains(t) && !btn.current?.contains(t)) close(); };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", away);
    return () => { document.removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", away); };
  }, [open, close, btn, menu, toChecked]);
}

export const sheetStyle = () => ({
  position: "absolute", right: 0, top: "calc(100% + 6px)", background: T.surface.overlay, border: `1px solid ${T.line.normal}`,
  borderRadius: T.radius.lg, overflowY: "auto", minWidth: "220px", maxWidth: "calc(100vw - 16px)", maxHeight: "min(70vh,520px)",
  zIndex: 200, boxShadow: T.elevation.lg, padding: `${T.space.xs} 0`, overscrollBehavior: "contain",
});
const itemStyle = (/** @type {boolean} */ on = false) => ({
  width: "100%", padding: "8px 14px", minHeight: "44px", display: "flex", alignItems: "center", gap: "10px",
  background: on ? T.surface.interactive : "transparent", border: "none", cursor: "pointer", textAlign: "left",
  fontFamily: T.type.body, fontSize: "14px", color: T.content.primary,
});
export const headStyle = () => ({
  padding: "10px 14px 4px", fontFamily: T.type.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.1em",
  textTransform: "uppercase", color: T.content.tertiary,
});

/**
 * The phone's own Back closes what is open instead of leaving the page: opening puts one step on the history, which
 * Back, or closing any other way, takes off again. `leave(then)` closes, and does `then` once the step is off, so a
 * page it opens is not the one taken back.
 * @param {boolean} open @param {(on: boolean) => void} setOpen
 */
function useBackCloses(open, setOpen) {
  const then = useRef(/** @type {(() => void) | null} */ (null));
  useEffect(() => {
    const popped = () => { setOpen(false); const go = then.current; then.current = null; go?.(); };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, [setOpen]);
  useEffect(() => { if (open && !window.history.state?.menuOpen) window.history.pushState({ ...window.history.state, menuOpen: true }, ""); }, [open]);
  return useCallback((/** @type {() => void} */ go = () => {}) => {
    setOpen(false);
    if (!window.history.state?.menuOpen) { go(); return; }
    then.current = go;
    window.history.back();
  }, [setOpen]);
}

const rule = () => ({ borderTop: `1px solid ${T.line.subtle}`, marginTop: T.space.xs, paddingTop: T.space.xs });
const pic = () => ({ display: "flex", flexShrink: 0, color: T.content.secondary });

/** One of a set of choices, marked by its tick and its weight, not by colour alone. */
function Choice({ on, onPick, testid, children }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={on} tabIndex={-1} onClick={onPick} className="pressBtn os-state" data-testid={testid} data-selected={on}
      style={{ ...itemStyle(on), fontWeight: on ? 600 : 400 }}>
      <span aria-hidden="true" style={{ ...pic(), width: "16px", color: T.content.primary }}>{on && <Icon name="check"/>}</span>{children}
    </button>
  );
}

/**
 * Light, dark, or the phone's own setting: one tap, at once (design/theme.js; Settings' Appearance says the same words).
 * Side by side in the phone's sheet; one under another in the rail, which is too narrow for three.
 * @param {{ stacked?: boolean }} p
 */
function LightOrDark({ stacked = false }) {
  const { preference, setPreference } = useTheme();
  return (
    <div role="group" aria-label="Light or dark" data-testid="menu-theme">
      <div aria-hidden="true" style={headStyle()}>Light or dark</div>
      <div role="none" style={{ display: "grid", gridTemplateColumns: `repeat(${stacked ? 1 : THEME_CHOICES.length}, minmax(0, 1fr))`, gap: "4px", margin: "2px 10px 8px", padding: "4px",
        border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, background: T.surface.base }}>
        {THEME_CHOICES.map((c) => {
          const on = preference === c.value;
          return (
            <button key={c.value} type="button" role="menuitemradio" aria-checked={on} tabIndex={-1} onClick={() => setPreference(c.value)} className="pressBtn os-state" data-testid={`menu-theme-${c.value}`} data-selected={on}
              style={{ minHeight: stacked ? "44px" : "48px", padding: "4px 6px", borderRadius: T.radius.sm, cursor: "pointer", border: `1px solid ${on ? T.line.strong : "transparent"}`, background: on ? T.surface.interactive : "transparent",
                color: on ? T.content.primary : T.content.secondary, fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.25, fontWeight: on ? 600 : 500 }}>{c.label}</button>
          );
        })}
      </div>
    </div>
  );
}

/** Which of his roles SCRBRD is laid out as (lib/showAs.js). Only for a person who holds more than one. */
function ShowAs({ onShow }) {
  const as = useShownAs(), held = rolesHeld();
  if (held.length < 2) return null;
  return (
    <div role="group" aria-label="Show SCRBRD as" data-testid="menu-show-as">
      <div aria-hidden="true" style={headStyle()}>Show SCRBRD as</div>
      <Choice on={!as} onPick={() => onShow(null)} testid="menu-show-everything">Everything</Choice>
      {held.map((r) => <Choice key={r.key} on={as?.key === r.key} onPick={() => onShow(r.key)} testid={`menu-show-${r.key}`}>{r.words}</Choice>)}
    </div>
  );
}

/**
 * A home, and beneath it, one tap away, what is in it. Every one starts closed, so that the whole Menu, down to light
 * or dark and Settings, is on the screen when it opens.
 */
function Place({ p, active, onGo }) {
  const [open, setOpen] = useState(false);
  const here = !!active && (homeOf(active) === homeOf(p.key) || p.under.some((u) => u.to === active));
  const id = useId();
  return (
    <Fragment>
      <div role="none" style={{ display: "flex" }}>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => onGo(p.key)} className="pressBtn os-state" data-testid={`nav-${p.key}`}
          aria-current={active === p.key ? "page" : undefined} style={{ ...itemStyle(here), flex: 1, minWidth: 0, fontWeight: 600 }}>
          <span aria-hidden="true" style={pic()}><Icon name={p.icon}/></span>{p.word}
        </button>
        {p.under.length > 0 && (
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => setOpen(!open)} className="pressBtn os-state" data-testid={`menu-open-${p.key}`}
            aria-expanded={open} aria-controls={open ? id : undefined} aria-label={`What is in ${p.word}`}
            style={{ ...itemStyle(), width: "52px", flexShrink: 0, padding: 0, justifyContent: "center", color: T.content.secondary }}>
            <span aria-hidden="true" style={{ display: "flex", transform: open ? "rotate(180deg)" : "none" }}><Icon name="chevron-down"/></span>
          </button>
        )}
      </div>
      {open && p.under.length > 0 && (
        <div role="group" id={id} aria-label={p.word} data-testid={`menu-in-${p.key}`}>
          {p.under.map((u) => (
            <button key={`${u.to}#${u.section ?? ""}`} type="button" role="menuitem" tabIndex={-1} onClick={() => onGo(u.to, u.section)} className="pressBtn os-state"
              data-testid={`menu-to-${u.section ?? u.to}`} aria-current={!u.section && active === u.to && u.to !== p.key ? "page" : undefined}
              style={{ ...itemStyle(!u.section && active === u.to), paddingLeft: "42px" }}>{u.word}</button>
          ))}
        </div>
      )}
    </Fragment>
  );
}

/**
 * The button and its sheet.
 * @param {{ name: string, role: string, demo: boolean, active: string | null, open: boolean, setOpen: (on: boolean) => void,
 *           onNav: (key: string, section?: string | null) => void, onShow: (as: string | null) => void,
 *           onSignOut: (() => void) | null, onRoleChange: (role: string) => void }} props
 */
export function HeaderMenu({ name, role, demo, active, open, setOpen, onNav, onShow, onSignOut, onRoleChange }) {
  const btn = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const menu = useRef(/** @type {HTMLDivElement | null} */ (null));
  const leaves = useLeaves(menu);
  const leave = useBackCloses(open, setOpen);
  const close = useCallback(() => leave(), [leave]);
  useMenuKeys(open, close, btn, menu);
  const places = usePlaces(role);
  const as = useShownAs();
  const what = demo ? (ROLES[role]?.label ?? "") : whatHeIs(role);
  const [tall, setTall] = useState(0);
  // From under the header to just clear of the foot of the screen; what is longer scrolls inside.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const fit = () => setTall(window.innerHeight - (btn.current?.closest("header")?.getBoundingClientRect().bottom ?? 52) - 14);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);
  return (
    <>
      <button type="button" ref={btn} onClick={() => (open ? close() : setOpen(true))} className="pressBtn os-state" data-testid="header-account"
        aria-haspopup="menu" aria-expanded={open} aria-label="Menu"
        style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "44px", minWidth: "44px", padding: 0, flexShrink: 0, borderRadius: T.radius.pill, cursor: "pointer",
          color: T.content.primary, fontSize: "20px", background: open ? T.surface.interactive : "transparent", border: `1px solid ${open ? T.line.strong : "transparent"}` }}>
        <Icon name="menu"/>
      </button>
      {open && (
        <div ref={leaves} className="os-menu" role="menu" aria-label={`Menu. ${name}${what && what !== name ? `, ${what}` : ""}`} data-testid="header-account-menu"
          style={{ ...sheetStyle(), right: "8px", width: "min(400px, calc(100% - 16px))", boxSizing: "border-box", maxHeight: tall ? `${tall}px` : "80vh" }}>
          <div aria-hidden="true" data-testid="menu-who" style={{ padding: "10px 14px 8px", overflowWrap: "anywhere" }}>
            <div style={{ fontFamily: T.type.head, fontSize: "16px", fontWeight: 700, color: T.content.primary }}>{name}</div>
            {what && what !== name && <div style={{ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.4, color: T.content.secondary }}>{what}</div>}
          </div>
          {as && (
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => leave(() => onShow(null))} className="pressBtn os-state" data-testid="menu-showing" style={{ ...itemStyle(), display: "block" }}>
              Showing as {as.words} · <span style={{ fontWeight: 600, textDecoration: "underline" }}>Show everything</span>
            </button>
          )}
          {/* Everybody's, before the places to go and set apart from them (Kameel, 26 Dec 2026). It carries no mark: whether any concern exists is
              said by nothing here (Q7; SAFEGUARDING_DSO §1 principle 3). */}
          <div role="none" style={rule()}>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => leave(() => onNav("safeguarding"))} className="pressBtn os-state" data-testid="nav-safeguarding"
              aria-current={active === "safeguarding" ? "page" : undefined} style={itemStyle(active === "safeguarding")}>
              <span aria-hidden="true" style={pic()}><Icon name="hand-heart"/></span>Raise a concern
            </button>
          </div>
          <div role="group" aria-label="Where to go" data-testid="menu-places" style={rule()}>
            {places.map((p) => <Place key={p.key} p={p} active={active} onGo={(k, section = null) => leave(() => onNav(k, section))}/>)}
          </div>
          <div role="none" style={rule()}><LightOrDark/></div>
          {!demo && rolesHeld().length > 1 && <div role="none" style={rule()}><ShowAs onShow={(k) => leave(() => onShow(k))}/></div>}
          <div role="none" style={rule()}>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => leave(() => onNav("settings"))} className="pressBtn os-state" data-testid="nav-settings"
              aria-current={active === "settings" ? "page" : undefined} style={itemStyle(active === "settings")}>
              <span aria-hidden="true" style={pic()}><Icon name="settings"/></span>Settings
            </button>
            <LockNow menu style={itemStyle()} onDone={() => { close(); btn.current?.focus(); }}/>
            {onSignOut && (
              <button type="button" role="menuitem" tabIndex={-1} onClick={() => leave(onSignOut)} className="pressBtn os-state" data-testid="header-signout" style={itemStyle()}>
                <span aria-hidden="true" style={pic()}><Icon name="log-out"/></span>Sign out
              </button>
            )}
          </div>
          {demo && (
            <div role="none" style={rule()}>
              <div aria-hidden="true" style={headStyle()}>Switch role (demo)</div>
              <RoleOptions role={role} onPick={(r) => leave(() => { onRoleChange(r); btn.current?.focus(); })}/>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/**
 * The same two choices on a laptop, at the foot of the rail beside the person's name: opened in place, because the
 * rail cuts off what hangs outside it. Collapsed, the rail is opened first.
 * @param {{ collapsed: boolean, onWiden: () => void, onShow: (as: string | null) => void, demo: boolean, style: import("react").CSSProperties }} props
 */
export function LookAndRole({ collapsed, onWiden, onShow, demo, style }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const menu = useRef(/** @type {HTMLDivElement | null} */ (null));
  const close = useRef(() => setOpen(false)).current;
  useMenuKeys(open, close, btn, menu, true);
  const words = !demo && rolesHeld().length > 1 ? "Light, dark and role" : "Light or dark";
  return (
    <>
      {open && !collapsed && (
        <div ref={menu} role="menu" aria-label={words} data-testid="rail-look-menu"
          style={{ maxHeight: "46vh", overflowY: "auto", margin: "0 2px 6px", border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, background: T.surface.overlay }}>
          <LightOrDark stacked/>
          {!demo && <ShowAs onShow={(k) => { setOpen(false); onShow(k); }}/>}
        </div>
      )}
      <button type="button" ref={btn} onClick={() => { if (collapsed) onWiden(); setOpen(collapsed || !open); }} className="pressBtn os-state" data-testid="rail-look"
        aria-haspopup="menu" aria-expanded={open && !collapsed} aria-label={collapsed ? words : undefined} style={style}>
        <span aria-hidden="true" style={{ display: "flex", fontSize: "14px", flexShrink: 0, color: T.content.secondary }}><Icon name="sun"/></span>{!collapsed && words}
      </button>
    </>
  );
}

/**
 * The demonstration's roles, grouped by family, ONE ENTRY PER ROLE. ROLES is the lookup table, whose aliases carry
 * their target's label; ROLE_FAMILIES is the canonical set, so no role is listed twice.
 * @param {{ role: string, onPick: (role: string) => void }} props
 */
export function RoleOptions({ role, onPick }) {
  return Object.entries(ROLE_FAMILIES).map(([family, members]) => (
    <div key={family} role="group" aria-label={family}>
      <div aria-hidden="true" style={{ ...headStyle(), padding: "9px 14px 3px", letterSpacing: "0.12em" }}>{family}</div>
      {members.map((r) => {
        const rc = ROLES[r];
        const current = role === r || canonicalRole(role) === r;
        return (
          <button type="button" key={r} role="menuitemradio" aria-checked={current} tabIndex={-1} onClick={() => onPick(r)}
            className="pressBtn os-state" data-testid={`role-option-${r}`} data-selected={current}
            style={{ ...itemStyle(current), fontSize: "12px", gap: "8px" }}>
            <span aria-hidden="true" style={{ display: "flex", color: T.content.secondary }}><Icon name={rc.icon}/></span>
            <span style={{ color: current ? rc.color : T.content.secondary }}>{rc.label}</span>
          </button>
        );
      })}
    </div>
  ));
}
