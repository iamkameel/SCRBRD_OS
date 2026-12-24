-- ══════════════════════════════════════════════════════════════════
--  220 · Staying signed in: a phone's own key
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/STAYING_SIGNED_IN.md, slice 2. The token is as it was:
-- thirty minutes, checked on every request (db/85). What is new is a DEVICE KEY,
-- made by the browser inside a sign-in, that does one thing: get the next token.
-- OFF UNTIL THE OWNER TURNS IT ON: stay_switch ships empty, nothing here fills it,
-- and while it is empty no key is made and no answer changes.
--
-- WHAT THIS ADDS
--   1. Three tables, closed to the application:
--        stay_switch       one row while it is on
--        auth_device_key   person, device, public key, kept or not, the account's epoch
--        stay_challenge    what a key was asked to sign: two minutes, one use
--      and on auth_session: device_key_id (the key it renews by), resumed (opened by a
--      key, or by a person already signed in, and not by a sign-in), and one more
--      reason to end, new_code.
--   2. auth_session_open_by(): a sign-in, with the phone's key if it sent one. Never for
--      somebody already signed in, so a token can add no key. A sign-in by the office's
--      code ends that person's other devices (never her pad's key).
--   3. stay_challenge_start(), stay_key_public(), stay_renew(): the renewal. Inside the
--      session it names, or, for a kept key, in a new one: the second step is a stamp on
--      a session (db/209), so renewing neither lengthens nor loses it, and a refresh
--      asks again. THE API checks the signature before it calls stay_renew().
--   4. stay_limits(): for how long, from the roles held at that moment, the strictest
--      counting (Kameel, 24 Dec 2026):
--        a parent, a pupil, no school   30 days since last opened, 180 at most
--        a coach, a scorer, the rest    14 days, 90 at most
--        whoever the second step is for 12 hours, and only where it is on; where it is
--                                       off, only while the page stays open
--        a device not kept              only while the page stays open, 12 hours at most
--   5. stay_real_sign_in(): was this session opened by a sign-in in the last 30 minutes?
--      Adding a way to sign in asks it. While the switch is off the answer is yes.
--   6. A session ended on purpose ends its key (a trigger), so every way of ending one
--      that stands today ends the key too. stay_state(), stay_turn(): the owner's switch. Turning it off ends every key: everybody is out within 30 minutes.
--
-- auth_session_open() (db/85) is given again with one word more: a session a signed-in
-- person opens for himself is `resumed`. db/85 PASTED AGAIN AFTER THIS takes it back:
-- paste this file again after it. The two functions of db/197 and db/198 that end an office
-- code's sessions no longer pass over one that has a key. app_session_begin() is not touched.
--
-- TO PASTE: after db/212, as the schema owner, as one run. It locks auth_session for a
-- moment. Safe to paste twice. SCHEMA FIRST. Its proof is db/99 §200.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('second_step_roles(uuid)') IS NULL OR to_regprocedure('auth_epoch_bump(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'db/220 needs db/85 and db/212: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'auth_session'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/220: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  LOCK TABLE auth_session IN ACCESS EXCLUSIVE MODE;
END $guard$;


-- ── 1 · The tables ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS stay_switch (
  one          boolean PRIMARY KEY DEFAULT true CHECK (one),
  turned_on_at timestamptz NOT NULL DEFAULT now(),
  turned_on_by uuid REFERENCES app_user(id) ON DELETE SET NULL
);
COMMENT ON TABLE stay_switch IS 'Is staying signed in on (db/220)? Empty: off. The owner turns it on (stay_turn()).';

CREATE TABLE IF NOT EXISTS auth_device_key (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  device_id  text NOT NULL CHECK (btrim(device_id) <> '' AND length(device_id) <= 200),
  public_jwk jsonb NOT NULL CHECK (public_jwk ?& ARRAY['kty', 'crv', 'x', 'y'] AND length(public_jwk::text) <= 400),
  kept       boolean NOT NULL,
  epoch      integer NOT NULL CHECK (epoch >= 0),
  name       text CHECK (length(name) BETWEEN 1 AND 80),
  made_at    timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  ended_why  text CHECK (ended_why IN ('signed_out', 'role_elsewhere', 'guardian_role', 'new_code', 'over', 'switched_off')),
  CONSTRAINT auth_device_key_ending_is_whole CHECK ((ended_at IS NULL) = (ended_why IS NULL))
);
CREATE INDEX IF NOT EXISTS auth_device_key_live ON auth_device_key (user_id) WHERE ended_at IS NULL;
COMMENT ON TABLE auth_device_key IS 'A phone''s key to its owner''s next token (db/220). The public half only. No policy, no privilege: functions alone.';

CREATE TABLE IF NOT EXISTS stay_challenge (
  hash       text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'),
  key_id     uuid NOT NULL REFERENCES auth_device_key(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS stay_challenge_by_key ON stay_challenge (key_id, expires_at);

ALTER TABLE auth_session ADD COLUMN IF NOT EXISTS device_key_id uuid REFERENCES auth_device_key(id) ON DELETE SET NULL;
ALTER TABLE auth_session ADD COLUMN IF NOT EXISTS resumed boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS auth_session_by_key ON auth_session (device_key_id) WHERE device_key_id IS NOT NULL;

-- A session ended on purpose ends the key it renews by, and whatever else that key
-- opened: one rule, whichever door ended it, those of db/85, db/197 and db/198 among them.
CREATE OR REPLACE FUNCTION auth_session_ends_key() RETURNS trigger AS $$
BEGIN
  UPDATE auth_device_key k SET ended_at = now(), ended_why = NEW.revoked_reason WHERE k.id = NEW.device_key_id AND k.ended_at IS NULL;
  UPDATE auth_session s SET revoked_at = now(), revoked_reason = NEW.revoked_reason WHERE s.device_key_id = NEW.device_key_id AND s.revoked_at IS NULL;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS auth_session_ends_key ON auth_session;
CREATE TRIGGER auth_session_ends_key AFTER UPDATE OF revoked_at ON auth_session
  FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL AND NEW.device_key_id IS NOT NULL)
  EXECUTE FUNCTION auth_session_ends_key();

-- db/197 and db/198 end the sessions an office's code opened, when the account is given
-- a guardian's role or one at another school. They pass over a session whose half hour
-- is up. One with a key is not over by that, so they no longer pass it over.
DO $code$
DECLARE f text; v text;
BEGIN
  FOREACH f IN ARRAY ARRAY['role_assignment_ends_code_sessions()', 'guardian_code_sessions_end(uuid)'] LOOP
    v := pg_get_functiondef(f::regprocedure);
    IF position('(s.expires_at > now() OR s.device_key_id IS NOT NULL)' IN v) > 0 THEN CONTINUE; END IF;
    IF (length(v) - length(replace(v, 's.expires_at > now()', ''))) <> length('s.expires_at > now()') THEN
      RAISE EXCEPTION 'db/220: % is not db/198''s any more', f;
    END IF;
    EXECUTE replace(v, 's.expires_at > now()', '(s.expires_at > now() OR s.device_key_id IS NOT NULL)');
  END LOOP;
END $code$;

DO $reasons$
DECLARE v_def text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO v_def FROM pg_constraint c
   WHERE c.conrelid = 'auth_session'::regclass AND c.conname = 'auth_session_revoked_reason_check';
  IF v_def = 'CHECK ((revoked_reason = ANY (ARRAY[''signed_out''::text, ''role_elsewhere''::text, ''guardian_role''::text])))' THEN
    ALTER TABLE auth_session DROP CONSTRAINT auth_session_revoked_reason_check;
    ALTER TABLE auth_session ADD CONSTRAINT auth_session_revoked_reason_check CHECK (revoked_reason IN ('signed_out', 'role_elsewhere', 'guardian_role', 'new_code'));
  ELSIF v_def IS NULL OR position('new_code' IN v_def) = 0 THEN
    RAISE EXCEPTION 'db/220: auth_session''s revoked_reason check is not db/198''s any more: %', v_def;
  END IF;
END $reasons$;


-- ── 2 · Signing in ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION stay_on() RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM stay_switch)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/85's, and `resumed` for a session a signed-in person opens for himself.
CREATE OR REPLACE FUNCTION auth_session_open(p_user uuid, p_device text, p_ttl_sec integer)
RETURNS TABLE (session_id uuid, epoch integer) AS $$
DECLARE v_id uuid; v_epoch integer;
BEGIN
  IF app_pad_scoped() OR (app_user_id() IS NOT NULL AND app_user_id() IS DISTINCT FROM p_user) THEN RETURN; END IF;
  IF p_user IS NULL OR p_device IS NULL OR btrim(p_device) = '' OR length(p_device) > 200
     OR p_ttl_sec IS NULL OR p_ttl_sec NOT BETWEEN 60 AND 86400 THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_user AND u.active) THEN RETURN; END IF;
  -- The session a live key was made in stays: ending it is how the key is ended.
  DELETE FROM auth_session s WHERE s.user_id = p_user AND s.expires_at < now() - interval '1 day'
     AND (s.resumed OR NOT EXISTS (SELECT 1 FROM auth_device_key k WHERE k.id = s.device_key_id AND k.ended_at IS NULL));
  v_epoch := auth_epoch_of(p_user);
  INSERT INTO auth_session (user_id, device_id, epoch, expires_at, resumed)
  VALUES (p_user, p_device, v_epoch, now() + make_interval(secs => p_ttl_sec), app_user_id() IS NOT NULL)
  RETURNING id INTO v_id;
  RETURN QUERY SELECT v_id, v_epoch;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A sign-in, and the key it was sent with. No key is made while the switch is off, or
-- when none was sent; the session is the same either way. key_id says which.
CREATE OR REPLACE FUNCTION auth_session_open_by(p_user uuid, p_device text, p_ttl_sec integer, p_by_code boolean,
                                                p_jwk jsonb DEFAULT NULL, p_kept boolean DEFAULT false, p_name text DEFAULT NULL)
RETURNS TABLE (session_id uuid, epoch integer, key_id uuid) AS $$
#variable_conflict use_column
DECLARE v_id uuid; v_epoch integer; v_key uuid;
BEGIN
  IF app_user_id() IS NOT NULL THEN RETURN; END IF;
  SELECT o.session_id, o.epoch INTO v_id, v_epoch FROM auth_session_open(p_user, p_device, p_ttl_sec) o;
  IF v_id IS NULL THEN RETURN; END IF;
  IF stay_on() THEN
    -- The office's code: whatever phone she lost is out. Her pad's key stays: a match is not lost by it.
    IF p_by_code THEN
      UPDATE auth_session s SET revoked_at = now(), revoked_reason = 'new_code'
       WHERE s.user_id = p_user AND s.revoked_at IS NULL AND s.id <> v_id;
    END IF;
    DELETE FROM auth_device_key k WHERE k.user_id = p_user AND k.used_at < now() - interval '1 year';
    IF p_jwk IS NOT NULL THEN
      INSERT INTO auth_device_key (user_id, device_id, public_jwk, kept, epoch, name)
      VALUES (p_user, p_device, p_jwk, coalesce(p_kept, false), v_epoch, left(nullif(btrim(p_name), ''), 80)) RETURNING id INTO v_key;
      UPDATE auth_session s SET device_key_id = v_key WHERE s.id = v_id;
    END IF;
  END IF;
  RETURN QUERY SELECT v_id, v_epoch, v_key;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION auth_session_open_by(uuid, text, integer, boolean, jsonb, boolean, text) IS
  'A sign-in opens a session, and keeps the phone''s public key if one came with it (db/220). THE API must have proved who this is. Nothing for anybody already signed in.';

CREATE OR REPLACE FUNCTION stay_real_sign_in(p_session uuid) RETURNS boolean AS $$
  SELECT NOT stay_on() OR EXISTS (
    SELECT 1 FROM auth_session s WHERE s.id = p_session AND s.user_id = app_user_id() AND NOT s.resumed AND s.issued_at > now() - interval '30 minutes')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · For how long ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION stay_limits(p_user uuid, p_kept boolean)
RETURNS TABLE (page_only boolean, since_opened interval, at_most interval) AS $$
  WITH live AS (
    SELECT a.role, a.school_id, a.expires_at IS NOT NULL AS borrowed FROM role_assignment a
     WHERE a.person_id = p_user AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at  IS NULL OR a.expires_at  >  now())
  ), each AS (
    SELECT l.role, (l.borrowed OR NOT second_step_exempt(l.role))
                   AND EXISTS (SELECT 1 FROM role_capability rc WHERE rc.role = l.role AND rc.second_step) AS staff,
           EXISTS (SELECT 1 FROM second_step_switch s WHERE s.school_id IS NOT DISTINCT FROM l.school_id) AS step_on
      FROM live l
  ), sums AS (
    SELECT coalesce(bool_or(e.staff), false) AS staff, coalesce(bool_or(e.staff AND NOT e.step_on), false) AS unguarded,
           -- Whoever is not named here has the shorter time.
           coalesce(bool_and(e.role = ANY (ARRAY['guardian', 'player', 'selfaccess', 'enquiry', 'spectator'])), true) AS family
      FROM each e
  )
  SELECT NOT p_kept OR s.unguarded,
         CASE WHEN NOT p_kept OR s.staff THEN interval '12 hours' WHEN s.family THEN interval '30 days'  ELSE interval '14 days' END,
         CASE WHEN NOT p_kept OR s.staff THEN interval '12 hours' WHEN s.family THEN interval '180 days' ELSE interval '90 days' END
    FROM sums s
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 4 · Renewing ───────────────────────────────────────────────────
-- What the API verifies a signature against. Nothing for a key it does not know.
CREATE OR REPLACE FUNCTION stay_key_public(p_key uuid) RETURNS jsonb AS $$
  SELECT k.public_jwk FROM auth_device_key k WHERE k.id = p_key
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Two tabs may each hold one: a new one does not take the last one's place. The newest eight stand.
CREATE OR REPLACE FUNCTION stay_challenge_start(p_key uuid, p_hash text) RETURNS boolean AS $$
BEGIN
  IF app_user_id() IS NOT NULL OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth_device_key k WHERE k.id = p_key) THEN RETURN false; END IF;
  DELETE FROM stay_challenge c WHERE c.key_id = p_key AND (c.expires_at <= now()
     OR c.hash IN (SELECT o.hash FROM stay_challenge o WHERE o.key_id = p_key ORDER BY o.expires_at DESC OFFSET 7));
  INSERT INTO stay_challenge (hash, key_id, expires_at) VALUES (p_hash, p_key, now() + interval '2 minutes') ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION stay_challenge_start(uuid, text) IS
  'Keeps the hash of a challenge for a device key (db/220). THE API must have made it itself, from 32 random bytes, and hashed it with the server''s secret.';

/**
 * The next token's session, or why not:
 *   stay_proof       the challenge is not this key's, is old, or was used. It ends nothing.
 *   stay_over        the time is up, or the switch is off. The page is kept, behind the sign-in.
 *   session_revoked  ended on purpose: signed out, a new code, the account. The page goes.
 */
CREATE OR REPLACE FUNCTION stay_renew(p_key uuid, p_hash text, p_session uuid, p_ttl_sec integer)
RETURNS TABLE (ok boolean, reason text, user_id uuid, device_id text, session_id uuid, epoch integer, resumed boolean) AS $$
#variable_conflict use_column
DECLARE k auth_device_key; s auth_session; l record; v_no text; v_epoch integer; v_id uuid;
BEGIN
  IF app_user_id() IS NOT NULL OR p_ttl_sec IS NULL OR p_ttl_sec NOT BETWEEN 60 AND 86400 THEN v_no := 'stay_proof';
  ELSE
    -- Held to the end, sessions before their key as whatever ends them takes them: that waits, and then ends the one made here too.
    PERFORM 1 FROM auth_session x WHERE x.device_key_id = p_key ORDER BY x.id FOR UPDATE;
    SELECT * INTO k FROM auth_device_key x WHERE x.id = p_key FOR UPDATE;
    IF NOT FOUND THEN v_no := 'stay_over';
    ELSE
      DELETE FROM stay_challenge c WHERE c.hash = p_hash AND c.key_id = p_key AND c.expires_at > now();
      IF NOT FOUND THEN v_no := 'stay_proof'; END IF;
    END IF;
  END IF;
  IF v_no IS NULL THEN
    v_epoch := auth_epoch_of(k.user_id);
    SELECT * INTO s FROM auth_session x WHERE x.id = p_session;
    SELECT * INTO l FROM stay_limits(k.user_id, k.kept);
    v_no := CASE
      WHEN NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = k.user_id AND u.active) OR k.epoch <> v_epoch
        OR k.ended_why NOT IN ('over', 'switched_off') THEN 'session_revoked'
      WHEN s.id IS NOT NULL AND (s.device_key_id IS DISTINCT FROM k.id OR s.revoked_at IS NOT NULL) THEN 'session_revoked'
      WHEN k.ended_at IS NOT NULL OR NOT stay_on() THEN 'stay_over'
      WHEN k.used_at + l.since_opened <= now() OR k.made_at + l.at_most <= now() THEN 'stay_over'
      -- Not kept, or a role whose records the step does not guard: the page that signed in, and no other.
      WHEN l.page_only AND (s.id IS NULL OR s.expires_at <= now() - interval '5 minutes') THEN 'stay_over' END;
  END IF;
  IF v_no IS NOT NULL THEN
    -- Its time is up for good, whatever roles she holds tomorrow.
    IF v_no = 'stay_over' AND k.id IS NOT NULL THEN
      UPDATE auth_device_key x SET ended_at = now(), ended_why = 'over'
       WHERE x.id = k.id AND x.ended_at IS NULL AND (x.used_at + l.since_opened <= now() OR x.made_at + l.at_most <= now());
    END IF;
    RETURN QUERY SELECT false, v_no, NULL::uuid, NULL::text, NULL::uuid, NULL::integer, NULL::boolean; RETURN;
  END IF;
  UPDATE auth_device_key x SET used_at = now() WHERE x.id = k.id;
  IF s.id IS NOT NULL AND s.expires_at > now() - interval '5 minutes' THEN
    UPDATE auth_session x SET expires_at = greatest(x.expires_at, now() + make_interval(secs => p_ttl_sec)) WHERE x.id = s.id;
    v_id := s.id;
  ELSE
    DELETE FROM auth_session x WHERE x.device_key_id = k.id AND x.resumed AND x.expires_at < now() - interval '1 day';
    INSERT INTO auth_session (user_id, device_id, epoch, expires_at, device_key_id, resumed)
    VALUES (k.user_id, k.device_id, v_epoch, now() + make_interval(secs => p_ttl_sec), k.id, true) RETURNING id INTO v_id;
  END IF;
  RETURN QUERY SELECT true, NULL::text, k.user_id, k.device_id, v_id, v_epoch, v_id IS DISTINCT FROM s.id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION stay_renew(uuid, text, uuid, integer) IS
  'The next token''s session, for a device key (db/220). THE API must have checked the key''s signature over this challenge and this session first.';


-- ── 5 · The owner's switch ─────────────────────────────
CREATE OR REPLACE FUNCTION stay_owner() RETURNS boolean AS $$
  SELECT NOT app_pad_scoped() AND EXISTS (SELECT 1 FROM second_step_roles(app_user_id()) r WHERE r.role = 'superadmin' AND r.school_id IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The owner's own view: is it on, since when, and how many phones are kept. Nothing for anybody else.
CREATE OR REPLACE FUNCTION stay_state() RETURNS TABLE (is_on boolean, since timestamptz, phones integer) AS $$
  SELECT stay_on(), (SELECT w.turned_on_at FROM stay_switch w),
         (SELECT count(*)::int FROM auth_device_key k WHERE k.kept AND k.ended_at IS NULL AND k.epoch = auth_epoch_of(k.user_id))
   WHERE stay_owner()
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION stay_turn(p_on boolean) RETURNS TABLE (ok boolean, reason text) AS $$
BEGIN
  IF p_on IS NULL OR NOT stay_owner() THEN RETURN QUERY SELECT false, 'not_owner'; RETURN; END IF;
  -- Turning it off is never kept waiting for the step.
  IF p_on AND NOT second_step_passed() THEN RETURN QUERY SELECT false, 'pass_first'; RETURN; END IF;
  IF p_on THEN INSERT INTO stay_switch (turned_on_by) VALUES (app_user_id()) ON CONFLICT DO NOTHING;
  ELSE DELETE FROM stay_switch; END IF;
  IF NOT FOUND THEN RETURN QUERY SELECT false, CASE WHEN p_on THEN 'already_on' ELSE 'already_off' END; RETURN; END IF;
  IF NOT p_on THEN UPDATE auth_device_key k SET ended_at = now(), ended_why = 'switched_off' WHERE k.ended_at IS NULL; END IF;
  INSERT INTO access_log (person_id, resource, fields, device_id)
  VALUES (app_user_id(), 'stay_signed_in', ARRAY[CASE WHEN p_on THEN 'turned_on' ELSE 'turned_off' END], app_device_id());
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION stay_turn(boolean) IS 'The owner turns staying signed in on or off (db/220). Off ends every device key; the tokens out run to their own half hour.';


-- ── 6 · Who may call them, and what this file promised ─────────────
DO $grants$
DECLARE
  app text[] := ARRAY['auth_session_open(uuid,text,integer)', 'auth_session_open_by(uuid,text,integer,boolean,jsonb,boolean,text)', 'stay_real_sign_in(uuid)',
                      'stay_key_public(uuid)', 'stay_challenge_start(uuid,text)', 'stay_renew(uuid,text,uuid,integer)', 'stay_state()', 'stay_turn(boolean)'];
  own text[] := ARRAY['stay_on()', 'stay_limits(uuid,boolean)', 'stay_owner()', 'auth_session_ends_key()'];
  tables text[] := ARRAY['stay_switch', 'auth_device_key', 'stay_challenge', 'auth_session'];
  f text; t text; r text; p pg_proc;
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
      RAISE EXCEPTION 'db/220: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, scrbrd_app', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON %I FROM %I', t, r); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_policy x WHERE x.polrelid = t::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = t::regclass AND a.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/220: % is reachable by somebody other than its owner', t;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
