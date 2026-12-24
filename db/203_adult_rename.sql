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
-- AND THE PRINCIPAL (Kameel, 23 Dec 2026: "The principal corrects his own
-- school's senior staff; only you correct a principal's"): an account of his
-- school holding a role there that its office could not have granted (the
-- safeguarding officer, the director of sport, the office, finance and the like).
-- Never a principal's, himself included, nor the platform's, nor somebody's with
-- a role at a second school. A live appointment, never a support session's.
-- For the rename alone: auth_office_refusal() also decides who may be disabled,
-- and is not touched.
--
-- A PUPIL is never renamed here (audit_names_pupil(), db/163's: an account
-- with a player record, a pupil's role now or before, or a pupil's claim).
-- His name is the player record's, and the name on his own sign-in follows it
-- (Kameel, 23 Dec 2026: "Yes, both change together"), by a trigger on player, so
-- for whoever may correct the record and nobody new. player_own_accounts()
-- (db/112) says which account is his own: never a parent's, nor another boy's.
-- A pupil who also scores or coaches has one account, and it follows. So does
-- one who has left, while the account is still his. An uploaded list is matched
-- on the name, so it can change only capitals and spaces: that follows and is on
-- record, and sends no notice.
--
-- WHAT THIS CHANGES
--   + account_name_change        one row per change: was, became, who, when,
--                                an optional reason, the notice, and the player
--                                record a pupil's came from. Append-only
--                                by trigger (ENABLE ALWAYS), the owner's
--                                session included. RLS: user.invite at the
--                                school reads it, never the person it is about
--                                (the reason is the office's, db/90 D4).
--                                When the account is deleted, or emptied to
--                                "Removed account" (db/168), a trigger on
--                                app_user empties the names and the reason, and
--                                keeps who, when and that a name changed.
--                                NO FOREIGN KEY, on purpose: a cascade could
--                                not rewrite an append-only row, and creating
--                                one would tie the record to a row that may go.
--   + adult_name_refusal(text)   the rule for a name
--   + account_rename(uuid, text, text, text), account_rename_preview(uuid)
--   + account_principal_at(uuid)  the caller is this school's own principal
--   + player_name_follows()      and its trigger on player, AFTER UPDATE OF
--                                full_name: the name on the pupil's own sign-in
--   + account_name_notice_is_mine(uuid), and the PERMISSIVE SELECT policy
--     notification_name_changed: the person reads the notice about his name.
--     Every RESTRICTIVE cut on notification stands over it.
--   ~ audit_log()                gains the kind 'name': who corrected whose
--                                name, from what to what, never why. That is how
--                                a school's audit.read holders read it (READERS
--                                Q2: audit.read opens the log and no reason). A
--                                pupil's correction, and an account that is a
--                                pupil's today, or gone, has both names masked,
--                                as every other row has.
--                                Patched by needle over the live body, on code
--                                and not on comments.
--   - scrbrd_app loses UPDATE (name) on app_user. db/90 gave it back when it
--     closed `active`; no route uses it, and it was a way to change a name with
--     no row and no notice.
--
-- COPIES OF A NAME. Every list reads app_user.name and follows by itself. One
-- live copy is changed here: match_official.person_name, for a fixture from today
-- on (the South African day) that has not started, where the row is linked to the
-- account, stands, and reads as the old name did, at a school whose office or
-- principal the caller is. The
-- officials' register (official.full_name) is no school's: it changes only for
-- a caller who keeps it (officiating.registry.manage). Left as written: the sheet
-- of a match started, finished or past its day, a signed form, every log row, an uploaded staff list
-- (school_register), and an emergency contact (typed by the family, tied to no
-- account). A pupil's correction changes his account and no match sheet, as
-- before this file. staff and coach (db/00) carry no link to an account, and nothing in
-- the application writes them.
--
-- EXISTING ROWS. None is changed.
--
-- TO PASTE: any time after db/200, as the schema owner, as one run. It does not
-- need db/202. It locks three busy tables, player and app_user (a trigger each) and
-- notification (a policy), all at once and first, never holding one while it waits
-- for another, so it cannot deadlock with a request. Not free within ten seconds, it
-- stops and changes nothing. Safe to paste twice: the second run changes nothing.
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
     OR to_regprocedure('player_own_accounts(uuid)') IS NULL
     OR to_regclass('account_status_change') IS NULL THEN
    RAISE EXCEPTION 'db/203 needs db/50, db/79, db/81, db/90, db/112 and db/163: paste them first';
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

-- All or none: a request that holds one may be waiting for another.
DO $locks$
DECLARE v_until timestamptz := clock_timestamp() + interval '10 seconds';
BEGIN
  LOOP
    BEGIN
      LOCK TABLE player, app_user IN SHARE ROW EXCLUSIVE MODE NOWAIT;
      LOCK TABLE notification IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF clock_timestamp() > v_until THEN
        RAISE EXCEPTION 'db/203: player, app_user or notification was busy for ten seconds. Nothing has changed: paste it again';
      END IF;
      PERFORM pg_sleep(0.1);
    END;
  END LOOP;
END $locks$;


-- ── 1 · The record ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS account_name_change (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL,
  -- The pupil whose player record was corrected (player_name_follows()). NULL
  -- for an adult's rename. A row that carries it is a child's name, whatever
  -- becomes of the account.
  player_id   uuid,
  -- The account's school then, or the player record's. NULL for an account with no school.
  school_id   uuid,
  -- Both NULL, and the reason, once the account has gone (account_gone()).
  was         text,
  became      text CHECK (length(became) BETWEEN 2 AND 80 OR player_id IS NOT NULL),
  reason      text CHECK (length(btrim(reason)) > 0 AND length(reason) <= 2000),
  -- NULL only where the schema owner corrected a player record by hand.
  changed_by  uuid CHECK (changed_by IS NOT NULL OR player_id IS NOT NULL),
  changed_at  timestamptz NOT NULL DEFAULT now(),
  -- The notice to the person; NULL when there was no school to send it at.
  notice_id   uuid,
  CONSTRAINT account_name_change_names CHECK ((was IS NULL) = (became IS NULL) AND (was IS NOT NULL OR reason IS NULL))
);
COMMENT ON TABLE account_name_change IS
  'db/203: every correction of the name on an account, append-only: an adult''s by account_rename(), a pupil''s by player_name_follows(), and nothing else writes it. The names and the reason are emptied when the account goes. No foreign keys, on purpose.';
CREATE INDEX IF NOT EXISTS account_name_change_user_idx ON account_name_change (user_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS account_name_change_school_idx ON account_name_change (school_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS account_name_change_notice_idx ON account_name_change (notice_id) WHERE notice_id IS NOT NULL;

/** Whether an account is gone: no row, or the row db/168's pupil_claim_remove_account() keeps, emptied, where the record still names it. */
CREATE OR REPLACE FUNCTION account_gone(p_user uuid) RETURNS boolean AS $$
  SELECT NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_user
                        AND NOT (u.name = 'Removed account' AND u.email = 'removed+' || u.id::text || '@removed.invalid'))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- One change is let through: the names and the reason emptied, and nothing
-- else touched, on the row of an account that is gone.
CREATE OR REPLACE FUNCTION account_name_change_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.was IS NULL AND NEW.became IS NULL AND NEW.reason IS NULL
     AND to_jsonb(NEW) - ARRAY['was', 'became', 'reason'] = to_jsonb(OLD) - ARRAY['was', 'became', 'reason']
     AND account_gone(OLD.user_id) THEN
    RETURN NEW;
  END IF;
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

-- When the account goes, its names go, whoever deletes it and however.
CREATE OR REPLACE FUNCTION account_name_change_empty() RETURNS trigger AS $$
BEGIN
  IF account_gone(OLD.id) THEN
    UPDATE account_name_change c SET was = NULL, became = NULL, reason = NULL
     WHERE c.user_id = OLD.id AND c.was IS NOT NULL;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER account_names_emptied AFTER DELETE OR UPDATE OF name, email ON app_user
  FOR EACH ROW EXECUTE FUNCTION account_name_change_empty();
ALTER TABLE app_user ENABLE ALWAYS TRIGGER account_names_emptied;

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
 * · name_too_long (over 80) · name_letters. A letter is A to Z, or one of
 * Æ Œ Ø Đ Ł ß, with up to two of the marks names are written with (é, š, the
 * Venda ṱ and ḓ, ẹ́). Refused, because each passes for another letter or strikes
 * it out: other alphabets, the click letters ǀ ǁ ǂ ǃ, a dotless i or a doubled
 * dot, a long s, a stroke laid over a letter; and a name with no A to Z in it.
 * A click is written as official records write it, with one "!" straight before a letter
 * (!Xóbile, N!xau); "|" and "/" are refused. Words are joined by single spaces,
 * hyphens and apostrophes; a full stop ends a word (Jnr.) or stands between
 * initials (J.P.), so a web address is not a name.
 * packages/policy/src/person-name.mjs is the same rule for the API and the
 * screen.
 */
CREATE OR REPLACE FUNCTION adult_name_refusal(p_name text) RETURNS text AS $$
DECLARE
  -- Decomposed, so a letter is told from its marks.
  D constant text := normalize(p_name, NFD);
  B constant text := '[A-Za-z\u00C6\u00E6\u0152\u0153\u00D8\u00F8\u0110\u0111\u0141\u0142\u00DF]';
  M constant text := '[\u0300-\u0304\u0306-\u030C\u031B\u0323\u0326-\u0328\u032D\u0331]';
  G constant text := '(?:(?![ij][\u0300-\u036F]?\u0307)' || B || M || '{0,2})';
  W constant text := '(?:(?:' || G || '*!)?' || G || '+)';
  P constant text := '(?:(?:' || G || '\.)+' || G || '?|[''\u2019]?' || W || '(?:[''\u2019]' || W || ')*\.?)';
BEGIN
  IF p_name IS NULL OR length(p_name) < 2 THEN RETURN 'name_required'; END IF;
  IF length(p_name) > 80 THEN RETURN 'name_too_long'; END IF;
  IF D !~ ('^' || P || '(?:[ -]' || P || ')*$') OR D !~ '[A-Za-z]' THEN RETURN 'name_letters'; END IF;
  IF length(D) - length(regexp_replace(D, B, '', 'g')) < 2 THEN RETURN 'name_required'; END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/** A name as it is compared: accents composed, case and spaces folded. */
CREATE OR REPLACE FUNCTION person_name_fold(p_name text) RETURNS text AS $$
  SELECT lower(btrim(regexp_replace(normalize(p_name, NFC), '\s+', ' ', 'g')))
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/** The schools an account is at: its own, and those of its roles. */
CREATE OR REPLACE FUNCTION account_schools(p_user uuid) RETURNS SETOF uuid AS $$
  SELECT u.school_id FROM app_user u WHERE u.id = p_user AND u.school_id IS NOT NULL
  UNION
  SELECT a.school_id FROM role_assignment a WHERE a.person_id = p_user AND a.active AND a.school_id IS NOT NULL
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Whether another adult at a school of this account's has exactly this name. Never says that a pupil has it. */
CREATE OR REPLACE FUNCTION account_name_taken(p_user uuid, p_name text) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM app_user u
                  WHERE u.id <> p_user AND person_name_fold(u.name) = person_name_fold(p_name)
                    AND NOT audit_names_pupil(u.id)
                    AND EXISTS (SELECT account_schools(p_user) INTERSECT SELECT account_schools(u.id)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · Who may, asked by both doors ───────────────────────────────
/**
 * Whether the caller is this school's own principal: a live appointment there.
 * Never a support session's (the only appointment that expires, db/22), a pad's,
 * or anybody's who also holds a role for the whole platform.
 */
CREATE OR REPLACE FUNCTION account_principal_at(p_school uuid) RETURNS boolean AS $$
  SELECT p_school IS NOT NULL AND NOT app_pad_scoped()
     AND coalesce(bool_or(a.role = 'principal' AND a.school_id = p_school AND a.expires_at IS NULL
                          AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)), false)
     AND NOT bool_or(a.school_id IS NULL)
    FROM role_assignment a
   WHERE a.person_id = app_user_id() AND a.active
     AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
     AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
     AND (a.expires_at  IS NULL OR a.expires_at  >  now())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * NULL when the caller may rename this account, else why not. Authority
 * first, so a stranger learns nothing about the account:
 *   not_signed_in · not_permitted · cannot_rename_yourself · superadmin_only
 *   · other_school (said only to the office of the account's own school, as
 *   db/90's preview says it, and to its principal about senior staff; which
 *   school is never said) · pupils_name
 * Where the office may not, the school's own principal is asked next, about
 * senior staff alone: somebody holding a role there that the office
 * (schooladmin) could not have granted. No refusal names a role, and nobody but
 * the principal, who reads every appointment at his school, is answered any
 * differently about one senior role than about another.
 */
CREATE OR REPLACE FUNCTION account_rename_refusal(p_user uuid) RETURNS text AS $$
DECLARE v_me uuid := app_user_id(); v_no text; v_school uuid; h record;
BEGIN
  IF v_me IS NULL THEN RETURN 'not_signed_in'; END IF;
  IF p_user IS NULL OR account_gone(p_user) THEN RETURN 'not_permitted'; END IF;
  IF p_user = v_me THEN RETURN 'cannot_rename_yourself'; END IF;
  v_no := auth_office_refusal(p_user);
  IF v_no = 'not_permitted' AND NOT app_pad_scoped() THEN
    SELECT u.school_id INTO v_school FROM app_user u WHERE u.id = p_user;
    IF account_principal_at(v_school) THEN
      SELECT bool_or(a.school_id = v_school AND a.role = 'principal') AS principal,
             bool_or(a.school_id = v_school AND a.role <> 'selfaccess'
                     AND NOT EXISTS (SELECT 1 FROM role_grantable g WHERE g.granter = 'schooladmin' AND g.role = a.role)) AS senior,
             bool_or(a.school_id IS NULL) AS platform,
             bool_or(a.school_id <> v_school) AS elsewhere
        INTO h
        FROM role_assignment a
       WHERE a.person_id = p_user AND a.active
         AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
         AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
         AND (a.expires_at  IS NULL OR a.expires_at  >  now());
      IF h.senior AND NOT h.principal THEN
        IF h.platform THEN RETURN 'superadmin_only'; END IF;
        IF h.elsewhere THEN RETURN 'other_school'; END IF;
        v_no := NULL;
      END IF;
    END IF;
    IF v_no IS NOT NULL AND v_school IS NOT NULL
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

/** The match sheets still to be played, from today on, that carry the account's name as it reads now. */
CREATE OR REPLACE FUNCTION account_rename_sheets(p_user uuid, p_was text) RETURNS SETOF uuid AS $$
  SELECT o.id FROM match_official o JOIN match m ON m.id = o.match_id
   WHERE o.person_id = p_user AND NOT o.withdrawn
     AND m.status IN ('scheduled', 'postponed')
     AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date >= sa_today()
     AND person_name_fold(o.person_name) = person_name_fold(p_was)
     AND (app_can('user.invite', o.school_id, '*'::text,
                  '00000000-0000-0000-0000-000000000000'::uuid,
                  '00000000-0000-0000-0000-000000000000'::uuid)
          OR account_principal_at(o.school_id))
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
 * Correct an adult's name. p_from is the name the caller was looking at.
 * Refusals: account_rename_refusal()'s, then name_required · name_too_long ·
 * name_letters · reason_too_long · name_changed (it is no longer p_from: somebody
 * else corrected it meanwhile) · name_unchanged · name_in_use (another adult
 * at the school has exactly this name, and no reason was given: fathers and
 * sons do share one, and so does somebody passing for a colleague). Writes the name, the live match sheets, one row and one
 * notice to the person, in one transaction. `told` is false only when the
 * account belongs to no school, so there is nowhere to send a notice.
 */
CREATE OR REPLACE FUNCTION account_rename(p_user uuid, p_name text, p_from text, p_reason text DEFAULT NULL)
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
    -- The sheets, then the account: the order duty_link() (db/166) takes them
    -- in. NO KEY, so a row being written about this person waits for nothing.
    PERFORM 1 FROM match_official o WHERE o.id IN (SELECT s FROM account_rename_sheets(p_user, p_from) s)
      ORDER BY o.id FOR NO KEY UPDATE;
    SELECT u.name, u.school_id INTO v_was, v_school FROM app_user u WHERE u.id = p_user FOR NO KEY UPDATE;
    -- Asked again, of what had committed by the time the row was ours.
    v_no := coalesce(account_rename_refusal(p_user),
                     CASE WHEN v_was IS DISTINCT FROM p_from THEN 'name_changed'
                          WHEN v_was = v_name THEN 'name_unchanged'
                          WHEN v_why IS NULL AND account_name_taken(p_user, v_name) THEN 'name_in_use' END);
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
     WHERE r.person_id = p_user AND person_name_fold(r.full_name) = person_name_fold(v_was);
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


-- ── 6 · A pupil's, when his player record is corrected ─────────────
/**
 * The name on his own sign-in becomes the one just written on his player
 * record, in the same transaction, drifted from it before or not. Who may is
 * whoever could write the record (player_update). One row in the record, and
 * one notice to him; neither the notice nor its title carries his name, so
 * none can reach a lock screen. A correction of capitals or spaces alone sends
 * no notice: that is all an uploaded list can make (it finds a boy by his
 * name), so a hundred rows never send a hundred. An account that already reads
 * so is left alone.
 */
CREATE OR REPLACE FUNCTION player_name_follows() RETURNS trigger AS $$
DECLARE u record; v_change uuid; v_notice uuid;
BEGIN
  FOR u IN SELECT x.id, x.name FROM app_user x
            WHERE x.id IN (SELECT player_own_accounts(NEW.id)) AND x.name <> NEW.full_name
            ORDER BY x.id FOR NO KEY UPDATE LOOP
    v_change := gen_random_uuid(); v_notice := NULL;
    UPDATE app_user x SET name = NEW.full_name WHERE x.id = u.id;
    IF person_name_fold(OLD.full_name) <> person_name_fold(NEW.full_name) THEN
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
      VALUES (NEW.school_id, NULL, 'school', 'system', 'medium', 'Your name was corrected',
              'Your school corrected your name on SCRBRD on ' || to_char(sa_today(), 'FMDD FMMonth YYYY')
                || '. You sign in the same way as before. If your name does not look right, tell your coach or the school office.',
              'news.read', false, 'system', v_change, u.id, NEW.id)
      RETURNING id INTO v_notice;
    END IF;
    INSERT INTO account_name_change (id, user_id, player_id, school_id, was, became, changed_by, notice_id)
    VALUES (v_change, u.id, NEW.id, NEW.school_id, u.name, NEW.full_name, app_user_id(), v_notice);
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER player_name_followed AFTER UPDATE OF full_name ON player
  FOR EACH ROW WHEN (OLD.full_name IS DISTINCT FROM NEW.full_name) EXECUTE FUNCTION player_name_follows();


-- ── 7 · The notice's own door ──────────────────────────────────────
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


-- ── 8 · On the school's audit log ──────────────────────────────────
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
      || E'        -- account_name_change (db/203): the name on an account corrected, and by whom. Never why.\n'
      || E'        -- Masked where it was a pupil''s, or the account is one''s today, or gone (and then empty).\n'
      || E'        SELECT nc.changed_at, ''name'', ''Corrected a name'' || coalesce('': '' || nn.was || '' to '' || nn.became, ''''),\n'
      || E'               nc.changed_by, NULL, nc.user_id, NULL, NULL, NULL, NULL, nc.school_id,\n'
      || E'               jsonb_strip_nulls(jsonb_build_object(''was'', nn.was, ''became'', nn.became)), ''name:'' || nc.id::text\n'
      || E'          FROM account_name_change nc\n'
      || E'         CROSS JOIN LATERAL (SELECT nc.player_id IS NOT NULL OR audit_names_pupil(nc.user_id) OR account_gone(nc.user_id) AS hide OFFSET 0) nh\n'
      || E'         CROSS JOIN LATERAL (SELECT audit_mask_name(nc.was, nh.hide) AS was, audit_mask_name(nc.became, nh.hide) AS became) nn\n'
      || E'         WHERE ''name'' = ANY (v_kinds) AND nc.school_id = p_school\n\\1');
  END IF;
END $log$;


-- ── 9 · Who may call these, and the plain door closed ──────────────
DO $grants$
DECLARE
  f text; r text;
  opened constant text[] := ARRAY['account_rename_preview(uuid)', 'account_rename(uuid,text,text,text)', 'account_name_notice_is_mine(uuid)'];
  closed constant text[] := ARRAY['adult_name_refusal(text)', 'person_name_fold(text)', 'account_schools(uuid)',
                                  'account_name_taken(uuid,text)', 'account_gone(uuid)', 'account_rename_refusal(uuid)',
                                  'account_rename_sheets(uuid,text)', 'account_name_change_append_only()', 'account_name_change_empty()',
                                  'account_principal_at(uuid)', 'player_name_follows()'];
BEGIN
  REVOKE ALL ON account_name_change FROM PUBLIC, scrbrd_app;
  GRANT SELECT ON account_name_change TO scrbrd_app;
  REVOKE UPDATE (name) ON app_user FROM scrbrd_app;
  FOREACH f IN ARRAY opened || closed LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
  END LOOP;
  FOREACH f IN ARRAY opened LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
  END LOOP;
  -- A managed host's API roles (Supabase grants new objects to them).
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON account_name_change FROM %I', r);
      FOREACH f IN ARRAY opened || closed LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END LOOP;
    END IF;
  END LOOP;
END $grants$;


-- ── 10 · What this file promised, checked in the same paste ─────────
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
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'app_user'::regclass AND tgname = 'account_names_emptied'
                    AND tgenabled = 'A' AND tgfoid = 'account_name_change_empty()'::regprocedure) THEN
    RAISE EXCEPTION 'db/203: the names would outlive the account';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'player'::regclass AND tgname = 'player_name_followed'
                    AND tgenabled <> 'D' AND tgfoid = 'player_name_follows()'::regprocedure) THEN
    RAISE EXCEPTION 'db/203: a pupil''s sign-in would keep the old name';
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
                           'account_rename(uuid,text,text,text)', 'account_name_notice_is_mine(uuid)', 'account_schools(uuid)',
                           'account_name_taken(uuid,text)', 'account_gone(uuid)', 'account_name_change_empty()',
                           'account_principal_at(uuid)', 'player_name_follows()'] LOOP
    IF NOT (SELECT prosecdef AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/203: % is not a definer with its search_path pinned', f;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) x
                WHERE p.oid = f::regprocedure AND x.grantee = 0) THEN
      RAISE EXCEPTION 'db/203: % is executable by PUBLIC', f;
    END IF;
    IF has_function_privilege('scrbrd_app', f, 'EXECUTE') IS DISTINCT FROM
       (f IN ('account_rename_preview(uuid)', 'account_rename(uuid,text,text,text)', 'account_name_notice_is_mine(uuid)')) THEN
      RAISE EXCEPTION 'db/203: the application''s right to call % is not what it should be', f;
    END IF;
  END LOOP;
END $check$;

RESET lock_timeout;
