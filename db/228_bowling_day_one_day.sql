-- ══════════════════════════════════════════════════════════════════
--  228 · The bowling watch reads one day
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 25 Dec 2026: gaps are finished before the pilot.
--
-- WHY. bowling_breach_watch() runs on every ball. To count a bowler's overs of
-- the day it asked bowler_over for his overs on that date, and the view numbers
-- the overs of every match before it can answer: a season's logs read for one
-- day's count, on every ball of every match, and slower with every match scored.
--
-- WHAT THIS CHANGES
--   ~ bowling_breach_watch()   the day's count asks only for the matches of that
--                              day with a ball of his in the log. The spell, the
--                              words and a breach taken back are not touched.
--                              And a boy on no side who passes his limit: a side's
--                              notice can't be written with no side on it, so his
--                              ball was refused. It goes to the side he bowls for.
-- The answer is the same: an over is his only through a ball that names him, so
-- a match with none can add none. §2 checks that on the database it is pasted into.
-- No table, index, policy, trigger, role or capability changes, and no row is written.
--
-- TO PASTE: after db/227, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). Safe to paste twice. Its proof is db/99 §208.

SET lock_timeout = '10s';

-- The body without its comments: the live one and the repository's differ in those alone.
CREATE OR REPLACE FUNCTION pg_temp._v228_fold() RETURNS text AS $$
  SELECT md5(btrim(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g')))
    FROM pg_proc p WHERE p.oid = to_regprocedure('bowling_breach_watch()')
$$ LANGUAGE sql STABLE;

-- ── 1 · The day's count ────────────────────────────────────────────
DO $body$
DECLARE
  h text := pg_temp._v228_fold();
  v_def text; v_n integer;
  c_was CONSTANT text := $was$FROM match m WHERE m.id = NEW.match_id)
   GROUP BY o.bowled_on;$was$;
  c_now CONSTANT text := $now$FROM match m WHERE m.id = NEW.match_id)
     -- db/228: only that day's matches with a ball of his in them. Without this the
     -- view numbers the overs of every match there is before it can answer.
     AND o.match_id = ANY (ARRAY(
           SELECT b.match_id
             FROM ball_event b JOIN match x ON x.id = b.match_id
            WHERE b.bowler_id = NEW.bowler_id AND b.kind IN ('ball', 'over_call')
              AND (x.starts_at AT TIME ZONE 'Africa/Johannesburg')::date
                  = (SELECT (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date FROM match m WHERE m.id = NEW.match_id)
            GROUP BY b.match_id))
   GROUP BY o.bowled_on;$now$;
  -- Whose notice it is, and to whom.
  c_him CONSTANT text := $was$  IF NOT FOUND THEN RETURN NEW; END IF;
$was$;
  c_side CONSTANT text := $now$  IF NOT FOUND THEN RETURN NEW; END IF;
  -- db/228: his side; for a boy on none, the side he is bowling for, whose coach can take him off. A notice with
  -- no side at all is the school's: it never refuses the ball.
  v_side := coalesce(p.team_code, (SELECT CASE WHEN m.school_id = p.school_id THEN m.team_code ELSE m.away_team_code END FROM match m WHERE m.id = NEW.match_id));
$now$;
  c_to CONSTANT text := $was$VALUES (p.school_id, p.team_code, 'team', 'welfare', 'high',$was$;
  c_told CONSTANT text := $now$VALUES (p.school_id, v_side, CASE WHEN v_side IS NULL THEN 'school' ELSE 'team' END, 'welfare', 'high',$now$;
  c_vars CONSTANT text := 'v_id uuid; v_words text;';
BEGIN
  IF to_regprocedure('toss_taken_back(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/228 needs db/227: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/228: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF h = 'b5800416aa5b70c83732aeb6a772ad90' THEN RETURN; END IF;
  IF h IS DISTINCT FROM '568818646550ecacb9b19251d75a0b94' THEN
    RAISE EXCEPTION 'db/228: bowling_breach_watch() is neither db/223''s nor this file''s (%); read what changed it before pasting', h;
  END IF;
  v_def := replace(pg_get_functiondef('bowling_breach_watch()'::regprocedure), E'\r', '');
  v_n := (length(v_def) - length(replace(v_def, c_was, ''))) / length(c_was);
  IF v_n <> 1 THEN RAISE EXCEPTION 'db/228: the day''s count is in bowling_breach_watch() % times, not once', v_n; END IF;
  IF (length(v_def) - length(replace(v_def, c_him, ''))) <> length(c_him) OR (length(v_def) - length(replace(v_def, c_to, ''))) <> 2 * length(c_to)
     OR (length(v_def) - length(replace(v_def, c_vars, ''))) <> length(c_vars) THEN
    RAISE EXCEPTION 'db/228: whom bowling_breach_watch() tells is not where db/223 left it';
  END IF;
  EXECUTE replace(replace(replace(replace(v_def, c_was, c_now), c_him, c_side), c_to, c_told), c_vars, c_vars || ' v_side text;');
END $body$;

-- ── 2 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE v_n integer;
BEGIN
  IF pg_temp._v228_fold() IS DISTINCT FROM 'b5800416aa5b70c83732aeb6a772ad90' THEN
    RAISE EXCEPTION 'db/228: bowling_breach_watch() is not this file''s body after the paste (%)', pg_temp._v228_fold();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'bowling_breach_watch()'::regprocedure AND p.prosecdef
                    AND 'search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig)) THEN
    RAISE EXCEPTION 'db/228: bowling_breach_watch() is no longer a SECURITY DEFINER with a pinned search_path';
  END IF;
  SELECT count(*) INTO v_n FROM bowler_over o
   WHERE NOT EXISTS (SELECT 1 FROM ball_event b
                      WHERE b.bowler_id = o.bowler_id AND b.match_id = o.match_id AND b.kind IN ('ball', 'over_call'));
  IF v_n <> 0 THEN RAISE EXCEPTION 'db/228: % overs belong to a bowler no ball of that match names', v_n; END IF;
END $check$;

RESET lock_timeout;
