-- ══════════════════════════════════════════════════════════════════
--  179 · Public pages switched from inside the app, and a hold on one
--        school's listing (PLATFORM_CONTROLS slice 2)
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. The design is docs/design/PLATFORM_CONTROLS.md §4.4, decided by
-- Kameel on 31 Oct 2026 ("all eighteen as recommended": D16, D17, D21, D3).
-- Kameel, 27 Nov 2026, on the admin console: "a massive and important part of
-- the entire infrastructure we're building". Its proof is db/99 §154; its walk
-- is tools/smoke-public.mjs group 10; the routes are
-- services/api/write/platform-public-api.mjs.
--
-- ── 1 · THE PLATFORM-WIDE SWITCH (D16) ────────────────────────────
-- platform_control (key, value, reason, changed_by, changed_at): one row per
-- switch, this file's one `public_pages` = 'on' | 'off'. The API serves a
-- public path only when BOTH the deploy-time variable (PUBLIC_PAGES=on, which
-- also demands the pseudonym secret) AND this row say on. The row is read per
-- request through platform_public_on(), cached a few seconds by the API, and
-- read as OFF when the database cannot answer (the API's half: fail closed).
-- A row that is missing reads off too.
--
-- THE ROW STARTS 'on'. A paste leaves every deployment serving exactly what it
-- served before: production (PUBLIC_PAGES=on) keeps its pages until somebody
-- switches them off in the app; a deployment without the variable stays off
-- whatever the row says. The starting row names nobody (changed_by NULL) and
-- says why in its reason.
--
-- Written only through platform_control_set(key, value, reason), under
-- platform.tenant.manage (D21: no new capability) by an active account, with
-- a reason of ten characters or more after trimming (D3, db/90's rule). Read
-- by the platform alone: row security admits a holder of
-- platform.tenant.manage, and platform_controls() hands the screen the row
-- with the changer as a role, never a person. A change notifies
-- public_data_changed, so every API instance forgets its cached answer and
-- drops its public cache at once (a kind the cache does not key by).
--
-- ── 2 · ONE SCHOOL'S LISTING: THE HOLD (D17) ──────────────────────
-- public_listing (db/82) gains held_by, held_at and hold_reason. While held,
-- the school is not on the home page, whatever it chose (public_school_listed(),
-- which public_live_fixtures() and public_news() read, answers false), and the
-- school's own "on" answers held_by_platform. Lifting the hold restores the
-- school's own choice: the hold never touches `listed`.
--   public_listing_hold(school, on/off, reason)  under platform.tenant.manage,
--     an active account, a reason of ten or more (for a lift too: D3). A hold
--     on a school that never chose writes a row with `listed` off and no
--     set_by or set_at, so the school's screen still reads "never chosen".
--
-- THE PLATFORM NEVER LISTS A SCHOOL. public_listing_set() kept db/82's gate
-- (broadcast.publish at the school, no team) and gains three tests: the
-- caller's account is active (as the platform's doors ask); he holds
-- broadcast.publish through an assignment AT that school; and he does not act
-- for the platform (app_acts_for_platform(), below). The owner's key
-- (superadmin holds broadcast.publish platform-wide) passed db/82's gate at
-- every school; now it answers platform_holds_only, either way: "on" because
-- the platform never lists (§4.4), "off" because the school's own choice stays
-- the school's and the platform's way off is the hold, which a lift undoes.
--
-- NOR PUBLISHES FOR ONE (Kameel, 2 Dec 2026, K1: "a person with a live
-- platform role never lists or publishes for a school"). A person acts for
-- the platform while he holds a live platform-wide assignment whose role
-- carries a platform-only capability, or while a support session of his
-- (db/22) is live: the session's school role carries the school's
-- broadcast.publish, and it must not speak for the school either. Such a
-- person is refused at the school's listing even if he also holds the
-- school's own publishing role, and fixture_publish() (db/47) refuses him one
-- side of a fixture, to publish or to withdraw: platform_never_publishes. One
-- test, app_acts_for_platform(), read by both doors. A school with nobody
-- left to publish gets a publisher appointed, and that person does it.
--
-- WHO READS THE HOLD. The school's publishers read their row under db/82's
-- policy, and the application's SELECT on public_listing is narrowed to the
-- columns that say whether it is held (held_at), never who held it or why:
-- "Held by SCRBRD; ask us." (§5), no reason on the switch. The school's
-- audit.read holders read the reason in the control log (§3 below, K3). The
-- platform reads every school's state through platform_listing_holds(), the
-- reason and the holder's role included.
--
-- ── 3 · THE CONTROL LOG (§6) ──────────────────────────────────────
-- Every change of either switch is a row in db/178's control_change, written
-- inside the function that makes it ("everything new writes it inside its
-- function", §6), in the same transaction: no change without its row.
--   platform_control_set()  kind 'public_pages', key the switch's,
--                           before and after {value}
--   public_listing_hold()   kind 'listing_hold', key 'public_listing', the
--                           school, before and after {held, listed}; a lift's
--                           reason too, which nothing else keeps
-- with the caller's reason (trimmed) and changed_by the caller. A call that
-- changes nothing ('unchanged') writes no row. Nobody's id goes into the
-- jsonb: changed_by already says who. Each switch also keeps its last change
-- on its own row, for the platform's screen.
-- WHO READS THE ROWS is db/178's policy: the platform; and a hold's row, which
-- carries its school, that school's audit.read holders (Kameel, K3: a hold's
-- reason is readable by the school's auditor in the log, never on a switch).
--
-- WHAT IT CHANGES ON A LIVE DATABASE
--   table      + platform_control, one row (public_pages = 'on'); RLS on, one
--                read policy and db/50's pad guard; SELECT for the application
--   columns    + public_listing.held_by, held_at, hold_reason (all NULL);
--                set_by and set_at may be NULL (a hold on a school that never
--                chose); two CHECKs; the application's SELECT narrowed to
--                school_id, listed, set_by, set_at, held_at
--   functions  + platform_public_on()                    the router's read
--              + platform_control_set(text, text, text)  the platform's door
--              + platform_controls()                     the platform's read
--              + public_listing_hold(uuid, boolean, text) the platform's door
--              + platform_listing_holds()                the platform's read
--              + public_listing_at_school(uuid)          internal, the owner's
--              + app_acts_for_platform()                 the caller acts for the platform
--              ~ public_listing_set(uuid, boolean)       the gate above
--              ~ public_school_listed(uuid)              not while held
--              ~ fixture_publish(uuid, text, boolean)    one test added, by needle
--   log        + control_change rows (db/178) from the two platform doors
--   trigger    + public_data_changed on platform_control
-- No other row moves. Each replaced body only over db/82's (db/47's for
-- fixture_publish) or this file's (folded md5); anything else stops the paste,
-- changing nothing.
--
-- TO PASTE: after db/178, which it needs (control_change; the guard below
-- refuses without it), as the schema owner (the file refuses any other role), in one
-- transaction (the SQL Editor's single run, or psql -1 -v ON_ERROR_STOP=1
-- -f). The new CHECKs and columns take a short lock on public_listing
-- (ten-second lock_timeout; a paste that timed out is simply run again). Safe
-- to paste twice. Before the API that reads it deploys:
-- services/api/expected-migrations.json lists 179.
--
-- search_path pinned on every function (db/16).


-- ── 0a · Ten seconds for a lock, or nothing (db/168's pattern) ──────
SET lock_timeout = '10s';


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('public_listing') IS NULL
     OR to_regprocedure('public_listing_set(uuid,boolean)') IS NULL
     OR to_regprocedure('public_school_listed(uuid)') IS NULL
     OR to_regprocedure('public_data_notify()') IS NULL THEN
    RAISE EXCEPTION 'db/179: public_listing, public_listing_set(), public_school_listed() (db/82) or public_data_notify() (db/59) is missing; apply them first';
  END IF;
  IF to_regprocedure('app_user_id()') IS NULL OR to_regprocedure('app_holds(text)') IS NULL
     OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL OR to_regprocedure('app_pad_scoped()') IS NULL
     OR to_regprocedure('pad_scope_guard_install(regclass)') IS NULL OR to_regprocedure('api_role_reach(name)') IS NULL THEN
    RAISE EXCEPTION 'db/179: app_user_id(), app_holds(), app_can(), app_pad_scoped(), pad_scope_guard_install() (db/50) or api_role_reach() (db/157) is missing';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'public_listing'::regclass), 'MEMBER')
     OR NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p
                                        WHERE p.oid = 'public_listing_set(uuid,boolean)'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/179: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM capability WHERE name = 'platform.tenant.manage' AND platform_only) THEN
    RAISE EXCEPTION 'db/179: platform.tenant.manage is not a platform-only capability';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM capability WHERE name = 'broadcast.publish' AND NOT platform_only) THEN
    RAISE EXCEPTION 'db/179: broadcast.publish is missing, or platform-only';
  END IF;
  -- The control log (db/178), with the two kinds this file writes.
  IF to_regclass('control_change') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'control_change'::regclass AND k.contype = 'c'
                       AND pg_get_constraintdef(k.oid) ~ '''public_pages''' AND pg_get_constraintdef(k.oid) ~ '''listing_hold''') THEN
    RAISE EXCEPTION 'db/179: control_change (db/178), with the kinds public_pages and listing_hold, is missing; apply db/178 first';
  END IF;
  IF to_regclass('support_access') IS NULL OR to_regprocedure('fixture_publish(uuid,text,boolean)') IS NULL THEN
    RAISE EXCEPTION 'db/179: support_access (db/22) or fixture_publish() (db/47) is missing';
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION pg_temp._v179_fold(t text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(t), '\s+', ' ', 'g'))
$$ LANGUAGE sql IMMUTABLE;

-- The bodies this file replaces must be db/82's (fixture_publish: db/47's),
-- or this file's own (a second paste). The md5 is of the body with every run of whitespace folded
-- to one space. Anything else: look first.
DO $bodies$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public_listing_set(uuid,boolean)', '188547ad804d64b32c681ef052c93b3b', '15bb0b92af6b04584e787b07a1d9cfb8'),
      ('public_school_listed(uuid)',       'ced2ba50bb2bc9751996aea7f05e9053', '9d059c3e02b5a8b2b62baa857a2f59d9'),
      ('fixture_publish(uuid,text,boolean)', '4b28488e3c78fc459b383739f1017eb9', '20d172150439d0ed2f85690b3d58588b'))
      AS t(what, was, mine) LOOP
    v := pg_temp._v179_fold((SELECT prosrc FROM pg_proc WHERE oid = r.what::regprocedure));
    IF v NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/179: % is neither db/82''s (db/47''s) nor this file''s (md5 % of its folded body); look before replacing it', r.what, v;
    END IF;
  END LOOP;
END $bodies$;


-- ── 1 · The platform's switches ────────────────────────────────────
DO $table$
BEGIN
  CREATE TABLE IF NOT EXISTS platform_control (
    key        text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,62}$'),
    value      text NOT NULL,
    -- D3, db/90's rule: ten characters or more once trimmed.
    reason     text NOT NULL CHECK (char_length(btrim(reason)) >= 10 AND char_length(reason) <= 1000),
    -- Who last changed it; NULL only for this file's starting row.
    changed_by uuid REFERENCES app_user(id) ON DELETE SET NULL,
    changed_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT platform_control_public_pages CHECK (key <> 'public_pages' OR value IN ('on', 'off'))
  );
END $table$;

COMMENT ON TABLE platform_control IS
  'PLATFORM_CONTROLS §4.4 (db/179): the platform''s own switches, one row each, with the last change''s who, when and why. public_pages = on/off, read by platform_public_on() beside PUBLIC_PAGES. Written only by platform_control_set() under platform.tenant.manage.';

-- As the pages stood before this file: PUBLIC_PAGES alone decided.
INSERT INTO platform_control (key, value, reason, changed_by)
VALUES ('public_pages', 'on', 'As before db/179: the deployment''s PUBLIC_PAGES alone decided.', NULL)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE platform_control ENABLE ROW LEVEL SECURITY;
DO $policies$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'platform_control'::regclass AND polname = 'platform_control_read') THEN
    CREATE POLICY platform_control_read ON platform_control
      FOR SELECT USING (app_holds('platform.tenant.manage'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'platform_control'::regclass AND polname = 'pad_scope_select') THEN
    PERFORM pad_scope_guard_install('platform_control'::regclass);
  END IF;
END $policies$;

REVOKE ALL ON platform_control FROM PUBLIC;
REVOKE ALL ON platform_control FROM scrbrd_app;
GRANT SELECT ON platform_control TO scrbrd_app;

-- Every API instance forgets its cached answer at once ({k: "control"}: a
-- kind the public cache does not key by, so it drops whole).
DO $trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'platform_control'::regclass AND tgname = 'public_data_changed') THEN
    CREATE TRIGGER public_data_changed AFTER INSERT OR UPDATE OR DELETE ON platform_control
      FOR EACH ROW EXECUTE FUNCTION public_data_notify('control', 'key');
  END IF;
END $trigger$;


-- ── 2 · The router's read: are the public pages on? ────────────────
-- Asked by the public router as nobody (db/59's ANON principal), so it is a
-- definer and answers one boolean. A missing row is off.
CREATE OR REPLACE FUNCTION platform_public_on() RETURNS boolean AS $$
  SELECT coalesce((SELECT c.value = 'on' FROM platform_control c WHERE c.key = 'public_pages'), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION platform_public_on() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_public_on() TO scrbrd_app;


-- The role a platform person acts as, for the screen: never a name (§5).
-- Internal, the owner's alone.
CREATE OR REPLACE FUNCTION platform_role_of(p_person uuid) RETURNS text AS $$
  SELECT CASE WHEN p_person IS NULL THEN NULL
              ELSE coalesce((SELECT a.role FROM role_assignment a
                              WHERE a.person_id = p_person AND a.school_id IS NULL
                                AND a.role IN ('superadmin', 'platformadmin')
                              ORDER BY (a.role = 'superadmin') DESC, a.active DESC LIMIT 1), 'platform') END
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION platform_role_of(uuid) FROM PUBLIC;


-- ── 3 · The platform's door ────────────────────────────────────────
CREATE OR REPLACE FUNCTION platform_control_set(p_key text, p_value text, p_reason text)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE
  v_me     uuid := app_user_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  c        platform_control;
BEGIN
  -- A disabled account changes nothing: app_holds() reads the assignment,
  -- not the account (db/158's rule).
  IF v_me IS NULL OR NOT app_holds('platform.tenant.manage')
     OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = v_me AND u.active) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  SELECT * INTO c FROM platform_control WHERE key = p_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'no_such_control'::text; RETURN;
  END IF;
  IF p_value IS NULL OR (p_key = 'public_pages' AND p_value NOT IN ('on', 'off')) THEN
    RETURN QUERY SELECT false, 'value_invalid'::text; RETURN;
  END IF;
  IF char_length(v_reason) < 10 THEN
    RETURN QUERY SELECT false, 'reason_required'::text; RETURN;
  END IF;
  IF char_length(v_reason) > 1000 THEN
    RETURN QUERY SELECT false, 'reason_too_long'::text; RETURN;
  END IF;
  -- Already so: nothing is written, and the last change keeps its who and why.
  IF c.value = p_value THEN
    RETURN QUERY SELECT true, 'unchanged'::text; RETURN;
  END IF;
  UPDATE platform_control SET value = p_value, reason = v_reason, changed_by = v_me, changed_at = now()
   WHERE key = p_key;
  -- The control log (§6, db/178): every change, its before and after and why.
  INSERT INTO control_change (kind, key, before, after, reason, changed_by)
  VALUES ('public_pages', p_key, jsonb_build_object('value', c.value), jsonb_build_object('value', p_value), v_reason, v_me);
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION platform_control_set(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_control_set(text, text, text) TO scrbrd_app;


-- ── 4 · The platform's read of its switches ───────────────────────
-- Nothing for anybody who does not hold platform.tenant.manage. The changer
-- as a role; `mine` when it was the reader.
CREATE OR REPLACE FUNCTION platform_controls()
RETURNS TABLE (key text, value text, reason text, changed_at timestamptz, changed_by_role text, mine boolean) AS $$
  SELECT c.key, c.value, c.reason, c.changed_at, platform_role_of(c.changed_by),
         c.changed_by IS NOT NULL AND c.changed_by = app_user_id()
    FROM platform_control c
   WHERE app_holds('platform.tenant.manage')
   ORDER BY c.key
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION platform_controls() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_controls() TO scrbrd_app;


-- ── 5 · public_listing: the hold's columns ─────────────────────────
DO $columns$
BEGIN
  ALTER TABLE public_listing ADD COLUMN IF NOT EXISTS held_by uuid REFERENCES app_user(id) ON DELETE SET NULL;
  ALTER TABLE public_listing ADD COLUMN IF NOT EXISTS held_at timestamptz;
  ALTER TABLE public_listing ADD COLUMN IF NOT EXISTS hold_reason text;
  -- A hold on a school that never chose: a row with no school choice in it.
  ALTER TABLE public_listing ALTER COLUMN set_by DROP NOT NULL;
  ALTER TABLE public_listing ALTER COLUMN set_at DROP NOT NULL;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public_listing'::regclass AND conname = 'public_listing_hold_whole') THEN
    ALTER TABLE public_listing ADD CONSTRAINT public_listing_hold_whole
      CHECK ((held_at IS NULL) = (hold_reason IS NULL)
             AND (held_at IS NOT NULL OR held_by IS NULL)
             AND (hold_reason IS NULL OR (char_length(btrim(hold_reason)) >= 10 AND char_length(hold_reason) <= 1000)));
  END IF;
  -- The school's own choice is whole, and a row nobody at the school chose is off.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public_listing'::regclass AND conname = 'public_listing_choice_whole') THEN
    ALTER TABLE public_listing ADD CONSTRAINT public_listing_choice_whole
      CHECK ((set_by IS NULL) = (set_at IS NULL) AND (set_at IS NOT NULL OR NOT listed));
  END IF;
END $columns$;

-- The school's publishers read whether it is held, never who held it or why.
REVOKE SELECT ON public_listing FROM scrbrd_app;
GRANT SELECT (school_id, listed, set_by, set_at, held_at) ON public_listing TO scrbrd_app;


-- ── 6 · The home page reads a held school as not listed ────────────
-- Internal, as db/82 made it: not a definer, the owner's alone.
CREATE OR REPLACE FUNCTION public_school_listed(p_school uuid) RETURNS boolean AS $$
  SELECT coalesce((SELECT l.listed AND l.held_at IS NULL FROM public_listing l WHERE l.school_id = p_school), false)
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION public_school_listed(uuid) FROM PUBLIC;


-- ── 7 · The school's own hand ──────────────────────────────────────
-- Whether the caller holds broadcast.publish through a live assignment AT
-- this school, for the whole school (no team, no fixture): the school's own
-- voice, not the platform's. Liveness as app_holds() reads it (db/50).
-- Internal, the owner's alone, called inside public_listing_set() after
-- app_can() has passed.
CREATE OR REPLACE FUNCTION public_listing_at_school(p_school uuid) RETURNS boolean AS $$
  SELECT NOT app_pad_scoped() AND EXISTS (
    SELECT 1
      FROM role_assignment a
      JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'broadcast.publish'
     WHERE a.person_id = app_user_id()
       AND a.active
       AND a.school_id = p_school
       AND a.team_code IS NULL
       AND a.fixture_id IS NULL
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at IS NULL OR a.expires_at > now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s
                        WHERE s.assignment_id = a.id AND s.lifted_at IS NULL))
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION public_listing_at_school(uuid) FROM PUBLIC;


-- ── 7b · Does the caller act for the platform? (K1) ───────────────
-- True while he holds a live platform-wide assignment whose role carries a
-- platform-only capability (liveness as app_holds() reads it), or while a
-- support session of his is live (db/22: a real school assignment, which
-- carries the school's role and must not speak for the school). Read by the
-- school's listing door and by fixture_publish(), so the two are one rule; and
-- by the routes, to draw no button the door would refuse. About the caller
-- alone: a definer, the application's to call, one boolean.
CREATE OR REPLACE FUNCTION app_acts_for_platform() RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND (
    EXISTS (
      SELECT 1
        FROM role_assignment a
        JOIN role_capability rc ON rc.role = a.role
        JOIN capability c ON c.name = rc.capability AND c.platform_only
       WHERE a.person_id = app_user_id()
         AND a.active
         AND a.school_id IS NULL
         AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
         AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
         AND (a.expires_at IS NULL OR a.expires_at > now())
         AND NOT EXISTS (SELECT 1 FROM duty_suspension s
                          WHERE s.assignment_id = a.id AND s.lifted_at IS NULL))
    OR EXISTS (
      SELECT 1
        FROM support_access s
        JOIN role_assignment a ON a.id = s.assignment_id
       WHERE s.actor_id = app_user_id()
         AND s.ended_at IS NULL
         AND s.expires_at > now()
         AND a.active
         AND (a.expires_at IS NULL OR a.expires_at > now())))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION app_acts_for_platform() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_acts_for_platform() TO scrbrd_app;


-- ── 8 · The school's door, with the platform kept out ─────────────
/** List (or stop listing) one school's matches on the home page. */
CREATE OR REPLACE FUNCTION public_listing_set(p_school uuid, p_listed boolean)
RETURNS TABLE (ok boolean, reason text) AS $$
BEGIN
  IF p_school IS NULL OR NOT EXISTS (SELECT 1 FROM school s WHERE s.id = p_school) THEN
    RETURN QUERY SELECT false, 'no_such_school'; RETURN;
  END IF;
  -- NULL team, not '*': the whole school's front-page presence needs a
  -- school-wide holder (db/47's names-off switch decides the same way).
  -- A disabled account changes nothing (db/158's rule, as the platform's
  -- doors ask): app_can() reads the assignment, not the account.
  IF NOT app_can('broadcast.publish', p_school, NULL::text,
                 '00000000-0000-0000-0000-000000000000'::uuid,
                 '00000000-0000-0000-0000-000000000000'::uuid)
     OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = app_user_id() AND u.active) THEN
    RETURN QUERY SELECT false, 'not_permitted'; RETURN;
  END IF;
  IF p_listed IS NULL THEN RETURN QUERY SELECT false, 'no_answer'; RETURN; END IF;
  -- The choice is the school's (PLATFORM_CONTROLS §4.4, D17, db/179): a
  -- publisher only through a platform-wide assignment neither lists the school
  -- nor overwrites what it chose, and a person who acts for the platform does
  -- not speak for a school even through a role he holds there (K1). The
  -- platform's way off is the hold.
  IF app_acts_for_platform() OR NOT public_listing_at_school(p_school) THEN
    RETURN QUERY SELECT false, 'platform_holds_only'; RETURN;
  END IF;
  -- The hold's lock: a hold and this "on" cannot cross.
  PERFORM pg_advisory_xact_lock(hashtext('public_listing_hold'), hashtext(p_school::text));
  -- Held: the school may switch itself off, never on.
  IF p_listed AND EXISTS (SELECT 1 FROM public_listing l WHERE l.school_id = p_school AND l.held_at IS NOT NULL) THEN
    RETURN QUERY SELECT false, 'held_by_platform'; RETURN;
  END IF;
  INSERT INTO public_listing (school_id, listed, set_by, set_at)
  VALUES (p_school, p_listed, app_user_id(), now())
  ON CONFLICT (school_id)
  DO UPDATE SET listed = EXCLUDED.listed, set_by = EXCLUDED.set_by, set_at = now();
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION public_listing_set(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_listing_set(uuid, boolean) TO scrbrd_app;


-- ── 8b · fixture_publish() (db/47): the platform never publishes (K1) ──
-- By needle: one test after its broadcast.publish check, and nothing else.
-- The re-emitted body must be db/47's with that test added, with the same
-- path, grants, definer, volatility and owner. A second paste finds the test
-- there (§0 checked the body is this file's) and changes nothing.
DO $publish$
DECLARE
  f        regprocedure := 'fixture_publish(uuid,text,boolean)'::regprocedure;
  v_needle text := 'SELECT false, ''not_permitted''; RETURN;';
  v_patch  text := 'SELECT false, ''not_permitted''; RETURN;' || chr(10)
                || '  END IF;' || chr(10)
                || '  -- db/179: a person acting for the platform never publishes or withdraws' || chr(10)
                || '  -- a school''s side, even through a role he holds at it (K1).' || chr(10)
                || '  IF app_acts_for_platform() THEN' || chr(10)
                || '    RETURN QUERY SELECT false, ''platform_never_publishes''; RETURN;';
  b        pg_proc%ROWTYPE;
  n        int;
BEGIN
  SELECT * INTO b FROM pg_proc WHERE oid = f;
  IF position('-- db/179: ' IN b.prosrc) > 0 THEN RETURN; END IF;
  n := (length(b.prosrc) - length(replace(b.prosrc, v_needle, ''))) / length(v_needle);
  IF n <> 1 THEN
    RAISE EXCEPTION 'db/179: fixture_publish() holds its needle % times, not once: look before replacing it', n;
  END IF;
  EXECUTE replace(pg_get_functiondef(f), v_needle, v_patch);
  IF (SELECT p.prosrc FROM pg_proc p WHERE p.oid = f) IS DISTINCT FROM replace(b.prosrc, v_needle, v_patch)
     OR (SELECT p.proconfig FROM pg_proc p WHERE p.oid = f) IS DISTINCT FROM b.proconfig
     OR (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = f) IS DISTINCT FROM b.proacl::text
     OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = f) IS DISTINCT FROM b.prosecdef
     OR (SELECT p.provolatile FROM pg_proc p WHERE p.oid = f) IS DISTINCT FROM b.provolatile
     OR (SELECT p.proowner FROM pg_proc p WHERE p.oid = f) IS DISTINCT FROM b.proowner THEN
    RAISE EXCEPTION 'db/179: re-emitting fixture_publish() changed more than its one test';
  END IF;
END $publish$;


-- ── 9 · The platform's door: hold one school off the home page ─────
CREATE OR REPLACE FUNCTION public_listing_hold(p_school uuid, p_hold boolean, p_reason text)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE
  v_me     uuid := app_user_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_held   boolean;
  v_listed boolean;
BEGIN
  IF v_me IS NULL OR NOT app_holds('platform.tenant.manage')
     OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = v_me AND u.active) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  IF p_school IS NULL OR NOT EXISTS (SELECT 1 FROM school s WHERE s.id = p_school) THEN
    RETURN QUERY SELECT false, 'no_such_school'::text; RETURN;
  END IF;
  IF p_hold IS NULL THEN
    RETURN QUERY SELECT false, 'no_answer'::text; RETURN;
  END IF;
  IF char_length(v_reason) < 10 THEN
    RETURN QUERY SELECT false, 'reason_required'::text; RETURN;
  END IF;
  IF char_length(v_reason) > 1000 THEN
    RETURN QUERY SELECT false, 'reason_too_long'::text; RETURN;
  END IF;
  -- One school's listing at a time: two taps at once cannot both write it,
  -- and the school's own door takes the same lock (public_listing_set()).
  PERFORM pg_advisory_xact_lock(hashtext('public_listing_hold'), hashtext(p_school::text));
  v_held := coalesce((SELECT l.held_at IS NOT NULL FROM public_listing l WHERE l.school_id = p_school), false);
  v_listed := coalesce((SELECT l.listed FROM public_listing l WHERE l.school_id = p_school), false);
  IF v_held = p_hold THEN
    -- Already so: the hold keeps its who, when and why, and the log no row.
    RETURN QUERY SELECT true, 'unchanged'::text; RETURN;
  END IF;
  IF p_hold THEN
    -- Never touches `listed`: the school's choice waits under the hold.
    INSERT INTO public_listing (school_id, listed, set_by, set_at, held_by, held_at, hold_reason)
    VALUES (p_school, false, NULL, NULL, v_me, now(), v_reason)
    ON CONFLICT (school_id)
    DO UPDATE SET held_by = EXCLUDED.held_by, held_at = EXCLUDED.held_at, hold_reason = EXCLUDED.hold_reason;
  ELSE
    UPDATE public_listing SET held_by = NULL, held_at = NULL, hold_reason = NULL WHERE school_id = p_school;
  END IF;
  -- The control log (§6, db/178): the hold and the lift alike, with the
  -- school, so the lift's reason is kept and the school's auditor reads both.
  INSERT INTO control_change (kind, key, school_id, before, after, reason, changed_by)
  VALUES ('listing_hold', 'public_listing', p_school,
          jsonb_build_object('held', v_held, 'listed', v_listed),
          jsonb_build_object('held', p_hold, 'listed', v_listed), v_reason, v_me);
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION public_listing_hold(uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_listing_hold(uuid, boolean, text) TO scrbrd_app;


-- ── 10 · The platform's read of every school's listing ────────────
-- Every school: whether it chose to list, whether it is held, when, why and
-- by which role. Nothing for anybody without platform.tenant.manage.
CREATE OR REPLACE FUNCTION platform_listing_holds()
RETURNS TABLE (school_id uuid, school_name text, listed boolean, held boolean, held_at timestamptz,
               hold_reason text, held_by_role text, held_by_me boolean) AS $$
  SELECT s.id, s.name, coalesce(l.listed, false), l.held_at IS NOT NULL, l.held_at,
         l.hold_reason, CASE WHEN l.held_at IS NULL THEN NULL ELSE platform_role_of(l.held_by) END,
         l.held_by IS NOT NULL AND l.held_by = app_user_id()
    FROM school s
    LEFT JOIN public_listing l ON l.school_id = s.id
   WHERE app_holds('platform.tenant.manage')
   ORDER BY s.name, s.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION platform_listing_holds() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_listing_holds() TO scrbrd_app;


-- ── 11 · Not a managed host's API roles (db/157) ───────────────────
DO $revoke_api_roles$
DECLARE r text; f text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON platform_control FROM %I', r);
      EXECUTE format('REVOKE ALL ON public_listing FROM %I', r);
      FOREACH f IN ARRAY ARRAY['platform_public_on()', 'platform_role_of(uuid)', 'platform_control_set(text,text,text)',
                               'platform_controls()', 'public_school_listed(uuid)', 'public_listing_at_school(uuid)',
                               'public_listing_set(uuid,boolean)', 'public_listing_hold(uuid,boolean,text)',
                               'platform_listing_holds()', 'app_acts_for_platform()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END LOOP;
    END IF;
  END LOOP;
END $revoke_api_roles$;


-- ── Refuse to commit a file that did not do what it says ───────────
DO $check$
DECLARE
  v  text;
  f  text;
  n  int;
  doors text[] := ARRAY['platform_public_on()', 'platform_control_set(text,text,text)', 'platform_controls()',
                        'public_listing_set(uuid,boolean)', 'public_listing_hold(uuid,boolean,text)', 'platform_listing_holds()',
                        'app_acts_for_platform()'];
  inner_ text[] := ARRAY['platform_role_of(uuid)', 'public_school_listed(uuid)', 'public_listing_at_school(uuid)'];
BEGIN
  -- The doors: definers, pinned, the application's EXECUTE and nobody else's.
  FOREACH f IN ARRAY doors LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = f::regprocedure AND prosecdef
                      AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/179: % is not SECURITY DEFINER with a pinned search_path', f;
    END IF;
    SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner
       AND NOT (a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'EXECUTE');
    IF v IS NOT NULL THEN RAISE EXCEPTION 'db/179: % grants %', f, v; END IF;
    IF NOT has_function_privilege('scrbrd_app', f::regprocedure, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/179: the application cannot call %', f;
    END IF;
  END LOOP;
  -- The internal helpers: the owner's alone, not definers, pinned.
  FOREACH f IN ARRAY inner_ LOOP
    SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner;
    IF v IS NOT NULL THEN RAISE EXCEPTION 'db/179: % grants %', f, v; END IF;
    IF (SELECT prosecdef OR NOT ('search_path=pg_catalog, public, pg_temp' = ANY (coalesce(proconfig, '{}')))
          FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/179: % is a definer or has no pinned search_path', f;
    END IF;
  END LOOP;

  -- platform_control: row security, the one read policy, db/50's guard, SELECT only.
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'platform_control'::regclass) THEN
    RAISE EXCEPTION 'db/179: row security is off on platform_control';
  END IF;
  SELECT count(*) INTO n FROM pg_policy p WHERE p.polrelid = 'platform_control'::regclass AND p.polpermissive;
  IF n <> 1 OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'platform_control'::regclass
                             AND p.polname = 'platform_control_read' AND p.polcmd = 'r' AND p.polpermissive
                             AND pg_get_expr(p.polqual, p.polrelid) = 'app_holds(''platform.tenant.manage''::text)') THEN
    RAISE EXCEPTION 'db/179: platform_control''s policies are not the one read under platform.tenant.manage';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'platform_control'::regclass AND NOT p.polpermissive
                    AND p.polname = 'pad_scope_select' AND p.polcmd = 'r') THEN
    RAISE EXCEPTION 'db/179: platform_control has no pad guard on its read (db/50)';
  END IF;
  SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
    FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
   WHERE c.oid = 'platform_control'::regclass AND a.grantee <> c.relowner
     AND NOT (a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'SELECT');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/179: platform_control grants %', v; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'platform_control'::regclass AND g.tgname = 'public_data_changed'
                    AND g.tgfoid = 'public_data_notify()'::regprocedure AND NOT g.tgisinternal) THEN
    RAISE EXCEPTION 'db/179: platform_control has no public_data_changed trigger';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform_control WHERE key = 'public_pages' AND value IN ('on', 'off')) THEN
    RAISE EXCEPTION 'db/179: platform_control has no public_pages row';
  END IF;

  -- public_listing: the application writes nothing, reads five columns, never the holder or the reason.
  IF has_table_privilege('scrbrd_app', 'public_listing', 'INSERT') OR has_table_privilege('scrbrd_app', 'public_listing', 'UPDATE')
     OR has_table_privilege('scrbrd_app', 'public_listing', 'DELETE') OR has_table_privilege('scrbrd_app', 'public_listing', 'SELECT') THEN
    RAISE EXCEPTION 'db/179: the application holds a table-wide privilege on public_listing';
  END IF;
  SELECT string_agg(t.attname, ',' ORDER BY t.attname) INTO v
    FROM pg_attribute t WHERE t.attrelid = 'public_listing'::regclass AND t.attnum > 0 AND NOT t.attisdropped
     AND has_column_privilege('scrbrd_app', 'public_listing', t.attname, 'SELECT');
  IF v IS DISTINCT FROM 'held_at,listed,school_id,set_at,set_by' THEN
    RAISE EXCEPTION 'db/179: the application reads public_listing''s columns %', v;
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public_listing'::regclass) THEN
    RAISE EXCEPTION 'db/179: public_listing has no row-level security';
  END IF;

  -- Nothing of this file's for PUBLIC or a managed host's API roles (db/157).
  SELECT string_agg(g || ': ' || x, '; ') INTO v
    FROM unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) g
   CROSS JOIN LATERAL api_role_reach(g::name) x
   WHERE (g = 'public' OR to_regrole(g) IS NOT NULL)
     AND x ~ '(platform_control|platform_public_on|platform_role_of|platform_listing_holds|public_listing|public_school_listed|app_acts_for_platform)';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'db/179: reached beyond the application: %', v;
  END IF;

  -- fixture_publish() asks the platform's test (K1), after its own gate.
  IF position('IF app_acts_for_platform() THEN' IN (SELECT prosrc FROM pg_proc WHERE oid = 'fixture_publish(uuid,text,boolean)'::regprocedure)) = 0
     OR position('platform_never_publishes' IN (SELECT prosrc FROM pg_proc WHERE oid = 'fixture_publish(uuid,text,boolean)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/179: fixture_publish() does not refuse a person acting for the platform';
  END IF;
  -- The two doors write the control log (§6).
  FOREACH f IN ARRAY ARRAY['platform_control_set(text,text,text)', 'public_listing_hold(uuid,boolean,text)'] LOOP
    IF position('INSERT INTO control_change' IN (SELECT prosrc FROM pg_proc WHERE oid = f::regprocedure)) = 0 THEN
      RAISE EXCEPTION 'db/179: % does not write control_change', f;
    END IF;
  END LOOP;

  -- No school is on the home page while held: every listed row the read
  -- answers belongs to a school that is not held.
  SELECT count(*) INTO n FROM public_listing l WHERE l.held_at IS NOT NULL AND public_school_listed(l.school_id);
  IF n <> 0 THEN
    RAISE EXCEPTION 'db/179: % held schools read as listed', n;
  END IF;
END $check$;

RESET lock_timeout;
