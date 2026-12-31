-- ══════════════════════════════════════════════════════════════════
--  263 · Pages that stay quick when a school has history
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. With a season's matches on file, a boy's profile, his coach's
-- page, Today and the match list asked the same dear question at every match,
-- and some of them at every ball. Each is now asked once, or its answer kept.
-- WHO MAY READ WHAT IS NOT TOUCHED, and no answer changes: the question that
-- decides (app_can()) is the same text, asked fewer times.
--
--   ~ ball_log_pinned()          the log's pin, known by the catalogue's own rows (1)
--   + match_result_work(match)   what match_result_compute() was, its body unchanged. A
--                                later change to how a result is worked out goes HERE
--   ~ match_result_compute(match)   what is kept, where match_result_inputs() is still what
--                                it was worked out from; else worked out (2)
--   + match_result_kept          closed: no policy, no grant
--   + kept_score                 match_live_score's rows, for the reader who has the whole log (3)
--   ~ my_child_fixtures(), my_own_sheet_fixtures(), my_own_side_fixtures(), my_fixture_ends()
--                                app_can() asked once a side and boy, not once a fixture; what
--                                each was is beside it as …_each(), and answers wherever the
--                                fixture itself can matter (4)
--   ~ career_line, team_cap, workload(), record_lines(), venue_par_pool(),
--     shot_detail_matches(), app_can_list()   the same rows, asked once (5, 8)
--   ~ match_read                 its three arms in another order (6)
--   + career_line_when, player_age_groups(boys)   for the ratings and the player list (7, 8b)
--
-- NOTHING KEPT CAN GO STALE. A result is given only while everything it was
-- worked out from, read again as it is asked for, is what it was: the match's
-- row, its log, the balls put right, the decisions, the conditions, and the
-- rules themselves. A trigger says what to keep again; if one never fired, the
-- answer would be slower and not wrong.
--
-- TO PASTE: after db/262, as the schema owner, as ONE TRANSACTION. Safe to paste
-- twice. It works out every finished match once, so it takes a minute where there
-- are many. If an earlier file is pasted again after it, paste this one again:
-- the answers are the same without it, and slow. Its proof is db/99 §242.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('career_keep_match(uuid)') IS NULL OR to_regprocedure('ball_log_repin()') IS NULL OR to_regprocedure('shot_detail_matches(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/263 needs the files up to db/262: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/263: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · The log's pin, asked cheaply ───────────────────────────────
-- ball_log_pinned() (db/152) worked out an md5 of the view's whole rule at
-- every use of the log, 0.7 ms a time and 84 times a match's result. The rows
-- of the catalogue that md5 is of are now known by where they are and which
-- transaction wrote them (oid, ctid, xmin): a row version is never changed in
-- place, so the same version is the same policy and the same rule. Where they
-- are not the same rows (a vacuum full, a restore) the md5 is asked as before.
ALTER TABLE ball_log_pin ADD COLUMN IF NOT EXISTS rows_seen text;
COMMENT ON COLUMN ball_log_pin.rows_seen IS
  'db/263: the fingerprint, then the catalogue rows (oid, ctid, xmin) it was taken from. The same rows are the same fingerprint.';

CREATE OR REPLACE FUNCTION ball_log_rows() RETURNS text AS $$
  SELECT coalesce((SELECT string_agg(p.oid::text || p.ctid::text || p.xmin::text, ',' ORDER BY p.oid) FROM pg_policy p
                    WHERE p.polrelid IN ('ball_event'::regclass, 'match'::regclass, 'ball_event_rejudged'::regclass) AND p.polcmd IN ('r', '*')), '')
      || '|' || coalesce((SELECT r.oid::text || r.ctid::text || r.xmin::text FROM pg_rewrite r
                           WHERE r.ev_class = 'ball_event_live'::regclass AND r.rulename = '_RETURN'), '')
      || '|' || coalesce((SELECT coalesce(c.reloptions::text, '') || ':' || c.relowner::text FROM pg_class c WHERE c.oid = 'ball_event_live'::regclass), '')
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION ball_log_pinned() RETURNS boolean AS $$
  SELECT coalesce((SELECT CASE WHEN p.rows_seen = p.fingerprint || '|' || ball_log_rows() THEN true
                               ELSE p.fingerprint = ball_log_fingerprint() END FROM ball_log_pin p WHERE p.id = 1), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION ball_log_repin() RETURNS text AS $$
BEGIN
  IF NOT ball_log_text_pinned() THEN
    RAISE EXCEPTION 'ball_log_repin: not pinned: %',
      coalesce(ball_log_policies_unpinned(), 'ball_event_live is not db/152''s text');
  END IF;
  INSERT INTO ball_log_pin (id, fingerprint, rows_seen) VALUES (1, ball_log_fingerprint(), ball_log_fingerprint() || '|' || ball_log_rows())
  ON CONFLICT (id) DO UPDATE SET fingerprint = EXCLUDED.fingerprint, rows_seen = EXCLUDED.rows_seen, pinned_at = now();
  RETURN ball_log_fingerprint();
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
UPDATE ball_log_pin SET rows_seen = fingerprint || '|' || ball_log_rows() WHERE fingerprint = ball_log_fingerprint();

-- ── 2 · A match's result, worked out once ──────────────────────────
-- match_result_compute() folds a whole match, and one screen asks it of every
-- match of a season, some of them three times. Its answer is now kept beside
-- match_result_inputs(): everything it was worked out from, read again at
-- every use. The kept answer is given only while the two are the same, so a
-- ball, a void, an approved correction, a decision made or withdrawn, a new
-- status, name, start or playing condition, or a later file that changes a
-- rule, is in the next answer whoever has kept what. Nothing is marked, so
-- nothing can be missed.
--
-- Nobody reads match_result_kept: row security on, no policy, no grant, and
-- who may read a result is asked where it always was (match_result_readable()
-- and each caller's own check).
DO $move$
BEGIN
  IF to_regprocedure('match_result_work(uuid)') IS NULL THEN
    ALTER FUNCTION match_result_compute(uuid) RENAME TO match_result_work;
  END IF;
END $move$;
COMMENT ON FUNCTION match_result_work(uuid) IS
  'db/263: a match''s result worked out from its log (db/69, db/71, db/73, db/121: match_result_compute() until this file). Asked by match_result_compute() alone.';

CREATE TABLE IF NOT EXISTS match_result_kept (
  match_id uuid PRIMARY KEY REFERENCES match(id) ON DELETE CASCADE,
  outcome text, margin_kind text, margin integer, decided_by text, winner_side text, winner_school_id uuid,
  winner_team_code text, winner_key text, super_overs jsonb, decision jsonb, decision_applied boolean,
  play_outcome text, play_winner_side text, play_winner_key text, play_margin_kind text, play_margin integer,
  innings jsonb, result_hash text,
  inputs  text NOT NULL,
  kept_at timestamptz NOT NULL DEFAULT now(),
  -- match_live_score's rows of the match, for kept_score (§3). Null where a ball is at a school that is not the
  -- match's: its readers are asked ball by ball, so nothing kept can answer them.
  scores  jsonb
);
ALTER TABLE match_result_kept ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE match_result_kept IS
  'db/263: match_result_work()''s answer, and what it was worked out from (match_result_inputs()). Given by match_result_compute() only while the inputs are the same. Nobody reads it directly.';

-- What a result is worked out by (plpgsql, here and below: planned once a
-- session, not at every question). A rule written again is another row of the
-- catalogue (xmin, ctid), so what was kept under the old one no longer stands.
CREATE OR REPLACE FUNCTION match_result_rules() RETURNS text AS $$
BEGIN
  RETURN (SELECT string_agg(p.xmin::text || p.ctid::text, '' ORDER BY p.oid)
         || (SELECT string_agg(r.xmin::text || r.ctid::text, '' ORDER BY r.ev_class) FROM pg_rewrite r
              WHERE r.ev_class IN ('ball_event_live'::regclass, 'match_live_score'::regclass) AND r.rulename = '_RETURN')
    FROM pg_proc p WHERE p.oid = ANY (ARRAY[
      'match_result_work(uuid)', 'innings_result_state(uuid,smallint,jsonb,boolean)', 'innings_par_as_folded(uuid,smallint)', 'innings_stop_open(uuid,smallint)',
      'result_key_eq(text,text)', 'ball_counts_in_over(text,jsonb)', 'ball_is_fair(text,jsonb)', 'ball_retirement_dismissal(text,text,text,jsonb)',
      'ball_wicket_stands(uuid,smallint,integer,text,text,text)', 'ball_is_wicket(text,text)', 'ball_on_free_hit(uuid,smallint,integer)', 'ball_gives_free_hit(text,jsonb)',
      'match_free_hits_apply(uuid)', 'play_free_hit(jsonb,text)', 'free_hits_apply(text)', 'dismissal_stands_on_free_hit(text)', 'dismissal_is_bowlers(text)',
      'innings_end_squad(integer,smallint)', 'innings_over_said(integer,integer,integer,integer,integer,integer,boolean,boolean)',
      'innings_over_reason(integer,integer,integer,integer,integer,integer)', 'penalty_carried_as_folded(uuid,smallint)', 'penalty_credit_as_folded(uuid,smallint)',
      'penalty_runs_as_folded(text,jsonb)', 'penalty_to_fielding_as_folded(text,jsonb)', 'play_overs(jsonb,integer)', 'scorebook_balls(jsonb)', 'scorebook_overs_balls(text)',
      'scorebook_is_count(jsonb)', 'to_over_end(integer)', 'ball_type_as_folded(text,text)', 'innings_super_over(jsonb)', 'retirement_resumed(uuid,smallint,integer,text)',
      'over_places(uuid,smallint,integer,text,text,jsonb)', 'over_end_places(uuid,smallint,integer)', 'balls_since_the_umpires_word(uuid,smallint,integer)']::regprocedure[]));
END $$ LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp;

-- The log is only ever added to, so its last ball and how many there are say
-- which log it is. The rest are the rows themselves.
CREATE OR REPLACE FUNCTION match_result_inputs(p_match uuid) RETURNS text AS $$
BEGIN
  RETURN (SELECT md5(concat_ws('|', m::text,
           (SELECT count(*) || ':' || max(e.seq) FROM ball_event e WHERE e.match_id = m.id),
           (SELECT md5(c.doc::text) FROM match_conditions c WHERE c.match_id = m.id),
           '/', (SELECT string_agg(d::text, ',' ORDER BY d.id) FROM match_result_decision d WHERE d.match_id = m.id),
           '/', (SELECT string_agg(j::text, ',' ORDER BY j.seq) FROM ball_event_rejudged j WHERE j.match_id = m.id),
           '/', match_result_rules()))
    FROM match m WHERE m.id = p_match);
END $$ LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION match_result_compute(p_match uuid)
RETURNS TABLE (match_id uuid, outcome text, margin_kind text, margin integer, decided_by text, winner_side text, winner_school_id uuid,
               winner_team_code text, winner_key text, super_overs jsonb, decision jsonb, decision_applied boolean, play_outcome text,
               play_winner_side text, play_winner_key text, play_margin_kind text, play_margin integer, innings jsonb, result_hash text) AS $$
#variable_conflict use_column
BEGIN
  -- Kept from the whole log, so only for a caller who reads the whole log: the owner, and what runs as him.
  IF NOT row_security_active('ball_event'::regclass) THEN
    RETURN QUERY SELECT k.match_id, k.outcome, k.margin_kind, k.margin, k.decided_by, k.winner_side, k.winner_school_id, k.winner_team_code, k.winner_key,
                        k.super_overs, k.decision, k.decision_applied, k.play_outcome, k.play_winner_side, k.play_winner_key, k.play_margin_kind,
                        k.play_margin, k.innings, k.result_hash
                   FROM match_result_kept k WHERE k.match_id = p_match AND k.inputs = match_result_inputs(p_match);
    IF FOUND THEN RETURN; END IF;
  END IF;
  RETURN QUERY SELECT w.* FROM match_result_work(p_match) w;
END $$ LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION match_result_compute(uuid) IS
  'db/263: a match''s result, as describeResult() has it: kept, while everything it was worked out from is the same; else worked out now (match_result_work()).';

-- One statement, so the inputs and the answer are of the same moment.
CREATE OR REPLACE FUNCTION match_result_keep(p_match uuid) RETURNS void AS $$
  INSERT INTO match_result_kept AS k
  SELECT w.*, match_result_inputs(p_match), now(),
         CASE WHEN NOT EXISTS (SELECT 1 FROM ball_event e JOIN match m ON m.id = e.match_id WHERE e.match_id = p_match AND e.school_id <> m.school_id)
              THEN coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.innings) FROM match_live_score s WHERE s.match_id = p_match), '[]') END
    FROM match_result_work(p_match) w
  ON CONFLICT (match_id) DO UPDATE SET (outcome, margin_kind, margin, decided_by, winner_side, winner_school_id, winner_team_code, winner_key, super_overs,
      decision, decision_applied, play_outcome, play_winner_side, play_winner_key, play_margin_kind, play_margin, innings, result_hash, inputs, kept_at, scores)
    = (EXCLUDED.outcome, EXCLUDED.margin_kind, EXCLUDED.margin, EXCLUDED.decided_by, EXCLUDED.winner_side, EXCLUDED.winner_school_id, EXCLUDED.winner_team_code,
      EXCLUDED.winner_key, EXCLUDED.super_overs, EXCLUDED.decision, EXCLUDED.decision_applied, EXCLUDED.play_outcome, EXCLUDED.play_winner_side,
      EXCLUDED.play_winner_key, EXCLUDED.play_margin_kind, EXCLUDED.play_margin, EXCLUDED.innings, EXCLUDED.result_hash, EXCLUDED.inputs, EXCLUDED.kept_at, EXCLUDED.scores)
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Kept with the match's figures (db/255), by the server's own turn every few
-- seconds: career_mark() already marks a match whose log, status or conditions
-- changed; a decision and the sides' names are added. A mark that is missed
-- costs time and never a wrong answer; career_keep_missed() finds it hourly.
CREATE OR REPLACE FUNCTION career_keep_match(p_match uuid) RETURNS boolean AS $$
DECLARE v_mixed boolean;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'career_keep_match: runs at read committed, so that it reads what was saved before it had the match';
  END IF;
  PERFORM 1 FROM match m WHERE m.id = p_match FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  BEGIN
    PERFORM match_result_keep(p_match);
  EXCEPTION WHEN OTHERS THEN
    -- The players' figures are kept all the same; the result is worked out when it is asked.
    RAISE WARNING 'match_result_keep: match % was not kept (%)', p_match, SQLSTATE;
  END;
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

CREATE OR REPLACE FUNCTION career_keep_missed() RETURNS integer AS $$
DECLARE v uuid[];
BEGIN
  SELECT coalesce(array_agg(m.id), '{}') INTO v
    FROM match m
   CROSS JOIN LATERAL (SELECT max(e.seq) AS seq FROM ball_event e WHERE e.match_id = m.id) e
    LEFT JOIN career_match c ON c.match_id = m.id
   WHERE e.seq IS NOT NULL
     AND (c.match_id IS NULL OR (c.through_seq IS DISTINCT FROM e.seq AND NOT c.stale)
          -- db/263: or its result is no longer the one kept.
          OR (NOT c.stale AND NOT EXISTS (SELECT 1 FROM match_result_kept k WHERE k.match_id = m.id AND k.inputs = match_result_inputs(m.id))));
  PERFORM career_mark(v);
  RETURN cardinality(v);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER IF EXISTS career_mark ON match_result_decision;
CREATE TRIGGER career_mark AFTER INSERT OR UPDATE OR DELETE ON match_result_decision FOR EACH ROW EXECUTE FUNCTION career_mark_row('match_id');
DROP TRIGGER IF EXISTS career_mark ON match;
CREATE TRIGGER career_mark AFTER UPDATE OF format, school_id, status, starts_at, team_code, opponent, away_school_id, away_team_code ON match FOR EACH ROW
  WHEN ((OLD.format, OLD.school_id, OLD.status, OLD.starts_at, OLD.team_code, OLD.opponent, OLD.away_school_id, OLD.away_team_code)
        IS DISTINCT FROM (NEW.format, NEW.school_id, NEW.status, NEW.starts_at, NEW.team_code, NEW.opponent, NEW.away_school_id, NEW.away_team_code))
  EXECUTE FUNCTION career_mark_row('id');

-- ── 3 · A season's scores ───────────────────────────────────────────
-- match_live_score adds up a match ball by ball, and a rivalry or a season
-- asks it of every match there is. kept_score gives the same rows: as they
-- were kept, to exactly whoever reads that match's log (match_log_open, the
-- question db/255's career_line asks); worked out now, from the balls the
-- caller reads, where nothing kept stands.
CREATE OR REPLACE FUNCTION match_scores(p_match uuid, p_kept jsonb)
RETURNS TABLE (innings smallint, runs bigint, wickets bigint, legal_balls bigint, last_seq integer, last_ball_at timestamptz, super_over smallint) AS $$
#variable_conflict use_column
BEGIN
  IF p_kept IS NOT NULL THEN
    RETURN QUERY SELECT s.innings, s.runs, s.wickets, s.legal_balls, s.last_seq, s.last_ball_at, s.super_over
                   FROM jsonb_to_recordset(p_kept) s(innings smallint, runs bigint, wickets bigint, legal_balls bigint, last_seq integer, last_ball_at timestamptz, super_over smallint);
  ELSE
    RETURN QUERY SELECT s.innings, s.runs, s.wickets, s.legal_balls, s.last_seq, s.last_ball_at, s.super_over FROM match_live_score s WHERE s.match_id = p_match;
  END IF;
END $$ LANGUAGE plpgsql STABLE COST 1000 ROWS 2 SET search_path = pg_catalog, public, pg_temp;

-- Whether what was kept under these inputs still stands: yes or no, to whoever holds them.
CREATE OR REPLACE FUNCTION match_kept_stands(p_match uuid, p_inputs text) RETURNS boolean AS $$
BEGIN
  RETURN coalesce(p_inputs = match_result_inputs(p_match), false);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER COST 500 SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE VIEW kept_score WITH (security_invoker = false, security_barrier = true) AS
SELECT m.id AS match_id, s.innings, s.runs, s.wickets, s.legal_balls, s.last_seq, s.last_ball_at, s.super_over
  FROM match m
  LEFT JOIN match_result_kept k ON k.match_id = m.id AND k.scores IS NOT NULL
       AND (SELECT career_kept_answers() OR NOT row_security_active('ball_event'::regclass))
       AND match_kept_stands(m.id, k.inputs)
  LEFT JOIN match_log_open o ON o.match_id = m.id
 CROSS JOIN LATERAL match_scores(m.id, k.scores) s
 WHERE (k.match_id IS NULL OR o.match_id IS NOT NULL)
   AND EXISTS (SELECT 1 FROM ball_event e WHERE e.match_id = m.id);
COMMENT ON VIEW kept_score IS
  'db/263: match_live_score, row for row, of the matches whose log the caller reads: kept, or worked out now where nothing kept stands.';

-- ── 4 · The fixtures my links reach, asked once a side ─────────────
-- Every policy that reaches a fixture asks my_fixture_ends(), and it asked
-- app_can() of each fixture in turn: 117 questions for a boy with three
-- seasons, 40 ms, up to nine times a screen. All app_can() makes of the
-- fixture is whether an assignment of the caller's names it, whether he is on
-- a pad there, and an umpire's two capabilities. Where none of those can be
-- so, its answer is one a school, a side and a boy, and it is asked that
-- once. Where any can, each fixture is asked as before. The function as it
-- stood is kept as my_fixture_ends_each(), and db/99 section 242 holds this
-- one to it for every reader.
DO $copy$
DECLARE v_def text := pg_get_functiondef('my_fixture_ends(text)'::regprocedure);
BEGIN
  IF v_def !~ 'my_fixture_ends_each' THEN
    EXECUTE replace(v_def, 'FUNCTION public.my_fixture_ends(', 'FUNCTION public.my_fixture_ends_each(');
  END IF;
END $copy$;
COMMENT ON FUNCTION my_fixture_ends_each(text) IS
  'db/263: my_fixture_ends() as db/129 and db/187 wrote it, app_can() asked of every fixture. Asked by my_fixture_ends() where the fixture matters.';

-- Whether app_can()'s answer to this caller, about this capability, can turn on which fixture is asked about.
CREATE OR REPLACE FUNCTION app_can_minds_the_fixture(p_capability text) RETURNS boolean AS $$
BEGIN
  RETURN coalesce(app_pad_scoped(), true) OR p_capability IS NULL OR p_capability IN ('officiating.report', 'discipline.write')
      OR EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = app_user_id() AND a.fixture_id IS NOT NULL);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION my_fixture_ends(p_capability text) RETURNS TABLE (match_id uuid, school_id uuid, team_code text) AS $$
#variable_conflict use_column
BEGIN
  IF app_can_minds_the_fixture(p_capability) THEN
    RETURN QUERY SELECT e.match_id, e.school_id, e.team_code FROM my_fixture_ends_each(p_capability) e;
    RETURN;
  END IF;
  RETURN QUERY
  WITH linked AS MATERIALIZED (
    SELECT DISTINCT p.id, p.school_id
      FROM role_assignment a JOIN assignment_subject g ON g.assignment_id = a.id JOIN player p ON p.id = g.player_id
     WHERE a.person_id = app_user_id()
  ), own AS MATERIALIZED (
    SELECT p.id, p.school_id, p.team_code FROM player p WHERE p.id = ANY (my_own_boy())
  ), sides AS MATERIALIZED (
    -- Every side a boy of his was ever on, at the school he is at: none once he has left it (db/187).
    SELECT tm.player_id, tm.school_id, tm.team_code, tm.joined_on, tm.left_on
      FROM team_membership tm JOIN player p ON p.id = tm.player_id AND p.school_id = tm.school_id
     WHERE tm.sport = 'cricket' AND (tm.player_id IN (SELECT l.id FROM linked l) OR tm.player_id IN (SELECT o.id FROM own o))
       AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = tm.player_id AND d.returned_on IS NULL AND d.left_on <= sa_today())
  ), ends AS MATERIALIZED (
    -- Each match at each of its ends.
    SELECT m.id, e.side, e.school_id, e.team_code, sa_date(m.starts_at) AS day
      FROM match m CROSS JOIN LATERAL (VALUES ('home', m.school_id, m.team_code), ('away', m.away_school_id, m.away_team_code)) e(side, school_id, team_code)
     WHERE e.school_id IN (SELECT l.school_id FROM linked l UNION SELECT o.school_id FROM own o)
  ), found AS MATERIALIZED (
    -- (2) a boy his links name, on that side on the fixture's day: asked at that side
    SELECT e.id, e.school_id, e.team_code, e.team_code AS ask_team, l.id AS boy
      FROM linked l JOIN sides s ON s.player_id = l.id JOIN ends e ON e.school_id = s.school_id AND e.team_code = s.team_code
           AND s.joined_on <= e.day AND (s.left_on IS NULL OR s.left_on >= e.day)
    UNION
    -- (3) on that end's sheet
    SELECT e.id, e.school_id, e.team_code, e.team_code, l.id
      FROM linked l JOIN match_squad q ON q.player_id = l.id AND NOT q.withdrawn JOIN ends e ON e.id = q.match_id AND e.side = q.side AND e.school_id = l.school_id
    UNION
    -- (4) the boy himself on this end's sheet: asked at his own side
    SELECT e.id, e.school_id, e.team_code, o.team_code, o.id
      FROM own o JOIN match_squad q ON q.player_id = o.id AND NOT q.withdrawn JOIN ends e ON e.id = q.match_id AND e.side = q.side AND e.school_id = o.school_id
    UNION
    -- (5) the boy himself, his side on the day: asked at his own side
    SELECT e.id, e.school_id, e.team_code, o.team_code, o.id
      FROM own o JOIN sides s ON s.player_id = o.id JOIN ends e ON e.school_id = s.school_id AND e.team_code = s.team_code
           AND s.joined_on <= e.day AND (s.left_on IS NULL OR s.left_on >= e.day)
  ), asked AS MATERIALIZED (
    SELECT f.school_id, f.ask_team, f.boy, app_can(p_capability, f.school_id, f.ask_team, f.boy, min(f.id::text)::uuid) AS yes
      FROM found f GROUP BY f.school_id, f.ask_team, f.boy
  )
  SELECT DISTINCT f.id, f.school_id, f.team_code
    FROM found f JOIN asked a ON a.yes AND a.school_id = f.school_id AND a.boy = f.boy AND a.ask_team IS NOT DISTINCT FROM f.ask_team;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The three lists ball_event's policy and ball_event_live ask, the same way:
-- each as it stood kept beside it (…_each()), and asked where the fixture matters.
DO $copy$
DECLARE f text; v_def text;
BEGIN
  FOREACH f IN ARRAY ARRAY['my_child_fixtures', 'my_own_sheet_fixtures', 'my_own_side_fixtures'] LOOP
    v_def := pg_get_functiondef((f || '()')::regprocedure);
    IF position('_each' IN v_def) = 0 THEN EXECUTE replace(v_def, 'FUNCTION public.' || f || '(', 'FUNCTION public.' || f || '_each('); END IF;
  END LOOP;
END $copy$;

CREATE OR REPLACE FUNCTION my_child_fixtures() RETURNS uuid[] AS $$
BEGIN
  IF app_can_minds_the_fixture('fixture.read') THEN RETURN my_child_fixtures_each(); END IF;
  RETURN (
    WITH linked AS MATERIALIZED (
      SELECT DISTINCT p.id, p.school_id
        FROM role_assignment a JOIN assignment_subject g ON g.assignment_id = a.id JOIN player p ON p.id = g.player_id
       WHERE a.person_id = app_user_id() AND a.active AND g.verification_state = 'verified'
    ), ends AS MATERIALIZED (
      SELECT m.id, e.side, e.school_id, e.team_code, sa_date(m.starts_at) AS day
        FROM match m CROSS JOIN LATERAL (VALUES ('home', m.school_id, m.team_code), ('away', m.away_school_id, m.away_team_code)) e(side, school_id, team_code)
       WHERE e.school_id IN (SELECT l.school_id FROM linked l)
    ), found AS MATERIALIZED (
      SELECT e.id, e.school_id, e.team_code, l.id AS boy
        FROM linked l JOIN ends e ON e.school_id = l.school_id
        JOIN team_membership tm ON tm.player_id = l.id AND tm.school_id = e.school_id AND tm.sport = 'cricket' AND tm.team_code = e.team_code
             AND tm.joined_on <= e.day AND (tm.left_on IS NULL OR tm.left_on >= e.day)
       WHERE NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = l.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
      UNION
      SELECT e.id, e.school_id, e.team_code, l.id
        FROM linked l JOIN ends e ON e.school_id = l.school_id
        JOIN match_squad s ON s.match_id = e.id AND s.player_id = l.id AND s.side = e.side AND NOT s.withdrawn
    ), asked AS MATERIALIZED (
      SELECT f.school_id, f.team_code, f.boy, app_can('fixture.read', f.school_id, f.team_code, f.boy, min(f.id::text)::uuid) AS yes
        FROM found f GROUP BY f.school_id, f.team_code, f.boy
    )
    SELECT coalesce(array_agg(DISTINCT f.id), '{}'::uuid[])
      FROM found f JOIN asked a ON a.yes AND a.school_id = f.school_id AND a.boy = f.boy AND a.team_code IS NOT DISTINCT FROM f.team_code);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION my_own_sheet_fixtures() RETURNS uuid[] AS $$
BEGIN
  IF app_can_minds_the_fixture('fixture.read') THEN RETURN my_own_sheet_fixtures_each(); END IF;
  RETURN (
    WITH own AS MATERIALIZED (
      -- asked of the boy once: he answers for himself at his own side, whichever the fixture
      SELECT p.id, p.school_id FROM player p
       WHERE p.id = ANY (my_own_boy()) AND app_can('fixture.read', p.school_id, p.team_code, p.id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)
    )
    SELECT coalesce(array_agg(DISTINCT m.id), '{}'::uuid[])
      FROM own p JOIN match_squad s ON s.player_id = p.id AND NOT s.withdrawn
      JOIN match m ON m.id = s.match_id AND p.school_id = CASE WHEN s.side = 'home' THEN m.school_id ELSE m.away_school_id END);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION my_own_side_fixtures() RETURNS uuid[] AS $$
BEGIN
  IF app_can_minds_the_fixture('fixture.read') THEN RETURN my_own_side_fixtures_each(); END IF;
  RETURN (
    WITH own AS MATERIALIZED (
      SELECT p.id, p.school_id FROM player p
       WHERE p.id = ANY (my_own_boy()) AND app_can('fixture.read', p.school_id, p.team_code, p.id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)
         AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
    )
    SELECT coalesce(array_agg(DISTINCT m.id), '{}'::uuid[])
      FROM own p JOIN team_membership tm ON tm.player_id = p.id AND tm.school_id = p.school_id AND tm.sport = 'cricket'
      JOIN match m ON ((m.school_id = tm.school_id AND m.team_code = tm.team_code) OR (m.away_school_id = tm.school_id AND m.away_team_code = tm.team_code))
                  AND tm.joined_on <= sa_date(m.starts_at) AND (tm.left_on IS NULL OR tm.left_on >= sa_date(m.starts_at)));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · Whose lines, asked once ────────────────────────────────────
-- career_line (db/255), its rows unchanged. Which matches' logs the caller
-- reads is worked out once a statement and held; joined to a season it was
-- worked out again at every fixture (sixteen times, for a boy's own seasons).
CREATE OR REPLACE VIEW career_line WITH (security_invoker = false, security_barrier = true) AS
WITH open AS MATERIALIZED (SELECT o.match_id, o.starts_at FROM match_log_open o)
SELECT k.*, o.starts_at
  FROM career_kept k
  JOIN career_match c ON c.match_id = k.match_id AND NOT c.stale
  JOIN open o ON o.match_id = k.match_id
 WHERE (SELECT career_kept_answers() OR NOT row_security_active('ball_event'::regclass))
UNION ALL
SELECT f.*, m.starts_at
  FROM career_match c
  JOIN match m ON m.id = c.match_id
 CROSS JOIN LATERAL career_fold(c.match_id) f
 WHERE CASE WHEN NOT (SELECT career_kept_answers() OR NOT row_security_active('ball_event'::regclass)) THEN true
            WHEN NOT c.stale THEN false
            ELSE c.mixed OR EXISTS (SELECT 1 FROM open o WHERE o.match_id = c.match_id) END;

-- ── 6 · The match policy, its cheap question first ─────────────────
-- match_read as db/129 left it, its three arms the same and in another order:
-- the fixtures a person's own links reach (one list, §4) before the two that
-- ask app_can() of the row. An OR's order changes no answer; a boy or a parent
-- was asked twice and more of every fixture before the list was looked at.
-- ball_event_live holds match_read's text by its hash, so the hash moves with
-- it and the pin is taken again; the view's own question is untouched.
ALTER POLICY match_read ON match USING (
     id IN (SELECT r.match_id FROM my_fixture_ends('fixture.read') r)
  OR (app_can('fixture.read', school_id, team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, id)
      AND ((NOT (SELECT app_reader_is_pupil())) OR pupil_side_on('fixture.read', school_id, team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, id)))
  OR (away_school_id IS NOT NULL
      AND (app_can('fixture.read', away_school_id, away_team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, id)
           AND ((NOT (SELECT app_reader_is_pupil())) OR pupil_side_on('fixture.read', away_school_id, away_team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, id)))));
DO $pin$
DECLARE
  v_def text := pg_get_functiondef('ball_log_policies_unpinned()'::regprocedure);
  v_new text := (SELECT md5(ball_log_norm(pg_get_expr(polqual, polrelid))) FROM pg_policy WHERE polrelid = 'match'::regclass AND polname = 'match_read');
BEGIN
  IF v_new <> '40f2cc662799d7e8ea5e4a9f5220d3b6' THEN RAISE EXCEPTION 'db/263: match_read came out as %, not the text this file writes', v_new; END IF;
  IF position('33a31e3efc91b9a2ec4bbad234ff1e64' IN v_def) > 0 THEN
    EXECUTE replace(v_def, '33a31e3efc91b9a2ec4bbad234ff1e64', v_new);
  ELSIF position(v_new IN v_def) = 0 THEN
    RAISE EXCEPTION 'db/263: ball_log_policies_unpinned() holds neither match_read''s old text nor its new one';
  END IF;
END $pin$;
SELECT ball_log_repin() AS log_pinned;

-- ── 7 · When a line's match was bowled ─────────────────────────────
-- A rating counts a boy's figures from the day his coach last assessed him.
-- career_line says what he made in a match; this says beside it when the
-- match's log runs from and to, so that a match wholly on one side of the day
-- is read from what is kept, and only one the day falls inside goes ball by
-- ball. The lines are career_line's own, so it shows nobody a match more.
CREATE OR REPLACE VIEW career_line_when WITH (security_invoker = false, security_barrier = true) AS
SELECT l.player_id, l.match_id, l.innings, l.card, l.bat, l.runs, l.balls, l.outs, l.bowl, l.conceded, l.legal_balls, l.wickets,
       s.log_from, s.log_to
  FROM career_line l
  JOIN (SELECT e.match_id, min(e.server_ts) AS log_from, max(e.server_ts) AS log_to FROM ball_event e GROUP BY e.match_id) s ON s.match_id = l.match_id;
COMMENT ON VIEW career_line_when IS
  'db/263: career_line with the first and last moment of its match''s log. Read by the ratings read.';

-- ── 8 · A side's caps ──────────────────────────────────────────────
-- team_cap (db/08), its rows unchanged. The sheets were read twice, and
-- `match` and `player` asked again of every name on one: they are read once.
CREATE OR REPLACE VIEW team_cap WITH (security_invoker = true) AS
WITH fx AS MATERIALIZED (
  SELECT m.id, m.starts_at, m.school_id, m.team_code, m.away_school_id, m.away_team_code FROM match m WHERE m.status IN ('live', 'complete')
), boys AS MATERIALIZED (
  SELECT p.id, p.school_id, p.full_name FROM player p
), apps AS MATERIALIZED (
  -- team_appearance (db/08), word for word over the two above.
  SELECT p.school_id, CASE s.side WHEN 'home' THEN m.team_code ELSE m.away_team_code END AS team_code,
         s.player_id, s.match_id, s.batting_no, (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date AS played_on
    FROM match_squad s
    JOIN fx m ON m.id = s.match_id
    JOIN boys p ON p.id = s.player_id
   WHERE NOT s.withdrawn AND NOT s.twelfth
     AND s.player_id = ANY (ARRAY(SELECT y.id FROM boys y))   -- before the sheet's own policy is asked of the rest
     AND (CASE s.side WHEN 'home' THEN m.school_id ELSE m.away_school_id END) = p.school_id
), firsts AS (
  SELECT DISTINCT ON (school_id, team_code, player_id)
         school_id, team_code, player_id, played_on AS first_on, batting_no AS first_batting_no, match_id AS first_match_id
    FROM apps
   ORDER BY school_id, team_code, player_id, played_on, match_id
), counts AS (
  SELECT school_id, team_code, player_id, count(*)::int AS appearances, max(played_on) AS last_on
    FROM apps GROUP BY school_id, team_code, player_id)
SELECT f.school_id, f.team_code, f.player_id, p.full_name, c.appearances, f.first_on, c.last_on, f.first_match_id,
       coalesce(b.caps_before, 0)
         + rank() OVER (PARTITION BY f.school_id, f.team_code
                        ORDER BY f.first_on, f.first_batting_no NULLS LAST, p.full_name)::int AS cap_no,
       b.caps_before IS NOT NULL AS baseline_set
  FROM firsts f
  JOIN boys p ON p.id = f.player_id
  JOIN counts c ON c.school_id = f.school_id AND c.team_code = f.team_code AND c.player_id = f.player_id
  LEFT JOIN cap_baseline b ON b.school_id = f.school_id AND b.team_code = f.team_code;

-- workload() (db/08 and after), the same figures: every over ever bowled
-- was put together to find the spells of the last week. They are put together of
-- that week's matches alone.
DO $workload$
DECLARE v_def text := pg_get_functiondef('workload(text)'::regprocedure); v_new text;
BEGIN
  IF position('db/263' IN v_def) > 0 THEN RETURN; END IF;
  v_new := replace(v_def, E'      FROM bowler_spell_counted s JOIN boys b ON b.id = s.bowler_id\n     WHERE ',
E'      FROM bowler_spell_counted s JOIN boys b ON b.id = s.bowler_id\n'
'     WHERE s.match_id = ANY (ARRAY(SELECT m.id FROM match m WHERE (m.starts_at AT TIME ZONE ''Africa/Johannesburg'')::date > sa_today() - 7)) -- db/263\n       AND ');
  IF v_new = v_def THEN RAISE EXCEPTION 'db/263: workload() is not the text this file changes'; END IF;
  EXECUTE v_new;
END $workload$;

-- record_lines() (db/145), the same boards: a side's innings and spells are
-- read from the kept lines (db/255), which are player_innings and
-- bowler_innings_figures side by side, and not from every ball again. What he
-- bowled in an innings is his balls and calls of over there, a card's with them.
DO $records$
DECLARE v_def text := pg_get_functiondef('record_lines(uuid,text)'::regprocedure); v_new text;
BEGIN
  IF position('kept_innings' IN v_def) > 0 THEN RETURN; END IF;
  v_new := replace(v_def, E'      JOIN player_innings i ON i.match_id = f.id\n', E'      JOIN kept_innings i ON i.match_id = f.id AND i.bat\n');
  v_new := replace(v_new, E'      JOIN bowler_innings_figures x ON x.match_id = f.id\n', E'      JOIN kept_innings x ON x.match_id = f.id AND x.bowled\n');
  v_new := replace(v_new,
$was$           (coalesce((SELECT sum(over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload))
                        FROM ball_event_career b
                       WHERE b.match_id = f.id AND b.innings = x.innings AND b.bowler_id = x.player_id
                         AND b.kind IN ('ball', 'over_call')), 0)
            + coalesce((SELECT sum(s.legal_balls) FROM summary_bowling_line s
                         WHERE s.match_id = f.id AND s.innings = x.innings AND s.player_id = x.player_id), 0))::integer AS lb
$was$,
$now$           coalesce((SELECT sum(l.legal_balls) FROM spells l
                      WHERE l.match_id = f.id AND l.innings = x.innings AND l.player_id = x.player_id), 0)::integer AS lb
$now$);
  v_new := replace(v_new, E'  bowl AS (\n', E'  spells AS MATERIALIZED (\n    SELECT l.match_id, l.innings, l.player_id, l.legal_balls FROM kept_line l JOIN fx ON fx.id = l.match_id WHERE l.bowl\n  ),\n  bowl AS (\n');
  IF length(v_new) - length(replace(v_new, 'kept_', '')) <> 3 * length('kept_') OR position('ball_event_career' IN v_new) > 0 THEN
    RAISE EXCEPTION 'db/263: record_lines() is not the text this file changes';
  END IF;
  EXECUTE v_new;
END $records$;

-- venue_par_pool() (db/74), the same pool: each match's first innings is the
-- one its result was worked out from, and not worked out again. Its question
-- to innings_result_state() was match_result_work()'s own, word for word.
DO $par$
DECLARE v_def text := pg_get_functiondef('venue_par_pool(uuid,integer,date)'::regprocedure); v_new text;
BEGIN
  IF position('match_result_compute' IN v_def) > 0 THEN RETURN; END IF;
  v_new := regexp_replace(v_def, 'CROSS JOIN LATERAL innings_result_state\(m\.id, f\.i, .*?\) s\n',
    E'CROSS JOIN LATERAL (SELECT (j->>''runs'')::integer AS runs, (j->>''overs'')::integer AS overs, j->>''end_reason'' AS end_reason,\n'
    '                              (j->>''sealed'')::boolean AS sealed, (j->>''summarised'')::boolean AS summarised\n'
    '                         FROM match_result_compute(m.id) r, jsonb_array_elements(r.innings) j\n'
    '                        WHERE (j->>''innings'')::smallint = f.i) s\n');
  IF v_new = v_def OR position('innings_result_state' IN v_new) > 0 THEN RAISE EXCEPTION 'db/263: venue_par_pool() is not the text this file changes'; END IF;
  EXECUTE v_new;
END $par$;

-- ── 8b · One boy's shots, and the ages on a list ───────────────────
-- shot_detail_matches() (db/262), the same matches. Whether he is the
-- reader's child, or of a side of hers today, does not turn on the match:
-- asked of no match it is that question alone, once. Where it is no, each
-- match is asked as before.
CREATE OR REPLACE FUNCTION shot_detail_matches(p_boy uuid) RETURNS SETOF uuid AS $$
  WITH k(id) AS MATERIALIZED (SELECT b.match_id FROM ball_event b WHERE b.striker_id = p_boy AND b.kind = 'ball'
                              UNION SELECT r.match_id FROM ball_event_rejudged r WHERE r.striker_id = p_boy)
  SELECT k.id FROM k
   WHERE (SELECT shot_detail_his(NULL::uuid, p_boy)) OR shot_detail_open(k.id) OR shot_detail_his(k.id, p_boy)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- player_age_groups() (db/260) of the boys named, and of nobody else: the
-- list of players already has its boys, and asked for everybody's again.
CREATE OR REPLACE FUNCTION player_age_groups(p_boys uuid[]) RETURNS TABLE (player_id uuid, age_group integer) AS $$
  SELECT p.id, age_group_told(p.born, sa_today())
    FROM player p
   WHERE p.id = ANY (p_boys) AND p.born IS NOT NULL AND app_can('player.age.read', p.school_id, '*'::text, p.id, NULL::uuid)
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

-- ── 8c · The staff list ────────────────────────────────────────────
-- app_can_list() (db/211), the same question of the same two capabilities.
-- role_assignment's policy asks it of every row, and an SQL function's one line
-- was planned again for each: a school's four hundred were 0.4 s of planning.
CREATE OR REPLACE FUNCTION app_can_list(p_capability text, p_school uuid, p_team text, p_person uuid, p_fixture uuid) RETURNS boolean AS $$
BEGIN
  RETURN CASE WHEN p_capability IN ('user.role.assign', 'user.invite')
              THEN app_can_held(p_capability, p_school, p_team, p_person, p_fixture) ELSE false END;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 9 · Who may call what, and what there is, worked out ───────────
DO $grants$
DECLARE
  f text; r text;
  -- match_scores() reads as its caller.
  app_fns constant text[] := ARRAY['match_scores(uuid,jsonb)', 'match_kept_stands(uuid,text)', 'my_fixture_ends(text)', 'my_fixture_ends_each(text)', 'my_child_fixtures()', 'my_child_fixtures_each()',
                                   'my_own_sheet_fixtures()', 'my_own_sheet_fixtures_each()', 'my_own_side_fixtures()', 'my_own_side_fixtures_each()', 'player_age_groups(uuid[])', 'shot_detail_matches(uuid)',
                                   'app_can_list(text, uuid, text, uuid, uuid)'];
  own_fns constant text[] := ARRAY['ball_log_rows()', 'ball_log_repin()', 'match_result_work(uuid)', 'match_result_compute(uuid)', 'match_result_rules()',
                                   'match_result_inputs(uuid)', 'match_result_keep(uuid)', 'career_keep_match(uuid)', 'app_can_minds_the_fixture(text)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON match_result_kept, kept_score, career_line_when FROM %s', r);
    FOREACH f IN ARRAY own_fns || app_fns LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  GRANT SELECT ON kept_score, career_line_when TO scrbrd_app;
  FOREACH f IN ARRAY app_fns LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
END $grants$;

SELECT career_keep_missed() AS matches_marked;
SELECT career_keep(2147483647) AS matches_kept;

RESET lock_timeout;
