-- ══════════════════════════════════════════════════════════════════
--  218 · The umpire's over, and a side that isn't eleven
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Functions, views and one index: no table, column, policy,
-- trigger, role or capability changes, and no row is written.
--
-- WHY. The pad records two things it could not (24 Dec 2026):
--   over_call      the umpire's count of an over (Law 17.5). An over is an over:
--                  five balls or seven, it is one to the innings and one to the
--                  bowler. The batter keeps the balls he faced.
--   batting_side   how many the batting side has, and that nobody is left to come
--                  in (Law 13.4). An absent boy is absent, never out.
-- packages/scoring folds them; this file makes SQL read the same.
--
-- THE ONE RULE. `balls` is a place in the innings, six to an over. When the
-- umpire's word ends an over, the count goes to its end: to_over_end(). A ball
-- the umpire added is marked payload.notInOver = 'umpires_count' and ends its
-- over; it is fair (it is faced, it spends a free hit, it takes a wicket) and is
-- not one of the six. over_places() says how far one row moves the count, and
-- every figure that counted the balls of the over now sums it.
--
-- WHAT THIS CHANGES
--   + to_over_end(balls), ball_is_fair(type, payload), innings_over_said(…)
--   + over_places(match, innings, seq, kind, type, payload), as its caller
--   + over_end_places(match, innings, seq), the count to an over's end, as its caller
--   ~ ball_counts_in_over()      the umpire's extra ball is not one of the six
--   ~ ball_on_free_hit(), ball_event_career_free_hit, bowler_hat_trick   a fair ball
--   ~ innings_result_state()     both events, and a boy typed in; so match_result()
--   ~ match_live_score, innings_score_as_folded(), bowler_over, player_bowling_career,
--     player_bowling_by_season, player_bowling_since(), match_award_figures(),
--     record_lines(), record_notice_holds(), opposition_squad(), quarantine_resolve()
--                                the balls of the over, by over_places()
--   ~ public_match_log()         the two kinds; never who was absent
--   ~ pilot_closed(), pilot_kind_keys(), pilot_screen()   the same, for a Pilot Match
--   + ball_event_bowler_over     an index, so a career finds a bowler's called overs
--
-- A MATCH ALREADY ON RECORD READS AS IT DID. Neither event, nor the mark, nor an
-- innings_start's `side` is in any row written before the pad that writes them, and
-- without them every body here is the one it replaces. §6 proves it on the database
-- it is pasted into: every result, live score, bowling figure, over and public log
-- is read before and after, and one that moved stops the paste.
--
-- TO PASTE: after db/214, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f), before the server and the pad that write
-- the events. The index takes a short lock on ball_event: not while a match is being
-- scored. Safe to paste twice. Pasting db/186 again
-- afterwards undoes its part: paste this file after it. SCHEMA FIRST: services/api/expected-migrations.json
-- lists 218. Its proof is db/99 §198.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp._v218_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;

-- Each body this file replaces must be the earlier file's, or this one's own.
DROP TABLE IF EXISTS pg_temp._v218_bodies;
CREATE TEMP TABLE _v218_bodies (fn text PRIMARY KEY, was text, mine text, file text);
INSERT INTO _v218_bodies VALUES
  ('ball_counts_in_over(text,jsonb)', '8ce1625617b32a0af7d4a079d115eb8c', 'dd612a6e4eb0041775d28d9f06fb153d', 'db/54'),
  ('ball_on_free_hit(uuid,smallint,integer)', 'f81c5a5c06d9ac7bd703f20605553384', '9fc90f49f8707c59385f7e0b6429e11c', 'db/121'),
  ('innings_score_as_folded(uuid,smallint)', '062e1ffc2d4e54d485c29eceaf6380f6', '642a0cd3a8fcf05e4e53986db16492b1', 'db/63'),
  ('innings_result_state(uuid,smallint,jsonb,boolean)', '0393ce140c800f8e2de76b8808d3e6e6', '634015ac5a9644963a180a321ed530cd', 'db/71'),
  ('player_bowling_since(uuid,timestamptz)', '890554e5586d7995df96f09f7740e32b', '6bacd13f34a24fc4af03656a75078bdd', 'db/87'),
  ('match_award_figures(uuid,uuid)', '77c7a6af913dc98be2c6f330582e3780', '058e8c7bcfb2384cca281d00970ffa0f', 'db/148'),
  ('record_lines(uuid,text)', '2d03bc0412b21e6fcb99f6fd5c0350bc', '16e5cdc210a3c4e1ddca56775f341fc5', 'db/143'),
  ('public_match_log(uuid,integer)', '46c006d26604f17ce014bb71fc970f08', '32f4bbb68b86f990ffa93186b362da57', 'db/121'),
  ('pilot_closed(text)', 'a8a260d10d77d00f6994ea0d1fbc5186', 'd0ed6dc8fa461c30158e7b923f48ba99', 'db/151'),
  ('pilot_kind_keys(text)', '70a272d466238cc7bd4c5102db3bd84f', '445114142f68f65d550c61c64105088f', 'db/151'),
  ('opposition_squad(uuid)', '5d43c3813257e0b9386a1d0d413e7f47', '01c42d242d398e8d4ad321ee3030b302', 'db/87'),
  ('record_notice_holds(uuid)', '3823b317b92f279558d2b53716de5449', '35d05df46d5fd7e8a7bda7a4070be39d', 'db/148'),
  ('quarantine_resolve(bigint,boolean,jsonb,text,text)', '067d97986cfe9c77c9bf856b79d47eb9', 'feebf586850f873e3ade1c4a608d6d5d', 'db/136'),
  ('pilot_screen(uuid,jsonb)', '273855122b0e295be3fd1e978e5755e7', '7671434ef6046bb5cc399e8183131159', 'db/151');

DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regclass('ball_event_career_free_hit') IS NULL OR to_regprocedure('pilot_screen(uuid,jsonb)') IS NULL
     OR to_regprocedure('record_lines(uuid,text)') IS NULL OR to_regprocedure('innings_result_state(uuid,smallint,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'db/218 needs db/186, db/151, db/143 and db/71: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/218: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR r IN SELECT * FROM pg_temp._v218_bodies LOOP
    h := pg_temp._v218_fold(r.fn);
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/218: % is neither %''s body nor this file''s own (md5 of its folded source %); read what changed it before pasting', r.fn, r.file, h;
    END IF;
  END LOOP;
END $guard$;

-- Every figure this file could move, as it reads now. §6 reads it again.
CREATE OR REPLACE FUNCTION pg_temp._v218_figures() RETURNS TABLE (what text, k text, v text) AS $$
  SELECT 'live score', l.match_id || '/' || l.innings, l::text FROM match_live_score l
  UNION ALL SELECT 'result', m.id::text, r::text FROM (SELECT DISTINCT b.match_id AS id FROM ball_event b) m, LATERAL match_result_compute(m.id) r
  UNION ALL SELECT 'public log', m.id::text, (SELECT md5(string_agg(x::text, '|' ORDER BY x.seq)) FROM public_match_log(m.id, 0) x)
              FROM (SELECT DISTINCT b.match_id AS id FROM ball_event b) m
  UNION ALL SELECT 'over', o.match_id || '/' || o.innings || '/' || o.over_no || '/' || o.bowler_id, o::text FROM bowler_over o
  UNION ALL SELECT 'hat-trick', h.match_id || '/' || h.innings || '/' || h.player_id, h::text FROM bowler_hat_trick h
  UNION ALL SELECT 'bowling', c.player_id::text, c::text FROM player_bowling_career c
  UNION ALL SELECT 'bowling by season', c.player_id || '/' || c.season, c::text FROM player_bowling_by_season c
$$ LANGUAGE sql;
DROP TABLE IF EXISTS pg_temp._v218_before;
CREATE TEMP TABLE _v218_before AS SELECT * FROM pg_temp._v218_figures();


-- ── 1 · The rule ───────────────────────────────────────────────────
-- toOverEnd() (packages/scoring/src/events.mjs): the places from here to the over's end.
CREATE OR REPLACE FUNCTION to_over_end(p_balls integer) RETURNS integer AS $$
  SELECT (6 - (p_balls % 6)) % 6
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

-- countsInOver(): db/54's, and the umpire's extra ball is not one of the six.
CREATE OR REPLACE FUNCTION ball_counts_in_over(p_ball_type text, p_payload jsonb)
RETURNS boolean AS $$
  SELECT p_ball_type NOT IN ('Wd', 'Nb')
     AND coalesce(p_payload->>'notInOver', '') NOT IN
         ('fielder_returning', 'illegal_fielding', 'distracting_striker', 'obstructing_batter', 'umpires_count')
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

-- isFairBall(): one of the six, or the ball the umpire's count added.
CREATE OR REPLACE FUNCTION ball_is_fair(p_ball_type text, p_payload jsonb) RETURNS boolean AS $$
  SELECT ball_counts_in_over(p_ball_type, p_payload)
      OR (p_ball_type NOT IN ('Wd', 'Nb') AND coalesce(p_payload->>'notInOver', '') = 'umpires_count')
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

-- How far one row of the log moves the count: one for a ball of the over; to the
-- over's end for the umpire's word that ended it, counted from the last such word;
-- nothing for anything else. The sum over an innings is the fold's inn.balls, and
-- over a bowler's rows his. As its caller, over the log he may read.
--   The count to an over's end is its own function, asked only of the rare row that
-- needs it: with that read in it, over_places() could not be folded into the query
-- around it, and every ball of a log paid for a question one in a hundred asks
-- (a thousand-ball log: 121 ms, and 9 ms so).
CREATE OR REPLACE FUNCTION over_end_places(p_match uuid, p_innings smallint, p_seq integer) RETURNS integer AS $$
  SELECT to_over_end((SELECT count(*)::integer FROM ball_event_live b
                    WHERE b.match_id = p_match AND b.innings = p_innings AND b.seq < p_seq
                      AND b.kind = 'ball' AND ball_counts_in_over(b.ball_type, b.payload)
                      AND b.seq > coalesce((SELECT max(c.seq) FROM ball_event_live c
                                             WHERE c.match_id = p_match AND c.innings = p_innings AND c.seq < p_seq
                                               AND ((c.kind = 'over_call' AND c.payload->>'call' = 'over')
                                                    OR (c.kind = 'ball' AND NOT ball_counts_in_over(c.ball_type, c.payload)
                                                        AND ball_is_fair(c.ball_type, c.payload)))), -1)))
$$ LANGUAGE sql STABLE PARALLEL SAFE;
CREATE OR REPLACE FUNCTION over_places(p_match uuid, p_innings smallint, p_seq integer, p_kind text, p_ball_type text, p_payload jsonb)
RETURNS integer AS $$
  SELECT CASE
    WHEN p_kind = 'ball' AND ball_counts_in_over(p_ball_type, p_payload) THEN 1
    WHEN (p_kind = 'over_call' AND p_payload->>'call' = 'over') OR (p_kind = 'ball' AND ball_is_fair(p_ball_type, p_payload)) THEN
      over_end_places(p_match, p_innings, p_seq)
    ELSE 0 END
$$ LANGUAGE sql STABLE PARALLEL SAFE;
COMMENT ON FUNCTION over_places(uuid, smallint, integer, text, text, jsonb) IS
  'db/218: how far a row moves the count of the over (Law 17.5); placesOf() in packages/scoring. Its sum is the innings'' balls, and a bowler''s.';

-- inningsOverReason(): db/69's answer, less an over the umpire has opened again,
-- and all out when nobody is left to come in.
CREATE OR REPLACE FUNCTION innings_over_said(p_runs integer, p_wickets integer, p_balls integer, p_overs integer, p_target integer,
                                             p_squad integer, p_last boolean, p_open boolean) RETURNS text AS $$
  SELECT CASE WHEN r.said IS DISTINCT FROM 'target_reached' AND p_last THEN 'all_out'
              WHEN r.said = 'overs_complete' AND p_open THEN NULL
              ELSE r.said END
    FROM (SELECT innings_over_reason(p_runs, p_wickets, p_balls, p_overs, p_target, p_squad) AS said) r
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;


-- ── 2 · The free hit and the hat-trick: a fair ball ────────────────
CREATE OR REPLACE FUNCTION ball_on_free_hit(p_match uuid, p_innings smallint, p_seq integer)
RETURNS boolean AS $$
  /* db/121: front-foot no-balls only (Q2); a delivery not in the over passed over (F11). db/218: the umpire's extra ball spends it */
  SELECT match_free_hits_apply(p_match) AND coalesce((
    SELECT b.ball_type IS NOT DISTINCT FROM 'Nb'
      FROM ball_event_live b
     WHERE b.match_id = p_match AND b.innings = p_innings AND b.seq < p_seq
       AND b.kind = 'ball'
       AND (ball_is_fair(b.ball_type, b.payload) OR ball_gives_free_hit(b.ball_type, b.payload))
     ORDER BY b.seq DESC
     LIMIT 1), false)
$$ LANGUAGE sql STABLE PARALLEL SAFE;

CREATE OR REPLACE VIEW ball_event_career_free_hit WITH (security_invoker = true) AS
SELECT c.id, c.match_id, c.school_id, c.seq, c.epoch, c.innings, c.scorer_user_id, c.device_id, c.idempotency_key,
       c.client_seq, c.client_ts, c.server_ts, c.kind, c.ball_type, c.value, c.shot, c.contact, c.trajectory, c.seg, c.zone,
       c.striker_id, c.non_striker_id, c.bowler_id, c.dismissed_id, c.dismissal, c.payload, c.recovered, c.theta, c.radius,
       c.placement_source, c.placement_null, c.close_position, c.capture_profile, c.super_over,
       coalesce((SELECT b.ball_type IS NOT DISTINCT FROM 'Nb'
                   FROM ball_event_live b
                  WHERE b.match_id = c.match_id AND b.innings = c.innings AND b.seq < c.seq
                    AND b.kind = 'ball'
                    AND (ball_is_fair(b.ball_type, b.payload) OR ball_gives_free_hit(b.ball_type, b.payload))
                  ORDER BY b.seq DESC
                  LIMIT 1), false) AS after_no_ball
  FROM ball_event_career c;

CREATE OR REPLACE VIEW bowler_hat_trick WITH (security_invoker = true) AS
 WITH legal AS (
         SELECT b.bowler_id,
            b.match_id,
            b.innings,
            b.seq,
            b.ball_type = 'W'::text AND dismissal_is_bowlers(b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) AS w
           FROM ball_event_career_free_hit b
          WHERE b.kind = 'ball'::text AND b.bowler_id IS NOT NULL AND ball_is_fair(b.ball_type, b.payload)
        ), runs AS (
         SELECT legal.bowler_id,
            legal.match_id,
            legal.innings,
            legal.seq,
            legal.w,
            lag(legal.w, 1) OVER (PARTITION BY legal.match_id, legal.innings, legal.bowler_id ORDER BY legal.seq) AS w1,
            lag(legal.w, 2) OVER (PARTITION BY legal.match_id, legal.innings, legal.bowler_id ORDER BY legal.seq) AS w2
           FROM legal
        )
 SELECT bowler_id AS player_id,
    match_id,
    innings,
    min(seq) AS completed_at_seq
   FROM runs
  WHERE w AND w1 AND w2
  GROUP BY bowler_id, match_id, innings;


-- ── 3 · The balls of the over ──────────────────────────────────────
-- A bowler's balls and the overs called on him; db/186 says why a career is not
-- to be asked twice over the log.
CREATE INDEX IF NOT EXISTS ball_event_bowler_over ON ball_event (bowler_id) WHERE kind IN ('ball', 'over_call');

CREATE OR REPLACE VIEW match_live_score WITH (security_invoker = true) AS
SELECT
  match_id,
  innings,
  CASE WHEN bool_or(kind = 'innings_summary')
       THEN ((array_agg(payload->'card' ORDER BY seq DESC) FILTER (WHERE kind = 'innings_summary'))[1]->>'total')::integer
            + penalty_credit_as_folded(match_id, innings)
       WHEN bool_and(penalty_runs_as_folded(kind, payload) IS NOT NULL)
       THEN sum(CASE WHEN kind <> 'ball'               THEN 0
                     WHEN ball_type IN ('Wd','Nb')    THEN 1 + coalesce(value,0)
                     ELSE coalesce(value,0) END)
            + sum(penalty_runs_as_folded(kind, payload))
            + penalty_credit_as_folded(match_id, innings)
  END                                                                     AS runs,
  CASE WHEN bool_or(kind = 'innings_summary')
       THEN ((array_agg(payload->'card' ORDER BY seq DESC) FILTER (WHERE kind = 'innings_summary'))[1]->>'wickets')::integer
       ELSE sum(CASE WHEN (kind = 'ball' AND ball_wicket_stands(match_id, innings, seq, kind, ball_type, dismissal))
                          OR ball_retirement_dismissal(kind, ball_type, dismissal, payload) IS NOT NULL
                     THEN 1 ELSE 0 END)
  END                                                                     AS wickets,
  CASE WHEN bool_or(kind = 'innings_summary')
       THEN scorebook_balls((array_agg(payload->'card' ORDER BY seq DESC) FILTER (WHERE kind = 'innings_summary'))[1]->'overs')
       ELSE sum(over_places(match_id, innings, seq, kind, ball_type, payload))
  END                                                                     AS legal_balls,
  max(seq)                                                                AS last_seq,
  max(server_ts)                                                          AS last_ball_at,
  max(super_over)                                                         AS super_over   -- db/71
FROM ball_event_live
GROUP BY match_id, innings;

CREATE OR REPLACE VIEW player_bowling_career WITH (security_invoker = true) AS
 SELECT x.player_id,
    count(DISTINCT x.match_id) AS matches,
    COALESCE(sum(x.runs), 0::bigint) AS runs_conceded,
    COALESCE(sum(x.balls), 0::bigint) AS legal_balls,
    sum(x.wides) AS wides,
    sum(x.no_balls) AS no_balls,
    COALESCE(sum(x.wickets), 0::bigint) AS wickets
   FROM ( SELECT b.bowler_id AS player_id,
            b.match_id,
            ball_runs_to_bowler(b.ball_type, b.value::integer, b.payload) AS runs,
            over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload) AS balls,
                CASE
                    WHEN b.ball_type = 'Wd'::text THEN 1
                    ELSE 0
                END AS wides,
                CASE
                    WHEN b.ball_type = 'Nb'::text THEN 1
                    ELSE 0
                END AS no_balls,
                CASE
                    WHEN ball_is_wicket(b.ball_type, b.dismissal) AND dismissal_is_bowlers(b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) THEN 1
                    ELSE 0
                END AS wickets
           FROM ball_event_career_free_hit b
          WHERE b.kind = ANY (ARRAY['ball'::text, 'over_call'::text])
        UNION ALL
         SELECT w.player_id,
            w.match_id,
            w.runs,
            w.legal_balls,
            w.wides,
            w.no_balls,
            w.wickets
           FROM summary_bowling_line w) x
     JOIN player p ON p.id = x.player_id
  GROUP BY x.player_id;

CREATE OR REPLACE VIEW player_bowling_by_season WITH (security_invoker = true) AS
 WITH match_season AS MATERIALIZED (
         SELECT m.id AS match_id,
            school_season_of(m.starts_at) AS season
           FROM match m
        )
 SELECT x.player_id,
    ms.season,
    count(DISTINCT x.match_id) AS matches,
    COALESCE(sum(x.runs), 0::bigint) AS runs_conceded,
    COALESCE(sum(x.balls), 0::bigint) AS legal_balls,
    sum(x.wides) AS wides,
    sum(x.no_balls) AS no_balls,
    COALESCE(sum(x.wickets), 0::bigint) AS wickets
   FROM ( SELECT b.bowler_id AS player_id,
            b.match_id,
            ball_runs_to_bowler(b.ball_type, b.value::integer, b.payload) AS runs,
            over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload) AS balls,
                CASE
                    WHEN b.ball_type = 'Wd'::text THEN 1
                    ELSE 0
                END AS wides,
                CASE
                    WHEN b.ball_type = 'Nb'::text THEN 1
                    ELSE 0
                END AS no_balls,
                CASE
                    WHEN ball_is_wicket(b.ball_type, b.dismissal) AND dismissal_is_bowlers(b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) THEN 1
                    ELSE 0
                END AS wickets
           FROM ball_event_career_free_hit b
          WHERE b.kind = ANY (ARRAY['ball'::text, 'over_call'::text])
        UNION ALL
         SELECT w.player_id,
            w.match_id,
            w.runs,
            w.legal_balls,
            w.wides,
            w.no_balls,
            w.wickets
           FROM summary_bowling_line w) x
     JOIN match_season ms ON ms.match_id = x.match_id
     JOIN player p ON p.id = x.player_id
  GROUP BY x.player_id, ms.season;

-- db/54's, by the place reached: the over the umpire has one more ball in is still
-- the over before. An over he called is six to `legal_balls`; `deliveries` are the
-- balls bowled, which is what a bowling limit counts.
CREATE OR REPLACE VIEW bowler_over WITH (security_invoker = true) AS
WITH log AS (
  SELECT b.match_id, b.innings, b.bowler_id, b.school_id, b.seq, b.kind,
         over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload) AS places,
         b.kind = 'over_call' AND b.payload->>'call' = 'one_more' AS again,
         (b.kind = 'over_call' AND b.payload->>'call' = 'over') OR (b.kind = 'ball' AND ball_is_fair(b.ball_type, b.payload)) AS ends
    FROM ball_event_live b
   WHERE b.kind IN ('ball', 'over_call')),
placed AS (
  SELECT l.*, coalesce(sum(l.places) OVER w, 0) AS at, count(*) FILTER (WHERE l.again) OVER w AS calls
    FROM log l
  WINDOW w AS (PARTITION BY l.match_id, l.innings ORDER BY l.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)),
opened AS (
  SELECT p.*, p.calls > 0 AND p.at > 0 AND p.at % 6 = 0
              AND NOT coalesce(bool_or(p.ends) OVER (PARTITION BY p.match_id, p.innings, p.calls ORDER BY p.seq
                                                     ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), false) AS open_again
    FROM placed p),
balls AS (SELECT o.*, o.at / 6 - CASE WHEN o.open_again THEN 1 ELSE 0 END AS over_no FROM opened o)
SELECT x.match_id, x.innings, x.bowler_id, x.school_id, x.over_no::int AS over_no,
       (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date AS bowled_on,
       sum(x.places)::int AS legal_balls,
       count(*) FILTER (WHERE x.kind = 'ball')::int AS deliveries
  FROM balls x
  JOIN match m ON m.id = x.match_id
 WHERE x.bowler_id IS NOT NULL
 GROUP BY x.match_id, x.innings, x.bowler_id, x.school_id, x.over_no, m.starts_at
HAVING count(*) FILTER (WHERE x.kind = 'ball') > 0;

-- One line or two each; everything else as db/63, db/87, db/136, db/143, db/148 and db/151 left it.
DO $counts$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('innings_score_as_folded(uuid,smallint)',
     'count(*) FILTER (WHERE b.kind = ''ball'' AND ball_counts_in_over(b.ball_type, b.payload))::integer AS legal_balls',
     'coalesce(sum(over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload)), 0)::integer AS legal_balls'),
    ('player_bowling_since(uuid,timestamptz)',
     'CASE WHEN ball_counts_in_over(b.ball_type, b.payload) THEN 1 ELSE 0 END AS balls',
     'over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload) AS balls'),
    ('player_bowling_since(uuid,timestamptz)', 'WHERE b.kind = ''ball''', 'WHERE b.kind IN (''ball'', ''over_call'')'),
    ('match_award_figures(uuid,uuid)', 'count(*) FILTER (WHERE ball_counts_in_over(b.ball_type, b.payload))',
     'sum(over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload))'),
    ('match_award_figures(uuid,uuid)', 'b.bowler_id = p_player AND b.kind = ''ball''', 'b.bowler_id = p_player AND b.kind IN (''ball'', ''over_call'')'),
    ('record_lines(uuid,text)', 'count(*) FILTER (WHERE ball_counts_in_over(b.ball_type, b.payload))',
     'sum(over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload))'),
    ('record_lines(uuid,text)', 'AND b.kind = ''ball''), 0)', 'AND b.kind IN (''ball'', ''over_call'')), 0)'),
    ('opposition_squad(uuid)', 'CASE WHEN ball_counts_in_over(b.ball_type, b.payload) AND coalesce(b.value,0) = 0', 'CASE WHEN ball_is_fair(b.ball_type, b.payload) AND coalesce(b.value,0) = 0'),
    ('opposition_squad(uuid)', 'CASE WHEN ball_counts_in_over(b.ball_type, b.payload) THEN 1 ELSE 0 END AS balls', 'over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload) AS balls'),
    ('opposition_squad(uuid)', 'JOIN squad q ON q.id = b.bowler_id
         WHERE b.kind = ''ball''', 'JOIN squad q ON q.id = b.bowler_id
         WHERE b.kind IN (''ball'', ''over_call'')'),
    ('record_notice_holds(uuid)', 'count(*) FILTER (WHERE ball_counts_in_over(b.ball_type, b.payload))', 'sum(over_places(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.payload))'),
    ('record_notice_holds(uuid)', 'AND b.bowler_id = f.player_id AND b.kind = ''ball''), 0)', 'AND b.bowler_id = f.player_id AND b.kind IN (''ball'', ''over_call'')), 0)'),
    -- the place a released ball is named by, "8.3"
    ('quarantine_resolve(bigint,boolean,jsonb,text,text)', 'SELECT count(*)::int INTO v_n FROM ball_event_live l', 'SELECT coalesce(sum(over_places(l.match_id, l.innings, l.seq, l.kind, l.ball_type, l.payload)), 0)::int INTO v_n FROM ball_event_live l'),
    ('quarantine_resolve(bigint,boolean,jsonb,text,text)', 'AND l.kind = ''ball'' AND ball_counts_in_over(l.ball_type, l.payload);', 'AND l.kind IN (''ball'', ''over_call'');'),
    ('quarantine_resolve(bigint,boolean,jsonb,text,text)', 'v_at.kind = ''ball'' AND ball_counts_in_over(v_at.ball_type, v_at.payload)', 'v_at.kind = ''ball'' AND ball_is_fair(v_at.ball_type, v_at.payload)'),
    -- "nobody left to come in" is a yes or a no
    ('pilot_screen(uuid,jsonb)', '''captainConsent'', ''toBattingTeam'')', '''captainConsent'', ''toBattingTeam'', ''last'')')
    ) AS t(fn, was, now) LOOP
    v := pg_get_functiondef(r.fn::regprocedure);
    IF position(r.now IN v) > 0 THEN CONTINUE; END IF;
    IF (length(v) - length(replace(v, r.was, ''))) / length(r.was) <> 1 THEN
      RAISE EXCEPTION 'db/218: % does not say "%" once', r.fn, r.was;
    END IF;
    EXECUTE replace(v, r.was, r.now);
  END LOOP;
END $counts$;


-- ── 4 · Whether an innings is over, and so the result ──────────────
-- db/71's, with the two events and a boy typed in: replay.mjs, case for case.
-- match_result_compute() asks it, and reads the side's number from squad_size for
-- "won by N wickets"; nothing in it changes.
CREATE OR REPLACE FUNCTION innings_result_state(p_match uuid, p_innings smallint, p_play jsonb, p_fourth boolean)
 RETURNS TABLE(runs integer, wickets integer, balls integer, overs integer, target integer, complete boolean, end_reason text, sealed boolean, penalty_win boolean, team_key text, batting_team text, squad_size integer, revised boolean, summarised boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  e         record;
  v_runs    integer;
  v_wk      integer := 0;
  v_balls   integer := 0;
  v_overs   integer := 20;      -- the fold's before any innings_start: 20
  v_target  integer;
  v_typed   boolean := false;   -- the umpires' target: an award does not move it
  v_squad   integer := 0;
  v_done    boolean := false;
  v_reason  text;
  v_sealed  boolean := false;
  v_pwin    boolean := false;
  v_key     text;
  v_bat     text;
  v_rev     boolean := false;
  v_summ    boolean := false;
  v_carried integer;
  v_award   integer;
  v_ended   text;
  v_c       jsonb;
  v_so      smallint;           -- db/71: the nth super over, or NULL
  -- db/218
  v_open    boolean := false;   -- the umpire has one more ball in the over just closed
  v_named   boolean := false;   -- the side was named, or its number said: a boy typed in is one more
  v_ids     text[] := '{}';     -- the list, and everyone who has come in
  v_id      text;
  v_empty   boolean := false;   -- a wicket or a retirement, and nobody in yet
  v_last    boolean := false;   -- nobody is left to come in
BEGIN
  v_carried := penalty_carried_as_folded(p_match, p_innings);
  v_runs := v_carried;
  FOR e IN SELECT b.seq, b.kind, b.ball_type, b.value, b.dismissal, b.payload, b.striker_id, b.non_striker_id
             FROM ball_event_live b
            WHERE b.match_id = p_match AND b.innings = p_innings
            ORDER BY b.seq
  LOOP
    IF e.kind = 'innings_start' THEN
      v_bat := e.payload->>'battingTeam';
      v_key := coalesce(e.payload->>'teamKey', e.payload->>'battingTeam');
      v_squad := CASE WHEN jsonb_typeof(e.payload->'squad') = 'array' THEN jsonb_array_length(e.payload->'squad') ELSE 0 END;
      -- db/218 (Law 13.4): a side its coach named is its number; a list that is
      -- no side is no count at all, eleven until the scorer says.
      v_named := e.payload->>'side' IS NOT DISTINCT FROM 'named';
      IF v_named AND v_squad = 0 OR e.payload->>'side' IS NOT DISTINCT FROM 'listed' THEN v_squad := 11; END IF;
      v_ids := ARRAY(SELECT coalesce(p->>'id', p #>> '{}')
                       FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.payload->'squad') = 'array' THEN e.payload->'squad' ELSE '[]' END) p);
      -- oversPerInnings(): the innings_start's own, else the document's, else 20.
      v_overs := play_overs(p_play, CASE WHEN jsonb_typeof(e.payload->'overs') = 'number'
                                              AND (e.payload->>'overs')::numeric = trunc((e.payload->>'overs')::numeric)
                                         THEN (e.payload->>'overs')::numeric::integer END);
      v_target := CASE WHEN jsonb_typeof(e.payload->'target') = 'number' THEN (e.payload->>'target')::numeric::integer END;
      v_typed := false;
      v_so := innings_super_over(e.payload);
    ELSIF e.kind = 'revision' THEN
      IF jsonb_typeof(e.payload->'overs') = 'number' THEN v_overs := (e.payload->>'overs')::numeric::integer; END IF;
      IF jsonb_typeof(e.payload->'target') = 'number' THEN
        v_target := (e.payload->>'target')::numeric::integer; v_typed := true;
      END IF;
      v_rev := true;
    ELSIF e.kind = 'penalty' THEN
      IF coalesce(e.payload->'toBattingTeam', 'null'::jsonb) IS DISTINCT FROM 'false'::jsonb THEN
        -- Law 16.7 (4th Edition): a chase completed short, made enough by an
        -- award to it, is won "by penalty runs".
        v_award := penalty_runs_as_folded(e.kind, e.payload);
        v_ended := CASE WHEN p_fourth AND v_target IS NOT NULL AND v_runs < v_target
                        THEN innings_over_said(v_runs, v_wk, v_balls, v_overs, v_target, innings_end_squad(v_squad, v_so), v_last, v_open) END;
        v_runs := v_runs + v_award;
        IF v_ended IN ('all_out', 'overs_complete') AND v_target IS NOT NULL AND v_runs >= v_target THEN v_pwin := true; END IF;
      ELSE
        v_award := penalty_to_fielding_as_folded(e.kind, e.payload);
        IF v_target IS NOT NULL AND NOT v_typed THEN v_target := v_target + v_award; END IF;
        -- 4th Edition (Law 41.17.2, 16.6.1): an award that lifts the target
        -- past a chase sealed as reached reopens it.
        IF p_fourth AND v_sealed AND v_reason = 'target_reached' AND v_target IS NOT NULL AND v_runs < v_target THEN
          v_sealed := false; v_done := false; v_reason := NULL;
        END IF;
      END IF;
    ELSIF e.kind = 'batters' THEN
      FOREACH v_id IN ARRAY ARRAY[coalesce(e.striker_id::text, e.payload->>'striker'), coalesce(e.non_striker_id::text, e.payload->>'nonStriker')] LOOP
        CONTINUE WHEN v_id IS NULL OR v_id = ANY (v_ids);
        v_ids := v_ids || v_id;
        IF v_named THEN v_squad := v_squad + 1; END IF;
      END LOOP;
      v_empty := false; v_last := false;
    ELSIF e.kind = 'batting_side' THEN
      IF jsonb_typeof(e.payload->'size') = 'number' AND (e.payload->>'size')::numeric = trunc((e.payload->>'size')::numeric)
         AND (e.payload->>'size')::numeric >= 2 THEN
        v_squad := (e.payload->>'size')::numeric::integer; v_named := true;
      END IF;
      v_last := v_empty AND e.payload->'last' IS NOT DISTINCT FROM 'true'::jsonb;
    ELSIF e.kind = 'over_call' THEN
      -- The umpire's word on the over (Law 17.5): replay.mjs's OVER_CALL case.
      IF e.payload->>'call' = 'over' THEN v_balls := v_balls + to_over_end(v_balls); v_open := false;
      ELSIF e.payload->>'call' = 'one_more' THEN v_open := v_balls > 0 AND v_balls % 6 = 0; END IF;
    ELSIF e.kind = 'ball' THEN
      v_runs := v_runs + CASE WHEN e.ball_type IN ('Wd', 'Nb') THEN 1 + coalesce(e.value, 0) ELSE coalesce(e.value, 0) END;
      IF ball_wicket_stands(p_match, p_innings, e.seq, e.kind, e.ball_type, e.dismissal) THEN v_wk := v_wk + 1; v_empty := true; END IF;
      IF ball_counts_in_over(e.ball_type, e.payload) THEN v_balls := v_balls + 1; v_open := false;
      ELSIF ball_is_fair(e.ball_type, e.payload) THEN v_balls := v_balls + to_over_end(v_balls); v_open := false; END IF;
    ELSIF e.kind = 'retire' THEN
      IF ball_retirement_dismissal(e.kind, e.ball_type, e.dismissal, e.payload) IS NOT NULL THEN v_wk := v_wk + 1; END IF;
      -- Timed out is the batter due in: the end was empty before him.
      IF coalesce(e.dismissal, e.payload->>'reason', '') <> 'timed_out' THEN v_empty := true; END IF;
    ELSIF e.kind = 'innings_summary' THEN
      -- A scorebook card (db/63): its figures, on whatever it opened on.
      v_c := e.payload->'card';
      IF jsonb_typeof(v_c) = 'object' AND scorebook_is_count(v_c->'total') AND scorebook_is_count(v_c->'wickets')
         AND scorebook_balls(v_c->'overs') IS NOT NULL THEN
        v_runs := v_carried + (v_c->>'total')::integer;
        v_wk := (v_c->>'wickets')::integer;
        v_balls := scorebook_balls(v_c->'overs');
        v_summ := true;
      END IF;
    ELSIF e.kind = 'innings_end' THEN
      -- sealRefusal(): the figures read back are the log's at this point, a
      -- reason is given, and an ending the Laws derive is the one they derive.
      v_c := e.payload->'confirmed';
      IF jsonb_typeof(v_c) = 'object'
         AND jsonb_typeof(v_c->'runs') = 'number' AND jsonb_typeof(v_c->'wickets') = 'number' AND jsonb_typeof(v_c->'balls') = 'number'
         AND (v_c->>'runs')::numeric = v_runs AND (v_c->>'wickets')::numeric = v_wk AND (v_c->>'balls')::numeric = v_balls
         AND e.payload->>'reason' IS NOT NULL
         AND (e.payload->>'reason' NOT IN ('all_out', 'overs_complete', 'target_reached')
              OR e.payload->>'reason' = innings_over_said(v_runs, v_wk, v_balls, v_overs, v_target, innings_end_squad(v_squad, v_so), v_last, v_open)) THEN
        v_sealed := true; v_done := true; v_reason := e.payload->>'reason';
      END IF;
    END IF;
  END LOOP;
  -- settleInnings(): over when the Laws say so, sealed or not.
  IF NOT v_done THEN
    v_ended := innings_over_said(v_runs, v_wk, v_balls, v_overs, v_target, innings_end_squad(v_squad, v_so), v_last, v_open);
    IF v_ended IS NOT NULL THEN v_done := true; v_reason := v_ended; END IF;
  END IF;
  -- penaltyCredits()'s `added`: awards made later, after the last event.
  v_runs := v_runs + (penalty_credit_as_folded(p_match, p_innings) - v_carried);
  RETURN QUERY SELECT v_runs, v_wk, v_balls, v_overs, v_target, v_done, v_reason, v_sealed, v_pwin,
                      v_key, v_bat, v_squad, v_rev, v_summ;
END $$;


-- ── 5 · The public log, and a Pilot Match's closed lists ───────────
CREATE OR REPLACE FUNCTION public_match_log(p_match uuid, p_since integer DEFAULT 0)
RETURNS TABLE (
  seq integer, innings smallint, kind text, ball_type text, value smallint,
  striker_id uuid, non_striker_id uuid, bowler_id uuid, dismissed_id uuid, dismissal text,
  event_key text, client_ts timestamptz, detail jsonb
) AS $$
  SELECT b.seq, b.innings, b.kind, b.ball_type, b.value,
         b.striker_id, b.non_striker_id, b.bowler_id, b.dismissed_id, b.dismissal,
         b.idempotency_key, b.client_ts,
         jsonb_strip_nulls(jsonb_build_object(
           -- innings_start
           'battingTeam',    b.payload -> 'battingTeam',
           'bowlingTeam',    b.payload -> 'bowlingTeam',
           'teamKey',        b.payload -> 'teamKey',
           'bowlingTeamKey', b.payload -> 'bowlingTeamKey',
           'squad',          b.payload -> 'squad',
           'bowlingSquad',   b.payload -> 'bowlingSquad',
           'overs',          b.payload -> 'overs',
           'target',         b.payload -> 'target',
           'superOver',      b.payload -> 'superOver',   -- db/71: the nth super over
           'side',           b.payload -> 'side',        -- db/218: the side its coach named, or only a list
           -- a player the scorer typed, where the column holds no id
           'striker',        b.payload -> 'striker',
           'nonStriker',     b.payload -> 'nonStriker',
           'bowler',         b.payload -> 'bowler',
           'dismissed',      b.payload -> 'dismissed',
           -- batters
           'captainConsent', b.payload -> 'captainConsent',
           -- ball
           'fielder',        b.payload -> 'fielder',
           'freeHit',        b.payload -> 'freeHit',
           'nbRuns',         b.payload -> 'nbRuns',
           'nbType',         b.payload -> 'nbType',
           'outAt',          b.payload -> 'outAt',
           'facesNext',      b.payload -> 'facesNext',
           'notInOver',      b.payload -> 'notInOver',
           -- db/121 (the Laws audit, F7): runs that did not reach the boundary
           'boundary',       b.payload -> 'boundary',
           -- db/78 (SCRBRD-139): a ball's shot, an id the API keeps only if
           -- it is one of SHOT_WORDS'; and the material of where it went, for
           -- the API to turn into a word and drop (redact.mjs). Each as
           -- fromRow() reads it: the payload's, else the column's.
           'shot',           CASE WHEN b.kind = 'ball' THEN coalesce(b.payload -> 'shot', to_jsonb(b.shot)) END,
           'place',          CASE WHEN b.kind = 'ball' THEN nullif(jsonb_strip_nulls(jsonb_build_object(
                               'theta',  coalesce(b.payload -> 'theta', to_jsonb(b.theta)),
                               'radius', coalesce(b.payload -> 'radius', to_jsonb(b.radius)),
                               'seg',    coalesce(b.payload -> 'seg', to_jsonb(b.seg)),
                               'source', coalesce(b.payload -> 'placementSource', to_jsonb(b.placement_source)))), '{}'::jsonb) END,
           -- db/218: the umpire's count of an over; how many bat (never who was absent)
           'call',           b.payload -> 'call',
           'size',           b.payload -> 'size',
           'last',           b.payload -> 'last',
           -- penalty
           'runs',           b.payload -> 'runs',
           'toBattingTeam',  b.payload -> 'toBattingTeam',
           -- retire; penalty, innings_end and revision reasons (the API keeps
           -- a reason only where it is a code from a closed list)
           'batter',         b.payload -> 'batter',
           'reason',         b.payload -> 'reason',
           -- innings_end
           'confirmed',      b.payload -> 'confirmed',
           -- innings_summary (db/63): the card, less the note on a difference
           'card',           CASE WHEN b.kind = 'innings_summary' THEN (b.payload -> 'card') #- '{unreconciled,note}' END,
           -- SCRBRD-130 R1: a stop's or resumption's time; the umpires' par
           -- (the API keeps each only for its kind: redact.mjs)
           'at',             b.payload -> 'at',
           'par',            b.payload -> 'par')) AS detail
    FROM ball_event b
   WHERE b.match_id = p_match
     AND b.seq > coalesce(p_since, 0)
     AND b.kind IN ('innings_start', 'batters', 'bowler', 'ball', 'penalty', 'retire',
                    'innings_end', 'revision', 'void', 'innings_summary',
                    'play_stopped', 'play_resumed', 'over_call', 'batting_side')
     AND public_fixture_served(b.match_id)
   ORDER BY b.seq
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION public_match_log(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_match_log(uuid, integer) TO scrbrd_app;

CREATE OR REPLACE FUNCTION pilot_closed(p_key text) RETURNS text[] AS $$
  SELECT CASE p_key
    WHEN 'kind' THEN ARRAY['innings_start', 'batters', 'bowler', 'ball', 'penalty', 'retire', 'innings_end', 'revision', 'void',
                           'bowler_suspended', 'keeper', 'play_stopped', 'play_resumed', 'over_call', 'batting_side']
    WHEN 'type' THEN ARRAY['run', 'W', 'Wd', 'Nb', 'B', 'LB']
    WHEN 'battingTeam' THEN ARRAY['home', 'away']
    WHEN 'bowlingTeam' THEN ARRAY['home', 'away']
    WHEN 'teamKey' THEN ARRAY['home', 'away']
    WHEN 'bowlingTeamKey' THEN ARRAY['home', 'away']
    WHEN 'dismissal' THEN ARRAY['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket', 'handled_ball', 'obstructing_field',
                                'timed_out', 'retired_out', 'hit_twice']
    WHEN 'captureProfile' THEN ARRAY['full', 'standard', 'quick']
    WHEN 'contact' THEN ARRAY['middle', 'outside_edge', 'inside_edge', 'top_edge', 'beat', 'body']
    WHEN 'trajectory' THEN ARRAY['ground', 'aerial', 'controlled_aerial', 'miscued']
    WHEN 'zone' THEN ARRAY['inner', 'outer', 'boundary']
    WHEN 'placementSource' THEN ARRAY['point', 'sector']
    WHEN 'placementNull' THEN ARRAY['no_contact', 'not_applicable', 'not_required', 'skipped']
    WHEN 'closePosition' THEN ARRAY['keeper', 'slip', 'gully', 'leg_slip', 'leg_gully', 'silly_point', 'short_leg', 'short_mid_wicket', 'at_feet']
    WHEN 'nbType' THEN ARRAY['front_foot', 'height', 'beamer']
    WHEN 'outAt' THEN ARRAY['striker', 'non_striker']
    WHEN 'facesNext' THEN ARRAY['striker', 'non_striker', 'incoming']
    WHEN 'scope' THEN ARRAY['innings', 'match']
    WHEN 'bowlerApproach' THEN ARRAY['over', 'around']
    WHEN 'notInOver' THEN ARRAY['fielder_returning', 'illegal_fielding', 'distracting_striker', 'obstructing_batter', 'umpires_count']
    WHEN 'call' THEN ARRAY['over', 'one_more']
    WHEN 'side' THEN ARRAY['named', 'listed']
  END
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

CREATE OR REPLACE FUNCTION pilot_kind_keys(p_kind text) RETURNS text[] AS $$
  SELECT ARRAY['kind', 'innings', 'clientTs', 'id', 'seq'] || x.k FROM (SELECT CASE p_kind
    WHEN 'innings_start' THEN ARRAY['battingTeam', 'bowlingTeam', 'teamKey', 'bowlingTeamKey', 'squad', 'bowlingSquad', 'twelfthMan',
                                    'overs', 'target', 'captureProfile', 'superOver', 'side']
    WHEN 'batters' THEN ARRAY['striker', 'nonStriker', 'captainConsent']
    WHEN 'bowler' THEN ARRAY['bowler', 'reason']
    WHEN 'keeper' THEN ARRAY['keeper']
    WHEN 'bowler_suspended' THEN ARRAY['bowler', 'reason', 'scope']
    WHEN 'ball' THEN ARRAY['type', 'value', 'nbRuns', 'nbType', 'boundary', 'striker', 'nonStriker', 'bowler', 'shot', 'contact',
                           'trajectory', 'seg', 'zone', 'bowlerApproach', 'dismissal', 'fielder', 'dismissed', 'outAt', 'facesNext',
                           'notInOver', 'freeHit', 'theta', 'radius', 'placementSource', 'placementNull', 'closePosition', 'captureProfile']
    WHEN 'penalty' THEN ARRAY['runs', 'toBattingTeam', 'reason']
    WHEN 'retire' THEN ARRAY['batter', 'reason', 'type', 'dismissal']
    WHEN 'innings_end' THEN ARRAY['reason', 'confirmed']
    WHEN 'revision' THEN ARRAY['overs', 'target', 'reason', 'par']
    WHEN 'void' THEN ARRAY['target', 'reason']
    WHEN 'play_stopped' THEN ARRAY['reason', 'at']
    WHEN 'play_resumed' THEN ARRAY['at']
    WHEN 'over_call' THEN ARRAY['call', 'bowler']
    WHEN 'batting_side' THEN ARRAY['size', 'last']
  END) x(k)
   WHERE x.k IS NOT NULL
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['to_over_end(integer)', 'ball_is_fair(text,jsonb)', 'over_places(uuid,smallint,integer,text,text,jsonb)', 'over_end_places(uuid,smallint,integer)',
                           'innings_over_said(integer,integer,integer,integer,integer,integer,boolean,boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
  END LOOP;
END $grants$;


-- ── 6 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v218_bodies LOOP
    IF pg_temp._v218_fold(r.fn) IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/218: % is not this file''s body after the paste (%)', r.fn, pg_temp._v218_fold(r.fn);
    END IF;
  END LOOP;
  -- A match already on record reads as it did.
  SELECT string_agg(coalesce(b.what, a.what) || ' ' || coalesce(b.k, a.k), ', ') INTO v
    FROM pg_temp._v218_before b FULL JOIN pg_temp._v218_figures() a ON a.what = b.what AND a.k = b.k
   WHERE a.v IS DISTINCT FROM b.v;
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/218: these read differently after the paste: %', left(v, 600); END IF;
  FOREACH v IN ARRAY ARRAY['ball_event_career_free_hit', 'bowler_hat_trick', 'match_live_score', 'player_bowling_career',
                           'player_bowling_by_season', 'bowler_over'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = v::regclass AND 'security_invoker=true' = ANY (coalesce(c.reloptions, '{}'))) THEN
      RAISE EXCEPTION 'db/218: % is no longer security_invoker', v;
    END IF;
  END LOOP;
  IF (SELECT bool_or(p.prosecdef) FROM pg_proc p WHERE p.oid IN ('over_places(uuid,smallint,integer,text,text,jsonb)'::regprocedure, 'over_end_places(uuid,smallint,integer)'::regprocedure,
        'innings_result_state(uuid,smallint,jsonb,boolean)'::regprocedure, 'ball_on_free_hit(uuid,smallint,integer)'::regprocedure)) THEN
    RAISE EXCEPTION 'db/218: a reader of the log runs as somebody other than its caller';
  END IF;
END $check$;

RESET lock_timeout;
