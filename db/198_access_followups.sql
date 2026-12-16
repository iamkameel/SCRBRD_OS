-- ══════════════════════════════════════════════════════════════════
--  198 · Guardians sign in with Google, and the platform appoints a
--        school's head
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. The follow-up to db/197, on Kameel's two calls of 17 Dec
-- 2026 (on the board), with four smaller rules beside them. Its proof is
-- db/99 §177. Every name in the proof is invented. It applies after db/197,
-- whose bodies of login_code_issue(), enrol_person() and
-- role_assignment_ends_code_sessions() it edits.
--
-- ── 1 · A guardian signs in with her own Google account (Kameel, 17 Dec) ──
--   ~ login_code_issue()  refuses `guardian_signs_in_with_google` for an
--       account that holds a guardian role, or has a guardian request waiting,
--       whoever asks, the owner's key included. Asked after office_only and
--       before has_own_sign_in, so a director of sport is still told
--       not_permitted, and a parent who has a sign-in of her own is told why
--       she needs no code. The office never gets a code for a guardian.
--   + role_assignment_guardian_no_code()  AFTER INSERT of a guardian role:
--       the account's unredeemed codes are withdrawn (expires_at = now(); the
--       code is never used), and every live session it opened since it first
--       redeemed a code somebody else issued ends (auth_session.revoked_reason
--       'guardian_role'; the CHECK is widened to take it). A guardian role
--       given after a code is therefore no way round the rule.
--   + login_code_guardian_withdraw()  the same withdrawal, for every guardian
--       at once; this file calls it once, for codes issued before it.
--   The enrol route (POST /api/users) refuses withCode for a guardian before
--   anything is written. What the parent does instead: she signs in with
--   Google, and her link comes through the school's family list (db/174),
--   her own request, or the coach's team link (db/196).
--
-- ── 2 · The platform appoints a school's head (Kameel, 17 Dec) ───────
--   ~ enrol_person()  db/197's gate (an account with no school, which signed
--       in by itself, takes a role only where it asked) is skipped when the
--       caller holds the platform's key or the owner's (a platformadmin or
--       superadmin assignment of no school) and the role is principal or
--       schooladmin, as C4 allows those two roles. Every other role, and every
--       other caller, still meets the gate.
--
-- ── 3 · A request with no verified asker is not the person's own ask ──
--   ~ enrol_person()  the gate counts a waiting request only when it was not
--       filed with no verified asker (role_request.asked_unverified, db/84).
--   - onboard_request()  (db/08, the retired signed-out sign-up; no route
--       calls it) is executable by nobody but the owner.
--
-- ── 4 · A session from another school's code ends, however old ──────
--   ~ role_assignment_ends_code_sessions()  no longer looks back only a day:
--       every code another school's office issued and the account redeemed
--       counts.
--
-- WHAT DOES NOT CHANGE. No policy; no table grant; no capability; no other
-- role's rule. A guardian's session opened before this file, from a code, is
-- not ended by it; her next sign-in is with Google.
--
-- WHO MAY CALL WHAT. role_assignment_guardian_no_code() and
-- login_code_guardian_withdraw(): nobody but the owner's own triggers and
-- this file. None of the bodies here asks a pad capability.
--
-- TO PASTE: after db/197 (the guard refuses without it), as the schema owner,
-- as one run (psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor's single run).
-- Each lock is brief; a paste that waits longer than ten seconds stops with
-- lock_timeout, changes nothing, and is run again. Safe at any time. Safe to
-- paste twice. SCHEMA FIRST: services/api/expected-migrations.json lists 198.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('role_assignment') IS NULL OR to_regclass('role_request') IS NULL
     OR to_regclass('login_code') IS NULL OR to_regclass('auth_session') IS NULL
     OR to_regclass('auth_identity') IS NULL
     OR to_regprocedure('login_code_issue(text,text,integer)') IS NULL
     OR to_regprocedure('enrol_person(text,text,text,uuid,text,uuid,text)') IS NULL
     OR to_regprocedure('role_assignment_ends_code_sessions()') IS NULL
     OR to_regprocedure('role_assignment_self_grant_ok(text,uuid)') IS NULL
     OR to_regprocedure('onboard_request(text,text,text,uuid,text,text)') IS NULL
     OR to_regprocedure('auth_holds_superadmin(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/198 needs db/08, db/81, db/85 and db/197: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_assignment'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/198: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'role_request'::regclass AND attname = 'asked_unverified' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'db/198: role_request.asked_unverified (db/84) is missing';
  END IF;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  The doors, edited in place
-- ══════════════════════════════════════════════════════════════════
-- Each body is re-emitted from the catalog with its edit (the anchor must
-- stand exactly once), md5-guarded: db/197's body, or this file's own (a
-- second paste). Settings, rights and SECURITY DEFINER are checked unchanged
-- after.
DROP TABLE IF EXISTS _db198_edits;
CREATE TEMP TABLE _db198_edits (n int, fn text, was_md5 text, mine_md5 text, a text, a2 text);
INSERT INTO _db198_edits VALUES
-- §1: no code for a guardian
(1, 'login_code_issue(text,text,integer)', '5a1f0d1944fc3fd0723377d6c3a0e0ce', 'aba51e4a65d7a0ae2477889345aa76fb',
$e$  -- db/197 (Kameel, 16 Dec 2026): an account that has ever signed in by its
$e$,
$e$  -- db/198 (Kameel, 17 Dec 2026): a guardian always signs in with her own
  -- Google account; no office is issued a code for her. An account that holds
  -- a guardian role, or has a guardian request waiting, is issued none, by
  -- anybody, the owner's key included. She signs in with Google, and her link
  -- comes through the family list, her own request, or the coach's team link.
  IF EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = v_user AND a.role = 'guardian' AND a.active)
     OR EXISTS (SELECT 1 FROM role_request q WHERE q.person_id = v_user AND q.role = 'guardian' AND q.state = 'pending') THEN
    RETURN QUERY SELECT false, 'guardian_signs_in_with_google'::text, NULL::uuid, NULL::timestamptz; RETURN;
  END IF;

  -- db/197 (Kameel, 16 Dec 2026): an account that has ever signed in by its
$e$),
-- §2 and §3: the gate for an account with no school
(2, 'enrol_person(text,text,text,uuid,text,uuid,text)', 'd4cf7ac0735cd3c4e77c9943f07bd8a0', '4237296011d96db67445de3e7c7fa09a',
$e$     AND EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = v_user)
     AND NOT EXISTS (SELECT 1 FROM role_request q
                      WHERE q.person_id = v_user AND q.role = p_role AND q.school_id = p_school
                        AND q.state = 'pending' AND (q.asked_by IS NULL OR q.asked_by = v_user))
$e$,
$e$     AND EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = v_user)
     -- db/198 (Kameel, 17 Dec 2026): the platform's key and the owner's appoint
     -- a school's principal or its office without that person asking first, as
     -- C4 allows those two roles. Nothing else, and nobody else.
     AND NOT (p_role IN ('principal', 'schooladmin')
              AND (auth_holds_superadmin(app_user_id())
                   OR EXISTS (SELECT 1 FROM role_assignment k
                               WHERE k.person_id = app_user_id() AND k.role = 'platformadmin'
                                 AND k.school_id IS NULL AND k.active
                                 AND (k.valid_from  IS NULL OR k.valid_from  <= sa_today())
                                 AND (k.valid_until IS NULL OR k.valid_until >  sa_today())
                                 AND (k.expires_at  IS NULL OR k.expires_at  >  now()))))
     AND NOT EXISTS (SELECT 1 FROM role_request q
                      WHERE q.person_id = v_user AND q.role = p_role AND q.school_id = p_school
                        AND q.state = 'pending' AND (q.asked_by IS NULL OR q.asked_by = v_user)
                        -- db/198: a request filed with no verified asker (db/84) is not her own ask.
                        AND NOT q.asked_unverified)
$e$),
-- §4: no look-back bound
(3, 'role_assignment_ends_code_sessions()', 'dcf3a55717d7df9c282ac38dfe3ea98c', 'e65f57074f92fcdb4a8476193de1df51',
$e$     AND c.used_at > now() - interval '25 hours'
$e$,
$e$     -- db/198: however long ago the code was redeemed
$e$);

DO $edits$
DECLARE e record; v_src text; v_cfg text; v_acl text; v_def text;
BEGIN
  FOR e IN SELECT * FROM _db198_edits ORDER BY n LOOP
    v_src := (SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure);
    CONTINUE WHEN md5(v_src) = e.mine_md5;   -- a second paste
    IF md5(v_src) IS DISTINCT FROM e.was_md5 THEN
      RAISE EXCEPTION 'db/198: % is neither db/197''s body nor this file''s (md5 %); factor the version now in place and move its hash', e.fn, md5(v_src);
    END IF;
    IF (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a) <> 1 THEN
      RAISE EXCEPTION 'db/198: % does not hold its anchor once', e.fn;
    END IF;
    SELECT array_to_string(p.proconfig, ','), p.proacl::text INTO v_cfg, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    v_def := replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.a2);
    EXECUTE v_def;
    IF md5((SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure)) IS DISTINCT FROM e.mine_md5
       OR (SELECT array_to_string(p.proconfig, ',') FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_cfg
       OR (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl
       OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = e.fn::regprocedure) THEN
      RAISE EXCEPTION 'db/198: % is not this file''s body (md5 %), or lost its settings, rights or definer',
        e.fn, md5((SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure));
    END IF;
  END LOOP;
END $edits$;
DROP TABLE _db198_edits;


-- ══════════════════════════════════════════════════════════════════
--  1 · A guardian role takes the codes with it
-- ══════════════════════════════════════════════════════════════════
DO $reason$
BEGIN
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
       WHERE c.conrelid = 'auth_session'::regclass AND c.conname = 'auth_session_revoked_reason_check')
     IS DISTINCT FROM 'CHECK ((revoked_reason = ANY (ARRAY[''signed_out''::text, ''role_elsewhere''::text, ''guardian_role''::text])))' THEN
    ALTER TABLE auth_session DROP CONSTRAINT IF EXISTS auth_session_revoked_reason_check;
    ALTER TABLE auth_session ADD CONSTRAINT auth_session_revoked_reason_check
      CHECK (revoked_reason IN ('signed_out', 'role_elsewhere', 'guardian_role'));
  END IF;
END $reason$;

-- Every guardian's codes not yet redeemed, withdrawn: they stop working now
-- and are never marked used. A guardian is an account holding a guardian
-- role, or with a guardian request waiting. How many were withdrawn.
CREATE OR REPLACE FUNCTION login_code_guardian_withdraw() RETURNS integer AS $$
DECLARE n integer;
BEGIN
  UPDATE login_code c SET expires_at = now()
   WHERE c.used_at IS NULL AND c.expires_at > now()
     AND (EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = c.user_id AND a.role = 'guardian' AND a.active)
          OR EXISTS (SELECT 1 FROM role_request q WHERE q.person_id = c.user_id AND q.role = 'guardian' AND q.state = 'pending'));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION login_code_guardian_withdraw() FROM PUBLIC;

-- A guardian role written, by any door: her codes not yet redeemed are
-- withdrawn, and every live session she opened since she first redeemed a
-- code somebody else issued ends. auth_session does not record which code
-- opened it (the API opens the session after the redeem), so the window is
-- the first redemption; a Google session opened after it ends too, and she
-- signs in again with Google.
CREATE OR REPLACE FUNCTION role_assignment_guardian_no_code() RETURNS trigger AS $$
DECLARE v_since timestamptz;
BEGIN
  UPDATE login_code c SET expires_at = now()
   WHERE c.user_id = NEW.person_id AND c.used_at IS NULL AND c.expires_at > now();
  SELECT min(c.used_at) INTO v_since
    FROM login_code c
   WHERE c.user_id = NEW.person_id AND c.used_at IS NOT NULL
     AND c.issued_by IS DISTINCT FROM NEW.person_id;
  IF v_since IS NOT NULL THEN
    UPDATE auth_session s
       SET revoked_at = now(), revoked_reason = 'guardian_role'
     WHERE s.user_id = NEW.person_id AND s.revoked_at IS NULL AND s.expires_at > now()
       AND s.issued_at >= v_since - interval '1 minute';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_assignment_guardian_no_code() FROM PUBLIC;
DROP TRIGGER IF EXISTS role_assignment_guardian_no_code ON role_assignment;
CREATE TRIGGER role_assignment_guardian_no_code AFTER INSERT ON role_assignment
  FOR EACH ROW WHEN (NEW.role = 'guardian')
  EXECUTE FUNCTION role_assignment_guardian_no_code();

DO $internal$
DECLARE r text; f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['login_code_guardian_withdraw()', 'role_assignment_guardian_no_code()'] LOOP
    FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END IF;
    END LOOP;
  END LOOP;
END $internal$;

-- The codes issued to guardians before this file.
DO $withdraw$
DECLARE n integer := login_code_guardian_withdraw();
BEGIN
  RAISE NOTICE 'db/198: % unredeemed code(s) of a guardian withdrawn', n;
END $withdraw$;


-- ══════════════════════════════════════════════════════════════════
--  3 · The retired sign-up's function: the owner's alone
-- ══════════════════════════════════════════════════════════════════
REVOKE ALL ON FUNCTION onboard_request(text, text, text, uuid, text, text) FROM PUBLIC;
DO $onboard$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION onboard_request(text, text, text, uuid, text, text) FROM %I', r);
    END IF;
  END LOOP;
END $onboard$;


-- ── 5 · The file's own check ───────────────────────────────────────
DO $check$
DECLARE r text; f text;
BEGIN
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
       WHERE c.conrelid = 'auth_session'::regclass AND c.conname = 'auth_session_revoked_reason_check')
     IS DISTINCT FROM 'CHECK ((revoked_reason = ANY (ARRAY[''signed_out''::text, ''role_elsewhere''::text, ''guardian_role''::text])))' THEN
    RAISE EXCEPTION 'db/198: auth_session''s reason CHECK is not this file''s';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'role_assignment'::regclass AND tgname = 'role_assignment_guardian_no_code'
                   AND tgfoid = 'role_assignment_guardian_no_code()'::regprocedure AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'db/198: the guardian trigger is missing or disabled';
  END IF;
  IF EXISTS (SELECT 1 FROM login_code c
              WHERE c.used_at IS NULL AND c.expires_at > now()
                AND (EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = c.user_id AND a.role = 'guardian' AND a.active)
                     OR EXISTS (SELECT 1 FROM role_request q WHERE q.person_id = c.user_id AND q.role = 'guardian' AND q.state = 'pending'))) THEN
    RAISE EXCEPTION 'db/198: a guardian still holds a code that works';
  END IF;
  FOREACH f IN ARRAY ARRAY['login_code_guardian_withdraw()', 'role_assignment_guardian_no_code()',
                           'onboard_request(text,text,text,uuid,text,text)'] LOOP
    IF NOT (SELECT p.prosecdef AND p.proconfig IS NOT NULL FROM pg_proc p WHERE p.oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/198: % is not a definer with its search_path pinned', f;
    END IF;
    FOREACH r IN ARRAY ARRAY['public', 'scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
      IF (r = 'public' OR to_regrole(r) IS NOT NULL) AND has_function_privilege(r, f, 'EXECUTE') THEN
        RAISE EXCEPTION 'db/198: % may call %', r, f;
      END IF;
    END LOOP;
  END LOOP;
END $check$;

RESET lock_timeout;
