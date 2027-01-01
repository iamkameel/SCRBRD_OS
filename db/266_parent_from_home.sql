-- ══════════════════════════════════════════════════════════════════
--  266 · A parent signing up from home
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/BOY_NO_EMAIL.md, slice 3 of its section 5, on
-- db/252 (sign-up day), db/264 and db/265 (a boy's phone and PIN).
--
--   ~ guardian_needs_second()    the school's own list answers for a parent only where his line on it is older than anything he
--                                has held at the school. Otherwise the safeguarding officer, or the principal, confirms it
--
-- TO PASTE: after db/265, as the schema owner, as ONE TRANSACTION. Safe to
-- paste twice. If db/252 is pasted again after it, paste this one again. Its
-- proof is db/99 §245.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('phone_first_of(uuid)') IS NULL OR to_regprocedure('guardian_needs_second(uuid,uuid,uuid,date,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/266 needs db/252 and db/265: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'app_user'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/266: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · A parent who works at the school, and the school's own list ─
CREATE OR REPLACE FUNCTION works_there_since(p_person uuid, p_school uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  -- The first thing he ever held there: a staff or volunteer role, a line as an umpire or scorer, or a day as first-aider.
  SELECT min(x.at) FROM (
    SELECT least(a.created_at, a.valid_from::timestamp AT TIME ZONE 'Africa/Johannesburg') AS at FROM role_assignment a
     WHERE a.person_id = p_person AND a.school_id = p_school AND a.role NOT IN ('guardian', 'player', 'selfaccess', 'spectator', 'enquiry')
    UNION ALL SELECT o.created_at FROM school_official o WHERE o.person_id = p_person AND o.school_id = p_school
    UNION ALL SELECT f.put_on_at FROM match_first_aider f WHERE f.person_id = p_person AND f.school_id = p_school) x
$$;

CREATE OR REPLACE FUNCTION guardian_needs_second(p_person uuid, p_player uuid, p_by uuid, p_day date, p_assignment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  -- He holds, or held this season, a staff or volunteer role at the boy's school, and the school's own list did not have his
  -- address beside the boy: put there by somebody else than whoever makes the link (p_by), on a day before it (p_day), and before
  -- he first held anything at the school. One he made himself, by claiming it from the list, has only the list's one person
  -- behind it, and waits.
  -- One the officer has paused waits, whatever else has changed, until somebody says that it stands.
  SELECT coalesce((SELECT w.what = 'pause' FROM guardian_link_word w JOIN assignment_subject g ON g.id = w.link_id JOIN role_assignment a ON a.id = g.assignment_id
                    WHERE a.person_id = p_person AND g.player_id = p_player ORDER BY w.at DESC, w.id DESC LIMIT 1), false)
    OR EXISTS (SELECT 1 FROM player p CROSS JOIN LATERAL season_for(sa_today(), 'school') s
     WHERE p.id = p_player AND (
       EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_person AND a.school_id = p.school_id AND a.role NOT IN ('guardian', 'player', 'selfaccess', 'spectator', 'enquiry')
                  AND ((a.active AND coalesce(a.valid_until, 'infinity') > s.starts_on AND coalesce(sa_date(a.expires_at), 'infinity') >= s.starts_on) OR (NOT a.active AND coalesce(sa_date(a.revoked_at), a.valid_until) >= s.starts_on)))
       OR EXISTS (SELECT 1 FROM school_official o WHERE o.person_id = p_person AND o.school_id = p.school_id AND (o.retired_at IS NULL OR sa_date(o.retired_at) >= s.starts_on))
       OR EXISTS (SELECT 1 FROM match_first_aider f WHERE f.person_id = p_person AND f.school_id = p.school_id AND f.for_day >= s.starts_on))
       AND NOT EXISTS (SELECT 1 FROM family_register r WHERE r.school_id = p.school_id AND r.player_id = p.id AND r.kind = 'guardian' AND r.withdrawn_at IS NULL
                          AND p_by <> p_person AND r.uploaded_by <> p_by AND r.uploaded_by <> p_person AND sa_date(r.uploaded_at) < p_day
                          AND r.uploaded_at < works_there_since(p_person, p.school_id)
                          AND (r.granted_assignment = p_assignment
                            OR (r.redacted_at IS NULL AND r.email IN (SELECT lower(btrim(u.email)) FROM app_user u WHERE u.id = p_person
                                          UNION SELECT lower(x.email_at_link) FROM auth_identity x WHERE x.user_id = p_person AND x.provider = 'google.com' AND x.revoked_at IS NULL)))))
$$;

-- ── 2 · The switch ─────────────────────────────────────────────────
INSERT INTO feature_flag (key, kind, label, enabled, reason) VALUES
  ('parent_from_home', 'feature', 'Parents ask from home', false,
   'Off: a side''s link opens the ordinary sign-up. On, it asks a parent which child she is here for, and a second person at the school lets her in.')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION parent_home_on(p_school uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p_school IS NOT NULL AND coalesce(feature_enabled('parent_from_home', p_school, NULL), false)
$$;

-- Two people for every parent let in: where they ask from home, the list alone links nobody.
CREATE OR REPLACE FUNCTION family_list_links_on(p_school uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p_school IS NOT NULL AND NOT parent_home_on(p_school)
     AND coalesce(feature_enabled('family_list_links', p_school, NULL), false)
     AND EXISTS (SELECT 1 FROM feature_grant g WHERE g.key = 'family_list_links' AND g.school_id = p_school AND g.granted
                  -- db/178: and not lapsed (PLATFORM_CONTROLS D4).
                  AND (g.until IS NULL OR g.until > sa_today()))
$$;

-- ── 3 · What is held ───────────────────────────────────────────────
ALTER TABLE team_invite ADD COLUMN IF NOT EXISTS player_id uuid REFERENCES player(id) ON DELETE CASCADE;
ALTER TABLE team_invite ADD COLUMN IF NOT EXISTS of_invite uuid REFERENCES team_invite(id) ON DELETE CASCADE;
ALTER TABLE team_invite DROP CONSTRAINT IF EXISTS team_invite_poster_day;
ALTER TABLE team_invite ADD CONSTRAINT team_invite_poster_day CHECK (purpose IN ('families', 'poster', 'home')
  AND (purpose = 'poster') = (works_on IS NOT NULL) AND (works_on IS NULL OR ends_on = works_on));
ALTER TABLE team_invite DROP CONSTRAINT IF EXISTS team_invite_home_whole;
ALTER TABLE team_invite ADD CONSTRAINT team_invite_home_whole CHECK ((purpose = 'home') = (player_id IS NOT NULL) AND (purpose = 'home') = (of_invite IS NOT NULL));
CREATE INDEX IF NOT EXISTS team_invite_home ON team_invite (school_id, ends_on) WHERE purpose = 'home';
CREATE INDEX IF NOT EXISTS team_invite_player_idx ON team_invite (player_id) WHERE player_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS team_invite_of_idx ON team_invite (of_invite) WHERE of_invite IS NOT NULL;
DROP TRIGGER IF EXISTS aa_player_joined ON team_invite;
CREATE TRIGGER aa_player_joined AFTER INSERT ON team_invite FOR EACH ROW EXECUTE FUNCTION player_joined_guard('player_id');

CREATE TABLE IF NOT EXISTS parent_asking (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id   uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  school_id   uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  team_code   text NOT NULL,
  invite_id   uuid REFERENCES team_invite(id) ON DELETE SET NULL,
  typed_name  text NOT NULL CHECK (length(typed_name) BETWEEN 2 AND 200),
  player_id   uuid REFERENCES player(id) ON DELETE SET NULL,
  born_right  boolean,
  letter_id   uuid REFERENCES team_invite(id) ON DELETE SET NULL,
  letter_said text CHECK (letter_said IN ('right', 'date', 'other', 'ended')),
  asked_at    timestamptz NOT NULL DEFAULT now(),
  state       text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'in', 'no', 'again')),
  decided_by  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  decided_at  timestamptz,
  request_id  uuid REFERENCES role_request(id) ON DELETE SET NULL,
  told_at     timestamptz,
  CONSTRAINT parent_asking_answered_whole CHECK ((state IN ('in', 'no')) = (decided_at IS NOT NULL)),
  CONSTRAINT parent_asking_letter_whole CHECK (letter_said IS NOT NULL OR letter_id IS NULL)
);
ALTER TABLE parent_asking ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS parent_asking_person ON parent_asking (person_id, asked_at DESC);
CREATE INDEX IF NOT EXISTS parent_asking_school ON parent_asking (school_id) WHERE state = 'waiting';
CREATE INDEX IF NOT EXISTS parent_asking_player ON parent_asking (player_id) WHERE player_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS parent_asking_invite ON parent_asking (invite_id, asked_at) WHERE invite_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS parent_asking_request ON parent_asking (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS parent_asking_letter ON parent_asking (letter_id) WHERE letter_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS parent_asking_letter_once ON parent_asking (letter_id) WHERE letter_said = 'right';
DROP TRIGGER IF EXISTS aa_player_joined ON parent_asking;
CREATE TRIGGER aa_player_joined AFTER INSERT OR UPDATE OF player_id ON parent_asking FOR EACH ROW EXECUTE FUNCTION player_joined_guard('player_id');
COMMENT ON TABLE parent_asking IS
  'db/266: a parent asking from home to be let in for a child: the name she typed, which record it is, and whether his date of birth and the letter agreed. The date itself is never kept. Removed after 30 days. No policy: read and written by its functions alone.';

-- Her addresses, so that three a day are three a day for a new account on the same address too.
ALTER TABLE pupil_claim_wait DROP CONSTRAINT IF EXISTS pupil_claim_wait_what_check;
ALTER TABLE pupil_claim_wait ADD CONSTRAINT pupil_claim_wait_what_check CHECK (what IN ('sent', 'not_him', 'home'));

-- ── 4 · A letter home ──────────────────────────────────────────────
-- Never a link: no page opens on it, and nothing is tagged with it.
CREATE OR REPLACE FUNCTION team_invite_by_token(p_token text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT i.id FROM team_invite i
   WHERE p_token ~ '^[A-Za-z0-9_-]{22}$' AND i.token = p_token AND i.purpose <> 'home'
$$;

-- What is printed and typed: eight letters and figures, none that reads as another.
CREATE OR REPLACE FUNCTION home_letter_code(p_token text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', get_byte(sha256(convert_to('home ' || p_token, 'UTF8')), i) % 32 + 1, 1), '' ORDER BY i) FROM generate_series(0, 7) i
$$;

-- Does it still work: not ended, its side's link live, not used, and not tried with five wrong dates.
CREATE OR REPLACE FUNCTION home_letter_live(p_letter uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM team_invite l
                  WHERE l.id = p_letter AND l.purpose = 'home' AND l.withdrawn_at IS NULL AND l.ends_on >= sa_today()
                    AND team_invite_state(l.of_invite) = 'live' AND NOT safeguarding_stops(l.made_by, l.school_id, NULL)
                    AND NOT EXISTS (SELECT 1 FROM parent_asking a WHERE a.letter_id = l.id AND a.letter_said = 'right')
                    AND (SELECT count(*) FROM parent_asking a WHERE a.letter_id = l.id AND a.letter_said = 'date') < 5)
$$;

-- The office, for one of its sides whose link is live. NULL, or why not.
CREATE OR REPLACE FUNCTION home_letters_refusal(p_invite uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((SELECT CASE
      WHEN app_pad_scoped() OR i.purpose <> 'families' OR NOT app_can('team.invite', i.school_id, i.team_code, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid)
        OR NOT team_invite_office_for(app_user_id(), i.school_id) THEN 'not_permitted'
      WHEN NOT parent_home_on(i.school_id) THEN 'home_off'
      WHEN team_invite_state(i.id) <> 'live' THEN 'letters_need_link' ELSE '' END
    FROM team_invite i WHERE i.id = p_invite), 'not_permitted')
$$;

-- The boys of the side now, and why one of them gets no letter.
CREATE OR REPLACE FUNCTION home_letters_boys(p_school uuid, p_team text) RETURNS TABLE (player_id uuid, player_name text, why text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p.id, player_name_apart(p.id),
         CASE WHEN p.born IS NULL THEN 'no_born' WHEN adult_by(p.id, sa_today()) THEN 'adult' WHEN guardian_link_marked(p.id) THEN 'in_person' END
    FROM player p WHERE p.school_id = p_school AND p.team_code = p_team AND p.id = player_kept(p.id) AND NOT player_departed_now(p.id)
$$;

CREATE OR REPLACE FUNCTION home_letters(p_invite uuid) RETURNS TABLE (refusal text, player_id uuid, player_name text, why text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_no text := CASE WHEN app_user_id() IS NULL THEN 'not_signed_in' ELSE home_letters_refusal(p_invite) END;
BEGIN
  IF v_no <> '' THEN RETURN QUERY SELECT v_no, NULL::uuid, NULL::text, NULL::text; RETURN; END IF;
  RETURN QUERY SELECT NULL::text, b.player_id, b.player_name, b.why FROM team_invite i CROSS JOIN LATERAL home_letters_boys(i.school_id, i.team_code) b WHERE i.id = p_invite ORDER BY b.player_name, b.player_id;
END $$;

-- One a boy, each its own. Pressed twice in a day by the same person, it is the same letters.
CREATE OR REPLACE FUNCTION home_letters_make(p_invite uuid) RETURNS TABLE (refusal text, player_id uuid, player_name text, code text, ends_on date)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); v_no text; i team_invite%ROWTYPE; b record; v_token text; v_ends date; v_made uuid[] := '{}'; v_id uuid; v_n integer := 0;
BEGIN
  SELECT * INTO i FROM team_invite x WHERE x.id = p_invite;
  IF v_me IS NOT NULL AND FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('team_invite:' || i.school_id::text || ':' || i.team_code, 196));
    PERFORM 1 FROM team_invite x WHERE x.id = p_invite FOR SHARE;
  END IF;
  v_no := CASE WHEN v_me IS NULL THEN 'not_signed_in' ELSE home_letters_refusal(p_invite) END;
  IF v_no <> '' THEN RETURN QUERY SELECT v_no, NULL::uuid, NULL::text, NULL::text, NULL::date; RETURN; END IF;
  FOR b IN SELECT * FROM home_letters_boys(i.school_id, i.team_code) x WHERE x.why IS NULL ORDER BY x.player_name, x.player_id LOOP
    v_token := NULL;
    SELECT l.token, l.ends_on INTO v_token, v_ends FROM team_invite l
     WHERE l.purpose = 'home' AND l.of_invite = i.id AND l.player_id = b.player_id AND l.made_by = v_me AND sa_date(l.made_at) = sa_today() AND home_letter_live(l.id) ORDER BY l.made_at DESC LIMIT 1;
    IF v_token IS NULL THEN
      v_token := team_invite_new_token(); v_ends := sa_today() + 14;
      INSERT INTO team_invite (school_id, team_code, token, made_by, ends_on, purpose, player_id, of_invite)
      VALUES (i.school_id, i.team_code, v_token, v_me, v_ends, 'home', b.player_id, i.id) RETURNING id INTO v_id;
      v_made := v_made || v_id;
    END IF;
    v_n := v_n + 1;
    RETURN QUERY SELECT NULL::text, b.player_id, b.player_name, home_letter_code(v_token), v_ends;
  END LOOP;
  IF v_n = 0 THEN RETURN QUERY SELECT 'no_letters'::text, NULL::uuid, NULL::text, NULL::text, NULL::date; RETURN; END IF;
  IF cardinality(v_made) > 0 THEN PERFORM team_invite_log('team_invite.letters', i.school_id, v_made); END IF;
END $$;

-- ── 5 · Her asking ─────────────────────────────────────────────────
-- The addresses Google says are hers.
CREATE OR REPLACE FUNCTION parent_home_addresses(p_person uuid) RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT DISTINCT lower(btrim(x.email_at_link)) FROM auth_identity x WHERE x.user_id = p_person AND x.provider = 'google.com' AND x.revoked_at IS NULL AND x.email_at_link IS NOT NULL
$$;

/*
 * One answer, whatever was found: ok, and nothing else. What agreed is on the
 * asking, for the second person, and is no part of what she reads. The refusals
 * here are of the link, of her own account, or of a day's third asking.
 */
CREATE OR REPLACE FUNCTION parent_home_send(p_token text, p_name text, p_born date, p_letter text) RETURNS TABLE (ok boolean, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_me uuid := app_user_id(); v_link uuid; v_state text; i team_invite%ROWTYPE; l team_invite%ROWTYPE; v_name text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 200);
  v_code text := upper(regexp_replace(coalesce(p_letter, ''), '[^A-Za-z0-9]', '', 'g')); v_player uuid; v_right boolean; v_said text; v_letter uuid; v_live boolean := false; v_mine uuid; v_id uuid;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  IF person_is_pupil(v_me) OR phone_account(v_me) THEN RETURN QUERY SELECT false, 'pupil_account'::text; RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = v_me AND u.active) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  IF request_cooldown_open(v_me) THEN RETURN QUERY SELECT false, 'request_cooldown'::text; RETURN; END IF;
  IF length(v_name) < 2 THEN RETURN QUERY SELECT false, 'name_required'::text; RETURN; END IF;
  IF p_born IS NULL THEN RETURN QUERY SELECT false, 'born_required'::text; RETURN; END IF;
  v_link := team_invite_by_token(p_token);
  v_state := coalesce(team_invite_state(v_link), 'ended');
  SELECT * INTO i FROM team_invite x WHERE x.id = v_link AND x.purpose = 'families';
  IF NOT FOUND OR NOT parent_home_on(i.school_id) THEN RETURN QUERY SELECT false, 'link_ended'::text; RETURN; END IF;
  IF v_state = 'paused' THEN RETURN QUERY SELECT false, 'link_paused'::text; RETURN; END IF;
  IF v_state <> 'live' THEN RETURN QUERY SELECT false, 'link_ended'::text; RETURN; END IF;
  -- Counted before anything is looked at, one at a time for one person, and for her addresses too.
  PERFORM pg_advisory_xact_lock(hashtextextended('parent_home:' || v_me::text, 266));
  IF (SELECT count(*) FROM parent_asking a WHERE a.person_id = v_me AND sa_date(a.asked_at) = sa_today()) >= 3
     OR (SELECT coalesce(max(x.n), 0) FROM (SELECT count(*) AS n FROM pupil_claim_wait w WHERE w.what = 'home' AND sa_date(w.at) = sa_today() AND w.address IN (SELECT pupil_claim_addresses(v_me)) GROUP BY w.address) x) >= 3 THEN
    RETURN QUERY SELECT false, 'try_tomorrow'::text; RETURN;
  END IF;
  PERFORM pupil_claim_wait_put(v_me, 'home');

  -- Which child: the name and the date of one record; else the letter's own boy, or the one her address is beside, by his date.
  v_player := pupil_claim_one_record(i.school_id, v_name, p_born);
  IF v_code <> '' THEN
    SELECT * INTO l FROM team_invite x WHERE x.school_id = i.school_id AND x.purpose = 'home' AND home_letter_code(x.token) = v_code ORDER BY x.made_at DESC LIMIT 1 FOR UPDATE;
  END IF;
  IF v_player IS NULL AND l.id IS NOT NULL THEN
    SELECT p.id INTO v_player FROM player p WHERE p.id = l.player_id AND p.school_id = i.school_id AND p.born = p_born AND p.id = player_kept(p.id) AND NOT player_departed_now(p.id);
  END IF;
  IF v_player IS NULL THEN
    SELECT CASE WHEN count(DISTINCT p.id) = 1 THEN min(p.id::text)::uuid END INTO v_player
      FROM family_register r JOIN player p ON p.id = r.player_id AND p.school_id = i.school_id AND p.born = p_born AND p.id = player_kept(p.id) AND NOT player_departed_now(p.id)
     WHERE r.school_id = i.school_id AND r.kind = 'guardian' AND r.withdrawn_at IS NULL AND r.redacted_at IS NULL AND r.email IN (SELECT parent_home_addresses(v_me));
  END IF;
  v_right := v_player IS NOT NULL;
  IF v_player IS NULL THEN
    SELECT CASE WHEN count(*) = 1 THEN min(p.id::text)::uuid END, CASE WHEN count(*) = 1 AND bool_and(p.born IS NOT NULL) THEN false END INTO v_player, v_right
      FROM player p WHERE p.school_id = i.school_id AND name_as_typed(p.full_name) = name_as_typed(v_name) AND p.id = player_kept(p.id) AND NOT player_departed_now(p.id);
  END IF;

  -- A letter is used by the right date alone. One she has used already, in an asking that waits, goes with this one.
  SELECT a.id, a.letter_id INTO v_mine, v_letter FROM parent_asking a WHERE a.person_id = v_me AND a.school_id = i.school_id AND a.state = 'waiting' AND a.letter_said = 'right' AND a.player_id = v_player AND v_right ORDER BY a.asked_at DESC LIMIT 1 FOR UPDATE;
  IF v_letter IS NOT NULL THEN v_said := 'right';
  ELSIF v_code <> '' THEN
    v_live := l.id IS NOT NULL AND home_letter_live(l.id);
    v_said := CASE WHEN l.id IS NULL THEN 'other' WHEN NOT v_live THEN 'ended' WHEN v_right AND l.player_id = v_player THEN 'right'
                   WHEN EXISTS (SELECT 1 FROM player p WHERE p.id = l.player_id AND p.born IS DISTINCT FROM p_born) THEN 'date' ELSE 'other' END;
    v_letter := CASE WHEN v_said IN ('right', 'date') THEN l.id END;
  END IF;

  UPDATE parent_asking a SET state = CASE WHEN a.state = 'waiting' AND name_as_typed(a.typed_name) = name_as_typed(v_name) THEN 'again' ELSE a.state END,
         letter_id = CASE WHEN a.id = v_mine THEN NULL ELSE a.letter_id END, letter_said = CASE WHEN a.id = v_mine THEN NULL ELSE a.letter_said END
   WHERE a.person_id = v_me AND a.school_id = i.school_id AND a.state = 'waiting';
  INSERT INTO parent_asking (person_id, school_id, team_code, invite_id, typed_name, player_id, born_right, letter_id, letter_said)
  VALUES (v_me, i.school_id, i.team_code, i.id, v_name, v_player, v_right, v_letter, v_said) RETURNING id INTO v_id;
  PERFORM team_invite_log('parent_home.ask', i.school_id, ARRAY[v_id]);
  PERFORM team_invite_after_tag(i.id);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- What she reads of each child she has asked for: asked, let in, or no. The same for a name nobody has.
CREATE OR REPLACE FUNCTION parent_home_mine() RETURNS TABLE (id uuid, school_id uuid, school_name text, typed_name text, state text, asked_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT x.id, x.school_id, x.school_name, x.typed_name, x.state, x.asked_on FROM (
    SELECT DISTINCT ON (a.school_id, name_as_typed(a.typed_name)) a.id, a.school_id, s.name AS school_name, a.typed_name, sa_date(a.asked_at) AS asked_on, a.asked_at,
           CASE WHEN a.player_id IS NOT NULL AND a.person_id = ANY (player_leave_guardians(a.player_id)) THEN 'in'
                WHEN a.state <> 'in' THEN a.state
                WHEN EXISTS (SELECT 1 FROM role_request q WHERE q.id = a.request_id AND guardian_link_waits(q.assignment_id)) THEN 'waiting' ELSE 'no' END AS state
      FROM parent_asking a JOIN school s ON s.id = a.school_id
     WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND a.person_id = app_user_id() AND a.state <> 'again'
     ORDER BY a.school_id, name_as_typed(a.typed_name), a.asked_at DESC) x
   ORDER BY x.asked_at DESC, x.id
$$;

-- ── 6 · The second person ──────────────────────────────────────────
-- Those that wait for one: not older than 30 days, and not of a boy whose parent she has become some other way.
CREATE OR REPLACE FUNCTION parent_home_waiting(p_at timestamptz) RETURNS SETOF parent_asking
LANGUAGE sql STABLE SECURITY DEFINER ROWS 20 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT a.* FROM parent_asking a WHERE a.state = 'waiting' AND a.asked_at > p_at - interval '30 days' AND NOT (a.player_id IS NOT NULL AND family_link_live(a.player_id, a.person_id))
$$;

-- What ties her to him. Her line on the school's list, put there by somebody else before today and before anything ended; and
-- the letter she used. by_all: everybody who put a line there or printed it, none of whom may be the second person.
CREATE OR REPLACE FUNCTION parent_home_ties(p_asking uuid) RETURNS TABLE (listed_at timestamptz, listed_by uuid, listed_today boolean, letter_at timestamptz, letter_by uuid, letter_ok boolean, by_all uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH a AS (SELECT * FROM parent_asking x WHERE x.id = p_asking),
       r AS (SELECT f.uploaded_at, f.uploaded_by FROM a JOIN family_register f ON f.school_id = a.school_id AND f.player_id = a.player_id AND f.kind = 'guardian'
              WHERE f.withdrawn_at IS NULL AND f.redacted_at IS NULL AND f.valid_until >= sa_today() AND f.uploaded_by <> a.person_id
                AND f.email IN (SELECT parent_home_addresses(a.person_id)) AND NOT safeguarding_stops(f.uploaded_by, f.school_id, NULL)),
       first AS (SELECT * FROM r WHERE sa_date(r.uploaded_at) < sa_today() ORDER BY r.uploaded_at LIMIT 1),
       l AS (SELECT t.made_at, t.made_by, NOT safeguarding_stops(t.made_by, t.school_id, NULL) AND t.withdrawn_at IS NULL AND s.withdrawn_why IS DISTINCT FROM 'withdrawn' AS good
               FROM a JOIN team_invite t ON t.id = a.letter_id AND a.letter_said = 'right' AND t.made_by <> a.person_id AND t.player_id = a.player_id JOIN team_invite s ON s.id = t.of_invite)
  SELECT first.uploaded_at, first.uploaded_by, first.uploaded_at IS NULL AND EXISTS (SELECT 1 FROM r), l.made_at, l.made_by, coalesce(l.good, false),
         ARRAY(SELECT r.uploaded_by FROM r UNION SELECT l.made_by FROM l)
    FROM a LEFT JOIN first ON true LEFT JOIN l ON true
$$;

-- Why nobody may say yes, or why p_by may say nothing. NULL: he may say yes.
CREATE OR REPLACE FUNCTION parent_home_refusal(p_asking uuid, p_by uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE
      WHEN a.person_id = p_by THEN 'own_request'
      WHEN a.player_id IS NOT NULL AND guardian_link_family_ever(a.player_id, p_by) THEN 'own_family'
      WHEN p_by = ANY (t.by_all) THEN CASE WHEN p_by = t.letter_by THEN 'you_printed' ELSE 'you_listed' END
      WHEN p.id IS NULL OR p.school_id <> a.school_id OR player_departed_now(p.id) OR player_kept(p.id) <> p.id THEN 'no_record'
      WHEN p.born IS NULL THEN 'no_born'
      WHEN a.born_right IS NOT TRUE THEN 'born_wrong'
      WHEN adult_by(p.id, sa_today()) THEN 'adult'
      WHEN guardian_link_marked(p.id) THEN 'in_person'
      WHEN family_link_ended_on(p.id, a.person_id) IS NOT NULL THEN 'link_ended'
      WHEN family_link_live(p.id, a.person_id) OR request_cooldown_open(a.person_id) OR safeguarding_stops(a.person_id, a.school_id, NULL) OR person_is_pupil(a.person_id)
        OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = a.person_id AND u.active) THEN 'not_here'
      WHEN t.listed_at IS NOT NULL OR t.letter_ok THEN NULL
      WHEN t.listed_today THEN 'from_tomorrow'
      ELSE 'nothing_ties' END
    FROM parent_asking a CROSS JOIN LATERAL parent_home_ties(a.id) t LEFT JOIN player p ON p.id = a.player_id WHERE a.id = p_asking
$$;

-- The office, the director of sport or the principal, there now, as himself.
CREATE OR REPLACE FUNCTION parent_home_may(p_school uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT app_user_id() IS NOT NULL AND lift_cuts_ok(p_school) AND NOT person_is_pupil(app_user_id())
     AND EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = app_user_id() AND a.school_id = p_school AND a.role IN ('schooladmin', 'directorofsport', 'principal') AND a.active
                    AND a.team_code IS NULL AND a.fixture_id IS NULL AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now())
                    AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL) AND NOT safeguarding_stops(a.person_id, a.school_id, a.role))
$$;

CREATE OR REPLACE FUNCTION parent_home_cards() RETURNS TABLE (id uuid, school_id uuid, school_name text, asks_name text, address text, typed_name text, player_id uuid, player_name text, team_code text, works_as text[],
  asked_on date, born_right boolean, listed_on date, listed_by text, listed_today boolean, letter_said text, letter_on date, letter_by text, refusal text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT a.id, s.id, s.name, u.name, pupil_claim_address_whole(u.id), a.typed_name, p.id, player_name_apart(p.id), p.team_code,
         ARRAY(SELECT DISTINCT role_words(x.role) FROM role_assignment x WHERE x.person_id = u.id AND x.school_id = a.school_id AND x.active AND x.role NOT IN ('guardian', 'player', 'selfaccess', 'spectator', 'enquiry') ORDER BY 1),
         sa_date(a.asked_at), a.born_right, sa_date(t.listed_at), CASE WHEN t.listed_by IS NOT NULL THEN actor_words(t.listed_by) END, t.listed_today,
         CASE WHEN a.letter_said = 'right' AND NOT t.letter_ok THEN 'ended' ELSE a.letter_said END, sa_date(t.letter_at), CASE WHEN t.letter_by IS NOT NULL THEN actor_words(t.letter_by) END,
         parent_home_refusal(a.id, app_user_id())
    FROM parent_home_waiting(now()) a JOIN school s ON s.id = a.school_id AND s.archived_at IS NULL JOIN app_user u ON u.id = a.person_id LEFT JOIN player p ON p.id = a.player_id CROSS JOIN LATERAL parent_home_ties(a.id) t
   WHERE a.school_id IN (SELECT m.school_id FROM role_assignment m WHERE m.person_id = app_user_id() AND m.active) AND parent_home_may(a.school_id)
   ORDER BY a.asked_at, a.id
$$;

/*
 * Yes, or no. A yes is asked again of everything the card said, under the
 * asking's own lock, and goes through the door every parent's link goes
 * through: his other parents are told by it, in this transaction, and one who
 * works at the school still waits for the safeguarding officer. A no is a
 * request declined, as the office's is, so what follows a third is the same.
 */
CREATE OR REPLACE FUNCTION parent_home_say(p_asking uuid, p_yes boolean) RETURNS TABLE (ok boolean, reason text, waits boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); a parent_asking%ROWTYPE; v_no text; v_req uuid; v_asg uuid; v_waits boolean := false; g record;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text, false; RETURN; END IF;
  SELECT * INTO a FROM parent_asking x WHERE x.id = p_asking FOR UPDATE;
  IF p_yes IS NULL OR NOT FOUND OR NOT parent_home_may(a.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text, false; RETURN; END IF;
  IF a.state <> 'waiting' OR a.asked_at <= now() - interval '30 days' THEN RETURN QUERY SELECT false, 'already_answered'::text, false; RETURN; END IF;
  v_no := parent_home_refusal(a.id, v_me);
  IF v_no IN ('own_request', 'own_family', 'you_listed', 'you_printed') OR (p_yes AND v_no IS NOT NULL) THEN RETURN QUERY SELECT false, v_no, false; RETURN; END IF;

  -- The request it is kept as; a no names no boy, since she reads her own requests.
  -- One of hers that waits there already is about something else, and is left alone.
  BEGIN
    INSERT INTO role_request (person_id, role, school_id, team_code, player_id, note) VALUES (a.person_id, 'guardian', a.school_id, NULL, CASE WHEN p_yes THEN a.player_id END, 'Asked from home') RETURNING id INTO v_req;
  EXCEPTION WHEN unique_violation OR check_violation THEN v_req := NULL; END;
  IF v_req IS NULL AND p_yes THEN
    SELECT q.id INTO v_req FROM role_request q WHERE q.person_id = a.person_id AND q.school_id = a.school_id AND q.role = 'guardian' AND q.state = 'pending' AND q.team_code IS NULL AND (q.player_id IS NULL OR q.player_id = a.player_id) FOR UPDATE;
    IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_here'::text, false; RETURN; END IF;
  END IF;
  UPDATE parent_asking SET request_id = v_req WHERE id = a.id;
  IF p_yes THEN
    SELECT * INTO g FROM role_request_grant_as(v_req, v_me, NULL, a.player_id, NULL);
    IF NOT coalesce(g.ok, false) THEN
      -- Nothing was written by it; what was written here goes too.
      UPDATE parent_asking SET request_id = NULL WHERE id = a.id;
      DELETE FROM role_request q WHERE q.id = v_req AND q.note = 'Asked from home' AND q.state = 'pending';
      RETURN QUERY SELECT false, coalesce(g.reason, 'not_here'), false; RETURN;
    END IF;
    v_asg := g.assignment_id; v_waits := coalesce(guardian_link_waits(v_asg), false);
  ELSIF v_req IS NOT NULL THEN
    UPDATE role_request q SET state = 'declined', decided_by = v_me, decided_at = now() WHERE q.id = v_req;
  END IF;
  -- One who waits for the officer is told when she has answered.
  UPDATE parent_asking SET state = CASE WHEN p_yes THEN 'in' ELSE 'no' END, decided_by = v_me, decided_at = now(),
         told_at = CASE WHEN v_waits THEN now() END WHERE id = a.id;
  PERFORM team_invite_log(CASE WHEN p_yes THEN 'parent_home.yes' ELSE 'parent_home.no' END, a.school_id, ARRAY[a.id]);
  PERFORM parent_home_tell(now());
  RETURN QUERY SELECT true, NULL::text, v_waits;
END $$;

-- ── 7 · Told, asked, and removed ───────────────────────────────────
CREATE OR REPLACE FUNCTION parent_home_tell(p_at timestamptz) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  -- Between 06:00 and 21:00, and never what was said nor who said it: the notice says that there is an answer.
  IF extract(hour FROM p_at AT TIME ZONE 'Africa/Johannesburg') NOT BETWEEN 6 AND 20 THEN RETURN 0; END IF;
  FOR r IN SELECT a.id, a.person_id, a.school_id FROM parent_asking a WHERE a.state IN ('in', 'no') AND a.told_at IS NULL ORDER BY a.decided_at, a.id FOR UPDATE SKIP LOCKED LOOP
    PERFORM school_answered_notice_write(r.person_id, r.school_id, r.id);
    UPDATE parent_asking SET told_at = p_at WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION parent_home_sweep() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE n integer;
BEGIN
  n := parent_home_tell(now());
  DELETE FROM parent_asking a WHERE a.asked_at <= now() - interval '30 days';
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION school_answered_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.state = 'granted' AND guardian_link_waits(NEW.assignment_id) THEN RETURN NULL; END IF;   -- db/252: told once the second person has answered
  IF EXISTS (SELECT 1 FROM parent_asking a WHERE a.request_id = NEW.id) THEN RETURN NULL; END IF;   -- db/266: told by parent_home_tell()
  PERFORM school_answered_notice_write(NEW.person_id, NEW.school_id, NEW.id);
  RETURN NULL;
END $$;

-- Who is asked: the office first, then the director of sport, then the principal; and the principal too after three school days.
CREATE OR REPLACE FUNCTION ask_parent_home(p_at timestamptz, p_me uuid) RETURNS SETOF ask_row
LANGUAGE sql STABLE SECURITY DEFINER ROWS 5 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT DISTINCT ON (a.id, q.person_id) 'parent_home', a.id, q.person_id, a.school_id, NULL::uuid, a.asked_at, NULL::date, q.role, NULL::integer
    FROM parent_home_waiting(p_at) a JOIN school s ON s.id = a.school_id AND s.archived_at IS NULL CROSS JOIN LATERAL parent_home_ties(a.id) t
   CROSS JOIN LATERAL (SELECT a.person_id || t.by_all || ARRAY(SELECT DISTINCT x.person_id FROM role_assignment x WHERE x.school_id = a.school_id AND x.role IN ('schooladmin', 'directorofsport', 'principal') AND x.active
                                                                  AND a.player_id IS NOT NULL AND guardian_link_family_ever(a.player_id, x.person_id)) AS ids) n
   CROSS JOIN LATERAL (SELECT f.person_id, f.role FROM ask_first(a.school_id, ARRAY['schooladmin', 'directorofsport', 'principal'], n.ids) f
                       UNION ALL SELECT f.person_id, f.role FROM ask_first(a.school_id, ARRAY['principal'], n.ids) f WHERE f.role = 'principal'
                          AND (SELECT count(*) FROM generate_series(sa_date(a.asked_at) + 1, sa_date(p_at), interval '1 day') d WHERE extract(isodow FROM d) < 6) >= 3) q
   WHERE (p_me IS NULL OR a.school_id IN (SELECT ask_schools(p_me)))
   ORDER BY a.id, q.person_id, q.role
$$;

-- ── 8 · What the side's link counts, and what reads the asks ───────
CREATE OR REPLACE FUNCTION team_invite_window_count(p_invite uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH w AS (SELECT greatest(now() - interval '24 hours', coalesce(i.resumed_at, '-infinity'::timestamptz)) AS since
               FROM team_invite i WHERE i.id = p_invite)
  SELECT ((SELECT count(*) FROM role_request q, w WHERE q.invite_id = p_invite AND q.requested_at > w.since)
        + (SELECT count(*) FROM parent_asking a, w WHERE a.invite_id = p_invite AND a.asked_at > w.since)
        + (SELECT count(*) FROM pupil_claim c, w WHERE c.invite_id = p_invite AND c.last_claim_at > w.since))::integer
$$;

CREATE OR REPLACE FUNCTION team_invite_list(p_school uuid)
RETURNS TABLE (id uuid, team_code text, token text, state text, made_by_name text, mine boolean, made_at timestamptz, ends_on date, withdrawn_at timestamptz, withdrawn_why text, paused_at timestamptz, requests integer, waiting integer, claims integer, follows integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT i.id, i.team_code, CASE WHEN i.withdrawn_at IS NULL THEN i.token END, team_invite_state(i.id), u.name,
         i.made_by = app_user_id(), i.made_at, i.ends_on, i.withdrawn_at, i.withdrawn_why, i.paused_at,
         ((SELECT count(*) FROM role_request q WHERE q.invite_id = i.id) + (SELECT count(*) FROM parent_asking a WHERE a.invite_id = i.id AND a.state <> 'again'))::integer,
         ((SELECT count(*) FROM role_request q WHERE q.invite_id = i.id AND q.state = 'pending') + (SELECT count(*) FROM parent_asking a WHERE a.invite_id = i.id AND a.state = 'waiting'))::integer,
         (SELECT count(*) FROM pupil_claim c WHERE c.invite_id = i.id)::integer,
         i.follows
    FROM team_invite i
    LEFT JOIN app_user u ON u.id = i.made_by
   WHERE i.school_id = p_school AND i.purpose = 'families' AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND team_invite_may_for(app_user_id(), i.school_id, i.team_code)
   ORDER BY i.team_code, i.made_at DESC
$$;

DO $edits$
DECLARE e record; v_src text; v_acl text; v_sd boolean;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('ask_open(timestamptz,uuid)', $a$ask_page_second(p_me)$a$, $b$ask_page_second(p_me) UNION ALL SELECT * FROM ask_parent_home(p_at, p_me)$b$),
    ('ask_stage(text,timestamptz,date,timestamptz)', $a$    WHEN p_kind IN ('link_second', 'page_second') THEN 1 + greatest(0, d) / 3
$a$, $b$    WHEN p_kind IN ('link_second', 'page_second') THEN 1 + greatest(0, d) / 3
    WHEN p_kind = 'parent_home' THEN 1 + greatest(0, d)
$b$),
    ('ask_words(text,text,integer,date,timestamptz,text)', $a$    ('add_school', CASE WHEN one THEN 'A school is waiting to be added'$a$,
     $b$    ('parent_home', CASE WHEN one THEN 'A parent asks to be let in' ELSE 'Parents ask to be let in' END,
      CASE WHEN one THEN 'One person has' ELSE p_n || ' people have' END || ' asked from home to be let in as a parent at ' || p_school || ', and SCRBRD waits for a second person. '
        || CASE WHEN p_why = 'superadmin' THEN 'Nobody there can answer: name a second person for the office, a director of sport or a principal on People.' ELSE 'Open Today: it says what ties each one to the boy. Say yes or no.' END),
    ('add_school', CASE WHEN one THEN 'A school is waiting to be added'$b$),
    ('team_invite_withdraw(uuid)', $a$  IF o.purpose = 'poster' THEN
$a$, $b$  IF o.purpose IN ('poster', 'home') THEN
$b$),
    ('team_invite_renew(uuid)', $a$  IF o.purpose = 'poster' THEN RETURN QUERY$a$, $b$  IF o.purpose IN ('poster', 'home') THEN RETURN QUERY$b$)
  ) AS x(fn, a, b) LOOP
    SELECT p.prosrc, p.proacl::text, p.prosecdef INTO v_src, v_acl, v_sd FROM pg_proc p WHERE p.oid = e.fn::regprocedure;
    CONTINUE WHEN position(e.b IN v_src) > 0;
    IF length(v_src) - length(replace(v_src, e.a, '')) <> length(e.a) THEN
      RAISE EXCEPTION 'db/266: % does not hold the line this file changes, once', e.fn;
    END IF;
    EXECUTE replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.b);
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = e.fn::regprocedure AND position(e.b IN p.prosrc) > 0 AND p.prosecdef = v_sd AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/266: % did not take its edit, or lost its rights', e.fn;
    END IF;
  END LOOP;
END $edits$;

-- ── 9 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['parent_home_on(uuid)', 'parent_home_send(text,text,date,text)', 'parent_home_mine()', 'parent_home_cards()', 'parent_home_say(uuid,boolean)', 'parent_home_sweep()',
    'home_letters(uuid)', 'home_letters_make(uuid)', 'team_invite_list(uuid)'];
  own constant text[] := ARRAY['works_there_since(uuid,uuid)', 'guardian_needs_second(uuid,uuid,uuid,date,uuid)', 'family_list_links_on(uuid)', 'team_invite_by_token(text)', 'home_letter_code(text)', 'home_letter_live(uuid)',
    'home_letters_refusal(uuid)', 'home_letters_boys(uuid,text)', 'parent_home_addresses(uuid)', 'parent_home_waiting(timestamptz)', 'parent_home_ties(uuid)', 'parent_home_refusal(uuid,uuid)', 'parent_home_may(uuid)', 'parent_home_tell(timestamptz)',
    'school_answered_notice()', 'ask_parent_home(timestamptz,uuid)', 'team_invite_window_count(uuid)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
    EXECUTE format('REVOKE ALL ON TABLE parent_asking FROM %s', r);
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false) OR NOT p.prosecdef
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app)) THEN
      RAISE EXCEPTION 'db/266: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
