-- ══════════════════════════════════════════════════════════════════
--  210 · Who is told of a new parent link and of a sign-in code, and
--        who sees a safeguarding officer's reads of the log
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Six functions and three triggers: no table, column, policy,
-- role or capability changes, and no function that exists is replaced.
--
-- WHAT THIS CHANGES
--   1. A NEW VERIFIED PARENT LINK IS TOLD. When a guardian's link to a child
--      becomes verified, by whichever door, the child's other guardians whose
--      links are live and the school's principal are each sent one notice: who
--      was linked, to which child, by whom, on what day, and what to do if it
--      is wrong. Never the person linked, never twice for one link, and nothing
--      for a link that was asked for and refused. Where the principal made the
--      link, or is the parent linked, the director of sport is told instead.
--        + guardian_link_told()                 trigger function
--        + assignment_subject_link_told         AFTER INSERT OR UPDATE OF verification_state
--   2. A SIGN-IN CODE IS TOLD. When one person issues another a sign-in code,
--      the account's owner and the director of sport are each sent one notice:
--      whose account, who issued it and when. Never the code. Where the director
--      issued it, or it is the director's own account, the principal is told
--      instead. The owner's key's own recovery code (issued to itself, with
--      nobody signed in) tells nobody.
--        + login_code_told()                    trigger function
--        + login_code_told                      AFTER INSERT
--        + school_head_told(uuid, text, uuid[]) which of the two is told
--        + actor_words(uuid)                    a person's name, or the platform
--      THE FIRST THREE OF A DAY, THEN A COUNT. A family list is claimed parent by
--      parent, and an office may hand out codes to a whole staff in a morning. The
--      principal and the director are sent the first three of each in a day at the
--      school by name, and after that one notice for the day that counts them all.
--      The other guardians and the account's owner are always sent their own.
--        + school_head_counted(uuid, uuid, text, text)
--   3. A SAFEGUARDING OFFICER'S READS OF THE LOG ARE SAFEGUARDING'S. When a
--      person who is a Designated Safeguarding Officer at a school opens its
--      reading log or its audit log, the row that records it is filed under
--      `safeguarding.access_log` or `safeguarding.audit_log`. db/57's rule for
--      every `safeguarding` row then holds for it: the school's DSOs see it, and
--      nobody else does, in the log, in the audit tab or in what a family is
--      told. Whatever else he is at the school, that read is a DSO's. Every
--      other person's reads of the log, and his own reads of anything else, are
--      written as they were.
--        + access_log_dso_filed()               trigger function
--        + access_log_dso_filed                 BEFORE INSERT
--
-- NOTHING OF THE NOTICES REACHES A LOCK SCREEN: db/202's worker holds no title
-- and no body. The titles name nobody. Every notice that names a child is written
-- about him (subject_person_id), so it is read by whoever may read of him that day,
-- and a guardian's goes when her link does. No pupil's account is told of a link.
--
-- NOBODY SIGNED IN, NOBODY TOLD: a row the schema owner writes by hand, or a
-- seed's, raises no notice. Links and codes that exist when this is pasted raise
-- none, and log rows already written stay as they are (the log is written once).
--
-- TO PASTE: after db/207 (it needs neither db/205, db/206 nor db/209), as the
-- schema owner, as one run (the SQL Editor's single run, or psql -1 -v
-- ON_ERROR_STOP=1 -f). It locks assignment_subject, login_code and access_log for
-- the moment the triggers are made. Safe to paste twice: the second run changes
-- nothing. No API change waits on it. services/api/expected-migrations.json
-- lists 210. Its proof is db/99 §188.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regprocedure('player_leave_guardians(uuid)') IS NULL OR to_regprocedure('person_live_at(uuid,uuid,text[])') IS NULL
     OR to_regprocedure('access_log_platform_reader(uuid,timestamptz)') IS NULL
     OR to_regprocedure('notification_named_to_me(uuid)') IS NULL
     OR to_regprocedure('push_candidates(uuid)') IS NULL AND to_regclass('notification_push_job') IS NULL THEN
    RAISE EXCEPTION 'db/210 needs db/202, db/198 and db/167: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'assignment_subject'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/210: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- Part 3 rests on these two: the row policy, and the audit tab leaving them out.
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'access_log'
                   AND policyname = 'access_log_safeguarding_hidden' AND permissive = 'RESTRICTIVE' AND cmd = 'SELECT'
                   AND qual LIKE '%safeguarding\%%' AND qual LIKE '%safeguarding_reader(school_id)%')
     OR position('l.resource NOT LIKE ''safeguarding%''' IN
                 (SELECT p.prosrc FROM pg_proc p WHERE p.oid = 'audit_log(uuid,text[],timestamptz,timestamptz,text,integer)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/210: the log does not keep safeguarding rows to the DSOs (db/57, db/79); read what changed it before pasting';
  END IF;
END $guard$;


-- ── 1 · Who is told, and in whose name ─────────────────────────────
-- The holders of p_first ('principal' or 'directorofsport') at the school. The
-- holders of the other of the two instead, where one of p_not holds p_first or
-- nobody does. Never one of p_not.
CREATE OR REPLACE FUNCTION school_head_told(p_school uuid, p_first text, p_not uuid[]) RETURNS uuid[] AS $$
  WITH head AS (
    SELECT DISTINCT a.person_id, a.role FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
     WHERE a.school_id = p_school AND a.role IN ('principal', 'directorofsport')
       AND person_live_at(a.person_id, p_school, ARRAY[a.role]))
  SELECT coalesce(array_agg(h.person_id ORDER BY h.person_id), '{}') FROM head h
   WHERE h.person_id <> ALL (array_remove(p_not, NULL))
     AND (h.role = p_first) = (EXISTS (SELECT 1 FROM head f WHERE f.role = p_first)
                               AND NOT EXISTS (SELECT 1 FROM head f WHERE f.role = p_first AND f.person_id = ANY (p_not)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The platform is named as the platform, never as a person (db/167).
CREATE OR REPLACE FUNCTION actor_words(p_person uuid) RETURNS text AS $$
  SELECT CASE WHEN p_person IS NULL THEN 'the school office'
              WHEN access_log_platform_reader(p_person, now()) THEN 'the SCRBRD platform'
              ELSE coalesce((SELECT u.name FROM app_user u WHERE u.id = p_person), 'the school office') END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The day's one running notice to a head of the school: its words are written
-- again at each new one. It names nobody, and is about nobody.
CREATE OR REPLACE FUNCTION school_head_counted(p_school uuid, p_head uuid, p_title text, p_body text) RETURNS void AS $$
BEGIN
  UPDATE notification n SET body = p_body
   WHERE n.recipient_id = p_head AND n.school_id = p_school AND n.kind = 'system' AND n.subject_kind = 'system'
     AND n.subject_id = p_school AND n.title = p_title AND sa_date(n.published_at) = sa_today();
  IF FOUND THEN RETURN; END IF;
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                            required_capability, is_public, subject_kind, subject_id, recipient_id)
  VALUES (p_school, NULL, 'school', 'system', 'medium', p_title, p_body, 'news.read', false, 'system', p_school, p_head);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 2 · A new verified parent link ─────────────────────────────────
CREATE OR REPLACE FUNCTION guardian_link_told() RETURNS trigger AS $$
DECLARE
  v_who uuid; v_child text; v_school uuid; v_by uuid := coalesce(NEW.verified_by, NEW.created_by);
  v_said text; v_heads uuid[]; r uuid; v_today int;
BEGIN
  IF app_user_id() IS NULL OR (TG_OP = 'UPDATE' AND OLD.verification_state = 'verified')
     OR NEW.valid_until <= sa_today() THEN
    RETURN NULL;
  END IF;
  SELECT a.person_id, p.full_name, p.school_id INTO v_who, v_child, v_school
    FROM role_assignment a, player p
   WHERE a.id = NEW.assignment_id AND a.role = 'guardian' AND a.active AND p.id = NEW.player_id;
  IF v_school IS NULL
     OR EXISTS (SELECT 1 FROM notification n WHERE n.kind = 'system' AND n.subject_kind = 'system' AND n.subject_id = NEW.id
                   AND n.title = 'A parent or guardian was linked') THEN
    RETURN NULL;
  END IF;
  v_said := coalesce((SELECT u.name FROM app_user u WHERE u.id = v_who), 'An account') || ' was linked to ' || v_child
            || coalesce(' at ' || (SELECT s.name FROM school s WHERE s.id = v_school), '')
            || ' as a parent or guardian on ' || to_char(sa_today(), 'FMDD FMMonth YYYY') || ', by ' || actor_words(v_by) || '. ';
  v_heads := school_head_told(v_school, 'principal', ARRAY[v_who, v_by]);
  SELECT count(*) INTO v_today FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian'
    JOIN player p ON p.id = g.player_id
   WHERE p.school_id = v_school AND g.verification_state = 'verified' AND sa_date(coalesce(g.verified_at, g.created_at)) = sa_today();
  FOREACH r IN ARRAY v_heads LOOP
    IF v_today > 3 THEN
      PERFORM school_head_counted(v_school, r, 'Parents and guardians were linked today',
        v_today || ' parents and guardians were linked to children at the school on ' || to_char(sa_today(), 'FMDD FMMonth YYYY')
        || '. After the first three in a day they are counted here, and not sent one by one. If that is more than the school expected, ring the school office.');
      CONTINUE;
    END IF;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    VALUES (v_school, NULL, 'school', 'system', 'medium', 'A parent or guardian was linked',
            v_said || 'If that is wrong, ring the school office.', 'news.read', false, 'system', NEW.id, r, NEW.player_id);
  END LOOP;
  FOR r IN SELECT g FROM unnest(player_leave_guardians(NEW.player_id)) g WHERE g <> v_who AND g <> ALL (v_heads) AND NOT person_is_pupil(g) ORDER BY g LOOP
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    VALUES (v_school, NULL, 'school', 'system', 'medium', 'A parent or guardian was linked',
            v_said || 'If that is wrong, tell the principal.', 'news.read', false, 'system', NEW.id, r, NEW.player_id);
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER assignment_subject_link_told AFTER INSERT OR UPDATE OF verification_state ON assignment_subject
  FOR EACH ROW WHEN (NEW.verification_state = 'verified') EXECUTE FUNCTION guardian_link_told();


-- ── 3 · A sign-in code ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION login_code_told() RETURNS trigger AS $$
DECLARE v_name text; v_boy uuid; v_school uuid; v_said text; r uuid; v_today int;
BEGIN
  IF app_user_id() IS NULL THEN RETURN NULL; END IF;
  -- A pupil's account is about him, so the notice is; one not yet tied to his
  -- record is told without his name.
  SELECT CASE WHEN u.player_id IS NULL AND person_is_pupil(u.id) THEN 'a pupil''s account' ELSE u.name END, u.player_id, coalesce(u.school_id, (SELECT a.school_id FROM role_assignment a
                                         WHERE a.person_id = u.id AND a.active AND a.school_id IS NOT NULL
                                         ORDER BY a.created_at, a.id LIMIT 1))
    INTO v_name, v_boy, v_school FROM app_user u WHERE u.id = NEW.user_id;
  IF v_school IS NULL THEN RETURN NULL; END IF;   -- no school to file it at
  v_said := ' was issued on ' || to_char(NEW.issued_at AT TIME ZONE 'Africa/Johannesburg', 'FMDD FMMonth YYYY "at" HH24:MI')
            || ' by ' || actor_words(NEW.issued_by) || '. ';
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                            required_capability, is_public, subject_kind, subject_id, recipient_id)
  VALUES (v_school, NULL, 'school', 'system', 'medium', 'A sign-in code was issued for your account',
          'A sign-in code for your SCRBRD account' || v_said || 'If you did not ask for it, tell the school office.',
          'news.read', false, 'system', NEW.id, NEW.user_id);
  SELECT count(*) INTO v_today FROM login_code c JOIN app_user u ON u.id = c.user_id
   WHERE sa_date(c.issued_at) = sa_today() AND c.issued_by <> c.user_id
     AND (u.school_id = v_school OR EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = u.id AND a.school_id = v_school AND a.active));
  FOREACH r IN ARRAY school_head_told(v_school, 'directorofsport', ARRAY[NEW.user_id, NEW.issued_by]) LOOP
    IF v_today > 3 THEN
      PERFORM school_head_counted(v_school, r, 'Sign-in codes were issued today',
        v_today || ' sign-in codes were issued for people at the school on ' || to_char(sa_today(), 'FMDD FMMonth YYYY')
        || '. After the first three in a day they are counted here, and not sent one by one. If that is more than the school expected, ring the school office.');
      CONTINUE;
    END IF;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    VALUES (v_school, NULL, 'school', 'system', 'medium', 'A sign-in code was issued',
            'A sign-in code for ' || coalesce(v_name, 'an account') || v_said || 'If the school did not expect this, ring the school office.',
            'news.read', false, 'system', NEW.id, r, v_boy);
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER login_code_told AFTER INSERT ON login_code
  FOR EACH ROW WHEN (NEW.issued_by IS NOT NULL AND NEW.issued_by <> NEW.user_id) EXECUTE FUNCTION login_code_told();


-- ── 4 · A safeguarding officer's reads of the log ──────────────────
-- By the appointment he holds, not by what app_can() lets this session do: the
-- read is a DSO's however he signed in.
CREATE OR REPLACE FUNCTION access_log_dso_filed() RETURNS trigger AS $$
BEGIN
  IF person_live_at(NEW.person_id, NEW.school_id,
                    ARRAY(SELECT c.role FROM role_capability c WHERE c.capability = 'safeguarding.concern.read')) THEN
    NEW.resource := 'safeguarding.' || NEW.resource;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER access_log_dso_filed BEFORE INSERT ON access_log
  FOR EACH ROW WHEN (NEW.resource IN ('access_log', 'audit_log')) EXECUTE FUNCTION access_log_dso_filed();


-- ── 5 · Who may call them: the triggers, and nobody ────────────────
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['school_head_told(uuid,text,uuid[])', 'actor_words(uuid)', 'school_head_counted(uuid,uuid,text,text)', 'guardian_link_told()',
                           'login_code_told()', 'access_log_dso_filed()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
END $grants$;


-- ── 6 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['school_head_told(uuid,text,uuid[])', 'actor_words(uuid)', 'school_head_counted(uuid,uuid,text,text)', 'guardian_link_told()',
                           'login_code_told()', 'access_log_dso_filed()'] LOOP
    IF NOT (SELECT prosecdef AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/210: % is not a definer with its search_path pinned', f;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                 LEFT JOIN pg_roles g ON g.oid = x.grantee
                WHERE p.oid = f::regprocedure AND (x.grantee = 0 OR g.rolname IN ('anon', 'authenticated', 'service_role', 'scrbrd_app'))) THEN
      RAISE EXCEPTION 'db/210: % is executable by somebody other than its owner', f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger t
       WHERE t.tgenabled = 'O' AND (t.tgrelid, t.tgname, t.tgfoid) IN (
         ('assignment_subject'::regclass, 'assignment_subject_link_told', 'guardian_link_told()'::regprocedure),
         ('login_code'::regclass, 'login_code_told', 'login_code_told()'::regprocedure),
         ('access_log'::regclass, 'access_log_dso_filed', 'access_log_dso_filed()'::regprocedure))) <> 3 THEN
    RAISE EXCEPTION 'db/210: a trigger is missing after the paste';
  END IF;
END $check$;

RESET lock_timeout;
