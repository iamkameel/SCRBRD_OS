/**
 * "Start a demo match now", for the demonstration copy only.
 *
 *   GET  /api/demo/match              is this a demo copy, and is today's match there?
 *   POST /api/demo/match {overs}      Hilton 1XI v Westville 1XI at Hilton's ground, starting now
 *
 * Signed out: these are the login page's own. So they are refused, on EVERY
 * call, unless the server has development sign-in on (never on production,
 * dev-login-guard.mjs) AND the database holds no account outside
 * @example.invalid. Both are asked here, not trusted from the screen. A refusal
 * reads as no such route.
 *
 * Nothing is written as the table owner: each write runs under the person whose
 * job it is (app_session_begin()), through the statement or function the app's
 * own routes use, so every policy and trigger is met. One transaction.
 */

const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const GROUND = "ffffffff-0000-0000-0000-000000000001";   // Hilton's (db/98)

/** Who does what, by the login page's address. */
export const PEOPLE = Object.freeze({
  platform: "platform@example.invalid",
  dosHil: "sarah@example.invalid",
  dosWes: "dos.wes@example.invalid",
  coachHil: "coach@example.invalid",
  coachWes: "coach.wes@example.invalid",
  officeHil: "registrar@example.invalid",
  scorer: "scorer@example.invalid",
  umpire: "umpire@example.invalid",
});

/** The pupil behind the Player and Parent buttons: on the team sheet. */
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";

const gone = () => Object.assign(new Error("not_found"), { status: 404, code: "not_found" });
const refuse = (/** @type {string} */ code, /** @type {string} */ detail) =>
  Object.assign(new Error(code), { status: 409, code, detail });

/**
 * @param {{ pool: any, devLoginOn: () => boolean, onChange?: (note: any) => void }} o
 */
export function demoRoutes({ pool, devLoginOn, onChange = () => {} }) {
  /**
   * Both conditions, asked of this server and this database now, then fn in the
   * same transaction with `as(person)` to take an identity.
   * @param {(ctx: { q: Function, as: Function, ids: Record<string, string> }) => Promise<any>} fn
   */
  async function inDemo(fn) {
    if (!devLoginOn()) throw gone();
    const client = await pool.connect();
    try {
      await client.query("begin");
      const q = async (/** @type {string} */ sql, /** @type {any[]} */ params = []) => (await client.query(sql, params)).rows;
      const idOf = async (/** @type {string} */ email) => (await q("select auth_account_for_email($1) as id", [email]))[0]?.id ?? null;
      const platform = await idOf(PEOPLE.platform);
      if (!platform) throw gone();
      const as = async (/** @type {string} */ id) => { await q("select app_session_begin($1, 'demo-start', null, null)", [id]); };
      await as(platform);
      // The platform account reads every account, so this sees any real person. Fail closed: it must see the demo's own too.
      const [seen] = await q(`select count(*)::int as everyone,
                                     count(*) filter (where email not like '%@example.invalid')::int as real
                                from app_user`);
      if (!seen || seen.everyone < 1 || seen.real !== 0) throw gone();
      /** @type {Record<string, string>} */
      const ids = {};
      for (const [k, email] of Object.entries(PEOPLE)) ids[k] = await idOf(email);
      ids.platform = platform;
      const out = await fn({ q, as, ids });
      await client.query("commit");
      return out;
    } catch (e) {
      await client.query("rollback").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  /** Today's demo match that is not over, or null. Asked as Hilton's director of sport. */
  const todays = async (/** @type {Function} */ q) => (await q(
    `select id, overs, status from match
      where school_id = $1 and away_school_id = $2 and team_code = '1XI' and status in ('scheduled', 'live')
        and sa_date(starts_at) = sa_today()
      order by created_at desc nulls last, starts_at desc limit 1`, [HIL, WES]))[0] ?? null;

  const answer = (/** @type {any} */ m, /** @type {boolean} */ fresh) =>
    ({ matchId: m.id, overs: m.overs, fresh, publicPath: `/live/${m.id}` });

  /** The XI for one side: registered to play, R Pillay first among Hilton's, a captain and a keeper. */
  async function eleven(/** @type {Function} */ q, /** @type {string} */ school) {
    /** @type {{ id: string, squad_no: number | null, playing_role: string | null }[]} */
    const rows = await q(
      `select p.id, p.squad_no, p.playing_role from player p
        where p.school_id = $1 and p.team_code = '1XI'
          and exists (select 1 from player_guardian_status s where s.player_id = p.id and s.registration_state = 'active')
        order by (p.id = $2) desc, p.squad_no nulls last, p.id`, [school, PILLAY]);
    if (rows.length < 11) throw refuse("demo_not_loaded", "Paste the demo's players and history first: a side has fewer than eleven.");
    const xi = rows.slice(0, 11).sort((a, b) => (a.squad_no ?? 999) - (b.squad_no ?? 999));
    const keeper = xi.find((p) => p.playing_role === "keeper")?.id ?? xi[4].id;
    const captain = xi.find((p) => p.squad_no === 2 && p.id !== keeper)?.id ?? xi.filter((p) => p.id !== keeper)[0].id;
    return { xi, keeper, captain };
  }

  return {
    async read() {
      return inDemo(async ({ q, as, ids }) => {
        // A development database with only the seed is not a demonstration copy to show: nothing is drawn.
        if (!ids.dosWes) throw gone();
        await as(ids.dosHil);
        const m = await todays(q);
        return { available: true, match: m ? answer(m, false) : null };
      });
    },

    /** @param {any} body */
    async start(body) {
      const overs = body?.overs === 5 ? 5 : 20;
      const out = await inDemo(async ({ q, as, ids }) => {
        // Two taps at once make one match.
        await q("select pg_advisory_xact_lock(hashtextextended('demo-start', 0))");
        await as(ids.dosHil);
        const have = await todays(q);
        if (have) return answer(have, false);
        const missing = ["dosHil", "coachHil", "coachWes", "officeHil", "scorer", "dosWes"].filter((k) => !ids[k]);
        if (missing.length) throw refuse("demo_not_loaded", `Paste the demo cast first: missing ${missing.join(", ")}.`);

        // The umpire: enrolled by the office if the history paste has not made him.
        if (!ids.umpire) {
          await as(ids.officeHil);
          const [r] = await q("select * from enrol_person($1, $2, 'official', $3, null, null, 'Demo match')",
            [PEOPLE.umpire, "N Pillai (Umpire)", HIL]);
          if (!r?.ok) throw refuse("demo_not_loaded", `No umpire account (${r?.reason}).`);
          ids.umpire = r.user_id;
        }

        // The check book switched on at the host, so the pad reads the visitors' names as well as its own (db/183 scoring_sides()).
        await as(ids.platform);
        await q(`insert into feature_grant (key, school_id, granted, note, changed_by, changed_at)
                 values ('check_book', $1, true, 'On for the demonstration match', app_user_id(), now())
                 on conflict (key, school_id) do update set granted = true, note = excluded.note, changed_by = excluded.changed_by, changed_at = now()
                  where not feature_grant.granted`, [HIL]);

        // The fixture, as POST /api/fixtures inserts it, on Hilton's ground unless something else holds it now.
        await as(ids.dosHil);
        const insert = (/** @type {string | null} */ ground) => q(
          `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at,
                              sport, format, overs, status, competition_id)
           values ($1, '1XI', $2, '1XI', 'pending', $3, date_trunc('minute', now()), 'cricket', 'T20', $4, 'scheduled', null)
           returning id, overs, status`, [HIL, WES, ground, overs]);
        await q("savepoint ground");
        let m;
        try { [m] = await insert(GROUND); }
        catch (/** @type {any} */ e) {
          if (e?.code !== "23P01" && e?.code !== "23514") throw e;
          await q("rollback to savepoint ground");
          [m] = await insert(null);
        }
        if (!m) throw refuse("demo_not_loaded", "The director of sport could not arrange the fixture.");

        // Both XIs, each named by that side's coach, with a captain and a keeper (the team-sheet route's insert).
        for (const [side, school, coach] of [["home", HIL, ids.coachHil], ["away", WES, ids.coachWes]]) {
          await as(coach);
          const { xi, keeper, captain } = await eleven(q, school);
          await q(
            `insert into match_squad (match_id, player_id, side, batting_no, twelfth, keeper, withdrawn, selected_by, selected_at)
             select $1, x.id, $2, x.n, false, x.id = $3::uuid, false, app_user_id(), now()
               from unnest($4::uuid[]) with ordinality as x(id, n)`,
            [m.id, side, keeper, xi.map((p) => p.id)]);
          const [c] = await q("select * from sheet_captain_set($1, $2, $3)", [m.id, side, captain]);
          if (!c?.ok) throw refuse("demo_not_loaded", `The coach could not mark the captain (${c?.reason}).`);
        }

        // The duties (the officials route's insert, by the director), each linked by the office: the scorer holds the pen.
        for (const [duty, person, name] of [["scorer", ids.scorer, "Demo scorer"], ["umpire", ids.umpire, "Demo umpire"]]) {
          await as(ids.dosHil);
          const [d] = await q(
            `insert into match_official (match_id, school_id, duty, person_name, person_id, appointed_by, appointed_at)
             select $1, match_school($1), $2, coalesce((select u.name from app_user u where u.id = $3), $4), $3, app_user_id(), now()
             returning id`, [m.id, duty, person, name]);
          await as(ids.officeHil);
          const [l] = await q("select * from duty_link($1)", [d.id]);
          if (!l?.ok) throw refuse("demo_not_loaded", `The office could not link the ${duty} duty (${l?.reason}).`);
        }

        // On the public page: each side published by its own director of sport.
        for (const [side, person] of [["home", ids.dosHil], ["away", ids.dosWes]]) {
          await as(person);
          const [p] = await q("select * from fixture_publish($1, $2, true)", [m.id, side]);
          if (!p?.ok) throw refuse("demo_not_loaded", `The ${side} side could not be published (${p?.reason}).`);
        }
        return answer(m, true);
      });
      if (out.fresh) onChange({ k: "match", id: out.matchId });
      return out;
    },
  };
}
