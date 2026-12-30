import { useEffect, useMemo, useRef } from "react";
import { T, GLOBAL_CSS } from "../design/tokens.js";
import { Figure, StrikeBat, useTurn } from "../ui/board.jsx";
import { aboutWhom, boardInsights } from "../scorer/signals.js";
import { teamOf, fieldingTeamOf, sidesOf, sideOfTeam } from "../lib/matchCentre.js";
import { cardModel } from "../lib/matchCard.js";
import { MomentMark, OverSummary } from "../views/matchcentre/spectator.jsx";
import { boardTags } from "../lib/moments.js";
import { useArrivals, useMoments, useTicker } from "../views/matchcentre/live.js";
import { DAYLIGHT_DIM, bandOf, boardOf, clockAt, displayState, holdPages, parOf, sideSectors, trackOf } from "./data.js";
import { RateTrack } from "../ui/parTrack.jsx";
import { estimateLine } from "../lib/par.js";
import { standingOf } from "../lib/superOver.js";
import { Chips, DisplayPanel } from "./panels.jsx";
import { useHoldPage, useRotation } from "./Rotation.jsx";
import { FOW_MS } from "./rotation.js";
import { SHOW_MS } from "../lib/moments.js";

/**
 * THE GROUND DISPLAY (SCRBRD-133 G1): the Board, edge to edge and black, as a
 * fixed band; beneath it one panel at a time (display/rotation.js); a moment
 * in the Board's corner, never over the total. One component, two feeds (D11):
 *
 *   /display/:match         the public projection (display/PublicDisplay.jsx):
 *                           signed in as nothing, names by the server's rule
 *                           (D1, D3), nothing on it pressed
 *   the Match Centre's      the signed-in fold and names (views/matchcentre/
 *   Big screen              bigscreen.jsx), with its Exit button and Escape,
 *                           and Space to pause the rotation
 *
 * It reads nothing itself: what it is given is all it can show. No sponsor
 * (D13), no broadcast_state() (083 §5.2), no retirement card and no reason
 * (D8), no pressure figure (D4). The one percentage is CRI-1.8's par
 * estimate (Kameel, 23 Oct), labelled, where par defines one; Stitch's own
 * win-probability widget stays parked (9 Dec, Q3).
 *
 * THE BAND (redesign slice 23; Kameel, 9 Dec: "One panel, Stitch's top
 * band"): the status sentence — the public page's own, the chase said as a
 * sentence ("… need 16 runs off 21 balls") — then the total, and beside it
 * the labelled figures: CRR, RRR in a chase, and par with its margin where
 * par applies (data.js bandOf()), over the rate track that draws the two
 * figures it compares (G2, §3), from the par report it is given. One panel at
 * a time beneath it, as before; no second, denser mode.
 *
 * SIZES (§2.6): every one is max(floor, vmin) — the 12px floor is the max()'s
 * first argument everywhere, so a phone in portrait never goes under it and a
 * 1080p TV reads from the boundary. THE THREE LAYOUTS are the same markup:
 * 16:9 (the total beside the team, the overs and the second line), 4:3 (the
 * same, the rows wrapping rather than shrinking), portrait (the Board stacks).
 *
 * SETTINGS (D14, the URL's): Daylight lifts board.dim one step, rules the
 * Board's rows at 2px and thickens the chips' outlines — the board's black,
 * white and lime do not move. Long dwell is 24 s a panel. Reduce motion sets
 * `data-reduce-motion` on the root, which GLOBAL_CSS turns into cuts.
 */

/** The display's sheet — a function, so the tokens are read at render, never at import (tokens.js's rule). */
const sheet = () => `
.dv-root{position:fixed;inset:0;z-index:3000;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;
  background:var(--dv-face);color:var(--dv-figure);font-family:${T.type.mono};font-variant-numeric:tabular-nums;
  padding:max(12px,2.4vmin) max(16px,3.2vmin);gap:max(8px,1.6vmin);font-size:max(12px,2.2vmin)}
.dv-root[data-public="true"]{cursor:none;user-select:none;-webkit-user-select:none}
.dv-root[data-public="false"]{padding-top:calc(max(12px,2.4vmin) + 56px)}
.dv-root *{box-sizing:border-box}
.dv-board{position:relative;flex:0 0 auto;display:grid;gap:max(4px,0.8vmin);transition:opacity 1100ms ${T.motion.ease}}
.dv-top{display:flex;align-items:flex-end;justify-content:space-between;gap:max(8px,2vmin);min-width:0}
.dv-left{display:grid;gap:max(2px,0.6vmin);min-width:0}
.dv-team{font-family:${T.type.body};font-weight:700;font-size:max(14px,3.2vmin);line-height:1.15;letter-spacing:.04em;text-transform:uppercase;color:var(--dv-figure);overflow-wrap:anywhere}
.dv-sides{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 max(8px,1.6vmin);margin:0;font-size:inherit;font-weight:inherit}
.dv-sides .dv-team[data-batting="false"]{color:var(--dv-dim)}
.dv-sides .dv-v{font-family:${T.type.body};font-size:max(12px,2.4vmin);color:var(--dv-dim)}
.dv-sides .dv-tag{margin-left:max(4px,0.8vmin);vertical-align:middle}
.dv-board[data-pre="true"] .dv-sides .dv-team{font-size:max(20px,6vmin)}
.dv-overs{font-size:max(32px,10vmin);line-height:1}
.dv-overs small{font-family:${T.type.body};font-size:max(12px,2.4vmin);color:var(--dv-dim);margin-left:max(4px,1vmin)}
.dv-sub{font-family:${T.type.body};font-size:max(20px,6vmin);line-height:1.12;color:var(--dv-lime);overflow-wrap:anywhere}
.dv-state{font-family:${T.type.body};font-weight:700;font-size:max(18px,5vmin);line-height:1.15;color:var(--dv-figure);margin:0;overflow-wrap:anywhere}
.dv-sentence{font-family:${T.type.body};font-weight:600;font-size:max(18px,5vmin);line-height:1.15;color:var(--dv-lime);margin:0;overflow-wrap:anywhere}
.dv-opens{font-family:${T.type.body};font-size:max(16px,3.6vmin);line-height:1.25;color:var(--dv-dim);margin:0}
.dv-band{display:flex;flex-wrap:wrap;gap:max(6px,1.2vmin) max(16px,4vmin);margin:0;padding:0}
.dv-band>div{display:grid;gap:max(2px,0.3vmin);min-width:0}
.dv-band dt{font-family:${T.type.body};font-weight:700;font-size:max(12px,2.2vmin);line-height:1.1;letter-spacing:.06em;text-transform:uppercase;color:var(--dv-dim)}
.dv-band dd{margin:0;display:flex;align-items:baseline;gap:max(4px,1vmin);white-space:nowrap}
.dv-band .dv-bfig{font-size:max(20px,5.4vmin);line-height:1}
.dv-band .dv-bnote{font-family:${T.type.body};font-size:max(12px,2.4vmin);color:var(--dv-lime);font-weight:600}
.dv-trackrow{display:flex;flex-wrap:wrap;align-items:center;gap:max(4px,0.8vmin) max(12px,2.4vmin);min-width:0}
.dv-track{flex:1 1 max(160px,24vmin);max-width:max(240px,48vmin)}
.dv-trackrow:has(.dv-estimate) .dv-track{flex-grow:0}
.dv-estimate{white-space:nowrap}
.dv-note{font-family:${T.type.body};font-size:max(12px,2.4vmin);line-height:1.3;color:var(--dv-figure);margin:0}
.dv-total{font-size:max(56px,26vmin);line-height:.92;font-weight:500;white-space:nowrap}
.dv-total .dv-slash{color:var(--dv-dim)}
.dv-row{display:flex;flex-wrap:wrap;align-items:center;gap:max(4px,0.8vmin) max(12px,3vmin);border-top:var(--dv-rule-w) solid var(--dv-rule);padding-top:max(4px,0.8vmin)}
.dv-batters{font-size:max(16px,4.4vmin)}
.dv-batter{white-space:nowrap}
.dv-batter[data-on-strike="false"]{color:var(--dv-dim)}
.dv-mark{color:transparent;margin-right:.3em}
.dv-batter[data-on-strike="true"] .dv-mark{color:var(--dv-lime)}
.dv-bowlrow{font-size:max(16px,3.6vmin);justify-content:space-between}
.dv-name{font-family:${T.type.body};font-weight:600}
.dv-dim{color:var(--dv-dim)}
.dv-fig{font-family:${T.type.mono};font-variant-numeric:tabular-nums}
.dv-chips{display:inline-flex;flex-wrap:wrap;gap:max(4px,0.8vmin);align-items:center}
.dv-root [data-chip="extra"]{border:var(--dv-chip-w) solid var(--dv-chip-edge)}
.dv-tag{font-family:${T.type.body};font-weight:700;font-size:max(12px,2.4vmin);border:var(--dv-chip-w) solid var(--dv-lime);color:var(--dv-lime);border-radius:999px;padding:0 .6em}
.dv-insight{font-family:${T.type.body};font-size:max(12px,2.4vmin);line-height:1.3;color:var(--dv-figure);border-top:var(--dv-rule-w) solid var(--dv-rule);padding-top:max(4px,0.8vmin);margin:0}
.dv-panel{position:relative;flex:1 1 auto;min-height:0;overflow:hidden;border-top:var(--dv-rule-w) solid var(--dv-rule);padding-top:max(8px,1.6vmin);transition:opacity 1100ms ${T.motion.ease}}
.dv-panel section{display:grid;gap:max(4px,1vmin);align-content:start}
.dv-panel p{margin:0}
.dv-panel>.dv-cardbox{position:absolute;inset:0;height:auto;z-index:2;container-type:size;background:var(--dv-face);padding-top:max(8px,1.6vmin)}
.dv-card{width:100%;height:min(100cqh,75cqw);overflow:hidden;display:grid;align-content:center;gap:1cqh;padding:3cqh 3cqw;background:var(--dv-figure);color:var(--dv-face);
  border-left:max(6px,1vmin) solid var(--dv-dim);border-radius:${T.radius.md};font-family:${T.type.body};line-height:1.15}
.dv-cardtitle{font-size:max(12px,min(8cqh,4cqw));font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.dv-cardname{font-size:max(18px,min(22cqh,8cqw));font-weight:700;overflow-wrap:anywhere}
.dv-cardline{font-size:max(14px,min(10cqh,5cqw));font-weight:500;overflow-wrap:anywhere}
.dv-card dl{margin:2cqh 0 0;display:flex;flex-wrap:wrap;gap:1cqh 5cqw}
.dv-card dt{font-size:max(12px,min(7cqh,3.4cqw));font-weight:500}
.dv-card dd{margin:0;font-family:${T.type.mono};font-variant-numeric:tabular-nums;font-size:max(16px,min(15cqh,6cqw));font-weight:600}
.dv-panel>div{height:100%}
/* A panel that fits the room left (the worm, slice 23): every row its own height; the plot 30vmin, shrinking to 48px
   where the room is less, so the source line under it is never cut. The figure and the
   sourced wrapper are grids by their own inline style, so the column is set over them here, for this panel alone. */
.dv-panel section.dv-fill{height:100%;display:flex;flex-direction:column}
.dv-fill>h2,.dv-fill [data-sourced]>p,.dv-fill figure>:not([role="img"]){flex-shrink:0}
.dv-fill>[data-sourced]{flex:1 1 auto;min-height:0;display:flex !important;flex-direction:column}
.dv-fill figure{flex:0 1 auto;min-height:0;display:flex !important;flex-direction:column}
.dv-fill figure>[role="img"]{flex:0 1 max(110px,30vmin);min-height:48px}
.dv-title{display:block;font-family:${T.type.body};font-weight:700;font-size:max(14px,3.2vmin);line-height:1.2;letter-spacing:.06em;text-transform:uppercase;color:var(--dv-dim);margin:0}
.dv-text{font-size:max(16px,3.6vmin);line-height:1.3}
.dv-small{font-size:max(12px,2.4vmin);line-height:1.3}
.dv-list{list-style:none;margin:0;padding:0;display:grid;gap:max(4px,0.8vmin)}
.dv-over{display:flex;flex-wrap:wrap;align-items:center;gap:max(4px,0.8vmin) max(10px,2vmin);color:var(--dv-dim)}
.dv-over[data-lit="true"]{color:var(--dv-figure)}
.dv-over-no{min-width:2ch;text-align:right}
.dv-score{margin-left:auto}
.dv-grid2{display:grid;grid-template-columns:1fr 1fr;gap:max(6px,1.2vmin) max(12px,3vmin)}
.dv-share{display:grid;grid-template-columns:minmax(0,max-content) minmax(40px,1fr) max-content;align-items:center;gap:max(6px,1.2vmin)}
li.dv-share{grid-template-columns:3ch minmax(40px,1fr) max-content minmax(0,1.4fr)}
.dv-bar{display:block;height:max(8px,1.6vmin);background:var(--dv-rule);border-radius:999px;overflow:hidden}
.dv-bar>span{display:block;height:100%;background:var(--dv-lime);border-radius:999px}
.dv-table{border-collapse:collapse;width:100%}
.dv-table th,.dv-table td{text-align:right;padding:max(2px,0.4vmin) max(6px,1.2vmin);border-top:var(--dv-rule-w) solid var(--dv-rule);font-weight:400}
.dv-table th[scope="row"],.dv-table thead th:first-child{text-align:left;font-family:${T.type.body};font-weight:600}
.dv-table thead th{color:var(--dv-dim);border-top:none}
.dv-bowlers tbody tr{color:var(--dv-dim)}
.dv-bowlers tbody tr[data-now="true"]{color:var(--dv-figure)}
.dv-bowlers tr[data-now="true"] .dv-mark{color:var(--dv-lime)}
.dv-bowlers .dv-w{font-weight:600}
.dv-target{font-size:max(16px,3.6vmin);line-height:1.2}
.dv-fell{list-style:none;margin:0;padding:0;display:grid;grid-auto-flow:column;grid-template-rows:repeat(5,auto);grid-template-columns:1fr 1fr;gap:max(2px,0.4vmin) max(12px,3vmin)}
.dv-fell li{display:grid;grid-template-columns:2ch 6ch 8ch minmax(0,1fr);gap:max(6px,1.2vmin);align-items:baseline;border-top:var(--dv-rule-w) solid var(--dv-rule);padding-top:max(2px,0.4vmin)}
.dv-fell .dv-name{overflow-wrap:anywhere}
.dv-summary{gap:max(4px,0.8vmin)!important}
.dv-sum{display:grid;gap:max(2px,0.4vmin)}
.dv-sumhead{display:flex;justify-content:space-between;align-items:baseline;gap:max(8px,2vmin);margin:0;font-size:max(14px,3.2vmin);line-height:1.2;font-weight:400;border-bottom:var(--dv-rule-w) solid var(--dv-rule)}
.dv-sumov{font-size:max(12px,2.4vmin)}
.dv-sum .dv-list{gap:0;align-content:start}
.dv-sumline{color:var(--dv-lime);font-family:${T.type.body};font-weight:600}
.dv-panel section.dv-areasec{height:100%;display:flex;flex-direction:column}
.dv-areasec>h2{flex-shrink:0}
.dv-areas{flex:1 1 auto;min-height:0;display:flex;justify-content:space-around;gap:max(12px,3vmin);padding-bottom:max(2px,0.4vmin)}
.dv-area{margin:0;min-height:0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:max(4px,0.8vmin)}
.dv-area figcaption{flex-shrink:0;display:grid;justify-items:center;text-align:center}
.dv-wheel{flex:1 1 auto;min-height:48px;max-height:30vmin;aspect-ratio:1}
.dv-fact{display:grid;gap:max(2px,0.4vmin)}
.dv-factrow{display:flex;justify-content:space-between;gap:max(8px,1.6vmin)}
.dv-dl{margin:0;display:grid;gap:max(4px,0.8vmin)}
.dv-dl>div{display:flex;gap:max(8px,2vmin)}
.dv-dl dd{margin:0}
.dv-stale{position:absolute;right:max(16px,3.2vmin);bottom:max(8px,1.6vmin);font-family:${T.type.body};font-size:max(12px,2.4vmin);color:var(--dv-dim);background:var(--dv-face);padding:0 .4em}
.dv-gone{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:max(16px,4vmin);
  background:var(--dv-face);font-family:${T.type.body};font-size:max(20px,6vmin);color:var(--dv-figure)}
.dv-exit{position:absolute;top:max(8px,1.6vmin);right:max(8px,1.6vmin);z-index:3;min-height:48px;padding:0 ${T.space.lg};border-radius:999px;
  border:1px solid var(--dv-rule);background:var(--dv-face);color:var(--dv-figure);font-family:${T.type.body};font-size:16px;font-weight:600;cursor:pointer}
.dv-root[data-sleeping="true"] .dv-board{opacity:.4}
@keyframes dvPanelIn{from{opacity:0}to{opacity:1}}
.os-panel-in{animation:dvPanelIn ${T.motion.panel} ${T.motion.ease} both}
/* 4:3 — a projector: the same bands; the Board's rows wrap rather than shrink (flex-wrap above). */
/* Portrait — a phone on a stand, a rotated monitor: the Board stacks. */
@media (orientation: portrait){
  .dv-top{flex-direction:column;align-items:flex-start}
  .dv-batters{flex-direction:column;align-items:flex-start}
  .dv-grid2{grid-template-columns:1fr}
  .dv-fell{grid-auto-flow:row;grid-template-rows:none;grid-template-columns:1fr}
  .dv-sum .dv-grid2{grid-template-columns:1fr 1fr}
  li.dv-share{grid-template-columns:3ch minmax(40px,1fr) max-content}
  li.dv-share .dv-name{grid-column:1 / -1}
}
`;

/** The Tier 2 line, taking its 8 s turn — with no pause button: nothing on the ground display is pressed. */
function DisplayInsight({ lines, paused, hushed = false }) {
  const turn = useTurn(lines, paused);
  const n = lines.length;
  if (!n) return null;
  const at = turn % n;
  // A card is standing on the board: the line keeps its place and says nothing (TV_GRAPHICS §2).
  return <p key={at} className={`dv-insight${n > 1 ? " os-insight-in" : ""}`} data-testid="display-insight" style={hushed ? { visibility: "hidden" } : undefined}>{lines[at]}</p>;
}

/**
 * The display's title (redesign slice 2; DESIGN_DIRECTION §2.2, §3.5 Flow C):
 * both sides, in full, on every panel, the home side first as the match card
 * has it with no reader of its own; the side batting in the figure's white
 * with the word "Batting", the other dim. Q13 (Kameel, 19 Nov: "the ground
 * display may always name the other school; it's a team fact"): the other
 * side is named whether or not its school is on SCRBRD.
 * @param {{match: any, batting?: "home" | "away" | null, tp: string}} p
 */
function SidesTitle({ match, batting = null, tp }) {
  const sides = sidesOf(match);
  const side = (/** @type {"home" | "away"} */ end) => (
    <span className="dv-team" data-end={end} data-batting={batting == null || batting === end ? "true" : "false"} data-testid={`${tp}-side-${end}`}>
      {sides[end].full}
      {batting === end && <span className="dv-tag" data-testid={`${tp}-batting`}>Batting</span>}
    </span>
  );
  return <h1 className="dv-sides" data-testid={`${tp}-title`}>{side("home")}<span className="dv-v">v</span>{side("away")}</h1>;
}

/** The Board band (§2.2 B): both sides, then total, overs, the second line, the pair, the stand, the bowler, this over. */
function DisplayBoard({ match, state, shownRuns, moment, overSummary, paused, announce, tp, par, card, tags = [], innings = null }) {
  const props = boardOf(state, par);
  if (!props) {
    // Before the first ball (slice 23): both sides large, where the match stands in the card's own words — "Starts
    // at 09:30 · Main Oval", "in 12 min" in its last hour, or the toss — and what happens next. Never a source line,
    // never a projection.
    const said = [card.sentence.text, card.soon].filter(Boolean).join(" · ");
    return (
      <div className="dv-board" data-testid="display-board" data-pre="true">
        <SidesTitle match={match} tp={tp}/>
        {said && <p className="dv-sub" data-testid={`${tp}-sentence`} style={{ margin: 0 }}>{said}</p>}
        <p className="dv-opens" data-testid={`${tp}-opens`}>The board opens with the first ball.</p>
      </div>
    );
  }
  const side = teamOf(match, state.inn);
  const track = trackOf(state, par, side.short);
  const band = bandOf(state, par, track);
  // CRI-1.8 (Kameel, 23 Oct; SCENARIO_AND_TREND Q1 "Leave it as shipped"): the par estimate, labelled, where par
  // defines one, the sides by name only — under the band, as before slice 23. Not Stitch's widget (Q3: parked).
  const estimate = estimateLine({ inn: state.inn, target: state.target, par,
    sides: { batting: side.short, fielding: fieldingTeamOf(match, state.inn).short } });
  const insight = aboutWhom(boardInsights(state.inn, { target: state.target, overs: state.overs, format: match?.format }));
  const marked = props.batters.some((b) => b.onStrike);
  // How the match stands, unless the band (par), a super over's own block or the sentence is saying it.
  const how = state.inn.superOver == null && ["chase", "lead", "stopped"].includes(card.sentence.state)
    && (state.target != null || standingOf(state.played, state.index)) ? props.state : null;
  const sentence = !how ? card.sentence.text : card.sentence.state === "stopped" ? "Play stopped" : null;
  return (
    <div className="dv-board" data-testid="display-board" aria-label={`Scoreboard: ${side.full}, ${props.total} for ${props.wickets}, ${props.overs} overs`}>
      <MomentMark moment={moment} big announce={announce} innings={innings} place="board"/>
      <SidesTitle match={match} batting={sideOfTeam(match, state.inn)} tp={tp}/>
      {/* The status sentence, exactly the public page's (public/reads.js storyCard()). A chase or a lead is said beside
          the total, in the scoreboard's words (TV_GRAPHICS §9), and not here too: of those only "Play stopped" is left. */}
      {sentence && <p className="dv-sentence" data-testid={`${tp}-sentence`}>{sentence}</p>}
      <div className="dv-top">
        <div className="dv-left">
          <div className="dv-overs"><Figure value={props.overs} testid="display-overs"/><small>overs</small></div>
          {how && <p className="dv-state" data-testid={`${tp}-state`}>{how}</p>}
          {band && band.figures.length > 0 && (
            <dl className="dv-band" data-testid={`${tp}-band`}>
              {band.figures.map((f) => (
                <div key={f.key} data-testid={`${tp}-band-${f.key}`}>
                  <dt>{f.label}</dt>
                  <dd><span className="dv-bfig"><Figure value={f.figure}/></span>{f.note && <span className="dv-bnote">{f.note}</span>}</dd>
                </div>
              ))}
            </dl>
          )}
          {band?.note && <p className="dv-note" data-testid={`${tp}-note`}>{band.note}</p>}
          {/* The line and its ticks under the band, whose figures it draws: said once, in the band (slice 23). */}
          {(track || estimate) && (
            // The track and the estimate share a row where there is room, so the band adds no height to the Board.
            <div className="dv-trackrow">
              <RateTrack track={track} textClass="dv-small dv-track" testid={`${tp}-rate-track`} words={!band?.figures.length}
                palette={{ line: "var(--dv-dim)", bar: "var(--dv-lime)", dot: "var(--dv-figure)", text: "var(--dv-dim)", gap: "var(--dv-lime)" }}/>
              {/* CRI-1.8: the win estimate off the par line, labelled as the estimate it is; the sides by name only. */}
              {estimate && <div className="dv-small dv-dim dv-estimate" data-testid={`${tp}-estimate`}>{estimate}</div>}
            </div>
          )}
        </div>
        <div className="dv-total" data-testid={`${tp}-total`}>
          <Figure value={shownRuns ?? props.total}/><span className="dv-slash">/</span><Figure value={props.wickets}/>
        </div>
      </div>
      {(props.batters.length > 0 || props.partnership) && (
        <div className="dv-row dv-batters">
          {/* Keyed by the boy (his id), not his name: two batters shown by
              position are both "Batter", and a key they shared left a stale row
              behind when the names came back; nor by his place in the pair,
              which swaps on every change of strike and turns both figures
              over (PUBLIC_BY_TERMS §2.5; the public display alike). */}
          {props.batters.map((b, i) => (
            <span key={b.id ?? i} className="dv-batter" data-testid="display-batter" data-on-strike={!b.out && (!marked || b.onStrike) ? "true" : "false"} data-out={b.out || undefined}>
              <StrikeBat on={!!b.onStrike} className="dv-mark"/>
              {b.onStrike && <span className="sr-only">on strike: </span>}
              {b.out && <span className="sr-only">out: </span>}
              <span className="dv-name">{b.name}</span> <Figure value={b.runs ?? 0}/><span className="dv-dim"> ({b.balls})</span>
            </span>
          ))}
          {props.partnership && (
            <span className="dv-batter" data-testid="display-partnership"><span className="dv-name dv-dim">Partnership</span> <Figure value={props.partnership.runs}/>
              <span className="dv-dim"> ({props.partnership.balls})</span></span>
          )}
        </div>
      )}
      {(props.bowler || props.thisOver.length > 0 || props.toCome > 0) && (
        <div className="dv-row dv-bowlrow">
          {props.bowler && (
            <span className={`dv-batter${props.bowler.resting ? " dv-dim" : ""}`} data-testid="display-bowler" data-resting={props.bowler.resting || undefined}><span className="dv-name">{props.bowler.name}</span> <Figure value={`${props.bowler.wickets}/${props.bowler.runs}`}/>
              <span className="dv-dim"> ({props.bowler.overs})</span></span>
          )}
          <span className="dv-chips">
            <Chips marks={props.thisOver} toCome={props.toCome} last={props.lastOver}/>
            {state.inn.freeHit && <span className="dv-tag" data-testid="display-free-hit">Free hit</span>}
            {tags.includes("Hat-trick ball") && <span className="dv-tag" data-testid="display-hat-trick-ball">Hat-trick ball</span>}
          </span>
        </div>
      )}
      {insight.length > 0 && <DisplayInsight lines={insight} paused={paused} hushed={!!moment && moment.size !== "beat"}/>}
      <OverSummary item={overSummary} big announce={announce}/>
    </div>
  );
}

/** More than this many new lines in one read is a gap (the TV slept, §4.4): no interrupt for what is minutes old. */
const GAP = 6;

/**
 * @param {object} p
 * @param {any} p.match            asPublicMatch()'s or the Match Centre's fixture
 * @param {any[]} p.events         the log as folded (the fold's own input)
 * @param {any} p.fold             the fold context
 * @param {any[]} p.innings        the fold's innings, played
 * @param {string | null} p.result the result as the page says it
 * @param {boolean} p.settled      play has decided it
 * @param {any[]} p.commentary     the shared generator's lines
 * @param {boolean} p.ready        the first read is in (arrivals before it are not moments)
 * @param {{theme: string, dwell: "normal" | "long", reduceMotion: boolean}} p.settings
 * @param {{stale?: boolean, okAt?: number | null, gone?: boolean, sleeping?: boolean}} [p.status]
 * @param {(() => void) | null} [p.onClose]  the signed-in big screen's way out; none on the ground display
 * @param {boolean} [p.paused]     the signed-in big screen's Space
 * @param {any} [p.par]            the par report (GET …/par, G2), or null
 * @param {any[] | null} [p.sectors]  the whole side's runs by area, as the server sums them (/display: the public
 *                                 page's /shots read); none signed in, where the fold has them
 * @param {any} [p.card]           the match card's model (lib/matchCard.js cardModel()) — on /display the public
 *                                 page's own (public/reads.js storyCard()), so the sentence is its; else made here
 */
export function DisplayView({ match, events, fold, innings, result, settled, commentary, ready, settings, status = {}, onClose = null, paused = false,
                              par = null, card = null, sectors = null }) {
  const state = useMemo(() => displayState({ match, innings, settled }), [match, innings, settled]);
  const said = useMemo(() => card ?? cardModel({ match, fold: innings?.length ? { innings, conditions: fold?.conditions } : null, resultSaid: result }),
    [card, match, innings, fold, result]);
  // Par and pressure for the Board (G2): folded once per read, not per paint.
  const pressure = useMemo(() => parOf({ state, events, fold, report: par, result, settled }), [state, events, fold, par, result, settled]);
  // The result, as one moment, only once play has decided it — through the
  // same "only while the page is open" gate as every other (MatchView's line).
  const feed = useMemo(() => (settled && result && commentary.length
    ? [...commentary, { innings: Math.max(0, state.played.length - 1), over: 0, ball: 0, kind: "result", text: result, key: `result:${match.id}` }]
    : commentary), [commentary, settled, result, match.id, state.played.length]);
  const { moment, overSummary } = useMoments(feed, ready, innings, (inn) => teamOf(match, inn).short);
  const shownRuns = useTicker(state.inn?.runs, `${match.id}:${state.index}`);
  const { panel, interrupt } = useRotation({ available: state.available, hold: state.hold, dwell: settings.dwell, paused: paused || !!status.sleeping });
  // The whole side's runs by area (L7): the server's sum on the ground display, the same sum over the fold signed in.
  const areas = useMemo(() => sectors ?? sideSectors(state.played), [sectors, state.played]);
  // A hold's pages (the innings break, the result), a dwell each.
  const pages = useMemo(() => holdPages(panel === state.hold ? state.hold : null, { match, played: state.played, sectors: areas }), [panel, state.hold, state.played, match, areas]);
  const turn = useHoldPage({ hold: pages.length ? state.hold : null, pages: pages.length, dwell: settings.dwell, paused: paused || !!status.sleeping });
  // A sleeping display holds the hold's first page: the result, dimmed (D12).
  const page = pages[status.sleeping ? 0 : turn] ?? null;

  // A wicket cuts to his card, then to its fall for eight seconds, then the cycle
  // resumes where it was (§2.4; the card first, TV_GRAPHICS §2: never both at once). A gap — the TV asleep — interrupts nothing.
  const arrived = useArrivals(commentary, ready);
  useEffect(() => {
    if (!arrived.n || arrived.items.length > GAP) return;
    if (arrived.items.some((i) => i.kind === "wicket")) interrupt("fow", SHOW_MS.long + FOW_MS);
  }, [arrived, interrupt]);

  const daylight = settings.theme === "daylight";
  const vars = {
    "--dv-face": T.board.face, "--dv-figure": T.board.figure, "--dv-lime": T.board.lime,
    "--dv-dim": daylight ? DAYLIGHT_DIM : T.board.dim, "--dv-rule": daylight ? "rgba(255,255,255,0.28)" : T.board.rule,
    "--dv-rule-w": daylight ? "2px" : "1px", "--dv-chip-w": daylight ? "2px" : "1px",
    "--dv-chip-edge": daylight ? T.board.figure : "transparent",
  };
  const announce = !!onClose;   // the ground display has no reader; the signed-in big screen's moments are said, as before
  return (
    <div className="dv-root" data-testid={onClose ? "mc-bigscreen" : "display"} data-public={onClose ? "false" : "true"}
      data-panel={panel ?? "none"} data-page={page ?? ""} data-hold={state.hold ?? ""} data-theme-display={settings.theme} data-dwell={settings.dwell}
      data-sleeping={status.sleeping ? "true" : "false"} data-stale={status.stale ? "true" : "false"} data-paused={paused ? "true" : "false"}
      {...(onClose ? { role: "dialog", "aria-modal": "true", "aria-label": "Big screen: the scoreboard" } : { role: "main", "aria-label": "Ground display" })}
      style={vars}>
      <style>{sheet()}</style>
      {onClose && <ExitButton onClose={onClose}/>}
      <DisplayBoard match={match} state={state} shownRuns={shownRuns} moment={status.sleeping ? null : moment} tags={boardTags(state.inn, commentary, state.index)}
        overSummary={status.sleeping ? null : overSummary} paused={paused || !!status.sleeping} announce={announce}
        tp={onClose ? "mc-bigscreen" : "display"} par={pressure} card={said} innings={innings}/>
      <div className="dv-panel" data-testid="display-panel">
        {panel && (
          <div key={page ?? panel} className="os-panel-in">
            <DisplayPanel panel={panel} page={page} match={match} played={state.played} inn={state.inn} index={state.index}
              events={events} fold={fold} result={result} commentary={commentary} par={par} sectors={areas} state={boardOf(state)?.state ?? null}/>
          </div>
        )}
        {/* A person's card takes the panel while it stands; the fall of the wicket is under it, and shows as it goes. */}
        <MomentMark moment={status.sleeping ? null : moment} big announce={announce} innings={innings} place="panel"/>
      </div>
      {status.stale && !status.gone && (
        <p className="dv-stale" data-testid="display-stale">Last updated {clockAt(status.okAt ?? null) ?? "earlier"} · reconnecting</p>
      )}
      {status.gone && <div className="dv-gone" data-testid="display-gone">This display is no longer available.</div>}
    </div>
  );
}

/** The signed-in big screen's labelled way out (Escape does the same). */
function ExitButton({ onClose }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <button ref={ref} type="button" className="dv-exit pressBtn" onClick={onClose} data-testid="mc-bigscreen-close">Exit big screen</button>;
}

/**
 * A screen at a ground must not go dark mid-over: a screen wake lock where the
 * browser has one (and allows it), and the board simply carries on where it
 * does not. Re-asked when the page comes back into view.
 * @param {boolean} on
 */
export function useWakeLock(on = true) {
  useEffect(() => {
    if (!on) return undefined;
    /** @type {any} */
    let lock = null, alive = true;
    const ask = async () => {
      try {
        const nav = /** @type {any} */ (navigator);
        if (!alive || document.visibilityState !== "visible" || !nav.wakeLock) return;
        const got = await nav.wakeLock.request("screen");
        if (alive) lock = got; else got.release().catch(() => {});
      } catch { lock = null; }
    };
    const onVis = () => { if (document.visibilityState === "visible") ask(); };
    ask();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      lock?.release?.().catch(() => {});
    };
  }, [on]);
}

/** The global sheet the display needs (tokens' reduced-motion block included). */
export const DisplayGlobals = () => <style>{GLOBAL_CSS}</style>;
