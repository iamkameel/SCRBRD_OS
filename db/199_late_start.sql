-- ══════════════════════════════════════════════════════════════════
--  199 · A late-starting match stays today's for six hours
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel's decision of 17 Dec 2026: a scheduled match stays
-- "today's" for 6 hours after its start time. Its proof is db/99 §178. It
-- applies after db/198, and edits in place db/183's check_book_may() and
-- scoring_sides() and db/159's public_live_fixtures().
--
-- THE BUG (found overnight, 16-17 Dec, on a faked clock). With the away
-- school's check book switched on, a fixture that has not started by
-- midnight in South Africa became yesterday's: check_book_may() answered
-- nothing and scoring_sides() refused it (match_not_today), so the pen's pad
-- could toss but not score, the away pen (scoring_away_pen_may(), which asks
-- check_book_may()) could not be taken, and the public page kept saying "No
-- live score". Apart from that, public_live_fixtures() dropped a LIVE match
-- that began before midnight from the public live list.
--
--   ~ check_book_may()       a scheduled fixture is also today's while its
--                            start has come and is less than six hours ago
--                            (starts_at <= now() < starts_at + 6 hours).
--   ~ scoring_sides()        the same, in its own day test.
--   ~ public_live_fixtures() lists a fixture whose start is today (the school's
--                            day, sa_today(), as before); or that is live, for
--                            36 hours from its start (db/183's F8 rule for the
--                            check book, reused); or that is scheduled and
--                            started less than six hours ago.
--   scoring_away_pen_may() is not edited: it asks check_book_may(), and so
--   takes the six hours from it.
--
-- WHAT DOES NOT CHANGE. Every other condition of each body: a finished or
-- called-off match is nobody's; a live one is the book's for 36 hours from
-- its start; a postponed one is today's only on its day; a fixture with no
-- start is read as before. No policy, no table, no grant, no capability. The
-- three bodies keep their settings, rights and SECURITY DEFINER (checked
-- after the edit). None of them asks a pad capability by name.
--
-- TO PASTE: after db/198 (the guard refuses without db/183 and db/159), as
-- the schema owner, as one run (psql -1 -v ON_ERROR_STOP=1 -f, or the SQL
-- Editor's single run). Each lock is brief; a paste that waits longer than
-- ten seconds stops with lock_timeout, changes nothing, and is run again.
-- Safe at any time. Safe to paste twice: the second run changes nothing.
-- SCHEMA FIRST: services/api/expected-migrations.json lists 199.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('match') IS NULL
     OR to_regprocedure('sa_today()') IS NULL
     OR to_regprocedure('check_book_may(uuid)') IS NULL
     OR to_regprocedure('scoring_sides(uuid)') IS NULL
     OR to_regprocedure('public_live_fixtures()') IS NULL
     OR to_regprocedure('scoring_away_pen_may(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/199 needs db/08, db/159, db/183 and db/195: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'match'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/199: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  The three bodies, edited in place
-- ══════════════════════════════════════════════════════════════════
-- Each body is re-emitted from the catalog with its edit (its anchor must
-- stand exactly once), md5-guarded: the body db/183 or db/159 left, or this
-- file's own (a second paste). Settings, rights and SECURITY DEFINER are
-- checked unchanged after.
DROP TABLE IF EXISTS _db199_edits;
CREATE TEMP TABLE _db199_edits (n int, fn text, was_md5 text, mine_md5 text, a text, a2 text);
INSERT INTO _db199_edits (n, fn, was_md5, mine_md5, a, a2) VALUES
(1, 'check_book_may(uuid)', '52c83d0177083e775cde0c4c71d88815', '369de9caa92a8fb1e90ba339ccda6960',
$e$    WHEN m.status <> 'live' AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date <> sa_today() THEN NULL
$e$,
$e$    -- db/199 (Kameel, 17 Dec 2026): a scheduled fixture is today's for six
    -- hours after its start, across midnight.
    WHEN m.status <> 'live' AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date <> sa_today()
         AND NOT (m.status = 'scheduled' AND m.starts_at <= now() AND m.starts_at > now() - interval '6 hours') THEN NULL
$e$),
(2, 'scoring_sides(uuid)', '1bd7c431ec0435b5394f638960ae19e6', '16197f5ae979d4edac82d314879c3e15',
$e$     OR (m.status <> 'live' AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date <> sa_today()) THEN
$e$,
$e$     -- db/199 (Kameel, 17 Dec 2026): a scheduled fixture is today's for six
     -- hours after its start, across midnight.
     OR (m.status <> 'live' AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date <> sa_today()
         AND NOT (m.status = 'scheduled' AND m.starts_at <= now() AND m.starts_at > now() - interval '6 hours')) THEN
$e$),
(3, 'public_live_fixtures()', '9a3bad6bbad2e32518b9cec695b54a8c', '859ebedf11bae44fbf486429811dcbe2',
$e$       AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date = sa_today()
$e$,
$e$       AND ((m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date = sa_today()
            -- db/199 (Kameel, 17 Dec 2026): a live match stays listed while it
            -- is live, for 36 hours from its start (db/183's F8 rule); a
            -- scheduled fixture is today's for six hours after its start.
            OR (m.status = 'live' AND m.starts_at >= now() - interval '36 hours')
            OR (m.status = 'scheduled' AND m.starts_at <= now() AND m.starts_at > now() - interval '6 hours'))
$e$);

DO $edits$
DECLARE e record; v_src text; v_cfg text; v_acl text; v_def text;
BEGIN
  FOR e IN SELECT * FROM _db199_edits ORDER BY n LOOP
    v_src := (SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure);
    CONTINUE WHEN md5(v_src) = e.mine_md5;   -- a second paste
    IF md5(v_src) IS DISTINCT FROM e.was_md5 THEN
      RAISE EXCEPTION 'db/199: % is neither the body db/198 left nor this file''s (md5 %); factor the version now in place and move its hash', e.fn, md5(v_src);
    END IF;
    IF (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a) <> 1 THEN
      RAISE EXCEPTION 'db/199: % does not hold its anchor once', e.fn;
    END IF;
    SELECT array_to_string(p.proconfig, ','), p.proacl::text INTO v_cfg, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    v_def := replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.a2);
    EXECUTE v_def;
    IF md5((SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure)) IS DISTINCT FROM e.mine_md5
       OR (SELECT array_to_string(p.proconfig, ',') FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_cfg
       OR (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl
       OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = e.fn::regprocedure) THEN
      RAISE EXCEPTION 'db/199: % is not this file''s body (md5 %), or lost its settings, rights or definer',
        e.fn, md5((SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure));
    END IF;
  END LOOP;
END $edits$;
DROP TABLE _db199_edits;


-- ── 1 · The file's own check ───────────────────────────────────────
-- The three bodies are this file's, and the away pen's door is still the one
-- db/195 left (it takes the six hours from check_book_may()).
DO $check$
DECLARE f text;
BEGIN
  IF md5((SELECT prosrc FROM pg_proc WHERE oid = 'check_book_may(uuid)'::regprocedure)) IS DISTINCT FROM '369de9caa92a8fb1e90ba339ccda6960'
     OR md5((SELECT prosrc FROM pg_proc WHERE oid = 'scoring_sides(uuid)'::regprocedure)) IS DISTINCT FROM '16197f5ae979d4edac82d314879c3e15'
     OR md5((SELECT prosrc FROM pg_proc WHERE oid = 'public_live_fixtures()'::regprocedure)) IS DISTINCT FROM '859ebedf11bae44fbf486429811dcbe2' THEN
    RAISE EXCEPTION 'db/199: a body is not this file''s';
  END IF;
  IF md5((SELECT prosrc FROM pg_proc WHERE oid = 'scoring_away_pen_may(uuid)'::regprocedure)) IS DISTINCT FROM '179e8c7b156f418c0d6c4160d7c80b5c'
     OR position('check_book_may(m.id)' IN (SELECT prosrc FROM pg_proc WHERE oid = 'scoring_away_pen_may(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/199: scoring_away_pen_may() is not db/195''s body, which asks check_book_may()';
  END IF;
  FOREACH f IN ARRAY ARRAY['check_book_may(uuid)', 'scoring_sides(uuid)', 'public_live_fixtures()'] LOOP
    IF NOT (SELECT p.prosecdef AND p.proconfig IS NOT NULL FROM pg_proc p WHERE p.oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/199: % is not a definer with its search_path pinned', f;
    END IF;
  END LOOP;
END $check$;

RESET lock_timeout;
