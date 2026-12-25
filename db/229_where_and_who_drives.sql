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
--       a vehicle, and a trip put straight after its day tells nobody.
--
-- fixture_ground_name() and trip_driver_name() repeat the read policies of `match` and
-- `trip`, because a definer is not held by them; db/99 §209 holds them to the policies,
-- reader by reader. One restrictive policy, notification_bus_change, keeps a bus's notice
-- from the school's other drivers, who hold transport.read and read no trip but their own.
-- No table, capability or existing body changes.
--
-- TO PASTE: after db/227, as the schema owner, as one run. Safe to paste twice.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('trip_contacts(uuid)') IS NULL OR to_regprocedure('trip_driven_matches()') IS NULL
     OR to_regprocedure('trip_fixture_driver_only(uuid)') IS NULL OR to_regprocedure('my_fixture_ends(text)') IS NULL
     OR to_regprocedure('person_live_at(uuid,uuid,text[])') IS NULL OR to_regprocedure('pupil_side_on(text,uuid,text,uuid,uuid)') IS NULL
     OR to_regprocedure('app_pad_scoped()') IS NULL
     OR to_regprocedure('fixture_reach(text,uuid)') IS NULL OR to_regclass('notification') IS NULL THEN
    RAISE EXCEPTION 'db/229 needs db/41, db/106, db/116, db/129 and db/180: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'trip'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/229: run this as the schema owner (current_user is %), not as the application', current_user;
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

/**
 * A booked trip put right. The words say what it was as well as what it is; a match put off
 * or called off has its own notice, so its bus tells the driver alone.
 */
CREATE OR REPLACE FUNCTION trip_change_told() RETURNS trigger AS $$
DECLARE
  m match%ROWTYPE; v_sides text; v_times text; v_vehicle text; v_life timestamptz;
  z constant text := 'Africa/Johannesburg'; f constant text := '"on" Dy FMDD Mon "at" HH24:MI';
BEGIN
  IF NEW.cancelled_at IS NOT NULL OR greatest(NEW.depart_at, NEW.return_at, OLD.depart_at, OLD.return_at) <= now() THEN RETURN NULL; END IF;
  SELECT * INTO m FROM match x WHERE x.id = NEW.match_id;
  v_sides := concat_ws(' v ', m.team_code, m.opponent);
  v_life  := greatest(coalesce(NEW.return_at, NEW.depart_at, m.starts_at), now()) + interval '1 day';
  v_times := nullif(concat_ws(', and ',
    CASE WHEN NEW.depart_at IS DISTINCT FROM OLD.depart_at THEN
      coalesce('now leaves ' || to_char(NEW.depart_at AT TIME ZONE z, f), 'has no time to leave yet')
        || coalesce(' (it was ' || to_char(OLD.depart_at AT TIME ZONE z, CASE WHEN sa_date(OLD.depart_at) = sa_date(NEW.depart_at) THEN 'HH24:MI' ELSE f END) || ')', '') END,
    CASE WHEN NEW.return_at IS DISTINCT FROM OLD.return_at THEN
      coalesce('is now back ' || to_char(NEW.return_at AT TIME ZONE z, f), 'has no time to be back yet')
        || coalesce(' (it was ' || to_char(OLD.return_at AT TIME ZONE z, CASE WHEN sa_date(OLD.return_at) = sa_date(NEW.return_at) THEN 'HH24:MI' ELSE f END) || ')', '') END), '');

  IF v_times IS NOT NULL AND m.status IN ('scheduled', 'live')
     AND m.team_code ~ '^(U(9|10|11|12|13|14|15|16|17|18|19)[A-F]?|([1-9]|1[0-9]|20)XI)$' THEN
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, expires_at)
    VALUES (NEW.school_id, m.team_code, 'team', 'fixture', 'medium', 'Bus time changed · ' || v_sides, 'The bus for ' || v_sides || ' ' || v_times || '.',
            'transport.read', false, 'match', m.id, v_life);
  END IF;

  IF NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id THEN
    v_vehicle := coalesce('You now drive ' || (SELECT concat_ws(', ', v.registration, v.description) FROM vehicle v WHERE v.id = NEW.vehicle_id), 'No vehicle is named now')
                 || coalesce(' (it was ' || (SELECT v.registration FROM vehicle v WHERE v.id = OLD.vehicle_id) || ')', '') || '.';
  END IF;
  -- A driver named in the same change hears of the trip as it is now, on his own day.
  IF NEW.driver_id IS NOT NULL AND NEW.driver_id = OLD.driver_id AND coalesce(v_times, v_vehicle) IS NOT NULL THEN
    INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
    VALUES (NEW.school_id, 'school', 'system', 'medium', 'Your trip has changed · ' || v_sides,
            concat_ws(' ', 'The bus for ' || v_sides || ' ' || v_times || '.', CASE WHEN v_times IS NULL THEN v_sides || ', ' || to_char(coalesce(NEW.depart_at, m.starts_at) AT TIME ZONE z, 'Dy FMDD Mon') || '.' END, v_vehicle),
            'transport.read', false, 'match', m.id, NEW.driver_id, v_life);
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER IF EXISTS trip_change_told ON trip;
CREATE TRIGGER trip_change_told AFTER UPDATE OF depart_at, return_at, vehicle_id ON trip
  FOR EACH ROW WHEN ((OLD.depart_at, OLD.return_at, OLD.vehicle_id) IS DISTINCT FROM (NEW.depart_at, NEW.return_at, NEW.vehicle_id))
  EXECUTE FUNCTION trip_change_told();

DROP POLICY IF EXISTS notification_bus_change ON notification;
CREATE POLICY notification_bus_change ON notification AS RESTRICTIVE FOR SELECT
  USING (required_capability <> 'transport.read' OR recipient_id IS NOT NULL OR subject_kind IS DISTINCT FROM 'match'
         OR fixture_reach('fixture.read', subject_id));

-- ── Who may call what ──────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['fixture_ground_name(uuid)', 'school_drivers()', 'trip_driver_name(uuid)', 'trip_manifest_state(uuid)'];
  own constant text[] := ARRAY['trip_change_told()'];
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
