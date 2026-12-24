-- ══════════════════════════════════════════════════════════════════
--  213 · A safeguarding concern never waits quietly
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Two columns and three functions: no table, policy, role,
-- capability or trigger changes, and no function that exists is replaced. WHO
-- RECEIVES A NEW CONCERN IS UNCHANGED, to the person: that is db/57's routing.
--
-- WHAT THIS ADDS
--   1. THE UNION'S NUMBER FOR SAFEGUARDING.
--        + school.safeguarding_phone            on a union's row, or the federation's
--        + safeguarding_union_phone(uuid)       answers it
--      A published number for an office, not a person's own. It is set by whoever
--      may change that union's details today: school.manage there, by the policy
--      school_update (db/09), which is the union's own office and the owner. It is
--      checked as an emergency contact's number is (db/08).
--      It is answered, with the union's name, to anybody signed in who holds a live
--      role at a school of that union, staff, parent or pupil: the same people who
--      may raise a concern there (person_live_at(), db/57). It asks for no
--      capability, so it answers while a phone is locked.
--   2. ONE NOTICE AFTER A DAY.
--        + safeguarding_concern.waiting_settled_at
--        + safeguarding_waiting_told_at(timestamptz)   the sweep as at a moment
--        + safeguarding_waiting_told()                 what the API's sweep calls
--      A concern still open 24 hours after it was raised, that nobody holding it has
--      opened, is told once: "A safeguarding concern has been waiting a day", and
--      the school's name. Nothing else: no child, no kind, no reference, no link to
--      the record, not who raised it or whom it is about.
--
-- OPENED is what db/57 writes down as opened: a `safeguarding_concern` row for it on
-- access_log. Reading the inbox's list is not opening. Closed is not waiting.
-- (db/57 has no withdrawing of a concern.)
--
-- WHO IS TOLD, by db/57's routing and not a copy of it. Each person once, and never
-- the person the concern names:
--   held by the school   every DSO of the school (nothing records which of them is
--                        out of reach, so the one working it is told too), and the
--                        DSOs of the institution above that could hold it
--   held above it        the DSOs who hold it. Not the school's: a concern is held
--                        above when it is about a DSO there, or there was no DSO,
--                        and to tell them would say so
-- A concern about "a DSO" with no name, held at the school because nobody above could
-- hold it, is told to nobody there: it may be about any of them. If the union
-- appoints a DSO later, the next sweep tells her.
-- Nobody to tell is not "told": the concern stays to be told until there is somebody.
--
-- WHERE SOMETHING IS MISSING
--   no union for the school's province     the federation stands in, for the number
--                                          and the notice, as school_union() says
--   neither                                no number, and the school's DSOs alone are told
--   a union with no number                 no row: the screen shows no line
--   a union with no DSO                    the federation's DSOs are told if it has any,
--                                          as db/57 routes; else the school's alone
--
-- WHEN. The API's hourly sweep (services/api/notify/lapse-sweep.mjs) asks: so in the
-- hour after the 24 are up, or when the server next wakes. Concerns already waiting a
-- day when this is pasted are told at the first sweep.
--
-- ONCE. The sweep takes the concern's row before it looks (FOR UPDATE SKIP LOCKED)
-- and marks it in the same transaction: two at one moment send one. One found opened
-- is marked as well, and never looked at again.
--
-- WITH THE SECOND STEP ON OR OFF it is the same: a locked phone is one reason nobody
-- opened a concern and not the only one, and a locked inbox opens nothing. On a phone
-- the notice is the fixed pointer every notice is (db/202).
--
-- TO PASTE: after db/212, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). Safe to paste twice. SCHEMA FIRST:
-- services/api/expected-migrations.json lists 213. Its proof is db/99 §192.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regprocedure('safeguarding_route(uuid,text,uuid)') IS NULL OR to_regprocedure('school_union(uuid)') IS NULL
     OR to_regprocedure('dso_people_at(uuid)') IS NULL OR to_regprocedure('person_live_at(uuid,uuid,text[])') IS NULL
     OR to_regprocedure('person_is_pupil(uuid)') IS NULL OR to_regprocedure('second_step_turn_on(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/213 needs db/57 and db/212: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'safeguarding_concern'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/213: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- "Opened" is this row on the log. If opening a concern stops writing it, every concern looks unopened.
  IF position('log_restricted_read(''safeguarding_concern'', ARRAY[c.id]' IN
              (SELECT p.prosrc FROM pg_proc p WHERE p.oid = 'safeguarding_concern_open(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/213: safeguarding_concern_open() does not log the opening as db/57 does; read what changed it before pasting';
  END IF;
END $guard$;


-- ── 1 · The union's number ─────────────────────────────────────────
ALTER TABLE school ADD COLUMN IF NOT EXISTS safeguarding_phone text
  CONSTRAINT school_safeguarding_phone_check
  CHECK (safeguarding_phone IS NULL OR (safeguarding_phone ~ '^\+?[0-9][0-9 ]{6,19}$' AND kind IN ('union', 'federation')));
COMMENT ON COLUMN school.safeguarding_phone IS
  'The number a union publishes for safeguarding (db/213): an office''s number, never a person''s own. On a union''s row or the federation''s only.';

CREATE OR REPLACE FUNCTION safeguarding_union_phone(p_school uuid DEFAULT NULL)
RETURNS TABLE (school_id uuid, union_name text, phone text) AS $$
  SELECT s.id, u.name, u.safeguarding_phone
    FROM school s JOIN school u ON u.id = school_union(s.id)
   WHERE (p_school IS NULL OR s.id = p_school) AND u.safeguarding_phone IS NOT NULL
     AND app_user_id() IS NOT NULL AND person_live_at(app_user_id(), s.id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION safeguarding_union_phone(uuid) IS
  'The safeguarding number the school''s union publishes, with the union''s name (db/213): for one of the caller''s own schools, or each of them. No row when there is no number, or the school is not hers.';


-- ── 2 · A concern nobody has opened in a day ───────────────────────
ALTER TABLE safeguarding_concern ADD COLUMN IF NOT EXISTS waiting_settled_at timestamptz;
COMMENT ON COLUMN safeguarding_concern.waiting_settled_at IS
  'When the sweep settled this concern''s first day (db/213): it told the DSOs that it was waiting, or found it opened. Null until then.';

-- The sweep as at p_at. Returns the notices written.
CREATE OR REPLACE FUNCTION safeguarding_waiting_told_at(p_at timestamptz) RETURNS integer AS $$
DECLARE c record; v_above uuid; v_sent integer; n integer := 0;
BEGIN
  FOR c IN SELECT k.id, k.school_id, k.tenant_id, k.about_kind, k.subject_person_id, s.name AS school_name
             FROM safeguarding_concern k JOIN school s ON s.id = k.school_id
            WHERE k.state = 'open' AND k.waiting_settled_at IS NULL AND k.raised_at <= p_at - interval '24 hours'
            ORDER BY k.raised_at, k.id FOR UPDATE OF k SKIP LOCKED LOOP
    IF NOT EXISTS (SELECT 1 FROM access_log l WHERE l.resource = 'safeguarding_concern' AND l.record_ids @> ARRAY[c.id]) THEN
      -- Where the school holds it, the institution above that could: the one db/57
      -- would route it to if the school could not.
      v_above := NULL;
      IF c.tenant_id = c.school_id THEN
        SELECT nullif(r.tenant_id, c.school_id) INTO v_above FROM safeguarding_route(c.school_id, 'dso', c.subject_person_id) r;
      END IF;
      INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, recipient_id)
      SELECT DISTINCT ON (d.person_id) w.held_at, 'school', 'safeguarding', 'high',
             'A safeguarding concern has been waiting a day', c.school_name, 'safeguarding.concern.read', d.person_id
        FROM (VALUES (1, CASE WHEN c.about_kind = 'dso' AND c.tenant_id = c.school_id AND c.subject_person_id IS NULL
                              THEN NULL ELSE c.tenant_id END),
                     (2, v_above)) w (ord, held_at)
       CROSS JOIN LATERAL dso_people_at(w.held_at) d
       -- A pupil's account is sent no notice of this kind (db/57): left out, so that it does not stop the rest.
       WHERE d.person_id IS DISTINCT FROM c.subject_person_id AND NOT person_is_pupil(d.person_id)
       ORDER BY d.person_id, w.ord;
      GET DIAGNOSTICS v_sent = ROW_COUNT;
      n := n + v_sent;
      CONTINUE WHEN v_sent = 0;
    END IF;
    UPDATE safeguarding_concern k SET waiting_settled_at = p_at WHERE k.id = c.id;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION safeguarding_waiting_told_at(timestamptz) IS
  'Tells the DSOs, once, of each concern nobody has opened in the 24 hours before p_at (db/213). The owner''s alone: the API calls safeguarding_waiting_told().';

CREATE OR REPLACE FUNCTION safeguarding_waiting_told() RETURNS integer AS $$
  SELECT safeguarding_waiting_told_at(now())
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION safeguarding_waiting_told() IS
  'What the API''s hourly sweep calls: safeguarding_waiting_told_at() as at now (db/213). Answers how many notices it wrote, and nothing about any concern.';


-- ── 3 · Who may call them, and what this file promised ─────────────
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['safeguarding_union_phone(uuid)', 'safeguarding_waiting_told_at(timestamptz)', 'safeguarding_waiting_told()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
END $grants$;
GRANT EXECUTE ON FUNCTION safeguarding_union_phone(uuid), safeguarding_waiting_told() TO scrbrd_app;

DO $check$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.*, x.app FROM (VALUES ('safeguarding_union_phone(uuid)', true), ('safeguarding_waiting_told_at(timestamptz)', false),
                                          ('safeguarding_waiting_told()', true)) x (fn, app) JOIN pg_proc p ON p.oid = x.fn::regprocedure LOOP
    IF NOT r.prosecdef OR r.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp'] THEN
      RAISE EXCEPTION 'db/213: % is not a definer with its search_path pinned', r.proname;
    END IF;
    IF EXISTS (SELECT 1 FROM aclexplode(coalesce(r.proacl, acldefault('f', r.proowner))) a
                WHERE a.grantee <> r.proowner AND NOT (r.app AND a.grantee = 'scrbrd_app'::regrole))
       OR has_function_privilege('scrbrd_app', r.oid, 'EXECUTE') <> r.app THEN
      RAISE EXCEPTION 'db/213: % is executable by the wrong roles', r.proname;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = 'school'::regclass AND c.conname = 'school_safeguarding_phone_check') THEN
    RAISE EXCEPTION 'db/213: the number is not checked';
  END IF;
END $check$;

RESET lock_timeout;
