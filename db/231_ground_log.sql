-- ══════════════════════════════════════════════════════════════════
--  231 · The ground staff's log: what was done, when, and by whom
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/GROUND_STAFF.md §2.2, §2.5 and §5, slice 2, and Kameel's
-- calls of 25 Dec 2026: the director may see what was done and when, by name; no
-- location is taken, and nobody is shown a count of what was missed.
--
-- WHAT AN ENTRY IS. One thing done to ONE GROUND: watered, rolled, mown, covers on or
-- off, marked, repaired, fed or sprayed, rain in the gauge; or one line of the
-- match-day list looked at (`check`). Nothing beyond the kind is required. The time on
-- it is when it was DONE, worked out from how long the phone kept it and never from the
-- phone's clock. The office may enter it for the man who did it: the row holds both.
--
-- NOTHING IS ERASED. Whoever made an entry may undo it until midnight, South African
-- time: it stays, with when it was undone. After that it is corrected: a new entry that
-- names the one it replaces, both kept, the newer one read. `none` is the correction
-- that says it was never done. A trigger refuses every other change, the owner's too.
--
-- NEW
--   ground_work          the log. Closed: written and read only through below.
--   ground_work_put      what the log last wrote on ground_condition, and what somebody
--                        had said there by hand, so that an undo puts it back. Closed.
--   ground_work_stands / _on_condition / _kept   the owner's alone.
--   ground_work_record(...)   facility.manage at the ground's school.
--   ground_work_undo(...)     whoever made the entry, while he still holds it.
--   ground_work_list(...)     facility.manage: the director, the office, the ground staff.
--   ground_work_staff(uuid)   the ground staff to choose from, for whoever enters it for them.
--   ground_keep_off()         "Sprayed Tue 15:00: keep off until Wed 15:00", for whoever
--                             holds facility.read at the ground's own school. No name.
-- A visiting school reads nothing here. No new capability, role or policy. No existing
-- body changes. Run it again: no change.

CREATE TABLE IF NOT EXISTS ground_work (
  id             uuid PRIMARY KEY,                          -- made on the phone: a resend is one row
  ground_id      uuid NOT NULL REFERENCES ground(id),
  kind           text NOT NULL,
  part           text,
  method         text,
  minutes        smallint CHECK (minutes BETWEEN 1 AND 1440),
  mm             numeric(5,1) CHECK (mm BETWEEN 0 AND 500),
  weight_kg      smallint CHECK (weight_kg BETWEEN 1 AND 20000),
  height_mm      smallint CHECK (height_mm BETWEEN 0 AND 200),
  wet            boolean,
  answer         text,
  note           text CHECK (length(note) BETWEEN 1 AND 500),
  keep_off_until timestamptz,
  rain_from      timestamptz,
  rain_to        timestamptz,
  done_at        timestamptz NOT NULL,
  done_by        uuid REFERENCES app_user(id),
  done_by_name   text CHECK (length(done_by_name) BETWEEN 2 AND 60),
  entered_by     uuid NOT NULL REFERENCES app_user(id),
  said_at        timestamptz NOT NULL,                      -- when it was tapped
  received_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  corrects       uuid REFERENCES ground_work(id),
  undone_at      timestamptz,
  CONSTRAINT ground_work_who  CHECK (num_nonnulls(done_by, done_by_name) = 1),
  CONSTRAINT ground_work_rain CHECK (rain_from <= rain_to),
  CONSTRAINT ground_work_time CHECK (done_at <= said_at AND keep_off_until >= done_at AND undone_at >= said_at),
  -- Each kind holds its own answers and nobody else's.
  CONSTRAINT ground_work_fits CHECK (coalesce(CASE kind
    WHEN 'water'      THEN part IS NULL AND coalesce(method IN ('by_hand', 'sprinkler', 'borehole', 'tanker'), true)
    WHEN 'roll'       THEN part IS NULL AND coalesce(method IN ('light', 'heavy'), true)
    WHEN 'mow'        THEN method IS NULL AND coalesce(part IN ('pitch', 'outfield'), true)
    WHEN 'covers'     THEN method IN ('on', 'off') AND coalesce(part IN ('pitch', 'run_ups', 'square'), true)
    WHEN 'mark'       THEN method IS NULL AND coalesce(part IN ('creases', 'boundary'), true)
    WHEN 'repair'     THEN method IS NULL AND coalesce(part IN ('foot_holes', 'ends', 'outfield', 'sprinkler', 'sightscreen'), true)
    WHEN 'feed_spray' THEN part IS NULL AND coalesce(method IN ('fed', 'sprayed'), true)
    WHEN 'rain'       THEN part IS NULL AND method IS NULL
    WHEN 'check'      THEN method IS NULL AND answer IN ('ok', 'not_ok', 'not_here') AND part IN ('pitch', 'outfield', 'boundary', 'stumps',
                             'sightscreens', 'covers', 'changing_rooms', 'toilets', 'drinking_water', 'shade', 'first_aid', 'ambulance')
    WHEN 'none'       THEN corrects IS NOT NULL AND part IS NULL AND method IS NULL
    ELSE false END, false)
    AND (minutes IS NULL OR kind IN ('water', 'roll')) AND (weight_kg IS NULL OR kind = 'roll') AND (height_mm IS NULL OR kind = 'mow')
    AND (wet IS NULL OR kind = 'covers') AND (answer IS NULL OR kind = 'check') AND (keep_off_until IS NULL OR kind = 'feed_spray')
    AND (num_nonnulls(mm, rain_from, rain_to) = 0 OR kind = 'rain'))
);
CREATE INDEX IF NOT EXISTS ground_work_day_ix ON ground_work (ground_id, done_at DESC);
-- One correction of an entry stands; undone, the entry can be corrected again.
CREATE UNIQUE INDEX IF NOT EXISTS ground_work_corrects_ix ON ground_work (corrects) WHERE corrects IS NOT NULL AND undone_at IS NULL;
COMMENT ON TABLE ground_work IS 'db/231: what was done to a ground, when, and by whom. Append only, but for undone_at. No location, ever.';

CREATE TABLE IF NOT EXISTS ground_work_put (
  ground_id   uuid PRIMARY KEY REFERENCES ground(id) ON DELETE CASCADE,
  made        boolean NOT NULL,                             -- the record itself was made by the log
  hand_rolled date, hand_roller text, hand_mown date,       -- as somebody said it, with no entry
  put_rolled  date, put_roller  text, put_mown  date        -- as the log last wrote it
);

/** Nothing deletes, and one change alone is taken: undone, once. */
CREATE OR REPLACE FUNCTION ground_work_kept() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.undone_at IS NULL AND NEW.undone_at IS NOT NULL AND to_jsonb(NEW) - 'undone_at' = to_jsonb(OLD) - 'undone_at' THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'ground_work is append-only: an entry is undone or corrected, never %d (db/231)', lower(TG_OP) USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER ground_work_kept BEFORE UPDATE OR DELETE ON ground_work FOR EACH ROW EXECUTE FUNCTION ground_work_kept();
CREATE OR REPLACE TRIGGER ground_work_whole BEFORE TRUNCATE ON ground_work FOR EACH STATEMENT EXECUTE FUNCTION ground_work_kept();
ALTER TABLE ground_work ENABLE ALWAYS TRIGGER ground_work_kept;
ALTER TABLE ground_work ENABLE ALWAYS TRIGGER ground_work_whole;

/** The entries of a ground that are read: not undone, and not replaced by a correction that stands. */
CREATE OR REPLACE FUNCTION ground_work_stands(p_ground uuid) RETURNS SETOF ground_work AS $$
  SELECT w.* FROM ground_work w
   WHERE w.ground_id = p_ground AND w.undone_at IS NULL AND w.kind <> 'none'
     AND NOT EXISTS (SELECT 1 FROM ground_work c WHERE c.corrects = w.id AND c.undone_at IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The ground's standing record made to agree with the log: last rolled and by which
 * roller, last mown. What somebody had said there by hand is held beside it, and comes
 * back when the entry that covered it is undone. The rest of the record, and when it
 * was reported, are left alone.
 */
CREATE OR REPLACE FUNCTION ground_work_on_condition(p_ground uuid) RETURNS void AS $$
DECLARE c ground_condition%ROWTYPE; b ground_work_put%ROWTYPE; v_there boolean; v_rolled date; v_roller text; v_mown date; v_day date; v_method text;
BEGIN
  SELECT * INTO c FROM ground_condition x WHERE x.ground_id = p_ground FOR UPDATE;
  v_there := FOUND;
  SELECT * INTO b FROM ground_work_put x WHERE x.ground_id = p_ground FOR UPDATE;
  IF NOT FOUND THEN b.ground_id := p_ground; b.made := NOT v_there; END IF;
  -- Changed since the log wrote it, or never written by the log: that is somebody's own word.
  IF (c.last_rolled, c.roller) IS DISTINCT FROM (b.put_rolled, b.put_roller) THEN b.hand_rolled := c.last_rolled; b.hand_roller := c.roller; END IF;
  IF c.last_mown IS DISTINCT FROM b.put_mown THEN b.hand_mown := c.last_mown; END IF;

  v_rolled := b.hand_rolled; v_roller := b.hand_roller; v_mown := b.hand_mown;
  SELECT (w.done_at AT TIME ZONE 'Africa/Johannesburg')::date, w.method INTO v_day, v_method
    FROM ground_work_stands(p_ground) w WHERE w.kind = 'roll' ORDER BY w.done_at DESC, w.received_at DESC LIMIT 1;
  IF v_day >= coalesce(v_rolled, v_day) THEN v_rolled := v_day; v_roller := v_method; END IF;
  SELECT max((w.done_at AT TIME ZONE 'Africa/Johannesburg')::date) INTO v_day FROM ground_work_stands(p_ground) w WHERE w.kind = 'mow';
  v_mown := greatest(v_mown, v_day);

  IF v_there THEN
    UPDATE ground_condition x SET last_rolled = v_rolled, roller = v_roller, last_mown = v_mown
     WHERE x.ground_id = p_ground AND (x.last_rolled, x.roller, x.last_mown) IS DISTINCT FROM (v_rolled, v_roller, v_mown);
    -- A record the log made, with nothing left on it, is put back to none.
    IF b.made THEN
      DELETE FROM ground_condition x WHERE x.ground_id = p_ground
         AND num_nonnulls(x.moisture_pct, x.grass_mm, x.roller, x.outfield, x.drainage_min, x.last_rolled, x.last_mown, x.notes) = 0;
    END IF;
  ELSIF num_nonnulls(v_rolled, v_roller, v_mown) > 0 THEN
    b.made := true;
    INSERT INTO ground_condition (ground_id, school_id, roller, last_rolled, last_mown, reported_by)
    SELECT g.id, g.school_id, v_roller, v_rolled, v_mown, app_user_id() FROM ground g WHERE g.id = p_ground;
  END IF;
  INSERT INTO ground_work_put AS p VALUES (p_ground, b.made, b.hand_rolled, b.hand_roller, b.hand_mown, v_rolled, v_roller, v_mown)
  ON CONFLICT (ground_id) DO UPDATE SET made = excluded.made, hand_rolled = excluded.hand_rolled, hand_roller = excluded.hand_roller, hand_mown = excluded.hand_mown,
    put_rolled = excluded.put_rolled, put_roller = excluded.put_roller, put_mown = excluded.put_mown;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * One entry. `p_entry` holds the kind and what was said of it, and may hold `corrects`
 * (the entry it replaces), `agoMs` (done that long before he tapped), `safeNow` (children
 * may walk on it from this tap) and, from somebody entering it for another, `byId` or `byName`. `p_held_ms` is how long the phone kept it.
 * → done | already | not_permitted | no_such_ground | no_such_entry | entry_invalid | who_invalid | too_old | already_corrected | already_undone
 */
CREATE OR REPLACE FUNCTION ground_work_record(p_id uuid, p_ground uuid, p_entry jsonb, p_held_ms bigint)
RETURNS TABLE (code text, done_at timestamptz) AS $$
DECLARE
  v_school uuid; v_me uuid := app_user_id(); v_said timestamptz; v_done timestamptz; v_last timestamptz; v_by uuid; v_name text; v_keep timestamptz;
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
                             done_at, done_by, done_by_name, entered_by, said_at, corrects)
    VALUES (p_id, p_ground, p_entry ->> 'kind', p_entry ->> 'part', p_entry ->> 'method', (p_entry ->> 'minutes')::smallint, (p_entry ->> 'mm')::numeric,
            (p_entry ->> 'weightKg')::smallint, (p_entry ->> 'heightMm')::smallint, (p_entry ->> 'wet')::boolean, p_entry ->> 'answer', nullif(btrim(p_entry ->> 'note'), ''),
            v_keep, (p_entry ->> 'rainFrom')::timestamptz, (p_entry ->> 'rainTo')::timestamptz, v_done, v_by, v_name, v_me, v_said, o.id);
  EXCEPTION WHEN check_violation OR not_null_violation OR data_exception THEN
    RETURN QUERY SELECT 'entry_invalid', NULL::timestamptz; RETURN;
  END;
  IF p_entry ->> 'kind' IN ('roll', 'mow') OR o.kind IN ('roll', 'mow') THEN PERFORM ground_work_on_condition(p_ground); END IF;
  RETURN QUERY SELECT 'done', v_done;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** He takes back his own, until midnight of the day he made it. → done | already | not_permitted | no_such_entry | day_over | already_corrected */
CREATE OR REPLACE FUNCTION ground_work_undo(p_id uuid, p_held_ms bigint) RETURNS text AS $$
DECLARE w ground_work%ROWTYPE; v_at timestamptz := now() - make_interval(secs => least(greatest(coalesce(p_held_ms, 0), 0), 31 * 86400000::bigint) / 1000.0);
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT * INTO w FROM ground_work x WHERE x.id = p_id;
  IF NOT FOUND OR app_user_id() IS NULL OR app_pad_scoped()
     OR NOT app_can('facility.manage', (SELECT g.school_id FROM ground g WHERE g.id = w.ground_id), '*', nil, nil) THEN RETURN 'no_such_entry'; END IF;
  IF w.entered_by <> app_user_id() THEN RETURN 'not_permitted'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ground_work:' || w.ground_id, 0));
  SELECT * INTO w FROM ground_work x WHERE x.id = p_id;
  IF w.undone_at IS NOT NULL THEN RETURN 'already'; END IF;
  IF EXISTS (SELECT 1 FROM ground_work x WHERE x.corrects = p_id AND x.undone_at IS NULL) THEN RETURN 'already_corrected'; END IF;
  v_at := greatest(v_at, w.said_at);
  IF (v_at AT TIME ZONE 'Africa/Johannesburg')::date <> (w.said_at AT TIME ZONE 'Africa/Johannesburg')::date THEN RETURN 'day_over'; END IF;
  UPDATE ground_work x SET undone_at = v_at WHERE x.id = p_id;
  PERFORM ground_work_on_condition(w.ground_id);
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The ground staff at a ground's school, for whoever enters it for one of them. Nobody without facility.manage there is answered. */
CREATE OR REPLACE FUNCTION ground_work_staff(p_ground uuid) RETURNS TABLE (id uuid, name text) AS $$
  SELECT DISTINCT u.id, u.name FROM ground g
    JOIN role_assignment a ON a.school_id = g.school_id AND a.role = 'facilities' AND a.active AND a.revoked_at IS NULL
     AND coalesce(a.valid_from, sa_today()) <= sa_today() AND coalesce(a.valid_until, sa_today() + 1) > sa_today() AND coalesce(a.expires_at, 'infinity') > now()
    JOIN app_user u ON u.id = a.person_id AND u.active
   WHERE g.id = p_ground AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND app_can('facility.manage', g.school_id, '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
   ORDER BY u.name, u.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The log, newest first, for whoever holds facility.manage at the ground's school: the
 * last `p_days` days, and older, the latest of each kind each man did (what his next tap
 * starts from), the latest answer to each line, and any "keep off" that still stands.
 * Undone and corrected entries are in it, and say so. Nobody else is answered: 42501.
 */
CREATE OR REPLACE FUNCTION ground_work_list(p_ground uuid, p_days integer)
RETURNS TABLE (id uuid, ground_id uuid, kind text, part text, method text, minutes smallint, mm numeric, weight_kg smallint, height_mm smallint, wet boolean,
               answer text, note text, keep_off_until timestamptz, rain_from timestamptz, rain_to timestamptz, done_at timestamptz, said_at timestamptz,
               done_by text, entered_by text, mine boolean, own boolean, corrects uuid, corrected_by uuid, undone_at timestamptz) AS $$
DECLARE v_grounds uuid[];
BEGIN
  IF app_user_id() IS NOT NULL AND NOT app_pad_scoped() THEN
    SELECT array_agg(g.id) INTO v_grounds FROM ground g
      JOIN (SELECT s.id FROM school s WHERE app_can('facility.manage', s.id, '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)) k
        ON k.id = g.school_id
     WHERE p_ground IS NULL OR g.id = p_ground;
  END IF;
  IF v_grounds IS NULL THEN RAISE EXCEPTION 'not_permitted' USING ERRCODE = 'insufficient_privilege'; END IF;
  RETURN QUERY
  WITH x AS (
    SELECT w.*, r.id AS by_correction, w.undone_at IS NULL AND r.id IS NULL AND w.kind <> 'none' AS stands
      FROM ground_work w LEFT JOIN ground_work r ON r.corrects = w.id AND r.undone_at IS NULL
     WHERE w.ground_id = ANY (v_grounds)
  ), latest AS (
    SELECT DISTINCT ON (y.ground_id, y.kind, CASE WHEN y.kind = 'check' THEN y.part ELSE coalesce(y.done_by::text, y.done_by_name) END) y.id FROM x y WHERE y.stands
     ORDER BY y.ground_id, y.kind, CASE WHEN y.kind = 'check' THEN y.part ELSE coalesce(y.done_by::text, y.done_by_name) END, y.done_at DESC, y.received_at DESC
  )
  SELECT x.id, x.ground_id, x.kind, x.part, x.method, x.minutes, x.mm, x.weight_kg, x.height_mm, x.wet, x.answer, x.note, x.keep_off_until, x.rain_from, x.rain_to,
         x.done_at, x.said_at, coalesce(x.done_by_name, (SELECT u.name FROM app_user u WHERE u.id = x.done_by)),
         CASE WHEN x.entered_by IS DISTINCT FROM x.done_by THEN (SELECT u.name FROM app_user u WHERE u.id = x.entered_by) END,
         x.entered_by = app_user_id(), coalesce(x.done_by = app_user_id(), false), x.corrects, x.by_correction, x.undone_at
    FROM x
   WHERE x.done_at >= (sa_today() - (least(greatest(coalesce(p_days, 14), 1), 400) - 1))::timestamp AT TIME ZONE 'Africa/Johannesburg'
      OR x.said_at >= sa_today()::timestamp AT TIME ZONE 'Africa/Johannesburg'
      OR x.id IN (SELECT l.id FROM latest l)
      OR (x.stands AND x.kind = 'feed_spray' AND coalesce(x.keep_off_until, 'infinity') > now())
   ORDER BY x.done_at DESC, x.received_at DESC, x.id;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Where children keep off, and until when: a ground's own feed or spray, its field's, or
 * one on a pitch of it. With no time given it stands until he gives one. No name, no
 * product, no note. Read under facility.read at the ground's own school.
 */
CREATE OR REPLACE FUNCTION ground_keep_off() RETURNS TABLE (ground_id uuid, work_id uuid, until timestamptz, sentence text) AS $$
  WITH f AS (
    SELECT w.id, w.ground_id, g.name, g.parent_id, g.school_id, w.keep_off_until AS til, w.method, w.done_at,
           CASE WHEN w.done_at > now() - interval '6 days' THEN 'Dy HH24:MI' ELSE 'Dy FMDD Mon HH24:MI' END AS fd,
           CASE WHEN w.keep_off_until < now() + interval '6 days' THEN 'Dy HH24:MI' ELSE 'Dy FMDD Mon HH24:MI' END AS fu
      FROM ground_work w JOIN ground g ON g.id = w.ground_id
     WHERE w.kind = 'feed_spray' AND w.undone_at IS NULL AND coalesce(w.keep_off_until, 'infinity') > now()
       AND NOT EXISTS (SELECT 1 FROM ground_work c WHERE c.corrects = w.id AND c.undone_at IS NULL)
  )
  SELECT g.id, f.id, f.til,
         CASE f.method WHEN 'sprayed' THEN 'Sprayed ' WHEN 'fed' THEN 'Fed ' ELSE 'Fed or sprayed ' END || to_char(f.done_at AT TIME ZONE 'Africa/Johannesburg', f.fd)
           || CASE WHEN f.ground_id = g.id THEN '' ELSE ', ' || f.name END
           || coalesce(': keep off until ' || to_char(f.til AT TIME ZONE 'Africa/Johannesburg', f.fu) || '.', '. Ask the groundsman before using this field.')
    FROM f JOIN ground g ON g.id IN (f.ground_id, f.parent_id) OR g.parent_id = f.ground_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND app_can('facility.read', g.school_id, '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
   ORDER BY g.id, f.til DESC NULLS FIRST, f.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; t text; r text; p record;
  app constant text[] := ARRAY['ground_work_record(uuid,uuid,jsonb,bigint)', 'ground_work_undo(uuid,bigint)', 'ground_work_staff(uuid)', 'ground_work_list(uuid,integer)', 'ground_keep_off()'];
  own constant text[] := ARRAY['ground_work_kept()', 'ground_work_stands(uuid)', 'ground_work_on_condition(uuid)'];
  tables constant text[] := ARRAY['ground_work', 'ground_work_put'];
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
      RAISE EXCEPTION 'db/231: % is not a pinned definer for the application alone', f;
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
      RAISE EXCEPTION 'db/231: % is reachable by somebody other than its owner', t;
    END IF;
  END LOOP;
END $grants$;
