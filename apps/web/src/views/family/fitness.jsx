/**
 * A boy's own fitness tests (db/268), one drawing for everybody who may read them: him on his page, his parent on his
 * file, and the staff of his own side on theirs. Each test he has done, its last figure and its day; from the second
 * result of the SAME test, how it stands to the one before it and a small line through them all.
 *
 * Himself against himself and nothing else: no other boy's figure, no mark of whether his is a good one, no colour that
 * says so. A reader who may read none gets no row from the server, and then nothing is drawn: see useFitness().
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { NO_RESULTS, asFitness, byTest, changeWords, figureWords, recorderLine } from "../../lib/fitness.js";
import { useFeatures } from "../../lib/features.js";
import { humanDay } from "../../lib/format.js";
import { useBoyRead } from "../../lib/live.js";
import { isCovered } from "../../lib/secondStep.js";
import { Drawing, Glow, Line as Drawn, litColor, useWidth } from "../../ui/charts/kit.jsx";
import { Covered } from "../../ui/covered.jsx";
import { Icon } from "../../ui/icons.jsx";
import { Card, Line, Unread } from "./parts.jsx";

/**
 * His results, and whether there is anything to draw: `shown` is false where the school has them off or the reader is
 * nobody to him, and the screen then says nothing of them at all.
 * @param {string} role @param {string | null | undefined} playerId @param {boolean} [asked]
 */
export function useFitness(role, playerId, asked = true) {
  const [nonce, setNonce] = useState(0);
  const { features } = useFeatures();
  const read = useBoyRead("fitness", role, playerId, nonce, asked);
  const here = read.rows[0] ? asFitness(read.rows[0]) : null;
  const unread = features.fitness_tests === true && (isCovered(read) || !!read.error);
  return { read, here, shown: !!here || unread, retry: () => setNonce((n) => n + 1) };
}

/** @param {{ fitness: ReturnType<typeof useFitness>, self?: boolean, family?: boolean }} p */
export function FitnessTests({ fitness, self = false, family = self }) {
  const { read, here, retry } = fitness;
  if (isCovered(read)) return <Covered step={read.step} compact onRetry={retry} testId="fitness-covered"/>;
  if (read.error) return <Card testid="fitness-unread"><Unread what={self ? "your fitness tests" : "his fitness tests"} onRetry={retry}/></Card>;
  if (!here) return null;
  const tests = byTest(read.rows.map(asFitness).flatMap((r) => (r.result ? [r.result] : [])));
  return (
    <Card testid="fitness-tests">
      {tests.length ? <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{tests.map((t, i) => <Test key={t.key} test={t} first={i === 0}/>)}</ul>
        : family || here.yes ? <Line testid="fitness-none">{NO_RESULTS(self)}</Line> : null}
      {!here.yes && <Line testid="fitness-no-yes">{noYes(here, self, family)}</Line>}
      <Line quiet testid="fitness-who">{here.mayRecord && !here.mine ? "You record these on Squad, under Fitness tests. A figure that is wrong is put right there, on its own day." : recorderLine(here)}{family && self ? " You and your parents always see them." : family ? " You and he always see them." : ""}</Line>
    </Card>
  );
}

/** No yes stands: what that means to the one reading. @param {{ adult: boolean }} h @param {boolean} self @param {boolean} family */
const noYes = (h, self, family) => (self ? `No new ones are recorded until ${h.adult ? "you say" : "your parent says"} yes to health monitoring.`
  : family ? (h.adult ? "No new ones are recorded until he says yes to health monitoring." : "No new ones are recorded until you say yes to health monitoring, under Consents.")
  : `${h.adult ? "He hasn't" : "His parent hasn't"} said yes yet, so there is nothing to see or record.`);

/** One test of his: the figure, the day, and the line once there are two. */
function Test({ test, first }) {
  const { last, before, all, name } = test;
  return (
    <li data-testid={`fitness-${test.key}`} style={{ borderTop: first ? "none" : `1px solid ${T.line.subtle}`, padding: `${first ? 0 : T.space.md} 0 ${T.space.md}`, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "4px" }}>
      <h4 style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>{name}</h4>
      <p style={{ margin: 0, display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: "2px 12px" }}>
        <b data-testid="fitness-figure" style={{ fontFamily: T.type.body, fontSize: "24px", lineHeight: 1.2, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: T.content.primary }}>{figureWords(last, last.value)}</b>
        <span style={{ ...T.role.body, color: T.content.secondary }}>{humanDay(last.on)}</span>
      </p>
      {before && <p data-testid="fitness-change" style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>{changeWords(last, before)}</p>}
      {last.putRightOn && <p data-testid="fitness-put-right" style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 }}>Put right on {humanDay(last.putRightOn)}</p>}
      {before && <div style={{ maxWidth: "360px" }}><SmallLine name={name} all={all}/></div>}
      {before && (
        <details>
          <summary style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, cursor: "pointer", minHeight: "44px", display: "flex", alignItems: "center", gap: T.space.xs }}>Every result ({all.length})<Icon name="chevron-down"/></summary>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {[...all].reverse().map((r) => (
              <li key={r.id} style={{ ...T.role.body, color: T.content.primary, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0 12px", padding: "4px 0", fontVariantNumeric: "tabular-nums" }}>
                <span>{humanDay(r.on)}{r.putRightOn ? `, put right on ${humanDay(r.putRightOn)}` : ""}</span><span style={{ fontWeight: 600 }}>{figureWords(r, r.value)}</span>
              </li>))}
          </ul>
        </details>
      )}
    </li>
  );
}

const TALL = 56, EDGE = 14;
/** The line through his own results: days along it, figures up it, and no words of its own. */
function SmallLine({ name, all }) {
  const [box, w] = useWidth(280);
  const t = all.map((r) => Date.parse(`${r.on}T00:00:00Z`)), v = all.map((r) => r.value);
  const [t0, t1, lo, hi] = [Math.min(...t), Math.max(...t), Math.min(...v), Math.max(...v)];
  const points = all.map((_, i) => ({ x: EDGE + (t1 === t0 ? i / (all.length - 1) : (t[i] - t0) / (t1 - t0)) * (w - 2 * EDGE), y: hi === lo ? TALL / 2 : TALL - EDGE - ((v[i] - lo) / (hi - lo)) * (TALL - 2 * EDGE) }));
  const now = points[points.length - 1];
  return (
    <Drawing box={box} width={w} height={TALL} role="img" aria-label={`${name}: ${all.map((r) => `${figureWords(r, r.value)} on ${humanDay(r.on)}`).join(", ")}`} data-testid="fitness-line">
      <Drawn points={points} kind="main"/>
      {points.slice(0, -1).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3" fill={T.chart.other}/>)}
      <Glow x={now.x} y={now.y} kind="main"/><circle cx={now.x} cy={now.y} r="4.5" fill={litColor("main")}/>
    </Drawing>
  );
}
