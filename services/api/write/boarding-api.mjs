/**
 * SCRBRD — the boarding house, slice 1 (docs/design/BOARDING_HOUSE.md, db/233).
 *
 * A school's office writes down its houses and which boys board in each, and
 * prints a day sheet for each house. A family reads the one line about its own
 * boy. Every route calls one db/233 function as the caller; the function decides
 * who, asks whether boarding is on at that school, and logs the office's reads.
 *
 * A refusal is one word from the database and its sentence here. Nothing here
 * says a boy boards to anyone the function would not have told.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** @type {Record<string, [number, string]>} */
export const BOARDING_REFUSALS = {
  not_permitted:           [403, "Only the school office keeps the boarding houses."],
  name_required:           [422, "Give the house a name of 2 to 60 letters."],
  supper_before_breakfast: [422, "Supper has to be later than breakfast."],
  already_a_house:         [409, "There is already a house with that name."],
  boys_in_house:           [409, "Boys still board there. Move them or end their places first."],
  player_unknown:          [422, "Choose the boy from your school's list."],
  has_left:                [409, "He has left the school."],
  no_such_house:           [422, "Choose one of your houses."],
  kind_unknown:            [422, "Say whether he boards full or weekly."],
  from_required:           [422, "Give the day he boards from."],
  day_required:            [422, "Give the day he stops boarding."],
  day_too_far:             [422, "That day is too far away. Check the year."],
  stops_before_he_starts:  [422, "The day he stops has to be after the day he starts. If he never boarded there, use \"He never boarded there\"."],
  overlaps:                [409, "He is already down for a house in those days. Put that one right instead."],
  already_there:           [409, "He is already down for that house."],
  already_ended:           [409, "That place has already ended. Put it right if the day is wrong."],
  nothing_changed:         [422, "Nothing is different yet."],
  no_rows:                 [422, "There are no boys to check."],
  too_many_rows:           [422, "At most 400 boys at a time."],
  twice_in_list:           [422, "He is in this list twice."],
};
const words = (/** @type {string} */ code) => BOARDING_REFUSALS[code]?.[1] ?? "That could not be saved.";

/** @param {string} code @param {number} [status] */
const refuse = (code, status) => Object.assign(new Error(code), { status: status ?? BOARDING_REFUSALS[code]?.[0] ?? 400, detail: words(code) });

/** @param {any} v @param {string} code */
const uuid = (v, code) => { if (!UUID.test(String(v ?? ""))) throw refuse(code, 422); return String(v); };
/** A real calendar day, or a refusal. @param {any} v @param {string} code */
const day = (v, code) => {
  const s = String(v ?? "");
  const t = DAY.test(s) ? new Date(`${s}T12:00:00Z`) : null;
  if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== s) throw refuse(code, 422);
  return s;
};
const time = (/** @type {any} */ v) => (TIME.test(String(v ?? "")) ? String(v) : null);

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function boardingRoutes({ pool, secret }) {
  /** @param {(client: any, req: any) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try {
      res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, req)));
    } catch (/** @type {any} */ e) {
      // Two people saving the same boy at once: the second meets the one-open-row index.
      if (e.code === "23505") return void res.status(409).json({ error: "overlaps", detail: "Somebody else saved that a moment ago. Look again." });
      const own = typeof e.status === "number" && !e.severity;
      const status = e.code === "42501" ? 403 : own ? e.status : 500;
      // A database error's own words can hold a boy's row: a bare code only.
      res.status(status).json({ error: status === 403 ? "not_permitted" : own ? e.message : "error", ...(own && e.detail ? { detail: e.detail } : {}) });
    }
  };
  /** One function that answers (ok, reason[, id]). */
  const act = async (/** @type {any} */ client, /** @type {string} */ sql, /** @type {any[]} */ args) => {
    const { rows: [r] } = await client.query(sql, args);
    if (!r?.ok) throw refuse(r?.reason ?? "not_permitted");
    return { ok: true, ...(r.id ? { id: r.id } : {}) };
  };
  const idOf = (/** @type {any} */ req) => uuid(req.params?.id, "not_permitted");
  const clean = (/** @type {any} */ b) => ({ house: uuid(b.houseId, "no_such_house"), kind: String(b.kind ?? ""), from: day(b.from, "from_required") });

  return {
    // GET /api/boarding/schools/:id
    list: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select boarding_list($1) as list`, [idOf(req)]);
      if (!r?.list) throw refuse("not_permitted");
      return r.list;
    }),

    // GET /api/boarding/schools/:id/sheet?day=YYYY-MM-DD
    sheet: handle(async (client, req) => {
      const school = idOf(req), on = day(req.query?.day, "day_required");
      const { rows: [may] } = await client.query(`select boarding_list($1) is not null as ok`, [school]);
      if (!may?.ok) throw refuse("not_permitted");
      const { rows } = await client.query(
        `select house_id as "houseId", house, player_id as "playerId", name, kind, match_id as "matchId", side, opponent, ground,
                starts_at as "startsAt", bus, leaves_at as "leavesAt", back_at as "backAt",
                early_breakfast as "early", late_supper as "late"
           from boarding_sheet($1, $2::date)`, [school, on]);
      return { day: on, rows };
    }),

    // POST /api/boarding/houses            { schoolId, name, breakfast, supper }
    // POST /api/boarding/houses/:id        the same, put right
    houseAdd: handle(async (client, req) => {
      const b = req.body ?? {};
      return act(client, `select * from boarding_house_save(null, $1, $2, $3::time, $4::time)`,
        [uuid(b.schoolId, "not_permitted"), String(b.name ?? ""), time(b.breakfast), time(b.supper)]);
    }),
    houseSave: handle(async (client, req) => {
      const b = req.body ?? {};
      return act(client, `select * from boarding_house_save($1, null, $2, $3::time, $4::time)`,
        [idOf(req), String(b.name ?? ""), time(b.breakfast), time(b.supper)]);
    }),
    houseClose: handle(async (client, req) => act(client, `select * from boarding_house_close($1)`, [idOf(req)])),

    // POST /api/boarding/boarders          { playerId, houseId, kind, from }
    add: handle(async (client, req) => {
      const b = req.body ?? {}, c = clean(b);
      return act(client, `select * from boarder_set($1, $2, $3, $4::date)`, [uuid(b.playerId, "player_unknown"), c.house, c.kind, c.from]);
    }),
    // POST /api/boarding/boarders/:id/end  { on }
    end: handle(async (client, req) => act(client, `select * from boarder_end($1, $2::date)`, [idOf(req), day(req.body?.on, "day_required")])),
    // POST /api/boarding/boarders/:id/put-right   { houseId, kind, from, until }
    putRight: handle(async (client, req) => {
      const b = req.body ?? {}, c = clean(b);
      return act(client, `select * from boarder_put_right($1, $2, $3, $4::date, $5::date)`,
        [idOf(req), c.house, c.kind, c.from, b.until ? day(b.until, "day_required") : null]);
    }),
    // POST /api/boarding/boarders/:id/never
    never: handle(async (client, req) => act(client, `select * from boarder_withdraw($1)`, [idOf(req)])),

    // POST /api/boarding/schools/:id/upload   { rows: [{ line, playerId, house, kind, from }], commit }
    upload: handle(async (client, req) => {
      const b = req.body ?? {};
      if (!Array.isArray(b.rows)) throw refuse("no_rows");
      const rows = b.rows.map((/** @type {any} */ r) => ({ line: r?.line, player_id: String(r?.playerId ?? ""), house: String(r?.house ?? ""),
        kind: String(r?.kind ?? ""), from: String(r?.from ?? "") }));
      const { rows: out } = await client.query(`select line, ok, problem, detail, note from boarder_upload($1, $2::jsonb, $3)`,
        [idOf(req), JSON.stringify(rows), b.commit === true]);
      if (out.length === 1 && out[0].line === 0) throw refuse(out[0].problem);
      const bad = out.filter((/** @type {any} */ r) => !r.ok).length;
      return { committed: b.commit === true && bad === 0, bad, rows: out.map((/** @type {any} */ r) => ({ line: r.line, ok: r.ok, note: r.note,
        problem: r.problem ? words(r.problem) : null })) };
    }),

    // GET /api/boarding/mine — a family's own boys, and a boy himself.
    mine: handle(async (client) => {
      const { rows } = await client.query(
        `select player_id as "playerId", house, kind, valid_from::text as "from", valid_until::text as "until", self from my_boarding()`);
      return { rows };
    }),
  };
}
