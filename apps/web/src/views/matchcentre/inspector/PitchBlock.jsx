import { useLive } from "../../../lib/live.js";
import { readState } from "../../../lib/readState.js";
import { pitchLines } from "../../../lib/matchInspector.js";
import { ReadState } from "../../../ui/primitives.jsx";
import { Block, Lines, Said } from "./frame.jsx";

/**
 * The state of the square, from the fixture's pitch report (pitch_report
 * ?matchId, read by anyone who reads the fixture). A report not filed says so
 * to staff, who can see it filed; to anyone else the block is simply absent.
 * Fields switched off is a refusal of the read, and draws nothing.
 * @param {{ match: any, role: any, staff: boolean, nonce?: number }} p
 */
export function PitchBlock({ match, role, staff, nonce = 0 }) {
  const read = useLive("pitch_report", role, nonce, { matchId: match.id });
  const said = readState(read, { what: "the pitch report" });
  if (said.state === "disabled") return null;
  const p = pitchLines((read.rows ?? []).find((r) => r.matchId === match.id) ?? null);
  if (!p && !staff && said.state !== "failed") return null;
  return (
    <Block label="Pitch report" testid="mi-pitch">
      {said.state === "loading" || said.state === "failed" || said.state === "forbidden"
        ? <ReadState read={said} compact testId="mi-pitch-read"/>
        : p
          ? <>
              <Lines lines={p.lines} testid="mi-pitch-lines"/>
              {p.notes && <Said quiet>{p.notes}</Said>}
            </>
          : <Said quiet testid="mi-pitch-none">No pitch report on record.</Said>}
    </Block>
  );
}
