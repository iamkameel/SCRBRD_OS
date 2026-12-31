import { T } from "../design/tokens.js";

/**
 * Twelve 30° sectors, each shaded by what a side did there: its runs while a
 * match is played, how many scoring shots once it is over (db/262). Nobody's
 * own, and drawn for the public page and the signed-in one alike.
 * @param {{sectors: {sector: number, shots: number, runs?: number | null}[], label?: string}} p
 */
export function SideWheel({ sectors, label = "" }) {
  const R = 110, C = 120;
  const byRuns = sectors.every((s) => s.runs != null);
  const of = (/** @type {any} */ s) => (byRuns ? s.runs : s.shots);
  const most = Math.max(1, ...sectors.map(of));
  const by = new Map(sectors.map((s) => [s.sector, s]));
  const wedge = (/** @type {number} */ seg) => {
    const a0 = ((seg * 30 - 15 - 90) * Math.PI) / 180, a1 = ((seg * 30 + 15 - 90) * Math.PI) / 180;
    return `M ${C} ${C} L ${C + R * Math.cos(a0)} ${C + R * Math.sin(a0)} A ${R} ${R} 0 0 1 ${C + R * Math.cos(a1)} ${C + R * Math.sin(a1)} Z`;
  };
  const shots = sectors.reduce((a, s) => a + s.shots, 0);
  return (
    <figure data-testid="mc-team-wheel" style={{ margin: 0, display: "grid", gap: T.space.sm, justifyItems: "center" }}>
      <svg viewBox="0 0 240 240" width="240" height="240" role="img" aria-label={label || (byRuns ? "Runs by sector for the side" : "Scoring shots by sector for the side")}>
        <circle cx={C} cy={C} r={R} fill={T.surface.raised} stroke={T.line.normal}/>
        {Array.from({ length: 12 }, (_, seg) => {
          const s = by.get(seg);
          return <path key={seg} d={wedge(seg)} fill={T.sport.batting} fillOpacity={s ? 0.15 + 0.85 * (of(s) / most) : 0} stroke={T.line.subtle}/>;
        })}
      </svg>
      <figcaption style={{ ...T.role.body, fontSize: "13px", color: T.content.secondary }}>
        {byRuns ? `${sectors.reduce((a, s) => a + (s.runs ?? 0), 0)} runs from ${shots} scoring shots with a placement.`
          : `${shots} scoring shots with a placement, by where they went.`}
      </figcaption>
    </figure>
  );
}
