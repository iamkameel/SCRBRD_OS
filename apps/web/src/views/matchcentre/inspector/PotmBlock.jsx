import { useEffect, useState } from "react";
import { api, signedIn } from "../../../lib/api.js";
import { standingWords } from "../../../lib/potm.js";
import { Btn } from "../../../ui/primitives.jsx";
import { Block, Said } from "./frame.jsx";

/**
 * Player of the Match (slice 26; RECOGNITION R6, db/142), for a played match:
 * GET /api/matches/:id/player-of-match, which answers a side only to the
 * people who decide it (the side's coach, the director of sport, the
 * principal). Per side he decides: the standing award as the match page says
 * it, or "Not decided yet" and the way to the match page, where it is decided.
 * Nothing here decides; a reader the server answers with no side sees no block.
 * `onOpen` null (the inspector inside the match page): no way to the match page, the page's own panel is above.
 * @param {{ match: any, onOpen: (() => void) | null }} p
 */
export function PotmBlock({ match, onOpen }) {
  const [sides, setSides] = useState(/** @type {any[] | null} */ (null));
  useEffect(() => {
    if (!signedIn()) { setSides([]); return undefined; }
    let off = false;
    api(`/api/matches/${match.id}/player-of-match`)
      .then((d) => { if (!off) setSides(Array.isArray(d?.sides) ? d.sides : []); }, () => { if (!off) setSides([]); });
    return () => { off = true; };
  }, [match.id]);
  const mine = (sides ?? []).filter((s) => s.standing || s.mayAward);
  if (!mine.length) return null;
  return (
    <Block label="Player of the Match" testid="mi-potm">
      {mine.map((s) => (
        <div key={s.side} data-testid={`mi-potm-${s.side}`} style={{ display: "grid", gap: "4px" }}>
          {mine.length > 1 && s.label && <Said quiet>{s.label}</Said>}
          {s.standing ? <Said>{standingWords(s.standing)}</Said> : <Said quiet>Not decided yet.</Said>}
        </div>
      ))}
      {onOpen && mine.some((s) => !s.standing && s.mayAward) && (
        <div><Btn variant="ghost" onClick={onOpen} data-testid="mi-potm-decide">Decide on the match page</Btn></div>
      )}
    </Block>
  );
}
