-- ══════════════════════════════════════════════════════════════════
--  232 · Identity numbers sealed, and one boy never on the roster twice
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN, except that nothing here has a policy: the generator is given
-- no table of this file, on purpose (below). The design is
-- docs/design/IDENTITY_NUMBERS.md, approved whole by Kameel on 24 Dec 2026:
-- "Two boys with the same name should never have one joint record … governed by
-- the identity number."
--
-- THE NUMBER ARRIVES SEALED. The API encrypts it with a key this database never
-- holds, and makes a keyed one-way fingerprint of it for matching. Nothing here
-- can open one, and no function returns the sealed value or the fingerprint.
--
--   + player_identity_number  one row a child: his kind of document, its country,
--       the sealed value, the fingerprint, and the six digits that may be shown.
--       RLS on, no policy, no privilege: functions only, as family_register.
--   + identity_number_use     one row each time a number is compared or opened:
--       who, which child, why, what came of it. Never the number. Append-only.
--   + identity_number_put()     the office writes one, first or put right; the
--       same number on another boy at the school is refused, with who has it.
--   + identity_numbers_match()  the office asks who has these fingerprints.
--   + identity_number_lines()   what may be drawn of the numbers the caller may
--       read (player.identity.read): the office, and a guardian of her own child.
--   + identity_number_seen()    "document seen", the office's.
--   + identity_numbers_to_check(), identity_number_counts(), identity_number_holds()
--       the office's list, its counts, and two records side by side.
--   + identity_numbers_lapse()  a leaver's number goes 12 months after his
--       leaving day (Q6). Asked hourly by the API; it takes nothing from anyone else.
--   ~ player.id_number          the application may no longer write it. The
--       numbers in it are sealed by tools/identity-numbers.mjs; the column
--       is dropped by a later file.
--   ~ player.born               a date that disagrees with the one his sealed ID
--       number carries is refused, as db/172 refuses it of a plain one.
--   ~ player_same_boy_twice()   (db/223) two boys of one name and one birthday are
--       two when each has a number and the numbers differ.
--   ~ family_register_try(), family_register_claim()  (db/174) the seventh
--       condition: where the roster holds a number for the child, a parent is
--       linked at once only when she types the same one.
--   ~ player_id_number_change   (db/173) `how` may also be 'seen', 'migrated'
--       (a plain number sealed) or 'none' (no number given).
--
-- Needs db/230. Nothing here needs db/231. Safe to run twice.

SET lock_timeout = '5s';

DO $needs$
BEGIN
  IF to_regclass('player_id_number_change') IS NULL OR to_regprocedure('player_born_office(uuid)') IS NULL
     OR to_regclass('family_register') IS NULL OR to_regprocedure('player_name_key(text)') IS NULL OR to_regprocedure('ground_is_retired(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/232: db/173, db/174, db/223 or db/230 is missing; apply them first';
  END IF;
END $needs$;

-- ── 1 · The table ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS player_identity_number (
  player_id          uuid PRIMARY KEY REFERENCES player(id) ON DELETE CASCADE,
  school_id          uuid NOT NULL,
  kind               text NOT NULL CHECK (kind IN ('sa_id', 'passport', 'other', 'none')),
  country            text CHECK (country ~ '^[A-Z]{2}$'),
  sealed             bytea,
  key_id             text,
  fingerprint        bytea,
  fingerprint_key_id text,
  shown              text,
  carries_born       date,
  check_state        text NOT NULL CHECK (check_state IN ('passed', 'not_checkable', 'failed', 'disagrees', 'duplicate')),
  -- The boys entered under one number before there was a way to see it.
  same_as            uuid,
  given_by_kind      text NOT NULL CHECK (given_by_kind IN ('office', 'guardian', 'import', 'migration')),
  given_by           uuid,
  given_at           timestamptz NOT NULL DEFAULT now(),
  seen_by            uuid,
  seen_at            timestamptz,
  CONSTRAINT player_identity_number_whole CHECK (CASE WHEN kind = 'none'
    THEN num_nonnulls(country, sealed, key_id, fingerprint, fingerprint_key_id, shown, carries_born, same_as, seen_at) = 0
    ELSE num_nulls(country, sealed, key_id) = 0 AND length(sealed) > 29 END),
  -- The first six of an SA ID, and nothing of any other document (Q1).
  CONSTRAINT player_identity_number_shown CHECK (CASE WHEN kind = 'sa_id' THEN coalesce(shown ~ '^[0-9]{6}$', false) AND country = 'ZA'
    ELSE shown IS NULL AND carries_born IS NULL END),
  -- One in doubt matches nothing.
  CONSTRAINT player_identity_number_matched CHECK (
    (fingerprint IS NULL) = (fingerprint_key_id IS NULL) AND (fingerprint IS NULL OR length(fingerprint) = 32)
    AND (kind = 'none' OR (fingerprint IS NOT NULL) = (check_state IN ('passed', 'not_checkable')))),
  CONSTRAINT player_identity_number_twins CHECK (check_state <> 'duplicate' OR same_as IS NOT NULL)
);
COMMENT ON TABLE player_identity_number IS
  'db/232: a child''s identity number, sealed by the API with a key the database never holds. Functions only: no policy and no privilege. docs/design/IDENTITY_NUMBERS.md';
-- One number is one boy at a school, whoever writes the row.
CREATE UNIQUE INDEX IF NOT EXISTS player_identity_number_one_boy ON player_identity_number (school_id, fingerprint) WHERE fingerprint IS NOT NULL;
CREATE INDEX IF NOT EXISTS player_identity_number_twin ON player_identity_number (same_as) WHERE same_as IS NOT NULL;
ALTER TABLE player_identity_number ENABLE ROW LEVEL SECURITY;

-- ── 2 · Its use log ────────────────────────────────────────────────
-- No foreign keys, as account_address_change: a row outlives whom it names.
CREATE TABLE IF NOT EXISTS identity_number_use (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  by_id      uuid,
  by_name    text,
  school_id  uuid,
  player_id  uuid,
  why        text NOT NULL CHECK (why IN ('family_list', 'add_player', 'import', 'profile', 'access_request', 'rotation', 'sealing')),
  result     text NOT NULL CHECK (result IN ('match', 'differs', 'none', 'opened', 'not_opened')),
  -- How many were compared, where one row answers for several that matched nobody.
  tried      integer NOT NULL DEFAULT 1 CHECK (tried > 0)
);
COMMENT ON TABLE identity_number_use IS
  'db/232: each time an identity number was compared or opened. Never the number, its fingerprint or what was typed. Append-only.';
CREATE INDEX IF NOT EXISTS identity_number_use_player ON identity_number_use (player_id, at);
CREATE INDEX IF NOT EXISTS identity_number_use_school ON identity_number_use (school_id, at);
ALTER TABLE identity_number_use ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION identity_number_use_kept() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'identity_number_use is append-only (db/232)' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER identity_number_use_kept BEFORE UPDATE OR DELETE ON identity_number_use
  FOR EACH ROW EXECUTE FUNCTION identity_number_use_kept();
CREATE OR REPLACE TRIGGER identity_number_use_whole BEFORE TRUNCATE ON identity_number_use
  FOR EACH STATEMENT EXECUTE FUNCTION identity_number_use_kept();
ALTER TABLE identity_number_use ENABLE ALWAYS TRIGGER identity_number_use_kept;
ALTER TABLE identity_number_use ENABLE ALWAYS TRIGGER identity_number_use_whole;

CREATE OR REPLACE FUNCTION identity_number_used(p_school uuid, p_player uuid, p_why text, p_result text, p_tried integer DEFAULT 1) RETURNS void AS $$
  INSERT INTO identity_number_use (by_id, by_name, school_id, player_id, why, result, tried)
  VALUES (app_user_id(), CASE WHEN app_user_id() IS NOT NULL THEN audit_person_label(app_user_id()) END, p_school, p_player, p_why, p_result, p_tried)
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · The record of who wrote one (db/173's) ─────────────────────
ALTER TABLE player_id_number_change DROP CONSTRAINT IF EXISTS player_id_number_change_how;
ALTER TABLE player_id_number_change ADD CONSTRAINT player_id_number_change_how
  CHECK (how IN ('first', 'changed', 'removed', 'seen', 'migrated', 'none'));

-- db/173's own trigger still records what is written to the plain column, but
-- not its emptying by a door that has just recorded the change itself.
DO $record$
DECLARE v text;
BEGIN
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO v FROM pg_proc p WHERE p.oid = 'player_id_number_record()'::regprocedure;
  IF v NOT IN ('2e9ec4fa528bd421b8fb432773c504b9', '170c3ba2fdd201aeaab8e7ef63876a23') THEN
    RAISE EXCEPTION 'db/232: player_id_number_record() is neither db/173''s nor this file''s (%); look before replacing it', v;
  END IF;
END $record$;
CREATE OR REPLACE FUNCTION player_id_number_record() RETURNS trigger AS $$
DECLARE v_me uuid := app_user_id(); v_how text;
BEGIN
  IF current_setting('app.id_number_moving', true) = 'on' THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.id_number IS NULL THEN RETURN NULL; END IF;
    v_how := 'first';
  ELSE
    IF NEW.id_number IS NOT DISTINCT FROM OLD.id_number THEN RETURN NULL; END IF;
    v_how := CASE WHEN OLD.id_number IS NULL THEN 'first' WHEN NEW.id_number IS NULL THEN 'removed' ELSE 'changed' END;
  END IF;
  INSERT INTO player_id_number_change (player_id, school_id, how, by_id, by_name, by_office)
  VALUES (NEW.id, NEW.school_id, v_how, v_me, CASE WHEN v_me IS NOT NULL THEN audit_person_label(v_me) END,
          v_me IS NOT NULL AND coalesce(player_born_office(NEW.school_id), false));
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION identity_number_written(p_player uuid, p_school uuid, p_how text) RETURNS void AS $$
  INSERT INTO player_id_number_change (player_id, school_id, how, by_id, by_name, by_office)
  VALUES (p_player, p_school, p_how, app_user_id(), CASE WHEN app_user_id() IS NOT NULL THEN audit_person_label(app_user_id()) END,
          app_user_id() IS NOT NULL AND coalesce(player_born_office(p_school), false))
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · What the roster itself refuses ─────────────────────────────
-- Fires after db/172's own trigger on the same columns (its name sorts later),
-- so every refusal there is still said first and in its own words.
CREATE OR REPLACE FUNCTION player_number_rules() RETURNS trigger AS $$
BEGIN
  -- The owner's own write, nobody signed in, is let through, as db/172 does.
  IF session_user <> 'scrbrd_app' AND app_user_id() IS NULL THEN RETURN NEW; END IF;
  IF NEW.id_number IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.id_number IS DISTINCT FROM OLD.id_number) THEN
    RAISE EXCEPTION 'id_number_is_sealed' USING ERRCODE = 'check_violation',
      HINT = 'An identity number is written through identity_number_put(), sealed.';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.born IS DISTINCT FROM OLD.born
     AND EXISTS (SELECT 1 FROM player_identity_number n WHERE n.player_id = NEW.id AND n.carries_born <> NEW.born) THEN
    RAISE EXCEPTION 'id_number_disagrees_with_date_of_birth' USING ERRCODE = 'check_violation',
      HINT = 'The ID number carries a different date of birth to the one given.';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER player_born_agrees_with_id_sealed BEFORE INSERT OR UPDATE OF born, id_number ON player
  FOR EACH ROW EXECUTE FUNCTION player_number_rules();

-- ── 5 · The office writes one ──────────────────────────────────────
-- p_mode: 'first'   refused where a number is on file already
--         'replace' puts right the one that is (the office's, on his profile)
--         'same'    the API found it the same as the plain one on file: sealed
-- Answers ok, or why not; for number_twice, who has it.
CREATE OR REPLACE FUNCTION identity_number_put(p_player uuid, p_kind text, p_country text, p_sealed bytea, p_key_id text,
    p_fingerprint bytea, p_fingerprint_key_id text, p_shown text, p_carries_born date, p_mode text, p_given text)
RETURNS TABLE (ok boolean, reason text, twin_id uuid, twin_name text, twin_team text, twin_left boolean) AS $$
#variable_conflict use_column
DECLARE
  p     record;
  cur   player_identity_number%ROWTYPE;
  v_had boolean; v_how text; v_twin uuid;
BEGIN
  SELECT x.id, x.school_id, x.born, x.id_number INTO p FROM player x WHERE x.id = p_player FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(player_born_office(p.school_id), false) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid, NULL::text, NULL::text, NULL::boolean; RETURN;
  END IF;
  IF p_mode NOT IN ('first', 'replace', 'same') OR p_given NOT IN ('office', 'import') OR p_kind IS NULL THEN
    RAISE EXCEPTION 'identity_number_put: mode or giver' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO cur FROM player_identity_number n WHERE n.player_id = p_player FOR UPDATE;
  v_had := (cur.player_id IS NOT NULL AND cur.kind <> 'none') OR p.id_number IS NOT NULL;

  IF p_kind = 'none' THEN
    IF cur.kind = 'none' THEN RETURN QUERY SELECT true, 'unchanged'::text, NULL::uuid, NULL::text, NULL::text, NULL::boolean; RETURN; END IF;
    IF v_had AND p_mode <> 'replace' THEN RETURN QUERY SELECT false, 'number_on_file'::text, NULL::uuid, NULL::text, NULL::text, NULL::boolean; RETURN; END IF;
    DELETE FROM player_identity_number n WHERE n.player_id = p_player;
    INSERT INTO player_identity_number (player_id, school_id, kind, check_state, given_by_kind, given_by)
    VALUES (p_player, p.school_id, 'none', 'not_checkable', p_given, app_user_id());
    v_how := CASE WHEN v_had THEN 'removed' ELSE 'none' END;
  ELSE
    -- A key pasted wrong under an old id, or another matching key: nothing is
    -- written under it, because nothing here could be matched with it.
    IF EXISTS (SELECT 1 FROM player_identity_number n WHERE n.key_id <> p_key_id AND split_part(n.key_id, '.', 1) = split_part(p_key_id, '.', 1))
       OR EXISTS (SELECT 1 FROM player_identity_number n WHERE n.fingerprint_key_id <> p_fingerprint_key_id) THEN
      RETURN QUERY SELECT false, 'key_wrong'::text, NULL::uuid, NULL::text, NULL::text, NULL::boolean; RETURN;
    END IF;
    IF p_carries_born IS NOT NULL AND p.born IS NULL THEN
      RETURN QUERY SELECT false, 'date_of_birth_required'::text, NULL::uuid, NULL::text, NULL::text, NULL::boolean; RETURN;
    END IF;
    IF p_carries_born <> p.born THEN
      RETURN QUERY SELECT false, 'id_number_disagrees_with_date_of_birth'::text, NULL::uuid, NULL::text, NULL::text, NULL::boolean; RETURN;
    END IF;
    -- Two of the office at once: the second waits, then sees the first.
    PERFORM pg_advisory_xact_lock(hashtextextended('identity-number|' || p.school_id::text, 232));
    SELECT n.player_id INTO v_twin FROM player_identity_number n
     WHERE n.school_id = p.school_id AND n.fingerprint = p_fingerprint AND n.player_id <> p_player;
    IF v_twin IS NOT NULL THEN
      PERFORM identity_number_used(p.school_id, v_twin, CASE p_given WHEN 'import' THEN 'import' ELSE 'profile' END, 'match');
      RETURN QUERY SELECT false, 'number_twice'::text, o.id, o.full_name, o.team_code, player_departed_now(o.id) FROM player o WHERE o.id = v_twin; RETURN;
    END IF;
    PERFORM identity_number_used(p.school_id, p_player, CASE p_given WHEN 'import' THEN 'import' ELSE 'profile' END,
      CASE WHEN cur.fingerprint = p_fingerprint THEN 'match' WHEN cur.fingerprint IS NOT NULL THEN 'differs' ELSE 'none' END);
    IF cur.fingerprint = p_fingerprint THEN
      RETURN QUERY SELECT true, 'unchanged'::text, NULL::uuid, NULL::text, NULL::text, NULL::boolean; RETURN;
    END IF;
    IF v_had AND p_mode = 'first' OR (p_mode = 'same' AND cur.kind <> 'none') THEN
      RETURN QUERY SELECT false, 'number_on_file'::text, NULL::uuid, NULL::text, NULL::text, NULL::boolean; RETURN;
    END IF;
    DELETE FROM player_identity_number n WHERE n.player_id = p_player;
    INSERT INTO player_identity_number (player_id, school_id, kind, country, sealed, key_id, fingerprint, fingerprint_key_id, shown,
                                        carries_born, same_as, check_state, given_by_kind, given_by)
    VALUES (p_player, p.school_id, p_kind, p_country, p_sealed, p_key_id, p_fingerprint, p_fingerprint_key_id, p_shown,
            p_carries_born,
            -- Said to be his of two records under one number: the other still reads beside it.
            CASE WHEN cur.shown = p_shown THEN cur.same_as END,
            CASE p_kind WHEN 'sa_id' THEN 'passed' ELSE 'not_checkable' END, p_given, app_user_id());
    v_how := CASE WHEN p_mode = 'same' THEN 'migrated' WHEN v_had THEN 'changed' ELSE 'first' END;
  END IF;
  -- The plain one it replaces goes with it; the same one waits for the drop.
  IF p.id_number IS NOT NULL AND p_mode = 'replace' THEN
    PERFORM set_config('app.id_number_moving', 'on', true);
    UPDATE player x SET id_number = NULL WHERE x.id = p_player;
    PERFORM set_config('app.id_number_moving', '', true);
  END IF;
  PERFORM identity_number_written(p_player, p.school_id, v_how);
  RETURN QUERY SELECT true, v_how, NULL::uuid, NULL::text, NULL::text, NULL::boolean;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 6 · Who has these numbers? ─────────────────────────────────────
-- The office's question at Add a player and the import, by fingerprint, before
-- anything is written. n is the place in the list it was asked with.
CREATE OR REPLACE FUNCTION identity_numbers_match(p_school uuid, p_fingerprints bytea[], p_fingerprint_key_id text, p_why text)
RETURNS TABLE (n integer, player_id uuid, full_name text, team_code text, has_left boolean) AS $$
#variable_conflict use_column
DECLARE v_hits integer;
BEGIN
  IF NOT coalesce(player_born_office(p_school), false) THEN RAISE EXCEPTION 'not_permitted' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_why IS NULL OR p_why NOT IN ('add_player', 'import', 'profile') OR coalesce(cardinality(p_fingerprints), 0) = 0 THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM player_identity_number x WHERE x.fingerprint_key_id <> p_fingerprint_key_id) THEN
    RAISE EXCEPTION 'identity_key_wrong' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY
    SELECT a.i::integer, p.id, p.full_name, p.team_code, player_departed_now(p.id)
      FROM unnest(p_fingerprints) WITH ORDINALITY a(f, i)
      JOIN player_identity_number x ON x.school_id = p_school AND x.fingerprint = a.f
      JOIN player p ON p.id = x.player_id
     ORDER BY a.i;
  GET DIAGNOSTICS v_hits = ROW_COUNT;
  PERFORM identity_number_used(p_school, x.player_id, p_why, 'match')
     FROM player_identity_number x WHERE x.school_id = p_school AND x.fingerprint = ANY (p_fingerprints);
  IF cardinality(p_fingerprints) > v_hits THEN
    PERFORM identity_number_used(p_school, NULL, p_why, 'none', cardinality(p_fingerprints) - v_hits);
  END IF;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Of these boys, the ones with a number of this kind and country on record and
-- not in doubt: two of one name who each have one are two boys, and nobody need
-- be asked. A passport beside an ID number proves nothing.
CREATE OR REPLACE FUNCTION identity_numbers_known(p_players uuid[], p_kind text, p_country text) RETURNS SETOF uuid AS $$
  SELECT x.player_id FROM player_identity_number x
   WHERE x.player_id = ANY (p_players) AND x.fingerprint IS NOT NULL AND x.kind = p_kind AND x.country = p_country AND player_born_office(x.school_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 7 · What may be read of one ────────────────────────────────────
-- For every boy whose number the caller may read (player.identity.read: the
-- office, and a guardian of her own child). `doubt` is the office's alone.
CREATE OR REPLACE FUNCTION identity_number_lines()
RETURNS TABLE (player_id uuid, kind text, country text, shown text, given_by_kind text, given_at timestamptz, seen_at timestamptz, doubt text) AS $$
  SELECT x.player_id, x.kind, x.country, x.shown, x.given_by_kind, x.given_at, x.seen_at,
         CASE WHEN x.check_state NOT IN ('passed', 'not_checkable') AND player_born_office(x.school_id) THEN x.check_state END
    FROM player_identity_number x JOIN player p ON p.id = x.player_id
   WHERE app_can('player.identity.read', p.school_id, p.team_code, p.id, NULL::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- "Document seen": the office has held the paper. Said once.
CREATE OR REPLACE FUNCTION identity_number_seen(p_player uuid) RETURNS TABLE (ok boolean, reason text) AS $$
#variable_conflict use_column
DECLARE x player_identity_number%ROWTYPE;
BEGIN
  SELECT * INTO x FROM player_identity_number n WHERE n.player_id = p_player FOR UPDATE;
  IF NOT coalesce(player_born_office((SELECT p.school_id FROM player p WHERE p.id = p_player)), false) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  IF x.player_id IS NULL OR x.kind = 'none' THEN RETURN QUERY SELECT false, 'no_number'::text; RETURN; END IF;
  IF x.check_state NOT IN ('passed', 'not_checkable') THEN RETURN QUERY SELECT false, 'number_in_doubt'::text; RETURN; END IF;
  IF x.seen_at IS NOT NULL THEN RETURN QUERY SELECT true, 'unchanged'::text; RETURN; END IF;
  UPDATE player_identity_number n SET seen_by = app_user_id(), seen_at = now() WHERE n.player_id = p_player;
  PERFORM identity_number_written(p_player, x.school_id, 'seen');
  RETURN QUERY SELECT true, 'seen'::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- "Numbers to check with the family": the ones the move found in doubt.
CREATE OR REPLACE FUNCTION identity_numbers_to_check(p_school uuid)
RETURNS TABLE (player_id uuid, full_name text, team_code text, has_left boolean, shown text, why text, same_as uuid[]) AS $$
  SELECT x.player_id, p.full_name, p.team_code, player_departed_now(p.id), x.shown, x.check_state,
         (SELECT array_agg(o.player_id ORDER BY o.player_id) FROM player_identity_number o WHERE o.same_as = x.same_as AND o.player_id <> x.player_id)
    FROM player_identity_number x JOIN player p ON p.id = x.player_id
   WHERE x.school_id = p_school AND x.check_state IN ('failed', 'disagrees', 'duplicate') AND player_born_office(p_school)
   ORDER BY x.check_state, x.same_as, p.full_name, p.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION identity_number_counts(p_school uuid)
RETURNS TABLE (boys integer, on_record integer, none_given integer, no_number integer) AS $$
  SELECT count(*)::integer,
         count(*) FILTER (WHERE x.kind <> 'none' OR (p.id_number IS NOT NULL AND x.kind IS NULL))::integer,
         count(*) FILTER (WHERE x.kind = 'none')::integer,
         count(*) FILTER (WHERE x.kind IS NULL AND p.id_number IS NULL)::integer
    FROM player p LEFT JOIN player_identity_number x ON x.player_id = p.id
   WHERE p.school_id = p_school AND player_born_office(p_school) AND NOT player_departed_now(p.id)
  HAVING player_born_office(p_school)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- What one record holds, for two to be read side by side. Counts, and nothing
-- of his health, his conduct or a concern.
CREATE OR REPLACE FUNCTION identity_number_holds(p_player uuid) RETURNS jsonb AS $$
  SELECT jsonb_build_object('playerId', p.id, 'fullName', p.full_name, 'teamCode', p.team_code, 'squadNo', p.squad_no,
           'born', to_char(p.born, 'YYYY-MM-DD'), 'addedOn', to_char(sa_date(p.created_at), 'YYYY-MM-DD'), 'left', player_departed_now(p.id),
           'account', EXISTS (SELECT 1 FROM app_user u WHERE u.player_id = p.id),
           'guardians', (SELECT count(DISTINCT a.person_id) FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
                          WHERE g.player_id = p.id AND a.role = 'guardian' AND a.active AND g.verification_state IN ('pending', 'verified')),
           'matches', (SELECT count(DISTINCT s.match_id) FROM match_squad s WHERE s.player_id = p.id),
           'ballsFaced', (SELECT count(*) FROM ball_event b WHERE b.striker_id = p.id),
           'ballsBowled', (SELECT count(*) FROM ball_event b WHERE b.bowler_id = p.id),
           'practices', (SELECT count(*) FROM training_attendance t WHERE t.player_id = p.id))
    FROM player p WHERE p.id = p_player AND player_born_office(p.school_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 8 · Twelve months after he left ────────────────────────────────
-- Q6. Takes only what the rule says, whoever asks, so the hourly sweep may.
CREATE OR REPLACE FUNCTION identity_numbers_lapse() RETURNS integer AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT x.player_id, x.school_id FROM player_identity_number x
            WHERE player_departed_now(x.player_id)
              AND (SELECT max(d.left_on) FROM player_departure d WHERE d.player_id = x.player_id AND d.returned_on IS NULL) + interval '12 months' <= sa_today()
              FOR UPDATE OF x SKIP LOCKED LOOP
    DELETE FROM player_identity_number x WHERE x.player_id = r.player_id;
    PERFORM set_config('app.id_number_moving', 'on', true);
    UPDATE player p SET id_number = NULL WHERE p.id = r.player_id AND p.id_number IS NOT NULL;
    PERFORM set_config('app.id_number_moving', '', true);
    PERFORM identity_number_written(r.player_id, r.school_id, 'removed');
    n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 9 · Two boys of one name and one birthday (db/223) ─────────────
-- The API has asked who has the new boy's number, and nobody has. It says so
-- for this one insert (app.new_boy_number); the number itself is written in the
-- same transaction or the insert goes with it.
DO $twins$
DECLARE v text; v_def text;
BEGIN
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')), pg_get_functiondef(p.oid) INTO v, v_def FROM pg_proc p WHERE p.oid = 'player_same_boy_twice()'::regprocedure;
  IF v = 'd244542d6637f431262f6969c433fda1' THEN RETURN; END IF;
  IF v <> '3e683185fa0e796c79ae574a53cdde20' THEN RAISE EXCEPTION 'db/232: player_same_boy_twice() is neither db/223''s nor this file''s (%)', v; END IF;
  v_def := replace(v_def, 'AND o.born = NEW.born) THEN',
    'AND o.born = NEW.born' || E'\n                -- db/232: he has a number, and so does the new boy, of one kind, and they are not the same.'
    || E'\n                AND NOT (TG_OP = ''INSERT'' AND current_setting(''app.new_boy_number'', true) <> '''' AND coalesce(player_born_office(NEW.school_id), false)'
    || E'\n                         AND EXISTS (SELECT 1 FROM player_identity_number n WHERE n.player_id = o.id AND n.fingerprint IS NOT NULL AND n.kind || '' '' || n.country = current_setting(''app.new_boy_number'', true)))) THEN');
  EXECUTE v_def;
  IF strpos(v_def, 'app.new_boy_number') = 0 THEN RAISE EXCEPTION 'db/232: player_same_boy_twice() was not changed'; END IF;
END $twins$;

-- ── 10 · The family list's seventh condition (db/174) ──────────────
ALTER TABLE family_register DROP CONSTRAINT IF EXISTS family_register_outcome_reason_check;
ALTER TABLE family_register ADD CONSTRAINT family_register_outcome_reason_check CHECK (outcome_reason IN
  ('details_disagree', 'uploader_authority_lapsed', 'not_switched_on', 'has_account', 'refused', 'office_only', 'number_not_given', 'number_unsure'));

-- The number she typed against the one on record for this child, by fingerprint:
-- none        none on record: the six conditions decide, as they did
-- match       the same
-- differs     another
-- not_given   one is on record and she typed none
-- unsure      one is on record that can't be compared
CREATE OR REPLACE FUNCTION family_register_number(p_player uuid, p_fingerprint bytea, p_fingerprint_key_id text) RETURNS text AS $$
DECLARE x player_identity_number%ROWTYPE; v text;
BEGIN
  SELECT * INTO x FROM player_identity_number n WHERE n.player_id = p_player;
  IF NOT FOUND OR x.kind = 'none' THEN RETURN 'none'; END IF;
  IF p_fingerprint IS NULL AND p_fingerprint_key_id IS NULL THEN RETURN 'not_given'; END IF;
  IF p_fingerprint IS NULL OR x.fingerprint IS NULL OR x.fingerprint_key_id IS DISTINCT FROM p_fingerprint_key_id THEN RETURN 'unsure'; END IF;
  v := CASE WHEN x.fingerprint = p_fingerprint THEN 'match' ELSE 'differs' END;
  PERFORM identity_number_used(x.school_id, p_player, 'family_list', v);
  RETURN v;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE TEMP TABLE _db232_edit (fn text, old text, new text, n integer) ON COMMIT PRESERVE ROWS;
INSERT INTO _db232_edit VALUES
  ('try', 'p_request uuid)', 'p_request uuid, p_fingerprint bytea DEFAULT NULL, p_fingerprint_key_id text DEFAULT NULL)', 1),
  ('try', '  v_any    boolean := false;', E'  v_any    boolean := false;\n  v_number text; v_best integer := 0; v_rank integer;', 2),
  ('try', '    IF NOT v_found AND g.kind = p_kind AND g.player_id IS NOT NULL AND g.born IS NOT NULL AND g.born = p_born THEN
      v_found := true;',
          '    IF g.kind = p_kind AND g.player_id IS NOT NULL AND g.born IS NOT NULL AND g.born = p_born THEN
      -- 7 · A parent''s typed number, where one is on record (db/232). A pupil is
      -- never asked for his own. Of two children of one birthday, the one whose
      -- number it is; one whose number it is not is no match at all.
      v_number := CASE WHEN p_kind = ''guardian'' THEN family_register_number(g.player_id, p_fingerprint, p_fingerprint_key_id) ELSE ''none'' END;
      v_rank := coalesce(array_position(ARRAY[''unsure'', ''not_given'', ''none'', ''match''], v_number), 0);
      IF v_rank <= v_best THEN CONTINUE; END IF;
      v_best := v_rank; v_found := true;', 3),
  ('try', '  -- Q1: the school''s own yes.', '  -- db/232: a number is on record, and hers did not come or can''t be compared.
  ELSIF v_best = 2 THEN
    v_why := ''number_not_given'';
  ELSIF v_best = 1 THEN
    v_why := ''number_unsure'';
  -- Q1: the school''s own yes.', 4),
  ('claim', 'p_born date)', 'p_born date, p_fingerprint bytea DEFAULT NULL, p_fingerprint_key_id text DEFAULT NULL)', 1),
  ('claim', 'v_kind, p_born, p_request)', 'v_kind, p_born, p_request, p_fingerprint, p_fingerprint_key_id)', 2);
DO $family$
DECLARE h record; e record; v text; v_def text; v_new oid;
BEGIN
  FOR h IN SELECT * FROM (VALUES
      ('try', 'family_register_try(uuid,uuid,text,date,uuid)', 'family_register_try(uuid,uuid,text,date,uuid,bytea,text)', 'c237441612af6909c259ac54fcb4dd78', '16e589eea703de67a479016858618f1b'),
      ('claim', 'family_register_claim(uuid,date)', 'family_register_claim(uuid,date,bytea,text)', 'a863067baec0118097175d9e54f3b620', '70375c034e903bf9d218c463810493ca')) t(k, was, becomes, theirs, mine) LOOP
    v_new := to_regprocedure(h.becomes);
    IF v_new IS NOT NULL THEN
      SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO v FROM pg_proc p WHERE p.oid = v_new;
      IF v <> h.mine THEN RAISE EXCEPTION 'db/232: % is not this file''s (%)', h.becomes, v; END IF;
      CONTINUE;
    END IF;
    SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')), pg_get_functiondef(p.oid) INTO v, v_def FROM pg_proc p WHERE p.oid = to_regprocedure(h.was);
    IF v IS DISTINCT FROM h.theirs THEN RAISE EXCEPTION 'db/232: % is not the body this file was written against (%)', h.was, v; END IF;
    FOR e IN SELECT * FROM _db232_edit x WHERE x.fn = h.k ORDER BY x.n LOOP
      IF (length(v_def) - length(replace(v_def, e.old, ''))) / length(e.old) <> 1 THEN RAISE EXCEPTION 'db/232: % edit % does not fit once', h.k, e.n; END IF;
      v_def := replace(v_def, e.old, e.new);
    END LOOP;
    EXECUTE format('DROP FUNCTION %s', h.was);
    EXECUTE v_def;
  END LOOP;
END $family$;
DROP TABLE _db232_edit;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['identity_number_put(uuid,text,text,bytea,text,bytea,text,text,date,text,text)', 'identity_numbers_match(uuid,bytea[],text,text)',
    'identity_numbers_known(uuid[],text,text)', 'identity_number_lines()', 'identity_number_seen(uuid)', 'identity_numbers_to_check(uuid)',
    'identity_number_counts(uuid)', 'identity_number_holds(uuid)', 'identity_numbers_lapse()', 'family_register_claim(uuid,date,bytea,text)'];
  own constant text[] := ARRAY['identity_number_use_kept()', 'identity_number_used(uuid,uuid,text,text,integer)', 'identity_number_written(uuid,uuid,text)',
    'player_id_number_record()', 'player_number_rules()', 'family_register_number(uuid,bytea,text)', 'family_register_try(uuid,uuid,text,date,uuid,bytea,text)'];
BEGIN
  FOREACH f IN ARRAY app || own LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    IF f = ANY (app) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (f = ANY (app) AND a.grantee = 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/232: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['player_identity_number', 'identity_number_use'] LOOP
    FOREACH r IN ARRAY ARRAY['public', 'scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
      IF r = 'public' OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON %I FROM %s', f, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = f::regclass AND a.grantee <> c.relowner)
       OR EXISTS (SELECT 1 FROM pg_attribute t WHERE t.attrelid = f::regclass AND t.attacl IS NOT NULL) THEN
      RAISE EXCEPTION 'db/232: somebody else may read or write %', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
