import { useState } from "react";
import { battingFirst } from "@scrbrd/scoring";
import { D, T } from "../design/tokens.js";
import { Btn, Lbl, Sheet } from "./ui.jsx";
import { SETUP_STEPS, TOSS_UNANSWERED, stepLine, tossReadBack } from "../lib/matchSetup.js";
import { ScorersLine } from "../ui/scorersLine.jsx";

/**
 * THE TOSS: who won it, and what they chose. One question, asked the same
 * way and in the same words wherever a match starts (redesign slice 21): the
 * setup's third step for the demonstration and a Practice or Pilot Match
 * (scorer/matchSetup.jsx), and this sheet over the pad for a school fixture.
 *
 * Nothing is preselected (Q12): the answer decides which side
 * `innings_start` names as batting,
 * so the innings does not open until both halves are chosen. Who bats
 * follows from the answer by the rule the server uses (battingFirst,
 * bats_first() in SQL) and is read back on the button before it is pressed:
 * "Northfield bat first".
 *
 * `home` / `away` are the two sides (a fixture's team1 / team2; a set-up's
 * first and second side). The test ids are the toss sheet's, everywhere.
 */
export function TossChoice({ home, away, wonBy, decision, onWonBy, onDecision }) {
  const name = (side) => (side === "home" ? home : away) || (side === "home" ? "Home" : "Away");
  const choice = (on, color) => ({
    minHeight: "48px", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center",
    padding: "12px", borderRadius: D.md, cursor: "pointer", overflowWrap: "anywhere",
    fontFamily: T.type.body, fontSize: "16px", fontWeight: 600,
    border: `1px solid ${on ? color + "66" : T.line.normal}`,
    background: on ? `${color}14` : T.surface.interactive,
    color: on ? color : T.content.secondary, transition: "background-color .2s, border-color .2s, color .2s, transform 150ms ease-out",
  });
  return (
    <>
      <div>
        <Lbl sx={{ marginBottom: "8px" }}>Toss won by</Lbl>
        <div role="radiogroup" aria-label="Toss won by" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
          {["home", "away"].map((side) => (
            <button key={side} type="button" role="radio" aria-checked={wonBy === side}
              data-testid={`toss-won-${side}`} className="pressBtn"
              onClick={() => onWonBy(side)} style={choice(wonBy === side, D.emerald)}>
              {name(side)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <Lbl sx={{ marginBottom: "8px" }}>{wonBy ? `${name(wonBy)} elected to…` : "Elected to…"}</Lbl>
        <div role="radiogroup" aria-label="Elected to" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
          {[["bat", "Bat"], ["bowl", "Bowl"]].map(([d, label]) => (
            <button key={d} type="button" role="radio" aria-checked={decision === d}
              data-testid={`toss-decision-${d}`} className="pressBtn"
              onClick={() => onDecision(d)} style={choice(decision === d, D.emerald)}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** The toss's one button: disabled until both halves are chosen, then the answer read back. */
export function TossConfirm({ home, away, wonBy, decision, onConfirm }) {
  const batsFirst = battingFirst({ wonBy, decision });
  const name = (side) => (side === "home" ? home : away) || (side === "home" ? "Home" : "Away");
  const words = batsFirst ? tossReadBack(name(batsFirst)) : TOSS_UNANSWERED;
  // The coin lands once: the sentence turns over when both choices are first made, never where they
  // were already made. The button is enabled and takes the tap the whole time.
  const [coin, setCoin] = useState(() => ({ complete: !!batsFirst, turned: false, on: false }));
  if (!coin.complete && batsFirst) setCoin({ complete: true, turned: true, on: true });
  return (
    <>
    <Btn variant="primary" size="lg" full disabled={!batsFirst} data-testid="toss-confirm"
      onClick={() => batsFirst && onConfirm({ wonBy, decision, batsFirst })}
      // A side's full name can run past one line at 390: the read-back wraps, never clips.
      sx={{ borderRadius: D.md, whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.3 }}>
      <span className={coin.on ? "os-board-flip" : undefined} onAnimationEnd={() => setCoin((c) => ({ ...c, on: false }))}
        style={{ display: "inline-block", maxWidth: "100%" }}>{words}</span>
    </Btn>
    <span role="status" className="sr-only">{coin.turned && batsFirst ? words : ""}</span>
    </>
  );
}

/**
 * A step the flow already knows, shown as a line to read, not asked: a
 * fixture's match and its sides. `n` is the step (0-based).
 */
export function KnownStep({ n, children, testid }) {
  return (
    <div data-testid={testid} style={{ display: "grid", gap: "2px", padding: "10px 12px", borderRadius: D.md,
      border: `1px solid ${T.line.normal}`, background: T.surface.interactive }}>
      <span style={{ fontFamily: T.type.body, fontSize: "12px", fontWeight: 600, color: T.content.secondary }}>
        {`${n + 1} · ${SETUP_STEPS[n]}`}
      </span>
      <span style={{ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.4, color: T.content.primary, overflowWrap: "anywhere" }}>{children}</span>
    </div>
  );
}

/**
 * Who won the toss, asked over the pad before a school fixture's first
 * innings opens. SCRBRD-067.
 *
 * Shown only on a live fixture the server has no toss for (or could not be
 * asked about). Closing the sheet opens nothing: the pad then says the
 * batting side is not set, and its fix brings this back.
 *
 * A fixture's first two steps are known (slice 21): `known` gives them as
 * lines to read, the match and the sides, so the scorer is asked two steps
 * only, this one and the openers.
 */
export function TossSheet({ home, away, known = null, onConfirm, onClose, scorers = null, early = false, answered = null }) {
  const [wonBy, setWonBy] = useState(answered?.wonBy ?? null);      // "home" | "away"
  const [decision, setDecision] = useState(answered?.decision ?? null); // "bat" | "bowl"
  // A match that is not today: the scorer says once that he means to score it before the toss is asked. Not again
  // where this pad already has his answer.
  const [sure, setSure] = useState(false);
  const ask = !early || sure || !!answered;

  return (
    <Sheet title="The toss" accent={D.emerald} onClose={onClose}>
      <div data-testid="toss-sheet" style={{ display: "flex", flexDirection: "column", gap: "16px", paddingBottom: "8px" }}>
        {/* SCORER_MISSING §3, place 1: the "Scorers" line, one line above the toss, not a step to tick. */}
        {scorers && <ScorersLine words={scorers} testid="toss-scorers"/>}
        {known && (
          <div data-testid="setup-known" style={{ display: "grid", gap: "8px" }}>
            <div data-testid="setup-step-line" style={{ fontFamily: T.type.body, fontSize: "13px", fontWeight: 600, color: T.content.secondary }}>{stepLine(2)}</div>
            <KnownStep n={0} testid="setup-known-match">{known.match}</KnownStep>
            <KnownStep n={1} testid="setup-known-sides">{known.sides}</KnownStep>
          </div>
        )}
        {early && (
          <div role="note" data-testid="toss-early" style={{ fontFamily: T.type.body, fontSize: "14px", color: T.content.primary, lineHeight: 1.5 }}>
            This match is not today. What you score here is the real match: families see it, and it counts. To try the
            pad first, close this and use Start practice match on Today.
          </div>
        )}
        {!ask && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Btn variant="primary" size="lg" data-testid="toss-anyway" onClick={() => setSure(true)} sx={{ borderRadius: D.md, flex: "1 1 180px" }}>Score it anyway</Btn>
            <Btn variant="ghost" size="lg" data-testid="toss-close" onClick={onClose} sx={{ borderRadius: D.md }}>Close</Btn>
          </div>
        )}
        {ask && <>
        <div style={{ fontFamily: T.type.body, fontSize: "13px", color: T.content.secondary, lineHeight: 1.5 }}>
          {answered
            ? "This is what was answered. Change it, or confirm it again: the openers are asked again after it."
            : "No toss is recorded for this match. Who won it, and what did they choose? The side batting first opens the innings. It can be undone until a ball is bowled."}
        </div>
        <TossChoice home={home} away={away} wonBy={wonBy} decision={decision} onWonBy={setWonBy} onDecision={setDecision}/>
        <TossConfirm home={home} away={away} wonBy={wonBy} decision={decision} onConfirm={onConfirm}/>
        </>}
      </div>
    </Sheet>
  );
}
