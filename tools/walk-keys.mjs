/** The three keys a walk's server seals identity numbers with (db/232): plain words, hashed when the walk runs. */
import { createHash } from "node:crypto";
const made = (/** @type {string} */ words) => createHash("sha256").update(words).digest("base64");
export const walkKeys = () => ({
  SEAL_KEYS: `walk:${made("the first walk words")}`, SEAL_KEY_CURRENT: "walk", FINGERPRINT_KEYS: `match:${made("the matching walk words")}`,
});
export const noKeys = () => ({ SEAL_KEYS: "", SEAL_KEY_CURRENT: "", FINGERPRINT_KEYS: "" });
