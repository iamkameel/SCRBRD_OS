-- ══════════════════════════════════════════════════════════════════
--  234 · The strips of a square, the lanes of the nets, and which strip a match was on
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/GROUND_STAFF.md §2.3, §3 and §5, slice 3.
--
-- WHAT A STRIP IS. A numbered strip of one ground's square, or a lane of its nets, with
-- the state the ground staff gave it. It is not a `ground` row: closing one would close
-- the field (§0, finding 5). It is retired, and can be brought back; it is never deleted.
--
-- WHICH STRIP A MATCH IS ON is its own record, so that he never writes the match. Every
-- choice is kept and the one said last stands; a choice of none takes the last one back.
-- A match moved to another ground is on no strip until he chooses one there.
--
-- OVERS ON A STRIP are counted when they are asked for, never stored: the legal balls of
-- the matches it is chosen for, as match_live_score counts them for every score on the
-- screen (a ball put right, an undone ball and the umpires' word honoured). Balls and a
-- date: no bowler, no batter, no name.
--
-- A RESTING STRIP CLOSES NOTHING and refuses nothing. What is said of rest is what he
-- typed, or how long since it was last played on. No agronomy figure is in this file.
--
-- NEW
--   ground_strip, match_strip     Closed: written and read only through below.
--   match_strip_kept / ground_strip_kept (triggers), match_strip_standing    the owner's alone.
--   ground_strip_put(...)         add one, or change one. facility.manage at the ground's school.
--   match_strip_choose(...)       choose, put right or take back. The same.
--   ground_strip_list(uuid)       §3's "Strip history, figures": facility.manage, and whoever runs a
--                                 side's training there (team.training.run: the coach and the manager).
--                                 Who said it is for facility.manage alone.
--   match_strip_list(uuid)        every choice, by whom: facility.manage alone.
-- A scorer, an umpire, the visiting school, a parent and a pupil read nothing here. No new
-- capability, role or policy. No existing body changes. Run it again: no change.

CREATE TABLE IF NOT EXISTS ground_strip (
  id          uuid PRIMARY KEY,                             -- made on the phone: a resend is one strip
  ground_id   uuid NOT NULL REFERENCES ground(id),
  kind        text NOT NULL CHECK (kind IN ('strip', 'lane')),
  number      smallint NOT NULL CHECK (number BETWEEN 1 AND 40),
  surface     text NOT NULL CHECK (surface IN ('turf', 'artificial', 'matting', 'concrete', 'other')),
  state       text NOT NULL CHECK (state IN ('in_use', 'preparing', 'resting', 'repair', 'winter', 'retired')),
  state_since date NOT NULL,
  rest_until  date,                                         -- his own words: "not before". Nothing works it out.
  relaid_on   date,
  said_by     uuid NOT NULL REFERENCES app_user(id),
  said_at     timestamptz NOT NULL,
  CONSTRAINT ground_strip_rest CHECK (rest_until IS NULL OR state IN ('resting', 'repair', 'winter'))
);
-- A number is one strip's while it is in the square; a retired one gives it up.
CREATE UNIQUE INDEX IF NOT EXISTS ground_strip_number_ix ON ground_strip (ground_id, kind, number) WHERE state <> 'retired';
COMMENT ON TABLE ground_strip IS 'db/234: the strips of a square and the lanes of its nets. Not a ground: resting one closes nothing. Retired, never deleted.';

CREATE TABLE IF NOT EXISTS match_strip (
  id          uuid PRIMARY KEY,                             -- made on the phone: a resend is one choice
  match_id    uuid NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  strip_id    uuid REFERENCES ground_strip(id),             -- none: the last choice taken back
  said_by     uuid NOT NULL REFERENCES app_user(id),
  said_at     timestamptz NOT NULL,                         -- when it was tapped
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS match_strip_match_ix ON match_strip (match_id, said_at DESC);
CREATE INDEX IF NOT EXISTS match_strip_strip_ix ON match_strip (strip_id);
COMMENT ON TABLE match_strip IS 'db/234: which strip a match is on, every choice kept, the last said standing. Append only.';

/** A choice is never changed, and goes only with its match. */
CREATE OR REPLACE FUNCTION match_strip_kept() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM match m WHERE m.id = OLD.match_id) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'match_strip is append-only: choose again, and both are kept (db/234)' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER match_strip_kept BEFORE UPDATE OR DELETE ON match_strip FOR EACH ROW EXECUTE FUNCTION match_strip_kept();
CREATE OR REPLACE TRIGGER match_strip_whole BEFORE TRUNCATE ON match_strip FOR EACH STATEMENT EXECUTE FUNCTION match_strip_kept();
ALTER TABLE match_strip ENABLE ALWAYS TRIGGER match_strip_kept;
ALTER TABLE match_strip ENABLE ALWAYS TRIGGER match_strip_whole;

/** A strip is retired, never deleted; and it does not become another ground's, or a lane. */
CREATE OR REPLACE FUNCTION ground_strip_kept() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.ground_id, NEW.kind) = (OLD.id, OLD.ground_id, OLD.kind) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'ground_strip: a strip is retired, never deleted, and stays where it was laid (db/234)' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER ground_strip_kept BEFORE UPDATE OR DELETE ON ground_strip FOR EACH ROW EXECUTE FUNCTION ground_strip_kept();
CREATE OR REPLACE TRIGGER ground_strip_whole BEFORE TRUNCATE ON ground_strip FOR EACH STATEMENT EXECUTE FUNCTION ground_strip_kept();
ALTER TABLE ground_strip ENABLE ALWAYS TRIGGER ground_strip_kept;
ALTER TABLE ground_strip ENABLE ALWAYS TRIGGER ground_strip_whole;

/** The choice that stands of each of these grounds' matches: the last said, on a strip of the ground it is played on (its own, or its field's). */
CREATE OR REPLACE FUNCTION match_strip_standing(p_grounds uuid[]) RETURNS TABLE (choice_id uuid, match_id uuid, strip_id uuid) AS $$
  SELECT c.id, c.match_id, c.strip_id
    FROM ground_strip s
    JOIN match_strip c ON c.strip_id = s.id
    JOIN match m ON m.id = c.match_id
    JOIN ground g ON g.id = m.ground_id
   WHERE s.ground_id = ANY (p_grounds) AND s.ground_id IN (g.id, g.parent_id)
     AND NOT EXISTS (SELECT 1 FROM match_strip n WHERE n.match_id = c.match_id AND (n.said_at, n.received_at, n.id) > (c.said_at, c.received_at, c.id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Add a strip, or change one. `p_strip` holds what is said of it: kind and number for a new one; surface, state,
 * restUntil and relaidOn for either. What is not sent stays; a new state drops the old one's "not before".
 * `p_held_ms` is how long the phone kept it: one that somebody else has changed since he said this keeps theirs.
 * → done | not_permitted | no_such_ground | strip_invalid | number_taken | strip_chosen | later_word | too_old
 */
CREATE OR REPLACE FUNCTION ground_strip_put(p_id uuid, p_ground uuid, p_strip jsonb, p_held_ms bigint) RETURNS text AS $$
DECLARE
  s ground_strip%ROWTYPE; v_school uuid; v_me uuid := app_user_id(); v_said timestamptz; v_state text;
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT g.school_id INTO v_school FROM ground g WHERE g.id = p_ground;
  IF v_me IS NULL OR v_school IS NULL THEN RETURN 'no_such_ground'; END IF;
  IF app_pad_scoped() OR NOT app_can('facility.manage', v_school, '*', nil, nil) THEN RETURN 'not_permitted'; END IF;
  IF ground_is_retired(p_ground) THEN RETURN 'no_such_ground'; END IF;
  IF p_id IS NULL OR jsonb_typeof(p_strip) IS DISTINCT FROM 'object' THEN RETURN 'strip_invalid'; END IF;
  IF p_held_ms > 31 * 86400000::bigint THEN RETURN 'too_old'; END IF;
  v_said := now() - make_interval(secs => greatest(coalesce(p_held_ms, 0), 0) / 1000.0);

  PERFORM pg_advisory_xact_lock(hashtextextended('ground_strip:' || p_ground, 0));
  SELECT * INTO s FROM ground_strip x WHERE x.id = p_id;
  IF s.id IS NOT NULL AND (s.ground_id <> p_ground OR p_strip ->> 'kind' <> s.kind) THEN RETURN 'strip_invalid'; END IF;
  IF s.said_at > v_said AND s.said_by <> v_me THEN RETURN 'later_word'; END IF;
  v_state := coalesce(p_strip ->> 'state', s.state, 'in_use');
  -- Retired while a match to come is to be played on it: he chooses another for that match first.
  IF v_state = 'retired' AND s.state <> 'retired' AND EXISTS (
       SELECT 1 FROM match_strip_standing(ARRAY[p_ground]) c JOIN match m ON m.id = c.match_id
        WHERE c.strip_id = p_id AND m.status IN ('scheduled', 'live') AND fixture_ends_at(m.starts_at, m.sport, m.format, m.overs) > now()) THEN
    RETURN 'strip_chosen';
  END IF;
  BEGIN
    INSERT INTO ground_strip AS x (id, ground_id, kind, number, surface, state, state_since, rest_until, relaid_on, said_by, said_at)
    VALUES (p_id, p_ground, coalesce(s.kind, p_strip ->> 'kind'), coalesce((p_strip ->> 'number')::smallint, s.number), coalesce(p_strip ->> 'surface', s.surface, 'turf'), v_state,
            CASE WHEN v_state = s.state THEN s.state_since ELSE (v_said AT TIME ZONE 'Africa/Johannesburg')::date END,
            CASE WHEN p_strip ? 'restUntil' THEN (p_strip ->> 'restUntil')::date WHEN v_state = s.state THEN s.rest_until END,
            CASE WHEN p_strip ? 'relaidOn' THEN (p_strip ->> 'relaidOn')::date ELSE s.relaid_on END, v_me, v_said)
    ON CONFLICT (id) DO UPDATE SET number = excluded.number, surface = excluded.surface, state = excluded.state, state_since = excluded.state_since,
      rest_until = excluded.rest_until, relaid_on = excluded.relaid_on, said_by = excluded.said_by, said_at = greatest(excluded.said_at, x.said_at);
  EXCEPTION
    WHEN unique_violation THEN RETURN 'number_taken';
    WHEN check_violation OR not_null_violation OR data_exception THEN RETURN 'strip_invalid';
  END;
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Which strip a match is on; no strip takes the last choice back. Whatever state the strip is in but retired:
 * a resting one is his to use. `stands` is false for one that arrived after a later word.
 * → done | already | not_permitted | no_such_match | not_cricket | no_such_strip | strip_retired | choice_invalid | too_old
 */
CREATE OR REPLACE FUNCTION match_strip_choose(p_id uuid, p_match uuid, p_strip uuid, p_held_ms bigint) RETURNS TABLE (code text, stands boolean) AS $$
DECLARE
  g ground%ROWTYPE; s ground_strip%ROWTYPE; c match_strip%ROWTYPE; v_sport text; v_me uuid := app_user_id(); v_said timestamptz;
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT m.sport INTO v_sport FROM match m WHERE m.id = p_match;
  SELECT x.* INTO g FROM ground x JOIN match m ON m.ground_id = x.id WHERE m.id = p_match;
  IF v_me IS NULL OR g.id IS NULL THEN RETURN QUERY SELECT 'no_such_match', false; RETURN; END IF;
  IF app_pad_scoped() OR NOT app_can('facility.manage', g.school_id, '*', nil, nil) THEN RETURN QUERY SELECT 'not_permitted', false; RETURN; END IF;
  IF p_id IS NULL THEN RETURN QUERY SELECT 'choice_invalid', false; RETURN; END IF;
  IF p_held_ms > 31 * 86400000::bigint THEN RETURN QUERY SELECT 'too_old', false; RETURN; END IF;
  IF v_sport <> 'cricket' THEN RETURN QUERY SELECT 'not_cricket', false; RETURN; END IF;

  -- One at a time on the square: the lock ground_strip_put() takes, on the strip's own ground.
  IF p_strip IS NOT NULL THEN
    SELECT * INTO s FROM ground_strip x WHERE x.id = p_strip AND x.kind = 'strip' AND x.ground_id IN (g.id, g.parent_id);
    IF s.id IS NULL THEN RETURN QUERY SELECT 'no_such_strip', false; RETURN; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('ground_strip:' || s.ground_id, 0));
    SELECT * INTO s FROM ground_strip x WHERE x.id = p_strip;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('match_strip:' || p_match, 0));
  SELECT * INTO c FROM match_strip x WHERE x.id = p_id;
  IF c.id IS NOT NULL THEN
    IF c.match_id <> p_match OR c.said_by <> v_me OR c.strip_id IS DISTINCT FROM p_strip THEN RETURN QUERY SELECT 'choice_invalid', false; RETURN; END IF;
    RETURN QUERY SELECT 'already', NOT EXISTS (SELECT 1 FROM match_strip n WHERE n.match_id = p_match AND (n.said_at, n.received_at, n.id) > (c.said_at, c.received_at, c.id)); RETURN;
  END IF;
  IF s.state = 'retired' THEN RETURN QUERY SELECT 'strip_retired', false; RETURN; END IF;

  v_said := now() - make_interval(secs => greatest(coalesce(p_held_ms, 0), 0) / 1000.0);
  SELECT * INTO c FROM match_strip x WHERE x.match_id = p_match ORDER BY x.said_at DESC, x.received_at DESC, x.id DESC LIMIT 1;
  IF c.strip_id IS NOT DISTINCT FROM p_strip THEN RETURN QUERY SELECT 'already', true; RETURN; END IF;
  -- His own next tap is never put before his last, whatever a slow answer made of the times.
  IF c.said_by = v_me AND c.received_at > now() - interval '2 minutes' AND c.said_at BETWEEN v_said AND v_said + interval '1 minute' THEN v_said := c.said_at + interval '1 millisecond'; END IF;
  INSERT INTO match_strip (id, match_id, strip_id, said_by, said_at) VALUES (p_id, p_match, p_strip, v_me, v_said);
  RETURN QUERY SELECT 'done', c.id IS NULL OR v_said >= c.said_at;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The square and the nets of the grounds whose strips this person may read: each strip, what was last said of it, the
 * day it was last played on and the legal balls of that match, the balls and matches of this year, and the next match
 * it is down for. A year back and no further. Nobody else is answered: 42501.
 */
CREATE OR REPLACE FUNCTION ground_strip_list(p_ground uuid)
RETURNS TABLE (id uuid, ground_id uuid, kind text, number smallint, surface text, state text, state_since date, rest_until date, relaid_on date, said_by text, said_at timestamptz,
               last_on date, last_balls integer, year_balls integer, year_matches integer, next_match uuid, next_at timestamptz, next_side text) AS $$
DECLARE v_grounds uuid[]; v_keeps uuid[]; nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  IF app_user_id() IS NOT NULL AND NOT app_pad_scoped() THEN
    SELECT array_agg(g.id), array_agg(g.id) FILTER (WHERE k.keeps) INTO v_grounds, v_keeps FROM ground g
      JOIN (SELECT x.id, app_can('facility.manage', x.id, '*', nil, nil) AS keeps, app_can('team.training.run', x.id, '*', nil, nil) AS runs FROM school x) k ON k.id = g.school_id
     WHERE (k.keeps OR k.runs) AND (p_ground IS NULL OR g.id = p_ground);
  END IF;
  IF v_grounds IS NULL THEN RAISE EXCEPTION 'not_permitted' USING ERRCODE = 'insufficient_privilege'; END IF;
  RETURN QUERY
  WITH chosen AS MATERIALIZED (
    SELECT c.strip_id, m.id AS match_id, m.starts_at, m.status, sa_date(m.starts_at) AS day, sa_date(fixture_ends_at(m.starts_at, m.sport, m.format, m.overs) - interval '1 second') AS last_day,
           m.school_id, m.team_code
      FROM match_strip_standing(v_grounds) c JOIN match m ON m.id = c.match_id
  ), played AS MATERIALIZED (
    -- A match of several days was last on it the day its last ball was bowled.
    SELECT c.strip_id, c.match_id, c.starts_at, b.balls, greatest(c.day, least(c.last_day, sa_date(b.last_at))) AS day
      FROM chosen c CROSS JOIN LATERAL (SELECT sum(l.legal_balls)::integer AS balls, max(l.last_ball_at) AS last_at FROM match_live_score l WHERE l.match_id = c.match_id) b
     WHERE c.day >= least(date_trunc('year', sa_today())::date, sa_today() - 365) AND b.balls > 0
  )
  SELECT s.id, s.ground_id, s.kind, s.number, s.surface, s.state, s.state_since, s.rest_until, s.relaid_on,
         CASE WHEN s.ground_id = ANY (v_keeps) THEN (SELECT u.name FROM app_user u WHERE u.id = s.said_by) END, s.said_at,
         l.day, l.balls, coalesce(y.balls, 0)::integer, coalesce(y.n, 0)::integer, n.match_id, n.starts_at,
         CASE WHEN n.school_id = g.school_id THEN n.team_code ELSE fixture_side_label(n.school_id, n.team_code) END
    FROM ground_strip s JOIN ground g ON g.id = s.ground_id
    LEFT JOIN LATERAL (SELECT p.day, p.balls FROM played p WHERE p.strip_id = s.id ORDER BY p.day DESC, p.starts_at DESC, p.match_id LIMIT 1) l ON true
    LEFT JOIN LATERAL (SELECT sum(p.balls) AS balls, count(*) AS n FROM played p WHERE p.strip_id = s.id AND p.day >= date_trunc('year', sa_today())::date) y ON true
    LEFT JOIN LATERAL (SELECT c.* FROM chosen c WHERE c.strip_id = s.id AND c.status = 'scheduled' AND c.day >= sa_today() ORDER BY c.starts_at, c.match_id LIMIT 1) n ON true
   WHERE s.ground_id = ANY (v_grounds)
   ORDER BY s.ground_id, s.kind DESC, s.state = 'retired', s.number, s.id;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Every choice of a strip for the matches of the last 60 days and to come, newest first, by whom, for facility.manage at the ground's school alone: nothing for anybody else. */
CREATE OR REPLACE FUNCTION match_strip_list(p_ground uuid) RETURNS TABLE (id uuid, match_id uuid, strip_id uuid, said_by text, said_at timestamptz, stands boolean) AS $$
DECLARE v_grounds uuid[]; nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  IF app_user_id() IS NOT NULL AND NOT app_pad_scoped() THEN
    SELECT array_agg(g.id) INTO v_grounds FROM ground g
      JOIN (SELECT x.id FROM school x WHERE app_can('facility.manage', x.id, '*', nil, nil)) k ON k.id = g.school_id
     WHERE p_ground IS NULL OR p_ground IN (g.id, g.parent_id);
  END IF;
  RETURN QUERY
  SELECT c.id, c.match_id, c.strip_id, (SELECT u.name FROM app_user u WHERE u.id = c.said_by), c.said_at,
         -- (a match that has moved to another ground is on no strip of the old one)
         row_number() OVER (PARTITION BY c.match_id ORDER BY c.said_at DESC, c.received_at DESC, c.id DESC) = 1 AND (s.id IS NULL OR s.ground_id IN (g.id, g.parent_id))
    FROM match_strip c JOIN match m ON m.id = c.match_id JOIN ground g ON g.id = m.ground_id LEFT JOIN ground_strip s ON s.id = c.strip_id
   WHERE m.ground_id = ANY (v_grounds) AND m.starts_at > now() - interval '60 days'
   ORDER BY c.said_at DESC, c.received_at DESC, c.id DESC;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; t text; r text; p record;
  app constant text[] := ARRAY['ground_strip_put(uuid,uuid,jsonb,bigint)', 'match_strip_choose(uuid,uuid,uuid,bigint)', 'ground_strip_list(uuid)', 'match_strip_list(uuid)'];
  own constant text[] := ARRAY['match_strip_kept()', 'ground_strip_kept()', 'match_strip_standing(uuid[])'];
  tables constant text[] := ARRAY['ground_strip', 'match_strip'];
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
      RAISE EXCEPTION 'db/234: % is not a pinned definer for the application alone', f;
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
      RAISE EXCEPTION 'db/234: % is reachable by somebody other than its owner', t;
    END IF;
  END LOOP;
END $grants$;
