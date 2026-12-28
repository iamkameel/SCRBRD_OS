import { T } from "../../design/tokens.js";
import { LinkButton, signUpHref } from "./shared.jsx";

/**
 * The page's header: the logo, the over, a quiet Log in and a filled Sign up.
 * Sticky, so the way to sign up is on every screen of the page.
 *
 * Props
 *   appHref  where Log in goes; the signed-in app. Default "/app" (§6.2).
 *            Sign up goes to the same page, headed for a new person
 *            (?door=signup).
 *   logo     the logo image's URL, imported by the entry (src/home/main.jsx)
 *            so this file stays loadable by the test runner. Absent: the
 *            wordmark in text.
 *   live     how many listed fixtures are live now. Above 0, a "live" link
 *            to the strip (#matches) sits beside them, on every screen of
 *            the page, so a parent on a Saturday is one tap from the score.
 *   over     draw the over: six balls that light one by one as the page is
 *            read (a CSS scroll timeline, home/fx.js). Decorative.
 */
export function Header({ appHref = "/app", logo, live = 0, over = false }) {
  return (
    <header className={live > 0 ? "has-live" : undefined} style={{
      display: "flex", alignItems: "center", gap: T.space.md, padding: `${T.space.md} ${T.space.lg}`,
      borderBottom: `1px solid ${T.line.subtle}`, position: "sticky", top: 0, background: T.glass.film,
      backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", zIndex: 10,
    }}>
      {logo
        ? <img src={logo} alt="SCRBRD" className="h-logo" style={{ height: "26px", objectFit: "contain", filter: "brightness(1.15)" }} />
        : <span style={{ fontFamily: T.type.head, fontSize: "18px", fontWeight: 800, color: T.content.primary }}>SCRBRD</span>}
      {over && (
        <span aria-hidden="true" className="ov">
          {[0, 1, 2, 3, 4, 5].map((i) => <b key={i} style={{ "--i": i }} />)}
        </span>
      )}
      <div className="h-ways" style={{ marginLeft: "auto", display: "flex", gap: T.space.sm, alignItems: "center", flexShrink: 0 }}>
        {live > 0 && (
          <a href="#matches" data-testid="home-header-live" className="pressBtn" aria-label={`${live} live`}
            style={{ minHeight: "44px", minWidth: "44px", padding: "0 14px", display: "inline-flex", alignItems: "center", gap: "8px", borderRadius: T.radius.pill,
              textDecoration: "none", fontFamily: T.type.mono, fontSize: "13px", color: T.content.primary, border: `1px solid ${T.line.strong}`, boxSizing: "border-box" }}>
            <span aria-hidden="true" className="live-dot" /><span>{live}<span className="h-word"> live</span></span>
          </a>
        )}
        <LinkButton href={appHref} testId="home-login">Log in</LinkButton>
        <LinkButton href={signUpHref(appHref)} testId="home-signup" solid>Sign up</LinkButton>
      </div>
      {over && <i aria-hidden="true" className="xp" />}
    </header>
  );
}
