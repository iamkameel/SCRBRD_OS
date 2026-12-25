/** Staying signed in, the API's half (auth/stay.mjs, db/220): what is signed, and what each refusal is. Run with: node services/api/auth/stay.test.mjs */
import assert from "node:assert/strict";
import { signInToken, stayRoutes, stayWords, phoneName, STAY_KEY_RATE } from "./stay.mjs";
import { verifyToken } from "./auth.mjs";

let n = 0;
const it = async (/** @type {string} */ name, /** @type {() => unknown} */ fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
const refused = (/** @type {Promise<unknown>} */ p, /** @type {string} */ code) => assert.rejects(p, (/** @type {any} */ e) => e.code === code);
const APP = "walk-not-a-key", KEY = "11111111-1111-4111-8111-111111111111", SESSION = "22222222-2222-4222-8222-222222222222", USER = "33333333-3333-4333-8333-333333333333";
const pairOf = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
const jwkOf = async (/** @type {any} */ p) => { const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", p.publicKey); return { kty, crv, x, y }; };
const sign = async (/** @type {any} */ p, /** @type {string} */ words) => Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, p.privateKey, new TextEncoder().encode(words))).toString("base64url");

const mine = await pairOf(), other = await pairOf();
/** @type {any[]} */
const asked = [];
/** @type {any} */
let answer = { ok: true, user_id: USER, device_id: "dev-a", session_id: SESSION, epoch: 2, resumed: false };
const jwk = await jwkOf(mine);
const pool = /** @type {any} */ ({ query: async (/** @type {string} */ sql, /** @type {any[]} */ params) => {
  asked.push([sql, params]);
  if (sql.includes("auth_session_open_by")) return { rows: [{ session_id: SESSION, epoch: 0, key_id: params[4] ? KEY : null }] };
  if (sql.includes("stay_challenge_start")) return { rows: [{ ok: params[0] === KEY }] };
  if (sql.includes("stay_key_public")) return { rows: [{ jwk: params[0] === KEY ? jwk : null }] };
  return { rows: [answer] };
} });
let clock = 0;
/** @returns {any} */
const routes = () => stayRoutes({ pool, secret: APP, now: () => clock, production: false });
const req = /** @type {any} */ ({ headers: {}, socket: {} });
const sent = () => asked.filter(([s]) => s.includes("stay_renew(")).length;

await it("a sign-in keeps the phone's public half, and calls the phone by a plain name", async () => {
  const r = await signInToken(pool, APP, { userId: USER, deviceId: "dev-a", stay: { jwk, keep: true }, agent: "Mozilla/5.0 (iPhone) Version/17 Safari/604" });
  assert.deepEqual([r.stay, verifyToken(r.token, APP).sid], [{ key: KEY }, SESSION]);
  const p = asked.at(-1)[1];
  assert.deepEqual([JSON.parse(p[4]), p[5], p[6]], [jwk, true, "iPhone, Safari"]);
});
await it("a key it cannot read, or one sent with its private half, is left out, and the sign-in is good", async () => {
  for (const bad of [{ kty: "EC", crv: "P-256", x: "no", y: "no" }, { ...jwk, d: "private" }]) {
    const r = await signInToken(pool, APP, { userId: USER, deviceId: "dev-a", stay: { jwk: bad } });
    assert.equal(r.stay, undefined); assert.ok(r.token); assert.equal(asked.at(-1)[1][4], null);
  }
});
await it("a renewal: the server's challenge, signed by this key, for this session", async () => {
  const s = routes(), { challenge } = await s.challenge({ key: KEY }, req);
  assert.notEqual(asked.at(-1)[1][1], challenge, "the challenge itself is not kept");
  const r = await s.renew({ key: KEY, challenge, session: SESSION, sig: await sign(mine, stayWords(KEY, challenge, SESSION)) }, req);
  const c = verifyToken(r.token, APP);
  assert.deepEqual([c.sub, c.did, c.sid, c.sep, r.resumed], [USER, "dev-a", SESSION, 2, false]);
});
await it("another key, another session, another challenge: refused before the database is asked", async () => {
  const s = routes(), { challenge } = await s.challenge({ key: KEY }, req), was = sent();
  await refused(s.renew({ key: KEY, challenge, session: SESSION, sig: await sign(other, stayWords(KEY, challenge, SESSION)) }, req), "stay_proof");
  await refused(s.renew({ key: KEY, challenge, session: null, sig: await sign(mine, stayWords(KEY, challenge, SESSION)) }, req), "stay_proof");
  await refused(s.renew({ key: KEY, challenge: "another", session: SESSION, sig: await sign(mine, stayWords(KEY, challenge, SESSION)) }, req), "stay_proof");
  await refused(s.renew({ key: KEY, challenge, session: "x", sig: "" }, req), "stay_proof");
  assert.equal(sent(), was);
});
await it("the database's refusal is the phone's, by name", async () => {
  const s = routes();
  for (const reason of ["stay_over", "session_revoked", "stay_proof"]) {
    answer = { ok: false, reason };
    await refused(s.renew({ key: KEY, challenge: "c", sig: await sign(mine, stayWords(KEY, "c", null)) }, req), reason);
  }
  await refused(s.challenge({ key: SESSION }, req), "stay_over");
  await refused(s.challenge({ key: "x" }, req), "stay_over");
});
await it("too many is 429, for one phone, and passes", async () => {
  const s = routes();
  for (let i = 0; i < STAY_KEY_RATE.burst; i++) await s.challenge({ key: KEY }, req);
  await assert.rejects(s.challenge({ key: KEY }, req), (/** @type {any} */ e) => e.status === 429);
  clock += 60_000; await s.challenge({ key: KEY }, req);
});
await it("a phone's name is plain, and never the browser's own words", () => {
  assert.equal(phoneName("Mozilla/5.0 (Linux; Android 13) Chrome/120 Mobile Safari/537"), "Android phone, Chrome");
  assert.equal(phoneName("<b>x</b>"), "A device"); assert.equal(phoneName(undefined), "A device");
});
console.log(`\n${n} passed`);
