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
-- AT EIGHTEEN a parent sets his PIN no more (db/264's own refusal). One that
-- a parent chose still proves him, and then he chooses his own before his
-- page opens. The office gives a boy of 18 his phone sign-in, or another
-- phone, with him there: its code, ten minutes, once. Nobody else is asked.
--
-- GOOGLE, LATER. He adds an account of his own on his page, with his PIN. For
-- a boy under eighteen it waits beside his account, a sign-in of nobody's,
-- until a parent says yes to the whole address. His page, his PIN and his
-- one record are as they were meanwhile.
--
-- SIXTY DAYS. A phone that opens his page with a PIN and is not used for sixty
-- days has to be set up again. How long any phone stays signed in at most
-- (half a year, db/220) is as it was.
--
-- TO PASTE: after db/266, as the schema owner, as ONE TRANSACTION. Safe to
-- paste twice. Nothing here switches anything on.
-- ═══════════════════════════════════════════════════════════════════
SET lock_timeout = '5s';

DO $$ BEGIN
  IF to_regprocedure('phone_held(uuid)') IS NULL THEN RAISE EXCEPTION 'db/267: db/265 comes first'; END IF;
END $$;

-- His account, and he is eighteen by the school's own record of him.
CREATE OR REPLACE FUNCTION phone_adult(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_user AND adult_by(u.player_id, sa_today()))
$$;

-- He is eighteen, and the PIN he has is one a parent chose: the next is his own.
CREATE OR REPLACE FUNCTION phone_own_due(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_pin p WHERE p.user_id = p_user AND p.pin_mac IS NOT NULL AND p.set_how = 'parent') AND phone_adult(p_user)
$$;

-- One the office began for a boy of eighteen with him there, before he has chosen his PIN.
CREATE OR REPLACE FUNCTION phone_office_began(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = p_user AND c.state IN ('with_office', 'recognised') AND c.in_person AND c.pair IS NOT NULL AND c.pair_by IS NULL)
$$;

CREATE INDEX IF NOT EXISTS auth_device_key_phone ON auth_device_key (device_id);

-- ── 1 · Two boys, one phone ────────────────────────────────────────
-- Somebody else's key is kept on this phone too.
CREATE OR REPLACE FUNCTION phone_shared(p_key uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM auth_device_key k JOIN auth_device_key o ON o.device_id = k.device_id AND o.user_id <> k.user_id AND o.kept
                                                      AND (o.ended_at IS NULL OR o.ended_at > coalesce(k.pin_at, '-infinity'))
                  WHERE k.id = p_key)
$$;

-- What a phone is asked for now (phone_pin_due()); and on a shared one, or where he has to choose his own, the PIN, unless it was
-- given in this same transaction or the page that asks is open and nobody else has opened the phone since.
CREATE OR REPLACE FUNCTION phone_pin_due_at(p_key uuid, p_session uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(phone_pin_due(k.id),
         CASE WHEN p.pin_mac IS NULL THEN CASE WHEN phone_office_began(k.user_id) THEN 'pin_not_set' END
              WHEN EXISTS (SELECT 1 FROM auth_session s WHERE s.id = p_session AND s.device_key_id = k.id AND s.revoked_at IS NULL AND s.expires_at > now() - interval '5 minutes'
                              AND NOT EXISTS (SELECT 1 FROM auth_session o WHERE o.device_id = k.device_id AND o.user_id <> k.user_id AND o.issued_at > s.issued_at)) THEN NULL
              WHEN k.pin_at IS DISTINCT FROM now() AND (d.own OR phone_shared(k.id)) THEN 'pin_needed'
              WHEN d.own THEN 'pin_own' END)
    FROM auth_device_key k JOIN pupil_pin p ON p.user_id = k.user_id CROSS JOIN LATERAL (SELECT phone_own_due(k.user_id) AS own) d WHERE k.id = p_key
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

-- One go at the PIN he has, signed in: counted with the others, compared in the same statement. NULL: it was right.
CREATE OR REPLACE FUNCTION phone_pin_go(p_user uuid, p_mac text) RETURNS TABLE (reason text, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_wrong integer; v_told date;
BEGIN
  UPDATE pupil_pin p
     SET wrong = CASE WHEN p.pin_mac = p_mac THEN 0 ELSE p.wrong + 1 END,
         locked_at = CASE WHEN p.pin_mac <> p_mac AND p.wrong + 1 >= 5 THEN now() END
   WHERE p.user_id = p_user AND p.pin_mac IS NOT NULL AND p.locked_at IS NULL
   RETURNING p.wrong, p.told_on INTO v_wrong, v_told;
  IF NOT FOUND THEN RETURN QUERY SELECT 'pin_locked'::text, 0; RETURN; END IF;
  IF v_wrong = 0 THEN RETURN QUERY SELECT NULL::text, NULL::integer; RETURN; END IF;
  PERFORM phone_wrong_told(p_user, v_wrong, v_told);
  -- Locked: this page closes too, as his phone does at the fifth.
  IF v_wrong >= 5 THEN PERFORM phone_lock(p_user, NULL); END IF;
  RETURN QUERY SELECT CASE WHEN v_wrong >= 5 THEN 'pin_locked' ELSE 'pin_wrong' END, 5 - v_wrong;
END $$;

CREATE OR REPLACE FUNCTION pupil_pin_change(p_old text, p_new text) RETURNS TABLE (ok boolean, reason text, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_boy uuid; v_school uuid; v_left integer; v_no text;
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
  SELECT x.reason, x.tries INTO v_no, v_left FROM phone_pin_go(v_me, p_old) x;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, v_left; RETURN; END IF;
  UPDATE pupil_pin p SET pin_mac = p_new, set_by = v_me, set_how = 'self', set_at = now() WHERE p.user_id = v_me;
  -- Every other phone of his asks for the new one; the page he did it on stays open.
  DELETE FROM auth_session s WHERE s.user_id = v_me AND s.device_id IS DISTINCT FROM app_device_id();
  UPDATE auth_device_key k SET pin_at = NULL WHERE k.user_id = v_me AND k.ended_at IS NULL AND k.device_id IS DISTINCT FROM app_device_id();
  PERFORM phone_tell(v_me, 'Your child changed his own PIN', 'He changed the PIN of his phone himself today, with the old one. SCRBRD does not say what it is. If it was not him, '
    || CASE WHEN phone_adult(v_me) THEN 'ask him, or ring the school office.' ELSE 'open Family: you can choose a new PIN, or remove the phone.' END, NULL);
  PERFORM pupil_claim_log('pupil_pin.changed', v_school, ARRAY[v_boy]);
  RETURN QUERY SELECT true, NULL::text, NULL::integer;
END $$;

-- His parents are told at three wrong, once a day, and at five.
CREATE OR REPLACE FUNCTION phone_wrong_told(p_user uuid, p_wrong integer, p_told date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_wrong = 3 AND p_told IS DISTINCT FROM sa_today() THEN
    UPDATE pupil_pin p SET told_on = sa_today() WHERE p.user_id = p_user;
    PERFORM phone_tell(p_user, 'Three wrong PINs on your child''s phone',
      'Three wrong PINs were typed on your child''s phone today. After five it locks. If it was not him, '
        || CASE WHEN phone_adult(p_user) THEN 'ask him, or ring the school office.' ELSE 'open Family: you can choose a new PIN, or remove the phone.' END, NULL);
  ELSIF p_wrong >= 5 THEN
    PERFORM phone_tell(p_user, 'Your child''s phone is locked', 'Five wrong PINs were typed, so it opens nothing until '
      || CASE WHEN phone_adult(p_user) THEN 'he chooses a new one at the school office, with his phone.' ELSE 'a parent chooses a new PIN. Open Family, find his own sign-in, and tap New PIN.' END, NULL);
  END IF;
END $$;

-- ── 3 · At eighteen ────────────────────────────────────────────────
-- What the one he chooses may not be, as my_pin_digits().
CREATE OR REPLACE FUNCTION phone_own_digits(p_key uuid) RETURNS TABLE (account_id uuid, digits text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.user_id, ARRAY[to_char(p.born, 'YYYY'), to_char(p.born, 'DDMM'), to_char(p.born, 'MMDD')]
    FROM auth_device_key k JOIN app_user u ON u.id = k.user_id JOIN player p ON p.id = u.player_id
   WHERE k.id = p_key AND k.ended_at IS NULL AND app_user_id() IS NULL AND phone_own_due(k.user_id)
$$;

-- The PIN he has, and the one he chooses, in one go: a wrong old one is one of the five, and the new one is his from now on.
CREATE OR REPLACE FUNCTION phone_own_pin(p_key uuid, p_hash text, p_session uuid, p_ttl_sec integer, p_old text, p_new text)
RETURNS TABLE (ok boolean, reason text, user_id uuid, device_id text, session_id uuid, epoch integer, resumed boolean, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_user uuid := phone_key_account(p_key); v_boy uuid; t record;
BEGIN
  SELECT u.player_id INTO v_boy FROM app_user u WHERE u.id = v_user;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  SELECT x.reason, x.tries INTO t FROM pupil_pin_try(p_key, p_hash, p_old) x;
  IF t.reason IS NULL AND (p_new IS NULL OR p_new !~ '^[0-9a-f]{64}$') THEN t.reason := 'stay_proof'; END IF;
  -- pin_at is this moment's only where the old one was right.
  IF t.reason IS NULL AND phone_own_due(v_user) AND EXISTS (SELECT 1 FROM auth_device_key k WHERE k.id = p_key AND k.pin_at = now()) THEN
    IF p_new = p_old THEN t.reason := 'pin_same';
    ELSE
      UPDATE pupil_pin p SET pin_mac = p_new, set_by = v_user, set_how = 'self', set_at = now(), wrong = 0, locked_at = NULL WHERE p.user_id = v_user;
      PERFORM phone_lock(v_user, NULL);
      UPDATE auth_device_key k SET pin_at = now() WHERE k.id = p_key;
      PERFORM phone_tell(v_user, 'Your child chose his own PIN', 'He is 18, so he chose the PIN of his phone himself today. SCRBRD does not say what it is, and a parent does not choose it any more. If he forgets it, he chooses another at the school office.', NULL);
      INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count) SELECT p.school_id, v_user, 'pupil_pin.changed', ARRAY[v_boy], 1 FROM player p WHERE p.id = v_boy;
    END IF;
  END IF;
  IF t.reason IS NOT NULL THEN RETURN QUERY SELECT false, t.reason, NULL::uuid, NULL::text, NULL::uuid, NULL::integer, NULL::boolean, t.tries; RETURN; END IF;
  RETURN QUERY SELECT r.ok, r.reason, r.user_id, r.device_id, r.session_id, r.epoch, r.resumed, NULL::integer FROM stay_renew(p_key, p_hash, NULL, p_ttl_sec) r;
END $$;

-- The office and a boy of eighteen with his phone in his hand. Asked again when his phone opens the code: whoever showed it is no
-- longer signed in there, so this reads the person and not the caller.
CREATE OR REPLACE FUNCTION phone_office_refusal(p_player uuid, p_by uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN p.id IS NULL OR NOT coalesce(family_may_link_for(p_by, p.school_id, 'pupil'), false) THEN 'not_permitted'
              WHEN guardian_link_family_ever(p.id, p_by) THEN 'own_child'
              WHEN p.born IS NULL THEN 'no_date_of_birth'
              WHEN NOT adult_by(p.id, sa_today()) THEN 'not_eighteen'
              WHEN EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
                OR EXISTS (SELECT 1 FROM school s WHERE s.id = p.school_id AND s.archived_at IS NOT NULL) THEN 'not_at_a_school'
              WHEN u.id IS NOT NULL AND NOT pupil_account_opened(u.id) THEN 'page_closed'
              WHEN u.id IS NULL AND (family_child_has_account(p.id, (SELECT c.user_id FROM pupil_claim c WHERE c.player_id = p.id AND c.state = 'recognised' AND NOT pupil_claim_school_said(c.id)))
                                     OR EXISTS (SELECT 1 FROM pupil_claim c WHERE p.id IN (c.player_id, c.match_id) AND c.state IN ('with_office', 'recognised') AND pupil_claim_held(c.user_id))) THEN 'has_a_sign_in'
              WHEN u.id IS NULL AND p.team_code IS NULL THEN 'team_required'
              WHEN NOT stay_on() THEN 'phones_off' END
    FROM (SELECT 1) one LEFT JOIN player p ON p.id = p_player
    LEFT JOIN LATERAL (SELECT c.user_id AS id FROM pupil_claim c JOIN pupil_pin n ON n.user_id = c.user_id JOIN app_user a ON a.id = c.user_id AND a.active WHERE c.player_id = p.id AND c.state = 'open' LIMIT 1) u ON true
$$;

CREATE OR REPLACE FUNCTION phone_office_code_refusal(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN app_user_id() IS NOT NULL OR p_pair IS NULL OR p_until IS NULL OR p_until <= now() OR p_until > now() + interval '10 minutes 30 seconds' THEN 'code_ended'
              WHEN EXISTS (SELECT 1 FROM phone_code_used x WHERE x.pair = p_pair) THEN 'code_used'
              ELSE phone_office_refusal(p_player, p_by) END
$$;

-- Before the office shows a code: may it, and did it say that he is there?
CREATE OR REPLACE FUNCTION phone_office_ask(p_player uuid, p_here boolean) RETURNS TABLE (ok boolean, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_school uuid := (SELECT p.school_id FROM player p WHERE p.id = p_player); v_no text;
BEGIN
  v_no := CASE WHEN app_user_id() IS NULL OR app_pad_scoped() THEN 'not_signed_in'
               WHEN NOT coalesce(pupil_claim_office(v_school), false) THEN 'not_permitted'
               ELSE coalesce(phone_office_refusal(p_player, app_user_id()), CASE WHEN p_here IS DISTINCT FROM true THEN 'not_here' END) END;
  IF v_no IS NULL THEN PERFORM pupil_claim_log('pupil_phone.office_code', v_school, ARRAY[p_player]); END IF;
  RETURN QUERY SELECT v_no IS NULL, v_no;
END $$;

-- What his sheet offers: NULL for a boy under eighteen, and to anybody but the office.
CREATE OR REPLACE FUNCTION phone_office_adult(p_player uuid) RETURNS TABLE (refusal text, has_account boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT phone_office_refusal(p.id, app_user_id()), phone_account_of(p.id, NULL) IS NOT NULL
    FROM player p WHERE p.id = p_player AND coalesce(pupil_claim_office(p.school_id), false) AND adult_by(p.id, sa_today())
$$;

CREATE OR REPLACE FUNCTION phone_office_look(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz) RETURNS TABLE (reason text, first_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT x.no, CASE WHEN x.no IS NULL THEN (SELECT split_part(btrim(p.full_name), ' ', 1) FROM player p WHERE p.id = p_player) END
    FROM (SELECT phone_office_code_refusal(p_pair, p_player, p_by, p_until) AS no) x
$$;

-- His phone opens it. The first is an account that opens nothing until he has chosen his PIN on this phone, within ten minutes;
-- after that, another phone of his, which opens with the PIN he has. It is given its key and no sign-in.
CREATE OR REPLACE FUNCTION phone_office_start(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz, p_device text, p_jwk jsonb, p_name text)
RETURNS TABLE (ok boolean, reason text, key_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_no text; v_user uuid; v_key uuid; v_old record; p player%ROWTYPE; v_name text := left(nullif(btrim(p_name), ''), 80);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || coalesce(p_player::text, ''), 164));
  v_no := phone_office_code_refusal(p_pair, p_player, p_by, p_until);
  IF v_no IS NULL AND (p_jwk IS NULL OR nullif(btrim(p_device), '') IS NULL OR length(p_device) > 200) THEN v_no := 'phones_off'; END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::uuid; RETURN; END IF;
  DELETE FROM phone_code_used x WHERE x.used_at < now() - interval '1 day';
  INSERT INTO phone_code_used (pair) VALUES (p_pair) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'code_used'::text, NULL::uuid; RETURN; END IF;
  SELECT * INTO p FROM player x WHERE x.id = p_player;
  SELECT c.user_id INTO v_user FROM pupil_claim c JOIN pupil_pin n ON n.user_id = c.user_id WHERE c.player_id = p_player AND c.state = 'open';
  IF v_user IS NULL THEN
    -- A phone set up for him before, here or by a parent while he was younger, whose page never opened: this one is instead of it.
    FOR v_old IN SELECT c.id, c.user_id FROM pupil_claim c WHERE p_player IN (c.player_id, c.match_id) AND c.state IN ('with_office', 'recognised') ORDER BY c.user_id LOOP
      PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_old.user_id::text, 163));
      PERFORM pupil_claim_back(v_old.id);
      IF phone_account(v_old.user_id) THEN PERFORM pupil_claim_remove_account(v_old.user_id); END IF;
    END LOOP;
    v_user := gen_random_uuid();
    INSERT INTO app_user (id, school_id, email, name, role, active) VALUES (v_user, NULL, 'phone+' || v_user::text || '@invalid', left(btrim(p.full_name), 120), 'none', true);
    INSERT INTO pupil_pin (user_id) VALUES (v_user);
    INSERT INTO pupil_claim (user_id, school_id, typed_name, said_under_18_on, match_id, pair, in_person)
    VALUES (v_user, p.school_id, left(rpad(btrim(p.full_name), greatest(length(btrim(p.full_name)), 2), '.'), 80), sa_today(), p_player, p_pair, true);
    INSERT INTO pupil_pin_reset (user_id, player_id, school_id, opened_by, until, second) VALUES (v_user, p_player, p.school_id, p_by, now() + interval '10 minutes', false);
  ELSE
    -- Two phones at most: the one he has not opened for the longest time makes room.
    PERFORM phone_keys_end(v_user, l.id) FROM (SELECT k.id FROM phone_live(v_user) x JOIN auth_device_key k ON k.id = x ORDER BY k.used_at DESC, k.id OFFSET 1) l;
  END IF;
  INSERT INTO auth_device_key (user_id, device_id, public_jwk, kept, epoch, name, added_by)
  VALUES (v_user, p_device, p_jwk, true, auth_epoch_of(v_user), v_name, p_by) RETURNING id INTO v_key;
  PERFORM phone_tell_him(v_user, 'A phone was added to your sign-in', format('%s added it with you at the school office: %s. If that is not your phone, tell your school office.', actor_words(p_by), coalesce(v_name, 'a phone')));
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count) VALUES (p.school_id, p_by, 'pupil_phone.added', ARRAY[p_player, v_key], 2);
  RETURN QUERY SELECT true, NULL::text, v_key;
END $$;

-- He has chosen his PIN: his page opens, on the word of the one at the office who had him there. Under eighteen, this opens nothing.
CREATE OR REPLACE FUNCTION phone_adult_open(p_user uuid, p_player uuid, p_by uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE c pupil_claim%ROWTYPE; v_req uuid; v_ok boolean; v_why text;
BEGIN
  IF NOT phone_office_began(p_user) OR phone_office_refusal(p_player, p_by) IS NOT NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || p_user::text, 163));
  SELECT * INTO c FROM pupil_claim x WHERE x.user_id = p_user AND x.match_id = p_player AND x.state IN ('with_office', 'recognised') FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO role_request (person_id, role, school_id, player_id, note) VALUES (p_user, 'player', c.school_id, p_player, 'His own sign-in: he is 18, and was at the office') RETURNING id INTO v_req;
  SELECT d.ok, d.reason INTO v_ok, v_why FROM role_request_grant_as(v_req, p_by, 'His own sign-in: he is 18, and was at the office', p_player, NULL) d;
  IF NOT coalesce(v_ok, false) THEN RAISE EXCEPTION 'phone_adult_open: %', coalesce(v_why, 'refused') USING ERRCODE = 'check_violation'; END IF;
  UPDATE pupil_claim SET state = 'open', player_id = p_player, known_how = 'office', known_by = p_by, known_at = now(), decided_at = now(), decided_by = p_by WHERE id = c.id;
END $$;

-- ── 4 · Adding Google later ────────────────────────────────────────
-- A Google account he has asked to open his page with, until a parent of his says yes to the whole address. It is no sign-in: it is
-- beside his account, and his account goes on as it was. Answered, its address and its number are gone from here.
CREATE TABLE IF NOT EXISTS pupil_google (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  player_id    uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  school_id    uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  provider     text,
  provider_uid text,
  address      text,
  asked_at     timestamptz NOT NULL DEFAULT now(),
  settled_at   timestamptz,
  settled_by   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  settled_how  text CHECK (settled_how IN ('parent', 'own', 'refused', 'another', 'taken')),
  CONSTRAINT pupil_google_settled CHECK ((settled_at IS NULL) = (settled_how IS NULL)),
  CONSTRAINT pupil_google_kept CHECK ((settled_at IS NULL) = (address IS NOT NULL) AND (address IS NULL) = (provider IS NULL) AND (address IS NULL) = (provider_uid IS NULL))
);
ALTER TABLE pupil_google ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS pupil_google_one ON pupil_google (user_id) WHERE settled_at IS NULL;
CREATE INDEX IF NOT EXISTS pupil_google_user ON pupil_google (user_id);
CREATE INDEX IF NOT EXISTS pupil_google_player ON pupil_google (player_id);
CREATE INDEX IF NOT EXISTS pupil_google_school ON pupil_google (school_id);
CREATE INDEX IF NOT EXISTS pupil_google_settled_by ON pupil_google (settled_by) WHERE settled_by IS NOT NULL;
COMMENT ON TABLE pupil_google IS
  'db/267: a Google account a pupil with a phone and a PIN has asked to add, until a parent says yes or no to its whole address. Settled, the address is not kept here. No policy: read and written by its functions alone.';

-- It becomes a way into the one account he has: the address in place of the one that stood for none. Whoever calls holds his lock.
CREATE OR REPLACE FUNCTION pupil_google_link(p_id uuid, p_by uuid, p_how text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE g pupil_google%ROWTYPE;
BEGIN
  SELECT * INTO g FROM pupil_google x WHERE x.id = p_id AND x.settled_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_permitted'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('auth_identity:' || g.provider || ':' || g.provider_uid, 81));
  PERFORM pg_advisory_xact_lock(hashtextextended('auth_email:' || g.address, 81));
  IF EXISTS (SELECT 1 FROM auth_identity i WHERE i.provider = g.provider AND i.provider_uid = g.provider_uid)
     OR EXISTS (SELECT 1 FROM app_user u WHERE lower(u.email) = g.address AND u.id <> g.user_id) THEN
    UPDATE pupil_google SET settled_at = now(), settled_how = 'taken', settled_by = p_by, provider = NULL, provider_uid = NULL, address = NULL WHERE id = g.id;
    RETURN 'identity_in_use';
  END IF;
  BEGIN
    INSERT INTO auth_identity (user_id, provider, provider_uid, email_at_link, linked_how, linked_by) VALUES (g.user_id, g.provider, g.provider_uid, g.address, 'self_added', g.user_id);
  EXCEPTION WHEN check_violation THEN RETURN 'page_closed';
  END;
  UPDATE app_user SET email = g.address WHERE id = g.user_id;
  UPDATE pending_claim SET resolved_at = now(), resolved_by = p_by, resolved_how = 'superseded' WHERE provider = g.provider AND provider_uid = g.provider_uid AND resolved_at IS NULL;
  UPDATE pupil_google SET settled_at = now(), settled_how = p_how, settled_by = p_by, provider = NULL, provider_uid = NULL, address = NULL WHERE id = g.id;
  PERFORM phone_tell_him(g.user_id, 'Google opens your page now', 'You can sign in with the Google account you added, and your PIN goes on working on your phone. If you did not add one, tell a parent or your school office.');
  RETURN NULL;
END $$;

-- He asks, on his own page, with his PIN and a Google sign-in made this minute (services/api/auth/phone-pin.mjs checks that).
CREATE OR REPLACE FUNCTION pupil_google_ask(p_mac text, p_provider text, p_uid text, p_address text) RETURNS TABLE (ok boolean, reason text, tries integer, is_open boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_boy uuid; v_school uuid; v_no text; v_tries integer; v_mail text := lower(btrim(coalesce(p_address, ''))); v_id uuid; v_adult boolean;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::integer, false; RETURN; END IF;
  IF p_mac IS NULL OR p_mac !~ '^[0-9a-f]{64}$' THEN RETURN QUERY SELECT false, 'pin_required'::text, NULL::integer, false; RETURN; END IF;
  IF NOT auth_identity_args_ok(p_provider, p_uid, v_mail) THEN RETURN QUERY SELECT false, 'bad_arguments'::text, NULL::integer, false; RETURN; END IF;
  SELECT u.player_id, p.school_id INTO v_boy, v_school FROM app_user u JOIN player p ON p.id = u.player_id WHERE u.id = v_me;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  v_adult := coalesce(adult_by(v_boy, sa_today()), false);
  PERFORM 1 FROM pupil_pin p WHERE p.user_id = v_me FOR UPDATE;
  v_no := CASE WHEN NOT FOUND OR v_boy IS NULL OR NOT pupil_account_opened(v_me) THEN 'no_phone_account'
               WHEN EXISTS (SELECT 1 FROM pupil_pin_reset r WHERE r.user_id = v_me AND r.settled_at IS NULL AND (r.chosen_at IS NOT NULL OR r.until > now())) THEN 'pin_choose' END;
  IF v_no IS NULL THEN SELECT x.reason, x.tries INTO v_no, v_tries FROM phone_pin_go(v_me, p_mac) x; END IF;
  IF v_no IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('auth_identity:' || p_provider || ':' || p_uid, 81));
    PERFORM pg_advisory_xact_lock(hashtextextended('auth_email:' || v_mail, 81));
    v_no := CASE WHEN EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = v_me AND i.provider = p_provider AND i.provider_uid = p_uid AND i.revoked_at IS NULL) THEN 'already_linked'
                 WHEN EXISTS (SELECT 1 FROM auth_identity i WHERE i.provider = p_provider AND i.provider_uid = p_uid) OR EXISTS (SELECT 1 FROM app_user u WHERE lower(u.email) = v_mail AND u.id <> v_me)
                      OR EXISTS (SELECT 1 FROM pupil_google g WHERE g.settled_at IS NULL AND g.user_id <> v_me AND (g.address = v_mail OR (g.provider = p_provider AND g.provider_uid = p_uid))) THEN 'identity_in_use'
                 WHEN EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = v_me AND i.revoked_at IS NULL) THEN 'google_already'
                 WHEN NOT v_adult AND NOT phone_parent_told(v_me) THEN 'no_parent_here'
                 WHEN (SELECT count(*) FROM pupil_google g WHERE g.user_id = v_me AND sa_date(g.asked_at) = sa_today()) >= 4 THEN 'sent_too_often' END;
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, v_tries, false; RETURN; END IF;
  UPDATE pupil_google g SET settled_at = now(), settled_how = 'another', settled_by = v_me, provider = NULL, provider_uid = NULL, address = NULL WHERE g.user_id = v_me AND g.settled_at IS NULL;
  INSERT INTO pupil_google (user_id, player_id, school_id, provider, provider_uid, address) VALUES (v_me, v_boy, v_school, p_provider, p_uid, v_mail) RETURNING id INTO v_id;
  PERFORM pupil_claim_log('pupil_google.asked', v_school, ARRAY[v_boy, v_id]);
  IF v_adult THEN
    v_no := pupil_google_link(v_id, v_me, 'own');
    RETURN QUERY SELECT v_no IS NULL, v_no, NULL::integer, v_no IS NULL; RETURN;
  END IF;
  PERFORM phone_tell(v_me, 'Your child asks to add a Google account', format('He added %s to his own sign-in today, on his phone and with his PIN. It opens nothing until a parent says yes to it. Open Family: the whole address is there. Look at his phone, or ask him, before you answer.', sign_in_part(v_mail)), NULL);
  RETURN QUERY SELECT true, NULL::text, NULL::integer, false;
END $$;

-- Where it stands, on his own page: what waits, or what opens it.
-- At eighteen what waited for a parent waits no more: he adds it again, on his own word.
CREATE OR REPLACE FUNCTION my_google() RETURNS TABLE (address text, asked_on date, linked boolean, grown boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(i.email_at_link, g.address), sa_date(coalesce(i.linked_at, g.asked_at)), i.id IS NOT NULL, h.grown
    FROM (SELECT p.user_id, phone_adult(p.user_id) AS grown FROM pupil_pin p WHERE p.user_id = app_user_id() AND NOT app_pad_scoped()) h
    LEFT JOIN LATERAL (SELECT x.* FROM auth_identity x WHERE x.user_id = h.user_id AND x.revoked_at IS NULL ORDER BY x.linked_at, x.id LIMIT 1) i ON true
    LEFT JOIN pupil_google g ON g.user_id = h.user_id AND g.settled_at IS NULL AND NOT h.grown
$$;

-- Whose yes is asked: each parent linked to him who has agreed the terms, while he is under eighteen and his page is open.
CREATE OR REPLACE FUNCTION pupil_google_asked(p_person uuid) RETURNS TABLE (google_id uuid, player_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT g.id, g.player_id FROM pupil_google g JOIN ask_parents(p_person) a ON a.player_id = g.player_id AND a.agreed AND a.person_id = p_person
   WHERE p_person IS NOT NULL AND g.settled_at IS NULL AND g.user_id <> p_person AND NOT adult_by(g.player_id, sa_today()) AND lift_cuts_ok(g.school_id) AND NOT pupil_signin_child_account(p_person) AND pupil_account_opened(g.user_id)
$$;
CREATE OR REPLACE FUNCTION pupil_google_mine() RETURNS TABLE (google_id uuid, player_id uuid, player_name text, address text, asked_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT DISTINCT g.id, g.player_id, p.full_name, g.address, sa_date(g.asked_at) FROM pupil_google_asked(app_user_id()) a JOIN pupil_google g ON g.id = a.google_id JOIN player p ON p.id = g.player_id WHERE NOT app_pad_scoped()
$$;
-- Her answer. The first counts; whoever answers after it is told that it is answered.
CREATE OR REPLACE FUNCTION pupil_google_say(p_id uuid, p_yes boolean) RETURNS TABLE (ok boolean, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); g pupil_google%ROWTYPE; v_no text; v_who text;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  SELECT * INTO g FROM pupil_google x WHERE x.id = p_id;
  IF FOUND THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || g.player_id::text, 164)); END IF;
  IF p_yes IS NULL OR NOT EXISTS (SELECT 1 FROM pupil_google_asked(v_me) a WHERE a.google_id = p_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  SELECT * INTO g FROM pupil_google x WHERE x.id = p_id;
  v_who := coalesce((SELECT nullif(btrim(u.name), '') FROM app_user u WHERE u.id = v_me), 'A parent or guardian');
  IF p_yes THEN v_no := pupil_google_link(p_id, v_me, 'parent');
  ELSE
    UPDATE pupil_google SET settled_at = now(), settled_how = 'refused', settled_by = v_me, provider = NULL, provider_uid = NULL, address = NULL WHERE id = p_id;
    PERFORM phone_tell_him(g.user_id, 'The Google account you added was turned down', 'A parent said no to it, so it does not open your page. Your PIN goes on working. Ask them if you did not expect it.');
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no; RETURN; END IF;
  PERFORM phone_tell(g.user_id, CASE WHEN p_yes THEN 'Google opens your child''s page now' ELSE 'A Google account was turned down for your child' END,
    format('%s said %s today to the account %s, which he asked to add. His PIN goes on working. If you did not expect that, ask them, or ring the school office.', v_who, CASE WHEN p_yes THEN 'yes' ELSE 'no' END, sign_in_part(g.address)), v_me);
  PERFORM pupil_claim_log(CASE WHEN p_yes THEN 'pupil_google.yes' ELSE 'pupil_google.no' END, g.school_id, ARRAY[g.player_id, p_id]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- Somebody signs in with Google where a boy has asked to add that account: nothing opens, and no other account is made of it. Once his
-- own page is shut there is nothing it waits for, and that account is its owner's to use like any other.
CREATE OR REPLACE FUNCTION pupil_google_waits(p_provider text, p_uid text, p_address text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_google g WHERE g.settled_at IS NULL AND pupil_account_opened(g.user_id) AND ((g.provider = p_provider AND g.provider_uid = p_uid) OR g.address = p_address))
$$;

-- A phone he signs in on with Google has proved him as his PIN does, for as long as his PIN does.
CREATE OR REPLACE FUNCTION phone_google_key() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.pin_at IS NULL AND NEW.added_by IS NULL AND phone_account(NEW.user_id) AND EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = NEW.user_id AND i.revoked_at IS NULL AND i.last_sign_in_at >= now() - interval '5 minutes') THEN NEW.pin_at := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS phone_google_key ON auth_device_key;
CREATE TRIGGER phone_google_key BEFORE INSERT ON auth_device_key FOR EACH ROW EXECUTE FUNCTION phone_google_key();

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
$b$),
    ('phone_choose(uuid,text,uuid,integer,text)',
     $a$  IF NOT pupil_account_opened(v_user) THEN PERFORM pupil_signin_after_yes(r.player_id, NULL); END IF;
$a$,
     $b$  IF NOT pupil_account_opened(v_user) THEN PERFORM phone_adult_open(v_user, r.player_id, r.opened_by); END IF;
  IF NOT pupil_account_opened(v_user) THEN PERFORM pupil_signin_after_yes(r.player_id, NULL); END IF;
$b$),
    ('pupil_pin_try(uuid,text,text)',
     $a$  IF v_wrong = 3 AND v_told IS DISTINCT FROM sa_today() THEN
    UPDATE pupil_pin p SET told_on = sa_today() WHERE p.user_id = v_user;
    PERFORM phone_tell(v_user, 'Three wrong PINs on your child''s phone',
      'Three wrong PINs were typed on your child''s phone today. After five it locks. If it was not him, open Family: you can choose a new PIN, or remove the phone.', NULL);
  ELSIF v_wrong >= 5 THEN
    PERFORM phone_tell(v_user, 'Your child''s phone is locked',
      'Five wrong PINs were typed, so it opens nothing until a parent chooses a new PIN. Open Family, find his own sign-in, and tap New PIN.', NULL);
  END IF;
$a$,
     $b$  PERFORM phone_wrong_told(v_user, v_wrong, v_told);
$b$),
    ('stay_limits(uuid,boolean)',
     $a$         CASE WHEN NOT p_kept OR s.staff THEN interval '12 hours' WHEN s.family THEN interval '30 days'  ELSE interval '14 days' END,
$a$,
     $b$         CASE WHEN NOT p_kept OR s.staff THEN interval '12 hours' WHEN phone_account(p_user) THEN interval '60 days' WHEN s.family THEN interval '30 days'  ELSE interval '14 days' END,
$b$),
    ('auth_identity_sign_in(text,text,text,text)',
     $a$  SELECT * INTO i FROM auth_identity x WHERE x.provider = p_provider AND x.provider_uid = p_uid;
$a$,
     $b$  IF pupil_google_waits(p_provider, p_uid, v_email) THEN RETURN QUERY SELECT 'yes_waits'::text, NULL::uuid; RETURN; END IF;
  SELECT * INTO i FROM auth_identity x WHERE x.provider = p_provider AND x.provider_uid = p_uid;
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
  app constant text[] := ARRAY['phone_keys_here(uuid,uuid[])', 'my_pin_digits()', 'pupil_pin_change(text,text)', 'phone_own_digits(uuid)', 'phone_own_pin(uuid,text,uuid,integer,text,text)',
    'phone_office_ask(uuid,boolean)', 'phone_office_adult(uuid)', 'phone_office_look(uuid,uuid,uuid,timestamptz)', 'phone_office_start(uuid,uuid,uuid,timestamptz,text,jsonb,text)', 'pupil_google_ask(text,text,text,text)', 'my_google()', 'pupil_google_mine()', 'pupil_google_say(uuid,boolean)'];
  own constant text[] := ARRAY['phone_shared(uuid)', 'phone_pin_due_at(uuid,uuid)', 'phone_one_at_a_time(uuid)', 'phone_wrong_told(uuid,integer,date)',
    'phone_adult(uuid)', 'phone_own_due(uuid)', 'phone_office_began(uuid)', 'phone_office_refusal(uuid,uuid)', 'phone_office_code_refusal(uuid,uuid,uuid,timestamptz)', 'phone_adult_open(uuid,uuid,uuid)', 'phone_pin_go(uuid,text)', 'pupil_google_link(uuid,uuid,text)', 'pupil_google_asked(uuid)', 'pupil_google_waits(text,text,text)', 'phone_google_key()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON TABLE pupil_google FROM %s', r);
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
