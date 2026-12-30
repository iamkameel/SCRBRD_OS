-- ══════════════════════════════════════════════════════════════════
--  254 · Who stands where at a school match
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 30 Dec 2026: umpires "should see all matches but only be able to score
-- or umpire matches they're assigned to".
--
-- ── 1 · AN UMPIRE SEES THE SCHOOL'S MATCHES, AND ACTS IN HIS OWN ────
-- Every umpire the school has said yes to is on its register (school_official, db/222) and holds
-- the umpire's role there, whichever door he came in by: the office added him on People, the
-- director wrote him on the sheet, or he asked (db/248). The two are kept as one from here on.
--   On the register, with an account     he is given the role           school_official_sees()
--   Given the role for the whole school  he is put on the register      umpire_role_on_register()
--   Retired, or his email moved          the role ends
--   The role ended                       off the matches still to come, and retired
-- An umpire who is stopped (db/251) is given nothing then, and what he is owed when it is lifted.
--   SEES: fixtures, live scores and scorecards. team.read leaves the role: training sessions, a
-- side's own posts, its drills, its kit and its caps are nothing a match needs.
--   ACTS (officiating.report, discipline.write) only at a match he is on, from when he is put on
-- it until its result is official: umpire_acts(), asked by the decision functions themselves. The
-- pen goes with the scorer's duty, as ever, and the umpire's yes to a result with the umpire's.
-- What he filed before is not touched.
--
-- ── 2 · ONE PERSON MAY UMPIRE AND SCORE ─────────────────────────────
-- "A coach/umpire out in the middle may score a match and umpire simultaneously. Circumstances
-- will allow it for school and club cricket." (Kameel, 30 Dec 2026.) Two duties, each its own line
-- and its own appointment, taken off apart. His yes to the result says "also scored it" wherever it
-- is shown, and the director's acknowledgement is still the second pair of eyes.
--
-- TO PASTE: after db/253, as the schema owner, as ONE TRANSACTION, all of it or none:
-- psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor with the whole file in one run. BEFORE the API
-- that lists it. Safe to paste twice. Its proof is db/99 §233.

SET lock_timeout = '10s';

DO $first$ BEGIN
  IF to_regprocedure('safeguarding_stops(uuid,uuid,text)') IS NULL OR to_regprocedure('umpire_request_grant(uuid,uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'db/254: paste every earlier file first';
  END IF;
END $first$;

-- ── 1 · The umpire ────────────────────────────────────────────────
/**
 * May the caller act as an umpire at this match: is he on it, and is its result still open? p_own is the match his
 * appointment names, if it names one. Asked by the decision functions, of the umpire's role alone.
 */
CREATE OR REPLACE FUNCTION umpire_acts(p_own uuid, p_match uuid) RETURNS boolean AS $$
BEGIN
  IF p_match IS NULL THEN RETURN false; END IF;
  IF p_match = '00000000-0000-0000-0000-000000000000'::uuid THEN RETURN p_own IS NOT NULL; END IF;
  IF p_own IS DISTINCT FROM p_match AND (p_own IS NOT NULL OR NOT EXISTS (
       SELECT 1 FROM match_official o WHERE o.match_id = p_match AND o.person_id = app_user_id() AND NOT o.withdrawn AND o.duty <> 'scorer'
          AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.duty_id = o.id AND d.lifted_at IS NULL))) THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM match_result_confirmation c WHERE c.match_id = p_match AND c.lapsed_at IS NULL AND c.withdrawn_at IS NULL) THEN RETURN true; END IF;
  RETURN (SELECT c.state IS DISTINCT FROM 'official' FROM match_official_core(p_match) c);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The umpire's role at a school, for the whole of it: once, to an adult whose account is open and who is not stopped there. */
CREATE OR REPLACE FUNCTION umpire_role_give(p_person uuid, p_school uuid) RETURNS void AS $$
  INSERT INTO role_assignment (person_id, role, school_id)
  SELECT u.id, 'official', p_school FROM app_user u
   WHERE u.id = p_person AND u.active AND NOT pupil_signin_child_account(u.id) AND NOT safeguarding_stops(u.id, p_school, NULL)
     AND NOT EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = u.id AND a.school_id = p_school AND a.role = 'official' AND a.active
                        AND a.team_code IS NULL AND a.fixture_id IS NULL AND a.valid_until IS NULL AND a.expires_at IS NULL)
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** On the register: the role with it. Off it, or another account in his place: the role ends. */
CREATE OR REPLACE FUNCTION school_official_sees() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.person_id IS NOT NULL AND (NEW.retired_at IS NOT NULL OR NEW.person_id IS DISTINCT FROM OLD.person_id) THEN
    UPDATE role_assignment a SET active = false WHERE a.person_id = OLD.person_id AND a.school_id = OLD.school_id AND a.role = 'official' AND a.active
       AND a.team_code IS NULL AND a.fixture_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM school_official s WHERE s.school_id = OLD.school_id AND s.person_id = OLD.person_id AND s.retired_at IS NULL);
  END IF;
  IF NEW.person_id IS NOT NULL AND NEW.retired_at IS NULL THEN PERFORM umpire_role_give(NEW.person_id, NEW.school_id); END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER school_official_sees AFTER INSERT OR UPDATE OF person_id, retired_at ON school_official
  FOR EACH ROW EXECUTE FUNCTION school_official_sees();

/** Given the role for the school: on its register, where the director puts him on a match from. His own row where there is one. */
CREATE OR REPLACE FUNCTION umpire_put_on_register(p_person uuid, p_school uuid, p_by uuid) RETURNS void AS $$
DECLARE u app_user%ROWTYPE; v_own uuid; d record;
BEGIN
  SELECT * INTO u FROM app_user x WHERE x.id = p_person AND x.active;
  IF NOT FOUND OR pupil_signin_child_account(u.id) OR nullif(btrim(u.email), '') IS NULL OR length(btrim(u.email)) > 200
     OR EXISTS (SELECT 1 FROM school_official s WHERE s.school_id = p_school AND s.person_id = u.id AND s.retired_at IS NULL) THEN RETURN; END IF;
  SELECT s.id INTO v_own FROM school_official s WHERE s.school_id = p_school AND s.retired_at IS NULL AND s.email = lower(btrim(u.email)) FOR UPDATE;
  IF v_own IS NULL THEN
    INSERT INTO school_official (school_id, full_name, email, person_id, adult_by, updated_by)
    VALUES (p_school, CASE WHEN length(btrim(u.name)) >= 2 THEN btrim(left(btrim(u.name), 80)) ELSE split_part(btrim(u.email), '@', 1) || ' (umpire)' END, lower(btrim(u.email)), u.id, p_by, p_by);
    RETURN;
  END IF;
  -- Another account answers to that address: a person looks, on the sheet.
  UPDATE school_official SET person_id = u.id WHERE id = v_own AND person_id IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  FOR d IN SELECT o.id FROM match_official o JOIN match m ON m.id = o.match_id AND m.status NOT IN ('complete', 'abandoned')
            WHERE o.school_official_id = v_own AND NOT o.withdrawn AND o.person_id IS NULL AND o.appointed_by IS DISTINCT FROM u.id
              AND NOT EXISTS (SELECT 1 FROM match_official x WHERE x.match_id = o.match_id AND x.person_id = u.id AND NOT x.withdrawn) LOOP
    UPDATE match_official SET person_id = u.id WHERE id = d.id;
    PERFORM match_official_link(d.id);
  END LOOP;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The role for the whole school given, or ended: the register says the same. */
CREATE OR REPLACE FUNCTION umpire_role_on_register() RETURNS trigger AS $$
DECLARE s record;
BEGIN
  IF TG_OP = 'INSERT' THEN PERFORM umpire_put_on_register(NEW.person_id, NEW.school_id, app_user_id()); RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = NEW.person_id AND a.school_id = NEW.school_id AND a.role = 'official' AND a.active
                AND a.team_code IS NULL AND a.fixture_id IS NULL) THEN RETURN NULL; END IF;
  FOR s IN SELECT x.id FROM school_official x WHERE x.school_id = NEW.school_id AND x.person_id = NEW.person_id AND x.retired_at IS NULL FOR UPDATE LOOP
    -- What he was still to stand at is told as any duty taken off (db/219), and asked about again (db/238).
    UPDATE match_official o SET withdrawn = true FROM match m WHERE m.id = o.match_id AND m.status NOT IN ('complete', 'abandoned') AND o.school_official_id = s.id AND NOT o.withdrawn;
    UPDATE school_official SET email = NULL, phone = NULL, retired_by = app_user_id(), retired_at = now() WHERE id = s.id;
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER umpire_role_given AFTER INSERT ON role_assignment FOR EACH ROW
  WHEN (NEW.role = 'official' AND NEW.active AND NEW.school_id IS NOT NULL AND NEW.team_code IS NULL AND NEW.fixture_id IS NULL AND NEW.expires_at IS NULL)
  EXECUTE FUNCTION umpire_role_on_register();
CREATE OR REPLACE TRIGGER umpire_role_ended AFTER UPDATE OF active ON role_assignment FOR EACH ROW
  WHEN (NEW.role = 'official' AND OLD.active AND NOT NEW.active AND NEW.school_id IS NOT NULL AND NEW.team_code IS NULL AND NEW.fixture_id IS NULL)
  EXECUTE FUNCTION umpire_role_on_register();

/** A stop lifted: the role a register he is on would have given him meanwhile. */
CREATE OR REPLACE FUNCTION umpire_stop_lifted() RETURNS trigger AS $$
BEGIN
  PERFORM umpire_role_give(s.person_id, s.school_id) FROM school_official s WHERE s.school_id = NEW.school_id AND s.person_id = NEW.person_id AND s.retired_at IS NULL;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER umpire_stop_lifted AFTER UPDATE OF lifted_at ON safeguarding_suspension FOR EACH ROW
  WHEN (OLD.lifted_at IS NULL AND NEW.lifted_at IS NOT NULL) EXECUTE FUNCTION umpire_stop_lifted();

-- Nothing a match needs. packages/policy roles.mjs, and WITHDRAWN_SINCE_01.
DELETE FROM role_capability WHERE role = 'official' AND capability = 'team.read';

DO $acts$
DECLARE
  f text; v_src text; v_acl text; v_n integer;
  a constant text := 'AND rc.capability = p_capability';
  b text;
BEGIN
  FOREACH f IN ARRAY ARRAY['app_can(text,uuid,text,uuid,uuid)', 'app_can_held(text,uuid,text,uuid,uuid)', 'app_can_but_player(text,uuid,text,uuid,uuid)',
                           'app_can_but_scorer(text,uuid,text,uuid,uuid)', 'app_holds(text)'] LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = to_regprocedure(f);
    CONTINUE WHEN strpos(v_src, 'db/254') > 0;   -- a second paste
    b := a || E'\n       -- db/254: an umpire acts at a match he is on, until its result is official.\n       AND (a.role <> ''official'' OR rc.capability NOT IN (''officiating.report'', ''discipline.write'') OR '
           || CASE WHEN f LIKE 'app_holds%' THEN 'a.fixture_id IS NOT NULL)' ELSE 'umpire_acts(a.fixture_id, p_fixture))' END;
    v_n := (length(v_src) - length(replace(v_src, a, ''))) / length(a);
    IF v_n <> 1 THEN RAISE EXCEPTION 'db/254: % holds its line % times, not once', f, v_n; END IF;
    EXECUTE replace(pg_get_functiondef(to_regprocedure(f)), a, b);
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(f) AND strpos(p.prosrc, b) > 0 AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/254: % did not take its edit, or lost its rights', f;
    END IF;
  END LOOP;
END $acts$;

-- Who is an umpire here already, by either door.
SELECT umpire_put_on_register(a.person_id, a.school_id, NULL) FROM role_assignment a
 WHERE a.role = 'official' AND a.active AND a.school_id IS NOT NULL AND a.team_code IS NULL AND a.fixture_id IS NULL AND a.expires_at IS NULL
   AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND NOT safeguarding_stops(a.person_id, a.school_id, a.role);
SELECT umpire_role_give(s.person_id, s.school_id) FROM school_official s WHERE s.person_id IS NOT NULL AND s.retired_at IS NULL;

-- ── Bodies that change by a phrase ────────────────────────────────
DO $edits$
DECLARE e record; v_src text; v_acl text; v_n integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('answer_words(text,text,text)', ' has you on its list of umpires. When it puts you on a match, the day, the time and the ground come to you here.',
     ' has you on its list of umpires. You see its matches and their scores now. When it puts you on one, the day, the time and the ground come to you here.'),
    -- The register is every umpire now, so one the officer has stopped (db/251) is not on the sheet to be put down: a gap, never why.
    ('match_officials_sheet(uuid)', 'WHERE s.school_id = m.school_id AND s.retired_at IS NULL', 'WHERE s.school_id = m.school_id AND s.retired_at IS NULL AND NOT safeguarding_stops(s.person_id, s.school_id, NULL)'),
    ('match_official_add(uuid,text,text,uuid,text)', 'IF match_official_both(p_match, p_duty, v_person, v_own, v_union) THEN RETURN QUERY SELECT false, ''scorer_and_umpire'', NULL::uuid, false; RETURN; END IF;',
     '-- db/254: one person may be down as both.'),
    ('match_umpire_also(uuid,uuid)', 'AND s.school IS NOT NULL AND s.team IS NOT NULL) w', 'AND s.school IS NOT NULL AND s.team IS NOT NULL
          -- db/254: he put balls in this match''s log.
          UNION ALL SELECT ''also scored it'' WHERE EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = p_match AND b.scorer_user_id = p_user)) w')
  ) x(fn, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = to_regprocedure(e.fn);
    IF NOT FOUND THEN RAISE EXCEPTION 'db/254: there is no %', e.fn; END IF;
    v_src := replace(v_src, E'\r', '');
    CONTINUE WHEN strpos(v_src, e.b) > 0;   -- a second paste
    v_n := (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a);
    IF v_n <> 1 THEN RAISE EXCEPTION 'db/254: % holds "%" % times, not once; read what changed it before pasting', e.fn, e.a, v_n; END IF;
    EXECUTE replace(replace(pg_get_functiondef(to_regprocedure(e.fn)), E'\r', ''), e.a, e.b);
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(e.fn)) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/254: % lost its rights', e.fn; END IF;
  END LOOP;
END $edits$;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY[]::text[];
  own constant text[] := ARRAY['umpire_acts(uuid,uuid)', 'umpire_role_give(uuid,uuid)', 'school_official_sees()', 'umpire_put_on_register(uuid,uuid,uuid)',
                               'umpire_role_on_register()', 'umpire_stop_lifted()'];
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
      RAISE EXCEPTION 'db/254: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
