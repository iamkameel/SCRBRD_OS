import { D, T } from "../design/tokens.js";
import { Btn } from "./ui.jsx";

/**
 * The two books on the pad (SECOND_SCORER §3.2–§3.3; Kameel, 2 Dec 2026,
 * 23:25: "At the end of every over, scorers should settle differences. If
 * differences are waived and unsettled, scoring shall continue but should be
 * flagged with umpires at the next drinks break, dismissal or length stoppage
 * in play to be resolved.").
 *
 * The line sits under the pad's state, one row of fixed height, and changes
 * only when an over ends. The card never opens by itself (Kameel, 3 Dec
 * 2026, K3): the line says "books differ · Confer" and the flag "take to the
 * umpires" at a wicket or a stoppage, and the card opens on the scorer's
 * tap, as a sheet over the foot of the screen, out of the flow, so nothing
 * moves under a finger; "Later" puts it away. Every state is in words with a
 * mark, never colour alone; 15px text, 44px buttons; no motion of its own.
 * No player and no scorer is named: the rows are the comparison's words.
 */

/**
 * @param {{line: {words: string, tone: string, flagged: string|null} | null, onOpen?: (() => void) | null, onFlagged?: (() => void) | null}} p
 */
export function CheckBookLine({ line, onOpen, onFlagged = null }) {
  if (!line) return null;
  const mark = line.tone === "differ" ? "≠" : line.tone === "waiting" ? "…" : "=";
  const body = (
    <>
      <span aria-hidden="true" style={{fontWeight:700,minWidth:"14px",textAlign:"center"}}>{mark}</span>
      <span style={{...T.role.body,fontWeight:600,color:T.content.primary}}>{line.words}</span>
    </>
  );
  const box = {display:"inline-flex",alignItems:"center",gap:T.space.sm,minHeight:"44px",padding:`${T.space.xs} ${T.space.md}`,
    borderRadius:T.radius.pill,border:`1px solid ${line.tone === "differ" ? D.sky : T.line.normal}`,background:T.surface.raised,
    textAlign:"left",maxWidth:"100%"};
  return (
    <div data-testid="check-strip" style={{display:"flex",flexWrap:"nowrap",gap:T.space.sm,height:"48px",alignItems:"center",
      overflowX:"auto",overflowY:"hidden",whiteSpace:"nowrap",maxWidth:"100%"}}>
      {onOpen && line.tone === "differ"
        ? <button type="button" className="pressBtn" data-testid="check-line" data-tone={line.tone} onClick={onOpen}
            aria-label={`${line.words}. Open the differences.`} style={{...box,cursor:"pointer"}}>{body}</button>
        : <span data-testid="check-line" data-tone={line.tone} role="status" style={box}>{body}</span>}
      {line.flagged && (
        <button type="button" className="pressBtn" data-testid="check-flagged" onClick={onFlagged ?? onOpen ?? undefined}
          aria-label={`${line.flagged}. Open the differences.`} style={{...box,cursor:"pointer"}}>
          <span aria-hidden="true" style={{fontWeight:700}}>!</span>
          <span style={{...T.role.body,fontWeight:600,color:T.content.primary}}>{line.flagged}</span>
        </button>
      )}
    </div>
  );
}

/**
 * The confer card: the overs whose books differ, each ball that differs, and
 * the two outcomes. `mode` "over" at an over's end (one over); "umpires" at
 * drinks, a wicket or a stoppage (every difference waived for the umpires).
 * @param {object} p
 * @param {"over" | "umpires"} p.mode
 * @param {any[]} p.diffs   differences() entries to show
 * @param {string|null} [p.busy]  the key being recorded
 * @param {string|null} [p.error]
 * @param {(d: any) => void} p.onSettled
 * @param {(d: any) => void} p.onWaive
 * @param {() => void} p.onLater
 */
export function ConferCard({ mode, diffs, busy = null, error = null, onSettled, onWaive, onLater }) {
  if (!diffs.length) return null;
  const title = mode === "umpires" ? "Take these to the umpires"
    : `${diffs[0].label}: the two books differ`;
  return (
    <section data-testid="confer-card" data-mode={mode} aria-label={title}
      style={{position:"fixed",left:"16px",right:"16px",bottom:"16px",zIndex:60,maxHeight:"60vh",overflowY:"auto",
        border:`2px solid ${D.sky}`,borderRadius:T.radius.lg,background:T.surface.raised,boxShadow:"0 8px 32px rgba(0,0,0,0.35)",
        padding:T.space.md,display:"flex",flexDirection:"column",gap:T.space.sm,maxWidth:"560px",marginInline:"auto"}}>
      <h2 style={{margin:0,fontFamily:D.body,fontSize:"17px",lineHeight:1.35,color:D.textPrimary}}>{title}</h2>
      <p style={{margin:0,fontFamily:D.body,fontSize:"13px",lineHeight:1.5,color:D.textPrimary}}>
        {mode === "umpires"
          ? "Each difference left for the umpires. Settle it with them, or carry on and keep it for the next break."
          : "Confer at the table. Whoever's book was wrong corrects his own: undo back to that ball and score it again. Scoring carries on either way."}
      </p>
      {diffs.map((d) => (
        <div key={d.key} data-testid="confer-over" data-over={d.over + 1} data-innings={d.innings}
          style={{display:"flex",flexDirection:"column",gap:"6px",borderTop:`1px solid ${T.line.normal}`,paddingTop:T.space.sm}}>
          {mode === "umpires" && <strong style={{fontFamily:D.body,fontSize:"15px",color:D.textPrimary}}>{d.label}</strong>}
          <ul style={{margin:0,paddingLeft:"18px",fontFamily:D.body,fontSize:"15px",lineHeight:1.5,color:D.textPrimary}}>
            {(d.rows ?? []).map((r, i) => <li key={i} data-testid="confer-row">{r.words}</li>)}
          </ul>
          {d.drift && <p style={{margin:0,fontFamily:D.body,fontSize:"13px",lineHeight:1.5,color:D.textPrimary}}>{d.drift}</p>}
          <div style={{display:"flex",flexWrap:"wrap",gap:"10px"}}>
            <Btn onClick={() => onSettled(d)} disabled={busy === d.key} data-testid="confer-settled"
              aria-busy={busy === d.key ? "true" : undefined}>{mode === "umpires" ? "Settled with the umpires" : "Settled"}</Btn>
            <Btn variant="tonal" onClick={() => onWaive(d)} disabled={busy === d.key} data-testid="confer-waive">
              {mode === "umpires" ? "Still open, carry on" : "Carry on, take it to the umpires"}</Btn>
          </div>
        </div>
      ))}
      {error && <p role="alert" style={{margin:0,fontFamily:D.body,fontSize:"13px",color:D.textPrimary}}><strong>Not recorded</strong> ({error}). Try again.</p>}
      <div style={{display:"flex",justifyContent:"flex-end"}}>
        <Btn variant="tonal" onClick={onLater} data-testid="confer-later">Later</Btn>
      </div>
    </section>
  );
}
