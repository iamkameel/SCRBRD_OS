/** A boy's phone and his PIN, the API's half (auth/phone-pin.mjs, db/264): her code, which PINs are too easy, and that none leaves this process. Run with: node services/api/auth/phone-pin.test.mjs */
import assert from "node:assert/strict";
import { CODE_SEC, PHONE_CODE_RATE, PHONE_RATE, isPin, phoneCode, phonePinRoutes, pinIsWeak, pinMac, readPhoneCode } from "./phone-pin.mjs";
import { stayRoutes, stayWords } from "./stay.mjs";
import { AuthError, signToken, verifyToken, withPrincipal } from "./auth.mjs";

let n = 0;
const it = async (/** @type {string} */ name, /** @type {() => unknown} */ fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
const refused = (/** @type {Promise<unknown>} */ p, /** @type {string} */ code) => assert.rejects(p, (/** @type {any} */ e) => e.code === code);
const APP = "walk-not-a-key", id = (/** @type {string} */ d) => `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(12)}`;
const PAIR = id("1"), BOY = id("2"), MUM = id("3"), KEY = id("4"), HIM = id("5"), CLAIM = id("6"), SESSION = id("7");
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
const jwk = await (async () => { const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey); return { kty, crv, x, y }; })();
const sign = async (/** @type {string} */ words) => Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(words))).toString("base64url");

/** @type {any[]} */
let asked = [];
/** @type {Record<string, any>} */
let says = {};
const query = async (/** @type {any} */ q, /** @type {any[]} */ params = []) => {
  const sql = typeof q === "string" ? q : q.text; asked.push([sql, params]);
  for (const [k, v] of Object.entries(says)) if (sql.includes(k)) { if (v instanceof Error) throw v; return { rows: v === null ? [] : [v] }; }
  return { rows: [] };
};
const client = { query, release: () => {} }, pool = /** @type {any} */ ({ query, connect: async () => client });
let clock = Date.UTC(2027, 0, 20, 12);
const routes = () => phonePinRoutes({ pool, secret: APP, now: () => clock, production: false });
const req = /** @type {any} */ ({ headers: { "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile" }, socket: {} });
const until = () => Math.floor(clock / 1000) + CODE_SEC;
const token = signToken({ userId: MUM, deviceId: "hers", sessionId: SESSION, epoch: 0 }, APP);
/** As the parent. @returns {Promise<{ status: number, body: any }>} */
const hers = async (/** @type {any} */ route, /** @type {any} */ body = {}) => {
  /** @type {any} */ const out = { status: 200 };
  const res = { status: (/** @type {number} */ s) => { out.status = s; return res; }, json: (/** @type {any} */ b) => { out.body = b; } };
  await route({ params: { id: BOY }, headers: { authorization: `Bearer ${token}` }, body }, res);
  return out;
};
const DIGITS = { account_id: HIM, digits: ["2013", "1409", "0914"] };

await it("her code says the boy, her and when it ends, and nobody else can write one", () => {
  const c = { pair: PAIR, player: BOY, by: MUM, until: until() }, code = phoneCode(APP, c);
  assert.deepEqual(readPhoneCode(APP, code), { ...c, office: false });
  assert.equal(code.length, 91);
  assert.equal(readPhoneCode("another server", code), null);
  for (const i of [0, 30, 50, 68, 88]) assert.equal(readPhoneCode(APP, code.slice(0, i) + (code[i] === "A" ? "B" : "A") + code.slice(i + 1)), null, `changed at ${i}`);
  for (const bad of [null, 7, "", code + "A", code.slice(1), { code }]) assert.equal(readPhoneCode(APP, bad), null);
});
await it("a PIN is four digits, and not an easy four", () => {
  for (const p of ["0000", "7777", "1234", "4321", "0123", "6789", "7890", "9876", "3210", "2109", "2013", "1409", "0914"]) assert.equal(pinIsWeak(p, DIGITS.digits), true, p);
  for (const p of ["4826", "1357", "1123", "2014", "9140", "1212", "1243"]) assert.equal(pinIsWeak(p, DIGITS.digits), false, p);
  for (const p of ["123", "12345", "12a4", "", null, 1234, "١٢٣٤", "123\n"]) assert.equal(isPin(p), false, String(p));
});
await it("what the database holds is not the PIN, and is another thing for another boy or another server", () => {
  const m = pinMac(APP, HIM, "4826");
  assert.match(m, /^[0-9a-f]{64}$/);
  assert.equal(pinMac(APP, HIM.toUpperCase(), "4826"), m);
  assert.equal(new Set([m, pinMac(APP, BOY, "4826"), pinMac("another server", HIM, "4826"), pinMac(APP, HIM, "4827")]).size, 4);
});
await it("his phone: a code that is not one of ours never reaches the database, and its refusals are named", async () => {
  asked = []; says = {};
  const good = phoneCode(APP, { pair: PAIR, player: BOY, by: MUM, until: until() });
  await refused(routes().look({ code: good.replace(/^./, (c) => (c === "A" ? "B" : "A")) }, req), "code_ended");
  await refused(routes().start({ code: "x", deviceId: "his", stay: { jwk } }, req), "code_ended");
  assert.equal(asked.length, 0);
  says = { phone_code_look: { reason: null, first_name: "Sipho" } };
  assert.deepEqual(await routes().look({ code: good }, req), { name: "Sipho" });
  says = { phone_code_look: { reason: "code_used", first_name: null } };
  await refused(routes().look({ code: good }, req), "code_used");
  says = { phone_account_start: { ok: false, reason: "has_a_sign_in" } };
  await refused(routes().start({ code: good, deviceId: "his", stay: { jwk } }, req), "has_a_sign_in");
  asked = [];
  await refused(routes().start({ code: good, deviceId: "his" }, req), "phones_off");
  await refused(routes().start({ code: good, stay: { jwk } }, req), "missing_device");
  assert.equal(asked.length, 0);
});
await it("a phone that two boys share: one that opens his page already is not set up again, and keys that open nothing are let go", async () => {
  const code = phoneCode(APP, { pair: PAIR, player: BOY, by: MUM, until: until() }), ok = { ok: true, reason: null, user_id: HIM, session_id: SESSION, epoch: 0, key_id: KEY };
  const ask = { code, deviceId: "theirs", stay: { jwk }, holds: [id("8"), "nonsense", 7] };
  asked = []; says = { phone_keys_here: { key_id: id("8"), standing: "his" }, phone_code_look: { reason: null, first_name: "Sipho" }, phone_account_start: ok };
  await refused(routes().look(ask, req), "phone_here");
  await refused(routes().start(ask, req), "phone_here");
  assert.equal(asked.some(([q]) => q.includes("phone_account_start")), false);
  assert.deepEqual(asked.find(([q]) => q.includes("phone_keys_here"))?.[1], [BOY, [id("8")]]);
  says.phone_keys_here = { key_id: id("8"), standing: "was_his" };
  assert.deepEqual(await routes().look(ask, req), { name: "Sipho" });
  assert.deepEqual(/** @type {any} */ (await routes().start(ask, req)).gone, [id("8")]);
});
await it("his phone: its key is kept with the account, and it is signed in", async () => {
  asked = []; says = { phone_account_start: { ok: true, reason: null, user_id: HIM, session_id: SESSION, epoch: 0, key_id: KEY } };
  const r = /** @type {any} */ (await routes().start({ code: phoneCode(APP, { pair: PAIR, player: BOY, by: MUM, until: until() }), deviceId: "his", stay: { jwk } }, req));
  assert.deepEqual([r.stay, verifyToken(r.token, APP).sub], [{ key: KEY }, HIM]);
  assert.deepEqual(asked[0][1].slice(0, 7), [PAIR, BOY, MUM, until(), "his", JSON.stringify(jwk), "Android phone, Chrome"]);
});
await it("he changes his own PIN: the old one and the new one go as their HMACs, an easy one is refused first, and a wrong old one is kept", async () => {
  asked = []; says = { my_pin_digits: DIGITS, pupil_pin_change: { ok: true, reason: null } };
  assert.deepEqual(await hers(routes().mine, { pin: "4826", newPin: "6042" }), { status: 200, body: { ok: true } });
  assert.deepEqual(asked.find(([q]) => q.includes("pupil_pin_change"))?.[1], [pinMac(APP, HIM, "4826"), pinMac(APP, HIM, "6042")]);
  for (const [body, code] of /** @type {[any, string][]} */ ([[{ pin: "4826", newPin: "1234" }, "pin_weak"], [{ pin: "4826", newPin: "1409" }, "pin_weak"], [{ pin: "4826" }, "pin_required"], [{ newPin: "6042" }, "pin_required"]])) {
    asked = [];
    assert.deepEqual(await hers(routes().mine, body), { status: 422, body: { error: code } });
    assert.equal(asked.some(([q]) => q.includes("pupil_pin_change")), false, "an easy PIN cost him a go");
  }
  says.pupil_pin_change = { ok: false, reason: "pin_wrong", tries: 3 };
  assert.deepEqual(await hers(routes().mine, { pin: "4827", newPin: "6042" }), { status: 200, body: { ok: false, reason: "pin_wrong", tries: 3 } });
  says = {};
  assert.deepEqual((await hers(routes().mine, { pin: "4826", newPin: "6042" })).status, 409);
});
await it("the office's code for one of eighteen is its own kind, and opens what she may open then", async () => {
  says = { "from phone_office_ask(": { ok: false, reason: "not_here" } }; asked = [];
  assert.deepEqual(await hers(routes().officeCode, { here: "true" }), { status: 422, body: { error: "not_here" } });
  assert.deepEqual(asked.find(([q]) => q.includes("phone_office_ask"))[1], [BOY, false]);
  says = { "from phone_office_ask(": { ok: true, reason: null }, "app_user_id() as id": { id: MUM } };
  const { body } = await hers(routes().officeCode, { here: true }), c = readPhoneCode(APP, body.code);
  assert.deepEqual([c?.office, c?.player, c?.by, c?.until, body.seconds], [true, BOY, MUM, until(), CODE_SEC]);
  asked = []; says = { phone_office_start: { ok: true, reason: null, key_id: KEY } };
  assert.deepEqual(await routes().start({ code: body.code, deviceId: "his", stay: { jwk } }, req), { stay: { key: KEY }, gone: [] });
  assert.equal(asked.some(([q]) => /phone_account_start|phone_add_start/.test(q)), false, "a parent's door opened with the office's code");
});
await it("a parent who chooses his PIN after his birthday is told whose it is, and a stranger is told nothing", async () => {
  says = { phone_birth_digits: null, phone_signin_state: { refusal: "player_is_an_adult" } };
  assert.deepEqual(await hers(routes().pin, { pin: "4826" }), { status: 409, body: { error: "player_is_an_adult" } });
  says = { phone_birth_digits: null, phone_signin_state: { refusal: "has_a_sign_in" } };
  assert.deepEqual(await hers(routes().pin, { pin: "4826" }), { status: 403, body: { error: "not_permitted" } });
});
await it("a Google account he adds: his PIN as its HMAC, a sign-in made this minute, and Google's refusal is not his session's", async () => {
  /** @type {any[]} */ const how = [];
  const verifier = /** @type {any} */ ({ verify: async (/** @type {any} */ t, /** @type {any} */ o) => { how.push([t, o]); if (t !== "good") throw Object.assign(new Error("stale"), { code: "stale_sign_in", status: 401 }); return { provider: "google.com", uid: "g-1", email: "one@example.test", name: "One" }; } });
  const at = () => phonePinRoutes({ pool, secret: APP, verifier, now: () => clock, production: false });
  says = { my_pin_digits: DIGITS, pupil_google_ask: { ok: true, reason: null, tries: null, is_open: false } }; asked = [];
  assert.deepEqual(await hers(at().googleAdd, { pin: "4826", idToken: "good" }), { status: 200, body: { ok: true, open: false, address: "one@example.test" } });
  assert.deepEqual(asked.find(([q]) => q.includes("pupil_google_ask"))[1], [pinMac(APP, HIM, "4826"), "google.com", "g-1", "one@example.test"]);
  assert.ok(how[0][1].freshSec > 0);
  asked = [];
  assert.deepEqual(await hers(at().googleAdd, { pin: "4826", idToken: "old" }), { status: 422, body: { error: "google_again" } });
  assert.deepEqual(await hers(at().googleAdd, { pin: "48", idToken: "good" }), { status: 422, body: { error: "pin_required" } });
  assert.deepEqual(await hers(routes().googleAdd, { pin: "4826", idToken: "good" }), { status: 409, body: { error: "google_off" } });
  assert.equal(asked.some(([q]) => q.includes("pupil_google_ask")), false);
  says = { my_pin_digits: DIGITS, pupil_google_ask: { ok: false, reason: "pin_wrong", tries: 2 } };
  assert.deepEqual(await hers(at().googleAdd, { pin: "4827", idToken: "good" }), { status: 200, body: { ok: false, reason: "pin_wrong", tries: 2 } });
  says = { pupil_google_say: { ok: false, reason: "identity_in_use" } };
  assert.deepEqual(await hers(at().googleYes), { status: 200, body: { ok: false, reason: "identity_in_use" } }, "what it settled stays settled");
  says = { pupil_google_say: { ok: false, reason: "not_permitted" } };
  assert.deepEqual(await hers(at().googleNo), { status: 403, body: { error: "not_permitted" } });
});
await it("another phone of his is given its key and no sign-in, and his PIN stays unless she chose one", async () => {
  const code = phoneCode(APP, { pair: PAIR, player: BOY, by: MUM, until: until() });
  asked = []; says = { phone_account_start: { ok: false, reason: "has_a_sign_in" }, phone_add_start: { ok: true, reason: null, key_id: KEY }, phone_code_look: { reason: "has_a_sign_in" }, phone_add_look: { reason: null, first_name: "Sipho" } };
  assert.deepEqual(await routes().look({ code }, req), { name: "Sipho" });
  assert.deepEqual(await routes().start({ code, deviceId: "his", stay: { jwk } }, req), { stay: { key: KEY }, gone: [] });
  says = { phone_account_start: { ok: false, reason: "has_a_sign_in" }, phone_add_start: { ok: false, reason: "two_phones" } };
  await refused(routes().start({ code, deviceId: "his", stay: { jwk } }, req), "two_phones");
  says = { phone_signin_state: { claim_id: CLAIM, opened: true, refusal: "has_a_sign_in" }, phone_birth_digits: DIGITS, pupil_phone_yes: { ok: true }, phone_add_state: { refusal: null }, "app_user_id() as id": { id: MUM } };
  assert.equal((await hers(routes().code)).status, 200);
  asked = [];
  assert.deepEqual((await hers(routes().yes, { words: "river lemon" })).body, { ok: true, open: true, held: null });
  assert.deepEqual(asked.find(([s]) => s.includes("pupil_phone_yes"))[1], [BOY, "river lemon", null]);
  await hers(routes().yes, { words: "river lemon", pin: "4826" });
  assert.equal(asked.filter(([s]) => s.includes("pupil_phone_yes"))[1][1][2], pinMac(APP, HIM, "4826"));
  assert.equal((await hers(routes().yes, { words: "river lemon", pin: "1409" })).body.error, "pin_weak");
  assert.equal(JSON.stringify(asked).includes("4826") || asked.some(([s]) => s.includes("pupil_pin_yes")), false);
  says = { ...says, phone_add_state: { refusal: "two_phones" } };
  assert.deepEqual(await hers(routes().code), { status: 409, body: { error: "two_phones" } });
});
await it("until she has said yes that phone is told its two words, and nobody else is", async () => {
  const s = stayRoutes({ pool, secret: APP, now: () => clock, production: false });
  says = { stay_challenge_start: { ok: true }, stay_key_public: { jwk }, stay_renew: { ok: false, reason: "phone_waits" }, phone_waits_words: { words: "river lemon" } };
  const { challenge } = /** @type {any} */ (await s.challenge({ key: KEY }, req));
  asked = [];
  await refused(s.renew({ key: KEY, challenge, session: null, sig: "AAAA" }, req), "stay_proof");
  assert.equal(asked.some(([q]) => q.includes("phone_waits_words")), false);
  const sig = await sign(stayWords(KEY, challenge, null));
  await assert.rejects(s.renew({ key: KEY, challenge, session: null, sig }, req), (/** @type {any} */ e) => e.code === "phone_waits" && e.words === "river lemon" && e.status === 401);
  says = { ...says, stay_renew: { ok: false, reason: "phone_asked" } }; asked = [];
  await assert.rejects(s.renew({ key: KEY, challenge, session: null, sig }, req), (/** @type {any} */ e) => e.code === "phone_asked" && !("words" in e));
  assert.equal(asked.some(([q]) => q.includes("phone_asked_now")), true);
});
await it("from the poster: who he says he is goes as typed, a refusal is named, and no answer comes sooner than another", async () => {
  const at = () => phonePinRoutes({ pool, secret: APP, now: () => clock, production: false, claimMs: 60 });
  const body = { token: "a-poster", name: "Sipho Test", born: "2013-09-14", deviceId: "his", stay: { jwk } };
  asked = []; says = { phone_poster_start: { ok: false, reason: "poster_day" } };
  const t = performance.now();
  await refused(at().poster(body, req), "poster_day");
  assert.ok(performance.now() - t >= 55);
  says = { phone_poster_start: { ok: true, reason: null, user_id: HIM, session_id: SESSION, epoch: 0, key_id: KEY } };
  const r = /** @type {any} */ (await at().poster(body, req));
  assert.equal(verifyToken(r.token, APP).sub, HIM);
  assert.equal(r.stay?.key, KEY);
  assert.deepEqual(asked.find(([s]) => /phone_poster_start/.test(s))?.[1].slice(0, 5), ["a-poster", "Sipho Test", null, "2013-09-14", "his"]);
  asked = [];
  for (const born of ["14/09/2013", "", null, "2013-02-31"]) await at().poster({ ...body, born }, req);
  assert.deepEqual(asked.filter(([s]) => /phone_poster_start/.test(s)).map(([, p]) => p[3]), [null, null, null, null], "no day at all, which the database refuses");
});
await it("one code is tried so often and no more, and one address too", async () => {
  says = { phone_code_look: { reason: "code_used" } };
  const s = routes(), code = phoneCode(APP, { pair: PAIR, player: BOY, by: MUM, until: until() });
  for (let i = 0; i < PHONE_CODE_RATE.burst; i++) await refused(s.look({ code }, req), "code_used");
  await assert.rejects(s.look({ code }, req), (/** @type {any} */ e) => e.status === 429);
  const from = /** @type {any} */ ({ headers: {}, socket: { remoteAddress: "41.0.0.7" } }), t = phonePinRoutes({ pool, secret: APP, now: () => clock, production: false });
  for (let i = 0; i < PHONE_RATE.burst; i++) await refused(t.look({ code: "x" }, from), "code_ended");
  await assert.rejects(t.look({ code: "x" }, from), (/** @type {any} */ e) => e.status === 429);
});
await it("her code: ten minutes, this boy, and her; or why not", async () => {
  says = { "app_user_id() as id": { id: MUM }, phone_signin_state: { refusal: null } };
  const { body } = await hers(routes().code), c = readPhoneCode(APP, body.code);
  assert.deepEqual([c?.player, c?.by, c?.until, body.until], [BOY, MUM, until(), new Date(until() * 1000).toISOString()]);
  assert.notEqual(readPhoneCode(APP, (await hers(routes().code)).body.code)?.pair, c?.pair);
  says = { phone_signin_state: { refusal: "has_a_sign_in" } };
  assert.deepEqual(await hers(routes().code), { status: 409, body: { error: "has_a_sign_in" } });
  says = {};
  assert.deepEqual(await hers(routes().code), { status: 403, body: { error: "not_permitted" } });
});
await it("the PIN she chose reaches Postgres as its HMAC and nowhere as itself, right or refused", async () => {
  asked = []; says = { phone_signin_state: { claim_id: CLAIM }, phone_birth_digits: DIGITS, pupil_pin_yes: { ok: true, is_open: false, held: null }, pupil_pin_set: { ok: true } };
  assert.deepEqual(await hers(routes().yes, { words: "river lemon", pin: "4826" }), { status: 200, body: { ok: true, open: false, held: null } });
  assert.deepEqual(asked.find(([s]) => s.includes("pupil_pin_yes"))[1], [CLAIM, "river lemon", pinMac(APP, HIM, "4826")]);
  assert.deepEqual(await hers(routes().pin, { pin: "4826" }), { status: 200, body: { ok: true } });
  assert.equal(JSON.stringify(asked).includes("4826"), false);
  asked = [];
  for (const [pin, code] of [["1409", "pin_weak"], ["1234", "pin_weak"], ["12", "pin_required"], [undefined, "pin_required"]])
    for (const route of [routes().yes, routes().pin]) assert.deepEqual(await hers(route, { words: "river lemon", pin }), { status: 422, body: { error: code } });
  assert.equal(asked.some(([s]) => /pupil_pin_(yes|set)/.test(s)), false);
  assert.equal(/1409|1234/.test(JSON.stringify(asked.map(([, p]) => p))), false);
});
await it("her yes to one from the poster names it, and the PIN is refused or kept as any other", async () => {
  const to = { claim: CLAIM, words: "river tiger" };
  says = { phone_request_digits: DIGITS, pupil_pin_yes: { ok: true, reason: null, is_open: false, tries: null, held: null } }; asked = [];
  assert.equal((await hers(routes().yes, { ...to, pin: "1409" })).body.error, "pin_weak");
  assert.equal(asked.some(([s]) => /pupil_pin_yes/.test(s)), false);
  const r = await hers(routes().yes, { ...to, pin: "4826" });
  assert.equal(r.body.ok, true);
  assert.deepEqual(asked.find(([s]) => /pupil_pin_yes/.test(s))?.[1], [CLAIM, "river tiger", pinMac(APP, HIM, "4826")]);
  assert.equal(/"4826"/.test(JSON.stringify(asked)), false);
});
await it("the wrong words are an answer with the goes left, so that the go is kept", async () => {
  says = { phone_signin_state: { claim_id: CLAIM }, phone_birth_digits: DIGITS, pupil_pin_yes: { ok: false, reason: "words_wrong", tries: 2 } };
  assert.deepEqual(await hers(routes().yes, { words: "no no", pin: "4826" }), { status: 200, body: { ok: false, reason: "words_wrong", tries: 2 } });
});
await it("the renew: no PIN is looked at before the phone has proved itself", async () => {
  const s = stayRoutes({ pool, secret: APP, now: () => clock, production: false });
  says = { stay_challenge_start: { ok: true }, stay_key_public: { jwk }, phone_key_account: { id: HIM }, phone_renew: { ok: false, reason: "pin_wrong", tries: 4 } };
  const { challenge } = /** @type {any} */ (await s.challenge({ key: KEY }, req));
  asked = [];
  await refused(s.renew({ key: KEY, challenge, session: null, sig: "AAAA", pin: "4826" }, req), "stay_proof");
  assert.equal(asked.some(([q]) => /phone_/.test(q)), false);
  const sig = await sign(stayWords(KEY, challenge, null));
  await assert.rejects(s.renew({ key: KEY, challenge, session: null, sig, pin: "4826" }, req), (/** @type {any} */ e) => e.code === "pin_wrong" && e.tries === 4 && e.status === 401);
  assert.equal(asked.find(([q]) => q.includes("phone_renew"))[1][4], pinMac(APP, HIM, "4826"));
  assert.equal(JSON.stringify(asked).includes("4826"), false);
  asked = [];
  for (const pin of ["48 6", 4826, "48266"]) await refused(s.renew({ key: KEY, challenge, session: null, sig, pin }, req), "stay_proof");
  says = { ...says, phone_key_account: { id: null } };
  await refused(s.renew({ key: KEY, challenge, session: null, sig, pin: "4826" }, req), "stay_proof");
  assert.equal(asked.some(([q]) => q.includes("phone_renew")), false, "another kind of phone has no PIN to try");
});
await it("the PIN he chooses: refused here when it is easy, never compared as a go, and his alone to send", async () => {
  const s = stayRoutes({ pool, secret: APP, now: () => clock, production: false });
  const base = { stay_challenge_start: { ok: true }, stay_key_public: { jwk }, phone_key_account: { id: HIM }, stay_renew: { ok: false, reason: "pin_needed" }, phone_renew: { ok: false, reason: "pin_wrong", tries: 4 }, "phone_choose(": { ok: false, reason: "pin_second" } };
  says = { phone_choose_digits: DIGITS, ...base };
  const { challenge } = /** @type {any} */ (await s.challenge({ key: KEY }, req));
  const body = { key: KEY, challenge, session: null, sig: await sign(stayWords(KEY, challenge, null)), choose: true };
  asked = [];
  for (const pin of ["1409", "1234", "2013"]) await refused(s.renew({ ...body, pin }, req), "pin_weak");
  assert.equal(asked.some(([q]) => /phone_choose\(|phone_renew|stay_renew/.test(q)), false);
  await refused(s.renew({ ...body, pin: "4826" }, req), "pin_second");
  assert.equal(asked.find(([q]) => q.includes("phone_choose("))[1][4], pinMac(APP, HIM, "4826"));
  await refused(s.renew({ ...body, pin: undefined }, req), "pin_needed");
  // After his ten minutes it is neither a choice nor a go: the phone is told what it is asked now.
  says = { phone_choose_digits: null, ...base }; asked = [];
  await refused(s.renew({ ...body, pin: "4826" }, req), "pin_needed");
  assert.equal(asked.some(([q]) => /phone_choose\(|phone_renew/.test(q)), false);
  assert.equal(JSON.stringify(asked).includes("4826"), false);
});
await it("the office: the tick is a plain yes and nothing like one, and what it is told holds no PIN", async () => {
  says = { "from phone_office(": { phones: 1, locked: true, choosing_until: null, second_waits: false, own_child: false, first: false, opened: true }, pupil_pin_reset_open: { ok: false, reason: "not_here" } };
  assert.deepEqual((await hers(routes().office)).body, { phone: { phones: 1, locked: true, choosingUntil: null, secondWaits: false, ownChild: false, first: false, opened: true, asked: [] }, adult: null });
  for (const here of [undefined, "true", 1, false]) {
    asked = [];
    assert.deepEqual(await hers(routes().letHimChoose, { here }), { status: 422, body: { error: "not_here" } });
    assert.deepEqual(asked.find(([q]) => q.includes("pupil_pin_reset_open"))[1], [BOY, false]);
  }
  says = { pupil_pin_reset_open: { ok: true, until: "2027-01-20T12:10:00Z", second: true } };
  assert.deepEqual((await hers(routes().letHimChoose, { here: true })).body, { ok: true, until: "2027-01-20T12:10:00Z", second: true });
  says = { "from phone_office(": null };
  assert.deepEqual((await hers(routes().office)).body, { phone: null, adult: null });
});
await it("a session that went on a phone of this kind is its key's to answer, and on any other is signed out", async () => {
  const gone = Object.assign(new Error("revoked"), { code: "28000" }), who = { userId: HIM, deviceId: "his", sessionId: SESSION, epoch: 0 };
  for (const [yes, code] of [[true, "token_expired"], [false, "session_revoked"]]) {
    asked = []; says = { phone_asks_again: { yes }, app_session_begin: gone };
    await assert.rejects(withPrincipal(client, /** @type {any} */ (who), () => 1), (e) => e instanceof AuthError && e.code === code);
    assert.deepEqual(asked.slice(-2).map(([s]) => s.slice(0, 8)), ["ROLLBACK", "select p"]);
  }
});
console.log(`phone-pin: ${n} passed`);
