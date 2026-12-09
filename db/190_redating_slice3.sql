-- ══════════════════════════════════════════════════════════════════
--  190 · Re-dating a boy, slice 3: who is told, the office's preview,
--        and bowling limits held until the office says
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/REDATING.md §5 (slice 3), status decided: Kameel
-- answered its §9 on 2 Dec 2026 ("All as recommended") and the questions
-- slice 2 left on 4 Dec 2026 ("Slice 3, with the notices": limits_held is
-- built here). Each rule below rests on an answer §8 names:
--   * redating-calls Q10 (every correction: each guardian and the boy get a
--     plain notice, with no date in it): §5.2's rows, written in the same
--     transaction as the change.
--   * §5.2 (a guardian whose link the correction ended is told through a
--     door of its own, as db/109's ending notice is): notification_born_change.
--   * §9 Q5 (taken off a coming sheet at once, the coach and team manager
--     told): the side's notice, and born_sheet_taken_off() for the sheet.
--   * §9 Q3 (re-dated older across a bowling band, the tighter limit holds
--     until the office taps "His limits follow the corrected date"): the
--     limits_held item and bowling_directive_for().
--   * §5.1 (the preview, the office's alone; the duty screen's words,
--     redteam-175-176 5): player_born_correct_preview(), duty_signin_closed().
-- Every name in this file's comments is invented (the design's Rohan Pillay).
-- Safe to run twice.
--
-- ── WHAT MOVES ─────────────────────────────────────────────────────
--   + player_born_notice  one row per notice a change of a recorded date
--       wrote: the notice, the change, the boy, the person it is addressed
--       to (none for a side's notice) and which reader it is for: guardian
--       (a live link at the moment of the change), guardian_ended (her link
--       ended by the change itself), boy (each of his own accounts), side
--       (the fixture's side, behind player.roster.read: its coaching staff).
--       RLS on, no policy, no privilege; it goes with the boy.
--   + born_notice_is_mine(notice) and the PERMISSIVE SELECT policy
--       notification_born_change: a system notice a change wrote, addressed
--       to the reader. So the boy reads his while his own page is closed
--       (db/169's restrictive cut lets a system notice addressed to him
--       through) and a mother reads hers after the link it ended. The
--       RESTRICTIVE cuts stand over it: db/175's terms gate holds a notice
--       about him from a guardian who has not agreed the terms (each notice
--       names him as its subject_person_id), and db/50's pad cut.
--   + born_change_followthrough(change)  slice 3's step, after db/188's, for
--       every change of a recorded date, by every writer, in the same
--       transaction. (1) limits_held (§9 Q3): when the corrected date gives
--       looser pace limits than the date they were read by (the date before
--       it, or the date an open limits_held item already holds), one item
--       holds them, before_on the date of birth whose limits hold, after_on
--       the corrected one, thing_id the boy. (2) The notices, kind system,
--       urgency medium (a pupil's quiet hours hold them, D21), naming no date
--       of birth, no reason and nobody at the office:
--         each guardian, live and verified after the after-step:
--           "The school office corrected the date of birth on {name}'s record
--           on {day}. If the date on his record is wrong, tell the office."
--         a guardian whose link the change ended (a link_moved item ending
--         today or before): the same first sentence, then "By the corrected
--           date he is 18, and your link to him has ended. If the date is
--           wrong, tell the office."
--         each of his own accounts: "The school office corrected the date of
--           birth on your record on {day}. If the date on your record is
--           wrong, tell the office." and, when the change closed his own
--           sign-in, "Your sign-in waits for a parent's yes. Ask a parent, or
--           the school office."
--         the side of each fixture whose sheet lost him (sheet_withdrawn),
--           behind player.roster.read: "{name} was taken off the team sheet
--           for {opponent} on {day}. Pick again." Never that a date changed.
--       Owner-only.
--   + player_born_changes_followed()  the trigger that runs it: AFTER UPDATE
--       OF born on player, named so it fires after db/173's
--       player_born_changes_are_recorded (Postgres fires a table's triggers
--       for one event in name order), which has written the change and run
--       db/188's after-step.
--   ~ born_item_superseded(item) (db/188), replaced whole, guarded: a later
--       change of his date makes a limits_held item moot too (each change
--       works his limits out afresh).
--   ~ bowling_directive_for(player) (db/08), replaced whole, guarded: the
--       band its limits read is the held one while a limits_held item is
--       open (born_limits_band()), otherwise age_band(born) as before. Still
--       an invoker; its search path now pinned. Tighter limits, for a boy
--       re-dated younger, apply at once: nothing holds them.
--   + born_limits(school, born), born_limits_held(player)  the limits a date
--       gives today, and the date an open limits_held item holds. Owner-only.
--   + born_limits_band(player)  the held band, for bowling_directive_for():
--       answered only where the directive is read for a reason (a reader of
--       his load, player.workload.read; a trigger such as the breach watch;
--       the owner), NULL otherwise. The application's, by name.
--   + player_born_correct_preview(player, born)  the office's preview
--       (§5.1): the correction made and every step after it, inside a
--       savepoint that is always rolled back, so the preview is what the
--       save does. Answers jsonb: ok and reason (the door's own refusals,
--       not_permitted and own_child first), seenAsked, linksEnd (the guardians
--       whose link it ends, by name), linksSooner, linksWait, sheetsOff,
--       playedOver, limitsHeld, signinCloses, signinOpens, guardiansTold,
--       boyTold, sidesTold. Nothing it does outlives the call.
--   + born_corrected_on(player)  the day of his latest corrected date, to a
--       guardian of his with a live verified link who has agreed the terms,
--       or to his own account; NULL to anyone else. With NULL, the caller's
--       own boy. The Family and Me sentence (§5.1).
--   + born_sheet_taken_off(match)  the boys a correction took off a coming
--       fixture's sheet who are still off it, to a reader of his school's
--       roster for that side (player.roster.read). The coach's sheet: "Rohan
--       Pillay was taken off this sheet. Pick again." No reason, no date.
--   + duty_signin_closed(duty)  "His own sign-in is closed" on the duty
--       screen: a fixture duty held by a pupil's account whose own sign-in is
--       closed, answered to whoever links and suspends duties at that school
--       (user.role.assign), false to anyone else.
--
-- ── WHAT IS NOT HERE ───────────────────────────────────────────────
--   * A lift's driver ("A seat was withdrawn") and a guardian's "Say yes to
--     keep it": §5.2 writes them only when a seat goes or waits, which is
--     slice 4's seat_waits. Nothing in slices 2 and 3 moves a seat.
--   * The boy's "Your parent has said yes to health monitoring": written by
--     slice 4's health door, which takes that yes.
--   * The consent items and doors on adult_on(): slice 4. The audit log's
--     names and the access-request pack: slice 5.
--
-- ── ON A LIVE DATABASE ─────────────────────────────────────────────
-- No row of any existing table is changed by the paste. One empty table, one
-- policy, one trigger. bowling_directive_for() answers exactly as before
-- until a correction writes a limits_held item: none exists before this file
-- (db/188 writes none). Paste after db/188 (and after db/189 if it has
-- merged; this file does not depend on it), before the API built with it.
--
-- Every function: search_path pinned, REVOKE ALL FROM PUBLIC; the doors
-- GRANT EXECUTE to scrbrd_app by name; nothing to anon, authenticated or
-- service_role (db/157). No BEGIN or COMMIT: paste as one transaction. Its
-- proof is db/99 §166.


-- ── 0a · Ten seconds for a lock, or nothing (db/168's pattern) ──────
SET lock_timeout = '10s';


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL
     OR NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p
                                        WHERE p.oid = 'app_can(text,uuid,text,uuid,uuid)'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/190: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF to_regclass('player_born_change_item') IS NULL OR to_regprocedure('born_after_change(uuid)') IS NULL
     OR to_regprocedure('player_born_correct(uuid,date,text,text)') IS NULL OR to_regprocedure('born_item_superseded(uuid)') IS NULL
     OR to_regprocedure('player_born_office(uuid)') IS NULL OR to_regprocedure('player_born_own_child(uuid)') IS NULL
     OR to_regprocedure('pupil_signin_in_force(uuid)') IS NULL OR to_regprocedure('pupil_signin_open(uuid)') IS NULL
     OR to_regprocedure('pupil_signin_is_pupils(uuid)') IS NULL OR to_regprocedure('pupil_signin_my_link(uuid)') IS NULL
     OR to_regprocedure('player_own_accounts(uuid)') IS NULL OR to_regprocedure('bowling_directive_for(uuid)') IS NULL
     OR to_regclass('bowling_directive') IS NULL OR to_regclass('bowling_ceiling_open') IS NULL
     OR to_regprocedure('age_band(date,date)') IS NULL OR to_regprocedure('majority_on(date)') IS NULL
     OR to_regprocedure('sa_today()') IS NULL OR to_regprocedure('sa_date(timestamptz)') IS NULL
     OR to_regprocedure('app_pad_scoped()') IS NULL OR to_regclass('notification') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'player'::regclass AND tgname = 'player_born_changes_are_recorded') THEN
    RAISE EXCEPTION 'db/190: db/188 (re-dating slice 2), db/173, db/169, db/112 or db/94 is missing; apply them first';
  END IF;
END $guard$;

-- Each body this file replaces whole is the one the file before it left,
-- or this file's own (a second paste). The folded md5, as db/188 folds.
CREATE OR REPLACE FUNCTION pg_temp._v190_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;
DROP TABLE IF EXISTS pg_temp._v190_bodies;
CREATE TEMP TABLE _v190_bodies (fn text PRIMARY KEY, was text, mine text, file text);
INSERT INTO _v190_bodies VALUES
  ('born_item_superseded(uuid)',  'e5a11d28e9d16f2f9b3e294383bae359', '1e8cdf079526324da0f9074f3121241a', 'db/188'),
  ('bowling_directive_for(uuid)', '1733b44aeb1222525225ca2c83957b1e', 'f4c64d3f5f3ae452a251735798fca1f7',  'db/08');
DO $bodies$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM _v190_bodies LOOP
    v := pg_temp._v190_fold(r.fn);
    IF v IS NULL OR v NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/190: % is neither %''s nor this file''s (md5 % of its folded body); look before replacing it',
        r.fn, r.file, v;
    END IF;
  END LOOP;
END $bodies$;


-- ── 1 · The notices a change wrote (§5.2) ──────────────────────────
CREATE TABLE IF NOT EXISTS player_born_notice (
  notice_id    uuid PRIMARY KEY REFERENCES notification(id) ON DELETE CASCADE,
  change_id    uuid NOT NULL REFERENCES player_born_change(id) ON DELETE CASCADE,
  -- It goes with the boy (§7).
  player_id    uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  -- The person it is addressed to; none for a side's notice.
  recipient_id uuid REFERENCES app_user(id) ON DELETE CASCADE,
  reader       text NOT NULL CONSTRAINT player_born_notice_reader
               CHECK (reader IN ('guardian', 'guardian_ended', 'boy', 'side')),
  -- The fixture whose sheet lost him, for a side's notice.
  match_id     uuid,
  CONSTRAINT player_born_notice_addressed CHECK ((reader = 'side') = (recipient_id IS NULL)),
  CONSTRAINT player_born_notice_fixture CHECK ((reader = 'side') = (match_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS player_born_notice_change ON player_born_notice (change_id);
CREATE INDEX IF NOT EXISTS player_born_notice_recipient ON player_born_notice (recipient_id) WHERE recipient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS player_born_notice_player ON player_born_notice (player_id);
ALTER TABLE player_born_notice ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON player_born_notice FROM PUBLIC;
REVOKE ALL ON player_born_notice FROM scrbrd_app;

-- A notice a change wrote, addressed to the reader. The policy below adds the
-- rest; a definer, because the reader may not read the table.
CREATE OR REPLACE FUNCTION born_notice_is_mine(p_notice uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM player_born_notice n WHERE n.notice_id = p_notice AND n.recipient_id = app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_notice_is_mine(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_notice_is_mine(uuid) TO scrbrd_app;

DO $door$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification'
                    AND policyname = 'notification_born_change') THEN
    -- Hers after the link it ended; his while his own page is closed.
    CREATE POLICY notification_born_change ON notification
      FOR SELECT USING (
        kind = 'system' AND recipient_id = app_user_id() AND born_notice_is_mine(id)
      );
  END IF;
END $door$;


-- ── 2 · Bowling limits, and the band a held item reads (§9 Q3) ─────
-- The pace limits the directive gives a date of birth today: bowling_
-- directive_for()'s own reading (the school's Open ceiling over the Open
-- band), for a date rather than a boy. NULL: no limit.
CREATE OR REPLACE FUNCTION born_limits(p_school uuid, p_born date, OUT spell integer, OUT day integer) AS $$
  SELECT coalesce(c.max_overs_per_spell, d.max_overs_per_spell)::int, coalesce(c.max_overs_per_day, d.max_overs_per_day)::int
    FROM (SELECT age_band(p_born) AS band) b
    LEFT JOIN bowling_directive d ON d.age_band = b.band
    LEFT JOIN bowling_ceiling_open c ON c.school_id = p_school AND b.band = 'open'
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_limits(uuid, date) FROM PUBLIC;

-- The date of birth whose limits hold for him: his open limits_held item's,
-- of his latest change (an older one is moot, born_item_superseded()). NULL:
-- none held; his limits follow the date on record.
CREATE OR REPLACE FUNCTION born_limits_held(p_player uuid) RETURNS date AS $$
  SELECT i.before_on FROM player_born_change_item i
   WHERE i.player_id = p_player AND i.what = 'limits_held' AND i.settled_at IS NULL
     AND NOT born_item_superseded(i.id)
   ORDER BY i.at DESC, i.id LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_limits_held(uuid) FROM PUBLIC;

-- The held band, for bowling_directive_for(), which runs as its caller. Only
-- where the directive is read for a reason: a reader of his load (the
-- coach's bowling reads), a trigger (db/113's breach watch, under a scorer's
-- session), or the owner. Anyone else is answered NULL and reads the band
-- his date gives, which is what he could read before.
CREATE OR REPLACE FUNCTION born_limits_band(p_player uuid) RETURNS text AS $$
DECLARE v_held date; v_school uuid; v_team text;
BEGIN
  v_held := born_limits_held(p_player);
  IF v_held IS NULL THEN RETURN NULL; END IF;
  IF app_user_id() IS NOT NULL AND pg_trigger_depth() = 0 THEN
    SELECT p.school_id, p.team_code INTO v_school, v_team FROM player p WHERE p.id = p_player;
    IF NOT coalesce(app_can('player.workload.read', v_school, v_team, p_player,
                            '00000000-0000-0000-0000-000000000000'::uuid), false) THEN
      RETURN NULL;
    END IF;
  END IF;
  RETURN age_band(v_held);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_limits_band(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_limits_band(uuid) TO scrbrd_app;

-- db/08's directive, the band read through the hold. Everything else as it
-- was: the pace test, the directive, the school's Open ceiling.
CREATE OR REPLACE FUNCTION bowling_directive_for(p_player uuid)
RETURNS TABLE (age_band text, pace boolean, max_overs_per_spell smallint, max_overs_per_day smallint) AS $$
  SELECT b.band AS age_band,
         (p.bowling_style IS NULL OR p.bowling_style IN ('F','M')) AS pace,
         CASE WHEN (p.bowling_style IS NULL OR p.bowling_style IN ('F','M'))
              THEN coalesce(c.max_overs_per_spell, d.max_overs_per_spell) END,
         CASE WHEN (p.bowling_style IS NULL OR p.bowling_style IN ('F','M'))
              THEN coalesce(c.max_overs_per_day, d.max_overs_per_day) END
    FROM player p
    -- db/190 (§9 Q3): a band a correction loosened holds until the office says.
    CROSS JOIN LATERAL (SELECT coalesce(born_limits_band(p.id), age_band(p.born)) AS band) b
    LEFT JOIN bowling_directive d ON d.age_band = b.band
    -- Only ever joins for the Open band, and only ever exists for a school
    -- (the trigger above refuses any other kind), so a club's Open bowler
    -- falls through to d's unrestricted row exactly as before.
    LEFT JOIN bowling_ceiling_open c ON c.school_id = p.school_id AND b.band = 'open'
   WHERE p.id = p_player;
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION bowling_directive_for(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bowling_directive_for(uuid) TO scrbrd_app;

-- db/188's, with limits_held among the kinds a later change makes moot.
CREATE OR REPLACE FUNCTION born_item_superseded(p_item uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM player_born_change_item i
      JOIN player_born_change c ON c.id = i.change_id
      JOIN player_born_change w ON w.player_id = i.player_id AND w.how <> 'confirmed' AND w.at > c.at
     WHERE i.id = p_item AND i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'limits_held'))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_item_superseded(uuid) FROM PUBLIC;


-- ── 3 · Slice 3's step, after db/188's (§5.2, §9 Q3) ───────────────
CREATE OR REPLACE FUNCTION born_change_followthrough(p_change uuid) RETURNS integer AS $$
DECLARE
  c player_born_change%ROWTYPE; p record; g record; u uuid; m record;
  v_held date; h record; nw record; v_day text; v_first text; v_body text; v_notice uuid; v_closed boolean; n integer := 0;
BEGIN
  SELECT * INTO c FROM player_born_change x WHERE x.id = p_change;
  IF NOT FOUND OR c.was IS NULL OR c.became IS NULL OR c.how = 'confirmed' OR c.was = c.became THEN RETURN 0; END IF;
  SELECT x.id, x.full_name, x.school_id INTO p FROM player x WHERE x.id = c.player_id;
  IF NOT FOUND THEN RETURN 0; END IF;

  -- (1) His bowling limits (§9 Q3): read by the date they were read by
  -- before this change (an open hold of the change just before it, or the
  -- date before it); looser by the corrected date, they hold.
  SELECT i.before_on INTO v_held
    FROM player_born_change_item i JOIN player_born_change c0 ON c0.id = i.change_id
   WHERE i.player_id = c.player_id AND i.what = 'limits_held' AND i.settled_at IS NULL AND c0.at < c.at
     AND NOT EXISTS (SELECT 1 FROM player_born_change w
                      WHERE w.player_id = c.player_id AND w.how <> 'confirmed' AND w.at > c0.at AND w.at < c.at)
   ORDER BY i.at DESC, i.id LIMIT 1;
  v_held := coalesce(v_held, c.was);
  SELECT * INTO h FROM born_limits(p.school_id, v_held);
  SELECT * INTO nw FROM born_limits(p.school_id, c.became);
  IF coalesce(nw.spell, 32767) > coalesce(h.spell, 32767) OR coalesce(nw.day, 32767) > coalesce(h.day, 32767) THEN
    INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id, before_on, after_on)
    VALUES (c.id, c.player_id, c.school_id, 'limits_held', c.player_id, v_held, c.became);
    n := n + 1;
  END IF;

  -- (2) The notices. No date of birth, no reason, nobody at the office.
  v_day := to_char(sa_date(c.at), 'FMDD Mon');
  v_first := 'The school office corrected the date of birth on ' || p.full_name || '''s record on ' || v_day || '.';

  -- Each guardian with a live verified link after db/188's step, and each
  -- whose link this change itself ended (a link_moved item ending today or
  -- before). One notice a guardian; a live link wins over an ended one.
  FOR g IN
    SELECT DISTINCT ON (a.person_id) a.person_id, (i.id IS NOT NULL) AS ended
      FROM assignment_subject s
      JOIN role_assignment a ON a.id = s.assignment_id
      LEFT JOIN player_born_change_item i
        ON i.change_id = c.id AND i.thing_id = s.id AND i.what = 'link_moved' AND i.after_on <= sa_today()
     WHERE s.player_id = c.player_id AND a.role = 'guardian' AND a.active
       AND (a.valid_until IS NULL OR a.valid_until > sa_today())
       AND s.relationship IS DISTINCT FROM 'self' AND s.relationship IS DISTINCT FROM 'enquiry'
       AND s.verification_state = 'verified'
       AND (i.id IS NOT NULL OR (s.valid_from <= sa_today() AND (s.valid_until IS NULL OR s.valid_until > sa_today())))
     ORDER BY a.person_id, (i.id IS NOT NULL), s.id
  LOOP
    v_body := v_first || CASE WHEN g.ended
                              THEN ' By the corrected date he is 18, and your link to him has ended. If the date is wrong, tell the office.'
                              ELSE ' If the date on his record is wrong, tell the office.' END;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    VALUES (p.school_id, NULL, 'school', 'system', 'medium', 'A date of birth was corrected', v_body,
            'news.read', false, 'system', c.id, g.person_id, c.player_id)
    RETURNING id INTO v_notice;
    INSERT INTO player_born_notice (notice_id, change_id, player_id, recipient_id, reader)
    VALUES (v_notice, c.id, c.player_id, g.person_id, CASE WHEN g.ended THEN 'guardian_ended' ELSE 'guardian' END);
    n := n + 1;
  END LOOP;

  -- The boy, on each of his own accounts. His sign-in closed by this change:
  -- not in force now, and the date before it made him 18.
  v_closed := NOT pupil_signin_in_force(c.player_id) AND majority_on(c.was) <= sa_today();
  v_body := 'The school office corrected the date of birth on your record on ' || v_day
            || '. If the date on your record is wrong, tell the office.'
            || CASE WHEN v_closed THEN ' Your sign-in waits for a parent''s yes. Ask a parent, or the school office.' ELSE '' END;
  FOR u IN SELECT x FROM player_own_accounts(c.player_id) x ORDER BY 1 LOOP
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    VALUES (p.school_id, NULL, 'school', 'system', 'medium', 'Your date of birth was corrected', v_body,
            'news.read', false, 'system', c.id, u, c.player_id)
    RETURNING id INTO v_notice;
    INSERT INTO player_born_notice (notice_id, change_id, player_id, recipient_id, reader)
    VALUES (v_notice, c.id, c.player_id, u, 'boy');
    n := n + 1;
  END LOOP;

  -- The side of each coming fixture whose sheet lost him (§9 Q5): its
  -- coaching staff, behind player.roster.read (no pupil, no parent holds
  -- it), as db/180 tells a side. Never that a date was corrected.
  FOR m IN
    SELECT x.id, x.school_id, x.team_code, coalesce(nullif(btrim(x.opponent), ''), 'a fixture') AS opponent, x.starts_at
      FROM player_born_change_item i JOIN match x ON x.id = i.thing_id
     WHERE i.change_id = c.id AND i.what = 'sheet_withdrawn' AND x.team_code IS NOT NULL
     ORDER BY x.starts_at, x.id
  LOOP
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id)
    VALUES (m.school_id, m.team_code, 'team', 'system', 'medium', 'Taken off a team sheet',
            p.full_name || ' was taken off the team sheet for ' || m.opponent || ' on '
              || to_char(sa_date(m.starts_at), 'FMDD Mon') || '. Pick again.',
            'player.roster.read', false, 'system', c.id)
    RETURNING id INTO v_notice;
    INSERT INTO player_born_notice (notice_id, change_id, player_id, recipient_id, reader, match_id)
    VALUES (v_notice, c.id, c.player_id, NULL, 'side', m.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_change_followthrough(uuid) FROM PUBLIC;

-- The trigger: after db/173's (which writes the change and runs db/188's
-- after-step), on the same UPDATE. It finds the change that trigger just
-- wrote: his latest, for exactly this was and became.
CREATE OR REPLACE FUNCTION player_born_changes_followed() RETURNS trigger AS $$
DECLARE v uuid;
BEGIN
  IF OLD.born IS NULL OR NEW.born IS NULL OR NEW.born IS NOT DISTINCT FROM OLD.born THEN RETURN NULL; END IF;
  SELECT c.id INTO v FROM player_born_change c
   WHERE c.player_id = NEW.id AND c.how <> 'confirmed'
   ORDER BY c.at DESC, c.id LIMIT 1;
  IF v IS NOT NULL AND EXISTS (SELECT 1 FROM player_born_change c WHERE c.id = v AND c.was = OLD.born AND c.became = NEW.born) THEN
    PERFORM born_change_followthrough(v);
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_born_changes_followed() FROM PUBLIC;
DROP TRIGGER IF EXISTS player_born_changes_followed ON player;
CREATE TRIGGER player_born_changes_followed
  AFTER UPDATE OF born ON player
  FOR EACH ROW EXECUTE FUNCTION player_born_changes_followed();


-- ── 4 · The office's preview (§5.1) ────────────────────────────────
-- The correction, made and followed through, inside a block that always
-- rolls back: what it would do is read from what it did. The office's alone;
-- his own guardian at the office is refused before anything is tried.
CREATE OR REPLACE FUNCTION player_born_correct_preview(p_player uuid, p_born date) RETURNS jsonb AS $$
DECLARE p record; v jsonb; r record; v_change uuid; v_seen boolean; v_before boolean;
BEGIN
  SELECT x.school_id, x.born INTO p FROM player x WHERE x.id = p_player;
  IF NOT FOUND OR NOT coalesce(player_born_office(p.school_id), false) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_permitted');
  END IF;
  IF player_born_own_child(p_player) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'own_child');
  END IF;
  IF p_born IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'born_required');
  END IF;
  -- The door's own test of seen_required (db/188).
  v_seen := majority_on(p_born) <= sa_today() + 60 AND (p.born IS NULL OR majority_on(p.born) > sa_today() + 60);
  v_before := pupil_signin_in_force(p_player);
  BEGIN
    SELECT x.ok, x.reason INTO r
      FROM player_born_correct(p_player, p_born, 'A preview of this correction', CASE WHEN v_seen THEN 'id_document' END) x;
    IF NOT coalesce(r.ok, false) OR r.reason = 'unchanged' THEN
      v := jsonb_build_object('ok', coalesce(r.ok, false), 'reason', r.reason, 'seenAsked', v_seen);
    ELSE
      SELECT c.id INTO v_change FROM player_born_change c
       WHERE c.player_id = p_player AND c.how <> 'confirmed' ORDER BY c.at DESC, c.id LIMIT 1;
      v := jsonb_build_object(
        'ok', true, 'reason', NULL, 'seenAsked', v_seen,
        'linksEnd', (SELECT coalesce(jsonb_agg(coalesce(u.name, 'A guardian') ORDER BY u.name), '[]'::jsonb)
                       FROM player_born_change_item i
                       JOIN assignment_subject s ON s.id = i.thing_id
                       JOIN role_assignment a ON a.id = s.assignment_id
                       LEFT JOIN app_user u ON u.id = a.person_id
                      WHERE i.change_id = v_change AND i.what = 'link_moved' AND i.after_on <= sa_today()),
        'linksSooner', (SELECT count(*) FROM player_born_change_item i
                         WHERE i.change_id = v_change AND i.what = 'link_moved' AND i.after_on > sa_today()),
        'linksWait', (SELECT count(*) FROM player_born_change_item i
                       WHERE i.change_id = v_change AND i.what IN ('link_to_reopen', 'link_ends_later')),
        'sheetsOff', (SELECT count(*) FROM player_born_change_item i WHERE i.change_id = v_change AND i.what = 'sheet_withdrawn'),
        'playedOver', (SELECT count(*) FROM player_born_change_item i WHERE i.change_id = v_change AND i.what = 'played_over_age'),
        'limitsHeld', EXISTS (SELECT 1 FROM player_born_change_item i WHERE i.change_id = v_change AND i.what = 'limits_held'),
        'signinCloses', v_before AND NOT pupil_signin_in_force(p_player),
        'signinOpens', NOT v_before AND pupil_signin_in_force(p_player),
        'guardiansTold', (SELECT count(*) FROM player_born_notice n
                           WHERE n.change_id = v_change AND n.reader IN ('guardian', 'guardian_ended')),
        'boyTold', EXISTS (SELECT 1 FROM player_born_notice n WHERE n.change_id = v_change AND n.reader = 'boy'),
        'sidesTold', (SELECT count(*) FROM player_born_notice n WHERE n.change_id = v_change AND n.reader = 'side'));
    END IF;
    -- Always back out: nothing the preview did outlives it.
    RAISE EXCEPTION USING ERRCODE = 'RD190', MESSAGE = 'born_preview_rolled_back';
  EXCEPTION
    WHEN SQLSTATE 'RD190' THEN NULL;
    -- A refusal the database raises on the write itself (db/172's trigger):
    -- the preview says it as the save would.
    WHEN raise_exception OR insufficient_privilege THEN
      v := jsonb_build_object('ok', false, 'reason', SQLERRM, 'seenAsked', v_seen);
  END;
  RETURN v;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_born_correct_preview(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION player_born_correct_preview(uuid, date) TO scrbrd_app;


-- ── 5 · The family's and the boy's sentence (§5.1) ─────────────────
-- The school's day of his latest corrected date: to a guardian of his with a
-- live verified link who has agreed the terms (pupil_signin_my_link()), or to
-- one of his own accounts. With NULL, the caller's own boy. No date of birth,
-- no reason, nobody's name.
CREATE OR REPLACE FUNCTION born_corrected_on(p_player uuid DEFAULT NULL) RETURNS date AS $$
DECLARE v_me uuid := app_user_id(); v_p uuid := p_player;
BEGIN
  IF v_me IS NULL OR coalesce(app_pad_scoped(), false) THEN RETURN NULL; END IF;
  IF v_p IS NULL THEN
    SELECT b.id INTO v_p
      FROM (SELECT u.player_id AS id FROM app_user u WHERE u.id = v_me AND u.player_id IS NOT NULL
            UNION
            SELECT g.player_id FROM role_assignment a JOIN assignment_subject g ON g.assignment_id = a.id
             WHERE a.person_id = v_me AND a.active AND a.role = 'selfaccess') b
     ORDER BY b.id LIMIT 1;
    IF v_p IS NULL THEN RETURN NULL; END IF;
  END IF;
  IF NOT (EXISTS (SELECT 1 FROM player_own_accounts(v_p) x WHERE x = v_me)
          OR EXISTS (SELECT 1 FROM pupil_signin_my_link(v_p) l WHERE l.agreed)) THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT sa_date(c.at) FROM player_born_change c
           WHERE c.player_id = v_p AND c.how <> 'confirmed' AND c.was IS NOT NULL AND c.became IS NOT NULL
             AND c.was <> c.became
           ORDER BY c.at DESC LIMIT 1);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_corrected_on(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_corrected_on(uuid) TO scrbrd_app;


-- ── 6 · The coach's sheet, and the duty screen (§5.1) ──────────────
-- The boys a correction took off this coming fixture's sheet who are still
-- off it, to a reader of the roster his side reads: the fixture's side for a
-- boy of its school, his own side for a boy of the other.
CREATE OR REPLACE FUNCTION born_sheet_taken_off(p_match uuid)
RETURNS TABLE (player_id uuid, full_name text) AS $$
  SELECT p.id, p.full_name
    FROM match m
    JOIN player_born_change_item i ON i.thing_id = m.id AND i.what = 'sheet_withdrawn'
    JOIN player p ON p.id = i.player_id
   WHERE m.id = p_match AND m.starts_at > now() AND NOT coalesce(app_pad_scoped(), false)
     AND EXISTS (SELECT 1 FROM match_squad q WHERE q.match_id = m.id AND q.player_id = p.id AND q.withdrawn)
     AND app_can('player.roster.read', p.school_id,
                 coalesce(CASE WHEN p.school_id = m.school_id THEN m.team_code END, p.team_code, '*'),
                 '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
   GROUP BY p.id, p.full_name
   ORDER BY p.full_name, p.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_sheet_taken_off(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_sheet_taken_off(uuid) TO scrbrd_app;

-- A fixture duty held by a pupil's account whose own sign-in is closed
-- (db/169's gate), to whoever links and suspends duties at its school.
CREATE OR REPLACE FUNCTION duty_signin_closed(p_duty uuid) RETURNS boolean AS $$
  SELECT coalesce((
    SELECT o.person_id IS NOT NULL AND NOT coalesce(app_pad_scoped(), false)
           AND app_can('user.role.assign', o.school_id, '*',
                       '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND pupil_signin_is_pupils(o.person_id) AND NOT pupil_signin_open(o.person_id)
      FROM match_official o WHERE o.id = p_duty), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION duty_signin_closed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION duty_signin_closed(uuid) TO scrbrd_app;


-- ── 7 · A managed host's API roles (db/157) ────────────────────────
DO $api_roles$
DECLARE r text; f text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      FOREACH f IN ARRAY ARRAY['born_notice_is_mine(uuid)', 'born_limits(uuid,date)', 'born_limits_held(uuid)',
                               'born_limits_band(uuid)', 'bowling_directive_for(uuid)', 'born_item_superseded(uuid)',
                               'born_change_followthrough(uuid)', 'player_born_changes_followed()',
                               'player_born_correct_preview(uuid,date)', 'born_corrected_on(uuid)',
                               'born_sheet_taken_off(uuid)', 'duty_signin_closed(uuid)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r);
      END LOOP;
      EXECUTE format('REVOKE ALL ON player_born_notice FROM %I', r);
    END IF;
  END LOOP;
END $api_roles$;


-- ── 8 · What this file promised, checked in the same paste ─────────
DO $after$
DECLARE r record; v text; f text;
BEGIN
  FOR r IN SELECT * FROM _v190_bodies LOOP
    v := pg_temp._v190_fold(r.fn);
    IF v IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/190: % is not this file''s after the paste (md5 %)', r.fn, v;
    END IF;
  END LOOP;
  -- Every definer here pins its path; nothing to PUBLIC; the doors the
  -- application's by name, the rest nobody's.
  FOREACH f IN ARRAY ARRAY['born_notice_is_mine(uuid)', 'born_limits(uuid,date)', 'born_limits_held(uuid)',
                           'born_limits_band(uuid)', 'born_item_superseded(uuid)', 'born_change_followthrough(uuid)',
                           'player_born_changes_followed()', 'player_born_correct_preview(uuid,date)',
                           'born_corrected_on(uuid)', 'born_sheet_taken_off(uuid)', 'duty_signin_closed(uuid)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f::regprocedure AND p.prosecdef
                      AND array_to_string(p.proconfig, ',') = 'search_path=pg_catalog, public, pg_temp') THEN
      RAISE EXCEPTION 'db/190: % is not a definer with its path pinned', f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'bowling_directive_for(uuid)'::regprocedure
                AND (p.prosecdef OR array_to_string(p.proconfig, ',') IS DISTINCT FROM 'search_path=pg_catalog, public, pg_temp')) THEN
    RAISE EXCEPTION 'db/190: bowling_directive_for() is not an invoker with its path pinned';
  END IF;
  FOREACH f IN ARRAY ARRAY['born_notice_is_mine(uuid)', 'born_limits(uuid,date)', 'born_limits_held(uuid)',
                           'born_limits_band(uuid)', 'bowling_directive_for(uuid)', 'born_item_superseded(uuid)',
                           'born_change_followthrough(uuid)', 'player_born_changes_followed()',
                           'player_born_correct_preview(uuid,date)', 'born_corrected_on(uuid)',
                           'born_sheet_taken_off(uuid)', 'duty_signin_closed(uuid)'] LOOP
    IF has_function_privilege('public', f, 'EXECUTE')
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE')
          <> (f IN ('born_notice_is_mine(uuid)', 'born_limits_band(uuid)', 'bowling_directive_for(uuid)',
                    'player_born_correct_preview(uuid,date)', 'born_corrected_on(uuid)', 'born_sheet_taken_off(uuid)',
                    'duty_signin_closed(uuid)')) THEN
      RAISE EXCEPTION 'db/190: % is not granted as this file grants it', f;
    END IF;
  END LOOP;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'player_born_notice'::regclass)
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'player_born_notice')
     OR has_table_privilege('scrbrd_app', 'player_born_notice', 'SELECT')
     OR has_table_privilege('scrbrd_app', 'player_born_notice', 'INSERT') THEN
    RAISE EXCEPTION 'db/190: player_born_notice is not closed to everyone but its functions';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification'
                    AND policyname = 'notification_born_change' AND permissive = 'PERMISSIVE' AND cmd = 'SELECT') THEN
    RAISE EXCEPTION 'db/190: notification_born_change is missing';
  END IF;
  -- The trigger fires after db/173's, which writes the change it reads.
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'player'::regclass AND tgname = 'player_born_changes_followed')
     OR NOT ('player_born_changes_are_recorded' < 'player_born_changes_followed' COLLATE "C") THEN
    RAISE EXCEPTION 'db/190: the follow-through trigger is missing or fires before the record';
  END IF;
END $after$;
DROP TABLE _v190_bodies;
DROP FUNCTION pg_temp._v190_fold(text);


-- ── 9 · The lock limit back as it was ──────────────────────────────
RESET lock_timeout;
