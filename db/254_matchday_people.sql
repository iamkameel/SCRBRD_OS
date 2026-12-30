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
-- ── 3 · ONE FIRST-AIDER FOR THE SCHOOL'S MATCH DAY ──────────────────
-- "It isn't a priority to always have a first aider assigned at every match. There might just be
-- one for the school for the match day covering all fields." (Kameel, 30 Dec 2026.) Put on for the
-- day he has a line on each of the school's matches that starts on it (day_id is the same on all):
-- everything asked of a line is asked as before. A match added that day, or moved to it, is his; one
-- moved away is not. His hours run from two hours before the first to two hours after the last. He
-- is reminded once, says "I understand" once, is taken off once, and the school is told once. Whoever
-- picks a side that day reads his name. No first-aider is an ordinary day: nothing says one is missing.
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

-- ── 3 · For the day ───────────────────────────────────────────────
ALTER TABLE match_first_aider ADD COLUMN IF NOT EXISTS day_id uuid;   -- the same on every line of one match day; NULL: for one match
CREATE INDEX IF NOT EXISTS match_first_aider_day ON match_first_aider (school_id, for_day) WHERE day_id IS NOT NULL AND taken_off_at IS NULL;

/** The other lines of this one's day that stand, at matches that go ahead. None for one match. */
CREATE OR REPLACE FUNCTION first_aid_day_lines(p_line uuid) RETURNS TABLE (line_id uuid, match_id uuid, starts_at timestamptz) AS $$
  SELECT x.id, m.id, m.starts_at FROM match_first_aider l JOIN match_first_aider x ON x.day_id = l.day_id AND x.id <> l.id AND x.taken_off_at IS NULL
    JOIN match m ON m.id = x.match_id AND m.status NOT IN ('postponed', 'abandoned') AND sa_date(m.starts_at) = x.for_day
   WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** first_aid_hours() of a line: for the day, from the first match's to the last one's. */
CREATE OR REPLACE FUNCTION first_aid_line_hours(p_line uuid, p_at timestamptz) RETURNS TABLE (opens timestamptz, closes timestamptz, first_day date, last_day date) AS $$
  SELECT least(h.opens, d.opens), greatest(h.closes, d.closes), h.first_day, h.last_day
    FROM match_first_aider l CROSS JOIN LATERAL first_aid_hours(l.match_id, p_at) h
    LEFT JOIN LATERAL (SELECT min(o.opens) AS opens, max(o.closes) AS closes FROM first_aid_day_lines(l.id) x CROSS JOIN LATERAL first_aid_hours(x.match_id, p_at) o
                        WHERE sa_date(o.opens) = sa_date(h.opens)) d ON l.day_id IS NOT NULL
   WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is this the day's first line, which stands for all of it where a person is told once? One for one match always is. */
CREATE OR REPLACE FUNCTION first_aid_leads(p_line uuid) RETURNS boolean AS $$
  SELECT l.day_id IS NULL OR NOT EXISTS (SELECT 1 FROM first_aid_day_lines(l.id) x WHERE (x.starts_at, x.line_id) < (m.starts_at, l.id))
    FROM match_first_aider l JOIN match m ON m.id = l.match_id WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What he is down for, in words: "the school's matches on Sat 9 Jan", or the match. */
CREATE OR REPLACE FUNCTION first_aid_line_words(p_line uuid) RETURNS text AS $$
  SELECT CASE WHEN l.day_id IS NULL THEN first_aid_match_words(l.match_id, l.school_id) ELSE 'the school''s matches on ' || to_char(l.for_day, 'Dy FMDD Mon') END
    FROM match_first_aider l WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Has he gone from all of his day, not from one match of it? */
CREATE OR REPLACE FUNCTION first_aid_day_gone(p_line uuid) RETURNS boolean AS $$
  SELECT l.day_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM first_aid_day_lines(l.id) x WHERE first_aider_stands(x.line_id)) FROM match_first_aider l WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The coaches and team managers of every side he was down for on his day. */
CREATE OR REPLACE FUNCTION first_aid_day_staff(p_line uuid) RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT s.id), '{}') FROM match_first_aider l JOIN match_first_aider x ON x.day_id = l.day_id JOIN match m ON m.id = x.match_id AND m.status NOT IN ('complete', 'abandoned', 'postponed')
   CROSS JOIN LATERAL (VALUES (m.school_id, m.team_code), (m.away_school_id, m.away_team_code)) e(school, team)
   CROSS JOIN LATERAL unnest(first_aid_staff(l.school_id, e.team, m.id, ARRAY['coach', 'teammanager'])) s(id)
   WHERE l.id = p_line AND e.school = l.school_id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** One day's first-aider on every match of the school's that starts on it. */
CREATE OR REPLACE FUNCTION first_aid_day_fill(p_day uuid) RETURNS void AS $$
  INSERT INTO match_first_aider (match_id, school_id, full_name, email, person_id, for_day, put_on_by, put_on_at, cert_reference, cert_issued, cert_expires, understood_at, day_id)
  SELECT m.id, l.school_id, l.full_name, l.email, l.person_id, l.for_day, l.put_on_by, l.put_on_at, l.cert_reference, l.cert_issued, l.cert_expires, l.understood_at, l.day_id
    FROM (SELECT * FROM match_first_aider x WHERE x.day_id = p_day AND x.taken_off_at IS NULL ORDER BY x.put_on_at, x.id LIMIT 1) l
    JOIN match m ON l.school_id IN (m.school_id, m.away_school_id) AND m.starts_at >= l.for_day::timestamp AT TIME ZONE 'Africa/Johannesburg' AND m.starts_at < (l.for_day + 1)::timestamp AT TIME ZONE 'Africa/Johannesburg'
     AND m.status NOT IN ('complete', 'abandoned', 'postponed')
   WHERE NOT EXISTS (SELECT 1 FROM match_first_aider o WHERE o.match_id = m.id AND o.school_id = l.school_id AND o.taken_off_at IS NULL AND (o.email = l.email OR o.person_id = l.person_id))
  ON CONFLICT DO NOTHING
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A match made, moved or called on again: it joins the day it is on, and leaves the one it was. */
CREATE OR REPLACE FUNCTION first_aid_day_moves() RETURNS trigger AS $$
DECLARE v uuid;
BEGIN
  UPDATE match_first_aider x SET taken_off_at = now(), taken_off_by = x.put_on_by, taken_off_how = 'moved'
   WHERE x.match_id = NEW.id AND x.day_id IS NOT NULL AND x.taken_off_at IS NULL AND x.for_day <> sa_date(NEW.starts_at);
  FOR v IN SELECT DISTINCT x.day_id FROM match_first_aider x WHERE x.day_id IS NOT NULL AND x.taken_off_at IS NULL AND x.for_day = sa_date(NEW.starts_at) AND x.school_id IN (NEW.school_id, NEW.away_school_id) LOOP
    PERFORM first_aid_day_fill(v);
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER first_aid_day_moves AFTER INSERT OR UPDATE OF starts_at, status, school_id, away_school_id ON match FOR EACH ROW EXECUTE FUNCTION first_aid_day_moves();

/** "I understand" is said once for the day. */
CREATE OR REPLACE FUNCTION first_aid_day_understood() RETURNS trigger AS $$
BEGIN
  UPDATE match_first_aider x SET understood_at = NEW.understood_at WHERE x.day_id = NEW.day_id AND x.understood_at IS NULL AND x.taken_off_at IS NULL;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER first_aid_day_understood AFTER UPDATE OF understood_at ON match_first_aider FOR EACH ROW
  WHEN (NEW.day_id IS NOT NULL AND OLD.understood_at IS NULL AND NEW.understood_at IS NOT NULL) EXECUTE FUNCTION first_aid_day_understood();

/**
 * Put one on for every match of the school's on the day of this one. Every rule and every word is first_aider_put_on()'s;
 * one already down for this match alone is put on the others too. → its words
 */
CREATE OR REPLACE FUNCTION first_aider_put_on_day(p_match uuid, p_school uuid, p_name text, p_email text, p_adult boolean,
                                                  p_reference text, p_issued date, p_expires date, p_seen boolean) RETURNS TABLE (code text, line_id uuid) AS $$
DECLARE r record; v_line uuid; v_day uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('app.first_aid_day', '1', true);
  SELECT * INTO r FROM first_aider_put_on(p_match, p_school, p_name, p_email, p_adult, p_reference, p_issued, p_expires, p_seen);
  PERFORM set_config('app.first_aid_day', '', true);
  v_line := r.line_id;
  IF r.code = 'already_down' THEN
    SELECT x.id INTO v_line FROM match_first_aider x WHERE x.match_id = p_match AND x.school_id = p_school AND x.taken_off_at IS NULL AND x.day_id IS NULL AND x.email = lower(btrim(p_email));
  END IF;
  IF v_line IS NULL THEN RETURN QUERY SELECT r.code, NULL::uuid; RETURN; END IF;
  UPDATE match_first_aider x SET day_id = v_day WHERE x.id = v_line;
  PERFORM first_aid_day_fill(v_day);
  RETURN QUERY SELECT 'done', v_line;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What each line of my_first_aid() is part of, and whether its match is in play: the day's list starts at the one nearest now. */
CREATE OR REPLACE FUNCTION my_first_aid_day() RETURNS TABLE (id uuid, day_id uuid, playing boolean) AS $$
  SELECT l.id, l.day_id, m.status = 'live' FROM match_first_aider l JOIN match m ON m.id = l.match_id JOIN my_first_aid() a ON a.id = l.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The first-aider at this match, by name, to whoever picks a side of that school's in it, and to whoever puts one on. No row where there is none. */
CREATE OR REPLACE FUNCTION first_aiders_here(p_match uuid) RETURNS TABLE (school_id uuid, name text, whole_day boolean) AS $$
  SELECT l.school_id, l.full_name, l.day_id IS NOT NULL
    FROM match m JOIN match_first_aider l ON l.match_id = m.id
   WHERE m.id = p_match AND app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND first_aider_stands(l.id)
     AND ((l.school_id = m.school_id AND hurt_off_says(m.school_id, m.team_code, m.id)) OR (l.school_id = m.away_school_id AND hurt_off_says(m.away_school_id, m.away_team_code, m.id)) OR first_aider_keeper(l.school_id))
   ORDER BY l.day_id IS NULL, l.put_on_at
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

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
          UNION ALL SELECT ''also scored it'' WHERE EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = p_match AND b.scorer_user_id = p_user)) w'),
    -- 3 · the day's hours, words and people, wherever a line's are asked for.
    ('first_aider_at(uuid,timestamptz,boolean)', 'first_aid_hours(m.id, p_at) h', 'first_aid_line_hours(l.id, p_at) h'),
    ('my_first_aid()', 'first_aid_hours(m.id, now()) h', 'first_aid_line_hours(l.id, now()) h'),
    ('first_aid_sheet(uuid)', 'FROM first_aid_hours(p_match, now());', 'FROM first_aid_line_hours(l.id, now());'),
    ('first_aid_watch_for(uuid,uuid)', 'first_aid_hours(y.id, now()) h', 'first_aid_line_hours(x.id, now()) h'),
    ('first_aid_reminder_words(uuid)', 'first_aid_hours(m.id, m.starts_at) h', 'first_aid_line_hours(l.id, m.starts_at) h'),
    ('first_aid_reminder_words(uuid)', 'SELECT coalesce(fixture_side_label(m.school_id, m.team_code), ''A side'')', 'SELECT CASE WHEN l.day_id IS NULL THEN '''' ELSE ''Every field, all day: the first match is '' END || coalesce(fixture_side_label(m.school_id, m.team_code), ''A side'')'),
    ('first_aid_reminders_due(timestamptz)', 'AND first_aider_stands(x.id))', 'AND first_aider_stands(x.id) AND first_aid_leads(x.id))'),
    ('first_aider_put_on(uuid,uuid,text,text,boolean,text,date,date,boolean)', '|| first_aid_match_words(p_match, p_school) ||',
     '|| CASE WHEN current_setting(''app.first_aid_day'', true) = ''1'' THEN ''the school''''s matches on '' || to_char(sa_date(m.starts_at), ''Dy FMDD Mon'') ELSE first_aid_match_words(p_match, p_school) END ||'),
    ('first_aider_gone(uuid,text)', 'first_aid_hours(m.id, now());', 'first_aid_line_hours(l.id, now());
  -- db/254: of a day he has gone from altogether, said once.
  IF first_aid_day_gone(l.id) AND EXISTS (SELECT 1 FROM match_first_aider x JOIN notification z ON z.subject_id = x.id AND z.published_at = now() WHERE x.day_id = l.day_id AND x.id <> l.id AND z.title IN (''No first-aider now'', ''One first-aider now'')) THEN RETURN; END IF;'),
    ('first_aider_gone(uuid,text)', 'v_words := first_aid_match_words(m.id, l.school_id);', 'v_words := CASE WHEN first_aid_day_gone(l.id) THEN first_aid_line_words(l.id) ELSE first_aid_match_words(m.id, l.school_id) END;'),
    ('first_aider_gone(uuid,text)', 'AND x.taken_off_at IS NULL AND first_aider_stands(x.id)', 'AND x.taken_off_at IS NULL AND (x.day_id IS NOT NULL OR NOT first_aid_day_gone(l.id)) AND first_aider_stands(x.id)'),
    ('first_aider_gone(uuid,text)', 'unnest(first_aid_staff(l.school_id, CASE WHEN m.school_id = l.school_id THEN m.team_code ELSE m.away_team_code END, m.id, ARRAY[''coach'', ''teammanager''])) x',
     'unnest(CASE WHEN first_aid_day_gone(l.id) THEN first_aid_day_staff(l.id) ELSE first_aid_staff(l.school_id, CASE WHEN m.school_id = l.school_id THEN m.team_code ELSE m.away_team_code END, m.id, ARRAY[''coach'', ''teammanager'']) END) x'),
    ('first_aider_take_off(uuid)', 'taken_off_how = v_how WHERE x.id = l.id;', 'taken_off_how = v_how WHERE x.id = l.id OR (x.day_id = l.day_id AND x.taken_off_at IS NULL);'),
    ('first_aid_page(uuid)', 'first_aid_match_words(m.id, l.school_id)', 'first_aid_line_words(l.id)'),
    ('first_aid_page(uuid)', 'AND m.status NOT IN (''abandoned'')', 'AND m.status NOT IN (''abandoned'') AND first_aid_leads(l.id)'),
    ('first_aiders_sheet(uuid)', '''lastDay'', h.last_day,', '''lastDay'', h.last_day,
      ''day'', sa_date(m.starts_at), ''dayMatches'', (SELECT count(*) FROM match y WHERE e.id IN (y.school_id, y.away_school_id) AND sa_date(y.starts_at) = sa_date(m.starts_at) AND y.status NOT IN (''abandoned'', ''postponed'')),'),
    ('first_aiders_sheet(uuid)', '''moved'', l.for_day <> sa_date(m.starts_at),', '''moved'', l.for_day <> sa_date(m.starts_at), ''allDay'', l.day_id IS NOT NULL,')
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
  app constant text[] := ARRAY['first_aider_put_on_day(uuid,uuid,text,text,boolean,text,date,date,boolean)', 'my_first_aid_day()', 'first_aiders_here(uuid)'];
  own constant text[] := ARRAY['umpire_acts(uuid,uuid)', 'umpire_role_give(uuid,uuid)', 'school_official_sees()', 'umpire_put_on_register(uuid,uuid,uuid)',
                               'umpire_role_on_register()', 'umpire_stop_lifted()',
                               'first_aid_day_lines(uuid)', 'first_aid_line_hours(uuid,timestamptz)', 'first_aid_leads(uuid)', 'first_aid_line_words(uuid)', 'first_aid_day_gone(uuid)', 'first_aid_day_staff(uuid)',
                               'first_aid_day_fill(uuid)', 'first_aid_day_moves()', 'first_aid_day_understood()'];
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
