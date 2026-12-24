import { T, D } from "../../../design/tokens.js";
import { useLive } from "../../../lib/live.js";
import { readState } from "../../../lib/readState.js";
import { readinessChips } from "../../../lib/matchInspector.js";
import { holdsAsHeld } from "../../../lib/held.js";
import { ReadState } from "../../../ui/primitives.jsx";
import { Block } from "./frame.jsx";

/**
 * Is everything covered: Today's four chips (lib/readyChips.js) for this
 * fixture, from its match_duties read, the ones not done first. Words and a
 * state, never a percentage, and never a name: the duty roster names.
 * @param {{ match: any, role: any, nonce?: number, logisticsOff?: boolean }} p
 */
export function ReadinessBlock({ match, role, nonce = 0, logisticsOff = false }) {
  const read = useLive("match_duties", role, nonce, { matchId: match.id });
  const said = readState(read, { what: "the duties" });
  const holds = (/** @type {string} */ cap) => holdsAsHeld(role, cap);
  // This fixture's rows: a demonstration row names its fixture (the live read is already narrowed by matchId).
  const chips = readinessChips((read.rows ?? []).filter((r) => r.matchId == null || r.matchId === match.id), { logisticsOff, holds });
  return (
    <Block label="Ready for the day" testid="mi-readiness">
      {["loading", "failed", "forbidden", "disabled"].includes(said.state)
        ? <ReadState read={said} compact testId="mi-readiness-read"/>
        : (
          <ul style={{ display: "flex", flexWrap: "wrap", gap: T.space.xs, listStyle: "none", margin: 0, padding: 0 }}>
            {chips.map((c) => (
              <li key={c.key} data-testid={`mi-ready-${c.key}`} data-on={c.on ? "true" : "false"}
                style={{ padding: "3px 10px", borderRadius: T.radius.pill, ...T.role.label, textTransform: "none", letterSpacing: 0,
                  fontWeight: c.on ? 500 : 600, background: c.on ? D.emerald + "14" : T.surface.interactive,
                  border: `1px solid ${c.on ? D.emerald + "38" : T.line.normal}`, color: c.on ? D.emerald : T.content.primary }}>
                {c.words}
              </li>
            ))}
          </ul>
        )}
    </Block>
  );
}
