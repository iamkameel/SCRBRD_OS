-- ══════════════════════════════════════════════════════════════════
--  266 · A parent signing up from home
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/BOY_NO_EMAIL.md, slice 3 of its section 5, on
-- db/252 (sign-up day), db/264 and db/265 (a boy's phone and PIN).
--
--   ~ guardian_needs_second()    the school's own list answers for a parent only where his line on it is older than anything he
--                                has held at the school. Otherwise the safeguarding officer, or the principal, confirms it
--
-- TO PASTE: after db/265, as the schema owner, as ONE TRANSACTION. Safe to
-- paste twice. If db/252 is pasted again after it, paste this one again. Its
-- proof is db/99 §245.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('phone_first_of(uuid)') IS NULL OR to_regprocedure('guardian_needs_second(uuid,uuid,uuid,date,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/266 needs db/252 and db/265: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'app_user'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/266: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · A parent who works at the school, and the school's own list ─
CREATE OR REPLACE FUNCTION works_there_since(p_person uuid, p_school uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  -- The first thing he ever held there: a staff or volunteer role, a line as an umpire or scorer, or a day as first-aider.
  SELECT min(x.at) FROM (
    SELECT least(a.created_at, a.valid_from::timestamp AT TIME ZONE 'Africa/Johannesburg') AS at FROM role_assignment a
     WHERE a.person_id = p_person AND a.school_id = p_school AND a.role NOT IN ('guardian', 'player', 'selfaccess', 'spectator', 'enquiry')
    UNION ALL SELECT o.created_at FROM school_official o WHERE o.person_id = p_person AND o.school_id = p_school
    UNION ALL SELECT f.put_on_at FROM match_first_aider f WHERE f.person_id = p_person AND f.school_id = p_school) x
$$;

CREATE OR REPLACE FUNCTION guardian_needs_second(p_person uuid, p_player uuid, p_by uuid, p_day date, p_assignment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  -- He holds, or held this season, a staff or volunteer role at the boy's school, and the school's own list did not have his
  -- address beside the boy: put there by somebody else than whoever makes the link (p_by), on a day before it (p_day), and before
  -- he first held anything at the school. One he made himself, by claiming it from the list, has only the list's one person
  -- behind it, and waits.
  -- One the officer has paused waits, whatever else has changed, until somebody says that it stands.
  SELECT coalesce((SELECT w.what = 'pause' FROM guardian_link_word w JOIN assignment_subject g ON g.id = w.link_id JOIN role_assignment a ON a.id = g.assignment_id
                    WHERE a.person_id = p_person AND g.player_id = p_player ORDER BY w.at DESC, w.id DESC LIMIT 1), false)
    OR EXISTS (SELECT 1 FROM player p CROSS JOIN LATERAL season_for(sa_today(), 'school') s
     WHERE p.id = p_player AND (
       EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_person AND a.school_id = p.school_id AND a.role NOT IN ('guardian', 'player', 'selfaccess', 'spectator', 'enquiry')
                  AND ((a.active AND coalesce(a.valid_until, 'infinity') > s.starts_on AND coalesce(sa_date(a.expires_at), 'infinity') >= s.starts_on) OR (NOT a.active AND coalesce(sa_date(a.revoked_at), a.valid_until) >= s.starts_on)))
       OR EXISTS (SELECT 1 FROM school_official o WHERE o.person_id = p_person AND o.school_id = p.school_id AND (o.retired_at IS NULL OR sa_date(o.retired_at) >= s.starts_on))
       OR EXISTS (SELECT 1 FROM match_first_aider f WHERE f.person_id = p_person AND f.school_id = p.school_id AND f.for_day >= s.starts_on))
       AND NOT EXISTS (SELECT 1 FROM family_register r WHERE r.school_id = p.school_id AND r.player_id = p.id AND r.kind = 'guardian' AND r.withdrawn_at IS NULL
                          AND p_by <> p_person AND r.uploaded_by <> p_by AND r.uploaded_by <> p_person AND sa_date(r.uploaded_at) < p_day
                          AND r.uploaded_at < works_there_since(p_person, p.school_id)
                          AND (r.granted_assignment = p_assignment
                            OR (r.redacted_at IS NULL AND r.email IN (SELECT lower(btrim(u.email)) FROM app_user u WHERE u.id = p_person
                                          UNION SELECT lower(x.email_at_link) FROM auth_identity x WHERE x.user_id = p_person AND x.provider = 'google.com' AND x.revoked_at IS NULL)))))
$$;

-- ── 9 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY[]::text[];
  own constant text[] := ARRAY['works_there_since(uuid,uuid)', 'guardian_needs_second(uuid,uuid,uuid,date,uuid)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR NOT p.prosecdef
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app)) THEN
      RAISE EXCEPTION 'db/266: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
