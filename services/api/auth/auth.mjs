/**
 * SCRBRD — Auth & request context
 * Framework-agnostic core (no external deps; HMAC-SHA256 via node:crypto).
 *
 * Job: turn an authenticated request into the two Postgres session variables
 * the database reads — app.user_id and app.device_id — and nothing else.
 *
 * WHY ONLY TWO
 * ────────────
 * This module used to mint a token carrying role and school, and set six
 * app.* variables: role, school_id, player_id, child_ids, teams, user_id.
 * Every one of those except user_id was a fact the session asserted about
 * itself, and every policy that read one was trusting the client's own
 * account of its authority.
 *
 * ADR 0001 moved authority to role_assignment rows the database looks up for
 * app_user_id(). So the token no longer says what you are, only WHO you are.
 * A person's roles, schools, teams and children are resolved inside app_can()
 * at decision time, which also means a revoked assignment takes effect on the
 * next query rather than at the next token refresh — the property that
 * matters on a platform holding minors' records.
 *
 * Three hard rules encoded here:
 *
 *   1. TRUST BOUNDARY — identity comes from a SIGNED token minted after a DB
 *      check at login, NEVER from a request header or the client.
 *
 *   2. THE DEVICE IS PART OF IDENTITY — the ball_event INSERT policy compares
 *      device_id = app_device_id() against the live scoring lease. If the
 *      device came from a header, a second device holding the same bearer
 *      token could write under the first one's lease and both would look
 *      legitimate. So the device is bound into the token at login and cannot
 *      be restated per request.
 *
 *   3. NO CONTEXT BLEED — session vars are set TRANSACTION-LOCAL (set_config
 *      ..., true) inside the same txn as the query. With a connection pool,
 *      session-level config would leak one user's context onto the next
 *      request on that pooled connection. This is the classic RLS footgun.
 *
 *   4. A SESSION ENDS WHEN IT IS ENDED (GA-I03, db/85) — a token also names
 *      its session (sid) and the account's session epoch it was minted under
 *      (sep). Identity still, never authority. The identity is set by ONE
 *      database function, app_session_begin(), which first checks that the
 *      account is active, that the session is this person's on this device
 *      and not signed out, and that its epoch is the account's current one;
 *      a refusal is 401 session_revoked. So signing out, signing out
 *      everywhere, the office disabling the account and removing a way to
 *      sign in each end tokens already issued, on their next request.
 */
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { addStep } from "./second-step.mjs";
/** @import { Db, ApiResponse } from "../api-types.mjs" */

// ── base64url ──
const b64url = (/** @type {string | Uint8Array} */ buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlJson = (/** @type {unknown} */ obj) => b64url(JSON.stringify(obj));
const fromB64url = (/** @type {string} */ s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

/**
 * A verified token's claims. `sub` is the person, `did` the device, `sid`
 * the session (auth_session, db/85) and `sep` the account's session epoch
 * when it was minted.
 * @typedef {object} Claims
 * @property {string} iss
 * @property {string} aud
 * @property {string} sub
 * @property {string} did
 * @property {string} sid
 * @property {number} sep
 * @property {number} iat
 * @property {number} exp
 */

/**
 * Who a request runs as: a person on a device, or nobody (ANON).
 *
 * `scope` and `matchId` are set on one kind of principal only: a request
 * signed with the pad's resume credential (SCRBRD-078, pad-resume.mjs). It is
 * the same person on the same device, narrowed by the database to one match
 * (app.scope = 'pad', app.match_id; db/50). A principal from a token never
 * carries either, and sets neither.
 *
 * `sessionId` and `epoch` are a token's sid and sep, and a principal from a
 * token always carries both; app_session_begin() (db/85) checks them. A
 * principal with neither and no credential is the server acting as somebody
 * (the push fan-out asks as the recipient), checked for an active account.
 *
 * `step` is what the second sign-in step said of this principal's work (db/209),
 * put there by withPrincipal(): absent while the step is not asked of them.
 * @typedef {{ userId: string | null, deviceId: string | null, sessionId?: string | null, epoch?: number | null, scope?: "pad", matchId?: string, credentialId?: string, step?: import("./second-step.mjs").SecondStep }} Principal
 */

// ── Token claims contract ──
// Identity only: who (sub), on what device (did), in which session (sid,
// under epoch sep). Authority is not in here and never should be — see the
// header. The short TTL bounds a stolen token; the session check (db/85)
// ends one early.
export const TOKEN = { iss: "scrbrd", aud: "scrbrd-api", ttlSec: 30 * 60 };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Mint a token after a successful login/DB check. `secret` is server-only.
 *
 * deviceId is required, not optional: an unbound token is one that any device
 * can score with. Callers that genuinely have no device (a server-side job)
 * should say so explicitly by passing one.
 *
 * sessionId and epoch are required too: a token the server cannot end is
 * the defect db/85 closed. They come from auth_session_open(), through
 * mintToken() in auth-db.mjs — the one way a route should get a token.
 * @param {{ userId: string, deviceId: string, sessionId: string, epoch: number }} who
 * @param {string} secret
 * @param {() => number} [now]
 * @returns {string}
 */
export function signToken({ userId, deviceId, sessionId, epoch }, secret, now = Date.now) {
  if (!userId || !deviceId) throw new Error("signToken: userId and deviceId required");
  if (typeof sessionId !== "string" || !UUID.test(sessionId) || !Number.isInteger(epoch) || epoch < 0)
    throw new Error("signToken: a session (sessionId, epoch) is required");
  const iat = Math.floor(now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = { iss: TOKEN.iss, aud: TOKEN.aud, sub: userId, did: deviceId, sid: sessionId, sep: epoch,
                    iat, exp: iat + TOKEN.ttlSec };
  const signingInput = `${b64urlJson(header)}.${b64urlJson(payload)}`;
  const sig = b64url(createHmac("sha256", secret).update(signingInput).digest());
  return `${signingInput}.${sig}`;
}

/**
 * Verify signature, issuer, audience and expiry. Throws on any failure.
 * @param {unknown} token
 * @param {string} secret
 * @param {() => number} [now]
 * @returns {Claims}
 */
export function verifyToken(token, secret, now = Date.now) {
  if (typeof token !== "string" || token.split(".").length !== 3) throw new AuthError("malformed_token");
  const [h, p, sig] = token.split(".");
  const expected = createHmac("sha256", secret).update(`${h}.${p}`).digest();
  const got = fromB64url(sig);
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) throw new AuthError("bad_signature");
  let payload;
  try { payload = JSON.parse(fromB64url(p).toString("utf8")); } catch { throw new AuthError("bad_payload"); }
  if (payload.iss !== TOKEN.iss) throw new AuthError("bad_issuer");
  if (payload.aud !== TOKEN.aud) throw new AuthError("bad_audience");
  const nowSec = Math.floor(now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) throw new AuthError("token_expired");
  if (!payload.sub || !payload.did) throw new AuthError("incomplete_claims");
  // A token from before db/85 names no session, and nothing could end it.
  if (typeof payload.sid !== "string" || !UUID.test(payload.sid) || !Number.isInteger(payload.sep) || payload.sep < 0)
    throw new AuthError("incomplete_claims");
  return payload;
}

export class AuthError extends Error {
  /** @param {string} code */
  constructor(code) { super(code); this.name = "AuthError"; this.code = code; this.status = 401; }
}

// ── Principal resolution ──
/**
 * The request principal, straight from verified claims.
 *
 * There is nothing to look up. That is the point: the old version made three
 * linkage queries per request to assemble a scope the database then trusted,
 * and each of those was a chance for the API's idea of someone's authority to
 * drift from the database's. Now the database asks itself.
 *
 * Kept as a function rather than inlined because it is the one place that
 * decides what a principal IS, and callers should not be reaching into claims.
 * @param {{ sub?: string, did?: string, sid?: string, sep?: number } | null | undefined} claims
 * @returns {Principal}
 */
export function principalFromClaims(claims) {
  if (!claims?.sub) return ANON;
  return { userId: claims.sub, deviceId: claims.did || null, sessionId: claims.sid ?? null, epoch: claims.sep ?? null };
}

/** The anonymous principal — app_can() finds no assignments, so RLS denies everything. */
export const ANON = Object.freeze(/** @type {Principal} */ ({ userId: null, deviceId: null }));

// ── Session config (what RLS reads) ──
/**
 * Parameterised statements that set the app.* vars TRANSACTION-LOCAL.
 * The `true` third arg to set_config is the whole ballgame — see file header.
 *
 * An anonymous principal sets both to the empty string, which app_user_id()
 * turns into NULL, which matches no role_assignment row. Default deny falls
 * out of the data model rather than out of a branch someone has to remember.
 *
 * Anybody else is set by app_session_begin() (db/85), which sets the same
 * two variables, transaction-locally, only once the account is active and
 * the token's session — or the pad's credential — is live under the
 * account's current epoch. It raises 28000 otherwise; withPrincipal() turns
 * that into a 401. The same statement brings back the second step's state,
 * which it has just worked out (db/209), so knowing it costs no trip.
 *
 * A resume-credential principal sets two more, app.scope and app.match_id,
 * and the database narrows it to that match (db/50). They are set ONLY for
 * such a principal, and only transaction-locally like the rest, so no other
 * request on the connection can inherit them; a principal that says it is
 * pad-scoped with no match is refused here rather than sent with an empty
 * one (the database would fail it closed, but it is a bug in the caller).
 * @param {Principal | null | undefined} principal
 */
export function sessionConfigStatements(principal) {
  const p = principal || ANON;
  if (!p.userId) return [
    { text: "select set_config('app.user_id',   $1, true)", params: [""] },
    { text: "select set_config('app.device_id', $1, true)", params: [""] },
  ];
  if (p.scope === "pad" && !p.credentialId) throw new AuthError("pad_scope_without_credential");
  const statements = [
    { text: "select current_setting('app.second_step', true) as step, current_setting('app.step_by', true) as by, second_step_kept() as kept from app_session_begin($1, $2, $3, $4, $5)",
      params: [p.userId, p.deviceId || "", p.sessionId ?? null, p.epoch ?? null, p.scope === "pad" ? p.credentialId : null] },
  ];
  if (p.scope === "pad") {
    if (!p.matchId) throw new AuthError("pad_scope_without_match");
    statements.push(
      { text: "select set_config('app.scope',     $1, true)", params: ["pad"] },
      { text: "select set_config('app.match_id',  $1, true)", params: [p.matchId] });
  }
  return statements;
}

/**
 * End a stretch of the principal's work (COMMIT, ROLLBACK, a savepoint's end),
 * reading first what the second step kept shut in it: those settings end with
 * the transaction. One trip, not two; and not read at all for a principal the
 * step is not asked of. A transaction the database has already aborted answers
 * no read and has lost the note, so there only the ending runs, and what was
 * kept shut is known from the database's notices (withPrincipal()).
 * @param {Db} client @param {Principal | null | undefined} principal @param {string} ending
 */
export async function endReadingStep(client, principal, ending) {
  if (!principal?.step) return void await client.query(ending);
  try {
    // Two statements in one message: the driver answers with a result for each.
    const got = /** @type {any} */ (await client.query(`select current_setting('app.step_covered', true) as covered; ${ending}`));
    const covered = String((Array.isArray(got) ? got[0] : got)?.rows?.[0]?.covered ?? "").split(",").filter(Boolean);
    principal.step = addStep(principal.step, { state: principal.step.state, covered });
  } catch (/** @type {any} */ e) {
    if (e?.code !== "25P02") throw e;
    await client.query(ending);
  }
}

/**
 * A phone that signs in with a PIN (db/264): its session went when the PIN fell due, was changed, or the phone was
 * removed, and it is the phone's own key that is told which. So its token is over, and not the sign-in.
 * @param {Db} client @param {Principal} principal
 */
async function phoneAnswers(client, principal) {
  try { return (await client.query(`select phone_asks_again($1, $2) as yes`, [principal.userId, principal.deviceId]))?.rows?.[0]?.yes === true; } catch { return false; }
}

/**
 * Run `fn(client)` with the principal's RLS context, correctly scoped.
 * Opens a transaction, sets LOCAL config, runs the callback, commits — or
 * rolls back on error. `client` must be a single dedicated connection
 * (checked out of the pool), not the pool itself.
 * @template T
 * @param {Db} client
 * @param {Principal | null | undefined} principal
 * @param {(client: Db) => T | Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withPrincipal(client, principal, fn) {
  // What the step kept shut, as the database says it aloud (db/209): the only
  // word of it left when a refusal raises and takes the transaction with it.
  /** @type {string[]} */
  const said = [];
  const hear = (/** @type {{ message?: string }} */ n) => { const m = /^step_covered:([\w.]+)$/.exec(n?.message ?? ""); if (m) said.push(m[1]); };
  const line = /** @type {{ on?: Function, removeListener?: Function }} */ (/** @type {unknown} */ (client));
  await client.query("BEGIN");
  try {
    try {
      for (const s of sessionConfigStatements(principal)) {
        const row = (await client.query(s.text, s.params))?.rows?.[0], state = row?.step;
        // Onto this request's own principal; ANON's statements bring none back.
        if (principal?.userId && state && state !== "not_needed") { principal.step = addStep(principal.step, { state, covered: [], kept: String(row.kept ?? "").split(",").filter(Boolean), by: row.by }); line.on?.("notice", hear); }
      }
    } catch (/** @type {any} */ e) {
      // app_session_begin() refused (db/85): signed out, signed out
      // everywhere, disabled, a sign-in removed. Said the same way for each.
      if (e?.code === "28000") throw new AuthError("session_revoked");
      throw e;
    }
    const result = await fn(client);
    await endReadingStep(client, principal, "COMMIT");
    return result;
  } catch (e) {
    try { await endReadingStep(client, principal, "ROLLBACK"); } catch { /* connection already broken */ }
    if (e instanceof AuthError && e.code === "session_revoked" && principal?.userId && await phoneAnswers(client, principal)) throw new AuthError("token_expired");
    throw e;
  } finally {
    line.removeListener?.("notice", hear);
    if (principal?.step && said.length) principal.step = addStep(principal.step, { state: principal.step.state, covered: said });
  }
}

// ── Express/Fastify-style middleware (thin) ──
/**
 * Extracts the bearer token, verifies it, and stashes the principal on the
 * request. Does NOT set DB context here — that happens per-query inside
 * withPrincipal, so it is always txn-local. Missing/invalid token → ANON
 * (RLS decides what anon may do, which is nothing).
 * @param {{ secret: string, now?: () => number, requireAuth?: boolean }} opts
 */
export function authMiddleware({ secret, now = Date.now, requireAuth = true }) {
  /**
   * @param {{ headers?: { authorization?: string }, principal?: Principal }} req
   * @param {ApiResponse} res
   * @param {() => unknown} next
   */
  return (req, res, next) => {
    const h = req.headers?.authorization || "";
    const token = h.startsWith("Bearer ") ? h.slice(7) : null;
    if (!token) {
      if (requireAuth) return res.status(401).json({ error: "missing_token" });
      req.principal = ANON;
      return next();
    }
    try {
      req.principal = principalFromClaims(verifyToken(token, secret, now));
      return next();
    } catch (/** @type {any} */ e) {   // an AuthError: code and status
      if (requireAuth) return res.status(e.status || 401).json({ error: e.code || "unauthorized" });
      req.principal = ANON;
      return next();
    }
  };
}

// ── Magic-link codes ──
/** A single-use login code: long, opaque, and stored only as a hash. */
/**
 * How long an OFFICE-ISSUED code lives.
 *
 * Three days, not the fifteen minutes an emailed link would get. The two are
 * different objects: an emailed link is clicked within a minute or it was not
 * the person, while a code written on an enrolment letter is set up that
 * evening, or on the weekend, by a parent who has to find their phone. Fifteen
 * minutes would mean every code failing and the office re-issuing by hand.
 *
 * What keeps that safe is not the window. It is that the code is 192 bits of
 * randomness, single-use, spent atomically on redemption, invalidated by the
 * next issue, and handed to somebody an administrator has already identified.
 */
export const CODE_TTL_SEC = 3 * 24 * 60 * 60;

/** @param {string} secret @param {number} [ttlSec] */
export function newMagicCode(secret, ttlSec = CODE_TTL_SEC) {
  const raw = randomBytes(24).toString("base64url");
  return { raw, hash: magicHash(raw, secret), expiresInSec: ttlSec };
}

/**
 * Keyed with the SERVER SECRET, not a constant in the source.
 *
 * It used to be HMAC'd with the literal "scrbrd-magic-link", which is a public
 * value in a public function and therefore no key at all — the "hash" was a
 * pure function anybody could compute. With 192-bit codes that was not
 * exploitable, and it was still the wrong shape: a stolen copy of login_code
 * plus this file is enough to check a guess, and there is no reason to allow
 * that when the secret is already in hand at every call site.
 * @param {unknown} raw
 * @param {string} secret
 */
export function magicHash(raw, secret) {
  if (!secret) throw new AuthError("missing_secret");
  return createHmac("sha256", secret).update(String(raw)).digest("hex");
}
