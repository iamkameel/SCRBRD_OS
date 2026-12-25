import { useState } from "react";
import { OVER_CALL } from "@scrbrd/scoring";
import { T } from "../design/tokens.js";
import { useTheme } from "../design/theme.js";
import { Sheet } from "./ui.jsx";
import { notBeenIn } from "./umpiresOver.js";

/**
 * The umpire's over and a side that isn't eleven, drawn (umpiresOver.js says
 * what may be offered). Every key is 48px high; every line is 13px or more.
 */
const key = (/** @type {boolean} */ strong) => ({
  width: "100%", minHeight: "48px", padding: "10px 12px", borderRadius: T.radius.md, cursor: "pointer", textAlign: /** @type {const} */ ("left"),
  border: `1px solid ${strong ? T.content.primary : T.line.normal}`, background: strong ? T.content.primary : "transparent",
  color: strong ? T.surface.canvas : T.content.primary, fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, lineHeight: 1.35,
});
const smallOf = () => ({ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.4, color: T.content.secondary, margin: 0 });

/**
 * The umpire's word on the over's count, on the new-over sheet and the innings'
 * review. `last` is the review of an innings that ended on its overs: the
 * question comes first, because closing it is the next thing he will tap.
 */
export function UmpireCalls({ calls, onCall, last = false }) {
  useTheme();   // read from T as it draws
  if (!calls?.oneMore && !calls?.over) return null;
  return (
    <div data-testid="umpire-calls" style={{ display: "grid", gap: "8px", marginBottom: "14px" }}>
      {last && calls.oneMore && <p data-testid="review-over-ask" style={{ ...smallOf(), fontSize: "15px", color: T.content.primary }}>
        Has the umpire called over? If he bowls another ball, tap One more ball before you close.</p>}
      {calls.oneMore && (
        <button type="button" data-testid="one-more-ball" className="pressBtn" style={key(false)} onClick={() => onCall(calls.oneMore)}>
          One more ball in this over
          <span style={{ ...smallOf(), display: "block", fontWeight: 400 }}>The umpire is still counting. {calls.bowlerName} bowls it.</span>
        </button>
      )}
      {calls.over && (
        <button type="button" data-testid="umpire-called-over" className="pressBtn" style={key(false)} onClick={() => onCall(calls.over)}>
          The umpire called over
          <span style={{ ...smallOf(), display: "block", fontWeight: 400 }}>It counts as a whole over.</span>
        </button>
      )}
    </div>
  );
}

/**
 * What he is asked before the umpire's word goes in the book: a missed ball
 * looks the same as a short over, and one more ball puts the last bowler on again.
 * @param {{call: string}} ev @param {any} inn @param {string} bowlerName
 */
export function umpireAskWords(ev, inn, bowlerName) {
  if (ev.call === OVER_CALL.ONE_MORE) {
    return { title: "One more ball", yes: "Yes, one more ball", no: "No, the over is done",
      ask: `Is the umpire having one more ball in over ${Math.ceil((inn?.balls ?? 0) / 6)}? ${bowlerName} bowls it. Tap this only if he is.` };
  }
  const n = (inn?.balls ?? 0) % 6;
  return { title: "The umpire called over", yes: "Yes, he called over", no: "No, not yet",
    ask: inn?.overReopened ? "The umpire was having one more ball. Did he call over without it?"
      : `This over has ${n} ${n === 1 ? "ball" : "balls"}. Did the umpire call it early? If you missed a ball, key it first.` };
}

/** The read-back itself, from the menu, the new-over sheet and the review. */
export function UmpireAskSheet({ ev, inn, bowlerName, onYes, onNo }) {
  useTheme();   // read from T as it draws
  const w = umpireAskWords(ev, inn, bowlerName);
  return (
    <Sheet title={w.title} onClose={onNo}>
      <div data-testid="umpire-ask" style={{ display: "grid", gap: "10px", paddingTop: "12px" }}>
        <p data-testid="umpire-ask-words" style={{ ...smallOf(), fontSize: "16px", color: T.content.primary }}>{w.ask}</p>
        <button type="button" data-testid="umpire-ask-no" className="pressBtn" style={{ ...key(false), textAlign: "center" }} onClick={onNo}>{w.no}</button>
        <button type="button" data-testid="umpire-ask-yes" className="pressBtn" style={{ ...key(true), textAlign: "center" }} onClick={onYes}>{w.yes}</button>
      </div>
    </Sheet>
  );
}

/** Above the keys while the umpire has a ball to come in an over that had closed. */
export function ExtraBallLine({ inn, bowlerName }) {
  useTheme();   // read from T as it draws
  if (!inn?.overReopened || inn.complete) return null;
  return <p role="status" data-testid="extra-ball-line" style={{ ...smallOf(), fontSize: "15px", color: T.content.primary, padding: "8px 12px", marginBottom: "8px",
    border: `1px solid ${T.content.primary}`, borderRadius: T.radius.md }}>The umpire&apos;s extra ball. {bowlerName} bowls it. Undo if not.</p>;
}

/** Before ball one, over the opening bowler's list: the wrong boy on strike is every figure of the first over. */
export function FacesFirst({ striker, other, onSwap }) {
  useTheme();   // read from T as it draws
  if (!striker || !other) return null;
  return (
    <div data-testid="faces-first" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px 12px", marginBottom: "14px" }}>
      <p role="status" style={{ ...smallOf(), fontSize: "15px", color: T.content.primary, flex: "1 1 180px", overflowWrap: "anywhere" }}>{striker} faces the first ball. Right?</p>
      <button type="button" data-testid="faces-first-swap" className="pressBtn" style={{ ...key(false), width: "auto", overflowWrap: "anywhere" }} onClick={onSwap}>No, {other} does</button>
    </div>
  );
}

/** Undo for "That is right — close the innings", on the break and the result. */
export function TakeBackClose({ onTakeBack, busy = false, said = null }) {
  useTheme();   // read from T as it draws
  if (!onTakeBack && !said) return null;
  return (
    <div style={{ display: "grid", gap: "8px", justifyItems: "center", margin: "16px auto 0", maxWidth: "360px" }}>
      {onTakeBack && <button type="button" data-testid="take-back-close" disabled={busy} className="pressBtn" style={{ ...key(false), textAlign: "center" }} onClick={onTakeBack}>
        Undo: closing the innings
        <span style={{ ...smallOf(), display: "block", fontWeight: 400 }}>If the umpire has another ball, or a figure is wrong.</span>
      </button>}
      {said && <p role="status" data-testid="take-back-said" style={{ ...smallOf(), fontSize: "15px", color: T.content.primary, textAlign: "center" }}>{said}</p>}
    </div>
  );
}

/** An innings' opening, taken back as a whole: read back once, because several entries go together. */
export function OpeningBackKey({ what, onAsk }) {
  useTheme();   // read from T as it draws
  return <button type="button" data-testid="opening-back" className="pressBtn" style={{ ...key(false), marginBottom: "14px", overflowWrap: "anywhere" }} onClick={onAsk}>Undo: {what}</button>;
}
export function OpeningBackSheet({ what, goes, then, onConfirm, onClose }) {
  useTheme();   // read from T as it draws
  return (
    <Sheet title={`Undo: ${what}?`} onClose={onClose}>
      <div data-testid="opening-back-sheet" style={{ display: "grid", gap: "12px", paddingBottom: "8px" }}>
        <p data-testid="opening-back-goes" style={{ ...smallOf(), fontSize: "15px", color: T.content.primary, overflowWrap: "anywhere" }}>
          {goes.length ? `This goes too, and is asked again: ${goes.join("; ")}.` : "Nothing else has been entered."} {then}
        </p>
        <button type="button" data-testid="opening-back-confirm" className="pressBtn" style={key(true)} onClick={onConfirm}>Undo {what}</button>
        <button type="button" data-testid="opening-back-cancel" className="pressBtn" style={key(false)} onClick={onClose}>Keep it</button>
      </div>
    </Sheet>
  );
}

/** "No more batters", on the batting order: said, read back, then written. */
export function NoMoreBatters({ offer, onConfirm }) {
  useTheme();   // read from T as it draws
  const [asked, setAsked] = useState(false);
  if (!offer) return null;
  return (
    <div data-testid="no-more" style={{ display: "grid", gap: "8px", marginBottom: "12px" }}>
      {offer.ask && !asked && <p role="status" data-testid="last-batter-ask" style={{ ...smallOf(), fontSize: "15px", color: T.content.primary }}>Was that the last batter?</p>}
      {!asked
        ? <button type="button" data-testid="no-more-batters" className="pressBtn" style={key(false)} onClick={() => setAsked(true)}>No more batters</button>
        : (
          <div role="group" aria-label="No more batters" style={{ display: "grid", gap: "8px", padding: "12px", borderRadius: T.radius.md, border: `1px solid ${T.content.primary}` }}>
            <p data-testid="no-more-words" style={{ ...smallOf(), fontSize: "15px", color: T.content.primary }}>{offer.words}</p>
            <button type="button" data-testid="no-more-confirm" className="pressBtn" style={key(true)} onClick={() => onConfirm(offer.event)}>End the innings</button>
            <button type="button" data-testid="no-more-cancel" className="pressBtn" style={key(false)} onClick={() => setAsked(false)}>Somebody is coming in</button>
          </div>
        )}
    </div>
  );
}

/**
 * How many are batting. On a side the coach named, the scorer taps who is not
 * here; on a list that is no side, he says the number. `ask({size, absent})`
 * is the event, or null where the Laws would not take it.
 */
export function BattingSideSheet({ inn, team, ask, onConfirm, onClose }) {
  useTheme();   // read from T as it draws
  const named = inn.side !== "listed" && (inn.squad?.length ?? 0) > 0;
  const been = inn.batsmen?.length ?? 0;
  const left = notBeenIn(inn);
  const all = left.length + been;
  const [absent, setAbsent] = useState(() => (inn.absent ?? []).map((p) => p.id));
  const [size, setSize] = useState(Math.min(11, Math.max(2, inn.sideSize ?? 11)));
  const said = named ? { size: Math.min(11, all - absent.length), absent } : { size };
  const ev = ask(said);
  const step = (/** @type {number} */ d) => setSize((n) => Math.min(11, Math.max(Math.max(2, been), n + d)));
  const pm = { width: "56px", minHeight: "48px", borderRadius: T.radius.md, border: `1px solid ${T.line.normal}`, background: "transparent",
    color: T.content.primary, fontFamily: T.type.body, fontSize: "22px", fontWeight: 600, cursor: "pointer" };
  return (
    <Sheet title={`Who is batting for ${team}`} onClose={onClose}>
      <div data-testid="batting-side" style={{ display: "grid", gap: "10px", paddingTop: "12px" }}>
        {named ? (
          <>
            <p style={smallOf()}>{left.length ? "Tap anyone who is not here. He is absent, not out." : "Everyone on the list has been in."}</p>
            {left.map((p) => {
              const off = absent.includes(p.id);
              return (
                <button key={p.id} type="button" data-testid="absent-choice" aria-pressed={off} className="pressBtn"
                  onClick={() => setAbsent((a) => (off ? a.filter((x) => x !== p.id) : [...a, p.id]))}
                  style={{ ...key(false), display: "flex", justifyContent: "space-between", gap: "10px", border: `${off ? 2 : 1}px solid ${off ? T.content.primary : T.line.normal}` }}>
                  <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{p.name}</span><span style={smallOf()}>{off ? "Absent" : "Here"}</span>
                </button>
              );
            })}
          </>
        ) : (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "16px" }}>
            <button type="button" aria-label="One fewer" data-testid="side-fewer" className="pressBtn" style={pm} onClick={() => step(-1)}>−</button>
            <span data-testid="side-size" aria-live="polite" style={{ minWidth: "48px", textAlign: "center", fontFamily: T.type.body, fontSize: "32px", fontWeight: 600, color: T.content.primary }}>{size}</span>
            <button type="button" aria-label="One more" data-testid="side-more" className="pressBtn" style={pm} onClick={() => step(1)}>+</button>
          </div>
        )}
        <p data-testid="side-words" style={smallOf()}>{said.size} batting: all out at {Math.min(10, said.size - 1)} down.</p>
        <button type="button" data-testid="side-confirm" disabled={!ev} className="pressBtn" style={{ ...key(true), textAlign: "center", opacity: ev ? 1 : 0.5 }}
          onClick={() => ev && onConfirm(ev)}>{said.size} are batting</button>
      </div>
    </Sheet>
  );
}
