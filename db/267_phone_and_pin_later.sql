-- ═══════════════════════════════════════════════════════════════════
-- db/267 · A boy with no email, later: two boys on one phone, a PIN of
--          his own, eighteen, a Google sign-in, and a phone left sixty days
--
-- docs/design/BOY_NO_EMAIL.md, slice 4, on db/264 and db/265.
--
-- ONE PHONE, TWO BOYS. Each is added to it separately, so it holds a key
-- for each. Where another key that is kept on the same phone is alive, a
-- PIN is asked every time it is opened, and not twice a day. A page that is
-- open is carried on, until another boy opens that phone: then the one
-- before him is signed out of it, and his notices leave it.
--
-- One transaction, safe to run twice. Runs as the owner. Nothing here
-- switches anything on.
-- ═══════════════════════════════════════════════════════════════════
SET lock_timeout = '5s';

DO $$ BEGIN
  IF to_regprocedure('phone_held(uuid)') IS NULL THEN RAISE EXCEPTION 'db/267: db/265 comes first'; END IF;
END $$;

CREATE INDEX IF NOT EXISTS auth_device_key_phone ON auth_device_key (device_id) WHERE ended_at IS NULL;

-- ── 1 · Two boys, one phone ────────────────────────────────────────
-- Somebody else's key is kept on this phone too.
CREATE OR REPLACE FUNCTION phone_shared(p_key uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM auth_device_key k JOIN auth_device_key o ON o.device_id = k.device_id AND o.user_id <> k.user_id AND o.ended_at IS NULL AND o.kept
                  WHERE k.id = p_key)
$$;

-- What a phone is asked for now (phone_pin_due()); and on a shared one the PIN, unless it was given in this same transaction or
-- the page that asks is open and nobody else has opened the phone since.
CREATE OR REPLACE FUNCTION phone_pin_due_at(p_key uuid, p_session uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(phone_pin_due(k.id),
         CASE WHEN p.pin_mac IS NOT NULL AND k.pin_at IS DISTINCT FROM now() AND phone_shared(k.id)
               AND NOT EXISTS (SELECT 1 FROM auth_session s WHERE s.id = p_session AND s.device_key_id = k.id AND s.revoked_at IS NULL AND s.expires_at > now() - interval '5 minutes'
                                  AND NOT EXISTS (SELECT 1 FROM auth_session o WHERE o.device_id = k.device_id AND o.user_id <> k.user_id AND o.revoked_at IS NULL AND o.issued_at > s.issued_at))
              THEN 'pin_needed' END)
    FROM auth_device_key k JOIN pupil_pin p ON p.user_id = k.user_id WHERE k.id = p_key
$$;

-- He opens it: whoever had it before him is signed out of it. A session somebody is renewing at this moment is passed over,
-- and asks for its PIN the next time.
CREATE OR REPLACE FUNCTION phone_one_at_a_time(p_key uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE k auth_device_key;
BEGIN
  SELECT * INTO k FROM auth_device_key x WHERE x.id = p_key;
  IF NOT phone_account(k.user_id) THEN RETURN; END IF;
  DELETE FROM auth_session s WHERE s.id IN (SELECT o.id FROM auth_session o WHERE o.device_id = k.device_id AND o.user_id <> k.user_id AND phone_account(o.user_id) FOR UPDATE SKIP LOCKED);
  UPDATE device_push_token t SET retired_at = now(), retired_reason = 'signed_out'
   WHERE t.id IN (SELECT o.id FROM device_push_token o WHERE o.device_id = k.device_id AND o.person_id <> k.user_id AND o.retired_at IS NULL AND phone_account(o.person_id) FOR UPDATE SKIP LOCKED);
END $$;

-- The keys a phone says it holds, as they stand beside the boy whose code it has just opened: 'his', and it opens his page now;
-- 'was_his', and it does not, or not yet; or 'gone', nobody's. Another boy's is not answered.
CREATE OR REPLACE FUNCTION phone_keys_here(p_player uuid, p_keys uuid[]) RETURNS TABLE (key_id uuid, standing text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT w.id, CASE WHEN k.id IS NULL THEN 'gone' WHEN phone_added_asks(k.id) IS NULL AND EXISTS (SELECT 1 FROM phone_live(k.user_id) l WHERE l = k.id) THEN 'his' ELSE 'was_his' END
    FROM unnest(p_keys[1:10]) w(id) LEFT JOIN auth_device_key k ON k.id = w.id
   WHERE app_user_id() IS NULL AND (k.id IS NULL OR k.user_id = phone_account_of(p_player, NULL)
      OR EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = k.user_id AND p_player IN (c.match_id, c.player_id)))
$$;

-- ── 8 · Existing bodies, each at one line of its own ───────────────
-- No line here is a comment: a database whose comments were taken out has the same ones.
DO $edits$
DECLARE e record; v_src text; v_def text; v_acl text;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('stay_renew(uuid,text,uuid,integer)',
     $a$  IF v_no IS NULL THEN v_no := phone_pin_due(k.id); END IF;
$a$,
     $b$  IF v_no IS NULL THEN v_no := phone_pin_due_at(k.id, p_session); END IF;
$b$),
    ('stay_renew(uuid,text,uuid,integer)',
     $a$    INSERT INTO auth_session (user_id, device_id, epoch, expires_at, device_key_id, resumed)
$a$,
     $b$    PERFORM phone_one_at_a_time(k.id);
    INSERT INTO auth_session (user_id, device_id, epoch, expires_at, device_key_id, resumed)
$b$)
  ) AS x(fn, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b IN v_src) > 0;
    IF length(v_src) - length(replace(v_src, e.a, '')) <> length(e.a) THEN
      RAISE EXCEPTION 'db/267: % does not hold the line this file changes, once', e.fn;
    END IF;
    v_def := pg_get_functiondef(e.fn::regprocedure);
    EXECUTE replace(v_def, e.a, e.b);
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = e.fn::regprocedure AND position(e.b IN p.prosrc) > 0 AND p.prosecdef AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/267: % did not take its edit, or lost its rights', e.fn;
    END IF;
  END LOOP;
END $edits$;

-- ── 9 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['phone_keys_here(uuid,uuid[])'];
  own constant text[] := ARRAY['phone_shared(uuid)', 'phone_pin_due_at(uuid,uuid)', 'phone_one_at_a_time(uuid)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR NOT p.prosecdef
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app)) THEN
      RAISE EXCEPTION 'db/267: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
