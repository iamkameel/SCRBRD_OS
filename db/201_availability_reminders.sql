-- ══════════════════════════════════════════════════════════════════
--  201 · A parent who hasn't answered: the availability reminders,
--        and the notice when someone else answers for her child
--        (docs/design/PARENT_UNANSWERED.md, build step 2)
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. PARENT_UNANSWERED.md option (b) with its other half, on
-- Kameel's decisions of 16 Dec 2026 (all as recommended):
--   Q4  reminders 72 and 24 hours before the start, to parents with a live,
--       verified link and agreed terms; never to the boy.
--   Q5  the one-tap answer is in the app; the push stays a pointer (D14).
--   Q6  when the boy or a coach or team manager answers for her child, each
--       guardian gets one medium notice: who answered, what, "Change it".
--   Q7  their answer still clears her to-do (GA-I20 R1: any row clears it;
--       nothing here changes that).
--
-- THE REMINDER. availability_reminders() is asked by the API at boot and
-- every fifteen minutes (services/api/notify/availability-sweep.mjs, the
-- shape of lapse-sweep.mjs and result-ack-sweep.mjs: nothing in the
-- database runs on a clock). Each run, for every fixture that is
-- `scheduled` and starts within 72 hours, and every boy on it with no
-- answer that stands, it writes one notice to each of his guardians whose
-- reminder for that threshold is due and not yet written:
--   * THE FIXTURE   status 'scheduled' (postponed, abandoned, live and
--                   complete send nothing) and starts_at in (now, now + 72h].
--   * THE THRESHOLD 72 while more than 24 hours remain; 24 inside the last
--                   day. A fixture first put in the diary inside 24 hours
--                   sends only the 24-hour one.
--   * THE BOYS      the boys the availability read lists for the fixture
--                   (read-api.mjs `availability`: each side's own boys, the
--                   host's side and the visiting tenant's), and any boy named
--                   on its team sheet (match_squad, not withdrawn) at one of
--                   the fixture's two schools. A departed boy has no side
--                   (db/180) and no sheet row, so he is on neither.
--   * NO ANSWER     no match_availability row, or one about the fixture as it
--                   was before it moved (availability_fixture_moved(), db/65):
--                   an answer about another start is not an answer.
--   * THE GUARDIAN  a live `guardian` assignment and a live, verified link to
--                   this boy (not `self`, not `enquiry`), its terms agreed
--                   (consent_state = 'granted': not waiting, not withdrawn),
--                   an active account, and not a pupil (person_is_pupil(),
--                   db/57) nor the boy's own account. The link's dates and
--                   expiry are asked as at the run's moment (now(), or p_at
--                   for _at()), its dates on Johannesburg's day of it.
--   * ONCE          availability_reminder's unique key (match, boy, guardian,
--                   threshold, the start it was armed against): the row is
--                   written first, ON CONFLICT DO NOTHING, and the notice only
--                   when the row was new. Two API instances sweeping at once
--                   meet on the key; the second waits for the first's commit
--                   and writes nothing.
--   * ONE STANDS    the 24-hour reminder takes back her 72-hour one about the
--                   same boy and fixture (superseded, saying nothing).
--   * RE-ARMED      a moved fixture has a new start, so a new key: both
--                   thresholds are due again against it. Its reminders about
--                   the old start, and any about a fixture postponed or
--                   abandoned since, are taken back (superseded, saying
--                   nothing) at the next run.
-- The notice: kind 'availability', urgency 'medium', required_capability
-- 'availability.read', at the side the boy is on (match_side_school(), db/191),
-- subject the fixture, subject_person_id the boy, recipient_id the guardian:
-- exactly the shape of db/65's "please answer again", so exactly its readers
-- (RLS: the guardian, through her link; the terms gate, db/175, holds it from
-- nobody it reaches here). It lives until the fixture starts (db/89). The push
-- is D14's pointer ("You have a new notice."): no child's name reaches a lock
-- screen. In the app it names him and the fixture and offers the three answers.
--
-- ANY ANSWER TAKES IT BACK. availability_answer_told(), AFTER INSERT OR UPDATE
-- on match_availability, first retracts every reminder still standing for that
-- boy and fixture (superseded, saying nothing), so a reminder written but not
-- yet pushed is dropped by the push worker (D13 step 3) and leaves the list.
-- An answer that commits while a sweep is between reading its roster and
-- writing (so the sweep writes a reminder the trigger never saw) is caught by
-- the next sweep: a reminder whose boy has an answer standing is taken back.
--
-- Q6, THE NOTICE WHEN SOMEONE ELSE ANSWERS. In the same trigger, when the
-- answer is new or changed (status, who gave it, or the fixture it is about):
--   * its earlier "answered for your child" notices about this boy and
--     fixture are taken back (superseded, saying nothing): never stacked;
--   * then, unless the answer came from one of his guardians (a live, verified
--     link of any consent state: no notice when a guardian answers, for
--     herself or for the other parent), and the fixture is scheduled and not
--     started, one notice to each guardian whose link counts (verified, live,
--     consent not waiting: db/175's test), the answerer excepted: who answered
--     and what ("R Pillay said he is available", or "The coach, C Hendricks,
--     said R Pillay is doubtful", by the role he holds at the boy's school, as
--     the sheet says "said by"), the fixture, and "change it here" (the app
--     offers the three answers on it).
--   Same shape as the reminder; recorded in availability_answer_told.
--
-- WHAT MOVES
--   + availability_reminder         the reminders written: one row per
--                                   (match, boy, guardian, threshold, start)
--   + availability_answer_told      the Q6 notices written
--   + availability_guardians(player, at, consent)   who a boy's guardians are
--                                   for this file: 'granted', 'counts' or 'any'
--   + availability_reminders_at(timestamptz)   the sweep as at a moment (the
--                                   owner's: db/99 §180 runs the clock through it)
--   + availability_reminders()      the application's, at now()
--   + availability_answer_told()    the trigger function, and its trigger
--   ~ notification_retract() (db/89)   'superseded' is also for an
--                                   availability notice (PARENT_UNANSWERED (b):
--                                   "Any answer retracts it (D18)"); before,
--                                   only a fixture notice. md5-guarded; every
--                                   other line as db/89 wrote it.
-- No policy, capability, role or column of an existing table changes. Its
-- proof is db/99 §180.
--
-- WHO MAY CALL WHAT: availability_reminders(), scrbrd_app alone. Everything
-- else is the owner's: never PUBLIC, nor a managed host's anon, authenticated
-- or service_role (db/157). The two tables: RLS on, no policy, no privilege
-- for the application (db/182's result_ack_reminder is the shape).
--
-- TO PASTE: after db/200, and after db/191, db/175, db/89 and db/65 (the guard
-- refuses without them), as the schema owner (the file refuses any other
-- role), as one run (the SQL Editor's single run, or psql -1 -v
-- ON_ERROR_STOP=1 -f). It takes match_availability's lock for a moment to
-- add its trigger; a paste that waits longer than ten seconds stops with
-- lock_timeout, changes nothing, and is simply run again. Safe at any time,
-- match day included. Safe to paste twice: notification_retract()'s body is
-- checked by the md5 of its source, whitespace folded, and must be db/89's or
-- this file's own; every table and index IF NOT EXISTS, every function CREATE
-- OR REPLACE, the trigger dropped and made again. SCHEMA FIRST: the API of
-- the same PR calls availability_reminders(); its start-up check on
-- services/api/expected-migrations.json, which lists 201, refuses to run ahead
-- of it.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE
  h text;
  -- notification_retract(): db/89's body, and this file's own, each as written
  -- and as pasted with its comment lines taken out (the live databases hold
  -- db/89's body that way).
  want CONSTANT text[] := ARRAY['f8414fed72b3826efc60485206b81263', '9c3ca4640bb017f1c24074a3e7bd7c41',
                                '3c4adb93de3a998499588029c17b0001', 'f0cad2decbdab71840c928eec726f4cd'];
BEGIN
  IF to_regclass('match_availability') IS NULL OR to_regclass('match_squad') IS NULL OR to_regclass('notification') IS NULL
     OR to_regprocedure('notification_retract(uuid,text,boolean)') IS NULL
     OR to_regprocedure('availability_fixture_moved(match_availability,match)') IS NULL
     OR to_regprocedure('availability_fixture_words(timestamptz,uuid,text,smallint)') IS NULL
     OR to_regprocedure('match_side_school(uuid,uuid)') IS NULL OR to_regprocedure('match_side_team(uuid,uuid)') IS NULL
     OR to_regprocedure('fixture_side_label(uuid,text)') IS NULL OR to_regprocedure('person_is_pupil(uuid)') IS NULL
     OR to_regprocedure('sa_today()') IS NULL OR to_regprocedure('my_terms_due()') IS NULL
     OR to_regprocedure('audit_log_write_once()') IS NULL THEN
    RAISE EXCEPTION 'db/201 needs db/200, db/191 (each side''s availability), db/175 (the terms gate), db/89 (the notice contract), db/65 and db/57: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'match_availability'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/201: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  SELECT md5(regexp_replace(btrim(x.prosrc), '\s+', ' ', 'g')) INTO h
    FROM pg_proc x WHERE x.oid = 'notification_retract(uuid,text,boolean)'::regprocedure;
  IF h IS NULL OR NOT (h = ANY (want)) THEN
    RAISE EXCEPTION 'db/201: notification_retract() is neither db/89''s body nor this file''s own (md5 of its folded source %); read what changed it before pasting', h;
  END IF;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · The two ledgers
-- ══════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS availability_reminder (
  match_id          uuid        NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  player_id         uuid        NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  guardian_id       uuid        NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  threshold_hours   smallint    NOT NULL CHECK (threshold_hours IN (72, 24)),
  -- The start the reminder was armed against: a moved fixture is a new key.
  fixture_starts_at timestamptz NOT NULL,
  -- Written in the same statement as the row; NULL only between the two.
  notice_id         uuid        REFERENCES notification(id) ON DELETE SET NULL,
  written_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT availability_reminder_once UNIQUE (match_id, player_id, guardian_id, threshold_hours, fixture_starts_at)
);
CREATE INDEX IF NOT EXISTS availability_reminder_answer ON availability_reminder (match_id, player_id);
CREATE INDEX IF NOT EXISTS availability_reminder_start ON availability_reminder (fixture_starts_at);
COMMENT ON TABLE availability_reminder IS
  'db/201: the availability reminders written, one per guardian, boy, fixture, threshold (72 or 24 hours) and start; the unique key is what makes each once.';

CREATE TABLE IF NOT EXISTS availability_answer_told (
  notice_id   uuid        PRIMARY KEY REFERENCES notification(id) ON DELETE CASCADE,
  match_id    uuid        NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  player_id   uuid        NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  guardian_id uuid        NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  status      text        NOT NULL CHECK (status IN ('available', 'unavailable', 'doubtful')),
  declared_by uuid        REFERENCES app_user(id) ON DELETE SET NULL,
  written_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS availability_answer_told_answer ON availability_answer_told (match_id, player_id);
COMMENT ON TABLE availability_answer_told IS
  'db/201: the notices telling a guardian that the boy or the staff answered for her child (PARENT_UNANSWERED Q6); a later answer supersedes them.';

-- The owner's: RLS on, no policy, no privilege (db/06's default grant revoked).
ALTER TABLE availability_reminder ENABLE ROW LEVEL SECURITY;
ALTER TABLE availability_answer_told ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON availability_reminder, availability_answer_told FROM PUBLIC;
REVOKE ALL ON availability_reminder, availability_answer_told FROM scrbrd_app;


-- ══════════════════════════════════════════════════════════════════
--  2 · A boy's guardians, for this file
-- ══════════════════════════════════════════════════════════════════
-- The people with a live guardian assignment and a live, verified link to
-- the boy at p_at (its dates on Johannesburg's day of p_at, its expiry at p_at
-- itself, so a sweep run as at a moment asks the links as they stood then),
-- an active account, who are neither a pupil nor the boy's own account.
-- p_consent narrows the link:
--   'granted'  her terms agreed (the reminder: Q4's "agreed terms")
--   'counts'   not waiting for her agreement (db/175's test: who reads him)
--   'any'      any consent state (is the answerer one of his guardians?)
CREATE OR REPLACE FUNCTION availability_guardians(p_player uuid, p_at timestamptz, p_consent text)
RETURNS SETOF uuid AS $$
  SELECT DISTINCT ra.person_id
    FROM (SELECT (p_at AT TIME ZONE 'Africa/Johannesburg')::date AS p_day) d
   CROSS JOIN role_assignment ra
    JOIN assignment_subject s ON s.assignment_id = ra.id
    JOIN app_user u ON u.id = ra.person_id
   WHERE ra.role = 'guardian' AND ra.active
     AND (ra.valid_from  IS NULL OR ra.valid_from  <= p_day)
     AND (ra.valid_until IS NULL OR ra.valid_until >  p_day)
     AND (ra.expires_at  IS NULL OR ra.expires_at  >  p_at)
     AND s.player_id = p_player AND s.verification_state = 'verified'
     AND s.relationship NOT IN ('self', 'enquiry')
     AND s.valid_from <= p_day
     AND (s.valid_until IS NULL OR s.valid_until > p_day)
     AND CASE p_consent WHEN 'granted' THEN s.consent_state = 'granted'
                        WHEN 'counts'  THEN s.consent_state <> 'pending'
                        WHEN 'any'     THEN true
                        ELSE false END
     AND u.active
     AND u.player_id IS DISTINCT FROM p_player
     AND NOT person_is_pupil(ra.person_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  3 · The reminders, on the sweep's clock
-- ══════════════════════════════════════════════════════════════════
-- The sweep as at p_at. Returns the notices written. See the header for the
-- rule; the words are the in-app notice's (the push is D14's pointer).
CREATE OR REPLACE FUNCTION availability_reminders_at(p_at timestamptz) RETURNS integer AS $$
DECLARE
  n        integer := 0;
  r        record;
  rx       record;
  g        uuid;
  v_new    boolean;
  v_id     uuid;
  v_school uuid;
  v_team   text;
  v_versus text;
BEGIN
  -- Reminders that no longer stand as armed: the fixture postponed or
  -- abandoned, or moved to another start, or the boy answered for since. Taken
  -- back, saying nothing (the fixture's own notices say what happened; a moved
  -- one re-arms below). The answer arm closes a race: an answer committed
  -- after a sweep read its roster and before it wrote the reminder finds
  -- nothing for its trigger to take back, so the next sweep does (an answer
  -- takes reminders back, PARENT_UNANSWERED (b)).
  FOR r IN
    SELECT ar.notice_id
      FROM availability_reminder ar
      JOIN match m ON m.id = ar.match_id
      JOIN notification t ON t.id = ar.notice_id
     WHERE ar.fixture_starts_at > p_at - interval '1 day'
       AND t.retracted_at IS NULL
       AND (m.status <> 'scheduled' OR m.starts_at IS DISTINCT FROM ar.fixture_starts_at
            OR EXISTS (SELECT 1 FROM match_availability a
                        WHERE a.match_id = ar.match_id AND a.player_id = ar.player_id
                          AND NOT availability_fixture_moved(a, m)))
  LOOP
    PERFORM notification_retract(r.notice_id, 'superseded', false);
  END LOOP;

  FOR r IN
    WITH fx AS (
      SELECT m.id, m.school_id, m.team_code, m.away_school_id, m.away_team_code, m.opponent,
             m.starts_at, m.ground_id, m.format, m.overs
        FROM match m
       WHERE m.status = 'scheduled' AND m.starts_at > p_at AND m.starts_at <= p_at + interval '72 hours'),
    boys AS (
      -- The availability read's roster: each side's own boys.
      SELECT fx.id AS match_id, p.id AS player_id, p.school_id AS player_school
        FROM fx JOIN player p
          ON (p.school_id = fx.school_id AND p.team_code = fx.team_code)
          OR (fx.away_school_id IS NOT NULL AND fx.away_school_id <> fx.school_id
              AND p.school_id = fx.away_school_id AND p.team_code = fx.away_team_code)
      UNION
      -- And the team sheet: a boy named from another side of his school.
      SELECT fx.id, p.id, p.school_id
        FROM fx JOIN match_squad q ON q.match_id = fx.id AND NOT q.withdrawn
        JOIN player p ON p.id = q.player_id
       WHERE p.school_id = fx.school_id OR p.school_id = fx.away_school_id)
    SELECT fx.*, b.player_id, b.player_school, pl.full_name,
           CASE WHEN fx.starts_at - p_at <= interval '24 hours' THEN 24 ELSE 72 END::smallint AS hrs
      FROM boys b
      JOIN fx ON fx.id = b.match_id
      JOIN player pl ON pl.id = b.player_id
      JOIN match mm ON mm.id = b.match_id
     WHERE NOT EXISTS (SELECT 1 FROM match_availability a
                        WHERE a.match_id = b.match_id AND a.player_id = b.player_id
                          AND NOT availability_fixture_moved(a, mm))
     ORDER BY fx.starts_at, fx.id, pl.full_name, b.player_id
  LOOP
    v_school := match_side_school(r.id, r.player_school);
    v_team   := match_side_team(r.id, r.player_school);
    CONTINUE WHEN v_school IS NULL;
    v_versus := CASE WHEN v_school = r.school_id THEN r.opponent
                     ELSE coalesce(fixture_side_label(r.school_id, r.team_code), r.opponent) END;
    FOR g IN SELECT x FROM availability_guardians(r.player_id, p_at, 'granted') x ORDER BY x LOOP
      v_new := false;
      INSERT INTO availability_reminder (match_id, player_id, guardian_id, threshold_hours, fixture_starts_at, written_at)
      VALUES (r.id, r.player_id, g, r.hrs, r.starts_at, p_at)
      ON CONFLICT ON CONSTRAINT availability_reminder_once DO NOTHING
      RETURNING true INTO v_new;
      CONTINUE WHEN v_new IS NOT TRUE;
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id,
                                subject_person_id, recipient_id)
      VALUES (v_school, v_team, CASE WHEN v_team IS NULL THEN 'school' ELSE 'team' END,
              'availability', 'medium',
              'Availability: please answer',
              'Can ' || r.full_name || ' play v ' || coalesce(v_versus, 'the opposition') || ', '
                || availability_fixture_words(r.starts_at, r.ground_id, r.format, r.overs) || '? '
                || CASE WHEN r.hrs = 24 THEN 'It starts within a day and nobody has answered yet. '
                        ELSE 'Nobody has answered yet. ' END
                || 'Answer here: available, doubtful or not available.',
              'availability.read', false, 'match', r.id, r.player_id, g)
      RETURNING id INTO v_id;
      UPDATE availability_reminder SET notice_id = v_id
       WHERE match_id = r.id AND player_id = r.player_id AND guardian_id = g
         AND threshold_hours = r.hrs AND fixture_starts_at = r.starts_at;
      -- One reminder stands at a time: the 24-hour one replaces the 72-hour one.
      FOR rx IN SELECT ar.notice_id FROM availability_reminder ar JOIN notification t ON t.id = ar.notice_id
                 WHERE ar.match_id = r.id AND ar.player_id = r.player_id AND ar.guardian_id = g
                   AND ar.notice_id <> v_id AND t.retracted_at IS NULL LOOP
        PERFORM notification_retract(rx.notice_id, 'superseded', false);
      END LOOP;
      n := n + 1;
    END LOOP;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION availability_reminders() RETURNS integer AS $$
  SELECT availability_reminders_at(now())
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  4 · An answer: the reminders go, and Q6's notice
-- ══════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION availability_answer_told() RETURNS trigger AS $$
DECLARE
  m        match%ROWTYPE;
  r        record;
  g        uuid;
  v_by     uuid := NEW.declared_by;
  v_name   text;
  v_who    text;
  v_role   text;
  v_said   text;
  v_school uuid;
  v_team   text;
  v_versus text;
  v_id     uuid;
BEGIN
  -- Any answer: every reminder still standing for this boy and fixture goes.
  FOR r IN SELECT ar.notice_id FROM availability_reminder ar JOIN notification t ON t.id = ar.notice_id
            WHERE ar.match_id = NEW.match_id AND ar.player_id = NEW.player_id AND t.retracted_at IS NULL LOOP
    PERFORM notification_retract(r.notice_id, 'superseded', false);
  END LOOP;

  -- The same answer given again tells nobody anything new.
  IF TG_OP = 'UPDATE'
     AND (OLD.status, OLD.declared_by, OLD.fixture_starts_at, OLD.fixture_ground_id, OLD.fixture_format, OLD.fixture_overs)
         IS NOT DISTINCT FROM (NEW.status, NEW.declared_by, NEW.fixture_starts_at, NEW.fixture_ground_id, NEW.fixture_format, NEW.fixture_overs) THEN
    RETURN NULL;
  END IF;

  -- A new answer: the earlier "answered for your child" notices give way. Never stacked.
  FOR r IN SELECT x.notice_id FROM availability_answer_told x JOIN notification t ON t.id = x.notice_id
            WHERE x.match_id = NEW.match_id AND x.player_id = NEW.player_id AND t.retracted_at IS NULL LOOP
    PERFORM notification_retract(r.notice_id, 'superseded', false);
  END LOOP;

  SELECT * INTO m FROM match WHERE id = NEW.match_id;
  IF NOT FOUND OR m.status <> 'scheduled' OR m.starts_at <= now() OR v_by IS NULL THEN RETURN NULL; END IF;
  -- One of his guardians answered (for herself, or for the other parent): no notice.
  IF EXISTS (SELECT 1 FROM availability_guardians(NEW.player_id, now(), 'any') x WHERE x = v_by) THEN RETURN NULL; END IF;

  v_school := match_side_school(m.id, NEW.school_id);
  v_team   := match_side_team(m.id, NEW.school_id);
  IF v_school IS NULL THEN RETURN NULL; END IF;
  v_versus := CASE WHEN v_school = m.school_id THEN m.opponent
                   ELSE coalesce(fixture_side_label(m.school_id, m.team_code), m.opponent) END;
  SELECT full_name INTO v_name FROM player WHERE id = NEW.player_id;
  v_said := CASE NEW.status WHEN 'available' THEN 'available' WHEN 'unavailable' THEN 'not available' ELSE 'doubtful' END;

  IF EXISTS (SELECT 1 FROM app_user u WHERE u.id = v_by AND u.player_id = NEW.player_id) THEN
    v_who := v_name || ' said he is ' || v_said;
  ELSE
    -- By the role he holds at the boy's school, as the sheet says "said by".
    SELECT ra.role INTO v_role
      FROM role_assignment ra
     WHERE ra.person_id = v_by AND ra.active AND ra.school_id = NEW.school_id
       AND (ra.valid_until IS NULL OR ra.valid_until > sa_today())
       AND ra.role IN ('coach', 'teammanager', 'assistantcoach', 'directorofsport', 'sportsadmin', 'schooladmin', 'principal')
     ORDER BY array_position(ARRAY['coach', 'teammanager', 'assistantcoach', 'directorofsport', 'sportsadmin', 'schooladmin', 'principal'], ra.role)
     LIMIT 1;
    v_who := CASE v_role WHEN 'coach' THEN 'The coach' WHEN 'teammanager' THEN 'The team manager'
                         WHEN 'assistantcoach' THEN 'The assistant coach' WHEN 'directorofsport' THEN 'The director of sport'
                         WHEN 'sportsadmin' THEN 'The sports office' WHEN 'schooladmin' THEN 'The school office'
                         WHEN 'principal' THEN 'The head' ELSE 'The school' END
             || coalesce(', ' || (SELECT u.name FROM app_user u WHERE u.id = v_by), '')
             || ', said ' || v_name || ' is ' || v_said;
  END IF;

  FOR g IN SELECT x FROM availability_guardians(NEW.player_id, now(), 'counts') x WHERE x <> v_by ORDER BY x LOOP
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id,
                              subject_person_id, recipient_id)
    VALUES (v_school, v_team, CASE WHEN v_team IS NULL THEN 'school' ELSE 'team' END,
            'availability', 'medium',
            'Availability: answered for your child',
            v_who || ' for the fixture v ' || coalesce(v_versus, 'the opposition') || ', '
              || availability_fixture_words(m.starts_at, m.ground_id, m.format, m.overs) || '. '
              || 'If that is not right, change it here.',
            'availability.read', false, 'match', m.id, NEW.player_id, g)
    RETURNING id INTO v_id;
    INSERT INTO availability_answer_told (notice_id, match_id, player_id, guardian_id, status, declared_by)
    VALUES (v_id, NEW.match_id, NEW.player_id, g, NEW.status, v_by);
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER IF EXISTS availability_answer_told ON match_availability;
CREATE TRIGGER availability_answer_told AFTER INSERT OR UPDATE ON match_availability
  FOR EACH ROW EXECUTE FUNCTION availability_answer_told();


-- ══════════════════════════════════════════════════════════════════
--  5 · notification_retract(): 'superseded' for an availability notice
-- ══════════════════════════════════════════════════════════════════
-- db/89's, word for word but for the one line marked db/201: a later answer,
-- or a moved or called-off fixture, supersedes an availability notice.
CREATE OR REPLACE FUNCTION notification_retract(p_id uuid, p_kind text, p_say boolean) RETURNS uuid AS $$
DECLARE
  n       notification%ROWTYPE;
  v_by    uuid;
  v_said  uuid;
  v_words text;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('correction', 'withdrawn', 'superseded') THEN
    RAISE EXCEPTION 'a notice is retracted as a correction, superseded or withdrawn, not %', coalesce(p_kind, 'nothing')
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT * INTO n FROM notification WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such notice' USING ERRCODE = 'no_data_found';
  END IF;
  IF n.kind = 'safeguarding' THEN
    RAISE EXCEPTION 'a safeguarding notice is never retracted (NOTIFICATIONS.md D2)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'notification_retract_kind';
  END IF;

  IF p_kind = 'withdrawn' THEN
    v_by := app_user_id();
    IF v_by IS NULL THEN
      RAISE EXCEPTION 'a withdrawal is a person''s, and nobody is signed in' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF n.kind <> 'notice' THEN
      RAISE EXCEPTION 'only a notice a person wrote is withdrawn; a % notice is taken back by the record it came from', n.kind
        USING ERRCODE = 'check_violation', CONSTRAINT = 'notification_retract_kind';
    END IF;
    IF NOT (n.published_by IS NOT DISTINCT FROM v_by
            OR app_can('news.publish.school', n.school_id, coalesce(n.team_code, '*'),
                       '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)) THEN
      RAISE EXCEPTION 'a notice is withdrawn by its author or by news.publish.school at its school' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSE
    -- The system's words: nobody's name goes on them.
    v_by := NULL;
    IF p_kind = 'correction' AND n.kind NOT IN ('recognition', 'welfare') THEN
      RAISE EXCEPTION 'a % notice is not taken back as a correction (NOTIFICATIONS.md D2)', n.kind
        USING ERRCODE = 'check_violation', CONSTRAINT = 'notification_retract_kind';
    END IF;
    IF p_kind = 'superseded' AND n.kind NOT IN ('fixture', 'availability') AND n.retracts_id IS NULL THEN  -- db/201
      RAISE EXCEPTION 'a % notice is not superseded (NOTIFICATIONS.md D2)', n.kind
        USING ERRCODE = 'check_violation', CONSTRAINT = 'notification_retract_kind';
    END IF;
  END IF;

  IF n.retracted_at IS NOT NULL THEN
    RETURN (SELECT w.id FROM notification w WHERE w.retracts_id = n.id ORDER BY w.published_at, w.id LIMIT 1);
  END IF;

  PERFORM set_config('scrbrd.notification_retract', n.id::text, true);
  UPDATE notification SET retracted_at = now(), retracted_by = v_by, retraction_kind = p_kind WHERE id = n.id;

  IF p_say THEN
    v_words := format('''%s'' %s', left(n.title, 200), CASE p_kind
      WHEN 'correction' THEN 'was withdrawn after the scorecard was corrected.'
      WHEN 'superseded' THEN 'was replaced by a later notice.'
      ELSE CASE WHEN n.published_by IS NOT DISTINCT FROM v_by THEN 'was withdrawn by the person who wrote it.'
                ELSE 'was withdrawn by the school.' END END);
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability,
                              subject_kind, subject_id, subject_person_id, recipient_id, published_by, retracts_id)
    VALUES (n.school_id, n.team_code, n.scope_level, n.kind,
            CASE WHEN n.urgency = 'high' THEN 'medium' ELSE n.urgency END,
            'A notice was withdrawn', v_words, n.required_capability,
            n.subject_kind, n.subject_id, n.subject_person_id, n.recipient_id, v_by, n.id)
    RETURNING id INTO v_said;
  END IF;
  PERFORM set_config('scrbrd.notification_retract', '', true);

  IF v_by IS NOT NULL THEN
    PERFORM log_restricted_read('notification.retract', ARRAY[n.id], ARRAY['retracted'], n.school_id);
  END IF;
  RETURN v_said;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION notification_retract(uuid, text, boolean) FROM PUBLIC;


-- ══════════════════════════════════════════════════════════════════
--  6 · Grants
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE f text; r text;
  app text[] := ARRAY['availability_reminders()'];
  internal text[] := ARRAY['availability_guardians(uuid,timestamptz,text)', 'availability_reminders_at(timestamptz)',
                           'availability_answer_told()', 'notification_retract(uuid,text,boolean)'];
BEGIN
  FOREACH f IN ARRAY app || internal LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM scrbrd_app', f);
  END LOOP;
  FOREACH f IN ARRAY app LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
  END LOOP;
  -- A managed host's API roles (Supabase grants new functions and tables to them; db/157).
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      FOREACH f IN ARRAY app || internal LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END LOOP;
      EXECUTE format('REVOKE ALL ON availability_reminder, availability_answer_told FROM %I', r);
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  7 · The check: what must hold the moment this file has run
-- ══════════════════════════════════════════════════════════════════
-- db/99 §180 is the proof, with principals, on every verify paste.
DO $check$
DECLARE f text; v text;
BEGIN
  FOREACH f IN ARRAY ARRAY['availability_guardians(uuid,timestamptz,text)', 'availability_reminders_at(timestamptz)',
                           'availability_reminders()', 'availability_answer_told()', 'notification_retract(uuid,text,boolean)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = f::regprocedure AND prosecdef
                      AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/201: % is not SECURITY DEFINER with a pinned search_path', f;
    END IF;
    SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner
       AND NOT (f = 'availability_reminders()' AND a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'EXECUTE');
    IF v IS NOT NULL THEN RAISE EXCEPTION 'db/201: % grants %', f, v; END IF;
  END LOOP;
  IF NOT has_function_privilege('scrbrd_app', 'availability_reminders()', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/201: the application cannot ask for the reminders';
  END IF;
  IF has_table_privilege('scrbrd_app', 'availability_reminder', 'SELECT') OR has_table_privilege('scrbrd_app', 'availability_reminder', 'INSERT')
     OR has_table_privilege('scrbrd_app', 'availability_answer_told', 'SELECT') OR has_table_privilege('scrbrd_app', 'availability_answer_told', 'INSERT') THEN
    RAISE EXCEPTION 'db/201: the application reaches a ledger';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'availability_reminder_once' AND contype = 'u'
                    AND conrelid = 'availability_reminder'::regclass) THEN
    RAISE EXCEPTION 'db/201: a reminder is not once by its key';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'availability_answer_told'
                    AND tgrelid = 'match_availability'::regclass) THEN
    RAISE EXCEPTION 'db/201: an answer does not take the reminders back';
  END IF;
  IF position('n.kind NOT IN (''fixture'', ''availability'')' IN
              (SELECT prosrc FROM pg_proc WHERE oid = 'notification_retract(uuid,text,boolean)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/201: notification_retract() does not supersede an availability notice';
  END IF;
END $check$;

RESET lock_timeout;
