/** The three keys a walk's server seals identity numbers with (db/232): plain words, hashed when the walk runs. */
import { createHash } from "node:crypto";
import { readKeyRing } from "../services/api/crypto/key-ring.mjs";
const made = (/** @type {string} */ words) => createHash("sha256").update(words).digest("base64");
export const walkKeys = () => ({
  SEAL_KEYS: `walk:${made("the first walk words")}`, SEAL_KEY_CURRENT: "walk", FINGERPRINT_KEYS: `match:${made("the matching walk words")}`,
});
export const noKeys = () => ({ SEAL_KEYS: "", SEAL_KEY_CURRENT: "", FINGERPRINT_KEYS: "" });

/** The number sealed on a boy's record, opened with the walk's own keys; null when none is. @param {(t: string, p: unknown[]) => Promise<any[]>} q @param {string} player */
export async function sealedNumber(q, player) {
  const [r] = await q(`select n.key_id, n.sealed from player_identity_number n where n.player_id = $1 and n.kind <> 'none'`, [player]);
  const ring = readKeyRing(walkKeys());
  return r && ring.ready ? ring.open("identity-number", player, r.key_id, r.sealed) : null;
}
