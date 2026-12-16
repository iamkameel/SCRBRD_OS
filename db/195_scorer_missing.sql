-- ══════════════════════════════════════════════════════════════════
--  195 · When a scorer is missing on match day
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. The design is docs/design/SCORER_MISSING.md (Opus, 11 Dec
-- 2026), with Kameel's answer of 11 Dec 2026, 13:15 SAST, from the board:
-- "Accept all eight as recommended". Its proof is db/99 §172; its walk is
-- tools/smoke-browser-scorer-missing.mjs.
--
-- WHAT NEEDS SCHEMA, AND WHY (the design's Q1, and two reads it implies).
--   Q1  The away side's scorer may hold the pen when no home-side pen is
--       held at the scheduled start (D1). Today only the host's scorers may
--       write the host's log; this file opens one door, the "away pen".
--   Q2  The pre-match "Scorers" line is derived, never declared (D2). Most of
--       it is on record already, but who keeps the check book is readable by
--       its keeper alone (db/183) and whether a pen is held by the host's
--       readers alone (db/02): match_scorers() says the line, and nothing
--       else, to the people the design names.
--   Q5  "No live score for this match" on the public page and the families'
--       screens (D5) turns on "no pen held", which neither may read:
--       match_no_live_score() answers the one boolean.
--
-- THE AWAY PEN (D1), as built.
--   * Who: a caller for whom check_book_may() answers 'away' (his own
--     school's scorer appointment over the shared fixture, today's or live,
--     the switch 'check_book' on at the host; Kameel's Q1 of 2 Dec). The
--     same test the check book asks; scoring.start itself is not widened.
--   * When: from the scheduled start (now() >= starts_at), the fixture still
--     scheduled or live, no pen held by anybody else (a session not idle,
--     even with its lease lapsed: a home phone asleep is a pen held), and no
--     ball in the log. No home approval, so nothing can block the start.
--   * Until he hands it back (Kameel, 11 Dec 2026, 17:37: "His reach ends
--     when he hands the pen back"): once the session passes to anyone else,
--     his away pen and every reach it grants end for that match, a lapsed
--     home pen after it included; only an appointment again gives him a pen.
--   * For the match: scoring_claim()'s first away claim writes
--     match_away_pen (one row a match). From then on he is the away pen of
--     that match: his later claims, take-overs on another phone, the lease,
--     the release and a handover he arms pass through scoring_pen_can(), which is app_can() at the host OR
--     that row (and his scoring.start at his own school, asked now). A home
--     scorer who arrives late keeps the check book (built, 'home' branch);
--     the pen moves only by the ordinary handover, both agreeing.
--   * The log stays the host's: ball_event.school_id is match_school(), the
--     host's policies read it. Two permissive INSERT policies are added
--     beside the built ones (ball_event_insert_away_pen and
--     quarantine_insert_away_pen), each with the built conditions word for
--     word but the away pen in place of app_can(); session_read_away_pen
--     lets him read his own session. The built policies do not move, and
--     db/50's restrictive pad guards stand on all three tables.
--   * Nothing else of the home school opens to him: no scoring audit, no
--     set-aside row beyond his own (db/17), no amendment (AV-D4 stands). He
--     does not finish (db/171 tests the role at the host: he holds none).
--   * The home coach and the home director are told in the app at once:
--     "The away side's scorer is keeping the book" (kind fixture, no name).
--
-- THE UMPIRE NEVER SCORES. The official role holds no scoring capability
-- (packages/policy separation.test.mjs); nothing here widens a role. The
-- away pen is a scorer's appointment at the away school: an umpire, a parent
-- or a pupil without one never passes check_book_may().
--
-- ── WHAT IS ADDED ──────────────────────────────────────────────────
--   table match_away_pen            who holds the away pen of a match (one row
--       a match), written by scoring_away_pen_take() alone; RLS on, no
--       policy, not the application's to read (the functions read it).
--   scoring_away_pen_mine(m)        is the caller this match's away pen now
--   scoring_away_pen_may(m)         may the caller take the away pen now
--   scoring_away_pen_take(m)        the claim's door: records it, audits it
--       (scoring_audit 'away_pen'), tells the home coach and director
--   scoring_pen_can(cap, m)         app_can() at the host, or the away pen
--       (scoring.start and scoring.edit only)
--   scoring_away_pen_toss(m, won_by, decision)  the toss, for the away pen
--   trigger scoring_session_away_pen_hand_back  his reach ends when he hands
--       the pen back (Kameel, 11 Dec 2026, 17:37): match_away_pen.handed_back_at
--   match_scorers(m)                the "Scorers" line (D2), the books (one or
--       two), and whether this caller may take the away pen; staff only
--   match_no_live_score(m)          D5's boolean, to a reader of the fixture
--   policies ball_event_insert_away_pen, quarantine_insert_away_pen,
--       session_read_away_pen (permissive, beside the built ones)
--   patched in place, one test each (app_can() → scoring_pen_can()):
--       scoring_claim (through scoring_away_pen_take), scoring_lease_check
--       (which the away scorer about to take the pen may also ask),
--       scoring_release, scoring_takeover, scoring_arm_handover,
--       match_conditions_fix, scoring_sides (and its before-the-claim branch).
--       Not the pad resume (db/50): the away pen gets no credential.
--
-- WHO MAY CALL WHAT. Every function here is SECURITY DEFINER with its
-- search_path pinned, executable by scrbrd_app alone (none to PUBLIC, nor to
-- a managed host's anon, authenticated or service_role).
--
-- TO PASTE: after db/183 and db/191 (the guard refuses without db/183), as
-- the schema owner (the file refuses any other role), as one run (the SQL
-- Editor's single run, or psql -1 -v ON_ERROR_STOP=1 -f). It takes the locks
-- of ball_event, ball_event_quarantine and scoring_session for a moment to
-- add one policy each; a paste that waits longer than ten seconds stops with
-- lock_timeout, changes nothing, and is simply run again. Not during a match
-- being scored, for that moment. Safe to paste twice: IF NOT EXISTS, CREATE
-- OR REPLACE, DROP POLICY IF EXISTS, and each patch leaves a body that is
-- already this file's as it is; a body that holds its needle other than once
-- stops the paste and names it. SCHEMA FIRST: the API of the same PR asks
-- match_scorers(), match_no_live_score() and scoring_away_pen_toss(), which
-- the old schema does not have; services/api/expected-migrations.json lists
-- 195, so the API refuses to start ahead of it.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('match_check_book') IS NULL OR to_regprocedure('check_book_may(uuid)') IS NULL
     OR to_regprocedure('check_book_side_of(uuid)') IS NULL OR to_regprocedure('scoring_sides(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/195 needs db/183 (the check book): paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/195: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF to_regprocedure('scoring_claim(uuid,text)') IS NULL OR to_regprocedure('scoring_lease_check(uuid,text,integer)') IS NULL
     OR to_regprocedure('scoring_release(uuid,text,integer,integer)') IS NULL OR to_regprocedure('scoring_takeover(uuid,text,integer)') IS NULL
     OR to_regprocedure('scoring_arm_handover(uuid,text,integer,boolean,uuid)') IS NULL
     OR to_regprocedure('pad_resume_issue(uuid,text,jsonb)') IS NULL OR to_regprocedure('pad_resume_reclaim(uuid)') IS NULL
     OR to_regprocedure('pad_resume_toss(uuid,text,text)') IS NULL OR to_regprocedure('match_conditions_fix(uuid)') IS NULL
     OR to_regprocedure('match_umpire_is(uuid,uuid)') IS NULL OR to_regprocedure('public_fixture_served(uuid)') IS NULL
     OR to_regprocedure('my_fixture_ends(text)') IS NULL OR to_regprocedure('fixture_side_label(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'db/195: a scoring session function (db/04, db/126, db/171), the pad resume (db/50, db/126), the conditions fix (db/61), the umpire (db/182) or the public door (db/82) is missing; apply them first';
  END IF;
END $guard$;

-- One body, one change, as db/183's patcher: `needle` must stand in it
-- exactly once and becomes `repl`; a body already holding `repl` is left as
-- it is; a body stored with CRLF line ends is matched with CRLF.
CREATE OR REPLACE FUNCTION pg_temp._v195_patch(p_fn text, p_needle text, p_repl text) RETURNS void AS $$
DECLARE v_src text; v_n integer;
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = p_fn::regprocedure;
  IF position(E'\r\n' IN v_src) > 0 AND position(p_needle IN v_src) = 0 AND position(p_repl IN v_src) = 0 THEN
    p_needle := replace(p_needle, E'\n', E'\r\n');
    p_repl := replace(p_repl, E'\n', E'\r\n');
  END IF;
  IF position(p_repl IN v_src) > 0 THEN RETURN; END IF;
  v_n := (length(v_src) - length(replace(v_src, p_needle, ''))) / length(p_needle);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'db/195: % holds its needle % times, not once: look before replacing it', p_fn, v_n;
  END IF;
  EXECUTE replace(pg_get_functiondef(p_fn::regprocedure), p_needle, p_repl);
END $$ LANGUAGE plpgsql;

-- Each body this file patches is the one the file before it left, or this
-- file's own (a second paste): the folded md5, as db/188 guards (the review
-- of 11 Dec). Checked again at the end, each then this file's.
CREATE OR REPLACE FUNCTION pg_temp._v195_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;
DROP TABLE IF EXISTS pg_temp._v195_bodies;
CREATE TEMP TABLE _v195_bodies (fn text PRIMARY KEY, was text, mine text, file text);
INSERT INTO _v195_bodies VALUES
  ('scoring_claim(uuid,text)',                             '0232098222e37ae95038df4275919532', 'bcbcfebf4ec5f602a47951713a6a39cc', 'db/133'),
  ('scoring_takeover(uuid,text,integer)',                  '5fc8557d772fec006045ba78324ca486', '5d2975d3442c2bcb9e71a411af3891ee', 'db/132'),
  ('scoring_release(uuid,text,integer,integer)',           'bc0fb81672446cf4824ab135d17683f6', '1a2eda596e8fed17feff6ffe82ffec0e', 'db/171'),
  ('scoring_arm_handover(uuid,text,integer,boolean,uuid)', '13d75a78c0009ac09769fc299a5c4355', '9c698c0aaebb43ce6cf84dc22f05d33d', 'db/50'),
  ('scoring_lease_check(uuid,text,integer)',               'be2771f4c1439edc201f792c70d9c3e3', '50f3924b4e75a43f2fae44cac65a2ed0', 'db/132'),
  ('match_conditions_fix(uuid)',                           'd50b8dbe2d1df6dd16b62873ba9a5ebf', 'db642bf279d126e1daa610599e8de320', 'db/61'),
  ('scoring_sides(uuid)',                                  '6afaf63de0f7886078b08995f8bf9056', '1d1d7f0e20a756a721deb2ed68fc2bb7', 'db/183');
DO $bodies$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM _v195_bodies LOOP
    v := pg_temp._v195_fold(r.fn);
    IF v IS NULL OR v NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/195: % is neither %''s nor this file''s (md5 % of its folded body); look before replacing it',
        r.fn, r.file, v;
    END IF;
  END LOOP;
END $bodies$;


-- ══════════════════════════════════════════════════════════════════
-- §1 · Who holds the away pen of a match
-- ══════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS match_away_pen (
  match_id       uuid PRIMARY KEY REFERENCES match(id) ON DELETE CASCADE,
  -- The host, whose log it is; derived, never asserted.
  school_id      uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  -- The away school as it stood when he took it: a fixture whose away side
  -- is re-resolved since reads as no away pen at all (it fails closed).
  away_school_id uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  holder_id      uuid NOT NULL REFERENCES app_user(id),
  taken_at       timestamptz NOT NULL DEFAULT now(),
  -- When the pen passed from him to anyone else (Kameel, 11 Dec 2026, 17:37:
  -- "His reach ends when he hands the pen back"): from then on he is not the
  -- away pen of this match, and never takes it again. Written by the trigger
  -- on scoring_session alone.
  handed_back_at timestamptz
);
ALTER TABLE match_away_pen ADD COLUMN IF NOT EXISTS handed_back_at timestamptz;
COMMENT ON TABLE match_away_pen IS
  'SCORER_MISSING.md D1 (db/195): the away side''s scorer who took the pen of a match because no home-side pen was held at its scheduled start. One row a match; he keeps it for the match. Written by scoring_away_pen_take() alone; read by the functions alone. Who it was is in scoring_audit (''away_pen''), under audit.read.';
ALTER TABLE match_away_pen ENABLE ROW LEVEL SECURITY;
DO $table$
DECLARE r text;
BEGIN
  REVOKE ALL ON match_away_pen FROM PUBLIC;
  REVOKE ALL ON match_away_pen FROM scrbrd_app;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON match_away_pen FROM %I', r);
    END IF;
  END LOOP;
END $table$;


-- ══════════════════════════════════════════════════════════════════
-- §2 · The rule
-- ══════════════════════════════════════════════════════════════════

-- Is the caller this match's away pen now: the row names him, the fixture's
-- away school is still the one he took it for, the switch is still on at the
-- host, and he still holds scoring.start at his own school over this fixture
-- (an appointment ended mid-match ends his pen). Never under a pad resume
-- credential (db/50 grants a credential no scoring.start): the away pen gets
-- none (pad_resume_issue() is not widened), because what a credential reads
-- is the host's alone and his pad would fold nothing; his pad scores signed
-- in, and a lapsed sign-in asks him to sign in again. Once he hands the pen
-- back (it passes to anyone else, handed_back_at), he is not, for good. Only
-- while the fixture is scheduled or live: once it is finished, called off or
-- postponed he is nobody's pen, so neither the elevens (scoring_sides) nor
-- the session's read stay open to him after the match.
CREATE OR REPLACE FUNCTION scoring_away_pen_mine(p_match uuid) RETURNS boolean AS $$
  SELECT coalesce((
    SELECT app_user_id() IS NOT NULL
           AND m.status IN ('scheduled', 'live')
           AND feature_enabled('check_book', m.school_id, NULL)
           AND coalesce(app_can('scoring.start', m.away_school_id, m.away_team_code, NULL, m.id), false)
      FROM match_away_pen a JOIN match m ON m.id = a.match_id AND m.away_school_id = a.away_school_id
     WHERE a.match_id = p_match AND a.holder_id = app_user_id() AND a.handed_back_at IS NULL), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- May the caller take the away pen now (D1): check_book_may() says 'away'
-- (his own school's scorer appointment over the fixture, today's or live,
-- the switch on, not a host scorer, not under a pad credential); the
-- scheduled start has come; the fixture is scheduled or live; nobody else
-- holds a pen (any session not idle, its lease lapsed or not) or the away
-- pen; and no ball is in the log unless the away pen is already his. An away
-- pen once handed back is taken by nobody again (Kameel, 11 Dec, 17:37): a
-- home pen that lapses afterwards is the host's to take over, and he scores
-- again only if he is appointed again (at the host, as a stand-in, db/34).
CREATE OR REPLACE FUNCTION scoring_away_pen_may(p_match uuid) RETURNS boolean AS $$
  SELECT coalesce((
    SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped()
           AND m.status IN ('scheduled', 'live')
           AND now() >= m.starts_at
           AND check_book_may(m.id) = 'away'
           AND NOT EXISTS (SELECT 1 FROM match_away_pen a WHERE a.match_id = m.id
                              AND (a.holder_id <> app_user_id() OR a.handed_back_at IS NOT NULL))
           AND NOT EXISTS (SELECT 1 FROM scoring_session s WHERE s.match_id = m.id AND s.state <> 'idle'
                              AND s.holder_user_id IS DISTINCT FROM app_user_id())
           AND (EXISTS (SELECT 1 FROM match_away_pen a WHERE a.match_id = m.id AND a.holder_id = app_user_id()
                           AND a.handed_back_at IS NULL)
                OR NOT EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id))
      FROM match m WHERE m.id = p_match), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- What the session functions ask in place of app_can() at the host: the
-- host's own test, or (for starting and scoring alone) the away pen. Never
-- scoring.correct, .finalise or anything of the amendments: the away pen
-- does not finish, force a release or decide a set-aside ball.
CREATE OR REPLACE FUNCTION scoring_pen_can(p_cap text, p_match uuid) RETURNS boolean AS $$
  SELECT coalesce(app_can(p_cap, match_school(p_match), match_team(p_match), NULL, p_match), false)
      OR (p_cap IN ('scoring.start', 'scoring.edit') AND scoring_away_pen_mine(p_match))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The claim's door (scoring_claim(), patched below): true when the caller is
-- the away pen already, or may take it and now has. The first taking writes
-- the row, audits it and tells the home coach and the home director. The
-- claim that follows decides the session as it always has.
-- THE ORDER OF THE LOCKS (the review of 11 Dec, Low: a home claim racing
-- this one was answered 40P01, deadlock detected). The session row first,
-- then the match row, the order a home claim takes them (its session, then
-- the match's key, through its rows' foreign keys). A match with no session
-- yet is given its idle row here, so both claims meet on that one row, and
-- the claim's own insert stands aside for it (patched below): whoever comes
-- second waits, then finds the pen held, lease_active. The match row is
-- locked too, so two away scorers cannot both take it.
CREATE OR REPLACE FUNCTION scoring_away_pen_take(p_match uuid) RETURNS boolean AS $$
DECLARE
  m       match%ROWTYPE;
  v_n     integer;
  v_title text := 'The away side''s scorer is keeping the book';
  v_body  text;
  v_life  timestamptz := now() + interval '2 days';
BEGIN
  IF scoring_away_pen_mine(p_match) THEN RETURN true; END IF;
  IF NOT scoring_away_pen_may(p_match) THEN RETURN false; END IF;
  INSERT INTO scoring_session (match_id, school_id) VALUES (p_match, match_school(p_match))
  ON CONFLICT (match_id) DO NOTHING;
  PERFORM 1 FROM scoring_session x WHERE x.match_id = p_match FOR UPDATE;
  SELECT * INTO m FROM match x WHERE x.id = p_match FOR UPDATE;
  IF NOT scoring_away_pen_may(p_match) THEN RETURN false; END IF;
  INSERT INTO match_away_pen (match_id, school_id, away_school_id, holder_id)
  VALUES (m.id, m.school_id, m.away_school_id, app_user_id())
  ON CONFLICT (match_id) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RETURN scoring_away_pen_mine(p_match); END IF;
  INSERT INTO scoring_audit (match_id, school_id, event, actor_id, detail)
  VALUES (m.id, m.school_id, 'away_pen', app_user_id(),
          jsonb_build_object('away_school', m.away_school_id, 'device', app_device_id()));
  v_body := coalesce(fixture_side_label(m.school_id, m.team_code), m.team_code, 'Home') || ' v '
            || coalesce(fixture_side_label(m.away_school_id, m.away_team_code), m.opponent, 'Away')
            || ': no home-side scorer held the pen at the start, so the away side''s scorer is scoring the match. '
            || 'The scorecard is yours as always. A home scorer who arrives keeps the check book.';
  BEGIN
    -- The home coach of the side (team.select at the team), and the home
    -- director (officiating.assign at the school). No name (C5).
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, expires_at)
    VALUES (m.school_id, m.team_code, 'team', 'fixture', 'medium', v_title, v_body,
            'team.select', false, 'match', m.id, v_life);
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, expires_at)
    VALUES (m.school_id, NULL, 'school', 'fixture', 'medium', v_title, v_body,
            'officiating.assign', false, 'match', m.id, v_life);
  EXCEPTION WHEN OTHERS THEN
    -- The pen is taken whatever happens to its notice; the log says so.
    RAISE WARNING 'db/195: the away-pen notice for match % was not raised (SQLSTATE %)', m.id, SQLSTATE;
  END;
  RETURN true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The toss, for the away pen: match_toss is the generator's (tables.mjs:
-- scoring.start at the host), so it is not widened; this writes the same row
-- the route writes, at the host, as called by him. db/02's freeze trigger
-- still refuses it once play started. He must hold the pen
-- (scoring_away_pen_mine): an away scorer who only may take it is refused,
-- as his pad sends its toss after its claim (the review of 11 Dec, Medium).
-- A toss the host recorded is never overwritten: refused, the host's row
-- standing. His own toss he may call again, as the host's scorer may his.
CREATE OR REPLACE FUNCTION scoring_away_pen_toss(p_match uuid, p_won_by text, p_decision text)
RETURNS TABLE (won_by text, decision text, bats_first text, called_at timestamptz) AS $$
BEGIN
  IF NOT scoring_away_pen_mine(p_match) THEN
    RAISE EXCEPTION 'not_permitted' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  INSERT INTO match_toss AS t (match_id, school_id, won_by, decision, called_by, called_at)
  VALUES (p_match, match_school(p_match), p_won_by, p_decision, app_user_id(), now())
  ON CONFLICT (match_id) DO UPDATE
    SET won_by = excluded.won_by, decision = excluded.decision, called_by = excluded.called_by, called_at = excluded.called_at
    WHERE t.called_by = app_user_id()
  RETURNING t.won_by, t.decision, bats_first(t.won_by, t.decision), t.called_at;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'toss_recorded' USING ERRCODE = '42501',
      DETAIL = 'The host recorded this match''s toss; the away pen does not overwrite it.';
  END IF;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- His reach ends when he hands the pen back (Kameel, 11 Dec 2026, 17:37).
-- The moment the session's holder becomes anyone but him (a handover he armed,
-- a take-over of his lapsed lease, a claim after his release), his away pen
-- is over for the match: scoring_away_pen_mine() is false from then on, and
-- every door it opened closes with it (the pen's doors, the log's insert, the
-- set-aside insert, his session's read, the toss). Never reopened here.
-- Putting the pen down himself (scoring_release(): he is the holder, and the
-- session goes idle with nobody holding it) is handing it back too, though
-- nobody has taken it yet: he may not take it again (C5, decided by Kameel
-- on 16 Dec 2026). A release forced by the host's adult, or the session ended by a
-- postponement, is not his own act and does not end it here.
CREATE OR REPLACE FUNCTION scoring_away_pen_hand_back() RETURNS trigger AS $$
BEGIN
  UPDATE match_away_pen a SET handed_back_at = now()
   WHERE a.match_id = NEW.match_id AND a.handed_back_at IS NULL
     AND ((NEW.holder_user_id IS NOT NULL AND a.holder_id <> NEW.holder_user_id)
          OR (NEW.holder_user_id IS NULL AND OLD.holder_user_id = a.holder_id AND app_user_id() = a.holder_id));
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION scoring_away_pen_hand_back() FROM PUBLIC;
DROP TRIGGER IF EXISTS scoring_session_away_pen_hand_back ON scoring_session;
CREATE TRIGGER scoring_session_away_pen_hand_back AFTER UPDATE ON scoring_session
  FOR EACH ROW WHEN (NEW.holder_user_id IS DISTINCT FROM OLD.holder_user_id)
  EXECUTE FUNCTION scoring_away_pen_hand_back();


-- ══════════════════════════════════════════════════════════════════
-- §3 · The doors the away pen passes (patched in place)
-- ══════════════════════════════════════════════════════════════════
-- The claim: the away pen's door beside scoring.start. An away scorer who
-- could have taken the pen and finds it held (he lost the race at the start,
-- or came after a home pen) is answered lease_active, as a home scorer is;
-- anyone else, no_capability, as before.
SELECT pg_temp._v195_patch('scoring_claim(uuid,text)',
  'IF NOT app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match)
    THEN RETURN QUERY SELECT false,''no_capability'',NULL::int; RETURN; END IF;',
  'IF NOT coalesce(app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match), false)
     AND NOT scoring_away_pen_take(p_match)
    THEN RETURN QUERY SELECT false,
           CASE WHEN check_book_may(p_match) = ''away''
                     AND EXISTS (SELECT 1 FROM scoring_session x WHERE x.match_id = p_match AND x.state <> ''idle''
                                   AND x.holder_user_id IS DISTINCT FROM app_user_id())
                THEN ''lease_active'' ELSE ''no_capability'' END,
           NULL::int; RETURN; END IF;');
-- Its first claim of a match: a row another claim made first (the away pen's
-- idle row, or a second phone's claim) is read as it stands, as any held
-- session is, never a unique_violation.
SELECT pg_temp._v195_patch('scoring_claim(uuid,text)',
  'VALUES (p_match, match_school(p_match), ''active'', 1, app_user_id(), p_device, now() + interval ''90 seconds'');
    INSERT INTO scoring_audit (match_id, school_id, event, actor_id, epoch)
    VALUES (p_match, match_school(p_match), ''claim'', app_user_id(), 1);
    RETURN QUERY SELECT true, NULL::text, 1; RETURN;
  END IF;',
  'VALUES (p_match, match_school(p_match), ''active'', 1, app_user_id(), p_device, now() + interval ''90 seconds'')
    ON CONFLICT (match_id) DO NOTHING;
    IF FOUND THEN
      INSERT INTO scoring_audit (match_id, school_id, event, actor_id, epoch)
      VALUES (p_match, match_school(p_match), ''claim'', app_user_id(), 1);
      RETURN QUERY SELECT true, NULL::text, 1; RETURN;
    END IF;
    SELECT * INTO s FROM scoring_session WHERE match_id = p_match FOR UPDATE;
  END IF;');
SELECT pg_temp._v195_patch('scoring_takeover(uuid,text,integer)',
  'app_can(''scoring.start'', match_school(p_match), match_team(p_match), NULL, p_match)',
  'scoring_pen_can(''scoring.start'', p_match)');
SELECT pg_temp._v195_patch(f,
  'app_can(''scoring.edit'', match_school(p_match), match_team(p_match), NULL, p_match)',
  'scoring_pen_can(''scoring.edit'', p_match)')
  FROM unnest(ARRAY['scoring_release(uuid,text,integer,integer)',
                    'scoring_arm_handover(uuid,text,integer,boolean,uuid)', 'scoring_sides(uuid)']) f;
-- The lease check is also how a pad asks, changing nothing, where the token
-- stands before it claims (SCRBRD-078): the away scorer who may take the pen
-- asks it too, or his pad stops at "not appointed" before its claim. It
-- extends only a lease the caller already holds, as before.
SELECT pg_temp._v195_patch('scoring_lease_check(uuid,text,integer)',
  'app_can(''scoring.edit'', match_school(p_match), match_team(p_match), NULL, p_match)',
  '(scoring_pen_can(''scoring.edit'', p_match) OR scoring_away_pen_may(p_match))');
SELECT pg_temp._v195_patch('match_conditions_fix(uuid)',
  'app_can(''scoring.edit'', m.school_id, m.team_code, NULL, m.id)',
  'scoring_pen_can(''scoring.edit'', m.id)');
-- The sides (Kameel's Q2 of 2 Dec): the away scorer about to take the pen
-- reads both elevens as the host scorer about to take it does (A3 there).
SELECT pg_temp._v195_patch('scoring_sides(uuid)',
  'OR NOT coalesce(check_book_may(p_match) = ''home''',
  'OR NOT coalesce(check_book_may(p_match) = ''home'' OR scoring_away_pen_may(p_match)');


-- ══════════════════════════════════════════════════════════════════
-- §4 · The log, the set-aside table and the session, for the away pen
-- ══════════════════════════════════════════════════════════════════
-- db/02's ball_event_insert word for word, with the away pen in place of
-- app_can() at the host, and the row's school the host's.
DROP POLICY IF EXISTS ball_event_insert_away_pen ON ball_event;
CREATE POLICY ball_event_insert_away_pen ON ball_event
  FOR INSERT WITH CHECK (
    scoring_away_pen_mine(ball_event.match_id)
    AND ball_event.school_id = match_school(ball_event.match_id)
    AND scorer_user_id = app_user_id()
    AND device_id = app_device_id()
    AND EXISTS (
      SELECT 1 FROM scoring_session s
      WHERE s.match_id      = ball_event.match_id
        AND s.state         = 'active'
        AND s.holder_user_id= app_user_id()
        AND s.holder_device = app_device_id()
        AND s.epoch         = ball_event.epoch
        AND s.lease_until   > now()
    )
  );
-- A ball from his phone that missed the pen (a lapsed lease, a handover) is
-- set aside as a home scorer's would be: a 'late' row, never a check row.
DROP POLICY IF EXISTS quarantine_insert_away_pen ON ball_event_quarantine;
CREATE POLICY quarantine_insert_away_pen ON ball_event_quarantine
  FOR INSERT WITH CHECK (
    kind = 'late'
    AND scoring_away_pen_mine(ball_event_quarantine.match_id)
    AND ball_event_quarantine.school_id = match_school(ball_event_quarantine.match_id)
    AND scorer_user_id = app_user_id()
    AND device_id = app_device_id()
  );
-- His own session: whether he holds it, as the pad and the route read it.
DROP POLICY IF EXISTS session_read_away_pen ON scoring_session;
CREATE POLICY session_read_away_pen ON scoring_session
  FOR SELECT USING (scoring_away_pen_mine(scoring_session.match_id));


-- ══════════════════════════════════════════════════════════════════
-- §5 · The "Scorers" line (D2), and no live score (D5)
-- ══════════════════════════════════════════════════════════════════
-- One derived line, the same words everywhere (SCORER_MISSING §3). Asked by
-- staff of either school over the fixture (scoring.start, team.select,
-- officiating.assign or scoring.amend.approve at the host; scoring.start or
-- team.select at the away school) and by the umpire appointed to it; nobody
-- else gets a row. It names nobody. `line`:
--   both              a home scorer on record and the away check book open,
--                     or the away pen and a home check book open
--   home_two          the home pen and a home standby's check book
--   home_only         from the start: a home pen or scorer on record, no
--                     away check book
--   away_only         the away pen, no home check book
--   home_away_not_yet before the start: home on record, no away book yet
--   none_yet          before the start: nobody on record
--   nobody            from the start: no pen held and no ball
--   NULL              finished, called off or postponed: nothing to say
-- `books` 'two' once a check book was kept for the match, else 'one' (the
-- umpire's confirm screen). `may_take_pen`: the caller may take the away pen
-- now. `away_pen_mine`: he holds it.
CREATE OR REPLACE FUNCTION match_scorers(p_match uuid)
RETURNS TABLE (line text, books text, may_take_pen boolean, away_pen_mine boolean) AS $$
DECLARE
  m         match%ROWTYPE;
  v_started boolean;
  v_held    boolean;
  v_balls   boolean;
  v_away    boolean;
  v_duty    boolean;
  v_home    boolean;
  v_check   text;
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF NOT FOUND OR app_user_id() IS NULL OR app_pad_scoped() THEN RETURN; END IF;
  IF NOT (coalesce(app_can('scoring.start', m.school_id, m.team_code, NULL, m.id), false)
          OR coalesce(app_can('team.select', m.school_id, m.team_code, NULL, m.id), false)
          OR coalesce(app_can('officiating.assign', m.school_id, m.team_code, NULL, m.id), false)
          OR coalesce(app_can('scoring.amend.approve', m.school_id, m.team_code, NULL, m.id), false)
          OR (m.away_school_id IS NOT NULL
              AND (coalesce(app_can('scoring.start', m.away_school_id, m.away_team_code, NULL, m.id), false)
                   OR coalesce(app_can('team.select', m.away_school_id, m.away_team_code, NULL, m.id), false)))
          OR coalesce(match_umpire_is(m.id, app_user_id()), false)) THEN
    RETURN;
  END IF;
  v_started := now() >= m.starts_at;
  v_held    := EXISTS (SELECT 1 FROM scoring_session s WHERE s.match_id = m.id AND s.state <> 'idle');
  v_balls   := EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id);
  v_away    := EXISTS (SELECT 1 FROM match_away_pen a WHERE a.match_id = m.id AND a.away_school_id = m.away_school_id
                         AND a.handed_back_at IS NULL);
  v_duty    := EXISTS (SELECT 1 FROM match_official o WHERE o.match_id = m.id AND o.duty = 'scorer' AND NOT o.withdrawn);
  v_home    := v_duty OR (NOT v_away AND (v_held OR v_balls));
  SELECT b.side INTO v_check FROM match_check_book b WHERE b.match_id = m.id AND b.closed_at IS NULL;
  RETURN QUERY SELECT
    CASE
      WHEN m.status NOT IN ('scheduled', 'live') THEN NULL
      WHEN v_away THEN CASE WHEN v_check = 'home' THEN 'both' ELSE 'away_only' END
      WHEN v_started AND NOT v_held AND NOT v_balls THEN 'nobody'
      WHEN v_home AND v_check = 'away' THEN 'both'
      WHEN v_home AND v_check = 'home' THEN 'home_two'
      WHEN v_home AND v_started THEN 'home_only'
      WHEN v_home THEN 'home_away_not_yet'
      ELSE 'none_yet'
    END,
    CASE WHEN EXISTS (SELECT 1 FROM match_check_book b WHERE b.match_id = m.id) THEN 'two' ELSE 'one' END,
    scoring_away_pen_may(m.id) AND NOT scoring_away_pen_mine(m.id),
    scoring_away_pen_mine(m.id);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- D5: from one hour after the start, with no ball and no pen, the public
-- page and the families read "No live score for this match". True whether
-- the cause is no scorer or rain; it never says which. Answered to a reader
-- of the fixture (its public page served, or fixture.read at either end, a
-- family included), false to anyone else.
CREATE OR REPLACE FUNCTION match_no_live_score(p_match uuid) RETURNS boolean AS $$
  SELECT coalesce((
    SELECT m.status = 'scheduled'
           AND now() > m.starts_at + interval '1 hour'
           AND NOT EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM scoring_session s WHERE s.match_id = m.id AND s.state <> 'idle')
           AND (public_fixture_served(m.id)
                OR coalesce(app_can('fixture.read', m.school_id, m.team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id), false)
                OR (m.away_school_id IS NOT NULL
                    AND coalesce(app_can('fixture.read', m.away_school_id, m.away_team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id), false))
                OR m.id IN (SELECT r.match_id FROM my_fixture_ends('fixture.read') r))
      FROM match m WHERE m.id = p_match), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
-- §6 · Who may call what, and what was built
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['scoring_away_pen_mine(uuid)', 'scoring_away_pen_may(uuid)', 'scoring_pen_can(text,uuid)',
                           'scoring_away_pen_take(uuid)', 'scoring_away_pen_toss(uuid,text,text)',
                           'match_scorers(uuid)', 'match_no_live_score(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END IF;
    END LOOP;
  END LOOP;
END $grants$;

-- The behaviour is asserted live in db/99 §172.
DO $check$
DECLARE f text; n text;
BEGIN
  FOREACH f IN ARRAY ARRAY['scoring_away_pen_mine(uuid)', 'scoring_away_pen_may(uuid)', 'scoring_pen_can(text,uuid)',
                           'scoring_away_pen_take(uuid)', 'scoring_away_pen_toss(uuid,text,text)',
                           'match_scorers(uuid)', 'match_no_live_score(uuid)'] LOOP
    IF NOT coalesce((SELECT x.prosecdef AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(x.proconfig, '{}'))
                       FROM pg_proc x WHERE x.oid = to_regprocedure(f)), false) THEN
      RAISE EXCEPTION 'db/195: % is missing, not a definer, or does not pin its search_path', f;
    END IF;
    IF has_function_privilege('public', to_regprocedure(f), 'EXECUTE') THEN
      RAISE EXCEPTION 'db/195: PUBLIC may execute %', f;
    END IF;
  END LOOP;
  -- Each patched door asks the away pen, and nothing else of it moved.
  FOREACH f IN ARRAY ARRAY['scoring_takeover(uuid,text,integer)', 'scoring_lease_check(uuid,text,integer)',
                           'scoring_release(uuid,text,integer,integer)', 'scoring_arm_handover(uuid,text,integer,boolean,uuid)',
                           'match_conditions_fix(uuid)', 'scoring_sides(uuid)'] LOOP
    IF (SELECT p.prosrc FROM pg_proc p WHERE p.oid = f::regprocedure) NOT LIKE '%scoring_pen_can(%' THEN
      RAISE EXCEPTION 'db/195: % does not ask scoring_pen_can()', f;
    END IF;
  END LOOP;
  IF (SELECT p.prosrc FROM pg_proc p WHERE p.oid = 'scoring_claim(uuid,text)'::regprocedure) NOT LIKE '%scoring_away_pen_take(p_match)%' THEN
    RAISE EXCEPTION 'db/195: scoring_claim() does not ask scoring_away_pen_take()';
  END IF;
  -- Each patched body is this file's now.
  FOR f, n IN SELECT b.fn, b.mine FROM _v195_bodies b LOOP
    IF pg_temp._v195_fold(f) IS DISTINCT FROM n THEN
      RAISE EXCEPTION 'db/195: % is not this file''s after the paste (md5 %)', f, pg_temp._v195_fold(f);
    END IF;
  END LOOP;
  -- His reach ends when he hands the pen back: the trigger that says so.
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'scoring_session'::regclass
                    AND t.tgname = 'scoring_session_away_pen_hand_back' AND NOT t.tgisinternal)
     OR NOT coalesce((SELECT x.prosecdef FROM pg_proc x WHERE x.oid = to_regprocedure('scoring_away_pen_hand_back()')), false)
     OR has_function_privilege('public', to_regprocedure('scoring_away_pen_hand_back()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'db/195: the hand-back trigger on scoring_session is missing, or its function is not a definer kept from PUBLIC';
  END IF;
  -- The built policies stand beside the new ones.
  FOREACH n IN ARRAY ARRAY['ball_event.ball_event_insert', 'ball_event.ball_event_insert_away_pen',
                           'ball_event_quarantine.quarantine_insert', 'ball_event_quarantine.quarantine_insert_away_pen',
                           'scoring_session.session_read', 'scoring_session.session_read_away_pen',
                           'ball_event.pad_scope_insert', 'ball_event_quarantine.pad_scope_insert'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies x WHERE x.schemaname = 'public'
                      AND x.tablename = split_part(n, '.', 1) AND x.policyname = split_part(n, '.', 2)) THEN
      RAISE EXCEPTION 'db/195: policy % is missing', n;
    END IF;
  END LOOP;
END $check$;

-- Nothing of the paste's own is left behind.
DROP FUNCTION IF EXISTS pg_temp._v195_patch(text, text, text);
DROP FUNCTION IF EXISTS pg_temp._v195_fold(text);
DROP TABLE IF EXISTS pg_temp._v195_bodies;

RESET lock_timeout;
