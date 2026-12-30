import { useEffect, useRef, useState } from "react";
import { T, px } from "../design/tokens.js";
import { padSides } from "./sideNames.js";
import { opensWords } from "../lib/padOpens.js";
import { clockNow } from "../lib/serverClock.js";
import { PadWaiting } from "./padWaiting.jsx";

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
export function openingWords(cfg, failed = false, opens = null) {
  const title = openingTitle(cfg);
  if (opens) return { head: title ?? "This match", body: `${opens}. The pad opens 30 minutes before the match, and this page opens it by itself.` };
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
    ? { background: T.light.action, color: T.light.actionInk, border: `1px solid ${T.light.actionEdge}` }
    : { background: "transparent", color: T.content.primary, border: `1px solid ${T.line.strong}` }),
});

/**
 * `opensAt`: the pad is not open yet (ms); `onOpen` is called when it is, and each minute after if it still is not.
 * While it is shut the screen is PadWaiting's; `wait` is what the pad had read of the fixture (both sides, the ground),
 * and `onPractice` leaves for a practice match.
 * @param {{ cfg: any, failed?: boolean, opensAt?: number | null, onOpen?: (() => void) | null, onRetry?: (() => void) | null,
 *   onExit?: (() => void) | null, backTo?: string | null, wait?: {sides?: any, venue?: string | null} | null, onPractice?: (() => void) | null }} p
 */
export function PadOpening({ cfg, failed = false, opensAt = null, onOpen = null, onRetry = null, onExit = null, backTo = null, wait = null, onPractice = null }) {
  const w = openingWords(cfg, failed, opensAt ? opensWords(opensAt, clockNow()) : null);
  const [, tick] = useState(0);   // the minutes left, said again as they pass
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    if (!opensAt) return undefined;
    let t = /** @type {any} */ (null);
    const look = () => {
      clearTimeout(t);
      const left = opensAt - clockNow();
      if (left <= 0) open.current?.();
      tick((n) => n + 1);
      t = setTimeout(look, left > 0 ? Math.min(60e3, left + 250) : 60e3);
    };
    t = setTimeout(look, Math.max(250, Math.min(60e3, opensAt - clockNow() + 250)));
    document.addEventListener("visibilitychange", look);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", look); };
  }, [opensAt]);
  // The way out in words, its accessible name starting with them (as ExitKey does).
  const outWords = backTo ? `Back to ${backTo}` : "Back";
  const outName = `${outWords}: leave the scorer`;
  // A live region is announced when what is in it changes, not when it
  // arrives with its words already in it: so it is drawn empty, and filled
  // on the next tick.
  const [said, setSaid] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSaid(true), 0);
    return () => clearTimeout(t);
  }, []);
  // Focus follows the screen: to Try again when the match did not open, and,
  // once Try again is tapped (and gone), to the words saying it is opening
  // again, never left on a key that is no longer there.
  const statusRef = useRef(null), retryRef = useRef(null), retried = useRef(false);
  useEffect(() => {
    const to = failed ? retryRef.current : retried.current ? statusRef.current : null;
    retried.current = false;
    try { to?.focus({ preventScroll: true }); } catch { /* focus is a courtesy */ }
  }, [failed]);
  const retry = () => { retried.current = true; onRetry?.(); };
  if (opensAt) {
    const { home, away } = padSides(cfg);
    const homeName = home ?? cfg?.team1 ?? "home", awayName = away ?? cfg?.team2 ?? "visitors";
    return (
      <div data-testid="pad-opening" data-state="shut"
        style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
          padding: `64px ${T.space.lg} ${T.space.xl}`, boxSizing: "border-box", background: T.surface.canvas }}>
        <PadWaiting opensAt={opensAt} homeName={homeName} awayName={awayName} venue={wait?.venue} sides={wait?.sides} onPractice={onPractice}
          words={<div ref={statusRef} tabIndex={-1} role="status" data-testid="pad-opening-words" style={{ minHeight: "2.6em", width: "100%", outline: "none" }}>
            {said && <>
              <h1 style={{ ...T.role.title.md, margin: 0, color: T.content.primary, overflowWrap: "anywhere", textWrap: "balance" }}>{w.head}</h1>
              <p className="sr-only" style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap", margin: 0 }}>{w.body}</p>
            </>}
          </div>}/>
      </div>
    );
  }
  return (
    <div data-testid="pad-opening" data-state={failed ? "failed" : "opening"}
      style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
        padding: `${T.space.xl} ${T.space.lg}`, boxSizing: "border-box", background: T.surface.canvas }}>
      <div style={{ maxWidth: "28rem", width: "100%", display: "grid", gap: T.space.md }}>
        <div ref={statusRef} tabIndex={-1} role="status" data-testid="pad-opening-words"
          style={{ display: "grid", gap: T.space.xs, minHeight: "3.5em", outline: "none" }}>
          {said && <>
            <h1 style={{ ...T.role.title.md, margin: 0, color: T.content.primary, overflowWrap: "anywhere" }}>{w.head}</h1>
            <p style={{ ...T.role.body, margin: 0, color: T.content.secondary }}>{w.body}</p>
          </>}
        </div>
        {failed && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
            {onRetry && <button type="button" className="pressBtn os-state" data-testid="pad-opening-retry" ref={retryRef} onClick={retry}
              style={button(true)}>Try again</button>}
            {onExit && <button type="button" className="pressBtn os-state" data-testid="pad-opening-exit" onClick={onExit}
              aria-label={outName} style={button(false)}>{outWords}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
