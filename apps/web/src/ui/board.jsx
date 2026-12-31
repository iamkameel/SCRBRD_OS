import { Fragment, useEffect, useState } from "react";
import { T, contrast } from "../design/tokens.js";
import { Icon } from "./iconCore.jsx";
import { freshnessWords, lastWicketWords } from "../lib/announce.js";

/**
 * THE BOARD — the score, drawn one way everywhere (DESIGN_DIRECTION §1).
 *
 * A school ground has one piece of information design everybody trusts: the
 * scoreboard. Black board, painted figures, a fixed vocabulary — total,
 * wickets, overs, target, batters, bowler, this over. This is that board, and
 * it is the only thing that should ever draw a score: the pad, the match-day
 * hub, the public page, the report and the parent's phone all get it from
 * here (steps 2 and 3 of the redesign wire it in; this is the foundation).
 *
 * ALWAYS BLACK. It reads only `T.board` (and `T.chip`, the ball chips), which
 * do not switch with the theme: black on a light page in daylight, black on a
 * dark page under lights. Figures are DM Mono and tabular, so a 142 and a 9
 * take the same width and nothing jumps as the score moves.
 *
 * THE FLIP. When a figure's value changes it turns over — a vertical
 * half-turn, 190ms, `swift` (`motion.flip`, `.os-board-flip` in GLOBAL_CSS).
 * Nothing flips on first draw, only on a change. Reduced motion makes it a
 * cut, through the same global rule as every other animation.
 *
 * STEP 3b (§10, from the 2.0 prototypes): the striker lit and the other end
 * dim, the partnership under the batters, the over as coloured chips, and one
 * rotating Tier 2 line — the `insight` — for spectator screens only. A row
 * whose data is missing is simply not drawn: no placeholders.
 *
 * Props (every one optional except `total`):
 *   team        the batting side, e.g. "Hilton 1st XI"
 *   total       runs;  wickets  wickets down
 *   overs       as the scorer writes them, e.g. "14.2" — never "14.2 ov"
 *   sub         the line under the total: a target or the rates, in words
 *               ("Need 45 off 34 · CRR 9.91")
 *   state       the part of `sub` that is how the match stands ("Need 45 off
 *               34", "Behind by 42"): drawn at full strength; the rates are quiet
 *   batters     [{ name, runs, balls, onStrike, out }] — `out`: the batter
 *               just out, in his place and greyed until the next is named
 *   partnership { runs, balls } — the current stand, from the fold
 *   bowler      { name, wickets, runs, overs }
 *   thisOver    the balls of the over so far, as the board writes them:
 *               ["·", "4", "1", "W", "2wd", "nb", "2b", "1lb"]
 *   toCome      its places still empty, and lastOver { runs }, what the last
 *               one cost, between overs (scorer/boardData.js overOnBoard())
 *   insight     Tier 2: lines that take turns, every 8 s ("D Erasmus needs 4
 *               for fifty"). SPECTATOR SCREENS ONLY — never the pad, where a
 *               line that changes by itself pulls the scorer's eye off the ball
 *   hushed      a card stands on the board: the insight says nothing meanwhile
 *   size        "pad" (the total at figure.board) or "card" (figure.lg)
 *   compact     the scorer's pad: 4px less above and below, and above the
 *               batters, so the pad's keys stay above the bottom bar on a
 *               phone (§4 rule 1). Nothing is dropped
 *   lastWicket  { name, dismissal, runs, balls } — CRI-1.1, a fixed row:
 *               "Last wicket  R Naidoo c Smith b Jones 34 (25)", from the
 *               fold (scorer/boardData.js lastWicketOf), in the fold's names
 *   estimate    CRI-1.8: "Par estimate: HIL 1XI 65% · WBH 1XI 35%", a fixed
 *               row under the second line (lib/par.js estimateLine()), the
 *               label before the figures on every screen that has one; the
 *               pad passes none
 *   updated     { at, status, held } — CRI-1.1, a fixed row at the foot:
 *               "Updated 4 s ago · Live · Held 2" (lib/announce.js
 *               freshnessWords). Only its own words tick, once a second, and
 *               nothing moves: a cut, never an animation, so reduced motion
 *               has nothing to stop. A screen that cannot say how fresh it is
 *               passes none
 */

/**
 * What a figure shows next, and whether it has turned. Pure, so the rule —
 * a change turns it over, the first draw does not — is testable without a
 * browser (apps/web/test/board.test.mjs).
 */
export function nextFigure(prev, value) {
  if (prev.shown === value) return prev;
  return { shown: value, turn: prev.turn + 1 };
}

/**
 * One figure on the board. Flips when its value changes.
 *
 * `was` is the value the board showed before this one was drawn, for a board
 * that arrives mid-change (a live page re-mounting on an update): it turns
 * over from `was` to `value` on its first paint. Absent, the first draw is
 * still.
 */
export function Figure({ value, was, style, testid }) {
  const [state, setState] = useState(() => ({ shown: was === undefined ? value : was, turn: 0 }));
  // Adjusting state to a new prop during render — React's own pattern for
  // "remember the previous value" — so the flip starts on the same paint as
  // the new figure, not a frame later.
  const next = nextFigure(state, value);
  if (next !== state) setState(next);
  return (
    <span key={next.turn} data-testid={testid} data-turn={next.turn}
      className={next.turn > 0 ? "os-board-flip" : undefined}
      style={{ display: "inline-block", fontVariantNumeric: "tabular-nums", ...style }}>
      {value}
    </span>
  );
}

const EXTRA_WORD = { wd: ["wide", "wides"], nb: ["no ball", "no ball"], b: ["bye", "byes"], lb: ["leg bye", "leg byes"] };

/**
 * One mark of "this over" as a chip: which colour it takes, what it shows and
 * what it is called aloud. Pure (board.test.mjs).
 *
 *   ·           a dot: past the bat, left, or not said. A ring with its mark
 *   0           he hit it and took no run: a ring with 0, which is not a dot
 *   1 2 3 4 6   the prototype's colours; a 5 (and anything past 6) takes the four's
 *   W           a solid white chip, a black W — the strongest mark in every palette
 *   wd nb b lb  the wide's colour, with the word: "2wd", "nb", "5nb", "2b", "1lb"
 *   nb+4b       a no-ball and the byes or leg byes run off it (Law 21.15): "nb+4b", "nb+1lb"
 *   wd+W nb+W   a wicket on a wide or a no-ball (Law 22.9, 21.17): the wicket's chip, the extra on it
 *   1+W         a run-out with runs made first: the wicket's chip, the runs on it
 *
 * Every chip carries its figure or its word, so colour is never the only
 * signal (WCAG 1.4.1).
 */
export function chipFor(mark) {
  const m = String(mark ?? "").trim();
  if (m === "" || m === "·") return { kind: "dot", text: "·", say: "dot" };
  if (m === "0") return { kind: "nought", text: "0", say: "no run" };
  if (/^w$/i.test(m)) return { kind: "wicket", text: "W", say: "wicket" };
  const rw = m.match(/^(\d+)\+w$/i);
  if (rw) return { kind: "wicket", text: `${rw[1]}+W`, say: `${rw[1] === "1" ? "1 run" : `${rw[1]} runs`}, and a wicket` };
  // A wicket on a wide or a no-ball (Law 22.9, 21.17): the wicket's chip,
  // the extra on it — "wd+W", "2wd+W", "3nb+W".
  const xw = m.match(/^(\d*)(wd|nb)\+w$/i);
  if (xw) {
    const n = xw[1] === "" ? null : Number(xw[1]);
    const wd = xw[2].toLowerCase() === "wd";
    const what = wd ? (n ? `${n} wides` : "wide") : (n ? `no ball, ${n} runs` : "no ball");
    return { kind: "wicket", text: `${xw[1]}${xw[2].toLowerCase()}+W`, say: `${what}, and a wicket` };
  }
  if (/^\d+$/.test(m)) {
    const n = Number(m);
    const kind = n === 1 ? "one" : n === 2 ? "two" : n === 3 ? "three" : n === 6 ? "six" : "four";
    return { kind, text: m, say: n === 1 ? "1 run" : `${n} runs` };
  }
  // A no-ball with byes or leg byes off it: its penalty run and those runs
  // are different extras (Law 21.15), so the chip says both.
  const nbx = m.match(/^nb\+(\d+)(lb|b)$/i);
  if (nbx) {
    const n = Number(nbx[1]);
    const [one, many] = EXTRA_WORD[nbx[2].toLowerCase()];
    return { kind: "extra", text: m, say: `no ball, ${n} ${n === 1 ? one : many}` };
  }
  const x = m.match(/^(\d*)(wd|nb|lb|b)$/i);
  if (x) {
    const [one, many] = EXTRA_WORD[x[2].toLowerCase()];
    const n = x[1] === "" ? null : Number(x[1]);
    const say = x[2].toLowerCase() === "nb"
      ? (n ? `no ball, ${n} runs` : "no ball")
      : (n ? `${n} ${n === 1 ? one : many}` : one);
    return { kind: "extra", text: m, say };
  }
  return { kind: "extra", text: m, say: m };
}

/** The black or the white of the board, whichever reads better on a chip. */
const chipInk = (fill) => (contrast(fill, T.board.face) >= contrast(fill, T.board.figure) ? T.board.face : T.board.figure);

/** A chip's fill for its kind, from the palette in force (T.chip, §3.9). */
export function chipFill(kind) {
  if (kind === "wicket") return T.board.figure;
  if (kind === "dot" || kind === "nought") return null;
  return T.chip[kind] ?? T.chip.extra;
}

/** The three sizes the over is drawn at, for the distance it is read from: in the hand, on a page, across a ground. */
const OVER_SIZE = {
  pad: { side: "24px", figure: "14px", pad: "0 6px", gap: "2px 4px", words: "14px", edge: "1.5px" },
  board: { side: "24px", figure: "14px", pad: "0 6px", gap: "4px", words: "14px", edge: "1.5px" },
  big: { side: "1.7em", figure: "max(14px,0.85em)", pad: "0 .3em", gap: "max(4px,0.8vmin)", words: "1em", edge: "max(1.5px,0.3vmin)" },
};

/** One ball of an over. Runs and wickets are round, extras square; with no run, a ring with its mark; a place still to come, an empty ring. */
export function Chip({ mark, size = "board", fresh = false }) {
  const c = chipFor(mark), z = OVER_SIZE[size];
  const fill = chipFill(c.kind);
  return (
    <span aria-hidden="true" data-chip={c.kind} className={fresh ? "os-ball-in" : undefined}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box",
        minWidth: z.side, height: z.side, padding: c.text.length > 1 ? z.pad : 0, borderRadius: c.kind === "extra" ? T.radius.sm : T.radius.pill,
        background: fill ?? "transparent", color: fill ? chipInk(fill) : c.kind === "nought" ? T.board.figure : T.board.dim,
        border: fill ? undefined : `${z.edge} solid ${T.board.dim}`,
        fontFamily: T.type.mono, fontSize: z.figure, lineHeight: 1, fontWeight: 500,
        fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
      {c.text}
    </span>
  );
}

/**
 * THE OVER, one drawing on every scoreboard (TV_GRAPHICS §9): the pad, the
 * Board and the ground's screen, at three sizes. A place for each ball it will
 * have, the ones to come empty; between overs, in the same place, what the last
 * one cost. What goes in it is the fold's (scorer/boardData.js overOnBoard()).
 * A ball that has just been bowled arrives once; nothing moves on the first
 * draw, on an undo, or with reduced motion.
 * @param {{ marks?: string[], toCome?: number, last?: {runs: number, maiden?: string} | null, size?: "pad" | "board" | "big", label?: string, testid?: string }} p
 */
export function Over({ marks = [], toCome = 0, last = null, size = "board", label = "This over", testid = "board-over" }) {
  const [at, setAt] = useState({ n: marks.length, fresh: -1 });
  if (at.n !== marks.length) setAt({ n: marks.length, fresh: marks.length === at.n + 1 ? at.n : -1 });
  const z = OVER_SIZE[size];
  if (last) return (
    <span data-testid={`${testid}-last`} style={{ fontFamily: T.type.body, fontSize: z.words, lineHeight: 1.3, color: T.board.dim, whiteSpace: "nowrap" }}>
      {last.maiden ? <b style={{ color: T.board.figure, fontWeight: 600 }}>{last.maiden}</b>
        : <>Last over <b style={{ color: T.board.figure, fontWeight: 600 }}>{last.runs}</b> {last.runs === 1 ? "run" : "runs"}</>}
    </span>
  );
  if (!marks.length && !toCome) return null;
  return (
    <span data-over={size} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", justifyContent: "inherit", gap: z.gap }}>
      <span className="sr-only">{`${label}: ${[marks.map((m) => chipFor(m).say).join(", "), toCome ? `${toCome} to come` : ""].filter(Boolean).join("; ")}`}</span>
      {marks.map((m, i) => <Chip key={i} mark={m} size={size} fresh={i === at.fresh}/>)}
      {Array.from({ length: toCome }, (_, i) => (
        <span key={`to-come-${i}`} aria-hidden="true" data-to-come="" style={{ boxSizing: "border-box", width: z.side, height: z.side,
          borderRadius: T.radius.pill, border: `${z.edge} solid ${T.board.place}` }}/>
      ))}
    </span>
  );
}

/** How long one Tier 2 line stays before the next (§10: every 8 s). */
export const INSIGHT_MS = 8000;

/**
 * Whose turn it is among the lines. THE SMART LINE (TV_GRAPHICS §7): the first
 * line is the one that answers the ball, so when it changes the turn goes back
 * to it and its 8 s begin again; while nothing happens the lines take turns.
 * @param {string[]} lines  @param {boolean} [still]  paused, or held under a pointer
 */
export function useTurn(lines, still = false) {
  const head = lines[0], n = lines.length;
  const [at, setAt] = useState({ head, turn: 0 });
  if (at.head !== head) setAt({ head, turn: 0 });
  useEffect(() => {
    if (n < 2 || still) return undefined;
    const t = setInterval(() => setAt((x) => ({ ...x, turn: x.turn + 1 })), INSIGHT_MS);
    return () => clearInterval(t);
  }, [n, still, head]);
  return at.head === head ? at.turn : 0;
}

/**
 * Tier 2 — one line that takes turns (§10). It moves on every 8 s; it holds
 * while the pointer is over it or focus is in it; it has a real pause button
 * (WCAG 2.2.2), 44px, labelled for what it will do; and it is not a live
 * region, so a screen reader is not interrupted every 8 s. Under reduced
 * motion the new line cuts in rather than slides (GLOBAL_CSS). One line does
 * not rotate and needs no button. `hushed`: a card is standing on the board, and
 * two things never talk at once (TV_GRAPHICS §2): the line keeps its place and
 * says nothing until the card has gone.
 */
export function Insight({ lines = [], testid = "board-insight", hushed = false }) {
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const turn = useTurn(lines, paused || held);
  const n = lines.length;
  if (!n) return null;
  const B = T.board;
  const at = turn % n;
  const rotating = n > 1;
  return (
    <div data-testid={testid} data-paused={rotating ? String(paused) : undefined}
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false); }}
      style={{ display: "flex", alignItems: "center", gap: T.space.sm, borderTop: `1px solid ${B.rule}`,
        marginTop: T.space.sm, paddingTop: T.space.sm, minHeight: rotating ? "44px" : undefined }}>
      <p key={at} className={rotating ? "os-insight-in" : undefined} data-testid={`${testid}-line`}
        style={{ flex: 1, minWidth: 0, margin: 0, fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.35, color: B.figure, visibility: hushed ? "hidden" : undefined }}>
        <span className="sr-only">{rotating ? `Insight ${at + 1} of ${n}: ` : "Insight: "}</span>
        {lines[at]}
      </p>
      {rotating && (
        <button type="button" onClick={() => setPaused((p) => !p)} data-testid={`${testid}-pause`}
          aria-label={paused ? "Play the rotating line" : "Pause the rotating line"}
          className="pressBtn"
          style={{ flexShrink: 0, width: "44px", height: "44px", padding: 0, display: "flex", alignItems: "center",
            justifyContent: "center", borderRadius: T.radius.md, cursor: "pointer", background: "transparent",
            border: `1px solid ${B.rule}`, color: B.figure, fontSize: "20px" }}>
          <Icon name={paused ? "play" : "pause"} size={20}/>
        </button>
      )}
    </div>
  );
}

/** The text of the last-wicket row, without its label (lib/announce.js lastWicketWords(); board-rows.test.mjs). */
export const lastWicketText = lastWicketWords;

/**
 * The freshness row's words, ticking. Its own state, so the once-a-second
 * tick re-renders these words and nothing else on the board; a tick that
 * would say the same words changes nothing (React drops an equal state).
 * Not a live region: a screen reader is not told the time every second.
 */
export function Freshness({ at = null, status = null, held = null, testid = "board-updated" }) {
  const [said, setSaid] = useState(() => freshnessWords({ at, status, held }));
  useEffect(() => {
    setSaid(freshnessWords({ at, status, held }));
    if (at == null) return undefined;
    const t = setInterval(() => setSaid(freshnessWords({ at, status, held })), 1000);
    return () => clearInterval(t);
  }, [at, status, held]);
  if (!said) return null;
  return (
    <p data-testid={testid} style={{ margin: 0, fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.35, color: T.board.dim,
      fontVariantNumeric: "tabular-nums" }}>
      {said}
    </p>
  );
}

/**
 * The line under the total, broken only where it reads: a figure keeps the
 * word before it ("RRR 8.43", "off 66" — "RRR" never ends a line and "8.43"
 * never starts one), and a part's " ·" stays at the end of its line, never
 * the start of the next. At 390px the line began "· RRR 8.66", at 320px
 * "RRR" sat apart from "8.43" (interface review, 11 Nov 2026). The text is
 * the same, word for word.
 * `state` is the part of it that says how the match stands, at full strength
 * beside the total on every scoreboard (TV_GRAPHICS §9).
 * @param {{ text: any, state?: string | null, size?: string, testid?: string }} props
 */
export function SubLine({ text, state = null, size = "16px", testid = "board-state" }) {
  if (typeof text !== "string" || (!state && !text.includes(" · "))) return text;
  const parts = text.split(" · ");
  const held = (p) => p === state ? <b data-testid={testid} style={{ color: T.board.figure, fontWeight: 600, fontSize: size, whiteSpace: p.length < 24 ? "nowrap" : undefined }}>{p}</b> : p.split(/(\S+ \d[\d.]*)/).map((s, j) => (j % 2 ? <span key={j} style={{ whiteSpace: "nowrap" }}>{s}</span> : s));
  return parts.map((p, i) => (
    <Fragment key={i}>
      {held(p)}
      {i < parts.length - 1 && <><span style={{ whiteSpace: "nowrap" }}>{" ·"}</span>{" "}</>}
    </Fragment>
  ));
}

/**
 * The bat beside the batter on strike (Kameel, 28 Dec 2026: it was a dot). A
 * shape as well as a colour; the words "on strike" are the caller's, hidden
 * beside it, so a reader who hears the board is told too. The other batter
 * keeps the room for it, so a change of strike moves neither name. Taller than
 * its line and wider than the dot, it gives the difference back: on a small
 * phone a batter's figures stay on his line, and the board is no taller.
 */
export const StrikeBat = ({ on, style = {}, ...rest }) => (
  <Icon name="bat" size="1.15em" fill="currentColor" strokeWidth={2} data-testid={on ? "strike-bat" : undefined} {...rest} style={{ marginBlock: "-0.25em", marginLeft: "-0.25em", ...style, visibility: on ? "visible" : "hidden" }}/>
);

export function Board({ team, total, wickets, overs, sub, state = null, batters = [], partnership, bowler, thisOver = [], toCome = 0, lastOver = null, insight, compact = false,
  size = "pad", testid = "board", extra = null, lastWicket, updated, estimate = null, tags = [], hushed = false }) {
  // On the pad the total is figure.board, 56 on a phone and 72 on a tablet;
  // the size comes from `.os-board-total` because an inline style cannot say
  // "from 768px". On a card it is figure.lg.
  const pad = size === "pad";
  const { fontSize: _padSize, ...boardRole } = T.role.figure.board;
  const big = pad ? boardRole : T.role.figure.lg;
  // Read here, not at import: the rule for every token (tokens.js). The board
  // tokens never switch, but the rule is simpler kept without exceptions.
  const B = T.board, mono = T.type.mono;
  const said = [team, `${total ?? 0} for ${wickets ?? 0}`, overs != null ? `${overs} overs` : null].filter(Boolean).join(", ");
  // The striker lit, the other end dim (§10.3). Only when the board knows who
  // is on strike: without that, neither is dimmed.
  const marked = batters.some((b) => b.onStrike);
  const lines = (Array.isArray(insight) ? insight : insight ? [insight] : []).filter(Boolean);
  const over = thisOver.length > 0 || toCome > 0 || lastOver != null;
  return (
    <section data-testid={testid} aria-label={`Scoreboard: ${said}`}
      style={{ background: B.face, color: B.figure, borderRadius: T.radius.lg, padding: `${compact ? T.space.sm : T.space.md} ${T.space.lg}`,
        fontFamily: mono, fontVariantNumeric: "tabular-nums", border: `1px solid ${B.rule}` }}>
      {/* The total: the team, the overs and the target or rates on the left,
          the figures on the right, as a board has them. The left column sits
          beside the total rather than under it, so the board is no taller
          than its figures need (step 2: the pad fits a phone). */}
      {/* Wraps only where the team's column would be under 6em beside the total: at 200% zoom on a phone the total sits under it (I32). */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: T.space.md }}>
        <div style={{ minWidth: 0, flex: "1 1 6em", display: "grid", gap: "2px" }}>
          {/* The team's name wraps rather than ending in an ellipsis: beside a 56px total on a 320px phone the column is
              under 100px, and "WESTVILL…" does not say which side is batting (I32). */}
          <div style={{ ...T.role.label, color: B.dim, overflowWrap: "anywhere" }}>
            {team}
          </div>
          {(overs != null || sub) && (
            <div style={{ display: "flex", alignItems: "baseline", gap: `0 ${T.space.sm}`, flexWrap: "wrap" }}>
              {overs != null && (
                <span style={{ ...T.role.figure.md, color: B.figure }}>
                  <Figure value={overs} testid={`${testid}-overs`}/>
                </span>
              )}
              {sub && <span style={{ ...T.role.body, fontSize: "14px", lineHeight: 1.35, color: B.dim }} data-testid={`${testid}-sub`}><SubLine text={sub} state={state} testid={`${testid}-state`}/></span>}
            </div>
          )}
        </div>
        <div className={pad ? "os-board-total" : "os-board-card-total"} style={{ ...big, color: B.figure, whiteSpace: "nowrap", flexShrink: 0 }} data-testid={`${testid}-total`}>
          <Figure value={total ?? 0} testid={`${testid}-runs`}/>
          <span style={{ color: B.dim }}>/</span>
          <Figure value={wickets ?? 0} testid={`${testid}-wickets`}/>
        </div>
      </div>
      {/* A screen's own row under the second line — the rate track (SCRBRD-133 §3.5). The pad passes none. */}
      {extra && <div style={{ marginTop: T.space.xs }}>{extra}</div>}
      {/* CRI-1.8: the win estimate read off the par line, labelled as the estimate it is. */}
      {estimate && (
        <p data-testid={`${testid}-estimate`} style={{ margin: `${T.space.xs} 0 0`, fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.35,
          color: B.dim, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>
          {estimate}
        </p>
      )}

      {(batters.length > 0 || partnership || bowler || over || tags.length > 0) && (
        <div style={{ borderTop: `1px solid ${B.rule}`, marginTop: T.space.sm, paddingTop: compact ? T.space.xs : T.space.sm, display: "grid", gap: T.space.xs }}>
          {batters.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: `${T.space.xs} ${T.space.lg}` }}>
              {batters.map((b) => {
                const lit = !b.out && (!marked || b.onStrike);
                return (
                  <span key={b.name} data-testid={`${testid}-batter`} data-on-strike={b.onStrike ? "true" : undefined} data-out={b.out || undefined}
                    style={{ ...T.role.figure.sm, color: lit ? B.figure : B.dim, overflowWrap: "anywhere" }}>
                    {/* The on-strike marker is a shape as well as a colour, and is said. */}
                    <StrikeBat on={!!b.onStrike} style={{ color: B.lime, marginRight: T.space.xs }}/>
                    {b.onStrike && <span className="sr-only">on strike: </span>}
                    {b.out && <span className="sr-only">out: </span>}
                    <span style={{ fontFamily: T.type.body }}>{b.name}</span>{" "}
                    <Figure value={b.runs ?? 0}/>
                    {b.balls != null && <span style={{ color: B.dim }}> ({b.balls})</span>}
                  </span>
                );
              })}
            </div>
          )}
          {/* The stand under the batters, the bowler across from it, and his
              over on a row of its own beneath him: a full over of chips does
              not fit beside a name at 390 wide, and a row that wraps only
              sometimes would move the pad's keys under the scorer's thumb. */}
          {(partnership || bowler) && (
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: `${T.space.xs} ${T.space.sm}` }}>
              {partnership && (
                <span data-testid={`${testid}-partnership`} style={{ ...T.role.figure.sm, color: B.figure, overflowWrap: "anywhere" }}>
                  <span style={{ fontFamily: T.type.body, color: B.dim }}>Partnership</span>{" "}
                  <Figure value={partnership.runs ?? 0}/>
                  {partnership.balls != null && <span style={{ color: B.dim }}> ({partnership.balls})</span>}
                </span>
              )}
              {bowler && (
                <span data-testid={`${testid}-bowler`} data-resting={bowler.resting || undefined} style={{ ...T.role.figure.sm, color: bowler.resting ? B.dim : B.figure, overflowWrap: "anywhere", marginLeft: "auto" }}>
                  <span style={{ fontFamily: T.type.body }}>{bowler.name}</span>{" "}
                  <Figure value={`${bowler.wickets ?? 0}/${bowler.runs ?? 0}`}/>
                  {bowler.overs != null && <span style={{ color: B.dim }}> ({bowler.overs})</span>}
                </span>
              )}
            </div>
          )}
          {(over || tags.length > 0) && (
            <div data-testid={`${testid}-over`}
              style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: T.space.xs }}>
              {/* SCRBRD-133 §5.2 rows 7, 9 (EXPERIENCE_PASS C5): "Free hit" and "Hat-trick ball", words beside
                  the chips, still; spectator boards only (lib/moments.js boardTags()), the pad passes none. */}
              {tags.map((t) => (
                <span key={t} data-testid={`${testid}-tag`} style={{ fontFamily: T.type.body, fontSize: "13px", fontWeight: 700, lineHeight: 1.2,
                  color: B.lime, border: `1px solid ${B.lime}`, borderRadius: T.radius.pill, padding: "2px 8px", whiteSpace: "nowrap" }}>{t}</span>
              ))}
              <Over marks={thisOver} toCome={toCome} last={lastOver} testid={`${testid}-over`}/>
            </div>
          )}
        </div>
      )}

      {/* CRI-1.1: the fixed rows — the last wicket, then how fresh the board
          is. Under the over and above the rotating line, so neither moves
          when the other changes. */}
      {(lastWicket || (updated && (updated.at != null || updated.status || updated.held))) && (
        <div style={{ borderTop: `1px solid ${B.rule}`, marginTop: T.space.sm, paddingTop: compact ? T.space.xs : T.space.sm, display: "grid", gap: "2px" }}>
          {lastWicket && (
            <p data-testid={`${testid}-last-wicket`} style={{ margin: 0, fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.35, color: B.figure,
              overflowWrap: "anywhere", fontVariantNumeric: "tabular-nums" }}>
              <span style={{ color: B.dim }}>Last wicket</span>{" "}{lastWicketText(lastWicket)}
            </p>
          )}
          {updated && <Freshness at={updated.at ?? null} status={updated.status ?? null} held={updated.held ?? null} testid={`${testid}-updated`}/>}
        </div>
      )}

      {lines.length > 0 && <Insight lines={lines} testid={`${testid}-insight`} hushed={hushed}/>}
    </section>
  );
}
