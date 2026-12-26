// The key ring and the fingerprint (docs/design/IDENTITY_NUMBERS.md §3.3, §3.4).
// Every key here is plain words hashed when the test runs.
import { createHash } from "node:crypto";
import { inspect } from "node:util";
import { readKeyRing, keyRingLine, SealError } from "./key-ring.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d)}` : ""); } };
const made = (/** @type {string} */ words) => createHash("sha256").update(words).digest("base64");
const ring = (/** @type {Record<string, string>} */ over = {}) => readKeyRing({
  SEAL_KEYS: `one:${made("first walk words")}`, SEAL_KEY_CURRENT: "one", FINGERPRINT_KEYS: `match:${made("matching walk words")}`, ...over });
const refused = (/** @type {() => unknown} */ fn) => { try { fn(); return "opened"; } catch (e) { return e instanceof SealError ? e.code : String(e); } };

const BOY = "aaaaaaaa-0000-0000-0000-000000000001", OTHER = "aaaaaaaa-0000-0000-0000-000000000002";
const TEXT = "PLAINWORDS";
const r = ring();
if (!r.ready) throw new Error("the ring did not read");

const a = r.seal("identity-number", BOY, TEXT);
ok("what is sealed opens", r.open("identity-number", BOY, a.keyId, a.sealed) === TEXT);
ok("...and does not hold what was sealed", !a.sealed.includes(Buffer.from(TEXT)));
ok("a fresh nonce each time", !a.sealed.equals(r.seal("identity-number", BOY, TEXT).sealed));
ok("copied to another child's row, it does not open", refused(() => r.open("identity-number", OTHER, a.keyId, a.sealed)) === "not_opened");
ok("nor for another purpose", refused(() => r.open("medical", BOY, a.keyId, a.sealed)) === "not_opened");
for (const at of [0, 5, 20, a.sealed.length - 1]) {
  const bent = Buffer.from(a.sealed); bent[at] ^= 1;
  ok(`a byte changed at ${at}, it does not open`, refused(() => r.open("identity-number", BOY, a.keyId, bent)) === "not_opened");
}
ok("cut short, it does not open", refused(() => r.open("identity-number", BOY, a.keyId, a.sealed.subarray(0, 12))) === "not_opened");

// Rotation: the new key beside the old.
const two = ring({ SEAL_KEYS: `one:${made("first walk words")}, two:${made("second walk words")}`, SEAL_KEY_CURRENT: "two" });
if (!two.ready) throw new Error("two keys did not read");
ok("the old key still opens beside the new", two.open("identity-number", BOY, a.keyId, a.sealed) === TEXT);
ok("a new value is sealed under the new key", two.seal("identity-number", BOY, TEXT).keyId.startsWith("two."));
const gone = ring({ SEAL_KEYS: `two:${made("second walk words")}`, SEAL_KEY_CURRENT: "two" });
if (!gone.ready) throw new Error("the new key alone did not read");
ok("a key that is gone says so, and opens nothing", refused(() => gone.open("identity-number", BOY, a.keyId, a.sealed)) === "key_missing");
const wrong = ring({ SEAL_KEYS: `one:${made("not the first words")}` });
if (!wrong.ready) throw new Error("a wrong key is still a key");
ok("a wrong key under the old id is another id", wrong.keyId !== r.keyId && wrong.keyId.startsWith("one."));
ok("...and opens nothing of the old one", refused(() => wrong.open("identity-number", BOY, a.keyId, a.sealed)) === "key_missing");

// The fingerprint.
const p = ["1", "school-a", "sa_id", "ZA", TEXT];
ok("one number is one fingerprint", r.fingerprint(p).equals(r.fingerprint([...p])));
ok("another school is another", !r.fingerprint(p).equals(r.fingerprint(["1", "school-b", ...p.slice(2)])));
ok("the parts can't run into each other", !r.fingerprint(["ab", "c"]).equals(r.fingerprint(["a", "bc"])));
ok("it does not move with the sealing key", two.fingerprint(p).equals(r.fingerprint(p)));
const other = ring({ FINGERPRINT_KEYS: `match:${made("other matching words")}` });
ok("another fingerprint key is another fingerprint, and another id", other.ready && !other.fingerprint(p).equals(r.fingerprint(p)) && other.fingerprintKeyId !== r.fingerprintKeyId);

// Without keys, or with ones that can't be read: no ring, a reason, no throw.
const none = readKeyRing({});
ok("no keys at all: not ready, not set", !none.ready && none.why === "not_set");
/** @type {[string, Record<string, string>][]} */
const BAD = [
  ["one of the two missing", { FINGERPRINT_KEYS: "" }],
  ["the current id names no key", { SEAL_KEY_CURRENT: "two" }],
  ["the whole key where its id goes", { SEAL_KEY_CURRENT: `one:${made("first walk words")}` }],
  ["two keys and no current id", { SEAL_KEYS: `one:${made("first walk words")},two:${made("second walk words")}`, SEAL_KEY_CURRENT: "" }],
  ["a key too short", { SEAL_KEYS: "one:c2hvcnQ=" }],
  ["an empty id", { SEAL_KEYS: `:${made("first walk words")}` }],
  ["two keys, one with no id", { SEAL_KEYS: `one:${made("first walk words")},${made("second walk words")}` }],
  ["one id twice", { SEAL_KEYS: `one:${made("first walk words")},one:${made("second walk words")}` }],
  ["one key for both jobs", { FINGERPRINT_KEYS: `match:${made("first walk words")}` }],
];
for (const [name, over] of BAD) { const x = ring(over); ok(`${name}: not ready, unreadable`, !x.ready && x.why === "unreadable"); }
/** The server's line for a set of keys names the setting to put right. @type {[Record<string, string>, RegExp][]} */
const NAMED = [
  [{ SEAL_KEYS: "one:c2hvcnQ=" }, /KEPT\. SEAL_KEYS is not a key/],
  [{ FINGERPRINT_KEYS: "" }, /KEPT\. FINGERPRINT_KEYS is not a key/],
  [{ SEAL_KEY_CURRENT: `one:${made("first walk words")}` }, /KEPT\. SEAL_KEY_CURRENT is not the id/],
  [{ FINGERPRINT_KEYS: `match:${made("first walk words")}` }, /hold the same key/],
];
for (const [over, says] of NAMED) ok(`the line says which: ${says.source}`, says.test(keyRingLine(ring(over))), keyRingLine(ring(over)));

// A lone key: no id, no third setting.
const lone = readKeyRing({ SEAL_KEYS: made("first walk words"), FINGERPRINT_KEYS: made("matching walk words") });
ok("two bare values are enough", lone.ready && lone.keyId.startsWith("k1.") && lone.fingerprintKeyId.startsWith("k1."));
if (!lone.ready) throw new Error("a lone key did not read");
const kept = lone.seal("identity-number", BOY, TEXT);
const later = readKeyRing({ SEAL_KEYS: `k1:${made("first walk words")},k2:${made("second walk words")}`, SEAL_KEY_CURRENT: "k2", FINGERPRINT_KEYS: made("matching walk words") });
ok("...and what it sealed still opens when a second key comes, given its id", later.ready && later.open("identity-number", BOY, kept.keyId, kept.sealed) === TEXT && later.fingerprint(p).equals(lone.fingerprint(p)));
ok("quotation marks and spaces around a value are not part of it", ring({ SEAL_KEYS: ` "one:${made("first walk words")}" `, SEAL_KEY_CURRENT: "'one'" }).ready);

// Nothing that prints the ring, or what the server says of it, prints a key.
const said = [inspect(r, { depth: 9, showHidden: true }), JSON.stringify(r), keyRingLine(r), ...BAD.map(([, o]) => keyRingLine(ring(o))), keyRingLine(none)].join("\n");
ok("no key is printed", !["first walk words", "matching walk words"].some((w) => said.includes(made(w)) || said.includes(made(w).slice(0, 12)) || said.includes(createHash("sha256").update(w).digest("hex").slice(0, 12))));
ok("the line says numbers are not kept", /NOT KEPT/.test(keyRingLine(none)));

console.log(`key-ring: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
