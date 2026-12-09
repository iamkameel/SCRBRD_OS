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
--   ~ the three policies on match_availability and the three on
--       match_availability_history   re-created with the side's anchor
--       (§3). The read, insert and update tests are otherwise word for word.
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
-- TO PASTE: after db/65 and db/39 (the guard refuses without them), as the
-- schema owner (the file refuses any other role), as one run (the SQL
-- Editor's single run, or psql -1 -v ON_ERROR_STOP=1 -f). It takes the two
-- tables' locks for a moment to re-create their policies; a paste that waits
-- longer than ten seconds stops with lock_timeout, changes nothing, and is
-- simply run again. Safe at any time, match day included. Safe to paste
-- twice: the trigger's body is checked by the md5 of its source, whitespace
-- folded, and must be db/08's or this file's own; each policy must read the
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
  -- availability_player_belongs(): db/08's body, and this file's own.
  want CONSTANT text[] := ARRAY['e5ccae741f8a546353198c63d7e01cd0', '99c8844c1a3c4e95113859862b8330b0'];
BEGIN
  IF to_regclass('match_availability') IS NULL OR to_regclass('match_availability_history') IS NULL
     OR to_regprocedure('availability_player_belongs()') IS NULL
     OR to_regprocedure('match_school(uuid)') IS NULL OR to_regprocedure('match_team(uuid)') IS NULL
     OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/191 needs db/65 (the answers replaced), db/39 (the fixture anchors) and db/08: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'match_availability'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/191: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  SELECT md5(regexp_replace(btrim(f.prosrc), '\s+', ' ', 'g')) INTO h
    FROM pg_proc f WHERE f.oid = 'availability_player_belongs()'::regprocedure;
  IF h IS NULL OR h <> ALL (want) THEN
    RAISE EXCEPTION 'db/191: availability_player_belongs() is neither the body this file replaces nor its own (md5 of its folded source %); read what changed it before pasting', h;
  END IF;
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
                           'availability_side_school(uuid,uuid)', 'availability_player_belongs()'] LOOP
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
