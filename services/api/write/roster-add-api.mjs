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
 * A NUMBER SAYS IT BETTER (db/232, IDENTITY_NUMBERS §5). The same number at the
 * school is the same boy whatever the two names say, and is refused with who has
 * it. And two of one name who each have their own number are two boys: nobody is
 * asked, or, when their birthdays are the same too, the office is asked once.
 *
 * player.profile.manage is the write capability — directorofsport,
 * schooladmin, sportsadmin — the same trio the import runs under. Nothing
 * here decides who may add a player; the insert policy on `player` does,
 * and an empty result is the refusal.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { resolveBirthDate } from "@scrbrd/policy/date-of-birth";
import { bornRefusal } from "./dob-capture-api.mjs";
import { numberRefused, saidRefused } from "./identity-number-api.mjs";
/** @import { IdentityKeeper } from "./identity-number-api.mjs" */
/** @import { IdentityNumber } from "@scrbrd/policy/identity-number" */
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
 * @param {{ schoolId: string, name: string, born: string | null, except?: string | null, different: boolean, id?: IdentityNumber | null }} o
 *   `id`: his number, which nobody at the school has (db/232)
 * @returns {Promise<boolean>}  whether a boy of his name and his birthday is there, told apart by their numbers
 */
export async function sameName(client, { schoolId, name, born, except = null, different, id = null }) {
  const { rows } = await client.query(
    `select player_id, team_code, squad_no, born_year, same_birth, no_birth, has_left, his_no_birth
       from player_namesakes($1::uuid, $2, $3::date, $4::uuid)`, [schoolId, name, born, except]);
  if (!rows.length) return false;
  const known = new Set(id ? (await client.query(`select identity_numbers_known($1::uuid[], $2, $3) as p`,
    [rows.map((/** @type {any} */ r) => r.player_id), id.kind, id.country])).rows.map((/** @type {any} */ r) => r.p) : []);
  const asked = rows.filter((/** @type {any} */ r) => !known.has(r.player_id) || r.same_birth === true);
  if (!asked.length) return false;
  // A record closed into his other one (db/236): she is told which to use.
  const into = new Map((await client.query(`select player_id, into_name, into_team from player_joined_into($1::uuid[])`, [asked.map((/** @type {any} */ r) => r.player_id)])).rows
    .map((/** @type {any} */ r) => [r.player_id, [r.into_name, r.into_team].filter(Boolean).join(", ")]));
  const others = asked.map((/** @type {any} */ r) => ({ playerId: r.player_id, teamCode: r.team_code, squadNo: r.squad_no, bornYear: r.born_year, left: r.has_left, ...(into.has(r.player_id) ? { joinedInto: into.get(r.player_id) } : {}) }));
  const say = (/** @type {string} */ code, status = 422) => Object.assign(err(code, status), { others });
  if (asked.some((/** @type {any} */ r) => r.same_birth === true && !known.has(r.player_id))) throw say("same_boy");
  if (!different) throw say("same_name", 409);
  if (rows[0].his_no_birth) throw say("this_boy_has_no_birth");
  if (asked.some((/** @type {any} */ r) => r.no_birth)) throw say("other_boy_has_no_birth");
  return asked.some((/** @type {any} */ r) => r.same_birth === true);
}

/** @param {RouteDeps & { numbers: IdentityKeeper }} deps @returns {Record<string, Handler>} */
export function rosterAddRoutes({ pool, secret, numbers }) {
  return {
    // POST /api/players { schoolId, fullName, teamCode?, squadNo?, playingRole?,
    //                     battingStyle?, bowlingArm?, bowlingStyle?, born?, idNumber?, idKind?, idCountry?, differentBoy? }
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
        const id = numbers.read(b);
        const dob = resolveBirthDate({ born: b.born, idNumber: id?.kind === "sa_id" ? id.number : null });
        // 400, like every other field refusal on this route — a batting hand
        // outside R/L is a 400 here and a birthday outside the plausible window
        // is the same kind of answer.
        if (!dob.ok) throw err(dob.reason);
        const { born } = dob;

        // Who has his number already is answered after the transaction, so the
        // comparison stays in the use log.
        const twice = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          if (id) {
            const [o] = (await client.query(`select player_born_office($1::uuid) as office`, [b.schoolId])).rows;
            if (o?.office !== true) throw numberRefused("id_number_needs_the_office");
            const other = (await numbers.who(client, b.schoolId, [id], "add_player")).get(0);
            if (other) return other;
          }
          const apart = await sameName(client, { schoolId: b.schoolId, name: fullName, born, different: b.differentBoy === true, id });
          if (apart && id) await client.query(`select set_config('app.new_boy_number', $1, true)`, [`${id.kind} ${id.country}`]);

          const { rows } = await client.query(
            `insert into player (school_id, team_code, full_name, squad_no, playing_role,
                                  batting_style, bowling_arm, bowling_style, born)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             returning id, school_id, team_code, full_name`,
            [b.schoolId, team, fullName, squadNo, b.playingRole || null,
             battingStyle, bowlingArm, bowlingStyle, born]);
          if (!rows.length) throw err("not_permitted", 403);
          const p = rows[0];
          if (id) await numbers.put(client, { playerId: p.id, schoolId: p.school_id, id });
          res.json({ id: p.id, schoolId: p.school_id, teamCode: p.team_code, fullName: p.full_name,
                     // Where the birthday came from, and anything worth a second
                     // look. A warning the server keeps to itself is not a warning.
                     bornFrom: dob.source, ...(dob.warning ? { warning: dob.warning } : {}) });
          return null;
        });
        if (twice) throw numberRefused("number_twice", twice);
      } catch (/** @type {any} */ e) {
        if (saidRefused(res, e)) return;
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

    // POST /api/players/:id/style { battingStyle?, bowlingArm?, bowlingStyle? }
    //
    // Putting a hand or an arm right after he was added. A key that is sent is
    // written (null or "" is "not known"); a key left out is left alone. THE
    // ROUTE WRITES THOSE THREE COLUMNS AND NOTHING ELSE. Who may is
    // player_update's answer (db/09, player.profile.manage, as add above): an
    // empty result is the refusal.
    style: async (req, res) => {
      try {
        const b = req.body || {};
        const sent = ["battingStyle", "bowlingArm", "bowlingStyle"].filter((k) => b[k] !== undefined);
        if (!sent.length) throw err("nothing_to_change");
        const battingStyle = oneOf(b.battingStyle, HAND, "batting_style_invalid");
        const bowlingArm = oneOf(b.bowlingArm, HAND, "bowling_arm_invalid");
        const bowlingStyle = oneOf(b.bowlingStyle, PACE, "bowling_style_invalid");
        if (!UUID.test(String(req.params.id))) throw err("not_permitted", 403);
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          // A support session looks; it does not put a child's record right.
          const { rows: [s] } = await client.query(`select app_support_access_id() is not null as under`);
          if (s?.under) throw err("not_under_support", 403);
          const { rows } = await client.query(
            `update player
                set batting_style = case when $2::boolean then $3 else batting_style end,
                    bowling_arm   = case when $4::boolean then $5 else bowling_arm end,
                    bowling_style = case when $6::boolean then $7 else bowling_style end
              where id = $1
             returning id, batting_style, bowling_arm, bowling_style`,
            [req.params.id, sent.includes("battingStyle"), battingStyle, sent.includes("bowlingArm"), bowlingArm,
             sent.includes("bowlingStyle"), bowlingStyle]);
          if (!rows.length) throw err("not_permitted", 403);
          const r = rows[0];
          return { playerId: r.id, battingStyle: r.batting_style, bowlingArm: r.bowling_arm, bowlingStyle: r.bowling_style };
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },
  };
}
