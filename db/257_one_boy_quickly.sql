-- ═══════════════════════════════════════════════════════════════════════
--  257 · One boy, quickly
-- ═══════════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. After db/255 kept each match's figures, four things still
-- worked one boy's figures out from every ball: the check that a ball has
-- brought up a milestone, on every run off the bat and every wicket; a coach's
-- look-up; the passport; and the honours. Each reads what is kept now. Not one
-- figure, mark, notice or reader changes.
--
-- THE MARK AT A BALL. What a ball fires (a milestone, its family's notice, its
-- taking back) asks for his career with that ball in it, and db/255 marks the
-- match only when the statement ends. So the match is marked first here, before
-- the ball goes in (career_mark_first), and career_runs_off_bat() and
-- career_wickets_taken() trust a kept match only if its log still ends where it
-- did when it was kept; any other match he is named in, the one being scored
-- first of all, is read from its own balls. What a mark is, when it is told and
-- when it is taken back are not touched.
--
-- TO PASTE: after db/255, as the schema owner, as one run. Safe to paste twice.
-- db/255 pasted again afterwards needs nothing more. Its proof is db/99 §236.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regclass('kept_fielding') IS NULL OR to_regprocedure('career_keep(integer)') IS NULL THEN
    RAISE EXCEPTION 'db/257 needs db/255: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/257: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · His career, at a ball ──────────────────────────────────────
-- The match row is held first, as the ball's foreign key would hold it a moment later: a keeping in hand is
-- finished by then, so what is read here is what stands. A ball is never lost for want of a mark (db/255).
CREATE OR REPLACE FUNCTION career_mark_first() RETURNS trigger AS $$
BEGIN
  PERFORM 1 FROM match m WHERE m.id = NEW.match_id FOR KEY SHARE;
  IF NOT EXISTS (SELECT 1 FROM career_match c WHERE c.match_id = NEW.match_id AND c.stale) THEN
    PERFORM career_mark(ARRAY[NEW.match_id]);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'career_mark_first: a ball goes in and its match is not marked (%)', SQLSTATE;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET lock_timeout = '2s';
DROP TRIGGER IF EXISTS career_mark_first ON ball_event;
CREATE TRIGGER career_mark_first BEFORE INSERT ON ball_event FOR EACH ROW EXECUTE FUNCTION career_mark_first();

-- Whether a match's kept rows still answer, asked inside the ball's own statement too.
CREATE OR REPLACE FUNCTION career_kept_stands(p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM career_match c WHERE c.match_id = p_match AND NOT c.stale
                    AND c.through_seq IS NOT DISTINCT FROM (SELECT max(e.seq) FROM ball_event e WHERE e.match_id = p_match))
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

-- His runs off the bat, never a super over's nor a scorebook's (db/113, db/71): as before, from fewer balls.
CREATE OR REPLACE FUNCTION career_runs_off_bat(p_player uuid) RETURNS bigint AS $$
DECLARE v_live uuid[]; v_kept bigint; v_now bigint := 0;
BEGIN
  -- Every match that has him on strike, as the pad wrote it or as an amendment re-judged it, and is not kept as it stands.
  SELECT coalesce(array_agg(x.match_id), '{}') INTO v_live
    FROM (SELECT e.match_id FROM ball_event e WHERE e.kind = 'ball' AND e.striker_id = p_player
          UNION SELECT r.match_id FROM ball_event_rejudged r WHERE r.striker_id = p_player) x
   WHERE NOT career_kept_stands(x.match_id);
  SELECT coalesce(sum(k.runs), 0) INTO v_kept
    FROM career_kept k JOIN career_match c ON c.match_id = k.match_id AND NOT c.stale
   WHERE k.player_id = p_player AND k.bat AND NOT k.card AND k.match_id <> ALL (v_live);
  IF cardinality(v_live) > 0 THEN
    SELECT coalesce(sum(ball_runs_off_bat(b.ball_type, b.value, b.payload)), 0) INTO v_now
      FROM ball_event_career b WHERE b.match_id = ANY (v_live) AND b.kind = 'ball' AND b.striker_id = p_player;
  END IF;
  RETURN v_kept + v_now;
END $$ LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp SET jit = off;

-- His wickets, a scorebook's with them (bowler_innings_figures, db/13 and db/64).
CREATE OR REPLACE FUNCTION career_wickets_taken(p_player uuid) RETURNS bigint AS $$
DECLARE v_live uuid[]; v_kept bigint; v_now bigint := 0;
BEGIN
  SELECT coalesce(array_agg(x.match_id), '{}') INTO v_live
    FROM (SELECT DISTINCT e.match_id FROM ball_event e WHERE e.bowler_id = p_player
          -- A card names him inside itself: every match not kept that has one.
          UNION SELECT c.match_id FROM career_match c
                 WHERE c.stale AND EXISTS (SELECT 1 FROM ball_event e WHERE e.match_id = c.match_id AND e.kind = 'innings_summary')) x
   WHERE NOT career_kept_stands(x.match_id);
  SELECT coalesce(sum(k.wickets), 0) INTO v_kept
    FROM career_kept k JOIN career_match c ON c.match_id = k.match_id AND NOT c.stale
   WHERE k.player_id = p_player AND k.bowled AND k.match_id <> ALL (v_live);
  IF cardinality(v_live) > 0 THEN
    SELECT coalesce(sum(f.wickets), 0) INTO v_now
      FROM bowler_innings_figures f WHERE f.match_id = ANY (v_live) AND f.player_id = p_player;
  END IF;
  RETURN v_kept + v_now;
END $$ LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp SET jit = off;

DO $edits$
DECLARE e record; v_src text; v_acl text; i integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('milestone_watch()', 'c589b6445583656b6e3890f695945eaf',
     ARRAY['SELECT coalesce(sum(wickets), 0) INTO v_career FROM bowler_innings_figures WHERE player_id = NEW.bowler_id;'],
     ARRAY['v_career := career_wickets_taken(NEW.bowler_id);']),
    ('milestone_still_holds(uuid,text,uuid,smallint,integer)', '42dd93993c8cc45ebc072d8980105b65',
     ARRAY['coalesce((SELECT sum(f.wickets) FROM bowler_innings_figures f WHERE f.player_id = p_player), 0) >= p_value'],
     ARRAY['career_wickets_taken(p_player) >= p_value']),
    -- Whether it is his first of its kind, and the mark as it folds now.
    ('milestone_family_words(uuid,text,uuid,smallint,integer)', '62bb8ad318a155224f362357e44e7fe3', ARRAY['FROM player_milestone e '], ARRAY['FROM kept_milestone e ']),
    ('milestone_family_tell(uuid,text,uuid,smallint)', '764c66e8029ffd4db9dcf6902bea7b51', ARRAY['FROM player_milestone ms'], ARRAY['FROM kept_milestone ms'])) v(fn, was, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b[1] IN v_src) > 0;   -- a second paste
    IF md5(v_src) <> e.was THEN RAISE EXCEPTION 'db/257: % is not the body this file was written against (md5 %)', e.fn, md5(v_src); END IF;
    v_src := pg_get_functiondef(e.fn::regprocedure);
    FOR i IN 1 .. cardinality(e.a) LOOP
      IF (length(v_src) - length(replace(v_src, e.a[i], ''))) / length(e.a[i]) <> 1 THEN RAISE EXCEPTION 'db/257: % does not say once: %', e.fn, e.a[i]; END IF;
      v_src := replace(v_src, e.a[i], e.b[i]);
    END LOOP;
    EXECUTE v_src;
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/257: % lost its rights', e.fn; END IF;
  END LOOP;
END $edits$;

-- ── 2 · A coach's look-up ──────────────────────────────────────────
-- coach_lookup() (db/250): who may ask, what is logged before a line is given, whose matches count and the columns are
-- as they were. Only where the figures come from is new: his own kept lines, not every ball of his side.
DO $lookup$
DECLARE v_src text; v_acl text; i integer; j integer;
  e record;
BEGIN
  SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = 'coach_lookup(uuid)'::regprocedure;
  IF position('FROM kept_line l' IN v_src) > 0 THEN RETURN; END IF;   -- a second paste
  IF md5(v_src) <> '33889deef955cf5dac4a876e1fdf47e5' THEN RAISE EXCEPTION 'db/257: coach_lookup() is not the body this file was written against (md5 %)', md5(v_src); END IF;
  v_src := pg_get_functiondef('coach_lookup(uuid)'::regprocedure);
  i := position('  WITH log AS MATERIALIZED (' IN v_src); j := position('  SELECT v_boy.id,' IN v_src);
  IF i = 0 OR j < i THEN RAISE EXCEPTION 'db/257: coach_lookup() does not read as expected'; END IF;
  v_src := left(v_src, i - 1) || $new$  WITH mine AS MATERIALIZED (SELECT l.* FROM kept_line l WHERE l.player_id = p_player AND l.match_id = ANY (v_his)),
  bat AS (
    SELECT count(*) AS n, count(DISTINCT x.match_id) AS matches, sum(x.runs) AS runs, sum(x.balls) AS balls, sum(x.fours) AS fours, sum(x.sixes) AS sixes
      FROM mine x WHERE x.bat
  ),
  bowl AS (
    SELECT count(*) AS n, count(DISTINCT x.match_id) AS matches, sum(x.conceded) AS runs, sum(x.legal_balls) AS balls,
           sum(x.wides) AS wides, sum(x.no_balls) AS no_balls, sum(x.wickets) AS wickets
      FROM mine x WHERE x.bowl
  ),
  part AS (
    SELECT count(*) FILTER (WHERE s.bat) AS inns,
           count(*) FILTER (WHERE s.bat AND s.balls IS NULL) AS no_balls_kept,
           coalesce(sum(s.runs) FILTER (WHERE s.bat AND s.balls IS NULL), 0) AS runs_no_balls,
           count(*) FILTER (WHERE s.bat AND (s.fours IS NULL OR s.sixes IS NULL)) AS no_boundaries,
           count(*) FILTER (WHERE s.bowl AND (s.wides IS NULL OR s.no_balls IS NULL)) AS no_extras
      FROM mine s WHERE s.card
  )
$new$ || substr(v_src, j);
  FOR e IN SELECT * FROM (VALUES
    ('(SELECT count(*) FROM gone) + part.outs,', '(SELECT coalesce(sum(x.outs), 0) FROM mine x)::bigint,'),
    ('(SELECT count(*) FROM spells w WHERE w.wides IS NULL OR w.no_balls IS NULL), part.inns,', 'part.no_extras, part.inns,'),
    (E'FROM player_innings i JOIN match m ON m.id = i.match_id\n                   WHERE i.player_id = p_player AND i.match_id = ANY (v_his)',
     E'FROM kept_innings i JOIN match m ON m.id = i.match_id\n                   WHERE i.player_id = p_player AND i.bat AND i.match_id = ANY (v_his)')) v(a, b) LOOP
    IF (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a) <> 1 THEN RAISE EXCEPTION 'db/257: coach_lookup() does not say once: %', e.a; END IF;
    v_src := replace(v_src, e.a, e.b);
  END LOOP;
  EXECUTE v_src;
  IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = 'coach_lookup(uuid)'::regprocedure) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/257: coach_lookup() lost its rights'; END IF;
END $lookup$;

-- ── 3 · The passport, and 4 · the honours ──────────────────────────
-- A milestone's class, its day of sealing and whether its figure stands each worked the match's result out again,
-- for every mark. It is worked out once a match here, and these two say of it what fixture_class() (db/142) and
-- milestone_seal_at() (db/140) say: db/99 §236 (same words) holds each pair alike.
CREATE OR REPLACE FUNCTION fixture_class_of(p_match uuid, p_applied boolean, p_outcome text, p_play_outcome text, p_innings jsonb)
RETURNS TABLE (fixture_class text, no_board text) AS $$
  SELECT CASE WHEN m.competition_id IS NULL THEN 'friendly'
              WHEN c.comp_type = 'festival' THEN 'festival'
              ELSE 'competitive' END,
         CASE WHEN p_applied AND p_outcome IS DISTINCT FROM p_play_outcome THEN 'decided_off_field'
              WHEN p_outcome IS NULL OR p_outcome = 'in_progress' THEN NULL
              WHEN p_outcome = 'abandoned' THEN 'abandoned'
              WHEN p_outcome = 'no_result' THEN 'no_result'
              WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(p_innings) i WHERE i->>'revised_target' IS NOT NULL) THEN 'adjusted_target'
         END
    FROM match m LEFT JOIN competition c ON c.id = m.competition_id
   WHERE m.id = p_match
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION milestone_sealed_of(p_match uuid, p_grain text, p_innings smallint, p_result jsonb) RETURNS timestamptz AS $$
  SELECT CASE
    WHEN p_grain IN ('fifty', 'hundred', 'five_for', 'hat_trick') THEN
      CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(p_result) i WHERE (i->>'innings')::smallint = p_innings AND (i->>'sealed')::boolean IS TRUE)
           THEN (SELECT max(b.server_ts) FROM ball_event_live b WHERE b.match_id = p_match AND b.innings = p_innings AND b.kind = 'innings_end') END
    ELSE
      CASE WHEN (SELECT m.status = 'complete' FROM match m WHERE m.id = p_match) AND jsonb_array_length(p_result) > 0
                AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_result) i WHERE (i->>'sealed')::boolean IS NOT TRUE)
           THEN (SELECT max(b.server_ts) FROM ball_event_live b WHERE b.match_id = p_match AND b.kind = 'innings_end') END
  END
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

DO $edits$
DECLARE e record; v_src text; v_acl text; i integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('passport(uuid)', '0c84518fe58ecfacad3ce7ee6b49a0d3',
     ARRAY['FROM player_innings i WHERE i.player_id = p_player)', 'FROM bowler_innings_figures f WHERE f.player_id = p_player)', 'FROM player_milestone m '],
     ARRAY['FROM kept_innings i WHERE i.player_id = p_player AND i.bat)', 'FROM kept_innings f WHERE f.player_id = p_player AND f.bowled)', 'FROM kept_milestone m ']),
    -- db/255's body.
    ('recognition(uuid)', 'bff1f53a343deaa5114d54835a926c2b',
     ARRAY[E'    mx AS MATERIALIZED (', E'FROM (SELECT DISTINCT ms.match_id FROM ms) d\n        LEFT JOIN LATERAL fixture_class(d.match_id) f ON true),',
           'sa_date(milestone_seal_at(g.match_id, g.grain, g.innings)) AS sealed_on', E'                FROM ms) g)'],
     ARRAY[E'    rx AS MATERIALIZED (\n      SELECT d.match_id, r.decision_applied, r.outcome, r.play_outcome, r.innings\n        FROM (SELECT DISTINCT ms.match_id FROM ms) d LEFT JOIN LATERAL match_result_compute(d.match_id) r ON true),\n    mx AS MATERIALIZED (',
           E'FROM rx d\n        LEFT JOIN LATERAL fixture_class_of(d.match_id, d.decision_applied, d.outcome, d.play_outcome, d.innings) f ON true),',
           'sa_date(milestone_sealed_of(g.match_id, g.grain, g.innings, rx.innings)) AS sealed_on', E'                FROM ms) g JOIN rx ON rx.match_id = g.match_id)'])) v(fn, was, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b[1] IN v_src) > 0;   -- a second paste
    IF md5(v_src) <> e.was THEN RAISE EXCEPTION 'db/257: % is not the body this file was written against (md5 %)', e.fn, md5(v_src); END IF;
    v_src := pg_get_functiondef(e.fn::regprocedure);
    FOR i IN 1 .. cardinality(e.a) LOOP
      IF (length(v_src) - length(replace(v_src, e.a[i], ''))) / length(e.a[i]) <> 1 THEN RAISE EXCEPTION 'db/257: % does not say once: %', e.fn, e.a[i]; END IF;
      v_src := replace(v_src, e.a[i], e.b[i]);
    END LOOP;
    EXECUTE v_src;
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/257: % lost its rights', e.fn; END IF;
  END LOOP;
END $edits$;

-- Compiling the honours' statement (JIT) took four times as long as running it.
ALTER FUNCTION recognition(uuid) SET jit = off;

-- ── 9 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE f text; r text;
  own constant text[] := ARRAY['career_mark_first()', 'career_kept_stands(uuid)', 'career_runs_off_bat(uuid)', 'career_wickets_taken(uuid)',
                               'fixture_class_of(uuid,boolean,text,text,jsonb)', 'milestone_sealed_of(uuid,text,smallint,jsonb)'];
BEGIN
  FOREACH f IN ARRAY own LOOP
    FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
      CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r);
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner) THEN
      RAISE EXCEPTION 'db/257: somebody but its owner may call %', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
