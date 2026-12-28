import { useEffect, useRef } from "react";
import { LinkButton, signUpHref } from "./shared.jsx";

/**
 * The hero, which is the film of one delivery (SCRBRD-142 §5.2, §6.1; the
 * centrepiece Kameel asked for on 2026-10-03). The first screen is the call to
 * action over the opening shot; scrolling on plays the delivery in five shots
 * on a pinned stage, each with a caption that is a claim §5.1 allows; the last
 * shot cuts to the scoreboard, and the page's real content follows.
 *
 * Props
 *   appHref   the app, where every door but "Watch a match" goes. Each carries
 *             ?door=, so the sign-in page is headed for a new person and an
 *             account with no school lands on the part it asked for
 *             (App.jsx DOORS). Default "/app".
 *   hasStrip  true when the live strip is on this page. Then "Watch a match"
 *             links to it (#matches) and the line under it says to look there.
 *             False (the default, and what a 404 from the strip leaves): no
 *             such door, and the line says to ask the school.
 *   skipTo    where "Skip the film" goes: the first thing after the film.
 *   photo     { src, alt } — THE PHOTO SLOT. A picture for the first screen,
 *             behind the words, when there is one (none is in the repo yet).
 *             It scrolls away with the first screen and the film carries on
 *             under it. A photograph of children needs the school's say and a
 *             parent's, as PUBLIC_DATA.md §3 has it, before it is put here.
 *
 * "Sign up" is the first and brightest of the doors (Kameel, 28 Dec 2026: the
 * page must invite people to sign up); the others (EXPERIENCE_PASS §2.3) say
 * what each kind of person gets. "Log in" stays in the header for people who
 * have an account. The page speaks to parents, coaches and schools, never to
 * a child. The page collects nothing.
 *
 * The drawing is film/draw.js and the clock film/engine.js. Everything the
 * film shows is decorative (aria-hidden): the words are in the captions, which
 * are real text in page order. The figures are silhouettes, nobody in
 * particular, and the scoreboard is a team's sample, labelled SAMPLE on its
 * face and in its caption. With reduced motion the stage is not drawn and the
 * five shots are a storyboard of stills, each with its caption (home/fx.js).
 */
export const SHOT_COPY = [
  { tag: "Side-on · the run-up", title: "Every ball, scored on a phone",
    say: "The scorer taps each ball on the pad as it is bowled, and can hand the match to another scorer mid-innings." },
  { tag: "Over the shoulder · the delivery", title: "No signal? Keep scoring",
    say: "The pad keeps working with no signal at the ground and sends the balls when the network returns." },
  { tag: "Overhead · the bounce", title: "Followed ball by ball",
    say: "Families follow a match on its live page, by link, with commentary written from the scorer's events." },
  { tag: "The shot · six", title: "On the ground's screen too",
    say: "Put the score on a screen in the pavilion. It shows what the public page shows, and no more." },
  { tag: "The scoreboard", title: "A name only with a parent's yes",
    say: "Until a parent agrees, a public page says \"Batter\" or \"Bowler\". The board in this film is a sample, not a real match." },
];

const INK = "#f4f6f3", SOFT = "#c9d1db", QUIET = "#a3adbb", LIME = "#b9f227";

/** One door of the hero: what it is, and in one line what it gives. Over the film, so its own night colours. */
function Door({ href, testId, title, line, solid = false }) {
  // The solid door is Sign up: the phone's bar steps aside while it is in view.
  return (
    <a href={href} data-testid={testId} data-signup={solid || undefined} className={solid ? "pressBtn door-lead" : "pressBtn"}
      style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: "2px", minHeight: "44px", padding: "10px 16px",
        borderRadius: "14px", boxSizing: "border-box", textDecoration: "none",
        background: solid ? LIME : "rgba(5,8,13,0.62)", border: solid ? "none" : "1px solid rgba(255,255,255,0.32)" }}>
      <span style={{ fontFamily: "'Syne',sans-serif", fontSize: solid ? "19px" : "15px", fontWeight: 700, color: solid ? "#0b0f0a" : INK }}>{title}</span>
      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: "13px", lineHeight: 1.4, color: solid ? "#1d2618" : SOFT }}>{line}</span>
    </a>
  );
}

/** Each shot's camera in the 3D arena (arena/rig.js SHOTS; FILM is this order, home-arena.test.mjs holds the two together). */
export const SHOT_CAMS = ["runup", "delivery", "bounce", "six", "board"];

/**
 * `mode` is main.jsx's choice of picture (arena/capable.js): "film" plays the
 * 2D film here, "stills" draws its storyboard, "3d" leaves this stage empty
 * because the arena behind the page is drawing, and "wait" (before the first
 * paint is done) draws nothing yet.
 */
export function Hero({ appHref = "/app", hasStrip = false, skipTo = "#home-after-film", photo = null, mode = "film" }) {
  const section = useRef(null), stage = useRef(null), canvas = useRef(null), heroStill = useRef(null);
  const stills = useRef(/** @type {(HTMLCanvasElement | null)[]} */ ([]));

  useEffect(() => {
    if (mode !== "film" && mode !== "stills") return undefined;
    let stop = () => {}, live = true;
    // Loaded after first paint, so the words and the call to action never wait on the drawing.
    import("../film/engine.js").then((film) => {
      if (!live) return;
      stop = mode === "stills"
        ? film.drawStills([{ canvas: heroStill.current, shot: 0, p: 0.02 }, ...stills.current.map((c, i) => ({ canvas: c, shot: i }))])
        : film.mountFilm({ section: section.current, stage: stage.current, canvas: canvas.current });
    }).catch(() => { /* no drawing: the night backdrop (home/fx.js) and every word stay */ });
    return () => { live = false; stop(); };
  }, [mode]);

  return (
    <section id="home-film" ref={section} className="film" aria-labelledby="home-hero-h">
      <div ref={stage} className="film-stage" aria-hidden="true">
        <canvas ref={canvas} className="film-canvas" />
      </div>

      <div className="film-block film-hero" data-cam="hero">
        {photo?.src && <img className="film-photo" src={photo.src} alt={photo.alt ?? ""} />}
        <canvas ref={heroStill} className="film-still" aria-hidden="true" />
        <div className="film-in">
          <p className="hero-pill" style={{ display: "inline-flex", alignItems: "center", gap: "8px", margin: "0 0 20px", padding: "7px 14px", borderRadius: "9999px",
            background: "rgba(5,8,13,0.6)", border: "1px solid rgba(255,255,255,0.18)", fontFamily: "'Syne',sans-serif", fontSize: "12px",
            fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: SOFT }}>
            <span aria-hidden="true" style={{ width: "7px", height: "7px", borderRadius: "50%", background: LIME, boxShadow: `0 0 10px ${LIME}` }} />
            KZN school cricket pilot
          </p>
          <h1 id="home-hero-h" style={{ fontFamily: "'Syne',sans-serif", margin: 0, fontSize: "clamp(32px,6.4vw,64px)", fontWeight: 700,
            color: INK, lineHeight: 1.04, letterSpacing: "-0.02em", maxWidth: "10.5em", textShadow: "0 2px 30px rgba(0,0,0,0.5)" }}>
            <span className="h1-a" style={{ display: "block" }}>School cricket, scored live</span>
            <span className="h1-b" style={{ display: "block", color: LIME }}>and kept safe.</span>
          </h1>
          <p className="hero-lede" style={{ fontFamily: "'DM Sans',sans-serif", margin: "18px 0 24px", fontSize: "17px", color: SOFT, lineHeight: 1.6, maxWidth: "540px" }}>
            SCRBRD runs a school's cricket from the pavilion to the parent's phone. Scorers score offline, families follow live, and a child's name stays private unless a parent agrees.
          </p>
          {/* Sign up leads. Then three doors in place of one "Log in" (EXPERIENCE_PASS §2.3), each
              saying what it gives; "Log in" stays in the header. Watch a match
              is drawn only when the strip is on the page, as its link is. */}
          <nav aria-label="Ways in" className="hero-doors" data-testid="home-doors"
            style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,200px),1fr))", gap: "10px", maxWidth: "680px" }}>
            <Door href={signUpHref(appHref)} testId="home-cta-signup" title="Sign up" line="With Google, in about a minute. No password to remember." solid/>
            {hasStrip && <Door href="#matches" testId="home-cta-watch" title="Watch a match" line="Today's listed scores. No account needed."/>}
            <Door href={signUpHref(appHref, "score")} testId="home-cta-score" title="Score a match" line="Sign up, then score on this phone."/>
            <Door href={signUpHref(appHref, "parent")} testId="home-cta-child" title="My child plays" line="Sign up, then ask your child's school." />
          </nav>
          <div className="hero-ctas" style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center", marginTop: "12px" }}>
            <LinkButton href={skipTo} testId="home-skip-film" tone="night">Skip the film</LinkButton>
          </div>
          <p data-testid="home-cta-note" style={{ fontFamily: "'DM Sans',sans-serif", fontSize: "14px", color: QUIET, lineHeight: 1.55, margin: "16px 0 0", maxWidth: "440px" }}>
            Sign in with Google, or with a code from your school office.{" "}
            {hasStrip ? "On match day, ask your school for the live link, or look here." : "On match day, ask your school for the live link."}
          </p>
        </div>
        <p className="film-cue" aria-hidden="true"><i />Scroll to bowl</p>
      </div>

      <ol className="film-shots" aria-label="One delivery, in five shots">
        {SHOT_COPY.map((c, i) => (
          <li key={c.tag} className="film-block film-shot" data-shot={i + 1}>
            <canvas ref={(el) => { stills.current[i] = el; }} className="film-still" aria-hidden="true" />
            <div className="film-cap" data-cam={SHOT_CAMS[i]}>
              <p className="film-tag"><span className="film-n">{`0${i + 1}`}</span>{` · ${c.tag}`}</p>
              <h2>{c.title}</h2>
              <p className="film-say">{c.say}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
