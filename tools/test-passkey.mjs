/**
 * A phone, for a test: a real key pair, and the bytes a browser hands a page
 * when it makes a passkey or signs with one, built by hand. Shared by
 * services/api/auth/second-step-api.test.mjs and tools/smoke-second-step-keys.mjs.
 *
 * Every field can be made wrong: `create()` and `get()` take what to change.
 */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

const sha256 = (/** @type {string | Buffer} */ b) => createHash("sha256").update(b).digest();
export const PRESENT = 0x01, VERIFIED = 0x04, KEY_ATTACHED = 0x40;

/**
 * @typedef {{ type?: string, origin?: string, rpId?: string, flags?: number, counter?: number, extra?: Record<string, unknown>,
 *             attachedId?: Buffer, tail?: Buffer }} Change
 */

/**
 * @param {{ rpId: string, origin: string, kind?: "ec" | "rsa", keys?: { publicKey: import("node:crypto").KeyObject, privateKey: import("node:crypto").KeyObject }, id?: Buffer }} opts
 */
export function testPasskey({ rpId, origin, kind = "ec", keys, id = randomBytes(32) }) {
  const pair = keys ?? (kind === "ec" ? generateKeyPairSync("ec", { namedCurve: "P-256" }) : generateKeyPairSync("rsa", { modulusLength: 2048 }));
  const credentialId = id.toString("base64url");
  const phone = { credentialId, algorithm: kind === "ec" ? -7 : -257, counter: 0,
    publicKey: pair.publicKey.export({ format: "der", type: "spki" }), create, get };

  /** @param {string} challenge @param {string} type @param {Change} c */
  const said = (challenge, type, c) => Buffer.from(JSON.stringify({ type: c.type ?? type, challenge, origin: c.origin ?? origin, crossOrigin: false, ...c.extra }));
  /** @param {number} flags @param {Change} c */
  const head = (flags, c) => {
    const n = Buffer.alloc(5);
    n[0] = c.flags ?? flags;
    n.writeUInt32BE(c.counter ?? phone.counter, 1);
    return Buffer.concat([sha256(c.rpId ?? rpId), n]);
  };

  /** What navigator.credentials.create() answers. @param {string} challenge @param {Change} [c] */
  function create(challenge, c = {}) {
    const cid = c.attachedId ?? id, len = Buffer.alloc(2);
    len.writeUInt16BE(cid.length);
    // The phone's model (zeros), the id, and where the COSE key would stand.
    const a = Buffer.concat([head(PRESENT | VERIFIED | KEY_ATTACHED, c), Buffer.alloc(16), len, cid, Buffer.from([0xa0])]);
    return { credentialId, clientData: said(challenge, "webauthn.create", c).toString("base64url"), authenticatorData: a.toString("base64url"),
             publicKey: phone.publicKey.toString("base64url"), algorithm: phone.algorithm };
  }

  /** What navigator.credentials.get() answers: counted up, and signed. @param {string} challenge @param {Change} [c] */
  function get(challenge, c = {}) {
    if (c.counter === undefined) phone.counter++;
    const a = head(PRESENT | VERIFIED, c), d = said(challenge, "webauthn.get", c);
    return { credentialId, clientData: d.toString("base64url"), authenticatorData: a.toString("base64url"),
             signature: sign("sha256", Buffer.concat([a, sha256(d)]), pair.privateKey).toString("base64url") };
  }
  return phone;
}

/** The same bytes with one of them changed. @param {string} b64 @param {number} [at] */
export function changed(b64, at = -1) {
  const b = Buffer.from(b64, "base64url");
  const i = at < 0 ? b.length + at : at;
  b[i] ^= 1;
  return b.toString("base64url");
}
