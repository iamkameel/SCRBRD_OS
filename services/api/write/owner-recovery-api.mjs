/**
 * A way back in for the owner, when the code has expired and there is no
 * office to ask.
 *
 * Every OTHER account's code is reissued by somebody who holds user.invite
 * at their school — that is the whole security model in db/05_auth.sql. The
 * owner's account, by design, answers to nobody at a school (a platform-wide
 * assignment), so there is no office for it either. Before this the only
 * path was tools/bootstrap.mjs --owner or a hand-written SQL script pasted
 * into the Supabase editor — both correct, both slow, and both done under
 * the exact pressure ("I'm locked out right now") that makes a mistake
 * likeliest.
 *
 * OWNER_RECOVERY_SECRET is a SEPARATE secret from SESSION_SECRET, unset by
 * default (this route refuses until it is set) — set once, on Render, known
 * only to the operator, never passed through this codebase's chat history or
 * committed anywhere. Leaking it is not "create an account with any
 * privilege": owner_recovery_issue() (db/18) will only ever refresh a code
 * for an account that ALREADY holds a platform-wide superadmin assignment.
 * It cannot create that assignment or touch any other account.
 *
 * Only this route may call that function (db/204): it runs with nobody signed
 * in, in a transaction this route has marked (app.owner_recovery, for that
 * transaction alone). And wrong keys are limited per address (RECOVER_RATE).
 * The right key is always answered, as a right code always signs in
 * (signin-api.mjs): nobody else's tries keep the owner out on the day he needs
 * it. An address that can't be trusted (limitAddress()) has no bucket.
 */
import { timingSafeEqual, createHash } from "node:crypto";
import { newMagicCode, withPrincipal } from "../auth/auth.mjs";
import { RateLimit, limitAddress, rateLimited } from "../public/public-api.mjs";
/** @import { RouteDeps, ExactHandler } from "../api-types.mjs" */

// Comparing two strings of different lengths throws from timingSafeEqual
// rather than differing only in timing, which leaks the length and defeats
// the point of using it. Hashing both sides first makes every comparison the
// same fixed length, so a wrong-length guess and a right-length wrong guess
// look identical from outside.
const sha256 = (/** @type {unknown} */ s) => createHash("sha256").update(String(s)).digest();
const secretsMatch = (/** @type {unknown} */ given, /** @type {string | undefined} */ expected) => !!expected && timingSafeEqual(sha256(given ?? ""), sha256(expected));

const err = (/** @type {string} */ code, /** @type {number} */ status) => Object.assign(new Error(code), { status, code });

/** Wrong keys, one person typing a long secret on a phone: ten at once, then one every twelve seconds. */
export const RECOVER_RATE = Object.freeze({ perMinute: 5, burst: 10 });

/** POST /api/auth/owner/recover { email }, header x-owner-recovery-secret. */
/**
 * @param {RouteDeps & { trustProxyHops?: number, now?: () => number, production?: boolean }} deps
 * @returns {{ recover: ExactHandler }}
 */
export function ownerRecoveryRoutes({ pool, secret, trustProxyHops = 0, now = Date.now, production = process.env.NODE_ENV === "production" }) {
  const byAddress = new RateLimit(now, RECOVER_RATE);
  return {
    recover: async (body, req) => {
      const configured = process.env.OWNER_RECOVERY_SECRET;
      const email = (body?.email || "").trim();
      const given = req?.headers?.["x-owner-recovery-secret"];
      const at = new Date().toISOString();

      if (!configured) throw err("recovery_not_configured", 501);
      if (!secretsMatch(given, configured)) {
        const address = limitAddress(req, trustProxyHops, production);
        if (address !== null && byAddress.take(address)) throw rateLimited();
        // These lines are the only record an attempt happened, for the
        // operator's own server logs: the time and the outcome. Neither the
        // secret nor the email is logged (INCIDENTS_AND_BREACHES §9.1, D24);
        // the owner knows his own address.
        console.error(`owner/recover ${at} refused: wrong recovery secret`);
        throw err("not_permitted", 403);
      }
      if (!email) throw err("email_required", 400);

      const { raw, hash, expiresInSec } = newMagicCode(secret, 24 * 60 * 60);
      const client = await pool.connect();
      let r;
      try {
        // Nobody signed in, and the mark: what owner_recovery_issue() asks for (db/204).
        r = await withPrincipal(client, null, async (c) => {
          await c.query(`select set_config('app.owner_recovery', 'on', true)`);
          return (await c.query(`select * from owner_recovery_issue($1, $2, $3)`, [email, hash, expiresInSec])).rows[0];
        });
      } finally {
        client.release();
      }
      if (!r?.ok) {
        console.error(`owner/recover ${at} refused: ${r?.reason || "no_result"} (email matched the owner: false)`);
        throw err(r?.reason || "not_owner", 404);
      }
      console.error(`owner/recover ${at} issued a code (email matched the owner: true)`);
      // The one moment this code exists in readable form — same rule as
      // every other login code in this codebase.
      return { code: raw, expiresAt: r.expires_at };
    },
  };
}
