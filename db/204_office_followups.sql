-- ══════════════════════════════════════════════════════════════════
--  204 · Follow-ups: held bowling limits on the fixture's day, the
--        owner's recovery route, disabling an account, the captain's mark
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Functions only: no table, column, policy, trigger, role or
-- capability changes, and no row is written.
--
-- WHAT THIS CHANGES
--   1. THE HELD BOWLING LIMIT, ON THE FIXTURE'S DAY. A boy re-dated older keeps
--      his tighter limits until the office says (db/190, REDATING §9 Q3), and
--      db/202 reads an ordinary limit as of the match's day. The held one is
--      now read as of that day too, not today.
--        + born_limits_band(uuid, date)       the held band on a day
--        ~ born_limits_band(uuid)             that, today
--        ~ bowling_directive_for(uuid, date)  reads it, and where the held date
--                                             and the date on record give
--                                             different limits that day, the
--                                             tighter of each figure
--   2. THE OWNER'S WAY BACK IN (db/18). Only POST /api/auth/owner/recover may
--      call owner_recovery_issue(): it runs with nobody signed in, and only in
--      a transaction that route has marked (app.owner_recovery). scrbrd_app
--      alone may execute it. What it does when it runs is unchanged.
--   3. DISABLING AN ACCOUNT (db/90).
--      a. Kameel, 23 Dec 2026, "The school's principal, as well as you": a
--         principal may disable the account of his own school's office
--         (schooladmin) or director of sport, with a reason, on the same record
--         as every other. Every device is signed out, as always.
--           + account_disable_refusal(uuid)   who may DISABLE: whoever
--             auth_office_refusal() lets act, and the principal as above. Never
--             himself, another principal, the platform's, an account with a role
--             at a second school, or one holding a role he could not end (a
--             parent's link, a scorer's) or the DSO's, whose account stays the
--             owner's to disable (ACCOUNT_LIFECYCLE §2.2).
--           ~ account_set_active()            asks it to disable; to enable, still
--                                             auth_office_refusal()
--           ~ account_offboard_preview()      asks it, so the preview and the act
--                                             answer alike
--         auth_office_refusal() itself is untouched: a sign-in code, the sign-ins
--         and claims of an account, a rename and an enable answer as before.
--      b. Before a parent's account is disabled, the office reads which boys she
--         is the only one to answer for. It warns; it refuses nothing.
--           + account_only_parent_for(uuid)   each minor the account is a standing
--             verified guardian of, where no other such guardian can sign in: his
--             name (NULL where the reader may not read him), and whether another
--             parent is linked whose account is off
--   4. PLAYER OF THE MATCH (db/144, db/194). Whoever decides a captain's
--      nomination reads when the scorer marked that boy captain, if the scorer
--      did. The audit (scoring_audit, 'sheet_captain_set') already has it.
--        + match_nomination_captain_mark(uuid)  per side whose open nomination the
--          caller may decide (match_nomination_state().may_decide): the mark's
--          moment, and the last event of the log by then, from which the API says
--          the over. No row for anybody else, or where the coach marked him.
--
-- TO PASTE: after db/203, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). It takes no lock on any table. Safe to
-- paste twice: the second run changes nothing. SCHEMA FIRST:
-- services/api/expected-migrations.json lists 204. Between this paste and the
-- deploy of its API, the recovery page answers an error; DEPLOYING.md says what
-- to do if it is needed in between. Its proof is db/99 §183.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
-- Each body this file replaces must be the earlier file's, or this one's own.
CREATE OR REPLACE FUNCTION pg_temp._v204_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;

DROP TABLE IF EXISTS pg_temp._v204_bodies;
CREATE TEMP TABLE _v204_bodies (fn text PRIMARY KEY, was text, mine text, file text);
INSERT INTO _v204_bodies VALUES
  ('born_limits_band(uuid)',                    '0d6eb6a7802efa87d181002a6186bd6a', 'd84d07eab2d6d390c8d6404c2dc0a820', 'db/190'),
  ('bowling_directive_for(uuid,date)',          'b03c25ca62631d39673efcde8af00b40', '7f39c1bb987e5732725f1e1c1c6758fb', 'db/202'),
  ('owner_recovery_issue(text,text,integer)',   '4c5acdfd1dcb370dcf282cc759891f22', 'bc513b6ffec8179d2c6a4b471fbea2c8', 'db/128'),
  ('account_set_active(uuid,boolean,text)',     '095124be7d690531f0f9928a893dca8f', 'd63887dfcc877b7801b8a1cc8a6526f6', 'db/90'),
  ('account_offboard_preview(uuid)',            '0a6f42eff5278b80317e8b523c6eb07a', '2e092064e8068933a9888ac9b0bb0da3', 'db/90');

DO $guard$
DECLARE r record; h text;
BEGIN
  IF to_regprocedure('account_principal_at(uuid)') IS NULL OR to_regprocedure('account_gone(uuid)') IS NULL
     OR to_regprocedure('auth_office_refusal(uuid)') IS NULL OR to_regprocedure('app_may_grant_at(text,uuid)') IS NULL
     OR to_regprocedure('born_limits_held(uuid)') IS NULL OR to_regprocedure('age_band(date,date)') IS NULL
     OR to_regprocedure('match_nomination_state(uuid)') IS NULL OR to_regprocedure('sheet_captain_set(uuid,text,uuid)') IS NULL
     OR to_regprocedure('majority_on(date)') IS NULL THEN
    RAISE EXCEPTION 'db/204 needs db/203, db/202, db/194, db/190, db/144, db/90 and db/81: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'app_user'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/204: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR r IN SELECT * FROM pg_temp._v204_bodies LOOP
    h := pg_temp._v204_fold(r.fn);
    IF h IS NULL OR h NOT IN (r.was, r.mine) THEN
      RAISE EXCEPTION 'db/204: % is neither %''s body nor this file''s own (md5 of its folded source %); read what changed it before pasting', r.fn, r.file, h;
    END IF;
  END LOOP;
END $guard$;


-- ── 1 · The held bowling limit, on the fixture's day ───────────────
CREATE OR REPLACE FUNCTION born_limits_band(p_player uuid, p_on date) RETURNS text AS $$
  -- age_band() of nothing is 'unknown', a band: none held answers NULL. No day: today.
  SELECT CASE WHEN h IS NOT NULL THEN age_band(h, coalesce(p_on, sa_today())) END FROM born_limits_held(p_player) h
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION born_limits_band(p_player uuid) RETURNS text AS $$
  SELECT born_limits_band(p_player, sa_today())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- THIS IS A CHILD'S BOWLING LIMIT: IN DOUBT, THE STRICTER ANSWER. While the
-- office has not said that his limits follow the corrected date, there are two
-- dates of birth he may have. Each is read on the match's day, and of the two
-- the lower overs a spell and the lower overs a day hold. No limit (NULL) never
-- beats a limit. The band named is the tighter one's, the held one's when equal.
-- With nothing held there is one date, and this is db/202's reading.
CREATE OR REPLACE FUNCTION bowling_directive_for(p_player uuid, p_on date)
RETURNS TABLE (age_band text, pace boolean, max_overs_per_spell smallint, max_overs_per_day smallint) AS $$
  SELECT k.band AS age_band,
         (p.bowling_style IS NULL OR p.bowling_style IN ('F','M')) AS pace,
         CASE WHEN (p.bowling_style IS NULL OR p.bowling_style IN ('F','M')) THEN k.spell END,
         CASE WHEN (p.bowling_style IS NULL OR p.bowling_style IN ('F','M')) THEN k.day END
    FROM player p
    CROSS JOIN LATERAL (
      SELECT (array_agg(l.band ORDER BY l.day NULLS LAST, l.spell NULLS LAST, l.held DESC))[1] AS band,
             min(l.spell) AS spell, min(l.day) AS day
        FROM (SELECT b.band, b.held, coalesce(c.max_overs_per_spell, d.max_overs_per_spell) AS spell,
                     coalesce(c.max_overs_per_day, d.max_overs_per_day) AS day
                FROM (VALUES (age_band(p.born, coalesce(p_on, sa_today())), false),
                             (born_limits_band(p.id, p_on), true)) b(band, held)
                LEFT JOIN bowling_directive d ON d.age_band = b.band
                LEFT JOIN bowling_ceiling_open c ON c.school_id = p.school_id AND b.band = 'open'
               WHERE b.band IS NOT NULL) l) k
   WHERE p.id = p_player;
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;


-- ── 2 · The owner's way back in: the recovery route's alone ────────
CREATE OR REPLACE FUNCTION owner_recovery_issue(
  p_email   text,
  p_hash    text,
  p_ttl_sec integer
) RETURNS TABLE (ok boolean, reason text, expires_at timestamptz) AS $$
DECLARE
  v_user uuid;
  v_exp  timestamptz;
BEGIN
  -- db/204: only the recovery route may call it, with nobody signed in and in
  -- a transaction it has marked. Asked before anything is read.
  IF app_user_id() IS NOT NULL OR current_setting('app.owner_recovery', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'only the recovery route may call owner_recovery_issue()' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT u.id INTO v_user
    FROM app_user u
   WHERE lower(u.email) = lower(btrim(p_email)) AND u.active
   LIMIT 1;

  IF v_user IS NULL THEN
    RETURN QUERY SELECT false, 'not_owner', NULL::timestamptz; RETURN;
  END IF;

  -- The gate on the account. Not "holds superadmin somewhere" — a platform-wide
  -- assignment, live today, the same test db/99 uses for the owner's key.
  IF NOT EXISTS (
    SELECT 1 FROM role_assignment a
     WHERE a.person_id = v_user AND a.role = 'superadmin' AND a.school_id IS NULL AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
  ) THEN
    RETURN QUERY SELECT false, 'not_owner', NULL::timestamptz; RETURN;
  END IF;

  UPDATE login_code SET used_at = now()
   WHERE login_code.user_id = v_user AND login_code.used_at IS NULL;

  v_exp := now() + make_interval(secs => greatest(60, p_ttl_sec));
  INSERT INTO login_code (user_id, code_hash, expires_at, issued_by)
  VALUES (v_user, p_hash, v_exp, v_user);   -- self-issued: no other principal exists here

  RETURN QUERY SELECT true, NULL::text, v_exp;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · Disabling an account ───────────────────────────────────────
-- Who may disable it: NULL, or why not. auth_office_refusal() answers first and
-- its yes stands; the principal is asked about only where it said not_permitted.
-- One code for every other refusal, so it never says what role anybody holds.
CREATE OR REPLACE FUNCTION account_disable_refusal(p_user uuid) RETURNS text AS $$
DECLARE v_no text := auth_office_refusal(p_user); v_school uuid; v_his boolean; v_all boolean;
BEGIN
  IF v_no IS DISTINCT FROM 'not_permitted' OR p_user IS NULL OR p_user = app_user_id() OR account_gone(p_user) THEN
    RETURN v_no;
  END IF;
  SELECT u.school_id INTO v_school FROM app_user u WHERE u.id = p_user;
  -- His own standing appointment there: no support hour, pad or platform account (db/203).
  IF NOT coalesce(account_principal_at(v_school), false) THEN RETURN v_no; END IF;
  SELECT bool_or(a.role IN ('schooladmin', 'directorofsport')),
         -- Every role it holds is at this school and one he could end. The DSO's
         -- account is not his to disable, whatever else it holds.
         bool_and(a.school_id IS NOT DISTINCT FROM v_school AND a.role NOT IN ('principal', 'dso')
                  AND app_may_grant_at(a.role, a.school_id))
    INTO v_his, v_all
    FROM role_assignment a
   WHERE a.person_id = p_user AND a.active
     AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
     AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
     AND (a.expires_at  IS NULL OR a.expires_at  >  now());
  RETURN CASE WHEN coalesce(v_his AND v_all, false) THEN NULL ELSE v_no END;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/90's two doors, one line each, everything else as it was.
DO $doors$
DECLARE r record; v text; k constant text := 'v_no := auth_office_refusal(p_user);';
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('account_set_active(uuid,boolean,text)',
       -- Disabling has its own answer (db/204); enabling asks what it always has.
       'v_no := CASE WHEN p_active THEN auth_office_refusal(p_user) ELSE account_disable_refusal(p_user) END;'),
      ('account_offboard_preview(uuid)', 'v_no := account_disable_refusal(p_user);')) AS t(fn, line) LOOP
    v := pg_get_functiondef(r.fn::regprocedure);
    IF position(r.line IN v) > 0 THEN CONTINUE; END IF;
    IF (length(v) - length(replace(v, k, ''))) / length(k) <> 1 THEN
      RAISE EXCEPTION 'db/204: % does not ask who may act once, as db/90 wrote it', r.fn;
    END IF;
    EXECUTE replace(v, k, r.line);
  END LOOP;
END $doors$;

-- The boys nobody else could answer for while this account is off. Standing: a
-- verified link in force, on a guardian's role in force. Asked of whoever may
-- disable the account, and of nobody else.
CREATE OR REPLACE FUNCTION account_only_parent_for(p_user uuid) RETURNS TABLE (player_name text, other_off boolean) AS $$
  WITH standing AS (
    SELECT DISTINCT g.player_id, a.person_id
      FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
     WHERE a.role = 'guardian' AND a.active AND g.verification_state = 'verified'
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at  IS NULL OR a.expires_at  >  now())
       AND g.valid_from <= sa_today() AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
  SELECT CASE WHEN app_can('player.profile.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
                OR app_can('player.roster.read', p.school_id, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid,
                           '00000000-0000-0000-0000-000000000000'::uuid) THEN p.full_name END,
         EXISTS (SELECT 1 FROM standing o WHERE o.player_id = p.id AND o.person_id <> p_user)
    FROM standing s JOIN player p ON p.id = s.player_id
   WHERE s.person_id = p_user AND p_user <> app_user_id() AND account_disable_refusal(p_user) IS NULL
     AND NOT coalesce(majority_on(p.born) <= sa_today(), false)
     AND NOT EXISTS (SELECT 1 FROM standing o JOIN app_user u ON u.id = o.person_id
                      WHERE o.player_id = p.id AND o.person_id <> p_user AND u.active)
   ORDER BY 1 NULLS LAST, p.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 4 · When the scorer marked the captain who nominated ───────────
-- The last mark on his side before he nominated, where it is his and the scorer
-- made it. up_to_seq: the last ball or act in the log by then, 0 for none. A
-- ball's own moment is when it was bowled, so one that reached the server late
-- still counts; a pad's clock running ahead never puts it after its arrival.
CREATE OR REPLACE FUNCTION match_nomination_captain_mark(p_match uuid)
RETURNS TABLE (side text, marked_at timestamptz, up_to_seq integer) AS $$
  SELECT s.side, k.at,
         coalesce((SELECT max(e.seq) FROM ball_event e WHERE e.match_id = p_match AND least(e.client_ts, e.server_ts) <= k.at), 0)
    FROM match_nomination_state(p_match) s
    JOIN recognition_nomination n ON n.id = s.nomination_id
    CROSS JOIN LATERAL (
      SELECT x.at, x.detail FROM scoring_audit x
       WHERE x.match_id = p_match AND x.event = 'sheet_captain_set' AND x.detail->>'side' = s.side AND x.at <= n.created_at
       ORDER BY x.at DESC, x.id DESC LIMIT 1) k
   WHERE s.may_decide AND k.detail->>'to' = n.nominated_by_player_id::text AND k.detail->>'as' = 'scorer'
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 5 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['born_limits_band(uuid)', 'born_limits_band(uuid,date)', 'bowling_directive_for(uuid,date)',
                           'owner_recovery_issue(text,text,integer)', 'account_disable_refusal(uuid)', 'account_only_parent_for(uuid)',
                           'match_nomination_captain_mark(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    EXECUTE format(CASE WHEN f = 'account_disable_refusal(uuid)' THEN 'REVOKE ALL ON FUNCTION %s FROM scrbrd_app'
                        ELSE 'GRANT EXECUTE ON FUNCTION %s TO scrbrd_app' END, f);
  END LOOP;
END $grants$;


-- ── 6 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE r record; f text;
BEGIN
  FOR r IN SELECT * FROM pg_temp._v204_bodies LOOP
    IF pg_temp._v204_fold(r.fn) IS DISTINCT FROM r.mine THEN
      RAISE EXCEPTION 'db/204: % is not this file''s body after the paste (%)', r.fn, pg_temp._v204_fold(r.fn);
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['born_limits_band(uuid)', 'born_limits_band(uuid,date)', 'bowling_directive_for(uuid,date)',
                           'owner_recovery_issue(text,text,integer)', 'account_disable_refusal(uuid)', 'account_only_parent_for(uuid)',
                           'match_nomination_captain_mark(uuid)', 'account_set_active(uuid,boolean,text)', 'account_offboard_preview(uuid)'] LOOP
    IF NOT (SELECT (prosecdef OR f = 'bowling_directive_for(uuid,date)') AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/204: % is not a definer with its search_path pinned', f;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                 LEFT JOIN pg_roles g ON g.oid = x.grantee
                WHERE p.oid = f::regprocedure AND (x.grantee = 0 OR g.rolname IN ('anon', 'authenticated', 'service_role'))) THEN
      RAISE EXCEPTION 'db/204: % is executable by PUBLIC or a managed host''s API role', f;
    END IF;
    IF has_function_privilege('scrbrd_app', f, 'EXECUTE') IS DISTINCT FROM (f <> 'account_disable_refusal(uuid)') THEN
      RAISE EXCEPTION 'db/204: the application''s right to call % is not what it should be', f;
    END IF;
  END LOOP;
END $check$;

DROP TABLE pg_temp._v204_bodies;
RESET lock_timeout;
