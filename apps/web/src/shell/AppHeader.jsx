import { isCovered } from "../lib/secondStep.js";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { NAV_META, ROLES } from "../design/roles.js";
import { useTurn } from "../ui/said.jsx";
import { D, T } from "../design/tokens.js";
import { useNotifications } from "../lib/notifications.js";
import { goBack, useBackSays } from "../lib/steps.js";
import { Icon } from "../ui/icons.jsx";
import { Logo } from "../ui/logo.jsx";
import { HeaderMenu, RoleOptions, headStyle, sheetStyle, useMenuKeys } from "./HeaderMenu.jsx";

// Opened by a tap, so it is not in the first download (the entry chunk is held to a ceiling, tools/check-bundle.mjs).
const GlobalSearch = lazy(() => import("./GlobalSearch.jsx").then((m) => ({ default: m.GlobalSearch })));

/**
 * THE HEADER, one for everybody (DESIGN_DIRECTION §2.1, redesign slice 12): the staff application's, the family's
 * and the pupil's, signed in, on every screen. On a phone, left to right:
 *   0. Back, wherever there is somewhere in the app to go back to (Kameel, 31 Dec 2026: "we're going to need to go
 *      back button"): one step of the one history (lib/steps.js), as the phone's own Back is;
 *   1. the SCRBRD mark, which goes to the first screen;
 *   2. for staff, the search;
 *   3. the bell, with the one read count (the server's, lib/notifications.js), which opens the notices;
 *   4. the Menu (HeaderMenu.jsx): three lines, 44px, always on the screen. Its first line is "Raise a concern".
 * Until 26 Dec 2026 the row held "Raise a concern" in words and, last, the person's name, which opened Settings and
 * Sign out. Kameel, on his phone: "I can't find any hamburger menus or settings options"; at a larger text size the
 * name was off the edge of the screen; and of the concern, "it's taken up too much space in a prime property", "Move
 * it for everyone". It is one tap further, on every screen, and stays on the card on every Today and Home.
 * At 1366 the side rail holds the menu, the mark, the name and the way out (Sidebar.jsx), so the header does not
 * repeat them: it is the bell and "Raise a concern" in words (and the staff's search and live matches).
 *
 * Test ids: the header is `topbar` in the staff application and `persona-bar` in the family's and the pupil's,
 * which is how the walks tell which application is laid out. `nav-safeguarding` is a destination (the shell's
 * nav-<key> rule, Sidebar.jsx); the Menu's button (`header-account`, the name it was) and the mark are controls.
 *
 * @param {{ role: string, persona?: string | null, wide?: boolean, demo?: boolean, home: string,
 *           onNav: (key: string, section?: string | null) => void, onShow?: (as: string | null) => void, onRoleChange?: (role: string) => void, userName?: string | null,
 *           active?: string | null, onSignOut?: (() => void) | null,
 *           onOpen?: ((kind: "players" | "teams" | "grounds" | "matches" | "competitions" | "staff", id: string) => void) | null }} props
 *   `onOpen`: the search's way to open the thing a result names (App.jsx openFound)
 */
function AppHeader({ role, persona = null, wide = false, demo = false, home, onNav, onShow = () => {}, onRoleChange = () => {}, userName = null, active = null, onSignOut = null, onOpen = null }) {
  // The unread badge is the SERVER's count of the notices it agreed to send this person (my_notifications, db/89),
  // from the one store every badge reads. Null while uncounted: no badge rather than a number nobody counted.
  const { unread: counted, list: notices } = useNotifications(role);
  const unread = counted ?? 0;
  const bell = useTurn(counted);   // turns when the number changes while you watch, never on first load
  // Notices the second sign-in step keeps back: said, never counted here.
  const kept = isCovered(notices) ? ". Some are locked" : "";
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBtn = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const staff = !persona;
  // The bell opens the notices: the family's own Notices, which stays on her bar too (EP §1.7), or the one notices
  // screen everybody else has. Named by the screen it opens.
  const bellTo = persona === "family" ? "notices" : "notifications";
  const bellWord = NAV_META[bellTo].label;
  const name = (userName ?? "").trim() || ROLES[role]?.label || "You";
  const [menuOpen, setMenuOpen] = useState(false);
  const back = useBackSays();

  // Closing the search gives focus back to the button that opened it.
  const closeSearch = () => { setSearchOpen(false); requestAnimationFrame(() => searchBtn.current?.focus()); };
  // Keyboard shortcut: Cmd/Ctrl+K, where there is a search.
  useEffect(() => {
    if (!staff) return undefined;
    const handler = (/** @type {KeyboardEvent} */ e) => { if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); setSearchOpen(true); } };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [staff]);

  const quiet = (/** @type {boolean} */ on) => ({
    display: "flex", alignItems: "center", justifyContent: "center", minWidth: "44px", minHeight: "44px", flexShrink: 0,
    borderRadius: T.radius.pill, cursor: "pointer", color: T.content.secondary,
    background: on ? T.surface.interactive : "transparent", border: `1px solid ${on ? T.line.strong : "transparent"}`,
  });

  return (
    <>
      {searchOpen && <Suspense fallback={null}><GlobalSearch role={role} onNav={onNav} onClose={closeSearch} onOpen={onOpen}/></Suspense>}
      <header data-testid={persona ? "persona-bar" : "topbar"} data-wide={wide ? "true" : "false"}
        className="os-glass os-hdr" data-back={back ? (staff ? "staff" : "persona") : undefined}
        style={{ minHeight: "52px", borderRadius: 0, borderLeft: "none", borderRight: "none", borderTop: "none", display: "flex", alignItems: "center",
          padding: `0 ${T.space.lg}`, gap: "10px", flexShrink: 0, position: "sticky", top: 0, zIndex: menuOpen ? 450 : 100 /* its sheet lies over the dock, which is 400 */ }}>

        {/* 0. Back. On a narrow phone the mark gives way to it: its word for its glyph, and at 200% zoom, where five
            44px buttons are wider than the screen, the mark itself (the dock and the Menu both hold Home). */}
        {back && <>
          <style>{`@media(max-width:359px){.os-hdr[data-back] .os-hdr-mark-word{display:none}.os-hdr[data-back] .os-hdr-mark-glyph{display:flex}}
@media(max-width:231px){.os-hdr[data-back="staff"] .os-hdr-mark{display:none!important}}`}</style>
          <button type="button" onClick={goBack} className="pressBtn os-state" data-testid="header-back" aria-label={back} title={back}
            style={{ ...quiet(false), color: T.content.primary, fontSize: "22px" }}><Icon name="chevron-left"/></button>
        </>}

        {/* 1. The mark: the first screen. The rail carries it at 1366. */}
        {!wide && (
          <button type="button" onClick={() => onNav(home)} data-testid="header-mark" aria-label="SCRBRD, home" className="pressBtn os-hdr-mark"
            style={{ ...quiet(false), flexShrink: 1, overflow: "hidden", padding: "0 2px" }}>
            <span className="os-hdr-mark-word"><Logo height={24}/></span>
            {/* The rail's own small mark, on a phone zoomed to 200% (Sidebar.jsx, collapsed). */}
            <span className="os-hdr-mark-glyph" aria-hidden="true" style={{ width: "30px", height: "30px", borderRadius: D.md, background: D.gradMain, color: T.light.actionInk, alignItems: "center", justifyContent: "center", fontSize: "14px" }}><Icon name="bat"/></span>
          </button>
        )}

        {/* Live matches: on a laptop only. On a phone it was a bare green dot beside the bar's own Matches (§2.1). */}
        {staff && wide && (
          <button type="button" onClick={() => onNav("matches")} className="pressBtn" data-testid="topbar-live" aria-label="Live matches"
            style={{ display: "flex", alignItems: "center", gap: "6px", padding: "4px 10px", minHeight: "44px", borderRadius: D.pill, background: D.emerald + "14", border: `1px solid ${D.emerald}30`, cursor: "pointer", flexShrink: 0 }}>
            <div className="live-dot"/><span style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.emerald, letterSpacing: "0.06em", whiteSpace: "nowrap" }}>LIVE</span>
          </button>
        )}

        {/* Search, or ask Stats-Magic: the staff's, as it was. Its icon alone on a phone, still named. */}
        {staff && (
          <button type="button" ref={searchBtn} onClick={() => setSearchOpen(true)} className="pressBtn os-search" data-testid="topbar-search" aria-label="Search, or ask Stats-Magic"
            style={{ flex: wide ? 1 : "0 0 auto", maxWidth: "420px", display: "flex", alignItems: "center", justifyContent: wide ? "flex-start" : "center", gap: "8px", padding: wide ? "7px 12px" : 0, minHeight: "44px", minWidth: "44px",
              borderRadius: D.pill, background: wide ? D.surf2 : "transparent", border: `1px solid ${wide ? D.border : "transparent"}`, cursor: "pointer", textAlign: "left", color: T.content.secondary }}>
            <span aria-hidden="true" style={{ display: "flex", fontSize: "16px", color: D.textMuted }}><Icon name="search"/></span>
            {wide && <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, flex: 1 }}>Search or ask Stats-Magic…</span>}
            {wide && <span aria-hidden="true" style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted, background: D.surf3, padding: "2px 6px", borderRadius: "4px", flexShrink: 0 }}>⌘K</span>}
          </button>
        )}

        <span aria-hidden="true" style={{ flex: 1, minWidth: 0 }}/>

        {/* 3. The bell, with the server's one count. */}
        <button type="button" onClick={() => onNav(bellTo)} className="pressBtn os-state" data-testid="topbar-alerts"
          aria-label={(unread > 0 ? `${bellWord}, ${unread} unread` : bellWord) + kept} aria-current={active === bellTo ? "page" : undefined}
          style={{ ...quiet(active === bellTo), position: "relative", fontSize: "18px" }}>
          <Icon name="bell"/>
          {kept && <span data-testid="topbar-alerts-locked" aria-hidden="true" style={{ position: "absolute", bottom: "4px", right: "4px", display: "inline-flex", fontSize: "12px", color: T.content.primary }}><Icon name="lock" size="12px"/></span>}
          {unread > 0 && <span key={bell.n} className={bell.on ? "os-board-flip" : undefined} onAnimationEnd={bell.done} data-testid="topbar-alerts-badge" aria-hidden="true" style={{ position: "absolute", top: "2px", right: 0, background: T.semantic.critical, color: T.surface.canvas, borderRadius: D.pill, padding: "0 4px", fontFamily: D.mono, fontSize: "12px", lineHeight: 1.25, fontWeight: 700, minWidth: "16px", textAlign: "center", fontVariantNumeric: "tabular-nums" }}>{unread}</span>}
        </button>
        <span role="status" className="sr-only" data-testid="topbar-alerts-said">{bell.n > 0 && unread > 0 ? `${unread} unread` : ""}</span>

        {/* Raise a concern, on a laptop: everybody's, in words on one line beside its icon. On a phone it is the Menu's
            first line. It carries no mark: whether any concern exists is said by nothing here (Q7; SAFEGUARDING_DSO §1
            principle 3). */}
        {wide && <button type="button" onClick={() => onNav("safeguarding")} className="pressBtn os-state os-concern" data-testid="nav-safeguarding" aria-label="Raise a concern"
          aria-current={active === "safeguarding" ? "page" : undefined}
          style={{ ...quiet(active === "safeguarding"), gap: "6px", padding: "0 10px", border: `1px solid ${active === "safeguarding" ? T.line.strong : T.line.normal}`, color: T.content.primary }}>
          <span aria-hidden="true" style={{ display: "flex", fontSize: "16px" }}><Icon name="hand-heart"/></span>
          <span className="os-concern-text" style={{ fontFamily: T.type.body, fontSize: "13px", fontWeight: 500, lineHeight: 1.15, whiteSpace: "nowrap" }}>Raise{" "}a{" "}concern</span>
        </button>}

        {/* 4. The Menu. The rail holds what is in it at 1366. */}
        {!wide && (
          <HeaderMenu name={name} role={role} demo={demo} active={active} open={menuOpen} setOpen={setMenuOpen} onNav={onNav} onShow={onShow}
            onSignOut={onSignOut} onRoleChange={onRoleChange}/>
        )}

        {/* The demonstration's role list, on a laptop. Never in a real session. */}
        {wide && demo && <DemoRoleMenu role={role} onRoleChange={onRoleChange}/>}
      </header>
    </>
  );
}

/** The demonstration's role list on a laptop, where the rail holds the name and the way out. */
function DemoRoleMenu({ role, onRoleChange }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const menu = useRef(/** @type {HTMLDivElement | null} */ (null));
  const close = useRef(() => setOpen(false)).current;
  useMenuKeys(open, close, btn, menu, true);
  const rc = ROLES[role];
  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <button type="button" ref={btn} onClick={() => setOpen(!open)} className="pressBtn" data-testid="topbar-role" aria-haspopup="menu" aria-expanded={open}
        aria-label={`Switch role (demo): ${rc?.label ?? "Role"}`}
        style={{ display: "flex", alignItems: "center", gap: "6px", padding: "5px 12px", minHeight: "44px", minWidth: "44px", borderRadius: D.pill, background: D.surf2, border: `1px solid ${D.border}`, cursor: "pointer" }}>
        <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary, whiteSpace: "nowrap" }}>Switch role</span>
        <span aria-hidden="true" style={{ fontSize: "12px", color: D.textMuted }}>▾</span>
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Switch role" style={sheetStyle()}>
          <div style={headStyle()}>Switch role (demo)</div>
          <RoleOptions role={role} onPick={(r) => { onRoleChange(r); setOpen(false); btn.current?.focus(); }}/>
        </div>
      )}
    </div>
  );
}

export { AppHeader };
