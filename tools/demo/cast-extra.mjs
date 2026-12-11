#!/usr/bin/env node
/**
 * The five sign-ins the demo cast (tools/demo-cast.mjs) does not make, at
 * Westville and Kearsney, for the match-day rehearsal
 * (docs/pilot/MATCH_DAY_REHEARSAL.md):
 *
 *   ground staff    groundstaff.wes@ / .kea@   role facilities  (made by the office)
 *   sports admin    sportsadmin.wes@ / .kea@   role sportsadmin (made by the principal)
 *   fitness         fitness.wes@ / .kea@       role fitness     (made by the director of sport)
 *   media           media.wes@ / .kea@         role media       (made by the office)
 *   analyst         analyst.wes@ / .kea@       role analyst     (made by the office)
 *
 * Every address @example.invalid, every name "WES Ground Staff (demo)".
 * IDEMPOTENT: a person already there is left as he is, so it can ride inside
 * every day's match-day file (tools/demo/matchday.mjs includes it) and be
 * pasted on its own too:
 *
 *   node tools/demo/cast-extra.mjs <out.sql>
 *
 * The same road as the cast: scrbrd_app, under the appointer's identity,
 * through enrol_person() (POST /api/users), so every refusal the app meets is
 * met here. Who appoints whom is roles.mjs's GRANTABLE_ROLES.
 */
import { writeFileSync } from "node:fs";

export const SCHOOLS = [
  { key: "wes", code: "WES", id: "22222222-2222-2222-2222-222222222222", office: "88888888-0000-0000-0000-00000000000d" },
  { key: "kea", code: "KEA", id: "33333333-3333-3333-3333-333333333333", office: "88888888-0000-0000-0000-0000000000ea" },
];
// The 12 active cast accounts matchday.mjs's guard requires (its PEOPLE, less groundstaff.wes, which is made here).
const CAST_NEEDED = ["dos.wes", "dos.kea", "principal.wes", "coach.wes.1xi", "coach.kea.1xi", "manager.wes.1xi", "manager.kea.1xi",
  "scorer1.wes", "scorer1.kea", "official.wes", "transport.wes", "driver.wes"];
export const MARK = "Demo cast for the match-day rehearsal (docs/pilot/MATCH_DAY_REHEARSAL.md)";

const JOBS = [
  { local: "groundstaff", role: "facilities", title: "Ground Staff", by: "office" },
  { local: "sportsadmin", role: "sportsadmin", title: "Sports Admin", by: "principal" },
  { local: "fitness", role: "fitness", title: "Fitness Coach", by: "dos" },
  { local: "media", role: "media", title: "Media Officer", by: "office" },
  { local: "analyst", role: "analyst", title: "Analyst", by: "office" },
];

/** Each extra person: email, name, role, school, who appoints. */
export const EXTRA = SCHOOLS.flatMap((s) => JOBS.map((j) => ({
  email: `${j.local}.${s.key}@example.invalid`, name: `${s.code} ${j.title} (demo)`, role: j.role, school: s, by: j.by,
})));

const q = (v) => (v == null ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);
const appointer = (e) => (e.by === "office"
  ? `${q(e.school.office)}::uuid`
  : `(SELECT id FROM app_user WHERE email = ${q(`${e.by === "dos" ? "dos" : "principal"}.${e.school.key}@example.invalid`)})`);

/**
 * Run as the OWNER before the role drops: which of the extra addresses are not
 * on the books yet, kept in a transaction-local setting. Asked as the owner
 * because scrbrd_app with no identity reads no app_user row at all, and would
 * think everybody missing.
 */
export function castExtraMissing() {
  return `SELECT set_config('demo.extra_missing', coalesce(string_agg(x.e, ','), ''), true)
  FROM unnest(ARRAY[${EXTRA.map((e) => q(e.email)).join(", ")}]) x(e)
 WHERE NOT EXISTS (SELECT 1 FROM app_user u WHERE u.email = x.e);`;
}

/**
 * The body of one plpgsql block (declares r record). Runs as scrbrd_app,
 * after castExtraMissing(). Each person: skipped when his address was on the
 * books, else enrolled by his appointer; a refusal stops the whole paste.
 */
export function castExtraBody() {
  return EXTRA.map((e) => `  IF ${q(e.email)} = ANY (string_to_array(current_setting('demo.extra_missing', true), ',')) THEN
    PERFORM app_session_begin(${appointer(e)}, 'demo-cast-extra', NULL, NULL);
    SELECT * INTO r FROM enrol_person(${q(e.email)}, ${q(e.name)}, ${q(e.role)}, ${q(e.school.id)}::uuid, NULL, NULL, ${q(MARK)});
    IF NOT coalesce(r.ok, false) THEN
      RAISE EXCEPTION 'Could not enrol % as %: %. Nothing was changed.', ${q(e.email)}, ${q(e.role)}, r.reason;
    END IF;
  END IF;`).join("\n");
}

/** A check, as the owner, that every extra person holds his role. */
export function castExtraCheck() {
  return `  SELECT count(*) INTO n FROM app_user u
    JOIN role_assignment ra ON ra.person_id = u.id AND ra.active AND ra.fixture_id IS NULL AND ra.role = u.role
   WHERE u.email IN (${EXTRA.map((e) => q(e.email)).join(", ")});
  IF n <> ${EXTRA.length} THEN
    RAISE EXCEPTION 'The extra sign-ins are incomplete (% of ${EXTRA.length}). Rolled back.', n;
  END IF;`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2];
  if (!out || out.startsWith("-")) { console.error("usage: node tools/demo/cast-extra.mjs <out.sql>"); process.exit(2); }
  const sql = `-- SCRBRD demo copy · the five extra sign-ins (tools/demo/cast-extra.mjs). FOR THE scrbrd-demo PROJECT ONLY.
-- Idempotent. Every address @example.invalid. Refuses without the demo cast, or on a database holding a real person.
BEGIN;
DO $demo_only$
BEGIN
  IF EXISTS (SELECT 1 FROM app_user WHERE email NOT LIKE '%@example.invalid') THEN
    RAISE EXCEPTION 'This database holds a real person''s account, so it is not the demo copy. Nothing was changed.';
  END IF;
  IF (SELECT count(*) FROM player WHERE id::text LIKE 'de300000-0000-4000-8000-%') <> 330 THEN
    RAISE EXCEPTION 'The 330 demo players are not here (demo-players-330.sql). This is not the demo copy, or it is not loaded. Nothing was changed.';
  END IF;
  IF (SELECT count(*) FROM app_user WHERE email IN (${CAST_NEEDED.map((l) => `'${l}@example.invalid'`).join(", ")}) AND active) <> ${CAST_NEEDED.length} THEN
    RAISE EXCEPTION 'The demo cast is not here (tools/demo-cast.mjs: the directors, the 1XI coaches and managers, the scorers, the umpire, transport). Paste it first. Nothing was changed.';
  END IF;
END $demo_only$;
DO $grant$
BEGIN
  EXECUTE format('GRANT scrbrd_app TO %I WITH SET TRUE', current_user);
EXCEPTION
  WHEN duplicate_object OR invalid_grant_operation THEN NULL;
  WHEN syntax_error THEN EXECUTE format('GRANT scrbrd_app TO %I', current_user);
END $grant$;
${castExtraMissing()}
SET LOCAL ROLE scrbrd_app;
DO $extra$
DECLARE r record;
BEGIN
${castExtraBody()}
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.device_id', '', true);
END $extra$;
RESET ROLE;
DO $check$
DECLARE n int;
BEGIN
${castExtraCheck()}
END $check$;
COMMIT;
SELECT s.code AS school, u.role, u.email FROM app_user u JOIN school s ON s.id = u.school_id
 WHERE u.email IN (${EXTRA.map((e) => q(e.email)).join(", ")}) ORDER BY s.code, u.role;
`;
  writeFileSync(out, sql);
  console.log(`${out}: ${EXTRA.length} extra sign-ins (idempotent)`);
}
