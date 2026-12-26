-- ══════════════════════════════════════════════════════════════════
--  230 · Put right where the person stands
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel's call of 25 Dec 2026: a slip is put right where the
-- person stands. Things nobody could correct once they were written.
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
-- 3 · AN EMAIL ADDRESS typed wrong, on an account nobody has signed in to yet, by
--     whoever may correct the name on it (account_rename_refusal(), db/203); a
--     child's by the office alone. One that has signed in is refused: its person
--     adds another way in on Me, or the office removes one and confirms the next.
--       * The new address is nobody's already, here or anywhere. The refusal does
--         not say whose.
--       * The old one stops working at once: unused codes, a sign-in waiting to be
--         confirmed, and its open lines on that school's two lists (withdrawn, not
--         corrected: the line is its uploader's word). Another school's list is its
--         own. The officials' book follows the account.
--       * TWO PEOPLE for a parent (db/198, db/215, db/216): whoever changed her
--         address neither confirms her first sign-in, nor checks her link, nor signs
--         for it among the parent links to read. A link checked before the change
--         goes back to waiting, and somebody who neither made it nor changed the
--         address checks it again; one read before it is unread again. Whoever had
--         checked it, or read it, is told once.
--       * The person is not told: the address was wrong. Who, when, and from what to
--         what is in account_address_change and the school's audit log.
--
-- 4 · A CLEARANCE is another person's word. Nobody records, corrects or takes off
--     their own (adult_clearance_not_own()): somebody else who keeps the register does.
--     A PARENT WHO OFFERS TO DRIVE (db/70) is on it for the three checks the school's
--     own lift policy asks of drivers, where it asks: the office had no way to record
--     them, and she can't offer a lift until it has. Only for whoever may write the
--     register (clearance.manage): a role that only reads it learns neither that she
--     drives nor what is recorded of her.
--
-- No role or capability changes. One policy is added (adult_clearance_family), which
-- only narrows.
--
-- TO PASTE: after db/229, as the schema owner, as one run, before the app that asks
-- for it. Safe to paste twice. Its proof is db/99 §210.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('sa_date(timestamptz)') IS NULL OR to_regclass('load_entry') IS NULL
     OR to_regprocedure('fixture_ends_at(timestamptz,text,text,integer)') IS NULL
     OR to_regclass('ground_window') IS NULL OR to_regprocedure('notification_contract()') IS NULL OR to_regclass('hurt_off') IS NULL
     OR to_regprocedure('account_rename_refusal(uuid)') IS NULL OR to_regclass('guardian_link_reading') IS NULL OR to_regclass('school_official') IS NULL
     OR to_regprocedure('lift_driver_standing(uuid,uuid)') IS NULL OR to_regprocedure('clearance_register(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/230 needs db/56, db/60, db/70, db/89, db/128, db/203, db/216, db/222 and db/226: paste them first';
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

-- ── 3 · An address put right before anybody signs in ───────────────
CREATE TABLE IF NOT EXISTS account_address_change (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL,
  school_id   uuid,
  -- Both NULL once the account has gone (account_gone(), db/203).
  was         text,
  became      text,
  changed_by  uuid NOT NULL,
  -- The links whose check this undid, and whose checks they were.
  unchecked   uuid[] NOT NULL DEFAULT '{}',
  checked_by  uuid[] NOT NULL DEFAULT '{}',
  -- The moment itself, not the transaction's start: a reading made before it does not count.
  changed_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT account_address_change_both CHECK ((was IS NULL) = (became IS NULL))
);
COMMENT ON TABLE account_address_change IS
  'db/230: every correction of the email address on an account nobody had signed in to, append-only, by account_address_correct() alone. The addresses are emptied when the account goes. No foreign keys, on purpose, as account_name_change.';
CREATE INDEX IF NOT EXISTS account_address_change_user ON account_address_change (user_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS account_address_change_school ON account_address_change (school_id, changed_at DESC);
ALTER TABLE account_address_change ENABLE ROW LEVEL SECURITY;   -- read through functions alone

CREATE OR REPLACE FUNCTION account_address_change_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.was IS NULL AND NEW.became IS NULL AND account_gone(OLD.user_id)
       AND to_jsonb(NEW) - ARRAY['was', 'became'] = to_jsonb(OLD) - ARRAY['was', 'became'] THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'account_address_change is append-only: a row is never %d (db/230)', lower(TG_OP) USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER account_address_change_kept BEFORE UPDATE OR DELETE ON account_address_change
  FOR EACH ROW EXECUTE FUNCTION account_address_change_append_only();
CREATE OR REPLACE TRIGGER account_address_change_whole BEFORE TRUNCATE ON account_address_change
  FOR EACH STATEMENT EXECUTE FUNCTION account_address_change_append_only();
ALTER TABLE account_address_change ENABLE ALWAYS TRIGGER account_address_change_kept;
ALTER TABLE account_address_change ENABLE ALWAYS TRIGGER account_address_change_whole;

CREATE OR REPLACE FUNCTION account_address_change_empty() RETURNS trigger AS $$
BEGIN
  IF account_gone(OLD.id) THEN
    UPDATE account_address_change c SET was = NULL, became = NULL WHERE c.user_id = OLD.id AND c.was IS NOT NULL;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER account_addresses_emptied AFTER DELETE OR UPDATE OF name, email ON app_user
  FOR EACH ROW EXECUTE FUNCTION account_address_change_empty();
ALTER TABLE app_user ENABLE ALWAYS TRIGGER account_addresses_emptied;

/** Whether this person ever put this account's address right. */
CREATE OR REPLACE FUNCTION account_address_by(p_user uuid, p_by uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM account_address_change c WHERE c.user_id = p_user AND c.changed_by = p_by)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** When it was last put right; before everything, if never. */
CREATE OR REPLACE FUNCTION account_address_since(p_user uuid) RETURNS timestamptz AS $$
  SELECT coalesce(max(c.changed_at), '-infinity') FROM account_address_change c WHERE c.user_id = p_user
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The live parent links of this account that somebody has checked, and who. */
CREATE OR REPLACE FUNCTION account_address_checks(p_user uuid) RETURNS TABLE (link_id uuid, by_id uuid, school_id uuid) AS $$
  SELECT l.id, l.verified_by, player_school(l.player_id) FROM assignment_subject l JOIN role_assignment a ON a.id = l.assignment_id
   WHERE a.person_id = p_user AND a.role = 'guardian' AND l.verification_state = 'verified'
     AND (l.valid_until IS NULL OR l.valid_until > sa_today())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Why this reader may not put this account's address right. NULL: she may. Authority first, so a stranger learns nothing. */
CREATE OR REPLACE FUNCTION account_address_refusal(p_user uuid) RETURNS text AS $$
DECLARE v_no text := account_rename_refusal(p_user);
BEGIN
  -- A child's name is his record's; his address is not, and is the office's (app_user_email_seen(), db/122).
  IF v_no IS NOT NULL AND v_no <> 'pupils_name' THEN RETURN CASE v_no WHEN 'cannot_rename_yourself' THEN 'cannot_correct_your_own' ELSE v_no END; END IF;
  IF app_user_email_seen(p_user, (SELECT u.school_id FROM app_user u WHERE u.id = p_user), '@') IS NULL THEN RETURN 'office_only'; END IF;
  -- Ever: a sign-in since removed is one. A code is no sign: a used one opens a session, and one replaced by another reads as used.
  IF EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = p_user) OR EXISTS (SELECT 1 FROM auth_session s WHERE s.user_id = p_user)
     OR EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_user AND u.last_seen_at IS NOT NULL) THEN
    RETURN 'has_signed_in';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The address on record, for the form, whether this is a parent's account, and how many links of hers have been checked. */
CREATE OR REPLACE FUNCTION account_address_preview(p_user uuid) RETURNS TABLE (ok boolean, reason text, email text, parent boolean, checked integer) AS $$
DECLARE v_no text := account_address_refusal(p_user);
BEGIN
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::text, NULL::boolean, NULL::int; RETURN; END IF;
  RETURN QUERY SELECT true, NULL::text, u.email, auth_guardian_account(u.id), (SELECT count(*)::int FROM account_address_checks(u.id)) FROM app_user u WHERE u.id = p_user;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The address put right. `p_from` is the one the form was opened on. Answers how
 * many open list lines for the old address were withdrawn, whether the account is
 * a parent's, how many of her links wait to be checked again, and how many
 * people had read one.
 */
CREATE OR REPLACE FUNCTION account_address_correct(p_user uuid, p_email text, p_from text)
RETURNS TABLE (ok boolean, reason text, email text, was text, parent boolean, lines integer, unchecked integer, unread integer) AS $$
#variable_conflict use_column
DECLARE
  v_me uuid := app_user_id(); v_new text := lower(btrim(coalesce(p_email, ''))); v_old text; v_was text;
  v_no text; v_school uuid; v_since timestamptz; v_ids uuid[]; v_lines int; v_unread int; k text; v_links uuid[]; v_by uuid[];
BEGIN
  v_no := coalesce(account_address_refusal(p_user),
                   CASE WHEN length(v_new) > 200 OR v_new !~ '^[^@\s<>",;:]+@[^@\s<>",;:]+\.[^@\s<>",;:.]+$' THEN 'email_invalid' END);
  IF v_no IS NULL THEN
    v_old := lower(btrim((SELECT u.email FROM app_user u WHERE u.id = p_user)));
    -- As a first sign-in takes them (auth_identity_sign_in(), db/81): neither address opens an account meanwhile.
    FOR k IN SELECT DISTINCT x FROM unnest(ARRAY[v_old, v_new]) x ORDER BY x LOOP
      PERFORM pg_advisory_xact_lock(hashtextextended('auth_email:' || k, 81));
    END LOOP;
    SELECT u.email, u.school_id INTO v_was, v_school FROM app_user u WHERE u.id = p_user FOR UPDATE;
    v_no := coalesce(account_address_refusal(p_user),
      CASE WHEN v_was IS DISTINCT FROM p_from OR lower(btrim(v_was)) <> v_old THEN 'address_changed'
           WHEN v_old = v_new THEN 'address_unchanged'
           WHEN EXISTS (SELECT 1 FROM app_user u WHERE lower(btrim(u.email)) = v_new AND u.id <> p_user)
             OR EXISTS (SELECT 1 FROM auth_identity i WHERE lower(btrim(i.email_at_link)) = v_new)
             -- Two lines in one officials' book, one for each address: they can't both become this one.
             OR EXISTS (SELECT 1 FROM school_official o JOIN school_official y ON y.school_id = o.school_id AND y.email = v_old AND y.retired_at IS NULL
                         WHERE o.email = v_new AND o.retired_at IS NULL) THEN 'address_in_use' END);
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::text, NULL::text, NULL::boolean, NULL::int, NULL::int, NULL::int; RETURN; END IF;

  -- The old address, everywhere at once.
  UPDATE login_code c SET used_at = now() WHERE c.user_id = p_user AND c.used_at IS NULL;
  UPDATE pending_claim c SET resolved_at = now(), resolved_how = 'superseded', resolved_by = v_me WHERE c.user_id = p_user AND c.resolved_at IS NULL;
  DELETE FROM email_link l WHERE l.person_id = p_user;
  WITH w AS (UPDATE family_register r SET withdrawn_at = now(), withdrawn_by = v_me
              WHERE r.school_id = v_school AND r.email = v_old AND r.claimed_at IS NULL AND r.withdrawn_at IS NULL AND r.redacted_at IS NULL RETURNING r.id)
  SELECT array_agg(w.id) INTO v_ids FROM w;
  v_lines := coalesce(cardinality(v_ids), 0);
  IF v_lines > 0 THEN PERFORM family_register_log('family_register.withdraw', v_school, v_ids); END IF;
  WITH w AS (UPDATE school_register r SET withdrawn_at = now(), withdrawn_by = v_me
              WHERE r.school_id = v_school AND r.email = v_old AND r.claimed_at IS NULL AND r.withdrawn_at IS NULL AND r.redacted_at IS NULL RETURNING r.id)
  SELECT array_agg(w.id) INTO v_ids FROM w;
  IF cardinality(v_ids) > 0 THEN PERFORM register_log('register.withdraw', v_school, v_ids); v_lines := v_lines + cardinality(v_ids); END IF;
  UPDATE school_official o SET email = v_new, person_id = p_user, updated_by = v_me, updated_at = now()
   WHERE o.email = v_old AND o.retired_at IS NULL AND (o.person_id = p_user OR (o.person_id IS NULL AND o.school_id = v_school
           AND NOT EXISTS (SELECT 1 FROM school_official y WHERE y.school_id = o.school_id AND y.person_id = p_user AND y.retired_at IS NULL)));

  v_since := account_address_since(p_user);
  UPDATE app_user u SET email = v_new WHERE u.id = p_user;
  -- Her links, held first: a check made at this moment is waited for, and undone with the rest.
  PERFORM 1 FROM assignment_subject l JOIN role_assignment a ON a.id = l.assignment_id WHERE a.person_id = p_user AND a.role = 'guardian' FOR UPDATE OF l;
  SELECT coalesce(array_agg(x.link_id), '{}'), coalesce(array_agg(DISTINCT x.by_id) FILTER (WHERE x.by_id IS NOT NULL), '{}') INTO v_links, v_by
    FROM account_address_checks(p_user) x;
  INSERT INTO account_address_change (user_id, school_id, was, became, changed_by, unchecked, checked_by) VALUES (p_user, v_school, v_was, v_new, v_me, v_links, v_by);

  -- Whoever had checked a link of hers, or read one among the parent links since the last change: told once, each.
  WITH x AS (
    SELECT DISTINCT ON (y.who) y.who, y.school_id, y.how FROM (
      SELECT c.by_id AS who, c.school_id, 'checked' AS how FROM account_address_checks(p_user) c
      UNION ALL
      SELECT r.read_by, r.school_id, 'read' FROM guardian_link_reading r
       WHERE r.read_at > v_since
         AND EXISTS (SELECT 1 FROM assignment_subject l JOIN role_assignment a ON a.id = l.assignment_id
                      WHERE a.person_id = p_user AND a.role = 'guardian' AND l.id = ANY (r.made))) y
     WHERE y.who <> v_me
     ORDER BY y.who, y.how),
  t AS (
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id)
    SELECT x.school_id, NULL, 'school', 'system', 'medium', 'A parent link you ' || x.how || ' is to be ' || x.how || ' again',
           'The email address on a parent''s account was corrected on ' || to_char(sa_today(), 'FMDD FMMonth YYYY') || ', after you had ' || x.how || ' the link. '
             || CASE x.how WHEN 'checked' THEN 'It waits to be checked again, on the child''s Edit Profile, by somebody who neither made the link nor corrected the address.'
                ELSE 'Once somebody has checked it again it is unread under Parent links. Whoever corrected the address can''t be the one to read it.' END,
           'news.read', false, 'system', x.school_id, x.who
      FROM x)
  SELECT count(*) FILTER (WHERE x.how = 'read') INTO v_unread FROM x;
  UPDATE assignment_subject l SET verification_state = 'pending', verified_by = NULL, verified_at = NULL, verified_note = NULL WHERE l.id = ANY (v_links);
  RETURN QUERY SELECT true, NULL::text, v_new, v_was, auth_guardian_account(p_user), v_lines, cardinality(v_links), v_unread;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · A clearance is somebody else's word ────────────────────────
CREATE OR REPLACE FUNCTION adult_clearance_not_own() RETURNS trigger AS $$
BEGIN
  IF NEW.person_id = app_user_id() OR (TG_OP = 'UPDATE' AND OLD.person_id = app_user_id()) THEN
    RAISE EXCEPTION 'nobody records, corrects or takes off their own clearance: somebody else who keeps the register does'
      USING ERRCODE = 'insufficient_privilege', CONSTRAINT = 'adult_clearance_not_own';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER adult_clearance_not_own BEFORE INSERT OR UPDATE ON adult_clearance
  FOR EACH ROW EXECUTE FUNCTION adult_clearance_not_own();

/** Whether what is recorded of this person is recorded of her as a parent who drives: she never held a role there that is asked for a check. */
CREATE OR REPLACE FUNCTION clearance_of_family(p_person uuid, p_school uuid) RETURNS boolean AS $$
  SELECT NOT EXISTS (SELECT 1 FROM role_assignment a JOIN clearance_requirement q ON q.role = a.role WHERE a.person_id = p_person AND a.school_id = p_school)
     AND EXISTS (SELECT 1 FROM lift_driver_declaration d WHERE d.person_id = p_person AND d.school_id = p_school)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/08's read policy is clearance.read's; a parent's rows are for whoever may write them, and for herself.
DROP POLICY IF EXISTS adult_clearance_family ON adult_clearance;
CREATE POLICY adult_clearance_family ON adult_clearance AS RESTRICTIVE FOR SELECT
  USING (person_id = app_user_id()
         OR app_can('clearance.manage'::text, school_id, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
         OR NOT clearance_of_family(person_id, school_id));

-- ── 5 · The functions that ask who may confirm, check and read, and the register ──
CREATE TEMP TABLE _db230_edits (fn text, n int, a text, b text);
CREATE TEMP TABLE _db230_hash (fn text, was text, mine text);
INSERT INTO _db230_hash VALUES
('clearance_register(uuid)', 'd19d2d293d49a680de6198de6893b5a5', 'b03f094ccf85c80544f291656f5538fc'),
('guardian_signin_withheld(uuid)', 'bddc68091ada9462d6e6a1dc84e466cb', '7233eeabbf841b847d646f6a1c074baf'),
('guardian_link_verify(uuid,uuid,text,text)', 'f6a3485875d6ecf940f0bf072250e9d7', '3c3a09c43c0956ccc0e04219448cecf3'),
('guardian_links_shown(uuid,date,date)', 'da85b8fe86185fc6c035d987679369b9', '34beea59be5b4e68bac05182caf83582'),
('guardian_links_unread_told()', 'ba639e20f7a9d9f7f3340ca27a8d2871', 'efe66c48db43ccc0f5e2376466d63ae2'),
('audit_log(uuid,text[],timestamptz,timestamptz,text,integer)', '3fe48123ac5db3029ee04afebb99264f', 'e39627653506a6549e0857cef4ad7c95');
INSERT INTO _db230_edits VALUES
('clearance_register(uuid)', 1,
$e$     ORDER BY u.id, ra.role, cr.kind;
$e$,
$e$     ORDER BY u.id, ra.role, cr.kind;
  -- db/230: and the parents who offer to drive, for the three checks this school's lift policy asks of
  -- them (lift_driver_standing(), db/70), for whoever may write the register alone.
  IF lift_cuts_ok(p_school) AND (SELECT l.requires_clearance FROM lift_policy_live(p_school) l)
     AND app_can('clearance.manage', p_school, '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid) THEN
    RETURN QUERY
      SELECT u.id, u.name, 'guardian'::text, k.kind, cs.status, cs.expires_on, cs.clearance_id, cs.reference, p_school
        FROM lift_driver_declaration d
        JOIN app_user u ON u.id = d.person_id AND u.active
        CROSS JOIN unnest(ARRAY['police_clearance', 'child_protection', 'sexual_offences_register']) k(kind)
        CROSS JOIN LATERAL clearance_status(u.id, p_school, k.kind) cs
       WHERE d.school_id = p_school AND d.withdrawn_at IS NULL
         AND coalesce(lift_driver_standing(u.id, p_school), 'clearance_required') = 'clearance_required'
       ORDER BY u.id, k.kind;
  END IF;
$e$),
('guardian_signin_withheld(uuid)', 1,
$e$THEN 'guardian_link_yours' END$e$,
$e$THEN 'guardian_link_yours'
    -- db/230: nor whoever put her address right: he would be saying where it goes and who answers there.
    WHEN account_address_by(p_user, app_user_id()) THEN 'guardian_address_yours' END$e$),
('guardian_link_verify(uuid,uuid,text,text)', 1,
$e$  -- db/216: nor does a parent of the same boy, now or before.
$e$,
$e$  -- db/230: nor does whoever put her address right.
  IF account_address_by(p_guardian, app_user_id()) THEN RETURN QUERY SELECT false, 'guardian_address_yours'; RETURN; END IF;
  -- db/216: nor does a parent of the same boy, now or before.
$e$),
('guardian_links_shown(uuid,date,date)', 1,
$e$coalesce(b.by_id = app_user_id(), false), f.is,$e$,
$e$coalesce(b.by_id = app_user_id(), false) OR (b.what = 'made' AND account_address_by(b.parent_id, app_user_id())), f.is,$e$),
('guardian_links_shown(uuid,date,date)', 2,
$e$ANY (CASE b.what WHEN 'made' THEN r.made ELSE r.ended END)$e$,
$e$ANY (CASE b.what WHEN 'made' THEN r.made ELSE r.ended END)
                          AND (b.what = 'ended' OR r.read_at > account_address_since(b.parent_id))   -- db/230$e$),
('guardian_links_unread_told()', 1,
$e$ANY (CASE b.what WHEN 'made' THEN r.made ELSE r.ended END)$e$,
$e$ANY (CASE b.what WHEN 'made' THEN r.made ELSE r.ended END)
                          AND (b.what = 'ended' OR r.read_at > account_address_since(b.parent_id))   -- db/230
$e$),
('audit_log(uuid,text[],timestamptz,timestamptz,text,integer)', 1,
$e$'dob', 'name']$e$, $e$'dob', 'name', 'address']$e$),
('audit_log(uuid,text[],timestamptz,timestamptz,text,integer)', 2,
$e$         WHERE 'name' = ANY (v_kinds) AND nc.school_id = p_school
$e$,
$e$         WHERE 'name' = ANY (v_kinds) AND nc.school_id = p_school
        UNION ALL
        -- account_address_change (db/230): the address on an account corrected before anybody signed in to it.
        -- Never said where it is a pupil's, or the account is one's today, or gone (and then empty).
        SELECT ac.changed_at, 'address', 'Corrected an email address' || coalesce(': ' || an.was || ' to ' || an.became, '')
                 || CASE WHEN ac.unchecked <> '{}' THEN '. The parent link checked by ' || coalesce((SELECT string_agg(actor_words(b), ' and ') FROM unnest(ac.checked_by) b), 'somebody') || ' went back to be checked again' ELSE '' END,
               ac.changed_by, NULL, ac.user_id, NULL, NULL, NULL, NULL, ac.school_id,
               jsonb_strip_nulls(jsonb_build_object('was', an.was, 'became', an.became)), 'address:' || ac.id::text
          FROM account_address_change ac
         CROSS JOIN LATERAL (SELECT audit_names_pupil(ac.user_id) OR account_gone(ac.user_id) AS hide OFFSET 0) ah
         CROSS JOIN LATERAL (SELECT CASE WHEN NOT ah.hide THEN ac.was END AS was, CASE WHEN NOT ah.hide THEN ac.became END AS became) an
         WHERE 'address' = ANY (v_kinds) AND ac.school_id = p_school
$e$);

DO $edits$
DECLARE h record; e record; v_src text; v_def text; v_cfg text; v_acl text; v_oid oid;
BEGIN
  FOR h IN SELECT * FROM _db230_hash LOOP
    v_oid := h.fn::regprocedure;
    SELECT p.prosrc, array_to_string(p.proconfig, ','), p.proacl::text INTO v_src, v_cfg, v_acl FROM pg_proc p WHERE p.oid = v_oid;
    CONTINUE WHEN md5(v_src) = h.mine;   -- a second paste
    IF md5(v_src) IS DISTINCT FROM h.was THEN
      RAISE EXCEPTION 'db/230: % is neither the version this file was written against nor this file''s (md5 %); factor the version now in place and move its hash', h.fn, md5(v_src);
    END IF;
    v_def := pg_get_functiondef(v_oid);
    FOR e IN SELECT * FROM _db230_edits x WHERE x.fn = h.fn ORDER BY x.n LOOP
      IF (length(v_def) - length(replace(v_def, e.a, ''))) / length(e.a) <> 1 THEN
        RAISE EXCEPTION 'db/230: % does not hold anchor % once', h.fn, e.n;
      END IF;
      v_def := replace(v_def, e.a, e.b);
    END LOOP;
    EXECUTE v_def;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND md5(p.prosrc) = h.mine AND p.prosecdef
                      AND array_to_string(p.proconfig, ',') IS NOT DISTINCT FROM v_cfg AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/230: % is not this file''s body (md5 %), or lost its settings, rights or definer', h.fn, md5((SELECT prosrc FROM pg_proc WHERE oid = v_oid));
    END IF;
  END LOOP;
END $edits$;
DROP TABLE _db230_edits; DROP TABLE _db230_hash;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['account_address_preview(uuid)', 'account_address_correct(uuid,text,text)',
    'clearance_of_family(uuid,uuid)'];   -- asked by adult_clearance_family, as the reader
  own constant text[] := ARRAY['training_when(timestamptz,uuid,text)', 'training_session_rules()', 'training_session_is_on()', 'training_session_tell()',
    'ground_is_retired(uuid)', 'ground_in_the_way(uuid)', 'ground_retire_rules()', 'ground_still_used()', 'training_session_place()',
    'account_address_change_append_only()', 'account_address_change_empty()', 'account_address_by(uuid,uuid)', 'account_address_since(uuid)', 'account_address_refusal(uuid)',
    'account_address_checks(uuid)', 'adult_clearance_not_own()'];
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
  -- As db/203 closed the name: no route writes an address straight, and this was a way to change one with no row.
  REVOKE UPDATE (email) ON app_user FROM scrbrd_app;
  IF has_column_privilege('scrbrd_app', 'app_user', 'email', 'UPDATE') THEN RAISE EXCEPTION 'db/230: the application still writes app_user.email'; END IF;
  FOREACH r IN ARRAY ARRAY['public', 'scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
    IF r = 'public' OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON account_address_change FROM %s', r); END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = 'account_address_change'::regclass AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION 'db/230: somebody else may read or write account_address_change';
  END IF;
END $grants$;

RESET lock_timeout;
