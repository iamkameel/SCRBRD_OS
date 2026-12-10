import { useLive } from "../../../lib/live.js";
import { otherSide } from "../../../lib/matchInspector.js";
import { Btn } from "../../../ui/primitives.jsx";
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
        {r && <Said quiet>{typeof r.body === "function" ? r.body({ opensAt: o.opensAt, closesAt: (read.rows ?? [])[0]?.closesAt }) : r.body}</Said>}
        {o.reason === "not_yet_open" && o.opensAt && <Said quiet testid="mi-other-opens">Opens {dossierTime(o.opensAt)}</Said>}
      </div>
    </Block>
  );
}
