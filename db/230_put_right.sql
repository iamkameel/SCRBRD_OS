-- ══════════════════════════════════════════════════════════════════
--  230 · Put right where the person stands
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel's call of 25 Dec 2026: a slip is put right where the
-- person stands. Three things nobody could correct once they were written.
--
-- 1 · A TRAINING SESSION cancelled, put back on, or moved to another day, time
--     or place. By whoever may arrange one: db/09's own update policy asks
--     team.manage at that side, and it is not touched. The rules are a trigger's,
--     so they hold whoever writes the row:
--       * one whose register is marked, or with a load written against it, took
--         place: it is not cancelled (register_marked), nor moved to a day to come;
--       * a cancelled one is put back on before anything else of it changes, and
--         takes no register and no load (session_cancelled);
--       * one still to come is not moved into the past (starts_in_past).
--     The side is told once for each change, in one notice with the old and the
--     new: read with team.read, as the session is, so by those who could see it
--     and nobody else. Nothing the coach wrote about it is repeated, so no child
--     is named. One that is over changes quietly. A resend changes nothing and
--     tells nobody.
--
-- 2 · A GROUND, by whoever may add one (facility.manage, the table's own update
--     policy). Its name corrected: every match and session on it reads the new
--     one and nobody is told. Or RETIRED: its past matches keep it, and nothing
--     new is put on it, nor on a pitch of it. One with a match or a session still
--     to come is not retired until that is moved, and the refusal names what is
--     in the way (ground_in_the_way). Times it was offered for are withdrawn.
--     It can be brought back.
--
-- No role, capability or policy changes.
--
-- TO PASTE: after db/229, as the schema owner, as one run, before the app that asks
-- for it. Safe to paste twice. Its proof is db/99 §210.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('sa_date(timestamptz)') IS NULL OR to_regclass('load_entry') IS NULL
     OR to_regprocedure('fixture_ends_at(timestamptz,text,text,integer)') IS NULL
     OR to_regclass('ground_window') IS NULL OR to_regprocedure('notification_contract()') IS NULL OR to_regclass('hurt_off') IS NULL THEN
    RAISE EXCEPTION 'db/230 needs db/60, db/89, db/128 and db/226: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'training_session'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/230: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · A training session, put right ──────────────────────────────
/** The day, time and place of a session, as a notice says them. */
CREATE OR REPLACE FUNCTION training_when(p_at timestamptz, p_ground uuid, p_venue text) RETURNS text AS $$
  SELECT to_char(p_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon "at" HH24:MI')
      || coalesce(', ' || coalesce((SELECT g.name FROM ground g WHERE g.id = p_ground), nullif(btrim(p_venue), '')), '')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION training_session_rules() RETURNS trigger AS $$
DECLARE v_took_place boolean;
BEGIN
  IF NEW.cancelled AND OLD.cancelled AND (NEW.starts_at, NEW.venue, NEW.ground_id) IS DISTINCT FROM (OLD.starts_at, OLD.venue, OLD.ground_id) THEN
    RAISE EXCEPTION 'session_cancelled' USING ERRCODE = 'check_violation';
  END IF;
  -- The row is this transaction's by now, so a register being marked has landed or waits.
  v_took_place := EXISTS (SELECT 1 FROM training_attendance a WHERE a.session_id = NEW.id)
               OR EXISTS (SELECT 1 FROM load_entry e WHERE e.training_session_id = NEW.id);
  IF NEW.cancelled AND NOT OLD.cancelled AND v_took_place THEN
    RAISE EXCEPTION 'register_marked' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.starts_at IS DISTINCT FROM OLD.starts_at THEN
    IF OLD.starts_at > now() AND NEW.starts_at <= now() THEN
      RAISE EXCEPTION 'starts_in_past' USING ERRCODE = 'check_violation';
    ELSIF OLD.starts_at <= now() AND NEW.starts_at > now() AND v_took_place THEN
      RAISE EXCEPTION 'register_marked' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A cancelled session takes no register and no load. */
CREATE OR REPLACE FUNCTION training_session_is_on() RETURNS trigger AS $$
DECLARE v_session uuid := (to_jsonb(NEW) ->> CASE WHEN TG_TABLE_NAME = 'load_entry' THEN 'training_session_id' ELSE 'session_id' END)::uuid;
        v_off boolean;
BEGIN
  IF v_session IS NOT NULL THEN
    SELECT t.cancelled INTO v_off FROM training_session t WHERE t.id = v_session FOR SHARE;
    IF v_off THEN RAISE EXCEPTION 'session_cancelled' USING ERRCODE = 'check_violation'; END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The side told, once for each change to a session still to come. */
CREATE OR REPLACE FUNCTION training_session_tell() RETURNS trigger AS $$
DECLARE
  v_was text := training_when(OLD.starts_at, OLD.ground_id, OLD.venue);
  v_now text := training_when(NEW.starts_at, NEW.ground_id, NEW.venue);
  v_title text; v_body text;
BEGIN
  IF greatest(OLD.starts_at, NEW.starts_at) <= now() THEN RETURN NULL; END IF;
  IF NEW.cancelled AND NOT OLD.cancelled THEN
    v_title := 'Training cancelled · ' || NEW.team_code;
    v_body  := NEW.team_code || ' training on ' || v_was || ', is cancelled.';
  ELSIF OLD.cancelled AND NOT NEW.cancelled THEN
    v_title := 'Training back on · ' || NEW.team_code;
    v_body  := NEW.team_code || ' training, cancelled, is back on: ' || v_now || '.';
  ELSIF NOT NEW.cancelled AND v_now IS DISTINCT FROM v_was THEN
    v_title := 'Training changed · ' || NEW.team_code;
    v_body  := NEW.team_code || ' training is now on ' || v_now || '. It was ' || v_was || '.';
  ELSE
    RETURN NULL;
  END IF;
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                            required_capability, is_public, subject_kind, subject_id, expires_at)
  VALUES (NEW.school_id, NEW.team_code, 'team', 'fixture', 'medium', v_title, v_body,
          'team.read', false, 'training', NEW.id, greatest(OLD.starts_at, NEW.starts_at) + interval '1 day');
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER training_session_ruled BEFORE UPDATE ON training_session
  FOR EACH ROW EXECUTE FUNCTION training_session_rules();
CREATE OR REPLACE TRIGGER training_session_told AFTER UPDATE ON training_session
  FOR EACH ROW EXECUTE FUNCTION training_session_tell();
CREATE OR REPLACE TRIGGER training_attendance_is_on BEFORE INSERT OR UPDATE ON training_attendance
  FOR EACH ROW EXECUTE FUNCTION training_session_is_on();
CREATE OR REPLACE TRIGGER load_entry_session_is_on BEFORE INSERT ON load_entry
  FOR EACH ROW EXECUTE FUNCTION training_session_is_on();

-- ── 2 · A ground's name, and a ground retired ──────────────────────
ALTER TABLE ground ADD COLUMN IF NOT EXISTS retired_at timestamptz;
ALTER TABLE ground ADD COLUMN IF NOT EXISTS retired_by uuid REFERENCES app_user(id) ON DELETE SET NULL;
COMMENT ON COLUMN ground.retired_at IS 'db/230: when the school stopped using it. Its matches keep it; no match, session or offered time is put on it while this is set.';

/** Retired, or a pitch on a field that is. Locks what it reads, so a retirement and a booking cannot both land. */
CREATE OR REPLACE FUNCTION ground_is_retired(p_ground uuid) RETURNS boolean AS $$
DECLARE g uuid := p_ground; v_at timestamptz; v_up uuid; i integer := 0;
BEGIN
  WHILE g IS NOT NULL AND i < 16 LOOP
    SELECT x.retired_at, x.parent_id INTO v_at, v_up FROM ground x WHERE x.id = g FOR SHARE;
    IF v_at IS NOT NULL THEN RETURN true; END IF;
    g := v_up; i := i + 1;
  END LOOP;
  RETURN false;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What is still to come on it, or on a pitch of it: the first five named, then how many more. NULL is nothing. */
CREATE OR REPLACE FUNCTION ground_in_the_way(p_ground uuid) RETURNS text AS $$
  WITH RECURSIVE t(id, n) AS (
    SELECT p_ground, 0 UNION SELECT g.id, t.n + 1 FROM ground g JOIN t ON g.parent_id = t.id WHERE t.n < 16),
  x AS (
    SELECT m.starts_at AS at, coalesce(fixture_side_label(m.school_id, m.team_code), m.team_code, 'A side') || ' v ' || m.opponent
           || CASE WHEN m.status = 'postponed' THEN ', postponed' ELSE ', ' || to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon "at" HH24:MI') END AS said
      FROM match m
     WHERE m.ground_id IN (SELECT t.id FROM t)
       AND (m.status = 'postponed' OR (m.status IN ('scheduled', 'live') AND fixture_ends_at(m.starts_at, m.sport, m.format, m.overs) > now()))
    UNION ALL
    SELECT s.starts_at, s.team_code || ' training, ' || to_char(s.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon "at" HH24:MI')
      FROM training_session s
     WHERE s.ground_id IN (SELECT t.id FROM t) AND NOT s.cancelled AND s.starts_at + make_interval(mins => s.duration_min) > now()),
  y AS (SELECT x.*, row_number() OVER (ORDER BY x.at, x.said) AS k, count(*) OVER () AS n FROM x)
  SELECT string_agg(y.said, '; ' ORDER BY y.k) FILTER (WHERE y.k <= 5) || CASE WHEN max(y.n) > 5 THEN '; and ' || (max(y.n) - 5) || ' more' ELSE '' END FROM y
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION ground_retire_rules() RETURNS trigger AS $$
DECLARE v text;
BEGIN
  IF NEW.retired_at IS NOT NULL AND OLD.retired_at IS NULL THEN
    v := ground_in_the_way(NEW.id);
    IF v IS NOT NULL THEN
      RAISE EXCEPTION '%', v USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = 'ground', CONSTRAINT = 'ground_in_the_way';
    END IF;
    DELETE FROM ground_window w WHERE w.ground_id = NEW.id AND w.starts_at > now();   -- an offer of a ground nobody can use
  END IF;
  IF NEW.name IS DISTINCT FROM OLD.name THEN
    -- A session says its place in words: the ones on this ground follow it, and nobody is told of a spelling.
    UPDATE training_session t SET venue = NEW.name WHERE t.ground_id = NEW.id AND t.venue IS NOT DISTINCT FROM OLD.name AND NOT t.cancelled;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER ground_retire_ruled AFTER UPDATE ON ground
  FOR EACH ROW EXECUTE FUNCTION ground_retire_rules();

/** A retired ground can't be chosen: not for a match put on it, moved on it or put back on, nor for an offered time. */
CREATE OR REPLACE FUNCTION ground_still_used() RETURNS trigger AS $$
BEGIN
  IF ground_is_retired(NEW.ground_id) THEN
    RAISE EXCEPTION 'That ground is retired. Choose another, or bring it back into use on Fields.'
      USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = TG_TABLE_NAME, CONSTRAINT = 'ground_retired';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER match_ground_still_used_new BEFORE INSERT ON match
  FOR EACH ROW WHEN (NEW.ground_id IS NOT NULL AND NEW.status IN ('scheduled', 'live', 'postponed')) EXECUTE FUNCTION ground_still_used();
CREATE OR REPLACE TRIGGER match_ground_still_used BEFORE UPDATE ON match
  FOR EACH ROW WHEN (NEW.ground_id IS NOT NULL AND NEW.status IN ('scheduled', 'postponed')
                     AND (NEW.ground_id, NEW.starts_at, NEW.status) IS DISTINCT FROM (OLD.ground_id, OLD.starts_at, OLD.status))
  EXECUTE FUNCTION ground_still_used();
CREATE OR REPLACE TRIGGER ground_window_still_used BEFORE INSERT ON ground_window
  FOR EACH ROW EXECUTE FUNCTION ground_still_used();

/** A place typed as one of the school's grounds is that ground, so retiring it finds the session. */
CREATE OR REPLACE FUNCTION training_session_place() RETURNS trigger AS $$
DECLARE g ground%ROWTYPE;
BEGIN
  IF NEW.ground_id IS NULL AND NEW.venue IS NOT NULL AND NOT NEW.cancelled THEN
    SELECT x.* INTO g FROM ground x
     WHERE x.school_id = NEW.school_id AND x.retired_at IS NULL AND lower(x.name) = lower(btrim(NEW.venue)) LIMIT 1;
    IF FOUND THEN NEW.ground_id := g.id; NEW.venue := g.name; END IF;
  END IF;
  IF NEW.ground_id IS NOT NULL AND NOT NEW.cancelled AND ground_is_retired(NEW.ground_id) THEN
    RAISE EXCEPTION 'ground_retired' USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = 'training_session', CONSTRAINT = 'ground_retired';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER training_session_placed_new BEFORE INSERT ON training_session
  FOR EACH ROW EXECUTE FUNCTION training_session_place();
CREATE OR REPLACE TRIGGER training_session_placed BEFORE UPDATE ON training_session
  FOR EACH ROW WHEN ((NEW.ground_id, NEW.venue, NEW.starts_at, NEW.cancelled) IS DISTINCT FROM (OLD.ground_id, OLD.venue, OLD.starts_at, OLD.cancelled))
  EXECUTE FUNCTION training_session_place();

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY[]::text[];
  own constant text[] := ARRAY['training_when(timestamptz,uuid,text)', 'training_session_rules()', 'training_session_is_on()', 'training_session_tell()',
    'ground_is_retired(uuid)', 'ground_in_the_way(uuid)', 'ground_retire_rules()', 'ground_still_used()', 'training_session_place()'];
BEGIN
  FOREACH f IN ARRAY app || own LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    IF f = ANY (app) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (f = ANY (app) AND a.grantee = 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/230: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
