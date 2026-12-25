-- ══════════════════════════════════════════════════════════════════
--  227 · The toss, put right after the innings opened
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 25 Dec 2026: a slip is put right where the person stands.
--
-- WHY. The toss was frozen by any row of the match's log. The pad writes the
-- innings' opening as the toss is confirmed, so a toss confirmed wrong could never
-- be put right. The scorer may now take the opening back while nothing but the
-- choosing stands in it (undo.mjs openingToTakeBack; laws.mjs). Each entry of it is
-- a void in the log, as every Undo is.
--
-- THE RULE. While the match's log has rows and every one of them is undone, whoever
-- holds the pen, on the phone that holds it, may replace the toss. Once anything
-- stands again it is locked as it was. A match with no log reads as before.
--
-- WHAT STAYS. The toss row is replaced, never deleted, and the old answer stays in
-- the voided innings_start. The match stays live: nobody is asked or told again
-- (db/165's guard is not touched), and the groundsman's word is told on a new toss
-- row alone (db/221).
--
-- WHAT THIS CHANGES
--   + toss_taken_back()               the rule above; called by the two below alone
--   ~ match_toss_before_first_ball()  asks it. Its trigger is db/02's
--   ~ scoring_away_pen_toss()         an away scorer holding the pen may replace a
--                                     taken back toss, the host's too
-- No table, policy, role or capability changes, and no row is written.
--
-- TO PASTE: after db/226, as the schema owner, as one run, before the app that takes
-- an opening back. Safe to paste twice. Its proof is db/99 §207.

SET lock_timeout = '10s';

DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regprocedure('scoring_away_pen_toss(uuid,text,text)') IS NULL OR to_regprocedure('pad_resume_toss(uuid,text,text)') IS NULL
     OR to_regclass('hurt_off') IS NULL THEN
    RAISE EXCEPTION 'db/227 needs db/126, db/195 and db/226: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'match_toss'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/227: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('match_toss_before_first_ball()', 'f6de7be86a47384c64dc11ce75842498', '7b11ceb0f8f2a90362bba3fac1b92682'),
      ('scoring_away_pen_toss(uuid,text,text)', '88db2d6da803be4daa52efef3a4d6133', '81866b03c75aba7d1fbec542cd4e6144')) x(fn, was, mine) LOOP
    SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO h FROM pg_proc p WHERE p.oid = to_regprocedure(r.fn);
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/227: % is neither the earlier file''s body nor this file''s own (%); read what changed it before pasting', r.fn, h;
    END IF;
  END LOOP;
END $guard$;

/**
 * May the caller replace this match's toss though its log has rows? Only where every
 * one of them is undone (a void that puts a ball in another's place undoes nothing)
 * and he holds the pen on this phone. It sees the whole log, whoever asks.
 */
CREATE OR REPLACE FUNCTION toss_taken_back(p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM scoring_session s
                  WHERE s.match_id = p_match AND s.state = 'active'
                    AND s.holder_user_id = app_user_id() AND s.holder_device = app_device_id())
     AND EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = p_match)
     AND NOT EXISTS (SELECT 1 FROM ball_event b
                      WHERE b.match_id = p_match AND b.kind <> 'void'
                        AND NOT EXISTS (SELECT 1 FROM ball_event v
                                         WHERE v.match_id = p_match AND v.kind = 'void'
                                           AND v.payload ->> 'target' = b.idempotency_key AND NOT v.payload ? 'replacement'))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION toss_taken_back(uuid) IS
  'db/227: every row of the match''s log is undone and the caller holds the pen on this phone, so he may replace the toss.';

CREATE OR REPLACE FUNCTION match_toss_before_first_ball() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM ball_event WHERE match_id = NEW.match_id) AND NOT toss_taken_back(NEW.match_id) THEN
    RAISE EXCEPTION
      'The toss cannot be changed once play has started. Before a ball is bowled the scorer takes the opening back on the pad; after that, raise a scoring amendment instead.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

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
    WHERE t.called_by = app_user_id() OR toss_taken_back(p_match)
  RETURNING t.won_by, t.decision, bats_first(t.won_by, t.decision), t.called_at;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'toss_recorded' USING ERRCODE = '42501',
      DETAIL = 'The host recorded this match''s toss; the away pen does not overwrite it.';
  END IF;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── Who may call it: the two above, as the owner ───────────────────
DO $grants$
DECLARE r text;
BEGIN
  REVOKE ALL ON FUNCTION toss_taken_back(uuid) FROM PUBLIC, scrbrd_app;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION toss_taken_back(uuid) FROM %I', r); END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              WHERE p.oid = 'toss_taken_back(uuid)'::regprocedure AND a.grantee <> p.proowner) THEN
    RAISE EXCEPTION 'db/227: toss_taken_back() is callable by somebody other than its owner';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'match_toss'::regclass AND t.tgenabled = 'O'
                    AND t.tgfoid = 'match_toss_before_first_ball()'::regprocedure AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'db/227: the toss''s freeze trigger is missing or disabled';
  END IF;
END $grants$;
