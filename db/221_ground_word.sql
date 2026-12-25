-- ══════════════════════════════════════════════════════════════════
--  221 · The groundsman's word: Ready, Not yet, Can't play
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/GROUND_STAFF.md §2.5, slice 1, and Kameel's calls of
-- 25 Dec 2026: the school decides that a match is off, the umpires once they have
-- taken the ground; his word alone may tell families "In doubt".
--
-- WHAT A WORD IS. What the ground staff say of ONE GROUND for ONE DAY (today or
-- tomorrow): ready; not yet, and when he looks again; can't be played on, and why.
-- It speaks for every fixture on that ground, or on a pitch of it, that day. The
-- latest said stands, by the time he SAID it and not the time it arrived, so one
-- kept on a phone with no signal never overtakes a newer one. A wrong word is
-- corrected by a newer one. Nothing here deletes or edits a word.
--
-- WHAT IT NEVER DOES. It never writes match.status. It speaks only for a fixture
-- that is scheduled with no toss: from the toss the ground is the umpires'.
-- Silence is "No word yet from the ground", and never becomes ready or off.
--
-- NEW
--   ground_word           the words. Closed: written and read only through below.
--   ground_word_stand     the school's "wait" on a word, by whom and when.
--   ground_word_closure   the closure a "can't" made, so that the next word can
--                         open what this one closed, and nothing somebody else closed.
--   ground_word_notice    the notices a word sent, so that they can be taken back.
--   ground_word_latest / _awaits / _row / _tell / _on_match   the owner's alone.
--   ground_word_say(...)      facility.manage at the ground's school.
--   ground_word_wait(...)     fixture.update for that match.
--   ground_word_now(uuid[])   the sentence for fixtures the caller's own read of
--                             `match` returned. WHO said it goes to facility.manage at
--                             the ground's school alone (Kameel's call 5).
--   public_ground_word(uuid)  the same sentence for a served fixture; no name.
-- No new capability, role or policy. No existing body changes. Run it again: no change.

CREATE TABLE IF NOT EXISTS ground_word (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_key  uuid NOT NULL UNIQUE,                        -- made on the phone: a resend is one word
  ground_id   uuid NOT NULL REFERENCES ground(id) ON DELETE CASCADE,
  for_day     date NOT NULL,
  word        text NOT NULL CHECK (word IN ('ready', 'not_yet', 'cant')),
  next_at     timestamptz,
  reason      text CHECK (reason IN ('standing_water', 'soft', 'unsafe', 'no_water', 'other')),
  said_by     uuid NOT NULL REFERENCES app_user(id),
  said_at     timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ground_word_next   CHECK ((word = 'not_yet') = (next_at IS NOT NULL)),
  CONSTRAINT ground_word_reason CHECK ((word = 'cant') = (reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ground_word_latest_ix ON ground_word (ground_id, for_day, said_at DESC);
COMMENT ON TABLE ground_word IS 'db/221: what the ground staff say of a ground for a day. Append only; the latest said_at stands. Never a match status.';

CREATE TABLE IF NOT EXISTS ground_word_stand (
  word_id  uuid NOT NULL REFERENCES ground_word(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  stood_by uuid NOT NULL REFERENCES app_user(id),
  stood_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (word_id, match_id)
);
CREATE TABLE IF NOT EXISTS ground_word_closure (
  closure_id uuid PRIMARY KEY REFERENCES ground_closure(id) ON DELETE CASCADE,
  word_id    uuid NOT NULL REFERENCES ground_word(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS ground_word_notice (
  notification_id uuid PRIMARY KEY REFERENCES notification(id) ON DELETE CASCADE,
  match_id        uuid NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  word_id         uuid NOT NULL REFERENCES ground_word(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ground_word_notice_match_ix ON ground_word_notice (match_id);

/** The word that stands for a ground on a day: its own, or its field's, whichever was said last. */
CREATE OR REPLACE FUNCTION ground_word_latest(p_ground uuid, p_day date) RETURNS SETOF ground_word AS $$
  SELECT w.* FROM ground_word w
   WHERE w.for_day = p_day
     AND w.ground_id IN (SELECT p_ground UNION ALL SELECT g.parent_id FROM ground g WHERE g.id = p_ground)
   ORDER BY w.said_at DESC, w.received_at DESC, w.id DESC LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is this fixture still the school's to decide and the ground staff's to speak for? Today or later, scheduled, no toss. */
CREATE OR REPLACE FUNCTION ground_word_awaits(p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM match m WHERE m.id = p_match AND m.status = 'scheduled' AND m.ground_id IS NOT NULL
                    AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date >= sa_today()
                    AND NOT EXISTS (SELECT 1 FROM match_toss t WHERE t.match_id = m.id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What a fixture of today or tomorrow says of its ground: the one sentence every
 * reader gets, and the facts under it. No row for a fixture that has begun.
 */
CREATE OR REPLACE FUNCTION ground_word_row(p_match uuid)
RETURNS TABLE (match_id uuid, ground_id uuid, for_day date, word_id uuid, word text, sentence text, said_at timestamptz,
               next_at timestamptz, lapsed boolean, reason text, said_by uuid, stood_at timestamptz, stood_by uuid) AS $$
  WITH f AS (
    SELECT m.id, m.ground_id, m.status, (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date AS d FROM match m
     WHERE m.id = p_match AND m.ground_id IS NOT NULL
       AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date BETWEEN sa_today() AND sa_today() + 1
       AND (ground_word_awaits(m.id)
            OR (m.status IN ('abandoned', 'postponed') AND NOT EXISTS (SELECT 1 FROM match_toss t WHERE t.match_id = m.id)
                AND NOT EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id)))
  ), x AS (
    SELECT f.*, w.id AS wid, w.word AS said, w.said_at, w.next_at, w.reason, w.said_by, s.stood_at, s.stood_by,
           coalesce(w.word = 'not_yet' AND w.next_at <= now(), false) AS late,
           to_char(w.next_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI')
             || CASE WHEN (w.next_at AT TIME ZONE 'Africa/Johannesburg')::date = (w.said_at AT TIME ZONE 'Africa/Johannesburg')::date THEN ''
                     ELSE to_char(w.next_at AT TIME ZONE 'Africa/Johannesburg', '" on "Dy') END AS nxt,
           to_char(w.said_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI')
             || CASE WHEN (w.said_at AT TIME ZONE 'Africa/Johannesburg')::date = f.d THEN ''
                     ELSE to_char(w.said_at AT TIME ZONE 'Africa/Johannesburg', '" on "Dy') END AS sat
      FROM f LEFT JOIN LATERAL ground_word_latest(f.ground_id, f.d) w ON true
             LEFT JOIN ground_word_stand s ON s.word_id = w.id AND s.match_id = f.id
  )
  SELECT x.id, x.ground_id, x.d, x.wid, CASE WHEN x.status = 'scheduled' THEN x.said ELSE 'off' END,
         CASE WHEN x.status <> 'scheduled' AND x.said = 'cant' THEN 'Off: the ground can''t be played on.'
              WHEN x.status = 'postponed' THEN 'Off: the school has postponed it.'
              WHEN x.status = 'abandoned' THEN 'Off: the school has called it off.'
              WHEN x.said IS NULL    THEN 'No word yet from the ground.'
              WHEN x.late            THEN 'No word yet from the ground. It was due at ' || x.nxt || '.'
              WHEN x.said = 'ready'  THEN 'The ground is ready, said at ' || x.sat || '.'
              WHEN x.said = 'not_yet' THEN 'In doubt: next word from the ground at ' || x.nxt || '.'
              WHEN x.stood_at IS NOT NULL THEN 'In doubt: the ground can''t be played on. The school is waiting for the next word.'
              ELSE 'In doubt: the ground can''t be played on. The school is deciding.' END,
         x.said_at, x.next_at, x.late, x.reason, x.said_by, x.stood_at, x.stood_by
    FROM x
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Make the notices for one fixture agree with the word that stands: the earlier
 * ones taken back, and one new one to each side that is a team at a school on
 * SCRBRD (db/133's shape: kind fixture, the side's team, no person named or
 * addressed). In doubt is medium (pushed; quiet hours hold it); ready is low.
 * Asked again with nothing new, it does nothing.
 */
CREATE OR REPLACE FUNCTION ground_word_tell(p_match uuid) RETURNS integer AS $$
DECLARE
  m match%ROWTYPE; w ground_word%ROWTYPE; r record; t record; v_sides text; v_said text; v_id uuid; n integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('ground_word:' || p_match, 0));
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF FOUND AND ground_word_awaits(p_match) THEN
    SELECT * INTO w FROM ground_word_latest(m.ground_id, (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date);
  END IF;
  IF w.id IS NOT NULL AND EXISTS (SELECT 1 FROM ground_word_notice k JOIN notification x ON x.id = k.notification_id
        WHERE k.match_id = p_match AND k.word_id = w.id AND x.retracted_at IS NULL) THEN RETURN 0; END IF;
  FOR r IN SELECT k.notification_id FROM ground_word_notice k JOIN notification x ON x.id = k.notification_id
            WHERE k.match_id = p_match AND x.retracted_at IS NULL LOOP
    PERFORM notification_retract(r.notification_id, 'superseded', false);
  END LOOP;
  IF w.id IS NULL OR (w.word = 'not_yet' AND w.next_at <= now()) THEN RETURN 0; END IF;
  SELECT g.sentence INTO v_said FROM ground_word_row(p_match) g;
  IF v_said IS NULL THEN RETURN 0; END IF;
  FOR t IN SELECT x.school, x.team, x.other FROM (VALUES
             (m.school_id, m.team_code, m.opponent),
             (m.away_school_id, m.away_team_code, coalesce(fixture_side_label(m.school_id, m.team_code), m.opponent))) x(school, team, other)
            WHERE x.school IS NOT NULL AND x.team ~ '^(U(9|10|11|12|13|14|15|16|17|18|19)[A-F]?|([1-9]|1[0-9]|20)XI)$' LOOP
    v_sides := t.team || ' v ' || t.other;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, expires_at)
    VALUES (t.school, t.team, 'team', 'fixture', CASE WHEN w.word = 'ready' THEN 'low' ELSE 'medium' END,
            CASE WHEN w.word = 'ready' THEN 'Ground ready · ' ELSE 'In doubt · ' END || v_sides,
            v_said || ' ' || v_sides || ', ' || to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon "at" HH24:MI')
              || coalesce(', ' || (SELECT g.name FROM ground g WHERE g.id = m.ground_id), '') || '.',
            'fixture.read', false, 'match', m.id, greatest(m.starts_at, now()) + interval '6 hours')
    RETURNING id INTO v_id;
    INSERT INTO ground_word_notice (notification_id, match_id, word_id) VALUES (v_id, m.id, w.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The fixture itself changed (off, back on, moved, begun, tossed): its notices follow. */
CREATE OR REPLACE FUNCTION ground_word_on_match() RETURNS trigger AS $$
BEGIN
  PERFORM ground_word_tell((to_jsonb(NEW) ->> TG_ARGV[0])::uuid);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A toss, a start or a call-off is never lost for want of a notice.
  RAISE WARNING 'ground word: a match was saved without its ground notice (%)', SQLSTATE;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS ground_word_on_match ON match;
CREATE TRIGGER ground_word_on_match AFTER UPDATE OF status, starts_at, ground_id ON match FOR EACH ROW
  WHEN ((OLD.status, OLD.starts_at, OLD.ground_id) IS DISTINCT FROM (NEW.status, NEW.starts_at, NEW.ground_id))
  EXECUTE FUNCTION ground_word_on_match('id');
DROP TRIGGER IF EXISTS ground_word_on_toss ON match_toss;
CREATE TRIGGER ground_word_on_toss AFTER INSERT ON match_toss FOR EACH ROW EXECUTE FUNCTION ground_word_on_match('match_id');

/**
 * He says it. `p_held_ms` is how long the phone kept it, so the time said is
 * ours less that, whatever the phone's clock reads.
 * → done | already | not_permitted | no_such_ground | word_invalid | day_invalid | next_invalid
 */
CREATE OR REPLACE FUNCTION ground_word_say(p_key uuid, p_ground uuid, p_day date, p_word text, p_next timestamptz, p_reason text, p_held_ms bigint)
RETURNS TABLE (code text, word_id uuid, said_at timestamptz, stands boolean) AS $$
DECLARE
  v_school uuid; v_said timestamptz; v_day date; v_id uuid; v_top uuid; v_from timestamptz; v_to timestamptz; v_c uuid; r record;
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT g.school_id INTO v_school FROM ground g WHERE g.id = p_ground;
  IF app_user_id() IS NULL OR v_school IS NULL THEN RETURN QUERY SELECT 'no_such_ground', NULL::uuid, NULL::timestamptz, false; RETURN; END IF;
  IF app_pad_scoped() OR NOT app_can('facility.manage', v_school, '*', nil, nil) THEN
    RETURN QUERY SELECT 'not_permitted', NULL::uuid, NULL::timestamptz, false; RETURN; END IF;
  IF p_key IS NULL OR p_word IS NULL OR p_word NOT IN ('ready', 'not_yet', 'cant') OR (p_word = 'cant') <> (p_reason IS NOT NULL)
     OR (p_reason IS NOT NULL AND p_reason NOT IN ('standing_water', 'soft', 'unsafe', 'no_water', 'other')) THEN
    RETURN QUERY SELECT 'word_invalid', NULL::uuid, NULL::timestamptz, false; RETURN; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ground_word_say:' || p_ground, 0));
  SELECT w.id, w.said_at, w.for_day INTO v_id, v_said, v_day FROM ground_word w WHERE w.client_key = p_key AND w.ground_id = p_ground AND w.said_by = app_user_id();
  IF FOUND THEN
    RETURN QUERY SELECT 'already', v_id, v_said, v_id IS NOT DISTINCT FROM (SELECT l.id FROM ground_word_latest(p_ground, v_day) l); RETURN; END IF;

  v_said := now() - make_interval(secs => least(greatest(coalesce(p_held_ms, 0), 0), 7 * 86400000::bigint) / 1000.0);
  v_day := (v_said AT TIME ZONE 'Africa/Johannesburg')::date;
  IF p_day IS NULL OR p_day NOT IN (v_day, v_day + 1) THEN RETURN QUERY SELECT 'day_invalid', NULL::uuid, NULL::timestamptz, false; RETURN; END IF;
  v_from := greatest(v_said, p_day::timestamp AT TIME ZONE 'Africa/Johannesburg');
  v_to   := (p_day + 1)::timestamp AT TIME ZONE 'Africa/Johannesburg';
  IF (p_word = 'not_yet') <> (p_next IS NOT NULL) OR p_next <= v_said OR p_next > v_to THEN
    RETURN QUERY SELECT 'next_invalid', NULL::uuid, NULL::timestamptz, false; RETURN; END IF;

  INSERT INTO ground_word (client_key, ground_id, for_day, word, next_at, reason, said_by, said_at)
  VALUES (p_key, p_ground, p_day, p_word, p_next, p_reason, app_user_id(), v_said) RETURNING id INTO v_id;
  -- One that arrives after a newer word is kept, and changes nothing.
  SELECT l.id INTO v_top FROM ground_word_latest(p_ground, p_day) l;
  IF v_top IS DISTINCT FROM v_id THEN RETURN QUERY SELECT 'done', v_id, v_said, false; RETURN; END IF;

  -- The planner and the ground's own page read closures: "can't" closes the ground for
  -- that day, and the next word opens what a word closed.
  DELETE FROM ground_closure c USING ground_word_closure k, ground_word w
   WHERE k.closure_id = c.id AND w.id = k.word_id AND w.ground_id = p_ground AND w.for_day = p_day;
  IF p_word = 'cant' AND v_to > now()
     AND NOT EXISTS (SELECT 1 FROM ground_closure c WHERE c.ground_id = p_ground AND c.closed_from <= v_from AND c.closed_to >= v_to) THEN
    INSERT INTO ground_closure (ground_id, closed_from, closed_to, reason)
    VALUES (p_ground, v_from, v_to, CASE p_reason WHEN 'standing_water' THEN 'Standing water' WHEN 'soft' THEN 'Too soft' WHEN 'unsafe' THEN 'Unsafe surface'
                                       WHEN 'no_water' THEN 'No water' ELSE 'Can''t be played on. Ask the ground staff' END) RETURNING id INTO v_c;
    INSERT INTO ground_word_closure (closure_id, word_id) VALUES (v_c, v_id);
  END IF;

  FOR r IN SELECT m.id FROM match m JOIN ground g ON g.id = m.ground_id
            WHERE (g.id = p_ground OR g.parent_id = p_ground) AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date = p_day
              AND m.starts_at >= p_day::timestamp AT TIME ZONE 'Africa/Johannesburg' AND m.starts_at < v_to ORDER BY m.id LOOP
    PERFORM ground_word_tell(r.id);
    PERFORM pg_notify('public_data_changed', jsonb_build_object('k', 'match', 'id', r.id)::text);
  END LOOP;
  RETURN QUERY SELECT 'done', v_id, v_said, true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The decider lets the match stand on a "can't", until the next word. → done | already | not_permitted | word_moved */
CREATE OR REPLACE FUNCTION ground_word_wait(p_match uuid, p_word uuid) RETURNS text AS $$
DECLARE m match%ROWTYPE;
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF NOT FOUND OR app_user_id() IS NULL OR app_pad_scoped()
     OR NOT app_can('fixture.update', m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id) THEN RETURN 'not_permitted'; END IF;
  -- He answers the word he was shown: a newer one, or a match begun or off, is looked at again.
  IF p_word IS NULL OR NOT EXISTS (SELECT 1 FROM ground_word_row(p_match) r WHERE r.word = 'cant' AND r.word_id = p_word) THEN RETURN 'word_moved'; END IF;
  INSERT INTO ground_word_stand (word_id, match_id, stood_by) VALUES (p_word, p_match, app_user_id()) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'already'; END IF;
  PERFORM pg_notify('public_data_changed', jsonb_build_object('k', 'match', 'id', p_match)::text);
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The sentences for fixtures the caller can read. The ids come from a select on
 * `match` under his own policies (read-api.mjs ground_words); what this adds for
 * any id is one sentence with no name. Names: the ground's keepers and the
 * director at that school (facility.manage), and for a "wait" the deciders.
 */
CREATE OR REPLACE FUNCTION ground_word_now(p_matches uuid[])
RETURNS TABLE (match_id uuid, ground_id uuid, for_day date, word_id uuid, word text, sentence text, said_at timestamptz, next_at timestamptz,
               lapsed boolean, reason text, said_by text, stood_at timestamptz, stood_by text, decide boolean, closure_id uuid) AS $$
  SELECT r.match_id, r.ground_id, r.for_day, r.word_id, r.word, r.sentence, r.said_at, r.next_at, r.lapsed, r.reason,
         CASE WHEN k.keeps THEN (SELECT u.name FROM app_user u WHERE u.id = r.said_by) END,
         r.stood_at, CASE WHEN k.decides THEN (SELECT u.name FROM app_user u WHERE u.id = r.stood_by) END,
         k.decides, CASE WHEN k.keeps THEN (SELECT c.closure_id FROM ground_word_closure c WHERE c.word_id = r.word_id) END
    FROM unnest(p_matches) i(id)
    JOIN match m ON m.id = i.id
    CROSS JOIN LATERAL ground_word_row(m.id) r
    CROSS JOIN LATERAL (SELECT
      app_can('facility.manage', (SELECT g.school_id FROM ground g WHERE g.id = m.ground_id), '*', '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid) AS keeps,
      app_can('fixture.update', m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id) AS decides) k
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped()
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The same sentence on a published fixture's public page. Nothing where nothing was said: silence is for those going. */
CREATE OR REPLACE FUNCTION public_ground_word(p_match uuid) RETURNS text AS $$
  SELECT r.sentence FROM ground_word_row(p_match) r WHERE public_fixture_served(p_match) AND r.word IS NOT NULL
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; t text; r text; p record;
  app constant text[] := ARRAY['ground_word_say(uuid,uuid,date,text,timestamptz,text,bigint)', 'ground_word_wait(uuid,uuid)', 'ground_word_now(uuid[])', 'public_ground_word(uuid)'];
  own constant text[] := ARRAY['ground_word_latest(uuid,date)', 'ground_word_awaits(uuid)', 'ground_word_row(uuid)', 'ground_word_tell(uuid)', 'ground_word_on_match()'];
  tables constant text[] := ARRAY['ground_word', 'ground_word_stand', 'ground_word_closure', 'ground_word_notice'];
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
      RAISE EXCEPTION 'db/221: % is not a pinned definer for the application alone', f;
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
      RAISE EXCEPTION 'db/221: % is reachable by somebody other than its owner', t;
    END IF;
  END LOOP;
END $grants$;
