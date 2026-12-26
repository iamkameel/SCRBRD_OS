-- ══════════════════════════════════════════════════════════════════
--  242 · The office's own sides
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/AGE_GROUPS_AND_TEAMS.md §3 and §7, the smallest
-- part of slice 2, without names: one row a side a school fields, (school,
-- code). Kameel, 26 Dec 2026: before the pilot, not after.
--
-- THE KEY STAYS THE CODE (§3.1). Nothing reads this list to decide anything: no
-- permission, no team sheet, no import. A name or a rule (§3.2, §3.4) is a
-- column added here later.
--
-- IT NEVER REFUSES WHAT WORKED BEFORE. No CHECK and no function gets stricter.
-- A boy, a role or a coming fixture on a code that is not on the list goes
-- through as it did, and the code joins the list by itself (school_side_joins(),
-- after the write). A retired side something is put on comes back the same way.
-- If the list itself cannot be written, the write it followed stands all the
-- same. A code only asked for (a role request, a staff list) joins nothing:
-- anybody can type one.
--
-- WHO. The office, the director of sport and the principal of that school add
-- and retire (school_side_keeper()): not a coach, a support hour or a pad, nor
-- the platform. Whoever is enrolled at the school reads the codes, for the
-- places that pick a side.
--
-- RETIRED only when no boy, no coach (nor anybody else whose role is that
-- side's) and no coming fixture stands on it; otherwise the answer says exactly
-- what does. Adding it again brings it back. Nothing played changes.
--
-- OFFERED: U9 to U16 with A to F, and 1st XI to 20th XI. school_side_add() takes
-- no other; a code already in use is on the list whatever it is.
--
-- SCRBRD ASKS (db/238): a side with a fixture in the next fourteen days and no
-- coach. The director, else the office, else the principal; the next day, then
-- weekly. A notice, as the other fixture questions are; it names no child.
--
-- WHAT IT CHANGES ON A LIVE DATABASE: one table, filled from the codes in use
-- now; three triggers that run after a write; seven functions; and two bodies by
-- their own exact text, ask_open() and ask_words(). No policy, capability or
-- row of another table moves.
--
-- TO PASTE: after db/241, as the schema owner, as one run. Safe to paste twice:
-- a side retired since stays retired unless something stands on it. After it,
-- db/238 and db/240 are not to be pasted again. Its proof is db/99 §222.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('ask_age_groups(uuid)') IS NULL OR to_regprocedure('person_live_at(uuid,uuid,text[])') IS NULL OR to_regprocedure('pad_scope_guard_install(regclass)') IS NULL
     OR to_regclass('school_start') IS NULL THEN
    RAISE EXCEPTION 'db/242 needs the files up to db/241: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/242: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · The list ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS school_side (
  school_id   uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  team_code   text NOT NULL,
  -- NULL: it joined by itself, from a boy, a role or a fixture.
  added_by    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  added_at    timestamptz NOT NULL DEFAULT now(),
  retired_by  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  retired_at  timestamptz,
  PRIMARY KEY (school_id, team_code),
  CONSTRAINT school_side_team_code_known CHECK (team_code ~ '^(U(9|10|11|12|13|14|15|16|17|18|19)[A-F]?|([1-9]|1[0-9]|20)XI)$')
);
COMMENT ON TABLE school_side IS 'db/242: the sides a school fields, by code: who added each and when, and when it was retired. Read by whoever is enrolled there; written by school_side_add(), school_side_retire() and, for a code in use, by itself. Decides nothing.';
ALTER TABLE school_side ENABLE ROW LEVEL SECURITY;
DO $policies$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'school_side'::regclass AND polname = 'school_side_read') THEN
    CREATE POLICY school_side_read ON school_side FOR SELECT USING (app_enrolled_at(school_id) OR app_can('school.read', school_id, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'school_side'::regclass AND polname = 'pad_scope_select') THEN
    PERFORM pad_scope_guard_install('school_side'::regclass);
  END IF;
END $policies$;

-- ── 2 · What stands on a side ──────────────────────────────────────
/** Each boy, live role and coming fixture of a school's sides: what a side is retired without. One place, read by the list, the refusal and the fill. */
CREATE OR REPLACE FUNCTION school_side_stands(p_school uuid) RETURNS TABLE (school_id uuid, team_code text, what text, id uuid, person_id uuid, role text, on_day date) AS $$
  SELECT p.school_id, p.team_code, 'boy', p.id, NULL::uuid, NULL::text, NULL::date FROM player p WHERE p.team_code IS NOT NULL AND (p_school IS NULL OR p.school_id = p_school)
  UNION ALL
  SELECT a.school_id, a.team_code, 'role', a.id, a.person_id, a.role, NULL
    FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
   -- A boy's own role and his parent's go with him; a support hour is not the school's.
   WHERE a.team_code IS NOT NULL AND a.school_id IS NOT NULL AND (p_school IS NULL OR a.school_id = p_school) AND a.active AND a.expires_at IS NULL
     AND a.role NOT IN ('player', 'selfaccess', 'guardian', 'enquiry') AND (a.valid_until IS NULL OR a.valid_until > sa_today())
  UNION ALL
  SELECT e.school_id, e.team_code, 'fixture', m.id, NULL, NULL, sa_date(m.starts_at)
    FROM match m CROSS JOIN LATERAL (VALUES (m.school_id, m.team_code), (m.away_school_id, m.away_team_code)) e(school_id, team_code)
   WHERE m.status IN ('scheduled', 'live') AND sa_date(m.starts_at) >= sa_today() AND e.school_id IS NOT NULL AND e.team_code IS NOT NULL AND (p_school IS NULL OR e.school_id = p_school)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · A code in use joins by itself ──────────────────────────────
CREATE OR REPLACE FUNCTION school_side_joins() RETURNS trigger AS $$
DECLARE n jsonb := to_jsonb(NEW); s record;
BEGIN
  FOR s IN SELECT (n ->> 'school_id')::uuid AS school_id, n ->> 'team_code' AS code
           UNION SELECT (n ->> 'away_school_id')::uuid, n ->> 'away_team_code' ORDER BY 1, 2 LOOP
    CONTINUE WHEN s.school_id IS NULL OR s.code IS NULL OR EXISTS (SELECT 1 FROM school_side x WHERE x.school_id = s.school_id AND x.team_code = s.code AND x.retired_at IS NULL);
    -- A fixture long played, imported from a book, puts nothing back on the list.
    CONTINUE WHEN TG_TABLE_NAME = 'match' AND (sa_date((n ->> 'starts_at')::timestamptz) < sa_today() OR n ->> 'status' NOT IN ('scheduled', 'live'));
    BEGIN
      INSERT INTO school_side (school_id, team_code) VALUES (s.school_id, s.code)
      ON CONFLICT ON CONSTRAINT school_side_pkey DO UPDATE SET retired_at = NULL, retired_by = NULL, added_by = NULL, added_at = now() WHERE school_side.retired_at IS NOT NULL;
    EXCEPTION WHEN OTHERS THEN
      -- The boy, the role or the fixture is what matters: it stands.
      RAISE WARNING 'db/242: % did not join the sides of % (%)', s.code, s.school_id, SQLSTATE;
    END;
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER school_side_joins AFTER INSERT OR UPDATE OF team_code, school_id ON player FOR EACH ROW WHEN (NEW.team_code IS NOT NULL) EXECUTE FUNCTION school_side_joins();
CREATE OR REPLACE TRIGGER school_side_joins AFTER INSERT OR UPDATE OF team_code, school_id, active ON role_assignment FOR EACH ROW
  WHEN (NEW.team_code IS NOT NULL AND NEW.active AND NEW.expires_at IS NULL) EXECUTE FUNCTION school_side_joins();
CREATE OR REPLACE TRIGGER school_side_joins AFTER INSERT OR UPDATE OF team_code, away_school_id, away_team_code, starts_at ON match FOR EACH ROW
  WHEN (NEW.team_code IS NOT NULL OR NEW.away_team_code IS NOT NULL) EXECUTE FUNCTION school_side_joins();

-- The codes in use today.
INSERT INTO school_side (school_id, team_code) SELECT DISTINCT s.school_id, s.team_code FROM school_side_stands(NULL) s
ON CONFLICT ON CONSTRAINT school_side_pkey DO UPDATE SET retired_at = NULL, retired_by = NULL, added_by = NULL, added_at = now() WHERE school_side.retired_at IS NOT NULL;

-- ── 4 · The office's own two acts, and the list it reads ───────────
CREATE OR REPLACE FUNCTION school_side_keeper(p_school uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND NOT person_is_pupil(app_user_id())
     AND EXISTS (SELECT 1 FROM app_user u WHERE u.id = app_user_id() AND u.active) AND person_live_at(app_user_id(), p_school, ARRAY['schooladmin', 'directorofsport', 'principal'])
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Several at once, all or none. One already there is no error; one retired comes back. */
CREATE OR REPLACE FUNCTION school_side_add(p_school uuid, p_codes text[]) RETURNS TABLE (ok boolean, reason text, added integer) AS $$
DECLARE n integer;
BEGIN
  IF p_school IS NULL OR NOT school_side_keeper(p_school) THEN RETURN QUERY SELECT false, 'not_permitted'::text, 0; RETURN; END IF;
  IF coalesce(cardinality(p_codes), 0) NOT BETWEEN 1 AND 100 THEN RETURN QUERY SELECT false, 'side_required'::text, 0; RETURN; END IF;
  -- One that is on the list already is let through, whatever it is: a U17 side in use is not refused for being one.
  IF EXISTS (SELECT 1 FROM unnest(p_codes) c WHERE (c IS NULL OR c !~ '^(U(9|1[0-6])[A-F]|([1-9]|1[0-9]|20)XI)$') AND NOT EXISTS (SELECT 1 FROM school_side x WHERE x.school_id = p_school AND x.team_code = c)) THEN
    RETURN QUERY SELECT false, 'side_not_offered'::text, 0; RETURN;
  END IF;
  INSERT INTO school_side (school_id, team_code, added_by) SELECT p_school, c, app_user_id() FROM (SELECT DISTINCT c FROM unnest(p_codes) c ORDER BY c) x
  ON CONFLICT ON CONSTRAINT school_side_pkey DO UPDATE SET retired_at = NULL, retired_by = NULL, added_by = excluded.added_by, added_at = now() WHERE school_side.retired_at IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN QUERY SELECT true, NULL::text, n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Off the list, when nothing stands on it. Else what does: how many boys, who, and which fixtures. */
CREATE OR REPLACE FUNCTION school_side_retire(p_school uuid, p_code text) RETURNS TABLE (ok boolean, reason text, boys integer, people jsonb, fixtures jsonb) AS $$
DECLARE b integer; w jsonb; f jsonb;
BEGIN
  IF p_school IS NULL OR NOT school_side_keeper(p_school) THEN RETURN QUERY SELECT false, 'not_permitted'::text, 0, NULL::jsonb, NULL::jsonb; RETURN; END IF;
  PERFORM 1 FROM school_side x WHERE x.school_id = p_school AND x.team_code = p_code FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'no_such_side'::text, 0, NULL::jsonb, NULL::jsonb; RETURN; END IF;
  SELECT (count(*) FILTER (WHERE s.what = 'boy'))::integer,
         coalesce(jsonb_agg(DISTINCT jsonb_build_object('name', u.name, 'role', s.role)) FILTER (WHERE s.what = 'role'), '[]'::jsonb),
         coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', s.id, 'on', s.on_day, 'opponent', CASE WHEN m.school_id = p_school THEN coalesce(o.name, m.opponent) ELSE h.name END)) FILTER (WHERE s.what = 'fixture'), '[]'::jsonb)
    INTO b, w, f
    FROM school_side_stands(p_school) s LEFT JOIN app_user u ON u.id = s.person_id LEFT JOIN match m ON s.what = 'fixture' AND m.id = s.id LEFT JOIN school h ON h.id = m.school_id LEFT JOIN school o ON o.id = m.away_school_id
   WHERE s.team_code = p_code;
  IF b > 0 OR w <> '[]'::jsonb OR f <> '[]'::jsonb THEN RETURN QUERY SELECT false, 'side_in_use'::text, b, w, f; RETURN; END IF;
  UPDATE school_side x SET retired_at = now(), retired_by = app_user_id() WHERE x.school_id = p_school AND x.team_code = p_code AND x.retired_at IS NULL;
  RETURN QUERY SELECT true, NULL::text, 0, NULL::jsonb, NULL::jsonb;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The keeper's list: every side, how many boys, who coaches it, its next fixture. No child is named. */
CREATE OR REPLACE FUNCTION school_side_list(p_school uuid)
RETURNS TABLE (team_code text, boys integer, coaches jsonb, next_on date, added_at timestamptz, added_by text, retired_at timestamptz, retired_by text) AS $$
  SELECT x.team_code, (count(*) FILTER (WHERE s.what = 'boy'))::integer, coalesce(jsonb_agg(DISTINCT u.name) FILTER (WHERE s.role = 'coach'), '[]'::jsonb), min(s.on_day),
         x.added_at, a.name, x.retired_at, r.name
    FROM school_side x LEFT JOIN school_side_stands(p_school) s ON s.team_code = x.team_code LEFT JOIN app_user u ON u.id = s.person_id
    LEFT JOIN app_user a ON a.id = x.added_by LEFT JOIN app_user r ON r.id = x.retired_by
   WHERE x.school_id = p_school AND school_side_keeper(p_school)
   GROUP BY x.school_id, x.team_code, a.name, r.name
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · SCRBRD asks: a fixture coming, and nobody coaches the side ─
/** By side: its next fixture in the fortnight, asked of whoever can name a coach. */
CREATE OR REPLACE FUNCTION ask_side_coach() RETURNS SETOF ask_row AS $$
  WITH owed AS (
    SELECT DISTINCT ON (s.school_id, s.team_code) s.school_id, s.team_code, s.id, s.on_day, m.created_at
      FROM school_side_stands(NULL) s JOIN match m ON m.id = s.id JOIN school c ON c.id = s.school_id AND c.archived_at IS NULL
     WHERE s.what = 'fixture' AND s.on_day <= sa_today() + 14 AND m.status = 'scheduled' AND m.promoted_from IS NULL
       AND NOT EXISTS (SELECT 1 FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
                        WHERE a.school_id = s.school_id AND a.team_code = s.team_code AND a.role = 'coach' AND a.active AND (a.valid_until IS NULL OR a.valid_until > sa_today()))
     ORDER BY s.school_id, s.team_code, s.on_day, s.id)
  SELECT 'side_coach', o.id, f.person_id, o.school_id, NULL::uuid, greatest(o.created_at, (o.on_day - 14)::timestamp AT TIME ZONE 'Africa/Johannesburg'), o.on_day, f.role, NULL::integer
    FROM owed o CROSS JOIN LATERAL ask_first(o.school_id, ARRAY['directorofsport', 'schooladmin', 'principal'], NULL) f
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DO $asks$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('ask_open(timestamptz,uuid)', 'ask_side_coach', 'UNION ALL SELECT * FROM ask_waiting() WHERE p_me IS NULL', 'UNION ALL SELECT * FROM ask_waiting() WHERE p_me IS NULL UNION ALL SELECT * FROM ask_side_coach() WHERE p_me IS NULL'),
    ('ask_words(text,text,integer,date,timestamptz,text)', 'side_coach', '    (''number_gone'', CASE WHEN one',
$w$    ('side_coach', 'A side has no coach', CASE WHEN one THEN 'One side' ELSE p_n || ' sides' END || ' at ' || p_school || CASE WHEN one THEN ' plays on ' || on_day ELSE ' play soon, the first on ' || on_day END
        || ', and nobody coaches ' || CASE WHEN one THEN 'it' ELSE 'them' END || ' on SCRBRD. Open School, Record, Sides and name a coach.' || you),
$w$ || '    (''number_gone'', CASE WHEN one')) x(fn, mark, was, now_) LOOP
    v := pg_get_functiondef(r.fn::regprocedure);
    CONTINUE WHEN strpos(v, r.mark) > 0;
    IF length(v) - length(replace(v, r.was, '')) <> length(r.was) THEN RAISE EXCEPTION 'db/242: % is not as db/240 left it; read what changed it before pasting', r.fn; END IF;
    EXECUTE replace(v, r.was, r.now_);
  END LOOP;
END $asks$;

-- ── 6 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['school_side_add(uuid,text[])', 'school_side_retire(uuid,text)', 'school_side_list(uuid)', 'school_side_keeper(uuid)'];
  own constant text[] := ARRAY['school_side_stands(uuid)', 'school_side_joins()', 'ask_side_coach()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON school_side FROM %s', r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  GRANT SELECT ON school_side TO scrbrd_app;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR NOT p.prosecdef OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app))
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee NOT IN (p.proowner, 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/242: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
