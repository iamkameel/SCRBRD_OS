import { useId } from "react";
import { D, T, px } from "../design/tokens.js";
import { RUBRIC_MAX, overallOf, overallSummary } from "../lib/radar.js";
import { BarRow, Figure } from "./charts/kit.jsx";

/**
 * The Overall skills radar (Kameel, 6 Nov): one player's four groups —
 * Technical, Mental, Tactical, Physical — each the mean of that group's 1-20
 * ratings, with the overall beside it. One component, drawn the same on the
 * Skills Matrix's Overall tab, Squad Management's "Skills snapshot" and the
 * player's Profiles page, so the three never disagree about a boy.
 *
 * It draws only what it is handed. Each caller keeps the read it already makes
 * (useSkills, row-scoped by the server) and the read state it already says; a
 * caller that has nothing for the boy passes nothing and is told "Not assessed
 * yet", never an empty radar or a zero.
 *
 * Honest about partial assessments: the shape is drawn only when all four
 * groups carry a rating. A group nobody rated is "Not rated", not a point at
 * the centre, which would draw him as poor at it.
 *
 * Words, not colour alone: every axis is labelled on the chart, and the bars
 * beside it name each group with its figure. The chart is an image whose
 * label is the same figures in words. Nothing moves, so prefers-reduced-motion
 * has nothing to honour; every word is 12px or more.
 */

/** The rubric's bands, as the Skills Matrix's bars word them (packages/scoring BANDS_OF_SCALE). */
export const bandOf = (v) => (v >= 16 ? "Excellent" : v >= 11 ? "Good" : v >= 6 ? "Average" : "Poor");

const FONT = 12;
const GAP = 8;
const LABEL_ROOM = Math.ceil("Technical".length * 6.6) + GAP;   // the widest side label, with room to spare
const RINGS = [5, 10, 15, 20];                                   // the bands' tops: poor, average, good, excellent

/** The chart alone: four axes, top, right, bottom, left, in the tabs' order. */
function Chart({ o, size, words }) {
  const id = `overall${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const r = size / 2;
  const width = size + LABEL_ROOM * 2, height = size + (FONT + GAP + 4) * 2;
  const cx = width / 2, cy = height / 2;
  const dir = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const at = (i, v) => [cx + dir[i][0] * r * (v / RUBRIC_MAX), cy + dir[i][1] * r * (v / RUBRIC_MAX)];
  const pts = (v) => dir.map((_, i) => at(i, v).map((n) => n.toFixed(2)).join(",")).join(" ");
  const shape = o.axes.map((a, i) => at(i, Math.min(Math.max(a.value, 0), RUBRIC_MAX)).map((n) => n.toFixed(2)).join(",")).join(" ");
  const label = (i) => {
    const [x, y] = at(i, RUBRIC_MAX);
    const [dx, dy] = dir[i];
    return { x: x + dx * GAP, y: dy < 0 ? y - GAP : dy > 0 ? y + GAP + FONT * 0.8 : y + FONT * 0.35,
             anchor: dx > 0 ? "start" : dx < 0 ? "end" : "middle" };
  };
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Overall skills radar. ${words}`}
      data-testid="overall-radar-chart" data-max={RUBRIC_MAX}
      style={{ width: px(width), height: px(height), maxWidth: "100%", flexShrink: 0, display: "block" }}>
      {RINGS.map((v) => (
        <polygon key={v} points={pts(v)} fill="none" stroke={v === RUBRIC_MAX ? D.borderMed : D.border} strokeWidth="1"/>
      ))}
      {dir.map((_, i) => {
        const [x, y] = at(i, RUBRIC_MAX);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={D.border} strokeWidth="1"/>;
      })}
      {/* The shape builds outwards, towards the value, in the page's ink. */}
      <defs>
        <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={r}>
          <stop offset="0" stopColor={T.chart.mainB} stopOpacity="0.04"/><stop offset="1" stopColor={T.chart.mainB} stopOpacity="0.42"/>
        </radialGradient>
      </defs>
      <polygon points={shape} fill={`url(#${id})`} stroke={T.chart.mainB} strokeWidth="2" strokeLinejoin="round"/>
      {o.axes.map((a, i) => {
        const [x, y] = at(i, Math.min(Math.max(a.value, 0), RUBRIC_MAX));
        return <circle key={a.key} cx={x} cy={y} r="4.5" fill={T.chart.mainB} stroke={D.surf1} strokeWidth="2"/>;
      })}
      {o.axes.map((a, i) => {
        const l = label(i);
        return (
          <text key={a.key} x={l.x} y={l.y} textAnchor={l.anchor} fontSize={FONT} fontFamily={D.body}
            fill={D.textSecondary} fontWeight="600">{a.label}</text>
        );
      })}
    </svg>
  );
}

/**
 * @param {{ skills: Record<string, Record<string, number>> | null | undefined, size?: number, testId?: string }} props
 *   `skills` is one player's ratings by group, as useSkills() pivots them.
 */
function OverallRadar({ skills, size = 124, testId = "overall-radar", plain = false }) {
  const o = overallOf(skills);
  if (o.overall == null) {
    return (
      <div data-testid={`${testId}-none`} style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted, lineHeight: 1.5 }}>
        Not assessed yet.
      </div>
    );
  }
  const words = overallSummary(o);
  return (
    <div data-testid={testId} data-overall={o.overall}
      style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "12px 20px" }}>
      {o.complete ? <Chart o={o} size={size} words={words}/> : (
        <div data-testid={`${testId}-partial`} style={{ flex: "1 1 180px", fontFamily: D.body, fontSize: "12px", color: D.textMuted, lineHeight: 1.5 }}>
          Rated in {o.rated} of 4 groups so far. The radar is drawn once all four are rated.
        </div>
      )}
      <div style={{ flex: "1 1 200px", minWidth: "150px", maxWidth: "420px" }}>
        <Figure unit={`/ ${RUBRIC_MAX} overall`}><span data-testid={`${testId}-overall`}>{o.overall.toFixed(1)}</span></Figure>
        <div style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary, margin: "4px 0 12px" }}>
          {plain ? null : bandOf(o.overall)}{o.complete ? `${plain ? "The" : " · the"} mean of the four groups` : `${plain ? "From" : " · from"} ${o.rated} of 4 groups`}
        </div>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "12px" }}>
          {o.axes.map((a) => (
            <li key={a.key} data-testid={`${testId}-${a.key}`}>
              <BarRow label={a.label} value={a.value} max={RUBRIC_MAX}
                text={a.value == null ? <span style={{ fontSize: "12px", fontWeight: 400, color: D.textMuted }}>Not rated</span> : a.value.toFixed(1)}/>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export { OverallRadar };
