-- ══════════════════════════════════════════════════════════════════
--  197 · Three writes held to the rule their doors already keep
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Nothing new is decided here: each part brings a table's
-- policy, or a second door, up to a rule an earlier file already states.
-- Its proof is db/99 §173. Every name in the proof is invented.
--
-- ── 1 · Availability: only the boy's own selfaccess declares for him ──
--   - role_capability ('player', 'availability.declare')
--       `player` is held across a side and names nobody (db/108), so
--       app_can('availability.declare', school, team, boy, match) passed for
--       every boy on the pupil's side: the policy asked nothing about whose
--       row it was. Only the route's statement (an upsert that RETURNs, which
--       also runs the read policy, and a pupil reads no team-mate's answer)
--       kept a pupil from writing a team-mate's answer. A pupil's own answer
--       is carried by `selfaccess`, which names him alone and holds
--       availability.declare (db/01), so nothing he can do today is lost: the
--       route's RETURNING already needed his selfaccess read. The client drew
--       "Set Availability" on a team-mate's card for the `player` role alone
--       (SquadView); it now draws it for nobody who holds only `player`.
--       roles.mjs drops it from `player`; WITHDRAWN_SINCE_01 (generate-rls.mjs)
--       keeps db/01 emitting the row it shipped, first in the bundle.
--   + match_availability_declarant_insert, _update  (RESTRICTIVE)
--       declared_by = app_user_id(). The route always wrote the caller
--       (events-api.mjs: "declared_by is app_user_id() and is never taken
--       from the request"); now the table holds every writer to it, so a
--       direct write cannot name somebody else as the one who answered.
--       Nothing else writes the table as the application: its three
--       triggers and every function that touches it are the owner's.
--       The history (match_availability_history) is written by its trigger,
--       as the owner, and keeps the declarant each answer had.
--
-- ── 2 · The last link a minor has is the last the office verified ──
--   + guardian_link_stands_besides(player, assignment)   internal
--       Does another verified, live guardian link of this child stand on an
--       active guardian assignment other than this one, that is not a link
--       the family list made (db/174: such a link may always be ended)?
--   ~ role_assignment_end()   (db/77, as db/174 left it)
--   ~ guardian_link_revoke()  (db/109, as db/174 left it)
--       db/08's rule: a minor's last verified guardian link is not ended.
--       Both doors asked it as "no more than one live link", and a link the
--       list made counted towards that number while being free to end
--       itself. So two steps did what one may not: with a list-made link
--       beside the mother's, her link was not "the last", and the list-made
--       link was then ended as list-made. Each door now asks, of a link that
--       is not list-made, whether another link stands that is not list-made
--       either. A link the list made is still ended freely (Kameel, 25 Nov
--       2026), and every other link keeps the rule, in either order. A later
--       exempt kind of link joins the helper, in one place.
--       Each body is re-emitted from the catalog with that one line replaced,
--       md5-guarded as db/174 did: the body before this file, or this
--       file's own (a second paste).
--
-- ── 3 · A role ends through its door, not round it ───────────────────
--   + role_assignment_ends_plainly(id, person, role)   for the policy below
--   + role_assignment_end_rules   (RESTRICTIVE, FOR UPDATE)
--       db/01's role_assignment_revoke lets an UPDATE through on
--       user.role.assign alone, and the application keeps UPDATE on the
--       table, while role_assignment_end() (db/77) also asks "could you
--       grant this role here" and keeps its own rules. No route updates the
--       table directly today; this holds the table to the door all the same.
--       A direct UPDATE now also needs app_may_grant_at(role, school), and
--       never reaches the rows whose ending has rules the table cannot see:
--       the owner's key and any superadmin's role (unless the caller holds
--       one), a guardian's role (the last-link rule, and its links end with
--       it), or one of the caller's own key-holding roles (the last-admin
--       rule). Those end through role_assignment_end(), which is a definer
--       and is unaffected. A DSO's role keeps db/57's trigger on every path,
--       and an hour of support its own constraints (db/22), as before; each
--       is now also reached only by one who may grant its role. Two existing
--       proofs move with it (db/99): the director of sport no longer reaches
--       a support hour lending schooladmin (the principal meets its rules
--       instead), and the office no longer reaches a DSO's row at all.
--       assignment_subject has no
--       UPDATE policy at all (db/09), so the application changes no link
--       directly; §173 holds that too.
--
-- WHAT DOES NOT CHANGE. No other role's capabilities; no generated policy
-- (db/09, db/39, db/65, db/191's blocks stand, and the two restrictive
-- policies here sit beside them under their own names); no grant on any
-- table; no route. services/api/expected-migrations.json lists 197.
--
-- WHO MAY CALL WHAT. guardian_link_stands_besides(): nobody but the owner's
-- two definer doors (not PUBLIC, not scrbrd_app). role_assignment_ends_plainly():
-- scrbrd_app alone, because a policy's function runs as the reader; it
-- answers only true or false about a row the caller is already updating.
--
-- TO PASTE: after db/191 (the guard refuses without db/77, db/109, db/174 and
-- db/191), as the schema owner (the file refuses any other role), as one run
-- (the SQL Editor's single run, or psql -1 -v ON_ERROR_STOP=1 -f). Each lock
-- is brief; a paste that waits longer than ten seconds stops with
-- lock_timeout, changes nothing, and is simply run again. Safe at any time,
-- match day included. Safe to paste twice. SCHEMA FIRST: the API's start-up
-- check on services/api/expected-migrations.json refuses to run ahead of it.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('match_availability') IS NULL OR to_regclass('role_assignment') IS NULL
     OR to_regprocedure('role_assignment_end(uuid,text)') IS NULL
     OR to_regprocedure('guardian_link_revoke(uuid,text,text)') IS NULL
     OR to_regprocedure('family_register_made(uuid,uuid)') IS NULL
     OR to_regprocedure('app_may_grant_at(text,uuid)') IS NULL
     OR to_regprocedure('auth_holds_superadmin(uuid)') IS NULL
     OR to_regprocedure('match_side_school(uuid,uuid)') IS NULL
     OR to_regclass('support_access') IS NULL THEN
    RAISE EXCEPTION 'db/197 needs db/22, db/77, db/81, db/109, db/174 and db/191: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_assignment'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/197: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'match_availability'::regclass AND attname = 'declared_by' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'db/197: match_availability.declared_by is missing; read what changed the table before pasting';
  END IF;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · Availability: only the boy's own selfaccess declares for him
-- ══════════════════════════════════════════════════════════════════
DELETE FROM role_capability WHERE role = 'player' AND capability = 'availability.declare';

DO $declarant$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'match_availability'::regclass AND polname = 'match_availability_declarant_insert') THEN
    CREATE POLICY match_availability_declarant_insert ON match_availability AS RESTRICTIVE
      FOR INSERT WITH CHECK (declared_by = app_user_id());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'match_availability'::regclass AND polname = 'match_availability_declarant_update') THEN
    CREATE POLICY match_availability_declarant_update ON match_availability AS RESTRICTIVE
      FOR UPDATE USING (true) WITH CHECK (declared_by = app_user_id());
  END IF;
END $declarant$;


-- ══════════════════════════════════════════════════════════════════
--  2 · The last link a minor has is the last the office verified
-- ══════════════════════════════════════════════════════════════════
-- Does another guardian link of this child stand, verified and live, on an
-- active guardian assignment other than p_assignment, that the family list
-- did not make? The doors below ask it of a link that is not list-made.
CREATE OR REPLACE FUNCTION guardian_link_stands_besides(p_player uuid, p_assignment uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1
      FROM assignment_subject g
      JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian'
     WHERE g.player_id = p_player
       AND g.assignment_id <> p_assignment
       AND g.verification_state = 'verified'
       AND g.valid_from <= sa_today()
       AND (g.valid_until IS NULL OR g.valid_until > sa_today())
       AND a.active
       AND (a.valid_until IS NULL OR a.valid_until > sa_today())
       AND NOT family_register_made(g.assignment_id, g.player_id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION guardian_link_stands_besides(uuid, uuid) FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION guardian_link_stands_besides(uuid, uuid) FROM %I', r);
    END IF;
  END LOOP;
END $grants$;

-- The two doors, re-emitted from their bodies in place, each md5-guarded
-- over the body before it (db/174's) or this file's own. The edit is one
-- line in each: "no more than one live link" becomes "no other link stands
-- that the list did not make".
DROP TABLE IF EXISTS _db197_edits;
CREATE TEMP TABLE _db197_edits (fn text, was_md5 text, mine_md5 text, a text, a2 text);
INSERT INTO _db197_edits VALUES
  ('role_assignment_end(uuid,text)', 'd168ec7fe5d37f81a751673c7fa83075', 'ee7b56e1ccc30bb99d2ef41766b1699d',
   '       AND s.is_minor AND s.live_links <= 1' || chr(10),
   '       AND s.is_minor' || chr(10)
     || '       -- db/197: no other link stands that the office verified (a list-made one does not count).' || chr(10)
     || '       AND NOT guardian_link_stands_besides(g.player_id, a.id)' || chr(10)),
  ('guardian_link_revoke(uuid,text,text)', 'aa238fc2a451a4ad36e36a6c17c87c69', '5bf40b71a120b5b36fa7578b10deed40',
   '     AND coalesce(v_minor, true) AND coalesce(v_live, 0) <= 1' || chr(10),
   '     AND coalesce(v_minor, true)' || chr(10)
     || '     -- db/197: no other link stands that the office verified (a list-made one does not count).' || chr(10)
     || '     AND NOT guardian_link_stands_besides(g.player_id, g.assignment_id)' || chr(10));
DO $edits$
DECLARE e record; v_src text; v_def text; v_cfg text; v_acl text;
BEGIN
  FOR e IN SELECT * FROM _db197_edits LOOP
    v_src := (SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure);
    CONTINUE WHEN md5(v_src) = e.mine_md5;   -- a second paste
    IF md5(v_src) IS DISTINCT FROM e.was_md5 THEN
      RAISE EXCEPTION 'db/197: % is neither the body before this file nor this file''s (md5 %); factor the version now in place and move its hash', e.fn, md5(v_src);
    END IF;
    IF (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a) <> 1 THEN
      RAISE EXCEPTION 'db/197: % does not hold its last-link test once', e.fn;
    END IF;
    SELECT array_to_string(p.proconfig, ','), p.proacl::text INTO v_cfg, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    v_def := replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.a2);
    EXECUTE v_def;
    IF md5((SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure)) IS DISTINCT FROM e.mine_md5
       OR (SELECT array_to_string(p.proconfig, ',') FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_cfg
       OR (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = e.fn::regprocedure) IS DISTINCT FROM v_acl
       OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = e.fn::regprocedure) THEN
      RAISE EXCEPTION 'db/197: % is not this file''s body, or lost its settings, rights or definer', e.fn;
    END IF;
  END LOOP;
END $edits$;
DROP TABLE _db197_edits;


-- ══════════════════════════════════════════════════════════════════
--  3 · A role ends through its door, not round it
-- ══════════════════════════════════════════════════════════════════
-- May a role be ended by a plain UPDATE, or must it go through
-- role_assignment_end()? False for every row whose ending that door holds to
-- a rule of its own. Asked by the policy below, as the reader.
CREATE OR REPLACE FUNCTION role_assignment_ends_plainly(p_id uuid, p_person uuid, p_role text) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL
     -- the owner's key and every superadmin role; a guardian's (the last-link
     -- rule, and its links end with it)
     AND p_role NOT IN ('superadmin', 'guardian')
     -- a key of the caller's own (the last-admin rule)
     AND NOT (p_person = app_user_id()
              AND EXISTS (SELECT 1 FROM role_capability rc WHERE rc.role = p_role AND rc.capability = 'user.role.assign'))
     -- a superadmin's roles, only by a superadmin
     AND (NOT auth_holds_superadmin(p_person) OR auth_holds_superadmin(app_user_id()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_assignment_ends_plainly(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION role_assignment_ends_plainly(uuid, uuid, text) TO scrbrd_app;

DO $ending$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'role_assignment'::regclass AND polname = 'role_assignment_end_rules') THEN
    CREATE POLICY role_assignment_end_rules ON role_assignment AS RESTRICTIVE
      FOR UPDATE USING (app_may_grant_at(role, school_id) AND role_assignment_ends_plainly(id, person_id, role))
                 WITH CHECK (app_may_grant_at(role, school_id));
  END IF;
END $ending$;


-- ── 4 · The file's own check ───────────────────────────────────────
DO $check$
DECLARE r text;
BEGIN
  IF EXISTS (SELECT 1 FROM role_capability WHERE role = 'player' AND capability = 'availability.declare')
     OR NOT EXISTS (SELECT 1 FROM role_capability WHERE role = 'selfaccess' AND capability = 'availability.declare') THEN
    RAISE EXCEPTION 'db/197: availability.declare is not selfaccess''s alone among a pupil''s two roles';
  END IF;
  IF (SELECT string_agg(policyname || ':' || permissive || ':' || cmd, ',' ORDER BY policyname) FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'match_availability' AND policyname LIKE 'match_availability_declarant_%')
       IS DISTINCT FROM 'match_availability_declarant_insert:RESTRICTIVE:INSERT,match_availability_declarant_update:RESTRICTIVE:UPDATE' THEN
    RAISE EXCEPTION 'db/197: match_availability''s declarant policies are not this file''s two';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'role_assignment'
                  AND policyname = 'role_assignment_end_rules' AND permissive = 'RESTRICTIVE' AND cmd = 'UPDATE') THEN
    RAISE EXCEPTION 'db/197: role_assignment_end_rules is missing';
  END IF;
  IF has_function_privilege('public', 'guardian_link_stands_besides(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('scrbrd_app', 'guardian_link_stands_besides(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('public', 'role_assignment_ends_plainly(uuid,uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('scrbrd_app', 'role_assignment_ends_plainly(uuid,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/197: the two helpers'' rights are not this file''s';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL AND (has_function_privilege(r, 'guardian_link_stands_besides(uuid,uuid)', 'EXECUTE')
                                      OR has_function_privilege(r, 'role_assignment_ends_plainly(uuid,uuid,text)', 'EXECUTE')) THEN
      RAISE EXCEPTION 'db/197: % may call one of this file''s helpers', r;
    END IF;
  END LOOP;
END $check$;

RESET lock_timeout;
