-- ══════════════════════════════════════════════════════════════════
--  222 · Umpires and a scorer on a match, and a school's own umpires
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 25 Dec 2026: the school's director of sport or sports
-- administrator may add an umpire himself and put him on his school's matches;
-- the school keeps the umpire's record there.
--
-- Until now officials were appointed as one whole sheet that no screen sent,
-- only the union's register held an umpire, and an umpire could confirm a
-- result only once somebody who may give roles had linked his duty (db/34).
--
-- ── 1 · THE SCHOOL'S OWN REGISTER ───────────────────────────────────
-- school_official: a name, and a phone or an email. Adults only: whoever adds
-- him says so, and his name and the time are kept with it. No date of birth and
-- no ID number: the school does not need them (the union's register, db/08,
-- keeps its own). The application has no privilege on the table. It is read and
-- written through the functions below, by the director of sport and the sports
-- administrator of that school (match_officials_keeper()) and nobody else: not
-- another school, not a league, not the platform.
--   Corrected by school_official_save(), retired by school_official_retire(),
-- both from the "Umpires and scorer" sheet of any of the school's fixtures.
-- Retiring empties the phone and the email; the name stays for the matches he
-- stood in. He is taken off a match still to come first.
--
-- ── 2 · ONE ON, ONE OFF ─────────────────────────────────────────────
-- match_official_add() puts one person down for one duty: from the school's
-- register, from the union's panel, one of the school's own scorers, or a name
-- typed for a stand-in. match_official_take_off() takes one off. Each is told
-- as db/219 tells it. Refused: anybody but the host school's keeper; himself;
-- a finished or called-off match; Officials switched off; one person as the
-- scorer and as an umpire or referee of the same match ("the umpire never
-- scores", packages/policy roles.mjs penRefusal()).
--
-- ── 3 · THE ACCOUNT ─────────────────────────────────────────────────
-- match_official_link() makes the assignment a duty rests on, of exactly
-- db/34's shape: the duty's own role, this school, this fixture. It is not the
-- application's to call. It runs
--   * when somebody with an account is put on a match; and
--   * when an umpire whose email the school wrote down signs in for the first
--     time with that address, proved by his sign-in provider
--     (school_official_signs_in(), on auth_identity): until then there is no
--     account, and none is made for him. A role given to an account nobody has
--     signed in to would send him to the school office for a code (db/81).
-- An assignment made at a sign-in has no granter on it, as nobody is acting;
-- the duty it rests on names who appointed him.
--   An address that is a child's account, or a disabled one, is refused in the
-- same words for both.
--   A corrected email moves the duties still to be played: the old account is
-- taken off and told, and the right one is put on.
--
-- ── 4 · WHAT MOVES ──────────────────────────────────────────────────
--   + table school_official (row security on, no policy, no privilege)
--   + column match_official.school_official_id (the application may read it, not
--     write it)
--   + match_officials_keeper(uuid), school_official_account(text),
--     match_official_link(uuid), school_official_signs_in() with its trigger on
--     auth_identity: internal
--   + match_officials_sheet(uuid), match_official_add(uuid,text,text,uuid,text),
--     match_official_take_off(uuid),
--     school_official_save(uuid,uuid,text,text,text,boolean),
--     school_official_retire(uuid), my_match_duties(): the application's
-- No earlier function or policy is replaced. Its proof is db/99 §202.
--
-- TO PASTE: after db/219, as the schema owner, as one run. Safe twice.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('match_official_tell(uuid,uuid,text,text)') IS NULL OR to_regprocedure('duty_role(text)') IS NULL
     OR to_regprocedure('match_official_state(uuid)') IS NULL OR to_regprocedure('pupil_signin_child_account(uuid)') IS NULL
     OR to_regclass('auth_identity') IS NULL THEN
    RAISE EXCEPTION 'db/222 needs the files up to db/219: paste them first';
  END IF;
END $guard$;

-- ── 1 · The school's own register ────────────────────────────────
CREATE TABLE IF NOT EXISTS school_official (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id   uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  full_name   text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 80),
  email       text CHECK (email = lower(btrim(email)) AND length(email) <= 200),
  phone       text CHECK (length(phone) <= 30),
  -- His account, once he has one. Never told to anybody by id.
  person_id   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  -- Who said he is 18 or over, and when.
  adult_by    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  adult_at    timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  retired_by  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  retired_at  timestamptz,
  CONSTRAINT school_official_contact CHECK ((retired_at IS NULL AND (email IS NOT NULL OR phone IS NOT NULL))
                                         OR (retired_at IS NOT NULL AND email IS NULL AND phone IS NULL))
);
COMMENT ON TABLE school_official IS
  'db/222: a school''s own umpires, adults, with a phone or an email. Read and written only through the db/222 functions, by that school''s director of sport and sports administrator.';
CREATE UNIQUE INDEX IF NOT EXISTS school_official_one_email ON school_official (school_id, email) WHERE retired_at IS NULL AND email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS school_official_one_person ON school_official (school_id, person_id) WHERE retired_at IS NULL AND person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS school_official_email_idx ON school_official (email) WHERE retired_at IS NULL AND person_id IS NULL;
ALTER TABLE school_official ENABLE ROW LEVEL SECURITY;

ALTER TABLE match_official ADD COLUMN IF NOT EXISTS school_official_id uuid REFERENCES school_official(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS match_official_school_official_idx ON match_official (school_official_id) WHERE school_official_id IS NOT NULL;
COMMENT ON COLUMN match_official.school_official_id IS 'db/222: who on the school''s own register this is.';

-- ── 2 · Who may ──────────────────────────────────────────────────
-- The appointers AT this school: an assignment naming it, for the whole
-- school. A league's or the platform's reaches every school and is not this.
CREATE OR REPLACE FUNCTION match_officials_keeper(p_school uuid) RETURNS boolean AS $$
  SELECT p_school IS NOT NULL AND coalesce(app_can('officiating.assign', p_school, NULL, NULL, NULL), false) AND EXISTS (
    SELECT 1 FROM role_assignment a JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'officiating.assign'
     WHERE a.person_id = app_user_id() AND a.school_id = p_school AND a.team_code IS NULL AND a.fixture_id IS NULL AND a.active
       AND (a.valid_from IS NULL OR a.valid_from <= current_date) AND (a.valid_until IS NULL OR a.valid_until > current_date)
       AND (a.expires_at IS NULL OR a.expires_at > now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The account an address belongs to, if somebody already uses it: one that has
-- signed in, or holds or has held a role. A stub nobody has proved is not one.
CREATE OR REPLACE FUNCTION school_official_account(p_email text) RETURNS uuid AS $$
  SELECT x.id FROM (
    SELECT u.id, 1 AS n FROM app_user u
     WHERE lower(u.email) = p_email
       AND (NOT u.active OR u.player_id IS NOT NULL OR EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = u.id)
            OR EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = u.id))
    UNION ALL
    SELECT i.user_id, 2 FROM auth_identity i WHERE lower(i.email_at_link) = p_email) x
   ORDER BY x.n, x.id LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · The authority behind one duty ────────────────────────────
-- Asks nothing about the caller: the functions below ask that. false where
-- there is nothing to link, or a rule says no; the duty stands either way.
CREATE OR REPLACE FUNCTION match_official_link(p_duty uuid) RETURNS boolean AS $$
DECLARE d match_official%ROWTYPE; v_role text; v_new uuid;
BEGIN
  SELECT * INTO d FROM match_official o WHERE o.id = p_duty FOR UPDATE;
  IF NOT FOUND OR d.withdrawn OR d.person_id IS NULL OR d.assignment_id IS NOT NULL
     OR d.person_id IS NOT DISTINCT FROM d.appointed_by
     OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = d.person_id AND u.active)
     OR (d.duty <> 'scorer' AND pupil_signin_child_account(d.person_id))
     OR NOT coalesce(feature_enabled('officials', match_school(d.match_id), NULL::uuid), false) THEN
    RETURN false;
  END IF;
  v_role := duty_role(d.duty);
  -- db/34's link, word for word: one person, one role, one school, one fixture.
  INSERT INTO role_assignment (person_id, role, school_id, team_code, fixture_id)
  VALUES (d.person_id, v_role, d.school_id, NULL, d.match_id)
  RETURNING role_assignment.id INTO v_new;
  UPDATE match_official SET assignment_id = v_new WHERE match_official.id = d.id;
  RETURN true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Would this person be both the scorer and an umpire or referee of the match?
CREATE OR REPLACE FUNCTION match_official_both(p_match uuid, p_duty text, p_person uuid, p_own uuid, p_panel uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM match_official o
                  WHERE o.match_id = p_match AND NOT o.withdrawn AND (o.duty = 'scorer') <> (p_duty = 'scorer')
                    AND (o.person_id = p_person OR o.school_official_id = p_own OR o.official_id = p_panel))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · One on, one off ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION match_official_add(p_match uuid, p_duty text, p_from text, p_ref uuid, p_name text)
RETURNS TABLE (ok boolean, reason text, duty_id uuid, linked boolean) AS $$
DECLARE
  m match%ROWTYPE;
  v_name text; v_panel text; v_person uuid; v_own uuid; v_union uuid; v_active boolean; v_id uuid;
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF NOT FOUND OR NOT match_officials_keeper(m.school_id) THEN RETURN QUERY SELECT false, 'not_permitted', NULL::uuid, false; RETURN; END IF;
  IF p_duty IS NULL OR p_duty NOT IN ('umpire', 'third_umpire', 'scorer', 'referee') THEN RETURN QUERY SELECT false, 'duty_unknown', NULL::uuid, false; RETURN; END IF;
  IF NOT coalesce(feature_enabled('officials', m.school_id, NULL::uuid), false) THEN RETURN QUERY SELECT false, 'officials_off', NULL::uuid, false; RETURN; END IF;
  IF m.status IN ('complete', 'abandoned') THEN RETURN QUERY SELECT false, 'match_over', NULL::uuid, false; RETURN; END IF;
  -- Two people adding at once are taken one after the other.
  PERFORM pg_advisory_xact_lock(hashtextextended('match_official:' || p_match, 0));

  IF p_from = 'school' THEN
    SELECT s.full_name, s.person_id, s.id INTO v_name, v_person, v_own FROM school_official s
     WHERE s.id = p_ref AND s.school_id = m.school_id AND s.retired_at IS NULL;
  ELSIF p_from = 'panel' THEN
    SELECT o.full_name, o.person_id, o.id, o.panel, o.active INTO v_name, v_person, v_union, v_panel, v_active FROM official o WHERE o.id = p_ref;
    IF v_active IS FALSE THEN RETURN QUERY SELECT false, 'official_not_active', NULL::uuid, false; RETURN; END IF;
  ELSIF p_from = 'scorer' AND p_duty = 'scorer' THEN
    SELECT s.name, s.id INTO v_name, v_person FROM match_scorers_to_ask(p_match) s WHERE s.id = p_ref;
  ELSIF p_from = 'name' THEN
    v_name := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
    IF length(v_name) NOT BETWEEN 2 AND 80 THEN RETURN QUERY SELECT false, 'name_required', NULL::uuid, false; RETURN; END IF;
  END IF;
  IF v_name IS NULL THEN RETURN QUERY SELECT false, 'no_such_official', NULL::uuid, false; RETURN; END IF;
  IF v_person = app_user_id() THEN RETURN QUERY SELECT false, 'not_yourself', NULL::uuid, false; RETURN; END IF;
  IF match_official_both(p_match, p_duty, v_person, v_own, v_union) THEN RETURN QUERY SELECT false, 'scorer_and_umpire', NULL::uuid, false; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM match_official o WHERE o.match_id = p_match AND o.duty = p_duty AND NOT o.withdrawn
                AND (o.person_id = v_person OR o.school_official_id = v_own OR o.official_id = v_union
                     OR (v_person IS NULL AND o.person_id IS NULL AND lower(btrim(o.person_name)) = lower(v_name)))) THEN
    RETURN QUERY SELECT false, 'already_down', NULL::uuid, false; RETURN;
  END IF;

  INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, official_id, school_official_id, panel, appointed_by, appointed_at)
  VALUES (p_match, m.school_id, p_duty, v_name, v_person, v_union, v_own, v_panel, app_user_id(), now()) RETURNING id INTO v_id;
  RETURN QUERY SELECT true, NULL::text, v_id, match_official_link(v_id);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The school's own scorers for this match's side: who already holds that role
-- here. The names go only to the sheet's reader, who appoints them.
CREATE OR REPLACE FUNCTION match_scorers_to_ask(p_match uuid) RETURNS TABLE (id uuid, name text) AS $$
  SELECT DISTINCT u.id, u.name
    FROM match m JOIN role_assignment a ON a.school_id = m.school_id AND a.role = 'scorer' AND a.active AND a.fixture_id IS NULL
         AND (a.team_code IS NULL OR a.team_code = m.team_code)
         AND (a.valid_from IS NULL OR a.valid_from <= current_date) AND (a.valid_until IS NULL OR a.valid_until > current_date)
         AND (a.expires_at IS NULL OR a.expires_at > now())
         AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
    JOIN app_user u ON u.id = a.person_id AND u.active
   WHERE m.id = p_match AND match_officials_keeper(m.school_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION match_official_take_off(p_duty uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE d match_official%ROWTYPE;
BEGIN
  SELECT * INTO d FROM match_official o WHERE o.id = p_duty FOR UPDATE;
  IF NOT FOUND OR NOT match_officials_keeper(match_school(d.match_id)) THEN RETURN QUERY SELECT false, 'not_permitted'; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM match m WHERE m.id = d.match_id AND m.status IN ('complete', 'abandoned')) THEN RETURN QUERY SELECT false, 'match_over'; RETURN; END IF;
  -- db/34 ends the assignment it rests on, db/219 tells him.
  UPDATE match_official SET withdrawn = true WHERE id = d.id AND NOT withdrawn;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · Added, corrected, retired ────────────────────────────────
CREATE OR REPLACE FUNCTION school_official_save(p_id uuid, p_school uuid, p_name text, p_email text, p_phone text, p_adult boolean)
RETURNS TABLE (ok boolean, reason text, id uuid) AS $$
DECLARE
  s school_official%ROWTYPE;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_school uuid := p_school; v_person uuid; v_id uuid; d record;
BEGIN
  IF p_id IS NOT NULL THEN
    SELECT * INTO s FROM school_official x WHERE x.id = p_id AND x.retired_at IS NULL FOR UPDATE;
    v_school := s.school_id;
  END IF;
  IF NOT match_officials_keeper(v_school) THEN RETURN QUERY SELECT false, 'not_permitted', NULL::uuid; RETURN; END IF;
  IF p_id IS NULL AND p_adult IS NOT TRUE THEN RETURN QUERY SELECT false, 'adult_only', NULL::uuid; RETURN; END IF;
  IF length(v_name) NOT BETWEEN 2 AND 80 THEN RETURN QUERY SELECT false, 'name_required', NULL::uuid; RETURN; END IF;
  IF v_email IS NULL AND v_phone IS NULL THEN RETURN QUERY SELECT false, 'contact_required', NULL::uuid; RETURN; END IF;
  IF length(v_email) > 200 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RETURN QUERY SELECT false, 'email_invalid', NULL::uuid; RETURN; END IF;
  IF v_phone !~ '^\+?[0-9 ()-]{7,29}$' OR length(regexp_replace(v_phone, '\D', '', 'g')) < 9 THEN RETURN QUERY SELECT false, 'phone_invalid', NULL::uuid; RETURN; END IF;

  -- The same address keeps the account it has.
  v_person := CASE WHEN v_email IS NULL THEN NULL WHEN v_email = s.email AND s.person_id IS NOT NULL THEN s.person_id ELSE school_official_account(v_email) END;
  IF v_person IS NOT NULL AND (pupil_signin_child_account(v_person) OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = v_person AND u.active)) THEN
    RETURN QUERY SELECT false, 'address_not_usable', NULL::uuid; RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM school_official x WHERE x.school_id = v_school AND x.retired_at IS NULL AND x.id IS DISTINCT FROM p_id
                AND (x.email = v_email OR x.person_id = v_person)) THEN
    RETURN QUERY SELECT false, 'already_registered', NULL::uuid; RETURN;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO school_official (school_id, full_name, email, phone, person_id, adult_by, updated_by)
    VALUES (v_school, v_name, v_email, v_phone, v_person, app_user_id(), app_user_id()) RETURNING school_official.id INTO v_id;
    RETURN QUERY SELECT true, NULL::text, v_id; RETURN;
  END IF;

  IF v_person IS DISTINCT FROM s.person_id THEN
    FOR d IN SELECT o.* FROM match_official o JOIN match m ON m.id = o.match_id AND m.status NOT IN ('complete', 'abandoned')
              WHERE o.school_official_id = p_id AND NOT o.withdrawn LOOP
      IF v_person = app_user_id() THEN RETURN QUERY SELECT false, 'not_yourself', NULL::uuid; RETURN; END IF;
      IF EXISTS (SELECT 1 FROM match_official o WHERE o.match_id = d.match_id AND NOT o.withdrawn AND o.id <> d.id AND o.person_id = v_person) THEN
        RETURN QUERY SELECT false, 'already_down', NULL::uuid; RETURN;
      END IF;
    END LOOP;
  END IF;
  UPDATE school_official x SET full_name = v_name, email = v_email, phone = v_phone, person_id = v_person, updated_by = app_user_id(), updated_at = now() WHERE x.id = p_id;
  -- What he is still down for carries his name as it now is, and the right account.
  FOR d IN SELECT o.* FROM match_official o JOIN match m ON m.id = o.match_id AND m.status NOT IN ('complete', 'abandoned')
            WHERE o.school_official_id = p_id AND NOT o.withdrawn LOOP
    IF v_person IS DISTINCT FROM d.person_id THEN
      UPDATE match_official SET withdrawn = true WHERE match_official.id = d.id;
      INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, school_official_id, panel, appointed_by, appointed_at)
      VALUES (d.match_id, d.school_id, d.duty, v_name, v_person, p_id, d.panel, app_user_id(), now()) RETURNING match_official.id INTO v_id;
      PERFORM match_official_link(v_id);
    ELSE
      UPDATE match_official SET person_name = v_name WHERE match_official.id = d.id AND person_name <> v_name;
    END IF;
  END LOOP;
  RETURN QUERY SELECT true, NULL::text, p_id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION school_official_retire(p_id uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE s school_official%ROWTYPE;
BEGIN
  SELECT * INTO s FROM school_official x WHERE x.id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT match_officials_keeper(s.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM match_official o JOIN match m ON m.id = o.match_id AND m.status NOT IN ('complete', 'abandoned')
              WHERE o.school_official_id = p_id AND NOT o.withdrawn) THEN
    RETURN QUERY SELECT false, 'still_down'; RETURN;
  END IF;
  UPDATE school_official SET email = NULL, phone = NULL, retired_by = app_user_id(), retired_at = now() WHERE id = p_id AND retired_at IS NULL;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 6 · He signs in for the first time ───────────────────────────
-- An identity's address is the one its provider proved. Every school that wrote
-- it down has its umpire; his duties, one just finished included, are his.
CREATE OR REPLACE FUNCTION school_official_signs_in() RETURNS trigger AS $$
DECLARE s record; d record;
BEGIN
  IF pupil_signin_child_account(NEW.user_id) THEN RETURN NULL; END IF;
  FOR s IN SELECT x.id FROM school_official x
            WHERE x.email = lower(btrim(NEW.email_at_link)) AND x.retired_at IS NULL AND x.person_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM school_official y WHERE y.school_id = x.school_id AND y.person_id = NEW.user_id AND y.retired_at IS NULL)
            FOR UPDATE OF x LOOP
    UPDATE school_official SET person_id = NEW.user_id WHERE id = s.id;
    FOR d IN SELECT o.id FROM match_official o JOIN match m ON m.id = o.match_id
              WHERE o.school_official_id = s.id AND NOT o.withdrawn AND o.person_id IS NULL
                AND m.status <> 'abandoned' AND (m.status <> 'complete' OR m.starts_at > now() - interval '14 days')
                AND o.appointed_by IS DISTINCT FROM NEW.user_id
                AND NOT EXISTS (SELECT 1 FROM match_official x WHERE x.match_id = o.match_id AND x.person_id = NEW.user_id AND NOT x.withdrawn) LOOP
      UPDATE match_official SET person_id = NEW.user_id WHERE id = d.id;
      PERFORM match_official_link(d.id);
    END LOOP;
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS school_official_signs_in ON auth_identity;
CREATE TRIGGER school_official_signs_in AFTER INSERT ON auth_identity
  FOR EACH ROW WHEN (NEW.email_at_link IS NOT NULL) EXECUTE FUNCTION school_official_signs_in();

-- ── 7 · What each reads ──────────────────────────────────────────
-- The sheet, to the keeper; NULL to anybody else.
CREATE OR REPLACE FUNCTION match_officials_sheet(p_match uuid) RETURNS jsonb AS $$
  SELECT jsonb_build_object(
      'schoolId', m.school_id,
      'on', coalesce(feature_enabled('officials', m.school_id, NULL::uuid), false),
      'over', m.status IN ('complete', 'abandoned'),
      'down', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'duty', o.duty, 'name', o.person_name, 'ownId', o.school_official_id,
                      'canSignIn', EXISTS (SELECT 1 FROM role_assignment a WHERE a.id = o.assignment_id AND a.active),
                      'email', (SELECT s.email FROM school_official s WHERE s.id = o.school_official_id AND s.school_id = m.school_id))
                      ORDER BY array_position(ARRAY['umpire', 'third_umpire', 'referee', 'scorer'], o.duty), o.appointed_at, o.id), '[]')
                 FROM match_official o WHERE o.match_id = m.id AND NOT o.withdrawn),
      'own', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'email', s.email, 'phone', s.phone, 'hasAccount', s.person_id IS NOT NULL)
                      ORDER BY s.full_name, s.id), '[]')
                FROM school_official s WHERE s.school_id = m.school_id AND s.retired_at IS NULL),
      'panel', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'panel', p.panel, 'level', p.level) ORDER BY p.full_name, p.id), '[]')
                  FROM official_panel() p WHERE p.active),
      'scorers', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) ORDER BY c.name, c.id), '[]') FROM match_scorers_to_ask(m.id) c))
    FROM match m WHERE m.id = p_match AND match_officials_keeper(m.school_id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- What the reader himself is down for: the match, the time and the ground, and
-- whether a result waits on him. Nobody's name. A match that is over leaves
-- when its result is official, or after a week.
CREATE OR REPLACE FUNCTION my_match_duties()
RETURNS TABLE (id uuid, match_id uuid, duty text, home text, opponent text, starts_at timestamptz, ground text, status text,
               can_confirm boolean, confirmed_at timestamptz) AS $$
  SELECT o.id, m.id, o.duty, fixture_side_label(m.school_id, m.team_code), m.opponent, m.starts_at, g.name, m.status,
         coalesce(r.can_confirm, false), r.umpire_confirmed_at
    FROM match_official o JOIN match m ON m.id = o.match_id LEFT JOIN ground g ON g.id = m.ground_id
    LEFT JOIN LATERAL (SELECT s.state, s.can_confirm, s.umpire_confirmed_at FROM match_official_state(m.id) s WHERE m.status = 'complete' AND o.duty = 'umpire') r ON true
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND o.person_id = app_user_id() AND NOT o.withdrawn
     AND EXISTS (SELECT 1 FROM role_assignment a WHERE a.id = o.assignment_id AND a.active)
     AND coalesce(feature_enabled('officials', m.school_id, NULL::uuid), false)
     AND m.status <> 'abandoned'
     AND (m.status <> 'complete' OR (m.starts_at > now() - interval '7 days' AND r.state IS DISTINCT FROM 'official'))
   ORDER BY m.starts_at, o.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 8 · Whose they are ───────────────────────────────────────────
REVOKE ALL ON school_official FROM PUBLIC, scrbrd_app;
DO $grants$
DECLARE f text; r text; v_all text[] := ARRAY['match_officials_keeper(uuid)', 'school_official_account(text)', 'match_official_link(uuid)',
    'match_official_both(uuid,text,uuid,uuid,uuid)', 'match_scorers_to_ask(uuid)', 'school_official_signs_in()'];
  v_app text[] := ARRAY['match_officials_sheet(uuid)', 'match_official_add(uuid,text,text,uuid,text)', 'match_official_take_off(uuid)',
    'school_official_save(uuid,uuid,text,text,text,boolean)', 'school_official_retire(uuid)', 'my_match_duties()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON school_official FROM %I', r); END IF;
  END LOOP;
  FOREACH f IN ARRAY v_all || v_app LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
  FOREACH f IN ARRAY v_app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
END $grants$;

DO $check$
BEGIN
  IF has_table_privilege('scrbrd_app', 'school_official', 'SELECT') OR has_any_column_privilege('scrbrd_app', 'school_official', 'SELECT,INSERT,UPDATE')
     OR has_column_privilege('scrbrd_app', 'match_official', 'school_official_id', 'INSERT,UPDATE') THEN
    RAISE EXCEPTION 'db/222: the application may read or write the school''s register itself';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'school_official'::regclass) THEN RAISE EXCEPTION 'db/222: row security is off on school_official'; END IF;
  IF has_function_privilege('scrbrd_app', 'match_official_link(uuid)', 'EXECUTE') OR has_function_privilege('scrbrd_app', 'school_official_account(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/222: the application may link a duty, or look up an address, itself';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'school_official_signs_in' AND tgrelid = 'auth_identity'::regclass AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'db/222: the sign-in trigger is missing';
  END IF;
END $check$;

RESET lock_timeout;
