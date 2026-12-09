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
  ('born_item_superseded(uuid)',  'e5a11d28e9d16f2f9b3e294383bae359', 'c7ee824e97458e2faae40ff9c40fc502', 'db/188'),
  ('bowling_directive_for(uuid)', '1733b44aeb1222525225ca2c83957b1e', 'f4c64d3f5f3ae452a251735798fca1f7',  'db/08'),
  ('born_after_change(uuid)',                    'ce52286fe07550f51b26f930c225fb74', '7198617459f857f62cc736e28abf0154',     'db/188'),
  ('player_born_correct(uuid,date,text,text)',   '42d2c17fd7f7b493845b68790a9bd7bc', 'e416cb225f364a6caf40a61a75ee92b6',      'db/188'),
  ('born_item_settle(uuid,text,text)',           '70a7109dfcdb93d18960a1f3dd0c703c', 'a5ea98090231bb76c033e10cb8de52a7',    'db/188'),
  ('born_followups(uuid,uuid)',                  '694e5a6b532ccc5d80eac93f57e3fa43', '0ad5f07c8eaf56eec44a6d9bc832aa41', 'db/188'),
  ('born_link_reopen(uuid)',                     'efd4f87a9c4523eb6e7c775531a0c737', '83d9bd61f8380d955150baa714fe4a7d',    'db/188');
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

-- The held band, for bowling_directive_for(), which runs as its caller over
-- player: so it answers only about a boy the caller already reads, and what
-- it adds is one band. Every reader of his directive reads the held one (the
-- office, the pad, his load's readers, the breach watch) until the office's
-- tap (Kameel, 9 Dec 2026).
CREATE OR REPLACE FUNCTION born_limits_band(p_player uuid) RETURNS text AS $$
  -- age_band() of nothing is 'unknown', a band: none held answers NULL.
  SELECT CASE WHEN h IS NOT NULL THEN age_band(h) END FROM born_limits_held(p_player) h
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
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
     WHERE i.id = p_item AND i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'link_waits_confirm', 'limits_held'))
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
       -- ...and was live until it: a link that had already ended is nobody's to tell.
       AND i.before_on > sa_today()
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
  -- A boy of the other school on the sheet: his own school's staff, by his
  -- own side, as born_sheet_taken_off() reads it; never the host's.
  FOR m IN
    SELECT x.id,
           CASE WHEN p.school_id = x.school_id THEN x.school_id ELSE p.school_id END AS school_id,
           CASE WHEN p.school_id = x.school_id THEN x.team_code ELSE (SELECT b.team_code FROM player b WHERE b.id = c.player_id) END AS team_code,
           coalesce(nullif(btrim(x.opponent), ''), 'a fixture') AS opponent, x.starts_at
      FROM player_born_change_item i JOIN match x ON x.id = i.thing_id
     WHERE i.change_id = c.id AND i.what = 'sheet_withdrawn'
     ORDER BY x.starts_at, x.id
  LOOP
    CONTINUE WHEN m.team_code IS NULL;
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
  IF v IS NULL OR NOT EXISTS (SELECT 1 FROM player_born_change c WHERE c.id = v AND c.was = OLD.born AND c.became = NEW.born) THEN
    -- Nobody told and nothing held is worse than no change: refuse it.
    RAISE EXCEPTION 'born_change_not_recorded' USING ERRCODE = 'internal_error',
      HINT = 'A change of a recorded date of birth found no record of itself to follow through.';
  END IF;
  PERFORM born_change_followthrough(v);
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_born_changes_followed() FROM PUBLIC;
DROP TRIGGER IF EXISTS player_born_changes_followed ON player;
CREATE TRIGGER player_born_changes_followed
  AFTER UPDATE OF born ON player
  FOR EACH ROW EXECUTE FUNCTION player_born_changes_followed();


-- ── 6a · After the red-team: db/188's steps, made safer (re-emitted) ─
-- Each body below is db/188's, guarded by its folded md5, with one change
-- each, said above it. db/188 is not pasted yet; the two go together.

-- A shortening that waits for "Confirm his date": a new kind of item.
ALTER TABLE player_born_change_item DROP CONSTRAINT IF EXISTS player_born_change_item_what;
ALTER TABLE player_born_change_item ADD CONSTRAINT player_born_change_item_what
  CHECK (what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'link_waits_confirm', 'sheet_withdrawn', 'played_over_age',
                  'own_stamp_pending', 'seat_waits', 'consent_fell', 'limits_held'));

-- His own guardian at the office, now or ever (Kameel, 9 Dec 2026): anyone
-- who has held a guardian link to him, live or ended, corrects nothing of his
-- and reopens nothing of his; another office person does. db/173's live test,
-- or any link of the caller's to him that was ever verified.
CREATE OR REPLACE FUNCTION born_own_child_ever(p_player uuid) RETURNS boolean AS $$
  SELECT player_born_own_child(p_player) OR (app_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM role_assignment a JOIN assignment_subject s ON s.assignment_id = a.id
     WHERE a.person_id = app_user_id() AND a.role = 'guardian' AND s.player_id = p_player
       AND s.relationship IS DISTINCT FROM 'self'
       AND (s.verified_at IS NOT NULL OR s.verification_state IN ('verified', 'revoked'))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_own_child_ever(uuid) FROM PUBLIC;

-- Whether a correction to this date needs what the office saw: it makes him
-- 18 today or within 60 days, it is older than the date on record (or there
-- is none), and the office saw nothing for the date on record. So two small
-- steps toward 18 cannot each pass untested. One test, for the door and the
-- preview.
CREATE OR REPLACE FUNCTION born_seen_asked(p_player uuid, p_born date) RETURNS boolean AS $$
  SELECT p_born IS NOT NULL AND majority_on(p_born) <= sa_today() + 60
     AND (p.born IS NULL OR p_born < p.born)
     AND NOT coalesce((SELECT c.became = p.born AND c.seen IS NOT NULL FROM player_born_change c
                        WHERE c.player_id = p.id AND c.how <> 'confirmed' ORDER BY c.at DESC, c.id LIMIT 1), false)
    FROM player p WHERE p.id = p_player
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_seen_asked(uuid, date) FROM PUBLIC;

-- db/188's after-step. Changed: a link the office left ended is passed over
-- by every later correction; at a school that counts 18 only on a confirmed
-- date, an unconfirmed date shortens no link (link_waits_confirm instead).
CREATE OR REPLACE FUNCTION born_after_change(p_change uuid) RETURNS integer AS $$
DECLARE c player_born_change%ROWTYPE; l record; m record; v_old date; v_new date; n integer := 0;
BEGIN
  SELECT * INTO c FROM player_born_change x WHERE x.id = p_change;
  IF NOT FOUND OR c.was IS NULL OR c.became IS NULL OR c.how = 'confirmed' OR c.was = c.became THEN RETURN 0; END IF;

  -- His guardians' links (§3.2): each live link on a live guardian role
  -- whose end db/62's rule worked out from the old date.
  FOR l IN SELECT s.id, s.valid_until, s.valid_from
             FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id
            WHERE s.player_id = c.player_id AND a.role = 'guardian' AND a.active
              AND s.relationship IS DISTINCT FROM 'self' AND s.relationship IS DISTINCT FROM 'enquiry'
              AND s.verification_state IN ('pending', 'verified') AND s.valid_until IS NOT NULL
            ORDER BY s.id
              FOR UPDATE OF s LOOP
    v_old := born_link_end(c.player_id, c.was, l.valid_from);
    v_new := born_link_end(c.player_id, c.became, l.valid_from);
    -- Dated by the old date: its end is the rule's for it, or the end an
    -- earlier change left waiting for the office (not moved, not settled).
    CONTINUE WHEN v_new IS NULL OR v_new = l.valid_until
               OR NOT (l.valid_until = v_old
                       OR EXISTS (SELECT 1 FROM player_born_change_item w
                                   WHERE w.player_id = c.player_id AND w.thing_id = l.id AND w.settled_at IS NULL
                                     AND w.what IN ('link_to_reopen', 'link_ends_later', 'link_waits_confirm') AND w.before_on = l.valid_until))
               -- db/190: a link the office chose to leave ended stays so, whatever later correction comes.
               OR EXISTS (SELECT 1 FROM player_born_change_item z WHERE z.thing_id = l.id AND z.settled_how = 'left_ended');
    IF v_new < l.valid_until AND adult_on(c.player_id) IS NULL THEN
      -- db/190: at a school that counts 18 only on a confirmed date, an
      -- unconfirmed date ends nobody's link; it waits for "Confirm his date".
      INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id, before_on, after_on)
      VALUES (c.id, c.player_id, c.school_id, 'link_waits_confirm', l.id, l.valid_until, v_new);
    ELSIF v_new < l.valid_until THEN
      -- Earlier: at once. db/169's trigger records her yes as ended if the
      -- new end has already come.
      UPDATE assignment_subject SET valid_until = v_new WHERE id = l.id;
      UPDATE guardian_link_ending SET ends_on = v_new WHERE link_id = l.id AND kind IN ('majority', 'left_school');
      INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id, before_on, after_on)
      VALUES (c.id, c.player_id, c.school_id, 'link_moved', l.id, l.valid_until, v_new);
    ELSE
      -- Later: nothing moves; the office's tap.
      INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id, before_on, after_on)
      VALUES (c.id, c.player_id, c.school_id,
              CASE WHEN l.valid_until > sa_today() THEN 'link_ends_later' ELSE 'link_to_reopen' END,
              l.id, l.valid_until, v_new);
    END IF;
    n := n + 1;
  END LOOP;

  -- His sheets (§3.4, §9 Q5): too old by the corrected date for the side of
  -- a coming fixture, taken off at once (withdrawn, never deleted: taking a
  -- boy out is always allowed, db/08); a fixture already begun or played
  -- stands as scored, listed when the corrected date puts him over its age.
  FOR m IN SELECT q.match_id, x.team_code, x.starts_at
             FROM match_squad q JOIN match x ON x.id = q.match_id
            WHERE q.player_id = c.player_id AND NOT q.withdrawn
            ORDER BY x.starts_at, q.match_id
              FOR UPDATE OF q LOOP
    CONTINUE WHEN NOT born_over_age(c.became, m.team_code, m.starts_at);
    IF m.starts_at > now() THEN
      UPDATE match_squad SET withdrawn = true WHERE match_id = m.match_id AND player_id = c.player_id;
      INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id)
      VALUES (c.id, c.player_id, c.school_id, 'sheet_withdrawn', m.match_id);
      n := n + 1;
    ELSIF NOT born_over_age(c.was, m.team_code, m.starts_at) THEN
      INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id)
      VALUES (c.id, c.player_id, c.school_id, 'played_over_age', m.match_id);
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_after_change(uuid) FROM PUBLIC;

-- db/188's office door. Changed: what was seen is asked by born_seen_asked().
CREATE OR REPLACE FUNCTION player_born_correct(p_player uuid, p_born date, p_reason text, p_seen text)
RETURNS TABLE (ok boolean, reason text, was date, born date) AS $$
#variable_conflict use_column
-- Trimmed of every kind of space, as the route's trim() trims it.
DECLARE p record; v_from_id date; v_why text := regexp_replace(p_reason, '^\s+|\s+$', '', 'g');
        v_seen text := nullif(btrim(coalesce(p_seen, '')), '');
BEGIN
  -- Who is asking first, and only then the lock: a caller who is not the
  -- office holds no row of anybody's.
  IF NOT coalesce(player_born_office((SELECT x.school_id FROM player x WHERE x.id = p_player)), false) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::date, NULL::date; RETURN;
  END IF;
  SELECT x.id, x.school_id, x.born, x.id_number INTO p FROM player x WHERE x.id = p_player FOR UPDATE;
  IF NOT FOUND OR NOT player_born_office(p.school_id) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::date, NULL::date; RETURN;
  END IF;
  IF p_born IS NULL THEN
    RETURN QUERY SELECT false, 'born_required'::text, p.born, NULL::date; RETURN;
  END IF;
  -- Q8: an office person who is, or was, his guardian does not correct his date.
  IF born_own_child_ever(p_player) THEN
    RETURN QUERY SELECT false, 'own_child'::text, p.born, NULL::date; RETURN;
  END IF;
  -- A reason is asked only of a correction; it is words.
  IF p.born IS NULL THEN
    v_why := NULL;
  ELSIF v_why IS NULL OR v_why !~ '[[:alnum:]]' THEN
    RETURN QUERY SELECT false, 'reason_required'::text, p.born, NULL::date; RETURN;
  END IF;
  IF char_length(v_why) > 200 THEN
    RETURN QUERY SELECT false, 'reason_too_long'::text, p.born, NULL::date; RETURN;
  END IF;
  IF v_seen IS NOT NULL AND v_seen NOT IN ('id_document', 'birth_certificate', 'passport') THEN
    RETURN QUERY SELECT false, 'seen_unknown'::text, p.born, NULL::date; RETURN;
  END IF;
  IF p_born > sa_today() THEN
    RETURN QUERY SELECT false, 'born_in_future'::text, p.born, NULL::date; RETURN;
  END IF;
  IF p.born IS NOT DISTINCT FROM p_born THEN
    RETURN QUERY SELECT true, 'unchanged'::text, p.born, p.born; RETURN;
  END IF;
  v_from_id := CASE WHEN p.id_number IS NOT NULL THEN sa_id_born(p.id_number) END;
  IF v_from_id IS NOT NULL AND v_from_id <> p_born THEN
    RETURN QUERY SELECT false, 'id_number_disagrees_with_date_of_birth'::text, p.born, NULL::date; RETURN;
  END IF;
  -- db/188 (Q5), as db/190 asks it: a date that makes him 18 today or within
  -- 60 days needs what the office saw, unless it is no older than the date on
  -- record or the office already saw something for that date.
  IF v_seen IS NULL AND born_seen_asked(p_player, p_born) THEN
    RETURN QUERY SELECT false, 'seen_required'::text, p.born, NULL::date; RETURN;
  END IF;
  PERFORM set_config('app.born_reason', coalesce(v_why, ''), true);
  PERFORM set_config('app.born_seen', coalesce(v_seen, ''), true);
  UPDATE player x SET born = p_born WHERE x.id = p_player;
  PERFORM set_config('app.born_reason', '', true);
  PERFORM set_config('app.born_seen', '', true);
  RETURN QUERY SELECT true, NULL::text, p.born, p_born;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_born_correct(uuid, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION player_born_correct(uuid, date, text, text) TO scrbrd_app;

-- db/188's "Leave it ended" or "Seen". Changed: a shortening that waits for
-- "Confirm his date" is not just seen.
CREATE OR REPLACE FUNCTION born_item_settle(p_item uuid, p_how text, p_reason text DEFAULT NULL)
RETURNS TABLE (ok boolean, reason text) AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_school uuid; i player_born_change_item%ROWTYPE; v_why text := btrim(coalesce(p_reason, ''));
        v_live boolean; r record;
BEGIN
  SELECT x.school_id INTO v_school
    FROM player_born_change_item it JOIN player x ON x.id = it.player_id WHERE it.id = p_item;
  IF v_me IS NULL OR NOT coalesce(player_born_office(v_school), false) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  SELECT * INTO i FROM player_born_change_item it WHERE it.id = p_item FOR UPDATE;
  IF NOT FOUND OR i.school_id IS DISTINCT FROM v_school OR i.settled_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  IF born_own_child_ever(i.player_id) THEN
    RETURN QUERY SELECT false, 'own_child'::text; RETURN;
  END IF;
  IF p_how IS NULL OR p_how NOT IN ('left_ended', 'seen')
     OR (p_how = 'left_ended' AND i.what NOT IN ('link_to_reopen', 'link_ends_later')) THEN
    RETURN QUERY SELECT false, 'how_not_allowed'::text; RETURN;
  END IF;
  IF born_item_superseded(i.id) THEN
    RETURN QUERY SELECT false, 'superseded'::text; RETURN;
  END IF;
  IF p_how = 'seen' THEN
    -- A link that waits for the office is reopened or left ended, never
    -- just seen.
    IF i.what IN ('link_to_reopen', 'link_ends_later', 'link_waits_confirm') THEN
      RETURN QUERY SELECT false, 'act_required'::text; RETURN;
    END IF;
    UPDATE player_born_change_item it SET settled_at = clock_timestamp(), settled_by = v_me, settled_how = 'seen'
     WHERE it.id = i.id;
    RETURN QUERY SELECT true, NULL::text; RETURN;
  END IF;
  IF char_length(v_why) < 10 THEN RETURN QUERY SELECT false, 'reason_required'::text; RETURN; END IF;
  IF char_length(v_why) > 2000 THEN RETURN QUERY SELECT false, 'reason_too_long'::text; RETURN; END IF;
  -- Still live (link_ends_later): db/109's door ends it, with its own rules,
  -- its notice and its ending row. Ended already: nothing to end.
  SELECT s.verification_state IN ('pending', 'verified') AND (s.valid_until IS NULL OR s.valid_until > sa_today())
    INTO v_live FROM assignment_subject s WHERE s.id = i.thing_id AND s.player_id = i.player_id;
  IF coalesce(v_live, false) THEN
    SELECT * INTO r FROM guardian_link_revoke(i.thing_id, 'office', v_why) x;
    IF NOT coalesce(r.ok, false) THEN
      RETURN QUERY SELECT false, coalesce(r.reason, 'refused'); RETURN;
    END IF;
  END IF;
  UPDATE player_born_change_item it
     SET settled_at = clock_timestamp(), settled_by = v_me, settled_how = 'left_ended', settled_reason = v_why
   WHERE it.id = i.id;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_item_settle(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_item_settle(uuid, text, text) TO scrbrd_app;

-- db/188's list. Changed: the waiting shortening is a link row, with her name.
CREATE OR REPLACE FUNCTION born_followups(p_school uuid, p_player uuid DEFAULT NULL)
RETURNS TABLE (item_id uuid, player_id uuid, full_name text, team_code text, what text, thing_id uuid,
               before_on date, after_on date, guardian_name text, fixture text, fixture_on date, fixture_side text,
               was date, became date, changed_at timestamptz) AS $$
  SELECT i.id, p.id, p.full_name, p.team_code, i.what, i.thing_id, i.before_on, i.after_on,
         u.name, CASE WHEN m.id IS NOT NULL THEN coalesce(nullif(btrim(m.opponent), ''), 'a fixture') END,
         sa_date(m.starts_at), m.team_code, c.was, c.became, c.at
    FROM player_born_change_item i
    JOIN player_born_change c ON c.id = i.change_id
    JOIN player p ON p.id = i.player_id
    LEFT JOIN assignment_subject g ON g.id = i.thing_id AND i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'link_waits_confirm')
    LEFT JOIN role_assignment a ON a.id = g.assignment_id
    LEFT JOIN app_user u ON u.id = a.person_id
    LEFT JOIN match m ON m.id = i.thing_id AND i.what IN ('sheet_withdrawn', 'played_over_age')
   WHERE coalesce(player_born_office(p_school), false)
     AND p.school_id = p_school AND i.school_id = p_school AND (p_player IS NULL OR p.id = p_player)
     AND i.settled_at IS NULL AND NOT born_item_superseded(i.id)
   ORDER BY CASE WHEN i.what = 'seat_waits' THEN 0
                 WHEN i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'link_waits_confirm') THEN 1 ELSE 2 END,
            coalesce(i.before_on, sa_date(m.starts_at)), p.full_name, i.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_followups(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_followups(uuid, uuid) TO scrbrd_app;

-- db/188's tap. Changed: refused to anyone who has held a link to him.
CREATE OR REPLACE FUNCTION born_link_reopen(p_item uuid)
RETURNS TABLE (ok boolean, reason text, ends_on date) AS $$
#variable_conflict use_column
DECLARE v_me uuid := app_user_id(); v_school uuid; i player_born_change_item%ROWTYPE; g record; v_until date;
BEGIN
  SELECT x.school_id INTO v_school
    FROM player_born_change_item it JOIN player x ON x.id = it.player_id WHERE it.id = p_item;
  IF v_me IS NULL OR NOT coalesce(player_born_office(v_school), false) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::date; RETURN;
  END IF;
  SELECT * INTO i FROM player_born_change_item it WHERE it.id = p_item FOR UPDATE;
  IF NOT FOUND OR i.school_id IS DISTINCT FROM v_school OR i.settled_at IS NOT NULL
     OR i.what NOT IN ('link_to_reopen', 'link_ends_later') THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::date; RETURN;
  END IF;
  IF born_own_child_ever(i.player_id) THEN
    RETURN QUERY SELECT false, 'own_child'::text, NULL::date; RETURN;
  END IF;
  IF born_item_superseded(i.id) THEN
    RETURN QUERY SELECT false, 'superseded'::text, NULL::date; RETURN;
  END IF;
  SELECT s.id, s.assignment_id, s.player_id, s.valid_from, s.valid_until, s.verification_state,
         s.consent_state, s.consent_version, a.role, a.active, a.valid_until AS role_until
    INTO g
    FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id
   WHERE s.id = i.thing_id AND s.player_id = i.player_id
     FOR UPDATE OF s;
  IF NOT FOUND OR g.role <> 'guardian' OR g.verification_state NOT IN ('pending', 'verified')
     OR NOT g.active OR (g.role_until IS NOT NULL AND g.role_until <= sa_today())
     OR EXISTS (SELECT 1 FROM assignment_subject o
                 WHERE o.assignment_id = g.assignment_id AND o.player_id = g.player_id AND o.id <> g.id
                   AND o.verification_state IN ('pending', 'verified')
                   AND (o.valid_until IS NULL OR o.valid_until > sa_today())) THEN
    RETURN QUERY SELECT false, 'not_reopenable'::text, NULL::date; RETURN;
  END IF;
  v_until := born_link_end(g.player_id, (SELECT x.born FROM player x WHERE x.id = g.player_id), g.valid_from);
  IF v_until IS NOT NULL AND v_until <= sa_today() THEN
    RETURN QUERY SELECT false, 'nothing_to_open'::text, v_until; RETURN;
  END IF;
  UPDATE assignment_subject s
     SET valid_until = v_until,
         consent_state = CASE WHEN g.valid_until <= sa_today() AND s.consent_state = 'granted'
                                   AND s.consent_version IS DISTINCT FROM pupil_signin_terms_version()
                              THEN 'pending' ELSE s.consent_state END
   WHERE s.id = g.id;
  IF v_until IS NULL THEN
    DELETE FROM guardian_link_ending e WHERE e.link_id = g.id AND e.kind IN ('majority', 'left_school');
  ELSE
    -- Re-dated, with db/109's kind for the end it now has: 'majority' when it
    -- ends on his 18th birthday after the day he left, 'left_school' else.
    UPDATE guardian_link_ending e
       SET ends_on = v_until,
           kind = CASE WHEN v_until = majority_on(x.born)
                            AND v_until > coalesce((SELECT max(m.left_on) FROM team_membership m JOIN school ms ON ms.id = m.school_id AND ms.kind = 'school'
                                                     WHERE m.player_id = x.id AND m.left_on IS NOT NULL), v_until - 1)
                       THEN 'majority' ELSE 'left_school' END
      FROM player x
     WHERE e.link_id = g.id AND e.kind IN ('majority', 'left_school') AND x.id = g.player_id;
  END IF;
  UPDATE player_born_change_item it
     SET settled_at = clock_timestamp(), settled_by = v_me, settled_how = 'reopened'
   WHERE it.id = i.id;
  RETURN QUERY SELECT true, NULL::text, v_until;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_link_reopen(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_link_reopen(uuid) TO scrbrd_app;

-- "Confirm his date" (db/173's door writes a 'confirmed' change): each link
-- whose shortening waited for it is shortened now, its ending row re-dated,
-- the item settled by the person who confirmed and listed as a link_moved
-- of the confirmation; a guardian whose link that ends is told, in the
-- ended words of the correction it came from.
CREATE OR REPLACE FUNCTION born_confirm_followthrough() RETURNS trigger AS $$
DECLARE i record; v_new date; v_name text; v_school uuid; v_notice uuid; v_person uuid;
BEGIN
  IF NEW.how <> 'confirmed' THEN RETURN NULL; END IF;
  SELECT p.full_name, p.school_id INTO v_name, v_school FROM player p WHERE p.id = NEW.player_id;
  FOR i IN
    SELECT w.id, w.thing_id, w.before_on, c.at AS corrected_at, s.valid_from, s.valid_until
      FROM player_born_change_item w
      JOIN player_born_change c ON c.id = w.change_id
      JOIN assignment_subject s ON s.id = w.thing_id
     WHERE w.player_id = NEW.player_id AND w.what = 'link_waits_confirm' AND w.settled_at IS NULL
       AND NOT born_item_superseded(w.id)
     ORDER BY w.at, w.id
       FOR UPDATE OF s
  LOOP
    v_new := born_link_end(NEW.player_id, NEW.became, i.valid_from);
    IF v_new IS NOT NULL AND i.valid_until = i.before_on AND v_new < i.valid_until THEN
      UPDATE assignment_subject SET valid_until = v_new WHERE id = i.thing_id;
      UPDATE guardian_link_ending SET ends_on = v_new WHERE link_id = i.thing_id AND kind IN ('majority', 'left_school');
      INSERT INTO player_born_change_item (change_id, player_id, school_id, what, thing_id, before_on, after_on)
      VALUES (NEW.id, NEW.player_id, NEW.school_id, 'link_moved', i.thing_id, i.valid_until, v_new);
      IF v_new <= sa_today() AND i.valid_until > sa_today() THEN
        SELECT a.person_id INTO v_person FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id WHERE s.id = i.thing_id;
        INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                  required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
        VALUES (v_school, NULL, 'school', 'system', 'medium', 'A date of birth was corrected',
                'The school office corrected the date of birth on ' || v_name || '''s record on ' || to_char(sa_date(i.corrected_at), 'FMDD Mon')
                  || '. By the corrected date he is 18, and your link to him has ended. If the date is wrong, tell the office.',
                'news.read', false, 'system', NEW.id, v_person, NEW.player_id)
        RETURNING id INTO v_notice;
        INSERT INTO player_born_notice (notice_id, change_id, player_id, recipient_id, reader)
        VALUES (v_notice, NEW.id, NEW.player_id, v_person, 'guardian_ended');
      END IF;
    END IF;
    IF NEW.by_id IS NOT NULL THEN
      UPDATE player_born_change_item SET settled_at = clock_timestamp(), settled_by = NEW.by_id, settled_how = 'seen' WHERE id = i.id;
    END IF;
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_confirm_followthrough() FROM PUBLIC;
DROP TRIGGER IF EXISTS player_born_confirm_followed ON player_born_change;
CREATE TRIGGER player_born_confirm_followed
  AFTER INSERT ON player_born_change
  FOR EACH ROW WHEN (NEW.how = 'confirmed') EXECUTE FUNCTION born_confirm_followthrough();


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
  IF born_own_child_ever(p_player) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'own_child');
  END IF;
  IF p_born IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'born_required');
  END IF;
  -- The door's own test of seen_required.
  v_seen := born_seen_asked(p_player, p_born);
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
                      WHERE i.change_id = v_change AND i.what = 'link_moved' AND i.after_on <= sa_today()
                        AND i.before_on > sa_today()),
        'linksSooner', (SELECT count(*) FROM player_born_change_item i
                         WHERE i.change_id = v_change AND i.what = 'link_moved' AND i.after_on > sa_today()),
        'linksWait', (SELECT count(*) FROM player_born_change_item i
                       WHERE i.change_id = v_change AND i.what IN ('link_to_reopen', 'link_ends_later', 'link_waits_confirm')),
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
      -- The refusal's own name where it is one of db/172's and db/173's;
      -- never the database's other words.
      v := jsonb_build_object('ok', false, 'seenAsked', v_seen, 'reason',
             CASE WHEN SQLERRM IN ('id_number_disagrees_with_date_of_birth', 'born_correction_is_the_office',
                                   'born_correction_needs_a_reason', 'born_needs_the_office', 'born_own_child')
                  THEN SQLERRM ELSE 'refused' END);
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
   WHERE m.id = p_match AND m.starts_at > now()
     -- Not to a platform-wide key, a support session or a pad, as the
     -- office's own list (Kameel, 9 Dec 2026).
     AND lift_cuts_ok(p.school_id)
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
                               'born_sheet_taken_off(uuid)', 'duty_signin_closed(uuid)', 'born_seen_asked(uuid,date)',
                               'born_confirm_followthrough()', 'born_own_child_ever(uuid)',
                               -- db/188's, which closed only its old door to these roles.
                               'adult_on(uuid)', 'born_link_end(uuid,date,date)', 'born_over_age(date,text,timestamptz)',
                               'born_link_reopened_after(uuid,timestamptz)', 'born_after_change(uuid)', 'player_born_record()',
                               'player_born_correct(uuid,date,text,text)', 'born_link_reopen(uuid)', 'born_item_settle(uuid,text,text)',
                               'born_followups(uuid,uuid)', 'born_links_to_review(uuid,uuid)', 'pupil_signin_in_force(uuid)',
                               'pupil_signin_yes_stands(uuid)', 'school_born_confirm_only_kept()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r);
      END LOOP;
      EXECUTE format('REVOKE ALL ON player_born_notice FROM %I', r);
      EXECUTE format('REVOKE ALL ON player_born_change_item FROM %I', r);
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
                           'born_corrected_on(uuid)', 'born_sheet_taken_off(uuid)', 'duty_signin_closed(uuid)',
                           'born_seen_asked(uuid,date)', 'born_confirm_followthrough()', 'born_after_change(uuid)',
                           'player_born_correct(uuid,date,text,text)', 'born_item_settle(uuid,text,text)', 'born_followups(uuid,uuid)',
                           'born_own_child_ever(uuid)', 'born_link_reopen(uuid)'] LOOP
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
                           'born_sheet_taken_off(uuid)', 'duty_signin_closed(uuid)', 'born_seen_asked(uuid,date)',
                           'born_confirm_followthrough()', 'born_after_change(uuid)', 'player_born_correct(uuid,date,text,text)',
                           'born_item_settle(uuid,text,text)', 'born_followups(uuid,uuid)', 'born_own_child_ever(uuid)',
                           'born_link_reopen(uuid)'] LOOP
    IF has_function_privilege('public', f, 'EXECUTE')
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE')
          <> (f IN ('born_notice_is_mine(uuid)', 'born_limits_band(uuid)', 'bowling_directive_for(uuid)',
                    'player_born_correct_preview(uuid,date)', 'born_corrected_on(uuid)', 'born_sheet_taken_off(uuid)',
                    'duty_signin_closed(uuid)', 'player_born_correct(uuid,date,text,text)', 'born_item_settle(uuid,text,text)',
                    'born_followups(uuid,uuid)', 'born_link_reopen(uuid)')) THEN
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
