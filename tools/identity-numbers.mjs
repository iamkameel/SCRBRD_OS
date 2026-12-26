#!/usr/bin/env node
/**
 * SCRBRD — moving the identity numbers on file, and rotating their keys
 * (docs/design/IDENTITY_NUMBERS.md §9 step 3 and §3.3; db/232).
 *
 * Run by the lead, as the schema owner (DATABASE_URL), with the SAME three keys
 * the API has: SEAL_KEYS, SEAL_KEY_CURRENT, FINGERPRINT_KEYS.
 *
 *   node tools/identity-numbers.mjs seal            count, seal, prove, undo
 *   node tools/identity-numbers.mjs seal --commit   the same, and keep it
 *   node tools/identity-numbers.mjs reseal [--commit]         under the current
 *        sealing key, what is sealed under an older one
 *   node tools/identity-numbers.mjs refingerprint [--commit]  under the current
 *        fingerprint key
 *   node tools/identity-numbers.mjs check           open every one (a restored
 *        backup, step 6). It writes only that each was opened.
 *
 * A DRY RUN IS THE REAL RUN, undone: the counts it prints are of rows written
 * and read back. Each command is one transaction and can be run again: a second
 * run finds nothing left to do. Counts only are printed, never a number, a name
 * or a key. Nothing is thrown away: a number that fails a check is sealed too,
 * matches nothing, and is on the office's list to ask the family about. The
 * plain column is not touched here; a later file drops it.
 */
import { readKeyRing } from "../services/api/crypto/key-ring.mjs";
import { PURPOSE, printOf, sameKeys, sealOnFile, stop } from "../services/api/crypto/seal-on-file.mjs";
import { ownerUrl } from "./db-url.mjs";
import { createRequire } from "node:module";

const pg = createRequire(new URL("../services/api/package.json", import.meta.url))("pg");
const DO = ["seal", "reseal", "refingerprint", "check"];
const [what, ...flags] = process.argv.slice(2);
const commit = flags.includes("--commit");
if (!DO.includes(what) || flags.some((f) => f !== "--commit") || (what === "check" && commit)) {
  console.error(`Say which: ${DO.join(", ")}. Add --commit to keep it (check keeps nothing but its log).`);
  process.exit(2);
}
const ring = readKeyRing(process.env);
if (!ring.ready) {
  console.error(ring.why === "not_set" ? "✗ SEAL_KEYS, SEAL_KEY_CURRENT and FINGERPRINT_KEYS are not set. Nothing was read."
    : "✗ SEAL_KEYS, SEAL_KEY_CURRENT or FINGERPRINT_KEYS can't be read. Nothing was read.");
  process.exit(1);
}
const print = (/** @type {{ school: string, kind: string, country: string, number: string }} */ n) => printOf(ring, n);

const db = new pg.Client({ connectionString: ownerUrl() });
await db.connect();
const q = async (/** @type {string} */ text, /** @type {unknown[]} */ params = []) => (await db.query(text, params)).rows;
const used = (/** @type {string} */ school, /** @type {string} */ player, /** @type {string} */ why, /** @type {string} */ result) =>
  q(`insert into identity_number_use (school_id, player_id, why, result) values ($1, $2, $3, $4)`, [school, player, why, result]);

async function seal() {
  const n = await sealOnFile(q, ring, null);
  return { "on file, not sealed yet": n.onFile, sealed: n.sealed, "check digit wrong": n.checkDigit, "not his date of birth": n.birthday, "one number, two boys": n.twoBoys };
}

/** Every sealed number, opened, and what `each` does with it. @param {string} where @param {(r: any, number: string) => Promise<unknown>} each */
async function opened(where, each) {
  const rows = await q(`select player_id, school_id, kind, country, sealed, key_id from player_identity_number where kind <> 'none' and ${where} order by player_id for update`);
  let shut = 0;
  for (const r of rows) {
    let number;
    try { number = ring.open(PURPOSE, r.player_id, r.key_id, r.sealed); } catch { shut++; continue; }
    await each(r, number);
    await used(r.school_id, r.player_id, "rotation", "opened");
  }
  if (shut) throw stop(`${shut} of ${rows.length} can't be opened with the keys set here. Nothing was changed. Set the key they were sealed with beside the others.`);
  return rows.length;
}

let failed = false;
try {
  await db.query("begin");
  await db.query("set local lock_timeout = '10s'");
  sameKeys(ring, await q(`select distinct key_id, fingerprint_key_id from player_identity_number where kind <> 'none'`), what !== "refingerprint");
  /** @type {Record<string, number>} */ let said;
  if (what === "seal") said = await seal();
  else if (what === "reseal") {
    said = { "sealed again": await opened(`key_id <> '${ring.keyId.replace(/'/g, "")}'`, (r, number) => {
      const s = ring.seal(PURPOSE, r.player_id, number);
      return q(`update player_identity_number set sealed = $2, key_id = $3 where player_id = $1`, [r.player_id, s.sealed, s.keyId]);
    }) };
    const [old] = await q(`select count(*)::int as n from player_identity_number where key_id <> $1`, [ring.keyId]);
    said["still under an older key"] = old.n;
  } else if (what === "refingerprint") {
    said = { "fingerprinted again": await opened(`fingerprint is not null and fingerprint_key_id <> '${ring.fingerprintKeyId.replace(/'/g, "")}'`, (r, number) =>
      q(`update player_identity_number set fingerprint = $2, fingerprint_key_id = $3 where player_id = $1`,
        [r.player_id, print({ school: r.school_id, kind: r.kind, country: r.country, number }), ring.fingerprintKeyId])) };
    const [old] = await q(`select count(*)::int as n from player_identity_number where fingerprint is not null and fingerprint_key_id <> $1`, [ring.fingerprintKeyId]);
    said["still matched under an older key"] = old.n;
  } else said = { opened: await opened("true", async () => {}) };
  await db.query(commit || what === "check" ? "commit" : "rollback");
  for (const [k, v] of Object.entries(said)) console.log(`  ${String(v).padStart(6)}  ${k}`);
  console.log(what === "check" ? "✓ every sealed number opens" : commit ? `✓ ${what}: kept` : `✓ ${what}: a dry run. Nothing was kept; add --commit to keep it`);
} catch (/** @type {any} */ e) {
  await db.query("rollback").catch(() => {});
  // Never the database's own words: they can carry a row.
  console.error(`✗ ${e?.said ? e.message : `stopped (${e?.code || e?.name || "error"}). Nothing was kept.`}`);
  failed = true;
} finally { await db.end(); }
process.exit(failed ? 1 : 0);
