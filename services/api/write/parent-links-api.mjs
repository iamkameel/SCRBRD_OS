/**
 * SCRBRD — parent links and the office (db/216).
 *
 *   GET  /api/players/:id/parent-links-note    what a person linking a parent
 *        reads first: whether his parents are linked by the office only, who
 *        set that and when, and the last day a link to him ended. Never why.
 *   POST /api/players/:id/parent-links-mark { on }   set or end the mark.
 *   GET  /api/parent-links/:school?to=YYYY-MM-DD     the seven days to a date.
 *   POST /api/parent-links/:school/read { to, made, ended }
 *        "I have read these": the ids the screen showed.
 *
 * Every decision is a db/216 function's, under the caller's identity. A caller
 * who may not know of the mark is answered as for a boy who is not there: the
 * same status and the same words.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { familyRegisterFail as fail } from "./family-register-api.mjs";
/** @import { RouteDeps, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const err = (/** @type {string} */ code, status = 400, /** @type {string | undefined} */ detail = undefined) =>
  Object.assign(new Error(code), { status, detail });

/** One answer for "not yours", "not there" and "his own parent asking". */
const notFound = () => err("not_found", 404, "There is nothing here for you.");

/** @type {Record<string, [number, string]>} */
const REFUSALS = {
  already_marked:  [409, "He is already marked. Nothing was changed."],
  not_marked:      [409, "He is not marked now. Nothing was changed."],
  not_permitted:   [403, "The principal or the safeguarding officer reads these. The office can see them, not sign them."],
  nothing_to_read: [409, "There is nothing here for you to sign. A link you made or ended yourself is read by somebody else."],
};
const refuse = (/** @type {string} */ code) => { const [status, words] = REFUSALS[code] ?? [422, "That could not be done."]; return err(code, status, words); };

/** @param {any} req */
const idOf = (req) => { const id = String(req.params?.id ?? ""); if (!UUID.test(id)) throw notFound(); return id; };
/** @param {unknown} v */
const dayOf = (v) => {
  if (v == null || v === "") return null;
  if (!DAY.test(String(v))) throw err("bad_request");
  return String(v);
};
/** @param {unknown} v */
const idsOf = (v) => (Array.isArray(v) ? v.map(String).filter((x) => UUID.test(x)).slice(0, 2000) : []);

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function parentLinksRoutes({ pool, secret }) {
  /** @param {(client: any, req: any) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try {
      res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, req)));
    } catch (/** @type {any} */ e) { fail(res, e); }
  };
  return {
    note: handle(async (client, req) => {
      const { rows: [n] } = await client.query(
        `select office_only, set_on::text as set_on, set_by_name, ended_on::text as ended_on, may_set from guardian_link_note($1)`, [idOf(req)]);
      if (!n) throw notFound();
      return { officeOnly: n.office_only, setOn: n.set_on, setBy: n.set_by_name, endedOn: n.ended_on, maySet: n.may_set };
    }),

    mark: handle(async (client, req) => {
      const id = idOf(req);
      if (typeof req.body?.on !== "boolean") throw err("bad_request");
      const { rows: [r] } = await client.query(`select ok, reason from ${req.body.on ? "guardian_link_mark_set" : "guardian_link_mark_end"}($1)`, [id]);
      if (!r?.ok) throw r?.reason === "not_permitted" || !r ? notFound() : refuse(r.reason);
      return { ok: true, officeOnly: req.body.on };
    }),

    week: handle(async (client, req) => {
      const school = idOf(req), to = dayOf(req.query?.to);
      const { rows: [w] } = await client.query(
        `select w.may_sign, least(coalesce($2::date, sa_today()), sa_today())::text as to_on,
                (least(coalesce($2::date, sa_today()), sa_today()) - 6)::text as from_on
           from guardian_links_waiting($1) w`, [school, to]);
      if (!w) throw notFound();
      const { rows } = await client.query(
        `select what, link_id, happened_at, player_name, team_code, parent_name, address, door, by_name, yours, read_by_name, read_at
           from guardian_links_week($1, $2::date)`, [school, to]);
      return { from: w.from_on, to: w.to_on, maySign: w.may_sign === true, rows: rows.map((/** @type {any} */ r) => ({
        what: r.what, id: r.link_id, at: r.happened_at, player: r.player_name, team: r.team_code, parent: r.parent_name, address: r.address,
        door: r.door, by: r.by_name, yours: r.yours, readBy: r.read_by_name, readAt: r.read_at })) };
    }),

    read: handle(async (client, req) => {
      const b = req.body || {};
      const { rows: [r] } = await client.query(`select ok, reason from guardian_links_read($1, $2::date, $3::uuid[], $4::uuid[])`,
        [idOf(req), dayOf(b.to), idsOf(b.made), idsOf(b.ended)]);
      if (!r?.ok) throw refuse(r?.reason ?? "not_permitted");
      return { ok: true };
    }),
  };
}
