-- ══════════════════════════════════════════════════════════════════
--  186 · Career reads ask the free-hit question in the statement, not once a wicket
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. A speed fix with no change to who reads what. Its proof is
-- db/99 §162: every row of the thirteen views this file re-states, and of
-- the career reads built on them, the same before and after, for every
-- person the verifier seeds.
--
-- THE DIAGNOSIS (4 Dec 2026, the demo copy at its own size: ~400 players,
-- ~50 fixtures, ~20 with balls). GET /api/read/career took 10 s on the demo
-- for the director of sport, career_by_season 11 s, and a profile, a
-- Passport or Stats fires several at once, so they passed the app's read
-- limit. Locally 4.5 s each. All of it CPU, and 80% of it one function:
-- ball_on_free_hit() (db/121), which ball_wicket_stands() (db/87) asks for
-- every wicket the bowler can take ("does a free hit save this?"). Each call
-- is a fresh read of ball_event_live for that innings, so each call asks the
-- view's pin (db/152's ball_log_pinned(), several times a call) and the
-- reader's right to the match again. A career read asks it for every
-- wicket in every view it reads (batting, dismissals, bowling, innings),
-- about 300 times a view at the demo's size, and a season read the same
-- again. With the call stubbed out, career took 0.9 s instead of 5.0 s.
--
-- THE SHAPE. The same question, asked inside the scan instead of through a
-- function, so the planner runs it as part of the one statement:
--   + ball_event_career_free_hit: ball_event_career (db/71) with one more
--     column, after_no_ball: ball_on_free_hit()'s own subquery (db/121),
--     word for word, with the ball's match, innings and seq for its
--     arguments. Whether the last ball before this one in its innings that
--     counted in the over or gave a free hit was a no-ball, read from
--     ball_event_live by the same caller in the same statement, as the
--     function reads it. A function call is planned and run on its own each
--     time, and each run asks ball_event_live's pin and the reader's right to
--     the match again; a subquery in the statement asks the pin once and
--     looks up the innings by index. The column is a subquery in the view's
--     select list, so it runs only for a row that reads it: a wicket the
--     bowler can take, as before. security_invoker, like every career view.
--   + ball_wicket_stands_after(match, kind, ball_type, dismissal,
--     after_no_ball): ball_wicket_stands() (db/87) with its last branch
--     reading after_no_ball where it called ball_on_free_hit(), and
--     match_free_hits_apply() asked exactly as before. SQL, so it is inlined.
--   ~ thirteen views: each scan that asked ball_wicket_stands() now reads
--     ball_event_career_free_hit and asks ball_wicket_stands_after(). Not one
--     other character changes: each view's text is Postgres' own deparse of
--     the view in place, with those two substitutions (§2 checks it, by
--     undoing them and comparing with what was there). Scans that never
--     asked it keep reading ball_event_career.
-- ball_on_free_hit() and ball_wicket_stands() themselves are unchanged, for
-- the fold, the live score and the triggers that ask them one ball at a
-- time. Nothing here touches ball_event_live or its pin (db/152).
--
-- WHAT IT CHANGES ON A LIVE DATABASE
--   + ball_event_career_free_hit (view, security_invoker): SELECT for
--     scrbrd_app alone
--   + ball_wicket_stands_after(uuid, text, text, text, boolean): SQL, STABLE,
--     SECURITY INVOKER; EXECUTE for scrbrd_app alone
--   ~ bowler_hat_trick, bowler_innings_figures, fielding_credit,
--     keeper_dismissal, player_batting_career, player_batting_by_season,
--     player_bowling_career, player_bowling_by_season, player_dismissals,
--     player_dismissals_by_season, player_dismissal_breakdown,
--     player_wicket_breakdown, player_innings: CREATE OR REPLACE, the same
--     columns, still security_invoker; their owners and grants kept
--   No table, column, row, policy or existing function changes.
--
-- TO PASTE: after db/152 and db/121 (the guard refuses without them), as the
-- schema owner (the file refuses any other role), in one transaction (the SQL
-- Editor's single run, or psql -1 -v ON_ERROR_STOP=1 -f). It refuses to run
-- unless each of the thirteen views is the one it was written against, or
-- already this file's, so a second paste changes nothing. The view hashes
-- are Postgres 16's deparse, whitespace normalised (db/152's ball_log_norm);
-- if a server's deparse differs, the guard names the view and nothing is
-- applied. The API needs nothing new: services/api/expected-migrations.json
-- lists 186.


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE
  v    record;
  h    text;
  -- each view: the hash of the definition this file replaces, and of its own
  want CONSTANT jsonb := '{
    "bowler_hat_trick":            ["5cd60b70e38f6d26cdb29f698fdc44ec", "4c35daab24ad9ed886cecf3ba44c9fd1"],
    "bowler_innings_figures":      ["225f2a8ea0dea9266bdd9c4d825d66cf", "2680673fe7b81a8aeb6e041f18fca11f"],
    "fielding_credit":             ["56b36149166d8c13fbe0566bc762c803", "9db841acbdec1c1f957f7e4af56b6de1"],
    "keeper_dismissal":            ["02c3307174a9877468568dac6557efb6", "234f6d202e7aabd05400bcf243e698e1"],
    "player_batting_career":       ["0a7585b41b83d88495ad94c146d75fe9", "567d75e0639e3ba95791ae4778174df8"],
    "player_batting_by_season":    ["1231ae876691c3130f24aa2b022be58e", "962001daf06aa4acf2ce39b4e56f1d6b"],
    "player_bowling_career":       ["6f5bf1084f8c3288fefbbfa9e81d1fe8", "d46c4a98333ba0f8dd8f80fb81e13ac0"],
    "player_bowling_by_season":    ["1c546a2e7cd823d505a5b111b594f702", "7dc831f3eea5b07ba3029c0373dcd736"],
    "player_dismissals":           ["91b7b7c0eba60afb6c1875493af2dcc6", "07f3ff50bad47d89722168feeded0752"],
    "player_dismissals_by_season": ["40023221ed8d902451ccb350c1e854c8", "76108178377eaa25091da8ac7d8b100c"],
    "player_dismissal_breakdown":  ["aaf39f4f6ab223d99b5abc601ba41118", "bed70b2be8fbff4b97130a875ad21d77"],
    "player_wicket_breakdown":     ["ab15d603e213955f4a919f003b5564e9", "fdfb38a2b821e99d4345b4af215cb34d"],
    "player_innings":              ["0d754cb3894badb6da1ff90519d7fcdf", "433bca77950eabd4d939a2f545074129"]
  }';
BEGIN
  IF to_regprocedure('ball_log_norm(text)') IS NULL OR to_regclass('ball_event_career') IS NULL
     OR to_regprocedure('ball_on_free_hit(uuid,smallint,integer)') IS NULL
     OR to_regprocedure('ball_wicket_stands(uuid,smallint,integer,text,text,text)') IS NULL
     OR to_regprocedure('match_free_hits_apply(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/186 needs db/121 (the Laws audit) and db/152 (the ball log read once a match): paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player_batting_career'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/186: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- The two functions this file restates, as db/121 and db/87 wrote them.
  IF (SELECT md5(ball_log_norm(p.prosrc)) FROM pg_proc p WHERE p.oid = 'ball_on_free_hit(uuid,smallint,integer)'::regprocedure)
       <> 'f81c5a5c06d9ac7bd703f20605553384' THEN
    RAISE EXCEPTION 'db/186: ball_on_free_hit() is not db/121''s; read what changed it before pasting';
  END IF;
  IF (SELECT md5(ball_log_norm(p.prosrc)) FROM pg_proc p WHERE p.oid = 'ball_wicket_stands(uuid,smallint,integer,text,text,text)'::regprocedure)
       <> 'e6142aa8e79048191c8ed2f416b64db0' THEN
    RAISE EXCEPTION 'db/186: ball_wicket_stands() is not db/87''s; read what changed it before pasting';
  END IF;
  FOR v IN SELECT key, value FROM jsonb_each(want) LOOP
    h := md5(ball_log_norm(pg_get_viewdef(v.key::regclass)));
    IF NOT h IN (v.value->>0, v.value->>1) THEN
      RAISE EXCEPTION 'db/186: % is neither the view this file replaces nor its own (md5 of its normalised deparse %); read what changed it before pasting', v.key, h;
    END IF;
  END LOOP;
END $guard$;


-- ── 1 · The free-hit question, inside the scan ─────────────────────
-- ball_on_free_hit(m, i, s) (db/121) is
--   match_free_hits_apply(m) AND coalesce((its subquery), false).
-- after_no_ball is coalesce((its subquery), false), the subquery copied as
-- db/121 wrote it, p_match, p_innings and p_seq read as the ball's own.
-- The first half stays in ball_wicket_stands_after(), asked as before.
CREATE OR REPLACE VIEW ball_event_career_free_hit WITH (security_invoker = true) AS
SELECT c.id, c.match_id, c.school_id, c.seq, c.epoch, c.innings, c.scorer_user_id, c.device_id, c.idempotency_key,
       c.client_seq, c.client_ts, c.server_ts, c.kind, c.ball_type, c.value, c.shot, c.contact, c.trajectory, c.seg, c.zone,
       c.striker_id, c.non_striker_id, c.bowler_id, c.dismissed_id, c.dismissal, c.payload, c.recovered, c.theta, c.radius,
       c.placement_source, c.placement_null, c.close_position, c.capture_profile, c.super_over,
       coalesce((SELECT b.ball_type IS NOT DISTINCT FROM 'Nb'
                   FROM ball_event_live b
                  WHERE b.match_id = c.match_id AND b.innings = c.innings AND b.seq < c.seq
                    AND b.kind = 'ball'
                    AND (ball_counts_in_over(b.ball_type, b.payload) OR ball_gives_free_hit(b.ball_type, b.payload))
                  ORDER BY b.seq DESC
                  LIMIT 1), false) AS after_no_ball
  FROM ball_event_career c;
COMMENT ON VIEW ball_event_career_free_hit IS
  'db/186: ball_event_career with after_no_ball, ball_on_free_hit()''s subquery (db/121) asked in the statement rather than through the function. Invoker; db/99 §162 holds it equal.';

-- ball_wicket_stands() (db/87), its last branch reading after_no_ball.
CREATE OR REPLACE FUNCTION ball_wicket_stands_after(p_match uuid, p_kind text, p_ball_type text, p_dismissal text,
                                                    p_after_no_ball boolean)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE
           WHEN NOT ball_is_wicket(p_ball_type, p_dismissal) THEN false
           WHEN p_kind IS DISTINCT FROM 'ball'             THEN true
           WHEN dismissal_stands_on_free_hit(p_dismissal)  THEN true
           ELSE NOT (match_free_hits_apply(p_match) AND p_after_no_ball)
         END
$$;
COMMENT ON FUNCTION ball_wicket_stands_after(uuid, text, text, text, boolean) IS
  'db/186: ball_wicket_stands() (db/87) with the free-hit question answered by ball_event_career_free_hit.after_no_ball. db/99 §162 holds it equal.';

-- SELECT alone: the schema's default privileges would also give the
-- application INSERT and UPDATE on a new view.
REVOKE ALL ON ball_event_career_free_hit FROM PUBLIC, scrbrd_app;
GRANT SELECT ON ball_event_career_free_hit TO scrbrd_app;
REVOKE ALL ON FUNCTION ball_wicket_stands_after(uuid, text, text, text, boolean) FROM PUBLIC, scrbrd_app;
GRANT EXECUTE ON FUNCTION ball_wicket_stands_after(uuid, text, text, text, boolean) TO scrbrd_app;

-- Supabase's own roles (db/182's V4): never theirs.
DO $managed$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ball_event_career_free_hit FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION ball_wicket_stands_after(uuid, text, text, text, boolean) FROM %I', r);
    END IF;
  END LOOP;
END $managed$;


-- ── 2 · The thirteen views ─────────────────────────────────────────
-- Postgres' deparse of each view in place, with each scan that asked
-- ball_wicket_stands(b.match_id, b.innings, b.seq, b.kind, b.ball_type,
-- b.dismissal) reading ball_event_career_free_hit and asking
-- ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal,
-- b.after_no_ball). Nothing else.

CREATE OR REPLACE VIEW bowler_hat_trick WITH (security_invoker = true) AS
 WITH legal AS (
         SELECT b.bowler_id,
            b.match_id,
            b.innings,
            b.seq,
            b.ball_type = 'W'::text AND dismissal_is_bowlers(b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) AS w
           FROM ball_event_career_free_hit b
          WHERE b.kind = 'ball'::text AND b.bowler_id IS NOT NULL AND ball_counts_in_over(b.ball_type, b.payload)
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

CREATE OR REPLACE VIEW bowler_innings_figures WITH (security_invoker = true) AS
 SELECT b.bowler_id AS player_id,
    b.match_id,
    b.innings,
    count(*) FILTER (WHERE ball_is_wicket(b.ball_type, b.dismissal) AND dismissal_is_bowlers(b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball))::integer AS wickets,
    COALESCE(sum(ball_runs_to_bowler(b.ball_type, b.value::integer, b.payload)), 0::bigint)::integer AS runs_conceded
   FROM ball_event_career_free_hit b
  WHERE b.kind = 'ball'::text AND b.bowler_id IS NOT NULL
  GROUP BY b.bowler_id, b.match_id, b.innings
UNION ALL
 SELECT w.player_id,
    w.match_id,
    w.innings,
    w.wickets,
    w.runs AS runs_conceded
   FROM summary_bowling_line w
  WHERE w.player_id IS NOT NULL;

CREATE OR REPLACE VIEW fielding_credit WITH (security_invoker = true) AS
 SELECT b.match_id,
    b.school_id,
    b.innings,
    b.seq,
    b.server_ts,
    f.ref AS fielder_ref,
    f.ord::smallint AS fielder_no,
        CASE
            WHEN f.ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text THEN f.ref::uuid
            ELSE NULL::uuid
        END AS player_id,
        CASE b.dismissal
            WHEN 'caught'::text THEN 'catch'::text
            WHEN 'stumped'::text THEN 'stumping'::text
            ELSE 'run_out'::text
        END AS act
   FROM ball_event_career_free_hit b
     CROSS JOIN LATERAL jsonb_array_elements_text(
        CASE
            WHEN jsonb_typeof(b.payload -> 'fielders'::text) = 'array'::text THEN b.payload -> 'fielders'::text
            ELSE '[]'::jsonb
        END) WITH ORDINALITY f(ref, ord)
  WHERE b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND (b.dismissal = ANY (ARRAY['caught'::text, 'stumped'::text, 'run_out'::text])) AND ball_fielders_fit(b.payload -> 'fielders'::text, b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball);

CREATE OR REPLACE VIEW keeper_dismissal WITH (security_invoker = true) AS
 SELECT b.match_id,
    b.school_id,
    b.innings,
    b.seq,
    b.server_ts,
    k.keeper_ref,
        CASE
            WHEN k.keeper_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text THEN k.keeper_ref::uuid
            ELSE NULL::uuid
        END AS player_id,
    b.dismissal
   FROM ball_event_career_free_hit b
     CROSS JOIN LATERAL keeper_at(b.match_id, b.innings, b.seq) k(keeper_ref, keeper_name)
  WHERE b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND (b.dismissal = ANY (ARRAY['caught'::text, 'stumped'::text])) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) AND (b.dismissal = 'stumped'::text OR keeper_is_fielder(k.keeper_ref, k.keeper_name, b.payload -> 'fielder'::text));

CREATE OR REPLACE VIEW player_batting_career WITH (security_invoker = true) AS
 SELECT x.player_id,
    count(DISTINCT x.match_id) AS matches,
    COALESCE(sum(x.runs), 0::bigint) AS runs,
    sum(x.balls) AS balls_faced,
    sum(x.fours) AS fours,
    sum(x.sixes) AS sixes,
    max(x.at) AS last_ball_at
   FROM ( SELECT who.player_id,
            b.match_id,
                CASE
                    WHEN who.faced THEN ball_runs_off_bat(b.ball_type, b.value::integer, b.payload)
                    ELSE 0
                END AS runs,
                CASE
                    WHEN who.faced AND b.ball_type <> 'Wd'::text THEN 1
                    ELSE 0
                END AS balls,
                CASE
                    WHEN who.faced AND (b.ball_type = ANY (ARRAY['run'::text, 'Nb'::text])) AND ball_boundary(b.ball_type, b.value::integer, b.payload) = 4 THEN 1
                    ELSE 0
                END AS fours,
                CASE
                    WHEN who.faced AND (b.ball_type = ANY (ARRAY['run'::text, 'Nb'::text])) AND ball_boundary(b.ball_type, b.value::integer, b.payload) = 6 THEN 1
                    ELSE 0
                END AS sixes,
            b.server_ts AS at
           FROM ball_event_career_free_hit b
             CROSS JOIN LATERAL ( VALUES (
                        CASE
                            WHEN b.kind = 'ball'::text THEN b.striker_id
                            ELSE NULL::uuid
                        END,true), (
                        CASE
                            WHEN b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) THEN NULLIF(ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload), b.striker_id)
                            ELSE NULL::uuid
                        END,false), (NULLIF(ball_retired_batter(b.kind, b.ball_type, b.dismissal, b.payload),
                        CASE
                            WHEN b.kind = 'ball'::text THEN b.striker_id
                            ELSE NULL::uuid
                        END),false)) who(player_id, faced)
        UNION ALL
         SELECT s.player_id,
            s.match_id,
            s.runs,
            s.balls,
            s.fours,
            s.sixes,
            s.played_at
           FROM summary_batting_line s) x
     JOIN player p ON p.id = x.player_id
  GROUP BY x.player_id;

CREATE OR REPLACE VIEW player_batting_by_season WITH (security_invoker = true) AS
 WITH match_season AS MATERIALIZED (
         SELECT m.id AS match_id,
            school_season_of(m.starts_at) AS season
           FROM match m
        )
 SELECT x.player_id,
    ms.season,
    count(DISTINCT x.match_id) AS matches,
    COALESCE(sum(x.runs), 0::bigint) AS runs,
    sum(x.balls) AS balls_faced,
    sum(x.fours) AS fours,
    sum(x.sixes) AS sixes,
    max(x.at) AS last_ball_at
   FROM ( SELECT who.player_id,
            b.match_id,
                CASE
                    WHEN who.faced THEN ball_runs_off_bat(b.ball_type, b.value::integer, b.payload)
                    ELSE 0
                END AS runs,
                CASE
                    WHEN who.faced AND b.ball_type <> 'Wd'::text THEN 1
                    ELSE 0
                END AS balls,
                CASE
                    WHEN who.faced AND (b.ball_type = ANY (ARRAY['run'::text, 'Nb'::text])) AND ball_boundary(b.ball_type, b.value::integer, b.payload) = 4 THEN 1
                    ELSE 0
                END AS fours,
                CASE
                    WHEN who.faced AND (b.ball_type = ANY (ARRAY['run'::text, 'Nb'::text])) AND ball_boundary(b.ball_type, b.value::integer, b.payload) = 6 THEN 1
                    ELSE 0
                END AS sixes,
            b.server_ts AS at
           FROM ball_event_career_free_hit b
             CROSS JOIN LATERAL ( VALUES (
                        CASE
                            WHEN b.kind = 'ball'::text THEN b.striker_id
                            ELSE NULL::uuid
                        END,true), (
                        CASE
                            WHEN b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) THEN NULLIF(ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload), b.striker_id)
                            ELSE NULL::uuid
                        END,false), (NULLIF(ball_retired_batter(b.kind, b.ball_type, b.dismissal, b.payload),
                        CASE
                            WHEN b.kind = 'ball'::text THEN b.striker_id
                            ELSE NULL::uuid
                        END),false)) who(player_id, faced)
        UNION ALL
         SELECT s.player_id,
            s.match_id,
            s.runs,
            s.balls,
            s.fours,
            s.sixes,
            s.played_at
           FROM summary_batting_line s) x
     JOIN match_season ms ON ms.match_id = x.match_id
     JOIN player p ON p.id = x.player_id
  GROUP BY x.player_id, ms.season;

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
                CASE
                    WHEN ball_counts_in_over(b.ball_type, b.payload) THEN 1
                    ELSE 0
                END AS balls,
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
          WHERE b.kind = 'ball'::text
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
                CASE
                    WHEN ball_counts_in_over(b.ball_type, b.payload) THEN 1
                    ELSE 0
                END AS balls,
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
          WHERE b.kind = 'ball'::text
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

CREATE OR REPLACE VIEW player_dismissals WITH (security_invoker = true) AS
 SELECT x.player_id,
    count(*) AS dismissals
   FROM ( SELECT who.player_id,
            b.match_id
           FROM ball_event_career_free_hit b
             CROSS JOIN LATERAL ( VALUES (
                        CASE
                            WHEN b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) THEN ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload)
                            ELSE NULL::uuid
                        END), (NULLIF(ball_retired_batter(b.kind, b.ball_type, b.dismissal, b.payload),
                        CASE
                            WHEN b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) THEN ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload)
                            ELSE NULL::uuid
                        END))) who(player_id)
        UNION ALL
         SELECT s.player_id,
            s.match_id
           FROM summary_batting_line s
          WHERE s.is_dismissal) x
     JOIN player p ON p.id = x.player_id
  GROUP BY x.player_id;

CREATE OR REPLACE VIEW player_dismissals_by_season WITH (security_invoker = true) AS
 WITH match_season AS MATERIALIZED (
         SELECT m.id AS match_id,
            school_season_of(m.starts_at) AS season
           FROM match m
        )
 SELECT x.player_id,
    ms.season,
    count(*) AS dismissals
   FROM ( SELECT who.player_id,
            b.match_id
           FROM ball_event_career_free_hit b
             CROSS JOIN LATERAL ( VALUES (
                        CASE
                            WHEN b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) THEN ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload)
                            ELSE NULL::uuid
                        END), (NULLIF(ball_retired_batter(b.kind, b.ball_type, b.dismissal, b.payload),
                        CASE
                            WHEN b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) THEN ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload)
                            ELSE NULL::uuid
                        END))) who(player_id)
        UNION ALL
         SELECT s.player_id,
            s.match_id
           FROM summary_batting_line s
          WHERE s.is_dismissal) x
     JOIN match_season ms ON ms.match_id = x.match_id
     JOIN player p ON p.id = x.player_id
  GROUP BY x.player_id, ms.season;

CREATE OR REPLACE VIEW player_dismissal_breakdown WITH (security_invoker = true) AS
 SELECT player_id,
    dismissal,
    count(*) AS dismissals
   FROM ( SELECT ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload) AS player_id,
            b.dismissal
           FROM ball_event_career_free_hit b
          WHERE b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload) IS NOT NULL AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball)
        UNION ALL
         SELECT ball_retired_batter(b.kind, b.ball_type, b.dismissal, b.payload) AS ball_retired_batter,
            ball_retirement_dismissal(b.kind, b.ball_type, b.dismissal, b.payload) AS ball_retirement_dismissal
           FROM ball_event_career b
          WHERE ball_retired_batter(b.kind, b.ball_type, b.dismissal, b.payload) IS NOT NULL
        UNION ALL
         SELECT s.player_id,
            s.how_out
           FROM summary_batting_line s
          WHERE s.is_dismissal AND s.player_id IS NOT NULL) x
  GROUP BY player_id, dismissal;

CREATE OR REPLACE VIEW player_wicket_breakdown WITH (security_invoker = true) AS
 SELECT player_id,
    dismissal,
    count(*) AS wickets
   FROM ( SELECT b.bowler_id AS player_id,
            b.dismissal
           FROM ball_event_career_free_hit b
          WHERE b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND b.bowler_id IS NOT NULL AND dismissal_is_bowlers(b.dismissal) AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball)
        UNION ALL
         SELECT s.bowler_id,
            s.how_out
           FROM summary_batting_line s
          WHERE s.is_bowlers AND s.bowler_id IS NOT NULL) x
  GROUP BY player_id, dismissal;

CREATE OR REPLACE VIEW player_innings WITH (security_invoker = true) AS
 SELECT x.player_id,
    x.match_id,
    x.innings,
    max(x.server_ts) AS ended_at,
    COALESCE(sum(x.runs), 0::bigint) AS runs,
    COALESCE(sum(x.balls), 0::bigint) AS balls_faced,
    bool_or(x."out") AS "out"
   FROM ( SELECT b.striker_id AS player_id,
            b.match_id,
            b.innings,
            b.server_ts,
            ball_runs_off_bat(b.ball_type, b.value::integer, b.payload) AS runs,
                CASE
                    WHEN b.ball_type <> 'Wd'::text THEN 1
                    ELSE 0
                END AS balls,
            ball_is_wicket(b.ball_type, b.dismissal) AND NOT ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload) IS DISTINCT FROM b.striker_id AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball) AS "out"
           FROM ball_event_career_free_hit b
          WHERE b.kind = 'ball'::text AND b.striker_id IS NOT NULL
        UNION ALL
         SELECT ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload) AS ball_dismissed_batter,
            b.match_id,
            b.innings,
            b.server_ts,
            0,
            0,
            true
           FROM ball_event_career_free_hit b
          WHERE b.kind = 'ball'::text AND ball_is_wicket(b.ball_type, b.dismissal) AND ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload) IS NOT NULL AND ball_dismissed_batter(b.striker_id, b.dismissed_id, b.payload) IS DISTINCT FROM b.striker_id AND ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball)
        UNION ALL
         SELECT ball_retired_batter(b.kind, b.ball_type, b.dismissal, b.payload) AS ball_retired_batter,
            b.match_id,
            b.innings,
            b.server_ts,
            0,
            0,
            true
           FROM ball_event_career b
          WHERE ball_retired_batter(b.kind, b.ball_type, b.dismissal, b.payload) IS NOT NULL) x
  GROUP BY x.player_id, x.match_id, x.innings
UNION ALL
 SELECT s.player_id,
    s.match_id,
    s.innings,
    s.played_at AS ended_at,
    s.runs::bigint AS runs,
    s.balls::bigint AS balls_faced,
    s.is_dismissal AS "out"
   FROM summary_batting_line s
  WHERE s.player_id IS NOT NULL;


-- ── Refuse to commit a file that did not do what it says ───────────
DO $check$
DECLARE
  v    text;
  t    text;
  -- the hash of the definition each view had before this file
  was  CONSTANT jsonb := '{
    "bowler_hat_trick": "5cd60b70e38f6d26cdb29f698fdc44ec", "bowler_innings_figures": "225f2a8ea0dea9266bdd9c4d825d66cf",
    "fielding_credit": "56b36149166d8c13fbe0566bc762c803", "keeper_dismissal": "02c3307174a9877468568dac6557efb6",
    "player_batting_career": "0a7585b41b83d88495ad94c146d75fe9", "player_batting_by_season": "1231ae876691c3130f24aa2b022be58e",
    "player_bowling_career": "6f5bf1084f8c3288fefbbfa9e81d1fe8", "player_bowling_by_season": "1c546a2e7cd823d505a5b111b594f702",
    "player_dismissals": "91b7b7c0eba60afb6c1875493af2dcc6", "player_dismissals_by_season": "40023221ed8d902451ccb350c1e854c8",
    "player_dismissal_breakdown": "aaf39f4f6ab223d99b5abc601ba41118", "player_wicket_breakdown": "ab15d603e213955f4a919f003b5564e9",
    "player_innings": "0d754cb3894badb6da1ff90519d7fcdf"
  }';
BEGIN
  FOR v IN SELECT jsonb_object_keys(was) LOOP
    -- still an invoker view
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = v::regclass AND 'security_invoker=true' = ANY (coalesce(c.reloptions, '{}'))) THEN
      RAISE EXCEPTION 'db/186: % is no longer security_invoker', v;
    END IF;
    -- undo the two substitutions: what was there before, exactly
    t := pg_get_viewdef(v::regclass);
    IF position('ball_wicket_stands(' IN t) > 0 OR position('ball_wicket_stands_after(' IN t) = 0 THEN
      RAISE EXCEPTION 'db/186: % still asks ball_wicket_stands() once a wicket', v;
    END IF;
    t := replace(replace(t, 'ball_wicket_stands_after(b.match_id, b.kind, b.ball_type, b.dismissal, b.after_no_ball)',
                            'ball_wicket_stands(b.match_id, b.innings, b.seq, b.kind, b.ball_type, b.dismissal)'),
                 'ball_event_career_free_hit', 'ball_event_career');
    IF md5(ball_log_norm(t)) <> was->>v THEN
      RAISE EXCEPTION 'db/186: % differs from the view it replaced by more than the free-hit column', v;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'ball_event_career_free_hit'::regclass
                    AND 'security_invoker=true' = ANY (coalesce(c.reloptions, '{}'))) THEN
    RAISE EXCEPTION 'db/186: ball_event_career_free_hit is not security_invoker';
  END IF;
  SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
    FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
   WHERE c.oid = 'ball_event_career_free_hit'::regclass AND a.grantee <> c.relowner
     AND NOT (a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'SELECT');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/186: ball_event_career_free_hit grants %', v; END IF;
  SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = 'ball_wicket_stands_after(uuid,text,text,text,boolean)'::regprocedure AND a.grantee <> p.proowner
     AND NOT (a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'EXECUTE');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/186: ball_wicket_stands_after() grants %', v; END IF;
  IF (SELECT p.prosecdef OR p.provolatile <> 's' FROM pg_proc p WHERE p.oid = 'ball_wicket_stands_after(uuid,text,text,text,boolean)'::regprocedure) THEN
    RAISE EXCEPTION 'db/186: ball_wicket_stands_after() is not a STABLE invoker';
  END IF;
END $check$;
