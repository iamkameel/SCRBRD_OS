/**
 * SCRBRD — identity against Postgres.
 *
 * The narrow layer between a signed token and a query that runs under RLS.
 * Everything about a person's AUTHORITY is deliberately missing from this
 * file: authority is role_assignment rows the database reads for itself inside
 * app_can(). What is here is login (proving who someone is) and connection
 * handling (running their query with their identity set, transaction-locally).
 *
 * The lookups in the login path run WITHOUT RLS context — they resolve
 * identity before context exists — so they are scoped by hand, read only the
 * columns they need, and are the shortest queries in the codebase on purpose.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import {
  signToken, verifyToken, principalFromClaims, withPrincipal, endReadingStep,
  newMagicCode, magicHash, AuthError, CODE_TTL_SEC, TOKEN,
} from "./auth.mjs";
import { noteStep } from "./second-step.mjs";
import { signInToken } from "./stay.mjs";
import { safeErr } from "../log-safe.mjs";
/** @import { Db, Pool } from "../api-types.mjs" */
/** @import { Principal } from "./auth.mjs" */

// ── A token, with a session behind it (GA-I03, db/85) ──
//
// THE ONE WAY A ROUTE GETS A TOKEN. auth_session_open() records the session
// and answers the account's current epoch, or nothing for an account that is
// not active; the token names both, and app_session_begin() checks them on
// every request. A redeemed code, the Google exchange and the development
// sign-in go through signInToken() (stay.mjs, db/220); a signed-in person
// may call this for himself inside his own transaction (the fresh token a
// removed sign-in is answered with), and the function refuses anybody else.
/**
 * @param {Db} db
 * @param {string} secret
 * @param {{ userId: string, deviceId: unknown }} who
 * @returns {Promise<string>}
 */
export async function mintToken(db, secret, { userId, deviceId }) {
  // The same bounds as auth_session.device_id and the pad's credential.
  if (typeof deviceId !== "string" || !deviceId.trim() || deviceId.length > 200) throw new AuthError("missing_device");
  const { rows } = await db.query(`select * from auth_session_open($1, $2, $3)`, [userId, deviceId, TOKEN.ttlSec]);
  const s = rows[0];
  if (!s?.session_id) throw new AuthError("account_inactive");
  return signToken({ userId, deviceId, sessionId: s.session_id, epoch: s.epoch }, secret);
}

// ── Login: issue a code, at the office ──
//
// SCRBRD sends no email and no SMS, so a code is issued BY somebody who already
// holds `user.invite` at the recipient's school, and handed over the way a
// school already hands things over. That is not a workaround for missing
// infrastructure; for a platform holding children's data it is a stronger
// enrolment story than a link emailed to whatever address was typed into a
// form, because a person looked at the recipient first.
//
// The raw code is returned to the ISSUER and never stored. This is the only
// moment it exists in readable form anywhere.
//
// POST /api/auth/invite { userId } | { email }   (authenticated)
//
// BY THE ACCOUNT (db/122 §1d, Kameel 29 Oct 2026). The screens name the
// account by its id, as add-role does: a pupil's address is shown to the
// school office alone (db/118), so a reader who was not given it could not
// name the account by it. The address is read here, under the caller's own
// row security (app_user_read, db/09: the accounts People lists him), and
// never leaves the server. login_code_issue() still decides who may issue
// the code, and a pupil's is the office's alone (`office_only`).
/**
 * @param {Db} db  the issuer's own transaction, identity already set
 * @param {string} secret
 * @param {{ email?: string, userId?: string }} args
 * @param {number} [ttlSec]
 */
export async function issueLoginCode(db, secret, { email, userId }, ttlSec = CODE_TTL_SEC) {
  if (userId != null && userId !== "") {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(userId))) throw new AuthError("not_permitted");
    const { rows: [u] } = await db.query(`select email from app_user where id = $1`, [String(userId)]);
    // An account this caller cannot read is one they cannot issue a code to.
    if (!u?.email) throw new AuthError("not_permitted");
    email = u.email;
  }
  if (!email) throw new AuthError("missing_email");
  const { raw, hash, expiresInSec } = newMagicCode(secret, ttlSec);
  const { rows } = await db.query(
    `select * from login_code_issue($1, $2, $3)`, [email, hash, expiresInSec]);
  const r = rows[0];
  if (!r?.ok) throw new AuthError(r?.reason || "not_permitted");
  return { ok: true, code: raw, expiresAt: r.expires_at };
}

// ── Login: request a magic link ──
//
// KEPT AND DELIBERATELY NOT WIRED. It is the same table and the same redeem
// path as the office route, waiting only for a delivery channel — the day
// SCRBRD can send an email, this is the self-service half and nothing else has
// to change. Its no-enumeration property (identical answer whether or not the
// address exists) is the reason to keep it written down rather than rebuild it
// later under time pressure.
//
// POST /api/auth/request-link { email }
/**
 * @param {Db} db
 * @param {string} secret
 * @param {(email: string, raw: string) => unknown} sendEmail
 * @param {{ email: string }} args
 */
export async function requestMagicLink(db, secret, sendEmail, { email }) {
  const { rows } = await db.query(`select auth_account_for_email($1) as id`, [email]);
  const userId = rows[0]?.id || null;
  // Always return 200 with no user enumeration — only send if the account exists & is active.
  if (userId) {
    const { raw, hash, expiresInSec } = newMagicCode(secret, 15 * 60);
    await db.query(
      `insert into login_code (user_id, code_hash, expires_at)
       values ($1, $2, now() + ($3 || ' seconds')::interval)`, [userId, hash, expiresInSec]);
    await sendEmail(email, raw);   // email a link like https://scrbrd.co.za/login?c=<raw>
  }
  return { ok: true };            // identical response whether or not the email exists
}

// ── Login: redeem the code → issue a token ──
//
// Runs with NO identity, which is what a login is. The spend and the lookup are
// one statement inside login_code_redeem(), so two devices racing on the same
// code cannot both be given a session — the second UPDATE matches nothing.
//
// POST /api/auth/redeem { email, code, deviceId }
/**
 * @param {Db} db
 * @param {string} secret
 * @param {{ email?: string, code?: string, deviceId?: string, stay?: any, agent?: unknown }} args
 */
export async function redeemMagicLink(db, secret, { email, code, deviceId, stay, agent }) {
  if (!deviceId) throw new AuthError("missing_device");
  if (!email || !code) throw new AuthError("invalid_or_expired_code");
  const { rows } = await db.query(
    `select login_code_redeem($1, $2) as user_id`, [email, magicHash(code, secret)]);
  const userId = rows[0]?.user_id || null;
  if (!userId) throw new AuthError("invalid_or_expired_code");
  return signInToken(db, secret, { userId, deviceId, byCode: true, stay, agent });
}

/**
 * What the signed-in person may see, for the client to lay out a workspace.
 *
 * This is NOT an authorization answer and must never be used as one. It is the
 * assignment list, returned so the browser can decide which navigation entries
 * to draw and which cards to fetch. Every one of those fetches is authorised
 * again, server-side, against the same assignments. The widget is presentation;
 * the API is security.
 *
 * Read under the person's own RLS context, so it can only ever return their
 * own rows: role_assignment's policy scopes SELECT to person_id = app_user_id()
 * plus whoever holds user.role.assign over the same school.
 * @param {Pool} pool
 * @param {string} secret
 * @param {string | undefined} bearer  the Authorization header, as sent
 */
export async function sessionProfile(pool, secret, bearer) {
  return runAsPrincipal(pool, secret, bearer, async (client, principal) => {
    const { rows: me } = await client.query(
      `select id, name, email, my_phone_signin() is not null as phone from app_user where id = $1`, [principal.userId]);
    // db/169: a pupil's account whose own sign-in is not in force holds
    // nothing the API will honour (app_can() refuses every assignment), so
    // its workspace is drawn as the account with no school's: his basic view.
    // db/176: so is an account the gate closes for a pupil's claim no yes has
    // opened, which is not yet a roster boy's (`pupil` false).
    const { rows: [own] } = await client.query(`select pupil, open from my_own_signin()`);
    const closed = own?.open === false;
    const { rows: assignments } = closed ? { rows: [] } : await client.query(
      `select a.id, a.role, a.school_id, s.name as school_name, a.team_code,
              a.season, a.fixture_id, a.valid_from, a.valid_until, a.expires_at,
              -- WHO this assignment is about: a guardian's children, or, for a
              -- self-access assignment, the holder's own player row. It was
              -- called children, back when the table was named for guardians,
              -- which made the second case look like a guardian of themselves.
              coalesce(array_agg(g.player_id) filter (where g.player_id is not null), '{}') as subjects,
              -- Of those, the links that are verified and live today, in
              -- db/119's words for is_family_of(): begun, and not ended
              -- (valid_until after today). The screens that draw what a
              -- family reads (lib/held.js familyOf) read this; every other
              -- reader of subjects is unchanged, so a pending or ended link
              -- still names its boy where a screen says "awaiting the office"
              -- or "ended". A guardian's link waiting for her agreement to the
              -- terms reaches nothing of him (db/175), so it is not live here.
              coalesce(array_agg(g.player_id) filter (where g.player_id is not null
                         and g.verification_state = 'verified'
                         and g.valid_from <= sa_today()
                         and (g.valid_until is null or g.valid_until > sa_today())
                         -- db/176 (Q1): agreed, or agreed and since withdrawn.
                         and (a.role <> 'guardian' or g.consent_state = 'granted'
                              or (g.consent_state = 'withdrawn' and g.consent_at is not null)
                              or g.relationship in ('self', 'enquiry'))), '{}') as live_subjects,
              -- db/187 (DEPARTED_FAMILY §3): of those, the boys who have left
              -- the school, by my_child_left_on() (her own live link alone).
              -- The policy package's covers() reads it, so a route guard and
              -- app_can() answer the zeros question alike.
              coalesce(array_agg(g.player_id) filter (where g.player_id is not null
                         and my_child_left_on(g.player_id) is not null), '{}') as left_subjects
         from role_assignment a
         left join school s on s.id = a.school_id
         left join assignment_subject g on g.assignment_id = a.id
        where a.person_id = $1 and a.active
          and (a.valid_from  is null or a.valid_from  <= sa_today())
          and (a.valid_until is null or a.valid_until >  sa_today())
          -- The support session's hour hand (db/22), the third clause of the
          -- liveness rule app_can() applies (db/23). Without it a session
          -- past its hour stayed on the workspace as if it were live —
          -- display only, since every read is refused regardless, but a
          -- screen that says "you are at Hilton" when you are not is wrong.
          and (a.expires_at  is null or a.expires_at  >  now())
          -- db/251: what he holds where his work is stopped counts for nothing,
          -- so it is not drawn. What is only his own child's stays.
          and not assignment_stopped(a.id)
        group by a.id, s.name
        order by a.role`, [principal.userId]);
    // db/251: the schools where his work is stopped, and since when. Said to
    // himself alone, so his app can tell him rather than look empty.
    const { rows: stops } = await client.query(`select school_id, school_name, since from my_work_stops()`);
    return {
      // db/264: a boy who signs in with his phone and a PIN has no address, and is never shown the one that stands in its place.
      // db/267: with a Google account beside them he has one, and still signs in with his phone.
      user: me[0] ? { id: me[0].id, name: me[0].name, ...(me[0].email === `phone+${me[0].id}@invalid` ? { email: null } : { email: me[0].email }), ...(me[0].phone ? { phone: true } : {}) } : null,
      deviceId: principal.deviceId,
      ...(closed ? { ownSignInClosed: true } : {}),
      ...(stops.length ? { workStops: stops.map(w => ({ school: w.school_id, schoolName: w.school_name, since: w.since })) } : {}),
      assignments: assignments.map(a => ({
        id: a.id, role: a.role,
        school: a.school_id, schoolName: a.school_name,
        team: a.team_code, season: a.season, fixture: a.fixture_id,
        from: a.valid_from, until: a.valid_until,
        // Non-null only for a support session: when it stops by itself.
        expiresAt: a.expires_at ?? null,
        subjects: a.subjects,
        // The subjects whose link is verified and live today (is_family_of(), db/119).
        liveSubjects: a.live_subjects,
        // db/187: the live subjects who have left the school (my_child_left_on()).
        leftSubjects: a.left_subjects,
        // Kept while the demo vocabulary still says children. Both name the
        // same rows; subjects is the one to read.
        children: a.subjects,
      })),
    };
  });
}

// ── Per-request: verify token, run the query under the person's identity ──
/**
 * A record closed into the boy's other one takes nothing new (db/236). Said one
 * way by every door: 409 record_joined, whichever table refused. So is work
 * given to somebody who can't be given any at that school now (db/251): 409
 * not_at_present, the same for a role, a duty and a trip, and never why.
 * @param {any} e
 */
const saidOnce = (e) => (e?.code !== "23514" ? e
  : e.constraint === "player_joined" ? Object.assign(new Error("record_joined"), { status: 409 })
  : e.constraint === "not_at_present" ? Object.assign(new Error("not_at_present"), { status: 409 })
  : e);

/**
 * Use this from route handlers instead of touching the pool directly.
 *
 * `fn` receives (client, principal). The connection is dedicated for the
 * duration and returned to the pool with no lingering context, because
 * withPrincipal sets everything transaction-locally and commits.
 *
 * `bearer` is the Authorization header as sent — or, for the six routes a
 * pad resume credential may use, the principal the dispatcher already built
 * from its signed request (pad-resume.mjs; `who(req)` below picks it). Only
 * a principal carrying scope "pad" is accepted that way: anything else must
 * come through a verified token.
 * @template T
 * @param {Pool} pool
 * @param {string} secret
 * @param {string | Principal | undefined} bearer
 * @param {(client: Db, principal: Principal) => T | Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function runAsPrincipal(pool, secret, bearer, fn) {
  /** @type {Principal} */
  let principal;
  if (typeof bearer === "object" && bearer !== null) {
    if (bearer.scope !== "pad" || !bearer.userId || !bearer.deviceId || !bearer.matchId || !bearer.credentialId) throw new AuthError("unauthorized");
    principal = bearer;
  } else {
    // startsWith() on (bearer || "") was true, so bearer is a string here.
    const token = (bearer || "").startsWith("Bearer ") ? /** @type {string} */ (bearer).slice(7) : null;
    if (!token) throw new AuthError("missing_token");
    // verifyToken() refuses a token with no session, so this principal always
    // carries one for app_session_begin() to check.
    principal = principalFromClaims(verifyToken(token, secret));
  }
  // Inside a write unit for this same bearer (runAsUnit below), the work
  // joins the unit's transaction instead of committing on its own.
  const unit = units.getStore();
  if (unit && unit.state.open && unit.pool === pool && typeof bearer === "string" && bearer === unit.bearer) {
    return unit.nest((/** @type {Db} */ c) => fn(c, principal)).catch((/** @type {any} */ e) => { throw saidOnce(e); });
  }
  const client = await pool.connect();          // one dedicated connection
  try {
    return await withPrincipal(client, principal, (c) => fn(c, principal));
  } catch (/** @type {any} */ e) {
    throw saidOnce(e);
  } finally {
    noteStep(principal);
    client.release();
  }
}

// ── A write unit: one request, one transaction (GA-I01) ──
//
// A keyed write (an Idempotency-Key, server.mjs) used to be three
// transactions: look for a receipt, run the handler (which committed on its
// own), store the receipt. Two copies of the same post could both find no
// receipt and both write; a crash after the handler's COMMIT and before the
// receipt's left a row the retry wrote again. The receipt and the row it
// vouches for have to commit together, or neither.
//
// So the dispatcher opens ONE transaction under the caller (runAsUnit), and
// every runAsPrincipal() the handler makes with that same bearer, on that
// same pool, joins it — as a SAVEPOINT, so each still succeeds or fails on its
// own exactly as its own transaction did: a refusal rolls back to the
// savepoint and the handler's catch answers it as before. Nothing in any
// handler changed. What changed is who issues COMMIT: the unit, once, after
// the receipt is written beside the rows.
//
// Three details keep a joined call meaning what its own transaction meant:
//
//   DEFERRED CHECKS FIRE AT THE SAVEPOINT. A constraint trigger that is
//   DEFERRABLE INITIALLY DEFERRED (db/30, db/62, db/70) used to fire at the
//   call's own COMMIT, inside the handler's try, and its refusal was the
//   handler's to answer. SET CONSTRAINTS ALL IMMEDIATE before the RELEASE
//   fires them there instead, then ALL DEFERRED puts the mode back. That is
//   the initial mode only because every deferrable constraint in this
//   schema is INITIALLY DEFERRED; smoke-idempotency.mjs fails if one is not.
//
//   ONE CALL AT A TIME. A handler that runs two calls side by side would
//   interleave two savepoints on one connection; they queue instead. A call
//   made from inside a call is already holding the connection and nests.
//
//   AFTER COMMIT MEANS AFTER COMMIT. A handler that tells something outside
//   the database (the public pages' cache, the session hub) does so after
//   its call returns — which inside a unit is before anything is committed.
//   afterCommit() holds such a message until the unit commits, and drops it
//   if the unit rolls back. Outside a unit it runs at once, as before.
const units = new AsyncLocalStorage();

/**
 * @typedef {object} Unit
 * @property {Pool} pool
 * @property {string} bearer
 * @property {{ open: boolean, finished: boolean }} state
 * @property {(() => void)[]} after
 * @property {boolean} held  true inside a joined call: it holds the connection
 * @property {<T>(work: (client: Db) => T | Promise<T>) => Promise<T>} nest
 * @property {() => Promise<void>} drain
 */

/**
 * Run `body` in one transaction under `bearer`; every runAsPrincipal() it
 * reaches with the same bearer and pool joins that transaction. `body`
 * returns `{ commit, value }`: commit false rolls everything back (the
 * value is still returned). A throw rolls back and rethrows. Before `body`
 * touches the client after its handler, it awaits `unit.close()`, which
 * waits for any joined call still running and stops new ones joining.
 * @template T
 * @param {Pool} pool
 * @param {string} secret
 * @param {string} bearer
 * @param {(client: Db, principal: Principal, unit: { close: () => Promise<void> }) => Promise<{ commit: boolean, value: T }>} body
 * @returns {Promise<T>}
 */
export async function runAsUnit(pool, secret, bearer, body) {
  const token = (bearer || "").startsWith("Bearer ") ? bearer.slice(7) : null;
  if (!token) throw new AuthError("missing_token");
  const principal = principalFromClaims(verifyToken(token, secret));
  const client = await pool.connect();
  /** @type {Promise<unknown>} */
  let tail = Promise.resolve();
  let n = 0;
  /** @type {<T>(work: (client: Db) => T | Promise<T>) => Promise<T>} */
  const savepoint = async (work) => {
    const sp = `unit_call_${++n}`;
    await client.query(`SAVEPOINT ${sp}`);
    try {
      const out = await units.run({ ...unit, held: true }, () => work(client));
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");
      await client.query("SET CONSTRAINTS ALL DEFERRED");
      await endReadingStep(client, principal, `RELEASE SAVEPOINT ${sp}`);
      return out;
    } catch (e) {
      try { await endReadingStep(client, principal, `ROLLBACK TO SAVEPOINT ${sp}`); } catch { /* the unit's own ROLLBACK follows */ }
      throw e;
    }
  };
  /** @type {Unit} */
  const unit = {
    pool, bearer, state: { open: true, finished: false }, after: [], held: false,
    nest(work) {
      if (units.getStore()?.held) return savepoint(work);
      const run = tail.then(() => savepoint(work));
      tail = run.catch(() => {});
      return run;
    },
    async drain() { await tail; },
  };
  const close = async () => { await unit.drain(); unit.state.open = false; };
  /** @type {{ value: T } | null} */
  let declined = null;
  try {
    const value = await withPrincipal(client, principal, (c) => units.run(unit, async () => {
      const r = await body(c, principal, { close });
      await close();
      if (!r.commit) { declined = { value: r.value }; throw ROLLBACK; }
      return r.value;
    }));
    unit.state.finished = true;
    for (const f of unit.after) {
      try { f(); } catch (/** @type {any} */ e) { console.error("after commit:", safeErr(e)); }
    }
    return value;
  } catch (e) {
    unit.state.finished = true;
    if (e === ROLLBACK && declined) return /** @type {{ value: T }} */ (declined).value;
    throw e;
  } finally {
    unit.state.open = false;
    noteStep(principal);
    client.release();
  }
}
const ROLLBACK = Symbol("unit declined to commit");

/**
 * Something to tell the world once the write it describes is committed:
 * at once outside a write unit, at the unit's COMMIT inside one, never if
 * the unit rolls back.
 * @param {() => void} fn
 */
export function afterCommit(fn) {
  const unit = units.getStore();
  if (unit && !unit.state.finished) unit.after.push(fn);
  else fn();
}

// login_code, and the two functions that read and write it, now live in
// db/05_auth.sql where the rest of the login lookup does. They were SQL inside
// this comment for the whole life of the project, which meant the redeem path
// above was written, correct, unit-tested — and could not run, because the
// table it selects from was never created.

/**
 * Who a request to one of the pad's routes runs as: the principal the
 * dispatcher built from a signed resume credential, when there is one, else
 * the Authorization header for runAsPrincipal() to verify. The six handlers
 * a credential reaches pass this; every other handler passes the header, and
 * never sees a credential (the dispatcher refuses it first).
 * @param {{ principal?: Principal, headers?: { authorization?: string } }} req
 * @returns {string | Principal | undefined}
 */
export function who(req) {
  return req.principal ?? req.headers?.authorization;
}
