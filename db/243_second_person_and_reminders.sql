-- ══════════════════════════════════════════════════════════════════
--  243 · The principal as the second person, and a first-aider reminded
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 26 Dec 2026.
--
-- 1 · JOINING TWO RECORDS (db/236, docs/design/JOINING_TWO_RECORDS.md Q2). "The
--     principal may be the second person, at a school with only one office person."
--     Two different people, always; his identity number, always. While exactly one
--     person holds the office's job at the school today, its principal may decide a
--     join that person asked for, or confirm an undo that person asked for:
--     worked out at the moment of the tap from who holds the job, never from a flag.
--     With two in the office, or none, he is refused, in words of their own. He asks
--     for nothing and sorts nothing. He reads the request that waits for him and the
--     two records in it, and no other: player_born_office() is not touched, so no
--     number, no list and no other screen of the office opens to him.
--   + player_join_seconds(), player_join_second_of(), player_join_first(),
--     player_join_second(), player_join_head(), player_join_asks_me()
--   ~ player_join_decide(), player_join_undo(), player_join_holds(), player_joins(),
--     and identity_number_holds() (db/232), for the two records of that request
--   + ask_joins(): SCRBRD asks whoever is the second person (db/238), the same day
--     and every third day after. ~ ask_stage(), ask_open(), ask_words()
--
-- 2 · A FIRST-AIDER REMINDED (db/239, docs/design/FIRST_AIDER.md §7). "Yes, by email
--     the day before and that morning, once the mail account exists." The match, the
--     ground, the time, who to report to and the way in; never a child, nothing
--     medical. Worked out from the match and the line as they stand: moved, called
--     off, taken off or not certified any more, and there is nothing to send. A time
--     or a ground changed since is told again.
--     06:00 to 21:00, before the start. Safe to ask twice, and after a sleep.
--     By email when the server says email is on (email_delivery_switch, db/214) and
--     the address has not come back; else a notice inside SCRBRD where there is an
--     account; else whoever put them on is asked to tell them. An email refused for
--     its address is final; one the whole service did not take is tried three times.
--     Either way whoever put them on is told that SCRBRD could not email them.
--   + first_aid_reminder       closed: row security, no policy, no privilege
--   + first_aid_came_back(), first_aid_way(), first_aid_reminder_words(), first_aid_reminders_due(),
--     first_aid_remind_at(), first_aid_email_next_at(), first_aid_reminder_put()
--   + first_aid_remind(), first_aid_email_next(), first_aid_email_settle(),
--     first_aid_email_failed()  the server's, refused to anybody signed in
--   + first_aiders_reminded()  to whoever puts a first-aider on
--   + first_aid_notice_is_mine(), and one policy: a first-aider reads that notice
--
-- No capability or role changes, and nothing is written when this is pasted.
--
-- ANY LATER FILE that edits ask_stage(), ask_open() or ask_words() starts from the
-- bodies this one leaves, not db/240's or db/242's (it is written against db/242's).
--
-- TO PASTE: after db/242, with no match live (it holds notification for a moment to add
-- its policy), as the schema owner, as ONE TRANSACTION, all of it or none:
-- psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor with the whole file in one run.
-- Safe to paste twice. After it, db/232, db/236, db/238 and db/240 are not to be pasted again.
-- Its proof is db/99 §223.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('player_join_undo(uuid,text)') IS NULL OR to_regprocedure('ask_age_groups(uuid)') IS NULL
     OR to_regprocedure('first_aider_stands(uuid)') IS NULL OR to_regprocedure('email_address_hash(text)') IS NULL OR to_regprocedure('ask_side_coach()') IS NULL THEN
    RAISE EXCEPTION 'db/243 needs the files up to db/242: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player_join'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/243: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · Who the second person may be ───────────────────────────────

/** Whoever holds the office's job at the school today, a support hour apart (it can decide nothing); and, while exactly one person does, its principal, who is not that person. */
CREATE OR REPLACE FUNCTION player_join_seconds(p_school uuid) RETURNS TABLE (person_id uuid, role text) AS $$
  WITH office AS MATERIALIZED (SELECT f.person_id FROM ask_first(p_school, ARRAY['schooladmin'], NULL) f WHERE f.role = 'schooladmin'
                                   AND EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = f.person_id AND a.school_id = p_school AND a.role = 'schooladmin' AND a.active AND a.expires_at IS NULL
                                                  AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())))
  SELECT o.person_id, 'office'::text FROM office o
  UNION ALL
  SELECT f.person_id, 'principal' FROM ask_first(p_school, ARRAY['principal'], NULL) f
   WHERE f.role = 'principal' AND (SELECT count(*) FROM office) = 1 AND f.person_id NOT IN (SELECT o.person_id FROM office o)
$$ LANGUAGE sql STABLE ROWS 3 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Of those, whoever may be the second to `p_first` about these two records: not the same person, nor family of the boy (player_born_own_child()'s rule, db/173); and the principal only to the one person of the office. */
CREATE OR REPLACE FUNCTION player_join_second_of(p_school uuid, p_first uuid, p_kept uuid, p_joined uuid) RETURNS TABLE (person_id uuid, role text) AS $$
  SELECT s.person_id, s.role FROM player_join_seconds(p_school) s
   WHERE s.person_id IS DISTINCT FROM p_first AND (s.role = 'office' OR EXISTS (SELECT 1 FROM player_join_seconds(p_school) o WHERE o.person_id = p_first AND o.role = 'office')) AND NOT EXISTS (
    SELECT 1 FROM role_assignment a JOIN assignment_subject g ON g.assignment_id = a.id
     WHERE a.person_id = s.person_id AND a.role = 'guardian' AND g.player_id IN (p_kept, p_joined)
       AND g.relationship IS DISTINCT FROM 'self' AND a.active AND g.verification_state IN ('pending', 'verified')
       AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
$$ LANGUAGE sql STABLE ROWS 3 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who asked for what waits for a second person; NULL when nothing does. */
CREATE OR REPLACE FUNCTION player_join_first(j player_join) RETURNS uuid AS $$
  SELECT CASE WHEN j.state = 'asked' AND j.asked_at > now() - interval '14 days' THEN j.asked_by WHEN j.state IN ('joined', 'suspended') THEN j.undo_by END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is the reader the principal who is the second person here, at this moment? `p_first`: to what this person asked; of his own asking he is told so further on. */
CREATE OR REPLACE FUNCTION player_join_second(p_school uuid, p_first uuid DEFAULT NULL) RETURNS boolean AS $$
  SELECT coalesce(pupil_claim_office(p_school) AND NOT app_is_platform_wide()
     AND EXISTS (SELECT 1 FROM player_join_seconds(p_school) s WHERE s.person_id = app_user_id() AND s.role = 'principal')
     AND (p_first IS NULL OR p_first = app_user_id() OR EXISTS (SELECT 1 FROM player_join_seconds(p_school) o WHERE o.person_id = p_first AND o.role = 'office')), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is the reader a principal of the school and not of its office, whether or not he may be the second? He is told why not. */
CREATE OR REPLACE FUNCTION player_join_head(p_school uuid) RETURNS boolean AS $$
  SELECT coalesce(pupil_claim_office(p_school) AND NOT app_is_platform_wide() AND NOT player_born_office(p_school)
     AND person_live_at(app_user_id(), p_school, ARRAY['principal']), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is a request to join these two waiting for the reader, the principal? Until it is answered, and never after. */
CREATE OR REPLACE FUNCTION player_join_asks_me(p_kept uuid, p_joined uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM player_join j CROSS JOIN LATERAL player_join_second_of(j.school_id, j.asked_by, j.kept_id, j.joined_id) s
                  WHERE j.kept_id = p_kept AND j.joined_id = p_joined AND j.state = 'asked' AND player_join_first(j) IS NOT NULL
                    AND s.person_id = app_user_id() AND s.role = 'principal' AND player_join_second(j.school_id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** SCRBRD asks the second person, of the office or the principal: player_join_second_of() is never both. No child is named. */
CREATE OR REPLACE FUNCTION ask_joins(p_me uuid) RETURNS SETOF ask_row AS $$
  WITH w AS (SELECT j.id, j.school_id, j.kept_id, j.joined_id, j.state, j.asked_at, player_join_first(j) AS first_id
               FROM player_join j WHERE j.state IN ('asked', 'joined', 'suspended') AND player_join_first(j) IS NOT NULL AND j.school_id IN (SELECT ask_schools(p_me)))
  SELECT CASE WHEN w.state = 'asked' THEN 'join_decide' ELSE 'join_undo' END, w.id, s.person_id, w.school_id, NULL::uuid,
         CASE WHEN w.state = 'asked' THEN w.asked_at ELSE (SELECT max(e.at) FROM player_join_event e WHERE e.join_id = w.id AND e.what = 'undo_asked') END,
         CASE WHEN w.state = 'asked' THEN sa_date(w.asked_at) + 13 END, s.role, NULL::integer
    FROM w CROSS JOIN LATERAL player_join_second_of(w.school_id, w.first_id, w.kept_id, w.joined_id) s
$$ LANGUAGE sql STABLE ROWS 5 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 2 · The bodies that ask, each as it stands ─────────────────────
-- fn; the md5 of the body this was written against and of the body it leaves,
-- white space and lines of comment left out of both; and pairs of old and new words.
CREATE OR REPLACE FUNCTION pg_temp._v243_fold(t text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(regexp_replace(t, '^\s*--.*$', '', 'gn')), '\s+', ' ', 'g')) $$ LANGUAGE sql IMMUTABLE;
DROP TABLE IF EXISTS pg_temp._v243_edit;
CREATE TEMP TABLE _v243_edit (n serial, fn text, was text, mine text, old text, new text);
INSERT INTO _v243_edit (fn, was, mine, old, new) VALUES
  ('player_join_decide(uuid,text,bytea,bytea,text,boolean,boolean)', 'af72e18fa0ac1a5915cae04b86299085', 'a6c00b202c5ccbab02711dc0c3addadd',
   'IF j.id IS NULL OR NOT coalesce(player_born_office(j.school_id), false) THEN', 'IF j.id IS NULL OR NOT (coalesce(player_born_office(j.school_id), false) OR player_join_head(j.school_id)) THEN'),
  ('player_join_decide(uuid,text,bytea,bytea,text,boolean,boolean)', 'af72e18fa0ac1a5915cae04b86299085', 'a6c00b202c5ccbab02711dc0c3addadd',
   $o$IF NOT player_join_may_decide(j.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::jsonb; RETURN; END IF;$o$,
   $o$IF NOT (player_join_may_decide(j.school_id) OR player_join_second(j.school_id, j.asked_by)) THEN RETURN QUERY SELECT false, CASE WHEN player_join_head(j.school_id) THEN 'office_decides' ELSE 'not_permitted' END, NULL::jsonb; RETURN; END IF;$o$),
  -- The log says when it was the principal.
  ('player_join_decide(uuid,text,bytea,bytea,text,boolean,boolean)', 'af72e18fa0ac1a5915cae04b86299085', 'a6c00b202c5ccbab02711dc0c3addadd',
   $o$PERFORM player_join_say(j.id, 'decided');$o$, $o$PERFORM player_join_say(j.id, 'decided', CASE WHEN NOT coalesce(player_born_office(j.school_id), false) THEN 'principal' END);$o$),
  -- A reason asks, and is the office's. The yes to somebody else's asking, and "leave them joined", are the second person's.
  ('player_join_undo(uuid,text)', '51d73e18e2c42b2dc0964915bd2aea32', '3a0618364fb91e977b777871207c8abf',
   $o$IF j.id IS NULL OR NOT player_join_may_decide(j.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text, false; RETURN; END IF;$o$,
   $o$IF j.id IS NULL OR NOT (player_join_may_decide(j.school_id) OR ((p_why IS NULL OR p_why = 'leave') AND player_join_second(j.school_id, j.undo_by))) THEN
    RETURN QUERY SELECT false, CASE WHEN j.id IS NOT NULL AND (p_why IS NULL OR p_why = 'leave') AND player_join_head(j.school_id) THEN 'office_decides' ELSE 'not_permitted' END, false; RETURN; END IF;$o$),
  ('player_join_holds(uuid,uuid)', '22b50b3742c7a06717585a1bec0811f1', '0dc11d0c586bc5de1b0badcaef0f3083',
   'IF NOT coalesce(player_born_office(v_school), false) OR NOT EXISTS', 'IF NOT (coalesce(player_born_office(v_school), false) OR player_join_asks_me(p_kept, p_joined)) OR NOT EXISTS'),
  ('player_join_holds(uuid,uuid)', '22b50b3742c7a06717585a1bec0811f1', '0dc11d0c586bc5de1b0badcaef0f3083',
   $o$'parentForm', player_linked(p_kept),$o$,
   $o$'parentForm', player_linked(p_kept), 'second', coalesce((SELECT min(s.role) FROM player_join_second_of(v_school, coalesce((SELECT j.asked_by FROM player_join j WHERE j.id = v_id), app_user_id()), p_kept, p_joined) s), 'nobody'),$o$),
  ('identity_number_holds(uuid)', '0fe6191712cf58daa27fc701bcd33f42', '17419df93c0c5aee0d2d2c4edffb5836',
   'AND player_born_office(p.school_id)', $o$AND (player_born_office(p.school_id)
      OR EXISTS (SELECT 1 FROM player_join j WHERE j.state = 'asked' AND p.id IN (j.kept_id, j.joined_id) AND player_join_asks_me(j.kept_id, j.joined_id)))$o$),
  ('player_joins(uuid)', '06832ae08549c6cdc6845829b9dbc7ca', '372761abb7a13dfba90dd6002a52c998',
   'WITH j AS (SELECT * FROM player_join x WHERE x.school_id = p_school AND player_born_office(p_school)',
   'WITH j AS (SELECT x.*, player_join_first(x) AS first_id FROM player_join x WHERE x.school_id = p_school
                AND (player_born_office(p_school) OR (player_join_second(p_school) AND player_join_first(x) IS NOT NULL
                       AND app_user_id() IN (SELECT s.person_id FROM player_join_second_of(p_school, player_join_first(x), x.kept_id, x.joined_id) s)))'),
  ('player_joins(uuid)', '06832ae08549c6cdc6845829b9dbc7ca', '372761abb7a13dfba90dd6002a52c998',
   $o$'mayDecide', player_join_may_decide(p_school) AND NOT$o$,
   $o$'second', CASE WHEN j.state <> 'undone' THEN coalesce((SELECT min(s.role) FROM player_join_second_of(p_school, coalesce(j.first_id, app_user_id()), j.kept_id, j.joined_id) s), 'nobody') END,
      'mayDecide', (player_join_may_decide(p_school) OR player_join_second(p_school)) AND NOT$o$),
  ('ask_stage(text,timestamptz,date,timestamptz)', 'b1c5d53a2a74201da1dcf9396df66089', '0570560ab5e808c0ed20390ca6b5755b',
   'WHEN p_kind = ''review'' THEN', 'WHEN p_kind IN (''review'', ''join_decide'', ''join_undo'') THEN'),
  ('ask_open(timestamptz,uuid)', 'f23164a34e370cd18002f4269ec8b93a', 'fa1ad4f2cc4ccbb9749d9db82e51b22c',
   'UNION ALL SELECT * FROM ask_records(p_me)', 'UNION ALL SELECT * FROM ask_records(p_me) UNION ALL SELECT * FROM ask_joins(p_me)'),
  ('ask_words(text,text,integer,date,timestamptz,text)', '5a3f166c5359b834fa8c3bdb20d1df75', '96fd4b3b9c251ad4efd3deb7a0d4b477',
   '    (''number_gone'', CASE WHEN one',
$w$    ('join_decide', CASE WHEN one THEN 'Two records may be one boy' ELSE 'Records that may be one boy' END,
      CASE WHEN one THEN 'One request' ELSE p_n || ' requests' END || ' at ' || p_school || ' to join two records of one boy ' || CASE WHEN one THEN 'waits' ELSE 'wait' END || ' for a second person to decide by ' || on_day
        || '. Have his identity document in your hand, then open it on Today.' || CASE WHEN p_why = 'principal' THEN ' You are asked because one person holds the office''s job at ' || p_school || ' on SCRBRD, and it takes two.' ELSE '' END),
    ('join_undo', CASE WHEN one THEN 'A join of two records is to be undone' ELSE 'Joins of two records are to be undone' END,
      'The office at ' || p_school || ' asked to undo ' || CASE WHEN one THEN 'a join' ELSE p_n || ' joins' END || ' of two records, and a second person must say yes or no. Open it on Today.'
        || CASE WHEN p_why = 'principal' THEN ' You are asked because one person holds the office''s job at ' || p_school || ' on SCRBRD, and it takes two.' ELSE '' END),
$w$ || '    (''number_gone'', CASE WHEN one');
DO $bodies$
DECLARE f record; e record; v_src text; v_def text;
BEGIN
  FOR f IN SELECT x.fn, x.was, x.mine FROM _v243_edit x GROUP BY 1, 2, 3 ORDER BY min(x.n) LOOP
    SELECT p.prosrc, pg_get_functiondef(p.oid) INTO STRICT v_src, v_def FROM pg_proc p WHERE p.oid = f.fn::regprocedure;
    CONTINUE WHEN pg_temp._v243_fold(v_src) = f.mine;   -- a second paste
    IF pg_temp._v243_fold(v_src) <> f.was THEN RAISE EXCEPTION 'db/243: % is neither the body before this file nor this file''s (%); read what changed it before pasting', f.fn, pg_temp._v243_fold(v_src); END IF;
    FOR e IN SELECT * FROM _v243_edit x WHERE x.fn = f.fn ORDER BY x.n LOOP
      IF length(v_def) - length(replace(v_def, e.old, '')) <> length(e.old) THEN RAISE EXCEPTION 'db/243: an edit of % does not fit once: %', f.fn, e.old; END IF;
      v_def := replace(v_def, e.old, e.new);
    END LOOP;
    EXECUTE v_def;
    SELECT p.prosrc INTO STRICT v_src FROM pg_proc p WHERE p.oid = f.fn::regprocedure;
    IF pg_temp._v243_fold(v_src) <> f.mine THEN RAISE EXCEPTION 'db/243: % is not this file''s body (%)', f.fn, pg_temp._v243_fold(v_src); END IF;
  END LOOP;
END $bodies$;
DROP TABLE _v243_edit;
DROP FUNCTION pg_temp._v243_fold(text);

-- ── 3 · A first-aider reminded ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS first_aid_reminder (
  n            bigint GENERATED ALWAYS AS IDENTITY,
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  line_id      uuid NOT NULL REFERENCES match_first_aider(id) ON DELETE CASCADE,
  slot         text NOT NULL CHECK (slot IN ('before', 'day')),
  starts_at    timestamptz NOT NULL,                        -- what was said: a time or a ground changed since is told again
  ground_id    uuid,
  way          text NOT NULL CHECK (way IN ('email', 'notice', 'keeper')),
  -- An email's: `again`, certainly not sent, by nobody's fault, and due again; `gave_up`, that three times over; `refused`, for its address, and final.
  state        text NOT NULL DEFAULT 'told' CHECK (state IN ('told', 'again', 'gave_up', 'refused', 'came_back')),
  tries        smallint NOT NULL DEFAULT 1,
  address_hash bytea,                                       -- an email's, never the address
  notice_ids   uuid[] NOT NULL DEFAULT '{}',
  at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT first_aid_reminder_email CHECK ((way = 'email') = (address_hash IS NOT NULL) AND (state = 'told' OR way = 'email'))
);
ALTER TABLE first_aid_reminder ENABLE ROW LEVEL SECURITY; REVOKE ALL ON first_aid_reminder FROM PUBLIC, scrbrd_app;
CREATE INDEX IF NOT EXISTS first_aid_reminder_line ON first_aid_reminder (line_id, n);
CREATE INDEX IF NOT EXISTS first_aid_reminder_address ON first_aid_reminder (address_hash) WHERE address_hash IS NOT NULL;
COMMENT ON TABLE first_aid_reminder IS 'db/243: each time a first-aider was reminded of a match, how, and of what time and ground; or whoever put them on was asked to tell them. Functions only.';

/** Has the address of this line come back? For thirty days: the service itself remembers a dead one, and says so again. */
CREATE OR REPLACE FUNCTION first_aid_came_back(p_line uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM first_aid_reminder r JOIN match_first_aider l ON l.id = p_line WHERE r.address_hash = email_address_hash(l.email) AND r.state = 'came_back' AND r.at > now() - interval '30 days')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** How SCRBRD reaches this line's adult now: by email, by a notice inside SCRBRD, or only through whoever put them on. */
CREATE OR REPLACE FUNCTION first_aid_way(p_line uuid) RETURNS text AS $$
  SELECT CASE WHEN coalesce((SELECT s.is_on FROM email_delivery_switch s), false)
               AND NOT first_aid_came_back(l.id)
               AND NOT EXISTS (SELECT 1 FROM first_aid_reminder r WHERE r.line_id = l.id AND (r.state = 'refused' OR (r.state = 'gave_up' AND r.at > now() - interval '12 hours')))
               AND (l.person_id IS NULL OR (email_may_have(l.person_id)
                 AND NOT EXISTS (SELECT 1 FROM email_person p WHERE p.person_id = l.person_id AND p.stopped_at IS NOT NULL)
                 AND NOT EXISTS (SELECT 1 FROM email_bad_address b WHERE b.person_id = l.person_id AND b.address_hash = email_address_hash(l.email)))) THEN 'email'
              WHEN l.person_id IS NOT NULL THEN 'notice' ELSE 'keeper' END
    FROM match_first_aider l WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What a reminder says, as the match stands: two sides, a day, a time, a ground, an adult to report to, and when the screen opens. No child, and nothing medical. */
CREATE OR REPLACE FUNCTION first_aid_reminder_words(p_line uuid) RETURNS TABLE (sides text, day text, clock text, ground text, report_to text, opens text, school text) AS $$
  SELECT coalesce(fixture_side_label(m.school_id, m.team_code), 'A side') || ' v ' || m.opponent,
         to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'FMDay FMDD FMMonth'), to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI'),
         (SELECT g.name FROM ground g WHERE g.id = m.ground_id),
         -- The side's coach, or its team manager, or whoever put them on: never themselves.
         coalesce((SELECT string_agg(u.name, ' or ' ORDER BY u.name) FROM app_user u WHERE u.id = ANY (coalesce(nullif(array_remove(first_aid_staff(l.school_id, e.team, m.id, ARRAY['coach']), l.person_id), '{}'),
                     array_remove(first_aid_staff(l.school_id, e.team, m.id, ARRAY['teammanager']), l.person_id)))), (SELECT u.name FROM app_user u WHERE u.id = l.put_on_by)),
         CASE WHEN h.opens > now() THEN to_char(h.opens AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') END, (SELECT s.name FROM school s WHERE s.id = l.school_id)
    FROM match_first_aider l JOIN match m ON m.id = l.match_id CROSS JOIN LATERAL first_aid_hours(m.id, m.starts_at) h
   CROSS JOIN LATERAL (SELECT CASE WHEN m.school_id = l.school_id THEN m.team_code ELSE m.away_team_code END AS team) e
   WHERE l.id = p_line
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who is to be told at p_at: the day before, and on the day until it starts, from 06:00 to 21:00; not told already in that way of that time and ground. */
CREATE OR REPLACE FUNCTION first_aid_reminders_due(p_at timestamptz) RETURNS TABLE (line_id uuid, slot text, starts_at timestamptz, ground_id uuid, way text, changed boolean) AS $$
  WITH l AS (
    SELECT x.id, m.starts_at, m.ground_id, CASE WHEN sa_date(m.starts_at) = sa_date(p_at) THEN 'day' ELSE 'before' END AS slot, first_aid_way(x.id) AS way
      FROM match_first_aider x JOIN match m ON m.id = x.match_id JOIN school s ON s.id = x.school_id AND s.archived_at IS NULL
     WHERE x.taken_off_at IS NULL AND m.status = 'scheduled' AND m.starts_at > p_at AND sa_date(m.starts_at) <= sa_date(p_at) + 1
       AND extract(hour FROM p_at AT TIME ZONE 'Africa/Johannesburg') BETWEEN 6 AND 20
       AND first_aider_stands(x.id))
  SELECT l.id, l.slot, l.starts_at, l.ground_id, l.way, t.n IS NOT NULL AND t.differs
    FROM l LEFT JOIN LATERAL (SELECT r.n, r.slot, r.way, (r.starts_at, r.ground_id) IS DISTINCT FROM (l.starts_at, l.ground_id) AS differs
                                FROM first_aid_reminder r WHERE r.line_id = l.id AND r.state = 'told' ORDER BY r.n DESC LIMIT 1) t ON true
   -- Whoever put them on is asked once; they themselves the day before and again on the day.
   WHERE t.n IS NULL OR t.differs OR (l.way <> 'keeper' AND (t.way = 'keeper' OR t.slot <> l.slot))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** One of them written down as told, before it is: a new one, or the same one tried again. */
CREATE OR REPLACE FUNCTION first_aid_reminder_put(p_line uuid, p_slot text, p_starts timestamptz, p_ground uuid, p_way text) RETURNS uuid AS $$
  DELETE FROM first_aid_reminder r WHERE r.line_id = p_line AND r.state = 'again' AND (p_way <> 'email' OR (r.slot, r.starts_at, r.ground_id) IS DISTINCT FROM (p_slot, p_starts, p_ground));
  WITH same AS (UPDATE first_aid_reminder r SET state = 'told', tries = r.tries + 1, at = clock_timestamp() WHERE r.line_id = p_line AND r.state = 'again' RETURNING r.id),
  new AS (INSERT INTO first_aid_reminder (line_id, slot, starts_at, ground_id, way, address_hash)
  SELECT l.id, p_slot, p_starts, p_ground, p_way, CASE WHEN p_way = 'email' THEN email_address_hash(l.email) END FROM match_first_aider l WHERE l.id = p_line AND NOT EXISTS (SELECT 1 FROM same)
  RETURNING id)
  SELECT s.id FROM same s UNION ALL SELECT w.id FROM new w
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** As at p_at: a reminder that is not true any more goes; and everybody email can't reach has theirs inside SCRBRD, or is told by whoever put them on. Returns how many were told. */
CREATE OR REPLACE FUNCTION first_aid_remind_at(p_at timestamptz) RETURNS integer AS $$
DECLARE r record; l match_first_aider%ROWTYPE; w record; v_id uuid; v_to uuid[]; v_keep uuid[]; v_ids uuid[]; v_when text; v_match text; v_failed bigint; v_title text; v_body text; v_tell text; v_tell_title text; n integer := 0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(243, 1) THEN RETURN 0; END IF;
  UPDATE notification x SET expires_at = now()
    FROM first_aid_reminder t JOIN match_first_aider f ON f.id = t.line_id JOIN match m ON m.id = f.match_id
   WHERE x.id = ANY (t.notice_ids) AND x.expires_at > now()
     AND (m.status IN ('postponed', 'abandoned') OR (t.starts_at, t.ground_id) IS DISTINCT FROM (m.starts_at, m.ground_id) OR NOT first_aider_stands(f.id));

  FOR r IN SELECT * FROM first_aid_reminders_due(p_at) d WHERE d.way <> 'email' ORDER BY d.starts_at, d.line_id LOOP
    BEGIN
      SELECT * INTO l FROM match_first_aider x WHERE x.id = r.line_id;
      SELECT * INTO w FROM first_aid_reminder_words(l.id);
      v_when := CASE r.slot WHEN 'day' THEN 'today' ELSE 'tomorrow' END;
      v_match := w.sides || ', ' || w.day || ' at ' || w.clock || coalesce(', at ' || w.ground, '');
      SELECT max(x.n) INTO v_failed FROM first_aid_reminder x WHERE x.line_id = l.id AND x.state IN ('gave_up', 'refused', 'came_back') AND (x.starts_at, x.ground_id) IS NOT DISTINCT FROM (r.starts_at, r.ground_id);
      v_keep := CASE WHEN person_live_at(l.put_on_by, l.school_id, ARRAY['principal', 'directorofsport', 'sportsadmin']) THEN ARRAY[l.put_on_by]
                     ELSE first_aid_staff(l.school_id, NULL, NULL, ARRAY['directorofsport', 'sportsadmin']) END;
      v_tell_title := CASE WHEN r.changed THEN 'Changed: tell your first-aider about ' ELSE 'Tell your first-aider about ' END || v_when;
      v_tell := l.full_name || ' is down as first-aider for ' || v_match || '. '
                || CASE WHEN first_aid_came_back(l.id) THEN 'SCRBRD''s email to ' || l.full_name || ' came back'
                        WHEN v_failed IS NOT NULL THEN 'SCRBRD could not email ' || l.full_name
                        WHEN coalesce((SELECT s.is_on FROM email_delivery_switch s), false) THEN 'SCRBRD can''t email ' || l.full_name ELSE 'SCRBRD can''t email ' || l.full_name || ' yet' END
                || ', so tell ' || l.full_name || ' yourself: the time, the ground, to report to ' || w.report_to || ', and to sign in to SCRBRD on the phone they will carry.';
      IF r.way = 'notice' THEN
        v_to := ARRAY[l.person_id];
        v_title := CASE WHEN r.changed THEN 'Changed: you are the first-aider ' ELSE 'You are the first-aider ' END || v_when;
        v_body := v_match || '. Report to ' || w.report_to || '. ' || coalesce('Your screen opens at ' || w.opens, 'Your screen is open now')
                  || ': it is first when you open SCRBRD on the phone you will carry. If you can''t do it, say so there.';
      ELSE
        v_to := v_keep; v_title := v_tell_title; v_body := v_tell;
        CONTINUE WHEN coalesce(cardinality(v_to), 0) = 0;                  -- nobody at the school to ask yet: due until there is
      END IF;
      v_id := first_aid_reminder_put(l.id, r.slot, r.starts_at, r.ground_id, r.way);
      -- The one before it gives way: one stands at a time.
      UPDATE notification x SET expires_at = now() FROM first_aid_reminder t WHERE t.line_id = l.id AND x.id = ANY (t.notice_ids) AND x.expires_at > now();
      WITH put AS (
        INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
        SELECT l.school_id, 'school', 'system', 'medium', v_title, v_body, 'news.read', false, 'match', l.match_id, x.id, r.starts_at + interval '12 hours' FROM unnest(v_to) x(id)
        RETURNING id)
      SELECT array_agg(p.id) INTO v_ids FROM put p;
      -- An email that failed, and a notice in its place: whoever put them on is told too, once.
      IF r.way = 'notice' AND (v_failed IS NOT NULL OR first_aid_came_back(l.id)) AND NOT EXISTS (SELECT 1 FROM first_aid_reminder x WHERE x.line_id = l.id AND x.way = 'notice' AND x.n > coalesce(v_failed, 0) AND x.id <> v_id
                                                                      AND (x.starts_at, x.ground_id) IS NOT DISTINCT FROM (r.starts_at, r.ground_id)) THEN
        WITH put AS (
          INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
          SELECT l.school_id, 'school', 'system', 'medium', v_tell_title, v_tell, 'news.read', false, 'match', l.match_id, x.id, r.starts_at + interval '12 hours' FROM unnest(v_keep) x(id)
          RETURNING id)
        SELECT v_ids || coalesce(array_agg(p.id), '{}') INTO v_ids FROM put p;
      END IF;
      UPDATE first_aid_reminder x SET notice_ids = coalesce(v_ids, '{}') WHERE x.id = v_id;
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'first-aid: a reminder was not written (%)', SQLSTATE;   -- one never costs the others theirs
    END;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The next one to email at p_at, written down as told before it leaves, and what it says. No row: nothing is due. */
CREATE OR REPLACE FUNCTION first_aid_email_next_at(p_at timestamptz) RETURNS TABLE (id uuid, address text, facts jsonb) AS $$
DECLARE r record; v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(243, 1);
  SELECT * INTO r FROM first_aid_reminders_due(p_at) d WHERE d.way = 'email' ORDER BY d.starts_at, d.line_id LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  v_id := first_aid_reminder_put(r.line_id, r.slot, r.starts_at, r.ground_id, 'email');
  RETURN QUERY SELECT v_id, l.email, to_jsonb(w) || jsonb_build_object('today', r.slot = 'day', 'changed', r.changed, 'signsIn', l.person_id IS NOT NULL, 'putOnBy', (SELECT u.name FROM app_user u WHERE u.id = l.put_on_by))
    FROM match_first_aider l CROSS JOIN LATERAL first_aid_reminder_words(l.id) w WHERE l.id = r.line_id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The server's doors: asked with nobody signed in.
CREATE OR REPLACE FUNCTION first_aid_remind() RETURNS integer AS $$
BEGIN PERFORM push_worker_only(); RETURN first_aid_remind_at(now()); END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION first_aid_email_next() RETURNS TABLE (id uuid, address text, facts jsonb) AS $$
BEGIN PERFORM push_worker_only(); RETURN QUERY SELECT * FROM first_aid_email_next_at(now()); END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What came of it (services/api/notify/email.mjs): `sent`, and `unknown`, which may have gone, stand; `unavailable` certainly
 * did not go, so it is due again, three times at the most, and then told another way with `refused` and `bad_address`.
 */
CREATE OR REPLACE FUNCTION first_aid_email_settle(p_id uuid, p_outcome text) RETURNS void AS $$
BEGIN
  PERFORM push_worker_only();
  IF p_outcome NOT IN ('sent', 'unknown', 'unavailable', 'refused', 'bad_address') THEN RAISE EXCEPTION 'first_aid_email_settle(): no such outcome' USING ERRCODE = 'invalid_parameter_value'; END IF;
  IF p_outcome = 'unavailable' THEN UPDATE first_aid_reminder r SET state = CASE WHEN r.tries >= 3 THEN 'gave_up' ELSE 'again' END WHERE r.id = p_id AND r.way = 'email';
  ELSIF p_outcome IN ('refused', 'bad_address') THEN
    UPDATE first_aid_reminder r SET state = CASE p_outcome WHEN 'refused' THEN 'refused' ELSE 'came_back' END WHERE r.id = p_id AND r.way = 'email';
  END IF;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Postmark says an address came back, or complained: a first-aider's is not written to again, and the reminder it had is no reminder. */
CREATE OR REPLACE FUNCTION first_aid_email_failed(p_address text) RETURNS integer AS $$
DECLARE n integer;
BEGIN
  PERFORM push_worker_only();
  UPDATE first_aid_reminder r SET state = 'came_back' WHERE r.address_hash = email_address_hash(p_address) AND r.state <> 'came_back';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** To whoever puts one on: how SCRBRD can remind each of them now, why not by email, and how and when it last did. */
CREATE OR REPLACE FUNCTION first_aiders_reminded(p_match uuid) RETURNS TABLE (line_id uuid, way text, why text, told_way text, told_at timestamptz) AS $$
  SELECT l.id, w.way, CASE WHEN w.way = 'email' THEN NULL
                           WHEN first_aid_came_back(l.id) THEN 'came_back'
                           WHEN EXISTS (SELECT 1 FROM first_aid_reminder r WHERE r.line_id = l.id AND r.state IN ('refused', 'gave_up')) THEN 'failed'
                           WHEN NOT coalesce((SELECT s.is_on FROM email_delivery_switch s), false) THEN 'not_yet' ELSE 'cannot' END, t.way, t.at
    FROM match_first_aider l CROSS JOIN LATERAL (SELECT first_aid_way(l.id) AS way) w
    LEFT JOIN LATERAL (SELECT r.way, r.at FROM first_aid_reminder r WHERE r.line_id = l.id AND r.state = 'told' AND r.way <> 'keeper' ORDER BY r.n DESC LIMIT 1) t ON true
   WHERE l.match_id = p_match AND l.taken_off_at IS NULL AND first_aider_keeper(l.school_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A notice about a match the reader is, or was, the first-aider of. They may hold no role at the school, or at any. */
CREATE OR REPLACE FUNCTION first_aid_notice_is_mine(p_match uuid, p_recipient uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND p_recipient = app_user_id() AND EXISTS (SELECT 1 FROM match_first_aider l WHERE l.match_id = p_match AND l.person_id = app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP POLICY IF EXISTS notification_first_aid_told ON notification;
CREATE POLICY notification_first_aid_told ON notification FOR SELECT USING (
  kind = 'system' AND subject_kind = 'match' AND subject_person_id IS NULL AND recipient_id = app_user_id() AND first_aid_notice_is_mine(subject_id, recipient_id));

-- ── 4 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; v text;
  app constant text[] := ARRAY['first_aid_remind()', 'first_aid_email_next()', 'first_aid_email_settle(uuid,text)', 'first_aid_email_failed(text)', 'first_aiders_reminded(uuid)', 'first_aid_notice_is_mine(uuid,uuid)',
    'player_join_second(uuid,uuid)', 'player_join_decide(uuid,text,bytea,bytea,text,boolean,boolean)', 'player_join_undo(uuid,text)', 'player_join_holds(uuid,uuid)', 'player_joins(uuid)', 'identity_number_holds(uuid)'];
  own constant text[] := ARRAY['player_join_seconds(uuid)', 'player_join_second_of(uuid,uuid,uuid,uuid)', 'player_join_first(player_join)', 'player_join_head(uuid)', 'player_join_asks_me(uuid,uuid)', 'ask_joins(uuid)',
    'ask_stage(text,timestamptz,date,timestamptz)', 'ask_open(timestamptz,uuid)', 'ask_words(text,text,integer,date,timestamptz,text)',
    'first_aid_came_back(uuid)', 'first_aid_way(uuid)', 'first_aid_reminder_words(uuid)', 'first_aid_reminders_due(timestamptz)', 'first_aid_reminder_put(uuid,text,timestamptz,uuid,text)', 'first_aid_remind_at(timestamptz)', 'first_aid_email_next_at(timestamptz)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON first_aid_reminder FROM %s', r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f::regprocedure AND (p.prosecdef OR f ~ '^ask_(stage|words)') AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/243: % does not run as it should, or its search_path is not pinned', f;
    END IF;
    SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'), ', ') INTO v FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner AND NOT (f = ANY (app) AND a.grantee = 'scrbrd_app'::regrole);
    IF v IS NOT NULL THEN RAISE EXCEPTION 'db/243: % may be called by %', f, v; END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
