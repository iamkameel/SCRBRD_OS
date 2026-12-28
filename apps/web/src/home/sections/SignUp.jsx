import { useEffect, useRef, useState } from "react";
import { T } from "../../design/tokens.js";
import { LinkButton, Section, homeBody, signUpHref } from "./shared.jsx";

/**
 * The page's last word and its phone bar (Kameel, 28 Dec 2026: "we need to
 * encourage sign ups"). Both lead to the one sign-in page, headed for a new
 * person. They speak to parents, coaches, scorers and schools; a pupil comes
 * in through his school.
 */

/** The closing invitation, after everything the page has said. */
export function Closing({ appHref = "/app" }) {
  return (
    <Section id="home-closing" cam="schools" kicker="For parents, coaches, scorers and schools" label="Be part of the season"
      style={{ textAlign: "center", padding: `${T.space.huge} ${T.space.lg}` }}>
      <p style={{ ...homeBody(), fontSize: "17px", color: T.content.secondary, lineHeight: 1.6, maxWidth: "540px", margin: `0 auto ${T.space.xl}` }}>
        Sign up with Google, then say who you are. A school sees you only once you ask to join it, and the school decides.
      </p>
      <LinkButton href={signUpHref(appHref)} testId="home-closing-signup" solid signup>Sign up</LinkButton>
    </Section>
  );
}

/**
 * When the bar shows: the hero's Sign up has gone above the screen, and no
 * other Sign up of the page's own, nor the footer, is on it. So it never sits
 * on the privacy link, the analytics line or the end of the page.
 * @param {{ heroGone: boolean, inView: number }} p
 */
export const barShows = ({ heroGone, inView }) => heroGone && inView === 0;

/**
 * A "Sign up" at the foot of a phone (fx.js draws it under 768px only). Hidden
 * it is out of the tab order and unread (visibility), and it slides only where
 * motion is welcome.
 */
export function SignUpBar({ appHref = "/app" }) {
  const [on, setOn] = useState(false);
  const seen = useRef(/** @type {Map<Element, boolean>} */ (new Map()));
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return undefined;
    const hero = document.querySelector('[data-testid="home-cta-signup"]');
    if (!hero) return undefined;
    seen.current = new Map();
    let heroGone = false;
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        seen.current.set(e.target, e.isIntersecting);
        if (e.target === hero) heroGone = !e.isIntersecting && e.boundingClientRect.bottom <= 0;
      }
      setOn(barShows({ heroGone, inView: [...seen.current.values()].filter(Boolean).length }));
    });
    document.querySelectorAll("[data-signup], footer").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return (
    <div className="su-bar" data-on={on || undefined} data-testid="home-signup-bar">
      <LinkButton href={signUpHref(appHref)} testId="home-bar-signup" solid>Sign up</LinkButton>
    </div>
  );
}
