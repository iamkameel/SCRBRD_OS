-- ══════════════════════════════════════════════════════════════════
--  245 · A first-aider's screen stays open past midnight with the match
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. db/239 opens a first-aider's screen from two hours before a match
-- to two hours after it, and shuts a day of declaration cricket at midnight. It
-- shut every match at midnight: a T20 from 21:11 is planned to end at 00:11, and
-- the first-aider's screen, with the hurt boys' names and the parents' numbers,
-- closed at 00:00 with the match still on. A match planned to end at midnight
-- exactly (a T20 from 21:00, a 50-over match from 17:00) lost the two hours after it.
--
-- Midnight is now the end only where the match is played by whole days: where its
-- end is the same whatever hour it starts (fixture_ends_at(), db/133). A
-- limited-overs match keeps its two hours, whatever side of midnight they fall.
-- A declaration day still shuts at midnight, and nothing of it is open overnight.
--
--   ~ first_aid_hours()   when a day's hours end; when they open is not touched
--
-- Everybody who asks for the hours asks it: the screen, a tap, who may be put on,
-- "nobody is down now", and the reminder of the day before (which reads the opening).
-- No capability, role or policy changes, and nothing is written when this is pasted.
--
-- TO PASTE: after db/243 (db/244 before or after), as the schema owner, as ONE
-- TRANSACTION, all of it or none: psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor
-- with the whole file in one run. Safe to paste twice. After it, db/239 is not to be
-- pasted again. Its proof is db/99 §219 (hours).

SET lock_timeout = '10s';

DO $hours$
DECLARE
  f constant regprocedure := to_regprocedure('first_aid_hours(uuid,timestamptz)');
  v text; r record;
BEGIN
  IF f IS NULL THEN RAISE EXCEPTION 'db/245: paste db/239 first'; END IF;
  v := pg_get_functiondef(f);
  IF strpos(v, 'whole_days') > 0 THEN RETURN; END IF;   -- pasted already
  FOR r IN SELECT * FROM (VALUES
    -- Whole days: two starts on one day, one end.
    ($a$fixture_ends_at(x.starts_at, x.sport, x.format, x.overs) AS ends FROM match x$a$,
     $b$fixture_ends_at(x.starts_at, x.sport, x.format, x.overs) AS ends,
                    fixture_ends_at(d.day0, x.sport, x.format, x.overs) = fixture_ends_at(d.day0 + interval '1 second', x.sport, x.format, x.overs) AS whole_days
               FROM match x CROSS JOIN LATERAL (SELECT sa_date(x.starts_at)::timestamp AT TIME ZONE 'Africa/Johannesburg' AS day0) d$b$),
    ($a$SELECT r.d1, r.d2, r.starts_at + (n || ' days')::interval AS starts,$a$,
     $b$SELECT r.d1, r.d2, r.whole_days, r.starts_at + (n || ' days')::interval AS starts,$b$),
    ($a$least(r.ends, CASE WHEN r.d1 + n < r.d2 THEN$a$, $b$least(r.ends, CASE WHEN r.whole_days AND r.d1 + n < r.d2 THEN$b$),
    ($a$generate_series(0, CASE WHEN r.ends = (sa_date(r.ends)::timestamp AT TIME ZONE 'Africa/Johannesburg') THEN r.d2 - r.d1 ELSE 0 END) n)$a$,
     $b$generate_series(0, CASE WHEN r.whole_days THEN r.d2 - r.d1 ELSE 0 END) n)$b$),
    ($a$CASE WHEN d.ends = (sa_date(d.ends)::timestamp AT TIME ZONE 'Africa/Johannesburg') THEN d.ends ELSE d.ends + interval '2 hours' END AS shuts$a$,
     $b$CASE WHEN d.whole_days THEN d.ends ELSE d.ends + interval '2 hours' END AS shuts$b$)) x(was, now_) LOOP
    IF length(v) - length(replace(v, r.was, '')) <> length(r.was) THEN
      RAISE EXCEPTION 'db/245: first_aid_hours() is not as db/239 left it; read what changed it before pasting';
    END IF;
    v := replace(v, r.was, r.now_);
  END LOOP;
  EXECUTE v;
END $hours$;

-- As db/239 left it: the owner's alone, and pinned.
DO $after$
DECLARE v text;
BEGIN
  SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'), ', ') INTO v
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = 'first_aid_hours(uuid,timestamptz)'::regprocedure AND a.grantee <> p.proowner;
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/245: first_aid_hours() may be called by %', v; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'first_aid_hours(uuid,timestamptz)'::regprocedure AND p.prosecdef AND strpos(p.prosrc, 'whole_days') > 0
                    AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}'))) THEN
    RAISE EXCEPTION 'db/245: first_aid_hours() does not run as it should';
  END IF;
END $after$;

RESET lock_timeout;
