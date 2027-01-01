/**
 * SCRBRD — a boy's fitness tests, written (db/268).
 *
 *   POST /api/players/:id/fitness-tests      { kind, side?: "left" | "right", value, on? }   fitness_test_record()
 *   POST /api/fitness-tests/:id/correct      { value } or { takeBack: true }                 fitness_test_correct()
 *
 * Who may is the database's answer, as is every limit: the physio and the fitness coach, for a boy of theirs whose yes
 * stands and who is fit. Each answer carries the figure that stands. The same figure sent twice is done, once; a different
 * one on top of it is 409 `already_down` with what is there, and is put right by the second door, so both are kept.
 * Nothing else in the body is read: there is no room for a remark.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, ApiRequest, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
/** A refusal's status; anything not named here is a figure to put right in the box: 422 with the word. @type {Record<string, number>} */
const STATUS = {
  not_signed_in: 401, not_permitted: 403, second_step_needed: 403, not_under_support: 403, switched_off: 403,
  no_yes: 409, he_is_out: 409, record_joined: 409, already_down: 409, already_changed: 409,
};
/** @param {unknown} v */
const word = (v) => (typeof v === "string" && /^[a-z0-9_]{1,30}$/.test(v) ? v : null);
/** A figure as it was typed, or null: never text, and never more than a figure. @param {unknown} v */
const figure = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** @param {RouteDeps} deps @returns {{ record: Handler, correct: Handler }} */
export function fitnessRoutes({ pool, secret }) {
  /** @param {(client: any, id: string, body: any) => Promise<any>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try {
      const id = String(req.params.id);
      if (!UUID.test(id)) throw err("not_permitted", 403);
      const r = await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, id, req.body || {}));
      const stands = { id: r?.test_id ?? null, value: r?.value == null ? null : Number(r.value) };
      if (r?.ok) return void res.status(200).json({ ok: true, ...stands });
      const code = r?.reason || "error";
      res.status(STATUS[code] ?? (r?.reason ? 422 : 500)).json({ error: code, ...(stands.id ? { stands } : {}) });
    } catch (/** @type {any} */ e) {
      const status = e.code === "42501" ? 403 : e.code === "23514" || e.code === "23505" ? 409 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : status === 409 ? "already_changed" : (e.message || "error") });
    }
  };
  return {
    record: handle(async (client, id, b) => {
      if (b.on != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.on))) throw err("bad_request");
      if (b.side != null && b.side !== "left" && b.side !== "right") throw err("wrong_side", 422);
      return (await client.query("select ok, reason, test_id, value from fitness_test_record($1, $2, $3, $4, $5::date)",
        [id, word(b.kind), b.side ?? null, figure(b.value), b.on ?? null])).rows[0];
    }),
    correct: handle(async (client, id, b) => {
      // Taking one back is said in so many words: a figure that did not arrive never does it.
      const value = b.takeBack === true ? null : figure(b.value);
      if (value == null && b.takeBack !== true) throw err("out_of_range", 422);
      return (await client.query("select ok, reason, test_id, value from fitness_test_correct($1, $2)", [id, value])).rows[0];
    }),
  };
}
