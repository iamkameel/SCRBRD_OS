-- ══════════════════════════════════════════════════════════════════
--  181 · Platform controls: the follow-ups to db/178 and db/179
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/PLATFORM_CONTROLS.md §3, §4.1, §5 and §6, on
-- Kameel's word of 2 Dec 2026 ("all as recommended"). db/178 and db/179 are
-- shipped and do not move; what they do changes here. Its proof is db/99
-- §156, walked through the API by tools/smoke-modules.mjs.
--
-- ── WHAT IT CHANGES ────────────────────────────────────────────────
--   control_reason_ok(text)  new: a reason counts its letters, not its
--                           spaces. Ten characters or more once every space,
--                           tab, line break, non-breaking and zero-width
--                           character is taken out (D3, db/90's rule). Asked by
--                           the switches' trigger, by the platform's two doors
--                           (platform_control_set(), public_listing_hold()) and
--                           by a CHECK on every new row of the control log.
--   feature_switch_reason_required()   (the trigger of db/178 on
--                           feature_flag and feature_grant), replaced whole:
--                           · a change needs a reason of its own: one whose
--                             letters (spaces of every kind out, case aside)
--                             are the last change's is refused ("say why
--                             again"), so no change rides on the words of the
--                             one before it;
--                           · the reason is counted as above;
--                           · a write that moves only the stamp (changed_at,
--                             changed_by) by a signed-in person keeps the
--                             stamp it had: who last moved a switch is not
--                             rewritten by a write that moved nothing.
--   feature_switch_deleted   AFTER DELETE on feature_flag and feature_grant:
--                           a switch deleted (by the schema owner; the
--                           application has no DELETE) leaves its row in the
--                           control log, before as the whole row, after
--                           empty, with the reason the session set in
--                           scrbrd.control_reason, or the words "Deleted
--                           with no reason given."; a grant's live lapse
--                           notices are withdrawn with it. Nothing is
--                           deleted without a record. (Kameel's K4 asked
--                           that a switch never be deleted; this logs the
--                           owner's delete rather than refusing it, so a
--                           school removed with its grants still can be:
--                           his call, on the DEPLOYING card.)
--   feature_switch_never_truncated, control_change_never_truncated
--                           BEFORE TRUNCATE: refused (a truncate deletes
--                           without a row to log).
--   control_change_append_only   BEFORE UPDATE OR DELETE on control_change:
--                           refused, the owner included. Its retention
--                           (five years, INCIDENTS D17) will be a door of its
--                           own that records what it removes.
--   control_change_read      the policy, re-made: a school's auditor is one
--                           holding audit.read at that school school-wide
--                           (control_change_school_auditor(): no side, no
--                           fixture), not one narrowed to a side or a fixture.
--   The lapse notices (db/178 §5):
--     feature_grant_lapse_notice_write(text, uuid)   replaced whole: it asks
--                           whether this school's office notice is live
--                           before writing (the school, the capability and
--                           not expired), never only whether some row with
--                           the same subject exists.
--     feature_grant_lapse_notices_withdraw(text, uuid, date)   new, internal:
--                           a grant's two notices for one end date, expired
--                           now.
--     feature_grant_lapse_notice()   replaced whole, and its trigger now fires
--                           on every change of granted or until: a renewal,
--                           a new date, a revoke or a date taken off
--                           withdraws the notices of the date that no longer
--                           holds, then writes what the new date calls for.
--     feature_flag_lapse_notices     new, AFTER UPDATE OF enabled, locked on
--                           feature_flag: a default switched on, or the flag
--                           locked, withdraws every lapse notice of that key
--                           (a lapse then switches nothing off). Switched
--                           back, the hourly sweep writes them again.
--   platform_control_set(text, text, text), public_listing_hold(uuid, boolean,
--   text)                    (db/179), each by needle: the reason counted as
--                           above, and nothing else.
--   support_access_begin(uuid, text, text, text, integer)
--                           on Johannesburg's day. db/128 moved it from
--                           db/57's current_date to sa_today(); a database
--                           still holding db/57's body gets db/128's exactly
--                           (the same md5 db/128 pins, so db/128's own guard
--                           still passes). A database holding db/128's
--                           already is left alone.
--
-- WHO MAY CALL WHAT (every definer here pins its search_path)
--   control_reason_ok(text), control_reason_key(text) scrbrd_app (IMMUTABLE)
--   control_change_school_auditor(uuid)              scrbrd_app (the log's policy)
--   feature_grant_lapse_notices_withdraw(...)        nobody (the triggers)
--   feature_switch_deleted_log(), switch_never_truncated(),
--   control_change_append_only(), feature_flag_lapse_notice()
--                                                    triggers: nobody
-- And none to PUBLIC beyond control_reason_ok(), nor to a managed host's
-- anon, authenticated or service_role (db/157).
--
-- EXISTING ROWS. Nothing is changed or backfilled. The control log's new
-- CHECK is NOT VALID: it holds every row written from now on and asks
-- nothing of the rows already there.
--
-- WRITERS THAT MUST NOW SAY WHY AGAIN. The API sends a fresh reason with
-- every change (services/api/write/scouting-api.mjs). A write as the owner
-- that changes a switch and leaves its old reason in place (a walk's
-- fixture, the SQL Editor) is now refused, by name; each walk that toggles
-- a module says which way it went.
--
-- Safe to paste twice: CREATE OR REPLACE, policies and triggers re-made,
-- the CHECK added only when missing, each body it replaces checked by md5
-- to be db/178's, db/179's, db/57's or db/128's, or this file's own.

SET lock_timeout = '10s';


-- ── 0 · What it needs, and who runs it ─────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('control_change') IS NULL OR to_regclass('feature_flag') IS NULL OR to_regclass('feature_grant') IS NULL
     OR to_regclass('platform_control') IS NULL OR to_regclass('public_listing') IS NULL
     OR to_regclass('player_departure') IS NULL OR to_regprocedure('player_departure_office(uuid)') IS NULL
     OR to_regprocedure('feature_switch_reason_required()') IS NULL OR to_regprocedure('feature_switch_log()') IS NULL
     OR to_regprocedure('feature_grant_lapse_notice_write(text,uuid)') IS NULL
     OR to_regprocedure('feature_grant_lapse_notice()') IS NULL
     OR to_regprocedure('platform_control_set(text,text,text)') IS NULL
     OR to_regprocedure('public_listing_hold(uuid,boolean,text)') IS NULL
     OR to_regprocedure('support_access_begin(uuid,text,text,text,integer)') IS NULL
     OR to_regprocedure('sa_today()') IS NULL OR to_regprocedure('app_user_id()') IS NULL
     OR to_regprocedure('app_holds(text)') IS NULL OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/181: db/178 (the control log), db/179 (the platform''s doors), db/180 (a pupil leaving) or db/128 (the SA day) is missing; apply them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'control_change'::regclass), 'MEMBER')
     OR NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p
                                        WHERE p.oid = 'platform_control_set(text,text,text)'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/181: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- The bodies this file replaces or patches, as it found them, or as it
-- leaves them (a second paste). Anything else stops here.
CREATE OR REPLACE FUNCTION pg_temp._v181_fold(t text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(t), '\s+', ' ', 'g'))
$$ LANGUAGE sql IMMUTABLE;

DROP TABLE IF EXISTS pg_temp._v181_bodies;
CREATE TEMP TABLE _v181_bodies (what text PRIMARY KEY, was text[], mine text, file text,
                                src text, cfg text, acl text, secdef boolean, vol "char", owner_ oid);
INSERT INTO _v181_bodies (what, was, mine, file, src, cfg, acl, secdef, vol, owner_)
SELECT x.what, x.was, x.mine, x.file,
       p.prosrc, array_to_string(p.proconfig, ','), p.proacl::text, p.prosecdef, p.provolatile, p.proowner
  FROM (VALUES
    ('feature_switch_reason_required()',            ARRAY['6a79cb45a64d1df934dcbe5b8da50263'], 'fcf82158ccc4f10457e8397f9372cb79',  'db/178'),
    ('feature_grant_lapse_notice_write(text,uuid)', ARRAY['bca4546637d1ba50425482b47b3ad717'], '174da128cbcb9e940832d77709c2bbc2',   'db/178'),
    ('feature_grant_lapse_notice()',                ARRAY['e6cd8ecee1a789464b108e7ece980bfb'], 'ea1b0de90cbc37cc18ff7dc2deecf1d9',  'db/178'),
    ('platform_control_set(text,text,text)',        ARRAY['7b4a7e29fd88a553084a23f488229176'], '483461153ec650a02ec6a1a44dbfd048', 'db/179'),
    ('public_listing_hold(uuid,boolean,text)',      ARRAY['0eb60d78b05d607af96fda1693b6b332'], '86f47be56a1dd6b1b6726e080259591e',    'db/179'),
    -- db/57's (current_date) or db/128's (sa_today()); db/128's is the end.
    ('support_access_begin(uuid,text,text,text,integer)',
                                                    ARRAY['144a13a6515a714af395e1aeda311d3f'], 'ed44daf8f4c7873cd3d9fecdf693baf0', 'db/57 or db/128')
  ) AS x(what, was, mine, file)
  JOIN pg_proc p ON p.oid = to_regprocedure(x.what);

DO $bodies$
DECLARE r record; v text;
BEGIN
  IF (SELECT count(*) FROM _v181_bodies) <> 6 THEN
    RAISE EXCEPTION 'db/181: one of the six functions this file replaces is missing';
  END IF;
  FOR r IN SELECT * FROM _v181_bodies LOOP
    v := pg_temp._v181_fold(r.src);
    IF NOT (v = ANY (r.was) OR v = r.mine) THEN
      RAISE EXCEPTION 'db/181: % is neither %''s nor this file''s (md5 % of its folded body); look before replacing it',
        r.what, r.file, v;
    END IF;
  END LOOP;
END $bodies$;


-- ══════════════════════════════════════════════════════════════════
--  1 · A reason counts its letters (D3)
-- ══════════════════════════════════════════════════════════════════
-- Ten characters or more once every kind of space is taken out: spaces,
-- tabs, line breaks, the non-breaking space and the zero-width characters.
-- "No rule can make a reason true"; this one only stops a blank one.
-- The reason's letters: every kind of space out (spelt as escapes, so no
-- editor can lose one), in lower case. Two reasons are the same reason when
-- their letters are.
CREATE OR REPLACE FUNCTION control_reason_key(p_reason text) RETURNS text AS $$
  SELECT lower(regexp_replace(coalesce(p_reason, ''), '[\s\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF]', '', 'g'))
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE FUNCTION control_reason_ok(p_reason text) RETURNS boolean AS $$
  SELECT char_length(control_reason_key(p_reason)) >= 10
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

-- Every new row of the control log (the doors and the triggers alike).
DO $check$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'control_change'::regclass
                    AND conname = 'control_change_reason_says_something') THEN
    ALTER TABLE control_change ADD CONSTRAINT control_change_reason_says_something
      CHECK (control_reason_ok(reason)) NOT VALID;
  END IF;
END $check$;


-- ══════════════════════════════════════════════════════════════════
--  2 · A change needs its own reason (D3)
-- ══════════════════════════════════════════════════════════════════
-- Is this write a change? An insert is; an update is when it moves anything
-- but the stamp (changed_at, changed_by). A change needs a reason that says
-- something, and on an update one that is not the last change's.
CREATE OR REPLACE FUNCTION feature_switch_reason_required() RETURNS trigger AS $$
DECLARE v_why text; v_was text; v_col text := CASE TG_TABLE_NAME WHEN 'feature_grant' THEN 'note' ELSE 'reason' END;
BEGIN
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'changed_at' - 'changed_by') = (to_jsonb(OLD) - 'changed_at' - 'changed_by') THEN
    -- db/181: a write that moves only the stamp is no change, and a
    -- signed-in person cannot move the stamp with it: who last changed the
    -- switch, and when, stay as they were.
    IF app_user_id() IS NOT NULL THEN
      NEW.changed_by := OLD.changed_by;
      NEW.changed_at := OLD.changed_at;
    END IF;
    RETURN NEW;
  END IF;
  v_why := to_jsonb(NEW) ->> v_col;
  IF NOT control_reason_ok(v_why) THEN
    RAISE EXCEPTION 'db/178: every change to a feature switch needs a reason of ten characters or more'
      USING ERRCODE = 'check_violation',
            DETAIL = format('%s %s: %s', TG_TABLE_NAME, NEW.key,
                            CASE WHEN v_why IS NULL THEN 'no reason' ELSE 'the reason is under ten characters' END),
            HINT = 'Say why, in ten characters or more.';
  END IF;
  -- db/181: a change does not ride on the words of the change before it.
  IF TG_OP = 'UPDATE' THEN
    v_was := to_jsonb(OLD) ->> v_col;
    IF control_reason_key(v_why) = control_reason_key(v_was) THEN
      -- "needs a reason": an API from before db/181 answers it as a refusal
      -- in words, not as an error.
      RAISE EXCEPTION 'db/181: this change needs a reason of its own: it carries the same reason as the change before it'
        USING ERRCODE = 'check_violation',
              DETAIL = format('%s %s: the reason is the last change''s', TG_TABLE_NAME, NEW.key),
              HINT = 'Say why again: every change needs its own reason.';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  3 · Nothing deleted without a record (§3 item 6, Kameel K4)
-- ══════════════════════════════════════════════════════════════════
-- A switch deleted leaves its row in the log. The application holds no
-- DELETE on either table; the schema owner can, and his delete is recorded
-- with the reason he set (SET LOCAL scrbrd.control_reason = '...'), or with
-- the plain fact that he gave none.
CREATE OR REPLACE FUNCTION feature_switch_deleted_log() RETURNS trigger AS $$
DECLARE v_why text := nullif(btrim(coalesce(current_setting('scrbrd.control_reason', true), '')), '');
BEGIN
  INSERT INTO control_change (kind, key, school_id, before, after, reason, changed_by)
  VALUES (TG_TABLE_NAME, OLD.key,
          CASE WHEN TG_TABLE_NAME = 'feature_grant' THEN (to_jsonb(OLD) ->> 'school_id')::uuid END,
          to_jsonb(OLD), NULL,
          CASE WHEN control_reason_ok(v_why) THEN left(v_why, 2000)
               ELSE 'Deleted with no reason given.' END,
          app_user_id());
  -- A grant that is gone lapses nothing: its office notices go with it.
  IF TG_TABLE_NAME = 'feature_grant' AND OLD.granted AND OLD.until IS NOT NULL THEN
    PERFORM feature_grant_lapse_notices_withdraw(OLD.key, OLD.school_id, OLD.until);
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER feature_switch_deleted
  AFTER DELETE ON feature_flag
  FOR EACH ROW EXECUTE FUNCTION feature_switch_deleted_log();
CREATE OR REPLACE TRIGGER feature_switch_deleted
  AFTER DELETE ON feature_grant
  FOR EACH ROW EXECUTE FUNCTION feature_switch_deleted_log();

-- A truncate deletes with no row to record: refused on the switches and the log.
CREATE OR REPLACE FUNCTION switch_never_truncated() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'db/181: % is never truncated: a switch is revoked with a reason, and the control log is kept', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER feature_switch_never_truncated
  BEFORE TRUNCATE ON feature_flag
  FOR EACH STATEMENT EXECUTE FUNCTION switch_never_truncated();
CREATE OR REPLACE TRIGGER feature_switch_never_truncated
  BEFORE TRUNCATE ON feature_grant
  FOR EACH STATEMENT EXECUTE FUNCTION switch_never_truncated();
CREATE OR REPLACE TRIGGER control_change_never_truncated
  BEFORE TRUNCATE ON control_change
  FOR EACH STATEMENT EXECUTE FUNCTION switch_never_truncated();

-- The log is append-only, for the owner too.
CREATE OR REPLACE FUNCTION control_change_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'db/181: the control log is append-only: a row is never changed or deleted'
    USING ERRCODE = 'insufficient_privilege';
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER control_change_append_only
  BEFORE UPDATE OR DELETE ON control_change
  FOR EACH ROW EXECUTE FUNCTION control_change_append_only();

REVOKE DELETE, TRUNCATE ON feature_flag FROM scrbrd_app;
REVOKE DELETE, TRUNCATE ON feature_grant FROM scrbrd_app;


-- ══════════════════════════════════════════════════════════════════
--  4 · A school's auditor is a school-wide one (§6, D19)
-- ══════════════════════════════════════════════════════════════════
-- db/178's policy, the school's auditor asked school-wide: an audit.read
-- narrowed to a side or to one fixture reads nothing of the school's rows.
-- Whether the caller holds audit.read through a live assignment AT this
-- school for the whole school: no side, no fixture (the shape of db/179's
-- public_listing_at_school()). Liveness as app_holds() reads it (db/50).
CREATE OR REPLACE FUNCTION control_change_school_auditor(p_school uuid) RETURNS boolean AS $$
  SELECT p_school IS NOT NULL AND NOT app_pad_scoped() AND EXISTS (
    SELECT 1
      FROM role_assignment a
      JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'audit.read'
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
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP POLICY IF EXISTS control_change_read ON control_change;
CREATE POLICY control_change_read ON control_change
  FOR SELECT USING (
    coalesce(person_id <> app_user_id(), true)
    AND (app_holds('platform.feature.manage')
         OR app_holds('platform.tenant.manage')
         OR control_change_school_auditor(school_id))
  );


-- ══════════════════════════════════════════════════════════════════
--  5 · A lapse notice goes when its lapse does (§4.1)
-- ══════════════════════════════════════════════════════════════════
-- One grant's two notices for one end date, the office's (that school, that
-- capability), expired now. How many.
CREATE OR REPLACE FUNCTION feature_grant_lapse_notices_withdraw(p_key text, p_school uuid, p_until date) RETURNS integer AS $$
DECLARE n integer;
BEGIN
  IF p_until IS NULL THEN RETURN 0; END IF;
  UPDATE notification x SET expires_at = now()
   WHERE x.subject_kind = 'system'
     AND x.subject_id IN (md5(format('db/178 grant lapse ahead %s %s %s', p_key, p_school, p_until))::uuid,
                          md5(format('db/178 grant lapse today %s %s %s', p_key, p_school, p_until))::uuid)
     AND x.school_id = p_school AND x.required_capability = 'school.feature.manage'
     AND (x.expires_at IS NULL OR x.expires_at > now());
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/178's writer, with one question asked properly: is THIS school's office
-- notice for this date live (the school, the capability, not expired)?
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
    IF NOT EXISTS (SELECT 1 FROM notification x
                    WHERE x.subject_kind = 'system' AND x.subject_id = v_subj
                      AND x.school_id = g.school_id AND x.required_capability = 'school.feature.manage'
                      AND (x.expires_at IS NULL OR x.expires_at > now())) THEN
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
    IF NOT EXISTS (SELECT 1 FROM notification x
                    WHERE x.subject_kind = 'system' AND x.subject_id = v_subj
                      AND x.school_id = g.school_id AND x.required_capability = 'school.feature.manage'
                      AND (x.expires_at IS NULL OR x.expires_at > now())) THEN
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

-- On every change of granted or until: the date that no longer holds loses
-- its notices first (a renewal, a new date, a revoke, the date taken off);
-- then the new date is told as far as today calls for. A notice that cannot
-- be raised never stops the grant (db/135's rule): a WARNING in the log.
CREATE OR REPLACE FUNCTION feature_grant_lapse_notice() RETURNS trigger AS $$
BEGIN
  BEGIN
    IF TG_OP = 'UPDATE' AND OLD.granted AND OLD.until IS NOT NULL
       AND (NOT NEW.granted OR NEW.until IS DISTINCT FROM OLD.until) THEN
      PERFORM feature_grant_lapse_notices_withdraw(OLD.key, OLD.school_id, OLD.until);
    END IF;
    IF NEW.granted AND NEW.until IS NOT NULL THEN
      PERFORM feature_grant_lapse_notice_write(NEW.key, NEW.school_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'db/178: the lapse notice for % at % was not raised (SQLSTATE %)', NEW.key, NEW.school_id, SQLSTATE;
  END;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER feature_grant_lapse_notice
  AFTER INSERT OR UPDATE OF granted, until ON feature_grant
  FOR EACH ROW EXECUTE FUNCTION feature_grant_lapse_notice();

-- A default switched on, or the flag locked: a lapse switches nothing off,
-- and no school is told it will.
CREATE OR REPLACE FUNCTION feature_flag_lapse_notice() RETURNS trigger AS $$
DECLARE g record;
BEGIN
  BEGIN
    IF (NEW.enabled OR NEW.locked) AND NOT (OLD.enabled OR OLD.locked) THEN
      FOR g IN SELECT x.key, x.school_id, x.until FROM feature_grant x
                WHERE x.key = NEW.key AND x.granted AND x.until IS NOT NULL LOOP
        PERFORM feature_grant_lapse_notices_withdraw(g.key, g.school_id, g.until);
      END LOOP;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'db/181: the lapse notices of % were not withdrawn (SQLSTATE %)', NEW.key, SQLSTATE;
  END;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER feature_flag_lapse_notices
  AFTER UPDATE OF enabled, locked ON feature_flag
  FOR EACH ROW EXECUTE FUNCTION feature_flag_lapse_notice();


-- ══════════════════════════════════════════════════════════════════
--  6 · The platform's two doors count the reason's letters (db/179)
-- ══════════════════════════════════════════════════════════════════
-- And the SA day for support_access_begin() where db/57's body is live.
-- Each by needle; the re-emitted body must be the old one with the needle
-- changed, with the same path, grants, definer, volatility and owner.
DO $patch$
DECLARE
  r record; b _v181_bodies%ROWTYPE; n int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('platform_control_set(text,text,text)',
          'IF char_length(v_reason) < 10 THEN',
          'IF NOT control_reason_ok(v_reason) THEN  -- db/181: its letters, not its spaces'),
      ('public_listing_hold(uuid,boolean,text)',
          'IF char_length(v_reason) < 10 THEN',
          'IF NOT control_reason_ok(v_reason) THEN  -- db/181: its letters, not its spaces'),
      ('support_access_begin(uuid,text,text,text,integer)',
          'VALUES (v_actor, p_role, p_school, p_team, true, current_date, v_until)',
          'VALUES (v_actor, p_role, p_school, p_team, true, sa_today(), v_until)')
    ) AS x(fn, needle, patch)
  LOOP
    SELECT * INTO b FROM _v181_bodies WHERE what = r.fn;
    -- Already this file's (or db/128's): nothing to do.
    IF pg_temp._v181_fold(b.src) = b.mine THEN CONTINUE; END IF;
    n := (length(b.src) - length(replace(b.src, r.needle, ''))) / length(r.needle);
    IF n <> 1 THEN
      RAISE EXCEPTION 'db/181: % holds its needle % times, not once: look before replacing it', r.fn, n;
    END IF;
    EXECUTE replace(pg_get_functiondef(r.fn::regprocedure), r.needle, r.patch);
    IF (SELECT p.prosrc FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM replace(b.src, r.needle, r.patch)
       OR (SELECT array_to_string(p.proconfig, ',') FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.cfg
       OR (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.acl
       OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.secdef
       OR (SELECT p.provolatile FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.vol
       OR (SELECT p.proowner FROM pg_proc p WHERE p.oid = r.fn::regprocedure) IS DISTINCT FROM b.owner_ THEN
      RAISE EXCEPTION 'db/181: re-emitting % changed more than its needle', r.fn;
    END IF;
  END LOOP;
END $patch$;


-- ══════════════════════════════════════════════════════════════════
--  7 · Who may call what
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE
  f text; r text;
  v_internal text[] := ARRAY['feature_grant_lapse_notices_withdraw(text,uuid,date)', 'feature_switch_deleted_log()',
                             'switch_never_truncated()', 'control_change_append_only()', 'feature_flag_lapse_notice()',
                             'feature_switch_reason_required()', 'feature_grant_lapse_notice_write(text,uuid)',
                             'feature_grant_lapse_notice()'];
BEGIN
  FOREACH f IN ARRAY ARRAY['control_reason_ok(text)', 'control_reason_key(text)', 'control_change_school_auditor(uuid)'] LOOP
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
      FOREACH f IN ARRAY v_internal || ARRAY['control_reason_ok(text)', 'control_reason_key(text)', 'control_change_school_auditor(uuid)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r);
      END LOOP;
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  8 · What this file promised, checked in the same paste
-- ══════════════════════════════════════════════════════════════════
-- The behaviour is asserted live in db/99 §156.
DO $check$
DECLARE r record; v text; t text;
BEGIN
  FOR r IN SELECT * FROM _v181_bodies LOOP
    v := pg_temp._v181_fold((SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure(r.what)));
    IF v IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/181: % is not this file''s body after the change (md5 %)', r.what, v;
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['feature_flag', 'feature_grant'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = t::regclass AND g.tgname = 'feature_switch_deleted'
                      AND g.tgfoid = 'feature_switch_deleted_log()'::regprocedure AND g.tgenabled = 'O')
       OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = t::regclass AND g.tgname = 'feature_switch_never_truncated'
                         AND g.tgenabled = 'O')
       OR has_table_privilege('scrbrd_app', t, 'DELETE') OR has_table_privilege('scrbrd_app', t, 'TRUNCATE') THEN
      RAISE EXCEPTION 'db/181: a delete of % is not recorded, or the application may delete it', t;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'control_change'::regclass AND g.tgname = 'control_change_append_only'
                    AND g.tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'control_change'::regclass AND g.tgname = 'control_change_never_truncated'
                       AND g.tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = 'control_change'::regclass
                       AND c.conname = 'control_change_reason_says_something') THEN
    RAISE EXCEPTION 'db/181: the control log is not append-only, or its reason is not counted';
  END IF;
  IF position('control_change_school_auditor(' IN (SELECT pg_get_expr(p.polqual, p.polrelid) FROM pg_policy p
                                WHERE p.polrelid = 'control_change'::regclass AND p.polname = 'control_change_read')) = 0 THEN
    RAISE EXCEPTION 'db/181: the control log is read by an auditor narrowed to a side';
  END IF;
  IF (SELECT pg_get_triggerdef(g.oid) FROM pg_trigger g WHERE g.tgrelid = 'feature_grant'::regclass
       AND g.tgname = 'feature_grant_lapse_notice') ~ ' WHEN ' THEN
    RAISE EXCEPTION 'db/181: a revoke does not reach the lapse notice trigger';
  END IF;
  IF control_reason_ok(repeat(E'\t', 12)) OR control_reason_ok(repeat(E'\n', 12)) OR control_reason_ok(repeat(U&'\00A0', 12))
     OR control_reason_ok(repeat(U&'\1680', 12)) OR control_reason_ok(repeat(U&'\2000', 12)) OR control_reason_ok(repeat(U&'\200B', 12))
     OR control_reason_ok(repeat(U&'\200D', 12)) OR control_reason_ok(repeat(U&'\2028', 12)) OR control_reason_ok(repeat(U&'\2029', 12))
     OR control_reason_ok(repeat(U&'\202F', 12)) OR control_reason_ok(repeat(U&'\205F', 12)) OR control_reason_ok(repeat(U&'\2060', 12))
     OR control_reason_ok(repeat(U&'\3000', 12)) OR control_reason_ok(repeat(U&'\FEFF', 12))
     OR control_reason_ok(repeat(U&'\200B', 10) || 'nine char')
     OR control_reason_key(E'Off for the audit.\t' || U&'\200B') <> control_reason_key('off for the audit.')
     OR NOT control_reason_ok('Ten letters') THEN
    RAISE EXCEPTION 'db/181: control_reason_ok() does not count letters';
  END IF;
END $check$;
DROP TABLE _v181_bodies;
DROP FUNCTION pg_temp._v181_fold(text);


-- ── 9 · The lock limit back as it was ──────────────────────────────
RESET lock_timeout;
