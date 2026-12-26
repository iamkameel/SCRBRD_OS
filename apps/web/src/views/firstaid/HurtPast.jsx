import { T } from "../../design/tokens.js";
import { humanDay } from "../../lib/format.js";
import { lookWords } from "../../lib/hurt.js";
import { HurtSteps } from "./HurtSteps.jsx";

/**
 * What has ended of "hurt, off the field" (db/239 hurt_off_past()), with every step of it, to whoever read it while it
 * stood: his family, the school's medical staff, whoever picks the side. Closed until it is asked for.
 * @param {{ rows: any[], names?: boolean }} props  `names`: more than one boy could be in it
 */
export function HurtPast({ rows, names = false }) {
  if (!rows.length) return null;
  const p = { ...T.role.body, fontSize: "15px", color: T.content.secondary, margin: 0 };
  return (
    <details data-testid="hurt-past">
      <summary style={{ ...T.role.body, minHeight: "44px", display: "flex", alignItems: "center", cursor: "pointer", color: T.content.primary, fontSize: "15px", fontWeight: 600, textDecoration: "underline" }}>Came off hurt, and closed since ({rows.length})</summary>
      <ul style={{ listStyle: "none", margin: 0, padding: `${T.space.sm} 0 0`, display: "grid", gap: T.space.lg }}>
        {rows.map((h) => (
          <li key={h.id} style={{ display: "grid", gap: T.space.xs, overflowWrap: "anywhere" }}>
            {names && <span style={{ ...p, color: T.content.primary, fontWeight: 600 }}>{h.name}</span>}
            <span style={p}>{lookWords(h)}</span>
            <span style={p}>{h.how === "mistake" ? "Recorded by mistake, and taken back." : `Closed on ${humanDay(h.endedAt)}.`}</span>
            <HurtSteps steps={h.steps}/>
          </li>
        ))}
      </ul>
    </details>
  );
}
