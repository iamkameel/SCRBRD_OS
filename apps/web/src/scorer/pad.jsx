import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { batHandOf } from "@scrbrd/scoring";
import { T, inkOn, px } from "../design/tokens.js";
import { Board } from "../ui/board.jsx";
import { Icon } from "../ui/icons.jsx";
import { didNotTravel } from "./delivery.js";
import { placeWords } from "./field.js";
import { boardFromInnings } from "./boardData.js";
import { useSideName } from "./sideNames.js";
import { WagonWheel } from "./panels.jsx";
import { ALL_SHOTS_FLAT, SHOT_CATS } from "./shots.js";
import { EXTRAS, NB_DEFAULT, NB_FROM, NB_TYPES, extraCall, extraOf, nbFreeHit, nbNotBoundary, runsWords, winsOnCall, winsOnCallWords } from "./extras.js";
import { isSecondTap, landedAt } from "./tapGuard.js";

/**
 * THE PAD — step 2 of the redesign (DESIGN_DIRECTION §4).
 *
 * The score once, at the top, on the black board, pinned under the title bar
 * with the state in one line under it (usePinnedBoard); then the pad asks. By
 * default it asks one tap a ball, BASIC SCORING: the outcome alone (redesign
 * slice 3, asksOneTap). An innings declared full or standard, or the menu's
 * switch, asks in three phases — Shot, Area, Outcome — with a stepper that
 * shows where the scorer is and steps back. The extras (wide, no ball, bye,
 * leg bye), dot and undo are on every phase, in the same place, so the
 * commonest deliveries never need the three steps (SCRBRD-100: an extra is
 * two taps, its kind then its runs; dot and 1 are the biggest run keys).
 *
 * WHAT THIS FILE DOES NOT DO: decide what a tap records. Every key calls the
 * engine's own handlers (engine.jsx) with the values the pad passed before
 * the redesign — onCommitDetailed(type, value, shot, seg, zone), onWicketCtx,
 * onWide(runs), onNoBall(type, runs, whose), onUndo — so the events are the
 * ones the pad always emitted (extras.js; pad-feel.test.mjs proves it). The rules for which runs are byes or leg byes after a shot that
 * never touched the bat (runType) are the pad's own and are unchanged.
 *
 * Floors (§3.2, §3.5): nothing read under 12px, nothing tapped under 44px;
 * shot keys 44 tall at 16px, the run keys and the wicket key 64 (dot and 1
 * 88), the strip's extras 48 and its Dot and Undo 56, an extra's runs 56.
 */

/**
 * The way back to the shell, named for where the scorer came from
 * (DESIGN_DIRECTION §2.1: "The pad: its own bar. Back, named for where he came
 * from"; slice 12b): "‹ Today", "‹ Matches", the menu's word for the page under
 * the pad, which the shell passes as `to` (App.jsx). In the pad's title bar it
 * is the first key, 44 tall and at least 44 wide, on one line; where the bar is
 * narrow the glyph goes and the word stays (`os-exit-glyph`, GLOBAL_CSS),
 * never a bare glyph. On the setup and result screens, which have no bar, it
 * floats where it always did. One class either way (`os-exit-scorer`), which
 * the walks and GLOBAL_CSS know it by. Its accessible name starts with the
 * words it shows.
 * @param {{ onExit?: (() => void) | null, inBar?: boolean, to?: string | null }} p
 */
export function ExitKey({ onExit, inBar = false, to = null }) {
  if (!onExit) return null;
  const words = to || "Back";
  return (
    <button type="button" className="os-exit-scorer pressBtn" onClick={onExit} data-testid="exit-scorer"
      aria-label={`${words}: leave the scorer`} title="Leave the scorer"
      style={inBar ? { position: "static", top: "auto", left: "auto", zIndex: "auto", flexShrink: 0,
        minWidth: px(T.floor.target), height: px(T.floor.target), padding: `0 ${T.space.sm}`, gap: T.space.xs,
        justifyContent: "center", borderRadius: T.radius.md, whiteSpace: "nowrap",
        background: "transparent", border: `1px solid ${T.line.normal}`, boxShadow: "none",
        backdropFilter: "none", WebkitBackdropFilter: "none", color: T.content.primary,
        fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, lineHeight: 1 } : undefined}>
      <span aria-hidden="true" className="os-exit-glyph" style={inBar ? { fontSize: "22px", fontWeight: 400 } : undefined}>‹</span>{words}
    </button>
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
 * the next input). It was a full-screen overlay for 1.7–2.4 s that, though
 * taps passed through it, covered the keys. Now the board's frame takes the
 * accent and the words sit in the board's own space for FLASH_MS, then go;
 * with reduced motion it is a cut. The full celebration belongs to the
 * spectator surfaces. The words reach a screen reader through the pad's
 * polite live region (engine.jsx, `pad-moment`), not through this.
 */
export function PadBoard({ inn, match, target, flash = null, onFlashDone }) {
  const nameSide = useSideName();
  const props = boardFromInnings(inn, { target, overs: inn?.overs ?? match?.overs ?? 20 });
  if (!props) return null;
  return (
    <div data-testid="pad-board" style={{ position: "relative" }}>
      {/* No last-wicket row on the pad (CRI-1.1): it is the Match Centre's and
          the public page's. On a 390×844 phone the row pushed the Shot keys
          under the bottom bar (§4 rule 1), and the scorer recorded that wicket
          himself; the pad's Scorecard tab has it. Nothing else of the board is
          dropped, and no freshness row is passed either: the sync pill under
          the board says how many are still to send. */}
      {/* The batting side by its full name (sideNames.js); the innings keeps its key. */}
      <Board {...props} team={nameSide(props.team)} lastWicket={undefined} compact/>
      <BoardFlash event={flash} onDone={onFlashDone}/>
    </div>
  );
}

/**
 * The board pinned under the title bar (§3.4 Flow B 1; `.pad-pin` in ui.jsx).
 * The bar's height is measured, not assumed — the sides' names wrap and a
 * practice label adds a line — and handed to the pin as --pad-bar-h on the
 * layout `ref` returns.
 *
 * Focus is never left under the pinned board (WCAG 2.4.11), on any tab: a
 * control reached by the keyboard that the board covers is scrolled, by the
 * least, to just under it. Not by scroll-padding: a padding the size of the
 * board makes every scroll-into-view centre on the part of the screen the
 * board leaves, which on a short phone is under the docked strip. A pad key
 * before the strip is useFocusClearOfStrip's, which reads the same band.
 * Moves nothing a tap records.
 *
 * The sync line is pinned with it (slice 22c), wherever fitPin finds the room.
 */
export function usePinnedBoard() {
  // A callback ref: the pad's layout mounts after the toss and the setup
  // screens, long after the scorer itself, and goes when they come back.
  const [el, layout] = useState(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    if (!el || typeof document === "undefined") return undefined;
    const measure = () => {
      const bar = document.querySelector('[data-testid="pad-titlebar"]');
      el.style.setProperty("--pad-bar-h", `${bar instanceof HTMLElement ? bar.offsetHeight : 52}px`);
      fitPin();
    };
    const onFocus = (e) => {
      const t = e.target;
      if (!(t instanceof Element) || !el.contains(t) || !t.matches(":focus-visible")) return;
      if (pinnedBlock()?.contains(t) || t.closest('[data-testid="pad-strip"], [role="dialog"]')) return;
      requestAnimationFrame(() => {
        const pin = pinnedBlock();
        if (!t.isConnected || !pin) return;
        const bar = document.querySelector('[data-testid="pad-titlebar"]');
        const under = (bar ? bar.getBoundingClientRect().bottom : 0) + pin.offsetHeight + RING;
        const top = t.getBoundingClientRect().top;
        if (top < under) scrollBy({ top: top - under, behavior: "instant" });
      });
    };
    measure();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    const bar = document.querySelector('[data-testid="pad-titlebar"]');
    if (bar) ro?.observe(bar);
    // The board's own height, a banner, another step or tab: each changes the layout's.
    ro?.observe(el);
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

/** One key. `say` is its name when the face is a figure or a mark. */
function Key({ face, say, onClick, h = px(T.floor.target), style, testid, pressed, disabled }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="pressBtn os-state" data-testid={testid}
      aria-label={say} aria-pressed={pressed} style={{ ...keyBase(h), ...style }}>
      {face}
    </button>
  );
}

const sectionLabel = () => ({ ...T.role.label, color: T.content.secondary, margin: "0 0 2px" });

// ── The stepper ─────────────────────────────────────────────────

const STEPS = [
  { n: 1, label: "Shot" },
  { n: 2, label: "Area" },
  { n: 3, label: "Outcome" },
];

function Stepper({ phase, values, onStep, stepperRef }) {
  return (
    <ol ref={stepperRef} aria-label="Steps for this ball" data-testid="pad-stepper"
      style={{ listStyle: "none", display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: T.space.sm, margin: 0, padding: 0 }}>
      {STEPS.map((s) => {
        const now = phase === s.n, done = phase > s.n;
        // Only a done step does anything — it steps back — so only a done
        // step is a button. The current one and those ahead are where the
        // scorer is and where they are going: said, not offered (and not a
        // greyed-out disabled control either).
        const Tag = done ? "button" : "div";
        return (
          <li key={s.n} style={{ minWidth: 0 }}>
            <Tag {...(done ? { type: "button", onClick: () => onStep(s.n), className: "pressBtn",
                  "aria-label": `Step ${s.n}, ${s.label}: ${values[s.n - 1] ?? "none"}. Go back to it` } : {})}
              data-testid={`step-${s.n}`} aria-current={now ? "step" : undefined}
              style={{ width: "100%", minHeight: px(T.floor.target), borderRadius: T.radius.md, padding: `${T.space.xs} ${T.space.sm}`,
                display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: "2px",
                cursor: done ? "pointer" : "default", textAlign: "left",
                background: now ? T.content.primary : done ? T.surface.raised : "transparent",
                border: `1px solid ${now ? T.content.primary : T.line.normal}` }}>
              <span style={{ ...T.role.label, color: now ? T.surface.canvas : T.content.secondary }}>
                {done && <Icon name="circle-check"/>} {s.n} {s.label}
              </span>
              {/* The value in full, wrapping: the area was cut to "Deep backw…",
                  and once the finger lifts nothing else on screen names it
                  (interface review, 11 Nov 2026). Two lines are kept from the
                  first, so the stepper does not grow under the thumb between
                  Area and Outcome for an everyday name. */}
              <span data-testid={`step-${s.n}-value`} style={{ fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, lineHeight: 1.25,
                maxWidth: "100%", minHeight: "2.5em", overflowWrap: "break-word",
                color: now ? T.surface.canvas : done ? T.content.primary : T.content.tertiary }}>
                {values[s.n - 1] ?? (now ? "Now" : "—")}
              </span>
            </Tag>
          </li>
        );
      })}
    </ol>
  );
}

// ── Phase 1: the shot ────────────────────────────────────────────

function ShotPhase({ shot, onShot, onRunsOnly }) {
  const key = (s) => (
    <Key key={s.id} face={s.label} testid={`shot-${s.id}`} pressed={shot === s.id} onClick={() => onShot(s.id)}
      style={shot === s.id ? { border: `2px solid ${T.content.primary}`, fontWeight: 600 } : undefined}/>
  );
  // RUNS ONLY (Kameel, 16 Dec 2026; Full stays the default): the shot and the
  // area skipped for this ball, straight to the outcome. The ball records no
  // shot and no placement — the call Basic Scoring makes (RUNS_ONLY, below) —
  // so nothing pretends a point or a sector, and the charts count it as not
  // placed. It takes no height of its own: a row more put three shot keys
  // under the docked strip at 390 × 844 (smoke-a11y, §4 rule 1). It sits in
  // the last grid's free cells, at the far end of its last row, away from the
  // shot keys either side of it, and says in its name what it does.
  const last = SHOT_CATS.map((c) => c.shots.length > 3).lastIndexOf(true);
  const runsOnly = onRunsOnly && (
    <Key face="Runs only" testid="shot-runs-only" onClick={onRunsOnly}
      say="Runs only: no shot or area for this ball, straight to the runs"
      style={{ gridColumn: "-2 / -1", fontWeight: 600, border: `1px dashed ${T.content.secondary}`, boxShadow: "none" }}/>
  );
  return (
    <div data-testid="phase-shot" style={{ display: "grid", gap: T.space.sm }}>
      {SHOT_CATS.map((c, i) => c.shots.length <= 3 ? (
        // A group of three is one row with its word at the start of it — the
        // way §4's drawing has "DEFENSIVE  Fwd def  Back def  Padded" — not a
        // heading row over a row: the height it saves is what keeps the strip
        // above the bottom bar on a phone, in a chase (step 3b).
        <section key={c.cat} aria-label={c.cat}
          style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) repeat(3,minmax(0,1fr))", gap: T.space.sm, alignItems: "center" }}>
          <h3 style={{ ...sectionLabel(), margin: 0, overflowWrap: "anywhere" }}>{c.cat}</h3>
          {c.shots.map(key)}
        </section>
      ) : (
        <section key={c.cat} aria-label={c.cat}>
          <h3 style={sectionLabel()}>{c.cat}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(64px,1fr))", gap: T.space.sm }}>
            {c.shots.map(key)}
            {i === last && runsOnly}
          </div>
        </section>
      ))}
    </div>
  );
}

// ── Phase 2: the area ───────────────────────────────────────────

/**
 * Where the ball went: a POINT, not a sector (SCRBRD-101, closing SCRBRD-095
 * item 1). One tap on the field, no snapping, through the same wheel and the
 * same placementFromTap() the Pro hub records a point with — so the ball is
 * the same event whichever wheel the scorer used. The field is laid out for
 * the striker's hand (OFF and LEG follow him), and the position is named, in
 * the engine's words, while the finger is down; the stepper keeps it after.
 */
function AreaPhase({ inn, area, onArea, onNone, blockRef, fieldMax = null }) {
  const [preview, setPreview] = useState(null);
  const words = preview ? placeWords(preview) : null;
  return (
    <div ref={blockRef} data-testid="phase-area" style={{ display: "grid", gap: T.space.sm }}>
      <div style={{ display: "flex", alignItems: "center", gap: T.space.sm }}>
        <p data-testid="area-prompt" aria-live="polite" style={{ ...T.role.body, flex: 1, color: words ? T.content.primary : T.content.secondary,
          fontWeight: words ? 600 : undefined, margin: 0 }}>{words ?? "Tap where the ball went."}</p>
        <Key face="Didn’t travel" testid="area-none" onClick={onNone} say="Didn’t travel: blocked, or no stroke"
          style={{ padding: `0 ${T.space.md}`, flexShrink: 0 }}/>
      </div>
      {/* The field's size where a short phone has less room than its width:
          sized to what is left between the title bar and the docked strip
          (useClearOfStrip), never under FIELD_FLOOR. */}
      <div data-testid="area-field" style={{ width: "100%", maxWidth: fieldMax != null ? `${fieldMax}px` : undefined, margin: "0 auto" }}>
        <WagonWheel bare ballLog={inn.ballLog} selSeg={area?.theta != null ? area : null}
          onPlace={(p) => { setPreview(null); onArea(p); }} onPlacing={setPreview}
          batHand={batHandOf(inn)} handFor={(b) => batHandOf(inn, b.strikerId)}
          viewMode="wagon" onViewMode={() => {}} hidden={EMPTY} onToggle={() => {}}/>
      </div>
    </div>
  );
}
const EMPTY = new Set();

/**
 * What the pad hands the engine's onCommitDetailed for a ball: the area goes
 * WHOLE — the point placementFromTap() built, or didNotTravel() — exactly as
 * the Pro hub hands its point to commitBall, so the two wheels record one
 * event (apps/web/test/pad-point.test.mjs). No area (Basic Scoring, or the
 * one-tap dot) is no placement, and the engine says why as it always has.
 */
export const padCommit = (type, value, shot, area) => [type, value, shot, area?.seg ?? null, area?.zone ?? null, area ?? undefined];

/**
 * Where the Shot step's "Runs only" key leaves the ball: on the outcome, with
 * no shot and no area — one tap, then the runs or the wicket. From there the
 * outcome's calls are padCommit(type, value, null, null), which the engine
 * receives as Basic Scoring's own call (no shot, no seg, no zone, no
 * placement: the delivery's "not required", placementSource null), and an
 * extra's are extraCall()'s with nothing chosen, which are Basic's too
 * (pad-feel.test.mjs holds the bytes). Not the Pro hub's "Skip shot", which
 * skips the shot and still asks the field.
 */
export const RUNS_ONLY = Object.freeze({ phase: 3, shot: null, area: null, runsOnly: true });

// ── Phase 3: the outcome (and Basic Scoring, which is this alone) ──

const RUNS = [
  { v: 0, say: "No run" },
  { v: 1, say: "One run" },
  { v: 2, say: "Two runs" },
  { v: 3, say: "Three runs" },
  { v: 4, say: "Four, boundary" },
  { v: 6, say: "Six, maximum" },
];
const runKey = (r, onRun, h, style) => (
  <Key key={r.v} face={String(r.v)} say={r.say} testid={`run-${r.v}`} h={h} onClick={(e) => onRun(r.v, e?.nativeEvent)}
    style={{ ...T.role.figure.lg, fontSize: "28px", ...(r.v === 4 || r.v === 6 ? { border: `2px solid ${T.content.primary}` } : {}), ...style }}/>
);

/**
 * The run keys and the wicket key (SCRBRD-100 item 1). Dot and 1 are the
 * commonest balls in the game, so they are the biggest keys — two wide, 88
 * tall — and the lowest, next to the strip, where the thumb already is; 2, 3,
 * 4 and 6 are one row above them, and the wicket key, the rarest and the one
 * a stray tap must not reach, heads the block. Nothing moves from ball to
 * ball. Byes and leg byes are on the strip with the other extras (item 3).
 */
function OutcomeKeys({ onRun, onWicket, note, blockRef }) {
  return (
    <div ref={blockRef} data-testid="phase-outcome" style={{ display: "grid", gap: rowGap() }}>
      {/* The wicket's own colour, T.run.wicket — the board's W chip — not
          critical: a wicket is not an error ("State, never sport", tokens.js).
          Its icon, its place at the head of the block and its weight are
          what set it apart (interface review, 11 Nov 2026). */}
      <Key face={<><Icon name="bails-off"/> Wicket</>} say="Wicket" testid="key-wicket" h="64px" onClick={onWicket}
        style={{ background: T.run.wicket, color: inkOn(T.run.wicket), border: `1px solid ${T.run.wicket}`,
          fontSize: "18px", fontWeight: 700 }}/>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: T.space.sm }}>
        {RUNS.filter((r) => r.v >= 2).map((r) => runKey(r, onRun, "64px"))}
      </div>
      {note && <p style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 }}>{note}</p>}
      <div data-testid="run-keys-big" style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: T.space.sm }}>
        {RUNS.filter((r) => r.v <= 1).map((r) => runKey(r, onRun, "88px", { fontSize: "40px" }))}
      </div>
    </div>
  );
}

// ── An extra's second tap: the runs (SCRBRD-100 item 3) ─────────

const segment = (on) => ({ minHeight: px(T.floor.target), padding: `0 ${T.space.xs}`, fontSize: "16px",
  ...(on ? { background: T.content.primary, color: T.surface.canvas, border: `1px solid ${T.content.primary}`, fontWeight: 600 } : {}) });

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
  const question = isNb ? "No ball: runs completed?" : kind === "Wd" ? "Wide: runs taken?" : `${x.label}s: how many?`;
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
          const likely = n === x.likely;
          return (
            <button key={n} ref={likely ? likelyRef : undefined} type="button" data-testid={`extra-run-${n}`} data-likely={likely || undefined}
              aria-label={`${runsWords(kind, n)}${isNb && nbNotBoundary(nb, n) ? ", not a boundary" : ""}${wicket ? ", then the wicket" : likely ? " (the usual)" : ""}`}
              className="pressBtn os-state" onClick={() => onRuns(n, nb, wicket)}
              style={{ ...keyBase("56px"), ...T.role.figure.md, fontSize: "24px",
                ...(likely ? { background: T.content.primary, color: T.surface.canvas, border: `2px solid ${T.content.primary}` } : {}) }}>
              {/* The wide is one already: a bare 1 reads as the wide itself. */}
              {kind === "Wd" ? `+${n}` : n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── The strip: on every phase, and under Basic Scoring ──────────

/**
 * Two rows, the same on every phase and under Basic Scoring: the four
 * extras' kinds (SCRBRD-100 item 3), then Dot — wide, the ball a scorer
 * records most — and Undo, which says what it will take back (item 5).
 */
function Strip({ extra, onExtra, onDot, onUndo, undoWhat, midBall, panel = null, stripRef, free = false }) {
  const label = midBall ? "Undo: start this ball again" : undoWhat ? `Undo: ${undoWhat}` : "Undo: nothing to undo";
  return (
    // `pad-strip-dock` (scorer/ui.jsx): on a phone the strip docks 16px above
    // the bottom bar when the pad is taller than the screen, so the extras,
    // Dot and Undo are never below the fold (§4 rule 1). `pad-strip-free`
    // undocks it for a phase whose keys or field cannot fit above it
    // (useClearOfStrip): the strip then follows them, and is never over them.
    <div ref={stripRef} data-testid="pad-strip" data-docked={free ? "free" : undefined}
      className={free ? "pad-strip-dock pad-strip-free" : "pad-strip-dock"} style={{ display: "grid", gap: rowGap() }}>
      {/* An extra's runs sit on the strip's top edge, over the keys above
          it: the strip never moves, docked or in its place. */}
      {panel && <div style={{ position: "absolute", left: 0, right: 0, bottom: `calc(100% + ${T.space.sm})` }}>{panel}</div>}
      <div data-testid="pad-extras" role="group" aria-label="Extras"
        style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: T.space.sm }}>
        {EXTRAS.map((x) => (
          <Key key={x.kind} face={x.label} say={x.label} h="48px" pressed={extra === x.kind}
            testid={{ Wd: "key-wide", Nb: "key-noball", B: "key-byes", LB: "key-legbyes" }[x.kind]}
            onClick={() => onExtra(x.kind)}
            style={extra === x.kind ? { border: `2px solid ${T.content.primary}`, fontWeight: 600 } : undefined}/>
        ))}
      </div>
      {/* No Undo on a match that has closed (padClosed.jsx): Dot takes the row. */}
      <div style={{ display: "grid", gridTemplateColumns: onUndo ? "minmax(0,3fr) minmax(0,2fr)" : "minmax(0,1fr)", gap: T.space.sm }}>
        <Key face={<><span aria-hidden="true">·</span> Dot</>} say="Dot ball, no run" testid="key-dot" h="56px" onClick={onDot}
          style={{ fontSize: "18px", fontWeight: 600 }}/>
        {onUndo && <Key testid="key-undo" h="56px" onClick={onUndo} say={label}
          face={<>
            <Icon name="undo-2"/>
            <span style={{ display: "grid", minWidth: 0, textAlign: "left", lineHeight: 1.15 }}>
              <span>Undo</span>
              {/* Two lines are always reserved: the words wrap rather than end in an ellipsis, and a key that grows or shrinks
                  from one ball to the next moves under the thumb (browser-padfeel) (I32). */}
              <span data-testid="key-undo-what" style={{ fontSize: "12px", color: T.content.secondary, overflowWrap: "anywhere", minHeight: "2.3em" }}>
                {midBall ? "this ball" : undoWhat ?? "nothing"}
              </span>
            </span>
          </>}/>}
      </div>
    </div>
  );
}

// ── Keeping a phase clear of the docked strip ───────────────────

/** The canvas ring the docked strip and the pinned block draw round themselves (ui.jsx: T.space.sm; 4 on a small phone upright, where 8 here is that and a gap). */
const RING = 8;
/** The docked strip's bottom sits this far above the bottom bar's top (ui.jsx: 4px inset + 54px bar + 16px). */
const DOCK_ABOVE_BAR = 16;
/** The smallest field the pad draws to keep it above the docked strip; with less room the strip undocks instead. */
export const FIELD_MIN = 240;
/**
 * With the strip undocked, the field shrinks to the room between the pinned
 * board and the bottom bar rather than run under the bar (§3.4 Flow B 1: "the
 * field drawing shrinks; the page does not scroll") — down to this, a field a
 * thumb still places a point on. A screen with less room than that (an
 * iPhone SE held sideways) scrolls, as it did before the board was pinned.
 */
export const FIELD_FLOOR = 180;
/** The tallest key the pad has (dot and 1), and its ring: the room the pinned block must leave over the strip. */
const KEY_ROOM = 88 + RING;
/** The field's own largest size (panels.jsx: the bare wheel's `min(100%, 332px)`). */
const FIELD_MAX = 332;

/**
 * What is pinned under the title bar now: the board and the sync line, the
 * board alone where fitPin let the line go, or nothing (a desktop's split pad,
 * whose head is a column of its own).
 * @returns {HTMLElement | null}
 */
function pinnedBlock() {
  const pin = document.querySelector('[data-testid="pad-pin"]');
  const block = pin?.closest('[data-line="loose"]') ? pin.querySelector(".pad-pin-board") : pin;
  return block instanceof HTMLElement && getComputedStyle(block).position === "sticky" ? block : null;
}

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
 * Pin the sync line with the board, unless that leaves no room to score in:
 * the tallest key over the docked strip, on the Area step the smallest field
 * over the bottom bar, or an extra's runs, which open upward from the strip. Then the board is pinned alone and the line scrolls with
 * the page, as it did before slice 22c. Only what is pinned changes: neither
 * the line nor a key moves on the page (`data-line` in ui.jsx).
 */
function fitPin() {
  const pin = document.querySelector('[data-testid="pad-pin"]');
  const layout = pin?.closest(".pad-layout");
  if (!pin || !(layout instanceof HTMLElement)) return;
  delete layout.dataset.line;
  const block = pinnedBlock(), board = pin.querySelector(".pad-pin-board");
  // Beside the board (a phone held sideways) the line takes no height, so letting it go gives nothing back.
  if (!block || !(board instanceof HTMLElement) || block.offsetHeight <= board.offsetHeight) return;
  const bar = document.querySelector('[data-testid="pad-titlebar"]');
  const tabs = document.querySelector('[data-testid="pad-tabs"]');
  const strip = document.querySelector('[data-testid="pad-strip"]');
  const under = (bar?.getBoundingClientRect().bottom ?? 0) + block.offsetHeight + RING;
  const barTop = tabs ? tabs.getBoundingClientRect().top : innerHeight;
  const field = document.querySelector('[data-testid="area-field"]');
  // The Area step's prompt row (44) and the gaps round it, as useClearOfStrip counts them; it shrinks the field only where the strip docks.
  const docks = typeof matchMedia === "function" && matchMedia("(max-width: 880px)").matches;
  const room = field ? barTop - RING - under - RING - 44 - RING - (docks ? FIELD_FLOOR : FIELD_MAX)
    : barTop - DOCK_ABOVE_BAR - (strip?.getBoundingClientRect().height ?? 0) - under - KEY_ROOM;
  const runs = document.querySelector('[data-testid="extra-panel"]');
  if (room < 0 || (runs && runs.getBoundingClientRect().top < under)) layout.dataset.line = "loose";
}

/**
 * The band of the screen a phase may use, in viewport pixels: under the title
 * bar, and over the docked strip — where the strip WOULD dock, whether or not
 * it is docked now — or, where it never docks (a desktop), over the bottom bar.
 * @param {HTMLElement} strip
 */
function clearBand(strip) {
  const head = document.querySelector('[data-testid="pad-titlebar"]');
  const tabs = document.querySelector('[data-testid="pad-tabs"]');
  // The pinned board (usePinnedBoard) is under the bar wherever the page has
  // scrolled at all, so the band starts under it: where it is pinned, not
  // where it sits before the first scroll, which is a ring's width lower.
  const pin = pinnedBlock();
  const pinned = pin ? pin.offsetHeight + RING : 0;
  const top = (head ? Math.max(0, head.getBoundingClientRect().bottom) : 0) + pinned + RING;
  const barTop = tabs ? tabs.getBoundingClientRect().top : innerHeight;
  const docks = typeof matchMedia === "function" && matchMedia("(max-width: 880px)").matches;
  return { top, barFloor: barTop - RING, dockFloor: docks ? barTop - DOCK_ABOVE_BAR - strip.getBoundingClientRect().height - RING : null };
}

/** Scroll the page by the least that puts [top, bottom] inside [bandTop, floor]: the top wins where both cannot. */
function bringInto(top, bottom, bandTop, floor) {
  let dy = 0;
  if (bottom > floor) dy = Math.min(bottom - floor, top - bandTop);
  else if (top < bandTop) dy = top - bandTop;
  if (Math.abs(dy) >= 1) scrollBy({ top: dy, behavior: "instant" });
}

/**
 * No tap meant for the field, or for a phase's keys, may land on the strip.
 * The strip docks over the bottom of a pad taller than the screen (`.pad-strip-dock`),
 * so on a short phone, or under a sync banner, it covered the Area step's field —
 * and a tap on what the scorer took for the field recorded a dot (the interface
 * review of 11 Nov 2026, finding 3). So, for the Area and Outcome steps:
 *
 *  - the field is sized to the room between the pinned board and the docked
 *    strip (never under FIELD_MIN, never over its own 332px);
 *  - where even that does not fit (a short phone, a phone held sideways), the
 *    strip undocks for the step and follows its keys, so it is never over them,
 *    and the field shrinks to the room above the bottom bar (never under
 *    FIELD_FLOOR);
 *  - the page is scrolled, at once and by the least, to put the step (and the
 *    stepper, where it fits) in that band, and again when a banner comes or goes;
 *  - when the ball ends, the page goes back to where the ball began.
 *
 * It decides nothing about what a tap records: it moves the page, not the keys' calls.
 */
function useClearOfStrip({ active, phase, stripRef, blockRef, stepperRef }) {
  const [fit, setFit] = useState({ free: false, field: null });
  const [tick, setTick] = useState(0);
  const ballStart = useRef(null);
  useEffect(() => {
    if (!active || phase === 1) return undefined;
    const bump = () => setTick((t) => t + 1);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(bump) : null;
    ro?.observe(document.body);
    addEventListener("resize", bump);
    return () => { ro?.disconnect(); removeEventListener("resize", bump); };
  }, [active, phase]);
  useLayoutEffect(() => {
    if (!active) return;
    if (phase === 1) {
      if (ballStart.current != null) { const y = ballStart.current; ballStart.current = null; scrollTo({ top: y, behavior: "instant" }); }
      if (fit.free || fit.field != null) setFit({ free: false, field: null });
      return;
    }
    if (ballStart.current == null) ballStart.current = scrollY;
    const strip = stripRef.current, block = blockRef.current;
    if (!strip || !block) return;
    fitPin();
    const band = clearBand(strip);
    let want = { free: false, field: null };
    if (band.dockFloor != null) {
      if (phase === 2) {
        // The prompt row, then the field under it, T.space.sm apart.
        const row = block.firstElementChild?.getBoundingClientRect().height ?? 44;
        const docked = Math.floor(band.dockFloor - band.top - row - RING);
        const loose = Math.floor(band.barFloor - band.top - row - RING);
        want = docked >= FIELD_MIN ? { free: false, field: docked < FIELD_MAX ? docked : null }
          : { free: true, field: loose < FIELD_MAX ? Math.max(FIELD_FLOOR, loose) : null };
      } else {
        want = { free: block.getBoundingClientRect().height > band.dockFloor - band.top, field: null };
      }
    }
    if (want.free !== fit.free || want.field !== fit.field) { setFit(want); return; }
    const b = block.getBoundingClientRect();
    const floor = fit.free || band.dockFloor == null ? band.barFloor : band.dockFloor;
    const st = stepperRef.current?.getBoundingClientRect();
    bringInto(st && b.bottom - st.top <= floor - band.top ? st.top : b.top, b.bottom, band.top, floor);
    // `stripRef`, `blockRef` and `stepperRef` are refs: read when the effect runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, phase, tick, fit]);
  return fit;
}

/**
 * Focus is never left under the strip or the title bar (WCAG 2.4.11): a key
 * reached by Tab that the docked strip covers is scrolled clear of it. The
 * browser's own focus scroll does not see a sticky strip as covering anything.
 */
function useFocusClearOfStrip(stripRef) {
  useEffect(() => {
    const onFocus = (e) => {
      const el = e.target, strip = stripRef.current;
      if (!(el instanceof Element) || !strip || strip.contains(el)) return;
      // The keyboard's focus only: a key tapped where it shows above the strip
      // is not moved under the finger between its press and its release.
      if (!el.matches(":focus-visible")) return;
      if (el.closest('[data-testid="pad-titlebar"], [data-testid="pad-tabs"], [role="dialog"]')) return;
      // Only what comes before the strip on the page can be under it.
      if (!(el.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
      requestAnimationFrame(() => {
        if (!el.isConnected || !strip.isConnected) return;
        // The line where the docked strip begins, not where it is drawn now:
        // the strip moves while the page scrolls, until it docks.
        const r = el.getBoundingClientRect(), band = clearBand(strip);
        const free = strip.classList.contains("pad-strip-free") || band.dockFloor == null;
        bringInto(r.top, r.bottom, band.top, free ? band.barFloor : band.dockFloor);
      });
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, [stripRef]);
}

/**
 * Whether the pad asks one tap a ball (Basic Scoring) or the three phases.
 *
 * RUNS FIRST (DESIGN_DIRECTION §3.4 Flow B; Kameel, question 1, answered as
 * recommended on 18–19 Nov 2026): a school fixture is scored one tap a ball.
 * The shot and where it went are asked only where someone asked for them:
 * an innings DECLARED full or standard (the setup screen, the openers sheet,
 * the innings break) opens on the three phases, and the pad's menu switches
 * either way for this innings on this device (`choice`, which never writes
 * a declaration: see engine.jsx). An innings that declared nothing, or
 * declared quick, opens on one tap.
 *
 * It decides how the pad ASKS, never what a ball records: a one-tap ball is
 * the call Basic Scoring always made (no shot, no placement, profile quick),
 * and a three-phase ball the call the three phases always made.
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
 * a ball. Drawn over the row above the keys: no key moves under the thumb. Over
 * the pinned board's line too (`.pad-pin`, 20): the speaker button is there, and
 * was taking the tap.
 */
function HeldTap({ runs, onCount }) {
  const what = runs === 0 ? "dot" : runs === 1 ? "single" : String(runs);
  return (
    <div role="status" data-testid="held-tap" style={{ position: "absolute", left: 0, right: 0, bottom: "calc(100% - 20px)", zIndex: 21,
      display: "flex", alignItems: "center", gap: T.space.sm, padding: `${T.space.xs} ${T.space.sm}`, borderRadius: T.radius.md,
      background: T.surface.raised, border: `1px solid ${T.line.strong}`, boxShadow: T.elevation.sm }}>
      <p style={{ ...T.role.body, fontSize: "14px", margin: 0, flex: 1, color: T.content.primary }}>Tapped twice? One ball is recorded.</p>
      <Key face="It was another ball" say={`It was another ball: add the second ${what}`} testid="held-tap-count" onClick={onCount} style={{ fontSize: "14px" }}/>
    </div>
  );
}

/**
 * The pad. `basic` is Basic Scoring: the outcome keys alone. Otherwise the
 * three phases. Both end in the same engine calls the pad has always made;
 * an extra's second tap names its call through extraCall() (extras.js).
 *
 * `guard` is the engine's readiness gate, asked at an extra's first tap as a
 * tap on No ball always asked it: a pad that cannot score opens the fix, not
 * the runs. `undoWhat` is what undo will take back, in words (prompts.js).
 */
export function Pad({ inn, basic, onCommitDetailed, onWicketCtx, onWide, onNoBall, onExtraWicket = null, onUndo, guard, undoWhat = null, preset = null }) {
  // `preset` is where the pad opens, for the pitch deck's showcase (views/pitchdeck/):
  // a ball part-way through, drawn by this pad and not by a picture of it. The
  // scorer never passes it, so every pad on a ground opens on Shot as before.
  const [phase, setPhase] = useState(preset?.phase ?? 1);      // 1 Shot · 2 Area · 3 Outcome
  const [shot, setShot] = useState(preset?.shot ?? null);
  const [area, setArea] = useState(preset?.area ?? null);     // a placement: the point tapped, or didNotTravel() | null (not asked yet)
  const [runsOnly, setRunsOnly] = useState(preset?.runsOnly === true);   // "Runs only": this ball skipped the shot and the area
  const [extra, setExtra] = useState(preset?.extra ?? null);   // the kind whose runs are being asked
  const stripRef = useRef(null), blockRef = useRef(null), stepperRef = useRef(null);
  const fit = useClearOfStrip({ active: !!inn && !basic, phase, stripRef, blockRef, stepperRef });
  useFocusClearOfStrip(stripRef);
  // An extra's runs open over the keys without changing the page's height, so nothing else measures them.
  useLayoutEffect(() => fitPin(), [extra]);
  const lastBallAt = useRef(/** @type {number | null} */ (null));   // when Basic Scoring last recorded a ball
  const [held, setHeld] = useState(/** @type {number | null} */ (null));   // the runs of a second tap, not recorded
  useEffect(() => {
    if (held == null) return undefined;
    const t = setTimeout(() => setHeld(null), HELD_MS);
    return () => clearTimeout(t);
  }, [held]);
  if (!inn) return null;

  const reset = () => { setPhase(1); setShot(null); setArea(null); setExtra(null); setRunsOnly(false); };
  // One tap to the outcome (RUNS_ONLY). The readiness gate first, as the Pro
  // hub's Skip shot and an extra's first tap ask it: a pad that cannot score
  // opens the fix, not the runs.
  const goRunsOnly = () => {
    if (guard && !guard()) return;
    setExtra(null); setShot(RUNS_ONLY.shot); setArea(RUNS_ONLY.area); setRunsOnly(true); setPhase(RUNS_ONLY.phase);
  };
  // Off the pads or the body are leg byes; beaten and ran are byes; otherwise
  // off the bat. Unchanged from the pad before the redesign.
  const runType = (v) => { if (v <= 0) return "run"; if (shot === "padded" || shot === "hit_body") return "LB"; if (shot === "missed") return "B"; return "run"; };
  const commitRun = (v) => { onCommitDetailed(...padCommit(runType(v), v, shot, area)); reset(); };
  const commitWicket = () => { onWicketCtx(shot, area?.seg ?? null, area?.zone ?? null, area ?? undefined); reset(); };

  // Basic Scoring never has a shot or an area: these are the one-tap pad's calls.
  // A second run key within a blink of a recorded ball is held, and said (tapGuard.js).
  const basicRun = (v, press = null) => {
    const at = landedAt(press);
    if (isSecondTap(lastBallAt.current, at, press)) { setHeld(v); return; }
    setHeld(null); setExtra(null);
    if (guard && !guard()) return;
    lastBallAt.current = at;
    onCommitDetailed("run", v, null, null, null);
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
      if (basic) setExtra(null); else reset();
      return;
    }
    const call = extraCall(extra, n, { basic, shot, area, nb });
    if (!call) return;
    // The panel closes over the run keys, so a second tap on it lands on one.
    if (basic) { lastBallAt.current = performance.now(); setHeld(null); }
    if (call.to === "wide") onWide(...call.args);
    else if (call.to === "noBall") onNoBall(...call.args);
    else onCommitDetailed(...call.args);
    // A wide or a no-ball ends the ball the three phases were asking about,
    // as the one-tap wide always did; so do byes. Basic Scoring has no ball
    // in progress to end.
    if (basic) setExtra(null); else reset();
  };

  const shotMeta = shot ? ALL_SHOTS_FLAT.find((s) => s.id === shot) : null;
  // Runs only says so first: the flag is set with no shot and no area, and
  // cleared by reset() and the stepper, the only ways to the next ball's Shot.
  const areaWord = runsOnly && phase > 2 ? "Not placed" : area ? (placeWords(area) ?? "Didn’t travel") : phase > 2 ? "Didn’t travel" : null;
  const shotWord = runsOnly && phase > 1 ? "Runs only" : shotMeta?.label ?? null;
  const note = shot === "padded" || shot === "hit_body" ? "Runs off the pads or body are recorded as leg byes."
    : shot === "missed" ? "Runs after a miss are recorded as byes." : null;

  const runs = extra && <ExtraRuns key={extra} kind={extra} onRuns={recordExtra} onCancel={() => setExtra(null)}
    fourth={inn?.lawsEdition === 4} freeHits={inn?.freeHits !== false} wicketable={!!onExtraWicket} wins={winsOnCall(inn)}/>;
  const strip = (
    <Strip extra={extra} onExtra={openExtra} undoWhat={undoWhat} midBall={extra != null || (!basic && phase > 1)} panel={runs}
      stripRef={stripRef} free={!basic && fit.free}
      // A dot mid-ball carries what the scorer has told the pad so far — the
      // same event as the outcome's 0; with nothing chosen it is the one-tap dot.
      onDot={(e) => (basic ? basicRun(0, e?.nativeEvent) : commitRun(0))}
      onUndo={onUndo ? () => { setHeld(null); if (extra != null) { if (basic) setExtra(null); else reset(); } else if (!basic && phase > 1) reset(); else onUndo(); } : null}/>
  );
  // The phase's own keys stay where they are, out of sight and out of reach,
  // while an extra's runs are asked over them: the strip does not move.
  const behind = extra ? { visibility: "hidden" } : undefined;

  if (basic) return (
    <div data-testid="basic-pad" style={{ display: "grid", gap: rowGap(), position: "relative" }}>
      {held != null && <HeldTap runs={held} onCount={() => { lastBallAt.current = null; basicRun(held); }}/>}
      <h2 style={{ ...sectionLabel(), margin: 0 }}>Basic Scoring</h2>
      <div style={behind}><OutcomeKeys onRun={basicRun} onWicket={() => onWicketCtx(null, null, null)}/></div>
      {strip}
    </div>
  );

  // The stepper says where a ball is once it is under way: on the idle pad,
  // where there is nothing to step back to, its row is the strip's extras.
  return (
    <div data-testid="three-phase-pad" data-phase={phase} style={{ display: "grid", gap: T.space.sm }}>
      {phase > 1 && (
        <Stepper stepperRef={stepperRef} phase={phase} values={[shotWord, areaWord, null]}
          onStep={(n) => { setExtra(null); setRunsOnly(false); setPhase(n); if (n === 1) setArea(null); }}/>
      )}
      <div style={behind}>
        {phase === 1 && <ShotPhase shot={shot} onShot={(id) => { setShot(id); setArea(null); setPhase(2); }} onRunsOnly={goRunsOnly}/>}
        {phase === 2 && <AreaPhase inn={inn} area={area} blockRef={blockRef} fieldMax={fit.field}
          onArea={(s) => { setArea(s); setPhase(3); }} onNone={() => { setArea(didNotTravel(shot)); setPhase(3); }}/>}
        {phase === 3 && <OutcomeKeys onRun={commitRun} onWicket={commitWicket} note={note} blockRef={blockRef}/>}
      </div>
      {strip}
    </div>
  );
}
