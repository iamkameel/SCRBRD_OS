-- ══════════════════════════════════════════════════════════════════
--  185 · The director's list of results to confirm, computed once a match
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. A speed fix with no change to who reads what. Its proof is
-- db/99 §161: the rows of this file's results_to_confirm() and of db/182's,
-- row for row and in order, for every person the verifier seeds and in every
-- state the list can show.
--
-- THE DIAGNOSIS (3 Dec 2026, the demo copy at its own size: ~50 fixtures,
-- ~20 with balls). GET /api/results/to-confirm took 10 s for the director of
-- sport, every time, and on the home screen beside ~30 other reads it passed
-- the app's 25 s limit. All of it CPU. db/182's results_to_confirm() asked,
-- for each finished match of the last 180 days the reader may query,
-- match_official_core(), match_confirmable() and (for an umpire's
-- confirmation) result_ack_refusal(). Each of those folds the whole match
-- again through match_result_compute() — core once, and through
-- result_confirm_blocker() twice more (itself once and match_seals_stand()
-- once); confirmable through the blocker twice; the acknowledgement three
-- times — five to eight full replays of the ball log a match, about 80 ms
-- each locally, where one is enough. And it asked all of it for matches that
-- could never be listed: an official result, or one the reader may not
-- confirm.
--
-- THE SHAPE. The same list, asked once a match, in the order the old one
-- would have reached the same answer:
--   1. The matches: finished, the last 180 days, result_dispute_as() (as
--      before; nothing for a pad's session or nobody).
--   2. A match is listed only provisional and confirmable by the reader
--      (result_confirm_as()), or under review. Under review needs the
--      standing confirmation disputed and not cleared, so a match the
--      reader may not confirm and with no such row is passed by before
--      anything is folded.
--   3. match_result_compute() ONCE, and the standing confirmation that is
--      current (its head and hash), as match_official_core() reads them.
--      The state as core decides it. Official: not listed.
--   4. Under review: listed as before (its disputant, or the organiser of a
--      competition match, or anyone of a friendly).
--   5. Provisional: result_confirm_blocker()'s answer from the one fold
--      (match_seals_stand()'s test written out over its innings), then
--      result_ack_refusal()'s (an umpire's confirmation awaiting
--      acknowledgement) or match_confirmable()'s, each step in its own order.
--   Labels, pending_since, completed_at and the coach line as before. Pending
--   first, then the start, then the id; 200 at most.
-- The blocker and the seals are written out from db/114, the only file that
-- defines result_confirm_blocker and match_seals_stand (checked 3 Dec 2026
-- against every db/ file); a later file that re-creates either must re-state
-- this one, and db/99 §161 turns red if they part.
-- Every helper it asks is db/114's and db/182's, unchanged: who holds what
-- (result_dispute_as, result_confirm_as, result_scope_holds,
-- result_hand_on_log, result_pending_since, result_window_closes) is asked
-- exactly as before. Only the folding is shared.
--
-- WHAT IT CHANGES ON A LIVE DATABASE
--   ~ results_to_confirm(): CREATE OR REPLACE, the same name, no arguments,
--     the same fourteen columns in the same order, the same rows in the same
--     order for every reader. plpgsql now (it was sql), still STABLE SECURITY
--     DEFINER with search_path pinned; its owner and its grants kept
--     (EXECUTE for scrbrd_app alone, as db/182 left it).
--   No table, column, row, policy, view or other function changes.
--
-- TO PASTE: after db/182 (the guard refuses without it), as the schema owner
-- (the file refuses any other role), in one transaction (the SQL Editor's
-- single run, or psql -1 -v ON_ERROR_STOP=1 -f). No lock but the function's
-- own; safe at any time, and safe to paste twice. The API needs nothing new:
-- services/api/expected-migrations.json lists 185.
--
-- search_path pinned (db/16).


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regprocedure('results_to_confirm()') IS NULL OR to_regprocedure('match_official_core(uuid)') IS NULL
     OR to_regprocedure('result_ack_refusal(uuid)') IS NULL OR to_regprocedure('result_pending_since(uuid,text)') IS NULL
     OR to_regprocedure('match_confirmable(uuid)') IS NULL OR to_regprocedure('result_confirm_blocker(uuid)') IS NULL
     OR to_regprocedure('match_seals_stand(uuid)') IS NULL OR to_regprocedure('match_result_compute(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                     AND table_name = 'match_result_confirmation' AND column_name = 'umpire_also') THEN
    RAISE EXCEPTION 'db/185 needs db/182 (the umpire confirms, the director acknowledges): paste 182 first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p WHERE p.oid = 'results_to_confirm()'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/185: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ── 1 · The list ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION results_to_confirm()
RETURNS TABLE (match_id uuid, starts_at timestamptz, status text, home_label text, away_label text,
               competition_id uuid, kind text, blocked_by text, window_closes_at timestamptz, disputed_at timestamptz,
               pending_since timestamptz, completed_at timestamptz, umpire_confirmed_at timestamptz, umpire_also text) AS $$
#variable_conflict use_column
DECLARE
  v_me     uuid := app_user_id();
  x        record;
  r        record;
  c        match_result_confirmation%ROWTYPE;
  v_conf   text;
  v_head   integer;
  v_state  text;
  v_ump    timestamptz;
  v_block  text;
  v_why    text;
  v_ok     boolean;
  v_keep   boolean;
  v_kind   text;
  v_by     text;
  v_close  timestamptz;
  -- the rows kept, one array a column
  a_id    uuid[] := '{}';        a_start timestamptz[] := '{}'; a_status text[] := '{}';
  a_home  text[] := '{}';        a_away  text[] := '{}';        a_comp   uuid[] := '{}';
  a_kind  text[] := '{}';        a_by    text[] := '{}';        a_close  timestamptz[] := '{}';
  a_dat   timestamptz[] := '{}'; a_pend  timestamptz[] := '{}'; a_done   timestamptz[] := '{}';
  a_ump   timestamptz[] := '{}'; a_also  text[] := '{}';
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN; END IF;

  FOR x IN
    SELECT m.id, m.starts_at, m.status, m.competition_id, m.school_id, m.team_code, m.away_school_id, m.away_team_code, m.opponent
      FROM match m
     WHERE m.status IN ('complete', 'abandoned')
       AND m.starts_at > now() - interval '180 days'
       AND result_dispute_as(m.id) IS NOT NULL
  LOOP
    -- 2 · Listed only if confirmable by the reader, or under review (which
    -- needs the standing confirmation disputed and not cleared).
    v_conf := result_confirm_as(x.id);
    IF v_conf IS NULL AND NOT EXISTS (
         SELECT 1 FROM match_result_confirmation k
          WHERE k.match_id = x.id AND k.lapsed_at IS NULL AND k.withdrawn_at IS NULL
            AND k.disputed_at IS NOT NULL AND k.dispute_cleared_at IS NULL) THEN
      CONTINUE;
    END IF;

    -- 3 · One fold, and the confirmation that is current, as db/114's core reads them.
    SELECT q.result_hash, q.innings INTO r FROM match_result_compute(x.id) q;
    v_head := match_head_seq(x.id);
    SELECT * INTO c FROM match_result_confirmation k
     WHERE k.match_id = x.id AND k.lapsed_at IS NULL AND k.withdrawn_at IS NULL
       AND k.head_seq = v_head AND k.result_hash = r.result_hash;
    IF c.id IS NOT NULL AND c.disputed_at IS NOT NULL AND c.dispute_cleared_at IS NULL THEN
      v_state := 'under_review';
    ELSIF c.id IS NOT NULL AND (c.confirmed_as <> 'umpire' OR c.acknowledged_at IS NOT NULL) THEN
      v_state := 'official';
    ELSIF x.status NOT IN ('complete', 'abandoned') THEN
      v_state := 'not_finished';
    ELSE
      v_state := 'provisional';
    END IF;

    v_keep := false; v_kind := NULL; v_by := NULL; v_close := NULL; v_ump := NULL;
    IF v_state = 'under_review' THEN
      -- 4 · Its disputant; the organiser of a competition match; anyone of a friendly.
      v_keep := coalesce(c.disputed_by = v_me
                         OR CASE WHEN x.competition_id IS NOT NULL THEN result_scope_holds(x.id, 'organiser') ELSE true END, false);
      v_kind := 'review';
      v_close := result_window_closes(c.id);
    ELSIF v_state = 'provisional' AND v_conf IS NOT NULL THEN
      -- 5 · The blocker (db/114's result_confirm_blocker, line for line), from the one fold.
      v_block := NULL;
      IF NOT EXISTS (SELECT 1 FROM match_result_decision d WHERE d.match_id = x.id AND d.withdrawn_at IS NULL)
         AND NOT (x.status = 'abandoned' AND coalesce(jsonb_array_length(r.innings), 0) = 0) THEN
        -- The seals (db/114's match_seals_stand, line for line), its innings the fold's.
        IF NOT (
             WITH inns AS (
               SELECT (i->>'innings')::smallint AS innings, coalesce((i->>'sealed')::boolean, false) AS sealed
                 FROM jsonb_array_elements(r.innings) i)
             SELECT EXISTS (SELECT 1 FROM inns)
                AND NOT EXISTS (
                  SELECT 1 FROM inns y
                   WHERE NOT y.sealed
                     AND NOT EXISTS (
                       SELECT 1 FROM ball_event_live e
                        WHERE e.match_id = x.id AND e.innings = y.innings AND e.kind = 'innings_end'
                          AND EXISTS (SELECT 1 FROM ball_event a
                                       WHERE a.match_id = x.id AND a.innings = y.innings AND a.seq > e.seq)
                          AND NOT EXISTS (SELECT 1 FROM ball_event a
                                           WHERE a.match_id = x.id AND a.innings = y.innings AND a.seq > e.seq
                                             AND NOT ((a.kind = 'void'
                                                       AND EXISTS (SELECT 1 FROM scoring_amendment s
                                                                    WHERE s.match_id = x.id AND s.state = 'approved'
                                                                      AND s.applied_key = a.idempotency_key))
                                                      OR (a.recovered
                                                          AND EXISTS (SELECT 1 FROM ball_event_quarantine q
                                                                       WHERE q.match_id = x.id AND q.resolution = 'accepted'
                                                                         AND q.idempotency_key = a.idempotency_key))))))) THEN
          v_block := 'innings_unsealed';
        END IF;
      END IF;
      IF v_block IS NULL THEN
        IF EXISTS (SELECT 1 FROM scoring_amendment a WHERE a.match_id = x.id AND a.state = 'pending') THEN
          v_block := 'amendment_pending';
        ELSIF EXISTS (SELECT 1 FROM ball_event_quarantine q WHERE q.match_id = x.id AND q.resolved_at IS NULL) THEN
          v_block := 'ball_held';
        ELSIF c.id IS NOT NULL THEN
          -- The standing confirmation at this head and hash: c, as the blocker reads it.
          v_block := 'already_official';
        END IF;
      END IF;

      v_ump := CASE WHEN c.id IS NOT NULL AND c.confirmed_as = 'umpire' THEN c.confirmed_at END;
      IF v_ump IS NOT NULL THEN
        -- The acknowledgement's refusal (db/182): permitted (v_conf), confirmed by the umpire
        -- and not acknowledged (the state), not under review (the state).
        IF c.confirmed_by = v_me THEN
          v_why := 'cannot_acknowledge_your_own';
        ELSIF v_block IS NOT NULL AND v_block <> 'already_official' THEN
          v_why := v_block;
        ELSIF result_hand_on_log(x.id, v_me) IS NOT NULL THEN
          v_why := 'you_wrote_this_log';
        ELSE
          v_why := NULL;
        END IF;
        v_keep := v_why IS NULL OR v_why IN ('innings_unsealed', 'amendment_pending', 'ball_held', 'you_wrote_this_log');
        v_kind := CASE WHEN v_why IS NULL THEN 'acknowledge' ELSE 'blocked' END;
        v_by := v_why;
      ELSE
        -- The confirm's refusal (db/114's match_confirmable): permitted, the role being v_conf here.
        IF v_block = 'already_official'
           AND EXISTS (SELECT 1 FROM match_result_confirmation k
                        WHERE k.match_id = x.id AND k.lapsed_at IS NULL AND k.withdrawn_at IS NULL
                          AND k.confirmed_as = 'umpire' AND k.acknowledged_at IS NULL) THEN
          v_block := 'already_confirmed';
        END IF;
        IF v_block IS NOT NULL THEN
          v_ok := false; v_why := v_block;
        ELSIF result_hand_on_log(x.id, v_me) IS NOT NULL THEN
          v_ok := false; v_why := 'you_wrote_this_log';
        ELSE
          v_ok := true; v_why := NULL;
        END IF;
        v_keep := v_ok OR v_why IN ('innings_unsealed', 'amendment_pending', 'ball_held', 'you_wrote_this_log');
        v_kind := CASE WHEN v_ok THEN 'confirm' ELSE 'blocked' END;
        v_by := CASE WHEN NOT v_ok THEN v_why END;
      END IF;
    END IF;

    IF v_keep THEN
      a_id := a_id || x.id;  a_start := a_start || x.starts_at;  a_status := a_status || x.status;
      a_home := a_home || coalesce(fixture_side_label(x.school_id, x.team_code), x.team_code, 'Home');
      a_away := a_away || coalesce(fixture_side_label(x.away_school_id, x.away_team_code), x.opponent, 'Away');
      a_comp := a_comp || x.competition_id;  a_kind := a_kind || v_kind;  a_by := a_by || v_by;
      a_close := a_close || v_close;  a_dat := a_dat || c.disputed_at;
      a_pend := a_pend || result_pending_since(x.id, v_state);
      a_done := a_done || (SELECT k.completed_at FROM match_completion k WHERE k.match_id = x.id);
      a_ump := a_ump || v_ump;  a_also := a_also || c.umpire_also;
    END IF;
  END LOOP;

  RETURN QUERY
    SELECT u.id, u.st, u.status, u.home, u.away, u.comp, u.kind, u.blk, u.closes, u.dat, u.pend, u.done, u.ump, u.also
      FROM unnest(a_id, a_start, a_status, a_home, a_away, a_comp, a_kind, a_by, a_close, a_dat, a_pend, a_done, a_ump, a_also)
           AS u(id, st, status, home, away, comp, kind, blk, closes, dat, pend, done, ump, also)
     ORDER BY (u.pend IS NULL), u.st, u.id
     LIMIT 200;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION results_to_confirm() IS
  'db/185: the director''s and the organiser''s list (db/114, db/182), each match folded once. The same rows as db/182''s for every reader (db/99 §161).';
REVOKE ALL ON FUNCTION results_to_confirm() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION results_to_confirm() TO scrbrd_app;

-- Supabase's own roles (db/182's V4): never theirs.
DO $managed$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION results_to_confirm() FROM %I', r);
    END IF;
  END LOOP;
END $managed$;


-- ── Refuse to commit a file that did not do what it says ───────────
DO $check$
DECLARE v text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'results_to_confirm()'::regprocedure AND prosecdef AND provolatile = 's'
                    AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(proconfig, '{}'))) THEN
    RAISE EXCEPTION 'db/185: results_to_confirm() is not a STABLE SECURITY DEFINER with a pinned search_path';
  END IF;
  IF NOT has_function_privilege('scrbrd_app', 'results_to_confirm()'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'db/185: the application cannot call results_to_confirm()';
  END IF;
  SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = 'results_to_confirm()'::regprocedure AND a.grantee <> p.proowner
     AND NOT (a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'EXECUTE');
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/185: results_to_confirm() grants %', v; END IF;
  -- One fold a match: the doors that fold again are not asked.
  SELECT prosrc INTO v FROM pg_proc WHERE oid = 'results_to_confirm()'::regprocedure;
  IF position('match_official_core(' IN v) > 0 OR position('match_confirmable(' IN v) > 0
     OR position('result_ack_refusal(' IN v) > 0 OR position('result_confirm_blocker(' IN v) > 0
     OR (length(v) - length(replace(v, 'match_result_compute(', ''))) / length('match_result_compute(') <> 1 THEN
    RAISE EXCEPTION 'db/185: results_to_confirm() folds a match more than once';
  END IF;
END $check$;
