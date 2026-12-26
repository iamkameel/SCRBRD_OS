-- ══════════════════════════════════════════════════════════════════
--  235 · The assistant coach's strips and word, and "retired hurt" told at once
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel's calls of 26 Dec 2026.
--
-- 1. AN ASSISTANT COACH READS THE STRIPS as the coach does (ground_strip_list, db/234):
--    the strips and their overs, and not who said it. He writes nothing there.
-- 2. AN ASSISTANT COACH SAYS THAT A BOY OF HIS SIDE IS HURT (hurt_off_say, db/226), and
--    takes back his own mistake that day. He does not pick the side, he closes nothing,
--    and of what is recorded he reads what he recorded himself (hurt_off_list); that it
--    stands he read already (hurt_off_now).
--    Both ask his appointment (assistant_coach_here), not a capability: team.training.run
--    and team.select carry far more than this, and a capability for each would be two
--    names nobody else ever holds.
-- 3. "RETIRED HURT" ON THE PAD TELLS HIS SIDE'S STAFF. When the ball log takes it, the
--    coach, the assistant coach and the team manager of the boy's own side each get one
--    notice, from which one tap opens "say he is hurt" on him.
--    - IT RECORDS NOTHING. No row of hurt_off, no injury, no restriction: hurt_off_say()
--      alone writes one, when one of them says so, and that takes the notices back.
--    - Undone or put right on the pad, or he walks back in: taken back, quietly, as a
--      correction (NOTIFICATIONS D18). The walking in itself undone: the same notice
--      returns, and no phone is told twice (D19). Nor is a notice written twice: one
--      stands for one person about one boy in one match, however often the pad says it.
--      Retired again that day, the same notice returns.
--    - Told within the hour or not at all: a pad that was out of signal does not send it
--      hours after. The time is ours less how long the pad held it (app.sender_behind_ms,
--      how far its clock is behind ours, as the server's route worked it out).
--    - Only for a boy on the sheet who is that school's own record, in a match being
--      played today that was scored here: not one copied from a Pilot Match, nor a
--      scorebook read in afterwards.
--    - A push carries no name and no kind (push-api.mjs). The kind is welfare, which
--      nobody can mute, and it goes at the end of the day.
--
-- EXISTING BODIES CHANGED, each only if it is the one named here:
--   ground_strip_list(uuid), hurt_off_say(uuid,uuid,uuid,text,bigint), hurt_off_list(uuid).
-- NEW, the owner's alone: assistant_coach_here, hurt_off_says, hurt_prompt_done,
--   hurt_prompt_settle, hurt_prompt_watch and its trigger on ball_event.
-- No table, capability, role or policy changes, and no row is written.
--
-- TO PASTE: after db/234, as the schema owner, as one run. Safe to paste twice.
-- Its proof is db/99 §215.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('ground_strip_list(uuid)') IS NULL OR to_regprocedure('hurt_off_say(uuid,uuid,uuid,text,bigint)') IS NULL
     OR to_regprocedure('notification_unretract(uuid)') IS NULL OR to_regprocedure('person_is_pupil(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/235 needs the files up to db/234: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/235: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · Whom these ask ─────────────────────────────────────────────

/** Is the reader a live assistant coach of this side, in this match? `*` is any side of the school's. app_can() asks the rest of him: a pad, a closed sign-in, a suspension. */
CREATE OR REPLACE FUNCTION assistant_coach_here(p_school uuid, p_team text, p_match uuid) RETURNS boolean AS $$
  SELECT app_can('team.read', p_school, p_team, '00000000-0000-0000-0000-000000000000'::uuid, coalesce(p_match, '00000000-0000-0000-0000-000000000000'::uuid))
     AND EXISTS (SELECT 1 FROM role_assignment a
                  WHERE a.person_id = app_user_id() AND a.role = 'assistantcoach' AND a.school_id = p_school AND a.active
                    AND (a.team_code   IS NULL OR p_team = '*' OR a.team_code = p_team)
                    AND (a.fixture_id  IS NULL OR p_match IS NULL OR a.fixture_id = p_match)
                    AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
                    AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
                    AND (a.expires_at  IS NULL OR a.expires_at  >  now())
                    AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Who says a boy of this side is hurt: whoever picks it, or its assistant coach. */
CREATE OR REPLACE FUNCTION hurt_off_says(p_school uuid, p_team text, p_match uuid) RETURNS boolean AS $$
  SELECT app_can('team.select', p_school, p_team, '00000000-0000-0000-0000-000000000000'::uuid, p_match) OR assistant_coach_here(p_school, p_team, p_match)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 2 · "A batter came off hurt" ───────────────────────────────────

/** Somebody has said, or it is so no longer: what was sent about him in this match is taken back, and nothing is said of it. */
CREATE OR REPLACE FUNCTION hurt_prompt_done(p_match uuid, p_player uuid) RETURNS void AS $$
DECLARE r uuid;
BEGIN
  FOR r IN SELECT n.id FROM notification n WHERE n.subject_person_id = p_player AND n.subject_kind = 'match' AND n.subject_id = p_match
              AND n.kind = 'welfare' AND n.required_capability = 'medical.status.read' AND n.retracts_id IS NULL AND n.retracted_at IS NULL ORDER BY n.id LOOP
    PERFORM notification_retract(r, 'correction', false);
  END LOOP;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Make the notices of one match agree with its log. `p_new` is a retirement just taken, `p_off` when it was: that one
 * is told, and no other. For every boy who has retired hurt in it: he stands retired and nobody has said since he came
 * off, or his notices are taken back.
 */
CREATE OR REPLACE FUNCTION hurt_prompt_settle(p_match uuid, p_new text, p_off timestamptz) RETURNS void AS $$
DECLARE m match%ROWTYPE; r record; t record; v uuid; v_all integer;
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  FOR r IN
    WITH log AS MATERIALIZED (
      SELECT b.innings, b.seq, b.kind, b.idempotency_key, b.server_ts, lower(b.payload ->> 'batter') AS off,
             ARRAY[b.striker_id::text, b.non_striker_id::text, lower(b.payload ->> 'striker'), lower(b.payload ->> 'nonStriker')] AS came_in,
             -- As ball_event_live has it: not voided, and not gone by an approved correction.
             NOT EXISTS (SELECT 1 FROM ball_event v WHERE v.match_id = b.match_id AND v.kind = 'void' AND v.payload ->> 'target' = b.idempotency_key AND NOT v.payload ? 'replacement')
               AND NOT EXISTS (SELECT 1 FROM ball_event_rejudged j WHERE j.match_id = b.match_id AND j.seq = b.seq AND j.standing ? 'gone') AS counts
        FROM ball_event b
       WHERE b.match_id = p_match
         AND (b.kind = 'batters' OR (b.kind = 'retire' AND b.ball_type IS DISTINCT FROM 'W' AND b.payload ->> 'reason' = 'hurt'))
    )
    SELECT p.id AS boy, p.school_id, s.idempotency_key AS key,
           -- When he came off: for the one just taken, however long the pad kept it; for one before it, when it came in.
           CASE WHEN s.idempotency_key = p_new THEN p_off ELSE s.server_ts END AS since,
           -- How many times he has gone off hurt, as it stands: sent twice with no coming in between is once.
           (SELECT count(DISTINCT (o.innings, coalesce((SELECT max(i.seq) FROM log i WHERE i.kind = 'batters' AND i.counts AND i.innings = o.innings AND i.seq < o.seq AND o.off = ANY (i.came_in)), 0)))
              FROM log o WHERE o.kind = 'retire' AND o.counts AND o.off = p.id::text) AS times
      FROM player p LEFT JOIN LATERAL (
        SELECT o.* FROM log o WHERE o.kind = 'retire' AND o.off = p.id::text AND o.counts
           AND NOT EXISTS (SELECT 1 FROM log i WHERE i.kind = 'batters' AND i.counts AND i.innings = o.innings AND i.seq > o.seq AND o.off = ANY (i.came_in))
         ORDER BY o.innings DESC, o.seq DESC LIMIT 1) s ON true
     -- By his key, not his text: a name typed on the pad is no key.
     WHERE p.id = ANY (ARRAY(SELECT CASE WHEN o.off ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN o.off::uuid END FROM log o WHERE o.kind = 'retire'))
     ORDER BY p.id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('hurt_off:' || p_match || r.boy, 0));     -- hurt_off_say()'s
    IF r.key IS NULL OR EXISTS (SELECT 1 FROM hurt_off h WHERE h.match_id = p_match AND h.player_id = r.boy
                                   AND (h.received_at >= r.since OR (h.back_at IS NULL AND (h.ended_at IS NULL OR h.ended_at >= r.since)))) THEN
      PERFORM hurt_prompt_done(p_match, r.boy);
    ELSIF r.key IS DISTINCT FROM p_new THEN
      -- He had walked back in, and that has been undone: what each of them was told is so again.
      FOR v IN SELECT DISTINCT ON (n.recipient_id) n.id FROM notification n
                WHERE n.subject_person_id = r.boy AND n.subject_kind = 'match' AND n.subject_id = p_match AND n.kind = 'welfare'
                  AND n.required_capability = 'medical.status.read' AND n.retracts_id IS NULL AND n.retracted_at >= r.since AND n.expires_at > now()
                  AND NOT EXISTS (SELECT 1 FROM notification k WHERE k.subject_person_id = r.boy AND k.subject_kind = 'match' AND k.subject_id = p_match AND k.kind = 'welfare'
                                     AND k.required_capability = 'medical.status.read' AND k.retracts_id IS NULL AND k.retracted_at IS NULL AND k.recipient_id = n.recipient_id)
                ORDER BY n.recipient_id, n.published_at DESC, n.id LOOP
        PERFORM notification_unretract(v);
      END LOOP;
    ELSIF m.status IN ('scheduled', 'live') AND m.promoted_from IS NULL   -- live from its first ball
      AND sa_today() BETWEEN sa_date(m.starts_at) AND greatest(sa_date(m.starts_at), sa_date(fixture_ends_at(m.starts_at, m.sport, m.format, m.overs) - interval '1 second')) THEN
      FOR t IN
        SELECT DISTINCT a.person_id, e.team || ' v ' || e.other AS sides
          FROM match_squad q
          CROSS JOIN LATERAL (SELECT CASE WHEN q.side = 'home' THEN m.school_id ELSE m.away_school_id END AS school,
                                     CASE WHEN q.side = 'home' THEN m.team_code ELSE m.away_team_code END AS team,
                                     CASE WHEN q.side = 'home' THEN m.opponent ELSE coalesce(fixture_side_label(m.school_id, m.team_code), 'the other side') END AS other) e
          JOIN role_assignment a ON a.school_id = e.school AND a.role IN ('coach', 'assistantcoach', 'teammanager') AND a.active
                                AND (a.team_code   IS NULL OR a.team_code = e.team)
                                AND (a.fixture_id  IS NULL OR a.fixture_id = m.id)
                                AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
                                AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
                                AND (a.expires_at  IS NULL OR a.expires_at  >  now())
                                AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
          JOIN app_user u ON u.id = a.person_id AND u.active
         WHERE q.match_id = m.id AND q.player_id = r.boy AND NOT q.withdrawn AND e.school = r.school_id AND e.team IS NOT NULL
           AND NOT person_is_pupil(a.person_id) AND feature_enabled('injuries', e.school, a.person_id)
      LOOP
        -- The same retirement sent again: the one that stands is left, and one taken back returns. A boy who has come
        -- in to bat since and is hurt a second time is told afresh, with its own time; three a person about a boy, at most.
        SELECT n.id, count(*) OVER () INTO v, v_all FROM notification n WHERE n.subject_person_id = r.boy AND n.subject_kind = 'match' AND n.subject_id = m.id AND n.kind = 'welfare'
           AND n.required_capability = 'medical.status.read' AND n.retracts_id IS NULL AND n.recipient_id = t.person_id AND n.expires_at > now()
         ORDER BY n.retracted_at IS NOT NULL, n.published_at DESC, n.id LIMIT 1;
        IF FOUND AND v_all >= least(r.times, 3) THEN PERFORM notification_unretract(v); CONTINUE; END IF;
        IF FOUND THEN PERFORM notification_retract(v, 'correction', false); END IF;
        INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability, is_public,
                                  subject_kind, subject_id, subject_person_id, recipient_id, expires_at)
        VALUES (r.school_id, 'school', 'welfare', 'high', 'A batter came off hurt',
                player_name_apart(r.boy) || ' retired hurt at ' || to_char(p_off AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') || '. '
                  || t.sides || ', ' || to_char(p_off AT TIME ZONE 'Africa/Johannesburg', 'Dy FMDD Mon')
                  || '. Nothing has been recorded, and his parents haven''t been told. If he is hurt, say so.',
                'medical.status.read', false, 'match', m.id, r.boy, t.person_id, (sa_today() + 1)::timestamp AT TIME ZONE 'Africa/Johannesburg');
      END LOOP;
    END IF;
  END LOOP;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The ball log took a retirement, somebody coming in, or an undo. */
CREATE OR REPLACE FUNCTION hurt_prompt_watch() RETURNS trigger AS $$
DECLARE v_held interval; v_behind text := coalesce(current_setting('app.sender_behind_ms', true), '');
BEGIN
  -- How long the pad kept it: by its own clock, put right by how far that is behind ours.
  v_held := greatest(now() - NEW.client_ts - make_interval(secs => CASE WHEN v_behind ~ '^-?[0-9]{1,12}$' THEN v_behind::numeric / 1000 ELSE 0 END), interval '0');
  PERFORM hurt_prompt_settle(NEW.match_id,
    CASE WHEN NEW.kind = 'retire' AND v_held < interval '1 hour' AND NEW.device_id NOT LIKE 'scorebook:%' THEN NEW.idempotency_key END, now() - v_held);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A ball is never lost for want of a notice.
  RAISE WARNING 'hurt: a ball was saved without its notice (%)', SQLSTATE;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET lock_timeout = '2s';   -- nor kept waiting for one
CREATE OR REPLACE TRIGGER ball_event_hurt_prompt AFTER INSERT ON ball_event FOR EACH ROW
  WHEN (NEW.kind IN ('retire', 'batters', 'void')) EXECUTE FUNCTION hurt_prompt_watch();

-- ── 3 · The three bodies ───────────────────────────────────────────
DO $edits$
DECLARE h record; i integer; v_def text; v_src text; v_acl text;
BEGIN
  FOR h IN SELECT * FROM (VALUES
      ('ground_strip_list(uuid)', 'f3bef5b2eea8cb5ccf641a3c3a402b3a', 'abba8568630c305406b4b03fe8efc815', ARRAY[
        $a$app_can('team.training.run', x.id, '*', nil, nil) AS runs$a$,
        $b$app_can('team.training.run', x.id, '*', nil, nil) OR assistant_coach_here(x.id, '*', NULL) AS runs$b$]),
      ('hurt_off_say(uuid,uuid,uuid,text,bigint)', 'a5ca38e263b29b8d72d2e8bfc3324834', '869811e9c20488939f9431833d67075a', ARRAY[
        $a$(app_can('team.select', m.school_id, m.team_code, nil, m.id)
                             OR (m.away_school_id IS NOT NULL AND app_can('team.select', m.away_school_id, m.away_team_code, nil, m.id)))$a$,
        $b$(hurt_off_says(m.school_id, m.team_code, m.id)
                             OR (m.away_school_id IS NOT NULL AND hurt_off_says(m.away_school_id, m.away_team_code, m.id)))$b$,
        $a$NOT app_can('team.select', v_school, v_team, nil, m.id) THEN$a$,
        $b$NOT hurt_off_says(v_school, v_team, m.id) THEN$b$,
        $a$THEN PERFORM hurt_off_tell(h.id, p_word); END IF;$a$,
        $b$THEN PERFORM hurt_off_tell(h.id, p_word); END IF;
  -- db/235: said, so nobody is asked any longer.
  IF p_word = 'off' AND coalesce(v_code, 'already') = 'already' THEN PERFORM hurt_prompt_done(p_match, p_player); END IF;$b$]),
      ('hurt_off_list(uuid)', '17b306ffa12e59fb5f1f803a54d9c011', 'fa796845ae4fecc0d15f1d3f8256a8ae', ARRAY[
        $a$CASE WHEN w.picks AND NOT w.medical$a$, $b$CASE WHEN (w.picks OR w.own) AND NOT w.medical$b$,
        $a$app_user_id() = ANY (q.who) AS heads) w$a$,
        $b$app_user_id() = ANY (q.who) AS heads,
      -- db/235: what he said himself, to an assistant coach.
      h.recorded_by = app_user_id() AND assistant_coach_here(h.school_id, h.team_code, h.match_id) AND NOT app_is_platform_wide() AS own) w$b$,
        $a$(w.looks OR w.picks OR w.heads OR$a$, $b$(w.looks OR w.picks OR w.heads OR w.own OR$b$])
      ) x(fn, was, mine, pairs) LOOP
    -- db/236's one word in hurt_off_list() is taken out first, so this file pasted again after it knows its own body.
    SELECT md5(regexp_replace(btrim(replace(p.prosrc, 't.player_id = player_kept(h.player_id)', 't.player_id = h.player_id')), '\s+', ' ', 'g')), p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = h.fn::regprocedure;
    CONTINUE WHEN v_src = h.mine;                           -- a second paste
    IF v_src <> h.was THEN RAISE EXCEPTION 'db/235: % is neither the earlier file''s nor this one''s (%); read what changed it before pasting', h.fn, v_src; END IF;
    v_def := pg_get_functiondef(h.fn::regprocedure);
    FOR i IN 1 .. array_length(h.pairs, 1) / 2 LOOP
      IF length(v_def) - length(replace(v_def, h.pairs[2 * i - 1], '')) <> length(h.pairs[2 * i - 1]) THEN RAISE EXCEPTION 'db/235: % does not hold piece % once', h.fn, i; END IF;
      v_def := replace(v_def, h.pairs[2 * i - 1], h.pairs[2 * i]);
    END LOOP;
    EXECUTE v_def;
    SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO v_src FROM pg_proc p
     WHERE p.oid = h.fn::regprocedure AND p.prosecdef AND p.proacl::text IS NOT DISTINCT FROM v_acl;
    IF v_src IS DISTINCT FROM h.mine THEN RAISE EXCEPTION 'db/235: % is not this file''s body (%), or lost its rights', h.fn, v_src; END IF;
  END LOOP;
END $edits$;

-- ── Who may call what: nobody but the owner ───────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  own constant text[] := ARRAY['assistant_coach_here(uuid,text,uuid)', 'hurt_off_says(uuid,text,uuid)', 'hurt_prompt_done(uuid,uuid)',
    'hurt_prompt_settle(uuid,text,timestamptz)', 'hurt_prompt_watch()'];
BEGIN
  FOREACH f IN ARRAY own LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee <> p.proowner) THEN
      RAISE EXCEPTION 'db/235: % is not a pinned definer for its owner alone', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
