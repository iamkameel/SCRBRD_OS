-- ══════════════════════════════════════════════════════════════════
--  252 · Sign-up day: the poster's own link, his two words, and who says yes
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. For a boy in front of the poster, his parent at home that
-- night, the office, the side's coach and the safeguarding officer.
--
-- THE RULE: a yes is to one request, from one phone, seen by the person who says it.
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
-- 2 · THE REQUEST. Each time a pupil sends who he is it is a new request
--   (pupil_claim.request), with two plain words of its own that only his own page
--   shows (my_pupil_words()). Whoever says yes gives those two words: his parent on
--   Family, his coach, and the office, which may say instead that he is there in
--   person. Three tries each for one request, then the office. The words go when it
--   is answered. Who gave them wrongly three times at the office does not say of the same
--   request that he is there in person. pupil_claim_send() compares his name and date of birth with the
--   list, and keeps only which one record both match (match_id). The date is
--   dropped, as before. His year is one of a list (pupil_year()). Four sends a day.
--
-- 3 · THE YESES. A parent's yes names the request (pupil_signin_consent.request),
--   and stands only while that request does. One given in advance, or with no
--   request, says that she expects it, and opens nothing by itself. The school's yes
--   and a parent's open his page in either order, and every path ends at
--   pupil_signin_after_yes(), which asks two things whoever recognised him: is there
--   a yes to this request, and is no other account waiting as the same boy (a name alone,
--   from no poster, holds nobody up whose two words his parent and the school have given).
--   Where the office turns the other one away, or its 30 days are up, it asks again by
--   itself. What only the office can finish is asked of it daily.
--
-- 4 · AN ACCOUNT ADDED BY HAND for a boy under eighteen (pupil_added) opens nothing by an
--   earlier yes: it waits for a parent's yes to that account, shown its whole address and who
--   added it; or, where he has no parent on SCRBRD, for the signed form and a second
--   person at the school. The same second person where one person at the office both said
--   that he was there and recorded the form (pupil_second_said, pages_second()).
--
-- 5 · WHEN HIS PAGE OPENS, however it was opened, every linked parent who has agreed the terms is told, with
--   no child's name, and for 30 days reads which account it opened for, masked. Any of
--   them may say "Not him": it shuts at once, and the office, the safeguarding
--   officers and his other parents are told. That address waits seven days, and the next
--   request that matches the boy goes to the office first. Said again by the same adult of
--   the same account inside 90 days of shutting its open page, it asks the office and
--   shuts nothing; of any other account it shuts at once, however many she turned away.
--
-- 6 · THE COACH'S YES. The coach of the side whose poster he came through may confirm
--   him, with his two words, only where the record he picks is the one both the name and
--   the date match, is on his side now, and has no other claim or account. He is told
--   'office_answers' for every other case, and the office is told of each one he
--   confirms. Never his own child. Every go is kept (pupil_claim_go); three misses in a
--   day tell the office. When he stops coaching the side, whoever he confirmed whose
--   page has not opened goes back to the office.
--
-- 7 · A SECOND PERSON FOR A PARENT WHO WORKS HERE (Kameel, 30 Dec 2026: "Yes, a second person"). A parent's link
--   made by hand for an adult who holds, or held this season, a staff or volunteer role
--   at the school waits, and he reads nothing by it, until the safeguarding officer
--   confirms it, or the principal where there is none or she made it. Never whoever
--   made it. No wait where somebody else put his address beside that child on the
--   school's own family list, on an earlier day. The same where the role comes second: a
--   link he already read by waits from then. SCRBRD asks for
--   it by itself. When an officer suspends an adult, the parent links he holds by hand are
--   listed to her; the suspension touches none of them, and she may pause one, or let it
--   stand (guardian_link_word keeps who and when).
--
-- 8 · A SCHOOL ASKED FOR. A request to add a school is asked about daily, of the
--   platform's owner. It has no school yet, so ask_notice.school_id may be null.
--
-- A CHANGE TO THE LIST (a name, a date of birth, a school) forgets what a waiting
-- request was matched to. Eighteen before a parent said yes: the office starts him again.
--
-- TO PASTE: after db/251, as the schema owner, as one run, BEFORE the API. Safe to
-- paste twice. Its proof is db/99 §235.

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

-- The record his name and date both matched when he sent them, whether the coach has had his go, this request, its two words,
-- and the day his page opened.
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS match_id uuid;
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS coach_said_at timestamptz;
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS request uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS code_words text;
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS in_person boolean NOT NULL DEFAULT false;
ALTER TABLE pupil_claim ADD COLUMN IF NOT EXISTS opened_at timestamptz;
CREATE INDEX IF NOT EXISTS pupil_claim_match_idx ON pupil_claim (match_id) WHERE match_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pupil_claim_request_idx ON pupil_claim (request);
ALTER TABLE pupil_claim DROP CONSTRAINT IF EXISTS pupil_claim_known_how_check;
ALTER TABLE pupil_claim ADD CONSTRAINT pupil_claim_known_how_check CHECK (known_how IN ('office', 'family_list', 'coach'));

-- Which request a yes was to. None: said in advance.
ALTER TABLE pupil_signin_consent ADD COLUMN IF NOT EXISTS request uuid;
-- The account whose open page a "Not him" shut; empty where nothing was open.
ALTER TABLE pupil_signin_consent ADD COLUMN IF NOT EXISTS shut_account uuid;

-- Every go at a boy's two words, right or wrong: who, when, and whether. Never what was typed.
CREATE TABLE IF NOT EXISTS pupil_claim_go (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request   uuid NOT NULL,
  school_id uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  person_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
  as_who    text NOT NULL CHECK (as_who IN ('parent', 'coach', 'office')),
  what      text NOT NULL CHECK (what IN ('yes', 'words', 'record', 'not_him')),
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pupil_claim_go_request_idx ON pupil_claim_go (request);
CREATE INDEX IF NOT EXISTS pupil_claim_go_person_idx ON pupil_claim_go (person_id, at) WHERE as_who = 'coach';

-- An account the school made a boy's own by hand, under eighteen: it opens nothing until a yes to it, given after it.
CREATE TABLE IF NOT EXISTS pupil_added (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  player_id   uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  school_id   uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  added_by    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  added_at    timestamptz NOT NULL DEFAULT now(),
  settled_at  timestamptz,
  settled_how text CHECK (settled_how IN ('parent', 'second', 'office', 'refused', 'not_him')),
  CONSTRAINT pupil_added_settled CHECK ((settled_at IS NULL) = (settled_how IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS pupil_added_one_waits ON pupil_added (user_id, player_id) WHERE settled_at IS NULL;
CREATE INDEX IF NOT EXISTS pupil_added_player_idx ON pupil_added (player_id);

-- A second person at the school, of one page: yes or no, once.
CREATE TABLE IF NOT EXISTS pupil_second_said (
  request   uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  person_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
  yes       boolean NOT NULL,
  at        timestamptz NOT NULL DEFAULT now()
);

-- What was said of a parent's link: a second person's yes, or an officer's word while she has suspended him. Added to, never changed.
CREATE TABLE IF NOT EXISTS guardian_link_word (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id   uuid NOT NULL,
  school_id uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  person_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
  what      text NOT NULL CHECK (what IN ('second', 'stand', 'pause')),
  at        timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS guardian_link_word_idx ON guardian_link_word (link_id, at);

-- An address's sends of today, and a family's "Not him" of the last seven days: a hash, and gone after eight days.
CREATE TABLE IF NOT EXISTS pupil_claim_wait (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  address bytea NOT NULL,
  what    text NOT NULL CHECK (what IN ('sent', 'not_him')),
  at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pupil_claim_wait_idx ON pupil_claim_wait (address, at);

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

CREATE OR REPLACE FUNCTION pupil_year(p_typed text)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- His year or his side, from the list his form offers. Anything else is left off.
  SELECT CASE WHEN t ~ '^(GRADE|GR\.?|G)? ?([1-9]|1[0-2])$' THEN 'Grade ' || substring(t FROM '[0-9]+$')
              WHEN t ~ '^(U(9|10|11|12|13|14|15|16|17|18|19)[A-F]?|([1-9]|1[0-9]|20)XI)$' THEN t END
    FROM (SELECT upper(name_as_typed(p_typed)) AS t) x
$$;

-- His two words: plain things, no name among them, and no two that sound alike. apps/web/src/lib/twoWords.js holds the same list.
CREATE OR REPLACE FUNCTION pupil_words()
RETURNS text[] LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT ARRAY['airport', 'anchor', 'apple', 'arrow', 'basket', 'bicycle', 'bridge', 'button', 'cactus', 'camera', 'carpet', 'castle', 'cloud', 'compass',
               'dolphin', 'dragon', 'eagle', 'engine', 'feather', 'garden', 'giraffe', 'guitar', 'hammer', 'helmet', 'island', 'jacket', 'kettle', 'kite',
               'ladder', 'lantern', 'lemon', 'lion', 'magnet', 'mango', 'mirror', 'mountain', 'ocean', 'orange', 'parrot', 'pencil', 'penguin', 'piano',
               'pyramid', 'rabbit', 'rainbow', 'river', 'rocket', 'sandwich', 'shadow', 'spider', 'telescope', 'tiger', 'tomato', 'tractor', 'trumpet',
               'umbrella', 'violin', 'volcano', 'walnut', 'whistle', 'window', 'yellow', 'zebra']
$$;

CREATE OR REPLACE FUNCTION pupil_words_same(p_words text, p_typed text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- In either order, in any case, with anything between them.
  SELECT coalesce(array_length(a.w, 1) = 2 AND a.w = b.w, false)
    FROM (SELECT array_agg(x ORDER BY x) AS w FROM regexp_split_to_table(p_words, ' ') x) a,
         (SELECT array_agg(x ORDER BY x) AS w FROM regexp_split_to_table(lower(left(p_typed, 100)), '[^a-z]+') x WHERE x <> '') b
$$;

CREATE OR REPLACE FUNCTION pupil_claim_whole()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.state = 'open' AND OLD.state <> 'open' THEN NEW.opened_at := now(); END IF;
  IF NEW.state NOT IN ('with_office', 'recognised') THEN NEW.code_words := NULL;
  ELSIF NEW.code_words IS NULL OR TG_OP = 'INSERT' OR NEW.request IS DISTINCT FROM OLD.request THEN
    NEW.code_words := (SELECT string_agg(x.w, ' ') FROM (SELECT w FROM unnest(pupil_words()) w ORDER BY gen_random_uuid() LIMIT 2) x);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pupil_claim_whole ON pupil_claim;
CREATE TRIGGER pupil_claim_whole BEFORE INSERT OR UPDATE ON pupil_claim FOR EACH ROW EXECUTE FUNCTION pupil_claim_whole();
UPDATE pupil_claim SET typed_year = pupil_year(typed_year)
 WHERE typed_year IS DISTINCT FROM pupil_year(typed_year) OR (code_words IS NULL AND state IN ('with_office', 'recognised'));

CREATE OR REPLACE FUNCTION my_pupil_words()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- His own page's, while his request waits. Nobody else is ever answered them.
  SELECT c.code_words FROM pupil_claim c
   WHERE c.user_id = app_user_id() AND c.state IN ('with_office', 'recognised') AND NOT app_pad_scoped() AND NOT pupil_account_opened(c.user_id)
$$;

CREATE OR REPLACE FUNCTION pupil_claim_tries(p_request uuid, p_as text, p_person uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- How many of three are left to him at this request's words.
  SELECT greatest(0, 3 - count(*))::integer FROM pupil_claim_go g WHERE g.request = p_request AND g.as_who = p_as AND g.person_id = p_person AND g.what = 'words'
$$;

CREATE OR REPLACE FUNCTION pupil_claim_went(p_claim uuid, p_as text, p_what text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE c pupil_claim%ROWTYPE; v_me uuid := app_user_id();
BEGIN
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim;
  INSERT INTO pupil_claim_go (request, school_id, person_id, as_who, what) VALUES (c.request, c.school_id, v_me, p_as, p_what);
  -- Three misses by one coach in a day: the office is told, once, and of no boy.
  IF p_as = 'coach' AND p_what <> 'yes'
     AND (SELECT count(*) FROM pupil_claim_go g WHERE g.person_id = v_me AND g.school_id = c.school_id AND g.as_who = 'coach' AND g.what <> 'yes' AND sa_date(g.at) = sa_today()) = 3 THEN
    PERFORM family_register_notice(c.school_id, 'A coach could not match three requests',
      coalesce((SELECT u.name FROM app_user u WHERE u.id = v_me), 'A coach') || ' tried to confirm boys today and three goes did not match. It may be a slip of the finger. Ask how it is going, and answer whoever is left under Pupil claims.');
  END IF;
END $$;

-- An address's own waits: four sends in a day, and seven days after a family said "Not him".
CREATE OR REPLACE FUNCTION pupil_claim_addresses(p_user uuid)
RETURNS SETOF bytea LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT email_address_hash(u.email) FROM app_user u WHERE u.id = p_user
  UNION SELECT email_address_hash(i.email_at_link) FROM auth_identity i WHERE i.user_id = p_user AND i.revoked_at IS NULL AND i.email_at_link IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION pupil_claim_waits(p_user uuid, p_what text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE p_what WHEN 'sent' THEN count(DISTINCT w.at) FILTER (WHERE sa_date(w.at) = sa_today()) >= 4 ELSE count(*) FILTER (WHERE w.at > now() - interval '7 days') > 0 END
    FROM pupil_claim_wait w WHERE w.what = p_what AND w.address IN (SELECT pupil_claim_addresses(p_user))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_wait_put(p_user uuid, p_what text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  DELETE FROM pupil_claim_wait WHERE at < now() - interval '8 days';
  INSERT INTO pupil_claim_wait (address, what, at) SELECT a, p_what, (SELECT clock_timestamp()) FROM pupil_claim_addresses(p_user) a;
$$;

-- ── 3 · Whose yes stands ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION pupil_claim_her_yes(p_claim uuid, p_by uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- A yes to this request, about the boy it is matched to: a parent's, or the signed form the office recorded for it.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c JOIN pupil_signin_consent y ON y.request = c.request AND y.player_id = coalesce(c.player_id, c.match_id)
                  WHERE c.id = p_claim AND y.answer = 'yes' AND (p_by IS NULL OR y.given_by = p_by) AND pupil_signin_yes_stands(y.id))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_school_said(p_claim uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The school's yes, while it stands: a coach's while he coaches the side the boy is on, and nobody's once the boy is
  -- eighteen with no yes to this request.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c JOIN player p ON p.id = c.player_id
                  WHERE c.id = p_claim AND c.state = 'recognised'
                    AND (c.known_how <> 'coach' OR (coalesce(team_invite_coach_of(c.known_by, c.school_id, p.team_code), false) AND NOT family_link_live(p.id, c.known_by)))
                    AND (NOT adult_by(p.id, sa_today()) OR pupil_claim_her_yes(c.id, NULL)))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_back(p_claim uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Recognised, and that yes no longer stands: the office's again. What the coach had is kept (coach_said_at).
  UPDATE pupil_claim SET state = 'with_office', player_id = NULL, known_how = NULL, known_by = NULL, known_at = NULL, decided_at = NULL, decided_by = NULL
   WHERE id = p_claim AND state = 'recognised' AND NOT pupil_claim_school_said(id) AND NOT pupil_account_opened(user_id);
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION pupil_claim_coach_gone()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_who uuid;
BEGIN
  -- He is suspended, or his side is no longer his: whoever he confirmed and whose page has not opened is the office's.
  IF TG_TABLE_NAME = 'duty_suspension' THEN SELECT a.person_id INTO v_who FROM role_assignment a WHERE a.id = NEW.assignment_id;
  ELSE v_who := NEW.person_id; END IF;
  PERFORM pupil_claim_back(c.id) FROM pupil_claim c WHERE c.known_by = v_who AND c.known_how = 'coach' AND c.state = 'recognised';
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pupil_claim_coach_gone ON safeguarding_suspension;
CREATE TRIGGER pupil_claim_coach_gone AFTER INSERT ON safeguarding_suspension FOR EACH ROW EXECUTE FUNCTION pupil_claim_coach_gone();
DROP TRIGGER IF EXISTS pupil_claim_coach_gone ON duty_suspension;
CREATE TRIGGER pupil_claim_coach_gone AFTER INSERT ON duty_suspension FOR EACH ROW EXECUTE FUNCTION pupil_claim_coach_gone();
DROP TRIGGER IF EXISTS pupil_claim_coach_gone ON role_assignment;
CREATE TRIGGER pupil_claim_coach_gone AFTER UPDATE OF active, valid_until, expires_at, team_code ON role_assignment
  FOR EACH ROW WHEN (OLD.role = 'coach') EXECUTE FUNCTION pupil_claim_coach_gone();

CREATE OR REPLACE FUNCTION pupil_claim_rival(p_claim uuid, p_player uuid, p_loose boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Another account waiting as the same boy: matched to him, or typing his name and matched to nobody. p_loose: only one that
  -- matches nobody and came through no poster, which is a name anybody could type.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c JOIN player p ON p.id = p_player JOIN pupil_claim o ON o.school_id = p.school_id AND o.id <> c.id AND o.state = 'with_office'
                  LEFT JOIN team_invite i ON i.id = o.invite_id AND i.purpose = 'poster'
                  WHERE c.id = p_claim AND p_loose = (o.match_id IS NULL AND i.id IS NULL)
                    AND (o.match_id = p.id OR (o.match_id IS NULL AND name_as_typed(o.typed_name) IN (name_as_typed(p.full_name), name_as_typed(c.typed_name)))))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_two_ask(p_claim uuid, p_player uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- A person sorts two of them out. A name alone holds nobody up once his parent and the school have both given his own two words.
  SELECT pupil_claim_rival(p_claim, p_player, false)
      OR (pupil_claim_rival(p_claim, p_player, true) AND NOT EXISTS (
            SELECT 1 FROM pupil_claim c JOIN pupil_signin_consent y ON y.request = c.request AND y.player_id = c.player_id AND y.answer = 'yes' AND y.how = 'guardian'
             WHERE c.id = p_claim AND c.known_how IN ('coach', 'office') AND NOT c.in_person AND pupil_signin_yes_stands(y.id)))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_yes_counts(p_claim uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT pupil_claim_school_said(p_claim) AND pupil_claim_her_yes(p_claim, NULL)
$$;

CREATE OR REPLACE FUNCTION pupil_claim_school_next(p_claim uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Both have said yes and he is still not open: what is left is the office's. A claim held for a concern reads as before.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c JOIN app_user u ON u.id = c.user_id AND u.active
                  WHERE c.id = p_claim AND pupil_claim_yes_counts(c.id) AND NOT pupil_claim_held(c.user_id) AND NOT pupil_account_opened(c.user_id))
$$;

-- ── 4 · An account added by hand, and a second person ──────────────
CREATE OR REPLACE FUNCTION pupil_claim_address_whole(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The one he signs in with. Read out whole in one place: to his parent, of an account the school added by hand (Kameel, 31 Dec 2026).
  SELECT coalesce((SELECT i.email_at_link FROM auth_identity i WHERE i.user_id = p_user AND i.revoked_at IS NULL AND i.email_at_link IS NOT NULL ORDER BY i.linked_at, i.id LIMIT 1),
                  (SELECT u.email FROM app_user u WHERE u.id = p_user))
$$;
CREATE OR REPLACE FUNCTION pupil_claim_address(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Three letters of it, fewer where it has few, and where it is kept.
  SELECT left(split_part(x.a, '@', 1), greatest(1, least(3, length(split_part(x.a, '@', 1)) - 2))) || '...@' || split_part(x.a, '@', 2)
    FROM (SELECT pupil_claim_address_whole(p_user) AS a) x
$$;

CREATE OR REPLACE FUNCTION pupil_added_by_hand()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_user uuid; v_school uuid;
BEGIN
  -- The office made this account a boy's own, and he is under eighteen: it waits for a yes to it. One recognised through his own
  -- request has had its yeses, and the server itself waits for nobody.
  SELECT a.person_id, a.school_id INTO v_user, v_school FROM role_assignment a WHERE a.id = NEW.assignment_id AND a.active;
  IF app_user_id() IS NULL OR v_user IS NULL OR adult_by(NEW.player_id, sa_today())
     OR EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = v_user AND c.player_id = NEW.player_id AND c.state = 'recognised') THEN RETURN NULL; END IF;
  INSERT INTO pupil_added (user_id, player_id, school_id, added_by) VALUES (v_user, NEW.player_id, v_school, app_user_id())
    ON CONFLICT (user_id, player_id) WHERE settled_at IS NULL DO NOTHING;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pupil_added_by_hand ON assignment_subject;
CREATE TRIGGER pupil_added_by_hand AFTER INSERT ON assignment_subject
  FOR EACH ROW WHEN (NEW.relationship = 'self' AND NEW.verification_state = 'verified') EXECUTE FUNCTION pupil_added_by_hand();

CREATE OR REPLACE FUNCTION pupil_added_his(p_added uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Still that boy's account: neither turned away, nor its role ended.
  SELECT EXISTS (SELECT 1 FROM pupil_added w JOIN role_assignment a ON a.person_id = w.user_id AND a.active JOIN assignment_subject g ON g.assignment_id = a.id AND g.player_id = w.player_id
                  WHERE w.id = p_added AND coalesce(w.settled_how, '') NOT IN ('refused', 'not_him') AND g.relationship = 'self' AND g.verification_state = 'verified'
                    AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
$$;

CREATE OR REPLACE FUNCTION pupil_form_for(p_player uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Which account a signed form recorded now is for: the one recognised as him, or added for him and waiting. NULL: none yet.
  SELECT coalesce((SELECT c.request FROM pupil_claim c WHERE c.player_id = p_player AND c.state = 'recognised'),
                  (SELECT w.id FROM pupil_added w WHERE w.player_id = p_player AND w.settled_at IS NULL AND pupil_added_his(w.id) ORDER BY w.added_at DESC, w.id LIMIT 1))
$$;

CREATE OR REPLACE FUNCTION pupil_parent_here(p_player uuid, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- A parent on SCRBRD who can be asked: linked to him, and the terms agreed.
  SELECT EXISTS (SELECT 1 FROM unnest(player_leave_guardians(p_player)) u CROSS JOIN LATERAL ask_parents(u) a
                  WHERE u IS DISTINCT FROM p_user AND a.player_id = p_player AND a.agreed AND NOT pupil_signin_child_account(u))
$$;

CREATE OR REPLACE FUNCTION pupil_seconds_wait(p_request uuid)
RETURNS TABLE (request uuid, school_id uuid, player_id uuid, user_id uuid, first_by uuid, in_person boolean, signed_by text, signed_on date, asked_at timestamptz, not_these uuid[])
LANGUAGE sql STABLE ROWS 5 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- What a second person at the school confirms before a page opens. One person said that he was there and recorded the signed
  -- form; or added his account, with no parent on SCRBRD to ask, and recorded the form. A parent's own yes needs nobody else.
  WITH w AS (
    SELECT c.request, c.school_id, c.player_id, c.user_id, c.known_by AS first_by, true AS in_person FROM pupil_claim c
     WHERE c.state = 'recognised' AND c.in_person AND (p_request IS NULL OR c.request = p_request) AND NOT pupil_claim_held(c.user_id)
    UNION ALL
    SELECT d.id, d.school_id, d.player_id, d.user_id, d.added_by, false FROM pupil_added d
     WHERE d.settled_at IS NULL AND (p_request IS NULL OR d.id = p_request) AND pupil_added_his(d.id) AND NOT pupil_parent_here(d.player_id, d.user_id)),
  f AS (SELECT DISTINCT ON (y.request) y.request, y.form_signed_by, y.form_signed_on, y.given_at FROM pupil_signin_consent y JOIN w ON w.request = y.request AND w.player_id = y.player_id
         WHERE y.answer = 'yes' AND y.how = 'office' AND pupil_signin_yes_stands(y.id) ORDER BY y.request, y.seq DESC)
  SELECT w.request, w.school_id, w.player_id, w.user_id, w.first_by, w.in_person, f.form_signed_by, f.form_signed_on, f.given_at,
         ARRAY[w.first_by, w.user_id] || ARRAY(SELECT DISTINCT x.person_id FROM role_assignment x WHERE x.school_id = w.school_id AND x.active AND x.role IN ('principal', 'dso', 'schooladmin') AND guardian_link_family_ever(w.player_id, x.person_id))
    FROM w JOIN f ON f.request = w.request
   WHERE NOT adult_by(w.player_id, sa_today()) AND NOT EXISTS (SELECT 1 FROM pupil_second_said s WHERE s.request = w.request)
     -- The form recorded by somebody else, or a parent's own yes: that was the second.
     AND NOT EXISTS (SELECT 1 FROM pupil_signin_consent y WHERE y.request = w.request AND y.player_id = w.player_id AND y.answer = 'yes'
                        AND (y.how = 'guardian' OR y.given_by IS DISTINCT FROM w.first_by) AND pupil_signin_yes_stands(y.id))
$$;

CREATE OR REPLACE FUNCTION pupil_second_needed(p_request uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pupil_seconds_wait(p_request))
$$;

CREATE OR REPLACE FUNCTION pupil_added_waits(p_added uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- What an account added by hand still waits for: a parent's yes to it; the signed form, where he has no parent on SCRBRD; or a
  -- second person at the school. Eighteen since: the office's own hand. NULL: nothing.
  SELECT CASE WHEN adult_by(w.player_id, sa_today()) THEN 'office'
              WHEN EXISTS (SELECT 1 FROM pupil_signin_consent y WHERE y.request = w.id AND y.player_id = w.player_id AND y.answer = 'yes' AND y.how = 'guardian' AND pupil_signin_yes_stands(y.id)) THEN NULL
              WHEN pupil_parent_here(w.player_id, w.user_id) THEN 'parent'
              WHEN NOT EXISTS (SELECT 1 FROM pupil_signin_consent y WHERE y.request = w.id AND y.player_id = w.player_id AND y.answer = 'yes' AND y.how = 'office' AND pupil_signin_yes_stands(y.id)) THEN 'form'
              WHEN pupil_second_needed(w.id) THEN 'second' END
    FROM pupil_added w WHERE w.id = p_added AND w.settled_at IS NULL
$$;

CREATE OR REPLACE FUNCTION pupil_added_asked(p_person uuid)
RETURNS TABLE (added_id uuid, person_id uuid) LANGUAGE sql STABLE ROWS 5 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH w AS MATERIALIZED (SELECT x.* FROM pupil_added x WHERE x.settled_at IS NULL)
  SELECT w.id, g.person_id FROM w JOIN ask_parents(p_person) g ON g.player_id = w.player_id AND g.agreed AND g.person_id <> w.user_id
   WHERE (p_person IS NULL OR g.person_id = p_person) AND pupil_added_his(w.id) AND lift_cuts_ok(w.school_id) AND NOT adult_by(w.player_id, sa_today()) AND NOT pupil_signin_child_account(g.person_id)
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = w.player_id AND d.returned_on IS NULL AND d.left_on <= sa_today())
$$;

CREATE OR REPLACE FUNCTION pupil_account_waits(p_player uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The same, for the office and his family, of the account added for him.
  SELECT pupil_added_waits(w.id) FROM pupil_added w JOIN player p ON p.id = w.player_id
   WHERE w.player_id = p_player AND w.settled_at IS NULL AND pupil_added_his(w.id) AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND (coalesce(pupil_claim_office(p.school_id), false) OR EXISTS (SELECT 1 FROM pupil_added_asked(app_user_id()) a WHERE a.added_id = w.id))
   ORDER BY w.added_at DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION pupil_added_family_yes(p_added uuid)
RETURNS TABLE (ok boolean, reason text, tries integer, is_open boolean, held text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); w pupil_added%ROWTYPE; l record; v_id uuid; v_held text;
BEGIN
  SELECT * INTO w FROM pupil_added x WHERE x.id = p_added;
  PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || w.player_id::text, 164));
  SELECT * INTO l FROM pupil_signin_my_link(w.player_id);
  IF l.link_id IS NULL OR NOT EXISTS (SELECT 1 FROM pupil_added_asked(v_me) a WHERE a.added_id = p_added) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::integer, false, NULL::text; RETURN;
  END IF;
  IF NOT l.agreed THEN RETURN QUERY SELECT false, 'terms_not_agreed'::text, NULL::integer, false, NULL::text; RETURN; END IF;
  INSERT INTO pupil_signin_consent (player_id, answer, how, given_by, given_by_name, link_id, terms_version, request)
  VALUES (w.player_id, 'yes', 'guardian', v_me, (SELECT left(u.name, 200) FROM app_user u WHERE u.id = v_me), l.link_id, l.terms_version, w.id)
  RETURNING id INTO v_id;
  PERFORM pupil_claim_log('pupil_signin.yes', w.school_id, ARRAY[v_id]);
  v_held := pupil_signin_after_yes(w.player_id, l.terms_version);
  RETURN QUERY SELECT true, NULL::text, NULL::integer, pupil_account_opened(w.user_id), nullif(v_held, 'not_in_force');
END $$;

CREATE OR REPLACE FUNCTION pages_second()
RETURNS TABLE (request uuid, school_id uuid, player_name text, team_code text, address text, first_name text, in_person boolean, signed_by text, signed_on date, asked_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- What waits for the caller: the office, the principal or the safeguarding officer of his school, and never whoever did the first half, or family of his.
  SELECT q.request, q.school_id, player_name_apart(p.id), p.team_code, pupil_claim_address(q.user_id), actor_words(q.first_by), q.in_person, q.signed_by, q.signed_on, sa_date(q.asked_at)
    FROM pupil_seconds_wait(NULL) q JOIN player p ON p.id = q.player_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_user_id() <> ALL (q.not_these)
     AND person_live_at(app_user_id(), q.school_id, ARRAY['principal', 'dso', 'schooladmin']) AND coalesce(guardian_links_reader(q.school_id), false)
   ORDER BY q.asked_at, q.request
$$;

CREATE OR REPLACE FUNCTION page_second_say(p_request uuid, p_yes boolean)
RETURNS TABLE (ok boolean, reason text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); q record; v_boy uuid;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  SELECT x.player_id INTO v_boy FROM pupil_seconds_wait(p_request) x;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  SELECT * INTO q FROM pupil_seconds_wait(p_request) x;
  IF p_yes IS NULL OR q.request IS NULL OR NOT EXISTS (SELECT 1 FROM pages_second() m WHERE m.request = p_request) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  INSERT INTO pupil_second_said (request, school_id, person_id, yes) VALUES (q.request, q.school_id, v_me, p_yes);
  PERFORM pupil_claim_log(CASE WHEN p_yes THEN 'pupil_signin.second_yes' ELSE 'pupil_signin.second_no' END, q.school_id, ARRAY[q.player_id, q.request]);
  IF p_yes THEN PERFORM pupil_signin_after_yes(q.player_id, NULL);
  ELSE
    -- A request goes back to the office as a new one; an account added by hand is his no longer.
    UPDATE pupil_claim SET state = 'with_office', player_id = NULL, known_how = NULL, known_by = NULL, known_at = NULL, decided_at = NULL, decided_by = NULL, in_person = false, request = gen_random_uuid()
     WHERE request = q.request AND state = 'recognised';
    IF NOT FOUND THEN
      PERFORM pupil_account_taken_back(q.user_id, q.player_id, q.school_id);
      UPDATE pupil_added SET settled_at = now(), settled_how = 'refused' WHERE id = q.request;
    END IF;
    PERFORM family_register_notice(q.school_id, 'A pupil''s own page was not confirmed',
      format('%s did not confirm that an account is %s''s own, today. It has not opened. Speak to them, and see him and his phone, before it is tried again.', actor_words(v_me), family_register_child_words(q.player_id)));
  END IF;
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- What is left, and of whom it is asked.
CREATE OR REPLACE FUNCTION pupil_claim_words_out(p_claim uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Recognised, no yes yet, and every parent who could answer has used the three tries: he needs new words, which the office gives.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c WHERE c.id = p_claim AND c.state = 'recognised' AND NOT pupil_claim_her_yes(c.id, NULL)
                    AND EXISTS (SELECT 1 FROM pupil_claim_go g WHERE g.request = c.request AND g.as_who = 'parent' AND g.what = 'words' GROUP BY g.person_id HAVING count(*) >= 3)
                    AND NOT EXISTS (SELECT 1 FROM unnest(player_leave_guardians(c.player_id)) u CROSS JOIN LATERAL ask_parents(u) a
                                     WHERE a.player_id = c.player_id AND a.agreed AND pupil_claim_tries(c.request, 'parent', u) > 0))
$$;

CREATE OR REPLACE FUNCTION pupil_claim_office_next(p_claim uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- What waits for the office, and is asked of it daily.
  SELECT EXISTS (SELECT 1 FROM pupil_claim c JOIN app_user u ON u.id = c.user_id AND u.active
                  WHERE c.id = p_claim AND (c.state = 'with_office' OR (c.state = 'recognised' AND NOT pupil_claim_held(c.user_id) AND NOT pupil_account_opened(c.user_id)
                    AND (NOT pupil_claim_school_said(c.id) OR (pupil_claim_yes_counts(c.id) AND NOT pupil_second_needed(c.request)) OR pupil_claim_words_out(c.id)))))
$$;

CREATE OR REPLACE FUNCTION pupil_claims_settle(p_school uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v uuid;
BEGIN
  -- One of two accounts has gone: the other, where both have said yes to it, opens now. One somebody else holds this
  -- moment is left: the office is asked for it.
  FOR v IN SELECT c.player_id FROM pupil_claim c WHERE c.school_id = p_school AND c.state = 'recognised' AND pupil_claim_school_next(c.id) ORDER BY c.player_id LOOP
    IF pg_try_advisory_xact_lock(hashtextextended('pupil_signin:' || v::text, 164)) THEN PERFORM pupil_signin_after_yes(v, NULL); END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION pupil_office_first(p_player uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The day somebody said "Not him" of an account in his name, until a parent says yes to another: the next goes to the office first.
  SELECT sa_date(max(n.given_at)) FROM pupil_signin_consent n
   WHERE n.player_id = p_player AND n.answer = 'no' AND n.how = 'not_him'
     AND NOT EXISTS (SELECT 1 FROM pupil_signin_consent y WHERE y.player_id = n.player_id AND y.answer = 'yes' AND y.request IS NOT NULL AND y.seq > n.seq)
$$;

CREATE OR REPLACE FUNCTION pupil_signins_asked(p_person uuid)
RETURNS TABLE (claim_id uuid, person_id uuid, player_id uuid, school_id uuid, armed timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The requests first, then their parents: what is dear to ask is asked of those few alone.
  WITH c AS MATERIALIZED (
    SELECT x.id, x.user_id, x.school_id, x.last_claim_at, x.state, CASE x.state WHEN 'recognised' THEN x.player_id ELSE x.match_id END AS boy
      FROM pupil_claim x WHERE (x.state = 'recognised' AND x.player_id IS NOT NULL) OR (x.state = 'with_office' AND x.match_id IS NOT NULL)),
  j AS MATERIALIZED (
    SELECT c.*, g.person_id FROM c JOIN ask_parents(p_person) g ON g.player_id = c.boy AND g.agreed AND g.person_id <> c.user_id
     WHERE p_person IS NULL OR g.person_id = p_person)
  SELECT j.id, j.person_id, j.boy, j.school_id, j.last_claim_at
    FROM j JOIN player p ON p.id = j.boy AND p.school_id = j.school_id JOIN app_user u ON u.id = j.user_id AND u.active
   WHERE lift_cuts_ok(j.school_id) AND NOT adult_by(j.boy, sa_today())
     AND (pupil_office_first(j.boy) IS NULL OR pupil_claim_school_said(j.id))
     AND NOT pupil_signin_child_account(j.person_id) AND NOT pupil_claim_held(j.user_id) AND NOT pupil_account_opened(j.user_id)
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = j.boy AND d.returned_on IS NULL AND d.left_on <= sa_today())
$$;

CREATE OR REPLACE FUNCTION pupil_signins_mine()
RETURNS TABLE (claim_id uuid, player_id uuid, player_name text, typed_name text, typed_year text, sent_on date, school_said boolean, school_how text, you_said boolean, tries integer, turned_away_on date,
               address text, added_by text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT a.claim_id, a.player_id, p.full_name, c.typed_name, c.typed_year, sa_date(c.last_claim_at), pupil_claim_school_said(c.id),
         CASE WHEN pupil_claim_school_said(c.id) THEN CASE WHEN c.in_person THEN 'in_person' ELSE c.known_how END END, pupil_claim_her_yes(c.id, app_user_id()),
         pupil_claim_tries(c.request, 'parent', app_user_id()), pupil_office_first(a.player_id), NULL::text, NULL::text
    FROM pupil_signins_asked(app_user_id()) a JOIN pupil_claim c ON c.id = a.claim_id JOIN player p ON p.id = a.player_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped()
  UNION ALL
  -- An account the school added by hand: which one, whole, and who added it. There are no words to ask for: the yes is to that address.
  SELECT w.id, w.player_id, p.full_name, NULL, NULL, sa_date(w.added_at), true, 'added', false, NULL, pupil_office_first(w.player_id), pupil_claim_address_whole(w.user_id), actor_words(w.added_by)
    FROM pupil_added_asked(app_user_id()) a JOIN pupil_added w ON w.id = a.added_id JOIN player p ON p.id = w.player_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped()
   ORDER BY 6, 1
$$;

CREATE OR REPLACE FUNCTION pupil_claim_family_yes(p_claim uuid, p_words text)
RETURNS TABLE (ok boolean, reason text, tries integer, is_open boolean, held text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); v_user uuid; v_boy uuid; c pupil_claim%ROWTYPE; l record; v_id uuid; v_held text; v_left integer;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::integer, false, NULL::text; RETURN; END IF;
  -- An account the school added by hand: her yes is to its address, and there are no words.
  IF EXISTS (SELECT 1 FROM pupil_added w WHERE w.id = p_claim) THEN RETURN QUERY SELECT * FROM pupil_added_family_yes(p_claim); RETURN; END IF;
  SELECT x.user_id, coalesce(x.player_id, x.match_id) INTO v_user, v_boy FROM pupil_claim x WHERE x.id = p_claim;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim FOR UPDATE;
  SELECT * INTO l FROM pupil_signin_my_link(v_boy);
  -- One answer for whatever is not hers to answer, a request that is not there among them.
  IF l.link_id IS NULL OR NOT EXISTS (SELECT 1 FROM pupil_signins_asked(v_me) a WHERE a.claim_id = p_claim AND a.player_id = v_boy) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::integer, false, NULL::text; RETURN;
  END IF;
  IF NOT l.agreed THEN RETURN QUERY SELECT false, 'terms_not_agreed'::text, NULL::integer, false, NULL::text; RETURN; END IF;
  IF (SELECT p.born IS NULL FROM player p WHERE p.id = v_boy) THEN RETURN QUERY SELECT false, 'no_date_of_birth'::text, NULL::integer, false, NULL::text; RETURN; END IF;
  IF NOT pupil_claim_her_yes(c.id, v_me) THEN
    v_left := pupil_claim_tries(c.request, 'parent', v_me);
    IF v_left = 0 THEN RETURN QUERY SELECT false, 'words_used_up'::text, 0, false, NULL::text; RETURN; END IF;
    IF NOT pupil_words_same(c.code_words, p_words) THEN
      PERFORM pupil_claim_went(c.id, 'parent', 'words');
      RETURN QUERY SELECT false, CASE WHEN v_left = 1 THEN 'words_used_up' ELSE 'words_wrong' END, v_left - 1, false, NULL::text; RETURN;
    END IF;
    INSERT INTO pupil_signin_consent (player_id, answer, how, given_by, given_by_name, link_id, terms_version, request)
    VALUES (v_boy, 'yes', 'guardian', v_me, (SELECT left(u.name, 200) FROM app_user u WHERE u.id = v_me), l.link_id, l.terms_version, c.request)
    RETURNING id INTO v_id;
    PERFORM pupil_claim_went(c.id, 'parent', 'yes');
    PERFORM pupil_claim_log('pupil_signin.yes', c.school_id, ARRAY[v_id]);
  END IF;
  IF c.state = 'recognised' THEN v_held := pupil_signin_after_yes(v_boy, l.terms_version); END IF;
  RETURN QUERY SELECT true, NULL::text, NULL::integer, pupil_account_opened(c.user_id), nullif(v_held, 'not_in_force');
END $$;

-- ── 5 · When his page opens ────────────────────────────────────────
CREATE OR REPLACE FUNCTION pupil_page_opened_told()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF adult_by(NEW.player_id, sa_today()) THEN RETURN NULL; END IF;
  -- Every parent linked to him who has agreed the terms, the one who said yes among them. Neither his name nor the whole address.
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
  SELECT NEW.school_id, NULL, 'school', 'system', 'medium', 'Your child''s own page has opened',
         'It opened today at ' || to_char(now() AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') || ' for the account ' || pupil_claim_address(NEW.user_id)
           || '. Ask him whether his page opened today. If it did not, open Family and tap "Not him": it shuts at once.',
         'news.read', false, 'system', NEW.id, g, NEW.player_id
    FROM unnest(player_leave_guardians(NEW.player_id)) g
   WHERE g <> NEW.user_id AND NOT person_is_pupil(g) AND EXISTS (SELECT 1 FROM ask_parents(g) a WHERE a.player_id = NEW.player_id AND a.agreed);
  IF TG_TABLE_NAME = 'pupil_added' THEN
    -- He is told as anybody who asked is (db/248): the page the school added for him was shut until now.
    PERFORM answer_notice_write(NEW.user_id, NEW.school_id, (SELECT r.id FROM role_request r WHERE r.person_id = NEW.user_id AND r.state = 'granted' AND r.role IN ('player', 'selfaccess') ORDER BY r.decided_at DESC, r.id LIMIT 1), 'pupil_open');
  ELSIF pupil_claim_rival(NEW.id, NEW.player_id, true) THEN
    PERFORM family_register_notice(NEW.school_id, 'Another account typed a pupil''s name',
      format('%s''s own page opened today for the account whose two words his parent and the school both gave. Another account has typed his name, with no matching birthday and not from your poster. Look at it under Pupil claims, and decline it if it is not a pupil of yours.', family_register_child_words(NEW.player_id)));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pupil_page_opened_told ON pupil_claim;
CREATE TRIGGER pupil_page_opened_told AFTER UPDATE OF state ON pupil_claim
  FOR EACH ROW WHEN (NEW.state = 'open' AND OLD.state <> 'open' AND NEW.player_id IS NOT NULL) EXECUTE FUNCTION pupil_page_opened_told();
DROP TRIGGER IF EXISTS pupil_page_opened_told ON pupil_added;
CREATE TRIGGER pupil_page_opened_told AFTER UPDATE OF settled_at ON pupil_added
  FOR EACH ROW WHEN (OLD.settled_at IS NULL AND NEW.settled_how IN ('parent', 'second')) EXECUTE FUNCTION pupil_page_opened_told();

CREATE OR REPLACE FUNCTION pupil_pages_opened(p_person uuid)
RETURNS TABLE (id uuid, user_id uuid, player_id uuid, school_id uuid, opened_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Her own child's page, opened in the last 30 days: by his request, or for an account the school added by hand.
  WITH a AS MATERIALIZED (SELECT DISTINCT x.player_id FROM ask_parents(p_person) x WHERE p_person IS NOT NULL AND x.agreed AND NOT adult_by(x.player_id, sa_today()))
  SELECT o.* FROM (
    SELECT w.id, w.user_id, w.player_id, w.school_id, w.settled_at AS opened_at FROM a JOIN pupil_added w ON w.player_id = a.player_id AND w.settled_how IN ('parent', 'second') AND pupil_added_his(w.id)
    UNION ALL
    SELECT c.id, c.user_id, c.player_id, c.school_id, c.opened_at FROM a JOIN pupil_claim c ON c.player_id = a.player_id AND c.state = 'open'
     WHERE NOT EXISTS (SELECT 1 FROM pupil_added w WHERE w.user_id = c.user_id AND w.player_id = c.player_id AND w.added_at > c.opened_at)) o
   WHERE sa_date(o.opened_at) > sa_today() - 30 AND o.user_id <> p_person AND lift_cuts_ok(o.school_id) AND pupil_signin_is_pupils(o.user_id) AND NOT pupil_signin_child_account(p_person)
$$;

CREATE OR REPLACE FUNCTION pupil_signins_opened()
RETURNS TABLE (claim_id uuid, player_id uuid, player_name text, address text, opened_on date, opened_time text, until date) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Which account it opened for, masked, and when.
  SELECT o.id, p.id, p.full_name, pupil_claim_address(o.user_id), sa_date(o.opened_at), to_char(o.opened_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI'), sa_date(o.opened_at) + 30
    FROM pupil_pages_opened(app_user_id()) o JOIN player p ON p.id = o.player_id
   WHERE NOT app_pad_scoped()
   ORDER BY o.opened_at DESC, o.id
$$;

CREATE OR REPLACE FUNCTION pupil_account_taken_back(p_user uuid, p_player uuid, p_school uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- As the office takes one back (db/169): his links to the boy on that account, then its pupil roles there.
  UPDATE assignment_subject g SET verification_state = 'revoked', valid_until = greatest(sa_today(), g.valid_from)
    FROM role_assignment a
   WHERE a.id = g.assignment_id AND a.person_id = p_user AND a.school_id = p_school AND g.relationship = 'self' AND g.player_id = p_player AND g.verification_state IN ('pending', 'verified');
  UPDATE role_assignment a SET active = false WHERE a.person_id = p_user AND a.school_id = p_school AND a.active AND a.role IN ('player', 'selfaccess');
  UPDATE app_user SET player_id = NULL WHERE id = p_user AND player_id = p_player;
END $$;

CREATE OR REPLACE FUNCTION pupil_claim_family_not_him(p_claim uuid)
RETURNS TABLE (ok boolean, reason text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); v_user uuid; v_boy uuid; v_school uuid; v_request uuid; v_since timestamptz; o record; v_id uuid; v_open boolean; v_who text; v_day text := to_char(sa_today(), 'FMDD FMMonth YYYY');
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  -- His request, or the account the school added for him.
  SELECT x.user_id, x.boy INTO v_user, v_boy FROM (SELECT c.user_id, coalesce(c.player_id, c.match_id) AS boy FROM pupil_claim c WHERE c.id = p_claim UNION ALL SELECT w.user_id, w.player_id FROM pupil_added w WHERE w.id = p_claim) x;
  IF v_boy IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || v_boy::text, 164)); END IF;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT x.school_id, x.request, x.since INTO v_school, v_request, v_since FROM (SELECT c.school_id, c.request, c.last_claim_at AS since FROM pupil_claim c WHERE c.id = p_claim UNION ALL SELECT w.school_id, w.id, w.added_at FROM pupil_added w WHERE w.id = p_claim) x;
  SELECT * INTO o FROM pupil_pages_opened(v_me) x WHERE x.id = p_claim;
  v_open := FOUND;
  -- One answer for whatever is not hers to answer, a request that is not there among them.
  IF NOT v_open AND NOT EXISTS (SELECT 1 FROM pupil_signins_asked(v_me) a WHERE a.claim_id = p_claim AND a.player_id = v_boy) AND NOT EXISTS (SELECT 1 FROM pupil_added_asked(v_me) a WHERE a.added_id = p_claim) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  v_who := coalesce((SELECT nullif(btrim(u.name), '') FROM app_user u WHERE u.id = v_me), 'A parent or guardian');
  -- She shut this same account's page inside 90 days, and it was opened again: a person at the school looks at this one, and nothing
  -- shuts. Another account, or this one turned away before it had opened, uses up nothing.
  IF EXISTS (SELECT 1 FROM pupil_signin_consent n WHERE n.player_id = v_boy AND n.answer = 'no' AND n.how = 'not_him' AND n.given_by = v_me AND n.shut_account = v_user AND n.given_at > now() - interval '90 days') THEN
    IF NOT EXISTS (SELECT 1 FROM pupil_claim_go g WHERE g.request = v_request AND g.person_id = v_me AND g.what = 'not_him') THEN
      INSERT INTO pupil_claim_go (request, school_id, person_id, as_who, what) VALUES (v_request, v_school, v_me, 'parent', 'not_him');
      PERFORM family_register_notice(v_school, 'A parent says again that an account is not his',
        format('%s says that the account %s for %s is not his, and shut the same account''s page within 90 days. Nothing was shut this time. Ring the family, see him and his phone, and take the account back if it is not his.',
               v_who, CASE WHEN v_open THEN 'open' ELSE 'waiting' END, family_register_child_words(v_boy)));
      PERFORM declined_claim_notice(v_school, 'A parent says again that an account is not his',
        v_who || ' said on ' || v_day || ' that an account is not their child''s, for the second time within 90 days. Nothing was shut, and the office has been asked to look. If anything about it concerns you, raise a concern.');
    END IF;
    RETURN QUERY SELECT true, 'office_asked'::text; RETURN;
  END IF;
  IF v_open OR EXISTS (SELECT 1 FROM pupil_added w WHERE w.id = p_claim) THEN PERFORM pupil_account_taken_back(v_user, v_boy, v_school); END IF;
  IF v_open THEN
    PERFORM family_register_notice(v_school, 'A pupil''s page was shut by his family',
      format('%s says the account that opened %s''s own page is not his. It was shut at once. Ring the family today, and see him and his phone before you let an account in for him again.', v_who, family_register_child_words(v_boy)));
    -- His other parents hear of it, and not who said it: the school can say.
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    SELECT v_school, NULL, 'school', 'system', 'medium', 'Your child''s own page was shut',
           'It was shut by a parent or guardian today, for the account ' || pupil_claim_address(v_user) || '. If you did not expect that, ring the school office: it knows, and is looking at it.', 'news.read', false, 'system', p_claim, g, v_boy
      FROM unnest(player_leave_guardians(v_boy)) g
     WHERE g NOT IN (v_user, v_me) AND NOT person_is_pupil(g) AND EXISTS (SELECT 1 FROM ask_parents(g) a WHERE a.player_id = v_boy AND a.agreed);
  END IF;
  -- Every yes to this request goes with it; one given before he asked still says only that she expects him.
  INSERT INTO pupil_signin_consent (player_id, answer, how, given_by, given_by_name, since, shut_account)
  VALUES (v_boy, 'no', 'not_him', v_me, left(v_who, 200), v_since, CASE WHEN v_open THEN v_user END)
  RETURNING id INTO v_id;
  UPDATE pupil_claim SET state = 'declined', decided_at = now(), decided_by = v_me WHERE id = p_claim;
  UPDATE pupil_added SET settled_at = coalesce(settled_at, now()), settled_how = 'not_him' WHERE id = p_claim;
  PERFORM pupil_claim_wait_put(v_user, 'not_him');
  PERFORM declined_claim_notice(v_school, CASE WHEN v_open THEN 'A pupil''s own page was shut by his family' ELSE 'A pupil account was turned away' END,
    'An account saying it belongs to a pupil at your school was found not to be his, and was ' || CASE WHEN v_open THEN 'shut' ELSE 'turned away' END || ' by ' || v_who || ', a parent or guardian, on ' || v_day
      || CASE WHEN v_open THEN '. His own page had opened to it on ' || to_char(sa_date(o.opened_at), 'FMDD FMMonth YYYY') ELSE '. Nothing had opened to it' END
      || '. The office can tell you which account it was. If anything about it concerns you, raise a concern.');
  PERFORM pupil_claim_log('pupil_claim.not_him', v_school, ARRAY[p_claim, v_id]);
  PERFORM pupil_claims_settle(v_school);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- ── 6 · The school's yes ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION pupil_claims_for_coach(p_invite uuid)
RETURNS TABLE (claim_id uuid, typed_name text, typed_year text, sent_at timestamptz, tries integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Who came through the side's poster on its day. The side's own link is the parents' and the office's.
  SELECT c.id, c.typed_name, c.typed_year, c.last_claim_at, pupil_claim_tries(c.request, 'coach', app_user_id())
    FROM team_invite i JOIN pupil_claim c ON c.invite_id = i.id AND c.state = 'with_office' AND c.coach_said_at IS NULL
   WHERE i.id = p_invite AND i.purpose = 'poster' AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND team_invite_coach_of(app_user_id(), i.school_id, i.team_code) AND team_invite_answers(i.id)
   ORDER BY c.last_claim_at, c.id
$$;

CREATE OR REPLACE FUNCTION pupil_claim_coach_confirm(p_claim uuid, p_player uuid, p_words text DEFAULT NULL)
RETURNS TABLE (ok boolean, reason text, tries integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); v_user uuid; c pupil_claim%ROWTYPE; i team_invite%ROWTYPE; p player%ROWTYPE; v_left integer;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::integer; RETURN; END IF;
  IF p_player IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || p_player::text, 164)); END IF;
  SELECT x.user_id INTO v_user FROM pupil_claim x WHERE x.id = p_claim;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim FOR UPDATE;
  SELECT * INTO i FROM team_invite x WHERE x.id = c.invite_id;
  IF app_pad_scoped() OR c.id IS NULL OR i.id IS NULL OR i.purpose <> 'poster' OR i.school_id <> c.school_id
     OR NOT coalesce(team_invite_coach_of(v_me, i.school_id, i.team_code), false) OR NOT coalesce(team_invite_answers(i.id), false)
     OR NOT app_can('team.invite', i.school_id, i.team_code, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::integer; RETURN;
  END IF;
  IF c.state <> 'with_office' THEN RETURN QUERY SELECT false, 'already_answered'::text, NULL::integer; RETURN; END IF;
  SELECT * INTO p FROM player x WHERE x.id = p_player;
  IF p.id IS NULL OR p.school_id <> i.school_id OR p.team_code IS DISTINCT FROM i.team_code THEN
    RETURN QUERY SELECT false, 'not_on_side'::text, NULL::integer; RETURN;
  END IF;
  IF c.coach_said_at IS NOT NULL THEN RETURN QUERY SELECT false, 'office_answers'::text, NULL::integer; RETURN; END IF;
  -- What his phone says, first: three tries, then the office.
  IF NOT pupil_words_same(c.code_words, p_words) THEN
    v_left := pupil_claim_tries(c.request, 'coach', v_me) - 1;
    PERFORM pupil_claim_went(c.id, 'coach', 'words');
    IF v_left > 0 THEN RETURN QUERY SELECT false, 'words_wrong'::text, v_left; RETURN; END IF;
    UPDATE pupil_claim SET coach_said_at = now() WHERE id = c.id;
    RETURN QUERY SELECT false, 'office_answers'::text, NULL::integer; RETURN;
  END IF;
  -- Then one go at who he is, whatever it finds: a second is the office's.
  UPDATE pupil_claim SET coach_said_at = now() WHERE id = c.id;
  -- One answer for every reason: no date typed, a date or a name that differs, two of a
  -- name, an account already, another account waiting, one turned away before, his own child, eighteen.
  IF c.match_id IS DISTINCT FROM p.id OR p.born IS NULL
     OR pupil_claim_one_record(c.school_id, c.typed_name, p.born) IS DISTINCT FROM p.id
     OR family_child_has_account(p.id, c.user_id) OR pupil_account_opened(c.user_id) OR pupil_claim_held(c.user_id)
     OR pupil_claim_rival(c.id, p.id, false) OR pupil_office_first(p.id) IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = c.user_id AND u.active)
     OR family_link_live(p.id, v_me) OR player_born_own_child(p.id)
     OR majority_on(p.born) <= sa_today() THEN
    PERFORM pupil_claim_went(c.id, 'coach', 'record');
    RETURN QUERY SELECT false, 'office_answers'::text, NULL::integer; RETURN;
  END IF;
  PERFORM pupil_claim_went(c.id, 'coach', 'yes');
  UPDATE pupil_claim
     SET state = 'recognised', player_id = p.id, known_how = 'coach', known_by = v_me, known_at = now(), decided_at = now(), decided_by = v_me
   WHERE id = c.id;
  PERFORM pupil_claim_log('pupil_claim.recognised', c.school_id, ARRAY[c.id]);
  PERFORM family_register_notice(c.school_id, 'Recognised by a coach',
    format('%s, the %s coach, confirmed today that an account is %s''s own. The name and the date of birth typed match your list, and he gave the two words on the boy''s phone. Nothing about him opens until a parent or guardian says yes. If this is wrong, take it off his record under Pupil claims.',
           coalesce((SELECT u.name FROM app_user u WHERE u.id = v_me), 'The coach'), i.team_code, family_register_child_words(p.id)));
  PERFORM pupil_signin_after_yes(p.id, NULL);
  RETURN QUERY SELECT true, NULL::text, NULL::integer;
END $$;

CREATE OR REPLACE FUNCTION pupil_claim_new_words(p_claim uuid)
RETURNS TABLE (ok boolean, reason text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE c pupil_claim%ROWTYPE; v_user uuid;
BEGIN
  IF app_user_id() IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  SELECT x.user_id INTO v_user FROM pupil_claim x WHERE x.id = p_claim;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim FOR UPDATE;
  IF NOT FOUND OR NOT pupil_claim_office(c.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  IF c.state NOT IN ('with_office', 'recognised') OR pupil_account_opened(c.user_id) THEN RETURN QUERY SELECT false, 'already_answered'::text; RETURN; END IF;
  IF pupil_claim_tries(c.request, 'office', app_user_id()) = 0 THEN RETURN QUERY SELECT false, 'words_used_up'::text; RETURN; END IF;
  -- A new request: his parents are asked again, with three tries each.
  UPDATE pupil_claim SET request = gen_random_uuid() WHERE id = c.id;
  PERFORM pupil_claim_log('pupil_claim.new_words', c.school_id, ARRAY[c.id]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- db/168's door, whole: the office gives his two words, or says that he is there with it.
DO $was$
BEGIN
  IF to_regprocedure('pupil_claim_recognise(uuid,uuid)') IS NOT NULL AND (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('pupil_claim_recognise(uuid,uuid)')) <> 'ff93a618c1d227fa0f7fe2633b14e166' THEN
    RAISE EXCEPTION 'db/252: pupil_claim_recognise is not the body this file was written against';
  END IF;
END $was$;
DROP FUNCTION IF EXISTS pupil_claim_recognise(uuid, uuid);
CREATE OR REPLACE FUNCTION pupil_claim_recognise(p_claim uuid, p_player uuid, p_words text DEFAULT NULL, p_in_person boolean DEFAULT false)
RETURNS TABLE (ok boolean, reason text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE c pupil_claim%ROWTYPE; v_born date; v_school uuid; v_user uuid;
BEGIN
  IF app_user_id() IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  -- The boy's lock, then the claim's, as a yes takes them.
  IF p_player IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_signin:' || p_player::text, 164)); END IF;
  -- The claim's own lock first, as the clear takes it (re-review N2).
  SELECT x.user_id INTO v_user FROM pupil_claim x WHERE x.id = p_claim;
  IF v_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || v_user::text, 163)); END IF;
  SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim FOR UPDATE;
  IF NOT FOUND OR NOT pupil_claim_office(c.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  -- One whose yes from the school no longer stands is the office's again.
  IF pupil_claim_back(c.id) THEN SELECT * INTO c FROM pupil_claim x WHERE x.id = p_claim; END IF;
  IF c.state <> 'with_office' OR pupil_account_opened(c.user_id) THEN
    RETURN QUERY SELECT false, 'already_answered'::text; RETURN;
  END IF;
  SELECT p.school_id, p.born INTO v_school, v_born FROM player p WHERE p.id = p_player;
  IF v_school IS DISTINCT FROM c.school_id THEN
    RETURN QUERY SELECT false, 'player_not_at_that_school'::text; RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM app_user u WHERE u.player_id = p_player AND u.active)
     OR EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
                 WHERE g.player_id = p_player AND g.relationship = 'self' AND a.active
                   AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
     OR EXISTS (SELECT 1 FROM pupil_claim o WHERE o.player_id = p_player AND o.state IN ('recognised', 'open') AND o.id <> c.id) THEN
    RETURN QUERY SELECT false, 'player_has_an_account'::text; RETURN;
  END IF;
  IF v_born IS NOT NULL AND majority_on(v_born) <= sa_today() THEN
    RETURN QUERY SELECT false, 'player_is_an_adult'::text; RETURN;
  END IF;
  -- Three wrong goes at his words end that person's part in this request, "He is here with me" among it.
  IF pupil_claim_tries(c.request, 'office', app_user_id()) = 0 THEN RETURN QUERY SELECT false, 'words_used_up'::text; RETURN; END IF;
  IF NOT coalesce(p_in_person, false) THEN
    IF NOT pupil_words_same(c.code_words, p_words) THEN
      IF btrim(coalesce(p_words, '')) = '' THEN RETURN QUERY SELECT false, 'words_required'::text; RETURN; END IF;
      PERFORM pupil_claim_went(c.id, 'office', 'words');
      RETURN QUERY SELECT false, CASE WHEN pupil_claim_tries(c.request, 'office', app_user_id()) = 0 THEN 'words_used_up' ELSE 'words_wrong' END; RETURN;
    END IF;
  END IF;
  PERFORM pupil_claim_went(c.id, 'office', 'yes');
  UPDATE pupil_claim
     SET state = 'recognised', player_id = p_player, known_how = 'office', known_by = app_user_id(), known_at = now(),
         decided_at = now(), decided_by = app_user_id(), in_person = coalesce(p_in_person, false)
   WHERE id = c.id;
  PERFORM pupil_claim_log(CASE WHEN p_in_person THEN 'pupil_claim.recognised_in_person' ELSE 'pupil_claim.recognised' END, c.school_id, ARRAY[c.id]);
  PERFORM pupil_signin_after_yes(p_player, NULL);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- ── 7 · A second person for a parent who works here ────────────────
CREATE OR REPLACE FUNCTION guardian_needs_second(p_person uuid, p_player uuid, p_by uuid, p_day date, p_assignment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- He holds, or held this season, a staff or volunteer role at the boy's school, and the school's own list did not have his
  -- address beside the boy: put there by somebody else than whoever makes the link (p_by), on a day before it (p_day). One he made
  -- himself, by claiming it from the list, has only the list's one person behind it, and waits.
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
                          AND (r.granted_assignment = p_assignment
                            OR (r.redacted_at IS NULL AND r.email IN (SELECT lower(btrim(u.email)) FROM app_user u WHERE u.id = p_person
                                          UNION SELECT lower(x.email_at_link) FROM auth_identity x WHERE x.user_id = p_person AND x.provider = 'google.com' AND x.revoked_at IS NULL)))))
$$;

CREATE OR REPLACE FUNCTION guardian_link_needs_second(p_link uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The same of a link that is there: until a second person, or the officer who suspended him, has said that it stands. A link his
  -- own claim made from the list was made by nobody's hand.
  SELECT EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian'
                  WHERE g.id = p_link AND guardian_needs_second(a.person_id, g.player_id, CASE WHEN family_register_made(a.id, g.player_id) THEN a.person_id ELSE coalesce(g.created_by, a.created_by, a.person_id) END,
                                                                sa_date(g.created_at), a.id)
                    AND coalesce((SELECT w.what FROM guardian_link_word w WHERE w.link_id = g.id ORDER BY w.at DESC, w.id DESC LIMIT 1), 'none') NOT IN ('second', 'stand'))
$$;

CREATE OR REPLACE FUNCTION guardian_link_waits_again()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Whichever comes second, the role or the link, the pair waits, a role for one match among them. Once somebody has said that
  -- the link stands, no later role asks again. The server itself makes nobody wait.
  IF app_user_id() IS NULL OR NEW.person_id IS NULL THEN RETURN NULL; END IF;
  UPDATE assignment_subject g SET verification_state = 'pending'
    FROM role_assignment a, player p
   WHERE a.id = g.assignment_id AND a.person_id = NEW.person_id AND a.role = 'guardian' AND a.active AND p.id = g.player_id AND p.school_id = NEW.school_id
     AND g.verification_state = 'verified' AND (g.valid_until IS NULL OR g.valid_until > sa_today()) AND guardian_link_needs_second(g.id);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS guardian_link_waits_again ON role_assignment;
CREATE TRIGGER guardian_link_waits_again AFTER INSERT OR UPDATE OF active, role, person_id, school_id ON role_assignment
  FOR EACH ROW WHEN (NEW.active AND NEW.school_id IS NOT NULL AND NEW.role NOT IN ('guardian', 'player', 'selfaccess', 'spectator', 'enquiry'))
  EXECUTE FUNCTION guardian_link_waits_again();
DROP TRIGGER IF EXISTS guardian_link_waits_again ON school_official;
CREATE TRIGGER guardian_link_waits_again AFTER INSERT OR UPDATE OF person_id, retired_at ON school_official
  FOR EACH ROW WHEN (NEW.person_id IS NOT NULL AND NEW.retired_at IS NULL) EXECUTE FUNCTION guardian_link_waits_again();
DROP TRIGGER IF EXISTS guardian_link_waits_again ON match_first_aider;
CREATE TRIGGER guardian_link_waits_again AFTER INSERT OR UPDATE OF person_id ON match_first_aider
  FOR EACH ROW WHEN (NEW.person_id IS NOT NULL) EXECUTE FUNCTION guardian_link_waits_again();

CREATE OR REPLACE FUNCTION guardian_link_seconds(p_link uuid)
RETURNS TABLE (person_id uuid, role text) LANGUAGE sql STABLE ROWS 2 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Who confirms it: the safeguarding officer; the principal where there is none, or she made it. Never whoever made it, the
  -- adult himself, or family of the boy. With neither, the owner is asked to name one, and confirms nothing.
  SELECT f.person_id, f.role
    FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian' AND a.active JOIN player p ON p.id = g.player_id
   CROSS JOIN LATERAL ask_first(p.school_id, ARRAY['dso', 'principal'], ARRAY[coalesce(g.created_by, a.created_by), a.person_id]
     || ARRAY(SELECT DISTINCT x.person_id FROM role_assignment x WHERE x.school_id = p.school_id AND x.role IN ('dso', 'principal') AND x.active AND guardian_link_family_ever(g.player_id, x.person_id))) f
   WHERE g.id = p_link AND g.verification_state = 'pending' AND (g.valid_until IS NULL OR g.valid_until > sa_today()) AND guardian_link_needs_second(g.id)
     -- One he is suspended from is with the officer who suspended him.
     AND NOT safeguarding_stops(a.person_id, p.school_id, NULL)
$$;

CREATE OR REPLACE FUNCTION guardian_link_waits(p_assignment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian'
                  WHERE a.id = p_assignment AND g.verification_state = 'pending' AND guardian_link_needs_second(g.id))
$$;

CREATE OR REPLACE FUNCTION guardian_links_second()
RETURNS TABLE (link_id uuid, school_id uuid, school_name text, player_name text, team_code text, parent_name text, address text, works_as text[], made_by text, made_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- What waits for the caller to confirm.
  SELECT g.id, s.id, s.name, player_name_apart(p.id), p.team_code, u.name, pupil_claim_address(u.id),
         ARRAY(SELECT DISTINCT role_words(x.role) FROM role_assignment x WHERE x.person_id = u.id AND x.school_id = p.school_id AND x.role NOT IN ('guardian', 'player', 'selfaccess', 'spectator', 'enquiry') ORDER BY 1),
         actor_words(coalesce(g.created_by, a.created_by)), sa_date(g.created_at)
    FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian' AND a.active
    JOIN player p ON p.id = g.player_id JOIN school s ON s.id = p.school_id JOIN app_user u ON u.id = a.person_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND g.verification_state = 'pending' AND coalesce(guardian_links_signer(p.school_id), false)
     AND EXISTS (SELECT 1 FROM guardian_link_seconds(g.id) q WHERE q.person_id = app_user_id() AND q.role IN ('dso', 'principal'))
   ORDER BY g.created_at, g.id
$$;

CREATE OR REPLACE FUNCTION guardian_link_second_say(p_link uuid, p_yes boolean)
RETURNS TABLE (ok boolean, reason text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); g assignment_subject%ROWTYPE; v_who uuid; v_school uuid;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  SELECT * INTO g FROM assignment_subject x WHERE x.id = p_link FOR UPDATE;
  IF p_yes IS NULL OR NOT FOUND OR NOT coalesce(guardian_links_signer(player_school(g.player_id)), false) OR NOT EXISTS (SELECT 1 FROM guardian_link_seconds(p_link) q WHERE q.person_id = v_me AND q.role IN ('dso', 'principal')) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  SELECT a.person_id INTO v_who FROM role_assignment a WHERE a.id = g.assignment_id;
  v_school := player_school(g.player_id);
  IF p_yes THEN
    IF safeguarding_stops(v_who, v_school, NULL) THEN RETURN QUERY SELECT false, stop_said(v_school, 'not_permitted'); RETURN; END IF;
    INSERT INTO guardian_link_word (link_id, school_id, person_id, what) VALUES (g.id, v_school, v_me, 'second');
    UPDATE assignment_subject SET verification_state = 'verified', verified_by = v_me, verified_at = now(), verified_note = 'Confirmed by a second person' WHERE id = g.id;
  ELSE
    UPDATE assignment_subject SET verification_state = 'rejected', valid_until = greatest(sa_today(), valid_from) WHERE id = g.id;
    UPDATE role_assignment a SET active = false, valid_until = sa_today() WHERE a.id = g.assignment_id AND a.active
       AND NOT EXISTS (SELECT 1 FROM assignment_subject o WHERE o.assignment_id = a.id AND o.verification_state IN ('pending', 'verified') AND (o.valid_until IS NULL OR o.valid_until > sa_today()));
    PERFORM family_register_notice(v_school, 'A parent link was not confirmed',
      format('%s was not confirmed as a parent or guardian of %s today, by %s. The link is not made. Speak to them before it is made again.',
             coalesce((SELECT u.name FROM app_user u WHERE u.id = v_who), 'An account'), family_register_child_words(g.player_id), actor_words(v_me)));
  END IF;
  PERFORM pupil_claim_log(CASE WHEN p_yes THEN 'guardian_link.second_yes' ELSE 'guardian_link.second_no' END, v_school, ARRAY[g.player_id, g.id]);
  -- He is told that the school has answered, in the words any parent reads.
  PERFORM school_answered_notice_write(v_who, v_school, g.id);
  RETURN QUERY SELECT true, NULL::text;
END $$;

CREATE OR REPLACE FUNCTION guardian_links_by_hand(p_person uuid, p_school uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The parent links he holds at the school that a person made, for the officer who suspended him, and what she said of each. She
  -- reads the school's boys by name already.
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', player_name_apart(p.id), 'side', p.team_code, 'since', sa_date(coalesce(g.verified_at, g.created_at)),
                            'by', actor_words(coalesce(g.created_by, a.created_by, g.verified_by)), 'yours', coalesce(g.created_by, a.created_by) = app_user_id(), 'waits', g.verification_state = 'pending',
                            'said', w.what, 'saidBy', CASE WHEN w.id IS NOT NULL THEN actor_words(w.person_id) END, 'saidOn', sa_date(w.at)) ORDER BY p.full_name, g.id), '[]')
    FROM role_assignment a JOIN assignment_subject g ON g.assignment_id = a.id JOIN player p ON p.id = g.player_id AND p.school_id = p_school
    LEFT JOIN LATERAL (SELECT x.* FROM guardian_link_word x WHERE x.link_id = g.id AND x.what IN ('pause', 'stand') ORDER BY x.at DESC, x.id DESC LIMIT 1) w ON true
   WHERE a.person_id = p_person AND a.role = 'guardian' AND a.active AND g.verification_state IN ('pending', 'verified') AND (g.valid_until IS NULL OR g.valid_until > sa_today())
     AND NOT family_register_made(a.id, g.player_id)
$$;

CREATE OR REPLACE FUNCTION stop_links(p_stop uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The same list beside a suspension on her own page, for whoever may lift it.
  SELECT CASE WHEN coalesce(stop_may_lift(z.id), false) THEN guardian_links_by_hand(z.person_id, z.school_id) ELSE '[]'::jsonb END FROM safeguarding_suspension z WHERE z.id = p_stop AND z.lifted_at IS NULL
$$;

CREATE OR REPLACE FUNCTION guardian_link_officer_say(p_link uuid, p_stands boolean)
RETURNS TABLE (ok boolean, reason text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_me uuid := app_user_id(); g assignment_subject%ROWTYPE; v_who uuid; v_school uuid; v_by uuid; v_at timestamptz := clock_timestamp();
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  SELECT * INTO g FROM assignment_subject x WHERE x.id = p_link FOR UPDATE;
  SELECT a.person_id, a.created_by INTO v_who, v_by FROM role_assignment a WHERE a.id = g.assignment_id AND a.role = 'guardian' AND a.active;
  v_school := player_school(g.player_id);
  -- Whoever may lift his suspension, while it stands, and only a link somebody made by hand.
  IF p_stands IS NULL OR v_who IS NULL OR g.verification_state NOT IN ('pending', 'verified') OR (g.valid_until IS NOT NULL AND g.valid_until <= sa_today()) OR family_register_made(g.assignment_id, g.player_id)
     OR NOT EXISTS (SELECT 1 FROM safeguarding_suspension z WHERE z.person_id = v_who AND z.school_id = v_school AND z.lifted_at IS NULL AND stop_may_lift(z.id)) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  -- One she made herself stands on somebody else's word.
  IF p_stands AND coalesce(g.created_by, v_by) = v_me THEN RETURN QUERY SELECT false, 'guardian_link_yours'::text; RETURN; END IF;
  INSERT INTO guardian_link_word (link_id, school_id, person_id, what, at) VALUES (g.id, v_school, v_me, CASE WHEN p_stands THEN 'stand' ELSE 'pause' END, v_at);
  IF p_stands AND g.verification_state = 'pending' THEN
    UPDATE assignment_subject SET verification_state = 'verified', verified_by = v_me, verified_at = now(), verified_note = 'The safeguarding officer let it stand' WHERE id = g.id;
  ELSIF NOT p_stands AND g.verification_state = 'verified' THEN
    UPDATE assignment_subject SET verification_state = 'pending' WHERE id = g.id;
  END IF;
  PERFORM pupil_claim_log(CASE WHEN p_stands THEN 'guardian_link.officer_stands' ELSE 'guardian_link.officer_paused' END, v_school, ARRAY[g.player_id, g.id]);
  RETURN QUERY SELECT true, NULL::text;
END $$;

-- ── 8 · What SCRBRD asks ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION ask_signin_him()
RETURNS SETOF ask_row LANGUAGE sql STABLE ROWS 20 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT 'signin_him', a.claim_id, a.person_id, a.school_id, a.player_id, a.armed, NULL::date, 'parent', NULL::integer
    FROM pupil_signins_asked(NULL) a JOIN school s ON s.id = a.school_id AND s.archived_at IS NULL JOIN pupil_claim c ON c.id = a.claim_id
   WHERE NOT pupil_claim_her_yes(a.claim_id, a.person_id) AND pupil_claim_tries(c.request, 'parent', a.person_id) > 0
  UNION ALL
  SELECT 'signin_him', w.id, a.person_id, w.school_id, w.player_id, w.added_at, NULL::date, 'parent', NULL::integer
    FROM pupil_added_asked(NULL) a JOIN pupil_added w ON w.id = a.added_id JOIN school s ON s.id = w.school_id AND s.archived_at IS NULL
$$;

CREATE OR REPLACE FUNCTION ask_page_second(p_me uuid)
RETURNS SETOF ask_row LANGUAGE sql STABLE ROWS 5 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT 'page_second', q.request, f.person_id, q.school_id, NULL::uuid, q.asked_at, NULL::date, f.role, NULL::integer
    FROM pupil_seconds_wait(NULL) q JOIN school s ON s.id = q.school_id AND s.archived_at IS NULL
   CROSS JOIN LATERAL ask_first(q.school_id, ARRAY['principal', 'dso', 'schooladmin'], q.not_these) f
   WHERE p_me IS NULL OR q.school_id IN (SELECT ask_schools(p_me))
$$;

CREATE OR REPLACE FUNCTION ask_link_second(p_me uuid)
RETURNS SETOF ask_row LANGUAGE sql STABLE ROWS 5 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT 'link_second', g.id, q.person_id, p.school_id, NULL::uuid, g.created_at, NULL::date, q.role, NULL::integer
    FROM assignment_subject g JOIN player p ON p.id = g.player_id JOIN school s ON s.id = p.school_id AND s.archived_at IS NULL
   CROSS JOIN LATERAL guardian_link_seconds(g.id) q
   WHERE g.verification_state = 'pending' AND (p_me IS NULL OR p.school_id IN (SELECT ask_schools(p_me)))
$$;

CREATE OR REPLACE FUNCTION ask_add_school()
RETURNS SETOF ask_row LANGUAGE sql STABLE ROWS 5 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- The platform's owner, and never whoever asked. It has no school yet.
  SELECT 'add_school', q.id, f.person_id, NULL::uuid, NULL::uuid, q.requested_at, NULL::date, 'owner', NULL::integer
    FROM school_add_request q CROSS JOIN LATERAL ask_first(NULL, '{}', ARRAY[q.person_id]) f
   WHERE q.state = 'open' AND q.requested_at > now() - interval '180 days'
$$;

-- ── 9 · Existing bodies, each by its own exact text ───────────────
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
    ('pupil_claim_send(uuid,text,text,date)', 'b562ebde580002fc7efb345117ef5d85',
     $a$  IF request_cooldown_open(v_me) THEN$a$,
     $b$  -- db/252: answered already, before anything else is; and for seven days after a family said "Not him", in the same words.
  IF pupil_claim_waits(v_me, 'not_him') OR EXISTS (SELECT 1 FROM pupil_claim x WHERE x.user_id = v_me AND x.state = 'declined') THEN RETURN QUERY SELECT false, 'already_answered'::text; RETURN; END IF;
  IF request_cooldown_open(v_me) THEN$b$),
    ('pupil_claim_send(uuid,text,text,date)', NULL,
     $a$  SELECT * INTO c FROM pupil_claim x WHERE x.user_id = v_me FOR UPDATE;
$a$,
     $b$  v_year := pupil_year(v_year);   -- db/252: one of a list, or none
  SELECT * INTO c FROM pupil_claim x WHERE x.user_id = v_me FOR UPDATE;
  IF (c.id IS NULL OR c.state = 'with_office') AND pupil_claim_waits(v_me, 'sent') THEN RETURN QUERY SELECT false, 'sent_too_often'::text; RETURN; END IF;
$b$),
    ('pupil_claim_send(uuid,text,text,date)', NULL,
     $a$    UPDATE pupil_claim SET school_id = p_school, typed_name = v_name, typed_year = v_year, last_claim_at = now()
$a$,
     $b$    -- db/252: a new request, with two words of its own; how he came is said again.
    UPDATE pupil_claim SET school_id = p_school, typed_name = v_name, typed_year = v_year, last_claim_at = now(), request = gen_random_uuid(), coach_said_at = NULL, invite_id = NULL
$b$),
    ('pupil_claim_send(uuid,text,text,date)', NULL,
     $a$  PERFORM family_register_claim_pupil(v_me, p_school, p_born);
$a$,
     $b$  PERFORM family_register_claim_pupil(v_me, p_school, p_born);
  PERFORM pupil_claim_wait_put(v_me, 'sent');
  -- db/252: which one record the name and the date both match, kept; the date is not.
  UPDATE pupil_claim SET match_id = pupil_claim_one_record(p_school, v_name, p_born) WHERE user_id = v_me;
$b$),
    ('pupil_claim_decline(uuid)', '697dd60b797cc800645e7af3cfb3d431',
     $a$  PERFORM pupil_claim_log('pupil_claim.declined', c.school_id, ARRAY[c.id]);
$a$,
     $b$  PERFORM pupil_claim_log('pupil_claim.declined', c.school_id, ARRAY[c.id]);
  PERFORM pupil_claims_settle(c.school_id);   -- db/252: the other account waiting as the same boy, where both have said yes to it
$b$),
    ('pupil_claim_clear(uuid)', '67be20d25f9ddfb8d7207fa709fd0aff',
     $a$  RETURN cardinality(v_ids);$a$,
     $b$  IF cardinality(v_ids) > 0 THEN PERFORM pupil_claims_settle(p_school); END IF;   -- db/252
  RETURN cardinality(v_ids);$b$),
    ('pupil_signin_yes_stands(uuid)', 'b5d091e0a753dd1d5b8496b24f73c826',
     $a$  IF NOT FOUND THEN RETURN false; END IF;
$a$,
     $b$  IF NOT FOUND THEN RETURN false; END IF;
  -- db/252: a yes to one request, or to one account added by hand, stands while that does.
  IF y.request IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pupil_claim q WHERE q.request = y.request AND q.state <> 'declined') AND NOT coalesce(pupil_added_his(y.request), false) THEN RETURN false; END IF;
$b$),
    ('pupil_signin_office_set(uuid,boolean,text,date)', 'b0317a0a87695c3f56e58b035f88ec6c',
     $a$y.form_signed_on IS NOT DISTINCT FROM p_signed_on
                      AND pupil_signin_yes_stands(y.id)) THEN
      INSERT INTO pupil_signin_consent (player_id, answer, how, given_by, given_by_name, school_id, form_on_file, form_signed_by, form_signed_on)
      VALUES (p_player, 'yes', 'office', v_me, (SELECT left(u.name, 200) FROM app_user u WHERE u.id = v_me), v_school, true, v_by, p_signed_on)$a$,
     $b$y.form_signed_on IS NOT DISTINCT FROM p_signed_on
                      AND y.request IS NOT DISTINCT FROM pupil_form_for(p_player)
                      AND pupil_signin_yes_stands(y.id)) THEN
      -- db/252: with an account recognised as him, or added for him by hand, the form is recorded for that one.
      INSERT INTO pupil_signin_consent (player_id, answer, how, given_by, given_by_name, school_id, form_on_file, form_signed_by, form_signed_on, request)
      VALUES (p_player, 'yes', 'office', v_me, (SELECT left(u.name, 200) FROM app_user u WHERE u.id = v_me), v_school, true, v_by, p_signed_on,
              pupil_form_for(p_player))$b$),
    ('pupil_signin_after_yes(uuid,text)', '537028e3b7bfe15a1bae63be73c2edfc',
     $a$v_decider uuid;$a$,
     $b$v_decider uuid; w pupil_added%ROWTYPE; v_waits text;$b$),
    ('pupil_signin_after_yes(uuid,text)', NULL,
     $a$    RETURN NULL;
  END IF;
  UPDATE assignment_subject g
$a$,
     $b$    RETURN NULL;
  END IF;
  -- db/252: whoever recognised him, and whichever way this was reached. The school's yes stands; there is a yes to this
  -- request; and no other account waits as the same boy.
  SELECT * INTO c FROM pupil_claim x WHERE x.player_id = p_player AND x.state = 'recognised';
  IF FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || c.user_id::text, 163));
    IF pupil_claim_back(c.id) THEN RETURN 'recogniser_lapsed'; END IF;
    IF NOT pupil_claim_her_yes(c.id, NULL) THEN RETURN 'his_words'; END IF;
    IF pupil_claim_two_ask(c.id, p_player) THEN RETURN 'two_ask'; END IF;
    IF pupil_second_needed(c.request) THEN RETURN 'second_person'; END IF;
  END IF;
  -- One the school added by hand opens on a yes to it, given after it (pupil_added_waits()).
  SELECT * INTO w FROM pupil_added x WHERE x.player_id = p_player AND x.settled_at IS NULL AND pupil_added_his(x.id) ORDER BY x.added_at DESC, x.id LIMIT 1;
  IF FOUND THEN
    v_waits := pupil_added_waits(w.id);
    IF v_waits = 'office' AND coalesce(pupil_claim_office(w.school_id), false) AND NOT player_born_own_child(p_player) THEN v_waits := NULL;
    ELSIF v_waits IS NOT NULL THEN RETURN CASE v_waits WHEN 'second' THEN 'second_person' ELSE 'added_' || v_waits END; END IF;
    UPDATE pupil_added SET settled_at = now(), settled_how = CASE WHEN adult_by(p_player, sa_today()) THEN 'office'
        WHEN EXISTS (SELECT 1 FROM pupil_signin_consent y WHERE y.request = w.id AND y.answer = 'yes' AND y.how = 'guardian' AND pupil_signin_yes_stands(y.id)) THEN 'parent' ELSE 'second' END
     WHERE id = w.id;
  END IF;
  UPDATE assignment_subject g
$b$),
    ('pupil_signin_after_yes(uuid,text)', NULL,
     $a$  ELSIF pupil_claim_office(c.school_id) THEN
    RETURN 'own_child';$a$,
     $b$  -- db/252: his coach, who confirmed him, while he still coaches the side he is on.
  ELSIF c.known_how = 'coach' AND team_invite_coach_of(c.known_by, c.school_id, (SELECT p.team_code FROM player p WHERE p.id = p_player))
        AND NOT family_link_live(p_player, c.known_by) THEN
    v_decider := c.known_by;
  ELSIF pupil_claim_office(c.school_id) THEN
    RETURN 'own_child';$b$),
    ('pupil_signin_state(uuid)', 'db00902377c47615dac76c8ddf837a32',
     $a$c.state = 'recognised' AND u.active
                                                 AND$a$,
     $b$c.state = 'recognised' AND u.active AND pupil_claim_yes_counts(c.id)
                                                 AND$b$),
    ('pupil_claims(uuid)', '5804cbb765d8bc28ae6405b5926c57be',
     $a$                   AND pupil_signin_in_force(c.player_id) THEN 'yes_waits'
$a$,
     $b$                   AND pupil_claim_yes_counts(c.id) THEN CASE WHEN pupil_claim_two_ask(c.id, c.player_id) THEN 'two_ask' WHEN pupil_second_needed(c.request) THEN 'second_person' ELSE 'yes_waits' END
              -- db/252: the school's yes no longer stands, or his parent used her three tries at his two words.
              WHEN c.state = 'recognised' AND NOT pupil_claim_school_said(c.id) THEN 'with_office'
              WHEN c.state = 'recognised' AND NOT pupil_claim_held(c.user_id) AND pupil_claim_words_out(c.id) THEN 'words_out'
$b$),
    ('pupil_accounts_waiting(uuid)', 'd2f8da79f0b609b72cd6e81bef1d176d',
     $a$       AND pupil_signin_in_force(c.player_id)) END$a$,
     $b$       AND pupil_claim_yes_counts(c.id) AND NOT pupil_second_needed(c.request)) END$b$),
    ('pupil_claim_answer_told()', '6f651c456699c7ef03eead0fcdd33ce4',
     $a$pupil_signin_in_force(NEW.player_id)$a$,
     $b$pupil_claim_her_yes(NEW.id, NULL)$b$),
    ('team_invite_tag_claim(text)', 'e031d204295e980358fcf9ef839c5f8f',
     $a$ AND x.invite_id IS NULL
$a$,
     $b$ AND (x.invite_id IS NULL OR (i.purpose = 'poster' AND NOT EXISTS (SELECT 1 FROM team_invite o WHERE o.id = x.invite_id AND o.purpose = 'poster')))
$b$),
    ('decide_role_request(uuid,boolean,text,uuid,text)', '5725ccde83dc2964770915e940ded903',
     $a$  -- db/92: the grant half is$a$,
     $b$  -- db/252: an account whose request to be a pupil waits is answered there, with his two words, and never made his by a role.
  IF r.role IN ('player', 'selfaccess') AND EXISTS (SELECT 1 FROM pupil_claim q WHERE q.user_id = r.person_id AND q.state IN ('with_office', 'recognised'))
     AND NOT coalesce(adult_by(coalesce(p_player, r.player_id), sa_today()), false) THEN
    RETURN QUERY SELECT false, 'answer_his_request', NULL::uuid; RETURN;
  END IF;
  -- db/92: the grant half is$b$),
    ('decide_role_request(uuid,boolean,text,uuid,text)', NULL,
     $a$  RETURN QUERY SELECT * FROM role_request_grant_as(p_request, app_user_id(), p_note, p_player, p_team);$a$,
     $b$  RETURN QUERY SELECT x.ok, CASE WHEN x.ok AND guardian_link_waits(x.assignment_id) THEN 'second_person' ELSE x.reason END, x.assignment_id
    FROM role_request_grant_as(p_request, app_user_id(), p_note, p_player, p_team) x;$b$),
    ('role_request_grant_as(uuid,uuid,text,uuid,text)', '9a96b4ce0356a7d7d9b5899dd0f3ff2b',
     $a$ELSE 'enquiry' END, 'verified', p_decider, now(), 'pending', p_decider,$a$,
     $b$ELSE 'enquiry' END,
            -- db/252: one who works at the school waits for a second person.
            CASE WHEN r.role = 'guardian' AND guardian_needs_second(r.person_id, v_player, coalesce(app_user_id(), p_decider), sa_today(), NULL) THEN 'pending' ELSE 'verified' END,
            CASE WHEN NOT (r.role = 'guardian' AND guardian_needs_second(r.person_id, v_player, coalesce(app_user_id(), p_decider), sa_today(), NULL)) THEN p_decider END,
            CASE WHEN NOT (r.role = 'guardian' AND guardian_needs_second(r.person_id, v_player, coalesce(app_user_id(), p_decider), sa_today(), NULL)) THEN now() END, 'pending', p_decider,$b$),
    ('enrol_person(text,text,text,uuid,text,uuid,text)', '4237296011d96db67445de3e7c7fa09a',
     $a$  RETURN QUERY SELECT true, NULL::text, v_user, v_asg;$a$,
     $b$  RETURN QUERY SELECT true, CASE WHEN guardian_link_waits(v_asg) THEN 'second_person' END, v_user, v_asg;   -- db/252$b$),
    ('guardian_link_verify(uuid,uuid,text,text)', '3c3a09c43c0956ccc0e04219448cecf3',
     $a$  UPDATE assignment_subject g
     SET verification_state = 'verified',$a$,
     $b$  -- db/252: one who works at the school is confirmed by the safeguarding officer, or the principal where there is none.
  -- One he is suspended from is with the officer who suspended him.
  IF safeguarding_stops(p_guardian, v_school, NULL) OR EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.person_id = p_guardian AND a.role = 'guardian'
        WHERE g.player_id = p_player AND g.verification_state = 'pending' AND guardian_link_needs_second(g.id)
          AND NOT EXISTS (SELECT 1 FROM guardian_link_seconds(g.id) q WHERE q.person_id = app_user_id() AND q.role IN ('dso', 'principal'))) THEN
    RETURN QUERY SELECT false, 'second_person_needed'; RETURN;
  END IF;

  INSERT INTO guardian_link_word (link_id, school_id, person_id, what)
  SELECT g.id, v_school, app_user_id(), 'second' FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.person_id = p_guardian AND a.role = 'guardian'
   WHERE g.player_id = p_player AND g.verification_state = 'pending' AND guardian_link_needs_second(g.id);
  UPDATE assignment_subject g
     SET verification_state = 'verified',$b$),
    ('team_invite_confirm(uuid,uuid)', '1c0ac31bf79ca525f4ac9eae7acb9580',
     $a$IF team_invite_state(i.id) <> 'live' THEN$a$,
     $b$IF NOT team_invite_answers(i.id) THEN$b$),
    ('team_invite_confirm(uuid,uuid)', NULL,
     $a$  SELECT u.name INTO v_who FROM app_user u WHERE u.id = r.person_id;
$a$,
     $b$  -- db/252: she works at the school: the safeguarding officer is asked, and nobody is told that she is linked.
  IF guardian_link_waits(v_asg) THEN RETURN QUERY SELECT true, 'second_person'::text, v_asg; RETURN; END IF;
  SELECT u.name INTO v_who FROM app_user u WHERE u.id = r.person_id;
$b$),
    ('pupil_signin_stamp(uuid)', '4a118e38f5480404b3f46d55c44d98cf',
     $a$CASE WHEN pupil_signin_in_force(p_player) THEN$a$,
     $b$CASE WHEN pupil_signin_in_force(p_player)
                -- db/252: eighteen, or recognised through his own request. An account added by hand waits for a yes to it.
                AND (adult_by(p_player, sa_today()) OR EXISTS (SELECT 1 FROM pupil_claim c WHERE c.player_id = p_player AND c.state = 'recognised')) THEN$b$),
    ('pupil_signin_open(uuid)', '590a130087e0c0ec9ddbc2f8b7831e8a',
     $a$  IF v_any THEN RETURN true; END IF;$a$,
     $b$  -- db/252: added by hand, and nobody has said yes to it yet. What waited for a boy this account is no longer holds nothing up.
  IF v_any THEN RETURN NOT EXISTS (SELECT 1 FROM pupil_added w WHERE w.user_id = p_account AND w.settled_at IS NULL
                                      AND (pupil_added_his(w.id) OR EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_account AND u.player_id = w.player_id))); END IF;$b$),
    ('role_request_answer_told()', 'f012e4b6235185d335b293594aabd782',
     $a$WHERE c.user_id = NEW.person_id)$a$,
     $b$WHERE c.user_id = NEW.person_id AND c.state IN ('with_office', 'recognised', 'open'))$b$),
    ('safeguarding_stop_refuses()', 'b5069f001a4ff4fa5d703aa88e24e7ae',
     $a$    SELECT a.person_id, a.school_id INTO v_person, v_school FROM role_assignment a WHERE a.id = NEW.assignment_id;
$a$,
     $b$    -- db/252: his own child's link, paused, or let stand by the officer who suspended him: her word is written first.
    IF TG_OP = 'UPDATE' AND (NEW.assignment_id, NEW.player_id) IS NOT DISTINCT FROM (OLD.assignment_id, OLD.player_id)
       AND (NEW.verification_state = 'pending' OR EXISTS (SELECT 1 FROM guardian_link_word w WHERE w.link_id = NEW.id AND w.person_id = app_user_id() AND w.what = 'stand' AND w.at >= now())) THEN RETURN NEW; END IF;
    SELECT a.person_id, a.school_id INTO v_person, v_school FROM role_assignment a WHERE a.id = NEW.assignment_id;
$b$),
    ('school_answered_notice()', 'abf9e3e61e2f5ae743a279c3d59fd0c4',
     $a$  PERFORM school_answered_notice_write($a$,
     $b$  IF NEW.state = 'granted' AND guardian_link_waits(NEW.assignment_id) THEN RETURN NULL; END IF;   -- db/252: told once the second person has answered
  PERFORM school_answered_notice_write($b$),
    ('safeguarding_stop_card(uuid)', 'e195394445e5d01346cc4a24e557a0d5',
     $a$'here', z.concern_id IS NOT DISTINCT FROM c.id)$a$,
     $b$'here', z.concern_id IS NOT DISTINCT FROM c.id,
                                  'links', CASE WHEN z.lifted_at IS NULL THEN guardian_links_by_hand(z.person_id, z.school_id) ELSE '[]' END)$b$),
    ('my_pupil_state()', '2d959dd176152fb275f61eede6ea95a6',
     $a$  SELECT CASE WHEN pupil_account_opened(c.user_id) THEN 'open' $a$,
     $b$  SELECT CASE WHEN pupil_account_opened(c.user_id) THEN 'open' WHEN pupil_claim_school_next(c.id) THEN 'school_next' WHEN c.state = 'recognised' AND NOT pupil_claim_school_said(c.id) THEN 'with_office' $b$),
    ('ask_waiting()', '8f494a5ef8234f6defa39daa1a2e30aa',
     $a$c.state = 'with_office')$a$,
     $b$pupil_claim_office_next(c.id))$b$),
    ('ask_open(timestamptz,uuid)', '96b5beecf4e14b208f701bad50a4a65e',
     $a$UNION ALL SELECT * FROM ask_side_coach() WHERE p_me IS NULL$a$,
     $b$UNION ALL SELECT * FROM ask_signin_him() WHERE p_me IS NULL UNION ALL SELECT * FROM ask_add_school() WHERE p_me IS NULL UNION ALL SELECT * FROM ask_link_second(p_me) UNION ALL SELECT * FROM ask_page_second(p_me)
          UNION ALL SELECT * FROM ask_side_coach() WHERE p_me IS NULL$b$),
    ('ask_stage(text,timestamptz,date,timestamptz)', '5924153b2c1786cd8298dc0e135f6edf',
     $a$    WHEN p_kind = 'waiting' THEN greatest(0, d)
$a$,
     $b$    WHEN p_kind IN ('waiting', 'add_school') THEN greatest(0, d)
    WHEN p_kind = 'signin_him' THEN 1 + greatest(0, d) / 7
    WHEN p_kind IN ('link_second', 'page_second') THEN 1 + greatest(0, d) / 3
$b$),
    ('asks_told_at(timestamptz,boolean)', '87d49734e63d740500c138f51ee55b0d',
     $a$s.name AS school,$a$,
     $b$coalesce(s.name, 'SCRBRD') AS school,$b$),
    ('asks_told_at(timestamptz,boolean)', NULL,
     $a$FROM unnest($1) o JOIN school s$a$,
     $b$FROM unnest($1) o LEFT JOIN school s$b$),
    ('asks_told_at(timestamptz,boolean)', NULL,
     $a$a.school_id = o.school_id AND sa_date$a$,
     $b$a.school_id IS NOT DISTINCT FROM o.school_id AND sa_date$b$),
    ('asks_told_at(timestamptz,boolean)', NULL,
     $a$a.school_id = r.school_id LOOP$a$,
     $b$a.school_id IS NOT DISTINCT FROM r.school_id LOOP$b$),
    ('ask_words(text,text,integer,date,timestamptz,text)', '6601373e2ec07ad9a8dea19001f4fbaa',
     $a$    ('born', 'A date of birth is waiting$a$,
     $b$    ('signin_him', 'Is this your child signing in?', CASE WHEN one THEN 'An account is' ELSE p_n || ' accounts are' END || ' waiting at ' || p_school || ' in your child''s name. Open Family and say whether it is him. If it asks for two words, they are on his own phone. Nothing opens until you and the school have both said yes.'),
    ('link_second', CASE WHEN one THEN 'A parent link is waiting for you' ELSE 'Parent links are waiting for you' END,
      CASE WHEN one THEN 'Somebody who works at ' ELSE p_n || ' people who work at ' END || p_school || CASE WHEN one THEN ' was put down' ELSE ' were put down' END || ' as a parent, and SCRBRD waits for a second person. '
        || CASE WHEN p_why = 'superadmin' THEN 'Nobody there can confirm it: name a safeguarding officer or a principal on People.' ELSE 'Open Today and say yes or no.' END),
    ('page_second', CASE WHEN one THEN 'A pupil''s own page is waiting for you' ELSE 'Pupils'' own pages are waiting for you' END,
      CASE WHEN one THEN 'One page' ELSE p_n || ' pages' END || ' at ' || p_school || CASE WHEN one THEN ' waits' ELSE ' wait' END || ' for a second person: one person did both halves of it. '
        || CASE WHEN p_why = 'superadmin' THEN 'Nobody else there can confirm it: name a principal, a safeguarding officer or a second person for the office on People.' ELSE 'Open Today and say yes or no.' END),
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

-- What was added by hand before this and is still shut waits in the same way: his parents are asked of that account.
INSERT INTO pupil_added (user_id, player_id, school_id, added_by)
SELECT DISTINCT ON (a.person_id, g.player_id) a.person_id, g.player_id, a.school_id, coalesce(g.created_by, a.created_by)
  FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id AND a.active JOIN app_user u ON u.id = a.person_id AND u.active
 WHERE g.relationship = 'self' AND g.verification_state = 'verified' AND g.consent_state = 'pending' AND (g.valid_until IS NULL OR g.valid_until > sa_today()) AND NOT adult_by(g.player_id, sa_today())
   AND NOT pupil_signin_in_force(g.player_id) AND NOT EXISTS (SELECT 1 FROM pupil_added w WHERE w.user_id = a.person_id AND w.player_id = g.player_id)
   AND NOT EXISTS (SELECT 1 FROM pupil_claim c WHERE c.user_id = a.person_id AND c.state IN ('with_office', 'recognised'))
 ORDER BY a.person_id, g.player_id, g.created_at DESC
ON CONFLICT (user_id, player_id) WHERE settled_at IS NULL DO NOTHING;

-- ── 10 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['team_poster_make(uuid,text,date)', 'team_posters(uuid)', 'team_poster_day(text)', 'my_pupil_words()', 'pupil_signins_mine()', 'pupil_signins_opened()',
    'pupil_claim_family_yes(uuid,text)', 'pupil_claim_family_not_him(uuid)', 'pupil_claims_for_coach(uuid)', 'pupil_claim_coach_confirm(uuid,uuid,text)', 'pupil_claim_recognise(uuid,uuid,text,boolean)',
    'pupil_claim_new_words(uuid)', 'guardian_links_second()', 'guardian_link_second_say(uuid,boolean)', 'guardian_link_officer_say(uuid,boolean)', 'stop_links(uuid)', 'pages_second()', 'page_second_say(uuid,boolean)', 'pupil_account_waits(uuid)'];
  own constant text[] := ARRAY['team_invite_answers(uuid)', 'name_as_typed(text)', 'pupil_claim_one_record(uuid,text,date)', 'pupil_claim_forgets_match()', 'pupil_year(text)', 'pupil_words()',
    'pupil_words_same(text,text)', 'pupil_claim_whole()', 'pupil_claim_tries(uuid,text,uuid)', 'pupil_claim_went(uuid,text,text)', 'pupil_claim_addresses(uuid)', 'pupil_claim_waits(uuid,text)',
    'pupil_claim_wait_put(uuid,text)', 'pupil_claim_her_yes(uuid,uuid)', 'pupil_claim_school_said(uuid)', 'pupil_claim_back(uuid)', 'pupil_claim_coach_gone()', 'pupil_claim_rival(uuid,uuid,boolean)', 'pupil_claim_two_ask(uuid,uuid)', 'pupil_form_for(uuid)', 'pupil_added_by_hand()', 'pupil_added_his(uuid)', 'pupil_parent_here(uuid,uuid)', 'pupil_seconds_wait(uuid)', 'pupil_second_needed(uuid)',
    'pupil_added_waits(uuid)', 'pupil_added_asked(uuid)', 'pupil_added_family_yes(uuid)', 'pupil_account_taken_back(uuid,uuid,uuid)', 'guardian_link_needs_second(uuid)', 'guardian_link_waits_again()', 'ask_page_second(uuid)',
    'pupil_claim_yes_counts(uuid)', 'pupil_claim_school_next(uuid)', 'pupil_claim_words_out(uuid)', 'pupil_claim_office_next(uuid)', 'pupil_claims_settle(uuid)', 'pupil_office_first(uuid)',
    'pupil_signins_asked(uuid)', 'pupil_page_opened_told()', 'pupil_pages_opened(uuid)', 'pupil_claim_address(uuid)', 'pupil_claim_address_whole(uuid)', 'guardian_needs_second(uuid,uuid,uuid,date,uuid)', 'guardian_link_seconds(uuid)', 'guardian_link_waits(uuid)',
    'guardian_links_by_hand(uuid,uuid)', 'ask_signin_him()', 'ask_link_second(uuid)', 'ask_add_school()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
    FOREACH f IN ARRAY ARRAY['pupil_claim_go', 'pupil_claim_wait', 'pupil_added', 'pupil_second_said', 'guardian_link_word'] LOOP EXECUTE format('REVOKE ALL ON TABLE %I FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['pupil_claim_go', 'pupil_claim_wait', 'pupil_added', 'pupil_second_said', 'guardian_link_word'] LOOP EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', f); END LOOP;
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
