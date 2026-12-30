/**
 * SCRBRD — a player says how he bats and bowls (db/261).
 *
 *   GET  /api/players/:id/hand   player_hand()      the three facts, who set them and when, and may this reader say
 *   POST /api/players/:id/hand   player_hand_say()  { what: "bat" | "arm" | "bowl", to, seen: { bat, arm, bowl } }
 *
 * Who may is the database's answer: the boy himself; a parent where he has no sign-in of his own. A boy the caller may
 * not touch is 404, as one who is not there. `seen` is what was on the screen: where that has moved since, the answer
 * is 409 `moved` with what it is now, and nothing is written. Every answer carries the facts as they stand. Nothing
 * else in the body is read.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, ApiRequest, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
/** One of the letters it can be, or null: the database reads no more of what was sent. @param {unknown} v */
const word = (v) => (typeof v === "string" && v.length <= 8 ? v : null);
/** @type {Record<string, number>} */
const STATUS = { moved: 409, own_sign_in: 403, not_found: 404, bad_answer: 422 };

/** @param {any} client  @param {string} id */
const handOf = async (client, id) => (await client.query(
  `select bat, arm, bowl, bat_by as "batBy", bat_on as "batOn", bowl_by as "bowlBy", bowl_on as "bowlOn", may, why_not as "whyNot" from player_hand($1)`, [id])).rows[0] ?? null;

/** @param {RouteDeps} deps @returns {{ read: Handler, say: Handler }} */
export function ownHandRoutes({ pool, secret }) {
  /** @param {(client: any, id: string, req: ApiRequest) => Promise<{ status?: number, body: unknown }>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try {
      const id = String(req.params.id);
      if (!UUID.test(id)) throw err("not_found", 404);
      const { status = 200, body } = await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, id, req));
      res.status(status).json(body);
    } catch (/** @type {any} */ e) {
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };
  return {
    read: handle(async (client, id) => {
      const hand = await handOf(client, id);
      if (!hand) throw err("not_found", 404);
      return { body: hand };
    }),
    say: handle(async (client, id, req) => {
      const b = req.body || {}, s = b.seen || {};
      const { rows: [r] } = await client.query(`select player_hand_say($1, $2, $3, $4::jsonb) as code`,
        [id, word(b.what), word(b.to), JSON.stringify({ bat: word(s.bat), arm: word(s.arm), bowl: word(s.bowl) })]);
      if (r.code === "done") return { body: { ok: true, hand: await handOf(client, id) } };
      if (r.code === "not_found" || !STATUS[r.code]) throw err(r.code === "not_found" ? r.code : "error", STATUS[r.code] ?? 500);
      return { status: STATUS[r.code], body: { error: r.code, hand: await handOf(client, id) } };
    }),
  };
}
