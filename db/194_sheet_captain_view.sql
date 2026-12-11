-- ══════════════════════════════════════════════════════════════════
--  194 · The sheet's captain mark gives that boy the captain's view
--        for that fixture (SEASON_ROLLOVER SR-6, slice S5, M5)
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/SEASON_ROLLOVER.md §6 (D4, Q4 decided as
-- recommended by Kameel, 15 Oct 2026), §8.1's M5 row, §8.3 item 10, slice
-- S5; Kameel, 11 Dec 2026, on the board card "The captain mark on a team
-- sheet: give that boy the captain's view for that match now, or after the
-- pilot?": "now". It stands on db/192 (PR #475: match_squad.captain and the
-- coach's save) and db/144 (RECOGNITION R7: is_captain_of(), D14's
-- nominators). Its proof is db/99 §171, and §170 restated for the one
-- writer. Every name in the proof is invented.
--
-- WHAT IT CHANGES, AND WHO READS WHAT AFTER IT. db/192's mark fed no
-- permission. After this file it says who captains a side FOR ONE FIXTURE:
--   * the captain's view of that fixture (SCRBRD-138 C2, the fixture's
--     Captain section; C3–C5, the Match Centre's Captain tab), through
--     sheet_captaincy_mine() (the pupil app's one question: "am I the captain
--     of this match?"): where the end's sheet holds a live mark, the marked
--     boy's alone, and nobody else's on his side; where it holds none, 138's
--     season gate as built (the season's captain or vice-captain of the side,
--     sheet or no sheet: see §7 for why);
--   * the Player-of-the-Match nominator (RECOGNITION D14, D16) is
--     is_captain_on()'s boy: the mark, else D14 on the sheet (the captain
--     honour-holder on it, else the vice-captain); potm_nominators() reads
--     the mark first. Where a mark stands, the view and the seat are the
--     same boy's.
-- The view opens no read (138 §0, §3.1: every element is one a team-mate
-- already reads); the season's reads stay the season honour's alone: the
-- Home card (138 C1) and career_by_season's captain arm (read-api.mjs
-- REACH_CAPTAIN_ARM, honour rows only) are untouched, so a boy marked for a
-- fixture reads no team-mate's season figures. Nothing public reads the mark
-- (Q4(b)); no public_*() function is touched.
--
-- WHAT MOVES.
--   + match_squad.captain_set_by (→ app_user), captain_set_at  who marked
--       him, and when. Kept on the row when the mark moves to another boy:
--       the row is the record that he was captain until the change (§6.2).
--   + match_squad_one_mark_an_end  UNIQUE (match_id, side) WHERE captain:
--       at most one marked row an end, withdrawn rows included. db/192's
--       match_squad_one_captain (live rows only) stays. With one mark an
--       end, a boy the coach puts back on his sheet can never bring back a
--       second captain; the history of who was marked is scoring_audit's.
--       Existing rows: an end with more than one marked row (#475's route
--       left a withdrawn boy marked beside the live one) keeps the live one,
--       else the last saved; the rest are cleared. A marked row with no
--       captain_set_at takes the save's selected_by/at (#475's coach save).
--   + match_squad_02_captain_by_the_door  BEFORE INSERT OR UPDATE: the
--       mark and its two stamps are written by sheet_captain_set() alone.
--       Any other writer (the coach's save, a direct UPDATE as the
--       application) that sets, clears or stamps them is refused with
--       42501. The test is that the statement runs as match_squad's owner,
--       which only a definer of the owner's (or the schema owner pasting)
--       does; the application is never a member of the owner.
--   + sheet_captain_set(match, side, player)  THE ONE WRITER. SECURITY
--       DEFINER, pinned, scrbrd_app only. p_player NULL clears the end.
--       Admits: scoring.edit at that end (the scorer on the pad, a
--       pad-scoped session included: db/50 admits scoring.edit for
--       app_pad_match()), or team.select at that end (the coach on the
--       sheet). Never: a guardian of the boy (item 10; RECOGNITION D10's
--       rule for the seat it gives), the other school (each end is its own
--       school's), a platform-wide hour or a support session acting as a
--       side (app_can() answers for the caller's own assignments only). The
--       boy: on that end's sheet, not withdrawn, not the twelfth man, of the
--       end's school. Refused once the match is complete, abandoned or
--       verified (a correction then is GA-I36's). One save of a side at a
--       time: the squad route's own lock. Writes scoring_audit
--       ('sheet_captain_set': side, from, to) when the mark changes, and
--       nothing when it does not.
--   + is_captain_on(player, match)  the rule of the day, once: the sheet's
--       live mark on his end; else D14's.
--   ~ potm_nominators(match, side)  db/144's D14 rule with the mark first:
--       the marked boy (as 'captain'); else the captain honour-holder on the
--       sheet; else the vice-captain on it. md5-guarded, re-made whole.
--   + is_captain_of(player, team, season, match)  the fixture arm (138
--       phase C, RECOGNITION R7): for a fixture, is_captain_on() for a side
--       of that team in that season; with a NULL match, db/144's season
--       rule. db/144's three-argument is_captain_of() is untouched.
--   ~ captain_nominate(), captain_nomination_state()  (db/144, db/150) the
--       captain they look for is the season's OR the fixture's: one needle
--       each, md5-guarded before and after. D16's nine tests otherwise
--       unchanged: the honour-holder beside a marked boy is refused
--       'captain_on_sheet', as the vice-captain beside the captain is.
--   + sheet_captaincy_mine(match)  the pupil app's gate: for the caller as
--       himself (recognition_self_players(): a live, school-verified self
--       link; never a pad's credential or a support hour), each end of the
--       match whose captain's view is his, and as what (captain |
--       vice_captain): the mark, exclusive where it stands; else 138's
--       season gate. Nothing about anybody else.
--
-- WHAT DOES NOT MOVE. No policy, no role, no capability (roles.mjs, app_can(),
-- db/01, db/09 untouched); fixture_sheet() (db/192) is not re-made; no
-- public_*() read; db/144's three-argument is_captain_of() and
-- captaincy_holds(); keeper (the coach's save still writes it: it opens
-- nothing).
--
-- TO PASTE: after db/192 and db/144 (and db/150, db/142, db/114, db/50: the
-- guard refuses without them), as the schema owner, as one run (the SQL
-- Editor's single run, or psql -1 -v ON_ERROR_STOP=1 -f). Two columns with
-- no default, one partial index on a small table and one trigger: the lock
-- is a moment; a paste that waits ten seconds stops with lock_timeout,
-- changes nothing, and is run again. Safe at any time, match day included.
-- Safe to paste twice: every statement is IF NOT EXISTS or checks first; each
-- replaced body must read as the file before's or this file's. SCHEMA FIRST:
-- the API of the same PR calls the doors, and its start-up check on
-- services/api/expected-migrations.json, which lists 194, refuses to run
-- ahead of it.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp._v194_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;

DROP TABLE IF EXISTS pg_temp._v194_bodies;
CREATE TEMP TABLE _v194_bodies (fn text PRIMARY KEY, was text, mine text, file text);
INSERT INTO _v194_bodies VALUES
  ('potm_nominators(uuid,text)',          '95b804f65399738610dc9c9a4b702d9b', 'a95b4e747314e5274d3fc763798f8a06', 'db/144'),
  ('captain_nominate(uuid,uuid,jsonb)',   '32d743ea3fec194f97aeddb30ce13402', '5bc935fbf644bccef77085fed965d300',   'db/150'),
  ('captain_nomination_state(uuid)',      '2f8a8ab49eb0f0283dae43e1aa7b0ea7', '825c3257a3e7ef0f093e2cf364779ac0',      'db/144');

DO $guard$
DECLARE r record; v text; c text;
BEGIN
  IF to_regclass('match_squad') IS NULL OR to_regclass('scoring_audit') IS NULL OR to_regclass('honour') IS NULL
     OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL OR to_regprocedure('app_user_id()') IS NULL
     OR to_regprocedure('fixture_sheet(uuid)') IS NULL
     OR to_regprocedure('is_captain_of(uuid,text,uuid)') IS NULL OR to_regprocedure('captaincy_holds(uuid,text,uuid,text)') IS NULL
     OR to_regprocedure('potm_season_of(uuid)') IS NULL OR to_regprocedure('recognition_self_players()') IS NULL
     OR to_regprocedure('match_award_guardian_of(uuid,uuid)') IS NULL OR to_regprocedure('match_verified(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/194 needs db/192 (the sheet''s marks), db/144 (is_captain_of(), the nominators), db/142, db/114 and db/50: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c2.relowner FROM pg_class c2 WHERE c2.oid = 'match_squad'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/194: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOREACH c IN ARRAY ARRAY['match_id', 'player_id', 'side', 'twelfth', 'withdrawn', 'captain', 'selected_by', 'selected_at'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'match_squad'::regclass AND attname = c AND NOT attisdropped) THEN
      RAISE EXCEPTION 'db/194: match_squad.% is missing; paste db/192 first, or read what changed the team sheet', c;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'match_squad_one_captain') THEN
    RAISE EXCEPTION 'db/194: db/192''s one-captain index is missing; paste db/192 first';
  END IF;
  -- Columns of these names that are not this file's: stop, rather than take them over.
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'match_squad'::regclass AND a.attname = 'captain_set_by' AND NOT a.attisdropped
                AND a.atttypid <> 'uuid'::regtype)
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'match_squad'::regclass AND a.attname = 'captain_set_at' AND NOT a.attisdropped
                AND a.atttypid <> 'timestamptz'::regtype) THEN
    RAISE EXCEPTION 'db/194: match_squad.captain_set_by or captain_set_at exists with another type; read what made it before pasting';
  END IF;
  FOR r IN SELECT * FROM _v194_bodies LOOP
    v := pg_temp._v194_fold(r.fn);
    IF v IS NULL OR v NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/194: % is neither %''s nor this file''s (md5 % of its folded body); look before replacing it', r.fn, r.file, v;
    END IF;
  END LOOP;
  -- The functions this file makes new: none of these names may stand already as something else.
  FOREACH c IN ARRAY ARRAY['is_captain_on(uuid,uuid)', 'is_captain_of(uuid,text,uuid,uuid)', 'sheet_captain_set(uuid,text,uuid)',
                           'sheet_captaincy_mine(uuid)', 'match_squad_captain_by_the_door()'] LOOP
    IF to_regprocedure(c) IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(c)
                                                         AND obj_description(p.oid, 'pg_proc') LIKE 'db/194%') THEN
      RAISE EXCEPTION 'db/194: % exists and is not this file''s; read what made it before pasting', c;
    END IF;
  END LOOP;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · Who marked him, and when
-- ══════════════════════════════════════════════════════════════════
ALTER TABLE match_squad ADD COLUMN IF NOT EXISTS captain_set_by uuid REFERENCES app_user(id);
ALTER TABLE match_squad ADD COLUMN IF NOT EXISTS captain_set_at timestamptz;

COMMENT ON COLUMN match_squad.captain_set_by IS
  'db/194: who marked him captain of this side for this match (the scorer or the coach), through sheet_captain_set() alone. Kept when the mark moves on.';
COMMENT ON COLUMN match_squad.captain_set_at IS
  'db/194: when he was marked captain, through sheet_captain_set() alone. Kept when the mark moves on.';


-- ══════════════════════════════════════════════════════════════════
--  2 · One mark an end, withdrawn rows included
-- ══════════════════════════════════════════════════════════════════
-- Rows #475's save marked before this file: the stamps from the save, and,
-- where an end holds more than one marked row, the live one kept (else the
-- last saved). Written as the owner, before the door's trigger exists.
UPDATE match_squad SET captain_set_by = selected_by, captain_set_at = coalesce(selected_at, now())
 WHERE captain AND captain_set_at IS NULL;

WITH ranked AS (
  SELECT q.match_id, q.player_id,
         row_number() OVER (PARTITION BY q.match_id, q.side
                            ORDER BY (NOT q.withdrawn) DESC, q.captain_set_at DESC NULLS LAST, q.player_id) AS n
    FROM match_squad q WHERE q.captain)
UPDATE match_squad q SET captain = false
  FROM ranked r
 WHERE r.n > 1 AND q.match_id = r.match_id AND q.player_id = r.player_id;

CREATE UNIQUE INDEX IF NOT EXISTS match_squad_one_mark_an_end
  ON match_squad (match_id, side) WHERE captain;


-- ══════════════════════════════════════════════════════════════════
--  3 · Only the door writes the mark
-- ══════════════════════════════════════════════════════════════════
-- An invoker, on purpose: inside sheet_captain_set() current_user is the
-- definer's owner, which is match_squad's; under the application it is
-- scrbrd_app, which is never a member of the owner. A row the coach puts
-- back on the sheet keeps whatever the door left on it (one mark an end, so
-- nothing it brings back can be a second captain).
CREATE OR REPLACE FUNCTION match_squad_captain_by_the_door() RETURNS trigger AS $$
BEGIN
  IF pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = TG_RELID), 'MEMBER') THEN
    RETURN NEW;
  END IF;
  IF (TG_OP = 'INSERT' AND (NEW.captain OR NEW.captain_set_by IS NOT NULL OR NEW.captain_set_at IS NOT NULL))
     OR (TG_OP = 'UPDATE' AND (NEW.captain IS DISTINCT FROM OLD.captain
                               OR NEW.captain_set_by IS DISTINCT FROM OLD.captain_set_by
                               OR NEW.captain_set_at IS DISTINCT FROM OLD.captain_set_at)) THEN
    RAISE EXCEPTION 'the captain of a side is marked through sheet_captain_set() alone'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION match_squad_captain_by_the_door() IS
  'db/194: match_squad.captain, captain_set_by and captain_set_at are written by sheet_captain_set() alone (SEASON_ROLLOVER SR-6). An invoker: the owner''s definer passes, the application is refused 42501.';

CREATE OR REPLACE TRIGGER match_squad_02_captain_by_the_door BEFORE INSERT OR UPDATE ON match_squad
  FOR EACH ROW EXECUTE FUNCTION match_squad_captain_by_the_door();


-- ══════════════════════════════════════════════════════════════════
--  4 · Who captains a side for one fixture (§6.3; D14)
-- ══════════════════════════════════════════════════════════════════
-- db/144's D14 rule with the sheet's mark in front of it. The sheet is the
-- live rows of the side's own school (a withdrawn boy is not on it, so a
-- withdrawn boy's mark names nobody and D14 decides). The marked boy is
-- 'captain': he captained the side that day, whatever the season made him.
CREATE OR REPLACE FUNCTION potm_nominators(p_match uuid, p_side text) RETURNS TABLE (player_id uuid, nominated_as text) AS $$
  WITH s AS (
    SELECT CASE p_side WHEN 'home' THEN m.school_id ELSE m.away_school_id END AS school,
           CASE p_side WHEN 'home' THEN m.team_code ELSE m.away_team_code END AS team,
           potm_season_of(m.id) AS season
      FROM match m WHERE m.id = p_match AND p_side IN ('home', 'away')),
  sheet AS (
    SELECT q.player_id, q.captain, s.team, s.season FROM match_squad q JOIN player p ON p.id = q.player_id, s
     WHERE q.match_id = p_match AND q.side = p_side AND NOT q.withdrawn AND p.school_id = s.school),
  k AS (SELECT sheet.player_id, 'captain'::text AS nominated_as FROM sheet WHERE sheet.captain),
  c AS (SELECT sheet.player_id, 'captain'::text AS nominated_as FROM sheet WHERE captaincy_holds(sheet.player_id, sheet.team, sheet.season, 'captain')),
  v AS (SELECT sheet.player_id, 'vice_captain'::text FROM sheet WHERE captaincy_holds(sheet.player_id, sheet.team, sheet.season, 'vice_captain'))
  SELECT * FROM k
  UNION ALL
  SELECT * FROM c WHERE NOT EXISTS (SELECT 1 FROM k)
  UNION ALL
  SELECT * FROM v WHERE NOT EXISTS (SELECT 1 FROM k) AND NOT EXISTS (SELECT 1 FROM c)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The rule of the day for one boy and one match: the sheet's mark, else D14.
CREATE OR REPLACE FUNCTION is_captain_on(p_player uuid, p_match uuid) RETURNS boolean AS $$
  SELECT p_player IS NOT NULL AND EXISTS (
    SELECT 1 FROM (VALUES ('home'), ('away')) AS x(side)
     CROSS JOIN LATERAL potm_nominators(p_match, x.side) k
     WHERE k.player_id = p_player)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION is_captain_on(uuid, uuid) IS
  'db/194 (SEASON_ROLLOVER SR-6, §6.3): is he the captain of his side for this match — the sheet''s live mark on his end, else RECOGNITION D14 (the captain honour-holder on the sheet, else the vice-captain on it). Nobody''s to call.';

-- The fixture arm of is_captain_of() (138 phase C; RECOGNITION R7): for a
-- match, the captain of the day of a side of that team, in that season.
-- With no match, db/144's season rule, word for word.
CREATE OR REPLACE FUNCTION is_captain_of(p_player uuid, p_team text, p_season uuid, p_match uuid) RETURNS boolean AS $$
  SELECT CASE WHEN p_match IS NULL THEN is_captain_of(p_player, p_team, p_season)
    ELSE coalesce(potm_season_of(p_match) = p_season, false) AND EXISTS (
      SELECT 1 FROM match m
       CROSS JOIN LATERAL (VALUES ('home', m.team_code), ('away', m.away_team_code)) AS x(side, team)
       CROSS JOIN LATERAL potm_nominators(m.id, x.side) k
       WHERE m.id = p_match AND x.team = p_team AND k.player_id = p_player) END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION is_captain_of(uuid, text, uuid, uuid) IS
  'db/194: the fixture arm of is_captain_of() (SEASON_ROLLOVER SR-6): for a match, is_captain_on() for a side of that team in that season; with a NULL match, db/144''s season rule. Nobody''s to call.';


-- ══════════════════════════════════════════════════════════════════
--  5 · The nomination looks for the season's captain or the day's
-- ══════════════════════════════════════════════════════════════════
-- One needle each, which must stand in the body exactly once (db/144's and
-- db/150's patcher). After it, D14's rule (potm_nominators()) decides, as
-- before: the honour-holder beside a marked boy is 'captain_on_sheet'.
CREATE OR REPLACE FUNCTION pg_temp._v194_patch(p_fn text, p_needle text, p_repl text) RETURNS void AS $$
DECLARE v_src text; v_n integer;
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = p_fn::regprocedure;
  IF position(p_repl IN v_src) > 0 THEN RETURN; END IF;
  v_n := (length(v_src) - length(replace(v_src, p_needle, ''))) / length(p_needle);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'db/194: % holds its needle % times, not once: look before replacing it', p_fn, v_n;
  END IF;
  EXECUTE replace(pg_get_functiondef(p_fn::regprocedure), p_needle, p_repl);
END $$ LANGUAGE plpgsql;

SELECT pg_temp._v194_patch('captain_nominate(uuid,uuid,jsonb)',
  'CONTINUE WHEN NOT is_captain_of(sp, s.team, v_season);',
  'CONTINUE WHEN NOT (is_captain_of(sp, s.team, v_season) OR is_captain_of(sp, s.team, v_season, p_match));');
SELECT pg_temp._v194_patch('captain_nomination_state(uuid)',
  'AND v_season IS NOT NULL AND is_captain_of(p.id, s.team, v_season)',
  'AND v_season IS NOT NULL AND (is_captain_of(p.id, s.team, v_season) OR is_captain_of(p.id, s.team, v_season, p_match))');


-- ══════════════════════════════════════════════════════════════════
--  6 · The one writer: sheet_captain_set()
-- ══════════════════════════════════════════════════════════════════
--   refusal: not_permitted · no_such_side · not_on_sheet · twelfth_man ·
--            guardian_conflict · match_complete · not_eligible
-- `changed` is false when the boy was already the end's live mark (nothing
-- written, nothing audited). p_player NULL clears the end.
CREATE OR REPLACE FUNCTION sheet_captain_set(p_match uuid, p_side text, p_player uuid)
RETURNS TABLE (ok boolean, reason text, captain uuid, changed boolean) AS $$
DECLARE
  m match%ROWTYPE;
  v_school uuid; v_team text; v_me uuid := app_user_id();
  v_prev uuid; v_prev_live boolean; r match_squad%ROWTYPE;
  ZEROS constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF NOT FOUND OR p_side IS NULL OR p_side NOT IN ('home', 'away') THEN
    RETURN QUERY SELECT false, 'no_such_side'::text, NULL::uuid, false; RETURN;
  END IF;
  v_school := CASE p_side WHEN 'home' THEN m.school_id ELSE m.away_school_id END;
  v_team   := CASE p_side WHEN 'home' THEN m.team_code ELSE m.away_team_code END;
  IF v_school IS NULL THEN
    RETURN QUERY SELECT false, 'no_such_side'::text, NULL::uuid, false; RETURN;
  END IF;
  -- The scorer at that end (a pad-scoped session included), or the coach who
  -- names that end's side. Asked about the boy when there is one, as the
  -- squad route asks team.select. Never anybody without one of the two at
  -- that end: a guardian, a team-mate, the other school.
  IF v_me IS NULL OR NOT (app_can('scoring.edit', v_school, v_team, coalesce(p_player, ZEROS), p_match)
                          OR app_can('team.select', v_school, v_team, coalesce(p_player, ZEROS), p_match)) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid, false; RETURN;
  END IF;
  -- A guardian never marks his own boy (item 10; D10's rule for the seat it gives).
  IF p_player IS NOT NULL AND match_award_guardian_of(v_me, p_player) THEN
    RETURN QUERY SELECT false, 'guardian_conflict'::text, NULL::uuid, false; RETURN;
  END IF;
  -- One save of a side at a time: the squad route's own lock (events-api.mjs).
  PERFORM pg_advisory_xact_lock(hashtextextended('match_squad:' || p_match::text || ':' || p_side, 0));
  -- The match as it now stands, under that lock.
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF m.status IN ('complete', 'abandoned') OR match_verified(p_match) THEN
    RETURN QUERY SELECT false, 'match_complete'::text, NULL::uuid, false; RETURN;
  END IF;
  IF p_player IS NOT NULL THEN
    SELECT q.* INTO r FROM match_squad q JOIN player p ON p.id = q.player_id
     WHERE q.match_id = p_match AND q.side = p_side AND q.player_id = p_player AND NOT q.withdrawn AND p.school_id = v_school;
    IF NOT FOUND THEN
      RETURN QUERY SELECT false, 'not_on_sheet'::text, NULL::uuid, false; RETURN;
    END IF;
    IF r.twelfth THEN
      RETURN QUERY SELECT false, 'twelfth_man'::text, NULL::uuid, false; RETURN;
    END IF;
  END IF;
  -- The end's one marked row, if any (withdrawn or not: one an end).
  SELECT q.player_id, NOT q.withdrawn INTO v_prev, v_prev_live FROM match_squad q
   WHERE q.match_id = p_match AND q.side = p_side AND q.captain;
  IF v_prev IS NOT DISTINCT FROM p_player AND (p_player IS NULL OR v_prev_live) THEN
    RETURN QUERY SELECT true, NULL::text, p_player, false; RETURN;
  END IF;
  BEGIN
    IF v_prev IS NOT NULL THEN
      -- Cleared; who marked him and when stay on his row.
      UPDATE match_squad SET captain = false WHERE match_id = p_match AND side = p_side AND player_id = v_prev;
    END IF;
    IF p_player IS NOT NULL THEN
      UPDATE match_squad SET captain = true, captain_set_by = v_me, captain_set_at = now()
       WHERE match_id = p_match AND side = p_side AND player_id = p_player;
    END IF;
  EXCEPTION WHEN check_violation THEN
    -- A squad trigger refused him (a minor whose registration lapsed since
    -- he was picked): its sentence names him, so it is not passed on.
    RETURN QUERY SELECT false, 'not_eligible'::text, NULL::uuid, false; RETURN;
  END;
  INSERT INTO scoring_audit (match_id, school_id, event, actor_id, detail)
  VALUES (p_match, v_school, 'sheet_captain_set', v_me,
          jsonb_build_object('side', p_side, 'from', v_prev, 'to', p_player,
                             -- by what right: the side's sheet (team.select), else the pen (scoring.edit)
                             'as', CASE WHEN app_can('team.select', v_school, v_team, coalesce(p_player, ZEROS), p_match)
                                        THEN 'coach' ELSE 'scorer' END));
  RETURN QUERY SELECT true, NULL::text, p_player, true;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION sheet_captain_set(uuid, text, uuid) IS
  'db/194 (SEASON_ROLLOVER SR-6; Kameel, 11 Dec 2026: "now"): the one writer of a side''s captain for one match. scoring.edit or team.select at that end; never a guardian of the boy; the boy live on that end''s sheet, not the twelfth man; refused once the match is complete or verified; writes scoring_audit. NULL clears the end.';


-- ══════════════════════════════════════════════════════════════════
--  7 · The pupil app's one question: "am I the captain of this match?"
-- ══════════════════════════════════════════════════════════════════
-- For the caller as himself only (a live, school-verified self link; never
-- a pad's credential, never a support hour): each end of the match whose
-- captain's view is his, and as what. The 138 view of that fixture (C2,
-- C3–C5) is drawn on this and nothing else; it answers nothing about any
-- other boy, and nothing for a parent, a coach or a team-mate.
--   * Where that end's sheet holds a live mark, the view is the marked boy's
--     alone, as 'captain': the season's captain and vice-captain lose it for
--     that fixture (§6.3, D4).
--   * Where it holds none, the view is as SCRBRD-138 built it (§1.2's five
--     tests, now asked here rather than on the phone): the season's captain
--     or vice-captain of that end's side, in the fixture's season, on that
--     side today, at its school — sheet or no sheet. A fixture scored from a
--     paper book, or not yet picked, keeps the view it had; nothing it shows
--     is a read a team-mate lacks (138 §0), so the fallback widens nothing.
-- The nominator is not this: is_captain_on() (the mark, else D14 on the
-- sheet) decides who nominates.
CREATE OR REPLACE FUNCTION sheet_captaincy_mine(p_match uuid) RETURNS TABLE (side text, kind text) AS $$
  WITH e AS (
    SELECT x.side, x.school, x.team, potm_season_of(m.id) AS season
      FROM match m
     CROSS JOIN LATERAL (VALUES ('home', m.school_id, m.team_code), ('away', m.away_school_id, m.away_team_code)) AS x(side, school, team)
     WHERE m.id = p_match AND x.school IS NOT NULL),
  me AS (SELECT unnest(recognition_self_players()) AS id),
  marked AS (
    SELECT e.side, q.player_id FROM e
      JOIN match_squad q ON q.match_id = p_match AND q.side = e.side AND q.captain AND NOT q.withdrawn
      JOIN player p ON p.id = q.player_id AND p.school_id = e.school)
  SELECT e.side, 'captain'::text FROM e JOIN marked k ON k.side = e.side JOIN me ON me.id = k.player_id
  UNION ALL
  SELECT e.side, CASE WHEN captaincy_holds(me.id, e.team, e.season, 'captain') THEN 'captain' ELSE 'vice_captain' END
    FROM e CROSS JOIN me JOIN player p ON p.id = me.id AND p.school_id = e.school
   WHERE NOT EXISTS (SELECT 1 FROM marked k WHERE k.side = e.side)
     AND e.season IS NOT NULL AND is_captain_of(me.id, e.team, e.season)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION sheet_captaincy_mine(uuid) IS
  'db/194 (SCRBRD-138 C2–C5 by the fixture; SEASON_ROLLOVER §6.3): for the caller as himself, each end of this match whose captain''s view is his — the marked boy alone where the end''s sheet holds a live mark; else 138''s season gate (captain or vice-captain of that side, this season, his side today). Nothing about anyone else.';


-- ══════════════════════════════════════════════════════════════════
--  8 · Owners and grants
-- ══════════════════════════════════════════════════════════════════
-- A definer runs as its owner. Made or re-made here, each belongs to whoever
-- pasted it (the guard asks only membership of match_squad's owner), so each
-- is handed back to match_squad's owner, as db/192 hands back fixture_sheet().
DO $grants$
DECLARE f text; r text; v_owner text := (SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'match_squad');
BEGIN
  FOREACH f IN ARRAY ARRAY['potm_nominators(uuid,text)', 'is_captain_on(uuid,uuid)', 'is_captain_of(uuid,text,uuid,uuid)',
                           'captain_nominate(uuid,uuid,jsonb)', 'captain_nomination_state(uuid)',
                           'sheet_captain_set(uuid,text,uuid)', 'sheet_captaincy_mine(uuid)', 'match_squad_captain_by_the_door()'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO %I', f, v_owner);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END IF;
    END LOOP;
  END LOOP;
  -- The doors: the application's. The rest: nobody's (db/144's grants kept).
  FOREACH f IN ARRAY ARRAY['captain_nominate(uuid,uuid,jsonb)', 'captain_nomination_state(uuid)',
                           'sheet_captain_set(uuid,text,uuid)', 'sheet_captaincy_mine(uuid)'] LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['potm_nominators(uuid,text)', 'is_captain_on(uuid,uuid)', 'is_captain_of(uuid,text,uuid,uuid)',
                           'match_squad_captain_by_the_door()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM scrbrd_app', f);
  END LOOP;
  REVOKE ALL (captain_set_by, captain_set_at) ON match_squad FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL (captain_set_by, captain_set_at) ON match_squad FROM %I', r);
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  9 · What this file promised, checked in the same paste
-- ══════════════════════════════════════════════════════════════════
-- The behaviour is asserted live in db/99 §171 (and §170, restated).
DO $check$
DECLARE r record; v text; f text; g text;
BEGIN
  FOR r IN SELECT * FROM _v194_bodies LOOP
    v := pg_temp._v194_fold(r.fn);
    IF v IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/194: % is not this file''s after the paste (md5 %)', r.fn, v;
    END IF;
  END LOOP;
  -- db/144's season rule is untouched.
  IF pg_temp._v194_fold('is_captain_of(uuid,text,uuid)') IS DISTINCT FROM 'e8d185ffe730cdff201ba628b4490365' THEN
    RAISE EXCEPTION 'db/194: db/144''s three-argument is_captain_of() moved';
  END IF;
  FOREACH f IN ARRAY ARRAY['potm_nominators(uuid,text)', 'is_captain_on(uuid,uuid)', 'is_captain_of(uuid,text,uuid,uuid)',
                           'captain_nominate(uuid,uuid,jsonb)', 'captain_nomination_state(uuid)',
                           'sheet_captain_set(uuid,text,uuid)', 'sheet_captaincy_mine(uuid)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f::regprocedure AND p.prosecdef
                      AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}'))
                      AND p.proowner = (SELECT c.relowner FROM pg_class c WHERE c.oid = 'match_squad'::regclass)) THEN
      RAISE EXCEPTION 'db/194: % is not a pinned definer owned by match_squad''s owner', f;
    END IF;
    IF has_function_privilege('public', f, 'EXECUTE')
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE')
          <> (f IN ('captain_nominate(uuid,uuid,jsonb)', 'captain_nomination_state(uuid)',
                    'sheet_captain_set(uuid,text,uuid)', 'sheet_captaincy_mine(uuid)')) THEN
      RAISE EXCEPTION 'db/194: % is not granted as this file grants it', f;
    END IF;
    FOREACH g IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(g) IS NOT NULL AND has_function_privilege(g, f, 'EXECUTE') THEN
        RAISE EXCEPTION 'db/194: % may call %', g, f;
      END IF;
    END LOOP;
  END LOOP;
  -- The trigger's function is an invoker (its test is who runs it), pinned, nobody's to call.
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'match_squad_captain_by_the_door()'::regprocedure AND NOT p.prosecdef
                    AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}')))
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'match_squad'::regclass AND t.tgname = 'match_squad_02_captain_by_the_door'
                       AND t.tgenabled = 'O' AND t.tgfoid = 'match_squad_captain_by_the_door()'::regprocedure) THEN
    RAISE EXCEPTION 'db/194: the door''s trigger is missing, disabled, or a definer';
  END IF;
  IF (SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'match_squad_one_mark_an_end')
       IS DISTINCT FROM 'CREATE UNIQUE INDEX match_squad_one_mark_an_end ON public.match_squad USING btree (match_id, side) WHERE captain' THEN
    RAISE EXCEPTION 'db/194: the one-mark-an-end index is missing or is not this file''s';
  END IF;
  -- The application never is the owner: the trigger's test would pass it.
  IF pg_has_role('scrbrd_app', (SELECT c.relowner FROM pg_class c WHERE c.oid = 'match_squad'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/194: scrbrd_app is a member of match_squad''s owner, so it would pass the door''s trigger';
  END IF;
  FOREACH g IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN g <> 'public' AND to_regrole(g) IS NULL;
    FOREACH f IN ARRAY ARRAY['captain_set_by', 'captain_set_at'] LOOP
      IF has_column_privilege(g, 'match_squad', f, 'SELECT') OR has_column_privilege(g, 'match_squad', f, 'UPDATE') THEN
        RAISE EXCEPTION 'db/194: % holds a privilege on match_squad.%', g, f;
      END IF;
    END LOOP;
  END LOOP;
  -- No policy moved: db/09's three and db/50's three pad guards, as db/192 checked.
  IF (SELECT string_agg(policyname || ':' || permissive, ',' ORDER BY policyname) FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'match_squad')
       IS DISTINCT FROM 'match_squad_insert:PERMISSIVE,match_squad_read:PERMISSIVE,match_squad_update:PERMISSIVE,'
                        'pad_scope_insert:RESTRICTIVE,pad_scope_select:RESTRICTIVE,pad_scope_update:RESTRICTIVE' THEN
    RAISE EXCEPTION 'db/194: match_squad carries other policies than db/09''s three and db/50''s three pad guards';
  END IF;
  -- Nothing public reads the mark or its stamps (Q4(b)).
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname LIKE 'public\_%'
                AND (p.prosrc ~ '\.(captain|captain_set_by|captain_set_at)\M' OR pg_get_function_result(p.oid) ~ '\mcaptain')) THEN
    RAISE EXCEPTION 'db/194: a public_*() read returns or reads the sheet''s captain';
  END IF;
END $check$;

DROP TABLE _v194_bodies;
DROP FUNCTION pg_temp._v194_patch(text, text, text);
DROP FUNCTION pg_temp._v194_fold(text);

RESET lock_timeout;
