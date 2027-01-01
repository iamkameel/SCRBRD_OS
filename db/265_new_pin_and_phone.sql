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
--   + phone_first_of()           a boy with no parent on SCRBRD chooses his first PIN there too, once the school has said who he is.
--                                It opens nothing until the form is recorded and the second person has said yes (db/252)
--   ~ phone_pin_due(), pupil_pin_try(), pupil_pin_set()   while he is choosing, no PIN is asked for or compared
--   ~ ask_page_second()          the second person is asked each day, as for a page
--
--   + pupil_phone_added          a phone a parent added after his page had opened: who, the two words it shows until she reads
--                                them off it, and who says that it is his. His first phone was seen by the school and has no row
--   + phone_add_look(), phone_add_start()   the new phone, from her code. It is given a key and nothing to open with it
--   + phone_waits_words()        the two words, on that phone
--   + pupil_phone_yes()          her yes, by its words, and his PIN as it is or a new one: two phones at most, and every other
--                                parent, his own phones and the office are told in the same transaction
--   + phone_add_state()          what Family says of it
--   + phone_doubt(), and the triggers that call it     the parent who said that it is his has a link that is paused or has
--                                ended: it stops opening his page
--   + pupil_phone_his()          another parent, or the office with him there, says that it is his
--   + phone_office_asked()       the ones the office is asked about
--   ~ pupil_phones(), phone_signin_state(), pupil_phone_remove()   a phone nobody has said yes to is not one of his
--
--   + phone_poster_start()       from the side's poster, on its day alone: his name and date of birth, through db/252's own
--                                function, and an account that his phone and a PIN sign in to
--   + phone_poster_requests(), phone_request_digits()   his parent's card, which asks for his words and his PIN together
--   + phone_claims_for_coach(), phone_claim_coach_confirm(), phone_coach_may()   the coach of the side he is on now says yes to
--                                a phone a parent set up, by its two words: never of his own family
--   + phone_tell_coaches()       and is told that it waits, once she has said yes
--   ~ my_phone_signin(), phone_claims(), pupil_pin_yes()   for one that came by a poster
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

CREATE TABLE IF NOT EXISTS pupil_phone_added (
  key_id       uuid PRIMARY KEY REFERENCES auth_device_key(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  player_id    uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  school_id    uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  asked_by     uuid REFERENCES app_user(id) ON DELETE SET NULL,
  asked_at     timestamptz NOT NULL DEFAULT now(),
  until        timestamptz NOT NULL,
  words        text,
  tries        integer NOT NULL DEFAULT 3 CHECK (tries BETWEEN 0 AND 3),
  confirmed_at timestamptz,
  vouched_by   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  doubted_at   timestamptz,
  school_by    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  school_at    timestamptz,
  CONSTRAINT pupil_phone_added_words_once CHECK ((words IS NULL) = (confirmed_at IS NOT NULL)),
  CONSTRAINT pupil_phone_added_said_of_one CHECK (confirmed_at IS NOT NULL OR (vouched_by IS NULL AND doubted_at IS NULL AND school_at IS NULL))
);
ALTER TABLE pupil_phone_added ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS pupil_phone_added_user ON pupil_phone_added (user_id);
CREATE INDEX IF NOT EXISTS pupil_phone_added_player ON pupil_phone_added (player_id);
CREATE INDEX IF NOT EXISTS pupil_phone_added_vouched ON pupil_phone_added (vouched_by) WHERE vouched_by IS NOT NULL;
COMMENT ON TABLE pupil_phone_added IS
  'db/265: a phone a parent added to a pupil''s own sign-in after his page had opened, and who says that it is his. A phone with no row here was seen by the school. No policy: read and written by its functions alone.';

-- ── 2 · What a phone waits for, before any PIN ─────────────────────
-- Whether whoever said that a phone is his still may: linked to him now, and not paused. A grown pupil's parents' links run
-- out, and that says nothing about his phone; one that is paused or was refused does, whatever his age.
CREATE OR REPLACE FUNCTION phone_vouch_stands(p_player uuid, p_by uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p_by IS NOT NULL AND (EXISTS (SELECT 1 FROM ask_parents(p_by) a WHERE a.player_id = p_player)
      OR (adult_by(p_player, sa_today()) AND (SELECT coalesce(bool_and(g.verification_state = 'verified' AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = r.id AND d.lifted_at IS NULL) AND NOT assignment_stopped(r.id)), false)
                                                FROM role_assignment r JOIN assignment_subject g ON g.assignment_id = r.id WHERE r.person_id = p_by AND r.role = 'guardian' AND g.player_id = p_player)))
$$;

-- 'phone_waits': she has not said yes to it. 'phone_asked': somebody else has to say that it is his. NULL: it is one of his.
CREATE OR REPLACE FUNCTION phone_added_asks(p_key uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN a.confirmed_at IS NULL THEN CASE WHEN a.until > now() THEN 'phone_waits' ELSE 'phone_removed' END
              WHEN a.school_at IS NULL AND (a.doubted_at IS NOT NULL OR NOT phone_vouch_stands(a.player_id, a.vouched_by)) THEN 'phone_asked' END
    FROM pupil_phone_added a WHERE a.key_id = p_key
$$;

-- 'pin_choose': he has ten minutes to choose one. 'pin_second': he chose, and a second person at the school is asked.
CREATE OR REPLACE FUNCTION phone_held(p_key uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(phone_added_asks(k.id), CASE WHEN r.chosen_at IS NOT NULL THEN 'pin_second' WHEN r.until > now() THEN 'pin_choose' END)
    FROM auth_device_key k LEFT JOIN pupil_pin_reset r ON r.user_id = k.user_id AND r.settled_at IS NULL WHERE k.id = p_key
$$;

CREATE OR REPLACE FUNCTION phone_pin_due(p_key uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(phone_held(k.id),
         CASE WHEN p.pin_mac IS NULL THEN CASE WHEN pupil_account_opened(k.user_id) THEN 'pin_not_set' END
              WHEN p.locked_at IS NOT NULL THEN 'pin_locked'
              WHEN k.pin_at IS NULL OR k.pin_at <= now() - interval '12 hours' THEN 'pin_needed' END)
    FROM auth_device_key k JOIN pupil_pin p ON p.user_id = k.user_id WHERE k.id = p_key
$$;

-- His phones: the ones kept here that a parent, or the school, has said yes to and that have not run out.
CREATE OR REPLACE FUNCTION phone_live(p_user uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.id FROM auth_device_key k CROSS JOIN LATERAL stay_limits(p_user, k.kept) l
   WHERE k.user_id = p_user AND k.ended_at IS NULL AND k.epoch = auth_epoch_of(p_user) AND k.used_at + l.since_opened > now() AND k.made_at + l.at_most > now()
     AND NOT EXISTS (SELECT 1 FROM pupil_phone_added a WHERE a.key_id = k.id AND a.confirmed_at IS NULL)
$$;

-- Whether phone_tell() reaches anybody: a parent on SCRBRD, linked to him, who has agreed.
CREATE OR REPLACE FUNCTION phone_parent_told(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_claim c CROSS JOIN LATERAL (SELECT coalesce(c.player_id, c.match_id) AS boy) b CROSS JOIN LATERAL unnest(player_leave_guardians(b.boy)) g
                  WHERE c.user_id = p_user AND c.state = 'open' AND g <> c.user_id AND NOT person_is_pupil(g)
                    AND EXISTS (SELECT 1 FROM ask_parents(g) a WHERE a.player_id = b.boy AND a.agreed))
$$;

-- ── 3 · The office lets him choose ─────────────────────────────────
-- With no parent on SCRBRD who has agreed, nobody chooses a PIN with him at home: once the school has said who he is, he
-- chooses his first one at the office. It opens nothing: his page still waits for the form and the second person (db/252).
CREATE OR REPLACE FUNCTION phone_first_of(p_player uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.user_id FROM pupil_claim c JOIN pupil_pin n ON n.user_id = c.user_id AND n.pin_mac IS NULL JOIN app_user u ON u.id = c.user_id AND u.active
   WHERE c.player_id = p_player AND c.state = 'recognised' AND pupil_claim_school_said(c.id) AND NOT pupil_claim_held(c.user_id)
     AND NOT EXISTS (SELECT 1 FROM unnest(player_leave_guardians(p_player)) g CROSS JOIN LATERAL ask_parents(g) a WHERE a.player_id = p_player AND a.agreed)
   ORDER BY c.last_claim_at DESC, c.id LIMIT 1
$$;

CREATE OR REPLACE FUNCTION phone_office(p_player uuid)
RETURNS TABLE (phones integer, locked boolean, choosing_until timestamptz, second_waits boolean, own_child boolean, first boolean, opened boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT (SELECT count(*)::int FROM phone_live(n.user_id)), n.locked_at IS NOT NULL, CASE WHEN r.chosen_at IS NULL AND r.until > now() THEN r.until END, r.chosen_at IS NOT NULL,
         guardian_link_family_ever(p.id, app_user_id()), n.pin_mac IS NULL, pupil_account_opened(n.user_id)
    FROM player p JOIN pupil_pin n ON n.user_id = coalesce(phone_account_of(p.id, NULL), phone_first_of(p.id)) LEFT JOIN pupil_pin_reset r ON r.user_id = n.user_id AND r.settled_at IS NULL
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
  v_user := coalesce(phone_account_of(p_player, NULL), phone_first_of(p_player));
  v_no := CASE WHEN NOT coalesce(pupil_claim_office(v_school), false) THEN 'not_permitted'
               WHEN guardian_link_family_ever(p_player, v_me) THEN 'own_child'
               WHEN p_here IS DISTINCT FROM true THEN 'not_here'
               WHEN v_user IS NULL OR NOT (pupil_account_opened(v_user) OR v_user IS NOT DISTINCT FROM phone_first_of(p_player)) THEN 'no_phone_account'
               WHEN NOT stay_on() THEN 'phones_off'
               WHEN NOT EXISTS (SELECT 1 FROM phone_live(v_user)) THEN 'no_phone'
               WHEN NOT EXISTS (SELECT 1 FROM phone_live(v_user) l WHERE phone_added_asks(l) IS NULL) THEN 'phone_asked' END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::timestamptz, NULL::boolean; RETURN; END IF;
  -- A go at the old one that is on its way is finished first, and none is taken after it.
  PERFORM 1 FROM pupil_pin p WHERE p.user_id = v_user FOR UPDATE;
  UPDATE pupil_pin_reset r SET settled_at = now(), settled_by = v_me, settled_how = 'opened_again', pin_mac = NULL WHERE r.user_id = v_user AND r.settled_at IS NULL;
  -- His first PIN opens nothing that a second person has not said yes to: his page waits for them, or they have answered.
  v_second := NOT phone_parent_told(v_user) AND EXISTS (SELECT 1 FROM pupil_pin p WHERE p.user_id = v_user AND p.pin_mac IS NOT NULL);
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
  -- His first: where the form is recorded and the second person has said yes already, it was all his page waited for.
  IF NOT pupil_account_opened(v_user) THEN PERFORM pupil_signin_after_yes(r.player_id, NULL); END IF;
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

-- ── 6 · Another phone for him, by a parent alone ───────────────────
-- Why one cannot be added now. NULL: it can.
CREATE OR REPLACE FUNCTION phone_add_refusal(p_player uuid, p_by uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_no text := phone_parent_refusal(p_player, p_by); v_user uuid := phone_account_of(p_player, NULL);
BEGIN
  IF v_no IS NOT NULL THEN RETURN v_no; END IF;
  IF EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p_player AND d.returned_on IS NULL AND d.left_on <= sa_today())
     OR EXISTS (SELECT 1 FROM player p JOIN school s ON s.id = p.school_id WHERE p.id = p_player AND s.archived_at IS NOT NULL) THEN RETURN 'not_at_a_school'; END IF;
  IF v_user IS NULL THEN RETURN 'has_a_sign_in'; END IF;
  IF NOT pupil_account_opened(v_user) THEN RETURN 'page_closed'; END IF;
  IF pupil_office_first(p_player) IS NOT NULL THEN RETURN 'office_first'; END IF;
  IF NOT stay_on() THEN RETURN 'phones_off'; END IF;
  IF (SELECT count(*) FROM phone_live(v_user)) >= 2 THEN RETURN 'two_phones'; END IF;
  IF pupil_claim_waits(p_by, 'sent') THEN RETURN 'too_many_today'; END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION phone_add_code_refusal(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN app_user_id() IS NOT NULL OR p_pair IS NULL THEN 'code_ended'
              WHEN p_until IS NULL OR p_until <= now() OR p_until > now() + interval '10 minutes 30 seconds' THEN 'code_ended'
              WHEN EXISTS (SELECT 1 FROM phone_code_used x WHERE x.pair = p_pair) THEN 'code_used'
              ELSE phone_add_refusal(p_player, p_by) END
$$;

CREATE OR REPLACE FUNCTION phone_add_look(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz)
RETURNS TABLE (reason text, first_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT x.no, CASE WHEN x.no IS NULL THEN (SELECT split_part(btrim(p.full_name), ' ', 1) FROM player p WHERE p.id = p_player) END
    FROM (SELECT phone_add_code_refusal(p_pair, p_player, p_by, p_until) AS no) x
$$;

-- A key, and no session: until she reads the two words off it, it opens nothing.
CREATE OR REPLACE FUNCTION phone_add_start(p_pair uuid, p_player uuid, p_by uuid, p_until timestamptz, p_device text, p_jwk jsonb, p_name text)
RETURNS TABLE (ok boolean, reason text, key_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_no text; v_user uuid; v_key uuid; v_old uuid; v_school uuid := (SELECT p.school_id FROM player p WHERE p.id = p_player);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || coalesce(p_player::text, ''), 164));
  v_no := phone_add_code_refusal(p_pair, p_player, p_by, p_until);
  IF v_no IS NULL AND (p_jwk IS NULL OR nullif(btrim(p_device), '') IS NULL) THEN v_no := 'phones_off'; END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::uuid; RETURN; END IF;
  DELETE FROM phone_code_used x WHERE x.used_at < now() - interval '1 day';
  INSERT INTO phone_code_used (pair) VALUES (p_pair) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'code_used'::text, NULL::uuid; RETURN; END IF;
  v_user := phone_account_of(p_player, NULL);
  -- The phone she tried before this one, that nobody has said yes to: this one is instead of it.
  FOR v_old IN SELECT a.key_id FROM pupil_phone_added a WHERE a.user_id = v_user AND a.confirmed_at IS NULL AND (a.asked_by = p_by OR a.until <= now()) ORDER BY a.key_id LOOP
    PERFORM phone_keys_end(v_user, v_old);
  END LOOP;
  INSERT INTO auth_device_key (user_id, device_id, public_jwk, kept, epoch, name, added_by)
  VALUES (v_user, p_device, p_jwk, true, auth_epoch_of(v_user), left(nullif(btrim(p_name), ''), 80), p_by) RETURNING id INTO v_key;
  INSERT INTO pupil_phone_added (key_id, user_id, player_id, school_id, asked_by, until, words)
  VALUES (v_key, v_user, p_player, v_school, p_by, now() + interval '1 hour',
          (SELECT string_agg(x.w, ' ') FROM (SELECT w FROM unnest(pupil_words()) w ORDER BY gen_random_uuid() LIMIT 2) x));
  PERFORM pupil_claim_wait_put(p_by, 'sent');
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count) VALUES (v_school, p_by, 'pupil_phone.asked', ARRAY[p_player, v_key], 1);
  RETURN QUERY SELECT true, NULL::text, v_key;
END $$;

-- What that phone shows until then. THE API has checked its signature.
CREATE OR REPLACE FUNCTION phone_waits_words(p_key uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT a.words FROM pupil_phone_added a JOIN auth_device_key k ON k.id = a.key_id AND k.ended_at IS NULL WHERE a.key_id = p_key AND app_user_id() IS NULL AND a.confirmed_at IS NULL AND a.until > now()
$$;

-- His own notice, on the phones that open his page already.
CREATE OR REPLACE FUNCTION phone_tell_him(p_user uuid, p_title text, p_body text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
  SELECT c.school_id, NULL, 'school', 'system', 'medium', p_title, p_body, 'news.read', false, 'system', c.id, c.user_id, coalesce(c.player_id, c.match_id)
    FROM pupil_claim c WHERE c.user_id = p_user AND c.state = 'open'
$$;

-- Her yes: the two words read off the new phone, and his PIN as it is (p_mac NULL) or a new one.
CREATE OR REPLACE FUNCTION pupil_phone_yes(p_player uuid, p_words text, p_mac text) RETURNS TABLE (ok boolean, reason text, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_no text; a pupil_phone_added; v_name text; v_at text := to_char(now() AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI');
        v_who text; v_school uuid := (SELECT p.school_id FROM player p WHERE p.id = p_player);
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::integer; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || coalesce(p_player::text, ''), 164));
  v_no := CASE WHEN NOT coalesce(lift_cuts_ok(v_school), false) THEN 'not_permitted' ELSE phone_parent_refusal(p_player, v_me) END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::integer; RETURN; END IF;
  SELECT x.* INTO a FROM pupil_phone_added x JOIN auth_device_key k ON k.id = x.key_id AND k.ended_at IS NULL AND k.epoch = auth_epoch_of(k.user_id)
   WHERE x.player_id = p_player AND x.user_id = phone_account_of(p_player, NULL) AND x.asked_by = v_me AND x.confirmed_at IS NULL AND x.until > now() ORDER BY x.asked_at DESC, x.key_id LIMIT 1 FOR UPDATE OF x;
  IF a.key_id IS NULL OR NOT pupil_account_opened(a.user_id) THEN RETURN QUERY SELECT false, 'no_such_phone'::text, NULL::integer; RETURN; END IF;
  v_no := CASE WHEN NOT stay_on() THEN 'phones_off'
               WHEN pupil_office_first(p_player) IS NOT NULL THEN 'office_first'
               WHEN (SELECT count(*) FROM phone_live(a.user_id)) >= 2 THEN 'two_phones'
               WHEN nullif(btrim(p_words), '') IS NULL THEN 'words_required'
               WHEN p_mac IS NOT NULL AND p_mac !~ '^[0-9a-f]{64}$' THEN 'pin_required'
               WHEN p_mac IS NULL AND EXISTS (SELECT 1 FROM pupil_pin n WHERE n.user_id = a.user_id AND (n.pin_mac IS NULL OR n.locked_at IS NOT NULL)) THEN 'pin_required' END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, a.tries; RETURN; END IF;
  IF NOT pupil_words_same(a.words, p_words) THEN
    UPDATE pupil_phone_added x SET tries = x.tries - 1 WHERE x.key_id = a.key_id;
    IF a.tries <= 1 THEN PERFORM phone_keys_end(a.user_id, a.key_id); END IF;
    RETURN QUERY SELECT false, CASE WHEN a.tries <= 1 THEN 'words_used_up' ELSE 'words_wrong' END, a.tries - 1; RETURN;
  END IF;
  UPDATE pupil_phone_added x SET confirmed_at = now(), words = NULL, vouched_by = v_me WHERE x.key_id = a.key_id;
  IF p_mac IS NOT NULL THEN
    UPDATE pupil_pin p SET pin_mac = p_mac, set_by = v_me, set_how = 'parent', set_at = now(), wrong = 0, locked_at = NULL WHERE p.user_id = a.user_id;
    UPDATE pupil_pin_reset r SET settled_at = now(), settled_by = v_me, settled_how = 'parent', pin_mac = NULL WHERE r.user_id = a.user_id AND r.settled_at IS NULL;
    PERFORM phone_lock(a.user_id, NULL);
  END IF;
  v_name := coalesce((SELECT k.name FROM auth_device_key k WHERE k.id = a.key_id), 'a phone');
  v_who := coalesce((SELECT nullif(btrim(u.name), '') FROM app_user u WHERE u.id = v_me), 'One of his parents or guardians');
  PERFORM phone_tell(a.user_id, 'A phone was added for your child',
    format('%s added a phone to his own sign-in today at %s: %s. His page opens on it with his PIN%s. If it is not his phone, open Family and remove it, or ring the school office.', v_who, v_at, v_name, CASE WHEN p_mac IS NULL THEN '' ELSE ', which is a new one' END), v_me);
  PERFORM phone_tell_him(a.user_id, 'A phone was added to your sign-in',
    format('%s added it today at %s: %s. If that is not your phone, tell a parent or your school office.', v_who, v_at, v_name));
  PERFORM family_register_notice(a.school_id, 'A phone was added to a pupil''s sign-in',
    format('%s added a phone to %s''s own sign-in today at %s: %s. His page opens on it with his PIN. Nothing is asked of you.', v_who, family_register_child_words(p_player), v_at, v_name));
  PERFORM pupil_claim_log('pupil_phone.added', a.school_id, ARRAY[p_player, a.key_id]);
  RETURN QUERY SELECT true, NULL::text, NULL::integer;
END $$;

-- What Family says of it: why none can be added, the one that waits for her, and the ones somebody has to say are his.
CREATE OR REPLACE FUNCTION phone_add_state(p_player uuid) RETURNS TABLE (refusal text, waits uuid, waits_name text, tries integer, asked uuid[], asked_mine uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH me AS (SELECT app_user_id() AS id, phone_account_of(p.id, NULL) AS his FROM player p WHERE p.id = p_player AND app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND lift_cuts_ok(p.school_id) AND phone_parent_refusal(p.id, app_user_id()) IS NULL),
       a AS (SELECT l AS key_id, x.vouched_by IS NOT DISTINCT FROM me.id AS mine FROM me CROSS JOIN LATERAL phone_live(me.his) l JOIN pupil_phone_added x ON x.key_id = l WHERE phone_added_asks(l) = 'phone_asked')
  SELECT phone_add_refusal(p_player, me.id), w.key_id, w.name, w.tries, ARRAY(SELECT a.key_id FROM a WHERE NOT a.mine), ARRAY(SELECT a.key_id FROM a WHERE a.mine)
    FROM me LEFT JOIN LATERAL (SELECT x.key_id, k.name, x.tries FROM pupil_phone_added x JOIN auth_device_key k ON k.id = x.key_id AND k.ended_at IS NULL
                                WHERE x.user_id = me.his AND x.asked_by = me.id AND x.confirmed_at IS NULL AND x.until > now() ORDER BY x.asked_at DESC, x.key_id LIMIT 1) w ON true
   WHERE me.his IS NOT NULL
$$;

-- ── 7 · The parent who said that it is his no longer may ───────────
-- One that had stood and does not: it opens nothing from now, and somebody else is asked. What is told does not say why.
CREATE OR REPLACE FUNCTION phone_doubt(p_person uuid, p_key uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE a record; n integer := 0;
BEGIN
  FOR a IN SELECT x.*, k.name FROM pupil_phone_added x JOIN auth_device_key k ON k.id = x.key_id AND k.ended_at IS NULL
            WHERE (x.vouched_by = p_person OR x.key_id = p_key) AND x.confirmed_at IS NOT NULL AND x.doubted_at IS NULL AND x.school_at IS NULL AND NOT phone_vouch_stands(x.player_id, x.vouched_by)
            ORDER BY x.key_id FOR UPDATE OF x LOOP
    n := n + 1;
    UPDATE pupil_phone_added x SET doubted_at = now() WHERE x.key_id = a.key_id;
    DELETE FROM auth_session s WHERE s.device_key_id = a.key_id;
    UPDATE auth_device_key k SET pin_at = NULL WHERE k.id = a.key_id;
    PERFORM phone_tell(a.user_id, 'Is this your child''s phone?',
      format('A phone on his own sign-in opens nothing for now: %s. Open Family and say whether it is his, or remove it. The school office can also say so, with him there.', coalesce(a.name, 'a phone')), a.vouched_by);
    PERFORM family_register_notice(a.school_id, 'Is this a pupil''s phone?',
      format('A phone on %s''s own sign-in opens nothing for now: %s. A parent of his can say on Family that it is his. So can you, with him there and the phone in his hand: Squad, his name, Edit profile.', family_register_child_words(a.player_id), coalesce(a.name, 'a phone')));
    INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count) VALUES (a.school_id, coalesce(app_user_id(), a.user_id), 'pupil_phone.asked_about', ARRAY[a.player_id, a.key_id], 1);
  END LOOP;
  RETURN n;
END $$;

-- A link that ran out on its day has nothing to call that: the phone itself does, when it is turned away.
CREATE OR REPLACE FUNCTION phone_asked_now(p_key uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT phone_doubt(NULL, p_key) WHERE app_user_id() IS NULL AND p_key IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION phone_link_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_who uuid;
BEGIN
  IF TG_TABLE_NAME = 'role_assignment' THEN v_who := OLD.person_id;
  ELSIF TG_TABLE_NAME = 'app_user' THEN v_who := OLD.id;
  ELSIF TG_TABLE_NAME = 'duty_suspension' THEN SELECT r.person_id INTO v_who FROM role_assignment r WHERE r.id = NEW.assignment_id;
  ELSE SELECT r.person_id INTO v_who FROM role_assignment r WHERE r.id = OLD.assignment_id; END IF;
  IF EXISTS (SELECT 1 FROM pupil_phone_added a WHERE a.vouched_by = v_who) THEN PERFORM phone_doubt(v_who, NULL); END IF;
  RETURN NULL;
END $$;
-- Deferred, as db/70's are: a link moved in two statements is judged as it is left.
DROP TRIGGER IF EXISTS phone_link_changed ON assignment_subject;
CREATE CONSTRAINT TRIGGER phone_link_changed AFTER DELETE OR UPDATE OF valid_until, valid_from, verification_state, player_id, assignment_id ON assignment_subject
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION phone_link_changed();
DROP TRIGGER IF EXISTS phone_link_changed ON role_assignment;
CREATE CONSTRAINT TRIGGER phone_link_changed AFTER DELETE OR UPDATE OF active, valid_from, valid_until, expires_at, role, person_id ON role_assignment
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.role = 'guardian') EXECUTE FUNCTION phone_link_changed();
DROP TRIGGER IF EXISTS phone_link_changed ON duty_suspension;
CREATE TRIGGER phone_link_changed AFTER INSERT ON duty_suspension FOR EACH ROW EXECUTE FUNCTION phone_link_changed();
DROP TRIGGER IF EXISTS phone_link_changed ON app_user;
CREATE TRIGGER phone_link_changed AFTER UPDATE OF active ON app_user FOR EACH ROW WHEN (OLD.active AND NOT NEW.active) EXECUTE FUNCTION phone_link_changed();

-- "This is his phone": another parent of his (p_here NULL), or the office with him there.
CREATE OR REPLACE FUNCTION pupil_phone_his(p_player uuid, p_key uuid, p_here boolean) RETURNS TABLE (ok boolean, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_no text; a pupil_phone_added; v_name text; v_who text; v_office boolean := p_here IS NOT NULL; v_school uuid := (SELECT p.school_id FROM player p WHERE p.id = p_player);
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || coalesce(p_player::text, ''), 164));
  v_no := CASE WHEN v_office THEN CASE WHEN NOT coalesce(pupil_claim_office(v_school), false) THEN 'not_permitted' WHEN guardian_link_family_ever(p_player, v_me) THEN 'own_child' WHEN NOT p_here THEN 'not_here' END
               WHEN NOT coalesce(lift_cuts_ok(v_school), false) THEN 'not_permitted' ELSE phone_parent_refusal(p_player, v_me) END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no; RETURN; END IF;
  SELECT x.* INTO a FROM pupil_phone_added x WHERE x.key_id = p_key AND x.player_id = p_player AND x.user_id = phone_account_of(p_player, NULL) FOR UPDATE;
  IF a.key_id IS NULL OR phone_added_asks(p_key) IS DISTINCT FROM 'phone_asked' OR NOT EXISTS (SELECT 1 FROM phone_live(a.user_id) l WHERE l = p_key) THEN RETURN QUERY SELECT false, 'no_such_phone'::text; RETURN; END IF;
  -- Whoever said so before does not say it again.
  IF NOT v_office AND a.vouched_by IS NOT DISTINCT FROM v_me THEN RETURN QUERY SELECT false, 'other_says'::text; RETURN; END IF;
  IF v_office THEN UPDATE pupil_phone_added x SET school_by = v_me, school_at = now(), doubted_at = NULL WHERE x.key_id = p_key;
  ELSE UPDATE pupil_phone_added x SET vouched_by = v_me, doubted_at = NULL WHERE x.key_id = p_key; END IF;
  v_name := coalesce((SELECT k.name FROM auth_device_key k WHERE k.id = p_key), 'a phone');
  v_who := CASE WHEN v_office THEN actor_words(v_me) || ' at the school office' ELSE coalesce((SELECT nullif(btrim(u.name), '') FROM app_user u WHERE u.id = v_me), 'One of his parents or guardians') END;
  PERFORM phone_tell(a.user_id, 'Your child''s phone opens his page again', format('%s said today that it is his: %s. If it is not, open Family and remove it, or ring the school office.', v_who, v_name), v_me);
  PERFORM phone_tell_him(a.user_id, 'A phone opens your page again', format('%s said today that it is yours: %s. If it is not, tell a parent or your school office.', v_who, v_name));
  IF NOT v_office THEN
    PERFORM family_register_notice(a.school_id, 'A pupil''s phone was said to be his', format('%s said that the phone on %s''s own sign-in is his: %s. It opens his page again. Nothing is asked of you.', v_who, family_register_child_words(p_player), v_name));
  END IF;
  PERFORM pupil_claim_log(CASE WHEN v_office THEN 'pupil_phone.school_saw' ELSE 'pupil_phone.said_his' END, a.school_id, ARRAY[p_player, p_key]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

CREATE OR REPLACE FUNCTION phone_office_asked(p_player uuid) RETURNS TABLE (key_id uuid, name text, added_at timestamptz, added_by text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.id, coalesce(k.name, 'A phone'), k.made_at, actor_words(k.added_by)
    FROM player p CROSS JOIN LATERAL phone_live(phone_account_of(p.id, NULL)) l JOIN auth_device_key k ON k.id = l
   WHERE p.id = p_player AND pupil_claim_office(p.school_id) AND phone_added_asks(l) = 'phone_asked' ORDER BY k.made_at DESC, k.id
$$;

-- ── 8 · Which phones are his ───────────────────────────────────────
CREATE OR REPLACE FUNCTION phone_signin_state(p_player uuid)
RETURNS TABLE (refusal text, claim_id uuid, opened boolean, school_said boolean, you_said boolean, needs_pin boolean, tries integer, office_first boolean, locked boolean, phones integer, sent_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH me AS (SELECT app_user_id() AS id, phone_parent_refusal(p_player, app_user_id()) AS no FROM player p WHERE p.id = p_player AND lift_cuts_ok(p.school_id))
  SELECT coalesce(me.no, phone_start_refusal(p_player, me.id)), c.id, coalesce(c.state = 'open', false), coalesce(c.state = 'open' OR pupil_claim_school_said(c.id), false),
         coalesce(pupil_claim_her_yes(c.id, me.id), false), coalesce(n.pin_mac IS NULL AND n.user_id IS NOT NULL, false),
         CASE WHEN c.id IS NOT NULL THEN pupil_claim_tries(c.request, 'parent', me.id) END, pupil_office_first(p_player) IS NOT NULL, coalesce(n.locked_at IS NOT NULL, false),
         (SELECT count(*)::int FROM phone_live(c.user_id)), c.last_claim_at
    FROM me LEFT JOIN pupil_claim c ON me.no IS NULL AND c.user_id = phone_account_of(p_player, me.id) LEFT JOIN pupil_pin n ON n.user_id = c.user_id
   WHERE me.no IS DISTINCT FROM 'not_permitted'
$$;

CREATE OR REPLACE FUNCTION pupil_phones(p_player uuid)
RETURNS TABLE (key_id uuid, name text, added_at timestamptz, added_by text, opened_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.id, coalesce(k.name, 'A phone'), k.made_at, CASE WHEN k.added_by = app_user_id() THEN 'you' ELSE actor_words(k.added_by) END, k.used_at
    FROM player p CROSS JOIN LATERAL phone_live(phone_account_of(p.id, app_user_id())) l JOIN auth_device_key k ON k.id = l
   WHERE p.id = p_player AND lift_cuts_ok(p.school_id) AND phone_parent_refusal(p.id, app_user_id()) IS NULL
   ORDER BY k.made_at DESC, k.id
$$;

CREATE OR REPLACE FUNCTION pupil_phone_remove(p_player uuid, p_key uuid) RETURNS TABLE (ok boolean, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_no text; v_user uuid; v_school uuid := (SELECT p.school_id FROM player p WHERE p.id = p_player); v_waits boolean;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  v_no := CASE WHEN NOT lift_cuts_ok(v_school) THEN 'not_permitted' ELSE phone_parent_refusal(p_player, v_me) END;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no; RETURN; END IF;
  v_user := phone_account_of(p_player, v_me);
  v_waits := EXISTS (SELECT 1 FROM pupil_phone_added a WHERE a.key_id = p_key AND a.confirmed_at IS NULL);
  IF v_user IS NULL OR p_key IS NULL OR phone_keys_end(v_user, p_key) = 0 THEN RETURN QUERY SELECT false, 'no_such_phone'::text; RETURN; END IF;
  -- One nobody had said yes to opened nothing, and nobody was told of it.
  IF NOT v_waits THEN
    PERFORM phone_tell(v_user, 'Your child''s phone was removed', 'One of his parents or guardians took a phone off his own sign-in today, so his page no longer opens on it. If you did not expect that, ask them, or ring the school office.', v_me);
    IF EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = v_user AND c.state = 'open') THEN
      PERFORM family_register_notice(v_school, 'A phone was taken off a pupil''s sign-in',
        format('%s took a phone off %s''s own sign-in. His page no longer opens on it. A parent of his can add another one on Family. Nothing is asked of you.',
               coalesce((SELECT nullif(btrim(u.name), '') FROM app_user u WHERE u.id = v_me), 'A parent or guardian'), family_register_child_words(p_player)));
    END IF;
  END IF;
  PERFORM pupil_claim_log('pupil_phone.removed', v_school, ARRAY[p_player, p_key]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- ── 9 · From the side's poster, on its day ─────────────────────────
-- He types what a boy with a Google account types there, through the same function and into the same request, and his phone
-- and a PIN sign him in. Whoever he says he is, this answers the same.
CREATE OR REPLACE FUNCTION phone_poster_start(p_token text, p_name text, p_year text, p_born date, p_device text, p_jwk jsonb, p_phone text, p_ttl_sec integer)
RETURNS TABLE (ok boolean, reason text, user_id uuid, session_id uuid, epoch integer, key_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_user uuid := gen_random_uuid(); v_no text; i team_invite%ROWTYPE; r record; s record;
  v_phone bytea := email_address_hash('phone+' || coalesce(p_device, '') || '@invalid');
BEGIN
  SELECT * INTO i FROM team_invite x WHERE x.id = team_invite_by_token(p_token) FOR UPDATE;
  v_no := CASE WHEN app_user_id() IS NOT NULL OR i.id IS NULL OR i.purpose <> 'poster' OR i.works_on <> sa_today() THEN 'poster_day'
               WHEN team_invite_state(i.id) = 'paused' THEN 'poster_paused'
               WHEN team_invite_state(i.id) <> 'live' THEN 'poster_day'
               WHEN NOT coalesce(feature_enabled('pupil_files_himself', i.school_id, NULL), false) THEN 'a_parent_starts'
               WHEN p_jwk IS NULL OR NOT stay_on() THEN 'phones_off'
               WHEN p_born IS NULL THEN 'born_invalid'
               WHEN (SELECT count(*) FROM pupil_claim_wait w WHERE w.what = 'sent' AND w.address = v_phone AND sa_date(w.at) = sa_today()) >= 4 THEN 'sent_too_often' END;
  IF v_no IS NULL THEN
    BEGIN
      INSERT INTO app_user (id, school_id, email, name, role, active)
      VALUES (v_user, NULL, 'phone+' || v_user::text || '@invalid', left(coalesce(nullif(btrim(regexp_replace(p_name, '[[:space:]]+', ' ', 'g')), ''), '-'), 120), 'none', true);
      PERFORM set_config('app.user_id', v_user::text, true);
      SELECT * INTO r FROM pupil_claim_send(i.school_id, p_name, p_year, p_born);
      IF NOT r.ok THEN RAISE EXCEPTION 'phone_poster:%', r.reason USING ERRCODE = 'check_violation'; END IF;
      IF team_invite_tag_claim(p_token) <> 'tagged' THEN RAISE EXCEPTION 'phone_poster:poster_paused' USING ERRCODE = 'check_violation'; END IF;
      PERFORM set_config('app.user_id', '', true);
      INSERT INTO pupil_pin (user_id) VALUES (v_user);
      INSERT INTO pupil_claim_wait (address, what, at) VALUES (v_phone, 'sent', clock_timestamp());
      SELECT * INTO s FROM auth_session_open_by(v_user, p_device, p_ttl_sec, false, p_jwk, true, p_phone);
      IF s.session_id IS NULL OR s.key_id IS NULL THEN RAISE EXCEPTION 'phone_poster:phones_off' USING ERRCODE = 'check_violation'; END IF;
      INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count)
      SELECT i.school_id, v_user, 'phone_account.started', ARRAY[c.id, i.id], 1 FROM pupil_claim c WHERE c.user_id = v_user;
    EXCEPTION WHEN check_violation THEN
      v_no := substring(SQLERRM FROM '^phone_poster:(.*)$');
      IF v_no IS NULL THEN RAISE; END IF;
      PERFORM set_config('app.user_id', '', true);
    END;
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::uuid, NULL::uuid, NULL::integer, NULL::uuid; RETURN; END IF;
  RETURN QUERY SELECT true, NULL::text, v_user, s.session_id, s.epoch, s.key_id;
END $$;

-- Of the accounts she is asked about, the ones that came by a poster: she did not start them.
CREATE OR REPLACE FUNCTION phone_poster_requests() RETURNS TABLE (claim_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT q.claim_id FROM phone_requests() q JOIN pupil_claim c ON c.id = q.claim_id AND c.pair IS NULL
$$;

-- What the PIN she chooses with one may not be: phone_birth_digits(), of a request she is asked about.
CREATE OR REPLACE FUNCTION phone_request_digits(p_claim uuid) RETURNS TABLE (account_id uuid, digits text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.user_id, ARRAY[to_char(p.born, 'YYYY'), to_char(p.born, 'DDMM'), to_char(p.born, 'MMDD')]
    FROM phone_requests() q JOIN pupil_claim c ON c.id = q.claim_id JOIN player p ON p.id = coalesce(c.player_id, c.match_id) WHERE q.claim_id = p_claim
$$;

-- What his own page tells him to do next: as db/264 says it; of one from the poster 'poster', whoever he said he is; and
-- 'second' where his PIN is chosen and a second person at the school is asked.
CREATE OR REPLACE FUNCTION my_phone_signin() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN p.pin_mac IS NOT NULL AND EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = p.user_id AND c.state = 'recognised' AND pupil_second_needed(c.request)) THEN 'second'
              WHEN p.pin_mac IS NOT NULL THEN 'pin'
              WHEN EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = p.user_id AND c.pair IS NULL) THEN 'poster'
              WHEN EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = p.user_id AND pupil_office_first(coalesce(c.player_id, c.match_id)) IS NOT NULL AND NOT pupil_claim_school_said(c.id)) THEN 'school_first'
              ELSE 'words' END
    FROM pupil_pin p WHERE p.user_id = app_user_id() AND NOT app_pad_scoped()
$$;

-- The office's: the ones a parent started, and no other. One from the poster is found on the list as any boy's is.
CREATE OR REPLACE FUNCTION phone_claims(p_school uuid) RETURNS TABLE (claim_id uuid, player_id uuid, player_name text, team_code text, parent_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.id, p.id, player_name_apart(p.id), p.team_code, u.name FROM pupil_claim c JOIN pupil_pin n ON n.user_id = c.user_id
    LEFT JOIN player p ON p.id = c.match_id AND p.school_id = c.school_id LEFT JOIN app_user u ON u.id = c.pair_by
   WHERE c.school_id = p_school AND c.pair IS NOT NULL AND pupil_claim_office(p_school)
$$;

-- ── 10 · His coach, where a parent started it ──────────────────────
-- Whether this person may say yes to that boy's phone: a coach of the side he is on now, of nobody in his own family, and
-- not where the school answers first. pupil_claim_school_said() asks it of the coach again, for as long as his yes counts.
CREATE OR REPLACE FUNCTION phone_coach_may(p_player uuid, p_person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((SELECT team_invite_coach_of(p_person, p.school_id, p.team_code) AND NOT family_link_live(p.id, p_person) AND NOT guardian_link_family_ever(p.id, p_person)
                      AND NOT adult_by(p.id, sa_today()) AND pupil_office_first(p.id) IS NULL
                      AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
                     FROM player p WHERE p.id = p_player), false)
$$;

CREATE OR REPLACE FUNCTION phone_claims_for_coach(p_school uuid, p_team text) RETURNS TABLE (claim_id uuid, player_name text, sent_at timestamptz, tries integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.id, player_name_apart(p.id), c.last_claim_at, pupil_claim_tries(c.request, 'coach', app_user_id())
    FROM player p JOIN pupil_claim c ON c.match_id = p.id AND c.school_id = p.school_id AND c.pair IS NOT NULL AND c.state = 'with_office' AND c.coach_said_at IS NULL
   WHERE p.school_id = p_school AND p.team_code = p_team AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND app_can('team.invite', p.school_id, p.team_code, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid) AND phone_coach_may(p.id, app_user_id())
   ORDER BY c.last_claim_at, c.id
$$;

-- pupil_claim_coach_confirm(), of a request that is about one boy already: her code said which. The words on his phone, three
-- goes, and then the office.
CREATE OR REPLACE FUNCTION phone_claim_coach_confirm(p_claim uuid, p_words text) RETURNS TABLE (ok boolean, reason text, tries integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); v_user uuid; v_boy uuid; c pupil_claim%ROWTYPE; p player%ROWTYPE; v_left integer;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::integer; RETURN; END IF;
  SELECT x.user_id, x.match_id INTO v_user, v_boy FROM pupil_claim x WHERE x.id = p_claim AND x.pair IS NOT NULL;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim AND x.pair IS NOT NULL FOR UPDATE;
  SELECT * INTO p FROM player x WHERE x.id = c.match_id AND x.school_id = c.school_id;
  IF app_pad_scoped() OR c.id IS NULL OR p.id IS NULL OR NOT phone_coach_may(p.id, v_me)
     OR NOT app_can('team.invite', p.school_id, p.team_code, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::integer; RETURN;
  END IF;
  IF c.state <> 'with_office' THEN RETURN QUERY SELECT false, 'already_answered'::text, NULL::integer; RETURN; END IF;
  IF c.coach_said_at IS NOT NULL THEN RETURN QUERY SELECT false, 'office_answers'::text, NULL::integer; RETURN; END IF;
  IF NOT coalesce(pupil_words_same(c.code_words, p_words), false) THEN
    v_left := pupil_claim_tries(c.request, 'coach', v_me) - 1;
    PERFORM pupil_claim_went(c.id, 'coach', 'words');
    IF v_left > 0 THEN RETURN QUERY SELECT false, 'words_wrong'::text, v_left; RETURN; END IF;
    UPDATE pupil_claim SET coach_said_at = now() WHERE id = c.id;
    RETURN QUERY SELECT false, 'office_answers'::text, NULL::integer; RETURN;
  END IF;
  UPDATE pupil_claim SET coach_said_at = now() WHERE id = c.id;
  IF family_child_has_account(p.id, c.user_id) OR pupil_account_opened(c.user_id) OR pupil_claim_held(c.user_id) OR pupil_claim_rival(c.id, p.id, false)
     OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = c.user_id AND u.active) THEN
    PERFORM pupil_claim_went(c.id, 'coach', 'record');
    RETURN QUERY SELECT false, 'office_answers'::text, NULL::integer; RETURN;
  END IF;
  PERFORM pupil_claim_went(c.id, 'coach', 'yes');
  UPDATE pupil_claim SET state = 'recognised', player_id = p.id, known_how = 'coach', known_by = v_me, known_at = now(), decided_at = now(), decided_by = v_me WHERE id = c.id;
  PERFORM pupil_claim_log('pupil_claim.recognised', c.school_id, ARRAY[c.id]);
  PERFORM family_register_notice(c.school_id, 'Recognised by a coach',
    format('%s, the %s coach, saw %s''s phone today and gave the two words on it. One of his parents set it up for him. If this is wrong, take it off his record under Pupil claims.',
           coalesce((SELECT nullif(btrim(u.name), '') FROM app_user u WHERE u.id = v_me), 'A coach'), p.team_code, family_register_child_words(p.id)));
  PERFORM pupil_signin_after_yes(p.id, NULL);
  RETURN QUERY SELECT true, NULL::text, NULL::integer;
END $$;

-- She has said yes and the school has not: the coaches of his side are told that a phone waits for them, and no name.
CREATE OR REPLACE FUNCTION phone_tell_coaches(p_claim uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id)
  SELECT p.school_id, NULL, 'school', 'system', 'medium', 'A boy has his phone to show you',
         format('A parent has set up his own sign-in for a boy on your %s side. When you see him at school, ask for the two words on his phone and type them under Squad, Invite families, Boys to confirm. The school office can do it instead.', p.team_code),
         'news.read', false, 'system', c.id, a.person_id
    FROM pupil_claim c JOIN player p ON p.id = c.match_id JOIN LATERAL (SELECT DISTINCT r.person_id FROM role_assignment r WHERE r.school_id = p.school_id AND r.role = 'coach' AND r.team_code = p.team_code AND r.active AND NOT assignment_stopped(r.id)) a ON phone_coach_may(p.id, a.person_id)
   WHERE c.id = p_claim AND c.pair IS NOT NULL AND c.state = 'with_office' AND c.coach_said_at IS NULL
$$;

-- ── 11 · Existing bodies, each at one line of its own ───────────────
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
$b$),
    ('pupil_pin_yes(uuid,text,text)', $a$ AND c.pair_by = v_me AND phone_parent_refusal(v_boy, v_me) IS NULL$a$,
     $b$ AND (c.pair IS NULL OR c.pair_by = v_me) AND phone_parent_refusal(v_boy, v_me) IS NULL$b$),
    ('pupil_pin_yes(uuid,text,text)',
     $a$    PERFORM pupil_claim_log('pupil_pin.set', c.school_id, ARRAY[p_claim, v_boy]);
$a$,
     $b$    PERFORM pupil_claim_log('pupil_pin.set', c.school_id, ARRAY[p_claim, v_boy]);
    IF NOT r.is_open THEN PERFORM phone_tell_coaches(p_claim); END IF;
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

-- ── 12 · Who may call what ─────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['phone_office(uuid)', 'pupil_pin_reset_open(uuid,boolean)', 'phone_choose_digits(uuid)', 'phone_choose(uuid,text,uuid,integer,text)', 'pin_seconds()', 'pin_second_say(uuid,boolean)',
    'phone_add_look(uuid,uuid,uuid,timestamptz)', 'phone_add_start(uuid,uuid,uuid,timestamptz,text,jsonb,text)', 'phone_waits_words(uuid)', 'pupil_phone_yes(uuid,text,text)', 'phone_add_state(uuid)',
    'phone_asked_now(uuid)', 'pupil_phone_his(uuid,uuid,boolean)', 'phone_office_asked(uuid)', 'phone_signin_state(uuid)', 'pupil_phones(uuid)', 'pupil_phone_remove(uuid,uuid)',
    'phone_poster_start(text,text,text,date,text,jsonb,text,integer)', 'phone_poster_requests()', 'phone_request_digits(uuid)', 'my_phone_signin()', 'phone_claims(uuid)', 'phone_claims_for_coach(uuid,text)', 'phone_claim_coach_confirm(uuid,text)'];
  own constant text[] := ARRAY['phone_first_of(uuid)', 'phone_held(uuid)', 'phone_pin_due(uuid)', 'phone_live(uuid)', 'phone_parent_told(uuid)', 'pin_seconds_wait()', 'ask_page_second(uuid)',
    'phone_vouch_stands(uuid,uuid)', 'phone_added_asks(uuid)', 'phone_add_refusal(uuid,uuid)', 'phone_add_code_refusal(uuid,uuid,uuid,timestamptz)', 'phone_tell_him(uuid,text,text)', 'phone_doubt(uuid,uuid)', 'phone_link_changed()',
    'phone_coach_may(uuid,uuid)', 'phone_tell_coaches(uuid)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
    EXECUTE format('REVOKE ALL ON TABLE pupil_pin_reset, pupil_phone_added FROM %s', r);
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
