-- ══════════════════════════════════════════════════════════════════
--  205 · A check book with no ball does not hold up a result
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Functions only: no table, column, policy, trigger, role or
-- capability changes, and no row is written, decided or deleted.
--
-- THE FAULT. A second scorer opens a check book (db/183). His pad sends the
-- innings opened, the batters and the bowler, each held as a 'check' row. He
-- never scores a ball. After the match every undecided row still counted, so the
-- result answered ball_held and the umpire was asked to settle two books, one of
-- them empty.
--
-- WHAT THIS CHANGES
--   + check_book_empty(match, keeper)  true only where that keeper holds check rows
--       for the match and EVERY one of them, on any phone, decided or not, is one
--       of: innings opened, batters, bowler, wicket-keeper, drinks. Those carry no
--       delivery and no figure.
--   + match_ball_held(match)           is anything held that a person must decide?
--       Any undecided row, as before, but for the rows of an empty check book.
--   ~ result_confirm_blocker(match)    db/114's, asking match_ball_held()
--   ~ results_to_confirm()             db/185's, asking match_ball_held(): the same
--       question, so the list and the confirmation cannot part. Still one fold a match.
--
-- THIS IS THE OFFICIAL RESULT: IN DOUBT, IT IS HELD. A ball, an undo, a penalty, a
-- batter retired, an innings closed or known by its figures, the overs or the
-- target revised, play stopped, a bowler suspended, a kind not known here, a row
-- with no kind: any one of them in the book, and all of it holds the result as it
-- did. A book whose ball was decided is not empty. A 'late' row is no check book:
-- it always holds. Should a ball arrive before the result is confirmed, the book
-- stops being empty and holds it again.
--
-- THE RECORD KEEPS IT ALL. The rows stay, undecided, and scoring_audit keeps that
-- the book was opened, by whom and when.
--
-- WHO MAY CALL WHAT. match_ball_held() and result_confirm_blocker() are the
-- owner's: only other functions ask them. check_book_empty() runs as its caller,
-- under his own row-level security, so it tells him about no row he may not read;
-- scrbrd_app may call it, and GET /api/matches/:id/second-account does, to leave an
-- empty book off the settling screen. results_to_confirm() stays the application's.
--
-- TO PASTE: after db/204, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). It takes no lock on any table. Safe to
-- paste twice: the second run changes nothing. SCHEMA FIRST:
-- services/api/expected-migrations.json lists 205. Pasting db/114 or db/185 again
-- afterwards undoes its part: paste this file after them. Its proof is db/99 §184.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
-- Each body this file replaces must be the earlier file's, or this one's own.
CREATE OR REPLACE FUNCTION pg_temp._v205_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;

DROP TABLE IF EXISTS pg_temp._v205_bodies;
CREATE TEMP TABLE _v205_bodies (fn text PRIMARY KEY, was text, mine text, file text);
INSERT INTO _v205_bodies VALUES
  ('result_confirm_blocker(uuid)', 'cff3e48f3d7ff9e9ee00b8c21d550ee4', '9de3fe2d8bd06fcb8483cf4cd306fdd8', 'db/114'),
  ('results_to_confirm()',         'ec44fe8b98148fef6982795988b99b55', 'c210b4b6da5980ff1b561a6c32e58ccc', 'db/185');

DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regprocedure('check_book_decider(uuid,text)') IS NULL OR to_regprocedure('match_result_compute(uuid)') IS NULL
     OR to_regprocedure('match_seals_stand(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                     AND table_name = 'ball_event_quarantine' AND column_name = 'kind') THEN
    RAISE EXCEPTION 'db/205 needs db/185, db/183 and db/114: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event_quarantine'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/205: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR r IN SELECT * FROM pg_temp._v205_bodies LOOP
    h := pg_temp._v205_fold(r.fn);
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/205: % is neither %''s body nor this file''s own (md5 of its folded source %); read what changed it before pasting', r.fn, r.file, h;
    END IF;
  END LOOP;
END $guard$;


-- ── 1 · A check book with no ball in it ────────────────────────────
-- The kinds are named, never "everything but a ball": one added later holds the
-- result until somebody decides otherwise here. As the caller, not a definer.
CREATE OR REPLACE FUNCTION check_book_empty(p_match uuid, p_keeper uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM ball_event_quarantine q
                  WHERE q.match_id = p_match AND q.scorer_user_id = p_keeper AND q.kind = 'check')
     AND NOT EXISTS (SELECT 1 FROM ball_event_quarantine q
                      WHERE q.match_id = p_match AND q.scorer_user_id = p_keeper AND q.kind = 'check'
                        AND coalesce(q.body->'payload'->>'kind', '') NOT IN ('innings_start', 'batters', 'bowler', 'keeper', 'drinks'))
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION check_book_empty(uuid, uuid) IS
  'db/205: every check row this keeper holds for the match only opens the book (innings, batters, bowler, keeper, drinks); false in any doubt.';

CREATE OR REPLACE FUNCTION match_ball_held(p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM ball_event_quarantine q
                  WHERE q.match_id = p_match AND q.resolved_at IS NULL
                    AND NOT (q.kind = 'check' AND check_book_empty(q.match_id, q.scorer_user_id)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION match_ball_held(uuid) IS
  'db/205: is a ball held for a decision? The one question result_confirm_blocker() and results_to_confirm() ask.';


-- ── 2 · The two places that ask ────────────────────────────────────
-- One line each; everything else as db/114 and db/185 left it.
DO $askers$
DECLARE r record; v text; k text; w text;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('result_confirm_blocker(uuid)', 'IF', 'p_match'), ('results_to_confirm()', 'ELSIF', 'x.id')) AS t(fn, word, m) LOOP
    v := pg_get_functiondef(r.fn::regprocedure);
    k := format('%s EXISTS (SELECT 1 FROM ball_event_quarantine q WHERE q.match_id = %s AND q.resolved_at IS NULL) THEN', r.word, r.m);
    w := format('%s match_ball_held(%s) THEN', r.word, r.m);
    IF position(w IN v) > 0 THEN CONTINUE; END IF;
    IF (length(v) - length(replace(v, k, ''))) / length(k) <> 1 THEN
      RAISE EXCEPTION 'db/205: % does not ask once whether a ball is held, as db/114 and db/185 wrote it', r.fn;
    END IF;
    EXECUTE replace(v, k, w);
  END LOOP;
END $askers$;


-- ── 3 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['check_book_empty(uuid,uuid)', 'match_ball_held(uuid)', 'result_confirm_blocker(uuid)', 'results_to_confirm()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    EXECUTE format(CASE WHEN f IN ('check_book_empty(uuid,uuid)', 'results_to_confirm()') THEN 'GRANT EXECUTE ON FUNCTION %s TO scrbrd_app'
                        ELSE 'REVOKE ALL ON FUNCTION %s FROM scrbrd_app' END, f);
  END LOOP;
END $grants$;


-- ── 4 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE r record; f text;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v205_bodies LOOP
    IF pg_temp._v205_fold(r.fn) IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/205: % is not this file''s body after the paste (%)', r.fn, pg_temp._v205_fold(r.fn);
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['check_book_empty(uuid,uuid)', 'match_ball_held(uuid)', 'result_confirm_blocker(uuid)', 'results_to_confirm()'] LOOP
    IF NOT (SELECT prosecdef = (f <> 'check_book_empty(uuid,uuid)') AND provolatile = 's'
                   AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/205: % does not run as it should, stable and with its search_path pinned', f;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                 LEFT JOIN pg_roles g ON g.oid = x.grantee
                WHERE p.oid = f::regprocedure AND (x.grantee = 0 OR g.rolname IN ('anon', 'authenticated', 'service_role'))) THEN
      RAISE EXCEPTION 'db/205: % is executable by PUBLIC or a managed host''s API role', f;
    END IF;
    IF has_function_privilege('scrbrd_app', f, 'EXECUTE') IS DISTINCT FROM (f IN ('check_book_empty(uuid,uuid)', 'results_to_confirm()')) THEN
      RAISE EXCEPTION 'db/205: the application''s right to call % is not what it should be', f;
    END IF;
  END LOOP;
END $check$;

DROP TABLE pg_temp._v205_bodies;
RESET lock_timeout;
