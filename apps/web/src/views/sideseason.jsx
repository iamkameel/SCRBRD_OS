import { useEffect, useState } from "react";
import { humanDay } from "../lib/format.js";
import { T } from "../design/tokens.js";
import { ReadState } from "../ui/primitives.jsx";
import { ChartFrame, Drawing, EmptyFrame, EmptyShape, Glow, Level, Line, litColor, useWidth } from "../ui/charts/kit.jsx";
import { SourceLine } from "../ui/sourceLine.jsx";
import { ChartTable } from "../ui/ChartTable.jsx";
import { useLive } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { profile } from "../lib/session.js";
import { SRC_RECORD, dateWindow, seasonWindow } from "../lib/sourceWords.js";
import {
  MIN_MATCHES, axisTop, sideSchool, floorNote, inningsText, matchesBasis, rainNote, rateText, seasonOptions, seasonPoints, seasonTable,
  spokenSummary, unreadableNote,
} from "../lib/sideSeason.js";

/**
 * The side's season, match by match (GA-I23, slice B3): the Analytics
 * performance tab's panel over the `side_season` read, drawn for a signed-in
 * reader in place of the demonstration (DemoWorm stays for signed out).
 *
 * One point per completed limited-overs match: the side's run rate and the
 * opposition's. The line is the season's run rate so far, from the 5th match;
 * under five matches the panel says so and draws no line. A rain-cut match
 * says its revised overs. No verdict word anywhere (Compare D3). Team-level:
 * no child is named, and it is never a public page; the read gates who.
 *
 * Every figure is text as well as a mark: a list of the matches sits under the
 * chart, a "Show as table" holds the same figures, and a visually hidden
 * sentence says the whole panel. Nothing under 12px, nothing tapped under
 * 44px, no motion, tokens only (the style lock).
 *
 * @param {object} props
 * @param {string} props.role
 * @param {string | null} props.team     the side on screen (the Analytics team filter)
 * @param {{ team?: string | null, school?: string | null }[]} props.players  the roster rows in view, which say which school each side is
 */
export function SideSeason({ role, team, players, onCount = undefined }) {
  const school = sideSchool(players, team, profile()?.assignments ?? []);
  if (!team || !school) {
    return (
      <Panel>
        <EmptyFrame testid="side-season-none">Pick a side to see its season, match by match.</EmptyFrame>
      </Panel>
    );
  }
  return <SideSeasonRead role={role} team={team} school={school} onCount={onCount}/>;
}

function SideSeasonRead({ role, team, school, onCount }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("side_season", role, nonce, { schoolId: school, teamCode: team });
  const n = seasonPoints(read.rows, seasonOptions(read.rows).open).length;
  useEffect(() => { onCount?.({ team, n }); }, [onCount, team, n]);
  return <SideSeasonView rows={read.rows} said={readState(read, { what: "the side’s completed matches" })} team={team} onRetry={() => setNonce((n) => n + 1)}/>;
}

const bodyText = () => ({ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.5, color: T.content.secondary });
/** The winner bold, the loser grey; neither where nobody won. */
const side = (/** @type {string} */ result, /** @type {"won" | "lost"} */ wins) =>
  (result !== "won" && result !== "lost" ? undefined : result === wins ? { fontWeight: 600 } : { color: T.content.tertiary });
/** The card, whatever is in it. @param {any} props */
const Panel = (props) => <ChartFrame title="Season, match by match" sx={{ marginBottom: T.space.lg }} data-testid="side-season-panel" {...props}/>;

// The chart is drawn at its own width in pixels. The axis figures stand in the first LEFT of them.
const H = 160, PAD = 14, LEFT = 22;

/**
 * The panel, from rows it is handed (asSideSeason() rows). Split from the read
 * so a test can hand it rows and look at what is drawn.
 * @param {object} props
 * @param {any[]} props.rows
 * @param {import("../lib/readState.js").Result | null} props.said
 * @param {string | null} props.team
 * @param {() => void} [props.onRetry]
 * @param {{ season?: string | null }} [props.initial]
 */
export function SideSeasonView({ rows, said, team, onRetry, initial = {} }) {
  const [chosen, setChosen] = useState(/** @type {string | null} */ (initial.season ?? null));
  const [box, W] = useWidth();
  const choice = seasonOptions(rows);
  const season = chosen && choice.seasons.includes(chosen) ? chosen : choice.open;
  const points = seasonPoints(rows, season);
  const label = { fontFamily: T.type.body, fontSize: `${T.floor.read}px`, fontWeight: 600, color: T.content.secondary };

  if (said && said.state !== "ok") {
    return (
      <Panel><ReadState read={said} onRetry={onRetry} testId="side-season-read-state"/>{said.state === "empty" && <EmptyShape/>}</Panel>
    );
  }

  const top = axisTop(points);
  // A match each, evenly; never fewer than the line needs, so three matches do not look like a season.
  const step = (W - LEFT) / Math.max(points.length, MIN_MATCHES);
  const x = (i) => LEFT + i * step + step / 2;
  const y = (v) => H - PAD - (v / top) * (H - 2 * PAD);
  const drawn = (key) => points.map((p, i) => ({ i, v: p[key] })).filter((d) => d.v != null).map((d) => ({ ...d, x: x(d.i), y: y(d.v) }));
  const soFarFor = drawn("soFarFor"), soFarAgainst = drawn("soFarAgainst");
  const nowFor = soFarFor[soFarFor.length - 1], nowAgainst = soFarAgainst[soFarAgainst.length - 1];
  const last = points.reduce((at, p, i) => (p.forRate != null ? i : at), -1);   // the side's latest match with a figure: the one lit
  const note = [floorNote(points), rainNote(points), unreadableNote(points)].filter(Boolean);
  const window = dateWindow(rows.filter((r) => r.season === season).map((r) => r.startsAt)) ?? seasonWindow(season);

  return (
    <Panel
      figure={nowFor ? rateText(nowFor.v) : points.length ? points.length : null} unit={nowFor ? "runs an over" : `match${points.length === 1 ? "" : "es"} so far`}
      say={nowFor && nowAgainst ? `${team ?? "The side"} through the season. The opposition: ${rateText(nowAgainst.v)}.` : null}
      controls={choice.seasons.length > 1 && (
        <label style={{ display: "flex", flexDirection: "column", gap: T.space.xs, alignItems: "flex-start" }}>
          <span style={label}>Season</span>
          <select value={season ?? ""} onChange={(e) => setChosen(e.target.value)} data-testid="side-season-season"
            style={{
              ...T.role.control, minHeight: `${T.floor.target}px`, padding: `0 ${T.space.md}`, borderRadius: T.radius.md, maxWidth: "100%",
              border: `1px solid ${T.line.normal}`, background: T.surface.interactive, color: T.content.primary,
            }}>
            {choice.seasons.map((s) => <option key={s} value={s}>{s}{s === choice.current ? " (this season)" : ""}</option>)}
          </select>
        </label>
      )}
      source={(
        <SourceLine testid="source-line-side-season" source={SRC_RECORD} scope={`${team ?? "The side"} against the opposition, one point a match`}
          window={[seasonWindow(season), window && window !== seasonWindow(season) ? window : null].filter(Boolean).join(", ")}
          denominator={matchesBasis(points)}>
          {note.length > 0 && note.join(" ")}
        </SourceLine>
      )}>
      <p className="sr-only" data-testid="side-season-spoken">{spokenSummary(points)}</p>

      {points.length === 0 ? (
        <EmptyFrame testid="side-season-none">
          No completed limited-overs matches for {team ?? "this side"} in the {season ?? "current"} school season that you may see.
        </EmptyFrame>
      ) : (
        <>
          <Drawing box={box} width={W} height={H} data-testid="side-season-chart" data-points={points.filter((p) => p.forRate != null || p.againstRate != null).length}
            aria-hidden="true" focusable="false">
            <Level y={y(top)} x1={LEFT} x2={W}>{top}</Level>
            <Level y={y(0)} x1={LEFT} x2={W}>0</Level>
            <Line points={soFarAgainst} quiet/>
            <Line points={soFarFor} base={y(0)}/>
            {points.map((p, i) => p.againstRate != null && (
              <rect key={`a${i}`} data-testid="side-season-point-against" x={x(i) - 4} y={y(p.againstRate) - 4} width="8" height="8"
                fill={p.rainCut ? T.surface.raised : T.chart.other} stroke={p.rainCut ? T.chart.other : T.surface.raised} strokeWidth="1.5"/>
            ))}
            {last >= 0 && <Glow x={x(last)} y={y(points[last].forRate)}/>}
            {points.map((p, i) => p.forRate != null && (
              <circle key={`f${i}`} data-testid="side-season-point" data-match={p.matchId} data-n={p.n} data-rate={p.forRate.toFixed(2)}
                cx={x(i)} cy={y(p.forRate)} r={i === last ? 6 : 5} fill={p.rainCut ? T.surface.raised : litColor("bat")} stroke={p.rainCut ? litColor("bat") : T.surface.raised} strokeWidth="2"/>
            ))}
          </Drawing>
          <p style={{ ...label, fontWeight: 400, margin: `${T.space.xs} 0 ${T.space.sm}` }} data-testid="side-season-scale">
            Runs an over, 0 to {top}. Points: each match, side as a circle, opposition as a square, hollow where rain cut it short.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: `${T.space.xs} ${T.space.lg}`, marginBottom: T.space.md, ...label, fontWeight: 400 }}>
            <span style={{ display: "flex", alignItems: "center", gap: T.space.sm }}><span aria-hidden="true" style={{ width: 20, height: 3, borderRadius: 2, background: `linear-gradient(90deg,${T.chart.batA},${T.chart.batB})` }}/>The side</span>
            <span style={{ display: "flex", alignItems: "center", gap: T.space.sm }}><span aria-hidden="true" style={{ width: 20, height: 2, borderRadius: 2, background: T.chart.other }}/>Opposition</span>
            <span data-testid="side-season-line-label">{points.length >= MIN_MATCHES ? "Lines: run rate through the season" : `No line yet: it starts at the ${MIN_MATCHES}th match`}</span>
          </div>

          <ol data-testid="side-season-list" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: T.space.sm }}>
            {points.map((p) => (
              <li key={p.matchId} data-testid="side-season-match" data-rain={p.rainCut ? "true" : undefined}
                style={{ ...bodyText(), color: T.content.primary, overflowWrap: "anywhere" }}>
                <span style={{ fontWeight: 700 }}>{p.n}. {p.opponent ? `v ${p.opponent}` : "Match"}</span>
                {p.date && <span style={{ ...label, fontWeight: 400 }}>{` · ${humanDay(p.date)}`}</span>}
                <br/>
                {p.readable ? (
                  <>
                    <span style={side(p.result, "won")}>Side {inningsText(p.forRuns, p.forWickets, p.forBalls) ?? "no figures"}{p.forRate != null && ` (${rateText(p.forRate)} an over)`}</span>
                    {" · "}<span style={side(p.result, "lost")}>Opposition {inningsText(p.againstRuns, p.againstWickets, p.againstBalls) ?? "no figures"}{p.againstRate != null && ` (${rateText(p.againstRate)} an over)`}</span>
                  </>
                ) : "No figures you may read for this match."}
                <br/>
                <span style={{ color: T.content.secondary }}>
                  {[p.allotment, p.resultLine].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ol>
          <ChartTable testid="side-season-table" tables={[seasonTable(points, season)]}/>
        </>
      )}
    </Panel>
  );
}
