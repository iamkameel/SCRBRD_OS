-- ══════════════════════════════════════════════════════════════════
--  244 · A link or a list made in December runs through the season to come
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. A side's link for parents (db/196) and a claim-by date left empty
-- on the staff list (db/92) and the family list (db/174) end with the school
-- season that is running. Made on 28 December for the new season, they were dead
-- on 1 January: the parent met an ended link, and a name on the list nobody had
-- claimed was past its date. From 2 December they end with the season about to
-- begin, the same day db/240 starts asking about it (age_group_season()).
--
--   + season_in_hand_ends(date)  the last day of that school season
--   ~ team_invite_issue(), register_upload(), family_register_upload(): one line each
--
-- A date somebody typed stands. Nothing already made is moved: a link was shown to
-- its coach with its last day on it, and a claim-by date may have been typed.
-- No capability, role or policy changes, and nothing is written when this is pasted.
--
-- TO PASTE: after db/243, as the schema owner, as ONE TRANSACTION, all of it or
-- none: psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor with the whole file in one
-- run. Safe to paste twice. Its proof is db/99 §224.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('age_group_season(date)') IS NULL OR to_regprocedure('first_aid_reminder_put(uuid,text,timestamptz,uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'db/244: paste db/240 to db/243 first';
  END IF;
END $guard$;

/** The last day of the school season asked about on p_on: this year's, or from 2 December the next's. NULL where the calendar holds no such season. */
CREATE OR REPLACE FUNCTION season_in_hand_ends(p_on date DEFAULT sa_today()) RETURNS date AS $$
  SELECT s.ends_on FROM season s WHERE s.level = 'school' AND s.label = age_group_season(p_on)::text
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DO $one_line$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('team_invite_issue(uuid,text)', 'v_ends'),
    ('register_upload(uuid,jsonb,boolean,uuid[])', 'v_default'),
    ('family_register_upload(uuid,jsonb,boolean,uuid[])', 'v_default')) x(fn, var) LOOP
    v := pg_get_functiondef(r.fn::regprocedure);
    CONTINUE WHEN strpos(v, 'season_in_hand_ends()') > 0;
    r.var := 'SELECT s.ends_on INTO ' || r.var || ' FROM season s
   WHERE s.level = ''school'' AND sa_today() BETWEEN s.starts_on AND s.ends_on
   ORDER BY s.ends_on LIMIT 1;|' || r.var || ' := season_in_hand_ends();   -- db/244';
    IF length(v) - length(replace(v, split_part(r.var, '|', 1), '')) <> length(split_part(r.var, '|', 1)) THEN
      RAISE EXCEPTION 'db/244: % is not as the file before left it; read what changed it before pasting', r.fn;
    END IF;
    EXECUTE replace(v, split_part(r.var, '|', 1), split_part(r.var, '|', 2));
  END LOOP;
END $one_line$;

DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON FUNCTION season_in_hand_ends(date) FROM %s', r);
  END LOOP;
  -- The three call it as their owner.
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['team_invite_issue(uuid,text)', 'register_upload(uuid,jsonb,boolean,uuid[])', 'family_register_upload(uuid,jsonb,boolean,uuid[])']) f
              JOIN pg_proc p ON p.oid = f::regprocedure WHERE NOT p.prosecdef OR strpos(p.prosrc, 'season_in_hand_ends()') = 0) THEN
    RAISE EXCEPTION 'db/244: a link or a list does not read the season in hand';
  END IF;
  IF season_in_hand_ends(DATE '2026-12-01') IS DISTINCT FROM DATE '2026-12-31' OR season_in_hand_ends(DATE '2026-12-02') IS DISTINCT FROM DATE '2027-12-31'
     OR season_in_hand_ends(DATE '2027-01-01') IS DISTINCT FROM DATE '2027-12-31' THEN
    RAISE EXCEPTION 'db/244: the season in hand does not turn on 2 December';
  END IF;
END $grants$;

RESET lock_timeout;
