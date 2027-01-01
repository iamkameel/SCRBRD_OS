-- ══════════════════════════════════════════════════════════════════
--  262 · After the match, one boy's shots are his own
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 27 Dec 2026: "once it is over, one boy's chart goes
-- back to him, his family and his side's staff". docs/design/READERS_child_data.md §3 B.
--
-- WHAT IS HELD. Of each ball: the shot, how he met it, where it went and how
-- far (shot, contact, trajectory, seg, zone, theta, radius, placement_source,
-- placement_null, close_position), in its columns, in its payload and in the
-- ball a correction wrote in its place. Never the runs, the wicket, who bowled
-- it or who faced it: the scorecard and the ball-by-ball stay with everybody
-- who may open the match.
--
-- WHEN. While a match is live nothing is held. It is over once its status is
-- anything but live, and once 36 hours have gone since its start and its last
-- ball (db/183's own limit): a match nobody closed is not being played. Nothing
-- is stored: a match that is put back on and is live again is open again.
--
-- WHO STILL HAS IT. The boy; a parent on a live link to him (is_family_of());
-- the coach, assistant coach or team manager of a side he is on, or of the side
-- he played that match for (player.shots.read, new); and whoever has the match's
-- book or a correction to it still open, for as long as it is.
--
--   + capability player.shots.read   coach, assistantcoach, teammanager; not the owner's key
--   + shot_detail_live(match)        is it being played?
--   + shot_detail_open(match)        is the whole match open to this reader?
--   + shot_detail_his(match, boy)    is this boy's his to read?
--   + shot_detail_balls(match)       THE question every road asks: the places in the log
--                                    he may read, or NULL for all of them
--   + shot_detail_matches(boy)       the same question of one boy, across matches
--   + shot_detail_strip(payload)     a payload without it
--   + match_log_seen(match, since)   the log as it is sent (db/118's rule and this one)
--   + shot_sectors_over(match)       a side's chart, and a bowler's to his own readers,
--                                    once it is over: how many scoring shots went to each
--                                    sector, and no runs, order or name
--   + shot_chart_told(whose)         not when it is nearly one boy's: that is his, and is held
--   ~ public_match_log, public_shot_sectors   the public page, the same
--
-- A BALL HAS TWO BOYS. It opens by its batter. Where a bowler was hit is given to
-- his own readers as a chart and never as balls: if his bowlers opened the balls,
-- the other school's coach would have every batter's chart.
--
-- TO PASTE: after db/261, as the schema owner, as ONE TRANSACTION. Safe to paste
-- twice. After it db/121 and db/218 are not to be pasted again. Its proof is
-- db/99 §241.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('player_hand(uuid)') IS NULL OR to_regprocedure('ball_event_payload_seen(uuid,text,text,uuid,jsonb)') IS NULL OR to_regprocedure('player_kept(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/262 needs db/261: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/262: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

INSERT INTO capability (name) VALUES ('player.shots.read') ON CONFLICT (name) DO NOTHING;
INSERT INTO role_capability (role, capability) VALUES
  ('coach', 'player.shots.read'), ('assistantcoach', 'player.shots.read'), ('teammanager', 'player.shots.read')
ON CONFLICT DO NOTHING;
UPDATE role_capability SET second_step = false WHERE capability = 'player.shots.read' AND second_step;


-- ── 1 · The question ───────────────────────────────────────────────
/** Is it being played? 36 hours from its start or its last ball, whichever is later. */
CREATE OR REPLACE FUNCTION shot_detail_live(p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM match m
     WHERE m.id = p_match AND m.status = 'live'
       AND greatest(m.starts_at, (SELECT b.server_ts FROM ball_event b WHERE b.match_id = m.id ORDER BY b.seq DESC LIMIT 1)) > now() - interval '36 hours')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is the whole match open to this reader: it is live, or its book or a correction to it is open in his hands? */
CREATE OR REPLACE FUNCTION shot_detail_open(p_match uuid) RETURNS boolean AS $$
  SELECT shot_detail_live(p_match) OR EXISTS (
    SELECT 1 FROM match m
     WHERE m.id = p_match AND app_user_id() IS NOT NULL AND NOT i_am_stopped_at(m.id)
       AND (-- the pen, on a match nobody has closed (his pad's own key too)
            (m.status NOT IN ('complete', 'abandoned')
             AND (coalesce(app_pad_scoped() AND app_pad_match() = m.id, false)
                  OR EXISTS (SELECT 1 FROM scoring_session s WHERE s.match_id = m.id AND s.state <> 'idle' AND s.holder_user_id = app_user_id())))
            OR (NOT app_pad_scoped()
                AND (-- the check book he keeps
                     EXISTS (SELECT 1 FROM match_check_book k WHERE k.match_id = m.id AND k.closed_at IS NULL AND k.keeper_id = app_user_id())
                     -- a correction he asked for as its scorer, or that is his to decide: a coach may ask for one too, and
                     -- asking must not show him the other side's
                     OR EXISTS (SELECT 1 FROM scoring_amendment a WHERE a.match_id = m.id AND a.state = 'pending'
                                   AND ((a.requested_by = app_user_id()
                                         AND (app_can('scoring.correct', a.school_id, match_team(a.match_id), NULL, a.match_id)
                                              OR EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id AND b.scorer_user_id = app_user_id())))
                                        OR app_can('scoring.amend.approve', a.school_id, match_team(a.match_id), NULL, a.match_id)))
                     -- a ball of his held for review, or one that is his to decide
                     OR EXISTS (SELECT 1 FROM ball_event_quarantine q WHERE q.match_id = m.id AND q.resolved_at IS NULL AND q.kind <> 'check'
                                   AND (q.scorer_user_id = app_user_id() OR app_can('scoring.amend.approve', q.school_id, match_team(q.match_id), NULL, q.match_id)))))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Is this boy's his to read, whatever the match's state: himself, his family, or the staff of a side of his? */
CREATE OR REPLACE FUNCTION shot_detail_his(p_match uuid, p_boy uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND EXISTS (
    SELECT 1 FROM player p
     WHERE p.id = player_kept(p_boy)
       AND (is_family_of(p.id) OR is_family_of(p_boy)
            OR (app_support_access_id() IS NULL AND NOT app_reader_is_pupil() AND NOT player_left_own_school(p.id)
                AND EXISTS (
                  SELECT 1 FROM (
                      SELECT p.team_code
                      UNION SELECT side_on(p.id, p.school_id, sa_today())
                      -- the side he played this match for: on its sheet, or on the side that day
                      UNION SELECT CASE WHEN m.school_id = p.school_id THEN m.team_code ELSE m.away_team_code END
                              FROM match m
                             WHERE m.id = p_match AND m.school_id IS DISTINCT FROM m.away_school_id AND p.school_id IN (m.school_id, m.away_school_id)
                               AND EXISTS (SELECT 1 FROM match_squad q WHERE q.match_id = m.id AND q.player_id IN (p.id, p_boy) AND NOT q.withdrawn)) s(side)
                   WHERE s.side IS NOT NULL
                     -- No fixture named: an assignment for one match never passes.
                     AND app_can('player.shots.read', p.school_id, s.side, p.id, NULL::uuid)))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * THE QUESTION: whose balls in this match may this reader have the shot of? The places in the log (seq), or
 * NULL for every one. A ball is its batter's as the scorecard now stands (db/121), and a correction's void is
 * the ball's it corrects. A batter with no record here is nobody's to read.
 */
CREATE OR REPLACE FUNCTION shot_detail_balls(p_match uuid) RETURNS integer[] AS $$
DECLARE v_boys uuid[]; v_seqs integer[];
BEGIN
  IF shot_detail_open(p_match) THEN RETURN NULL; END IF;
  -- MATERIALIZED, here and below: asked once of each boy, not of each ball.
  WITH x AS MATERIALIZED (
    SELECT b.striker_id AS id FROM ball_event b WHERE b.match_id = p_match AND b.kind = 'ball' AND b.striker_id IS NOT NULL
    UNION SELECT r.striker_id FROM ball_event_rejudged r WHERE r.match_id = p_match AND r.striker_id IS NOT NULL)
  SELECT coalesce(array_agg(x.id), '{}') INTO v_boys FROM x WHERE shot_detail_his(p_match, x.id);
  IF v_boys = '{}' THEN RETURN '{}'; END IF;
  SELECT coalesce(array_agg(b.seq), '{}') INTO v_seqs
    FROM ball_event b LEFT JOIN ball_event_rejudged r ON r.match_id = b.match_id AND r.seq = b.seq
   WHERE b.match_id = p_match AND b.kind = 'ball' AND CASE WHEN r.seq IS NOT NULL THEN r.striker_id ELSE b.striker_id END = ANY (v_boys);
  RETURN v_seqs || ARRAY(SELECT v.seq FROM ball_event v JOIN ball_event t ON t.match_id = v.match_id AND t.idempotency_key = v.payload ->> 'target'
                          WHERE v.match_id = p_match AND v.kind = 'void' AND t.seq = ANY (v_seqs));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The matches this reader may have one boy's shots of: the wheel across his innings. */
CREATE OR REPLACE FUNCTION shot_detail_matches(p_boy uuid) RETURNS SETOF uuid AS $$
  WITH k(id) AS MATERIALIZED (SELECT b.match_id FROM ball_event b WHERE b.striker_id = p_boy AND b.kind = 'ball'
                              UNION SELECT r.match_id FROM ball_event_rejudged r WHERE r.striker_id = p_boy)
  SELECT k.id FROM k
   WHERE shot_detail_open(k.id) OR shot_detail_his(k.id, p_boy)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 2 · The log, as it is sent ─────────────────────────────────────
/** A payload without the shot, and without it in the ball a correction wrote (db/224). */
CREATE OR REPLACE FUNCTION shot_detail_strip(p jsonb) RETURNS jsonb AS $$
  SELECT CASE WHEN jsonb_typeof(p) IS DISTINCT FROM 'object' THEN p
              ELSE (p - k) || CASE WHEN jsonb_typeof(p -> 'replacement') = 'object' THEN jsonb_build_object('replacement', (p -> 'replacement') - k) ELSE '{}'::jsonb END END
    FROM (SELECT ARRAY['shot', 'contact', 'trajectory', 'seg', 'zone', 'theta', 'radius', 'placementSource', 'placementNull', 'closePosition'] AS k) x
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/**
 * The log after a place in it, as a reader is sent it: ball_event under HIS OWN row security (an invoker, so it
 * shows no row he could not read), with a reason as db/118 says it and a shot as this file does.
 * The columns are EVENT_COLUMNS (services/api/write/events-api.mjs).
 */
CREATE OR REPLACE FUNCTION match_log_seen(p_match uuid, p_since integer DEFAULT 0)
RETURNS TABLE (seq integer, epoch integer, innings smallint, kind text, ball_type text, value smallint, shot text, contact text, trajectory text, seg smallint, zone text,
               striker_id uuid, non_striker_id uuid, bowler_id uuid, dismissed_id uuid, dismissal text, idempotency_key text,
               scorer_user_id uuid, device_id text, client_ts timestamptz, server_ts timestamptz, payload jsonb,
               theta smallint, radius numeric, placement_source text, placement_null text, close_position text, capture_profile text, recovered boolean) AS $$
  WITH d AS MATERIALIZED (SELECT shot_detail_balls(p_match) AS seqs)
  SELECT b.seq, b.epoch, b.innings, b.kind, b.ball_type, b.value,
         CASE WHEN x.may THEN b.shot END, CASE WHEN x.may THEN b.contact END, CASE WHEN x.may THEN b.trajectory END,
         CASE WHEN x.may THEN b.seg END, CASE WHEN x.may THEN b.zone END,
         b.striker_id, b.non_striker_id, b.bowler_id, b.dismissed_id, b.dismissal, b.idempotency_key,
         b.scorer_user_id, b.device_id, b.client_ts, b.server_ts,
         CASE WHEN x.may OR b.kind NOT IN ('ball', 'void') THEN y.said ELSE shot_detail_strip(y.said) END,
         CASE WHEN x.may THEN b.theta END, CASE WHEN x.may THEN b.radius END, CASE WHEN x.may THEN b.placement_source END,
         CASE WHEN x.may THEN b.placement_null END, CASE WHEN x.may THEN b.close_position END, b.capture_profile, b.recovered
    FROM ball_event b CROSS JOIN d
   CROSS JOIN LATERAL (SELECT d.seqs IS NULL OR b.seq = ANY (d.seqs) AS may) x
   CROSS JOIN LATERAL (SELECT ball_event_payload_seen(b.match_id, b.kind, b.ball_type, b.bowler_id, b.payload) AS said) y
   WHERE b.match_id = p_match AND b.seq > coalesce(p_since, 0)
   ORDER BY b.seq
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · A side's chart, once it is over ────────────────────────────
/**
 * May a chart be told as a side's, given whose shot each one was? At least four batters, and, with any one of them
 * taken away (each knows his own), nobody more than three quarters of what is left. Otherwise it is one boy's.
 */
CREATE OR REPLACE FUNCTION shot_chart_told(p_whose text[]) RETURNS boolean AS $$
  SELECT count(*) >= 4 AND 4 * max(x.n) <= 3 * (sum(x.n) - max(x.n) FILTER (WHERE x.r = 2))
    FROM (SELECT count(*) AS n, row_number() OVER (ORDER BY count(*) DESC) AS r FROM unnest(p_whose) w(who) GROUP BY w.who) x
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/**
 * How many scoring shots went to each sector: each innings' (bowler_id NULL), and each bowler's whose own this
 * reader may have. No runs: one six in an innings and one six in a sector would be that boy's. A chart that
 * shot_chart_told() would not tell is one row with no sector; so is a bowler's that, taken from the innings', would
 * leave one of those behind. An invoker: the balls he may read (the public read calls it as its owner).
 */
CREATE OR REPLACE FUNCTION shot_sectors_over(p_match uuid)
RETURNS TABLE (innings smallint, bowler_id uuid, sector smallint, shots integer) AS $$
  WITH s AS MATERIALIZED (
    SELECT b.innings, b.bowler_id, b.seg, coalesce(b.striker_id::text, b.payload ->> 'striker', '') AS who
      FROM ball_event_career b
     WHERE b.match_id = p_match AND b.kind = 'ball' AND b.seg IS NOT NULL AND coalesce(b.value, 0) > 0
       -- public_shot_sectors()'s rule (db/121): runs off the bat
       AND (b.ball_type = 'run' OR (b.ball_type IN ('Nb', 'W') AND coalesce(b.payload ->> 'nbRuns', '') NOT IN ('byes', 'leg_byes')))
  ),
  bowlers AS MATERIALIZED (SELECT DISTINCT s.bowler_id AS id FROM s WHERE s.bowler_id IS NOT NULL),
  his AS MATERIALIZED (SELECT x.id FROM bowlers x WHERE shot_detail_his(p_match, x.id)),
  -- His bowlers' charts, the shortest first; `up_to` is how many of an innings' must be held as well for what is left of it to be nobody's.
  bowl AS (
    SELECT s.innings, s.bowler_id, shot_chart_told(array_agg(s.who)) AS told,
           row_number() OVER (PARTITION BY s.innings, shot_chart_told(array_agg(s.who)) ORDER BY count(*), s.bowler_id) AS n
      FROM s JOIN his ON his.id = s.bowler_id GROUP BY s.innings, s.bowler_id
  ),
  hold AS (
    SELECT i.innings, (SELECT min(k) FROM generate_series(0, i.most) k
                        WHERE (SELECT count(*) = 0 OR shot_chart_told(array_agg(s.who)) FROM s LEFT JOIN bowl b ON b.innings = s.innings AND b.bowler_id = s.bowler_id AND b.told
                                WHERE s.innings = i.innings AND (b.n IS NULL OR b.n <= k))) AS up_to
      FROM (SELECT b.innings, count(*) FILTER (WHERE b.told) AS most FROM bowl b GROUP BY 1) i
  ),
  t AS (
    SELECT s.innings, NULL::uuid AS bowler, shot_chart_told(array_agg(s.who)) AS told FROM s GROUP BY 1
    UNION ALL
    SELECT b.innings, b.bowler_id, b.told AND coalesce(b.n > h.up_to, false) FROM bowl b JOIN hold h ON h.innings = b.innings
  )
  SELECT t.innings, t.bowler, s.seg, count(*)::integer FROM t JOIN s ON s.innings = t.innings AND (t.bowler IS NULL OR s.bowler_id = t.bowler) WHERE t.told GROUP BY 1, 2, 3
  UNION ALL
  SELECT t.innings, t.bowler, NULL, NULL FROM t WHERE NOT t.told
  ORDER BY 1, 2 NULLS FIRST, 3
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;


-- ── 4 · The public page ────────────────────────────────────────────
-- Live, its runs by sector as before (db/121). Over, how many shots, and no runs.
CREATE OR REPLACE FUNCTION public_shot_sectors(p_match uuid)
RETURNS TABLE (innings smallint, sector smallint, shots integer, runs integer) AS $$
  SELECT b.innings, b.seg, count(*)::integer, sum(b.value)::integer
    FROM ball_event_career b
   WHERE b.match_id = p_match
     AND b.kind = 'ball'
     AND b.seg IS NOT NULL
     AND coalesce(b.value, 0) > 0
     -- db/121: runs off the bat as runsOffBat() counts them: a wicket
     -- ball's byes or leg byes are not (the Laws audit, F5). Key by key,
     -- as a public read takes the payload.
     AND (b.ball_type = 'run'
          OR (b.ball_type IN ('Nb', 'W') AND coalesce(b.payload ->> 'nbRuns', '') NOT IN ('byes', 'leg_byes')))
     AND (SELECT shot_detail_live(p_match))
     AND public_fixture_served(b.match_id)
   GROUP BY b.innings, b.seg
  UNION ALL
  SELECT o.innings, o.sector, o.shots, NULL
    FROM shot_sectors_over(p_match) o
   WHERE o.bowler_id IS NULL AND NOT (SELECT shot_detail_live(p_match)) AND (SELECT public_fixture_served(p_match))
   ORDER BY 1, 2
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- public_match_log() (db/218, db/246): the shot, that it was hit, and the material of where it went, while it is live.
DO $log$
DECLARE
  v text := pg_get_functiondef('public_match_log(uuid,integer)'::regprocedure); r record;
BEGIN
  IF strpos(v, 'shot_detail_live(p_match)') = 0 THEN
    FOR r IN SELECT * FROM (VALUES
      ('''shot'',           CASE WHEN b.kind = ''ball'' THEN', '''shot'',           CASE WHEN b.kind = ''ball'' AND (SELECT shot_detail_live(p_match)) THEN'),
      ('''hit'',            CASE WHEN b.kind = ''ball'' AND', '''hit'',            CASE WHEN b.kind = ''ball'' AND (SELECT shot_detail_live(p_match)) AND'),
      ('''place'',          CASE WHEN b.kind = ''ball'' THEN', '''place'',          CASE WHEN b.kind = ''ball'' AND (SELECT shot_detail_live(p_match)) THEN'),
      ('CASE WHEN b.kind = ''void'' THEN b.payload -> ''replacement'' END',
       'CASE WHEN b.kind = ''void'' THEN CASE WHEN (SELECT shot_detail_live(p_match)) THEN b.payload -> ''replacement'' ELSE shot_detail_strip(b.payload -> ''replacement'') END END')) x(was, now) LOOP
      IF (length(v) - length(replace(v, r.was, ''))) <> length(r.was) THEN RAISE EXCEPTION 'db/262: public_match_log() is not as the files before left it (%)', r.was; END IF;
      v := replace(v, r.was, r.now);
    END LOOP;
    EXECUTE v;
  END IF;
END $log$;


-- ── 5 · Who may call what, and the file reads itself ───────────────
DO $grants$
DECLARE f text; got text; p record;
  calls CONSTANT text[] := ARRAY['shot_detail_live(uuid)', 'shot_detail_his(uuid,uuid)', 'shot_detail_balls(uuid)', 'shot_detail_matches(uuid)', 'shot_detail_strip(jsonb)',
                                 'match_log_seen(uuid,integer)', 'shot_chart_told(text[])', 'shot_sectors_over(uuid)', 'public_shot_sectors(uuid)', 'public_match_log(uuid,integer)'];
BEGIN
  FOREACH f IN ARRAY calls || ARRAY['shot_detail_open(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOR got IN SELECT r.rolname FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated', 'service_role') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, got);
    END LOOP;
    IF f = ANY (calls) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF p.prosecdef IS DISTINCT FROM (f NOT IN ('match_log_seen(uuid,integer)', 'shot_sectors_over(uuid)', 'shot_chart_told(text[])', 'shot_detail_strip(jsonb)'))
       OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) THEN
      RAISE EXCEPTION 'db/262: % runs as the wrong hand, or its path is not pinned', f;
    END IF;
  END LOOP;
  SELECT string_agg(c.role || CASE WHEN c.second_step THEN '!' ELSE '' END, ',' ORDER BY c.role) INTO got FROM role_capability c WHERE c.capability = 'player.shots.read';
  IF got IS DISTINCT FROM 'assistantcoach,coach,teammanager' THEN RAISE EXCEPTION 'db/262: player.shots.read is held by %, not a side''s own staff alone', got; END IF;
END $grants$;

RESET lock_timeout;
