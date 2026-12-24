-- ══════════════════════════════════════════════════════════════════
--  207 · A parent sees what her child sees: his skills, his load and
--        his own disciplinary record
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Three role_capability rows and one function: no table, column,
-- policy, trigger or role changes.
--
-- Kameel, 24 Dec 2026: "Parents must be able to see what a child can see.
-- Parents might be able to see a bit more, but essentially if a child can see
-- their own skills matrix, a parent should be able to see that." Coaches'
-- notes stay the coaches' own.
--
-- WHAT THIS CHANGES
--   1. THE THREE READS. `guardian` gains what `selfaccess`, the boy's own
--      record, already holds:
--        + player.development.read   his scores, their history and his targets
--        + player.workload.read      his bowling and training load, the
--                                    directive he bowls under, and breaches of it
--        + discipline.read           the disciplinary records about him
--      Every read these open asks app_can() about ONE boy, so a parent reaches
--      the boys her links name and nobody else, and only through a link that is
--      verified, agreed (db/175), started and not ended (db/187 among it).
--      She writes none of it. NOT hers: wellness.read (a check-in is shared by
--      an act of his), player.workload.write (the nets band is his own answer),
--      player.note.read (coaches' notes and points, which no family reads).
--   2. WHETHER A REGISTER WAS TAKEN. "Since the last look" (GA-I26a §4.2) counts
--      the sessions that took a register. A boy reads his side's register; his
--      parent reads his row of it alone, so on a day he was left off it she
--      would have counted one session fewer than he does.
--        + training_register_taken(uuid, uuid)   yes or no, for a session of
--          that boy's side, to whoever may read his development. No name and no
--          mark of anybody's.
--
-- db/116 CAN NOT BE PASTED AGAIN AFTER THIS: its own check refuses a parent who
-- holds discipline.read, which was the decision then (READERS Q15).
--
-- TO PASTE: after db/204 (it needs neither db/205 nor db/206), as the schema
-- owner, as one run (the SQL Editor's single run, or psql -1 -v ON_ERROR_STOP=1
-- -f). It takes no lock on any table. Safe to paste twice: the second run
-- changes nothing. SCHEMA FIRST: services/api/expected-migrations.json lists
-- 207. Its proof is db/99 §186.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE f text;
BEGIN
  IF to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL OR to_regprocedure('load_summary(uuid,text)') IS NULL
     OR to_regprocedure('bowler_day(date,text)') IS NULL OR to_regclass('development_target') IS NULL
     OR to_regprocedure('player_departed_reader_kept(uuid,uuid)') IS NULL
     OR to_regprocedure('account_disable_refusal(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/207 needs db/204, db/187, db/175, db/105, db/94 and db/60: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_capability'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/207: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- The decision must be the one that refuses a parent who names nobody, a link
  -- not verified, not agreed or ended. These rows open nothing safely without it.
  f := pg_get_functiondef('app_can(text,uuid,text,uuid,uuid)'::regprocedure);
  IF position('a.role = ANY (ARRAY[''guardian'', ''selfaccess'', ''enquiry''' IN f) = 0
     OR (length(f) - length(replace(f, 'a.role <> ''guardian'' OR g.consent_state = ''granted''', ''))) = 0
     OR position('player_departure' IN f) = 0 THEN
    RAISE EXCEPTION 'db/207: app_can() is not db/187''s; read what changed it before pasting';
  END IF;
END $guard$;


-- ── 1 · The three reads ────────────────────────────────────────────
INSERT INTO role_capability (role, capability) VALUES
  ('guardian', 'player.development.read'),
  ('guardian', 'player.workload.read'),
  ('guardian', 'discipline.read')
ON CONFLICT DO NOTHING;


-- ── 2 · Whether a register was taken ───────────────────────────────
CREATE OR REPLACE FUNCTION training_register_taken(p_session uuid, p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM training_session t JOIN player p ON p.school_id = t.school_id AND p.team_code = t.team_code
     WHERE t.id = p_session AND p.id = p_player
       AND app_can('player.development.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
       AND EXISTS (SELECT 1 FROM training_attendance r WHERE r.session_id = t.id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · Who may call it ────────────────────────────────────────────
DO $grants$
DECLARE f constant text := 'training_register_taken(uuid,uuid)'; r text;
BEGIN
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
  END LOOP;
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
END $grants$;


-- ── 4 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE f constant text := 'training_register_taken(uuid,uuid)'; got text;
BEGIN
  IF (SELECT count(*) FROM role_capability WHERE role = 'guardian'
        AND capability IN ('player.development.read', 'player.workload.read', 'discipline.read')) <> 3 THEN
    RAISE EXCEPTION 'db/207: a parent does not hold the three reads after the paste';
  END IF;
  -- Never more than the boy's own record holds of a child's development, load,
  -- check-ins, conduct or safeguarding; and none of the writes.
  SELECT string_agg(g.capability, ', ' ORDER BY g.capability) INTO got FROM role_capability g
   WHERE g.role = 'guardian'
     AND (g.capability ~ '^(player\.(development|workload|note)|discipline|wellness|safeguarding|competition\.discipline)\.')
     AND (g.capability NOT IN ('player.development.read', 'player.workload.read', 'discipline.read')
          OR NOT EXISTS (SELECT 1 FROM role_capability s WHERE s.role = 'selfaccess' AND s.capability = g.capability));
  IF got IS NOT NULL THEN
    RAISE EXCEPTION 'db/207: a parent holds more of these than her child does: %', got;
  END IF;
  IF NOT (SELECT prosecdef AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
            FROM pg_proc WHERE oid = f::regprocedure) THEN
    RAISE EXCEPTION 'db/207: % is not a definer with its search_path pinned', f;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
               LEFT JOIN pg_roles g ON g.oid = x.grantee
              WHERE p.oid = f::regprocedure AND (x.grantee = 0 OR g.rolname IN ('anon', 'authenticated', 'service_role')))
     OR NOT has_function_privilege('scrbrd_app', f, 'EXECUTE') THEN
    RAISE EXCEPTION 'db/207: % is executable by PUBLIC or a managed host''s API role, or not by the application', f;
  END IF;
END $check$;

RESET lock_timeout;
