/**
 * SCRBRD — two records of one boy, said to be one (db/236,
 * docs/design/JOINING_TWO_RECORDS.md, slice 1).
 *
 * A join is for one boy entered twice at one school. One person of the school
 * office asks and a second decides, typing his number from the document against
 * EACH record that day. The two are fingerprinted here and compared in the
 * database; neither is in an answer, a log, a refusal or an address. While the
 * school has one office person its principal is the second (db/243), and reads the
 * one request that waits for him and nothing else of the office's.
 *
 *   GET  /api/schools/:id/record-joins              asked, standing, and undone with entries to sort
 *   GET  /api/players/:id/record-join?other=        the two side by side; :id is the one to keep
 *   POST /api/players/:id/record-join               { other, keptForm: { kind, name, on }, joinedForm: { name, on } }
 *   POST /api/record-joins/:id/decide               { answer: "join" | "refuse" | "withdraw", schoolId, kept, joined, seenKept, seenJoined }
 *   POST /api/record-joins/:id/undo                 { why } asks · { confirm: true } the second person · { leave: true }
 *   POST /api/record-joins/:id/sort                 { kind, entry, whose, checkedWith }
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { numberRefused, saidRefused } from "./identity-number-api.mjs";
/** @import { RouteDeps, Handler, Db } from "../api-types.mjs" */
/** @import { IdentityKeeper } from "./identity-number-api.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** @type {Record<string, number>} */
const STATUS = { not_permitted: 403, own_child: 403, second_person: 403, office_decides: 403, already_in_a_join: 409, already_answered: 409, three_wrong: 409, not_joined: 409, undo_asked_already: 409, key_wrong: 503 };

const uuid = (/** @type {unknown} */ v) => {
  const s = String(v ?? "");
  if (!UUID.test(s)) throw Object.assign(new Error("not_found"), { status: 404 });
  return s;
};
const text = (/** @type {unknown} */ v) => (typeof v === "string" ? v.trim() : "");
const day = (/** @type {unknown} */ v) => (/^\d{4}-\d{2}-\d{2}$/.test(text(v)) && !Number.isNaN(Date.parse(text(v))) ? text(v) : null);

/** @param {RouteDeps & { numbers: IdentityKeeper }} deps @returns {Record<string, Handler>} */
export function playerJoinRoutes({ pool, secret, numbers }) {
  /**
   * One question of the database, answered. A refusal is a row, so what was
   * compared stays in the use log.
   * @param {(req: any) => (client: Db) => Promise<any>} ask
   * @returns {Handler}
   */
  const route = (ask) => async (req, res) => {
    try {
      const out = await runAsPrincipal(pool, secret, req.headers?.authorization, ask(req));
      if (out && out.ok === false) { res.status(STATUS[out.reason] ?? 422).json({ error: out.reason, ...(out.said ? { said: out.said } : {}) }); return; }
      if (!out) throw numberRefused("not_permitted");
      res.json(out);
    } catch (/** @type {any} */ e) {
      if (saidRefused(res, e)) return;
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : status >= 500 ? "error" : (e.message || "error") });
    }
  };
  const one = async (/** @type {Db} */ client, /** @type {string} */ sql, /** @type {any[]} */ params) => (await client.query(sql, params)).rows[0] ?? null;

  return {
    list: route((req) => {
      const school = uuid(req.params.id);
      return async (client) => {
        const may = await one(client, `select player_born_office($1::uuid) or player_join_second($1::uuid) as ok`, [school]);
        if (may?.ok !== true) return null;
        return { kept: numbers.ready, joins: (await client.query(`select x from player_joins($1::uuid) x`, [school])).rows.map((r) => r.x) };
      };
    }),

    beside: route((req) => {
      // Without `other`, nothing to set beside him; the office's question is still asked first.
      const id = uuid(req.params.id), ids = [id, req.query?.other ? uuid(req.query.other) : id];
      return async (client) => (await one(client, `select player_join_holds($1::uuid, $2::uuid) as h`, ids))?.h;
    }),

    ask: route((req) => {
      const b = req.body || {}, k = b.keptForm || {}, j = b.joinedForm || {};
      const params = [uuid(req.params.id), uuid(b.other), text(k.kind), text(k.name), day(k.on), text(j.name), day(j.on)];
      return async (client) => one(client, `select ok, reason, said, join_id as id from player_join_ask($1::uuid, $2::uuid, $3, $4, $5::date, $6, $7::date)`, params);
    }),

    decide: route((req) => {
      const b = req.body || {}, id = uuid(req.params.id);
      if (b.answer !== "join") return async (client) => one(client, `select ok, reason, said from player_join_decide($1::uuid, $2, null, null, null, null, null)`, [id, b.answer === "refuse" || b.answer === "withdraw" ? b.answer : null]);
      if (!numbers.ready) throw numberRefused("numbers_not_kept_yet");
      const school = uuid(b.schoolId);
      const typed = [b.kept, b.joined].map((n) => numbers.read({ idKind: n?.kind, idCountry: n?.country, idNumber: n?.number }));
      if (typed.some((n) => !n)) throw numberRefused("numbers_needed");
      const prints = typed.map((n) => numbers.fingerprint(school, /** @type {any} */ (n)));
      return async (client) => one(client, `select ok, reason, said from player_join_decide($1::uuid, 'join', $2::bytea, $3::bytea, $4, $5, $6)`,
        [id, prints[0], prints[1], numbers.fingerprintKeyId, b.seenKept === true, b.seenJoined === true]);
    }),

    undo: route((req) => {
      const b = req.body || {}, id = uuid(req.params.id);
      // Only a clear yes is the second person's.
      const why = b.leave === true ? "leave" : b.confirm === true ? null : (text(b.why) || "none");
      return async (client) => one(client, `select ok, reason, undone from player_join_undo($1::uuid, $2)`, [id, why]);
    }),

    sort: route((req) => {
      const b = req.body || {}, params = [uuid(req.params.id), text(b.kind), uuid(b.entry), uuid(b.whose), text(b.checkedWith)];
      return async (client) => one(client, `select ok, reason from player_join_sort($1::uuid, $2, $3::uuid, $4::uuid, $5)`, params);
    }),
  };
}
