-- ══════════════════════════════════════════════════════════════════
--  246 · The public page is told a miss as a miss, and a ball hit for nought
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. The pad now records what he played and how the bat met it apart
-- (Kameel, 27 Dec 2026: "A player can miss the ball playing any type of shot").
-- Before, a miss or an edge WAS the shot ('missed', 'outside_edge'), and the public
-- line said "beaten" or "off the outside edge". A drive he missed would now read
-- "driven" in public, which did not happen.
--
-- The public log goes on saying what it said, and no more: how the bat met it stays
-- in the database (docs/policy/PUBLIC_DATA.md L7), and the shot handed over is the
-- one the page would have had before. One fact is new, `hit`, on a ball he hit and
-- took no run from: the over shows it as 0, not a dot, on every scoreboard.
--
--   ~ public_match_log()   'shot' by how the bat met it; 'hit' beside it
--
-- Who may read the log, which matches and which rows: not touched. Nothing is
-- written when this is pasted.
--
-- TO PASTE: after db/224 and db/218, as the schema owner, as ONE TRANSACTION, all of
-- it or none: psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor with the whole file
-- in one run. BEFORE the API that lists it. Safe to paste twice. After it, db/59,
-- db/63, db/71, db/73, db/78, db/121, db/218 and db/224 are not to be pasted again.
-- Its proof is db/99 §225.

SET lock_timeout = '10s';

DO $words$
DECLARE
  f constant regprocedure := to_regprocedure('public_match_log(uuid,integer)');
  was constant text := $a$'shot',           CASE WHEN b.kind = 'ball' THEN coalesce(b.payload -> 'shot', to_jsonb(b.shot)) END,$a$;
  v text;
BEGIN
  IF f IS NULL THEN RAISE EXCEPTION 'db/246: paste db/224 first'; END IF;
  v := pg_get_functiondef(f);
  IF strpos(v, '''hit'',') > 0 THEN RETURN; END IF;   -- pasted already
  IF length(v) - length(replace(v, was, '')) <> length(was) OR strpos(v, '''replacement'',') = 0 THEN
    RAISE EXCEPTION 'db/246: public_match_log() is not as db/224 left it; read what changed it before pasting';
  END IF;
  EXECUTE replace(v, was, $b$'shot',           CASE WHEN b.kind = 'ball' THEN
                             -- db/246: a miss, an edge or the body is the word it always was; never the stroke he missed it with
                             CASE coalesce(b.payload ->> 'contact', b.contact)
                               WHEN 'beat' THEN '"missed"'::jsonb
                               WHEN 'body' THEN '"hit_body"'::jsonb
                               WHEN 'outside_edge' THEN '"outside_edge"'::jsonb
                               WHEN 'inside_edge' THEN '"inside_edge"'::jsonb
                               WHEN 'top_edge' THEN '"top_edge"'::jsonb
                               ELSE coalesce(b.payload -> 'shot', to_jsonb(b.shot)) END END,
           -- db/246: he hit it and took no run (packages/scoring hitForNone())
           'hit',            CASE WHEN b.kind = 'ball' AND b.ball_type = 'run' AND coalesce(b.value, 0) = 0 AND (
                                    coalesce(b.payload ->> 'contact', b.contact) IN ('middle', 'outside_edge', 'inside_edge', 'top_edge')
                                    OR (coalesce(b.payload ->> 'contact', b.contact) IS NULL
                                        AND coalesce(b.payload ->> 'placementNull', b.placement_null) = 'not_applicable'
                                        AND coalesce(b.payload ->> 'captureProfile', b.capture_profile) = 'quick')) THEN true END,$b$);
END $words$;

DO $after$
DECLARE v text;
BEGIN
  SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'), ', ') INTO v
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = 'public_match_log(uuid,integer)'::regprocedure AND a.grantee <> p.proowner AND a.grantee::regrole::text <> 'scrbrd_app';
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/246: public_match_log() may be called by %', v; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public_match_log(uuid,integer)'::regprocedure AND p.prosecdef AND p.provolatile = 's'
                    AND strpos(p.prosrc, '''hit'',') > 0 AND strpos(p.prosrc, 'public_fixture_served(b.match_id)') > 0
                    AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}'))) THEN
    RAISE EXCEPTION 'db/246: public_match_log() does not run as it should';
  END IF;
END $after$;

RESET lock_timeout;
