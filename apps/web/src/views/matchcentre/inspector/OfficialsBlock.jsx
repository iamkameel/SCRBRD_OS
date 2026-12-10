import { useLive } from "../../../lib/live.js";
import { readState } from "../../../lib/readState.js";
import { officialLines } from "../../../lib/scorerDesk.js";
import { ReadState } from "../../../ui/primitives.jsx";
import { Block, Lines, Said } from "./frame.jsx";

/**
 * Slice 27, the scorer's desk: the fixture's officials, from the officials read (match_official, scoped in
 * Postgres), the umpires first, then the third umpire and the referee: never the scorer, who may be a pupil
 * (lib/scorerDesk.js OFFICIAL_DUTIES). A paused duty says so and never why. Drawn for a scorer's bundle while the
 * Officials module is on (lib/matchInspector.js); staff who pick a side read the duty roster.
 * @param {{ match: any, role: any, nonce?: number }} p
 */
export function OfficialsBlock({ match, role, nonce = 0 }) {
  const read = useLive("officials", role, nonce, { matchId: match.id });
  const said = readState(read, { what: "the officials" });
  const lines = officialLines(read.rows ?? [], match.id);
  return (
    <Block label="Officials" testid="mi-officials">
      {["loading", "failed", "forbidden", "disabled"].includes(said.state)
        ? <ReadState read={said} compact testId="mi-officials-read"/>
        : lines.length ? <Lines lines={lines} testid="mi-officials-lines"/> : <Said quiet testid="mi-officials-none">No officials on record.</Said>}
    </Block>
  );
}
