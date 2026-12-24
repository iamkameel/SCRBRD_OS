-- ══════════════════════════════════════════════════════════════════
--  211 · The second sign-in step: the gates that need their own word
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. db/209 taught the shared gates to ask for the second step. This
-- file settles the places where the shared answer alone is not the right one.
-- While second_step_switch is empty every answer is what it was.
--
-- WHAT THIS CHANGES
--   1. NOT ASKED, though the capability is. These ask app_can_held():
--        injury_write_refusal()        recording a new injury
--        safeguarding_concern_raise()  a DSO recording what reached her anonymously,
--                                      through safeguarding_authority_held()
--        ground_screen_names()         whether the caller may read the never-public mark
--        assignment_suspended(), official_conflict(), audit_log()   who holds which role
--   2. The staff list: the read policies of role_assignment, role_assignment_change,
--      role_assignment_ending, duty_suspension, account_name_change,
--      account_status_change and pad_resume_credential, and the user.role.assign half
--      of assignment_subject's, ask app_can_list(). It is app_can_held() for
--      user.role.assign and user.invite alone, and no for anything else: a policy is
--      asked as the application, which may not call app_can_held(). It is for
--      READING a list. Every act on it still asks app_can().
--   3. ASKED, where nothing was:
--        injury_review_record()        clearing or reviewing: second_step_needed
--        safeguarding_share_open(), my_safeguarding_shares()   what a DSO shared
--      Each notes the capability (second_step_shut()), so the API can say so. The two
--      about shares ask before they look, so the answer is one for everybody: a person
--      with nothing shared is asked for the step like a person with something.
--   4. Notices. The step hides a notice that needs a guarded capability.
--        second_step_hides_notice(notice)   does the step, alone, hide it from the caller?
--        second_step_notices_waiting()      how many it hides from the caller, unread, by
--                                           kind (safeguarding, injury, other); nothing else
--        notice_may_reach(person, notice)   may her phone be told? Yes for a notice she can
--                                           read, or that only the step hides; the caller's
--                                           own answer alone
--        push_notice_plain(notice)          kind, urgency and expiry, for the push worker,
--                                           which can't read a hidden notice as its reader
--      notification_delivery's insert policy asks notice_may_reach() too, so the send
--      is written down. What is sent is the same fixed pointer as before.
--
-- LEFT AS THEY ARE: role_request's read policy and role_requester() also ask
-- app_may_grant_at(), so the requests waiting to be decided open with the step.
--
-- Each function and policy is patched as the database holds it, pinned before and
-- after. An earlier file that writes one of these, pasted again after this, puts
-- back its own body: paste this file again after it.
--
-- TO PASTE: after db/209, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). It locks auth_session and the nine tables
-- whose policies it changes for a moment, all of them before it changes anything.
-- "deadlock detected" means nothing changed: paste it again. Safe to paste twice: the second run changes nothing.
-- SCHEMA FIRST: services/api/expected-migrations.json lists 211. Its proof is
-- db/99 §191.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp._v211_fold(p_src text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p_src), '\s+', ' ', 'g'))
$$ LANGUAGE sql IMMUTABLE;

DROP TABLE IF EXISTS pg_temp._v211_bodies;
-- old_ becomes new_, exactly n times.
CREATE TEMP TABLE _v211_bodies (fn text PRIMARY KEY, was text, mine text, n int, old_ text, new_ text);
INSERT INTO _v211_bodies VALUES
  ('injury_write_refusal(uuid,uuid)', '260e0a9f1f8712e8eaff53f3a2cf6fdf', '1b62a11cbf4975ac6c113f8fef1c1186', 1,
   'IF NOT app_can(''medical.write''', 'IF NOT app_can_held(''medical.write'''),
  ('injury_review_record(uuid,text,boolean,date,date,text)', 'e8976c3a69ff95415ef52279cce37053', '377a1a43809438bb27d325afda80a525', 1,
   'IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid; RETURN; END IF;',
   'IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid; RETURN; END IF;
  -- db/211: the refusal above lets an injury be recorded without the step. A review asks.
  IF NOT app_can(''medical.write'', i.school_id, (SELECT p.team_code FROM player p WHERE p.id = i.player_id), i.player_id,
                 ''00000000-0000-0000-0000-000000000000''::uuid) THEN
    RETURN QUERY SELECT false, ''second_step_needed'', NULL::uuid; RETURN;
  END IF;'),
  ('safeguarding_concern_raise(uuid,text,text[],text,text,text,uuid,uuid,text,date,text,text,boolean,uuid)', 'ada36512bfd7ac112b025893eb084a43', '6a958c957130636f649fee3da842c848', 1,
   'NOT safeguarding_authority(''safeguarding.concern.manage''', 'NOT safeguarding_authority_held(''safeguarding.concern.manage'''),
  ('safeguarding_share_open(uuid)', '64e8b584b329ce2256e7bd487ea22965', '652b3acc85b12e155fb923f4cdc96a78', 1,
   E'BEGIN\n  SELECT * INTO s FROM safeguarding_share sh',
   E'BEGIN\n'
   || E'  -- db/211: asked before the share is looked for, so the answer says nothing of whether there is one.\n'
   || E'  IF NOT (second_step_passed() OR second_step_shut(''safeguarding.concern.read'')) THEN RETURN NULL; END IF;\n'
   || E'  SELECT * INTO s FROM safeguarding_share sh'),
  ('my_safeguarding_shares()', '853ec3b6da4cec88fe5ce86da385f97d', '6d502a5fbf4676614bfff6bc7e1db744', 1,
   E'  SELECT sh.id, sh.shared_at, sh.open_until, sh.what\n    FROM safeguarding_share sh\n    JOIN safeguarding_concern c ON c.id = sh.concern_id\n   WHERE sh.with_person_id = app_user_id() AND sh.revoked_at IS NULL AND sh.open_until > now()\n     AND c.state = ''open'' AND safeguarding_uncut(c.school_id) AND safeguarding_uncut(c.tenant_id)\n   ORDER BY sh.shared_at DESC',
   E'  -- db/211: the step is asked once, before a share is looked for, whether there is one or not.\n'
   || E'  WITH step AS MATERIALIZED (SELECT second_step_passed() OR second_step_shut(''safeguarding.concern.read'') AS passed)\n'
   || E'  SELECT sh.id, sh.shared_at, sh.open_until, sh.what\n    FROM safeguarding_share sh\n    JOIN safeguarding_concern c ON c.id = sh.concern_id\n   WHERE sh.with_person_id = app_user_id() AND sh.revoked_at IS NULL AND sh.open_until > now()\n     AND c.state = ''open'' AND safeguarding_uncut(c.school_id) AND safeguarding_uncut(c.tenant_id)\n'
   || E'     AND (SELECT passed FROM step)\n'
   || E'   ORDER BY sh.shared_at DESC'),
  ('ground_screen_names(uuid)', 'b1650f84970e328811d1f8607ca52d4d', '5b05c7c2db5e7a547457520b80863e47', 1,
   'AND NOT app_can(''player.public.withhold''', 'AND NOT app_can_held(''player.public.withhold'''),
  ('assignment_suspended(uuid)', '5330de7f473fd9d7047e43267b283e32', '47dc99eb781121713612f94e1dc90dca', 1,
   'app_can(''user.role.assign''', 'app_can_held(''user.role.assign'''),
  ('official_conflict(uuid,uuid)', 'c9570693b1547c7c06993d05bb04484d', '75e910f4a80b3d8a35d9a2946e087806', 1,
   'app_can(''user.role.assign''', 'app_can_held(''user.role.assign'''),
  -- The office test, and the same test on a role's own rows.
  ('audit_log(uuid,text[],timestamptz,timestamptz,text,integer)', '75a028d6e5e6e2ce5a9e8e2dc81b2436', '32cafd26bfb95a8140ea428e300cfadc', 3,
   'app_can(''user.role.assign''', 'app_can_held(''user.role.assign''');

DROP TABLE IF EXISTS pg_temp._v211_policies;
CREATE TEMP TABLE _v211_policies (tbl text, pol text, was text, mine text, PRIMARY KEY (tbl, pol));
INSERT INTO _v211_policies VALUES
  ('role_assignment', 'role_assignment_read', '2c9daeb918adb23450c742fbcd86386f', '1181a676838cb0e81553d14cbad3a509'),
  ('role_assignment_change', 'role_assignment_change_read', '76b85b8e251bf31960a183130b1b364f', '82ca5bc5eba25d39486d6c6e01dfd084'),
  ('role_assignment_ending', 'role_assignment_ending_read', '76b85b8e251bf31960a183130b1b364f', '82ca5bc5eba25d39486d6c6e01dfd084'),
  ('duty_suspension', 'duty_suspension_read', '399c994ff75d945a166bedc08edec9f8', '3f2bb1c61dd07dab606584759007c0c9'),
  ('account_name_change', 'account_name_change_read', '9498716f9ec682fd72b0079d98461842', 'bae8ba440cd32498bc8c3f93953cfcb7'),
  ('account_status_change', 'account_status_change_read', '9498716f9ec682fd72b0079d98461842', 'bae8ba440cd32498bc8c3f93953cfcb7'),
  ('pad_resume_credential', 'pad_resume_credential_read', 'a74b2e81090f19fac836a22d5723e27f', 'e77c26610be176c99259a55eed73fd06'),
  ('assignment_subject', 'assignment_subject_read', 'ec21e20ba712fb5a729416c8aed6e087', 'b17bcf2a1c08c7bc0f5fe3d550074c27'),
  ('notification_delivery', 'notification_delivery_insert', 'a7583dd714c2c90894fd87487c636d9b', '977589d874b9696d4158e73f31f5ec73');

-- A policy's whole condition, as the database prints it.
CREATE OR REPLACE FUNCTION pg_temp._v211_policy(p_tbl text, p_pol text) RETURNS text AS $$
  SELECT concat_ws(' CHECK ', pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid))
    FROM pg_policy p WHERE p.polrelid = to_regclass(p_tbl) AND p.polname = p_pol
$$ LANGUAGE sql STABLE;

DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regprocedure('app_can_held(text,uuid,text,uuid,uuid)') IS NULL OR to_regclass('notification_push_job') IS NULL THEN
    RAISE EXCEPTION 'db/211 needs db/209 and db/202: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_assignment'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/211: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- In the order a request takes them, a session's or a pad's.
  LOCK TABLE auth_session, pad_resume_credential, role_assignment, duty_suspension, assignment_subject, role_assignment_change,
             role_assignment_ending, account_name_change, account_status_change, notification_delivery IN ACCESS EXCLUSIVE MODE;
  FOR r IN SELECT * FROM pg_temp._v211_bodies LOOP
    SELECT pg_temp._v211_fold(p.prosrc) INTO h FROM pg_proc p WHERE p.oid = to_regprocedure(r.fn);
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/211: % is neither the earlier file''s body nor this file''s own (%); read what changed it before pasting', r.fn, h;
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM pg_temp._v211_policies LOOP
    h := pg_temp._v211_fold(pg_temp._v211_policy(r.tbl, r.pol));
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/211: the policy % on % is neither the earlier file''s nor this file''s own (%); read what changed it before pasting', r.pol, r.tbl, h;
    END IF;
  END LOOP;
END $guard$;


-- ── 1 · The questions the gates below ask ──────────────────────────
-- Who holds which role: a list, read whether or not the step is passed.
CREATE OR REPLACE FUNCTION app_can_list(p_capability text, p_school uuid, p_team text, p_person uuid, p_fixture uuid) RETURNS boolean AS $$
  SELECT CASE WHEN p_capability IN ('user.role.assign', 'user.invite')
              THEN app_can_held(p_capability, p_school, p_team, p_person, p_fixture) ELSE false END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION app_can_list(text, uuid, text, uuid, uuid) IS
  'app_can_held() for user.role.assign and user.invite, and no for the rest: the read policies of the staff list ask it (db/211). Never for an act; an act asks app_can().';

-- For what no capability guards: has the caller nothing left to pass? A state nobody
-- worked out is a pass only while the step is on nowhere.
CREATE OR REPLACE FUNCTION second_step_passed() RETURNS boolean AS $$
  SELECT CASE coalesce(current_setting('app.second_step', true), '')
           WHEN 'not_needed' THEN true WHEN 'fresh' THEN true
           WHEN '' THEN NOT EXISTS (SELECT 1 FROM second_step_switch) ELSE false END
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_passed() IS
  'Is the caller never asked for the second step, or has she passed it (db/211)? For a record opened to one person by name, which no capability guards.';

-- safeguarding_authority() and _upward() without the step, by name for the readers
-- of db/ (tools/reset-objects.mjs): no, until the block below gives them the bodies.
CREATE OR REPLACE FUNCTION safeguarding_upward_held(p_capability text, p_school uuid) RETURNS boolean AS $$
  SELECT false
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE FUNCTION safeguarding_authority_held(p_capability text, p_school uuid) RETURNS boolean AS $$
  SELECT false
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DO $held$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['safeguarding_upward', 'safeguarding_authority'] LOOP
    EXECUTE replace(replace(replace(pg_get_functiondef((f || '(text,uuid)')::regprocedure),
      'FUNCTION public.' || f || '(', 'FUNCTION public.' || f || '_held('),
      'app_can(', 'app_can_held('),
      'OR safeguarding_upward(', 'OR safeguarding_upward_held(');
  END LOOP;
END $held$;
COMMENT ON FUNCTION safeguarding_authority_held(text, uuid) IS
  'safeguarding_authority() without the second step (db/211): raising a concern asks it, and nothing that opens one may.';


-- ── 2 · The functions ──────────────────────────────────────────────
DO $patch$
DECLARE r record; d text;
BEGIN
  FOR r IN SELECT b.* FROM pg_temp._v211_bodies b JOIN pg_proc p ON p.oid = b.fn::regprocedure
            WHERE pg_temp._v211_fold(p.prosrc) = b.was ORDER BY b.fn LOOP
    d := pg_get_functiondef(r.fn::regprocedure);
    IF (length(d) - length(replace(d, r.old_, ''))) <> r.n * length(r.old_) THEN
      RAISE EXCEPTION 'db/211: % does not hold the words to replace % times', r.fn, r.n;
    END IF;
    EXECUTE replace(d, r.old_, r.new_);
  END LOOP;
END $patch$;


-- ── 3 · Notices ────────────────────────────────────────────────────
-- The conditions of notification's own read policies, for a notice that needs a
-- guarded capability, with that capability asked of app_can_held(); and then
-- app_can(), last, says whether the step alone is in the way. A notice for a whole
-- side is asked through notice_follows_side(), as it is read, and no writer makes
-- one that needs a guarded capability. db/99 §191 holds this to the policies.
CREATE OR REPLACE FUNCTION second_step_hides_notice(p_notice uuid) RETURNS boolean AS $$
  SELECT coalesce(current_setting('app.second_step', true), '') IN ('not_set_up', 'waiting', 'stale', 'fresh') AND NOT app_pad_scoped() AND EXISTS (
    SELECT 1 FROM notification n
     WHERE n.id = p_notice
       AND EXISTS (SELECT 1 FROM role_capability rc WHERE rc.capability = n.required_capability AND rc.second_step)
       AND (n.recipient_id IS NULL OR n.recipient_id = app_user_id())
       AND CASE
         -- Read by name, whatever the capability: nothing is hidden.
         WHEN n.recipient_id = app_user_id() AND n.subject_person_id IS NULL
              AND (notification_named_to_me(n.school_id)
                   OR (n.kind = 'safeguarding' AND n.school_id = ANY (coalesce(terms_gate_schools(), '{}'::uuid[])))) THEN false
         WHEN n.kind = 'system' AND n.recipient_id = app_user_id()
              AND (role_end_notice_is_mine(n.id) OR account_enable_notice_is_mine(n.id) OR guardian_link_ending_notice_is_mine(n.id)
                   OR player_departure_notice_is_mine(n.id) OR born_notice_is_mine(n.id) OR account_name_notice_is_mine(n.id)) THEN false
         WHEN n.kind = 'safeguarding' AND NOT safeguarding_uncut(n.school_id) THEN false
         WHEN NOT (pupil_signin_mine_open() OR (n.kind = 'system' AND n.recipient_id = app_user_id())) THEN false
         WHEN n.required_capability = 'discipline.read' AND n.subject_person_id IS NOT NULL
              AND NOT ((n.team_code IS NULL OR n.team_code = player_team(n.subject_person_id))
                       AND NOT player_departure_open(n.subject_person_id, n.school_id))
              AND reads_only_as_parent(n.required_capability, n.school_id, n.team_code, n.subject_person_id) THEN false
         WHEN NOT app_can('news.read', n.school_id, coalesce(n.team_code, '*'),
                          coalesce(n.subject_person_id, '00000000-0000-0000-0000-000000000000'::uuid),
                          '00000000-0000-0000-0000-000000000000'::uuid) THEN false
         WHEN NOT app_can_held(n.required_capability, n.school_id, coalesce(n.team_code, '*'),
                               coalesce(n.subject_person_id, '00000000-0000-0000-0000-000000000000'::uuid),
                               '00000000-0000-0000-0000-000000000000'::uuid) THEN false
         WHEN NOT notice_follows_side(n.required_capability, n.school_id, n.team_code, n.kind, n.subject_kind, n.subject_id,
                                      n.subject_person_id, n.recipient_id, n.published_at) THEN false
         ELSE NOT app_can(n.required_capability, n.school_id, coalesce(n.team_code, '*'),
                          coalesce(n.subject_person_id, '00000000-0000-0000-0000-000000000000'::uuid),
                          '00000000-0000-0000-0000-000000000000'::uuid) END)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_hides_notice(uuid) IS
  'Would the caller read this notice had she passed the second step, and can she not now (db/211)? Yes or no, of the caller alone.';

CREATE OR REPLACE FUNCTION second_step_notices_waiting() RETURNS TABLE (kind text, waiting integer) AS $$
  SELECT CASE WHEN n.kind IN ('safeguarding', 'injury') THEN n.kind ELSE 'other' END, count(*)::integer
    FROM notification n
   WHERE coalesce(current_setting('app.second_step', true), '') IN ('not_set_up', 'waiting', 'stale', 'fresh')
     AND n.required_capability IN (SELECT rc.capability FROM role_capability rc WHERE rc.second_step)
     AND n.retracted_at IS NULL AND (n.expires_at IS NULL OR n.expires_at > now())
     AND (n.recipient_id IS NULL OR n.recipient_id = app_user_id())
     AND NOT EXISTS (SELECT 1 FROM notification_read r WHERE r.notification_id = n.id AND r.person_id = app_user_id())
     AND second_step_hides_notice(n.id)
   GROUP BY 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_notices_waiting() IS
  'How many unread notices the second step hides from the caller, by kind: safeguarding, injury or other (db/211). No title, no name, no id.';

-- As the caller, so notification's own policies answer the first half.
CREATE OR REPLACE FUNCTION notice_may_reach(p_person uuid, p_notice uuid) RETURNS boolean AS $$
  SELECT coalesce(p_person = app_user_id(), false)
     AND (EXISTS (SELECT 1 FROM notification n WHERE n.id = p_notice) OR second_step_hides_notice(p_notice))
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION notice_may_reach(uuid, uuid) IS
  'May this person''s phone be told of this notice (db/211)? Asked as her: a notice she can read, or that only the second step hides. No for anybody but the caller.';

CREATE OR REPLACE FUNCTION push_notice_plain(p_notice uuid) RETURNS TABLE (kind text, urgency text, expires_at timestamptz) AS $$
BEGIN
  PERFORM push_worker_only();
  RETURN QUERY SELECT n.kind, n.urgency, n.expires_at FROM notification n
                WHERE n.id = p_notice AND n.retracted_at IS NULL AND (n.expires_at IS NULL OR n.expires_at > now());
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION push_notice_plain(uuid) IS
  'A live notice''s kind, urgency and expiry, for the push worker alone (db/211): nothing it says, and nobody it names.';


-- ── 4 · The policies ───────────────────────────────────────────────
DO $policies$
DECLARE r record; e text;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v211_policies x WHERE pg_temp._v211_fold(pg_temp._v211_policy(x.tbl, x.pol)) = x.was ORDER BY x.tbl LOOP
    e := pg_temp._v211_policy(r.tbl, r.pol);
    IF r.tbl = 'notification_delivery' THEN
      EXECUTE format('ALTER POLICY %I ON %I WITH CHECK (person_id = app_user_id() AND notice_may_reach(person_id, notification_id))', r.pol, r.tbl);
    ELSE
      EXECUTE format('ALTER POLICY %I ON %I USING (%s)', r.pol, r.tbl,
                     regexp_replace(e, 'app_can\((''user\.(role\.assign|invite)'')', 'app_can_list(\1', 'g'));
    END IF;
  END LOOP;
END $policies$;


-- ── 5 · Who may call them ──────────────────────────────────────────
-- The functions re-made keep the grants they had.
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['app_can_list(text,uuid,text,uuid,uuid)', 'second_step_passed()', 'safeguarding_upward_held(text,uuid)',
                           'safeguarding_authority_held(text,uuid)', 'second_step_hides_notice(uuid)', 'second_step_notices_waiting()',
                           'notice_may_reach(uuid,uuid)', 'push_notice_plain(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
END $grants$;
GRANT EXECUTE ON FUNCTION app_can_list(text, uuid, text, uuid, uuid), second_step_hides_notice(uuid), second_step_notices_waiting(),
                          notice_may_reach(uuid, uuid), push_notice_plain(uuid) TO scrbrd_app;
COMMENT ON FUNCTION app_can_held(text, uuid, text, uuid, uuid) IS
  'app_can() but for the second step: does the caller hold it, whether or not she has passed? (db/209) Its callers are app_can() and its two copies, and db/211''s: injury_write_refusal(), ground_screen_names(), assignment_suspended(), official_conflict(), audit_log(), app_can_list(), safeguarding_authority_held(), safeguarding_upward_held() and second_step_hides_notice(). Another needs its own line, with its reason, in the proof (db/99 §191), and app_can() itself wherever a record opens.';


-- ── 6 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE r record; h text; f text;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v211_bodies LOOP
    SELECT pg_temp._v211_fold(p.prosrc) INTO h FROM pg_proc p WHERE p.oid = r.fn::regprocedure;
    IF h <> r.mine THEN RAISE EXCEPTION 'db/211: % is not this file''s body after the paste (%)', r.fn, h; END IF;
  END LOOP;
  FOR r IN SELECT * FROM pg_temp._v211_policies LOOP
    h := pg_temp._v211_fold(pg_temp._v211_policy(r.tbl, r.pol));
    IF h <> r.mine THEN RAISE EXCEPTION 'db/211: the policy % on % is not this file''s after the paste (%)', r.pol, r.tbl, h; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['safeguarding_upward_held(text,uuid)', 'safeguarding_authority_held(text,uuid)'] LOOP
    SELECT p.prosrc INTO h FROM pg_proc p WHERE p.oid = f::regprocedure;
    IF h ~ '\m(app_can|safeguarding_upward)\(' OR h !~ 'app_can_held\(' THEN RAISE EXCEPTION 'db/211: % still asks for the step', f; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['app_can_list(text,uuid,text,uuid,uuid)', 'safeguarding_upward_held(text,uuid)', 'safeguarding_authority_held(text,uuid)',
                           'second_step_hides_notice(uuid)', 'second_step_notices_waiting()', 'push_notice_plain(uuid)'] LOOP
    IF NOT (SELECT prosecdef AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/211: % is not a definer with its search_path pinned', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['app_can_held(text,uuid,text,uuid,uuid)', 'second_step_passed()', 'safeguarding_upward_held(text,uuid)', 'safeguarding_authority_held(text,uuid)'] LOOP
    IF has_function_privilege('scrbrd_app', f, 'EXECUTE') THEN RAISE EXCEPTION 'db/211: the application may call %', f; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['app_can_list(text,uuid,text,uuid,uuid)', 'second_step_hides_notice(uuid)', 'second_step_notices_waiting()',
                           'notice_may_reach(uuid,uuid)', 'push_notice_plain(uuid)', 'ground_screen_names(uuid)', 'my_safeguarding_shares()',
                           'safeguarding_share_open(uuid)', 'injury_review_record(uuid,text,boolean,date,date,text)',
                           'audit_log(uuid,text[],timestamptz,timestamptz,text,integer)'] LOOP
    IF NOT has_function_privilege('scrbrd_app', f, 'EXECUTE') THEN RAISE EXCEPTION 'db/211: the application may not call %', f; END IF;
  END LOOP;
END $check$;

RESET lock_timeout;
