-- ══════════════════════════════════════════════════════════════════
--  241 · A school asked for becomes a school
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 26 Dec 2026: "Only you, with your phone's second step,
-- after you tick that you've phoned the school. You name its first office
-- person."
--
-- Until now "Added" on a school request (db/158) wrote an answer and made no
-- school. school_request_accept() does the whole of it in one transaction, or
-- none of it:
--   1. the school, with a short code of its own;
--   2. the switches a new school starts with (below);
--   3. its first office person, through enrol_person() (db/08): the same door
--      the office opens an account by, never a second one. The route then
--      issues the same sign-in code, in the same transaction;
--   4. the answer to the request, through school_add_request_decide() (db/158);
--   5. school_start: who phoned the school, when, and the number he rang; and a
--      line in the control log (db/178), which the school's own auditor reads.
--
-- WHO. The platform's owner alone, asked by identity_seal_refusal() (db/238):
-- a live session of his own, his phone confirmed, and touched in the last
-- fifteen minutes. Never a pad, never a support session, never a platform
-- administrator. "Show SCRBRD as" is a layout on the phone and is sent to
-- nobody, so the server never sees it.
--
-- WHAT IS REFUSED, and nothing is written:
--   phone_first / number_required   not ticked, or no number typed. The number
--                    is typed by him: a request is whatever a stranger wrote.
--   seems_here       a school of that name is here already, ignoring case,
--                    punctuation and endings like "Boys' High". The answer
--                    names it; he says it is another school by its id
--                    (p_not), so one that appears meanwhile is asked again.
--   name_letters     a letter outside the Latin alphabet: a name in look-alike
--                    letters would not be known for the school it copies
--   account_here     the address has an account already. The answer gives the
--                    name on it and nothing else; he says yes, this is the
--                    person, by its id (p_person), and the yes is kept
--   account_barred   the address is an account that is switched off, stood
--                    down, or a pupil's. Never which.
--   and enrol_person()'s own words, and the request's (db/158).
-- The same request twice makes one school: the second answers `already`.
--
-- WHAT A NEW SCHOOL STARTS WITH. Nothing is copied from another school.
--   no row is written, because no row is the safe state:
--     public home page       not listed (public_listing, db/82)
--     each fixture's page    not published (fixture_publication)
--     a child's name         shown only on his family's yes, initial and surname
--     a date of birth        counts at 18 only once confirmed (the column's
--                            default, and its trigger's word)
--     the second sign-in step
--                            off until the school turns it on: on from the
--                            first evening it would shut out an office that
--                            has no phone confirmed yet
--   switched off by a row of its own, whatever the platform's default is or
--   becomes: every switch in feature_flag but the ones school_starts_with()
--   keeps, so one added later starts off too. Among them broadcast (live names
--   on a stream outside the school), scouting (a child's record to people
--   outside it), the lift club, boarding, workload and the scorebook's photos.
--   A switch the platform has locked is the platform's word for every school.
--   kept, for the school's own use inside its walls, as the platform has them:
--     cricket, injuries (a boy who is hurt can be recorded from the first
--     match), staff, officials, grounds, transport, training, skills, analytics,
--     competitions and leagues.
--
-- WHAT IT CHANGES ON A LIVE DATABASE: one table (empty), five functions, their
-- grants. No existing function, policy, capability or row moves. The answer
-- without a school (school_add_request_decide()) stays: it is how a request for
-- a school that is here already is answered.
--
-- TO PASTE: after db/240, as the schema owner, as one run. Safe to paste twice.
-- Its proof is db/99 §221.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('identity_seal_refusal(uuid)') IS NULL OR to_regprocedure('school_add_request_decide(uuid,text)') IS NULL
     OR to_regprocedure('enrol_person(text,text,text,uuid,text,uuid,text)') IS NULL OR to_regclass('control_change') IS NULL THEN
    RAISE EXCEPTION 'db/241 needs the files up to db/240: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'school'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/241: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · What is kept ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS school_start (
  school_id      uuid PRIMARY KEY REFERENCES school(id) ON DELETE CASCADE,
  -- The request itself is deleted ninety days after its answer (db/158); its id stays, so a second press is known.
  request_id     uuid NOT NULL UNIQUE,
  phoned_by      uuid NOT NULL REFERENCES app_user(id),
  phoned_at      timestamptz NOT NULL DEFAULT now(),
  phone_number   text NOT NULL CHECK (phone_number ~ '^\+?[0-9][0-9 ]{7,19}$'),
  office_person  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  -- The name he typed; and, where the address had an account already, when he said that it is this person's.
  office_named   text NOT NULL,
  office_yes_at  timestamptz,
  -- The schools of much the same name he said it was not.
  not_these      uuid[] NOT NULL DEFAULT '{}'
);
COMMENT ON TABLE school_start IS 'db/241: how a school came to be on SCRBRD: who phoned it, when, on what number, and the first office person he named. Written by school_request_accept() alone, never changed. Read by the platform''s owner through school_starts().';
ALTER TABLE school_start ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION school_start_kept() RETURNS trigger AS $$
BEGIN
  -- An account erased leaves the rest of the row standing.
  IF NEW.office_person IS NULL AND to_jsonb(NEW) - 'office_person' = to_jsonb(OLD) - 'office_person' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'school_start is never changed (db/241)' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER school_start_kept BEFORE UPDATE ON school_start FOR EACH ROW EXECUTE FUNCTION school_start_kept();

-- ── 2 · Two names of one school ────────────────────────────────────
/** A name without its case, accents, punctuation and endings: "Westville Boys' High School" is "westville". Alike is asked about, never refused for good. */
CREATE OR REPLACE FUNCTION school_name_key(p_name text) RETURNS text AS $$
  WITH a AS (
    SELECT btrim(regexp_replace(regexp_replace(translate(lower(coalesce(p_name, '')), 'áàâäãåéèêëíìîïóòôöõúùûüñçý', 'aaaaaaeeeeiiiiooooouuuuncy'),
             '[''’‘`´]', '', 'g'), '[^[:alnum:]]+', ' ', 'g')) AS w),
  b AS (
    SELECT a.w, regexp_replace(regexp_replace(a.w, '\ysaint\y', 'st', 'g'),
             '\y(the|boys?|girls?|high|school|schools|hs|college|collegiate|primary|preparatory|prep|secondary|senior|junior|academy|hoerskool|hoer|laerskool|laer|skool|kollege)\y', '', 'g') AS k FROM a)
  SELECT CASE WHEN replace(b.k, ' ', '') = '' THEN replace(b.w, ' ', '') ELSE replace(b.k, ' ', '') END FROM b
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/** The switches a new school keeps as the platform has them; every other one it starts without. */
CREATE OR REPLACE FUNCTION school_starts_with() RETURNS text[] AS $$
  SELECT ARRAY['sport_cricket', 'injuries', 'staff', 'officials', 'fields', 'logistics', 'training', 'skills', 'analytics', 'competitions', 'leagues']
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · Accept ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION school_request_accept(p_session uuid, p_request uuid, p_name text, p_province text, p_phoned boolean, p_number text,
    p_office_name text, p_office_email text, p_not uuid[] DEFAULT '{}', p_person uuid DEFAULT NULL)
RETURNS TABLE (ok boolean, reason text, school_id uuid, school_name text, office_id uuid, office_name text, own_signin boolean, here jsonb) AS $$
#variable_conflict use_column
DECLARE
  v_me     uuid := app_user_id();
  v_name   text := btrim(regexp_replace(coalesce(p_name, ''), '[\s\u00A0\u2007\u202F]+', ' ', 'g'));
  v_number text := btrim(regexp_replace(coalesce(p_number, ''), '[\s()\u00A0-]+', ' ', 'g'));
  v_email  text := lower(btrim(coalesce(p_office_email, '')));
  v_why    text; v_here jsonb; v_school uuid; v_user uuid; v_code text; v_base text; i integer := 1;
  q school_add_request; s school_start; d record; w record;
BEGIN
  -- identity_seal_refusal() lets the schema owner's own tool through with nobody signed in: here a person is always named.
  v_why := CASE WHEN v_me IS NULL THEN 'not_permitted' ELSE identity_seal_refusal(p_session) END;
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid, NULL::text, NULL::uuid, NULL::text, NULL::boolean, NULL::jsonb; RETURN; END IF;

  -- One at a time, so two of one name cannot both find nobody here.
  PERFORM pg_advisory_xact_lock(241, 1);
  SELECT * INTO s FROM school_start x WHERE x.request_id = p_request;
  IF FOUND THEN
    RETURN QUERY SELECT true, 'already'::text, c.id, c.name, u.id, u.name, NULL::boolean, NULL::jsonb FROM school c LEFT JOIN app_user u ON u.id = s.office_person WHERE c.id = s.school_id;
    RETURN;
  END IF;
  SELECT * INTO q FROM school_add_request r WHERE r.id = p_request FOR UPDATE;
  v_why := CASE
    WHEN q.id IS NULL THEN 'no_such_request'
    WHEN q.person_id = v_me THEN 'own_request'
    WHEN q.state <> 'open' THEN 'already_decided'
    WHEN school_add_request_shown(q.state, q.requested_at) = 'lapsed' THEN 'lapsed'
    WHEN char_length(v_name) NOT BETWEEN 2 AND 80 OR v_name !~ '[[:alnum:]].*[[:alnum:]]'
      OR v_name ~ '[[:cntrl:]\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]' THEN 'name_required'
    WHEN v_name ~ '[^\u0020-\u024F\u2018\u2019\u2013]' THEN 'name_letters'
    WHEN p_province IS NULL OR p_province <> ALL (ARRAY['Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape']) THEN 'province_required'
    WHEN p_phoned IS NOT TRUE THEN 'phone_first'
    WHEN v_number !~ '^\+?[0-9][0-9 ]{7,19}$' OR char_length(regexp_replace(v_number, '[^0-9]', '', 'g')) < 9 THEN 'number_required'
    WHEN char_length(btrim(coalesce(p_office_name, ''))) NOT BETWEEN 2 AND 80 THEN 'office_name_required'
    WHEN v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 200 THEN 'email_invalid'
    -- One word for all of them: he is told to name somebody else, and never why.
    WHEN EXISTS (SELECT 1 FROM app_user u WHERE lower(u.email) = v_email
                   AND (NOT u.active OR u.player_id IS NOT NULL OR person_is_pupil(u.id)
                        OR EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = u.id AND (a.role IN ('player', 'selfaccess')
                              OR EXISTS (SELECT 1 FROM duty_suspension x WHERE x.assignment_id = a.id AND x.lifted_at IS NULL))))) THEN 'account_barred' END;
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid, NULL::text, NULL::uuid, NULL::text, NULL::boolean, NULL::jsonb; RETURN; END IF;

  SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'province', c.province) ORDER BY c.name) INTO v_here
    FROM school c WHERE school_name_key(c.name) = school_name_key(v_name) AND NOT (c.id = ANY (coalesce(p_not, '{}')));
  IF v_here IS NOT NULL THEN RETURN QUERY SELECT false, 'seems_here'::text, NULL::uuid, NULL::text, NULL::uuid, NULL::text, NULL::boolean, v_here; RETURN; END IF;

  -- Somebody's already: another school's, or his own; or an account he is shown the name on, and says it is the person.
  SELECT u.id, u.name, u.school_id INTO w FROM app_user u WHERE lower(u.email) = v_email;
  v_why := CASE WHEN w.id = v_me THEN 'not_yourself' WHEN w.school_id IS NOT NULL THEN 'email_belongs_to_another_school'
                WHEN w.id IS NOT NULL AND w.id IS DISTINCT FROM p_person THEN 'account_here' END;
  IF v_why IS NOT NULL THEN
    RETURN QUERY SELECT false, v_why, NULL::uuid, NULL::text, CASE v_why WHEN 'account_here' THEN w.id END, CASE v_why WHEN 'account_here' THEN w.name::text END, NULL::boolean, NULL::jsonb; RETURN;
  END IF;

  BEGIN
    -- Its short code: the first letters of its name, and a number where another school has them.
    v_base := upper(left(regexp_replace(school_name_key(v_name), '[^a-z0-9]', '', 'g'), 3));
    IF char_length(v_base) < 2 THEN v_base := 'SCH'; END IF;
    v_code := v_base;
    WHILE EXISTS (SELECT 1 FROM school c WHERE upper(c.code) = v_code) LOOP i := i + 1; v_code := v_base || i; END LOOP;
    INSERT INTO school (code, name, kind, province) VALUES (v_code, v_name, 'school', p_province) RETURNING id INTO v_school;

    -- Every switch but the ones it keeps, off by a row of its own: what the platform's default is, or becomes, never opens one here.
    INSERT INTO feature_grant (key, school_id, granted, note, changed_by)
    SELECT f.key, v_school, false, 'A new school starts with ' || f.label || ' off, until the platform grants it.', v_me
      FROM feature_flag f WHERE f.key <> ALL (school_starts_with());

    SELECT e.ok, e.reason, e.user_id INTO d FROM enrol_person(v_email, btrim(p_office_name), 'schooladmin', v_school, NULL, NULL, 'Named by SCRBRD as the first office person when the school was added.') e;
    -- Its own words pass; anything else it answers is not one for a screen.
    IF NOT coalesce(d.ok, false) THEN RAISE EXCEPTION 'school_refused:%', CASE WHEN d.reason ~ '^[a-z_]+$' THEN d.reason ELSE 'refused' END USING ERRCODE = 'P0241'; END IF;
    v_user := d.user_id;
    -- Somebody signed up at that address this very moment: he has been shown nobody, so nobody is let in.
    IF w.id IS NULL AND (SELECT u.created_at FROM app_user u WHERE u.id = v_user) <> now() THEN RAISE EXCEPTION 'school_refused:refused' USING ERRCODE = 'P0241'; END IF;

    SELECT x.ok, x.reason INTO d FROM school_add_request_decide(p_request, 'added') x;
    IF NOT coalesce(d.ok, false) THEN RAISE EXCEPTION 'school_refused:%', coalesce(d.reason, 'refused') USING ERRCODE = 'P0241'; END IF;

    INSERT INTO school_start (school_id, request_id, phoned_by, phone_number, office_person, office_named, office_yes_at, not_these)
    VALUES (v_school, p_request, v_me, v_number, v_user, btrim(p_office_name), CASE WHEN w.id IS NOT NULL THEN now() END, coalesce(p_not, '{}'));
    INSERT INTO control_change (kind, school_id, before, after, reason, changed_by, changed_at)
    VALUES ('standing', v_school, NULL, jsonb_build_object('standing', 'added'), 'Phoned the school on ' || v_number || ' first, then added it and named its first office person.'
      || CASE WHEN w.id IS NOT NULL THEN ' The address had an account already; shown the name on it, the owner said it is that person.' ELSE '' END, v_me, clock_timestamp());
  EXCEPTION WHEN SQLSTATE 'P0241' THEN
    RETURN QUERY SELECT false, substring(SQLERRM FROM 'school_refused:(.*)'), NULL::uuid, NULL::text, NULL::uuid, NULL::text, NULL::boolean, NULL::jsonb; RETURN;
  END;
  -- He signs in as he does already, where he has a sign-in of his own: then no code is needed.
  RETURN QUERY SELECT true, NULL::text, v_school, v_name, u.id, u.name, EXISTS (SELECT 1 FROM auth_identity k WHERE k.user_id = u.id AND k.revoked_at IS NULL), NULL::jsonb
                 FROM app_user u WHERE u.id = v_user;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · The schools whose office has not signed in yet ─────────────
/** For the owner alone: until somebody of the school's office has signed in since it was added, so a lost or lapsed code is seen and given again. */
CREATE OR REPLACE FUNCTION school_starts()
RETURNS TABLE (school_id uuid, school_name text, office_id uuid, office_name text, office_email text, added_at timestamptz, phone_number text, code_until timestamptz, own_signin boolean, no_dso boolean) AS $$
  SELECT c.id, c.name, u.id, u.name, u.email, s.phoned_at, s.phone_number,
         (SELECT max(l.expires_at) FROM login_code l WHERE l.user_id = u.id AND l.used_at IS NULL AND l.expires_at > now()),
         EXISTS (SELECT 1 FROM auth_identity k WHERE k.user_id = u.id AND k.revoked_at IS NULL),
         NOT EXISTS (SELECT 1 FROM role_assignment a WHERE a.school_id = c.id AND a.role = 'dso' AND a.active)
    FROM school_start s JOIN school c ON c.id = s.school_id AND c.archived_at IS NULL JOIN app_user u ON u.id = s.office_person
   WHERE app_is_platform_wide() AND NOT app_pad_scoped() AND app_support_access_id() IS NULL
     AND EXISTS (SELECT 1 FROM second_step_roles(app_user_id()) r WHERE r.role = 'superadmin' AND r.school_id IS NULL)
     AND NOT EXISTS (SELECT 1 FROM role_assignment a JOIN auth_session z ON z.user_id = a.person_id AND z.issued_at >= s.phoned_at
                      WHERE a.school_id = s.school_id AND a.role IN ('schooladmin', 'principal') AND a.active AND a.expires_at IS NULL)
   ORDER BY s.phoned_at
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['school_request_accept(uuid,uuid,text,text,boolean,text,text,text,uuid[],uuid)', 'school_starts()'];
  own constant text[] := ARRAY['school_name_key(text)', 'school_start_kept()', 'school_starts_with()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON school_start FROM %s', r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR p.prosecdef <> (f = ANY (app))
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app))
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee NOT IN (p.proowner, 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/241: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM unnest(school_starts_with()) k WHERE NOT EXISTS (SELECT 1 FROM feature_flag f WHERE f.key = k)) THEN RAISE EXCEPTION 'db/241: a switch a new school keeps is missing'; END IF;
  -- A locked switch is read before a school's own row: one locked on would be on at a new school too.
  IF EXISTS (SELECT 1 FROM feature_flag f WHERE f.locked AND f.enabled AND f.key <> ALL (school_starts_with())) THEN RAISE EXCEPTION 'db/241: a switch is locked on for every school, so a new school cannot start without it: unlock it, or keep it in school_starts_with()'; END IF;
END $grants$;

RESET lock_timeout;
