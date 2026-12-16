#!/usr/bin/env node
/**
 * The match-day kit for the DEMO copy (docs/pilot/MATCH_DAY_REHEARSAL.md):
 * one fresh Westville 1XI v Kearsney 1XI fixture, ready for one person to
 * play a whole school match day with every role.
 *
 *   node tools/demo/matchday.mjs <out.sql> [--at HH:MM] [--date YYYY-MM-DD] [--overs N]
 *
 * Writes ONE SQL file for scrbrd-demo's SQL Editor. One paste, one
 * transaction. It can be pasted every day (unlike tools/demo-cast.mjs, which
 * is pasted once): each paste makes a new fixture. The start is worked out
 * INSIDE the SQL, when it is pasted, on the Johannesburg clock:
 *
 *   no --at, no --date   today, at the next whole hour at least 30 minutes away
 *   --at 15:00           today at 15:00
 *   --date 2026-12-16    that day, at --at, or 14:30 without one
 *   --overs 5            overs a side (default 20; 5 plays in about an hour)
 *
 * A start less than 20 minutes ahead of the paste is refused: the lift and the
 * families' answers need a fixture that has not started.
 *
 * WHAT ONE PASTE MAKES (every address @example.invalid, every name invented,
 * no real child: the boys are the 330 invented players, picked by squad number)
 *
 *   the five extra sign-ins   ground staff, sports admin, fitness, media,
 *                             analyst at each school (tools/demo/cast-extra.mjs;
 *                             skipped when already there)
 *   the fixture               WES 1XI v KEA 1XI at Westville Main, arranged by
 *                             dos.wes (POST /api/fixtures' insert)
 *   the switches              the check book granted at Westville by the
 *                             platform account; lift clubs left on (granted and
 *                             a signed policy; made again only if missing)
 *   the ground                groundstaff.wes records Westville Main's condition
 *                             and the fixture's pitch report (POST /grounds/:id/
 *                             condition, POST /matches/:id/pitch); dos.wes the
 *                             weather (POST /matches/:id/weather)
 *   the parents               the guardians of WES 1XI numbers 1, 2 and 3 and
 *                             KEA 1XI numbers 1 and 2, each link agreed under the
 *                             current terms (popia-2026-01), by the parent
 *                             herself where it was not (guardian_consent_record())
 *   the captain's sign-in     his own page opened by his parent's yes, where
 *                             db/169 holds it closed (pupil_signin_consent_set())
 *   availability              every boy of both 1XIs answered but the last by
 *                             squad number: numbers 1–11 yes, then no, unsure,
 *                             no …; the five parents above answer for their own
 *                             sons, the team manager for the rest
 *                             (POST /matches/:id/availability)
 *   both XIs                  named by each side's coach, squad numbers 1–11 in
 *                             batting order (POST /matches/:id/squad)
 *   captain and keeper        only where db/192's sheet columns exist: WES and
 *                             KEA number 1 captain, number 5 keeper (skipped,
 *                             and said so, before db/192)
 *   the duties                umpire official.wes@, scorers scorer1.wes@ (the
 *                             pen) and scorer1.kea@ (the check book), appointed
 *                             by dos.wes; the office links the umpire's and the
 *                             home scorer's duties (duty_link())
 *   two lifts                 WES 1XI number 2's parent drives there and home (her declaration,
 *                             and a contact on her son's card if he had none);
 *                             the parents of numbers 1 and 3 ask for seats; she
 *                             accepts both (lift_driver_declare(),
 *                             lift_offer_create(), lift_seat_request(),
 *                             lift_seat_accept())
 *   the minibus               transport.wes books WES DEMO 1 with driver.wes@
 *                             on the fixture (POST /api/matches/:id/trip)
 *   the public page           each side published by its own director of sport
 *                             (fixture_publish())
 *
 * NOTHING HERE IS WRITTEN AS THE TABLE OWNER. As the demo cast does, every
 * write runs as scrbrd_app, under app_session_begin() as the person whose job
 * it is, through the app's own function or the route's own statement. The
 * owner only reads (who is who, before the role drops) and checks the result.
 *
 * WHERE IT REFUSES, changing nothing
 *   - a database holding any account outside @example.invalid (Kameel's
 *     marker of 7 Oct: the demo holds no real person, production does);
 *   - no demo cast (coach.wes.1xi@, scorer1.kea@ and the rest) or not the 330
 *     invented players: those are only ever pasted on the demo;
 *   - db/85 (app_session_begin) or db/183 (the check book) not pasted;
 *   - a start in the past or under 20 minutes away, or Westville Main booked
 *     (db/133's clash, named in the error).
 *
 * It ends with a read-only summary: the fixture's id and start, and each
 * role's sign-in email. The day it makes is walked end to end in CI by
 * tools/smoke-browser-matchday-kit.mjs, on a local database.
 */
import { writeFileSync } from "node:fs";
import { castExtraBody, castExtraCheck, castExtraMissing, EXTRA, SCHOOLS } from "./cast-extra.mjs";

const argv = process.argv.slice(2);
const out = argv[0];
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i > 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : null;
};
const AT = arg("at");
const DATE = arg("date");
const OVERS = Number(arg("overs") ?? 20);
const usage = "usage: node tools/demo/matchday.mjs <out.sql> [--at HH:MM] [--date YYYY-MM-DD] [--overs N]";
if (!out || out.startsWith("-")) { console.error(usage); process.exit(2); }
if (AT && !/^([01]\d|2[0-3]):[0-5]\d$/.test(AT)) { console.error(`--at is a time like 15:00. ${usage}`); process.exit(2); }
if (DATE && (!/^\d{4}-\d{2}-\d{2}$/.test(DATE) || Number.isNaN(Date.parse(DATE)))) { console.error(`--date is a day like 2026-12-16. ${usage}`); process.exit(2); }
if (!Number.isInteger(OVERS) || OVERS < 1 || OVERS > 50) { console.error(`--overs is a whole number from 1 to 50. ${usage}`); process.exit(2); }

const [WES, KEA] = SCHOOLS;
const PLATFORM = "88888888-0000-0000-0000-000000000014";
const GROUND = "ffffffff-0000-0000-0000-000000000002";      // Westville Main, from the seed
const TERMS = "popia-2026-01";                               // apps/web/src/lib/guardianLink.js GUARDIAN_TERMS_VERSION
const MARK = "Match-day kit (docs/pilot/MATCH_DAY_REHEARSAL.md)";
const q = (v) => (v == null ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);
const em = (local) => `${local}@example.invalid`;

// The people the kit acts as, by address (the demo cast and cast-extra).
const PEOPLE = {
  dosW: "dos.wes", dosK: "dos.kea", principalW: "principal.wes",
  coachW: "coach.wes.1xi", coachK: "coach.kea.1xi", managerW: "manager.wes.1xi", managerK: "manager.kea.1xi",
  scorerW: "scorer1.wes", scorerK: "scorer1.kea", umpire: "official.wes",
  transportW: "transport.wes", driverW: "driver.wes", groundW: "groundstaff.wes",
};
const id = (k) => `(kit->'p'->>${q(k)})::uuid`;
const actAs = (who) => `  PERFORM app_session_begin(${who}, 'demo-matchday', NULL, NULL);`;

// When the fixture starts, as a SQL expression evaluated at the paste.
const day = DATE ? `date ${q(DATE)}` : "sa_today()";
const startsExpr = AT
  ? `((${day}) + time ${q(AT)}) AT TIME ZONE 'Africa/Johannesburg'`
  : DATE
    ? `((${day}) + time '14:30') AT TIME ZONE 'Africa/Johannesburg'`
    : `date_trunc('hour', now() + interval '30 minutes', 'Africa/Johannesburg') + interval '1 hour'`;

const LIFT_POLICY = [
  "Westville lift club (demo). Parents may offer seats in their own cars to their own son's fixtures, and other",
  "parents may ask for a seat for theirs. A seat is confirmed only while the boy's guardian and the driver have",
  "both said yes to the lift as it now stands. Every passenger is seated and belted. Drivers hold a valid licence,",
  "insurance and a roadworthy car. Meet at the named point at the named time. Concerns go to the school's DSO.",
].join(" ");

const sql = `-- SCRBRD demo copy · the match-day kit (docs/pilot/MATCH_DAY_REHEARSAL.md).
-- Generated by tools/demo/matchday.mjs${AT ? ` --at ${AT}` : ""}${DATE ? ` --date ${DATE}` : ""} --overs ${OVERS}. FOR THE scrbrd-demo PROJECT ONLY.
-- One fresh Westville 1XI v Kearsney 1XI fixture, ready for every role. May be pasted every day.
-- Every address is @example.invalid and every name is invented. One transaction: it all goes in, or nothing does.
-- Every write runs as scrbrd_app under the person whose job it is, through the app's own path.
BEGIN;

-- ── 0 · Only the demo copy, and only with the cast ──
DO $demo_only$
BEGIN
  -- Kameel's marker (7 Oct): the demo holds no real person. One account
  -- outside example.invalid means this is not the demo. Production holds the
  -- seed's invented accounts too, so they alone tell nothing.
  IF EXISTS (SELECT 1 FROM app_user WHERE email NOT LIKE '%@example.invalid') THEN
    RAISE EXCEPTION 'This database holds a real person''s account, so it is not the demo copy. Nothing was changed.';
  END IF;
  -- The demo cast and the 330 invented players are pasted on the demo only.
  IF (SELECT count(*) FROM player WHERE id::text LIKE 'de300000-0000-4000-8000-%') <> 330 THEN
    RAISE EXCEPTION 'The 330 demo players are not here (demo-players-330.sql). This is not the demo copy, or it is not loaded. Nothing was changed.';
  END IF;
  IF (SELECT count(*) FROM app_user WHERE email IN (${Object.values(PEOPLE).filter((l) => !l.startsWith("groundstaff")).map((l) => q(em(l))).join(", ")}) AND active) <> ${Object.keys(PEOPLE).length - 1} THEN
    RAISE EXCEPTION 'The demo cast is not here (tools/demo-cast.mjs: the directors, the 1XI coaches and managers, the scorers, the umpire, transport). Paste it first. Nothing was changed.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM schema_migration WHERE name = '85_session_revocation.sql') THEN
    RAISE EXCEPTION 'db/85 is not in this database yet (app_session_begin). Nothing was changed.';
  END IF;
  IF to_regclass('match_check_book') IS NULL THEN
    RAISE EXCEPTION 'db/183 (the check book) is not in this database yet. Nothing was changed.';
  END IF;
  IF ${startsExpr} < now() + interval '20 minutes' THEN
    RAISE EXCEPTION 'The start, % (Johannesburg), is past or under 20 minutes away: the lift and the families'' answers need a fixture ahead. Give --at a later time. Nothing was changed.',
      to_char((${startsExpr}) AT TIME ZONE 'Africa/Johannesburg', 'Dy DD Mon HH24:MI');
  END IF;
END $demo_only$;

DO $grant$
BEGIN
  EXECUTE format('GRANT scrbrd_app TO %I WITH SET TRUE', current_user);
EXCEPTION
  WHEN duplicate_object OR invalid_grant_operation THEN NULL;
  WHEN syntax_error THEN EXECUTE format('GRANT scrbrd_app TO %I', current_user);  -- before Postgres 16
END $grant$;

-- ── 1 · The five extra sign-ins (tools/demo/cast-extra.mjs), only those missing ──
${castExtraMissing()}
SET LOCAL ROLE scrbrd_app;
DO $extra$
DECLARE r record;
BEGIN
${castExtraBody()}
END $extra$;
RESET ROLE;

-- ── 2 · Who is who, read as the owner before the role drops ──
-- scrbrd_app with no identity reads no account, so the ids are gathered here
-- into a setting this transaction alone can see.
DO $who$
DECLARE kit jsonb := '{}'; p jsonb := '{}'; k text; v uuid; boys jsonb := '{}'; side text; sch uuid;
        g jsonb := '{}'; b uuid; n int; capcol text; keepcol text;
BEGIN
  FOR k, v IN SELECT x.k, u.id FROM (VALUES ${Object.entries(PEOPLE).map(([k, l]) => `(${q(k)}, ${q(em(l))})`).join(", ")}) x(k, e)
                JOIN app_user u ON u.email = x.e AND u.active LOOP
    p := p || jsonb_build_object(k, v);
  END LOOP;
  IF (SELECT count(*) FROM jsonb_object_keys(p)) <> ${Object.keys(PEOPLE).length} THEN
    RAISE EXCEPTION 'Someone the kit acts as is missing (%). Nothing was changed.', p;
  END IF;
  -- Each 1XI, by squad number: the 330's own boys only.
  FOREACH side IN ARRAY ARRAY['home', 'away'] LOOP
    sch := CASE side WHEN 'home' THEN ${q(WES.id)}::uuid ELSE ${q(KEA.id)}::uuid END;
    boys := boys || jsonb_build_object(side, (
      SELECT jsonb_agg(pl.id ORDER BY pl.squad_no, pl.id) FROM player pl
       WHERE pl.school_id = sch AND pl.team_code = '1XI' AND pl.squad_no IS NOT NULL
         AND pl.id::text LIKE 'de300000-0000-4000-8000-%'));
    n := coalesce(jsonb_array_length(boys->side), 0);
    IF n < 12 THEN
      RAISE EXCEPTION 'The % 1XI has % boys among the 330; the kit needs at least 12 (eleven and one more). Nothing was changed.', side, n;
    END IF;
  END LOOP;
  -- The five parents: each boy's guardian with a verified, live link.
  FOR side, n IN VALUES ('home', 0), ('home', 1), ('home', 2), ('away', 0), ('away', 1) LOOP
    b := (boys->side->>n)::uuid;
    SELECT a.person_id INTO v
      FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id AND a.role = 'guardian' AND a.active
      JOIN app_user u ON u.id = a.person_id AND u.active
     WHERE s.player_id = b AND s.relationship IS DISTINCT FROM 'self' AND s.verification_state = 'verified'
       AND s.valid_from <= sa_today() AND (s.valid_until IS NULL OR s.valid_until > sa_today())
     ORDER BY s.verified_at NULLS LAST, a.id LIMIT 1;
    IF v IS NULL THEN
      RAISE EXCEPTION 'The % 1XI''s number % has no verified parent (demo-players-330.sql makes one a boy). Nothing was changed.', side, n + 1;
    END IF;
    g := g || jsonb_build_object(side || (n + 1), jsonb_build_object('boy', b, 'parent', v));
  END LOOP;
  -- The driver's number: a live contact on her son's card, if there is one.
  kit := jsonb_build_object('p', p, 'boys', boys, 'g', g,
    'contact', (SELECT c.id FROM emergency_contact c WHERE c.player_id = (g->'home2'->>'boy')::uuid AND c.active
                 ORDER BY c.priority LIMIT 1),
    'bus', (SELECT ve.id FROM vehicle ve WHERE ve.school_id = ${q(WES.id)} AND ve.registration = 'WES DEMO 1' AND ve.active LIMIT 1),
    'lift_live', (SELECT coalesce(feature_enabled('lift_club', ${q(WES.id)}::uuid, NULL::uuid), false)
                     AND EXISTS (SELECT 1 FROM lift_policy lp WHERE lp.school_id = ${q(WES.id)} AND lp.withdrawn_at IS NULL)));
  -- db/192's sheet columns, if they are there: a captain and a keeper a side.
  SELECT c.column_name INTO capcol FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'match_squad' AND c.data_type = 'boolean'
     AND c.column_name IN ('captain', 'is_captain') ORDER BY c.column_name LIMIT 1;
  SELECT c.column_name INTO keepcol FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'match_squad' AND c.data_type = 'boolean'
     AND c.column_name IN ('keeper', 'wicketkeeper', 'is_keeper') ORDER BY c.column_name LIMIT 1;
  kit := kit || jsonb_build_object('capcol', capcol, 'keepcol', keepcol);
  -- The captain's own sign-in (db/169): WES number 1, if he has an account and his page is closed.
  IF to_regprocedure('pupil_signin_in_force(uuid)') IS NOT NULL
     AND EXISTS (SELECT 1 FROM app_user u WHERE u.player_id = (g->'home1'->>'boy')::uuid AND u.active) THEN
    kit := kit || jsonb_build_object('captain_closed', NOT pupil_signin_in_force((g->'home1'->>'boy')::uuid));
  END IF;
  PERFORM set_config('demo.kit', kit::text, true);
END $who$;

SET LOCAL ROLE scrbrd_app;

DO $kit$
DECLARE
  kit   jsonb := current_setting('demo.kit')::jsonb;
  m     uuid;                -- the fixture
  d     uuid;
  r     record;
  side  text;
  b     uuid;
  i     int;
  n     int;
  got   int;
  st    text;
  why   text;
  who   uuid;
  c     uuid;
  offer uuid;
  seats uuid[] := '{}';
  meet  timestamptz;
  marks text := '';
  leg   text;
BEGIN
  -- ── 3 · The fixture, as POST /api/fixtures inserts it (the director of sport) ──
${actAs(id("dosW"))}
  BEGIN
    INSERT INTO match (school_id, team_code, away_school_id, away_team_code, opponent, ground_id, starts_at,
                       sport, format, overs, status, competition_id)
    VALUES (${q(WES.id)}, '1XI', ${q(KEA.id)}, '1XI', 'pending', ${q(GROUND)}, ${startsExpr},
            'cricket', 'T20', ${OVERS}, 'scheduled', NULL)
    RETURNING id INTO m;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'Westville Main is booked then: %. Run the tool again with another --at. Nothing was changed.', SQLERRM;
  END;
  IF m IS NULL THEN RAISE EXCEPTION 'The director of sport could not arrange the fixture. Nothing was changed.'; END IF;
  PERFORM set_config('demo.matchday', m::text, false);   -- for the summary after COMMIT, this session only

  -- The weather, as POST /matches/:id/weather writes it (fixture.update).
  INSERT INTO match_weather (match_id, condition, temp_c, humidity_pct, wind_kph, wind_dir, uv_index, rain_chance_pct, forecast, playable, observed_at)
  VALUES (m, 'Sunny, light breeze (demo)', 27, 55, 12, 'NE', 8, 10, 'Dry all afternoon (demo).', true, now());

  -- ── 4 · The switches: the check book (the platform grants it per school) ──
${actAs(`${q(PLATFORM)}::uuid`)}
  INSERT INTO feature_grant (key, school_id, granted, note, changed_by, changed_at)
  VALUES ('check_book', ${q(WES.id)}, true, ${q(MARK)}, app_user_id(), now())
  ON CONFLICT (key, school_id) DO UPDATE
    SET granted = true, note = excluded.note, changed_by = excluded.changed_by, changed_at = now();
  -- Lift clubs, as the demo cast left them; made again only if they are not live.
  IF NOT (kit->>'lift_live')::boolean THEN
    INSERT INTO feature_grant (key, school_id, granted, note, changed_by, changed_at)
    VALUES ('lift_club', ${q(WES.id)}, true, ${q(MARK)}, app_user_id(), now())
    ON CONFLICT (key, school_id) DO UPDATE
      SET granted = true, note = excluded.note, changed_by = excluded.changed_by, changed_at = now();
${actAs(id("principalW"))}
    SELECT * INTO r FROM lift_policy_sign(${q(WES.id)}, ${q(LIFT_POLICY)}, false, true, 'The pavilion car park');
    IF NOT coalesce(r.ok, false) AND r.reason IS DISTINCT FROM NULL THEN
      RAISE EXCEPTION 'The principal could not sign the lift policy: %. Nothing was changed.', r.reason;
    END IF;
  END IF;

  -- ── 5 · The ground: its standing condition and today's square (facility.manage) ──
${actAs(id("groundW"))}
  INSERT INTO ground_condition (ground_id, school_id, moisture_pct, grass_mm, roller, outfield, drainage_min,
                                last_rolled, last_mown, notes, reported_by, reported_at)
  SELECT g.id, g.school_id, 22, 8, 'heavy', 'fast', 45, sa_today() - 1, sa_today() - 1,
         'Square rolled and outfield mown yesterday (demo).', app_user_id(), now()
    FROM ground g WHERE g.id = ${q(GROUND)}
  ON CONFLICT (ground_id) DO UPDATE
    SET moisture_pct = excluded.moisture_pct, grass_mm = excluded.grass_mm, roller = excluded.roller,
        outfield = excluded.outfield, drainage_min = excluded.drainage_min, last_rolled = excluded.last_rolled,
        last_mown = excluded.last_mown, notes = excluded.notes, reported_by = excluded.reported_by, reported_at = now();
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'The ground staff could not record Westville Main''s condition. Nothing was changed.'; END IF;
  INSERT INTO match_pitch_report (match_id, school_id, surface, grass, bounce, pace, favours, covers_on, notes,
                                  bounce_rating, pace_rating, outfield, reported_by, reported_at)
  VALUES (m, match_school(m), 'firm', 'light', 'even', 'medium', 'batting', false,
          'A good batting surface; a little carry early (demo).', 6, 5, 'fast', app_user_id(), now());

  -- ── 6 · The parents: each link agreed under the current terms, by the parent herself ──
  FOR st IN SELECT jsonb_object_keys(kit->'g') LOOP
    who := (kit->'g'->st->>'parent')::uuid;
    b := (kit->'g'->st->>'boy')::uuid;
${actAs("who").replace(/^/gm, "  ")}
    IF NOT EXISTS (SELECT 1 FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id
                    WHERE a.person_id = who AND a.role = 'guardian' AND s.player_id = b
                      AND s.consent_state = 'granted' AND s.consent_version = ${q(TERMS)}) THEN
      SELECT * INTO r FROM guardian_consent_record(who, b, ${q(TERMS)});
      IF NOT coalesce(r.ok, false) THEN
        RAISE EXCEPTION 'A parent (%) could not agree the terms for her son: %. Nothing was changed.', st, r.reason;
      END IF;
    END IF;
  END LOOP;

  -- His own page open: the captain's parent says yes to his own sign-in (db/169,
  -- pupil_signin_consent_set(), "Allow his own sign-in" on her Family screen).
  st := 'open';
  IF coalesce((kit->>'captain_closed')::boolean, false) THEN
${actAs("(kit->'g'->'home1'->>'parent')::uuid").replace(/^/gm, "  ")}
    SELECT * INTO r FROM pupil_signin_consent_set((kit->'g'->'home1'->>'boy')::uuid, true);
    st := CASE WHEN coalesce(r.ok, false) AND coalesce(r.in_force, false) THEN 'opened by his parent today'
               ELSE 'still closed: ' || coalesce(r.reason, r.held, 'not in force') END;
  END IF;
  PERFORM set_config('demo.captain', st, true);

  -- ── 7 · Availability: every boy but the last answered (POST /matches/:id/availability) ──
  FOREACH side IN ARRAY ARRAY['home', 'away'] LOOP
    n := jsonb_array_length(kit->'boys'->side);
    FOR i IN 0 .. n - 2 LOOP                 -- the last boy by squad number is left unanswered
      b := (kit->'boys'->side->>i)::uuid;
      st := CASE WHEN i < 11 THEN 'available' WHEN (i - 11) % 3 = 1 THEN 'doubtful' ELSE 'unavailable' END;
      why := CASE st WHEN 'available' THEN NULL WHEN 'doubtful' THEN 'illness'
                     ELSE (ARRAY['academic', 'family', 'travel'])[1 + (i % 3)] END;
      -- A parent of the five answers for her own son; the team manager for the rest.
      SELECT (x.value->>'parent')::uuid INTO who FROM jsonb_each(kit->'g') x WHERE (x.value->>'boy')::uuid = b;
      who := coalesce(who, CASE side WHEN 'home' THEN ${id("managerW")} ELSE ${id("managerK")} END);
${actAs("who").replace(/^/gm, "    ")}
      INSERT INTO match_availability (match_id, player_id, school_id, status, reason_kind, note, declared_by, declared_at)
      VALUES (m, b, availability_side_school(m, b), st, why, NULL, app_user_id(), now())
      ON CONFLICT (match_id, player_id) DO UPDATE
        SET status = excluded.status, reason_kind = excluded.reason_kind, note = excluded.note,
            declared_by = excluded.declared_by, declared_at = now();
      GET DIAGNOSTICS got = ROW_COUNT;
      IF got <> 1 THEN RAISE EXCEPTION 'An answer for the % side was refused. Nothing was changed.', side; END IF;
    END LOOP;
  END LOOP;

  -- ── 8 · Both XIs, named by each side's coach (the team-sheet route's own check and insert) ──
  FOREACH side IN ARRAY ARRAY['home', 'away'] LOOP
    who := CASE side WHEN 'home' THEN ${id("coachW")} ELSE ${id("coachK")} END;
${actAs("who").replace(/^/gm, "  ")}
    SELECT count(*) INTO n
      FROM match mt CROSS JOIN LATERAL jsonb_array_elements_text(kit->'boys'->side) WITH ORDINALITY x(pid, ord)
      JOIN player pl ON pl.id = x.pid::uuid
     WHERE mt.id = m AND x.ord <= 11
       AND pl.school_id = CASE WHEN side = 'away' THEN mt.away_school_id ELSE mt.school_id END
       AND app_can('team.select', CASE WHEN side = 'away' THEN mt.away_school_id ELSE mt.school_id END,
                   CASE WHEN side = 'away' THEN mt.away_team_code ELSE mt.team_code END, pl.id, mt.id);
    IF n <> 11 THEN RAISE EXCEPTION 'The % 1XI coach may not name his XI (% of 11). Nothing was changed.', side, n; END IF;
    INSERT INTO match_squad (match_id, player_id, side, batting_no, twelfth, withdrawn, selected_by, selected_at)
    SELECT m, x.pid::uuid, side, x.ord, false, false, app_user_id(), now()
      FROM jsonb_array_elements_text(kit->'boys'->side) WITH ORDINALITY x(pid, ord) WHERE x.ord <= 11;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 11 THEN RAISE EXCEPTION 'The % XI came to % boys, not 11. Nothing was changed.', side, n; END IF;

    -- db/192's captain and keeper, only where its columns exist (number 1 and number 5).
    IF kit->>'capcol' IS NOT NULL OR kit->>'keepcol' IS NOT NULL THEN
      BEGIN
        -- db/194: the captain is marked through its one door, sheet_captain_set(), as the coach;
        -- before db/194, the column itself.
        IF to_regprocedure('sheet_captain_set(uuid,text,uuid)') IS NOT NULL THEN
          SELECT * INTO r FROM sheet_captain_set(m, side, (kit->'boys'->side->>0)::uuid);
          IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'the coach could not mark the captain: %', r.reason; END IF;
        ELSIF kit->>'capcol' IS NOT NULL THEN
          EXECUTE format('UPDATE match_squad SET %I = true WHERE match_id = $1 AND player_id = $2', kit->>'capcol')
            USING m, (kit->'boys'->side->>0)::uuid;
        END IF;
        IF kit->>'keepcol' IS NOT NULL THEN
          EXECUTE format('UPDATE match_squad SET %I = true WHERE match_id = $1 AND player_id = $2', kit->>'keepcol')
            USING m, (kit->'boys'->side->>4)::uuid;
        END IF;
        marks := marks || side || ' marked; ';
      EXCEPTION WHEN OTHERS THEN
        marks := marks || side || ' not marked (' || SQLERRM || '); ';
      END;
    END IF;
  END LOOP;
  PERFORM set_config('demo.marks', coalesce(nullif(marks, ''), 'no db/192 columns: captain and keeper are set on the day'), true);

  -- ── 9 · The duties: an umpire and a scorer a school (the officials route, by the director) ──
${actAs(id("dosW"))}
  INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, official_id, panel, appointed_by, appointed_at)
  VALUES (m, match_school(m), 'scorer', 'KEA Scorer One (demo)', ${id("scorerK")}, NULL, NULL, app_user_id(), now());
  FOR st, who IN VALUES ('scorer', ${id("scorerW")}), ('umpire', ${id("umpire")}) LOOP
${actAs(id("dosW")).replace(/^/gm, "  ")}
    INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, official_id, panel, appointed_by, appointed_at)
    VALUES (m, match_school(m), st, CASE st WHEN 'scorer' THEN 'WES Scorer One (demo)' ELSE 'WES Umpire (demo)' END,
            who, NULL, NULL, app_user_id(), now())
    RETURNING id INTO d;
    IF d IS NULL THEN RAISE EXCEPTION 'Could not appoint the % duty. Nothing was changed.', st; END IF;
${actAs(`${q(WES.office)}::uuid`).replace(/^/gm, "  ")}
    SELECT * INTO r FROM duty_link(d);
    IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'The office could not link the % duty: %. Nothing was changed.', st, r.reason; END IF;
  END LOOP;

  -- ── 10 · Lifts: number 2's parent drives numbers 1 and 3, there and home ──
  who := (kit->'g'->'home2'->>'parent')::uuid;
${actAs("who")}
  c := (kit->>'contact')::uuid;
  IF c IS NULL THEN
    -- No number on her son's card yet: she adds one (POST /api/players/:id/emergency-contacts).
    INSERT INTO emergency_contact (player_id, priority, name, relationship, phone)
    VALUES ((kit->'g'->'home2'->>'boy')::uuid, 1, 'Lift driver (demo)', 'guardian', '+27 00 000 0000')
    RETURNING id INTO c;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM my_lift_standing(${q(WES.id)}) s WHERE s.may_drive) THEN
    SELECT * INTO r FROM lift_driver_declare(${q(WES.id)}, 'Silver hatchback (demo)', 'DEMO 002', 4, true, true, true, true, true, c);
    IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'The driving parent could not declare: %. Nothing was changed.', r.reason; END IF;
  END IF;
  -- Two lifts: there (meeting before the start) and home (after the close of play,
  -- fixture_ends_at(), db/133), each with a seat for numbers 1 and 3.
  FOREACH leg IN ARRAY ARRAY['out', 'back'] LOOP
${actAs("(kit->'g'->'home2'->>'parent')::uuid").replace(/^/gm, "  ")}
    SELECT CASE leg WHEN 'out' THEN mt.starts_at - least(interval '45 minutes', (mt.starts_at - now()) / 2)
                    ELSE fixture_ends_at(mt.starts_at, mt.sport, mt.format, mt.overs) + interval '15 minutes' END
      INTO meet FROM match mt WHERE mt.id = m;
    SELECT * INTO r FROM lift_offer_create(m, leg, 3, CASE leg WHEN 'out' THEN 'school' ELSE 'ground' END, meet,
                                           CASE leg WHEN 'out' THEN 'From the junior school gate (demo).' ELSE 'From the pavilion after play (demo).' END);
    IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'The driving parent could not offer the lift %: %. Nothing was changed.', leg, r.reason; END IF;
    offer := r.offer_id;
    seats := '{}';
    FOREACH st IN ARRAY ARRAY['home1', 'home3'] LOOP
      who := (kit->'g'->st->>'parent')::uuid;
${actAs("who").replace(/^/gm, "    ")}
      SELECT * INTO r FROM lift_seat_request(offer, (kit->'g'->st->>'boy')::uuid);
      IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'A parent (%) could not ask for a seat %: %. Nothing was changed.', st, leg, r.reason; END IF;
      seats := seats || r.seat_id;
    END LOOP;
${actAs("(kit->'g'->'home2'->>'parent')::uuid").replace(/^/gm, "  ")}
    SELECT * INTO r FROM lift_seat_accept(seats);
    IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'The driving parent could not accept the seats %: %. Nothing was changed.', leg, r.reason; END IF;
  END LOOP;

  -- ── 11 · The minibus and its driver (POST /api/vehicles, POST /api/matches/:id/trip) ──
${actAs(id("transportW"))}
  c := (kit->>'bus')::uuid;
  IF c IS NULL THEN
    INSERT INTO vehicle (school_id, registration, description, kind, capacity, condition, next_service_on, active, notes,
                         insurance_expires_on, roadworthy_expires_on)
    VALUES (${q(WES.id)}, 'WES DEMO 1', 'Demo minibus, 22 seats', 'minibus', 22, 'good', NULL, true, ${q(MARK)},
            (sa_today() + 180), (sa_today() + 120))
    RETURNING id INTO c;
  END IF;
  INSERT INTO trip (match_id, school_id, vehicle_id, driver_id, depart_at, return_at, pickup, seats_taken, notes, arranged_by, arranged_at)
  SELECT m, match_school(m), c, ${id("driverW")}, mt.starts_at - interval '60 minutes', mt.starts_at + interval '4 hours',
         'The junior school gate', 15, ${q(MARK)}, app_user_id(), now()
    FROM match mt WHERE mt.id = m
  RETURNING id INTO d;
  IF d IS NULL THEN RAISE EXCEPTION 'The transport coordinator could not book the minibus. Nothing was changed.'; END IF;

  -- ── 12 · The public page: each side published by its own director (fixture_publish()) ──
  FOR st, who IN VALUES ('home', ${id("dosW")}), ('away', ${id("dosK")}) LOOP
${actAs("who").replace(/^/gm, "  ")}
    SELECT * INTO r FROM fixture_publish(m, st, true);
    IF NOT coalesce(r.ok, false) THEN RAISE EXCEPTION 'The % director could not publish his side: %. Nothing was changed.', st, r.reason; END IF;
  END LOOP;

  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.device_id', '', true);
END $kit$;

RESET ROLE;

-- ── The check, as the owner: everything above is there, or nothing is ──
DO $check$
DECLARE
  m uuid := nullif(current_setting('demo.matchday', true), '')::uuid;
  kit jsonb := current_setting('demo.kit')::jsonb;
  n int; sq int; av int; avn int; du int; li int; pu int; pr int; gc int; ag int; tr int; cb int;
BEGIN
${castExtraCheck()}
  SELECT count(*) INTO sq FROM match_squad WHERE match_id = m AND NOT withdrawn;
  SELECT count(*), count(*) FILTER (WHERE status <> 'available') INTO av, avn FROM match_availability WHERE match_id = m;
  SELECT count(*) INTO du FROM match_official WHERE match_id = m AND NOT withdrawn AND person_id IS NOT NULL;
  SELECT count(*) INTO li FROM lift_seat WHERE match_id = m AND state = 'confirmed';
  SELECT count(*) INTO pu FROM fixture_publication WHERE match_id = m AND published;
  SELECT count(*) INTO pr FROM match_pitch_report WHERE match_id = m;
  SELECT count(*) INTO gc FROM ground_condition WHERE ground_id = ${q(GROUND)};
  SELECT count(*) INTO tr FROM trip WHERE match_id = m AND cancelled_at IS NULL;
  SELECT count(*) INTO cb FROM feature_grant WHERE key = 'check_book' AND school_id = ${q(WES.id)} AND granted;
  SELECT count(DISTINCT s.player_id) INTO ag FROM assignment_subject s JOIN role_assignment a ON a.id = s.assignment_id
   WHERE a.role = 'guardian' AND s.consent_state = 'granted' AND s.consent_version = ${q(TERMS)}
     AND s.player_id IN (SELECT (x.value->>'boy')::uuid FROM jsonb_each(kit->'g') x);
  n := jsonb_array_length(kit->'boys'->'home') + jsonb_array_length(kit->'boys'->'away') - 2;
  IF m IS NULL OR sq <> 22 OR av <> n OR avn < 2 OR du <> 3 OR li <> 4 OR pu <> 2 OR pr <> 1 OR gc <> 1 OR tr <> 1 OR cb <> 1 OR ag <> 5 THEN
    RAISE EXCEPTION 'The match day is incomplete (fixture %, % of 22 named, % of % answered, % duties of 3, % of 4 seats, % of 2 sides published, pitch %, ground %, minibus %, check book %, % of 5 parents agreed). Rolled back.',
      m, sq, av, n, du, li, pu, pr, gc, tr, cb, ag;
  END IF;
  RAISE NOTICE 'Captain and keeper: %', current_setting('demo.marks', true);
  RAISE NOTICE 'The captain''s own sign-in: %', current_setting('demo.captain', true);
  IF current_setting('demo.captain', true) LIKE 'still closed%' THEN
    RAISE EXCEPTION 'The captain''s own sign-in could not be opened (%). Rolled back.', current_setting('demo.captain', true);
  END IF;
END $check$;
COMMIT;

-- ── Read-only summary (the fixture this paste made, and who signs in as what) ──
-- Sign in on the demo site with the email, the code left blank.
WITH m AS (
  SELECT mt.* FROM match mt
   WHERE mt.id = coalesce(nullif(current_setting('demo.matchday', true), '')::uuid,
                          (SELECT x.id FROM match x WHERE x.school_id = ${q(WES.id)} AND x.away_school_id = ${q(KEA.id)}
                            AND x.team_code = '1XI' ORDER BY x.created_at DESC LIMIT 1))
), parents AS (
  SELECT DISTINCT ON (s.player_id) s.player_id, u.email
    FROM m JOIN match_squad ms ON ms.match_id = m.id AND NOT ms.withdrawn
    JOIN assignment_subject s ON s.player_id = ms.player_id AND s.consent_state = 'granted' AND s.relationship IS DISTINCT FROM 'self'
    JOIN role_assignment a ON a.id = s.assignment_id AND a.role = 'guardian' AND a.active
    JOIN app_user u ON u.id = a.person_id
   ORDER BY s.player_id, s.consent_at DESC NULLS LAST
)
SELECT x.ord, x.what, x.value FROM (
  SELECT 1 AS ord, 'Fixture id' AS what, m.id::text AS value FROM m
  UNION ALL SELECT 2, 'Starts (Johannesburg)', to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy DD Mon YYYY HH24:MI') || ', ' || m.overs || ' overs a side, Westville Main' FROM m
  UNION ALL SELECT 3, 'Match page (signed in)', '/app/matches/' || m.id FROM m
  UNION ALL SELECT 10, 'Director of sport, WES: arranges, publishes, confirms the result', ${q(em("dos.wes"))}
  UNION ALL SELECT 11, 'Director of sport, KEA: publishes the away side', ${q(em("dos.kea"))}
  UNION ALL SELECT 12, 'Ground staff, WES: the ground and the pitch report', ${q(em("groundstaff.wes"))}
  UNION ALL SELECT 13, 'Coach, WES 1XI: picks the side', ${q(em("coach.wes.1xi"))}
  UNION ALL SELECT 14, 'Coach, KEA 1XI', ${q(em("coach.kea.1xi"))}
  UNION ALL SELECT 15, 'Team manager, WES 1XI: availability', ${q(em("manager.wes.1xi"))}
  UNION ALL SELECT 16, 'Team manager, KEA 1XI', ${q(em("manager.kea.1xi"))}
  UNION ALL SELECT 17, 'Captain (pupil, WES 1XI number 1): the captain''s view', ${q(em("pupil.wes.1xi"))}
  UNION ALL SELECT 20, 'Parent of WES 1XI number ' || ms.batting_no || CASE ms.batting_no WHEN 2 THEN ' (drives the lift)' WHEN 1 THEN ' (seat on the lift)' WHEN 3 THEN ' (seat on the lift)' ELSE '' END, p.email
    FROM m JOIN match_squad ms ON ms.match_id = m.id AND ms.side = 'home' AND NOT ms.withdrawn AND ms.batting_no <= 3
    JOIN parents p ON p.player_id = ms.player_id
  UNION ALL SELECT 30, 'Parent of KEA 1XI number ' || ms.batting_no, p.email
    FROM m JOIN match_squad ms ON ms.match_id = m.id AND ms.side = 'away' AND NOT ms.withdrawn AND ms.batting_no <= 2
    JOIN parents p ON p.player_id = ms.player_id
  UNION ALL SELECT 40, 'Transport coordinator, WES: the minibus', ${q(em("transport.wes"))}
  UNION ALL SELECT 41, 'Minibus driver, WES: his trip on the day screen', ${q(em("driver.wes"))}
  UNION ALL SELECT 42, 'Scorer, WES: holds the pen', ${q(em("scorer1.wes"))}
  UNION ALL SELECT 43, 'Scorer, KEA: keeps the check book', ${q(em("scorer1.kea"))}
  UNION ALL SELECT 44, 'Umpire: his duty, settles the books', ${q(em("official.wes"))}
  UNION ALL SELECT 50, 'School office, WES', 'registrar.wes@example.invalid'
  UNION ALL SELECT 51, 'Principal, WES', ${q(em("principal.wes"))}
  UNION ALL SELECT 52, 'Safeguarding officer, WES', ${q(em("dso.wes"))}
  UNION ALL SELECT 53, 'Medical (physio), WES', ${q(em("medical.wes"))}
${EXTRA.filter((e) => e.school.key === "wes" && e.role !== "facilities").map((e, i) => `  UNION ALL SELECT ${54 + i}, ${q(`${e.name.replace(/^WES /, "").replace(/ \(demo\)$/, "")}, WES`)}, ${q(e.email)}`).join("\n")}
  UNION ALL SELECT 60, 'Spectator: no sign-in, the public match page', '/live/' || m.id || '  (and /scorecard/' || m.id || ', /display/' || m.id || ')' FROM m
) x ORDER BY x.ord, x.value;
`;

writeFileSync(out, sql);
console.log(`${out}: ${Buffer.byteLength(sql)} bytes · Westville 1XI v Kearsney 1XI, ${AT ? `at ${AT}` : "the next whole hour"}${DATE ? ` on ${DATE}` : " today"}, ${OVERS} overs`);
