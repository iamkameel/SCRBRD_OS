#!/usr/bin/env node
/**
 * Is a school ready for a match day? One READ-ONLY SQL file, for the SQL
 * Editor of the demo AND of production (Kameel, 11 Dec 2026: "this should
 * work on both SCRBRD OS and the Demo").
 *
 *   node tools/demo/matchday-check.mjs <out.sql> [--school WES]
 *
 * The file is ONE SELECT: it writes nothing, takes no lock beyond a reader's,
 * and needs no guard against production. Every table or function it reads is
 * looked for first (to_regclass, to_regprocedure), so a database without a
 * migration answers "not ready: db/NN not pasted" instead of an error; the
 * count itself runs through query_to_xml() only once its tables are there.
 *
 * It answers, for the named school, each of the sixteen match-day steps of
 * docs/pilot/MATCH_DAY_REHEARSAL.md as ready or not, with the reason:
 *
 *    1 fixture        a director of sport; fixtures today and this week
 *    2 ground staff   a ground, ground staff, a ground's condition, Fields on
 *    3 pick the side  a coach for every side that has boys
 *    4 captain        a captaincy honour held by a boy with his own sign-in;
 *                     db/192's sheet mark, yes or no
 *    5 players        boys on the roll; boys with their own sign-in
 *    6 parents        links verified; agreed (consent granted); boys covered
 *    7 transport      lift clubs granted and a signed policy; a coordinator;
 *                     a vehicle and a driver
 *    8 pre-match      Officials on; an umpire and a scorer registered
 *    9 live scoring   a scorer; every migration this checkout expects in the
 *                     ledger (services/api/expected-migrations.json)
 *   10 during play    the check book granted (two scorers, two books)
 *   11 spectating     public pages on in the app (db/179); sides published
 *   12 results        a director to confirm; the umpire's confirmation (db/182)
 *   13 past results   finished fixtures
 *   14 stats          Analytics on; fixtures with balls
 *   15 charts         the same reads as stats, and public pages for the
 *                     public manhattan
 *   16 deep links     the notice contract (db/89, db/91); notices with a subject
 *
 * WHAT IT SHOWS: counts and yes or no. Never a name, an address, a date of
 * birth or an id of a person: it is read on production.
 * WHAT IT CANNOT SEE: the service's environment (PUBLIC_PAGES, the dev
 * sign-in). /api/health says those; the spectating row says so.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const argv = process.argv.slice(2);
const out = argv[0];
const si = argv.indexOf("--school");
const SCHOOL = si > 0 ? String(argv[si + 1] ?? "") : "WES";
if (!out || out.startsWith("-") || !/^[A-Z0-9]{2,8}$/.test(SCHOOL)) {
  console.error("usage: node tools/demo/matchday-check.mjs <out.sql> [--school WES]   (the school's code, capitals)");
  process.exit(2);
}
const EXPECTED = JSON.parse(readFileSync(join(ROOT, "services/api/expected-migrations.json"), "utf8"));

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
/** A dollar-quoted literal whose tag cannot occur in the text. */
const dq = (s) => { let t = "c"; while (s.includes(`$${t}$`)) t += "c"; return `$${t}$${s}$${t}$`; };

/**
 * A count read only when its tables and functions exist; NULL when one is
 * missing. `sql` is a SELECT returning one column `n`, with %1$L standing for
 * the school's id (format()).
 */
const dyn = (sql, { rels = [], fns = [] } = {}) => {
  const guards = [...rels.map((r) => `to_regclass(${q(r)}) IS NOT NULL`), ...fns.map((f) => `to_regprocedure(${q(f)}) IS NOT NULL`)];
  return `(CASE WHEN ${guards.length ? guards.join(" AND ") : "true"} THEN
      (xpath('/row/n/text()', query_to_xml(format(${dq(sql)}, s.id), false, true, '')))[1]::text::bigint END)`;
};

// A live assignment of a role at the school (not a one-fixture duty).
const role = (r) => dyn(`SELECT count(DISTINCT ra.person_id) AS n FROM role_assignment ra JOIN app_user u ON u.id = ra.person_id AND u.active
  WHERE ra.school_id = %1$L AND ra.role = ${q(r)} AND ra.active AND ra.fixture_id IS NULL
    AND (ra.valid_from IS NULL OR ra.valid_from <= current_date) AND (ra.valid_until IS NULL OR ra.valid_until > current_date)
    AND (ra.expires_at IS NULL OR ra.expires_at > now())`);
const feature = (k) => dyn(`SELECT coalesce(feature_enabled(${q(k)}, %1$L::uuid, NULL::uuid), false)::int AS n`, { fns: ["feature_enabled(text,uuid,uuid)"] });
const ledger = (name) => dyn(`SELECT count(*) AS n FROM schema_migration WHERE name = ${q(name)}`, { rels: ["schema_migration"] });
const BOY_AT = "p.school_id = %1$L";
const OF_SCHOOL = "(m.school_id = %1$L OR m.away_school_id = %1$L)";
const LIVE_LINK = `s.verification_state = 'verified' AND s.valid_from <= current_date AND (s.valid_until IS NULL OR s.valid_until > current_date)`;

const FACTS = {
  dos: role("directorofsport"), coaches: role("coach"), ground_staff: role("facilities"), officials: role("official"),
  scorers: role("scorer"), coordinators: role("transportcoordinator"), drivers: role("driver"),
  fx_today: dyn(`SELECT count(*) AS n FROM match m WHERE ${OF_SCHOOL} AND m.status IN ('scheduled', 'live')
    AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date = (now() AT TIME ZONE 'Africa/Johannesburg')::date`),
  fx_week: dyn(`SELECT count(*) AS n FROM match m WHERE ${OF_SCHOOL} AND m.status = 'scheduled'
    AND m.starts_at >= now() AND m.starts_at < now() + interval '7 days'`),
  grounds: dyn(`SELECT count(*) AS n FROM ground g WHERE g.school_id = %1$L`),
  conditions: dyn(`SELECT count(*) AS n FROM ground_condition c JOIN ground g ON g.id = c.ground_id WHERE g.school_id = %1$L`, { rels: ["ground_condition"] }),
  sides: dyn(`SELECT count(DISTINCT p.team_code) AS n FROM player p WHERE ${BOY_AT} AND p.team_code IS NOT NULL`),
  sides_coached: dyn(`SELECT count(DISTINCT p.team_code) AS n FROM player p WHERE ${BOY_AT} AND EXISTS (
      SELECT 1 FROM role_assignment ra JOIN app_user u ON u.id = ra.person_id AND u.active
       WHERE ra.school_id = %1$L AND ra.role = 'coach' AND ra.active AND ra.fixture_id IS NULL AND ra.team_code = p.team_code
         AND (ra.valid_until IS NULL OR ra.valid_until > current_date))`),
  captains: dyn(`SELECT count(DISTINCT h.player_id) AS n FROM honour h JOIN player p ON p.id = h.player_id
    WHERE ${BOY_AT} AND h.kind = 'captain' AND h.withdrawn_at IS NULL`, { rels: ["honour"] }),
  captains_signin: dyn(`SELECT count(DISTINCT h.player_id) AS n FROM honour h JOIN player p ON p.id = h.player_id
    JOIN app_user u ON u.player_id = p.id AND u.active
    WHERE ${BOY_AT} AND h.kind = 'captain' AND h.withdrawn_at IS NULL`, { rels: ["honour"] }),
  sheet_mark: dyn(`SELECT count(*) AS n FROM information_schema.columns c WHERE c.table_schema = 'public'
    AND c.table_name = 'match_squad' AND c.column_name IN ('captain', 'is_captain') AND %1$L IS NOT NULL`),
  roll: dyn(`SELECT count(*) AS n FROM player p WHERE ${BOY_AT}`),
  pupils_signin: dyn(`SELECT count(DISTINCT u.player_id) AS n FROM app_user u JOIN player p ON p.id = u.player_id
    JOIN role_assignment ra ON ra.person_id = u.id AND ra.role = 'selfaccess' AND ra.active
    JOIN assignment_subject s ON s.assignment_id = ra.id AND s.player_id = p.id AND s.relationship = 'self' AND ${LIVE_LINK}
    WHERE ${BOY_AT} AND u.active`),
  links: dyn(`SELECT count(*) AS n FROM assignment_subject s JOIN role_assignment ra ON ra.id = s.assignment_id AND ra.role = 'guardian' AND ra.active
    JOIN player p ON p.id = s.player_id WHERE ${BOY_AT} AND ${LIVE_LINK}`),
  links_agreed: dyn(`SELECT count(*) AS n FROM assignment_subject s JOIN role_assignment ra ON ra.id = s.assignment_id AND ra.role = 'guardian' AND ra.active
    JOIN player p ON p.id = s.player_id WHERE ${BOY_AT} AND ${LIVE_LINK} AND s.consent_state = 'granted'`),
  boys_agreed: dyn(`SELECT count(DISTINCT s.player_id) AS n FROM assignment_subject s JOIN role_assignment ra ON ra.id = s.assignment_id AND ra.role = 'guardian' AND ra.active
    JOIN player p ON p.id = s.player_id WHERE ${BOY_AT} AND ${LIVE_LINK} AND s.consent_state = 'granted'`),
  lift_on: feature("lift_club"),
  lift_policy: dyn(`SELECT count(*) AS n FROM lift_policy lp WHERE lp.school_id = %1$L AND lp.withdrawn_at IS NULL`, { rels: ["lift_policy"] }),
  vehicles: dyn(`SELECT count(*) AS n FROM vehicle v WHERE v.school_id = %1$L AND v.active`, { rels: ["vehicle"] }),
  fields_on: feature("fields"), officials_on: feature("officials"), check_book_on: feature("check_book"),
  analytics_on: feature("analytics"), cricket_on: feature("sport_cricket"),
  public_pages: dyn(`SELECT count(*) AS n FROM platform_control WHERE key = 'public_pages' AND value = 'on' AND %1$L IS NOT NULL`, { rels: ["platform_control"] }),
  published: dyn(`SELECT count(*) AS n FROM fixture_publication f WHERE f.school_id = %1$L AND f.published`, { rels: ["fixture_publication"] }),
  complete: dyn(`SELECT count(*) AS n FROM match m WHERE ${OF_SCHOOL} AND m.status = 'complete'`),
  with_balls: dyn(`SELECT count(DISTINCT m.id) AS n FROM match m WHERE ${OF_SCHOOL} AND EXISTS (SELECT 1 FROM ball_event b WHERE b.match_id = m.id)`, { rels: ["ball_event"] }),
  notices: dyn(`SELECT count(*) AS n FROM notification x WHERE x.school_id = %1$L AND x.subject_id IS NOT NULL
    AND x.published_at > now() - interval '30 days'`, { rels: ["notification"] }),
  db182: ledger("182_results_umpire_confirms.sql"), db183: ledger("183_check_book.sql"), db179: ledger("179_public_pages_in_app.sql"),
  db89: ledger("89_notification_contract.sql"), db91: ledger("91_notification_one_stream.sql"), db175: ledger("175_terms_gate.sql"),
  db70: ledger("70_lift_clubs.sql"), db76: ledger("76_lift_day.sql"),
  applied: dyn(`SELECT count(*) AS n FROM unnest(ARRAY[${EXPECTED.map(q).join(",")}]::text[]) e(name)
    WHERE EXISTS (SELECT 1 FROM schema_migration sm WHERE sm.name = e.name) AND %1$L IS NOT NULL`, { rels: ["schema_migration"] }),
};

// "n" with NULL said as "not read" (its table is not here).
const N = (k) => `coalesce(f.${k}::text, 'not read')`;
const yes = (k) => `coalesce(f.${k}, 0) > 0`;
const why = (...parts) => `nullif(concat_ws('; ', ${parts.map(([cond, words]) => `CASE WHEN NOT (${cond}) THEN ${q(words)} END`).join(", ")}), '')`;

const STEPS = [
  [1, "Fixture", [[yes("dos"), "no director of sport to arrange it"]],
    `concat('directors of sport ', ${N("dos")}, ' · fixtures today ', ${N("fx_today")}, ' · next 7 days ', ${N("fx_week")})`],
  [2, "Ground staff", [[yes("grounds"), "the school has no ground"], [yes("ground_staff"), "no ground staff (facilities) sign-in"], [yes("fields_on"), "Fields is switched off"]],
    `concat('grounds ', ${N("grounds")}, ' · ground staff ', ${N("ground_staff")}, ' · conditions on record ', ${N("conditions")}, ' · Fields on ', CASE WHEN ${yes("fields_on")} THEN 'yes' ELSE 'no' END)`],
  [3, "Pick the side", [[yes("sides"), "no side has boys"], ["coalesce(f.sides_coached, 0) >= coalesce(f.sides, 0)", "a side with boys has no coach"]],
    `concat('sides with boys ', ${N("sides")}, ' · sides with a coach ', ${N("sides_coached")}, ' · coaches ', ${N("coaches")})`],
  [4, "Captain", [[yes("captains"), "no boy holds the captaincy honour"], [yes("captains_signin"), "no captain has his own sign-in"]],
    `concat('captaincy honours ', ${N("captains")}, ' · held by a boy who signs in ', ${N("captains_signin")}, ' · sheet captain mark (db/192) ', CASE WHEN ${yes("sheet_mark")} THEN 'yes' ELSE 'no' END)`],
  [5, "Players", [[yes("roll"), "no boys on the roll"], [yes("pupils_signin"), "no boy has his own sign-in"]],
    `concat('boys on the roll ', ${N("roll")}, ' · with their own sign-in ', ${N("pupils_signin")})`],
  [6, "Parents", [[yes("links_agreed"), "no parent's link is verified and agreed"], [yes("db175"), "db/175 (the terms gate) not in the ledger"]],
    `concat('parent links verified ', ${N("links")}, ' · agreed ', ${N("links_agreed")}, ' · boys with an agreed parent ', ${N("boys_agreed")}, ' of ', ${N("roll")})`],
  [7, "Transport", [[yes("db76"), "db/70 or db/76 (lift clubs) not in the ledger"], [yes("lift_on"), "lift clubs not granted to the school"], [yes("lift_policy"), "no signed lift policy"], [yes("coordinators"), "no transport coordinator"]],
    `concat('lift clubs on ', CASE WHEN ${yes("lift_on")} THEN 'yes' ELSE 'no' END, ' · signed policy ', CASE WHEN ${yes("lift_policy")} THEN 'yes' ELSE 'no' END, ' · coordinators ', ${N("coordinators")}, ' · vehicles ', ${N("vehicles")}, ' · drivers ', ${N("drivers")})`],
  [8, "Pre-match", [[yes("officials_on"), "Officials is switched off"], [yes("officials"), "no umpire (official) registered"], [yes("scorers"), "no scorer registered"]],
    `concat('Officials on ', CASE WHEN ${yes("officials_on")} THEN 'yes' ELSE 'no' END, ' · umpires ', ${N("officials")}, ' · scorers ', ${N("scorers")}, ' · ground conditions ', ${N("conditions")})`],
  [9, "Live scoring", [[yes("scorers"), "no scorer registered"], [yes("cricket_on"), "cricket is switched off"], [`coalesce(f.applied, 0) = ${EXPECTED.length}`, "a migration this build expects is not in the ledger"]],
    `concat('scorers ', ${N("scorers")}, ' · migrations in the ledger ', ${N("applied")}, ' of ${EXPECTED.length}')`],
  [10, "During play", [[yes("db183"), "db/183 (the check book) not in the ledger"], [yes("check_book_on"), "the check book is not granted to the school"], [yes("officials"), "no umpire to settle the books"]],
    `concat('check book on ', CASE WHEN ${yes("check_book_on")} THEN 'yes' ELSE 'no' END, ' · scorers at this school ', ${N("scorers")}, ' (the second book may be the visitors'') · umpires ', ${N("officials")})`],
  [11, "Spectating", [[yes("public_pages"), "public pages are off in the app (db/179)"], [yes("dos"), "no director of sport to publish a side"]],
    `concat('public pages on in the app ', CASE WHEN ${yes("public_pages")} THEN 'yes' ELSE 'no' END, ' · sides published ', ${N("published")}, ' · PUBLIC_PAGES on the service: see /api/health')`],
  [12, "Results", [[yes("dos"), "no director of sport to confirm"], [yes("db182"), "db/182 (the umpire confirms) not in the ledger"]],
    `concat('directors of sport ', ${N("dos")}, ' · umpires ', ${N("officials")}, ' · finished fixtures ', ${N("complete")})`],
  [13, "Past results", [[yes("complete"), "no finished fixture yet"]],
    `concat('finished fixtures ', ${N("complete")}, ' · with balls ', ${N("with_balls")})`],
  [14, "Stats", [[yes("analytics_on"), "Analytics is switched off"], [yes("with_balls"), "no fixture has balls yet"]],
    `concat('Analytics on ', CASE WHEN ${yes("analytics_on")} THEN 'yes' ELSE 'no' END, ' · fixtures with balls ', ${N("with_balls")})`],
  [15, "Charts", [[yes("analytics_on"), "Analytics is switched off"], [yes("with_balls"), "no fixture has balls yet"], [yes("public_pages"), "public pages are off (the public manhattan)"]],
    `concat('fixtures with balls ', ${N("with_balls")}, ' · public pages on ', CASE WHEN ${yes("public_pages")} THEN 'yes' ELSE 'no' END)`],
  [16, "Deep links", [[yes("db89"), "db/89 (the notice contract) not in the ledger"], [yes("db91"), "db/91 (one notice stream) not in the ledger"]],
    `concat('notices about something, last 30 days ', ${N("notices")})`],
];

const sql = `-- SCRBRD · is ${SCHOOL} ready for a match day? (tools/demo/matchday-check.mjs --school ${SCHOOL})
-- READ-ONLY: one SELECT. It writes nothing. Paste it on the demo or on production.
-- Counts and yes or no only: no name, address or date of birth of anybody.
-- This build expects ${EXPECTED.length} migrations (services/api/expected-migrations.json, the last ${EXPECTED.at(-1)}).
WITH s AS (
  SELECT sc.id FROM school sc WHERE sc.code = ${q(SCHOOL)} AND sc.archived_at IS NULL
), f AS (
  SELECT
${Object.entries(FACTS).map(([k, v]) => `    ${v} AS ${k}`).join(",\n")}
  FROM s
)
SELECT x.step, x.name AS "match-day step", CASE WHEN x.ready THEN 'ready' ELSE 'NOT READY' END AS ready,
       x.counts, coalesce(x.reason, '') AS "why not"
  FROM f CROSS JOIN LATERAL (VALUES
${STEPS.map(([n, name, conds, counts]) => `    (${n}, ${q(name)}, ${conds.map(([c]) => `(${c})`).join(" AND ")}, ${counts}, ${why(...conds)})`).join(",\n")}
  ) x(step, name, ready, counts, reason)
UNION ALL
SELECT 0, 'School ${SCHOOL}', 'NOT READY', 'no school with that code', 'check --school (its code, capitals)'
 WHERE NOT EXISTS (SELECT 1 FROM s)
ORDER BY 1;
`;

writeFileSync(out, sql);
console.log(`${out}: ${Buffer.byteLength(sql)} bytes · read-only match-day check for ${SCHOOL}, ${STEPS.length} steps`);
