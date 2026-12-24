/**
 * The coaches' notes about one boy, for whoever may read them (player.note.read):
 * on Skills, where his coach shares one with him and his parents (db/208), and on
 * the boy's page for a principal, who has no Skills screen and only reads.
 *
 * The rows are the server's. A coach's own note carries "Share with him and his
 * parents"; the step after it shows the exact words, says who will read them and
 * asks for one tick. The words that explain it are lib/coachNotes.js's.
 */
import { useState } from "react";
import { D } from "../../design/tokens.js";
import { Badge, Btn, Modal } from "../../ui/primitives.jsx";
import {
  NOT_FOR_SHARING, SHARE_TICK, TAKE_BACK_REASONS, WHO_READS_A_SHARE, shareNote, shareState, shareWords, takeBackShare,
} from "../../lib/coachNotes.js";

const line = (extra = {}) => ({ fontFamily: D.body, fontSize: "13px", color: D.textSecondary, lineHeight: 1.5, margin: "0 0 12px", ...extra });
const pick = () => ({ display: "flex", alignItems: "center", gap: "10px", minHeight: "44px", fontFamily: D.body, fontSize: "13px", color: D.textPrimary, cursor: "pointer" });

/** @param {{ notes: any[], onChanged?: (() => void) | null, onRaise?: (() => void) | null }} props  no `onChanged`: read only */
export function CoachNotes({ notes, onChanged = null, onRaise = null }) {
  const [sharing, setSharing] = useState(/** @type {any} */ (null));
  const [taking, setTaking] = useState(/** @type {any} */ (null));
  const done = () => { setSharing(null); setTaking(null); onChanged?.(); };
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        {notes.map((n) => {
          const shared = shareState(n);
          const mayShare = onChanged && n.mine && !n.isPoint && !n.withdrawnOn && (!shared?.live || shared.older);
          return (
            <div key={n.id} data-testid={`coach-note-${n.id}`} style={{ borderLeft: `2px solid ${n.adjustment ? (n.adjustment > 0 ? D.emerald : D.rose) : D.border}`, paddingLeft: "12px" }}>
              <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary, lineHeight: 1.5, overflowWrap: "anywhere", textDecoration: n.withdrawnOn ? "line-through" : "none" }}>{n.body}</div>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", marginTop: "5px" }}>
                <span style={{ fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>
                  {n.author || "—"} · {n.observedOn}{n.revised ? " · REVISED" : ""}
                </span>
                {/* The signal, stated. The prose is never parsed: if a note moved a rating, it says so here
                    because the coach said so, not because anything read the words. */}
                {n.adjustment != null && (
                  <Badge color={n.adjustment > 0 ? D.emerald : D.rose}>{n.discipline} {n.adjustment > 0 ? "+" : ""}{n.adjustment}</Badge>
                )}
                {n.adjustment == null && n.discipline && <Badge color={D.textMuted}>{n.discipline}</Badge>}
                {n.withdrawnOn && <Badge color={D.textMuted}>Withdrawn</Badge>}
                {shared && <span data-testid="note-share-state" style={{ fontFamily: D.body, fontSize: "12px", color: shared.live ? D.textPrimary : D.textMuted }}>{shared.words}</span>}
              </div>
              {shared?.live && shared.older && (
                <p style={line({ fontSize: "12px", margin: "6px 0 0" })}>You changed this note since. They still read: “{n.shareBody}”</p>
              )}
              {onChanged && (mayShare || n.mayTakeBack) && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px" }}>
                  {mayShare && <Btn size="sm" variant="ghost" data-testid="note-share" onClick={() => setSharing(n)}>{shared?.live ? "Share the new words" : "Share with him and his parents"}</Btn>}
                  {n.mayTakeBack && <Btn size="sm" variant="ghost" data-testid="note-take-back" onClick={() => setTaking(n)}>Take it back</Btn>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {sharing && <ShareStep note={sharing} onRaise={onRaise} onClose={() => setSharing(null)} onDone={done}/>}
      {taking && <TakeBackStep note={taking} onClose={() => setTaking(null)} onDone={done}/>}
    </>
  );
}

/** One act of a dialog's: busy while it runs, the refusal in words when it fails. */
function useAct(/** @type {() => void} */ onDone) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(/** @type {string | null} */ (null));
  const act = async (/** @type {() => Promise<unknown>} */ call) => {
    setBusy(true); setRefused(null);
    try { await call(); onDone(); }
    catch (e) { setRefused(shareWords(e)); setBusy(false); }
  };
  return { busy, refused, act };
}
const Refused = ({ words }) => words
  ? <p role="alert" data-testid="note-share-refused" style={line({ color: D.roseText, margin: "12px 0 0" })}>{words}</p> : null;

function ShareStep({ note, onRaise, onClose, onDone }) {
  const [ticked, setTicked] = useState(false);
  const { busy, refused, act } = useAct(onDone);
  return (
    <Modal title="Share with him and his parents" onClose={onClose}>
      <p style={line()}>{WHO_READS_A_SHARE}</p>
      <blockquote data-testid="note-share-words" style={line({ margin: "0 0 12px", padding: "12px", borderRadius: D.md, background: D.surf2, color: D.textPrimary, fontSize: "14px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" })}>{note.body}</blockquote>
      <p style={line()}>{note.discipline ? `It says it is about his ${note.discipline}. ` : ""}They don't see a change to his rating, or that you have other notes.</p>
      <p style={line()}>{NOT_FOR_SHARING} A worry goes to the Safeguarding Officer.</p>
      {onRaise && <Btn size="sm" variant="ghost" onClick={onRaise} data-testid="note-share-raise">Raise a concern</Btn>}
      <label style={pick()}>
        <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} data-testid="note-share-tick" style={{ width: "20px", height: "20px", flexShrink: 0 }}/>
        {SHARE_TICK}
      </label>
      <Refused words={refused}/>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "14px" }}>
        <Btn disabled={busy || !ticked} data-testid="note-share-send" onClick={() => act(() => shareNote(note.id, note.body))}>{busy ? "Sharing…" : "Share these words"}</Btn>
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
      </div>
    </Modal>
  );
}

function TakeBackStep({ note, onClose, onDone }) {
  const [why, setWhy] = useState("");
  const { busy, refused, act } = useAct(onDone);
  return (
    <Modal title="Take it back" onClose={onClose}>
      <p style={line()}>He and his parents stop seeing the words now. They may have read them already. They are left a line that says a note was taken back, and not why.</p>
      <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
        <legend style={line({ margin: "0 0 4px", padding: 0, color: D.textPrimary })}>Why? Only staff see this.</legend>
        {TAKE_BACK_REASONS.map(([id, words]) => (
          <label key={id} style={pick()}>
            <input type="radio" name="take-back-reason" value={id} checked={why === id} onChange={() => setWhy(id)} data-testid={`take-back-${id}`} style={{ width: "20px", height: "20px", flexShrink: 0 }}/>
            {words}
          </label>
        ))}
      </fieldset>
      {(why === "names_another_child" || why === "not_for_family") && <p style={line({ margin: "8px 0 0" })}>The principal is told, to decide whether it is a breach of a child's data.</p>}
      <Refused words={refused}/>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "14px" }}>
        <Btn disabled={busy || !why} data-testid="note-take-back-send" onClick={() => act(() => takeBackShare(note.shareId, why))}>{busy ? "Taking it back…" : "Take it back"}</Btn>
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
      </div>
    </Modal>
  );
}
