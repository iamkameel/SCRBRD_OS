import { Btn } from "../../../ui/primitives.jsx";
import { Block } from "./frame.jsx";

/**
 * After the match (slice 26): the Post-Match Report (SCRBRD-082), for a match
 * played to a result. The button the details panel carried before, moved into
 * its block, the same test id, the same screen.
 * @param {{ match: any, onReport: () => void }} p
 */
export function ReportBlock({ match, onReport }) {
  return (
    <Block label="After the match" testid="mi-report">
      <div><Btn variant="ghost" onClick={onReport} data-testid={`report-open-${match.id}`}>Post-match report</Btn></div>
    </Block>
  );
}
