import { useLive } from "../../../lib/live.js";
import { readState } from "../../../lib/readState.js";
import { selectionWords } from "../../../lib/matchInspector.js";
import { ReadState } from "../../../ui/primitives.jsx";
import { ErrorBoundary } from "../../../ui/ErrorBoundary.jsx";
import { PickSideEntry } from "../../cockpit/PickSide.jsx";
import { Block, Said } from "./frame.jsx";

/**
 * Selection (slice 26): our end's sheet for this fixture, as counts, "11
 * picked · 12th named", or when it is due, "Due Thu 18:00", from the
 * match_squad read. Never a name: the sheet is today's team sheet, opened
 * from here ("Pick the side", views/cockpit/PickSide.jsx) until slice 29.
 * For a reader who names this side (`gate.panels.select`).
 * @param {{ match: any, role: any, gate: any, nonce?: number }} p
 */
export function SelectionBlock({ match, role, gate, nonce = 0 }) {
  const read = useLive("match_squad", role, nonce, { matchId: match.id });
  const said = readState(read, { what: "the team sheet" });
  const sel = selectionWords(read.rows, { match, end: gate.end, now: Date.now() });
  return (
    <Block label="Selection" testid="mi-selection">
      {said.state === "loading" || said.state === "failed" || said.state === "forbidden"
        ? <ReadState read={said} compact testId="mi-selection-read"/>
        : <Said testid="mi-selection-words">{sel.words}</Said>}
      <ErrorBoundary name="pick the side"><PickSideEntry match={match}/></ErrorBoundary>
    </Block>
  );
}
