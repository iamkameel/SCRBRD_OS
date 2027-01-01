import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { D, T } from "../design/tokens.js";
import { LoginPage } from "../auth/LoginPage.jsx";
import { api } from "../lib/api.js";
import { askAgain, onStanding, signalNow } from "../lib/standing.js";
import { saClock } from "../lib/saTime.js";
import { useBackCloses } from "../lib/steps.js";

/**
 * The sign-in over a page whose time ran out. The page stays under it with
 * what was typed, and can be neither read nor reached: everything else in the
 * document is hidden and inert, sheets and toasts drawn outside the shell
 * included. Static, not fetched on use: a phone with no signal must be covered
 * too. App decides who carries on (handleLogin). `held`: a scorer's way back to his match with no signal.
 * @param {{ onLogin: (role: string, name: string, profile?: any) => void, held?: any }} p
 */
export function SignInCover({ onLogin, held = null }) {
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  // The phone's Back takes nobody from under it.
  useBackCloses(true, null);
  useEffect(() => {
    const from = /** @type {HTMLElement | null} */ (document.activeElement);
    /** @type {Map<HTMLElement, { inert: boolean, visibility: string }>} */
    const was = new Map();
    const hide = () => {
      for (const el of /** @type {HTMLElement[]} */ ([...document.body.children])) {
        if (el === box.current || was.has(el) || el.tagName === "SCRIPT") continue;
        was.set(el, { inert: el.inert, visibility: el.style.visibility });
        el.inert = true; el.style.visibility = "hidden";
      }
    };
    hide();
    // A sheet that opens under the cover is under it too.
    const late = new MutationObserver(hide);
    late.observe(document.body, { childList: true });
    box.current?.focus();
    return () => {
      late.disconnect();
      for (const [el, w] of was) { el.inert = w.inert; el.style.visibility = w.visibility; }
      if (from?.isConnected && from !== document.body) from.focus();
      else document.getElementById("os-content")?.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="login-title" aria-describedby="login-subtitle" data-testid="signin-cover"
      style={{ position: "fixed", inset: 0, zIndex: 2147483000, background: D.bg, overflowY: "auto", outline: "none" }}>
      <LoginPage onLogin={onLogin} pageKept held={held}/>
    </div>, document.body);
}

/** The words for a page whose reads ran out of time while the server was there. */
const SLOW = "This page is taking longer than usual.";

/**
 * No signal is not a sign-out: said once, held at the top of every screen, for as
 * long as requests get no answer. A save that got none is said so by name. A read
 * that ran out of time with the server there is not no signal: the page is slow.
 */
export function SignalLine() {
  const s = useSyncExternalStore((fn) => onStanding((news) => { if (news === "signal") fn(); }), signalNow, signalNow);
  return (
    <div role="status" data-testid="signal-line" style={s.lost || s.slow ? { position: "sticky", top: 0, zIndex: 250, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "4px 12px", padding: "6px 16px",
      background: T.surface.overlay, borderBottom: `1px solid ${T.line.strong}`, fontFamily: D.body, fontSize: "13px", lineHeight: 1.45, color: D.textPrimary } : undefined}>
      {(s.lost || s.slow > 0) && <>
        <span>{!s.lost ? SLOW : s.unsaved ? "Not saved: no signal. What you typed is still here." : `No signal. You are still signed in.${s.at ? ` Showing what we had at ${saClock(s.at)}.` : ""}`}</span>
        <button type="button" className="pressBtn" data-testid="signal-again" onClick={() => { if (s.lost) api("/api/session").catch(() => {}); else askAgain(); }}
          style={{ minHeight: "44px", padding: "0 14px", borderRadius: D.pill, border: `1px solid ${T.line.strong}`, background: "transparent", color: D.textPrimary, fontFamily: D.head, fontSize: "13px", fontWeight: 700, cursor: "pointer" }}>Try again</button>
      </>}
    </div>
  );
}
