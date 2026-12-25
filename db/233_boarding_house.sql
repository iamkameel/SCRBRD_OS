-- ══════════════════════════════════════════════════════════════════
--  233 · The boarding house: which boys board, and where
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/BOARDING_HOUSE.md, slice 1 (Kameel, 25 Dec 2026).
-- Where a boy sleeps is his own private record. This file lets a school's
-- office write it down, shows it to his family, and prints a day sheet for
-- each house. It has no other reader: no house staff, no coach.
--
-- ── 1 · THE SWITCH ──────────────────────────────────────────────────
-- A module, `boarding`. Off for every school until the platform grants it, and
-- a school may hide it again (feature_enabled()). Every function below asks it
-- first, so switched off nothing is read, written or named.
--
-- ── 2 · WHAT IS KEPT ────────────────────────────────────────────────
--   boarding_house   a school's house: its name, and its breakfast and supper
--                    times, which the day sheet needs.
--   boarder          one boy's place in one house, by date: full or weekly,
--                    the day it starts and the day it stops (that night he is
--                    not there). One open place a boy. A change is an act: a
--                    move closes one row and opens another, and a row put right
--                    is withdrawn and written again, each with who and when.
-- The application has no privilege on either table.
--
-- ── 3 · WHO ─────────────────────────────────────────────────────────
-- WRITES AND READS: the school's office (boarding.house.manage, a new
-- capability, the school administrator's), through a role at that school:
-- boarding_office(). Never a support session, a platform-wide key or the pad.
-- READS HIS OWN: his guardian by a live, checked and agreed link, and the boy
-- himself where his own sign-in is open: my_boarding().
-- Each read by the office goes in the access log.
--
-- ── 4 · THE DAY SHEET ───────────────────────────────────────────────
-- boarding_sheet() runs AS ITS READER over the fixtures, team sheets and buses:
-- row security answers for each, and it shows nothing he could not open there.
-- The one thing it joins is the office's own list.
--
-- ── 5 · WHEN HE LEAVES THE SCHOOL ───────────────────────────────────
-- A row in player_departure (db/180) closes his place on the day he left, and
-- withdraws one that had not begun. If he comes back, the office adds him again.
--
-- WHAT MOVES: the module's row, the capability and its two holders, the two
-- tables, one trigger on player_departure, and the functions below. No earlier
-- function or policy is replaced. Its proof is db/99 §213.
--
-- TO PASTE: after db/230, as the schema owner, as one run. Safe twice.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('lift_cuts_ok(uuid)') IS NULL OR to_regprocedure('lift_live_link(uuid,uuid,text)') IS NULL
     OR to_regprocedure('recognition_self_players()') IS NULL OR to_regprocedure('feature_enabled(text,uuid,uuid)') IS NULL
     OR to_regprocedure('log_restricted_read(text,uuid[],text[],uuid)') IS NULL OR to_regprocedure('sa_date(timestamptz)') IS NULL
     OR to_regclass('player_departure') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'role_capability' AND column_name = 'second_step') THEN
    RAISE EXCEPTION 'db/233 needs the files up to db/230: paste them first';
  END IF;
END $guard$;

-- ── 1 · The switch and the capability ────────────────────────────
INSERT INTO feature_flag (key, kind, label, enabled, reason) VALUES
  ('boarding', 'module', 'Boarding', false,
   'Off until the platform grants it to a school that boards: it records where children sleep.')
ON CONFLICT (key) DO NOTHING;

INSERT INTO capability (name) VALUES ('boarding.house.manage') ON CONFLICT (name) DO NOTHING;
INSERT INTO role_capability (role, capability) VALUES
  ('superadmin',  'boarding.house.manage'),
  ('schooladmin', 'boarding.house.manage')
ON CONFLICT DO NOTHING;
-- A level 2 read, as a guardian's name is: the second sign-in step (db/209) does not ask for it.
UPDATE role_capability SET second_step = false WHERE capability = 'boarding.house.manage' AND second_step;

-- ── 2 · The two tables ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS boarding_house (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id    uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 60),
  breakfast_at time,
  supper_at    time,
  created_by   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  closed_by    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  closed_at    timestamptz,
  UNIQUE (id, school_id)
);
COMMENT ON TABLE boarding_house IS 'db/233: a school''s boarding houses. Read and written only through the db/233 functions, by that school''s office.';
CREATE UNIQUE INDEX IF NOT EXISTS boarding_house_one_name ON boarding_house (school_id, lower(name)) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS boarder (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id    uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  school_id    uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  house_id     uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('full', 'weekly')),
  valid_from   date NOT NULL,
  -- The day he stops: that night he is not in the house.
  valid_until  date CHECK (valid_until > valid_from),
  set_by       uuid REFERENCES app_user(id) ON DELETE SET NULL,
  set_at       timestamptz NOT NULL DEFAULT now(),
  ended_by     uuid REFERENCES app_user(id) ON DELETE SET NULL,
  ended_at     timestamptz,
  -- The row this one was written to put right.
  corrects     uuid REFERENCES boarder(id) ON DELETE SET NULL,
  withdrawn_by uuid REFERENCES app_user(id) ON DELETE SET NULL,
  withdrawn_at timestamptz,
  withdrawn_why text CHECK (withdrawn_why IN ('put_right', 'never_there', 'left_school')),
  CONSTRAINT boarder_house_here FOREIGN KEY (house_id, school_id) REFERENCES boarding_house (id, school_id) ON DELETE CASCADE,
  CONSTRAINT boarder_withdrawn_whole CHECK ((withdrawn_at IS NULL) = (withdrawn_why IS NULL)),
  CONSTRAINT boarder_ended_whole CHECK ((valid_until IS NULL) = (ended_at IS NULL))
);
COMMENT ON TABLE boarder IS 'db/233: a boy''s dated place in a boarding house. A child''s private record: read only through boarding_list(), boarders_on() and my_boarding().';
CREATE UNIQUE INDEX IF NOT EXISTS boarder_one_open ON boarder (player_id) WHERE withdrawn_at IS NULL AND valid_until IS NULL;
CREATE INDEX IF NOT EXISTS boarder_player_idx ON boarder (player_id);
CREATE INDEX IF NOT EXISTS boarder_school_idx ON boarder (school_id) WHERE withdrawn_at IS NULL;
CREATE INDEX IF NOT EXISTS boarder_house_idx ON boarder (house_id);

ALTER TABLE boarding_house ENABLE ROW LEVEL SECURITY;
ALTER TABLE boarder ENABLE ROW LEVEL SECURITY;

-- ── 3 · Who may, and is it on ────────────────────────────────────
CREATE OR REPLACE FUNCTION boarding_office(p_school uuid) RETURNS boolean AS $$
  SELECT p_school IS NOT NULL AND lift_cuts_ok(p_school)
     AND coalesce(app_can('boarding.house.manage', p_school, '*'::text,
                          '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid), false)
     AND coalesce(feature_enabled('boarding', p_school, app_user_id()), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · The houses ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION boarding_house_save(p_id uuid, p_school uuid, p_name text, p_breakfast time, p_supper time)
RETURNS TABLE (ok boolean, reason text, id uuid) AS $$
#variable_conflict use_column
DECLARE
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_school uuid := p_school; v_id uuid;
BEGIN
  IF p_id IS NOT NULL THEN
    SELECT h.school_id INTO v_school FROM boarding_house h WHERE h.id = p_id AND h.closed_at IS NULL FOR UPDATE;
  END IF;
  IF NOT boarding_office(v_school) THEN RETURN QUERY SELECT false, 'not_permitted', NULL::uuid; RETURN; END IF;
  IF length(v_name) NOT BETWEEN 2 AND 60 THEN RETURN QUERY SELECT false, 'name_required', NULL::uuid; RETURN; END IF;
  IF p_supper <= p_breakfast THEN RETURN QUERY SELECT false, 'supper_before_breakfast', NULL::uuid; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM boarding_house h WHERE h.school_id = v_school AND h.closed_at IS NULL AND lower(h.name) = lower(v_name)
                AND h.id IS DISTINCT FROM p_id) THEN
    RETURN QUERY SELECT false, 'already_a_house', NULL::uuid; RETURN;
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO boarding_house (school_id, name, breakfast_at, supper_at, created_by, updated_by)
    VALUES (v_school, v_name, p_breakfast, p_supper, app_user_id(), app_user_id()) RETURNING boarding_house.id INTO v_id;
  ELSE
    UPDATE boarding_house h SET name = v_name, breakfast_at = p_breakfast, supper_at = p_supper, updated_by = app_user_id(), updated_at = now()
     WHERE h.id = p_id;
    v_id := p_id;
  END IF;
  RETURN QUERY SELECT true, NULL::text, v_id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION boarding_house_close(p_id uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_school uuid;
BEGIN
  SELECT h.school_id INTO v_school FROM boarding_house h WHERE h.id = p_id AND h.closed_at IS NULL FOR UPDATE;
  IF NOT boarding_office(v_school) THEN RETURN QUERY SELECT false, 'not_permitted'; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM boarder b WHERE b.house_id = p_id AND b.withdrawn_at IS NULL AND (b.valid_until IS NULL OR b.valid_until > sa_today())) THEN
    RETURN QUERY SELECT false, 'boys_in_house'; RETURN;
  END IF;
  UPDATE boarding_house SET closed_at = now(), closed_by = app_user_id() WHERE boarding_house.id = p_id;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · His place ────────────────────────────────────────────────
-- What is wrong with this place for this boy, or NULL. `p_except` is a row
-- being put right. Internal: the caller has been asked for already.
CREATE OR REPLACE FUNCTION boarder_problem(p_school uuid, p_player uuid, p_house uuid, p_kind text, p_from date, p_until date, p_except uuid)
RETURNS text AS $$
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM player p WHERE p.id = p_player AND p.school_id = p_school) THEN 'player_unknown'
    WHEN EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p_player AND d.returned_on IS NULL) THEN 'has_left'
    WHEN NOT EXISTS (SELECT 1 FROM boarding_house h WHERE h.id = p_house AND h.school_id = p_school AND h.closed_at IS NULL) THEN 'no_such_house'
    WHEN p_kind IS NULL OR p_kind NOT IN ('full', 'weekly') THEN 'kind_unknown'
    WHEN p_from IS NULL THEN 'from_required'
    WHEN p_from < sa_today() - 3650 OR p_from > sa_today() + 400 OR p_until > sa_today() + 400 THEN 'day_too_far'
    WHEN p_until <= p_from THEN 'stops_before_he_starts'
    WHEN EXISTS (SELECT 1 FROM boarder b WHERE b.player_id = p_player AND b.withdrawn_at IS NULL AND b.id IS DISTINCT FROM p_except
                   AND daterange(b.valid_from, b.valid_until) && daterange(p_from, p_until)
                   -- A new place, with no end, may cut short the one he is in.
                   AND NOT (p_except IS NULL AND b.valid_from < p_from)) THEN 'overlaps'
  END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- He boards here from this day. If he is in a house already he moves: that
-- place stops on the same day, and both rows stay.
CREATE OR REPLACE FUNCTION boarder_set(p_player uuid, p_house uuid, p_kind text, p_from date)
RETURNS TABLE (ok boolean, reason text, id uuid) AS $$
#variable_conflict use_column
DECLARE v_school uuid; v_why text; v_id uuid;
BEGIN
  SELECT h.school_id INTO v_school FROM boarding_house h WHERE h.id = p_house;
  IF NOT boarding_office(v_school) THEN RETURN QUERY SELECT false, 'not_permitted', NULL::uuid; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('boarder:' || p_player, 233));
  v_why := boarder_problem(v_school, p_player, p_house, p_kind, p_from, NULL, NULL);
  IF v_why IS NULL AND EXISTS (SELECT 1 FROM boarder b WHERE b.player_id = p_player AND b.withdrawn_at IS NULL AND b.valid_until IS NULL
                                  AND b.house_id = p_house AND b.kind = p_kind) THEN v_why := 'already_there'; END IF;
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid; RETURN; END IF;
  UPDATE boarder b SET valid_until = p_from, ended_by = app_user_id(), ended_at = now()
   WHERE b.player_id = p_player AND b.withdrawn_at IS NULL AND b.valid_from < p_from AND (b.valid_until IS NULL OR b.valid_until > p_from);
  INSERT INTO boarder (player_id, school_id, house_id, kind, valid_from, set_by)
  VALUES (p_player, v_school, p_house, p_kind, p_from, app_user_id()) RETURNING boarder.id INTO v_id;
  RETURN QUERY SELECT true, NULL::text, v_id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION boarder_end(p_id uuid, p_on date) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE b boarder%ROWTYPE;
BEGIN
  SELECT * INTO b FROM boarder x WHERE x.id = p_id AND x.withdrawn_at IS NULL FOR UPDATE;
  IF NOT boarding_office(b.school_id) THEN RETURN QUERY SELECT false, 'not_permitted'; RETURN; END IF;
  IF b.valid_until <= sa_today() THEN RETURN QUERY SELECT false, 'already_ended'; RETURN; END IF;
  IF p_on IS NULL THEN RETURN QUERY SELECT false, 'day_required'; RETURN; END IF;
  IF p_on <= b.valid_from THEN RETURN QUERY SELECT false, 'stops_before_he_starts'; RETURN; END IF;
  IF p_on > sa_today() + 400 THEN RETURN QUERY SELECT false, 'day_too_far'; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM boarder x WHERE x.player_id = b.player_id AND x.id <> b.id AND x.withdrawn_at IS NULL
                AND daterange(x.valid_from, x.valid_until) && daterange(b.valid_from, p_on)) THEN RETURN QUERY SELECT false, 'overlaps'; RETURN; END IF;
  UPDATE boarder SET valid_until = p_on, ended_by = app_user_id(), ended_at = now() WHERE boarder.id = b.id;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A row that is wrong: withdrawn, and written again as it should have been.
-- The boy does not change: for the wrong boy, boarder_withdraw().
CREATE OR REPLACE FUNCTION boarder_put_right(p_id uuid, p_house uuid, p_kind text, p_from date, p_until date)
RETURNS TABLE (ok boolean, reason text, id uuid) AS $$
#variable_conflict use_column
DECLARE b boarder%ROWTYPE; v_why text; v_id uuid;
BEGIN
  SELECT * INTO b FROM boarder x WHERE x.id = p_id AND x.withdrawn_at IS NULL;
  IF NOT boarding_office(b.school_id) THEN RETURN QUERY SELECT false, 'not_permitted', NULL::uuid; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('boarder:' || b.player_id, 233));
  v_why := CASE WHEN (b.house_id, b.kind, b.valid_from) = (p_house, p_kind, p_from) AND b.valid_until IS NOT DISTINCT FROM p_until THEN 'nothing_changed'
                ELSE boarder_problem(b.school_id, b.player_id, p_house, p_kind, p_from, p_until, b.id) END;
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why, NULL::uuid; RETURN; END IF;
  UPDATE boarder x SET withdrawn_at = now(), withdrawn_by = app_user_id(), withdrawn_why = 'put_right' WHERE x.id = b.id AND x.withdrawn_at IS NULL;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_permitted', NULL::uuid; RETURN; END IF;
  INSERT INTO boarder (player_id, school_id, house_id, kind, valid_from, valid_until, set_by, ended_by, ended_at, corrects)
  VALUES (b.player_id, b.school_id, p_house, p_kind, p_from, p_until, app_user_id(),
          CASE WHEN p_until IS NOT NULL THEN app_user_id() END, CASE WHEN p_until IS NOT NULL THEN now() END, b.id) RETURNING boarder.id INTO v_id;
  RETURN QUERY SELECT true, NULL::text, v_id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- He was never there: the wrong boy was written down.
CREATE OR REPLACE FUNCTION boarder_withdraw(p_id uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_school uuid;
BEGIN
  SELECT x.school_id INTO v_school FROM boarder x WHERE x.id = p_id AND x.withdrawn_at IS NULL FOR UPDATE;
  IF NOT boarding_office(v_school) THEN RETURN QUERY SELECT false, 'not_permitted'; RETURN; END IF;
  UPDATE boarder SET withdrawn_at = now(), withdrawn_by = app_user_id(), withdrawn_why = 'never_there' WHERE boarder.id = p_id;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 6 · The school's own list, checked and then saved ────────────
-- As the family list goes in (db/174): a boy by his roster id, checked first,
-- all or nothing. A boy already down for that house and kind is left as he is.
CREATE OR REPLACE FUNCTION boarder_upload(p_school uuid, p_rows jsonb, p_commit boolean DEFAULT false)
RETURNS TABLE (line integer, ok boolean, problem text, detail text, note text) AS $$
#variable_conflict use_column
DECLARE
  e jsonb; i integer := 0; v_line integer; v_player uuid; v_house uuid; v_kind text; v_from date; v_problem text; v_detail text; v_note text;
  v_out jsonb := '[]'; v_seen jsonb := '{}'; v_bad boolean := false; r record;
BEGIN
  IF NOT boarding_office(p_school) THEN RETURN QUERY SELECT 0, false, 'not_permitted', NULL::text, NULL::text; RETURN; END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 THEN
    RETURN QUERY SELECT 0, false, 'no_rows', NULL::text, NULL::text; RETURN;
  END IF;
  IF jsonb_array_length(p_rows) > 400 THEN RETURN QUERY SELECT 0, false, 'too_many_rows', NULL::text, NULL::text; RETURN; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    i := i + 1; v_player := NULL; v_house := NULL; v_from := NULL; v_problem := NULL; v_detail := NULL; v_note := NULL;
    v_line := CASE WHEN e->>'line' ~ '^[0-9]{1,5}$' THEN (e->>'line')::integer ELSE i END;
    v_kind := lower(btrim(coalesce(e->>'kind', '')));
    IF e->>'player_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN v_player := (e->>'player_id')::uuid; END IF;
    SELECT h.id INTO v_house FROM boarding_house h
     WHERE h.school_id = p_school AND h.closed_at IS NULL AND lower(h.name) = lower(btrim(regexp_replace(coalesce(e->>'house', ''), '\s+', ' ', 'g')));
    BEGIN v_from := (e->>'from')::date; EXCEPTION WHEN others THEN v_from := NULL; END;
    v_problem := boarder_problem(p_school, v_player, v_house, v_kind, v_from, NULL, NULL);
    IF v_seen ? v_player::text THEN v_problem := 'twice_in_list'; v_detail := v_seen->>v_player::text; END IF;
    IF v_player IS NOT NULL THEN v_seen := v_seen || jsonb_build_object(v_player::text, v_line); END IF;
    IF v_problem IS NULL OR v_problem = 'overlaps' THEN
      IF EXISTS (SELECT 1 FROM boarder b WHERE b.player_id = v_player AND b.withdrawn_at IS NULL AND b.valid_until IS NULL
                    AND b.house_id = v_house AND b.kind = v_kind) THEN
        v_problem := NULL; v_note := 'already_there';
      ELSIF v_problem IS NULL AND EXISTS (SELECT 1 FROM boarder b WHERE b.player_id = v_player AND b.withdrawn_at IS NULL
                    AND b.valid_from < v_from AND (b.valid_until IS NULL OR b.valid_until > v_from)) THEN
        v_note := 'moves';
      END IF;
    END IF;
    v_bad := v_bad OR v_problem IS NOT NULL;
    v_out := v_out || jsonb_build_array(jsonb_build_object('line', v_line, 'problem', v_problem, 'detail', v_detail, 'note', v_note,
                                                          'player', v_player, 'house', v_house, 'kind', v_kind, 'from', v_from));
  END LOOP;
  IF p_commit AND NOT v_bad THEN
    FOR e IN SELECT value FROM jsonb_array_elements(v_out) LOOP
      CONTINUE WHEN e->>'note' = 'already_there';
      SELECT * INTO r FROM boarder_set((e->>'player')::uuid, (e->>'house')::uuid, e->>'kind', (e->>'from')::date);
      IF NOT r.ok THEN RAISE EXCEPTION 'boarder_upload: line %: %', e->>'line', r.reason; END IF;
    END LOOP;
  END IF;
  RETURN QUERY SELECT (o->>'line')::integer, o->>'problem' IS NULL, o->>'problem', o->>'detail', o->>'note'
                 FROM jsonb_array_elements(v_out) WITH ORDINALITY t(o, n) ORDER BY t.n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 7 · What the office reads ────────────────────────────────────
-- NULL to anybody else, and where the module is off. Withdrawn rows are not
-- drawn. Places that ended in the last year are, so a wrong end can be put right.
CREATE OR REPLACE FUNCTION boarding_list(p_school uuid) RETURNS jsonb AS $$
DECLARE v jsonb; v_ids uuid[];
BEGIN
  IF NOT boarding_office(p_school) THEN RETURN NULL; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'playerId', p.id, 'name', p.full_name, 'side', p.team_code, 'houseId', h.id, 'house', h.name,
                    'kind', b.kind, 'from', b.valid_from, 'until', b.valid_until,
                    'state', CASE WHEN b.valid_until <= sa_today() THEN 'ended' WHEN b.valid_from > sa_today() THEN 'to_come' ELSE 'here' END)
                  ORDER BY lower(h.name), p.full_name, b.valid_from), '[]'), array_agg(DISTINCT p.id)
    INTO v, v_ids
    FROM boarder b JOIN boarding_house h ON h.id = b.house_id JOIN player p ON p.id = b.player_id AND p.school_id = b.school_id
   WHERE b.school_id = p_school AND b.withdrawn_at IS NULL AND (b.valid_until IS NULL OR b.valid_until > sa_today() - 365)
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL);
  IF v_ids IS NOT NULL THEN PERFORM log_restricted_read('boarding.list', v_ids, ARRAY['house', 'kind', 'dates'], p_school); END IF;
  RETURN jsonb_build_object('boarders', v, 'houses', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'breakfast', to_char(h.breakfast_at, 'HH24:MI'), 'supper', to_char(h.supper_at, 'HH24:MI'))
                    ORDER BY lower(h.name)), '[]')
      FROM boarding_house h WHERE h.school_id = p_school AND h.closed_at IS NULL));
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Who boards in each house on one day: the office's own list, for the sheet.
CREATE OR REPLACE FUNCTION boarders_on(p_school uuid, p_day date)
RETURNS TABLE (house_id uuid, house text, breakfast_at time, supper_at time, player_id uuid, name text, kind text) AS $$
#variable_conflict use_column
DECLARE v_ids uuid[];
BEGIN
  IF p_day IS NULL OR NOT boarding_office(p_school) THEN RETURN; END IF;
  SELECT array_agg(b.player_id) INTO v_ids FROM boarder b WHERE b.school_id = p_school AND b.withdrawn_at IS NULL AND b.valid_from <= p_day AND (b.valid_until IS NULL OR b.valid_until > p_day);
  IF v_ids IS NULL THEN RETURN; END IF;
  PERFORM log_restricted_read('boarding.sheet', v_ids, ARRAY['house', 'kind'], p_school);
  RETURN QUERY
    SELECT h.id, h.name, h.breakfast_at, h.supper_at, p.id, p.full_name, b.kind
      FROM boarder b JOIN boarding_house h ON h.id = b.house_id JOIN player p ON p.id = b.player_id AND p.school_id = b.school_id
     WHERE b.school_id = p_school AND b.withdrawn_at IS NULL AND b.valid_from <= p_day AND (b.valid_until IS NULL OR b.valid_until > p_day)
       AND NOT player_departed_now(p.id);
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The day sheet: the boys above who are down to play that day. SECURITY
-- INVOKER on purpose: the match, its sheet and its bus are read as the reader.
CREATE OR REPLACE FUNCTION boarding_sheet(p_school uuid, p_day date)
RETURNS TABLE (house_id uuid, house text, player_id uuid, name text, kind text, match_id uuid, side text, opponent text, ground text,
               starts_at timestamptz, bus boolean, leaves_at timestamptz, back_at timestamptz, early_breakfast boolean, late_supper boolean) AS $$
  SELECT o.house_id, o.house, o.player_id, o.name, o.kind, m.id,
         CASE WHEN q.side = 'away' THEN m.away_team_code ELSE m.team_code END,
         CASE WHEN q.side = 'away' THEN (SELECT s.name FROM school s WHERE s.id = m.school_id) ELSE m.opponent END,
         g.name, m.starts_at, t.n > 0, t.leaves, t.back,
         coalesce((coalesce(t.leaves, m.starts_at) AT TIME ZONE 'Africa/Johannesburg')::time < o.breakfast_at, false),
         coalesce((t.back AT TIME ZONE 'Africa/Johannesburg')::time > o.supper_at, false)
    FROM boarders_on(p_school, p_day) o
    JOIN match_squad q ON q.player_id = o.player_id AND NOT q.withdrawn
    JOIN match m ON m.id = q.match_id AND sa_date(m.starts_at) = p_day AND m.status <> 'abandoned'
    LEFT JOIN ground g ON g.id = m.ground_id
    LEFT JOIN LATERAL (SELECT count(*) AS n, min(x.depart_at) AS leaves, max(x.return_at) AS back
                         FROM trip x WHERE x.match_id = m.id AND x.school_id = p_school AND x.cancelled_at IS NULL) t ON true
   ORDER BY lower(o.house), t.leaves NULLS LAST, m.starts_at, o.name
$$ LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp;

-- ── 8 · What his family reads ────────────────────────────────────
CREATE OR REPLACE FUNCTION my_boarding()
RETURNS TABLE (player_id uuid, house text, kind text, valid_from date, valid_until date, self boolean) AS $$
  SELECT b.player_id, h.name, b.kind, b.valid_from, b.valid_until, b.player_id = ANY (recognition_self_players())
    FROM boarder b JOIN boarding_house h ON h.id = b.house_id JOIN player p ON p.id = b.player_id AND p.school_id = b.school_id
   WHERE lift_cuts_ok(b.school_id)
     AND (b.player_id = ANY (recognition_self_players()) OR EXISTS (SELECT 1 FROM lift_live_link(app_user_id(), b.player_id, 'guardian')))
     AND b.withdrawn_at IS NULL AND (b.valid_until IS NULL OR b.valid_until > sa_today())
     AND NOT player_departed_now(b.player_id)
     AND coalesce(feature_enabled('boarding', b.school_id, app_user_id()), false)
   ORDER BY b.player_id, b.valid_from
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 9 · He leaves the school ─────────────────────────────────────
CREATE OR REPLACE FUNCTION boarder_ends_on_leaving() RETURNS trigger AS $$
BEGIN
  UPDATE boarder SET withdrawn_at = now(), withdrawn_by = NEW.recorded_by, withdrawn_why = 'left_school'
   WHERE player_id = NEW.player_id AND withdrawn_at IS NULL AND valid_from >= NEW.left_on;
  UPDATE boarder SET valid_until = NEW.left_on, ended_by = NEW.recorded_by, ended_at = now()
   WHERE player_id = NEW.player_id AND withdrawn_at IS NULL AND (valid_until IS NULL OR valid_until > NEW.left_on);
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS boarder_ends_on_leaving ON player_departure;
CREATE TRIGGER boarder_ends_on_leaving AFTER INSERT ON player_departure FOR EACH ROW EXECUTE FUNCTION boarder_ends_on_leaving();

-- ── 10 · Whose they are ──────────────────────────────────────────
REVOKE ALL ON boarding_house, boarder FROM PUBLIC, scrbrd_app;
DO $grants$
DECLARE f text; r text; v_all text[] := ARRAY['boarding_office(uuid)', 'boarder_problem(uuid,uuid,uuid,text,date,date,uuid)', 'boarder_ends_on_leaving()'];
  v_app text[] := ARRAY['boarding_house_save(uuid,uuid,text,time,time)', 'boarding_house_close(uuid)', 'boarder_set(uuid,uuid,text,date)', 'boarder_end(uuid,date)',
    'boarder_put_right(uuid,uuid,text,date,date)', 'boarder_withdraw(uuid)', 'boarder_upload(uuid,jsonb,boolean)', 'boarding_list(uuid)',
    'boarders_on(uuid,date)', 'boarding_sheet(uuid,date)', 'my_boarding()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON boarding_house, boarder FROM %I', r); END IF;
  END LOOP;
  FOREACH f IN ARRAY v_all || v_app LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
  FOREACH f IN ARRAY v_app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
END $grants$;

DO $check$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['boarding_house', 'boarder'] LOOP
    IF has_any_column_privilege('scrbrd_app', t, 'SELECT,INSERT,UPDATE') OR has_table_privilege('scrbrd_app', t, 'DELETE,TRUNCATE') THEN
      RAISE EXCEPTION 'db/233: the application may read or write % itself', t;
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(t)) THEN RAISE EXCEPTION 'db/233: row security is off on %', t; END IF;
  END LOOP;
  IF (SELECT enabled FROM feature_flag WHERE key = 'boarding') IS DISTINCT FROM false AND NOT EXISTS (SELECT 1 FROM boarding_house) THEN
    RAISE EXCEPTION 'db/233: boarding is not off by default';
  END IF;
  IF (SELECT string_agg(role, ',' ORDER BY role) FROM role_capability WHERE capability = 'boarding.house.manage') IS DISTINCT FROM 'schooladmin,superadmin' THEN
    RAISE EXCEPTION 'db/233: boarding.house.manage is not the office''s alone';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'boarding_sheet(uuid,date)'::regprocedure) THEN RAISE EXCEPTION 'db/233: the day sheet does not run as its reader'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'boarder_ends_on_leaving' AND tgrelid = 'player_departure'::regclass AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'db/233: the leaving trigger is missing';
  END IF;
END $check$;

RESET lock_timeout;
