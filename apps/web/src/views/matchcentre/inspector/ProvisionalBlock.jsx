import { provisionalWords } from "../../../lib/scorerDesk.js";
import { StateLabel } from "../../../ui/stateLabel.jsx";
import { Block, Said } from "./frame.jsx";

/**
 * Slice 27, the scorer's desk: a fixture its log decides, waiting for the coach to confirm it (redesign slice 4;
 * DESIGN_DIRECTION Q2). The scorer who may score it reads XP-1's "Your part is done"; everyone else, "Provisional
 * until the coach confirms". The confirming is the match page's (MatchView), never this block's. No read: the
 * list's own fold of the log decides it (lib/matchCard.js decidedOn).
 * @param {{ scores: boolean }} p
 */
export function ProvisionalBlock({ scores }) {
  const w = provisionalWords({ scores });
  return (
    <Block label="Result" testid="mi-provisional">
      <StateLabel kind="provisional"/>
      <Said testid="mi-provisional-lead">{w.lead}</Said>
      <Said quiet testid="mi-provisional-note">{w.note}</Said>
    </Block>
  );
}
