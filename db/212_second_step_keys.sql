-- ══════════════════════════════════════════════════════════════════
--  212 · The second sign-in step: keys, and who confirms them
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. db/209 reads the step's state; this is what sets it: a passkey
-- set up and confirmed on a call, passed, lost; printed codes; and the owner
-- turning the step on. OFF UNTIL HE DOES: second_step_switch still ships empty,
-- and while it is empty no answer changes. Setting up and confirming work while
-- it is off, because these functions read the session's stamp and not the state.
--
-- WHAT THIS ADDS
--   1. The rest of second_step_key and second_step_confirmation, and three tables:
--        second_step_code       eight printed codes a person
--        second_step_challenge  what a session was asked to sign: five minutes, one use
--        second_step_try        wrong tries, and until when codes are locked
--      A key is made `waiting`, and stops waiting with its first confirmation, which
--      ends the key it replaces. One of each a person, by two unique indexes.
--      A confirmation is never deleted.
--   2. Two checks learn the reason `second_step_key_ended` (auth_epoch's and
--      pad_resume_credential's). A key that ends as `lost` or `refused` ends every
--      session of that person, and the pad's credential. One that ends as `replaced`
--      signs nobody out and ends no pad: her sessions have not passed, and that is all.
--   3. The functions. Those the API calls:
--        second_step_challenge_start  second_step_key_mine     second_step_pass
--        second_step_key_record       second_step_digits_renew second_step_lock
--        second_step_waiting          second_step_confirm      second_step_refuse
--        second_step_codes_print      second_step_code_use
--        second_step_lost             second_step_lost_for
--        second_step_owner_confirm    second_step_turn_on
--        second_step_mine_roles
--      SQL checks no signature: each function's comment says what the API must have
--      checked first. p_session is always the id in the caller's own signed token.
--   4. A role given again starts waiting (a trigger on role_assignment).
--
-- WHO CONFIRMS (second_step_confirm_refusal())
--   medical, schooladmin, sportsadmin, directorofsport   the school's principal; the owner
--                                                        where every principal there is ruled
--                                                        out, or while there is none at all
--   principal, platformadmin, competitionadmin           the owner
--   superadmin                                           a second one; if none can, the owner's key secret
--   dso, the first there ever                            the owner
--   dso, after that                                      another confirmed DSO there
--   dso, at a school with two and neither confirmed as its DSO  the union's confirmed DSO
--   dso, at a union or the federation, no other there able      the owner; its office is told
--   any other role                                       nobody, until a file says who
-- The confirmer holds that role confirmed, passed by key within 15 minutes, and is
-- ruled out for: herself; an appointment she made or decided; a person whose sign-in
-- code she issued, or whose sign-in she confirmed, in the last 30 days. An appointment
-- does not hold the owner while he is the only one; the other three do, and his list
-- says why (Kameel, 24 Dec 2026).
-- second_step_confirmer() is the same table, asked the other way: whose call to wait for.
--
-- THE UNION here is the body school_union() answers: the province's, and the federation
-- where the province has none. Neither has a principal: turning the step on there wants
-- two confirmed DSOs and nobody else.
--
-- WHO SWITCHES OFF A LOST PHONE (second_step_lost_for()): whoever could confirm it
-- today; and, for a school's DSO, the union's confirmed DSO, on a call, with both the
-- school's DSOs told each time (Kameel, 24 Dec 2026).
--
-- ANSWERS, NOT ERRORS. Every function answers (ok, reason, …). A wrong try is
-- counted in the caller's transaction, so THE API MUST COMMIT an answer of ok = false.
--
-- HASHES ONLY. A code, the six digits, a challenge and the owner's secret arrive
-- already hashed (HMAC-SHA-256 with the server's secret, as magicHash() does for a
-- sign-in code), 64 hex characters by CHECK; second_step_same() compares them.
--
-- TWO AT ONCE
--   one challenge, two passes       the row's own lock in second_step_challenge_take()
--   one code, twice                 the person's row, locked (second_step_hold())
--   two confirmers                  the same, and second_step_confirmation_one_live
--   two DSOs of one school at once  the school's row, locked before the person's
--   the owner's secret, twice       second_step_confirmation_one_secret
--
-- THE LOG is access_log: resource `second_step`, or `safeguarding.second_step` for
-- anyone who holds a DSO appointment, filed at the school of that appointment, which
-- access_log_safeguarding_hidden (db/57) and audit_log() keep to its DSOs. `fields`
-- says what happened, then the role; never a code, a digit or a hash.
--
-- TO PASTE: after db/209 and db/211, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). It locks four tables every request reads, for a
-- moment and before it changes anything. "deadlock detected" means nothing changed:
-- paste it again. Safe to paste twice. db/85 and db/209 can
-- be pasted again after it. SCHEMA FIRST: services/api/expected-migrations.json lists
-- 212. Its proof is db/99 §190.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('second_step_confirmation') IS NULL OR to_regprocedure('second_step_exempt(text)') IS NULL THEN
    RAISE EXCEPTION 'db/212 needs db/209: paste it first';
  END IF;
  IF to_regprocedure('app_can_list(text,uuid,text,uuid,uuid)') IS NULL OR to_regprocedure('second_step_passed()') IS NULL THEN
    RAISE EXCEPTION 'db/212 needs db/211: paste it first';
  END IF;
  IF to_regprocedure('auth_epoch_bump(uuid,text)') IS NULL OR to_regprocedure('school_union(uuid)') IS NULL
     OR to_regprocedure('dso_people_at(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/212 needs db/57 and db/85 (school_union, dso_people_at, auth_epoch_bump): paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'second_step_key'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/212: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- In the order a request takes them.
  LOCK TABLE auth_session, auth_epoch, pad_resume_credential, role_assignment IN ACCESS EXCLUSIVE MODE;
END $guard$;


-- ── 1 · The tables ─────────────────────────────────────────────────
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS credential_id text CHECK (length(credential_id) BETWEEN 1 AND 1400);
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS public_key    bytea CHECK (octet_length(public_key) BETWEEN 32 AND 2000);
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS sign_counter  bigint NOT NULL DEFAULT 0 CHECK (sign_counter BETWEEN 0 AND 4294967295);
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS device_name   text CHECK (length(device_name) BETWEEN 1 AND 80);
-- Made, and confirmed for nothing yet: it opens nothing, and the older key stands.
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS waiting       boolean NOT NULL DEFAULT false;
-- The session it was made in. No reference: sessions are pruned, keys are not.
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS made_session  uuid;
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS digits_hash   text CHECK (digits_hash ~ '^[0-9a-f]{64}$');
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS digits_until  timestamptz;
ALTER TABLE second_step_key ADD COLUMN IF NOT EXISTS ended_why     text CHECK (ended_why IN ('replaced', 'refused', 'lost'));

ALTER TABLE second_step_confirmation ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES app_user(id);
-- The owner's key secret that confirmed it, hashed; confirmed_by is then null.
ALTER TABLE second_step_confirmation ADD COLUMN IF NOT EXISTS by_secret    text CHECK (by_secret ~ '^[0-9a-f]{64}$');

DO $whole$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'second_step_key'::regclass AND conname = 'second_step_key_is_whole') THEN
    ALTER TABLE second_step_key ADD CONSTRAINT second_step_key_is_whole
      CHECK ((credential_id IS NULL) = (public_key IS NULL) AND (digits_hash IS NULL OR digits_until IS NOT NULL)
             AND (ended_why IS NULL OR ended_at IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'second_step_confirmation'::regclass AND conname = 'second_step_confirmation_one_way') THEN
    ALTER TABLE second_step_confirmation ADD CONSTRAINT second_step_confirmation_one_way
      CHECK (by_secret IS NULL OR confirmed_by IS NULL);
  END IF;
  -- db/209's index allowed one key in all; from here it is one that stands and one that
  -- waits. The name is kept: db/209 pasted again finds it and leaves it.
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'second_step_key_one_live' AND indexdef LIKE '%NOT waiting%') THEN
    DROP INDEX IF EXISTS second_step_key_one_live;
    CREATE UNIQUE INDEX second_step_key_one_live ON second_step_key (person_id) WHERE ended_at IS NULL AND NOT waiting;
  END IF;
END $whole$;
CREATE UNIQUE INDEX IF NOT EXISTS second_step_key_one_waiting ON second_step_key (person_id) WHERE ended_at IS NULL AND waiting;
-- For good: a key that ended does not come back.
CREATE UNIQUE INDEX IF NOT EXISTS second_step_key_one_credential ON second_step_key (credential_id);
CREATE UNIQUE INDEX IF NOT EXISTS second_step_confirmation_one_live ON second_step_confirmation
  (key_id, role, coalesce(school_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS second_step_confirmation_one_secret ON second_step_confirmation (by_secret);

CREATE TABLE IF NOT EXISTS second_step_code (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id  uuid NOT NULL REFERENCES app_user(id),
  code_hash  text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  printed_at timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS second_step_code_once ON second_step_code (person_id, code_hash);
COMMENT ON TABLE second_step_code IS 'A person''s eight printed codes, hashed (db/212). Printing replaces them, and a key that ends takes them with it.';

CREATE TABLE IF NOT EXISTS second_step_challenge (
  session_id uuid NOT NULL REFERENCES auth_session(id) ON DELETE CASCADE,
  purpose    text NOT NULL CHECK (purpose IN ('set_up', 'pass')),
  hash       text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  PRIMARY KEY (session_id, purpose)
);
COMMENT ON TABLE second_step_challenge IS 'What a session was asked to sign, hashed (db/212): the latest for each purpose, five minutes, one use.';

CREATE TABLE IF NOT EXISTS second_step_try (
  person_id    uuid NOT NULL REFERENCES app_user(id),
  kind         text NOT NULL CHECK (kind IN ('code', 'digits')),
  wrong        int  NOT NULL DEFAULT 0 CHECK (wrong >= 0),
  locked_until timestamptz,
  PRIMARY KEY (person_id, kind)
);
COMMENT ON TABLE second_step_try IS 'Wrong tries at a person''s printed codes, and at the six digits her phone shows (db/212).';

DO $closed$
DECLARE t text; r text;
BEGIN
  FOREACH t IN ARRAY ARRAY['second_step_code', 'second_step_challenge', 'second_step_try'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, scrbrd_app', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON %I FROM %I', t, r); END IF;
    END LOOP;
  END LOOP;
END $closed$;

-- Whether a school ever had a confirmed DSO is read from these rows.
CREATE OR REPLACE FUNCTION second_step_confirmation_kept() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'a confirmation is ended, never deleted (db/212)' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS second_step_confirmation_kept ON second_step_confirmation;
CREATE TRIGGER second_step_confirmation_kept BEFORE DELETE ON second_step_confirmation
  FOR EACH ROW EXECUTE FUNCTION second_step_confirmation_kept();
DROP TRIGGER IF EXISTS second_step_confirmation_kept_all ON second_step_confirmation;
CREATE TRIGGER second_step_confirmation_kept_all BEFORE TRUNCATE ON second_step_confirmation
  FOR EACH STATEMENT EXECUTE FUNCTION second_step_confirmation_kept();


-- ── 2 · The reason a session ends ──────────────────────────────────
-- Each check is remade only if it still reads as db/85 left it.
DO $reasons$
DECLARE v_def text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO v_def FROM pg_constraint c
   WHERE c.conrelid = 'auth_epoch'::regclass AND c.conname = 'auth_epoch_reason_check';
  IF v_def = 'CHECK ((reason = ANY (ARRAY[''signed_out_everywhere''::text, ''account_disabled''::text, ''sign_in_removed''::text])))' THEN
    ALTER TABLE auth_epoch DROP CONSTRAINT auth_epoch_reason_check;
    ALTER TABLE auth_epoch ADD CONSTRAINT auth_epoch_reason_check
      CHECK (reason IN ('signed_out_everywhere', 'account_disabled', 'sign_in_removed', 'second_step_key_ended'));
  ELSIF v_def IS NULL OR position('second_step_key_ended' IN v_def) = 0 THEN
    RAISE EXCEPTION 'db/212: auth_epoch''s reason check is not db/85''s any more: %', v_def;
  END IF;

  SELECT pg_get_constraintdef(c.oid) INTO v_def FROM pg_constraint c
   WHERE c.conrelid = 'pad_resume_credential'::regclass AND c.conname = 'pad_resume_credential_revoked_reason_check';
  IF v_def = 'CHECK ((revoked_reason = ANY (ARRAY[''reissued''::text, ''token_moved''::text, ''released''::text, ''match_complete''::text, ''match_abandoned''::text, ''signed_out''::text, ''office''::text, ''signed_out_everywhere''::text, ''account_disabled''::text, ''sign_in_removed''::text])))' THEN
    ALTER TABLE pad_resume_credential DROP CONSTRAINT pad_resume_credential_revoked_reason_check;
    ALTER TABLE pad_resume_credential ADD CONSTRAINT pad_resume_credential_revoked_reason_check
      CHECK (revoked_reason IN ('reissued', 'token_moved', 'released', 'match_complete', 'match_abandoned',
                                'signed_out', 'office',
                                'signed_out_everywhere', 'account_disabled', 'sign_in_removed', 'second_step_key_ended'));
  ELSIF v_def IS NULL OR position('second_step_key_ended' IN v_def) = 0 THEN
    RAISE EXCEPTION 'db/212: pad_resume_credential''s revoked_reason check is not db/85''s any more: %', v_def;
  END IF;
END $reasons$;


-- ── 3 · What the functions share. The owner's alone ────────────────
-- Two hashes, compared through a digest of each: the time says nothing of where they part.
CREATE OR REPLACE FUNCTION second_step_same(p_a text, p_b text) RETURNS boolean AS $$
  SELECT coalesce(sha256(convert_to(p_a, 'UTF8')) = sha256(convert_to(p_b, 'UTF8')), false)
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

-- One at a time for one person: held to the end of the transaction.
CREATE OR REPLACE FUNCTION second_step_hold(p_person uuid) RETURNS void AS $$
  SELECT u.id FROM app_user u WHERE u.id = p_person FOR NO KEY UPDATE
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Is this the caller's own session, live, on the device this request came from? Never a pad's.
CREATE OR REPLACE FUNCTION second_step_session(p_session uuid) RETURNS boolean AS $$
  SELECT NOT app_pad_scoped() AND EXISTS (
    SELECT 1 FROM auth_session s
     WHERE s.id = p_session AND s.user_id = app_user_id() AND s.device_id = app_device_id()
       AND s.revoked_at IS NULL AND s.expires_at > now() AND s.epoch = auth_epoch_of(s.user_id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- And was it passed, by key, within 15 minutes? A printed code does not count.
CREATE OR REPLACE FUNCTION second_step_key_passed(p_session uuid) RETURNS boolean AS $$
  SELECT second_step_session(p_session) AND EXISTS (
    SELECT 1 FROM auth_session s WHERE s.id = p_session AND s.step_by = 'key' AND s.step_at > now() - interval '15 minutes')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The appointments the step asks of a person, wherever it is on: live, her own
-- (not a support hour's), not exempt, holding something that is asked for.
CREATE OR REPLACE FUNCTION second_step_roles(p_person uuid)
RETURNS TABLE (assignment_id uuid, role text, school_id uuid, made_by uuid, made_at timestamptz) AS $$
  SELECT a.id, a.role, a.school_id, a.created_by, a.created_at
    FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
   WHERE a.person_id = p_person AND a.active AND a.expires_at IS NULL
     AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
     AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
     AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)
     AND NOT second_step_exempt(a.role)
     AND EXISTS (SELECT 1 FROM role_capability rc WHERE rc.role = a.role AND rc.second_step)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Does she hold this role at this school, on a live key confirmed for it?
CREATE OR REPLACE FUNCTION second_step_confirmed(p_person uuid, p_role text, p_school uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM second_step_roles(p_person) r WHERE r.role = p_role AND r.school_id IS NOT DISTINCT FROM p_school)
     AND EXISTS (SELECT 1 FROM second_step_confirmation c JOIN second_step_key k ON k.id = c.key_id
                  WHERE k.person_id = p_person AND k.ended_at IS NULL AND c.ended_at IS NULL
                    AND c.role = p_role AND c.school_id IS NOT DISTINCT FROM p_school)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Her live key that is confirmed for anything at all, or null.
CREATE OR REPLACE FUNCTION second_step_standing_key(p_person uuid) RETURNS uuid AS $$
  SELECT k.id FROM second_step_key k
   WHERE k.person_id = p_person AND k.ended_at IS NULL
     AND EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.key_id = k.id AND c.ended_at IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The key she passes with: the one that stands; else the one that waits.
CREATE OR REPLACE FUNCTION second_step_key_now(p_person uuid) RETURNS uuid AS $$
  SELECT coalesce(second_step_standing_key(p_person),
                  (SELECT k.id FROM second_step_key k WHERE k.person_id = p_person AND k.ended_at IS NULL ORDER BY k.waiting DESC LIMIT 1))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Is this the only owner there is? A second one, confirmed or not, makes it no.
CREATE OR REPLACE FUNCTION second_step_only_owner(p_person uuid) RETURNS boolean AS $$
  SELECT NOT EXISTS (SELECT 1 FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
                      WHERE a.role = 'superadmin' AND a.active AND a.person_id <> p_person)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Why this person may not confirm that one, whatever role she holds; null: nothing does.
CREATE OR REPLACE FUNCTION second_step_ruled_out(p_confirmer uuid, p_person uuid, p_role text, p_school uuid) RETURNS text AS $$
  SELECT CASE
    WHEN p_confirmer = p_person THEN 'yourself'
    -- While there is one owner and no other, having appointed somebody does not hold him:
    -- he appoints a school's first people, and nobody else could confirm them.
    WHEN NOT (second_step_only_owner(p_confirmer) AND EXISTS (SELECT 1 FROM second_step_roles(p_confirmer) o WHERE o.role = 'superadmin' AND o.school_id IS NULL))
     AND EXISTS (SELECT 1 FROM second_step_roles(p_person) r
                  WHERE r.role = p_role AND r.school_id IS NOT DISTINCT FROM p_school
                    AND (r.made_by = p_confirmer
                         OR EXISTS (SELECT 1 FROM role_request q WHERE q.assignment_id = r.assignment_id AND q.decided_by = p_confirmer))) THEN 'you_appointed'
    WHEN EXISTS (SELECT 1 FROM login_code l
                  WHERE l.user_id = p_person AND l.issued_by = p_confirmer AND l.issued_at > now() - interval '30 days') THEN 'you_issued_a_code'
    WHEN EXISTS (SELECT 1 FROM auth_identity i
                  WHERE i.user_id = p_person AND i.linked_by = p_confirmer AND i.linked_at > now() - interval '30 days') THEN 'you_confirmed_the_sign_in'
  END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The safeguarding body above a school: its union, or the federation where it has none.
CREATE OR REPLACE FUNCTION second_step_above(p_school uuid) RETURNS uuid AS $$
  SELECT u.id FROM school s JOIN school u ON u.id = school_union(s.id) AND u.kind IN ('union', 'federation')
   WHERE s.id = p_school AND s.kind = 'school'
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Whose call this person waits for, in this role at this school: principal, superadmin,
-- dso (another officer there), or union or federation (its officer). Null: nobody could
-- confirm it today. It counts somebody who could but whose own phone is not ready yet.
CREATE OR REPLACE FUNCTION second_step_confirmer(p_person uuid, p_role text, p_school uuid) RETURNS text AS $$
DECLARE
  v_union uuid := second_step_above(p_school); v_kind text := (SELECT s.kind FROM school s WHERE s.id = p_school);
  v_owner text; v_dso text;
BEGIN
  SELECT 'superadmin' INTO v_owner WHERE EXISTS (
    SELECT 1 FROM (SELECT DISTINCT a.person_id FROM role_assignment a WHERE a.role = 'superadmin' AND a.active) x
     WHERE EXISTS (SELECT 1 FROM second_step_roles(x.person_id) r WHERE r.role = 'superadmin' AND r.school_id IS NULL)
       AND second_step_ruled_out(x.person_id, p_person, p_role, p_school) IS NULL);

  IF p_role IN ('medical', 'schooladmin', 'sportsadmin', 'directorofsport') THEN
    RETURN CASE second_step_principal_can(p_person, p_role, p_school) WHEN true THEN 'principal' WHEN false THEN v_owner END;
  ELSIF p_role IN ('principal', 'platformadmin', 'competitionadmin', 'superadmin') THEN
    RETURN v_owner;
  ELSIF p_role = 'dso' THEN
    IF NOT EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.role = 'dso' AND c.school_id = p_school) THEN RETURN v_owner; END IF;
    SELECT 'dso' INTO v_dso WHERE EXISTS (SELECT 1 FROM dso_people_at(p_school) d WHERE second_step_ruled_out(d.person_id, p_person, p_role, p_school) IS NULL);
    IF second_step_officer_can(p_person, p_school) THEN RETURN 'dso'; END IF;
    IF v_kind IN ('union', 'federation') THEN RETURN v_owner; END IF;
    IF v_union IS NULL OR EXISTS (SELECT 1 FROM dso_people_at(p_school) d WHERE second_step_confirmed(d.person_id, 'dso', p_school)) THEN RETURN v_dso; END IF;
    IF (SELECT count(*) FROM dso_people_at(p_school)) < 2 THEN RETURN NULL; END IF;
    RETURN (SELECT s.kind FROM school s WHERE s.id = v_union
              AND EXISTS (SELECT 1 FROM dso_people_at(v_union) d WHERE second_step_ruled_out(d.person_id, p_person, p_role, p_school) IS NULL));
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Has the school a principal who could confirm her? False: every one is ruled out, or
-- there is none at all. Null: its only one is suspended, and nobody stands in for him.
CREATE OR REPLACE FUNCTION second_step_principal_can(p_person uuid, p_role text, p_school uuid) RETURNS boolean AS $$
  SELECT CASE WHEN count(*) = 0 THEN false
              ELSE bool_or(second_step_ruled_out(x.person_id, p_person, p_role, p_school) IS NULL)
                     FILTER (WHERE EXISTS (SELECT 1 FROM second_step_roles(x.person_id) r WHERE r.role = 'principal' AND r.school_id = p_school)) END
    FROM (SELECT DISTINCT a.person_id FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
           WHERE a.role = 'principal' AND a.school_id = p_school AND a.active AND a.expires_at IS NULL
             AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
             AND (a.valid_until IS NULL OR a.valid_until >  sa_today())) x
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Has she a colleague, an officer there whose own phone is confirmed, who could confirm her?
CREATE OR REPLACE FUNCTION second_step_officer_can(p_person uuid, p_school uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM dso_people_at(p_school) d
                  WHERE second_step_confirmed(d.person_id, 'dso', p_school) AND second_step_ruled_out(d.person_id, p_person, 'dso', p_school) IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The table at the head of this file: why p_confirmer may not confirm p_person in this
-- role at this school; null: she may, once she has passed.
CREATE OR REPLACE FUNCTION second_step_confirm_refusal(p_confirmer uuid, p_person uuid, p_role text, p_school uuid) RETURNS text AS $$
DECLARE v_owner boolean; v_union uuid := second_step_above(p_school);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM second_step_roles(p_person) r WHERE r.role = p_role AND r.school_id IS NOT DISTINCT FROM p_school) THEN
    RETURN 'no_such_appointment';
  END IF;
  v_owner := second_step_confirmed(p_confirmer, 'superadmin', NULL);

  IF p_role IN ('medical', 'schooladmin', 'sportsadmin', 'directorofsport') THEN
    IF NOT second_step_confirmed(p_confirmer, 'principal', p_school) THEN
      IF NOT v_owner THEN RETURN 'not_yours_to_confirm'; END IF;
      -- The owner, only where every principal is ruled out, or there is none at all.
      IF second_step_principal_can(p_person, p_role, p_school) IS DISTINCT FROM false THEN
        RETURN 'the_principal_confirms';
      END IF;
    END IF;

  ELSIF p_role IN ('principal', 'platformadmin', 'competitionadmin', 'superadmin') THEN
    IF NOT v_owner THEN RETURN 'not_yours_to_confirm'; END IF;

  ELSIF p_role = 'dso' THEN
    IF NOT EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.role = 'dso' AND c.school_id = p_school) THEN
      IF NOT v_owner THEN RETURN 'the_owner_confirms_the_first'; END IF;
    ELSIF NOT second_step_confirmed(p_confirmer, 'dso', p_school)
      -- A union's officer, or the federation's, by the owner: only while no other there could.
      AND NOT (v_owner AND EXISTS (SELECT 1 FROM school s WHERE s.id = p_school AND s.kind IN ('union', 'federation'))
               AND NOT second_step_officer_can(p_person, p_school)) THEN
      IF v_union IS NULL OR NOT second_step_confirmed(p_confirmer, 'dso', v_union) THEN RETURN 'not_yours_to_confirm'; END IF;
      IF (SELECT count(*) FROM dso_people_at(p_school)) < 2 THEN RETURN 'two_officers_first'; END IF;
      IF EXISTS (SELECT 1 FROM dso_people_at(p_school) d WHERE second_step_confirmed(d.person_id, 'dso', p_school)) THEN
        RETURN 'one_still_has_a_key';
      END IF;
    END IF;

  ELSE
    RETURN 'nobody_confirms_this_role';
  END IF;
  RETURN second_step_ruled_out(p_confirmer, p_person, p_role, p_school);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- One row on the log for each school it belongs to: a DSO's under safeguarding.*, at
-- the schools of that appointment and nowhere else.
CREATE OR REPLACE FUNCTION second_step_log(p_what text[], p_person uuid, p_role text DEFAULT NULL, p_school uuid DEFAULT NULL) RETURNS void AS $$
  WITH dso AS (
    SELECT DISTINCT a.school_id FROM role_assignment a WHERE a.person_id = p_person AND a.role = 'dso' AND a.active
  ), at AS (
    SELECT d.school_id, 'safeguarding.second_step' AS resource FROM dso d
    UNION ALL
    SELECT p_school, 'second_step' WHERE p_role IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dso)
    UNION ALL
    SELECT DISTINCT r.school_id, 'second_step' FROM second_step_roles(p_person) r WHERE p_role IS NULL AND NOT EXISTS (SELECT 1 FROM dso)
  )
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count, fields, device_id)
  SELECT at.school_id, app_user_id(), at.resource, ARRAY[p_person], 1, p_what || CASE WHEN p_role IS NULL THEN '{}' ELSE ARRAY[p_role] END, app_device_id()
    FROM at WHERE app_user_id() IS NOT NULL
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Told in the app, and to one person alone.
CREATE OR REPLACE FUNCTION second_step_tell(p_person uuid, p_title text, p_body text) RETURNS void AS $$
  INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, recipient_id)
  SELECT coalesce((SELECT r.school_id FROM second_step_roles(u.id) r WHERE r.school_id IS NOT NULL ORDER BY r.role = 'dso' DESC, r.made_at LIMIT 1),
                  u.school_id, school_federation(), (SELECT s.id FROM school s ORDER BY s.created_at, s.id LIMIT 1)),
         'school', 'system', 'medium', p_title, p_body, 'news.read', false, 'system', u.id
    FROM app_user u WHERE u.id = p_person AND u.active
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION second_step_school_words(p_school uuid) RETURNS text AS $$
  SELECT coalesce(' at ' || (SELECT s.name FROM school s WHERE s.id = p_school), '')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Uses up this session's challenge, once: a second caller waits on the row and finds it used.
CREATE OR REPLACE FUNCTION second_step_challenge_take(p_session uuid, p_purpose text, p_hash text) RETURNS boolean AS $$
BEGIN
  UPDATE second_step_challenge c SET used_at = now()
   WHERE c.session_id = p_session AND c.purpose = p_purpose AND c.used_at IS NULL AND c.expires_at > now()
     AND second_step_same(c.hash, p_hash);
  RETURN FOUND;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Ends a key: its confirmations, and her printed codes. Lost or refused, every session of
-- hers and the pad's credential end with it. Replaced, they stay, and none has passed.
CREATE OR REPLACE FUNCTION second_step_key_end(p_key uuid, p_why text) RETURNS boolean AS $$
DECLARE v_person uuid;
BEGIN
  UPDATE second_step_key k SET ended_at = now(), ended_why = p_why, digits_hash = NULL, digits_until = NULL
   WHERE k.id = p_key AND k.ended_at IS NULL RETURNING k.person_id INTO v_person;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE second_step_confirmation c SET ended_at = now() WHERE c.key_id = p_key AND c.ended_at IS NULL;
  -- Codes are printed only from a key that stands; one that never did leaves them.
  IF second_step_standing_key(v_person) IS NULL THEN DELETE FROM second_step_code c WHERE c.person_id = v_person; END IF;
  IF p_why = 'replaced' THEN UPDATE auth_session s SET step_at = NULL, step_by = NULL WHERE s.user_id = v_person AND s.step_at IS NOT NULL;
  ELSE PERFORM auth_epoch_bump(v_person, 'second_step_key_ended'); END IF;
  PERFORM second_step_log(CASE p_why WHEN 'lost' THEN ARRAY['lost'] ELSE ARRAY['ended', p_why] END, v_person);
  PERFORM second_step_tell(v_person, CASE p_why WHEN 'lost' THEN 'Your phone was reported lost' ELSE 'A phone was taken off your second sign-in step' END,
    'It no longer opens private records' || CASE p_why WHEN 'replaced' THEN ', because another took its place. ' ELSE ', and you were signed out everywhere. ' END
      || 'Any codes you printed with it have ended. If you did not expect this, ring your school''s office today.');
  RETURN true;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- One of the caller's printed codes, used up; null, or why not. The person is held
-- first, so a code is taken once and no try escapes the count.
CREATE OR REPLACE FUNCTION second_step_code_take(p_code text) RETURNS text AS $$
DECLARE v_me uuid := app_user_id(); v_wrong int;
BEGIN
  PERFORM second_step_hold(v_me);
  IF second_step_standing_key(v_me) IS NULL THEN RETURN 'not_set_up'; END IF;
  IF EXISTS (SELECT 1 FROM second_step_try t WHERE t.person_id = v_me AND t.kind = 'code' AND t.locked_until > now()) THEN RETURN 'codes_locked'; END IF;
  UPDATE second_step_code c SET used_at = now()
   WHERE c.person_id = v_me AND c.used_at IS NULL AND second_step_same(c.code_hash, p_code);
  IF FOUND THEN
    DELETE FROM second_step_try t WHERE t.person_id = v_me AND t.kind = 'code';
    RETURN NULL;
  END IF;
  INSERT INTO second_step_try AS t (person_id, kind, wrong) VALUES (v_me, 'code', 1)
  ON CONFLICT (person_id, kind) DO UPDATE SET wrong = t.wrong + 1, locked_until = NULL RETURNING t.wrong INTO v_wrong;
  IF v_wrong < 5 THEN RETURN 'wrong_code'; END IF;
  UPDATE second_step_try t SET wrong = 0, locked_until = now() + interval '1 hour' WHERE t.person_id = v_me AND t.kind = 'code';
  PERFORM second_step_log(ARRAY['codes_locked'], v_me);
  PERFORM second_step_tell(v_me, 'Your printed codes are locked for an hour',
    'Five wrong codes were typed on your account. If that was not you, change nothing on the phone and ring the person who confirmed you.');
  RETURN 'codes_locked';
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A role given again is a new one: what confirmed the last ends, unless she still
-- holds that role there by another appointment.
CREATE OR REPLACE FUNCTION second_step_role_again() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM second_step_roles(NEW.person_id) r
              WHERE r.assignment_id <> NEW.id AND r.role = NEW.role AND r.school_id IS NOT DISTINCT FROM NEW.school_id) THEN RETURN NULL; END IF;
  UPDATE second_step_confirmation c SET ended_at = now()
    FROM second_step_key k
   WHERE k.id = c.key_id AND k.person_id = NEW.person_id AND c.ended_at IS NULL
     AND c.role = NEW.role AND c.school_id IS NOT DISTINCT FROM NEW.school_id;
  RETURN NULL;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS second_step_role_again ON role_assignment;
CREATE TRIGGER second_step_role_again AFTER INSERT ON role_assignment
  FOR EACH ROW WHEN (NEW.expires_at IS NULL) EXECUTE FUNCTION second_step_role_again();


-- ── 4 · Setting up, passing, locking ───────────────────────────────
CREATE OR REPLACE FUNCTION second_step_challenge_start(p_session uuid, p_purpose text, p_hash text)
RETURNS TABLE (ok boolean, reason text, expires_at timestamptz) AS $$
#variable_conflict use_column
DECLARE v_until timestamptz := now() + interval '5 minutes';
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::timestamptz; RETURN; END IF;
  IF p_purpose IS NULL OR p_purpose NOT IN ('set_up', 'pass') OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN QUERY SELECT false, 'bad_request', NULL::timestamptz; RETURN;
  END IF;
  -- A new one replaces the last; the same one again is refused, or a used one would be good twice.
  INSERT INTO second_step_challenge AS c (session_id, purpose, hash, expires_at) VALUES (p_session, p_purpose, p_hash, v_until)
  ON CONFLICT (session_id, purpose) DO UPDATE SET hash = EXCLUDED.hash, expires_at = EXCLUDED.expires_at, used_at = NULL
   WHERE c.hash <> EXCLUDED.hash;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'bad_request', NULL::timestamptz; RETURN; END IF;
  RETURN QUERY SELECT true, NULL::text, v_until;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_challenge_start(uuid, text, text) IS
  'Keeps the hash of a challenge for this session (db/212). THE API must have made it itself, from 32 random bytes, and hashed it with the server''s secret.';

CREATE OR REPLACE FUNCTION second_step_key_mine()
RETURNS TABLE (credential_id text, public_key bytea, sign_counter bigint, waiting boolean, digits_until timestamptz) AS $$
  SELECT k.credential_id, k.public_key, k.sign_counter, k.waiting, 
         -- Of the key that stands or the one that waits, whichever her screen last showed.
         (SELECT max(x.digits_until) FROM second_step_key x WHERE x.person_id = k.person_id AND x.ended_at IS NULL AND x.digits_hash IS NOT NULL AND x.digits_until > now())
    FROM second_step_key k
   WHERE NOT app_pad_scoped() AND k.id = second_step_key_now(app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_key_mine() IS
  'The caller''s own key, to check a signature with (db/212): the one second_step_pass() will accept, and until when its six digits are good. Nothing in it is secret.';

CREATE OR REPLACE FUNCTION second_step_mine_roles() RETURNS TABLE (role text, school_id uuid, school text, confirmer text, confirmed boolean) AS $$
  SELECT DISTINCT r.role, r.school_id, s.name, second_step_confirmer(app_user_id(), r.role, r.school_id),
         EXISTS (SELECT 1 FROM second_step_confirmation c
                  WHERE c.key_id = second_step_key_now(app_user_id()) AND c.ended_at IS NULL AND c.role = r.role AND c.school_id IS NOT DISTINCT FROM r.school_id)
    FROM second_step_roles(app_user_id()) r LEFT JOIN school s ON s.id = r.school_id
   WHERE NOT app_pad_scoped()
   ORDER BY s.name NULLS FIRST, r.role
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_mine_roles() IS
  'The caller''s own roles that the step asks, whether her phone is confirmed for each, and whose call confirms it (db/212): a role''s name, or union or federation for its officer, never a person''s; null when nobody could confirm it today.';

CREATE OR REPLACE FUNCTION second_step_pass(p_session uuid, p_challenge text, p_credential text, p_counter bigint)
RETURNS TABLE (ok boolean, reason text, passed_until timestamptz) AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); k second_step_key%ROWTYPE;
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::timestamptz; RETURN; END IF;
  PERFORM second_step_hold(v_me);
  IF NOT second_step_challenge_take(p_session, 'pass', p_challenge) THEN RETURN QUERY SELECT false, 'challenge', NULL::timestamptz; RETURN; END IF;
  SELECT * INTO k FROM second_step_key x WHERE x.id = second_step_key_now(v_me);
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_set_up', NULL::timestamptz; RETURN; END IF;
  IF k.credential_id IS NULL OR k.credential_id IS DISTINCT FROM p_credential THEN RETURN QUERY SELECT false, 'not_this_key', NULL::timestamptz; RETURN; END IF;
  -- A counter goes up with each use, on a phone that keeps one; many answer 0 always.
  IF p_counter IS NULL OR p_counter NOT BETWEEN 0 AND 4294967295 OR (p_counter <= k.sign_counter AND (p_counter, k.sign_counter) <> (0, 0)) THEN
    RETURN QUERY SELECT false, 'counter', NULL::timestamptz; RETURN;
  END IF;
  UPDATE second_step_key x SET sign_counter = p_counter WHERE x.id = k.id;
  UPDATE auth_session s SET step_at = now(), step_by = 'key' WHERE s.id = p_session;
  PERFORM second_step_log(ARRAY['passed'], v_me);
  RETURN QUERY SELECT true, NULL::text, now() + interval '15 minutes';
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_pass(uuid, text, text, bigint) IS
  'Marks this session as passed, by key (db/212). THE API must first have checked the origin and the address, that the challenge signed is the one hashed here, the signature against second_step_key_mine(), and the flag that says the person was verified; it passes the counter that was signed.';

CREATE OR REPLACE FUNCTION second_step_key_record(p_session uuid, p_challenge text, p_credential text, p_public_key bytea,
                                                  p_counter bigint, p_device_name text, p_digits text)
RETURNS TABLE (ok boolean, reason text, key_id uuid, digits_until timestamptz) AS $$
#variable_conflict use_column
DECLARE
  v_me uuid := app_user_id(); v_until timestamptz := now() + interval '15 minutes';
  v_no text; v_key uuid; v_old uuid; v_device text := nullif(left(btrim(p_device_name), 80), '');
BEGIN
  IF NOT second_step_session(p_session) THEN v_no := 'not_signed_in';
  ELSIF NOT EXISTS (SELECT 1 FROM second_step_roles(v_me)) THEN v_no := 'not_asked';
  ELSIF p_credential IS NULL OR length(p_credential) NOT BETWEEN 1 AND 1400 OR p_public_key IS NULL OR octet_length(p_public_key) NOT BETWEEN 32 AND 2000
     OR p_counter IS NULL OR p_counter NOT BETWEEN 0 AND 4294967295 OR p_digits IS NULL OR p_digits !~ '^[0-9a-f]{64}$' THEN v_no := 'bad_request';
  END IF;
  IF v_no IS NULL THEN
    PERFORM second_step_hold(v_me);
    -- A key that stands is asked for before another is added, and a code is not
    -- enough: but for an owner whom nobody else can confirm, who may have lost it.
    IF NOT second_step_challenge_take(p_session, 'set_up', p_challenge) THEN v_no := 'challenge';
    ELSIF second_step_standing_key(v_me) IS NOT NULL AND NOT second_step_key_passed(p_session) AND NOT second_step_lone_owner(v_me) THEN v_no := 'pass_first';
    ELSIF EXISTS (SELECT 1 FROM second_step_key k WHERE k.credential_id = p_credential) THEN v_no := 'key_known';
    END IF;
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::uuid, NULL::timestamptz; RETURN; END IF;

  SELECT k.id INTO v_old FROM second_step_key k WHERE k.person_id = v_me AND k.ended_at IS NULL AND k.waiting;
  IF FOUND THEN PERFORM second_step_key_end(v_old, 'replaced'); END IF;
  INSERT INTO second_step_key (person_id, credential_id, public_key, sign_counter, device_name, waiting, made_session, digits_hash, digits_until)
  VALUES (v_me, p_credential, p_public_key, p_counter, v_device, true, p_session, p_digits, v_until)
  ON CONFLICT DO NOTHING RETURNING id INTO v_key;
  IF v_key IS NULL THEN RETURN QUERY SELECT false, 'key_known', NULL::uuid, NULL::timestamptz; RETURN; END IF;
  DELETE FROM second_step_try t WHERE t.person_id = v_me AND t.kind = 'digits';
  PERFORM second_step_log(ARRAY['set_up'], v_me);
  PERFORM second_step_tell(v_me, 'A phone was set up for your second sign-in step',
    'It opens nothing until it is confirmed on a call. If you did not set it up, sign out everywhere and ring your school''s office today.');
  RETURN QUERY SELECT true, NULL::text, v_key, v_until;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_key_record(uuid, text, text, bytea, bigint, text, text) IS
  'Keeps a new key for the caller, waiting to be confirmed, with the hash of the six digits her screen shows for 15 minutes (db/212). THE API must first have checked the origin and the address, the challenge, and the flag that says the person was verified; made the digits itself at random and hashed them with the server''s secret; and shows them once. One of hers that was waiting ends, and nobody is signed out.';

CREATE OR REPLACE FUNCTION second_step_digits_renew(p_session uuid, p_digits text)
RETURNS TABLE (ok boolean, reason text, digits_until timestamptz) AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_until timestamptz := now() + interval '15 minutes';
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::timestamptz; RETURN; END IF;
  IF NOT second_step_key_passed(p_session) THEN RETURN QUERY SELECT false, 'pass_first', NULL::timestamptz; RETURN; END IF;
  IF p_digits IS NULL OR p_digits !~ '^[0-9a-f]{64}$' THEN RETURN QUERY SELECT false, 'bad_request', NULL::timestamptz; RETURN; END IF;
  PERFORM second_step_hold(v_me);
  UPDATE second_step_key k SET digits_hash = p_digits, digits_until = v_until WHERE k.id = second_step_key_now(v_me) AND k.ended_at IS NULL;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_set_up', NULL::timestamptz; RETURN; END IF;
  DELETE FROM second_step_try t WHERE t.person_id = v_me AND t.kind = 'digits';
  RETURN QUERY SELECT true, NULL::text, v_until;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_digits_renew(uuid, text) IS
  'Six new digits for the key the caller has just passed with (db/212): the last number ran out, or a new role waits. THE API must have made them itself at random and hashed them with the server''s secret.';

CREATE OR REPLACE FUNCTION second_step_lock(p_session uuid) RETURNS TABLE (ok boolean, reason text) AS $$
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in'; RETURN; END IF;
  UPDATE auth_session s SET step_at = NULL, step_by = NULL WHERE s.id = p_session;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_lock(uuid) IS
  'Lock now: this session has not passed (db/212). THE API need check nothing more than the caller''s own token.';


-- ── 5 · Confirming ─────────────────────────────────────────────────
-- An owner whom no other owner could confirm today.
CREATE OR REPLACE FUNCTION second_step_lone_owner(p_person uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM second_step_roles(p_person) r WHERE r.role = 'superadmin' AND r.school_id IS NULL)
     AND NOT EXISTS (SELECT 1 FROM (SELECT DISTINCT a.person_id FROM role_assignment a
                                     WHERE a.role = 'superadmin' AND a.active AND a.person_id <> p_person) o
                      WHERE second_step_confirm_refusal(o.person_id, p_person, 'superadmin', NULL) IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The key stands from here: confirmed for this role at this school, and the one it replaces is ended.
CREATE OR REPLACE FUNCTION second_step_key_confirm(p_key uuid, p_role text, p_school uuid, p_by uuid, p_secret text) RETURNS boolean AS $$
DECLARE v_person uuid; v_old uuid;
BEGIN
  INSERT INTO second_step_confirmation (key_id, role, school_id, confirmed_by, by_secret) VALUES (p_key, p_role, p_school, p_by, p_secret)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT k.person_id INTO v_person FROM second_step_key k WHERE k.id = p_key;
  SELECT k.id INTO v_old FROM second_step_key k WHERE k.person_id = v_person AND k.ended_at IS NULL AND NOT k.waiting AND k.id <> p_key;
  IF FOUND THEN PERFORM second_step_key_end(v_old, 'replaced'); END IF;
  -- A number is good for one confirmation.
  UPDATE second_step_key k SET waiting = false, digits_hash = NULL, digits_until = NULL WHERE k.id = p_key;
  DELETE FROM second_step_try t WHERE t.person_id = v_person AND t.kind = 'digits';
  PERFORM second_step_log(ARRAY['confirmed'] || CASE WHEN p_secret IS NOT NULL THEN ARRAY['by_secret'] ELSE '{}' END, v_person, p_role, p_school);
  PERFORM second_step_tell(v_person, 'Your phone was confirmed',
    'It is confirmed for one role: ' || role_words(p_role) || second_step_school_words(p_school) || '. If nobody rang you about it, report it lost and ring your school''s office today.');
  RETURN true;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION second_step_waiting()
RETURNS TABLE (key_id uuid, person_id uuid, name text, role text, school_id uuid, school text,
               appointed_by text, appointed_at timestamptz, key_made_at timestamptz, device_name text,
               number_live boolean, first_officer boolean, refusal text) AS $$
  SELECT DISTINCT ON (k.made_at, k.id, r.role, r.school_id)
         k.id, u.id, u.name, r.role, r.school_id, s.name, b.name, r.made_at, k.made_at, k.device_name,
         k.digits_hash IS NOT NULL AND k.digits_until > now(),
         r.role = 'dso' AND NOT EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.role = 'dso' AND c.school_id = r.school_id),
         no.why
    FROM second_step_key k
    JOIN app_user u ON u.id = k.person_id
   CROSS JOIN LATERAL second_step_roles(k.person_id) r
    LEFT JOIN school s ON s.id = r.school_id
    LEFT JOIN app_user b ON b.id = r.made_by
   CROSS JOIN LATERAL (SELECT second_step_confirm_refusal(app_user_id(), k.person_id, r.role, r.school_id) AS why) no
   WHERE k.ended_at IS NULL AND NOT app_pad_scoped()
     AND NOT EXISTS (SELECT 1 FROM second_step_confirmation c
                      WHERE c.key_id = k.id AND c.ended_at IS NULL AND c.role = r.role AND c.school_id IS NOT DISTINCT FROM r.school_id)
     -- Ruled out, she is not shown it: somebody else is. The only owner is, and why: nobody else may be able to.
     AND (no.why IS NULL OR (no.why IN ('you_issued_a_code', 'you_confirmed_the_sign_in')
                             AND second_step_confirmed(app_user_id(), 'superadmin', NULL) AND second_step_only_owner(app_user_id())))
   ORDER BY k.made_at, k.id, r.role, r.school_id, r.made_at DESC
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_waiting() IS
  'The keys the caller may confirm, each for one role at one school (db/212): whether its six digits are good now, and whether she would be the school''s first officer. The only owner is shown, with `refusal`, one he is ruled out for. Listing asks no pass; confirming does. THE API need check nothing more than the caller''s own token.';

CREATE OR REPLACE FUNCTION second_step_confirm(p_session uuid, p_key uuid, p_role text, p_school uuid, p_digits text)
RETURNS TABLE (ok boolean, reason text, tries_left int) AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_no text; v_wrong int; v_union boolean; v_owner boolean; k second_step_key%ROWTYPE;
  v_body text := (SELECT s.kind FROM school s WHERE s.id = second_step_above(p_school));   -- union, or federation
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::int; RETURN; END IF;
  IF NOT second_step_key_passed(p_session) THEN RETURN QUERY SELECT false, 'pass_first', NULL::int; RETURN; END IF;
  -- One at a time for one school's DSOs, then for one person: what is asked below is asked after both.
  IF p_role = 'dso' THEN PERFORM 1 FROM school s WHERE s.id = p_school FOR NO KEY UPDATE; END IF;
  PERFORM second_step_hold((SELECT x.person_id FROM second_step_key x WHERE x.id = p_key));
  SELECT * INTO k FROM second_step_key x WHERE x.id = p_key AND x.ended_at IS NULL;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'no_such_key', NULL::int; RETURN; END IF;
  v_no := second_step_confirm_refusal(v_me, k.person_id, p_role, p_school);
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::int; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.key_id = p_key AND c.ended_at IS NULL AND c.role = p_role AND c.school_id IS NOT DISTINCT FROM p_school) THEN
    RETURN QUERY SELECT false, 'already_confirmed', NULL::int; RETURN;
  END IF;
  IF k.digits_hash IS NULL OR k.digits_until <= now() THEN RETURN QUERY SELECT false, 'number_ended', NULL::int; RETURN; END IF;
  IF NOT second_step_same(k.digits_hash, p_digits) THEN
    INSERT INTO second_step_try AS t (person_id, kind, wrong) VALUES (k.person_id, 'digits', 1)
    ON CONFLICT (person_id, kind) DO UPDATE SET wrong = t.wrong + 1 RETURNING t.wrong INTO v_wrong;
    IF v_wrong >= 5 THEN
      UPDATE second_step_key x SET digits_hash = NULL, digits_until = NULL WHERE x.id = p_key;
      DELETE FROM second_step_try t WHERE t.person_id = k.person_id AND t.kind = 'digits';
      RETURN QUERY SELECT false, 'number_ended', 0; RETURN;
    END IF;
    RETURN QUERY SELECT false, 'wrong_digits', 5 - v_wrong; RETURN;
  END IF;
  -- The union's way in, asked before the confirmation makes the answer no.
  v_union := p_role = 'dso' AND NOT second_step_confirmed(v_me, 'dso', p_school)
             AND EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.role = 'dso' AND c.school_id = p_school);
  -- At a union or the federation, where nobody is above but the owner.
  v_owner := v_union AND v_body IS NULL;
  IF NOT second_step_key_confirm(p_key, p_role, p_school, v_me, NULL) THEN RETURN QUERY SELECT false, 'already_confirmed', NULL::int; RETURN; END IF;
  IF v_owner THEN
    -- Its office: whoever gives accounts there.
    PERFORM second_step_tell(o.person_id, 'SCRBRD''s owner confirmed a safeguarding officer''s phone',
      'The owner confirmed ' || (SELECT u.name FROM app_user u WHERE u.id = k.person_id) || second_step_school_words(p_school)
        || ' on a call, because no other officer there could. If this surprises you, ring the owner today.')
      FROM (SELECT DISTINCT a.person_id FROM role_assignment a
             WHERE a.school_id = p_school AND a.active AND a.expires_at IS NULL AND a.person_id NOT IN (k.person_id, v_me)
               AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
               AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
               AND EXISTS (SELECT 1 FROM role_capability rc WHERE rc.role = a.role AND rc.capability = 'user.invite')) o;
  ELSIF v_union THEN
    PERFORM second_step_tell(d.person_id, 'The ' || v_body || ' confirmed a safeguarding officer''s phone',
      'The ' || v_body || '''s safeguarding officer confirmed ' || (SELECT u.name FROM app_user u WHERE u.id = k.person_id) || second_step_school_words(p_school)
        || ', because neither of your school''s officers had a phone confirmed for it. If this surprises you, ring the ' || v_body || ' today.')
      FROM dso_people_at(p_school) d;
  END IF;
  RETURN QUERY SELECT true, NULL::text, NULL::int;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_confirm(uuid, uuid, text, uuid, text) IS
  'Confirms somebody''s key for one role at one school, by the six digits she read out on a call (db/212). THE API must have hashed what was typed with the server''s secret, and COMMIT an answer of no: a wrong try is counted in it.';

CREATE OR REPLACE FUNCTION second_step_refuse(p_session uuid, p_key uuid, p_role text, p_school uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_no text; k second_step_key%ROWTYPE;
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in'; RETURN; END IF;
  IF NOT second_step_key_passed(p_session) THEN RETURN QUERY SELECT false, 'pass_first'; RETURN; END IF;
  PERFORM second_step_hold((SELECT x.person_id FROM second_step_key x WHERE x.id = p_key));
  SELECT * INTO k FROM second_step_key x WHERE x.id = p_key AND x.ended_at IS NULL;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'no_such_key'; RETURN; END IF;
  v_no := second_step_confirm_refusal(app_user_id(), k.person_id, p_role, p_school);
  IF v_no IS NULL AND EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.key_id = p_key AND c.ended_at IS NULL AND c.role = p_role AND c.school_id IS NOT DISTINCT FROM p_school) THEN
    v_no := 'already_confirmed';
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no; RETURN; END IF;
  PERFORM second_step_log(ARRAY['refused'], k.person_id, p_role, p_school);
  PERFORM second_step_tell(k.person_id, 'Your phone was not confirmed',
    'It was refused for one role: ' || role_words(p_role) || second_step_school_words(p_school) || '. Ring the person who confirms you, on a number you already have.');
  -- A key confirmed for something else stands; one confirmed for nothing goes.
  IF EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.key_id = p_key AND c.ended_at IS NULL) THEN
    UPDATE second_step_key x SET digits_hash = NULL, digits_until = NULL WHERE x.id = p_key;
  ELSE
    PERFORM second_step_key_end(p_key, 'refused');
  END IF;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_refuse(uuid, uuid, text, uuid) IS
  'Refuses a key, by whoever could confirm it (db/212): its number ends, and the key too when nothing has confirmed it. THE API need check nothing more than the caller''s own token.';

CREATE OR REPLACE FUNCTION second_step_owner_confirm(p_session uuid, p_secret text) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_me uuid := app_user_id(); v_key uuid;
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in'; RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM second_step_roles(v_me) r WHERE r.role = 'superadmin' AND r.school_id IS NULL) THEN RETURN QUERY SELECT false, 'not_owner'; RETURN; END IF;
  IF p_secret IS NULL OR p_secret !~ '^[0-9a-f]{64}$' THEN RETURN QUERY SELECT false, 'bad_request'; RETURN; END IF;
  PERFORM second_step_hold(v_me);
  IF NOT second_step_lone_owner(v_me) THEN RETURN QUERY SELECT false, 'another_owner_confirms'; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM second_step_confirmation c WHERE second_step_same(c.by_secret, p_secret)) THEN RETURN QUERY SELECT false, 'secret_used'; RETURN; END IF;
  -- The key set up in this very session, so nobody else's waiting key is confirmed by it.
  SELECT k.id INTO v_key FROM second_step_key k WHERE k.person_id = v_me AND k.ended_at IS NULL AND k.waiting AND k.made_session = p_session;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'set_up_first'; RETURN; END IF;
  IF NOT second_step_key_confirm(v_key, 'superadmin', NULL, NULL, p_secret) THEN RETURN QUERY SELECT false, 'secret_used'; RETURN; END IF;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_owner_confirm(uuid, text) IS
  'The owner''s own way to confirm the key he has just set up, when no other owner can (db/212). THE API must first have checked the secret he typed against the hash it holds, a different secret from the recovery one, counted wrong tries, and passes that hash: it is good once, and is then replaced.';


-- ── 6 · Printed codes, and a lost phone ────────────────────────────
CREATE OR REPLACE FUNCTION second_step_codes_print(p_session uuid, p_hashes text[]) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_me uuid := app_user_id();
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in'; RETURN; END IF;
  IF NOT second_step_key_passed(p_session) THEN RETURN QUERY SELECT false, 'pass_first'; RETURN; END IF;
  IF (SELECT count(DISTINCT h) FILTER (WHERE h ~ '^[0-9a-f]{64}$') <> 8 OR count(*) <> 8 FROM unnest(p_hashes) h) THEN
    RETURN QUERY SELECT false, 'bad_request'; RETURN;
  END IF;
  PERFORM second_step_hold(v_me);
  IF second_step_standing_key(v_me) IS NULL THEN RETURN QUERY SELECT false, 'not_confirmed'; RETURN; END IF;
  DELETE FROM second_step_code c WHERE c.person_id = v_me;
  INSERT INTO second_step_code (person_id, code_hash) SELECT v_me, h FROM unnest(p_hashes) h;
  PERFORM second_step_log(ARRAY['codes_printed'], v_me);
  PERFORM second_step_tell(v_me, 'You printed new spare codes',
    'The eight you had before no longer work. Keep the new ones yourself. If you did not print them, report your phone lost and ring your school''s office today.');
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_codes_print(uuid, text[]) IS
  'Eight new printed codes, in place of the old (db/212). THE API must have made them itself at random, long enough not to be guessed, hashed them with the server''s secret, and shows them once.';

CREATE OR REPLACE FUNCTION second_step_code_use(p_session uuid, p_code text) RETURNS TABLE (ok boolean, reason text, passed_until timestamptz) AS $$
DECLARE v_me uuid := app_user_id(); v_no text;
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::timestamptz; RETURN; END IF;
  v_no := second_step_code_take(p_code);
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::timestamptz; RETURN; END IF;
  UPDATE auth_session s SET step_at = now(), step_by = 'code' WHERE s.id = p_session;
  PERFORM second_step_log(ARRAY['code_used'], v_me);
  PERFORM second_step_tell(v_me, 'One of your spare codes was used',
    'It opens private records for 15 minutes. If it was not you, report your phone lost with another code and ring the person who confirmed you today.');
  PERFORM second_step_tell(x.confirmed_by, 'A spare code was used',
    (SELECT u.name FROM app_user u WHERE u.id = v_me) || ', whose phone you confirmed, used a printed code instead of it. If you have not heard why, ring on a number you already have.')
    FROM (SELECT DISTINCT c.confirmed_by FROM second_step_confirmation c
           WHERE c.key_id = second_step_standing_key(v_me) AND c.ended_at IS NULL AND c.confirmed_by IS NOT NULL) x;
  RETURN QUERY SELECT true, NULL::text, now() + interval '15 minutes';
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_code_use(uuid, text) IS
  'Uses one printed code: this session has passed, by code (db/212). THE API must have hashed what was typed with the server''s secret, and COMMIT an answer of no: a wrong try is counted in it.';

CREATE OR REPLACE FUNCTION second_step_lost(p_session uuid, p_code text) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_no text;
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in'; RETURN; END IF;
  v_no := second_step_code_take(p_code);
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no; RETURN; END IF;
  PERFORM second_step_key_end(second_step_standing_key(app_user_id()), 'lost');
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_lost(uuid, text) IS
  'The caller says her phone is lost, with a printed code (db/212): the key ends, and every session of hers, this one too. THE API must have hashed what was typed with the server''s secret, and COMMIT an answer of no.';

CREATE OR REPLACE FUNCTION second_step_lost_for(p_session uuid, p_person uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_key uuid; v_school uuid; v_body text;
BEGIN
  IF NOT second_step_session(p_session) THEN RETURN QUERY SELECT false, 'not_signed_in'; RETURN; END IF;
  IF NOT second_step_key_passed(p_session) THEN RETURN QUERY SELECT false, 'pass_first'; RETURN; END IF;
  PERFORM second_step_hold(p_person);
  v_key := second_step_standing_key(p_person);
  -- A school's DSO, by the union's: neither of the school's two may be able to.
  SELECT s.id INTO v_school FROM second_step_confirmation c
    JOIN school s ON s.id = c.school_id
   WHERE c.key_id = v_key AND c.ended_at IS NULL AND c.role = 'dso' AND p_person <> app_user_id()
     AND second_step_confirmed(p_person, 'dso', s.id) AND second_step_confirmed(app_user_id(), 'dso', second_step_above(s.id))
   ORDER BY s.id LIMIT 1;
  IF FOUND THEN
    SELECT s.kind INTO v_body FROM school s WHERE s.id = second_step_above(v_school);
    PERFORM second_step_key_end(v_key, 'lost');
    PERFORM second_step_tell(d.person_id, 'The ' || v_body || ' switched off a safeguarding officer''s phone',
      'The ' || v_body || '''s safeguarding officer switched off the phone ' || (SELECT u.name FROM app_user u WHERE u.id = p_person) || ' used' || second_step_school_words(v_school)
        || ', reported lost on a call. If this surprises you, ring the ' || v_body || ' today.')
      FROM dso_people_at(v_school) d;
    RETURN QUERY SELECT true, NULL::text; RETURN;
  END IF;
  -- Whoever could confirm her today, for a role this key is confirmed for. Never herself.
  IF v_key IS NULL OR NOT EXISTS (SELECT 1 FROM second_step_confirmation c WHERE c.key_id = v_key AND c.ended_at IS NULL
                                     AND second_step_confirm_refusal(app_user_id(), p_person, c.role, c.school_id) IS NULL) THEN
    RETURN QUERY SELECT false, 'not_yours_to_end'; RETURN;
  END IF;
  PERFORM second_step_key_end(v_key, 'lost');
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_lost_for(uuid, uuid) IS
  'Whoever confirms her, or the union''s DSO for a school''s, ends her key for her, on a call (db/212): the key ends, and every session of hers. THE API need check nothing more than the caller''s own token.';


-- ── 7 · Turning it on ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION second_step_turn_on(p_session uuid, p_school uuid DEFAULT NULL)
RETURNS TABLE (ok boolean, reason text, not_confirmed jsonb) AS $$
DECLARE v_me uuid := app_user_id(); v_no text; v_left jsonb;
BEGIN
  IF NOT second_step_session(p_session) THEN v_no := 'not_signed_in';
  ELSIF NOT EXISTS (SELECT 1 FROM second_step_roles(v_me) r WHERE r.role = 'superadmin' AND r.school_id IS NULL) THEN v_no := 'not_owner';
  ELSIF NOT second_step_confirmed(v_me, 'superadmin', NULL) THEN v_no := 'not_confirmed';
  ELSIF NOT second_step_key_passed(p_session) THEN v_no := 'pass_first';
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::jsonb; RETURN; END IF;

  -- Everyone the step will ask there whom nobody has confirmed: they are shut out until somebody does.
  SELECT coalesce(jsonb_agg(jsonb_build_object('personId', x.person_id, 'name', x.name, 'role', x.role) ORDER BY x.name, x.role), '[]') INTO v_left
    FROM (SELECT DISTINCT a.person_id, u.name, r.role
            FROM (SELECT DISTINCT q.person_id FROM role_assignment q WHERE q.active AND q.school_id IS NOT DISTINCT FROM p_school) a
            JOIN app_user u ON u.id = a.person_id
           CROSS JOIN LATERAL second_step_roles(a.person_id) r
           WHERE r.school_id IS NOT DISTINCT FROM p_school AND NOT second_step_confirmed(a.person_id, r.role, p_school)) x;

  IF p_school IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM school s WHERE s.id = p_school AND s.archived_at IS NULL) THEN v_no := 'no_such_school';
    ELSIF NOT EXISTS (SELECT 1 FROM second_step_switch s WHERE s.school_id IS NULL) THEN v_no := 'platform_first';
    -- A union and the federation have officers and no principal.
    ELSIF NOT EXISTS (SELECT 1 FROM school s WHERE s.id = p_school AND s.kind IN ('union', 'federation'))
      AND NOT EXISTS (SELECT 1 FROM role_assignment a WHERE a.role = 'principal' AND a.school_id = p_school AND a.active
                         AND second_step_confirmed(a.person_id, 'principal', p_school)) THEN v_no := 'no_confirmed_principal';
    ELSIF (SELECT count(*) FROM dso_people_at(p_school) d WHERE second_step_confirmed(d.person_id, 'dso', p_school)) < 2 THEN v_no := 'two_confirmed_officers';
    END IF;
  END IF;
  IF v_no IS NULL THEN
    INSERT INTO second_step_switch (school_id, turned_on_by) VALUES (p_school, v_me) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN v_no := 'already_on'; END IF;
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, v_left; RETURN; END IF;
  INSERT INTO access_log (school_id, person_id, resource, fields, device_id) VALUES (p_school, v_me, 'second_step', ARRAY['turned_on'], app_device_id());
  RETURN QUERY SELECT true, NULL::text, v_left;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION second_step_turn_on(uuid, uuid) IS
  'The owner turns the step on: for the platform (null) first, then a school with a confirmed principal and two confirmed DSOs, or a union or federation with two confirmed DSOs (db/212). Answers who there nobody has confirmed yet. No function turns it off. THE API need check nothing more than the caller''s own token.';


-- ── 8 · Who may call them, and what this file promised ─────────────
CREATE OR REPLACE FUNCTION pg_temp._v212_fns() RETURNS TABLE (fn text, app boolean) AS $$
  SELECT p.oid::regprocedure::text,
         p.proname = ANY (ARRAY['second_step_challenge_start', 'second_step_key_mine', 'second_step_pass', 'second_step_key_record', 'second_step_digits_renew',
                                'second_step_lock', 'second_step_waiting', 'second_step_confirm', 'second_step_refuse', 'second_step_owner_confirm',
                                'second_step_codes_print', 'second_step_code_use', 'second_step_lost', 'second_step_lost_for', 'second_step_turn_on', 'second_step_mine_roles'])
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname = ANY (ARRAY['second_step_challenge_start', 'second_step_key_mine', 'second_step_pass', 'second_step_key_record', 'second_step_digits_renew',
                                'second_step_lock', 'second_step_waiting', 'second_step_confirm', 'second_step_refuse', 'second_step_owner_confirm',
                                'second_step_codes_print', 'second_step_code_use', 'second_step_lost', 'second_step_lost_for', 'second_step_turn_on', 'second_step_mine_roles',
                                'second_step_confirmation_kept', 'second_step_same', 'second_step_hold', 'second_step_session', 'second_step_key_passed',
                                'second_step_roles', 'second_step_confirmed', 'second_step_standing_key', 'second_step_key_now', 'second_step_only_owner', 'second_step_ruled_out',
                                'second_step_above', 'second_step_confirm_refusal', 'second_step_confirmer', 'second_step_principal_can', 'second_step_officer_can', 'second_step_log', 'second_step_tell', 'second_step_school_words', 'second_step_challenge_take',
                                'second_step_key_end', 'second_step_code_take', 'second_step_role_again', 'second_step_lone_owner', 'second_step_key_confirm'])
$$ LANGUAGE sql STABLE;
DO $grants$
DECLARE f record; r text;
BEGIN
  FOR f IN SELECT * FROM pg_temp._v212_fns() LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f.fn);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f.fn, r); END IF;
    END LOOP;
    IF f.app THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f.fn); END IF;
  END LOOP;
END $grants$;

DO $check$
DECLARE f record; t text;
BEGIN
  IF (SELECT count(*) FILTER (WHERE app) || ' of ' || count(*) FROM pg_temp._v212_fns()) <> '16 of 41' THEN
    RAISE EXCEPTION 'db/212: % functions, not 16 of 41', (SELECT count(*) FILTER (WHERE app) || ' of ' || count(*) FROM pg_temp._v212_fns());
  END IF;
  FOR f IN SELECT x.*, p.* FROM pg_temp._v212_fns() x JOIN pg_proc p ON p.oid = x.fn::regprocedure LOOP
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (f.proconfig), false)
       OR NOT (f.prosecdef OR f.proname IN ('second_step_same', 'second_step_confirmation_kept')) THEN
      RAISE EXCEPTION 'db/212: % is not a definer with its search_path pinned', f.fn;
    END IF;
    IF EXISTS (SELECT 1 FROM aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
                WHERE a.grantee <> f.proowner AND NOT (f.app AND a.grantee = 'scrbrd_app'::regrole)) OR has_function_privilege('scrbrd_app', f.fn, 'EXECUTE') <> f.app THEN
      RAISE EXCEPTION 'db/212: % is executable by the wrong roles', f.fn;
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['second_step_switch', 'second_step_key', 'second_step_confirmation', 'second_step_code', 'second_step_challenge', 'second_step_try'] LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = t::regclass)
       OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = t::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
                   WHERE c.oid = t::regclass AND x.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/212: % is not closed to everybody but its owner', t;
    END IF;
  END LOOP;
END $check$;

RESET lock_timeout;
