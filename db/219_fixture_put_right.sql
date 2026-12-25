-- ══════════════════════════════════════════════════════════════════
--  219 · A fixture put right before play, and everybody who would come
--        told of a change; an official told of his duty
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. A fixture arranged with the wrong side, opponent, format or
-- overs could only be called off and arranged again, which told its families
-- it was off. And a fixture given a new time or ground told only the families
-- who had answered, and the lift drivers.
--
-- ── 1 · WHAT MAY CHANGE, AND UNTIL WHEN ─────────────────────────────
-- Who is match_update's question (db/09, fixture.update), unchanged. The side,
-- the opponent, the format and the overs may be put right while the fixture is
-- scheduled or postponed and the scorer's pad has not begun: no ball, and no
-- playing conditions fixed for it (match_conditions, which hold the overs the
-- pad scores to). After that match_put_right() refuses, constraint
-- match_put_right_before_play. A script with nobody signed in is held to the
-- log, not to the status.
--
-- ── 2 · WHAT A CHANGED SIDE LEAVES BEHIND ───────────────────────────
-- Nothing that belonged to the wrong side is carried to the right one. When
-- an end's school or team changes, in the same transaction:
--   * the boys picked for that end come off the sheet (withdrawn, as a coach
--     taking them off does; the rows stay);
--   * an answer about availability from a boy who is not of the new side is
--     kept in the history and taken off the fixture, so the new side's coach
--     does not read another side's reasons;
--   * a lift offered for that end is ended, its driver and riders told by the
--     lift's own notice (lift_offer_end()).
-- The toss, the ground, the bus and the officials stay as they are.
--
-- ── 3 · WHO IS TOLD ─────────────────────────────────────────────────
-- match_change_told(), after the change, on a fixture not yet played:
--   * each side on SCRBRD, home and visiting, one notice to the side as
--     fixture_status_notices() writes them (db/133): kind fixture, scope team,
--     fixture.read, about the match. So the whole side's families and pupils
--     read it, whether or not they answered, and a boy of another side who is
--     on the sheet reads it with his parents (fixture_end_reach()). It says
--     what it is now and what it was. Not said when the same update postpones
--     it, calls it off or puts it back on: db/133 says that.
--   * a side the fixture is no longer for, that it isn't theirs. It is not
--     told whose it is now unless that is another side of its own school;
--   * the officials on it who have an account, each by name (recipient_id):
--     of a change, and of a postponement, a calling off and a putting back on,
--     which until now told them nothing.
-- A family that had answered is asked to answer again as before (db/65).
--
-- match_official_told(): somebody put on a fixture as umpire, scorer or
-- referee, or taken off it, is told. An official may hold no other role at the
-- school, or none once he is taken off, so notification_official_told lets the
-- one person named read a notice about a fixture he is or was appointed to.
--
-- ── 4 · WHAT MOVES ──────────────────────────────────────────────────
--   + match_put_right(), match_change_told(), match_official_told(),
--     match_side_tell(uuid,uuid,text,text,text,timestamptz),
--     match_official_tell(uuid,uuid,text,text), official_notice_is_mine(uuid,uuid)
--   + triggers match_put_right, match_change_told (match),
--     match_official_told (match_official)
--   + policy notification_official_told (SELECT)
-- No table or column changes. Its proof is db/99 §199.
--
-- TO PASTE: after db/213, as the schema owner, as one run. Safe twice.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('fixture_status_notices(uuid,text,text)') IS NULL OR to_regprocedure('lift_offer_end(uuid,text,text,uuid,boolean)') IS NULL
     OR to_regprocedure('availability_fixture_words(timestamptz,uuid,text,integer)') IS NULL
        AND to_regprocedure('availability_fixture_words(timestamptz,uuid,text,smallint)') IS NULL
     OR to_regclass('match_conditions') IS NULL THEN
    RAISE EXCEPTION 'db/219 needs the files up to db/213: paste them first';
  END IF;
END $guard$;

-- ── 1 and 2 · Put right, or refused ──────────────────────────────
CREATE OR REPLACE FUNCTION match_put_right() RETURNS trigger AS $$
DECLARE
  e record;
  o record;
BEGIN
  IF (OLD.school_id, OLD.team_code, OLD.away_school_id, OLD.away_team_code, OLD.opponent, OLD.format, OLD.overs)
     IS NOT DISTINCT FROM
     (NEW.school_id, NEW.team_code, NEW.away_school_id, NEW.away_team_code, NEW.opponent, NEW.format, NEW.overs) THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = NEW.id)
     OR EXISTS (SELECT 1 FROM match_conditions c WHERE c.match_id = NEW.id) THEN
    RAISE EXCEPTION 'Scoring has started, so the side, the opponent, the format and the overs stay as they are.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'match_put_right_before_play';
  END IF;
  IF app_user_id() IS NOT NULL AND NEW.status NOT IN ('scheduled', 'postponed') THEN
    RAISE EXCEPTION 'Only a fixture still to be played is put right; this one is %.',
        CASE NEW.status WHEN 'abandoned' THEN 'called off' WHEN 'complete' THEN 'finished' ELSE NEW.status END
      USING ERRCODE = 'check_violation', CONSTRAINT = 'match_put_right_before_play';
  END IF;

  FOR e IN SELECT x.* FROM (VALUES
             ('home', OLD.school_id, OLD.team_code, NEW.school_id, NEW.team_code),
             ('away', OLD.away_school_id, OLD.away_team_code, NEW.away_school_id, NEW.away_team_code))
             x(side, was_school, was_team, now_school, now_team)
            WHERE x.was_school IS NOT NULL
              AND (x.was_school, x.was_team) IS DISTINCT FROM (x.now_school, x.now_team) LOOP
    UPDATE match_squad SET withdrawn = true WHERE match_id = NEW.id AND side = e.side AND NOT withdrawn;

    WITH gone AS (
      DELETE FROM match_availability a USING player p
       WHERE a.match_id = NEW.id AND a.school_id = e.was_school AND p.id = a.player_id
         AND (p.school_id, p.team_code) IS DISTINCT FROM (e.now_school, e.now_team)
      RETURNING a.*)
    INSERT INTO match_availability_history
      (match_id, player_id, school_id, status, reason_kind, note, declared_by, declared_at,
       fixture_starts_at, fixture_ground_id, fixture_format, fixture_overs, superseded_by, was_stale)
    SELECT g.match_id, g.player_id, g.school_id, g.status, g.reason_kind, g.note, g.declared_by, g.declared_at,
           g.fixture_starts_at, g.fixture_ground_id, g.fixture_format, g.fixture_overs, app_user_id(), true
      FROM gone g;

    FOR o IN SELECT l.id FROM lift_offer l
              WHERE l.match_id = NEW.id AND l.school_id = e.was_school
                AND l.team_code IS NOT DISTINCT FROM e.was_team AND l.state IN ('open', 'closed') LOOP
      PERFORM lift_offer_end(o.id, 'void', 'fixture', app_user_id(), true);
    END LOOP;
  END LOOP;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · Told ─────────────────────────────────────────────────────
-- The two writers. Not definers: only the triggers below call them, as the
-- owner, as db/133's triggers call fixture_status_notices().
-- One notice to a side.
CREATE OR REPLACE FUNCTION match_side_tell(p_match uuid, p_school uuid, p_team text, p_title text, p_body text, p_life timestamptz) RETURNS void AS $$
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability,
                            is_public, subject_kind, subject_id, expires_at)
  VALUES (p_school, p_team, 'team', 'fixture', 'medium', p_title, p_body, 'fixture.read', false, 'match', p_match, p_life)
$$ LANGUAGE sql SET search_path = pg_catalog, public, pg_temp;
-- One to an official who has an account: to the person named, or (NULL) to each
-- on the fixture. Kind system: a scorer may be a pupil, and a private notice to
-- a pupil is only ever the system's own (db/57, SG-9).
CREATE OR REPLACE FUNCTION match_official_tell(p_match uuid, p_person uuid, p_title text, p_body text) RETURNS void AS $$
  INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability,
                            is_public, subject_kind, subject_id, recipient_id, expires_at)
  SELECT m.school_id, 'school', 'system', 'medium', p_title, p_body, 'fixture.read', false, 'match', m.id, d.person_id,
         greatest(m.starts_at, now()) + interval '7 days'
    FROM match m
    JOIN (SELECT p_person AS person_id WHERE p_person IS NOT NULL
          UNION SELECT o.person_id FROM match_official o
                 WHERE p_person IS NULL AND o.match_id = p_match AND NOT o.withdrawn AND o.person_id IS NOT NULL) d ON true
   WHERE m.id = p_match
$$ LANGUAGE sql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION match_change_told() RETURNS trigger AS $$
DECLARE
  V_CODE constant text := '^(U(9|10|11|12|13|14|15|16|17|18|19)[A-F]?|([1-9]|1[0-9]|20)XI)$';
  v_status boolean := NEW.status IS DISTINCT FROM OLD.status;
  v_when text := to_char(NEW.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon "at" HH24:MI');
  v_was  text := to_char(OLD.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon "at" HH24:MI');
  v_day  text := to_char(OLD.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon');
  v_ground text := (SELECT g.name FROM ground g WHERE g.id = NEW.ground_id);
  v_length text := concat_ws(', ', NEW.format, NEW.overs || ' overs');
  v_oldlen text := concat_ws(', ', OLD.format, OLD.overs || ' overs');
  v_life timestamptz := greatest(NEW.starts_at, now()) + interval '7 days';
  v_full text := coalesce(fixture_side_label(NEW.school_id, NEW.team_code), 'A side') || ' v ' || NEW.opponent;
  -- Why, where the database knows: a knockout's result was corrected (progression_check(), below).
  v_why text := coalesce(nullif(current_setting('scrbrd.match_change_why', true), '') || ' ', '');
  v_facts text;
  v_other text;
  v_oldother text;
  v_new boolean;
  v_body text;
  t record;
BEGIN
  -- A record put straight after its day tells nobody.
  IF NEW.starts_at <= now() AND OLD.starts_at <= now() THEN RETURN NULL; END IF;

  -- What moved, that both sides and the officials hear the same way.
  v_facts := concat_ws('; ',
    CASE WHEN NEW.starts_at IS DISTINCT FROM OLD.starts_at THEN 'it is now on ' || v_when || ' (it was ' || v_was || ')' END,
    CASE WHEN NEW.ground_id IS DISTINCT FROM OLD.ground_id THEN
      CASE WHEN v_ground IS NULL THEN 'the ground is to be confirmed' ELSE 'it is now at ' || v_ground END
        || coalesce(' (it was ' || (SELECT g.name FROM ground g WHERE g.id = OLD.ground_id) || ')', '') END,
    CASE WHEN (NEW.format, NEW.overs) IS DISTINCT FROM (OLD.format, OLD.overs) THEN
      'it is now ' || v_length || coalesce(' (it was ' || nullif(v_oldlen, '') || ')', '') END);

  -- An end the fixture is no longer for.
  FOR t IN SELECT x.* FROM (VALUES
             (OLD.school_id, OLD.team_code, NEW.school_id, NEW.team_code, OLD.opponent),
             (OLD.away_school_id, OLD.away_team_code, NEW.away_school_id, NEW.away_team_code,
              coalesce(fixture_side_label(OLD.school_id, OLD.team_code), 'another side')))
             x(school, team, now_school, now_team, versus)
            WHERE x.school IS NOT NULL AND x.team ~ V_CODE
              AND (x.school, x.team) IS DISTINCT FROM (x.now_school, x.now_team)
              AND NOT EXISTS (SELECT 1 FROM (VALUES (NEW.school_id, NEW.team_code), (NEW.away_school_id, NEW.away_team_code)) s(school, team)
                               WHERE s.school = x.school AND s.team = x.team) LOOP
    PERFORM match_side_tell(NEW.id, t.school, t.team, 'Not your match · ' || t.team || ' v ' || t.versus,
            t.team || ' v ' || t.versus || ' on ' || v_day || CASE WHEN v_why = '' THEN ' was put down for the wrong side. ' ELSE '. ' || v_why END
              || CASE WHEN t.now_school = t.school AND t.now_team IS NOT NULL THEN t.now_team || ' play it, not ' || t.team || '.'
                      ELSE t.team || ' do not play it.' END, v_life);
  END LOOP;

  IF NOT v_status AND NEW.status IN ('scheduled', 'postponed') THEN
    FOR t IN SELECT x.* FROM (VALUES
               (NEW.school_id, NEW.team_code, OLD.school_id, OLD.team_code, true),
               (NEW.away_school_id, NEW.away_team_code, OLD.away_school_id, OLD.away_team_code, false))
               x(school, team, was_school, was_team, home)
              WHERE x.school IS NOT NULL AND x.team ~ V_CODE LOOP
      v_new := (t.school, t.team) IS DISTINCT FROM (t.was_school, t.was_team);
      v_other    := CASE WHEN t.home THEN NEW.opponent ELSE coalesce(fixture_side_label(NEW.school_id, NEW.team_code), 'another side') END;
      v_oldother := CASE WHEN t.home THEN OLD.opponent ELSE coalesce(fixture_side_label(OLD.school_id, OLD.team_code), 'another side') END;
      IF v_new THEN
        v_body := t.team || ' v ' || v_other
          || CASE WHEN NEW.status = 'postponed' THEN ' is postponed; you will be told when it has a new date.'
                  ELSE ' is on ' || v_when || coalesce(' at ' || v_ground, '') || coalesce(', ' || nullif(v_length, ''), '') || '.' END;
      ELSE
        v_body := concat_ws('; ', CASE WHEN v_other IS DISTINCT FROM v_oldother THEN 'it is now against ' || v_other || ' (it was ' || v_oldother || ')' END,
                            nullif(v_facts, ''));
        CONTINUE WHEN v_body = '';
        v_body := t.team || ' v ' || v_other || CASE WHEN NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.status = 'postponed' THEN '' ELSE ' on ' || v_day END
          || ' has changed: ' || v_body || '.';
      END IF;
      PERFORM match_side_tell(NEW.id, t.school, t.team,
              CASE WHEN v_new THEN 'Your match · ' ELSE 'Changed · ' END || t.team || ' v ' || v_other,
              v_why || v_body, v_life);
    END LOOP;
    v_body := concat_ws('; ', CASE WHEN (NEW.school_id, NEW.team_code, NEW.opponent) IS DISTINCT FROM (OLD.school_id, OLD.team_code, OLD.opponent)
                                   THEN 'it is now ' || v_full END, nullif(v_facts, ''));
    IF v_body <> '' THEN
      PERFORM match_official_tell(NEW.id, NULL, 'Changed · ' || v_full, 'The match you are down for on ' || v_day || ' has changed: ' || v_body || '.');
    END IF;
  ELSIF v_status AND NEW.status = 'postponed' THEN
    PERFORM match_official_tell(NEW.id, NULL, 'Postponed · ' || v_full, v_full || ', set for ' || v_was || ', is postponed. You stay down for it.');
  ELSIF v_status AND NEW.status = 'abandoned' THEN
    PERFORM match_official_tell(NEW.id, NULL, 'Called off · ' || v_full, v_full || ' on ' || v_day || ' is called off. You are not needed.');
  ELSIF v_status AND NEW.status = 'scheduled' AND OLD.status IN ('postponed', 'abandoned') THEN
    PERFORM match_official_tell(NEW.id, NULL, 'Back on · ' || v_full, v_full || ' is back on: ' || v_when || coalesce(' at ' || v_ground, '') || '. You are still down for it.');
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- An official put on a fixture, or taken off it.
CREATE OR REPLACE FUNCTION match_official_told() RETURNS trigger AS $$
DECLARE
  m match%ROWTYPE;
  v_duty text := CASE NEW.duty WHEN 'third_umpire' THEN 'third umpire' ELSE NEW.duty END;
  v_match text;
  v_on boolean := NOT NEW.withdrawn;
BEGIN
  IF NEW.person_id IS NULL OR NEW.person_id IS NOT DISTINCT FROM app_user_id() THEN RETURN NULL; END IF;
  SELECT * INTO m FROM match x WHERE x.id = NEW.match_id;
  IF NOT FOUND OR m.starts_at <= now() OR m.status IN ('complete', 'abandoned') THEN RETURN NULL; END IF;
  v_match := coalesce(fixture_side_label(m.school_id, m.team_code), 'A side') || ' v ' || m.opponent;
  PERFORM match_official_tell(m.id, NEW.person_id,
          CASE WHEN v_on THEN 'You are the ' || v_duty || ' · ' ELSE 'You are not needed as ' || v_duty || ' · ' END || v_match,
          v_match || ', ' || to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon "at" HH24:MI')
            || coalesce(' at ' || (SELECT g.name FROM ground g WHERE g.id = m.ground_id), '')
            || CASE WHEN v_on THEN '. You are down as ' || v_duty || '. If you can''t be there, tell the school.'
                    ELSE '. You have been taken off as ' || v_duty || '.' END);
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A notice about a fixture the reader is, or was, appointed to.
CREATE OR REPLACE FUNCTION official_notice_is_mine(p_subject uuid, p_recipient uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND p_recipient = app_user_id() AND EXISTS (
    SELECT 1 FROM match_official o WHERE o.match_id = p_subject AND o.person_id = app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP POLICY IF EXISTS notification_official_told ON notification;
CREATE POLICY notification_official_told ON notification FOR SELECT USING (
  kind = 'system' AND subject_kind = 'match' AND subject_person_id IS NULL
  AND recipient_id = app_user_id() AND official_notice_is_mine(subject_id, recipient_id));

DROP TRIGGER IF EXISTS match_put_right ON match;
CREATE TRIGGER match_put_right BEFORE UPDATE OF school_id, team_code, away_school_id, away_team_code, opponent, format, overs ON match
  FOR EACH ROW EXECUTE FUNCTION match_put_right();
DROP TRIGGER IF EXISTS match_change_told ON match;
CREATE TRIGGER match_change_told AFTER UPDATE OF school_id, team_code, away_school_id, away_team_code, opponent, starts_at, ground_id, format, overs, status ON match
  FOR EACH ROW EXECUTE FUNCTION match_change_told();
DROP TRIGGER IF EXISTS match_official_told_on ON match_official;
CREATE TRIGGER match_official_told_on AFTER INSERT ON match_official
  FOR EACH ROW WHEN (NOT NEW.withdrawn) EXECUTE FUNCTION match_official_told();
DROP TRIGGER IF EXISTS match_official_told_off ON match_official;
CREATE TRIGGER match_official_told_off AFTER UPDATE OF withdrawn ON match_official
  FOR EACH ROW WHEN (NEW.withdrawn AND NOT OLD.withdrawn) EXECUTE FUNCTION match_official_told();

-- A knockout fixture whose side follows a corrected result was told to its two
-- sides by progression_check() (db/72). match_change_told() tells them now, and
-- the side that no longer plays, so that nobody is told twice: progression_check()
-- hands it the reason instead. Edited in place, its md5 checked first.
DO $progression$
DECLARE v_src text; v_def text; v_acl text; i int; j int;
  V_ASK constant text := $q$        IF x.side = 'home' THEN
          UPDATE match SET school_id = w.school_id$q$;
  V_FROM constant text := $q$        -- Both schools are told: the side that comes in and the side it meets.$q$;
  V_TO constant text := $q$        -- ...and the organiser, where the competition has a school.$q$;
BEGIN
  SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = 'progression_check(uuid)'::regprocedure;
  IF position('scrbrd.match_change_why' IN v_src) > 0 THEN RETURN; END IF;       -- a second paste
  IF md5(v_src) <> '9926c27b3a10e2bfa9f73f8a2da9d5d0' THEN
    RAISE EXCEPTION 'db/219: progression_check() is not db/72''s (md5 %); read what changed it, then move its hash', md5(v_src);
  END IF;
  v_def := pg_get_functiondef('progression_check(uuid)'::regprocedure);
  i := position(V_FROM IN v_def); j := position(V_TO IN v_def);
  IF i = 0 OR j < i OR (length(v_def) - length(replace(v_def, V_ASK, ''))) <> length(V_ASK) THEN RAISE EXCEPTION 'db/219: progression_check() does not hold its anchors'; END IF;
  v_def := left(v_def, i - 1) || $q$        PERFORM set_config('scrbrd.match_change_why', '', true);   -- db/219: the sides are told by match_change_told()
$q$ || substr(v_def, j);
  v_def := replace(v_def, V_ASK, $q$        PERFORM set_config('scrbrd.match_change_why', 'The result of ' || v_from || ' was corrected.', true);
$q$ || V_ASK);
  EXECUTE v_def;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'progression_check(uuid)'::regprocedure AND p.prosecdef AND p.proacl::text IS NOT DISTINCT FROM v_acl
                    AND position('A knockout fixture''''s side has changed' IN p.prosrc) = 0 AND position('A knockout fixture was re-resolved' IN p.prosrc) > 0) THEN
    RAISE EXCEPTION 'db/219: progression_check() is not as this file leaves it, or lost its rights';
  END IF;
END $progression$;

DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['match_put_right()', 'match_change_told()', 'match_official_told()', 'match_official_tell(uuid,uuid,text,text)', 'match_side_tell(uuid,uuid,text,text,text,timestamptz)', 'official_notice_is_mine(uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
END $grants$;
GRANT EXECUTE ON FUNCTION official_notice_is_mine(uuid, uuid) TO scrbrd_app;

DO $check$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_trigger WHERE tgname IN ('match_put_right', 'match_change_told', 'match_official_told_on', 'match_official_told_off') AND tgenabled = 'O';
  IF n <> 4 THEN RAISE EXCEPTION 'db/219: % of its 4 triggers are on', n; END IF;
  IF has_function_privilege('scrbrd_app', 'match_official_tell(uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('scrbrd_app', 'match_side_tell(uuid,uuid,text,text,text,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/219: the application may write these notices itself';
  END IF;
END $check$;

RESET lock_timeout;
