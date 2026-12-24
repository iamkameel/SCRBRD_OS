/**
 * The second sign-in step's routes (second-step-api.mjs) and the passkey checks
 * under them (webauthn.mjs), with real EC and RSA signatures over
 * authenticatorData built by hand. Every good answer passes, and each thing that
 * can be wrong with one is refused on its own.
 *
 * What the database decides (a challenge used once, by its own session, in time;
 * the counter) stands here on a small double of db/212's rows, to hold what the
 * API hands it and that a no is COMMITTED. tools/smoke-second-step-keys.mjs asks
 * the same of the database itself.
 */
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { secondStepRoutes, stepAddress, ownerKeySecret, stepHash, newCode, newDigits, readCode, STEP_REFUSALS,
         STEP_ADDRESS_RATE, STEP_SESSION_RATE, OWNER_SECRET_RATE } from "./second-step-api.mjs";
import { checkPass, checkSetUp, CheckError, CAPS } from "./webauthn.mjs";
import { magicHash, signToken } from "./auth.mjs";
import { testPasskey, changed, PRESENT, VERIFIED, KEY_ATTACHED } from "../../../tools/test-passkey.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const RP = "app.example.invalid", ORIGIN = "https://app.example.invalid";
const TO = { rpId: RP, origins: [ORIGIN] };
const SECRET = "second-step-test-only";
const CHALLENGE = Buffer.alloc(32, 7).toString("base64url");
/** Why it was refused, or "passed". @param {() => unknown} f */
const why = (f) => { try { f(); return "passed"; } catch (e) { if (e instanceof CheckError) return e.why; throw e; } };

group("A new key, and a signature by it: ES256 and RS256");
for (const kind of /** @type {const} */ (["ec", "rsa"])) {
  const phone = testPasskey({ rpId: RP, origin: ORIGIN, kind });
  const held = { credentialId: phone.credentialId, publicKey: phone.publicKey };
  const made = checkSetUp(phone.create(CHALLENGE), TO);
  ok(`${kind}: set up`, made.challenge === CHALLENGE && made.counter === 0 && made.credentialId === phone.credentialId && made.publicKey.equals(phone.publicKey));
  const got = checkPass(phone.get(CHALLENGE), TO, held);
  ok(`${kind}: passed, with the challenge and the counter that were signed`, got.challenge === CHALLENGE && got.counter === 1);
  const good = phone.get(CHALLENGE);
  /** @type {[string, any, string][]} */
  const bad = [
    ["another origin", phone.get(CHALLENGE, { origin: "https://app.example.invalid.evil.invalid" }), "wrong_origin"],
    ["the same host over http", phone.get(CHALLENGE, { origin: "http://app.example.invalid" }), "wrong_origin"],
    ["asked in another site's frame", phone.get(CHALLENGE, { extra: { crossOrigin: true } }), "wrong_origin"],
    ["another relying party's hash", phone.get(CHALLENGE, { rpId: "example.invalid" }), "wrong_address"],
    ["the other type", phone.get(CHALLENGE, { type: "webauthn.create" }), "wrong_type"],
    ["nobody verified", phone.get(CHALLENGE, { flags: PRESENT }), "not_verified"],
    ["nobody present", phone.get(CHALLENGE, { flags: VERIFIED }), "not_present"],
    ["backed up, and not able to be", phone.get(CHALLENGE, { flags: PRESENT | VERIFIED | 0x10 }), "bad_authenticatorData"],
    ["a changed byte in the signature", { ...good, signature: changed(good.signature) }, "wrong_signature"],
    ["a changed counter byte", { ...good, authenticatorData: changed(good.authenticatorData) }, "wrong_signature"],
    ["another challenge put in what was signed", { ...good, clientData: phone.get(Buffer.alloc(32, 8).toString("base64url")).clientData }, "wrong_signature"],
    ["another person's phone, under her id", { ...testPasskey({ rpId: RP, origin: ORIGIN, kind }).get(CHALLENGE), credentialId: phone.credentialId }, "wrong_signature"],
    ["a credential that is not hers", testPasskey({ rpId: RP, origin: ORIGIN, kind }).get(CHALLENGE), "wrong_credential"],
    ["a challenge of another length", phone.get("short"), "bad_challenge"],
    ["a short authenticatorData", { ...good, authenticatorData: "AAAA" }, "bad_authenticatorData"],
    ["what is not JSON", { ...good, clientData: "AAAA" }, "bad_clientData"],
    ["JSON that is no object", { ...good, clientData: Buffer.from("null").toString("base64url") }, "bad_clientData"],
    ["padded base64", { ...good, signature: `${good.signature}==` }, "bad_signature"],
    ["a field left out", { ...good, signature: undefined }, "bad_signature"],
    ["nothing at all", undefined, "bad_credentialId"],
  ];
  for (const [n, sent, want] of bad) { const w = why(() => checkPass(sent, TO, held)); ok(`${kind}: ${n} is refused`, w === want, w); }
  for (const f of /** @type {const} */ (["credentialId", "clientData", "authenticatorData", "signature"])) {
    const w = why(() => checkPass({ ...good, [f]: "A".repeat(CAPS[f] + 1) }, TO, held));
    ok(`${kind}: ${f} over its size is refused unread`, w === `bad_${f}`, w);
  }
}

group("A new key: what is refused at set-up");
{
  const phone = testPasskey({ rpId: RP, origin: ORIGIN });
  const good = phone.create(CHALLENGE);
  const spki = (/** @type {any} */ k) => k.publicKey.export({ format: "der", type: "spki" }).toString("base64url");
  const p384 = spki(generateKeyPairSync("ec", { namedCurve: "P-384" })), ed = spki(generateKeyPairSync("ed25519"));
  const weak = spki(generateKeyPairSync("rsa", { modulusLength: 1024 })), odd = spki(generateKeyPairSync("rsa", { modulusLength: 2048, publicExponent: 3 }));
  const pss = spki(generateKeyPairSync("rsa-pss", { modulusLength: 2048 })), rsa = spki(generateKeyPairSync("rsa", { modulusLength: 2048 }));
  /** @type {[string, any, string][]} */
  const bad = [
    ["another origin", phone.create(CHALLENGE, { origin: "https://evil.invalid" }), "wrong_origin"],
    ["another relying party's hash", phone.create(CHALLENGE, { rpId: "evil.invalid" }), "wrong_address"],
    ["the other type", phone.create(CHALLENGE, { type: "webauthn.get" }), "wrong_type"],
    ["nobody verified", phone.create(CHALLENGE, { flags: PRESENT | KEY_ATTACHED }), "not_verified"],
    ["no key attached", phone.create(CHALLENGE, { flags: PRESENT | VERIFIED }), "bad_authenticatorData"],
    ["another id inside", phone.create(CHALLENGE, { attachedId: Buffer.alloc(32, 1) }), "wrong_credential"],
    ["an id longer than what is there", { ...good, authenticatorData: Buffer.concat([Buffer.from(good.authenticatorData, "base64url").subarray(0, 53), Buffer.from([3, 255])]).toString("base64url") }, "bad_authenticatorData"],
    ["an RSA key that says it is ES256", { ...good, publicKey: rsa }, "wrong_algorithm"],
    ["an EC key that says it is RS256", { ...good, algorithm: -257 }, "wrong_algorithm"],
    ["an algorithm we do not take", { ...good, algorithm: -8, publicKey: ed }, "wrong_algorithm"],
    ["Ed25519 that says it is ES256", { ...good, publicKey: ed }, "wrong_algorithm"],
    ["P-384", { ...good, publicKey: p384 }, "wrong_algorithm"],
    ["RSA of 1024 bits", { ...good, publicKey: weak, algorithm: -257 }, "wrong_algorithm"],
    ["RSA with a small exponent", { ...good, publicKey: odd, algorithm: -257 }, "wrong_algorithm"],
    ["RSA-PSS", { ...good, publicKey: pss, algorithm: -257 }, "wrong_algorithm"],
    ["no algorithm said", { ...good, algorithm: undefined }, "wrong_algorithm"],
    ["a key with bytes after it", { ...good, publicKey: Buffer.concat([phone.publicKey, Buffer.from([0])]).toString("base64url") }, "bad_publicKey"],
    ["a point that is not on the curve", { ...good, publicKey: changed(good.publicKey) }, "bad_publicKey"],
    ["what is no key", { ...good, publicKey: "AAAA" }, "bad_publicKey"],
  ];
  for (const [n, sent, want] of bad) { const w = why(() => checkSetUp(sent, TO)); ok(`${n} is refused`, w === want, w); }
  ok("a public key over its size is refused unread", why(() => checkSetUp({ ...good, publicKey: "A".repeat(CAPS.publicKey + 1) }, TO)) === "bad_publicKey");
  // The key we hold is asked what it is each time, and not trusted for having been kept.
  const k = generateKeyPairSync("ec", { namedCurve: "P-384" });
  const other = testPasskey({ rpId: RP, origin: ORIGIN, keys: k });
  ok("a signature by a kept key of another algorithm is refused", why(() => checkPass(other.get(CHALLENGE), TO, { credentialId: other.credentialId, publicKey: other.publicKey })) === "wrong_algorithm");
}

group("The settings");
{
  const at = (/** @type {string | undefined} */ rp, /** @type {string | undefined} */ origins) => stepAddress({ SECOND_STEP_RP_ID: rp, SECOND_STEP_ORIGINS: origins });
  ok("production's own", at("app.scrbrd.co.za", "https://app.scrbrd.co.za").said === "configured");
  ok("two origins under one name", at("example.invalid", "https://a.example.invalid, https://example.invalid").address?.origins.length === 2);
  ok("localhost, over http", at("localhost", "http://localhost:5173").said === "configured");
  ok("neither: not configured", at(undefined, " ").said === "not_configured");
  for (const [rp, o] of [["app.example.invalid", ""], ["", ORIGIN], [RP, "http://app.example.invalid"], [RP, `${ORIGIN}/`], [RP, "https://evil.invalid"], [RP, "https://evilapp.example.invalid"],
    [RP, `${ORIGIN},`], ["https://app.example.invalid", ORIGIN], ["127.0.0.1", "https://127.0.0.1"], ["App.example.invalid", ORIGIN], [RP, "*"], ["invalid", "https://app.invalid"]])
    ok(`malformed: "${rp}" with "${o}"`, at(rp, o).said === "malformed" && at(rp, o).address === null);

  const hash = (/** @type {string} */ s) => createHash("sha256").update(s).digest("hex");
  ok("the owner's secret: its hash alone", ownerKeySecret({ OWNER_KEY_SECRET_HASH: hash("walk-not-a-key") }).said === "configured");
  ok("...not the secret itself", ownerKeySecret({ OWNER_KEY_SECRET_HASH: "walk-not-a-key" }).said === "malformed" && ownerKeySecret({}).said === "not_configured");
  const same = ownerKeySecret({ OWNER_KEY_SECRET_HASH: hash("walk-not-a-key"), OWNER_RECOVERY_SECRET: "walk-not-a-key" });
  ok("...and never the recovery secret's", same.said === "same_as_recovery" && same.hash === null);
  ok("...nor that one with a space in it", ownerKeySecret({ OWNER_KEY_SECRET_HASH: hash("walk-not-a-key"), OWNER_RECOVERY_SECRET: "walk-not- a-key" }).hash === null);
}

group("What the server makes");
{
  const codes = Array.from({ length: 200 }, newCode);
  ok("a printed code is three fours, without I, L, O or U", codes.every((c) => /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){2}$/.test(c)) && new Set(codes).size === 200, codes[0]);
  ok("...typed any way it is read", readCode("k7qm 2xrd9htb") === "K7QM2XRD9HTB" && readCode("oOiIlL-0000-0000") === "00111100000000");
  ok("six digits, always six", Array.from({ length: 500 }, newDigits).every((d) => /^[0-9]{6}$/.test(d)));
  const all = [stepHash("code", "K7QM", SECRET), stepHash("digits", "K7QM", SECRET), stepHash("challenge", "K7QM", SECRET), magicHash("K7QM", SECRET)];
  ok("each kind has its own hash, and none is a sign-in code's", new Set(all).size === 4 && all.every((h) => /^[0-9a-f]{64}$/.test(h)));
}

// ── The routes, on a double of the rows db/212 keeps ──
const ME = randomUUID();
/** @param {{ env?: Record<string, string>, now?: () => number, hops?: number }} [o] */
function world({ env = { SECOND_STEP_RP_ID: RP, SECOND_STEP_ORIGINS: ORIGIN }, now, hops = 0 } = {}) {
  /** @type {{ challenges: Record<string, any>, key: any, asked: { call: string, params: any[] }[], ended: string[], next: any }} */
  const db = { challenges: {}, key: null, asked: [], ended: [], next: null };
  const query = async (/** @type {string} */ text, /** @type {any[]} */ params = []) => {
    if (/COMMIT|ROLLBACK/.test(text)) { db.ended.push(/COMMIT/.test(text) ? "commit" : "rollback"); return { rows: [] }; }
    const call = /from (second_step_\w+)\(/.exec(text)?.[1];
    if (!call) return { rows: [] };
    db.asked.push({ call, params });
    /** @param {any} r */
    const row = (r) => ({ rows: [r] });
    if (db.next) { const r = db.next; db.next = null; return row(r); }
    const take = (/** @type {string} */ purpose) => {
      const c = db.challenges[`${params[0]} ${purpose}`];
      if (!c || c.used || c.until <= Date.now() || c.hash !== params[1]) return false;
      return (c.used = true);
    };
    switch (call) {
      case "second_step_challenge_start":
        db.challenges[`${params[0]} ${params[1]}`] = { hash: params[2], until: Date.now() + 300_000, used: false };
        return row({ ok: true, reason: null, expires_at: new Date() });
      case "second_step_key_mine": return { rows: db.key ? [db.key] : [] };
      case "second_step_key_record":
        if (!take("set_up")) return row({ ok: false, reason: "challenge" });
        db.key = { credential_id: params[2], public_key: params[3], sign_counter: params[4], waiting: true };
        return row({ ok: true, reason: null, digits_until: new Date(), signed_out: false });
      case "second_step_pass":
        if (!take("pass")) return row({ ok: false, reason: "challenge" });
        if (params[3] <= db.key.sign_counter) return row({ ok: false, reason: "counter" });
        db.key.sign_counter = params[3];
        return row({ ok: true, reason: null, passed_until: new Date() });
      default: return row({ ok: true, reason: null });
    }
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const made = secondStepRoutes({ pool, secret: SECRET, env, now, trustProxyHops: hops, production: false });
  /** @param {keyof typeof made.routes} route @param {any} body @param {{ session?: string, person?: string, from?: string, headers?: any }} [who] */
  const ask = async (route, body, { session = SESSION, person = ME, from, headers } = {}) => {
    const token = signToken({ userId: person, deviceId: "test-phone", sessionId: session, epoch: 0 }, SECRET);
    /** @type {{ status: number, body: any }} */
    const out = { status: 200, body: null };
    /** @type {any} */
    const res = { status(/** @type {number} */ s) { out.status = s; return res; }, json(/** @type {any} */ b) { out.body = b; return res; } };
    await made.routes[route](/** @type {any} */ ({ params: {}, body, headers: headers ?? { authorization: `Bearer ${token}`, host: "evil.invalid", ...(from ? { "x-forwarded-for": from } : {}) }, socket: { remoteAddress: "127.0.0.1" } }), res);
    return out;
  };
  return { db, ask, made };
}
const SESSION = randomUUID(), OTHER = randomUUID();
/** The server's log, kept off the screen and looked at. @type {string[]} */
const logged = [];
const wasError = console.error;
console.error = (...a) => { logged.push(a.join(" ")); };

group("Set up and passed, over the routes");
{
  const { db, ask } = world();
  const phone = testPasskey({ rpId: RP, origin: ORIGIN });
  const challenge = async (/** @type {string} */ what, who = {}) => (await ask("challenge", { for: what }, who)).body.challenge;
  const c0 = await ask("challenge", { for: "set_up", sessionId: OTHER, session: OTHER }, {});
  ok("a challenge of 32 bytes, with the address to use it at", /^[A-Za-z0-9_-]{43}$/.test(c0.body.challenge) && c0.body.rpId === RP, JSON.stringify(c0.body));
  ok("...kept as its keyed hash", db.asked[0].params[2] === stepHash("challenge", c0.body.challenge, SECRET));
  ok("...for the session in the token, whatever the body says", db.asked[0].params[0] === SESSION);
  const up = await ask("setUp", { ...phone.create(c0.body.challenge), deviceName: "Walk\u0000 phone" });
  const kept = db.asked.find((a) => a.call === "second_step_key_record")?.params ?? [];
  ok("the key is kept and six digits shown", up.status === 200 && /^[0-9]{6}$/.test(up.body.digits), JSON.stringify(up.body));
  ok("...the digits hashed, and the device's name in plain letters", kept[6] === stepHash("digits", up.body.digits, SECRET) && kept[5] === "Walk  phone");

  const c1 = await challenge("pass"), signed = phone.get(c1);
  ok("a pass", (await ask("pass", signed)).body?.passedUntil !== undefined);
  const again = await ask("pass", signed);
  ok("a used challenge is refused", again.status === 409 && again.body.error === "challenge_ended", JSON.stringify(again.body));
  const theirs = await challenge("pass", { session: OTHER });
  ok("another session's challenge is refused", (await ask("pass", phone.get(theirs))).body.error === "challenge_ended");
  const old = await challenge("pass");
  db.challenges[`${SESSION} pass`].until = 0;
  ok("an expired challenge is refused", (await ask("pass", phone.get(old))).body.error === "challenge_ended");
  ok("a challenge given to set up is refused for a pass", (await ask("pass", phone.get(await challenge("set_up")))).body.error === "challenge_ended");
  const back = await ask("pass", phone.get(await challenge("pass"), { counter: 1 }));
  ok("a counter that went back is refused", back.status === 422 && back.body.error === "pass_refused", JSON.stringify(back.body));
  ok("...and that challenge is used", db.challenges[`${SESSION} pass`].used === true);
  const asked = db.asked.length;
  const wrong = await ask("pass", { ...signed, signature: changed(signed.signature) });
  ok("a changed signature is refused in the same word, and nothing is passed", wrong.status === 422 && wrong.body.error === "pass_refused" && !db.asked.slice(asked).some((a) => a.call === "second_step_pass"));
  ok("every no was committed, none rolled back", db.ended.every((e) => e === "commit") && db.ended.length > 8, db.ended.join());
  ok("the log has the reason, and nothing that was shown or sent", logged.some((l) => l === "second-step pass_refused: wrong_signature") && logged.some((l) => l === "second-step pass_refused: counter")
     && !logged.some((l) => l.includes(up.body.digits) || l.includes(phone.credentialId) || l.includes(ME) || l.includes(c1)), logged.join(" | "));
}

group("A no is committed, whoever says it");
{
  const { db, ask } = world();
  /** @type {[Parameters<typeof ask>[0], any][]} */
  const sends = [["code", { code: "K7QM-2XRD-9HTB" }], ["lost", { code: "K7QM-2XRD-9HTB" }], ["codes", {}], ["digits", {}], ["lock", {}], ["turnOn", { schoolId: null }],
    ["lostFor", { personId: OTHER }], ["refuse", { keyId: OTHER, role: "medical", schoolId: null }], ["confirm", { keyId: OTHER, role: "medical", schoolId: null, digits: "000 000" }]];
  for (const [route, body] of sends) {
    db.ended.length = 0; db.next = { ok: false, reason: "wrong_code" };
    const r = await ask(route, body);
    ok(`${route}: refused, and committed`, r.body.error === "wrong_code" && db.ended.join() === "commit", `${JSON.stringify(r.body)} ${db.ended}`);
  }
  ok("a printed code goes in hashed", db.asked[0].params[1] === stepHash("code", "K7QM2XRD9HTB", SECRET));
  db.next = { ok: false, reason: "wrong_digits", tries_left: 3 };
  ok("the tries left are said", (await ask("confirm", { keyId: OTHER, role: "medical", schoolId: null, digits: "000000" })).body.triesLeft === 3);
  const say = async (/** @type {string} */ reason) => { db.next = { ok: false, reason }; const r = await ask("confirm", { keyId: OTHER, role: "medical", schoolId: OTHER, digits: "000000" }); return `${r.status} ${JSON.stringify(r.body)}`; };
  const first = await say("not_yours_to_confirm");
  for (const r of ["no_such_key", "no_such_appointment", "the_owner_confirms_the_first", "nobody_confirms_this_role"]) ok(`${r} is told as any other stranger's`, await say(r) === first);
  ok("a reason nobody has written a sentence for is only `refused`", (await say("something_new")).includes(`"refused"`));
  ok("every refusal is a status and a sentence", Object.values(STEP_REFUSALS).every(([s, d]) => s >= 400 && s < 600 && d.endsWith(".")));
}

group("What is not even asked");
{
  const { db, ask } = world();
  /** @type {[Parameters<typeof ask>[0], any][]} */
  const sends = [["challenge", { for: "anything" }], ["turnOn", {}], ["turnOn", { schoolId: "all" }], ["confirm", { keyId: OTHER, role: "medical", digits: "000000" }],
    ["confirm", { keyId: OTHER, role: "medical", schoolId: null, digits: "00000" }], ["refuse", { keyId: "x", role: "medical", schoolId: null }], ["lostFor", {}], ["code", {}], ["code", { code: "A".repeat(65) }], ["lost", { code: 7 }]];
  for (const [route, body] of sends) { const r = await ask(route, body); ok(`${route} ${JSON.stringify(body).slice(0, 60)}`, r.status === 400 && r.body.error === "bad_request", JSON.stringify(r.body)); }
  const none = await ask("key", {}, { headers: {} }), pad = await ask("key", {}, { headers: { authorization: "ScrbrdPad v1" } });
  const forged = await ask("key", {}, { headers: { authorization: "Bearer a.b.c" } });
  ok("nobody, a pad's credential and a forged token: 401", [none, pad, forged].every((r) => r.status === 401), JSON.stringify([none, pad, forged]));
  ok("...and none of it reached the database", db.asked.length === 0);
}

group("With no address set");
for (const env of [{}, { SECOND_STEP_RP_ID: RP, SECOND_STEP_ORIGINS: "http://evil.invalid" }]) {
  const { db, ask, made } = world({ env: /** @type {any} */ (env) });
  const said = [];
  for (const [route, body] of /** @type {[any, any][]} */ ([["challenge", { for: "pass" }], ["setUp", {}], ["pass", {}]])) said.push(await ask(route, body));
  ok(`${made.configured()}: set-up and pass all say so`, said.every((r) => r.status === 501 && r.body.error === "second_step_not_configured") && db.asked.length === 0, JSON.stringify(said));
  ok("...and a printed code and Lock now still answer", (await ask("code", { code: "K7QM-2XRD-9HTB" })).status === 200 && (await ask("lock", {})).status === 200);
}

group("The owner's secret");
{
  const env = { OWNER_KEY_SECRET_HASH: createHash("sha256").update("walk-not-a-key").digest("hex") };
  let t = 0;
  const { db, ask } = world({ env, now: () => t });
  ok("the right one, however it is spaced: its hash goes to the database", (await ask("ownerConfirm", { secret: " walk-not -a-key\n" })).status === 200 && db.asked[0].params[1] === env.OWNER_KEY_SECRET_HASH);
  const wrong = [];
  for (let i = 0; i < OWNER_SECRET_RATE.burst; i++) wrong.push(await ask("ownerConfirm", { secret: "walk-wrong" }));
  ok("wrong ones are refused before the database", wrong.every((r) => r.status === 403 && r.body.error === "not_permitted") && db.asked.length === 1);
  ok("...then limited, a new session or not", (await ask("ownerConfirm", { secret: "walk-wrong" }, { session: OTHER })).status === 429);
  ok("...and the right one is still looked at", (await ask("ownerConfirm", { secret: "walk-not-a-key" })).status === 200);
  db.next = { ok: false, reason: "not_owner" };
  const stranger = await ask("ownerConfirm", { secret: "walk-not-a-key" }, { person: OTHER });
  ok("somebody who is not the owner is told what a wrong secret is", stranger.status === 403 && JSON.stringify(stranger.body) === JSON.stringify(wrong[0].body));
  for (const [n, e] of /** @type {[string, any][]} */ ([["unset", {}], ["the recovery secret's", { ...env, OWNER_RECOVERY_SECRET: "walk-not-a-key" }]])) {
    const w = world({ env: e });
    const r = await w.ask("ownerConfirm", { secret: "walk-not-a-key" });
    ok(`${n}: the route does not open`, r.status === 501 && r.body.error === "owner_key_not_configured" && w.db.asked.length === 0);
  }
  ok("the log never has a secret", !logged.some((l) => l.includes("walk-")));
}

group("Limits");
{
  let t = 0;
  const one = world({ now: () => t });
  const got = [];
  for (let i = 0; i <= STEP_SESSION_RATE.burst; i++) got.push((await one.ask("lock", {})).status);
  ok("a session has its burst, then is asked to wait", got.slice(0, -1).every((s) => s === 200) && got.at(-1) === 429, got.join());
  ok("...on every route", (await one.ask("key", {})).status === 429 && (await one.ask("code", { code: "x" })).status === 429);
  ok("...and another session is not held by it", (await one.ask("lock", {}, { session: OTHER })).status === 200);
  t += 60_000;
  ok("...nor is it, a minute on", (await one.ask("lock", {})).status === 200);
  const many = world({ now: () => t, hops: 1 });
  let served = 0;
  for (let i = 0; i <= STEP_ADDRESS_RATE.burst; i++) served += (await many.ask("lock", {}, { session: randomUUID(), from: "203.0.113.5" })).status === 200 ? 1 : 0;
  ok("an address has its own, whatever the sessions", served === STEP_ADDRESS_RATE.burst, served);
  ok("...before a token is read", (await many.ask("lock", {}, { headers: { "x-forwarded-for": "203.0.113.5" } })).status === 429);
  ok("...and another address is served", (await many.ask("lock", {}, { session: randomUUID(), from: "198.51.100.7" })).status === 200);
}

console.error = wasError;
console.log(`\n${"─".repeat(52)}\nSECOND STEP API SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
