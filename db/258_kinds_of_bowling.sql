-- ═══════════════════════════════════════════════════════════════════════
--  258 · Kinds of bowling
-- ═══════════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. My profile draws a boy's batting against pace, medium and
-- spin (Kameel, 30 Dec 2026). It was read from the match-ups, which join each
-- bowler's own record, and a bowler of another school is nobody the reader may
-- read: so against another school every ball was missing, for the staff too.
--
-- WHAT IT ANSWERS. One batter, four lines at most: the kind of bowling, his
-- balls, his runs and the times that kind got him out. A bowler whose kind is
-- not recorded, or who was only a typed name, is counted under 'not recorded'.
-- No bowler, no school and no match is in it.
--
-- WHO MAY ASK. Exactly who reads that boy's career figures (the API's
-- REACH_FAMILY_OR_STAFF, word for word): himself, his family, the staff who
-- may. Asked here, inside, so nobody else is given a line however it is called.
--
-- WHICH MATCHES. The caller says which: the API gives the matches whose innings
-- of his this reader reads (kept_innings, under the reader's own row security),
-- so these figures and his career's are of the same matches.
--
-- THE BALL RULES are his career's (db/255) and the match-ups': the career log
-- (no super over, no ball undone, a corrected ball as corrected), runs are
-- ball_runs_off_bat(), and he is out to a bowler only by a way that is the
-- bowler's, on a wicket that stands (not on a free hit), and only if it is he
-- who is out. He faced every ball but a wide, a no-ball too, as his career
-- counts them: the match-ups leave a no-ball out, and beside "balls faced" on
-- the same page that would be a ball missing. A scorebook's card has no balls,
-- so it is not here.
--
-- TO PASTE: after db/257, as the schema owner, as one run. Safe to paste twice.
-- No table, policy or existing function changes. Its proof is db/99 §237.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regclass('kept_innings') IS NULL OR to_regprocedure('career_kept_stands(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/258 needs db/257: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/258: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION kinds_of_bowling(p_player uuid, p_matches uuid[])
RETURNS TABLE (kind text, balls integer, runs integer, times_out integer) AS $$
#variable_conflict use_column
BEGIN
  IF NOT EXISTS (SELECT 1 FROM player p WHERE p.id = p_player AND
       /* reach_family_or_staff_258:begin */(is_family_of(p.id)
              or ((select not app_reader_is_pupil())
                  and (app_can('player.profile.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
                       or app_can('player.roster.read', p.school_id, '*'::text, p.id, '00000000-0000-0000-0000-000000000000'::uuid))))/* reach_family_or_staff_258:end */) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT k.kind, k.balls, k.runs, k.times_out
    FROM (SELECT CASE w.bowling_style WHEN 'F' THEN 'pace' WHEN 'M' THEN 'medium' WHEN 'S' THEN 'spin' ELSE 'not recorded' END AS kind,
                 (count(*) FILTER (WHERE b.ball_type <> 'Wd'))::integer AS balls,
                 coalesce(sum(ball_runs_off_bat(b.ball_type, b.value, b.payload)), 0)::integer AS runs,
                 (count(*) FILTER (WHERE dismissal_is_bowlers(b.dismissal)
                                     AND ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload) = b.striker_id
                                     AND ball_wicket_stands(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.dismissal)))::integer AS times_out
            FROM ball_event_career b
            LEFT JOIN player w ON w.id = b.bowler_id
           WHERE b.match_id = ANY (p_matches) AND b.kind = 'ball' AND b.striker_id = p_player
           GROUP BY 1) k
   WHERE k.balls > 0 OR k.runs > 0 OR k.times_out > 0
   ORDER BY array_position(ARRAY['pace', 'medium', 'spin', 'not recorded'], k.kind);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET jit = off;
COMMENT ON FUNCTION kinds_of_bowling(uuid, uuid[]) IS
  'db/258: one boy''s batting against pace, medium and spin, in the matches named, to whoever reads his career figures. Never a bowler, a school or a match.';

DO $grants$
DECLARE r text; p record;
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON FUNCTION kinds_of_bowling(uuid, uuid[]) FROM %s', r);
  END LOOP;
  GRANT EXECUTE ON FUNCTION kinds_of_bowling(uuid, uuid[]) TO scrbrd_app;
  SELECT * INTO p FROM pg_proc x WHERE x.oid = 'kinds_of_bowling(uuid,uuid[])'::regprocedure;
  IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
     OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee NOT IN (p.proowner, 'scrbrd_app'::regrole)) THEN
    RAISE EXCEPTION 'db/258: kinds_of_bowling() is not pinned, or somebody but the application may call it';
  END IF;
END $grants$;

RESET lock_timeout;
