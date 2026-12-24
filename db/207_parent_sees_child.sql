-- ══════════════════════════════════════════════════════════════════
--  207 · A parent sees what her child sees: his skills, his load and
--        his own disciplinary record
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Three role_capability rows, two functions and one policy: no
-- table, column, trigger or role changes.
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
--      A link agreed once and later withdrawn still reads, as db/175 has it for
--      everything a parent reads; and she reads past his eighteenth birthday
--      while he is at the school (READERS Q1). His leaving ends it (db/187).
--      She writes none of it. NOT hers: wellness.read (his check-ins; sharing
--      one with her is designed and not built), player.workload.write (the nets
--      band is his own answer), player.note.read (coaches' notes and points: no
--      family reads one through this capability).
--   2. WHETHER A REGISTER WAS TAKEN. "Since the last look" (GA-I26a §4.2) counts
--      the sessions that took a register. A boy reads his side's register; his
--      parent reads his row of it alone, so on a day he was left off it she
--      would have counted one session fewer than he does.
--        + training_register_taken(uuid, uuid)   yes or no, for a session of
--          that boy's side, to whoever may read his development. No name and no
--          mark of anybody's.
--   3. THE NOTICES THESE READS OPEN (the bowling directive's: "Bowling directive
--      exceeded"). A boy reads the ones written to the side he is on; once he
--      has moved up, or left, he does not. His mother's link names no side, so
--      she would have kept them. Where she reads a notice only as his parent,
--      it is his side's of today or it is not hers. Staff read what they did.
--        + reads_only_as_parent(text, uuid, text, uuid)   the reader's own
--          question: is this boy hers by a guardian's link, and reached by no
--          staff assignment of hers? The rewards figure asks it too, so that a
--          rank is a side's and never her two sons' against each other.
--        + notification_as_he_reads_it   RESTRICTIVE, SELECT
--
-- db/116 CAN NOT BE PASTED AGAIN AFTER THIS: its own check refuses a parent who
-- holds discipline.read, which was the decision then (READERS Q15).
--
-- TO PASTE: after db/204 (it needs neither db/205 nor db/206), as the schema
-- owner, as one run (the SQL Editor's single run, or psql -1 -v ON_ERROR_STOP=1
-- -f). It locks `notification` for the moment the policy is made. Safe to paste
-- twice: the second run changes nothing. SCHEMA FIRST: services/api/expected-migrations.json lists
-- 207. Its proof is db/99 §185.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE f text;
BEGIN
  IF to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL OR to_regprocedure('load_summary(uuid,text)') IS NULL
     OR to_regprocedure('bowler_day(date,text)') IS NULL OR to_regclass('development_target') IS NULL
     OR to_regprocedure('player_departed_reader_kept(uuid,uuid)') IS NULL
     OR to_regprocedure('public_name_live_link(uuid,uuid,text)') IS NULL OR to_regprocedure('player_departure_open(uuid,uuid)') IS NULL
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


-- ── 3 · The notices these reads open ───────────────────────────────
-- Not who may read him (app_can() decides that): whether being his parent is the
-- only way this reader does. A staff assignment names nobody and covers his
-- school and the side asked about.
CREATE OR REPLACE FUNCTION reads_only_as_parent(p_capability text, p_school uuid, p_team text, p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM public_name_live_link(app_user_id(), p_player, 'guardian'))
     AND NOT EXISTS (
       SELECT 1 FROM role_assignment a JOIN role_capability c ON c.role = a.role AND c.capability = p_capability
        WHERE a.person_id = app_user_id() AND a.active AND a.role NOT IN ('guardian', 'selfaccess', 'enquiry')
          AND (a.school_id   IS NULL OR a.school_id = p_school)
          AND (a.team_code   IS NULL OR p_team IS NULL OR a.team_code = p_team)
          AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
          AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
          AND (a.expires_at  IS NULL OR a.expires_at  >  now())
          AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP POLICY IF EXISTS notification_as_he_reads_it ON notification;
CREATE POLICY notification_as_he_reads_it ON notification AS RESTRICTIVE FOR SELECT USING (
  required_capability NOT IN ('player.development.read', 'player.workload.read', 'discipline.read')
  OR subject_person_id IS NULL
  OR ((team_code IS NULL OR team_code = player_team(subject_person_id)) AND NOT player_departure_open(subject_person_id, school_id))
  OR NOT reads_only_as_parent(required_capability, school_id, team_code, subject_person_id));


-- ── 4 · Who may call them ──────────────────────────────────────────
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['training_register_taken(uuid,uuid)', 'reads_only_as_parent(text,uuid,text,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
  END LOOP;
END $grants$;


-- ── 5 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE f text; got text;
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
  FOREACH f IN ARRAY ARRAY['training_register_taken(uuid,uuid)', 'reads_only_as_parent(text,uuid,text,uuid)'] LOOP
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
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification'
                   AND policyname = 'notification_as_he_reads_it' AND permissive = 'RESTRICTIVE' AND cmd = 'SELECT') THEN
    RAISE EXCEPTION 'db/207: a notice is not held to the side her child is on';
  END IF;
END $check$;

RESET lock_timeout;
