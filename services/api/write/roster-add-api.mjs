/**
 * SCRBRD — a boy joins the school's roster, one at a time.
 *
 * Until now a player could only be created by the CSV import
 * (services/api/io/import-api.mjs) — fine for the start of a season, useless
 * for the boy who transfers in on a Tuesday in June.
 *
 * A NAME ALREADY HERE IS A QUESTION, NOT A REFUSAL (Kameel, 24 Dec 2026: two
 * boys of one name each have their own record). sameName() below is the rule
 * for this door and the rename: the office is shown who has the name, and says
 * "A different boy". The same name and the same date of birth is the same boy,
 * and is refused here and by db/223's trigger, whichever door he comes by.
 *
 * player.profile.manage is the write capability — directorofsport,
 * schooladmin, sportsadmin — the same trio the import runs under. Nothing
 * here decides who may add a player; the insert policy on `player` does,
 * and an empty result is the refusal.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { resolveBirthDate } from "@scrbrd/policy/date-of-birth";
import { bornRefusal } from "./dob-capture-api.mjs";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs):
// pg's carry a SQLSTATE `code`, this module's own carry an HTTP `status`.

const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES = ["batter", "bowler", "allrounder", "keeper"];
// The same closed vocabularies the CHECK constraints on player enforce —
// validated here too, so a bad value gets one clean sentence back rather than
// a raw Postgres constraint-violation message. R/L for the hand and the arm,
// F/M/S for pace vs spin — an arm and a pace are independent facts, which is
// why they are two fields.
const HAND = ["R", "L"];
const PACE = ["F", "M", "S"];
const clean = (/** @type {unknown} */ v, /** @type {number} */ max) => (v == null || String(v).trim() === "" ? null : String(v).trim().slice(0, max));
const oneOf = (/** @type {unknown} */ v, /** @type {string[]} */ allowed, /** @type {string} */ code) => {
  if (v == null || v === "") return null;
  const s = String(v).trim().toUpperCase();
  if (!allowed.includes(s)) throw err(code);
  return s;
};

/**
 * Is this name another boy's at the school, and may it be used all the same?
 * Throws what the office is asked or told; returns when the name may be used.
 *
 *   same_name              asked once, with who has it (db/223
 *                          player_namesakes(): his side, his squad number, and
 *                          the year he was born where the caller may read it)
 *   same_boy               one name and one date of birth: he is on the roster
 *   other_boy_has_no_birth the other boy's date is missing, so nobody can yet
 *                          say they are two
 *   this_boy_has_no_birth  the same, on a rename, of the boy himself
 *
 * @param {import("../api-types.mjs").Db} client
 * @param {{ schoolId: string, name: string, born: string | null, except?: string | null, different: boolean }} o
 */
export async function sameName(client, { schoolId, name, born, except = null, different }) {
  const { rows } = await client.query(
    `select player_id, team_code, squad_no, born_year, same_birth, no_birth, has_left, his_no_birth
       from player_namesakes($1::uuid, $2, $3::date, $4::uuid)`, [schoolId, name, born, except]);
  if (!rows.length) return;
  const others = rows.map((/** @type {any} */ r) => ({ playerId: r.player_id, teamCode: r.team_code, squadNo: r.squad_no, bornYear: r.born_year, left: r.has_left }));
  const say = (/** @type {string} */ code, status = 422) => Object.assign(err(code, status), { others });
  if (rows.some((/** @type {any} */ r) => r.same_birth === true)) throw say("same_boy");
  if (!different) throw say("same_name", 409);
  if (rows[0].his_no_birth) throw say("this_boy_has_no_birth");
  if (rows.some((/** @type {any} */ r) => r.no_birth)) throw say("other_boy_has_no_birth");
}

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function rosterAddRoutes({ pool, secret }) {
  return {
    // POST /api/players { schoolId, fullName, teamCode?, squadNo?, playingRole?,
    //                     battingStyle?, bowlingArm?, bowlingStyle?, born?, idNumber?, differentBoy? }
    //
    // born OR idNumber is now REQUIRED — see resolveBirthDate(). A boy entered
    // without one is a boy whose family can never be linked, because the
    // guardian rules refuse a link they cannot put an end date on, and the
    // office would not find that out until a parent asked why they cannot see
    // their son.
    add: async (req, res) => {
      try {
        const b = req.body || {};
        if (!UUID.test(String(b.schoolId ?? ""))) throw err("school_required");
        const fullName = clean(b.fullName, 80);
        if (!fullName || fullName.length < 2) throw err("name_required");
        const team = clean(b.teamCode, 8);
        if (team && !/^[A-Z0-9]{2,8}$/.test(team)) throw err("team_code_invalid");
        if (b.playingRole != null && b.playingRole !== "" && !ROLES.includes(b.playingRole)) throw err("role_invalid");
        const battingStyle = oneOf(b.battingStyle, HAND, "batting_style_invalid");
        const bowlingArm = oneOf(b.bowlingArm, HAND, "bowling_arm_invalid");
        const bowlingStyle = oneOf(b.bowlingStyle, PACE, "bowling_style_invalid");
        let squadNo = null;
        if (b.squadNo != null && b.squadNo !== "") {
          squadNo = Number(b.squadNo);
          if (!Number.isInteger(squadNo) || squadNo < 0 || squadNo > 999) throw err("squad_no_invalid");
        }
        // The plausibility window and the yyyy-mm-dd rule used to live here as
        // eleven lines the CSV import did not have. They are shared now: one
        // rule, three doors.
        const dob = resolveBirthDate({ born: b.born, idNumber: b.idNumber });
        // 400, like every other field refusal on this route — a batting hand
        // outside R/L is a 400 here and a birthday outside the plausible window
        // is the same kind of answer.
        if (!dob.ok) throw err(dob.reason);
        const { born, idNumber } = dob;

        await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          await sameName(client, { schoolId: b.schoolId, name: fullName, born, different: b.differentBoy === true });

          const { rows } = await client.query(
            `insert into player (school_id, team_code, full_name, squad_no, playing_role,
                                  batting_style, bowling_arm, bowling_style, born, id_number)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             returning id, school_id, team_code, full_name`,
            [b.schoolId, team, fullName, squadNo, b.playingRole || null,
             battingStyle, bowlingArm, bowlingStyle, born, idNumber]);
          if (!rows.length) throw err("not_permitted", 403);
          const p = rows[0];
          res.json({ id: p.id, schoolId: p.school_id, teamCode: p.team_code, fullName: p.full_name,
                     // Where the birthday came from, and anything worth a second
                     // look. A warning the server keeps to itself is not a warning.
                     bornFrom: dob.source, ...(dob.warning ? { warning: dob.warning } : {}) });
        });
      } catch (/** @type {any} */ e) {
        // db/172's and db/173's refusals by name: a first date that makes him
        // 18, or an ID number, from anyone but the office.
        const named = bornRefusal(e);
        if (named) return res.status(named.status).json({ error: named.error });
        if (e.constraint === "player_same_boy_twice") return res.status(422).json({ error: "same_boy" });
        if (e.code === "23514") return res.status(422).json({ error: "refused", detail: e.message });
        if (e.code === "23503") return res.status(404).json({ error: "no_such_school" });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error"), ...(e.others ? { others: e.others } : {}) });
      }
    },
  };
}
