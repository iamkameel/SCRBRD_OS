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
-- No role, capability or policy changes.
--
-- TO PASTE: after db/229, as the schema owner, as one run, before the app that asks
-- for it. Safe to paste twice. Its proof is db/99 §210.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('sa_date(timestamptz)') IS NULL OR to_regclass('load_entry') IS NULL
     OR to_regprocedure('notification_contract()') IS NULL OR to_regclass('hurt_off') IS NULL THEN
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

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY[]::text[];
  own constant text[] := ARRAY['training_when(timestamptz,uuid,text)', 'training_session_rules()', 'training_session_is_on()', 'training_session_tell()'];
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
