-- ══════════════════════════════════════════════════════════════════
--  188 · Re-dating a boy, slice 2: what follows a corrected date of
--        birth. The tick for what was seen, one after-step on every
--        change, the office's reopen and settle doors, and eighteen
--        counted only on a confirmed date where a school asks for it
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/REDATING.md §4 (slice 2), status decided: Kameel
-- answered its §9 on 2 Dec 2026, "All as recommended". Each rule below rests
-- on an answer §8 names:
--   * redating-calls Q5 (the reason, and a tick naming what was seen): §4.1
--     `seen`, and the four-argument door's seen_required.
--   * dob172 4 and §9 Q1 (a link's end follows a correction: earlier at
--     once, later on the office's tap): the after-step, §3.2.
--   * redating-calls Q4 (the office, one tap each, from a list): the reopen
--     door and born_followups().
--   * redating-calls Q8 and redteam-173-174 2 (refused for his own guardian):
--     own_child on both new doors.
--   * §9 Q2 (a reopened link keeps her agreement and her yes for his own
--     sign-in while her terms version is the current one): the reopen door,
--     and pupil_signin_yes_stands().
--   * §9 Q5 (too old for a side whose coming sheet names him: taken off at
--     once, listed): the after-step's sheets.
--   * redating-calls Q2 and §9 Q4 (eighteen counts only on a date the office
--     wrote or confirmed, switched per school, on for every school after the
--     pilot's): adult_on() and the sign-in gate.
-- Every name in this file's comments is invented (the design's Rohan Pillay).
-- Safe to run twice.
--
-- ── WHAT MOVES ─────────────────────────────────────────────────────
--   + player_born_change.seen  what the office saw for a correction:
--       id_document, birth_certificate or passport; NULL otherwise.
--   + player_born_change_item  one row per thing a change touched: the
--       change, the boy, his school, `what` (link_moved, link_to_reopen,
--       link_ends_later, sheet_withdrawn, played_over_age, own_stamp_pending,
--       seat_waits, consent_fell, limits_held; this file writes the first
--       five), the thing's id (the link, or the fixture), before and after
--       (a link's end dates), and how the office settled it (reopened,
--       left_ended or seen: who, when, and for left_ended the reason).
--       RLS on, no policy, no privilege; written by the after-step and the
--       two doors alone; it goes with the boy.
--   + school.born_confirm_only  "18 counts only on a confirmed date": true
--       for every school created from this file on, false for each school
--       already here (the pilot's) until the owner switches it. The
--       application may not change it, and a school it creates is created
--       with it on.
--   + adult_on(player)  the day he is 18 as the record may be read for it:
--       majority_on(born), or nothing at a confirm-only school while
--       player_born_confirmed() is false. Owner-only.
--   + born_link_end(player, born, from)  db/62's rule for a guardian link's
--       end, for a given date of birth: open (NULL) while he is at school,
--       otherwise the later of the day he last left a school and his 18th
--       birthday (never before the link began). Owner-only.
--   + born_over_age(born, team, starts)  match_squad_age_eligible()'s own
--       question (db/08 as db/177 left it): over the side's age line on
--       1 January of the match's year. Owner-only.
--   + born_after_change(change)  the after-step (§4.1). Links whose end the
--       old date gave by db/62's rule: one the corrected date ends earlier
--       is shortened at once, its ending row re-dated and keeping its kind
--       (link_moved); one it ends later is not moved (link_ends_later while
--       the old end is ahead, link_to_reopen once it has passed). Sheets:
--       his row on each coming fixture he is now too old for is withdrawn
--       (sheet_withdrawn); a played fixture he is now over the age of is
--       listed and untouched (played_over_age). It never lengthens a link,
--       reopens one, opens an account or restores a consent. Owner-only.
--   ~ player_born_record() (db/173's AFTER trigger), replaced whole,
--       guarded: it records `seen` (the door's app.born_seen) and runs the
--       after-step on every change of a recorded date, by every writer, the
--       owner included, in the same transaction.
--   + player_born_correct(player, born, reason, seen)  the office's door:
--       db/173's three-argument door with the tick. One refusal more,
--       seen_required, when the corrected date makes him 18 today or within
--       60 days and the date before it did not; seen_unknown for a tick
--       that is none of the three.
--   ~ player_born_correct(player, born, reason)  kept, uncallable: EXECUTE
--       taken from the application, as db/109 keeps an old signature (the
--       production paste tool hangs on a statement that removes an object).
--   + born_link_reopen(item)  the office's tap (§3.2): (ok, reason, ends_on).
--       Refuses, one answer each: not_permitted (not the office of his
--       school, or no such open link item); own_child; superseded (a later
--       change of his date made the item moot); not_reopenable (revoked,
--       rejected, her guardian role ended, or a second open link to him);
--       nothing_to_open (db/62's rule gives an end already passed). Writes
--       the end db/62's rule gives today, takes back the ending row as db/62's
--       reopen does (or, for an end with a date, re-dates it with db/109's
--       kind for that end), settles the item. A link that had
--       ended keeps her agreement to the terms while its version is the
--       current one (pupil_signin_terms_version()); otherwise the terms are
--       due, as for any link (§9 Q2).
--   + born_item_settle(item, how, reason)  "Leave it ended" (left_ended:
--       a reason of ten characters; db/109's guardian_link_revoke(), kind
--       'office', when the link is still live) or "Seen" (seen) for an item
--       that needs no act. Refuses not_permitted, own_child,
--       how_not_allowed, superseded, act_required ("Seen" on a link that
--       waits for the office), reason_required, reason_too_long, and
--       guardian_link_revoke()'s own refusals.
--   + born_followups(school, player)  "After a correction": the office's
--       list of open items at its school, a seat first, then links, then
--       the rest, each soonest first. The office's alone.
--   ~ born_links_to_review(school, player) (db/176), replaced whole,
--       guarded: the same columns, read from the open link items, so a link
--       whose end the correction moved stays listed until the office
--       settles it. `ends_on` is the end the old date gave.
--   ~ pupil_signin_in_force() (db/169), replaced whole, guarded: he is 18
--       for his own sign-in by adult_on() (§4.1: slice 2 moves the gate;
--       slice 4 moves the consent doors).
--   ~ pupil_signin_yes_stands() (db/169), replaced whole, guarded: her yes
--       closed by her link ending ('link_ended') stands again once the
--       office has reopened that same link from this list since (§9 Q2).
--       Every other no closes it as before.
--
-- ── WHAT IS NOT HERE ───────────────────────────────────────────────
--   * Notices to anyone (§4.2, §5.2): the words are slice 3's. Nothing in
--     this file tells a parent, the boy, a coach or a driver; the items are
--     the record the notices will be written from.
--   * The consent items (own_stamp_pending, seat_waits, consent_fell) and
--     the consent doors on adult_on(): slice 4. limits_held (§9 Q3) is a
--     kind only.
--   * The audit log's names for the new acts, the access-request pack and
--     retention: slice 5.
--
-- ── ON A LIVE DATABASE ─────────────────────────────────────────────
-- No row of any existing table is changed, and no link moves, by the paste
-- itself: the after-step runs only on a change of a date written after it.
-- school gains a column (false for every school there), player_born_change
-- a column (NULL), and one empty table appears. Between this paste and the
-- API built with it, a correction answers not_permitted (the old door's
-- EXECUTE is taken). Not pasted on production before slice 3 has merged
-- (REDATING.md §4.2), so no link moves with nobody told.
--
-- Every function: SECURITY DEFINER, search_path pinned, REVOKE ALL FROM
-- PUBLIC; the doors GRANT EXECUTE to scrbrd_app by name; nothing to anon,
-- authenticated or service_role (db/157). No BEGIN or COMMIT: paste as one
-- transaction. Needs db/180 (player_leave(), whose link dates the after-step
-- re-dates) and db/176, db/173, db/172, db/169, db/109, db/62. Does not
-- depend on db/187. Its proof is db/99 §168.


-- ── 0a · Ten seconds for a lock, or nothing (db/168's pattern) ──────
SET lock_timeout = '10s';


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL
     OR NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p
                                        WHERE p.oid = 'app_can(text,uuid,text,uuid,uuid)'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/188: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF to_regclass('player_born_change') IS NULL OR to_regprocedure('player_born_record()') IS NULL
     OR to_regprocedure('player_born_correct(uuid,date,text)') IS NULL OR to_regprocedure('player_born_office(uuid)') IS NULL
     OR to_regprocedure('player_born_own_child(uuid)') IS NULL OR to_regprocedure('player_born_confirmed(uuid)') IS NULL
     OR to_regprocedure('born_links_to_review(uuid,uuid)') IS NULL
     OR to_regprocedure('pupil_signin_in_force(uuid)') IS NULL OR to_regprocedure('pupil_signin_yes_stands(uuid)') IS NULL
     OR to_regprocedure('pupil_signin_terms_version()') IS NULL OR to_regprocedure('guardian_link_reopened_since(uuid,timestamptz)') IS NULL
     OR to_regprocedure('guardian_link_revoke(uuid,text,text)') IS NULL OR to_regclass('guardian_link_ending') IS NULL
     OR to_regprocedure('still_at_school(uuid)') IS NULL OR to_regprocedure('majority_on(date)') IS NULL
     OR to_regprocedure('sa_today()') IS NULL OR to_regprocedure('sa_date(timestamptz)') IS NULL
     OR to_regprocedure('audit_person_label(uuid)') IS NULL OR to_regprocedure('player_leave(uuid,date,text,uuid,text,boolean,boolean)') IS NULL THEN
    RAISE EXCEPTION 'db/188: db/172, db/173 (the date''s record), db/176 (the list), db/169 (the gate), db/124, db/109, db/62 or db/180 (player_leave()) is missing; apply them first';
  END IF;
END $guard$;

-- Each body this file replaces whole is the one the file before it left,
-- or this file's own (a second paste). The folded md5, as db/172, db/173
-- and db/176 fold.
CREATE OR REPLACE FUNCTION pg_temp._v188_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;
DROP TABLE IF EXISTS pg_temp._v188_bodies;
CREATE TEMP TABLE _v188_bodies (fn text PRIMARY KEY, was text, mine text, file text);
INSERT INTO _v188_bodies VALUES
  ('player_born_record()',             '9ba26159d30af8fd6d1cdbeb1ebe70aa', 'e9d194c98ab1046f0d6c6c832e986b1f',   'db/173'),
  ('born_links_to_review(uuid,uuid)',  '2fa394b95dba189d9b1e1f64d0071f9c', 'f20a252c74253f60611ace30e5048df2',   'db/176'),
  ('pupil_signin_in_force(uuid)',      '69473a30adde46f23addaf0fcfcaad24', '880755eb2f9d4a4105b9f149e186e7b2',  'db/169'),
  ('pupil_signin_yes_stands(uuid)',    '47a00eea9e89a79d99fbe2bf11ac450e', '0281f9a6141372ef7e5d30e74e4d396c',   'db/169');
DO $bodies$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM _v188_bodies LOOP
    v := pg_temp._v188_fold(r.fn);
    IF v IS NULL OR v NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/188: % is neither %''s nor this file''s (md5 % of its folded body); look before replacing it',
        r.fn, r.file, v;
    END IF;
  END LOOP;
END $bodies$;


-- ── 1 · What the office saw (Q5) ───────────────────────────────────
ALTER TABLE player_born_change ADD COLUMN IF NOT EXISTS seen text;
ALTER TABLE player_born_change DROP CONSTRAINT IF EXISTS player_born_change_seen;
ALTER TABLE player_born_change ADD CONSTRAINT player_born_change_seen
  CHECK (seen IS NULL OR (seen IN ('id_document', 'birth_certificate', 'passport') AND how IN ('correction', 'capture')));


-- ── 2 · What a change touched (§4.1) ───────────────────────────────
CREATE TABLE IF NOT EXISTS player_born_change_item (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  change_id    uuid NOT NULL REFERENCES player_born_change(id) ON DELETE CASCADE,
  -- It goes with the boy (§4.1, §7): his row's erasure takes it.
  player_id    uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  -- The school of the change: its office settles it, and no other.
  school_id    uuid,
  what         text NOT NULL CONSTRAINT player_born_change_item_what
               CHECK (what IN ('link_moved', 'link_to_reopen', 'link_ends_later', 'sheet_withdrawn', 'played_over_age',
                               'own_stamp_pending', 'seat_waits', 'consent_fell', 'limits_held')),
  -- The thing: a guardian link (assignment_subject.id) for a link item, the
  -- fixture (match.id) for a sheet item. No foreign key: the record of what
  -- followed outlives a fixture's or a link's row.
  thing_id     uuid NOT NULL,
  -- A link's end before and after (the end the corrected date gives).
  before_on    date,
  after_on     date,
  at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  settled_at   timestamptz,
  settled_by   uuid,
  settled_how  text CONSTRAINT player_born_change_item_how CHECK (settled_how IN ('reopened', 'left_ended', 'seen')),
  -- "Leave it ended": the office's words, ten characters at least. The
  -- office's alone, never to a parent, the boy or the public.
  settled_reason text,
  CONSTRAINT player_born_change_item_settled
    CHECK ((settled_at IS NULL) = (settled_how IS NULL) AND (settled_how IS NULL) = (settled_by IS NULL)),
  CONSTRAINT player_born_change_item_reason
    CHECK (settled_reason IS NULL OR (settled_how = 'left_ended' AND char_length(btrim(settled_reason)) BETWEEN 10 AND 2000))
);
CREATE INDEX IF NOT EXISTS player_born_change_item_player ON player_born_change_item (player_id, at);
CREATE INDEX IF NOT EXISTS player_born_change_item_school ON player_born_change_item (school_id) WHERE settled_at IS NULL;
-- pupil_signin_yes_stands() asks this of a link that ended.
CREATE INDEX IF NOT EXISTS player_born_change_item_reopened ON player_born_change_item (thing_id) WHERE settled_how = 'reopened';
ALTER TABLE player_born_change_item ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON player_born_change_item FROM PUBLIC;
REVOKE ALL ON player_born_change_item FROM scrbrd_app;


-- ── 3 · Eighteen on a confirmed date, per school (Q2, §9 Q4) ───────
-- Added false, so every school already here (the pilot's) keeps counting
-- the date on record; then on by default for every school created after.
ALTER TABLE school ADD COLUMN IF NOT EXISTS born_confirm_only boolean NOT NULL DEFAULT false;
ALTER TABLE school ALTER COLUMN born_confirm_only SET DEFAULT true;
COMMENT ON COLUMN school.born_confirm_only IS
  'db/188 (REDATING.md §4.1, Kameel 2 Dec 2026): a boy here is 18 for the doors that read adult_on() only on a date of birth the school office wrote or confirmed. On for every school created after db/188; off for the schools before it until the owner switches it. The application cannot change it.';

-- The owner's switch: the application neither changes it nor creates a
-- school without it (the login, as db/172 reads it: no definer changes it).
CREATE OR REPLACE FUNCTION school_born_confirm_only_kept() RETURNS trigger AS $$
BEGIN
  IF current_user = 'scrbrd_app' OR session_user = 'scrbrd_app' OR app_user_id() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.born_confirm_only := true;
    ELSIF NEW.born_confirm_only IS DISTINCT FROM OLD.born_confirm_only THEN
      RAISE EXCEPTION 'born_confirm_only_is_the_owners'
        USING ERRCODE = 'insufficient_privilege',
              HINT = 'Whether eighteen counts only on a confirmed date is switched by SCRBRD, not from the application.';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION school_born_confirm_only_kept() FROM PUBLIC;
DROP TRIGGER IF EXISTS school_born_confirm_only_kept ON school;
CREATE TRIGGER school_born_confirm_only_kept
  BEFORE INSERT OR UPDATE OF born_confirm_only ON school
  FOR EACH ROW EXECUTE FUNCTION school_born_confirm_only_kept();

-- The day he is 18, as the record may be read for it. NULL: not known, or
-- not yet counted (a confirm-only school, a date the office has not written
-- or confirmed). One function for every door that reads 18 (§9 Q4).
CREATE OR REPLACE FUNCTION adult_on(p_player uuid) RETURNS date AS $$
DECLARE v_born date; v_only boolean;
BEGIN
  SELECT p.born, coalesce(s.born_confirm_only, false) INTO v_born, v_only
    FROM player p LEFT JOIN school s ON s.id = p.school_id WHERE p.id = p_player;
  IF v_born IS NULL THEN RETURN NULL; END IF;
  IF v_only AND NOT player_born_confirmed(p_player) THEN RETURN NULL; END IF;
  RETURN majority_on(v_born);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION adult_on(uuid) FROM PUBLIC;


-- ── 4 · db/62's rule, and the side's age line, for a given date ────
-- db/62: a guardian link is open while he is at school (still_at_school(),
-- db/60); otherwise it ends on the later of the day he left and his 18th
-- birthday, never before the link began (guardian_links_close_on_leaving());
-- a club member's on his 18th birthday (guardian_link_establish()). The day
-- he left: his last school membership's left_on.
CREATE OR REPLACE FUNCTION born_link_end(p_player uuid, p_born date, p_from date) RETURNS date AS $$
DECLARE v_left date;
BEGIN
  IF p_born IS NULL OR still_at_school(p_player) THEN RETURN NULL; END IF;
  SELECT max(m.left_on) INTO v_left
    FROM team_membership m JOIN school s ON s.id = m.school_id AND s.kind = 'school'
   WHERE m.player_id = p_player AND m.left_on IS NOT NULL;
  -- greatest() passes over a NULL: a club member's is his birthday.
  RETURN greatest(v_left, majority_on(p_born), p_from);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_link_end(uuid, date, date) FROM PUBLIC;

-- match_squad_age_eligible()'s question (db/08, the age as db/177 reads
-- it): over the age line of the fixture's side (U9 to U16; an open side and
-- a band above U16 have none here) on 1 January of the match's year.
CREATE OR REPLACE FUNCTION born_over_age(p_born date, p_team text, p_starts timestamptz) RETURNS boolean AS $$
DECLARE v_limit int;
BEGIN
  IF p_born IS NULL OR p_team IS NULL OR p_starts IS NULL THEN RETURN false; END IF;
  v_limit := NULLIF(substring(p_team FROM '^U([0-9]{1,2})'), '')::int;
  IF v_limit IS NULL OR v_limit > 16 THEN RETURN false; END IF;
  RETURN extract(year FROM age(make_date(extract(year FROM p_starts)::int, 1, 1)::timestamp, p_born::timestamp))::int > v_limit;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_over_age(date, text, timestamptz) FROM PUBLIC;

-- Did a later change of his date make this item moot (a link item: each
-- change works his links out afresh)?
CREATE OR REPLACE FUNCTION born_item_superseded(p_item uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM player_born_change_item i
      JOIN player_born_change c ON c.id = i.change_id
      JOIN player_born_change w ON w.player_id = i.player_id AND w.how <> 'confirmed' AND w.at > c.at
     WHERE i.id = p_item AND i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later'))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_item_superseded(uuid) FROM PUBLIC;

-- Has the office reopened this link from the list since p_at (§9 Q2)?
CREATE OR REPLACE FUNCTION born_link_reopened_after(p_link uuid, p_at timestamptz) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM player_born_change_item i
                  WHERE i.thing_id = p_link AND i.settled_how = 'reopened' AND i.settled_at > p_at
                    AND i.what IN ('link_to_reopen', 'link_ends_later'))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_link_reopened_after(uuid, timestamptz) FROM PUBLIC;


-- ── 5 · The after-step (§4.1) ──────────────────────────────────────
-- For one change of a recorded date (was and became both dates). Rule 1:
-- what narrows follows at once; rule 2: what widens waits for the office's
-- tap, listed. It never lengthens a link, reopens one, opens an account or
-- restores a consent.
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
                                     AND w.what IN ('link_to_reopen', 'link_ends_later') AND w.before_on = l.valid_until));
    IF v_new < l.valid_until THEN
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


-- ── 6 · The record, and the after-step in its transaction ─────────
-- db/173's, with `seen` (the door's app.born_seen, for its one UPDATE) and
-- the after-step on every change of a recorded date, the owner's included.
CREATE OR REPLACE FUNCTION player_born_record() RETURNS trigger AS $$
DECLARE v_me uuid := app_user_id(); v_how text; v_was date; v_change uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.born IS NULL THEN RETURN NULL; END IF;
  ELSE
    IF NEW.born IS NOT DISTINCT FROM OLD.born THEN RETURN NULL; END IF;
    v_was := OLD.born;
  END IF;
  v_how := CASE WHEN v_me IS NULL THEN 'owner'
                WHEN current_setting('app.born_how', true) = 'import' THEN 'import'
                WHEN v_was IS NULL THEN 'capture'
                ELSE 'correction' END;
  -- A correction's reason is the door's (app.born_reason, set for its one
  -- UPDATE); the check refuses an application correction without one.
  INSERT INTO player_born_change (player_id, school_id, was, became, how, by_id, by_name, reason, by_office, seen)
  VALUES (NEW.id, NEW.school_id, v_was, NEW.born, v_how,
          v_me, CASE WHEN v_me IS NOT NULL THEN audit_person_label(v_me) END,
          CASE WHEN v_how = 'correction' THEN nullif(current_setting('app.born_reason', true), '') END,
          -- His school's office, and not his own guardian (Q8); an import's
          -- line only under the office's tick (Kameel, 26 Nov 2026, Q1:
          -- app.born_ticked, set by the import for that line alone).
          v_me IS NOT NULL AND coalesce(player_born_office(NEW.school_id), false) AND NOT player_born_own_child(NEW.id)
          AND (v_how <> 'import' OR coalesce(current_setting('app.born_ticked', true), '') = 'on'),
          -- db/188 (Q5): what the office saw, the door's alone.
          CASE WHEN v_how IN ('correction', 'capture') THEN nullif(current_setting('app.born_seen', true), '') END)
  RETURNING id INTO v_change;
  -- db/188 (REDATING.md §4.1): what follows a change of a recorded date.
  IF v_was IS NOT NULL THEN
    PERFORM born_after_change(v_change);
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION player_born_record() FROM PUBLIC;
-- The trigger itself is db/173's, unchanged (AFTER INSERT OR UPDATE OF born).


-- ── 7 · The office's door, with the tick (Q5) ──────────────────────
-- db/173's door, with what was seen. seen_required: the corrected date makes
-- him 18 today or within 60 days (db/173's window) and the date before it
-- did not.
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
  -- Q8: an office person who is his own guardian does not correct his date.
  IF player_born_own_child(p_player) THEN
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
  -- db/188 (Q5): a date that makes him 18 today or within 60 days, where the
  -- one before it did not, needs what the office saw.
  IF v_seen IS NULL AND majority_on(p_born) <= sa_today() + 60
     AND (p.born IS NULL OR majority_on(p.born) > sa_today() + 60) THEN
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

-- The three-argument door: kept, and nobody but the owner calls it.
REVOKE ALL ON FUNCTION player_born_correct(uuid, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION player_born_correct(uuid, date, text) FROM scrbrd_app;
DO $api_roles$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION player_born_correct(uuid, date, text) FROM %I', r);
    END IF;
  END LOOP;
END $api_roles$;


-- ── 8 · The office's tap, and "Leave it ended" or "Seen" ───────────
-- §3.2, Q4: the tap reopens a link to what db/62's rule gives today, and
-- never touches what db/62 never reopens. §9 Q2: a link that had ended keeps
-- her agreement to the terms while its version is the current one; the
-- terms are due otherwise, as for any link. Her yes for his own sign-in,
-- closed when the link ended, stands again (pupil_signin_yes_stands()).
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
  IF player_born_own_child(i.player_id) THEN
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
  IF player_born_own_child(i.player_id) THEN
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
    IF i.what IN ('link_to_reopen', 'link_ends_later') THEN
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


-- ── 9 · "After a correction": the office's list ────────────────────
-- Open items at the school, the office's of his school alone (and only its
-- own school's: a new school's office reads no old school's items). A seat
-- first (slice 4 writes them), then links, then the rest; within each the
-- soonest first. A link item a later change made moot is not listed.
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
    LEFT JOIN assignment_subject g ON g.id = i.thing_id AND i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later')
    LEFT JOIN role_assignment a ON a.id = g.assignment_id
    LEFT JOIN app_user u ON u.id = a.person_id
    LEFT JOIN match m ON m.id = i.thing_id AND i.what IN ('sheet_withdrawn', 'played_over_age')
   WHERE coalesce(player_born_office(p_school), false)
     AND p.school_id = p_school AND i.school_id = p_school AND (p_player IS NULL OR p.id = p_player)
     AND i.settled_at IS NULL AND NOT born_item_superseded(i.id)
   ORDER BY CASE WHEN i.what = 'seat_waits' THEN 0
                 WHEN i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later') THEN 1 ELSE 2 END,
            coalesce(i.before_on, sa_date(m.starts_at)), p.full_name, i.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_followups(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_followups(uuid, uuid) TO scrbrd_app;

-- db/176's list, read from the open link items (§4.1): a link whose end the
-- correction moved, or would move, stays listed until the office settles
-- it. The same columns: ends_on is the end the old date gave; why says how
-- (his 18th birthday by the old date, or the day he left school); the old
-- and the corrected 18th birthdays.
CREATE OR REPLACE FUNCTION born_links_to_review(p_school uuid, p_player uuid DEFAULT NULL)
RETURNS TABLE (player_id uuid, full_name text, team_code text, link_id uuid, guardian_name text,
               ends_on date, why text, old_of_age_on date, of_age_on date, corrected_at timestamptz) AS $$
  SELECT p.id, p.full_name, p.team_code, i.thing_id, u.name, i.before_on,
         CASE WHEN i.before_on = majority_on(c.was) THEN 'eighteenth_birthday' ELSE 'left_school' END,
         majority_on(c.was), majority_on(c.became), c.at
    FROM player_born_change_item i
    JOIN player_born_change c ON c.id = i.change_id
    JOIN player p ON p.id = i.player_id
    JOIN assignment_subject g ON g.id = i.thing_id
    JOIN role_assignment a ON a.id = g.assignment_id
    LEFT JOIN app_user u ON u.id = a.person_id
   WHERE coalesce(player_born_office(p_school), false)
     AND p.school_id = p_school AND i.school_id = p_school AND (p_player IS NULL OR p.id = p_player)
     AND i.what IN ('link_moved', 'link_to_reopen', 'link_ends_later')
     AND i.settled_at IS NULL AND NOT born_item_superseded(i.id)
   ORDER BY p.full_name, p.id, u.name, i.thing_id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION born_links_to_review(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION born_links_to_review(uuid, uuid) TO scrbrd_app;


-- ── 10 · The sign-in gate on adult_on(), and a reopened link's yes ──
-- db/169's question, with 18 read through adult_on() (§4.1: slice 2 moves
-- the gate). A boy whose date makes him 18 pays the one extra read.
CREATE OR REPLACE FUNCTION pupil_signin_in_force(p_player uuid) RETURNS boolean AS $$
DECLARE v_born date; y uuid;
BEGIN
  SELECT p.born INTO v_born FROM player p WHERE p.id = p_player;
  -- No such boy, or no date of birth: no.
  IF v_born IS NULL THEN RETURN false; END IF;
  -- db/188: 18 by a date the record may be read for (adult_on()).
  IF majority_on(v_born) <= sa_today() AND adult_on(p_player) <= sa_today() THEN RETURN true; END IF;
  FOR y IN SELECT c.id FROM pupil_signin_consent c WHERE c.player_id = p_player AND c.answer = 'yes' ORDER BY c.seq DESC LOOP
    IF pupil_signin_yes_stands(y) THEN RETURN true; END IF;
  END LOOP;
  RETURN false;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION pupil_signin_in_force(uuid) FROM PUBLIC;

-- db/169's, with one exception to "her link ending closes her own yes":
-- the office has since reopened that same link from the list (§9 Q2).
CREATE OR REPLACE FUNCTION pupil_signin_yes_stands(p_yes uuid) RETURNS boolean AS $$
DECLARE y pupil_signin_consent%ROWTYPE;
BEGIN
  SELECT * INTO y FROM pupil_signin_consent c WHERE c.id = p_yes AND c.answer = 'yes';
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM pupil_signin_consent n
              WHERE n.player_id = y.player_id AND n.answer = 'no' AND n.seq > y.seq
                AND (n.how = 'office'
                     OR (n.how = 'lapsed' AND y.how IN ('office', 'enrolled'))
                     OR (n.how = 'not_him' AND y.given_at >= n.since)
                     OR (n.how = 'guardian' AND y.how = 'enrolled')
                     OR (y.how = 'guardian' AND n.given_by IS NOT NULL AND n.given_by = y.given_by
                         -- db/188 (§9 Q2): not her link's ending, once the office reopened it.
                         AND NOT (n.how = 'link_ended' AND n.link_id IS NOT DISTINCT FROM y.link_id
                                  AND born_link_reopened_after(n.link_id, n.given_at))))) THEN
    RETURN false;
  END IF;
  IF y.how <> 'guardian' THEN RETURN pupil_signin_stayed(y.player_id, y.given_at, y.school_id); END IF;
  RETURN EXISTS (
    SELECT 1 FROM assignment_subject s
      JOIN role_assignment a ON a.id = s.assignment_id
     WHERE s.id = y.link_id AND s.player_id = y.player_id
       AND a.person_id = y.given_by AND a.role = 'guardian'
       AND s.relationship IS DISTINCT FROM 'self'
       AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at  IS NULL OR a.expires_at  >  now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)
       AND s.verification_state = 'verified'
       AND s.consent_state = 'granted'
       AND s.valid_from <= sa_today()
       AND (s.valid_until IS NULL OR s.valid_until > sa_today())
       AND a.created_at <= y.given_at AND s.created_at <= y.given_at
       AND NOT guardian_link_reopened_since(y.player_id, y.given_at));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION pupil_signin_yes_stands(uuid) FROM PUBLIC;


-- ── 11 · Each body is this file's now ──────────────────────────────
DO $after$
DECLARE r record; v text; f text;
BEGIN
  FOR r IN SELECT * FROM _v188_bodies LOOP
    v := pg_temp._v188_fold(r.fn);
    IF v IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/188: % is not this file''s after the paste (md5 %)', r.fn, v;
    END IF;
  END LOOP;
  -- Every function here: a definer with its path pinned (the school's
  -- trigger is an invoker, as db/172's check is), nothing to PUBLIC; the
  -- doors the application's by name, the rest nobody's.
  FOREACH f IN ARRAY ARRAY['adult_on(uuid)', 'born_link_end(uuid,date,date)', 'born_over_age(date,text,timestamptz)',
                           'born_item_superseded(uuid)', 'born_link_reopened_after(uuid,timestamptz)', 'born_after_change(uuid)',
                           'player_born_record()', 'player_born_correct(uuid,date,text,text)', 'born_link_reopen(uuid)',
                           'born_item_settle(uuid,text,text)', 'born_followups(uuid,uuid)', 'born_links_to_review(uuid,uuid)',
                           'pupil_signin_in_force(uuid)', 'pupil_signin_yes_stands(uuid)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f::regprocedure AND p.prosecdef
                      AND array_to_string(p.proconfig, ',') = 'search_path=pg_catalog, public, pg_temp') THEN
      RAISE EXCEPTION 'db/188: % is not a definer with its path pinned', f;
    END IF;
    IF has_function_privilege('public', f, 'EXECUTE')
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE')
          <> (f IN ('player_born_correct(uuid,date,text,text)', 'born_link_reopen(uuid)', 'born_item_settle(uuid,text,text)',
                    'born_followups(uuid,uuid)', 'born_links_to_review(uuid,uuid)')) THEN
      RAISE EXCEPTION 'db/188: % is not granted as this file grants it', f;
    END IF;
  END LOOP;
  IF has_function_privilege('scrbrd_app', 'player_born_correct(uuid,date,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/188: the three-argument door is still the application''s';
  END IF;
END $after$;
DROP TABLE _v188_bodies;
DROP FUNCTION pg_temp._v188_fold(text);


-- ── 12 · The lock limit back as it was ─────────────────────────────
RESET lock_timeout;
