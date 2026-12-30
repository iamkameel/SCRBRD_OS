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
--   keeper_spells(match, innings)   who had the gloves, and from which row to
--                                   which: read by all that follows
--   keepers_of(match, innings)      who had the gloves for a ball of it
--   bowler_on(match, innings, seq)  who was on to bowl when that row was written
--   keeper_at()                     reads keeper_spells(); its name is as it was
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
-- It works out every match again, about a twentieth of a second each. No table,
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
-- Has the over that was being bowled at row p_from gone on to row p_at? The
-- umpire's word ends an over, and so does its sixth ball (db/218).
CREATE OR REPLACE FUNCTION bowler_still_on(p_match uuid, p_innings smallint, p_from integer, p_at integer) RETURNS boolean AS $$
  SELECT NOT EXISTS (SELECT 1 FROM ball_event_live c
                      WHERE c.match_id = p_match AND c.innings = p_innings AND c.seq >= p_from AND c.seq < p_at
                        AND ((c.kind = 'over_call' AND c.payload->>'call' = 'over')
                             OR (c.kind = 'ball' AND c.payload->>'overCall' = 'over')
                             OR (c.kind = 'ball' AND NOT ball_counts_in_over(c.ball_type, c.payload) AND ball_is_fair(c.ball_type, c.payload))))
     AND balls_since_the_umpires_word(p_match, p_innings, p_at) / 6 = balls_since_the_umpires_word(p_match, p_innings, p_from) / 6
$$ LANGUAGE sql STABLE PARALLEL SAFE;

-- inn.bowler as the fold has it at that row: the last one named, while his over
-- is on. With the umpire's one more ball the bowler of the over just closed is on again.
CREATE OR REPLACE FUNCTION bowler_on(p_match uuid, p_innings smallint, p_seq integer) RETURNS text AS $$
  SELECT CASE WHEN o.ref IS NOT NULL AND bowler_still_on(p_match, p_innings, o.since, p_seq) THEN o.ref END
    FROM (SELECT coalesce(n.bowler_id::text, n.payload->>'bowler') AS ref,
                 coalesce((SELECT max(a.seq + (a.kind = 'ball')::integer) FROM ball_event_live a
                            WHERE a.match_id = p_match AND a.innings = p_innings AND a.seq > n.seq AND a.seq < p_seq
                              AND ((a.kind = 'over_call' AND a.payload->>'call' = 'one_more') OR (a.kind = 'ball' AND a.payload->>'overCall' = 'one_more'))), n.seq) AS since
            FROM ball_event_live n
           WHERE n.match_id = p_match AND n.innings = p_innings AND n.kind = 'bowler' AND n.seq < p_seq
           ORDER BY n.seq DESC LIMIT 1) o
$$ LANGUAGE sql STABLE PARALLEL SAFE;

-- One row for each time somebody took the gloves: `ref`, from the row after
-- `seq` up to `until` (null: he has them still). A row at `until` is the one
-- that took them from him: another keeper, or himself named to bowl.
CREATE OR REPLACE FUNCTION keeper_spells(p_match uuid, p_innings smallint)
RETURNS TABLE (seq integer, until integer, ref text) AS $$
  WITH r AS MATERIALIZED (
    SELECT b.seq, b.kind,
           CASE b.kind WHEN 'keeper' THEN CASE WHEN jsonb_typeof(b.payload -> 'keeper') = 'string' AND b.payload ->> 'keeper' <> '' THEN b.payload ->> 'keeper' END
                       WHEN 'bowler' THEN coalesce(b.bowler_id::text, b.payload->>'bowler') END AS ref
      FROM ball_event_live b
     WHERE b.match_id = p_match AND b.innings = p_innings
       AND (b.kind IN ('keeper', 'bowler') OR (b.kind = 'over_call' AND b.payload->>'call' = 'one_more')
            OR (b.kind = 'ball' AND b.payload->>'overCall' = 'one_more'))
  ), on_to_bowl AS (
    SELECT r.seq, CASE r.kind WHEN 'bowler' THEN r.ref
                  ELSE (SELECT x.ref FROM r x WHERE x.kind = 'bowler' AND x.seq < r.seq ORDER BY x.seq DESC LIMIT 1) END AS ref
      FROM r WHERE r.kind <> 'keeper'
  ), taken AS (
    SELECT r.seq, r.ref FROM r
     WHERE r.kind = 'keeper'
       AND CASE WHEN r.ref = (SELECT o.ref FROM on_to_bowl o WHERE o.seq < r.seq ORDER BY o.seq DESC LIMIT 1)
                THEN bowler_on(p_match, p_innings, r.seq) IS DISTINCT FROM r.ref ELSE true END
  )
  SELECT s.seq, s.until, s.ref
    FROM (SELECT t.seq, t.ref,
                 least(lead(t.seq) OVER (ORDER BY t.seq), (SELECT min(o.seq) FROM on_to_bowl o WHERE o.ref = t.ref AND o.seq > t.seq)) AS until
            FROM taken t) s
   WHERE s.ref IS NOT NULL
$$ LANGUAGE sql STABLE PARALLEL SAFE ROWS 4;
COMMENT ON FUNCTION keeper_spells(uuid, smallint) IS
  'db/259: who kept wicket in an innings, from the row after `seq` up to `until`. Nobody keeps and bowls at once.';

-- Who kept in an innings: whoever had the gloves for a ball of it. Its own
-- statement (the SET keeps it so), an innings at a time: folded into a career
-- view it was planned over every ball there is, and compiled for longer than it ran.
CREATE OR REPLACE FUNCTION keepers_of(p_match uuid, p_innings smallint) RETURNS SETOF text AS $$
  SELECT DISTINCT k.ref FROM keeper_spells(p_match, p_innings) k
   WHERE EXISTS (SELECT 1 FROM ball_event_live g
                  WHERE g.match_id = p_match AND g.innings = p_innings AND g.kind = 'ball' AND g.seq > k.seq AND (k.until IS NULL OR g.seq <= k.until))
$$ LANGUAGE sql STABLE PARALLEL SAFE ROWS 2 SET jit = off;

-- ── 2 · What reads it, by exact replacement ────────────────────────
DO $edits$
DECLARE e record; v_src text; v_acl text; i integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('keeper_at(uuid,smallint,integer)', '2692cdee514f86be1873d9cd451d183c',
     ARRAY[$q$(SELECT CASE WHEN jsonb_typeof(b.payload -> 'keeper') = 'string' AND b.payload ->> 'keeper' <> ''
                      THEN b.payload ->> 'keeper' END AS ref,
                 b.seq
            FROM ball_event_live b
           WHERE b.match_id = p_match AND b.innings = p_innings AND b.kind = 'keeper' AND b.seq < p_seq
           ORDER BY b.seq DESC
           LIMIT 1) k
   WHERE k.ref IS NOT NULL$q$],
     ARRAY[$q$keeper_spells(p_match, p_innings) k
   WHERE k.seq < p_seq AND (k.until IS NULL OR p_seq <= k.until)$q$]),
    ('ball_event_stumped_by_keeper()', '2cb58435efccab7f3b3118796318096a',
     ARRAY[$q$  RETURN NEW;$q$],
     ARRAY[$q$  -- db/259: the bowler on, named as the keeper in his own over.
  IF NEW.kind = 'keeper' AND jsonb_typeof(NEW.payload -> 'keeper') = 'string'
     AND NEW.payload ->> 'keeper' = bowler_on(NEW.match_id, NEW.innings, NEW.seq) THEN
    RAISE EXCEPTION 'ball_event: the bowler on was named as the wicket-keeper (match %, key %) — nobody keeps and bowls at once',
      NEW.match_id, NEW.idempotency_key
      USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = 'ball_event', CONSTRAINT = 'ball_event_keeper_is_bowling';
  END IF;
  RETURN NEW;$q$]),
    ('career_fold(uuid)', '8d79d4beddeb81332816ebdf7eb8fc3d',
     ARRAY[$q$AND ball_fielders_fit(b.payload -> 'fielders', b.dismissal)
$q$, $q$      FROM b WHERE b.kind = 'keeper' AND jsonb_typeof(b.payload -> 'keeper') = 'string'
       AND b.payload ->> 'keeper' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'$q$,
       $q$SELECT b.innings, (b.payload ->> 'keeper')::uuid, NULL$q$],
     ARRAY[$q$AND ball_fielders_fit(b.payload -> 'fielders', b.dismissal)
       AND NOT (b.dismissal = 'stumped' AND f.ref = coalesce(b.bowler_id::text, b.payload ->> 'bowler', ''))   -- db/259
$q$, $q$      -- db/259: whoever had the gloves for a ball.
      FROM (SELECT DISTINCT g.innings FROM b g WHERE g.kind = 'keeper') i CROSS JOIN LATERAL keepers_of(p_match, i.innings) k(ref)
     WHERE k.ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'$q$,
       $q$SELECT i.innings, k.ref::uuid, NULL$q$])) v(fn, was, a, b) LOOP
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
  kept constant text := $q$ FROM (SELECT DISTINCT g.match_id, g.innings FROM ball_event_career g WHERE g.kind = 'keeper') b CROSS JOIN LATERAL keepers_of(b.match_id, b.innings) k(ref)$q$;
  an_id constant text := $q$k.ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'$q$;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('fielding_credit', '9db841acbdec1c1f957f7e4af56b6de1',
     $q$ball_fielders_fit((b.payload -> 'fielders'::text), b.dismissal) AND $q$,
     $q$ball_fielders_fit((b.payload -> 'fielders'::text), b.dismissal) AND NOT (b.dismissal = 'stumped' AND f.ref = coalesce(b.bowler_id::text, b.payload ->> 'bowler', '')) AND $q$),
    ('player_fielding_act', '2927ef64bada23ee5331212f9b8e66ca',
     $q$SELECT ((b.payload ->> 'keeper'::text))::uuid AS uuid, b.match_id, b.innings, NULL::text, 'kept'::text FROM ball_event_career b WHERE ((b.kind = 'keeper'::text) AND (jsonb_typeof((b.payload -> 'keeper'::text)) = 'string'::text) AND ((b.payload ->> 'keeper'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text))$q$,
     $q$SELECT k.ref::uuid AS uuid, b.match_id, b.innings, NULL::text, 'kept'::text$q$ || kept || ' WHERE ' || an_id),
    ('player_keeping_career', '16f9ebde1520dd5cdbe5312005679c1a',
     $q$SELECT CASE WHEN (((b.payload ->> 'keeper'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND (jsonb_typeof((b.payload -> 'keeper'::text)) = 'string'::text)) THEN ((b.payload ->> 'keeper'::text))::uuid ELSE NULL::uuid END AS player_id, b.match_id, b.innings, true AS kept, NULL::text AS dismissal FROM ball_event_career b WHERE (b.kind = 'keeper'::text)$q$,
     $q$SELECT CASE WHEN $q$ || an_id || $q$ THEN k.ref::uuid END AS player_id, b.match_id, b.innings, true AS kept, NULL::text AS dismissal$q$ || kept)) v(name, was, a, b) LOOP
    -- A database restored from a dump writes an unnamed text column's own name out.
    v_def := replace(ball_log_norm(pg_get_viewdef(e.name::regclass)), '::text AS text', '::text');
    CONTINUE WHEN CASE e.name WHEN 'fielding_credit' THEN v_def ~ 'b\.payload ->> ''bowler''' ELSE v_def ~ 'keepers_of' END;   -- a second paste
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
  FOREACH f IN ARRAY ARRAY['bowler_still_on(uuid,smallint,integer,integer)', 'bowler_on(uuid,smallint,integer)', 'keeper_spells(uuid,smallint)', 'keepers_of(uuid,smallint)'] LOOP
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
