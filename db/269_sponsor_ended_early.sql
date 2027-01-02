-- ══════════════════════════════════════════════════════════════════
--  269 · A sponsor's placement, ended early
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/BRAND_PLACEMENTS.md §7.2, D23 and D24, for the
-- placements there are today. A school signs a sponsor and places it for dates;
-- until now nothing could take it down before the last one.
--
-- Whoever may place a sponsor for that school (sponsorship.manage: the principal,
-- the office, the sponsorship lead) ends a placement now, alone, with a reason. It
-- is gone from every place it shows on the next look, and nothing goes in its
-- place. One that has not begun is called off the same way.
--
-- THE AGREED DATES STAY AS AGREED. Ending is a fact of its own: when, who and why,
-- once, and never undone. Putting a sponsor back is a new placement.
--
--   + sponsorship_ended              one row for a placement ended before its last day
--   + sponsorship_has_ended(id)      yes or no, asked by every reader of a standing one
--   + sponsorship_endings()          when, who and why, to whoever reads the placements
--   + sponsorship_end(id, reason)    the one door
--   ~ broadcast_state(uuid)          the overlay's board leaves an ended one out
--   ~ sponsorship_exclusivity_gate() an ended deal blocks nobody from that moment
-- The two changed bodies gain one condition each, and nothing else of theirs moves.
--
-- NOT HERE, of §7.2, and left for after the pilot (slice B1): campaigns, bookings
-- and artwork; the other school taking a brand off its own fixture pages; stopping a
-- whole campaign or a category; the platform's brand_hold; a second person's yes to
-- putting one back; the row in the control log; and how many fixtures it ran on.
--
-- TO PASTE: after db/268, as the schema owner, as ONE TRANSACTION. Safe to paste
-- twice. Its proof is db/99 §248.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regclass('capacity_test') IS NULL OR to_regprocedure('note_share_other_name(uuid,uuid,text)') IS NULL OR to_regprocedure('broadcast_state(uuid)') IS NULL
     OR to_regprocedure('sponsorship_exclusivity_gate()') IS NULL THEN
    RAISE EXCEPTION 'db/269 needs db/268: paste it first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'sponsorship'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/269: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;

-- ── 1 · That it ended ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sponsorship_ended (
  sponsorship_id uuid PRIMARY KEY REFERENCES sponsorship(id) ON DELETE CASCADE,
  ended_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_by       uuid NOT NULL REFERENCES app_user(id),
  reason         text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 500)
);
CREATE INDEX IF NOT EXISTS sponsorship_ended_by ON sponsorship_ended (ended_by);
ALTER TABLE sponsorship_ended ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE sponsorship_ended IS
  'db/269: a sponsor''s placement ended before its last day, or called off before its first: when, by whom and why. The dates agreed stay on sponsorship. No policy: written by sponsorship_end() alone, once, and read through sponsorship_endings().';

/** Has this placement been ended early? Yes or no, and nothing of who or why. */
CREATE OR REPLACE FUNCTION sponsorship_has_ended(p_sponsorship uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM sponsorship_ended e WHERE e.sponsorship_id = p_sponsorship)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The placements ended early at the schools whose placements the caller reads: when, by whom and why. */
CREATE OR REPLACE FUNCTION sponsorship_endings()
RETURNS TABLE (sponsorship_id uuid, ended_at timestamptz, ended_on date, ended_by_name text, reason text) AS $$
  SELECT e.sponsorship_id, e.ended_at, sa_date(e.ended_at), u.name, e.reason
    FROM sponsorship_ended e JOIN sponsorship s ON s.id = e.sponsorship_id JOIN app_user u ON u.id = e.ended_by
   WHERE app_can('sponsorship.read', s.school_id, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 2 · The door ───────────────────────────────────────────────────
/**
 * End a placement now, or call off one that has not begun. Asked again of one already ended it changes nothing, and
 * says so. Refused, in this order: nobody signed in; a support session; a placement that is not the caller's to place
 * (or is none, not told apart); one whose last day has passed; a reason under ten characters or over five hundred; a
 * reason that names a boy (the news scan, db/122's, as db/208 asks it), with the word he wrote and never whose it is.
 */
CREATE OR REPLACE FUNCTION sponsorship_end(p_sponsorship uuid, p_reason text)
RETURNS TABLE (ok boolean, reason text, already boolean, word text, match_id uuid) AS $$
#variable_conflict use_column
DECLARE
  s sponsorship%ROWTYPE;
  v_why text := btrim(coalesce(p_reason, ''));
  v_no text; v_word text; v_n int;
BEGIN
  IF app_user_id() IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in', false, NULL::text, NULL::uuid; RETURN; END IF;
  IF app_support_access_id() IS NOT NULL THEN RETURN QUERY SELECT false, 'not_under_support', false, NULL::text, NULL::uuid; RETURN; END IF;
  SELECT * INTO s FROM sponsorship x WHERE x.id = p_sponsorship;
  IF NOT FOUND OR NOT app_can('sponsorship.manage', s.school_id, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid) THEN
    RETURN QUERY SELECT false, 'not_permitted', false, NULL::text, NULL::uuid; RETURN;
  END IF;
  IF sponsorship_has_ended(s.id) THEN RETURN QUERY SELECT true, NULL::text, true, NULL::text, s.match_id; RETURN; END IF;
  v_no := CASE WHEN s.ends_on < sa_today() THEN 'already_over' WHEN length(v_why) < 10 THEN 'reason_too_short' WHEN length(v_why) > 500 THEN 'reason_too_long' END;
  IF v_no IS NULL THEN
    -- No boy is his own here, so every boy's name counts.
    v_word := note_share_other_name('00000000-0000-0000-0000-000000000000'::uuid, s.school_id, v_why);
    IF v_word IS NOT NULL THEN v_no := 'names_pupils'; END IF;
  END IF;
  IF v_no IS NOT NULL THEN RETURN QUERY SELECT false, v_no, false, v_word, NULL::uuid; RETURN; END IF;
  INSERT INTO sponsorship_ended (sponsorship_id, ended_by, reason) VALUES (s.id, app_user_id(), v_why) ON CONFLICT (sponsorship_id) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;   -- none: somebody was first, by a moment
  RETURN QUERY SELECT true, NULL::text, v_n = 0, NULL::text, s.match_id;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  r text; f text; p record;
  -- sponsorship_has_ended() is the application's because the exclusivity trigger runs as whoever places.
  c_all constant text[] := ARRAY['sponsorship_has_ended(uuid)', 'sponsorship_endings()', 'sponsorship_end(uuid,text)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND to_regrole(r) IS NULL;
    EXECUTE format('REVOKE ALL ON sponsorship_ended FROM %s', r);
    FOREACH f IN ARRAY c_all LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY c_all LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee NOT IN (p.proowner, 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/269: % is not pinned, or somebody but the application may call it', f;
    END IF;
  END LOOP;
END $grants$;

-- ── 4 · Every reader of a standing placement asks it ───────────────
DO $readers$
DECLARE e record; v_src text; v_acl text; v_n int;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('broadcast_state(uuid)', 'AND sa_today() BETWEEN s.starts_on AND s.ends_on', 'AND sa_today() BETWEEN s.starts_on AND s.ends_on AND NOT sponsorship_has_ended(s.id)'),
    ('sponsorship_exclusivity_gate()', 'AND other.ends_on   >= NEW.starts_on', 'AND other.ends_on   >= NEW.starts_on AND NOT sponsorship_has_ended(other.id)')
  ) x(fn, a, b) LOOP
    SELECT replace(p.prosrc, E'\r', ''), p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = to_regprocedure(e.fn);
    CONTINUE WHEN strpos(v_src, e.b) > 0;                         -- a second paste
    v_n := (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a);
    IF v_n <> 1 THEN RAISE EXCEPTION 'db/269: % holds "%" % times, not once; read what changed it before pasting', e.fn, e.a, v_n; END IF;
    EXECUTE replace(replace(pg_get_functiondef(to_regprocedure(e.fn)), E'\r', ''), e.a, e.b);
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(e.fn)) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/269: % lost its rights', e.fn; END IF;
  END LOOP;
END $readers$;

RESET lock_timeout;
