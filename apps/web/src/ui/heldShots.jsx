import { useState } from "react";
import { T } from "../design/tokens.js";
import { FEW_LINE, HELD_LINE } from "../lib/shotsHeld.js";
import { SideWheel } from "./sideWheel.jsx";
import { BALLS, Sourced } from "./sourced.jsx";
import { sideOver } from "./charts/fieldAreas.jsx";

const line = () => ({ ...T.role.body, color: T.content.secondary, margin: 0 });

/** One line where one boy's chart would be, and no empty box. */
export const HeldLine = () => <p data-testid="shots-held" style={line()}>{HELD_LINE}</p>;

/**
 * An innings' shots once the match is over, for who may not have each boy's
 * own: the side's chart, and each bowler's whose it is this reader's to see.
 * @param {{held: NonNullable<ReturnType<typeof import("../lib/shotsHeld.js").heldIn>>, bowlers?: {id: string, name: string}[], title?: string, hands?: string[], superOver?: boolean}} p
 *   `hands`: of everybody who batted in it. All one way round, the areas are named; both, they are not, because the
 *   server's sectors are the field's as it was tapped, and a left-hander's is the other way round
 */
export function HeldShots({ held, bowlers = [], title = "Where the side scored", hands = [], superOver = false }) {
  const [pick, setPick] = useState(/** @type {string | null} */ (null));
  const named = held.bowlers.map((c) => ({ ...c, name: bowlers.find((b) => b.id === c.bowler)?.name })).filter((c) => c.name);
  const of = named.find((c) => c.bowler === pick) ?? null;
  const chart = of ?? held.side;
  return (
    <div data-testid="held-shots" style={{ display: "grid", gap: T.space.sm }}>
      <h3 style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>{of ? `Where ${of.name} was hit` : title}</h3>
      {named.length > 0 && (
        <div role="group" aria-label="The side, or one of your bowlers" style={{ display: "flex", gap: T.space.xs, flexWrap: "wrap" }}>
          {[{ bowler: null, name: "The side" }, ...named].map((c) => (
            <button key={c.bowler ?? "side"} type="button" aria-pressed={(of?.bowler ?? null) === c.bowler} onClick={() => setPick(c.bowler)} className="pressBtn os-state"
              style={{ minHeight: "44px", padding: `0 ${T.space.md}`, borderRadius: T.radius.pill, cursor: "pointer", fontFamily: T.type.body, fontSize: "14px", fontWeight: 500,
                background: (of?.bowler ?? null) === c.bowler ? T.surface.interactive : "transparent", border: `1px solid ${(of?.bowler ?? null) === c.bowler ? T.line.strong : T.line.normal}`,
                color: (of?.bowler ?? null) === c.bowler ? T.content.primary : T.content.secondary }}>{c.name}</button>
          ))}
        </div>
      )}
      {!chart ? <p style={line()}>{superOver ? "A super over’s shots are not drawn for the side." : "No placement was recorded for this innings."}</p>
        : chart.held ? <p data-testid="shots-few" style={line()}>{FEW_LINE}</p>
          : <Sourced testid="source-line-held" line={{ source: BALLS, scope: of ? "One bowler, this innings" : "The whole side, this innings",
              denominator: { n: chart.sectors.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + s.shots, 0), unit: "scoring shot with a placement", plural: "scoring shots with a placement" } }}>
              {sideOver({ sectors: chart.sectors, hands, title: of ? `Off ${of.name}` : "Scoring shots, by area" })
                ?? <SideWheel sectors={chart.sectors} label={of ? `Scoring shots by sector off ${of.name}` : ""}/>}
              {hands.includes("L") && new Set(hands).size > 1 && <p data-testid="held-hands" style={{ ...line(), fontSize: "13px" }}>{hands.includes("R") ? "Right- and left-handers both batted" : "A left-hander batted, and somebody whose hand nobody has recorded"}, so no area is named: a left-hander’s cover is on the other side of this field.</p>}
            </Sourced>}
      <HeldLine/>
    </div>
  );
}
