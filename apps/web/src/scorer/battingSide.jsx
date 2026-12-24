import { useState } from "react";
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

/** The umpire's word on the over's count, on the new-over sheet and the innings' review. */
export function UmpireCalls({ calls, onCall }) {
  useTheme();   // read from T as it draws
  if (!calls?.oneMore && !calls?.over) return null;
  return (
    <div data-testid="umpire-calls" style={{ display: "grid", gap: "8px", marginBottom: "14px" }}>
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
