-- ══════════════════════════════════════════════════════════════════
--  203 · The office corrects an adult's name
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. A school's first list has spelling mistakes. The office could
-- correct a pupil's name (POST /api/players/:id/name) and nobody could correct
-- a parent's, a coach's or any other adult's (the backlog's "Admin console: an
-- adult's rename"; Kameel moved it up on 23 Dec 2026). db/90 is the pattern:
-- a definer that says who may, a row for every change, a notice, a preview.
--
-- WHO MAY is db/81's auth_office_refusal(), as for disabling an account:
-- user.invite at the account's school; every standing role one the caller
-- could grant there; a platform-wide account only by a superadmin; never your
-- own. So an account with a role at another school is the platform's to rename,
-- and the refusal says so without naming the school.
--
-- A PUPIL is never renamed here (audit_names_pupil(), db/163's: an account
-- with a player record, a pupil's role now or before, or a pupil's claim).
-- His name is the player record's.
--
-- WHAT THIS CHANGES
--   + account_name_change        one row per change: was, became, who, when,
--                                an optional reason, the notice. Append-only
--                                by trigger (ENABLE ALWAYS), the owner's
--                                session included. RLS: user.invite at the
--                                school reads it, never the person it is about
--                                (the reason is the office's, db/90 D4).
--                                NO FOREIGN KEY, on purpose: a cascade could
--                                not rewrite an append-only row, and creating
--                                one locks app_user, which every sign-in writes.
--   + adult_name_refusal(text)   the rule for a name
--   + account_rename(uuid, text, text), account_rename_preview(uuid)
--   + account_name_notice_is_mine(uuid), and the PERMISSIVE SELECT policy
--     notification_name_changed: the person reads the notice about his name.
--     Every RESTRICTIVE cut on notification stands over it.
--   ~ audit_log()                gains the kind 'name': who corrected whose
--                                name, from what to what, never why. That is how
--                                a school's audit.read holders read it (READERS
--                                Q2: audit.read opens the log and no reason).
--                                Patched by needle over the live body, on code
--                                and not on comments.
--   - scrbrd_app loses UPDATE (name) on app_user. db/90 gave it back when it
--     closed `active`; no route uses it, and it was a way to change a name with
--     no row and no notice.
--
-- COPIES OF A NAME. Every list reads app_user.name and follows by itself. One
-- live copy is changed here: match_official.person_name, for a fixture not
-- completed or abandoned, where the row is linked to the account, stands, and
-- reads as the old name did, at a school whose office the caller is. The
-- officials' register (official.full_name) is no school's: it changes only for
-- a caller who keeps it (officiating.registry.manage). Left as written: a
-- finished match's sheet, a signed form, every log row, an uploaded staff list
-- (school_register), and an emergency contact (typed by the family, tied to no
-- account). staff and coach (db/00) carry no link to an account, and nothing in
-- the application writes them.
--
-- EXISTING ROWS. None is changed.
--
-- TO PASTE: any time after db/200, as the schema owner, as one run. It does not
-- need db/202. The one busy table it locks is `notification`, once, for the
-- policy; nothing is locked before it that a request could be holding, so it
-- cannot deadlock with one. A wait past ten seconds stops with lock_timeout and
-- changes nothing. Safe to paste twice: the second run changes nothing.
-- SCHEMA FIRST: services/api/expected-migrations.json lists 203.
-- Its proof is db/99 §182.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE v text; n int;
BEGIN
  IF to_regprocedure('auth_office_refusal(uuid)') IS NULL
     OR to_regprocedure('audit_names_pupil(uuid)') IS NULL
     OR to_regprocedure('audit_log(uuid,text[],timestamptz,timestamptz,text,integer)') IS NULL
     OR to_regprocedure('pad_scope_guard_install(regclass)') IS NULL
     OR to_regclass('account_status_change') IS NULL THEN
    RAISE EXCEPTION 'db/203 needs db/50, db/79, db/81, db/90 and db/163: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'app_user'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/203: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  v := (SELECT prosrc FROM pg_proc WHERE oid = 'audit_log(uuid,text[],timestamptz,timestamptz,text,integer)'::regprocedure);
  IF position('FROM account_name_change' IN v) = 0 THEN
    n := (length(v) - length(replace(v, '''recognition'', ''dob'']', ''))) / length('''recognition'', ''dob'']');
    IF n <> 1 OR v !~ E'\n +\\),\n +page AS \\(\n' THEN
      RAISE EXCEPTION 'db/203: audit_log() is not the body this file patches; look before changing it';
    END IF;
  END IF;
END $guard$;


-- ── 1 · The record ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS account_name_change (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL,
  -- The account's school then. NULL for an account with no school.
  school_id   uuid,
  was         text NOT NULL,
  became      text NOT NULL CHECK (length(became) BETWEEN 2 AND 80),
  reason      text CHECK (length(btrim(reason)) > 0 AND length(reason) <= 2000),
  changed_by  uuid NOT NULL,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  -- The notice to the person; NULL when there was no school to send it at.
  notice_id   uuid
);
COMMENT ON TABLE account_name_change IS
  'db/203: every correction of an adult''s name, append-only, written by account_rename() alone. No foreign keys, on purpose.';
CREATE INDEX IF NOT EXISTS account_name_change_user_idx ON account_name_change (user_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS account_name_change_school_idx ON account_name_change (school_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS account_name_change_notice_idx ON account_name_change (notice_id) WHERE notice_id IS NOT NULL;

CREATE OR REPLACE FUNCTION account_name_change_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'account_name_change is append-only: a row is never %d (db/203)', lower(TG_OP)
    USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER account_name_change_no_update BEFORE UPDATE ON account_name_change
  FOR EACH ROW EXECUTE FUNCTION account_name_change_append_only();
CREATE OR REPLACE TRIGGER account_name_change_no_delete BEFORE DELETE ON account_name_change
  FOR EACH ROW EXECUTE FUNCTION account_name_change_append_only();
CREATE OR REPLACE TRIGGER account_name_change_no_truncate BEFORE TRUNCATE ON account_name_change
  FOR EACH STATEMENT EXECUTE FUNCTION account_name_change_append_only();
ALTER TABLE account_name_change ENABLE ALWAYS TRIGGER account_name_change_no_update;
ALTER TABLE account_name_change ENABLE ALWAYS TRIGGER account_name_change_no_delete;
ALTER TABLE account_name_change ENABLE ALWAYS TRIGGER account_name_change_no_truncate;

ALTER TABLE account_name_change ENABLE ROW LEVEL SECURITY;
DO $read$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'account_name_change'
                    AND policyname = 'account_name_change_read') THEN
    CREATE POLICY account_name_change_read ON account_name_change
      FOR SELECT USING (
        coalesce(user_id <> app_user_id(), false)
        AND app_can('user.invite', school_id, '*'::text,
                    '00000000-0000-0000-0000-000000000000'::uuid,
                    '00000000-0000-0000-0000-000000000000'::uuid)
      );
  END IF;
END $read$;
SELECT pad_scope_guard_install('account_name_change'::regclass);


-- ── 2 · What a name may be ─────────────────────────────────────────
/**
 * NULL when the name will do, else why not: name_required (under two letters)
 * · name_too_long (over 80) · name_letters. Letters of the Latin alphabet with
 * their marks (a look-alike from another alphabet is how one person's name is
 * made to pass for another's), joined by single spaces, hyphens and
 * apostrophes; a full stop ends a word (Jnr.) or stands between initials
 * (J.P.), so a web address is not a name. packages/policy/src/person-name.mjs
 * is the same rule for the API and the screen.
 */
CREATE OR REPLACE FUNCTION adult_name_refusal(p_name text) RETURNS text AS $$
DECLARE
  L constant text := '[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1E00-\u1EFF]';
  G constant text := '(?:' || L || '[\u0300-\u036F]{0,2})';
  P constant text := '(?:(?:' || G || '\.)+' || G || '?|[''\u2019]?' || G || '+(?:[''\u2019]' || G || '+)*\.?)';
BEGIN
  IF p_name IS NULL OR length(p_name) < 2 THEN RETURN 'name_required'; END IF;
  IF length(p_name) > 80 THEN RETURN 'name_too_long'; END IF;
  IF p_name !~ ('^' || P || '(?:[ -]' || P || ')*$') THEN RETURN 'name_letters'; END IF;
  IF length(p_name) - length(regexp_replace(p_name, L, '', 'g')) < 2 THEN RETURN 'name_required'; END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · Who may, asked by both doors ───────────────────────────────
/**
 * NULL when the caller may rename this account, else why not. Authority
 * first, so a stranger learns nothing about the account:
 *   not_signed_in · not_permitted · cannot_rename_yourself · superadmin_only
 *   · other_school (said only to the office of the account's own school, as
 *   db/90's preview says it; which school is never said) · pupils_name
 */
CREATE OR REPLACE FUNCTION account_rename_refusal(p_user uuid) RETURNS text AS $$
DECLARE v_me uuid := app_user_id(); v_no text; v_school uuid;
BEGIN
  IF v_me IS NULL THEN RETURN 'not_signed_in'; END IF;
  IF p_user IS NULL THEN RETURN 'not_permitted'; END IF;
  IF p_user = v_me THEN RETURN 'cannot_rename_yourself'; END IF;
  v_no := auth_office_refusal(p_user);
  IF v_no = 'not_permitted' AND NOT app_pad_scoped() THEN
    SELECT u.school_id INTO v_school FROM app_user u WHERE u.id = p_user;
    IF v_school IS NOT NULL
       AND app_can('user.invite', v_school, '*'::text,
                   '00000000-0000-0000-0000-000000000000'::uuid,
                   '00000000-0000-0000-0000-000000000000'::uuid)
       AND EXISTS (SELECT 1 FROM role_assignment a
                    WHERE a.person_id = p_user AND a.active
                      AND a.school_id IS NOT NULL AND a.school_id <> v_school
                      AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
                      AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
                      AND (a.expires_at  IS NULL OR a.expires_at  >  now())) THEN
      RETURN 'other_school';
    END IF;
  END IF;
  IF v_no IS NOT NULL THEN RETURN v_no; END IF;
  IF audit_names_pupil(p_user) THEN RETURN 'pupils_name'; END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The match sheets still to be played, or being played, that carry the account's name as it reads now. */
CREATE OR REPLACE FUNCTION account_rename_sheets(p_user uuid, p_was text) RETURNS SETOF uuid AS $$
  SELECT o.id FROM match_official o JOIN match m ON m.id = o.match_id
   WHERE o.person_id = p_user AND NOT o.withdrawn
     AND m.status NOT IN ('complete', 'abandoned')
     AND lower(btrim(regexp_replace(o.person_name, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(p_was, '\s+', ' ', 'g')))
     AND app_can('user.invite', o.school_id, '*'::text,
                 '00000000-0000-0000-0000-000000000000'::uuid,
                 '00000000-0000-0000-0000-000000000000'::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 4 · Before the act ─────────────────────────────────────────────
/** The name on record, and how many match sheets a new one would change. Refused as the act is. */
CREATE OR REPLACE FUNCTION account_rename_preview(p_user uuid)
RETURNS TABLE (ok boolean, reason text, name text, sheets integer) AS $$
DECLARE v_no text := account_rename_refusal(p_user); v_was text;
BEGIN
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, NULL::text, NULL::int; RETURN; END IF;
  SELECT u.name INTO v_was FROM app_user u WHERE u.id = p_user;
  RETURN QUERY SELECT true, NULL::text, v_was,
    (SELECT count(*)::int FROM account_rename_sheets(p_user, v_was));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 5 · The act ────────────────────────────────────────────────────
/**
 * Correct an adult's name. Refusals: account_rename_refusal()'s, then
 * name_required · name_too_long · name_letters · reason_too_long ·
 * name_unchanged. Writes the name, the live match sheets, one row and one
 * notice to the person, in one transaction. `told` is false only when the
 * account belongs to no school, so there is nowhere to send a notice.
 */
CREATE OR REPLACE FUNCTION account_rename(p_user uuid, p_name text, p_reason text DEFAULT NULL)
RETURNS TABLE (ok boolean, reason text, name text, was text, sheets integer, told boolean) AS $$
#variable_conflict use_column
DECLARE
  v_me     uuid := app_user_id();
  v_name   text := btrim(regexp_replace(normalize(coalesce(p_name, ''), NFC), '\s+', ' ', 'g'));
  v_why    text := nullif(btrim(coalesce(p_reason, '')), '');
  v_no     text;
  v_was    text;
  v_school uuid;
  v_at     uuid;
  v_change uuid := gen_random_uuid();
  v_notice uuid;
  v_sheets int;
BEGIN
  v_no := coalesce(account_rename_refusal(p_user), adult_name_refusal(v_name),
                   CASE WHEN length(v_why) > 2000 THEN 'reason_too_long' END);
  IF v_no IS NULL THEN
    SELECT u.name, u.school_id INTO v_was, v_school FROM app_user u WHERE u.id = p_user FOR UPDATE;
    IF v_was = v_name THEN v_no := 'name_unchanged'; END IF;
  END IF;
  IF v_no IS NOT NULL THEN
    RETURN QUERY SELECT false, v_no, NULL::text, NULL::text, NULL::int, NULL::boolean; RETURN;
  END IF;

  UPDATE app_user u SET name = v_name WHERE u.id = p_user;
  UPDATE match_official o SET person_name = v_name
   WHERE o.id IN (SELECT s FROM account_rename_sheets(p_user, v_was) s);
  GET DIAGNOSTICS v_sheets = ROW_COUNT;
  IF app_can('officiating.registry.manage') THEN
    UPDATE official r SET full_name = v_name
     WHERE r.person_id = p_user AND lower(btrim(r.full_name)) = lower(btrim(v_was));
  END IF;

  -- The person is told, always: an account wearing a wrong name is how
  -- somebody pretends to be somebody. At the account's school, or, for an
  -- account with none, at one where he holds a role.
  v_at := coalesce(v_school, (SELECT a.school_id FROM role_assignment a
                               WHERE a.person_id = p_user AND a.active AND a.school_id IS NOT NULL
                               ORDER BY a.created_at, a.id LIMIT 1));
  IF v_at IS NOT NULL THEN
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id)
    VALUES (v_at, NULL, 'school', 'system', 'medium', 'Your name was corrected',
            'Your name on SCRBRD was corrected to ' || v_name || ' on '
              || to_char(sa_today(), 'FMDD FMMonth YYYY')
              || '. If that is not right, tell the school office.',
            'news.read', false, 'system', v_change, p_user)
    RETURNING id INTO v_notice;
  END IF;
  INSERT INTO account_name_change (id, user_id, school_id, was, became, reason, changed_by, notice_id)
  VALUES (v_change, p_user, v_school, v_was, v_name, v_why, v_me, v_notice);
  RETURN QUERY SELECT true, NULL::text, v_name, v_was, v_sheets, v_notice IS NOT NULL;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 6 · The notice's own door ──────────────────────────────────────
-- One bit, about a notice addressed to the caller: a person whose roles have
-- ended holds no news.read, and is told all the same (db/90's way).
CREATE OR REPLACE FUNCTION account_name_notice_is_mine(p_notice uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM account_name_change c WHERE c.notice_id = p_notice AND c.user_id = app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DO $door$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification'
                    AND policyname = 'notification_name_changed') THEN
    CREATE POLICY notification_name_changed ON notification
      FOR SELECT USING (
        kind = 'system' AND recipient_id = app_user_id() AND account_name_notice_is_mine(id)
      );
  END IF;
END $door$;


-- ── 7 · On the school's audit log ──────────────────────────────────
-- Re-emitted from the catalog with two insertions and nothing else; rights,
-- settings and owner are kept by CREATE OR REPLACE.
DO $log$
DECLARE
  F constant regprocedure := 'audit_log(uuid,text[],timestamptz,timestamptz,text,integer)'::regprocedure;
  v text := (SELECT prosrc FROM pg_proc WHERE oid = F);
BEGIN
  IF position('FROM account_name_change' IN v) = 0 THEN
    EXECUTE regexp_replace(
      replace(pg_get_functiondef(F), '''recognition'', ''dob'']', '''recognition'', ''dob'', ''name'']'),
      E'\n( +\\),\n +page AS \\(\n)',
      E'\n        UNION ALL\n'
      || E'        -- account_name_change (db/203): an adult''s name corrected, and by whom. Never why.\n'
      || E'        SELECT nc.changed_at, ''name'', ''Corrected a name: '' || nc.was || '' to '' || nc.became,\n'
      || E'               nc.changed_by, NULL, nc.user_id, NULL, NULL, NULL, NULL, nc.school_id,\n'
      || E'               jsonb_build_object(''was'', nc.was, ''became'', nc.became), ''name:'' || nc.id::text\n'
      || E'          FROM account_name_change nc\n'
      || E'         WHERE ''name'' = ANY (v_kinds) AND nc.school_id = p_school\n\\1');
  END IF;
END $log$;


-- ── 8 · Who may call these, and the plain door closed ──────────────
DO $grants$
DECLARE f text; r text;
BEGIN
  REVOKE ALL ON account_name_change FROM PUBLIC, scrbrd_app;
  GRANT SELECT ON account_name_change TO scrbrd_app;
  REVOKE UPDATE (name) ON app_user FROM scrbrd_app;
  FOREACH f IN ARRAY ARRAY['adult_name_refusal(text)', 'account_rename_refusal(uuid)', 'account_rename_sheets(uuid,text)',
                           'account_rename_preview(uuid)', 'account_rename(uuid,text,text)',
                           'account_name_notice_is_mine(uuid)', 'account_name_change_append_only()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['account_rename_preview(uuid)', 'account_rename(uuid,text,text)',
                           'account_name_notice_is_mine(uuid)'] LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
  END LOOP;
  -- A managed host's API roles (Supabase grants new objects to them).
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON account_name_change FROM %I', r);
      FOREACH f IN ARRAY ARRAY['adult_name_refusal(text)', 'account_rename_refusal(uuid)', 'account_rename_sheets(uuid,text)',
                               'account_rename_preview(uuid)', 'account_rename(uuid,text,text)',
                               'account_name_notice_is_mine(uuid)', 'account_name_change_append_only()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END LOOP;
    END IF;
  END LOOP;
END $grants$;


-- ── 9 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE f text; v text;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'account_name_change'::regclass)
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'account_name_change'
                   AND permissive = 'PERMISSIVE' AND cmd <> 'SELECT')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'account_name_change'
                       AND policyname = 'pad_scope_select' AND permissive = 'RESTRICTIVE') THEN
    RAISE EXCEPTION 'db/203: account_name_change is not read-only under row-level security, cut for a pad';
  END IF;
  SELECT string_agg(p, ', ') INTO v FROM unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
   WHERE has_table_privilege('scrbrd_app', 'account_name_change', p);
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/203: the application may % account_name_change', v; END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'account_name_change'::regclass AND NOT tgisinternal
         AND tgenabled = 'A' AND tgfoid = 'account_name_change_append_only()'::regprocedure) <> 3 THEN
    RAISE EXCEPTION 'db/203: account_name_change is not append-only';
  END IF;
  IF has_column_privilege('scrbrd_app', 'app_user', 'name', 'UPDATE') THEN
    RAISE EXCEPTION 'db/203: the application may still write app_user.name';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification'
                    AND policyname = 'notification_name_changed' AND permissive = 'PERMISSIVE' AND cmd = 'SELECT') THEN
    RAISE EXCEPTION 'db/203: notification_name_changed is missing';
  END IF;
  v := (SELECT prosrc FROM pg_proc WHERE oid = 'audit_log(uuid,text[],timestamptz,timestamptz,text,integer)'::regprocedure);
  IF position('''recognition'', ''dob'', ''name'']' IN v) = 0
     OR (length(v) - length(replace(v, 'FROM account_name_change', ''))) / length('FROM account_name_change') <> 1 THEN
    RAISE EXCEPTION 'db/203: audit_log() does not carry the names once';
  END IF;
  FOREACH f IN ARRAY ARRAY['account_rename_refusal(uuid)', 'account_rename_sheets(uuid,text)', 'account_rename_preview(uuid)',
                           'account_rename(uuid,text,text)', 'account_name_notice_is_mine(uuid)'] LOOP
    IF NOT (SELECT prosecdef AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/203: % is not a definer with its search_path pinned', f;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) x
                WHERE p.oid = f::regprocedure AND x.grantee = 0) THEN
      RAISE EXCEPTION 'db/203: % is executable by PUBLIC', f;
    END IF;
    IF has_function_privilege('scrbrd_app', f, 'EXECUTE') IS DISTINCT FROM
       (f IN ('account_rename_preview(uuid)', 'account_rename(uuid,text,text)', 'account_name_notice_is_mine(uuid)')) THEN
      RAISE EXCEPTION 'db/203: the application''s right to call % is not what it should be', f;
    END IF;
  END LOOP;
END $check$;

RESET lock_timeout;
