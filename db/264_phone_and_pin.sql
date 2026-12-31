-- ══════════════════════════════════════════════════════════════════
--  264 · A boy with no email signs in with his phone and a PIN
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/BOY_NO_EMAIL.md, slice 1 of its section 5: a parent
-- already on SCRBRD brings in a boy who has no email address. His account is an
-- ordinary one; what is new is how he signs in to it, which is his phone's own
-- key (db/220) and four digits his parent chose with him beside her.
--
--   + pupil_pin                  one row an account of this kind: having the row is what makes it one.
--                                The PIN is held as the server's HMAC of it, and as nothing else
--   + phone_code_used            a parent's code works once
--   ~ auth_device_key            pin_at (when this phone last proved the PIN), added_by; ended 'phone_removed'
--   ~ pupil_claim                pair (whose code it came by), pair_by (the parent who showed it)
--   + phone_code_look(), phone_account_start()        his phone, from her code
--   + phone_renew(), pupil_pin_try()                  the PIN on the renew: counted and compared in one
--                                                     statement, five wrong and it is locked
--   + phone_signin_state(), phone_requests(), pupil_pin_yes(), pupil_pin_set(), pupil_phones(),
--     pupil_phone_remove(), phone_birth_digits()      his parent
--   + my_phone_signin()          his own page: whom he shows his two words to next
--   + phone_claims()             the office: which boy a parent started it for, and who she is
--   ~ stay_renew(), auth_sign_out(), auth_sign_out_everywhere()   for an account of this kind alone
--   ~ db/252's request           asked of the parent whose code it came by and of nobody else; not open
--                                while it has no PIN; never in the way of one a parent and the school confirmed
--   ~ login_code_issue(), auth_identity_link_self(), account_address_refusal(), pupil_claim_send()   refused for one, in words
--   ~ app_user_email_seen(), pupil_claims(), pupil_claim_address()   its placeholder address is never shown
--
-- WHAT IS NOT TOUCHED: pupil_signin_open(), the consent record, the two words,
-- the three tries, "Not him" and who is told on opening.
--
-- It works only while staying signed in is on (db/220): with no key kept on a
-- phone there is nothing for a PIN to open, and a parent is told so in words.
--
-- TO PASTE: after db/263, as the schema owner, as ONE TRANSACTION. Safe to
-- paste twice. If db/252, db/220, db/198, db/122 or db/81 is pasted again after
-- it, paste this one again. Its proof is db/99 §243.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('shot_detail_matches(uuid)') IS NULL OR to_regprocedure('pupil_claim_two_ask(uuid,uuid)') IS NULL
     OR to_regprocedure('stay_renew(uuid,text,uuid,integer)') IS NULL OR to_regprocedure('ask_parents(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/264 needs the files up to db/263: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'app_user'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/264: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · What is held ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pupil_pin (
  user_id   uuid PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  pin_mac   text CHECK (pin_mac ~ '^[0-9a-f]{64}$'),
  set_by    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  set_how   text CHECK (set_how IN ('parent', 'office_reset', 'self')),
  set_at    timestamptz,
  wrong     integer NOT NULL DEFAULT 0 CHECK (wrong BETWEEN 0 AND 5),
  locked_at timestamptz,
  told_on   date,
  CONSTRAINT pupil_pin_set_is_whole CHECK ((pin_mac IS NULL) = (set_at IS NULL) AND (pin_mac IS NULL) = (set_how IS NULL))
);
ALTER TABLE pupil_pin ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE pupil_pin IS
  'db/264: an account that signs in with its phone and a PIN. pin_mac is the server''s HMAC of the account and the PIN; the PIN is never here. No policy: read and written by its functions alone.';

CREATE TABLE IF NOT EXISTS phone_code_used (
  pair    uuid PRIMARY KEY,
  used_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE phone_code_used ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE phone_code_used IS 'db/264: the codes a parent showed that a phone has opened. Each works once; a day later it says nothing and goes.';

ALTER TABLE auth_device_key ADD COLUMN IF NOT EXISTS pin_at timestamptz;
ALTER TABLE auth_device_key ADD COLUMN IF NOT EXISTS added_by uuid REFERENCES app_user(id) ON DELETE SET NULL;
ALTER TABLE auth_device_key DROP CONSTRAINT IF EXISTS auth_device_key_ended_why_check;
ALTER TABLE auth_device_key ADD CONSTRAINT auth_device_key_ended_why_check
  CHECK (ended_why IN ('signed_out', 'role_elsewhere', 'guardian_role', 'new_code', 'over', 'switched_off', 'phone_removed'));

ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS pair uuid;
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS pair_by uuid REFERENCES app_user(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pupil_claim_pair_idx ON pupil_claim (pair) WHERE pair IS NOT NULL;
CREATE INDEX IF NOT EXISTS pupil_claim_pair_by_idx ON pupil_claim (pair_by) WHERE pair_by IS NOT NULL;

-- ── 2 · What an account of this kind is ────────────────────────────
CREATE OR REPLACE FUNCTION phone_account(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_pin p WHERE p.user_id = p_user)
$$;

CREATE OR REPLACE FUNCTION phone_pin_missing(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_pin p WHERE p.user_id = p_user AND p.pin_mac IS NULL)
$$;

-- What a phone is asked before it is given a session. NULL: nothing.
CREATE OR REPLACE FUNCTION phone_pin_due(p_key uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN p.pin_mac IS NULL THEN CASE WHEN pupil_account_opened(k.user_id) THEN 'pin_not_set' END
              WHEN p.locked_at IS NOT NULL THEN 'pin_locked'
              WHEN k.pin_at IS NULL OR k.pin_at <= now() - interval '12 hours' THEN 'pin_needed' END
    FROM auth_device_key k JOIN pupil_pin p ON p.user_id = k.user_id WHERE k.id = p_key
$$;

-- The PIN is asked for at the next request: what is signed in now ends, and the phone's key does not.
CREATE OR REPLACE FUNCTION phone_lock(p_user uuid, p_device text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  DELETE FROM auth_session s WHERE s.user_id = p_user AND (p_device IS NULL OR s.device_id = p_device);
  UPDATE auth_device_key k SET pin_at = NULL WHERE k.user_id = p_user AND k.ended_at IS NULL AND (p_device IS NULL OR k.device_id = p_device);
$$;

CREATE OR REPLACE FUNCTION phone_keys_end(p_user uuid, p_key uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE n integer;
BEGIN
  DELETE FROM auth_session s WHERE s.user_id = p_user AND (p_key IS NULL OR s.device_key_id = p_key);
  UPDATE auth_device_key k SET ended_at = now(), ended_why = 'phone_removed'
   WHERE k.user_id = p_user AND k.ended_at IS NULL AND (p_key IS NULL OR k.id = p_key);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- An account turned away, or taken back: its phones go with it.
CREATE OR REPLACE FUNCTION phone_claim_declined() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF phone_account(NEW.user_id) THEN PERFORM phone_keys_end(NEW.user_id, NULL); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS phone_claim_declined ON pupil_claim;
CREATE TRIGGER phone_claim_declined AFTER UPDATE OF state ON pupil_claim FOR EACH ROW
  WHEN (NEW.state = 'declined' AND OLD.state <> 'declined') EXECUTE FUNCTION phone_claim_declined();

-- A request a parent started is about the boy she started it for, whoever answers it. Which boy is her link's to say and
-- not his name's, so a name put right, or another boy of the same name, unsettles nothing (pupil_claim_forgets_match()).
CREATE OR REPLACE FUNCTION phone_claim_his() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  NEW.match_id := OLD.match_id;
  IF NEW.typed_name IS DISTINCT FROM OLD.typed_name OR (NEW.player_id IS NOT NULL AND NEW.player_id IS DISTINCT FROM NEW.match_id) THEN
    RAISE EXCEPTION 'phone_other_boy' USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = 'pupil_claim', CONSTRAINT = 'phone_other_boy';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS phone_claim_his ON pupil_claim;
CREATE TRIGGER phone_claim_his BEFORE UPDATE ON pupil_claim FOR EACH ROW WHEN (OLD.pair IS NOT NULL) EXECUTE FUNCTION phone_claim_his();

-- No role is given to one that has no PIN, by any door.
CREATE OR REPLACE FUNCTION phone_role_needs_pin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF phone_pin_missing(NEW.person_id) THEN
    RAISE EXCEPTION 'phone_no_pin' USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = 'role_assignment', CONSTRAINT = 'phone_no_pin';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS phone_role_needs_pin ON role_assignment;
CREATE TRIGGER phone_role_needs_pin BEFORE INSERT ON role_assignment FOR EACH ROW EXECUTE FUNCTION phone_role_needs_pin();

-- ── 3 · A parent's standing ────────────────────────────────────────
-- Live, verified, agreed to the terms, and not paused: pupil_signin_my_link()'s standing, of a parent who is named and
-- need not be the one signed in, since his phone asks it of the parent whose code it opened.
CREATE OR REPLACE FUNCTION phone_parent_refusal(p_player uuid, p_by uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN g.link_id IS NULL OR p.id IS NULL OR u.id IS NULL THEN 'not_permitted'
              WHEN NOT EXISTS (SELECT 1 FROM assignment_subject s WHERE s.id = g.link_id AND s.consent_state = 'granted') THEN 'terms_not_agreed'
              WHEN p.born IS NULL THEN 'no_date_of_birth'
              WHEN adult_by(p.id, sa_today()) THEN 'player_is_an_adult' END
    FROM (SELECT 1) one LEFT JOIN player p ON p.id = p_player LEFT JOIN app_user u ON u.id = p_by AND u.active
    LEFT JOIN LATERAL (SELECT a.link_id FROM ask_parents(p_by) a WHERE a.player_id = p_player AND a.person_id = p_by ORDER BY a.agreed DESC, a.link_id LIMIT 1) g ON true
$$;

-- Why a phone cannot be set up for him now. NULL: it can.
CREATE OR REPLACE FUNCTION phone_start_refusal(p_player uuid, p_by uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_no text := phone_parent_refusal(p_player, p_by);
BEGIN
  IF v_no IS NOT NULL THEN RETURN v_no; END IF;
  IF EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p_player AND d.returned_on IS NULL AND d.left_on <= sa_today())
     OR EXISTS (SELECT 1 FROM player p JOIN school s ON s.id = p.school_id WHERE p.id = p_player AND s.archived_at IS NOT NULL) THEN RETURN 'not_at_a_school'; END IF;
  IF family_child_has_account(p_player, NULL) THEN RETURN 'has_a_sign_in'; END IF;
  IF NOT stay_on() THEN RETURN 'phones_off'; END IF;
  IF pupil_claim_waits(p_by, 'sent') THEN RETURN 'too_many_today'; END IF;
  RETURN NULL;
END $$;

-- His account of this kind, for a parent who may act on it: once it is open, any of them; before that, the one who started it.
CREATE OR REPLACE FUNCTION phone_account_of(p_player uuid, p_by uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.user_id FROM pupil_claim c JOIN pupil_pin p ON p.user_id = c.user_id JOIN app_user u ON u.id = c.user_id AND u.active
   WHERE coalesce(c.player_id, c.match_id) = p_player AND (c.state = 'open' OR (c.state IN ('with_office', 'recognised') AND c.pair_by = p_by))
   ORDER BY (c.state = 'open') DESC, c.last_claim_at DESC, c.id LIMIT 1
$$;

-- His parents, told. Neither his name nor his number is in it: it is read on a locked phone. Before his page has opened,
-- only the parent who started it.
CREATE OR REPLACE FUNCTION phone_tell(p_user uuid, p_title text, p_body text, p_but uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
  SELECT c.school_id, NULL, 'school', 'system', 'medium', p_title, p_body, 'news.read', false, 'system', c.id, g, b.boy
    FROM pupil_claim c CROSS JOIN LATERAL (SELECT coalesce(c.player_id, c.match_id) AS boy) b CROSS JOIN LATERAL unnest(player_leave_guardians(b.boy)) g
   WHERE c.user_id = p_user AND g IS DISTINCT FROM p_but AND g <> c.user_id AND NOT person_is_pupil(g) AND (c.state = 'open' OR g = c.pair_by)
     AND EXISTS (SELECT 1 FROM ask_parents(g) a WHERE a.player_id = b.boy AND a.agreed)
$$;

-- ── 4 · From her code, on his phone ────────────────────────────────
-- The server has checked its own signature on the code: which boy, whose code, and until when. The rest is asked here.
CREATE OR REPLACE FUNCTION phone_code_refusal(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN app_user_id() IS NOT NULL OR p_pair IS NULL THEN 'code_ended'
              WHEN p_until IS NULL OR p_until <= now() OR p_until > now() + interval '10 minutes 30 seconds' THEN 'code_ended'
              WHEN EXISTS (SELECT 1 FROM phone_code_used x WHERE x.pair = p_pair) THEN 'code_used'
              ELSE phone_start_refusal(p_player, p_by) END
$$;

CREATE OR REPLACE FUNCTION phone_code_look(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz)
RETURNS TABLE (reason text, first_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT x.no, CASE WHEN x.no IS NULL THEN (SELECT split_part(btrim(p.full_name), ' ', 1) FROM player p WHERE p.id = p_player) END
    FROM (SELECT phone_code_refusal(p_pair, p_player, p_by, p_until) AS no) x
$$;

CREATE OR REPLACE FUNCTION phone_account_start(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz, p_device text, p_jwk jsonb, p_name text, p_ttl_sec integer)
RETURNS TABLE (ok boolean, reason text, user_id uuid, session_id uuid, epoch integer, key_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_no text; v_user uuid := gen_random_uuid(); p player%ROWTYPE; s record; v_claim uuid; v_old uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || coalesce(p_player::text, ''), 164));
  v_no := phone_code_refusal(p_pair, p_player, p_by, p_until);
  IF v_no IS NULL AND p_jwk IS NULL THEN v_no := 'phones_off'; END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::uuid, NULL::uuid, NULL::integer, NULL::uuid; RETURN; END IF;
  DELETE FROM phone_code_used x WHERE x.used_at < now() - interval '1 day';
  INSERT INTO phone_code_used (pair) VALUES (p_pair) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'code_used'::text, NULL::uuid, NULL::uuid, NULL::integer, NULL::uuid; RETURN; END IF;
  -- The phone she tried before this one, if the school has not answered it: this one is instead of it.
  FOR v_old IN SELECT c.user_id FROM pupil_claim c WHERE c.pair_by = p_by AND c.match_id = p_player AND c.state = 'with_office' ORDER BY c.user_id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_old::text, 163));
    PERFORM pupil_claim_remove_account(v_old);
  END LOOP;
  SELECT * INTO p FROM player x WHERE x.id = p_player;
  -- An address no mail can reach and no sign-in can match. Shown nowhere: app_user_email_seen().
  INSERT INTO app_user (id, school_id, email, name, role, active)
  VALUES (v_user, NULL, 'phone+' || v_user::text || '@invalid', left(btrim(p.full_name), 120), 'none', true);
  INSERT INTO pupil_pin (user_id) VALUES (v_user);
  INSERT INTO pupil_claim (user_id, school_id, typed_name, said_under_18_on, match_id, pair, pair_by)
  VALUES (v_user, p.school_id, left(rpad(btrim(p.full_name), greatest(length(btrim(p.full_name)), 2), '.'), 80), sa_today(), p_player, p_pair, p_by) RETURNING id INTO v_claim;
  SELECT * INTO s FROM auth_session_open_by(v_user, p_device, p_ttl_sec, false, p_jwk, true, p_name);
  IF s.session_id IS NULL OR s.key_id IS NULL THEN RAISE EXCEPTION 'phone_account_start: the phone was given no key' USING ERRCODE = 'invalid_parameter_value'; END IF;
  UPDATE auth_device_key k SET added_by = p_by WHERE k.id = s.key_id;
  PERFORM pupil_claim_wait_put(p_by, 'sent');
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count) VALUES (p.school_id, p_by, 'phone_account.started', ARRAY[v_claim, p_player], 1);
  RETURN QUERY SELECT true, NULL::text, v_user, s.session_id, s.epoch, s.key_id;
END $$;

-- ── 5 · His PIN ────────────────────────────────────────────────────
-- One go. The server has checked the phone's signature on this challenge; an ended phone, or none, never gets as far as
-- the PIN. NULL: it was right, and this phone has proved it.
CREATE OR REPLACE FUNCTION pupil_pin_try(p_key uuid, p_hash text, p_mac text) RETURNS TABLE (reason text, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE k auth_device_key; v_user uuid; v_wrong integer; v_told date;
BEGIN
  IF app_user_id() IS NOT NULL OR p_mac IS NULL OR p_mac !~ '^[0-9a-f]{64}$' THEN RETURN QUERY SELECT 'stay_proof'::text, NULL::integer; RETURN; END IF;
  SELECT x.user_id INTO v_user FROM auth_device_key x WHERE x.id = p_key;
  PERFORM 1 FROM pupil_pin p WHERE p.user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'stay_proof'::text, NULL::integer; RETURN; END IF;
  SELECT * INTO k FROM auth_device_key x WHERE x.id = p_key;
  IF k.ended_why = 'phone_removed' THEN RETURN QUERY SELECT 'phone_removed'::text, NULL::integer; RETURN; END IF;
  -- A phone that may not be given a session is not given a go: stay_renew() says which.
  IF k.ended_at IS NOT NULL OR NOT stay_on() OR k.epoch <> auth_epoch_of(v_user) OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = v_user AND u.active)
     OR EXISTS (SELECT 1 FROM stay_limits(v_user, k.kept) l WHERE k.used_at + l.since_opened <= now() OR k.made_at + l.at_most <= now()) THEN
    RETURN QUERY SELECT NULL::text, NULL::integer; RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM stay_challenge c WHERE c.hash = p_hash AND c.key_id = p_key AND c.expires_at > now()) THEN
    RETURN QUERY SELECT 'stay_proof'::text, NULL::integer; RETURN;
  END IF;
  UPDATE pupil_pin p
     SET wrong = CASE WHEN p.pin_mac = p_mac THEN 0 ELSE p.wrong + 1 END,
         locked_at = CASE WHEN p.pin_mac <> p_mac AND p.wrong + 1 >= 5 THEN now() END
   WHERE p.user_id = v_user AND p.pin_mac IS NOT NULL AND p.locked_at IS NULL
   RETURNING p.wrong, p.told_on INTO v_wrong, v_told;
  IF NOT FOUND THEN
    RETURN QUERY SELECT CASE WHEN p.pin_mac IS NULL THEN 'pin_not_set' ELSE 'pin_locked' END, 0 FROM pupil_pin p WHERE p.user_id = v_user; RETURN;
  END IF;
  IF v_wrong = 0 THEN
    UPDATE auth_device_key x SET pin_at = now() WHERE x.id = p_key;
    RETURN QUERY SELECT NULL::text, NULL::integer; RETURN;
  END IF;
  -- The next go is another challenge, signed afresh.
  DELETE FROM stay_challenge c WHERE c.hash = p_hash AND c.key_id = p_key;
  IF v_wrong = 3 AND v_told IS DISTINCT FROM sa_today() THEN
    UPDATE pupil_pin p SET told_on = sa_today() WHERE p.user_id = v_user;
    PERFORM phone_tell(v_user, 'Three wrong PINs on your child''s phone',
      'Three wrong PINs were typed on your child''s phone today. After five it locks. If it was not him, open Family: you can choose a new PIN, or remove the phone.', NULL);
  ELSIF v_wrong >= 5 THEN
    PERFORM phone_tell(v_user, 'Your child''s phone is locked',
      'Five wrong PINs were typed, so it opens nothing until a parent chooses a new PIN. Open Family, find his own sign-in, and tap New PIN.', NULL);
  END IF;
  RETURN QUERY SELECT CASE WHEN v_wrong >= 5 THEN 'pin_locked' ELSE 'pin_wrong' END, 5 - v_wrong;
END $$;

-- The renew with a PIN on it: the go first, then the renew as it is.
CREATE OR REPLACE FUNCTION phone_renew(p_key uuid, p_hash text, p_session uuid, p_ttl_sec integer, p_mac text)
RETURNS TABLE (ok boolean, reason text, user_id uuid, device_id text, session_id uuid, epoch integer, resumed boolean, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE t record;
BEGIN
  SELECT x.reason, x.tries INTO t FROM pupil_pin_try(p_key, p_hash, p_mac) x;
  IF t.reason IS NOT NULL THEN
    RETURN QUERY SELECT false, t.reason, NULL::uuid, NULL::text, NULL::uuid, NULL::integer, NULL::boolean, t.tries; RETURN;
  END IF;
  RETURN QUERY SELECT r.ok, r.reason, r.user_id, r.device_id, r.session_id, r.epoch, r.resumed, NULL::integer FROM stay_renew(p_key, p_hash, p_session, p_ttl_sec) r;
END $$;

-- A token whose session has gone, on a phone of this kind: is it the phone's key to answer, or is he signed out?
CREATE OR REPLACE FUNCTION phone_asks_again(p_user uuid, p_device text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM auth_device_key k JOIN pupil_pin p ON p.user_id = k.user_id
                  WHERE k.user_id = p_user AND k.device_id = p_device AND (k.ended_at IS NULL OR k.ended_why = 'phone_removed'))
$$;

-- Whose phone it is, so that the server can make the HMAC a PIN is compared by. An account of this kind alone.
CREATE OR REPLACE FUNCTION phone_key_account(p_key uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.user_id FROM auth_device_key k JOIN pupil_pin p ON p.user_id = k.user_id WHERE k.id = p_key
$$;

-- ── 6 · His parent ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION phone_signin_state(p_player uuid)
RETURNS TABLE (refusal text, claim_id uuid, opened boolean, school_said boolean, you_said boolean, needs_pin boolean, tries integer, office_first boolean, locked boolean, phones integer, sent_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH me AS (SELECT app_user_id() AS id, phone_parent_refusal(p_player, app_user_id()) AS no FROM player p WHERE p.id = p_player AND lift_cuts_ok(p.school_id))
  SELECT coalesce(me.no, phone_start_refusal(p_player, me.id)), c.id, coalesce(c.state = 'open', false), coalesce(c.state = 'open' OR pupil_claim_school_said(c.id), false),
         coalesce(pupil_claim_her_yes(c.id, me.id), false), coalesce(n.pin_mac IS NULL AND n.user_id IS NOT NULL, false),
         CASE WHEN c.id IS NOT NULL THEN pupil_claim_tries(c.request, 'parent', me.id) END, pupil_office_first(p_player) IS NOT NULL, coalesce(n.locked_at IS NOT NULL, false),
         (SELECT count(*)::int FROM auth_device_key k WHERE k.user_id = c.user_id AND k.ended_at IS NULL AND k.epoch = auth_epoch_of(k.user_id)), c.last_claim_at
    FROM me LEFT JOIN pupil_claim c ON me.no IS NULL AND c.user_id = phone_account_of(p_player, me.id) LEFT JOIN pupil_pin n ON n.user_id = c.user_id
   WHERE me.no IS DISTINCT FROM 'not_permitted'
$$;

-- Of the accounts she is asked about, the ones a phone and a PIN sign in, and whether she still has a PIN to choose.
CREATE OR REPLACE FUNCTION phone_requests() RETURNS TABLE (claim_id uuid, needs_pin boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.id, p.pin_mac IS NULL FROM pupil_signins_asked(app_user_id()) a JOIN pupil_claim c ON c.id = a.claim_id JOIN pupil_pin p ON p.user_id = c.user_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped()
$$;

-- What a PIN may not be, for the server to compare: his year, and his day and month either way round. To a parent of his alone.
CREATE OR REPLACE FUNCTION phone_birth_digits(p_player uuid) RETURNS TABLE (account_id uuid, digits text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT phone_account_of(p.id, app_user_id()), ARRAY[to_char(p.born, 'YYYY'), to_char(p.born, 'DDMM'), to_char(p.born, 'MMDD')]
    FROM player p WHERE p.id = p_player AND lift_cuts_ok(p.school_id) AND phone_parent_refusal(p.id, app_user_id()) IS NULL AND phone_account_of(p.id, app_user_id()) IS NOT NULL
$$;

-- Her yes, with the words on his phone and the PIN they chose: both, or neither.
CREATE OR REPLACE FUNCTION pupil_pin_yes(p_claim uuid, p_words text, p_mac text)
RETURNS TABLE (ok boolean, reason text, tries integer, is_open boolean, held text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); c pupil_claim%ROWTYPE; v_user uuid; v_boy uuid; v_put boolean := false; r record;
BEGIN
  SELECT x.user_id, coalesce(x.player_id, x.match_id) INTO v_user, v_boy FROM pupil_claim x WHERE x.id = p_claim;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim FOR UPDATE;
  IF v_me IS NOT NULL AND NOT app_pad_scoped() AND p_mac ~ '^[0-9a-f]{64}$' AND c.pair_by = v_me AND phone_parent_refusal(v_boy, v_me) IS NULL
     AND pupil_claim_tries(c.request, 'parent', v_me) > 0 AND pupil_words_same(c.code_words, p_words)
     AND EXISTS (SELECT 1 FROM pupil_signins_asked(v_me) a WHERE a.claim_id = p_claim AND a.player_id = v_boy) THEN
    UPDATE pupil_pin p SET pin_mac = p_mac, set_by = v_me, set_how = 'parent', set_at = now(), wrong = 0, locked_at = NULL WHERE p.user_id = c.user_id AND p.pin_mac IS NULL;
    v_put := FOUND;
  END IF;
  SELECT * INTO r FROM pupil_claim_family_yes(p_claim, p_words);
  IF v_put AND NOT r.ok THEN
    UPDATE pupil_pin p SET pin_mac = NULL, set_by = NULL, set_how = NULL, set_at = NULL WHERE p.user_id = c.user_id;
  ELSIF v_put THEN
    -- He types it on his own phone from now on, beginning now.
    PERFORM phone_lock(c.user_id, NULL);
    PERFORM pupil_claim_log('pupil_pin.set', c.school_id, ARRAY[p_claim, v_boy]);
  END IF;
  RETURN QUERY SELECT r.ok, r.reason, r.tries, r.is_open, r.held;
END $$;

CREATE OR REPLACE FUNCTION pupil_pin_set(p_player uuid, p_mac text) RETURNS TABLE (ok boolean, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_no text; v_user uuid; v_school uuid := (SELECT p.school_id FROM player p WHERE p.id = p_player);
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  v_no := CASE WHEN NOT lift_cuts_ok(v_school) THEN 'not_permitted' ELSE phone_parent_refusal(p_player, v_me) END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no; RETURN; END IF;
  IF p_mac IS NULL OR p_mac !~ '^[0-9a-f]{64}$' THEN RETURN QUERY SELECT false, 'pin_required'::text; RETURN; END IF;
  v_user := phone_account_of(p_player, v_me);
  -- The first one is chosen with the words on his phone, and in no other way (pupil_pin_yes()).
  UPDATE pupil_pin p SET pin_mac = p_mac, set_by = v_me, set_how = 'parent', set_at = now(), wrong = 0, locked_at = NULL WHERE p.user_id = v_user AND p.pin_mac IS NOT NULL;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'no_phone_account'::text; RETURN; END IF;
  PERFORM phone_lock(v_user, NULL);
  PERFORM phone_tell(v_user, 'Your child has a new PIN', 'One of his parents or guardians chose a new PIN for his phone today. The old one no longer works. If you did not expect that, ask them, or ring the school office.', v_me);
  PERFORM pupil_claim_log('pupil_pin.set', v_school, ARRAY[p_player]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

CREATE OR REPLACE FUNCTION pupil_phones(p_player uuid)
RETURNS TABLE (key_id uuid, name text, added_at timestamptz, added_by text, opened_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.id, coalesce(k.name, 'A phone'), k.made_at, CASE WHEN k.added_by = app_user_id() THEN 'you' ELSE actor_words(k.added_by) END, k.used_at
    FROM player p JOIN auth_device_key k ON k.user_id = phone_account_of(p.id, app_user_id()) AND k.ended_at IS NULL AND k.epoch = auth_epoch_of(k.user_id)
   WHERE p.id = p_player AND lift_cuts_ok(p.school_id) AND phone_parent_refusal(p.id, app_user_id()) IS NULL
   ORDER BY k.made_at DESC, k.id
$$;

CREATE OR REPLACE FUNCTION pupil_phone_remove(p_player uuid, p_key uuid) RETURNS TABLE (ok boolean, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_no text; v_user uuid; v_school uuid := (SELECT p.school_id FROM player p WHERE p.id = p_player); v_open boolean;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  v_no := CASE WHEN NOT lift_cuts_ok(v_school) THEN 'not_permitted' ELSE phone_parent_refusal(p_player, v_me) END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no; RETURN; END IF;
  v_user := phone_account_of(p_player, v_me);
  IF v_user IS NULL OR p_key IS NULL OR phone_keys_end(v_user, p_key) = 0 THEN RETURN QUERY SELECT false, 'no_such_phone'::text; RETURN; END IF;
  v_open := EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = v_user AND c.state = 'open');
  PERFORM phone_tell(v_user, 'Your child''s phone was removed', 'One of his parents or guardians took a phone off his own sign-in today, so his page no longer opens on it. If you did not expect that, ask them, or ring the school office.', v_me);
  IF v_open THEN
    PERFORM family_register_notice(v_school, 'A phone was taken off a pupil''s sign-in',
      format('%s took a phone off %s''s own sign-in. His page no longer opens on it. To put his page on another phone, take this sign-in off his record under Pupil claims, and his parent starts again from Family.',
             coalesce((SELECT nullif(btrim(u.name), '') FROM app_user u WHERE u.id = v_me), 'A parent or guardian'), family_register_child_words(p_player)));
  END IF;
  PERFORM pupil_claim_log('pupil_phone.removed', v_school, ARRAY[p_player, p_key]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- What his own page tells him to do next, of an account of this kind alone: 'words' (to his parent), 'school_first', or 'pin' once she has said yes.
CREATE OR REPLACE FUNCTION my_phone_signin() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN p.pin_mac IS NOT NULL THEN 'pin'
              WHEN EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = p.user_id AND pupil_office_first(coalesce(c.player_id, c.match_id)) IS NOT NULL AND NOT pupil_claim_school_said(c.id)) THEN 'school_first'
              ELSE 'words' END
    FROM pupil_pin p WHERE p.user_id = app_user_id() AND NOT app_pad_scoped()
$$;

-- ── 7 · The office ─────────────────────────────────────────────────
-- Of its Pupil claims, the ones a parent started: the boy it is for, and who she is. It answers them on the list as any other.
CREATE OR REPLACE FUNCTION phone_claims(p_school uuid) RETURNS TABLE (claim_id uuid, player_id uuid, player_name text, team_code text, parent_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.id, p.id, player_name_apart(p.id), p.team_code, u.name FROM pupil_claim c JOIN pupil_pin n ON n.user_id = c.user_id
    LEFT JOIN player p ON p.id = c.match_id AND p.school_id = c.school_id LEFT JOIN app_user u ON u.id = c.pair_by
   WHERE c.school_id = p_school AND pupil_claim_office(p_school)
$$;

-- ── 8 · db/252's request, where a parent started it ────────────────
CREATE OR REPLACE FUNCTION pupil_claim_rival(p_claim uuid, p_player uuid, p_loose boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Another account waiting as the same boy: matched to him, or typing his name and matched to nobody. p_loose: only one
  -- nobody has stood behind yet: it matches nobody and came through no poster, which is a name anybody could type; or a
  -- parent started it and nobody at the school has seen that phone.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c JOIN player p ON p.id = p_player JOIN pupil_claim o ON o.school_id = p.school_id AND o.id <> c.id AND o.state = 'with_office'
                  LEFT JOIN team_invite i ON i.id = o.invite_id AND i.purpose = 'poster'
                  WHERE c.id = p_claim AND p_loose = (o.pair IS NOT NULL OR (o.match_id IS NULL AND i.id IS NULL))
                    AND (o.match_id = p.id OR (o.match_id IS NULL AND name_as_typed(o.typed_name) IN (name_as_typed(p.full_name), name_as_typed(c.typed_name)))))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_yes_counts(p_claim uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT pupil_claim_school_said(p_claim) AND pupil_claim_her_yes(p_claim, NULL)
     AND NOT EXISTS (SELECT 1 FROM pupil_claim c WHERE c.id = p_claim AND phone_pin_missing(c.user_id))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_words_out(p_claim uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Recognised, no yes yet, and every parent who could answer has used the three tries: he needs new words, which the office
  -- gives. Of a request a parent started, she is the one who could answer.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c WHERE c.id = p_claim AND c.state = 'recognised' AND NOT pupil_claim_her_yes(c.id, NULL)
                    AND EXISTS (SELECT 1 FROM pupil_claim_go g WHERE g.request = c.request AND g.as_who = 'parent' AND g.what = 'words' GROUP BY g.person_id HAVING count(*) >= 3)
                    AND NOT EXISTS (SELECT 1 FROM unnest(player_leave_guardians(c.player_id)) u CROSS JOIN LATERAL ask_parents(u) a
                                     WHERE a.player_id = c.player_id AND a.agreed AND (c.pair IS NULL OR u = c.pair_by) AND pupil_claim_tries(c.request, 'parent', u) > 0))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_address(p_user uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Three letters of it, fewer where it has few, and where it is kept. One with no address is on his phone.
  SELECT CASE WHEN phone_account(p_user) THEN 'on his phone, with a PIN and no email'
              ELSE left(split_part(x.a, '@', 1), greatest(1, least(3, length(split_part(x.a, '@', 1)) - 2))) || '...@' || split_part(x.a, '@', 2) END
    FROM (SELECT pupil_claim_address_whole(p_user) AS a) x
$$;

CREATE OR REPLACE FUNCTION pupil_signins_asked(p_person uuid)
RETURNS TABLE (claim_id uuid, person_id uuid, player_id uuid, school_id uuid, armed timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The requests first, then their parents: what is dear to ask is asked of those few alone. One that a parent's code
  -- started is hers to answer, and is put to no other parent: they are told when it opens, as of any.
  WITH c AS MATERIALIZED (
    SELECT x.id, x.user_id, x.school_id, x.last_claim_at, x.state, x.pair, x.pair_by, CASE x.state WHEN 'recognised' THEN x.player_id ELSE x.match_id END AS boy
      FROM pupil_claim x WHERE (x.state = 'recognised' AND x.player_id IS NOT NULL) OR (x.state = 'with_office' AND x.match_id IS NOT NULL)),
  j AS MATERIALIZED (
    SELECT c.*, g.person_id FROM c JOIN ask_parents(p_person) g ON g.player_id = c.boy AND g.agreed AND g.person_id <> c.user_id
     WHERE (p_person IS NULL OR g.person_id = p_person) AND (c.pair IS NULL OR g.person_id = c.pair_by))
  SELECT j.id, j.person_id, j.boy, j.school_id, j.last_claim_at
    FROM j JOIN player p ON p.id = j.boy AND p.school_id = j.school_id JOIN app_user u ON u.id = j.user_id AND u.active
   WHERE lift_cuts_ok(j.school_id) AND NOT adult_by(j.boy, sa_today())
     AND (pupil_office_first(j.boy) IS NULL OR pupil_claim_school_said(j.id))
     AND NOT pupil_signin_child_account(j.person_id) AND NOT pupil_claim_held(j.user_id) AND NOT pupil_account_opened(j.user_id)
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = j.boy AND d.returned_on IS NULL AND d.left_on <= sa_today())
$$;

-- ── 9 · Existing bodies, each at one line of its own ───────────────
-- No line here is a comment: a database whose comments were taken out has the same ones.
DO $edits$
DECLARE e record; v_src text; v_def text; v_acl text;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('stay_renew(uuid,text,uuid,integer)',
     $a$  IF v_no IS NOT NULL THEN
$a$,
     $b$  IF v_no = 'session_revoked' AND k.ended_why = 'phone_removed' THEN v_no := 'phone_removed'; END IF;
  IF v_no IS NULL THEN v_no := phone_pin_due(k.id); END IF;
  IF v_no IS NOT NULL THEN
$b$),
    ('auth_sign_out()',
     $a$  IF app_pad_scoped() OR app_user_id() IS NULL OR app_device_id() IS NULL THEN RETURN 0; END IF;
$a$,
     $b$  IF app_pad_scoped() OR app_user_id() IS NULL OR app_device_id() IS NULL THEN RETURN 0; END IF;
  IF phone_account(app_user_id()) THEN PERFORM phone_lock(app_user_id(), app_device_id()); RETURN 1; END IF;
$b$),
    ('auth_sign_out_everywhere()',
     $a$  v_epoch := auth_epoch_bump(v_me, 'signed_out_everywhere');
$a$,
     $b$  IF phone_account(v_me) THEN PERFORM phone_lock(v_me, NULL); RETURN QUERY SELECT true, NULL::text, auth_epoch_of(v_me); RETURN; END IF;
  v_epoch := auth_epoch_bump(v_me, 'signed_out_everywhere');
$b$),
    ('pupil_signin_after_yes(uuid,text)',
     $a$    IF pupil_second_needed(c.request) THEN RETURN 'second_person'; END IF;
$a$,
     $b$    IF pupil_second_needed(c.request) THEN RETURN 'second_person'; END IF;
    IF phone_pin_missing(c.user_id) THEN RETURN 'no_pin'; END IF;
$b$),
    ('pupil_claim_family_yes(uuid,text)',
     $a$    INSERT INTO pupil_signin_consent (player_id, answer, how, given_by, given_by_name, link_id, terms_version, request)
$a$,
     $b$    IF phone_pin_missing(c.user_id) THEN RETURN QUERY SELECT false, 'pin_required'::text, v_left, false, NULL::text; RETURN; END IF;
    INSERT INTO pupil_signin_consent (player_id, answer, how, given_by, given_by_name, link_id, terms_version, request)
$b$),
    ('pupil_claim_send(uuid,text,text,date)',
     $a$  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_me::text, 163));
$a$,
     $b$  IF phone_account(v_me) THEN RETURN QUERY SELECT false, 'phone_account'::text; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_me::text, 163));
$b$),
    ('pupil_claims(uuid)', $a$ c.user_id, u.name, u.email, c.typed_name$a$,
     $b$ c.user_id, u.name, CASE WHEN phone_account(c.user_id) THEN 'Phone and PIN, no email' ELSE u.email END, c.typed_name$b$),
    ('pupil_page_opened_told()', $a$Another account has typed his name, with no matching birthday and not from your poster. Look at it$a$,
     $b$Another account asks to be his, and no parent and no one at the school has confirmed it. Look at it$b$),
    ('pupil_claim_remove_account(uuid)',
     $a$  DELETE FROM auth_session WHERE user_id = p_user;
$a$,
     $b$  DELETE FROM auth_session WHERE user_id = p_user;
  DELETE FROM auth_device_key WHERE user_id = p_user;
  DELETE FROM pupil_pin WHERE user_id = p_user;
$b$),
    ('app_user_email_seen(uuid,uuid,text)',
     $a$  IF p_email IS NULL OR p_user IS NULL THEN RETURN p_email; END IF;
$a$,
     $b$  IF p_email IS NULL OR p_user IS NULL THEN RETURN p_email; END IF;
  IF p_email = 'phone+' || p_user::text || '@invalid' THEN RETURN NULL; END IF;
$b$),
    ('login_code_issue(text,text,integer)',
     $a$  IF v_user = app_user_id() THEN
$a$,
     $b$  IF phone_account(v_user) THEN RETURN QUERY SELECT false, 'phone_account'::text, NULL::uuid, NULL::timestamptz; RETURN; END IF;
  IF v_user = app_user_id() THEN
$b$),
    ('auth_identity_link_self(text,text,text)',
     $a$  IF NOT auth_identity_args_ok(p_provider, p_uid, v_email) THEN
$a$,
     $b$  IF phone_account(v_me) THEN RETURN QUERY SELECT false, 'phone_account'::text, NULL::uuid, NULL::text; RETURN; END IF;
  IF NOT auth_identity_args_ok(p_provider, p_uid, v_email) THEN
$b$),
    ('account_address_refusal(uuid)',
     $a$  IF app_user_email_seen(p_user, (SELECT$a$,
     $b$  IF phone_account(p_user) THEN RETURN 'phone_account'; END IF;
  IF app_user_email_seen(p_user, (SELECT$b$)
  ) AS x(fn, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b IN v_src) > 0;
    IF length(v_src) - length(replace(v_src, e.a, '')) <> length(e.a) THEN
      RAISE EXCEPTION 'db/264: % does not hold the line this file changes, once', e.fn;
    END IF;
    v_def := pg_get_functiondef(e.fn::regprocedure);
    EXECUTE replace(v_def, e.a, e.b);
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = e.fn::regprocedure AND position(e.b IN p.prosrc) > 0 AND p.prosecdef AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/264: % did not take its edit, or lost its rights', e.fn;
    END IF;
  END LOOP;
END $edits$;

-- ── 10 · Who may call what ─────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['phone_code_look(uuid,uuid,uuid,timestamptz)', 'phone_account_start(uuid,uuid,uuid,timestamptz,text,jsonb,text,integer)', 'phone_renew(uuid,text,uuid,integer,text)',
    'phone_key_account(uuid)', 'phone_asks_again(uuid,text)', 'phone_signin_state(uuid)', 'phone_requests()', 'phone_birth_digits(uuid)', 'pupil_pin_yes(uuid,text,text)', 'pupil_pin_set(uuid,text)', 'pupil_phones(uuid)',
    'pupil_phone_remove(uuid,uuid)', 'phone_claims(uuid)', 'my_phone_signin()'];
  own constant text[] := ARRAY['phone_account(uuid)', 'phone_pin_missing(uuid)', 'phone_pin_due(uuid)', 'phone_lock(uuid,text)', 'phone_keys_end(uuid,uuid)', 'phone_claim_declined()', 'phone_claim_his()',
    'phone_role_needs_pin()', 'phone_parent_refusal(uuid,uuid)', 'phone_start_refusal(uuid,uuid)', 'phone_account_of(uuid,uuid)', 'phone_tell(uuid,text,text,uuid)', 'phone_code_refusal(uuid,uuid,uuid,timestamptz)',
    'pupil_pin_try(uuid,text,text)', 'pupil_claim_rival(uuid,uuid,boolean)', 'pupil_claim_yes_counts(uuid)', 'pupil_claim_words_out(uuid)', 'pupil_claim_address(uuid)', 'pupil_signins_asked(uuid)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
    EXECUTE format('REVOKE ALL ON TABLE pupil_pin, phone_code_used FROM %s', r);
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR NOT p.prosecdef
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app)) THEN
      RAISE EXCEPTION 'db/264: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
