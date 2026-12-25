-- ══════════════════════════════════════════════════════════════════
--  224 · An older ball put right, in its own place
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Four columns on two tables, two functions, and the readers
-- below. No policy, trigger, role or capability changes, and no row is written.
--
-- WHY. An approved correction could only take a ball out, so every later over
-- moved, and the bowlers', batters' and the wicket's names with it. Now the ball
-- as it should have been stands in the old one's place, and every other ball
-- stays as it was bowled. packages/scoring works out what that takes
-- (correction.mjs) and the approval's void carries it; the fold reads it there.
--
-- THE ONE RULE. SQL does not work a correction out again. The server hands over
-- the rows as the fold reads them, in the transaction that approves, and
-- ball_event_live reads them (ball_event_rejudged.standing, beside db/121's
-- striker). ball_event itself is never changed: both versions stay.
--
-- WHAT THIS CHANGES
--   + scoring_amendment.asked       what the ball should have been, as it was asked
--     scoring_amendment.planned     the voids and rows the approver's own server worked out
--   + ball_event_rejudged.standing  a row as it counts now, or {"gone": true}
--   + scoring_amendment_plan()      records a plan, for the approver, in his transaction
--   + scoring_amendment_stand()     writes its rows; called by the approval alone
--   ~ ball_event_live               a corrected row reads as corrected
--   ~ scoring_amendment_decide()    the plan's rows, then its voids, then the result
--   ~ over_places(), over_end_places(), bowler_over, innings_result_state()   the umpire's word a plan adds
--   ~ innings_result_state()        counts the empty ends, 0, 1 or 2, as the fold does:
--                                   two gone and one come in is one still empty
--   ~ match_seals_stand(), results_to_confirm()   every void of one approval is that approval's
--   ~ public_match_log()            a void's ball and its plan (the API swaps each id for a pseudonym)
--   ~ ball_log_text_pinned()        ball_event_live's text is this file's
--
-- A MATCH ALREADY ON RECORD READS AS IT DID: no row has a plan. §6 proves it on
-- the database it is pasted into, and a figure that moved stops the paste.
--
-- TO PASTE: after db/218, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f), before the server that writes a plan.
-- Safe to paste twice. SCHEMA FIRST: services/api/expected-migrations.json lists
-- 224. Its proof is db/99 §204.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DROP TABLE IF EXISTS pg_temp._v224_bodies;
CREATE TEMP TABLE _v224_bodies (fn text PRIMARY KEY, was text, mine text);
INSERT INTO _v224_bodies VALUES
  ('scoring_amendment_decide(uuid,boolean,text)', '7484e857a1be5cea1ccec2366725b004', '8a1bbc71b43618e94d7832ecc26a8445'),
  ('innings_result_state(uuid,smallint,jsonb,boolean)', '634015ac5a9644963a180a321ed530cd', 'aa4321965a24dab1285a5950e60c399c'),
  ('over_places(uuid,smallint,integer,text,text,jsonb)', '417e5d2574f52a533eacd9f1ea2a8c04', '8147589001d70787eb6125001057029d'),
  ('over_end_places(uuid,smallint,integer)', '88be213075541d2cb1cf0c8d95fc0a59', '02b15d57dd501e8f468ac912c5a133ca'),
  ('match_seals_stand(uuid)', 'd8ff5511e14e9e40e1198738ca04fdab', 'c055b7c456cda65172c3c6d3a978d015'),
  ('results_to_confirm()', 'c210b4b6da5980ff1b561a6c32e58ccc', 'cec4de869ce2840ef31b657dc8c125fd'),
  ('public_match_log(uuid,integer)', '32f4bbb68b86f990ffa93186b362da57', '692a21ec8d247381507665cd92eaad6c'),
  ('ball_log_text_pinned()', '736e44be1aa182b9823f128592c65b8f', '682b802a25de15ca293025dfde37a324');
CREATE OR REPLACE FUNCTION pg_temp._v224_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;
-- Each piece found once and replaced, all in one go: a body half changed does not compile.
CREATE OR REPLACE FUNCTION pg_temp._v224_patch(p_fn text, VARIADIC p_pairs text[]) RETURNS void AS $$
DECLARE v_def text := pg_get_functiondef(p_fn::regprocedure); v_crlf boolean; v_was text; v_now text; v_n integer;
BEGIN
  IF pg_temp._v224_fold(p_fn) = (SELECT b.mine FROM pg_temp._v224_bodies b WHERE b.fn = p_fn) THEN RETURN; END IF;
  v_crlf := position(E'
' IN v_def) > 0;
  FOR i IN 1 .. array_length(p_pairs, 1) / 2 LOOP
    v_was := p_pairs[2 * i - 1]; v_now := p_pairs[2 * i];
    IF v_crlf THEN v_was := replace(v_was, E'
', E'
'); v_now := replace(v_now, E'
', E'
'); END IF;
    v_n := (length(v_def) - length(replace(v_def, v_was, ''))) / length(v_was);
    IF v_n <> 1 THEN RAISE EXCEPTION 'db/224: % holds piece % of what is replaced % times, not once', p_fn, i, v_n; END IF;
    v_def := replace(v_def, v_was, v_now);
  END LOOP;
  EXECUTE v_def;
END $$ LANGUAGE plpgsql;

DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regprocedure('over_places(uuid,smallint,integer,text,text,jsonb)') IS NULL OR to_regclass('ball_event_rejudged') IS NULL THEN
    RAISE EXCEPTION 'db/224 needs db/218: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/224: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR r IN SELECT * FROM pg_temp._v224_bodies LOOP
    h := pg_temp._v224_fold(r.fn);
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/224: % is neither the earlier file''s body nor this file''s own (%); read what changed it before pasting', r.fn, h;
    END IF;
  END LOOP;
  h := md5(ball_log_norm(pg_get_viewdef('ball_event_live'::regclass)));
  IF h NOT IN ('818cb7d85603be38940bfa87ea48ed01', '46aab1ec30f9c504e5656f65d17a5ef1') THEN
    RAISE EXCEPTION 'db/224: ball_event_live is neither db/152''s nor this file''s (%); read what changed it before pasting', h;
  END IF;
END $guard$;

-- Every figure this file could move, as it reads now. §6 reads it again.
CREATE OR REPLACE FUNCTION pg_temp._v224_figures() RETURNS TABLE (what text, k text, v text) AS $$
  SELECT 'log', b.match_id::text, md5(string_agg(b::text, '|' ORDER BY b.seq)) FROM ball_event_live b GROUP BY b.match_id
  UNION ALL SELECT 'result', m.id::text, r::text FROM (SELECT DISTINCT b.match_id AS id FROM ball_event b) m, LATERAL match_result_compute(m.id) r
  UNION ALL SELECT 'public log', m.id::text, (SELECT md5(string_agg(x::text, '|' ORDER BY x.seq)) FROM public_match_log(m.id, 0) x)
              FROM (SELECT DISTINCT b.match_id AS id FROM ball_event b) m
  UNION ALL SELECT 'over', o.match_id || '/' || o.innings || '/' || o.over_no || '/' || o.bowler_id, o::text FROM bowler_over o
$$ LANGUAGE sql;
DROP TABLE IF EXISTS pg_temp._v224_before;
CREATE TEMP TABLE _v224_before AS SELECT * FROM pg_temp._v224_figures();

-- ── 1 · Where a correction is kept ─────────────────────────────────
ALTER TABLE scoring_amendment ADD COLUMN IF NOT EXISTS asked jsonb;
ALTER TABLE scoring_amendment ADD COLUMN IF NOT EXISTS planned jsonb;
ALTER TABLE ball_event_rejudged ADD COLUMN IF NOT EXISTS standing jsonb;
COMMENT ON COLUMN scoring_amendment.asked IS
  'db/224: what the ball should have been, as it was asked: {replacement} the whole ball, or {neverBowled: true}; and facedNext, who faced the next ball, where the change made that uncertain. NULL: asked before this file.';
COMMENT ON COLUMN scoring_amendment.planned IS
  'db/224: scoring_amendment_plan()''s, in the transaction that approved: {head, by, at, voids, rows}. Whoever asked cannot set one that counts: the approval reads only its own.';
COMMENT ON COLUMN ball_event_rejudged.standing IS
  'db/224: the row as the fold reads it after an approved correction (its columns and payload), or {"gone": true} for one that counts for nobody. ball_event_live reads it. NULL: only who faced was re-judged (db/121).';

-- ── 2 · The log as it counts ───────────────────────────────────────
CREATE OR REPLACE VIEW ball_event_live WITH (security_invoker = false, security_barrier = true) AS
SELECT b.id, b.match_id, b.school_id, b.seq, b.epoch, b.innings,
       b.scorer_user_id, b.device_id, b.idempotency_key, b.client_seq, b.client_ts, b.server_ts,
       b.kind,
       CASE WHEN b.kind = 'retire' AND b.ball_type = 'W'
                 AND retirement_resumed(b.match_id, b.innings, b.seq, b.payload->>'batter') THEN NULL
            ELSE ball_type_as_folded(b.kind, CASE WHEN r.standing IS NULL THEN b.ball_type ELSE r.standing->>'ball_type' END) END AS ball_type,
       -- db/224: an approved correction stands in the old ball's place, as the fold reads it.
       CASE WHEN r.standing IS NULL THEN b.value ELSE (r.standing->>'value')::smallint END AS value,
       CASE WHEN r.standing IS NULL THEN b.shot ELSE r.standing->>'shot' END AS shot,
       CASE WHEN r.standing IS NULL THEN b.contact ELSE r.standing->>'contact' END AS contact,
       CASE WHEN r.standing IS NULL THEN b.trajectory ELSE r.standing->>'trajectory' END AS trajectory,
       CASE WHEN r.standing IS NULL THEN b.seg ELSE (r.standing->>'seg')::smallint END AS seg,
       CASE WHEN r.standing IS NULL THEN b.zone ELSE r.standing->>'zone' END AS zone,
       -- db/121 (the Laws audit, F4): who faced, as the fold re-judged it.
       CASE WHEN r.seq IS NOT NULL THEN r.striker_id ELSE b.striker_id END AS striker_id,
       b.non_striker_id, b.bowler_id,
       CASE WHEN r.standing IS NULL THEN b.dismissed_id ELSE (r.standing->>'dismissed_id')::uuid END AS dismissed_id,
       CASE WHEN b.kind = 'retire' AND b.ball_type = 'W'
                 AND retirement_resumed(b.match_id, b.innings, b.seq, b.payload->>'batter') THEN NULL
            ELSE CASE WHEN r.standing IS NULL THEN b.dismissal ELSE r.standing->>'dismissal' END END AS dismissal,
       CASE WHEN r.standing IS NULL THEN b.payload ELSE r.standing->'payload' END AS payload, b.recovered,
       CASE WHEN r.standing IS NULL THEN b.theta ELSE (r.standing->>'theta')::smallint END AS theta,
       CASE WHEN r.standing IS NULL THEN b.radius ELSE (r.standing->>'radius')::numeric(3,2) END AS radius,
       CASE WHEN r.standing IS NULL THEN b.placement_source ELSE r.standing->>'placement_source' END AS placement_source,
       CASE WHEN r.standing IS NULL THEN b.placement_null ELSE r.standing->>'placement_null' END AS placement_null,
       CASE WHEN r.standing IS NULL THEN b.close_position ELSE r.standing->>'close_position' END AS close_position,
       CASE WHEN r.standing IS NULL THEN b.capture_profile ELSE r.standing->>'capture_profile' END AS capture_profile,
       -- db/71: the nth super over this row's innings is, from the innings' last
       -- innings_start that counts. Each row read is one the reader may read:
       -- pinned, the same match and school as this readable ball; else the
       -- reader's own SELECT has it.
       (SELECT innings_super_over(s.payload)
          FROM ball_event s
         WHERE s.match_id = b.match_id AND s.innings = b.innings AND s.kind = 'innings_start'
           AND CASE WHEN (SELECT ball_log_pinned()) AND s.school_id = b.school_id THEN true
                    ELSE s.id IN (SELECT ball_event_visible_ids()) END
           AND NOT EXISTS (SELECT 1 FROM ball_event v
                            WHERE v.match_id = s.match_id AND v.kind = 'void' AND v.payload->>'target' = s.idempotency_key
                              AND CASE WHEN (SELECT ball_log_pinned()) AND v.school_id = s.school_id THEN true
                                       ELSE v.id IN (SELECT ball_event_visible_ids()) END)
         ORDER BY s.seq DESC LIMIT 1)                                   AS super_over
  FROM (
         -- Pinned: a ball at its match's school. ball_event_read and
         -- ball_event's pad guard, asked once of the match (§0 pins the
         -- policies stated here).
         SELECT e.* FROM ball_event e
          WHERE (SELECT ball_log_pinned())
            AND (e.match_id, e.school_id) IN (
                  SELECT m.id, m.school_id FROM match m
                   WHERE -- Row security does not apply to the caller (the table's
                         -- owner, a definer of his, a role that bypasses it): no
                         -- policy, as for db/121's view read by the same caller.
                         NOT row_security_active('ball_event'::regclass)
                      OR ( -- pad_scope_select (db/50): a pad's credential reads its own match
                         COALESCE(((NOT app_pad_scoped()) OR (m.id = app_pad_match())), false)
                     AND ( -- ball_event_read, its arms in its own order: the host's
                           -- branch (db/02, db/129)
                           (app_can('fixture.read'::text, m.school_id, match_team(m.id), NULL::uuid, m.id)
                            AND ((NOT (SELECT app_reader_is_pupil())) OR (m.id = ANY ((SELECT my_own_side_fixtures())::uuid[]))
                                 OR pupil_side_on('fixture.read'::text, m.school_id, match_team(m.id), NULL::uuid, m.id)))
                           -- the away branch (db/97), its read of match under match's own policies
                        OR ((m.away_school_id IS NOT NULL)
                            AND app_can('fixture.read'::text, m.away_school_id, m.away_team_code, NULL::uuid, m.id)
                            AND ((NOT (SELECT app_reader_is_pupil())) OR (m.id = ANY ((SELECT my_own_side_fixtures())::uuid[]))
                                 OR pupil_side_on('fixture.read'::text, m.away_school_id, m.away_team_code, NULL::uuid, m.id))
                            -- match under its own row security, if it applies to the caller
                            AND ((NOT row_security_active('match'::regclass))
                             OR (-- match's pad_scope_select (RESTRICTIVE)
                                 (NOT app_pad_scoped())
                            AND ( -- match_trip_driver_read
                                  (m.id IN (SELECT trip_driven_matches()))
                                  -- match_read
                               OR (app_can('fixture.read'::text, m.school_id, m.team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)
                                   AND ((NOT (SELECT app_reader_is_pupil()))
                                        OR pupil_side_on('fixture.read'::text, m.school_id, m.team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)))
                               OR (app_can('fixture.read'::text, m.away_school_id, m.away_team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)
                                   AND ((NOT (SELECT app_reader_is_pupil()))
                                        OR pupil_side_on('fixture.read'::text, m.away_school_id, m.away_team_code, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, m.id)))
                               OR (m.id IN (SELECT r.match_id FROM my_fixture_ends('fixture.read'::text) r(match_id, school_id, team_code)))))))
                           -- the session's own fixtures
                        OR (m.id = ANY ((SELECT my_child_fixtures())::uuid[]))
                        OR (m.id = ANY ((SELECT my_own_sheet_fixtures())::uuid[]))
                        OR (m.id = ANY ((SELECT my_own_side_fixtures())::uuid[])))))
         UNION ALL
         -- Pinned: a ball at any other school, only if the reader's own
         -- SELECT has it (asked only for such a ball: none today).
         SELECT e.* FROM ball_event e JOIN match m ON m.id = e.match_id
          WHERE (SELECT ball_log_pinned())
            AND CASE WHEN e.school_id <> m.school_id THEN e.id IN (SELECT ball_event_visible_ids()) ELSE false END
         UNION ALL
         -- Not pinned: exactly the balls the reader's own SELECT returns.
         SELECT e.* FROM ball_event e
          WHERE NOT (SELECT ball_log_pinned())
            AND e.id IN (SELECT ball_event_visible_ids())
       ) b
  -- ball_event_rejudged_read is "its ball is readable", which b is, under the
  -- table's pad guard (§0 pins both); not pinned, the reader's own SELECT.
  LEFT JOIN ball_event_rejudged r ON r.match_id = b.match_id AND r.seq = b.seq
                                 AND CASE WHEN (SELECT ball_log_pinned())
                                          THEN (NOT row_security_active('ball_event_rejudged'::regclass)) OR (NOT app_pad_scoped())
                                          ELSE (r.match_id, r.seq) IN (SELECT k.match_id, k.seq FROM ball_event_rejudged_visible_keys() k) END
 WHERE b.kind <> 'void'
   AND (r.standing IS NULL OR NOT r.standing ? 'gone')
   -- NOT EXISTS rather than NOT IN, as db/02 explains.
   AND NOT EXISTS (
         SELECT 1 FROM ball_event v
          WHERE v.match_id = b.match_id
            AND v.kind = 'void'
            AND v.payload->>'target' = b.idempotency_key
            AND NOT v.payload ? 'replacement'
            AND CASE WHEN (SELECT ball_log_pinned()) AND v.school_id = b.school_id THEN true
                     ELSE v.id IN (SELECT ball_event_visible_ids()) END);


-- The umpire's word a plan puts straight after a ball (payload.overCall): 'over'
-- takes the count to the over's end, as his over_call does.
CREATE OR REPLACE FUNCTION balls_since_the_umpires_word(p_match uuid, p_innings smallint, p_seq integer) RETURNS integer AS $$
  SELECT count(*)::integer FROM ball_event_live b
   WHERE b.match_id = p_match AND b.innings = p_innings AND b.seq < p_seq
     AND b.kind = 'ball' AND ball_counts_in_over(b.ball_type, b.payload)
     AND b.seq > coalesce((SELECT max(c.seq) FROM ball_event_live c
                            WHERE c.match_id = p_match AND c.innings = p_innings AND c.seq < p_seq
                              AND ((c.kind = 'over_call' AND c.payload->>'call' = 'over')
                                   OR (c.kind = 'ball' AND c.payload->>'overCall' = 'over')
                                   OR (c.kind = 'ball' AND NOT ball_counts_in_over(c.ball_type, c.payload)
                                       AND ball_is_fair(c.ball_type, c.payload)))), -1)
$$ LANGUAGE sql STABLE PARALLEL SAFE;
COMMENT ON FUNCTION balls_since_the_umpires_word(uuid, smallint, integer) IS
  'db/224: the balls of the over before this row since the umpire''s word last ended one (db/218''s count, and the word a correction''s plan adds). As its caller.';

CREATE OR REPLACE FUNCTION over_end_places(p_match uuid, p_innings smallint, p_seq integer) RETURNS integer AS $$
  SELECT to_over_end(balls_since_the_umpires_word(p_match, p_innings, p_seq))
$$ LANGUAGE sql STABLE PARALLEL SAFE;
CREATE OR REPLACE FUNCTION over_places(p_match uuid, p_innings smallint, p_seq integer, p_kind text, p_ball_type text, p_payload jsonb)
RETURNS integer AS $$
  SELECT CASE
    WHEN p_kind = 'ball' AND p_payload->>'overCall' = 'over' THEN
      ball_counts_in_over(p_ball_type, p_payload)::integer
      + to_over_end(balls_since_the_umpires_word(p_match, p_innings, p_seq) + ball_counts_in_over(p_ball_type, p_payload)::integer)
    WHEN p_kind = 'ball' AND ball_counts_in_over(p_ball_type, p_payload) THEN 1
    WHEN (p_kind = 'over_call' AND p_payload->>'call' = 'over') OR (p_kind = 'ball' AND ball_is_fair(p_ball_type, p_payload)) THEN
      over_end_places(p_match, p_innings, p_seq)
    ELSE 0 END
$$ LANGUAGE sql STABLE PARALLEL SAFE;

-- An over's balls: a ball the plan's word follows ends its over, or opens it again.
DO $bowler_over$
DECLARE v text := pg_get_viewdef('bowler_over'::regclass);
  e constant text := $t$OR ((b.kind = 'ball'::text) AND ball_is_fair(b.ball_type, b.payload))) AS ends$t$;
BEGIN
  IF position('overCall' IN v) > 0 THEN RETURN; END IF;
  IF md5(v) <> '7e281aca9968d4b86aedfb5c6438b25b' THEN RAISE EXCEPTION 'db/224: bowler_over is not db/218''s (%)', md5(v); END IF;
  v := replace(v, $t$((b.kind = 'over_call'::text) AND ((b.payload ->> 'call'::text) = 'one_more'::text)) AS again$t$,
                  $t$coalesce((b.kind = 'over_call'::text AND (b.payload ->> 'call'::text) = 'one_more'::text)
                               OR (b.kind = 'ball'::text AND (b.payload ->> 'overCall'::text) = 'one_more'::text), false) AS again$t$);
  v := replace(v, e, $t$OR ((b.kind = 'ball'::text) AND (ball_is_fair(b.ball_type, b.payload) OR coalesce((b.payload ->> 'overCall'::text) = 'over'::text, false)))) AS ends$t$);
  IF (length(v) - length(replace(v, 'overCall', ''))) / 8 <> 2 THEN RAISE EXCEPTION 'db/224: bowler_over was not changed in its two places'; END IF;
  EXECUTE 'CREATE OR REPLACE VIEW bowler_over WITH (security_invoker = true) AS ' || v;
END $bowler_over$;

-- ── 3 · The innings' state: that word, and how many ends are empty ──
SELECT pg_temp._v224_patch('innings_result_state(uuid,smallint,jsonb,boolean)',
$was$  v_empty   boolean := false;   -- a wicket or a retirement, and nobody in yet$was$,
$now$  v_ends    integer := 2;       -- db/224: the ends with nobody at them, 0, 1 or 2$now$,
$was$        v_ids := v_ids || v_id;
        IF v_named THEN v_squad := v_squad + 1; END IF;
      END LOOP;
      v_empty := false; v_last := false;$was$,
$now$        v_ids := v_ids || v_id;
        IF v_named THEN v_squad := v_squad + 1; END IF;
      END LOOP;
      -- db/224: one named fills one end; both named, or a change of ends, both.
      v_ends := CASE WHEN coalesce(e.striker_id::text, e.payload->>'striker') IS NOT NULL AND coalesce(e.non_striker_id::text, e.payload->>'nonStriker') IS NOT NULL
                     THEN 0 ELSE greatest(v_ends - 1, 0) END;
      v_last := false;$now$,
$was$v_last := v_empty AND e.payload->'last'$was$,
$now$v_last := v_ends > 0 AND e.payload->'last'$now$,
$was$THEN v_wk := v_wk + 1; v_empty := true; END IF;$was$,
$now$THEN v_wk := v_wk + 1; v_ends := least(v_ends + 1, 2); END IF;$now$,
$was$<> 'timed_out' THEN v_empty := true; END IF;$was$,
$now$<> 'timed_out' THEN v_ends := least(v_ends + 1, 2); END IF;$now$,
$was$      ELSIF ball_is_fair(e.ball_type, e.payload) THEN v_balls := v_balls + to_over_end(v_balls); v_open := false; END IF;$was$,
$now$      ELSIF ball_is_fair(e.ball_type, e.payload) THEN v_balls := v_balls + to_over_end(v_balls); v_open := false; END IF;
      -- db/224: the umpire's word a correction's plan puts after this ball.
      IF e.payload->>'overCall' = 'over' THEN v_balls := v_balls + to_over_end(v_balls); v_open := false;
      ELSIF e.payload->>'overCall' = 'one_more' THEN v_open := v_balls > 0 AND v_balls % 6 = 0; END IF;$now$);

-- ── 4 · The approval ───────────────────────────────────────────────
-- The approver's server, holding the match's lock: what this correction writes.
-- Refused for anybody the approval itself refuses; and it counts for nobody else
-- and in no other transaction (by, at), nor if the log has moved (head).
CREATE OR REPLACE FUNCTION scoring_amendment_plan(p_amendment uuid, p_head integer, p_voids jsonb, p_rows jsonb) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a scoring_amendment%ROWTYPE;
BEGIN
  SELECT * INTO a FROM scoring_amendment WHERE id = p_amendment;
  IF NOT FOUND OR a.state <> 'pending' OR a.requested_by = app_user_id()
     OR app_can('scoring.amend.approve', a.school_id, match_team(a.match_id), NULL, a.match_id) IS NOT TRUE THEN
    RETURN false;   -- scoring_amendment_decide() says why
  END IF;
  -- db/38's order: the session row, then the amendment's.
  PERFORM 1 FROM scoring_session s WHERE s.match_id = a.match_id FOR UPDATE;
  IF p_head IS DISTINCT FROM (SELECT coalesce(max(b.seq), 0) FROM ball_event b WHERE b.match_id = a.match_id) THEN RETURN false; END IF;
  IF jsonb_typeof(p_voids) IS DISTINCT FROM 'array' OR jsonb_array_length(p_voids) = 0 OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array'
     OR p_voids->0->>'target' IS DISTINCT FROM a.target_key THEN
    RAISE EXCEPTION 'scoring_amendment_plan: not a plan for this amendment' USING ERRCODE = '22023';
  END IF;
  -- Whoever is named on strike is a batter of that innings (db/121's rule).
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_rows) AS x(seq integer, striker_id uuid, standing jsonb)
      LEFT JOIN ball_event t ON t.match_id = a.match_id AND t.seq = x.seq
     WHERE t.id IS NULL
        OR (x.striker_id IS NOT NULL AND x.striker_id IS DISTINCT FROM t.striker_id
            AND NOT EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = a.match_id AND b.innings = t.innings
                                AND x.striker_id IN (b.striker_id, b.non_striker_id))
            AND NOT EXISTS (SELECT 1 FROM ball_event b CROSS JOIN LATERAL jsonb_array_elements(public_json_array(b.payload -> 'squad')) AS e(member)
                             WHERE b.match_id = a.match_id AND b.innings = t.innings AND b.kind = 'innings_start'
                               AND public_ref_uuid(coalesce(e.member ->> 'id', e.member #>> '{}')) = x.striker_id))) THEN
    RAISE EXCEPTION 'scoring_amendment_plan: a row that is not in this match, or a batter who is not in its innings' USING ERRCODE = '22023';
  END IF;
  UPDATE scoring_amendment SET planned = jsonb_build_object('head', p_head, 'by', app_user_id(), 'at', now(), 'voids', p_voids, 'rows', p_rows)
   WHERE id = p_amendment;
  RETURN true;
END $$;
COMMENT ON FUNCTION scoring_amendment_plan(uuid, integer, jsonb, jsonb) IS
  'db/224: what approving this correction writes, worked out by the fold (correction.mjs) for the approver, under the match''s lock. False: not his to approve, or the log has moved.';

-- The plan's rows, before its voids: whoever hears of a void reads the match as
-- it now stands. Every corrected row of the match, whole, and who faced the later
-- balls of the innings. Not granted: the approval calls it, as its owner.
CREATE OR REPLACE FUNCTION scoring_amendment_stand(p_amendment uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a scoring_amendment%ROWTYPE; t record;
BEGIN
  SELECT * INTO a FROM scoring_amendment WHERE id = p_amendment;
  SELECT b.innings, b.seq INTO t FROM ball_event b WHERE b.match_id = a.match_id AND b.idempotency_key = a.target_key;
  DELETE FROM ball_event_rejudged r USING ball_event b
   WHERE r.match_id = a.match_id AND b.match_id = r.match_id AND b.seq = r.seq
     AND (r.standing IS NOT NULL OR (b.innings = t.innings AND b.seq > t.seq));
  INSERT INTO ball_event_rejudged (match_id, seq, striker_id, standing, amendment_id)
  SELECT a.match_id, x.seq, x.striker_id, x.standing, a.id
    FROM jsonb_to_recordset(a.planned->'rows') AS x(seq integer, striker_id uuid, standing jsonb)
  ON CONFLICT (match_id, seq) DO UPDATE SET striker_id = EXCLUDED.striker_id, standing = EXCLUDED.standing,
                                            amendment_id = EXCLUDED.amendment_id, rejudged_at = EXCLUDED.rejudged_at;
END $$;
COMMENT ON FUNCTION scoring_amendment_stand(uuid) IS 'db/224: the rows of an approved correction''s plan. scoring_amendment_decide()''s alone.';
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['scoring_amendment_plan(uuid, integer, jsonb, jsonb)', 'scoring_amendment_stand(uuid)', 'balls_since_the_umpires_word(uuid, smallint, integer)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
END $grants$;
GRANT EXECUTE ON FUNCTION scoring_amendment_plan(uuid, integer, jsonb, jsonb) TO scrbrd_app;
GRANT EXECUTE ON FUNCTION balls_since_the_umpires_word(uuid, smallint, integer) TO scrbrd_app;

SELECT pg_temp._v224_patch('scoring_amendment_decide(uuid,boolean,text)',
$was$  -- (4) authored by the requester, approved by the caller
$was$,
$now$  -- db/224: the plan the approver's server made in this transaction, over this log.
  -- A plan from anybody else, or another time, is no plan.
  IF a.planned IS NOT NULL AND (a.planned->>'by' IS DISTINCT FROM app_user_id()::text OR (a.planned->>'at')::timestamptz IS DISTINCT FROM now()
                                OR (a.planned->>'head')::integer IS DISTINCT FROM v_seq - 1) THEN
    a.planned := NULL;
    UPDATE scoring_amendment SET planned = NULL WHERE id = p_amendment;
  END IF;
  IF a.planned IS NOT NULL THEN PERFORM scoring_amendment_stand(a.id); END IF;

  -- (4) authored by the requester, approved by the caller
$now$,
$was$     jsonb_build_object('target', a.target_key,
                        'amendment', a.id,
                        'approved_by', app_user_id()));
$was$,
$now$     coalesce(a.planned->'voids'->0, '{}'::jsonb) - 'innings'
       || jsonb_build_object('target', a.target_key,
                        'amendment', a.id,
                        'approved_by', app_user_id()));

  -- db/224: what the plan leaves in the match's other innings, each in its own log.
  INSERT INTO ball_event
    (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id,
     idempotency_key, client_seq, client_ts, kind, payload)
  SELECT a.match_id, a.school_id, v_seq + x.k::integer - 1, v_epoch, (x.v->>'innings')::smallint, a.requested_by,
         'amendment', v_key || ':' || (x.v->>'innings'), v_seq + x.k::integer - 1, now(), 'void',
         (x.v - 'innings' - 'target') || jsonb_build_object('amendment', a.id, 'approved_by', app_user_id())
    FROM jsonb_array_elements(a.planned->'voids') WITH ORDINALITY AS x(v, k)
   WHERE x.k > 1;
$now$,
$was$  -- ...and as it has it after the void: the audit line (db/69).
$was$,
$now$  -- db/224: everybody whose figures it could have moved, looked at again (db/121's rule), in each innings it writes to.
  IF a.planned IS NOT NULL THEN
    PERFORM milestone_recheck(a.match_id, z.innings, z.who, true)
       FROM (SELECT b.innings, coalesce(array_agg(DISTINCT u.id) FILTER (WHERE u.id IS NOT NULL), '{}') AS who
               FROM ball_event b LEFT JOIN ball_event_rejudged r ON r.match_id = b.match_id AND r.seq = b.seq
               CROSS JOIN LATERAL unnest(ARRAY[b.striker_id, b.bowler_id, b.dismissed_id, r.striker_id, (r.standing->>'dismissed_id')::uuid]) AS u(id)
              WHERE b.match_id = a.match_id AND b.kind = 'ball'
                AND b.innings IN (SELECT (x.v->>'innings')::smallint FROM jsonb_array_elements(a.planned->'voids') AS x(v))
              GROUP BY b.innings) z;
    PERFORM recognition_correction_for(a.match_id);
  END IF;

  -- ...and as it has it after the void: the audit line (db/69).
$now$);

-- ── 5 · Every void of one approval is that approval's ──────────────
SELECT pg_temp._v224_patch('match_seals_stand(uuid)',
$was$s.applied_key = a.idempotency_key$was$,
$now$(s.applied_key = a.idempotency_key OR (s.planned IS NOT NULL AND a.idempotency_key = s.applied_key || ':' || a.innings))$now$);
SELECT pg_temp._v224_patch('results_to_confirm()',
$was$s.applied_key = a.idempotency_key$was$,
$now$(s.applied_key = a.idempotency_key OR (s.planned IS NOT NULL AND a.idempotency_key = s.applied_key || ':' || a.innings))$now$);

-- What a void of an approval carries, for the public fold. The API keeps each field
-- it knows and swaps each id for its pseudonym (redact.mjs); who asked is never here.
SELECT pg_temp._v224_patch('public_match_log(uuid,integer)',
$was$           'boundary',       b.payload -> 'boundary',
$was$,
$now$           'boundary',       b.payload -> 'boundary',
           -- db/224: a correction's ball, and what keeps the rest as it was bowled
           'replacement',    CASE WHEN b.kind = 'void' THEN b.payload -> 'replacement' END,
           'plan',           CASE WHEN b.kind = 'void' THEN b.payload -> 'plan' END,
$now$);

-- ball_event_live's text is this file's now; and its live pin made again (db/152).
SELECT pg_temp._v224_patch('ball_log_text_pinned()',
$was$818cb7d85603be38940bfa87ea48ed01$was$,
$now$46aab1ec30f9c504e5656f65d17a5ef1$now$);
SELECT ball_log_repin();

-- ── 6 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v224_bodies LOOP
    IF pg_temp._v224_fold(r.fn) IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/224: % is not this file''s body after the paste (%)', r.fn, pg_temp._v224_fold(r.fn);
    END IF;
  END LOOP;
  IF md5(ball_log_norm(pg_get_viewdef('ball_event_live'::regclass))) <> '46aab1ec30f9c504e5656f65d17a5ef1' OR ball_log_pinned() IS NOT TRUE THEN
    RAISE EXCEPTION 'db/224: ball_event_live is not this file''s, or not pinned (%)', md5(ball_log_norm(pg_get_viewdef('ball_event_live'::regclass)));
  END IF;
  SELECT string_agg(coalesce(b.what, a.what) || ' ' || coalesce(b.k, a.k), ', ') INTO v
    FROM pg_temp._v224_before b FULL JOIN pg_temp._v224_figures() a ON a.what = b.what AND a.k = b.k
   WHERE a.v IS DISTINCT FROM b.v;
  IF v IS NOT NULL THEN RAISE EXCEPTION 'db/224: these read differently after the paste: %', left(v, 600); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'bowler_over'::regclass AND 'security_invoker=true' = ANY (coalesce(c.reloptions, '{}'))) THEN
    RAISE EXCEPTION 'db/224: bowler_over is no longer security_invoker';
  END IF;
END $check$;

RESET lock_timeout;
