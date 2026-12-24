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
--        app.step_covered  empty; second_step_open() adds each capability it keeps shut
--      Never fresh: the pad's credential, and the server acting for somebody with no
--      session. A support hour stands on the actor's own session: its borrowed
--      assignment is never exempt, and is open when the actor's platform role is
--      confirmed and the step is fresh.
--   4. second_step_open(), and one line more in each of app_can(),
--      app_can_but_scorer(), app_can_but_player(), app_holds(), app_may_grant(),
--      app_may_grant_at() and account_principal_at(). It runs last, and never for a
--      capability that is not asked for. The seven bodies are patched as the
--      database holds them, each pinned before and after.
--   5. app_can_held(): app_can() without that line. "Does she hold it, whether or not
--      she has passed the step?" Nothing calls it yet, and the application may not.
--
-- AFTER THIS, db/203 AND EARLIER FILES THAT RE-EMIT ONE OF THE SEVEN MUST NOT BE
-- PASTED AGAIN: DEPLOYING.md says which.
--
-- TO PASTE: after db/207, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). It locks role_capability and auth_session
-- for a moment. Safe to paste twice: the second run changes nothing. SCHEMA FIRST:
-- services/api/expected-migrations.json lists 209. Its proof is db/99 §187.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp._v209_fold(p_src text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p_src), '\s+', ' ', 'g'))
$$ LANGUAGE sql IMMUTABLE;
DROP TABLE IF EXISTS pg_temp._v209_bodies;
-- line: what the patch adds at the end of the body's WHERE; null where the file writes the whole body.
CREATE TEMP TABLE _v209_bodies (fn text PRIMARY KEY, was text, mine text, line text);
INSERT INTO _v209_bodies VALUES
  ('app_can(text,uuid,text,uuid,uuid)',            '0816f4969edfc643c1af5046d6e5f857', 'e844d53f263c0d7d4842e693af393c51',
   'AND (NOT rc.second_step OR second_step_open(a.id, a.role, a.school_id, a.expires_at, rc.capability))'),
  ('app_can_but_scorer(text,uuid,text,uuid,uuid)', '89a8459f70cfe262bfab1ffe459b8c84', '2e5b224678f4d626a8af2f9cd30854b1',
   'AND (NOT rc.second_step OR second_step_open(a.id, a.role, a.school_id, a.expires_at, rc.capability))'),
  ('app_can_but_player(text,uuid,text,uuid,uuid)', '4862befa39447bd6376f087a9f225334', '9ec14a21a9ff2c24175f2c957f8e8656',
   'AND (NOT rc.second_step OR second_step_open(a.id, a.role, a.school_id, a.expires_at, rc.capability))'),
  ('app_holds(text)',                              'c071670f167486c3c4a16629cbd97322', 'f9234ae556e01d5655025650cec4f95a',
   'AND (NOT rc.second_step OR second_step_open(a.id, a.role, a.school_id, a.expires_at, rc.capability))'),
  ('app_may_grant(text)',                          '7b1cd7c7617d4045f13cbca0a5ef3dfe', 'a280855ebb04335f71d952a12a083242',
   'AND second_step_open(a.id, a.role, a.school_id, a.expires_at, ''user.role.assign'')'),
  ('app_may_grant_at(text,uuid)',                  '68e7f8d0f47e495fd3bb7a95db5a92ff', '92d0bfc4650d5a4e25a0c88e5b3ddbb1',
   'AND second_step_open(a.id, a.role, a.school_id, a.expires_at, ''user.role.assign'')'),
  ('account_principal_at(uuid)',                   'b43c5226948ea950cf0cd94af58d1646', '6552e5a7f978cbec9e2d3de8b02d8637', NULL),
  ('app_session_begin(uuid,text,uuid,integer,uuid)', '71e97c44e6998469f812576e36afda75', '56a4a7b9270290701586e28b4f304ccf', NULL);
DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regprocedure('reads_only_as_parent(text,uuid,text,uuid)') IS NULL OR to_regclass('auth_session') IS NULL THEN
    RAISE EXCEPTION 'db/209 needs db/207 and db/85: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_capability'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/209: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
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

-- Is this one assignment open for this capability? Asked last, about an
-- assignment that otherwise answers yes. COST puts it last: it notes what it
-- keeps shut, and a question refused for another reason must not be noted.
CREATE OR REPLACE FUNCTION second_step_open(p_assignment uuid, p_role text, p_school uuid, p_expires_at timestamptz, p_capability text)
RETURNS boolean AS $$
DECLARE v_covered text;
BEGIN
  -- expires_at is a support hour's alone (db/22): a borrowed role is never exempt.
  IF p_expires_at IS NULL AND second_step_exempt(p_role) THEN RETURN true; END IF;
  IF NOT EXISTS (SELECT 1 FROM second_step_switch s
                  WHERE s.school_id = p_school OR (s.school_id IS NULL AND p_school IS NULL)) THEN RETURN true; END IF;
  -- A printed code opens records; the acts want the passkey (SECOND_STEP_ACTS).
  IF p_assignment::text = ANY (string_to_array(coalesce(current_setting('app.step_open', true), ''), ','))
     AND (coalesce(current_setting('app.step_by', true), '') = 'key'
          OR p_capability <> ALL (ARRAY['user.role.assign', 'user.invite', 'guardian.link.manage', 'safeguarding.suspend', 'platform.support.impersonate'])) THEN RETURN true; END IF;
  v_covered := coalesce(current_setting('app.step_covered', true), '');
  IF p_capability <> ALL (string_to_array(v_covered, ',')) THEN
    PERFORM set_config('app.step_covered', concat_ws(',', nullif(v_covered, ''), p_capability), true);
  END IF;
  RETURN false;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER COST 100000 SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_open(uuid, text, uuid, timestamptz, text) IS
  'Has the caller passed the second step for this assignment, or is it not asked (db/209)? The gates ask it, last; the application may not.';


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
-- The whole of each, as the database holds it, with one line more at the end of
-- its WHERE; and app_can_held(), which is app_can() without that line. The
-- owner and the grants of the six stay as they are.
DO $gates$
DECLARE r record; d text; tail constant text := E'\n  )\n$function$'; block text;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v209_bodies WHERE line IS NOT NULL ORDER BY fn LOOP
    d := pg_get_functiondef(r.fn::regprocedure);
    block := E'\n       -- db/209 {\n       -- The second step, asked last.\n       ' || r.line || E'\n       -- db/209 }';
    d := replace(d, block, '');
    IF (length(d) - length(replace(d, tail, ''))) <> length(tail) THEN
      RAISE EXCEPTION 'db/209: % does not end as expected', r.fn;
    END IF;
    IF r.fn LIKE 'app_can(%' THEN
      EXECUTE replace(d, 'FUNCTION public.app_can(', 'FUNCTION public.app_can_held(');
    END IF;
    EXECUTE replace(d, tail, block || tail);
  END LOOP;
END $gates$;
COMMENT ON FUNCTION app_can_held(text, uuid, text, uuid, uuid) IS
  'app_can() but for the second step: does the caller hold it, whether or not she has passed? (db/209) Each caller needs its own line, with its reason, in the proof (db/99), and app_can() itself wherever a record opens.';

-- The principal of this school, by name and by nothing borrowed; and since
-- db/209, one who has passed the step.
CREATE OR REPLACE FUNCTION account_principal_at(p_school uuid) RETURNS boolean AS $$
  SELECT p_school IS NOT NULL AND NOT app_pad_scoped()
     AND coalesce(bool_or(a.role = 'principal' AND a.school_id = p_school AND a.expires_at IS NULL
                          AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)), false)
     AND NOT bool_or(a.school_id IS NULL)
     AND second_step_open((array_agg(a.id) FILTER (WHERE a.role = 'principal' AND a.school_id = p_school AND a.expires_at IS NULL
                          AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)))[1],
                          'principal', p_school, NULL, 'user.invite')
    FROM role_assignment a
   WHERE a.person_id = app_user_id() AND a.active
     AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
     AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
     AND (a.expires_at  IS NULL OR a.expires_at  >  now())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 6 · Who may call them ──────────────────────────────────────────
-- The new three are the gates' own. The eight re-made keep the grants they had.
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['second_step_exempt(text)', 'second_step_open(uuid,text,uuid,timestamptz,text)',
                           'app_can_held(text,uuid,text,uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
END $grants$;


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
  FOREACH f IN ARRAY ARRAY['second_step_open(uuid,text,uuid,timestamptz,text)', 'app_can_held(text,uuid,text,uuid,uuid)',
                           'app_session_begin(uuid,text,uuid,integer,uuid)', 'account_principal_at(uuid)'] LOOP
    IF NOT (SELECT prosecdef AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/209: % is not a definer with its search_path pinned', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['second_step_exempt(text)', 'second_step_open(uuid,text,uuid,timestamptz,text)',
                           'app_can_held(text,uuid,text,uuid,uuid)'] LOOP
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                WHERE p.oid = f::regprocedure AND x.grantee <> p.proowner) THEN
      RAISE EXCEPTION 'db/209: % is executable by more than its owner', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['app_can(text,uuid,text,uuid,uuid)', 'app_holds(text)', 'app_may_grant(text)', 'app_may_grant_at(text,uuid)',
                           'app_session_begin(uuid,text,uuid,integer,uuid)'] LOOP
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
