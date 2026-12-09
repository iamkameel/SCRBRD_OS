import { useLive } from "../../../lib/live.js";
import { readState } from "../../../lib/readState.js";
import { transportLines, tripsToShow } from "../../../lib/matchInspector.js";
import { T } from "../../../design/tokens.js";
import { ReadState } from "../../../ui/primitives.jsx";
import { Block, Lines, Said } from "./frame.jsx";

/**
 * The bus, from the trips read for this fixture (scoped through the fixture,
 * transport.read). When it leaves and comes back, from where, the vehicle and
 * where it is; the driver and the registration to staff alone.
 * @param {{ match: any, role: any, staff: boolean, nonce?: number }} p
 */
export function TransportBlock({ match, role, staff, nonce = 0 }) {
  const read = useLive("trips", role, nonce, { matchId: match.id });
  const said = readState(read, { what: "the transport" });
  if (said.state === "disabled") return null;
  const trips = tripsToShow((read.rows ?? []).filter((t) => t.matchId === match.id));
  return (
    <Block label="Transport" testid="mi-transport">
      {said.state === "loading" || said.state === "failed" || said.state === "forbidden"
        ? <ReadState read={said} compact testId="mi-transport-read"/>
        : trips.length
          ? <div style={{ display: "grid", gap: T.space.sm }}>
              {trips.map((t) => <Lines key={t.id} lines={transportLines(t, { staff, day: match.date ?? null })} testid="mi-trip"/>)}
            </div>
          : <Said quiet testid="mi-transport-none">No bus is arranged for this fixture.</Said>}
    </Block>
  );
}
