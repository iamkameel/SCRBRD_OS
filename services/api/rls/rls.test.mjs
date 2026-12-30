/**
 * Proves the generated SQL is a faithful projection of the policy model, so
 * the client and the database cannot drift.
 *
 * The model's own correctness is packages/policy/test/authorize.test.mjs.
 * Postgres actually enforcing it is db/99_rls_verify.sql, run against a live
 * database. This file sits between them: it checks that what the generator
 * emits says the same thing the JS says.
 */
import { ROLES, ROLE_CAPABILITIES, roleGrants, SCORING_ROLES, SECOND_STEP_EXEMPT, SUBJECT_SCOPED_ROLES } from "@scrbrd/policy/roles";
import { TABLES, referencedCapabilities, isCapabilityExpression, maskedColumns } from "@scrbrd/policy/tables";
import { ALL_CAPABILITIES, LEVEL, SECOND_STEP, SECOND_STEP_ACTS, SENSITIVE, isCapability } from "@scrbrd/policy/capabilities";
import { TEAM_SCOPED_ROLES } from "@scrbrd/policy/roles";
import { main, authz, policies, timeBox, suspension, matchAnchors, REANCHORED_IN_39, REANCHOR_FILE, SIDED_SINCE_39, sidedPolicies, WITHDRAWN_SINCE_01, ADDED_SINCE_01, GRANTED_SINCE_01, SECOND_STEP_SINCE_01, afterSecondStep, secondStepFlags, secondStepExempt, secondStepActs, secondStepList, ROLES_ADDED_SINCE_01, TEAM_SCOPED_SINCE_01, MASKED_SINCE_09, TABLES_ADDED_SINCE_09, NARROWED_SINCE, GENERATED_BEGIN, GENERATED_END, tablesAddedIn, spliceTablesAdded, maskPairs, decisionFunction, decisionsNow, bodyOf } from "./generate-rls.mjs";
import { GRANTABLE_ROLES } from "@scrbrd/policy/roles";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c */
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const SQL = main();

// ── A. The decision function ─────────────────────────────
group("A. app_can — the decision, in SQL");
ok("app_can is generated",              /CREATE OR REPLACE FUNCTION app_can\(/.test(SQL));
ok("it is SECURITY DEFINER",            /\$\$ LANGUAGE sql STABLE SECURITY DEFINER;/.test(SQL));
ok("it is STABLE (once per statement)", /LANGUAGE sql STABLE/.test(SQL));
ok("it reads assignments, not the session role",
   /FROM role_assignment a/.test(SQL) && !/current_setting\('app\.role'/.test(SQL));
ok("it keys on the authenticated user", /a\.person_id = app_user_id\(\)/.test(SQL));
ok("it joins role_capability",          /JOIN role_capability rc/.test(SQL));
ok("it honours active",                 /AND a\.active/.test(SQL));
ok("it honours validity dates",
   /a\.valid_from\s+IS NULL OR a\.valid_from\s+<= current_date/.test(SQL) &&
   /a\.valid_until IS NULL OR a\.valid_until >\s+current_date/.test(SQL));

group("A. Scope semantics are asymmetric on purpose");
// NULL on the assignment widens; NULL on the resource must NOT — otherwise a
// query that forgot its scope silently matches every row.
ok("school: assignment NULL widens, resource NULL narrows",
   /a\.school_id IS NULL OR \(p_school IS NOT NULL AND a\.school_id = p_school\)/.test(SQL));
ok("team: same asymmetry",
   /a\.team_code IS NULL OR p_team = '\*'::text\s*\n?\s*OR \(p_team IS NOT NULL AND a\.team_code = p_team\)/.test(SQL));
ok("fixture: same asymmetry",
   /a\.fixture_id IS NULL OR p_fixture = '0{8}-0{4}-0{4}-0{4}-0{12}'::uuid\s*\n?\s*OR \(p_fixture IS NOT NULL AND a\.fixture_id = p_fixture\)/.test(SQL));

// The third state. A fixture is not about a person, so a guardian assignment's
// child list must not constrain it — without this every guardian was denied
// every fixture, and a parent could not see when their child was playing.
ok("ANY_SCOPE satisfies the guardian clause",
   /OR p_person = '0{8}-0{4}-0{4}-0{4}-0{12}'::uuid/.test(SQL));
ok("there is no ANY_SCOPE for school (every row belongs to a tenant)",
   !/p_school = '0{8}-/.test(SQL));
ok("match passes ANY_SCOPE for person, not NULL",
   /CREATE POLICY match_read[\s\S]{0,220}'0{8}-0{4}-0{4}-0{4}-0{12}'::uuid, match\.id/.test(SQL));
// ...and a table that states a dimension as absent still narrows.
ok("staff states team as absent, so it narrows",
   /CREATE POLICY staff_read[\s\S]{0,200}NULL::text/.test(SQL));
ok("guardian assignments reach only listed children",
   /assignment_subject g[\s\S]{0,200}g\.player_id = p_person/.test(SQL));
ok("a non-guardian assignment is not narrowed by children",
   /NOT EXISTS \(SELECT 1 FROM assignment_subject g WHERE g\.assignment_id = a\.id\)/.test(SQL));
// The link is a lifecycle, not a membership. Only a VERIFIED, unended link
// grants reach — and the two halves of the test read it differently on
// purpose, so both halves are asserted.
ok("only a verified link reaches a child",
   /g\.player_id = p_person\s*\n\s*AND g\.verification_state = 'verified'/.test(SQL));
ok("...and only while it is unended",
   /verification_state = 'verified'[\s\S]{0,160}g\.valid_until IS NULL OR g\.valid_until > current_date/.test(SQL));
ok("the negative half counts EVERY link, so revocation cannot widen",
   !/NOT EXISTS \(SELECT 1 FROM assignment_subject g WHERE g\.assignment_id = a\.id\s*\n?\s*AND/.test(SQL));
for (const role of SUBJECT_SCOPED_ROLES)
  ok(`${role} assignments are refused when they name nobody`,
     new RegExp(`a\\.role = ANY \\(ARRAY\\[[^\\]]*'${role}'`).test(SQL));

// ── B. Role bundles reach the database intact ────────────
group("B. Role → capability rows");
ok("rows are replaced wholesale", /DELETE FROM role_capability;/.test(SQL));
{
  let missing = 0, wrong = 0;
  // A role added after db/01 shipped is granted by its own db/NN; group B3.
  for (const role of ROLES.filter((r) => !(r in ROLES_ADDED_SINCE_01))) {
    for (const cap of ROLE_CAPABILITIES[role]) {
      // ...except a capability the model gained after db/01 shipped, which the
      // db/NN in ADDED_SINCE_01 grants instead. Held to that in group B2.
      if (cap in ADDED_SINCE_01) continue;
      // ...or a row GRANTED_SINCE_01 names, granted by its own db/NN: group B2b.
      if (cap in (GRANTED_SINCE_01[role] ?? {})) continue;
      if (!SQL.includes(`('${role}', '${cap}')`)) missing++;
    }
    // A capability the role does NOT hold must not appear for it — except a
    // row db/01_authz.sql already shipped and a later db/NN withdraws
    // (ADR 0002): that one row is meant to keep reproducing exactly what
    // was already applied, not the current live model. See
    // WITHDRAWN_SINCE_01 in generate-rls.mjs for why db/01 cannot simply be
    // regenerated to match ROLE_CAPABILITIES directly.
    const withdrawn = new Set((WITHDRAWN_SINCE_01[role] ?? []).map((w) => w.capability));
    for (const cap of ALL_CAPABILITIES) {
      if (!roleGrants(role, cap) && !withdrawn.has(cap) && SQL.includes(`('${role}', '${cap}')`)) wrong++;
    }
  }
  ok("every granted capability is emitted", missing === 0);
  ok("no ungranted capability is emitted", wrong === 0);
}
ok("all roles shipped in db/01 appear",
   ROLES.filter((r) => !(r in ROLES_ADDED_SINCE_01)).every((r) => SQL.includes(`('${r}', `)));

// ── B2. Capabilities added after db/01 shipped ───────────
// The mirror of WITHDRAWN_SINCE_01. A name here must be absent from db/01
// altogether — not in the catalogue, not in any bundle, not in the
// platform_only list — and present in the db/NN it names, as a catalogue row
// plus one role_capability row per holder in roles.mjs. Both halves matter:
// leaving it out of db/01 keeps the frozen file frozen, and putting it into
// the ledger file is what makes a fresh install and production agree.
group("B2. Capabilities added after db/01 shipped");
{
  const DB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db");
  const shipped = authz();
  const added = Object.entries(ADDED_SINCE_01);
  ok("the mirror is in use, so this group is testing something", added.length > 0);
  for (const [cap, file] of added) {
    ok(`${cap} is a real capability`, isCapability(cap));
    ok(`${cap} is granted to somebody in the model`, ROLES.some((r) => roleGrants(r, cap)));
    ok(`${cap} appears nowhere in the emitted db/01`, !shipped.includes(cap));
    const path = join(DB, file);
    ok(`${file} exists`, existsSync(path));
    const ledger = existsSync(path) ? readFileSync(path, "utf8") : "";
    ok(`${file} inserts the catalogue row`,
       new RegExp(`INSERT INTO capability \\(name\\) VALUES \\('${cap.replaceAll(".", "\\.")}'\\)`).test(ledger));
    // A role added after db/01 is granted its WHOLE bundle by its own file
    // (group B3), so a capability that file's role holds is checked there,
    // not in the file that introduced the capability.
    // ...and one a later file still granted it to (GRANTED_SINCE_01) is group B2b's.
    const holders = ROLES.filter((r) => roleGrants(r, cap) && !(cap in (GRANTED_SINCE_01[r] ?? {}))
      && (!(r in ROLES_ADDED_SINCE_01) || /** @type {Record<string, string>} */ (ROLES_ADDED_SINCE_01)[r] === file));
    // A ledger file may align its rows; the emitted db/01 never does.
    const grants = (/** @type {string} */ r) => new RegExp(`\\('${r}',\\s+'${cap.replaceAll(".", "\\.")}'\\)`).test(ledger);
    const unlisted = holders.filter((r) => !grants(r));
    ok(`${file} grants it to every holder in roles.mjs (${holders.join(", ")}) — missing: ${unlisted.join(", ") || "none"}`,
       unlisted.length === 0);
    const extra = ROLES.filter((r) => !roleGrants(r, cap) && grants(r));
    ok(`...and to nobody else — extra: ${extra.join(", ") || "none"}`, extra.length === 0);
  }
  ok("db/01's capability count in its header is the shipped count, not the model's",
     shipped.includes(`-- ${ALL_CAPABILITIES.length - added.length} capabilities across`));
}

// ── B2b. An old capability granted to an old role after db/01 shipped ──
// Absent from db/01's rows for that role (and still in its catalogue), present
// in the db/NN named, and that file grants the role nothing else.
group("B2b. Grants made after db/01 shipped");
{
  const DB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db");
  const shipped = authz();
  const grants = Object.entries(GRANTED_SINCE_01).flatMap(([role, caps]) => Object.entries(caps).map(([cap, file]) => ({ role, cap, file })));
  ok("the list is in use, so this group is testing something", grants.length > 0);
  for (const { role, cap, file } of grants) {
    ok(`${role} holds ${cap} in the model`, roleGrants(role, cap));
    const came = /** @type {Record<string, string>} */ (ADDED_SINCE_01)[cap];
    ok(`...a capability db/01 shipped, or an earlier file than ${file} did, to a role db/01 shipped`,
       !(role in ROLES_ADDED_SINCE_01) && (came ? parseInt(came, 10) < parseInt(file, 10) : shipped.includes(`  ('${cap}')`)));
    ok(`...and the emitted db/01 does not grant it`, !shipped.includes(`('${role}', '${cap}')`));
    const path = join(DB, file);
    const rows = existsSync(path) ? [...readFileSync(path, "utf8").matchAll(/^\s*\('([a-z]+)',\s+'([a-z.]+)'\)/gm)].map((m) => `${m[1]} ${m[2]}`) : [];
    ok(`...${file} does`, rows.includes(`${role} ${cap}`));
    const extra = rows.filter((r) => !grants.some((g) => g.file === file && r === `${g.role} ${g.cap}`));
    ok(`...and grants nothing this list does not name — extra: ${extra.join(", ") || "none"}`, extra.length === 0);
  }
}

// ── B2c. What the second sign-in step asks for (db/209) ──
// role_capability.second_step came after db/01. The file that adds it carries
// the model's list, and its functions the model's roles and acts; db/99 §187
// carries the same two lists and holds the database to them.
group("B2c. The second sign-in step's lists");
{
  const DB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db");
  const flat = (/** @type {string} */ t) => t.replace(/\s+/g, " ");
  const sql = flat(readFileSync(join(DB, SECOND_STEP_SINCE_01), "utf8"));
  const verify = flat(readFileSync(join(DB, "99_rls_verify.sql"), "utf8"));
  ok("everything at level 3 or more is asked for, and four acts",
     ALL_CAPABILITIES.every((c) => SECOND_STEP.includes(c) === (LEVEL[c] >= 3 || ["user.role.assign", "user.invite", "guardian.link.manage", "guardian.signin.confirm"].includes(c))));
  ok("the acts are asked for", SECOND_STEP_ACTS.every((c) => SECOND_STEP.includes(c)));
  ok("the roles never asked are roles", SECOND_STEP_EXEMPT.every((r) => ROLES.includes(r)));
  ok("the emitted db/01 has no such column", !authz().includes("second_step"));
  ok(`${SECOND_STEP_SINCE_01} carries the generator's list`, sql.includes(flat(secondStepFlags())));
  ok("...its guard names the model's exempt roles", sql.includes(`SELECT p_role = ANY (ARRAY[${secondStepExempt()}])`));
  ok("...and the model's acts", sql.includes(`p_capability <> ALL (ARRAY[${secondStepActs()}])`));
  const letIn = flat(readFileSync(join(DB, "215_school_lets_a_parent_in.sql"), "utf8"));
  ok("...and db/215 adds the later act, letting a parent in, to that list",
     SECOND_STEP_ACTS.filter((c) => afterSecondStep(c)).join() === "guardian.signin.confirm" && letIn.includes("''user.invite'', ''guardian.signin.confirm'', ''guardian.link.manage''"));
  ok("...and checks that each of the model's is asked for", sql.includes(`ANY (ARRAY[${secondStepList()}])`));
  const listed = /ASKED_CAPS constant text\[\] := ARRAY\[([^\]]*)\]/.exec(verify)?.[1].split(",").map((x) => x.trim().replaceAll("'", "")) ?? [];
  ok("db/99 §187 holds the database to the same list", listed.length === SECOND_STEP.length && SECOND_STEP.every((c) => listed.includes(c)));
  ok("...and to the same exempt roles", verify.includes(`EXEMPT constant text[] := ARRAY[${secondStepExempt()}]`));
  // A capability that ships after that file is asked for unless its own file says otherwise.
  const unsaid = ALL_CAPABILITIES.filter((c) => afterSecondStep(c) && !SECOND_STEP.includes(c)
    && !/second_step\s*=\s*false|\(role, capability, second_step\)/.test(readFileSync(join(DB, /** @type {Record<string, string>} */ (ADDED_SINCE_01)[c]), "utf8")));
  ok(`a later capability not asked for says so in its own file — unsaid: ${unsaid.join(", ") || "none"}`, unsaid.length === 0);
}

// ── B3. Roles added after db/01 shipped ──────────────────
// The same property for a whole role: absent from the frozen file, present —
// bundle, appointers and all — in the db/NN it names.
group("B3. Roles added after db/01 shipped");
{
  const DB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db");
  const shipped = authz();
  for (const [role, file] of Object.entries(ROLES_ADDED_SINCE_01)) {
    ok(`${role} is a role in the model`, ROLES.includes(role));
    ok(`${role} appears nowhere in the emitted db/01`, !shipped.includes(`'${role}'`));
    const path = join(DB, file);
    ok(`${file} exists`, existsSync(path));
    const ledger = existsSync(path) ? readFileSync(path, "utf8") : "";
    const row = (/** @type {string} */ a, /** @type {string} */ b) => new RegExp(`\\('${a}',\\s+'${b.replaceAll(".", "\\.")}'\\)`).test(ledger);
    const unlisted = ROLE_CAPABILITIES[role].filter((c) => !row(role, c));
    ok(`${file} grants ${role} its whole bundle — missing: ${unlisted.join(", ") || "none"}`, unlisted.length === 0);
    const extra = ALL_CAPABILITIES.filter((c) => !roleGrants(role, c) && row(role, c));
    ok(`...and nothing else — extra: ${extra.join(", ") || "none"}`, extra.length === 0);
    const granters = Object.entries(GRANTABLE_ROLES).filter(([, g]) => g.includes(role)).map(([k]) => k);
    const ungranted = granters.filter((g) => !row(g, role));
    ok(`${file} lets every appointer in roles.mjs appoint it — missing: ${ungranted.join(", ") || "none"}`,
       granters.length > 0 && ungranted.length === 0);
  }
  ok("db/01's role count in its header is the shipped count, not the model's",
     shipped.includes(`capabilities across ${ROLES.length - Object.keys(ROLES_ADDED_SINCE_01).length} roles.`));
}

// ── B3b. Roles that must name a team, added after db/01 shipped ──
// db/01's assignment_team_scoped CHECK lists what TEAM_SCOPED_ROLES held when
// it shipped; a role added since is enforced by its own CHECK in the db/NN
// TEAM_SCOPED_SINCE_01 names (REACH-D4: `player`, db/108).
group("B3b. Roles that must name a team, added after db/01 shipped");
{
  const DB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db");
  const shipped = authz();
  const in01 = shipped.match(/assignment_team_scoped CHECK \(\n  role NOT IN \(([^)]*)\) OR team_code IS NOT NULL\n\)/);
  ok("db/01 still emits assignment_team_scoped", !!in01);
  const listed01 = (in01?.[1] ?? "").split(",").map((s) => s.trim().replaceAll("'", ""));
  ok(`db/01's list is the shipped three, exactly (it reads ${listed01.join(",")})`,
     listed01.join(",") === "coach,assistantcoach,teammanager");
  for (const [role, file] of Object.entries(TEAM_SCOPED_SINCE_01)) {
    ok(`${role} is a team-scoped role in the model`, TEAM_SCOPED_ROLES.includes(role));
    ok(`${role} is not in db/01's constraint`, !listed01.includes(role));
    const path = join(DB, file);
    ok(`${file} exists`, existsSync(path));
    const text = existsSync(path) ? readFileSync(path, "utf8") : "";
    ok(`${file} adds a CHECK that a ${role} names a team`,
       new RegExp(`CHECK \\(role <> '${role}' OR team_code IS NOT NULL`).test(text));
  }
  ok("every team-scoped role is enforced somewhere: db/01, or a file named here",
     TEAM_SCOPED_ROLES.every((r) => listed01.includes(r) || r in TEAM_SCOPED_SINCE_01));
}

// No role-shaped decision function survives in the SQL. Scoring authority is
// app_can('scoring.edit', ...) over assignments; a can_score(role) helper would
// answer the question without a scope, which is how the old model leaked.
ok("no can_score(role) function is emitted", !/FUNCTION can_score/.test(SQL));
ok("no policy decides on an asserted role", !/can_score\(app_role\(\)\)/.test(SQL));
ok("scoring roles are still derived, not listed",
   ROLES.every((r) => SCORING_ROLES.includes(r) === roleGrants(r, "scoring.edit")));
ok("every scoring role reaches scoring.edit through its bundle",
   SCORING_ROLES.every((r) => SQL.includes(`('${r}', 'scoring.edit')`)));

// ── C. Per-table policies ────────────────────────────────
group("C. Table policies");
const rx = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A capability slot is a literal name, or a parenthesised SQL expression that
// computes one from the row (notification declares its own). Both end up as
// the first argument to app_can(); only the quoting differs.
const capArg = (/** @type {string} */ c) => (isCapabilityExpression(c) ? rx(c) : `'${rx(c)}'`);

// A table added after db/09 shipped is held to the file TABLES_ADDED_SINCE_09
// names (group C2), with the same assertions; the rest to db/01 + db/09.
const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db");
/** @param {string} table */
const policySql = (table) => {
  const file = /** @type {Record<string, string>} */ (TABLES_ADDED_SINCE_09)[table];
  return file ? (existsSync(join(DB_DIR, file)) ? readFileSync(join(DB_DIR, file), "utf8") : "") : SQL;
};
for (const [table, def] of Object.entries(TABLES)) {
  const SQL = policySql(table);
  ok(`${table}: RLS enabled`,      new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`).test(SQL));
  ok(`${table}: read policy uses ${def.read}`,
     new RegExp(`CREATE POLICY ${table}_read ON ${table}[\\s\\S]{0,300}app_can\\(${capArg(def.read)}`).test(SQL));
  ok(`${table}: write policy uses ${def.write}`,
     new RegExp(`CREATE POLICY ${table}_insert ON ${table}[\\s\\S]{0,300}app_can\\(${capArg(def.write)}`).test(SQL));
  ok(`${table}: update checks both ways`,
     new RegExp(`CREATE POLICY ${table}_update[\\s\\S]*?USING[\\s\\S]*?WITH CHECK`).test(SQL));
  // readAlso NARROWS — it is AND-ed. visibleWhen WIDENS — it is OR-ed. Get the
  // precedence wrong and a named exception silently becomes a bypass of the
  // extra requirement, which for `notification` would mean the feed handing
  // out medical information to anyone holding news.read.
  if (def.readAlso) {
    const policy = SQL.match(new RegExp(`CREATE POLICY ${table}_read ON ${table}[\\s\\S]*?;`))?.[0] ?? "";
    ok(`${table}: read ALSO requires ${def.readAlso}`,
       new RegExp(`AND app_can\\(${capArg(def.readAlso)}`).test(policy));
    ok(`${table}: the extra requirement is AND-ed, never OR-ed`,
       !new RegExp(`OR\\s+app_can\\(${capArg(def.readAlso)}`).test(policy));
  }
}
// ── C2. Tables added after db/09 shipped ─────────────────
// The mirror of ADDED_SINCE_01 for a table: db/09 must not name it (it is
// frozen), and the hand-written file that creates it must carry, between its
// markers, exactly the block the generator emits from tables.mjs today — so
// `pnpm rls:generate` leaves it unchanged, and a later edit to the table's
// entry cannot leave the live policies behind.
group("C2. Tables added after db/09 shipped (SCRBRD-110)");
{
  const later = Object.entries(TABLES_ADDED_SINCE_09);
  ok("the list is in use, so this group is testing something", later.length > 0);
  const expected = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../expected-migrations.json"), "utf8"));
  for (const [table, file] of later) {
    ok(`${table} is a table in tables.mjs`, table in TABLES);
    ok(`...and db/09 does not name it`, !new RegExp(`\\b${table}\\b`).test(policies()));
    const path = join(DB_DIR, file);
    ok(`${file} exists and the API expects it`, existsSync(path) && expected.includes(file));
    const text = existsSync(path) ? readFileSync(path, "utf8") : "";
    const at = text.indexOf(`CREATE TABLE IF NOT EXISTS ${table} (`);
    ok(`${file} creates ${table} above its generated block`, at !== -1 && at < text.indexOf(GENERATED_BEGIN));
  }
  for (const file of new Set(Object.values(TABLES_ADDED_SINCE_09))) {
    const text = readFileSync(join(DB_DIR, file), "utf8");
    ok(`${file} carries its generated block exactly once`,
       text.split(GENERATED_BEGIN).length === 2 && text.split(GENERATED_END).length === 2);
    ok(`...verbatim: regenerating would not change ${file}`, spliceTablesAdded(text, file) === text);
    ok(`...and it is the whole of what tables.mjs says for its tables`, text.includes(tablesAddedIn(file)));
    ok(`...with no DELETE policy`, !/FOR DELETE/.test(tablesAddedIn(file)));
  }
  // A later table's read exception narrowed by a later file (NARROWED_SINCE):
  // its own file keeps the text it shipped with, tables.mjs says what runs,
  // and the narrowing file re-emits the policy with exactly that.
  for (const [table, n] of Object.entries(NARROWED_SINCE)) {
    const own = readFileSync(join(DB_DIR, /** @type {Record<string, string>} */ (TABLES_ADDED_SINCE_09)[table]), "utf8");
    const policy = own.match(new RegExp(`CREATE POLICY ${table}_read ON ${table}[\\s\\S]*?;`))?.[0] ?? "";
    ok(`${table}: its own file still reads as it shipped (${n.shipped})`, policy.includes(n.shipped));
    ok(`...tables.mjs says what runs now (${n.now ?? "no exception"})`,
       (TABLES[table]?.visibleWhen ?? null) === n.now && (n.now === null || !policy.includes(n.now)));
    const later = existsSync(join(DB_DIR, n.file)) ? readFileSync(join(DB_DIR, n.file), "utf8") : "";
    ok(`...${n.file} exists, the API expects it, and it narrows ${table}_read`,
       expected.includes(n.file) && later.includes(`'${table}_read'`) && (n.now === null || later.includes(n.now)));
  }
  // It can fail: an edit inside the block is seen.
  const file = Object.values(TABLES_ADDED_SINCE_09)[0];
  const text = readFileSync(join(DB_DIR, file), "utf8");
  const edited = text.replace("app_can('player.workload.write'", "app_can('player.workload.read'");
  ok("a hand edit inside the block is caught", edited !== text && spliceTablesAdded(edited, file) !== edited);
}

// Records about minors are deactivated, never deleted, so an audit trail survives.
ok("no DELETE policy is granted anywhere", !/FOR DELETE/.test(SQL));
ok("injury anchors its team through the linked player",
   /SELECT p\.team_code FROM player p WHERE p\.id = injury\.player_id/.test(SQL));
ok("competition is governed now (was ungoverned)",
   /CREATE POLICY competition_read ON competition/.test(SQL));

// ── D. Column masking ────────────────────────────────────
group("D. Column masking, per row");
for (const [table, def] of Object.entries(TABLES)) {
  const masked = maskedColumns(def);
  if (!Object.keys(masked).length) continue;
  // A table added after db/09 (TABLES_ADDED_SINCE_09) has its view in the
  // generated block of its own file, as its policies are (group C2): the
  // same assertions, held to that file (injury_review, db/111, is the first).
  // A table db/09 shipped with no mask at all, and whose first mask came
  // later (MASKED_SINCE_09: honour, db/145), has its first view in that
  // file: the same assertions, held to it.
  const firstLater = /** @type {Record<string, { file: string }>} */ (MASKED_SINCE_09)[table];
  const SQL = firstLater && !new RegExp(`VIEW ${table}_masked`).test(policySql(table))
    ? (existsSync(join(DB_DIR, firstLater.file)) ? readFileSync(join(DB_DIR, firstLater.file), "utf8") : "")
    : policySql(table);
  ok(`${table}_masked is generated`, new RegExp(`VIEW ${table}_masked`).test(SQL));
  // security_invoker is the one that decides WHOSE policies apply. Without it
  // the view runs as its owner, who owns the table underneath and bypasses
  // row-level security on it — so the view returned every row in the table,
  // cross-school, still column-masked and therefore looking entirely correct.
  // security_barrier is a different guarantee (predicate push-down) and does
  // not substitute for it.
  ok(`${table}_masked runs as the CALLER, not its owner`,
     new RegExp(`VIEW ${table}_masked WITH \\([^)]*security_invoker = true`).test(SQL));
  ok(`${table}_masked is also a security barrier`,
     new RegExp(`VIEW ${table}_masked WITH \\(security_barrier = true`).test(SQL));
  ok(`${table}_masked builds from information_schema`,
     new RegExp(`\\$mask_${table}\\$[\\s\\S]*information_schema\\.columns`).test(SQL));
  ok(`${table}_masked fails loudly without its table`,
     new RegExp(`cannot build ${table}_masked`).test(SQL));
  // A mask added after db/09 shipped is not in db/09 (MASKED_SINCE_09);
  // group D2 holds it to the file that adds it.
  const later = MASKED_SINCE_09[table]?.masked ?? {};
  for (const [cap, all] of Object.entries(masked)) {
    const cols = all.filter((c) => !(later[cap] ?? []).includes(c));
    if (!cols.length) continue;
    ok(`${table}: ${cols.length} column(s) gated by ${cap}`,
       // The generated tuple carries a THIRD element now — the team anchor for
       // that capability — because a column can be masked against the row's own
       // team or against any team. The pattern matches the pair and leaves the
       // anchor to the assertions below.
       cols.every((c) => new RegExp(`\\('${c.toLowerCase()}', '${cap.replace(/\./g, "\\.")}', `).test(SQL)));
  }
}
// ── D2. Masks added after db/09 shipped ──────────────────
// The mirror of WITHDRAWN_SINCE_01 for a column mask: db/09 must keep
// emitting the view it shipped, and the db/NN named must rebuild the view
// with the table's WHOLE current mask list — the generator's own tuples,
// verbatim — so a later edit to tables.mjs cannot leave the live view behind.
group("D2. Masks added after db/09 shipped (SCRBRD-117)");
{
  const DB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db");
  ok("the list is in use, so this group is testing something", Object.keys(MASKED_SINCE_09).length > 0);
  for (const [table, { file, masked }] of Object.entries(MASKED_SINCE_09)) {
    const path = join(DB, file);
    ok(`${file} exists`, existsSync(path));
    const ledger = existsSync(path) ? readFileSync(path, "utf8") : "";
    const expected = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../expected-migrations.json"), "utf8"));
    ok(`${file} is a migration the API expects`, expected.includes(file));
    ok(`${file} rebuilds ${table}_masked with the table's whole current mask list, verbatim`,
       ledger.includes(`LEFT JOIN (VALUES ${maskPairs(table, TABLES[table])}) AS g(column_name, capability, team_anchor)`));
    for (const [cap, cols] of Object.entries(masked))
      for (const c of cols) {
        ok(`${table}.${c} is masked by ${cap} in tables.mjs`, (maskedColumns(TABLES[table])[cap] ?? []).includes(c));
        ok(`...and db/09 still emits ${table}_masked without it, as it shipped`,
           !new RegExp(`\\('${c}', '${cap.replace(/\./g, "\\.")}', `).test(SQL));
      }
  }
  ok("fitness is masked behind the injury status tier, on the boy's own team",
     maskPairs("player", TABLES.player).includes("('fitness', 'medical.status.read', 'player.team_code')"));
}

// Masking is decided per row via app_can, not once per role for the query.
ok("masking calls app_can per row", /app_can\(%L, %s, %s, %s, NULL\)/.test(SQL));
ok("clinical notes are gated by medical.details.read",
   /\('notes', 'medical\.details\.read', /.test(SQL) && /\('physio', 'medical\.details\.read', /.test(SQL));
ok("guardian details are gated by player.pii.read",
   /\('guardian', 'player\.pii\.read', /.test(SQL));

// The two mask groups, and the difference between them. A column in
// `maskedAnyTeam` is evaluated with the team dimension switched off. db/09
// shipped a boy's date of birth that way, to every coach at his school; it is
// his own side's since db/260 (Kameel, 30 Dec 2026), which D2 above holds to
// the file that rebuilds the view. Getting the two the wrong way round is
// invisible in the generated SQL unless something checks.
ok("a date of birth is his own side's as it runs, and no column of a boy is left to any side",
   maskPairs("player", TABLES.player).includes("('born', 'player.age.read', 'player.team_code')")
   && !/\*/.test(maskPairs("player", TABLES.player)));
ok("...and db/09 is still emitted with it against ANY team, as it shipped",
   /\('born', 'player\.age\.read', '''\*''::text'\)/.test(SQL));
ok("a home address is masked against the row's OWN team",
   /\('address', 'player\.pii\.read', 'player\.team_code'\)/.test(SQL));
ok("a national ID number is too — it never widens",
   /\('id_number', 'player\.identity\.read', 'player\.team_code'\)/.test(SQL));
ok("a player's name is NOT masked (over-masking guard)",
   !/\('full_name', /.test(SQL));

// ── E. The assignment tables protect themselves ──────────
group("E. Assignment tables");
ok("role_assignment has RLS",       /ALTER TABLE role_assignment ENABLE ROW LEVEL SECURITY/.test(SQL));
ok("a person reads their own assignments", /person_id = app_user_id\(\)/.test(SQL));
ok("granting requires user.role.assign",
   /CREATE POLICY role_assignment_write[\s\S]{0,200}app_can\('user\.role\.assign'/.test(SQL));
ok("assignment_subject has RLS",        /ALTER TABLE assignment_subject ENABLE ROW LEVEL SECURITY/.test(SQL));
ok("role_capability is readable reference data",
   /CREATE POLICY role_capability_read ON role_capability FOR SELECT USING \(true\)/.test(SQL));

// ── F. Model integrity ───────────────────────────────────
group("F. Model integrity");
ok("every capability the tables reference exists", referencedCapabilities().every(isCapability));
ok("every capability the tables reference is granted to some role",
   referencedCapabilities().every((c) => ROLES.some((r) => roleGrants(r, c))));
// This line used to claim SENSITIVE capabilities "are all used as mask gates
// or read gates" while asserting only that the names were spelled correctly —
// true of every string in this file, and so a label rather than a test. The
// claim it was making is now made properly, against the mask map and the
// logger's watched columns, in packages/policy/test/sensitivity.test.mjs.
// What is left here is the narrow thing this file is the right place for.
ok("SENSITIVE names only real capabilities", SENSITIVE.every(isCapability));
ok("no role bundles a capability that does not exist",
   ROLES.every((r) => ROLE_CAPABILITIES[r].every(isCapability)));
ok("the generated file warns against hand-editing", /DO NOT EDIT BY HAND/.test(SQL));
ok("it names the ADR", /docs\/adr\/0001/.test(SQL));
// The old single-role model must be gone from the emitted SQL entirely.
ok("no rbac_scope remains",        !/rbac_scope/.test(SQL));
ok("no rbac_field_denied remains", !/rbac_field_denied/.test(SQL));
ok("no app_role\\(\\) remains",    !/app_role\(\)/.test(SQL));

// ── SCRBRD-012: the hour hand is emitted where it runs, not where it shipped ──
// db/01 is frozen once applied, so the decision functions are re-emitted into
// db/23 with the one extra liveness line. The flag must reach all three, and
// must not touch db/01's output — that is the whole point of the flag.
{
  const shipped = authz(), running = timeBox();
  // Anchored to a body line: the file's header quotes the same line in a comment.
  const inBodies = (/** @type {string} */ sql) => (sql.match(/^ {7}AND \(a\.expires_at IS NULL OR a\.expires_at > now\(\)\)$/gm) || []).length;
  ok("db/01 is emitted without the hour hand", inBodies(shipped) === 0);
  ok("db/23 carries it in app_can, app_holds and app_may_grant", inBodies(running) === 3);
  // db/16 pinned search_path with ALTER FUNCTION, which CREATE OR REPLACE
  // discards — so the re-emitted functions must carry the pin themselves.
  ok("...each pinned to a search_path in its own definition",
     (running.match(/SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;/g) || []).length === 3);
  ok("...and db/01's tails are exactly as shipped",
     !/SECURITY DEFINER SET search_path/.test(shipped));
}

// ── SCRBRD-034: the pause is emitted where it runs, beside the hour hand ──
// db/35 re-emits db/23's three functions with one more liveness condition,
// reading duty_suspension (db/34). db/01 and db/23 must not carry it — both
// are shipped — and db/35 must not lose db/23's line on the way.
{
  const shipped = authz(), hour = timeBox(), running = suspension();
  const pause = (/** @type {string} */ sql) => (sql.match(/^ {7}AND NOT EXISTS \(SELECT 1 FROM duty_suspension s\n {24}WHERE s\.assignment_id = a\.id AND s\.lifted_at IS NULL\)$/gm) || []).length;
  const hand = (/** @type {string} */ sql) => (sql.match(/^ {7}AND \(a\.expires_at IS NULL OR a\.expires_at > now\(\)\)$/gm) || []).length;
  ok("db/01 is emitted without the pause", pause(shipped) === 0);
  ok("db/23 is emitted without the pause", pause(hour) === 0);
  ok("db/35 carries it in app_can, app_holds and app_may_grant", pause(running) === 3);
  ok("...and keeps db/23's hour hand in all three", hand(running) === 3);
  ok("...each pinned to a search_path in its own definition",
     (running.match(/SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;/g) || []).length === 3);
  ok("...and ends in a DO $check$ that asks the catalogue for the line",
     /DO \$check\$[\s\S]*duty_suspension s[\s\S]*END \$check\$;\n$/.test(running));
  // What CI diffs. A generated file missing from that list is one nobody
  // notices going stale — exactly what the list exists to stop.
  const here = dirname(fileURLToPath(import.meta.url));
  const ci = readFileSync(join(here, "../../../.github/workflows/ci.yml"), "utf8");
  ok("CI regenerates and diffs db/35 with the other generated files",
     /git diff --exit-code db\/01_authz\.sql db\/09_rls_policies\.sql db\/23_authz_time_box\.sql db\/35_authz_suspension\.sql/.test(ci));
  const onDisk = join(here, "../../../db/35_authz_suspension.sql");
  ok("db/35 on disk is what the generator emits", existsSync(onDisk) && readFileSync(onDisk, "utf8") === running);
}

// ── What the generator writes today is what runs ──
// decisionsNow() carries every line added by hand since db/35, the
// safeguarding officer's stop (db/251) among them. db/99 §230 (whole) holds
// the three bodies in the catalog to the md5s below, so a file that changes
// one of them and not the generator, or the generator and not the database,
// fails here or there.
{
  const now = decisionsNow();
  const verify = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../db/99_rls_verify.sql"), "utf8");
  const pinned = (/** @type {string} */ sql, /** @type {string} */ fn) =>
    verify.includes(`${fn}=${createHash("md5").update(bodyOf(sql, fn)).digest("hex")}`);
  const stop = /FROM safeguarding_suspension z WHERE z\.person_id = app_user_id\(\) AND z\.lifted_at IS NULL|AND NOT safeguarding_stops\(a\.person_id, a\.school_id, a\.role\)/;
  for (const fn of ["app_can", "app_holds", "app_may_grant"]) {
    ok(`${fn}(): the generator writes the body db/99 finds in the database`, pinned(now, fn));
    ok(`...which asks about a stop beside the pause`, stop.test(bodyOf(now, fn)) && /duty_suspension s/.test(bodyOf(now, fn)));
    ok(`...and one written without the question is not that body`, !pinned(now.replace(new RegExp(stop.source, "g"), "AND true"), fn));
    ok(`...for the application alone`, new RegExp(`GRANT EXECUTE ON FUNCTION ${fn}\\([^)]*\\) TO scrbrd_app;`).test(now) && !/TO PUBLIC/.test(now));
  }
  ok("each pinned to a search_path in its own definition", (now.match(/SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;/g) || []).length === 3);
}

// ── db/39: fixture anchors through the definer helpers, where they run ──
// tables.mjs declares match_school()/match_team() for the tables in
// REANCHORED_IN_39; db/09 must keep emitting the subqueries it shipped, and
// db/39 must carry exactly those tables' policies with the helpers. The
// audit behind the list, including why trip and match_squad are NOT on it,
// is docs/rls-anchor-audit.md.
group("db/39. Fixture anchors through match_school()/match_team()");
{
  const shipped = policies(), running = matchAnchors();
  const here = dirname(fileURLToPath(import.meta.url));
  const policyText = (/** @type {string} */ sql, /** @type {string} */ name) =>
    sql.match(new RegExp(`CREATE POLICY ${name} ON [\\s\\S]*?;`))?.[0] ?? "";
  ok("the list names seven tables", REANCHORED_IN_39.length === 7);
  for (const t of REANCHORED_IN_39) {
    const sub = `(SELECT m.school_id FROM match m WHERE m.id = ${t}.match_id)`;
    // A table whose anchor has since followed the row's side (SIDED_SINCE_39)
    // says so in tables.mjs; db/39 still emits the helpers it shipped (below).
    ok(`${t}: tables.mjs anchors through the helpers`, t in SIDED_SINCE_39
       ? TABLES[t].anchors.school === `(match_side_school(${t}.match_id, ${t}.school_id))`
         && TABLES[t].anchors.team === `(match_side_team(${t}.match_id, ${t}.school_id))`
       : TABLES[t].anchors.school === `(match_school(${t}.match_id))`
         && TABLES[t].anchors.team === `(match_team(${t}.match_id))`);
    for (const p of ["read", "insert", "update"]) {
      ok(`${t}_${p}: db/09 still emits the subquery it shipped`, policyText(shipped, `${t}_${p}`).includes(sub));
      const now = policyText(running, `${t}_${p}`);
      ok(`${t}_${p}: db/39 anchors through match_school() and match_team()`,
         now.includes(`match_school(${t}.match_id)`) && now.includes(`match_team(${t}.match_id)`)
         && !now.includes("FROM match m"));
    }
  }
  // Withheld, with a reason each — the audit's, not an accident of the list.
  for (const t of ["trip", "match_squad"])
    ok(`${t} is withheld from db/39 and still anchors on its subquery`,
       !REANCHORED_IN_39.includes(t) && /FROM match m WHERE m\.id = /.test(TABLES[t].anchors.school ?? "")
       && !running.includes(`CREATE POLICY ${t}_read`));
  ok("db/39 re-creates nothing but those tables' policies",
     (running.match(/CREATE POLICY /g) || []).length === REANCHORED_IN_39.length * 3);
  ok("...and ends in a DO $check$ that asks pg_policies for the helpers",
     /DO \$check\$[\s\S]*pg_policies[\s\S]*match_school\(%[\s\S]*END \$check\$;\n$/.test(running));
  const ci = readFileSync(join(here, "../../../.github/workflows/ci.yml"), "utf8");
  ok("CI regenerates and diffs db/39 with the other generated files",
     /git diff --exit-code db\/01_authz\.sql db\/09_rls_policies\.sql db\/23_authz_time_box\.sql db\/35_authz_suspension\.sql db\/39_match_anchor_helpers\.sql/.test(ci));
  const onDisk = join(here, "../../../db", REANCHOR_FILE);
  ok("db/39 on disk is what the generator emits", existsSync(onDisk) && readFileSync(onDisk, "utf8") === running);
  const expected = JSON.parse(readFileSync(join(here, "../expected-migrations.json"), "utf8"));
  ok("db/39 is a migration the API expects", expected.includes(REANCHOR_FILE));
}

// ── db/191: availability follows the boy's side ────────────────────
// tables.mjs anchors match_availability and its history at the side the
// row's school is (match_side_school()/match_side_team()); db/39 and db/65's
// generated block keep emitting the host anchor they shipped, and the named
// file re-creates the six policies exactly as sidedPolicies() emits them.
// db/99 §167 proves the rule in Postgres.
group("db/191. Availability anchors at the side the row is on (SIDED_SINCE_39)");
{
  const here = dirname(fileURLToPath(import.meta.url));
  const expected = JSON.parse(readFileSync(join(here, "../expected-migrations.json"), "utf8"));
  const policyText = (/** @type {string} */ sql, /** @type {string} */ name) =>
    sql.match(new RegExp(`CREATE POLICY ${name} ON [\\s\\S]*?;`))?.[0] ?? "";
  ok("the list names the live answer and its history",
     Object.keys(SIDED_SINCE_39).sort().join(",") === "match_availability,match_availability_history");
  const running39 = matchAnchors();
  const db65 = readFileSync(join(DB_DIR, TABLES_ADDED_SINCE_09.match_availability_history), "utf8");
  for (const [t, file] of Object.entries(SIDED_SINCE_39)) {
    ok(`${t}: tables.mjs anchors at the row's side`,
       TABLES[t].anchors.school === `(match_side_school(${t}.match_id, ${t}.school_id))`
       && TABLES[t].anchors.team === `(match_side_team(${t}.match_id, ${t}.school_id))`
       && TABLES[t].anchors.person === "player_id");
    const shipped = t === "match_availability" ? running39 : db65;
    for (const p of ["read", "insert", "update"]) {
      const was = policyText(shipped, `${t}_${p}`);
      ok(`${t}_${p}: ${t === "match_availability" ? "db/39" : "db/65"} still emits the host anchor it shipped`,
         was.includes(`match_school(${t}.match_id)`) && was.includes(`match_team(${t}.match_id)`) && !was.includes("match_side_"));
    }
    const path = join(DB_DIR, file);
    ok(`${file} exists and the API expects it`, existsSync(path) && expected.includes(file));
  }
  for (const file of new Set(Object.values(SIDED_SINCE_39))) {
    const text = existsSync(join(DB_DIR, file)) ? readFileSync(join(DB_DIR, file), "utf8") : "";
    const block = sidedPolicies(file);
    ok(`${file} carries what sidedPolicies() emits, verbatim`, block.length > 0 && text.includes(block));
    ok(`...six policies, none of them a DELETE`,
       (block.match(/CREATE POLICY /g) || []).length === 6 && !/FOR DELETE/.test(block));
    ok("...each anchored at the row's side and never at the host alone",
       !/match_school\(|match_team\(|FROM match m/.test(block));
  }
  // It can fail: a hand edit to the re-created policies is seen.
  const file = Object.values(SIDED_SINCE_39)[0];
  const text = readFileSync(join(DB_DIR, file), "utf8");
  const edited = text.replace("match_side_school(match_availability.match_id, match_availability.school_id)",
                              "match_school(match_availability.match_id)");
  ok("a hand edit to the re-created policies is caught", edited !== text && !edited.includes(sidedPolicies(file)));
}

// ── K. Notifications S1 (db/89) ──────────────────────────
// Hand-written, so held here by what it says: nothing in it widens who reads
// a notice. The view and the opener run as the caller; the one function that
// writes a retraction is the application's to call never; a receipt stays the
// reader's own. db/99 §68 proves each of these in Postgres.
group("K. Notifications S1: the contract and read state (db/89)");
{
  const here = dirname(fileURLToPath(import.meta.url));
  const F = "89_notification_contract.sql";
  const raw = readFileSync(join(here, "../../../db", F), "utf8");
  // Comments out, so a sentence about a statement is not taken for one.
  const sql89 = raw.replace(/--[^\n]*/g, "");
  const expected = JSON.parse(readFileSync(join(here, "../expected-migrations.json"), "utf8"));
  ok("db/89 is a migration the API expects", expected.includes(F));
  ok("my_notifications runs as the CALLER (security_invoker)",
     /CREATE OR REPLACE VIEW my_notifications WITH \(security_invoker = true\)/.test(sql89));
  ok("...is read-only for the application, and nobody else's",
     /REVOKE ALL ON my_notifications FROM PUBLIC;/.test(sql89) && /REVOKE ALL ON my_notifications FROM scrbrd_app;/.test(sql89)
     && /GRANT SELECT ON my_notifications TO scrbrd_app;/.test(sql89) && !/GRANT (INSERT|UPDATE|ALL)[^;]*my_notifications/.test(sql89));
  ok("...and leaves out the retracted and the expired",
     /WHERE n\.retracted_at IS NULL\s+AND \(n\.expires_at IS NULL OR n\.expires_at > now\(\)\)/.test(sql89));
  ok("...holding a tiered notice's body back", /CASE WHEN n\.required_capability = 'news\.read' THEN n\.body END AS body/.test(sql89));
  const fn = (/** @type {string} */ name) => {
    const at = sql89.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
    return at === -1 ? "" : sql89.slice(at, sql89.indexOf("$$ LANGUAGE", sql89.indexOf("$$", at) + 2) + 120);
  };
  const byId = fn("notification_by_id");
  ok("notification_by_id() runs as the caller: RLS decides what it opens",
     !!byId && !/SECURITY DEFINER/.test(byId.slice(byId.lastIndexOf("$$ LANGUAGE"))));
  ok("...logs a tiered open", /PERFORM log_restricted_read\('notification\.open', ARRAY\[n\.id\], ARRAY\['body'\], n\.school_id\)/.test(byId));
  ok("...and is granted to the application alone",
     /REVOKE ALL ON FUNCTION notification_by_id\(uuid\) FROM PUBLIC;/.test(sql89) && /GRANT EXECUTE ON FUNCTION notification_by_id\(uuid\) TO scrbrd_app;/.test(sql89));
  ok("notification_retract() is granted to nobody: no route retracts a notice",
     /REVOKE ALL ON FUNCTION notification_retract\(uuid, text, boolean\) FROM PUBLIC;/.test(sql89)
     && !/GRANT EXECUTE ON FUNCTION notification_retract/.test(sql89));
  ok("...and refuses a safeguarding notice", /IF n\.kind = 'safeguarding' THEN\s+RAISE EXCEPTION 'a safeguarding notice is never retracted/.test(fn("notification_retract")));
  const door = fn("notification_retraction_door");
  ok("the retraction door is not a definer: it asks who is writing",
     !!door && !/SECURITY DEFINER/.test(door.slice(door.lastIndexOf("$$ LANGUAGE"))) && /current_user/.test(door));
  ok("every SECURITY DEFINER in db/89 pins its search_path",
     (sql89.match(/SECURITY DEFINER(?! SET search_path = pg_catalog, public, pg_temp)/g) || []).length === 0
     && (sql89.match(/SECURITY DEFINER/g) || []).length >= 4);
  ok("no permissive policy is added: the one policy narrows, and only milestone_notice",
     (sql89.match(/CREATE POLICY/g) || []).length === 1
     && /CREATE POLICY milestone_notice_not_retracted ON milestone_notice AS RESTRICTIVE\s+FOR SELECT USING \(retracted_at IS NULL\);/.test(sql89));
  ok("no data is dropped: no DROP TABLE, DROP COLUMN, DELETE or TRUNCATE",
     !/DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/i.test(sql89));
  // The receipt's own policy (db/08) is what makes the two routes safe; it is
  // untouched, and still demands the reader's own id and a notice he can see.
  const db08 = readFileSync(join(here, "../../../db/08_schema_programme.sql"), "utf8");
  ok("a receipt is still the reader's own, for a notice he can see (db/08)",
     /CREATE POLICY notification_read_insert ON notification_read\s+FOR INSERT WITH CHECK \(\s+person_id = app_user_id\(\)\s+AND EXISTS \(SELECT 1 FROM notification n WHERE n\.id = notification_read\.notification_id\)/.test(db08)
     && !/notification_read_(insert|read)/.test(sql89));
  // It can fail.
  const widened = sql89.replace("REVOKE ALL ON FUNCTION notification_retract(uuid, text, boolean) FROM PUBLIC;",
                                "GRANT EXECUTE ON FUNCTION notification_retract(uuid, text, boolean) TO scrbrd_app;");
  ok("a grant of notification_retract() to the application is seen", widened !== sql89 && /GRANT EXECUTE ON FUNCTION notification_retract/.test(widened));
}

group("L. Account lifecycle slice 2: the reason, the preview, the notice (db/90)");
{
  const here = dirname(fileURLToPath(import.meta.url));
  const F = "90_account_status_change.sql";
  const raw = readFileSync(join(here, "../../../db", F), "utf8");
  const sql90 = raw.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const expected = JSON.parse(readFileSync(join(here, "../expected-migrations.json"), "utf8"));
  ok("db/90 is a migration the API expects", expected.includes(F));
  ok("account_status_change is under RLS, read-only for the application",
     /ALTER TABLE account_status_change ENABLE ROW LEVEL SECURITY;/.test(sql90)
     && /GRANT SELECT ON account_status_change TO scrbrd_app;/.test(sql90)
     && /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON account_status_change FROM scrbrd_app;/.test(sql90)
     && !/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*account_status_change/.test(sql90));
  const readPolicy = sql90.slice(sql90.indexOf("CREATE POLICY account_status_change_read"), sql90.indexOf("END $read$"));
  ok("...read by user.invite or audit.read at the account's school (D4, §7), never by the person",
     /FOR SELECT USING/.test(readPolicy) && /app_can\('user\.invite', school_id/.test(readPolicy)
     && /app_can\('audit\.read', school_id/.test(readPolicy) && /coalesce\(user_id <> app_user_id\(\), false\)\s+AND/.test(readPolicy));
  ok("...and a pad credential reads none of it (db/50)", /SELECT pad_scope_guard_install\('account_status_change'::regclass\);/.test(sql90));
  ok("the reason is ten to 2,000 characters, as db/77's",
     /reason\s+text NOT NULL CHECK \(length\(btrim\(reason\)\) >= 10 AND length\(reason\) <= 2000\)/.test(sql90));
  ok("Q3: UPDATE on app_user is revoked from the application and given back for every column but id and active",
     /REVOKE UPDATE ON app_user FROM scrbrd_app;/.test(sql90)
     && /a\.attname NOT IN \('id', 'active'\)/.test(sql90) && /GRANT UPDATE \(%s\) ON app_user TO scrbrd_app/.test(sql90));
  const drops = sql90.match(/\bDROP\s+\w+[^;]*;/gi) ?? [];
  ok("the file's one DROP is the two-argument account_set_active()",
     drops.length === 1 && drops[0] === "DROP FUNCTION IF EXISTS account_set_active(uuid, boolean);");
  ok("its policies are created only when missing (no DROP POLICY)",
     (sql90.match(/CREATE POLICY/g) || []).length === 2 && !/DROP POLICY/.test(sql90)
     && ["account_status_change_read", "notification_account_enabled"].every((n) =>
          new RegExp(`IF NOT EXISTS \\(SELECT 1 FROM pg_policies[^;]*policyname = '${n}'\\) THEN\\s+CREATE POLICY ${n} `).test(sql90)));
  const fn = (/** @type {string} */ name) => {
    const at = sql90.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
    return at === -1 ? "" : sql90.slice(at, sql90.indexOf("$$ LANGUAGE", sql90.indexOf("$$", at) + 2) + 120);
  };
  const act = fn("account_set_active");
  ok("account_set_active(uuid, boolean, text) asks authority before the reason, so a stranger learns nothing",
     /account_set_active\(p_user uuid, p_active boolean, p_reason text\)/.test(act)
     && act.indexOf("auth_office_refusal(p_user)") > 0 && act.indexOf("auth_office_refusal(p_user)") < act.indexOf("'reason_required'")
     && act.indexOf("'cannot_disable_yourself'") < act.indexOf("auth_office_refusal(p_user)"));
  const notice = act.slice(act.indexOf("INSERT INTO notification"), act.indexOf("RETURNING id INTO v_notice"));
  ok("...its notice is 'system', to the person, and never carries the reason",
     /'system', 'medium', 'Your account was re-enabled'/.test(notice) && /v_change, p_user\)/.test(notice) && !/v_why|p_reason/.test(notice));
  ok("...and writes the audit row with the reason", /INSERT INTO account_status_change \(id, user_id, school_id, active, reason, changed_by, notice_id\)\s+VALUES \(v_change, p_user, v_school, p_active, v_why, v_me, v_notice\)/.test(act));
  const prev = fn("account_offboard_preview");
  ok("the preview refuses by auth_office_refusal() before it counts anything",
     prev.indexOf("auth_office_refusal(p_user)") > 0 && prev.indexOf("auth_office_refusal(p_user)") < prev.indexOf("FROM auth_session"));
  ok("...and reads no child's name: no player table, only a count of links",
     !/\bFROM player\b|\bJOIN player\b|full_name|\.name\b/.test(prev) && /count\(DISTINCT g\.player_id\)/.test(prev));
  const door = sql90.slice(sql90.indexOf("CREATE POLICY notification_account_enabled"), sql90.indexOf("END $door$"));
  ok("the notice's door admits a 'system' notice to its recipient, keyed on the audit row",
     /kind = 'system' AND recipient_id = app_user_id\(\) AND account_enable_notice_is_mine\(id\)/.test(door)
     && /c\.notice_id = p_notice AND c\.user_id = app_user_id\(\) AND c\.active/.test(fn("account_enable_notice_is_mine")));
  ok("every SECURITY DEFINER in db/90 pins its search_path",
     (sql90.match(/LANGUAGE \w+ (STABLE |VOLATILE )?SECURITY DEFINER(?! SET search_path = pg_catalog, public, pg_temp)/g) || []).length === 0
     && (sql90.match(/LANGUAGE \w+ (STABLE |VOLATILE )?SECURITY DEFINER/g) || []).length === 3);
  ok("the three functions are revoked from PUBLIC and granted to the application",
     /FOREACH f IN ARRAY ARRAY\['account_set_active\(uuid,boolean,text\)', 'account_offboard_preview\(uuid\)',\s+'account_enable_notice_is_mine\(uuid\)'\] LOOP\s+EXECUTE format\('REVOKE ALL ON FUNCTION %s FROM PUBLIC'/.test(sql90));
  ok("no data is dropped: no DROP TABLE, DROP COLUMN, DELETE FROM or TRUNCATE TABLE",
     !/DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE TABLE/i.test(sql90));
  // It can fail.
  const widened = sql90.replace("REVOKE UPDATE ON app_user FROM scrbrd_app;", "");
  ok("a file that kept the table-level UPDATE is seen", widened !== sql90 && !/REVOKE UPDATE ON app_user FROM scrbrd_app;/.test(widened));
}

// ── M. Notifications S2 (db/91) ──────────────────────────
// Hand-written, so held here by what it says. The application writes no
// notice (two RESTRICTIVE policies, nothing permissive); the post's trigger
// is a definer the application cannot call; the withdrawal door and the
// report are the application's to call and nobody else's; and the file
// drops nothing and changes no stored row, because the tool that applies it
// to production hangs on DROP. db/99 §70 proves the behaviour in Postgres.
group("M. Notifications S2: one stream (db/91)");
{
  const here = dirname(fileURLToPath(import.meta.url));
  const F = "91_notification_one_stream.sql";
  const raw = readFileSync(join(here, "../../../db", F), "utf8");
  const sql91 = raw.replace(/--[^\n]*/g, "");
  // Top level only: every function body ($$ … $$) and DO block taken out,
  // and the words a policy or a trigger uses to name what it governs.
  const top = sql91.replace(/\$[a-z_]*\$[\s\S]*?\$[a-z_]*\$/g, "BODY")
                   .replace(/FOR (INSERT|UPDATE)\b/g, "").replace(/AFTER INSERT OR UPDATE OF/g, "");
  const expected = JSON.parse(readFileSync(join(here, "../expected-migrations.json"), "utf8"));
  ok("db/91 is a migration the API expects", expected.includes(F));
  ok("db/91 drops nothing: no DROP of any kind", !/\bDROP\b/i.test(sql91));
  ok("...and changes no stored row: no top-level UPDATE, DELETE, INSERT or TRUNCATE",
     !/\b(UPDATE|DELETE|INSERT|TRUNCATE)\b/i.test(top));
  ok("news_post gains urgency, low or medium, never high",
     /ALTER TABLE news_post ADD COLUMN IF NOT EXISTS urgency text NOT NULL DEFAULT 'low'\s+CONSTRAINT news_post_urgency_known CHECK \(urgency IN \('low', 'medium'\)\);/.test(sql91));
  ok("the post's trigger is replaced in place, after insert and the four columns' update",
     /CREATE OR REPLACE TRIGGER news_post_notice\s+AFTER INSERT OR UPDATE OF published_at, title, body, urgency ON news_post\s+FOR EACH ROW EXECUTE FUNCTION news_post_notice\(\);/.test(sql91));
  ok("...and withdrawal retracts through notification_retract(), as the withdrawer",
     /PERFORM notification_retract\(r\.id, 'withdrawn', r\.live\);/.test(sql91));
  const policies = sql91.match(/CREATE POLICY [^;]*;/g) || [];
  ok("three policies, every one RESTRICTIVE, each created only when missing",
     policies.length === 3 && policies.every((p) => /AS RESTRICTIVE/.test(p))
     && (sql91.match(/IF NOT EXISTS \(SELECT 1 FROM pg_policies/g) || []).length === 3);
  ok("...the application inserts no notice, and edits none",
     /CREATE POLICY notification_notice_insert_system ON notification AS RESTRICTIVE\s+FOR INSERT WITH CHECK \(kind <> 'notice'\);/.test(sql91)
     && /CREATE POLICY notification_notice_update_system ON notification AS RESTRICTIVE\s+FOR UPDATE USING \(kind <> 'notice'\) WITH CHECK \(kind <> 'notice'\);/.test(sql91));
  ok("every SECURITY DEFINER in db/91 pins its search_path",
     (sql91.match(/SECURITY DEFINER(?! SET search_path = pg_catalog, public, pg_temp)/g) || []).length === 0
     && (sql91.match(/SECURITY DEFINER/g) || []).length === 4);
  ok("the trigger's function is the application's never",
     /REVOKE ALL ON FUNCTION news_post_notice\(\) FROM PUBLIC;/.test(sql91) && !/GRANT EXECUTE ON FUNCTION news_post_notice/.test(sql91));
  for (const f of ["news_post_withdraw(uuid)", "notification_report(uuid)", "notification_report_about_me(uuid[])"]) {
    const e = f.replace(/[()[\]]/g, (c) => "\\" + c);
    ok(`${f} is revoked from PUBLIC and granted to the application alone`,
       new RegExp(`REVOKE ALL ON FUNCTION ${e} FROM PUBLIC;`).test(sql91)
       && new RegExp(`GRANT EXECUTE ON FUNCTION ${e} TO scrbrd_app;`).test(sql91)
       && (sql91.match(new RegExp(`GRANT EXECUTE ON FUNCTION ${e}`, "g")) || []).length === 1);
  }
  ok("notification_retract() is still granted to nobody", !/GRANT EXECUTE ON FUNCTION notification_retract/.test(sql91));
  ok("a report's record is a safeguarding row on the log, written directly",
     /INSERT INTO access_log \(school_id, person_id, resource, record_ids, record_count, fields, device_id\)\s+VALUES \(n\.school_id, v_me, 'safeguarding\.notice_report', ARRAY\[n\.id\]/.test(sql91)
     && !/log_restricted_read\('safeguarding\.notice_report'/.test(sql91));
  // It can fail.
  const dropped = sql91.replace("CREATE OR REPLACE TRIGGER news_post_notice", "DROP TRIGGER IF EXISTS news_post_notice ON news_post;\nCREATE TRIGGER news_post_notice");
  ok("a DROP in db/91 is seen", dropped !== sql91 && /\bDROP\b/i.test(dropped));
  const touched = top + "\nUPDATE news_post SET urgency = 'medium';";
  ok("a stored row changed at the top level is seen", /\b(UPDATE|DELETE|INSERT|TRUNCATE)\b/i.test(touched));
}

// db/132: the shipped decision files keep their bytes (PUBLIC, current_date);
// a decision function emitted for a new file is the application's alone and
// reads Johannesburg's day, as the running ones do since db/128 and db/132.
group("N. A fresh decision file keeps db/128's day and db/132's grant");
{
  const fresh = decisionFunction({ timeBoxed: true, suspendable: true });
  const shipped = decisionFunction({ timeBoxed: true, suspendable: true, shipped: true });
  ok("the shipped text still grants app_can() to PUBLIC and reads current_date (db/35 is unchanged)",
     shipped.includes("GRANT EXECUTE ON FUNCTION app_can(text, uuid, text, uuid, uuid) TO PUBLIC;") && /current_date/.test(shipped));
  ok("a fresh one grants app_can() to scrbrd_app, and to PUBLIC never",
     fresh.includes("REVOKE ALL ON FUNCTION app_can(text, uuid, text, uuid, uuid) FROM PUBLIC;")
     && fresh.includes("GRANT EXECUTE ON FUNCTION app_can(text, uuid, text, uuid, uuid) TO scrbrd_app;")
     && !/GRANT EXECUTE ON FUNCTION app_can\([^)]*\) TO PUBLIC/.test(fresh));
  ok("...and reads sa_today(), never current_date", !/current_date/.test(fresh) && /sa_today\(\)/.test(fresh));
  ok("...and is otherwise the shipped text", fresh === shipped.replaceAll("current_date", "sa_today()")
     .replace("app_can(text, uuid, text, uuid, uuid) TO PUBLIC;", "app_can(text, uuid, text, uuid, uuid) TO scrbrd_app;"));
}

console.log(`\n${"─".repeat(52)}\nRLS SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
