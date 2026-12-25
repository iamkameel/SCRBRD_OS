-- ══════════════════════════════════════════════════════════════════
--  229 · Where he is going, who is driving, who is on the bus
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 25 Dec 2026: every role gets what its Saturday needs.
--
--   fixture_ground_name(match)  the ground's NAME and nothing else of it, to whoever may
--       read the fixture: staff, officials and followers, a pupil of either side, the
--       family of a boy at either end, and the driver of a live trip to it. The ground's
--       row stays under facility.read, so a visiting family learns where, and no more.
--   school_drivers()            the live drivers of each school whose buses the caller
--       books (transport.manage): the school, the id and the name.
--   trip_driver_name(trip)      who is driving, to whoever may read the trip.
--   trip_manifest_state(trip)   why a list is or isn't there: how many boys are on the
--       team sheet, how many have nobody to ring, and the day it opens. Never a name.
--       The list itself is trip_contacts() (db/116), unchanged.
--   trip_change_told()          a booked trip's time changed: that side's families, boys and
--       staff who read the trip are told once, with the old and the new time. Its driver is
--       told by name, of a new time or another vehicle, or both in one. Nobody else hears of
--       a vehicle, and a trip put straight after its day tells nobody. A bus called off, and
--       one put back on, is told the same people once each way.
--   trip_back_on()              a bus put back on comes back without a driver who has left, or
--       whose clearance has lapsed, since it was called off.
--   trip_return_set(trip, at)   the return time and nothing else, once the bus has left, by its
--       named driver or whoever books it, until six hours after the time it was due back.
--   load_entry_take_back(entry)  a bowling load recorded for the wrong boy, or never bowled,
--       taken back by whoever recorded it or may record it for him. The row stays, marked with
--       who and when; load_day, which every figure of load is read from, leaves it out.
--
-- fixture_ground_name() and trip_driver_name() repeat the read policies of `match` and
-- `trip`, because a definer is not held by them; db/99 §209 holds them to the policies,
-- reader by reader. One restrictive policy, notification_bus_change, keeps a bus's notice
-- from the school's other drivers, who hold transport.read and read no trip but their own.
--
-- One existing body changes, trip_vehicle_fits() (db/08): a vehicle taken off the register no
-- longer stops its trip being called off, or the return time of a bus already on the road
-- being put right; and one put back on is checked for cover as at the booking. One view
-- changes, load_day (db/60), and load_entry gains two columns. No capability changes.
--
-- TO PASTE: after db/227, as the schema owner, as one run. Safe to paste twice.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('trip_contacts(uuid)') IS NULL OR to_regprocedure('trip_driven_matches()') IS NULL
     OR to_regprocedure('trip_fixture_driver_only(uuid)') IS NULL OR to_regprocedure('my_fixture_ends(text)') IS NULL
     OR to_regprocedure('person_live_at(uuid,uuid,text[])') IS NULL OR to_regprocedure('pupil_side_on(text,uuid,text,uuid,uuid)') IS NULL
     OR to_regprocedure('app_pad_scoped()') IS NULL OR to_regprocedure('clearance_status(uuid,uuid,text)') IS NULL
     OR to_regprocedure('fixture_reach(text,uuid)') IS NULL OR to_regclass('notification') IS NULL
     OR to_regclass('load_day') IS NULL OR to_regprocedure('player_departed_reader_kept(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/229 needs db/41, db/60, db/106, db/116, db/129 and db/180: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'trip'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/229: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF coalesce((SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure('trip_vehicle_fits()')), '')
     <> ALL (ARRAY['fd3e2ca1d74ea3d705bfcb6d9172623f', '8e21a0c9017c1aeed184ed725c103737']) THEN
    RAISE EXCEPTION 'db/229: trip_vehicle_fits is neither the earlier file''s body nor this file''s own; read what changed it before pasting';
  END IF;
END $guard$;

/** The ground's name, to whoever reads the fixture (match_read, arm by arm) or drives a live trip to it. */
CREATE OR REPLACE FUNCTION fixture_ground_name(p_match uuid) RETURNS text AS $$
  SELECT g.name
    FROM match m JOIN ground g ON g.id = m.ground_id
   CROSS JOIN LATERAL (SELECT NOT app_reader_is_pupil() AS grown, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid AS nobody) x
   WHERE m.id = p_match AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND ((app_can('fixture.read', m.school_id, m.team_code, x.nobody, m.id)
           AND (x.grown OR pupil_side_on('fixture.read', m.school_id, m.team_code, x.nobody, m.id)))
          OR (m.away_school_id IS NOT NULL AND app_can('fixture.read', m.away_school_id, m.away_team_code, x.nobody, m.id)
              AND (x.grown OR pupil_side_on('fixture.read', m.away_school_id, m.away_team_code, x.nobody, m.id)))
          OR m.id IN (SELECT r.match_id FROM my_fixture_ends('fixture.read') r)
          OR m.id IN (SELECT trip_driven_matches()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who may be named on a bus: the live drivers of each school whose buses the caller books. */
CREATE OR REPLACE FUNCTION school_drivers() RETURNS TABLE (school_id uuid, id uuid, name text) AS $$
  SELECT DISTINCT a.school_id, u.id, u.name
    FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
   WHERE a.role = 'driver' AND NOT app_pad_scoped()
     AND app_can('transport.manage', a.school_id, '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
     AND person_live_at(u.id, a.school_id, ARRAY['driver'])
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who is driving, to whoever may read the trip: trip_read, trip_driver_own_read and the two that narrow them. */
CREATE OR REPLACE FUNCTION trip_driver_name(p_trip uuid) RETURNS text AS $$
  SELECT u.name
    FROM trip t JOIN app_user u ON u.id = t.driver_id JOIN match m ON m.id = t.match_id
   CROSS JOIN LATERAL (SELECT NOT app_reader_is_pupil() AS grown, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid AS nobody) x
   WHERE t.id = p_trip AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND (t.driver_id = app_user_id() OR NOT trip_fixture_driver_only(t.match_id))
     AND ((t.driver_id = app_user_id()
           AND app_can('transport.read', t.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id))
       OR (((app_can('transport.read', t.school_id, m.team_code, x.nobody, m.id)
             AND (x.grown OR pupil_side_on('transport.read', t.school_id, m.team_code, x.nobody, m.id)))
            OR (m.id, t.school_id, coalesce(m.team_code, '')) IN
               (SELECT r.match_id, r.school_id, coalesce(r.team_code, '') FROM my_fixture_ends('transport.read') r))
       AND ((app_can('fixture.read', m.school_id, m.team_code, x.nobody, m.id)
             AND (x.grown OR pupil_side_on('fixture.read', m.school_id, m.team_code, x.nobody, m.id)))
            OR (m.away_school_id IS NOT NULL AND app_can('fixture.read', m.away_school_id, m.away_team_code, x.nobody, m.id)
                AND (x.grown OR pupil_side_on('fixture.read', m.away_school_id, m.away_team_code, x.nobody, m.id)))
            OR m.id IN (SELECT r.match_id FROM my_fixture_ends('fixture.read') r)
            OR m.id IN (SELECT trip_driven_matches()))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Why there is a list of who is on the bus, or isn't, in the words of trip_contacts()'s own rule:
 *   open        there is one, and this reader is shown it
 *   no_sheet    no boy of the school whose bus it is is on the team sheet yet
 *   not_yet     it opens to him on `opens_on` (the driver the day before, the coordinator on the day)
 *   over        it has closed to him again
 *   cancelled   the trip is off
 *   not_shown   it is not his to read
 * No row at all to a pupil, a parent, or anybody who can't read the trip as staff.
 */
CREATE OR REPLACE FUNCTION trip_manifest_state(p_trip uuid)
RETURNS TABLE (state text, on_sheet integer, nobody_to_ring integer, opens_on date) AS $$
DECLARE
  t trip%ROWTYPE; m match%ROWTYPE; v_driver boolean; v_coord boolean; v_each boolean; v_on int; v_none int; v_from date; v_to date;
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT * INTO t FROM trip x WHERE x.id = p_trip;
  SELECT * INTO m FROM match x WHERE x.id = t.match_id;
  IF t.id IS NULL OR m.id IS NULL OR app_user_id() IS NULL OR app_pad_scoped() THEN RETURN; END IF;
  v_driver := coalesce(t.driver_id = app_user_id(), false) AND app_can('transport.drive', t.school_id, coalesce(m.team_code, '*'), nil, m.id);
  v_coord  := app_can('transport.manifest.read', t.school_id, coalesce(m.team_code, '*'), nil, m.id)
              AND app_can('transport.manage', t.school_id, coalesce(m.team_code, '*'), nil, m.id);
  IF NOT v_driver AND (app_reader_is_pupil() OR trip_fixture_driver_only(m.id)
                       OR NOT app_can('fixture.read', t.school_id, m.team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)
                       OR NOT app_can('transport.read', t.school_id, m.team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)) THEN RETURN; END IF;

  SELECT count(*), count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM emergency_contact c WHERE c.player_id = p.id AND c.active)),
         coalesce(bool_or(app_can('player.emergency.read', p.school_id, p.team_code, p.id, nil)), false)
    INTO v_on, v_none, v_each
    FROM match_squad s JOIN player p ON p.id = s.player_id
   WHERE s.match_id = m.id AND NOT s.withdrawn AND p.school_id = t.school_id;

  -- The driver's window is a day wider at each end than the coordinator's (trip_contacts()).
  v_from := coalesce(sa_date(t.depart_at), sa_date(m.starts_at)) - CASE WHEN v_driver THEN 1 ELSE 0 END;
  v_to   := greatest(coalesce(sa_date(t.return_at), sa_date(t.depart_at), sa_date(m.starts_at)) + CASE WHEN v_driver THEN 1 ELSE 0 END, v_from);
  RETURN QUERY SELECT CASE WHEN t.cancelled_at IS NOT NULL THEN 'cancelled' WHEN v_on = 0 THEN 'no_sheet' WHEN v_each THEN 'open'
                           WHEN NOT (v_driver OR v_coord) THEN 'not_shown'
                           WHEN sa_today() < v_from THEN 'not_yet' WHEN sa_today() > v_to THEN 'over' ELSE 'open' END,
                      v_on, v_none, CASE WHEN v_driver OR v_coord THEN v_from END;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A trip's vehicle: its school's own, in service, big enough, and in cover when the trip is arranged (db/08, db/128). */
CREATE OR REPLACE FUNCTION trip_vehicle_fits() RETURNS trigger AS $$
DECLARE v record;
BEGIN
  IF NEW.vehicle_id IS NULL THEN RETURN NEW; END IF;
  -- Called off, or already on the road, with the same vehicle, seats and departure (db/229):
  -- a vehicle that has since left the register doesn't stop the record of what happened.
  IF TG_OP = 'UPDATE' AND (NEW.cancelled_at IS NOT NULL OR OLD.departed_at IS NOT NULL)
     AND (NEW.school_id, NEW.vehicle_id, NEW.seats_taken, NEW.depart_at) IS NOT DISTINCT FROM (OLD.school_id, OLD.vehicle_id, OLD.seats_taken, OLD.depart_at) THEN
    RETURN NEW;
  END IF;
  SELECT school_id, capacity, active, registration,
         insurance_expires_on, roadworthy_expires_on
    INTO v FROM vehicle WHERE id = NEW.vehicle_id;
  IF v.school_id IS DISTINCT FROM NEW.school_id THEN
    RAISE EXCEPTION 'that vehicle belongs to another school'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT v.active THEN
    RAISE EXCEPTION 'vehicle % is not in service', v.registration
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.seats_taken IS NOT NULL AND NEW.seats_taken > v.capacity THEN
    RAISE EXCEPTION 'vehicle % seats %, and this trip names % passengers',
                    v.registration, v.capacity, NEW.seats_taken
      USING ERRCODE = 'check_violation';
  END IF;

  -- COVER. Checked when a trip is arranged or re-arranged — the vehicle or the
  -- departure changes — and NOT when a driver marks it departed or arrived:
  -- a refusal at "we have left" is too late to be useful and would only stop
  -- the record of what happened. A known lapsed date refuses; an unrecorded
  -- one does not, because the absence of a date is a gap in the office's
  -- records, not a fact about the vehicle, and the vehicles read says
  -- "unknown" where that is the case.
  IF TG_OP = 'INSERT'
     OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
     OR NEW.depart_at  IS DISTINCT FROM OLD.depart_at
     OR (OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS NULL) THEN
    IF v.insurance_expires_on IS NOT NULL
       AND v.insurance_expires_on < coalesce(sa_date(NEW.depart_at), sa_today()) THEN
      RAISE EXCEPTION 'vehicle %: insurance expired on %. Renew it, or record the renewal, before it carries a side',
                      v.registration, v.insurance_expires_on
        USING ERRCODE = 'check_violation';
    END IF;
    IF v.roadworthy_expires_on IS NOT NULL
       AND v.roadworthy_expires_on < coalesce(sa_date(NEW.depart_at), sa_today()) THEN
      RAISE EXCEPTION 'vehicle %: roadworthy certificate expired on %',
                      v.registration, v.roadworthy_expires_on
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A bus put back on: a driver who has left the school, or whose clearance has lapsed, is not named on it again. */
CREATE OR REPLACE FUNCTION trip_back_on() RETURNS trigger AS $$
BEGIN
  IF NEW.driver_id IS NOT NULL
     AND (NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = NEW.driver_id AND u.active)
          OR NOT person_live_at(NEW.driver_id, NEW.school_id, ARRAY['driver'])
          OR EXISTS (SELECT 1 FROM clearance_requirement q CROSS JOIN LATERAL clearance_status(NEW.driver_id, NEW.school_id, q.kind) c
                      WHERE q.role = 'driver' AND c.status IN ('expired', 'revoked'))) THEN
    NEW.driver_id := NULL;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER IF EXISTS trip_back_on ON trip;
CREATE TRIGGER trip_back_on BEFORE UPDATE OF cancelled_at ON trip
  FOR EACH ROW WHEN (OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS NULL) EXECUTE FUNCTION trip_back_on();

/**
 * When a bus already on the road is back: the return time and nothing else, because a driver
 * holds no write on a trip (trip_mark(), db/41). By its named driver or whoever books it, until
 * six hours after the time it was due (nobody marks a bus back), or twelve and six where no
 * time was given. trip_change_told() tells the side.
 */
CREATE OR REPLACE FUNCTION trip_return_set(p_trip uuid, p_return timestamptz) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE t trip%ROWTYPE; v_team text; v_no text;
BEGIN
  SELECT * INTO t FROM trip x WHERE x.id = p_trip FOR UPDATE;
  IF t.id IS NULL OR app_user_id() IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'no_such_trip'; RETURN; END IF;
  v_team := match_team(t.match_id);
  IF NOT ((coalesce(t.driver_id = app_user_id(), false) AND app_can('transport.drive', t.school_id, v_team, NULL, t.match_id))
          OR app_can('transport.manage', t.school_id, v_team, NULL, t.match_id)) THEN
    RETURN QUERY SELECT false, 'not_this_driver'; RETURN;
  END IF;
  v_no := CASE
    WHEN t.cancelled_at IS NOT NULL THEN 'trip_cancelled'
    WHEN t.departed_at IS NULL THEN 'not_departed'
    WHEN now() > greatest(t.departed_at, coalesce(t.return_at, t.departed_at + interval '12 hours')) + interval '6 hours' THEN 'already_back'
    WHEN p_return IS NULL THEN 'time_invalid'
    WHEN p_return = t.return_at THEN 'nothing_to_change'
    WHEN p_return <= now() THEN 'return_has_passed'
    WHEN p_return < t.depart_at THEN 'return_before_leaving'
    WHEN p_return > greatest(now(), t.return_at) + interval '1 day' THEN 'return_too_far' END;
  IF v_no IS NULL THEN UPDATE trip x SET return_at = p_return WHERE x.id = t.id; END IF;
  RETURN QUERY SELECT v_no IS NULL, v_no;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * A booked trip put right, called off or put back on. The words say what it was as well as what
 * it is; a match put off or called off has its own notice, so until the bus has left it tells
 * the driver alone. Whoever moves it himself is not told of it.
 */
CREATE OR REPLACE FUNCTION trip_change_told() RETURNS trigger AS $$
DECLARE
  m match%ROWTYPE; v_sides text; v_vehicle text; v_said text; v_title text; v_yours text; v_life timestamptz;
  v_flip boolean := (NEW.cancelled_at IS NULL) <> (OLD.cancelled_at IS NULL); v_left boolean := OLD.departed_at IS NOT NULL;
  z constant text := 'Africa/Johannesburg'; f constant text := '"on" Dy FMDD Mon "at" HH24:MI';
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = NEW.match_id;
  IF v_flip THEN
    -- A side still waiting at the gate hears of it: its day, not its minute, has to have gone.
    IF sa_date(greatest(NEW.return_at, coalesce(NEW.depart_at, m.starts_at))) < sa_today() THEN RETURN NULL; END IF;
  ELSIF NEW.cancelled_at IS NOT NULL OR greatest(NEW.depart_at, NEW.return_at, OLD.depart_at, OLD.return_at) <= now() THEN RETURN NULL;
  END IF;
  v_sides := concat_ws(' v ', m.team_code, m.opponent);
  v_life  := greatest(coalesce(NEW.return_at, NEW.depart_at, m.starts_at), now()) + interval '1 day';
  IF v_flip AND NEW.cancelled_at IS NOT NULL THEN
    v_said := 'is called off.' || coalesce(' It was to leave ' || to_char(NEW.depart_at AT TIME ZONE z, f) || '.', '');
    v_title := 'Bus called off'; v_yours := 'Your trip is called off';
  ELSIF v_flip THEN
    v_said := 'is on again.' || coalesce(' It leaves ' || to_char(NEW.depart_at AT TIME ZONE z, f) || '.', '') || coalesce(' It is back ' || to_char(NEW.return_at AT TIME ZONE z, f) || '.', '');
    v_title := 'The bus is on again'; v_yours := 'Your trip is on again';
    v_vehicle := 'You drive ' || (SELECT concat_ws(', ', v.registration, v.description) FROM vehicle v WHERE v.id = NEW.vehicle_id) || '.';
  ELSE
    v_said := nullif(concat_ws(', and ',
      CASE WHEN NEW.depart_at IS DISTINCT FROM OLD.depart_at THEN
        coalesce('now leaves ' || to_char(NEW.depart_at AT TIME ZONE z, f), 'has no time to leave yet')
          || coalesce(' (it was ' || to_char(OLD.depart_at AT TIME ZONE z, CASE WHEN sa_date(OLD.depart_at) = sa_date(NEW.depart_at) THEN 'HH24:MI' ELSE f END) || ')', '') END,
      CASE WHEN NEW.return_at IS NOT DISTINCT FROM OLD.return_at THEN NULL
           WHEN v_left AND sa_date(NEW.return_at) = sa_today() AND coalesce(sa_date(OLD.return_at), sa_today()) = sa_today() THEN
        'is now back at ' || to_char(NEW.return_at AT TIME ZONE z, 'HH24:MI') || coalesce(', it was ' || to_char(OLD.return_at AT TIME ZONE z, 'HH24:MI'), '')
           ELSE
        coalesce('is now back ' || to_char(NEW.return_at AT TIME ZONE z, f), 'has no time to be back yet')
          || coalesce(' (it was ' || to_char(OLD.return_at AT TIME ZONE z, CASE WHEN sa_date(OLD.return_at) = sa_date(NEW.return_at) THEN 'HH24:MI' ELSE f END) || ')', '') END), '') || '.';
    v_title := CASE WHEN v_left THEN coalesce('Bus back ' || to_char(NEW.return_at AT TIME ZONE z, CASE WHEN sa_date(NEW.return_at) = sa_today() THEN '"at" HH24:MI' ELSE f END), 'Bus time changed')
                    ELSE 'Bus time changed' END;
    v_yours := 'Your trip has changed';
    IF NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id THEN
      v_vehicle := coalesce('You now drive ' || (SELECT concat_ws(', ', v.registration, v.description) FROM vehicle v WHERE v.id = NEW.vehicle_id), 'No vehicle is named now')
                   || coalesce(' (it was ' || (SELECT v.registration FROM vehicle v WHERE v.id = OLD.vehicle_id) || ')', '') || '.';
    END IF;
  END IF;

  IF v_said IS NOT NULL AND (m.status IN ('scheduled', 'live') OR v_left)
     AND m.team_code ~ '^(U(9|10|11|12|13|14|15|16|17|18|19)[A-F]?|([1-9]|1[0-9]|20)XI)$' THEN
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, expires_at)
    VALUES (NEW.school_id, m.team_code, 'team', 'fixture', 'medium', v_title || ' · ' || v_sides, 'The bus for ' || v_sides || ' ' || v_said,
            'transport.read', false, 'match', m.id, v_life);
  END IF;

  -- A driver named in the same change hears of the trip as it is now, on his own day.
  IF NEW.driver_id IS NOT NULL AND NEW.driver_id = OLD.driver_id AND NEW.driver_id IS DISTINCT FROM app_user_id() AND coalesce(v_said, v_vehicle) IS NOT NULL THEN
    INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
    VALUES (NEW.school_id, 'school', 'system', 'medium', v_yours || ' · ' || v_sides,
            concat_ws(' ', 'The bus for ' || v_sides || ' ' || v_said, CASE WHEN v_said IS NULL THEN v_sides || ', ' || to_char(coalesce(NEW.depart_at, m.starts_at) AT TIME ZONE z, 'Dy FMDD Mon') || '.' END, v_vehicle),
            'transport.read', false, 'match', m.id, NEW.driver_id, v_life);
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER IF EXISTS trip_change_told ON trip;
CREATE TRIGGER trip_change_told AFTER UPDATE OF depart_at, return_at, vehicle_id, cancelled_at ON trip
  FOR EACH ROW WHEN ((OLD.depart_at, OLD.return_at, OLD.vehicle_id, OLD.cancelled_at IS NULL) IS DISTINCT FROM (NEW.depart_at, NEW.return_at, NEW.vehicle_id, NEW.cancelled_at IS NULL))
  EXECUTE FUNCTION trip_change_told();

DROP POLICY IF EXISTS notification_bus_change ON notification;
CREATE POLICY notification_bus_change ON notification AS RESTRICTIVE FOR SELECT
  USING (required_capability <> 'transport.read' OR recipient_id IS NOT NULL OR subject_kind IS DISTINCT FROM 'match'
         OR fixture_reach('fixture.read', subject_id));

-- ── A load taken back ──────────────────────────────────────────────
ALTER TABLE load_entry ADD COLUMN IF NOT EXISTS taken_back_at timestamptz;
ALTER TABLE load_entry ADD COLUMN IF NOT EXISTS taken_back_by uuid REFERENCES app_user(id);
ALTER TABLE load_entry DROP CONSTRAINT IF EXISTS load_entry_taken_back_by_somebody;
ALTER TABLE load_entry ADD CONSTRAINT load_entry_taken_back_by_somebody CHECK ((taken_back_at IS NULL) = (taken_back_by IS NULL));

/**
 * Taken back, by whoever recorded it while he may still read the boy's load, or by whoever may
 * record one for him in the same voice: the staff the staff's, the boy his own (db/60). An entry
 * already put right is not: the one that stands in its place is. What it replaced stays replaced.
 */
CREATE OR REPLACE FUNCTION load_entry_take_back(p_entry uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE e load_entry%ROWTYPE; v_team text; v_me uuid := app_user_id(); v_no text; nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT * INTO e FROM load_entry x WHERE x.id = p_entry FOR UPDATE;
  SELECT p.team_code INTO v_team FROM player p WHERE p.id = e.player_id;
  v_no := CASE
    WHEN e.id IS NULL OR v_me IS NULL OR app_pad_scoped() OR NOT app_can('player.workload.read', e.school_id, v_team, e.player_id, nil)
         OR (player_departure_open(e.player_id, e.school_id) AND NOT player_departed_reader_kept(e.player_id, e.school_id)) THEN 'no_such_entry'
    WHEN e.recorded_by <> v_me
         AND NOT (app_can('player.workload.write', e.school_id, v_team, e.player_id, nil)
                  AND e.recorded_as = CASE WHEN EXISTS (SELECT 1 FROM public_name_live_link(v_me, e.player_id, 'selfaccess')) THEN 'self' ELSE 'staff' END) THEN 'not_permitted'
    WHEN e.taken_back_at IS NOT NULL THEN 'already_taken_back'
    WHEN EXISTS (SELECT 1 FROM load_entry n WHERE n.supersedes = e.id) THEN 'already_put_right' END;
  IF v_no IS NULL THEN UPDATE load_entry x SET taken_back_at = now(), taken_back_by = v_me WHERE x.id = e.id; END IF;
  RETURN QUERY SELECT v_no IS NULL, v_no;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Nobody puts right an entry somebody has just taken back: that would give the boy the load again. */
CREATE OR REPLACE FUNCTION load_entry_stands() RETURNS trigger AS $$
DECLARE v_gone timestamptz;
BEGIN
  NEW.taken_back_at := NULL; NEW.taken_back_by := NULL;
  -- Locked before it is looked at, so one being taken back at this moment is waited for.
  SELECT e.taken_back_at INTO v_gone FROM load_entry e WHERE e.id = NEW.supersedes FOR SHARE;
  IF v_gone IS NOT NULL THEN RAISE EXCEPTION 'load_entry_taken_back' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER IF EXISTS load_entry_stands ON load_entry;
CREATE TRIGGER load_entry_stands BEFORE INSERT ON load_entry
  FOR EACH ROW EXECUTE FUNCTION load_entry_stands();

-- Every figure of load reads load_day: load_summary(), load_weeks() and workload().
DO $load_day$
DECLARE v text := pg_get_viewdef('load_day'::regclass);
BEGIN
  IF position('taken_back_at IS NULL' IN v) > 0 THEN RETURN; END IF;
  IF md5(regexp_replace(btrim(v), '\s+', ' ', 'g')) <> '95f6433e6dfc1bba6533ebad963d8597' THEN
    RAISE EXCEPTION 'db/229: load_day is not db/60''s; read what changed it before pasting';
  END IF;
  v := regexp_replace(v, '(\(NOT \(EXISTS \( SELECT 1\s+FROM load_entry n\s+WHERE \(n\.supersedes = (\w+)\.id\)\)\)\))', '(\1 AND \2.taken_back_at IS NULL)', 'g');
  IF (length(v) - length(replace(v, 'taken_back_at', ''))) / 13 <> 1 THEN RAISE EXCEPTION 'db/229: load_day was not changed in its one place'; END IF;
  EXECUTE 'CREATE OR REPLACE VIEW load_day WITH (security_invoker = true) AS ' || v;
END $load_day$;

-- ── Who may call what ──────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['fixture_ground_name(uuid)', 'school_drivers()', 'trip_driver_name(uuid)', 'trip_manifest_state(uuid)', 'trip_return_set(uuid,timestamptz)', 'load_entry_take_back(uuid)'];
  own constant text[] := ARRAY['trip_change_told()', 'trip_back_on()', 'trip_vehicle_fits()', 'load_entry_stands()'];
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
                   WHERE a.grantee <> p.proowner AND NOT (a.grantee = 'scrbrd_app'::regrole AND f = ANY (app))) THEN
      RAISE EXCEPTION 'db/229: % is not a pinned definer for those it is for', f;
    END IF;
  END LOOP;
END $grants$;
