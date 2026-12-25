/**
 * A passkey's answers, checked with Node's own crypto (the second sign-in step).
 *
 * Two answers, and what each must say before the database is asked:
 *
 *   checkSetUp()  a new key: the browser's clientDataJSON, authenticatorData and
 *                 getPublicKey() (SPKI, DER). Nothing in it is signed, so it
 *                 proves no more than that this browser made it for us; the
 *                 call that confirms the key is what vouches for it.
 *   checkPass()   a signature by the key we hold.
 *
 * Both: made for this address (the origin, and the relying party's hash in
 * authenticatorData), of the right type, with the person present AND verified
 * by fingerprint, face or PIN. Two algorithms and no others: ES256 (P-256) and
 * RS256 (RSA, 2048 to 4096 bits). Each input's length is capped before it is
 * decoded, and base64url is read strictly, so one key has one spelling.
 *
 * NOT CHECKED HERE: the challenge and the counter. The answer carries both out,
 * and db/212 uses the challenge up, for this session and once, and compares the
 * counter, under the person's lock. A caller that skips it has checked nothing.
 *
 * A refusal is a CheckError whose `why` is for the server's log: one word, no
 * value. The person is told only that the answer was refused.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
/** @import { KeyObject } from "node:crypto" */

/** COSE's numbers, as getPublicKeyAlgorithm() gives them. */
export const ES256 = -7;
export const RS256 = -257;

/** Characters of base64url, at most. A credential id is 1,023 bytes at its longest. */
export const CAPS = Object.freeze({ credentialId: 1364, clientData: 4096, authenticatorData: 8192, publicKey: 2048, signature: 1024 });

/** authenticatorData's flags. */
const PRESENT = 0x01, VERIFIED = 0x04, BACKUP_ELIGIBLE = 0x08, BACKED_UP = 0x10, KEY_ATTACHED = 0x40;

export class CheckError extends Error {
  /** @param {string} why */
  constructor(why) { super(why); this.name = "CheckError"; this.why = why; }
}
/** @param {string} why @returns {never} */
const refuse = (why) => { throw new CheckError(why); };

/** The address a key is made for. @typedef {{ rpId: string, origins: readonly string[] }} Address */
/** @typedef {{ challenge: string, counter: number, credentialId: string }} Checked */

/**
 * base64url, unpadded, in its one spelling. @param {unknown} v @param {keyof typeof CAPS} name
 * @returns {Buffer}
 */
export function bytes(v, name) {
  if (typeof v !== "string" || !v.length || v.length > CAPS[name] || !/^[A-Za-z0-9_-]+$/.test(v)) return refuse(`bad_${name}`);
  const b = Buffer.from(v, "base64url");
  return b.length && b.toString("base64url") === v ? b : refuse(`bad_${name}`);
}

/**
 * The browser's own statement of what was asked, and by whom.
 * @param {Buffer} raw @param {"webauthn.create" | "webauthn.get"} type @param {Address} address
 * @returns {string} the challenge it was given, as we wrote it
 */
function clientData(raw, type, address) {
  /** @type {any} */
  let d;
  try { d = JSON.parse(raw.toString("utf8")); } catch { return refuse("bad_clientData"); }
  if (!d || typeof d !== "object") return refuse("bad_clientData");
  if (d.type !== type) return refuse("wrong_type");
  if (typeof d.origin !== "string" || !address.origins.includes(d.origin)) return refuse("wrong_origin");
  // Asked from inside another site's frame: never ours.
  if (d.crossOrigin === true || d.topOrigin !== undefined) return refuse("wrong_origin");
  // 32 bytes, as newChallenge() writes them.
  if (typeof d.challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(d.challenge)) return refuse("bad_challenge");
  return d.challenge;
}

/**
 * The phone's own statement: for whom, with whom there, and how many times.
 * @param {Buffer} a @param {Address} address
 */
function authenticatorData(a, address) {
  if (a.length < 37) return refuse("bad_authenticatorData");
  if (!a.subarray(0, 32).equals(createHash("sha256").update(address.rpId).digest())) return refuse("wrong_address");
  const flags = a[32];
  if (!(flags & PRESENT)) return refuse("not_present");
  if (!(flags & VERIFIED)) return refuse("not_verified");
  if ((flags & BACKED_UP) && !(flags & BACKUP_ELIGIBLE)) return refuse("bad_authenticatorData");
  return { flags, counter: a.readUInt32BE(33) };
}

/**
 * A public key we will check signatures with, or a refusal: ES256 or RS256, and
 * if it says which, that one. Its DER is the one spelling of it, nothing after.
 * @param {Buffer} spki @param {number} [claimed]
 * @returns {KeyObject}
 */
export function publicKey(spki, claimed) {
  /** @type {KeyObject} */
  let key;
  try {
    key = createPublicKey({ key: spki, format: "der", type: "spki" });
    if (!key.export({ format: "der", type: "spki" }).equals(spki)) return refuse("bad_publicKey");
  } catch { return refuse("bad_publicKey"); }
  const d = key.asymmetricKeyDetails ?? {};
  const is = key.asymmetricKeyType === "ec" && d.namedCurve === "prime256v1" ? ES256
    : key.asymmetricKeyType === "rsa" && (d.modulusLength ?? 0) >= 2048 && (d.modulusLength ?? 0) <= 4096 && d.publicExponent === 65537n ? RS256 : null;
  if (is === null || (claimed !== undefined && claimed !== is)) return refuse("wrong_algorithm");
  return key;
}

/**
 * A new key, as navigator.credentials.create() answers.
 * @param {any} sent  { credentialId, clientData, authenticatorData, publicKey, algorithm }
 * @param {Address} address
 * @returns {Checked & { publicKey: Buffer }}
 */
export function checkSetUp(sent, address) {
  const id = bytes(sent?.credentialId, "credentialId");
  const challenge = clientData(bytes(sent?.clientData, "clientData"), "webauthn.create", address);
  const a = bytes(sent?.authenticatorData, "authenticatorData");
  const { flags, counter } = authenticatorData(a, address);
  // After the counter: 16 bytes of the phone's model, then the id's length and the id.
  if (!(flags & KEY_ATTACHED) || a.length < 55 || a.length < 55 + a.readUInt16BE(53)) return refuse("bad_authenticatorData");
  if (!a.subarray(55, 55 + a.readUInt16BE(53)).equals(id)) return refuse("wrong_credential");
  const spki = bytes(sent?.publicKey, "publicKey");
  if (sent?.algorithm !== ES256 && sent?.algorithm !== RS256) return refuse("wrong_algorithm");
  publicKey(spki, sent.algorithm);
  return { challenge, counter, credentialId: sent.credentialId, publicKey: spki };
}

/**
 * A signature, as navigator.credentials.get() answers, by the key we hold.
 * @param {any} sent  { credentialId, clientData, authenticatorData, signature }
 * @param {Address} address
 * @param {{ credentialId: string, publicKey: Buffer }} held
 * @returns {Checked}
 */
export function checkPass(sent, address, held) {
  bytes(sent?.credentialId, "credentialId");
  if (sent.credentialId !== held.credentialId) return refuse("wrong_credential");
  const said = bytes(sent?.clientData, "clientData");
  const challenge = clientData(said, "webauthn.get", address);
  const a = bytes(sent?.authenticatorData, "authenticatorData");
  const { counter } = authenticatorData(a, address);
  const signature = bytes(sent?.signature, "signature");
  const signed = Buffer.concat([a, createHash("sha256").update(said).digest()]);
  // SHA-256 under either: ECDSA with a DER signature, or RSA with PKCS #1 v1.5.
  let good = false;
  try { good = verify("sha256", signed, publicKey(held.publicKey), signature); }
  catch (e) { if (e instanceof CheckError) throw e; }
  return good ? { challenge, counter, credentialId: sent.credentialId } : refuse("wrong_signature");
}
