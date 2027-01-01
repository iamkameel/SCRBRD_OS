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
-- A PIN OF HIS OWN. He changes it himself, the old one first. A wrong old
-- one is one of the same five. Every parent who has agreed is told that it
-- changed, and nobody what to.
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

-- ── 2 · He changes his own PIN ─────────────────────────────────────
-- What it may not be: his year, and his day and month either way round.
CREATE OR REPLACE FUNCTION my_pin_digits() RETURNS TABLE (account_id uuid, digits text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT n.user_id, CASE WHEN p.born IS NULL THEN '{}'::text[] ELSE ARRAY[to_char(p.born, 'YYYY'), to_char(p.born, 'DDMM'), to_char(p.born, 'MMDD')] END
    FROM pupil_pin n JOIN app_user u ON u.id = n.user_id AND u.active LEFT JOIN player p ON p.id = u.player_id
   WHERE n.user_id = app_user_id() AND NOT app_pad_scoped()
$$;

-- The count and the compare are one statement, under the row's lock, as at his phone's own door (pupil_pin_try()).
CREATE OR REPLACE FUNCTION pupil_pin_change(p_old text, p_new text) RETURNS TABLE (ok boolean, reason text, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_boy uuid; v_school uuid; v_wrong integer; v_told date; v_no text;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::integer; RETURN; END IF;
  IF p_old IS NULL OR p_new IS NULL OR p_old !~ '^[0-9a-f]{64}$' OR p_new !~ '^[0-9a-f]{64}$' THEN RETURN QUERY SELECT false, 'pin_required'::text, NULL::integer; RETURN; END IF;
  SELECT coalesce(c.player_id, c.match_id), c.school_id INTO v_boy, v_school FROM pupil_claim c WHERE c.user_id = v_me AND c.state = 'open' LIMIT 1;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  PERFORM 1 FROM pupil_pin p WHERE p.user_id = v_me FOR UPDATE;
  -- The office let him choose one, or what he chose there waits for a second person: that is how it changes.
  v_no := CASE WHEN NOT FOUND OR v_boy IS NULL OR NOT pupil_account_opened(v_me) THEN 'no_phone_account'
               WHEN EXISTS (SELECT 1 FROM pupil_pin_reset r WHERE r.user_id = v_me AND r.settled_at IS NULL AND (r.chosen_at IS NOT NULL OR r.until > now())) THEN 'pin_choose'
               WHEN p_old = p_new THEN 'pin_same' END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::integer; RETURN; END IF;
  UPDATE pupil_pin p
     SET wrong = CASE WHEN p.pin_mac = p_old THEN 0 ELSE p.wrong + 1 END,
         locked_at = CASE WHEN p.pin_mac <> p_old AND p.wrong + 1 >= 5 THEN now() END,
         pin_mac = CASE WHEN p.pin_mac = p_old THEN p_new ELSE p.pin_mac END,
         set_by = CASE WHEN p.pin_mac = p_old THEN v_me ELSE p.set_by END,
         set_how = CASE WHEN p.pin_mac = p_old THEN 'self' ELSE p.set_how END,
         set_at = CASE WHEN p.pin_mac = p_old THEN now() ELSE p.set_at END
   WHERE p.user_id = v_me AND p.pin_mac IS NOT NULL AND p.locked_at IS NULL
   RETURNING p.wrong, p.told_on INTO v_wrong, v_told;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'pin_locked'::text, 0; RETURN; END IF;
  IF v_wrong = 0 THEN
    -- Every other phone of his asks for the new one; the page he did it on stays open.
    DELETE FROM auth_session s WHERE s.user_id = v_me AND s.device_id IS DISTINCT FROM app_device_id();
    UPDATE auth_device_key k SET pin_at = NULL WHERE k.user_id = v_me AND k.ended_at IS NULL AND k.device_id IS DISTINCT FROM app_device_id();
    PERFORM phone_tell(v_me, 'Your child changed his own PIN', 'He changed the PIN of his phone himself today, with the old one. SCRBRD does not say what it is. If it was not him, open Family: you can choose a new PIN, or remove the phone.', NULL);
    PERFORM pupil_claim_log('pupil_pin.changed', v_school, ARRAY[v_boy]);
    RETURN QUERY SELECT true, NULL::text, NULL::integer; RETURN;
  END IF;
  PERFORM phone_wrong_told(v_me, v_wrong, v_told);
  -- Locked: this page closes too, as his phone does at the fifth.
  IF v_wrong >= 5 THEN PERFORM phone_lock(v_me, NULL); END IF;
  RETURN QUERY SELECT false, CASE WHEN v_wrong >= 5 THEN 'pin_locked' ELSE 'pin_wrong' END, 5 - v_wrong;
END $$;

-- His parents are told at three wrong, once a day, and at five.
CREATE OR REPLACE FUNCTION phone_wrong_told(p_user uuid, p_wrong integer, p_told date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_wrong = 3 AND p_told IS DISTINCT FROM sa_today() THEN
    UPDATE pupil_pin p SET told_on = sa_today() WHERE p.user_id = p_user;
    PERFORM phone_tell(p_user, 'Three wrong PINs on your child''s phone',
      'Three wrong PINs were typed on your child''s phone today. After five it locks. If it was not him, open Family: you can choose a new PIN, or remove the phone.', NULL);
  ELSIF p_wrong >= 5 THEN
    PERFORM phone_tell(p_user, 'Your child''s phone is locked',
      'Five wrong PINs were typed, so it opens nothing until a parent chooses a new PIN. Open Family, find his own sign-in, and tap New PIN.', NULL);
  END IF;
END $$;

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
  app constant text[] := ARRAY['phone_keys_here(uuid,uuid[])', 'my_pin_digits()', 'pupil_pin_change(text,text)'];
  own constant text[] := ARRAY['phone_shared(uuid)', 'phone_pin_due_at(uuid,uuid)', 'phone_one_at_a_time(uuid)', 'phone_wrong_told(uuid,integer,date)'];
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
