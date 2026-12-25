/**
 * SCRBRD — the key ring (docs/design/IDENTITY_NUMBERS.md §3.3).
 *
 * What is sealed here can be opened only with a key the database never holds.
 * node:crypto alone.
 *
 *   SEAL_KEYS         id:key, comma between two. A key is 32 random bytes in
 *                     base64 (`openssl rand -base64 32`).
 *   SEAL_KEY_CURRENT  the id new values are sealed under. The others only open.
 *   FINGERPRINT_KEYS  id:key, the same. The first is the current one.
 *
 * WITHOUT THEM THE APP STILL RUNS. readKeyRing() answers `ready: false` with
 * why, and the doors say a number can't be kept yet. It never throws and never
 * names a value.
 *
 * A KEY'S ID CARRIES ITS MARK. `k1` is stored as `k1.9f3c02aa`: eight digits
 * derived one way from the key itself. So a wrong key pasted under an old id
 * is another id, and nothing sealed under either is mistaken for the other.
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

const SALT = "scrbrd key ring v1";
const VERSION = 1;
const NONCE = 12, TAG = 16;
const ID = /^[A-Za-z0-9_-]{1,24}$/;
const BASE64_32 = /^[A-Za-z0-9+/]{43}=$/;

/** @typedef {{ id: string, key: Buffer }} RingKey */
/**
 * @typedef {object} KeyRing
 * @property {true} ready
 * @property {string} keyId  the sealing key's stored id
 * @property {string} fingerprintKeyId
 * @property {(purpose: string, rowId: string, text: string) => { sealed: Buffer, keyId: string }} seal
 * @property {(purpose: string, rowId: string, keyId: string, sealed: Buffer) => string} open  throws SealError
 * @property {(parts: string[]) => Buffer} fingerprint
 */
/** @typedef {{ ready: false, why: "not_set" | "unreadable" }} NoKeyRing */

/** Nothing opened, and which of two reasons. Never the value, the key or node's own words. */
export class SealError extends Error {
  /** @param {"key_missing" | "not_opened"} code */
  constructor(code) { super(code); this.name = "SealError"; this.code = code; }
}

/** @param {Buffer} key @param {string} info @param {number} length */
const derive = (key, info, length) => Buffer.from(hkdfSync("sha256", key, SALT, info, length));

/** @param {string} text @returns {RingKey[] | null} */
function parse(text) {
  /** @type {RingKey[]} */ const out = [];
  for (const part of text.split(",").map((s) => s.trim()).filter(Boolean)) {
    const at = part.indexOf(":");
    const label = part.slice(0, at), value = part.slice(at + 1).trim();
    if (at < 1 || !ID.test(label) || !BASE64_32.test(value)) return null;
    const key = Buffer.from(value, "base64");
    if (key.length !== 32 || out.some((k) => k.id.startsWith(`${label}.`) || k.key.equals(key))) return null;
    out.push({ id: `${label}.${derive(key, "mark", 4).toString("hex")}`, key });
  }
  return out.length ? out : null;
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {KeyRing | NoKeyRing}
 */
export function readKeyRing(env) {
  const given = [env.SEAL_KEYS, env.SEAL_KEY_CURRENT, env.FINGERPRINT_KEYS].map((v) => String(v ?? "").trim());
  if (given.every((v) => !v)) return { ready: false, why: "not_set" };
  const seals = parse(given[0]), prints = parse(given[2]);
  const current = seals?.find((k) => k.id.startsWith(`${given[1]}.`));
  // One value for both jobs would let whoever leaks the one have the other.
  if (!seals || !prints || !current || !given[1] || prints.some((p) => seals.some((s) => s.key.equals(p.key)))) {
    return { ready: false, why: "unreadable" };
  }
  // The keys live in this closure and on no property, so nothing that prints
  // the ring prints a key.
  const bound = (/** @type {string} */ purpose, /** @type {string} */ rowId, /** @type {string} */ keyId) =>
    Buffer.from(JSON.stringify(["scrbrd", VERSION, purpose, rowId, keyId]));
  return Object.freeze({
    ready: /** @type {const} */ (true),
    keyId: current.id,
    fingerprintKeyId: prints[0].id,
    seal(/** @type {string} */ purpose, /** @type {string} */ rowId, /** @type {string} */ text) {
      const nonce = randomBytes(NONCE);
      const c = createCipheriv("aes-256-gcm", derive(current.key, `seal ${purpose}`, 32), nonce);
      c.setAAD(bound(purpose, rowId, current.id));
      const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
      return { sealed: Buffer.concat([Buffer.from([VERSION]), nonce, c.getAuthTag(), body]), keyId: current.id };
    },
    open(/** @type {string} */ purpose, /** @type {string} */ rowId, /** @type {string} */ keyId, /** @type {Buffer} */ sealed) {
      const k = seals.find((x) => x.id === keyId);
      if (!k) throw new SealError("key_missing");
      try {
        if (sealed[0] !== VERSION) throw new SealError("not_opened");
        const d = createDecipheriv("aes-256-gcm", derive(k.key, `seal ${purpose}`, 32), sealed.subarray(1, 1 + NONCE), { authTagLength: TAG });
        d.setAAD(bound(purpose, rowId, keyId));
        d.setAuthTag(sealed.subarray(1 + NONCE, 1 + NONCE + TAG));
        return Buffer.concat([d.update(sealed.subarray(1 + NONCE + TAG)), d.final()]).toString("utf8");
      } catch { throw new SealError("not_opened"); }
    },
    fingerprint: (/** @type {string[]} */ parts) => createHmac("sha256", prints[0].key).update(JSON.stringify(parts)).digest(),
  });
}

/**
 * What the server says of its keys when it starts: never a value, and never
 * enough to say which character of one is wrong.
 * @param {KeyRing | NoKeyRing} ring
 */
export const keyRingLine = (ring) => ring.ready
  ? `  identity numbers: kept sealed (key ${ring.keyId}, matched under ${ring.fingerprintKeyId})`
  : ring.why === "not_set"
    ? "  identity numbers: NOT KEPT. SEAL_KEYS, SEAL_KEY_CURRENT and FINGERPRINT_KEYS are not set"
    : "  identity numbers: NOT KEPT. SEAL_KEYS, SEAL_KEY_CURRENT or FINGERPRINT_KEYS can't be read (DEPLOYING.md, db/232)";
