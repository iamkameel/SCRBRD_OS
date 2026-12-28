import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { batHandOf } from "@scrbrd/scoring";
import { D, T } from "../design/tokens.js";
import { Over } from "../ui/board.jsx";
import { BACK, useBack } from "./backStep.js";
import { boardBall } from "./boardData.js";
import { CX, CY, R_BND, ballAngle, wagEnd } from "./field.js";
import { ballSaid, mayBe, sameStroke, saidOf, sayOfBall, strokeOf, ballsThisOver, whyOnlyShown } from "./lastBall.js";
import { FieldStep, Key, NOWHERE, PadBoard, ShotStep, touching } from "./pad.jsx";
import { useSwipe } from "./padSwipe.js";
import { WagonWheel } from "./panels.jsx";

/**
 * THE LAST BALL, ON THE BOARD AND LARGE (Kameel, 27 Dec 2026: "an easy way to
 * toggle to last ball to ensure that the placement was correct").
 *
 * At the left of the over's row, always: the small field with its line, and the
 * words ("Drive, Deep cover"; where both do not fit, the place). A tap, or a
 * swipe down the board, opens it under the board, so the score stays in sight:
 * left and right walk through this over, and a swipe up, Back, Escape or ✕ puts
 * it away. Every swipe has a key.
 *
 * The LAST ball's shot, its place and how the bat met it are changed there and
 * saved with Save (lastBall.js putRight()); nothing else of it moves. Any other
 * ball is shown only, with the way it is put right in words.
 */

const none = new Set();
const words = (/** @type {ReturnType<typeof ballSaid>} */ s) => [s.shot, s.met, s.place].filter(Boolean).join(", ");
/** A double tap on a key that puts the ball away comes down on the pad under it, and would be the next ball. */
const SHIELD_MS = 320;

/** The field at 30px: the grass, the pitch, and the line this ball took. */
function SmallField({ ball, hand }) {
  const to = ball.theta != null || ball.seg != null ? wagEnd(ballAngle(ball, hand, hand), ball).xy : null;
  return (
    <svg width="30" height="30" viewBox="22 22 256 256" aria-hidden="true" focusable="false" data-testid="last-ball-field" data-placed={to ? "" : undefined}>
      <circle cx={CX} cy={CY} r={R_BND} fill={T.field.grass} stroke={T.board.dim} strokeWidth="7"/>
      <rect x={CX - 9} y={CY - 26} width="18" height="52" rx="4" fill={T.field.pitch}/>
      {to && <><line x1={CX} y1={CY} x2={to[0]} y2={to[1]} stroke={T.field.casing} strokeWidth="34" strokeLinecap="round"/>
        <line x1={CX} y1={CY} x2={to[0]} y2={to[1]} stroke={T.field.stumps} strokeWidth="18" strokeLinecap="round"/>
        <circle cx={to[0]} cy={to[1]} r="20" fill={T.field.stumps}/></>}
    </svg>
  );
}

/** Two lines: the shot and the place, or the place alone where both will not go in them. Measured before it is painted. */
function LastWords({ said }) {
  const ref = useRef(/** @type {HTMLSpanElement | null} */ (null));
  const whole = [said.shot, said.place].filter(Boolean).join(", ");
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const fit = () => { el.textContent = whole; if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) el.textContent = said.place; };
    fit();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    if (el.parentElement) ro?.observe(el.parentElement); document.fonts?.addEventListener?.("loadingdone", fit);
    return () => { ro?.disconnect(); document.fonts?.removeEventListener?.("loadingdone", fit); };
  }, [whole, said.place]);
  return <span ref={ref} className="last-words" data-testid="last-ball-words">{whole}</span>;
}

/** Where the large one goes: under the board to the tabs, or where that is too little (a phone on its side), from the title bar down. */
function roomUnder(/** @type {HTMLElement} */ board) {
  const b = board.getBoundingClientRect(), at = (/** @type {string} */ id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
  const foot = Math.min(at("pad-tabs")?.top ?? innerHeight, innerHeight), top = Math.max(b.bottom + 4, 0);
  if (foot - top >= 330) return { left: b.left, width: b.width, top, height: foot - top - 3 };
  const bar = Math.max(at("pad-titlebar")?.bottom ?? 0, 0);
  return { left: 8, width: innerWidth - 16, top: bar + 4, height: Math.max(foot - bar - 7, 260) };
}

/**
 * The pad's board, and the last ball on it. `show` false (Basic Scoring, a
 * closed match, a pad that may not score) is the board as it always was.
 * @param {{ board: any, show: boolean, away?: boolean, log: any[], onPut: (id: string, stroke: any) => boolean }} p
 *   `board` PadBoard's own; `away`: a sheet has the screen
 */
export function LastBallBoard({ board, show, away = false, log, onPut }) {
  const inn = board.inn, balls = show ? ballsThisOver(inn) : [], n = balls.length;
  const [back, setBack] = useState(/** @type {number | null} */ (null));   // how many balls before the last is open; null, none is
  const [fresh, setFresh] = useState(/** @type {string | null} */ (null));   // what was just put right, in words
  const [shield, setShield] = useState(/** @type {any} */ (null));
  const root = useRef(/** @type {HTMLDivElement | null} */ (null)), key = useRef(/** @type {HTMLButtonElement | null} */ (null)), at = useRef(0);
  const [room, setRoom] = useState(/** @type {any} */ (null));
  const open = back != null && n > 0 && !away;
  useEffect(() => { if (back != null && !open) setBack(null); }, [back, open]);
  useEffect(() => { if (!fresh) return undefined; const t = setTimeout(() => setFresh(null), 2500); return () => clearTimeout(t); }, [fresh]);
  useEffect(() => { if (!shield) return undefined; const t = setTimeout(() => setShield(null), SHIELD_MS); return () => clearTimeout(t); }, [shield]);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const put = () => { const b = root.current?.querySelector('[data-testid="pad-board"]'); if (b) setRoom(roomUnder(/** @type {HTMLElement} */ (b))); };
    put(); addEventListener("resize", put);
    return () => removeEventListener("resize", put);
  }, [open]);

  const show1 = () => { if (n) { setFresh(null); setBack(0); } };
  const close = (/** @type {boolean} */ tapped = false) => {
    if (tapped && room) setShield(room);
    setBack(null); setRoom(null); key.current?.focus({ preventScroll: true });
  };
  useBack(BACK.SHEET, open ? 1 : 0, () => close());
  const older = open && back < n - 1 ? () => setBack(back + 1) : undefined, newer = open && back > 0 ? () => setBack(back - 1) : undefined;
  const swipe = useSwipe({ onDown: show && !open && !away ? show1 : undefined, onUp: open ? () => close() : undefined, onRight: older, onLeft: newer });
  if (!show) return <PadBoard {...board}/>;

  const last = balls[n - 1] ?? null, hand = last ? batHandOf(inn, last.strikerId) : "R", said = last && ballSaid(last, hand);
  return (
    <div ref={root} className="last-board" {...touching(swipe)}>
      <PadBoard {...board} lastBall={!said ? null : (
        <button ref={key} type="button" className="last-key pressBtn os-state" data-testid="last-ball" data-fresh={fresh ? "" : undefined} aria-expanded={open}
          aria-label={`Last ball: ${words(said)}. ${open ? "Put it away" : "See it large"}`}
          onClick={(e) => { if (e.detail && e.timeStamp - at.current < SHIELD_MS) return; at.current = e.timeStamp; if (open) close(); else show1(); }}>
          <SmallField ball={last} hand={hand}/><LastWords said={said}/>
        </button>)}/>
      <span className="sr-only" role="status" data-testid="last-ball-said">{fresh}</span>
      {open && room && <BallSheet key={last.id} inn={inn} log={log} balls={balls} k={n - 1 - back} room={room} older={older} newer={newer} onClose={() => close(true)}
        onEscape={() => close()} onPut={(id, stroke, now) => { if (!onPut(id, stroke)) return false; close(true); setFresh(`Put right: ${now}. The score is as it was.`); return true; }}/>}
      {shield && <div aria-hidden="true" data-testid="last-ball-shield" style={{ position: "fixed", zIndex: 22, ...shield }}/>}
    </div>
  );
}

/** One ball, large. What he has changed of the last ball is kept while he looks at another, until it is saved or put away. */
function BallSheet({ inn, log, balls, k, room, older, newer, onClose, onEscape, onPut }) {
  const n = balls.length, b = balls[k], hand = batHandOf(inn, b.strikerId), may = mayBe(b), why = whyOnlyShown(log, balls, k);
  const [draft, setDraft] = useState(() => saidOf(balls[n - 1])), [asks, setAsks] = useState("field"), [failed, setFailed] = useState(false);
  const panel = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);
  const change = !why && may, stroke = change ? strokeOf(b, draft) : null, changed = !!stroke && !sameStroke(stroke, strokeOf(b, saidOf(b)));
  const now = words(ballSaid(changed ? { ...b, ...stroke } : b, hand));
  const tell = (/** @type {any} */ next) => { setFailed(false); setDraft((d) => sayOfBall(b, d, next)); };
  const area = draft.point ?? (draft.nowhere ? NOWHERE : null);
  const onKeyDown = (/** @type {any} */ e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onEscape(); return; }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { (e.key === "ArrowLeft" ? older : newer)?.(); return; }
    if (e.key !== "Tab") return;
    const all = [.../** @type {HTMLElement} */ (panel.current).querySelectorAll("button:not([disabled])")], first = all[0], end = all[all.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); /** @type {HTMLElement} */ (end).focus(); }
    else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); /** @type {HTMLElement} */ (first).focus(); }
  };
  const quiet = { ...T.role.body, fontSize: "14px", lineHeight: 1.3, margin: 0, color: T.content.secondary };
  const turn = (/** @type {(() => void) | undefined} */ go, /** @type {string} */ testid, /** @type {string} */ say1, /** @type {string} */ face) => (
    <Key face={<span aria-hidden="true" style={{ fontSize: "26px", lineHeight: 1 }}>{face}</span>} say={say1} testid={testid} onClick={go} disabled={!go} style={go ? {} : { opacity: 0.35, cursor: "default" }}/>);
  return (
    <div ref={panel} className="last-sheet" role="dialog" aria-modal="true" aria-label={k === n - 1 ? "The last ball" : `Ball ${k + 1} of ${n}`} tabIndex={-1} data-testid="last-ball-sheet" data-ball={k + 1} data-change={change ? "" : undefined}
      onKeyDown={onKeyDown} style={room}>
      <div className="last-top">
        {turn(older, "last-ball-older", "The ball before", "‹")}
        <div style={{ minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: T.space.sm }}>
          <span style={{ background: T.board.face, color: T.board.figure, borderRadius: T.radius.pill, padding: "3px 6px", display: "inline-flex", flexShrink: 0 }}><Over marks={[boardBall(b)]} size="pad" label="This ball" testid="last-ball-chip"/></span>
          <span style={{ minWidth: 0, display: "grid", lineHeight: 1.2 }}>
            <strong data-testid="last-ball-which" style={{ fontFamily: T.type.body, fontSize: "16px", color: T.content.primary }}>{k === n - 1 ? "Last ball" : `Ball ${k + 1} of ${n}`}</strong>
            {may && <span data-testid="last-ball-runs" style={{ ...quiet, fontSize: "13px", lineHeight: 1.2 }}>{may.words}</span>}
          </span>
        </div>
        {turn(newer, "last-ball-newer", "The ball after", "›")}
        <Key face={<span aria-hidden="true" style={{ fontSize: "26px", lineHeight: 1 }}>×</span>} say="Put it away" testid="last-ball-close" onClick={onClose}/>
      </div>
      <p data-testid="last-ball-now" aria-live="polite" style={{ margin: 0, textAlign: "center", fontFamily: T.type.body, fontSize: "18px", lineHeight: 1.2, fontWeight: 700, color: T.content.primary }}>{now}</p>
      {change ? <>
        <div className="step-space"><div className="step-box">
          {asks === "shot" ? <ShotStep shot={draft.shot} onShot={(id) => tell({ shot: id })} not={may.leave ? [] : ["leave"]}/>
            : <FieldStep inn={inn} ball={b} may={may.met} met={draft.met} onMet={(id) => tell({ met: id })} area={area} onArea={may.place ? (p) => tell(p === NOWHERE ? { nowhere: true } : { point: p }) : null}
              ask={may.place ? "Draw or tap where it went" : "Past the bat: no place to give"}/>}
        </div></div>
        {failed && <p role="alert" style={quiet}>This ball can’t be put right now. Put it away and look again.</p>}
        <div className="last-foot">
          {[["field", "Field"], ["shot", "Shot"]].map(([id, face]) => (
            <Key key={id} face={face} testid={`last-ball-asks-${id}`} h="48px" pressed={asks === id} onClick={() => setAsks(id)}
              style={asks === id ? { background: T.content.primary, color: T.surface.canvas, border: `1px solid ${T.content.primary}`, fontWeight: 700 } : {}}/>))}
          <Key face="Save" say={changed ? `Save: ${now}` : "Save: nothing is changed"} testid="last-ball-save" h="48px" disabled={!changed}
            onClick={() => { if (!onPut(b.id, stroke, now)) setFailed(true); }} style={changed ? { background: D.grad, color: T.light.actionInk, border: "none", fontWeight: 700 } : { opacity: 0.45, cursor: "default" }}/>
        </div>
      </> : <>
        <div className="last-view"><div className="one-wheel">
          <WagonWheel bare ballLog={[b]} selSeg={b.theta != null ? b : null} batHand={hand} handFor={() => hand} viewMode="wagon" onViewMode={() => {}} hidden={none} onToggle={() => {}}/>
        </div></div>
        <p data-testid="last-ball-why" style={{ ...quiet, padding: `0 ${T.space.xs} 2px`, textAlign: "center" }}>{why}</p>
      </>}
    </div>
  );
}
