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
--   SEES: fixtures, live scores and scorecards, and notices sent to him. team.read leaves the role: training sessions, a
-- side's own posts and notices, its drills, its kit and its caps are nothing a match needs.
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
-- ── 4 · THE ADULT OFF THE FIELD, AND THE PUPIL WITH THE BAG ─────────
-- "Pupils can" be first-aiders: "I did it when I was at school after getting my St John's first aid certificate." Under
-- eighteen: "Yes, name an adult off the field." (Kameel, 30 Dec 2026.) One table for both: match_adult.
--   THE PUPIL    put on by whoever puts an adult on, with a certificate the school has seen (kept on his own record, not an
--     adult's clearance) and his own sign-in open. Under eighteen only with an adult beside him, asked for again each time:
--     nobody beside him, and he is not first-aider. He may be one of the boys playing ("one of the boys playing is the first
--     aider"), and then has no phone on him: the adult beside him is told all he is told, when he is, and can do all he can.
--     So one is asked for of a boy of eighteen who plays too, who may answer "somebody who isn't on SCRBRD". Never while he
--     umpires or scores; never about himself: while he is the one hurt, the adult has the bag.
--     He reads what an adult first-aider reads, less: only a boy who is off now or whom he recorded, and nothing of who has
--     been told. His parents are told, and may say no; it stands until whoever said it says yes.
--   THE SIDE     where everybody who runs a side is down to umpire or score, SCRBRD asks them, and whoever fills the
--     duties, the day before and that morning: "Who looks after the side?" One tap answers, and it is asked no more.
--   THE ADULT    the school's own, not stopped, not a pupil, and neither umpiring nor scoring then. Records "hurt, off" and
--     what followed for that side as an assistant coach does, on a screen of their own, and is told when a boy is hurt.
-- The officer's page is version 2, and needs her yes again (D2): she is asked when this is pasted.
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

/**
 * db/123's question of a side's notice. A side's own news, and what happens to it (news.read, fixture.read), is for
 * whoever reads the side (team.read) or every side's news (news.team.read), and a match's for whoever keeps its ground
 * too. One about a child is asked of that child. Whoever a notice names reads it. It is what db/110 asks of a side's posts.
 */
CREATE OR REPLACE FUNCTION notice_follows_side(p_cap text, p_school uuid, p_team text, p_kind text, p_subject_kind text, p_subject uuid, p_child uuid, p_recipient uuid, p_at timestamptz)
RETURNS boolean AS $$
  SELECT p_team IS NULL OR p_recipient IS NOT NULL
      OR p_kind = 'safeguarding'
      OR (p_kind = 'notice' AND p_subject_kind = 'news' AND p_subject IS NOT NULL)     -- its post is asked
      OR CASE WHEN p_child IS NOT NULL THEN q.cap = p_cap OR app_can(q.cap, p_school, p_team, p_child, '00000000-0000-0000-0000-000000000000'::uuid)
              -- the side on the notice's day; and a match's, to that end of the match and its sheet
              ELSE side_reach_on(q.cap, p_school, p_team, '00000000-0000-0000-0000-000000000000'::uuid, sa_date(p_at))
                   OR (p_subject_kind = 'match' AND p_subject IS NOT NULL AND fixture_end_reach(q.cap, p_subject, p_school, p_team)) END
      OR (q.cap <> p_cap AND (app_can('news.team.read', p_school, '*', 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
                              OR (p_subject_kind = 'match' AND p_child IS NULL AND app_can('facility.manage', p_school, p_team, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid))))
    FROM (SELECT CASE WHEN p_cap IN ('news.read', 'fixture.read') THEN 'team.read' ELSE p_cap END AS cap) q
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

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

-- ── 4 · The adult off the field, and the pupil with the bag ───────
/**
 * One adult, named: beside a pupil first-aider (line_id, for every match that line's day has), or looking after a side
 * whose only coach is out in the middle or scoring (team_code). person_id is NULL where they are
 * not on SCRBRD: answered, and nobody is asked again. Closed: its own functions, and nobody else.
 */
CREATE TABLE IF NOT EXISTS match_adult (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id  uuid NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  team_code text,
  line_id   uuid REFERENCES match_first_aider(id) ON DELETE CASCADE,
  person_id uuid REFERENCES app_user(id) ON DELETE CASCADE,
  for_day   date NOT NULL,
  named_by  uuid NOT NULL REFERENCES app_user(id),
  named_at  timestamptz NOT NULL DEFAULT now(),
  ended_at  timestamptz,
  ended_by  uuid REFERENCES app_user(id),
  CONSTRAINT match_adult_what CHECK ((line_id IS NULL) = (team_code IS NOT NULL)),
  CONSTRAINT match_adult_ended CHECK ((ended_at IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS match_adult_side ON match_adult (match_id, school_id, team_code) WHERE ended_at IS NULL AND line_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS match_adult_line ON match_adult (line_id) WHERE ended_at IS NULL AND line_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS match_adult_person ON match_adult (person_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS match_official_person ON match_official (person_id) WHERE person_id IS NOT NULL AND NOT withdrawn;

/** A pupil's first-aid certificate, as whoever put him on has seen it. His record's, not an adult's clearance (adult_clearance). */
CREATE TABLE IF NOT EXISTS pupil_first_aid_certificate (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id  uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  school_id  uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  reference  text NOT NULL CHECK (length(reference) BETWEEN 3 AND 60),
  issued_on  date NOT NULL,
  expires_on date NOT NULL,
  seen_by    uuid NOT NULL REFERENCES app_user(id),
  seen_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pupil_first_aid_certificate_dates CHECK (expires_on > issued_on AND expires_on <= issued_on + 1827)
);
CREATE INDEX IF NOT EXISTS pupil_first_aid_certificate_boy ON pupil_first_aid_certificate (player_id, school_id);

DO $closed$
DECLARE t text; r text;
BEGIN
  FOREACH t IN ARRAY ARRAY['match_adult', 'pupil_first_aid_certificate'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
      IF r = 'public' OR to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON %I FROM %s', t, r); END IF;
    END LOOP;
  END LOOP;
END $closed$;

-- His parents' no takes a line off as the officer's does, and is theirs to take back.
ALTER TABLE match_first_aider DROP CONSTRAINT IF EXISTS match_first_aider_taken_off_how_check, DROP CONSTRAINT IF EXISTS match_first_aider_right;
ALTER TABLE match_first_aider ADD CONSTRAINT match_first_aider_taken_off_how_check CHECK (taken_off_how IN ('school', 'safeguarding', 'left', 'moved', 'family')),
  ADD CONSTRAINT match_first_aider_right CHECK ((put_right_at IS NULL) = (put_right_by IS NULL) AND (put_right_at IS NULL OR taken_off_how IN ('safeguarding', 'family')));

/** A new page is a new yes (docs/design/FIRST_AIDER.md D2): version 2 says a pupil may be first-aider, and how. */
CREATE OR REPLACE FUNCTION first_aid_page_version() RETURNS integer AS $$ SELECT 2 $$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/** The records of the boy whose own account this is. */
CREATE OR REPLACE FUNCTION pupil_account_boys(p_account uuid) RETURNS SETOF uuid AS $$
  SELECT u.player_id FROM app_user u WHERE u.id = p_account AND u.player_id IS NOT NULL
  UNION SELECT g.player_id FROM role_assignment a JOIN assignment_subject g ON g.assignment_id = a.id AND g.relationship = 'self' WHERE a.person_id = p_account AND a.active
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is he down to umpire or score this match, or one played at the same time? */
CREATE OR REPLACE FUNCTION match_person_out(p_person uuid, p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM match a
      JOIN (SELECT o.match_id FROM match_official o WHERE o.person_id = p_person AND NOT o.withdrawn
            UNION ALL SELECT o.match_id FROM school_official k JOIN match_official o ON o.school_official_id = k.id AND NOT o.withdrawn WHERE k.person_id = p_person
            UNION ALL SELECT r.fixture_id FROM role_assignment r WHERE r.person_id = p_person AND r.active AND r.fixture_id IS NOT NULL AND r.role IN ('scorer', 'official')) d ON true
      JOIN match b ON b.id = d.match_id
     WHERE a.id = p_match AND (b.id = a.id OR (b.status IN ('scheduled', 'live') AND b.starts_at < fixture_ends_at(a.starts_at, a.sport, a.format, a.overs) AND fixture_ends_at(b.starts_at, b.sport, b.format, b.overs) > a.starts_at)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** May this adult be the one off the field at this match? The school's own, not stopped, and not umpiring or scoring then. Asked each time. */
CREATE OR REPLACE FUNCTION match_adult_may(p_person uuid, p_school uuid, p_match uuid) RETURNS boolean AS $$
  SELECT p_person IS NOT NULL AND NOT person_is_pupil(p_person)
     AND person_live_at(p_person, p_school, ARRAY['coach', 'assistantcoach', 'teammanager', 'directorofsport', 'sportsadmin', 'schooladmin', 'principal', 'medical', 'fitness'])
     AND NOT match_person_out(p_person, p_match) AND NOT first_aider_barred(p_match, p_person)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The adult beside the first-aider of this line, at this line's match, as they may be now. NULL: nobody. */
CREATE OR REPLACE FUNCTION first_aider_adult(p_line uuid) RETURNS uuid AS $$
  SELECT a.person_id FROM match_first_aider l JOIN match_first_aider x ON x.school_id = l.school_id AND x.for_day = l.for_day AND (x.id = l.id OR x.day_id = l.day_id)
    JOIN match_adult a ON a.line_id = x.id AND a.ended_at IS NULL
   WHERE l.id = p_line AND match_adult_may(a.person_id, l.school_id, l.match_id) ORDER BY a.named_at DESC LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A pupil under eighteen on that day is never first-aider alone. */
CREATE OR REPLACE FUNCTION first_aider_alone(p_line uuid) RETURNS boolean AS $$
  SELECT l.person_id IS NOT NULL AND person_is_pupil(l.person_id) AND NOT EXISTS (SELECT 1 FROM pupil_account_boys(l.person_id) b(id) WHERE adult_by(b.id, sa_today())) AND first_aider_adult(l.id) IS NULL
    FROM match_first_aider l WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** May a pupil be first-aider at this match: his own sign-in open (the school's yes and a parent's), at a school in it, and neither umpiring nor scoring then. Playing or not. */
CREATE OR REPLACE FUNCTION pupil_first_aider_may(p_match uuid, p_person uuid) RETURNS boolean AS $$
  SELECT pupil_signin_open(p_person) AND NOT match_person_out(p_person, p_match)
     AND EXISTS (SELECT 1 FROM pupil_account_boys(p_person) b(id) JOIN player p ON p.id = b.id JOIN match m ON m.id = p_match AND p.school_id IN (m.school_id, m.away_school_id)
                  WHERE NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is he on this match's sheet, either side's? */
CREATE OR REPLACE FUNCTION pupil_plays(p_match uuid, p_person uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_account_boys(p_person) i(id) JOIN match_squad q ON q.match_id = p_match AND q.player_id IN (SELECT player_ids(i.id)) AND NOT q.withdrawn)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Of eighteen or more, and playing with no answer to who has the phone: asked about, never kept off for it. */
CREATE OR REPLACE FUNCTION first_aider_unanswered(p_line uuid) RETURNS boolean AS $$
  SELECT l.person_id IS NOT NULL AND person_is_pupil(l.person_id) AND pupil_plays(l.match_id, l.person_id) AND NOT first_aider_alone(l.id) AND first_aider_adult(l.id) IS NULL
     AND NOT EXISTS (SELECT 1 FROM match_first_aider x JOIN match_adult a ON a.line_id = x.id AND a.ended_at IS NULL AND a.person_id IS NULL WHERE x.id = l.id OR x.day_id = l.day_id)
    FROM match_first_aider l WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Was he the one off hurt at that moment, that day? A boy who is hurt sees to nobody. */
CREATE OR REPLACE FUNCTION first_aider_hurt(p_person uuid, p_at timestamptz) RETURNS boolean AS $$
  SELECT person_is_pupil(p_person) AND EXISTS (SELECT 1 FROM pupil_account_boys(p_person) i(id) JOIN hurt_off h ON h.player_id IN (SELECT player_ids(i.id))
     WHERE sa_date(h.off_at) = sa_date(p_at) AND h.off_at <= p_at AND (h.back_at IS NULL OR h.back_at > p_at) AND (h.ended_at IS NULL OR h.ended_at > p_at) AND h.ended_how IS DISTINCT FROM 'mistake')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The adults off the field for this side at this match: who looks after it, and who is beside its school's first-aider. */
CREATE OR REPLACE FUNCTION match_adults_at(p_school uuid, p_team text, p_match uuid) RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT x.person_id), '{}') FROM (
    SELECT a.person_id FROM match_adult a WHERE a.match_id = p_match AND a.school_id = p_school AND a.team_code = p_team AND a.line_id IS NULL AND a.ended_at IS NULL AND match_adult_may(a.person_id, p_school, p_match)
    UNION ALL SELECT first_aider_adult(l.id) FROM match_first_aider l WHERE l.match_id = p_match AND l.school_id = p_school AND l.taken_off_at IS NULL) x WHERE x.person_id IS NOT NULL
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is the caller one of them, now? From two hours before to twelve hours after, so that what a phone kept still lands. */
CREATE OR REPLACE FUNCTION match_adult_here(p_school uuid, p_team text, p_match uuid) RETURNS boolean AS $$
BEGIN
  -- Nearly everybody who asks is not one: the index answers.
  IF p_match IS NULL OR p_team IS NULL OR app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM match_adult a WHERE a.person_id = app_user_id() AND a.ended_at IS NULL) THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM match m CROSS JOIN LATERAL first_aid_hours(m.id, now()) h WHERE m.id = p_match AND m.status NOT IN ('postponed') AND now() >= h.opens AND now() < h.closes + interval '12 hours')
     AND app_user_id() = ANY (match_adults_at(p_school, p_team, p_match));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What happened to a boy, to the adults off the field, who may not coach him: what and when, never who. His name is on their own screen. */
CREATE OR REPLACE FUNCTION match_adult_tell(p_step uuid) RETURNS void AS $$
DECLARE s hurt_off_step%ROWTYPE; h hurt_off%ROWTYPE; v_title text; v_words text;
BEGIN
  SELECT * INTO s FROM hurt_off_step x WHERE x.id = p_step;
  SELECT * INTO h FROM hurt_off x WHERE x.id = s.hurt_id;
  v_title := CASE s.kind WHEN 'off' THEN 'Hurt, off the field' WHEN 'head' THEN 'A knock to the head' WHEN 'ambulance' THEN 'An ambulance was called' WHEN 'hospital' THEN 'Gone to hospital' WHEN 'back_on' THEN 'Back on after a knock to the head' END;
  IF v_title IS NULL THEN RETURN; END IF;
  v_words := CASE s.kind WHEN 'off' THEN ' came off hurt at ' WHEN 'head' THEN ' had a knock to the head at ' WHEN 'ambulance' THEN ' had an ambulance called for him at ' WHEN 'hospital' THEN ' left the ground for hospital at '
                         ELSE ' went back on after a knock to the head, at ' END;
  PERFORM first_aid_send(array_remove(match_adults_at(h.school_id, h.team_code, h.match_id), s.said_by), h.school_id, s.id, NULL, v_title,
    first_aid_late(s.at) || 'A boy of the ' || h.team_code || v_words || first_aid_when(s.at) || '. '
      -- The one hurt is the pupil with the bag: everything is the adult's until he is back.
      || CASE WHEN s.kind = 'off' AND EXISTS (SELECT 1 FROM match_first_aider l WHERE l.match_id = h.match_id AND l.taken_off_at IS NULL AND h.player_id IN (SELECT pupil_account_boys(l.person_id))) THEN 'He is the first-aider: go to him, and you have the bag now. '
              WHEN s.kind = 'off' AND s.line_id IS NOT NULL AND first_aid_late(s.at) = '' THEN 'The first-aider, ' || (SELECT l.full_name FROM match_first_aider l WHERE l.id = s.line_id) || ', is with him. Go to them now. ' ELSE '' END || 'It is first when you open SCRBRD.');
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Said by a coach, or by one of those adults (hurt_off_say()): the others hear of it as they do of a first-aider's. */
CREATE OR REPLACE FUNCTION match_adult_tell_off(p_hurt uuid) RETURNS void AS $$
  SELECT match_adult_tell(s.id) FROM (SELECT x.id FROM hurt_off_step x WHERE x.hurt_id = p_hurt AND x.kind = 'off' AND x.undone_at IS NULL ORDER BY x.at DESC, x.received_at DESC LIMIT 1) s
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What a pupil first-aider is reminded of, the adult beside him is reminded of with him: he may be in the middle. Kept with his, so that both go when it changes. */
CREATE OR REPLACE FUNCTION match_adult_reminded(p_reminder uuid) RETURNS void AS $$
DECLARE r first_aid_reminder%ROWTYPE; l match_first_aider%ROWTYPE; w record; v_to uuid; v_id uuid; v_when text;
BEGIN
  SELECT * INTO r FROM first_aid_reminder x WHERE x.id = p_reminder;
  SELECT * INTO l FROM match_first_aider x WHERE x.id = r.line_id;
  v_to := first_aider_adult(l.id);
  IF v_to IS NULL OR (r.way = 'email' AND r.notice_ids <> '{}') THEN RETURN; END IF;
  SELECT * INTO w FROM first_aid_reminder_words(l.id);
  v_when := CASE r.slot WHEN 'day' THEN 'today' ELSE 'tomorrow' END;
  UPDATE notification n SET expires_at = now() FROM first_aid_reminder t WHERE t.line_id = l.id AND t.id <> r.id AND n.id = ANY (t.notice_ids) AND n.recipient_id = v_to AND n.expires_at > now();
  INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
  VALUES (l.school_id, 'school', 'system', 'medium', 'You are with the first-aider ' || v_when, w.sides || ', ' || w.day || ' at ' || w.clock || coalesce(', at ' || w.ground, '') || '. ' || l.full_name || ' is a pupil, and is the first-aider. You are the adult off the field, and have the phone. '
            || coalesce('Your screen opens at ' || w.opens, 'Your screen is open now') || ': it is first when you open SCRBRD. If you can''t do it, say so there.', 'news.read', false, 'match', l.match_id, v_to, r.starts_at + interval '12 hours') RETURNING id INTO v_id;
  UPDATE first_aid_reminder x SET notice_ids = x.notice_ids || v_id WHERE x.id = r.id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A batter retired hurt (db/235), to the same adults: his coach may be the umpire. Once for each time. */
CREATE OR REPLACE FUNCTION match_adult_prompted(p_match uuid, p_boy uuid, p_off timestamptz) RETURNS void AS $$
DECLARE r record; v_words text;
BEGIN
  SELECT e.school, e.team INTO r FROM match m JOIN match_squad q ON q.match_id = m.id AND q.player_id = p_boy AND NOT q.withdrawn
   CROSS JOIN LATERAL (SELECT CASE WHEN q.side = 'home' THEN m.school_id ELSE m.away_school_id END AS school, CASE WHEN q.side = 'home' THEN m.team_code ELSE m.away_team_code END AS team) e WHERE m.id = p_match;
  v_words := 'A batter of the ' || r.team || ' retired hurt at ' || first_aid_when(p_off) || '. Nothing has been recorded, and his parents haven''t been told. If he is hurt, say so: it is first when you open SCRBRD.';
  PERFORM first_aid_send(ARRAY(SELECT a FROM unnest(match_adults_at(r.school, r.team, p_match)) a WHERE coalesce(feature_enabled('injuries', r.school, a), false)
                                  AND NOT EXISTS (SELECT 1 FROM notification n WHERE n.recipient_id = a AND n.subject_id = p_match AND n.body = v_words)), r.school, p_match, NULL, 'A batter came off hurt', v_words);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── The pupil with the bag ────────────────────────────────────────
/** His own account, where he has one. */
CREATE OR REPLACE FUNCTION pupil_own_account(p_player uuid) RETURNS uuid AS $$
  SELECT x.id FROM (SELECT u.id, 1 AS n FROM app_user u WHERE u.player_id = p_player AND u.active
                    UNION ALL SELECT u.id, 2 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.active JOIN app_user u ON u.id = a.person_id AND u.active WHERE g.player_id = p_player AND g.relationship = 'self') x
   ORDER BY x.n, x.id LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is his parents' no to this standing? */
CREATE OR REPLACE FUNCTION first_aid_family_no(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM match_first_aider x JOIN match m ON m.id = x.match_id WHERE x.taken_off_how = 'family' AND x.put_right_at IS NULL
                    AND x.person_id = pupil_own_account(p_player)
                    AND school_season_of(now()) IN (school_season_of(m.starts_at), school_season_of(x.taken_off_at)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Name the adult beside a line (NULL: somebody not on SCRBRD), in the place of whoever was. For its whole day. Told, both of them. */
CREATE OR REPLACE FUNCTION first_aider_adult_put(p_line uuid, p_adult uuid) RETURNS void AS $$
DECLARE l match_first_aider%ROWTYPE; v_id uuid; v_old uuid[];
BEGIN
  SELECT * INTO l FROM match_first_aider x WHERE x.id = p_line;
  WITH gone AS (UPDATE match_adult a SET ended_at = now(), ended_by = app_user_id() FROM match_first_aider x
                 WHERE a.line_id = x.id AND a.ended_at IS NULL AND (x.id = l.id OR x.day_id = l.day_id) RETURNING a.person_id)
  SELECT array_agg(g.person_id) INTO v_old FROM gone g WHERE g.person_id IS DISTINCT FROM p_adult;
  INSERT INTO match_adult (match_id, school_id, line_id, person_id, for_day, named_by) VALUES (l.match_id, l.school_id, l.id, p_adult, l.for_day, app_user_id()) RETURNING id INTO v_id;
  PERFORM first_aid_send(array_remove(ARRAY[p_adult], app_user_id()), l.school_id, v_id, NULL, 'You are beside the first-aider',
    l.full_name || ' is a pupil, and is first-aider for ' || first_aid_line_words(l.id) || '. You are the adult beside ' || l.full_name || ', off the field, and go to any boy who is hurt. The phone is with you: what the first-aider is told, you are told. If you can''t, say so: it is first when you open SCRBRD.', 'medium');
  PERFORM first_aid_send(array_remove(v_old, app_user_id()), l.school_id, v_id, NULL, 'Somebody else is beside the first-aider', 'You are not down beside ' || l.full_name || ' for ' || first_aid_line_words(l.id) || ' any more.', 'medium');
  PERFORM first_aid_log('adult', ARRAY[v_id, l.id], ARRAY['beside'], l.school_id);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Every match of a line's, or of the school's on the day of p_match: where the adult must be free. */
CREATE OR REPLACE FUNCTION first_aid_day_matches(p_match uuid, p_school uuid, p_day boolean) RETURNS SETOF uuid AS $$
  SELECT m.id FROM match m0 JOIN match m ON m.id = m0.id OR (p_day AND p_school IN (m.school_id, m.away_school_id) AND m.status NOT IN ('complete', 'abandoned', 'postponed')
     AND m.starts_at >= sa_date(m0.starts_at)::timestamp AT TIME ZONE 'Africa/Johannesburg' AND m.starts_at < (sa_date(m0.starts_at) + 1)::timestamp AT TIME ZONE 'Africa/Johannesburg')
   WHERE m0.id = p_match
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * A pupil, put on by whoever puts an adult on: for this match, or for the school's day. Under eighteen he goes on only
 * with an adult named beside him, off the field, who is neither umpiring nor scoring at any of those matches. Of eighteen
 * and playing, one is asked for too, and p_not_here answers it: somebody not on SCRBRD. The parents of a boy under eighteen
 * are told, and may say no. Every other rule is first_aider_put_on()'s. → its words
 */
CREATE OR REPLACE FUNCTION first_aider_put_on_pupil(p_match uuid, p_school uuid, p_player uuid, p_adult uuid, p_not_here boolean, p_day boolean, p_reference text, p_issued date, p_expires date, p_seen boolean)
RETURNS TABLE (code text, line_id uuid) AS $$
DECLARE m match%ROWTYPE; p player%ROWTYPE; hrs record; r record; v_account uuid; v_email text; v_minor boolean; v_code text; v_adult text; v_words text; v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF m.id IS NULL OR p_school IS NULL OR p_school NOT IN (m.school_id, coalesce(m.away_school_id, m.school_id)) OR NOT first_aider_keeper(p_school) THEN
    RETURN QUERY SELECT 'not_permitted', NULL::uuid; RETURN;
  END IF;
  SELECT * INTO p FROM player x WHERE x.id = p_player AND x.school_id = p_school;
  v_account := pupil_own_account(p.id);
  SELECT lower(btrim(u.email)) INTO v_email FROM app_user u WHERE u.id = v_account;
  SELECT * INTO hrs FROM first_aid_hours(p_match, now());
  v_minor := NOT adult_by(p.id, sa_today());
  v_code := CASE
    WHEN p.id IS NULL THEN 'cannot'
    WHEN v_account IS NULL OR NOT pupil_signin_open(v_account) THEN 'pupil_signin'
    WHEN first_aid_family_no(p.id) THEN 'family_no'
    WHEN NOT pupil_first_aider_may(p_match, v_account) THEN 'pupil_busy'
    WHEN p_adult IS NULL AND (v_minor OR (p_not_here IS NOT TRUE AND EXISTS (SELECT 1 FROM first_aid_day_matches(p_match, p_school, coalesce(p_day, false)) d(id) WHERE pupil_plays(d.id, v_account)))) THEN 'adult_needed'
    WHEN p_adult IS NOT NULL AND EXISTS (SELECT 1 FROM first_aid_day_matches(p_match, p_school, coalesce(p_day, false)) d(id) WHERE NOT match_adult_may(p_adult, p_school, d.id)) THEN 'adult_cannot'
    WHEN first_aid_sentence(p_school, m.starts_at, now()) IS NULL OR first_aid_certified(v_account, p_school, hrs.first_day, hrs.last_day) THEN NULL     -- first_aider_put_on() asks the officer
    WHEN v_ref IS NULL OR p_issued IS NULL OR p_expires IS NULL OR p_seen IS NOT TRUE THEN 'certificate_needed'
    WHEN length(v_ref) NOT BETWEEN 3 AND 60 OR p_issued > sa_today() OR p_expires <= p_issued OR p_expires > p_issued + 1827 THEN 'certificate_dates'
    WHEN p_expires < hrs.last_day OR p_issued > hrs.first_day THEN 'certificate_short'
    ELSE 'keep' END;
  IF v_code = 'keep' THEN
    INSERT INTO pupil_first_aid_certificate (player_id, school_id, reference, issued_on, expires_on, seen_by) VALUES (p.id, p_school, v_ref, p_issued, p_expires, app_user_id());
  ELSIF v_code IS NOT NULL THEN RETURN QUERY SELECT v_code, NULL::uuid; RETURN; END IF;

  SELECT u.name INTO v_adult FROM app_user u WHERE u.id = p_adult;
  -- first_aider_put_on() takes a pupil from here alone; the officer reads who is beside him.
  PERFORM set_config('app.first_aid_with', ', a pupil' || coalesce(', with ' || v_adult || ' beside him', '') || ',', true);
  IF p_day THEN SELECT * INTO r FROM first_aider_put_on_day(p_match, p_school, left(btrim(p.full_name), 80), v_email, true, NULL, NULL, NULL, false);
  ELSE SELECT * INTO r FROM first_aider_put_on(p_match, p_school, left(btrim(p.full_name), 80), v_email, true, NULL, NULL, NULL, false); END IF;
  PERFORM set_config('app.first_aid_with', '', true);
  IF r.line_id IS NULL THEN RETURN QUERY SELECT r.code, NULL::uuid; RETURN; END IF;
  IF p_adult IS NOT NULL OR p_not_here THEN PERFORM first_aider_adult_put(r.line_id, p_adult); END IF;
  IF v_minor THEN
    v_words := p.full_name || ' is down as first-aider for ' || first_aid_line_words(r.line_id) || '. ' || v_adult || ' is the adult beside ' || p.full_name || ', and goes to any boy who is hurt. If you would rather ' || p.full_name || ' didn''t, say no: it is first on your Home.';
    INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, subject_person_id, recipient_id)
    SELECT p_school, 'school', 'system', 'medium', p.full_name || ' is a first-aider', v_words, 'fixture.read', false, 'system', r.line_id, p.id, g FROM unnest(hurt_off_parents(p.id)) g;
  END IF;
  RETURN QUERY SELECT 'done', r.line_id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Another adult beside a pupil who is down: the one before can't. p_adult NULL: somebody not on SCRBRD, for a boy of eighteen alone. → done | not_permitted | adult_cannot */
CREATE OR REPLACE FUNCTION first_aider_adult_set(p_line uuid, p_adult uuid) RETURNS text AS $$
DECLARE l match_first_aider%ROWTYPE;
BEGIN
  SELECT * INTO l FROM match_first_aider x WHERE x.id = p_line AND x.taken_off_at IS NULL;
  IF l.id IS NULL OR NOT first_aider_keeper(l.school_id) THEN RETURN 'not_permitted'; END IF;
  IF (CASE WHEN p_adult IS NULL THEN l.person_id IS NULL OR NOT person_is_pupil(l.person_id) OR NOT EXISTS (SELECT 1 FROM pupil_account_boys(l.person_id) b(id) WHERE adult_by(b.id, sa_today()))
          ELSE EXISTS (SELECT 1 FROM first_aid_day_matches(l.match_id, l.school_id, l.day_id IS NOT NULL) d(id) WHERE NOT match_adult_may(p_adult, l.school_id, d.id)) END) THEN RETURN 'adult_cannot'; END IF;
  PERFORM first_aider_adult_put(l.id, p_adult);
  PERFORM first_aid_watch_for(l.match_id, l.school_id);      -- under way with nobody beside him: the side was told, and is put right
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The school's pupils who could be put on: each with his own sign-in open, and a certificate on record or not. To whoever puts one on. */
CREATE OR REPLACE FUNCTION first_aider_pupils(p_match uuid, p_school uuid) RETURNS TABLE (id uuid, name text, team text, minor boolean, certified boolean, family_no boolean, busy boolean, playing boolean) AS $$
  SELECT p.id, player_name_apart(p.id), p.team_code, NOT adult_by(p.id, sa_today()), first_aid_certified(a.id, p_school, h.first_day, h.last_day), first_aid_family_no(p.id), NOT pupil_first_aider_may(p_match, a.id), pupil_plays(p_match, a.id)
    FROM (SELECT p_match IS NOT NULL AND first_aider_keeper(p_school) AS yes) k JOIN player p ON k.yes AND p.school_id = p_school
    JOIN match m ON m.id = p_match AND p_school IN (m.school_id, m.away_school_id) CROSS JOIN LATERAL first_aid_hours(m.id, now()) h
    CROSS JOIN LATERAL (SELECT pupil_own_account(p.id) AS id) a
   WHERE a.id IS NOT NULL AND pupil_signin_open(a.id)
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
   ORDER BY 2, 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What a parent reads of it: a child of theirs who is down, who is beside him, and their own no where one stands. */
CREATE OR REPLACE FUNCTION family_first_aid() RETURNS TABLE (player_id uuid, name text, what text, starts_at timestamptz, adult text, said_no boolean, mine boolean) AS $$
  WITH kids AS (SELECT DISTINCT g.player_id AS id FROM role_assignment a JOIN assignment_subject g ON g.assignment_id = a.id
                 WHERE a.person_id = app_user_id() AND a.role = 'guardian' AND a.active AND NOT app_pad_scoped() AND app_support_access_id() IS NULL
                   AND app_user_id() = ANY (hurt_off_parents(g.player_id)) AND NOT adult_by(g.player_id, sa_today())),
  down AS (SELECT k.id, l.id AS line_id, m.starts_at FROM kids k JOIN match_first_aider l ON l.person_id = pupil_own_account(k.id) AND l.taken_off_at IS NULL JOIN match m ON m.id = l.match_id CROSS JOIN LATERAL first_aid_line_hours(l.id, now()) h
            WHERE h.closes > now() AND m.status NOT IN ('abandoned', 'postponed') AND l.for_day = sa_date(m.starts_at) AND first_aid_leads(l.id))
  SELECT d.id, player_name_apart(d.id), first_aid_line_words(d.line_id), d.starts_at, (SELECT u.name FROM app_user u WHERE u.id = first_aider_adult(d.line_id)), false, true FROM down d
  UNION ALL
  SELECT k.id, player_name_apart(k.id), NULL, NULL, NULL, true, EXISTS (SELECT 1 FROM match_first_aider x WHERE x.person_id = pupil_own_account(k.id) AND x.taken_off_how = 'family' AND x.put_right_at IS NULL AND x.taken_off_by = app_user_id())
    FROM kids k WHERE first_aid_family_no(k.id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * A parent's no: he is off every match to come, and nobody puts him on again this season until whoever said it says yes.
 * The school is told that the family said no, and not which parent. → done | already | not_yours | not_permitted
 */
CREATE OR REPLACE FUNCTION first_aid_family_say(p_player uuid, p_yes boolean) RETURNS text AS $$
DECLARE v_account uuid := pupil_own_account(p_player); v_name text; v_school uuid; v_line uuid; r record; n integer := 0;
BEGIN
  IF app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR p_player IS NULL OR p_yes IS NULL OR adult_by(p_player, sa_today()) OR NOT app_user_id() = ANY (hurt_off_parents(p_player)) THEN RETURN 'not_permitted'; END IF;
  v_name := player_name_apart(p_player);
  IF p_yes THEN
    IF NOT first_aid_family_no(p_player) THEN RETURN 'already'; END IF;
    -- One parent's no is not the other's to take back, while that parent is still one of his.
    IF EXISTS (SELECT 1 FROM match_first_aider x WHERE x.person_id = v_account AND x.taken_off_how = 'family' AND x.put_right_at IS NULL AND x.taken_off_by <> app_user_id() AND x.taken_off_by = ANY (hurt_off_parents(p_player))) THEN RETURN 'not_yours'; END IF;
    WITH ok AS (UPDATE match_first_aider x SET put_right_at = now(), put_right_by = app_user_id() WHERE x.person_id = v_account AND x.taken_off_how = 'family' AND x.put_right_at IS NULL RETURNING x.id, x.school_id)
    SELECT o.id, o.school_id INTO v_line, v_school FROM ok o ORDER BY o.id LIMIT 1;
    PERFORM first_aid_send(first_aid_staff(v_school, NULL, NULL, ARRAY['directorofsport', 'sportsadmin']), v_school, v_line, NULL, 'A first-aider can be put on again', v_name || '''s family says ' || v_name || ' may be first-aider again, and is down for no match until you do that.', 'medium');
    PERFORM first_aid_log('family', ARRAY[p_player], ARRAY['yes'], v_school);
    RETURN 'done';
  END IF;
  FOR r IN SELECT x.id, x.school_id, x.match_id FROM match_first_aider x JOIN match m ON m.id = x.match_id
            WHERE x.person_id = v_account AND x.taken_off_at IS NULL AND x.for_day >= sa_today() AND first_aid_leads(x.id) ORDER BY x.for_day, x.id LOOP
    UPDATE match_first_aider x SET taken_off_at = now(), taken_off_by = app_user_id(), taken_off_how = 'family' FROM match_first_aider l WHERE l.id = r.id AND (x.id = l.id OR (x.day_id = l.day_id AND x.taken_off_at IS NULL));
    PERFORM first_aider_gone(r.id, v_name || '''s family would rather ' || v_name || ' wasn''t first-aider.');
    PERFORM first_aid_log('family', ARRAY[p_player, r.id, r.match_id], ARRAY['no'], r.school_id);
    n := n + 1;
  END LOOP;
  RETURN CASE WHEN n > 0 OR first_aid_family_no(p_player) THEN CASE WHEN n > 0 THEN 'done' ELSE 'already' END ELSE 'not_permitted' END;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── Who looks after the side ──────────────────────────────────────
/** The adults who run a side at a match: its own; or the school's, where it has none of its own. */
CREATE OR REPLACE FUNCTION side_people(p_school uuid, p_team text, p_match uuid) RETURNS uuid[] AS $$
  SELECT coalesce(nullif(ARRAY(SELECT x.id FROM unnest(first_aid_staff(p_school, p_team, p_match, ARRAY['coach', 'assistantcoach', 'teammanager'])) x(id)
                                WHERE EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = x.id AND a.school_id = p_school AND a.team_code = p_team AND a.active AND a.role IN ('coach', 'assistantcoach', 'teammanager'))), '{}'),
                  first_aid_staff(p_school, p_team, p_match, ARRAY['coach']))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who of them is down to umpire or score then, where every one of them is: the side has nobody off the field. */
CREATE OR REPLACE FUNCTION side_left(p_school uuid, p_team text, p_match uuid) RETURNS uuid[] AS $$
  SELECT CASE WHEN p_team IS NULL OR EXISTS (SELECT 1 FROM unnest(s.who) x WHERE NOT match_person_out(x, p_match)) THEN '{}' ELSE s.who END FROM (SELECT side_people(p_school, p_team, p_match) AS who OFFSET 0) s
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is it answered: somebody named who still may, or somebody not on SCRBRD? */
CREATE OR REPLACE FUNCTION side_adult_stands(p_school uuid, p_team text, p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM match_adult a WHERE a.match_id = p_match AND a.school_id = p_school AND a.team_code = p_team AND a.line_id IS NULL AND a.ended_at IS NULL AND (a.person_id IS NULL OR match_adult_may(a.person_id, p_school, p_match)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** "umpire", "score", "umpire and score": what he is down for then. */
CREATE OR REPLACE FUNCTION match_person_duty(p_person uuid, p_match uuid) RETURNS text AS $$
  SELECT coalesce(string_agg(DISTINCT CASE o.duty WHEN 'scorer' THEN 'score' ELSE 'umpire' END, ' and ' ORDER BY CASE o.duty WHEN 'scorer' THEN 'score' ELSE 'umpire' END DESC), 'umpire or score another match')
    FROM match_official o LEFT JOIN school_official k ON k.id = o.school_official_id WHERE o.match_id = p_match AND NOT o.withdrawn AND p_person IN (o.person_id, k.person_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The sides with nobody off the field, today and in the next three days, and the pupils down as first-aider with no
 * adult beside them. Starts from who is down to umpire or score, not from every match. p_me: only those he might answer for,
 * so that nobody's Today pays for a school's whole Saturday.
 */
CREATE OR REPLACE FUNCTION side_adults_owed(p_at timestamptz, p_me uuid) RETURNS TABLE (kind text, match_id uuid, school_id uuid, team text, line_id uuid, who uuid[], on_day date) AS $$
  WITH fx AS MATERIALIZED (SELECT m.id, m.school_id, m.team_code, m.away_school_id, m.away_team_code, m.starts_at, sa_date(m.starts_at) AS on_day FROM match m
     WHERE m.status = 'scheduled' AND m.promoted_from IS NULL AND m.starts_at > p_at AND m.starts_at < (sa_date(p_at) + 4)::timestamp AT TIME ZONE 'Africa/Johannesburg'
       AND (p_me IS NULL OR EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_me AND a.active AND a.school_id IN (m.school_id, m.away_school_id) AND a.role IN ('coach', 'assistantcoach', 'teammanager', 'sportsadmin', 'directorofsport', 'principal')))),
  busy AS MATERIALIZED (SELECT DISTINCT coalesce(o.person_id, k.person_id) AS id FROM match m JOIN match_official o ON o.match_id = m.id AND NOT o.withdrawn LEFT JOIN school_official k ON k.id = o.school_official_id
     WHERE m.starts_at > p_at - interval '5 days' AND m.starts_at < (sa_date(p_at) + 4)::timestamp AT TIME ZONE 'Africa/Johannesburg' AND m.status IN ('scheduled', 'live')),
  -- Each step kept: folded into one, the planner asks who runs a side again for every row.
  sides AS MATERIALIZED (SELECT DISTINCT fx.id, e.school, e.team, fx.on_day FROM fx CROSS JOIN LATERAL (VALUES (fx.school_id, fx.team_code), (fx.away_school_id, fx.away_team_code)) e(school, team)
     JOIN role_assignment a ON a.school_id = e.school AND (a.team_code = e.team OR a.team_code IS NULL) AND a.active AND a.role IN ('coach', 'assistantcoach', 'teammanager') JOIN busy b ON b.id = a.person_id
     WHERE e.school IS NOT NULL AND e.team IS NOT NULL
       AND (p_me IS NULL OR EXISTS (SELECT 1 FROM role_assignment i WHERE i.person_id = p_me AND i.active AND i.school_id = e.school
              AND (i.role IN ('sportsadmin', 'directorofsport', 'principal') OR (i.role IN ('coach', 'assistantcoach', 'teammanager') AND (i.team_code = e.team OR i.team_code IS NULL)))))),
  alone AS MATERIALIZED (SELECT s.*, side_left(s.school, s.team, s.id) AS who FROM sides s)
  SELECT 'side', s.id, s.school, s.team, NULL::uuid, s.who, s.on_day FROM alone s JOIN school c ON c.id = s.school AND c.archived_at IS NULL
   WHERE cardinality(s.who) > 0 AND coalesce(feature_enabled('injuries', s.school, NULL::uuid), false) AND NOT side_adult_stands(s.school, s.team, s.id)
  UNION ALL
  -- Once for his day: at the first match he has nobody beside him.
  SELECT * FROM (SELECT DISTINCT ON (coalesce(l.day_id, l.id)) 'beside', fx.id, l.school_id, NULL::text, l.id, '{}'::uuid[], fx.on_day
                   FROM fx JOIN match_first_aider l ON l.match_id = fx.id AND l.taken_off_at IS NULL AND l.for_day = fx.on_day AND l.person_id IS NOT NULL
                  WHERE first_aider_alone(l.id) OR first_aider_unanswered(l.id) ORDER BY coalesce(l.day_id, l.id), fx.starts_at, l.id) b
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Asked of him, and of whoever fills the duties there, the day before and again that morning (ask_stage()). Why carries who, and what they are down for. */
CREATE OR REPLACE FUNCTION ask_side_adult(p_at timestamptz) RETURNS SETOF ask_row AS $$
  WITH o AS MATERIALIZED (SELECT x.*, coalesce(x.line_id, x.match_id) AS item, to_char(x.on_day, 'FMDay FMDD FMMonth') AS day FROM side_adults_owed(p_at, NULL) x),
  keepers AS MATERIALIZED (SELECT s.school_id, f.person_id FROM (SELECT DISTINCT o.school_id FROM o) s CROSS JOIN LATERAL ask_first(s.school_id, ARRAY['sportsadmin', 'directorofsport'], NULL) f WHERE f.role <> 'superadmin')
  SELECT 'side_adult', o.item, w.id, o.school_id, NULL::uuid, o.on_day::timestamp AT TIME ZONE 'Africa/Johannesburg', o.on_day,
         'You are down to ' || match_person_duty(w.id, o.match_id) || ' while the ' || o.team || ' play on ' || o.day || '.', NULL::integer
    FROM o CROSS JOIN LATERAL unnest(o.who) w(id)
  UNION ALL
  SELECT 'side_adult', o.item, k.person_id, o.school_id, NULL, o.on_day::timestamp AT TIME ZONE 'Africa/Johannesburg', o.on_day,
         CASE o.kind WHEN 'side' THEN (SELECT string_agg(u.name, ' and ' ORDER BY u.name) || CASE WHEN count(*) > 1 THEN ' are' ELSE ' is' END FROM app_user u WHERE u.id = ANY (o.who)) || ' down to '
                                       || CASE WHEN cardinality(o.who) = 1 THEN match_person_duty(o.who[1], o.match_id) ELSE 'umpire or score' END || ' while the ' || o.team || ' play on ' || o.day || '.'
                     ELSE (SELECT l.full_name FROM match_first_aider l WHERE l.id = o.line_id) || ', a pupil, is first-aider on ' || o.day || ' with no adult beside him.' || CASE WHEN first_aider_unanswered(o.line_id) THEN ' He plays, and has no phone in the middle.' ELSE '' END END, NULL
    FROM o JOIN keepers k ON k.school_id = o.school_id AND NOT k.person_id = ANY (o.who)
$$ LANGUAGE sql STABLE SECURITY DEFINER ROWS 50 SET search_path = pg_catalog, public, pg_temp;

/** Several whys in one notice: four, and how many more. */
CREATE OR REPLACE FUNCTION ask_whys(p_whys text[]) RETURNS text AS $$
  SELECT array_to_string(p_whys[1:4], ' ') || CASE WHEN cardinality(p_whys) > 4 THEN ' And ' || cardinality(p_whys) - 4 || ' more.' ELSE '' END
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION ask_whys(text[]) FROM PUBLIC;

/** May the caller answer for this side at this match: one who runs it, or whoever fills the school's duties. */
CREATE OR REPLACE FUNCTION side_adult_keeper(p_school uuid, p_team text, p_match uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND NOT app_is_platform_wide()
     AND (first_aider_keeper(p_school) OR (p_team IS NOT NULL AND app_user_id() = ANY (side_people(p_school, p_team, p_match))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who could be named at this match (p_day: at every one of the school's that day), those who work with a side first. */
CREATE OR REPLACE FUNCTION match_adult_choices(p_match uuid, p_school uuid, p_day boolean) RETURNS TABLE (id uuid, name text, role text) AS $$
  SELECT u.id, u.name, w.role FROM match m
    JOIN LATERAL (SELECT a.person_id, (array_agg(role_words(a.role) || coalesce(', ' || a.team_code, '') ORDER BY array_position(ARRAY['teammanager', 'assistantcoach', 'coach', 'sportsadmin', 'directorofsport', 'medical', 'fitness', 'schooladmin', 'principal'], a.role), a.team_code))[1] AS role,
                         min(array_position(ARRAY['teammanager', 'assistantcoach', 'coach', 'sportsadmin', 'directorofsport', 'medical', 'fitness', 'schooladmin', 'principal'], a.role)) AS n
                    FROM role_assignment a WHERE a.school_id = p_school AND a.active AND a.fixture_id IS NULL
                     AND a.role IN ('teammanager', 'assistantcoach', 'coach', 'sportsadmin', 'directorofsport', 'medical', 'fitness', 'schooladmin', 'principal') GROUP BY a.person_id) w ON true
    JOIN app_user u ON u.id = w.person_id AND u.active
   WHERE m.id = p_match AND p_school IN (m.school_id, m.away_school_id)
     AND (side_adult_keeper(p_school, CASE WHEN m.school_id = p_school THEN m.team_code ELSE m.away_team_code END, m.id) OR (m.away_school_id = p_school AND side_adult_keeper(p_school, m.away_team_code, m.id)))
     AND NOT EXISTS (SELECT 1 FROM first_aid_day_matches(p_match, p_school, coalesce(p_day, false)) d(id) WHERE NOT match_adult_may(u.id, p_school, d.id))
   ORDER BY w.n, u.name, u.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** One tap: who looks after the side. p_person NULL: somebody not on SCRBRD. → done | not_permitted | adult_cannot | match_over */
CREATE OR REPLACE FUNCTION side_adult_say(p_match uuid, p_school uuid, p_team text, p_person uuid) RETURNS text AS $$
DECLARE m match%ROWTYPE; v_id uuid; v_old uuid; v_what text;
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF m.id IS NULL OR p_team IS NULL OR NOT coalesce((p_school = m.school_id AND p_team = m.team_code) OR (p_school = m.away_school_id AND p_team = m.away_team_code), false) OR NOT side_adult_keeper(p_school, p_team, p_match) THEN RETURN 'not_permitted'; END IF;
  IF m.status NOT IN ('scheduled', 'live') OR (SELECT h.closes <= now() FROM first_aid_hours(p_match, now()) h) THEN RETURN 'match_over'; END IF;
  IF p_person IS NOT NULL AND NOT match_adult_may(p_person, p_school, p_match) THEN RETURN 'adult_cannot'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('match_adult:' || p_match || p_school || p_team, 0));
  UPDATE match_adult a SET ended_at = now(), ended_by = app_user_id() WHERE a.match_id = p_match AND a.school_id = p_school AND a.team_code = p_team AND a.line_id IS NULL AND a.ended_at IS NULL RETURNING a.person_id INTO v_old;
  INSERT INTO match_adult (match_id, school_id, team_code, person_id, for_day, named_by) VALUES (p_match, p_school, p_team, p_person, sa_date(m.starts_at), app_user_id()) RETURNING id INTO v_id;
  v_what := first_aid_match_words(p_match, p_school) || ' at ' || to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') || coalesce(', at ' || (SELECT g.name FROM ground g WHERE g.id = m.ground_id), '');
  IF p_person IS DISTINCT FROM v_old THEN
    PERFORM first_aid_send(array_remove(ARRAY[p_person], app_user_id()), p_school, v_id, NULL, 'You look after the ' || p_team, v_what || '. The coach is umpiring or scoring, so you are the adult off the field with the ' || p_team || '. If a boy is hurt, you record it: it is first when you open SCRBRD. If you can''t do it, say so there.', 'medium');
    PERFORM first_aid_send(array_remove(ARRAY[v_old], app_user_id()), p_school, v_id, NULL, 'Somebody else looks after the ' || p_team, v_what || '. You are not down for it any more.', 'medium');
  END IF;
  PERFORM first_aid_log('adult', ARRAY[v_id, p_match], ARRAY['side'], p_school);
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Those who named him, or would name another, are told that he can't. */
CREATE OR REPLACE FUNCTION match_adult_gone(p_id uuid, p_why text) RETURNS void AS $$
DECLARE a match_adult%ROWTYPE; m match%ROWTYPE;
BEGIN
  SELECT * INTO a FROM match_adult x WHERE x.id = p_id;
  SELECT * INTO m FROM match x WHERE x.id = a.match_id;
  IF m.status NOT IN ('scheduled', 'live') OR (SELECT h.closes <= now() FROM first_aid_hours(m.id, now()) h) THEN RETURN; END IF;
  IF a.line_id IS NULL THEN
    PERFORM first_aid_send(array_remove(side_people(a.school_id, a.team_code, m.id) || first_aid_staff(a.school_id, NULL, NULL, ARRAY['sportsadmin', 'directorofsport']), app_user_id()), a.school_id, a.id, NULL, 'Who looks after the ' || a.team_code || '?',
      p_why || ' ' || first_aid_match_words(m.id, a.school_id) || ': nobody is down to look after the ' || a.team_code || ' now. Tap who does: it is on Today.');
  ELSE
    PERFORM first_aid_send(array_remove(first_aid_staff(a.school_id, NULL, NULL, ARRAY['sportsadmin', 'directorofsport']), app_user_id()), a.school_id, a.id, NULL, 'A pupil first-aider needs an adult',
      p_why || ' ' || (SELECT l.full_name || ' is a pupil, and can''t be first-aider for ' || first_aid_line_words(l.id) FROM match_first_aider l WHERE l.id = a.line_id) || ' until another adult is named beside him. Name one on Today.');
  END IF;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** "I can't do it", his own. → done | already | not_permitted */
CREATE OR REPLACE FUNCTION match_adult_leave(p_id uuid) RETURNS text AS $$
DECLARE a match_adult%ROWTYPE;
BEGIN
  SELECT * INTO a FROM match_adult x WHERE x.id = p_id FOR UPDATE;
  IF a.id IS NULL OR app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR a.person_id IS DISTINCT FROM app_user_id() THEN RETURN 'not_permitted'; END IF;
  IF a.ended_at IS NOT NULL THEN RETURN 'already'; END IF;
  UPDATE match_adult x SET ended_at = now(), ended_by = app_user_id() WHERE x.id = a.id;
  PERFORM match_adult_gone(a.id, (SELECT u.name FROM app_user u WHERE u.id = a.person_id) || ' can''t do it.');
  IF a.line_id IS NOT NULL THEN PERFORM first_aid_watch_for(NULL, a.school_id); END IF;
  PERFORM first_aid_log('adult', ARRAY[a.id, a.match_id], ARRAY['left'], a.school_id);
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The safeguarding officer stopped him (db/251): those who would name another are told, and not why. */
CREATE OR REPLACE FUNCTION match_adult_stopped(p_person uuid, p_school uuid) RETURNS void AS $$
  SELECT match_adult_gone(a.id, 'The adult off the field is no longer down.') FROM match_adult a WHERE a.person_id = p_person AND a.school_id = p_school AND a.ended_at IS NULL AND a.for_day >= sa_today() AND stopped_at_match(p_person, a.match_id)
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What the caller is the adult for: each match, its hours, and inside them the names on the sheet of his side, which is what he taps. */
CREATE OR REPLACE FUNCTION my_match_adult() RETURNS TABLE (id uuid, kind text, match_id uuid, team text, aider text, sides text, starts_at timestamptz, ground text, opens_at timestamptz, closes_at timestamptz, state text, playing boolean, boys jsonb, theirs text) AS $$
  WITH mine AS (
    SELECT a.id, 'side'::text AS kind, a.match_id, a.school_id, a.team_code AS team, NULL::text AS aider FROM match_adult a WHERE a.person_id = app_user_id() AND a.ended_at IS NULL AND a.line_id IS NULL AND a.for_day >= sa_today() - 1
    UNION ALL
    SELECT a.id, 'beside', l.match_id, l.school_id, NULL, l.full_name FROM match_adult a JOIN match_first_aider x ON x.id = a.line_id
      JOIN match_first_aider l ON l.school_id = x.school_id AND l.for_day = x.for_day AND (l.id = x.id OR l.day_id = x.day_id) AND l.taken_off_at IS NULL
     WHERE a.person_id = app_user_id() AND a.ended_at IS NULL AND a.for_day >= sa_today() - 1)
  SELECT x.id, x.kind, m.id, x.team, x.aider, coalesce(fixture_side_label(m.school_id, m.team_code), 'A side') || ' v ' || m.opponent, m.starts_at, g.name, h.opens, h.closes, s.state, m.status = 'live',
         CASE WHEN s.state = 'open' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('playerId', q.player_id, 'name', p.full_name) ORDER BY q.twelfth, q.batting_no NULLS LAST, p.full_name, q.player_id), '[]')
            FROM match_squad q JOIN player p ON p.id = q.player_id AND p.school_id = x.school_id WHERE q.match_id = m.id AND NOT q.withdrawn
             AND (x.team IS NULL OR x.team = CASE q.side WHEN 'home' THEN m.team_code ELSE m.away_team_code END) AND x.school_id = CASE q.side WHEN 'home' THEN m.school_id ELSE m.away_school_id END) END,
         -- As on a first-aider's own screen: the other school's boys are their coach's to record.
         CASE WHEN x.kind = 'beside' AND s.state = 'open' AND m.away_school_id IS DISTINCT FROM m.school_id THEN CASE WHEN m.school_id = x.school_id THEN m.opponent ELSE coalesce(fixture_side_label(m.school_id, m.team_code), 'the other side') END
           || coalesce(': ' || CASE WHEN m.school_id = x.school_id THEN first_aid_coach(m.away_school_id, m.away_team_code, m.id) ELSE first_aid_coach(m.school_id, m.team_code, m.id) END, '') END
    FROM mine x JOIN match m ON m.id = x.match_id AND m.status NOT IN ('abandoned', 'postponed') LEFT JOIN ground g ON g.id = m.ground_id CROSS JOIN LATERAL first_aid_hours(m.id, now()) h
   CROSS JOIN LATERAL (SELECT CASE WHEN NOT match_adult_may(app_user_id(), x.school_id, m.id) THEN 'off' WHEN h.opens > now() THEN 'before' ELSE 'open' END AS state) s
   WHERE NOT app_pad_scoped() AND app_support_access_id() IS NULL AND h.closes > now()
   ORDER BY m.starts_at, m.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What each line of my_first_aid() is part of, and whether its match is in play: the day's list starts at the one nearest now. */
CREATE OR REPLACE FUNCTION my_first_aid_day() RETURNS TABLE (id uuid, day_id uuid, playing boolean, pupil boolean, adult text) AS $$
  SELECT l.id, l.day_id, m.status = 'live', person_is_pupil(l.person_id), (SELECT u.name FROM app_user u WHERE u.id = first_aider_adult(l.id)) FROM match_first_aider l JOIN match m ON m.id = l.match_id JOIN my_first_aid() a ON a.id = l.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The first-aider at this match, by name, to whoever picks a side of that school's in it, and to whoever puts one on. No row where there is none. */
CREATE OR REPLACE FUNCTION first_aiders_here(p_match uuid) RETURNS TABLE (school_id uuid, name text, whole_day boolean, adult text) AS $$
  SELECT l.school_id, l.full_name, l.day_id IS NOT NULL, (SELECT u.name FROM app_user u WHERE u.id = first_aider_adult(l.id))
    FROM match m JOIN match_first_aider l ON l.match_id = m.id
   WHERE m.id = p_match AND app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND first_aider_stands(l.id)
     AND ((l.school_id = m.school_id AND hurt_off_says(m.school_id, m.team_code, m.id)) OR (l.school_id = m.away_school_id AND hurt_off_says(m.away_school_id, m.away_team_code, m.id)) OR first_aider_keeper(l.school_id))
   ORDER BY l.day_id IS NULL, l.put_on_at
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What the caller is asked to answer, and what has been answered, for the matches still to come. */
CREATE OR REPLACE FUNCTION side_adults_mine() RETURNS TABLE (kind text, match_id uuid, school_id uuid, team text, line_id uuid, sides text, starts_at timestamptz, ground text, why text, whole_day boolean, adult text, not_here boolean, grown boolean, aider text) AS $$
  WITH open AS (SELECT o.kind, o.match_id, o.school_id, o.team, o.line_id, o.who FROM side_adults_owed(now(), app_user_id()) o),
  told AS (SELECT a.match_id, a.school_id, a.team_code, a.person_id FROM match_adult a JOIN match m ON m.id = a.match_id
            WHERE a.line_id IS NULL AND a.ended_at IS NULL AND a.for_day BETWEEN sa_today() AND sa_today() + 3 AND m.status = 'scheduled' AND m.starts_at > now() AND side_adult_stands(a.school_id, a.team_code, a.match_id))
  SELECT x.kind, m.id, x.school_id, x.team, x.line_id, coalesce(fixture_side_label(m.school_id, m.team_code), 'A side') || ' v ' || m.opponent, m.starts_at, g.name,
         CASE WHEN x.kind = 'beside' THEN (SELECT l.full_name FROM match_first_aider l WHERE l.id = x.line_id) || ' is first-aider, and a pupil.'
              WHEN app_user_id() = ANY (x.who) THEN 'You are down to ' || match_person_duty(app_user_id(), m.id) || '.'
              WHEN cardinality(x.who) = 1 THEN (SELECT u.name FROM app_user u WHERE u.id = x.who[1]) || ' is down to ' || match_person_duty(x.who[1], m.id) || '.'
              WHEN cardinality(x.who) > 1 THEN (SELECT string_agg(u.name, ' and ' ORDER BY u.name) FROM app_user u WHERE u.id = ANY (x.who)) || ' are down to umpire or score.' END,
         coalesce((SELECT l.day_id IS NOT NULL FROM match_first_aider l WHERE l.id = x.line_id), false), (SELECT u.name FROM app_user u WHERE u.id = x.person_id), x.answered AND x.person_id IS NULL,
         x.line_id IS NOT NULL AND NOT first_aider_alone(x.line_id),
         CASE WHEN x.kind = 'side' THEN (SELECT string_agg(f.name || coalesce(', with ' || f.adult, ''), '; ') FROM first_aiders_here(m.id) f WHERE f.school_id = x.school_id) END
    FROM (SELECT o.*, NULL::uuid AS person_id, false AS answered FROM open o UNION ALL SELECT 'side', t.match_id, t.school_id, t.team_code, NULL, side_left(t.school_id, t.team_code, t.match_id), t.person_id, true FROM told t) x
    JOIN match m ON m.id = x.match_id LEFT JOIN ground g ON g.id = m.ground_id
   WHERE side_adult_keeper(x.school_id, x.team, x.match_id)
   ORDER BY x.answered, m.starts_at, m.id, x.team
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
    ('first_aiders_sheet(uuid)', '''moved'', l.for_day <> sa_date(m.starts_at),', '''moved'', l.for_day <> sa_date(m.starts_at), ''allDay'', l.day_id IS NOT NULL,'),
    -- 4 · the pupil, and the adult off the field.
    ('first_aider_barred(uuid,uuid)', 'OR person_is_pupil(p_person)',
     'OR (person_is_pupil(p_person) AND NOT pupil_first_aider_may(p_match, p_person))'),
    ('first_aid_certified(uuid,uuid,date,date)', 'AND c.verified_by <> c.person_id AND c.issued_on <= p_first AND c.expires_on >= p_last)',
     'AND c.verified_by <> c.person_id AND c.issued_on <= p_first AND c.expires_on >= p_last)
      OR EXISTS (SELECT 1 FROM pupil_account_boys(p_person) b(id) JOIN pupil_first_aid_certificate c ON c.player_id = b.id WHERE c.school_id = p_school AND c.issued_on <= p_first AND c.expires_on >= p_last)'),
    ('first_aider_out(uuid,uuid,text,timestamptz)', 'x.taken_off_how = ''safeguarding''',
     'x.taken_off_how IN (''safeguarding'', ''family'')'),
    ('first_aider_stands(uuid)', 'AND first_aider_certified(l.id) AND (l.person_id IS NULL',
     'AND first_aider_certified(l.id) AND NOT first_aider_alone(l.id) AND (l.person_id IS NULL'),
    ('first_aider_at(uuid,timestamptz,boolean)', 'AND first_aider_certified(l.id) AND NOT first_aider_barred(',
     'AND first_aider_certified(l.id) AND NOT first_aider_alone(l.id) AND NOT first_aider_barred('),
    ('my_first_aid()', 'WHEN h.opens > now() THEN ''before''',
     'WHEN first_aider_alone(l.id) THEN ''alone'' WHEN h.opens > now() THEN ''before'''),
    ('my_first_aid()', 'l.taken_off_at > now() - interval ''12 hours'')',
     'l.taken_off_at > now() - interval ''12 hours'' AND NOT EXISTS (SELECT 1 FROM match_first_aider y WHERE y.match_id = l.match_id AND y.person_id = l.person_id AND y.taken_off_at IS NULL))'),
    ('first_aider_at(uuid,timestamptz,boolean)', 'AND NOT first_aider_barred(m.id, l.person_id)',
     'AND NOT first_aider_barred(m.id, l.person_id) AND NOT first_aider_hurt(l.person_id, p_at)'),
    ('my_first_aid()', 'WHEN h.opens > now() THEN ''before''',
     'WHEN first_aider_hurt(l.person_id, now()) THEN ''hurt'' WHEN h.opens > now() THEN ''before'''),
    ('hurt_off_say(uuid,uuid,uuid,text,bigint)', 'IF v_code IS NULL THEN PERFORM hurt_off_tell(h.id, p_word); END IF;',
     'IF v_code IS NULL THEN PERFORM hurt_off_tell(h.id, p_word); END IF;
  IF v_code IS NULL AND p_word = ''off'' THEN PERFORM match_adult_tell_off(h.id); END IF;'),
    ('first_aid_remind_at(timestamptz)', 'UPDATE first_aid_reminder x SET notice_ids = coalesce(v_ids, ''{}'') WHERE x.id = v_id;',
     'UPDATE first_aid_reminder x SET notice_ids = coalesce(v_ids, ''{}'') WHERE x.id = v_id;
      PERFORM match_adult_reminded(v_id);'),
    ('first_aid_email_next_at(timestamptz)', 'r.ground_id, ''email'');',
     'r.ground_id, ''email'');
  PERFORM match_adult_reminded(v_id);'),
    ('first_aid_watch_for(uuid,uuid)', 'WHEN NOT first_aider_certified(l.id) THEN l.full_name',
     'WHEN first_aider_alone(l.id) THEN l.full_name || '' is a pupil, and no adult is down beside him now.''
      WHEN NOT first_aider_certified(l.id) THEN l.full_name'),
    ('first_aider_put_on(uuid,uuid,text,text,boolean,text,date,date,boolean)', 'IF v_person = app_user_id() OR v_email =',
     'IF (coalesce(current_setting(''app.first_aid_with'', true), '''') = '''' AND person_is_pupil(v_person)) OR v_person = app_user_id() OR v_email ='),
    ('first_aider_put_on(uuid,uuid,text,text,boolean,text,date,date,boolean)', 'v_name || '' is down as first-aider for ''',
     'v_name || coalesce(current_setting(''app.first_aid_with'', true), '''') || '' is down as first-aider for '''),
    ('first_aider_gone(uuid,text)', '|| l.put_on_by, app_user_id());',
     '|| l.put_on_by || ARRAY(SELECT a.person_id FROM match_adult a JOIN match_first_aider x ON x.id = a.line_id WHERE a.ended_at IS NULL AND (x.id = l.id OR x.day_id = l.day_id)), app_user_id());'),
    ('first_aid_reminder_words(uuid)', 'coalesce((SELECT string_agg(u.name',
     'coalesce((SELECT u.name FROM app_user u WHERE u.id = first_aider_adult(l.id)), (SELECT string_agg(u.name'),
    ('first_aid_page(uuid)', '''match'', first_aid_line_words(l.id),',
     '''match'', first_aid_line_words(l.id), ''pupil'', l.person_id IS NOT NULL AND person_is_pupil(l.person_id), ''adult'', (SELECT u.name FROM app_user u WHERE u.id = first_aider_adult(l.id)),'),
    ('first_aiders_sheet(uuid)', '''email'', l.email,',
     '''email'', CASE WHEN l.person_id IS NULL OR NOT person_is_pupil(l.person_id) THEN l.email END, ''pupil'', l.person_id IS NOT NULL AND person_is_pupil(l.person_id),
                      ''adult'', (SELECT u.name FROM app_user u WHERE u.id = first_aider_adult(l.id)), ''alone'', first_aider_alone(l.id), ''unanswered'', first_aider_unanswered(l.id),
                      ''grown'', EXISTS (SELECT 1 FROM pupil_account_boys(l.person_id) b(id) WHERE adult_by(b.id, sa_today())), ''playing'', l.person_id IS NOT NULL AND pupil_plays(m.id, l.person_id),'),
    ('first_aiders_sheet(uuid)', '''expires'', coalesce(l.cert_expires,',
     '''expires'', coalesce(l.cert_expires, (SELECT max(c.expires_on) FROM pupil_first_aid_certificate c WHERE c.school_id = e.id AND c.player_id IN (SELECT pupil_account_boys(l.person_id))),'),
    ('first_aiders_sheet(uuid)', '(SELECT u.name FROM app_user u WHERE u.id = CASE WHEN l.cert_expires IS NOT NULL THEN l.put_on_by ELSE',
     '(SELECT u.name FROM app_user u WHERE u.id = CASE WHEN l.cert_expires IS NOT NULL THEN l.put_on_by WHEN person_is_pupil(l.person_id) THEN
                                   (SELECT c.seen_by FROM pupil_first_aid_certificate c WHERE c.school_id = e.id AND c.player_id IN (SELECT pupil_account_boys(l.person_id)) ORDER BY c.expires_on DESC LIMIT 1) ELSE'),
    ('first_aid_say(uuid,uuid,uuid,text,bigint)', 'OR v_school IS NULL OR v_team IS NULL',
     'OR v_school IS NULL OR v_team IS NULL OR p_player IN (SELECT pupil_account_boys(app_user_id()))'),
    ('first_aid_take_back(uuid,bigint)', 'OR app_is_platform_wide() OR h.id IS NULL',
     'OR app_is_platform_wide() OR h.id IS NULL OR h.player_id IN (SELECT pupil_account_boys(app_user_id()))'),
    ('first_aid_sheet(uuid)', '''understood'', false, ''closesAt'', hrs.closes)',
     '''understood'', false, ''closesAt'', hrs.closes, ''pupil'', person_is_pupil(app_user_id()), ''adult'', (SELECT u.name FROM app_user u WHERE u.id = first_aider_adult(l.id)))'),
    ('first_aid_sheet(uuid)', '''understood'', true, ''closesAt'', hrs.closes,',
     '''understood'', true, ''closesAt'', hrs.closes, ''pupil'', person_is_pupil(app_user_id()), ''adult'', (SELECT u.name FROM app_user u WHERE u.id = first_aider_adult(l.id)),'),
    ('first_aid_sheet(uuid)', 'q.side = e.side AND NOT q.withdrawn))',
     'q.side = e.side AND NOT q.withdrawn AND q.player_id NOT IN (SELECT pupil_account_boys(app_user_id()))))'),
    ('first_aid_sheet(uuid)', '''parentsTold'', cardinality(hurt_off_parents(h.player_id)) > 0,',
     '''parentsTold'', CASE WHEN NOT person_is_pupil(app_user_id()) THEN cardinality(hurt_off_parents(h.player_id)) > 0 END,'),
    ('first_aid_sheet(uuid)', 'AND h.school_id = l.school_id AND h.ended_at IS NULL',
     'AND h.school_id = l.school_id AND h.ended_at IS NULL
                  AND (NOT person_is_pupil(app_user_id()) OR (h.player_id NOT IN (SELECT pupil_account_boys(app_user_id())) AND (h.back_at IS NULL OR EXISTS (SELECT 1 FROM hurt_off_step y WHERE y.hurt_id = h.id AND y.said_by = app_user_id()))))'),
    ('hurt_off_says(uuid,text,uuid)', 'OR assistant_coach_here(p_school, p_team, p_match)',
     'OR assistant_coach_here(p_school, p_team, p_match) OR match_adult_here(p_school, p_team, p_match)'),
    ('hurt_off_list(uuid)', 'AND NOT app_is_platform_wide() AS own)',
     'AND NOT app_is_platform_wide() OR match_adult_here(h.school_id, h.team_code, h.match_id) AS own)'),
    ('hurt_off_past(uuid)', 'AND NOT app_is_platform_wide() AS own,',
     'AND NOT app_is_platform_wide() OR match_adult_here(h.school_id, h.team_code, h.match_id) AS own,'),
    ('first_aid_say(uuid,uuid,uuid,text,bigint)', '(app_can(''team.select'', v_school, v_team, nil, p_match) OR',
     '(app_can(''team.select'', v_school, v_team, nil, p_match) OR match_adult_here(v_school, v_team, p_match) OR'),
    ('first_aid_tell(uuid)', 'IF s.kind IN (''head'', ''back_on'') THEN PERFORM first_aid_head_told(h.id); END IF;',
     'IF s.kind <> ''back_on'' THEN PERFORM match_adult_tell(s.id); END IF;
  IF s.kind IN (''head'', ''back_on'') THEN PERFORM first_aid_head_told(h.id); END IF;'),
    ('first_aid_head_told(uuid)', '''A boy went back on the field after a knock to the head was recorded.'');',
     '''A boy went back on the field after a knock to the head was recorded.'');
    PERFORM match_adult_tell(b.id);'),
    ('hurt_prompt_settle(uuid,text,timestamptz)', 'r.boy, t.person_id, (sa_today() + 1)::timestamp AT TIME ZONE ''Africa/Johannesburg'');
      END LOOP;',
     'r.boy, t.person_id, (sa_today() + 1)::timestamp AT TIME ZONE ''Africa/Johannesburg'');
      END LOOP;
      PERFORM match_adult_prompted(m.id, r.boy, p_off);'),
    ('safeguarding_gaps_told(uuid,uuid)', '  -- The pen he holds:',
     '  PERFORM match_adult_stopped(p_person, p_school);

  -- The pen he holds:'),
    ('ask_open(timestamptz,uuid)', 'UNION ALL SELECT * FROM ask_stop_stands() WHERE p_me IS NULL)',
     'UNION ALL SELECT * FROM ask_stop_stands() WHERE p_me IS NULL UNION ALL SELECT * FROM ask_side_adult(p_at) WHERE p_me IS NULL)'),
    ('ask_stage(text,timestamptz,date,timestamptz)', 'WHEN p_kind IN (''bus'', ''duties'', ''conditions'') THEN',
     'WHEN p_kind = ''side_adult'' THEN CASE e WHEN 1 THEN 1 WHEN 0 THEN 2 ELSE 0 END
    WHEN p_kind IN (''bus'', ''duties'', ''conditions'') THEN'),
    ('asks_told_at(timestamptz,boolean)', 'min(o.why) AS why,',
     'CASE WHEN o.kind = ''side_adult'' THEN ask_whys(array_agg(DISTINCT o.why)) ELSE min(o.why) END AS why,'),
    ('ask_words(text,text,integer,date,timestamptz,text)', '    (''waiting'', CASE WHEN one',
     '    (''side_adult'', ''Who is the adult off the field?'', p_why || '' Name the adult who '' || CASE WHEN one THEN ''is'' ELSE ''are'' END || '' with the boys, off the field: one tap, on Today.''),
    (''waiting'', CASE WHEN one')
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
  app constant text[] := ARRAY['first_aider_put_on_day(uuid,uuid,text,text,boolean,text,date,date,boolean)', 'my_first_aid_day()', 'first_aiders_here(uuid)',
                               'first_aider_put_on_pupil(uuid,uuid,uuid,uuid,boolean,boolean,text,date,date,boolean)', 'first_aider_adult_set(uuid,uuid)', 'first_aider_pupils(uuid,uuid)', 'family_first_aid()', 'first_aid_family_say(uuid,boolean)', 'match_adult_choices(uuid,uuid,boolean)', 'side_adults_mine()', 'side_adult_say(uuid,uuid,text,uuid)', 'match_adult_leave(uuid)', 'my_match_adult()'];
  own constant text[] := ARRAY['umpire_acts(uuid,uuid)', 'umpire_role_give(uuid,uuid)', 'school_official_sees()', 'umpire_put_on_register(uuid,uuid,uuid)',
                               'umpire_role_on_register()', 'umpire_stop_lifted()',
                               'first_aid_day_lines(uuid)', 'first_aid_line_hours(uuid,timestamptz)', 'first_aid_leads(uuid)', 'first_aid_line_words(uuid)', 'first_aid_day_gone(uuid)', 'first_aid_day_staff(uuid)',
                               'first_aid_day_fill(uuid)', 'first_aid_day_moves()', 'first_aid_day_understood()',
                               'pupil_account_boys(uuid)', 'pupil_plays(uuid,uuid)', 'first_aider_unanswered(uuid)', 'first_aider_hurt(uuid,timestamptz)', 'match_adult_tell_off(uuid)', 'match_adult_reminded(uuid)', 'match_person_out(uuid,uuid)', 'match_adult_may(uuid,uuid,uuid)', 'first_aider_adult(uuid)', 'first_aider_alone(uuid)', 'pupil_first_aider_may(uuid,uuid)', 'match_adults_at(uuid,text,uuid)', 'match_adult_here(uuid,text,uuid)', 'match_adult_tell(uuid)', 'match_adult_prompted(uuid,uuid,timestamptz)', 'pupil_own_account(uuid)', 'first_aid_family_no(uuid)', 'first_aider_adult_put(uuid,uuid)', 'first_aid_day_matches(uuid,uuid,boolean)', 'side_people(uuid,text,uuid)', 'side_left(uuid,text,uuid)', 'side_adult_stands(uuid,text,uuid)', 'match_person_duty(uuid,uuid)', 'side_adults_owed(timestamptz,uuid)', 'ask_side_adult(timestamptz)', 'side_adult_keeper(uuid,text,uuid)', 'match_adult_gone(uuid,text)', 'match_adult_stopped(uuid,uuid)'];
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

-- The officer whose page this changes is asked again: nobody is first-aider there until she has read it.
SELECT first_aid_send(ARRAY(SELECT d.person_id FROM dso_people_at(x.school_id) d), x.school_id, x.school_id, NULL, 'A page to read: first-aiders',
         'The page about first-aiders has changed. A pupil with a first-aid certificate may be one now, with an adult named beside him. Read it and answer again: until you do, nobody can be first-aider on SCRBRD. It is under Safeguarding.', 'medium')
  FROM (SELECT DISTINCT r.school_id FROM safeguarding_register r WHERE r.kind = 'first_aider_page' AND r.agreed AND r.withdrawn_at IS NULL AND r.version < first_aid_page_version()
           AND r.season IN (school_season_of(now()), school_season_of(now() + interval '92 days'))
           AND NOT EXISTS (SELECT 1 FROM safeguarding_register n WHERE n.school_id = r.school_id AND n.kind = r.kind AND n.version = first_aid_page_version())
           AND NOT EXISTS (SELECT 1 FROM notification n WHERE n.school_id = r.school_id AND n.subject_id = r.school_id AND n.title = 'A page to read: first-aiders' AND n.published_at > now() - interval '3 days')) x;

RESET lock_timeout;
