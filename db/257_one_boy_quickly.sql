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

-- ── 9 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE f text; r text;
  own constant text[] := ARRAY['career_mark_first()', 'career_kept_stands(uuid)', 'career_runs_off_bat(uuid)', 'career_wickets_taken(uuid)'];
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
