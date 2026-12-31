-- ══════════════════════════════════════════════════════════════════
--  260 · A boy's date of birth is his own side's
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 30 Dec 2026, asked "Should a coach see exact birth
-- dates only for his own side's boys?": "Yes, own side only."
-- docs/design/READERS_child_data.md A2; AGE_GROUPS_AND_TEAMS.md §2.
--
-- THE RULE. A coach, an assistant coach and a team manager read the exact date
-- of a boy of a side they work with now, and somebody with two sides reads
-- both. Of any other boy at the school they read his AGE GROUP for the year
-- (U15), and never the date, the year or an age in years. Whoever holds
-- player.age.read for the whole school (the office, the principal, the
-- director, sports admin, medical, fitness, the owner) reads what they read
-- before; so do a parent of their own child and a boy of himself.
--
--   ~ player_masked                  `born` asks about the boy's own side, as his
--                                    address does. It asked about any side.
--   + age_group_told(born, day)      his group as it may be told: U9 to U19, and
--                                    20 for "over U19", so no number is his age
--   + player_age_groups()            each boy's group, to whoever holds
--                                    player.age.read anywhere at his school
--   ~ squad_over_age                 the sheet's coach reads the group of a boy of
--                                    another side who is too old for it. The same
--                                    rows as before.
--   ~ match_squad_age_eligible()     its two sentences say his group and no age.
--                                    WHO IS REFUSED DOES NOT MOVE.
--   ~ guardian_link_note()           (db/216) a safeguarding officer who also
--                                    coaches a side reads the birth year of a boy
--                                    of that side only. The office, as before.
--
-- NOTHING ELSE GIVES A DATE TO A SIDE'S COACH, and each was read: the list of
-- boys over their side's group (db/240) and the audit log's corrections ask of
-- his own side already; two boys of one name (db/223) and the imports read the
-- date through player_masked, and follow it; a date's corrections, confirming,
-- sign-in and identity numbers are the office's. The capability and the roles
-- that hold it do not move.
--
-- TO PASTE: after db/251, as the schema owner, as ONE TRANSACTION, all of it or
-- none. Safe to paste twice. After it, db/47, db/58, db/216 and db/240 are not to
-- be pasted again: each would undo part of it. Its proof is db/99 §239.

SET lock_timeout = '10s';

DROP TABLE IF EXISTS pg_temp._v260_before;
DO $guard$
DECLARE v text;
BEGIN
  IF to_regprocedure('age_group_number(date,date,text)') IS NULL OR to_regclass('squad_over_age') IS NULL OR to_regprocedure('guardian_link_note(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/260 needs the files up to db/240: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player_masked'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/260: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  v := pg_get_viewdef('player_masked'::regclass);
  IF v !~ 'app_can\(''player\.age\.read''::text, school_id, (''\*''::text|team_code), id, NULL::uuid\) THEN born' THEN
    RAISE EXCEPTION 'db/260: player_masked does not read born as the files before left it; look before replacing it';
  END IF;
  CREATE TEMP TABLE _v260_before AS SELECT v AS def;
END $guard$;


-- ── 1 · His date, to his own side's people ─────────────────────────
-- Built as db/58 builds it, from tables.mjs's whole list (rls.test.mjs holds it to that).
DO $mask_player$
DECLARE cols text;
BEGIN
  SELECT string_agg(
           CASE WHEN g.capability IS NOT NULL
                THEN format('CASE WHEN app_can(%L, %s, %s, %s, NULL) THEN %I ELSE NULL END AS %I',
                            g.capability,
                            'player.school_id',
                            g.team_anchor,
                            'player.id',
                            c.column_name, c.column_name)
                ELSE format('%I', c.column_name)
           END, ', ' ORDER BY c.ordinal_position)
    INTO cols
    FROM information_schema.columns c
    LEFT JOIN (VALUES ('born', 'player.age.read', 'player.team_code'), ('id_number', 'player.identity.read', 'player.team_code'), ('email', 'player.pii.read', 'player.team_code'), ('phone', 'player.pii.read', 'player.team_code'), ('hometown', 'player.pii.read', 'player.team_code'), ('houseatschool', 'player.pii.read', 'player.team_code'), ('address', 'player.pii.read', 'player.team_code'), ('guardian', 'player.pii.read', 'player.team_code'), ('height', 'player.biometric.read', 'player.team_code'), ('weight', 'player.biometric.read', 'player.team_code'), ('fitness', 'medical.status.read', 'player.team_code')) AS g(column_name, capability, team_anchor)
           ON g.column_name = c.column_name
   WHERE c.table_schema = 'public' AND c.table_name = 'player';

  EXECUTE format(
    -- security_invoker, as db/09 says at length: without it the view reads
    -- player as its owner and every row reaches everyone.
    'CREATE OR REPLACE VIEW player_masked WITH (security_barrier = true, security_invoker = true) AS SELECT %s FROM player',
    cols);
END
$mask_player$;


-- ── 2 · His group, which is all another side's coach is told ───────
/** His age group on a day as it may be told: U9 stands for all below it, 20 for all over U19. Unknown is NULL. */
CREATE OR REPLACE FUNCTION age_group_told(p_born date, p_on date) RETURNS integer AS $$
  SELECT CASE WHEN p_born IS NOT NULL THEN least(20, greatest(9, age_group_number(p_born, p_on))) END
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/** Each boy's group for this year. An invoker: the caller's own roster rows and no others. */
CREATE OR REPLACE FUNCTION player_age_groups() RETURNS TABLE (player_id uuid, age_group integer) AS $$
  SELECT p.id, age_group_told(p.born, sa_today())
    FROM player p
   WHERE p.born IS NOT NULL AND app_can('player.age.read', p.school_id, '*'::text, p.id, NULL::uuid)
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

COMMENT ON FUNCTION player_age_groups() IS 'db/260: a boy''s age group for this year, to whoever holds player.age.read anywhere at his school. His date is his own side''s.';

-- db/240's, with the group told to every reader of the row who may read groups at the boy's school.
CREATE OR REPLACE VIEW squad_over_age
  WITH (security_barrier = true, security_invoker = true) AS
SELECT q.match_id, q.player_id, p.school_id, p.full_name, e.team_code, CASE q.side WHEN 'away' THEN fixture_side_label(m.school_id, m.team_code) ELSE m.opponent END AS opponent, m.starts_at,
       CASE WHEN app_can('player.age.read', p.school_id, '*'::text, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
            THEN age_group_told(p.born, sa_date(m.starts_at)) END AS own_group
  FROM match_squad q JOIN match m ON m.id = q.match_id JOIN player p ON p.id = q.player_id
 CROSS JOIN LATERAL (SELECT CASE q.side WHEN 'away' THEN m.away_school_id ELSE m.school_id END AS school_id, CASE q.side WHEN 'away' THEN m.away_team_code ELSE m.team_code END AS team_code) e
 CROSS JOIN LATERAL (SELECT app_can('player.age.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid) AS dates) w
 WHERE NOT q.withdrawn AND m.starts_at > now() AND sa_date(m.starts_at) >= DATE '2027-01-01' AND p.born IS NOT NULL AND p.school_id = e.school_id
   AND e.team_code ~ '^U([1-9]|1[0-6])[A-F]?$' AND age_group_number(p.born, sa_date(m.starts_at)) > substring(e.team_code FROM '^U([0-9]{1,2})')::integer
   AND (w.dates OR app_can('team.select', e.school_id, e.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id));
COMMENT ON VIEW squad_over_age IS 'db/240, db/260: a boy on the sheet of a coming fixture who is over its age group, and his group. A person takes him off.';


-- ── 3 · The sheet's refusal, in his group and not his age; and the year beside a link ──
DO $words$
DECLARE
  v text := pg_get_functiondef('guardian_link_note(uuid)'::regprocedure); r record;
BEGIN
  -- The one other body that asked of any side: the same change as `born`'s.
  IF strpos(v, 'app_can(''player.age.read'', p.school_id, p.team_code, p.id, NULL::uuid)') = 0 THEN
    IF length(v) - length(replace(v, 'app_can(''player.age.read'', p.school_id, ''*''::text, p.id, NULL::uuid)', '')) <> length('app_can(''player.age.read'', p.school_id, ''*''::text, p.id, NULL::uuid)') THEN
      RAISE EXCEPTION 'db/260: guardian_link_note() is not as db/216 left it; read what changed it before pasting';
    END IF;
    EXECUTE replace(v, 'app_can(''player.age.read'', p.school_id, ''*''::text, p.id, NULL::uuid)', 'app_can(''player.age.read'', p.school_id, p.team_code, p.id, NULL::uuid)');
  END IF;

  v := pg_get_functiondef('match_squad_age_eligible()'::regprocedure);
  IF strpos(v, 'db/260') > 0 THEN RETURN; END IF;
  FOR r IN SELECT * FROM (VALUES
    ($a$    RAISE EXCEPTION '% is % on 1 January and cannot play %: the limit is %',
      v_name, extract(year FROM age(v_day::timestamp, v_born::timestamp))::int, v_team, substring(v_team FROM '^U([0-9]{1,2})')
$a$, $b$    RAISE EXCEPTION '% is too old to play % in %', v_name, v_team, extract(year FROM v_on)::int
$b$),
    ($a$  -- His age as the year before ended, the same words for every boy of his group: the day is nobody's birthday.
$a$, $b$  -- db/260: his group and no age, for whoever picks him may be another side's coach.
$b$),
    ($a$  RAISE EXCEPTION '% was % on %, so he %cannot play %',
    v_name, v_group - 1, to_char(v_day - 1, 'FMDD FMMonth YYYY'),
    CASE WHEN v_group <= 19 THEN 'is U' || v_group || ' and ' ELSE '' END, v_team
$a$, $b$  RAISE EXCEPTION '% is % for % and cannot play %',
    v_name, CASE WHEN v_group <= 19 THEN 'U' || v_group ELSE 'over U19' END, extract(year FROM v_day)::int, v_team
$b$)) x(was, now_) LOOP
    IF length(v) - length(replace(v, r.was, '')) <> length(r.was) THEN
      RAISE EXCEPTION 'db/260: match_squad_age_eligible() is not as db/240 left it; read what changed it before pasting';
    END IF;
    v := replace(v, r.was, r.now_);
  END LOOP;
  EXECUTE v;
END $words$;


-- ── 4 · Who may call what, and nothing but this moved ──────────────
DO $after$
DECLARE r text; was text; is_ text;
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON squad_over_age FROM %s', r);
    EXECUTE format('REVOKE ALL ON FUNCTION age_group_told(date,date), player_age_groups() FROM %s', r);
  END LOOP;
  GRANT SELECT ON squad_over_age TO scrbrd_app;
  GRANT EXECUTE ON FUNCTION age_group_told(date,date), player_age_groups() TO scrbrd_app;

  -- player_masked is the view it was, but for the one side `born` asks about.
  SELECT b.def INTO was FROM _v260_before b;
  is_ := pg_get_viewdef('player_masked'::regclass);
  IF is_ IS DISTINCT FROM replace(was, 'app_can(''player.age.read''::text, school_id, ''*''::text, id, NULL::uuid) THEN born', 'app_can(''player.age.read''::text, school_id, team_code, id, NULL::uuid) THEN born')
     OR is_ !~ 'app_can\(''player\.age\.read''::text, school_id, team_code, id, NULL::uuid\) THEN born' THEN
    RAISE EXCEPTION 'db/260: player_masked is not the view it was with one change; read what changed it before pasting';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'player_masked'::regclass AND c.reloptions @> ARRAY['security_invoker=true', 'security_barrier=true']) THEN
    RAISE EXCEPTION 'db/260: player_masked lost security_invoker or security_barrier';
  END IF;
END $after$;

DROP TABLE _v260_before;
RESET lock_timeout;
