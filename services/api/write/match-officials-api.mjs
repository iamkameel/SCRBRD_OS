/**
 * SCRBRD — umpires and a scorer on a match, one at a time, and a school's own
 * umpires (db/222; Kameel, 25 Dec 2026).
 *
 *   GET  /api/matches/:id/officials/sheet   match_officials_sheet()   — who is down, and who could be
 *   POST /api/matches/:id/officials/add     match_official_add()      { duty, from, id?, name? }
 *   POST /api/duties/:id/take-off           match_official_take_off()
 *   POST /api/schools/:id/umpires           school_official_save()    { name, email?, phone?, adult }
 *   POST /api/school-umpires/:id            school_official_save()    { name, email?, phone? }
 *   POST /api/school-umpires/:id/retire     school_official_retire()
 *
 * Nothing is decided here: who may, and every rule, is the database's answer,
 * returned as a reason the screen puts in words. POST /matches/:id/officials
 * (events-api.mjs) still replaces a whole sheet; no screen sends it.
 *
 * Not module-gated here: a person can always be taken off. match_official_add()
 * refuses officials_off itself.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */

/** @type {Record<string, number>} */
const STATUS = {
  not_permitted: 403, not_yourself: 403, officials_off: 409, match_over: 409, already_down: 409, scorer_and_umpire: 409,
  not_at_present: 409,   // db/251: he can't be given work here now
  not_on_this_match: 409,
  already_registered: 409, still_down: 409, no_such_official: 404, official_not_active: 422, address_not_usable: 422,
};
const text = (/** @type {unknown} */ v) => (typeof v === "string" ? v.slice(0, 400) : null);

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function matchOfficialsRoutes({ pool, secret }) {
  /**
   * @param {string} sql @param {(req: ApiRequest) => unknown[]} params
   * @returns {Handler}
   */
  const verdict = (sql, params) => async (req, res) => {
    try {
      const row = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(sql, params(req))).rows[0]);
      if (!row?.ok) return void res.status(STATUS[row?.reason] ?? 400).json({ error: row?.reason ?? "refused" });
      const { reason: _reason, ...said } = row;
      res.json(said);
    } catch (/** @type {any} */ e) {   // pg's carry a SQLSTATE, the token check's an HTTP status
      fail(res, e);
    }
  };
  const fail = (/** @type {ApiResponse} */ res, /** @type {any} */ e) => {
    if (e.code === "22P02") return void res.status(400).json({ error: "bad_request" });
    // Two people at once: a unique index refused the second.
    if (e.code === "23505") return void res.status(409).json({ error: "already_down" });
    res.status(e.code === "42501" ? 403 : (e.status || 500)).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
  };
  return {
    sheet: async (req, res) => {
      try {
        const sheet = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
          (await client.query("select match_officials_sheet($1) as sheet", [req.params.id])).rows[0]?.sheet ?? null);
        if (!sheet) return void res.status(403).json({ error: "not_permitted" });
        res.json(sheet);
      } catch (/** @type {any} */ e) { fail(res, e); }
    },
    add: verdict("select ok, reason, duty_id as \"dutyId\", linked from match_official_add($1, $2, $3, $4, $5)",
      (req) => [req.params.id, text(req.body?.duty), text(req.body?.from), text(req.body?.id), text(req.body?.name)]),
    takeOff: verdict("select ok, reason from match_official_take_off($1)", (req) => [req.params.id]),
    register: verdict("select ok, reason, id from school_official_save(null, $1, $2, $3, $4, $5)",
      (req) => [req.params.id, text(req.body?.name), text(req.body?.email), text(req.body?.phone), req.body?.adult === true]),
    correct: verdict("select ok, reason, id from school_official_save($1, null, $2, $3, $4, null)",
      (req) => [req.params.id, text(req.body?.name), text(req.body?.email), text(req.body?.phone)]),
    retire: verdict("select ok, reason from school_official_retire($1)", (req) => [req.params.id]),
  };
}
