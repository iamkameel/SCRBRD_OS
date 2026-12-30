-- ═══════════════════════════════════════════════════════════════════════
--  259 · When the keeper bowls, somebody else has the gloves
-- ═══════════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 30 Dec 2026: "If a wicket keeper decides to bowl, then
-- his wicketkeeper status must be attributed to the other player who's taking
-- over as a keeper, so that we're appropriately and accurately registering
-- statistics to the right people."
--
-- WHAT WAS WRONG. keeper_at() (db/68) kept a keeper from his `keeper` row until
-- the next one, whatever happened between. Named to bowl, he still kept: a
-- stumping or a catch behind off his own bowling was his as keeper too.
--
-- THE RULE, the fold's (packages/scoring replay.mjs) word for word. Nobody keeps
-- and bowls at once. From a `bowler` row naming the present keeper there is no
-- keeper on the record until a `keeper` row names another, and nobody is
-- credited as one. A `keeper` row naming the bowler on, in his over, is not
-- taken: whoever has the gloves keeps them. Between overs nobody is on, so it is.
--
--   keeping_walk(match, innings, before)  who had the gloves, from which row to
--                                   which, and who is on to bowl: the fold's walk
--   keeper_at()                     is read off it
--   ball_event_stumped_by_keeper()  the door: refuses a `keeper` row naming the
--                                   bowler on, as the Laws do (keeper_is_bowling)
--   fielding_credit, career_fold()  a stumping that names the man who bowled it
--                                   (an old phone's) is credited to nobody
--   player_fielding_act, player_keeping_career, career_fold()
--                                   an innings kept is one in which he had the
--                                   gloves for a ball. It was one in which he was
--                                   named, a slip put right before a ball too
--
-- A stored log is not touched: its rows read by the rule. An old phone's ball is
-- never refused for this. Voids are honoured, so a change of bowler taken back
-- gives the gloves back.
--
-- HOW MANY STORED MATCHES IT MOVES. None of the 72 matches (133 keeper rows) of
-- the demonstration's three seasons, none of the pilot seed's. For the database
-- it is pasted into, it says so itself: the last NOTICE counts the matches whose
-- kept career figures changed.
--
-- TO PASTE: after db/258, as the schema owner, as one run. Safe to paste twice.
-- It works out every match again, about a fortieth of a second each. No table,
-- policy or trigger is added. Its proof is db/99 §238.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regclass('career_kept') IS NULL OR to_regprocedure('career_keep_all()') IS NULL OR to_regprocedure('keeper_at(uuid,smallint,integer)') IS NULL
     OR to_regprocedure('balls_since_the_umpires_word(uuid,smallint,integer)') IS NULL OR to_regprocedure('kinds_of_bowling(uuid,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'db/259 needs the files up to db/258: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/259: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- The figures as they were kept, to count the matches this changes.
DROP TABLE IF EXISTS _db259_before;
CREATE TEMP TABLE _db259_before AS
SELECT k.* FROM career_kept k JOIN career_match c ON c.match_id = k.match_id AND NOT c.stale;

-- ── 1 · Who is on to bowl, and who has the gloves ──────────────────
-- The fold's own walk of an innings (replay.mjs), row by row, up to p_before:
-- a bowler is on until his over ends, at its sixth ball or at the umpire's word
-- (db/218), and is on again for the umpire's one more ball.
--   'keeps'  one row for each time somebody took the gloves: `ref`, from the row
--            after `seq` up to `until` (null: he has them still), and the balls
--            bowled while he had them. The row at `until` took them from him:
--            another keeper, or himself on to bowl. `name` is his as the squads
--            of the innings_start before it give it (db/68's rule, unchanged)
--   'bowls'  who is on to bowl at the end of the walk, where somebody is
CREATE OR REPLACE FUNCTION keeping_walk(p_match uuid, p_innings smallint, p_before integer DEFAULT NULL)
RETURNS TABLE (what text, seq integer, until integer, ref text, name text, balls integer) AS $$
#variable_conflict use_variable
DECLARE
  r record; v_call text; v_start jsonb;
  v_on text; v_on_seq integer; v_last text; v_bowled boolean := false; v_in_over integer := 0; v_again boolean := false;
BEGIN
  what := 'keeps'; ref := NULL; until := NULL; balls := 0;
  FOR r IN SELECT b.seq, b.kind, b.ball_type, b.payload, b.bowler_id FROM ball_event_live b
            WHERE b.match_id = p_match AND b.innings = p_innings AND b.kind IN ('ball', 'bowler', 'keeper', 'over_call', 'innings_start')
              AND (p_before IS NULL OR b.seq < p_before)
            ORDER BY b.seq LOOP
    v_call := CASE r.kind WHEN 'over_call' THEN r.payload ->> 'call' END;
    IF r.kind = 'bowler' THEN
      v_on := coalesce(r.bowler_id::text, r.payload ->> 'bowler'); v_on_seq := r.seq;
    ELSIF r.kind = 'ball' THEN
      balls := balls + 1; v_last := v_on; v_bowled := true;
      IF ball_counts_in_over(r.ball_type, r.payload) THEN v_in_over := (v_in_over + 1) % 6; v_again := false;
        IF v_in_over = 0 THEN v_on := NULL; END IF;
      ELSIF ball_is_fair(r.ball_type, r.payload) THEN v_in_over := 0; v_again := false; v_on := NULL;   -- the umpire's extra ball ends it
      END IF;
      v_call := r.payload ->> 'overCall';
    ELSIF r.kind = 'innings_start' THEN v_start := r.payload;
    ELSIF r.kind = 'keeper' THEN
      -- The bowler on is not taken: whoever has the gloves keeps them.
      IF v_on IS NULL OR r.payload ->> 'keeper' IS DISTINCT FROM v_on THEN
        IF ref IS NOT NULL THEN until := r.seq; RETURN NEXT; until := NULL; END IF;
        ref := CASE WHEN jsonb_typeof(r.payload -> 'keeper') = 'string' THEN nullif(r.payload ->> 'keeper', '') END; seq := r.seq; balls := 0;
        name := coalesce((
          SELECT CASE WHEN jsonb_typeof(m.member -> 'name') = 'string' THEN m.member ->> 'name' END
            FROM (SELECT e.member, 1 AS part, e.ord
                    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_start -> 'squad') = 'array' THEN v_start -> 'squad' ELSE '[]'::jsonb END) WITH ORDINALITY AS e(member, ord)
                  UNION ALL
                  SELECT e.member, 2, e.ord
                    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_start -> 'bowlingSquad') = 'array' THEN v_start -> 'bowlingSquad' ELSE '[]'::jsonb END) WITH ORDINALITY AS e(member, ord)) m
           WHERE CASE jsonb_typeof(m.member) WHEN 'object' THEN CASE WHEN jsonb_typeof(m.member -> 'id') = 'string' THEN m.member ->> 'id' END
                                             WHEN 'string' THEN m.member #>> '{}' END = ref
           ORDER BY m.part, m.ord LIMIT 1), ref);
      END IF;
    END IF;
    IF v_call = 'over' AND v_bowled AND (v_in_over <> 0 OR v_again) THEN v_in_over := 0; v_again := false; v_on := NULL;
    ELSIF v_call = 'one_more' AND v_bowled AND v_in_over = 0 AND NOT v_again THEN v_again := true; v_on := v_last; v_on_seq := r.seq; END IF;
    -- Nobody keeps and bowls at once.
    IF ref = v_on THEN until := r.seq; RETURN NEXT; until := NULL; ref := NULL; balls := 0; END IF;
  END LOOP;
  IF ref IS NOT NULL THEN RETURN NEXT; END IF;
  IF v_on IS NOT NULL THEN what := 'bowls'; seq := v_on_seq; until := NULL; ref := v_on; name := NULL; balls := NULL; RETURN NEXT; END IF;
END $$ LANGUAGE plpgsql STABLE PARALLEL SAFE ROWS 4;
COMMENT ON FUNCTION keeping_walk(uuid, smallint, integer) IS
  'db/259: who kept wicket in an innings, from which row to which, and who is on to bowl at its end. Nobody keeps and bowls at once.';

-- ── 2 · What reads it, by exact replacement ────────────────────────
DO $edits$
DECLARE e record; v_src text; v_acl text; i integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('keeper_at(uuid,smallint,integer)', '2692cdee514f86be1873d9cd451d183c',
     ARRAY[$q$SELECT k.ref,
         coalesce((
           SELECT CASE WHEN jsonb_typeof(m.member -> 'name') = 'string' THEN m.member ->> 'name' END
             FROM (SELECT s.payload FROM ball_event_live s
                    WHERE s.match_id = p_match AND s.innings = p_innings AND s.kind = 'innings_start' AND s.seq < k.seq
                    ORDER BY s.seq DESC LIMIT 1) st
             CROSS JOIN LATERAL (
               SELECT e.member, 1 AS part, e.ord
                 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(st.payload -> 'squad') = 'array'
                                                THEN st.payload -> 'squad' ELSE '[]'::jsonb END) WITH ORDINALITY AS e(member, ord)
               UNION ALL
               SELECT e.member, 2, e.ord
                 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(st.payload -> 'bowlingSquad') = 'array'
                                                THEN st.payload -> 'bowlingSquad' ELSE '[]'::jsonb END) WITH ORDINALITY AS e(member, ord)
             ) m
            WHERE CASE jsonb_typeof(m.member)
                    WHEN 'object' THEN CASE WHEN jsonb_typeof(m.member -> 'id') = 'string' THEN m.member ->> 'id' END
                    WHEN 'string' THEN m.member #>> '{}'
                  END = k.ref
            ORDER BY m.part, m.ord
            LIMIT 1), k.ref)
    FROM (SELECT CASE WHEN jsonb_typeof(b.payload -> 'keeper') = 'string' AND b.payload ->> 'keeper' <> ''
                      THEN b.payload ->> 'keeper' END AS ref,
                 b.seq
            FROM ball_event_live b
           WHERE b.match_id = p_match AND b.innings = p_innings AND b.kind = 'keeper' AND b.seq < p_seq
           ORDER BY b.seq DESC
           LIMIT 1) k
   WHERE k.ref IS NOT NULL$q$],
     ARRAY[$q$SELECT k.ref, k.name FROM keeping_walk(p_match, p_innings, p_seq) k WHERE k.what = 'keeps' AND k.until IS NULL$q$]),
    ('ball_event_stumped_by_keeper()', '2cb58435efccab7f3b3118796318096a',
     ARRAY[$q$  RETURN NEW;$q$],
     ARRAY[$q$  -- db/259: the bowler on, named as the keeper in his own over.
  IF NEW.kind = 'keeper' AND jsonb_typeof(NEW.payload -> 'keeper') = 'string'
     AND EXISTS (SELECT 1 FROM keeping_walk(NEW.match_id, NEW.innings, NEW.seq) w WHERE w.what = 'bowls' AND w.ref = NEW.payload ->> 'keeper') THEN
    RAISE EXCEPTION 'ball_event: the bowler on was named as the wicket-keeper (match %, key %) — nobody keeps and bowls at once',
      NEW.match_id, NEW.idempotency_key
      USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = 'ball_event', CONSTRAINT = 'ball_event_keeper_is_bowling';
  END IF;
  RETURN NEW;$q$]),
    ('career_fold(uuid)', '8d79d4beddeb81332816ebdf7eb8fc3d',
     ARRAY[$q$  ), acts AS (
$q$, $q$AND ball_fielders_fit(b.payload -> 'fielders', b.dismissal)
$q$, $q$      FROM b CROSS JOIN LATERAL keeper_at(b.match_id, b.innings, b.seq) k
$q$, $q$
       AND EXISTS (SELECT 1 FROM b g WHERE g.kind = 'keeper')$q$, $q$      FROM b WHERE b.kind = 'keeper' AND jsonb_typeof(b.payload -> 'keeper') = 'string'
       AND b.payload ->> 'keeper' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'$q$,
       $q$SELECT b.innings, (b.payload ->> 'keeper')::uuid, NULL$q$],
     ARRAY[$q$  ), gloves AS MATERIALIZED (
    -- db/259: who had the gloves, from which row to which, and his name as he took them (keeper_at()).
    SELECT i.innings, w.seq, w.until, w.ref AS keeper_ref, w.name AS keeper_name
      FROM (SELECT DISTINCT g.innings FROM b g WHERE g.kind = 'keeper') i
     CROSS JOIN LATERAL keeping_walk(p_match, i.innings) w
     WHERE w.what = 'keeps' AND w.balls > 0
  ), acts AS (
$q$, $q$AND ball_fielders_fit(b.payload -> 'fielders', b.dismissal)
       AND NOT (b.dismissal = 'stumped' AND f.ref = coalesce(b.bowler_id::text, b.payload ->> 'bowler', ''))   -- db/259
$q$, $q$      FROM b JOIN gloves k ON k.innings = b.innings AND b.seq > k.seq AND (k.until IS NULL OR b.seq <= k.until)
$q$, '', $q$      FROM gloves g WHERE g.keeper_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'$q$,
       $q$SELECT g.innings, g.keeper_ref::uuid, NULL$q$])) v(fn, was, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b[1] IN v_src) > 0;   -- a second paste
    IF md5(v_src) <> e.was THEN RAISE EXCEPTION 'db/259: % is not the body this file was written against (md5 %)', e.fn, md5(v_src); END IF;
    v_src := pg_get_functiondef(e.fn::regprocedure);
    FOR i IN 1 .. cardinality(e.a) LOOP
      IF (length(v_src) - length(replace(v_src, e.a[i], ''))) / length(e.a[i]) <> 1 THEN RAISE EXCEPTION 'db/259: % does not say once: %', e.fn, e.a[i]; END IF;
      v_src := replace(v_src, e.a[i], e.b[i]);
    END LOOP;
    EXECUTE v_src;
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/259: % lost its rights', e.fn; END IF;
  END LOOP;
END $edits$;

-- The views as PostgreSQL writes them, spaces folded; only the lines named change.
DO $views$
DECLARE e record; v_def text; v_acl text; v_opt text[];
  kept constant text := $q$ FROM (SELECT DISTINCT g.match_id, g.innings FROM ball_event_career g WHERE g.kind = 'keeper') b CROSS JOIN LATERAL keeping_walk(b.match_id, b.innings) k WHERE k.what = 'keeps' AND k.balls > 0$q$;
  an_id constant text := $q$k.ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'$q$;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('fielding_credit', '9db841acbdec1c1f957f7e4af56b6de1',
     $q$ball_fielders_fit((b.payload -> 'fielders'::text), b.dismissal) AND $q$,
     $q$ball_fielders_fit((b.payload -> 'fielders'::text), b.dismissal) AND NOT (b.dismissal = 'stumped' AND f.ref = coalesce(b.bowler_id::text, b.payload ->> 'bowler', '')) AND $q$),
    ('player_fielding_act', '2927ef64bada23ee5331212f9b8e66ca',
     $q$SELECT ((b.payload ->> 'keeper'::text))::uuid AS uuid, b.match_id, b.innings, NULL::text, 'kept'::text FROM ball_event_career b WHERE ((b.kind = 'keeper'::text) AND (jsonb_typeof((b.payload -> 'keeper'::text)) = 'string'::text) AND ((b.payload ->> 'keeper'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text))$q$,
     $q$SELECT k.ref::uuid AS uuid, b.match_id, b.innings, NULL::text, 'kept'::text$q$ || kept || ' AND ' || an_id),
    ('player_keeping_career', '16f9ebde1520dd5cdbe5312005679c1a',
     $q$SELECT CASE WHEN (((b.payload ->> 'keeper'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND (jsonb_typeof((b.payload -> 'keeper'::text)) = 'string'::text)) THEN ((b.payload ->> 'keeper'::text))::uuid ELSE NULL::uuid END AS player_id, b.match_id, b.innings, true AS kept, NULL::text AS dismissal FROM ball_event_career b WHERE (b.kind = 'keeper'::text)$q$,
     $q$SELECT CASE WHEN $q$ || an_id || $q$ THEN k.ref::uuid END AS player_id, b.match_id, b.innings, true AS kept, NULL::text AS dismissal$q$ || kept)) v(name, was, a, b) LOOP
    -- A database restored from a dump writes an unnamed text column's own name out.
    v_def := replace(ball_log_norm(pg_get_viewdef(e.name::regclass)), '::text AS text', '::text');
    CONTINUE WHEN CASE e.name WHEN 'fielding_credit' THEN v_def ~ 'b\.payload ->> ''bowler''' ELSE v_def ~ 'keeping_walk' END;   -- a second paste
    IF md5(v_def) <> e.was THEN RAISE EXCEPTION 'db/259: % is not the view this file was written against (md5 %)', e.name, md5(v_def); END IF;
    IF (length(v_def) - length(replace(v_def, e.a, ''))) / length(e.a) <> 1 THEN RAISE EXCEPTION 'db/259: % does not say once: %', e.name, e.a; END IF;
    SELECT c.relacl::text, c.reloptions INTO v_acl, v_opt FROM pg_class c WHERE c.oid = e.name::regclass;
    EXECUTE format('CREATE OR REPLACE VIEW %I WITH (security_invoker = true) AS %s', e.name, replace(v_def, e.a, e.b));
    IF EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = e.name::regclass AND (c.relacl::text IS DISTINCT FROM v_acl OR c.reloptions IS DISTINCT FROM v_opt)) THEN
      RAISE EXCEPTION 'db/259: % lost its rights, or runs as its owner', e.name;
    END IF;
  END LOOP;
END $views$;

-- ── 3 · Who may call what ──────────────────────────────────────────
-- As keeper_at(): the application's, as its caller, over rows he may read.
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['keeping_walk(uuid,smallint,integer)'] LOOP
    FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
      CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r);
    END LOOP;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                WHERE p.oid = f::regprocedure AND (p.prosecdef OR a.grantee NOT IN (p.proowner, 'scrbrd_app'::regrole))) THEN
      RAISE EXCEPTION 'db/259: % runs as its owner, or somebody but the application may call it', f;
    END IF;
  END LOOP;
END $grants$;

-- ── 4 · Every match worked out again ───────────────────────────────
SELECT career_keep_all() AS matches_kept;

DO $moved$
DECLARE n integer; t integer;
BEGIN
  SELECT count(DISTINCT d.match_id) INTO n FROM (
    (SELECT to_jsonb(b) - 'last_at' AS j, b.match_id FROM _db259_before b EXCEPT ALL
     SELECT to_jsonb(k) - 'last_at', k.match_id FROM career_kept k WHERE k.match_id IN (SELECT match_id FROM _db259_before))
    UNION ALL
    (SELECT to_jsonb(k) - 'last_at', k.match_id FROM career_kept k WHERE k.match_id IN (SELECT match_id FROM _db259_before) EXCEPT ALL
     SELECT to_jsonb(b) - 'last_at', b.match_id FROM _db259_before b)) d;
  SELECT count(DISTINCT match_id) INTO t FROM _db259_before;
  RAISE NOTICE 'db/259: % of % kept matches read differently now', n, t;
END $moved$;
DROP TABLE _db259_before;

RESET lock_timeout;
