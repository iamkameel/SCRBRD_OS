-- ══════════════════════════════════════════════════════════════════
--  252 · Sign-up day: the poster's own link, one slot, and the coach's yes
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. For a boy in front of the poster, his parent at home that
-- night, the office and the side's coach.
--
-- 1 · THE POSTER'S OWN LINK. A team_invite with purpose 'poster' and the day it
--   works on (works_on), South African time. The office makes one for a side and
--   a day, today or up to 14 days on. Before its day it reads 'early' and files
--   nothing; after it, 'ended', by itself. The side's own link ('families') is
--   never read, ended or remade by it, nor it by the side's. Its limit, its pause
--   and its withdrawal are the side's link's (db/196). Whoever came through it on
--   its day may still be answered for afterwards by the coach, unless it was
--   withdrawn or is paused (team_invite_answers()).
--
-- 2 · ONE SLOT. When a pupil sends who he is, pupil_claim_send() compares his
--   name and date of birth with the school's list, and keeps only which one
--   record both match (pupil_claim.match_id), or nothing. The date is dropped, as
--   before, and nobody is told. The parents linked to that record who have agreed
--   the terms are asked whether it is him (pupil_signins_mine()), and SCRBRD asks
--   them again each week. A parent's yes to the question and the school's yes open
--   it, in either order; a yes given before he asked does not count as an answer
--   to it, save where the office recognises him by hand: then any yes in force opens
--   him. Where both have said yes and he can still not be opened (his side is not on
--   the list, whoever recognised him has gone), his screen says the school is next,
--   and the office is asked daily. "Not him" ends the request and tells the safeguarding officers, naming
--   nobody.
--
-- 3 · THE COACH'S YES. The coach of the side whose link or poster he came through
--   may confirm him, once, only where the record he picks is the one both the name
--   and the date match, is on his side now, and has no other claim or account. He
--   is told 'office_answers' for every other case, and the office is told of each
--   one he confirms. Never his own child. He is never shown a date or an address.
--
-- 4 · A SCHOOL ASKED FOR. A request to add a school is asked about daily, of the
--   platform's owner. It has no school yet, so ask_notice.school_id may be null.
--
-- A CHANGE TO THE LIST (a name, a date of birth, a school) forgets what a waiting
-- request was matched to.
--
-- TO PASTE: after db/251, as the schema owner, as one run, BEFORE the API. Safe to
-- paste twice. Its proof is db/99 §231.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('safeguarding_stops(uuid,uuid,text)') IS NULL OR NOT EXISTS (SELECT 1 FROM feature_flag WHERE key = 'pupil_files_himself') THEN
    RAISE EXCEPTION 'db/252 needs the files up to db/251: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'pupil_claim'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/252: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

ALTER TABLE team_invite ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'families';
ALTER TABLE team_invite ADD COLUMN IF NOT EXISTS works_on date;
ALTER TABLE team_invite DROP CONSTRAINT IF EXISTS team_invite_poster_day;
ALTER TABLE team_invite ADD CONSTRAINT team_invite_poster_day
  CHECK (purpose IN ('families', 'poster') AND (purpose = 'poster') = (works_on IS NOT NULL) AND (works_on IS NULL OR ends_on = works_on));
DROP INDEX IF EXISTS team_invite_one_per_side;
CREATE UNIQUE INDEX team_invite_one_per_side ON team_invite (school_id, team_code) WHERE withdrawn_at IS NULL AND purpose = 'families';
CREATE UNIQUE INDEX IF NOT EXISTS team_invite_one_poster_a_day ON team_invite (school_id, team_code, works_on) WHERE withdrawn_at IS NULL AND purpose = 'poster';

-- The record his name and date both matched when he sent them, and whether the coach has had his one go.
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS match_id uuid;
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS coach_said_at timestamptz;
CREATE INDEX IF NOT EXISTS pupil_claim_match_idx ON pupil_claim (match_id) WHERE match_id IS NOT NULL;
ALTER TABLE pupil_claim DROP CONSTRAINT IF EXISTS pupil_claim_known_how_check;
ALTER TABLE pupil_claim ADD CONSTRAINT pupil_claim_known_how_check CHECK (known_how IN ('office', 'family_list', 'coach'));

ALTER TABLE ask_notice ALTER COLUMN school_id DROP NOT NULL;

-- ── 1 · The poster ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION team_invite_answers(p_invite uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT team_invite_state(i.id) = 'live'
      OR (i.purpose = 'poster' AND i.withdrawn_at IS NULL AND i.paused_at IS NULL AND i.works_on BETWEEN sa_today() - 30 AND sa_today()
          AND team_invite_may_for(i.made_by, i.school_id, i.team_code)
          AND EXISTS (SELECT 1 FROM school s WHERE s.id = i.school_id AND s.archived_at IS NULL))
    FROM team_invite i WHERE i.id = p_invite
$$;

CREATE OR REPLACE FUNCTION team_poster_make(p_school uuid, p_team text, p_day date)
RETURNS TABLE (ok boolean, reason text, invite_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); v_team text := upper(btrim(coalesce(p_team, ''))); v_day date := coalesce(p_day, sa_today()); v_id uuid;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::uuid; RETURN; END IF;
  IF v_team !~ '^(U(9|10|11|12|13|14|15|16|17|18|19)[A-F]?|([1-9]|1[0-9]|20)XI)$' THEN RETURN QUERY SELECT false, 'team_invalid'::text, NULL::uuid; RETURN; END IF;
  IF app_pad_scoped() OR p_school IS NULL
     OR NOT app_can('team.invite', p_school, v_team, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid)
     OR NOT team_invite_office_for(v_me, p_school)
     OR NOT EXISTS (SELECT 1 FROM school s WHERE s.id = p_school AND s.archived_at IS NULL) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid; RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM player p WHERE p.school_id = p_school AND p.team_code = v_team)
     AND NOT EXISTS (SELECT 1 FROM role_assignment a WHERE a.school_id = p_school AND a.team_code = v_team AND a.active) THEN
    RETURN QUERY SELECT false, 'no_such_side'::text, NULL::uuid; RETURN;
  END IF;
  IF v_day NOT BETWEEN sa_today() AND sa_today() + 14 THEN RETURN QUERY SELECT false, 'poster_day'::text, NULL::uuid; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('team_invite:' || p_school::text || ':' || v_team, 196));
  SELECT x.id INTO v_id FROM team_invite x
   WHERE x.school_id = p_school AND x.team_code = v_team AND x.purpose = 'poster' AND x.works_on = v_day AND x.withdrawn_at IS NULL;
  IF v_id IS NOT NULL THEN
    IF team_invite_state(v_id) <> 'ended' THEN RETURN QUERY SELECT true, NULL::text, v_id; RETURN; END IF;
    -- Its maker has gone: that one ends, and this one is the office's now.
    UPDATE team_invite SET withdrawn_at = now(), withdrawn_by = v_me, withdrawn_why = 'maker_left' WHERE id = v_id;
  END IF;
  INSERT INTO team_invite (school_id, team_code, token, made_by, ends_on, purpose, works_on)
  VALUES (p_school, v_team, team_invite_new_token(), v_me, v_day, 'poster', v_day) RETURNING id INTO v_id;
  PERFORM team_invite_log('team_invite.make', p_school, ARRAY[v_id]);
  RETURN QUERY SELECT true, NULL::text, v_id;
END $$;

CREATE OR REPLACE FUNCTION team_posters(p_school uuid)
RETURNS TABLE (id uuid, team_code text, token text, state text, works_on date, requests integer, waiting integer, claims integer, answers boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT i.id, i.team_code, CASE WHEN team_invite_state(i.id) <> 'ended' THEN i.token END, team_invite_state(i.id), i.works_on,
         (SELECT count(*) FROM role_request q WHERE q.invite_id = i.id)::integer,
         (SELECT count(*) FROM role_request q WHERE q.invite_id = i.id AND q.state = 'pending')::integer,
         (SELECT count(*) FROM pupil_claim c WHERE c.invite_id = i.id)::integer, team_invite_answers(i.id)
    FROM team_invite i
   WHERE i.school_id = p_school AND i.purpose = 'poster' AND i.withdrawn_at IS NULL AND i.works_on >= sa_today() - 30
     AND app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND team_invite_may_for(app_user_id(), i.school_id, i.team_code)
   ORDER BY i.team_code, i.works_on
$$;

CREATE OR REPLACE FUNCTION team_poster_day(p_token text)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The day printed on the poster, for whoever holds its code before or after that day. Nothing for a side's own link,
  -- for a poster taken back, or on its day.
  SELECT i.works_on FROM team_invite i
   WHERE i.id = team_invite_by_token(p_token) AND i.purpose = 'poster' AND i.withdrawn_at IS NULL AND i.works_on <> sa_today()
$$;

-- ── 2 · One slot ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION name_as_typed(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT lower(btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g')))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_one_record(p_school uuid, p_name text, p_born date)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN count(*) = 1 THEN min(p.id::text)::uuid END
    FROM player p
   WHERE p.school_id = p_school AND p.born = p_born AND name_as_typed(p.full_name) = name_as_typed(p_name) AND p.id = player_kept(p.id)
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
$$;

CREATE OR REPLACE FUNCTION pupil_claim_forgets_match()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE pupil_claim SET match_id = NULL
   WHERE match_id = OLD.id OR (state = 'with_office' AND match_id IN (SELECT x.id FROM player x WHERE x.school_id = NEW.school_id AND name_as_typed(x.full_name) = name_as_typed(NEW.full_name)));
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS pupil_claim_forgets_match ON player;
CREATE TRIGGER pupil_claim_forgets_match AFTER UPDATE OF born, full_name, school_id ON player
  FOR EACH ROW WHEN (OLD.born IS DISTINCT FROM NEW.born OR OLD.full_name IS DISTINCT FROM NEW.full_name OR OLD.school_id IS DISTINCT FROM NEW.school_id)
  EXECUTE FUNCTION pupil_claim_forgets_match();

CREATE OR REPLACE FUNCTION pupil_claim_her_yes(p_claim uuid, p_by uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- A yes given since he last asked: an answer to this request, not to an earlier one.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c JOIN pupil_signin_consent y ON y.player_id = coalesce(c.player_id, c.match_id)
                  WHERE c.id = p_claim AND y.answer = 'yes' AND y.given_at > c.last_claim_at AND (p_by IS NULL OR y.given_by = p_by)
                    AND pupil_signin_yes_stands(y.id))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_yes_counts(p_claim uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_claim c WHERE c.id = p_claim AND c.state = 'recognised' AND c.player_id IS NOT NULL
                    AND CASE WHEN c.known_how = 'office' THEN pupil_signin_in_force(c.player_id) ELSE pupil_claim_her_yes(c.id, NULL) END)
$$;

CREATE OR REPLACE FUNCTION pupil_claim_school_next(p_claim uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Both have said yes and he is still not open: what is left is the office's. A claim held for a concern reads as before.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c JOIN app_user u ON u.id = c.user_id AND u.active
                  WHERE c.id = p_claim AND pupil_claim_yes_counts(c.id) AND NOT pupil_claim_held(c.user_id) AND NOT pupil_account_opened(c.user_id))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_open_if_both(p_claim uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE c pupil_claim%ROWTYPE;
BEGIN
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim;
  -- The office answered by hand: a yes in force opens him, whenever it was given. Else it
  -- is a yes to this request. Another account waiting as the same boy: a person sorts them out.
  IF c.state IS DISTINCT FROM 'recognised' OR NOT pupil_claim_yes_counts(c.id)
     OR EXISTS (SELECT 1 FROM pupil_claim o WHERE o.match_id = c.player_id AND o.state = 'with_office' AND o.id <> c.id) THEN RETURN; END IF;
  PERFORM pupil_signin_after_yes(c.player_id, NULL);
END $$;

CREATE OR REPLACE FUNCTION pupil_signins_asked(p_person uuid)
RETURNS TABLE (claim_id uuid, person_id uuid, player_id uuid, school_id uuid, armed timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The requests first, then their parents: what is dear to ask is asked of those few alone.
  WITH c AS MATERIALIZED (
    SELECT x.id, x.user_id, x.school_id, x.last_claim_at, CASE x.state WHEN 'recognised' THEN x.player_id ELSE x.match_id END AS boy
      FROM pupil_claim x WHERE (x.state = 'recognised' AND x.player_id IS NOT NULL) OR (x.state = 'with_office' AND x.match_id IS NOT NULL)),
  j AS MATERIALIZED (
    SELECT c.*, g.person_id FROM c JOIN ask_parents(p_person) g ON g.player_id = c.boy AND g.agreed AND g.person_id <> c.user_id
     WHERE p_person IS NULL OR g.person_id = p_person)
  SELECT j.id, j.person_id, j.boy, j.school_id, j.last_claim_at
    FROM j JOIN player p ON p.id = j.boy AND p.school_id = j.school_id JOIN app_user u ON u.id = j.user_id AND u.active
   WHERE lift_cuts_ok(j.school_id) AND NOT adult_by(j.boy, sa_today())
     AND NOT pupil_signin_child_account(j.person_id) AND NOT pupil_claim_held(j.user_id) AND NOT pupil_account_opened(j.user_id)
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = j.boy AND d.returned_on IS NULL AND d.left_on <= sa_today())
$$;

CREATE OR REPLACE FUNCTION pupil_signins_mine()
RETURNS TABLE (claim_id uuid, player_id uuid, player_name text, typed_name text, typed_year text, sent_on date, school_said boolean, you_said boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT a.claim_id, a.player_id, p.full_name, c.typed_name, c.typed_year, sa_date(c.last_claim_at), c.state = 'recognised', pupil_claim_her_yes(c.id, app_user_id())
    FROM pupil_signins_asked(app_user_id()) a JOIN pupil_claim c ON c.id = a.claim_id JOIN player p ON p.id = a.player_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped()
   ORDER BY c.last_claim_at, c.id
$$;

CREATE OR REPLACE FUNCTION pupil_claim_family_not_him(p_claim uuid)
RETURNS TABLE (ok boolean, reason text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); v_user uuid; v_boy uuid; c pupil_claim%ROWTYPE; v_id uuid;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  SELECT x.user_id, coalesce(x.player_id, x.match_id) INTO v_user, v_boy FROM pupil_claim x WHERE x.id = p_claim;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim FOR UPDATE;
  -- One answer for whatever is not hers to answer, a request that is not there among them.
  IF NOT EXISTS (SELECT 1 FROM pupil_signins_asked(v_me) a WHERE a.claim_id = p_claim AND a.player_id = v_boy) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  -- Her yeses to this request, and anybody's, are closed with it; one given before he asked stands.
  INSERT INTO pupil_signin_consent (player_id, answer, how, given_by, given_by_name, since)
  VALUES (v_boy, 'no', 'not_him', v_me, (SELECT left(u.name, 200) FROM app_user u WHERE u.id = v_me), c.last_claim_at)
  RETURNING id INTO v_id;
  UPDATE pupil_claim SET state = 'declined', decided_at = now(), decided_by = v_me WHERE id = c.id;
  PERFORM declined_claim_notice(c.school_id, 'A pupil account was taken back',
    'An account saying it belongs to a pupil at your school was found not to be his, and was turned away by his family on '
      || to_char(sa_today(), 'FMDD FMMonth YYYY')
      || '. The office can tell you which account it was. If anything about it concerns you, raise a concern.');
  PERFORM pupil_claim_log('pupil_claim.not_him', c.school_id, ARRAY[c.id, v_id]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- ── 3 · The coach's yes ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION pupil_claims_for_coach(p_invite uuid)
RETURNS TABLE (claim_id uuid, typed_name text, typed_year text, sent_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.id, c.typed_name, c.typed_year, c.last_claim_at
    FROM team_invite i JOIN pupil_claim c ON c.invite_id = i.id AND c.state = 'with_office' AND c.coach_said_at IS NULL
   WHERE i.id = p_invite AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND team_invite_coach_of(app_user_id(), i.school_id, i.team_code) AND team_invite_answers(i.id)
   ORDER BY c.last_claim_at, c.id
$$;

CREATE OR REPLACE FUNCTION pupil_claim_coach_confirm(p_claim uuid, p_player uuid)
RETURNS TABLE (ok boolean, reason text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); v_user uuid; c pupil_claim%ROWTYPE; i team_invite%ROWTYPE; p player%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  IF p_player IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || p_player::text, 164)); END IF;
  SELECT x.user_id INTO v_user FROM pupil_claim x WHERE x.id = p_claim;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim FOR UPDATE;
  SELECT * INTO i FROM team_invite x WHERE x.id = c.invite_id;
  IF app_pad_scoped() OR c.id IS NULL OR i.id IS NULL OR i.school_id <> c.school_id
     OR NOT coalesce(team_invite_coach_of(v_me, i.school_id, i.team_code), false) OR NOT coalesce(team_invite_answers(i.id), false)
     OR NOT app_can('team.invite', i.school_id, i.team_code, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  IF c.state <> 'with_office' THEN RETURN QUERY SELECT false, 'already_answered'::text; RETURN; END IF;
  SELECT * INTO p FROM player x WHERE x.id = p_player;
  IF p.id IS NULL OR p.school_id <> i.school_id OR p.team_code IS DISTINCT FROM i.team_code THEN
    RETURN QUERY SELECT false, 'not_on_side'::text; RETURN;
  END IF;
  -- One go, whatever it finds: a second is the office's.
  IF c.coach_said_at IS NOT NULL THEN RETURN QUERY SELECT false, 'office_answers'::text; RETURN; END IF;
  UPDATE pupil_claim SET coach_said_at = now() WHERE id = c.id;
  -- One answer for every reason: no date typed, a date or a name that differs, two of a
  -- name, an account already, another account waiting, his own child, eighteen.
  IF c.match_id IS DISTINCT FROM p.id OR p.born IS NULL
     OR pupil_claim_one_record(c.school_id, c.typed_name, p.born) IS DISTINCT FROM p.id
     OR family_child_has_account(p.id, c.user_id) OR pupil_account_opened(c.user_id) OR pupil_claim_held(c.user_id)
     OR EXISTS (SELECT 1 FROM pupil_claim o WHERE o.match_id = p.id AND o.state = 'with_office' AND o.id <> c.id)
     OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = c.user_id AND u.active)
     OR family_link_live(p.id, v_me) OR player_born_own_child(p.id)
     OR majority_on(p.born) <= sa_today() THEN
    RETURN QUERY SELECT false, 'office_answers'::text; RETURN;
  END IF;
  UPDATE pupil_claim
     SET state = 'recognised', player_id = p.id, known_how = 'coach', known_by = v_me, known_at = now(), decided_at = now(), decided_by = v_me
   WHERE id = c.id;
  PERFORM pupil_claim_log('pupil_claim.recognised', c.school_id, ARRAY[c.id]);
  PERFORM family_register_notice(c.school_id, 'Recognised by a coach',
    format('%s, the %s coach, confirmed today that an account is %s''s own. The name and the date of birth typed match your list. Nothing about him opens until a parent or guardian says yes. If this is wrong, take it off his record under Pupil claims.',
           coalesce((SELECT u.name FROM app_user u WHERE u.id = v_me), 'The coach'), i.team_code, family_register_child_words(p.id)));
  PERFORM pupil_claim_open_if_both(c.id);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- ── 4 · What SCRBRD asks ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION ask_signin_him()
RETURNS SETOF ask_row LANGUAGE sql STABLE ROWS 20 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT 'signin_him', a.claim_id, a.person_id, a.school_id, a.player_id, a.armed, NULL::date, 'parent', NULL::integer
    FROM pupil_signins_asked(NULL) a JOIN school s ON s.id = a.school_id AND s.archived_at IS NULL
   WHERE NOT pupil_claim_her_yes(a.claim_id, a.person_id)
$$;

CREATE OR REPLACE FUNCTION ask_add_school()
RETURNS SETOF ask_row LANGUAGE sql STABLE ROWS 5 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The platform's owner, and never whoever asked. It has no school yet.
  SELECT 'add_school', q.id, f.person_id, NULL::uuid, NULL::uuid, q.requested_at, NULL::date, 'owner', NULL::integer
    FROM school_add_request q CROSS JOIN LATERAL ask_first(NULL, '{}', ARRAY[q.person_id]) f
   WHERE q.state = 'open' AND q.requested_at > now() - interval '180 days'
$$;

-- ── 5 · Existing bodies, each by its own exact text ───────────────
DO $edits$
DECLARE e record; v_src text; v_acl text; v_def boolean;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('team_invite_state(uuid)', 'b09dfb99915cf6fb4444d197c9b90c5f',
     $a$              WHEN i.paused_at IS NOT NULL THEN 'paused'
$a$,
     $b$              WHEN i.works_on > sa_today() THEN 'early'
              WHEN i.paused_at IS NOT NULL THEN 'paused'
$b$),
    ('team_invite_open(text)', '3d3247e81f0bdfa2db0dfb5c7911fd40',
     $a$  IF v_state = 'live' THEN
    RETURN QUERY SELECT 'live'::text,$a$,
     $b$  IF v_state IN ('live', 'early') THEN
    RETURN QUERY SELECT v_state,$b$),
    ('team_invite_retire(uuid,text,text)', 'bc331d8cff01852deb70bb7ae230bb6a',
     $a$x.team_code = p_team AND x.withdrawn_at IS NULL FOR UPDATE$a$,
     $b$x.team_code = p_team AND x.withdrawn_at IS NULL AND x.purpose = 'families' FOR UPDATE$b$),
    ('team_invite_make(uuid,text)', '4cfdbe70f1a8bca1bcd034a7b3dd4e8d',
     $a$x.team_code = v_team AND x.withdrawn_at IS NULL;$a$,
     $b$x.team_code = v_team AND x.withdrawn_at IS NULL AND x.purpose = 'families';$b$),
    ('team_invite_renew(uuid)', '6aca16891594bfca1018d469bad232fc',
     $a$  IF o.withdrawn_at IS NOT NULL THEN$a$,
     $b$  IF o.purpose = 'poster' THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid, NULL::text, NULL::date; RETURN; END IF;
  IF o.withdrawn_at IS NOT NULL THEN$b$),
    ('team_invite_withdraw(uuid)', 'f772e06b9c2e440f328ec4679be9c9e8',
     $a$  PERFORM team_invite_retire(o.school_id, o.team_code, 'withdrawn');$a$,
     $b$  -- db/252: a poster ends alone; the side's own link is untouched, and the other way about.
  IF o.purpose = 'poster' THEN
    UPDATE team_invite SET withdrawn_at = now(), withdrawn_by = v_me, withdrawn_why = 'withdrawn' WHERE id = o.id;
  ELSE PERFORM team_invite_retire(o.school_id, o.team_code, 'withdrawn'); END IF;$b$),
    ('team_invite_words(uuid)', '50a88906f3d43e11919d9983de1ce593',
     $a$  SELECT 'the ' || i.team_code || ' link, made '$a$,
     $b$  SELECT CASE WHEN i.purpose = 'poster' THEN 'the ' || i.team_code || ' poster for ' || to_char(i.works_on, 'FMDD FMMon YYYY') END FROM team_invite i WHERE i.id = p_invite AND i.purpose = 'poster'
  UNION ALL
  SELECT 'the ' || i.team_code || ' link, made '$b$),
    ('team_invite_words(uuid)', NULL,
     $a$    FROM team_invite i WHERE i.id = p_invite
$a$,
     $b$    FROM team_invite i WHERE i.id = p_invite AND i.purpose = 'families'
$b$),
    ('team_invite_list(uuid)', '2f747de5ef1dbb355e57c34f5b7a48aa',
     $a$   WHERE i.school_id = p_school AND app_user_id()$a$,
     $b$   WHERE i.school_id = p_school AND i.purpose = 'families' AND app_user_id()$b$),
    ('team_invite_confirm(uuid,uuid)', '1c0ac31bf79ca525f4ac9eae7acb9580',
     $a$IF team_invite_state(i.id) <> 'live' THEN$a$,
     $b$IF NOT team_invite_answers(i.id) THEN$b$),
    ('pupil_claim_send(uuid,text,text,date)', 'b562ebde580002fc7efb345117ef5d85',
     $a$  PERFORM family_register_claim_pupil(v_me, p_school, p_born);
$a$,
     $b$  PERFORM family_register_claim_pupil(v_me, p_school, p_born);
  -- db/252: which one record the name and the date both match, kept; the date is not.
  UPDATE pupil_claim SET match_id = pupil_claim_one_record(p_school, v_name, p_born) WHERE user_id = v_me;
$b$),
    ('pupil_claim_recognise(uuid,uuid)', 'ff93a618c1d227fa0f7fe2633b14e166',
     $a$  -- The claim's own lock first, as the clear takes it (re-review N2).
$a$,
     $b$  -- db/252: the boy's lock, then the claim's, as a yes takes them.
  IF p_player IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || p_player::text, 164)); END IF;
  -- The claim's own lock first, as the clear takes it (re-review N2).
$b$),
    ('pupil_claim_recognise(uuid,uuid)', NULL,
     $a$  PERFORM pupil_claim_log('pupil_claim.recognised', c.school_id, ARRAY[c.id]);
$a$,
     $b$  PERFORM pupil_claim_log('pupil_claim.recognised', c.school_id, ARRAY[c.id]);
  PERFORM pupil_claim_open_if_both(c.id);   -- db/252: his parent has answered already
$b$),
    ('pupil_signin_after_yes(uuid,text)', '537028e3b7bfe15a1bae63be73c2edfc',
     $a$  ELSIF pupil_claim_office(c.school_id) THEN
    RETURN 'own_child';$a$,
     $b$  -- db/252: his coach, who confirmed him, while he still coaches the side he is on.
  ELSIF c.known_how = 'coach' AND team_invite_coach_of(c.known_by, c.school_id, (SELECT p.team_code FROM player p WHERE p.id = p_player))
        AND NOT family_link_live(p_player, c.known_by) THEN
    v_decider := c.known_by;
  ELSIF pupil_claim_office(c.school_id) THEN
    RETURN 'own_child';$b$),
    ('pupil_signin_consent_set(uuid,boolean)', 'ce1a665335309eb8bd796005854dfadb',
     $a$    IF v_mine IS NULL THEN
      INSERT INTO pupil_signin_consent$a$,
     $b$    -- db/252: a yes of hers from before he asked is not her answer to this request: this one is.
    IF v_mine IS NULL OR EXISTS (SELECT 1 FROM pupil_signins_asked(v_me) a WHERE a.player_id = p_player AND NOT pupil_claim_her_yes(a.claim_id, v_me)) THEN
      INSERT INTO pupil_signin_consent$b$),
    ('my_pupil_state()', '2d959dd176152fb275f61eede6ea95a6',
     $a$  SELECT CASE WHEN pupil_account_opened(c.user_id) THEN 'open' $a$,
     $b$  SELECT CASE WHEN pupil_account_opened(c.user_id) THEN 'open' WHEN pupil_claim_school_next(c.id) THEN 'school_next' $b$),
    ('ask_waiting()', '8f494a5ef8234f6defa39daa1a2e30aa',
     $a$c.state = 'with_office')$a$,
     $b$c.state = 'with_office' OR pupil_claim_school_next(c.id))$b$),
    ('ask_open(timestamptz,uuid)', '96b5beecf4e14b208f701bad50a4a65e',
     $a$UNION ALL SELECT * FROM ask_side_coach() WHERE p_me IS NULL$a$,
     $b$UNION ALL SELECT * FROM ask_signin_him() WHERE p_me IS NULL UNION ALL SELECT * FROM ask_add_school() WHERE p_me IS NULL
          UNION ALL SELECT * FROM ask_side_coach() WHERE p_me IS NULL$b$),
    ('ask_stage(text,timestamptz,date,timestamptz)', '5924153b2c1786cd8298dc0e135f6edf',
     $a$    WHEN p_kind = 'waiting' THEN greatest(0, d)
$a$,
     $b$    WHEN p_kind IN ('waiting', 'add_school') THEN greatest(0, d)
    WHEN p_kind = 'signin_him' THEN 1 + greatest(0, d) / 7
$b$),
    ('asks_told_at(timestamptz,boolean)', '9d3e4bda98e825d4e4015c3336d616e7',
     $a$s.name AS school,$a$,
     $b$coalesce(s.name, 'SCRBRD') AS school,$b$),
    ('asks_told_at(timestamptz,boolean)', NULL,
     $a$FROM unnest(v_open) o JOIN school s$a$,
     $b$FROM unnest(v_open) o LEFT JOIN school s$b$),
    ('asks_told_at(timestamptz,boolean)', NULL,
     $a$a.school_id = o.school_id AND sa_date$a$,
     $b$a.school_id IS NOT DISTINCT FROM o.school_id AND sa_date$b$),
    ('asks_told_at(timestamptz,boolean)', NULL,
     $a$a.school_id = r.school_id LOOP$a$,
     $b$a.school_id IS NOT DISTINCT FROM r.school_id LOOP$b$),
    ('ask_words(text,text,integer,date,timestamptz,text)', '6601373e2ec07ad9a8dea19001f4fbaa',
     $a$    ('born', 'A date of birth is waiting$a$,
     $b$    ('signin_him', 'Is this your child signing in?', CASE WHEN one THEN 'Somebody has' ELSE p_n || ' accounts have' END || ' signed in at ' || p_school || ' using your child''s name. Open Family and say whether it is him. Nothing opens until you and the school have both said yes.'),
    ('add_school', CASE WHEN one THEN 'A school is waiting to be added' ELSE 'Schools are waiting to be added' END, CASE WHEN one THEN 'One person has' ELSE p_n || ' people have' END || ' asked for a school to be added to SCRBRD, and nobody has answered. Decide on Requests.'),
    ('born', 'A date of birth is waiting$b$)) v(fn, was, a, b) LOOP
    SELECT p.prosrc, p.proacl::text, p.prosecdef INTO v_src, v_acl, v_def FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b IN v_src) > 0;   -- a second paste
    IF md5(v_src) <> coalesce(e.was, md5(v_src)) OR (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a) <> 1 THEN
      RAISE EXCEPTION 'db/252: % is not the body this file was written against (md5 %)', e.fn, md5(v_src);
    END IF;
    EXECUTE replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.b);
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = e.fn::regprocedure AND position(e.b IN p.prosrc) > 0 AND p.prosecdef = v_def AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/252: % did not take its edit, or lost its rights', e.fn;
    END IF;
  END LOOP;
END $edits$;

-- ── 6 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['team_poster_make(uuid,text,date)', 'team_posters(uuid)', 'team_poster_day(text)', 'pupil_signins_mine()', 'pupil_claim_family_not_him(uuid)', 'pupil_claims_for_coach(uuid)', 'pupil_claim_coach_confirm(uuid,uuid)'];
  own constant text[] := ARRAY['team_invite_answers(uuid)', 'name_as_typed(text)', 'pupil_claim_one_record(uuid,text,date)', 'pupil_claim_forgets_match()', 'pupil_claim_her_yes(uuid,uuid)', 'pupil_claim_yes_counts(uuid)', 'pupil_claim_school_next(uuid)', 'pupil_claim_open_if_both(uuid)', 'pupil_signins_asked(uuid)', 'ask_signin_him()', 'ask_add_school()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR NOT p.prosecdef
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app)) THEN
      RAISE EXCEPTION 'db/252: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
