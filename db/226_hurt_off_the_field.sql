-- ══════════════════════════════════════════════════════════════════
--  226 · Hurt, off the field
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel's call of 24 Dec 2026.
--
-- WHAT IT IS. Whoever picks the side that day (team.select at that end of the
-- match: its coach, its team manager) records that a boy on its sheet came off
-- hurt: when, and whether he is off or went back on. No diagnosis and no words of
-- his own: there is no column for either.
-- WHAT IT NEVER DOES. It is not an injury, and it never clears a boy to play:
-- "back on" is what happened on the field. While it stands he can't be picked yet.
-- WHO READS IT.
--   hurt_off_now()   that it stands, and no more: whoever reads that he is injured
--                    today (medical.status.read over him), so no pupil but himself,
--                    no team-mate, no captain, no other family. injury_status,
--                    availability and readiness are drawn from it (read-api.mjs).
--   hurt_off_list()  when, and off or back on: medical staff at his school (their
--                    list), his own family, whoever picks that side, and the person
--                    who may end it where the school has no medical staff.
-- HOW IT ENDS (hurt_off_end).
--   injury           medical staff recorded an injury from it
--   nothing          medical staff looked, and there is nothing to record
--   parents_spoken   the school has nobody medical on SCRBRD: the director of sport
--                    (the principal where there is none), once his parents have been
--                    spoken to
--   mistake          whoever recorded it takes it back, the same day (hurt_off_say)
-- HIS PARENTS hear each of these at once, each in a notice of their own. A push
-- carries no name and no kind (push-api.mjs).
--
-- The medical doors ask what db/111's do (injury_write_refusal). No new capability,
-- role or policy, and no existing body changes. The table is closed: written and
-- read only through the functions here.
--
-- TO PASTE: after db/225, as the schema owner, as one run. Safe to paste twice.
-- Its proof is db/99 §206.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('injury_write_refusal(uuid,uuid)') IS NULL OR to_regprocedure('player_leave_guardians(uuid)') IS NULL
     OR to_regprocedure('person_live_at(uuid,uuid,text[])') IS NULL OR to_regprocedure('player_name_apart(uuid)') IS NULL
     OR to_regclass('fixture_day_call') IS NULL THEN
    RAISE EXCEPTION 'db/226 needs db/111, db/180, db/210, db/223 and db/225: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'injury'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/226: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS hurt_off (
  id          uuid PRIMARY KEY,                            -- made on the phone: a resend is one record
  school_id   uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  player_id   uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  match_id    uuid NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  team_code   text NOT NULL,                               -- the side he was on that day
  off_at      timestamptz NOT NULL,                        -- when it happened
  back_at     timestamptz,                                 -- when he went back on; NULL is off
  recorded_by uuid NOT NULL REFERENCES app_user(id),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_at    timestamptz,
  ended_by    uuid REFERENCES app_user(id),
  ended_how   text CHECK (ended_how IN ('injury', 'nothing', 'parents_spoken', 'mistake')),
  injury_id   uuid REFERENCES injury(id) ON DELETE SET NULL,
  CONSTRAINT hurt_off_back  CHECK (back_at >= off_at),
  CONSTRAINT hurt_off_ended CHECK ((ended_at IS NULL) = (ended_how IS NULL) AND (ended_at IS NULL) = (ended_by IS NULL)
                                   AND (injury_id IS NULL OR ended_how = 'injury'))
);
-- One standing record of a boy in a match.
CREATE UNIQUE INDEX IF NOT EXISTS hurt_off_standing ON hurt_off (match_id, player_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS hurt_off_open_ix ON hurt_off (school_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS hurt_off_player_ix ON hurt_off (player_id);
COMMENT ON TABLE hurt_off IS 'db/226: a boy came off hurt, as his coach or team manager recorded it at the match. No diagnosis and no free text. Written by hurt_off_say() and hurt_off_end() alone.';

/** Live holders of these roles at the school who are not his family, in the wide sense db/111 gives the word. */
CREATE OR REPLACE FUNCTION hurt_off_carers(p_player uuid, p_school uuid, p_roles text[]) RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT a.person_id), '{}')
    FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
   WHERE a.school_id = p_school AND a.role = ANY (p_roles) AND person_live_at(a.person_id, p_school, ARRAY[a.role])
     AND NOT EXISTS (SELECT 1 FROM role_assignment g JOIN assignment_subject s ON s.assignment_id = g.id
                      WHERE g.person_id = a.person_id AND g.role IN ('guardian', 'selfaccess')
                        AND s.player_id = p_player AND s.verification_state IN ('pending', 'verified'))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who ends one where the school has nobody medical: the director of sport, or the principal where there is none. Nobody while there is somebody medical. */
CREATE OR REPLACE FUNCTION hurt_off_heads(p_player uuid, p_school uuid) RETURNS uuid[] AS $$
  SELECT CASE WHEN cardinality(hurt_off_carers(p_player, p_school, ARRAY['medical'])) > 0 THEN '{}'::uuid[]
              ELSE coalesce(nullif(hurt_off_carers(p_player, p_school, ARRAY['directorofsport']), '{}'),
                            hurt_off_carers(p_player, p_school, ARRAY['principal'])) END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * His parents who can read of it in the app: a live, verified link whose terms are agreed, as is_family_of() counts one.
 * None, for a boy whose parents aren't on SCRBRD, or a boy past eighteen: then nobody has been told, and the coach is
 * told that.
 */
CREATE OR REPLACE FUNCTION hurt_off_parents(p_player uuid) RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT a.person_id), '{}')
    FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id AND a.role = 'guardian'
   WHERE s.player_id = p_player AND a.person_id = ANY (player_leave_guardians(p_player))
     AND s.verification_state = 'verified' AND s.valid_from <= sa_today() AND (s.valid_until IS NULL OR s.valid_until > sa_today())
     AND (s.consent_state = 'granted' OR (s.consent_state = 'withdrawn' AND s.consent_at IS NOT NULL))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Tell his parents, each in a notice of their own: about him, read as an injury's status is. */
CREATE OR REPLACE FUNCTION hurt_off_tell(p_id uuid, p_what text) RETURNS integer AS $$
DECLARE h hurt_off%ROWTYPE; v_name text; v_sides text; v_title text; v_body text; v_medical boolean; r uuid; n integer := 0;
BEGIN
  SELECT * INTO h FROM hurt_off x WHERE x.id = p_id;
  v_name := player_name_apart(h.player_id);
  v_medical := cardinality(hurt_off_carers(h.player_id, h.school_id, ARRAY['medical'])) > 0;
  SELECT h.team_code || ' v ' || CASE WHEN m.away_school_id IS NOT DISTINCT FROM h.school_id AND m.away_team_code = h.team_code AND NOT (m.school_id = h.school_id AND m.team_code IS NOT DISTINCT FROM h.team_code)
                                      THEN coalesce(fixture_side_label(m.school_id, m.team_code), 'the other side') ELSE m.opponent END
    INTO v_sides FROM match m WHERE m.id = h.match_id;
  v_sides := v_sides || ', ' || to_char(h.off_at AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon');
  v_title := CASE p_what WHEN 'off' THEN 'Hurt, off the field' WHEN 'back_on' THEN 'Back on the field' WHEN 'mistake' THEN 'Not hurt: recorded by mistake'
                         WHEN 'nothing' THEN 'Seen by the school''s medical staff' ELSE 'The school has closed this' END;
  v_body := CASE p_what
    WHEN 'off' THEN v_name || ' was hurt and came off the field at ' || to_char(h.off_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') || '. ' || v_sides || '. '
      || CASE WHEN v_medical THEN 'The school''s medical staff have been asked to look, and until they have, ' ELSE 'The school will speak to you, and until it has, ' END
      || v_name || ' can''t be picked for another match.'
    WHEN 'back_on' THEN v_name || ' went back on at ' || to_char(h.back_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') || '. ' || v_sides || '. '
      || CASE WHEN v_medical THEN 'The school''s medical staff will still look, and until they have, ' ELSE 'The school will still speak to you, and until it has, ' END
      || v_name || ' can''t be picked for another match.'
    WHEN 'mistake' THEN 'The message that ' || v_name || ' was hurt at ' || to_char(h.off_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI')
      || ' was a mistake, and has been taken back. ' || v_sides || '.'
    WHEN 'nothing' THEN 'The school''s medical staff have looked at ' || v_name || ' after the match, and have nothing to record. ' || v_sides || '.'
    ELSE 'The school recorded that it has spoken to you about ' || v_name || ' being hurt, and has closed it. ' || v_sides || '. If nobody has spoken to you, ring the school.' END;
  FOREACH r IN ARRAY hurt_off_parents(h.player_id) LOOP
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    VALUES (h.school_id, NULL, 'school', 'injury', CASE WHEN p_what IN ('off', 'mistake') THEN 'high' ELSE 'medium' END, v_title, v_body,
            'medical.status.read', false, 'injury', h.id, r, h.player_id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What is said from the match: `off`, `back_on`, or `mistake`. `p_held_ms` is how
 * long ago it happened by the phone that kept it, so the time is ours less that,
 * whatever the phone's clock reads (db/221's way).
 * → done | already | not_permitted | not_under_support | module_off | not_in_side |
 *   not_that_day | word_invalid | nothing_standing | not_yours | too_late
 */
CREATE OR REPLACE FUNCTION hurt_off_say(p_key uuid, p_match uuid, p_player uuid, p_word text, p_held_ms bigint)
RETURNS TABLE (code text, hurt_id uuid, medical_here boolean) AS $$
DECLARE
  m match%ROWTYPE; h hurt_off%ROWTYPE; v_side text; v_school uuid; v_team text; v_said timestamptz; v_from date; v_code text;
  nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  SELECT s.side INTO v_side FROM match_squad s JOIN player p ON p.id = s.player_id
   WHERE s.match_id = p_match AND s.player_id = p_player AND NOT s.withdrawn
     AND p.school_id = CASE WHEN s.side = 'home' THEN m.school_id ELSE m.away_school_id END;
  v_school := CASE WHEN v_side = 'home' THEN m.school_id ELSE m.away_school_id END;
  v_team   := CASE WHEN v_side = 'home' THEN m.team_code ELSE m.away_team_code END;
  v_code := CASE
    WHEN app_user_id() IS NULL OR app_pad_scoped() OR m.id IS NULL OR app_is_platform_wide() THEN 'not_permitted'
    WHEN app_support_access_id() IS NOT NULL THEN 'not_under_support'
    -- Not told which: whoever picks neither end learns nothing about who is on a sheet.
    WHEN v_side IS NULL AND (app_can('team.select', m.school_id, m.team_code, nil, m.id)
                             OR (m.away_school_id IS NOT NULL AND app_can('team.select', m.away_school_id, m.away_team_code, nil, m.id))) THEN 'not_in_side'
    WHEN v_team IS NULL OR NOT app_can('team.select', v_school, v_team, nil, m.id) THEN 'not_permitted'
    WHEN NOT feature_enabled('injuries', v_school, app_user_id()) THEN 'module_off'
    WHEN p_key IS NULL OR p_word IS NULL OR p_word NOT IN ('off', 'back_on', 'mistake') THEN 'word_invalid' END;
  IF v_code IS NOT NULL THEN RETURN QUERY SELECT v_code, NULL::uuid, NULL::boolean; RETURN; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('hurt_off:' || p_match || p_player, 0));
  v_said := now() - make_interval(secs => least(greatest(coalesce(p_held_ms, 0), 0), 7 * 86400000::bigint) / 1000.0);
  SELECT * INTO h FROM hurt_off x WHERE x.id = p_key;
  IF FOUND AND p_word = 'off' THEN
    v_code := CASE WHEN h.match_id = p_match AND h.player_id = p_player AND h.recorded_by = app_user_id() THEN 'already' ELSE 'word_invalid' END;
  ELSE
    SELECT * INTO h FROM hurt_off x WHERE x.match_id = p_match AND x.player_id = p_player AND x.ended_at IS NULL;
    v_from := sa_date(m.starts_at);
    IF p_word = 'mistake' THEN
      -- Taken back by a resend that has already landed is done, not refused.
      IF h.id IS NULL THEN
        SELECT x.id INTO h.id FROM hurt_off x WHERE x.match_id = p_match AND x.player_id = p_player AND x.ended_how = 'mistake' AND x.ended_by = app_user_id() LIMIT 1;
        v_code := CASE WHEN h.id IS NULL THEN 'nothing_standing' ELSE 'already' END;
      ELSIF h.recorded_by <> app_user_id() THEN v_code := 'not_yours';
      -- The same day by when he said it; one kept on a phone is waited for a day and no longer.
      ELSIF sa_date(v_said) <> sa_date(h.off_at) OR sa_today() > sa_date(h.off_at) + 1 THEN v_code := 'too_late';
      ELSE
        UPDATE hurt_off x SET ended_at = now(), ended_by = app_user_id(), ended_how = 'mistake' WHERE x.id = h.id;
      END IF;
    ELSIF sa_date(v_said) NOT BETWEEN v_from AND greatest(v_from, sa_date(fixture_ends_at(m.starts_at, m.sport, m.format, m.overs) - interval '1 second')) THEN v_code := 'not_that_day';
    ELSIF p_word = 'back_on' THEN
      IF h.id IS NULL THEN v_code := 'nothing_standing';
      ELSIF h.back_at IS NOT NULL THEN v_code := 'already';
      ELSE UPDATE hurt_off x SET back_at = greatest(v_said, h.off_at) WHERE x.id = h.id; END IF;
    ELSIF h.id IS NULL THEN
      INSERT INTO hurt_off (id, school_id, player_id, match_id, team_code, off_at, recorded_by)
      VALUES (p_key, v_school, p_player, p_match, v_team, v_said, app_user_id());
      h.id := p_key;
    ELSIF h.back_at IS NULL OR v_said <= h.back_at THEN v_code := 'already';
    -- Off again: the record is the one that stands, and the first time he came off stays on it.
    ELSE UPDATE hurt_off x SET back_at = NULL WHERE x.id = h.id; END IF;
  END IF;
  IF v_code IS NULL THEN PERFORM hurt_off_tell(h.id, p_word); END IF;
  RETURN QUERY SELECT coalesce(v_code, 'done'), h.id, cardinality(hurt_off_carers(p_player, v_school, ARRAY['medical'])) > 0;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** → done | already | no_such_record | how_invalid | no_such_injury | medical_ends_it | db/111's own refusals */
CREATE OR REPLACE FUNCTION hurt_off_end(p_id uuid, p_how text, p_injury uuid DEFAULT NULL) RETURNS text AS $$
DECLARE h hurt_off%ROWTYPE; v_why text;
BEGIN
  IF app_user_id() IS NULL OR app_pad_scoped() THEN RETURN 'not_permitted'; END IF;
  IF p_how IS NULL OR p_how NOT IN ('injury', 'nothing', 'parents_spoken') THEN RETURN 'how_invalid'; END IF;
  SELECT * INTO h FROM hurt_off x WHERE x.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'no_such_record'; END IF;
  IF p_how = 'parents_spoken' THEN
    IF app_support_access_id() IS NOT NULL THEN RETURN 'not_under_support'; END IF;
    IF NOT person_live_at(app_user_id(), h.school_id, ARRAY['directorofsport', 'principal']) THEN RETURN 'not_permitted'; END IF;
    IF h.ended_at IS NULL AND NOT app_user_id() = ANY (hurt_off_heads(h.player_id, h.school_id)) THEN
      RETURN CASE WHEN cardinality(hurt_off_carers(h.player_id, h.school_id, ARRAY['medical'])) > 0 THEN 'medical_ends_it' ELSE 'not_permitted' END;
    END IF;
  ELSE
    v_why := injury_write_refusal(h.player_id, h.school_id);
    IF v_why IS NOT NULL THEN RETURN v_why; END IF;
    -- An injury of his own, written down since he came off.
    IF p_how = 'injury' AND NOT EXISTS (SELECT 1 FROM injury i WHERE i.id = p_injury AND i.player_id = h.player_id
                                           AND i.school_id = h.school_id AND i.created_at >= h.off_at) THEN RETURN 'no_such_injury'; END IF;
  END IF;
  IF h.ended_at IS NOT NULL THEN RETURN 'already'; END IF;
  UPDATE hurt_off x SET ended_at = now(), ended_by = app_user_id(), ended_how = p_how, injury_id = CASE WHEN p_how = 'injury' THEN p_injury END WHERE x.id = h.id;
  -- The injury has its own notice (notify_injury, db/08).
  IF p_how <> 'injury' THEN PERFORM hurt_off_tell(h.id, p_how); END IF;
  RETURN 'done';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Whose stands, to whoever reads that he is injured (medical.status.read over him, as injury_read asks it), and nothing else about it. */
CREATE OR REPLACE FUNCTION hurt_off_now() RETURNS TABLE (player_id uuid, school_id uuid) AS $$
  SELECT DISTINCT h.player_id, h.school_id FROM hurt_off h JOIN player p ON p.id = h.player_id
   WHERE h.ended_at IS NULL AND app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL
     AND EXISTS (SELECT 1 FROM team_membership t WHERE t.player_id = h.player_id AND t.school_id = h.school_id AND t.left_on IS NULL)
     AND feature_enabled('injuries', h.school_id, app_user_id())
     AND app_can('medical.status.read', h.school_id, p.team_code, h.player_id, '00000000-0000-0000-0000-000000000000'::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What stands, to the four kinds of person who act on it or whose child it is, and what each may do. */
CREATE OR REPLACE FUNCTION hurt_off_list(p_match uuid DEFAULT NULL)
RETURNS TABLE (id uuid, match_id uuid, player_id uuid, school_id uuid, name text, team_code text, off_at timestamptz, back_at timestamptz,
               medical_here boolean, may_look boolean, may_take_back boolean, may_close boolean, closes text, parents_told boolean) AS $$
  SELECT h.id, h.match_id, h.player_id, h.school_id, player_name_apart(h.player_id), h.team_code, h.off_at, h.back_at,
         w.medical, w.looks, h.recorded_by = app_user_id() AND sa_today() = sa_date(h.off_at), w.heads,
         -- Whom the coach asks to end it, where the school has nobody medical.
         CASE WHEN w.picks AND NOT w.medical THEN (SELECT string_agg(u.name, ' or ' ORDER BY u.name) FROM app_user u WHERE u.id = ANY (w.who)) END,
         cardinality(hurt_off_parents(h.player_id)) > 0
    FROM hurt_off h
    CROSS JOIN LATERAL (SELECT hurt_off_heads(h.player_id, h.school_id) AS who) q
    CROSS JOIN LATERAL (SELECT q.who,
      cardinality(hurt_off_carers(h.player_id, h.school_id, ARRAY['medical'])) > 0 AS medical,
      injury_write_refusal(h.player_id, h.school_id) IS NULL AS looks,
      app_can('team.select', h.school_id, h.team_code, '00000000-0000-0000-0000-000000000000'::uuid, h.match_id) AND NOT app_is_platform_wide() AS picks,
      app_user_id() = ANY (q.who) AS heads) w
   WHERE h.ended_at IS NULL AND (p_match IS NULL OR h.match_id = p_match)
     AND app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL
     AND EXISTS (SELECT 1 FROM team_membership t WHERE t.player_id = h.player_id AND t.school_id = h.school_id AND t.left_on IS NULL)
     AND feature_enabled('injuries', h.school_id, app_user_id())
     AND (w.looks OR w.picks OR w.heads OR is_family_of(h.player_id))
   ORDER BY h.off_at, h.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── Who may call what ─────────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['hurt_off_say(uuid,uuid,uuid,text,bigint)', 'hurt_off_end(uuid,text,uuid)', 'hurt_off_now()', 'hurt_off_list(uuid)'];
  own constant text[] := ARRAY['hurt_off_carers(uuid,uuid,text[])', 'hurt_off_heads(uuid,uuid)', 'hurt_off_parents(uuid)', 'hurt_off_tell(uuid,text)'];
BEGIN
  FOREACH f IN ARRAY app || own LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    IF f = ANY (app) THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (f = ANY (app) AND a.grantee = 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/226: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
  ALTER TABLE hurt_off ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON hurt_off FROM PUBLIC, scrbrd_app;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON hurt_off FROM %I', r); END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_policy x WHERE x.polrelid = 'hurt_off'::regclass)
     OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = 'hurt_off'::regclass AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION 'db/226: hurt_off is reachable by somebody other than its owner';
  END IF;
END $grants$;
