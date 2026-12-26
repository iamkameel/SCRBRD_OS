/**
 * A boy entered twice, for the two walks of db/236: his two records, a second
 * office person, a physio, and everything put back after. Every name and number is
 * invented; the numbers are made from a check digit, never a real person's.
 */
import { luhnCheckDigit } from "@scrbrd/policy/sa-id";

export const SCHOOL = "11111111-1111-1111-1111-111111111111";
export const OFFICE = "registrar@example.invalid", SECOND = "walk.second.office@example.invalid", SPORT = "walk.sport.office@example.invalid", PHYSIO = "walk.join.physio@example.invalid";
const sa = (/** @type {string} */ twelve) => twelve + luhnCheckDigit(twelve);
/** His, and a twin's: the same first six digits. */
export const HIS = sa("130304580008"), TWINS = sa("130304580108"), BORN = "2013-03-04";

/** @param {(t: string, p?: any[]) => Promise<any[]>} q */
export function joinCast(q) {
  const ids = /** @type {{ kept: string, old: string, twin: string }} */ ({});
  return {
    ids,
    async setUp() {
      for (const [email, name, role] of [[SECOND, "Walk Second", "schooladmin"], [SPORT, "Walk Sport", "sportsadmin"], [PHYSIO, "Walk Physio", "medical"]]) {
        const [u] = await q(`insert into app_user (school_id, email, name, role, active) values ($1, $2, $3, 'none', true)
                             on conflict (email) do update set active = true returning id`, [SCHOOL, email, name]);
        await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, $2, $3, sa_today() - 1)`, [u.id, role, SCHOOL]);
      }
      const boy = async (/** @type {string} */ name, /** @type {string} */ team) => (await q(
        `insert into player (school_id, full_name, team_code, born, created_at) values ($1, $2, $3, $4, now() - interval '60 days') returning id`, [SCHOOL, name, team, BORN]))[0].id;
      ids.kept = await boy("Walker Dhlamini", "2XI"); ids.old = await boy("W Dlamini", "1XI"); ids.twin = await boy("Walker Naidoo", "1XI");
    },
    /** The sealing found one number on both: the old record's is in doubt, beside the kept one's. */
    async inDoubt(of = ids.old) {
      await q(`update player_identity_number set same_as = $1 where player_id = $1`, [ids.kept]);
      await q(`insert into player_identity_number (player_id, school_id, kind, country, sealed, key_id, shown, carries_born, check_state, same_as, given_by_kind)
               select $2, school_id, kind, country, sealed, key_id, shown, carries_born, 'duplicate', $1, 'migration' from player_identity_number where player_id = $1`, [ids.kept, of]);
    },
    async tidy() {
      const mine = Object.values(ids);
      // The join and its logs are never emptied but by their owner, here, for a walk's own boys.
      for (const t of ["player_join", "player_join_event", "player_join_sorted"]) await q(`alter table ${t} disable trigger all`);
      await q(`delete from player_join_sorted where join_id in (select id from player_join where kept_id = any ($1) or joined_id = any ($1))`, [mine]);
      await q(`delete from player_join_event where join_id in (select id from player_join where kept_id = any ($1) or joined_id = any ($1))`, [mine]);
      await q(`delete from player_join where kept_id = any ($1) or joined_id = any ($1)`, [mine]);
      for (const t of ["player_join", "player_join_event", "player_join_sorted"]) await q(`alter table ${t} enable always trigger user`).catch(() => {});
      await q(`delete from match_squad where player_id = any ($1)`, [mine]);
      await q(`delete from injury where player_id = any ($1)`, [mine]);
      await q(`delete from team_membership where player_id = any ($1)`, [mine]).catch(() => {});
      await q(`delete from player where id = any ($1) or full_name = 'Walker Added'`, [mine]);
      await q(`update role_assignment set active = false, valid_until = sa_today() where person_id in (select id from app_user where email = any ($1))`, [[SECOND, SPORT, PHYSIO]]);
      await q(`update app_user set active = false where email = any ($1)`, [[SECOND, SPORT, PHYSIO]]);
    },
  };
}
