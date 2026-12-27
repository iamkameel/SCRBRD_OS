-- ══════════════════════════════════════════════════════════════════
--  247 · Work on one strip, and the groundsman's own routine
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/GROUND_STAFF.md §2.3, §2.4 and §5, slice 4; db/231 and db/234 are
-- what it stands on.
--
-- WORK ON ONE STRIP. An entry of the log may name the strip, or the net lane, it was done to.
-- One that names none is the whole square's, as every entry before this is. Undo and correct
-- are db/231's, and a correction stays on the strip of what it corrects.
--
-- THE ROUTINE IS HIS OWN. For a ground, or for one strip of it: things to do, each so many
-- days before the next match there. A line comes from what was logged before the last matches
-- (`log`), or he set it (`set`). No line, no amount and no number of days is this file's:
-- SCRBRD suggests nothing until somebody who works a ground has signed it. Each time he
-- changes it is a row of its own and the last said stands; a routine of no lines is none. The
-- ground staff at the school alone change it: not the director, who reads it.
--
-- RAIN ASKS. His answer to "skip the water?" is kept, for the day it was asked of. Nothing is
-- skipped without it, and he may change his mind.
--
-- WHAT STOPS THE WORK: pump off, no power, a water restriction, something broken, from a time
-- to a time, on one ground or on all the school's. It closes nothing and touches no match.
--
-- NOBODY IS COUNTED. What was not done is written nowhere, and no function here says it.
--
-- NEW
--   ground_work.strip_id          and its check: a strip has no outfield, boundary or gauge.
--   ground_routine, ground_routine_skip, ground_limit     Closed: only through below.
--   ground_routine_kept (trigger), ground_staff_here, ground_routine_grounds     the owner's alone.
--   ground_work_on_strips(uuid)   which entry was done to which strip: facility.manage, as the log.
--   ground_routine_put(...)       ground staff at the ground's school, and nobody else.
--   ground_routine_skip_say(...)  the same.
--   ground_routine_offer(uuid)    the same: what was logged before the last matches.
--   ground_limit_say / _end(...)  facility.manage: he, or the office for him.
--   ground_routine_list(uuid), ground_routine_skips(uuid), ground_limit_list(uuid)
--                                 facility.manage (§3's "The log, routine, limits"): the ground
--                                 staff, the director and the office. Anybody else: 42501.
--   ~ ground_work_record(...)     takes `stripId`. Without it, it does what db/231's did.
-- A coach, a scorer, an umpire, the visiting school, a parent and a pupil read nothing here.
-- No new capability, role or policy.
--
-- TO PASTE: after db/234, as the schema owner, as ONE TRANSACTION, all of it or none:
-- psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor with the whole file in one run. BEFORE the
-- API that lists it; the app before it goes on working. Safe to paste twice. After it, db/231
-- is not to be pasted again. Its proof is db/99 §226.

SET lock_timeout = '10s';

DO $first$ BEGIN
  IF to_regclass('ground_strip') IS NULL OR to_regprocedure('ground_work_record(uuid,uuid,jsonb,bigint)') IS NULL THEN RAISE EXCEPTION 'db/247: paste db/231 and db/234 first'; END IF;
END $first$;

-- ── Work on one strip ─────────────────────────────────────────────
ALTER TABLE ground_work ADD COLUMN IF NOT EXISTS strip_id uuid REFERENCES ground_strip(id);
ALTER TABLE ground_work DROP CONSTRAINT IF EXISTS ground_work_strip;
ALTER TABLE ground_work ADD CONSTRAINT ground_work_strip CHECK (strip_id IS NULL
  OR (kind NOT IN ('rain', 'check') AND coalesce(part IN ('pitch', 'creases', 'foot_holes', 'ends'), true)));
CREATE INDEX IF NOT EXISTS ground_work_strip_ix ON ground_work (strip_id, done_at DESC) WHERE strip_id IS NOT NULL;

/**
 * One entry. `p_entry` holds the kind and what was said of it, and may hold `corrects`
 * (the entry it replaces), `agoMs` (done that long before he tapped), `safeNow` (children
 * may walk on it from this tap) and, from somebody entering it for another, `byId` or `byName`. `p_held_ms` is how long the phone kept it.
 * `stripId` (db/247) is the strip or lane it was done to; none is the whole square, and a correction stays on the strip of what it corrects.
 * A strip retired since is taken: the work was done.
 * → done | already | not_permitted | no_such_ground | no_such_entry | no_such_strip | entry_invalid | who_invalid | too_old | already_corrected | already_undone
 */
CREATE OR REPLACE FUNCTION ground_work_record(p_id uuid, p_ground uuid, p_entry jsonb, p_held_ms bigint)
RETURNS TABLE (code text, done_at timestamptz) AS $$
DECLARE
  v_school uuid; v_me uuid := app_user_id(); v_said timestamptz; v_done timestamptz; v_last timestamptz; v_by uuid; v_name text; v_keep timestamptz; v_strip uuid;
  o ground_work%ROWTYPE; w ground_work%ROWTYPE;
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT g.school_id INTO v_school FROM ground g WHERE g.id = p_ground;
  IF v_me IS NULL OR v_school IS NULL THEN RETURN QUERY SELECT 'no_such_ground', NULL::timestamptz; RETURN; END IF;
  IF app_pad_scoped() OR NOT app_can('facility.manage', v_school, '*', nil, nil) THEN RETURN QUERY SELECT 'not_permitted', NULL::timestamptz; RETURN; END IF;
  IF p_id IS NULL OR jsonb_typeof(p_entry) IS DISTINCT FROM 'object' THEN RETURN QUERY SELECT 'entry_invalid', NULL::timestamptz; RETURN; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ground_work:' || p_ground, 0));
  SELECT * INTO w FROM ground_work x WHERE x.id = p_id;
  IF FOUND THEN
    RETURN QUERY SELECT CASE WHEN w.entered_by = v_me AND w.ground_id = p_ground THEN 'already' ELSE 'entry_invalid' END,
                        CASE WHEN w.entered_by = v_me AND w.ground_id = p_ground THEN w.done_at END;
    RETURN;
  END IF;

  IF p_held_ms > 31 * 86400000::bigint THEN RETURN QUERY SELECT 'too_old', NULL::timestamptz; RETURN; END IF;
  v_said := now() - make_interval(secs => greatest(coalesce(p_held_ms, 0), 0) / 1000.0);
  -- One phone sends in the order he tapped, and a slow send looks later than it was: the next is never put before it.
  SELECT max(x.said_at) INTO v_last FROM ground_work x
   WHERE x.entered_by = v_me AND x.received_at > now() - interval '2 minutes' AND x.said_at BETWEEN v_said AND v_said + interval '1 minute';
  v_said := coalesce(v_last + interval '1 millisecond', v_said);

  BEGIN
    IF p_entry ->> 'corrects' IS NOT NULL THEN
      SELECT * INTO o FROM ground_work x WHERE x.id = (p_entry ->> 'corrects')::uuid AND x.ground_id = p_ground;
      IF NOT FOUND THEN RETURN QUERY SELECT 'no_such_entry', NULL::timestamptz; RETURN; END IF;
      IF o.undone_at IS NOT NULL THEN RETURN QUERY SELECT 'already_undone', NULL::timestamptz; RETURN; END IF;
      IF EXISTS (SELECT 1 FROM ground_work x WHERE x.corrects = o.id AND x.undone_at IS NULL) THEN
        RETURN QUERY SELECT 'already_corrected', NULL::timestamptz; RETURN; END IF;
    END IF;
    v_strip := CASE WHEN o.id IS NOT NULL THEN o.strip_id ELSE (p_entry ->> 'stripId')::uuid END;
    IF v_strip IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ground_strip s WHERE s.id = v_strip AND s.ground_id = p_ground) THEN
      RETURN QUERY SELECT 'no_such_strip', NULL::timestamptz; RETURN; END IF;
    -- When it was done: when he tapped, or that long before; a correction keeps the time of what it corrects.
    IF (p_entry ->> 'agoMs')::bigint NOT BETWEEN 0 AND 31 * 86400000::bigint THEN RETURN QUERY SELECT 'too_old', NULL::timestamptz; RETURN; END IF;
    v_done := CASE WHEN o.id IS NOT NULL AND p_entry ->> 'agoMs' IS NULL THEN o.done_at
                   ELSE v_said - make_interval(secs => coalesce((p_entry ->> 'agoMs')::bigint, 0) / 1000.0) END;
    -- Who did it: himself; one of this school's ground staff, or a name, when somebody enters it for him.
    v_by := (p_entry ->> 'byId')::uuid; v_name := btrim(p_entry ->> 'byName');
    IF v_by IS NOT NULL AND v_by <> v_me AND NOT EXISTS (SELECT 1 FROM ground_work_staff(p_ground) s WHERE s.id = v_by) THEN
      RETURN QUERY SELECT 'who_invalid', NULL::timestamptz; RETURN; END IF;
    IF v_by IS NULL AND v_name IS NULL THEN
      IF o.id IS NULL THEN v_by := v_me; ELSE v_by := o.done_by; v_name := o.done_by_name; END IF;
    END IF;
    -- "Safe now" is his tap, not his phone's clock; and nothing is safe before it was done.
    v_keep := CASE WHEN (p_entry ->> 'safeNow')::boolean THEN v_said ELSE (p_entry ->> 'keepOffUntil')::timestamptz END;
    v_keep := CASE WHEN v_keep IS NOT NULL THEN greatest(v_keep, v_done) END;
    IF v_keep > v_said + interval '90 days' THEN RETURN QUERY SELECT 'entry_invalid', NULL::timestamptz; RETURN; END IF;

    INSERT INTO ground_work (id, ground_id, kind, part, method, minutes, mm, weight_kg, height_mm, wet, answer, note, keep_off_until, rain_from, rain_to,
                             done_at, done_by, done_by_name, entered_by, said_at, corrects, strip_id)
    VALUES (p_id, p_ground, p_entry ->> 'kind', p_entry ->> 'part', p_entry ->> 'method', (p_entry ->> 'minutes')::smallint, (p_entry ->> 'mm')::numeric,
            (p_entry ->> 'weightKg')::smallint, (p_entry ->> 'heightMm')::smallint, (p_entry ->> 'wet')::boolean, p_entry ->> 'answer', nullif(btrim(p_entry ->> 'note'), ''),
            v_keep, (p_entry ->> 'rainFrom')::timestamptz, (p_entry ->> 'rainTo')::timestamptz, v_done, v_by, v_name, v_me, v_said, o.id, v_strip);
  EXCEPTION WHEN check_violation OR not_null_violation OR data_exception THEN
    RETURN QUERY SELECT 'entry_invalid', NULL::timestamptz; RETURN;
  END;
  IF p_entry ->> 'kind' IN ('roll', 'mow') OR o.kind IN ('roll', 'mow') THEN PERFORM ground_work_on_condition(p_ground); END IF;
  RETURN QUERY SELECT 'done', v_done;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Which strip, or lane, each entry of the log was done to, for whoever reads the log (ground_work_list). None is named for one of the whole square. */
CREATE OR REPLACE FUNCTION ground_work_on_strips(p_ground uuid) RETURNS TABLE (work_id uuid, strip_id uuid, strip_kind text, strip_number smallint) AS $$
  SELECT w.id, s.id, s.kind, s.number FROM ground_work w JOIN ground_strip s ON s.id = w.strip_id JOIN ground g ON g.id = w.ground_id
   WHERE (p_ground IS NULL OR g.id = p_ground) AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND app_can('facility.manage', g.school_id, '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── The routine, the rain's question, and what stops the work ─────
CREATE TABLE IF NOT EXISTS ground_routine (
  id          uuid PRIMARY KEY,                             -- made on the phone: a resend is one row
  ground_id   uuid NOT NULL REFERENCES ground(id),
  strip_id    uuid REFERENCES ground_strip(id),             -- none: the ground's own
  lines       jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array'),   -- [{before, kind, part?, method?, minutes?, weightKg?, heightMm?, from}]
  said_by     uuid NOT NULL REFERENCES app_user(id),
  said_at     timestamptz NOT NULL,                         -- when it was tapped
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS ground_routine_place_ix ON ground_routine (ground_id, strip_id, said_at DESC);
COMMENT ON TABLE ground_routine IS 'db/247: the ground staff''s own routine for a ground or a strip, every one kept, the last said standing. Append only. No figure in it is SCRBRD''s.';

CREATE TABLE IF NOT EXISTS ground_routine_skip (
  id          uuid PRIMARY KEY,
  ground_id   uuid NOT NULL REFERENCES ground(id),
  strip_id    uuid REFERENCES ground_strip(id),
  day         date NOT NULL,
  kind        text NOT NULL CHECK (kind = 'water'),
  rain_id     uuid NOT NULL,                                -- the rain that asked: an entry of ground_work, where nothing is deleted
  skip        boolean NOT NULL,                             -- his answer: yes, or no
  said_by     uuid NOT NULL REFERENCES app_user(id),
  said_at     timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS ground_routine_skip_day_ix ON ground_routine_skip (ground_id, day, said_at DESC);
COMMENT ON TABLE ground_routine_skip IS 'db/247: "it rained: skip the water?", and what he answered. Append only, the last said standing.';

CREATE TABLE IF NOT EXISTS ground_limit (
  id          uuid PRIMARY KEY,
  school_id   uuid NOT NULL REFERENCES school(id),
  ground_id   uuid REFERENCES ground(id),                   -- none: every ground of the school
  kind        text NOT NULL CHECK (kind IN ('pump_off', 'no_power', 'water_restriction', 'broken')),
  machine     text CHECK (machine IN ('roller', 'mower', 'sprinkler', 'covers', 'other')),
  note        text CHECK (length(note) BETWEEN 1 AND 500),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz,                                  -- none: until somebody says it is back
  said_by     uuid NOT NULL REFERENCES app_user(id),
  said_at     timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_by    uuid REFERENCES app_user(id),                 -- who said it is back
  undone_at   timestamptz,                                  -- tapped by mistake
  CONSTRAINT ground_limit_machine CHECK ((kind = 'broken') = (machine IS NOT NULL)),
  CONSTRAINT ground_limit_time CHECK (starts_at <= said_at AND ends_at >= starts_at)
);
CREATE INDEX IF NOT EXISTS ground_limit_school_ix ON ground_limit (school_id, starts_at DESC);
COMMENT ON TABLE ground_limit IS 'db/247: what stops the work on a ground, from when to when. It closes nothing. Never deleted.';

/** Nothing is changed or deleted, but for a limit: said to be over, once, and undone, once. */
CREATE OR REPLACE FUNCTION ground_routine_kept() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'ground_limit' THEN
    IF OLD.undone_at IS NULL AND NEW.undone_at IS NOT NULL AND to_jsonb(NEW) - 'undone_at' = to_jsonb(OLD) - 'undone_at' THEN RETURN NEW; END IF;
    IF OLD.undone_at IS NULL AND OLD.ended_by IS NULL AND NEW.ended_by IS NOT NULL AND NEW.ends_at IS NOT NULL AND NEW.ends_at <= coalesce(OLD.ends_at, 'infinity')
       AND to_jsonb(NEW) - '{ends_at,ended_by}'::text[] = to_jsonb(OLD) - '{ends_at,ended_by}'::text[] THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION '% is append-only: say it again, and both are kept (db/247)', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DO $kept$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['ground_routine', 'ground_routine_skip', 'ground_limit'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER %1$s_kept BEFORE UPDATE OR DELETE ON %1$I FOR EACH ROW EXECUTE FUNCTION ground_routine_kept()', t);
    EXECUTE format('CREATE OR REPLACE TRIGGER %1$s_whole BEFORE TRUNCATE ON %1$I FOR EACH STATEMENT EXECUTE FUNCTION ground_routine_kept()', t);
    EXECUTE format('ALTER TABLE %1$I ENABLE ALWAYS TRIGGER %1$s_kept', t);
    EXECUTE format('ALTER TABLE %1$I ENABLE ALWAYS TRIGGER %1$s_whole', t);
  END LOOP;
END $kept$;

/** Is the person asking one of this school's ground staff, who may keep its grounds? The routine is theirs alone to change: the director holds facility.manage too, and is answered no. */
CREATE OR REPLACE FUNCTION ground_staff_here(p_school uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND app_can('facility.manage', p_school, '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
     AND EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = app_user_id() AND a.school_id = p_school AND a.role = 'facilities' AND a.active AND a.revoked_at IS NULL
                    AND coalesce(a.valid_from, sa_today()) <= sa_today() AND coalesce(a.valid_until, sa_today() + 1) > sa_today() AND coalesce(a.expires_at, 'infinity') > now())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * His routine for a ground, or for one strip of it: the whole of it, each time. No lines is "no routine", or "no" to
 * what he was offered. The last said stands and every one is kept.
 * → done | already | not_permitted | no_such_ground | no_such_strip | routine_invalid | too_old
 */
CREATE OR REPLACE FUNCTION ground_routine_put(p_id uuid, p_ground uuid, p_strip uuid, p_lines jsonb, p_held_ms bigint) RETURNS text AS $$
DECLARE v_school uuid; v_me uuid := app_user_id(); v_said timestamptz; v_last timestamptz; v_lines jsonb; v_good boolean; r ground_routine%ROWTYPE;
BEGIN
  SELECT g.school_id INTO v_school FROM ground g WHERE g.id = p_ground;
  IF v_me IS NULL OR v_school IS NULL THEN RETURN 'no_such_ground'; END IF;
  IF NOT ground_staff_here(v_school) THEN RETURN 'not_permitted'; END IF;
  IF p_id IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) > 40 THEN RETURN 'routine_invalid'; END IF;
  IF p_held_ms > 31 * 86400000::bigint THEN RETURN 'too_old'; END IF;
  IF p_strip IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ground_strip s WHERE s.id = p_strip AND s.ground_id = p_ground AND s.kind = 'strip') THEN RETURN 'no_such_strip'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ground_routine:' || p_ground, 0));
  SELECT * INTO r FROM ground_routine x WHERE x.id = p_id;
  IF FOUND THEN RETURN CASE WHEN r.said_by = v_me AND r.ground_id = p_ground AND r.strip_id IS NOT DISTINCT FROM p_strip THEN 'already' ELSE 'routine_invalid' END; END IF;
  BEGIN
    -- What an entry of the log may say of each kind (db/231's ground_work_fits), and so many days before.
    SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('before', l.before, 'kind', l.kind, 'part', l.part, 'method', l.method, 'minutes', l.minutes,
             'weightKg', l."weightKg", 'heightMm', l."heightMm", 'from', l."from")) ORDER BY l.before DESC, l.n), '[]'),
           coalesce(bool_and(coalesce(l.before BETWEEN 0 AND 14 AND l."from" IN ('log', 'set')
             AND (l.minutes IS NULL OR (l.minutes BETWEEN 1 AND 1440 AND l.kind IN ('water', 'roll'))) AND (l."weightKg" IS NULL OR (l."weightKg" BETWEEN 1 AND 20000 AND l.kind = 'roll'))
             AND (l."heightMm" IS NULL OR (l."heightMm" BETWEEN 0 AND 200 AND l.kind = 'mow'))
             AND (p_strip IS NULL OR l.part IS NULL OR l.part IN ('pitch', 'creases', 'foot_holes', 'ends'))
             AND CASE l.kind
               WHEN 'water'      THEN l.part IS NULL AND coalesce(l.method IN ('by_hand', 'sprinkler', 'borehole', 'tanker'), true)
               WHEN 'roll'       THEN l.part IS NULL AND coalesce(l.method IN ('light', 'heavy'), true)
               WHEN 'mow'        THEN l.method IS NULL AND coalesce(l.part IN ('pitch', 'outfield'), true)
               WHEN 'covers'     THEN l.method IN ('on', 'off') AND coalesce(l.part IN ('pitch', 'run_ups', 'square'), true)
               WHEN 'mark'       THEN l.method IS NULL AND coalesce(l.part IN ('creases', 'boundary'), true)
               WHEN 'repair'     THEN l.method IS NULL AND coalesce(l.part IN ('foot_holes', 'ends', 'outfield', 'sprinkler', 'sightscreen'), true)
               WHEN 'feed_spray' THEN l.part IS NULL AND coalesce(l.method IN ('fed', 'sprayed'), true)
               ELSE false END, false)), true)
      INTO v_lines, v_good
      FROM ROWS FROM (jsonb_to_recordset(p_lines) AS (before smallint, kind text, part text, method text, minutes smallint, "weightKg" smallint, "heightMm" smallint, "from" text))
           WITH ORDINALITY AS l(before, kind, part, method, minutes, "weightKg", "heightMm", "from", n);
  EXCEPTION WHEN data_exception THEN RETURN 'routine_invalid';
  END;
  IF NOT v_good THEN RETURN 'routine_invalid'; END IF;

  v_said := now() - make_interval(secs => greatest(coalesce(p_held_ms, 0), 0) / 1000.0);
  -- His own next word is never put before his last, whatever a slow send made of the times.
  SELECT max(x.said_at) INTO v_last FROM ground_routine x
   WHERE x.said_by = v_me AND x.received_at > now() - interval '2 minutes' AND x.said_at BETWEEN v_said AND v_said + interval '1 minute';
  INSERT INTO ground_routine (id, ground_id, strip_id, lines, said_by, said_at) VALUES (p_id, p_ground, p_strip, v_lines, v_me, coalesce(v_last + interval '1 millisecond', v_said));
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The grounds whose log, routine and limits this person reads: facility.manage at the school. Nobody else is answered: 42501. */
CREATE OR REPLACE FUNCTION ground_routine_grounds(p_ground uuid) RETURNS uuid[] AS $$
DECLARE v uuid[];
BEGIN
  IF app_user_id() IS NOT NULL AND NOT app_pad_scoped() THEN
    SELECT array_agg(g.id) INTO v FROM ground g
      JOIN (SELECT s.id FROM school s WHERE app_can('facility.manage', s.id, '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)) k ON k.id = g.school_id
     WHERE p_ground IS NULL OR g.id = p_ground;
  END IF;
  IF v IS NULL THEN RAISE EXCEPTION 'not_permitted' USING ERRCODE = 'insufficient_privilege'; END IF;
  RETURN v;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The routine that stands of each ground and strip, by whom. One of no lines is in it: he has none, and said so. */
CREATE OR REPLACE FUNCTION ground_routine_list(p_ground uuid) RETURNS TABLE (id uuid, ground_id uuid, strip_id uuid, lines jsonb, said_by text, said_at timestamptz) AS $$
  SELECT DISTINCT ON (r.ground_id, r.strip_id) r.id, r.ground_id, r.strip_id, r.lines, (SELECT u.name FROM app_user u WHERE u.id = r.said_by), r.said_at
    FROM ground_routine r WHERE r.ground_id = ANY ((SELECT ground_routine_grounds(p_ground))::uuid[])
   ORDER BY r.ground_id, r.strip_id, r.said_at DESC, r.received_at DESC, r.id DESC
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What was logged before the last matches on a strip, or on a ground for the whole square, to be his routine if he says
 * so. The last three cricket matches there in a year, or two; an entry belongs to the next match after it, if that was
 * within a week; and only what was done, as many days before, ahead of at least two of them. The amount is the last one
 * logged. Nothing is offered where he has a routine, or has said no since the last of those matches; and to the ground
 * staff alone.
 */
CREATE OR REPLACE FUNCTION ground_routine_offer(p_ground uuid) RETURNS TABLE (ground_id uuid, strip_id uuid, matches integer, last_at timestamptz, lines jsonb) AS $$
DECLARE v_grounds uuid[];
BEGIN
  SELECT array_agg(g.id) INTO v_grounds FROM ground g JOIN (SELECT s.id FROM school s WHERE ground_staff_here(s.id)) k ON k.id = g.school_id WHERE (p_ground IS NULL OR g.id = p_ground) AND g.retired_at IS NULL;
  IF v_grounds IS NULL THEN RETURN; END IF;
  RETURN QUERY
  WITH there AS (
    SELECT m.ground_id AS g, NULL::uuid AS s, m.id, m.starts_at FROM match m
     WHERE m.ground_id = ANY (v_grounds) AND m.sport = 'cricket' AND m.status NOT IN ('postponed', 'abandoned')
    UNION ALL
    SELECT s.ground_id, s.id, m.id, m.starts_at FROM match_strip_standing(v_grounds) c JOIN ground_strip s ON s.id = c.strip_id AND s.state <> 'retired' JOIN match m ON m.id = c.match_id
     WHERE m.status NOT IN ('postponed', 'abandoned')
  ), ranked AS (
    SELECT t.*, row_number() OVER (PARTITION BY t.g, t.s ORDER BY t.starts_at DESC, t.id) AS n FROM there t WHERE t.starts_at BETWEEN now() - interval '365 days' AND now()
  ), lately AS (
    SELECT r.* FROM ranked r WHERE r.n <= 3
  ), done AS (
    SELECT l.g, l.s, l.id, sa_date(l.starts_at) - sa_date(w.done_at) AS before, w.kind, w.part, w.method, w.minutes, w.weight_kg, w.height_mm, w.done_at
      FROM lately l CROSS JOIN LATERAL ground_work_stands(l.g) w
     WHERE w.strip_id IS NOT DISTINCT FROM l.s AND w.kind IN ('water', 'roll', 'mow', 'covers', 'mark', 'repair', 'feed_spray')
       AND w.done_at < l.starts_at AND sa_date(l.starts_at) - sa_date(w.done_at) <= 7
       AND NOT EXISTS (SELECT 1 FROM there e WHERE e.g = l.g AND e.s IS NOT DISTINCT FROM l.s AND e.starts_at > w.done_at AND e.starts_at < l.starts_at)
  ), same AS (
    SELECT d.g, d.s, d.before, d.kind, d.part, d.method, (array_agg(d.minutes ORDER BY d.done_at DESC))[1] AS minutes, (array_agg(d.weight_kg ORDER BY d.done_at DESC))[1] AS weight_kg,
           (array_agg(d.height_mm ORDER BY d.done_at DESC))[1] AS height_mm, min((d.done_at AT TIME ZONE 'Africa/Johannesburg')::time) AS at
      FROM done d GROUP BY d.g, d.s, d.before, d.kind, d.part, d.method HAVING count(DISTINCT d.id) >= 2
  )
  SELECT x.g, x.s, (SELECT count(*)::integer FROM lately l WHERE l.g = x.g AND l.s IS NOT DISTINCT FROM x.s), (SELECT max(l.starts_at) FROM lately l WHERE l.g = x.g AND l.s IS NOT DISTINCT FROM x.s),
         jsonb_agg(jsonb_strip_nulls(jsonb_build_object('before', x.before, 'kind', x.kind, 'part', x.part, 'method', x.method, 'minutes', x.minutes, 'weightKg', x.weight_kg, 'heightMm', x.height_mm, 'from', 'log'))
                   ORDER BY x.before DESC, x.at, x.kind)
    FROM same x
    LEFT JOIN LATERAL (SELECT r.lines, r.said_at FROM ground_routine r WHERE r.ground_id = x.g AND r.strip_id IS NOT DISTINCT FROM x.s ORDER BY r.said_at DESC, r.received_at DESC, r.id DESC LIMIT 1) has ON true
   WHERE has.lines IS NULL OR (has.lines = '[]' AND has.said_at < (SELECT max(l.starts_at) FROM lately l WHERE l.g = x.g AND l.s IS NOT DISTINCT FROM x.s))
   GROUP BY x.g, x.s;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** "It rained: skip the water on that day?", answered. Said again, the last stands. → done | already | not_permitted | no_such_ground | no_such_strip | no_such_rain | skip_invalid | too_old */
CREATE OR REPLACE FUNCTION ground_routine_skip_say(p_id uuid, p_ground uuid, p_strip uuid, p_day date, p_rain uuid, p_skip boolean, p_held_ms bigint) RETURNS text AS $$
DECLARE v_school uuid; v_me uuid := app_user_id(); v_said timestamptz; v_last timestamptz; k ground_routine_skip%ROWTYPE;
BEGIN
  SELECT g.school_id INTO v_school FROM ground g WHERE g.id = p_ground;
  IF v_me IS NULL OR v_school IS NULL THEN RETURN 'no_such_ground'; END IF;
  IF NOT ground_staff_here(v_school) THEN RETURN 'not_permitted'; END IF;
  IF p_held_ms > 31 * 86400000::bigint THEN RETURN 'too_old'; END IF;
  v_said := now() - make_interval(secs => greatest(coalesce(p_held_ms, 0), 0) / 1000.0);
  IF p_id IS NULL OR p_skip IS NULL OR p_day IS NULL OR p_day NOT BETWEEN sa_date(v_said) - 1 AND sa_date(v_said) + 14 THEN RETURN 'skip_invalid'; END IF;
  IF p_strip IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ground_strip s WHERE s.id = p_strip AND s.ground_id = p_ground) THEN RETURN 'no_such_strip'; END IF;
  IF NOT EXISTS (SELECT 1 FROM ground_work w WHERE w.id = p_rain AND w.ground_id = p_ground AND w.kind = 'rain') THEN RETURN 'no_such_rain'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ground_routine:' || p_ground, 0));
  SELECT * INTO k FROM ground_routine_skip x WHERE x.id = p_id;
  IF FOUND THEN RETURN CASE WHEN k.said_by = v_me AND k.ground_id = p_ground THEN 'already' ELSE 'skip_invalid' END; END IF;
  SELECT max(x.said_at) INTO v_last FROM ground_routine_skip x
   WHERE x.said_by = v_me AND x.received_at > now() - interval '2 minutes' AND x.said_at BETWEEN v_said AND v_said + interval '1 minute';
  INSERT INTO ground_routine_skip (id, ground_id, strip_id, day, kind, rain_id, skip, said_by, said_at)
  VALUES (p_id, p_ground, p_strip, p_day, 'water', p_rain, p_skip, v_me, coalesce(v_last + interval '1 millisecond', v_said));
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** His answers for today and the days to come, and which rain each was to; the last said of each day and place. */
CREATE OR REPLACE FUNCTION ground_routine_skips(p_ground uuid) RETURNS TABLE (id uuid, ground_id uuid, strip_id uuid, day date, kind text, rain_id uuid, skip boolean, said_by text, said_at timestamptz) AS $$
  SELECT DISTINCT ON (k.ground_id, k.strip_id, k.day, k.kind, k.rain_id) k.id, k.ground_id, k.strip_id, k.day, k.kind, k.rain_id, k.skip, (SELECT u.name FROM app_user u WHERE u.id = k.said_by), k.said_at
    FROM ground_routine_skip k WHERE k.ground_id = ANY ((SELECT ground_routine_grounds(p_ground))::uuid[]) AND k.day >= sa_today()
   ORDER BY k.ground_id, k.strip_id, k.day, k.kind, k.rain_id, k.said_at DESC, k.received_at DESC, k.id DESC
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What stops the work, on this ground or (`everywhere`) on all the school's: `kind`, `machine` for something broken, `note`,
 * `agoMs` for one that began before he tapped, and `endsAt` where he knows it.
 * → done | already | not_permitted | no_such_ground | limit_invalid | too_old
 */
CREATE OR REPLACE FUNCTION ground_limit_say(p_id uuid, p_ground uuid, p_limit jsonb, p_held_ms bigint) RETURNS text AS $$
DECLARE v_school uuid; v_me uuid := app_user_id(); v_said timestamptz; x ground_limit%ROWTYPE; nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT g.school_id INTO v_school FROM ground g WHERE g.id = p_ground;
  IF v_me IS NULL OR v_school IS NULL THEN RETURN 'no_such_ground'; END IF;
  IF app_pad_scoped() OR NOT app_can('facility.manage', v_school, '*', nil, nil) THEN RETURN 'not_permitted'; END IF;
  IF p_id IS NULL OR jsonb_typeof(p_limit) IS DISTINCT FROM 'object' THEN RETURN 'limit_invalid'; END IF;
  IF p_held_ms > 31 * 86400000::bigint THEN RETURN 'too_old'; END IF;
  v_said := now() - make_interval(secs => greatest(coalesce(p_held_ms, 0), 0) / 1000.0);
  PERFORM pg_advisory_xact_lock(hashtextextended('ground_limit:' || v_school, 0));
  SELECT * INTO x FROM ground_limit l WHERE l.id = p_id;
  IF FOUND THEN RETURN CASE WHEN x.said_by = v_me AND x.school_id = v_school THEN 'already' ELSE 'limit_invalid' END; END IF;
  BEGIN
    IF (p_limit ->> 'agoMs')::bigint NOT BETWEEN 0 AND 31 * 86400000::bigint OR (p_limit ->> 'endsAt')::timestamptz > v_said + interval '400 days' THEN RETURN 'limit_invalid'; END IF;
    INSERT INTO ground_limit (id, school_id, ground_id, kind, machine, note, starts_at, ends_at, said_by, said_at)
    VALUES (p_id, v_school, CASE WHEN (p_limit ->> 'everywhere')::boolean THEN NULL ELSE p_ground END, p_limit ->> 'kind', p_limit ->> 'machine', nullif(btrim(p_limit ->> 'note'), ''),
            v_said - make_interval(secs => coalesce((p_limit ->> 'agoMs')::bigint, 0) / 1000.0), (p_limit ->> 'endsAt')::timestamptz, v_me, v_said);
  EXCEPTION WHEN check_violation OR not_null_violation OR data_exception THEN RETURN 'limit_invalid';
  END;
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** It is back, whoever keeps the ground says so; or, `p_undo`, he tapped it by mistake, until midnight and his own alone. → done | already | not_permitted | no_such_limit | day_over */
CREATE OR REPLACE FUNCTION ground_limit_end(p_id uuid, p_undo boolean, p_held_ms bigint) RETURNS text AS $$
DECLARE x ground_limit%ROWTYPE; v_me uuid := app_user_id(); v_at timestamptz := now() - make_interval(secs => least(greatest(coalesce(p_held_ms, 0), 0), 31 * 86400000::bigint) / 1000.0);
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT * INTO x FROM ground_limit l WHERE l.id = p_id;
  IF NOT FOUND OR v_me IS NULL OR app_pad_scoped() OR NOT app_can('facility.manage', x.school_id, '*', nil, nil) THEN RETURN 'no_such_limit'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ground_limit:' || x.school_id, 0));
  SELECT * INTO x FROM ground_limit l WHERE l.id = p_id;
  IF x.undone_at IS NOT NULL THEN RETURN 'already'; END IF;
  IF p_undo THEN
    IF x.said_by <> v_me THEN RETURN 'not_permitted'; END IF;
    v_at := greatest(v_at, x.said_at);
    IF sa_date(v_at) <> sa_date(x.said_at) THEN RETURN 'day_over'; END IF;
    UPDATE ground_limit l SET undone_at = v_at WHERE l.id = p_id;
    RETURN 'done';
  END IF;
  v_at := greatest(v_at, x.starts_at);
  IF x.ended_by IS NOT NULL OR x.ends_at <= v_at THEN RETURN 'already'; END IF;
  UPDATE ground_limit l SET ends_at = v_at, ended_by = v_me WHERE l.id = p_id;
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What stops the work on these grounds, or did in the last two weeks: by whom, from when to when. One for every ground of a school has no ground. */
CREATE OR REPLACE FUNCTION ground_limit_list(p_ground uuid)
RETURNS TABLE (id uuid, school_id uuid, ground_id uuid, kind text, machine text, note text, starts_at timestamptz, ends_at timestamptz, said_by text, said_at timestamptz, mine boolean, ended_by text) AS $$
  WITH k AS MATERIALIZED (SELECT ground_routine_grounds(p_ground) AS ids)
  SELECT l.id, l.school_id, l.ground_id, l.kind, l.machine, l.note, l.starts_at, l.ends_at, (SELECT u.name FROM app_user u WHERE u.id = l.said_by), l.said_at, l.said_by = app_user_id(), (SELECT u.name FROM app_user u WHERE u.id = l.ended_by)
    FROM ground_limit l, k
   WHERE l.undone_at IS NULL AND coalesce(l.ends_at, 'infinity') > now() - interval '14 days'
     AND (l.ground_id = ANY (k.ids) OR (l.ground_id IS NULL AND l.school_id IN (SELECT g.school_id FROM ground g WHERE g.id = ANY (k.ids))))
   ORDER BY l.starts_at DESC, l.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; t text; r text; p record;
  app constant text[] := ARRAY['ground_work_record(uuid,uuid,jsonb,bigint)', 'ground_work_on_strips(uuid)', 'ground_routine_put(uuid,uuid,uuid,jsonb,bigint)', 'ground_routine_list(uuid)', 'ground_routine_offer(uuid)',
    'ground_routine_skip_say(uuid,uuid,uuid,date,uuid,boolean,bigint)', 'ground_routine_skips(uuid)', 'ground_limit_say(uuid,uuid,jsonb,bigint)', 'ground_limit_end(uuid,boolean,bigint)', 'ground_limit_list(uuid)'];
  own constant text[] := ARRAY['ground_routine_kept()', 'ground_staff_here(uuid)', 'ground_routine_grounds(uuid)'];
  tables constant text[] := ARRAY['ground_routine', 'ground_routine_skip', 'ground_limit'];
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
      RAISE EXCEPTION 'db/247: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, scrbrd_app', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON %I FROM %I', t, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_policy x WHERE x.polrelid = t::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = t::regclass AND a.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/247: % is reachable by somebody other than its owner', t;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
