import { useEffect, useRef, useState } from "react";
import { T, inkOn } from "../../design/tokens.js";
import { saClock } from "../../lib/saTime.js";
import { TAPS, sinceOff, tapRefusal, tapWords } from "../../lib/firstAid.js";
import { dropHurt, keepHurt, keepUndo, sendHurtSoon, unrefuseHurt } from "../../lib/hurtKept.js";

/**
 * WHAT HAPPENED, one big button to a row (db/239): the first-aider's on his own screen, and the coach's on the record
 * he already sees. A tapped one shows its time and "Undo". An ambulance and a hospital are asked about first, because
 * the yes tells people at once, and "No" records nothing and says so; so is going back on after a knock to the head, under the school's own sentence. Nothing is
 * typed, and nothing says what is wrong with him.
 *
 * @param {{ who: string, matchId: string, boy: { playerId: string, name: string }, steps: import("../../lib/firstAid.js").Step[], sentence: string | null,
 *   kept: import("../../lib/hurtKept.js").HurtEntry[], onOffAndOn?: ((word: "off" | "back_on") => void) | null }} p
 *   `onOffAndOn`: the coach's own way of saying off and back on (db/226). Without it they are the first-aider's.
 */
export function AidTaps({ who, matchId, boy, steps, sentence, kept, onOffAndOn = null }) {
  const [asking, setAsking] = useState(/** @type {string | null} */ (null));
  const [none, setNone] = useState(/** @type {string | null} */ (null));
  const yes = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const list = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => { if (asking) yes.current?.focus({ preventScroll: false }); }, [asking]);
  const now = sinceOff(steps);
  // A knock is not forgotten because he went on and came off again.
  const knock = [...steps].reverse().find((s) => s.kind === "head") ?? null;
  // A first-aider's own are above everything on his screen (NotSaved.jsx).
  const refused = kept.filter((e) => e.matchId === matchId && e.playerId === boy.playerId && e.aid && !e.duty && e.refused);
  const duty = !onOffAndOn;

  const say = (/** @type {any} */ word) => {
    setNone(null);
    if (onOffAndOn && (word === "back_on" || word === "off")) onOffAndOn(word);
    else { keepHurt(who, { matchId, playerId: boy.playerId, word, aid: true, ...(duty ? { duty } : {}) }, Date.now()); sendHurtSoon(); }
  };
  const answer = (/** @type {string} */ word, /** @type {boolean} */ is) => {
    say(is ? word : `not_${word}`);
    if (!is) setNone(word);
    setAsking(null);
    requestAnimationFrame(() => /** @type {HTMLElement | null} */ (list.current?.querySelector(`[data-word="${word}"] button`))?.focus());
  };
  const undo = (/** @type {string} */ step) => { keepUndo(who, { matchId, playerId: boy.playerId, step, duty }, Date.now()); sendHurtSoon(); };

  const p = { ...T.role.body, color: T.content.primary, margin: 0 };
  const big = { minHeight: "56px", width: "100%", padding: `${T.space.sm} ${T.space.lg}`, background: T.surface.base, color: T.content.primary, border: `2px solid ${T.line.strong}`, borderRadius: T.radius.md,
    cursor: "pointer", fontFamily: T.type.body, fontSize: "17px", fontWeight: 700, textAlign: /** @type {const} */ ("left"), boxSizing: /** @type {const} */ ("border-box") };
  const main = { ...big, border: "2px solid transparent", background: T.content.primary, color: inkOn(T.content.primary), textAlign: /** @type {const} */ ("center") };
  const plain = { ...big, textAlign: /** @type {const} */ ("center") };
  const rule = sentence && <p data-testid="aid-sentence" style={{ ...p, fontWeight: 700, borderLeft: `4px solid ${T.semantic.critical}`, padding: `${T.space.xs} ${T.space.md}` }}><span style={{ display: "block", fontSize: "14px", fontWeight: 600, color: T.content.secondary }}>The school&apos;s rule on a knock to the head</span>{sentence}</p>;

  return (
    <div ref={list} data-testid="aid-taps" style={{ display: "grid", gap: T.space.sm }}>
      {knock && asking !== "back_on" && rule}
      {refused.map((e) => (
        <div key={e.key} role="alert" data-testid="aid-refused" style={{ display: "grid", gap: T.space.sm }}>
          <p style={{ ...p, color: T.semantic.criticalText }}>Not saved: {tapWords(e)}, {saClock(e.at)}. {tapRefusal(e.refused)}</p>
          <button type="button" className="os-state" style={plain} onClick={() => { unrefuseHurt(who, e.key); sendHurtSoon(); }}>Try again</button>
          <button type="button" className="os-state" style={plain} data-testid="aid-drop" onClick={() => dropHurt(who, e.key)}>Leave it</button>
        </div>
      ))}
      {TAPS.map((t) => {
        const done = now.of(t.word);
        const asks = "asks" in t ? { words: t.asks, yes: t.yes } : t.word === "back_on" && knock ? { words: "He went back on?", yes: "Yes, he went back on" } : null;
        if (asking === t.word && asks) {
          return (
            <div key={t.word} data-word={t.word} role="group" aria-label={t.label} data-testid={`aid-ask-${t.word}`} style={{ display: "grid", gap: T.space.sm, border: `2px solid ${T.line.strong}`, borderRadius: T.radius.md, padding: T.space.md }}>
              {t.word === "back_on" && rule}
              <p style={{ ...p, fontWeight: 700 }}>{asks.words}</p>
              <button type="button" ref={yes} className="os-state" style={main} data-testid={`aid-yes-${t.word}`} onClick={() => answer(t.word, true)}>{asks.yes}</button>
              <button type="button" className="os-state" style={plain} data-testid={`aid-no-${t.word}`} onClick={() => answer(t.word, false)}>No</button>
            </div>
          );
        }
        if (done) {
          return (
            <div key={t.word} data-word={t.word} data-testid={`aid-done-${t.word}`} data-sent={!done.waiting} style={{ display: "flex", alignItems: "center", gap: T.space.md, minHeight: "56px", padding: `0 0 0 ${T.space.lg}`, borderRadius: T.radius.md, background: T.surface.raised, border: `2px solid ${T.line.normal}`, boxSizing: "border-box" }}>
              <span style={{ ...p, flex: 1, fontWeight: 700 }}>{t.label} <span style={{ whiteSpace: "nowrap" }}>{saClock(done.at)}</span>{done.waiting && <span style={{ display: "block", fontSize: "14px", fontWeight: 600, color: T.content.secondary }}>Not sent yet</span>}</span>
              {done.mayUndo && <button type="button" className="os-state" aria-label={`Undo ${t.label}`} data-testid={`aid-undo-${t.word}`} onClick={() => undo(done.id)}
                style={{ ...plain, width: "auto", border: "none", background: "transparent", minHeight: "52px", textDecoration: "underline" }}>Undo</button>}
            </div>
          );
        }
        return <div key={t.word} data-word={t.word}><button type="button" className="os-state" style={big} data-testid={`aid-${t.word}`} onClick={() => { setNone(null); if (asks) setAsking(t.word); else say(t.word); }}>{t.label}</button>
          {none === t.word && <p role="status" data-testid={`aid-none-${t.word}`} style={{ ...p, paddingTop: T.space.xs }}>Not recorded. Nobody was told.</p>}</div>;
      })}
      {now.of("back_on") && <button type="button" className="os-state" style={big} data-testid="aid-off-again" onClick={() => say("off")}>Off again</button>}
    </div>
  );
}
