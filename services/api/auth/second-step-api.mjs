/**
 * /api/second-step/*: a person's key for the second sign-in step, over the
 * functions of db/212. One route for each function the application may call:
 *
 *   POST challenge { for: "set_up" | "pass" }   32 random bytes to sign, five minutes, one use
 *   GET  key                                    is a key set up, does it wait, its credential id, until
 *                                               when its six digits are good; and each role of hers the
 *                                               step asks, confirmed or not, and whose call confirms it
 *   POST set-up { credentialId, clientData, authenticatorData, publicKey, algorithm, deviceName }
 *                                               keeps a new key, and answers its six digits once
 *   POST pass { credentialId, clientData, authenticatorData, signature }
 *   POST digits                                 six new digits for the key just passed with
 *   POST lock                                   this session has not passed
 *   GET  waiting                                the keys the caller may confirm
 *   POST confirm { keyId, role, schoolId, digits } · POST refuse { keyId, role, schoolId }
 *   POST owner-confirm { secret }               the owner's own key, when nobody else can confirm it
 *   POST codes                                  eight printed codes, once, in place of the old
 *   POST code { code }                          pass with a printed code
 *   POST lost { code } · POST lost-for { personId }
 *   POST turn-on { schoolId, look? }            null is the platform, and has to be said; `look`
 *                                               answers the same and turns nothing on
 *
 * WHO DECIDES. The database, under the caller's own verified session. The
 * session's id is read from her signed token and from nowhere else; a pad's
 * credential never reaches these routes (servePad()), and db/212 refuses one
 * again. What is checked here is what db/212 says it cannot check: the passkey's
 * answers (webauthn.mjs) and the owner's secret.
 *
 * A NO IS COMMITTED. db/212 counts a wrong try in the caller's transaction, so a
 * refusal is a value handed back from it, never a throw: a throw rolls it back.
 *
 * MADE HERE, SHOWN ONCE. Challenges, digits and codes come from crypto's
 * randomness, go to the database as a keyed hash (stepHash()), and leave in the
 * one answer, kept nowhere (no-store). None is logged, and no answer here is
 * kept as a retry's receipt (OWN_DEDUP in server.mjs): a receipt is stored.
 *
 * A PRINTED CODE is twelve characters in three fours, `K7QM-2XRD-9HTB`, from the
 * 32 of 0-9 and A-Z without I, L, O and U: 60 bits. Typed in either case, with
 * or without the hyphens or spaces; O is read as 0, and I and L as 1. Five wrong
 * lock them for an hour (db/212).
 *
 * THE ADDRESS is a setting, SECOND_STEP_RP_ID and SECOND_STEP_ORIGINS, never the
 * request's Host. Unset or malformed, `challenge`, `set-up` and `pass` answer
 * second_step_not_configured; the rest check no passkey and answer as ever, so a
 * printed code and "Lock now" still work.
 *
 * REFUSALS. A status, a short code and a sentence. Whether a key or an
 * appointment exists is never said to somebody who could not confirm it, and a
 * passkey's answer is refused in one word whatever was wrong with it; the
 * server's log has the reason, and nobody's name.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { runAsPrincipal } from "./auth-db.mjs";
import { AuthError, magicHash, principalFromClaims, verifyToken } from "./auth.mjs";
import { CheckError, checkPass, checkSetUp, ES256, RS256 } from "./webauthn.mjs";
import { RateLimit, limitAddress, rateLimited } from "../public/public-api.mjs";
import { safeErr } from "../log-safe.mjs";
/** @import { ApiRequest, Db, Handler, RouteDeps } from "../api-types.mjs" */
/** @import { Address } from "./webauthn.mjs" */

/** A school's staff behind one address, all set up in one afternoon. */
export const STEP_ADDRESS_RATE = Object.freeze({ perMinute: 240, burst: 80 });
/** One session: a pass is two requests, a set-up two; an owner confirming a whole staff room, a few for each. Guessing is the database's to stop. */
export const STEP_SESSION_RATE = Object.freeze({ perMinute: 60, burst: 60 });
/** Wrong owner's secrets, per address and per person, as the owner's recovery (RECOVER_RATE). The right one is always looked at. */
export const OWNER_SECRET_RATE = Object.freeze({ perMinute: 5, burst: 10 });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
const sha256 = (/** @type {string} */ s) => createHash("sha256").update(s).digest("hex");

// ── The settings ──
/**
 * The address keys are made for. Every origin is https (http on localhost alone),
 * written as a browser writes it, and is the relying party or under it.
 * @param {NodeJS.ProcessEnv} env
 * @returns {{ address: Address | null, said: "configured" | "not_configured" | "malformed" }}
 */
export function stepAddress(env) {
  const rpId = (env.SECOND_STEP_RP_ID ?? "").trim(), listed = (env.SECOND_STEP_ORIGINS ?? "").trim();
  if (!rpId && !listed) return { address: null, said: "not_configured" };
  const origins = listed.split(",").map((o) => o.trim());
  const name = rpId === "localhost" || (rpId.length <= 253 && /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(rpId));
  const good = name && origins.every((o) => {
    try {
      const u = new URL(o);
      return u.origin === o && (u.protocol === "https:" || (u.protocol === "http:" && u.hostname === "localhost"))
        && (u.hostname === rpId || u.hostname.endsWith(`.${rpId}`));
    } catch { return false; }
  });
  return good ? { address: { rpId, origins }, said: "configured" } : { address: null, said: "malformed" };
}

/** What was typed from paper: the gaps between its groups are nothing. */
const typed = (/** @type {string} */ s) => s.replace(/\s/g, "");

/**
 * The hash of the owner's key secret, or null, and why. It may not be the
 * recovery secret's: that one issues his sign-in code, and one secret must not
 * both let him in and confirm his key.
 * @param {NodeJS.ProcessEnv} env
 * @returns {{ hash: string | null, said: "configured" | "not_configured" | "malformed" | "same_as_recovery" }}
 */
export function ownerKeySecret(env) {
  const hash = (env.OWNER_KEY_SECRET_HASH ?? "").trim().toLowerCase(), recovery = env.OWNER_RECOVERY_SECRET;
  if (!hash) return { hash: null, said: "not_configured" };
  if (!HASH.test(hash)) return { hash: null, said: "malformed" };
  if (recovery && [sha256(recovery), sha256(typed(recovery))].includes(hash)) return { hash: null, said: "same_as_recovery" };
  return { hash, said: "configured" };
}

// ── What the server makes ──
/**
 * magicHash(), labelled with what it is a hash of: a sign-in code's is of the
 * bare code, so no one of these can be another, or that.
 * @param {"challenge" | "digits" | "code"} what @param {string} raw @param {string} secret
 */
export const stepHash = (what, raw, secret) => magicHash(`second-step ${what}: ${raw}`, secret);

const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const newChallenge = () => randomBytes(32).toString("base64url");
export const newDigits = () => String(randomInt(1_000_000)).padStart(6, "0");
/** 32 letters, so five bits of each byte are an even draw. */
export const newCode = () => [...randomBytes(12)].map((b) => LETTERS[b & 31]).join("").replace(/(.{4})(?=.)/g, "$1-");
/** A code as typed, in the one form that is hashed. @param {string} raw */
export const readCode = (raw) => raw.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");

// ── The refusals ──
/** @type {Record<string, [number, string]>} */
export const STEP_REFUSALS = {
  bad_request:            [400, "That could not be read. Try again."],
  second_step_not_configured: [501, "Setting up a phone is not switched on here yet."],
  owner_key_not_configured:   [501, "The owner's key secret is not set on this server."],
  not_signed_in:          [401, "Sign in again first."],
  session_revoked:        [401, "You were signed out. Sign in again."],
  not_permitted:          [403, "You cannot do this."],
  not_asked:              [403, "Your roles do not need this step."],
  pass_first:             [403, "Use your phone first, then try again."],
  // One word for whatever was wrong with a passkey's answer.
  key_refused:            [422, "That phone could not be set up. Start again, and use a fingerprint, face or PIN when it asks."],
  pass_refused:           [422, "That did not match your phone. Try again."],
  challenge_ended:        [409, "That took too long. Try again."],
  not_set_up:             [409, "No phone is set up on this account."],
  not_confirmed:          [409, "Your phone has not been confirmed yet."],
  // Codes and digits.
  wrong_code:             [422, "That code is not right, or has been used."],
  codes_locked:           [423, "Five wrong codes. Codes are locked for an hour."],
  wrong_digits:           [422, "Those are not the numbers on the other screen."],
  number_ended:           [409, "That number has ended. Ask for a new one."],
  // Confirming. The first answers for a key or an appointment that is not there, too.
  not_yours_to_confirm:   [403, "You cannot confirm this."],
  yourself:               [403, "Somebody else has to confirm your phone."],
  you_appointed:          [403, "You gave this person the role, so somebody else confirms the phone."],
  you_issued_a_code:      [403, "You issued this person's sign-in code in the last 30 days, so somebody else confirms the phone."],
  you_confirmed_the_sign_in: [403, "You confirmed this person's Google sign-in in the last 30 days, so somebody else confirms the phone."],
  the_principal_confirms: [403, "The school's principal confirms this one."],
  two_officers_first:     [409, "The school needs two safeguarding officers first."],
  one_still_has_a_key:    [409, "One of the school's officers still has a confirmed phone, and confirms the other."],
  already_confirmed:      [409, "This has already been confirmed."],
  not_yours_to_end:       [403, "You cannot do this for that person."],
  // The owner.
  another_owner_confirms: [409, "Another owner can confirm this phone, on a call."],
  secret_used:            [409, "That secret has been used. Put a new one in its place."],
  set_up_first:           [409, "Set the phone up first, then type the secret without signing out."],
  no_such_school:         [404, "There is no such school."],
  platform_first:         [409, "Turn it on for the platform first."],
  no_confirmed_principal: [409, "The school's principal has no confirmed phone yet."],
  two_confirmed_officers: [409, "The school needs two safeguarding officers with confirmed phones."],
  already_on:             [409, "It is already on."],
  refused:                [409, "The database refused this."],
};

/** db/212's reasons that would say more than the caller may know, or nothing she can use. @type {Record<string, string>} */
const SAID_AS = {
  no_such_key: "not_yours_to_confirm", no_such_appointment: "not_yours_to_confirm",
  the_owner_confirms_the_first: "not_yours_to_confirm", nobody_confirms_this_role: "not_yours_to_confirm",
  key_known: "key_refused", not_this_key: "pass_refused", counter: "pass_refused",
  challenge: "challenge_ended", not_owner: "not_permitted",
};

/** @typedef {{ ok: boolean, reason?: string | null } & Record<string, unknown>} Answer */

/**
 * @param {RouteDeps & { env?: NodeJS.ProcessEnv, trustProxyHops?: number, now?: () => number, production?: boolean }} deps
 */
export function secondStepRoutes({ pool, secret, env = process.env, trustProxyHops = 0, now = Date.now, production = process.env.NODE_ENV === "production" }) {
  const { address, said } = stepAddress(env);
  const owner = ownerKeySecret(env);
  const byAddress = new RateLimit(now, STEP_ADDRESS_RATE), bySession = new RateLimit(now, STEP_SESSION_RATE);
  const wrongByAddress = new RateLimit(now, OWNER_SECRET_RATE), wrongByPerson = new RateLimit(now, OWNER_SECRET_RATE);
  const addressOf = (/** @type {ApiRequest} */ req) => limitAddress(/** @type {any} */ (req), trustProxyHops, production);

  /** @param {string} reason @param {import("../api-types.mjs").ApiResponse} res @param {Record<string, unknown>} [more] */
  const refuse = (reason, res, more = {}) => {
    const code = SAID_AS[reason] ?? reason;
    const known = code in STEP_REFUSALS ? code : "refused";
    const [status, detail] = STEP_REFUSALS[known];
    return res.status(status).json({ error: known, detail, ...more });
  };

  /**
   * One signed-in request: limited by address, then by session, then run under
   * the caller. `fn` hands back what the database said, yes or no, and it is
   * committed either way before anything is answered.
   * @param {(ask: { client: Db, session: string, person: string, body: any, req: ApiRequest }) => Promise<Answer>} fn
   * @returns {Handler}
   */
  const signedIn = (fn) => async (req, res) => {
    try {
      const at = addressOf(req);
      if (at !== null && byAddress.take(at)) throw rateLimited();
      const bearer = req.headers?.authorization ?? "";
      if (!bearer.startsWith("Bearer ")) throw new AuthError("missing_token");
      const { sessionId } = principalFromClaims(verifyToken(bearer.slice(7), secret));
      if (bySession.take(String(sessionId))) throw rateLimited();
      const { ok, reason, ...rest } = await runAsPrincipal(pool, secret, bearer, (client, principal) =>
        fn({ client, session: String(principal.sessionId), person: String(principal.userId), body: req.body ?? {}, req }));
      return ok ? res.json(rest) : refuse(reason || "refused", res, rest);
    } catch (/** @type {any} */ e) {
      if (e.code === "42501") return refuse("not_permitted", res);
      if (e.code in STEP_REFUSALS) return refuse(e.code, res);
      if (e.status && typeof e.code === "string") return res.status(e.status).json({ error: e.code, ...(typeof e.detail === "string" ? { detail: e.detail } : {}) });
      console.error("second-step route →", safeErr(e));
      return res.status(500).json({ error: "internal_error" });
    }
  };
  /** The same, for a route that checks a passkey: nothing without an address to check it against. */
  const withAddress = (/** @type {(ask: Parameters<Parameters<typeof signedIn>[0]>[0], address: Address) => Promise<Answer>} */ fn) =>
    signedIn(async (ask) => (address ? fn(ask, address) : { ok: false, reason: "second_step_not_configured" }));

  const no = (/** @type {string} */ reason) => ({ ok: false, reason });
  /** One function's one row. @param {Db} c @param {string} call @param {unknown[]} params */
  const one = async (c, call, params) => (await c.query(`select * from ${call}`, params)).rows[0] ?? no("refused");
  /** A passkey's answer refused: why, for the log; one word for the person. @param {"key_refused" | "pass_refused"} as @param {string} why */
  const refused = (as, why) => { console.error(`second-step ${as}: ${why}`); return no(as); };
  /** @template T @param {() => T} check @param {"key_refused" | "pass_refused"} as @returns {{ got: T } | { no: Answer }} */
  const checked = (check, as) => {
    try { return { got: check() }; }
    catch (e) { if (e instanceof CheckError) return { no: refused(as, e.why) }; throw e; }
  };
  const isId = (/** @type {unknown} */ v) => typeof v === "string" && UUID.test(v);
  /** A school, or null said aloud: never a field that was left out. */
  const isPlace = (/** @type {unknown} */ v) => v === null || isId(v);
  const isRole = (/** @type {unknown} */ v) => typeof v === "string" && /^[a-z_]{1,40}$/.test(v);
  /** A printed code, hashed as typed; null for what is no string of any likely length. @param {unknown} v */
  const codeHash = (v) => (typeof v === "string" && v.length <= 64 ? stepHash("code", readCode(v), secret) : null);

  return {
    /** For /api/health: is the address set? */
    configured: () => said,
    /** For the start-up log: may the owner's key secret be used, and if not, why. */
    ownerSecret: () => owner.said,

    routes: {
      challenge: withAddress(async ({ client, session, body }, { rpId }) => {
        if (body.for !== "set_up" && body.for !== "pass") return no("bad_request");
        const challenge = newChallenge();
        const r = await one(client, "second_step_challenge_start($1, $2, $3)", [session, body.for, stepHash("challenge", challenge, secret)]);
        return r.ok ? { ok: true, challenge, expiresAt: r.expires_at, rpId, algorithms: [ES256, RS256] } : r;
      }),

      key: signedIn(async ({ client }) => {
        const { rows: [k] } = await client.query("select credential_id, waiting, digits_until from second_step_key_mine()");
        const { rows } = await client.query("select * from second_step_mine_roles()");
        return { ok: true, setUp: Boolean(k), waiting: k?.waiting ?? false, credentialId: k?.credential_id ?? null, digitsUntil: k?.digits_until ?? null,
          roles: rows.map((r) => ({ role: r.role, schoolId: r.school_id, school: r.school, confirmer: r.confirmer, confirmed: r.confirmed })) };
      }),

      setUp: withAddress(async ({ client, session, body }, to) => {
        const c = checked(() => checkSetUp(body, to), "key_refused");
        if ("no" in c) return c.no;
        const digits = newDigits();
        const r = await one(client, "second_step_key_record($1, $2, $3, $4, $5, $6, $7)",
          [session, stepHash("challenge", c.got.challenge, secret), c.got.credentialId, c.got.publicKey, c.got.counter,
           typeof body.deviceName === "string" ? body.deviceName.slice(0, 80).replace(/\p{C}/gu, " ") : null, stepHash("digits", digits, secret)]);
        if (r.reason === "key_known") return refused("key_refused", r.reason);
        return r.ok ? { ok: true, digits, digitsUntil: r.digits_until } : no(r.reason);
      }),

      pass: withAddress(async ({ client, session, body }, to) => {
        const { rows: [k] } = await client.query("select credential_id, public_key from second_step_key_mine()");
        if (!k?.credential_id) return no("not_set_up");
        const c = checked(() => checkPass(body, to, { credentialId: k.credential_id, publicKey: k.public_key }), "pass_refused");
        if ("no" in c) return c.no;
        const r = await one(client, "second_step_pass($1, $2, $3, $4)",
          [session, stepHash("challenge", c.got.challenge, secret), c.got.credentialId, c.got.counter]);
        if (r.reason === "counter" || r.reason === "not_this_key") return refused("pass_refused", r.reason);
        return r.ok ? { ok: true, passedUntil: r.passed_until } : no(r.reason);
      }),

      digits: signedIn(async ({ client, session }) => {
        const digits = newDigits();
        const r = await one(client, "second_step_digits_renew($1, $2)", [session, stepHash("digits", digits, secret)]);
        return r.ok ? { ok: true, digits, digitsUntil: r.digits_until } : no(r.reason);
      }),

      lock: signedIn(async ({ client, session }) => {
        const r = await one(client, "second_step_lock($1)", [session]);
        return r.ok ? { ok: true, locked: true } : r;
      }),

      waiting: signedIn(async ({ client }) => ({ ok: true, rows: (await client.query("select * from second_step_waiting()")).rows.map((w) => ({
        keyId: w.key_id, personId: w.person_id, name: w.name, role: w.role, schoolId: w.school_id, school: w.school,
        appointedBy: w.appointed_by, appointedAt: w.appointed_at, keyMadeAt: w.key_made_at, deviceName: w.device_name,
        numberLive: w.number_live, firstOfficer: w.first_officer, refusal: w.refusal })) })),

      confirm: signedIn(async ({ client, session, body }) => {
        const digits = typeof body.digits === "string" && body.digits.length <= 20 ? typed(body.digits) : "";
        if (!isId(body.keyId) || !isRole(body.role) || !isPlace(body.schoolId) || !/^[0-9]{6}$/.test(digits)) return no("bad_request");
        const r = await one(client, "second_step_confirm($1, $2, $3, $4, $5)",
          [session, body.keyId, body.role, body.schoolId, stepHash("digits", digits, secret)]);
        return r.ok ? { ok: true, confirmed: true } : { ...no(r.reason), ...(typeof r.tries_left === "number" ? { triesLeft: r.tries_left } : {}) };
      }),

      refuse: signedIn(async ({ client, session, body }) => {
        if (!isId(body.keyId) || !isRole(body.role) || !isPlace(body.schoolId)) return no("bad_request");
        const r = await one(client, "second_step_refuse($1, $2, $3, $4)", [session, body.keyId, body.role, body.schoolId]);
        return r.ok ? { ok: true, refused: true } : r;
      }),

      ownerConfirm: signedIn(async ({ client, session, person, body, req }) => {
        if (!owner.hash) return no("owner_key_not_configured");
        const given = typeof body.secret === "string" && body.secret.length <= 400 ? sha256(typed(body.secret)) : "";
        if (!given || !timingSafeEqual(Buffer.from(given), Buffer.from(owner.hash))) {
          const at = addressOf(req);
          if ((at !== null && wrongByAddress.take(at)) || wrongByPerson.take(person)) throw rateLimited();
          // The only record of a wrong try: that there was one.
          console.error("second-step owner-confirm: wrong secret");
          return no("not_permitted");
        }
        const r = await one(client, "second_step_owner_confirm($1, $2)", [session, owner.hash]);
        return r.ok ? { ok: true, confirmed: true } : r;
      }),

      codes: signedIn(async ({ client, session }) => {
        const codes = Array.from({ length: 8 }, newCode);
        const r = await one(client, "second_step_codes_print($1, $2)", [session, codes.map((c) => stepHash("code", readCode(c), secret))]);
        return r.ok ? { ok: true, codes } : r;
      }),

      code: signedIn(async ({ client, session, body }) => {
        const hash = codeHash(body.code);
        if (!hash) return no("bad_request");
        const r = await one(client, "second_step_code_use($1, $2)", [session, hash]);
        return r.ok ? { ok: true, passedUntil: r.passed_until } : no(r.reason);
      }),

      lost: signedIn(async ({ client, session, body }) => {
        const hash = codeHash(body.code);
        if (!hash) return no("bad_request");
        const r = await one(client, "second_step_lost($1, $2)", [session, hash]);
        return r.ok ? { ok: true, ended: true, signedOut: true } : r;
      }),

      lostFor: signedIn(async ({ client, session, body }) => {
        if (!isId(body.personId)) return no("bad_request");
        const r = await one(client, "second_step_lost_for($1, $2)", [session, body.personId]);
        return r.ok ? { ok: true, ended: true } : r;
      }),

      turnOn: signedIn(async ({ client, session, body }) => {
        if (!isPlace(body.schoolId)) return no("bad_request");
        if (body.look !== undefined && typeof body.look !== "boolean") return no("bad_request");
        // A look asks the same question of the same function and undoes it: nothing is on, and nothing is logged.
        if (body.look) await client.query("savepoint step_look");
        const r = await one(client, "second_step_turn_on($1, $2)", [session, body.schoolId]);
        if (body.look) await client.query("rollback to savepoint step_look");
        // Yes or no, the owner is told who there has no confirmed phone yet.
        return { ...(r.ok ? { ok: true, ...(body.look ? { ready: true } : { on: true }) } : no(r.reason)), ...(r.not_confirmed ? { notConfirmed: r.not_confirmed } : {}) };
      }),
    },
  };
}
