#!/usr/bin/env node
/**
 * Moving the identity numbers on file, and rotating their keys, end to end
 * (tools/identity-numbers.mjs; db/232; DEPLOYING.md; docs/pilot/SECRETS_ROTATION.md).
 *
 * The command is run as the lead runs it, a process of its own with the three
 * settings, on this database, with keys made when the walk runs:
 *
 *   1. NO KEYS, OR ONE THAT CAN'T BE READ: it stops, and nothing is read.
 *   2. SEAL. A dry run counts and changes nothing; the real run seals the same
 *      counts, each number opening to the one on file; a second run finds none.
 *   3. RESEAL under a second key: dry, real, and again. The first key is then
 *      not needed.
 *   4. A KEY THAT IS MISSING, or another one under its name, stops the run with
 *      every row as it was.
 *   5. REFINGERPRINT under a second key: dry, real, and again. Until it has run,
 *      nothing is sealed under the new one.
 *   6. Nothing printed holds a number, a name or a key.
 *
 * Every number is invented. Leaves the database as it found it, but for the use
 * log, which nothing may empty.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-identity-keys.mjs
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { ownerUrl } from "./db-url.mjs";
import { readKeyRing } from "../services/api/crypto/key-ring.mjs";
import { luhnCheckDigit } from "@scrbrd/policy/sa-id";

const SCHOOL = "11111111-1111-1111-1111-111111111111", OTHER = "22222222-2222-2222-2222-222222222222";
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

const db = new pg.Client({ connectionString: ownerUrl() });
await db.connect();
const q = async (t, p) => (await db.query(t, p)).rows;

// ── The keys, made now ──
const made = Object.fromEntries(["one", "two", "three", "four", "match1", "match2", "wrong"].map((k) => [k, randomBytes(32).toString("base64")]));
/** The three settings. `seals` first is the current one. */
const keys = (seals, prints = ["match1"]) => ({
  SEAL_KEYS: seals.map((k) => `${k}:${made[k]}`).join(","), SEAL_KEY_CURRENT: seals[0], FINGERPRINT_KEYS: prints.map((k) => `${k}:${made[k]}`).join(","),
});
const printed = [];
/** Run the command. The counts it prints come back by their words. */
const run = (settings, ...args) => {
  const r = spawnSync(process.execPath, ["tools/identity-numbers.mjs", ...args], { encoding: "utf8", env: { ...process.env, DATABASE_URL: ownerUrl(), ...settings } });
  const out = r.stdout + r.stderr;
  printed.push(out);
  return { code: r.status, out, n: Object.fromEntries([...r.stdout.matchAll(/^ +(\d+) {2}(.+)$/gm)].map((m) => [m[2], Number(m[1])])) };
};
/** Everything the command could write to, as one value. */
const state = async () => JSON.stringify(await q(`select
  (select md5(coalesce(string_agg(n::text, '|' order by n.player_id), '')) from player_identity_number n) as sealed,
  (select md5(coalesce(string_agg(p.id::text || coalesce(p.id_number, '-') || coalesce(p.born::text, '-'), '|' order by p.id), '')) from player p) as roster,
  (select count(*)::int from player_id_number_change) as changes, (select count(*)::int from identity_number_use) as uses`));
const unchanged = async (what, before, r, words) => ok(`${what}: it stops in words, and every row is as it was`, r.code === 1 && words.test(r.out) && (await state()) === before, r.out);

const NAME = "Walk Keyring";
const Y = new Date().getUTCFullYear() - 14;
const saId = (born, seq) => { const b = born.replace(/-/g, "").slice(2) + seq + "08"; return b + luhnCheckDigit(b); };
const D1 = `${Y}-03-14`, D2 = `${Y}-09-02`;
const good = saId(D1, "7301"), shared = saId(D1, "7302"), away = saId(D2, "7303"), late = saId(D2, "7304"), digit = saId(D1, "7305");
const bad = digit.slice(0, 12) + ((Number(digit[12]) + 1) % 10);
const add = async (tag, number, born, school = SCHOOL) => (await q(
  `insert into player (school_id, team_code, full_name, surname, squad_no, playing_role, born, id_number)
   values ($1, 'U15A', $2, 'Keyring', 232, 'batter', $3, $4) returning id`, [school, `${NAME} ${tag}`, born, number]))[0].id;
const row = async (id) => (await q(`select * from player_identity_number where player_id = $1`, [id]))[0];
const opens = (settings, id, r) => { const ring = readKeyRing(settings); try { return ring.ready ? ring.open("identity-number", id, r.key_id, r.sealed) : null; } catch { return null; } };

// What is sealed already is another walk's, under its own keys: put aside, and put back.
const [{ kept }] = await q(`select coalesce(jsonb_agg(to_jsonb(n)), '[]') as kept from player_identity_number n`);
const [{ last }] = await q(`select coalesce(max(at), '-infinity')::text as last from player_id_number_change`);
const clear = async () => {
  await q(`delete from player_identity_number`);
  await q(`delete from player where full_name like $1`, [`${NAME} %`]);
};
try {
  await clear();
  const A = await add("Good", good, D1), B = await add("Shared", shared, D1), C = await add("Sharer", shared, D1);
  const E = await add("Digit", bad, D1);
  // On file before db/172 compared the two: the owner's own write is let through.
  const F = await add("Birthday", late, D1);
  const W = await add("Away", good, D1, OTHER);
  const [{ n: onFile }] = await q(`select count(*)::int as n from player where id_number is not null`);
  let before = await state();

  group("1. Without keys it can read, it stops");
  await unchanged("none set", before, run({ SEAL_KEYS: "", SEAL_KEY_CURRENT: "", FINGERPRINT_KEYS: "" }, "seal", "--commit"), /are not set\. Nothing was read/);
  await unchanged("one that is too short", before, run({ ...keys(["one"]), SEAL_KEYS: "one:abc" }, "seal", "--commit"), /can't be read\. Nothing was read/);
  await unchanged("a current key that is not among them", before, run({ ...keys(["one"]), SEAL_KEY_CURRENT: "two" }, "seal", "--commit"), /can't be read\. Nothing was read/);
  await unchanged("one value for both jobs", before, run({ ...keys(["one"]), FINGERPRINT_KEYS: `match1:${made.one}` }, "seal", "--commit"), /can't be read\. Nothing was read/);

  group("2. Seal: counted, kept, and nothing left to do");
  const K1 = keys(["one"]);
  const dry = run(K1, "seal");
  ok("the dry run counts every number on file", dry.code === 0 && dry.n.sealed === onFile && dry.n["on file, not sealed yet"] === onFile && /a dry run\. Nothing was kept/.test(dry.out), dry.out);
  ok("...and changes nothing", (await state()) === before);
  const real = run(K1, "seal", "--commit");
  ok("the real run gives the same counts, and keeps them", real.code === 0 && JSON.stringify(real.n) === JSON.stringify(dry.n) && /seal: kept/.test(real.out), real.out);
  const each = await q(`select n.*, p.id_number from player_identity_number n join player p on p.id = n.player_id`);
  ok("every one on file is sealed, opens to its number, and shows six digits", each.length === onFile && each.every((r) => opens(K1, r.player_id, r) === r.id_number && r.shown === r.id_number.slice(0, 6) && !r.sealed.includes(r.id_number)));
  const is = async (id) => (await row(id))?.check_state;
  ok("a good number passes", (await is(A)) === "passed" && (await row(A)).fingerprint != null);
  ok("one number on two boys is both boys' to ask about, and matches neither", (await is(B)) === "duplicate" && (await is(C)) === "duplicate" && (await row(B)).same_as === (await row(C)).same_as && (await row(B)).fingerprint === null);
  ok("a wrong check digit is sealed, and matches nothing", (await is(E)) === "failed" && (await row(E)).fingerprint === null);
  ok("so is one that is not his date of birth", (await is(F)) === "disagrees" && (await row(F)).fingerprint === null, await is(F));
  ok("the same number at another school is another boy's, and passes", (await is(W)) === "passed" && !(await row(W)).fingerprint.equals((await row(A)).fingerprint));
  ok("the plain column is not touched", JSON.parse(await state())[0].roster === JSON.parse(before)[0].roster);
  before = await state();
  const again = run(K1, "seal", "--commit");
  ok("a second run seals none and writes nothing", again.code === 0 && again.n.sealed === 0 && (await state()) === before, again.out);
  const all = run(K1, "check");
  ok("check opens every one", all.code === 0 && all.n.opened === onFile && /every sealed number opens/.test(all.out), all.out);

  group("3. Reseal under a second key");
  const K21 = keys(["two", "one"]), K2 = keys(["two"]);
  before = await state();
  const dry2 = run(K21, "reseal");
  ok("the dry run counts every one, and changes nothing", dry2.code === 0 && dry2.n["sealed again"] === onFile && (await state()) === before, dry2.out);
  const real2 = run(K21, "reseal", "--commit");
  ok("the real run seals each again, and says none is under an older key", real2.code === 0 && real2.n["sealed again"] === onFile && real2.n["still under an older key"] === 0, real2.out);
  const moved = await q(`select n.*, p.id_number from player_identity_number n join player p on p.id = n.player_id`);
  ok("each opens with the new key alone, and not with the old", moved.every((r) => /^two\./.test(r.key_id) && opens(K2, r.player_id, r) === r.id_number && opens(K1, r.player_id, r) === null));
  const print = (r) => [r.player_id, r.fingerprint?.toString("hex"), r.check_state, r.shown];
  const sorted = (rows) => JSON.stringify(rows.map(print).sort());
  ok("what it is matched by, and its check, are as they were", sorted(moved) === sorted(each));
  before = await state();
  const again2 = run(K21, "reseal", "--commit");
  ok("a second run seals none and writes nothing", again2.code === 0 && again2.n["sealed again"] === 0 && (await state()) === before, again2.out);
  const alone = run(K2, "check");
  ok("the old key taken away, every one opens", alone.code === 0 && alone.n.opened === onFile, alone.out);

  group("4. A key that is missing, or another under its name");
  // One boy more, under a third key: a run that can open him and nobody else.
  const G = await add("Late", away, D2);
  const third = run(keys(["three", "two"]), "seal", "--commit");
  ok("a boy added since is sealed under the key named current", third.code === 0 && third.n.sealed === 1 && /^three\./.test((await row(G)).key_id), third.out);
  before = await state();
  await unchanged("reseal without the key most are under", before, run(keys(["four", "three"]), "reseal", "--commit"), new RegExp(`${onFile} of ${onFile + 1} can't be opened .* Nothing was changed`));
  await unchanged("refingerprint without it", before, run(keys(["three"], ["match2", "match1"]), "refingerprint", "--commit"), /can't be opened .* Nothing was changed/);
  await unchanged("check without it", before, run(keys(["three"]), "check"), /can't be opened/);
  const wrong = { ...keys(["two", "three"]), SEAL_KEYS: `two:${made.wrong},three:${made.three}` };
  for (const what of ["seal", "reseal", "refingerprint"]) await unchanged(`${what} with another key under the old name`, before, run(wrong, what, "--commit"), /not the keys the numbers on record were sealed and matched with/);

  group("5. Refingerprint under a second key");
  const F2 = keys(["three", "two"], ["match2", "match1"]);
  await unchanged("nothing is sealed under the new one first", before, run(F2, "seal", "--commit"), /not the keys the numbers on record/);
  await unchanged("nor sealed again", before, run(F2, "reseal", "--commit"), /not the keys the numbers on record/);
  const matched = (await q(`select count(*)::int as n from player_identity_number where fingerprint is not null`))[0].n;
  const dry3 = run(F2, "refingerprint");
  ok("the dry run counts the ones that match, and changes nothing", dry3.code === 0 && matched > 2 && dry3.n["fingerprinted again"] === matched && (await state()) === before, dry3.out);
  const real3 = run(F2, "refingerprint", "--commit");
  ok("the real run does each", real3.code === 0 && real3.n["fingerprinted again"] === matched && real3.n["still matched under an older key"] === 0, real3.out);
  const a = await row(A), ring = readKeyRing(F2);
  ok("each is matched under the new key, as the API makes it", /^match2\./.test(a.fingerprint_key_id) && ring.ready && a.fingerprint.equals(ring.fingerprint(["1", SCHOOL, "sa_id", "ZA", good]))
    && (await q(`select 1 from player_identity_number where fingerprint is not null and fingerprint_key_id <> $1`, [a.fingerprint_key_id])).length === 0);
  ok("the ones that match nothing still match nothing", (await row(B)).fingerprint === null && (await row(E)).fingerprint === null);
  before = await state();
  const again3 = run(F2, "refingerprint", "--commit");
  ok("a second run does none and writes nothing", again3.code === 0 && again3.n["fingerprinted again"] === 0 && (await state()) === before, again3.out);
  const last2 = run(F2, "reseal", "--commit");
  ok("and the sealing key can be rotated again", last2.code === 0 && last2.n["sealed again"] === onFile && last2.n["still under an older key"] === 0, last2.out);

  group("6. What it printed");
  const text = printed.join("\n");
  const numbers = (await q(`select id_number from player where id_number is not null`)).map((r) => r.id_number);
  const names = (await q(`select full_name from player where id_number is not null`)).map((r) => r.full_name);
  ok("no number, no name and no key", [...numbers, ...numbers.map((n) => n.slice(0, 6)), ...names, ...Object.values(made)].filter((v) => text.includes(v)).length === 0 && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(text));
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e.message);
} finally {
  try {
    await clear();
    await q(`delete from player_id_number_change where how = 'migrated' and at > $1::timestamptz`, [last]);
    await q(`insert into player_identity_number select * from jsonb_populate_recordset(null::player_identity_number, $1::jsonb)`, [JSON.stringify(kept)]);
  } catch (e) { fail++; console.log("  ✗ cleanup:", e.message); }
  await db.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
