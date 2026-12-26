-- ══════════════════════════════════════════════════════════════════
--  240 · The age rule: "under 14" is not yet 14 when the year began
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/AGE_GROUPS_AND_TEAMS.md, slice 1. Kameel,
-- 26 Dec 2026: "January for ages", and "yes to all four".
--
-- THE RULE. At a school a boy's group for a season is the season's year less
-- his year of birth: born in 2012, U15 for all of 2027. A U14 side takes
-- nobody whose group is above U14. It is read once, on 1 January, and holds
-- until the next. A boy born on 1 January counts as a day short of it, so a
-- birth year stays together. The sheet let through "14 or under" for U14.
--
-- FROM 1 JANUARY 2027. A fixture on an earlier day is read as it was judged,
-- each boy now by the side at his own end of it.
-- No sheet, result or cap already played is looked at again.
--
--   + age_group_day(day, kind)        the one place the day is worked out
--   + age_group_number(born, day)     his group, as a number
--   ~ born_over_age()                 the comparison, and the only one: the
--                                     sheet now asks it too
--   ~ match_squad_age_eligible()      asks born_over_age() of the boy's own end of
--                                     the match, home or away; new words from
--                                     2027, which name his group and no birthday
--   ~ match_squad_is_registered()     (db/08) as the one above, only: the
--                                     captain's mark comes off a boy who stands
--                                     on a sheet, whatever else is so of him
--   ~ born_after_change()             (db/190) reads his own end's side too
--   ~ birth_age_group()               one number higher; 'open' as it was
--   ~ public_names_off                each "off" is carried up one group, once,
--                                     and the office told: no name hidden today
--                                     is shown because its group was renamed
--   ~ player_band_change_due          who is over his side's group for the
--                                     season, from 2 December before it. No
--                                     birthday is in it, and only a reader who
--                                     may read his date reads his row
--   + squad_over_age                  a boy on a coming sheet he is now too old
--                                     for, to whoever may read his date or pick
--                                     that side: his group only to the first.
--                                     Nobody is taken off by SCRBRD
--   ~ ask_stage/gap/open/words        three more things SCRBRD asks (db/238)
--   + ask_age_groups()                over_age     the office, weekly
--                                     moving_up    his side's coach, once
--                                     age_sheet    the sheet's coach, else the
--                                                  office, weekly
--
-- NOT TOUCHED: season_for(), season_cutoff(), age_band(), the bowling limits
-- and everything that reads them. The limits do not read age_group_day(). This
-- file takes every boy's limits before and after and stops if one differs, and
-- does the same for every name hidden.
--
-- SCRBRD MOVES NOBODY. These lists are read by a person, who moves him.
--
-- A club's day is worked out here (1 January inside its July-to-June season),
-- and nothing asks for it yet: a fixture is read as a school's, as before.
--
-- TO PASTE: after db/238, as the schema owner, outside a match, as ONE
-- TRANSACTION, all of it or none: psql -1 -v ON_ERROR_STOP=1 -f, or the SQL
-- Editor with the whole file in one run. Never a statement at a time: the
-- switches below are carried by the same run that renames the groups.
-- Safe to paste twice: the switches are carried once. After it, db/47, db/177,
-- db/188, db/190 and db/238 are not to be pasted again.
-- Its proof is db/99 §220.

SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION pg_temp._v240_fold(t text) RETURNS text AS $$ SELECT md5(regexp_replace(btrim(t), '\s+', ' ', 'g')) $$ LANGUAGE sql IMMUTABLE;

DROP TABLE IF EXISTS pg_temp._v240_before;
DROP TABLE IF EXISTS pg_temp._v240_first;
CREATE TEMP TABLE _v240_first (first boolean NOT NULL);
DO $guard$
DECLARE r record; v text; n integer := 0;
BEGIN
  IF to_regprocedure('ask_open(timestamptz,uuid)') IS NULL OR to_regprocedure('born_over_age(date,text,timestamptz)') IS NULL OR to_regprocedure('sa_date(timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'db/240 needs the files up to db/238: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player_band_change_due'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/240: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- Each body as the file before left it, or this file's own.
  FOR r IN SELECT * FROM (VALUES ('match_squad_age_eligible()', '4a931b22b7d64d74b13585e2c296c27f'), ('born_over_age(date,text,timestamptz)', 'cd79167ca13dbbf9fb358c4f0eaa3a6a'),
                                 ('birth_age_group(date,date)', '0a7a06a7f8b9b8e3d9c9e96312f40f72')) x(fn, was) LOOP
    SELECT p.prosrc INTO v FROM pg_proc p WHERE p.oid = r.fn::regprocedure;
    IF pg_temp._v240_fold(v) = r.was THEN n := n + 1;
    ELSIF strpos(v, 'db/240') = 0 THEN RAISE EXCEPTION 'db/240: % is not as the file before left it (md5 %); look before replacing it', r.fn, pg_temp._v240_fold(v); END IF;
  END LOOP;
  IF n NOT IN (0, 3) THEN RAISE EXCEPTION 'db/240: some of the three age functions are this file''s and some are not; look first'; END IF;
  INSERT INTO _v240_first VALUES (n = 3);
END $guard$;

-- ── 0 · Every boy's limits, and whether his age hides his name, as they stand ──
CREATE OR REPLACE FUNCTION pg_temp._v240_state() RETURNS TABLE (player_id uuid, day date, limits text, hidden boolean) AS $$
  SELECT p.id, d.day, (SELECT concat_ws('|', b.age_band, b.pace, b.max_overs_per_spell, b.max_overs_per_day) FROM bowling_directive_for(p.id, d.day) b),
         EXISTS (SELECT 1 FROM public_names_off o WHERE o.school_id = p.school_id AND o.names_off AND o.age_group = birth_age_group(p.born, d.day))
    FROM player p CROSS JOIN (SELECT DISTINCT x AS day FROM unnest(ARRAY[sa_today(), DATE '2026-12-01', DATE '2027-01-01', DATE '2027-10-01', DATE '2028-01-01']) x) d
$$ LANGUAGE sql;
CREATE TEMP TABLE _v240_before AS SELECT * FROM pg_temp._v240_state();


-- ── 1 · The day, his group, and the one comparison ─────────────────

/** The day an age group is read, for a match on p_on. A school: 1 January of that year. Any other tenant: the 1 January inside its July-to-June season. */
CREATE OR REPLACE FUNCTION age_group_day(p_on date, p_kind text DEFAULT 'school') RETURNS date AS $$
  SELECT make_date(extract(year FROM p_on)::integer + CASE WHEN p_kind <> 'school' AND extract(month FROM p_on) >= 7 THEN 1 ELSE 0 END, 1, 1)
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/** "Under" this number: one more than his age the day before the day it is read, so a birthday on the day itself counts as still a day short. */
CREATE OR REPLACE FUNCTION age_group_number(p_born date, p_on date, p_kind text DEFAULT 'school') RETURNS integer AS $$
  SELECT extract(year FROM age((age_group_day(p_on, p_kind) - 1)::timestamp, p_born::timestamp))::integer + 1
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

-- An open side, and a side above U16, have no line here.
CREATE OR REPLACE FUNCTION born_over_age(p_born date, p_team text, p_starts timestamptz) RETURNS boolean AS $$
DECLARE v_limit int; v_on date := sa_date(p_starts);
BEGIN
  -- db/240: the only place a boy's age is held against a side's number.
  IF p_born IS NULL OR p_team IS NULL OR p_starts IS NULL THEN RETURN false; END IF;
  v_limit := NULLIF(substring(p_team FROM '^U([0-9]{1,2})'), '')::int;
  IF v_limit IS NULL OR v_limit > 16 THEN RETURN false; END IF;
  IF v_on < DATE '2027-01-01' THEN   -- as it was judged: "14 or under"
    RETURN extract(year FROM age(make_date(extract(year FROM v_on)::int, 1, 1)::timestamp, p_born::timestamp))::int > v_limit;
  END IF;
  RETURN age_group_number(p_born, v_on) > v_limit;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION match_squad_age_eligible() RETURNS trigger AS $$
DECLARE v_team text; v_starts timestamptz; v_on date; v_born date; v_name text; v_day date; v_group int;
BEGIN
  -- Taking a boy OUT is always allowed, and so is taking the captain's mark off him where he stands.
  IF NEW.withdrawn OR (TG_OP = 'UPDATE' AND NOT OLD.withdrawn AND OLD.captain AND NOT NEW.captain
                       AND (NEW.match_id, NEW.player_id, NEW.side) = (OLD.match_id, OLD.player_id, OLD.side)) THEN RETURN NEW; END IF;

  -- The side at his own end of the match.
  SELECT CASE NEW.side WHEN 'away' THEN m.away_team_code ELSE m.team_code END, m.starts_at INTO v_team, v_starts FROM match m WHERE m.id = NEW.match_id;
  -- An open side has no age limit.
  IF v_team IS NULL OR v_team !~ '^U[0-9]{1,2}' THEN RETURN NEW; END IF;

  -- A side no school fields: its season is not a school's (AGE_GROUPS_AND_TEAMS §4).
  IF substring(v_team FROM '^U([0-9]{1,2})')::int > 16 THEN
    RAISE EXCEPTION
      'cannot check eligibility for a % fixture: bands above U16 are representative cricket, whose season straddles 1 January, and this fixture does not say what level it is',
      v_team
      USING ERRCODE = 'check_violation';
  END IF;

  -- A side SCRBRD does not host has no player row; its boys are its own school's to check.
  SELECT p.born, p.full_name INTO v_born, v_name FROM player p WHERE p.id = NEW.player_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_name := coalesce(v_name, NEW.player_id::text);

  IF v_born IS NULL THEN
    RAISE EXCEPTION
      'cannot select % for a % match: no date of birth on record, so eligibility cannot be checked',
      v_name, v_team
      USING ERRCODE = 'check_violation';
  END IF;

  -- db/240: the comparison is born_over_age()'s, which a corrected date asks too.
  IF NOT born_over_age(v_born, v_team, v_starts) THEN RETURN NEW; END IF;

  v_on := sa_date(v_starts);
  v_day := age_group_day(v_on);
  IF v_on < DATE '2027-01-01' THEN
    RAISE EXCEPTION '% is % on 1 January and cannot play %: the limit is %',
      v_name, extract(year FROM age(v_day::timestamp, v_born::timestamp))::int, v_team, substring(v_team FROM '^U([0-9]{1,2})')
      USING ERRCODE = 'check_violation';
  END IF;
  -- His age as the year before ended, the same words for every boy of his group: the day is nobody's birthday.
  v_group := age_group_number(v_born, v_on);
  RAISE EXCEPTION '% was % on %, so he %cannot play %',
    v_name, v_group - 1, to_char(v_day - 1, 'FMDD FMMonth YYYY'),
    CASE WHEN v_group <= 19 THEN 'is U' || v_group || ' and ' ELSE '' END, v_team
    USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 2 · His birth group, and the names switched off by it ──────────

/**
 * A boy's own age group by birth: "U14" is under 14 when the year began. Eight
 * and under is U9; seventeen and over that day is 'open', as it was before.
 * Unknown is NULL. Read by the names switched off by age group and by the mark
 * that tells two boys of one name apart. Not a bowling band: that is age_band().
 */
CREATE OR REPLACE FUNCTION birth_age_group(p_born date, p_on date DEFAULT sa_today()) RETURNS text AS $$
  -- db/240
  SELECT CASE WHEN p_born IS NULL THEN NULL
              WHEN extract(year FROM age(age_group_day(p_on)::timestamp, p_born::timestamp)) > 16 THEN 'open'
              ELSE 'U' || greatest(9, age_group_number(p_born, p_on)) END
$$ LANGUAGE sql STABLE;

-- Once: where names are off for U-N they are off for U-(N+1) too, and the office is told.
DO $carry$
DECLARE s record; p record; v_groups text;
BEGIN
  IF NOT (SELECT f.first FROM _v240_first f) THEN RETURN; END IF;
  FOR s IN
    WITH up AS (SELECT o.school_id, 'U' || (substring(o.age_group FROM 2)::int + 1) AS age_group, o.set_by FROM public_names_off o
                 WHERE o.names_off AND o.age_group ~ '^U([9]|1[0-6])$'),
    moved AS (INSERT INTO public_names_off AS n (school_id, age_group, names_off, set_by)
              SELECT u.school_id, u.age_group, true, u.set_by FROM up u
              ON CONFLICT (school_id, age_group) DO UPDATE SET names_off = true, set_by = EXCLUDED.set_by, set_at = now() WHERE NOT n.names_off
              RETURNING n.school_id, n.age_group)
    SELECT m.school_id, c.name, array_agg(m.age_group ORDER BY substring(m.age_group FROM 2)::int) AS groups
      FROM moved m JOIN school c ON c.id = m.school_id GROUP BY 1, 2
  LOOP
    v_groups := regexp_replace(array_to_string(s.groups, ', '), ', ([^,]+)$', ' and \1');
    FOR p IN SELECT f.person_id FROM ask_first(s.school_id, ARRAY['schooladmin'], NULL) f LOOP
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
      VALUES (s.school_id, NULL, 'school', 'system', 'medium', 'Names are now also switched off for ' || v_groups,
              'SCRBRD now calls a boy "under" one more than his age when the year began, so his group is one number higher than it was. At ' || s.name
                || ' names on public pages were off for some groups. So that no hidden name is shown, they are now off for ' || v_groups || ' as well. You can switch a group back on under School, Record.',
              'news.read', false, 'system', gen_random_uuid(), p.person_id, now() + interval '45 days');
    END LOOP;
  END LOOP;
END $carry$;


-- ── 3 · Who is over his side's group, and who is on a sheet he can't play ──
-- The season asked about: from 2 December, the one about to begin.
CREATE OR REPLACE FUNCTION age_group_season(p_on date DEFAULT sa_today()) RETURNS integer AS $$
  SELECT extract(year FROM p_on)::integer + CASE WHEN extract(month FROM p_on) = 12 AND extract(day FROM p_on) >= 2 THEN 1 ELSE 0 END
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

/** Is the season asked about the one still to come? From 2 to 31 December. */
CREATE OR REPLACE FUNCTION age_group_ahead(p_on date) RETURNS boolean AS $$
  SELECT age_group_season(p_on) > extract(year FROM p_on)::integer
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

/** How an ask ends "over his side's age group": for which year, from when, and that this December is played as before. */
CREATE OR REPLACE FUNCTION age_group_when(p_on date, p_one boolean) RETURNS text AS $$
  SELECT CASE WHEN age_group_ahead(p_on)
    THEN ' next year (' || age_group_season(p_on) || '), and can''t be picked for it from 1 January. This December ' || CASE WHEN p_one THEN 'he may still play as he does' ELSE 'they may still play as they do' END || ' now.'
    ELSE ' for ' || age_group_season(p_on) || ', and can''t be picked for it.' END
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

-- His group is private (AGE_GROUPS_AND_TEAMS §2): only to a reader who may read his date.
DROP VIEW IF EXISTS player_band_change_due;
CREATE VIEW player_band_change_due
  WITH (security_barrier = true, security_invoker = true) AS
SELECT p.id AS player_id, p.school_id, p.full_name, p.team_code AS current_team, g.band AS current_band, g.own AS next_band, g.season,
       g.season > extract(year FROM sa_today())::integer AS ahead,
       CASE WHEN g.own > 16 THEN ARRAY['1XI', '2XI', '3XI']
            ELSE ARRAY['U' || g.own || coalesce(substring(p.team_code FROM '^U[0-9]{1,2}([A-F])'), '')] END AS trial_for
  FROM player p
 CROSS JOIN LATERAL (SELECT substring(p.team_code FROM '^U([0-9]{1,2})')::integer AS band, s.season,
                            age_group_number(p.born, make_date(s.season, 1, 1)) AS own
                       FROM (SELECT age_group_season(sa_today()) AS season) s) g
 WHERE p.born IS NOT NULL AND p.team_code ~ '^U[0-9]{1,2}' AND g.band <= 16 AND g.season >= 2027 AND g.own > g.band
   AND app_can('player.age.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid);
COMMENT ON VIEW player_band_change_due IS 'db/240: the boys over their side''s age group for this season, or from 2 December for the next, with the side suggested. Nobody is moved by it.';

-- Whoever the ask below counts can see the boy it counts: the sheet's own coach, though the boy is of another side.
CREATE OR REPLACE VIEW squad_over_age
  WITH (security_barrier = true, security_invoker = true) AS
SELECT q.match_id, q.player_id, p.school_id, p.full_name, e.team_code, CASE q.side WHEN 'away' THEN fixture_side_label(m.school_id, m.team_code) ELSE m.opponent END AS opponent, m.starts_at,
       CASE WHEN w.dates THEN age_group_number(p.born, sa_date(m.starts_at)) END AS own_group
  FROM match_squad q JOIN match m ON m.id = q.match_id JOIN player p ON p.id = q.player_id
 CROSS JOIN LATERAL (SELECT CASE q.side WHEN 'away' THEN m.away_school_id ELSE m.school_id END AS school_id, CASE q.side WHEN 'away' THEN m.away_team_code ELSE m.team_code END AS team_code) e
 CROSS JOIN LATERAL (SELECT app_can('player.age.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid) AS dates) w
 WHERE NOT q.withdrawn AND m.starts_at > now() AND sa_date(m.starts_at) >= DATE '2027-01-01' AND p.born IS NOT NULL AND p.school_id = e.school_id
   AND e.team_code ~ '^U([1-9]|1[0-6])[A-F]?$' AND age_group_number(p.born, sa_date(m.starts_at)) > substring(e.team_code FROM '^U([0-9]{1,2})')::integer
   AND (w.dates OR app_can('team.select', e.school_id, e.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id));
COMMENT ON VIEW squad_over_age IS 'db/240: a boy on the sheet of a coming fixture who is over its age group. A person takes him off.';


-- ── 4 · What SCRBRD asks (db/238), and two bodies changed by one line each ──

/** The office: a boy over his side's group. That side's coach: the same, once. A boy on a coming sheet he is too old for: the sheet's coach, or the office. */
CREATE OR REPLACE FUNCTION ask_age_groups(p_me uuid) RETURNS SETOF ask_row AS $$
  WITH season AS (SELECT y, make_date(y - 1, 12, 2)::timestamp AT TIME ZONE 'Africa/Johannesburg' AS since FROM age_group_season(sa_today()) y WHERE y >= 2027),
  here AS MATERIALIZED (SELECT s AS school_id FROM ask_schools(p_me) s),
  office AS MATERIALIZED (SELECT h.school_id, f.person_id, CASE f.role WHEN 'superadmin' THEN 'owner' ELSE 'office' END AS why FROM here h, ask_first(h.school_id, ARRAY['schooladmin'], NULL) f),
  coach AS MATERIALIZED (SELECT DISTINCT a.school_id, a.team_code, a.person_id FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
             WHERE a.role = 'coach' AND a.active AND a.team_code IS NOT NULL AND a.fixture_id IS NULL AND a.school_id IN (SELECT h.school_id FROM here h)
               AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now())
               AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)),
  over AS MATERIALIZED (SELECT p.id, p.school_id, p.team_code, greatest(s.since, p.created_at) AS armed FROM player p CROSS JOIN season s
             WHERE p.school_id IN (SELECT h.school_id FROM here h) AND p.born IS NOT NULL AND p.team_code ~ '^U([1-9]|1[0-6])[A-F]?$'
               AND age_group_number(p.born, make_date(s.y, 1, 1)) > substring(p.team_code FROM '^U([0-9]{1,2})')::integer),
  -- Each end by its own school and side.
  sheet AS MATERIALIZED (SELECT md5(q.match_id::text || q.player_id::text)::uuid AS id, q.player_id, e.school_id, e.team_code, greatest(s.since, q.selected_at) AS armed
              FROM season s, match_squad q JOIN match m ON m.id = q.match_id
             CROSS JOIN LATERAL (SELECT CASE q.side WHEN 'away' THEN m.away_school_id ELSE m.school_id END AS school_id, CASE q.side WHEN 'away' THEN m.away_team_code ELSE m.team_code END AS team_code) e
              JOIN player p ON p.id = q.player_id AND p.school_id = e.school_id
             WHERE NOT q.withdrawn AND m.starts_at > now() AND sa_date(m.starts_at) >= DATE '2027-01-01' AND e.school_id IN (SELECT h.school_id FROM here h)
               AND born_over_age(p.born, e.team_code, m.starts_at))
  SELECT 'over_age'::text, o.id, f.person_id, o.school_id, o.id, o.armed, NULL::date, f.why, NULL::integer FROM over o JOIN office f ON f.school_id = o.school_id
  UNION ALL
  SELECT 'moving_up', o.id, c.person_id, o.school_id, o.id, o.armed, NULL, 'coach', NULL FROM over o JOIN coach c ON c.school_id = o.school_id AND c.team_code = o.team_code
  UNION ALL
  SELECT 'age_sheet', q.id, w.person_id, q.school_id, q.player_id, q.armed, NULL, w.why, NULL FROM sheet q
   CROSS JOIN LATERAL (SELECT c.person_id, 'coach'::text AS why FROM coach c WHERE c.school_id = q.school_id AND c.team_code = q.team_code
                       UNION ALL SELECT f.person_id, f.why FROM office f WHERE f.school_id = q.school_id
                                    AND NOT EXISTS (SELECT 1 FROM coach c WHERE c.school_id = q.school_id AND c.team_code = q.team_code)) w
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DO $asks$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('ask_stage(text,timestamptz,date,timestamptz)', 'moving_up', 'WHEN p_kind = ''number_gone'' THEN 1', 'WHEN p_kind = ''number_gone'' THEN 1' || chr(10) || '    WHEN p_kind = ''moving_up'' THEN CASE WHEN d < 1 THEN 0 ELSE 1 END'),
    ('ask_gap(text)', 'over_age', 'p_kind IN (''identity_seen'', ''born'', ''contacts'')', 'p_kind IN (''identity_seen'', ''born'', ''contacts'', ''over_age'', ''moving_up'', ''age_sheet'')'),
    ('ask_open(timestamptz,uuid)', 'ask_age_groups', 'UNION ALL SELECT * FROM ask_records(p_me)', 'UNION ALL SELECT * FROM ask_records(p_me) UNION ALL SELECT * FROM ask_age_groups(p_me)'),
    ('ask_words(text,text,integer,date,timestamptz,text)', 'over_age', '    (''number_gone'', CASE WHEN one',
$w$    -- From 2 to 31 December each is about the year to come, and says so (p_at's own season is still this one).
    ('over_age', CASE WHEN one THEN 'A boy ' ELSE 'Boys ' END || CASE WHEN age_group_ahead(sa_date(p_at)) THEN 'will be' WHEN one THEN 'is' ELSE 'are' END || CASE WHEN one THEN ' over his side''s age group' ELSE ' over their side''s age group' END || CASE WHEN age_group_ahead(sa_date(p_at)) THEN ' next year' ELSE '' END,
      CASE WHEN one THEN 'One boy' ELSE p_n || ' boys' END || ' at ' || p_school || CASE WHEN age_group_ahead(sa_date(p_at)) THEN ' will be' WHEN one THEN ' is' ELSE ' are' END || ' over the age group of ' || CASE WHEN one THEN 'his side' ELSE 'their sides' END || age_group_when(sa_date(p_at), one)
        || ' SCRBRD moves nobody. Open School, Record, Season: each has a side suggested, and you move him.' || you),
    ('moving_up', CASE WHEN one THEN 'A boy in your side moves up an age group' ELSE 'Boys in your side move up an age group' END || CASE WHEN age_group_ahead(sa_date(p_at)) THEN ' next year' ELSE '' END,
      CASE WHEN one THEN 'One boy' ELSE p_n || ' boys' END || ' you coach at ' || p_school || CASE WHEN age_group_ahead(sa_date(p_at)) THEN ' will be' WHEN one THEN ' is' ELSE ' are' END || ' over your side''s age group' || age_group_when(sa_date(p_at), one)
        || ' The school office moves ' || CASE WHEN one THEN 'him' ELSE 'them' END || '.'),
    ('age_sheet', CASE WHEN one THEN 'A boy is too old for a sheet he is on' ELSE 'Boys are too old for a sheet they are on' END,
      CASE WHEN one THEN 'One boy is' ELSE p_n || ' are' END || ' on the sheet of a coming fixture at ' || p_school || ' and over its age group. Open the fixture and take ' || CASE WHEN one THEN 'him' ELSE 'them' END || ' off: the side can''t be saved with ' || CASE WHEN one THEN 'him' ELSE 'them' END || ' on it.' || you),
$w$ || '    (''number_gone'', CASE WHEN one'),
    -- The captain's mark comes off a boy who stands on a sheet; and a corrected date reads the side at his own end.
    ('match_squad_is_registered()', 'NOT NEW.captain', 'IF NEW.withdrawn THEN RETURN NEW; END IF;', 'IF NEW.withdrawn OR (TG_OP = ''UPDATE'' AND NOT OLD.withdrawn AND OLD.captain AND NOT NEW.captain
                       AND (NEW.match_id, NEW.player_id, NEW.side) = (OLD.match_id, OLD.player_id, OLD.side)) THEN RETURN NEW; END IF;'),
    ('born_after_change(uuid)', 'q.side', 'SELECT q.match_id, x.team_code, x.starts_at', 'SELECT q.match_id, CASE q.side WHEN ''away'' THEN x.away_team_code ELSE x.team_code END AS team_code, x.starts_at')) x(fn, mark, was, now_) LOOP
    v := pg_get_functiondef(r.fn::regprocedure);
    CONTINUE WHEN strpos(v, r.mark) > 0;
    IF length(v) - length(replace(v, r.was, '')) <> length(r.was) THEN RAISE EXCEPTION 'db/240: % is not as the file before left it; read what changed it before pasting', r.fn; END IF;
    EXECUTE replace(v, r.was, r.now_);
  END LOOP;
END $asks$;


-- ── 5 · Who may call what, and what must not have moved ────────────
DO $after$
DECLARE r text; f text; v_n integer; v_open integer;
  app constant text[] := ARRAY['age_group_day(date,text)', 'age_group_number(date,date,text)', 'age_group_season(date)'];
  own constant text[] := ARRAY['age_group_ahead(date)', 'age_group_when(date,boolean)', 'born_over_age(date,text,timestamptz)', 'ask_age_groups(uuid)', 'ask_stage(text,timestamptz,date,timestamptz)', 'ask_gap(text)', 'ask_open(timestamptz,uuid)', 'ask_words(text,text,integer,date,timestamptz,text)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON player_band_change_due, squad_over_age FROM %s', r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  GRANT SELECT ON player_band_change_due, squad_over_age TO scrbrd_app;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;

  SELECT count(*) FILTER (WHERE a.limits IS DISTINCT FROM b.limits OR a.limits IS NULL), count(*) FILTER (WHERE b.hidden AND NOT a.hidden)
    INTO v_n, v_open FROM _v240_before b LEFT JOIN pg_temp._v240_state() a USING (player_id, day);
  IF v_n > 0 THEN RAISE EXCEPTION 'db/240: % bowling limits differ after this file; nothing here may move one', v_n; END IF;
  IF v_open > 0 THEN RAISE EXCEPTION 'db/240: % names hidden by age group would be shown', v_open; END IF;
  FOR r, v_n IN SELECT s.name || ' ' || p.team_code, count(*) FROM player p JOIN school s ON s.id = p.school_id
                 WHERE p.born IS NOT NULL AND born_over_age(p.born, p.team_code, make_date(greatest(2027, age_group_season()), 1, 1)::timestamp AT TIME ZONE 'Africa/Johannesburg') GROUP BY 1 ORDER BY 1 LOOP
    RAISE NOTICE 'db/240: % over their side''s age group for the season, waiting for the office: %', v_n, r;
  END LOOP;
END $after$;

DROP TABLE _v240_before, _v240_first;
DROP FUNCTION pg_temp._v240_state();
DROP FUNCTION pg_temp._v240_fold(text);
RESET lock_timeout;
