/**
 * /app/demo: the scorer's pad, already under way, for anyone (Kameel, 23 Dec
 * 2026: "the short demo setup should always be available to use at a fingertip
 * reach"). He hands his phone to a teacher, who taps the next ball.
 *
 * One address and one screen, on purpose: the signed-out demonstration has a
 * coach's and a scorecard's page too, but they name real schools, and a school
 * being shown the pad must not take them for its users.
 *
 * NOTHING IS KEPT OR SENT. openDemo() switches this page's store to memory
 * (lib/persist.js keepNothing) before anything is drawn, the match has no id
 * (engine.jsx `demo`), and analytics are not started (main.jsx). Only the home
 * side's name stays on the phone (home.js). Every way out is a page load, so
 * the app proper always opens on its own store, where it was left.
 */
import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import SCRBRD from "../scorer/index.jsx";
import { keepNothing } from "../lib/persist.js";
import { GLOBAL_CSS, T } from "../design/tokens.js";
import { useTheme } from "../design/theme.js";
import { demoMatch } from "./match.js";
import { DEFAULT_HOME, homeFor } from "./home.js";
import { keepForNoSignal } from "./keep.js";

/** @param {string} name @param {string} content */
function meta(name, content) {
  const m = document.head.querySelector(`meta[name="${name}"]`) ?? document.head.appendChild(document.createElement("meta"));
  m.setAttribute("name", name);
  m.setAttribute("content", content);
}

/**
 * Draw the demo.
 * @param {import("react-dom/client").Root} root
 */
export function openDemo(root) {
  keepNothing();
  // The home screen's label, on Safari and Chrome; not for a search engine; and
  // the address, which may carry a school's name, goes with no request or link.
  document.title = "SCRBRD demo";
  meta("apple-mobile-web-app-title", "SCRBRD demo");
  meta("application-name", "SCRBRD demo");
  // The app's manifest opens an icon at /app; without it, an icon made here opens this address.
  document.querySelector('link[rel="manifest"]')?.remove();
  meta("robots", "noindex, nofollow");
  meta("referrer", "no-referrer");
  /** @type {Storage | null} */
  let store = null;
  try { store = window.localStorage; } catch { /* blocked: the name is for this visit */ }
  const home = homeFor(window.location.search, store);
  // The address says the name in play, so an icon made from it opens on it: on
  // an iPhone the icon's storage is not Safari's.
  window.history.replaceState(null, "", home === DEFAULT_HOME ? "/app/demo" : `/app/demo?home=${encodeURIComponent(home)}`);
  root.render(<StrictMode><Demo home={home}/></StrictMode>);
  keepForNoSignal();
}

/** Put away this long, the demo starts again for whoever opens it next. */
const AWAY_MS = 60_000;

/** @param {{home: string}} props */
function Demo({ home }) {
  useTheme();
  const [run, setRun] = useState(0);
  const [left, setLeft] = useState(false);
  // A new match for each run; the pad is keyed on it, so nothing of the last one survives.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const resume = useMemo(() => demoMatch(home), [home, run]);
  // The pad's way out, in words: there is no page he came from.
  const backTo = "Done";
  const again = () => { setRun((n) => n + 1); setLeft(false); window.scrollTo(0, 0); };
  useEffect(() => {
    // A page the browser kept whole is an opening too: the back button onto it, and the icon tapped again after the
    // phone has been put away. A glance at another app is not.
    const shown = (/** @type {PageTransitionEvent} */ e) => { if (e.persisted) again(); };
    let away = 0;
    const seen = () => {
      if (document.visibilityState === "hidden") away = Date.now();
      else if (away && Date.now() - away > AWAY_MS) again();
    };
    window.addEventListener("pageshow", shown);
    document.addEventListener("visibilitychange", seen);
    return () => { window.removeEventListener("pageshow", shown); document.removeEventListener("visibilitychange", seen); };
  }, []);
  return (
    <>
      <style>{GLOBAL_CSS}</style>
      {left ? <ScorersSide onAgain={again}/> : (
        <div className="scorer-shell">
          <SCRBRD key={run} resume={resume} onStartAgain={again} backTo={backTo} onExit={() => { setLeft(true); window.scrollTo(0, 0); }}/>
        </div>
      )}
    </>
  );
}

/** After the pad: who else a real match reaches. @param {{onAgain: () => void}} props */
function ScorersSide({ onAgain }) {
  const head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  return (
    <main data-testid="demo-left" style={{ minHeight: "100vh", boxSizing: "border-box", background: T.surface.canvas, display: "flex", justifyContent: "center",
      padding: `clamp(32px, 10vh, 96px) ${T.space.lg} ${T.space.xl}` }}>
      <div style={{ width: "100%", maxWidth: "420px" }}>
        <h1 ref={head} tabIndex={-1} style={{ ...T.role.title, fontSize: "28px", lineHeight: 1.2, color: T.content.primary, margin: `0 0 ${T.space.sm}`, outline: "none" }}>{"That's the scorer's side"}</h1>
        <p style={{ ...T.role.body, color: T.content.secondary, margin: `0 0 ${T.space.xl}` }}>In a real match, the coach and the parents follow every ball as it is scored.</p>
        <button type="button" onClick={onAgain} className="pressBtn" data-testid="demo-again"
          style={{ width: "100%", minHeight: "64px", padding: `0 ${T.space.lg}`, borderRadius: T.radius.lg, cursor: "pointer",
            background: T.surface.raised, border: `1px solid ${T.line.normal}`, color: T.content.primary, fontFamily: T.type.body, fontSize: "18px", fontWeight: 600 }}>
          Score it again
        </button>
      </div>
    </main>
  );
}
