-- ══════════════════════════════════════════════════════════════════
--  192 · The team sheet names its captain and its keeper
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Stitch slice 29, "Pick the side" (STITCH_FULL_MAP §4, map
-- row 13; Kameel's rule of 4 Nov: saving is publishing, so a saved sheet is
-- what stands and there is no separate "publish" step). A coach picks the
-- XI, sets the order, and names the captain and the wicketkeeper for the
-- day. `match_squad` held the batting order, the twelfth man and a
-- withdrawn flag (db/00), but nowhere to say who captains or keeps. Its
-- proof is db/99 §170. Every name in the proof is invented.
--
-- WHAT CHANGES.
--   + match_squad.captain  boolean NOT NULL DEFAULT false
--   + match_squad.keeper   boolean NOT NULL DEFAULT false
--       On the boy's own sheet row, so a captain or a keeper IS a boy on
--       that side's sheet for that match: the row names the match, the side
--       and the boy, and nothing can point at another side's boy.
--   + match_squad_captain_plays  CHECK (NOT (captain AND twelfth))
--   + match_squad_keeper_plays   CHECK (NOT (keeper AND twelfth))
--       The twelfth man does not play, so he neither captains nor keeps.
--   + match_squad_one_captain  UNIQUE (match_id, side) WHERE captain AND NOT withdrawn
--   + match_squad_one_keeper   UNIQUE (match_id, side) WHERE keeper AND NOT withdrawn
--       At most one of each per side per match, in the side as it stands.
--       Partial on `withdrawn` for the reason db/00's batting-order index
--       is: a withdrawn row keeps what it was (the record of the sheet that
--       stood), and the route withdraws the whole side before writing the
--       new one, inside one transaction. One boy may be both (a captain who
--       keeps).
--
-- WHAT DOES NOT CHANGE. No policy, function, trigger, grant or role. The
-- columns sit on rows whose readers are exactly the readers they had
-- (match_squad_read: player.profile.read about the boy, at his side), so
-- the sheet reaches whoever it reached and nobody new. The captaincy of a
-- match feeds nothing else: not app_can(), not is_captain_of() (db/144,
-- the season's captaincy honour, SCRBRD-138), not the captain's view and
-- not Player of the Match. "Captaincy is an honour, not a role" (§2.1):
-- naming a boy captain for Saturday gives him nothing to read. fixture_sheet()
-- (db/131, the family's names-and-order sheet) is not re-emitted and does not
-- carry the two marks.
--
-- Existing rows: every one reads false for both, which is what they said
-- (no sheet named a captain or a keeper). Each other writer of the table
-- (the withdrawals of db/180 and db/187, the seed, the walks) names
-- neither column and is unaffected.
--
-- WHO MAY CALL WHAT: nothing new to call. scrbrd_app's table grants on
-- match_squad (SELECT, INSERT, UPDATE) cover the two columns; §check below
-- holds that PUBLIC, and a managed host's anon, authenticated and
-- service_role (db/157), have no privilege on them.
--
-- TO PASTE: after db/00, db/09 and db/84 (the guard refuses without them),
-- as the schema owner (the file refuses any other role), as one run (the
-- SQL Editor's single run, or psql -1 -v ON_ERROR_STOP=1 -f). Adding two
-- columns with a constant default and two partial indexes on a small table
-- takes its lock for a moment; a paste that waits longer than ten seconds
-- stops with lock_timeout, changes nothing, and is simply run again. Safe at
-- any time, match day included. Safe to paste twice: every statement is
-- IF NOT EXISTS, or checks first. SCHEMA FIRST: the API of the same PR
-- writes the two columns, and its start-up check on
-- services/api/expected-migrations.json, which lists 192, refuses to run
-- ahead of it.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE c text;
BEGIN
  IF to_regclass('match_squad') IS NULL OR to_regprocedure('match_squad_school_of_side()') IS NULL
     OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/192 needs db/00 (the team sheet), db/09 (its policies) and db/84 (its school-of-side guard): paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c2.relowner FROM pg_class c2 WHERE c2.oid = 'match_squad'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/192: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOREACH c IN ARRAY ARRAY['match_id', 'player_id', 'side', 'batting_no', 'twelfth', 'withdrawn'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'match_squad'::regclass AND attname = c AND NOT attisdropped) THEN
      RAISE EXCEPTION 'db/192: match_squad.% is missing; read what changed the team sheet before pasting', c;
    END IF;
  END LOOP;
  -- A column of either name that is not this file's: stop, rather than take it over.
  FOREACH c IN ARRAY ARRAY['captain', 'keeper'] LOOP
    IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'match_squad'::regclass AND a.attname = c AND NOT a.attisdropped
                  AND (a.atttypid <> 'boolean'::regtype OR NOT a.attnotnull)) THEN
      RAISE EXCEPTION 'db/192: match_squad.% exists and is not a NOT NULL boolean; read what made it before pasting', c;
    END IF;
  END LOOP;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · The two columns
-- ══════════════════════════════════════════════════════════════════
ALTER TABLE match_squad ADD COLUMN IF NOT EXISTS captain boolean NOT NULL DEFAULT false;
ALTER TABLE match_squad ADD COLUMN IF NOT EXISTS keeper  boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN match_squad.captain IS
  'db/192: he captains this side in this match. At most one per side per match among rows not withdrawn; never the twelfth man. Feeds no permission (not app_can, not is_captain_of).';
COMMENT ON COLUMN match_squad.keeper IS
  'db/192: he keeps wicket for this side in this match. At most one per side per match among rows not withdrawn; never the twelfth man.';


-- ══════════════════════════════════════════════════════════════════
--  2 · Only a boy who plays, and one of each a side
-- ══════════════════════════════════════════════════════════════════
DO $rules$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'match_squad'::regclass AND conname = 'match_squad_captain_plays') THEN
    ALTER TABLE match_squad ADD CONSTRAINT match_squad_captain_plays CHECK (NOT (captain AND twelfth));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'match_squad'::regclass AND conname = 'match_squad_keeper_plays') THEN
    ALTER TABLE match_squad ADD CONSTRAINT match_squad_keeper_plays CHECK (NOT (keeper AND twelfth));
  END IF;
END $rules$;

CREATE UNIQUE INDEX IF NOT EXISTS match_squad_one_captain
  ON match_squad (match_id, side) WHERE captain AND NOT withdrawn;
CREATE UNIQUE INDEX IF NOT EXISTS match_squad_one_keeper
  ON match_squad (match_id, side) WHERE keeper AND NOT withdrawn;


-- ══════════════════════════════════════════════════════════════════
--  3 · Who may touch the columns
-- ══════════════════════════════════════════════════════════════════
-- Nothing is granted here: the application's table grants already cover new
-- columns. A managed host's API roles (db/157) are kept off them, as off the
-- rest of the table.
DO $grants$
DECLARE r text;
BEGIN
  REVOKE ALL (captain, keeper) ON match_squad FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL (captain, keeper) ON match_squad FROM %I', r);
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  4 · What this file promised, checked in the same paste
-- ══════════════════════════════════════════════════════════════════
-- The behaviour is asserted live in db/99 §170.
DO $check$
DECLARE c text; r text; p text;
BEGIN
  FOREACH c IN ARRAY ARRAY['captain', 'keeper'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'match_squad'::regclass AND a.attname = c
                      AND a.atttypid = 'boolean'::regtype AND a.attnotnull AND NOT a.attisdropped) THEN
      RAISE EXCEPTION 'db/192: match_squad.% is not a NOT NULL boolean', c;
    END IF;
    IF NOT (has_column_privilege('scrbrd_app', 'match_squad', c, 'SELECT')
            AND has_column_privilege('scrbrd_app', 'match_squad', c, 'INSERT')
            AND has_column_privilege('scrbrd_app', 'match_squad', c, 'UPDATE')) THEN
      RAISE EXCEPTION 'db/192: the application may not read and write match_squad.%', c;
    END IF;
    FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role'] LOOP
      CONTINUE WHEN r <> 'public' AND to_regrole(r) IS NULL;
      FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] LOOP
        IF has_column_privilege(r, 'match_squad', c, p) THEN
          RAISE EXCEPTION 'db/192: % holds % on match_squad.%', r, p, c;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'match_squad'::regclass AND conname = 'match_squad_captain_plays')
       IS DISTINCT FROM 'CHECK ((NOT (captain AND twelfth)))'
     OR (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'match_squad'::regclass AND conname = 'match_squad_keeper_plays')
       IS DISTINCT FROM 'CHECK ((NOT (keeper AND twelfth)))' THEN
    RAISE EXCEPTION 'db/192: the twelfth-man checks are missing or are not this file''s';
  END IF;
  IF (SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'match_squad_one_captain')
       IS DISTINCT FROM 'CREATE UNIQUE INDEX match_squad_one_captain ON public.match_squad USING btree (match_id, side) WHERE (captain AND (NOT withdrawn))'
     OR (SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'match_squad_one_keeper')
       IS DISTINCT FROM 'CREATE UNIQUE INDEX match_squad_one_keeper ON public.match_squad USING btree (match_id, side) WHERE (keeper AND (NOT withdrawn))' THEN
    RAISE EXCEPTION 'db/192: the one-a-side indexes are missing or are not this file''s';
  END IF;
  -- Every policy on the table is as it was: db/09's three permissive ones
  -- (no DELETE, no new one) and db/50's three restrictive pad guards.
  IF (SELECT string_agg(policyname || ':' || permissive, ',' ORDER BY policyname) FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'match_squad')
       IS DISTINCT FROM 'match_squad_insert:PERMISSIVE,match_squad_read:PERMISSIVE,match_squad_update:PERMISSIVE,'
                        'pad_scope_insert:RESTRICTIVE,pad_scope_select:RESTRICTIVE,pad_scope_update:RESTRICTIVE' THEN
    RAISE EXCEPTION 'db/192: match_squad carries other policies than db/09''s three and db/50''s three pad guards';
  END IF;
END $check$;

RESET lock_timeout;
