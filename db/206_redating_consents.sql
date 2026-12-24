-- ══════════════════════════════════════════════════════════════════
--  206 · Re-dating a boy, slice 4: his consents, read again
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/REDATING.md §6 (§3.1 to §3.3, and the answers of
-- 4 Dec at the end of §9). A yes counts only if its giver could give it by the
-- date now on record; a no stands. Nothing given is rewritten or deleted.
--
-- WHAT THIS CHANGES
--   1. THE DOORS READ adult_on() (db/188), through adult_by(player, day): at a
--      school that counts 18 only on a confirmed date, an unconfirmed one makes
--      nobody 18. Public name, Passport, scouting, health, lifts, the guardian's
--      "Allow his own sign-in" and the office's form for it, and db/62's rule for
--      a leaver's link (a new link, an approved request, the day he leaves). With
--      the flag off, as at every school that was here before db/188, each answers
--      as before. A leaver's link nobody could date stays open, and is dated when
--      the office confirms or corrects his date.
--   2. born_reread(change), after every change of a recorded date and every
--      confirmation, in the same transaction (so the office's preview runs it):
--        own_stamp_pending  his own link's stamp from while the record read 18
--                           back to pending, unless a guardian's or the office's
--                           yes for his sign-in stands; put right to 18, the
--                           stamp set back is his again (no door gives it to an adult)
--        seat_waits         the lift seat he took himself waits; each guardian told
--        consent_fell       one per yes that counted by the old date and does not
--                           now; listed until it ends or counts again
--        link_moved         a leaver's link that had no end until this date; a
--                           guardian whose link it ends is told
--      and one adult with one child is counted again on his coming lifts: older,
--      another boy may be left the only child; younger, he may. db/70's fallback
--      unseats the one left and tells his family and the driver. A seat that
--      waits is no second child: the boy beside it is unseated, and his family
--      and the driver told, when it starts to wait. A lift of a past day is
--      left as it stands.
--      At the end of the paste it runs for each boy already corrected to under 18.
--   3. lift_seat_guardian_yes(seat): her one tap keeps it, naming her link. If he
--      is the one child on a lift whose school allows no such lift, it is refused
--      and the seat goes. If another child asks for a seat there, or waits for a
--      yes of his own, her yes is kept and the seat asks the driver again, who
--      takes the two together. It goes too when the driver is his guardian
--      (db/70 gives a driver's own child no seat). Unanswered at the meeting
--      time, or when the lift leaves, it is void. The Reconfirm door sends a
--      waiting seat here. A waiting seat never makes up the second child when a
--      driver accepts, and its news goes to his guardians.
--   4. HEALTH MONITORING: under 18 by a correction, a guardian's yes given after it
--      counts over his own earlier answer, and he is told. One given before it
--      counts for nothing until she gives it again.
--   5. PUBLIC NAME: a yes since withdrawn is a no, whoever could give the yes. The
--      cache: db/155's trigger on player.born already clears it for a correction;
--      a confirmation now clears it too.
--   6. born_followups() names which consent fell, the seat's meeting time and
--      whom to phone. A seat within 24 hours is first.
--
-- TO PASTE: after db/204, as the schema owner, as one run (it does not depend on
-- db/205). Safe to paste twice. SCHEMA FIRST: expected-migrations.json lists 206.
-- Its proof is db/99 §186.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp._v206_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;
DROP TABLE IF EXISTS pg_temp._v206_bodies;
CREATE TEMP TABLE _v206_bodies (fn text PRIMARY KEY, was text, mine text);
INSERT INTO _v206_bodies VALUES
  ('born_followups(uuid,uuid)', '0ad5f07c8eaf56eec44a6d9bc832aa41', 'ce5b3f7b983ee66965e62841257d8b0e'),
  ('born_item_superseded(uuid)', 'c7ee824e97458e2faae40ff9c40fc502', '405cfab0af2c445fe2c503767e945eb0'),
  ('consent_giver_live(uuid,uuid,timestamptz)', '42745e82e50b44392704705a1e35b0eb', '5d4aa1e37b434c928499d5e314cc3370'),
  ('guardian_link_establish(uuid,uuid,text)', '6d5ac4437a1b9354caf4badaf2516392', 'db992ba36ac7ece1aff50e4c4a77b322'),
  ('guardian_links_close_on_leaving(uuid,date)', 'b1dcd29435823fa0929bbb7929eb05bf', 'd69c69b51f69b74fb0ed37d72537fcb2'),
  ('health_consent_governing(uuid)', 'f1ad965aec474ab67e94af2eef8497d3', '5f832dde07deaa82d228fc1a27071385'),
  ('health_consent_live(uuid)', '06d4a1e1823d79ec218533552230be52', 'a2efece588a3468f4387176395925385'),
  ('health_monitoring_consent_set(uuid,boolean,text,uuid,text,date)', '267c4405c1abb43e810d37756e9bf78f', 'b3b875ce9576722f88e25c0de323ff7c'),
  ('lift_acting_for(uuid)', 'c006897a7c60d1974c5bbb3a2d40411c', 'e108c920ad314e620fe71692a4eec0e2'),
  ('lift_is_minor(uuid)', 'cda5d585d8f4380f8a4d185fe28b239a', '7f4912751e79e6405dca70567466fc8d'),
  ('lift_lone_fallback(uuid)', 'b2c31b88ede2228e9833d5b95aa3b78f', '0b56421c9ab7196d8fe786bcd67a4524'),
  ('lift_mark(uuid,text)', 'b4e442c77999715064c8cfb84856ce24', 'c3f1d7edb3ee266534cfc7e13665baf1'),
  ('lift_missed_watch()', '0f2f2bc2a2ec2895ce8750891affbee6', '95891209ee6e4169b900c0c585c54c81'),
  ('auth_identity_pupil_consent()', '5f18576e683d7e2187cfe4b54785df69', '47c2f6996886870b1477eee3dd4342ac'),
  ('lift_notify_family(uuid,uuid,text,text)', '0fe131acda900b9a4df49e615f42486f', '9f1abf3498d85917fd5b6668dcfa8509'),
  ('lift_seat_accept(uuid[])', 'd460fca7cd04263805103cce8065832f', '7272144c8620dbb029321e23e3e85699'),
  ('lift_seat_reconfirm(uuid)', '18be4a70c60dded24a657b0c41b872eb', 'afbd56c774620dbce3b653ffb2886fd8'),
  ('lift_seat_status(lift_seat)', 'f087a75835a69ccb5d9303f39a2aed81', '4093b44a874e10d7f71b10a1292be73d'),
  ('lift_self_settle(uuid)', '08607ad2a2749ee0ca03609c873ca105', '98e5f02a6359c89559119c6dad073ba1'),
  ('my_health_consents()', 'c803383d0409bd2985f6d7206eaa97e1', '564a2f46a1b0289c6a987d45651c2058'),
  ('passport_consent_writer_ok(uuid)', 'caf5c16437ea6d8d90308dd344000d2f', '3fd919df38da0e8279ff950a5e8700ea'),
  ('player_born_correct_preview(uuid,date)', '0f338f4db8b1917397ffb27d4a4fd1a4', 'ee8405bbee0b177e11f25bf61a721180'),
  ('player_leave(uuid,date,text,uuid,text,boolean,boolean)', '2849b1bc5dff9e0efd95c4a3cd6179a9', 'd046a12f968f365de98206413c5b5f2b'),
  ('player_leave_preview(uuid)', '338104c9266ab3a5a50237eb176031ce', 'ef869cfa0db61194089dc140419a6368'),
  ('public_name_consent_set(uuid,boolean,text,uuid,text,date,text)', 'fa36f4c3e0080a2ee61c8d465415459b', '3b903f5114a14978722467e8aa743a9b'),
  ('public_name_facts(uuid,text,date,text)', '2c17114ec132fe6b0cf9e18487af79b5', 'c8ec9d7441188e3c7d2355be21f7d9d9'),
  ('pupil_signin_child_account(uuid)', '50d7febb750db4a531acf6726d969dad', '00798ea618e82fe239e326a058f6567e'),
  ('pupil_signin_consent_set(uuid,boolean)', 'aec686b0c370ddb13a1ebc4bc3ceb357', '5312aa552ecc61dde770d276cde27cf6'),
  ('pupil_signin_office_set(uuid,boolean,text,date)', '0d691221817949d8f9e6841753fd9b70', '357ff1e7cd7f9b6aebf467f9fea443bb'),
  ('pupil_signin_state(uuid)', 'a6ab3bfe6f7f1d14d2f2ef726505d67d', '5dd8999541e2aa8b577b7f8616c7a905'),
  ('role_request_grant_as(uuid,uuid,text,uuid,text)', 'd342f60590467fb6e1af53024870acf1', '6bcfe340b16c913955d8d161caefac80'),
  ('scouting_consent_set(uuid,boolean)', '29cdf35b1984e38414b781090e7c41ab', '816f21361e491c66516528d23b976044');
DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regprocedure('adult_on(uuid)') IS NULL OR to_regclass('player_born_notice') IS NULL THEN
    RAISE EXCEPTION 'db/206 needs db/188 and db/190: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'app_user'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/206: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR r IN SELECT * FROM pg_temp._v206_bodies LOOP
    h := pg_temp._v206_fold(r.fn);
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/206: % is neither the earlier file''s body nor this file''s own (%); read what changed it before pasting', r.fn, h;
    END IF;
  END LOOP;
END $guard$;

-- ── 1 · Eighteen, for every door ───────────────────────────────────
CREATE OR REPLACE FUNCTION adult_by(p_player uuid, p_day date) RETURNS boolean AS $$
  SELECT coalesce(adult_on(p_player) <= p_day, false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION lift_is_minor(p_player uuid) RETURNS boolean AS $$
  SELECT NOT adult_by(p_player, sa_today())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 2 · The lift seat he took himself ──────────────────────────────
-- It waits: his own seat, nobody in the car yet, he is at school, his own word
-- no longer counts, and the meeting time is ahead.
CREATE OR REPLACE FUNCTION lift_seat_waits(s lift_seat) RETURNS boolean AS $$
  SELECT s.consent_by = 'self' AND s.state IN ('requested', 'invited', 'confirmed') AND s.boarded_at IS NULL
     AND EXISTS (SELECT 1 FROM lift_offer o WHERE o.id = s.offer_id AND o.state IN ('open', 'closed')
                    AND o.departed_at IS NULL AND o.meet_at > now())
     AND still_at_school(s.player_id) AND NOT EXISTS (SELECT 1 FROM lift_self_accounts(s.player_id))
     AND (lift_is_minor(s.player_id)
          OR EXISTS (SELECT 1 FROM player_born_change_item i WHERE i.thing_id = s.id AND i.what = 'seat_waits' AND i.settled_at IS NULL))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/70's void path, for one seat.
CREATE OR REPLACE FUNCTION lift_seat_void(p_seat uuid) RETURNS void AS $$
DECLARE v_offer uuid; v_player uuid;
BEGIN
  UPDATE lift_seat SET state = 'void', ended_at = now()
   WHERE id = p_seat AND state IN ('requested', 'invited', 'confirmed') AND boarded_at IS NULL RETURNING offer_id, player_id INTO v_offer, v_player;
  IF v_offer IS NULL THEN RETURN; END IF;
  PERFORM lift_notify(v_offer, (SELECT x.driver_id FROM lift_offer x WHERE x.id = v_offer), NULL,
    'A seat was withdrawn', lift_offer_words(v_offer) || ': a seat is no longer confirmed and has been withdrawn.');
  -- A child who was to be in that car: his guardians are told he is not. An
  -- adult is told himself; not by lift_notify(), which asks that his own link
  -- still stands, and it is why the seat ended.
  IF lift_is_minor(v_player) THEN
    PERFORM lift_notify_family(v_offer, v_player, 'A seat on a lift has ended',
      lift_offer_words(v_offer) || ': the seat he took himself has ended without a yes. Please make other arrangements.');
  ELSE
    INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public,
                              subject_kind, subject_id, subject_person_id, recipient_id)
    SELECT o.school_id, 'school', 'system', 'medium', 'A seat on a lift has ended',
           lift_offer_words(o.id) || ': the seat you took yourself has ended. Please make other arrangements.',
           'news.read', false, 'match', o.match_id, v_player, x
      FROM lift_offer o, player_own_accounts(v_player) x WHERE o.id = v_offer;
  END IF;
  PERFORM lift_lone_fallback(v_offer);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A lift still ahead today or later, or on the road; never one of a past day,
-- which nobody may ever have marked as arrived.
CREATE OR REPLACE FUNCTION lift_not_past(o lift_offer) RETURNS boolean AS $$
  SELECT sa_date(o.meet_at) >= sa_today() OR (o.departed_at IS NOT NULL AND lift_in_day(o.meet_at))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION lift_self_settle(p_player uuid) RETURNS void AS $$
BEGIN
  IF p_player IS NULL OR EXISTS (SELECT 1 FROM lift_self_accounts(p_player)) THEN RETURN; END IF;
  PERFORM lift_seat_void(ls.id) FROM lift_seat ls JOIN lift_offer o ON o.id = ls.offer_id
    WHERE ls.player_id = p_player AND ls.consent_by = 'self' AND lift_not_past(o)
      AND ls.state IN ('requested', 'invited', 'confirmed') AND ls.boarded_at IS NULL
      -- db/206: his guardian's to answer until the meeting time.
      AND NOT lift_seat_waits(ls);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Seats nobody said yes to in time: one lift's as it leaves, or every lift's.
CREATE OR REPLACE FUNCTION lift_seats_lapse(p_offer uuid) RETURNS void AS $$
  SELECT lift_seat_void(ls.id) FROM lift_seat ls JOIN lift_offer o ON o.id = ls.offer_id
   WHERE (p_offer IS NULL OR o.id = p_offer) AND o.state IN ('open', 'closed') AND ls.consent_by = 'self'
     AND ls.state IN ('requested', 'invited', 'confirmed') AND ls.boarded_at IS NULL
     AND NOT lift_seat_consent_live(ls) AND (p_offer IS NOT NULL OR (o.meet_at <= now() AND lift_not_past(o)))
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION lift_seat_guardian_yes(p_seat uuid) RETURNS TABLE (ok boolean, reason text) AS $$
#variable_conflict use_column
DECLARE o lift_offer%ROWTYPE; s lift_seat%ROWTYPE; a record; v_alone boolean;
BEGIN
  -- Who asks, before any row is held.
  SELECT * INTO s FROM lift_seat WHERE id = p_seat;
  IF NOT FOUND OR app_user_id() IS NULL OR lift_is_pupil(app_user_id()) OR NOT lift_uncut_for(s.school_id, s.player_id) THEN
    RETURN QUERY SELECT false, 'not_permitted'; RETURN;
  END IF;
  SELECT * INTO a FROM lift_acting_for(s.player_id);
  IF a.how = 'consent_pending' THEN RETURN QUERY SELECT false, 'consent_not_granted'; RETURN; END IF;
  IF a.how IS NULL OR a.how NOT IN ('guardian', 'guardian_adult')
     OR NOT app_can('transport.lift.arrange', s.school_id, s.team_code, s.player_id, s.match_id) THEN
    RETURN QUERY SELECT false, 'not_permitted'; RETURN;
  END IF;
  SELECT * INTO o FROM lift_offer WHERE id = s.offer_id FOR UPDATE;
  SELECT * INTO s FROM lift_seat WHERE id = p_seat FOR UPDATE;
  IF NOT lift_module_live(o.school_id) THEN RETURN QUERY SELECT false, 'module_disabled'; RETURN; END IF;
  IF NOT lift_seat_waits(s) THEN
    RETURN QUERY SELECT false, CASE WHEN s.consent_by = 'guardian' AND s.state IN ('requested', 'invited', 'confirmed') THEN 'not_waiting' ELSE 'seat_ended' END;
    RETURN;
  END IF;
  IF o.driver_version < o.version THEN RETURN QUERY SELECT false, 'awaiting_driver'; RETURN; END IF;
  -- The driver is his guardian: db/70 gives a driver's own child no seat, and a
  -- seat for him would count as the second child beside another's.
  IF EXISTS (SELECT 1 FROM lift_live_link(o.driver_id, s.player_id, 'guardian')) THEN
    PERFORM lift_seat_void(s.id);
    RETURN QUERY SELECT false, 'driver_own_child'; RETURN;
  END IF;
  -- One adult and one child: is he the only child seated?
  v_alone := s.state = 'confirmed' AND lift_is_minor(s.player_id)
     AND NOT coalesce((SELECT p.allow_one_to_one FROM lift_policy_live(o.school_id) p), true)
     AND NOT EXISTS (SELECT 1 FROM lift_seat x WHERE x.offer_id = o.id AND x.id <> s.id AND x.state = 'confirmed'
                        AND lift_is_minor(x.player_id) AND NOT lift_seat_waits(x));
  -- With no other child asking, or waiting as he does: refused, and it goes.
  IF v_alone AND NOT EXISTS (SELECT 1 FROM lift_seat x WHERE x.offer_id = o.id AND x.id <> s.id AND x.state IN ('requested', 'invited', 'confirmed')
                                AND lift_is_minor(x.player_id) AND (lift_seat_consent_live(x) OR lift_seat_waits(x))) THEN
    PERFORM lift_seat_void(s.id);
    RETURN QUERY SELECT false, 'one_to_one_not_allowed'; RETURN;
  END IF;
  UPDATE lift_seat SET consent_by = 'guardian', guardian_assignment_id = a.assignment_id, guardian_link_id = a.link_id,
                       guardian_ok_version = o.version WHERE id = s.id;
  -- With one: her yes is kept, and db/70's fallback has him ask the driver again.
  IF v_alone THEN PERFORM lift_lone_fallback(o.id); END IF;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · Health monitoring ──────────────────────────────────────────
-- The moment of the correction that made him under 18, while he is. NULL: none.
CREATE OR REPLACE FUNCTION health_own_set_aside(p_player uuid) RETURNS timestamptz AS $$
  SELECT max(c.at) FROM player_born_change c JOIN player p ON p.id = c.player_id
   WHERE c.player_id = p_player AND c.how <> 'confirmed' AND p.born IS NOT NULL AND NOT adult_by(p.id, sa_today())
     AND majority_on(c.was) <= sa_date(c.at) AND majority_on(c.became) > sa_date(c.at)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION health_consent_governing(p_player uuid) RETURNS SETOF health_monitoring_consent AS $$
  WITH last_per_giver AS (
    SELECT DISTINCT ON (c.giver_link_id) c.*
      FROM health_monitoring_consent c
     WHERE c.player_id = p_player
     ORDER BY c.giver_link_id, c.seq DESC),
  own AS (SELECT EXISTS (SELECT 1 FROM health_monitoring_consent s WHERE s.player_id = p_player AND s.given_by = 'self') AS any_own),
  -- A guardian's word since the correction (db/206); the one place his own no gives way.
  since AS (SELECT l.id FROM last_per_giver l
             WHERE l.given_by = 'guardian' AND coalesce(l.ended_at, l.recorded_at) > health_own_set_aside(p_player))
  SELECT l.* FROM last_per_giver l, own
   WHERE CASE WHEN NOT own.any_own THEN l.given_by = 'guardian'
              WHEN EXISTS (SELECT 1 FROM since) THEN l.id IN (SELECT since.id FROM since)
              ELSE l.given_by = 'self' END
   ORDER BY coalesce(l.ended_at, l.recorded_at) DESC, (l.ended_on IS NOT NULL) DESC, l.seq DESC
   LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION health_consent_live(p_player uuid) RETURNS boolean AS $$
  SELECT coalesce((
    SELECT g.ended_on IS NULL AND p.born IS NOT NULL
           AND CASE g.given_by
                 WHEN 'self' THEN adult_by(p.id, g.given_on)
                 ELSE NOT adult_by(p.id, g.given_on) AND health_giver_link_live(g.giver_link_id)
                      AND (NOT adult_by(p.id, sa_today()) OR still_at_school(p.id)) END
      FROM health_consent_governing(p_player) g
      JOIN player p ON p.id = g.player_id), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- He is told that a guardian's yes now stands where his own answer did: once
-- for each correction, whoever says yes, and however often.
CREATE OR REPLACE FUNCTION health_yes_told(p_player uuid) RETURNS void AS $$
DECLARE u uuid; v_change uuid; v_notice uuid; v_aside timestamptz := health_own_set_aside(p_player);
BEGIN
  IF v_aside IS NULL
     OR NOT EXISTS (SELECT 1 FROM health_monitoring_consent c WHERE c.player_id = p_player AND c.given_by = 'self') THEN RETURN; END IF;
  SELECT c.id INTO v_change FROM player_born_change c WHERE c.player_id = p_player AND c.how <> 'confirmed' AND c.at = v_aside ORDER BY c.id LIMIT 1;
  FOR u IN SELECT x FROM player_own_accounts(p_player) x
            WHERE NOT EXISTS (SELECT 1 FROM player_born_notice b JOIN notification n ON n.id = b.notice_id
                               WHERE b.change_id = v_change AND b.recipient_id = x AND n.title = 'Health monitoring') ORDER BY 1 LOOP
    INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public,
                              subject_kind, subject_id, recipient_id, subject_person_id)
    SELECT p.school_id, 'school', 'system', 'medium', 'Health monitoring', 'Your parent has said yes to health monitoring. Check-ins start again.',
           'news.read', false, 'system', v_change, u, p.id FROM player p WHERE p.id = p_player
    RETURNING id INTO v_notice;
    INSERT INTO player_born_notice (notice_id, change_id, player_id, recipient_id, reader) VALUES (v_notice, v_change, p_player, u, 'boy');
  END LOOP;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · After a change: what waits, and what fell (§6.1) ───────────
-- Each yes of his that stands on the record: the day it was given, and whether
-- he gave it himself. It counts when he was 18 that day (his own) or was not.
CREATE OR REPLACE FUNCTION born_yeses(p_player uuid) RETURNS TABLE (id uuid, on_day date, own boolean) AS $$
  SELECT n.id, n.given_on, n.given_by = 'pupil' FROM public_name_consent n WHERE n.player_id = p_player AND n.ended_on IS NULL
  UNION ALL SELECT h.id, h.given_on, h.given_by = 'self' FROM health_monitoring_consent h WHERE h.player_id = p_player AND h.ended_on IS NULL
  UNION ALL SELECT p.id, sa_date(p.granted_at), p.granted_by IN (SELECT player_own_accounts(p_player))
              FROM passport_consent p WHERE p.player_id = p_player AND p.withdrawn_at IS NULL
  UNION ALL SELECT s.player_id, sa_date(s.decided_at), s.decided_by IN (SELECT player_own_accounts(p_player))
              FROM player_scouting_consent s WHERE s.player_id = p_player AND s.consent_state = 'granted'
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The day he was 18 as the doors read it before a change (NULL: nobody's).
CREATE OR REPLACE FUNCTION born_adult_before(p_change uuid) RETURNS date AS $$
  SELECT CASE WHEN NOT s.born_confirm_only THEN majority_on(c.was)
              WHEN c.how <> 'confirmed' AND EXISTS (
                SELECT 1 FROM player_born_change d
                 WHERE d.player_id = c.player_id AND d.by_office AND d.became = c.was AND d.school_id = c.school_id AND d.at < c.at
                   AND NOT EXISTS (SELECT 1 FROM player_born_change w WHERE w.player_id = c.player_id AND w.how <> 'confirmed'
                                      AND w.at > d.at AND w.at < c.at)) THEN majority_on(c.was) END
    FROM player_born_change c JOIN player p ON p.id = c.player_id JOIN school s ON s.id = p.school_id
   WHERE c.id = p_change
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION born_reread(p_change uuid) RETURNS void AS $$
DECLARE c player_born_change%ROWTYPE; r record; g uuid; v_left date; v_was date; v_now boolean; v_open uuid[];
BEGIN
  SELECT * INTO c FROM player_born_change x WHERE x.id = p_change;
  IF NOT FOUND OR c.became IS NULL OR (c.how <> 'confirmed' AND (c.was IS NULL OR c.was = c.became)) THEN RETURN; END IF;
  v_was := born_adult_before(c.id);
  v_now := adult_by(c.player_id, sa_today());
  IF NOT v_now THEN
    -- The lift seats he took himself: each waits, and his guardians are asked.
    FOR r IN SELECT ls.id, ls.offer_id FROM lift_seat ls JOIN lift_offer o ON o.id = ls.offer_id
              WHERE ls.player_id = c.player_id AND lift_seat_waits(ls)
                AND NOT EXISTS (SELECT 1 FROM player_born_change_item i WHERE i.thing_id = ls.id AND i.what = 'seat_waits' AND i.settled_at IS NULL)
              ORDER BY o.meet_at, ls.id LOOP
      INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id)
      VALUES (c.id, c.player_id, c.school_id, 'seat_waits', r.id);
      FOR g IN SELECT x FROM lift_guardians_of(c.player_id) x LOOP
        PERFORM lift_notify(r.offer_id, g, c.player_id, 'A seat on a lift waits for your yes',
          -- Names nobody: a lift notice never does (db/70, db/99's privacy proof).
          lift_offer_words(r.offer_id) || ' has a seat he took himself. Say yes to keep it.');
      END LOOP;
      -- He is no second child until she answers: the boy beside him hears now.
      PERFORM lift_lone_fallback(r.offer_id);
    END LOOP;
    PERFORM lift_self_settle(c.player_id);
    -- His own link's stamp from while the record read 18, unless a guardian's
    -- or the office's yes stands.
    IF majority_on(c.was) <= sa_today() AND NOT pupil_signin_in_force(c.player_id) THEN
      FOR r IN UPDATE assignment_subject s SET consent_state = 'pending'
                WHERE s.player_id = c.player_id AND s.relationship = 'self' AND s.consent_state = 'granted' RETURNING s.id, s.consent_at LOOP
        INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id, before_on)
        VALUES (c.id, c.player_id, c.school_id, 'own_stamp_pending', r.id, sa_date(r.consent_at));
      END LOOP;
    END IF;
  ELSE
    -- Eighteen again: the stamp this step set back is his own once more, with
    -- the day he gave it. No door gives it to an adult: a guardian's and the
    -- office's yes are for a child. Once for each time it was set back.
    UPDATE assignment_subject s SET consent_state = 'granted'
     WHERE s.player_id = c.player_id AND s.relationship = 'self' AND s.consent_state = 'pending'
       AND EXISTS (SELECT 1 FROM player_born_change_item i WHERE i.thing_id = s.id AND i.what = 'own_stamp_pending'
                      AND i.settled_how IS DISTINCT FROM 'reopened' AND i.before_on IS NOT DISTINCT FROM sa_date(s.consent_at))
       -- db/173: while a claim to be him is held, his stamp does not move.
       AND NOT EXISTS (SELECT 1 FROM pupil_claim x WHERE x.player_id = c.player_id AND x.state = 'recognised' AND pupil_claim_held(x.user_id));
    UPDATE player_born_change_item i SET settled_at = clock_timestamp(), settled_how = 'reopened',
           settled_by = coalesce(c.by_id, '00000000-0000-0000-0000-000000000000')
     WHERE i.player_id = c.player_id AND i.settled_how IS DISTINCT FROM 'reopened'
       AND ((i.what = 'own_stamp_pending' AND EXISTS (SELECT 1 FROM assignment_subject s WHERE s.id = i.thing_id AND s.consent_state = 'granted'))
            -- His seat stands on his own word again: it waits for no one's.
            OR (i.what = 'seat_waits' AND EXISTS (SELECT 1 FROM lift_self_accounts(c.player_id))));
  END IF;
  -- One adult and one child, counted again across 18: older, another boy may be
  -- left the only child in a car he is in; younger, he may be, on a seat a
  -- guardian said yes to. Coming lifts, and one on the road; never an old one.
  IF v_now IS DISTINCT FROM coalesce(v_was <= sa_today(), false) THEN
    PERFORM lift_lone_fallback(x.offer_id) FROM (
      SELECT DISTINCT ls.offer_id FROM lift_seat ls JOIN lift_offer o ON o.id = ls.offer_id
       WHERE ls.player_id = c.player_id AND ls.state = 'confirmed' AND NOT lift_seat_waits(ls)
         AND o.state IN ('open', 'closed') AND o.arrived_at IS NULL AND lift_not_past(o)) x;
  END IF;

  -- One item for each yes that counted by the date before and does not now.
  INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id, before_on)
  SELECT c.id, c.player_id, c.school_id, 'consent_fell', y.id, y.on_day FROM born_yeses(c.player_id) y
   WHERE y.own = coalesce(v_was <= y.on_day, false) AND y.own <> adult_by(c.player_id, y.on_day)
     AND NOT EXISTS (SELECT 1 FROM player_born_change_item i WHERE i.thing_id = y.id AND i.what = 'consent_fell' AND i.settled_at IS NULL);

  -- A leaver's link nobody could date until his date was the office's (db/62).
  IF adult_on(c.player_id) IS NOT NULL AND NOT still_at_school(c.player_id)
     AND EXISTS (SELECT 1 FROM player p JOIN school s ON s.id = p.school_id WHERE p.id = c.player_id AND s.born_confirm_only) THEN
    -- A club's boy was at no school: his birthday ends it, and says so.
    SELECT coalesce(max(m.left_on), '-infinity') INTO v_left
      FROM team_membership m JOIN school s ON s.id = m.school_id AND s.kind = 'school' WHERE m.player_id = c.player_id;
    v_open := ARRAY(SELECT s.id FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id
                     WHERE s.player_id = c.player_id AND a.role = 'guardian' AND s.valid_until IS NULL);
    PERFORM guardian_links_close_on_leaving(c.player_id, v_left);
    -- Listed for the office; and a guardian whose live link this ends is told, as db/190 tells her.
    FOR r IN SELECT s.id, s.valid_until, s.verification_state, a.person_id, a.active, p.full_name, p.school_id AS at_school
               FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id JOIN player p ON p.id = s.player_id
              WHERE s.id = ANY (v_open) AND s.valid_until IS NOT NULL ORDER BY s.id LOOP
      INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id, after_on)
      VALUES (c.id, c.player_id, c.school_id, 'link_moved', r.id, r.valid_until);
      IF r.valid_until <= sa_today() AND r.verification_state = 'verified' AND r.active THEN
        INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public,
                                  subject_kind, subject_id, recipient_id, subject_person_id)
        VALUES (r.at_school, 'school', 'system', 'medium', 'A date of birth was ' || CASE c.how WHEN 'confirmed' THEN 'confirmed' ELSE 'corrected' END,
                'The school office ' || CASE c.how WHEN 'confirmed' THEN 'confirmed' ELSE 'corrected' END || ' the date of birth on ' || r.full_name
                  || '''s record on ' || to_char(sa_date(c.at), 'FMDD Mon') || '. By that date he is 18, and your link to him has ended. If the date is wrong, tell the office.',
                'news.read', false, 'system', c.id, r.person_id, c.player_id)
        RETURNING id INTO g;
        INSERT INTO player_born_notice (notice_id, change_id, player_id, recipient_id, reader) VALUES (g, c.id, c.player_id, r.person_id, 'guardian_ended');
      END IF;
    END LOOP;
  END IF;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The boys corrected from 18 to under 18 before this file, whose correction had
-- no after-step: each one's now. A boy it has written an item for is left, so a
-- second run asks and tells nobody again. How many it ran for.
CREATE OR REPLACE FUNCTION born_reread_earlier() RETURNS integer AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT DISTINCT ON (c.player_id) c.player_id, c.id FROM player_born_change c
            WHERE c.how <> 'confirmed' AND majority_on(c.was) <= sa_date(c.at) AND majority_on(c.became) > sa_date(c.at)
              AND NOT adult_by(c.player_id, sa_today())
              AND NOT EXISTS (SELECT 1 FROM player_born_change_item i WHERE i.player_id = c.player_id
                                 AND i.what IN ('own_stamp_pending', 'seat_waits', 'consent_fell'))
            ORDER BY c.player_id, c.at DESC, c.id LOOP
    PERFORM born_reread(r.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION player_born_reread() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'player_born_change' THEN
    PERFORM born_reread(NEW.id);
  ELSIF OLD.born IS NOT NULL AND NEW.born IS DISTINCT FROM OLD.born THEN
    PERFORM born_reread((SELECT c.id FROM player_born_change c WHERE c.player_id = NEW.id AND c.how <> 'confirmed'
                          ORDER BY c.at DESC, c.id LIMIT 1));
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
-- By name after db/190's: ..._followed, then ..._reread.
DROP TRIGGER IF EXISTS player_born_changes_reread ON player;
CREATE TRIGGER player_born_changes_reread AFTER UPDATE OF born ON player FOR EACH ROW EXECUTE FUNCTION player_born_reread();
DROP TRIGGER IF EXISTS player_born_confirm_reread ON player_born_change;
CREATE TRIGGER player_born_confirm_reread AFTER INSERT ON player_born_change
  FOR EACH ROW WHEN (NEW.how = 'confirmed') EXECUTE FUNCTION player_born_reread();
DROP TRIGGER IF EXISTS public_data_changed ON player_born_change;
CREATE TRIGGER public_data_changed AFTER INSERT ON player_born_change
  FOR EACH ROW WHEN (NEW.how = 'confirmed') EXECUTE FUNCTION public_data_notify('player', 'player_id');

-- Moot: a later change, or the thing itself no longer waits.
CREATE OR REPLACE FUNCTION born_item_superseded(p_item uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM player_born_change_item i
      JOIN player_born_change c ON c.id = i.change_id
      JOIN player_born_change w ON w.player_id = i.player_id AND w.how <> 'confirmed' AND w.at > c.at
     WHERE i.id = p_item AND i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'link_waits_confirm', 'limits_held'))
   OR EXISTS (SELECT 1 FROM player_born_change_item i WHERE i.id = p_item AND (
        (i.what = 'seat_waits' AND NOT EXISTS (SELECT 1 FROM lift_seat s WHERE s.id = i.thing_id AND lift_seat_waits(s)))
        -- A yes that fell stays listed through a later change, until it ends or counts again.
        OR (i.what = 'consent_fell' AND NOT EXISTS (SELECT 1 FROM born_yeses(i.player_id) y
                                                    WHERE y.id = i.thing_id AND y.own <> adult_by(i.player_id, y.on_day)))
        OR (i.what = 'own_stamp_pending' AND NOT EXISTS (SELECT 1 FROM assignment_subject s WHERE s.id = i.thing_id AND s.consent_state = 'pending'))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/190's list, with two columns more: which consent, and the meeting time.
DROP FUNCTION IF EXISTS born_followups(uuid, uuid);
CREATE FUNCTION born_followups(p_school uuid, p_player uuid DEFAULT NULL)
RETURNS TABLE (item_id uuid, player_id uuid, full_name text, team_code text, what text, thing_id uuid,
               before_on date, after_on date, guardian_name text, fixture text, fixture_on date, fixture_side text,
               was date, became date, changed_at timestamptz, consent text, meet_at timestamptz) AS $$
  SELECT i.id, p.id, p.full_name, p.team_code, i.what, i.thing_id, i.before_on, i.after_on,
         CASE WHEN i.what = 'seat_waits' THEN (SELECT string_agg(gu.name, ', ' ORDER BY gu.name) FROM app_user gu
                                                WHERE gu.id IN (SELECT lift_guardians_of(p.id))) ELSE u.name END,
         CASE WHEN m.id IS NOT NULL THEN coalesce(nullif(btrim(m.opponent), ''), 'a fixture') END,
         sa_date(m.starts_at), m.team_code, c.was, c.became, c.at,
         CASE WHEN i.what = 'consent_fell' THEN CASE
              WHEN EXISTS (SELECT 1 FROM public_name_consent x WHERE x.id = i.thing_id) THEN 'public_name'
              WHEN EXISTS (SELECT 1 FROM health_monitoring_consent x WHERE x.id = i.thing_id) THEN 'health'
              WHEN EXISTS (SELECT 1 FROM passport_consent x WHERE x.id = i.thing_id) THEN 'passport'
              ELSE 'scouting' END END,
         o.meet_at
    FROM player_born_change_item i
    JOIN player_born_change c ON c.id = i.change_id
    JOIN player p ON p.id = i.player_id
    LEFT JOIN assignment_subject g ON g.id = i.thing_id AND i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'link_waits_confirm')
    LEFT JOIN role_assignment a ON a.id = g.assignment_id
    LEFT JOIN app_user u ON u.id = a.person_id
    LEFT JOIN lift_seat ls ON ls.id = i.thing_id AND i.what = 'seat_waits'
    LEFT JOIN lift_offer o ON o.id = ls.offer_id
    LEFT JOIN match m ON m.id = CASE WHEN i.what IN ('sheet_withdrawn', 'played_over_age') THEN i.thing_id ELSE ls.match_id END
   WHERE coalesce(player_born_office(p_school), false)
     AND p.school_id = p_school AND i.school_id = p_school AND (p_player IS NULL OR p.id = p_player)
     AND i.settled_at IS NULL AND NOT born_item_superseded(i.id)
   ORDER BY CASE WHEN o.meet_at <= now() + interval '24 hours' THEN 0
                 WHEN i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'link_waits_confirm') THEN 1 ELSE 2 END,
            coalesce(i.before_on, sa_date(o.meet_at), sa_date(m.starts_at)), p.full_name, i.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · The doors, one reading each; everything else as it was ─────
DO $doors$
DECLARE r record; v text; v_fn text := ''; n integer;
BEGIN
  FOR r IN SELECT t.* FROM (VALUES
    (1, 'lift_acting_for(uuid)', 'v_born IS NOT NULL AND majority_on(v_born) <= sa_today()', 'adult_by(p_player, sa_today())', 1),
    (2, 'lift_seat_status(lift_seat)', 'WHEN NOT lift_seat_consent_live(s) THEN',
        'WHEN s.consent_by = ''self'' AND s.boarded_at IS NULL AND NOT lift_seat_consent_live(s) AND NOT lift_seat_waits(s) THEN ''void'' WHEN NOT lift_seat_consent_live(s) THEN', 1),
    (3, 'lift_seat_accept(uuid[])', 'WHERE ls.offer_id = o.id AND ls.state = ''confirmed'' AND lift_is_minor(ls.player_id)',
        'WHERE ls.offer_id = o.id AND ls.state = ''confirmed'' AND lift_is_minor(ls.player_id) AND NOT lift_seat_waits(ls)', 1),
    (4, 'lift_seat_reconfirm(uuid)', 'SELECT * INTO s FROM lift_seat WHERE id = p_seat FOR UPDATE;',
        'IF EXISTS (SELECT 1 FROM lift_seat x WHERE x.id = p_seat AND lift_seat_waits(x)) THEN RETURN QUERY SELECT y.ok, y.reason FROM lift_seat_guardian_yes(p_seat) y; RETURN; END IF; SELECT * INTO s FROM lift_seat WHERE id = p_seat FOR UPDATE;', 1),
    (5, 'lift_mark(uuid,text)', 'UPDATE lift_offer SET departed_at = now(), state = ''closed'' WHERE id = o.id;',
        -- Once it has left: a boy then alone in the car keeps his seat, and both sides are told to ring.
        'UPDATE lift_offer SET departed_at = now(), state = ''closed'' WHERE id = o.id; PERFORM lift_seats_lapse(o.id);', 1),
    (6, 'lift_missed_watch()', 'FOR s IN SELECT ls.id, ls.player_id, o.id AS offer_id, o.driver_id',
        'PERFORM lift_seats_lapse(NULL); FOR s IN SELECT ls.id, ls.player_id, o.id AS offer_id, o.driver_id', 1),
    (7, 'consent_giver_live(uuid,uuid,timestamptz)', 'p.born IS NOT NULL AND majority_on(p.born) <= sa_date(p_given_at)', 'adult_by(p.id, sa_date(p_given_at))', 2),
    (8, 'passport_consent_writer_ok(uuid)', '(p.born IS NULL OR majority_on(p.born) > sa_today())', 'NOT adult_by(p.id, sa_today())', 1),
    (9, 'passport_consent_writer_ok(uuid)', 'p.born IS NOT NULL AND majority_on(p.born) <= sa_today()', 'adult_by(p.id, sa_today())', 1),
    (10, 'scouting_consent_set(uuid,boolean)', 'NOT p_granted OR p.born IS NULL OR majority_on(p.born) > sa_today()', 'NOT p_granted OR NOT adult_by(p.id, sa_today())', 1),
    (11, 'scouting_consent_set(uuid,boolean)', '(p.born IS NULL OR majority_on(p.born) > sa_today())', 'NOT adult_by(p.id, sa_today())', 1),
    (12, 'scouting_consent_set(uuid,boolean)', 'p.born IS NOT NULL AND majority_on(p.born) <= sa_today()', 'adult_by(p.id, sa_today())', 2),
    (13, 'public_name_consent_set(uuid,boolean,text,uuid,text,date,text)', 'v_born IS NOT NULL AND majority_on(v_born) <= v_today', 'adult_by(p_player, v_today)', 2),
    (14, 'public_name_consent_set(uuid,boolean,text,uuid,text,date,text)', '(v_born IS NULL OR majority_on(v_born) > v_today)', 'NOT adult_by(p_player, v_today)', 1),
    -- A yes since withdrawn is a no, and a no stands.
    (15, 'public_name_facts(uuid,text,date,text)', '(p.born IS NULL OR c.given_on < majority_on(p.born)',
         '(NOT adult_by(p.id, c.given_on) OR (c.end_reason = ''withdrawn'' AND still_at_school(p.id))', 2),
    (16, 'public_name_facts(uuid,text,date,text)', 'majority_on(p.born) <= c.given_on', 'adult_by(p.id, c.given_on)', 4),
    (17, 'public_name_facts(uuid,text,date,text)', '(p.born + interval ''12 years'')::date <= c.given_on)',
         '(p.born + interval ''12 years'')::date <= c.given_on) OR (c.end_reason = ''withdrawn'' AND (p.born + interval ''12 years'')::date <= c.ended_on)', 2),
    (18, 'health_monitoring_consent_set(uuid,boolean,text,uuid,text,date)', 'v_born IS NOT NULL AND majority_on(v_born) <= v_today', 'adult_by(p_player, v_today)', 1),
    -- Her yes from before the correction is given again, not "already given".
    (19, 'health_monitoring_consent_set(uuid,boolean,text,uuid,text,date)', 'IF FOUND AND v_open.version = p_version THEN',
         'IF FOUND AND v_open.version = p_version AND NOT coalesce(v_open.recorded_at <= health_own_set_aside(p_player), false) THEN', 1),
    (20, 'health_monitoring_consent_set(uuid,boolean,text,uuid,text,date)', 'RETURN QUERY SELECT true, NULL::text;',
         'IF p_yes AND v_by = ''guardian'' THEN PERFORM health_yes_told(p_player); END IF; RETURN QUERY SELECT true, NULL::text;', 1),
    (21, 'my_health_consents()', 'p.born IS NOT NULL AND majority_on(p.born) <= sa_today()', 'adult_by(p.id, sa_today())', 4),
    (22, 'my_health_consents()', 'majority_on(p.born) > sa_today()', 'NOT adult_by(p.id, sa_today())', 1),
    (23, 'pupil_signin_state(uuid)', 'p.born IS NOT NULL AND majority_on(p.born) <= sa_today()', 'adult_by(p.id, sa_today())', 1),
    (24, 'pupil_signin_consent_set(uuid,boolean)', 'v_born IS NOT NULL AND majority_on(v_born) <= sa_today()', 'adult_by(p_player, sa_today())', 1),
    (25, 'pupil_signin_office_set(uuid,boolean,text,date)', 'v_born IS NOT NULL AND majority_on(v_born) <= sa_today()', 'adult_by(p_player, sa_today())', 1),
    (26, 'guardian_link_establish(uuid,uuid,text)', 'majority_on(v_born) <= sa_today()', 'adult_by(p_player, sa_today())', 1),
    (27, 'guardian_link_establish(uuid,uuid,text)', 'majority_on(v_born)', 'adult_on(p_player)', 1),
    (28, 'role_request_grant_as(uuid,uuid,text,uuid,text)', 'majority_on(v_born) <= sa_today()', 'adult_by(v_player, sa_today())', 1),
    (29, 'role_request_grant_as(uuid,uuid,text,uuid,text)', 'majority_on(v_born)', 'adult_on(v_player)', 1),
    (30, 'guardian_links_close_on_leaving(uuid,date)', 'majority_on(p.born)', 'adult_on(p.id)', 2),
    (31, 'guardian_links_close_on_leaving(uuid,date)', 'AND s.player_id = p_player', 'AND s.player_id = p_player AND (p.born IS NULL OR adult_on(p.id) IS NOT NULL)', 1),
    (32, 'player_leave(uuid,date,text,uuid,text,boolean,boolean)', 'majority_on(p.born) <= v_today', 'adult_by(p.id, v_today)', 2),
    (33, 'player_leave(uuid,date,text,uuid,text,boolean,boolean)', 'majority_on(p.born) <= p_left_on', 'adult_by(p.id, p_left_on)', 1),
    (34, 'player_leave_preview(uuid)', 'majority_on(p.born) <= v_today', 'adult_by(p.id, v_today)', 1),
    (35, 'player_leave_preview(uuid)', 'majority_on(p.born) > v_today', 'NOT adult_by(p.id, v_today)', 1),
    -- A child's own seat that waits: its news goes to his guardians.
    (36, 'lift_notify_family(uuid,uuid,text,text)', 'FOR r IN SELECT lift_self_accounts(p_player) LOOP',
         'FOR r IN SELECT x FROM lift_self_accounts(p_player) x UNION SELECT y FROM lift_guardians_of(p_player) y WHERE lift_is_minor(p_player) LOOP', 1),
    -- A seat that waits is no second child, and is not the one left either.
    (40, 'lift_lone_fallback(uuid)', 'WHERE ls.offer_id = p_offer AND ls.state = ''confirmed'' AND lift_is_minor(ls.player_id)',
         'WHERE ls.offer_id = p_offer AND ls.state = ''confirmed'' AND lift_is_minor(ls.player_id) AND NOT lift_seat_waits(ls)', 2),
    -- The preview names a link that had no end until this date, as one that ends.
    (39, 'player_born_correct_preview(uuid,date)', 'AND i.before_on > sa_today())', 'AND (i.before_on IS NULL OR i.before_on > sa_today()))', 1),
    -- A sign-in linked to a pupil's account, and whose account is a child's.
    (37, 'auth_identity_pupil_consent()', 'p.born IS NOT NULL AND majority_on(p.born) <= sa_today()', 'adult_by(p.id, sa_today())', 1),
    (38, 'pupil_signin_child_account(uuid)', 'p.born IS NULL OR majority_on(p.born) > sa_today()', 'NOT adult_by(p.id, sa_today())', 1)
    ) t(k, fn, was, now, times) JOIN pg_temp._v206_bodies b ON b.fn = t.fn
    -- Pasted before: its body is this file's already.
    WHERE pg_temp._v206_fold(t.fn) IS DISTINCT FROM b.mine ORDER BY t.k
  LOOP
    v := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v) - length(replace(v, r.was, ''))) / length(r.was);
    IF n <> r.times THEN RAISE EXCEPTION 'db/206: % holds "%" % times, not %', r.fn, r.was, n, r.times; END IF;
    EXECUTE replace(v, r.was, r.now);
  END LOOP;
END $doors$;

-- ── 6 · Who may call what, and what this file promised ─────────────
DO $grants$
DECLARE f text; r text; v_app boolean;
BEGIN
  FOREACH f IN ARRAY ARRAY['adult_by(uuid,date)', 'lift_is_minor(uuid)', 'lift_seat_waits(lift_seat)', 'lift_seat_void(uuid)', 'lift_not_past(lift_offer)', 'lift_self_settle(uuid)',
      'lift_seats_lapse(uuid)', 'lift_seat_guardian_yes(uuid)', 'health_own_set_aside(uuid)', 'health_consent_governing(uuid)', 'health_consent_live(uuid)',
      'health_yes_told(uuid)', 'born_yeses(uuid)', 'born_adult_before(uuid)', 'born_reread(uuid)', 'born_reread_earlier()', 'player_born_reread()', 'born_item_superseded(uuid)', 'born_followups(uuid,uuid)'] LOOP
    v_app := f IN ('lift_seat_guardian_yes(uuid)', 'born_followups(uuid,uuid)');
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    IF v_app THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    IF has_function_privilege('public', f, 'EXECUTE') OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> v_app
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f::regprocedure AND p.prosecdef
                         AND array_to_string(p.proconfig, ',') = 'search_path=pg_catalog, public, pg_temp') THEN
      RAISE EXCEPTION 'db/206: % is not a definer with its path pinned and granted as this file grants it', f;
    END IF;
  END LOOP;
END $grants$;

DO $check$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v206_bodies LOOP
    IF pg_temp._v206_fold(r.fn) IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/206: % is not this file''s body after the paste (%)', r.fn, pg_temp._v206_fold(r.fn);
    END IF;
  END LOOP;
  IF NOT ('player_born_changes_followed' < 'player_born_changes_reread' COLLATE "C") OR (SELECT count(*) FROM pg_trigger
        WHERE tgname IN ('player_born_changes_reread', 'player_born_confirm_reread') AND tgenabled = 'O') <> 2 THEN
    RAISE EXCEPTION 'db/206: the steps after a change are missing';
  END IF;
END $check$;

-- ── 7 · The boys corrected before this file ────────────────────────
DO $earlier$
BEGIN
  RAISE NOTICE 'db/206: the step after a correction ran for % boy(s) corrected to under 18 earlier', born_reread_earlier();
END $earlier$;

DROP TABLE pg_temp._v206_bodies;
RESET lock_timeout;
