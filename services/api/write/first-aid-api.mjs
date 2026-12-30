/**
 * SCRBRD — a first-aider for one match (db/239; docs/design/FIRST_AIDER.md, slice 1).
 *
 *   GET  /api/first-aid/mine                 my_first_aid()            what the caller himself is down for
 *   GET  /api/matches/:id/first-aid          first_aid_sheet()         his screen, inside his hours; 403 in one word otherwise
 *   POST /api/matches/:id/first-aid          first_aid_say()           { key, playerId, word, heldMs }
 *   POST /api/first-aid/steps/:id/take-back  first_aid_take_back()     { heldMs }
 *   POST /api/first-aiders/:id/understood    first_aid_understood()
 *   POST /api/first-aiders/:id/take-off      first_aider_take_off()
 *   POST /api/first-aiders/:id/put-right    first_aider_put_right()   the safeguarding officer's: he may be put on again
 *   GET  /api/matches/:id/first-aiders       first_aiders_sheet()      who is down, to whoever puts one on; and how SCRBRD reminds each (db/243)
 *   POST /api/matches/:id/first-aiders       first_aider_put_on()      { schoolId, name, email, adult, day?, reference?, issued?, expires?, seen? }
 *                                            day: first_aider_put_on_day(), every match of the school's that day (db/254)
 *   GET  /api/matches/:id/first-aider-here   first_aiders_here()       who it is, by name, to whoever picks a side of that school's in it
 *   GET  /api/schools/:id/first-aid-page     first_aid_page()          the safeguarding officer's page
 *   POST /api/schools/:id/first-aid-page     first_aid_page_answer()   { season, version, agree, sentence? }
 *
 * Nothing is decided here: who may, and every rule, is the database's answer, returned as a word the screen puts in
 * words. A tap carries how long ago it was, so the time is ours whatever the phone's clock reads, and a key made on the
 * phone, so a resend is one step.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
const text = (/** @type {unknown} */ v) => (typeof v === "string" ? v.slice(0, 400) : null);
const day = (/** @type {unknown} */ v) => (typeof v === "string" && DAY.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const held = (/** @type {unknown} */ v) => (typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(0, Math.round(v)), 7 * 86400000) : 0);
const id = (/** @type {unknown} */ v) => { const s = String(v ?? ""); if (!UUID.test(s)) throw err("bad_request"); return s; };

/** @type {Record<string, number>} */
const STATUS = {
  not_permitted: 403, cannot: 403, not_yours: 403, already_down: 409, two_down: 409, match_over: 409, page_not_agreed: 409, injuries_off: 409,
  page_changed: 409, nothing_standing: 409, too_late: 409, closed: 409, enough: 409,
};

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function firstAidRoutes({ pool, secret }) {
  /** @param {(client: any, req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, req))); }
    catch (/** @type {any} */ e) {   // pg's carry a SQLSTATE, the token check's an HTTP status
      if (e.code === "22P02") return void res.status(400).json({ error: "bad_request" });
      // Two people putting one on at once: a unique index refused the second.
      if (e.code === "23505") return void res.status(409).json({ error: "already_down" });
      res.status(e.code === "42501" ? 403 : (e.status || 500)).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };
  const said = (/** @type {string} */ code) => { if (code !== "done" && code !== "already") throw err(code, STATUS[code] ?? 422); return code; };
  /** A document one function returns, or 403 in one word. @param {string} sql */
  const doc = (sql) => handle(async (client, req) => {
    const d = (await client.query(sql, [id(req.params.id)])).rows[0]?.d ?? null;
    if (!d) throw err("not_permitted", 403);
    return d;
  });

  return {
    mine: handle(async (client) => ({ rows: (await client.query(
      `select a.id, a.match_id as "matchId", a.school, a.sides, a.starts_at as "startsAt", a.ground, a.opens_at as "opensAt", a.closes_at as "closesAt", a.understood, a.state,
              d.day_id as "dayId", coalesce(d.playing, false) as playing from my_first_aid() a left join my_first_aid_day() d on d.id = a.id`)).rows })),
    here: handle(async (client, req) => ({ rows: (await client.query(`select school_id as "schoolId", name, whole_day as "wholeDay" from first_aiders_here($1)`, [id(req.params.id)])).rows })),
    sheet: doc("select first_aid_sheet($1) as d"),
    say: handle(async (client, req) => {
      const b = req.body || {};
      const r = (await client.query("select code, hurt_id from first_aid_say($1, $2, $3, $4, $5)", [id(b.key), id(req.params.id), id(b.playerId), text(b.word), held(b.heldMs)])).rows[0];
      return { ok: true, already: said(r.code) === "already", id: r.hurt_id };
    }),
    takeBack: handle(async (client, req) => {
      said((await client.query("select first_aid_take_back($1, $2) as code", [id(req.params.id), held(req.body?.heldMs)])).rows[0].code);
      return { ok: true };
    }),
    understood: handle(async (client, req) => {
      if (!(await client.query("select first_aid_understood($1) as ok", [id(req.params.id)])).rows[0].ok) throw err("not_permitted", 403);
      return { ok: true };
    }),
    takeOff: handle(async (client, req) => {
      said((await client.query("select first_aider_take_off($1) as code", [id(req.params.id)])).rows[0].code);
      return { ok: true };
    }),
    putRight: handle(async (client, req) => {
      said((await client.query("select first_aider_put_right($1) as code", [id(req.params.id)])).rows[0].code);
      return { ok: true };
    }),
    // Nobody else's to read, and said as an empty list: the page of a match asks for whoever might be one.
    school: handle(async (client, req) => {
      const match = [id(req.params.id)];
      const parts = (await client.query("select first_aiders_sheet($1) as d", match)).rows[0]?.d ?? [];
      if (!parts.length) return parts;
      const { rows } = await client.query(`select line_id as id, way, why, told_way as "toldWay", told_at as "toldAt" from first_aiders_reminded($1)`, match);
      return parts.map((/** @type {any} */ s) => ({ ...s, down: s.down.map((/** @type {any} */ d) => ({ ...d, reminder: rows.find((/** @type {any} */ r) => r.id === d.id) ?? null })) }));
    }),
    putOn: handle(async (client, req) => {
      const b = req.body || {};
      const r = (await client.query(`select code, line_id from ${b.day === true ? "first_aider_put_on_day" : "first_aider_put_on"}($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id(req.params.id), id(b.schoolId), text(b.name), text(b.email), b.adult === true, text(b.reference), day(b.issued), day(b.expires), b.seen === true])).rows[0];
      // Asked in the same transaction as the refusal, so an answer and not an error: the officer's notice stands.
      return r.code === "done" ? { ok: true, id: r.line_id } : { ok: false, error: r.code };
    }),
    page: doc("select first_aid_page($1) as d"),
    answer: handle(async (client, req) => {
      const b = req.body || {};
      said((await client.query("select first_aid_page_answer($1, $2, $3, $4, $5) as code",
        [id(req.params.id), text(b.season), Number.isInteger(b.version) ? b.version : null, typeof b.agree === "boolean" ? b.agree : null, text(b.sentence)])).rows[0].code);
      return { ok: true };
    }),
  };
}
