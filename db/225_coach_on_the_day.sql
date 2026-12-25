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
-- 2. THE COACH MAY POSTPONE OR CALL OFF HIS OWN SIDE'S FRIENDLY, ON THE DAY.
--    `coach` gains fixture.cancel, which nothing asked until now, and one door
--    asks it: fixture_day_decide(). It is for a friendly his side hosts, today,
--    until the toss: from the toss the ground is the umpires'. A league match,
--    another day or another side stays with the holders of fixture.update, by the
--    fixture's own route, and the refusal says why and whom to ring. The match
--    is changed as the office changes it, so the same triggers tell the same
--    people, once. A match he called off he puts back on himself that day
--    (`back_on`), unless the office has touched its status since; a postponed one
--    goes back on with the new date the office gives it (db/133).
--    Where the ground staff said "Can't play" he decides from there too:
--    ground_word_now() and ground_word_wait() count him a decider (edited in
--    place, each body's md5 checked first).
--      fixture_day_call   who called what, and when; ended by the next change.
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
  ('coach', 'scoring.amend.request'),
  ('coach', 'fixture.cancel')
ON CONFLICT DO NOTHING;
UPDATE role_capability SET second_step = false WHERE role = 'coach' AND capability IN ('scoring.amend.request', 'fixture.cancel') AND second_step;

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

-- ── 2 · The day's friendly ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS fixture_day_call (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   uuid NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  act        text NOT NULL CHECK (act IN ('postponed', 'abandoned', 'scheduled')),
  decided_by uuid NOT NULL REFERENCES app_user(id),
  decided_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz                                   -- the status has changed since
);
CREATE INDEX IF NOT EXISTS fixture_day_call_match_ix ON fixture_day_call (match_id, decided_at DESC);
COMMENT ON TABLE fixture_day_call IS 'db/225: a coach''s call on his own side''s friendly, on the day. Written by fixture_day_decide() alone.';

/** Why the reader may not decide this fixture today, or NULL. → not_permitted | league | finished | umpires | not_today */
CREATE OR REPLACE FUNCTION fixture_day_refusal(p_match uuid) RETURNS text AS $$
  SELECT coalesce((
    SELECT CASE
        WHEN app_user_id() IS NULL OR app_pad_scoped()
          OR NOT app_can('fixture.cancel', m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id) THEN 'not_permitted'
        WHEN m.competition_id IS NOT NULL THEN 'league'
        WHEN m.status = 'complete' THEN 'finished'
        WHEN m.status = 'live' OR EXISTS (SELECT 1 FROM match_toss t WHERE t.match_id = m.id)
          OR EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id) THEN 'umpires'
        WHEN sa_date(m.starts_at) <> sa_today() THEN 'not_today'
        ELSE 'ok' END
      FROM match m WHERE m.id = p_match), 'not_permitted')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What the screen draws: may he, why not, may he put it back on, and whom to ring at his school. No row: nothing of his. */
CREATE OR REPLACE FUNCTION fixture_day_state(p_match uuid)
RETURNS TABLE (may boolean, why text, back_on boolean, ring jsonb) AS $$
  SELECT r.why = 'ok' AND m.status IN ('scheduled', 'postponed'), nullif(r.why, 'ok'),
         r.why = 'ok' AND m.status = 'abandoned'
           AND EXISTS (SELECT 1 FROM fixture_day_call c WHERE c.match_id = m.id AND c.act = 'abandoned' AND c.ended_at IS NULL),
         coalesce((SELECT jsonb_agg(jsonb_build_object('name', x.name, 'role', x.role) ORDER BY x.o, x.name) FROM (
           SELECT DISTINCT ON (u.id) u.name, a.role, array_position(ARRAY['directorofsport', 'sportsadmin', 'schooladmin'], a.role) AS o
             FROM role_assignment a JOIN app_user u ON u.id = a.person_id
            WHERE a.school_id = m.school_id AND a.role IN ('directorofsport', 'sportsadmin', 'schooladmin') AND a.active AND u.active
              AND u.id <> app_user_id()
              AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
              AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
              AND (a.expires_at  IS NULL OR a.expires_at  >  now())
              AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
            ORDER BY u.id, o) x), '[]'::jsonb)
    FROM match m CROSS JOIN LATERAL (SELECT fixture_day_refusal(m.id) AS why) r
   WHERE m.id = p_match AND r.why <> 'not_permitted'
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * He decides it: `postponed`, `abandoned`, or `scheduled` (what he called off, back on).
 * → done | already | a refusal above | office_decided | back_on_needs_date
 */
CREATE OR REPLACE FUNCTION fixture_day_decide(p_match uuid, p_act text) RETURNS text AS $$
DECLARE v_status text; v_why text;
BEGIN
  SELECT m.status INTO v_status FROM match m WHERE m.id = p_match FOR UPDATE;
  v_why := fixture_day_refusal(p_match);
  IF v_why <> 'ok' THEN RETURN v_why; END IF;
  IF p_act IS NULL OR p_act NOT IN ('postponed', 'abandoned', 'scheduled') THEN RETURN 'act_invalid'; END IF;
  IF v_status = p_act THEN RETURN 'already'; END IF;
  IF p_act = 'scheduled' AND v_status = 'postponed' THEN RETURN 'back_on_needs_date'; END IF;
  -- He undoes a coach's call, never the office's.
  IF v_status = 'abandoned' AND (p_act <> 'scheduled' OR NOT EXISTS (
       SELECT 1 FROM fixture_day_call c WHERE c.match_id = p_match AND c.act = 'abandoned' AND c.ended_at IS NULL)) THEN RETURN 'office_decided'; END IF;
  UPDATE match SET status = p_act WHERE id = p_match;       -- the fixture's own rules and notices
  INSERT INTO fixture_day_call (match_id, act, decided_by) VALUES (p_match, p_act, app_user_id());
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Any change of the status, by whomever, ends the call that stood. */
CREATE OR REPLACE FUNCTION fixture_day_call_ends() RETURNS trigger AS $$
BEGIN
  UPDATE fixture_day_call SET ended_at = now() WHERE match_id = NEW.id AND ended_at IS NULL;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS fixture_day_call_ends ON match;
CREATE TRIGGER fixture_day_call_ends AFTER UPDATE OF status ON match FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION fixture_day_call_ends();

-- The ground staff's word: he is a decider of it too, that day.
DO $edits$
DECLARE h record; v_def text; v_src text; v_acl text;
BEGIN
  FOR h IN SELECT * FROM (VALUES
      ('ground_word_now(uuid[])', '11b4867719949afbbd9d6170688a1ba7', 'eea6e11785a569205853f34d1b658f2c',
       $a$app_can('fixture.update', m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id) AS decides) k$a$,
       $b$app_can('fixture.update', m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id)
        OR fixture_day_refusal(m.id) = 'ok' AS decides) k   -- db/225: or his coach, on the day$b$),
      ('ground_word_wait(uuid,uuid)', 'def9896ab29fe929045d902d7dbe8919', '81f30973f358aad132edad5ef4c77078',
       $a$OR NOT app_can('fixture.update', m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id) THEN RETURN$a$,
       $b$OR NOT (app_can('fixture.update', m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id)
             OR fixture_day_refusal(m.id) = 'ok') THEN RETURN$b$)) x(fn, was, mine, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = h.fn::regprocedure;
    CONTINUE WHEN md5(v_src) = h.mine;                      -- a second paste
    IF md5(v_src) <> h.was THEN
      RAISE EXCEPTION 'db/225: % is neither db/221''s nor this file''s (md5 %); read what changed it, then move its hash', h.fn, md5(v_src);
    END IF;
    v_def := pg_get_functiondef(h.fn::regprocedure);
    IF (length(v_def) - length(replace(v_def, h.a, ''))) <> length(h.a) THEN RAISE EXCEPTION 'db/225: % does not hold its anchor once', h.fn; END IF;
    EXECUTE replace(v_def, h.a, h.b);
    SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = h.fn::regprocedure AND p.prosecdef AND p.proacl::text IS NOT DISTINCT FROM v_acl;
    IF md5(v_src) IS DISTINCT FROM h.mine THEN RAISE EXCEPTION 'db/225: % is not this file''s body (md5 %), or lost its rights', h.fn, md5(v_src); END IF;
  END LOOP;
END $edits$;

-- ── Who may call what, and what this file promised ─────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['scoring_amend_asks(uuid)', 'fixture_day_state(uuid)', 'fixture_day_decide(uuid,text)'];
  own constant text[] := ARRAY['fixture_day_refusal(uuid)', 'fixture_day_call_ends()'];
BEGIN
  FOREACH f IN ARRAY app || own LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    IF f = ANY (app) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (f = ANY (app) AND a.grantee = 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/225: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['fixture_day_call'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', f);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON %I FROM %I', f, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_policy x WHERE x.polrelid = f::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = f::regclass AND a.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/225: % is reachable by somebody other than its owner', f;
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
