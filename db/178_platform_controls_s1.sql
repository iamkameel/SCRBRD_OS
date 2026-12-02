-- ══════════════════════════════════════════════════════════════════
--  178 · Platform controls, slice 1: the control log, a reason for
--        every switch, and a grant that ends on a date
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/PLATFORM_CONTROLS.md, slice 1 of §9 (Kameel's
-- eighteen answers, §1, final). Its proof is db/99 §153, walked through the
-- API by tools/smoke-modules.mjs.
--
-- WHAT A FLAG IS STAYS WHAT db/08 SAYS IT IS (D2): a statement of what the
-- product offers, never authorisation. Nothing here widens a read. Who may
-- write a flag or a grant is unchanged: platform.feature.manage, through the
-- policies db/08 wrote (D21: no new capability).
--
-- ── WHAT IT ADDS ───────────────────────────────────────────────────
--   control_change          new table (§6): one row per change to a switch,
--                           append-only. kind, key, school_id, match_id,
--                           person_id, before, after, reason, changed_by,
--                           changed_at, seconded_by, seconded_at. The seven
--                           kinds of §6 are allowed now; this slice writes
--                           two of them (feature_flag, feature_grant), by
--                           trigger. No foreign keys: the record outlives
--                           the rows it is about (retention five years,
--                           INCIDENTS D17).
--                           READ (D19, §6): a holder of platform.feature.
--                           manage or platform.tenant.manage reads all of it
--                           (superadmin, platformadmin); a holder of
--                           audit.read at a school reads the rows whose
--                           school_id is that school's; nobody reads a row
--                           whose person_id is his own (a per-person hide,
--                           when a later slice logs one). A pad credential
--                           reads none (db/50). The application may SELECT,
--                           and nothing else: no INSERT, UPDATE or DELETE
--                           privilege and no policy for them. Rows are
--                           written by the triggers below, as the owner.
--   feature_grant.until     new column, a date (D4): the grant lapses at
--                           midnight Johannesburg on that date. NULL is "no
--                           end". Only a grant may have one (CHECK: until is
--                           NULL or granted); a revoke has nothing to end.
--   feature_switch_reason   BEFORE INSERT OR UPDATE on feature_flag and on
--                           feature_grant (D3, db/90's rule): every change
--                           carries a reason of ten characters or more, in
--                           feature_flag.reason or feature_grant.note. A
--                           change is an insert, or an update that moves any
--                           column but changed_at and changed_by; an update
--                           that moves nothing else is not one, needs no
--                           reason and is not logged. Refused as 23514.
--   feature_switch_logged   AFTER INSERT OR UPDATE on both: the control_change
--                           row, before and after as the whole row, reason,
--                           and changed_by: the signed-in person
--                           (app_user_id()), or, for a write as the schema
--                           owner with no person, the row's own changed_by.
--   feature_enabled(text, uuid, uuid)
--                           its grant branch, patched by needle, guarded:
--                           a grant counts while until is NULL or later than
--                           sa_today() (§4.1; the SA day, db/128). A lapsed
--                           grant is as no grant: the platform default
--                           answers. Nothing recorded in the module is
--                           deleted.
--   scorebook_reader_on(uuid) (db/66), family_list_links_on(uuid) (db/174)
--                           each also asks for a grant row of its own; that
--                           test learns the same date, so a lapsed grant
--                           does not keep either on behind a default.
--   The two lapse notices (§4.1, the words of §5), to the school's office:
--   kind 'system', scope 'school', no team, no recipient, required_capability
--   school.feature.manage. No new kind and no new subject (NOTIFICATIONS D1:
--   'system' and the subject 'system' stand). Written only for a grant that
--   actually switches the module off when it lapses (the flag not locked and
--   its default off), once each:
--     fourteen days before   low, "{Module} switches off for {School} on
--                            {date}", body §5's sentence; it expires at the
--                            start of the lapse day.
--     on the day             medium, "{Module} is off for {School} from
--                            today", body "Nothing recorded in it is
--                            deleted; it is shown again when the plan is
--                            renewed." Written on the day, or up to two days
--                            late for a server that slept (then "from
--                            {date}"); never later.
--   feature_grant_lapse_notice_write(text, uuid)   internal: both notices
--                           for one grant, as far as today calls for them;
--                           idempotent (each notice's subject_id is fixed by
--                           the grant, its date and which notice it is).
--   feature_grant_lapse_notices()   the sweep, the application's: every
--                           grant ending within fourteen days, or ended in
--                           the last two. The API calls it at boot and once
--                           an hour; a grant written with a date calls the
--                           writer for its own row at once.
--
-- WHO MAY CALL WHAT (every definer here pins its search_path)
--   feature_grant_lapse_notices()               scrbrd_app
--   feature_grant_lapse_notice_write(...)       nobody (the trigger and the sweep)
--   feature_switch_reason_required()            a trigger: nobody
--   feature_switch_log()                        a trigger: nobody
--   feature_grant_lapse_notice()                a trigger: nobody
-- And none to PUBLIC, nor to a managed host's anon, authenticated or
-- service_role (db/157).
--
-- EXISTING ROWS. No row of any table is changed. Every grant has no end
-- (until NULL). The fourteen flags written before anybody kept a reason keep
-- theirs NULL; the next change to one needs one. Nothing is backfilled into
-- the log: it starts with this file.
--
-- WRITERS THAT MUST NOW SAY WHY. The API (services/api/write/scouting-api.mjs)
-- asks for the reason on every change, enable and disable alike, and on every
-- grant and revoke; a write as the owner (the SQL Editor, a walk's fixture)
-- meets the same trigger.
--
-- SCHEMA FIRST. The API built with this reads feature_grant.until and calls
-- feature_grant_lapse_notices(); this file goes before it and is in
-- services/api/expected-migrations.json.

SET lock_timeout = '10s';


-- ── 0 · What it needs, and who runs it ─────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('feature_flag') IS NULL OR to_regclass('feature_grant') IS NULL
     OR to_regclass('notification') IS NULL OR to_regclass('school') IS NULL
     OR to_regprocedure('feature_enabled(text,uuid,uuid)') IS NULL
     OR to_regprocedure('scorebook_reader_on(uuid)') IS NULL OR to_regprocedure('family_list_links_on(uuid)') IS NULL
     OR to_regprocedure('sa_today()') IS NULL OR to_regprocedure('app_user_id()') IS NULL
     OR to_regprocedure('app_holds(text)') IS NULL OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL
     OR to_regprocedure('pad_scope_guard_install(regclass)') IS NULL THEN
    RAISE EXCEPTION 'db/178: the switches (db/08), the notices (db/89), scorebook_reader_on() (db/66), family_list_links_on() (db/174), sa_today() (db/128) or the pad guard (db/50) is missing; apply them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'feature_grant'::regclass), 'MEMBER')
     OR NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p
                                        WHERE p.oid = 'feature_enabled(text,uuid,uuid)'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/178: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- The three bodies this file patches, as it found them: db/08's, db/66's and
-- db/174's, or this file's own on a second paste. Anything else stops here.
CREATE OR REPLACE FUNCTION pg_temp._v178_fold(t text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(t), '\s+', ' ', 'g'))
$$ LANGUAGE sql IMMUTABLE;

DROP TABLE IF EXISTS pg_temp._v178_bodies;
CREATE TEMP TABLE _v178_bodies (what text PRIMARY KEY, was text, mine text, file text,
                                src text, cfg text, acl text, secdef boolean, vol "char", owner_ oid);
INSERT INTO _v178_bodies (what, was, mine, file, src, cfg, acl, secdef, vol, owner_)
SELECT x.what, x.was, x.mine, x.file,
       p.prosrc, array_to_string(p.proconfig, ','), p.proacl::text, p.prosecdef, p.provolatile, p.proowner
  FROM (VALUES
    ('feature_enabled(text,uuid,uuid)', '5c9766b3a79209ded487d0fdd0cdad3f', 'cb237f514b3c5541492b67b445057f2e', 'db/08'),
    ('scorebook_reader_on(uuid)',       'abd48d2efac16859951c2c80f5844b42', '86c302e935ab134ac602ad5170bebc0f',       'db/66'),
    ('family_list_links_on(uuid)',      '382dbb16fcd3e6cff1c83f1e5b4f5946', '52466b18fd67c6960b5caef1170b5ee6',          'db/174')
  ) AS x(what, was, mine, file)
  JOIN pg_proc p ON p.oid = to_regprocedure(x.what);

DO $bodies$
DECLARE r record; v text;
BEGIN
  IF (SELECT count(*) FROM _v178_bodies) <> 3 THEN
    RAISE EXCEPTION 'db/178: one of the three functions this file patches is missing';
  END IF;
  FOR r IN SELECT * FROM _v178_bodies LOOP
    v := pg_temp._v178_fold(r.src);
    IF v NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/178: % is neither %''s nor this file''s (md5 % of its folded body); look before replacing it',
        r.what, r.file, v;
    END IF;
  END LOOP;
END $bodies$;


-- ══════════════════════════════════════════════════════════════════
--  1 · A grant's end date (D4)
-- ══════════════════════════════════════════════════════════════════
ALTER TABLE feature_grant ADD COLUMN IF NOT EXISTS until date;
COMMENT ON COLUMN feature_grant.until IS
  'The day the grant lapses, at midnight Johannesburg (db/178, PLATFORM_CONTROLS D4). NULL: no end. feature_enabled() reads it.';
DO $until$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'feature_grant'::regclass
                    AND conname = 'feature_grant_until_needs_grant') THEN
    -- A revoke has nothing to end. Every row today has no end, so it holds.
    ALTER TABLE feature_grant ADD CONSTRAINT feature_grant_until_needs_grant CHECK (until IS NULL OR granted);
  END IF;
END $until$;


-- ══════════════════════════════════════════════════════════════════
--  2 · The control log (§6)
-- ══════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS control_change (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('feature_flag', 'feature_grant', 'feature_suppression',
                                            'standing', 'freeze', 'public_pages', 'listing_hold')),
  -- The switch's key, or a freeze's scope.
  key         text,
  -- What it was about, copied, so the row reads alone and its policy needs
  -- no join. Plain ids, not foreign keys: the log outlives what it names.
  school_id   uuid,
  match_id    uuid,
  person_id   uuid,
  before      jsonb,
  after       jsonb,
  reason      text NOT NULL CHECK (length(btrim(reason)) >= 10 AND length(reason) <= 2000),
  -- The person who made the change; NULL only for a write as the schema
  -- owner that named nobody.
  changed_by  uuid,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  -- The second person, where a later slice asks for one (D8).
  seconded_by uuid,
  seconded_at timestamptz,
  CONSTRAINT control_change_seconded_whole CHECK ((seconded_by IS NULL) = (seconded_at IS NULL))
);
CREATE INDEX IF NOT EXISTS control_change_at_idx ON control_change (changed_at DESC);
CREATE INDEX IF NOT EXISTS control_change_school_idx ON control_change (school_id, changed_at DESC) WHERE school_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS control_change_key_idx ON control_change (kind, key, changed_at DESC);
COMMENT ON TABLE control_change IS
  'The platform''s own record of its own acts: one row per change to a switch, append-only (db/178, PLATFORM_CONTROLS §6).';

ALTER TABLE control_change ENABLE ROW LEVEL SECURITY;
DO $read$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'control_change'
                    AND policyname = 'control_change_read') THEN
    CREATE POLICY control_change_read ON control_change
      FOR SELECT USING (
        app_user_id() IS NOT NULL
        AND coalesce(person_id <> app_user_id(), true)
        AND (app_holds('platform.feature.manage')
             OR app_holds('platform.tenant.manage')
             OR (school_id IS NOT NULL
                 AND app_can('audit.read', school_id, '*'::text,
                             '00000000-0000-0000-0000-000000000000'::uuid,
                             '00000000-0000-0000-0000-000000000000'::uuid)))
      );
  END IF;
END $read$;
-- A pad credential reads none of it (db/50).
SELECT pad_scope_guard_install('control_change'::regclass);
-- Read by the application; written by the triggers alone.
REVOKE ALL ON control_change FROM PUBLIC;
REVOKE ALL ON control_change FROM scrbrd_app;
GRANT SELECT ON control_change TO scrbrd_app;


-- ══════════════════════════════════════════════════════════════════
--  3 · A reason for every change (D3)
-- ══════════════════════════════════════════════════════════════════
-- Is this write a change? An insert is; an update is when it moves anything
-- but the stamp (changed_at, changed_by).
CREATE OR REPLACE FUNCTION feature_switch_reason_required() RETURNS trigger AS $$
DECLARE v_why text;
BEGIN
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'changed_at' - 'changed_by') = (to_jsonb(OLD) - 'changed_at' - 'changed_by') THEN
    RETURN NEW;
  END IF;
  v_why := to_jsonb(NEW) ->> CASE TG_TABLE_NAME WHEN 'feature_grant' THEN 'note' ELSE 'reason' END;
  IF length(btrim(coalesce(v_why, ''))) < 10 THEN
    RAISE EXCEPTION 'db/178: every change to a feature switch needs a reason of ten characters or more'
      USING ERRCODE = 'check_violation',
            DETAIL = format('%s %s: %s', TG_TABLE_NAME, NEW.key,
                            CASE WHEN v_why IS NULL THEN 'no reason' ELSE 'the reason is under ten characters' END),
            HINT = 'Say why, in ten characters or more.';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER feature_switch_reason
  BEFORE INSERT OR UPDATE ON feature_flag
  FOR EACH ROW EXECUTE FUNCTION feature_switch_reason_required();
CREATE OR REPLACE TRIGGER feature_switch_reason
  BEFORE INSERT OR UPDATE ON feature_grant
  FOR EACH ROW EXECUTE FUNCTION feature_switch_reason_required();


-- ══════════════════════════════════════════════════════════════════
--  4 · Every change, logged (§6)
-- ══════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION feature_switch_log() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'changed_at' - 'changed_by') = (to_jsonb(OLD) - 'changed_at' - 'changed_by') THEN
    RETURN NULL;
  END IF;
  INSERT INTO control_change (kind, key, school_id, before, after, reason, changed_by)
  VALUES (TG_TABLE_NAME, NEW.key,
          CASE WHEN TG_TABLE_NAME = 'feature_grant' THEN (to_jsonb(NEW) ->> 'school_id')::uuid END,
          CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END,
          to_jsonb(NEW),
          to_jsonb(NEW) ->> CASE TG_TABLE_NAME WHEN 'feature_grant' THEN 'note' ELSE 'reason' END,
          coalesce(app_user_id(), (to_jsonb(NEW) ->> 'changed_by')::uuid));
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER feature_switch_logged
  AFTER INSERT OR UPDATE ON feature_flag
  FOR EACH ROW EXECUTE FUNCTION feature_switch_log();
CREATE OR REPLACE TRIGGER feature_switch_logged
  AFTER INSERT OR UPDATE ON feature_grant
  FOR EACH ROW EXECUTE FUNCTION feature_switch_log();


-- ══════════════════════════════════════════════════════════════════
--  5 · The two lapse notices (§4.1, §5)
-- ══════════════════════════════════════════════════════════════════
-- One grant: whichever of its two notices today calls for and it has not
-- had. How many it wrote.
CREATE OR REPLACE FUNCTION feature_grant_lapse_notice_write(p_key text, p_school uuid) RETURNS integer AS $$
DECLARE
  g        feature_grant%ROWTYPE;
  f        feature_flag%ROWTYPE;
  v_today  date := sa_today();
  v_school text;
  v_module text;
  v_on     text;
  v_subj   uuid;
  v_title  text;
  v_body   text;
  n        integer := 0;
BEGIN
  SELECT * INTO g FROM feature_grant WHERE key = p_key AND school_id = p_school;
  IF NOT FOUND OR NOT g.granted OR g.until IS NULL THEN RETURN 0; END IF;
  SELECT * INTO f FROM feature_flag WHERE key = p_key;
  -- Only a lapse that switches something off is told: a locked flag ignores
  -- the grant, and a default that is on answers the same after it.
  IF NOT FOUND OR f.locked OR f.enabled THEN RETURN 0; END IF;
  SELECT s.name INTO v_school FROM school s WHERE s.id = p_school;
  v_school := coalesce(nullif(btrim(v_school), ''), 'your school');
  v_module := coalesce(nullif(btrim(f.label), ''), f.key);
  v_on     := to_char(g.until, 'FMDD FMMonth YYYY');

  -- Fourteen days before, and until the day.
  IF v_today >= g.until - 14 AND v_today < g.until THEN
    v_subj := md5(format('db/178 grant lapse ahead %s %s %s', g.key, g.school_id, g.until))::uuid;
    IF NOT EXISTS (SELECT 1 FROM notification x WHERE x.subject_kind = 'system' AND x.subject_id = v_subj) THEN
      v_title := format('%s switches off for %s on %s', v_module, v_school, v_on);
      v_body  := format('%s switches off for %s on %s, when your plan ends. Nothing recorded in it is deleted; '
                        'it is shown again when the plan is renewed.', v_module, v_school, v_on);
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id, expires_at)
      VALUES (g.school_id, NULL, 'school', 'system', 'low', v_title, v_body,
              'school.feature.manage', false, 'system', v_subj,
              g.until::timestamp AT TIME ZONE 'Africa/Johannesburg');
      n := n + 1;
    END IF;
  END IF;

  -- On the day, or up to two days late for a server that slept.
  IF v_today >= g.until AND v_today <= g.until + 2 THEN
    v_subj := md5(format('db/178 grant lapse today %s %s %s', g.key, g.school_id, g.until))::uuid;
    IF NOT EXISTS (SELECT 1 FROM notification x WHERE x.subject_kind = 'system' AND x.subject_id = v_subj) THEN
      v_title := CASE WHEN v_today = g.until
                      THEN format('%s is off for %s from today', v_module, v_school)
                      ELSE format('%s is off for %s from %s', v_module, v_school, v_on) END;
      v_body  := 'Nothing recorded in it is deleted; it is shown again when the plan is renewed.';
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id, expires_at)
      VALUES (g.school_id, NULL, 'school', 'system', 'medium', v_title, v_body,
              'school.feature.manage', false, 'system', v_subj,
              (g.until + 30)::timestamp AT TIME ZONE 'Africa/Johannesburg');
      n := n + 1;
    END IF;
  END IF;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The sweep: every grant whose notices may be due today. The API's to call.
CREATE OR REPLACE FUNCTION feature_grant_lapse_notices() RETURNS integer AS $$
DECLARE g record; n integer := 0;
BEGIN
  FOR g IN SELECT key, school_id FROM feature_grant
            WHERE granted AND until IS NOT NULL
              AND until BETWEEN sa_today() - 2 AND sa_today() + 14
            ORDER BY until, key, school_id LOOP
    n := n + feature_grant_lapse_notice_write(g.key, g.school_id);
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A grant written with a date already within fourteen days is told at once.
-- A notice that cannot be raised never stops the grant (db/135's rule): a
-- WARNING in the server's log.
CREATE OR REPLACE FUNCTION feature_grant_lapse_notice() RETURNS trigger AS $$
BEGIN
  BEGIN
    PERFORM feature_grant_lapse_notice_write(NEW.key, NEW.school_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'db/178: the lapse notice for % at % was not raised (SQLSTATE %)', NEW.key, NEW.school_id, SQLSTATE;
  END;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER feature_grant_lapse_notice
  AFTER INSERT OR UPDATE OF granted, until ON feature_grant
  FOR EACH ROW WHEN (NEW.granted AND NEW.until IS NOT NULL)
  EXECUTE FUNCTION feature_grant_lapse_notice();


-- ══════════════════════════════════════════════════════════════════
--  6 · The grant branch learns the date (§4.1)
-- ══════════════════════════════════════════════════════════════════
-- Each by needle: the one line that reads a grant, and nothing else. The
-- re-emitted body must be the old one with that line changed, with the same
-- path, grants, definer, volatility and owner.
DO $patch$
DECLARE
  r record; b _v178_bodies%ROWTYPE; n int; v_needle text; v_patch text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('feature_enabled(text,uuid,uuid)',
          '                      WHERE g.key = p_key AND g.school_id = p_school),' || chr(10),
          '                      WHERE g.key = p_key AND g.school_id = p_school' || chr(10)
       || '                        -- db/178: a grant with an end date lapses at midnight' || chr(10)
       || '                        -- Johannesburg on it (PLATFORM_CONTROLS D4).' || chr(10)
       || '                        AND (g.until IS NULL OR g.until > sa_today())),' || chr(10)),
      ('scorebook_reader_on(uuid)',
          'g.school_id = p_school AND g.granted)',
          'g.school_id = p_school AND g.granted' || chr(10)
       || '                  -- db/178: and not lapsed (PLATFORM_CONTROLS D4).' || chr(10)
       || '                  AND (g.until IS NULL OR g.until > sa_today()))'),
      ('family_list_links_on(uuid)',
          'g.school_id = p_school AND g.granted)',
          'g.school_id = p_school AND g.granted' || chr(10)
       || '                  -- db/178: and not lapsed (PLATFORM_CONTROLS D4).' || chr(10)
       || '                  AND (g.until IS NULL OR g.until > sa_today()))')
    ) AS x(fn, needle, patch)
  LOOP
    SELECT * INTO b FROM _v178_bodies WHERE what = r.fn;
    IF position('-- db/178: ' IN b.src) > 0 THEN CONTINUE; END IF;   -- a second paste (§0 checked it is this file's)
    n := (length(b.src) - length(replace(b.src, r.needle, ''))) / length(r.needle);
    IF n <> 1 THEN
      RAISE EXCEPTION 'db/178: % holds its needle % times, not once: look before replacing it', r.fn, n;
    END IF;
    EXECUTE replace(pg_get_functiondef(r.fn::regprocedure), r.needle, r.patch);
    IF (SELECT p.prosrc FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM replace(b.src, r.needle, r.patch)
       OR (SELECT array_to_string(p.proconfig, ',') FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.cfg
       OR (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.acl
       OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.secdef
       OR (SELECT p.provolatile FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.vol
       OR (SELECT p.proowner FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.owner_ THEN
      RAISE EXCEPTION 'db/178: re-emitting % changed more than its grant test', r.fn;
    END IF;
  END LOOP;
END $patch$;


-- ══════════════════════════════════════════════════════════════════
--  7 · Who may call what
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE
  f text; r text;
  v_doors    text[] := ARRAY['feature_grant_lapse_notices()'];
  v_internal text[] := ARRAY['feature_grant_lapse_notice_write(text,uuid)', 'feature_switch_reason_required()',
                             'feature_switch_log()', 'feature_grant_lapse_notice()'];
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
      EXECUTE format('REVOKE ALL ON control_change FROM %I', r);
      FOREACH f IN ARRAY v_doors || v_internal LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r);
      END LOOP;
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  8 · What this file promised, checked in the same paste
-- ══════════════════════════════════════════════════════════════════
-- The behaviour is asserted live in db/99 §153 and walked through the API by
-- tools/smoke-modules.mjs.
DO $check$
DECLARE r record; v text; t text;
BEGIN
  -- The three bodies are this file's now.
  FOR r IN SELECT * FROM _v178_bodies LOOP
    v := pg_temp._v178_fold((SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure(r.what)));
    IF v IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/178: % is not this file''s body after the patch (md5 %)', r.what, v;
    END IF;
  END LOOP;
  -- The log: row security on, one permissive read policy, the application
  -- reading and nothing more.
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'control_change'::regclass) THEN
    RAISE EXCEPTION 'db/178: control_change is not under row security';
  END IF;
  IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'control_change'::regclass AND p.polpermissive) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'control_change'::regclass
                       AND p.polname = 'control_change_read' AND p.polcmd = 'r' AND p.polpermissive) THEN
    RAISE EXCEPTION 'db/178: control_change has a permissive policy other than its read';
  END IF;
  IF NOT has_table_privilege('scrbrd_app', 'control_change', 'SELECT')
     OR has_table_privilege('scrbrd_app', 'control_change', 'INSERT')
     OR has_table_privilege('scrbrd_app', 'control_change', 'UPDATE')
     OR has_table_privilege('scrbrd_app', 'control_change', 'DELETE')
     OR has_table_privilege('scrbrd_app', 'control_change', 'TRUNCATE') THEN
    RAISE EXCEPTION 'db/178: the application may do more than read control_change';
  END IF;
  -- The triggers, on both tables.
  FOREACH t IN ARRAY ARRAY['feature_flag', 'feature_grant'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = t::regclass AND g.tgname = 'feature_switch_reason'
                      AND g.tgfoid = 'feature_switch_reason_required()'::regprocedure AND g.tgenabled = 'O')
       OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = t::regclass AND g.tgname = 'feature_switch_logged'
                         AND g.tgfoid = 'feature_switch_log()'::regprocedure AND g.tgenabled = 'O') THEN
      RAISE EXCEPTION 'db/178: % is missing its reason or its log trigger', t;
    END IF;
  END LOOP;
  -- The doors.
  IF NOT has_function_privilege('scrbrd_app', 'feature_grant_lapse_notices()', 'EXECUTE')
     OR has_function_privilege('scrbrd_app', 'feature_grant_lapse_notice_write(text,uuid)', 'EXECUTE')
     OR has_function_privilege('scrbrd_app', 'feature_switch_log()', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/178: the application''s doors are not as this file grants them';
  END IF;
END $check$;
DROP TABLE _v178_bodies;
DROP FUNCTION pg_temp._v178_fold(text);


-- ── 9 · The lock limit back as it was ──────────────────────────────
RESET lock_timeout;
