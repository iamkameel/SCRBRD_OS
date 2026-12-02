#!/usr/bin/env node
/**
 * The demo cast, part two: one person for every role the demo copy lacks
 * (Kameel, 2 Dec 2026: "Make up profiles for all and every user roles
 * requires", and "Make sure users are assigned to schools").
 *
 *   node tools/demo-cast-2.mjs <out.sql>
 *
 * Writes one SQL file for the scrbrd-demo SQL Editor, pasted AFTER
 * demo-players-330.sql and demo-cast.sql (tools/demo-cast.mjs). One paste, one
 * transaction. It refuses to run outside the demo, without the first cast, or
 * twice, and ends with a read-only summary. Pupils and guardians are left as
 * they are. Every address is @example.invalid and every name is invented.
 *
 * WHAT IT ADDS
 *
 *   at Westville      a sports admin, a bursar (finance), a sponsorship lead,
 *                     a performance analyst, a strength-and-conditioning coach
 *                     (fitness), a facilities manager, a media officer, a
 *                     spectator, and a scout (accredited by the platform)
 *   at Kearsney       a sports admin
 *   the union         a union selector at the KwaZulu-Natal union (made, as
 *                     the platform, when the demo holds no union for the
 *                     province), who also follows Westville as a spectator
 *   enquiry           the role as the model has it (roles.mjs: a coach's
 *                     granted question about ONE named boy of another side,
 *                     time-boxed): the WES 2XI coach asks about a 1XI boy and
 *                     the 1XI coach says yes, for 14 days
 *   no school yet     an account with no school (SCRBRD-140) that has asked to
 *                     join Westville as a scorer: pending in the office's
 *                     queue, NOT decided
 *   spectator@        the seed's account with no live role is given spectator
 *                     at Westville through the request door (it asks, the
 *                     Westville office says yes)
 *   a result          on a FINISHED Westville v Kearsney fixture (status
 *                     'complete'), the Westville official is the appointed
 *                     umpire, linked to his account (duty_link()), and he
 *                     recorded no ball of it. With no finished fixture this
 *                     step is skipped and the summary says what is needed:
 *                     nothing here fakes a scorebook.
 *
 * NOTHING HERE IS WRITTEN AS THE TABLE OWNER. As in demo-cast.mjs, every
 * write runs as scrbrd_app under the identity of the person whose job it is
 * (app_session_begin(), db/85), through the function or statement the app's
 * own route uses:
 *
 *   principal.wes / .kea   appoints the sports admin; at WES the bursar and
 *                          the sponsorship lead (enrol_person(); the office
 *                          may not appoint either, roles.mjs GRANTABLE_ROLES)
 *   dos.wes                appoints the analyst and the fitness coach, and the
 *                          umpire's duty (the officials route's insert)
 *   registrar.wes          enrols the facilities manager, the media officer
 *                          and the spectator, answers the two requests that
 *                          are granted, and links the umpire's duty
 *   platform@              the scout (no school role may grant `scout`), his
 *                          accreditation, and the union selector (a union has
 *                          no principal here)
 *   owner@                 the union row, only when the demo has none for the
 *                          province (no screen makes one yet; school.manage
 *                          platform-wide is the owner's key's alone)
 *   the people themselves  the scout registers his accreditation; the 2XI
 *                          coach asks (POST /api/access-requests' insert) and
 *                          the 1XI coach decides (access_request_decide());
 *                          the new account signs in as Google's door does
 *                          (auth_identity_sign_in()) and asks to join
 *                          (POST /api/requests' insert); spectator@ and the
 *                          selector ask for spectator the same way
 *
 * The owner only reads: the guards, the people's ids (handed to the writes
 * in a transaction-local setting), and the summary.
 *
 * Kept out of CI on purpose, like demo-cast.mjs. The rehearsal and the API
 * proof are tools/smoke-demo-cast.mjs --cast2, run by hand.
 */
import { writeFileSync } from "node:fs";

const out = process.argv[2];
if (!out || out.startsWith("-")) {
  console.error("usage: node tools/demo-cast-2.mjs <out.sql>");
  process.exit(2);
}

// ── Who and where (the seed, the 330 load and the first cast) ──
const WES = { key: "wes", code: "WES", id: "22222222-2222-2222-2222-222222222222", office: "88888888-0000-0000-0000-00000000000d" };
const KEA = { key: "kea", code: "KEA", id: "33333333-3333-3333-3333-333333333333", office: "88888888-0000-0000-0000-0000000000ea" };
const PLATFORM = "88888888-0000-0000-0000-000000000014";   // platform@example.invalid, platformadmin
const OWNER = "88888888-0000-0000-0000-000000000022";      // owner@example.invalid, superadmin: the only holder of school.manage platform-wide
const SPECTATOR_SEED = "spectator@example.invalid";
const MARK = "Demo cast, part two (tools/demo-cast-2.mjs)";
const PROVINCE = "KwaZulu-Natal";
const UNION = { code: "KZNU-DEMO", name: "KwaZulu-Natal Schools Cricket Union (demo)" };

const email = (...parts) => `${parts.map((p) => p.toLowerCase()).join(".")}@example.invalid`;

// The first cast's people this file acts as (tools/demo-cast.mjs).
const FIRST = {
  principalWes: email("principal", "wes"), principalKea: email("principal", "kea"),
  dosWes: email("dos", "wes"), officialWes: email("official", "wes"),
  coachWes1: email("coach", "wes", "1XI"), coachWes2: email("coach", "wes", "2XI"),
  scorer1Wes: email("scorer1", "wes"), scorer2Wes: email("scorer2", "wes"),
  scorer1Kea: email("scorer1", "kea"), scorer2Kea: email("scorer2", "kea"),
};

/**
 * The new people, each enrolled at a school by whoever may appoint that role
 * there (roles.mjs GRANTABLE_ROLES). `by` is a key of FIRST, "office" or
 * "platform".
 */
const CAST = [
  { email: email("sportsadmin", "wes"), name: "WES Sports Administrator (demo)", role: "sportsadmin", school: WES, by: "principalWes" },
  { email: email("sportsadmin", "kea"), name: "KEA Sports Administrator (demo)", role: "sportsadmin", school: KEA, by: "principalKea" },
  { email: email("finance", "wes"), name: "WES Bursar (demo)", role: "finance", school: WES, by: "principalWes" },
  { email: email("sponsorship", "wes"), name: "WES Sponsorship Lead (demo)", role: "sponsorship", school: WES, by: "principalWes" },
  { email: email("analyst", "wes"), name: "WES Performance Analyst (demo)", role: "analyst", school: WES, by: "dosWes" },
  { email: email("fitness", "wes"), name: "WES Strength and Conditioning Coach (demo)", role: "fitness", school: WES, by: "dosWes" },
  { email: email("facilities", "wes"), name: "WES Grounds and Facilities Manager (demo)", role: "facilities", school: WES, by: "office" },
  { email: email("media", "wes"), name: "WES Media Officer (demo)", role: "media", school: WES, by: "office" },
  { email: email("spectator", "wes"), name: "WES Supporter (demo)", role: "spectator", school: WES, by: "office" },
  { email: email("scout", "wes"), name: "WES Visiting Scout (demo)", role: "scout", school: WES, by: "platform" },
];
const SELECTOR = { email: email("selector", "kzn"), name: "KZN Union Selector (demo)" };
const JOINER = { email: email("join", "wes"), name: "WES Volunteer Scorer, asking to join (demo)", role: "scorer",
                 uid: "demo-cast-2-join-wes", note: "I score for the 2nd XI on Saturdays. (demo)" };
const SCOUT_ORG = "Demo Provincial Talent Programme (invented)";
// The enquiry: the 2XI coach asks about the 1XI boy with this squad number.
const ENQUIRY_SQUAD = 12;

// ── SQL helpers ──
const q = (v) => (v == null ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);
const id = (e) => `(ids->>${q(e)})::uuid`;
const actAs = (who) => `  PERFORM app_session_begin(${who}, 'demo-cast-2', NULL, NULL);`;
const byExpr = (c) => (c.by === "platform" ? `${q(PLATFORM)}::uuid` : c.by === "office" ? `${q(c.school.office)}::uuid` : id(FIRST[c.by]));

const enrolSql = (c) => `${actAs(byExpr(c))}
  SELECT * INTO r FROM enrol_person(${q(c.email)}, ${q(c.name)}, ${q(c.role)}, ${c.schoolExpr ?? `${q(c.school.id)}::uuid`}, NULL, NULL, ${q(MARK)});
  IF NOT coalesce(r.ok, false) THEN
    RAISE EXCEPTION 'Could not enrol % as %: %. Nothing was changed.', ${q(c.email)}, ${q(c.role)}, r.reason;
  END IF;
  ids := ids || jsonb_build_object(${q(c.email)}, r.user_id);`;

// A person asks for a role at a school (POST /api/requests' insert, as
// himself), and the school's office says yes (decide_role_request(), as
// POST /api/requests/:id/decide calls it).
const askAndGrantSql = (whoExpr, label, role, school) => `${actAs(whoExpr)}
  INSERT INTO role_request (person_id, role, school_id, team_code, player_id, note)
  VALUES (app_user_id(), ${q(role)}, ${q(school.id)}, NULL, NULL, ${q(MARK)})
  RETURNING id INTO rq;
  IF rq IS NULL THEN RAISE EXCEPTION '% could not ask for % at ${school.code}. Nothing was changed.', ${q(label)}, ${q(role)}; END IF;
${actAs(`${q(school.office)}::uuid`)}
  SELECT * INTO l FROM decide_role_request(rq, true, ${q(MARK)}, NULL, NULL);
  IF NOT coalesce(l.ok, false) THEN
    RAISE EXCEPTION 'The ${school.code} office could not grant % to %: %. Nothing was changed.', ${q(role)}, ${q(label)}, l.reason;
  END IF;`;

const ALL_EMAILS = [...CAST.map((c) => c.email), SELECTOR.email, JOINER.email];

const sql = `-- SCRBRD demo copy · the demo cast, part two: every role the demo lacked.
-- Generated by tools/demo-cast-2.mjs. FOR THE scrbrd-demo PROJECT ONLY.
-- Paste AFTER demo-players-330.sql and demo-cast.sql. Every address is @example.invalid and every name is invented.
-- One transaction. Refuses to run outside the demo, without the first cast, or twice.
-- Every write runs as scrbrd_app under the person whose job it is, through the app's own path.
BEGIN;

-- ── The guards, and the people this file acts as, read as the owner ──
DO $demo_only$
DECLARE
  ids jsonb := '{}';
  e   text;
  v   uuid;
  fin uuid;
  why text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_user WHERE email = 'scorer@example.invalid')
     OR NOT EXISTS (SELECT 1 FROM app_user WHERE id = ${q(WES.office)} AND email = 'registrar.wes@example.invalid' AND active)
     OR NOT EXISTS (SELECT 1 FROM app_user WHERE id = ${q(PLATFORM)} AND email = 'platform@example.invalid' AND active) THEN
    RAISE EXCEPTION 'This is not the demo database (the seeded demo accounts are missing). Nothing was changed.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app_user WHERE id = ${q(OWNER)} AND email = 'owner@example.invalid' AND active) THEN
    RAISE EXCEPTION 'The owner''s key (owner@example.invalid) is not here, so this is not the demo database. Nothing was changed.';
  END IF;
  -- The demo holds no real person: one account outside example.invalid means
  -- this is not the demo (Kameel, 7 Oct).
  IF EXISTS (SELECT 1 FROM app_user WHERE email NOT LIKE '%@example.invalid') THEN
    RAISE EXCEPTION 'This database holds a real person''s account, so it is not the demo copy. Nothing was changed.';
  END IF;
  IF (SELECT count(*) FROM player WHERE id::text LIKE 'de300000-0000-4000-8000-%') <> 330
     OR NOT EXISTS (SELECT 1 FROM app_user WHERE id = ${q(KEA.office)} AND email = 'office.kea@example.invalid' AND active) THEN
    RAISE EXCEPTION 'The 330 demo players are not loaded here. Paste demo-players-330.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM app_user WHERE email IN (${ALL_EMAILS.map(q).join(", ")})) THEN
    RAISE EXCEPTION 'The second demo cast is already loaded here. Nothing was changed.';
  END IF;
  IF to_regprocedure('app_session_begin(uuid,text,uuid,integer,uuid)') IS NULL
     OR to_regprocedure('auth_identity_sign_in(text,text,text,text)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM role_capability WHERE role = 'unionselector')
     OR NOT EXISTS (SELECT 1 FROM role_capability WHERE role = 'fitness') THEN
    RAISE EXCEPTION 'This database is behind main (db/81, db/85, db/124 or the fitness role is missing). Paste the paste kit first. Nothing was changed.';
  END IF;

  -- The first cast (tools/demo-cast.mjs): each person this file acts as, live.
  FOREACH e IN ARRAY ARRAY[${Object.values(FIRST).map(q).join(", ")}] LOOP
    SELECT u.id INTO v FROM app_user u WHERE u.email = e AND u.active;
    IF v IS NULL THEN
      RAISE EXCEPTION 'The first demo cast is not here (% is missing). Paste demo-cast.sql first. Nothing was changed.', e;
    END IF;
    ids := ids || jsonb_build_object(e, v);
  END LOOP;
  SELECT u.id INTO v FROM app_user u WHERE lower(u.email) = ${q(SPECTATOR_SEED)} AND u.active;
  ids := ids || jsonb_build_object(${q(SPECTATOR_SEED)}, v);   -- NULL when it is not there or not active

  -- The province's union, when there is one.
  SELECT s.id INTO v FROM school s WHERE s.kind = 'union' AND s.archived_at IS NULL
     AND lower(btrim(s.province)) = lower(${q(PROVINCE)});
  ids := ids || jsonb_build_object('union', v);

  -- The finished Westville v Kearsney fixture for the result demo: one the
  -- Westville official did not score (no ball of it is his, and no scorer
  -- duty), his own umpire's duty first, then the latest.
  SELECT m.id INTO fin FROM match m
   WHERE m.school_id = ${q(WES.id)} AND m.away_school_id = ${q(KEA.id)} AND m.status = 'complete'
     AND NOT EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id AND b.scorer_user_id = ${id(FIRST.officialWes)})
     AND NOT EXISTS (SELECT 1 FROM match_official mo WHERE mo.match_id = m.id AND NOT mo.withdrawn
                        AND mo.duty = 'scorer' AND mo.person_id = ${id(FIRST.officialWes)})
   ORDER BY EXISTS (SELECT 1 FROM match_official mo WHERE mo.match_id = m.id AND NOT mo.withdrawn
                       AND mo.duty = 'umpire' AND mo.person_id = ${id(FIRST.officialWes)}) DESC,
            m.starts_at DESC
   LIMIT 1;
  ids := ids || jsonb_build_object('finished', fin);
  -- His umpire's duty on it, when the first cast or the office already made one.
  SELECT mo.id INTO v FROM match_official mo
   WHERE mo.match_id = fin AND mo.duty = 'umpire' AND NOT mo.withdrawn AND mo.person_id = ${id(FIRST.officialWes)};
  ids := ids || jsonb_build_object('umpire_duty', v);
  IF fin IS NULL THEN
    RAISE NOTICE 'No finished Westville v Kearsney fixture that official.wes did not score: the umpire step is skipped. Score one to the end on the pad first (see the summary).';
  END IF;

  -- The 1XI boy the 2XI coach will ask about (by squad number, never by name).
  SELECT p.id INTO v FROM player p
   WHERE p.school_id = ${q(WES.id)} AND p.team_code = '1XI' AND p.squad_no = ${ENQUIRY_SQUAD}
     AND p.id::text LIKE 'de300000-0000-4000-8000-%';
  IF v IS NULL THEN RAISE EXCEPTION 'No WES 1XI boy with squad number ${ENQUIRY_SQUAD} among the 330. Nothing was changed.'; END IF;
  ids := ids || jsonb_build_object('enquiry_boy', v);

  PERFORM set_config('demo_cast_2.ids', ids::text, true);
END $demo_only$;

-- The SQL Editor connects as the table owner, which row-level security does
-- not apply to. The writes below drop to scrbrd_app, the API's own role, so
-- they meet every policy the app meets (as demo-cast.sql and db/99 do).
DO $grant$
BEGIN
  EXECUTE format('GRANT scrbrd_app TO %I WITH SET TRUE', current_user);
EXCEPTION
  WHEN duplicate_object OR invalid_grant_operation THEN NULL;
  WHEN syntax_error THEN EXECUTE format('GRANT scrbrd_app TO %I', current_user);  -- before Postgres 16
END $grant$;

SET LOCAL ROLE scrbrd_app;

DO $cast2$
DECLARE
  ids   jsonb := current_setting('demo_cast_2.ids')::jsonb;
  r     record;   -- enrol_person()'s answer
  l     record;   -- every other door's (ok, reason, …)
  rq    uuid;
  ar    uuid;
  d     uuid;
  un    uuid;
  fin   uuid;
BEGIN
  -- ── 1 · The school staff, each appointed by whoever may appoint that role ──
${CAST.map(enrolSql).join("\n\n")}

  -- ── 2 · The scout's accreditation: he registers it, the platform checks it ──
${actAs(id(email("scout", "wes")))}
  SELECT * INTO l FROM scout_accreditation_register(${q(SCOUT_ORG)}, 'provincial_coach');
  IF NOT coalesce(l.ok, false) THEN RAISE EXCEPTION 'The scout could not register his accreditation: %. Nothing was changed.', l.reason; END IF;
${actAs(`${q(PLATFORM)}::uuid`)}
  SELECT * INTO l FROM scout_accreditation_decide(${id(email("scout", "wes"))}, true, ${q(MARK)});
  IF NOT coalesce(l.ok, false) THEN RAISE EXCEPTION 'The platform could not verify the scout: %. Nothing was changed.', l.reason; END IF;

  -- ── 3 · The union: the province's, made by the owner's key when there is none ──
  -- A new institution is SCRBRD's own act: school.manage platform-wide is the
  -- owner's key's alone (platformadmin does not hold it), and no screen adds
  -- a union yet, so this is the school table's own insert under its policy.
  un := (ids->>'union')::uuid;
  IF un IS NULL THEN
${actAs(`${q(OWNER)}::uuid`)}
    INSERT INTO school (code, name, kind, province)
    VALUES (${q(UNION.code)}, ${q(UNION.name)}, 'union', ${q(PROVINCE)})
    RETURNING id INTO un;
    IF un IS NULL THEN RAISE EXCEPTION 'The platform could not add the union. Nothing was changed.'; END IF;
  END IF;
  ids := ids || jsonb_build_object('union', un);

  -- The union's selector, appointed by the platform (the union has no
  -- principal here; db/124 lets either appoint), at the union and no team.
${enrolSql({ ...SELECTOR, role: "unionselector", by: "platform", schoolExpr: "un" })}

  -- ...and a plain link to Westville: he asks to follow it as a spectator,
  -- and the Westville office says yes. Spectator reads fixtures, news and
  -- competitions there, and nothing of any boy (roles.mjs).
${askAndGrantSql(id(SELECTOR.email), SELECTOR.email, "spectator", WES)}

  -- ── 4 · The seed's spectator@, holding no live role: spectator at Westville ──
  IF (ids->>${q(SPECTATOR_SEED)}) IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM role_assignment a WHERE a.person_id = (ids->>${q(SPECTATOR_SEED)})::uuid
                        AND a.active AND a.role = 'spectator' AND a.school_id = ${q(WES.id)}) THEN
${askAndGrantSql(id(SPECTATOR_SEED), SPECTATOR_SEED, "spectator", WES).replace(/^/gm, "  ")}
  END IF;

  -- ── 5 · The enquiry role, as the model has it: one named boy, 14 days ──
  -- The WES 2XI coach asks about a 1XI boy for Saturday (the access-request
  -- route's insert), and the 1XI coach, whose boy he is, says yes.
${actAs(id(FIRST.coachWes2))}
  INSERT INTO access_request (player_id, school_id, for_team, requested_by, reason, note)
  VALUES ((ids->>'enquiry_boy')::uuid, ${q(WES.id)}, '2XI', app_user_id(), 'fill_in', 'Can he fill in for the 2nd XI on Saturday? (demo)')
  RETURNING id INTO ar;
  IF ar IS NULL THEN RAISE EXCEPTION 'The 2XI coach could not ask about the 1XI boy. Nothing was changed.'; END IF;
${actAs(id(FIRST.coachWes1))}
  SELECT * INTO l FROM access_request_decide(ar, true, 'Yes, for Saturday. (demo)', 14);
  IF NOT coalesce(l.ok, false) THEN RAISE EXCEPTION 'The 1XI coach could not grant the enquiry: %. Nothing was changed.', l.reason; END IF;

  -- ── 6 · An account with no school, asking to join Westville (SCRBRD-140) ──
  -- Google's door makes the account (asked with no identity, as the API
  -- does once it has checked Google's token), then he asks, as himself, to
  -- score at Westville. Left pending: it waits in the office's queue.
${actAs("NULL")}
  SELECT * INTO l FROM auth_identity_sign_in('google.com', ${q(JOINER.uid)}, ${q(JOINER.email)}, ${q(JOINER.name)});
  IF l.outcome IS DISTINCT FROM 'new_account' THEN
    RAISE EXCEPTION 'The joiner''s account was not made (%). Nothing was changed.', l.outcome;
  END IF;
  ids := ids || jsonb_build_object(${q(JOINER.email)}, l.user_id);
${actAs(id(JOINER.email))}
  INSERT INTO role_request (person_id, role, school_id, team_code, player_id, note)
  VALUES (app_user_id(), ${q(JOINER.role)}, ${q(WES.id)}, NULL, NULL, ${q(JOINER.note)})
  RETURNING id INTO rq;
  IF rq IS NULL THEN RAISE EXCEPTION 'The joiner could not ask to join Westville. Nothing was changed.'; END IF;

  -- ── 7 · The result demo: the Westville official, umpire on a finished fixture ──
  fin := (ids->>'finished')::uuid;
  IF fin IS NOT NULL THEN
    d := (ids->>'umpire_duty')::uuid;   -- his duty on it already, read by the owner above
    IF d IS NULL THEN
      -- The director of sport appoints him, as the officials route inserts it.
${actAs(id(FIRST.dosWes)).replace(/^/gm, "  ")}
      INSERT INTO match_official (match_id, school_id, duty, person_name, person_id, official_id, panel, appointed_by, appointed_at)
      VALUES (fin, match_school(fin), 'umpire', 'WES Umpire (demo)', ${id(FIRST.officialWes)}, NULL, NULL, app_user_id(), now())
      RETURNING id INTO d;
      IF d IS NULL THEN RAISE EXCEPTION 'The director of sport could not appoint the umpire. Nothing was changed.'; END IF;
    END IF;
    -- The office links the duty to his account (fixture-scoped authority).
${actAs(`${q(WES.office)}::uuid`).replace(/^/gm, "  ")}
    SELECT * INTO l FROM duty_link(d);
    IF NOT coalesce(l.ok, false) AND l.reason IS DISTINCT FROM 'already_linked' THEN
      RAISE EXCEPTION 'The office could not link the umpire''s duty: %. Nothing was changed.', l.reason;
    END IF;
  END IF;

  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.device_id', '', true);
END $cast2$;

RESET ROLE;

-- ── The check, as the owner: everything above is there, or nothing is ──
DO $check$
DECLARE
  ids jsonb := current_setting('demo_cast_2.ids')::jsonb;
  a int; sel int; selw int; spec int; enq int; joinq int; nosch int; acc int; ump int;
BEGIN
  SELECT count(*) INTO a FROM app_user u
    JOIN role_assignment ra ON ra.person_id = u.id AND ra.active AND ra.fixture_id IS NULL
    JOIN school s ON s.id = ra.school_id AND s.kind = 'school'
   WHERE u.email IN (${CAST.map((c) => q(c.email)).join(", ")}) AND ra.role = u.role;
  SELECT count(*) INTO sel FROM app_user u
    JOIN role_assignment ra ON ra.person_id = u.id AND ra.active AND ra.role = 'unionselector' AND ra.team_code IS NULL
    JOIN school s ON s.id = ra.school_id AND s.kind = 'union'
   WHERE u.email = ${q(SELECTOR.email)};
  SELECT count(*) INTO selw FROM app_user u
    JOIN role_assignment ra ON ra.person_id = u.id AND ra.active AND ra.role = 'spectator' AND ra.school_id = ${q(WES.id)}
   WHERE u.email = ${q(SELECTOR.email)};
  SELECT count(*) INTO spec FROM app_user u
    JOIN role_assignment ra ON ra.person_id = u.id AND ra.active AND ra.role = 'spectator' AND ra.school_id = ${q(WES.id)}
   WHERE lower(u.email) = ${q(SPECTATOR_SEED)};
  SELECT count(*) INTO enq FROM role_assignment ra JOIN assignment_subject s ON s.assignment_id = ra.id
   WHERE ra.role = 'enquiry' AND ra.active AND ra.school_id = ${q(WES.id)}
     AND ra.person_id = (SELECT id FROM app_user WHERE email = ${q(FIRST.coachWes2)})
     AND s.player_id = (ids->>'enquiry_boy')::uuid AND s.verification_state = 'verified';
  SELECT count(*) INTO joinq FROM role_request rr JOIN app_user u ON u.id = rr.person_id
   WHERE u.email = ${q(JOINER.email)} AND rr.state = 'pending' AND rr.school_id = ${q(WES.id)} AND rr.role = ${q(JOINER.role)};
  SELECT count(*) INTO nosch FROM app_user u
   WHERE u.email = ${q(JOINER.email)} AND u.school_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM role_assignment ra WHERE ra.person_id = u.id);
  SELECT count(*) INTO acc FROM scout_accreditation sa JOIN app_user u ON u.id = sa.person_id
   WHERE u.email = ${q(email("scout", "wes"))} AND sa.verification_status = 'verified';
  SELECT count(*) INTO ump FROM match_official mo JOIN role_assignment ra ON ra.id = mo.assignment_id AND ra.active
   WHERE mo.match_id = (ids->>'finished')::uuid AND mo.duty = 'umpire' AND NOT mo.withdrawn
     AND mo.person_id = (SELECT id FROM app_user WHERE email = ${q(FIRST.officialWes)})
     AND ra.fixture_id = mo.match_id AND ra.role = 'official';
  IF a <> ${CAST.length} OR sel <> 1 OR selw <> 1 OR enq <> 1 OR joinq <> 1 OR nosch <> 1 OR acc <> 1
     OR ((ids->>${q(SPECTATOR_SEED)}) IS NOT NULL AND spec <> 1)
     OR ((ids->>'finished') IS NOT NULL AND ump <> 1) THEN
    RAISE EXCEPTION 'The second cast is incomplete (% of ${CAST.length} staff, % selector, % selector at WES, % spectator@ at WES, % enquiry, % join request, % no-school account, % scout verified, % umpire). Rolled back.',
      a, sel, selw, spec, enq, joinq, nosch, acc, ump;
  END IF;
END $check$;
COMMIT;

-- ── Read-only summary ──
-- 1. The new people, by school and role. Sign in with the email, the code left blank.
SELECT coalesce(s.code, '(no school)') AS school, s.kind, coalesce(ra.role, '(none: a request waits)') AS role,
       u.email, u.name
  FROM app_user u
  LEFT JOIN role_assignment ra ON ra.person_id = u.id AND ra.active AND ra.fixture_id IS NULL
  LEFT JOIN school s ON s.id = ra.school_id
 WHERE u.email IN (${[...ALL_EMAILS, SPECTATOR_SEED].map(q).join(", ")})
 ORDER BY s.kind NULLS LAST, s.code, ra.role, u.email;

-- 2. The requests: the joiner's waits in the Westville office's queue.
SELECT u.email, rr.role, sc.code AS school, rr.state, to_char(rr.requested_at AT TIME ZONE 'Africa/Johannesburg', 'DD Mon HH24:MI') AS asked
  FROM role_request rr JOIN app_user u ON u.id = rr.person_id JOIN school sc ON sc.id = rr.school_id
 WHERE u.email IN (${[JOINER.email, SELECTOR.email, SPECTATOR_SEED].map(q).join(", ")})
 ORDER BY rr.state DESC, u.email;

-- 3. The enquiry: who asked about which squad number, and until when.
SELECT asker.email AS asked_by, p.team_code || ' #' || p.squad_no AS about, ar.state, decider.email AS decided_by,
       to_char(ar.expires_at AT TIME ZONE 'Africa/Johannesburg', 'DD Mon YYYY') AS until
  FROM access_request ar JOIN app_user asker ON asker.id = ar.requested_by
  JOIN player p ON p.id = ar.player_id LEFT JOIN app_user decider ON decider.id = ar.decided_by
 WHERE asker.email = ${q(FIRST.coachWes2)};

-- 4. The result demo: the finished Westville v Kearsney fixtures, the umpire, and who scored.
--    No row with umpire = official.wes means none is finished: score one to the end on the pad
--    (two scorers below), then paste nothing more: the umpire is appointed on the Match page by dos.wes.
SELECT to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'Dy DD Mon HH24:MI') AS starts_sast,
       'WES ' || m.team_code || ' v KEA ' || m.away_team_code AS fixture, m.status,
       (SELECT string_agg(mo.duty || ': ' || u.email || CASE WHEN mo.assignment_id IS NULL THEN ' (not linked)' ELSE '' END, ', ' ORDER BY mo.duty)
          FROM match_official mo JOIN app_user u ON u.id = mo.person_id WHERE mo.match_id = m.id AND NOT mo.withdrawn) AS duties,
       (SELECT string_agg(DISTINCT u.email, ', ') FROM ball_event b JOIN app_user u ON u.id = b.scorer_user_id WHERE b.match_id = m.id) AS scored_by
  FROM match m
 WHERE m.school_id = ${q(WES.id)} AND m.away_school_id = ${q(KEA.id)} AND m.status = 'complete'
 ORDER BY m.starts_at DESC;

-- 5. The two-scorer demo: each school's scorer accounts.
SELECT s.code AS school, u.email, u.name
  FROM app_user u JOIN role_assignment ra ON ra.person_id = u.id AND ra.active AND ra.role = 'scorer' AND ra.fixture_id IS NULL
  JOIN school s ON s.id = ra.school_id
 WHERE s.id IN (${q(WES.id)}, ${q(KEA.id)}) AND u.active
 ORDER BY s.code, u.email;

-- 6. Every account with no live role at a school (Kameel, 2 Dec: "Make sure users are assigned to schools").
--    Expected: owner@, platform@ and league@ (platform- or competition-wide by design), and
--    ${JOINER.email} (no school yet: its request to join Westville waits).
SELECT u.email, u.active,
       coalesce((SELECT string_agg(ra.role || CASE WHEN ra.school_id IS NULL THEN ' (platform-wide)' ELSE ' at ' || s.code END, ', ')
                   FROM role_assignment ra LEFT JOIN school s ON s.id = ra.school_id
                  WHERE ra.person_id = u.id AND ra.active), '(no role)') AS holds
  FROM app_user u
 WHERE NOT EXISTS (SELECT 1 FROM role_assignment ra JOIN school s ON s.id = ra.school_id AND s.kind = 'school'
                    WHERE ra.person_id = u.id AND ra.active
                      AND (ra.valid_until IS NULL OR ra.valid_until >= current_date))
 ORDER BY u.email;
`;

writeFileSync(out, sql);
console.log(`${out}: ${Buffer.byteLength(sql)} bytes, ${CAST.length} school staff, a union selector, an enquiry, a joiner`);
