-- ══════════════════════════════════════════════════════════════════
--  251 · The safeguarding officer can stop an adult working with children
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/SAFEGUARDING_DSO.md §5; Kameel, 28 Dec 2026: "Yes, before the pilot".
--
-- ONE ROW PER PERSON PER SCHOOL (safeguarding_suspension), set and lifted by the officer who
-- holds the concern: the school's, or the province's where the concern is held there. Never by
-- the person himself, nor by an officer appointed since, never changed but to lift it, never deleted. While it is open nothing he
-- holds at that school counts, from the next statement on, and nothing new can be given him
-- there. role_assignment is not touched: lifting gives back what he held.
--
-- WHAT IT NEVER STOPS: his own child. The roles that are only about a child or about himself
-- (guardian, selfaccess, player) go on counting. Driving other people's children on a lift is
-- stopped, and so is one coach's access to another's pupil (enquiry). Nothing NEW is made for him, though, in any role,
-- nor any new link to a child: the safeguarding officer agrees first. A pupil under eighteen is refused: this is for
-- adults. One of eighteen or over who works with children there is stopped in that work, and plays on.
--
-- WHERE ELSE IT REACHES. A match his school plays in, at either end: he can't be put on it, score it, umpire it or give
-- first aid (stopped_at_match()). A platform administrator's reach into that school. Never the owner's.
--
-- WHO IS TOLD OF IT: the province's officer (the owner, where the school has no union), when it reaches further than the
-- concern does, when somebody other than its setter lifts it, and when its setter's own role ends. Never why.
--
-- ONE QUESTION, ONE PLACE. safeguarding_stops(person, school, role) is what the stop covers.
-- Every body that already asks "is this assignment paused?" (duty_suspension, db/34) asks it
-- beside that, by one rule applied to the catalog in §4, and the bodies that ask only whether an
-- assignment is active are named in §5. db/99 §230 fails when a later body reads role_assignment
-- without asking, unless it is on that section's list with its reason.
--
-- A GAP, NEVER WHY. The matches he was to score or umpire, the trip he was to drive, the first
-- aid he was to give and the side he coaches are told to those who fill them as needing
-- somebody, and db/238 goes on asking. No notice says he is suspended but his own. A match he
-- was scoring keeps every ball, and its pen can be taken over at once.
--
-- WHO READS IT: the officer; "suspended by the DSO" and since when, to the principal, the office
-- and himself (suspension_status()). Never the concern, the reason, or that there is one.
--
-- TO PASTE: after db/249, as the schema owner, as ONE TRANSACTION, all of it or none:
-- psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor with the whole file in one run. BEFORE the
-- API that lists it; the app before it goes on working. Safe to paste twice. Its proof is db/99 §230.

SET lock_timeout = '10s';

DO $first$ BEGIN
  IF to_regprocedure('first_aider_stands(uuid)') IS NULL OR to_regprocedure('ask_fixture(timestamptz)') IS NULL
     OR to_regprocedure('match_officials_sheet(uuid)') IS NULL OR to_regprocedure('school_add_request_ask(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'db/251: paste every earlier file first';
  END IF;
END $first$;

-- ── 1. The row ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS safeguarding_suspension (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id  uuid NOT NULL REFERENCES app_user(id),
  school_id  uuid NOT NULL REFERENCES school(id),
  -- The institution whose officer set it, and so whose officer may lift it: the school, or the union.
  held_at    uuid NOT NULL REFERENCES school(id),
  concern_id uuid REFERENCES safeguarding_concern(id) ON DELETE SET NULL,
  set_by     uuid NOT NULL REFERENCES app_user(id),
  set_at     timestamptz NOT NULL DEFAULT now(),
  -- The one notice he is sent.
  notice_id  uuid NOT NULL,
  lifted_at  timestamptz,
  lifted_by  uuid REFERENCES app_user(id),
  lift_note  text CHECK (lift_note IS NULL OR length(btrim(lift_note)) BETWEEN 2 AND 2000),
  CONSTRAINT safeguarding_suspension_lift_whole
    CHECK ((lifted_at IS NULL) = (lifted_by IS NULL) AND (lifted_at IS NULL) = (lift_note IS NULL)),
  CONSTRAINT safeguarding_suspension_not_own CHECK (set_by <> person_id AND lifted_by IS DISTINCT FROM person_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS safeguarding_suspension_one_open
  ON safeguarding_suspension (person_id, school_id) WHERE lifted_at IS NULL;
CREATE INDEX IF NOT EXISTS safeguarding_suspension_held ON safeguarding_suspension (held_at) WHERE lifted_at IS NULL;

-- The notices sent about a stop to somebody other than him, so that each is read by whoever it names.
CREATE TABLE IF NOT EXISTS safeguarding_suspension_told (
  notice_id     uuid PRIMARY KEY,
  suspension_id uuid NOT NULL REFERENCES safeguarding_suspension(id),
  person_id     uuid NOT NULL REFERENCES app_user(id)
);
CREATE INDEX IF NOT EXISTS safeguarding_suspension_told_of ON safeguarding_suspension_told (suspension_id);

/** Lifted once, and otherwise as it was written. The concern it came from may be purged; the row stays. */
CREATE OR REPLACE FUNCTION safeguarding_suspension_kept() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.id, NEW.person_id, NEW.school_id, NEW.held_at, NEW.set_by, NEW.set_at, NEW.notice_id)
         IS NOT DISTINCT FROM (OLD.id, OLD.person_id, OLD.school_id, OLD.held_at, OLD.set_by, OLD.set_at, OLD.notice_id)
     AND (NEW.concern_id IS NOT DISTINCT FROM OLD.concern_id OR NEW.concern_id IS NULL)
     AND (OLD.lifted_at IS NULL
          OR (NEW.lifted_at, NEW.lifted_by, NEW.lift_note) IS NOT DISTINCT FROM (OLD.lifted_at, OLD.lifted_by, OLD.lift_note)) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'a suspension is set and lifted; it is not edited or deleted' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS safeguarding_suspension_kept ON safeguarding_suspension;
CREATE TRIGGER safeguarding_suspension_kept BEFORE UPDATE OR DELETE ON safeguarding_suspension
  FOR EACH ROW EXECUTE FUNCTION safeguarding_suspension_kept();
DROP TRIGGER IF EXISTS safeguarding_suspension_not_emptied ON safeguarding_suspension;
CREATE TRIGGER safeguarding_suspension_not_emptied BEFORE TRUNCATE ON safeguarding_suspension
  FOR EACH STATEMENT EXECUTE FUNCTION safeguarding_suspension_kept();

-- ── 2. What it covers, in one place ───────────────────────────────
/**
 * Does an open stop cover this person, at this school, in this role? No role asks about him at
 * all (driving a lift, giving first aid). plpgsql, so its plan is kept: app_can() asks it.
 */
CREATE OR REPLACE FUNCTION safeguarding_stops(p_person uuid, p_school uuid, p_role text) RETURNS boolean AS $$
BEGIN
  IF p_person IS NULL OR p_school IS NULL
     OR p_role IN ('guardian', 'selfaccess', 'player') THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM safeguarding_suspension z
                  WHERE z.person_id = p_person AND z.school_id = p_school AND z.lifted_at IS NULL);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The same, of one assignment. */
CREATE OR REPLACE FUNCTION assignment_stopped(p_assignment uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM role_assignment a WHERE a.id = p_assignment AND safeguarding_stops(a.person_id, a.school_id, a.role))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is he stopped at either of a match's schools? What he sent to its scorebook names no side. */
CREATE OR REPLACE FUNCTION stopped_at_match(p_person uuid, p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM match m WHERE m.id = p_match AND (safeguarding_stops(p_person, m.school_id, NULL) OR safeguarding_stops(p_person, m.away_school_id, NULL)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The reader himself, at a school or a match. A policy asks these: safeguarding_stops() is nobody's to call from outside. */
CREATE OR REPLACE FUNCTION i_am_stopped(p_school uuid) RETURNS boolean AS $$
  SELECT safeguarding_stops(app_user_id(), p_school, NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE FUNCTION i_am_stopped_at(p_match uuid) RETURNS boolean AS $$
  SELECT stopped_at_match(app_user_id(), p_match)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
/** Is anybody on this duty who may do it? */
CREATE OR REPLACE FUNCTION duty_stands(p_duty uuid) RETURNS boolean AS $$
  SELECT NOT EXISTS (SELECT 1 FROM match_official o WHERE o.id = p_duty AND stopped_at_match(o.person_id, o.match_id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What a door answers whoever gives him something: "not_at_present" to the principal and the office, who read that he is suspended, and to anybody else the refusal that door already has. */
CREATE OR REPLACE FUNCTION stop_said(p_school uuid, p_else text) RETURNS text AS $$
  SELECT CASE WHEN app_user_id() IS NOT NULL AND person_live_at(app_user_id(), p_school, ARRAY['principal', 'schooladmin']) THEN 'not_at_present' ELSE p_else END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A bus of the school's he has left with, not marked arrived and not yet due back: he is told once it is in. The stop itself does not wait. */
CREATE OR REPLACE FUNCTION stop_waits(p_person uuid, p_school uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM trip t WHERE t.driver_id = p_person AND t.school_id = p_school AND t.departed_at IS NOT NULL AND t.arrived_at IS NULL
                    AND t.cancelled_at IS NULL AND coalesce(t.return_at, t.departed_at + interval '12 hours') > now())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Where the reader himself is stopped, and since when: his own screens. */
CREATE OR REPLACE FUNCTION my_work_stops() RETURNS TABLE (school_id uuid, school_name text, since timestamptz) AS $$
  SELECT z.school_id, s.name, z.set_at FROM safeguarding_suspension z JOIN school s ON s.id = z.school_id
   WHERE app_user_id() IS NOT NULL AND z.person_id = app_user_id() AND z.lifted_at IS NULL AND NOT stop_waits(z.person_id, z.school_id) ORDER BY s.name, z.school_id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** "Suspended by the DSO", and since when: to himself, the principal and the office. To anybody else, no row. */
CREATE OR REPLACE FUNCTION suspension_status(p_person uuid, p_school uuid) RETURNS TABLE (suspended boolean, since timestamptz) AS $$
  SELECT z.id IS NOT NULL, z.set_at
    FROM (SELECT 1) one LEFT JOIN safeguarding_suspension z
      ON z.person_id = p_person AND z.school_id = p_school AND z.lifted_at IS NULL AND NOT (p_person = app_user_id() AND stop_waits(p_person, p_school))
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND (p_person = app_user_id() OR person_live_at(app_user_id(), p_school, ARRAY['principal', 'schooladmin']))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Would he hold one of these roles here (any, where none is named) but for the stop? A concern may still name him, and goes where it would have gone. */
CREATE OR REPLACE FUNCTION stopped_as(p_person uuid, p_school uuid, p_roles text[]) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_person AND a.school_id = p_school AND a.active AND (p_roles IS NULL OR a.role = ANY (p_roles))
                    AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now())
                    AND safeguarding_stops(a.person_id, a.school_id, a.role))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A trip's driver, while he may drive it. One whose bus has left stays its driver to whoever runs transport, until it is marked arrived: they have to reach him. */
CREATE OR REPLACE FUNCTION trip_driver_now(p_trip uuid) RETURNS uuid AS $$
  SELECT t.driver_id FROM trip t WHERE t.id = p_trip AND (NOT safeguarding_stops(t.driver_id, t.school_id, 'driver')
     OR (t.departed_at IS NOT NULL AND t.arrived_at IS NULL AND t.cancelled_at IS NULL AND t.driver_id IS DISTINCT FROM app_user_id() AND NOT app_pad_scoped()
         AND app_can('transport.manage', t.school_id, match_team(t.match_id), NULL, t.match_id)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The number the school holds for a trip's driver: the one on its staff list or its list of umpires and scorers under
 * his account's address, or on its staff list as a driver of his name, where there is one of that name.
 */
CREATE OR REPLACE FUNCTION trip_driver_number(p_trip uuid) RETURNS text AS $$
  SELECT n.phone FROM trip t JOIN app_user u ON u.id = t.driver_id CROSS JOIN LATERAL (
      SELECT btrim(f.phone) AS phone, 1 AS way FROM staff f WHERE f.school_id = t.school_id AND lower(btrim(f.email)) = lower(u.email)
      UNION ALL SELECT btrim(o.phone), 2 FROM school_official o WHERE o.school_id = t.school_id AND o.person_id = u.id AND o.retired_at IS NULL
      UNION ALL SELECT min(btrim(f.phone)), 3 FROM staff f WHERE f.school_id = t.school_id AND f.duty = 'driver' AND lower(btrim(f.name)) = lower(btrim(u.name)) HAVING count(*) = 1) n
   WHERE t.id = p_trip AND n.phone <> '' ORDER BY n.way, n.phone LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
/** The same, to whoever runs transport, while his bus is on the road: every bus, so that a number says nothing of who drives it. */
CREATE OR REPLACE FUNCTION trip_driver_phone(p_trip uuid) RETURNS text AS $$
  SELECT trip_driver_number(t.id) FROM trip t WHERE t.id = p_trip AND t.departed_at IS NOT NULL AND t.arrived_at IS NULL AND t.cancelled_at IS NULL
     AND app_user_id() IS NOT NULL AND t.driver_id IS DISTINCT FROM app_user_id() AND NOT app_pad_scoped()
     AND app_support_access_id(t.school_id) IS NULL AND NOT app_is_platform_wide()   -- the school's own people
     AND app_can('transport.manage', t.school_id, match_team(t.match_id), NULL, t.match_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who is above a school in this: the province's officers and CSA's, live. */
CREATE OR REPLACE FUNCTION stop_officers_above(p_school uuid) RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT a.person_id), '{}') FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
   WHERE a.role = 'dso' AND a.school_id IN (school_union(p_school), school_federation()) AND a.school_id <> p_school AND person_live_at(a.person_id, a.school_id, ARRAY['dso'])
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE FUNCTION stop_owners() RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT u.id), '{}') FROM app_user u WHERE u.active AND auth_holds_superadmin(u.id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Who may lift a stop: the officers of the school that holds it who were its officers when it was set, and those above
 * it. Where there is nobody left of either, the owner, who reads no more than the list on her page. Never himself, nor
 * somebody the concern names.
 */
CREATE OR REPLACE FUNCTION stop_lifters(p_stop uuid) RETURNS TABLE (person_id uuid, tier integer) AS $$
  WITH z AS (SELECT x.*, c.subject_person_id AS named FROM safeguarding_suspension x LEFT JOIN safeguarding_concern c ON c.id = x.concern_id WHERE x.id = p_stop),
  o AS (
    SELECT DISTINCT a.person_id, 1 AS tier FROM z JOIN role_assignment a ON a.school_id = z.held_at AND a.role = 'dso' AND (a.created_at < z.set_at OR a.person_id = z.set_by) JOIN app_user u ON u.id = a.person_id AND u.active
     WHERE z.held_at = z.school_id AND a.active AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())
       AND (a.expires_at IS NULL OR a.expires_at > now()) AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)
    UNION SELECT unnest(stop_officers_above(z.school_id)), 2 FROM z),
  able AS (SELECT o.* FROM o, z WHERE o.person_id <> z.person_id AND o.person_id IS DISTINCT FROM z.named)
  SELECT * FROM able
  UNION ALL SELECT w, 3 FROM z, unnest(stop_owners()) w WHERE NOT EXISTS (SELECT 1 FROM able) AND w <> z.person_id AND w IS DISTINCT FROM z.named
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE FUNCTION stop_may_lift(p_stop uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND EXISTS (SELECT 1 FROM safeguarding_suspension z JOIN stop_lifters(z.id) l ON l.person_id = app_user_id()
    WHERE z.id = p_stop AND (l.tier = 3 OR safeguarding_authority('safeguarding.suspend', z.held_at)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A stop that stands though its concern is closed or gone: asked every week of whoever set it, or else of the nearest who may lift it. */
CREATE OR REPLACE FUNCTION ask_stop_stands() RETURNS SETOF ask_row AS $$
  SELECT 'stop_stands', z.id, w.person_id, z.school_id, NULL::uuid, coalesce(c.closed_at, z.set_at), NULL::date, 'dso', NULL::integer
    FROM safeguarding_suspension z LEFT JOIN safeguarding_concern c ON c.id = z.concern_id
   CROSS JOIN LATERAL (SELECT l.person_id FROM stop_lifters(z.id) l ORDER BY l.person_id = z.set_by DESC, l.tier, l.person_id LIMIT 1) w
   WHERE z.lifted_at IS NULL AND c.state IS DISTINCT FROM 'open'
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION stop_notice_is_mine(p_notice uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM safeguarding_suspension z
    WHERE z.notice_id = p_notice AND z.person_id = app_user_id() AND z.lifted_at IS NULL AND NOT stop_waits(z.person_id, z.school_id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A notice about a stop, to whoever set it or is above it (§6): read by the person it names, whatever he or she holds since. */
CREATE OR REPLACE FUNCTION stop_told_is_mine(p_notice uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM safeguarding_suspension_told t WHERE t.notice_id = p_notice AND t.person_id = app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * A notice named to a man who is stopped at its school, which his own child's side of the app would otherwise still show
 * him: a duty, a bus, a link he made, a side to coach. Shut while the stop stands, unless it is the stop's own, about his
 * account or his own link, or asked of him as a parent. One that names a child is as that child is to him (app_can()).
 */
CREATE OR REPLACE FUNCTION stop_shuts_notice(p_notice uuid, p_school uuid, p_title text, p_subject uuid) RETURNS boolean AS $$
  SELECT safeguarding_stops(app_user_id(), p_school, NULL)
     -- A pupil of eighteen plays on, and is told what a player is.
     AND NOT person_is_pupil(app_user_id())
     AND NOT (stop_notice_is_mine(p_notice) OR stop_told_is_mine(p_notice) OR role_end_notice_is_mine(p_notice) OR account_enable_notice_is_mine(p_notice) OR account_name_notice_is_mine(p_notice)
              OR guardian_link_ending_notice_is_mine(p_notice) OR player_departure_notice_is_mine(p_notice) OR born_notice_is_mine(p_notice)
              OR (p_title = ANY (answer_titles()) AND school_answer_subject_is_mine(p_subject))
              OR EXISTS (SELECT 1 FROM ask_notice a WHERE a.notice_id = p_notice AND a.person_id = app_user_id() AND (a.kind = 'terms' OR a.why IN ('parent', 'self'))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3. Nothing new is given him there ─────────────────────────────
/**
 * One refusal for a role, a link to a child, a duty and a trip, whichever door it comes through. Any role: what he had
 * before the stop goes on, and what is new waits for the officer. A pupil's own side and own page are not work.
 * The principal and the office are answered not_at_present; anybody else as the table answers somebody who may not.
 */
CREATE OR REPLACE FUNCTION safeguarding_stop_refuses() RETURNS trigger AS $$
DECLARE v_person uuid; v_school uuid; v_stopped boolean;
BEGIN
  IF TG_TABLE_NAME = 'assignment_subject' THEN
    -- A link that stood before, dated again when his child comes back to school, is not a new one.
    IF TG_OP = 'UPDATE' AND NOT ((NEW.assignment_id, NEW.player_id) IS DISTINCT FROM (OLD.assignment_id, OLD.player_id)
                                 OR (NEW.verification_state IN ('pending', 'verified') AND NEW.verification_state <> OLD.verification_state)) THEN RETURN NEW; END IF;
    SELECT a.person_id, a.school_id INTO v_person, v_school FROM role_assignment a WHERE a.id = NEW.assignment_id;
    v_stopped := safeguarding_stops(v_person, v_school, NULL) AND NOT (NEW.relationship = 'self' AND person_is_pupil(v_person));
  ELSIF TG_TABLE_NAME = 'role_assignment' THEN
    v_person := NEW.person_id; v_school := NEW.school_id;
    v_stopped := safeguarding_stops(v_person, v_school, NULL) AND NOT (NEW.role IN ('player', 'selfaccess') AND person_is_pupil(v_person));
    -- When an officer was appointed is this moment, whatever the row says: it decides which stops she may lift.
    IF TG_OP = 'INSERT' AND NEW.role = 'dso' AND app_user_id() IS NOT NULL THEN NEW.created_at := now(); END IF;
  ELSIF TG_TABLE_NAME = 'match_official' THEN
    v_school := NEW.school_id; v_stopped := stopped_at_match(NEW.person_id, NEW.match_id);
  ELSE v_school := NEW.school_id; v_stopped := safeguarding_stops(NEW.driver_id, NEW.school_id, NULL); END IF;
  IF v_stopped THEN
    IF app_user_id() IS NULL OR stop_said(v_school, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'This person cannot be given work at this school at present.' USING ERRCODE = 'check_violation', CONSTRAINT = 'not_at_present';
    END IF;
    RAISE EXCEPTION 'new row violates row-level security policy for table "%"', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS assignment_subject_stop_refuses ON assignment_subject;
CREATE TRIGGER assignment_subject_stop_refuses BEFORE INSERT OR UPDATE OF assignment_id, player_id, verification_state ON assignment_subject
  FOR EACH ROW EXECUTE FUNCTION safeguarding_stop_refuses();
DROP TRIGGER IF EXISTS role_assignment_stop_refuses ON role_assignment;
CREATE TRIGGER role_assignment_stop_refuses BEFORE INSERT ON role_assignment
  FOR EACH ROW EXECUTE FUNCTION safeguarding_stop_refuses();
DROP TRIGGER IF EXISTS role_assignment_stop_refuses_move ON role_assignment;
CREATE TRIGGER role_assignment_stop_refuses_move BEFORE UPDATE OF person_id, role, school_id ON role_assignment
  FOR EACH ROW WHEN ((OLD.person_id, OLD.role, OLD.school_id) IS DISTINCT FROM (NEW.person_id, NEW.role, NEW.school_id))
  EXECUTE FUNCTION safeguarding_stop_refuses();
DROP TRIGGER IF EXISTS match_official_stop_refuses ON match_official;
CREATE TRIGGER match_official_stop_refuses BEFORE INSERT ON match_official
  FOR EACH ROW EXECUTE FUNCTION safeguarding_stop_refuses();
DROP TRIGGER IF EXISTS trip_stop_refuses ON trip;
CREATE TRIGGER trip_stop_refuses BEFORE INSERT ON trip
  FOR EACH ROW EXECUTE FUNCTION safeguarding_stop_refuses();
DROP TRIGGER IF EXISTS trip_stop_refuses_change ON trip;
CREATE TRIGGER trip_stop_refuses_change BEFORE UPDATE OF driver_id ON trip
  FOR EACH ROW WHEN (OLD.driver_id IS DISTINCT FROM NEW.driver_id) EXECUTE FUNCTION safeguarding_stop_refuses();

-- A duty he was named for is a duty with nobody on it, to every reader.
DROP POLICY IF EXISTS match_official_not_stopped ON match_official;
CREATE POLICY match_official_not_stopped ON match_official AS RESTRICTIVE FOR SELECT TO scrbrd_app
  USING (person_id IS NULL OR duty_stands(id));
DROP POLICY IF EXISTS notification_not_his_work ON notification;
CREATE POLICY notification_not_his_work ON notification AS RESTRICTIVE FOR SELECT TO scrbrd_app
  USING (recipient_id IS DISTINCT FROM app_user_id() OR subject_person_id IS NOT NULL OR NOT stop_shuts_notice(id, school_id, title, subject_id));
-- What a policy gives a man because his own name is on the row (what he wrote, asked, sent or was to drive).
DO $own$
DECLARE e record; p record; v_q text; v_w text; v_n text;
BEGIN
  FOR e IN SELECT x.*, CASE WHEN x.by_match THEN 'i_am_stopped_at(match_id)' ELSE 'i_am_stopped(school_id)' END AS stops FROM (VALUES
    ('news_post', 'news_post_read_own', 'author_id', false),
    ('news_post', 'news_post_update', 'author_id', false),
    ('access_request', 'access_request_read', 'requested_by', false),
    ('scoring_amendment', 'scoring_amendment_read', 'requested_by', false),
    ('trip', 'trip_driver_own_read', 'driver_id', false),
    ('ball_event_quarantine', 'quarantine_read_own', 'scorer_user_id', true),
    ('match_check_book', 'match_check_book_read', 'keeper_id', true)
  ) x(tab, pol, col, by_match) LOOP
    SELECT pg_get_expr(y.polqual, y.polrelid) AS q, pg_get_expr(y.polwithcheck, y.polrelid) AS w INTO p
      FROM pg_policy y WHERE y.polrelid = to_regclass(e.tab) AND y.polname = e.pol;
    IF NOT FOUND OR strpos(p.q, format('(%s = app_user_id())', e.col)) = 0 THEN RAISE EXCEPTION 'db/251: %.% does not read as it did', e.tab, e.pol; END IF;
    CONTINUE WHEN strpos(p.q, split_part(e.stops, ',', 1)) > 0;   -- a second paste
    v_n := format('(%s = app_user_id() AND NOT %s)', e.col, e.stops);
    v_q := replace(p.q, format('(%s = app_user_id())', e.col), v_n);
    v_w := replace(p.w, format('(%s = app_user_id())', e.col), v_n);
    EXECUTE format('ALTER POLICY %I ON %I USING (%s)', e.pol, e.tab, v_q) || CASE WHEN v_w IS NOT NULL THEN format(' WITH CHECK (%s)', v_w) ELSE '' END;
  END LOOP;
END $own$;
-- He reads his one notice while the stop stands, whatever else he still holds.
DROP POLICY IF EXISTS notification_work_stopped ON notification;
CREATE POLICY notification_work_stopped ON notification FOR SELECT TO scrbrd_app
  USING (kind = 'system' AND recipient_id = app_user_id() AND (stop_notice_is_mine(id) OR stop_told_is_mine(id)));
-- No ball from him for a match his school plays in, wherever he holds the pen.
DROP POLICY IF EXISTS ball_event_not_stopped ON ball_event;
CREATE POLICY ball_event_not_stopped ON ball_event AS RESTRICTIVE FOR INSERT TO scrbrd_app WITH CHECK (NOT i_am_stopped_at(match_id));
-- Nor the toss, a review or a report on a player from it, whichever school's scorer or umpire he is there as.
DO $match$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['match_toss', 'drs_review', 'disciplinary_record'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_not_stopped', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT TO scrbrd_app WITH CHECK (NOT i_am_stopped_at(match_id))', t || '_not_stopped', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_not_stopped_change', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE TO scrbrd_app USING (NOT i_am_stopped_at(match_id))', t || '_not_stopped_change', t);
  END LOOP;
END $match$;

-- ── 4. Every body that asks whether an assignment is paused ───────
-- "… AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)"
-- gains "AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)", in whatever words that body names them.
-- app_can() is asked for every row of every read, so it and its copies (app_can_held(), app_can_but_player(),
-- app_can_but_scorer()) carry the question's own words, not the call; db/99 §230 holds the two to one answer.
DO $stops$
DECLARE
  f record; v_def text; v_acl text;
  asks constant text := '(NOT EXISTS\s*\(\s*SELECT 1\s+FROM duty_suspension (\w+)\s+WHERE \2\.assignment_id = (\w+)\.id\s+AND \2\.lifted_at IS NULL\s*\))(?! AND (?:NOT safeguarding_stops|NOT assignment_stopped|\(\w+\.role IN))';
  gains constant text := '\1 AND NOT safeguarding_stops(\3.person_id, \3.school_id, \3.role)';
  -- A body the application runs as itself asks by the assignment.
  gains_own constant text := '\1 AND NOT assignment_stopped(\3.id)';
  -- One read of his own open stops, for the statement's whole answer: all but the roles in §2 that go on counting. A
  -- platform role is at no school, and is asked of the school it is reaching into; the owner's is never stopped.
  inline constant text := '\1 AND (\3.role IN (''guardian'', ''selfaccess'', ''player'', ''superadmin'') OR coalesce(\3.school_id, p_school) IS NULL OR coalesce(\3.school_id, p_school) <> ALL (ARRAY(SELECT z.school_id FROM safeguarding_suspension z WHERE z.person_id = app_user_id() AND z.lifted_at IS NULL)))';
BEGIN
  FOR f IN SELECT p.oid, p.proname, p.prosecdef, p.proacl::text AS acl FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
            WHERE ns.nspname = 'public' AND p.prokind = 'f' AND p.prosrc ~ asks LOOP
    v_def := regexp_replace(pg_get_functiondef(f.oid), asks, CASE WHEN f.proname IN ('app_can', 'app_can_held', 'app_can_but_player', 'app_can_but_scorer') THEN inline WHEN NOT f.prosecdef THEN gains_own ELSE gains END, 'g');
    EXECUTE v_def;
    SELECT p.proacl::text INTO v_acl FROM pg_proc p WHERE p.oid = f.oid AND p.prosrc !~ asks;
    IF NOT FOUND OR v_acl IS DISTINCT FROM f.acl THEN RAISE EXCEPTION 'db/251: % did not take the question, or lost its rights', f.oid::regprocedure; END IF;
  END LOOP;
END $stops$;

-- ── 5. The bodies that say it another way, each by its own exact text ─
DO $edits$
DECLARE e record; v_def text; v_src text; v_acl text; v_n integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    -- Who is reached by a push or an email about a school.
    ('push_candidates(uuid)', 'AND a.active', 'AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('email_candidates_for(uuid)', 'AND a.active', 'AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    -- Whom the school tells, and whom it asks.
    ('guardian_claim_notice(uuid)', 'WHERE x.active', 'WHERE x.active AND NOT safeguarding_stops(x.person_id, x.school_id, x.role)'),
    ('note_share_take_back(uuid,text)', 'a.role = ''principal'' AND a.active', 'a.role = ''principal'' AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('role_platform_notice(uuid,uuid)', 'x.role = ''principal'' AND x.active', 'x.role = ''principal'' AND x.active AND NOT safeguarding_stops(x.person_id, x.school_id, x.role)'),
    ('result_ack_reminders_at(timestamptz)', 'WHERE a.active', 'WHERE a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('result_umpire_lapse_notices(uuid,text,timestamptz,uuid)', 'WHERE a.active', 'WHERE a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('second_step_confirm(uuid,uuid,text,uuid,text)', 'WHERE a.school_id = p_school AND a.active', 'WHERE a.school_id = p_school AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('second_step_principal_can(uuid,text,uuid)', 'a.school_id = p_school AND a.active', 'a.school_id = p_school AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('match_award_instead(uuid,uuid)', 'a.role = ''directorofsport'' AND a.active', 'a.role = ''directorofsport'' AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('potm_side_coach_name(uuid,text)', 'a.role = ''coach'' AND a.active', 'a.role = ''coach'' AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    -- Whether he is somebody here.
    ('lift_at_school(uuid)', 'a.school_id = p_school AND a.active', 'a.school_id = p_school AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('ground_staff_here(uuid)', 'a.role = ''facilities'' AND a.active', 'a.role = ''facilities'' AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('ground_work_staff(uuid)', 'a.role = ''facilities'' AND a.active', 'a.role = ''facilities'' AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('my_match_duties()', 'WHERE a.id = o.assignment_id AND a.active)', 'WHERE a.id = o.assignment_id AND a.active) AND NOT stopped_at_match(o.person_id, o.match_id)'),
    ('official_notice_is_mine(uuid,uuid)', 'o.person_id = app_user_id())', 'o.person_id = app_user_id() AND NOT stopped_at_match(o.person_id, o.match_id))'),
    -- A side whose coach is stopped has no coach; a duty and a trip whose person is stopped have nobody.
    ('ask_side_coach()', 'a.role = ''coach'' AND a.active', 'a.role = ''coach'' AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)'),
    ('ask_fixture(timestamptz)', 'o.match_id = fx.id AND NOT o.withdrawn', 'o.match_id = fx.id AND NOT o.withdrawn AND NOT stopped_at_match(o.person_id, o.match_id)'),
    ('ask_fixture(timestamptz)', 't.school_id = e.school_id AND t.cancelled_at IS NULL', 't.school_id = e.school_id AND t.cancelled_at IS NULL AND NOT safeguarding_stops(t.driver_id, t.school_id, ''driver'')'),
    ('ask_words(text,text,integer,date,timestamptz,text)', 'and no transport is on record.', 'and no transport is on record, or nobody is down to drive it.'),
    ('match_officials_sheet(uuid)', 'WHERE o.match_id = m.id AND NOT o.withdrawn', 'WHERE o.match_id = m.id AND NOT o.withdrawn AND NOT stopped_at_match(o.person_id, o.match_id)'),
    ('match_scorers(uuid)', 'o.duty = ''scorer'' AND NOT o.withdrawn', 'o.duty = ''scorer'' AND NOT o.withdrawn AND NOT stopped_at_match(o.person_id, o.match_id)'),
    ('broadcast_state(uuid)', 'o.match_id = m.id AND NOT o.withdrawn AND o.duty IN (''umpire'',''third_umpire'')', 'o.match_id = m.id AND NOT o.withdrawn AND NOT stopped_at_match(o.person_id, o.match_id) AND o.duty IN (''umpire'',''third_umpire'')'),
    ('match_official_add(uuid,text,text,uuid,text)', 'IF v_person = app_user_id() THEN', 'IF stopped_at_match(v_person, m.id) THEN RETURN QUERY SELECT false, CASE WHEN safeguarding_stops(v_person, m.school_id, NULL) THEN stop_said(m.school_id, ''no_such_official'') ELSE ''not_on_this_match'' END, NULL::uuid, false; RETURN; END IF;
  IF v_person = app_user_id() THEN'),
    ('trip_driver_name(uuid)', 'WHERE t.id = p_trip AND app_user_id() IS NOT NULL', 'WHERE t.id = p_trip AND trip_driver_now(t.id) IS NOT NULL AND app_user_id() IS NOT NULL'),
    -- He drives nobody else's child, and gives no first aid to one.
    ('lift_driver_standing(uuid,uuid)', 'IF lift_is_pupil(p_person) THEN RETURN ''pupil_excluded''; END IF;', 'IF lift_is_pupil(p_person) THEN RETURN ''pupil_excluded''; END IF;
  IF safeguarding_stops(p_person, p_school, NULL) THEN RETURN ''work_stopped''; END IF;'),
    ('first_aider_barred(uuid,uuid)', 'SELECT person_is_pupil(p_person)', 'SELECT stopped_at_match(p_person, p_match)
      OR person_is_pupil(p_person)'),
    -- Whoever looks each few minutes for a first-aider who no longer stands names him; of this, nobody.
    ('first_aid_watch_for(uuid,uuid)', 'WHEN l.for_day <> sa_date(m.starts_at) THEN', 'WHEN stopped_at_match(l.person_id, l.match_id) THEN ''A first-aider is no longer down.''
      WHEN l.for_day <> sa_date(m.starts_at) THEN'),
    -- A link to a child, a side or a school is not made for him without a person looking.
    ('team_invite_confirm(uuid,uuid)', 'OR person_is_pupil(r.person_id)', 'OR safeguarding_stops(r.person_id, r.school_id, NULL) OR person_is_pupil(r.person_id)'),
    ('school_request_accept(uuid,uuid,text,text,boolean,text,text,text,uuid[],uuid)', 'OR EXISTS (SELECT 1 FROM duty_suspension x', 'OR safeguarding_stops(a.person_id, a.school_id, a.role) OR EXISTS (SELECT 1 FROM duty_suspension x'),
    ('family_register_try(uuid,uuid,text,date,uuid,bytea,text)', 'OR EXISTS (SELECT 1 FROM role_assignment a JOIN duty_suspension s', 'OR safeguarding_stops(p_user, p_school, NULL)
      OR EXISTS (SELECT 1 FROM role_assignment a JOIN duty_suspension s'),
    -- What an officer shared with him as staff is shut; a concern about somebody stopped goes where one about him working would.
    ('my_safeguarding_shares()', 'WHERE sh.with_person_id = app_user_id()', 'WHERE sh.with_person_id = app_user_id() AND (sh.with_link_id IS NOT NULL OR NOT safeguarding_stops(sh.with_person_id, c.school_id, NULL))'),
    ('safeguarding_share_open(uuid)', 'IF c.state <> ''open''', 'IF (s.with_link_id IS NULL AND safeguarding_stops(s.with_person_id, c.school_id, NULL)) OR c.state <> ''open'''),
    ('safeguarding_concern_raise(uuid,text,text[],text,text,text,uuid,uuid,text,date,text,text,boolean,uuid)', 'NOT person_live_at(p_subject_person, v_school) THEN', 'NOT person_live_at(p_subject_person, v_school) AND NOT stopped_as(p_subject_person, v_school, NULL) THEN'),
    ('safeguarding_route(uuid,text,uuid)', 'IF person_live_at(p_subject_person, p_school, ARRAY[''dso''])', 'IF person_live_at(p_subject_person, p_school, ARRAY[''dso'']) OR stopped_as(p_subject_person, p_school, ARRAY[''dso''])'),
    ('safeguarding_route(uuid,text,uuid)', 'ELSIF v_kind <> ''dso''', 'ELSIF v_kind <> ''dso'' AND stopped_as(p_subject_person, p_school, ARRAY[''principal'', ''directorofsport'', ''schooladmin'', ''sportsadmin'']) THEN
      v_kind := ''leadership'';
    ELSIF v_kind <> ''dso'''),
    -- What names him and nobody else: his own duty, trip, lift, book or post is not his while he is stopped.
    ('first_aid_understood(uuid)', 'x.taken_off_at IS NULL AND x.understood_at IS NULL', 'x.taken_off_at IS NULL AND NOT safeguarding_stops(x.person_id, x.school_id, NULL) AND x.understood_at IS NULL'),
    ('first_aid_notice_is_mine(uuid,uuid)', 'l.person_id = app_user_id()', 'l.person_id = app_user_id() AND NOT safeguarding_stops(l.person_id, l.school_id, NULL)'),
    ('lift_is_driver(lift_offer)', 'o.driver_id = app_user_id()', 'o.driver_id = app_user_id() AND NOT safeguarding_stops(o.driver_id, o.school_id, NULL)'),
    ('lift_my_offers()', 'o.driver_id = app_user_id()', 'o.driver_id = app_user_id() AND NOT safeguarding_stops(o.driver_id, o.school_id, NULL)'),
    ('trip_driven_matches()', 't.driver_id = app_user_id()', 't.driver_id = app_user_id() AND NOT safeguarding_stops(t.driver_id, t.school_id, ''driver'')'),
    ('second_account_waiting(uuid)', 's.holder_user_id = app_user_id()', 's.holder_user_id = app_user_id() AND NOT safeguarding_stops(s.holder_user_id, s.school_id, NULL)'),
    ('news_public_request(uuid)', 'IF n.author_id IS DISTINCT FROM app_user_id() OR', 'IF n.author_id IS DISTINCT FROM app_user_id() OR safeguarding_stops(n.author_id, n.school_id, NULL) OR'),
    ('news_plan_discard(uuid)', 'n.author_id IS DISTINCT FROM v_me THEN', 'n.author_id IS DISTINCT FROM v_me OR safeguarding_stops(v_me, n.school_id, NULL) THEN'),
    -- A lift already on the road when its driver was stopped is the overseers' to settle, seat by seat.
    ('lift_exception_rows(uuid,uuid)', 'WHEN s.handover_kind IS NULL AND o.arrived_at IS NOT NULL AND', 'WHEN s.handover_kind IS NULL AND (o.arrived_at IS NOT NULL OR safeguarding_stops(o.driver_id, o.school_id, NULL)) AND'),
    -- Whoever gives him something there is answered in words, before the refusal in §3.
    ('duty_link(uuid)', '  INSERT INTO role_assignment (person_id, role, school_id, team_code, fixture_id)', '  IF stopped_at_match(d.person_id, d.match_id) THEN RETURN QUERY SELECT false, CASE WHEN safeguarding_stops(d.person_id, d.school_id, NULL) THEN stop_said(d.school_id, ''no_account'') ELSE ''not_on_this_match'' END, NULL::uuid; RETURN; END IF;
  INSERT INTO role_assignment (person_id, role, school_id, team_code, fixture_id)'),
    ('match_official_link(uuid)', 'match_school(d.match_id), NULL::uuid), false) THEN', 'match_school(d.match_id), NULL::uuid), false)
     OR stopped_at_match(d.person_id, d.match_id) THEN'),
    ('role_request_grant_as(uuid,uuid,text,uuid,text)', 'IF r.state <> ''pending'' THEN RETURN QUERY SELECT false, ''already_decided'', NULL::uuid; RETURN; END IF;', 'IF r.state <> ''pending'' THEN RETURN QUERY SELECT false, ''already_decided'', NULL::uuid; RETURN; END IF;
  IF safeguarding_stops(r.person_id, r.school_id, NULL) AND NOT (r.role IN (''player'', ''selfaccess'') AND person_is_pupil(r.person_id)) THEN RETURN QUERY SELECT false, stop_said(r.school_id, ''not_permitted''), NULL::uuid; RETURN; END IF;'),
    ('access_request_decide(uuid,boolean,text,integer)', '  INSERT INTO role_assignment (person_id, role, school_id, team_code,', '  IF safeguarding_stops(r.requested_by, r.school_id, ''enquiry'') THEN RETURN QUERY SELECT false, stop_said(r.school_id, ''granter_lacks_access''), NULL::uuid; RETURN; END IF;
  INSERT INTO role_assignment (person_id, role, school_id, team_code,'),
    ('support_access_begin(uuid,text,text,text,integer)', '  v_until := now() + make_interval(mins => p_minutes);', '  IF safeguarding_stops(v_actor, p_school, p_role) THEN RETURN QUERY SELECT false, ''not_permitted'', NULL::uuid, NULL::timestamptz; RETURN; END IF;
  v_until := now() + make_interval(mins => p_minutes);'),
    ('safeguarding_share(uuid,uuid,text[],timestamp with time zone,text,uuid)', '  IF person_is_pupil(p_with) THEN', '  IF p_with_link IS NULL AND safeguarding_stops(p_with, c.school_id, NULL) THEN
    RETURN QUERY SELECT false, ''recipient_is_stopped'', NULL::uuid; RETURN;
  END IF;
  IF person_is_pupil(p_with) THEN'),
    -- The office's own door to a parent's link says so before it writes.
    ('guardian_link_establish(uuid,uuid,text)', '  v_team := player_team(p_player);', '  IF safeguarding_stops(p_guardian, v_school, NULL) THEN RETURN QUERY SELECT false, stop_said(v_school, ''not_permitted''), NULL::uuid; RETURN; END IF;
  v_team := player_team(p_player);'),
    -- The pen, the pad that opens by itself and the away side's pen, for a match his school plays in at either end.
    ('scoring_claim(uuid,text)', 'IF NOT coalesce(app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match), false)', 'IF NOT coalesce(app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match) AND NOT i_am_stopped_at(p_match), false)'),
    ('scoring_claim_handover(uuid,text,text)', 'IF NOT app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match) THEN', 'IF i_am_stopped_at(p_match) OR NOT app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match) THEN'),
    ('scoring_verify_takeover(uuid,text,integer,integer,integer)', 'IF NOT app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match)', 'IF i_am_stopped_at(p_match) OR NOT app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match)'),
    ('check_book_side_of(uuid)', 'WHEN app_user_id() IS NULL OR app_pad_scoped() THEN NULL', 'WHEN app_user_id() IS NULL OR app_pad_scoped() OR i_am_stopped_at(p_match) THEN NULL'),
    -- Nor does he settle the books or hold the result as its umpire, by whichever school's or union's appointment.
    ('match_umpire_is(uuid,uuid)', 'SELECT p_user IS NOT NULL AND p_match IS NOT NULL AND EXISTS (', 'SELECT p_user IS NOT NULL AND p_match IS NOT NULL AND NOT stopped_at_match(p_user, p_match) AND EXISTS ('),
    ('check_book_umpire_is(uuid,uuid)', 'SELECT p_user IS NOT NULL AND CASE', 'SELECT p_user IS NOT NULL AND NOT stopped_at_match(p_user, p_match) AND CASE'),
    ('scoring_pen_can(text,uuid)', '  SELECT ', '  SELECT NOT i_am_stopped_at(p_match) AND '),
    ('scoring_away_pen_mine(uuid)', 'SELECT app_user_id() IS NOT NULL', 'SELECT app_user_id() IS NOT NULL AND NOT i_am_stopped_at(p_match)'),
    ('scoring_away_pen_may(uuid)', 'SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped()', 'SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND NOT i_am_stopped_at(p_match)'),
    ('pad_resume_issue(uuid,text,jsonb)', 'IF NOT app_can(''scoring.edit'', match_school(p_match), match_team(p_match), NULL, p_match) THEN', 'IF i_am_stopped_at(p_match) OR NOT app_can(''scoring.edit'', match_school(p_match), match_team(p_match), NULL, p_match) THEN'),
    ('pad_resume_reclaim(uuid)', 'IF NOT app_can(''scoring.edit'', match_school(p_match), match_team(p_match), NULL, p_match) THEN', 'IF i_am_stopped_at(p_match) OR NOT app_can(''scoring.edit'', match_school(p_match), match_team(p_match), NULL, p_match) THEN'),
    ('pad_resume_toss(uuid,text,text)', 'IF NOT app_can(''scoring.edit'', match_school(p_match), match_team(p_match), NULL, p_match) THEN', 'IF i_am_stopped_at(p_match) OR NOT app_can(''scoring.edit'', match_school(p_match), match_team(p_match), NULL, p_match) THEN'),
    -- A stop that stands after its concern is closed is asked about every week (§8).
    ('ask_gap(text)', '''age_sheet'')', '''age_sheet'', ''stop_stands'')'),
    ('ask_open(timestamptz,uuid)', 'UNION ALL SELECT * FROM ask_side_coach() WHERE p_me IS NULL)', 'UNION ALL SELECT * FROM ask_side_coach() WHERE p_me IS NULL UNION ALL SELECT * FROM ask_stop_stands() WHERE p_me IS NULL)'),
    ('ask_words(text,text,integer,date,timestamptz,text)', 'RETURN QUERY SELECT v.t, v.b FROM (VALUES', 'RETURN QUERY SELECT v.t, v.b FROM (VALUES
    (''stop_stands'', ''A suspension still stands'', CASE WHEN one THEN ''Somebody'' ELSE p_n || '' people'' END || '' at '' || p_school || CASE WHEN one THEN '' is'' ELSE '' are'' END || '' still suspended after the matter was closed. Open Safeguarding: lift it, or keep it.''),'),
    -- A principal who is stopped confirms nobody, so he is not the one the switch needs.
    ('second_step_turn_on(uuid,uuid)', 'a.role = ''principal'' AND a.school_id = p_school AND a.active', 'a.role = ''principal'' AND a.school_id = p_school AND a.active AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)')
  ) x(fn, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = to_regprocedure(e.fn);
    IF NOT FOUND THEN RAISE EXCEPTION 'db/251: there is no %', e.fn; END IF;
    CONTINUE WHEN strpos(replace(v_src, E'\r', ''), e.b) > 0;                         -- a second paste
    v_n := (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a);
    IF v_n <> 1 THEN RAISE EXCEPTION 'db/251: % holds "%" % times, not once; read what changed it before pasting', e.fn, e.a, v_n; END IF;
    v_def := replace(replace(pg_get_functiondef(to_regprocedure(e.fn)), E'\r', ''), e.a, e.b);
    EXECUTE v_def;
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(e.fn)) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/251: % lost its rights', e.fn; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
              WHERE ns.nspname = 'public' AND p.prosrc ~ 'duty_suspension (\w+)\s+WHERE \1\.assignment_id = \w+\.id' AND p.prosrc !~ 'safeguarding_stops\(|assignment_stopped\(|safeguarding_suspension') THEN
    RAISE EXCEPTION 'db/251: a body that reads a paused assignment does not read a stop';
  END IF;
END $edits$;

-- ── 6. What is left with nobody on it ─────────────────────────────
/**
 * The matches, trips, first aid and side he was down for in the next fourteen days, told at once to those who fill
 * them: "a scorer is needed", and never whose place it was or why. db/238 asks again until each is filled.
 */
CREATE OR REPLACE FUNCTION safeguarding_gaps_told(p_person uuid, p_school uuid) RETURNS void AS $$
DECLARE r record; v_to uuid[]; v_say text;
BEGIN
  FOR r IN SELECT DISTINCT o.duty, o.school_id AS at, m.id, m.starts_at, m.team_code FROM match_official o JOIN match m ON m.id = o.match_id
            WHERE o.person_id = p_person AND p_school IN (m.school_id, m.away_school_id) AND NOT o.withdrawn AND m.status IN ('scheduled', 'live')
              AND sa_date(m.starts_at) BETWEEN sa_today() - 5 AND sa_today() + 14
              AND (m.status = 'live' OR sa_date(m.starts_at) >= sa_today()) ORDER BY m.starts_at, m.id LOOP
    v_to := first_aid_staff(r.at, NULL, NULL, ARRAY['directorofsport', 'sportsadmin']);
    IF r.starts_at < now() + interval '1 day' THEN v_to := v_to || first_aid_staff(r.at, r.team_code, r.id, ARRAY['coach', 'teammanager']); END IF;
    v_say := CASE r.duty WHEN 'scorer' THEN 'A scorer is needed' WHEN 'umpire' THEN 'An umpire is needed' WHEN 'third_umpire' THEN 'A third umpire is needed' ELSE 'A referee is needed' END;
    PERFORM first_aid_send(v_to, r.at, r.id, NULL, v_say,
      first_aid_match_words(r.id, r.at) || CASE r.duty WHEN 'scorer' THEN ': nobody is down to score now.' WHEN 'umpire' THEN ': somebody is needed to umpire.' ELSE ': that duty has nobody now.' END
        || ' Name somebody on Officials.', 'high');
  END LOOP;

  FOR r IN SELECT m.id, m.team_code, t.departed_at IS NOT NULL AS gone, trip_driver_number(t.id) IS NOT NULL AS numbered FROM trip t JOIN match m ON m.id = t.match_id
            WHERE t.driver_id = p_person AND t.school_id = p_school AND t.cancelled_at IS NULL AND t.arrived_at IS NULL
              AND m.status IN ('scheduled', 'live') AND sa_date(coalesce(t.depart_at, m.starts_at)) BETWEEN sa_today() - 1 AND sa_today() + 14
            ORDER BY m.starts_at, m.id LOOP
    v_to := ARRAY(SELECT f.person_id FROM ask_first(p_school, ARRAY['transportcoordinator', 'sportsadmin', 'schooladmin'], NULL) f);
    IF r.gone THEN v_to := v_to || first_aid_staff(p_school, r.team_code, r.id, ARRAY['coach', 'teammanager']); END IF;
    PERFORM first_aid_send(v_to, p_school, r.id, NULL, 'A driver is needed',
      first_aid_match_words(r.id, p_school) || CASE WHEN r.gone THEN ': the bus has left and needs another driver. ' || CASE WHEN r.numbered THEN 'Its driver''s number is on Transport: phone the bus now' ELSE 'SCRBRD holds no number for its driver: phone whoever is on the bus now' END || ', and mark it arrived when it is in.'
                                                    ELSE ': nobody is down to drive the bus now. Name a driver on Transport.' END, 'high');
  END LOOP;

  -- db/239 has its own words for a first-aider gone. Marked as told, so that nobody is told again by the watch.
  FOR r IN SELECT l.id FROM match_first_aider l JOIN match m ON m.id = l.match_id WHERE l.person_id = p_person AND p_school IN (m.school_id, m.away_school_id) AND l.taken_off_at IS NULL AND l.gone_told_at IS NULL AND l.for_day >= sa_today() - 5 ORDER BY l.for_day, l.id LOOP
    UPDATE match_first_aider x SET gone_told_at = now() WHERE x.id = r.id;
    PERFORM first_aider_gone(r.id, 'A first-aider is no longer down.');
  END LOOP;

  -- The sides he coaches, where he was the only one: the same question db/238 asks, asked at once.
  FOR r IN SELECT q.person_id, q.item_id, q.school_id FROM ask_side_coach() q JOIN match m ON m.id = q.item_id
            WHERE q.school_id = p_school AND EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_person AND a.school_id = p_school AND a.role = 'coach' AND a.active
                                                        AND a.team_code IN (CASE WHEN m.school_id = p_school THEN m.team_code END, CASE WHEN m.away_school_id = p_school THEN m.away_team_code END)) LOOP
    PERFORM first_aid_send(ARRAY[r.person_id], p_school, r.item_id, NULL, 'A side needs a coach',
      first_aid_match_words(r.item_id, p_school) || ': the side has no coach now. Name one on People.', 'high');
  END LOOP;

  -- The pen he holds: every ball sent is kept, and the hold runs out now rather than in ninety seconds. A match the
  -- away side's scorer keeps (db/195) goes back to the home side, which is who may take it from him.
  FOR r IN UPDATE scoring_session x SET lease_until = least(x.lease_until, now()) FROM match m
            WHERE m.id = x.match_id AND x.holder_user_id = p_person AND x.state <> 'idle' AND m.status IN ('scheduled', 'live')
              AND p_school IN (m.school_id, m.away_school_id)
            RETURNING m.id, m.team_code, m.school_id LOOP
    PERFORM first_aid_send(first_aid_staff(r.school_id, NULL, NULL, ARRAY['directorofsport', 'sportsadmin']) || first_aid_staff(r.school_id, r.team_code, r.id, ARRAY['coach', 'assistantcoach', 'teammanager']),
      r.school_id, r.id, NULL, 'The scoring needs somebody',
      first_aid_match_words(r.id, r.school_id) || ': nobody is scoring now. The score so far is kept. Open the match and take over the scoring.', 'high');
  END LOOP;
  -- The second book he keeps: closed, so somebody else can open one at once.
  UPDATE match_check_book b SET closed_at = now(), closed_why = 'closed' FROM match m
   WHERE m.id = b.match_id AND b.keeper_id = p_person AND b.closed_at IS NULL AND p_school = CASE b.side WHEN 'home' THEN m.school_id ELSE m.away_school_id END;

  -- The lifts he offered to other people's children, in the words of any lift that ends.
  -- One already on the road is not cancelled under the children in it: the school is told to see them in.
  FOR r IN SELECT o.id, o.match_id, o.team_code FROM lift_offer o WHERE o.driver_id = p_person AND o.school_id = p_school AND o.state IN ('open', 'closed') ORDER BY o.id LOOP
    IF lift_on_the_road(r.id) THEN
      PERFORM first_aid_send(ARRAY(SELECT f.person_id FROM ask_first(p_school, ARRAY['transportcoordinator', 'sportsadmin', 'schooladmin'], NULL) f)
          || first_aid_staff(p_school, r.team_code, r.match_id, ARRAY['coach', 'teammanager']), p_school, r.match_id, NULL, 'A lift needs checking',
        lift_offer_words(r.id) || ' has left. Phone the families now and make sure every child has arrived.', 'high');
    ELSE
      PERFORM lift_offer_end(r.id, 'cancelled', 'link_ended', NULL, false);
    END IF;
  END LOOP;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 7. The stop, and its end ──────────────────────────────────────
/** Told at once of a stop, by whom and never why: to the officers above the school, or the owner where there are none; and to whoever set it, where that is another. Telling never undoes what it is about. */
CREATE OR REPLACE FUNCTION stop_tell(p_stop uuid, p_title text, p_body text, p_setter boolean, p_to uuid[] DEFAULT '{}') RETURNS void AS $$
DECLARE z safeguarding_suspension%ROWTYPE; v_up uuid[]; w uuid; v_n uuid;
BEGIN
  SELECT * INTO z FROM safeguarding_suspension x WHERE x.id = p_stop;
  v_up := array_remove(array_remove(stop_officers_above(z.school_id), z.person_id), app_user_id());
  IF cardinality(v_up) = 0 THEN v_up := array_remove(stop_owners(), app_user_id()); END IF;
  FOR w IN SELECT DISTINCT x FROM unnest(v_up || p_to || CASE WHEN p_setter THEN ARRAY[z.set_by] ELSE '{}' END) x WHERE x IS NOT NULL AND x <> z.person_id AND x IS DISTINCT FROM app_user_id() LOOP
    INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, recipient_id)
    VALUES (z.school_id, 'school', 'system', 'high', p_title, p_body, 'fixture.read', false, 'system', w) RETURNING id INTO v_n;
    INSERT INTO safeguarding_suspension_told (notice_id, suspension_id, person_id) VALUES (v_n, z.id, w);
  END LOOP;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'db/251: a notice about a stop was not sent (SQLSTATE %)', SQLSTATE;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Can anybody at the school give or end a role? */
CREATE OR REPLACE FUNCTION school_has_keeper(p_school uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
                   JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'user.role.assign'
                  WHERE a.school_id = p_school AND a.role IN ('principal', 'schooladmin') AND person_live_at(a.person_id, a.school_id, ARRAY[a.role]))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** An officer whose role or account ends while a stop she set stands: she and those above are told, and who may lift it now. */
CREATE OR REPLACE FUNCTION stop_setter_ended() RETURNS trigger AS $$
DECLARE z record; v_who uuid;
BEGIN
  v_who := CASE WHEN TG_TABLE_NAME = 'app_user' THEN NEW.id ELSE (to_jsonb(NEW) ->> 'person_id')::uuid END;
  FOR z IN SELECT x.id, s.name, u.name AS officer FROM safeguarding_suspension x JOIN school s ON s.id = x.school_id JOIN app_user u ON u.id = x.set_by
            WHERE x.set_by = v_who AND x.lifted_at IS NULL AND (TG_TABLE_NAME = 'app_user' OR x.held_at = (to_jsonb(NEW) ->> 'school_id')::uuid) LOOP
    PERFORM stop_tell(z.id, 'An officer''s role has ended', z.officer || ' is no longer the safeguarding officer who can lift a suspension set at ' || z.name || '. The suspension stands. '
      || CASE WHEN (SELECT min(l.tier) FROM stop_lifters(z.id) l) = 3 THEN 'Only the platform''s owner can lift it now.' ELSE 'Another safeguarding officer can lift it.' END, true);
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'db/251: an officer''s end was not told (SQLSTATE %)', SQLSTATE; RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS role_assignment_stop_setter_ended ON role_assignment;
CREATE TRIGGER role_assignment_stop_setter_ended AFTER UPDATE OF active, valid_until, expires_at ON role_assignment
  FOR EACH ROW WHEN (NEW.role = 'dso' AND OLD.active AND (NOT NEW.active OR NEW.valid_until IS DISTINCT FROM OLD.valid_until OR NEW.expires_at IS DISTINCT FROM OLD.expires_at)
                     AND (NOT NEW.active OR NEW.valid_until <= current_date + 1 OR NEW.expires_at <= now())) EXECUTE FUNCTION stop_setter_ended();
DROP TRIGGER IF EXISTS app_user_stop_setter_ended ON app_user;
CREATE TRIGGER app_user_stop_setter_ended AFTER UPDATE OF active ON app_user
  FOR EACH ROW WHEN (OLD.active AND NOT NEW.active) EXECUTE FUNCTION stop_setter_ended();

/** Not somebody to stop: a pupil under eighteen, or whose age is not known; or one of age who plays here and works with nobody. */
CREATE OR REPLACE FUNCTION safeguarding_not_an_adult(p_person uuid) RETURNS boolean AS $$
  SELECT person_is_pupil(p_person)
     AND NOT (person_pupil_of_age(p_person)
              AND (NOT EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_person AND a.role = 'player' AND a.active
                                  AND (a.valid_until IS NULL OR a.valid_until > sa_today()))
                   OR EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_person AND a.role NOT IN ('guardian', 'selfaccess', 'player') AND a.active
                                 AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now()))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Stop him, from an open concern the caller manages, at that concern's school.
 * → not_signed_in | no_such_concern | not_permitted | concern_closed | not_yourself | platform_owner | no_such_person | not_an_adult | already_stopped
 */
CREATE OR REPLACE FUNCTION safeguarding_suspend(p_person uuid, p_school uuid, p_concern uuid)
RETURNS TABLE (ok boolean, reason text, suspension_id uuid) AS $$
DECLARE c safeguarding_concern%ROWTYPE; v_id uuid; v_notice uuid; v_me uuid := app_user_id(); v_at text; v_name text; v_work boolean; v_keeper boolean; v_wide boolean;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::uuid; RETURN; END IF;
  SELECT * INTO c FROM safeguarding_concern x WHERE x.id = p_concern FOR UPDATE;
  IF NOT FOUND OR NOT safeguarding_manager(c.tenant_id) OR c.subject_person_id IS NOT DISTINCT FROM v_me OR c.school_id IS DISTINCT FROM p_school THEN
    RETURN QUERY SELECT false, 'no_such_concern', NULL::uuid; RETURN;
  END IF;
  IF NOT safeguarding_authority('safeguarding.suspend', c.tenant_id) THEN RETURN QUERY SELECT false, 'not_permitted', NULL::uuid; RETURN; END IF;
  IF c.state <> 'open' THEN RETURN QUERY SELECT false, 'concern_closed', NULL::uuid; RETURN; END IF;
  IF p_person = v_me THEN RETURN QUERY SELECT false, 'not_yourself', NULL::uuid; RETURN; END IF;
  -- The owner answers to no school: the province's officer deals with it.
  IF p_person = ANY (stop_owners()) THEN RETURN QUERY SELECT false, 'platform_owner', NULL::uuid; RETURN; END IF;
  SELECT u.name INTO v_name FROM app_user u WHERE u.id = p_person
     AND EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = u.id AND a.school_id = p_school);
  IF v_name IS NULL THEN RETURN QUERY SELECT false, 'no_such_person', NULL::uuid; RETURN; END IF;
  IF safeguarding_not_an_adult(p_person) THEN RETURN QUERY SELECT false, 'not_an_adult', NULL::uuid; RETURN; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('safeguarding_stop:' || p_person || ':' || p_school, 0));
  SELECT z.id INTO v_id FROM safeguarding_suspension z WHERE z.person_id = p_person AND z.school_id = p_school AND z.lifted_at IS NULL;
  IF FOUND THEN RETURN QUERY SELECT false, 'already_stopped', NULL::uuid; RETURN; END IF;

  SELECT s.name INTO v_at FROM school s WHERE s.id = p_school;
  -- Told upward: he is not whom the concern names, he runs the school or is an officer, or he is the last in its office.
  v_keeper := school_has_keeper(p_school);
  v_wide := p_person IS DISTINCT FROM c.subject_person_id OR person_live_at(p_person, p_school, ARRAY['principal', 'dso'])
         OR (person_live_at(p_person, p_school, ARRAY['schooladmin']) AND NOT EXISTS (SELECT 1 FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
               WHERE a.school_id = p_school AND a.role = 'schooladmin' AND a.person_id <> p_person AND person_live_at(a.person_id, p_school, ARRAY['schooladmin'])));
  v_work := EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_person AND a.school_id = p_school AND a.active AND a.role NOT IN ('guardian', 'selfaccess', 'player')
                       AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now()));
  INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, recipient_id)
  VALUES (p_school, 'school', 'system', 'high', CASE WHEN v_work THEN 'Your assignments are suspended' ELSE 'A message from the school' END,
          CASE WHEN v_work THEN 'Your assignments at ' || v_at || ' are suspended by the DSO. Contact the DSO.'
               ELSE 'You can''t give lifts or take on work at ' || v_at || ' at present. Your own child''s side is as it was. Contact the DSO.' END, 'fixture.read', false, 'system', p_person)
  RETURNING id INTO v_notice;
  INSERT INTO safeguarding_suspension (person_id, school_id, held_at, concern_id, set_by, notice_id)
  VALUES (p_person, p_school, c.tenant_id, c.id, v_me, v_notice) RETURNING id INTO v_id;
  INSERT INTO safeguarding_concern_note (concern_id, tenant_id, kind, body, written_by) VALUES (c.id, c.tenant_id, 'suspended', v_name, v_me);
  -- Telling is never what keeps him at work: he is stopped whatever becomes of it, and db/238 asks for whoever is needed.
  BEGIN PERFORM safeguarding_gaps_told(p_person, p_school);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'db/251: a gap was not told (SQLSTATE %)', SQLSTATE; END;
  IF v_wide THEN
    PERFORM stop_tell(v_id, 'Somebody at a school was suspended', v_name || ' was suspended at ' || v_at || ' on ' || to_char(sa_today(), 'FMDD FMMonth YYYY') || ' by ' || (SELECT u.name FROM app_user u WHERE u.id = v_me) || '.', false);
  END IF;
  -- Nobody left at the school to give or end a role: the owner names somebody.
  IF v_keeper AND NOT school_has_keeper(p_school) THEN
    PERFORM stop_tell(v_id, 'A school has nobody in its office', 'Nobody at ' || v_at || ' can give or end a role on SCRBRD now. Name a principal or an office administrator there on People.', false, stop_owners());
  END IF;
  RETURN QUERY SELECT true, NULL::text, v_id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Lift it, with a note. An id that is not his to lift, his own among them, answers as one that is not there.
 * → not_signed_in | no_such_suspension | already_lifted | note_required
 */
CREATE OR REPLACE FUNCTION safeguarding_suspension_lift(p_id uuid, p_note text) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE z safeguarding_suspension%ROWTYPE; v_me uuid := app_user_id(); v_note text := btrim(coalesce(p_note, ''));
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'; RETURN; END IF;
  SELECT * INTO z FROM safeguarding_suspension x WHERE x.id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT (stop_may_lift(z.id) OR (z.lifted_at IS NOT NULL AND z.person_id <> v_me AND safeguarding_authority('safeguarding.suspend', z.held_at))) THEN
    RETURN QUERY SELECT false, 'no_such_suspension'; RETURN;
  END IF;
  IF z.lifted_at IS NOT NULL THEN RETURN QUERY SELECT false, 'already_lifted'; RETURN; END IF;
  IF length(v_note) NOT BETWEEN 2 AND 2000 THEN RETURN QUERY SELECT false, 'note_required'; RETURN; END IF;
  UPDATE safeguarding_suspension x SET lifted_at = now(), lifted_by = v_me, lift_note = v_note WHERE x.id = z.id;
  -- His one notice is over with it.
  UPDATE notification n SET expires_at = now() WHERE n.id = z.notice_id;
  -- First-aider again where he can be: were he to go once more, those who keep the list are told once more.
  UPDATE match_first_aider l SET gone_told_at = NULL WHERE l.person_id = z.person_id AND l.taken_off_at IS NULL AND l.gone_told_at IS NOT NULL AND first_aider_stands(l.id);
  INSERT INTO safeguarding_concern_note (concern_id, tenant_id, kind, body, written_by)
  SELECT c.id, c.tenant_id, 'suspension_lifted', (SELECT u.name FROM app_user u WHERE u.id = z.person_id) || '. ' || v_note, v_me
    FROM safeguarding_concern c WHERE c.id = z.concern_id;
  IF v_me <> z.set_by THEN
    PERFORM stop_tell(z.id, 'A suspension was lifted', (SELECT u.name FROM app_user u WHERE u.id = z.person_id) || '''s suspension at ' || (SELECT s.name FROM school s WHERE s.id = z.school_id)
      || ' was lifted on ' || to_char(sa_today(), 'FMDD FMMonth YYYY') || ' by ' || (SELECT u.name FROM app_user u WHERE u.id = v_me) || ', who did not set it.', true);
  END IF;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 8. What the officer reads ─────────────────────────────────────
/** An adult at a school, for the officer's card: what he does there, what he is down for, and whether he has a child there. */
CREATE OR REPLACE FUNCTION safeguarding_stop_person(p_person uuid, p_school uuid) RETURNS jsonb AS $$
  SELECT jsonb_build_object('personId', u.id, 'name', u.name,
    'roles', coalesce((SELECT jsonb_agg(DISTINCT initcap(left(w.is, 1)) || substr(w.is, 2)) FROM (
                SELECT role_words(a.role) || coalesce(', ' || a.team_code, '') AS is FROM role_assignment a
                 WHERE a.person_id = u.id AND a.school_id = p_school AND a.active AND a.fixture_id IS NULL AND a.role NOT IN ('guardian', 'selfaccess', 'player')
                   AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now())) w), '[]'),
    'duties', (SELECT count(*) FROM match_official o JOIN match m ON m.id = o.match_id
                WHERE o.person_id = u.id AND p_school IN (m.school_id, m.away_school_id) AND NOT o.withdrawn AND (m.status = 'live' OR (m.status = 'scheduled' AND sa_date(m.starts_at) >= sa_today())))
            + (SELECT count(*) FROM match_first_aider l WHERE l.person_id = u.id AND l.school_id = p_school AND l.taken_off_at IS NULL AND l.for_day >= sa_today()),
    'trips', (SELECT count(*) FROM trip t JOIN match m ON m.id = t.match_id
               WHERE t.driver_id = u.id AND t.school_id = p_school AND t.cancelled_at IS NULL AND t.arrived_at IS NULL AND sa_date(coalesce(t.depart_at, m.starts_at)) >= sa_today()),
    'lifts', (SELECT count(*) FROM lift_offer o WHERE o.driver_id = u.id AND o.school_id = p_school AND o.state IN ('open', 'closed')),
    'liftsOnTheRoad', (SELECT count(*) FROM lift_offer o WHERE o.driver_id = u.id AND o.school_id = p_school AND o.state IN ('open', 'closed') AND lift_on_the_road(o.id)),
    'busOnTheRoad', (SELECT count(*) FROM trip t WHERE t.driver_id = u.id AND t.school_id = p_school AND t.cancelled_at IS NULL AND t.departed_at IS NOT NULL AND t.arrived_at IS NULL),
    'owner', u.id = ANY (stop_owners()),
    'parent', EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = u.id AND a.school_id = p_school AND a.role = 'guardian' AND a.active),
    'pupil', safeguarding_not_an_adult(u.id))
    FROM app_user u WHERE u.id = p_person AND EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = u.id AND a.school_id = p_school)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The card on a concern: the adult it names, the other adults who work at the school, and who is or was stopped from it. NULL to anybody who may not. */
CREATE OR REPLACE FUNCTION safeguarding_stop_card(p_concern uuid) RETURNS jsonb AS $$
DECLARE c safeguarding_concern%ROWTYPE; v_me uuid := app_user_id();
BEGIN
  SELECT * INTO c FROM safeguarding_concern x WHERE x.id = p_concern;
  IF v_me IS NULL OR c.id IS NULL OR NOT safeguarding_manager(c.tenant_id) OR c.subject_person_id IS NOT DISTINCT FROM v_me
     OR NOT safeguarding_authority('safeguarding.suspend', c.tenant_id) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('schoolId', c.school_id, 'schoolName', (SELECT s.name FROM school s WHERE s.id = c.school_id), 'open', c.state = 'open',
    'named', safeguarding_stop_person(c.subject_person_id, c.school_id),
    'people', coalesce((SELECT jsonb_agg(safeguarding_stop_person(w.id, c.school_id) ORDER BY w.name, w.id) FROM (
                 SELECT DISTINCT u.id, u.name FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
                  WHERE a.school_id = c.school_id AND a.active AND a.role NOT IN ('guardian', 'selfaccess', 'player') AND u.id <> v_me
                    AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now())
                    AND NOT safeguarding_not_an_adult(u.id)
                    AND NOT safeguarding_stops(u.id, c.school_id, NULL)
                    AND NOT u.id = ANY (stop_owners())) w), '[]'),
    -- Whom to phone where the school can't stop somebody: the officers above it, by name.
    'above', coalesce((SELECT jsonb_agg(u.name ORDER BY u.name) FROM app_user u WHERE u.id = ANY (stop_officers_above(c.school_id))), '[]'),
    'stopped', coalesce((SELECT jsonb_agg(jsonb_build_object('id', z.id, 'personId', z.person_id, 'name', u.name, 'since', z.set_at, 'by', b.name,
                                  'liftedAt', z.lifted_at, 'liftedBy', l.name, 'note', z.lift_note, 'here', z.concern_id IS NOT DISTINCT FROM c.id) ORDER BY z.set_at DESC, z.id)
                           FROM safeguarding_suspension z JOIN app_user u ON u.id = z.person_id JOIN app_user b ON b.id = z.set_by LEFT JOIN app_user l ON l.id = z.lifted_by
                          WHERE z.school_id = c.school_id AND z.held_at = c.tenant_id AND z.person_id <> v_me
                            AND (z.concern_id = c.id OR (z.lifted_at IS NULL AND z.person_id = c.subject_person_id))), '[]'));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Everybody stopped now whom the caller may lift: on her own page, whether or not the concern is still open. */
CREATE OR REPLACE FUNCTION safeguarding_stops_open() RETURNS TABLE (id uuid, person_id uuid, name text, school_id uuid, school_name text, since timestamptz, set_by_name text) AS $$
  SELECT z.id, z.person_id, u.name, z.school_id, s.name, z.set_at, b.name
    FROM safeguarding_suspension z JOIN app_user u ON u.id = z.person_id JOIN app_user b ON b.id = z.set_by JOIN school s ON s.id = z.school_id
   WHERE z.lifted_at IS NULL AND stop_may_lift(z.id)
   ORDER BY z.set_at DESC, z.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Every stop at the schools under the caller, open and lifted, for the province's officer: who, by whom, when, and the lift's note. Never the concern. */
CREATE OR REPLACE FUNCTION safeguarding_stops_under() RETURNS TABLE (id uuid, person_id uuid, name text, school_id uuid, school_name text, since timestamptz, set_by_name text, lifted_at timestamptz, lifted_by_name text, note text) AS $$
  SELECT z.id, z.person_id, u.name, z.school_id, s.name, z.set_at, b.name, z.lifted_at, l.name, z.lift_note
    FROM safeguarding_suspension z JOIN app_user u ON u.id = z.person_id JOIN app_user b ON b.id = z.set_by JOIN school s ON s.id = z.school_id LEFT JOIN app_user l ON l.id = z.lifted_by
   WHERE app_user_id() IS NOT NULL AND z.person_id <> app_user_id() AND safeguarding_upward('safeguarding.suspend', z.school_id)
     AND NOT EXISTS (SELECT 1 FROM safeguarding_concern c WHERE c.id = z.concern_id AND c.subject_person_id = app_user_id())
   ORDER BY z.set_at DESC, z.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 8b. The asking, each thing once ───────────────────────────────
-- Two bodies of db/238 did work that grew with the square of a school. ask_identity() asked whether a boy's own sign-in is
-- open of every account there is, for every boy: 300 boys were 100,000 questions, every hour. asks_told_at() read all that is
-- open again for every notice that stands. Each is found once now, by its index. Who is asked, of what and when is as it was.
-- Its two looks into ask_item are planned at each asking (EXECUTE): a plan kept from when the table was small reads all of it
-- for each person, for as long as the connection lives.
CREATE INDEX IF NOT EXISTS app_user_player ON app_user (player_id) WHERE player_id IS NOT NULL;
DO $once$
DECLARE e record; v_src text; v_acl text; i integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('ask_identity(uuid)',
     ARRAY[$a$  who AS (
    SELECT b.*, g.person_id, 'parent'::text AS why$a$,
           $a$SELECT b.*, u.id, 'self' FROM boy b JOIN app_user u ON u.player_id = b.id AND u.active WHERE pupil_signin_open(u.id)$a$],
     ARRAY[$b$  his AS MATERIALIZED (SELECT b.*, u.id AS account FROM boy b JOIN app_user u ON u.player_id = b.id AND u.active),
  who AS (
    SELECT b.*, g.person_id, 'parent'::text AS why$b$,
           $b$SELECT h.id, h.school_id, h.armed, h.account, 'self' FROM his h WHERE pupil_signin_open(h.account)$b$]),
    ('asks_told_at(timestamptz,boolean)',
     ARRAY[$a$  v_open ask_row[]; r record;$a$,
           $a$  v_open := ARRAY(SELECT o FROM ask_open(p_at, NULL) o);
$a$,
           $a$  FOR r IN
    SELECT o.kind, o.person_id, o.school_id, s.name AS school,$a$,
           $a$FROM unnest(v_open) o JOIN school s ON s.id = o.school_id$a$,
           $a$AND sa_date(p_at) - sa_date(a.at) < ask_gap(o.kind))
       AND ((v_hour >= 6 AND v_hour < 21) OR o.kind = 'lift' OR (o.kind = 'hurt' AND bool_or(sa_date(o.armed) = sa_date(p_at))))
     ORDER BY o.kind, s.name, o.person_id
$a$,
           $a$NOT EXISTS (SELECT 1 FROM ask_item i JOIN unnest(v_open) o ON o.kind = i.kind AND o.item_id = i.item_id AND o.person_id = i.person_id AND o.armed = i.armed WHERE i.ask_id = a.id)$a$],
     ARRAY[$b$  v_open ask_row[]; v_standing uuid[]; r record;$b$,
           $b$  v_open := ARRAY(SELECT o FROM ask_open(p_at, NULL) o);
  -- The askings with something in them still open. OFFSET 0: one look in ask_item_asked for each, however it is counted.
  EXECUTE $q$SELECT ARRAY(SELECT DISTINCT x.ask_id FROM unnest($1) o CROSS JOIN LATERAL (SELECT i.ask_id FROM ask_item i
                       WHERE i.kind = o.kind AND i.item_id = o.item_id AND i.person_id = o.person_id AND i.armed = o.armed OFFSET 0) x)$q$ INTO v_standing USING v_open;
$b$,
           $b$  FOR r IN EXECUTE $q$
    SELECT o.kind, o.person_id, o.school_id, s.name AS school,$b$,
           $b$FROM unnest($1) o JOIN school s ON s.id = o.school_id$b$,
           $b$AND sa_date($2) - sa_date(a.at) < ask_gap(o.kind))
       AND (($3 >= 6 AND $3 < 21) OR o.kind = 'lift' OR (o.kind = 'hurt' AND bool_or(sa_date(o.armed) = sa_date($2))))
     ORDER BY o.kind, s.name, o.person_id
  $q$ USING v_open, p_at, v_hour
$b$,
           $b$NOT EXISTS (SELECT 1 FROM unnest(v_standing) s(ask_id) WHERE s.ask_id = a.id)$b$])) v(fn, a, b) LOOP
    SELECT replace(pg_get_functiondef(p.oid), E'\r', ''), p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN strpos(v_src, e.b[cardinality(e.b)]) > 0;               -- a second paste
    FOR i IN 1 .. cardinality(e.a) LOOP
      IF (length(v_src) - length(replace(v_src, e.a[i], ''))) / length(e.a[i]) <> 1 THEN RAISE EXCEPTION 'db/251: % does not say once: %', e.fn, e.a[i]; END IF;
      v_src := replace(v_src, e.a[i], e.b[i]);
    END LOOP;
    EXECUTE v_src;
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/251: % lost its rights', e.fn; END IF;
  END LOOP;
END $once$;

-- ── 9. Who may call what, and nobody reads the row itself ─────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['i_am_stopped(uuid)', 'i_am_stopped_at(uuid)', 'duty_stands(uuid)', 'stop_told_is_mine(uuid)', 'safeguarding_stops_under()', 'assignment_stopped(uuid)', 'my_work_stops()', 'suspension_status(uuid,uuid)', 'trip_driver_now(uuid)', 'trip_driver_phone(uuid)',
    'stop_notice_is_mine(uuid)', 'stop_shuts_notice(uuid,uuid,text,uuid)', 'safeguarding_suspend(uuid,uuid,uuid)', 'safeguarding_suspension_lift(uuid,text)', 'safeguarding_stop_card(uuid)', 'safeguarding_stops_open()'];
  own constant text[] := ARRAY['safeguarding_stops(uuid,uuid,text)', 'stopped_at_match(uuid,uuid)', 'stop_said(uuid,text)', 'stop_waits(uuid,uuid)', 'trip_driver_number(uuid)', 'stop_officers_above(uuid)', 'stop_owners()', 'stop_lifters(uuid)', 'stop_may_lift(uuid)', 'ask_stop_stands()',
    'stop_tell(uuid,text,text,boolean,uuid[])', 'school_has_keeper(uuid)', 'stop_setter_ended()', 'safeguarding_suspension_kept()', 'safeguarding_stop_refuses()', 'stopped_as(uuid,uuid,text[])', 'safeguarding_gaps_told(uuid,uuid)',
    'safeguarding_not_an_adult(uuid)', 'safeguarding_stop_person(uuid,uuid)'];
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
      RAISE EXCEPTION 'db/251: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['safeguarding_suspension', 'safeguarding_suspension_told'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', f);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON %I FROM %I', f, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_policy x WHERE x.polrelid = f::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = f::regclass AND a.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/251: % is reachable by somebody other than its owner', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
