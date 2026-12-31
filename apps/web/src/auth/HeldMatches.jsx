import { useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { phoneItems, readPhone } from "../lib/phoneMatches.js";
import { pendingWords } from "../lib/scorerHome.js";
import { P0_WORDS } from "../lib/scorerDay.js";
import { Board } from "../ui/board.jsx";
import { StateLabel } from "../ui/stateLabel.jsx";
import { PadGate } from "../ui/padGate.jsx";
import { keptMatches } from "../scorer/keptSides.js";
import { sidesLine } from "../lib/matchCentre.js";
import { humanWhen } from "../lib/format.js";
import { saClock } from "../lib/saTime.js";

// ══════════════════════════════════════════════════════
//  THE MATCHES THIS PHONE HOLDS, ON THE SIGN-IN PAGE
//
//  A refresh forgets the sign-in, and a scorer with no signal cannot sign in again, so his match is offered here:
//  which it is, its score, how many balls are still to send, and one button back to the pad. It is what his own home
//  reads (lib/phoneMatches.js), and nobody is asked: the pad opens from what the phone holds, as it does when it is
//  refreshed. App.jsx decides when it is drawn (never after a sign-out) and opens the pad, and only the pad.
//
//  No child is named: the Board is drawn without batters or bowler.
// ══════════════════════════════════════════════════════

const line = () => ({ ...T.role.body, color: T.content.secondary, margin: 0, overflowWrap: "anywhere" });
/** How many are drawn before "Show … more": an old practice match must not push the sign-in off the page. */
const FIRST = 3;

/** @param {{ onOpen: (item: any) => void }} p */
export function HeldMatches({ onOpen }) {
  const [phone, setPhone] = useState(/** @type {Awaited<ReturnType<typeof readPhone>> | null} */ (null));
  // A match he is still to score, whose sides this phone kept (scorer/keptSides.js): with no signal, his way to the pad.
  const [kept, setKept] = useState(/** @type {Awaited<ReturnType<typeof keptMatches>>} */ ([]));
  const [all, setAll] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    let off = false;
    readPhone().then((p) => { if (!off) setPhone(p); }).catch(() => {});
    keptMatches().then((k) => { if (!off) setKept(k); }).catch(() => {});
    const hear = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", hear); window.addEventListener("offline", hear);
    return () => { off = true; window.removeEventListener("online", hear); window.removeEventListener("offline", hear); };
  }, []);
  if (!phone) return null;
  const items = phoneItems(phone, null);
  const unread = !phone.ok || !phone.storesOk;
  const toCome = kept.filter((k) => !items.some((it) => it.matchId === k.match.id));
  if (!items.length && !unread && !toCome.length) return null;
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <section data-testid="held-matches" aria-labelledby="held-matches-title" style={{ marginBottom: T.space.xl, padding: "20px", borderRadius: "20px",
      border: `1px solid ${T.line.strong}`, background: T.surface.raised, display: "flex", flexDirection: "column", gap: T.space.lg }}>
      <h2 id="held-matches-title" style={{ ...T.role.title.md, color: T.content.primary, margin: 0 }}>
        {items.length + toCome.length === 1 ? "Your match is on this phone" : "Matches on this phone"}
      </h2>
      {unread && <p role="status" data-testid="held-unread" style={line()}>Couldn't load all of this phone's saved matches. Nothing is deleted.</p>}
      {shown.map((it, i) => (
        <div key={it.key} data-testid={`held-${it.matchId}`} data-kind={it.kind} data-pending={it.pending ?? "unknown"}
          style={{ display: "flex", flexDirection: "column", gap: T.space.sm, minWidth: 0, ...(i ? { borderTop: `1px solid ${T.line.normal}`, paddingTop: T.space.lg } : {}) }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: `0 ${T.space.sm}` }}>
            <p style={{ ...T.role.body, fontWeight: 700, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{it.title}</p>
            {it.kind !== "fixture" && <StateLabel kind={it.kind} compact/>}
            {it.checkBook && <span style={line()}>Your check book</span>}
          </div>
          {it.error
            ? <p role="alert" style={{ ...line(), color: T.semantic.criticalText }}>{P0_WORDS.unread}. Nothing is deleted.</p>
            : it.board
            ? <Board {...it.board} size="card" compact testid={`held-${it.matchId}-board`}/>
            : <p style={line()}>No ball on the board yet.</p>}
          <p style={line()} data-testid={`held-${it.matchId}-pending`}>
            {it.kind === "practice" ? "Kept on this phone only: nothing is sent" : pendingWords(it.pending, online)}
            {it.held ? ` ${P0_WORDS.held(it.held)}.` : ""}
          </p>
          <button type="button" className="pressBtn" data-testid={`held-${it.matchId}-open`} aria-label={`Carry on scoring: ${it.title}`} onClick={() => onOpen(it)}
            style={{ minHeight: "48px", width: "100%", padding: "0 20px", borderRadius: T.radius.pill, boxSizing: "border-box", cursor: "pointer",
              border: `1px solid ${i ? T.line.strong : "transparent"}`, background: i ? "transparent" : T.light.action, color: i ? T.content.primary : T.light.actionInk,
              fontFamily: T.type.head, fontSize: "14px", fontWeight: 700 }}>Carry on scoring</button>
        </div>
      ))}
      {toCome.map(({ match: m, at }, i) => (
        <div key={`kept-${m.id}`} data-testid={`kept-${m.id}`}
          style={{ display: "flex", flexDirection: "column", gap: T.space.sm, minWidth: 0, ...(i || shown.length ? { borderTop: `1px solid ${T.line.normal}`, paddingTop: T.space.lg } : {}) }}>
          <p style={{ ...T.role.body, fontWeight: 700, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{sidesLine(m)}</p>
          <p style={line()}>{humanWhen(m.date, m.time)}. Both sides saved on this phone at {saClock(at)}.</p>
          <PadGate match={m} testid={`kept-${m.id}-open`}>
            <button type="button" className="pressBtn" data-testid={`kept-${m.id}-open`} aria-label={`Open the pad: ${sidesLine(m)}`} onClick={() => onOpen({ kind: "fixture", matchId: m.id, match: m })}
              style={{ minHeight: "48px", width: "100%", padding: "0 20px", borderRadius: T.radius.pill, boxSizing: "border-box", cursor: "pointer",
                border: `1px solid ${i || shown.length ? T.line.strong : "transparent"}`, background: i || shown.length ? "transparent" : T.light.action, color: i || shown.length ? T.content.primary : T.light.actionInk,
                fontFamily: T.type.head, fontSize: "14px", fontWeight: 700 }}>Open the pad</button>
          </PadGate>
        </div>
      ))}
      {shown.length < items.length && (
        <button type="button" className="pressBtn" data-testid="held-more" onClick={() => setAll(true)}
          style={{ minHeight: "44px", border: "none", background: "none", cursor: "pointer", color: T.brand.accentText, fontFamily: T.type.head, fontSize: "14px", fontWeight: 700 }}>
          Show {items.length - shown.length} more
        </button>
      )}
    </section>
  );
}
