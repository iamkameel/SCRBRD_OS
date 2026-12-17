-- ══════════════════════════════════════════════════════════════════
--  197 · Who may grant, end, declare and sign in: the rules held at
--        every door
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Parts 1 to 3 hold a table's policy, or a second door, to a
-- rule an earlier file already states. Parts 4 to 7 build Kameel's calls of
-- 16 Dec 2026 (on the board). Its proof is db/99 §173. Every name in the proof
-- is invented. It applies after db/196 (team invite links), whose bodies of
-- role_assignment_end() and guardian_link_revoke() it edits.
--
-- ── 1 · Availability: only the boy's own selfaccess declares for him ──
--   - role_capability ('player', 'availability.declare')
--       `player` is held across a side and names nobody (db/108), so
--       app_can('availability.declare', school, team, boy, match) passed for
--       every boy on the pupil's side. A pupil's own answer is carried by
--       `selfaccess`, which names him alone and holds availability.declare
--       (db/01). roles.mjs drops it from `player`; WITHDRAWN_SINCE_01
--       (generate-rls.mjs) keeps db/01 emitting the row it shipped.
--   + match_availability_declarant_insert, _update  (RESTRICTIVE)
--       declared_by = app_user_id(): the route always wrote the caller; now
--       the table holds every writer to it. Nothing else writes the table as
--       the application; its triggers and functions are the owner's.
--
-- ── 2 · The last link a minor has is the last the office verified ──
--   + guardian_link_stands_besides(player, assignment)   internal
--   ~ role_assignment_end()   (db/77, as db/196 left it)
--   ~ guardian_link_revoke()  (db/109, as db/196 left it)
--       db/08's rule: a minor's last verified guardian link is not ended.
--       Both doors asked it as "no more than one live link", while a link the
--       family list made (db/174) or the side's coach confirmed (db/196)
--       counted towards that number and was free to end itself. Each door now
--       asks, of a link that is neither, whether another link stands that is
--       neither. Those two kinds still end freely.
--
-- ── 3 · A role ends through its door, not round it ───────────────────
--   + role_assignment_ends_plainly(id, person, role)
--   + role_assignment_end_rules   (RESTRICTIVE, FOR UPDATE)
--       A direct UPDATE of role_assignment also needs app_may_grant_at(role,
--       school), as role_assignment_end() asks, and never reaches a
--       guardian's role, a superadmin's role (unless the caller holds one), or
--       one of the caller's own key-holding roles. Those end through
--       role_assignment_end(). A DSO's role keeps db/57's trigger and a
--       support hour db/22's constraints. assignment_subject has no UPDATE
--       policy (db/09), so the application changes no link directly.
--
-- ── 4 · Nobody grants himself a role at a school (Kameel, 16 Dec 2026) ──
--   ~ role_request_grant_as()   (db/92, the one grant door: decide_role_request,
--       enrol_person, the family list, the staff register, the pupil's yes and
--       the coach's tap all grant through it) refuses `own_request` when the
--       request's person is the decider. A list or register row naming its
--       own uploader is therefore not granted by the list; it waits for
--       somebody else.
--   ~ enrol_person()            refuses `own_request` before writing anything.
--   ~ access_request_decide()   (a coach's enquiry grant) and
--   ~ duty_link()               (a match duty becoming a role) refuse it too.
--   + role_assignment_not_own   (RESTRICTIVE, FOR INSERT) the table itself:
--       a row naming the inserting person is refused, but for the owner's key
--       writing a role of no school (role_assignment_self_grant_ok()).
--   A union's or the federation's principal naming himself its selector
--   (db/124, Q7: "the log is the check") is left as decided there, and only
--   that role at a union.
--   + role_assignment_school_named  CHECK: only superadmin, platformadmin and
--       competitionadmin belong to no school; a school-less principal or
--       physio would reach every school. NOT VALID, with the rows named, if
--       any row on the record breaks it; nothing is deleted.
--
-- ── 5 · A code only for an account with no sign-in of its own ───────
--   ~ login_code_issue()  refuses `has_own_sign_in` for an account that has
--       ever had a sign-in of its own (an auth_identity, live or removed;
--       Kameel, 16 Dec 2026: the office may not issue a login code for an
--       account that signs in with Google), after office_only. The owner's
--       key is not refused: it is the recovery path of last resort. A lost
--       Google account comes back through a new sign-in the office confirms
--       (pending_claim_confirm(), db/81). auth_office_refusal() is untouched:
--       it also decides who may disable an account or read its sign-ins.
--
-- ── 6 · What the platform appoints at a school (Kameel, 16 Dec 2026) ──
--   ~ app_may_grant_at() and its twin app_may_grant_at_for() (db/92, the
--       register's and the family list's): a platformadmin's assignment (no
--       school) grants only `principal` and `schooladmin`, and only at a
--       school; anything else there is a support hour (db/22). The owner's key
--       (superadmin) is not narrowed.
--   - role_grantable rows of platformadmin but principal and schooladmin
--       (roles.mjs: GRANTABLE_ROLES; generate-rls.mjs: GRANTS_WITHDRAWN_SINCE_01
--       keeps db/01's rows). What belongs to no school (platformadmin,
--       competitionadmin) is now the owner's key's to appoint.
--   + role_platform_notice(), and two triggers that call it: a principal or
--       a school office appointed at a school by the platform (the platform's
--       key or the owner's, not a support hour), whether written directly,
--       through a grant door, or by a staff-register row the platform uploaded
--       being claimed, tells each live principal of that school.
--
-- ── 7 · An account with no school takes a role only where it asked ──
--   ~ enrol_person()  an existing account that belongs to no school (one that
--       signed up by itself) is given a role, and a school, only on a request
--       of its own waiting at that school for that role; otherwise
--       `asks_from_own_account`: the person asks from their own account, and
--       the request waits in Requests. A new person, and an account already at
--       this school, are enrolled as before.
--   + role_assignment_ends_code_sessions()  AFTER INSERT: when an account
--       gains a role at a school (not a support hour), every live session it
--       opened since redeeming, in the last day, a code that an office of
--       another school issued ends (auth_session.revoked_reason
--       'role_elsewhere'; the CHECK is widened to take it). A code from the
--       platform or the owner's key (an issuer of no school) is left alone.
--
-- WHAT DOES NOT CHANGE. No other role's capabilities; no generated policy;
-- no table grant; auth_office_refusal() untouched.
--
-- WHO MAY CALL WHAT. guardian_link_stands_besides(), role_platform_notice()
-- and the three trigger functions: nobody but the owner's own doors and
-- triggers. role_assignment_ends_plainly() and role_assignment_self_grant_ok():
-- scrbrd_app alone, because a policy's function runs as the reader.
--
-- TO PASTE: after db/196 (the guard refuses without it), as the schema owner,
-- as one run (psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor's single run).
-- Each lock is brief; a paste that waits longer than ten seconds stops with
-- lock_timeout, changes nothing, and is run again. Safe at any time. Safe to
-- paste twice. SCHEMA FIRST: services/api/expected-migrations.json lists 197.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('match_availability') IS NULL OR to_regclass('role_assignment') IS NULL
     OR to_regclass('auth_session') IS NULL OR to_regclass('login_code') IS NULL
     OR to_regclass('auth_identity') IS NULL OR to_regclass('support_access') IS NULL
     OR to_regclass('pupil_claim') IS NULL OR to_regclass('pending_claim') IS NULL
     OR to_regprocedure('role_assignment_end(uuid,text)') IS NULL
     OR to_regprocedure('guardian_link_revoke(uuid,text,text)') IS NULL
     OR to_regprocedure('role_request_grant_as(uuid,uuid,text,uuid,text)') IS NULL
     OR to_regprocedure('enrol_person(text,text,text,uuid,text,uuid,text)') IS NULL
     OR to_regprocedure('access_request_decide(uuid,boolean,text,integer)') IS NULL
     OR to_regprocedure('duty_link(uuid)') IS NULL
     OR to_regprocedure('login_code_issue(text,text,integer)') IS NULL
     OR to_regprocedure('family_register_made(uuid,uuid)') IS NULL
     OR to_regprocedure('team_invite_made(uuid,uuid)') IS NULL
     OR to_regprocedure('app_may_grant_at(text,uuid)') IS NULL
     OR to_regprocedure('auth_holds_superadmin(uuid)') IS NULL
     OR to_regprocedure('institution_is_union(uuid)') IS NULL
     OR to_regprocedure('role_words(text)') IS NULL THEN
    RAISE EXCEPTION 'db/197 needs db/22, db/77, db/81, db/85, db/92, db/109, db/124, db/174, db/191 and db/196: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_assignment'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/197: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'match_availability'::regclass AND attname = 'declared_by' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'role_assignment'::regclass AND attname = 'created_by' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'login_code'::regclass AND attname = 'issued_by' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'db/197: a column it reads is missing (match_availability.declared_by, role_assignment.created_by, login_code.issued_by)';
  END IF;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · Availability: only the boy's own selfaccess declares for him
-- ══════════════════════════════════════════════════════════════════
DELETE FROM role_capability WHERE role = 'player' AND capability = 'availability.declare';

DO $declarant$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'match_availability'::regclass AND polname = 'match_availability_declarant_insert') THEN
    CREATE POLICY match_availability_declarant_insert ON match_availability AS RESTRICTIVE
      FOR INSERT WITH CHECK (declared_by = app_user_id());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'match_availability'::regclass AND polname = 'match_availability_declarant_update') THEN
    CREATE POLICY match_availability_declarant_update ON match_availability AS RESTRICTIVE
      FOR UPDATE USING (true) WITH CHECK (declared_by = app_user_id());
  END IF;
END $declarant$;


-- ══════════════════════════════════════════════════════════════════
--  2 · The last link a minor has is the last the office verified
-- ══════════════════════════════════════════════════════════════════
-- Does another guardian link of this child stand, verified and live, on an
-- active guardian assignment other than p_assignment, that neither the family
-- list (db/174) nor a coach's tap through a team link (db/196) made?
CREATE OR REPLACE FUNCTION guardian_link_stands_besides(p_player uuid, p_assignment uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1
      FROM assignment_subject g
      JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian'
     WHERE g.player_id = p_player
       AND g.assignment_id <> p_assignment
       AND g.verification_state = 'verified'
       AND g.valid_from <= sa_today()
       AND (g.valid_until IS NULL OR g.valid_until > sa_today())
       AND a.active
       AND (a.valid_until IS NULL OR a.valid_until > sa_today())
       AND NOT family_register_made(g.assignment_id, g.player_id)
       AND NOT team_invite_made(g.assignment_id, g.player_id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION guardian_link_stands_besides(uuid, uuid) FROM PUBLIC;
DO $internal$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION guardian_link_stands_besides(uuid, uuid) FROM %I', r);
    END IF;
  END LOOP;
END $internal$;


-- ══════════════════════════════════════════════════════════════════
--  The doors, edited in place
-- ══════════════════════════════════════════════════════════════════
-- Each body is re-emitted from the catalog with its edits (each anchor must
-- stand exactly once), md5-guarded: the body before this file, or this
-- file's own (a second paste). Settings, rights and SECURITY DEFINER are
-- checked unchanged after.
DROP TABLE IF EXISTS _db197_edits;
CREATE TEMP TABLE _db197_edits (n int, fn text, was_md5 text, mine_md5 text, a text, a2 text);
INSERT INTO _db197_edits VALUES
-- §2: the last link (role_assignment_end, as db/196 left it)
(1, 'role_assignment_end(uuid,text)', 'a2a6d33d2d4aee9ef8f0fd23ef6f4f01', 'fbacbd1c1eec645dca7328a57d2f68c1',
$e$       AND s.is_minor AND s.live_links <= 1
$e$,
$e$       AND s.is_minor
       -- db/197: no other link stands that the office verified (a list-made or coach-confirmed one does not count).
       AND NOT guardian_link_stands_besides(g.player_id, a.id)
$e$),
-- §2: the last link (guardian_link_revoke, as db/196 left it)
(2, 'guardian_link_revoke(uuid,text,text)', 'bde180f6573ffa3e451f4a80f6ddf661', '7887c185c7e2f69f63ec0f560439b07b',
$e$     AND coalesce(v_minor, true) AND coalesce(v_live, 0) <= 1
$e$,
$e$     AND coalesce(v_minor, true)
     -- db/197: no other link stands that the office verified (a list-made or coach-confirmed one does not count).
     AND NOT guardian_link_stands_besides(g.player_id, g.assignment_id)
$e$),
-- §4: the one grant door
(3, 'role_request_grant_as(uuid,uuid,text,uuid,text)', '15257eaa212d8aad3c2f70379fc7b883', '59657ce304e3b41c2504a0bbbfa4bed0',
$e$  IF r.state <> 'pending' THEN RETURN QUERY SELECT false, 'already_decided', NULL::uuid; RETURN; END IF;
$e$,
$e$  IF r.state <> 'pending' THEN RETURN QUERY SELECT false, 'already_decided', NULL::uuid; RETURN; END IF;
  -- db/197 (Kameel, 16 Dec 2026): nobody grants himself a role at a school;
  -- somebody else decides. A union's principal naming himself its selector
  -- (db/124 Q7) stands as decided there, and nothing else at a union.
  IF r.person_id = p_decider AND NOT (r.role = 'unionselector' AND institution_is_union(r.school_id)) THEN
    RETURN QUERY SELECT false, 'own_request', NULL::uuid; RETURN;
  END IF;
$e$),
-- §4 and §7: enrolling
(4, 'enrol_person(text,text,text,uuid,text,uuid,text)', '9d436b9aa67288f14af959834ec4b86a', 'd4cf7ac0735cd3c4e77c9943f07bd8a0',
$e$    RETURN QUERY SELECT false, 'email_belongs_to_another_school', NULL::uuid, NULL::uuid; RETURN;
  END IF;
$e$,
$e$    RETURN QUERY SELECT false, 'email_belongs_to_another_school', NULL::uuid, NULL::uuid; RETURN;
  END IF;
  -- db/197 (Kameel, 16 Dec 2026): nobody enrols himself; somebody else decides.
  IF v_user IS NOT NULL AND v_user = app_user_id() AND NOT (p_role = 'unionselector' AND institution_is_union(p_school)) THEN
    RETURN QUERY SELECT false, 'own_request', NULL::uuid, NULL::uuid; RETURN;
  END IF;
  -- db/197: an account that signed up by itself (a sign-in of its own) and
  -- belongs to no school is given a role, and a school, only where it asked
  -- this school itself: a request for this role waiting here, or, for a
  -- pupil's role (player, selfaccess), a pupil claim of its own made here
  -- (db/168, whatever the office answered).
  -- Otherwise the person asks from their own account, and the request waits
  -- in Requests. An account the office made has no sign-in of its own and is
  -- enrolled as before.
  IF v_user IS NOT NULL AND v_school IS NULL
     AND EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = v_user)
     AND NOT EXISTS (SELECT 1 FROM role_request q
                      WHERE q.person_id = v_user AND q.role = p_role AND q.school_id = p_school
                        AND q.state = 'pending' AND (q.asked_by IS NULL OR q.asked_by = v_user))
     AND NOT (p_role IN ('player', 'selfaccess')
              AND EXISTS (SELECT 1 FROM pupil_claim pc WHERE pc.user_id = v_user AND pc.school_id = p_school)) THEN
    RETURN QUERY SELECT false, 'asks_from_own_account', NULL::uuid, NULL::uuid; RETURN;
  END IF;
$e$),
-- §4: a coach's enquiry grant
(5, 'access_request_decide(uuid,boolean,text,integer)', '0123d89b8989a1f5e10bda42dbfca095', '943c9c467f7d5ce01aef8654115dc4d6',
$e$  IF NOT p_grant THEN
$e$,
$e$  -- db/197 (Kameel, 16 Dec 2026): nobody grants himself a role; somebody else decides.
  IF p_grant AND r.requested_by = app_user_id() THEN
    RETURN QUERY SELECT false, 'own_request', NULL::uuid; RETURN;
  END IF;
  IF NOT p_grant THEN
$e$),
-- §4: a duty becoming a role
(6, 'duty_link(uuid)', '4edba067b557f8f87d91003b40a58a19', 'dd9e059b1a14c96daacb43342561c1d9',
$e$  IF d.withdrawn THEN RETURN QUERY SELECT false, 'duty_withdrawn', NULL::uuid; RETURN; END IF;
$e$,
$e$  IF d.withdrawn THEN RETURN QUERY SELECT false, 'duty_withdrawn', NULL::uuid; RETURN; END IF;
  -- db/197 (Kameel, 16 Dec 2026): nobody turns his own duty into a role; somebody else does.
  IF d.person_id = app_user_id() THEN
    RETURN QUERY SELECT false, 'own_request', NULL::uuid; RETURN;
  END IF;
$e$),
-- §5: no office code for an account that has had a sign-in of its own
(7, 'login_code_issue(text,text,integer)', '00f73eb34db60de425af7df1d980f789', '5a1f0d1944fc3fd0723377d6c3a0e0ce',
$e$    RETURN QUERY SELECT false, 'office_only'::text, NULL::uuid, NULL::timestamptz; RETURN;
  END IF;
$e$,
$e$    RETURN QUERY SELECT false, 'office_only'::text, NULL::uuid, NULL::timestamptz; RETURN;
  END IF;

  -- db/197 (Kameel, 16 Dec 2026): an account that has ever signed in by its
  -- own means (an auth_identity, live or since removed: Google, or another it
  -- linked) is issued no code by an office. Asked after office_only, so the
  -- answer about a pupil's account is the office's rule. A lost Google
  -- account comes back through a new sign-in the office confirms
  -- (pending_claim_confirm(), db/81), not through a code. The owner's key
  -- (superadmin) is not refused: it is the recovery path of last resort.
  -- A code that completes the person's own claim waiting here still goes: a
  -- sign-in claim of theirs not yet resolved (pending_claim, db/81), or a
  -- pupil claim of his at this school with the office or recognised (db/168).
  IF EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = v_user)
     AND NOT auth_holds_superadmin(app_user_id())
     AND NOT EXISTS (SELECT 1 FROM pending_claim pc WHERE pc.user_id = v_user AND pc.resolved_at IS NULL)
     AND NOT EXISTS (SELECT 1 FROM pupil_claim pl WHERE pl.user_id = v_user AND pl.school_id = v_school
                        AND pl.state IN ('with_office', 'recognised')) THEN
    RETURN QUERY SELECT false, 'has_own_sign_in'::text, NULL::uuid, NULL::timestamptz; RETURN;
  END IF;
$e$),
-- §6: what the platform appoints at a school
(8, 'app_may_grant_at(text,uuid)', '843a6366d03bbfca0fa04a5aeab15dea', 'b55135bf0622eb9d1b35721677bad5ea',
$e$       AND (a.school_id IS NULL OR (p_school IS NOT NULL AND a.school_id = p_school))
$e$,
$e$       AND (a.school_id IS NULL OR (p_school IS NOT NULL AND a.school_id = p_school))
       -- db/197 (Kameel, 16 Dec 2026): the platform appoints a school's
       -- principal and its office alone, and only at that school; anything else
       -- there is a support hour, and nothing that belongs to no school.
       AND NOT (a.role = 'platformadmin' AND a.school_id IS NULL
                AND (p_school IS NULL OR p_role NOT IN ('principal', 'schooladmin')))
$e$),
-- §6: its twin, asked about another person (db/92: the register, the family list)
(9, 'app_may_grant_at_for(uuid,text,uuid)', 'd255fd980f027e18a74e90db0fd525bb', '44d3a7b9367c86c7c6004a01924e8c08',
$e$       AND (a.school_id IS NULL OR (p_school IS NOT NULL AND a.school_id = p_school))
$e$,
$e$       AND (a.school_id IS NULL OR (p_school IS NOT NULL AND a.school_id = p_school))
       -- db/197 (Kameel, 16 Dec 2026): the platform appoints a school's
       -- principal and its office alone, and only at that school; anything else
       -- there is a support hour, and nothing that belongs to no school.
       AND NOT (a.role = 'platformadmin' AND a.school_id IS NULL
                AND (p_school IS NULL OR p_role NOT IN ('principal', 'schooladmin')))
$e$);

DO $edits$
DECLARE e record; v_src text; v_cfg text; v_acl text; v_def text;
BEGIN
  FOR e IN SELECT * FROM _db197_edits ORDER BY n LOOP
    v_src := (SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure);
    CONTINUE WHEN md5(v_src) = e.mine_md5;   -- a second paste
    IF md5(v_src) IS DISTINCT FROM e.was_md5 THEN
      RAISE EXCEPTION 'db/197: % is neither the body before this file nor this file''s (md5 %); factor the version now in place and move its hash', e.fn, md5(v_src);
    END IF;
    IF (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a) <> 1 THEN
      RAISE EXCEPTION 'db/197: % does not hold its anchor once', e.fn;
    END IF;
    SELECT array_to_string(p.proconfig, ','), p.proacl::text INTO v_cfg, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    v_def := replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.a2);
    EXECUTE v_def;
    IF md5((SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure)) IS DISTINCT FROM e.mine_md5
       OR (SELECT array_to_string(p.proconfig, ',') FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_cfg
       OR (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl
       OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = e.fn::regprocedure) THEN
      RAISE EXCEPTION 'db/197: % is not this file''s body, or lost its settings, rights or definer', e.fn;
    END IF;
  END LOOP;
END $edits$;
DROP TABLE _db197_edits;


-- ══════════════════════════════════════════════════════════════════
--  3 · A role ends through its door, not round it
-- ══════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION role_assignment_ends_plainly(p_id uuid, p_person uuid, p_role text) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL
     -- the owner's key and every superadmin role; a guardian's (the last-link
     -- rule, and its links end with it)
     AND p_role NOT IN ('superadmin', 'guardian')
     -- a key of the caller's own (the last-admin rule)
     AND NOT (p_person = app_user_id()
              AND EXISTS (SELECT 1 FROM role_capability rc WHERE rc.role = p_role AND rc.capability = 'user.role.assign'))
     -- a superadmin's roles, only by a superadmin
     AND (NOT auth_holds_superadmin(p_person) OR auth_holds_superadmin(app_user_id()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_assignment_ends_plainly(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION role_assignment_ends_plainly(uuid, uuid, text) TO scrbrd_app;

DO $ending$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'role_assignment'::regclass AND polname = 'role_assignment_end_rules') THEN
    CREATE POLICY role_assignment_end_rules ON role_assignment AS RESTRICTIVE
      FOR UPDATE USING (app_may_grant_at(role, school_id) AND role_assignment_ends_plainly(id, person_id, role))
                 WITH CHECK (app_may_grant_at(role, school_id));
  END IF;
END $ending$;


-- ══════════════════════════════════════════════════════════════════
--  4 · Nobody grants himself a role at a school: the table itself
-- ══════════════════════════════════════════════════════════════════
-- The grant doors above are definers and are not asked this; it is the
-- application's own INSERT (role_assignment_write, db/01) that is. The
-- exceptions: the owner's key writing a role that belongs to no school, and
-- a union's principal naming himself its selector (db/124 Q7). Asked as the
-- reader, so the application may call it; it answers only about the caller.
CREATE OR REPLACE FUNCTION role_assignment_self_grant_ok(p_role text, p_school uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND (
         (p_school IS NULL AND auth_holds_superadmin(app_user_id()))
      OR (p_role = 'unionselector' AND p_school IS NOT NULL AND institution_is_union(p_school)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_assignment_self_grant_ok(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION role_assignment_self_grant_ok(text, uuid) TO scrbrd_app;

DO $notown$
BEGIN
  DROP POLICY IF EXISTS role_assignment_not_own ON role_assignment;
  CREATE POLICY role_assignment_not_own ON role_assignment AS RESTRICTIVE
    FOR INSERT WITH CHECK (person_id IS DISTINCT FROM app_user_id() OR role_assignment_self_grant_ok(role, school_id));
END $notown$;

-- Only the platform's own roles belong to no school (Kameel, 16 Dec 2026):
-- a school-less principal or physio would reach every school. Validated
-- when every row on the record keeps it; otherwise added NOT VALID, so new
-- rows keep it from now, and the rows that do not are named for the owner
-- to look at. Nothing is deleted.
DO $schoolnamed$
DECLARE v text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'role_assignment'::regclass AND conname = 'role_assignment_school_named') THEN
    SELECT string_agg(a.id::text || ' (' || a.role || CASE WHEN a.active THEN ', active' ELSE ', ended' END || ')', '; ' ORDER BY a.role, a.id)
      INTO v FROM role_assignment a
     WHERE a.school_id IS NULL AND a.role NOT IN ('superadmin', 'platformadmin', 'competitionadmin');
    IF v IS NULL THEN
      ALTER TABLE role_assignment ADD CONSTRAINT role_assignment_school_named
        CHECK (school_id IS NOT NULL OR role IN ('superadmin', 'platformadmin', 'competitionadmin'));
    ELSE
      ALTER TABLE role_assignment ADD CONSTRAINT role_assignment_school_named
        CHECK (school_id IS NOT NULL OR role IN ('superadmin', 'platformadmin', 'competitionadmin')) NOT VALID;
      RAISE WARNING 'db/197: role_assignment_school_named added NOT VALID; rows with no school that keep a school''s role: %', v;
    END IF;
  END IF;
END $schoolnamed$;


-- ══════════════════════════════════════════════════════════════════
--  6 · What the platform appoints at a school
-- ══════════════════════════════════════════════════════════════════
DELETE FROM role_grantable
 WHERE granter = 'platformadmin' AND role NOT IN ('principal', 'schooladmin');

-- A principal or a school office appointed at a school by the platform's key
-- or the owner's (not a support hour, which carries an hour hand and its own
-- record): each live principal of that school is told, by role, school and
-- date. p_granter is who appointed: the inserting person for a direct INSERT
-- or a grant door the platform called, the uploader for a staff-register row
-- claimed (register_claim(), db/92, grants as the uploader). Where the school
-- has no other principal, nobody is told; role_assignment.created_by stands.
CREATE OR REPLACE FUNCTION role_platform_notice(p_assignment uuid, p_granter uuid) RETURNS void AS $$
DECLARE a role_assignment%ROWTYPE; v_name text; v_who text; p uuid;
BEGIN
  SELECT * INTO a FROM role_assignment x WHERE x.id = p_assignment;
  IF NOT FOUND OR a.school_id IS NULL OR a.expires_at IS NOT NULL OR a.role NOT IN ('principal', 'schooladmin')
     OR p_granter IS NULL OR NOT EXISTS (
       SELECT 1 FROM role_assignment g
        WHERE g.person_id = p_granter AND g.school_id IS NULL AND g.active
          AND g.role IN ('platformadmin', 'superadmin')
          AND (g.valid_from  IS NULL OR g.valid_from  <= sa_today())
          AND (g.valid_until IS NULL OR g.valid_until >  sa_today())
          AND (g.expires_at  IS NULL OR g.expires_at  >  now())) THEN
    RETURN;
  END IF;
  SELECT s.name INTO v_name FROM school s WHERE s.id = a.school_id;
  SELECT u.name INTO v_who FROM app_user u WHERE u.id = a.person_id;
  FOR p IN
    SELECT DISTINCT x.person_id FROM role_assignment x
     WHERE x.school_id = a.school_id AND x.role = 'principal' AND x.active AND x.person_id <> a.person_id
       AND (x.valid_from  IS NULL OR x.valid_from  <= sa_today())
       AND (x.valid_until IS NULL OR x.valid_until >  sa_today())
       AND (x.expires_at  IS NULL OR x.expires_at  >  now())
  LOOP
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id)
    VALUES (a.school_id, NULL, 'school', 'system', 'medium', 'An appointment made by the platform',
            coalesce(v_who, 'Somebody') || ' was appointed ' || role_words(a.role) || ' at '
              || coalesce(v_name, 'your school') || ' by the SCRBRD platform on '
              || to_char(sa_today(), 'FMDD FMMonth YYYY')
              || '. If the school did not ask for this, end the role on People and tell SCRBRD.',
            'news.read', false, 'system', a.id, p);
  END LOOP;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_platform_notice(uuid, uuid) FROM PUBLIC;
DO $internal$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION role_platform_notice(uuid, uuid) FROM %I', r);
    END IF;
  END LOOP;
END $internal$;

-- Every appointment written: the inserting person as the granter.
CREATE OR REPLACE FUNCTION role_assignment_platform_notice() RETURNS trigger AS $$
BEGIN
  PERFORM role_platform_notice(NEW.id, NEW.created_by);
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_assignment_platform_notice() FROM PUBLIC;
DO $internal$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION role_assignment_platform_notice() FROM %I', r);
    END IF;
  END LOOP;
END $internal$;
DROP TRIGGER IF EXISTS role_assignment_platform_notice ON role_assignment;
CREATE TRIGGER role_assignment_platform_notice AFTER INSERT ON role_assignment
  FOR EACH ROW WHEN (NEW.school_id IS NOT NULL AND NEW.expires_at IS NULL AND NEW.role IN ('principal', 'schooladmin'))
  EXECUTE FUNCTION role_assignment_platform_notice();

-- A request granted on another's word (a staff-register row the platform
-- uploaded, claimed by its person): its decider as the granter, unless the
-- appointment's own writer already was the platform (told above, once).
CREATE OR REPLACE FUNCTION role_request_platform_notice() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM role_assignment a WHERE a.id = NEW.assignment_id AND a.created_by IS NOT DISTINCT FROM NEW.decided_by) THEN
    PERFORM role_platform_notice(NEW.assignment_id, NEW.decided_by);
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_request_platform_notice() FROM PUBLIC;
DO $internal$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION role_request_platform_notice() FROM %I', r);
    END IF;
  END LOOP;
END $internal$;
DROP TRIGGER IF EXISTS role_request_platform_notice ON role_request;
CREATE TRIGGER role_request_platform_notice AFTER UPDATE OF state ON role_request
  FOR EACH ROW WHEN (OLD.state = 'pending' AND NEW.state = 'granted' AND NEW.assignment_id IS NOT NULL
                     AND NEW.role IN ('principal', 'schooladmin'))
  EXECUTE FUNCTION role_request_platform_notice();


-- ══════════════════════════════════════════════════════════════════
--  7 · A session from another school's code ends with a role here
-- ══════════════════════════════════════════════════════════════════
DO $reason$
BEGIN
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
       WHERE c.conrelid = 'auth_session'::regclass AND c.conname = 'auth_session_revoked_reason_check')
     IS DISTINCT FROM 'CHECK ((revoked_reason = ANY (ARRAY[''signed_out''::text, ''role_elsewhere''::text])))' THEN
    ALTER TABLE auth_session DROP CONSTRAINT IF EXISTS auth_session_revoked_reason_check;
    ALTER TABLE auth_session ADD CONSTRAINT auth_session_revoked_reason_check
      CHECK (revoked_reason IN ('signed_out', 'role_elsewhere'));
  END IF;
END $reason$;

-- An account that gains a role at a school (not a support hour): every live
-- session it opened since redeeming, in the last day, a code that an office
-- of ANOTHER school issued ends; it signs in again by its own means. A code
-- from its own school's office, or from the platform or the owner's key (an
-- issuer of no school: how the platform's own people are set up), is left
-- alone. auth_session does not record which code opened it (the API opens
-- the session after the redeem), so the window is the code's redemption.
CREATE OR REPLACE FUNCTION role_assignment_ends_code_sessions() RETURNS trigger AS $$
DECLARE v_since timestamptz;
BEGIN
  SELECT min(c.used_at) INTO v_since
    FROM login_code c
    JOIN app_user iu ON iu.id = c.issued_by
   WHERE c.user_id = NEW.person_id AND c.used_at IS NOT NULL
     AND c.issued_by <> NEW.person_id
     AND c.used_at > now() - interval '25 hours'
     AND iu.school_id IS NOT NULL AND iu.school_id <> NEW.school_id
     -- an issuer holding the platform's key or the owner's is not another school's office
     AND NOT EXISTS (SELECT 1 FROM role_assignment g
                      WHERE g.person_id = c.issued_by AND g.school_id IS NULL AND g.active
                        AND g.role IN ('platformadmin', 'superadmin'));
  IF v_since IS NULL THEN RETURN NULL; END IF;
  UPDATE auth_session s
     SET revoked_at = now(), revoked_reason = 'role_elsewhere'
   WHERE s.user_id = NEW.person_id AND s.revoked_at IS NULL AND s.expires_at > now()
     AND s.issued_at >= v_since - interval '1 minute';
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_assignment_ends_code_sessions() FROM PUBLIC;
DO $internal$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION role_assignment_ends_code_sessions() FROM %I', r);
    END IF;
  END LOOP;
END $internal$;
DROP TRIGGER IF EXISTS role_assignment_ends_code_sessions ON role_assignment;
CREATE TRIGGER role_assignment_ends_code_sessions AFTER INSERT ON role_assignment
  FOR EACH ROW WHEN (NEW.school_id IS NOT NULL AND NEW.expires_at IS NULL)
  EXECUTE FUNCTION role_assignment_ends_code_sessions();


-- ── 8 · The file's own check ───────────────────────────────────────
DO $check$
DECLARE r text; f text;
BEGIN
  IF EXISTS (SELECT 1 FROM role_capability WHERE role = 'player' AND capability = 'availability.declare')
     OR NOT EXISTS (SELECT 1 FROM role_capability WHERE role = 'selfaccess' AND capability = 'availability.declare') THEN
    RAISE EXCEPTION 'db/197: availability.declare is not selfaccess''s alone among a pupil''s two roles';
  END IF;
  IF (SELECT string_agg(policyname || ':' || permissive || ':' || cmd, ',' ORDER BY policyname) FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'match_availability' AND policyname LIKE 'match_availability_declarant_%')
       IS DISTINCT FROM 'match_availability_declarant_insert:RESTRICTIVE:INSERT,match_availability_declarant_update:RESTRICTIVE:UPDATE' THEN
    RAISE EXCEPTION 'db/197: match_availability''s declarant policies are not this file''s two';
  END IF;
  IF (SELECT string_agg(policyname || ':' || cmd, ',' ORDER BY policyname) FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'role_assignment' AND permissive = 'RESTRICTIVE' AND policyname LIKE 'role_assignment_%')
       IS DISTINCT FROM 'role_assignment_end_rules:UPDATE,role_assignment_not_own:INSERT' THEN
    RAISE EXCEPTION 'db/197: role_assignment''s restrictive policies are not this file''s two';
  END IF;
  IF (SELECT string_agg(role, ',' ORDER BY role) FROM role_grantable WHERE granter = 'platformadmin')
       IS DISTINCT FROM 'principal,schooladmin' THEN
    RAISE EXCEPTION 'db/197: the platform''s grantable roles are not this file''s two';
  END IF;
  FOREACH f IN ARRAY ARRAY['guardian_link_stands_besides(uuid,uuid)', 'role_assignment_platform_notice()',
                           'role_assignment_ends_code_sessions()', 'role_assignment_ends_plainly(uuid,uuid,text)',
                           'role_platform_notice(uuid,uuid)', 'role_request_platform_notice()',
                           'role_assignment_self_grant_ok(text,uuid)'] LOOP
    IF has_function_privilege('public', f, 'EXECUTE')
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE')
          <> (f IN ('role_assignment_ends_plainly(uuid,uuid,text)', 'role_assignment_self_grant_ok(text,uuid)')) THEN
      RAISE EXCEPTION 'db/197: %''s rights are not this file''s', f;
    END IF;
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL AND has_function_privilege(r, f, 'EXECUTE') THEN
        RAISE EXCEPTION 'db/197: % may call %', r, f;
      END IF;
    END LOOP;
  END LOOP;
END $check$;

RESET lock_timeout;
