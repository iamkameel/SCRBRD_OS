/**
 * SCRBRD: the sides a school fields (db/242).
 *
 *   GET  /api/schools/:id/sides          the keeper's list: each side, how many boys, who coaches it, retired or not
 *   POST /api/schools/:id/sides          { codes: string[] } adds several, all or none; one retired comes back
 *   POST /api/schools/:id/sides/retire   { code } refused `side_in_use`, with what stands on it
 *
 * The office's, the director of sport's and the principal's; the database
 * decides (school_side_keeper()). The list decides nothing: no route here is
 * asked before a boy, a coach or a fixture is given a side.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, Handler } from "../api-types.mjs" */

/** @type {Record<string, number>} */
export const SIDE_STATUS = { not_permitted: 403, no_such_side: 404, side_required: 422, side_not_offered: 422, side_in_use: 409 };

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function schoolSideRoutes({ pool, secret }) {
  const no = (/** @type {any} */ res, /** @type {string} */ why, /** @type {any} */ detail = undefined) => res.status(SIDE_STATUS[why] ?? 422).json({ error: why, ...(detail ? { detail } : {}) });
  const fail = (/** @type {any} */ res, /** @type {any} */ e) => {
    const status = e.code === "42501" ? 403 : (e.status || 500);
    res.status(status).json({ error: e.code === "42501" ? "not_permitted" : status >= 500 ? "error" : (e.message || "error") });
  };
  const one = (/** @type {any} */ req, /** @type {string} */ text, /** @type {any[]} */ params) => runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(text, params)).rows);
  return {
    list: async (req, res) => {
      try {
        const { may, rows } = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const ok = (await client.query(`select school_side_keeper($1::uuid) as may`, [req.params.id])).rows[0]?.may === true;
          return { may: ok, rows: ok ? (await client.query(`select team_code, boys, coaches, next_on::text as next_on, added_at, added_by, retired_at, retired_by from school_side_list($1::uuid)`, [req.params.id])).rows : [] };
        });
        // Not his to keep is an answer, not an error: his screen draws the codes on the roster, as before.
        res.json({ may, rows: rows.map((r) => ({ code: r.team_code, boys: r.boys, coaches: r.coaches, nextOn: r.next_on, addedAt: r.added_at, addedBy: r.added_by, retiredAt: r.retired_at, retiredBy: r.retired_by })) });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },
    add: async (req, res) => {
      const codes = Array.isArray(req.body?.codes) ? req.body.codes.slice(0, 101).map(String) : [];
      try {
        const [r] = await one(req, `select * from school_side_add($1::uuid, $2::text[])`, [req.params.id, codes]);
        if (!r?.ok) return no(res, r?.reason ?? "not_permitted");
        res.json({ added: r.added });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },
    retire: async (req, res) => {
      try {
        const [r] = await one(req, `select ok, reason, boys, people, fixtures from school_side_retire($1::uuid, $2)`, [req.params.id, String(req.body?.code ?? "")]);
        if (!r?.ok) return no(res, r?.reason ?? "not_permitted", r?.reason === "side_in_use" ? { boys: r.boys, people: r.people, fixtures: r.fixtures } : undefined);
        res.json({ retired: String(req.body.code) });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },
  };
}
