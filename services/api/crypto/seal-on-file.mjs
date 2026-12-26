/**
 * SCRBRD — sealing the identity numbers written before there were keys
 * (docs/design/IDENTITY_NUMBERS.md §9 step 3; db/232, db/238 §8).
 *
 * One piece of code for both who do it: the owner's button on Platform
 * (identity-number-api.mjs) and the lead's tool (tools/identity-numbers.mjs).
 * The caller holds the transaction: everything here is kept or none of it is.
 *
 * Nothing is thrown away. A number that fails a check is sealed too, matches
 * nothing, and is on the office's list to ask the family about. What comes back
 * is counts: never a number, a name or a key.
 */
import { randomUUID } from "node:crypto";
import { readIdentityNumber } from "@scrbrd/policy/identity-number";
import { bornFromSaId } from "@scrbrd/policy/sa-id";
/** @import { KeyRing } from "./key-ring.mjs" */

export const PURPOSE = "identity-number";

/** What stops a run, said in words; the caller undoes everything. @param {string} words */
export const stop = (words) => Object.assign(new Error(words), { said: true });
const label = (/** @type {string} */ id) => id.split(".")[0];

/** What two numbers are matched by, the school inside it. @param {KeyRing} ring @param {{ school: string, kind: string, country: string, number: string }} n */
export const printOf = (ring, n) => ring.fingerprint(["1", n.school.toLowerCase(), n.kind, n.country, n.number]);

/** Keys that aren't the ones in use would seal what the server can never match or open. @param {KeyRing} ring @param {{ key_id: string, fingerprint_key_id: string | null }[]} keys @param {boolean} [prints] */
export function sameKeys(ring, keys, prints = true) {
  if (keys.some((k) => label(k.key_id) === label(ring.keyId) && k.key_id !== ring.keyId)
      || (prints && keys.some((k) => k.fingerprint_key_id && k.fingerprint_key_id !== ring.fingerprintKeyId))) {
    throw stop("These are not the keys the numbers on record were sealed and matched with. Nothing was changed.");
  }
}

/**
 * @param {(text: string, params?: unknown[]) => Promise<any[]>} q  in the caller's transaction
 * @param {KeyRing} ring  @param {string | null} session  the caller's sign-in; null for the schema owner
 */
export async function sealOnFile(q, ring, session) {
  const rows = await q(`select * from identity_numbers_plain($1::uuid)`, [session]);
  const held = await q(`select * from identity_numbers_held($1::uuid)`, [session]);
  sameKeys(ring, held);
  /** @type {Map<string, string[]>} */ const boys = new Map();
  const under = (/** @type {any} */ r) => printOf(ring, { school: r.school_id, kind: "sa_id", country: "ZA", number: r.id_number }).toString("hex");
  for (const r of rows) boys.set(under(r), [...(boys.get(under(r)) ?? []), r.player_id]);
  const n = { onFile: rows.length, sealed: 0, checkDigit: 0, birthday: 0, twoBoys: 0 };
  /** @type {Map<string, string>} */ const groups = new Map();
  for (const r of rows) {
    const read = readIdentityNumber({ number: r.id_number });
    const fp = under(r), already = held.find((h) => h.fingerprint && h.school_id === r.school_id && h.fingerprint.toString("hex") === fp);
    const born = bornFromSaId(r.id_number);
    let state = "passed", group = null;
    if (!read?.ok) { state = "failed"; n.checkDigit++; }
    else if ((boys.get(fp) ?? []).length > 1 || already) {
      // Neither is matched until the office says whose it is, the one written since included.
      state = "duplicate"; n.twoBoys++;
      if (!groups.has(fp)) groups.set(fp, randomUUID());
      group = groups.get(fp) ?? null;
    } else if (r.born && born !== r.born) { state = "disagrees"; n.birthday++; }
    const s = ring.seal(PURPOSE, r.player_id, r.id_number);
    const [back] = await q(`select * from identity_number_seal_on_file($1::uuid, $2::uuid, $3, $4, $5, $6, $7::date, $8, $9::uuid, $10::uuid)`,
      [session, r.player_id, s.sealed, s.keyId, Buffer.from(fp, "hex"), ring.fingerprintKeyId, born, state, group, state === "duplicate" ? already?.player_id ?? null : null]);
    if (!back || ring.open(PURPOSE, r.player_id, back.key_id, back.sealed) !== r.id_number) throw stop("A number read back was not the one on file. Nothing was kept.");
    n.sealed++;
  }
  const left = (await q(`select * from identity_numbers_plain($1::uuid)`, [session])).length;
  if (left || n.sealed !== rows.length) throw stop(`${left} on file and not sealed. Nothing was kept.`);
  return n;
}
