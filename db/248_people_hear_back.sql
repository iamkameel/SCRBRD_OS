-- ══════════════════════════════════════════════════════════════════
--  248 · People hear back, and an umpire can sign up
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 28 Dec 2026: tell people when they are answered; an
-- umpire can sign up.
--
-- 1 · TOLD WHEN ANSWERED. Until now only a parent was (db/161). Each of these
-- is now one 'system' notice to the asker alone, in the same way and through
-- the same read door (policy notification_answered):
--   a role he asked for himself, yes or no          role_request
--   a pupil: his school knows him; his own page is
--     open; or no, in the words his screen has now  pupil_claim
--   a school he asked SCRBRD to add, yes or no      school_add_request, school_start
-- A notice never says who decided or why, and names no child. A pupil's names
-- his school and nobody. One answered on the spot (the staff register, the
-- family list) is not told again: his screen has just said it. One the office
-- filed for him was not his question. A later answer to the same question ends
-- the earlier notice. Not to an account that is switched off, as db/161.
--   A school that is not added is no school, so notification.school_id may now
-- be empty: for a system notice to one named person and nothing else
-- (notification_school_named).
--   A parent's own notice, its words and its writer (db/161) are not touched.
--
-- 2 · ASKED ABOUT AGAIN. db/238 asks the office daily about anybody waiting to
-- be let in. It asked the school administrator about every role, and three of
-- them (medical staff, a director of sport, another administrator) she can
-- neither see nor grant. ask_waiting() now asks the first of the office, the
-- principal and the director who may grant that role; nobody, the owner.
--
-- 3 · AN UMPIRE ASKS. role 'official' across a school reads every match ball
-- by ball and files discipline about any boy there; db/222 gives an umpire his
-- own matches alone. So a yes to somebody who asked to umpire puts him on the
-- school's officials' register (school_official, db/222) and gives no role:
-- the role comes with each match he is put on, for that match. He is an
-- adult by the word of whoever says yes; a child's account is refused
-- (umpire_adult_only). Corrected and retired on the "Umpires and scorer" sheet.
-- What the office itself hands out (People, the staff register) is unchanged.
--
-- EXISTING BODIES CHANGED: role_request_grant_as() and email_take(), each by
-- one exact edit; ask_waiting() and school_answer_subject_is_mine() whole.
-- db/161 pasted again would undo the last: paste this file after it.
--
-- TO PASTE: after db/247, as the schema owner, as one run. Safe to paste twice.
-- Its proof is db/99 §227.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regclass('school_start') IS NULL OR to_regclass('school_official') IS NULL OR to_regprocedure('school_answer_subject_is_mine(uuid)') IS NULL
     OR to_regprocedure('ask_first(uuid,text[],uuid[],text)') IS NULL OR to_regprocedure('email_take(uuid,uuid,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'db/248 needs the files up to db/247: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'notification'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/248: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · The words, once ────────────────────────────────────────────
/** p_at: the school's name, or the one he typed. p_as: the role he asked for, in words. */
CREATE OR REPLACE FUNCTION answer_words(p_what text, p_at text, p_as text DEFAULT NULL) RETURNS TABLE (title text, body text) AS $$
  SELECT v.t, v.b FROM (VALUES
    ('role_yes', 'You''re in', p_at || ' said yes. You''re there as ' || p_as || '. Open SCRBRD and your school is waiting for you.'),
    ('role_no', 'The school has answered your request', p_at || ' didn''t say yes to ' || p_as || ' this time. If you think that''s a mistake, speak to the school''s office. You can ask again.'),
    ('umpire_yes', 'You''re on the umpires'' list', p_at || ' has you on its list of umpires. When it puts you on a match, the day, the time and the ground come to you here.'),
    ('pupil_known', 'Your school knows you', p_at || ' knows this is you. One thing is left: a parent or guardian says yes under Family in SCRBRD, or gives the office the school''s signed consent form. Then your own page opens.'),
    ('pupil_open', 'Your own page is open', 'Your own page at ' || p_at || ' is open. Sign out, then sign in again, to see it.'),
    ('pupil_no', 'The school has answered', 'Your own page will not open from this claim. If you think that is wrong, ask the school office.'),
    ('school_added', 'Your school is on SCRBRD', 'You asked for ' || p_at || ', and it''s here. Find it under Join a school and say what you do there. Its office answers you.'),
    ('school_yours', 'Your school is on SCRBRD', 'You asked for ' || p_at || ', and it''s here, with you in its office. Sign out, then sign in again, to open it.'),
    ('school_no', 'About the school you asked for', 'SCRBRD could not add ' || p_at || ' this time. If the name or the town was not quite right, ask again. You can still score a match on this phone.')
  ) v(k, t, b) WHERE v.k = p_what
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/** Every title an answer has: these, and a parent's (db/161). */
CREATE OR REPLACE FUNCTION answer_titles() RETURNS text[] AS $$
  SELECT array_agg(DISTINCT x.t) FROM (
    SELECT (school_answered_words(NULL)).title AS t
    UNION ALL SELECT w.title FROM unnest(ARRAY['role_yes', 'role_no', 'umpire_yes', 'pupil_known', 'pupil_open', 'pupil_no', 'school_added', 'school_yours', 'school_no']) k CROSS JOIN LATERAL answer_words(k, '', '') w) x
$$ LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 2 · One notice, to the asker ───────────────────────────────────
DO $named$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'notification'::regclass AND conname = 'notification_school_named') THEN
    ALTER TABLE notification ADD CONSTRAINT notification_school_named CHECK (school_id IS NOT NULL
      OR (kind = 'system' AND recipient_id IS NOT NULL AND team_code IS NULL AND subject_person_id IS NULL AND required_capability = 'news.read'));
    ALTER TABLE notification ALTER COLUMN school_id DROP NOT NULL;
  END IF;
END $named$;

CREATE OR REPLACE FUNCTION answer_notice_write(p_person uuid, p_school uuid, p_subject uuid, p_what text, p_at text DEFAULT NULL, p_as text DEFAULT NULL) RETURNS void AS $$
BEGIN
  IF p_subject IS NULL OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_person AND u.active) THEN RETURN; END IF;
  UPDATE notification n SET expires_at = now()
   WHERE n.recipient_id = p_person AND n.subject_id = p_subject AND n.kind = 'system' AND n.title = ANY (answer_titles()) AND n.expires_at > now();
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id)
  SELECT p_school, NULL, 'school', 'system', 'medium', w.title, w.body, 'news.read', false, 'system', p_subject, p_person
    FROM answer_words(p_what, coalesce(p_at, (SELECT s.name FROM school s WHERE s.id = p_school), 'The school'), p_as) w;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A role he asked for himself. A parent's is db/161's; one answered as he asked was said on his screen. */
CREATE OR REPLACE FUNCTION role_request_answer_told() RETURNS trigger AS $$
DECLARE pupil boolean := NEW.role IN ('player', 'selfaccess');
BEGIN
  IF NEW.asked_unverified OR NEW.requested_at >= now() THEN RETURN NULL; END IF;
  IF NEW.state = 'granted' AND pupil THEN
    -- A claim says it in its own time; and a page that is still shut is not said to be open.
    IF EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = NEW.person_id) OR NOT pupil_account_opened(NEW.person_id) THEN RETURN NULL; END IF;
    PERFORM answer_notice_write(NEW.person_id, NEW.school_id, NEW.id, 'pupil_open');
  ELSE
    PERFORM answer_notice_write(NEW.person_id, NEW.school_id, NEW.id,
      CASE WHEN NEW.state = 'declined' THEN 'role_no' WHEN NEW.role = 'official' AND NEW.assignment_id IS NULL THEN 'umpire_yes' ELSE 'role_yes' END,
      NULL, CASE WHEN pupil THEN 'your own page' WHEN NEW.role = 'official' THEN 'an umpire' ELSE role_words(NEW.role) END);
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER role_request_answer_told AFTER UPDATE OF state ON role_request FOR EACH ROW
  WHEN (OLD.state = 'pending' AND NEW.state IN ('granted', 'declined') AND NEW.role <> 'guardian') EXECUTE FUNCTION role_request_answer_told();

/** A pupil's claim. Known, with the yes for him in force already: his page opens next, and that is what he is told. */
CREATE OR REPLACE FUNCTION pupil_claim_answer_told() RETURNS trigger AS $$
BEGIN
  IF NEW.state = 'recognised' AND (NEW.last_claim_at >= now() OR pupil_signin_in_force(NEW.player_id)) THEN RETURN NULL; END IF;
  PERFORM answer_notice_write(NEW.user_id, NEW.school_id, NEW.id, CASE NEW.state WHEN 'recognised' THEN 'pupil_known' WHEN 'open' THEN 'pupil_open' ELSE 'pupil_no' END);
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER pupil_claim_answer_told AFTER UPDATE OF state ON pupil_claim FOR EACH ROW
  WHEN (OLD.state IS DISTINCT FROM NEW.state AND NEW.state IN ('recognised', 'open', 'declined')) EXECUTE FUNCTION pupil_claim_answer_told();

/** A school he asked for. No school is on the notice, until school_start names the one that was made. */
CREATE OR REPLACE FUNCTION school_ask_answer_told() RETURNS trigger AS $$
DECLARE q school_add_request; w record;
BEGIN
  IF TG_TABLE_NAME = 'school_add_request' THEN
    PERFORM answer_notice_write(NEW.person_id, NULL, NEW.id, CASE NEW.state WHEN 'added' THEN 'school_added' ELSE 'school_no' END, NEW.school_name);
    RETURN NULL;
  END IF;
  SELECT * INTO q FROM school_add_request r WHERE r.id = NEW.request_id;
  SELECT x.* INTO w FROM school s CROSS JOIN LATERAL answer_words(CASE WHEN NEW.office_person = q.person_id THEN 'school_yours' ELSE 'school_added' END, s.name) x WHERE s.id = NEW.school_id;
  UPDATE notification n SET school_id = NEW.school_id, title = w.title, body = w.body
   WHERE n.recipient_id = q.person_id AND n.subject_id = q.id AND n.kind = 'system' AND n.title = ANY (answer_titles()) AND n.expires_at > now();
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER school_add_request_answer_told AFTER UPDATE OF state ON school_add_request FOR EACH ROW
  WHEN (OLD.state = 'open' AND NEW.state IN ('added', 'declined')) EXECUTE FUNCTION school_ask_answer_told();
CREATE OR REPLACE TRIGGER school_start_answer_told AFTER INSERT ON school_start FOR EACH ROW EXECUTE FUNCTION school_ask_answer_told();

-- ── 3 · The read door ──────────────────────────────────────────────
/** TRUE when p_subject is a question of the caller's own: a role, a link to a child, his claim, a school. One bit. */
CREATE OR REPLACE FUNCTION school_answer_subject_is_mine(p_subject uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND p_subject IS NOT NULL AND (
    EXISTS (SELECT 1 FROM role_request r WHERE r.id = p_subject AND r.person_id = app_user_id())
    OR EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
                WHERE g.id = p_subject AND a.person_id = app_user_id() AND a.role = 'guardian')
    OR EXISTS (SELECT 1 FROM pupil_claim c WHERE c.id = p_subject AND c.user_id = app_user_id())
    OR EXISTS (SELECT 1 FROM school_add_request q WHERE q.id = p_subject AND q.person_id = app_user_id()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP POLICY IF EXISTS notification_answered ON notification;
CREATE POLICY notification_answered ON notification FOR SELECT USING (
  kind = 'system' AND subject_kind = 'system' AND recipient_id = app_user_id()
  AND title = ANY (answer_titles()) AND school_answer_subject_is_mine(subject_id));

-- ── 4 · Who is asked about somebody waiting ────────────────────────
/** Somebody waiting to be let in: a role asked for, a sign-in to confirm, a pupil's account. Asked of the first who may answer it. */
CREATE OR REPLACE FUNCTION ask_waiting() RETURNS SETOF ask_row AS $$
  WITH w AS (
    SELECT r.id, r.school_id, r.person_id AS who, r.requested_at AS armed,
           coalesce((SELECT array_agg(g.granter ORDER BY array_position(ARRAY['schooladmin', 'principal', 'directorofsport'], g.granter)) FROM role_grantable g
                      WHERE g.role = r.role AND g.granter IN ('schooladmin', 'principal', 'directorofsport')), '{}') AS roles
      FROM role_request r WHERE r.state = 'pending'
    UNION ALL
    SELECT c.id, u.school_id, c.user_id, c.requested_at, ARRAY['schooladmin', 'principal'] FROM pending_claim c JOIN app_user u ON u.id = c.user_id WHERE c.resolved_at IS NULL AND u.school_id IS NOT NULL
    UNION ALL
    SELECT c.id, c.school_id, c.user_id, c.first_claim_at, ARRAY['schooladmin', 'principal'] FROM pupil_claim c WHERE c.state = 'with_office')
  SELECT 'waiting', w.id, f.person_id, w.school_id, NULL::uuid, w.armed, NULL::date, f.role, NULL::integer
    FROM w JOIN school s ON s.id = w.school_id AND s.archived_at IS NULL
   CROSS JOIN LATERAL ask_first(w.school_id, w.roles, ARRAY[w.who]) f
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · An umpire who asked ────────────────────────────────────────
/** The yes to somebody who asked to umpire: on the school's register (db/222), with no role. Internal; the grant door has asked who may. */
CREATE OR REPLACE FUNCTION umpire_request_grant(p_request uuid, p_decider uuid, p_note text) RETURNS TABLE (ok boolean, reason text, assignment_id uuid) AS $$
DECLARE r role_request; u app_user; v_own uuid; d record;
BEGIN
  SELECT * INTO r FROM role_request q WHERE q.id = p_request;
  SELECT * INTO u FROM app_user x WHERE x.id = r.person_id;
  IF person_is_pupil(u.id) OR pupil_signin_child_account(u.id) OR EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = u.id) THEN
    RETURN QUERY SELECT false, 'umpire_adult_only', NULL::uuid; RETURN;
  END IF;
  SELECT s.id INTO v_own FROM school_official s
   WHERE s.school_id = r.school_id AND s.retired_at IS NULL AND (s.person_id = u.id OR (s.person_id IS NULL AND s.email = lower(btrim(u.email))))
   ORDER BY s.person_id NULLS LAST LIMIT 1 FOR UPDATE;
  IF v_own IS NULL THEN
    INSERT INTO school_official (school_id, full_name, email, person_id, adult_by, updated_by)
    VALUES (r.school_id, CASE WHEN length(btrim(u.name)) >= 2 THEN btrim(left(btrim(u.name), 80)) ELSE split_part(u.email, '@', 1) || ' (umpire)' END, lower(btrim(u.email)), u.id, p_decider, p_decider);
  ELSE
    UPDATE school_official SET person_id = u.id WHERE id = v_own AND person_id IS NULL;
    -- The matches the school had put him on before he had an account are his now, as at a first sign-in (db/222 §6).
    FOR d IN SELECT o.id FROM match_official o JOIN match m ON m.id = o.match_id AND m.status NOT IN ('complete', 'abandoned')
              WHERE o.school_official_id = v_own AND NOT o.withdrawn AND o.person_id IS NULL AND o.appointed_by IS DISTINCT FROM u.id
                AND NOT EXISTS (SELECT 1 FROM match_official x WHERE x.match_id = o.match_id AND x.person_id = u.id AND NOT x.withdrawn) LOOP
      UPDATE match_official SET person_id = u.id WHERE id = d.id;
      PERFORM match_official_link(d.id);
    END LOOP;
  END IF;
  UPDATE role_request SET state = 'granted', decided_by = p_decider, decided_at = now(), decided_note = p_note WHERE id = p_request;
  RETURN QUERY SELECT true, NULL::text, NULL::uuid;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 6 · Two bodies, one edit each ──────────────────────────────────
DO $edits$
DECLARE e record; v_src text; v_acl text;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('role_request_grant_as(uuid,uuid,text,uuid,text)', '75df0d61c82d2cd836a69de436186771',
     $a$  v_player := coalesce(p_player, r.player_id);
$a$, $b$  -- db/248: somebody who asked to umpire, answered by a person: the school's register, and his own matches alone.
  IF r.role = 'official' AND NOT r.asked_unverified AND p_decider IS NOT DISTINCT FROM app_user_id() THEN
    RETURN QUERY SELECT * FROM umpire_request_grant(p_request, p_decider, p_note); RETURN;
  END IF;
  v_player := coalesce(p_player, r.player_id);
$b$),
    ('email_take(uuid,uuid,uuid[])', '32be5c6bc1bcf8eeb4cba90c043e5a60',
     $a$FROM (SELECT s.name, count(*) AS n FROM notification n JOIN school s ON s.id = n.school_id$a$,
     $b$FROM (SELECT coalesce(s.name, 'SCRBRD') AS name, count(*) AS n FROM notification n LEFT JOIN school s ON s.id = n.school_id$b$)) v(fn, was, a, b) LOOP
    SELECT p.prosrc, p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b IN v_src) > 0;   -- a second paste
    IF md5(v_src) <> e.was OR (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a) <> 1 THEN
      RAISE EXCEPTION 'db/248: % is not the body this file was written against (md5 %)', e.fn, md5(v_src);
    END IF;
    EXECUTE replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.b);
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = e.fn::regprocedure AND position(e.b IN p.prosrc) > 0 AND p.prosecdef AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/248: % did not take its edit, or lost its rights', e.fn;
    END IF;
  END LOOP;
END $edits$;

-- ── 7 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['answer_titles()', 'school_answer_subject_is_mine(uuid)'];   -- the policy asks them, as the reader
  own constant text[] := ARRAY['answer_words(text,text,text)', 'answer_notice_write(uuid,uuid,uuid,text,text,text)', 'role_request_answer_told()', 'pupil_claim_answer_told()',
                               'school_ask_answer_told()', 'ask_waiting()', 'umpire_request_grant(uuid,uuid,text)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR p.prosecdef = (f LIKE 'answer_words%')
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app))
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee NOT IN (p.proowner, 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/248: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
        AND t.tgname IN ('role_request_answer_told', 'pupil_claim_answer_told', 'school_add_request_answer_told', 'school_start_answer_told', 'role_request_answered_notice')) <> 5 THEN
    RAISE EXCEPTION 'db/248: a trigger that tells somebody is missing';
  END IF;
END $grants$;

RESET lock_timeout;
