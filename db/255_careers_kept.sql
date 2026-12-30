-- ═══════════════════════════════════════════════════════════════════════
--  255 · Careers kept
-- ═══════════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 30 Dec 2026, after showing the app: "I couldn't show
-- them a players entire career". A career, a season or an innings list was
-- worked out from every ball the reader may see, each time it was opened.
--
-- WHAT IS KEPT. Each player's figures in each innings of each match, one row,
-- in career_kept: his batting, how he was out (the way, never by whom), his
-- bowling, his fielding and keeping. career_fold(match) works one match out,
-- by the definitions the player_* views use (they are untouched, and db/99
-- §234 holds the two to the same figures for every kind of reader). A
-- scorebook's card gives rows of its own (card).
--
-- WHEN IT IS NOT. career_match says, for each match with a log, whether its
-- rows still stand. Anything that can change a figure marks it stale in the
-- same transaction: a ball, a void, an amendment's re-judging, the playing
-- conditions, the format, the school. A stale match is worked out fresh for
-- whoever asks, that match only, and career_keep() keeps it again; the server
-- asks it every few seconds. So a ball is saved without waiting for any
-- figure, and a read is right whether or not the keeping has run. If the
-- mark itself cannot be made the ball is still saved, and career_keep_missed()
-- (hourly) finds the match by its last ball.
--
-- WHO READS. Nobody reads career_kept or career_match: row security on, no
-- policy, no grant. career_line gives a kept row to exactly whoever reads that
-- match's balls: match_log_open is ball_event_live's own question of the match
-- (db/224), word for word, and the check below refuses if it is not. When that
-- question is not pinned (ball_log_pinned()), for a pad's credential, and for
-- a log with balls at another school, nothing kept is used for a reader under
-- row security and the fold runs under it. A match's start and a season come from
-- match under the reader's own row security, as before.
--
-- A LATER FILE that changes what a figure is (a function career_fold() reads,
-- ball_event_live, a player_* view) changes career_fold() with it and ends
-- with: SELECT career_keep_all(); db/99 §234 (rules) says so if it is forgotten.
--
-- EXISTING BODIES CHANGED, by exact edits: player_best() reads the kept
-- innings, player_best_context() the kept word that a match is verified (and a
-- friendly by its having no competition, not by working out the result), and
-- recognition() the milestones of the kept innings. Nothing else in them moves.
--
-- TO PASTE: after db/251, as the schema owner, as one run. Safe to paste twice.
-- It works out every match there is, about a fiftieth of a second each.
-- Its proof is db/99 §234.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('ball_log_pinned()') IS NULL OR to_regprocedure('over_places(uuid,smallint,integer,text,text,jsonb)') IS NULL
     OR to_regclass('player_fielding_act') IS NULL OR to_regclass('safeguarding_suspension') IS NULL THEN
    RAISE EXCEPTION 'db/255 needs the files up to db/251: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/255: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · What is kept ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS career_match (
  match_id    uuid PRIMARY KEY REFERENCES match(id) ON DELETE CASCADE,
  stale       boolean NOT NULL DEFAULT true,
  -- A log with balls at a school that is not the match's: never kept, since
  -- its readers are asked ball by ball.
  mixed       boolean NOT NULL DEFAULT false,
  -- match_verified(), of a finished match: every innings sealed. Null until it is finished.
  verified    boolean,
  through_seq integer,
  kept_at     timestamptz
);
CREATE INDEX IF NOT EXISTS career_match_stale ON career_match (match_id) WHERE stale;

CREATE TABLE IF NOT EXISTS career_kept (
  match_id   uuid NOT NULL REFERENCES career_match(match_id) ON DELETE CASCADE,
  innings    smallint NOT NULL,
  player_id  uuid NOT NULL,             -- as the log names him: no foreign key, as the log's payload has none
  card       boolean NOT NULL,          -- a scorebook's row; a figure the book did not keep is null
  booked     boolean NOT NULL,          -- the innings has a scorebook's card
  last_at    timestamptz,               -- his last ball; null on a card, whose time is the match's start
  bat        boolean NOT NULL, runs integer, balls integer, fours integer, sixes integer,
  outs       integer NOT NULL, how_out text[] NOT NULL,
  bowl       boolean NOT NULL,          -- balls and the umpire's calls of over
  bowled     boolean NOT NULL,          -- balls
  conceded   integer, legal_balls integer, wides integer, no_balls integer, wickets integer,
  wicket_how text[] NOT NULL, hat_trick_seq integer,
  fielded    boolean NOT NULL, catches integer NOT NULL, run_outs integer NOT NULL,
  keeping_catches integer NOT NULL, stumpings integer NOT NULL, kept boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS career_kept_player ON career_kept (player_id, match_id);
CREATE INDEX IF NOT EXISTS career_kept_match ON career_kept (match_id);
ALTER TABLE career_match ENABLE ROW LEVEL SECURITY;
ALTER TABLE career_kept ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE career_kept IS
  'db/255: each player''s figures in each innings, worked out once by career_fold(). Read through career_line, by whoever reads the match''s balls; nobody reads it directly.';
COMMENT ON TABLE career_match IS
  'db/255: whether a match''s career_kept rows still stand (stale), and the last ball they were worked out from. Nobody reads it directly.';

-- ── 2 · One match worked out ───────────────────────────────────────
-- SECURITY INVOKER: a reader gets the figures of the balls he reads, as the
-- player_* views give him; the owner, of the whole log.
CREATE OR REPLACE FUNCTION career_fold(p_match uuid) RETURNS SETOF career_kept AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH log AS MATERIALIZED (
    -- ball_event_career_free_hit (db/186), its last fair ball found in one pass.
    SELECT l.*,
           coalesce(max(CASE WHEN l.kind = 'ball' AND (ball_is_fair(l.ball_type, l.payload) OR ball_gives_free_hit(l.ball_type, l.payload))
                             THEN l.seq::bigint * 2 + (l.ball_type = 'Nb')::integer END)
                      OVER (PARTITION BY l.innings ORDER BY l.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) % 2 = 1, false) AS after_no_ball
      FROM ball_event_live l
     WHERE l.match_id = p_match
  ), b AS MATERIALIZED (
    SELECT l.*, w.falls,
           CASE WHEN l.kind = 'ball' AND w.falls THEN ball_dismissed_batter(l.striker_id, l.dismissed_id, l.payload) END AS fell,
           ball_retired_batter(l.kind, l.ball_type, l.dismissal, l.payload) AS retired
      FROM log l
     CROSS JOIN LATERAL (SELECT ball_is_wicket(l.ball_type, l.dismissal)
                                AND ball_wicket_stands_after(l.match_id, l.kind, l.ball_type, l.dismissal, l.after_no_ball) AS falls) w
     WHERE l.super_over IS NULL
  ), books AS MATERIALIZED (SELECT DISTINCT b.innings FROM b WHERE b.kind = 'innings_summary'
  ), acts AS (
    -- Batting: the ball he faced, the wicket that was his at the other end, his retirement.
    SELECT b.innings, b.striker_id AS player_id, b.server_ts AS at,
           ball_runs_off_bat(b.ball_type, b.value::integer, b.payload) AS runs,
           (b.ball_type <> 'Wd')::integer AS balls,
           coalesce(b.ball_type IN ('run', 'Nb') AND ball_boundary(b.ball_type, b.value::integer, b.payload) = 4, false)::integer AS fours,
           coalesce(b.ball_type IN ('run', 'Nb') AND ball_boundary(b.ball_type, b.value::integer, b.payload) = 6, false)::integer AS sixes,
           coalesce(b.fell = b.striker_id, false) AS out, b.dismissal AS how,
           false AS bowl, false AS bowled, 0 AS conceded, 0 AS legal_balls, 0 AS wides, 0 AS no_balls, false AS wicket, true AS bat,
           NULL::text AS act
      FROM b WHERE b.kind = 'ball' AND b.striker_id IS NOT NULL
    UNION ALL
    SELECT b.innings, b.fell, b.server_ts, 0, 0, 0, 0, true, b.dismissal, false, false, 0, 0, 0, 0, false, true, NULL
      FROM b WHERE b.fell IS NOT NULL AND b.fell IS DISTINCT FROM b.striker_id
    UNION ALL
    SELECT b.innings, b.retired, b.server_ts, 0, 0, 0, 0, true, ball_retirement_dismissal(b.kind, b.ball_type, b.dismissal, b.payload),
           false, false, 0, 0, 0, 0, false, true, NULL
      FROM b WHERE b.retired IS NOT NULL
    UNION ALL
    -- Bowling: his balls, and the umpire's calls of over.
    SELECT b.innings, b.bowler_id, NULL, 0, 0, 0, 0, false, b.dismissal, true, b.kind = 'ball',
           ball_runs_to_bowler(b.ball_type, b.value::integer, b.payload),
           over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload),
           coalesce(b.ball_type = 'Wd', false)::integer, coalesce(b.ball_type = 'Nb', false)::integer,
           b.falls AND dismissal_is_bowlers(b.dismissal), false, NULL
      FROM b WHERE b.kind IN ('ball', 'over_call') AND b.bowler_id IS NOT NULL
    UNION ALL
    -- Fielding and keeping (fielding_credit, keeper_dismissal, player_fielding_act).
    SELECT b.innings, f.ref::uuid, NULL, 0, 0, 0, 0, false, NULL, false, false, 0, 0, 0, 0, false, false,
           CASE b.dismissal WHEN 'caught' THEN 'catch' WHEN 'stumped' THEN 'stumping' ELSE 'run_out' END
      FROM b CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(b.payload -> 'fielders') = 'array' THEN b.payload -> 'fielders' ELSE '[]' END) f(ref)
     WHERE b.kind = 'ball' AND b.falls AND b.dismissal IN ('caught', 'stumped', 'run_out') AND ball_fielders_fit(b.payload -> 'fielders', b.dismissal)
       AND f.ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION ALL
    SELECT b.innings, k.keeper_ref::uuid, NULL, 0, 0, 0, 0, false, NULL, false, false, 0, 0, 0, 0, false, false,
           CASE b.dismissal WHEN 'caught' THEN 'kept_catch' ELSE 'kept_stumping' END
      FROM b CROSS JOIN LATERAL keeper_at(b.match_id, b.innings, b.seq) k
     WHERE b.kind = 'ball' AND b.falls AND b.dismissal IN ('caught', 'stumped')
       AND EXISTS (SELECT 1 FROM b g WHERE g.kind = 'keeper')
       AND (b.dismissal = 'stumped' OR keeper_is_fielder(k.keeper_ref, k.keeper_name, b.payload -> 'fielder'))
       AND k.keeper_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    UNION ALL
    SELECT b.innings, (b.payload ->> 'keeper')::uuid, NULL, 0, 0, 0, 0, false, NULL, false, false, 0, 0, 0, 0, false, false, 'kept'
      FROM b WHERE b.kind = 'keeper' AND jsonb_typeof(b.payload -> 'keeper') = 'string'
       AND b.payload ->> 'keeper' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ), hat AS (
    -- bowler_hat_trick (db/113): three of his fair balls running, each his wicket.
    SELECT h.innings, h.bowler_id, min(h.seq) AS seq
      FROM (SELECT x.innings, x.bowler_id, x.seq, x.w,
                   lag(x.w, 1) OVER his AS w1, lag(x.w, 2) OVER his AS w2
              FROM (SELECT b.innings, b.bowler_id, b.seq, b.ball_type = 'W' AND dismissal_is_bowlers(b.dismissal) AND b.falls AS w
                      FROM b WHERE b.kind = 'ball' AND b.bowler_id IS NOT NULL AND ball_is_fair(b.ball_type, b.payload)) x
            WINDOW his AS (PARTITION BY x.innings, x.bowler_id ORDER BY x.seq)) h
     WHERE h.w AND h.w1 AND h.w2
     GROUP BY h.innings, h.bowler_id
  )
  SELECT p_match, a.innings, a.player_id, false, a.innings IN (SELECT k.innings FROM books k), max(a.at),
         bool_or(a.bat), sum(a.runs)::integer, sum(a.balls)::integer, sum(a.fours)::integer, sum(a.sixes)::integer,
         (count(*) FILTER (WHERE a.out))::integer, coalesce(array_agg(a.how ORDER BY a.how) FILTER (WHERE a.out), '{}'),
         bool_or(a.bowl), bool_or(a.bowled), sum(a.conceded)::integer, sum(a.legal_balls)::integer, sum(a.wides)::integer, sum(a.no_balls)::integer,
         (count(*) FILTER (WHERE a.wicket))::integer, coalesce(array_agg(a.how ORDER BY a.how) FILTER (WHERE a.wicket), '{}'),
         min(h.seq),
         bool_or(a.act IS NOT NULL), (count(*) FILTER (WHERE a.act = 'catch'))::integer, (count(*) FILTER (WHERE a.act = 'run_out'))::integer,
         (count(*) FILTER (WHERE a.act = 'kept_catch'))::integer, (count(*) FILTER (WHERE a.act = 'kept_stumping'))::integer,
         coalesce(bool_or(a.act = 'kept'), false)
    FROM acts a LEFT JOIN hat h ON h.innings = a.innings AND h.bowler_id = a.player_id
   GROUP BY a.innings, a.player_id
  UNION ALL
  SELECT p_match, s.innings, s.player_id, true, s.innings IN (SELECT k.innings FROM books k), NULL, true, s.runs, s.balls, s.fours, s.sixes,
         s.is_dismissal::integer, CASE WHEN s.is_dismissal THEN ARRAY[s.how_out] ELSE '{}' END,
         false, false, NULL, NULL, NULL, NULL, NULL, '{}', NULL, false, 0, 0, 0, 0, false
    FROM summary_batting_line s WHERE s.match_id = p_match AND s.player_id IS NOT NULL AND EXISTS (SELECT 1 FROM log l WHERE l.kind = 'innings_summary')
  UNION ALL
  SELECT p_match, w.innings, w.player_id, true, w.innings IN (SELECT k.innings FROM books k), NULL, false, NULL, NULL, NULL, NULL, 0, '{}',
         true, true, w.runs, w.legal_balls, w.wides, w.no_balls, w.wickets, '{}', NULL, false, 0, 0, 0, 0, false
    FROM summary_bowling_line w WHERE w.match_id = p_match AND w.player_id IS NOT NULL AND EXISTS (SELECT 1 FROM log l WHERE l.kind = 'innings_summary')
  UNION ALL
  -- A card says how each batter was out, and to whom: the bowler's ways of taking a wicket.
  SELECT p_match, s.innings, s.bowler_id, true, s.innings IN (SELECT k.innings FROM books k), NULL, false, NULL, NULL, NULL, NULL, 0, '{}',
         false, false, NULL, NULL, NULL, NULL, NULL, array_agg(s.how_out ORDER BY s.how_out), NULL, false, 0, 0, 0, 0, false
    FROM summary_batting_line s WHERE s.match_id = p_match AND s.is_bowlers AND s.bowler_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM log l WHERE l.kind = 'innings_summary')
   GROUP BY s.innings, s.bowler_id;
END $$ LANGUAGE plpgsql STABLE COST 20000 ROWS 40 SET search_path = pg_catalog, public, pg_temp SET jit = off;
COMMENT ON FUNCTION career_fold(uuid) IS
  'db/255: one match''s figures, a row for each player in each innings, by the player_* views'' definitions, from the balls the caller reads.';

-- ── 3 · Kept, marked, kept again ───────────────────────────────────
-- Marked in the transaction that changed the log. The match row is held (as
-- the ball's own foreign key holds it) so that a keeping in hand finishes
-- first and is then marked, never the other way round.
CREATE OR REPLACE FUNCTION career_mark(p_matches uuid[]) RETURNS void AS $$
BEGIN
  PERFORM 1 FROM match m WHERE m.id = ANY (p_matches) ORDER BY m.id FOR KEY SHARE;
  INSERT INTO career_match AS c (match_id) SELECT m.id FROM match m WHERE m.id = ANY (p_matches) ORDER BY m.id
  ON CONFLICT (match_id) DO UPDATE SET stale = true, mixed = false WHERE NOT c.stale OR c.mixed;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A ball, an amendment or a change of format is never lost for want of a mark:
-- career_keep_missed() finds the match again by its last ball.
CREATE OR REPLACE FUNCTION career_mark_balls() RETURNS trigger AS $$
BEGIN
  PERFORM career_mark(ARRAY(SELECT DISTINCT n.match_id FROM career_new_balls n));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'career_mark: a ball was saved and its match not marked (%)', SQLSTATE;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET lock_timeout = '2s';

CREATE OR REPLACE FUNCTION career_mark_row() RETURNS trigger AS $$
DECLARE v uuid;
BEGIN
  v := (to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END) ->> TG_ARGV[0])::uuid;
  PERFORM career_mark(ARRAY[v]);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'career_mark: match % was changed and not marked (%)', v, SQLSTATE;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET lock_timeout = '2s';

DROP TRIGGER IF EXISTS career_mark ON ball_event;
CREATE TRIGGER career_mark AFTER INSERT ON ball_event REFERENCING NEW TABLE AS career_new_balls
  FOR EACH STATEMENT EXECUTE FUNCTION career_mark_balls();
-- Nothing takes a ball out (ball_event_no_delete); where the owner does, by hand, the match is marked too.
DROP TRIGGER IF EXISTS career_mark_gone ON ball_event;
CREATE TRIGGER career_mark_gone AFTER DELETE ON ball_event REFERENCING OLD TABLE AS career_new_balls
  FOR EACH STATEMENT EXECUTE FUNCTION career_mark_balls();
DROP TRIGGER IF EXISTS career_mark ON ball_event_rejudged;
CREATE TRIGGER career_mark AFTER INSERT OR UPDATE OR DELETE ON ball_event_rejudged FOR EACH ROW EXECUTE FUNCTION career_mark_row('match_id');
-- Whether a free hit saves him is the playing conditions' and the format's; whether a finished match
-- is verified (its bests) is its status's, and the laws' of the day it was played.
DROP TRIGGER IF EXISTS career_mark ON match_conditions;
CREATE TRIGGER career_mark AFTER INSERT OR UPDATE OF doc OR DELETE ON match_conditions FOR EACH ROW EXECUTE FUNCTION career_mark_row('match_id');
DROP TRIGGER IF EXISTS career_mark ON match;
CREATE TRIGGER career_mark AFTER UPDATE OF format, school_id, status, starts_at ON match FOR EACH ROW
  WHEN ((OLD.format, OLD.school_id, OLD.status, OLD.starts_at) IS DISTINCT FROM (NEW.format, NEW.school_id, NEW.status, NEW.starts_at)) EXECUTE FUNCTION career_mark_row('id');

-- One match kept. False when somebody is scoring it this moment: its next turn comes.
CREATE OR REPLACE FUNCTION career_keep_match(p_match uuid) RETURNS boolean AS $$
DECLARE v_mixed boolean;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'career_keep_match: runs at read committed, so that it reads what was saved before it had the match';
  END IF;
  PERFORM 1 FROM match m WHERE m.id = p_match FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  v_mixed := EXISTS (SELECT 1 FROM ball_event e JOIN match m ON m.id = e.match_id WHERE e.match_id = p_match AND e.school_id <> m.school_id);
  INSERT INTO career_match (match_id) VALUES (p_match) ON CONFLICT (match_id) DO NOTHING;
  DELETE FROM career_kept k WHERE k.match_id = p_match;
  IF NOT v_mixed THEN INSERT INTO career_kept SELECT f.* FROM career_fold(p_match) f; END IF;
  UPDATE career_match c SET stale = v_mixed, mixed = v_mixed, kept_at = now(),
         verified = (SELECT match_verified(m.id) FROM match m WHERE m.id = p_match AND m.status = 'complete'),
         through_seq = (SELECT max(e.seq) FROM ball_event e WHERE e.match_id = p_match)
   WHERE c.match_id = p_match;
  RETURN true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- match_verified(), kept where the match's figures are.
CREATE OR REPLACE FUNCTION career_verified(p_match uuid) RETURNS boolean AS $$
  SELECT coalesce((SELECT c.verified FROM career_match c WHERE c.match_id = p_match AND NOT c.stale), match_verified(p_match))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Up to p_limit stale matches kept; how many were. The server asks it every few seconds.
CREATE OR REPLACE FUNCTION career_keep(p_limit integer DEFAULT 1) RETURNS integer AS $$
DECLARE v uuid; n integer := 0;
BEGIN
  FOR v IN SELECT c.match_id FROM career_match c WHERE c.stale AND NOT c.mixed ORDER BY c.match_id LOOP
    EXIT WHEN n >= p_limit;
    BEGIN
      IF career_keep_match(v) THEN n := n + 1; END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One log that cannot be worked out keeps no other waiting; it stays stale.
      RAISE WARNING 'career_keep: match % was not kept (%)', v, SQLSTATE;
    END;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The matches whose mark was never made, marked: a log nobody has worked out, or one that has moved on.
CREATE OR REPLACE FUNCTION career_keep_missed() RETURNS integer AS $$
DECLARE v uuid[];
BEGIN
  SELECT coalesce(array_agg(m.id), '{}') INTO v
    FROM match m
   CROSS JOIN LATERAL (SELECT max(e.seq) AS seq FROM ball_event e WHERE e.match_id = m.id) e
    LEFT JOIN career_match c ON c.match_id = m.id
   WHERE e.seq IS NOT NULL AND (c.match_id IS NULL OR (c.through_seq IS DISTINCT FROM e.seq AND NOT c.stale));
  PERFORM career_mark(v);
  RETURN cardinality(v);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Every match worked out again: what a later file ends with when it changes what a figure is.
CREATE OR REPLACE FUNCTION career_keep_all() RETURNS integer AS $$
BEGIN
  PERFORM career_keep_missed();
  UPDATE career_match SET stale = true, mixed = false;
  RETURN career_keep(2147483647);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · Who reads a match's log ────────────────────────────────────
-- ball_event_live's question of the match (db/224), word for word; the check
-- in §8 and db/99 §234 (same question) hold it there.
CREATE OR REPLACE VIEW match_log_open WITH (security_invoker = false) AS
SELECT m.id AS match_id, m.starts_at
  FROM match m
 WHERE NOT row_security_active('ball_event'::regclass)
         OR ( -- pad_scope_select (db/50): a pad's credential reads its own match
            COALESCE(((NOT app_pad_scoped()) OR (m.id = app_pad_match())), false)
        AND ( -- ball_event_read, its arms in its own order: the host's
              -- branch (db/02, db/129)
              (app_can('fixture.read'::text, m.school_id, match_team(m.id), NULL::uuid, m.id)
               AND ((NOT (SELECT app_reader_is_pupil())) OR (m.id = ANY ((SELECT my_own_side_fixtures())::uuid[]))
                    OR pupil_side_on('fixture.read'::text, m.school_id, match_team(m.id), NULL::uuid, m.id)))
              -- the away branch (db/97), its read of match under match's own policies
           OR ((m.away_school_id IS NOT NULL)
               AND app_can('fixture.read'::text, m.away_school_id, m.away_team_code, NULL::uuid, m.id)
               AND ((NOT (SELECT app_reader_is_pupil())) OR (m.id = ANY ((SELECT my_own_side_fixtures())::uuid[]))
                    OR pupil_side_on('fixture.read'::text, m.away_school_id, m.away_team_code, NULL::uuid, m.id))
               -- match under its own row security, if it applies to the caller
               AND ((NOT row_security_active('match'::regclass))
                OR (-- match's pad_scope_select (RESTRICTIVE)
                    (NOT app_pad_scoped())
               AND ( -- match_trip_driver_read
                     (m.id IN (SELECT trip_driven_matches()))
                     -- match_read
                  OR (app_can('fixture.read'::text, m.school_id, m.team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)
                      AND ((NOT (SELECT app_reader_is_pupil()))
                           OR pupil_side_on('fixture.read'::text, m.school_id, m.team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)))
                  OR (app_can('fixture.read'::text, m.away_school_id, m.away_team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)
                      AND ((NOT (SELECT app_reader_is_pupil()))
                           OR pupil_side_on('fixture.read'::text, m.away_school_id, m.away_team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)))
                  OR (m.id IN (SELECT r.match_id FROM my_fixture_ends('fixture.read'::text) r(match_id, school_id, team_code)))))))
              -- the session's own fixtures
           OR (m.id = ANY ((SELECT my_child_fixtures())::uuid[]))
           OR (m.id = ANY ((SELECT my_own_sheet_fixtures())::uuid[]))
           OR (m.id = ANY ((SELECT my_own_side_fixtures())::uuid[]))));
COMMENT ON VIEW match_log_open IS
  'db/255: the matches whose balls the caller reads, by ball_event_live''s own question. Only career_line reads it.';

CREATE OR REPLACE FUNCTION career_asks_the_log_question() RETURNS boolean AS $$
  -- Both as PostgreSQL writes them, spaces folded, the match's own alias (a view of one table prints none)
  -- and an alias's number (the longer query's r is r_1) dropped.
  WITH v AS (SELECT n, regexp_replace(regexp_replace(regexp_replace(pg_get_viewdef(n::regclass, false), '\s+', ' ', 'g'), '\mm\.', '', 'g'), '\m([a-z])_\d+\M', '\1', 'g') AS q
               FROM unnest(ARRAY['match_log_open', 'ball_event_live']) n),
       o AS (SELECT rtrim(substr(v.q, position(' WHERE ' IN v.q) + 7), '; ') AS q FROM v WHERE v.n = 'match_log_open')
  SELECT length(o.q) > 1000 AND position(o.q IN v.q) > 0 FROM o, v WHERE v.n = 'ball_event_live'
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Whether what is kept may answer: the question above is still the policies',
-- and the reader is not a pad's credential (which reads no re-judging).
CREATE OR REPLACE FUNCTION career_kept_answers() RETURNS boolean AS $$
  SELECT ball_log_pinned() AND NOT app_pad_scoped()
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · The lines the caller reads ─────────────────────────────────
-- What is kept answers the owner always, and so a function that runs as him: he is under no policy, so the pinning and
-- the pad's narrowing are not about him, and what a ball fires inside a pad's session reads kept rows. It is asked
-- here, as the caller, and not in career_kept_answers(), which is always the owner.
CREATE OR REPLACE VIEW career_line WITH (security_invoker = false, security_barrier = true) AS
SELECT k.*, o.starts_at
  FROM career_kept k
  JOIN career_match c ON c.match_id = k.match_id AND NOT c.stale
  JOIN match_log_open o ON o.match_id = k.match_id
 WHERE (SELECT career_kept_answers() OR NOT row_security_active('ball_event'::regclass))
UNION ALL
SELECT f.*, m.starts_at
  FROM career_match c
  JOIN match m ON m.id = c.match_id
 CROSS JOIN LATERAL career_fold(c.match_id) f
 WHERE CASE WHEN NOT (SELECT career_kept_answers() OR NOT row_security_active('ball_event'::regclass)) THEN true
            WHEN NOT c.stale THEN false
            ELSE c.mixed OR EXISTS (SELECT 1 FROM match_log_open o WHERE o.match_id = c.match_id) END;
COMMENT ON VIEW career_line IS
  'db/255: each player''s figures in each innings, of the matches whose balls the caller reads: kept, or worked out now where the match is stale.';

-- ── 6 · What the screens read ──────────────────────────────────────
-- SECURITY INVOKER: a card's row has always asked for the match itself too
-- (summary_batting_line), a season for the match's start, a career for the player.
CREATE OR REPLACE VIEW kept_line WITH (security_invoker = true) AS
SELECT l.*, coalesce(l.last_at, l.starts_at) AS ended_at
  FROM career_line l
 WHERE NOT l.card OR EXISTS (SELECT 1 FROM match m WHERE m.id = l.match_id);

-- An innings a row: player_innings and bowler_innings_figures side by side.
-- how_out is the way he was out and nothing of who did it.
CREATE OR REPLACE VIEW kept_innings WITH (security_invoker = true) AS
SELECT l.player_id, l.match_id, l.innings, l.ended_at, l.booked, l.bat,
       CASE WHEN l.bat THEN l.runs END::bigint AS runs, CASE WHEN l.bat THEN l.balls END::bigint AS balls_faced,
       CASE WHEN l.bat THEN l.outs > 0 END AS out, CASE WHEN l.bat THEN (SELECT max(h) FROM unnest(l.how_out) h) END AS how_out,
       l.bowled, CASE WHEN l.bowled THEN l.legal_balls END AS balls_bowled,
       CASE WHEN l.bowled THEN l.conceded END AS runs_conceded, CASE WHEN l.bowled THEN l.wickets END AS wickets,
       l.hat_trick_seq
  FROM kept_line l
 WHERE l.bat OR l.bowled;

-- A career and a season of it, each figure as its player_* view gives it:
-- no row there reads 0 here, and a figure no scorebook kept stays null.
CREATE OR REPLACE VIEW kept_career WITH (security_invoker = true) AS
SELECT l.player_id,
       count(DISTINCT l.match_id) FILTER (WHERE l.bat)  AS bat_matches, coalesce(sum(l.runs) FILTER (WHERE l.bat), 0) AS runs,
       CASE WHEN bool_or(l.bat) THEN sum(l.balls) FILTER (WHERE l.bat) ELSE 0 END AS balls_faced,
       CASE WHEN bool_or(l.bat) THEN sum(l.fours) FILTER (WHERE l.bat) ELSE 0 END AS fours,
       CASE WHEN bool_or(l.bat) THEN sum(l.sixes) FILTER (WHERE l.bat) ELSE 0 END AS sixes,
       sum(l.outs) AS dismissals,
       count(DISTINCT l.match_id) FILTER (WHERE l.bowl) AS bowl_matches, coalesce(sum(l.conceded) FILTER (WHERE l.bowl), 0) AS runs_conceded,
       coalesce(sum(l.legal_balls) FILTER (WHERE l.bowl), 0) AS balls_bowled,
       CASE WHEN bool_or(l.bowl) THEN sum(l.wides) FILTER (WHERE l.bowl) ELSE 0 END AS wides,
       CASE WHEN bool_or(l.bowl) THEN sum(l.no_balls) FILTER (WHERE l.bowl) ELSE 0 END AS no_balls,
       coalesce(sum(l.wickets) FILTER (WHERE l.bowl), 0) AS wickets,
       (count(*) FILTER (WHERE l.card AND l.bat AND l.balls IS NULL))::integer AS innings_without_balls,
       coalesce(sum(l.runs) FILTER (WHERE l.card AND l.bat AND l.balls IS NULL), 0)::integer AS runs_without_balls,
       (count(*) FILTER (WHERE l.card AND l.bat AND (l.fours IS NULL OR l.sixes IS NULL)))::integer AS innings_without_boundaries,
       (count(*) FILTER (WHERE l.card AND l.bowl AND (l.wides IS NULL OR l.no_balls IS NULL)))::integer AS bowling_without_extras,
       (count(*) FILTER (WHERE l.card AND l.bat))::integer AS book_innings,
       -- His last eight innings, newest first; a tie is broken by match and innings.
       coalesce((array_agg(l.runs::bigint ORDER BY l.ended_at DESC, l.match_id DESC, l.innings DESC) FILTER (WHERE l.bat))[1:8], '{}') AS form
  FROM kept_line l
 GROUP BY l.player_id;

CREATE OR REPLACE VIEW kept_career_season WITH (security_invoker = true) AS
SELECT l.player_id, ms.season,
       count(DISTINCT l.match_id) FILTER (WHERE l.bat)  AS bat_matches, coalesce(sum(l.runs) FILTER (WHERE l.bat), 0) AS runs,
       CASE WHEN bool_or(l.bat) THEN sum(l.balls) FILTER (WHERE l.bat) ELSE 0 END AS balls_faced,
       CASE WHEN bool_or(l.bat) THEN sum(l.fours) FILTER (WHERE l.bat) ELSE 0 END AS fours,
       CASE WHEN bool_or(l.bat) THEN sum(l.sixes) FILTER (WHERE l.bat) ELSE 0 END AS sixes,
       sum(l.outs) AS dismissals,
       count(DISTINCT l.match_id) FILTER (WHERE l.bowl) AS bowl_matches, coalesce(sum(l.conceded) FILTER (WHERE l.bowl), 0) AS runs_conceded,
       coalesce(sum(l.legal_balls) FILTER (WHERE l.bowl), 0) AS balls_bowled,
       CASE WHEN bool_or(l.bowl) THEN sum(l.wides) FILTER (WHERE l.bowl) ELSE 0 END AS wides,
       CASE WHEN bool_or(l.bowl) THEN sum(l.no_balls) FILTER (WHERE l.bowl) ELSE 0 END AS no_balls,
       coalesce(sum(l.wickets) FILTER (WHERE l.bowl), 0) AS wickets,
       (count(*) FILTER (WHERE l.card AND l.bat AND l.balls IS NULL))::integer AS innings_without_balls,
       coalesce(sum(l.runs) FILTER (WHERE l.card AND l.bat AND l.balls IS NULL), 0)::integer AS runs_without_balls,
       (count(*) FILTER (WHERE l.card AND l.bat AND (l.fours IS NULL OR l.sixes IS NULL)))::integer AS innings_without_boundaries,
       (count(*) FILTER (WHERE l.card AND l.bowl AND (l.wides IS NULL OR l.no_balls IS NULL)))::integer AS bowling_without_extras,
       (count(*) FILTER (WHERE l.card AND l.bat))::integer AS book_innings,
       sum(l.catches)::integer AS catches, sum(l.run_outs)::integer AS run_outs, sum(l.keeping_catches)::integer AS keeping_catches,
       sum(l.stumpings)::integer AS stumpings, (count(DISTINCT (l.match_id, l.innings)) FILTER (WHERE l.kept))::integer AS innings_kept
  FROM career_line l
  JOIN (SELECT m.id AS match_id, school_season_of(m.starts_at) AS season FROM match m) ms ON ms.match_id = l.match_id
 WHERE l.bat OR l.bowl OR l.fielded
 GROUP BY l.player_id, ms.season;

-- A match a row, for whoever fielded a wicket or kept in it: player_fielding_act (db/150), by the rules of
-- fielding_credit and keeper_dismissal. A catch dropped and a bye are in no figure about a boy, so not here.
CREATE OR REPLACE VIEW kept_fielding WITH (security_invoker = true) AS
SELECT l.player_id, l.match_id, sum(l.catches)::integer AS catches, sum(l.run_outs)::integer AS run_outs,
       sum(l.keeping_catches)::integer AS keeping_catches, sum(l.stumpings)::integer AS stumpings, bool_or(l.kept) AS kept_wicket
  FROM kept_line l
 WHERE l.fielded
 GROUP BY l.player_id, l.match_id;

-- How he has been out, and how he has taken his wickets.
CREATE OR REPLACE VIEW kept_dismissal WITH (security_invoker = true) AS
SELECT l.player_id, w.side, w.dismissal, count(*) AS count
  FROM kept_line l
 CROSS JOIN LATERAL (SELECT 'batting'::text AS side, h AS dismissal FROM unnest(l.how_out) h
                     UNION ALL SELECT 'bowling', h FROM unnest(l.wicket_how) h) w
 GROUP BY l.player_id, w.side, w.dismissal;

-- player_milestone (db/08, db/113), from the kept innings.
CREATE OR REPLACE VIEW kept_milestone WITH (security_invoker = true) AS
WITH dated AS (
  SELECT m.id AS match_id, m.opponent, (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date AS played_on, m.starts_at FROM match m
), marks AS MATERIALIZED (
  SELECT i.player_id, i.match_id, i.innings, i.bat, i.runs, i.bowled, i.wickets, i.hat_trick_seq FROM kept_innings i
), running AS (
  -- His runs and his wickets, match by match in the order they were played.
  SELECT x.player_id, x.match_id, x.kind, x.n,
         sum(x.n) OVER (PARTITION BY x.player_id, x.kind ORDER BY d.starts_at, x.match_id) AS total
    FROM (SELECT i.player_id, i.match_id, 'career_runs'::text AS kind, sum(i.runs) AS n FROM marks i WHERE i.bat GROUP BY i.player_id, i.match_id
          UNION ALL
          SELECT i.player_id, i.match_id, 'career_wickets', sum(i.wickets) FROM marks i WHERE i.bowled GROUP BY i.player_id, i.match_id) x
    JOIN dated d ON d.match_id = x.match_id
), everything AS (
  SELECT i.player_id, i.match_id, i.innings, CASE WHEN i.runs >= 100 THEN 'hundred' ELSE 'fifty' END AS kind, i.runs::integer AS value
    FROM marks i WHERE i.bat AND i.runs >= 50
  UNION ALL SELECT i.player_id, i.match_id, i.innings, 'five_for', i.wickets FROM marks i WHERE i.bowled AND i.wickets >= 5
  UNION ALL SELECT i.player_id, i.match_id, i.innings, 'hat_trick', 3 FROM marks i WHERE i.hat_trick_seq IS NOT NULL
  UNION ALL
  SELECT r.player_id, r.match_id, NULL, r.kind, t.threshold
    FROM running r
    JOIN (VALUES ('career_runs', 500), ('career_runs', 1000), ('career_runs', 2000), ('career_runs', 5000),
                 ('career_wickets', 25), ('career_wickets', 50), ('career_wickets', 100), ('career_wickets', 250)) t(kind, threshold)
      ON t.kind = r.kind AND r.total - r.n < t.threshold AND r.total >= t.threshold
  UNION ALL
  SELECT x.player_id, x.match_id, NULL, 'caps', t.threshold
    FROM (SELECT a.player_id, a.match_id,
                 row_number() OVER (PARTITION BY a.player_id, a.school_id, a.team_code ORDER BY a.played_on, a.match_id) AS nth
            FROM team_appearance a) x
    JOIN (VALUES (25), (50), (100)) t(threshold) ON t.threshold = x.nth
)
SELECT e.player_id, e.kind, e.value, e.match_id, e.innings, d.opponent, d.played_on
  FROM everything e JOIN dated d ON d.match_id = e.match_id;

-- ── 7 · One boy's bests and his honours read them too ──────────────
DO $edits$
DECLARE e record; v_src text; v_acl text; i integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('player_best(uuid)', '0bc7e2e36857314d76a195dfbbd16c94',
     ARRAY[E'FROM player_innings i\n     WHERE i.player_id = p_player', E'FROM bowler_innings_figures f\n     WHERE f.player_id = p_player AND f.wickets > 0'],
     ARRAY[E'FROM kept_innings i\n     WHERE i.player_id = p_player AND i.bat', E'FROM kept_innings f\n     WHERE f.player_id = p_player AND f.bowled AND f.wickets > 0']),
    ('player_best_context(uuid,uuid)', '4fb26bbc82cb314a67d2d7c4aeb976d3', 
     ARRAY['match_verified(m.id)', $q$CASE WHEN f.fixture_class = 'friendly' THEN$q$, E'\n    CROSS JOIN LATERAL fixture_class(m.id) f'],
     -- fixture_class()'s friendly is no competition; its other answer works out the result, which a best does not ask.
     ARRAY['career_verified(m.id)', 'CASE WHEN m.competition_id IS NULL THEN', '']),
    ('recognition(uuid)', '247dd8218ef35c6fd692c9d28fd42176', ARRAY['FROM player_milestone '], ARRAY['FROM kept_milestone '])) v(fn, was, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b[1] IN v_src) > 0;   -- a second paste
    IF md5(v_src) <> e.was THEN RAISE EXCEPTION 'db/255: % is not the body this file was written against (md5 %)', e.fn, md5(v_src); END IF;
    v_src := pg_get_functiondef(e.fn::regprocedure);
    FOR i IN 1 .. cardinality(e.a) LOOP
      IF (length(v_src) - length(replace(v_src, e.a[i], ''))) / length(e.a[i]) <> 1 THEN RAISE EXCEPTION 'db/255: % does not say once: %', e.fn, e.a[i]; END IF;
      v_src := replace(v_src, e.a[i], e.b[i]);
    END LOOP;
    EXECUTE v_src;
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/255: % lost its rights', e.fn; END IF;
  END LOOP;
END $edits$;

-- ── 8 · Who may read and call what ─────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app_views constant text[] := ARRAY['career_line', 'kept_line', 'kept_innings', 'kept_career', 'kept_career_season', 'kept_fielding', 'kept_dismissal', 'kept_milestone'];
  own_rels  constant text[] := ARRAY['career_match', 'career_kept', 'match_log_open'];
  -- career_fold() reads as its caller; career_keep() and career_keep_missed() answer a count.
  app_fns constant text[] := ARRAY['career_fold(uuid)', 'career_kept_answers()', 'career_keep(integer)', 'career_keep_missed()'];
  own_fns constant text[] := ARRAY['career_mark(uuid[])', 'career_mark_balls()', 'career_mark_row()', 'career_keep_match(uuid)', 'career_keep_all()', 'career_verified(uuid)', 'career_asks_the_log_question()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app_views || own_rels LOOP EXECUTE format('REVOKE ALL ON %I FROM %s', f, r); END LOOP;
    FOREACH f IN ARRAY app_fns || own_fns LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY app_views LOOP EXECUTE format('GRANT SELECT ON %I TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app_fns LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app_views || own_rels LOOP
    IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                WHERE c.oid = f::regclass AND a.grantee <> c.relowner
                  AND NOT (f = ANY (app_views) AND a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'SELECT')) THEN
      RAISE EXCEPTION 'db/255: somebody else holds a right on %', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY app_fns || own_fns LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR p.prosecdef = (f = 'career_fold(uuid)')
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app_fns)) THEN
      RAISE EXCEPTION 'db/255: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
  -- The question of the match, word for word ball_event_live's.
  IF NOT career_asks_the_log_question() THEN RAISE EXCEPTION 'db/255: match_log_open does not ask what ball_event_live asks'; END IF;
END $grants$;

-- ── 9 · What there is, worked out ──────────────────────────────────
SELECT career_keep_all() AS matches_kept;

RESET lock_timeout;
