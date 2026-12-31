-- ══════════════════════════════════════════════════════════════════
--  265 · A new PIN at the school office, and what a boy's phone waits for
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/BOY_NO_EMAIL.md, slice 2 of its section 5, on
-- db/264: a boy who signs in with his phone and a PIN.
--
--   + pupil_pin_reset            the office let him choose a new PIN: who, when, and until when. Where no parent on SCRBRD
--                                is told of it, what he chose waits here, as its HMAC, for a second person
--   + pupil_pin_reset_open()     the office, with him there: ten minutes, and every parent who has agreed is told at once
--   + phone_choose(), phone_choose_digits()   he chooses it himself, on his own phone
--   + pin_seconds(), pin_second_say()         the second person
--   + phone_office()             what the office's page says of it
--   ~ phone_pin_due(), pupil_pin_try(), pupil_pin_set()   while he is choosing, no PIN is asked for or compared
--   ~ ask_page_second()          the second person is asked each day, as for a page
--
-- TO PASTE: after db/264, as the schema owner, as ONE TRANSACTION. Safe to
-- paste twice. If db/264 or db/252 is pasted again after it, paste this one
-- again. Its proof is db/99 §244.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('phone_signin_state(uuid)') IS NULL OR to_regprocedure('pupil_pin_try(uuid,text,text)') IS NULL THEN
    RAISE EXCEPTION 'db/265 needs db/264: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'app_user'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/265: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · What is held ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pupil_pin_reset (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  player_id   uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  school_id   uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  opened_by   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  opened_at   timestamptz NOT NULL DEFAULT now(),
  until       timestamptz NOT NULL,
  second      boolean NOT NULL,
  chosen_at   timestamptz,
  pin_mac     text CHECK (pin_mac ~ '^[0-9a-f]{64}$'),
  settled_at  timestamptz,
  settled_by  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  settled_how text CHECK (settled_how IN ('chosen', 'second_yes', 'second_no', 'opened_again', 'parent')),
  CONSTRAINT pupil_pin_reset_settled_is_whole CHECK ((settled_at IS NULL) = (settled_how IS NULL)),
  CONSTRAINT pupil_pin_reset_keeps_no_pin CHECK (pin_mac IS NULL OR (second AND chosen_at IS NOT NULL AND settled_at IS NULL))
);
ALTER TABLE pupil_pin_reset ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS pupil_pin_reset_one ON pupil_pin_reset (user_id) WHERE settled_at IS NULL;
CREATE INDEX IF NOT EXISTS pupil_pin_reset_school ON pupil_pin_reset (school_id) WHERE settled_at IS NULL AND chosen_at IS NOT NULL;
COMMENT ON TABLE pupil_pin_reset IS
  'db/265: the office let a pupil choose a new PIN, and who said that he was there. pin_mac only while a second person is asked, and then it goes. No policy: read and written by its functions alone.';

-- ── 2 · What a phone waits for, before any PIN ─────────────────────
-- 'pin_choose': he has ten minutes to choose one. 'pin_second': he chose, and a second person at the school is asked.
CREATE OR REPLACE FUNCTION phone_held(p_key uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN r.chosen_at IS NOT NULL THEN 'pin_second' WHEN r.until > now() THEN 'pin_choose' END
    FROM auth_device_key k JOIN pupil_pin_reset r ON r.user_id = k.user_id AND r.settled_at IS NULL WHERE k.id = p_key
$$;

CREATE OR REPLACE FUNCTION phone_pin_due(p_key uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(phone_held(k.id),
         CASE WHEN p.pin_mac IS NULL THEN CASE WHEN pupil_account_opened(k.user_id) THEN 'pin_not_set' END
              WHEN p.locked_at IS NOT NULL THEN 'pin_locked'
              WHEN k.pin_at IS NULL OR k.pin_at <= now() - interval '12 hours' THEN 'pin_needed' END)
    FROM auth_device_key k JOIN pupil_pin p ON p.user_id = k.user_id WHERE k.id = p_key
$$;

-- The phones that open his page now.
CREATE OR REPLACE FUNCTION phone_live(p_user uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.id FROM auth_device_key k CROSS JOIN LATERAL stay_limits(p_user, k.kept) l
   WHERE k.user_id = p_user AND k.ended_at IS NULL AND k.epoch = auth_epoch_of(p_user) AND k.used_at + l.since_opened > now() AND k.made_at + l.at_most > now()
$$;

-- Whether phone_tell() reaches anybody: a parent on SCRBRD, linked to him, who has agreed.
CREATE OR REPLACE FUNCTION phone_parent_told(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_claim c CROSS JOIN LATERAL (SELECT coalesce(c.player_id, c.match_id) AS boy) b CROSS JOIN LATERAL unnest(player_leave_guardians(b.boy)) g
                  WHERE c.user_id = p_user AND c.state = 'open' AND g <> c.user_id AND NOT person_is_pupil(g)
                    AND EXISTS (SELECT 1 FROM ask_parents(g) a WHERE a.player_id = b.boy AND a.agreed))
$$;

-- ── 3 · The office lets him choose ─────────────────────────────────
CREATE OR REPLACE FUNCTION phone_office(p_player uuid)
RETURNS TABLE (phones integer, locked boolean, choosing_until timestamptz, second_waits boolean, own_child boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT (SELECT count(*)::int FROM phone_live(n.user_id)), n.locked_at IS NOT NULL, CASE WHEN r.chosen_at IS NULL AND r.until > now() THEN r.until END, r.chosen_at IS NOT NULL,
         guardian_link_family_ever(p.id, app_user_id())
    FROM player p JOIN pupil_pin n ON n.user_id = phone_account_of(p.id, NULL) LEFT JOIN pupil_pin_reset r ON r.user_id = n.user_id AND r.settled_at IS NULL
   WHERE p.id = p_player AND pupil_claim_office(p.school_id)
$$;

CREATE OR REPLACE FUNCTION pupil_pin_reset_open(p_player uuid, p_here boolean) RETURNS TABLE (ok boolean, reason text, until timestamptz, second boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_no text; v_user uuid; v_until timestamptz := now() + interval '10 minutes'; v_second boolean;
        v_school uuid := (SELECT p.school_id FROM player p WHERE p.id = p_player); v_at text := to_char(now() AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI');
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::timestamptz, NULL::boolean; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || coalesce(p_player::text, ''), 164));
  v_user := phone_account_of(p_player, NULL);
  v_no := CASE WHEN NOT coalesce(pupil_claim_office(v_school), false) THEN 'not_permitted'
               WHEN guardian_link_family_ever(p_player, v_me) THEN 'own_child'
               WHEN p_here IS DISTINCT FROM true THEN 'not_here'
               WHEN v_user IS NULL OR NOT pupil_account_opened(v_user) THEN 'no_phone_account'
               WHEN NOT stay_on() THEN 'phones_off'
               WHEN NOT EXISTS (SELECT 1 FROM phone_live(v_user)) THEN 'no_phone' END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::timestamptz, NULL::boolean; RETURN; END IF;
  -- A go at the old one that is on its way is finished first, and none is taken after it.
  PERFORM 1 FROM pupil_pin p WHERE p.user_id = v_user FOR UPDATE;
  UPDATE pupil_pin_reset r SET settled_at = now(), settled_by = v_me, settled_how = 'opened_again', pin_mac = NULL WHERE r.user_id = v_user AND r.settled_at IS NULL;
  v_second := NOT phone_parent_told(v_user);
  INSERT INTO pupil_pin_reset (user_id, player_id, school_id, opened_by, until, second) VALUES (v_user, p_player, v_school, v_me, v_until, v_second);
  PERFORM phone_lock(v_user, NULL);
  PERFORM phone_tell(v_user, 'Your child is choosing a new PIN',
    format('%s let him choose a new PIN for his phone at the school office today at %s, and said that he was there. If you did not expect that, %s, or ring the school office.', actor_words(v_me), v_at,
           CASE WHEN adult_by(p_player, sa_today()) THEN 'ask him' ELSE 'open Family and remove his phone' END), NULL);
  PERFORM pupil_claim_log('pupil_pin.reset_opened', v_school, ARRAY[p_player]);
  RETURN QUERY SELECT true, NULL::text, v_until, v_second;
END $$;

-- ── 4 · He chooses it, on his own phone ────────────────────────────
-- What it may not be, for the server to compare, once the phone has proved itself: his year, and his day and month either way round.
CREATE OR REPLACE FUNCTION phone_choose_digits(p_key uuid) RETURNS TABLE (account_id uuid, digits text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT r.user_id, CASE WHEN p.born IS NULL THEN '{}'::text[] ELSE ARRAY[to_char(p.born, 'YYYY'), to_char(p.born, 'DDMM'), to_char(p.born, 'MMDD')] END
    FROM auth_device_key k JOIN pupil_pin_reset r ON r.user_id = k.user_id AND r.settled_at IS NULL JOIN player p ON p.id = r.player_id
   WHERE k.id = p_key AND app_user_id() IS NULL AND phone_held(k.id) = 'pin_choose'
$$;

CREATE OR REPLACE FUNCTION phone_choose(p_key uuid, p_hash text, p_session uuid, p_ttl_sec integer, p_mac text)
RETURNS TABLE (ok boolean, reason text, user_id uuid, device_id text, session_id uuid, epoch integer, resumed boolean, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_user uuid; v_boy uuid; v_no text; r pupil_pin_reset;
BEGIN
  SELECT k.user_id INTO v_user FROM auth_device_key k WHERE k.id = p_key;
  SELECT x.player_id INTO v_boy FROM pupil_pin_reset x WHERE x.user_id = v_user AND x.settled_at IS NULL;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  PERFORM 1 FROM pupil_pin p WHERE p.user_id = v_user FOR UPDATE;
  SELECT * INTO r FROM pupil_pin_reset x WHERE x.user_id = v_user AND x.settled_at IS NULL FOR UPDATE;
  IF app_user_id() IS NOT NULL OR p_mac IS NULL OR p_mac !~ '^[0-9a-f]{64}$' OR NOT EXISTS (SELECT 1 FROM stay_challenge c WHERE c.hash = p_hash AND c.key_id = p_key AND c.expires_at > now()) THEN v_no := 'stay_proof';
  ELSIF NOT EXISTS (SELECT 1 FROM phone_live(v_user) l WHERE l = p_key) OR phone_held(p_key) IS DISTINCT FROM 'pin_choose' THEN
    -- Too late, or already chosen on his other phone: the renew says what this phone is asked now.
    RETURN QUERY SELECT x.ok, x.reason, x.user_id, x.device_id, x.session_id, x.epoch, x.resumed, NULL::integer FROM stay_renew(p_key, p_hash, p_session, p_ttl_sec) x; RETURN;
  ELSIF r.second THEN
    UPDATE pupil_pin_reset x SET chosen_at = now(), pin_mac = p_mac WHERE x.id = r.id;
    DELETE FROM stay_challenge c WHERE c.hash = p_hash AND c.key_id = p_key;
    v_no := 'pin_second';
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::uuid, NULL::text, NULL::uuid, NULL::integer, NULL::boolean, NULL::integer; RETURN; END IF;
  UPDATE pupil_pin p SET pin_mac = p_mac, set_by = r.opened_by, set_how = 'office_reset', set_at = now(), wrong = 0, locked_at = NULL WHERE p.user_id = v_user;
  UPDATE pupil_pin_reset x SET chosen_at = now(), settled_at = now(), settled_how = 'chosen' WHERE x.id = r.id;
  PERFORM phone_lock(v_user, NULL);
  UPDATE auth_device_key k SET pin_at = now() WHERE k.id = p_key;
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count) VALUES (r.school_id, v_user, 'pupil_pin.chosen', ARRAY[r.player_id, r.id], 2);
  RETURN QUERY SELECT x.ok, x.reason, x.user_id, x.device_id, x.session_id, x.epoch, x.resumed, NULL::integer FROM stay_renew(p_key, p_hash, NULL, p_ttl_sec) x;
END $$;

-- ── 5 · With no parent on SCRBRD to tell: a second person ──────────
CREATE OR REPLACE FUNCTION pin_seconds_wait() RETURNS TABLE (id uuid, school_id uuid, player_id uuid, user_id uuid, first_by uuid, asked_at timestamptz, not_these uuid[])
LANGUAGE sql STABLE SECURITY DEFINER ROWS 5 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT r.id, r.school_id, r.player_id, r.user_id, r.opened_by, r.chosen_at,
         ARRAY[r.opened_by, r.user_id] || ARRAY(SELECT DISTINCT x.person_id FROM role_assignment x WHERE x.school_id = r.school_id AND x.active AND x.role IN ('principal', 'dso', 'schooladmin') AND guardian_link_family_ever(r.player_id, x.person_id))
    FROM pupil_pin_reset r WHERE r.settled_at IS NULL AND r.chosen_at IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION pin_seconds() RETURNS TABLE (id uuid, school_id uuid, player_name text, team_code text, first_name text, asked_on date, asked_time text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT q.id, q.school_id, player_name_apart(p.id), p.team_code, actor_words(q.first_by), sa_date(q.asked_at), to_char(q.asked_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI')
    FROM pin_seconds_wait() q JOIN player p ON p.id = q.player_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND NOT coalesce(app_user_id() = ANY (q.not_these), false)
     AND person_live_at(app_user_id(), q.school_id, ARRAY['principal', 'dso', 'schooladmin']) AND coalesce(guardian_links_reader(q.school_id), false)
   ORDER BY q.asked_at, q.id
$$;

CREATE OR REPLACE FUNCTION pin_second_say(p_reset uuid, p_yes boolean) RETURNS TABLE (ok boolean, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); r pupil_pin_reset; v_boy uuid := (SELECT x.player_id FROM pupil_pin_reset x WHERE x.id = p_reset);
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  SELECT * INTO r FROM pupil_pin_reset x WHERE x.id = p_reset FOR UPDATE;
  IF p_yes IS NULL OR NOT EXISTS (SELECT 1 FROM pin_seconds() m WHERE m.id = p_reset) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  -- The same line settles it and takes what he chose out of this table.
  UPDATE pupil_pin_reset x SET settled_at = now(), settled_by = v_me, settled_how = CASE WHEN p_yes THEN 'second_yes' ELSE 'second_no' END, pin_mac = NULL WHERE x.id = p_reset;
  IF p_yes THEN
    UPDATE pupil_pin p SET pin_mac = r.pin_mac, set_by = r.opened_by, set_how = 'office_reset', set_at = now(), wrong = 0, locked_at = NULL WHERE p.user_id = r.user_id;
  ELSE
    UPDATE pupil_pin p SET wrong = 5, locked_at = coalesce(p.locked_at, now()) WHERE p.user_id = r.user_id;
    PERFORM family_register_notice(r.school_id, 'A pupil''s new PIN was not confirmed',
      format('%s did not confirm the new PIN chosen on %s''s phone, today. The phone opens nothing. Speak to them, and see him and his phone, before it is tried again.', actor_words(v_me), family_register_child_words(r.player_id)));
  END IF;
  PERFORM phone_lock(r.user_id, NULL);
  PERFORM pupil_claim_log(CASE WHEN p_yes THEN 'pupil_pin.second_yes' ELSE 'pupil_pin.second_no' END, r.school_id, ARRAY[r.player_id, r.id]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- Asked on Today and each morning, beside the pages that wait for a second person (db/252).
CREATE OR REPLACE FUNCTION ask_page_second(p_me uuid) RETURNS SETOF ask_row
LANGUAGE sql STABLE SECURITY DEFINER ROWS 5 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT 'page_second', q.request, f.person_id, q.school_id, NULL::uuid, q.asked_at, NULL::date, f.role, NULL::integer
    FROM (SELECT w.request, w.school_id, w.asked_at, w.not_these FROM pupil_seconds_wait(NULL) w UNION ALL SELECT w.id, w.school_id, w.asked_at, w.not_these FROM pin_seconds_wait() w) q
    JOIN school s ON s.id = q.school_id AND s.archived_at IS NULL
   CROSS JOIN LATERAL ask_first(q.school_id, ARRAY['principal', 'dso', 'schooladmin'], q.not_these) f
   WHERE p_me IS NULL OR q.school_id IN (SELECT ask_schools(p_me))
$$;

-- ── 6 · Existing bodies, each at one line of its own ───────────────
-- No line here is a comment: a database whose comments were taken out has the same ones.
DO $edits$
DECLARE e record; v_src text; v_def text; v_acl text;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('pupil_pin_try(uuid,text,text)',
     $a$  IF k.ended_why = 'phone_removed' THEN RETURN QUERY SELECT 'phone_removed'::text, NULL::integer; RETURN; END IF;
$a$,
     $b$  IF k.ended_why = 'phone_removed' THEN RETURN QUERY SELECT 'phone_removed'::text, NULL::integer; RETURN; END IF;
  IF k.ended_at IS NULL AND phone_held(p_key) IS NOT NULL THEN RETURN QUERY SELECT phone_held(p_key), NULL::integer; RETURN; END IF;
$b$),
    ('pupil_pin_set(uuid,text)',
     $a$  IF NOT FOUND THEN RETURN QUERY SELECT false, 'no_phone_account'::text; RETURN; END IF;
$a$,
     $b$  IF NOT FOUND THEN RETURN QUERY SELECT false, 'no_phone_account'::text; RETURN; END IF;
  UPDATE pupil_pin_reset r SET settled_at = now(), settled_by = v_me, settled_how = 'parent', pin_mac = NULL WHERE r.user_id = v_user AND r.settled_at IS NULL;
$b$)
  ) AS x(fn, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b IN v_src) > 0;
    IF length(v_src) - length(replace(v_src, e.a, '')) <> length(e.a) THEN
      RAISE EXCEPTION 'db/265: % does not hold the line this file changes, once', e.fn;
    END IF;
    v_def := pg_get_functiondef(e.fn::regprocedure);
    EXECUTE replace(v_def, e.a, e.b);
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = e.fn::regprocedure AND position(e.b IN p.prosrc) > 0 AND p.prosecdef AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/265: % did not take its edit, or lost its rights', e.fn;
    END IF;
  END LOOP;
END $edits$;

-- ── 7 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['phone_office(uuid)', 'pupil_pin_reset_open(uuid,boolean)', 'phone_choose_digits(uuid)', 'phone_choose(uuid,text,uuid,integer,text)', 'pin_seconds()', 'pin_second_say(uuid,boolean)'];
  own constant text[] := ARRAY['phone_held(uuid)', 'phone_pin_due(uuid)', 'phone_live(uuid)', 'phone_parent_told(uuid)', 'pin_seconds_wait()', 'ask_page_second(uuid)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
    EXECUTE format('REVOKE ALL ON TABLE pupil_pin_reset FROM %s', r);
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR NOT p.prosecdef
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app)) THEN
      RAISE EXCEPTION 'db/265: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
