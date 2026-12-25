-- ══════════════════════════════════════════════════════════════════
--  209 · The second sign-in step: its state, and the shared gates
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN, but for the list of capabilities in section 1, which is
-- secondStepFlags() in services/api/rls/generate-rls.mjs.
--
-- Staff pass a passkey (fingerprint, face or PIN) before a child's sensitive
-- record opens. It holds 15 minutes, for that session. It is never asked at
-- sign-in, and never of coaches, families or pupils. OFF UNTIL THE OWNER TURNS
-- IT ON, first for the platform and then school by school: second_step_switch
-- ships empty, nothing here fills it, and while it is empty every answer is what
-- it was. There is no way yet to set up a passkey; that is a later file.
--
-- WHAT THIS CHANGES
--   1. role_capability.second_step: is this capability asked for? True unless
--      named otherwise, so a capability added without a word about it is asked.
--      The list is SECOND_STEP in packages/policy/src/capabilities.mjs; the roles
--      never asked are SECOND_STEP_EXEMPT in roles.mjs, second_step_exempt() here.
--   2. Three tables, no row in any of them, closed to the application:
--        second_step_switch        where the step is on: a school, or (null) the platform
--        second_step_key           a person's passkey, one live at a time
--        second_step_confirmation  that key, confirmed for one role at one school
--      and auth_session.step_at / step_by: when this session last passed, and how.
--      The two last tables hold only what the state reads; a later file adds the rest.
--   3. app_session_begin() works the state out once per request and sets, for the
--      request's own transaction:
--        app.second_step   not_needed · not_set_up · waiting · stale · fresh
--        app.step_open     the caller's assignments that are open now
--        app.step_by       key or code
--        app.step_covered  empty; second_step_shut() adds each capability the step kept shut
--      Never fresh: the pad's credential, and the server acting for somebody with no
--      session. A support hour stands on the actor's own session: its borrowed
--      assignment is never exempt, and is open when the actor's platform role is
--      confirmed and the step is fresh.
--   4. second_step_open(), asked by app_can(), app_can_but_scorer(),
--      app_can_but_player(), app_holds(), app_may_grant(), app_may_grant_at() and
--      account_principal_at(), and never about a capability that is not asked for.
--      Where the step alone kept the answer at no, second_step_shut() notes the
--      capability. The bodies are patched as the database holds them, each pinned
--      before and after, and each addition is marked.
--   5. app_can_held(): app_can() without the step. "Does she hold it, whether or not
--      she has passed?" app_can() asks it to know what the step kept shut. No gate
--      calls it yet, and the application may not.
--   6. second_step_kept(): the guarded capabilities the caller holds that are shut to
--      her at this moment, by her appointments alone. It looks at no record, so the API
--      can say "locked" the same whether there is one behind it or not.
--
-- db/85 AND db/203, PASTED AGAIN AFTER THIS, put back a body without the step
-- (app_session_begin(), account_principal_at()): paste this file again after either.
-- db/129 and db/187 refuse a second paste from here on. db/206 and db/207 do not.
--
-- TO PASTE: after db/207, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). It locks auth_session and role_capability
-- for a moment, both before it changes anything and in the order a request takes them.
-- "deadlock detected" means nothing changed: paste it again. Safe to paste twice: the second run changes nothing. SCHEMA FIRST:
-- services/api/expected-migrations.json lists 209. Its proof is db/99 §187.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp._v209_fold(p_src text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p_src), '\s+', ' ', 'g'))
$$ LANGUAGE sql IMMUTABLE;
DROP TABLE IF EXISTS pg_temp._v209_bodies;
-- line: what the patch adds to the body's WHERE; after: what it adds behind the
-- body. Both null where this file writes the whole body.
CREATE TEMP TABLE _v209_bodies (fn text PRIMARY KEY, was text, mine text, line text, after text);
INSERT INTO _v209_bodies VALUES
  ('app_can(text,uuid,text,uuid,uuid)',              '0816f4969edfc643c1af5046d6e5f857', 'ce80a0dc610b4516f8fc23b6c84cc12e'),
  ('app_can_but_scorer(text,uuid,text,uuid,uuid)',   '89a8459f70cfe262bfab1ffe459b8c84', '74ea3bc83a517948fb0965516a96caa5'),
  ('app_can_but_player(text,uuid,text,uuid,uuid)',   '4862befa39447bd6376f087a9f225334', 'e1c4b94ea29d70e4ed136d24504067ea'),
  ('app_holds(text)',                                'c071670f167486c3c4a16629cbd97322', 'ac0ac84a934ed56484548ff54101dfb4'),
  ('app_may_grant(text)',                            '7b1cd7c7617d4045f13cbca0a5ef3dfe', '1c78c2f5df96f5cb6744e164038bd68d'),
  ('app_may_grant_at(text,uuid)',                    '68e7f8d0f47e495fd3bb7a95db5a92ff', 'f73365ea5e1ad1d8e60a1d2099b7387e'),
  ('account_principal_at(uuid)',                     'b43c5226948ea950cf0cd94af58d1646', '3786b55d71f1b0bce5b5daeaa4865c10'),
  ('app_session_begin(uuid,text,uuid,integer,uuid)', '71e97c44e6998469f812576e36afda75', '56a4a7b9270290701586e28b4f304ccf');
-- Asked per row on a large read, so it looks first whether the step is on
-- anywhere, and works out what it kept shut only for a person it asks.
UPDATE _v209_bodies SET
  line  = 'AND (NOT rc.second_step OR NOT EXISTS (SELECT 1 FROM second_step_switch) OR second_step_open(a.id, a.role, a.school_id, a.expires_at, rc.capability))',
  after = 'OR (coalesce(current_setting(''app.second_step'', true), '''') IN (''not_set_up'', ''waiting'', ''stale'', ''fresh'')
      AND app_can_held(p_capability, p_school, p_team, p_person, p_fixture) AND second_step_shut(p_capability))'
 WHERE fn LIKE 'app_can%';
-- Asked once: of the assignments that have passed every other test.
UPDATE _v209_bodies SET line = 'HAVING bool_or(NOT rc.second_step OR second_step_open(a.id, a.role, a.school_id, a.expires_at, rc.capability)) OR second_step_shut(min(rc.capability))'
 WHERE fn LIKE 'app_holds%';
UPDATE _v209_bodies SET line = 'HAVING bool_or(second_step_open(a.id, a.role, a.school_id, a.expires_at, ''user.role.assign'')) OR second_step_shut(CASE WHEN count(*) > 0 THEN ''user.role.assign'' END)'
 WHERE fn LIKE 'app_may_grant%';
DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regprocedure('reads_only_as_parent(text,uuid,text,uuid)') IS NULL OR to_regclass('auth_session') IS NULL THEN
    RAISE EXCEPTION 'db/209 needs db/207 and db/85: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_capability'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/209: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- Every request reads auth_session first: from here none is half-way.
  LOCK TABLE auth_session, role_capability IN ACCESS EXCLUSIVE MODE;
  FOR r IN SELECT * FROM pg_temp._v209_bodies LOOP
    SELECT pg_temp._v209_fold(p.prosrc) INTO h FROM pg_proc p WHERE p.oid = to_regprocedure(r.fn);
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/209: % is neither the earlier file''s body nor this file''s own (%); read what changed it before pasting', r.fn, h;
    END IF;
  END LOOP;
END $guard$;


-- ── 1 · Which capabilities are asked for ───────────────────────────
-- Once, with the column: a second paste must not undo what a later file sets.
DO $flag$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'role_capability'::regclass AND attname = 'second_step' AND NOT attisdropped) THEN
    ALTER TABLE role_capability ADD COLUMN second_step boolean NOT NULL DEFAULT true;
    UPDATE role_capability SET second_step = false WHERE capability IN (
          'school.read',
          'school.manage',
          'user.read',
          'audit.read',
          'team.read',
          'team.manage',
          'team.select',
          'team.invite',
          'team.training.run',
          'availability.read',
          'availability.declare',
          'player.profile.read',
          'player.profile.manage',
          'player.pii.read',
          'player.emergency.read',
          'player.emergency.manage',
          'player.workload.read',
          'player.workload.manage',
          'player.workload.write',
          'recognition.manage',
          'recognition.match.award',
          'recognition.decide',
          'recognition.colours.nominate',
          'clearance.read',
          'clearance.manage',
          'player.performance.read',
          'player.performance.write',
          'player.development.read',
          'player.development.write',
          'fixture.read',
          'fixture.create',
          'fixture.update',
          'fixture.cancel',
          'scoring.start',
          'scoring.edit',
          'scoring.finalise',
          'scoring.correct',
          'scoring.amend.request',
          'scoring.amend.approve',
          'scoring.import.read',
          'scoring.import.write',
          'scoring.import.confirm',
          'officiating.assign',
          'officiating.report',
          'officiating.registry.manage',
          'medical.status.read',
          'player.roster.read',
          'player.age.read',
          'player.access.request',
          'player.access.grant',
          'safeguarding.authorise',
          'transport.read',
          'transport.manage',
          'transport.drive',
          'transport.manifest.read',
          'transport.lift.arrange',
          'transport.lift.receive',
          'transport.lift.oversee',
          'transport.lift.policy',
          'facility.read',
          'facility.manage',
          'invoice.read',
          'invoice.manage',
          'sponsorship.read',
          'sponsorship.manage',
          'sponsorship.exclusivity.waive',
          'sponsorship.finance.read',
          'competition.read',
          'competition.manage',
          'competition.conditions.manage',
          'result.confirm',
          'news.read',
          'news.team.read',
          'news.publish.team',
          'news.publish.school',
          'news.publish.competition',
          'broadcast.publish',
          'analytics.read',
          'opposition.read',
          'scouting.read',
          'scouting.write',
          'passport.union.read',
          'platform.health.read',
          'platform.tenant.manage',
          'scouting.accredit',
          'platform.feature.manage',
          'platform.reward.manage',
          'platform.reference.manage',
          'school.feature.manage');
  END IF;
END $flag$;
COMMENT ON COLUMN role_capability.second_step IS
  'Does the second sign-in step ask for this capability (db/209)? True unless a file says otherwise. SECOND_STEP in packages/policy/src/capabilities.mjs.';


-- ── 2 · Where it is on, whose key, confirmed for what ──────────────
CREATE TABLE IF NOT EXISTS second_step_switch (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id    uuid REFERENCES school(id) ON DELETE CASCADE,   -- null: the platform
  turned_on_at timestamptz NOT NULL DEFAULT now(),
  turned_on_by uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS second_step_switch_one_school   ON second_step_switch (school_id) WHERE school_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS second_step_switch_one_platform ON second_step_switch ((true))    WHERE school_id IS NULL;
COMMENT ON TABLE second_step_switch IS
  'Where the second sign-in step is on (db/209). Empty: it is off everywhere. The owner turns it on.';

CREATE TABLE IF NOT EXISTS second_step_key (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES app_user(id),
  made_at   timestamptz NOT NULL DEFAULT now(),
  ended_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS second_step_key_one_live ON second_step_key (person_id) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS second_step_confirmation (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_id       uuid NOT NULL REFERENCES second_step_key(id),
  role         text NOT NULL,
  school_id    uuid REFERENCES school(id),                     -- null: a role that belongs to no school
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  ended_at     timestamptz
);
CREATE INDEX IF NOT EXISTS second_step_confirmation_by_key ON second_step_confirmation (key_id) WHERE ended_at IS NULL;

ALTER TABLE auth_session ADD COLUMN IF NOT EXISTS step_at timestamptz;
ALTER TABLE auth_session ADD COLUMN IF NOT EXISTS step_by text;
DO $stamp$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'auth_session'::regclass AND conname = 'auth_session_step_is_whole') THEN
    ALTER TABLE auth_session ADD CONSTRAINT auth_session_step_is_whole
      CHECK ((step_at IS NULL) = (step_by IS NULL) AND (step_by IS NULL OR step_by IN ('key', 'code')));
  END IF;
END $stamp$;

DO $closed$
DECLARE t text; r text;
BEGIN
  FOREACH t IN ARRAY ARRAY['second_step_switch', 'second_step_key', 'second_step_confirmation'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, scrbrd_app', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON %I FROM %I', t, r); END IF;
    END LOOP;
  END LOOP;
END $closed$;


-- ── 3 · The guard ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION second_step_exempt(p_role text) RETURNS boolean AS $$
  SELECT p_role = ANY (ARRAY['coach', 'assistantcoach', 'teammanager', 'fitness', 'official', 'player', 'selfaccess', 'enquiry', 'guardian'])
$$ LANGUAGE sql IMMUTABLE;
COMMENT ON FUNCTION second_step_exempt(text) IS
  'The roles the second step never asks: SECOND_STEP_EXEMPT in packages/policy/src/roles.mjs (db/209). A borrowed one is asked.';

-- Is this one assignment open for this capability? The gates ask it of
-- assignments that otherwise answer yes.
CREATE OR REPLACE FUNCTION second_step_open(p_assignment uuid, p_role text, p_school uuid, p_expires_at timestamptz, p_capability text)
RETURNS boolean AS $$
BEGIN
  -- expires_at is a support hour's alone (db/22): a borrowed role is never exempt.
  IF p_expires_at IS NULL AND second_step_exempt(p_role) THEN RETURN true; END IF;
  IF NOT EXISTS (SELECT 1 FROM second_step_switch s
                  WHERE s.school_id = p_school OR (s.school_id IS NULL AND p_school IS NULL)) THEN RETURN true; END IF;
  -- A printed code opens records; the acts want the passkey (SECOND_STEP_ACTS).
  RETURN p_assignment::text = ANY (string_to_array(coalesce(current_setting('app.step_open', true), ''), ','))
     AND (coalesce(current_setting('app.step_by', true), '') = 'key'
          OR p_capability <> ALL (ARRAY['user.role.assign', 'user.invite', 'guardian.link.manage', 'safeguarding.concern.manage', 'safeguarding.suspend', 'platform.support.impersonate']));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER COST 1000 SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_open(uuid, text, uuid, timestamptz, text) IS
  'Has the caller passed the second step for this assignment, or is it not asked (db/209)? The gates ask it; the application may not.';

-- The step, and nothing else, kept this capability shut: note it for the
-- request (app.step_covered), once, and answer no. Null: nothing was asked.
-- The notice is for the API, which reads it when the transaction is lost.
CREATE OR REPLACE FUNCTION second_step_shut(p_capability text) RETURNS boolean AS $$
DECLARE v_covered text := coalesce(current_setting('app.step_covered', true), '');
BEGIN
  IF p_capability <> ALL (string_to_array(v_covered, ',')) THEN
    PERFORM set_config('app.step_covered', concat_ws(',', nullif(v_covered, ''), p_capability), true);
    -- Said aloud too: where the refusal raises, the setting is rolled back with it.
    RAISE NOTICE 'step_covered:%', p_capability;
  END IF;
  RETURN false;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_shut(text) IS
  'Notes a capability the second step kept shut, and answers no (db/209). The gates call it, last; the application may not.';

-- What is shut to the caller by the step alone, whatever records there are: her
-- live appointments (app_session_begin()'s), each asked of second_step_open().
CREATE OR REPLACE FUNCTION second_step_kept() RETURNS text AS $$
BEGIN
  IF coalesce(current_setting('app.second_step', true), '') NOT IN ('not_set_up', 'waiting', 'stale', 'fresh') THEN RETURN ''; END IF;
  RETURN (SELECT coalesce(string_agg(DISTINCT rc.capability, ',' ORDER BY rc.capability), '')
            FROM role_assignment a
           CROSS JOIN LATERAL (SELECT q.capability FROM role_capability q WHERE q.role = a.role AND q.second_step
                               -- By name, and by no capability: account_principal_at().
                               UNION SELECT 'user.invite' WHERE a.role = 'principal' AND a.expires_at IS NULL) rc
           WHERE a.person_id = app_user_id() AND a.active
             AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
             AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
             AND (a.expires_at  IS NULL OR a.expires_at  >  now())
             AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)
             AND NOT second_step_open(a.id, a.role, a.school_id, a.expires_at, rc.capability));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_kept() IS
  'The guarded capabilities the caller holds that the second step keeps shut now, by commas (db/209): from her appointments, never from a record. The API asks it once a request.';


-- ── 4 · The state, once per request ────────────────────────────────
CREATE OR REPLACE FUNCTION app_session_begin(p_user uuid, p_device text, p_session uuid, p_epoch int, p_pad uuid DEFAULT NULL) RETURNS void AS $$
DECLARE
  v_state text := 'not_needed';
  v_open  text := '';
  v_by    text := '';
  v_rows  int;
BEGIN
  IF p_user IS NULL THEN
    PERFORM set_config('app.user_id', '', true);
    PERFORM set_config('app.device_id', '', true);
    PERFORM set_config('app.second_step', v_state, true);
    PERFORM set_config('app.step_open', '', true);
    PERFORM set_config('app.step_by', '', true);
    PERFORM set_config('app.step_covered', '', true);
    RETURN;
  END IF;
  IF p_session IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM auth_session s JOIN app_user u ON u.id = s.user_id
       WHERE s.id = p_session AND s.user_id = p_user AND s.device_id = p_device
         AND s.revoked_at IS NULL AND s.epoch = p_epoch AND u.active
         AND s.epoch = coalesce((SELECT e.epoch FROM auth_epoch e WHERE e.user_id = p_user), 0)) THEN
      RAISE EXCEPTION 'session_revoked' USING ERRCODE = 'invalid_authorization_specification';
    END IF;
  ELSIF p_pad IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pad_resume_credential c JOIN app_user u ON u.id = c.user_id
       WHERE c.id = p_pad AND c.user_id = p_user AND c.device_id = p_device AND u.active
         AND pad_resume_ended(c) IS NULL) THEN
      RAISE EXCEPTION 'session_revoked' USING ERRCODE = 'invalid_authorization_specification';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_user AND u.active) THEN
    RAISE EXCEPTION 'session_revoked' USING ERRCODE = 'invalid_authorization_specification';
  END IF;

  -- db/209: the second step. Nothing to work out while it is on nowhere.
  IF EXISTS (SELECT 1 FROM second_step_switch) THEN
    WITH live AS (
      SELECT a.id, a.role, a.school_id, a.expires_at FROM role_assignment a
       WHERE a.person_id = p_user AND a.active
         AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
         AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
         AND (a.expires_at  IS NULL OR a.expires_at  >  now())
         AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)
    ), confirmed AS (
      SELECT l.id FROM live l
        JOIN second_step_confirmation c ON c.ended_at IS NULL AND c.role = l.role AND c.school_id IS NOT DISTINCT FROM l.school_id
        JOIN second_step_key k ON k.id = c.key_id AND k.person_id = p_user AND k.ended_at IS NULL
       WHERE l.expires_at IS NULL
    )
    SELECT count(*), coalesce(string_agg(l.id::text, ',') FILTER (WHERE
             l.id IN (SELECT c.id FROM confirmed c)
             -- A borrowed role stands on the platform role that may borrow it.
             OR (l.expires_at IS NOT NULL AND EXISTS (
                   SELECT 1 FROM confirmed c JOIN live h ON h.id = c.id AND h.school_id IS NULL
                     JOIN role_capability rc ON rc.role = h.role AND rc.capability = 'platform.support.impersonate'))), '')
      INTO v_rows, v_open
      FROM live l
     WHERE (l.expires_at IS NOT NULL OR NOT second_step_exempt(l.role))
       AND EXISTS (SELECT 1 FROM role_capability rc WHERE rc.role = l.role AND rc.second_step)
       AND EXISTS (SELECT 1 FROM second_step_switch s
                    WHERE s.school_id = l.school_id OR (s.school_id IS NULL AND l.school_id IS NULL));
    -- The session's own stamp: a pad, or the server acting for somebody, has none.
    IF p_session IS NOT NULL AND p_pad IS NULL THEN
      SELECT s.step_by INTO v_by FROM auth_session s
       WHERE s.id = p_session AND s.step_at > now() - interval '15 minutes';
    END IF;
    v_state := CASE WHEN v_rows = 0 THEN 'not_needed'
                    WHEN NOT EXISTS (SELECT 1 FROM second_step_key k WHERE k.person_id = p_user AND k.ended_at IS NULL) THEN 'not_set_up'
                    WHEN v_open = '' THEN 'waiting'
                    WHEN coalesce(v_by, '') = '' THEN 'stale'
                    ELSE 'fresh' END;
    IF v_state <> 'fresh' THEN v_open := ''; v_by := ''; END IF;
  END IF;

  PERFORM set_config('app.user_id', p_user::text, true);
  PERFORM set_config('app.device_id', coalesce(p_device, ''), true);
  PERFORM set_config('app.second_step', v_state, true);
  PERFORM set_config('app.step_open', v_open, true);
  PERFORM set_config('app.step_by', v_by, true);
  PERFORM set_config('app.step_covered', '', true);
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 5 · The shared gates ───────────────────────────────────────────
-- The whole of each, as the database holds it, with the marked lines added;
-- and first app_can_held(), which is app_can() without them. The owner and the
-- grants of the six stay as they are.
--
-- app_can_held() by name, for the readers of db/ (tools/reset-objects.mjs): it
-- answers no until the block below, in the same paste, gives it app_can()'s body.
CREATE OR REPLACE FUNCTION app_can_held(p_capability text, p_school uuid DEFAULT NULL, p_team text DEFAULT NULL,
                                        p_person uuid DEFAULT NULL, p_fixture uuid DEFAULT NULL) RETURNS boolean AS $$
  SELECT false
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DO $gates$
DECLARE
  r record; d text;
  tail  constant text := E'\n  )\n$function$';
  open_ constant text := E'\n       -- db/209 {\n       -- The second step, of what is left.\n       ';
  shut_ constant text := E'\n  -- db/209 {\n  -- What the step alone kept shut is noted, and stays shut.\n  ';
BEGIN
  -- app_can() first, in every collation: it leaves app_can_held(), which its copies name.
  FOR r IN SELECT * FROM pg_temp._v209_bodies WHERE line IS NOT NULL ORDER BY (fn LIKE 'app_can(%') DESC, fn LOOP
    d := regexp_replace(pg_get_functiondef(r.fn::regprocedure), E'\n[ ]*-- db/209 [{][^}]*-- db/209 [}]', '', 'g');
    IF (length(d) - length(replace(d, tail, ''))) <> length(tail) THEN
      RAISE EXCEPTION 'db/209: % does not end as expected', r.fn;
    END IF;
    IF r.fn LIKE 'app_can(%' THEN
      EXECUTE replace(d, 'FUNCTION public.app_can(', 'FUNCTION public.app_can_held(');
    END IF;
    EXECUTE replace(d, tail, open_ || r.line || E'\n       -- db/209 }\n  )'
                             || coalesce(shut_ || r.after || E'\n  -- db/209 }', '') || E'\n$function$');
  END LOOP;
END $gates$;
COMMENT ON FUNCTION app_can_held(text, uuid, text, uuid, uuid) IS
  'app_can() but for the second step: does the caller hold it, whether or not she has passed? (db/209) Each caller but app_can() and its two copies needs its own line, with its reason, in the proof (db/99), and app_can() itself wherever a record opens.';

-- The principal of this school, by name and by nothing borrowed; and since
-- db/209, one who has passed the step.
CREATE OR REPLACE FUNCTION account_principal_at(p_school uuid) RETURNS boolean AS $$
  SELECT p_school IS NOT NULL AND NOT app_pad_scoped()
     AND coalesce(bool_or(a.role = 'principal' AND a.school_id = p_school AND a.expires_at IS NULL
                          AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)), false)
     AND NOT bool_or(a.school_id IS NULL)
     AND (second_step_open((array_agg(a.id) FILTER (WHERE a.role = 'principal' AND a.school_id = p_school AND a.expires_at IS NULL
                          AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)))[1],
                          'principal', p_school, NULL, 'user.invite')
          OR second_step_shut('user.invite'))
    FROM role_assignment a
   WHERE a.person_id = app_user_id() AND a.active
     AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
     AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
     AND (a.expires_at  IS NULL OR a.expires_at  >  now())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 6 · Who may call them ──────────────────────────────────────────
-- Four of the new five are the gates' own, and second_step_kept() is the API's. The
-- eight re-made keep the grants they had.
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['second_step_exempt(text)', 'second_step_open(uuid,text,uuid,timestamptz,text)', 'second_step_shut(text)',
                           'app_can_held(text,uuid,text,uuid,uuid)', 'second_step_kept()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
END $grants$;
GRANT EXECUTE ON FUNCTION second_step_kept() TO scrbrd_app;


-- ── 7 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE r record; h text; f text; got text;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v209_bodies LOOP
    SELECT pg_temp._v209_fold(p.prosrc) INTO h FROM pg_proc p WHERE p.oid = r.fn::regprocedure;
    IF h <> r.mine THEN RAISE EXCEPTION 'db/209: % is not this file''s body after the paste (%)', r.fn, h; END IF;
  END LOOP;
  SELECT pg_temp._v209_fold(p.prosrc) INTO h FROM pg_proc p WHERE p.oid = 'app_can_held(text,uuid,text,uuid,uuid)'::regprocedure;
  IF h <> (SELECT b.was FROM pg_temp._v209_bodies b WHERE b.fn LIKE 'app_can(%') THEN
    RAISE EXCEPTION 'db/209: app_can_held() is not app_can() as it was (%)', h;
  END IF;
  SELECT string_agg(DISTINCT rc.capability, ', ') INTO got FROM role_capability rc
   WHERE NOT rc.second_step AND rc.capability = ANY (ARRAY['user.invite', 'user.role.assign', 'wellness.read', 'fitness.test.write', 'player.note.read', 'player.note.write', 'medical.nature.read', 'medical.details.read', 'medical.write', 'player.biometric.read', 'player.identity.read', 'guardian.link.manage', 'player.public.withhold', 'discipline.read', 'discipline.write', 'discipline.side.read', 'safeguarding.concern.read', 'safeguarding.concern.manage', 'safeguarding.suspend', 'competition.discipline.read', 'platform.support.impersonate']);
  IF got IS NOT NULL THEN RAISE EXCEPTION 'db/209: the step does not ask for %', got; END IF;
  -- Whoever appoints or is asked must be able to pass: the state counts roles that hold a guarded capability.
  SELECT string_agg(DISTINCT rg.granter, ', ') INTO got FROM role_grantable rg
   WHERE NOT second_step_exempt(rg.granter)
     AND NOT EXISTS (SELECT 1 FROM role_capability rc WHERE rc.role = rg.granter AND rc.second_step);
  IF got IS NOT NULL THEN RAISE EXCEPTION 'db/209: % appoints, but could never pass the step', got; END IF;
  FOREACH f IN ARRAY ARRAY['second_step_open(uuid,text,uuid,timestamptz,text)', 'second_step_shut(text)', 'app_can_held(text,uuid,text,uuid,uuid)',
                           'app_session_begin(uuid,text,uuid,integer,uuid)', 'account_principal_at(uuid)', 'second_step_kept()'] LOOP
    IF NOT (SELECT prosecdef AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/209: % is not a definer with its search_path pinned', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['second_step_exempt(text)', 'second_step_open(uuid,text,uuid,timestamptz,text)', 'second_step_shut(text)',
                           'app_can_held(text,uuid,text,uuid,uuid)'] LOOP
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                WHERE p.oid = f::regprocedure AND x.grantee <> p.proowner) THEN
      RAISE EXCEPTION 'db/209: % is executable by more than its owner', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['app_can(text,uuid,text,uuid,uuid)', 'app_holds(text)', 'app_may_grant(text)', 'app_may_grant_at(text,uuid)',
                           'app_session_begin(uuid,text,uuid,integer,uuid)', 'second_step_kept()'] LOOP
    IF NOT has_function_privilege('scrbrd_app', f, 'EXECUTE') THEN RAISE EXCEPTION 'db/209: the application lost %', f; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['second_step_switch', 'second_step_key', 'second_step_confirmation'] LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = f::regclass)
       OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = f::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
                   WHERE c.oid = f::regclass AND x.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/209: % is not closed to everybody but its owner', f;
    END IF;
  END LOOP;
END $check$;

RESET lock_timeout;
