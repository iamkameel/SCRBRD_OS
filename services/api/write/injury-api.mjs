/**
 * SCRBRD — the physio's injury record and its reviews (GA-I19 slice A, db/111).
 *
 * WHAT THIS FILE DECIDES: nothing. Each route calls one SECURITY DEFINER
 * function under the caller's own identity, and the function decides: that
 * she holds medical.write over the boy, that the Injuries module is on for
 * her at his school, that she is not his family (Q6), that she is not under a
 * support session or a pad's credential, and every rule of the record — a
 * next review named on every review that does not clear him (Q10), a cleared
 * injury never reopened. A refusal is a word the screen shows, not a 500.
 *
 * There is NO health-consent gate here (D6, Q2): an injury record stands
 * under the guardian-link consent, as the information officer confirmed.
 *
 *   POST /api/injuries
 *     { playerId, injuryType, severity, dateInjured, restricted?, rtwDate?,
 *       nextReviewOn, emergencyServices?, notes?, recursInjuryId? }
 *     → { ok: true, id }
 *   POST /api/injuries/:id/reviews
 *     { phaseAfter, restrictedAfter?, rtwDateAfter?, nextReviewOn?, note? }
 *     → { ok: true, id }
 *
 * HURT, OFF THE FIELD (db/226). The coach's, the assistant coach's (db/235) or
 * the team manager's word from the match, and how it ends. `hurtId` on POST /api/injuries is the one this
 * injury is recorded from, and ends it in the same transaction.
 *
 *   POST /api/matches/:id/hurt
 *     { key, playerId, word: "off" | "back_on" | "mistake", heldMs }
 *     → { ok: true, id, medicalHere }
 *   POST /api/hurt/:id/end
 *     { how: "nothing" | "parents_spoken" } → { ok: true }
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler, CaughtError } from "../api-types.mjs" */

const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });

/**
 * The functions' refusals, by HTTP status. Anything not named here is a rule
 * of the record the physio can correct in the form: 422 with the word.
 * @type {Record<string, number>}
 */
const STATUS = {
  not_signed_in: 401,
  not_permitted: 403, second_step_needed: 403, not_under_support: 403, module_off: 403,
  no_such_player: 404, no_such_injury: 404,
  no_such_record: 404, medical_ends_it: 409,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @param {ApiResponse} res @param {CaughtError} e */
const fail = (res, e) => {
  // A malformed uuid or date reaches Postgres as a cast error.
  if (e.code === "22P02" || e.code === "22007" || e.code === "22008") return res.status(400).json({ error: "bad_request" });
  if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
  res.status(e.status || 500).json({ error: e.message || "error" });
};

/** @param {unknown} v */
const text = (v) => (v == null || String(v).trim() === "" ? null : String(v).trim());
/** A calendar date, or null when absent; anything else is refused by name. @param {unknown} v @param {string} code */
const day = (v, code) => {
  const s = text(v);
  if (s == null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw err(code);
  return s;
};
/** true, false, or null when absent. @param {unknown} v @param {string} code */
const flag = (v, code) => {
  if (v == null) return null;
  if (typeof v !== "boolean") throw err(code);
  return v;
};

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function injuryRoutes({ pool, secret }) {
  /**
   * One function call under the caller's identity; its (ok, reason, id) row
   * becomes the answer.
   * `then` runs in the same transaction, once the function has said yes.
   * @param {ApiRequest} req @param {ApiResponse} res @param {string} sql @param {unknown[]} params
   * @param {(client: any, id: string) => Promise<unknown>} [then]
   */
  const call = async (req, res, sql, params, then) => {
    const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
      const { rows: [r] } = await client.query(sql, params);
      if (r?.ok && then) await then(client, r.id);
      return r;
    });
    if (!out?.ok) {
      const reason = out?.reason || "refused";
      return res.status(STATUS[reason] ?? 422).json({ error: reason });
    }
    res.json({ ok: true, id: out.id });
  };

  return {
    // POST /api/injuries — the physio records an injury, and its first review.
    record: async (/** @type {ApiRequest} */ req, /** @type {ApiResponse} */ res) => {
      try {
        const b = req.body || {};
        const playerId = text(b.playerId);
        if (!playerId) throw err("player_required");
        const hurtId = text(b.hurtId);
        if (hurtId && !UUID.test(hurtId)) throw err("bad_request");
        await call(req, res,
          `select ok, reason, injury_id as id
             from injury_record($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [playerId, text(b.injuryType), text(b.severity), day(b.dateInjured, "date_injured_invalid"),
           flag(b.restricted, "restricted_invalid"), day(b.rtwDate, "rtw_date_invalid"),
           day(b.nextReviewOn, "next_review_on_invalid"), flag(b.emergencyServices, "emergency_services_invalid"),
           text(b.notes), text(b.recursInjuryId)],
          // The injury is recorded whether or not somebody else has just closed it.
          hurtId ? (client, id) => client.query(`select hurt_off_end($1, 'injury', $2)`, [hurtId, id]) : undefined);
      } catch (/** @type {any} */ e) { fail(res, e); }
    },

    // POST /api/injuries/:id/reviews — a later look at an open injury.
    review: async (/** @type {ApiRequest} */ req, /** @type {ApiResponse} */ res) => {
      try {
        const b = req.body || {};
        await call(req, res,
          `select ok, reason, review_id as id
             from injury_review_record($1, $2, $3, $4, $5, $6)`,
          [req.params.id, text(b.phaseAfter), flag(b.restrictedAfter, "restricted_invalid"),
           day(b.rtwDateAfter, "rtw_date_invalid"), day(b.nextReviewOn, "next_review_on_invalid"), text(b.note)]);
      } catch (/** @type {any} */ e) { fail(res, e); }
    },

    // POST /api/matches/:id/hurt — a boy came off hurt, went back on, or was not hurt at all.
    //   `key` is made on the phone, so a resend is one record; `heldMs` is how long ago it happened.
    hurtSay: async (/** @type {ApiRequest} */ req, /** @type {ApiResponse} */ res) => {
      try {
        const b = req.body || {};
        if (![b.key, b.playerId, req.params.id].every((v) => UUID.test(String(v ?? "")))) throw err("bad_request");
        const held = Number.isFinite(b.heldMs) ? Math.min(Math.max(0, Math.round(b.heldMs)), 7 * 86400000) : 0;
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          // db/239: "off again" is a step of its own, kept with the time it was said.
          await client.query("select set_config('app.hurt_held_ms', $1, true)", [String(held)]);
          return (await client.query(`select code, hurt_id, medical_here from hurt_off_say($1, $2, $3, $4, $5)`,
            [b.key, req.params.id, b.playerId, text(b.word), held])).rows[0];
        });
        if (r.code !== "done" && r.code !== "already") return res.status(STATUS[r.code] ?? 422).json({ error: r.code });
        res.json({ ok: true, id: r.hurt_id, medicalHere: r.medical_here });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },

    // POST /api/hurt/:id/end — nothing to record (medical), or his parents spoken to (no medical staff at the school).
    hurtEnd: async (/** @type {ApiRequest} */ req, /** @type {ApiResponse} */ res) => {
      try {
        const how = text(req.body?.how);
        if (how !== "nothing" && how !== "parents_spoken") throw err("how_invalid");
        const code = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
          (await client.query(`select hurt_off_end($1, $2) as code`, [req.params.id, how])).rows[0].code);
        if (code !== "done" && code !== "already") return res.status(STATUS[code] ?? 422).json({ error: code });
        res.json({ ok: true });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },
  };
}
