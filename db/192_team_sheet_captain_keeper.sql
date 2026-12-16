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
--   ~ fixture_sheet(match)  (db/131, the family's sheet, REACH R-H) also
--       returns captain and keeper for each boy it already returns, so the
--       family's sheet says "(c)" and "(wk)". Kameel, 11 Dec 2026, asked
--       "Should parents' team sheet mark who is captain (c) and who is keeper
--       (wk)?": "yes they should." Its reach is word for word db/131's: the
--       same ends, the same readers, the same rows, a withdrawn boy left out
--       as before; two columns more on rows it already gave. Its return type
--       changes, so it is dropped and made again (in this one transaction),
--       with db/131's grants and db/132's comment carried over. md5-guarded:
--       its body must be db/131's or this file's.
--
-- WHAT DOES NOT CHANGE. No policy, trigger or role, and no grant but
-- fixture_sheet()'s own, re-made as it was. The columns sit on rows whose
-- readers are exactly the readers they had (match_squad_read:
-- player.profile.read about the boy, at his side), and fixture_sheet()
-- answers exactly whom it answered, so the sheet reaches whoever it reached
-- and nobody new. Nothing public reads either column: no public_*() read,
-- the public match card and the Match Centre's public views are unchanged
-- (SEASON_ROLLOVER Q4(b): no public mark). The captaincy of a match feeds
-- nothing else: not app_can(), not is_captain_of() (db/144, the season's
-- captaincy honour, SCRBRD-138), not the captain's view and not Player of
-- the Match.
--
-- Existing rows: every one reads false for both, which is what they said
-- (no sheet named a captain or a keeper). Each other writer of the table
-- (the withdrawals of db/180 and db/187, the seed, the walks) names
-- neither column and is unaffected.
--
-- WHO MAY CALL WHAT: fixture_sheet(), scrbrd_app alone, as db/131 granted
-- it; never PUBLIC, nor a managed host's anon, authenticated or service_role.
-- scrbrd_app's table grants on
-- match_squad (SELECT, INSERT, UPDATE) cover the two columns; §check below
-- holds that PUBLIC, and a managed host's anon, authenticated and
-- service_role (db/157), have no privilege on them.
--
-- TO PASTE: after db/00, db/09, db/84 and db/131 (the guard refuses without
-- them), as the schema owner (the file refuses any other role), as one run (the
-- SQL Editor's single run, or psql -1 -v ON_ERROR_STOP=1 -f). Adding two
-- columns with a constant default and two partial indexes on a small table
-- takes its lock for a moment; a paste that waits longer than ten seconds
-- stops with lock_timeout, changes nothing, and is simply run again. Safe at
-- any time, match day included. Safe to paste twice: every statement is
-- IF NOT EXISTS, or checks first, and fixture_sheet() must read as db/131's
-- or this file's before it is made again. SCHEMA FIRST: the API of the same PR
-- writes the two columns, and its start-up check on
-- services/api/expected-migrations.json, which lists 192, refuses to run
-- ahead of it.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE c text; h text;
BEGIN
  IF to_regclass('match_squad') IS NULL OR to_regprocedure('match_squad_school_of_side()') IS NULL
     OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL OR to_regprocedure('fixture_sheet(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/192 needs db/00 (the team sheet), db/09 (its policies), db/84 (its school-of-side guard) and db/131 (the family''s sheet): paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c2.relowner FROM pg_class c2 WHERE c2.oid = 'match_squad'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/192: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOREACH c IN ARRAY ARRAY['match_id', 'player_id', 'side', 'batting_no', 'twelfth', 'withdrawn'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'match_squad'::regclass AND attname = c AND NOT attisdropped) THEN
      RAISE EXCEPTION 'db/192: match_squad.% is missing; read what changed the team sheet before pasting', c;
    END IF;
  END LOOP;
  -- fixture_sheet(): db/131's body, or this file's (a second paste). The folded md5.
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO h FROM pg_proc p WHERE p.oid = to_regprocedure('fixture_sheet(uuid)');
  IF h IS NULL OR h NOT IN ('8853d191eaef7e6b598d2e442b073a22', '338e35d887058fe25bae4da40d993383') THEN
    RAISE EXCEPTION 'db/192: fixture_sheet() is neither db/131''s nor this file''s (md5 % of its folded body); look before replacing it', h;
  END IF;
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
--  3 · The family's sheet says who captains and who keeps
-- ══════════════════════════════════════════════════════════════════
-- db/131's fixture_sheet(), word for word, with s.captain and s.keeper
-- returned beside each row it already returned (Kameel, 11 Dec 2026: "yes
-- they should"). The gate (open_end) and the join are untouched: a reader it
-- did not answer is answered nothing, and a withdrawn boy is not on it.
DROP FUNCTION IF EXISTS fixture_sheet(uuid);
CREATE FUNCTION fixture_sheet(p_match uuid)
RETURNS TABLE (side text, batting_no smallint, twelfth boolean, name text, captain boolean, keeper boolean) AS $$
  WITH e AS (
    SELECT m.id AS match_id, x.side, x.school_id, x.team_code
      FROM match m
      CROSS JOIN LATERAL (VALUES ('home', m.school_id,      m.team_code),
                                 ('away', m.away_school_id, m.away_team_code)) AS x(side, school_id, team_code)
     WHERE m.id = p_match
       AND x.school_id IS NOT NULL
       AND app_user_id() IS NOT NULL),
  open_end AS (
    SELECT e.* FROM e
     WHERE EXISTS (SELECT 1 FROM match_squad s
                    WHERE s.match_id = e.match_id AND s.side = e.side AND NOT s.withdrawn
                      AND (-- his family: a live, verified guardian link, or his own self link
                           is_family_of(s.player_id)
                           -- the boy himself, by his own account
                           OR s.player_id = ANY (my_own_boy())
                           -- the side's staff: naming nobody, not a pupil's `player` row
                           OR app_can_but_player('player.profile.read', e.school_id, e.team_code,
                                                 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, e.match_id))))
  SELECT s.side, s.batting_no, s.twelfth, p.full_name, s.captain, s.keeper
    FROM open_end e
    JOIN match_squad s ON s.match_id = e.match_id AND s.side = e.side AND NOT s.withdrawn
    JOIN player p      ON p.id = s.player_id AND p.school_id = e.school_id
   ORDER BY CASE s.side WHEN 'home' THEN 0 ELSE 1 END, s.twelfth, s.batting_no NULLS LAST, p.full_name
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Made again, it would belong to whoever pasted it (the guard asks only that
-- the paster be a member of match_squad's owner). A definer runs as its
-- owner, so it is handed back to the table's owner, as db/131 made it.
DO $owner$
BEGIN
  EXECUTE format('ALTER FUNCTION fixture_sheet(uuid) OWNER TO %I',
                 (SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'match_squad'));
END $owner$;

COMMENT ON FUNCTION fixture_sheet(uuid) IS
  'REACH R-H (db/131; STEP4 Q10, Kameel 27 Sep 2026; 4 Nov 2026; db/192, Kameel 11 Dec 2026): a fixture''s team sheet as names and order — side, batting_no, twelfth, name, and captain and keeper (the family''s "(c)" and "(wk)": "yes they should"); never a player_id — for each end whose live sheet holds a boy whose family (a live, verified link) or who himself is the caller, or to the side''s staff (an unnamed assignment, not a pupil''s, with player.profile.read there). Saved = shown, Kameel''s decision of 4 Nov 2026: match_squad has no publish step, so the sheet reaches the families when the coach saves it, as it reaches the pupils. A spectator, a team-mate off the sheet and a named enquiry grant read nothing.';


-- ══════════════════════════════════════════════════════════════════
--  4 · Who may touch the columns, and call the sheet
-- ══════════════════════════════════════════════════════════════════
-- Nothing is granted here: the application's table grants already cover new
-- columns. A managed host's API roles (db/157) are kept off them, as off the
-- rest of the table.
DO $grants$
DECLARE r text;
BEGIN
  REVOKE ALL (captain, keeper) ON match_squad FROM PUBLIC;
  -- fixture_sheet() was made again above: db/131's grants, again.
  REVOKE ALL ON FUNCTION fixture_sheet(uuid) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION fixture_sheet(uuid) TO scrbrd_app;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL (captain, keeper) ON match_squad FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION fixture_sheet(uuid) FROM %I', r);
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  5 · What this file promised, checked in the same paste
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
  -- fixture_sheet(): this file's body, its six columns, a pinned definer owned
  -- by match_squad's owner, the application alone may call.
  IF (SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure('fixture_sheet(uuid)'))
       IS DISTINCT FROM '338e35d887058fe25bae4da40d993383'
     OR (SELECT pg_get_function_result(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('fixture_sheet(uuid)'))
       IS DISTINCT FROM 'TABLE(side text, batting_no smallint, twelfth boolean, name text, captain boolean, keeper boolean)'
     OR NOT coalesce((SELECT p.prosecdef AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}'))
                        FROM pg_proc p WHERE p.oid = to_regprocedure('fixture_sheet(uuid)')), false)
     OR (SELECT p.proowner FROM pg_proc p WHERE p.oid = to_regprocedure('fixture_sheet(uuid)'))
       IS DISTINCT FROM (SELECT c2.relowner FROM pg_class c2 WHERE c2.oid = 'match_squad'::regclass)
     OR has_function_privilege('public', 'fixture_sheet(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('scrbrd_app', 'fixture_sheet(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/192: fixture_sheet() is not this file''s six-column pinned definer, owned by match_squad''s owner, for the application alone';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL AND has_function_privilege(r, 'fixture_sheet(uuid)', 'EXECUTE') THEN
      RAISE EXCEPTION 'db/192: % may call fixture_sheet()', r;
    END IF;
  END LOOP;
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
