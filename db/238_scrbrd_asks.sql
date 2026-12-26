-- ══════════════════════════════════════════════════════════════════
--  238 · SCRBRD asks, by itself, and asks again until it is done
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 26 Dec 2026: "the office, doesnt necessarily mean the
-- school office - our own system should be prompting for these things."
--
-- ONE WAY OF ASKING. ask_open() works out, from the records as they stand, who
-- is owed a question now and by when. Nothing is flagged and nothing can go
-- stale: when the thing is done it is not in the answer, and when it is undone
-- it is. asks_told() is the sweep: it writes the notices due, once each, and
-- takes back those whose question is answered. asks_mine() is the same list for
-- the reader himself, for the screen he opens first.
--
--   kind             who is asked                              when
--   identity         his linked parent and he himself; none    days 1, 14, 28, then every
--                    linked, whoever added him, or the office  two weeks from day 31 (§6)
--   identity_seen    the office: a number whose document       the next day, then weekly
--                    nobody has seen
--   hurt             the medical staff of the school or of     10 minutes, 3 hours, then daily
--                    his side; none, the director, then the
--                    principal; none, the owner, to find one
--   review           the same: an injury to be looked at       that day, then every third day
--   lift             his parents, the driver and the side's    an hour after the first alert,
--                    staff: a lift still not answered for      then hourly, twice more
--   clearance_own    whose clearance it is                     30 days before, 7 days before,
--   clearance_keep   whoever records it, never his own         then weekly once it has run out
--   terms            the parent whose link waits for her yes   the next day, then weekly
--   bus, duties, conditions   whoever books or names them      3 days before, and the day before
--   waiting          the office: somebody to let in            daily
--   born             the office: a date of birth nobody has    the next day, then weekly
--                    confirmed, of a boy near 18 or past it
--   contacts         the office: a parent's link has ended,    the next day, then weekly,
--                    and his numbers may still be on the list  until somebody has looked
--   number_gone      the office: a leaver's number deleted     once
--
-- WHO IS ASKED NEVER WIDENS WHO MAY SEE. Each is asked because he can do it
-- already, by the role he holds. A notice says how many and never which child;
-- the list names them to the person whose list it is. Nobody is asked about his
-- own medical matter, and nobody medical is asked about his own child. Medical
-- questions are never in asks_mine(): they are not counted on Today (GA-I19 D5).
--
-- ONE NOTICE FOR SEVERAL. One person's questions of one kind at one school are
-- one notice with a count. A later one takes the earlier one back.
--
-- NIGHT. Nothing is written between 21:00 and 06:00 but a hurt boy on his match
-- day and a lift.
--
-- A SERVER ASLEEP FOR A DAY sends one, the one due now, and not those it missed.
-- Two at once: one holds the lock and the other does nothing.
--
-- KEPT: ask_notice and ask_item, what was asked, of whom, and when. Append-only.
--
-- THE THIRTY DAYS start when numbers can be kept: the server says so each time
-- (ask_clock). With no keys nobody is asked for a number.
--
-- NOTHING BLOCKS. Nothing here is read by a selection, a match or a sign-in.
--
-- EXISTING BODIES CHANGED, each by its own exact text:
--   notification_retract()  an ask is taken back too, as a fixture's notice is
--   lift_missed_watch()     its work moves to lift_missed_told(), which the
--                           server's own clock calls; what it does is the same
-- No capability, role or policy changes.
--
-- TO PASTE: after db/236, as the schema owner, as one run. Safe to paste twice.
-- Its proof is db/99 §218.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regclass('player_identity_number') IS NULL OR to_regclass('hurt_off') IS NULL OR to_regclass('guardian_link_ending') IS NULL
     OR to_regprocedure('assistant_coach_here(uuid,text,uuid)') IS NULL OR to_regprocedure('person_live_at(uuid,uuid,text[])') IS NULL
     OR to_regprocedure('player_kept(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/238 needs the files up to db/236: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'notification'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/238: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- §8 is the application's under that one name, and the owner's. Whoever is a member of the owner is the owner already.
  IF EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname <> 'scrbrd_app' AND pg_has_role(r.oid, 'scrbrd_app', 'MEMBER')
                AND NOT pg_has_role(r.oid, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player'::regclass), 'MEMBER')) THEN
    RAISE EXCEPTION 'db/238: a role that is not the schema owner''s is a member of scrbrd_app; take it out before pasting (all of them: select member::regrole from pg_auth_members where roleid = ''scrbrd_app''::regrole)';
  END IF;
END $guard$;

-- ── 1 · What is kept ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ask_notice (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text NOT NULL,
  person_id  uuid NOT NULL,
  school_id  uuid NOT NULL,
  why        text NOT NULL,
  n          integer NOT NULL CHECK (n > 0),
  notice_id  uuid,
  at         timestamptz NOT NULL
);
COMMENT ON TABLE ask_notice IS 'db/238: each time SCRBRD asked a person for something: what kind, whom, why them, how many, when. Append-only; no foreign keys, so a row outlives what it names.';
CREATE INDEX IF NOT EXISTS ask_notice_person ON ask_notice (person_id, kind, school_id, at DESC);
CREATE INDEX IF NOT EXISTS ask_notice_notice ON ask_notice (notice_id);

CREATE TABLE IF NOT EXISTS ask_item (
  ask_id     uuid NOT NULL,
  kind       text NOT NULL,
  item_id    uuid NOT NULL,
  person_id  uuid NOT NULL,
  player_id  uuid,
  armed      timestamptz NOT NULL,
  stage      integer NOT NULL CHECK (stage > 0),
  PRIMARY KEY (ask_id, item_id)
);
COMMENT ON TABLE ask_item IS 'db/238: what each ask was about: the record, the child where there is one and it is not a medical matter, when the question began, and which asking of it this was. Append-only.';
CREATE INDEX IF NOT EXISTS ask_item_asked ON ask_item (kind, item_id, person_id, armed);
CREATE INDEX IF NOT EXISTS ask_item_player ON ask_item (player_id) WHERE player_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ask_clock (
  key      text PRIMARY KEY CHECK (key IN ('identity_numbers')),
  since    timestamptz NOT NULL,
  is_on    boolean NOT NULL
);
COMMENT ON TABLE ask_clock IS 'db/238: since when a thing could be given at all, as the server last said. The thirty days for an identity number start no earlier.';

CREATE TABLE IF NOT EXISTS contact_check (
  player_id  uuid NOT NULL,
  school_id  uuid NOT NULL,
  by_id      uuid NOT NULL,
  at         timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE contact_check IS 'db/238: the office has looked at whom to ring for him, after a parent''s link ended. Append-only.';
CREATE INDEX IF NOT EXISTS contact_check_player ON contact_check (player_id, at DESC);

ALTER TABLE ask_notice ENABLE ROW LEVEL SECURITY;
ALTER TABLE ask_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE ask_clock ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_check ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION ask_kept() RETURNS trigger AS $$
BEGIN
  -- The notice an ask was sent as is written beside it in the same statement of the sweep, and never again.
  RAISE EXCEPTION '% is append-only (db/238)', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
CREATE OR REPLACE TRIGGER ask_notice_kept BEFORE UPDATE OR DELETE ON ask_notice FOR EACH ROW EXECUTE FUNCTION ask_kept();
CREATE OR REPLACE TRIGGER ask_item_kept BEFORE UPDATE OR DELETE ON ask_item FOR EACH ROW EXECUTE FUNCTION ask_kept();
CREATE OR REPLACE TRIGGER contact_check_kept BEFORE UPDATE OR DELETE ON contact_check FOR EACH ROW EXECUTE FUNCTION ask_kept();

-- ── 2 · When, and whom ─────────────────────────────────────────────

/** One open question for one person. */
DO $type$
BEGIN
  IF to_regtype('ask_row') IS NULL THEN
    CREATE TYPE ask_row AS (kind text, item_id uuid, person_id uuid, school_id uuid, player_id uuid, armed timestamptz, due_on date, why text, stage integer);
  END IF;
END $type$;

/** Which asking is due by now, counted from when the question began: 0 is none yet. A day is Johannesburg's. */
CREATE OR REPLACE FUNCTION ask_stage(p_kind text, p_armed timestamptz, p_due date, p_at timestamptz) RETURNS integer AS $$
  SELECT CASE
    WHEN p_kind = 'identity' THEN CASE WHEN d < 1 THEN 0 WHEN d < 14 THEN 1 WHEN d < 28 THEN 2 WHEN d < 31 THEN 3 ELSE 4 + (d - 31) / 14 END
    WHEN p_kind = 'hurt' THEN CASE WHEN d >= 1 THEN 2 + d WHEN p_at >= p_armed + interval '3 hours' THEN 2 WHEN p_at >= p_armed + interval '10 minutes' THEN 1 ELSE 0 END
    WHEN p_kind = 'review' THEN CASE WHEN d < 0 THEN 0 ELSE 1 + d / 3 END
    WHEN p_kind = 'lift' THEN least(3, greatest(0, floor(extract(epoch FROM p_at - p_armed) / 3600)::integer))
    WHEN p_kind IN ('clearance_own', 'clearance_keep') THEN CASE WHEN e > 30 THEN 0 WHEN e > 7 THEN 1 WHEN e >= 0 THEN 2 ELSE 3 + (-e - 1) / 7 END
    WHEN p_kind IN ('bus', 'duties', 'conditions') THEN CASE WHEN e > 3 OR e < 1 THEN 0 WHEN e > 1 THEN 1 ELSE 2 END
    WHEN p_kind = 'waiting' THEN greatest(0, d)
    WHEN p_kind = 'number_gone' THEN 1
    WHEN d < 1 THEN 0 ELSE 1 + (d - 1) / 7 END
    FROM (SELECT sa_date(p_at) - sa_date(p_armed) AS d, p_due - sa_date(p_at) AS e) x
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

/** The days, at least, between two notices of one kind to one person; under one, the hours are the stage's own. */
CREATE OR REPLACE FUNCTION ask_gap(p_kind text) RETURNS integer AS $$
  SELECT CASE WHEN p_kind IN ('identity', 'clearance_own', 'clearance_keep', 'terms') THEN 3
              WHEN p_kind IN ('identity_seen', 'born', 'contacts') THEN 6
              WHEN p_kind IN ('hurt', 'lift') THEN 0 ELSE 1 END
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

/**
 * The first of these roles that somebody holds at the school today, and everybody who does; else the owner. Never `p_not`,
 * nor a pupil. For the whole school, but for somebody medical, who may be one side's: then for `p_team`, that side, alone.
 */
CREATE OR REPLACE FUNCTION ask_first(p_school uuid, p_roles text[], p_not uuid[], p_team text DEFAULT NULL) RETURNS TABLE (person_id uuid, role text) AS $$
  WITH who AS (
    SELECT DISTINCT a.person_id, a.role, coalesce(array_position(p_roles, a.role), 99) AS o
      FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
     WHERE (CASE WHEN a.role = 'superadmin' THEN a.school_id IS NULL
                 ELSE a.school_id = p_school AND a.role = ANY (p_roles) AND a.fixture_id IS NULL AND (a.team_code IS NULL OR (a.role = 'medical' AND a.team_code = p_team)) END)
       AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at  IS NULL OR a.expires_at  >  now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
       AND NOT (a.person_id = ANY (coalesce(p_not, '{}')))
       AND NOT person_is_pupil(a.person_id))
  SELECT w.person_id, w.role FROM who w WHERE w.o = (SELECT min(o) FROM who)
$$ LANGUAGE sql STABLE ROWS 3 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The schools asked about: all of them for the sweep, and for a reader only his own (the owner: every one). */
CREATE OR REPLACE FUNCTION ask_schools(p_me uuid) RETURNS SETOF uuid AS $$
  SELECT s.id FROM school s
   WHERE s.archived_at IS NULL
     AND (p_me IS NULL OR person_live_at(p_me, s.id, NULL)
          OR EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = p_me AND a.role = 'superadmin' AND a.school_id IS NULL AND a.active))
$$ LANGUAGE sql STABLE ROWS 10 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Each parent with a verified link in force to a child at a school, and whether she has agreed the terms (db/175). */
CREATE OR REPLACE FUNCTION ask_parents(p_me uuid) RETURNS TABLE (person_id uuid, player_id uuid, link_id uuid, agreed boolean, since timestamptz) AS $$
  SELECT a.person_id, s.player_id, s.id, s.consent_state = 'granted' OR (s.consent_state = 'withdrawn' AND s.consent_at IS NOT NULL),
         greatest(s.created_at, coalesce(s.verified_at, s.created_at))
    FROM role_assignment a
    JOIN assignment_subject s ON s.assignment_id = a.id
    JOIN app_user u ON u.id = a.person_id AND u.active
   WHERE a.role = 'guardian' AND a.active AND (p_me IS NULL OR a.person_id = p_me)
     AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
     AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
     AND (a.expires_at  IS NULL OR a.expires_at  >  now())
     AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL)
     AND s.relationship IS DISTINCT FROM 'self' AND s.relationship IS DISTINCT FROM 'enquiry'
     AND s.verification_state = 'verified' AND s.valid_from <= sa_today()
     AND (s.valid_until IS NULL OR s.valid_until > sa_today())
     AND NOT person_is_pupil(a.person_id)
$$ LANGUAGE sql STABLE ROWS 300 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** His own family, by any link, and his own account: never asked, as the school's staff, about him. */
CREATE OR REPLACE FUNCTION ask_family(p_player uuid) RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT x.id), '{}') FROM (
    SELECT a.person_id AS id FROM role_assignment a JOIN assignment_subject s ON s.assignment_id = a.id
     WHERE a.role IN ('guardian', 'selfaccess') AND s.player_id = p_player AND s.verification_state IN ('pending', 'verified')
    UNION SELECT u.id FROM app_user u WHERE u.player_id = p_player) x
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 3 · What is owed, by whom ──────────────────────────────────────
-- Each answers (item, person, school, child, since when, by when, why them).
-- `p_me` narrows it to one reader before the work is done.

/** No identity number, and no "none" (IDENTITY_NUMBERS §6, Kameel 26 Dec 2026). */
CREATE OR REPLACE FUNCTION ask_identity(p_me uuid) RETURNS SETOF ask_row AS $$
  WITH clk AS MATERIALIZED (SELECT c.since FROM ask_clock c WHERE c.key = 'identity_numbers' AND c.is_on),
  office AS MATERIALIZED (SELECT s AS school_id, f.person_id, f.role FROM clk, ask_schools(p_me) s, ask_first(s, ARRAY['schooladmin'], NULL) f),
  par AS MATERIALIZED (SELECT DISTINCT g.player_id, g.person_id FROM clk, ask_parents(NULL) g WHERE g.agreed),
  boy AS MATERIALIZED (
    SELECT p.id, p.school_id,
           greatest(clk.since, p.created_at, (SELECT max(c.at) FROM player_id_number_change c WHERE c.player_id = p.id AND c.how = 'removed')) AS armed
      FROM clk, player p
     WHERE p.id_number IS NULL AND p.school_id IN (SELECT ask_schools(p_me))
       AND (p_me IS NULL OR p.school_id IN (SELECT o.school_id FROM office o WHERE o.person_id = p_me)
            OR p.id IN (SELECT g.player_id FROM par g WHERE g.person_id = p_me)
            OR p.id = (SELECT u.player_id FROM app_user u WHERE u.id = p_me))
       AND NOT EXISTS (SELECT 1 FROM player_identity_number n WHERE n.player_id = p.id)
       AND p.id = player_kept(p.id)   -- db/236: a closed record takes no number
       AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())),
  who AS (
    SELECT b.*, g.person_id, 'parent'::text AS why FROM boy b JOIN par g ON g.player_id = b.id
    UNION ALL
    SELECT b.*, u.id, 'self' FROM boy b JOIN app_user u ON u.player_id = b.id AND u.active WHERE pupil_signin_open(u.id)
    UNION ALL
    -- No parent of his is on SCRBRD: whoever added him, where he may hold the number, else everybody at the school who may.
    SELECT b.*, o.person_id, CASE WHEN a.by_id = o.person_id THEN 'added' WHEN o.role = 'superadmin' THEN 'owner' ELSE 'office' END
      FROM boy b JOIN office o ON o.school_id = b.school_id
      LEFT JOIN LATERAL (SELECT c.by_id FROM player_born_change c WHERE c.player_id = b.id AND c.was IS NULL AND c.how IN ('capture', 'import')
                            AND c.by_id IN (SELECT x.person_id FROM office x WHERE x.school_id = b.school_id) ORDER BY c.at LIMIT 1) a ON true
     WHERE NOT EXISTS (SELECT 1 FROM par g WHERE g.player_id = b.id) AND (a.by_id IS NULL OR a.by_id = o.person_id))
  SELECT 'identity', w.id, w.person_id, w.school_id, w.id, w.armed, sa_date(w.armed) + 30, w.why, NULL::integer FROM who w
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A number on record, whose document nobody has seen. */
CREATE OR REPLACE FUNCTION ask_identity_seen(p_me uuid) RETURNS SETOF ask_row AS $$
  SELECT 'identity_seen', n.player_id, f.person_id, n.school_id, n.player_id, n.given_at, NULL::date, CASE f.role WHEN 'superadmin' THEN 'owner' ELSE 'office' END, NULL::integer
    FROM ask_schools(p_me) s CROSS JOIN LATERAL ask_first(s, ARRAY['schooladmin'], NULL) f
    JOIN player_identity_number n ON n.school_id = s AND n.kind <> 'none' AND n.seen_at IS NULL AND n.player_id = player_kept(n.player_id)
   WHERE EXISTS (SELECT 1 FROM ask_clock c WHERE c.key = 'identity_numbers' AND c.is_on)
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = n.player_id AND d.returned_on IS NULL AND d.left_on <= sa_today())
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Hurt, off the field, and nobody has closed it; and an injury that is to be looked at again. */
CREATE OR REPLACE FUNCTION ask_medical() RETURNS SETOF ask_row AS $$
  WITH x AS (
    SELECT 'hurt'::text AS kind, h.id, h.school_id, h.player_id, h.off_at AS armed, NULL::date AS due_on
      FROM hurt_off h WHERE h.ended_at IS NULL
    UNION ALL
    SELECT 'review', i.id, i.school_id, i.player_id, w.on_day::timestamp AT TIME ZONE 'Africa/Johannesburg', w.on_day
      FROM injury i
     CROSS JOIN LATERAL (SELECT CASE WHEN i.next_review_on IS NOT NULL THEN i.next_review_on
                                     WHEN i.restricted AND i.rtw_date IS NOT NULL THEN i.rtw_date + 1
                                     -- Restricted, and no day set for anything: a fortnight after it was last looked at.
                                     WHEN i.restricted THEN sa_date(coalesce((SELECT max(r.reviewed_at) FROM injury_review r WHERE r.injury_id = i.id), i.created_at)) + 14 END AS on_day) w
     WHERE i.phase <> 'cleared' AND w.on_day IS NOT NULL)
  SELECT x.kind, x.id, f.person_id, x.school_id, x.player_id, x.armed, x.due_on, f.role, NULL::integer
    FROM x JOIN school s ON s.id = x.school_id AND s.archived_at IS NULL JOIN player p ON p.id = player_kept(x.player_id)
   -- By the side his record is in, which is what medical.write is asked over: the one kept, where it was joined into another (db/236).
   CROSS JOIN LATERAL ask_first(x.school_id, ARRAY['medical', 'directorofsport', 'principal'], ask_family(p.id), p.team_code) f
   WHERE EXISTS (SELECT 1 FROM team_membership t WHERE t.player_id = p.id AND t.school_id = x.school_id AND t.left_on IS NULL)
     AND feature_enabled('injuries', x.school_id, f.person_id)
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A lift that was missed: his people were alerted once (db/76), and nobody has said he is safe. */
CREATE OR REPLACE FUNCTION ask_lift() RETURNS SETOF ask_row AS $$
  -- One answer a person: a parent first, then the driver, then the side's staff.
  SELECT DISTINCT ON (s.id, w.person_id) 'lift', s.id, w.person_id, s.school_id, s.player_id, s.missed_alerted_at, NULL::date, w.why, NULL::integer
    FROM lift_seat s JOIN lift_offer o ON o.id = s.offer_id
   CROSS JOIN LATERAL (
      SELECT g AS person_id, 'parent'::text AS why, 1 AS ord FROM lift_guardians_of(s.player_id) g
      UNION ALL SELECT o.driver_id, 'driver', 2 WHERE o.departed_at IS NULL
      UNION ALL SELECT r, 'staff', 3 FROM lift_staff(s.school_id, s.team_code, 'transport.lift.receive') r WHERE s.leg = 'out' AND s.handover_kind = 'received') w
   WHERE s.missed_alerted_at IS NOT NULL AND s.acknowledged_at IS NULL AND s.resolved_at IS NULL AND s.state = 'confirmed'
     AND o.state IN ('open', 'closed') AND lift_in_day(o.meet_at) AND (o.departed_at IS NULL OR s.handover_kind = 'received')
   ORDER BY s.id, w.person_id, w.ord
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A clearance that runs out within thirty days, or has: whose it is, and whoever records it. Nobody records his own. */
CREATE OR REPLACE FUNCTION ask_clearance(p_me uuid) RETURNS SETOF ask_row AS $$
  WITH c AS (
    SELECT DISTINCT ON (ac.person_id, ac.school_id, ac.kind) ac.id, ac.person_id, ac.school_id, ac.kind, ac.expires_on
      FROM adult_clearance ac JOIN app_user u ON u.id = ac.person_id AND u.active
     WHERE ac.revoked_at IS NULL AND ac.school_id IN (SELECT ask_schools(p_me))
     ORDER BY ac.person_id, ac.school_id, ac.kind, ac.expires_on DESC, ac.verified_at DESC),
  due AS (
    SELECT c.* FROM c
     WHERE c.expires_on <= sa_today() + 30 AND NOT person_is_pupil(c.person_id)
       AND (EXISTS (SELECT 1 FROM clearance_requirement q WHERE q.kind = c.kind AND person_live_at(c.person_id, c.school_id, ARRAY[q.role]))
            OR (c.kind IN ('police_clearance', 'child_protection', 'sexual_offences_register') AND feature_enabled('lift_club', c.school_id, c.person_id)
                AND EXISTS (SELECT 1 FROM lift_driver_declaration d WHERE d.person_id = c.person_id AND d.school_id = c.school_id AND d.withdrawn_at IS NULL))))
  SELECT 'clearance_own', d.id, d.person_id, d.school_id, NULL::uuid, d.expires_on::timestamp AT TIME ZONE 'Africa/Johannesburg', d.expires_on, 'own', NULL::integer FROM due d
  UNION ALL
  SELECT 'clearance_keep', d.id, f.person_id, d.school_id, NULL, d.expires_on::timestamp AT TIME ZONE 'Africa/Johannesburg', d.expires_on, f.role, NULL
    FROM due d CROSS JOIN LATERAL ask_first(d.school_id, ARRAY['schooladmin', 'dso', 'principal', 'directorofsport'], ARRAY[d.person_id]) f
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** A parent whose verified link waits for her to agree the terms. Hers alone. */
CREATE OR REPLACE FUNCTION ask_terms() RETURNS SETOF ask_row AS $$
  SELECT 'terms', g.link_id, g.person_id, p.school_id, g.player_id, g.since, NULL::date, 'parent', NULL::integer
    FROM ask_parents(NULL) g JOIN player p ON p.id = g.player_id JOIN school s ON s.id = p.school_id AND s.archived_at IS NULL
   WHERE NOT g.agreed
     AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Before match day: no bus, no scorer or umpire, no playing conditions. */
CREATE OR REPLACE FUNCTION ask_fixture(p_at timestamptz) RETURNS SETOF ask_row AS $$
  WITH fx AS (
    SELECT m.*, sa_date(m.starts_at) AS on_day, now() AS seen FROM match m
     WHERE m.status = 'scheduled' AND m.promoted_from IS NULL AND sa_date(m.starts_at) BETWEEN sa_date(p_at) + 1 AND sa_date(p_at) + 3),
  owed AS (
    -- A side that travels: the ground is another school's. Only where the school books its buses here at all. Two sides of one school: once.
    SELECT 'bus'::text AS kind, fx.id, e.school_id, fx.on_day, ARRAY['transportcoordinator', 'sportsadmin', 'schooladmin'] AS roles
      FROM fx CROSS JOIN LATERAL (VALUES (fx.school_id), (nullif(fx.away_school_id, fx.school_id))) e(school_id)
      JOIN ground g ON g.id = fx.ground_id AND g.school_id <> e.school_id
     WHERE e.school_id IS NOT NULL AND feature_enabled('logistics', e.school_id, NULL)
       AND EXISTS (SELECT 1 FROM trip t WHERE t.school_id = e.school_id)
       AND NOT EXISTS (SELECT 1 FROM trip t WHERE t.match_id = fx.id AND t.school_id = e.school_id AND t.cancelled_at IS NULL)
    UNION ALL
    SELECT 'duties', fx.id, fx.school_id, fx.on_day, ARRAY['sportsadmin', 'directorofsport'] FROM fx
     WHERE fx.sport = 'cricket' AND feature_enabled('officials', fx.school_id, NULL)
       AND (SELECT count(DISTINCT o.duty) FROM match_official o WHERE o.match_id = fx.id AND NOT o.withdrawn AND o.duty IN ('scorer', 'umpire')) < 2
    UNION ALL
    SELECT 'conditions', fx.id, fx.school_id, fx.on_day, ARRAY['competitionadmin'] FROM fx
     WHERE fx.competition_id IS NOT NULL AND condition_set_for(fx.competition_id, fx.on_day) IS NULL
       AND NOT EXISTS (SELECT 1 FROM match_conditions c WHERE c.match_id = fx.id))
  SELECT o.kind, o.id, f.person_id, o.school_id, NULL::uuid, o.on_day::timestamp AT TIME ZONE 'Africa/Johannesburg', o.on_day, f.role, NULL::integer
    FROM owed o JOIN school s ON s.id = o.school_id AND s.archived_at IS NULL
   CROSS JOIN LATERAL ask_first(o.school_id, o.roles, NULL) f
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Somebody waiting to be let in: a role asked for, a sign-in to confirm, a pupil's account. */
CREATE OR REPLACE FUNCTION ask_waiting() RETURNS SETOF ask_row AS $$
  WITH w AS (
    SELECT r.id, r.school_id, r.person_id AS who, r.requested_at AS armed FROM role_request r WHERE r.state = 'pending'
    UNION ALL
    SELECT c.id, u.school_id, c.user_id, c.requested_at FROM pending_claim c JOIN app_user u ON u.id = c.user_id WHERE c.resolved_at IS NULL AND u.school_id IS NOT NULL
    UNION ALL
    SELECT c.id, c.school_id, c.user_id, c.first_claim_at FROM pupil_claim c WHERE c.state = 'with_office')
  SELECT 'waiting', w.id, f.person_id, w.school_id, NULL::uuid, w.armed, NULL::date, f.role, NULL::integer
    FROM w JOIN school s ON s.id = w.school_id AND s.archived_at IS NULL
   CROSS JOIN LATERAL ask_first(w.school_id, ARRAY['schooladmin', 'principal'], ARRAY[w.who]) f
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The office's records: a date of birth nobody has confirmed (18 within 60 days, or already: born_unconfirmed(), db/176), whom to ring after a parent's link ended, and a leaver's number gone. */
CREATE OR REPLACE FUNCTION ask_records(p_me uuid) RETURNS SETOF ask_row AS $$
  WITH office AS MATERIALIZED (SELECT s AS school_id, f.person_id, CASE f.role WHEN 'superadmin' THEN 'owner' ELSE 'office' END AS why
                                 FROM ask_schools(p_me) s, ask_first(s, ARRAY['schooladmin'], NULL) f WHERE p_me IS NULL OR f.person_id = p_me),
  here AS (SELECT p.id, p.school_id, p.born, p.created_at FROM player p WHERE p.school_id IN (SELECT o.school_id FROM office o)
              AND NOT EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())),
  owed AS (
    SELECT 'born'::text AS kind, h.id, h.school_id, h.id AS player_id,
           greatest(h.created_at, (majority_on(h.born) - 60)::timestamp AT TIME ZONE 'Africa/Johannesburg',
                    (SELECT max(c.at) FROM player_born_change c WHERE c.player_id = h.id AND c.how <> 'confirmed')) AS armed
      FROM here h WHERE h.born IS NOT NULL AND majority_on(h.born) <= sa_today() + 60 AND NOT player_born_confirmed(h.id)
    UNION ALL
    SELECT 'contacts', h.id, h.school_id, h.id, e.at
      FROM here h CROSS JOIN LATERAL (SELECT max(greatest(x.ended_at, x.ends_on::timestamp AT TIME ZONE 'Africa/Johannesburg')) AS at FROM guardian_link_ending x
                                       WHERE x.player_id = h.id AND x.ends_on <= sa_today()) e
     WHERE e.at IS NOT NULL AND EXISTS (SELECT 1 FROM emergency_contact c WHERE c.player_id = h.id AND c.active)
       AND NOT EXISTS (SELECT 1 FROM contact_check k WHERE k.player_id = h.id AND k.at >= e.at)
    UNION ALL
    SELECT 'number_gone', c.id, c.school_id, NULL, c.at FROM player_id_number_change c
     WHERE c.how = 'removed' AND c.by_id IS NULL AND c.at > now() - interval '7 days'
       AND EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = c.player_id AND d.returned_on IS NULL))
  SELECT w.kind, w.id, o.person_id, w.school_id, w.player_id, w.armed, NULL::date, o.why, NULL::integer FROM owed w JOIN office o ON o.school_id = w.school_id
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Every open question, for everybody or for one person, and which asking of it is due. */
CREATE OR REPLACE FUNCTION ask_open(p_at timestamptz, p_me uuid) RETURNS SETOF ask_row AS $$
  SELECT x.kind, x.item_id, x.person_id, x.school_id, x.player_id, x.armed, x.due_on, x.why, ask_stage(x.kind, x.armed, x.due_on, p_at)
    FROM (SELECT * FROM ask_identity(p_me) UNION ALL SELECT * FROM ask_identity_seen(p_me) UNION ALL SELECT * FROM ask_clearance(p_me) UNION ALL SELECT * FROM ask_records(p_me)
          -- Not on a reader's list: these have a place of their own (the physio's worklist, the lift, the terms card, the queue).
          UNION ALL SELECT * FROM ask_medical() WHERE p_me IS NULL UNION ALL SELECT * FROM ask_lift() WHERE p_me IS NULL UNION ALL SELECT * FROM ask_terms() WHERE p_me IS NULL
          UNION ALL SELECT * FROM ask_fixture(p_at) WHERE p_me IS NULL UNION ALL SELECT * FROM ask_waiting() WHERE p_me IS NULL) x
   WHERE x.person_id IS NOT NULL AND (p_me IS NULL OR x.person_id = p_me)
$$ LANGUAGE sql STABLE ROWS 50 SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 4 · The words ──────────────────────────────────────────────────
-- How many, and never which child, nor a number, nor what is wrong with him.
CREATE OR REPLACE FUNCTION ask_words(p_kind text, p_why text, p_n integer, p_due date, p_at timestamptz, p_school text) RETURNS TABLE (title text, body text) AS $$
DECLARE
  one boolean := p_n = 1; late boolean := p_due < sa_date(p_at); on_day text := to_char(p_due, 'FMDD FMMonth YYYY');
  -- Why it has come to him, where it is not plainly his.
  you text := CASE p_why WHEN 'owner' THEN ' You are asked because nobody at ' || p_school || ' keeps its records on SCRBRD.'
                         WHEN 'superadmin' THEN ' You are asked because nobody at ' || p_school || ' can do it on SCRBRD.'
                         WHEN 'added' THEN ' You are asked because you added ' || CASE WHEN one THEN 'him' ELSE 'them' END || '.' ELSE '' END;
BEGIN
  -- A hurt boy, and nobody at the school who can act: the owner can't either. He is asked for somebody who can, and is told no more, nor how many.
  IF p_kind IN ('hurt', 'review') AND p_why = 'superadmin' THEN
    RETURN QUERY SELECT 'Nobody can close an injury', p_school || ' has nobody on SCRBRD who can close an injury. Give somebody there the medical role on People.';
    RETURN;
  END IF;
  RETURN QUERY SELECT v.t, v.b FROM (VALUES
    ('identity', CASE WHEN late THEN 'An identity number is overdue' ELSE 'An identity number is needed' END,
      CASE WHEN p_why = 'parent' THEN 'SCRBRD has no identity number for ' || CASE WHEN one THEN 'your child' ELSE p_n || ' of your children' END
             || '. Give the school his ID number, or his passport number, ' || CASE WHEN late THEN 'as soon as you can: it was due by ' ELSE 'by ' END || on_day
             || '. If the family has none, tell the school so and this stops. He plays either way.'
           WHEN p_why = 'self' THEN 'SCRBRD has no identity number for you. You or a parent can give it to the school, '
             || CASE WHEN late THEN 'as soon as you can: it was due by ' ELSE 'by ' END || on_day || '. You play either way.'
           ELSE p_n || CASE WHEN one THEN ' boy' ELSE ' boys' END || ' at ' || p_school || ' ' || CASE WHEN one THEN 'has' ELSE 'have' END
             || ' no identity number, and no parent linked on SCRBRD to ask. Link a parent, record the number, or record that the family has none.'
             || CASE WHEN late THEN ' It was due by ' ELSE ' It is due by ' END || on_day || '. ' || CASE WHEN one THEN 'He plays' ELSE 'They play' END || ' either way.' || you END),
    ('identity_seen', 'An identity document is waiting to be seen',
      CASE WHEN one THEN 'One boy''s identity number is' ELSE p_n || ' boys'' identity numbers are' END || ' on record at ' || p_school
        || ' and nobody has seen the document. Look at the paper, then tap "Document seen" on his profile.' || you),
    ('hurt', 'A boy hurt in a match is still open',
      CASE WHEN one THEN 'A boy' ELSE p_n || ' boys' END || ' came off hurt, and nobody has closed it. Until somebody does, ' || CASE WHEN one THEN 'he' ELSE 'they' END
        || ' can''t be picked. Open Injuries.' || CASE WHEN p_why = 'medical' THEN '' ELSE ' You are asked because ' || p_school || ' has nobody medical on SCRBRD who can.' END),
    ('review', CASE WHEN one THEN 'An injury is due to be looked at' ELSE 'Injuries are due to be looked at' END,
      CASE WHEN one THEN 'One injury' ELSE p_n || ' injuries' END || ' at ' || p_school || CASE WHEN one THEN ' has' ELSE ' have' END || ' reached the day set for looking again, or no day was set. '
        || CASE WHEN p_why = 'medical' THEN 'Open Injuries.' ELSE 'Only medical staff can record it, and ' || p_school || ' has nobody medical on SCRBRD who can. Give somebody that role on People.' END),
    ('lift', 'A lift is still not answered for',
      CASE p_why WHEN 'parent' THEN 'Nobody has said that your child is safely where he should be. Ring the driver: the number is on the fixture. When you know, say so there.'
                 WHEN 'driver' THEN 'Your lift has still not been marked as leaving. Mark it, or cancel it, on the fixture.'
                 ELSE 'A boy on a lift is still not marked with the side. Mark him "with us" on the fixture, or find him.' END),
    ('clearance_own', CASE WHEN late THEN 'Your clearance has run out' ELSE 'Your clearance runs out soon' END,
      CASE WHEN one THEN 'One of your clearances' ELSE p_n || ' of your clearances' END || ' at ' || p_school || CASE WHEN one THEN CASE WHEN late THEN ' ran out on ' ELSE ' runs out on ' END WHEN late THEN ' have run out or soon will, the first on ' ELSE ' run out soon, the first on ' END || on_day
        || '. Renew it and give the new one to the school, which records it. You can''t record your own.'),
    ('clearance_keep', CASE WHEN late THEN 'A clearance has run out' ELSE 'A clearance runs out soon' END,
      CASE WHEN one THEN 'One clearance' ELSE p_n || ' clearances' END || ' at ' || p_school || CASE WHEN one THEN CASE WHEN late THEN ' ran out on ' ELSE ' runs out on ' END WHEN late THEN ' have run out or soon will, the first on ' ELSE ' run out soon, the first on ' END || on_day || '. ' || CASE WHEN one THEN 'Its holder has' ELSE 'Their holders have' END || ' been asked to renew. Record the new one on People when you have seen it.' || you),
    ('terms', 'The school''s terms are waiting for you',
      CASE WHEN one THEN 'Your link to your child' ELSE 'Your links to ' || p_n || ' of your children' END || ' at ' || p_school || ' ' || CASE WHEN one THEN 'waits' ELSE 'wait' END || ' for you to read and agree to the terms. Open Family: it takes a minute, and until then you can''t see his record.'),
    ('bus', 'No bus is booked', CASE WHEN one THEN 'One side travels' ELSE p_n || ' sides travel' END || ' from ' || on_day || ' and no transport is on record. Book it on Transport. If none is needed, there is nothing to do.' || you),
    ('duties', 'A scorer or an umpire is not named', CASE WHEN one THEN 'One fixture has' ELSE p_n || ' fixtures have' END || ' no scorer or no umpire named, from ' || on_day || '. Name them on Officials. The match goes ahead either way.' || you),
    ('conditions', 'Playing conditions are not set', CASE WHEN one THEN 'One competition fixture has' ELSE p_n || ' competition fixtures have' END || ' no playing conditions, from ' || on_day || '. Until they are set the pad scores by the usual rules.' || you),
    ('waiting', CASE WHEN one THEN 'Somebody is waiting to be let in' ELSE 'People are waiting to be let in' END,
      CASE WHEN one THEN 'One person has' ELSE p_n || ' people have' END || ' asked to join ' || p_school || ', or to sign in, and nobody has answered. Decide on People.' || you),
    ('born', 'A date of birth is waiting to be confirmed', p_n || CASE WHEN one THEN ' boy' ELSE ' boys' END || ' at ' || p_school || CASE WHEN one THEN ' is' ELSE ' are' END
        || ' eighteen, or will be within 60 days, and the office has not confirmed the date. Whether he or his parents answer for him turns on it. Look at the paper and confirm it on his profile.' || you),
    ('contacts', 'Check whom to ring', 'A parent''s link has ended for ' || CASE WHEN one THEN 'a boy' ELSE p_n || ' boys' END || ' at ' || p_school || ', and ' || CASE WHEN one THEN 'his' ELSE 'their' END
        || ' contact list has not been looked at since. Check that every number on it is still somebody to ring, then say so there.' || you),
    ('number_gone', CASE WHEN one THEN 'A leaver''s identity number was deleted' ELSE 'Leavers'' identity numbers were deleted' END,
      CASE WHEN one THEN 'The identity number of a boy who left ' ELSE 'The identity numbers of ' || p_n || ' boys who left ' END || p_school || ' twelve months ago ' || CASE WHEN one THEN 'has' ELSE 'have' END || ' been deleted, as the rule says. There is nothing to do.')
    ) v(k, t, b) WHERE v.k = p_kind;
END $$ LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp;

-- ── 5 · The sweep ──────────────────────────────────────────────────

/** As at p_at. Returns the notices written. */
CREATE OR REPLACE FUNCTION asks_told_at(p_at timestamptz, p_numbers_kept boolean) RETURNS integer AS $$
DECLARE
  v_open ask_row[]; r record; w record; v_ask uuid; v_id uuid; n integer := 0;
  v_hour integer := extract(hour FROM p_at AT TIME ZONE 'Africa/Johannesburg');
BEGIN
  IF NOT pg_try_advisory_xact_lock(238, 1) THEN RETURN 0; END IF;
  -- The days are counted from the first time a number could be kept, whatever happens to the keys after.
  IF p_numbers_kept THEN INSERT INTO ask_clock (key, since, is_on) VALUES ('identity_numbers', p_at, true) ON CONFLICT (key) DO UPDATE SET is_on = true WHERE NOT ask_clock.is_on;
  ELSE UPDATE ask_clock SET is_on = false WHERE key = 'identity_numbers' AND is_on; END IF;

  v_open := ARRAY(SELECT o FROM ask_open(p_at, NULL) o);

  -- Answered, every one of them, or no longer his to answer: the notice goes, and nothing is said.
  FOR r IN SELECT a.notice_id FROM ask_notice a JOIN notification t ON t.id = a.notice_id
            WHERE t.retracted_at IS NULL AND t.expires_at > now() AND a.kind <> 'number_gone'
              AND NOT EXISTS (SELECT 1 FROM ask_item i JOIN unnest(v_open) o ON o.kind = i.kind AND o.item_id = i.item_id AND o.person_id = i.person_id AND o.armed = i.armed WHERE i.ask_id = a.id)
            ORDER BY a.at, a.id LOOP
    PERFORM notification_retract(r.notice_id, 'superseded', false);
  END LOOP;

  FOR r IN
    SELECT o.kind, o.person_id, o.school_id, s.name AS school, count(DISTINCT o.item_id)::integer AS n, min(o.due_on) AS due_on, min(o.why) AS why, array_agg(o) AS items
      FROM unnest(v_open) o JOIN school s ON s.id = o.school_id
     WHERE o.stage > 0
     GROUP BY o.kind, o.person_id, o.school_id, s.name
    HAVING bool_or(NOT EXISTS (SELECT 1 FROM ask_item i WHERE i.kind = o.kind AND i.item_id = o.item_id AND i.person_id = o.person_id AND i.armed = o.armed AND i.stage >= o.stage))
       AND NOT EXISTS (SELECT 1 FROM ask_notice a WHERE a.kind = o.kind AND a.person_id = o.person_id AND a.school_id = o.school_id AND sa_date(p_at) - sa_date(a.at) < ask_gap(o.kind))
       AND ((v_hour >= 6 AND v_hour < 21) OR o.kind = 'lift' OR (o.kind = 'hurt' AND bool_or(sa_date(o.armed) = sa_date(p_at))))
     ORDER BY o.kind, s.name, o.person_id
  LOOP
    BEGIN
      SELECT * INTO w FROM ask_words(r.kind, r.why, r.n, r.due_on, p_at, r.school);
      v_ask := gen_random_uuid();
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
      VALUES (r.school_id, NULL, 'school', 'system', CASE WHEN r.kind IN ('hurt', 'lift') THEN 'high' WHEN r.kind = 'number_gone' THEN 'low' ELSE 'medium' END,
              w.title, w.body, 'news.read', false, 'system', v_ask, r.person_id, greatest(p_at, now()) + interval '45 days')
      RETURNING id INTO v_id;
      -- The one before it gives way: one stands at a time.
      FOR w IN SELECT a.notice_id FROM ask_notice a JOIN notification t ON t.id = a.notice_id AND t.retracted_at IS NULL
                WHERE a.kind = r.kind AND a.person_id = r.person_id AND a.school_id = r.school_id LOOP
        PERFORM notification_retract(w.notice_id, 'superseded', false);
      END LOOP;
      INSERT INTO ask_notice (id, kind, person_id, school_id, why, n, notice_id, at) VALUES (v_ask, r.kind, r.person_id, r.school_id, r.why, r.n, v_id, p_at);
      INSERT INTO ask_item (ask_id, kind, item_id, person_id, player_id, armed, stage)
      SELECT DISTINCT ON (i.item_id) v_ask, i.kind, i.item_id, i.person_id, CASE WHEN i.kind NOT IN ('hurt', 'review') THEN i.player_id END, i.armed, i.stage
        FROM unnest(r.items) i ORDER BY i.item_id, i.stage DESC;
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      -- One that cannot be written never costs the others theirs.
      RAISE WARNING 'asks: % of % at % was not asked (%)', r.kind, r.person_id, r.school_id, SQLSTATE;
    END;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION asks_told(p_numbers_kept boolean) RETURNS integer AS $$
  SELECT asks_told_at(now(), coalesce(p_numbers_kept, false))
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 6 · The reader's own list ──────────────────────────────────────
-- What SCRBRD is asking the person signed in, as it stands this moment. He is
-- named the children because each is his own child, himself, or one whose record
-- he keeps. No number, no medical matter.
CREATE OR REPLACE FUNCTION asks_mine()
RETURNS TABLE (kind text, school_id uuid, school_name text, why text, n integer, due_on date, overdue boolean, asked_at timestamptz, children jsonb) AS $$
  SELECT o.kind, o.school_id, s.name, min(o.why), count(*)::integer, min(o.due_on), coalesce(min(o.due_on) < sa_today(), false),
         (SELECT max(a.at) FROM ask_notice a WHERE a.kind = o.kind AND a.person_id = app_user_id() AND a.school_id = o.school_id),
         coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'team', p.team_code, 'dueOn', o.due_on) ORDER BY o.due_on, p.full_name) FILTER (WHERE p.id IS NOT NULL), '[]'::jsonb)
    FROM ask_open(now(), app_user_id()) o JOIN school s ON s.id = o.school_id LEFT JOIN player p ON p.id = o.player_id
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL AND o.kind <> 'number_gone'
     -- On the list from the start of its clock for the thirty days; else from the day it is first asked.
     AND (o.stage > 0 OR o.kind = 'identity')
   GROUP BY o.kind, o.school_id, s.name
   ORDER BY min(o.due_on) NULLS LAST, o.kind, s.name
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** "These are the people to ring": the office has looked at his contacts since a parent's link ended. */
CREATE OR REPLACE FUNCTION contacts_checked(p_player uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_school uuid; v_team text; nil constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  SELECT p.school_id, p.team_code INTO v_school, v_team FROM player p WHERE p.id = p_player;
  IF v_school IS NULL OR app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR p_player = (SELECT u.player_id FROM app_user u WHERE u.id = app_user_id())
     OR NOT app_can('player.emergency.manage', v_school, v_team, p_player, nil) OR NOT app_can('guardian.link.manage', v_school, '*', nil, nil) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  INSERT INTO contact_check (player_id, school_id, by_id) VALUES (p_player, v_school, app_user_id());
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 7 · Two bodies that change ─────────────────────────────────────
DO $edits$
DECLARE v text; v_a text;
BEGIN
  -- An ask is taken back when it is answered, as a fixture's notice is when it moves.
  v := pg_get_functiondef('notification_retract(uuid,text,boolean)'::regprocedure);
  IF strpos(v, 'ask_notice') = 0 THEN
    v_a := 'n.kind NOT IN (''fixture'', ''availability'') AND n.retracts_id IS NULL';
    IF length(v) - length(replace(v, v_a, '')) <> length(v_a) THEN RAISE EXCEPTION 'db/238: notification_retract() is not as db/201 left it; read what changed it before pasting'; END IF;
    EXECUTE replace(v, v_a, v_a || ' AND NOT EXISTS (SELECT 1 FROM ask_notice a WHERE a.notice_id = n.id)');
  END IF;
  -- Somebody medical for one side is nobody medical for a boy of another: his director may close it, as he is asked to (§3).
  v := pg_get_functiondef('hurt_off_carers(uuid,uuid,text[])'::regprocedure);
  IF strpos(v, 'a.fixture_id IS NULL') = 0 THEN
    v_a := 'person_live_at(a.person_id, p_school, ARRAY[a.role])';
    IF length(v) - length(replace(v, v_a, '')) <> length(v_a) THEN RAISE EXCEPTION 'db/238: hurt_off_carers() is not as db/226 left it; read what changed it before pasting'; END IF;
    EXECUTE replace(v, v_a, v_a || '
     AND (a.role <> ''medical'' OR (a.fixture_id IS NULL AND (a.team_code IS NULL OR a.team_code = (SELECT p.team_code FROM player p WHERE p.id = player_kept(p_player)))))');
  END IF;
  -- The lift watch's work, for a clock of the server's own; the route keeps its key.
  v := pg_get_functiondef('lift_missed_watch()'::regprocedure);
  IF strpos(v, 'lift_missed_told') = 0 THEN
    v_a := 'IF NOT lift_platform_caller() THEN RETURN QUERY SELECT false, ''not_permitted'', 0, 0; RETURN; END IF;';
    IF length(v) - length(replace(v, v_a, '')) <> length(v_a) THEN RAISE EXCEPTION 'db/238: lift_missed_watch() is not as db/206 left it; read what changed it before pasting'; END IF;
    EXECUTE replace(replace(v, v_a, ''), 'lift_missed_watch()', 'lift_missed_told()');
    CREATE OR REPLACE FUNCTION lift_missed_watch() RETURNS TABLE (ok boolean, reason text, not_left integer, not_received integer) AS $w$
    BEGIN
      IF NOT lift_platform_caller() THEN RETURN QUERY SELECT false, 'not_permitted', 0, 0; RETURN; END IF;
      RETURN QUERY SELECT * FROM lift_missed_told();
    END $w$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
  END IF;
END $edits$;

-- ── 8 · The numbers still kept plain (IDENTITY_NUMBERS §9 step 3) ──
-- Written before there were keys. The server seals them, with keys this database
-- never holds, when the owner says so on Platform and has just touched his own
-- confirmed phone; tools/identity-numbers.mjs does the same as the schema owner.
-- One set of functions for both, and one piece of code (crypto/seal-on-file.mjs).

/** Why not, for this caller and this session; null where he may. */
CREATE OR REPLACE FUNCTION identity_seal_refusal(p_session uuid) RETURNS text AS $$
  SELECT CASE
    -- The schema owner's own tool: signed in as whoever owns the roster, or a member of it, with nobody's session set.
    WHEN app_user_id() IS NULL AND session_user <> 'scrbrd_app'
      AND pg_has_role(session_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'player'::regclass), 'MEMBER') THEN NULL
    WHEN app_user_id() IS NULL OR app_pad_scoped() OR app_support_access_id() IS NOT NULL OR NOT app_is_platform_wide()
      OR NOT EXISTS (SELECT 1 FROM second_step_roles(app_user_id()) r WHERE r.role = 'superadmin' AND r.school_id IS NULL) THEN 'not_permitted'
    WHEN NOT coalesce(second_step_session(p_session), false) THEN 'not_permitted'
    WHEN NOT second_step_confirmed(app_user_id(), 'superadmin', NULL) THEN 'not_confirmed'
    WHEN NOT coalesce(second_step_key_passed(p_session), false) THEN 'pass_first' END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** How many, for the owner alone; nothing to anybody else. */
CREATE OR REPLACE FUNCTION identity_numbers_plain_count() RETURNS integer AS $$
  SELECT count(*)::integer FROM player p
   WHERE p.id_number IS NOT NULL AND NOT EXISTS (SELECT 1 FROM player_identity_number n WHERE n.player_id = p.id)
  HAVING app_is_platform_wide() AND NOT app_pad_scoped() AND EXISTS (SELECT 1 FROM second_step_roles(app_user_id()) r WHERE r.role = 'superadmin' AND r.school_id IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Them, to be sealed in this transaction: locked, so a number put right meanwhile waits, and a ball or a team sheet that only names him does not. */
CREATE OR REPLACE FUNCTION identity_numbers_plain(p_session uuid) RETURNS TABLE (player_id uuid, school_id uuid, id_number text, born text) AS $$
#variable_conflict use_column
BEGIN
  IF identity_seal_refusal(p_session) IS NOT NULL THEN RAISE EXCEPTION 'not_permitted' USING ERRCODE = 'insufficient_privilege'; END IF;
  RETURN QUERY SELECT p.id, p.school_id, p.id_number, to_char(p.born, 'YYYY-MM-DD') FROM player p
                WHERE p.id_number IS NOT NULL AND NOT EXISTS (SELECT 1 FROM player_identity_number n WHERE n.player_id = p.id) ORDER BY p.id FOR NO KEY UPDATE OF p;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** What is sealed already: under which keys, and matched by what. No sealed value. */
CREATE OR REPLACE FUNCTION identity_numbers_held(p_session uuid) RETURNS TABLE (player_id uuid, school_id uuid, fingerprint bytea, key_id text, fingerprint_key_id text) AS $$
#variable_conflict use_column
BEGIN
  IF identity_seal_refusal(p_session) IS NOT NULL THEN RAISE EXCEPTION 'not_permitted' USING ERRCODE = 'insufficient_privilege'; END IF;
  RETURN QUERY SELECT n.player_id, n.school_id, n.fingerprint, n.key_id, n.fingerprint_key_id FROM player_identity_number n WHERE n.kind <> 'none';
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * One of them, sealed. `p_state` is what the server's checks said of it; `p_same_as` groups the boys under one number,
 * and `p_other` is one whose number was written since, put in doubt beside him. Answers what is stored, to be opened
 * again before anything is kept. The plain column stays until a later file drops it.
 */
CREATE OR REPLACE FUNCTION identity_number_seal_on_file(p_session uuid, p_player uuid, p_sealed bytea, p_key_id text, p_fingerprint bytea, p_fingerprint_key_id text,
    p_born date, p_state text, p_same_as uuid, p_other uuid) RETURNS TABLE (sealed bytea, key_id text) AS $$
#variable_conflict use_column
DECLARE p record;
BEGIN
  IF identity_seal_refusal(p_session) IS NOT NULL THEN RAISE EXCEPTION 'not_permitted' USING ERRCODE = 'insufficient_privilege'; END IF;
  SELECT x.id, x.school_id, x.id_number INTO p FROM player x WHERE x.id = p_player AND x.id_number IS NOT NULL FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'no plain number to seal' USING ERRCODE = 'check_violation'; END IF;
  IF p_other IS NOT NULL THEN
    UPDATE player_identity_number n SET check_state = 'duplicate', same_as = p_same_as, fingerprint = NULL, fingerprint_key_id = NULL, seen_by = NULL, seen_at = NULL
     WHERE n.player_id = p_other AND n.school_id = p.school_id AND n.check_state <> 'duplicate';
  END IF;
  INSERT INTO player_identity_number (player_id, school_id, kind, country, sealed, key_id, fingerprint, fingerprint_key_id, shown, carries_born, check_state, same_as, given_by_kind)
  VALUES (p.id, p.school_id, 'sa_id', 'ZA', p_sealed, p_key_id, CASE p_state WHEN 'passed' THEN p_fingerprint END, CASE p_state WHEN 'passed' THEN p_fingerprint_key_id END,
          left(p.id_number, 6), CASE WHEN p_state IN ('passed', 'duplicate') THEN p_born END, p_state, p_same_as, 'migration');
  PERFORM identity_number_used(p.school_id, p.id, 'sealing', 'opened');
  PERFORM identity_number_written(p.id, p.school_id, 'migrated');
  RETURN QUERY SELECT n.sealed, n.key_id FROM player_identity_number n WHERE n.player_id = p.id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 9 · Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE
  f text; r text; p record;
  app constant text[] := ARRAY['asks_told(boolean)', 'asks_mine()', 'contacts_checked(uuid)', 'lift_missed_told()',
    'identity_seal_refusal(uuid)', 'identity_numbers_plain_count()', 'identity_numbers_plain(uuid)', 'identity_numbers_held(uuid)',
    'identity_number_seal_on_file(uuid,uuid,bytea,text,bytea,text,date,text,uuid,uuid)'];
  own constant text[] := ARRAY['ask_kept()', 'ask_stage(text,timestamptz,date,timestamptz)', 'ask_gap(text)', 'ask_first(uuid,text[],uuid[],text)', 'ask_schools(uuid)', 'ask_parents(uuid)', 'ask_family(uuid)',
    'ask_identity(uuid)', 'ask_identity_seen(uuid)', 'ask_medical()', 'ask_lift()', 'ask_clearance(uuid)', 'ask_terms()', 'ask_fixture(timestamptz)', 'ask_waiting()', 'ask_records(uuid)',
    'ask_open(timestamptz,uuid)', 'ask_words(text,text,integer,date,timestamptz,text)', 'asks_told_at(timestamptz,boolean)'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON ask_notice, ask_item, ask_clock, contact_check FROM %s', r);
    FOREACH f IN ARRAY app || own LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY app || own LOOP
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR NOT (p.prosecdef OR f LIKE 'ask_stage%' OR f LIKE 'ask_gap%' OR f LIKE 'ask_words%')
       OR has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (app))
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee NOT IN (p.proowner, 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/238: % is not pinned, or not callable by exactly who it should be', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
