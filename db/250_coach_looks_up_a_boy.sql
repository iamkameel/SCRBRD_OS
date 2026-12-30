-- ══════════════════════════════════════════════════════════════════
--  250 · A coach looks up a boy at his school
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 29 Dec 2026: "A coach from the same school can see ratings." The line
-- the parents read, approved word for word: "Any coach at his school can look up his match
-- figures and his ratings. Only the coaches of his own side can see their notes on him, or why
-- he is injured." docs/design/GA-I26a_assessment_history.md §3.1.
--
-- ONE NARROW DOOR. No policy moves and no role reads more of any table:
--   + capability player.lookup.read, held by `coach` and nobody else (not the owner's key).
--       Nothing asks it but the function below.
--   + coach_lookup(player)   one row about one boy, or no row:
--       his name and side; his match figures over the matches of his CURRENT side, which is
--       what his own side's coach reads; his last eight innings; and the newest standing score
--       of each skill with its date (nothing of the ratings where the school has Skills off).
--
-- No note, coaching point, target, assessor, withdrawn score, injury or its status, load,
-- discipline, birth date, identity number, contact or attendance is in it, or can be asked of it.
--
-- WHO: app_can('player.lookup.read') at the boy's own school, any side, about him, and with no
-- fixture: so a live, unsuspended coach's assignment there, and never one for a single match or
-- one that names other boys. Never a pad's session, a support session or a pupil's account.
-- WHOM: a boy on a side of that school who has not left it, on the record that stands for him
-- (a record joined to another answers nothing, db/236).
--
-- EVERY ANSWER IS LOGGED here, against him at his school, before it is given. A call that
-- answers nothing writes nothing: nothing was read.
--
-- The figures' SQL is the career views' own (db/121, db/150 and the scorebook's lines), held to
-- one boy and one side's matches; db/99 §229 proves them equal to his own coach's `career`.
--
-- db/248 and db/249 are other branches' numbers: this needs neither. Safe to run twice.

SET lock_timeout = '10s';

DO $needs$
BEGIN
  IF to_regprocedure('player_kept(uuid)') IS NULL OR to_regprocedure('player_left_own_school(uuid)') IS NULL
     OR to_regprocedure('app_support_access_id(uuid)') IS NULL OR to_regclass('ball_event_career_free_hit') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'role_capability' AND column_name = 'second_step') THEN
    RAISE EXCEPTION 'db/250 needs db/180, db/209 and db/236: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player_skill'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/250: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $needs$;

INSERT INTO capability (name) VALUES ('player.lookup.read') ON CONFLICT (name) DO NOTHING;
INSERT INTO role_capability (role, capability) VALUES
  ('coach', 'player.lookup.read')
ON CONFLICT DO NOTHING;
UPDATE role_capability SET second_step = false WHERE capability = 'player.lookup.read' AND second_step;

-- ── May the reader look this boy up? ──────────────────────────────
CREATE OR REPLACE FUNCTION coach_lookup_open(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM player p
     WHERE p.id = p_player AND p.team_code IS NOT NULL
       AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
       AND app_support_access_id() IS NULL
       AND NOT app_reader_is_pupil()
       AND NOT player_left_own_school(p.id)
       AND player_kept(p.id) = p.id
       -- Any side of his school ('*'); about him; no fixture, so a one-match assignment never passes.
       AND app_can('player.lookup.read', p.school_id, '*', p.id, NULL::uuid))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── The door ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION coach_lookup(p_player uuid)
RETURNS TABLE (player_id uuid, full_name text, team_code text,
               bat_matches bigint, runs bigint, balls_faced bigint, fours bigint, sixes bigint, dismissals bigint,
               bowl_matches bigint, runs_conceded bigint, balls_bowled bigint, wides bigint, no_balls bigint, wickets bigint,
               innings_without_balls bigint, runs_without_balls bigint, innings_without_boundaries bigint,
               bowling_without_extras bigint, book_innings bigint,
               last_innings jsonb, ratings_on boolean, ratings jsonb) AS $$
#variable_conflict use_column
DECLARE
  v_boy player%ROWTYPE;
  v_his uuid[];
  v_on  boolean;
BEGIN
  IF NOT coach_lookup_open(p_player) THEN RETURN; END IF;
  SELECT * INTO v_boy FROM player p WHERE p.id = p_player;
  v_on := feature_enabled('skills', v_boy.school_id, app_user_id());

  -- The matches his own side's coach reads: the side he is on today, at either end.
  SELECT coalesce(array_agg(m.id), '{}') INTO v_his FROM match m
   WHERE (m.school_id = v_boy.school_id AND m.team_code = v_boy.team_code)
      OR (m.away_school_id = v_boy.school_id AND m.away_team_code = v_boy.team_code);

  -- On the record before a line is given.
  PERFORM log_restricted_read('coach_lookup', ARRAY[p_player],
            CASE WHEN v_on THEN ARRAY['figures', 'ratings'] ELSE ARRAY['figures'] END, v_boy.school_id);

  RETURN QUERY
  WITH log AS MATERIALIZED (
    SELECT b.*, ball_is_wicket(b.ball_type, b.dismissal)
                AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) AS falls
      FROM ball_event_career_free_hit b WHERE b.match_id = ANY (v_his)
  ),
  books AS MATERIALIZED (SELECT s.* FROM summary_batting_line s WHERE s.match_id = ANY (v_his) AND s.player_id = p_player),
  spells AS MATERIALIZED (SELECT w.* FROM summary_bowling_line w WHERE w.match_id = ANY (v_his) AND w.player_id = p_player),
  -- Who was out to it: the batter the wicket names, and one who retired.
  gone AS MATERIALIZED (
    SELECT l.match_id, who.id
      FROM log l CROSS JOIN LATERAL (
        SELECT CASE WHEN l.kind = 'ball' AND l.falls THEN ball_dismissed_batter(l.striker_id, l.dismissed_id, l.payload) END AS fell,
               ball_retired_batter(l.kind, l.ball_type, l.dismissal, l.payload) AS retired) w
     CROSS JOIN LATERAL (VALUES (w.fell), (nullif(w.retired, w.fell))) who(id)
     WHERE who.id = p_player
  ),
  bat AS (
    SELECT count(*) AS n, count(DISTINCT x.match_id) AS matches, sum(x.runs) AS runs, sum(x.balls) AS balls, sum(x.fours) AS fours, sum(x.sixes) AS sixes
      FROM (SELECT l.match_id,
                   ball_runs_off_bat(l.ball_type, l.value::integer, l.payload) AS runs,
                   CASE WHEN l.ball_type <> 'Wd' THEN 1 ELSE 0 END AS balls,
                   CASE WHEN l.ball_type IN ('run', 'Nb') AND ball_boundary(l.ball_type, l.value::integer, l.payload) = 4 THEN 1 ELSE 0 END AS fours,
                   CASE WHEN l.ball_type IN ('run', 'Nb') AND ball_boundary(l.ball_type, l.value::integer, l.payload) = 6 THEN 1 ELSE 0 END AS sixes
              FROM log l WHERE l.kind = 'ball' AND l.striker_id = p_player
            UNION ALL SELECT g.match_id, 0, 0, 0, 0 FROM gone g
            UNION ALL SELECT s.match_id, s.runs, s.balls, s.fours, s.sixes FROM books s) x
  ),
  bowl AS (
    SELECT count(*) AS n, count(DISTINCT x.match_id) AS matches, sum(x.runs) AS runs, sum(x.balls) AS balls,
           sum(x.wides) AS wides, sum(x.no_balls) AS no_balls, sum(x.wickets) AS wickets
      FROM (SELECT l.match_id,
                   ball_runs_to_bowler(l.ball_type, l.value::integer, l.payload) AS runs,
                   over_places(l.match_id, l.innings, l.seq, l.kind, l.ball_type, l.payload) AS balls,
                   CASE WHEN l.ball_type = 'Wd' THEN 1 ELSE 0 END AS wides,
                   CASE WHEN l.ball_type = 'Nb' THEN 1 ELSE 0 END AS no_balls,
                   CASE WHEN l.falls AND dismissal_is_bowlers(l.dismissal) THEN 1 ELSE 0 END AS wickets
              FROM log l WHERE l.kind IN ('ball', 'over_call') AND l.bowler_id = p_player
            UNION ALL SELECT w.match_id, w.runs, w.legal_balls, w.wides, w.no_balls, w.wickets FROM spells w) x
  ),
  part AS (
    SELECT count(*) AS inns,
           count(*) FILTER (WHERE s.balls IS NULL) AS no_balls_kept,
           coalesce(sum(s.runs) FILTER (WHERE s.balls IS NULL), 0) AS runs_no_balls,
           count(*) FILTER (WHERE s.fours IS NULL OR s.sixes IS NULL) AS no_boundaries,
           count(*) FILTER (WHERE s.is_dismissal) AS outs
      FROM books s
  )
  SELECT v_boy.id, v_boy.full_name, v_boy.team_code,
         bat.matches, coalesce(bat.runs, 0)::bigint,
         -- A figure no scorebook kept stays NULL; a boy with no row at all reads 0 (db/64).
         CASE WHEN bat.n = 0 THEN 0 ELSE bat.balls END::bigint,
         CASE WHEN bat.n = 0 THEN 0 ELSE bat.fours END::bigint,
         CASE WHEN bat.n = 0 THEN 0 ELSE bat.sixes END::bigint,
         (SELECT count(*) FROM gone) + part.outs,
         bowl.matches, coalesce(bowl.runs, 0)::bigint, coalesce(bowl.balls, 0)::bigint,
         CASE WHEN bowl.n = 0 THEN 0 ELSE bowl.wides END::bigint,
         CASE WHEN bowl.n = 0 THEN 0 ELSE bowl.no_balls END::bigint,
         coalesce(bowl.wickets, 0)::bigint,
         part.no_balls_kept, part.runs_no_balls::bigint, part.no_boundaries,
         (SELECT count(*) FROM spells w WHERE w.wides IS NULL OR w.no_balls IS NULL), part.inns,
         -- His last eight, newest first by the match's start, with the day and no match to open.
         (SELECT coalesce(jsonb_agg(jsonb_build_object('on', y.day, 'runs', y.runs, 'balls', y.balls_faced, 'out', y.out) ORDER BY y.n), '[]')
            FROM (SELECT sa_date(m.starts_at) AS day, i.runs, i.balls_faced, coalesce(i.out, false) AS out,
                         row_number() OVER (ORDER BY m.starts_at DESC, i.match_id DESC, i.innings DESC) AS n
                    FROM player_innings i JOIN match m ON m.id = i.match_id
                   WHERE i.player_id = p_player AND i.match_id = ANY (v_his)) y WHERE y.n <= 8),
         v_on,
         -- Where he stands: the newest score of each skill that was not taken back, and its day.
         CASE WHEN v_on THEN
           (SELECT coalesce(jsonb_agg(jsonb_build_object('category', z.category, 'metric', z.metric, 'score', z.score, 'on', z.assessed_on)
                                      ORDER BY z.category, z.metric), '[]')
              FROM (SELECT DISTINCT ON (s.category, s.metric) s.category, s.metric, s.score, s.assessed_on
                      FROM player_skill s WHERE s.player_id = p_player AND s.withdrawn_at IS NULL
                     ORDER BY s.category, s.metric, s.assessed_on DESC, s.id DESC) z) END
    FROM bat, bowl, part;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

COMMENT ON FUNCTION coach_lookup(uuid) IS
  'db/250: a coach looks up one boy at his school: his match figures for his side and the standing score of each skill. Nothing else about him. Logged.';

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE f text; r text; p record; got text;
BEGIN
  FOREACH f IN ARRAY ARRAY['coach_lookup(uuid)', 'coach_lookup_open(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    IF f = 'coach_lookup(uuid)' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (f = 'coach_lookup(uuid)' AND a.grantee = 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/250: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  SELECT string_agg(c.role || CASE WHEN c.second_step THEN '!' ELSE '' END, ',' ORDER BY c.role) INTO got FROM role_capability c WHERE c.capability = 'player.lookup.read';
  IF got IS DISTINCT FROM 'coach' THEN RAISE EXCEPTION 'db/250: player.lookup.read is held by %, not the coach alone', got; END IF;
  -- The door names none of what it must never give.
  IF (SELECT prosrc FROM pg_proc WHERE oid = 'coach_lookup(uuid)'::regprocedure)
     ~* '(development_note|development_target|assessed_by|injur|disciplin|training_|load_entry|bowling_breach|v_boy\.(born|email|phone|address|id_number|fitness|guardian))' THEN
    RAISE EXCEPTION 'db/250: coach_lookup() reads something it must never give';
  END IF;
END $grants$;

RESET lock_timeout;
