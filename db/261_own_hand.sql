-- ══════════════════════════════════════════════════════════════════
--  261 · A player says how he bats and bowls
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 30 Dec 2026: "a player should set their batting and
-- bowling hand". db/256 is unused: there is no such file.
--
-- WHO. The boy himself, on his own live sign-in; or, where he has none, a
-- parent on a live, verified link to him. The day he has a sign-in of his own
-- the parent is refused, and told why. Nobody else, by this door: never under a
-- pad's credential, a support hour or a platform role. Whoever holds
-- player.profile.manage (the office, the director of sport, the sports
-- administrator; NOT a coach) goes on putting it right as before (player_update,
-- POST /api/players/:id/style). No role is given anything here.
-- A boy the caller may not touch answers as one that is not there.
--
-- WHAT. batting_style, bowling_arm and bowling_style of `player`, one answer at
-- a time, and no other column whatever is sent. The answer carries what he saw:
-- where that has moved since, nothing is written and he is shown what it is now.
--
--   + player_hand_change       who moved which of the three, when, from what to
--                              what. A change by the school was kept nowhere; from now
--                              on it is here too, by a trigger. Closed: read by
--                              player_hand() alone, and never by anybody's name.
--                              "I don't bowl" is kept here, as an answer: the
--                              column takes fast, medium, spin and nothing, and
--                              nothing means nobody has said.
--   + own_hand_signin(player)  his own live account, if he has one
--   + own_hand_as(player)      what the caller is to him: self, family,
--                              own_sign_in (a parent of a boy who has one), or
--                              nobody
--   + player_hand(player)      the three facts, who set them, and may he change them
--   + player_hand_say(…)       one answer
--
-- NOTHING KEPT GOES STALE. The kept figures (db/255) hold no style, and the
-- kinds of bowling (db/258) and the bowling limits read the column as they are asked.
--
-- TO PASTE: after db/260, as the schema owner, as ONE TRANSACTION. Safe to
-- paste twice. Its proof is db/99 §240.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('player_age_groups()') IS NULL OR to_regprocedure('player_kept(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/261 needs db/260: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/261: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · Who moved which of the three, and when ─────────────────────
CREATE TABLE IF NOT EXISTS player_hand_change (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  what      text NOT NULL,
  was       text,
  became    text,
  by_id     uuid,
  by_kind   text NOT NULL CHECK (by_kind IN ('self', 'family', 'coach', 'school')),
  at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT player_hand_change_what CHECK (what IN ('bat', 'arm', 'bowl')),
  CONSTRAINT player_hand_change_became CHECK (became IS NULL OR (what IN ('bat', 'arm') AND became IN ('R', 'L')) OR (what = 'bowl' AND became IN ('F', 'M', 'S', 'none')))
);
CREATE INDEX IF NOT EXISTS player_hand_change_boy ON player_hand_change (player_id, what, id);
ALTER TABLE player_hand_change ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE player_hand_change IS 'db/261: who said how a boy bats and bowls, and when. Closed: player_hand() alone reads it.';

/** A change by anybody's door but his own (the office's, the director's, an import's) is kept too. */
CREATE OR REPLACE FUNCTION player_hand_record() RETURNS trigger AS $$
DECLARE v_me uuid := app_user_id(); v_kind text;
BEGIN
  IF current_setting('app.hand_said', true) = 'on' THEN RETURN NULL; END IF;   -- player_hand_say() keeps its own
  v_kind := CASE WHEN v_me IS NOT NULL AND person_live_at(v_me, NEW.school_id, ARRAY['coach', 'assistantcoach']) THEN 'coach' ELSE 'school' END;
  INSERT INTO player_hand_change (player_id, what, was, became, by_id, by_kind)
  SELECT NEW.id, x.what, x.was, x.became, v_me, v_kind
    FROM (VALUES ('bat', OLD.batting_style, NEW.batting_style), ('arm', OLD.bowling_arm, NEW.bowling_arm), ('bowl', OLD.bowling_style, NEW.bowling_style)) x(what, was, became)
   WHERE x.was IS DISTINCT FROM x.became;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP TRIGGER IF EXISTS player_hand_changes_are_recorded ON player;
CREATE TRIGGER player_hand_changes_are_recorded AFTER UPDATE OF batting_style, bowling_arm, bowling_style ON player
  FOR EACH ROW WHEN (OLD.batting_style IS DISTINCT FROM NEW.batting_style OR OLD.bowling_arm IS DISTINCT FROM NEW.bowling_arm OR OLD.bowling_style IS DISTINCT FROM NEW.bowling_style)
  EXECUTE FUNCTION player_hand_record();

-- ── 2 · Who may say ────────────────────────────────────────────────
/**
 * His own live account: the one whose own player is this boy, that may sign in today. Where he was given a link to his
 * own record, that link is live and verified; an account given none (a player's role alone) has that role live at his school.
 */
CREATE OR REPLACE FUNCTION own_hand_signin(p_player uuid) RETURNS uuid AS $$
  SELECT u.id FROM app_user u JOIN player p ON p.id = u.player_id
   WHERE u.player_id = p_player AND u.active AND pupil_signin_open(u.id)
     AND CASE WHEN EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
                            WHERE a.person_id = u.id AND a.role = 'selfaccess' AND g.player_id = p_player)
              THEN EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
                            WHERE a.person_id = u.id AND a.role = 'selfaccess' AND g.player_id = p_player AND g.relationship = 'self'
                              AND a.active AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())
                              AND (a.expires_at IS NULL OR a.expires_at > now()) AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL) AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)
                              AND g.verification_state = 'verified' AND g.valid_from <= sa_today() AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
              ELSE person_live_at(u.id, p.school_id, ARRAY['player']) END
   ORDER BY u.created_at, u.id LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What the caller is to this boy: 'self'; 'family'; 'own_sign_in', a parent of a boy who says it himself; or NULL, nobody. */
CREATE OR REPLACE FUNCTION own_hand_as(p_player uuid) RETURNS text AS $$
DECLARE v_me uuid := app_user_id(); v_own uuid;
BEGIN
  IF v_me IS NULL OR p_player IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR access_log_platform_reader(v_me, now()) THEN RETURN NULL; END IF;
  -- A record that is there, is the one kept (db/236), and whose boy has not left.
  IF NOT EXISTS (SELECT 1 FROM player p WHERE p.id = p_player) OR player_kept(p_player) <> p_player
     OR EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p_player AND d.returned_on IS NULL AND d.left_on <= sa_today()) THEN RETURN NULL; END IF;
  v_own := own_hand_signin(p_player);
  IF v_own = v_me OR EXISTS (SELECT 1 FROM app_user u WHERE u.id = v_me AND u.player_id = p_player) THEN
    RETURN CASE WHEN v_own = v_me THEN 'self' END;
  END IF;
  -- is_family_of()'s own words of a guardian's link, and never an enquiry's.
  IF NOT EXISTS (SELECT 1 FROM role_assignment a JOIN assignment_subject g ON g.assignment_id = a.id
                  WHERE a.person_id = v_me AND a.role = 'guardian' AND g.player_id = p_player AND g.relationship IS DISTINCT FROM 'self' AND g.relationship IS DISTINCT FROM 'enquiry'
                    AND a.active AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())
                    AND (a.expires_at IS NULL OR a.expires_at > now()) AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL) AND NOT safeguarding_stops(a.person_id, a.school_id, a.role)
                    AND g.verification_state = 'verified' AND g.valid_from <= sa_today() AND (g.valid_until IS NULL OR g.valid_until > sa_today())
                    AND (g.consent_state = 'granted' OR (g.consent_state = 'withdrawn' AND g.consent_at IS NOT NULL))) THEN RETURN NULL; END IF;
  RETURN CASE WHEN v_own IS NULL THEN 'family' ELSE 'own_sign_in' END;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · What stands, and who said it ───────────────────────────────
/** Who, in one word for this reader, and never a name. */
CREATE OR REPLACE FUNCTION player_hand_who(p_by uuid, p_kind text) RETURNS text AS $$
  SELECT CASE WHEN p_by = app_user_id() THEN 'you' ELSE CASE p_kind WHEN 'self' THEN 'him' WHEN 'family' THEN 'parent' ELSE p_kind END END
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

/**
 * How he bats ('R', 'L'), what he bowls ('F', 'M', 'S', or 'none' where that is his answer) and with which arm; who set
 * each ('you', 'him', 'parent', 'coach', 'school'; NULL where it was there before db/261) and on what day here; and whether this
 * reader may say. To whoever may say it, the parent who may not, the staff who may put it right and those who pick his side. To nobody else a row.
 */
CREATE OR REPLACE FUNCTION player_hand(p_player uuid)
RETURNS TABLE (bat text, bowl text, arm text, bat_by text, bat_on text, bowl_by text, bowl_on text, may boolean, why_not text) AS $$
#variable_conflict use_column
DECLARE v_as text := own_hand_as(p_player);
BEGIN
  RETURN QUERY
  SELECT p.batting_style,
         CASE WHEN p.bowling_style IS NULL AND p.bowling_arm IS NULL AND l.became = 'none' THEN 'none' ELSE p.bowling_style END,
         p.bowling_arm, b.who, to_char(sa_date(b.at), 'YYYY-MM-DD'), w.who, to_char(sa_date(w.at), 'YYYY-MM-DD'), v_as IS NOT NULL AND v_as IN ('self', 'family'), CASE WHEN v_as = 'own_sign_in' THEN v_as END
    FROM player p
    LEFT JOIN LATERAL (SELECT c.became FROM player_hand_change c WHERE c.player_id = p.id AND c.what = 'bowl' ORDER BY c.id DESC LIMIT 1) l ON true
    LEFT JOIN LATERAL (SELECT * FROM (SELECT player_hand_who(c.by_id, c.by_kind) AS who, c.at, c.became FROM player_hand_change c WHERE c.player_id = p.id AND c.what = 'bat' ORDER BY c.id DESC LIMIT 1) z WHERE z.became IS NOT NULL) b ON true
    LEFT JOIN LATERAL (SELECT * FROM (SELECT player_hand_who(c.by_id, c.by_kind) AS who, c.at FROM player_hand_change c WHERE c.player_id = p.id AND c.what <> 'bat' ORDER BY c.id DESC LIMIT 1) z
                        WHERE p.bowling_style IS NOT NULL OR p.bowling_arm IS NOT NULL OR l.became = 'none') w ON true
   WHERE p.id = p_player AND (v_as IS NOT NULL OR (NOT app_reader_is_pupil()
          AND (app_can('player.profile.manage', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
               OR app_can('team.select', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid))));
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · One answer ─────────────────────────────────────────────────
/**
 * p_what 'bat' (R, L), 'arm' (R, L) or 'bowl' (F, M, S, none); p_seen what was on his screen, {bat, arm, bowl}.
 * Answers one word: done; moved, it is not what he saw any more, and nothing is written; own_sign_in, a parent of a
 * boy who says it himself; bad_answer; not_found, no such boy, or none of the caller's.
 */
CREATE OR REPLACE FUNCTION player_hand_say(p_player uuid, p_what text, p_to text, p_seen jsonb) RETURNS text AS $$
DECLARE v_me uuid := app_user_id(); v_as text := own_hand_as(p_player); h record; v_was text; v_moved boolean;
BEGIN
  IF v_as IS NULL THEN RETURN 'not_found'; END IF;
  IF v_as = 'own_sign_in' THEN RETURN v_as; END IF;
  IF p_what IS NULL OR p_to IS NULL OR NOT coalesce(CASE p_what WHEN 'bat' THEN p_to IN ('R', 'L') WHEN 'arm' THEN p_to IN ('R', 'L') WHEN 'bowl' THEN p_to IN ('F', 'M', 'S', 'none') END, false) THEN
    RETURN 'bad_answer';
  END IF;
  -- One at a time for one boy: whoever is second reads what the first wrote.
  PERFORM 1 FROM player x WHERE x.id = p_player FOR UPDATE;
  SELECT * INTO h FROM player_hand(p_player);
  v_was := CASE p_what WHEN 'bat' THEN h.bat WHEN 'arm' THEN h.arm ELSE h.bowl END;
  IF v_was IS NOT DISTINCT FROM p_to THEN RETURN 'done'; END IF;
  -- Not bowling takes the arm with it, so the arm he saw is asked about too.
  v_moved := v_was IS DISTINCT FROM p_seen->>p_what OR (p_to = 'none' AND h.arm IS DISTINCT FROM p_seen->>'arm');
  IF v_moved THEN RETURN 'moved'; END IF;

  PERFORM set_config('app.hand_said', 'on', true);
  UPDATE player x
     SET batting_style = CASE WHEN p_what = 'bat' THEN p_to ELSE x.batting_style END,
         bowling_arm   = CASE WHEN p_what = 'arm' THEN p_to WHEN p_to = 'none' THEN NULL ELSE x.bowling_arm END,
         bowling_style = CASE WHEN p_what = 'bowl' THEN nullif(p_to, 'none') ELSE x.bowling_style END
   WHERE x.id = p_player;
  PERFORM set_config('app.hand_said', '', true);
  IF p_to = 'none' AND h.arm IS NOT NULL THEN
    INSERT INTO player_hand_change (player_id, what, was, became, by_id, by_kind) VALUES (p_player, 'arm', h.arm, NULL, v_me, v_as);
  END IF;
  INSERT INTO player_hand_change (player_id, what, was, became, by_id, by_kind)
  VALUES (p_player, p_what, v_was, p_to, v_me, v_as);
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

COMMENT ON FUNCTION player_hand_say(uuid, text, text, jsonb) IS 'db/261: a boy, or a parent of a boy with no sign-in, says how he bats or bowls. Three columns of player, and no other.';

-- ── 5 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE r text; f text; p record;
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND to_regrole(r) IS NULL;
    EXECUTE format('REVOKE ALL ON player_hand_change FROM %s', r);
    EXECUTE format('REVOKE ALL ON FUNCTION player_hand_record(), own_hand_signin(uuid), own_hand_as(uuid), player_hand_who(uuid, text), player_hand(uuid), player_hand_say(uuid, text, text, jsonb) FROM %s', r);
  END LOOP;
  GRANT EXECUTE ON FUNCTION player_hand(uuid), player_hand_say(uuid, text, text, jsonb) TO scrbrd_app;
  FOREACH f IN ARRAY ARRAY['player_hand_record()', 'own_hand_signin(uuid)', 'own_hand_as(uuid)', 'player_hand(uuid)', 'player_hand_say(uuid,text,text,jsonb)'] LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (a.grantee = 'scrbrd_app'::regrole AND f IN ('player_hand(uuid)', 'player_hand_say(uuid,text,text,jsonb)'))) THEN
      RAISE EXCEPTION 'db/261: %, is not pinned, or somebody but the application may call it', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
