/**
 * SCRBRD — signing in with Google, and the ways a person signs in (SCRBRD-140 phase 1).
 *
 * POST /api/auth/firebase { idToken, deviceId } is the exchange (§2.2): the
 * route verifies Google's signed statement (firebase-verify.mjs), asks
 * auth_identity_sign_in() (db/81) who that is here, and ends in signToken()
 * — the same thirty-minute, device-bound token { sub, did } a login code
 * ends in, unchanged. It is an unauthenticated route, like /api/schools, and
 * like it runs one narrow function.
 * Rate-limited per address (before anything is verified) and per Google
 * account (after), with the public pages' token bucket.
 *
 *   200 { token, outcome }   outcome: signed_in | new_account | linked
 *   409 claim_required       the address matches an account the office
 *                            enrolled: the office confirms, or issues a code
 *                            (then POST /api/auth/sign-ins with a fresh token)
 *   401 identity_revoked · 403 account_inactive · 401 missing_device
 *   401 <the verifier's refusal> · 503 keys_unavailable · 429 rate_limited
 *
 * The rest are signed in, and every decision is the database's:
 *   POST /api/auth/sign-ins { idToken }          add a way to sign in (fresh auth_time)
 *   POST /api/auth/sign-ins/:id/revoke           end one of your own
 *   GET  /api/auth/users/:id/sign-ins            the office: one account's
 *   POST /api/auth/office/sign-ins/:id/revoke    the office ends one
 *   POST /api/auth/claims/:id/confirm            the office confirms a claim
 *   POST /api/auth/claims/:id/decline            the office declines one
 *   POST /api/auth/sign-out-everywhere           every session you hold ends (GA-I03)
 *   POST /api/auth/users/:id/disable · /enable { reason }   the office or the owner (GA-I03,
 *                                                account lifecycle slice 2, db/90)
 *   GET  /api/auth/users/:id/preview             what disabling would cut (db/90)
 *   GET  /api/auth/users/:id/name                the name on record, before a correction (db/203)
 *   POST /api/auth/users/:id/name { name, reason? }   the office corrects an adult's name (db/203)
 * and two reads on the governed read path: my_sign_ins, sign_in_claims.
 *
 * ENDING A SESSION (GA-I03, db/85). Removing a way to sign in — yours, or the
 * office removing one of an account's — signing out everywhere, and the
 * office disabling an account each bump the account's session epoch, and
 * every token minted before it is refused on its next request. Removing one
 * of your own answers with a fresh token for this device, so the person who
 * removed it stays signed in here and nowhere else.
 *
 * A REFUSAL ON THESE IS { error, detail }: a code and the sentence a screen
 * shows (SIGN_IN_REFUSALS). None says more about an account than the caller
 * may already know.
 */
import { readFileSync } from "node:fs";
import { AuthError } from "./auth.mjs";
import { runAsPrincipal, mintToken, redeemMagicLink } from "./auth-db.mjs";
import { signInToken } from "./stay.mjs";
import { firebaseVerifier, keysFromJwks, FIREBASE_PROJECT, FRESH_SEC } from "./firebase-verify.mjs";
import { retirePush } from "../notify/push-sign-out.mjs";
import { RateLimit, limitAddress, rateLimited } from "../public/public-api.mjs";
import { safeErr } from "../log-safe.mjs";
import { cleanPersonName } from "@scrbrd/policy/person-name";
/** @import { Pool, Handler, ApiRequest, ApiResponse, ExactHandler } from "../api-types.mjs" */
/** @import { FirebaseVerifier } from "./firebase-verify.mjs" */

/** The project the walk signs for. Never the real one. */
export const TEST_PROJECT = "scrbrd-os-test";

/**
 * Per address, before a token is even parsed; per Google account, after.
 *
 * THE ADDRESS LIMIT IS A SCHOOL'S, NOT A PERSON'S. A school's staff room,
 * labs and Wi-Fi reach us through one NAT address, so the bucket is sized
 * for the whole school (as SCRBRD-133 A4 sized the public pages' for a
 * ground). The arithmetic, for ~80 staff plus the pupils of 13 and over who
 * use Google rather than a code (say 100; most pupils are on codes, which
 * never touch this route):
 *   steady state — every signed-in client re-exchanges once per thirty-minute
 *     token: 180 / 30 min = 6 a minute, 5% of 120;
 *   Monday 07:30 — the staff briefing, everybody opening the app in the same
 *     minute: a burst of 40 is served at once and the rest at 2 a second, so
 *     all 80 staff are in within twenty seconds (each 429 carries no penalty
 *     beyond a retry); at the old 20/min with a burst of 10, seventy would
 *     have waited up to three and a half minutes;
 *   a period change, 30 pupils in a lab — inside the burst.
 * An address that cannot be trusted (limitAddress()) has no bucket; the
 * per-Google-account one always stands.
 * What it still stops: one address hammering the exchange. A forged token
 * costs one RSA verification (tens of microseconds) and never reaches the
 * database; a real one is limited again per Google account below, so no
 * single account re-mints more than six tokens a minute from anywhere.
 */
export const EXCHANGE_RATE = Object.freeze({ perMinute: 120, burst: 40 });
export const UID_RATE = Object.freeze({ perMinute: 6, burst: 6 });

/**
 * Redeeming a login code (POST /api/auth/redeem), per address and per email.
 * Codes cannot be guessed, so this limits flooding, not guessing.
 *
 * The address bucket is a classroom's, for the same reason as the exchange's:
 * a class of pupils on codes redeems through one school address, at once. A
 * burst of 30 lets a whole class in together; after it, one every two
 * seconds. The email bucket is a person's, and holds wrong codes only: ten a
 * minute with a burst of five leaves room for typing it wrong, and a right
 * code is never refused by it (redeemRoute()).
 */
export const REDEEM_RATE = Object.freeze({ perMinute: 30, burst: 30 });
export const REDEEM_EMAIL_RATE = Object.freeze({ perMinute: 10, burst: 5 });

/**
 * The redeem route's two limits, each throwing the shared 429 (rateLimited())
 * when its bucket is empty: byAddress() before the code is looked at,
 * wrongCode() after one that was not right. State is this process's memory, created once at start and
 * kept across requests; a restart empties it. An address that cannot be
 * trusted (limitAddress(): no proxy hops in production, or a private or proxy
 * range) skips the address bucket; the email bucket always stands.
 * @param {{ trustProxyHops?: number, now?: () => number, production?: boolean }} [deps]
 */
export function redeemLimit({ trustProxyHops = 0, now = Date.now, production = process.env.NODE_ENV === "production" } = {}) {
  const byAddress = new RateLimit(now, REDEEM_RATE);
  const byEmail = new RateLimit(now, REDEEM_EMAIL_RATE);
  return {
    /** @param {any} req */
    byAddress(req) {
      const address = limitAddress(req, trustProxyHops, production);
      if (address !== null && byAddress.take(address)) throw rateLimited();
    },
    /** @param {unknown} email */
    wrongCode(email) {
      if (typeof email === "string" && email.trim()
          && byEmail.take(email.trim().toLowerCase().slice(0, 320))) throw rateLimited();
    },
  };
}

/**
 * POST /api/auth/redeem { email, code, deviceId }. The code is looked up
 * first, and a right one signs in whatever the email's bucket holds; a wrong
 * one takes a token from it. The bucket is kept by the email as typed, so a
 * wrong code is answered the same whether or not an account has that email.
 * @param {{ pool: Pool, secret: string, limit: ReturnType<typeof redeemLimit> }} deps
 * @returns {ExactHandler}
 */
export function redeemRoute({ pool, secret, limit }) {
  return async (body, req) => {
    limit.byAddress(req);
    try {
      return await redeemMagicLink(pool, secret, { email: body?.email, code: body?.code, deviceId: body?.deviceId, stay: body?.stay, agent: req.headers?.["user-agent"] });
    } catch (/** @type {any} */ e) {
      if (e instanceof AuthError && e.code === "invalid_or_expired_code") limit.wrongCode(body?.email);
      throw e;
    }
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const err = (/** @type {string} */ code, /** @type {number} */ status) => Object.assign(new Error(code), { code, status });

/**
 * The verifier this server runs with. Google's keys for scrbrd-os, always —
 * unless FIREBASE_TEST_KEYS names a JWK set on disk, which is the walk's
 * door: refused outright in production, and then only for a project that
 * is not scrbrd-os, so a real Google token is refused by a test server and a
 * test token by a real one (bad_issuer either way).
 * @param {{ env?: NodeJS.ProcessEnv, dev: boolean }} opts
 * @returns {{ verifier: FirebaseVerifier, test: boolean }}
 */
export function verifierFromEnv({ env = process.env, dev }) {
  const file = env.FIREBASE_TEST_KEYS;
  if (!file) return { verifier: firebaseVerifier({ projectId: FIREBASE_PROJECT }), test: false };
  if (!dev) throw new Error("FIREBASE_TEST_KEYS is set with NODE_ENV=production. Refusing to start.");
  const projectId = env.FIREBASE_TEST_PROJECT_ID || TEST_PROJECT;
  if (projectId === FIREBASE_PROJECT) throw new Error("FIREBASE_TEST_PROJECT_ID may not be the real project. Refusing to start.");
  const keys = keysFromJwks(JSON.parse(readFileSync(file, "utf8")));
  return { verifier: firebaseVerifier({ projectId, fetchKeys: async () => ({ keys, maxAgeSec: 3600 }) }), test: true };
}

/** Who corrects whose name (db/203; Kameel, 23 Dec 2026), said with every refusal that is about authority. */
const WHO_RENAMES = "The school office corrects most people's, the principal corrects senior staff's, and SCRBRD corrects a principal's.";

/**
 * Each refusal on the signed-in routes: its status and the sentence the
 * screen shows. Never the provider's uid; never whether an account exists.
 * @type {Record<string, [number, string]>}
 */
export const SIGN_IN_REFUSALS = {
  not_signed_in:          [401, "Sign in again first."],
  not_permitted:          [403, "You cannot do this for that account. The school office that enrolled them can."],
  superadmin_only:        [403, "This account holds the owner's key. Only another holder of it may change how it signs in."],
  bad_arguments:          [422, "That sign-in could not be read. Try again."],
  account_inactive:       [403, "This account is not active. Ask the school office."],
  identity_in_use:        [409, "That Google account is already used to sign in to SCRBRD. Use a different one."],
  pupil_consent_required: [403, "A pupil's Google account is linked only once the school has the family's consent on record, or he is eighteen. Ask the school office."],
  no_such_sign_in:        [404, "That way of signing in is not on your account."],
  already_revoked:        [409, "That way of signing in has already been removed."],
  no_such_claim:          [404, "That request is not on the list."],
  already_resolved:       [409, "Somebody has already answered that request."],
  cannot_confirm_your_own:[403, "You cannot confirm a sign-in to your own account. Ask a colleague."],
  // db/122 §1d (Kameel, 29 Oct 2026): a pupil's claim is answered by the
  // people shown its addresses, the school office and the principal.
  office_only:            [403, "This is a pupil's account. The school office or the principal answers its sign-in requests."],
  // db/198 (Kameel, 17 Dec 2026): who made or checked a parent's link to a
  // child does not also confirm whose Google account opens hers.
  // db/215 (Kameel, 24 Dec 2026): the principal and the director of sport may, too.
  guardian_link_yours:    [403, "You listed this parent, so somebody else lets her in: the principal, the director of sport or a colleague at the office."],
  guardian_address_yours: [403, "You corrected this parent's email address, so somebody else lets her in: the principal, the director of sport or a colleague at the office."],
  guardian_own_family:    [403, "This parent is linked to your own child, so you don't answer for them. Ask somebody who isn't family: a colleague at the office, the principal or the director of sport."],
  sign_in_removed_by_you: [403, "You removed a sign-in from this account, so somebody else confirms the next one: a colleague at the office or, for a parent, the principal or the director of sport."],
  guardian_has_sign_in:   [409, "This parent already signs in with a Google account. She can add another herself, on Me. If she has lost the first, the office removes it, and then somebody who did not list her confirms this one."],
  cannot_disable_yourself:[403, "You cannot disable or enable your own account. Ask a colleague at the office."],
  stale_sign_in:          [401, "For your security, sign in with Google again, then add it."],
  // Staying signed in (db/220).
  sign_in_lately:         [403, "For your security, sign out, sign in again, and then add it."],
  not_owner:              [403, "Only SCRBRD's owner can do that."],
  second_step_needed:     [403, "Confirm it is you first, then turn it on."],
  already_on:             [409, "It is already on."],
  already_off:            [409, "It is already off."],
  // Account lifecycle slice 2 (db/90): disable and enable carry a reason; the
  // preview says, before the tap, the one refusal it can name.
  reason_required:        [422, "Say why, in at least ten characters. It goes on the school's record, not to the person."],
  reason_too_long:        [422, "Keep the reason under 2,000 characters."],
  other_school:           [403, "Also holds roles at another school. This account cannot be disabled from here."],
  // db/203: the office corrects an adult's name.
  cannot_rename_yourself: [403, `You cannot change your own name here. ${WHO_RENAMES}`],
  pupils_name:            [409, "This is a pupil's account. A pupil's name is changed on his player record, in Squad."],
  name_required:          [422, "Give the name, two letters at least."],
  name_too_long:          [422, "That name is too long. Keep it to 80 characters."],
  name_letters:           [422, "Use letters, spaces, hyphens and apostrophes only. A full stop goes after a word or an initial, with a space after it. Write a click as !, straight before a letter."],
  name_unchanged:         [422, "That is already the name on record."],
  name_changed:           [409, "Somebody else has changed this name since you opened it. Check the name on record, and save again if yours is right."],
  name_in_use:            [409, "There is already somebody with that name here. Say why, and save again."],
  // db/230: an address put right before anybody signs in.
  cannot_correct_your_own:[403, "You cannot change your own email address here. Ask a colleague at the office."],
  has_signed_in:          [409, "This account has signed in, so its email address stays. They can add another Google account themselves, under Ways to sign in on Me. If they can't get in any more, they sign in with the right address and ask to join the school from there; then disable this account."],
  email_invalid:          [422, "That doesn't look like an email address. Check it."],
  address_unchanged:      [422, "That is already the address on record."],
  address_changed:        [409, "Somebody else has changed this address since you opened it. Check the one on record, and save again if yours is right."],
  address_in_use:         [409, "That address is already on another account, so it can't go on this one. Check the spelling. If it is right, they may have signed in with it already: they can ask to join the school from there, and this account can be disabled."],
  // D21: a dead token's holder is told the same for every reason (db/85).
  session_revoked:        [401, "You were signed out. Sign in again."],
  refused:                [409, "The database refused this."],
};

/**
 * @param {string} code
 * @param {ApiResponse} res
 * @param {string | null} [own]  the sentence for this caller, where it is not the office's
 */
const refuse = (code, res, own = null) => {
  const [status, detail] = SIGN_IN_REFUSALS[code] ?? SIGN_IN_REFUSALS.refused;
  return res.status(status).json({ error: code, detail: own ?? detail });
};

/**
 * The refusals a rename shares with disabling an account, in a rename's words
 * (db/203). Which other school is never said, nor what role anybody holds: the
 * same sentence says who corrects whose name, whoever it is about.
 * @type {Record<string, string>}
 */
export const RENAME_REFUSALS = {
  not_permitted:   `You cannot change this person's name here. ${WHO_RENAMES}`,
  superadmin_only: "This account belongs to the platform. Only SCRBRD can change its name.",
  other_school:    "This person also holds a role at another school, so only SCRBRD can change the name. Ask SCRBRD to correct it.",
};

/** The same, for an address (db/230): whoever corrects the name corrects the address. @type {Record<string, string>} */
const ADDRESS_REFUSALS = {
  not_permitted:   `You cannot change this person's email address here. ${WHO_RENAMES}`,
  superadmin_only: "This account belongs to the platform. Only SCRBRD can change its address.",
  other_school:    "This person also holds a role at another school, so only SCRBRD can change the address. Ask SCRBRD to correct it.",
  office_only:     "This is a pupil's account. The school office or the principal corrects its address.",
};

/**
 * Who disables whose account (db/90; db/204, Kameel, 23 Dec 2026), said with
 * every refusal of a disable or its preview that is about authority. The same
 * sentence whoever it is about, so it never says what role anybody holds.
 */
export const DISABLE_REFUSED = "You cannot disable this account. The school office disables most people's, the principal disables the office's and the director of sport's, and SCRBRD disables a principal's and the rest.";

/**
 * The honesty model (SCRBRD-140 §3.6): the same refusal, said to the boy
 * himself when he adds Google to his own account from Me. The office's
 * words above are for the office confirming somebody else's claim; his are
 * the honest sentence about where he stands, not a door shut on him.
 */
export const OWN_PAGE_WAITING = "Your school knows this account is yours. A parent or guardian needs to say yes before Google can open it, through the school's signed consent form. Ask a parent or guardian, or the school office. Until then, keep signing in with your code.";

/**
 * @param {{ pool: Pool, secret: string, verifier: FirebaseVerifier, trustProxyHops?: number, now?: () => number, production?: boolean }} deps
 */
export function signInRoutes({ pool, secret, verifier, trustProxyHops = 0, now = Date.now, production = process.env.NODE_ENV === "production" }) {
  const byAddress = new RateLimit(now, EXCHANGE_RATE);
  const byUid = new RateLimit(now, UID_RATE);

  /**
   * A signed-in route: run `fn` under the caller's identity, and turn a
   * function's (ok, reason) into an answer.
   * @param {(req: ApiRequest, client: import("../api-types.mjs").Db, principal: import("./auth.mjs").Principal) => Promise<{ ok: boolean, reason?: string | null } & Record<string, unknown>>} fn
   * @returns {Handler}
   */
  const signedIn = (fn) => async (req, res) => {
    try {
      const out = await runAsPrincipal(pool, secret, req.headers?.authorization, (client, principal) => fn(req, client, principal));
      if (!out.ok) return refuse(out.reason || "refused", res, typeof out.detail === "string" ? out.detail : null);
      const { ok: _ok, reason: _r, ...rest } = out;
      return res.json(rest);
    } catch (/** @type {any} */ e) {
      if (e instanceof AuthError) {
        if (e.code in SIGN_IN_REFUSALS) return refuse(e.code, res);
        return res.status(e.status || 401).json({ error: e.code });
      }
      if (e.code === "42501") return refuse("not_permitted", res);
      if (e.status && typeof e.code === "string") return res.status(e.status).json({ error: e.code });
      console.error("sign-in route →", safeErr(e));
      return res.status(500).json({ error: "internal_error" });
    }
  };
  /**
   * account_set_active() (db/90), as an answer.
   * @param {import("../api-types.mjs").Db} client @param {string} id @param {boolean} active @param {unknown} reason
   */
  const setActive = async (client, id, active, reason) => {
    const { rows: [r] } = await client.query(`select * from account_set_active($1, $2, $3)`,
                                             [id, active, typeof reason === "string" ? reason : null]);
    return r?.ok ? { ok: true, active: r.active }
                 : { ok: false, reason: r?.reason, ...(!active && r?.reason === "not_permitted" ? { detail: DISABLE_REFUSED } : {}) };
  };
  const idOf = (/** @type {ApiRequest} */ req) => {
    const id = String(req.params?.id ?? "");
    if (!UUID.test(id)) throw err("not_found", 404);
    return id;
  };

  /** @type {ExactHandler} */
  const exchange = async (body, req) => {
    const address = limitAddress(req, trustProxyHops, production);
    if (address !== null && byAddress.take(address)) throw rateLimited();
    const deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
    if (!deviceId || deviceId.length > 200) throw new AuthError("missing_device");
    const id = await verifier.verify(body?.idToken);
    if (byUid.take(`${id.provider}:${id.uid}`)) throw rateLimited();
    const { rows } = await pool.query(`select * from auth_identity_sign_in($1, $2, $3, $4)`,
                                      [id.provider, id.uid, id.email, id.name]);
    const r = rows[0] ?? { outcome: "refused" };
    switch (r.outcome) {
      case "signed_in": case "new_account": case "linked":
        return { ...await signInToken(pool, secret, { userId: r.user_id, deviceId, stay: body?.stay, agent: req.headers?.["user-agent"] }), outcome: r.outcome };
      case "claim_required": throw err("claim_required", 409);
      // A pupil with a phone and a PIN asked to add this one, and it is not added yet (db/267).
      case "yes_waits": throw err("google_waits", 409);
      case "revoked": throw err("identity_revoked", 401);
      case "account_inactive": throw err("account_inactive", 403);
      default: throw err("refused", 400);
    }
  };

  return {
    exchange,

    // GET /api/stay-signed-in · POST { on } — the owner's switch for staying
    // signed in (db/220), on the Platform page. Nobody else reads it.
    stayState: signedIn(async (_req, client) => {
      const { rows: [r] } = await client.query(`select * from stay_state()`);
      return r ? { ok: true, on: r.is_on, since: r.since, phones: r.phones } : { ok: false, reason: "not_owner" };
    }),
    stayTurn: signedIn(async (req, client) => {
      if (typeof req.body?.on !== "boolean") return { ok: false, reason: "bad_arguments", detail: "Say on or off." };
      const { rows: [r] } = await client.query(`select * from stay_turn($1)`, [req.body.on]);
      return r?.ok ? { ok: true, on: req.body.on } : { ok: false, reason: r?.reason === "pass_first" ? "second_step_needed" : r?.reason };
    }),

    // POST /api/auth/sign-ins { idToken } — add a way to sign in (§3.4). The
    // Google sign-in must be fresh: a stale browser session is not proof.
    link: signedIn(async (req, client, principal) => {
      // A phone kept signed in for days is not proof of who holds it now (db/220).
      const { rows: [real] } = await client.query(`select stay_real_sign_in($1) as lately`, [principal.sessionId]);
      if (real?.lately === false) return { ok: false, reason: "sign_in_lately" };
      /** @type {import("./firebase-verify.mjs").FirebaseIdentity} */
      let id;
      try { id = await verifier.verify(req.body?.idToken, { freshSec: FRESH_SEC }); }
      catch (/** @type {any} */ e) {
        if (e.code === "stale_sign_in") return { ok: false, reason: "stale_sign_in" };
        throw e;
      }
      const { rows: [r] } = await client.query(`select * from auth_identity_link_self($1, $2, $3)`, [id.provider, id.uid, id.email]);
      if (r?.ok) return { ok: true, id: r.identity_id, linkedHow: r.linked_how, already: r.reason === "already_linked" };
      return r?.reason === "pupil_consent_required" ? { ok: false, reason: r.reason, detail: OWN_PAGE_WAITING } : { ok: false, reason: r?.reason };
    }),

    // POST /api/auth/sign-ins/:id/revoke — one of your own (§3.7). The
    // removal bumps the epoch (db/85), which ends this session with the
    // rest; the answer carries a fresh one for this device, minted in the
    // same transaction under the new epoch, so the person stays signed in
    // here. The client adopts it (apps/web/src/views/signins.jsx).
    revokeOwn: signedIn(async (req, client, principal) => {
      const { rows: [r] } = await client.query(`select * from auth_identity_revoke_self($1)`, [idOf(req)]);
      if (!r?.ok) return { ok: false, reason: r?.reason };
      const token = await mintToken(client, secret, { userId: /** @type {string} */ (principal.userId), deviceId: principal.deviceId });
      return { ok: true, revoked: true, token };
    }),

    // GET /api/auth/users/:id/sign-ins — the office's view of one account.
    // Part of each address, enough to know which it is (db/215 sign_in_part()).
    accountSignIns: signedIn(async (req, client) => {
      const { rows } = await client.query(
        `select id, provider, sign_in_part(email_at_link) as email_at_link, linked_at, linked_how, last_sign_in_at, revoked_at from account_sign_ins($1)`, [idOf(req)]);
      return { ok: true, rows };
    }),

    // POST /api/auth/office/sign-ins/:id/revoke — the office ends one.
    revokeOffice: signedIn(async (req, client) => {
      const { rows: [r] } = await client.query(`select * from auth_identity_revoke($1)`, [idOf(req)]);
      return r?.ok ? { ok: true, revoked: true } : { ok: false, reason: r?.reason };
    }),

    // POST /api/auth/claims/:id/confirm — one tap (§3.3).
    confirmClaim: signedIn(async (req, client) => {
      const { rows: [r] } = await client.query(`select * from pending_claim_confirm($1)`, [idOf(req)]);
      return r?.ok ? { ok: true, confirmed: true } : { ok: false, reason: r?.reason };
    }),

    // POST /api/auth/claims/:id/decline
    declineClaim: signedIn(async (req, client) => {
      const { rows: [r] } = await client.query(`select * from pending_claim_decline($1)`, [idOf(req)]);
      return r?.ok ? { ok: true, declined: true } : { ok: false, reason: r?.reason };
    }),

    // POST /api/auth/sign-out-everywhere — every token and pad credential
    // this person holds ends, this one included (db/85), and so does every
    // push registration of his: a phone nobody is signed in on shows nothing.
    // An API route; no screen calls it yet.
    signOutEverywhere: signedIn(async (_req, client) => {
      await retirePush(client, { everywhere: true });
      const { rows: [r] } = await client.query(`select * from auth_sign_out_everywhere()`);
      return r?.ok ? { ok: true, signedOut: true } : { ok: false, reason: r?.reason };
    }),

    // POST /api/auth/users/:id/disable · /enable { reason } — the office or
    // the owner, under db/81's rule for acting on somebody else's account; to
    // disable, also the principal, for his office and his director of sport
    // (db/204 account_disable_refusal()). Saying why (ten characters or more:
    // reason_required). Disabling ends
    // every session and pad credential the account holds; enabling brings
    // none back, and tells the person, never why (db/85, db/90). The reason
    // goes to the database as it came; the database trims and checks it.
    disable: signedIn(async (req, client) => setActive(client, idOf(req), false, req.body?.reason)),
    enable: signedIn(async (req, client) => setActive(client, idOf(req), true, req.body?.reason)),

    // GET /api/auth/users/:id/preview — what disabling the account would cut
    // (db/90 account_offboard_preview()): counts, and the fixtures of the
    // scoring tokens it holds; and, by name, the minors nobody else could
    // answer for while it is off (db/204 account_only_parent_for()), each only
    // where this reader may read him. Refused by the same rule as the act,
    // first, so a stranger learns nothing.
    preview: signedIn(async (req, client) => {
      const { rows: [r] } = await client.query(`select * from account_offboard_preview($1)`, [idOf(req)]);
      if (!r?.ok) return { ok: false, reason: r?.reason, ...(r?.reason === "not_permitted" ? { detail: DISABLE_REFUSED } : {}) };
      const { rows: only } = await client.query(`select * from account_only_parent_for($1)`, [idOf(req)]);
      return { ok: true, active: r.active, sessions: r.sessions, padCredentials: r.pad_credentials,
               scoringTokens: r.scoring_tokens ?? [], duties: r.duties, lifts: r.lifts, children: r.children,
               onlyParentFor: only.map((x) => ({ name: x.player_name, otherOff: x.other_off })) };
    }),

    // GET /api/auth/users/:id/name — the name on record, and how many match
    // sheets still to be played a new one would change (db/203
    // account_rename_preview()). Refused as the act is.
    namePreview: signedIn(async (req, client) => {
      const { rows: [r] } = await client.query(`select * from account_rename_preview($1)`, [idOf(req)]);
      if (!r?.ok) return { ok: false, reason: r?.reason, detail: RENAME_REFUSALS[r?.reason] };
      return { ok: true, name: r.name, sheets: r.sheets };
    }),

    // GET /api/auth/users/:id/email — the address on record, for the form (db/230
    // account_address_preview()). Refused as the act is: an account that has
    // signed in is not changed, and is told what to do instead.
    emailPreview: signedIn(async (req, client) => {
      const { rows: [r] } = await client.query(`select * from account_address_preview($1)`, [idOf(req)]);
      if (!r?.ok) return { ok: false, reason: r?.reason, detail: ADDRESS_REFUSALS[r?.reason] };
      return { ok: true, email: r.email, parent: r.parent, checked: r.checked };
    }),

    // POST /api/auth/users/:id/email { email, from } — a mistyped address on an
    // account nobody has signed in to (db/230 account_address_correct()), which
    // decides who may, stops the old one everywhere, undoes the check of a
    // parent's link and keeps the record.
    correctEmail: signedIn(async (req, client) => {
      const { rows: [r] } = await client.query(`select * from account_address_correct($1, $2, $3)`,
                                               [idOf(req), typeof req.body?.email === "string" ? req.body.email : null,
                                                typeof req.body?.from === "string" ? req.body.from : null]);
      if (!r?.ok) return { ok: false, reason: r?.reason, detail: ADDRESS_REFUSALS[r?.reason] };
      return { ok: true, email: r.email, was: r.was, parent: r.parent, lines: r.lines, unchecked: r.unchecked, unread: r.unread };
    }),

    // POST /api/auth/users/:id/name { name, from, reason? } — `from` is the
    // name the form was opened on, as it was read, not tidied. The office corrects an
    // adult's name, and the principal his senior staff's (db/203 account_rename()), which decides who may, records
    // the change and tells the person. The name's rule is asked here first
    // only so that a misspelt request never reaches the database.
    rename: signedIn(async (req, client) => {
      const id = idOf(req);
      const c = cleanPersonName(req.body?.name);
      if (!c.ok) return { ok: false, reason: c.reason };
      const { rows: [r] } = await client.query(`select * from account_rename($1, $2, $3, $4)`,
                                               [id, c.name, typeof req.body?.from === "string" ? req.body.from : null,
                                                typeof req.body?.reason === "string" ? req.body.reason : null]);
      if (r?.reason === "name_in_use") return { ok: false, reason: r.reason, detail: `There is already a ${c.name} here. Say why, and save again.` };
      if (!r?.ok) return { ok: false, reason: r?.reason, detail: RENAME_REFUSALS[r?.reason] };
      return { ok: true, name: r.name, was: r.was, sheets: r.sheets, told: r.told };
    }),
  };
}
