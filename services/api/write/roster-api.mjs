/**
 * SCRBRD — moving a boy between sides, with the date it took effect;
 * correcting his name (rename, below: full_name and nothing else); and his
 * leaving the school and coming back (leave and return, below: db/180).
 *
 * There was no route for this. A boy's side changed through the CSV import or
 * not at all, which is how a promotion in March became a re-import of a
 * spreadsheet — and, until team_membership existed, an overwrite of where he
 * had been.
 *
 * THE ROUTE WRITES THE COLUMN, AND ONLY THE COLUMN. It updates player.team_code
 * exactly as the import does; the history row is the trigger's, and this file
 * has no INSERT into team_membership at all. If it did, there would be two
 * places history is written and the second would drift from the first. What
 * this route adds over a raw UPDATE is the three things the column cannot
 * carry — WHEN it took effect — handed to the trigger through a
 * transaction-local setting, the same channel the seed uses to date the
 * pilot's sides to January.
 *
 * WHO MAY MOVE HIM is the player policy's answer, not this file's: the UPDATE
 * is refused by row-level security under player.profile.manage, and an empty
 * result is the refusal. A move INTO a side the mover does not hold is allowed
 * when the row they are updating is in a side they do — the history is still
 * recorded, with definer rights, because the record is of an act already
 * permitted. See player_team_history() in db/08.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { sameName } from "./roster-add-api.mjs";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs):
// pg's carry a SQLSTATE `code`, this module's own carry an HTTP `status`.

const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });

// The longest name the roster takes: the same 80 as POST /api/players.
export const NAME_MAX = 80;

/**
 * A player's name as the office typed it, made ready to store, or why not.
 * Trimmed, with runs of spaces made one; two characters at least (as adding a
 * player asks) and no more than NAME_MAX. Pure, so the rule is tested alone.
 * @param {unknown} v
 * @returns {{ ok: true, name: string } | { ok: false, reason: "name_required" | "name_too_long" }}
 */
export function cleanPlayerName(v) {
  const name = String(v ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2) return { ok: false, reason: "name_required" };
  if (name.length > NAME_MAX) return { ok: false, reason: "name_too_long" };
  return { ok: true, name };
}

// ── A pupil leaving the school, and coming back (db/180) ─────────────
// ACCOUNT_LIFECYCLE §3, D7: one door each, player_leave() and
// player_return(), under player.profile.manage held school-wide (the office).
// The route checks the shape of the request and nothing about the boy; who
// may, the date rules and every consequence are the database's.

/** What a departure may be called (D6). */
export const LEAVE_KINDS = Object.freeze(["finished", "moved", "withdrawn", "transferred", "other"]);
/** The longest note the office may keep (D6). */
export const NOTE_MAX = 300;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day, yyyy-mm-dd ("2026-02-30" is not one). */
const isDay = (/** @type {string} */ s) => {
  if (!DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A leaving request, made ready for player_leave(), or why not. Pure, so the
 * rule is tested alone.
 * @param {any} b  the request body, unvalidated
 * @returns {{ ok: true, leftOn: string, kind: string, toSchoolId: string|null, note: string|null, publicNameOff: boolean, tellParents: boolean }
 *         | { ok: false, reason: string }}
 */
export function leaveRequest(b) {
  const body = b && typeof b === "object" ? b : {};
  const leftOn = String(body.leftOn ?? "").trim();
  if (!leftOn) return { ok: false, reason: "left_on_required" };
  if (!isDay(leftOn)) return { ok: false, reason: "left_on_invalid" };
  const kind = String(body.kind ?? "").trim().toLowerCase();
  if (!LEAVE_KINDS.includes(kind)) return { ok: false, reason: "kind_not_allowed" };
  const to = body.toSchoolId == null || body.toSchoolId === "" ? null : String(body.toSchoolId);
  if (to != null && !UUID.test(to)) return { ok: false, reason: "to_school_unknown" };
  if (kind === "transferred" && to == null) return { ok: false, reason: "to_school_required" };
  if (kind !== "transferred" && to != null) return { ok: false, reason: "to_school_not_for_kind" };
  const note = String(body.note ?? "").trim();
  if (note.length > NOTE_MAX) return { ok: false, reason: "note_too_long" };
  if (body.publicNameOff != null && typeof body.publicNameOff !== "boolean") return { ok: false, reason: "public_name_off_invalid" };
  // The office's choice (Kameel, 2 Dec 2026): his parents are told through
  // the app unless the office says it will tell them itself.
  if (body.tellParents != null && typeof body.tellParents !== "boolean") return { ok: false, reason: "tell_parents_invalid" };
  return { ok: true, leftOn, kind, toSchoolId: to, note: note || null, publicNameOff: body.publicNameOff === true,
           tellParents: body.tellParents !== false };
}

/**
 * A return request, made ready for player_return(), or why not. Pure.
 * @param {any} b  the request body, unvalidated
 * @returns {{ ok: true, joinedOn: string, teamCode: string } | { ok: false, reason: string }}
 */
export function returnRequest(b) {
  const body = b && typeof b === "object" ? b : {};
  const joinedOn = String(body.joinedOn ?? "").trim();
  if (!joinedOn) return { ok: false, reason: "joined_on_required" };
  if (!isDay(joinedOn)) return { ok: false, reason: "joined_on_invalid" };
  const teamCode = String(body.teamCode ?? "").trim();
  if (!teamCode || teamCode.length > 20) return { ok: false, reason: "team_required" };
  return { ok: true, joinedOn, teamCode };
}

/**
 * The HTTP status for each of the two doors' refusals: who may (401, 403),
 * the state he is in (409), and everything else the request got wrong (422).
 * @param {string} reason
 */
export function leaveStatus(reason) {
  if (reason === "not_signed_in") return 401;
  if (reason === "not_permitted" || reason === "public_name_not_permitted") return 403;
  if (reason === "already_left" || reason === "not_departed" || reason === "scoring_now") return 409;
  return 422;
}

/** @param {RouteDeps & { onChange?: (note: { k: string, id: string }) => void }} deps @returns {Record<string, Handler>} */
export function rosterRoutes({ pool, secret, onChange }) {
  return {
    // POST /api/players/:id/team { teamCode, effectiveOn? }
    //
    // No reason and no note, deliberately. team_membership records 'joined' or
    // 'moved' and nothing richer, because "promoted" is a judgement about
    // direction that a column write does not carry — see the table's own note
    // in db/08. What a coach thinks of the move belongs in a development note,
    // which already exists and is already governed.
    move: async (req, res) => {
      try {
        const b = req.body || {};
        const team = String(b.teamCode ?? "").trim();
        if (!team) throw err("team_required");
        // A date, not a timestamp: a selection decision belongs to a day. Left
        // empty it is today; given, it may be in the past (a decision recorded
        // late) and the trigger refuses one earlier than the membership it
        // would close. The future is refused here: a side a boy WILL be in is
        // a plan, and this table records what happened.
        let on = null;
        if (b.effectiveOn != null && b.effectiveOn !== "") {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.effectiveOn))) throw err("effective_on_invalid");
          on = String(b.effectiveOn);
        }

        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          // "Today" is the school's day, sa_today() (db/122, Kameel 29 Oct
          // 2026: "The school's day (SAST), everywhere"), not the server's UTC
          // date, which refused a move dated today from 00:00 to 02:00 SAST.
          if (on) {
            const { rows: [d] } = await client.query(`select sa_today()::text as today`);
            if (on > d.today) throw err("effective_on_in_future");
          }
          // Transaction-local, so nothing outlives this request; unset, the
          // trigger dates the move today.
          await client.query(`select set_config('app.effective_on', $1, true)`, [on ?? ""]);
          const { rows } = await client.query(
            `update player set team_code = $2 where id = $1
             returning id, team_code`, [req.params.id, team]);
          if (!rows.length) throw err("not_permitted", 403);
          const { rows: hist } = await client.query(
            `select team_code, joined_on, left_on from team_membership
              where player_id = $1 and sport = 'cricket'
              order by joined_on desc, created_at desc limit 2`,
            [req.params.id]);
          return {
            playerId: rows[0].id, teamCode: rows[0].team_code,
            effectiveOn: hist[0]?.joined_on ?? null,
            previous: hist[1] ? { teamCode: hist[1].team_code, leftOn: hist[1].left_on } : null,
          };
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        // 23514 is the trigger refusing a backdate earlier than the membership
        // it would close, and its message says which dates collided.
        if (e.code === "23514") return res.status(422).json({ error: "invalid_move", detail: e.message });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },

    // POST /api/players/:id/name { fullName, differentBoy? }
    //
    // Correcting a boy's name (a misspelling, a name he now goes by). The same
    // rule as the side: THE ROUTE WRITES THE COLUMN, AND ONLY THE COLUMN —
    // player.full_name, nothing else. WHO MAY is player_update's answer
    // (db/09, player.profile.manage), and an empty result is the refusal.
    // A name another boy at the school already has is asked about, as adding a
    // player asks it (sameName(), roster-add-api.mjs): the office says "A
    // different boy", and two boys of one birthday are refused. Nothing about
    // the name is logged here, and the answer carries the stored name back only.
    rename: async (req, res) => {
      try {
        const c = cleanPlayerName((req.body || {}).fullName);
        if (!c.ok) throw err(c.reason);
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          // His own school and date, read as the owner of neither: the date
          // goes only into the comparison, and never into the answer.
          const { rows: [him] } = await client.query(
            `select school_id, to_char(born, 'YYYY-MM-DD') as born from player where id = $1`, [req.params.id]);
          if (!him) throw err("not_permitted", 403);
          await sameName(client, { schoolId: him.school_id, name: c.name, born: him.born, except: String(req.params.id),
                                   different: (req.body || {}).differentBoy === true });
          const { rows } = await client.query(
            `update player set full_name = $2 where id = $1
             returning id, full_name`, [req.params.id, c.name]);
          if (!rows.length) throw err("not_permitted", 403);
          return { playerId: rows[0].id, fullName: rows[0].full_name };
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        // 22P02: an id that is not a uuid is no player this caller may change.
        if (e.code === "22P02") return res.status(403).json({ error: "not_permitted" });
        if (e.constraint === "player_same_boy_twice") return res.status(422).json({ error: "same_boy" });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error"), ...(e.others ? { others: e.others } : {}) });
      }
    },

    // GET /api/players/:id/leave-preview
    //
    // What the leaving sheet says before the tap (db/180
    // player_leave_preview()): the roles of his that will end, whether he is
    // scoring a live match now, whether the public-pages tick can be
    // offered, whether a school's yes for his own sign-in ends. The office's
    // alone; anyone else, and an id that is nobody's, is not_permitted.
    preview: async (req, res) => {
      const id = String(req.params.id ?? "");
      if (!UUID.test(id)) return res.status(403).json({ error: "not_permitted" });
      try {
        const p = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select player_leave_preview($1::uuid) as p`, [id])).rows[0]?.p);
        if (!p) return res.status(403).json({ error: "not_permitted" });
        res.json({ playerId: id, roles: Array.isArray(p.roles) ? p.roles : [], scoringNow: p.scoringNow === true,
                   publicNameTick: String(p.publicNameTick ?? "not_permitted"), signinYesEnds: p.signinYesEnds === true });
      } catch (/** @type {any} */ e) {
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },

    // POST /api/players/:id/leave { leftOn, kind, toSchoolId?, note?, publicNameOff?, tellParents? }
    //
    // The office records that he has left (db/180 player_leave(), D7): his
    // memberships closed, his side cleared, his selection refused, his
    // future seats voided, his `player` role ended (selfaccess kept), his
    // parents and his side's coaches told, naming no reason. The answer
    // carries the departure's id and nothing about the boy; the note never
    // comes back.
    leave: async (req, res) => {
      const id = String(req.params.id ?? "");
      if (!UUID.test(id)) return res.status(403).json({ error: "not_permitted" });
      const v = leaveRequest(req.body);
      if (!v.ok) return res.status(v.reason === "to_school_unknown" ? 422 : 400).json({ error: v.reason });
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select ok, reason, departure_id, detail from player_leave($1::uuid, $2::date, $3, $4::uuid, $5, $6, $7)`,
          [id, v.leftOn, v.kind, v.toSchoolId, v.note, v.publicNameOff, v.tellParents])).rows[0]);
        if (!r?.ok) return res.status(leaveStatus(r?.reason ?? "")).json({ error: r?.reason ?? "refused", ...(r?.detail ? { detail: r.detail } : {}) });
        if (v.publicNameOff) onChange?.({ k: "player", id });
        res.json({ ok: true, playerId: id, departureId: r.departure_id, leftOn: v.leftOn });
      } catch (/** @type {any} */ e) {
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },

    // POST /api/players/:id/return { joinedOn, teamCode }
    //
    // He has come back (db/180 player_return()): the departure closed, his
    // side opened from joinedOn, his `player` role appointed again.
    return: async (req, res) => {
      const id = String(req.params.id ?? "");
      if (!UUID.test(id)) return res.status(403).json({ error: "not_permitted" });
      const v = returnRequest(req.body);
      if (!v.ok) return res.status(400).json({ error: v.reason });
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select ok, reason, detail from player_return($1::uuid, $2::date, $3)`, [id, v.joinedOn, v.teamCode])).rows[0]);
        if (!r?.ok) return res.status(leaveStatus(r?.reason ?? "")).json({ error: r?.reason ?? "refused", ...(r?.detail ? { detail: r.detail } : {}) });
        res.json({ ok: true, playerId: id, teamCode: v.teamCode, joinedOn: v.joinedOn });
      } catch (/** @type {any} */ e) {
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },
  };
}
