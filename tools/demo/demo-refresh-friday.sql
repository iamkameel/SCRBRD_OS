-- ══════════════════════════════════════════════════════════════════
--  The demo refresh for Friday 4 December 2026 (Kameel's choice, 3 Dec).
--  NOT a migration and NOT for production.
-- ══════════════════════════════════════════════════════════════════
--
-- Pasted on scrbrd-demo's SQL Editor AFTER db/182, db/183 and
-- check-book-friday.sql, on a database that holds the demo cast
-- (tools/demo-cast.mjs and its second part) and the demo season. One
-- transaction. It refuses to run outside the demo, without the cast and the
-- season's fixtures, or twice. Every person and school it adds is invented,
-- every address is @example.invalid, and no post names a pupil.
--
-- WHAT IT DOES
--   A  the calendar   the eleven demo-season fixtures still `scheduled` but
--                     dated 9-20 November move to Sat 5 Dec - Sat 20 Feb 2027
--                     (none from 12 Dec to 15 Jan, the schools' break). Their
--                     minibus trips move with them. The 1XI match `live` since
--                     7 November moves to today, Fri 4 Dec 09:30, beside
--                     Friday's 14:00 fixture (8bb50f55, untouched). Only its
--                     start (and its trip) moves: its 215 balls keep their
--                     7 November times, because the ball log is append-only.
--                     The app's own triggers run on the moves: a family whose
--                     availability answer was for the old date is asked again
--                     (as when a director re-dates a fixture), and a lift
--                     offer on a moved fixture asks its driver to confirm.
--   B  the result     two finished Westville home results, each a copy of a
--      flow           real finished demo match's balls (the U16A of 8 Oct and
--                     the 2XI of 10 Oct) under a new fixture, with
--                     official.wes appointed umpire (a fixture-scoped
--                     official assignment and an umpire duty, as
--                     check-book-friday.sql does):
--                     (1) 2XI v Kearsney 2XI, finished about three hours
--                         before the paste (Thu 3 Dec, 14:30 start at the
--                         latest), confirmed by the umpire half an hour after
--                         it finished: awaiting the director's acknowledgement.
--                     (2) U16A v Kearsney U16A, Mon 30 Nov 14:30, confirmed by
--                         the umpire that evening, not acknowledged: Pending
--                         to staff since Wed 2 Dec, and reminded.
--                     The umpire's door (match_confirmable(), asked as him)
--                     must say yes first; the confirmation is then written as
--                     match_result_confirm() writes it, with the time of
--                     the evening it happened (the door stamps the paste's).
--   C  news           five Westville posts, 20 Nov - 4 Dec, by the cast's
--                     coaches, director of sport and media officer, as
--                     POST /api/news writes them. No pupil is named.
--   D  schools        Hilton College filled to two sides of fifteen (1XI and
--                     U15A); a fourth school, Mistbelt Valley College
--                     (invented), with 1XI and U15A squads of fifteen and a
--                     director of sport (dos.mvc@example.invalid); Mistbelt
--                     Valley's 1XI entered in the KZN Schools T20 League; three
--                     finished league fixtures (HIL v KEA 14 Nov, HIL v MVC
--                     21 Nov, WES v MVC 28 Nov), each a copy of a real demo
--                     league match's balls with the players mapped onto the
--                     new sides by squad number, confirmed by the league's
--                     organiser (league@) through match_result_confirm().
--   E  every role     (asked by the lead for Kameel, 3 Dec) six WES 1XI boys'
--                     guardians name the KZN union on the passport consent,
--                     four also opt in to scouting (scout.wes@, selector.kzn@);
--                     three parent lifts, Sat 5 Dec out and back and Wed 9 Dec,
--                     four seats confirmed and one asked (parent.001@ has one of
--                     each); the groundsman's report on Westville Main today
--                     and a closure on 7-8 Dec (facilities.wes@); two kit lines
--                     and two issues to 1XI boys. All through the app's doors.
--
-- HOW IT WRITES
--   As the owner (the SQL Editor's role) where the app has no door the demo
--   could use today: re-dating, the school and its players (as the seed and
--   the 330 load do), the ball copies (the log is the pad's; the demo season
--   was written the same way) and the umpire's appointment (as
--   check-book-friday.sql). Through the app's doors, as scrbrd_app under the
--   person whose job it is, everywhere else: enrol_person() for the new
--   director of sport, match_confirmable() for the umpire,
--   match_result_confirm() for the league, the news posts as their authors.
--
-- Copied balls fire the app's own triggers as a scored match does
-- (milestones, records, the "match decided" notices): the copies are new
-- matches, and the figures they repeat are invented boys' figures.

BEGIN;

-- ── 0 · The guards, as the owner ───────────────────────────────────
DO $guard$
DECLARE
  WES uuid := '22222222-2222-2222-2222-222222222222';
  KEA uuid := '33333333-3333-3333-3333-333333333333';
  HIL uuid := '11111111-1111-1111-1111-111111111111';
  e text; v uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_user WHERE email = 'scorer@example.invalid')
     OR NOT EXISTS (SELECT 1 FROM app_user WHERE id = '88888888-0000-0000-0000-000000000014' AND email = 'platform@example.invalid' AND active) THEN
    RAISE EXCEPTION 'This is not the demo database (the seeded demo accounts are missing). Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM app_user WHERE email NOT LIKE '%@example.invalid') THEN
    RAISE EXCEPTION 'This database holds a real person''s account, so it is not the demo copy. Nothing was changed.';
  END IF;
  IF to_regclass('match_check_book') IS NULL OR to_regprocedure('match_umpire_is(uuid,uuid)') IS NULL
     OR to_regclass('match_completion') IS NULL THEN
    RAISE EXCEPTION 'Paste db/182 and db/183 first. Nothing was changed.';
  END IF;
  FOREACH e IN ARRAY ARRAY['official.wes@example.invalid', 'dos.wes@example.invalid', 'scorer1.wes@example.invalid',
                           'coach.wes.1xi@example.invalid', 'coach.wes.u16a@example.invalid', 'media.wes@example.invalid',
                           'dos.kea@example.invalid', 'league@example.invalid', 'sarah@example.invalid'] LOOP
    IF NOT EXISTS (SELECT 1 FROM app_user WHERE email = e AND active) THEN
      RAISE EXCEPTION 'The demo cast is not here (% is missing). Nothing was changed.', e;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM school WHERE code = 'MVC') THEN
    RAISE EXCEPTION 'The demo refresh is already here (Mistbelt Valley College exists). Nothing was changed.';
  END IF;
  -- A: the season's fixtures, by their demo ids, as they stand on 3 Dec.
  FOREACH v IN ARRAY ARRAY['de5e0000-0000-4000-a000-000000000202', 'de5e0000-0000-4000-a000-000000000203',
                           'de5e0000-0000-4000-a000-000000000204', 'de5e0000-0000-4000-a000-000000000205',
                           'de5e0000-0000-4000-a000-000000000206', 'de5e0000-0000-4000-a000-000000000207',
                           '4e0cba1a-5a8a-4122-b797-b6fb50719707', 'b7d6042d-db3a-49c2-b3c0-0fa6c4783403',
                           'fe52c846-611f-48e7-8e6b-6fce99db5c4c', 'adf421b5-0ef9-45b2-86e9-265a64d0621b',
                           '9a37ddfa-9e91-4539-baa5-e7114a093c38']::uuid[] LOOP
    IF NOT EXISTS (SELECT 1 FROM match WHERE id = v AND status = 'scheduled' AND starts_at < '2026-12-01') THEN
      RAISE EXCEPTION 'Fixture % is not a past scheduled fixture of the demo season. Nothing was changed.', v;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM match WHERE id = 'de5e0000-0000-4000-a000-000000000201' AND status = 'live') THEN
    RAISE EXCEPTION 'The live 1XI match (de5e…201) is not live. Nothing was changed.';
  END IF;
  -- B and D: the finished, official matches whose balls are copied.
  FOREACH v IN ARRAY ARRAY['cd4fe829-6fe9-4685-afc6-ee7b3d329d8f', 'af7ab6f0-81ed-40b3-9730-bbb9d6dd99f9',
                           'de5e0000-0000-4000-a000-000000000103', 'b4d95657-1668-4dd5-87e0-945299c5d1c4',
                           'de5e0000-0000-4000-a000-000000000110']::uuid[] LOOP
    IF NOT EXISTS (SELECT 1 FROM match WHERE id = v AND status = 'complete')
       OR coalesce(result_confirm_blocker(v), '') <> 'already_official'
       OR NOT EXISTS (SELECT 1 FROM ball_event WHERE match_id = v) THEN
      RAISE EXCEPTION 'Match % is not a finished, official, scored match. Nothing was changed.', v;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM competition WHERE id = '99999999-0000-0000-0000-000000000001')
     OR (SELECT count(*) FROM competition_entrant WHERE competition_id = '99999999-0000-0000-0000-000000000001'
          AND status = 'accepted' AND school_id IN (WES, KEA, HIL) AND team_code = '1XI') <> 3 THEN
    RAISE EXCEPTION 'The KZN Schools T20 League does not hold Westville, Kearsney and Hilton. Nothing was changed.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ground WHERE id = 'de5e0000-0000-4000-a000-000000000a01')
     OR NOT EXISTS (SELECT 1 FROM ground WHERE id = 'ffffffff-0000-0000-0000-000000000001')
     OR NOT EXISTS (SELECT 1 FROM ground WHERE id = 'ffffffff-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'A demo ground is missing (Westville Main, Kearsney Main, Gordon Sherwood Oval). Nothing was changed.';
  END IF;
END $guard$;

-- scrbrd_app, the API's own role, for the writes that go through the app's
-- doors (the cast's file grants it the same way; Postgres 16 needs SET).
DO $grant$
BEGIN
  EXECUTE format('GRANT scrbrd_app TO %I WITH SET TRUE', current_user);
EXCEPTION
  WHEN duplicate_object OR invalid_grant_operation THEN NULL;
  WHEN syntax_error THEN EXECUTE format('GRANT scrbrd_app TO %I', current_user);
END $grant$;

-- What one block hands the next (gone at COMMIT).
CREATE TEMP TABLE _dr (k text PRIMARY KEY, v uuid, t text) ON COMMIT DROP;
GRANT ALL ON _dr TO scrbrd_app;

-- ── The copy of a finished match under a new fixture (B and D) ──────
-- The new fixture gets the source's squads, balls (times moved by the same
-- shift as the start, keys new, players mapped side by side onto the new
-- sides by batting order against squad number, among the boys registered to
-- play (match_squad_is_registered() refuses any other); a side that is the same
-- school and team keeps its own boys), toss, panel officials (not the
-- linked duties), both sides' publication and the scorer's "finalised" line.
-- The toss goes in before the balls: the database refuses a toss once a
-- delivery is recorded.
-- It is finished (status complete), and its completion is the copied last
-- ball's time. Returns the new fixture.
CREATE FUNCTION pg_temp.dr_clone(p_src uuid, p_home uuid, p_home_team text, p_away uuid, p_away_team text,
                                 p_ground uuid, p_start timestamptz, p_comp uuid, p_scorer uuid, p_tag text)
RETURNS uuid LANGUAGE plpgsql AS $clone$
DECLARE
  s match%ROWTYPE; m uuid; v_shift interval; v_home_by uuid; v_away_by uuid; v_away_label text;
  v_end timestamptz; n integer; r record;
BEGIN
  SELECT * INTO s FROM match WHERE id = p_src;
  v_shift := p_start - s.starts_at;
  SELECT a.person_id INTO v_home_by FROM role_assignment a
   WHERE a.role = 'directorofsport' AND a.school_id = p_home AND a.active ORDER BY a.created_at LIMIT 1;
  SELECT a.person_id INTO v_away_by FROM role_assignment a
   WHERE a.role = 'directorofsport' AND a.school_id = p_away AND a.active ORDER BY a.created_at LIMIT 1;
  v_home_by := coalesce(v_home_by, p_scorer); v_away_by := coalesce(v_away_by, v_home_by);

  INSERT INTO match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at,
                     sport, format, overs, status, competition_id, capture_profile)
  VALUES (p_home, p_home_team, p_away, p_away_team, 'pending', p_ground, p_start,
          s.sport, s.format, s.overs, 'scheduled', p_comp, s.capture_profile)
  RETURNING id, opponent INTO m, v_away_label;

  -- The players, side by side.
  CREATE TEMP TABLE IF NOT EXISTS _dr_map (old uuid, new uuid, old_name text, new_name text, side text,
                                           batting_no smallint, twelfth boolean, withdrawn boolean) ON COMMIT DROP;
  DELETE FROM _dr_map;
  INSERT INTO _dr_map
  SELECT q.player_id, coalesce(CASE WHEN (x.src_school, x.src_team) = (x.tgt_school, x.tgt_team) THEN q.player_id END, t.id),
         op.full_name, coalesce(t.full_name, op.full_name), q.side, q.batting_no, q.twelfth, q.withdrawn
    FROM (VALUES ('home', s.school_id, s.team_code, p_home, p_home_team),
                 ('away', s.away_school_id, s.away_team_code, p_away, p_away_team)) x(side, src_school, src_team, tgt_school, tgt_team)
    JOIN LATERAL (SELECT sq.*, row_number() OVER (ORDER BY sq.batting_no NULLS LAST, sq.player_id) AS rn
                    FROM match_squad sq WHERE sq.match_id = p_src AND sq.side = x.side) q ON true
    JOIN player op ON op.id = q.player_id
    LEFT JOIN LATERAL (SELECT pl.id, pl.full_name FROM player pl
                        WHERE pl.school_id = x.tgt_school AND pl.team_code = x.tgt_team
                          AND (x.src_school, x.src_team) <> (x.tgt_school, x.tgt_team)
                          AND (SELECT g.registration_state FROM player_guardian_status g WHERE g.player_id = pl.id) = 'active'
                        ORDER BY pl.squad_no NULLS LAST, pl.id OFFSET q.rn - 1 LIMIT 1) t ON true;
  IF EXISTS (SELECT 1 FROM _dr_map WHERE new IS NULL) THEN
    RAISE EXCEPTION '%: the new side has too few players for the copied squad. Nothing was changed.', p_tag;
  END IF;
  INSERT INTO match_squad (match_id, player_id, side, batting_no, twelfth, withdrawn, selected_by, selected_at)
  SELECT m, new, side, batting_no, twelfth, withdrawn, CASE side WHEN 'home' THEN v_home_by ELSE v_away_by END,
         p_start - interval '2 days'
    FROM _dr_map;

  -- The toss, before the first ball (match_toss_before_first_ball() refuses
  -- one after it). The only row copied here that a trigger ties to the balls.
  INSERT INTO match_toss (match_id, school_id, won_by, decision, called_by, called_at)
  SELECT m, p_home, t.won_by, t.decision, NULL, t.called_at + v_shift FROM match_toss t WHERE t.match_id = p_src;

  -- The balls.
  INSERT INTO ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq,
                          client_ts, server_ts, kind, ball_type, value, shot, contact, trajectory, seg, zone,
                          striker_id, non_striker_id, bowler_id, dismissed_id, dismissal, payload, recovered,
                          theta, radius, placement_source, placement_null, close_position, capture_profile, fingerprint)
  SELECT m, p_home, b.seq, b.epoch, b.innings, p_scorer, 'demo-refresh-pad', p_tag || '-' || b.seq, b.seq,
         b.client_ts + v_shift, b.server_ts + v_shift, b.kind, b.ball_type, b.value, b.shot, b.contact, b.trajectory, b.seg, b.zone,
         coalesce((SELECT d.new FROM _dr_map d WHERE d.old = b.striker_id), b.striker_id),
         coalesce((SELECT d.new FROM _dr_map d WHERE d.old = b.non_striker_id), b.non_striker_id),
         coalesce((SELECT d.new FROM _dr_map d WHERE d.old = b.bowler_id), b.bowler_id),
         coalesce((SELECT d.new FROM _dr_map d WHERE d.old = b.dismissed_id), b.dismissed_id),
         b.dismissal, pg_temp.dr_payload(b.payload, b.kind, p_tag || '-' || b.seq, p_home_team, v_away_label),
         b.recovered, b.theta, b.radius, b.placement_source, b.placement_null, b.close_position, b.capture_profile, ''
    FROM ball_event b WHERE b.match_id = p_src ORDER BY b.seq;
  -- Every boy on the copied log is on the new team sheet.
  SELECT count(*) INTO n FROM ball_event b
   CROSS JOIN LATERAL (VALUES (b.striker_id), (b.non_striker_id), (b.bowler_id), (b.dismissed_id)) p(id)
   WHERE b.match_id = m AND p.id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM match_squad q WHERE q.match_id = m AND q.player_id = p.id);
  IF n > 0 THEN RAISE EXCEPTION '%: % copied deliveries name a boy who is not on the new team sheet. Nothing was changed.', p_tag, n; END IF;

  UPDATE match SET status = 'complete' WHERE id = m;
  SELECT max(server_ts) INTO v_end FROM ball_event WHERE match_id = m;
  UPDATE match_completion SET completed_at = v_end WHERE match_id = m;

  INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, official_id, panel, appointed_by, appointed_at)
  SELECT m, p_home, o.duty, o.person_name, NULL, o.official_id, o.panel, v_home_by, p_start - interval '3 days'
    FROM match_official o WHERE o.match_id = p_src AND o.person_id IS NULL AND NOT o.withdrawn;
  INSERT INTO fixture_publication (match_id, side, school_id, team_code, published, set_by, set_at)
  VALUES (m, 'home', p_home, p_home_team, true, v_home_by, p_start - interval '7 days'),
         (m, 'away', p_away, p_away_team, true, v_away_by, p_start - interval '7 days');
  SELECT * INTO r FROM match_result_compute(m);
  INSERT INTO scoring_audit (match_id, school_id, event, actor_id, detail, at)
  VALUES (m, p_home, 'match_finalised', p_scorer,
          jsonb_build_object('headSeq', match_head_seq(m), 'outcome', r.outcome, 'resultHash', r.result_hash), v_end);
  RETURN m;
END $clone$;

-- One copied event's payload: the boys mapped wherever the pad wrote them
-- (an id, or a name as a whole JSON string: a squad's names, a catch's
-- fielder), its own key, and an innings' start naming the new sides (home:
-- the team code; away: the fixture's label), batting as the copied innings
-- did. Names go through a placeholder, so a new name that happens to be an
-- old one is not mapped twice.
CREATE FUNCTION pg_temp.dr_payload(p jsonb, p_kind text, p_key text, p_home_label text, p_away_label text)
RETURNS jsonb LANGUAGE plpgsql AS $pl$
DECLARE t text := p::text; d record; j jsonb; v_home_bats boolean;
BEGIN
  FOR d IN SELECT row_number() OVER (ORDER BY old) AS i, * FROM _dr_map WHERE old <> new LOOP
    t := replace(t, d.old::text, d.new::text);
    t := replace(t, to_jsonb(d.old_name)::text, '"@@dr' || d.i || '@@"');
  END LOOP;
  FOR d IN SELECT row_number() OVER (ORDER BY old) AS i, * FROM _dr_map WHERE old <> new LOOP
    t := replace(t, '"@@dr' || d.i || '@@"', to_jsonb(d.new_name)::text);
  END LOOP;
  j := t::jsonb;
  IF j ? 'id' THEN j := j || jsonb_build_object('id', p_key); END IF;
  IF p_kind = 'innings_start' THEN
    v_home_bats := EXISTS (SELECT 1 FROM _dr_map WHERE side = 'home' AND new::text = j->'squad'->0->>'id');
    j := j || jsonb_build_object(
      'battingTeam', CASE WHEN v_home_bats THEN p_home_label ELSE p_away_label END,
      'teamKey', CASE WHEN v_home_bats THEN p_home_label ELSE p_away_label END,
      'bowlingTeam', CASE WHEN v_home_bats THEN p_away_label ELSE p_home_label END,
      'bowlingTeamKey', CASE WHEN v_home_bats THEN p_away_label ELSE p_home_label END);
  END IF;
  RETURN j;
END $pl$;


-- ── D (first half) · Hilton's two sides filled, and a fourth school ──
-- As the seed and the 330 load write a school and its boys: the school, its
-- ground, each boy's player row, and the team membership its trigger records
-- (dated 15 January, as Hilton's are). Every name is invented, built from
-- two lists, no two alike.
DO $schools$
DECLARE
  HIL uuid := '11111111-1111-1111-1111-111111111111';
  MVC uuid;
  FIRST text[] := ARRAY['Aiden','Bongani','Caleb','Daniel','Ethan','Fezile','Gareth','Hamish','Imraan','Jabu',
                        'Keegan','Liam','Mpho','Nathan','Owen','Pieter','Riaan','Sizwe','Thabo','Uthman',
                        'Vusi','Warren','Xolani','Yusuf','Zane','Andile','Brandon','Cameron','Devin','Ewan',
                        'Lwazi','Kyle','Ruan','Sipho','Tristan','Luyanda','Matthew','Neo','Ross','Siya','Jordan'];
  LAST text[] := ARRAY['Abrahams','Botha','Cassim','Dube','Engelbrecht','Fourie','Gumede','Hendricks','Ismail','Jacobs',
                       'Khumalo','Louw','Mahlangu','Naidoo','Oosthuizen','Pretorius','Qwabe','Rossouw','Shezi','Tshabalala',
                       'Visser','Williams','Xaba','Zwane','Moodley','Ngcobo','Steyn','Coetzee','Pillay','Mkhize','Hlongwane'];
  -- By squad number: openers and middle order, a keeper at 6, all-rounders, bowlers.
  ROLES text[] := ARRAY['batter','batter','batter','allrounder','batter','keeper','allrounder','allrounder',
                        'bowler','bowler','bowler','bowler','batter','allrounder','bowler'];
  s record; k integer := 0; sq integer; n integer := 0;
  pid uuid; v_surname text; v_parent uuid; v_assign uuid;
  v_platform uuid := '88888888-0000-0000-0000-000000000014';
  v_hil_office uuid := (SELECT a.person_id FROM role_assignment a JOIN app_user u ON u.id = a.person_id
                         WHERE a.role = 'schooladmin' AND a.school_id = '11111111-1111-1111-1111-111111111111' AND a.active
                         ORDER BY u.email LIMIT 1);
BEGIN
  INSERT INTO school (code, name, kind, province) VALUES ('MVC', 'Mistbelt Valley College', 'school', 'KwaZulu-Natal')
  RETURNING id INTO MVC;
  INSERT INTO _dr VALUES ('school.mvc', MVC);
  INSERT INTO ground (school_id, name) VALUES (MVC, 'Mistbelt Valley Oval');
  PERFORM set_config('app.effective_on', '2026-01-15', true);
  FOR s IN SELECT * FROM (VALUES (HIL, 'HIL', '1XI', 'Hilton', v_hil_office), (HIL, 'HIL', 'U15A', 'Hilton', v_hil_office),
                                 (MVC, 'MVC', '1XI', 'Howick', v_platform), (MVC, 'MVC', 'U15A', 'Howick', v_platform)) v(school, code, team, town, verifier) LOOP
    FOR sq IN 1..15 LOOP
      CONTINUE WHEN EXISTS (SELECT 1 FROM player p WHERE p.school_id = s.school AND p.team_code = s.team AND p.squad_no = sq);
      k := k + 1;
      INSERT INTO player (school_id, team_code, full_name, squad_no, playing_role, batting_style, bowling_arm, bowling_style,
                          born, hometown)
      VALUES (s.school, s.team, FIRST[1 + (k * 7) % 41] || ' ' || LAST[1 + (k * 11) % 31], sq, ROLES[sq],
              CASE WHEN k % 4 = 0 THEN 'L' ELSE 'R' END,
              CASE WHEN ROLES[sq] IN ('bowler', 'allrounder') THEN CASE WHEN k % 5 = 0 THEN 'L' ELSE 'R' END END,
              CASE WHEN ROLES[sq] IN ('bowler', 'allrounder') THEN (ARRAY['F','M','S'])[1 + k % 3] END,
              CASE WHEN s.team = '1XI' THEN date '2008-09-01' + (k * 53) % 570 ELSE date '2012-01-10' + (k * 37) % 350 END,
              s.town)
      RETURNING id, split_part(full_name, ' ', 2) INTO pid, v_surname;
      -- His parent, as the 330 load writes every boy's: an account, the
      -- guardian assignment at the school, the link verified by the school
      -- (Hilton's office; the platform for the new school, which has none yet)
      -- and the consent given at the current terms (popia-2026-01). A minor
      -- is selected only with this (match_squad_is_registered()).
      INSERT INTO app_user (school_id, email, name, role)
      VALUES (s.school, 'parent.' || lower(s.code) || '.' || lower(s.team) || '.' || lpad(sq::text, 2, '0') || '@example.invalid',
              'Parent ' || v_surname, 'guardian')
      RETURNING id INTO v_parent;
      INSERT INTO role_assignment (person_id, role, school_id) VALUES (v_parent, 'guardian', s.school) RETURNING id INTO v_assign;
      INSERT INTO assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                      consent_state, consent_version, consent_at)
      VALUES (v_assign, pid, 'parent', 'verified', s.verifier, now(), 'granted', 'popia-2026-01', now());
      n := n + 1;
    END LOOP;
  END LOOP;
  PERFORM set_config('app.effective_on', '', true);
  IF (SELECT count(*) FROM player WHERE school_id IN (HIL, MVC) AND team_code IN ('1XI', 'U15A')) <> 60
     OR (SELECT count(*) FROM team_membership t JOIN player p ON p.id = t.player_id
          WHERE p.school_id IN (HIL, MVC) AND p.team_code IN ('1XI', 'U15A') AND t.left_on IS NULL AND t.team_code = p.team_code) <> 60 THEN
    RAISE EXCEPTION 'The four squads are not fifteen each with their membership. Nothing was changed.';
  END IF;
  INSERT INTO _dr VALUES ('players.added', NULL);
  RAISE NOTICE 'D: Mistbelt Valley College (MVC) and its ground; % invented boys (Hilton 1XI to 15, Hilton U15A, MVC 1XI and U15A), each with an invented parent, verified and consenting.', n;
END $schools$;

-- The new school's director of sport, enrolled by the platform (which may
-- grant any role), through enrol_person() as POST /api/users does.
SET LOCAL ROLE scrbrd_app;
DO $dos$
DECLARE r record;
BEGIN
  PERFORM app_session_begin('88888888-0000-0000-0000-000000000014'::uuid, 'demo-refresh', NULL, NULL);
  SELECT * INTO r FROM enrol_person('dos.mvc@example.invalid', 'MVC Director of Sport (demo)', 'directorofsport',
                                    (SELECT v FROM _dr WHERE k = 'school.mvc'), NULL, NULL,
                                    'Demo refresh, 4 Dec 2026: the fourth school''s director of sport');
  IF NOT coalesce(r.ok, false) THEN
    RAISE EXCEPTION 'The platform could not enrol MVC''s director of sport: %. Nothing was changed.', r.reason;
  END IF;
  INSERT INTO _dr VALUES ('dos.mvc', r.user_id);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.device_id', '', true);
END $dos$;
RESET ROLE;

-- ── A · The calendar ────────────────────────────────────────────────
-- Each past fixture to a Saturday (two Wednesdays) between 5 Dec and 20 Feb,
-- none in the break (12 Dec - 15 Jan); its trip moves with it. The live 1XI
-- match to today, 09:30.
DO $calendar$
DECLARE
  r record; v_old timestamptz; n integer := 0; v_notices integer;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('de5e0000-0000-4000-a000-000000000206'::uuid, timestamptz '2026-12-05 09:00+02'),  -- WES U13A v KEA, Westville Main
      ('de5e0000-0000-4000-a000-000000000207',       timestamptz '2026-12-05 10:00+02'),  -- KEA 1XI v WES (league), Kearsney Main
      ('de5e0000-0000-4000-a000-000000000204',       timestamptz '2026-12-09 14:30+02'),  -- WES U15A v KEA (Wednesday)
      ('de5e0000-0000-4000-a000-000000000202',       timestamptz '2027-01-16 09:00+02'),  -- WES U14A v KEA
      ('de5e0000-0000-4000-a000-000000000203',       timestamptz '2027-01-16 09:30+02'),  -- KEA U16B v WES, Kearsney Main
      ('4e0cba1a-5a8a-4122-b797-b6fb50719707',       timestamptz '2027-01-23 09:00+02'),  -- WES U14B v KEA
      ('de5e0000-0000-4000-a000-000000000205',       timestamptz '2027-01-23 09:30+02'),  -- KEA 2XI v WES, Kearsney Main
      ('b7d6042d-db3a-49c2-b3c0-0fa6c4783403',       timestamptz '2027-01-30 09:00+02'),  -- WES U15A v KEA
      ('fe52c846-611f-48e7-8e6b-6fce99db5c4c',       timestamptz '2027-02-06 09:00+02'),  -- WES U13A v KEA
      ('adf421b5-0ef9-45b2-86e9-265a64d0621b',       timestamptz '2027-02-10 14:30+02'),  -- WES U12A v KEA (Wednesday)
      ('9a37ddfa-9e91-4539-baa5-e7114a093c38',       timestamptz '2027-02-20 09:00+02'),  -- WES U15B v KEA
      ('de5e0000-0000-4000-a000-000000000201',       timestamptz '2026-12-04 09:30+02')   -- the live 1XI match: today
    ) v(id, at) LOOP
    SELECT starts_at INTO v_old FROM match WHERE id = r.id;
    UPDATE match SET starts_at = r.at WHERE id = r.id;
    UPDATE trip SET depart_at = depart_at + (r.at - v_old), return_at = return_at + (r.at - v_old)
     WHERE match_id = r.id AND departed_at IS NULL AND cancelled_at IS NULL;
    n := n + 1;
  END LOOP;
  SELECT count(*) INTO v_notices FROM notification
   WHERE title = 'The fixture has changed: please answer again' AND published_at >= now();
  RAISE NOTICE 'A: % fixtures re-dated (11 to 5 Dec - 20 Feb, the live 1XI match to Fri 4 Dec 09:30); % "please answer again" notices written by the app''s own trigger.', n, v_notices;
END $calendar$;

-- ── B and D · the finished matches (copies) and the umpire ──────────
DO $copies$
DECLARE
  WES uuid := '22222222-2222-2222-2222-222222222222';
  KEA uuid := '33333333-3333-3333-3333-333333333333';
  HIL uuid := '11111111-1111-1111-1111-111111111111';
  WM  uuid := 'ffffffff-0000-0000-0000-000000000002';   -- Westville Main
  GSO uuid := 'ffffffff-0000-0000-0000-000000000001';   -- Gordon Sherwood Oval (Hilton)
  COMP uuid := '99999999-0000-0000-0000-000000000001';  -- KZN Schools T20 League
  MVC uuid := (SELECT v FROM _dr WHERE k = 'school.mvc');
  v_ump uuid := (SELECT id FROM app_user WHERE email = 'official.wes@example.invalid');
  v_dos uuid := (SELECT id FROM app_user WHERE email = 'dos.wes@example.invalid');
  v_sc  uuid := (SELECT id FROM app_user WHERE email = 'scorer1.wes@example.invalid');
  v_hsc uuid := (SELECT id FROM app_user WHERE email = 'scorer@example.invalid');      -- Hilton's scorer (seed)
  v_league uuid := (SELECT id FROM app_user WHERE email = 'league@example.invalid');
  v_dur interval; v_start timestamptz; m uuid; w text;
BEGIN
  -- B(1): the 2XI, finished about three hours before the paste (Thu 3 Dec, 14:30 at the latest).
  SELECT max(b.server_ts) - min(x.starts_at) INTO v_dur
    FROM ball_event b JOIN match x ON x.id = b.match_id WHERE b.match_id = 'af7ab6f0-81ed-40b3-9730-bbb9d6dd99f9';
  v_start := least(timestamptz '2026-12-03 14:30+02',
                   date_bin('5 minutes', now() - v_dur - interval '3 hours', timestamptz '2000-01-01 00:00+00'));
  m := pg_temp.dr_clone('af7ab6f0-81ed-40b3-9730-bbb9d6dd99f9', WES, '2XI', KEA, '2XI', WM, v_start, NULL, v_sc, 'dr-b1-2xi');
  INSERT INTO _dr VALUES ('b1', m);
  -- B(2): the U16A, Monday 30 November.
  m := pg_temp.dr_clone('cd4fe829-6fe9-4685-afc6-ee7b3d329d8f', WES, 'U16A', KEA, 'U16A', WM,
                        timestamptz '2026-11-30 14:30+02', NULL, v_sc, 'dr-b2-u16a');
  INSERT INTO _dr VALUES ('b2', m);
  -- The umpire on both, and the scorer, as check-book-friday.sql appoints them:
  -- a fixture-scoped official assignment, and the duties naming the accounts.
  FOREACH w IN ARRAY ARRAY['b1', 'b2'] LOOP
    m := (SELECT v FROM _dr WHERE _dr.k = w);
    INSERT INTO role_assignment (person_id, role, school_id, team_code, fixture_id) VALUES (v_ump, 'official', WES, NULL, m);
    INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, appointed_by, appointed_at)
    VALUES (m, WES, 'umpire', 'WES Umpire (demo)', v_ump, v_dos, (SELECT starts_at FROM match WHERE id = m) - interval '3 days'),
           (m, WES, 'scorer', 'WES Scorer One (demo)', v_sc, v_dos, (SELECT starts_at FROM match WHERE id = m) - interval '3 days');
    IF NOT match_umpire_is(m, v_ump) THEN
      RAISE EXCEPTION 'official.wes is not the % fixture''s umpire by db/182''s test. Nothing was changed.', w;
    END IF;
  END LOOP;

  -- D: Mistbelt Valley's 1XI in the league (invited by the organiser, accepted by its director of sport).
  INSERT INTO competition_entrant (competition_id, school_id, team_code, display_name, division_id, status,
                                   invited_by, invited_at, responded_by, responded_at)
  VALUES (COMP, MVC, '1XI', 'Mistbelt Valley 1st XI', 'd1710000-0000-0000-0000-000000000001', 'accepted',
          v_league, timestamptz '2026-11-02 09:00+02', (SELECT v FROM _dr WHERE _dr.k = 'dos.mvc'), timestamptz '2026-11-02 11:30+02');
  -- Three finished league fixtures, each a real league match's balls on the new sides.
  m := pg_temp.dr_clone('de5e0000-0000-4000-a000-000000000110', HIL, '1XI', KEA, '1XI', GSO,
                        timestamptz '2026-11-14 10:00+02', COMP, v_hsc, 'dr-d3-hil-kea');
  INSERT INTO _dr VALUES ('d3', m);
  m := pg_temp.dr_clone('de5e0000-0000-4000-a000-000000000103', HIL, '1XI', MVC, '1XI', GSO,
                        timestamptz '2026-11-21 10:00+02', COMP, v_hsc, 'dr-d1-hil-mvc');
  INSERT INTO _dr VALUES ('d1', m);
  m := pg_temp.dr_clone('b4d95657-1668-4dd5-87e0-945299c5d1c4', WES, '1XI', MVC, '1XI', WM,
                        timestamptz '2026-11-28 10:00+02', COMP, v_sc, 'dr-d2-wes-mvc');
  INSERT INTO _dr VALUES ('d2', m);
  -- What the doors below need, read here as the owner (under scrbrd_app,
  -- row security shows nobody an account before he is signed in).
  INSERT INTO _dr (k, v)
  SELECT 'u.' || email, id FROM app_user
   WHERE email IN ('official.wes@example.invalid', 'league@example.invalid', 'dos.wes@example.invalid',
                   'coach.wes.1xi@example.invalid', 'coach.wes.u16a@example.invalid', 'media.wes@example.invalid');
  INSERT INTO _dr (k, t)
  SELECT 'words.u16a',
         CASE x.outcome
           WHEN 'home_win' THEN 'beat Kearsney College U16A by ' || x.margin || ' ' || CASE WHEN x.margin = 1 THEN rtrim(x.margin_kind, 's') ELSE x.margin_kind END
           WHEN 'away_win' THEN 'lost to Kearsney College U16A by ' || x.margin || ' ' || CASE WHEN x.margin = 1 THEN rtrim(x.margin_kind, 's') ELSE x.margin_kind END
           WHEN 'tie' THEN 'tied with Kearsney College U16A'
           ELSE 'played Kearsney College U16A' END
    FROM match_result_compute((SELECT v FROM _dr WHERE _dr.k = 'b2')) x;
  RAISE NOTICE 'B: the 2XI from % and the U16A from Mon 30 Nov 14:30, finished, official.wes their umpire. D: three league fixtures finished (14, 21, 28 Nov).',
    to_char((SELECT starts_at FROM match WHERE id = (SELECT v FROM _dr WHERE _dr.k = 'b1')) AT TIME ZONE 'Africa/Johannesburg', 'Dy DD Mon HH24:MI');
END $copies$;

-- ── The doors, as the people whose job it is ────────────────────────
SET LOCAL ROLE scrbrd_app;
DO $doors$
DECLARE
  WES uuid := '22222222-2222-2222-2222-222222222222';
  r record; w text; m uuid; v_words text;
  who uuid;
BEGIN
  -- B: the umpire may confirm each (match_confirmable(), asked as him). The
  -- confirmation itself is written after this block, with its evening's time.
  PERFORM app_session_begin((SELECT v FROM _dr WHERE _dr.k = 'u.official.wes@example.invalid'), 'demo-refresh', NULL, NULL);
  FOREACH w IN ARRAY ARRAY['b1', 'b2'] LOOP
    SELECT * INTO r FROM match_confirmable((SELECT v FROM _dr WHERE _dr.k = w));
    IF NOT coalesce(r.ok, false) THEN
      RAISE EXCEPTION 'The umpire may not confirm the % result: %. Nothing was changed.', w, r.reason;
    END IF;
  END LOOP;

  -- D: the league's organiser confirms its three results (official at once, both sides told).
  PERFORM app_session_begin((SELECT v FROM _dr WHERE _dr.k = 'u.league@example.invalid'), 'demo-refresh', NULL, NULL);
  FOREACH w IN ARRAY ARRAY['d3', 'd1', 'd2'] LOOP
    SELECT * INTO r FROM match_result_confirm((SELECT v FROM _dr WHERE _dr.k = w));
    IF NOT coalesce(r.ok, false) THEN
      RAISE EXCEPTION 'The league could not confirm the % result: %. Nothing was changed.', w, r.reason;
    END IF;
  END LOOP;

  -- C: five Westville posts, as POST /api/news inserts them, each by its author
  -- (the trigger stamps the author). Dated 20 Nov - 4 Dec; none after the
  -- paste, so each is readable at once. No pupil is named.
  v_words := (SELECT t FROM _dr WHERE _dr.k = 'words.u16a');
  FOR r IN SELECT * FROM (VALUES
      ('coach.wes.1xi@example.invalid', 'team', '1XI', timestamptz '2026-11-20 16:10+02',
       'Nets before the league run-in',
       'With the league fixtures against Kearsney coming up, 1st XI nets move to Tuesday and Thursday, 15:00 to 17:00 on the Main nets. Bring whites and water; the bowling machine is booked for Thursday.'),
      ('dos.wes@example.invalid', 'school', NULL, timestamptz '2026-11-24 12:30+02',
       'Easter tour to the Western Cape: first notice',
       'The 1st XI and the U16A tour the Western Cape over the Easter break, 2 to 9 April 2027, with three fixtures against schools there. A letter with the costs and the consent form follows next week; replies to the sports office by Friday 29 January.'),
      ('coach.wes.u16a@example.invalid', 'team', 'U16A', timestamptz '2026-11-30 19:20+02',
       'U16A v Kearsney: the result',
       'The U16A ' || v_words || ' at Westville Main this afternoon. Well played to both sides, and thank you to our umpires and scorers. Nets on Wednesday as usual.'),
      ('media.wes@example.invalid', 'school', NULL, timestamptz '2026-12-02 08:15+02',
       'Friday at Westville Main: the 1st XI v Kearsney',
       'Friday 4 December is a big day at Westville Main: the 1st XI play Kearsney in the KZN Schools T20 League from 09:30, then a five-over match against them at 14:00. Supporters are welcome; follow both live in the Match Centre.'),
      ('dos.wes@example.invalid', 'school', NULL, least(timestamptz '2026-12-04 07:30+02', now()),
       'Saturday''s fixtures, and the last before the break',
       'Saturday 5 December: the U13A host Kearsney at Westville Main at 09:00, and the 1st XI travel to Kearsney Main for the league fixture at 10:00. The last fixture before the break is the U15A at home on Wednesday 9 December at 14:30. Cricket resumes on Saturday 16 January.')
    ) v(author, scope, team, at, title, body) LOOP
    who := (SELECT v FROM _dr WHERE _dr.k = 'u.' || r.author);
    PERFORM app_session_begin(who, 'demo-refresh', NULL, NULL);
    INSERT INTO news_post (scope, school_id, team_code, competition_id, title, body, published_at, urgency, kind, fixture_id, created_at)
    VALUES (r.scope, WES, r.team, NULL, r.title, r.body, r.at, 'low', 'post', NULL, r.at)
    RETURNING id INTO m;
    IF m IS NULL THEN RAISE EXCEPTION '% may not post "%". Nothing was changed.', r.author, r.title; END IF;
    INSERT INTO _dr VALUES ('news.' || r.title, m);
  END LOOP;

  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.device_id', '', true);
END $doors$;
RESET ROLE;

-- ── B · the umpire's confirmations, as match_result_confirm() writes them ──
-- Pinned to the head and the hash, confirmed_as 'umpire', born
-- unacknowledged, no notice (the result is not official yet), the coach line
-- from match_umpire_also(), the query window from result_dispute_days() — at
-- the time each was given: half an hour after the 2XI finished; on the U16A's
-- Monday evening. Then the reminder sweep the API runs hourly.
DO $umpire$
DECLARE
  v_ump uuid := (SELECT id FROM app_user WHERE email = 'official.wes@example.invalid');
  w text; m uuid; v_at timestamptz; v_rem integer;
BEGIN
  FOREACH w IN ARRAY ARRAY['b1', 'b2'] LOOP
    m := (SELECT v FROM _dr WHERE _dr.k = w);
    v_at := (SELECT completed_at FROM match_completion WHERE match_id = m) + CASE w WHEN 'b1' THEN interval '30 minutes' ELSE interval '35 minutes' END;
    INSERT INTO match_result_confirmation (match_id, head_seq, result_hash, decision_id, confirmed_by, confirmed_at,
                                           confirmed_as, window_closes_at, notice_ids, umpire_also)
    SELECT m, match_head_seq(m), x.result_hash, (x.decision->>'id')::uuid, v_ump, v_at,
           'umpire', v_at + make_interval(days => result_dispute_days(m)), '{}'::uuid[], match_umpire_also(m, v_ump)
      FROM match_result_compute(m) x;
  END LOOP;
  -- One notice a day to each who may acknowledge, 08:00-20:00 Johannesburg
  -- (outside those hours this writes nothing; the API's sweep writes it at 08:00).
  v_rem := result_ack_reminders();
  RAISE NOTICE 'B: the umpire''s two confirmations stand; the reminder sweep wrote % notice(s) now.', v_rem;
END $umpire$;

-- ── E · every role has something to show (the lead, 3 Dec, for Kameel) ──
-- Each through the door the app uses, as the person whose act it is:
--   (1) six Westville 1XI boys' guardians (the first six minors after the
--       captain, by squad number) name the KZN union on their son's
--       passport consent (POST /api/passport/consent's insert: db/124's
--       writer, recipient and in-force rules) and four also opt him in to
--       scouting (scouting_consent_set()): the union selector and the scout
--       then read what their capabilities already allow. Nothing widens a
--       reader; no read is written (selector reads log themselves).
--   (2) three parent lifts: Saturday's league fixture at Kearsney Main, out
--       and back, and the U15A's home fixture on Wednesday 9 December. A
--       driving parent declares his car first where he has not
--       (lift_driver_declare(), with his own number on his son's card as the
--       contact the door asks for); families ask for seats
--       (lift_seat_request()), and the drivers accept some
--       (lift_seat_accept()). parent.001 has a confirmed seat out and a
--       request back.
--   (3) the groundsman's report on Westville Main today, and a closure of
--       it on Mon 7 - Tue 8 Dec for work on the practice strips.
--   (4) two kit lines at Westville and one issue each to a 1XI boy.
-- The pg_temp helpers below run as whoever calls them (scrbrd_app here).
CREATE FUNCTION pg_temp.dr_as(p_user uuid) RETURNS void LANGUAGE plpgsql AS $as$
BEGIN
  PERFORM app_session_begin(p_user, 'demo-refresh', NULL, NULL);
  IF app_user_id() IS DISTINCT FROM p_user THEN RAISE EXCEPTION 'Could not act as %. Nothing was changed.', p_user; END IF;
END $as$;
-- A guardian who will drive: his declaration, unless he has a live one
-- (read by the owner in e_prep, with the card's first contact, if any).
CREATE FUNCTION pg_temp.dr_driver(p_tag text, p_school uuid, p_car text, p_reg text) RETURNS void
LANGUAGE plpgsql AS $drv$
DECLARE
  v_parent uuid := (SELECT t::uuid FROM _dr WHERE k = 'e.' || p_tag);
  v_child uuid := (SELECT v FROM _dr WHERE k = 'e.' || p_tag);
  v_contact uuid := (SELECT v FROM _dr WHERE k = 'e.contact.' || p_tag);
  r record;
BEGIN
  PERFORM pg_temp.dr_as(v_parent);
  IF EXISTS (SELECT 1 FROM _dr WHERE k = 'e.declared.' || p_tag) THEN RETURN; END IF;
  IF v_contact IS NULL THEN
    -- His own number on his son's card (POST /api/players/:id/contacts), invented.
    INSERT INTO emergency_contact (player_id, school_id, priority, name, relationship, phone)
    VALUES (v_child, p_school, 1, (SELECT t FROM _dr WHERE k = 'e.name.' || p_tag), 'guardian',
            '+27 82 000 ' || lpad((abs(hashtext(v_parent::text)) % 10000)::text, 4, '0'))
    RETURNING id INTO v_contact;
  END IF;
  SELECT * INTO r FROM lift_driver_declare(p_school, p_car, p_reg, 3, true, true, true, true, true, v_contact);
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'A driving parent could not declare his car: %. Nothing was changed.', r.reason; END IF;
END $drv$;

DO $e_prep$
DECLARE
  WES uuid := '22222222-2222-2222-2222-222222222222';
  e text;
BEGIN
  FOREACH e IN ARRAY ARRAY['facilities.wes@example.invalid', 'manager.wes.1xi@example.invalid', 'scout.wes@example.invalid',
                           'selector.kzn@example.invalid', 'parent.001@example.invalid'] LOOP
    IF NOT EXISTS (SELECT 1 FROM app_user WHERE email = e AND active) THEN
      RAISE EXCEPTION 'The demo cast is not here (% is missing). Nothing was changed.', e;
    END IF;
  END LOOP;
  IF school_union(WES) IS NULL THEN RAISE EXCEPTION 'Westville has no union on this database. Nothing was changed.'; END IF;
  INSERT INTO _dr VALUES ('e.union', school_union(WES));
  INSERT INTO _dr (k, v) SELECT 'u.' || email, id FROM app_user
   WHERE email IN ('facilities.wes@example.invalid', 'manager.wes.1xi@example.invalid')
  ON CONFLICT (k) DO NOTHING;
  -- Boys and their guardians by side and squad number among the 330 (never
  -- by name, as the cast picks its pupils), each on a live, verified and
  -- consented link to a parent's account.
  INSERT INTO _dr (k, v, t)
  SELECT 'e.' || v.tag, p.id,
         (SELECT a.person_id::text FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
            JOIN app_user u ON u.id = a.person_id
           WHERE g.player_id = p.id AND a.role = 'guardian' AND a.active AND u.email LIKE 'parent.%'
             AND g.verification_state = 'verified' AND g.consent_state = 'granted'
             AND (g.valid_until IS NULL OR g.valid_until > sa_today())
           ORDER BY u.email LIMIT 1)
    FROM (VALUES ('1xi.1', '1XI', 1), ('1xi.2', '1XI', 2), ('1xi.8', '1XI', 8), ('1xi.11', '1XI', 11),
                 ('1xi.9', '1XI', 9), ('1xi.10', '1XI', 10),
                 ('u15a.2', 'U15A', 2), ('u15a.5', 'U15A', 5), ('u15a.6', 'U15A', 6)) v(tag, team, sq)
    JOIN player p ON p.school_id = WES AND p.team_code = v.team AND p.squad_no = v.sq
                 AND p.id::text LIKE 'de300000-0000-4000-8000-%';
  -- For (1): the first six 1XI boys after the captain who are still minors
  -- (a guardian's "yes" holds until eighteen; after that it is the boy's own).
  INSERT INTO _dr (k, v, t)
  SELECT 'e.pp.' || row_number() OVER (ORDER BY x.squad_no), x.id, x.gid
    FROM (SELECT p.id, p.squad_no,
                 (SELECT a.person_id::text FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
                    JOIN app_user u ON u.id = a.person_id
                   WHERE g.player_id = p.id AND a.role = 'guardian' AND a.active AND u.email LIKE 'parent.%'
                     AND g.verification_state = 'verified' AND g.consent_state = 'granted'
                     AND (g.valid_until IS NULL OR g.valid_until > sa_today())
                   ORDER BY u.email LIMIT 1) AS gid
            FROM player p
           WHERE p.school_id = WES AND p.team_code = '1XI' AND p.squad_no >= 2
             AND p.id::text LIKE 'de300000-0000-4000-8000-%' AND majority_on(p.born) > sa_today()) x
   WHERE x.gid IS NOT NULL
   ORDER BY x.squad_no LIMIT 6;
  IF (SELECT count(*) FROM _dr WHERE k LIKE 'e.1xi.%' OR k LIKE 'e.u15a.%') <> 9
     OR (SELECT count(*) FROM _dr WHERE k LIKE 'e.pp.%') <> 6
     OR EXISTS (SELECT 1 FROM _dr WHERE (k LIKE 'e.1xi.%' OR k LIKE 'e.u15a.%' OR k LIKE 'e.pp.%') AND t IS NULL) THEN
    RAISE EXCEPTION 'Not every boy E needs has a consenting parent on this database. Nothing was changed.';
  END IF;
  -- The three driving parents: a live declaration already, his name, and his son's first contact.
  INSERT INTO _dr (k, v)
  SELECT 'e.declared.' || d.tag, x.id
    FROM (VALUES ('1xi.2'), ('1xi.11'), ('u15a.2')) d(tag)
    JOIN _dr g ON g.k = 'e.' || d.tag
    JOIN lift_driver_declaration x ON x.person_id = g.t::uuid AND x.school_id = WES AND x.withdrawn_at IS NULL
                                  AND x.expires_on > sa_today() AND x.seats >= 3;
  INSERT INTO _dr (k, t)
  SELECT 'e.name.' || d.tag, u.name FROM (VALUES ('1xi.2'), ('1xi.11'), ('u15a.2')) d(tag)
    JOIN _dr g ON g.k = 'e.' || d.tag JOIN app_user u ON u.id = g.t::uuid;
  INSERT INTO _dr (k, v)
  SELECT 'e.contact.' || d.tag,
         (SELECT c.id FROM emergency_contact c WHERE c.player_id = g.v AND c.active ORDER BY c.priority LIMIT 1)
    FROM (VALUES ('1xi.2'), ('1xi.11'), ('u15a.2')) d(tag) JOIN _dr g ON g.k = 'e.' || d.tag;
  IF (SELECT t::uuid FROM _dr WHERE k = 'e.1xi.1') IS DISTINCT FROM (SELECT id FROM app_user WHERE email = 'parent.001@example.invalid') THEN
    RAISE EXCEPTION 'parent.001 is not the 1XI''s number 1''s parent here. Nothing was changed.';
  END IF;
END $e_prep$;

SET LOCAL ROLE scrbrd_app;
DO $e_doors$
DECLARE
  WES uuid := '22222222-2222-2222-2222-222222222222';
  WM  uuid := 'ffffffff-0000-0000-0000-000000000002';
  SAT uuid := 'de5e0000-0000-4000-a000-000000000207';   -- KEA 1XI v WES 1XI, Sat 5 Dec 10:00, Kearsney Main (league)
  WED uuid := 'de5e0000-0000-4000-a000-000000000204';   -- WES U15A v KEA U15A, Wed 9 Dec 14:30, Westville Main
  r record; w text; i integer := 0; m uuid; s1 uuid; s2 uuid; v_eq1 uuid; v_eq2 uuid;
BEGIN
  -- (1) The passport and scouting consents, each by the boy's guardian.
  FOREACH w IN ARRAY ARRAY['e.pp.1', 'e.pp.2', 'e.pp.3', 'e.pp.4', 'e.pp.5', 'e.pp.6'] LOOP
    i := i + 1;
    PERFORM pg_temp.dr_as((SELECT t::uuid FROM _dr WHERE k = w));
    INSERT INTO passport_consent (player_id, to_school_id)
    VALUES ((SELECT v FROM _dr WHERE k = w), (SELECT v FROM _dr WHERE k = 'e.union'))
    RETURNING id INTO m;
    IF m IS NULL THEN RAISE EXCEPTION 'A guardian could not name the union (%). Nothing was changed.', w; END IF;
    IF i <= 4 THEN
      SELECT * INTO r FROM scouting_consent_set((SELECT v FROM _dr WHERE k = w), true);
      IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'A guardian could not opt his son in to scouting: %. Nothing was changed.', r.reason; END IF;
    END IF;
  END LOOP;

  -- (2) Saturday, out: the 1XI's number 2's father drives from the junior school gate.
  PERFORM pg_temp.dr_driver('1xi.2', WES,
                            'Silver hatchback (demo)', 'DEMO 002');
  SELECT * INTO r FROM lift_offer_create(SAT, 'out', 3, 'school', timestamptz '2026-12-05 08:30+02',
                                         'From the junior school gate (demo).');
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'Saturday''s lift out: %. Nothing was changed.', r.reason; END IF;
  m := r.offer_id; INSERT INTO _dr VALUES ('e.lift.out', m);
  PERFORM pg_temp.dr_as((SELECT t::uuid FROM _dr WHERE k = 'e.1xi.1'));                 -- parent.001
  SELECT * INTO r FROM lift_seat_request(m, (SELECT v FROM _dr WHERE k = 'e.1xi.1'));
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'parent.001''s seat out: %. Nothing was changed.', r.reason; END IF;
  s1 := r.seat_id;
  PERFORM pg_temp.dr_as((SELECT t::uuid FROM _dr WHERE k = 'e.1xi.8'));
  SELECT * INTO r FROM lift_seat_request(m, (SELECT v FROM _dr WHERE k = 'e.1xi.8'));
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'A seat out: %. Nothing was changed.', r.reason; END IF;
  s2 := r.seat_id;
  PERFORM pg_temp.dr_as((SELECT t::uuid FROM _dr WHERE k = 'e.1xi.2'));
  SELECT * INTO r FROM lift_seat_accept(ARRAY[s1, s2]);
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'The driver could not accept the seats out: %. Nothing was changed.', r.reason; END IF;

  -- Saturday, back: the number 11's father, from the ground after the match;
  -- parent.001 has asked, and the driver has not answered yet.
  PERFORM pg_temp.dr_driver('1xi.11', WES,
                            'White bakkie, double cab (demo)', 'DEMO 011');
  SELECT * INTO r FROM lift_offer_create(SAT, 'back', 3, 'ground', timestamptz '2026-12-05 14:15+02',
                                         'Back from Kearsney Main after the match (demo).');
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'Saturday''s lift back: %. Nothing was changed.', r.reason; END IF;
  m := r.offer_id; INSERT INTO _dr VALUES ('e.lift.back', m);
  PERFORM pg_temp.dr_as((SELECT t::uuid FROM _dr WHERE k = 'e.1xi.1'));
  SELECT * INTO r FROM lift_seat_request(m, (SELECT v FROM _dr WHERE k = 'e.1xi.1'));
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'parent.001''s seat back: %. Nothing was changed.', r.reason; END IF;

  -- Wednesday 9 Dec, the U15A home from Westville Main: two boys, confirmed.
  PERFORM pg_temp.dr_driver('u15a.2', WES,
                            'Blue family sedan (demo)', 'DEMO 152');
  SELECT * INTO r FROM lift_offer_create(WED, 'back', 3, 'ground', timestamptz '2026-12-09 18:00+02',
                                         'Home to Westville North after the match (demo).');
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'Wednesday''s lift: %. Nothing was changed.', r.reason; END IF;
  m := r.offer_id; INSERT INTO _dr VALUES ('e.lift.wed', m);
  PERFORM pg_temp.dr_as((SELECT t::uuid FROM _dr WHERE k = 'e.u15a.5'));
  SELECT * INTO r FROM lift_seat_request(m, (SELECT v FROM _dr WHERE k = 'e.u15a.5'));
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'A seat on Wednesday: %. Nothing was changed.', r.reason; END IF;
  s1 := r.seat_id;
  PERFORM pg_temp.dr_as((SELECT t::uuid FROM _dr WHERE k = 'e.u15a.6'));
  SELECT * INTO r FROM lift_seat_request(m, (SELECT v FROM _dr WHERE k = 'e.u15a.6'));
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'A seat on Wednesday: %. Nothing was changed.', r.reason; END IF;
  s2 := r.seat_id;
  PERFORM pg_temp.dr_as((SELECT t::uuid FROM _dr WHERE k = 'e.u15a.2'));
  SELECT * INTO r FROM lift_seat_accept(ARRAY[s1, s2]);
  IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'The driver could not accept Wednesday''s seats: %. Nothing was changed.', r.reason; END IF;

  -- (3) The groundsman (POST /grounds/:id/condition; POST /api/grounds/:id/closures).
  PERFORM pg_temp.dr_as((SELECT v FROM _dr WHERE k = 'u.facilities.wes@example.invalid'));
  INSERT INTO ground_condition (ground_id, school_id, moisture_pct, grass_mm, roller, outfield, drainage_min,
                                last_rolled, last_mown, notes, reported_by, reported_at)
  SELECT g.id, g.school_id, 18, 6, 'heavy', 'fast', 40, sa_today(), sa_today() - 1,
         'Square rolled this morning and the covers are off. The outfield is quick after a dry week; the bowlers'' run-ups are firm.',
         app_user_id(), now()
    FROM ground g WHERE g.id = WM
  ON CONFLICT (ground_id) DO UPDATE
    SET moisture_pct = excluded.moisture_pct, grass_mm = excluded.grass_mm, roller = excluded.roller,
        outfield = excluded.outfield, drainage_min = excluded.drainage_min, last_rolled = excluded.last_rolled,
        last_mown = excluded.last_mown, notes = excluded.notes, reported_by = excluded.reported_by, reported_at = now()
  RETURNING ground_id INTO m;
  IF m IS NULL THEN RAISE EXCEPTION 'The groundsman could not report on Westville Main. Nothing was changed.'; END IF;
  m := NULL;
  INSERT INTO ground_closure (ground_id, closed_from, closed_to, reason)
  VALUES (WM, timestamptz '2026-12-07 07:00+02', timestamptz '2026-12-08 17:00+02',
          'Square renovation: scarifying and top-dressing the practice strips')
  RETURNING id INTO m;
  IF m IS NULL THEN RAISE EXCEPTION 'The groundsman could not close Westville Main for the work. Nothing was changed.'; END IF;

  -- (4) Kit, by the director of sport (POST /api/equipment, POST /api/equipment/:id/issue: team.manage).
  PERFORM pg_temp.dr_as((SELECT v FROM _dr WHERE k = 'u.dos.wes@example.invalid'));
  INSERT INTO equipment (school_id, kind, label, quantity, condition, notes)
  VALUES (WES, 'helmet', '1st XI helmets', 12, 'good', 'Grille checked at the start of term (demo).') RETURNING id INTO v_eq1;
  INSERT INTO equipment (school_id, kind, label, quantity, condition, notes)
  VALUES (WES, 'pads', '1st XI batting pads', 8, 'good', 'Four pairs left-handed (demo).') RETURNING id INTO v_eq2;
  IF v_eq1 IS NULL OR v_eq2 IS NULL THEN RAISE EXCEPTION 'The director of sport could not add the kit. Nothing was changed.'; END IF;
  m := NULL;
  INSERT INTO equipment_issue (equipment_id, player_id) VALUES (v_eq1, (SELECT v FROM _dr WHERE k = 'e.1xi.9')) RETURNING id INTO m;
  IF m IS NULL THEN RAISE EXCEPTION 'The director of sport could not issue a helmet. Nothing was changed.'; END IF;
  m := NULL;
  INSERT INTO equipment_issue (equipment_id, player_id) VALUES (v_eq2, (SELECT v FROM _dr WHERE k = 'e.1xi.10')) RETURNING id INTO m;
  IF m IS NULL THEN RAISE EXCEPTION 'The director of sport could not issue pads. Nothing was changed.'; END IF;

  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.device_id', '', true);
END $e_doors$;
RESET ROLE;

-- ── The check, as the owner: everything above is there, or nothing is ──
DO $check$
DECLARE
  b1 uuid := (SELECT v FROM _dr WHERE k = 'b1');
  b2 uuid := (SELECT v FROM _dr WHERE k = 'b2');
  c1 record; c2 record; n integer; v_bad text := '';
BEGIN
  -- A
  IF (SELECT count(*) FROM match WHERE status = 'scheduled' AND school_id IN ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333')
        AND away_school_id IN ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333')
        AND starts_at < now()) <> 0 THEN v_bad := v_bad || ' a past scheduled WES-KEA fixture remains;'; END IF;
  IF NOT EXISTS (SELECT 1 FROM match WHERE id = 'de5e0000-0000-4000-a000-000000000201' AND status = 'live'
                    AND starts_at = '2026-12-04 09:30+02') THEN v_bad := v_bad || ' the live match is not at Fri 09:30;'; END IF;
  IF NOT EXISTS (SELECT 1 FROM match WHERE id = '8bb50f55-dbdf-4385-9f22-6ca6289cc9bf' AND status = 'scheduled'
                    AND starts_at = '2026-12-04 14:00+02') THEN v_bad := v_bad || ' Friday''s 14:00 fixture moved;'; END IF;
  -- B(1): the umpire's confirmation stands, unacknowledged, and it is not Pending.
  SELECT * INTO c1 FROM match_official_core(b1);
  IF c1.state <> 'provisional' OR c1.confirmed_as IS DISTINCT FROM 'umpire' OR c1.standing_id IS NULL
     OR (SELECT acknowledged_at FROM match_result_confirmation WHERE id = c1.standing_id) IS NOT NULL
     OR result_pending_since(b1, c1.state) IS NOT NULL THEN
    v_bad := v_bad || ' B(1) is not awaiting acknowledgement (' || coalesce(c1.state, '?') || ');';
  END IF;
  -- B(2): the same, and Pending since 48 hours after it finished.
  SELECT * INTO c2 FROM match_official_core(b2);
  IF c2.state <> 'provisional' OR c2.confirmed_as IS DISTINCT FROM 'umpire' OR result_pending_since(b2, c2.state) IS NULL
     OR (SELECT finished_before_paste FROM match_completion WHERE match_id = b2) THEN
    v_bad := v_bad || ' B(2) is not Pending (' || coalesce(c2.state, '?') || ');';
  END IF;
  -- C
  IF (SELECT count(*) FROM _dr WHERE k LIKE 'news.%') <> 5 THEN v_bad := v_bad || ' not five posts;'; END IF;
  -- D
  IF (SELECT count(*) FROM competition_entrant WHERE competition_id = '99999999-0000-0000-0000-000000000001' AND status = 'accepted') <> 4 THEN
    v_bad := v_bad || ' the league does not hold four sides;';
  END IF;
  SELECT count(*) INTO n FROM _dr d CROSS JOIN LATERAL match_official_core(d.v) o WHERE d.k IN ('d1', 'd2', 'd3') AND o.state = 'official';
  IF n <> 3 THEN v_bad := v_bad || ' ' || n || ' of 3 league results official;'; END IF;
  -- E
  IF (SELECT count(*) FROM passport_consent WHERE withdrawn_at IS NULL AND to_school_id = (SELECT v FROM _dr WHERE k = 'e.union')
         AND player_id IN (SELECT v FROM _dr WHERE k LIKE 'e.pp.%')) <> 6 THEN v_bad := v_bad || ' not six union consents;'; END IF;
  IF (SELECT count(*) FROM player_scouting_consent WHERE consent_state = 'granted'
         AND player_id IN (SELECT v FROM _dr WHERE k LIKE 'e.pp.%')) <> 4 THEN v_bad := v_bad || ' not four scouting opt-ins;'; END IF;
  IF (SELECT count(*) FROM lift_seat WHERE offer_id IN (SELECT v FROM _dr WHERE k LIKE 'e.lift.%') AND state = 'confirmed') <> 4
     OR (SELECT count(*) FROM lift_seat WHERE offer_id IN (SELECT v FROM _dr WHERE k LIKE 'e.lift.%') AND state = 'requested') <> 1 THEN
    v_bad := v_bad || ' the lifts'' seats are not four confirmed and one asked;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ground_condition WHERE ground_id = 'ffffffff-0000-0000-0000-000000000002' AND reported_at = now())
     OR NOT EXISTS (SELECT 1 FROM ground_closure WHERE ground_id = 'ffffffff-0000-0000-0000-000000000002' AND closed_from = '2026-12-07 07:00+02')
     THEN v_bad := v_bad || ' the ground report or closure is missing;'; END IF;
  IF (SELECT count(*) FROM equipment_issue i JOIN equipment e ON e.id = i.equipment_id
       WHERE e.school_id = '22222222-2222-2222-2222-222222222222' AND i.returned_on IS NULL) < 2 THEN v_bad := v_bad || ' no kit issued;'; END IF;
  IF v_bad <> '' THEN RAISE EXCEPTION 'The refresh is incomplete:%. Rolled back.', v_bad; END IF;
  RAISE NOTICE 'Done. B(1) % awaits the director; B(2) % is Pending since %.', b1, b2,
    to_char(result_pending_since(b2, 'provisional') AT TIME ZONE 'Africa/Johannesburg', 'Dy DD Mon HH24:MI');
END $check$;
COMMIT;

-- ── Read-only proof, as the director of sport (rolled back) ─────────
-- B as staff read it: (1) provisional with the umpire's confirmation and no
-- acknowledgement, can_acknowledge true; (2) pending, pending_since set.
BEGIN;
SELECT set_config('dr.b1', (SELECT match_id::text FROM ball_event WHERE idempotency_key = 'dr-b1-2xi-1'), true),
       set_config('dr.b2', (SELECT match_id::text FROM ball_event WHERE idempotency_key = 'dr-b2-u16a-1'), true),
       app_session_begin((SELECT id FROM app_user WHERE email = 'dos.wes@example.invalid'), 'demo-refresh-proof', NULL, NULL);
SET LOCAL ROLE scrbrd_app;
SELECT x.which, to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy DD Mon HH24:MI') AS starts_sast,
       'WES ' || m.team_code || ' v ' || m.opponent AS fixture, s.state, s.confirmed_as, s.umpire_confirmed_at, s.acknowledged_at,
       s.completed_at, s.pending_since, s.can_acknowledge
  FROM (VALUES ('(1) awaiting acknowledgement', current_setting('dr.b1')::uuid),
               ('(2) pending', current_setting('dr.b2')::uuid)) x(which, id)
  JOIN match m ON m.id = x.id
  CROSS JOIN LATERAL match_official_state(x.id) s;
ROLLBACK;

-- ── Read-only summary ──
-- 1. The calendar from today, SA time.
SELECT to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy DD Mon YYYY HH24:MI') AS starts_sast, m.status,
       hs.code || ' ' || m.team_code || ' v ' || m.opponent AS fixture, g.name AS ground,
       CASE WHEN m.competition_id IS NOT NULL THEN 'league' ELSE '' END AS league
  FROM match m JOIN school hs ON hs.id = m.school_id LEFT JOIN ground g ON g.id = m.ground_id
 WHERE m.starts_at >= timestamptz '2026-12-04 00:00+02' OR m.status = 'live'
 ORDER BY m.starts_at;
-- 2. The league's sides.
SELECT e.display_name, d.name AS division, e.status
  FROM competition_entrant e LEFT JOIN competition_division d ON d.id = e.division_id
 WHERE e.competition_id = '99999999-0000-0000-0000-000000000001' ORDER BY d.rank, e.display_name;
-- 3. The four squads of fifteen.
SELECT s.name AS school, p.team_code, count(*) AS players, min(p.squad_no) AS first_no, max(p.squad_no) AS last_no
  FROM player p JOIN school s ON s.id = p.school_id
 WHERE s.code IN ('HIL', 'MVC') AND p.team_code IN ('1XI', 'U15A') GROUP BY 1, 2 ORDER BY 1, 2;
