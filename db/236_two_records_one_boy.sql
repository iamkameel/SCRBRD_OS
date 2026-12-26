-- ══════════════════════════════════════════════════════════════════
--  236 · Two records, one boy
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. The design is docs/design/JOINING_TWO_RECORDS.md, slice 1 (§9),
-- approved whole by Kameel on 26 Dec 2026. A join is for one boy entered twice at
-- one school, proved by his identity number, and never for two boys.
--
-- NOTHING MOVES. A join is one row that says two records are one boy. One is kept;
-- the other is closed to anything new. No ball, sheet, consent, concern or log is
-- written, so a finished book replays as it did, and an undo is exact.
--
--   + player_join, player_join_event, player_join_sorted   no policy and no
--       privilege: functions only. The last two are append-only.
--   + player_join_ask(), player_join_decide(), player_join_undo(), player_join_sort()
--   + player_join_holds(), player_joins(), player_joined_into(), player_join_stops(), injury_kept()
--   + player_kept(), player_ids()   who stands for him, and every id that is him.
--   + player_join_reads()   staff read both records as one; his own family, and he
--       himself, read the one that is his as it was, until the parent's own screens
--       (slice 2). The limit on every ball counts both, whoever scores.
--   + a guard, on each table something new could land on, that refuses a row naming
--       a closed record. NOT on a ball (none is ever refused), an injury's review,
--       anything taken away, or the raising of a concern.
--   ~ what protects him holds on both records from the join, and after an undo until
--       the office has said whose each entry is: his name off public pages, an open
--       injury, hurt off the field, his overs and loads, a removed parent. Each
--       function that answers one of these is taken from the version in place.
--
-- No function here reads a concern, and none says a pair touches one (§6).
-- Not here (later slices): one total, a merged file, a carried link, any notice to a
-- family, a pair where the closed record has a parent or a sign-in.
--
-- Needs db/235: pasted after it, and before db/238, in number order (and db/232's keys,
-- in the API, before a join can be decided). Safe to run twice, alone or with the others.

SET lock_timeout = '5s';

DO $needs$
BEGIN
  IF to_regclass('player_identity_number') IS NULL OR to_regprocedure('hurt_off_now()') IS NULL OR to_regclass('boarder') IS NULL
     OR to_regprocedure('family_register_try(uuid,uuid,text,date,uuid,bytea,text)') IS NULL OR to_regprocedure('hurt_prompt_watch()') IS NULL THEN
    RAISE EXCEPTION 'db/236: db/226, db/232, db/233 or db/235 is missing; apply them first';
  END IF;
END $needs$;

-- ── 1 · The join ───────────────────────────────────────────────────
-- No foreign keys to player, as identity_number_use: a row outlives whom it names.
CREATE TABLE IF NOT EXISTS player_join (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id        uuid NOT NULL,
  kept_id          uuid NOT NULL,
  joined_id        uuid NOT NULL CHECK (joined_id <> kept_id),
  state            text NOT NULL DEFAULT 'asked'
                   CHECK (state IN ('asked', 'joined', 'suspended', 'undone', 'refused', 'withdrawn', 'lapsed')),
  asked_by         uuid NOT NULL,
  asked_at         timestamptz NOT NULL DEFAULT now(),
  -- A word from outside the office, for each record (P8).
  kept_form        text NOT NULL CHECK (kept_form IN ('admission', 'parent')),
  kept_form_name   text NOT NULL CHECK (length(btrim(kept_form_name)) BETWEEN 2 AND 120),
  kept_form_on     date NOT NULL,
  joined_form_name text NOT NULL CHECK (length(btrim(joined_form_name)) BETWEEN 2 AND 120),
  joined_form_on   date NOT NULL,
  decided_by       uuid,
  joined_at        timestamptz,
  was_team         text,
  was_squad_no     smallint,
  undo_by          uuid,
  undo_why         text CHECK (undo_why IN ('two_boys', 'not_sure', 'by_mistake')),
  undone_by        uuid,
  undone_at        timestamptz,
  CONSTRAINT player_join_two_people CHECK (decided_by <> asked_by AND undone_by <> undo_by),
  CONSTRAINT player_join_stands CHECK ((state IN ('joined', 'suspended', 'undone')) = (joined_at IS NOT NULL)
    AND (joined_at IS NULL) = (decided_by IS NULL) AND (state = 'undone') = (undone_at IS NOT NULL)
    AND (undone_at IS NULL) = (undone_by IS NULL) AND (undo_by IS NULL) = (undo_why IS NULL))
);
COMMENT ON TABLE player_join IS
  'db/236: two records at one school are one boy. One row; nothing else about his past is written. Functions only. docs/design/JOINING_TWO_RECORDS.md';
CREATE UNIQUE INDEX IF NOT EXISTS player_join_one_kept ON player_join (kept_id) WHERE state IN ('asked', 'joined', 'suspended');
CREATE UNIQUE INDEX IF NOT EXISTS player_join_one_joined ON player_join (joined_id) WHERE state IN ('asked', 'joined', 'suspended');
CREATE INDEX IF NOT EXISTS player_join_school ON player_join (school_id, state);
ALTER TABLE player_join ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON player_join FROM PUBLIC, scrbrd_app;

CREATE TABLE IF NOT EXISTS player_join_event (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  join_id uuid NOT NULL REFERENCES player_join(id),
  at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  by_id   uuid,
  by_name text,
  what    text NOT NULL CHECK (what IN ('asked', 'not_proved', 'decided', 'refused', 'withdrawn', 'lapsed', 'suspended', 'undo_asked', 'undo_dropped', 'undone', 'sorted')),
  why     text
);
CREATE INDEX IF NOT EXISTS player_join_event_join ON player_join_event (join_id, at);
ALTER TABLE player_join_event ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON player_join_event FROM PUBLIC, scrbrd_app;

-- Whose an entry written while they were one is. The latest row for an entry stands.
CREATE TABLE IF NOT EXISTS player_join_sorted (
  seq          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  join_id      uuid NOT NULL REFERENCES player_join(id),
  kind         text NOT NULL CHECK (kind IN ('injury', 'hurt_off', 'load', 'overs', 'breach')),
  entry_id     uuid NOT NULL,
  whose        uuid NOT NULL,
  checked_with text NOT NULL CHECK (length(btrim(checked_with)) BETWEEN 2 AND 120),
  by_id        uuid NOT NULL,
  at           timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS player_join_sorted_entry ON player_join_sorted (join_id, kind, entry_id, seq DESC);
ALTER TABLE player_join_sorted ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON player_join_sorted FROM PUBLIC, scrbrd_app;

CREATE OR REPLACE FUNCTION player_join_log_kept() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (db/236)', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_log_kept() FROM PUBLIC;

-- What was asked and proved never changes; a join only goes forward.
CREATE OR REPLACE FUNCTION player_join_forward() RETURNS trigger AS $$
BEGIN
  IF (NEW.id, NEW.school_id, NEW.kept_id, NEW.joined_id, NEW.asked_by, NEW.asked_at, NEW.kept_form, NEW.kept_form_name, NEW.kept_form_on, NEW.joined_form_name, NEW.joined_form_on)
     IS DISTINCT FROM (OLD.id, OLD.school_id, OLD.kept_id, OLD.joined_id, OLD.asked_by, OLD.asked_at, OLD.kept_form, OLD.kept_form_name, OLD.kept_form_on, OLD.joined_form_name, OLD.joined_form_on)
     OR (OLD.joined_at IS NOT NULL AND (NEW.joined_at, NEW.decided_by, NEW.was_team, NEW.was_squad_no) IS DISTINCT FROM (OLD.joined_at, OLD.decided_by, OLD.was_team, OLD.was_squad_no))
     OR NOT (NEW.state = OLD.state AND OLD.state IN ('joined', 'suspended') OR (OLD.state, NEW.state) IN (('asked', 'joined'), ('asked', 'refused'), ('asked', 'withdrawn'), ('asked', 'lapsed'),
             ('joined', 'suspended'), ('joined', 'undone'), ('suspended', 'undone'))) THEN
    RAISE EXCEPTION 'player_join only goes forward (db/236)' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_forward() FROM PUBLIC;

DO $logs$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['player_join', 'player_join_event', 'player_join_sorted'] LOOP
    IF t <> 'player_join' THEN
      EXECUTE format('CREATE OR REPLACE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION player_join_log_kept()', t || '_kept', t);
    ELSE
      EXECUTE 'CREATE OR REPLACE TRIGGER player_join_kept BEFORE UPDATE ON player_join FOR EACH ROW EXECUTE FUNCTION player_join_forward()';
    END IF;
    EXECUTE format('CREATE OR REPLACE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION player_join_log_kept()', t || '_never_gone', t);
    EXECUTE format('CREATE OR REPLACE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION player_join_log_kept()', t || '_whole', t);
    EXECUTE format('ALTER TABLE %1$I ENABLE ALWAYS TRIGGER %2$I, ENABLE ALWAYS TRIGGER %3$I, ENABLE ALWAYS TRIGGER %4$I', t, t || '_kept', t || '_never_gone', t || '_whole');
  END LOOP;
END $logs$;

CREATE OR REPLACE FUNCTION player_join_say(p_join uuid, p_what text, p_why text DEFAULT NULL) RETURNS void AS $$
  INSERT INTO player_join_event (join_id, by_id, by_name, what, why)
  VALUES (p_join, app_user_id(), CASE WHEN app_user_id() IS NOT NULL THEN audit_person_label(app_user_id()) END, p_what, p_why)
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_say(uuid,text,text) FROM PUBLIC;

-- ── 2 · Which ids are this boy ─────────────────────────────────────
CREATE OR REPLACE FUNCTION player_kept(p_player uuid) RETURNS uuid AS $$
  SELECT coalesce((SELECT j.kept_id FROM player_join j WHERE j.joined_id = p_player AND j.state IN ('joined', 'suspended')), p_player)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_kept(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION player_ids(p_player uuid) RETURNS SETOF uuid AS $$
  SELECT player_kept(p_player)
  UNION SELECT j.joined_id FROM player_join j WHERE j.kept_id = player_kept(p_player) AND j.state IN ('joined', 'suspended')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_ids(uuid) FROM PUBLIC;

-- Each pair that is or was one, seen from each side.
CREATE OR REPLACE VIEW player_join_beside WITH (security_invoker = true) AS
  SELECT j.id AS join_id, w.player_id, w.other_id, j.undone_at IS NULL AS standing, j.joined_at AS from_at, j.undone_at AS to_at
    FROM player_join j CROSS JOIN LATERAL (VALUES (j.kept_id, j.joined_id), (j.joined_id, j.kept_id)) w(player_id, other_id)
   WHERE j.joined_at IS NOT NULL;
REVOKE ALL ON player_join_beside FROM PUBLIC, scrbrd_app;

-- One bowler's matches, found by his id: a join's reads never go through the whole ball log.
CREATE INDEX IF NOT EXISTS ball_event_bowler ON ball_event (bowler_id, match_id) WHERE bowler_id IS NOT NULL;

-- Everything that protects him, by the record it is written on. `during`: written
-- while the two were one. `closed_then`: his from before, and ended while they were
-- one, perhaps for the other boy; it holds again until it is sorted.
CREATE OR REPLACE VIEW player_join_entry WITH (security_invoker = true) AS
  WITH j AS (SELECT x.id AS join_id, w.src, x.joined_at AS a, coalesce(x.undone_at, 'infinity') AS b
               FROM player_join x CROSS JOIN LATERAL (VALUES (x.kept_id), (x.joined_id)) w(src) WHERE x.joined_at IS NOT NULL)
  SELECT j.join_id, j.src, 'injury'::text AS kind, i.id AS entry_id, i.created_at >= j.a AND i.created_at <= j.b AS during,
         i.created_at < j.a AND EXISTS (SELECT 1 FROM injury_review r WHERE r.injury_id = i.id AND r.reviewed_at >= j.a AND r.reviewed_at <= j.b
                                           AND (r.phase_after = 'cleared' OR NOT r.restricted_after)) AS closed_then
    FROM j JOIN injury i ON i.player_id = j.src
  UNION ALL
  SELECT j.join_id, j.src, 'hurt_off', h.id, h.received_at >= j.a AND h.received_at <= j.b,
         h.received_at < j.a AND h.ended_at IS NOT NULL AND h.ended_at >= j.a AND h.ended_at <= j.b
    FROM j JOIN hurt_off h ON h.player_id = j.src
  UNION ALL
  SELECT j.join_id, j.src, 'load', e.id, e.recorded_at >= j.a AND e.recorded_at <= j.b, false
    FROM j JOIN load_entry e ON e.player_id = j.src
  UNION ALL
  SELECT j.join_id, j.src, 'overs', b.match_id, b.during, false
    FROM j CROSS JOIN LATERAL (SELECT e.match_id, bool_or(e.server_ts >= j.a AND e.server_ts <= j.b) AS during FROM ball_event e WHERE e.bowler_id = j.src GROUP BY e.match_id) b
  UNION ALL
  SELECT j.join_id, j.src, 'breach', x.id, x.noticed_at >= j.a AND x.noticed_at <= j.b, false
    FROM j JOIN bowling_breach x ON x.bowler_id = j.src;
REVOKE ALL ON player_join_entry FROM PUBLIC, scrbrd_app;

CREATE OR REPLACE FUNCTION player_join_whose(p_join uuid, p_kind text, p_entry uuid) RETURNS uuid AS $$
  SELECT s.whose FROM player_join_sorted s WHERE s.join_id = p_join AND s.kind = p_kind AND s.entry_id = p_entry ORDER BY s.seq DESC LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_whose(uuid,text,uuid) FROM PUBLIC;

-- What counts for a boy beside what is on his own record. `again`: count it as open.
CREATE OR REPLACE VIEW player_join_hold WITH (security_invoker = true) AS
  SELECT b.player_id, b.other_id AS src, e.kind, e.entry_id, NOT b.standing AND e.closed_then AS again
    FROM player_join_beside b JOIN player_join_entry e ON e.join_id = b.join_id AND e.src = b.other_id
    CROSS JOIN LATERAL (SELECT player_join_whose(b.join_id, e.kind, e.entry_id) AS whose) w
   WHERE b.standing OR (e.during AND (w.whose IS NULL OR w.whose = b.player_id))
  UNION ALL
  SELECT b.player_id, b.player_id, e.kind, e.entry_id, true
    FROM player_join_beside b JOIN player_join_entry e ON e.join_id = b.join_id AND e.src = b.player_id
   WHERE NOT b.standing AND e.closed_then AND player_join_whose(b.join_id, e.kind, e.entry_id) IS NULL;
REVOKE ALL ON player_join_hold FROM PUBLIC, scrbrd_app;

-- What is on his record and was said to be the other boy's.
CREATE OR REPLACE VIEW player_join_away WITH (security_invoker = true) AS
  SELECT b.player_id, e.kind, e.entry_id
    FROM player_join_beside b JOIN player_join_entry e ON e.join_id = b.join_id AND e.src = b.player_id
   WHERE NOT b.standing AND e.during AND player_join_whose(b.join_id, e.kind, e.entry_id) = b.other_id;
REVOKE ALL ON player_join_away FROM PUBLIC, scrbrd_app;

-- Who reads the two as one: staff, by the capability itself. His own family, and he
-- himself, read the record that is his as it was. A ball's own count (in a trigger)
-- and SCRBRD's own work read both, whoever holds the pad.
CREATE OR REPLACE FUNCTION player_join_reads(p_player uuid, p_kind text) RETURNS boolean AS $$
  SELECT pg_trigger_depth() > 0 OR app_user_id() IS NULL OR NOT (injury_writer_is_family(p_player) OR EXISTS (SELECT 1 FROM app_user u WHERE u.id = app_user_id() AND u.player_id = p_player))
      -- About nobody named: a link to a child never answers this, and a post at the school does.
      OR coalesce((SELECT app_can(CASE WHEN p_kind IN ('injury', 'hurt_off') THEN 'medical.status.read' ELSE 'player.workload.read' END, p.school_id, p.team_code, NULL::uuid, '00000000-0000-0000-0000-000000000000'::uuid) FROM player p WHERE p.id = player_kept(p_player)), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_reads(uuid,text) FROM PUBLIC;

-- Both, for the reads below. A function, so that a school with no join reads as it
-- did: asked once, answered at once, and never planned into the query around it.
CREATE OR REPLACE FUNCTION player_join_moved(p_kind text) RETURNS TABLE (player_id uuid, src uuid, entry_id uuid, again boolean, away boolean) AS $$
#variable_conflict use_column
BEGIN
  IF NOT EXISTS (SELECT 1 FROM player_join j WHERE j.joined_at IS NOT NULL) THEN RETURN; END IF;
  RETURN QUERY WITH h AS MATERIALIZED (SELECT x.player_id, x.src, x.entry_id, x.again FROM player_join_hold x WHERE x.kind = p_kind),
         w AS MATERIALIZED (SELECT x.player_id, player_join_reads(x.player_id, p_kind) AS may
                              FROM (SELECT DISTINCT h.player_id FROM h) x)
         SELECT h.player_id, h.src, h.entry_id, h.again, false FROM h JOIN w ON w.player_id = h.player_id AND w.may
     UNION ALL SELECT a.player_id, a.player_id, a.entry_id, false, true FROM player_join_away a WHERE a.kind = p_kind;
END $$ LANGUAGE plpgsql STABLE ROWS 2 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_moved(text) FROM PUBLIC;

-- ── 3 · His overs and loads, both records' ─────────────────────────
-- Each as the view it stands on, with the other record's rows under his id.
CREATE OR REPLACE VIEW bowler_over_counted WITH (security_invoker = true) AS
  SELECT o.match_id, o.innings, o.bowler_id, o.school_id, o.over_no, o.bowled_on, o.legal_balls, o.deliveries FROM bowler_over o
   WHERE NOT EXISTS (SELECT 1 FROM player_join_moved('overs') a WHERE a.away AND a.player_id = o.bowler_id AND a.entry_id = o.match_id)
  UNION ALL
  SELECT o.match_id, o.innings, h.player_id, o.school_id, o.over_no, o.bowled_on, o.legal_balls, o.deliveries FROM player_join_moved('overs') h
   CROSS JOIN LATERAL (SELECT * FROM bowler_over x WHERE x.match_id = h.entry_id AND x.bowler_id = h.src OFFSET 0) o WHERE NOT h.away;
REVOKE ALL ON bowler_over_counted FROM PUBLIC, scrbrd_app;

CREATE OR REPLACE VIEW bowler_spell_counted WITH (security_invoker = true) AS
  SELECT s.match_id, s.bowler_id, s.overs, s.bowled_on FROM bowler_spell s
   WHERE NOT EXISTS (SELECT 1 FROM player_join_moved('overs') a WHERE a.away AND a.player_id = s.bowler_id AND a.entry_id = s.match_id)
  UNION ALL
  SELECT s.match_id, h.player_id, s.overs, s.bowled_on FROM player_join_moved('overs') h
   CROSS JOIN LATERAL (SELECT * FROM bowler_spell x WHERE x.match_id = h.entry_id AND x.bowler_id = h.src OFFSET 0) s WHERE NOT h.away;
REVOKE ALL ON bowler_spell_counted FROM PUBLIC, scrbrd_app;

CREATE OR REPLACE VIEW bowling_breach_counted WITH (security_invoker = true) AS
  SELECT x.id, x.bowler_id, x.bowled_on, x.retracted_at FROM bowling_breach x
   WHERE NOT EXISTS (SELECT 1 FROM player_join_moved('breach') a WHERE a.away AND a.player_id = x.bowler_id AND a.entry_id = x.id)
  UNION ALL
  SELECT x.id, h.player_id, x.bowled_on, x.retracted_at FROM player_join_moved('breach') h JOIN bowling_breach x ON x.id = h.entry_id WHERE NOT h.away;
REVOKE ALL ON bowling_breach_counted FROM PUBLIC, scrbrd_app;

CREATE OR REPLACE VIEW load_entry_counted WITH (security_invoker = true) AS
  SELECT e.id, e.school_id, e.player_id, e.sport_code, e.unit_code, e.kind, e.training_session_id, e.on_date, e.band, e.units, e.rpe, e.minutes,
         e.recorded_by, e.recorded_as, e.recorded_at, e.supersedes, e.taken_back_at FROM load_entry e
   WHERE NOT EXISTS (SELECT 1 FROM player_join_moved('load') a WHERE a.away AND a.player_id = e.player_id AND a.entry_id = e.id)
  UNION ALL
  -- Its own group, so a session on both records counts twice rather than once.
  SELECT e.id, e.school_id, h.player_id, e.sport_code, e.unit_code, 'other record: ' || e.kind, NULL, e.on_date, e.band, e.units, e.rpe, e.minutes,
         e.recorded_by, e.recorded_as, e.recorded_at, e.supersedes, e.taken_back_at
    FROM player_join_moved('load') h JOIN load_entry e ON e.id = h.entry_id WHERE NOT h.away;
REVOKE ALL ON load_entry_counted FROM PUBLIC, scrbrd_app;

-- One day's overs: as counted, or, for a boy who is or was in a join, both records'.
CREATE OR REPLACE FUNCTION player_day_overs(p_player uuid, p_on date, p_his integer) RETURNS integer AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM player_join j WHERE j.joined_at IS NOT NULL AND p_player IN (j.kept_id, j.joined_id)) THEN RETURN p_his; END IF;
  RETURN (SELECT count(*)::integer FROM bowler_over_counted o WHERE o.bowler_id = p_player AND o.bowled_on = p_on);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_day_overs(uuid,date,integer) FROM PUBLIC;

DO $load$
DECLARE v text := pg_get_viewdef('load_day'::regclass);
BEGIN
  IF v ~ 'load_entry_counted' AND v ~ 'bowler_over_counted' THEN RETURN; END IF;
  IF (SELECT count(*) FROM regexp_matches(v, 'FROM load_entry e(_1)?\M', 'g')) <> 1 OR (SELECT count(*) FROM regexp_matches(v, 'FROM bowler_over o\M', 'g')) <> 1 THEN
    RAISE EXCEPTION 'db/236: load_day is not the view this file was written against; look before replacing it';
  END IF;
  v := regexp_replace(regexp_replace(v, 'FROM load_entry (e(_1)?)\M', 'FROM load_entry_counted \1'), 'FROM bowler_over o\M', 'FROM bowler_over_counted o');
  EXECUTE 'CREATE OR REPLACE VIEW load_day WITH (security_invoker = true) AS ' || v;
END $load$;

-- Pace on either record is pace: the limit that binds is the stricter. The app's to
-- call, because bowling_directive_for() runs as its caller; it says yes or no.
CREATE OR REPLACE FUNCTION player_pace_beside(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM player_join_beside b JOIN player o ON o.id = b.other_id
                  WHERE b.player_id = p_player AND b.standing AND player_join_reads(p_player, 'overs') AND (o.bowling_style IS NULL OR o.bowling_style IN ('F', 'M')))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_pace_beside(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION player_pace_beside(uuid) TO scrbrd_app;

-- ── 4 · His name on public pages ───────────────────────────────────
-- Held on both records after every join, until a competent person says yes again.
-- A no or a mark on either is his. After an undo each record waits for a yes of its
-- own, and a no or a mark given while they were one stays on both.
CREATE OR REPLACE FUNCTION player_name_held_since(p_player uuid) RETURNS timestamptz AS $$
  SELECT max(b.from_at) FROM player_join_beside b WHERE b.player_id = p_player
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_name_held_since(uuid) FROM PUBLIC;

DO $names$
DECLARE v text; v_def text; v_was constant text := '''by'',        x.given_by,';
BEGIN
  SELECT p.prosrc, pg_get_functiondef(p.oid) INTO v, v_def FROM pg_proc p WHERE p.oid = 'public_name_facts(uuid,text,date,text)'::regprocedure;
  IF position('player_name_held_since' IN v) = 0 THEN
    IF md5(v) <> 'd6b5748fdee3ef625a0080f3a374f511' OR (length(v) - length(replace(v, v_was, ''))) / length(v_was) <> 2 THEN
      RAISE EXCEPTION 'db/236: public_name_facts() is not the body this file was written against (%)', md5(v);
    END IF;
    EXECUTE replace(replace(v_def, 'FUNCTION public.public_name_facts(', 'FUNCTION public.public_name_facts_own('), v_was, '''seq'', x.seq, ' || v_was);
    REVOKE ALL ON FUNCTION public_name_facts_own(uuid,text,date,text) FROM PUBLIC;
  END IF;
END $names$;

CREATE OR REPLACE FUNCTION public_name_facts(p_player uuid, p_side text, p_on date, p_surface text) RETURNS jsonb AS $$
DECLARE v jsonb := public_name_facts_own(p_player, p_side, p_on, p_surface); v_held timestamptz := player_name_held_since(p_player); v_yes jsonb;
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;
  IF v_held IS NULL THEN
    RETURN jsonb_set(v, '{consents}', coalesce((SELECT jsonb_agg(c.x - 'seq' ORDER BY c.n) FROM jsonb_array_elements(v -> 'consents') WITH ORDINALITY c(x, n)), '[]'));
  END IF;
  SELECT coalesce(jsonb_agg(c.x - 'seq' ORDER BY c.x ->> 'givenOn', (c.x ->> 'seq')::bigint), '[]') INTO v_yes FROM (
    SELECT e.x FROM jsonb_array_elements(v -> 'consents') e(x) JOIN public_name_consent r ON r.seq = (e.x ->> 'seq')::bigint
     WHERE r.ended_on IS NOT NULL OR r.recorded_at >= v_held
    UNION
    SELECT e.x FROM player_join_beside b CROSS JOIN LATERAL jsonb_array_elements(public_name_facts_own(b.other_id, p_side, p_on, p_surface) -> 'consents') e(x)
      JOIN public_name_consent r ON r.seq = (e.x ->> 'seq')::bigint
     WHERE b.player_id = p_player AND CASE WHEN r.ended_on IS NULL THEN b.standing AND r.recorded_at >= v_held ELSE b.standing OR r.ended_at BETWEEN b.from_at AND b.to_at END) c;
  RETURN v || jsonb_build_object('consents', v_yes, 'neverPublic', (v ->> 'neverPublic')::boolean OR EXISTS (
    SELECT 1 FROM player_join_beside b JOIN player_never_public m ON m.player_id = b.other_id
     WHERE b.player_id = p_player AND (m.ended_on IS NULL OR m.ended_on > p_on) AND (b.standing OR m.set_at BETWEEN b.from_at AND b.to_at)));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · An injury, or hurt off the field ───────────────────────────
-- For staff who may read a boy's availability: what the other record holds that
-- stops him (`away` false), and what is on his own that is not his (`away` true).
-- Never what the injury is.
CREATE OR REPLACE FUNCTION player_join_stops()
RETURNS TABLE (player_id uuid, school_id uuid, injury_id uuid, rtw_date date, restricted boolean, is_open boolean, away boolean) AS $$
  SELECT p.id, p.school_id, x.injury_id, x.rtw_date, x.restricted, x.is_open, x.away
    FROM (SELECT h.player_id, i.id AS injury_id, i.rtw_date, bool_or(i.restricted OR h.again) AS restricted, bool_or(i.phase <> 'cleared' OR h.again) AS is_open, false AS away
            FROM player_join_moved('injury') h JOIN injury i ON i.id = h.entry_id WHERE NOT h.away GROUP BY h.player_id, i.id
          UNION ALL SELECT a.player_id, a.entry_id, NULL, false, false, true FROM player_join_moved('injury') a WHERE a.away) x
    JOIN player p ON p.id = x.player_id
   WHERE (x.away OR x.restricted OR x.is_open) AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND app_can('medical.status.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_stops() FROM PUBLIC;

-- Whose list an injury is on: the kept boy's, to somebody who keeps his medical record; as written, to anyone else.
CREATE OR REPLACE FUNCTION injury_kept(p_injury uuid) RETURNS uuid AS $$
  SELECT CASE WHEN app_can('medical.write', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid) THEN p.id ELSE i.player_id END
    FROM injury i JOIN player p ON p.id = player_kept(i.player_id) WHERE i.id = p_injury
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION injury_kept(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION injury_kept(uuid) TO scrbrd_app;

DO $hurt$
DECLARE v text;
BEGIN
  SELECT md5(p.prosrc) INTO v FROM pg_proc p WHERE p.oid = 'hurt_off_now()'::regprocedure;
  IF v NOT IN ('01248e4f36c7aa0500f7cfee18e5c5dd', '1a874eb67161561a9017ac97b46431fd') THEN RAISE EXCEPTION 'db/236: hurt_off_now() is not the body this file was written against (%)', v; END IF;
END $hurt$;
CREATE OR REPLACE FUNCTION hurt_off_now() RETURNS TABLE (player_id uuid, school_id uuid) AS $$
  SELECT DISTINCT p.id, h.school_id
    FROM (SELECT x.id, x.player_id FROM hurt_off x
           WHERE x.ended_at IS NULL AND NOT EXISTS (SELECT 1 FROM player_join_moved('hurt_off') a WHERE a.away AND a.entry_id = x.id AND a.player_id = x.player_id)
          UNION SELECT x.id, j.player_id FROM player_join_moved('hurt_off') j JOIN hurt_off x ON x.id = j.entry_id WHERE NOT j.away AND (x.ended_at IS NULL OR j.again)) o
    JOIN hurt_off h ON h.id = o.id JOIN player p ON p.id = o.player_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL
     AND EXISTS (SELECT 1 FROM team_membership t WHERE t.player_id = p.id AND t.school_id = h.school_id AND t.left_on IS NULL)
     AND feature_enabled('injuries', h.school_id, app_user_id())
     AND app_can('medical.status.read', h.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 6 · The bodies that ask, each as it stands ─────────────────────
-- fn, the md5 of the body it was written against, and pairs of old and new words.
CREATE TEMP TABLE _db236_edit (n serial, fn text, was text, old text, new text) ON COMMIT PRESERVE ROWS;
INSERT INTO _db236_edit (fn, was, old, new) VALUES
  ('bowling_directive_for(uuid,date)', '0a6c078264de0289f467393c1d286aab', $o$(p.bowling_style IS NULL OR p.bowling_style IN ('F','M'))$o$, $o$(p.bowling_style IS NULL OR p.bowling_style IN ('F','M') OR player_pace_beside(p.id))$o$),
  ('workload(text)', 'af9907b86972042ed1811662a5cc62bf', 'FROM bowler_over o', 'FROM bowler_over_counted o'),
  ('workload(text)', 'af9907b86972042ed1811662a5cc62bf', 'FROM bowler_spell s', 'FROM bowler_spell_counted s'),
  ('workload(text)', 'af9907b86972042ed1811662a5cc62bf', 'FROM bowling_breach x', 'FROM bowling_breach_counted x'),
  ('bowler_day(date,text)', 'cf3b81c9b1418b82556385a610f0cbbd', 'FROM bowler_over o', 'FROM bowler_over_counted o'),
  -- On every ball, so a boy in no join is counted as he was.
  ('bowling_breach_watch()', 'af8cd7ea383f43e5c687db3b912ee4d7', 'IF FOUND AND d.max_overs_per_day IS NOT NULL', $o$v_own := v_day_overs; v_day_overs := player_day_overs(NEW.bowler_id, v_day, v_day_overs);
  IF v_day IS NOT NULL AND d.max_overs_per_day IS NOT NULL$o$),
  ('bowling_breach_watch()', 'af8cd7ea383f43e5c687db3b912ee4d7', 'v_day date; v_day_overs int;', 'v_day date; v_day_overs int; v_own int;'),
  -- A notice of the two together goes to the staff of his side; one of his own overs, to his family too, as before.
  ('bowling_breach_watch()', 'af8cd7ea383f43e5c687db3b912ee4d7', $o$'player.workload.read', false, 'match', NEW.match_id, NEW.bowler_id)
      RETURNING id INTO v_id;
      UPDATE bowling_breach SET notice_id = v_id WHERE id = v_b;
    ELSE
      UPDATE bowling_breach SET retracted_at = NULL, overs = v_day_overs$o$, $o$CASE WHEN v_day_overs > v_own THEN 'player.roster.read' ELSE 'player.workload.read' END, false, 'match', NEW.match_id, NEW.bowler_id)
      RETURNING id INTO v_id;
      UPDATE bowling_breach SET notice_id = v_id WHERE id = v_b;
    ELSE
      UPDATE bowling_breach SET retracted_at = NULL, overs = v_day_overs$o$),
  ('bowling_breach_retract()', '28655f6d18039d7da55f5b3a6ab57ffb', '(SELECT count(*) FROM bowler_over o WHERE o.bowler_id = r.bowler_id AND o.bowled_on = r.bowled_on)',
   'player_day_overs(r.bowler_id, r.bowled_on, (SELECT count(*) FROM bowler_over o WHERE o.bowler_id = r.bowler_id AND o.bowled_on = r.bowled_on)::integer)'),
  -- A boy closed into another is on no side: his entry still stands, and is ended, by who may end the kept boy's.
  ('hurt_off_list(uuid)', 'ae3e67cabb8593125e344a9a1c5ea195', 't.player_id = h.player_id', 't.player_id = player_kept(h.player_id)'),
  ('hurt_off_end(uuid,text,uuid)', '84e6c0196e3f21dda1498a0084614eaa', 'i.player_id = h.player_id', 'i.player_id IN (SELECT player_ids(h.player_id))'),
  ('injury_write_refusal(uuid,uuid)', 'ce03c21f3e2dc4add6c29f3893cd157d', 'WHERE p.id = p_player', 'WHERE p.id = player_kept(p_player)'),
  -- His injury reviewed there is told to the side he plays for; a boy on no side is the school's, and no longer an error.
  ('notify_injury()', 'be071c262a051dab97c24245d1f0fd7c', 'WHERE id = NEW.player_id;', 'WHERE id = player_kept(NEW.player_id);'),
  ('notify_injury()', 'be071c262a051dab97c24245d1f0fd7c', 'p.team_code, ''team'', ''injury'',', 'p.team_code, CASE WHEN p.team_code IS NULL THEN ''school'' ELSE ''team'' END, ''injury'','),
  ('injury_review_record(uuid,text,boolean,date,date,text)', 'f2690d7f218f9d53d88d654dff427346', 'WHERE p.id = i.player_id)', 'WHERE p.id = player_kept(i.player_id))'),
  -- An injury open on the closed record stays on the physio's list, and is not a leaver's.
  ('injury_worklist()', '0e1f8e337b34767d48befe2a907bfc1d', 'WHERE p.id = i.player_id)', 'WHERE p.id = injury_kept(i.id))'),
  ('injury_worklist()', '0e1f8e337b34767d48befe2a907bfc1d', 'm.player_id = i.player_id', 'm.player_id = injury_kept(i.id)'),
  -- Asked of every row of a leaver's reads, so only one who reads as left is looked up.
  ('player_departed_from(uuid,uuid)', 'bacf67b66850525028b4c2d63301c922', 'SELECT EXISTS (SELECT 1', 'SELECT CASE WHEN EXISTS (SELECT 1'),
  ('player_departed_from(uuid,uuid)', 'bacf67b66850525028b4c2d63301c922', '(m.left_on IS NULL OR m.left_on > sa_today()))',
   '(m.left_on IS NULL OR m.left_on > sa_today())) THEN player_kept(p_player) = p_player OR player_departed_from(player_kept(p_player), p_school) ELSE false END'),
  ('player_name_mark(uuid)', 'e31ae4eccbc1b06ad2b2d297475379db', 'AND o.id <> me.id)', 'AND o.id <> me.id AND o.id = player_kept(o.id))'),
  ('identity_numbers_to_check(uuid)', '7734bc0661dbba1652e3384b868b6129', 'WHERE x.school_id = p_school AND', 'WHERE x.school_id = p_school AND p.id = player_kept(p.id) AND'),
  ('identity_number_counts(uuid)', 'a13e424e3255b3db278e012d2c2bc0f6', 'WHERE p.school_id = p_school AND', 'WHERE p.school_id = p_school AND p.id = player_kept(p.id) AND'),
  -- The family list never opens a closed record: the office answers.
  ('family_register_try(uuid,uuid,text,date,uuid,bytea,text)', '9012c3671392338e6886bf18a45e648b', 'LEFT JOIN player p ON p.id = r.player_id AND p.school_id = r.school_id', 'LEFT JOIN player p ON p.id = r.player_id AND p.id = player_kept(p.id) AND p.school_id = r.school_id'),
  ('family_link_ended_on(uuid,uuid)', '184b1f2f8376706b840de73ef6ac3de6', 'g.player_id = p_player', 'g.player_id IN (SELECT p_player UNION SELECT b.other_id FROM player_join_beside b WHERE b.player_id = p_player AND b.standing)'),
  ('public_name_consent_set(uuid,boolean,text,uuid,text,date,text)', '26008cf5ea9d0576068b2110d281c95f', 'IF FOUND AND v_open.version = p_version THEN', 'IF FOUND AND v_open.version = p_version AND v_open.recorded_at >= coalesce(player_name_held_since(p_player), ''-infinity'') THEN');
DO $bodies$
DECLARE f record; e record; v_src text; v_def text; v_back text;
BEGIN
  FOR f IN SELECT x.fn, x.was FROM _db236_edit x GROUP BY 1, 2 ORDER BY min(x.n) LOOP
    SELECT p.prosrc, pg_get_functiondef(p.oid) INTO STRICT v_src, v_def FROM pg_proc p WHERE p.oid = f.fn::regprocedure;
    v_back := v_src;
    FOR e IN SELECT * FROM _db236_edit x WHERE x.fn = f.fn ORDER BY x.n LOOP v_back := replace(v_back, e.new, e.old); END LOOP;
    CONTINUE WHEN v_back <> v_src AND md5(v_back) = f.was;   -- a second paste
    IF md5(v_src) <> f.was THEN RAISE EXCEPTION 'db/236: % is not the body this file was written against (%)', f.fn, md5(v_src); END IF;
    FOR e IN SELECT * FROM _db236_edit x WHERE x.fn = f.fn ORDER BY x.n LOOP
      IF position(e.old IN v_src) = 0 THEN RAISE EXCEPTION 'db/236: an edit of % does not fit: %', f.fn, e.old; END IF;
      v_def := replace(v_def, e.old, e.new);
    END LOOP;
    EXECUTE v_def;
  END LOOP;
END $bodies$;
DROP TABLE _db236_edit;

-- ── 7 · A closed record takes nothing new ──────────────────────────
-- After the row, so a caller row security refuses is told that and nothing else;
-- and by its name first, before a notice about the row is written.
-- The app says "his record was joined into another" (record_joined).
CREATE OR REPLACE FUNCTION player_joined_guard() RETURNS trigger AS $$
DECLARE v_id uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  IF v_id IS NOT NULL AND player_kept(v_id) <> v_id THEN
    RAISE EXCEPTION 'record_joined' USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = TG_TABLE_NAME, CONSTRAINT = 'player_joined',
      HINT = 'This record was joined into his other one. Use that one.';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_joined_guard() FROM PUBLIC;

DO $guard$
DECLARE g record;
BEGIN
  -- `only`: what is new. A no, a withdrawal or an ending is never refused.
  FOR g IN SELECT * FROM (VALUES
      ('match_squad', 'player_id', 'INSERT OR UPDATE', 'NOT NEW.withdrawn'), ('team_membership', 'player_id', 'INSERT', NULL),
      ('match_availability', 'player_id', 'INSERT OR UPDATE', NULL), ('training_attendance', 'player_id', 'INSERT', NULL),
      ('equipment_issue', 'player_id', 'INSERT', NULL), ('boarder', 'player_id', 'INSERT', NULL),
      ('assignment_subject', 'player_id', 'INSERT', NULL), ('injury', 'player_id', 'INSERT', NULL), ('hurt_off', 'player_id', 'INSERT', NULL),
      ('load_entry', 'player_id', 'INSERT', NULL), ('disciplinary_record', 'player_id', 'INSERT', NULL),
      ('development_note', 'player_id', 'INSERT', NULL), ('development_note_share', 'player_id', 'INSERT', NULL),
      ('development_target', 'player_id', 'INSERT', NULL), ('player_skill', 'player_id', 'INSERT OR UPDATE', NULL),
      ('honour', 'player_id', 'INSERT', NULL), ('recognition_nomination', 'nominee_player_id', 'INSERT', NULL),
      ('emergency_contact', 'player_id', 'INSERT', NULL), ('lift_seat', 'player_id', 'INSERT', NULL),
      ('team_invite_confirmation', 'player_id', 'INSERT', NULL), ('role_request', 'player_id', 'INSERT', NULL),
      ('access_request', 'player_id', 'INSERT', NULL), ('pupil_claim', 'player_id', 'INSERT OR UPDATE OF player_id', NULL),
      ('family_register', 'player_id', 'INSERT OR UPDATE OF player_id', NULL), ('app_user', 'player_id', 'INSERT OR UPDATE OF player_id', NULL),
      ('player_identity_number', 'player_id', 'INSERT', 'NEW.kind <> ''none'''),
      ('public_name_consent', 'player_id', 'INSERT', 'NEW.ended_on IS NULL'), ('health_monitoring_consent', 'player_id', 'INSERT', 'NEW.ended_on IS NULL'),
      ('player_scouting_consent', 'player_id', 'INSERT OR UPDATE', 'NEW.consent_state = ''granted'''),
      ('passport_consent', 'player_id', 'INSERT', 'NEW.withdrawn_at IS NULL'), ('pupil_signin_consent', 'player_id', 'INSERT', NULL)) v(tab, col, ev, only_when) LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER aa_player_joined AFTER %s ON %I FOR EACH ROW %s EXECUTE FUNCTION player_joined_guard(%L)',
                   g.ev, g.tab, CASE WHEN g.only_when IS NOT NULL THEN 'WHEN (' || g.only_when || ')' ELSE '' END, g.col);
  END LOOP;
END $guard$;

-- ── 8 · Never in one match together ────────────────────────────────
-- Both on a sheet, or both in the balls that stand: batting, bowling, out, or named
-- inside a ball as a fielder, a new batter or one of a side. A ball a correction took
-- back does not count. Answers the match, or nothing.
CREATE OR REPLACE FUNCTION player_named_in_match(p_player uuid, p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM match_squad s WHERE s.match_id = p_match AND s.player_id = p_player AND NOT s.withdrawn)
      OR EXISTS (SELECT 1 FROM ball_event_live b WHERE b.match_id = p_match
                    AND (p_player IN (b.striker_id, b.non_striker_id, b.bowler_id, b.dismissed_id) OR strpos(b.payload::text, p_player::text) > 0))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_named_in_match(uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION player_join_together(p_a uuid, p_b uuid) RETURNS uuid AS $$
  WITH seen AS (
    SELECT s.match_id, s.player_id = p_a AS a FROM match_squad s WHERE s.player_id IN (p_a, p_b)
    -- Its own school's matches, not every ball there is.
    UNION SELECT e.match_id, w.a FROM match x JOIN ball_event e ON e.match_id = x.id CROSS JOIN (VALUES (p_a, true), (p_b, false)) w(id, a)
     WHERE (SELECT p.school_id FROM player p WHERE p.id = p_a) IN (x.school_id, x.away_school_id)
       AND (w.id IN (e.striker_id, e.non_striker_id, e.bowler_id, e.dismissed_id) OR strpos(e.payload::text, w.id::text) > 0)
    UNION SELECT r.match_id, r.striker_id = p_a FROM ball_event_rejudged r WHERE r.striker_id IN (p_a, p_b))
  SELECT m.id FROM match m
   WHERE m.id IN (SELECT match_id FROM seen WHERE a INTERSECT SELECT match_id FROM seen WHERE NOT a)
     AND player_named_in_match(p_a, m.id) AND player_named_in_match(p_b, m.id)
   ORDER BY m.starts_at LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_together(uuid,uuid) FROM PUBLIC;

-- A later correction, a released ball, an import or a sheet can bring the two
-- together. It stands, and two people look at the join again.
CREATE OR REPLACE FUNCTION player_join_suspend(p_join uuid, p_why text) RETURNS void AS $$
BEGIN
  UPDATE player_join SET state = 'suspended' WHERE id = p_join AND state = 'joined';
  IF FOUND THEN PERFORM player_join_say(p_join, 'suspended', p_why); END IF;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_suspend(uuid,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION player_join_look_again() RETURNS trigger AS $$
DECLARE j record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM player_join WHERE state = 'joined') THEN RETURN NULL; END IF;
  FOR j IN SELECT x.id, n.match_id, x.kept_id, x.joined_id FROM player_join x
             JOIN (SELECT DISTINCT r.match_id, m.school_id, m.away_school_id FROM new_rows r JOIN match m ON m.id = r.match_id) n ON x.school_id IN (n.school_id, n.away_school_id)
            WHERE x.state = 'joined' AND EXISTS (SELECT 1 FROM new_rows r WHERE r.match_id = n.match_id
                    AND (strpos(to_jsonb(r)::text, x.kept_id::text) > 0 OR strpos(to_jsonb(r)::text, x.joined_id::text) > 0)) LOOP
    IF player_named_in_match(j.joined_id, j.match_id) AND player_named_in_match(j.kept_id, j.match_id) THEN PERFORM player_join_suspend(j.id, 'one_match'); END IF;
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A ball, or a sheet, is never lost for want of this, nor kept waiting (lock_timeout).
  RAISE WARNING 'player_join: a match was saved without looking at the joins again (%)', SQLSTATE;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET lock_timeout = '2s';
REVOKE ALL ON FUNCTION player_join_look_again() FROM PUBLIC;
CREATE OR REPLACE TRIGGER player_join_look_again AFTER INSERT ON ball_event REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION player_join_look_again();
CREATE OR REPLACE TRIGGER player_join_look_again AFTER INSERT ON ball_event_rejudged REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION player_join_look_again();
CREATE OR REPLACE TRIGGER player_join_look_again_put AFTER UPDATE ON ball_event_rejudged REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION player_join_look_again();
CREATE OR REPLACE TRIGGER player_join_look_again AFTER INSERT ON match_squad REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION player_join_look_again();
CREATE OR REPLACE TRIGGER player_join_look_again_put AFTER UPDATE ON match_squad REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION player_join_look_again();

-- What was proved on the day has changed: his number, or a date of birth.
CREATE OR REPLACE FUNCTION player_join_proof_moved() RETURNS trigger AS $$
DECLARE v_id uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  -- The same number under a new matching key (tools/identity-numbers.mjs refingerprint) is not another number.
  IF TG_OP = 'UPDATE' AND TG_ARGV[1] = 'number_changed' AND to_jsonb(NEW) ->> 'check_state' = to_jsonb(OLD) ->> 'check_state'
     AND (to_jsonb(NEW) -> 'fingerprint' = to_jsonb(OLD) -> 'fingerprint'
          OR (to_jsonb(NEW) ->> 'fingerprint' IS NOT NULL AND to_jsonb(NEW) ->> 'fingerprint_key_id' <> to_jsonb(OLD) ->> 'fingerprint_key_id')) THEN RETURN NULL; END IF;
  PERFORM player_join_suspend(j.id, TG_ARGV[1]) FROM player_join j WHERE j.state = 'joined' AND v_id IN (j.kept_id, j.joined_id);
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_proof_moved() FROM PUBLIC;
CREATE OR REPLACE TRIGGER player_join_number_moved AFTER INSERT OR UPDATE OF fingerprint, check_state ON player_identity_number FOR EACH ROW EXECUTE FUNCTION player_join_proof_moved('player_id', 'number_changed');
CREATE OR REPLACE TRIGGER player_join_born_moved AFTER UPDATE OF born ON player FOR EACH ROW WHEN (NEW.born IS DISTINCT FROM OLD.born)
  EXECUTE FUNCTION player_join_proof_moved('id', 'born_changed');

-- ── 9 · May these two be joined? ───────────────────────────────────
-- Everything but the numbers typed on the day, asked when it is asked for and again
-- when it is decided. `reason` null: nothing is in the way. Never reads a concern.
CREATE OR REPLACE FUNCTION player_linked(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
                  WHERE g.player_id = p_player AND a.role = 'guardian' AND a.active AND g.verification_state IN ('pending', 'verified')
                    AND (g.valid_until IS NULL OR g.valid_until > sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_linked(uuid) FROM PUBLIC;

-- A match in play, or one due today whose scorer may be out of signal: whose side.
CREATE OR REPLACE FUNCTION player_join_in_play(p_kept uuid, p_joined uuid) RETURNS jsonb AS $$
  SELECT jsonb_build_object('team', p.team_code) FROM match_squad s JOIN match m ON m.id = s.match_id JOIN player p ON p.id = s.player_id
   WHERE s.player_id IN (p_kept, p_joined) AND NOT s.withdrawn
     AND (m.status = 'live' OR (m.status = 'scheduled' AND m.starts_at <= now() AND m.starts_at > now() - interval '1 day')) LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_in_play(uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION player_join_check(p_kept uuid, p_joined uuid, p_join uuid) RETURNS TABLE (reason text, said jsonb) AS $$
#variable_conflict use_column
DECLARE k player%ROWTYPE; o player%ROWTYPE; nk player_identity_number%ROWTYPE; no player_identity_number%ROWTYPE; v uuid; v_say jsonb;
BEGIN
  SELECT * INTO k FROM player WHERE id = p_kept; SELECT * INTO o FROM player WHERE id = p_joined;
  -- P5, and nothing is said of another school.
  IF k.id IS NULL OR o.id IS NULL OR k.id = o.id OR k.school_id <> o.school_id THEN RETURN QUERY SELECT 'not_permitted'::text, NULL::jsonb; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM player_join j WHERE j.id IS DISTINCT FROM p_join AND (j.state IN ('joined', 'suspended') OR (j.state = 'asked' AND j.asked_at > now() - interval '14 days'))
                AND (j.kept_id IN (p_kept, p_joined) OR j.joined_id IN (p_kept, p_joined))) THEN RETURN QUERY SELECT 'already_in_a_join'::text, NULL::jsonb; RETURN; END IF;
  IF player_departed_now(p_kept) AND NOT player_departed_now(p_joined) THEN RETURN QUERY SELECT 'keep_the_one_here'::text, NULL::jsonb; RETURN; END IF;
  -- Slice 1 closes only a record nobody signs in to and no parent is linked to.
  IF player_linked(p_joined) OR EXISTS (SELECT 1 FROM app_user u WHERE u.player_id = p_joined)
     OR EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id WHERE g.player_id = p_joined AND g.relationship = 'self' AND a.active)
     OR EXISTS (SELECT 1 FROM pupil_claim c WHERE c.player_id = p_joined AND c.state IN ('with_office', 'recognised', 'open'))
     OR EXISTS (SELECT 1 FROM role_request r WHERE r.player_id = p_joined AND r.state = 'pending')
     OR EXISTS (SELECT 1 FROM access_request r WHERE r.player_id = p_joined AND r.state = 'pending') THEN
    RETURN QUERY SELECT 'not_yet'::text, NULL::jsonb; RETURN;
  END IF;
  -- P4: one birthday, on both.
  IF k.born IS NULL OR o.born IS NULL THEN RETURN QUERY SELECT 'born_missing'::text, NULL::jsonb; RETURN; END IF;
  IF k.born <> o.born THEN RETURN QUERY SELECT 'born_differ'::text, NULL::jsonb; RETURN; END IF;
  -- A number still kept as typed (before db/232) can be compared with nothing until it is sealed.
  IF EXISTS (SELECT 1 FROM player p WHERE p.id IN (p_kept, p_joined) AND p.id_number IS NOT NULL AND NOT EXISTS (SELECT 1 FROM player_identity_number n WHERE n.player_id = p.id)) THEN
    RETURN QUERY SELECT 'number_not_locked'::text, NULL::jsonb; RETURN;
  END IF;
  -- P1 to P3, as far as the records say. same_as is not asked: twins can share it. One
  -- on the closed record that failed a check says he may be another boy.
  SELECT * INTO nk FROM player_identity_number WHERE player_id = p_kept; SELECT * INTO no FROM player_identity_number WHERE player_id = p_joined;
  IF nk.fingerprint IS NULL OR nk.check_state NOT IN ('passed', 'not_checkable') OR nk.carries_born <> k.born OR no.carries_born <> k.born
     OR no.check_state IN ('failed', 'disagrees') OR no.fingerprint <> nk.fingerprint OR no.shown <> nk.shown OR (no.kind <> 'none' AND (no.kind, no.country) IS DISTINCT FROM (nk.kind, nk.country)) THEN
    RETURN QUERY SELECT 'not_proved'::text, NULL::jsonb; RETURN;
  END IF;
  -- Before the ball log is read.
  v_say := player_join_in_play(p_kept, p_joined);
  IF v_say IS NOT NULL THEN RETURN QUERY SELECT 'in_play'::text, v_say; RETURN; END IF;
  -- P6.
  v := player_join_together(p_kept, p_joined);
  IF v IS NOT NULL THEN
    SELECT jsonb_build_object('home', m.team_code, 'away', coalesce(m.away_team_code, m.opponent), 'on', to_char(sa_date(m.starts_at), 'YYYY-MM-DD')) INTO v_say FROM match m WHERE m.id = v;
    RETURN QUERY SELECT 'in_one_match'::text, v_say; RETURN;
  END IF;
  -- A removal on one and a link on the other: a person settles it first.
  IF EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
              WHERE g.player_id = p_kept AND a.role = 'guardian' AND a.active AND g.verification_state IN ('pending', 'verified')
                AND (g.valid_until IS NULL OR g.valid_until > sa_today()) AND family_link_ended_on(p_joined, a.person_id) IS NOT NULL) THEN
    RETURN QUERY SELECT 'settle_first'::text, '["parent_removed"]'::jsonb; RETURN;
  END IF;
  RETURN QUERY SELECT NULL::text, NULL::jsonb;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_check(uuid,uuid,uuid) FROM PUBLIC;

-- ── 10 · Asked for ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION player_join_ask(p_kept uuid, p_joined uuid, p_kept_form text, p_kept_form_name text, p_kept_form_on date, p_joined_form_name text, p_joined_form_on date)
RETURNS TABLE (ok boolean, reason text, said jsonb, join_id uuid) AS $$
#variable_conflict use_column
DECLARE v_school uuid; v_why text; v_said jsonb; v_id uuid; j record;
BEGIN
  SELECT p.school_id INTO v_school FROM player p WHERE p.id = p_kept;
  IF NOT coalesce(player_born_office(v_school), false) THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::jsonb, NULL::uuid; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('player-join|' || v_school::text, 236));
  IF player_born_own_child(p_kept) OR player_born_own_child(p_joined) THEN RETURN QUERY SELECT false, 'own_child'::text, NULL::jsonb, NULL::uuid; RETURN; END IF;
  FOR j IN UPDATE player_join x SET state = 'lapsed' WHERE x.school_id = v_school AND x.state = 'asked' AND x.asked_at <= now() - interval '14 days' RETURNING x.id LOOP
    PERFORM player_join_say(j.id, 'lapsed');
  END LOOP;
  SELECT c.reason, c.said INTO v_why, v_said FROM player_join_check(p_kept, p_joined, NULL) c;
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, v_said, NULL::uuid; RETURN; END IF;
  -- P8: her signed form where a parent is linked; his admission form where none is.
  IF p_kept_form IS NULL OR p_kept_form NOT IN ('admission', 'parent') OR coalesce(length(btrim(p_kept_form_name)), 0) NOT BETWEEN 2 AND 120
     OR coalesce(length(btrim(p_joined_form_name)), 0) NOT BETWEEN 2 AND 120 OR p_kept_form_on IS NULL OR p_joined_form_on IS NULL THEN
    RETURN QUERY SELECT false, 'forms_needed'::text, NULL::jsonb, NULL::uuid; RETURN;
  END IF;
  -- A number is never kept in words. A year may be.
  IF (p_kept_form_name || ' ' || p_joined_form_name) ~ '[0-9]{5}' THEN RETURN QUERY SELECT false, 'no_number_in_words'::text, NULL::jsonb, NULL::uuid; RETURN; END IF;
  IF p_kept_form_on > sa_today() OR p_joined_form_on > sa_today() THEN RETURN QUERY SELECT false, 'form_in_future'::text, NULL::jsonb, NULL::uuid; RETURN; END IF;
  IF player_linked(p_kept) AND p_kept_form <> 'parent' THEN RETURN QUERY SELECT false, 'parent_form_needed'::text, NULL::jsonb, NULL::uuid; RETURN; END IF;
  INSERT INTO player_join (school_id, kept_id, joined_id, asked_by, kept_form, kept_form_name, kept_form_on, joined_form_name, joined_form_on)
  VALUES (v_school, p_kept, p_joined, app_user_id(), p_kept_form, btrim(p_kept_form_name), p_kept_form_on, btrim(p_joined_form_name), p_joined_form_on) RETURNING id INTO v_id;
  PERFORM player_join_say(v_id, 'asked');
  RETURN QUERY SELECT true, NULL::text, NULL::jsonb, v_id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_ask(uuid,uuid,text,text,date,text,date) FROM PUBLIC;

-- ── 11 · Decided ───────────────────────────────────────────────────
-- The three rights the office holds together (Q2). Nobody outside the school.
CREATE OR REPLACE FUNCTION player_join_may_decide(p_school uuid) RETURNS boolean AS $$
  SELECT coalesce(player_born_office(p_school) AND NOT app_is_platform_wide() AND app_can('guardian.link.manage', p_school, '*'::text,
           '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_may_decide(uuid) FROM PUBLIC;

-- A day in the last four weeks when the two together went over his limit, and neither
-- alone was told of: raised now, on the kept record, as the ball would have.
CREATE OR REPLACE FUNCTION player_join_breaches(p_kept uuid, p_joined uuid) RETURNS void AS $$
DECLARE d record; v_b uuid; v_n uuid; p player%ROWTYPE;
BEGIN
  SELECT * INTO p FROM player WHERE id = p_kept;
  FOR d IN SELECT o.bowled_on, count(*)::integer AS overs, l.max_overs_per_day AS allowed, l.age_band, (array_agg(o.match_id ORDER BY o.match_id))[1] AS match_id, (array_agg(o.innings ORDER BY o.match_id))[1] AS innings
             FROM bowler_over_counted o CROSS JOIN LATERAL bowling_directive_for(p_kept, o.bowled_on) l
            WHERE o.bowler_id = p_kept AND o.bowled_on > sa_today() - 28 AND o.bowled_on <= sa_today()
            GROUP BY o.bowled_on, l.max_overs_per_day, l.age_band HAVING count(*) > l.max_overs_per_day LOOP
    v_b := NULL;
    CONTINUE WHEN EXISTS (SELECT 1 FROM bowling_breach x WHERE x.bowler_id IN (p_kept, p_joined) AND x.kind = 'day' AND x.bowled_on = d.bowled_on AND x.retracted_at IS NULL);
    INSERT INTO bowling_breach (match_id, innings, bowler_id, school_id, kind, key, overs, allowed, age_band, bowled_on)
    VALUES (d.match_id, d.innings, p_kept, p.school_id, 'day', 0, d.overs, d.allowed, d.age_band, d.bowled_on) ON CONFLICT DO NOTHING RETURNING id INTO v_b;
    CONTINUE WHEN v_b IS NULL;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, subject_person_id)
    VALUES (p.school_id, p.team_code, CASE WHEN p.team_code IS NULL THEN 'school' ELSE 'team' END, 'welfare', 'high', 'Bowling directive exceeded',
            player_name_apart(p_kept) || ' (' || d.age_band || ') bowled ' || d.overs || ' overs on ' || to_char(d.bowled_on, 'FMDD Mon') || '; the directive allows ' || d.allowed || ' in a day.',
            'player.roster.read', false, 'match', d.match_id, p_kept) RETURNING id INTO v_n;
    UPDATE bowling_breach SET notice_id = v_n WHERE id = v_b;
  END LOOP;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_breaches(uuid,uuid) FROM PUBLIC;

-- p_answer: 'join', 'refuse', or 'withdraw' (the asker's own). The two typed numbers
-- come as fingerprints made that day in the API; both must be the kept record's.
CREATE OR REPLACE FUNCTION player_join_decide(p_join uuid, p_answer text, p_print_kept bytea, p_print_joined bytea, p_print_key text, p_seen_kept boolean, p_seen_joined boolean)
RETURNS TABLE (ok boolean, reason text, said jsonb) AS $$
#variable_conflict use_column
DECLARE j player_join%ROWTYPE; n player_identity_number%ROWTYPE; v_why text; v_said jsonb; v_k boolean; v_o boolean; v_team text; v_no smallint; m record;
BEGIN
  SELECT * INTO j FROM player_join x WHERE x.id = p_join;
  IF j.id IS NULL OR NOT coalesce(player_born_office(j.school_id), false) THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::jsonb; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('player-join|' || j.school_id::text, 236));
  SELECT * INTO j FROM player_join x WHERE x.id = p_join FOR UPDATE;
  IF j.state <> 'asked' THEN RETURN QUERY SELECT false, 'already_answered'::text, NULL::jsonb; RETURN; END IF;
  IF j.asked_at <= now() - interval '14 days' THEN
    UPDATE player_join SET state = 'lapsed' WHERE id = j.id; PERFORM player_join_say(j.id, 'lapsed');
    RETURN QUERY SELECT false, 'lapsed'::text, NULL::jsonb; RETURN;
  END IF;
  IF p_answer = 'withdraw' THEN
    IF j.asked_by <> app_user_id() THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::jsonb; RETURN; END IF;
    UPDATE player_join SET state = 'withdrawn' WHERE id = j.id; PERFORM player_join_say(j.id, 'withdrawn');
    RETURN QUERY SELECT true, NULL::text, NULL::jsonb; RETURN;
  END IF;
  IF NOT player_join_may_decide(j.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::jsonb; RETURN; END IF;
  IF j.asked_by = app_user_id() THEN RETURN QUERY SELECT false, 'second_person'::text, NULL::jsonb; RETURN; END IF;
  IF player_born_own_child(j.kept_id) OR player_born_own_child(j.joined_id) THEN RETURN QUERY SELECT false, 'own_child'::text, NULL::jsonb; RETURN; END IF;
  IF p_answer = 'refuse' THEN
    UPDATE player_join SET state = 'refused' WHERE id = j.id; PERFORM player_join_say(j.id, 'refused');
    RETURN QUERY SELECT true, NULL::text, NULL::jsonb; RETURN;
  END IF;
  IF p_answer IS DISTINCT FROM 'join' THEN RETURN QUERY SELECT false, 'no_answer'::text, NULL::jsonb; RETURN; END IF;
  IF p_seen_kept IS NOT TRUE OR p_seen_joined IS NOT TRUE THEN RETURN QUERY SELECT false, 'documents_not_seen'::text, NULL::jsonb; RETURN; END IF;
  -- In play is asked first, before the lock: a ball never waits for this.
  v_said := player_join_in_play(j.kept_id, j.joined_id);
  IF v_said IS NOT NULL THEN RETURN QUERY SELECT false, 'in_play'::text, v_said; RETURN; END IF;
  -- Both boys' rows, so nothing lands on either while this is decided.
  PERFORM 1 FROM player x WHERE x.id IN (j.kept_id, j.joined_id) ORDER BY x.id FOR UPDATE;
  SELECT c.reason, c.said INTO v_why, v_said FROM player_join_check(j.kept_id, j.joined_id, j.id) c;
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, v_said; RETURN; END IF;
  IF player_linked(j.kept_id) AND j.kept_form <> 'parent' THEN RETURN QUERY SELECT false, 'parent_form_needed'::text, NULL::jsonb; RETURN; END IF;
  SELECT * INTO n FROM player_identity_number x WHERE x.player_id = j.kept_id FOR UPDATE;
  IF n.fingerprint_key_id IS DISTINCT FROM p_print_key THEN RETURN QUERY SELECT false, 'key_wrong'::text, NULL::jsonb; RETURN; END IF;
  v_k := coalesce(p_print_kept = n.fingerprint, false); v_o := coalesce(p_print_joined = n.fingerprint, false);
  PERFORM identity_number_used(j.school_id, j.kept_id, 'join', CASE WHEN v_k THEN 'match' ELSE 'differs' END);
  PERFORM identity_number_used(j.school_id, j.joined_id, 'join', CASE WHEN v_o THEN 'match' ELSE 'differs' END);
  IF NOT (v_k AND v_o) THEN
    PERFORM player_join_say(j.id, 'not_proved');
    -- The third ends it: a number is read from his document, not looked for.
    IF (SELECT count(*) FROM player_join_event e WHERE e.join_id = j.id AND e.what = 'not_proved') >= 3 THEN
      UPDATE player_join SET state = 'refused' WHERE id = j.id; PERFORM player_join_say(j.id, 'refused', 'three_wrong');
      RETURN QUERY SELECT false, 'three_wrong'::text, NULL::jsonb; RETURN;
    END IF;
    RETURN QUERY SELECT false, 'not_proved'::text, NULL::jsonb; RETURN;
  END IF;

  SELECT p.team_code, p.squad_no INTO v_team, v_no FROM player p WHERE p.id = j.joined_id;
  -- Coming sheets that name the closed record: he comes off, and his side's staff pick again.
  FOR m IN UPDATE match_squad s SET withdrawn = true, captain = false FROM match x
            WHERE x.id = s.match_id AND s.player_id = j.joined_id AND NOT s.withdrawn AND x.starts_at > now() AND x.status IN ('scheduled', 'postponed')
            RETURNING s.match_id, x.opponent, x.starts_at, CASE WHEN s.side = 'away' THEN x.away_team_code ELSE x.team_code END AS team LOOP
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, subject_person_id)
    VALUES (j.school_id, m.team, CASE WHEN m.team IS NULL THEN 'school' ELSE 'team' END, 'system', 'high', 'Pick your side again',
            player_name_apart(j.joined_id) || ' came off your team sheet for ' || to_char(sa_date(m.starts_at), 'FMDD Mon') || '. The office keeps one record of him now: ' || player_name_apart(j.kept_id) || '. Pick again.',
            'player.roster.read', false, 'match', m.match_id, j.kept_id);
  END LOOP;
  UPDATE player SET team_code = NULL, squad_no = NULL WHERE id = j.joined_id AND (team_code IS NOT NULL OR squad_no IS NOT NULL);
  UPDATE player_join SET state = 'joined', decided_by = app_user_id(), joined_at = now(), was_team = v_team, was_squad_no = v_no WHERE id = j.id;
  UPDATE player_identity_number x SET seen_by = app_user_id(), seen_at = now() WHERE x.player_id = j.kept_id AND x.seen_at IS NULL;
  PERFORM player_join_breaches(j.kept_id, j.joined_id);
  PERFORM player_join_say(j.id, 'decided');
  PERFORM pupil_claim_log('player_join.joined', j.school_id, ARRAY[j.kept_id, j.joined_id]);
  PERFORM pg_notify('public_data_changed', jsonb_build_object('k', 'player', 'id', x)::text) FROM unnest(ARRAY[j.kept_id, j.joined_id]) x;
  RETURN QUERY SELECT true, NULL::text, NULL::jsonb;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_decide(uuid,text,bytea,bytea,text,boolean,boolean) FROM PUBLIC;

-- ── 12 · Undone, by two people ─────────────────────────────────────
-- p_why: a reason asks; NULL is the second person's yes; 'leave' drops the asking.
CREATE OR REPLACE FUNCTION player_join_undo(p_join uuid, p_why text) RETURNS TABLE (ok boolean, reason text, undone boolean) AS $$
#variable_conflict use_column
DECLARE j player_join%ROWTYPE;
BEGIN
  SELECT * INTO j FROM player_join x WHERE x.id = p_join FOR UPDATE;
  IF j.id IS NULL OR NOT player_join_may_decide(j.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text, false; RETURN; END IF;
  IF j.state NOT IN ('joined', 'suspended') THEN RETURN QUERY SELECT false, 'not_joined'::text, false; RETURN; END IF;
  IF player_born_own_child(j.kept_id) OR player_born_own_child(j.joined_id) THEN RETURN QUERY SELECT false, 'own_child'::text, false; RETURN; END IF;
  IF p_why = 'leave' THEN
    IF j.undo_by IS NULL THEN RETURN QUERY SELECT false, 'nobody_asked'::text, false; RETURN; END IF;
    UPDATE player_join SET undo_by = NULL, undo_why = NULL WHERE id = j.id; PERFORM player_join_say(j.id, 'undo_dropped');
    RETURN QUERY SELECT true, NULL::text, false; RETURN;
  END IF;
  IF p_why IS NOT NULL THEN
    IF p_why NOT IN ('two_boys', 'not_sure', 'by_mistake') THEN RETURN QUERY SELECT false, 'reason_needed'::text, false; RETURN; END IF;
    IF j.undo_by IS NOT NULL THEN RETURN QUERY SELECT false, 'undo_asked_already'::text, false; RETURN; END IF;
    UPDATE player_join SET undo_by = app_user_id(), undo_why = p_why WHERE id = j.id; PERFORM player_join_say(j.id, 'undo_asked', p_why);
    RETURN QUERY SELECT true, NULL::text, false; RETURN;
  END IF;
  IF j.undo_by IS NULL THEN RETURN QUERY SELECT false, 'nobody_asked'::text, false; RETURN; END IF;
  IF j.undo_by = app_user_id() THEN RETURN QUERY SELECT false, 'second_person'::text, false; RETURN; END IF;
  UPDATE player_join SET state = 'undone', undone_by = app_user_id(), undone_at = now() WHERE id = j.id;
  UPDATE player SET team_code = j.was_team, squad_no = j.was_squad_no WHERE id = j.joined_id AND team_code IS NULL AND j.was_team IS NOT NULL AND NOT player_departed_now(id);
  PERFORM player_join_say(j.id, 'undone', j.undo_why);
  PERFORM pupil_claim_log('player_join.undone', j.school_id, ARRAY[j.kept_id, j.joined_id]);
  PERFORM pg_notify('public_data_changed', jsonb_build_object('k', 'player', 'id', x)::text) FROM unnest(ARRAY[j.kept_id, j.joined_id]) x;
  RETURN QUERY SELECT true, NULL::text, true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_undo(uuid,text) FROM PUBLIC;

-- Whose an entry is, once the join is undone, and which physio or coach said so.
-- Said again, the later answer stands.
CREATE OR REPLACE FUNCTION player_join_sort(p_join uuid, p_kind text, p_entry uuid, p_whose uuid, p_with text) RETURNS TABLE (ok boolean, reason text) AS $$
#variable_conflict use_column
DECLARE j player_join%ROWTYPE;
BEGIN
  SELECT * INTO j FROM player_join x WHERE x.id = p_join;
  IF j.id IS NULL OR NOT player_join_may_decide(j.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  IF j.state <> 'undone' THEN RETURN QUERY SELECT false, 'not_undone'::text; RETURN; END IF;
  IF player_born_own_child(j.kept_id) OR player_born_own_child(j.joined_id) THEN RETURN QUERY SELECT false, 'own_child'::text; RETURN; END IF;
  IF coalesce(length(btrim(p_with)), 0) NOT BETWEEN 2 AND 120 THEN RETURN QUERY SELECT false, 'who_said'::text; RETURN; END IF;
  IF p_with ~ '[0-9]{5}' THEN RETURN QUERY SELECT false, 'no_number_in_words'::text; RETURN; END IF;
  IF p_whose IS NULL OR p_whose NOT IN (j.kept_id, j.joined_id) OR NOT EXISTS (SELECT 1 FROM player_join_entry e
       WHERE e.join_id = j.id AND e.kind = p_kind AND e.entry_id = p_entry AND (e.during OR e.closed_then AND e.src = p_whose)) THEN
    RETURN QUERY SELECT false, 'no_such_entry'::text; RETURN;
  END IF;
  INSERT INTO player_join_sorted (join_id, kind, entry_id, whose, checked_with, by_id) VALUES (j.id, p_kind, p_entry, p_whose, btrim(p_with), app_user_id());
  PERFORM player_join_say(j.id, 'sorted', p_kind);
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_sort(uuid,text,uuid,uuid,text) FROM PUBLIC;

-- ── 13 · What the office reads ─────────────────────────────────────
-- The two side by side, and what is in the way. Counts and dates: nothing of his
-- health, his conduct, a mark on his name or a concern, and never that one is hidden.
CREATE OR REPLACE FUNCTION player_join_holds(p_kept uuid, p_joined uuid) RETURNS jsonb AS $$
DECLARE v_school uuid; v_why text; v_said jsonb; v_id uuid;
BEGIN
  SELECT p.school_id INTO v_school FROM player p WHERE p.id = p_kept;
  IF NOT coalesce(player_born_office(v_school), false) OR NOT EXISTS (SELECT 1 FROM player p WHERE p.id = p_joined AND p.school_id = v_school) THEN RETURN NULL; END IF;
  SELECT j.id INTO v_id FROM player_join j WHERE j.kept_id = p_kept AND j.joined_id = p_joined AND j.state = 'asked';
  SELECT c.reason, c.said INTO v_why, v_said FROM player_join_check(p_kept, p_joined, v_id) c;
  RETURN jsonb_build_object('blocked', v_why, 'said', v_said, 'parentForm', player_linked(p_kept),
    'records', (SELECT jsonb_agg(identity_number_holds(u.id) || jsonb_build_object('six', n.shown, 'kind', n.kind, 'country', n.country) ORDER BY u.o)
                  FROM unnest(ARRAY[p_kept, p_joined]) WITH ORDINALITY u(id, o) LEFT JOIN player_identity_number n ON n.player_id = u.id),
    'sameDays', coalesce((SELECT jsonb_agg(to_char(d.day, 'YYYY-MM-DD') ORDER BY d.day) FROM (
        SELECT sa_date(m.starts_at) AS day FROM match_squad s JOIN match m ON m.id = s.match_id WHERE s.player_id = p_kept AND NOT s.withdrawn AND m.starts_at <= now()
        INTERSECT SELECT sa_date(m.starts_at) FROM match_squad s JOIN match m ON m.id = s.match_id WHERE s.player_id = p_joined AND NOT s.withdrawn AND m.starts_at <= now()) d), '[]'));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_join_holds(uuid,uuid) FROM PUBLIC;

-- The school's joins: asked, standing, and undone with something left to sort.
CREATE OR REPLACE FUNCTION player_joins(p_school uuid) RETURNS SETOF jsonb AS $$
  WITH j AS (SELECT * FROM player_join x WHERE x.school_id = p_school AND player_born_office(p_school)
                AND (x.state IN ('joined', 'suspended', 'undone') OR (x.state = 'asked' AND x.asked_at > now() - interval '14 days'))),
  boy AS (SELECT p.id, jsonb_build_object('playerId', p.id, 'fullName', p.full_name, 'teamCode', p.team_code, 'left', player_departed_now(p.id)) AS b
            FROM player p WHERE p.id IN (SELECT kept_id FROM j UNION SELECT joined_id FROM j))
  SELECT jsonb_build_object('id', j.id, 'state', j.state, 'kept', k.b, 'joined', o.b || CASE WHEN j.state IN ('joined', 'suspended') THEN jsonb_build_object('teamCode', j.was_team) ELSE '{}' END,
      'askedBy', audit_person_label(j.asked_by), 'askedOn', to_char(sa_date(j.asked_at), 'YYYY-MM-DD'), 'askedByMe', j.asked_by = app_user_id(),
      'keptForm', jsonb_build_object('kind', j.kept_form, 'name', j.kept_form_name, 'on', to_char(j.kept_form_on, 'YYYY-MM-DD')),
      'joinedForm', jsonb_build_object('kind', 'admission', 'name', j.joined_form_name, 'on', to_char(j.joined_form_on, 'YYYY-MM-DD')),
      'mayDecide', player_join_may_decide(p_school) AND NOT player_born_own_child(j.kept_id) AND NOT player_born_own_child(j.joined_id),
      'decidedBy', CASE WHEN j.decided_by IS NOT NULL THEN audit_person_label(j.decided_by) END, 'joinedOn', to_char(sa_date(j.joined_at), 'YYYY-MM-DD'),
      'undo', CASE WHEN j.undo_by IS NOT NULL THEN jsonb_build_object('by', audit_person_label(j.undo_by), 'why', j.undo_why, 'mine', j.undo_by = app_user_id()) END,
      'undoneOn', to_char(sa_date(j.undone_at), 'YYYY-MM-DD'),
      'lookAgain', CASE WHEN j.state = 'suspended' THEN (SELECT e.why FROM player_join_event e WHERE e.join_id = j.id AND e.what = 'suspended' ORDER BY e.at DESC LIMIT 1) END,
      'entries', CASE WHEN j.state = 'undone' THEN coalesce((
          SELECT jsonb_agg(jsonb_build_object('kind', e.kind, 'id', e.entry_id, 'on', to_char(d.day, 'YYYY-MM-DD'), 'by', d.by_name, 'endedThen', e.closed_then, 'on_record', e.src,
                             'whose', player_join_whose(j.id, e.kind, e.entry_id)) ORDER BY d.day, e.kind, e.entry_id)
            FROM player_join_entry e CROSS JOIN LATERAL (
              SELECT i.date_injured AS day, audit_person_label(i.recorded_by) AS by_name FROM injury i WHERE e.kind = 'injury' AND i.id = e.entry_id
              UNION ALL SELECT sa_date(h.off_at), audit_person_label(h.recorded_by) FROM hurt_off h WHERE e.kind = 'hurt_off' AND h.id = e.entry_id
              UNION ALL SELECT l.on_date, audit_person_label(l.recorded_by) FROM load_entry l WHERE e.kind = 'load' AND l.id = e.entry_id
              UNION ALL SELECT sa_date(m.starts_at), m.opponent FROM match m WHERE e.kind = 'overs' AND m.id = e.entry_id
              UNION ALL SELECT x.bowled_on, NULL FROM bowling_breach x WHERE e.kind = 'breach' AND x.id = e.entry_id) d
           WHERE e.join_id = j.id AND (e.during OR e.closed_then)), '[]') ELSE '[]' END)
    FROM j JOIN boy k ON k.id = j.kept_id JOIN boy o ON o.id = j.joined_id
   ORDER BY array_position(ARRAY['asked', 'suspended', 'undone', 'joined'], j.state), j.asked_at, j.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_joins(uuid) FROM PUBLIC;

-- Which of these records are closed, and into whom: to whoever may keep his record.
CREATE OR REPLACE FUNCTION player_joined_into(p_players uuid[]) RETURNS TABLE (player_id uuid, into_id uuid, into_name text, into_team text) AS $$
  SELECT j.joined_id, k.id, k.full_name, k.team_code FROM player_join j JOIN player k ON k.id = j.kept_id
   WHERE j.joined_id = ANY (p_players) AND j.state IN ('joined', 'suspended')
     AND app_can('player.profile.manage', k.school_id, k.team_code, k.id, '00000000-0000-0000-0000-000000000000'::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_joined_into(uuid[]) FROM PUBLIC;

ALTER TABLE identity_number_use DROP CONSTRAINT IF EXISTS identity_number_use_why_check;
ALTER TABLE identity_number_use ADD CONSTRAINT identity_number_use_why_check
  CHECK (why IN ('family_list', 'add_player', 'import', 'profile', 'access_request', 'rotation', 'sealing', 'join'));

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['player_join_ask(uuid,uuid,text,text,date,text,date)', 'player_join_decide(uuid,text,bytea,bytea,text,boolean,boolean)', 'player_join_undo(uuid,text)',
    'player_join_sort(uuid,text,uuid,uuid,text)', 'player_join_holds(uuid,uuid)', 'player_joins(uuid)', 'player_joined_into(uuid[])', 'player_join_stops()', 'injury_kept(uuid)', 'player_pace_beside(uuid)',
    'hurt_off_now()', 'public_name_facts(uuid,text,date,text)'];
  own constant text[] := ARRAY['player_join_log_kept()', 'player_join_forward()', 'player_join_say(uuid,text,text)', 'player_kept(uuid)', 'player_ids(uuid)',
    'player_join_whose(uuid,text,uuid)', 'player_join_moved(text)', 'player_day_overs(uuid,date,integer)', 'player_name_held_since(uuid)', 'public_name_facts_own(uuid,text,date,text)', 'player_joined_guard()',
    'player_named_in_match(uuid,uuid)', 'player_join_together(uuid,uuid)', 'player_join_suspend(uuid,text)', 'player_join_look_again()', 'player_join_proof_moved()',
    'player_linked(uuid)', 'player_join_check(uuid,uuid,uuid)', 'player_join_in_play(uuid,uuid)', 'player_join_reads(uuid,text)', 'player_join_may_decide(uuid)', 'player_join_breaches(uuid,uuid)'];
BEGIN
  FOREACH f IN ARRAY app || own LOOP
    IF f NOT IN ('hurt_off_now()', 'public_name_facts(uuid,text,date,text)') THEN   -- their own files' grants stand
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
      FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
      END LOOP;
      IF f = ANY (app) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (f = ANY (app) AND a.grantee = 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/236: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['player_join', 'player_join_event', 'player_join_sorted', 'player_join_beside', 'player_join_entry', 'player_join_hold', 'player_join_away',
                           'bowler_over_counted', 'bowler_spell_counted', 'bowling_breach_counted', 'load_entry_counted'] LOOP
    FOREACH r IN ARRAY ARRAY['public', 'scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
      IF r = 'public' OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON %I FROM %s', f, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = f::regclass AND a.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/236: somebody else may read or write %', f;
    END IF;
  END LOOP;
  -- No function of a join reads a concern (§6).
  IF EXISTS (SELECT 1 FROM pg_proc x WHERE x.oid = ANY (ARRAY(SELECT y::regprocedure::oid FROM unnest(app || own) y)) AND x.prosrc ~* 'safeguarding') THEN
    RAISE EXCEPTION 'db/236: a function here names a safeguarding table';
  END IF;
END $grants$;

RESET lock_timeout;
