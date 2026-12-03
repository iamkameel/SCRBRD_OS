-- ══════════════════════════════════════════════════════════════════
--  184 · A fixture's playing conditions follow the fixture to both
--        schools
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. A bug fix, found on the demo site on 3 Dec 2026. Nothing new
-- is decided here: it applies db/97's rule (AV-D1, docs/design/
-- SCRBRD-136-137_away_visibility.md), already decided, that whoever may read
-- a fixture may read it from either school. Its proof is db/99 §159.
--
-- THE BUG. GET /api/matches/:id/playing-conditions
-- (services/api/write/playing-conditions-api.mjs) asks
-- match_playing_conditions() (db/61), a SECURITY DEFINER that answered only
-- a caller holding fixture.read at the HOST school and side. match_read
-- (db/09, db/106) admits either school's fixture.read holders, and db/97 made
-- the ball log follow it; the conditions did not. So the visiting school's
-- people saw the fixture on their lists and its log, and were answered
-- not_permitted for its conditions: on the demo, Westville's 1XI coach for
-- Kearsney v Westville, and Kearsney's director of sport for three Westville
-- home fixtures ("Couldn't load the playing conditions").
--
-- WHAT CHANGES. Three definers, each re-created with the same signature,
-- body, attributes and grants; in each only the visibility line changes,
-- from the host alone to host OR away, as db/97 writes it:
--
--   host  app_can('fixture.read', m.school_id, m.team_code, NULL, m.id)
--         -- the line as it was, word for word
--   away  m.away_school_id IS NOT NULL
--         AND app_can('fixture.read', m.away_school_id, m.away_team_code, NULL, m.id)
--
--   match_playing_conditions(uuid)  (db/61 §9) the route above; also the
--       pad's fold context, the rain and par reads (rain-api.mjs) and the
--       scoring session's hash.
--   match_fold_context(uuid)  (db/54) the start and format the server folds
--       a match by. matchFoldContext() (services/api/write/events-api.mjs)
--       asks it first and stops at no row before it asks for the conditions,
--       so a visiting reader of the log (db/97) was folded with neither the
--       fixture's date and format nor its conditions. Same line, same bug.
--   match_conditions_resolve(uuid)  (db/61 §7) the resolved document, the
--       preview half of match_playing_conditions(); no route calls it today.
--       Same line, kept in step so the two never answer different readers.
--
-- Nothing a visitor reads here is new to him: the fixture's start and format
-- are on the match row he already reads, and the conditions are the
-- competition's (or the fixture's) rules of play, which hold no child's data.
-- Nothing else moves, and nothing here writes. The row policies on
-- match_conditions and match_condition_override (db/61 §5) still ask the
-- host alone: the API reads match_conditions only through these definers,
-- and the route's list of overrides, read under match_condition_override's
-- own policy, stays empty for a visitor (each override's value and reason
-- are in the document's sources, which he now reads). Widening a policy is a
-- change of its own, not this one.
--
-- WHO MAY CALL WHAT. Each function is SECURITY DEFINER with its search_path
-- pinned, executable by scrbrd_app alone (none to PUBLIC), as before. Each
-- answers a caller who may read the fixture at the host school and side, or
-- at the away school and side; anyone else gets no row, as before.
--
-- WHAT IT CHANGES ON A LIVE DATABASE: three functions replaced in place. No
-- table, row, policy or grant changes. Safe to run twice.
--
-- TO PASTE: after db/61 (the guard refuses without it), as the schema owner
-- (the file refuses any other role), in one transaction (the SQL Editor's
-- single run, or psql -1 -v ON_ERROR_STOP=1 -f). It takes no table lock. The
-- API needs nothing new to use it; services/api/expected-migrations.json
-- lists 184.
--
-- search_path pinned on every function (db/16).


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regprocedure('match_playing_conditions(uuid)') IS NULL OR to_regprocedure('match_conditions_resolve(uuid)') IS NULL
     OR to_regprocedure('match_conditions_compute(uuid)') IS NULL OR to_regclass('match_conditions') IS NULL THEN
    RAISE EXCEPTION 'db/184 needs db/61 (the playing conditions): paste 61 first';
  END IF;
  IF to_regprocedure('match_fold_context(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/184 needs db/54 (match_fold_context)';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p WHERE p.oid = 'match_playing_conditions(uuid)'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/184: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ── 1 · The playing conditions (db/61 §9), host or away ────────────
-- The frozen row when there is one; else the resolved preview, fixed =
-- false. `applies`: whether a fold of this match's log reads it — the row,
-- or a preview for a match with no event yet (so the pad folds its first
-- balls as the fix will). A match with events and no row is the "no
-- document" case: applies = false, today's rules (D4). For a caller who may
-- read the fixture, at either school (db/97's rule).
CREATE OR REPLACE FUNCTION match_playing_conditions(p_match uuid)
RETURNS TABLE (doc jsonb, sources jsonb, doc_hash text, fixed boolean, applies boolean,
               set_id uuid, set_version smallint, set_title text) AS $$
  SELECT coalesce(f.doc, r.doc), coalesce(f.sources, r.sources), coalesce(f.doc_hash, md5(r.doc::text)),
         f.match_id IS NOT NULL,
         f.match_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id),
         CASE WHEN f.match_id IS NOT NULL THEN f.set_id ELSE r.set_id END,
         CASE WHEN f.match_id IS NOT NULL THEN f.set_version ELSE r.set_version END,
         (SELECT s.title FROM condition_set s WHERE s.id = CASE WHEN f.match_id IS NOT NULL THEN f.set_id ELSE r.set_id END)
    FROM match m
    LEFT JOIN match_conditions f ON f.match_id = m.id
    LEFT JOIN LATERAL (SELECT * FROM match_conditions_compute(m.id) WHERE f.match_id IS NULL) r ON true
   WHERE m.id = p_match
     AND (app_can('fixture.read', m.school_id, m.team_code, NULL, m.id)
          OR (m.away_school_id IS NOT NULL
              AND app_can('fixture.read', m.away_school_id, m.away_team_code, NULL, m.id)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_playing_conditions(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_playing_conditions(uuid) TO scrbrd_app;


-- ── 2 · The resolved document (db/61 §7), host or away ─────────────
-- The resolved document, written nowhere, for a caller who may read the
-- fixture (fixture.read, as match_fold_context() asks), at either school.
CREATE OR REPLACE FUNCTION match_conditions_resolve(p_match uuid)
RETURNS TABLE (set_id uuid, set_version smallint, doc jsonb, sources jsonb, doc_hash text) AS $$
  SELECT c.set_id, c.set_version, c.doc, c.sources, md5(c.doc::text)
    FROM match m, LATERAL match_conditions_compute(m.id) c
   WHERE m.id = p_match
     AND (app_can('fixture.read', m.school_id, m.team_code, NULL, m.id)
          OR (m.away_school_id IS NOT NULL
              AND app_can('fixture.read', m.away_school_id, m.away_team_code, NULL, m.id)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_conditions_resolve(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_conditions_resolve(uuid) TO scrbrd_app;


-- ── 3 · How the server folds a match (db/54), host or away ─────────
-- For a caller who may read the fixture, at either school, its start and its
-- format; for anyone else, nothing.
CREATE OR REPLACE FUNCTION match_fold_context(p_match uuid)
RETURNS TABLE (starts_at timestamptz, format text) AS $$
  SELECT m.starts_at, m.format
    FROM match m
   WHERE m.id = p_match
     AND (app_can('fixture.read', m.school_id, m.team_code, NULL, m.id)
          OR (m.away_school_id IS NOT NULL
              AND app_can('fixture.read', m.away_school_id, m.away_team_code, NULL, m.id)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_fold_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_fold_context(uuid) TO scrbrd_app;


-- ── Refuse to commit a file that did not do what it says ───────────
DO $check$
DECLARE f text; src text;
BEGIN
  FOREACH f IN ARRAY ARRAY['match_playing_conditions(uuid)', 'match_conditions_resolve(uuid)', 'match_fold_context(uuid)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f::regprocedure AND p.prosecdef AND p.provolatile = 's'
                      AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/184: % is not a STABLE SECURITY DEFINER with a pinned search_path', f;
    END IF;
    IF NOT has_function_privilege('scrbrd_app', f::regprocedure, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) x
                   WHERE p.oid = f::regprocedure AND x.privilege_type = 'EXECUTE' AND x.grantee <> p.proowner
                     AND x.grantee <> (SELECT oid FROM pg_roles WHERE rolname = 'scrbrd_app')) THEN
      RAISE EXCEPTION 'db/184: % is executable by someone other than its owner and scrbrd_app', f;
    END IF;
    SELECT prosrc INTO src FROM pg_proc WHERE oid = f::regprocedure;
    IF position('app_can(''fixture.read'', m.school_id, m.team_code, NULL, m.id)' IN src) = 0
       OR position('m.away_school_id IS NOT NULL' IN src) = 0
       OR position('app_can(''fixture.read'', m.away_school_id, m.away_team_code, NULL, m.id)' IN src) = 0 THEN
      RAISE EXCEPTION 'db/184: % does not ask fixture.read at the host OR the away school', f;
    END IF;
  END LOOP;
END $check$;
