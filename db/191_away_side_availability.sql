-- ══════════════════════════════════════════════════════════════════
--  191 · A visiting school declares and reads its own boys'
--        availability
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN, with one generated part (§3, below). A bug fix, found on
-- 9 Dec 2026: when a boy of the AWAY school answered for a fixture his side
-- plays away, POST /api/matches/:id/availability refused him `wrong_school`.
-- Nothing new is decided here. It applies the rule every design already
-- states for availability (SCRBRD-136-137_away_visibility.md §4 and its
-- table: "their own policies, per boy or per side"; the cockpit's "never:
-- DOB, guardian, note, fitness, availability ... of another school's child";
-- GA-I24-I25: "Our boys' health, availability ...: no read exists"): each
-- school declares and reads availability for its own boys only. Its proof is
-- db/99 §167. Every name in the proof is invented.
--
-- THE BUG, in three places.
--   1. The route wrote school_id = match_school($1): always the host.
--   2. availability_player_belongs() (db/08) refused any boy whose own
--      school is not that school: every visiting boy, 23514, which the
--      route answers as `wrong_school`.
--   3. The policies (db/09, re-anchored by db/39; the history's by db/65)
--      anchor every row at the host's school and team, so had the row been
--      written, the visiting school's coach could not read it and the host's
--      could.
--
-- THE RULE, as built.
--   * A row's school_id is the boy's own school, and it must be one of the
--     fixture's two: the host, or the visiting tenant (match.away_school_id).
--     Any other school is refused with db/08's sentence, as before.
--   * The row's school says which side it is on. Its policies anchor at that
--     side: the host's school and team for a host boy, the visitor's school
--     and team (away_school_id, away_team_code) for a visiting boy, through
--     two SECURITY DEFINER helpers (§1), as match_school()/match_team()
--     (db/02, db/39) answer the host today. app_can() still decides, with
--     the boy as the person anchor, exactly as before: his family reaches
--     his row and no other, his school's staff with availability.read or
--     .declare at his side reach it, and nobody at the other school does.
--   * A fixture whose away side is not a SCRBRD school (away_school_id NULL)
--     has only the host's boys: a boy of any other school is refused.
--   * A fixture between two sides of ONE school (db/00 allows it: same
--     school, another team) anchors at the host side, as it always has. The
--     row says the school, not the team, and the school is the same.
--   * A row whose school is neither of the fixture's two now (its away side
--     re-resolved after the answer, SCRBRD-114 phase 3 note 11, which moves
--     no answer) anchors at nothing and nobody reads it through the app;
--     it fails closed rather than to the wrong school.
--
-- WHAT CHANGES.
--   + match_side_school(match, school), match_side_team(match, school)
--       the side of this fixture that the school is: the host's school and
--       team, or the visiting tenant's, or NULL. Pinned definers, STABLE;
--       scrbrd_app only (row policies are asked as the application).
--   + availability_side_school(match, player)   the boy's own school when
--       it is one of the fixture's two, else the host's (so the trigger
--       refuses him with its sentence, as before). What the route writes as
--       school_id. Pinned definer, STABLE; scrbrd_app only.
--   ~ availability_player_belongs() (db/08)   also refuses a school_id that
--       is not one of the fixture's two. Its sentence and errcode are
--       db/08's; it now pins its search_path. md5-guarded.
--   ~ availability_ask_again() (db/133)   a moved fixture's "please answer
--       again" notice is written at the side the answer is on and names the
--       other side as that side sees it; for a visiting boy it was written at
--       the host, where his family and coach could not read it. md5-guarded.
--   ~ the three policies on match_availability and the three on
--       match_availability_history   re-created with the side's anchor
--       (§3). The read, insert and update tests are otherwise word for word.
-- Two older db/99 assertions described db/39's anchor and are restated to
-- this rule, not loosened: the db/39 section now holds 18 of db/39's 21
-- policies to match_school() and names match_availability's three as
-- match_side_school() at the row's side; db/65's section reads the three
-- with this file's anchor.
-- No table, column, index, capability or role changes, and no row moves:
-- every stored answer is a host boy's (the route could write nothing else)
-- and reads exactly as it did.
--
-- THE GENERATOR. packages/policy/src/tables.mjs is the truth for these two
-- tables (viaSide()); services/api/rls/generate-rls.mjs keeps emitting db/39
-- and db/65's generated block as they shipped (SIDED_SINCE_39), and
-- rls.test.mjs holds §3 below to be exactly what sidedPolicies() emits for
-- this file. Edit tables.mjs, never §3 by hand: a later change is a new file.
--
-- WHO MAY CALL WHAT: the three new functions, scrbrd_app alone; never
-- PUBLIC, nor a managed host's anon, authenticated or service_role (db/157).
-- availability_player_belongs() keeps its owner and grants (CREATE OR
-- REPLACE).
--
-- TO PASTE: after db/133, db/65 and db/39 (the guard refuses without them), as the
-- schema owner (the file refuses any other role), as one run (the SQL
-- Editor's single run, or psql -1 -v ON_ERROR_STOP=1 -f). It takes the two
-- tables' locks for a moment to re-create their policies; a paste that waits
-- longer than ten seconds stops with lock_timeout, changes nothing, and is
-- simply run again. Safe at any time, match day included. Safe to paste
-- twice: each trigger function's body is checked by the md5 of its source,
-- whitespace folded, and must be the one it replaces (db/08's, db/133's) or
-- this file's own; each policy must read the
-- host anchor db/39 and db/65 gave it, or this file's own. Anything else
-- stops the paste and names it. SCHEMA FIRST: the API of the same PR writes
-- school_id through availability_side_school(), which the old schema does
-- not have; its start-up check on services/api/expected-migrations.json,
-- which lists 191, refuses to run ahead of it.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE
  h text;
  p record;
  f   text;
  -- each function: the md5 of the body it replaces, and of its own
  want CONSTANT jsonb := '{
    "availability_player_belongs()": ["e5ccae741f8a546353198c63d7e01cd0", "99c8844c1a3c4e95113859862b8330b0"],
    "availability_ask_again()":      ["5ce73544ba0a617e3816bf916a92007d", "cea781863bc5ac6b57b25dc6d2712ca5"]
  }';
BEGIN
  IF to_regclass('match_availability') IS NULL OR to_regclass('match_availability_history') IS NULL
     OR to_regprocedure('availability_player_belongs()') IS NULL
     OR to_regprocedure('availability_ask_again()') IS NULL OR to_regprocedure('fixture_side_label(uuid,text)') IS NULL
     OR to_regprocedure('match_school(uuid)') IS NULL OR to_regprocedure('match_team(uuid)') IS NULL
     OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/191 needs db/133 (a fixture''s status), db/65 (the answers replaced), db/39 (the fixture anchors) and db/08: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'match_availability'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/191: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR f IN SELECT key FROM jsonb_each(want) LOOP
    SELECT md5(regexp_replace(btrim(x.prosrc), '\s+', ' ', 'g')) INTO h FROM pg_proc x WHERE x.oid = to_regprocedure(f);
    IF h IS NULL OR h NOT IN (want->f->>0, want->f->>1) THEN
      RAISE EXCEPTION 'db/191: % is neither the body this file replaces nor its own (md5 of its folded source %); read what changed it before pasting', f, h;
    END IF;
  END LOOP;
  -- Each of the six policies reads the host anchor it shipped with (db/39,
  -- db/65), or the side's (this file's).
  FOR p IN SELECT t.tbl, k.kind, x.policyname, coalesce(x.qual, '') || ' ' || coalesce(x.with_check, '') AS body
             FROM unnest(ARRAY['match_availability', 'match_availability_history']) AS t(tbl)
            CROSS JOIN unnest(ARRAY['read', 'insert', 'update']) AS k(kind)
             LEFT JOIN pg_policies x ON x.schemaname = 'public' AND x.tablename = t.tbl
                                    AND x.policyname = t.tbl || '_' || k.kind LOOP
    IF p.policyname IS NULL THEN
      RAISE EXCEPTION 'db/191: policy %_% is missing; paste db/39 and db/65 first', p.tbl, p.kind;
    END IF;
    -- As pg_policies deparses them: the table's own columns, unqualified.
    IF NOT (p.body LIKE '%match_school(match_id)%' AND p.body LIKE '%match_team(match_id)%'
            AND p.body NOT LIKE '%match_side_%')
       AND NOT (p.body LIKE '%match_side_school(match_id, school_id)%' AND p.body LIKE '%match_side_team(match_id, school_id)%'
                AND p.body NOT LIKE '%match_school(%' AND p.body NOT LIKE '%match_team(%') THEN
      RAISE EXCEPTION 'db/191: policy % reads neither the host anchor db/39 and db/65 gave it nor this file''s; read what changed it before pasting', p.policyname;
    END IF;
  END LOOP;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · Which side of this fixture a school is
-- ══════════════════════════════════════════════════════════════════
-- The fixture's school and team for the side the school is on: the host's
-- when it is the host (a fixture between two sides of one school included),
-- the visiting tenant's when it is that, NULL for any other school, for a
-- NULL school and for no such fixture. NULL on an anchor narrows, so
-- app_can() refuses: a row at no side of the fixture is nobody's to read.
-- Definers for db/39's reason: a reader who holds availability.read but may
-- not read the match (a pupil's selfaccess holds no fixture.read) must still
-- get the anchor, and the anchor discloses nothing app_can() does not then
-- decide.
CREATE OR REPLACE FUNCTION match_side_school(p_match uuid, p_school uuid) RETURNS uuid AS $$
  SELECT CASE WHEN p_school = m.school_id THEN m.school_id
              WHEN p_school = m.away_school_id THEN m.away_school_id
         END
    FROM match m WHERE m.id = p_match
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION match_side_team(p_match uuid, p_school uuid) RETURNS text AS $$
  SELECT CASE WHEN p_school = m.school_id THEN m.team_code
              WHEN p_school = m.away_school_id THEN m.away_team_code
         END
    FROM match m WHERE m.id = p_match
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- What the route writes as a declaration's school_id: the boy's own school
-- when it is one of the fixture's two, else the host's, so that
-- availability_player_belongs() refuses him with its own sentence, as it
-- did before this file. A definer because the caller may read neither the
-- match nor the boy (a pupil answering for a side his team assignment cannot
-- see, db/39); it answers one of the fixture's own two schools and nothing
-- else, and the trigger and the policy then decide.
CREATE OR REPLACE FUNCTION availability_side_school(p_match uuid, p_player uuid) RETURNS uuid AS $$
  SELECT CASE WHEN p.school_id IS NOT NULL AND p.school_id IN (m.school_id, m.away_school_id) THEN p.school_id
              ELSE m.school_id
         END
    FROM match m LEFT JOIN player p ON p.id = p_player
   WHERE m.id = p_match
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  2 · A declaration is about a fixture the boy's own side plays
-- ══════════════════════════════════════════════════════════════════
/**
 * db/08's check, one condition wider in what it asks: the boy belongs to the
 * row's school (as before) AND the row's school is one of the fixture's two,
 * the host or the visiting tenant. Before this file the row's school was
 * always the host's, so the second half held by construction; now the route
 * writes the boy's own school, and without it a host coach could write an
 * answer for a third school's boy under the host's anchor. Same sentence,
 * same errcode (23514, which the route answers as `wrong_school`). Still a
 * definer, for db/08's reason: under the caller's row security a boy he
 * cannot read would come back NULL and be refused with a reason that is not
 * true.
 */
CREATE OR REPLACE FUNCTION availability_player_belongs() RETURNS trigger AS $$
DECLARE v_school uuid; v_home uuid; v_away uuid;
BEGIN
  SELECT school_id INTO v_school FROM player WHERE id = NEW.player_id;
  SELECT m.school_id, m.away_school_id INTO v_home, v_away FROM match m WHERE m.id = NEW.match_id;
  IF v_school IS DISTINCT FROM NEW.school_id
     OR NOT coalesce(NEW.school_id IN (v_home, v_away), false) THEN
    RAISE EXCEPTION 'that player is not at the school playing this fixture'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  2b · A moved fixture asks each side's families, at their own side
-- ══════════════════════════════════════════════════════════════════
-- db/133's availability_ask_again() (db/65's, with db/133's status branch),
-- word for word but for the lines marked db/191. Its "please answer again"
-- notice was written at the host's school and team and named the host's
-- opponent: for a visiting boy's answer, his family and his coach, who hold
-- availability.read at the away side only, could never read it, and it would
-- have called his own school his opponent. Now each notice is written at the
-- side the answer is on (match_side_school()/match_side_team() of the row's
-- school) and names the other side as that side sees it: the fixture's
-- opponent for the host's boys, as before; the host's own label
-- (fixture_side_label(), db/08) for the visitors'. Recipients, title, kind,
-- urgency and the capability are unchanged. The trigger itself is db/133's.
CREATE OR REPLACE FUNCTION availability_ask_again() RETURNS trigger AS $$
DECLARE
  a        match_availability%ROWTYPE;
  v_name   text;
  v_now    text := availability_fixture_words(NEW.starts_at, NEW.ground_id, NEW.format, NEW.overs);
  v_was    text;
  r        uuid;
  v_school uuid;  -- db/191: the side the answer is on
  v_team   text;
  v_versus text;
BEGIN
  -- db/133: postponed, called off, or back on (from either): the side is told.
  IF NEW.status IS DISTINCT FROM OLD.status
     AND (NEW.status IN ('postponed', 'abandoned') OR (OLD.status IN ('postponed', 'abandoned') AND NEW.status = 'scheduled')) THEN
    PERFORM fixture_status_notices(NEW.id, OLD.status, NEW.status);
  END IF;
  IF NEW.status <> 'scheduled' OR NEW.starts_at <= now() THEN RETURN NULL; END IF;
  FOR a IN SELECT * FROM match_availability WHERE match_id = NEW.id LOOP
    CONTINUE WHEN NOT availability_fixture_moved(a, NEW);
    -- db/191 {
    -- The notice goes to the side the answer is on, where its readers hold
    -- availability.read, and names the other side as that side sees it. An
    -- answer at neither side now (its away side re-resolved) is nobody's.
    v_school := match_side_school(NEW.id, a.school_id);
    v_team   := match_side_team(NEW.id, a.school_id);
    CONTINUE WHEN v_school IS NULL;
    v_versus := CASE WHEN v_school = NEW.school_id THEN NEW.opponent
                     ELSE coalesce(fixture_side_label(NEW.school_id, NEW.team_code), NEW.opponent) END;
    -- db/191 }
    SELECT full_name INTO v_name FROM player WHERE id = a.player_id;
    v_was := availability_fixture_words(a.fixture_starts_at, a.fixture_ground_id, a.fixture_format, a.fixture_overs);
    FOR r IN
      SELECT a.declared_by WHERE a.declared_by IS NOT NULL
      UNION
      SELECT ra.person_id
        FROM role_assignment ra
        JOIN assignment_subject s ON s.assignment_id = ra.id
       WHERE ra.role = 'guardian' AND ra.active
         AND (ra.valid_from  IS NULL OR ra.valid_from  <= sa_today())
         AND (ra.valid_until IS NULL OR ra.valid_until >  sa_today())
         AND s.player_id = a.player_id AND s.verification_state = 'verified'
         AND s.valid_from <= sa_today()
         AND (s.valid_until IS NULL OR s.valid_until > sa_today())
    LOOP
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id,
                                subject_person_id, recipient_id)
      VALUES (v_school, v_team,                                            -- db/191
              CASE WHEN v_team IS NULL THEN 'school' ELSE 'team' END,         -- db/191
              -- SG-9 (db/57): a private notice to a pupil must be the system's own.
              CASE WHEN person_is_pupil(r) THEN 'system' ELSE 'availability' END,
              'medium',
              'The fixture has changed: please answer again',
              v_name || '''s fixture v ' || v_versus || ' is now ' || v_now || '. '
                || 'The answer on record, ' || a.status || ', was for ' || v_was
                || '. Until it is given again he counts as not answered.',
              'availability.read', false, 'match', NEW.id, a.player_id, r);
    END LOOP;
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ══════════════════════════════════════════════════════════════════
--  3 · The policies, at the side the row is on
-- ══════════════════════════════════════════════════════════════════
-- Exactly what services/api/rls/generate-rls.mjs's sidedPolicies() emits
-- for this file from packages/policy/src/tables.mjs; rls.test.mjs holds it.
-- match_availability — read: availability.read · write: availability.declare
ALTER TABLE match_availability ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS match_availability_read   ON match_availability;
DROP POLICY IF EXISTS match_availability_insert ON match_availability;
DROP POLICY IF EXISTS match_availability_update ON match_availability;
DROP POLICY IF EXISTS match_availability_delete ON match_availability;

CREATE POLICY match_availability_read ON match_availability
  FOR SELECT USING (app_can('availability.read', (match_side_school(match_availability.match_id, match_availability.school_id)), (match_side_team(match_availability.match_id, match_availability.school_id)), match_availability.player_id, match_availability.match_id));

CREATE POLICY match_availability_insert ON match_availability
  FOR INSERT WITH CHECK (app_can('availability.declare', (match_side_school(match_availability.match_id, match_availability.school_id)), (match_side_team(match_availability.match_id, match_availability.school_id)), match_availability.player_id, match_availability.match_id));

CREATE POLICY match_availability_update ON match_availability
  FOR UPDATE USING (app_can('availability.declare', (match_side_school(match_availability.match_id, match_availability.school_id)), (match_side_team(match_availability.match_id, match_availability.school_id)), match_availability.player_id, match_availability.match_id))
           WITH CHECK (app_can('availability.declare', (match_side_school(match_availability.match_id, match_availability.school_id)), (match_side_team(match_availability.match_id, match_availability.school_id)), match_availability.player_id, match_availability.match_id));

-- match_availability_history — read: availability.read · write: availability.declare
ALTER TABLE match_availability_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS match_availability_history_read   ON match_availability_history;
DROP POLICY IF EXISTS match_availability_history_insert ON match_availability_history;
DROP POLICY IF EXISTS match_availability_history_update ON match_availability_history;
DROP POLICY IF EXISTS match_availability_history_delete ON match_availability_history;

CREATE POLICY match_availability_history_read ON match_availability_history
  FOR SELECT USING (app_can('availability.read', (match_side_school(match_availability_history.match_id, match_availability_history.school_id)), (match_side_team(match_availability_history.match_id, match_availability_history.school_id)), match_availability_history.player_id, match_availability_history.match_id));

CREATE POLICY match_availability_history_insert ON match_availability_history
  FOR INSERT WITH CHECK (app_can('availability.declare', (match_side_school(match_availability_history.match_id, match_availability_history.school_id)), (match_side_team(match_availability_history.match_id, match_availability_history.school_id)), match_availability_history.player_id, match_availability_history.match_id));

CREATE POLICY match_availability_history_update ON match_availability_history
  FOR UPDATE USING (app_can('availability.declare', (match_side_school(match_availability_history.match_id, match_availability_history.school_id)), (match_side_team(match_availability_history.match_id, match_availability_history.school_id)), match_availability_history.player_id, match_availability_history.match_id))
           WITH CHECK (app_can('availability.declare', (match_side_school(match_availability_history.match_id, match_availability_history.school_id)), (match_side_team(match_availability_history.match_id, match_availability_history.school_id)), match_availability_history.player_id, match_availability_history.match_id));


-- ══════════════════════════════════════════════════════════════════
--  4 · Who may call what
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE
  f text; r text;
  v_app text[] := ARRAY['match_side_school(uuid,uuid)', 'match_side_team(uuid,uuid)',
                        'availability_side_school(uuid,uuid)'];
BEGIN
  FOREACH f IN ARRAY v_app LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f::regprocedure);
  END LOOP;
  -- A managed host's API roles (db/157).
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      FOREACH f IN ARRAY v_app LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r);
      END LOOP;
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  5 · What this file promised, checked in the same paste
-- ══════════════════════════════════════════════════════════════════
-- The behaviour is asserted live in db/99 §167.
DO $check$
DECLARE f text; p record;
BEGIN
  FOREACH f IN ARRAY ARRAY['match_side_school(uuid,uuid)', 'match_side_team(uuid,uuid)',
                           'availability_side_school(uuid,uuid)', 'availability_player_belongs()',
                           'availability_ask_again()'] LOOP
    IF NOT coalesce((SELECT x.prosecdef AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(x.proconfig, '{}'))
                       FROM pg_proc x WHERE x.oid = to_regprocedure(f)), false) THEN
      RAISE EXCEPTION 'db/191: % is missing, not a definer, or does not pin its search_path', f;
    END IF;
    IF has_function_privilege('public', to_regprocedure(f), 'EXECUTE') THEN
      RAISE EXCEPTION 'db/191: PUBLIC may execute %', f;
    END IF;
  END LOOP;
  -- The six permissive policies (db/50's restrictive pad guard beside them is untouched).
  FOR p IN SELECT x.policyname, coalesce(x.qual, '') || ' ' || coalesce(x.with_check, '') AS body
             FROM pg_policies x
            WHERE x.schemaname = 'public' AND x.tablename IN ('match_availability', 'match_availability_history')
              AND x.permissive = 'PERMISSIVE' LOOP
    IF p.policyname NOT IN ('match_availability_read', 'match_availability_insert', 'match_availability_update',
                            'match_availability_history_read', 'match_availability_history_insert',
                            'match_availability_history_update')
       OR p.body NOT LIKE '%match_side_school(match_id, school_id)%' OR p.body NOT LIKE '%match_side_team(match_id, school_id)%'
       OR p.body LIKE '%match_school(%' OR p.body LIKE '%match_team(%' OR p.body LIKE '%FROM match %' THEN
      RAISE EXCEPTION 'db/191: policy % does not anchor at the row''s side alone', p.policyname;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_policies x WHERE x.schemaname = 'public' AND x.permissive = 'PERMISSIVE'
         AND x.tablename IN ('match_availability', 'match_availability_history')) <> 6 THEN
    RAISE EXCEPTION 'db/191: the two tables carry other than their six permissive policies';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'match_availability'::regclass
                    AND t.tgname = 'availability_belongs' AND t.tgenabled <> 'D') THEN
    RAISE EXCEPTION 'db/191: the belongs-to-the-fixture trigger is missing on match_availability';
  END IF;
END $check$;

RESET lock_timeout;
