-- ══════════════════════════════════════════════════════════════════
--  180 · A pupil leaving the school, and coming back
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/ACCOUNT_LIFECYCLE.md §3 (D6, D7, D8, D10, D11),
-- §7, §8, Q4, Q5 and Q9, slice 4 of §12. Approved by Kameel on 7 Oct 2026
-- ("approved as recommended, D1–D24 and Q1–Q13"); built on his word of
-- 2 Dec 2026 ("3a": leaving ends what leaving school ends today). Its proof
-- is db/99 §155; the HTTP routes are POST /api/players/:id/leave and
-- /return (services/api/write/roster-api.mjs).
--
-- Every name in this file is invented (the design's Rohan Pillay).
--
-- ── WHAT IT ADDS ───────────────────────────────────────────────────
--   player_departure        new table (D6): one row per departure, with its
--                           return when he comes back. left_on, kind
--                           (finished, moved, withdrawn, transferred, other),
--                           to_school_id (transferred only, a school on
--                           SCRBRD), the office's note (300 characters, the
--                           office's only), who recorded it and when, and
--                           returned_on with who recorded that. One open
--                           departure per boy. Three columns of this file's
--                           own bookkeeping: ended_assignments (the `player`
--                           assignments the departure ended, so a return
--                           re-appoints exactly those accounts and no
--                           other), notice_ids (the notices it wrote, the
--                           guardians' door below) and public_name_off (the
--                           office took his name off public pages with it, and
--                           something came off). parents_told: the office's
--                           choice whether the app told his parents (Kameel,
--                           2 Dec 2026: one tick on the sheet, off by
--                           default, so they are told unless it is ticked).
--                           READ: the office alone (player_departure_office()
--                           below). §8 also
--                           names audit.read; READERS Q2 (21 Oct) is the
--                           stricter and governs (§1 below). The note is NOT
--                           in the application's column grant: it is read
--                           through player_departure_note(), which answers
--                           the office alone. Written by the two doors only.
--   player_departure_office(school)
--                           THE OFFICE, the one test every door, read and
--                           policy here asks (Kameel, 2 Dec 2026): someone
--                           holding player.profile.manage at that school
--                           through a school role. Never a holder of a
--                           platform-wide role (the superadmin, the platform
--                           administrator), never under a support session at
--                           the school: db/104's guard for a coach's notes.
--   player_leave(player, left_on, kind, to_school, note, public_name_off,
--                tell_parents)
--                           D7, one transaction, steps below.
--   player_leave_preview(player)
--                           what the sheet says before the tap: the roles his
--                           accounts hold at the school that will end, whether
--                           he is scoring a live match now (then the leaving
--                           waits), whether the public-pages tick can be
--                           offered, whether a school's yes for his own
--                           sign-in will end. The office alone; NULL otherwise.
--   player_return(player, joined_on, team)
--                           D7's return: closes the departure, opens his
--                           side again, re-appoints the `player` role the
--                           departure ended, to an account that is still his
--                           and active, in the shape the grant door writes.
--                           No other role comes back, and no yes for his own
--                           sign-in: a new one is needed.
--   player_standing(player) enrolled | departed | transferred (D7's view over
--                           the departure), to whoever reads the departure.
--   player_departure_open(player, school)
--                           one bit for the policies: an open departure from
--                           that school.
--   match_squad_01_not_departed
--                           D7 step 6: selection refuses a boy with an open
--                           departure, for a fixture still to come on or
--                           after the day he left, as 23514 with CONSTRAINT
--                           player_departed and the coach's words. It guards
--                           SELECTION: an edit of a row he is already on (the
--                           batting order, the twelfth man) passes, and so
--                           does any sheet of a match already begun or
--                           played, which is what happened (D8). The words
--                           name him only to a caller who may pick that side
--                           (team.select); anyone else is refused as the
--                           insert policy refuses them (42501). It takes his
--                           player row's key-share lock first, so a selection
--                           racing a leaving reads the leaving once it has
--                           committed. Fires after db/84's 00 guard (so only
--                           the side's own school's boy is ever named) and
--                           before db/08's age and registration checks (so
--                           the true reason is the one said).
--   player_departed_has_no_side
--                           a departed boy gets a side back only through
--                           player_return() (the move route and the import
--                           are refused, 23514, in words).
--   Q9's RESTRICTIVE cut (decided as recommended), SELECT, on the tiers db/116
--                           left to this slice: development_note, player_skill,
--                           development_target, disciplinary_record and
--                           load_entry; and, beside db/116's membership cut
--                           on injury and injury_review, the same cut by the
--                           departure row. Each: false for a boy who has left
--                           the row's school unless the reader is the office
--                           (player_departure_office()) or reaches him
--                           through a live guardian or self link. "Has left"
--                           is a recorded departure, open, at that school,
--                           and nothing else (Kameel, 2 Dec 2026): a boy
--                           between sides is still a pupil. db/116's reading
--                           (every membership closed) stays on injury alone.
--   notification_departure  the guardians' door: a system notice addressed to
--                           her, written by a departure.
--
-- ── D7, STEP BY STEP, IN player_leave() ────────────────────────────
-- Refusals first, in words, nothing written: not_signed_in · not_permitted
-- (not the office: player_departure_office(); an unknown id answers the
-- same) · already_left · left_on_required · left_on_in_future ·
-- left_on_too_early (more than 30 days back, Q4) · kind_not_allowed ·
-- to_school_required · to_school_not_for_kind · to_school_unknown ·
-- note_too_long · left_before_joining (a side he joined after that day) ·
-- public_name_not_permitted (the tick, without guardian.link.manage, §7) ·
-- public_name_off_not_possible (the tick for a boy of eighteen, whose name
-- on public pages is his own to change, or for a boy with no live verified
-- guardian: nothing would come off) · scoring_now (one of his accounts holds
-- the scoring of a match that is live now, by its token or a scorer's role
-- for that fixture: the leaving waits until the match is over, so nobody is
-- cut off mid-match, Kameel 2 Dec 2026).
-- Then, in one block that rolls back whole:
--   (10) the tick (D10, Q5 default off): the office's "no" through
--        public_name_consent_set(), for each live verified guardian, the
--        form named 'departure' and dated left_on. First, while he is still
--        at school. public_name_off is stored true only when a "no" was
--        written.
--   (6)  his name off the sheets of fixtures still to come on or after
--        left_on (withdrawn, never deleted: the sheet's history stays, D8).
--        STRICTER THAN THE DESIGN'S LETTER: D7 leaves the refusing to the
--        trigger, which a sheet already naming him never meets again; a boy
--        who has left is not left on Saturday's sheet.
--   (7)  his live seats (requested, invited, confirmed, not boarded) on those
--        fixtures: 'void', the driver told "a seat was withdrawn" and the
--        asker told his seat is withdrawn because he is no longer at the
--        school, as db/117 tells them (only "withdrawn" when the office chose
--        not to tell his parents); the lone-passenger fallback asked. db/117's
--        trigger then finds nothing left to void.
--   (4)  every live assignment of his accounts at the school (db/112's
--        player_own_accounts()) ended but `selfaccess` and `guardian` (Kameel,
--        2 Dec 2026: a pupil who has left holds no role there; his own
--        record stays his, and a guardian link is a family's, ended only
--        through db/109's door), each with db/77's audit row (reason "left
--        the school on {date}", no kind: the kind is the office's) and db/77's
--        notice, word for word. Written here rather than by calling
--        role_assignment_end(), whose authority is user.role.assign: the
--        sports administrator holds player.profile.manage and not that, and
--        db/112 already ends this role for a mover with no user.role.assign.
--        His account stays active, app_user.school_id stays.
--   (9)  the school's yes for his own sign-in (db/169's office or enrolled
--        yes), where one stands: closed by a 'lapsed' no, as db/169 records
--        his account ending. So a minor who has left stops signing in on the
--        school's word whether or not he was ever on a side, and a return
--        does not bring the old yes back: a new yes is needed. A guardian's
--        own yes stands while her link is live (§3.6: his record is still
--        his to read).
--   (2)  player.team_code := NULL, dated left_on (app.effective_on, as the
--        move route dates a move): db/08's trigger closes his cricket
--        membership on left_on, db/112's finds no live assignment to carry.
--        player.school_id stays (D8).
--   (1)  every other open membership of his at the school closed on left_on.
--        db/62's deferred CLOSE trigger then dates his guardian links at
--        greatest(left_on, his eighteenth birthday) at the end of the
--        transaction: a minor's parents keep their link until his birthday.
--   (3)  the player_departure row, with the office's choice to tell his
--        parents or not.
--   (8)  the notices, naming no reason and never the note: each guardian live
--        before the act, addressed to her, kind system (§3.3's words),
--        unless the office ticked that it tells them itself; the side's
--        coaching staff, kind system to the side, behind player.roster.read
--        (staff only: no pupil, no parent holds it), naming the fixtures he
--        was taken off. D7 says kind `team` for the second; NOTIFICATIONS
--        D1's closed list has no such kind, and `notice` is a person's post
--        about nobody (D4), so it is `system`, as db/178 kept to the list.
--   (5)  nothing: his availability answers stand (D7 step 5).
-- A check that fires inside the block answers `refused` with its words in
-- `detail`, so the office can see what stopped it.
--
-- ── WHO MAY CALL WHAT (every definer here pins its search_path) ────
--   player_leave(...), player_return(...), player_leave_preview(uuid)
--                                                  scrbrd_app
--   player_departure_office(uuid), player_standing(uuid),
--   player_departure_note(uuid), player_departure_open(uuid,uuid),
--   player_departure_notice_is_mine(uuid)
--                                                  scrbrd_app (policies and
--                                                  reads ask them)
--   match_squad_not_departed(), player_departed_no_side()
--                                                  triggers: nobody
--   match_squad_departure_named_to_caller(uuid,text,uuid),
--   player_leave_guardians(uuid), player_scoring_now(uuid),
--   player_leave_roles(uuid), player_school_signin_yes(uuid)
--                                                  internal: nobody (the
--                                                  trigger and the doors)
-- And none to PUBLIC, nor to a managed host's anon, authenticated or
-- service_role (db/157).
--
-- EXISTING ROWS. Nothing is changed: no boy has a departure, and the new
-- cut reads a departure alone.
--
-- Safe to paste twice: CREATE ... IF NOT EXISTS, CREATE OR REPLACE, policies
-- made only when missing, triggers CREATE OR REPLACE. Nothing shipped is
-- dropped; a development database holding a cut of this file from before
-- 2 Dec 2026 (never pasted) has that cut's functions and policies replaced.
--
-- SCHEMA FIRST. The API built with this calls player_leave(), player_return()
-- and player_departure_note() and reads player_departure; this file goes
-- before it and is in services/api/expected-migrations.json.

SET lock_timeout = '10s';


-- ── 0 · What it needs, and who runs it ─────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('team_membership') IS NULL OR to_regclass('match_squad') IS NULL
     OR to_regclass('lift_seat') IS NULL OR to_regclass('notification') IS NULL
     OR to_regclass('role_assignment_ending') IS NULL OR to_regclass('development_target') IS NULL
     OR to_regclass('disciplinary_record') IS NULL OR to_regclass('load_entry') IS NULL
     OR to_regclass('injury_review') IS NULL
     OR to_regprocedure('player_departed_from(uuid,uuid)') IS NULL OR to_regprocedure('reader_linked_to(uuid)') IS NULL
     OR to_regprocedure('player_own_accounts(uuid)') IS NULL OR to_regprocedure('role_words(text)') IS NULL
     OR to_regprocedure('lift_notify(uuid,uuid,uuid,text,text)') IS NULL
     OR to_regprocedure('lift_notify_family(uuid,uuid,text,text)') IS NULL
     OR to_regprocedure('lift_offer_words(uuid)') IS NULL OR to_regprocedure('lift_lone_fallback(uuid)') IS NULL
     OR to_regprocedure('public_name_consent_set(uuid,boolean,text,uuid,text,date,text)') IS NULL
     OR to_regprocedure('membership_floor_refusal(date,date)') IS NULL OR to_regprocedure('membership_joined_floor()') IS NULL
     OR to_regprocedure('sa_today()') IS NULL OR to_regprocedure('sa_date(timestamptz)') IS NULL
     OR to_regprocedure('pad_scope_guard_install(regclass)') IS NULL
     OR to_regprocedure('app_is_platform_wide()') IS NULL OR to_regprocedure('app_support_access_id(uuid)') IS NULL
     OR to_regprocedure('pupil_signin_yes_stands(uuid)') IS NULL OR to_regclass('pupil_signin_consent') IS NULL
     OR to_regclass('scoring_session') IS NULL OR to_regprocedure('majority_on(date)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'team_membership'::regclass
                       AND tgname = 'team_membership_closes_guardian_links') THEN
    RAISE EXCEPTION 'db/180: db/62 (the link follows the school), db/70/76 (lifts), db/77 (a role''s end), db/105, db/111, db/112, db/116 (the departed cut), db/117, db/128, db/155, db/22 (support sessions) or db/169 (the sign-in gate) is missing; apply them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/180: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- A cut of this file before 2 Dec 2026 had other arguments and answers,
-- and a "has left" test of its own. Never shipped; dropped here, with the
-- policies that named it, so a development database takes this cut.
DO $older$
BEGIN
  IF to_regprocedure('player_left_school(uuid,uuid)') IS NOT NULL THEN
    DROP POLICY IF EXISTS development_note_departed_cut ON development_note;
    DROP POLICY IF EXISTS development_target_departed_cut ON development_target;
    DROP POLICY IF EXISTS disciplinary_record_departed_cut ON disciplinary_record;
    DROP POLICY IF EXISTS load_entry_departed_cut ON load_entry;
    DROP POLICY IF EXISTS player_departure_read ON player_departure;
    DROP FUNCTION player_left_school(uuid, uuid);
  END IF;
  DROP FUNCTION IF EXISTS player_leave(uuid, date, text, uuid, text, boolean);
  IF to_regprocedure('player_return(uuid,date,text)') IS NOT NULL
     AND position('detail' IN pg_get_function_result(to_regprocedure('player_return(uuid,date,text)'))) = 0 THEN
    DROP FUNCTION player_return(uuid, date, text);
  END IF;
END $older$;


-- ══════════════════════════════════════════════════════════════════
--  1 · The departure (D6)
-- ══════════════════════════════════════════════════════════════════
-- THE OFFICE at a school: player.profile.manage held there through a school
-- role (Kameel, 2 Dec 2026). A holder of any platform-wide role is not the
-- office, whatever else he holds, and nobody is under a support session at
-- the school: the leaving is announced to a family in the office's name, and
-- the note is the office's words about a family. db/104's guard for a
-- coach's notes, and db/57's for a concern.
CREATE OR REPLACE FUNCTION player_departure_office(p_school uuid) RETURNS boolean AS $$
  SELECT p_school IS NOT NULL
     AND app_user_id() IS NOT NULL
     AND NOT app_is_platform_wide()
     AND app_support_access_id(p_school) IS NULL
     AND app_can('player.profile.manage', p_school, NULL::text,
                 '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE TABLE IF NOT EXISTS player_departure (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id           uuid NOT NULL REFERENCES player(id),
  -- His school when he left: player.school_id, which does not move (D8).
  school_id           uuid NOT NULL REFERENCES school(id),
  left_on             date NOT NULL,
  kind                text NOT NULL CHECK (kind IN ('finished', 'moved', 'withdrawn', 'transferred', 'other')),
  -- Only for 'transferred', and then required: a school on SCRBRD, not his own.
  to_school_id        uuid REFERENCES school(id),
  -- The office's words. Never shown to a coach or a parent; not in the
  -- application's column grant (player_departure_note() is the read).
  note                text CHECK (note IS NULL OR length(note) <= 300),
  recorded_by         uuid NOT NULL REFERENCES app_user(id),
  recorded_at         timestamptz NOT NULL DEFAULT now(),
  returned_on         date,
  return_recorded_by  uuid REFERENCES app_user(id),
  returned_at         timestamptz,
  -- This file's bookkeeping (header).
  ended_assignments   uuid[] NOT NULL DEFAULT '{}',
  notice_ids          uuid[] NOT NULL DEFAULT '{}',
  public_name_off     boolean NOT NULL DEFAULT false,
  -- The office's choice (Kameel, 2 Dec 2026): false when it ticked "the
  -- office will tell his parents itself", and the app told them nothing.
  parents_told        boolean NOT NULL DEFAULT true,
  CONSTRAINT player_departure_return_after CHECK (returned_on IS NULL OR returned_on >= left_on),
  CONSTRAINT player_departure_return_whole CHECK ((returned_on IS NULL) = (return_recorded_by IS NULL)
                                                 AND (returned_on IS NULL) = (returned_at IS NULL)),
  CONSTRAINT player_departure_to_school CHECK ((kind = 'transferred') = (to_school_id IS NOT NULL)
                                               AND to_school_id IS DISTINCT FROM school_id)
);
-- A development database with an earlier cut of this table.
ALTER TABLE player_departure ADD COLUMN IF NOT EXISTS parents_told boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS player_departure_one_open ON player_departure (player_id) WHERE returned_on IS NULL;
CREATE INDEX IF NOT EXISTS player_departure_school_idx ON player_departure (school_id, left_on DESC);
-- The guardians' door asks "which departure wrote this notice" per notice.
CREATE INDEX IF NOT EXISTS player_departure_notices_idx ON player_departure USING gin (notice_ids);
COMMENT ON TABLE player_departure IS
  'A pupil leaving the school, and his return (db/180, ACCOUNT_LIFECYCLE D6): a record, never a deletion. Written by player_leave() and player_return() alone; the note is the office''s only.';

ALTER TABLE player_departure ENABLE ROW LEVEL SECURITY;
DO $read$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'player_departure'
                    AND policyname = 'player_departure_read') THEN
    -- The office (player_departure_office(): player.profile.manage held at
    -- the school through a school role; no platform-wide holder, no support
    -- session). Not a coach, not a
    -- parent, not the boy. §8 also names audit.read; READERS Q2 (Kameel,
    -- 21 Oct 2026: "audit.read opens the access log and the audit screen's
    -- own reads and nothing else"), which §8's own dated line asks to be
    -- checked against, is the stricter and governs: the principal and the
    -- DSO read no departure row (the DSO: §3.6, "a departure is not a
    -- concern").
    CREATE POLICY player_departure_read ON player_departure
      FOR SELECT USING (player_departure_office(school_id));
  END IF;
END $read$;
-- A pad credential reads none of it (db/50).
SELECT pad_scope_guard_install('player_departure'::regclass);
-- Read by the application, every column but the note; written by the doors.
REVOKE ALL ON player_departure FROM PUBLIC;
REVOKE ALL ON player_departure FROM scrbrd_app;
GRANT SELECT (id, player_id, school_id, left_on, kind, to_school_id, recorded_by, recorded_at,
              returned_on, return_recorded_by, returned_at, ended_assignments, notice_ids, public_name_off,
              parents_told)
  ON player_departure TO scrbrd_app;


-- ══════════════════════════════════════════════════════════════════
--  2 · The small readers
-- ══════════════════════════════════════════════════════════════════
-- An open departure of this boy from this school. One bit, for the policies.
CREATE OR REPLACE FUNCTION player_departure_open(p_player uuid, p_school uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM player_departure d
                  WHERE d.player_id = p_player AND d.school_id = p_school AND d.returned_on IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- An open departure at his own school (player.school_id), for a table with
-- no school column of its own (player_skill). As the owner, so a reader who
-- cannot read his row still meets the cut.
CREATE OR REPLACE FUNCTION player_left_own_school(p_player uuid) RETURNS boolean AS $$
  SELECT coalesce((SELECT player_departure_open(p.id, p.school_id) FROM player p WHERE p.id = p_player), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Q9's exception: the office at that school, or a live guardian or self
-- link to him (db/116's reader_linked_to()).
CREATE OR REPLACE FUNCTION player_departed_reader_kept(p_player uuid, p_school uuid) RETURNS boolean AS $$
  SELECT player_departure_office(p_school) OR reader_linked_to(p_player)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * D7's view over the departure: 'transferred' (an open departure of that
 * kind), 'departed' (any other open one), 'enrolled' (none). Answered to
 * whoever reads the departure itself (the office) and to him and his live
 * guardians; NULL to anybody else, so it tells a stranger nothing about a
 * child.
 */
CREATE OR REPLACE FUNCTION player_standing(p_player uuid) RETURNS text AS $$
  SELECT CASE
           WHEN p.id IS NULL THEN NULL
           WHEN NOT (player_departure_office(p.school_id) OR reader_linked_to(p.id)) THEN NULL
           ELSE coalesce((SELECT CASE WHEN d.kind = 'transferred' THEN 'transferred' ELSE 'departed' END
                            FROM player_departure d
                           WHERE d.player_id = p.id AND d.returned_on IS NULL), 'enrolled')
         END
    FROM (SELECT 1) one
    LEFT JOIN player p ON p.id = p_player
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The office's note on one departure: the office at the departure's school
-- alone. NULL for everyone else.
CREATE OR REPLACE FUNCTION player_departure_note(p_departure uuid) RETURNS text AS $$
  SELECT d.note FROM player_departure d
   WHERE d.id = p_departure
     AND player_departure_office(d.school_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A notice a departure wrote. The policy below adds "addressed to me".
CREATE OR REPLACE FUNCTION player_departure_notice_is_mine(p_notice uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL
     AND EXISTS (SELECT 1 FROM player_departure d WHERE d.notice_ids @> ARRAY[p_notice])
     AND EXISTS (SELECT 1 FROM notification n WHERE n.id = p_notice AND n.recipient_id = app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DO $door$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification'
                    AND policyname = 'notification_departure') THEN
    -- Her notice reaches her even when the link it was about has ended (an
    -- adult who left takes his parents' links with him that day).
    CREATE POLICY notification_departure ON notification
      FOR SELECT USING (
        kind = 'system' AND recipient_id = app_user_id() AND player_departure_notice_is_mine(id)
      );
  END IF;
END $door$;


-- ══════════════════════════════════════════════════════════════════
--  3 · Q9: a departed boy's notes, ratings, targets, conduct and load
-- ══════════════════════════════════════════════════════════════════
DO $cut$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('development_note',    'development_note_departed_cut',
       'NOT player_departure_open(development_note.player_id, development_note.school_id) OR player_departed_reader_kept(development_note.player_id, development_note.school_id)'),
      ('player_skill',        'player_skill_departed_cut',
       'NOT player_left_own_school(player_skill.player_id) OR player_departed_reader_kept(player_skill.player_id, (SELECT p.school_id FROM player p WHERE p.id = player_skill.player_id))'),
      ('development_target',  'development_target_departed_cut',
       'NOT player_departure_open(development_target.player_id, development_target.school_id) OR player_departed_reader_kept(development_target.player_id, development_target.school_id)'),
      ('disciplinary_record', 'disciplinary_record_departed_cut',
       'NOT player_departure_open(disciplinary_record.player_id, disciplinary_record.school_id) OR player_departed_reader_kept(disciplinary_record.player_id, disciplinary_record.school_id)'),
      ('load_entry',          'load_entry_departed_cut',
       'NOT player_departure_open(load_entry.player_id, load_entry.school_id) OR player_departed_reader_kept(load_entry.player_id, load_entry.school_id)'),
      -- Beside db/116's membership cut, which stays: the departure row too.
      ('injury',              'injury_departure_cut',
       'NOT player_departure_open(injury.player_id, injury.school_id) OR player_departed_reader_kept(injury.player_id, injury.school_id)'),
      ('injury_review',       'injury_review_departure_cut',
       'NOT player_departure_open(injury_review.player_id, injury_review.school_id) OR player_departed_reader_kept(injury_review.player_id, injury_review.school_id)')
    ) AS x(tbl, pol, expr)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = r.tbl AND policyname = r.pol) THEN
      EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR SELECT USING (%s)', r.pol, r.tbl, r.expr);
    END IF;
  END LOOP;
END $cut$;


-- ══════════════════════════════════════════════════════════════════
--  4 · Selection refuses him (D7 step 6), and no side but by return
-- ══════════════════════════════════════════════════════════════════
-- The day in words: "30 November", with the year when it is not this one.
CREATE OR REPLACE FUNCTION departure_day_words(p_on date) RETURNS text AS $$
  SELECT to_char(p_on, 'FMDD FMMonth')
      || CASE WHEN extract(year FROM p_on) = extract(year FROM sa_today()) THEN '' ELSE to_char(p_on, ' YYYY') END
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

-- May the caller be told a boy's name on a refused selection? Only someone
-- who may pick that side (team.select), or the owner with nobody signed in.
-- It changes the words of the refusal, never whether there is one.
CREATE OR REPLACE FUNCTION match_squad_departure_named_to_caller(p_match uuid, p_side text, p_player uuid)
RETURNS boolean AS $$
  SELECT app_user_id() IS NULL
      OR coalesce((SELECT app_can('team.select',
                                  CASE WHEN p_side = 'away' THEN m.away_school_id ELSE m.school_id END,
                                  CASE WHEN p_side = 'away' THEN m.away_team_code ELSE m.team_code END,
                                  p_player, p_match)
                     FROM match m WHERE m.id = p_match), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION match_squad_not_departed() RETURNS trigger AS $$
DECLARE d record; m record;
BEGIN
  -- Taking a boy OUT is always allowed (db/08's rule for every squad trigger).
  IF NEW.withdrawn THEN RETURN NEW; END IF;
  -- An edit of a row he is already on (the batting order, the twelfth man)
  -- is not a selection: only putting him on a sheet is refused.
  IF TG_OP = 'UPDATE' AND NOT OLD.withdrawn
     AND OLD.player_id = NEW.player_id AND OLD.match_id = NEW.match_id THEN
    RETURN NEW;
  END IF;
  -- His row's key-share lock first: player_leave() holds his row for update,
  -- so a selection that began before a leaving committed waits for it, and
  -- the next statement reads the departure the leaving wrote.
  PERFORM 1 FROM player x WHERE x.id = NEW.player_id FOR KEY SHARE;
  SELECT mt.starts_at INTO m FROM match mt WHERE mt.id = NEW.match_id;
  -- A match already begun or played: its sheet is what happened (D8).
  IF NOT FOUND OR m.starts_at <= now() THEN RETURN NEW; END IF;
  SELECT dp.left_on, p.full_name INTO d
    FROM player_departure dp
    JOIN player p ON p.id = dp.player_id
   WHERE dp.player_id = NEW.player_id AND dp.returned_on IS NULL
     -- A fixture on or after the day he left.
     AND sa_date(m.starts_at) >= dp.left_on;
  IF FOUND THEN
    -- His name and the day, only to a caller who may pick that side (or the
    -- owner, with nobody signed in). Anyone else is refused as the insert
    -- policy would refuse him, and learns nothing about the boy.
    IF NOT match_squad_departure_named_to_caller(NEW.match_id, NEW.side, NEW.player_id) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RAISE EXCEPTION '% left the school on % and cannot be selected.', d.full_name, departure_day_words(d.left_on)
      USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = 'match_squad', CONSTRAINT = 'player_departed';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER match_squad_01_not_departed
  BEFORE INSERT OR UPDATE ON match_squad
  FOR EACH ROW EXECUTE FUNCTION match_squad_not_departed();

-- A side for a departed boy only through player_return(), which closes the
-- departure first. The move route and the roster import meet this.
CREATE OR REPLACE FUNCTION player_departed_no_side() RETURNS trigger AS $$
DECLARE d record;
BEGIN
  IF NEW.team_code IS NULL OR NEW.team_code IS NOT DISTINCT FROM OLD.team_code THEN RETURN NEW; END IF;
  SELECT dp.left_on INTO d FROM player_departure dp WHERE dp.player_id = NEW.id AND dp.returned_on IS NULL;
  IF FOUND THEN
    RAISE EXCEPTION '% left the school on %: record that he has come back before he is put on a side.',
      NEW.full_name, departure_day_words(d.left_on)
      USING ERRCODE = 'check_violation', SCHEMA = 'public', TABLE = 'player', CONSTRAINT = 'player_departed';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER player_departed_has_no_side
  BEFORE UPDATE OF team_code ON player
  FOR EACH ROW EXECUTE FUNCTION player_departed_no_side();


-- ══════════════════════════════════════════════════════════════════
--  5 · player_leave() (D7)
-- ══════════════════════════════════════════════════════════════════

-- His guardians whose link is live and verified today: the ones told, and
-- the ones whose "no" the public-pages tick records.
CREATE OR REPLACE FUNCTION player_leave_guardians(p_player uuid) RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT ra.person_id), '{}')
    FROM assignment_subject l
    JOIN role_assignment ra ON ra.id = l.assignment_id AND ra.role = 'guardian' AND ra.active
                           AND (ra.valid_from  IS NULL OR ra.valid_from  <= sa_today())
                           AND (ra.valid_until IS NULL OR ra.valid_until >  sa_today())
   WHERE l.player_id = p_player AND l.verification_state = 'verified'
     AND l.valid_from <= sa_today() AND (l.valid_until IS NULL OR l.valid_until > sa_today())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Is one of his accounts scoring a match that is live now: holding its
-- scoring token, or a scorer's role for that fixture? Then the leaving
-- waits until the match is over.
CREATE OR REPLACE FUNCTION player_scoring_now(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM scoring_session s JOIN match m ON m.id = s.match_id
                  WHERE s.holder_user_id IN (SELECT player_own_accounts(p_player))
                    AND s.state <> 'idle' AND m.status = 'live')
      OR EXISTS (SELECT 1 FROM role_assignment a JOIN match m ON m.id = a.fixture_id
                  WHERE a.person_id IN (SELECT player_own_accounts(p_player))
                    AND a.role = 'scorer' AND a.active AND m.status = 'live')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The roles a leaving ends: every live assignment of his accounts at the
-- school but his own record (selfaccess) and a family's link (guardian).
CREATE OR REPLACE FUNCTION player_leave_roles(p_player uuid)
RETURNS SETOF role_assignment AS $$
  SELECT x.* FROM role_assignment x
    JOIN player p ON p.id = p_player
   WHERE x.active AND x.school_id = p.school_id
     AND x.role NOT IN ('selfaccess', 'guardian')
     AND x.person_id IN (SELECT player_own_accounts(p.id))
   ORDER BY x.created_at, x.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A school's yes for his own sign-in (db/169: the office's or the enrolled
-- stamp) standing now.
CREATE OR REPLACE FUNCTION player_school_signin_yes(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_signin_consent y
                  WHERE y.player_id = p_player AND y.answer = 'yes' AND y.how IN ('office', 'enrolled')
                    AND pupil_signin_yes_stands(y.id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What the leaving sheet says before the tap, to the office alone (NULL to
 * anyone else, and for an id that is nobody's):
 *   roles           the roles that will end, each {role, team, words}
 *   scoringNow      he is scoring a live match: the leaving waits
 *   publicNameTick  'ok' | 'not_permitted' (no guardian.link.manage) |
 *                   'adult' (eighteen: his name is his own to change) |
 *                   'no_guardian' (no live verified guardian: nothing would
 *                   come off); the tick is offered only on 'ok'
 *   signinYesEnds   a school's yes for his own sign-in ends with it (a minor)
 */
CREATE OR REPLACE FUNCTION player_leave_preview(p_player uuid) RETURNS jsonb AS $$
DECLARE p player%ROWTYPE; v_today date := sa_today();
BEGIN
  SELECT * INTO p FROM player x WHERE x.id = p_player;
  IF NOT FOUND OR NOT player_departure_office(p.school_id) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'roles', (SELECT coalesce(jsonb_agg(jsonb_build_object('role', r.role, 'team', r.team_code, 'words', role_words(r.role))
                                        ORDER BY r.created_at, r.id), '[]')
                FROM player_leave_roles(p.id) r),
    'scoringNow', player_scoring_now(p.id),
    'publicNameTick', CASE
        WHEN NOT app_can('guardian.link.manage', p.school_id, '*'::text,
                         '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
          THEN 'not_permitted'
        WHEN p.born IS NULL OR majority_on(p.born) <= v_today THEN 'adult'
        WHEN cardinality(player_leave_guardians(p.id)) = 0 THEN 'no_guardian'
        ELSE 'ok' END,
    'signinYesEnds', p.born IS NOT NULL AND majority_on(p.born) > v_today AND player_school_signin_yes(p.id));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION player_leave(
  p_player          uuid,
  p_left_on         date,
  p_kind            text,
  p_to_school       uuid,
  p_note            text,
  p_public_name_off boolean DEFAULT false,
  p_tell_parents    boolean DEFAULT true
) RETURNS TABLE (ok boolean, reason text, departure_id uuid, detail text) AS $$
#variable_conflict use_column
DECLARE
  v_me       uuid := app_user_id();
  v_today    date := sa_today();
  p          player%ROWTYPE;
  v_school   text;
  v_note     text := nullif(btrim(coalesce(p_note, '')), '');
  v_kind     text := lower(btrim(coalesce(p_kind, '')));
  v_id       uuid := gen_random_uuid();
  v_guards   uuid[];
  v_ended    uuid[] := '{}';
  v_notices  uuid[] := '{}';
  v_notice   uuid;
  v_eff      text;
  v_day      text;
  v_words    text;
  v_sheets   text;
  v_off      boolean := coalesce(p_public_name_off, false);
  v_tell     boolean := coalesce(p_tell_parents, true);
  v_msg      text;
  g          uuid;
  a          role_assignment%ROWTYPE;
  s          record;
  r          record;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::uuid, NULL::text; RETURN; END IF;

  -- Authority FIRST: a stranger, or an id that is nobody's, learns nothing.
  SELECT * INTO p FROM player x WHERE x.id = p_player FOR UPDATE;
  IF NOT FOUND OR NOT player_departure_office(p.school_id) THEN
    RETURN QUERY SELECT false, 'not_permitted', NULL::uuid, NULL::text; RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL) THEN
    RETURN QUERY SELECT false, 'already_left', NULL::uuid, NULL::text; RETURN;
  END IF;
  -- Q4: up to 30 days back (Monday's record of Friday), never ahead.
  IF p_left_on IS NULL THEN RETURN QUERY SELECT false, 'left_on_required', NULL::uuid, NULL::text; RETURN; END IF;
  IF p_left_on > v_today THEN RETURN QUERY SELECT false, 'left_on_in_future', NULL::uuid, NULL::text; RETURN; END IF;
  IF p_left_on < v_today - 30 THEN RETURN QUERY SELECT false, 'left_on_too_early', NULL::uuid, NULL::text; RETURN; END IF;
  IF v_kind NOT IN ('finished', 'moved', 'withdrawn', 'transferred', 'other') THEN
    RETURN QUERY SELECT false, 'kind_not_allowed', NULL::uuid, NULL::text; RETURN;
  END IF;
  IF v_kind = 'transferred' AND p_to_school IS NULL THEN
    RETURN QUERY SELECT false, 'to_school_required', NULL::uuid, NULL::text; RETURN;
  END IF;
  IF v_kind <> 'transferred' AND p_to_school IS NOT NULL THEN
    RETURN QUERY SELECT false, 'to_school_not_for_kind', NULL::uuid, NULL::text; RETURN;
  END IF;
  IF p_to_school IS NOT NULL
     AND (p_to_school = p.school_id
          OR NOT EXISTS (SELECT 1 FROM school sc WHERE sc.id = p_to_school AND sc.kind = 'school')) THEN
    RETURN QUERY SELECT false, 'to_school_unknown', NULL::uuid, NULL::text; RETURN;
  END IF;
  IF length(coalesce(v_note, '')) > 300 THEN RETURN QUERY SELECT false, 'note_too_long', NULL::uuid, NULL::text; RETURN; END IF;
  -- A side he joined after that day cannot be closed on it.
  IF EXISTS (SELECT 1 FROM team_membership m
              WHERE m.player_id = p.id AND m.school_id = p.school_id AND m.left_on IS NULL
                AND m.joined_on > p_left_on) THEN
    RETURN QUERY SELECT false, 'left_before_joining', NULL::uuid, NULL::text; RETURN;
  END IF;
  -- His guardians whose link is live now, before anything moves.
  v_guards := player_leave_guardians(p.id);
  -- §7: the "no" is the office's link-manager's (db/47's office path).
  IF v_off AND NOT app_can('guardian.link.manage', p.school_id, '*'::text,
                           '00000000-0000-0000-0000-000000000000'::uuid,
                           '00000000-0000-0000-0000-000000000000'::uuid) THEN
    RETURN QUERY SELECT false, 'public_name_not_permitted', NULL::uuid, NULL::text; RETURN;
  END IF;
  -- From eighteen his name on public pages is his own to change (C6), and
  -- with no live guardian there is no "no" to record: nothing would come off.
  IF v_off AND (p.born IS NULL OR majority_on(p.born) <= v_today OR cardinality(v_guards) = 0) THEN
    RETURN QUERY SELECT false, 'public_name_off_not_possible', NULL::uuid, NULL::text; RETURN;
  END IF;
  -- Never mid-match: he is scoring a live match.
  IF player_scoring_now(p.id) THEN
    RETURN QUERY SELECT false, 'scoring_now', NULL::uuid, NULL::text; RETURN;
  END IF;

  SELECT sc.name INTO v_school FROM school sc WHERE sc.id = p.school_id;
  v_school := coalesce(nullif(btrim(v_school), ''), 'the school');
  v_day := to_char(p_left_on, 'FMDD FMMonth YYYY');

  BEGIN
    -- (10) The tick: the office's "no" for each live guardian, while he is
    -- still at school. Wording 'public-names-2026-10' (apps/web/src/views/
    -- publicname.jsx PUBLIC_NAME_VERSION); a "no" needs no signature.
    IF v_off THEN
      FOREACH g IN ARRAY v_guards LOOP
        SELECT * INTO r FROM public_name_consent_set(p.id, false, 'public-names-2026-10', g,
                                                     'departure', p_left_on, NULL::text) c;
        IF NOT coalesce(r.ok, false) THEN
          RAISE EXCEPTION 'public_name_%', coalesce(r.reason, 'refused') USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
    END IF;

    -- (6) Off the sheets of fixtures on or after that day, still to come;
    -- the fixtures named for his side's staff.
    WITH w AS (
      UPDATE match_squad q SET withdrawn = true
        FROM match m
       WHERE m.id = q.match_id AND q.player_id = p.id AND NOT q.withdrawn
         AND sa_date(m.starts_at) >= p_left_on AND m.starts_at > now()
      RETURNING m.opponent, m.starts_at)
    SELECT string_agg(coalesce(nullif(btrim(w.opponent), ''), 'a fixture') || ' on '
                      || to_char(sa_date(w.starts_at), 'FMDD FMMonth'), '; ' ORDER BY w.starts_at)
      INTO v_sheets FROM w;

    -- (7) His seats on those fixtures: void, the driver and the asker told
    -- (db/117's words for the driver; the family's say why in one fact,
    -- never the kind or the note, and not even that when the office tells
    -- his parents itself).
    FOR s IN SELECT ls.id, ls.offer_id
               FROM lift_seat ls
               JOIN match m ON m.id = ls.match_id
              WHERE ls.player_id = p.id AND ls.school_id = p.school_id
                AND ls.state IN ('requested', 'invited', 'confirmed')
                AND ls.boarded_at IS NULL
                AND sa_date(m.starts_at) >= p_left_on
                AND m.starts_at > now()
              ORDER BY m.starts_at, ls.id
              FOR UPDATE OF ls LOOP
      UPDATE lift_seat SET state = 'void', ended_at = now(), ended_by = v_me WHERE id = s.id;
      PERFORM lift_notify(s.offer_id, (SELECT x.driver_id FROM lift_offer x WHERE x.id = s.offer_id), NULL,
        'A seat was withdrawn', lift_offer_words(s.offer_id) || ': a seat is no longer confirmed and has been withdrawn.');
      PERFORM lift_notify_family(s.offer_id, p.id, 'A seat on a lift was withdrawn',
        lift_offer_words(s.offer_id) || CASE WHEN v_tell
          THEN ': his seat has been withdrawn, because he is no longer at the school.'
          ELSE ': his seat has been withdrawn.' END);
      PERFORM lift_lone_fallback(s.offer_id);
    END LOOP;

    -- (9) A school's yes for his own sign-in, where one stands: closed, as
    -- db/169 closes it when his account ends. Before (2) and (1), while he
    -- is still at school and the yes still stands to be closed.
    INSERT INTO pupil_signin_consent (player_id, answer, how, given_by_name)
    SELECT p.id, 'no', 'lapsed', 'He left the school'
     WHERE player_school_signin_yes(p.id);

    -- (4) Every role of his accounts at the school but his own record and a
    -- family's link, ended with db/77's row and notice.
    FOR a IN SELECT x.* FROM role_assignment x
              WHERE x.id IN (SELECT y.id FROM player_leave_roles(p.id) y)
              ORDER BY x.created_at, x.id
              FOR UPDATE OF x LOOP
      UPDATE role_assignment SET active = false WHERE id = a.id;
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id, recipient_id)
      VALUES (p.school_id, NULL, 'school', 'system', 'medium', 'A role of yours has ended',
              'Your ' || role_words(a.role) || ' role'
                || CASE WHEN a.team_code IS NOT NULL THEN ' (' || a.team_code || ')' ELSE '' END
                || ' at ' || v_school
                || ' ended on ' || to_char(v_today, 'FMDD FMMonth YYYY')
                || '. If you did not expect this, ask the school office.',
              'news.read', false, 'system', a.id, a.person_id)
      RETURNING id INTO v_notice;
      -- The reason names the day and not the kind: the kind is the office's.
      INSERT INTO role_assignment_ending (assignment_id, person_id, role, school_id, team_code,
                                          reason, ended_by, notice_id)
      VALUES (a.id, a.person_id, a.role, a.school_id, a.team_code,
              'left the school on ' || v_day, v_me, v_notice);
      v_ended := v_ended || a.id;
    END LOOP;

    -- (2) No side, dated the day he left (db/08's trigger closes the
    -- membership on it). The setting is put back as it was found.
    v_eff := current_setting('app.effective_on', true);
    PERFORM set_config('app.effective_on', p_left_on::text, true);
    UPDATE player SET team_code = NULL WHERE id = p.id;
    PERFORM set_config('app.effective_on', coalesce(v_eff, ''), true);

    -- (1) Every other open membership at the school, closed on that day.
    -- db/62's deferred CLOSE trigger dates his guardian links at commit.
    UPDATE team_membership SET left_on = p_left_on
     WHERE player_id = p.id AND school_id = p.school_id AND left_on IS NULL;

    -- (3) The record.
    INSERT INTO player_departure (id, player_id, school_id, left_on, kind, to_school_id, note,
                                  recorded_by, ended_assignments, public_name_off, parents_told)
    VALUES (v_id, p.id, p.school_id, p_left_on, v_kind, p_to_school, v_note, v_me, v_ended,
            v_off AND cardinality(v_guards) > 0, v_tell);

    -- (8) The notices: no reason, never the note.
    -- About him (subject_person_id), so db/176's terms gate holds it from a
    -- guardian who has not agreed to the terms, as every notice about him is.
    IF v_tell THEN
      v_words := 'The school office recorded that ' || p.full_name || ' left ' || v_school || ' on ' || v_day
              || '. His record there stays yours to read.';
      FOREACH g IN ARRAY v_guards LOOP
        INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                  required_capability, is_public, subject_kind, subject_id, recipient_id,
                                  subject_person_id)
        VALUES (p.school_id, NULL, 'school', 'system', 'medium', 'Recorded as having left ' || v_school, v_words,
                'news.read', false, 'system', v_id, g, p.id)
        RETURNING id INTO v_notice;
        v_notices := v_notices || v_notice;
      END LOOP;
    END IF;
    IF p.team_code IS NOT NULL THEN
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id)
      VALUES (p.school_id, p.team_code, 'team', 'system', 'medium', 'Off the ' || p.team_code || ' list',
              p.full_name || ' has left the school; he is off the ' || p.team_code || ' list.'
                || CASE WHEN v_sheets IS NOT NULL THEN ' He was taken off the team sheet for: ' || v_sheets || '.' ELSE '' END,
              'player.roster.read', false, 'system', v_id)
      RETURNING id INTO v_notice;
      v_notices := v_notices || v_notice;
    END IF;
    UPDATE player_departure SET notice_ids = v_notices WHERE id = v_id;
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      RETURN QUERY SELECT false, SQLERRM, NULL::uuid, NULL::text; RETURN;
    WHEN check_violation THEN
      -- The office reads everything a check here could name.
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RETURN QUERY SELECT false, 'refused', NULL::uuid, v_msg; RETURN;
  END;

  RETURN QUERY SELECT true, NULL::text, v_id, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  6 · player_return() (D7's return)
-- ══════════════════════════════════════════════════════════════════
/**
 * He has come back. Refusals: not_signed_in · not_permitted · not_departed ·
 * team_required · joined_on_required · joined_on_in_future ·
 * joined_on_too_early (more than 30 days back: stricter than the design,
 * which is silent; a backdated return reopens reads for the days between) ·
 * joined_before_left · joined_before_season (db/117's floor).
 * Then: the departure closed; his side set, dated joined_on (db/08 opens the
 * membership; db/62's deferred OPEN trigger re-opens the guardian links that
 * end on his birthday, and no other); the `player` role the departure ended
 * appointed again at the new side, in the row the grant door writes
 * (role_request_grant_as(): person, role, school, side; no season or dates
 * carried over; db/01 never reactivates), and only for an account that is
 * STILL HIS (db/112's player_own_accounts() today: an account found since
 * not to be him gets nothing), is active, and has no live `player` role
 * there. No other role the leaving ended comes back: a scorer's or a
 * driver's is the office's to grant again. A yes for his own sign-in does
 * not come back either: the leaving closed the school's, and a new one is
 * needed. The same player row: nothing was duplicated by leaving.
 */
CREATE OR REPLACE FUNCTION player_return(p_player uuid, p_joined_on date, p_team text)
RETURNS TABLE (ok boolean, reason text, detail text) AS $$
#variable_conflict use_column
DECLARE
  v_me    uuid := app_user_id();
  v_today date := sa_today();
  v_team  text := nullif(btrim(coalesce(p_team, '')), '');
  p       player%ROWTYPE;
  d       player_departure%ROWTYPE;
  a       role_assignment%ROWTYPE;
  x       uuid;
  v_eff   text;
  v_msg   text;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::text; RETURN; END IF;
  SELECT * INTO p FROM player y WHERE y.id = p_player FOR UPDATE;
  IF NOT FOUND OR NOT player_departure_office(p.school_id) THEN
    RETURN QUERY SELECT false, 'not_permitted', NULL::text; RETURN;
  END IF;
  SELECT * INTO d FROM player_departure z WHERE z.player_id = p.id AND z.returned_on IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_departed', NULL::text; RETURN; END IF;
  IF v_team IS NULL OR length(v_team) > 20 THEN RETURN QUERY SELECT false, 'team_required', NULL::text; RETURN; END IF;
  IF p_joined_on IS NULL THEN RETURN QUERY SELECT false, 'joined_on_required', NULL::text; RETURN; END IF;
  IF p_joined_on > v_today THEN RETURN QUERY SELECT false, 'joined_on_in_future', NULL::text; RETURN; END IF;
  IF p_joined_on < v_today - 30 THEN RETURN QUERY SELECT false, 'joined_on_too_early', NULL::text; RETURN; END IF;
  IF p_joined_on < d.left_on THEN RETURN QUERY SELECT false, 'joined_before_left', NULL::text; RETURN; END IF;
  IF membership_floor_refusal(p_joined_on, membership_joined_floor()) IS NOT NULL THEN
    RETURN QUERY SELECT false, 'joined_before_season', NULL::text; RETURN;
  END IF;

  BEGIN
    UPDATE player_departure
       SET returned_on = p_joined_on, return_recorded_by = v_me, returned_at = now()
     WHERE id = d.id;

    v_eff := current_setting('app.effective_on', true);
    PERFORM set_config('app.effective_on', p_joined_on::text, true);
    UPDATE player SET team_code = v_team WHERE id = p.id;
    PERFORM set_config('app.effective_on', coalesce(v_eff, ''), true);

    FOREACH x IN ARRAY d.ended_assignments LOOP
      SELECT * INTO a FROM role_assignment r WHERE r.id = x;
      CONTINUE WHEN NOT FOUND OR a.role <> 'player';
      -- Still his, today, and active: the grant door's own questions.
      CONTINUE WHEN a.person_id NOT IN (SELECT player_own_accounts(p.id));
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = a.person_id AND u.active);
      CONTINUE WHEN EXISTS (SELECT 1 FROM role_assignment b
                             WHERE b.person_id = a.person_id AND b.role = 'player' AND b.active
                               AND b.school_id = p.school_id);
      INSERT INTO role_assignment (person_id, role, school_id, team_code)
      VALUES (a.person_id, 'player', p.school_id, v_team);
    END LOOP;
  EXCEPTION
    WHEN check_violation THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RETURN QUERY SELECT false, 'refused', v_msg; RETURN;
  END;

  RETURN QUERY SELECT true, NULL::text, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  7 · Who may call what
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE
  f text; r text;
  v_doors    text[] := ARRAY['player_leave(uuid,date,text,uuid,text,boolean,boolean)', 'player_return(uuid,date,text)',
                             'player_leave_preview(uuid)', 'player_departure_office(uuid)',
                             'player_standing(uuid)', 'player_departure_note(uuid)',
                             'player_departure_open(uuid,uuid)',
                             'player_left_own_school(uuid)', 'player_departed_reader_kept(uuid,uuid)',
                             'player_departure_notice_is_mine(uuid)', 'departure_day_words(date)'];
  v_internal text[] := ARRAY['match_squad_not_departed()', 'player_departed_no_side()',
                             'match_squad_departure_named_to_caller(uuid,text,uuid)',
                             'player_leave_guardians(uuid)', 'player_scoring_now(uuid)',
                             'player_leave_roles(uuid)', 'player_school_signin_yes(uuid)'];
BEGIN
  FOREACH f IN ARRAY v_doors LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f::regprocedure);
  END LOOP;
  FOREACH f IN ARRAY v_internal LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM scrbrd_app', f::regprocedure);
  END LOOP;
  -- A managed host's API roles (db/157).
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON player_departure FROM %I', r);
      FOREACH f IN ARRAY v_doors || v_internal LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r);
      END LOOP;
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  8 · What this file promised, checked in the same paste
-- ══════════════════════════════════════════════════════════════════
-- The behaviour is asserted live in db/99 §155.
DO $check$
DECLARE t text; f text;
BEGIN
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'player_departure'::regclass) THEN
    RAISE EXCEPTION 'db/180: player_departure is not under row security';
  END IF;
  IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'player_departure'::regclass AND p.polpermissive) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'player_departure'::regclass
                       AND p.polname = 'player_departure_read' AND p.polcmd = 'r' AND p.polpermissive) THEN
    RAISE EXCEPTION 'db/180: player_departure has a permissive policy other than its read';
  END IF;
  IF has_column_privilege('scrbrd_app', 'player_departure', 'note', 'SELECT')
     OR NOT has_column_privilege('scrbrd_app', 'player_departure', 'left_on', 'SELECT')
     OR has_table_privilege('scrbrd_app', 'player_departure', 'INSERT')
     OR has_table_privilege('scrbrd_app', 'player_departure', 'UPDATE')
     OR has_table_privilege('scrbrd_app', 'player_departure', 'DELETE')
     OR has_table_privilege('scrbrd_app', 'player_departure', 'TRUNCATE') THEN
    RAISE EXCEPTION 'db/180: the application may read the note, or write player_departure';
  END IF;
  FOREACH t IN ARRAY ARRAY['development_note:development_note_departed_cut', 'player_skill:player_skill_departed_cut',
                           'development_target:development_target_departed_cut',
                           'disciplinary_record:disciplinary_record_departed_cut', 'load_entry:load_entry_departed_cut',
                           'injury:injury_departure_cut', 'injury_review:injury_review_departure_cut'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policy p
                    WHERE p.polrelid = split_part(t, ':', 1)::regclass AND p.polname = split_part(t, ':', 2)
                      AND NOT p.polpermissive AND p.polcmd = 'r') THEN
      RAISE EXCEPTION 'db/180: % is missing its restrictive read cut', t;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'match_squad'::regclass AND g.tgname = 'match_squad_01_not_departed'
                    AND g.tgfoid = 'match_squad_not_departed()'::regprocedure AND g.tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'player'::regclass AND g.tgname = 'player_departed_has_no_side'
                       AND g.tgfoid = 'player_departed_no_side()'::regprocedure AND g.tgenabled = 'O') THEN
    RAISE EXCEPTION 'db/180: a trigger is missing';
  END IF;
  FOREACH f IN ARRAY ARRAY['player_leave(uuid,date,text,uuid,text,boolean,boolean)', 'player_return(uuid,date,text)',
                           'player_leave_preview(uuid)', 'player_departure_office(uuid)',
                           'player_standing(uuid)', 'player_departure_note(uuid)'] LOOP
    IF NOT has_function_privilege('scrbrd_app', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/180: the application cannot call %', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['match_squad_not_departed()', 'player_departed_no_side()', 'player_leave_guardians(uuid)',
                           'match_squad_departure_named_to_caller(uuid,text,uuid)',
                           'player_scoring_now(uuid)', 'player_leave_roles(uuid)', 'player_school_signin_yes(uuid)'] LOOP
    IF has_function_privilege('scrbrd_app', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/180: the application can call %, which is internal', f;
    END IF;
  END LOOP;
  -- The office is never a platform-wide holder or a support session (Kameel,
  -- 2 Dec 2026): every door, read and policy here asks player_departure_office().
  IF position('app_is_platform_wide()' IN pg_get_functiondef('player_departure_office(uuid)'::regprocedure)) = 0
     OR position('app_support_access_id(' IN pg_get_functiondef('player_departure_office(uuid)'::regprocedure)) = 0
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'player_departure'::regclass AND p.polname = 'player_departure_read'
                       AND pg_get_expr(p.polqual, p.polrelid) LIKE '%player_departure_office(%') THEN
    RAISE EXCEPTION 'db/180: the office''s test does not refuse a platform-wide holder or a support session';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc pr
              WHERE pr.oid IN (SELECT unnest(ARRAY['player_leave(uuid,date,text,uuid,text,boolean,boolean)', 'player_return(uuid,date,text)',
                                                   'player_leave_preview(uuid)', 'player_departure_office(uuid)',
                                                   'player_standing(uuid)', 'player_departure_note(uuid)',
                                                   'player_departure_open(uuid,uuid)',
                                                   'player_left_own_school(uuid)', 'player_departed_reader_kept(uuid,uuid)',
                                                   'player_departure_notice_is_mine(uuid)', 'match_squad_not_departed()',
                                                   'player_departed_no_side()', 'player_leave_guardians(uuid)',
                                                   'player_scoring_now(uuid)', 'player_leave_roles(uuid)',
                                                   'player_school_signin_yes(uuid)',
                                                   'match_squad_departure_named_to_caller(uuid,text,uuid)']::regprocedure[]))
                AND (NOT pr.prosecdef OR NOT ('search_path=pg_catalog, public, pg_temp' = ANY (pr.proconfig)))) THEN
    RAISE EXCEPTION 'db/180: a definer here is not a definer with its path pinned';
  END IF;
END $check$;


-- ── 9 · The lock limit back as it was ──────────────────────────────
RESET lock_timeout;
