import { T } from "../design/tokens.js";
import { ChartFrame, Drawing, Glow, Line, litColor, useWidth } from "../ui/charts/kit.jsx";
import { SourceLine } from "../ui/sourceLine.jsx";

/**
 * The season worm, as a DEMONSTRATION and nothing more (GA-I23).
 *
 * These eight scores were hard-coded in the Analytics view and drawn there as
 * if they were a side's season. The team's match-by-match worm needs a read of
 * its own (the second slice), so until then it is drawn only when nobody is
 * signed in, and says "Demo" through the one shared line. A signed-in reader
 * never sees it: AnalyticsView renders it only when signedIn() is false.
 *
 * Text and shapes only. Nothing here is a school's, and nothing is a child's.
 */
const SIDE = [142, 186, 134, 168, 194, 152, 177, 142];
const OPPOSITION = [108, 152, 135, 141, 156, 148, 162];
const TOP = 220, H = 130, PAD = 14;

export function DemoWorm() {
  const [box, W] = useWidth();
  const at = (/** @type {number[]} */ values) => values.map((v, i) => ({ x: PAD + (i / (SIDE.length - 1)) * (W - 2 * PAD), y: H - 4 - (v / TOP) * (H - 14) }));
  const side = at(SIDE), them = at(OPPOSITION), now = side[side.length - 1];
  const key = (/** @type {string} */ background, /** @type {string} */ words) => (
    <span style={{ display: "flex", alignItems: "center", gap: T.space.sm }}><span aria-hidden="true" style={{ width: 20, height: 3, borderRadius: 2, background }}/>{words}</span>
  );
  return (
    <ChartFrame title="Season scores, last 8 matches" figure={SIDE[SIDE.length - 1]} unit="in the latest" sx={{ marginBottom: T.space.lg }} data-testid="demo-worm"
      source={<SourceLine testid="source-line-worm" demo demoWhy="sample matches" scope="The side against the opposition, one point a match"/>}>
      <Drawing box={box} width={W} height={H} role="img" aria-label="A demonstration line of eight sample scores for the side and seven for the opposition">
        <Line points={them} quiet/>
        <Line points={side} base={H - 4}/>
        <Glow x={now.x} y={now.y}/>
        {side.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p === now ? 6 : 4} fill={p === now ? litColor("bat") : T.chart.other} stroke={T.surface.raised} strokeWidth="2"/>)}
      </Drawing>
      <div style={{ display: "flex", gap: T.space.lg, marginTop: T.space.sm, fontFamily: T.type.body, fontSize: `${T.floor.read}px`, color: T.content.secondary }}>
        {key(`linear-gradient(90deg,${T.chart.batA},${T.chart.batB})`, "The side")}{key(T.chart.other, "Opposition")}
      </div>
    </ChartFrame>
  );
}
