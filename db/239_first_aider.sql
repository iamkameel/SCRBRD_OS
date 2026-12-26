-- ══════════════════════════════════════════════════════════════════
--  239 · A first-aider, for one match
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/FIRST_AIDER.md, slice 1 (Kameel, 26 Dec 2026).
--
-- OFF UNTIL THE DSO SAYS SO. Nothing here can be used at a school until its own
-- safeguarding officer has agreed to the page, with the school's own sentence on
-- a knock to the head in it. Pasting this file changes no screen and lets nobody in.
--
-- WHAT IT IS. A school puts an adult, or two, down as first-aider for one match. From two
-- hours before play to two hours after, each day, he reads the names on both
-- sheets, says that a boy of that school is hurt (the SAME record the coach's word
-- writes, db/226) and taps what happened: a step, with its time and who tapped it.
-- No words, no diagnosis, no phone number: there is no column for any.
-- NOT A ROLE. No capability and no row of the permission table: a line on the
-- match, asked by first_aider_at() each time. Outside his hours, taken off, or with
-- the page withdrawn, he reads nothing.
-- A CERTIFICATE IS REQUIRED: the school's own record (adult_clearance, kind
-- first_aid) seen by somebody else, covering every day of the match, looked at
-- again each time. For a volunteer with no account it is held on his line, and
-- joins his record at his first sign-in.
-- WHO MAY. Put on: the keeper of db/222 at his school (or its principal, where it
-- has one keeper or none). Take off: whoever may put on, the DSO, or himself.
-- Taken off by the DSO he is off every match of that school's, for the season, until
-- she puts it right.
-- WHOM IT TELLS. first_aid_tell(). The DSO's notices name nobody.
--
-- NEW TABLES, each closed (row security, no policy, no privilege):
--   safeguarding_register   what the DSO signed (SAFEGUARDING_DSO.md §2.6), its first kind
--   match_first_aider       the line
--   hurt_off_step           each going off, each return, and each tap between
-- FOUR EXISTING BODIES CHANGE, each only where it is the body this file knows:
--   adult_clearance_stamp() keeps who saw a certificate when the schema owner's own
--     function files it with nobody signed in;
--   hurt_off_say(): "a mistake" answers `not_yours` while hurt_off_held() says so.
--   injury_writer_is_family() and hurt_off_carers(): family is asked of every record that
--     is one boy (db/236), so whoever is barred as family on one is barred on both.
-- No other body of db/226 or db/235 changes: a trigger on hurt_off keeps the steps
--   of whoever records there. db/235 pasted again after this file stops, and changes
--   nothing: it does not know hurt_off_say() any more.
-- ROWS WRITTEN: one step for each going off and return already on record.
--
-- TO PASTE: after db/236, as the schema owner, as ONE TRANSACTION, all of it or none:
-- psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor with the whole file in one run. Never
-- a statement at a time: what may be called, and by whom, is settled at the end of it.
-- Safe to paste twice.
-- Its proof is db/99 §219.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('hurt_off_says(uuid,text,uuid)') IS NULL OR to_regprocedure('match_officials_keeper(uuid)') IS NULL
     OR to_regprocedure('dso_people_at(uuid)') IS NULL OR to_regprocedure('guardian_link_marked(uuid)') IS NULL
     OR to_regprocedure('adult_clearance_not_own()') IS NULL OR to_regprocedure('player_kept(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/239 needs the files up to db/236: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'hurt_off'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/239: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · The three tables, each closed as soon as it is made ────────
CREATE TABLE IF NOT EXISTS safeguarding_register (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id    uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  kind         text NOT NULL CONSTRAINT safeguarding_register_kind CHECK (kind IN ('first_aider_page')),
  season       text NOT NULL,
  version      integer NOT NULL,
  agreed       boolean NOT NULL,
  body         text,                                        -- first_aider_page: the school's own sentence
  signed_by    uuid NOT NULL REFERENCES app_user(id),
  signed_at    timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid REFERENCES app_user(id),
  CONSTRAINT safeguarding_register_sentence  CHECK (agreed = (body IS NOT NULL) AND (body IS NULL OR length(btrim(body)) BETWEEN 10 AND 300)),
  CONSTRAINT safeguarding_register_withdrawn CHECK ((withdrawn_at IS NULL) = (withdrawn_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS safeguarding_register_one ON safeguarding_register (school_id, kind, season) WHERE withdrawn_at IS NULL;
ALTER TABLE safeguarding_register ENABLE ROW LEVEL SECURITY; REVOKE ALL ON safeguarding_register FROM PUBLIC, scrbrd_app;
COMMENT ON TABLE safeguarding_register IS 'db/239: what a school''s safeguarding officer signed, or said no to. Written by first_aid_page_answer() alone.';

CREATE TABLE IF NOT EXISTS match_first_aider (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id       uuid NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  school_id      uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,   -- who put him on, and whose boys he records
  full_name      text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 80),
  email          text NOT NULL CHECK (email = lower(btrim(email)) AND length(email) <= 200),
  person_id      uuid REFERENCES app_user(id) ON DELETE SET NULL,
  for_day        date NOT NULL,                                          -- the day he was asked for: a match moved to another day asks again
  put_on_by      uuid NOT NULL REFERENCES app_user(id),                  -- who said he is an adult, too
  put_on_at      timestamptz NOT NULL DEFAULT now(),
  -- His certificate, while he has no account to hold it.
  cert_reference text CHECK (length(cert_reference) BETWEEN 3 AND 60),
  cert_issued    date,
  cert_expires   date,
  understood_at  timestamptz,
  gone_told_at   timestamptz,                                            -- that he can't be one now has been said, whatever the reason
  taken_off_at   timestamptz,
  taken_off_by   uuid REFERENCES app_user(id),
  taken_off_how  text CHECK (taken_off_how IN ('school', 'safeguarding', 'left', 'moved')),
  put_right_at   timestamptz,                                            -- safeguarding: she says he may be put on again
  put_right_by   uuid REFERENCES app_user(id),
  CONSTRAINT match_first_aider_cert CHECK (cert_expires > cert_issued AND cert_expires <= cert_issued + 1827 AND (cert_reference IS NULL) = (cert_issued IS NULL) AND (cert_issued IS NULL) = (cert_expires IS NULL)),
  CONSTRAINT match_first_aider_off  CHECK ((taken_off_at IS NULL) = (taken_off_how IS NULL) AND (taken_off_at IS NULL) = (taken_off_by IS NULL)),
  CONSTRAINT match_first_aider_right CHECK ((put_right_at IS NULL) = (put_right_by IS NULL) AND (put_right_at IS NULL OR taken_off_how = 'safeguarding'))
);
ALTER TABLE match_first_aider ENABLE ROW LEVEL SECURITY; REVOKE ALL ON match_first_aider FROM PUBLIC, scrbrd_app;
-- Two for each school in the match at the most, which first_aider_put_on() counts under its lock; and nobody twice.
CREATE UNIQUE INDEX IF NOT EXISTS match_first_aider_one ON match_first_aider (match_id, school_id, email) WHERE taken_off_at IS NULL;
CREATE INDEX IF NOT EXISTS match_first_aider_person ON match_first_aider (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS match_first_aider_email ON match_first_aider (email) WHERE person_id IS NULL AND taken_off_at IS NULL;
CREATE INDEX IF NOT EXISTS match_first_aider_out ON match_first_aider (school_id) WHERE taken_off_how = 'safeguarding' AND put_right_at IS NULL;
COMMENT ON TABLE match_first_aider IS 'db/239: one adult, first-aider for one match. Not a role: read by the functions of db/239 alone.';

CREATE TABLE IF NOT EXISTS hurt_off_step (
  id          uuid PRIMARY KEY,                             -- made on the phone: a resend is one row
  hurt_id     uuid NOT NULL REFERENCES hurt_off(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('off', 'head', 'aid_given', 'parent_rung', 'ambulance', 'hospital', 'with_parent', 'back_on')),
  at          timestamptz NOT NULL,
  said_by     uuid NOT NULL REFERENCES app_user(id),
  line_id     uuid REFERENCES match_first_aider(id) ON DELETE SET NULL,   -- he said it as first-aider
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  told_at     timestamptz,                                  -- back_on: that it followed a knock to the head has been said
  undone_at   timestamptz,
  undone_by   uuid REFERENCES app_user(id),
  CONSTRAINT hurt_off_step_undone CHECK ((undone_at IS NULL) = (undone_by IS NULL))
);
ALTER TABLE hurt_off_step ENABLE ROW LEVEL SECURITY; REVOKE ALL ON hurt_off_step FROM PUBLIC, scrbrd_app;
CREATE INDEX IF NOT EXISTS hurt_off_step_hurt ON hurt_off_step (hurt_id, at);
COMMENT ON TABLE hurt_off_step IS 'db/239: what was tapped about a boy who came off hurt, when and by whom. No words. A step taken back stays, marked. Kept as long as its hurt_off row.';

-- ── 2 · The page, and what it stands on ────────────────────────────

/** The version of the page on the screen now (design §10). A new page is a new number, and a new yes. */
CREATE OR REPLACE FUNCTION first_aid_page_version() RETURNS integer AS $$ SELECT 1 $$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/** The school's own sentence on a knock to the head, where its page for the season of `p_day` stood at that moment: NULL is "not agreed". Only while the school has a safeguarding officer and Injuries is on. */
CREATE OR REPLACE FUNCTION first_aid_sentence(p_school uuid, p_day timestamptz, p_at timestamptz) RETURNS text AS $$
  SELECT r.body FROM safeguarding_register r
   WHERE r.school_id = p_school AND r.kind = 'first_aider_page' AND r.season = school_season_of(p_day) AND r.version = first_aid_page_version() AND r.agreed
     AND r.signed_at <= p_at AND (r.withdrawn_at IS NULL OR r.withdrawn_at > p_at)
     AND EXISTS (SELECT 1 FROM dso_people_at(p_school)) AND coalesce(feature_enabled('injuries', p_school, NULL::uuid), false)
   ORDER BY r.signed_at DESC LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is the reader this school's own safeguarding officer, signing as herself? */
CREATE OR REPLACE FUNCTION first_aid_dso(p_school uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL
     AND EXISTS (SELECT 1 FROM dso_people_at(p_school) d WHERE d.person_id = app_user_id())
     AND coalesce(safeguarding_authority('safeguarding.authorise', p_school), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Live holders of one of these roles for a side in this match; a NULL team is the whole school's own alone. */
CREATE OR REPLACE FUNCTION first_aid_staff(p_school uuid, p_team text, p_match uuid, p_roles text[]) RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT a.person_id), '{}') FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
   WHERE a.school_id = p_school AND a.role = ANY (p_roles) AND a.active
     AND (a.team_code   IS NULL OR a.team_code = p_team) AND (a.fixture_id IS NULL OR a.fixture_id = p_match)
     AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())
     AND (a.expires_at  IS NULL OR a.expires_at  >  now())
     AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
     AND NOT person_is_pupil(a.person_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who may put one on at this school: db/222's keeper, or the principal of a school with fewer than two of them. */
CREATE OR REPLACE FUNCTION first_aider_keeper(p_school uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND NOT app_is_platform_wide()
     AND (match_officials_keeper(p_school)
          OR (person_live_at(app_user_id(), p_school, ARRAY['principal'])
              AND cardinality(first_aid_staff(p_school, NULL, NULL, ARRAY['directorofsport', 'sportsadmin'])) < 2))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A coach's name for "his coach": the side's coaches, or its team managers, or nobody. */
CREATE OR REPLACE FUNCTION first_aid_coach(p_school uuid, p_team text, p_match uuid) RETURNS text AS $$
  SELECT string_agg(u.name, ' or ' ORDER BY u.name) FROM app_user u
   WHERE u.id = ANY (coalesce(nullif(first_aid_staff(p_school, p_team, p_match, ARRAY['coach']), '{}'), first_aid_staff(p_school, p_team, p_match, ARRAY['teammanager'])))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · Is he one, at this moment ──────────────────────────────────

/**
 * The hours of one match for the day `p_at` falls in, or the next one still to come, or the last: from two hours before
 * that day's start to two hours after its end. A day of declaration cricket ends at midnight and not after it, so
 * nothing is open overnight. While the match is being scored a day's hours do not end: they are open for two hours from
 * now, to that day's midnight, because a match that begins late is played past the end it was planned for.
 */
CREATE OR REPLACE FUNCTION first_aid_hours(p_match uuid, p_at timestamptz) RETURNS TABLE (opens timestamptz, closes timestamptz, first_day date, last_day date) AS $$
  WITH m AS (SELECT x.starts_at, x.status, fixture_ends_at(x.starts_at, x.sport, x.format, x.overs) AS ends FROM match x WHERE x.id = p_match),
       r AS (SELECT m.*, sa_date(m.starts_at) AS d1, greatest(sa_date(m.starts_at), sa_date(m.ends - interval '1 second')) AS d2 FROM m),
       d AS (SELECT r.d1, r.d2, r.starts_at + (n || ' days')::interval AS starts,
                    least(r.ends, CASE WHEN r.d1 + n < r.d2 THEN ((r.d1 + n + 1)::timestamp AT TIME ZONE 'Africa/Johannesburg') ELSE r.ends END) AS ends
               FROM r, generate_series(0, CASE WHEN r.ends = (sa_date(r.ends)::timestamp AT TIME ZONE 'Africa/Johannesburg') THEN r.d2 - r.d1 ELSE 0 END) n),
       h AS (SELECT d.starts - interval '2 hours' AS opens,
                    CASE WHEN d.ends = (sa_date(d.ends)::timestamp AT TIME ZONE 'Africa/Johannesburg') THEN d.ends ELSE d.ends + interval '2 hours' END AS shuts, sa_date(d.ends - interval '1 second') AS day, d.d1, d.d2 FROM d),
       w AS (SELECT h.opens, CASE WHEN m.status = 'live' THEN greatest(h.shuts, least(now() + interval '2 hours', ((h.day + 1)::timestamp AT TIME ZONE 'Africa/Johannesburg'))) ELSE h.shuts END AS closes, h.d1, h.d2 FROM h, m)
  SELECT w.opens, w.closes, w.d1, w.d2 FROM w
   ORDER BY w.closes <= p_at, CASE WHEN w.closes > p_at THEN w.opens END, w.opens DESC LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Must this person not be one at this match? A pupil's account, a disabled or a suspended one, anybody playing in,
 * scoring or umpiring it, and anybody who has or had a link to a boy on either sheet that does not stand today, or
 * whose boy is marked. A boy entered twice is one boy (player_ids(), db/236). Never told which.
 */
CREATE OR REPLACE FUNCTION first_aider_barred(p_match uuid, p_person uuid) RETURNS boolean AS $$
  SELECT person_is_pupil(p_person)
      OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_person AND u.active)
      OR EXISTS (SELECT 1 FROM role_assignment a JOIN duty_suspension s ON s.assignment_id = a.id AND s.lifted_at IS NULL WHERE a.person_id = p_person)
      OR EXISTS (SELECT 1 FROM match_official o LEFT JOIN school_official k ON k.id = o.school_official_id
                  WHERE o.match_id = p_match AND NOT o.withdrawn AND p_person IN (o.person_id, k.person_id))
      OR EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_person AND a.fixture_id = p_match AND a.role IN ('scorer', 'official') AND a.active)
      OR EXISTS (
        SELECT 1 FROM match_squad q CROSS JOIN LATERAL player_ids(q.player_id) i(id) JOIN assignment_subject g ON g.player_id = i.id
          JOIN role_assignment a ON a.id = g.assignment_id AND a.person_id = p_person
         WHERE q.match_id = p_match AND (guardian_link_marked(i.id) OR NOT EXISTS (
           SELECT 1 FROM assignment_subject l JOIN role_assignment b ON b.id = l.assignment_id
            WHERE b.person_id = p_person AND l.player_id = i.id AND b.active AND l.verification_state = 'verified'
              AND (b.valid_from  IS NULL OR b.valid_from  <= sa_today()) AND (b.valid_until IS NULL OR b.valid_until > sa_today())
              AND (b.expires_at  IS NULL OR b.expires_at  >  now())
              AND l.valid_from <= sa_today() AND (l.valid_until IS NULL OR l.valid_until > sa_today()))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Has this school seen a first-aid certificate of his that runs from the first day to the last, seen by somebody else and not withdrawn? */
CREATE OR REPLACE FUNCTION first_aid_certified(p_person uuid, p_school uuid, p_first date, p_last date) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM adult_clearance c
                  WHERE c.person_id = p_person AND c.school_id = p_school AND c.kind = 'first_aid' AND c.revoked_at IS NULL
                    AND c.verified_by IS NOT NULL AND c.verified_by <> c.person_id AND c.issued_on <= p_first AND c.expires_on >= p_last)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Does his line's certificate cover this match: his record's, or the one held on the line until it joins it? */
CREATE OR REPLACE FUNCTION first_aider_certified(p_line uuid) RETURNS boolean AS $$
  SELECT first_aid_certified(l.person_id, l.school_id, h.first_day, h.last_day)
      OR (l.put_on_by IS DISTINCT FROM l.person_id AND coalesce(l.cert_issued <= h.first_day AND l.cert_expires >= h.last_day, false))
    FROM match_first_aider l CROSS JOIN LATERAL first_aid_hours(l.match_id, now()) h WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Has this school's safeguarding officer taken him off, this season, and not put it right since? By the account or by the address, whichever is known. */
CREATE OR REPLACE FUNCTION first_aider_out(p_school uuid, p_person uuid, p_email text, p_day timestamptz) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM match_first_aider x JOIN match m ON m.id = x.match_id
                  WHERE x.school_id = p_school AND x.taken_off_how = 'safeguarding' AND x.put_right_at IS NULL AND (x.person_id = p_person OR x.email = p_email)
                    AND school_season_of(p_day) IN (school_season_of(m.starts_at), school_season_of(x.taken_off_at)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Could this line's adult be first-aider now, his hours apart? One who has not signed in yet can, as far as is known. */
CREATE OR REPLACE FUNCTION first_aider_stands(p_line uuid) RETURNS boolean AS $$
  SELECT l.taken_off_at IS NULL AND l.for_day = sa_date(m.starts_at) AND first_aid_sentence(l.school_id, m.starts_at, now()) IS NOT NULL
     AND first_aider_certified(l.id) AND (l.person_id IS NULL OR NOT first_aider_barred(m.id, l.person_id)) AND NOT first_aider_out(l.school_id, l.person_id, l.email, m.starts_at)
    FROM match_first_aider l JOIN match m ON m.id = l.match_id WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * THE QUESTION EVERY DOOR ASKS: the reader's line at this match, if he was its first-aider at `p_at`. Everything but the
 * moment itself is asked as it stands now. `p_say`: for a tap, which is taken of a match called off since, only once he has
 * read what he is told first, and until a day after his hours; one made while the match was being scored was made inside
 * them. Once the safeguarding officer has taken him off nothing is taken, whenever it was tapped.
 */
CREATE OR REPLACE FUNCTION first_aider_at(p_match uuid, p_at timestamptz, p_say boolean) RETURNS uuid AS $$
  SELECT l.id FROM match_first_aider l JOIN match m ON m.id = l.match_id CROSS JOIN LATERAL first_aid_hours(m.id, p_at) h
   WHERE l.match_id = p_match AND l.person_id = app_user_id()
     AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND NOT app_is_platform_wide()
     AND l.put_on_at <= p_at AND (l.taken_off_at IS NULL OR (l.taken_off_at > p_at AND l.taken_off_how <> 'safeguarding'))
     AND l.for_day = sa_date(m.starts_at) AND p_at >= h.opens
     AND CASE WHEN p_at < h.closes THEN true
              WHEN p_say AND sa_date(p_at) = h.last_day THEN p_at <= (SELECT max(b.server_ts) FROM ball_event b WHERE b.match_id = m.id) ELSE false END
     AND (NOT p_say OR now() < h.closes + interval '1 day') AND NOT first_aider_out(l.school_id, l.person_id, l.email, m.starts_at)
     AND (m.status NOT IN ('abandoned', 'postponed') OR (p_say AND m.status = 'abandoned'))
     AND (l.understood_at IS NOT NULL OR NOT p_say)
     AND first_aid_sentence(l.school_id, m.starts_at, p_at) IS NOT NULL
     AND first_aider_certified(l.id) AND NOT first_aider_barred(m.id, l.person_id)
   ORDER BY l.put_on_at DESC LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · Whom it tells ──────────────────────────────────────────────

/** One notice each. `p_player` NULL is the safeguarding officer's or the office's, which names no boy. */
CREATE OR REPLACE FUNCTION first_aid_send(p_to uuid[], p_school uuid, p_subject uuid, p_player uuid, p_title text, p_body text, p_urgency text DEFAULT 'high') RETURNS void AS $$
  INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, subject_person_id, recipient_id)
  SELECT p_school, 'school', CASE WHEN p_player IS NULL THEN 'system' ELSE 'injury' END, p_urgency, p_title, p_body,
         CASE WHEN p_player IS NULL THEN 'fixture.read' ELSE 'medical.status.read' END, false,
         CASE WHEN p_player IS NULL THEN 'system' ELSE 'injury' END, p_subject, p_player, t.id
    FROM (SELECT DISTINCT x.id FROM unnest(p_to) x(id) WHERE x.id IS NOT NULL) t
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The time of a tap, with its day where that is not today. */
CREATE OR REPLACE FUNCTION first_aid_when(p_at timestamptz) RETURNS text AS $$
  SELECT to_char(p_at AT TIME ZONE 'Africa/Johannesburg', CASE WHEN sa_date(p_at) = sa_today() THEN 'HH24:MI' ELSE 'HH24:MI "on" Dy FMDD Mon' END)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What a notice of a tap begins with: nothing, or that it arrived more than thirty minutes after it was made. */
CREATE OR REPLACE FUNCTION first_aid_late(p_at timestamptz) RETURNS text AS $$
  SELECT CASE WHEN now() - p_at > interval '30 minutes' THEN 'Recorded late. ' ELSE '' END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** That he went back on after a knock to the head: once for each return, whenever either tap arrives. */
CREATE OR REPLACE FUNCTION first_aid_head_told(p_hurt uuid) RETURNS void AS $$
DECLARE h hurt_off%ROWTYPE; b record; v_name text; v_words text; v_sentence text;
BEGIN
  SELECT * INTO h FROM hurt_off x WHERE x.id = p_hurt;
  FOR b IN SELECT s.id, s.at, k.at AS knock FROM hurt_off_step s
             CROSS JOIN LATERAL (SELECT max(x.at) AS at FROM hurt_off_step x WHERE x.hurt_id = s.hurt_id AND x.kind = 'head' AND x.undone_at IS NULL AND x.at <= s.at) k
            WHERE s.hurt_id = p_hurt AND s.kind = 'back_on' AND s.undone_at IS NULL AND s.told_at IS NULL AND k.at IS NOT NULL ORDER BY s.at LOOP
    SELECT first_aid_sentence(h.school_id, m.starts_at, b.at) INTO v_sentence FROM match m WHERE m.id = h.match_id;
    CONTINUE WHEN v_sentence IS NULL;
    UPDATE hurt_off_step SET told_at = now() WHERE id = b.id;
    v_name := player_name_apart(h.player_id);
    v_words := first_aid_late(b.at) || v_name || ' went back on at ' || first_aid_when(b.at) || ' after a knock to the head at ' || first_aid_when(b.knock) || '. ' || v_sentence;
    PERFORM first_aid_send(hurt_off_parents(h.player_id) || first_aid_staff(h.school_id, h.team_code, h.match_id, ARRAY['coach', 'teammanager'])
                           || hurt_off_carers(h.player_id, h.school_id, ARRAY['medical', 'directorofsport']),
                           h.school_id, b.id, h.player_id, 'Back on after a knock to the head', v_words);
    PERFORM first_aid_send(ARRAY(SELECT d.person_id FROM dso_people_at(h.school_id) d), h.school_id, b.id, NULL, 'Back on after a knock to the head',
                           first_aid_late(b.at) || 'A boy went back on the field after a knock to the head was recorded.');
  END LOOP;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What one step tells, and whom (design §5). His parents hear "off", "back on" and "a mistake" from hurt_off_tell(), as built.
 * One that arrives late says so, with its day, and leaves out what was only true while it was happening.
 */
CREATE OR REPLACE FUNCTION first_aid_tell(p_step uuid) RETURNS void AS $$
DECLARE s hurt_off_step%ROWTYPE; h hurt_off%ROWTYPE; m match%ROWTYPE; v_name text; v_at text; v_late text; v_day text; v_ring text; v_staff uuid[]; v_heads uuid[]; v_words text; v_title text;
BEGIN
  SELECT * INTO s FROM hurt_off_step x WHERE x.id = p_step;
  SELECT * INTO h FROM hurt_off x WHERE x.id = s.hurt_id;
  SELECT * INTO m FROM match x WHERE x.id = h.match_id;
  v_name := player_name_apart(h.player_id);
  v_at := first_aid_when(s.at);
  v_late := first_aid_late(s.at);
  v_day := CASE WHEN sa_date(s.at) = sa_today() THEN 'today' ELSE 'on ' || to_char(s.at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon') END;
  v_ring := ' Ring ' || coalesce(first_aid_coach(h.school_id, h.team_code, h.match_id), 'the school') || CASE WHEN s.kind = 'ambulance' AND v_late = '' THEN ' at the ground.' ELSE '.' END;
  -- Whoever tapped it knows.
  v_staff := array_remove(first_aid_staff(h.school_id, h.team_code, h.match_id, ARRAY['coach', 'teammanager']), s.said_by);
  v_heads := array_remove(hurt_off_carers(h.player_id, h.school_id, ARRAY['directorofsport']), s.said_by);
  IF s.kind = 'off' AND s.line_id IS NOT NULL THEN
    PERFORM first_aid_send(v_staff, h.school_id, s.id, h.player_id, 'Hurt, off the field',
      v_late || v_name || ' came off hurt at ' || v_at || '. The first-aider, ' || (SELECT l.full_name FROM match_first_aider l WHERE l.id = s.line_id)
        || CASE WHEN v_late = '' THEN ', is with him. Stay in sight, or send an adult.' ELSE ', recorded it.' END);
    PERFORM first_aid_send(array_remove(hurt_off_carers(h.player_id, h.school_id, ARRAY['medical']), s.said_by) , h.school_id, s.id, h.player_id, 'Hurt, off the field',
      v_late || v_name || ' came off hurt at ' || v_at || '. ' || h.team_code || ' v ' || CASE WHEN m.school_id = h.school_id AND m.team_code IS NOT DISTINCT FROM h.team_code THEN m.opponent
                                                                               ELSE coalesce(fixture_side_label(m.school_id, m.team_code), 'the other side') END || '.');
  END IF;
  v_staff := v_staff || array_remove(hurt_off_carers(h.player_id, h.school_id, ARRAY['medical']), s.said_by);
  IF s.kind = 'head' THEN
    PERFORM first_aid_send(hurt_off_parents(h.player_id) || v_staff, h.school_id, s.id, h.player_id, 'A knock to the head',
      v_late || v_name || ' had a knock to the head at ' || v_at || '. ' || first_aid_sentence(h.school_id, m.starts_at, s.at));
  ELSIF s.kind IN ('ambulance', 'hospital') THEN
    v_title := CASE s.kind WHEN 'ambulance' THEN 'An ambulance was called' ELSE 'Gone to hospital' END;
    v_words := v_late || CASE s.kind WHEN 'ambulance' THEN 'An ambulance was called for ' || v_name || ' at ' || v_at || '.' ELSE v_name || ' left the ground for hospital at ' || v_at || '.' END || v_ring;
    PERFORM first_aid_send(hurt_off_parents(h.player_id) || v_staff || v_heads, h.school_id, s.id, h.player_id, v_title, v_words);
    PERFORM first_aid_send(ARRAY(SELECT d.person_id FROM dso_people_at(h.school_id) d), h.school_id, s.id, NULL, v_title,
      v_late || CASE s.kind WHEN 'ambulance' THEN 'An ambulance was called for a boy at a school match ' ELSE 'A boy was taken to hospital from a school match ' END || v_day || '. Open SCRBRD.');
  ELSIF s.kind = 'with_parent' THEN
    PERFORM first_aid_send(v_staff, h.school_id, s.id, h.player_id, 'Left with his parent', v_late || v_name || ' left the ground with his parent at ' || v_at || '.');
  END IF;
  IF s.kind IN ('head', 'back_on') THEN PERFORM first_aid_head_told(h.id); END IF;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Everybody who was told of these steps, told once that it was a mistake. `p_not`: who hears it some other way. */
CREATE OR REPLACE FUNCTION first_aid_untell(p_hurt uuid, p_subjects uuid[], p_also uuid[], p_not uuid[], p_what text, p_quiet text) RETURNS void AS $$
DECLARE h hurt_off%ROWTYPE; v uuid[]; v_dso uuid[]; c constant text := 'Recorded by mistake';
BEGIN
  SELECT * INTO h FROM hurt_off x WHERE x.id = p_hurt;
  SELECT array_agg(n.recipient_id) FILTER (WHERE n.subject_person_id IS NOT NULL), array_agg(n.recipient_id) FILTER (WHERE n.subject_person_id IS NULL) INTO v, v_dso
    FROM notification n WHERE n.subject_id = ANY (p_subjects) AND n.recipient_id IS NOT NULL AND n.title <> c;
  PERFORM first_aid_send(ARRAY(SELECT x FROM unnest(v || p_also) x WHERE NOT x = ANY (p_not)), h.school_id, p_subjects[1], h.player_id, c,
                         'The message that ' || p_what || ' was a mistake, and has been taken back.');
  PERFORM first_aid_send(v_dso, h.school_id, p_subjects[1], NULL, c, 'The notice about ' || p_quiet || CASE WHEN sa_date(h.off_at) = sa_today() THEN ' today' ELSE ' on ' || to_char(h.off_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon') END || ' was a mistake.');
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · Every going off and every return is a step ─────────────────

/**
 * Whoever wrote the record, by whichever door. first_aid_say() and first_aid_take_back() write their own step first, so
 * what is found here already is left. `app.hurt_held_ms` is how long the phone kept the word (the server's route says).
 * A record taken back as a mistake takes its steps with it, and everybody they told is told so; his parents hear it from
 * hurt_off_tell(), as built.
 */
CREATE OR REPLACE FUNCTION hurt_off_kept() RETURNS trigger AS $$
DECLARE v_held text := coalesce(current_setting('app.hurt_held_ms', true), ''); v_id uuid; v_ids uuid[]; v_name text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO hurt_off_step (id, hurt_id, kind, at, said_by) VALUES (NEW.id, NEW.id, 'off', NEW.off_at, NEW.recorded_by) ON CONFLICT (id) DO NOTHING;
    RETURN NULL;
  END IF;
  IF NEW.ended_how = 'mistake' AND OLD.ended_at IS NULL THEN
    SELECT array_agg(s.id ORDER BY s.at, s.id) INTO v_ids FROM hurt_off_step s WHERE s.hurt_id = NEW.id AND s.undone_at IS NULL;
    UPDATE hurt_off_step s SET undone_at = now(), undone_by = NEW.ended_by WHERE s.id = ANY (v_ids);
    v_name := player_name_apart(NEW.player_id);
    PERFORM first_aid_untell(NEW.id, v_ids, '{}', hurt_off_parents(NEW.player_id) || NEW.ended_by,
      v_name || ' was hurt at ' || first_aid_when(NEW.off_at), 'a boy hurt at a school match');
  ELSIF NEW.back_at IS NOT NULL AND NEW.back_at IS DISTINCT FROM OLD.back_at
        AND NOT EXISTS (SELECT 1 FROM hurt_off_step s WHERE s.hurt_id = NEW.id AND s.kind = 'back_on' AND s.at = NEW.back_at AND s.undone_at IS NULL) THEN
    INSERT INTO hurt_off_step (id, hurt_id, kind, at, said_by) VALUES (gen_random_uuid(), NEW.id, 'back_on', NEW.back_at, coalesce(app_user_id(), NEW.recorded_by)) RETURNING id INTO v_id;
    PERFORM first_aid_head_told(NEW.id);
  ELSIF NEW.back_at IS NULL AND OLD.back_at IS NOT NULL
        AND (SELECT s.kind FROM hurt_off_step s WHERE s.hurt_id = NEW.id AND s.kind IN ('off', 'back_on') AND s.undone_at IS NULL ORDER BY s.at DESC, s.received_at DESC LIMIT 1) = 'back_on' THEN
    INSERT INTO hurt_off_step (id, hurt_id, kind, at, said_by)
    VALUES (gen_random_uuid(), NEW.id, 'off', greatest(OLD.back_at + interval '1 millisecond', now() - make_interval(secs => CASE WHEN v_held ~ '^[0-9]{1,9}$' THEN v_held::numeric / 1000 ELSE 0 END)),
            coalesce(app_user_id(), NEW.recorded_by));
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER hurt_off_kept AFTER INSERT OR UPDATE OF back_at, ended_how ON hurt_off FOR EACH ROW EXECUTE FUNCTION hurt_off_kept();

-- What is on record already.
INSERT INTO hurt_off_step (id, hurt_id, kind, at, said_by, received_at, undone_at, undone_by)
SELECT h.id, h.id, 'off', h.off_at, h.recorded_by, h.received_at, CASE WHEN h.ended_how = 'mistake' THEN h.ended_at END, CASE WHEN h.ended_how = 'mistake' THEN h.ended_by END
  FROM hurt_off h WHERE NOT EXISTS (SELECT 1 FROM hurt_off_step s WHERE s.hurt_id = h.id);
INSERT INTO hurt_off_step (id, hurt_id, kind, at, said_by, received_at, undone_at, undone_by)
SELECT gen_random_uuid(), h.id, 'back_on', h.back_at, h.recorded_by, h.received_at, CASE WHEN h.ended_how = 'mistake' THEN h.ended_at END, CASE WHEN h.ended_how = 'mistake' THEN h.ended_by END
  FROM hurt_off h WHERE h.back_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM hurt_off_step s WHERE s.hurt_id = h.id AND s.kind = 'back_on');

-- ── 6 · What is tapped, and taken back ─────────────────────────────

/** What a doing leaves in the log: who, when, and which. */
CREATE OR REPLACE FUNCTION first_aid_log(p_what text, p_ids uuid[], p_fields text[], p_school uuid) RETURNS void AS $$
  SELECT log_restricted_read('first_aid.' || p_what, array_remove(p_ids, NULL), p_fields, p_school)
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * One tap. The first-aider's, any of the eight; or, on a record that stands and that they already read, five of them (and
 * "left with his parent") by whoever picks that side: their "off" and "back on" are hurt_off_say()'s. The time is ours
 * less how long the phone kept it. `not_…` is "no" to a question the screen asked first: kept in the log, and nothing else.
 * Whoever may not is told so in one word, whatever the reason.
 * → done | already | not_permitted | word_invalid | nothing_standing | not_that_day | enough
 */
CREATE OR REPLACE FUNCTION first_aid_say(p_key uuid, p_match uuid, p_player uuid, p_word text, p_held_ms bigint) RETURNS TABLE (code text, hurt_id uuid) AS $$
DECLARE
  m match%ROWTYPE; h hurt_off%ROWTYPE; s hurt_off_step%ROWTYPE; v_side text; v_school uuid; v_team text; v_line uuid; v_said timestamptz; v_from timestamptz; v_to timestamptz;
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  v_said := now() - make_interval(secs => least(greatest(coalesce(p_held_ms, 0), 0), 7 * 86400000::bigint) / 1000.0);
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  SELECT q.side INTO v_side FROM match_squad q JOIN player p ON p.id = q.player_id
   WHERE q.match_id = p_match AND q.player_id = p_player AND NOT q.withdrawn AND p.school_id = CASE WHEN q.side = 'home' THEN m.school_id ELSE m.away_school_id END;
  v_school := CASE WHEN v_side = 'home' THEN m.school_id ELSE m.away_school_id END;
  v_team   := CASE WHEN v_side = 'home' THEN m.team_code ELSE m.away_team_code END;
  IF app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR app_is_platform_wide() OR v_school IS NULL OR v_team IS NULL
     OR NOT coalesce(feature_enabled('injuries', v_school, app_user_id()), false) OR first_aid_sentence(v_school, m.starts_at, v_said) IS NULL THEN
    RETURN QUERY SELECT 'not_permitted', NULL::uuid; RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('hurt_off:' || p_match || p_player, 0));     -- hurt_off_say()'s
  -- The one that stands; or one closed since he tapped, which is still told what happened before it was.
  SELECT * INTO h FROM hurt_off x WHERE x.match_id = p_match AND x.player_id = p_player AND (x.ended_at IS NULL OR (x.ended_how <> 'mistake' AND x.ended_at >= v_said))
   ORDER BY x.ended_at IS NOT NULL, x.ended_at LIMIT 1;
  SELECT l.id INTO v_line FROM match_first_aider l WHERE l.id = first_aider_at(p_match, v_said, true) AND l.school_id = v_school;
  IF v_line IS NULL AND NOT (h.id IS NOT NULL AND (app_can('team.select', v_school, v_team, nil, p_match) OR (h.recorded_by = app_user_id() AND hurt_off_says(v_school, v_team, p_match)))) THEN
    RETURN QUERY SELECT 'not_permitted', NULL::uuid; RETURN;
  END IF;
  IF p_key IS NULL OR p_word IS NULL OR p_word NOT IN ('off', 'head', 'aid_given', 'parent_rung', 'ambulance', 'hospital', 'with_parent', 'back_on', 'not_off', 'not_ambulance', 'not_hospital', 'not_back_on')
     OR (v_line IS NULL AND p_word IN ('off', 'back_on', 'not_off')) THEN
    RETURN QUERY SELECT 'word_invalid', NULL::uuid; RETURN;
  END IF;
  IF p_word LIKE 'not\_%' THEN
    PERFORM first_aid_log('asked', ARRAY[p_player, p_match], ARRAY[p_word], v_school);
    RETURN QUERY SELECT 'done', h.id; RETURN;
  END IF;
  SELECT * INTO s FROM hurt_off_step x WHERE x.id = p_key;
  -- A resend, of a record taken back since too: his own word about this boy at this match.
  IF FOUND THEN RETURN QUERY SELECT CASE WHEN s.kind = p_word AND s.said_by = app_user_id() AND EXISTS (SELECT 1 FROM hurt_off x WHERE x.id = s.hurt_id AND x.match_id = p_match AND x.player_id = p_player) THEN 'already' ELSE 'word_invalid' END, h.id; RETURN; END IF;
  IF v_line IS NULL AND sa_date(v_said) NOT BETWEEN sa_date(m.starts_at) AND greatest(sa_date(m.starts_at), sa_date(fixture_ends_at(m.starts_at, m.sport, m.format, m.overs) - interval '1 second')) THEN
    RETURN QUERY SELECT 'not_that_day', h.id; RETURN;
  END IF;

  IF p_word = 'off' THEN
    -- A record that was closed is over: a boy hurt again is a new one.
    IF h.ended_at IS NOT NULL THEN RETURN QUERY SELECT 'already', h.id; RETURN; END IF;
    IF h.id IS NULL THEN
      INSERT INTO hurt_off (id, school_id, player_id, match_id, team_code, off_at, recorded_by) VALUES (p_key, v_school, p_player, p_match, v_team, v_said, app_user_id()) RETURNING * INTO h;
      UPDATE hurt_off_step x SET line_id = v_line WHERE x.id = p_key;
      PERFORM hurt_prompt_done(p_match, p_player);                                            -- db/235: said, so nobody is asked
    ELSIF h.back_at IS NULL OR v_said <= h.back_at THEN RETURN QUERY SELECT 'already', h.id; RETURN;
    ELSE
      INSERT INTO hurt_off_step (id, hurt_id, kind, at, said_by, line_id) VALUES (p_key, h.id, 'off', v_said, app_user_id(), v_line);
      UPDATE hurt_off x SET back_at = NULL WHERE x.id = h.id;
    END IF;
  ELSIF h.id IS NULL THEN RETURN QUERY SELECT 'nothing_standing', NULL::uuid; RETURN;
  ELSIF p_word = 'back_on' THEN
    IF h.back_at IS NOT NULL OR h.ended_at IS NOT NULL THEN RETURN QUERY SELECT 'already', h.id; RETURN; END IF;
    IF (SELECT count(*) FROM hurt_off_step x WHERE x.hurt_id = h.id AND x.kind = p_word) >= 3 THEN RETURN QUERY SELECT 'enough', h.id; RETURN; END IF;
    v_said := greatest(v_said, h.off_at);
    INSERT INTO hurt_off_step (id, hurt_id, kind, at, said_by, line_id) VALUES (p_key, h.id, 'back_on', v_said, app_user_id(), v_line);
    UPDATE hurt_off x SET back_at = v_said WHERE x.id = h.id;
  ELSE
    -- One of each between one going off and the next: two people tapping the same thing are one step, told once.
    SELECT coalesce(max(x.at), '-infinity') INTO v_from FROM hurt_off_step x WHERE x.hurt_id = h.id AND x.kind = 'off' AND x.undone_at IS NULL AND x.at <= v_said;
    SELECT CASE WHEN v_from = '-infinity' THEN (SELECT min(x.at) FROM hurt_off_step x WHERE x.hurt_id = h.id AND x.kind = 'off' AND x.undone_at IS NULL AND x.at > (
                                                 SELECT min(y.at) FROM hurt_off_step y WHERE y.hurt_id = h.id AND y.kind = 'off' AND y.undone_at IS NULL))
                ELSE (SELECT min(x.at) FROM hurt_off_step x WHERE x.hurt_id = h.id AND x.kind = 'off' AND x.undone_at IS NULL AND x.at > v_from) END INTO v_to;
    IF EXISTS (SELECT 1 FROM hurt_off_step x WHERE x.hurt_id = h.id AND x.kind = p_word AND x.undone_at IS NULL AND x.at >= v_from AND x.at < coalesce(v_to, 'infinity')) THEN
      RETURN QUERY SELECT 'already', h.id; RETURN;
    END IF;
    -- Three of a kind on one record, those taken back with them: each is a notice, and each undo another.
    IF (SELECT count(*) FROM hurt_off_step x WHERE x.hurt_id = h.id AND x.kind = p_word) >= 3 THEN RETURN QUERY SELECT 'enough', h.id; RETURN; END IF;
    INSERT INTO hurt_off_step (id, hurt_id, kind, at, said_by, line_id) VALUES (p_key, h.id, p_word, v_said, app_user_id(), v_line);
  END IF;
  IF p_word IN ('off', 'back_on') THEN PERFORM hurt_off_tell(h.id, p_word); END IF;
  PERFORM first_aid_tell(p_key);
  PERFORM first_aid_log('step', ARRAY[p_player, p_match, p_key], ARRAY[p_word, 'held_ms:' || greatest(coalesce(p_held_ms, 0), 0)], v_school);
  RETURN QUERY SELECT 'done', h.id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Family, of the boy and not of one record of him: whoever is barred as family on the record kept is barred on the closed one.
DO $family$
DECLARE r record; v text; d text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('injury_writer_is_family(uuid)', '3f7712a26c6436606ecc1fd3c733c1ee', '5f8ba86ce61157cd1450b93acf375dad', ARRAY['is_family_of(p_player) OR', 's.player_id = p_player'],
       ARRAY['EXISTS (SELECT 1 FROM player_ids(p_player) i WHERE is_family_of(i)) OR', 's.player_id IN (SELECT player_ids(p_player))']),
    ('hurt_off_carers(uuid,uuid,text[])', '5397ef7daa7d325af3afceb642f88c14', '3c900ba525b60c018667757e68382944', ARRAY['s.player_id = p_player'], ARRAY['s.player_id IN (SELECT player_ids(p_player))'])) x(fn, was, mine, a, b) LOOP
    SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO v FROM pg_proc p WHERE p.oid = r.fn::regprocedure;
    CONTINUE WHEN v = r.mine;
    IF v <> r.was THEN RAISE EXCEPTION 'db/239: % is neither the body before this file nor this file''s (%); read what changed it before pasting', r.fn, v; END IF;
    d := pg_get_functiondef(r.fn::regprocedure);
    FOR i IN 1..cardinality(r.a) LOOP d := replace(d, r.a[i], r.b[i]); END LOOP;
    EXECUTE d;
    SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO v FROM pg_proc p WHERE p.oid = r.fn::regprocedure AND p.prosecdef;
    IF v IS DISTINCT FROM r.mine THEN RAISE EXCEPTION 'db/239: % is not this file''s body (%)', r.fn, v; END IF;
  END LOOP;
END $family$;

/** The school's medical staff and its director of sport, who may put right what another adult recorded of a boy. Never his family. */
CREATE OR REPLACE FUNCTION hurt_off_over(p_player uuid, p_school uuid) RETURNS boolean AS $$
  SELECT coalesce(app_user_id() = ANY (hurt_off_carers(p_player, p_school, ARRAY['medical', 'directorofsport'])), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Does another adult's knock to the head, ambulance or hospital stand on this record, so that the reader can't take the whole of it back? */
CREATE OR REPLACE FUNCTION hurt_off_held(p_hurt uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM hurt_off_step s JOIN hurt_off h ON h.id = s.hurt_id
                  WHERE s.hurt_id = p_hurt AND s.kind IN ('head', 'ambulance', 'hospital') AND s.undone_at IS NULL AND s.said_by IS DISTINCT FROM app_user_id()
                    AND NOT hurt_off_over(h.player_id, h.school_id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- And by db/226's own word, "a mistake": the one place it asks who recorded it.
DO $say$
DECLARE f constant regprocedure := 'hurt_off_say(uuid,uuid,uuid,text,bigint)'::regprocedure; v text; d text; a constant text := 'ELSIF h.recorded_by <> app_user_id() THEN v_code := ''not_yours'';';
  mine constant text := '11e3829b682ef8f4716868f7a358e345';
BEGIN
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO v FROM pg_proc p WHERE p.oid = f;
  IF v <> mine THEN
    IF v <> '869811e9c20488939f9431833d67075a' THEN RAISE EXCEPTION 'db/239: hurt_off_say() is neither db/235''s nor this file''s (%); read what changed it before pasting', v; END IF;
    d := pg_get_functiondef(f);
    IF length(d) - length(replace(d, a, '')) <> length(a) THEN RAISE EXCEPTION 'db/239: hurt_off_say() does not hold that line once'; END IF;
    EXECUTE replace(d, a, 'ELSIF h.recorded_by <> app_user_id() OR hurt_off_held(h.id) THEN v_code := ''not_yours'';');
    SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO v FROM pg_proc p WHERE p.oid = f AND p.prosecdef;
    IF v IS DISTINCT FROM mine THEN RAISE EXCEPTION 'db/239: hurt_off_say() is not this file''s body (%)', v; END IF;
  END IF;
END $say$;

/**
 * One tap taken back, the same day: by whoever tapped it; and a "hurt, off" by whoever picks that side too, who takes the
 * whole record back with it, but not over another adult's knock to the head, ambulance or hospital (hurt_off_held()).
 * Those three, and the whole record, by the medical staff and the director of sport as well; and those three until the end of
 * the next day, by when whoever tapped one by mistake has gone home. Kept, marked. Whoever was told is told.
 * → done | already | not_permitted | not_yours | too_late | closed
 */
CREATE OR REPLACE FUNCTION first_aid_take_back(p_step uuid, p_held_ms bigint) RETURNS text AS $$
DECLARE s hurt_off_step%ROWTYPE; h hurt_off%ROWTYPE; v_said timestamptz; v_picks boolean; v_own boolean; v_over boolean; v_first boolean; v_back timestamptz; v_name text; v_at text; v_ids uuid[]; v_also uuid[] := '{}';
BEGIN
  v_said := now() - make_interval(secs => least(greatest(coalesce(p_held_ms, 0), 0), 7 * 86400000::bigint) / 1000.0);
  SELECT * INTO s FROM hurt_off_step x WHERE x.id = p_step;
  SELECT * INTO h FROM hurt_off x WHERE x.id = s.hurt_id;
  IF app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR app_is_platform_wide() OR h.id IS NULL
     OR NOT coalesce(feature_enabled('injuries', h.school_id, app_user_id()), false) THEN RETURN 'not_permitted'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('hurt_off:' || h.match_id || h.player_id, 0));
  SELECT * INTO s FROM hurt_off_step x WHERE x.id = p_step;
  SELECT * INTO h FROM hurt_off x WHERE x.id = s.hurt_id;
  v_picks := app_can('team.select', h.school_id, h.team_code, '00000000-0000-0000-0000-000000000000'::uuid, h.match_id);
  v_first := s.kind = 'off' AND NOT EXISTS (SELECT 1 FROM hurt_off_step x WHERE x.hurt_id = h.id AND x.kind = 'off' AND x.id <> s.id AND x.at < s.at AND x.undone_at IS NULL);
  v_own := s.said_by = app_user_id() AND (hurt_off_says(h.school_id, h.team_code, h.match_id) OR first_aider_at(h.match_id, v_said, true) IS NOT NULL);
  v_over := hurt_off_over(h.player_id, h.school_id);
  IF NOT (CASE WHEN v_first THEN v_over OR ((v_own OR v_picks) AND NOT hurt_off_held(h.id)) ELSE v_own OR (v_over AND s.kind IN ('head', 'ambulance', 'hospital')) END) THEN
    RETURN CASE WHEN v_picks OR v_own OR v_over OR first_aider_at(h.match_id, v_said, true) = s.line_id THEN 'not_yours' ELSE 'not_permitted' END;
  END IF;
  IF s.undone_at IS NOT NULL THEN RETURN 'already'; END IF;
  IF h.ended_at IS NOT NULL THEN RETURN 'closed'; END IF;
  IF sa_today() > sa_date(s.at) + 1 OR (sa_date(v_said) <> sa_date(s.at) AND NOT (v_over AND s.kind IN ('head', 'ambulance', 'hospital'))) THEN RETURN 'too_late'; END IF;
  IF v_first THEN
    UPDATE hurt_off x SET ended_at = now(), ended_by = app_user_id(), ended_how = 'mistake' WHERE x.id = h.id;   -- hurt_off_kept() takes back the steps
    PERFORM hurt_off_tell(h.id, 'mistake');
  ELSE
    v_name := player_name_apart(h.player_id);
    v_at := first_aid_when(s.at);
    UPDATE hurt_off_step x SET undone_at = now(), undone_by = app_user_id() WHERE x.id = s.id;
    v_ids := ARRAY[s.id];
    IF s.kind IN ('off', 'back_on') THEN
      SELECT CASE WHEN x.kind = 'back_on' THEN x.at END INTO v_back FROM hurt_off_step x
       WHERE x.hurt_id = h.id AND x.kind IN ('off', 'back_on') AND x.undone_at IS NULL ORDER BY x.at DESC, x.received_at DESC LIMIT 1;
      UPDATE hurt_off x SET back_at = v_back WHERE x.id = h.id AND x.back_at IS DISTINCT FROM v_back;
      -- What hurt_off_tell() said of it to his parents.
      SELECT coalesce(array_agg(n.recipient_id), '{}') INTO v_also FROM notification n
       WHERE n.subject_id = h.id AND n.subject_person_id = h.player_id AND n.published_at >= s.received_at - interval '1 minute'
         AND n.title = CASE s.kind WHEN 'back_on' THEN 'Back on the field' ELSE 'Hurt, off the field' END;
    ELSIF s.kind = 'head' THEN
      -- The returns told as following this knock, where no other knock came before them.
      WITH gone AS (UPDATE hurt_off_step b SET told_at = NULL WHERE b.hurt_id = h.id AND b.kind = 'back_on' AND b.told_at IS NOT NULL
                       AND NOT EXISTS (SELECT 1 FROM hurt_off_step k WHERE k.hurt_id = h.id AND k.kind = 'head' AND k.undone_at IS NULL AND k.at <= b.at) RETURNING b.id)
      SELECT v_ids || coalesce(array_agg(g.id), '{}') INTO v_ids FROM gone g;
    END IF;
    PERFORM first_aid_untell(h.id, v_ids, v_also, '{}',
      CASE s.kind WHEN 'off' THEN v_name || ' came off hurt at ' WHEN 'head' THEN v_name || ' had a knock to the head at ' WHEN 'ambulance' THEN 'an ambulance was called for ' || v_name || ' at '
                  WHEN 'hospital' THEN v_name || ' left the ground for hospital at ' WHEN 'with_parent' THEN v_name || ' left the ground with his parent at '
                  WHEN 'back_on' THEN v_name || ' went back on at ' ELSE 'about ' || v_name || ' at ' END || v_at,
      CASE s.kind WHEN 'ambulance' THEN 'an ambulance called for a boy' WHEN 'hospital' THEN 'a boy taken to hospital' ELSE 'a boy going back on after a knock to the head' END);
  END IF;
  PERFORM first_aid_log('undo', ARRAY[h.player_id, h.match_id, s.id], ARRAY[s.kind], h.school_id);
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The steps, to whoever hurt_off_list() shows the record to and nobody else. The school's sentence comes with them, where its page stands: with none, no button of these is drawn. */
CREATE OR REPLACE FUNCTION hurt_off_steps(p_match uuid DEFAULT NULL)
RETURNS TABLE (id uuid, hurt_id uuid, match_id uuid, player_id uuid, kind text, at timestamptz, who text, first_aider boolean, undone_at timestamptz, undone_who text, may_undo boolean, held boolean, sentence text) AS $$
  SELECT s.id, l.id, l.match_id, l.player_id, s.kind, s.at, coalesce(f.full_name, u.name), s.line_id IS NOT NULL, s.undone_at, z.name,
         s.undone_at IS NULL AND (sa_today() = sa_date(s.at) OR (w.over AND s.kind IN ('head', 'ambulance', 'hospital') AND sa_today() = sa_date(s.at) + 1))
           AND CASE WHEN s.id = l.id THEN w.over OR ((w.own OR app_can('team.select', l.school_id, l.team_code, '00000000-0000-0000-0000-000000000000'::uuid, l.match_id)) AND NOT hurt_off_held(l.id))
                    ELSE w.own OR (w.over AND s.kind IN ('head', 'ambulance', 'hospital')) END,
         hurt_off_held(l.id), first_aid_sentence(l.school_id, m.starts_at, now())
    FROM hurt_off_list(p_match) l JOIN hurt_off_step s ON s.hurt_id = l.id JOIN match m ON m.id = l.match_id JOIN app_user u ON u.id = s.said_by
    LEFT JOIN match_first_aider f ON f.id = s.line_id LEFT JOIN app_user z ON z.id = s.undone_by
    CROSS JOIN LATERAL (SELECT s.said_by = app_user_id() AND hurt_off_says(l.school_id, l.team_code, l.match_id) AS own, hurt_off_over(l.player_id, l.school_id) AS over) w
   ORDER BY l.id, s.at, s.received_at
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What has ended, newest first, with every step of it, to whoever hurt_off_list() would show it to if it stood: nobody
 * reads more of a boy because his record is closed. Whoever picks a side, and the assistant coach who recorded it, read
 * those of this season, and older ones of a boy who is in a side of theirs today: a side's old records don't come with it. The medical staff, whoever closes it, and his family read them all, as before. `mine`: he looks at it, or closes it.
 */
CREATE OR REPLACE FUNCTION hurt_off_past(p_match uuid DEFAULT NULL)
RETURNS TABLE (id uuid, match_id uuid, player_id uuid, school_id uuid, name text, team_code text, off_at timestamptz, back_at timestamptz, ended_at timestamptz, ended_how text, mine boolean, steps jsonb) AS $$
  SELECT h.id, h.match_id, h.player_id, h.school_id, player_name_apart(h.player_id), h.team_code, h.off_at, h.back_at, h.ended_at, h.ended_how, w.looks OR w.heads,
         (SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'at', s.at, 'who', coalesce(f.full_name, u.name), 'firstAider', s.line_id IS NOT NULL, 'undoneAt', s.undone_at, 'undoneWho', z.name) ORDER BY s.at, s.received_at)
            FROM hurt_off_step s JOIN app_user u ON u.id = s.said_by LEFT JOIN match_first_aider f ON f.id = s.line_id LEFT JOIN app_user z ON z.id = s.undone_by WHERE s.hurt_id = h.id)
    FROM hurt_off h
    CROSS JOIN LATERAL (SELECT injury_write_refusal(h.player_id, h.school_id) IS NULL AS looks,
      app_can('team.select', h.school_id, h.team_code, '00000000-0000-0000-0000-000000000000'::uuid, h.match_id) AND NOT app_is_platform_wide() AS picks,
      app_user_id() = ANY (hurt_off_heads(h.player_id, h.school_id)) AS heads,
      h.recorded_by = app_user_id() AND assistant_coach_here(h.school_id, h.team_code, h.match_id) AND NOT app_is_platform_wide() AS own,
      school_season_of(h.off_at) = school_season_of(now()) OR hurt_off_says(h.school_id, (SELECT p.team_code FROM player p WHERE p.id = player_kept(h.player_id)), NULL) AS still) w
   WHERE h.ended_at IS NOT NULL AND (p_match IS NULL OR h.match_id = p_match)
     AND app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL
     AND EXISTS (SELECT 1 FROM team_membership t WHERE t.player_id = player_kept(h.player_id) AND t.school_id = h.school_id AND t.left_on IS NULL)
     AND feature_enabled('injuries', h.school_id, app_user_id())
     AND (w.looks OR w.heads OR is_family_of(h.player_id) OR (w.still AND (w.picks OR w.own)))
   ORDER BY h.ended_at DESC, h.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 7 · Put on, taken off ──────────────────────────────────────────

/** "1st XI v Visitors, Sat 9 Jan" from one school's end of a match. */
CREATE OR REPLACE FUNCTION first_aid_match_words(p_match uuid, p_school uuid) RETURNS text AS $$
  SELECT coalesce(fixture_side_label(m.school_id, m.team_code), 'A side') || ' v ' || m.opponent || ', ' || to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon')
    FROM match m WHERE m.id = p_match
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Who saw a certificate is stamped from the session, as before. One change: a row the schema owner's own function files
 * with nobody signed in keeps the name and the time it gives (a certificate the keeper saw, joining a record at its
 * holder's first sign-in). The application is not the owner.
 */
DO $stamp$
DECLARE v text;
BEGIN
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO v FROM pg_proc p WHERE p.oid = 'adult_clearance_stamp()'::regprocedure;
  IF v NOT IN ('5228a7fae368c0c1f99d7c3133077f2b', '3d55546d59c046026cc67966f360bed3') THEN RAISE EXCEPTION 'db/239: adult_clearance_stamp() is neither db/08''s nor this file''s (%); read what changed it before pasting', v; END IF;
END $stamp$;
CREATE OR REPLACE FUNCTION adult_clearance_stamp() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF app_user_id() IS NOT NULL OR NEW.verified_by IS NULL OR NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = TG_RELID), 'MEMBER') THEN
      NEW.verified_by := app_user_id();
      NEW.verified_at := now();
    END IF;
    NEW.revoked_at := NULL; NEW.revoked_by := NULL; NEW.revoked_reason := NULL;
    RETURN NEW;
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'a revoked clearance is not edited — record a new one'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.person_id IS DISTINCT FROM OLD.person_id OR NEW.school_id IS DISTINCT FROM OLD.school_id
     OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.reference IS DISTINCT FROM OLD.reference
     OR NEW.issued_on IS DISTINCT FROM OLD.issued_on OR NEW.expires_on IS DISTINCT FROM OLD.expires_on
     OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.verified_by IS DISTINCT FROM OLD.verified_by OR NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
    RAISE EXCEPTION 'a clearance is not edited after verification — revoke it and record a new one'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.revoked_at IS NOT NULL THEN
    NEW.revoked_at := now();
    NEW.revoked_by := app_user_id();
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

/**
 * Put one adult down. The certificate is asked for once: where this school has seen one of his that covers every day of
 * the match, the three fields are not read. Put down again after the match moved to another day, he takes his own place.
 * `cannot` is one sentence for every other reason he may not be one, the keeper himself among them, and never says which.
 * → done | not_permitted | injuries_off | page_not_agreed | match_over | adult_only | name_required | email_invalid |
 *   cannot | certificate_needed | certificate_dates | certificate_short | already_down | two_down
 */
CREATE OR REPLACE FUNCTION first_aider_put_on(p_match uuid, p_school uuid, p_name text, p_email text, p_adult boolean,
                                              p_reference text, p_issued date, p_expires date, p_seen boolean) RETURNS TABLE (code text, line_id uuid) AS $$
DECLARE
  m match%ROWTYPE; hrs record; v_code text; v_person uuid; v_id uuid; o match_first_aider%ROWTYPE; c match_first_aider%ROWTYPE;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF m.id IS NULL OR p_school IS NULL OR p_school NOT IN (m.school_id, coalesce(m.away_school_id, m.school_id)) OR NOT first_aider_keeper(p_school) THEN
    RETURN QUERY SELECT 'not_permitted', NULL::uuid; RETURN;
  END IF;
  SELECT * INTO hrs FROM first_aid_hours(p_match, now());
  IF NOT coalesce(feature_enabled('injuries', p_school, NULL::uuid), false) THEN v_code := 'injuries_off';
  ELSIF m.status IN ('complete', 'abandoned', 'postponed') OR hrs.closes <= now() THEN v_code := 'match_over';
  ELSIF first_aid_sentence(p_school, m.starts_at, now()) IS NULL THEN
    v_code := 'page_not_agreed';
    -- She is asked, unless she has answered or was asked within three days.
    IF NOT EXISTS (SELECT 1 FROM safeguarding_register r WHERE r.school_id = p_school AND r.kind = 'first_aider_page' AND r.season = school_season_of(m.starts_at) AND r.version = first_aid_page_version() AND r.withdrawn_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM notification n WHERE n.school_id = p_school AND n.subject_kind = 'system' AND n.subject_id = p_school AND n.title = 'A page to read: first-aiders' AND n.published_at > now() - interval '3 days') THEN
      PERFORM first_aid_send(ARRAY(SELECT d.person_id FROM dso_people_at(p_school) d), p_school, p_school, NULL, 'A page to read: first-aiders',
        'The school wants a first-aider on SCRBRD. One page to read, one sentence to give. It is under Safeguarding.', 'medium');
    END IF;
  ELSIF p_adult IS NOT TRUE THEN v_code := 'adult_only';
  ELSIF length(v_name) NOT BETWEEN 2 AND 80 THEN v_code := 'name_required';
  ELSIF length(v_email) > 200 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN v_code := 'email_invalid'; END IF;
  IF v_code IS NOT NULL THEN RETURN QUERY SELECT v_code, NULL::uuid; RETURN; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('first_aider:' || p_match || p_school, 0));
  v_person := school_official_account(v_email);
  IF v_person = app_user_id() OR v_email = (SELECT lower(u.email) FROM app_user u WHERE u.id = app_user_id()) OR (v_person IS NOT NULL AND first_aider_barred(p_match, v_person)) OR first_aider_out(p_school, v_person, v_email, m.starts_at)
     OR EXISTS (SELECT 1 FROM match_official x JOIN school_official k ON k.id = x.school_official_id WHERE x.match_id = p_match AND NOT x.withdrawn AND k.email = v_email) THEN
    RETURN QUERY SELECT 'cannot', NULL::uuid; RETURN;
  END IF;
  SELECT * INTO o FROM match_first_aider x WHERE x.match_id = p_match AND x.school_id = p_school AND x.taken_off_at IS NULL AND (x.email = v_email OR x.person_id = v_person)
   ORDER BY x.for_day = sa_date(m.starts_at) DESC, x.put_on_at LIMIT 1;
  IF o.for_day = sa_date(m.starts_at) THEN RETURN QUERY SELECT 'already_down', NULL::uuid; RETURN; END IF;
  IF (SELECT count(*) FROM match_first_aider x WHERE x.match_id = p_match AND x.school_id = p_school AND x.taken_off_at IS NULL AND x.id IS DISTINCT FROM o.id) >= 2 THEN
    RETURN QUERY SELECT 'two_down', NULL::uuid; RETURN;
  END IF;

  IF v_person IS NULL THEN
    -- Seen already for another match of this school's.
    SELECT x.* INTO c FROM match_first_aider x
     WHERE x.school_id = p_school AND x.email = v_email AND x.person_id IS NULL AND x.taken_off_how IS DISTINCT FROM 'safeguarding'
       AND x.cert_issued <= hrs.first_day AND x.cert_expires >= hrs.last_day ORDER BY x.cert_expires DESC LIMIT 1;
  END IF;
  IF (v_person IS NOT NULL AND NOT first_aid_certified(v_person, p_school, hrs.first_day, hrs.last_day)) OR (v_person IS NULL AND c.id IS NULL) THEN
    v_code := CASE WHEN v_ref IS NULL OR p_issued IS NULL OR p_expires IS NULL OR p_seen IS NOT TRUE THEN 'certificate_needed'
                   WHEN length(v_ref) NOT BETWEEN 3 AND 60 OR p_issued > sa_today() OR p_expires <= p_issued OR p_expires > p_issued + 1827 THEN 'certificate_dates'
                   WHEN p_expires < hrs.last_day OR p_issued > hrs.first_day THEN 'certificate_short' END;
    IF v_code IS NOT NULL THEN RETURN QUERY SELECT v_code, NULL::uuid; RETURN; END IF;
    c.cert_reference := v_ref; c.cert_issued := p_issued; c.cert_expires := p_expires;
    IF v_person IS NOT NULL THEN
      INSERT INTO adult_clearance (person_id, school_id, kind, reference, issued_on, expires_on) VALUES (v_person, p_school, 'first_aid', v_ref, p_issued, p_expires);
    END IF;
  END IF;

  IF o.id IS NOT NULL THEN UPDATE match_first_aider x SET taken_off_at = now(), taken_off_by = app_user_id(), taken_off_how = 'moved' WHERE x.id = o.id; END IF;
  INSERT INTO match_first_aider (match_id, school_id, full_name, email, person_id, for_day, put_on_by, cert_reference, cert_issued, cert_expires)
  VALUES (p_match, p_school, v_name, v_email, v_person, sa_date(m.starts_at), app_user_id(),
          CASE WHEN v_person IS NULL THEN c.cert_reference END, CASE WHEN v_person IS NULL THEN c.cert_issued END, CASE WHEN v_person IS NULL THEN c.cert_expires END) RETURNING id INTO v_id;
  PERFORM first_aid_send(ARRAY(SELECT d.person_id FROM dso_people_at(p_school) d WHERE d.person_id <> app_user_id()), p_school, v_id, NULL, 'A first-aider is down',
                         v_name || ' is down as first-aider for ' || first_aid_match_words(p_match, p_school) || '. You can take that person off under Safeguarding.', 'medium');
  PERFORM first_aid_log('put_on', ARRAY[v_id, p_match], ARRAY['line'], p_school);
  RETURN QUERY SELECT 'done', v_id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Say to the school that a match has nobody now, or one where it had two: to whoever puts one on, and on the day to whoever picks the side. */
CREATE OR REPLACE FUNCTION first_aider_gone(p_line uuid, p_why text) RETURNS void AS $$
DECLARE l match_first_aider%ROWTYPE; m match%ROWTYPE; hrs record; v_words text; v_keepers uuid[]; v_other text; v_title text;
BEGIN
  SELECT * INTO l FROM match_first_aider x WHERE x.id = p_line;
  SELECT * INTO m FROM match x WHERE x.id = l.match_id;
  SELECT * INTO hrs FROM first_aid_hours(m.id, now());
  IF m.status IN ('abandoned', 'postponed') OR hrs.closes <= now() THEN RETURN; END IF;
  v_words := first_aid_match_words(m.id, l.school_id);
  v_keepers := array_remove(first_aid_staff(l.school_id, NULL, NULL, ARRAY['directorofsport', 'sportsadmin']) || l.put_on_by, app_user_id());
  -- The school's other one, where he still can be.
  SELECT x.full_name INTO v_other FROM match_first_aider x
   WHERE x.match_id = m.id AND x.school_id = l.school_id AND x.id <> l.id AND x.taken_off_at IS NULL AND first_aider_stands(x.id) ORDER BY x.put_on_at LIMIT 1;
  v_title := CASE WHEN v_other IS NULL THEN 'No first-aider now' ELSE 'One first-aider now' END;
  v_words := CASE WHEN v_other IS NULL THEN ' No first-aider is down for ' || v_words ELSE ' ' || v_other || ' is still down as first-aider for ' || v_words END;
  PERFORM first_aid_send(v_keepers, l.school_id, l.id, NULL, v_title, p_why || v_words || CASE WHEN v_other IS NULL THEN ' now.' ELSE '.' END);
  IF sa_today() BETWEEN hrs.first_day AND hrs.last_day THEN
    PERFORM first_aid_send(ARRAY(SELECT x FROM unnest(first_aid_staff(l.school_id, CASE WHEN m.school_id = l.school_id THEN m.team_code ELSE m.away_team_code END, m.id, ARRAY['coach', 'teammanager'])) x
                                  WHERE x IS DISTINCT FROM app_user_id() AND NOT x = ANY (v_keepers)), l.school_id, l.id, NULL, v_title,
      p_why || v_words || '.' || CASE WHEN v_other IS NULL THEN ' If a boy is hurt, you record it on the match page, as now.' ELSE '' END);
  END IF;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Is anybody who is down for a match under way no longer able to be its first-aider, whatever the reason: the page taken
 * back, the officer gone, Injuries off, a certificate, a link, his account? The school and the side are told once, and never
 * which of the private ones it is. The server asks every few minutes; so do his own screen and the officer's answer.
 * → how many matches it told of
 */
DROP FUNCTION IF EXISTS first_aid_watch(uuid, uuid);
CREATE OR REPLACE FUNCTION first_aid_watch_for(p_match uuid, p_school uuid) RETURNS integer AS $$
DECLARE l match_first_aider%ROWTYPE; m match%ROWTYPE; v_off boolean; v_said text[] := '{}'; n integer := 0;
BEGIN
  FOR l IN SELECT x.* FROM match_first_aider x JOIN match y ON y.id = x.match_id CROSS JOIN LATERAL first_aid_hours(y.id, now()) h
            WHERE x.taken_off_at IS NULL AND (p_match IS NULL OR x.match_id = p_match) AND (p_school IS NULL OR x.school_id = p_school)
              AND y.status NOT IN ('abandoned', 'postponed') AND y.starts_at BETWEEN now() - interval '9 days' AND now() + interval '3 hours' AND now() >= h.opens AND now() < h.closes
              AND (x.gone_told_at IS NULL) = NOT first_aider_stands(x.id)
            ORDER BY x.put_on_at FOR UPDATE OF x SKIP LOCKED LOOP
    UPDATE match_first_aider x SET gone_told_at = CASE WHEN l.gone_told_at IS NULL THEN now() END WHERE x.id = l.id;
    CONTINUE WHEN l.gone_told_at IS NOT NULL;                              -- put right: the next time is a new one
    SELECT * INTO m FROM match y WHERE y.id = l.match_id;
    v_off := first_aid_sentence(l.school_id, m.starts_at, now()) IS NULL;
    CONTINUE WHEN v_off AND l.match_id::text || l.school_id = ANY (v_said);  -- both of a school's: said once
    PERFORM first_aider_gone(l.id, CASE WHEN v_off THEN 'First-aiders on SCRBRD are off at the school now.'
      WHEN l.for_day <> sa_date(m.starts_at) THEN l.full_name || ' was put down for another day, before this match was moved.'
      WHEN NOT first_aider_certified(l.id) THEN l.full_name || ' has no first-aid certificate on record that covers this match, so can''t be its first-aider.'
      ELSE l.full_name || ' can''t be first-aider for this match now.' END);
    v_said := v_said || (l.match_id::text || l.school_id); n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The server's own question, of every match under way, and all of it the application may ask: with nobody signed in, so that nobody is left out of the telling. */
CREATE OR REPLACE FUNCTION first_aid_watch() RETURNS integer AS $$
  SELECT CASE WHEN app_user_id() IS NULL AND NOT app_pad_scoped() THEN first_aid_watch_for(NULL, NULL) ELSE 0 END
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Taken off: by whoever may put one on, or did; by the safeguarding officer; or by himself, leaving. By her it is final at
 * that school for the season: he comes off every match he is down for there. → done | already | not_permitted
 */
CREATE OR REPLACE FUNCTION first_aider_take_off(p_line uuid) RETURNS text AS $$
DECLARE l match_first_aider%ROWTYPE; r record; v_how text;
BEGIN
  SELECT * INTO l FROM match_first_aider x WHERE x.id = p_line FOR UPDATE;
  v_how := CASE WHEN l.id IS NULL OR app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR app_is_platform_wide() THEN NULL
                WHEN l.person_id = app_user_id() THEN 'left'
                WHEN first_aid_dso(l.school_id) THEN 'safeguarding'
                WHEN first_aider_keeper(l.school_id) OR (l.put_on_by = app_user_id() AND person_live_at(app_user_id(), l.school_id, ARRAY['principal', 'directorofsport', 'sportsadmin'])) THEN 'school' END;
  IF v_how IS NULL THEN RETURN 'not_permitted'; END IF;
  IF l.taken_off_at IS NOT NULL THEN RETURN 'already'; END IF;
  UPDATE match_first_aider x SET taken_off_at = now(), taken_off_by = app_user_id(), taken_off_how = v_how WHERE x.id = l.id;
  PERFORM first_aider_gone(l.id, l.full_name || CASE v_how WHEN 'left' THEN ' has left.' WHEN 'safeguarding' THEN ' was taken off by the safeguarding officer.' ELSE ' was taken off.' END);
  PERFORM first_aid_log('take_off', ARRAY[l.id, l.match_id], ARRAY[v_how], l.school_id);
  IF v_how = 'safeguarding' THEN
    FOR r IN UPDATE match_first_aider x SET taken_off_at = now(), taken_off_by = app_user_id(), taken_off_how = v_how FROM match m
              WHERE m.id = x.match_id AND x.school_id = l.school_id AND x.taken_off_at IS NULL AND first_aider_out(x.school_id, x.person_id, x.email, m.starts_at) RETURNING x.id, x.match_id, x.full_name LOOP
      PERFORM first_aider_gone(r.id, r.full_name || ' was taken off by the safeguarding officer.');
      PERFORM first_aid_log('take_off', ARRAY[r.id, r.match_id], ARRAY[v_how], l.school_id);
    END LOOP;
  END IF;
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** She puts it right: he may be put on again. He goes back on nothing by it. → done | already | not_permitted */
CREATE OR REPLACE FUNCTION first_aider_put_right(p_line uuid) RETURNS text AS $$
DECLARE l match_first_aider%ROWTYPE;
BEGIN
  SELECT * INTO l FROM match_first_aider x WHERE x.id = p_line FOR UPDATE;
  IF l.id IS NULL OR l.taken_off_how IS DISTINCT FROM 'safeguarding' OR NOT first_aid_dso(l.school_id) OR l.person_id = app_user_id() THEN RETURN 'not_permitted'; END IF;
  IF l.put_right_at IS NOT NULL THEN RETURN 'already'; END IF;
  UPDATE match_first_aider x SET put_right_at = now(), put_right_by = app_user_id()
   WHERE x.school_id = l.school_id AND x.taken_off_how = 'safeguarding' AND x.put_right_at IS NULL AND (x.email = l.email OR x.person_id = l.person_id);
  PERFORM first_aid_send(array_remove(first_aid_staff(l.school_id, NULL, NULL, ARRAY['directorofsport', 'sportsadmin']), app_user_id()), l.school_id, l.id, NULL, 'A first-aider can be put on again',
                         'The safeguarding officer says ' || l.full_name || ' can be put on as first-aider again, and is down for no match until you do that.', 'medium');
  PERFORM first_aid_log('put_right', ARRAY[l.id], ARRAY['line'], l.school_id);
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** He signs in for the first time with the address the school wrote down, proved by his provider: his lines are his, and the certificate the keeper saw joins his record there. */
CREATE OR REPLACE FUNCTION first_aider_signs_in() RETURNS trigger AS $$
DECLARE l record;
BEGIN
  IF person_is_pupil(NEW.user_id) OR pupil_signin_child_account(NEW.user_id) THEN RETURN NULL; END IF;
  FOR l IN SELECT x.* FROM match_first_aider x WHERE x.email = lower(btrim(NEW.email_at_link)) AND x.person_id IS NULL AND x.taken_off_at IS NULL AND x.put_on_by <> NEW.user_id ORDER BY x.put_on_at FOR UPDATE LOOP
    UPDATE match_first_aider SET person_id = NEW.user_id WHERE id = l.id;
    -- Added to an account by its own holder, signed in: nobody files his own, so it stays on the line, which is asked too.
    CONTINUE WHEN l.cert_issued IS NULL OR app_user_id() IS NOT NULL;
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM adult_clearance c WHERE c.person_id = NEW.user_id AND c.school_id = l.school_id AND c.kind = 'first_aid' AND c.reference = l.cert_reference AND c.expires_on = l.cert_expires) THEN
        INSERT INTO adult_clearance (person_id, school_id, kind, reference, issued_on, expires_on, verified_by, verified_at)
        VALUES (NEW.user_id, l.school_id, 'first_aid', l.cert_reference, l.cert_issued, l.cert_expires, l.put_on_by, l.put_on_at);
      END IF;
      UPDATE match_first_aider SET cert_reference = NULL, cert_issued = NULL, cert_expires = NULL WHERE id = l.id;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'first-aid: a certificate stayed on its line (%)', SQLSTATE;   -- nobody is kept from signing in by it
    END;
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER first_aider_signs_in AFTER INSERT ON auth_identity FOR EACH ROW WHEN (NEW.email_at_link IS NOT NULL) EXECUTE FUNCTION first_aider_signs_in();

-- ── 8 · What each reads ────────────────────────────────────────────

/** The page, to the safeguarding officer who signs it and to whoever puts a first-aider on; NULL to anybody else. From October the next season's stands beside this one's. */
CREATE OR REPLACE FUNCTION first_aid_page(p_school uuid) RETURNS jsonb AS $$
  SELECT jsonb_build_object('version', first_aid_page_version(), 'maySign', w.dso, 'hasDso', EXISTS (SELECT 1 FROM dso_people_at(p_school)),
      'on', coalesce(feature_enabled('injuries', p_school, NULL::uuid), false),
      'seasons', (SELECT jsonb_agg(jsonb_build_object('season', y.season, 'answer', CASE WHEN r.id IS NULL THEN NULL WHEN r.agreed THEN 'agreed' ELSE 'refused' END,
                         'sentence', r.body, 'by', (SELECT u.name FROM app_user u WHERE u.id = r.signed_by), 'at', r.signed_at) ORDER BY y.season)
                    FROM (SELECT school_season_of(now()) AS season UNION SELECT school_season_of(now() + interval '92 days')) y
                    LEFT JOIN safeguarding_register r ON r.school_id = p_school AND r.kind = 'first_aider_page' AND r.season = y.season AND r.version = first_aid_page_version() AND r.withdrawn_at IS NULL),
      -- Whom she has taken off and not put right, to her alone.
      'out', CASE WHEN w.dso THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'at', x.taken_off_at) ORDER BY x.taken_off_at DESC), '[]')
                 FROM (SELECT DISTINCT ON (y.email) y.id, y.full_name, y.taken_off_at FROM match_first_aider y WHERE y.school_id = p_school AND y.taken_off_how = 'safeguarding' AND y.put_right_at IS NULL
                          AND first_aider_out(y.school_id, y.person_id, y.email, now()) ORDER BY y.email, y.taken_off_at DESC) x) END,
      'down', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.full_name, 'match', first_aid_match_words(m.id, l.school_id), 'startsAt', m.starts_at,
                      'by', (SELECT u.name FROM app_user u WHERE u.id = l.put_on_by)) ORDER BY m.starts_at, l.id), '[]')
                 FROM match_first_aider l JOIN match m ON m.id = l.match_id CROSS JOIN LATERAL first_aid_hours(m.id, now()) h
                WHERE l.school_id = p_school AND l.taken_off_at IS NULL AND h.closes > now() AND m.status NOT IN ('abandoned')))
    FROM (SELECT first_aid_dso(p_school) AS dso, first_aider_keeper(p_school) AS keeper) w WHERE w.dso OR w.keeper
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Her answer for one season: yes with the school's sentence, or no, which also takes a yes back, at once. → done | not_permitted | page_changed | season_invalid | sentence_required */
CREATE OR REPLACE FUNCTION first_aid_page_answer(p_school uuid, p_season text, p_version integer, p_agree boolean, p_sentence text) RETURNS text AS $$
DECLARE v_words text := btrim(regexp_replace(coalesce(p_sentence, ''), '\s+', ' ', 'g')); v_id uuid;
BEGIN
  IF NOT first_aid_dso(p_school) THEN RETURN 'not_permitted'; END IF;
  IF p_version IS DISTINCT FROM first_aid_page_version() OR p_agree IS NULL THEN RETURN 'page_changed'; END IF;
  IF p_season IS NULL OR p_season NOT IN (school_season_of(now()), school_season_of(now() + interval '92 days')) THEN RETURN 'season_invalid'; END IF;
  IF p_agree AND length(v_words) NOT BETWEEN 10 AND 300 THEN RETURN 'sentence_required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('first_aid_page:' || p_school, 0));
  UPDATE safeguarding_register SET withdrawn_at = now(), withdrawn_by = app_user_id() WHERE school_id = p_school AND kind = 'first_aider_page' AND season = p_season AND withdrawn_at IS NULL;
  INSERT INTO safeguarding_register (school_id, kind, season, version, agreed, body, signed_by)
  VALUES (p_school, 'first_aider_page', p_season, p_version, p_agree, CASE WHEN p_agree THEN v_words END, app_user_id()) RETURNING id INTO v_id;
  PERFORM first_aid_send(array_remove(first_aid_staff(p_school, NULL, NULL, ARRAY['directorofsport', 'sportsadmin']), app_user_id()), p_school, v_id, NULL,
    CASE WHEN p_agree THEN 'First-aiders: agreed' ELSE 'First-aiders: not agreed' END,
    CASE WHEN p_agree THEN 'The safeguarding officer has agreed to first-aiders on SCRBRD for ' || p_season || '. You can put one on a match.'
         ELSE 'The safeguarding officer has not agreed to first-aiders on SCRBRD for ' || p_season || ', so nobody can be put on, and anybody already down can''t open the screen.' END, 'medium');
  PERFORM first_aid_watch_for(NULL, p_school);                                 -- a match under way has nobody now: the side is told
  PERFORM first_aid_log('page', ARRAY[v_id], ARRAY[CASE WHEN p_agree THEN 'agreed' ELSE 'not_agreed' END, p_season], p_school);
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The "First-aider" part of "People at this match": one entry for each school in it whose keeper is reading. NULL to anybody else. */
CREATE OR REPLACE FUNCTION first_aiders_sheet(p_match uuid) RETURNS jsonb AS $$
  SELECT jsonb_agg(jsonb_build_object('schoolId', e.id, 'school', (SELECT s.name FROM school s WHERE s.id = e.id), 'over', m.status IN ('complete', 'abandoned', 'postponed') OR h.closes <= now(),
      'lastDay', h.last_day,
      'page', CASE WHEN NOT coalesce(feature_enabled('injuries', e.id, NULL::uuid), false) THEN 'injuries_off' WHEN NOT EXISTS (SELECT 1 FROM dso_people_at(e.id)) THEN 'no_dso'
                   WHEN first_aid_sentence(e.id, m.starts_at, now()) IS NOT NULL THEN 'agreed'
                   WHEN EXISTS (SELECT 1 FROM safeguarding_register r WHERE r.school_id = e.id AND r.kind = 'first_aider_page' AND r.season = school_season_of(m.starts_at) AND r.version = first_aid_page_version() AND r.withdrawn_at IS NULL) THEN 'refused'
                   ELSE 'waiting' END,
      'down', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.full_name, 'email', l.email, 'signedIn', l.person_id IS NOT NULL, 'moved', l.for_day <> sa_date(m.starts_at),
                      'certified', first_aider_certified(l.id), 'usable', l.person_id IS NULL OR NOT first_aider_barred(m.id, l.person_id),
                      'expires', coalesce(l.cert_expires, (SELECT max(c.expires_on) FROM adult_clearance c WHERE c.person_id = l.person_id AND c.school_id = e.id AND c.kind = 'first_aid' AND c.revoked_at IS NULL AND c.verified_by <> c.person_id)),
                      'seenBy', (SELECT u.name FROM app_user u WHERE u.id = CASE WHEN l.cert_expires IS NOT NULL THEN l.put_on_by ELSE
                                   (SELECT c.verified_by FROM adult_clearance c WHERE c.person_id = l.person_id AND c.school_id = e.id AND c.kind = 'first_aid' AND c.revoked_at IS NULL AND c.verified_by <> c.person_id ORDER BY c.expires_on DESC LIMIT 1) END)) ORDER BY l.put_on_at, l.id), '[]')
                 FROM match_first_aider l WHERE l.match_id = m.id AND l.school_id = e.id AND l.taken_off_at IS NULL)) ORDER BY e.n)
    FROM match m CROSS JOIN LATERAL (VALUES (m.school_id, 1), (m.away_school_id, 2)) e(id, n) CROSS JOIN LATERAL first_aid_hours(m.id, now()) h
   WHERE m.id = p_match AND e.id IS NOT NULL AND (e.n = 1 OR e.id <> m.school_id) AND first_aider_keeper(e.id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What the reader himself is down for: the match, its hours, and whether his screen opens now. Nobody's name. */
CREATE OR REPLACE FUNCTION my_first_aid() RETURNS TABLE (id uuid, match_id uuid, school text, sides text, starts_at timestamptz, ground text, opens_at timestamptz, closes_at timestamptz, understood boolean, state text) AS $$
  SELECT l.id, m.id, (SELECT s.name FROM school s WHERE s.id = l.school_id), coalesce(fixture_side_label(m.school_id, m.team_code), 'A side') || ' v ' || m.opponent, m.starts_at, g.name, h.opens, h.closes, l.understood_at IS NOT NULL,
         CASE WHEN h.closes <= now() THEN 'ended' WHEN l.taken_off_at IS NOT NULL OR m.status IN ('abandoned', 'postponed') OR l.for_day <> sa_date(m.starts_at) THEN 'off'
              WHEN NOT first_aider_certified(l.id) THEN 'certificate'
              WHEN first_aid_sentence(l.school_id, m.starts_at, now()) IS NULL OR first_aider_barred(m.id, l.person_id) THEN 'off'
              WHEN h.opens > now() THEN 'before' ELSE 'open' END
    FROM match_first_aider l JOIN match m ON m.id = l.match_id LEFT JOIN ground g ON g.id = m.ground_id CROSS JOIN LATERAL first_aid_hours(m.id, now()) h
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND l.person_id = app_user_id()
     AND h.closes > now() - interval '12 hours' AND (l.taken_off_at IS NULL OR (l.taken_off_how <> 'moved' AND l.taken_off_at > now() - interval '12 hours'))
   ORDER BY m.starts_at, l.put_on_at
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** "Record what you see and do …": read, and the time kept. */
CREATE OR REPLACE FUNCTION first_aid_understood(p_line uuid) RETURNS boolean AS $$
DECLARE l match_first_aider%ROWTYPE;
BEGIN
  IF app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL THEN RETURN false; END IF;
  UPDATE match_first_aider x SET understood_at = now() WHERE x.id = p_line AND x.person_id = app_user_id() AND x.taken_off_at IS NULL AND x.understood_at IS NULL RETURNING * INTO l;
  IF l.id IS NOT NULL THEN PERFORM first_aid_log('understood', ARRAY[l.id, l.match_id], ARRAY['line'], l.school_id); END IF;
  RETURN EXISTS (SELECT 1 FROM match_first_aider x WHERE x.id = p_line AND x.person_id = app_user_id() AND x.taken_off_at IS NULL AND x.understood_at IS NOT NULL);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * His screen: the names on both sheets, as they are and with the batting number, who came off hurt of his school's, and what has been tapped about them. NULL
 * outside his hours, or once he is not one, whatever the reason. Before he has said "I understand", nobody's name.
 * Opened on a certificate that no longer covers the match, the keeper and the coach are told, once.
 */
CREATE OR REPLACE FUNCTION first_aid_sheet(p_match uuid) RETURNS jsonb AS $$
DECLARE l match_first_aider%ROWTYPE; m match%ROWTYPE; hrs record;
BEGIN
  SELECT * INTO l FROM match_first_aider x WHERE x.id = first_aider_at(p_match, now(), false);
  IF l.id IS NULL THEN
    SELECT x.* INTO l FROM match_first_aider x JOIN match y ON y.id = x.match_id
     WHERE x.match_id = p_match AND x.person_id = app_user_id() AND x.taken_off_at IS NULL AND x.for_day = sa_date(y.starts_at) AND x.gone_told_at IS NULL
       AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND NOT first_aider_certified(x.id) FOR UPDATE OF x;
    IF l.id IS NOT NULL THEN
      UPDATE match_first_aider x SET gone_told_at = now() WHERE x.id = l.id;
      PERFORM first_aider_gone(l.id, l.full_name || ' has no first-aid certificate on record that covers this match, so can''t be its first-aider.');
    ELSIF EXISTS (SELECT 1 FROM match_first_aider x WHERE x.match_id = p_match AND x.person_id = app_user_id() AND x.taken_off_at IS NULL) AND NOT app_pad_scoped() AND app_support_access_id() IS NULL THEN
      PERFORM first_aid_watch_for(p_match, NULL);
    END IF;
    RETURN NULL;
  END IF;
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  SELECT * INTO hrs FROM first_aid_hours(p_match, now());
  IF l.understood_at IS NULL THEN RETURN jsonb_build_object('lineId', l.id, 'understood', false, 'closesAt', hrs.closes); END IF;
  IF NOT EXISTS (SELECT 1 FROM access_log a WHERE a.person_id = app_user_id() AND a.occurred_at > now() - interval '1 hour' AND a.resource = 'first_aid.sheet' AND l.id = ANY (a.record_ids)) THEN
    PERFORM first_aid_log('sheet', ARRAY[l.id, p_match], ARRAY['names'], l.school_id);
  END IF;
  RETURN (
    WITH e AS (SELECT x.side, x.school, x.team, x.label, x.school = l.school_id AS mine FROM (VALUES
                 ('home', m.school_id, m.team_code, coalesce(fixture_side_label(m.school_id, m.team_code), 'Home side')),
                 ('away', m.away_school_id, m.away_team_code, m.opponent)) x(side, school, team, label))
    SELECT jsonb_build_object('lineId', l.id, 'understood', true, 'closesAt', hrs.closes, 'sentence', first_aid_sentence(l.school_id, m.starts_at, now()),
      'sides', (SELECT jsonb_agg(jsonb_build_object('side', e.side, 'label', e.label, 'mine', coalesce(e.mine, false), 'coach', first_aid_coach(e.school, e.team, m.id),
                  'boys', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.player_id, 'name', p.full_name, 'no', q.batting_no) ORDER BY q.twelfth, q.batting_no NULLS LAST, p.full_name, q.player_id), '[]')
                             FROM match_squad q JOIN player p ON p.id = q.player_id AND p.school_id = e.school WHERE q.match_id = m.id AND q.side = e.side AND NOT q.withdrawn)) ORDER BY e.mine DESC NULLS LAST, e.side DESC) FROM e),
      'hurt', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'playerId', h.player_id, 'offAt', h.off_at, 'backAt', h.back_at, 'parentsTold', cardinality(hurt_off_parents(h.player_id)) > 0, 'held', hurt_off_held(h.id),
                  'steps', (SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'at', s.at, 'mayUndo', s.said_by = app_user_id() AND sa_date(s.at) = sa_today() AND NOT (s.id = h.id AND hurt_off_held(h.id))) ORDER BY s.at, s.received_at)
                              FROM hurt_off_step s WHERE s.hurt_id = h.id AND s.undone_at IS NULL)) ORDER BY h.off_at, h.id), '[]')
                 FROM hurt_off h WHERE h.match_id = m.id AND h.school_id = l.school_id AND h.ended_at IS NULL)));
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; t text; r text; p record;
  app constant text[] := ARRAY['first_aid_page(uuid)', 'first_aid_page_answer(uuid,text,integer,boolean,text)', 'first_aiders_sheet(uuid)',
    'first_aider_put_on(uuid,uuid,text,text,boolean,text,date,date,boolean)', 'first_aider_take_off(uuid)', 'my_first_aid()', 'first_aid_understood(uuid)', 'first_aid_sheet(uuid)',
    'first_aid_say(uuid,uuid,uuid,text,bigint)', 'first_aid_take_back(uuid,bigint)', 'hurt_off_steps(uuid)', 'hurt_off_past(uuid)', 'first_aider_put_right(uuid)', 'first_aid_watch()'];
  own constant text[] := ARRAY['first_aid_sentence(uuid,timestamptz,timestamptz)', 'first_aid_dso(uuid)', 'first_aid_staff(uuid,text,uuid,text[])', 'first_aider_keeper(uuid)',
    'first_aid_coach(uuid,text,uuid)', 'first_aid_hours(uuid,timestamptz)', 'first_aider_barred(uuid,uuid)', 'first_aid_certified(uuid,uuid,date,date)', 'first_aider_certified(uuid)',
    'first_aider_at(uuid,timestamptz,boolean)', 'first_aid_send(uuid[],uuid,uuid,uuid,text,text,text)', 'first_aid_head_told(uuid)', 'first_aid_tell(uuid)',
    'first_aid_untell(uuid,uuid[],uuid[],uuid[],text,text)', 'hurt_off_kept()', 'first_aid_log(text,uuid[],text[],uuid)', 'first_aid_match_words(uuid,uuid)', 'first_aider_gone(uuid,text)', 'first_aid_watch_for(uuid,uuid)', 'first_aider_signs_in()',
    'first_aider_out(uuid,uuid,text,timestamptz)', 'first_aider_stands(uuid)', 'first_aid_when(timestamptz)', 'first_aid_late(timestamptz)', 'hurt_off_over(uuid,uuid)', 'hurt_off_held(uuid)'];
BEGIN
  FOREACH f IN ARRAY app || own || ARRAY['first_aid_page_version()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    IF f = ANY (app) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT (p.prosecdef OR f = 'first_aid_page_version()') OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee <> p.proowner AND NOT (f = ANY (app) AND a.grantee = 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/239: % is not a pinned definer with the rights it should have', f;
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['safeguarding_register', 'match_first_aider', 'hurt_off_step'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, scrbrd_app', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON %I FROM %I', t, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_policy x WHERE x.polrelid = t::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = t::regclass AND a.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/239: % is reachable by somebody other than its owner', t;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
