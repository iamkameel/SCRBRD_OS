import { T } from "../../design/tokens.js";
import { teamOf } from "../../lib/matchCentre.js";
import { isSuperOver } from "../../lib/superOver.js";
import { SideName } from "./bits.jsx";

/**
 * Which innings the tab shows: one button per side, as the prototype has it.
 * The match's own innings only — a super over (SCRBRD-114 phase 3b) sits in
 * its own block below them and is never mixed in.
 */
export function InningsToggle({ match, innings, inningsSel, setInningsSel }) {
  const shown = innings.map((inn, i) => [inn, i]).filter(([inn]) => inn && !isSuperOver(inn));
  if (shown.length < 2) return null;
  return (
    <div role="group" aria-label="Innings" data-testid="mc-innings-toggle"
      style={{ display: "flex", gap: T.space.xs, marginBottom: T.space.md, flexWrap: "wrap" }}>
      {shown.map(([inn, i]) => {
        const on = i === inningsSel;
        return (
          <button key={i} type="button" aria-pressed={on} onClick={() => setInningsSel(i)} data-testid={`mc-innings-${i}`}
            className="pressBtn os-state os-pick"
            style={{ flex: "1 1 0", minWidth: 0, minHeight: "44px", padding: `${T.space.xs} ${T.space.md}`, cursor: "pointer",
              borderRadius: T.radius.md, border: `1px solid ${on ? T.light.chosenEdge : T.line.normal}`,
              background: on ? T.light.chosen : "transparent", color: on ? T.content.primary : T.content.secondary,
              // The side's whole name, wrapped: a school's name is the one thing here that cannot be cut short (I32).
              fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, lineHeight: 1.25, overflowWrap: "anywhere" }}>
            <SideName side={teamOf(match, inn)}/> innings
          </button>
        );
      })}
    </div>
  );
}
