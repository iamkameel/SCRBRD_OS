-- ══════════════════════════════════════════════════════════════════
--  268 · A boy's fitness tests
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. SCRBRD-110 §5 and §6, phase 4, for the tests alone. db/256 is
-- unused: there is no such file.
--
-- WHO SEES THEM. The boy, and his parent on a live, verified link, always
-- (Kameel, 31 Dec 2026: "a boy and his parent see his own fitness results"; newer
-- than §5, and it wins). The physio, the fitness coach, the director of sport and
-- his own side's coaches, while a health yes stands. Nobody else, and nobody in a
-- support session. The family reads by being his family: `guardian` is given no
-- capability here, and no role is given anything.
-- WHO WRITES THEM. The physio and the fitness coach (fitness.test.write), by the
-- two doors below and no other way, for a boy whose yes stands and who is fit.
--
--   + the switch `fitness_tests`    off, until the platform opens it for a school
--   + capacity_test_kind            the ten tests, and no others
--   + capacity_test                 one result a boy, a test, a side of the body and
--                                   a day; a corrected one is ended, not changed
--   + fitness_yes(player)           a health yes stands for him
--   + fitness_reads(player)         may the caller see his results? about the caller only
--   + fitness_ids(player)           his records, where two are one boy, to such a reader
--   + fitness_here(player)          what his page says around the results
--   + fitness_sheet(…)              a side on one day, for whoever records
--   + fitness_test_record(…)        one result
--   + fitness_test_correct(…)       put one right, or take it back
--
-- NOTHING ELSE MOVES. A result writes no notice and no row of selection,
-- availability, injury, rating or form, and none of those reads this table.
--
-- KEPT FOR AS LONG AS THE OTHER HEALTH RECORDS. health_retention_due() (db/60)
-- gives a boy's day: twelve months after the last live yes, once he has left.
-- The deleting is health_records_purge()'s, which is not built yet for any health
-- table; capacity_test is one of the tables it names (SCRBRD-110 §7, phase 6).
--
-- TWO RECORDS JOINED (db/236). Nothing is moved. Staff read both as one boy; a
-- no on either record stands until a yes is given after it. His family reads the
-- record it is linked to, as it does everywhere until JOINING slice 2.
--
-- TO PASTE: after db/267, as the schema owner, as ONE TRANSACTION. Safe to
-- paste twice. Its proof is db/99 §247.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('player_kept(uuid)') IS NULL OR to_regprocedure('health_consent_live(uuid)') IS NULL OR to_regclass('pupil_google') IS NULL THEN
    RAISE EXCEPTION 'db/268 needs db/267: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/268: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · The switch ─────────────────────────────────────────────────
INSERT INTO feature_flag (key, kind, label, enabled, reason) VALUES
  ('fitness_tests', 'feature', 'Fitness tests', false,
   'The physio or the fitness coach records a boy''s fitness tests, and he, his parent and his own staff see them. OFF until the platform grants it for a school.')
ON CONFLICT (key) DO NOTHING;

-- ── 2 · The ten tests ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS capacity_test_kind (
  code          text PRIMARY KEY CHECK (code ~ '^[a-z0-9][a-z0-9_]*$'),
  label         text NOT NULL CHECK (btrim(label) <> ''),
  unit          text NOT NULL CHECK (unit IN ('s', 'clock', 'level', 'cm', 'kg')),
  per_side      boolean NOT NULL,
  lower_is_on   boolean NOT NULL,                       -- is a smaller figure further on?
  lowest        numeric NOT NULL,
  highest       numeric NOT NULL,
  step          numeric NOT NULL CHECK (step > 0),
  most_shuttles smallint,                               -- for a level: how many shuttles its longest has
  sort          smallint NOT NULL UNIQUE,
  CONSTRAINT capacity_test_kind_range CHECK (lowest > 0 AND lowest < highest),
  CONSTRAINT capacity_test_kind_level CHECK ((unit = 'level') = (most_shuttles IS NOT NULL))
);
COMMENT ON TABLE capacity_test_kind IS
  'The fitness tests a school may record (db/268): a closed list, added to by a migration alone. What a boy can DO, and nothing about his size or shape: no weight, height, skinfold, waist, body fat or BMI, ever. lowest and highest are the figures a boy could really have; outside them is a slip of the finger, and is refused.';
COMMENT ON COLUMN capacity_test_kind.unit IS
  's: seconds. clock: whole seconds, shown as minutes and seconds. level: the level and its shuttle, kept as level + shuttle/100, so level 12 shuttle 10 is 12.10 and comes after 12.01. cm, kg.';

INSERT INTO capacity_test_kind (code, label, unit, per_side, lower_is_on, lowest, highest, step, most_shuttles, sort) VALUES
  ('sprint_10m',    '10 m sprint',        's',     false, true,  1.40,   5.00, 0.01, NULL, 1),
  ('sprint_20m',    '20 m sprint',        's',     false, true,  2.40,   8.00, 0.01, NULL, 2),
  ('run_three',     'Run a three',        's',     false, true,  7.50,  20.00, 0.01, NULL, 3),
  ('beep',          'Beep test',          'level', false, false, 1,     21.16, 0.01,   16, 4),
  ('yoyo',          'Yo-yo test',         'level', false, false, 5,     23.08, 0.01,    8, 5),
  ('run_2km',       '2 km run',           'clock', false, true,  330,    1500, 1,    NULL, 6),
  ('long_jump',     'Standing long jump', 'cm',    false, false, 50,      350, 1,    NULL, 7),
  ('vertical_jump', 'Vertical jump',      'cm',    false, false, 5,       110, 1,    NULL, 8),
  ('hop',           'Single-leg hop',     'cm',    true,  false, 20,      300, 1,    NULL, 9),
  ('grip',          'Grip strength',      'kg',    true,  false, 3,        90, 0.1,  NULL, 10)
ON CONFLICT (code) DO NOTHING;

-- ── 3 · Who may see them ───────────────────────────────────────────
/**
 * Does a health yes stand for this boy? The one the other health records ask
 * (health_consent_live(), db/60). Where two records are one boy (db/236) it is asked of
 * the record kept, and a no on the other stands until a yes has been given after it.
 */
CREATE OR REPLACE FUNCTION fitness_yes(p_player uuid) RETURNS boolean AS $$
  SELECT health_consent_live(k.id) AND NOT EXISTS (
           SELECT 1 FROM player_ids(k.id) o(id) CROSS JOIN LATERAL health_consent_governing(o.id) g
            WHERE o.id <> k.id AND g.ended_on IS NOT NULL
              AND coalesce(g.ended_at, g.recorded_at) > (SELECT y.recorded_at FROM health_consent_governing(k.id) y))
    FROM (SELECT player_kept(p_player) AS id) k
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is the switch on for this school, as this person has it? */
CREATE OR REPLACE FUNCTION fitness_on(p_school uuid) RETURNS boolean AS $$
  SELECT feature_enabled('fitness_tests', p_school, app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What the caller is to this boy's results: 'family'; 'staff', who reads health figures over him at his school
 * today; or NULL, nobody. A pupil is never staff. It says nothing of the yes.
 */
CREATE OR REPLACE FUNCTION fitness_as(p_player uuid) RETURNS text AS $$
DECLARE p player%ROWTYPE;
BEGIN
  IF app_user_id() IS NULL OR p_player IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL THEN RETURN NULL; END IF;
  SELECT * INTO p FROM player x WHERE x.id = p_player;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF is_family_of(p_player) THEN RETURN CASE WHEN fitness_on(p.school_id) THEN 'family' END; END IF;
  IF app_is_platform_wide() OR app_reader_is_pupil() THEN RETURN NULL; END IF;
  -- Staff read the boy, not the record: where two are joined, the one kept says which side he is in.
  SELECT * INTO p FROM player x WHERE x.id = player_kept(p_player);
  RETURN CASE WHEN fitness_on(p.school_id) AND NOT player_left_own_school(p.id)
               AND app_can('wellness.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid) THEN 'staff' END;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** May the caller see this boy's results? His family always; his staff while a yes stands. */
CREATE OR REPLACE FUNCTION fitness_reads(p_player uuid) RETURNS boolean AS $$
  SELECT coalesce(CASE fitness_as(p_player) WHEN 'family' THEN true WHEN 'staff' THEN fitness_yes(p_player) END, false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The records this boy's results are kept under, to a reader of his; the row rules below still decide each row. */
CREATE OR REPLACE FUNCTION fitness_ids(p_player uuid) RETURNS SETOF uuid AS $$
  SELECT i.id FROM player_ids(p_player) i(id) WHERE fitness_reads(p_player)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · The results ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS capacity_test (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL REFERENCES school(id),      -- stamped from the boy
  player_id   uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  kind_code   text NOT NULL REFERENCES capacity_test_kind(code),
  side        text CHECK (side IN ('left', 'right')),
  tested_on   date NOT NULL,
  value       numeric NOT NULL,
  recorded_by uuid NOT NULL REFERENCES app_user(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  corrects    uuid UNIQUE REFERENCES capacity_test(id),  -- the one this puts right
  ended_at    timestamptz,
  ended_by    uuid REFERENCES app_user(id),
  CONSTRAINT capacity_test_end_is_whole CHECK ((ended_at IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS capacity_test_one ON capacity_test (player_id, kind_code, tested_on, coalesce(side, '')) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS capacity_test_boy ON capacity_test (player_id, kind_code, tested_on);
CREATE INDEX IF NOT EXISTS capacity_test_school ON capacity_test (school_id);
COMMENT ON TABLE capacity_test IS
  'A boy''s fitness test results (db/268, SCRBRD-110 §5). One that stands for each boy, test, side of the body and day; a correction ends the old row and adds a new one, and both are kept with who and when. There is no room for a remark, on purpose. Written by fitness_test_record() and fitness_test_correct() alone. Kept to health_retention_due(), as every health record is.';

-- ┌── GENERATED from packages/policy/src/tables.mjs by services/api/rls/generate-rls.mjs (TABLES_ADDED_SINCE_09). DO NOT EDIT BY HAND; `pnpm rls:generate` rewrites it.

-- capacity_test_kind — read: platform.feature.manage · write: platform.feature.manage
-- plus a named exception on read — see readPredicate() in generate-rls.mjs
ALTER TABLE capacity_test_kind ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS capacity_test_kind_read   ON capacity_test_kind;
DROP POLICY IF EXISTS capacity_test_kind_insert ON capacity_test_kind;
DROP POLICY IF EXISTS capacity_test_kind_update ON capacity_test_kind;
DROP POLICY IF EXISTS capacity_test_kind_delete ON capacity_test_kind;

CREATE POLICY capacity_test_kind_read ON capacity_test_kind
  FOR SELECT USING ((app_can('platform.feature.manage', '00000000-0000-0000-0000-000000000000'::uuid, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid))
    OR (app_enrolled()));

CREATE POLICY capacity_test_kind_insert ON capacity_test_kind
  FOR INSERT WITH CHECK (app_can('platform.feature.manage', '00000000-0000-0000-0000-000000000000'::uuid, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE POLICY capacity_test_kind_update ON capacity_test_kind
  FOR UPDATE USING (app_can('platform.feature.manage', '00000000-0000-0000-0000-000000000000'::uuid, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid))
           WITH CHECK (app_can('platform.feature.manage', '00000000-0000-0000-0000-000000000000'::uuid, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid));

-- capacity_test — read: wellness.read · write: fitness.test.write
-- plus a named exception on read — see readPredicate() in generate-rls.mjs
ALTER TABLE capacity_test ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS capacity_test_read   ON capacity_test;
DROP POLICY IF EXISTS capacity_test_insert ON capacity_test;
DROP POLICY IF EXISTS capacity_test_update ON capacity_test;
DROP POLICY IF EXISTS capacity_test_delete ON capacity_test;

CREATE POLICY capacity_test_read ON capacity_test
  FOR SELECT USING ((app_can('wellness.read', capacity_test.school_id, (SELECT p.team_code FROM player p WHERE p.id = capacity_test.player_id), capacity_test.player_id, '00000000-0000-0000-0000-000000000000'::uuid))
    OR (fitness_reads(capacity_test.player_id)));

CREATE POLICY capacity_test_insert ON capacity_test
  FOR INSERT WITH CHECK (app_can('fitness.test.write', capacity_test.school_id, (SELECT p.team_code FROM player p WHERE p.id = capacity_test.player_id), capacity_test.player_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE POLICY capacity_test_update ON capacity_test
  FOR UPDATE USING (app_can('fitness.test.write', capacity_test.school_id, (SELECT p.team_code FROM player p WHERE p.id = capacity_test.player_id), capacity_test.player_id, '00000000-0000-0000-0000-000000000000'::uuid))
           WITH CHECK (app_can('fitness.test.write', capacity_test.school_id, (SELECT p.team_code FROM player p WHERE p.id = capacity_test.player_id), capacity_test.player_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- └── END GENERATED

-- ── 5 · The row rules the generated block can't say ─────────────────
-- The doors are the only writers, and the row rules are asked beside the generated ones.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON capacity_test, capacity_test_kind FROM scrbrd_app;
DROP POLICY IF EXISTS capacity_test_yes ON capacity_test;
CREATE POLICY capacity_test_yes ON capacity_test AS RESTRICTIVE FOR SELECT USING (fitness_reads(player_id));
DROP POLICY IF EXISTS capacity_test_not_support ON capacity_test;
CREATE POLICY capacity_test_not_support ON capacity_test AS RESTRICTIVE FOR SELECT USING (app_support_access_id() IS NULL);
SELECT pad_scope_guard_install('capacity_test'::regclass), pad_scope_guard_install('capacity_test_kind'::regclass);

-- ── 6 · What a result must be, whoever writes it ───────────────────
CREATE OR REPLACE FUNCTION capacity_test_stands() RETURNS trigger AS $$
DECLARE k capacity_test_kind%ROWTYPE; v_why text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- A result is ended, once, and never changed.
    IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL
       OR (to_jsonb(NEW) - ARRAY['ended_at', 'ended_by']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['ended_at', 'ended_by']) THEN
      RAISE EXCEPTION 'a fitness result is put right by a new one' USING ERRCODE = 'check_violation', CONSTRAINT = 'capacity_test_kept';
    END IF;
    RETURN NEW;
  END IF;
  SELECT p.school_id INTO NEW.school_id FROM player p WHERE p.id = NEW.player_id;
  SELECT * INTO k FROM capacity_test_kind x WHERE x.code = NEW.kind_code;
  v_why := CASE WHEN NOT coalesce(feature_enabled('fitness_tests', NEW.school_id, NEW.recorded_by), false) THEN 'switched_off'
                WHEN NOT fitness_yes(NEW.player_id) THEN 'no_yes'
                ELSE fitness_figure_refusal(NEW.kind_code, NEW.side, NEW.value, NEW.tested_on) END;
  IF v_why IS NOT NULL THEN
    RAISE EXCEPTION 'a fitness result is refused: %', v_why USING ERRCODE = 'check_violation', CONSTRAINT = 'capacity_test_' || v_why;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What is wrong with a figure, or NULL: no such test; the side of the body; a figure no boy has; the day. */
CREATE OR REPLACE FUNCTION fitness_figure_refusal(p_kind text, p_side text, p_value numeric, p_on date) RETURNS text AS $$
DECLARE k capacity_test_kind%ROWTYPE;
BEGIN
  SELECT * INTO k FROM capacity_test_kind x WHERE x.code = p_kind;
  IF NOT FOUND THEN RETURN 'no_such_test'; END IF;
  IF k.per_side <> (p_side IS NOT NULL) OR p_side NOT IN ('left', 'right') THEN RETURN 'wrong_side'; END IF;
  IF p_value IS NULL OR p_value = 'NaN'::numeric OR p_value NOT BETWEEN k.lowest AND k.highest OR mod(p_value, k.step) <> 0
     OR (k.unit = 'level' AND mod(p_value, 1) * 100 > k.most_shuttles) THEN RETURN 'out_of_range'; END IF;
  IF p_on IS NULL OR p_on > sa_today() THEN RETURN 'not_yet'; END IF;
  -- A year back: long enough for last season's sheet of paper, and no longer.
  IF p_on < sa_today() - 366 THEN RETURN 'too_long_ago'; END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER IF EXISTS capacity_test_stands ON capacity_test;
CREATE TRIGGER capacity_test_stands BEFORE INSERT OR UPDATE ON capacity_test FOR EACH ROW EXECUTE FUNCTION capacity_test_stands();
DROP TRIGGER IF EXISTS aa_player_joined ON capacity_test;
CREATE TRIGGER aa_player_joined AFTER INSERT ON capacity_test FOR EACH ROW EXECUTE FUNCTION player_joined_guard('player_id');

-- ── 7 · What his page and the sheet are told ───────────────────────
/** Is he out today: an open injury he may not play with, or hurt and off the field. That he is, and nothing of why. */
CREATE OR REPLACE FUNCTION fitness_out(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM player_ids(p_player) i(id) JOIN injury j ON j.player_id = i.id WHERE j.restricted AND j.phase <> 'cleared')
      OR EXISTS (SELECT 1 FROM player_ids(p_player) i(id) JOIN hurt_off h ON h.player_id = i.id WHERE h.ended_at IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Why the caller may not record for this boy, or NULL. In this order: nobody; not hers to write, or her second step; the switch; his yes. */
CREATE OR REPLACE FUNCTION fitness_write_refusal(p_player uuid) RETURNS text AS $$
DECLARE p player%ROWTYPE;
BEGIN
  IF app_user_id() IS NULL THEN RETURN 'not_signed_in'; END IF;
  IF app_support_access_id() IS NOT NULL THEN RETURN 'not_under_support'; END IF;
  SELECT * INTO p FROM player x WHERE x.id = p_player;
  IF NOT FOUND OR app_pad_scoped() OR app_is_platform_wide() OR app_reader_is_pupil() OR player_left_own_school(p.id) THEN RETURN 'not_permitted'; END IF;
  IF NOT app_can('fitness.test.write', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid) THEN
    -- It is hers, and she has not passed her second sign-in step (db/209).
    RETURN CASE WHEN app_can_held('fitness.test.write', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid) THEN 'second_step_needed' ELSE 'not_permitted' END;
  END IF;
  IF NOT fitness_on(p.school_id) THEN RETURN 'switched_off'; END IF;
  IF player_kept(p.id) <> p.id THEN RETURN 'record_joined'; END IF;
  IF NOT fitness_yes(p.id) THEN RETURN 'no_yes'; END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What his page says around his results, to a reader of them: is the reader his family; does a yes stand; is he an
 * adult, who says it himself; may this reader record; and has the school anybody who does. To nobody else a row, and no
 * row at all while the switch is off.
 */
CREATE OR REPLACE FUNCTION fitness_here(p_player uuid)
RETURNS TABLE (player_id uuid, school_id uuid, mine boolean, yes boolean, adult boolean, may_record boolean, recorder_here boolean) AS $$
#variable_conflict use_column
DECLARE v_as text := fitness_as(p_player);
BEGIN
  IF v_as IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT p.id, p.school_id, v_as = 'family', fitness_yes(p.id), adult_by(p.id, sa_today()),
         app_can('fitness.test.write', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid) AND NOT app_is_platform_wide(),
         EXISTS (SELECT 1 FROM role_assignment a WHERE a.school_id = p.school_id AND a.role IN ('medical', 'fitness') AND person_live_at(a.person_id, p.school_id, ARRAY['medical', 'fitness']))
    FROM player p WHERE p.id = p_player;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * One side on one day, for whoever records: every boy in it by name, whether a yes stands, whether he is out, and what is
 * already down for this test on that day. By name and no other order, and no figure of any other day.
 */
CREATE OR REPLACE FUNCTION fitness_sheet(p_school uuid, p_team text, p_kind text, p_on date)
RETURNS TABLE (player_id uuid, school_id uuid, full_name text, yes boolean, adult boolean, is_out boolean, done jsonb) AS $$
#variable_conflict use_column
BEGIN
  IF app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR app_is_platform_wide() OR app_reader_is_pupil()
     OR NOT fitness_on(p_school) THEN RETURN; END IF;
  RETURN QUERY
  SELECT p.id, p.school_id, player_name_apart(p.id), y.yes, adult_by(p.id, sa_today()), fitness_out(p.id),
         CASE WHEN y.yes THEN (SELECT jsonb_agg(jsonb_build_object('id', t.id, 'side', t.side, 'value', t.value, 'putRight', t.corrects IS NOT NULL) ORDER BY t.side)
                                 FROM capacity_test t WHERE t.player_id = p.id AND t.kind_code = p_kind AND t.tested_on = p_on AND t.ended_at IS NULL) END
    FROM player p CROSS JOIN LATERAL (SELECT fitness_yes(p.id) AS yes) y
   WHERE p.school_id = p_school AND p.team_code = p_team AND player_kept(p.id) = p.id AND NOT player_left_own_school(p.id)
     AND app_can('fitness.test.write', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
   ORDER BY p.full_name, p.id;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 8 · The two doors ──────────────────────────────────────────────
/**
 * One result. The same figure sent again (a phone that lost its signal) is done, and is one row. A different one for the
 * same boy, test, side and day is refused as already_down, with the id and the figure that stand: it is put right by
 * fitness_test_correct(), so both are kept.
 */
CREATE OR REPLACE FUNCTION fitness_test_record(p_player uuid, p_kind text, p_side text, p_value numeric, p_on date)
RETURNS TABLE (ok boolean, reason text, test_id uuid, value numeric) AS $$
#variable_conflict use_column
DECLARE v_why text := fitness_write_refusal(p_player); t capacity_test%ROWTYPE; v_on date := coalesce(p_on, sa_today());
BEGIN
  v_why := coalesce(v_why, fitness_figure_refusal(p_kind, p_side, p_value, v_on));
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid, NULL::numeric; RETURN; END IF;
  PERFORM 1 FROM player x WHERE x.id = p_player FOR NO KEY UPDATE;   -- one at a time for one boy
  SELECT * INTO t FROM capacity_test x WHERE x.player_id = p_player AND x.kind_code = p_kind AND x.side IS NOT DISTINCT FROM p_side AND x.tested_on = v_on AND x.ended_at IS NULL;
  IF FOUND THEN
    RETURN QUERY SELECT t.value = p_value, CASE WHEN t.value <> p_value THEN 'already_down' END, t.id, t.value; RETURN;
  END IF;
  IF fitness_out(p_player) THEN RETURN QUERY SELECT false, 'he_is_out', NULL::uuid, NULL::numeric; RETURN; END IF;
  RETURN QUERY INSERT INTO capacity_test (player_id, kind_code, side, tested_on, value, recorded_by)
               VALUES (p_player, p_kind, p_side, v_on, p_value, app_user_id()) RETURNING true, NULL::text, capacity_test.id, capacity_test.value;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Put a result right: the old row is ended and the new one names it. With no figure it is taken back (it was another
 * boy's) and nothing takes its place. Either way the old row is kept, with who and when.
 */
CREATE OR REPLACE FUNCTION fitness_test_correct(p_test uuid, p_value numeric)
RETURNS TABLE (ok boolean, reason text, test_id uuid, value numeric) AS $$
#variable_conflict use_column
DECLARE t capacity_test%ROWTYPE; v_boy uuid; v_why text;
BEGIN
  SELECT x.player_id INTO v_boy FROM capacity_test x WHERE x.id = p_test;
  v_why := fitness_write_refusal(v_boy);   -- an id nobody has is answered as a boy who is not hers
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid, NULL::numeric; RETURN; END IF;
  PERFORM 1 FROM player x WHERE x.id = v_boy FOR NO KEY UPDATE;
  SELECT * INTO t FROM capacity_test x WHERE x.id = p_test;
  IF t.ended_at IS NOT NULL THEN
    -- Sent twice, or somebody was first.
    RETURN QUERY SELECT n.value IS NOT DISTINCT FROM p_value, CASE WHEN n.value IS DISTINCT FROM p_value THEN 'already_changed' END, n.id, n.value
                   FROM (SELECT 1) one LEFT JOIN capacity_test n ON n.corrects = t.id; RETURN;
  END IF;
  IF t.value = p_value THEN RETURN QUERY SELECT true, NULL::text, t.id, t.value; RETURN; END IF;
  IF p_value IS NOT NULL THEN
    v_why := fitness_figure_refusal(t.kind_code, t.side, p_value, t.tested_on);
    IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid, NULL::numeric; RETURN; END IF;
  END IF;
  UPDATE capacity_test x SET ended_at = clock_timestamp(), ended_by = app_user_id() WHERE x.id = t.id;
  IF p_value IS NULL THEN RETURN QUERY SELECT true, NULL::text, NULL::uuid, NULL::numeric; RETURN; END IF;
  RETURN QUERY INSERT INTO capacity_test (player_id, kind_code, side, tested_on, value, recorded_by, corrects)
               VALUES (t.player_id, t.kind_code, t.side, t.tested_on, p_value, app_user_id(), t.id) RETURNING true, NULL::text, capacity_test.id, capacity_test.value;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 9 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  r text; f text; p record;
  c_all    constant text[] := ARRAY['fitness_yes(uuid)', 'fitness_on(uuid)', 'fitness_as(uuid)', 'fitness_reads(uuid)', 'fitness_ids(uuid)', 'capacity_test_stands()', 'fitness_figure_refusal(text,text,numeric,date)',
    'fitness_out(uuid)', 'fitness_write_refusal(uuid)', 'fitness_here(uuid)', 'fitness_sheet(uuid,text,text,date)', 'fitness_test_record(uuid,text,text,numeric,date)', 'fitness_test_correct(uuid,numeric)'];
  c_called constant text[] := ARRAY['fitness_reads(uuid)', 'fitness_ids(uuid)', 'fitness_here(uuid)', 'fitness_sheet(uuid,text,text,date)', 'fitness_test_record(uuid,text,text,numeric,date)', 'fitness_test_correct(uuid,numeric)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND to_regrole(r) IS NULL;
    EXECUTE format('REVOKE ALL ON capacity_test, capacity_test_kind FROM %s', r);
    FOREACH f IN ARRAY c_all LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  GRANT SELECT ON capacity_test, capacity_test_kind TO scrbrd_app;
  FOREACH f IN ARRAY c_called LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY c_all LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (a.grantee = 'scrbrd_app'::regrole AND f = ANY (c_called))) THEN
      RAISE EXCEPTION 'db/268: % is not pinned, or somebody but the application may call it', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
