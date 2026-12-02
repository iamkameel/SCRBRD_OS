-- ══════════════════════════════════════════════════════════════════
--  The check book on the DEMO copy, for Friday 4 December 2026
--  (SECOND_SCORER.md; db/183). NOT a migration and NOT for production.
-- ══════════════════════════════════════════════════════════════════
--
-- Pasted on scrbrd-demo's SQL Editor AFTER db/182 and db/183, on a database
-- that holds the demo cast (tools/demo-cast.mjs: Westville and Kearsney, every
-- name invented). One transaction. It refuses to run unless the cast is there,
-- and refuses to run twice.
--
-- WHAT IT ADDS
--   the switch      check_book granted at Westville (the host), with a note
--   a fixture       Westville 1XI v Kearsney 1XI, Friday 4 December 2026,
--                   14:00 Johannesburg, 5 overs a side, shared (Kearsney as
--                   the away school), at Westville Main
--   the sides       each 1XI's first eleven by squad number, as named sides
--   the duties      WES Scorer One (demo) as scorer; WES Umpire (demo) as the
--                   fixture's umpire, his duty linked to a fixture-scoped
--                   official assignment (db/182's match_umpire_is reads it)
--   who keeps what  scorer1.wes@ holds the pen; scorer1.kea@ (KEA Scorer One,
--                   a school-wide Kearsney scorer) keeps the check book from
--                   the match page ("Keep the check book"); umpire is
--                   official.wes@
--
-- Writes as the owner (the SQL Editor's role), not through the app's doors:
-- the cast's own file takes the app's road; this one adds four kinds of row
-- the app's screens can also make by hand on the day (Pick the side, the
-- officials, the switch) and says so here instead of in a log.

BEGIN;
DO $demo$
DECLARE
  WES  uuid := '22222222-2222-2222-2222-222222222222';
  KEA  uuid := '33333333-3333-3333-3333-333333333333';
  GROUND uuid := 'ffffffff-0000-0000-0000-000000000002';
  v_ump uuid; v_dos uuid; v_sc uuid; v_kea uuid; m uuid; v_assign uuid;
BEGIN
  IF to_regclass('match_check_book') IS NULL OR to_regprocedure('match_umpire_is(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Paste db/182 and db/183 first. Nothing was changed.';
  END IF;
  SELECT id INTO v_ump FROM app_user WHERE email = 'official.wes@example.invalid';
  SELECT id INTO v_dos FROM app_user WHERE email = 'dos.wes@example.invalid';
  SELECT id INTO v_sc  FROM app_user WHERE email = 'scorer1.wes@example.invalid';
  SELECT id INTO v_kea FROM app_user WHERE email = 'scorer1.kea@example.invalid';
  IF v_ump IS NULL OR v_dos IS NULL OR v_sc IS NULL OR v_kea IS NULL THEN
    RAISE EXCEPTION 'The demo cast is not here (tools/demo-cast.mjs). Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM match WHERE school_id = WES AND away_school_id = KEA AND team_code = '1XI'
                AND starts_at = '2026-12-04 14:00:00+02') THEN
    RAISE EXCEPTION 'Friday''s check-book fixture is already here. Nothing was changed.';
  END IF;

  INSERT INTO feature_grant (key, school_id, granted, note, changed_by)
  VALUES ('check_book', WES, true, 'Demo, 4 Dec 2026: two scorers, two books (SECOND_SCORER.md)', v_dos)
  ON CONFLICT (key, school_id) DO UPDATE SET granted = true, note = excluded.note, changed_by = excluded.changed_by, changed_at = now();

  INSERT INTO match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at, sport, format, overs, status)
  VALUES (WES, '1XI', KEA, '1XI', 'Kearsney College', GROUND, '2026-12-04 14:00:00+02', 'cricket', 'T20', 5, 'scheduled')
  RETURNING id INTO m;

  INSERT INTO match_squad (match_id, player_id, side, batting_no, selected_by)
  SELECT m, p.id, 'home', row_number() OVER (ORDER BY p.squad_no, p.id), v_dos
    FROM (SELECT * FROM player WHERE school_id = WES AND team_code = '1XI' ORDER BY squad_no, id LIMIT 11) p;
  INSERT INTO match_squad (match_id, player_id, side, batting_no, selected_by)
  SELECT m, p.id, 'away', row_number() OVER (ORDER BY p.squad_no, p.id), v_dos
    FROM (SELECT * FROM player WHERE school_id = KEA AND team_code = '1XI' ORDER BY squad_no, id LIMIT 11) p;

  INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, appointed_by)
  VALUES (m, WES, 'scorer', 'WES Scorer One (demo)', v_sc, v_dos);
  INSERT INTO role_assignment (person_id, role, school_id, team_code, fixture_id)
  VALUES (v_ump, 'official', WES, NULL, m) RETURNING id INTO v_assign;
  INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, appointed_by)
  VALUES (m, WES, 'umpire', 'WES Umpire (demo)', v_ump, v_dos);

  IF NOT match_umpire_is(m, v_ump) THEN
    RAISE EXCEPTION 'The umpire is not the fixture''s by db/182''s test. Nothing was changed.';
  END IF;
  RAISE NOTICE 'Friday''s fixture: % (Westville 1XI v Kearsney 1XI, 4 Dec 14:00, 5 overs). Check book on at Westville.', m;
END $demo$;
COMMIT;
