-- ══════════════════════════════════════════════════════════════════
--  225 · What a coach needs on the day
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel's calls of 24 Dec 2026.
--
-- 1. A COACH WHO SCORED MAY ASK FOR A CORRECTION to the finished match.
--    `coach` gains scoring.amend.request, and the insert policy asks one thing
--    more (scoring_amend_asks): where the coach's appointment is all he holds it
--    by, the match is finished and his own hand is on its log. Somebody else
--    decides, as before: `coach` does not hold scoring.amend.approve, and
--    scoring_amendment_decide() refuses whoever asked. Nothing else about a
--    correction changes here.
--
-- TO PASTE: after db/221, as the schema owner, as one run. Safe to paste twice.
-- db/24 can not be pasted again after this: its own check names its two holders.
-- Its proof is db/99 §205.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('ground_word_now(uuid[])') IS NULL OR NOT EXISTS (SELECT 1 FROM information_schema.columns
       WHERE table_name = 'role_capability' AND column_name = 'second_step') THEN
    RAISE EXCEPTION 'db/225 needs db/221 and db/209: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_capability'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/225: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · Asking for a correction ────────────────────────────────────
INSERT INTO role_capability (role, capability) VALUES
  ('coach', 'scoring.amend.request')
ON CONFLICT DO NOTHING;
UPDATE role_capability SET second_step = false WHERE role = 'coach' AND capability = 'scoring.amend.request' AND second_step;

/**
 * May the reader ask for a correction to this match? The capability, and, for
 * someone who holds it as this side's coach alone, a finished match he scored.
 */
CREATE OR REPLACE FUNCTION scoring_amend_asks(p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM match m
     WHERE m.id = p_match AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
       AND app_can('scoring.amend.request', m.school_id, m.team_code, NULL, m.id)
       AND ((m.status = 'complete' AND EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id AND b.scorer_user_id = app_user_id()))
            OR EXISTS (
              SELECT 1 FROM role_assignment a JOIN role_capability c ON c.role = a.role AND c.capability = 'scoring.amend.request'
               WHERE a.person_id = app_user_id() AND a.active AND a.role <> 'coach'
                 AND (a.school_id   IS NULL OR a.school_id = m.school_id)
                 AND (a.team_code   IS NULL OR a.team_code = m.team_code)
                 AND (a.fixture_id  IS NULL OR a.fixture_id = m.id)
                 AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
                 AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
                 AND (a.expires_at  IS NULL OR a.expires_at  >  now())
                 AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP POLICY IF EXISTS scoring_amendment_insert ON scoring_amendment;
CREATE POLICY scoring_amendment_insert ON scoring_amendment
  FOR INSERT WITH CHECK (
    requested_by = app_user_id()
    AND state = 'pending'
    AND app_can('scoring.amend.request', scoring_amendment.school_id,
                match_team(scoring_amendment.match_id), NULL, scoring_amendment.match_id)
    AND scoring_amend_asks(scoring_amendment.match_id)
  );

-- ── Who may call what, and what this file promised ─────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['scoring_amend_asks(uuid)'];
BEGIN
  FOREACH f IN ARRAY app LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee NOT IN (p.proowner, 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/225: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM role_capability a JOIN role_capability b ON b.role = a.role
              WHERE a.capability IN ('scoring.amend.approve', 'result.confirm') AND b.capability = 'scoring.amend.request' AND a.role <> 'superadmin')
     OR (SELECT count(*) FROM role_capability WHERE capability = 'scoring.amend.request') <> 3 THEN
    RAISE EXCEPTION 'db/225: a correction is asked for by somebody who decides one, or by a role not named here';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE tablename = 'scoring_amendment' AND policyname = 'scoring_amendment_insert'
        AND with_check LIKE '%scoring.amend.request%' AND with_check LIKE '%scoring_amend_asks%') <> 1 THEN
    RAISE EXCEPTION 'db/225: the amendment''s insert policy does not ask scoring_amend_asks()';
  END IF;
END $grants$;
