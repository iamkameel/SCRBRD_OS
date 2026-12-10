import { useLive } from "../../../lib/live.js";
import { readState } from "../../../lib/readState.js";
import { otherSide } from "../../../lib/matchInspector.js";
import { Btn, ReadState } from "../../../ui/primitives.jsx";
import { DOSSIER_SHUT, dossierTime } from "../../dossier.jsx";
import { Block, Said } from "./frame.jsx";

/**
 * The other side (slice 26): whether the opposition dossier may be read, from
 * opposition_context alone. While its window is open, a link to the dossier
 * and nothing more: no name, no figure, no count, never an excerpt. The
 * dossier's own read (opposition_squad, logged against the other school) is
 * made only when it is opened. Shut, the dossier's own words for why, and when
 * it opens. A reader with no standing on the fixture gets no row, and no block.
 * @param {{ match: any, role: any, onDossier: () => void, nonce?: number }} p
 */
export function OtherSideBlock({ match, role, onDossier, nonce = 0 }) {
  const read = useLive("opposition_context", role, nonce, { matchId: match.id });
  const said = readState(read, { what: "the dossier's window" });
  // Switched off, or refused: nothing to say here. Still on its way, or failed: said, so a silence is never a guess.
  if (said.state === "disabled" || said.state === "forbidden") return null;
  if (said.state === "loading" || said.state === "failed") {
    return <Block label="The other side" testid="mi-other"><ReadState read={said} compact testId="mi-other-read"/></Block>;
  }
  const o = otherSide(read.rows, match.id);
  if (!o) return null;
  if (o.open) {
    return (
      <Block label="The other side" testid="mi-other">
        <Said quiet>The dossier is open until the first ball.</Said>
        <div><Btn variant="ghost" onClick={onDossier} data-testid={`dossier-open-${match.id}`}>Read the dossier</Btn></div>
      </Block>
    );
  }
  const r = /** @type {Record<string, {title: string, body: any}>} */ (DOSSIER_SHUT)[o.reason];
  return (
    <Block label="The other side" testid="mi-other">
      <div data-testid={`mi-other-shut-${o.reason}`} style={{ display: "grid", gap: "4px" }}>
        <Said>{r?.title ?? "No dossier is available"}</Said>
        {r && <Said quiet>{typeof r.body === "function" ? r.body({ opensAt: o.opensAt, closesAt: o.closesAt }) : r.body}</Said>}
        {o.reason === "not_yet_open" && o.opensAt && <Said quiet testid="mi-other-opens">Opens {dossierTime(o.opensAt)}</Said>}
      </div>
    </Block>
  );
}
