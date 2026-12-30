import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { batHandOf } from "@scrbrd/scoring";
import { T, inkOn, px } from "../design/tokens.js";
import { Figure, Over, StrikeBat, SubLine } from "../ui/board.jsx";
import { Icon } from "../ui/icons.jsx";
import { padPlace } from "./delivery.js";
import { placeWords } from "./field.js";
import { boardFromInnings } from "./boardData.js";
import { useSideName } from "./sideNames.js";
import { WagonWheel } from "./panels.jsx";
import { ALL_SHOTS_FLAT, CONTACTS, SHOT_ROWS } from "./shots.js";
import { EXTRAS, NB_DEFAULT, NB_FROM, NB_TYPES, extraCall, extraFace, extraOf, nbFreeHit, nbNotBoundary, runsWords, winsOnCall, winsOnCallWords } from "./extras.js";
import { BACK, useBack } from "./backStep.js";
import { useSwipe } from "./padSwipe.js";
import { TAP_GAP_MS, isSecondTap, landedAt } from "./tapGuard.js";

/**
 * THE PAD — step 2 of the redesign (DESIGN_DIRECTION §4).
 *
 * The score once, at the top, on the black board, pinned under the title bar
 * with the state in one line under it (usePinnedBoard); then the pad asks. By
 * default it asks one tap a ball, BASIC SCORING: the outcome alone (redesign
 * slice 3, asksOneTap). An innings declared full or standard, the menu's
 * switch and full capture (Pro) ask in three steps, Shot › Field › Runs, in
 * ONE SPACE THAT MOVES ON BY ITSELF (Kameel, 26 Dec 2026): a shot tapped
 * brings the field, a place tapped brings the runs, the runs score the ball
 * and bring the shots back. Three taps a ball. The strip over it says what was
 * chosen and goes to any step, so a missed shot or place never holds a ball
 * up. The board above it and the foot below it (the extras, Dot, the one
 * Undo) are the same on every step and never move; on a phone held upright
 * the pad is exactly the height the screen leaves it (`.one-pad`, ui.jsx), and
 * nothing scrolls.
 *
 * WHAT THIS FILE DOES NOT DO: decide what a tap records. Every key calls the
 * engine's own handlers (engine.jsx) with the values the pad passed before
 * the redesign — onCommitDetailed(type, value, shot, seg, zone), onWicketCtx,
 * onWide(runs), onNoBall(type, runs, whose), onUndo — so the events are the
 * ones the pad always emitted (extras.js; pad-feel.test.mjs proves it).
 *
 * THREE FACTS, ASKED APART (Kameel, 27 Dec 2026): the shot; how the bat met it
 * and where it went, on one step; the runs. A ball he hit for no run is the 0.
 * Dot, at the foot of every step, is a ball past the bat: with a shot in hand,
 * that shot, missed. Runs off a miss or a ball left are byes, off the pads leg
 * byes (runType), and the runs step says so.
 *
 * Floors (§3.2, §3.5): nothing read under 12px, nothing tapped under 44px.
 */

/**
 * The way back to the shell, named for where the scorer came from
 * (DESIGN_DIRECTION §2.1: "The pad: its own bar. Back, named for where he came
 * from"; slice 12b): "‹ Today", "‹ Matches", the menu's word for the page under
 * the pad, which the shell passes as `to` (App.jsx). In the pad's title bar it
 * is the first key, 44 tall and at least 44 wide, on one line; where the bar is
 * narrow the glyph goes and the word stays (`os-exit-glyph`, GLOBAL_CSS),
 * never a bare glyph. The screens round the pad have a bar of their own for it
 * (ExitBar): it never floats over anything (Kameel, 26 Dec 2026: it covered the
 * wordmark, then the team's name). One class either way (`os-exit-scorer`),
 * which the walks and GLOBAL_CSS know it by. Its accessible name starts with
 * the words it shows.
 * @param {{ onExit?: (() => void) | null, to?: string | null }} p
 */
export function ExitKey({ onExit, to = null }) {
  if (!onExit) return null;
  const words = to || "Back";
  return (
    <button type="button" className="os-exit-scorer pressBtn" onClick={onExit} data-testid="exit-scorer"
      aria-label={`${words}: leave the scorer`} title="Leave the scorer"
      style={{ position: "static", top: "auto", left: "auto", zIndex: "auto", flexShrink: 0,
        minWidth: px(T.floor.target), height: px(T.floor.target), padding: `0 ${T.space.sm}`, gap: T.space.xs,
        justifyContent: "center", borderRadius: T.radius.md, whiteSpace: "nowrap",
        background: "transparent", border: `1px solid ${T.line.normal}`, boxShadow: "none",
        backdropFilter: "none", WebkitBackdropFilter: "none", color: T.content.primary,
        fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, lineHeight: 1 }}>
      <span aria-hidden="true" className="os-exit-glyph" style={{ fontSize: "22px", fontWeight: 400 }}>‹</span>{words}
    </button>
  );
}

/** The bar over a screen that is not the pad: the way back at its start, then the screen's own words. It takes its height; nothing is under it. */
export function ExitBar({ onExit = null, to = null, back = null, children = null }) {
  if (!onExit && !back) return null;
  return (
    <header className="exit-bar" data-testid="exit-bar" style={{ position: "sticky", top: 0, zIndex: 100, display: "flex", alignItems: "center", gap: T.space.sm,
      minHeight: "52px", boxSizing: "border-box", padding: `3px ${T.space.sm}`, background: T.surface.base, borderBottom: `1px solid ${T.line.normal}` }}>
      {back ?? <ExitKey onExit={onExit} to={to}/>}
      {children && <div style={{ minWidth: 0 }}>{children}</div>}
    </header>
  );
}

/**
 * The board, fed from the fold. Every figure on it is the innings the log
 * replays to. The pad gets the partnership, the striker lit and the chips, and
 * NO insight: a line that changes by itself pulls the scorer's eye off the
 * ball (§10).
 *
 * THE MOMENT (a four, a six, a wicket, a milestone) is a flash on this board
 * and nowhere else (Kameel, 2026-09-26: the pad is built for speed and trust,
 * the scoreboard for emotion, and nothing on the pad may ever delay or cover
 * the next input). The board's frame takes the accent and the words sit in the
 * board's own space for FLASH_MS, then go; with reduced motion it is a cut.
 * The words reach a screen reader through the pad's polite live region
 * (engine.jsx, `pad-moment`), not through this.
 *
 * No last-wicket row on the pad (CRI-1.1): it is the Match Centre's and the
 * public page's, and the scorer recorded that wicket himself.
 *
 * `lastBall` is the key at the left of the over's row (lastBallSheet.jsx); null
 * keeps its height before there is a ball, so the first one moves nothing.
 */
export function PadBoard({ inn, match, target, lead = null, place = null, limit = null, flash = null, onFlashDone, lastBall = undefined }) {
  const nameSide = useSideName();
  const props = boardFromInnings(inn, { target, overs: inn?.overs ?? match?.overs ?? 20, lead });
  if (!props) return null;
  return (
    <div data-testid="pad-board" style={{ position: "relative" }}>
      {/* The batting side by its full name (sideNames.js); the innings keeps its key. */}
      <PadScore {...props} team={nameSide(props.team)} place={place} limit={limit} lastBall={lastBall}/>
      <BoardFlash event={flash} onDone={onFlashDone}/>
    </div>
  );
}

/**
 * The pad's drawing of the board: the same black board, figures, chips and
 * words as ui/board.jsx, set closer so the pad fits one screen, with which
 * innings it is and how many overs, said here and not again in the title bar.
 * Nothing on it is lost: the batters on the left, the bowler and the stand
 * across from them, his over on a row that is always there, so the first ball
 * of an over moves nothing.
 */
function PadScore({ team, total, wickets, overs, sub, state = null, batters = [], partnership, bowler, thisOver = [], toCome = 0, lastOver = null, place = null, limit = null, lastBall = undefined }) {
  const B = T.board, words = { fontFamily: T.type.body };
  const said = [team, `${total ?? 0} for ${wickets ?? 0}`, overs != null ? `${overs} overs` : null].filter(Boolean).join(", ");
  const marked = batters.some((b) => b.onStrike);
  // A figure keeps its brackets, so a line never breaks between them.
  const fig = (main, more) => <span style={{ whiteSpace: "nowrap" }}><Figure value={main}/>{more != null && <span style={{ color: B.dim }}> ({more})</span>}</span>;
  const [one, two] = batters;
  const over = <Over marks={thisOver} toCome={toCome} last={lastOver} size="pad"/>;
  const batter = (b) => b && (
    <span key={b.name} data-testid="board-batter" data-on-strike={b.onStrike ? "true" : undefined} data-out={b.out || undefined} style={{ color: !b.out && (!marked || b.onStrike) ? B.figure : B.dim }}>
      <StrikeBat on={!!b.onStrike} style={{ color: B.lime, marginRight: "3px" }}/>
      {b.onStrike && <span className="sr-only">on strike: </span>}
      {b.out && <span className="sr-only">out: </span>}
      <span style={words}>{b.name}</span> {fig(b.runs ?? 0, b.balls)}
    </span>
  );
  return (
    <section data-testid="board" aria-label={`Scoreboard: ${said}`} className="pad-score"
      style={{ background: B.face, color: B.figure, border: `1px solid ${B.rule}`, borderRadius: T.radius.lg, fontFamily: T.type.mono, fontVariantNumeric: "tabular-nums" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: `0 ${T.space.sm}` }}>
        <div style={{ minWidth: 0, flex: "1 1 6em" }}>
          <div style={{ ...T.role.label, lineHeight: 1.25, color: B.dim, overflowWrap: "anywhere" }}>{team}
            {place && <span data-testid="pad-innings" style={{ ...words, fontWeight: 400, letterSpacing: 0, textTransform: "none", whiteSpace: "nowrap" }}>{" "}· {place}</span>}</div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: T.space.sm }}>
            {overs != null && <span style={{ fontSize: "18px", lineHeight: 1.1 }}><Figure value={overs} testid="board-overs"/>{limit && <span data-testid="pad-limit" style={{ ...words, fontSize: "13px", color: B.dim }}> of {limit}</span>}</span>}
            {sub && <span data-testid="board-sub" style={{ ...words, fontSize: "13px", lineHeight: 1.25, color: B.dim }}><SubLine text={sub} state={state} size="14px"/></span>}
          </div>
        </div>
        <div className="pad-score-total" data-testid="board-total" style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
          <Figure value={total ?? 0} testid="board-runs"/><span style={{ color: B.dim }}>/</span><Figure value={wickets ?? 0} testid="board-wickets"/>
        </div>
      </div>
      <div className="pad-score-who" style={{ borderTop: `1px solid ${B.rule}` }}>
        {batter(one) ?? <span/>}
        <span data-testid={bowler ? "board-bowler" : undefined} data-resting={bowler?.resting || undefined} style={bowler?.resting ? { color: B.dim } : undefined}>{bowler && <><span style={words}>{bowler.name}</span> {fig(`${bowler.wickets ?? 0}/${bowler.runs ?? 0}`, bowler.overs)}</>}</span>
        {batter(two) ?? <span/>}
        <span data-testid={partnership ? "board-partnership" : undefined}>{partnership && <><span style={{ ...words, color: B.dim }}>Partnership</span> {fig(partnership.runs ?? 0, partnership.balls)}</>}</span>
      </div>
      {lastBall === undefined ? <div className="pad-score-over" data-testid="board-over">{over}</div>
        : <div className="pad-score-over" data-last="">{lastBall}<div className="pad-score-balls" data-testid="board-over">{over}</div></div>}
    </section>
  );
}

/**
 * The board pinned under the title bar (§3.4 Flow B 1; `.pad-pin` in ui.jsx).
 * The bar's height is measured, not assumed — the sides' names wrap and a
 * practice label adds a line — and handed to the pin as --pad-bar-h on the
 * layout `ref` returns.
 *
 * Focus is never left under the pinned board, or under the docked keys, on any
 * tab (WCAG 2.4.11): a control reached by the keyboard that either covers is
 * scrolled, by the least, clear of it. The browser's own focus scroll does not
 * see a sticky box as covering anything. A control tapped is never moved.
 */
export function usePinnedBoard() {
  // A callback ref: the pad's layout mounts after the toss and the setup
  // screens, long after the scorer itself, and goes when they come back.
  const [el, layout] = useState(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    if (!el || typeof document === "undefined") return undefined;
    const find = (id) => document.querySelector(`[data-testid="${id}"]`);
    const bar = find("pad-titlebar");
    const measure = () => el.style.setProperty("--pad-bar-h", `${bar instanceof HTMLElement ? bar.offsetHeight : 52}px`);
    const onFocus = (e) => {
      const t = e.target;
      if (!(t instanceof Element) || !el.contains(t) || !t.matches(":focus-visible")) return;
      if (t.closest('[data-testid="pad-pin"], [data-testid="pad-dock"], [role="dialog"]')) return;
      requestAnimationFrame(() => {
        if (!t.isConnected) return;
        const sticky = (n) => n instanceof HTMLElement && getComputedStyle(n).position === "sticky";
        const pin = find("pad-pin"), dock = find("pad-dock"), tabs = find("pad-tabs"), r = t.getBoundingClientRect();
        const top = (bar?.getBoundingClientRect().bottom ?? 0) + (sticky(pin) ? pin.offsetHeight : 0) + RING;
        const floor = (sticky(dock) ? dock.getBoundingClientRect().top : tabs?.getBoundingClientRect().top ?? innerHeight) - RING;
        const dy = r.top < top ? r.top - top : r.bottom > floor ? Math.min(r.bottom - floor, r.top - top) : 0;
        if (Math.abs(dy) >= 1) scrollBy({ top: dy, behavior: "instant" });
      });
    };
    measure();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (bar) ro?.observe(bar);
    addEventListener("resize", measure);
    document.addEventListener("focusin", onFocus);
    return () => { ro?.disconnect(); removeEventListener("resize", measure); document.removeEventListener("focusin", onFocus); };
  }, [el]);
  return layout;
}

/** How long the moment stays on the board. */
export const FLASH_MS = 600;

/**
 * The moment, inside the board's box: its frame in lime (the accent that
 * means "the ball just recorded", §3.7) and its words in the board's top
 * corner. `pointer-events: none`, and never larger than the board.
 */
export function BoardFlash({ event, onDone }) {
  useEffect(() => {
    if (!event) return undefined;
    const t = setTimeout(() => onDone?.(), FLASH_MS);
    return () => clearTimeout(t);
    // One flash per event; a queued one (SIX then FIFTY) arrives as a new object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);
  if (!event?.label) return null;
  const B = T.board;
  const labelStyle = { ...T.role.label, fontSize: "16px", lineHeight: 1.2, letterSpacing: "0.08em", color: B.lime, whiteSpace: "nowrap" };
  const chip = { background: B.face, padding: `2px ${T.space.sm}`, borderRadius: T.radius.sm };
  return (
    <div data-testid="board-flash" aria-hidden="true" className="os-board-flash"
      style={{ position: "absolute", inset: 0, pointerEvents: "none", borderRadius: T.radius.lg,
        boxShadow: `inset 0 0 0 3px ${B.lime}`, display: "flex", alignItems: "flex-start", justifyContent: "flex-start",
        padding: `${T.space.xs} ${T.space.sm}` }}>
      {event.badge === "pin" ? (
        // An achievement (Recognition R2, spec §13): the milestone pin, in the
        // flash's one colour, dashed while tentative, with its word beside it.
        <span data-testid="board-flash-achievement" style={{ ...chip, display: "inline-flex", alignItems: "center", gap: T.space.xs, color: B.lime }}>
          <MilestonePin tentative={event.tentative === true}/>
          <span data-testid="board-flash-label" style={labelStyle}>{event.label}</span>
          {event.tentative === true && (
            <span data-testid="board-flash-tentative" style={{ ...T.role.label, fontSize: "12px", lineHeight: 1.2, letterSpacing: "0.04em",
              color: B.lime, whiteSpace: "nowrap" }}>Tentative</span>
          )}
        </span>
      ) : (
        <span data-testid="board-flash-label" style={{ ...labelStyle, ...chip }}>
          {event.label}
        </span>
      )}
    </div>
  );
}

/**
 * The milestone pin (spec §13's badge for an achievement): monochrome, drawn
 * in the text's colour, its ring dashed while the milestone is tentative and
 * solid once confirmed. Always beside its words; never alone.
 */
export function MilestonePin({ tentative = true, size = 18 }) {
  return (
    <svg data-testid="badge-pin" data-tentative={tentative ? "true" : "false"} width={size} height={size} viewBox="0 0 18 18"
      aria-hidden="true" focusable="false" style={{ flexShrink: 0, display: "block" }}>
      <circle cx="9" cy="9" r="8" fill="none" stroke="currentColor" strokeWidth="1.25" strokeDasharray={tentative ? "2.5 2" : undefined}/>
      <path d="M9 4.25a3 3 0 0 1 3 3c0 2.25-3 5.75-3 5.75s-3-3.5-3-5.75a3 3 0 0 1 3-3z" fill="none" stroke="currentColor"
        strokeWidth="1.25" strokeLinejoin="round"/>
      <circle cx="9" cy="7.25" r="1" fill="currentColor"/>
    </svg>
  );
}

// ── Keys ─────────────────────────────────────────────────────────
// Styles are functions: a token is read when the key draws, never at import.

const keyBase = (h) => ({
  minHeight: h, minWidth: px(T.floor.target), borderRadius: T.radius.md, cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center", gap: T.space.xs,
  padding: `${T.space.xs} ${T.space.xs}`, textAlign: "center", lineHeight: 1.15,
  fontFamily: T.type.body, fontSize: "16px", fontWeight: 500,
  color: T.content.primary, background: T.surface.raised, border: `1px solid ${T.line.strong}`,
  boxShadow: T.elevation.sm,
});

/** Between one row of the pad's keys and the next: 8, and 4 on a small phone upright (`--pad-row-gap`, ui.jsx). */
const rowGap = () => `var(--pad-row-gap, ${T.space.sm})`;

/** A key's edge: its own colour, mixed half into the key. Light enough to group the keys, never to shout (Kameel, 27 Dec 2026). */
const edge = (c) => `1px solid color-mix(in srgb, ${T.key[c]} 50%, ${T.surface.raised})`;
/** A key that is on: its colour whole, and the ink that reads on it. */
const lit = (c) => ({ background: T.key[c], color: T.key.on, border: `1px solid ${T.key[c]}` });

/**
 * The press (Kameel, 27 Dec 2026: "it should animate to a different color"):
 * the key's colour blooms from the finger and its words flip (`.pad-key`,
 * ui.jsx). NOTHING WAITS for it. What was pressed is recorded and the step has
 * moved on by the time the finger is up; a copy of the key fades where it was,
 * takes no taps and is hidden from a screen reader.
 */
const bloomAt = (e) => {
  const k = e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest(".pad-key")) : null;
  if (!k) return;
  const r = k.getBoundingClientRect();
  k.style.setProperty("--x", `${e.clientX - r.left}px`); k.style.setProperty("--y", `${e.clientY - r.top}px`);
  if (!(/** @type {HTMLButtonElement} */ (k).disabled)) k.dataset.down = "";
};
/** Lifted, gone elsewhere, or read as something else: no key looks held. */
const bloomOff = (/** @type {{currentTarget: Element}} */ e) => { for (const k of e.currentTarget.querySelectorAll("[data-down]")) k.removeAttribute("data-down"); };
/** The pad's root: the press, and with it the swipes, each reading the touch before a key does. @param {ReturnType<typeof useSwipe>} [w] */
export const touching = (w) => (w ? { onPointerDownCapture: (e) => { w.onPointerDown(e); bloomAt(e); }, onPointerMoveCapture: w.onPointerMove, onPointerUpCapture: (e) => { bloomOff(e); w.onPointerUp(e); },
  onPointerCancelCapture: (e) => { bloomOff(e); w.onPointerCancel(); }, onClickCapture: w.onClick, onPointerLeave: bloomOff } : PRESS);
const PRESS = { onPointerDownCapture: bloomAt, onPointerUpCapture: bloomOff, onPointerCancelCapture: bloomOff, onPointerLeave: bloomOff };
const FADE_MS = 300;
function fade(k) {
  const pad = k?.closest?.(".one-pad, .basic-pad");
  if (!pad || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = k.getBoundingClientRect(), a = pad.getBoundingClientRect(), n = /** @type {HTMLElement} */ (k.cloneNode(true));
  for (const el of [n, ...n.querySelectorAll("[data-testid]")]) el.removeAttribute("data-testid");
  n.removeAttribute("data-down"); n.setAttribute("aria-hidden", "true"); n.tabIndex = -1; n.classList.add("pad-ghost");
  Object.assign(n.style, { position: "absolute", left: `${r.left - a.left}px`, top: `${r.top - a.top}px`, width: `${r.width}px`, height: `${r.height}px`, minHeight: "0", margin: "0" });
  pad.append(n); setTimeout(() => n.remove(), FADE_MS + 20);
}

/** One key. `say` is its name when the face is a figure or a mark; `c` its colour (T.key), if it has one. */
export function Key({ face, say, onClick, h = px(T.floor.target), style, testid, pressed, disabled, c = null }) {
  return (
    <button type="button" onClick={(e) => { fade(e?.currentTarget); onClick?.(e); }} disabled={disabled} className="pressBtn os-state pad-key" data-testid={testid} data-colour={c ?? undefined}
      aria-label={say} aria-pressed={pressed} style={{ ...keyBase(h), ...(c ? { "--c": T.key[c], border: edge(c) } : {}), ...style }}>
      {face}
    </button>
  );
}

// ── The steps: Shot › Field › Runs ──────────────────────────────

const EMPTY = new Set();
/** "It went nowhere", and "it went through": answered, not skipped. What each records (delivery.js padPlace) is read with the shot in hand when the ball is. */
export const NOWHERE = Object.freeze({ nowhere: true });
const THROUGH = Object.freeze({ through: true });
export const STEP = Object.freeze({ SHOT: 1, FIELD: 2, RUNS: 3 });

/** The strip over the space: where the scorer is, what he chose, and the way to any step. */
function StepStrip({ step, values, family = null, onStep, pro }) {
  const key = (now) => ({ minHeight: px(T.floor.target), minWidth: 0, padding: "2px 6px", borderRadius: T.radius.md, cursor: "pointer", overflow: "hidden",
    fontFamily: T.type.body, lineHeight: 1.2, textAlign: "center",
    background: now ? T.light.action : "transparent", color: now ? T.light.actionInk : T.content.primary, border: `1px solid ${now ? T.light.actionEdge : T.line.normal}` });
  return (
    <div className="step-strip" data-testid="pad-steps" style={{ gridTemplateColumns: `repeat(3,minmax(0,1fr))${pro ? " 50px 50px" : ""}` }}>
      {["Shot", "Field", "Runs"].map((name, k) => {
        const n = k + 1, now = step === n, said = values[k];
        // The shot's tab wears its family's colour, so what he chose is seen as well as read.
        const worn = k === 0 && said && !now && family ? { border: edge(family), background: `color-mix(in srgb, ${T.key[family]} 12%, ${T.surface.raised})` } : null;
        return (
          <button key={name} type="button" className="pressBtn os-state" data-testid={`step-${n}`} aria-current={now ? "step" : undefined} onClick={() => onStep(n)}
            aria-label={`Step ${n} of 3, ${name}${said ? `: ${said}. Change it` : now ? "" : ": go to it"}`} style={{ ...key(now), ...worn }}>
            {said && !now
              ? <span data-testid={`step-${n}-value`} className="step-value">{said}</span>
              : <span style={{ fontSize: "16px", fontWeight: now ? 700 : 500, color: now ? T.light.actionInk : T.content.secondary }}>{name}</span>}
          </button>
        );
      })}
      {pro && (
        <button type="button" className="pressBtn os-state" data-testid="pad-approach" onClick={() => pro.onApproach(pro.approach === "Over the wicket" ? "Around the wicket" : "Over the wicket")}
          aria-label={`Bowler ${pro.approach ? pro.approach.toLowerCase() : "over or around the wicket, not said"}. Change it`}
          style={{ ...key(false), padding: 0, fontSize: "13px", fontWeight: 600, ...(pro.approach ? {} : { borderStyle: "dashed", color: T.content.secondary }) }}>
          {pro.approach === "Over the wicket" ? "Over" : pro.approach === "Around the wicket" ? "Round" : "Over / round"}
        </button>
      )}
      {pro && <button type="button" className="pressBtn os-state" data-testid="pad-more" onClick={pro.onMore} aria-label="More: the bowler, the order, penalty runs and the cards"
        style={{ ...key(false), padding: 0, fontSize: "14px", fontWeight: 600 }}>More</button>}
    </div>
  );
}

/** Larger letters: a word too wide for its key is set narrower, never cut, never smaller. Measured before it is painted. */
function useSqueeze(ref, foot = false) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el?.closest(".pad-page")) return undefined;
    const fit = () => {
      // Where not every shot fits (320 wide), the strokes are the ones in view; the rest are a scroll up.
      if (foot && el.parentElement) el.parentElement.scrollTop = el.parentElement.scrollHeight;
      el.style.removeProperty("--squeeze");
      const word = document.createRange();
      const fits = Math.min(...[...el.querySelectorAll(".shot-word")].map((w) => { word.selectNodeContents(w); return (w.clientWidth - 5) / word.getBoundingClientRect().width; }));
      if (fits < 1) el.style.setProperty("--squeeze", String(Math.max(0.72, fits)));
    };
    fit();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    ro?.observe(el); if (el.parentElement) ro?.observe(el.parentElement); document.fonts?.addEventListener?.("loadingdone", fit);
    return () => { ro?.disconnect(); document.fonts?.removeEventListener?.("loadingdone", fit); };
  }, [ref, foot]);
}

/** Step 1. `not`: shots this ball cannot have been (the last ball put right). @param {{shot: string | null, onShot: (id: string) => void, not?: string[]}} p */
export function ShotStep({ shot, onShot, not = [] }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  useSqueeze(ref, true);
  const of = (id) => ALL_SHOTS_FLAT.find((s) => s.id === id);
  return (
    <div ref={ref} className="step-shots" data-testid="pad-shots">
      <p className="shots-legend" aria-hidden="true">
        {[["big", "Sweeps and big hits"], ["def", "Defended or left"], ["stroke", "Strokes"]].map(([c, words]) => (
          <span key={c}><i style={{ borderColor: T.key[c] }}/>{words}</span>
        ))}
      </p>
      <div>
        {SHOT_ROWS.flat().map(of).map((s) => (
          <Key key={s.id} c={s.family} face={<span className="shot-word">{s.label}</span>} testid={`shot-${s.id}`} pressed={shot === s.id} disabled={not.includes(s.id)} onClick={() => onShot(s.id)}
            style={{ fontWeight: 600, lineHeight: 1.1, padding: 0, minWidth: 0, ...(shot === s.id ? lit(s.family) : {}), ...(not.includes(s.id) ? { opacity: 0.35, cursor: "default" } : {}) }}/>
        ))}
      </div>
    </div>
  );
}

/**
 * Step 2. Where the ball went is a POINT, not a sector (SCRBRD-101): one tap
 * on the field, no snapping, through placementFromTap(). The field is laid out
 * for the striker's hand (OFF and LEG follow him), and the position is named,
 * in the engine's words, while the finger is down; the strip keeps it after.
 *
 * How the bat met it is beside the field: an edge, then where it went; missed,
 * which went through; the pads or body. None chosen is a clean hit, and the
 * line over the field asks it so.
 *
 * The last ball put right is this step as well: `ball`, whose hand the field is
 * laid out for and whose own place is all it draws; `may`, how the bat can have
 * met it (every other key's place is kept, empty); `onArea` null, no place to
 * give; and `ask`, the line over
 * the field while nothing is being drawn: the sheet says the place itself.
 */
export function FieldStep({ inn, area, onArea, met, onMet, ball = null, may = null, ask = null }) {
  const [preview, setPreview] = useState(null);
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  useSqueeze(ref);
  const placed = area?.theta != null ? area : null;
  // On the pitch itself nothing is chosen: a finger brought back there takes the line away.
  const onPitch = (p) => p?.theta != null && p.radius < 0.09;
  const words = preview ? (onPitch(preview) ? "Lift here to choose nothing" : placeWords(preview)) : placed && !ask ? placeWords(placed) : null;
  const how = CONTACTS.find((c) => c.id === met);
  const hand = ball ? batHandOf(inn, ball.strikerId) : batHandOf(inn);
  const side = (/** @type {string[]} */ ids) => ids.map((id) => {
    if (may && !may.includes(id)) return <span key={id}/>;
    const c = /** @type {{id: string, label: string}} */ (CONTACTS.find((x) => x.id === id));
    return <Key key={id} c="met" face={id === "body" ? <span>Pad or<br/>body</span> : <span className="shot-word">{c.label}</span>} testid={`met-${id}`} pressed={met === id} onClick={() => onMet(id)}
      style={{ fontSize: "14px", lineHeight: 1.15, padding: 0, minWidth: 0, ...(met === id ? lit("met") : {}) }}/>;
  });
  return (
    <div ref={ref} className="step-field" data-testid="area-field">
      <p data-testid="area-prompt" aria-live="polite" className={words ? "field-say" : "field-say field-ask"}>
        {words ?? ask ?? `${how ? `Off the ${how.label.toLowerCase()}: draw` : "Hit it clean? Draw"} or tap where it went`}</p>
      <div className="field-row">
        <div className="field-side" role="group" aria-label="Off an edge">{side(["outside_edge", "inside_edge", "top_edge"])}</div>
        <div className="one-wheel">
          <WagonWheel bare ballLog={ball ? [ball] : inn.ballLog} selSeg={placed} onPlace={(p) => { setPreview(null); if (!onPitch(p)) onArea(p); }} {...(onArea ? null : { onPlace: undefined })} onPlacing={setPreview}
            batHand={hand} handFor={(b) => batHandOf(inn, b.strikerId)} viewMode="wagon" onViewMode={() => {}} hidden={EMPTY} onToggle={() => {}}/>
        </div>
        <div className="field-side" role="group" aria-label="Not off the bat, or nowhere">{side(["beat", "body"])}
          {onArea && <Key face={<span className="shot-word">Didn’t travel</span>} testid="area-none" pressed={area === NOWHERE} say="Didn’t travel: it stopped where he played it" onClick={() => onArea(NOWHERE)}
            style={{ fontSize: "14px", lineHeight: 1.15, padding: 0, minWidth: 0, ...(area === NOWHERE ? { background: T.light.action, color: T.light.actionInk, fontWeight: 700 } : {}) }}/>}
        </div>
      </div>
    </div>
  );
}

/**
 * What the pad hands the engine's onCommitDetailed for a ball: the area goes
 * WHOLE — the point placementFromTap() built, or why there is none, with how the bat met it (delivery.js padPlace()) — exactly as
 * the Pro hub hands its point to commitBall, so the two wheels record one
 * event (apps/web/test/pad-point.test.mjs). No area (Basic Scoring, or the
 * one-tap dot) is no placement, and the engine says why as it always has.
 */
export const padCommit = (type, value, shot, area) => [type, value, shot, area?.seg ?? null, area?.zone ?? null, area ?? undefined];

// ── Step 3, and the whole of Basic Scoring: the runs ──

const COLOUR = { 1: "one", 2: "two", 3: "three", 4: "four", 5: "four", 6: "six" };
const RUNS = [
  { v: 0, say: "No run: he hit it" },
  { v: 1, say: "One run" },
  { v: 2, say: "Two runs" },
  { v: 3, say: "Three runs" },
  { v: 4, say: "Four, boundary" },
  { v: 5, say: "Five runs" },
  { v: 6, say: "Six, maximum" },
];
const runKey = (r, onRun, h, style) => (
  <Key key={r.v} c={COLOUR[r.v] ?? null} face={String(r.v)} say={r.say} testid={`run-${r.v}`} h={h} onClick={(e) => onRun(r.v, e?.nativeEvent)}
    style={{ ...T.role.figure.lg, fontSize: "28px", ...style }}/>
);

/**
 * The runs, as large as the space allows: Basic Scoring's whole pad, and the
 * third step of the others. The one, with the Dot in the foot under it, is the
 * biggest (SCRBRD-100 item 1: the commonest balls in the game). No run has
 * two keys, for two things: the 0 here, he hit it; Dot, in the foot, it went
 * past him (Kameel, 27 Dec 2026). The wicket is at the far corner, no bigger
 * than a run and clear of them. A five is full capture's (Pro), as it always
 * was; elsewhere it is the menu's "Runs, not a boundary".
 */
function RunKeys({ onRun, onWicket, five = false, note = null }) {
  const of = (v, size) => runKey(RUNS.find((r) => r.v === v), onRun, px(T.floor.target), { fontSize: size, minHeight: "56px", padding: 0, minWidth: 0 });
  return (
    <div data-testid="pad-runs" role="group" aria-label="Runs" className="basic-runs">
      {note && <p data-testid="runs-note" style={{ ...T.role.body, fontSize: "14px", lineHeight: 1.25, margin: 0, color: T.content.secondary }}>{note}</p>}
      <div style={{ gridTemplateColumns: `repeat(${five ? 4 : 3},minmax(0,1fr))` }}>{of(4, "36px")}{five && of(5, "36px")}{of(6, "36px")}
        {/* The wicket's own colour, T.run.wicket — the board's W chip — not
            critical: a wicket is not an error ("State, never sport", tokens.js). */}
        <Key face={<><Icon name="bails-off"/> Wicket</>} say="Wicket" testid="key-wicket" h="56px" onClick={onWicket}
          style={{ background: T.run.wicket, color: inkOn(T.run.wicket), border: `1px solid ${T.run.wicket}`, fontSize: "16px", fontWeight: 700, marginLeft: "14px", padding: 0, minWidth: 0,
            ...(five ? { flexDirection: "column", gap: "2px", fontSize: "15px" } : {}) }}/>
      </div>
      <div>{of(0, "36px")}{of(1, "44px")}{of(2, "36px")}{of(3, "36px")}</div>
    </div>
  );
}

// ── An extra's second tap: the runs (SCRBRD-100 item 3) ─────────

const segment = (on) => ({ minHeight: px(T.floor.target), padding: `0 ${T.space.xs}`, fontSize: "16px",
  ...(on ? { background: T.light.action, color: T.light.actionInk, border: `1px solid ${T.light.actionEdge}`, fontWeight: 600 } : {}) });

/**
 * The runs of the extra whose kind was just tapped, in the pad's own space:
 * right above the strip, over the phase keys it does not need (the strip
 * draws it, so it follows the strip wherever a small phone docks it). The
 * likely runs are marked and focused; a tap on any runs key records. The no-ball also
 * asks its type — a front-foot no-ball is a free hit (the fold's rule) — and whose the
 * runs are, each already on its commonest answer, as the no-ball sheet asked.
 */
function ExtraRuns({ kind, onRuns, onCancel, fourth = false, freeHits = true, wicketable = false, wins = false }) {
  const x = extraOf(kind);
  const [nb, setNb] = useState(NB_DEFAULT);
  // And a wicket? (Law 22.9, 21.17): off by default, so a runs key records
  // in one tap as it always did; on, the runs key moves on to the wicket
  // sheet, which offers only the ways out the Law allows off this extra.
  const [wicket, setWicket] = useState(false);
  const over = wins && (kind === "Wd" || kind === "Nb");   // the call itself wins it
  const canWicket = wicketable && !over && (kind === "Wd" || kind === "Nb");
  const likelyRef = useRef(null);
  useEffect(() => { try { likelyRef.current?.focus({ preventScroll: true }); } catch { /* focus is a courtesy */ } }, [kind]);
  if (!x) return null;
  const isNb = kind === "Nb";
  const question = isNb ? "No ball: any runs as well?" : kind === "Wd" ? "Wide: did they run as well?" : `${x.label}s: how many?`;
  return (
    <div role="group" aria-label={question} data-testid="extra-panel" data-kind={kind}
      style={{ display: "grid", gap: T.space.sm, background: T.surface.canvas }}>
      <div style={{ display: "flex", alignItems: "center", gap: T.space.sm }}>
        <h3 style={{ ...T.role.title.md, fontSize: "18px", flex: 1, minWidth: 0, margin: 0, color: T.content.primary }}>{question}</h3>
        {canWicket && (
          <Key face={<><Icon name="bails-off"/> Wicket</>} testid="extra-wicket" pressed={wicket} onClick={() => setWicket((w) => !w)}
            say={kind === "Wd" ? "Wicket off this wide" : "Wicket off this no ball"}
            style={{ padding: `0 ${T.space.md}`, flexShrink: 0,
              ...(wicket ? { background: T.run.wicket, color: inkOn(T.run.wicket), border: `1px solid ${T.run.wicket}`, fontWeight: 600 } : {}) }}/>
        )}
        <Key face="Cancel" testid="extra-cancel" onClick={onCancel} style={{ padding: `0 ${T.space.md}`, flexShrink: 0 }}/>
      </div>
      {isNb && (
        <>
          <div role="radiogroup" aria-label="Which no ball?" data-testid="nb-type"
            style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: T.space.xs }}>
            {NB_TYPES.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={nb.type === t.id} data-testid={`nb-type-${t.id}`}
                className="pressBtn os-state" onClick={() => setNb((p) => ({ ...p, type: t.id }))}
                style={{ ...keyBase(px(T.floor.target)), ...segment(nb.type === t.id) }}>{t.label}</button>
            ))}
          </div>
          {/* Whose runs, and — off the bat — whether a four or six reached the
              rope (RECOGNITION R12, P8), on ONE row: the panel opens over the
              pad's keys and never over the board (smoke-a11y), so the toggle
              takes the row's last quarter rather than a row of its own. One
              tap says "all run": the runs are the batter's with no four or
              six. Untouched, a four or six off the bat is a boundary, as the
              run keys' are. Byes are never a batter's boundary, so it is not
              offered for them. 14px here, so "Off the bat" in a quarter less
              stays one 44px key. */}
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,3fr) minmax(0,1fr)", gap: T.space.xs }}>
            <div role="radiogroup" aria-label="Whose runs?" data-testid="nb-runs-from"
              style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: T.space.xs }}>
              {NB_FROM.map((f) => (
                <button key={f.label} type="button" role="radio" aria-checked={nb.from === f.id} data-testid={`nb-runs-${f.id ?? "bat"}`}
                  className="pressBtn os-state" onClick={() => setNb((p) => ({ ...p, from: f.id }))}
                  style={{ ...keyBase(px(T.floor.target)), ...segment(nb.from === f.id), fontSize: "14px" }}>{f.label}</button>
              ))}
            </div>
            {nb.from == null ? (
              <button type="button" aria-pressed={nb.notBoundary === true} data-testid="nb-not-boundary" aria-label="All run, not a boundary"
                className="pressBtn os-state" onClick={() => setNb((p) => ({ ...p, notBoundary: !p.notBoundary }))}
                style={{ ...keyBase(px(T.floor.target)), ...segment(nb.notBoundary === true), fontSize: "14px" }}>All run</button>
            ) : <span aria-hidden="true"/>}
          </div>
          {/* No free hit in a declaration or timed match (the fold's
              inn.freeHits, from the fixture's format; SCRBRD-113). */}
          {freeHits && nbFreeHit(nb.type) && (
            <p data-testid="nb-free-hit" style={{ ...T.role.body, fontSize: "14px", lineHeight: 1.3, margin: 0, color: T.content.secondary }}>
              Free hit on the next ball.
            </p>
          )}
        </>
      )}
      {/* The Laws' 4th Edition (a match from 1 October 2026, SCRBRD-113):
          a bouncer over head height is a wide, not a no ball. */}
      {fourth && (kind === "Wd" || kind === "Nb") && (
        <p data-testid="extra-head-height" style={{ ...T.role.body, fontSize: "14px", lineHeight: 1.3, margin: 0, color: T.content.secondary }}>
          A bouncer over head height is a wide.
        </p>
      )}
      {over && <p data-testid="extra-wins" style={{ ...T.role.body, fontSize: "14px", lineHeight: 1.3, margin: 0, color: T.content.primary }}>{winsOnCallWords(kind)}</p>}
      {/* The no-ball's seven keys (0–6) on one row on a 360px phone: at the
          usual gap they wrap to two, and with the 4th Edition's line above
          them the panel rose over the board. Each key keeps its 44px. */}
      <div data-testid="extra-runs" style={{ display: "grid", gridTemplateColumns: `repeat(auto-fit,minmax(${px(T.floor.target)},1fr))`,
        gap: x.runs.length > 6 ? "2px" : T.space.xs }}>
        {(over ? [0] : x.runs).map((n) => {
          const likely = n === x.likely, face = extraFace(kind, n);
          return (
            <button key={n} ref={likely ? likelyRef : undefined} type="button" data-testid={`extra-run-${n}`} data-likely={likely || undefined}
              aria-label={`${runsWords(kind, n)}${isNb && nbNotBoundary(nb, n) ? ", not a boundary" : ""}${wicket ? ", then the wicket" : likely ? " (the usual)" : ""}`}
              className="pressBtn os-state" onClick={() => onRuns(n, nb, wicket)}
              style={{ ...keyBase("56px"), ...T.role.figure.md, fontSize: "24px",
                ...(likely ? { background: T.light.action, color: T.light.actionInk, border: `2px solid ${T.light.actionEdge}` } : {}) }}>
              {/* The call is a run already: the key says what the score goes up by, and the runs taken under it. */}
              {face ? <span style={{ display: "grid", lineHeight: 1.05 }}>{face.adds}<span style={{ ...T.role.body, fontSize: "12px", lineHeight: 1.2, whiteSpace: "nowrap" }}>{face.off}</span></span> : n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── The strip: on every phase, and under Basic Scoring ──────────

/**
 * The foot: two rows, the same in every way of scoring and on every step — the
 * four extras' kinds (SCRBRD-100 item 3), then Dot, with the wide the ball a
 * scorer records most, and Undo, the pad's ONE undo, which says what it will
 * take back (item 5): the last thing chosen for this ball, else the last thing
 * in the book.
 */
function Strip({ extra, onExtra, onDot, onUndo, undoWhat, midBall = null, panel = null }) {
  const label = midBall ? `Undo: ${midBall}` : undoWhat ? `Undo: ${undoWhat}` : "Undo: nothing to undo";
  return (
    <div data-testid="pad-strip" className="pad-strip">
      {/* An extra's runs sit on the strip's top edge, over the keys above
          it: the strip never moves, docked or in its place. */}
      {panel && <div style={{ position: "absolute", left: 0, right: 0, bottom: `calc(100% + ${T.space.sm})` }}>{panel}</div>}
      <div data-testid="pad-extras" role="group" aria-label="Extras"
        style={{ display: "grid", gridTemplateColumns: `repeat(4,minmax(0,1fr))`, gap: rowGap() }}>
        {EXTRAS.map((x) => (
          <Key key={x.kind} c="extra" face={x.label} say={x.label} h="var(--pad-key-h,48px)" pressed={extra === x.kind}
            testid={{ Wd: "key-wide", Nb: "key-noball", B: "key-byes", LB: "key-legbyes" }[x.kind]}
            onClick={() => onExtra(x.kind)}
            style={{ ...(extra === x.kind ? { ...lit("extra"), fontWeight: 600 } : {}) }}/>
        ))}
      </div>
      {/* No Undo on a match that has closed (padClosed.jsx): Dot takes the row. */}
      <div className="pad-strip-last" style={{ gridTemplateColumns: onUndo ? "1fr 1fr" : "1fr" }}>
        <Key face={<span style={{ display: "grid", lineHeight: 1.15 }}><span><span aria-hidden="true">·</span> Dot</span>
          <span style={{ fontSize: "12px", fontWeight: 400, color: "inherit" }}>missed or left</span></span>} say="Dot ball, missed or left" testid="key-dot" h="var(--pad-dot-h,56px)" onClick={onDot}
          style={{ fontSize: "17px", fontWeight: 600 }}/>
        {onUndo && <Key testid="key-undo" h="var(--pad-dot-h,56px)" onClick={onUndo} say={label} style={{ justifyContent: "flex-start", padding: "0 8px" }}
          face={<>
            <Icon name="undo-2"/>
            {/* Two lines, always: the word, then what it takes back on one line. A long name ends in an ellipsis rather
                than break in the middle; the whole of it is in the key's name, and nothing grows under the thumb. */}
            <span style={{ minWidth: 0, flex: 1, display: "grid", textAlign: "left", lineHeight: 1.2 }}>
              <span style={{ fontSize: "14px", fontWeight: 600 }}>Undo</span>
              <span data-testid="key-undo-what" style={{ fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {midBall ?? undoWhat ?? "nothing"}
              </span>
            </span>
          </>}/>}
      </div>
    </div>
  );
}

/** Clear space kept round a control the keyboard reaches, from the pinned board and the docked keys. */
const RING = 8;

/**
 * The title bar where the phone's text is large, or the phone small: the match goes under the keys, on a line of its
 * own the width of the screen, where that is the shorter bar, or where beside them its words would be cut in pieces.
 * Found by measuring, each time the pad is drawn and when the screen or its letters change (`data-two`, ui.jsx).
 * @returns {import("react").RefObject<HTMLElement | null>}
 */
export function useTitleRow() {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  const fit = useRef(() => {
    const bar = ref.current, title = /** @type {HTMLElement | null | undefined} */ (bar?.querySelector("[data-title]"));
    if (!bar || !title) return;
    bar.removeAttribute("data-two");
    const cut = title.scrollWidth > title.clientWidth + 1 || bar.scrollWidth > bar.clientWidth + 1, one = bar.offsetHeight;
    bar.setAttribute("data-two", "");
    if (!cut && bar.offsetHeight >= one) bar.removeAttribute("data-two");
  }).current;
  useLayoutEffect(() => fit());
  useEffect(() => {
    addEventListener("resize", fit); document.fonts?.addEventListener?.("loadingdone", fit);
    return () => { removeEventListener("resize", fit); document.fonts?.removeEventListener?.("loadingdone", fit); };
  }, [fit]);
  return ref;
}

/**
 * Whether the pad asks one tap a ball (Basic Scoring) or the shot and the place too.
 *
 * RUNS FIRST (DESIGN_DIRECTION §3.4 Flow B; Kameel, question 1, answered as
 * recommended on 18–19 Nov 2026): a school fixture is scored one tap a ball.
 * The shot and where it went are asked only where someone asked for them:
 * an innings DECLARED full or standard (the setup screen, the openers sheet,
 * the innings break) opens on the shots and the field, and the pad's menu switches
 * either way for this innings on this device (`choice`, which never writes
 * a declaration: see engine.jsx). An innings that declared nothing, or
 * declared quick, opens on one tap.
 *
 * It decides how the pad ASKS, never what a ball records: a one-tap ball is
 * the call Basic Scoring always made (no shot, no placement, profile quick),
 * and a ball with its shot and place the call it always was.
 *
 * @param {string | null | undefined} declared  the innings' declaredProfile (the fold's)
 * @param {boolean | null | undefined} [choice] the menu's switch for this innings, if flipped
 */
export const asksOneTap = (declared, choice = null) =>
  choice != null ? !!choice : !(declared === "full" || declared === "standard");

/** How long the held tap is offered. Long enough to read and reach, not so long it is taken for the next ball's. */
const HELD_MS = 6000;

/**
 * A second tap that was not recorded (tapGuard.js), and the way to say it was
 * a ball. Drawn over the foot of the board: no key moves under the thumb, or
 * is covered.
 */
function HeldTap({ runs, dot, onCount }) {
  const what = dot ? "dot" : runs === 1 ? "single" : String(runs);
  return (
    <div role="status" data-testid="held-tap" style={{ position: "absolute", left: 0, right: 0, bottom: "100%", zIndex: 21,
      display: "flex", alignItems: "center", gap: T.space.sm, padding: `${T.space.xs} ${T.space.sm}`, borderRadius: T.radius.md,
      background: T.surface.raised, border: `1px solid ${T.line.strong}`, boxShadow: T.elevation.sm }}>
      <p style={{ ...T.role.body, fontSize: "14px", margin: 0, flex: 1, color: T.content.primary }}>Tapped twice? One ball is recorded.</p>
      <Key face="It was another ball" say={`It was another ball: add the second ${what}`} testid="held-tap-count" onClick={onCount} style={{ fontSize: "14px" }}/>
    </div>
  );
}

/** A tap this soon after the one that moved the pad on, and this near to it, is that tap's own second half, not a choice. */
const SECOND_MS = 320, SECOND_PX = 28;

/** Escape goes back a step of the ball, as the phone's Back does (backStep.js); a sheet's or the menu's is its own. */
function useStepBack(ref, depth, back) {
  const at = useRef({ depth, back });
  useEffect(() => { at.current = { depth, back }; });
  const [scoring, setScoring] = useState(false);   // on a match's own page, not the pad the pitch deck draws
  useEffect(() => {
    if (!ref.current?.closest(".pad-page")) return undefined;
    setScoring(true);
    const onKey = (e) => {
      if (e.key !== "Escape" || at.current.depth < 1 || e.defaultPrevented || document.querySelector('[role="dialog"], [data-testid="pad-menu-panel"]')) return;
      e.preventDefault(); at.current.back();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [ref]);
  useBack(BACK.BALL, scoring ? depth : 0, back);
}

/**
 * The pad. `basic` is Basic Scoring: the runs alone. Otherwise the three steps.
 * Both end in the same engine calls the pad has always made; an extra's second
 * tap names its call through extraCall() (extras.js).
 *
 * `pro` is full capture: `{approach, onApproach, onMore}`. The engine hands it
 * its own onCommitDetailed, which adds the approach; it has a key for five;
 * and only a ball off the body makes its runs leg byes, as in its old hub.
 *
 * `guard` is the engine's readiness gate, asked at an extra's first tap as a
 * tap on No ball always asked it: a pad that cannot score opens the fix, not
 * the runs. `undoWhat` is what undo will take back, in words (prompts.js).
 */
export function Pad({ inn, basic, pro = null, onCommitDetailed, onWicketCtx, onWide, onNoBall, onExtraWicket = null, onUndo, guard, undoWhat = null, preset = null }) {
  // `preset` is where the pad opens, for the pitch deck's showcase (views/pitchdeck/):
  // a ball part-way through, drawn by this pad and not by a picture of it. The
  // scorer never passes it, so every pad on a ground opens on Shot, nothing chosen.
  const [step, setStep] = useState(preset?.step ?? STEP.SHOT);
  const [back, setBack] = useState(false);   // the way the space last moved
  const [shot, setShot] = useState(preset?.shot ?? null);
  const [area, setArea] = useState(preset?.area ?? null);     // the point tapped, or NOWHERE | null (nothing said)
  const [extra, setExtra] = useState(preset?.extra ?? null);   // the kind whose runs are being asked
  const lastBallAt = useRef(/** @type {number | null} */ (null));   // when a run key last recorded a ball
  const [met, setMet] = useState(/** @type {string | null} */ (preset?.met ?? null));   // how the bat met it, when it was not clean (CONTACTS)
  const [held, setHeld] = useState(/** @type {{runs: number, dot: boolean} | null} */ (null));   // a second tap, not recorded
  const root = useRef(/** @type {HTMLDivElement | null} */ (null)), space = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    if (held == null) return undefined;
    const t = setTimeout(() => setHeld(null), HELD_MS);
    return () => clearTimeout(t);
  }, [held]);
  const go = (n) => { setBack(n < step); setStep(n); };
  // An extra's runs are asked over the step: Back puts them away first.
  useStepBack(root, (basic ? 0 : step - 1) + (extra ? 1 : 0), () => (extra ? setExtra(null) : go(step - 1)));
  // The shot and the place are the batter's who was facing (a place tapped for a right-hander is no left-hander's).
  // A ball clears them itself; another batter facing for any other reason clears them here.
  const facing = inn?.striker ?? null, faced = useRef(facing), byBall = useRef(false);
  useEffect(() => {
    const ball = byBall.current, same = faced.current === facing;
    byBall.current = false; faced.current = facing;
    if (same || ball || (!shot && !area && !met)) return;
    setShot(null); setArea(null); setMet(null); setBack(true); setStep(STEP.SHOT);
  });
  // Focus goes with the step, and a screen reader hears its name. Not on the first draw. Where a banner has left the page
  // longer than the screen, that brings the step clear of the board and the foot; otherwise nothing moves.
  const drawn = useRef(step);
  useEffect(() => { if (drawn.current !== step) { drawn.current = step; space.current?.focus({ preventScroll: document.documentElement.scrollHeight <= innerHeight + 1 }); } }, [step]);
  // The second half of a double tap lands where the first did, on the next step's key. It is not a choice. On the runs it
  // would be a ball, so there a finger is timed as a second run is, wherever it lands (a mouse is aimed: tapGuard.js).
  const last = useRef({ x: -99, y: -99, t: -TAP_GAP_MS, runs: false, on: false });
  const touched = (e, to = STEP.SHOT) => { last.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, runs: to === STEP.RUNS, on: false }; };
  const second = (e) => {
    if (e.type === "click" && e.detail === 0) return;   // a keyboard's press
    const l = last.current;
    // What began as the second half stays it, however long the finger stays down.
    if (e.type === "pointerdown") l.on = l.runs && e.pointerType !== "mouse" ? e.timeStamp - l.t < TAP_GAP_MS : e.timeStamp - l.t < SECOND_MS && Math.hypot(e.clientX - l.x, e.clientY - l.y) < SECOND_PX;
    if (!l.on) return;
    e.preventDefault(); e.stopPropagation();
  };
  const swipe = useSwipe({ onRight: step > 1 && !extra ? () => go(step - 1) : undefined, onLeft: step < 3 && !extra ? () => go(step + 1) : undefined,
    onStart: () => root.current && bloomOff({ currentTarget: root.current }), follow: () => space.current });
  const moved = useRef(/** @type {any} */ (null));   // the press now down in the space: the one a move on is made by
  if (!inn) return null;

  const reset = () => { if (moved.current) { touched(moved.current); } setShot(null); setArea(null); setMet(null); setExtra(null); if (step !== STEP.SHOT) { setBack(false); setStep(STEP.SHOT); } };
  const on = (n) => { if (moved.current) touched(moved.current, n); go(n); };
  // What the ball says of where it went and how the bat met it. Read with the
  // shot in hand now: which was chosen first changes nothing.
  const said = { through: area === THROUGH, nowhere: area === NOWHERE, point: area?.theta != null ? area : null };
  const place = padPlace(shot, met, said);
  // Off the pads or the body are leg byes; missed or left and ran are byes; otherwise off the bat.
  const gone = met === "beat" || shot === "leave";
  const runType = (v) => (v <= 0 ? "run" : met === "body" ? "LB" : gone ? "B" : "run");
  const note = met === "body" ? "Runs off the pads or body are recorded as leg byes."
    : gone ? `Runs off a ball he ${met === "beat" ? "missed" : "left"} are recorded as byes.` : null;
  // A second run key within a blink of a recorded ball is held, and said
  // (tapGuard.js); not one with a shot or a place chosen since, which is a ball.
  const record = (v, dot, press) => {
    const at = landedAt(press);
    if (!shot && !area && !met && isSecondTap(lastBallAt.current, at, press)) { setHeld({ runs: v, dot }); return; }
    setHeld(null); setExtra(null);
    if (guard && !guard()) return;
    lastBallAt.current = at;
    if (basic) { onCommitDetailed(...padCommit("run", v, null, v === 0 ? padPlace(null, null, { dot, none: !dot }) : null)); return; }
    onCommitDetailed(...padCommit(runType(v), v, shot, v === 0 ? padPlace(shot, met, { ...said, dot, none: !dot }) : place));
    reset();
  };
  const run = (v, press = null) => record(v, false, press);
  const dot = (press = null) => record(0, true, press);
  // "It was another ball": the runs and nothing else. A shot or a place in hand by now is the next ball's, and stays.
  const countHeld = () => {
    if (guard && !guard()) return;
    setHeld(null); lastBallAt.current = null; byBall.current = true;
    onCommitDetailed(...padCommit("run", held.runs, null, held.runs === 0 ? padPlace(null, null, { dot: held.dot, none: !held.dot }) : null), true);
  };
  const wicket = () => {
    if (basic) { onWicketCtx(null, null, null); return; }
    onWicketCtx(shot, place?.seg ?? null, place?.zone ?? null, place ?? undefined);
    reset();
  };

  // An extra: the kind opens its runs (a second tap on it closes them), and
  // the runs record — through the call the pad made before (extras.js).
  const openExtra = (kind) => {
    if (extra === kind) { setExtra(null); return; }
    if (guard && !guard()) return;
    setExtra(kind);
  };
  const recordExtra = (n, nb, wicket = false) => {
    // A wicket on the wide or the no-ball: the engine opens the wicket
    // sheet with the extra's answers, and records nothing until it confirms.
    if (wicket && onExtraWicket && (extra === "Wd" || extra === "Nb")) {
      if (extra === "Nb") onExtraWicket("Nb", n, nb.type, n > 0 ? nb.from : null, ...(nbNotBoundary(nb, n) ? [true] : []));
      else onExtraWicket("Wd", n);
      reset();
      return;
    }
    const call = extraCall(extra, n, { basic, shot, area: place, nb });
    if (!call) return;
    // The panel closes over the run keys, so a second tap on it lands on one.
    lastBallAt.current = performance.now(); setHeld(null);
    if (call.to === "wide") onWide(...call.args);
    else if (call.to === "noBall") onNoBall(...call.args);
    else onCommitDetailed(...call.args);
    // A wide or a no-ball ends the ball being asked about; so do byes.
    reset();
  };

  const shotWord = shot ? ALL_SHOTS_FLAT.find((s) => s.id === shot)?.label ?? null : null;
  const areaWord = area === THROUGH ? (gone && met !== "beat" ? "To the keeper" : "Missed") : area === NOWHERE ? "Didn’t travel" : area ? placeWords(area)?.split(" · ")[0] ?? "Placed" : null;
  // Undo takes back one thing at a time: an extra being asked, where it went, the shot; then the last ball.
  const takes = extra ? [extraOf(extra)?.label, () => setExtra(null)]
    : area === THROUGH && shot === "leave" ? ["Left", () => { setArea(null); setShot(null); go(STEP.SHOT); }]
    : areaWord ? [areaWord, () => { setArea(null); if (area === THROUGH) setMet(null); go(STEP.FIELD); }]
    : met ? [CONTACTS.find((c) => c.id === met)?.label, () => { setMet(null); go(STEP.FIELD); }]
    : shotWord ? [shotWord, () => { setShot(null); go(STEP.SHOT); }] : null;
  const runs = extra && <ExtraRuns key={extra} kind={extra} onRuns={recordExtra} onCancel={() => setExtra(null)}
    fourth={inn?.lawsEdition === 4} freeHits={inn?.freeHits !== false} wicketable={!!onExtraWicket} wins={winsOnCall(inn)}/>;
  // A ball left went through to the keeper: nothing to ask of the bat or the field.
  const onShot = (/** @type {string} */ id) => {
    setShot(id);
    if (id === "leave") { setMet(null); setArea(THROUGH); on(STEP.RUNS); return; }
    if (area === THROUGH && met !== "beat") { setArea(null); on(STEP.FIELD); return; }
    on(area ? STEP.RUNS : STEP.FIELD);
  };
  // Missed is the whole answer. An edge or the pads still went somewhere; a second tap takes it back.
  const onMet = (/** @type {string} */ id) => {
    if (id === "beat") { setMet("beat"); setArea(THROUGH); on(STEP.RUNS); return; }
    setMet(met === id ? null : id);
    if (area === THROUGH) setArea(null);
  };
  const foot = (
    <div data-testid="pad-dock" className="pad-dock">
      <Strip extra={extra} onExtra={openExtra} undoWhat={undoWhat} midBall={takes?.[0] ?? null} panel={runs}
        onDot={(e) => dot(e?.nativeEvent)}
        onUndo={onUndo ? () => { setHeld(null); if (takes) takes[1](); else onUndo(); } : null}/>
    </div>
  );
  // The other keys stay where they are, out of sight and out of reach, while
  // an extra's runs are asked over them: the foot does not move.
  const behind = extra ? { visibility: "hidden" } : undefined;
  const heldTap = held != null && <HeldTap runs={held.runs} dot={held.dot} onCount={countHeld}/>;

  if (basic) return (
    <div ref={root} data-testid="basic-pad" className="basic-pad" {...touching()}>
      {heldTap}
      <h2 className="sr-only">Basic Scoring</h2>
      <div className="step-space" style={behind}><div className="step-box"><RunKeys onRun={run} onWicket={wicket}/></div></div>
      {foot}
    </div>
  );

  return (
    <div ref={root} data-testid="one-pad" data-step={step} data-ball={shot || area || met ? "begun" : "new"} className="one-pad" {...touching(swipe)}>
      {heldTap}
      <h2 className="sr-only">{pro ? "Full capture" : "Shot, field and runs"}</h2>
      <div style={behind}><StepStrip step={step} values={[shotWord, areaWord, null]} family={ALL_SHOTS_FLAT.find((s) => s.id === shot)?.family ?? null} onStep={go} pro={pro}/></div>
      {/* One space. The step that is here is the only one drawn; it takes taps at once, while it is still sliding in. */}
      <div ref={space} key={step} tabIndex={-1} role="group" aria-label={["Shot: which one?", "Field: where did it go?", "Runs"][step - 1]} data-testid="pad-space"
        className={`step-space ${back ? "step-back" : "step-on"}`} style={behind}
        onPointerDownCapture={(e) => { second(e); if (!e.isPropagationStopped()) moved.current = { clientX: e.clientX, clientY: e.clientY, timeStamp: e.timeStamp }; }}
        onPointerUpCapture={(e) => { second(e); if (!e.isPropagationStopped()) moved.current = { clientX: e.clientX, clientY: e.clientY, timeStamp: e.timeStamp }; }}
        onClickCapture={(e) => { second(e); if (!e.isPropagationStopped() && e.detail) moved.current = { clientX: e.clientX, clientY: e.clientY, timeStamp: e.timeStamp }; }}>
        <div className="step-box">
        {step === STEP.SHOT && <ShotStep shot={shot} onShot={onShot}/>}
        {step === STEP.FIELD && <FieldStep inn={inn} area={area} onArea={(a) => { setArea(a); if (met === "beat") setMet(null); on(STEP.RUNS); }} met={met} onMet={onMet}/>}
        {step === STEP.RUNS && <RunKeys onRun={run} onWicket={wicket} five={!!pro} note={note}/>}
        </div>
      </div>
      {foot}
    </div>
  );
}
