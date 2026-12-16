import { T, px } from "../design/tokens.js";
import { padSides } from "./sideNames.js";

/**
 * A live fixture, while the pad reads it (audit slice 2: an honest opening).
 *
 * The pad opened a fixture on the start screen — the Practice Match and the
 * demonstration's international setup, titled "Cricket Match Centre" — and
 * kept it there while it read the match from the server (the saved log, the
 * fold, the server's log, the holder, the sides and the toss). On a weak
 * signal that is several seconds of a screen that is not this match. This is
 * what the pad shows instead: the fixture by name, what it is doing, and the
 * way out. Nothing of practice or the demonstration.
 *
 * The words are a polite live region (role="status"), so a screen reader
 * hears that the match is opening, and hears it again if it could not.
 * When the reading throws (each read already falls back to "no answer", so
 * this is the pad failing, not the signal), it says so in plain words and
 * offers Try again and the way back.
 *
 * It records nothing and decides nothing: the engine's hydration does.
 */

/**
 * "Westville Boys' High 1XI v Kearsney 1XI", or null when the config names
 * no side. The full names where the fixture carries them (sideNames.js),
 * otherwise the sides as the pad holds them.
 * @param {any} cfg  the pad's config (App.jsx)
 * @returns {string | null}
 */
export function openingTitle(cfg) {
  const { home, away } = padSides(cfg);
  const h = home ?? cfg?.team1 ?? null, a = away ?? cfg?.team2 ?? null;
  return h && a ? `${h} v ${a}` : h ?? a ?? null;
}

/** The words, for the screen and for the tests. */
export function openingWords(cfg, failed = false) {
  const title = openingTitle(cfg);
  return failed
    ? { head: title ? `${title} did not open.` : "This match did not open.",
        body: "The pad could not read this match. Try again, or go back." }
    : { head: title ? `Opening ${title}.` : "Opening the match.",
        body: "Reading the match from the server…" };
}

const button = (primary) => ({
  minHeight: px(T.floor.target), minWidth: px(T.floor.target), padding: `0 ${T.space.lg}`, borderRadius: T.radius.md,
  cursor: "pointer", fontFamily: T.type.body, fontSize: "16px", fontWeight: 600,
  ...(primary
    ? { background: T.content.primary, color: T.surface.canvas, border: `1px solid ${T.content.primary}` }
    : { background: "transparent", color: T.content.primary, border: `1px solid ${T.line.strong}` }),
});

/**
 * @param {{ cfg: any, failed?: boolean, onRetry?: (() => void) | null, onExit?: (() => void) | null, backTo?: string | null }} p
 */
export function PadOpening({ cfg, failed = false, onRetry = null, onExit = null, backTo = null }) {
  const w = openingWords(cfg, failed);
  // The way out in words, its accessible name starting with them (as ExitKey does).
  const outWords = backTo ? `Back to ${backTo}` : "Back";
  const outName = `${outWords}: leave the scorer`;
  return (
    <div data-testid="pad-opening" data-state={failed ? "failed" : "opening"}
      style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
        padding: `${T.space.xl} ${T.space.lg}`, boxSizing: "border-box", background: T.surface.canvas }}>
      <div style={{ maxWidth: "28rem", width: "100%", display: "grid", gap: T.space.md }}>
        <div role="status" data-testid="pad-opening-words" style={{ display: "grid", gap: T.space.xs }}>
          <h1 style={{ ...T.role.title.md, margin: 0, color: T.content.primary, overflowWrap: "anywhere" }}>{w.head}</h1>
          <p style={{ ...T.role.body, margin: 0, color: T.content.secondary }}>{w.body}</p>
        </div>
        {failed && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
            {onRetry && <button type="button" className="pressBtn os-state" data-testid="pad-opening-retry" onClick={onRetry}
              style={button(true)}>Try again</button>}
            {onExit && <button type="button" className="pressBtn os-state" data-testid="pad-opening-exit" onClick={onExit}
              aria-label={outName} style={button(false)}>{outWords}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
