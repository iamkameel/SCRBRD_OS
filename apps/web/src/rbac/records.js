/**
 * SCRBRD: one record, or one resource, held up against the policy in the
 * browser: the legacy resource names, `can()`, and the row scoping and field
 * masking behind `filterRecord()`.
 *
 * Apart from rbac/index.js because only a screen that opens a record asks any
 * of it, and the masks bring the policy's whole table list with them. The
 * first download asks a role question (rbac/index.js) and no more.
 */

import { authorize, scopeFilter, ANY_SCOPE } from "@scrbrd/policy/authorize";
import { roleGrants } from "@scrbrd/policy/roles";
import { TABLES, maskedColumns } from "@scrbrd/policy/tables";
import { teamCodeIn } from "@scrbrd/policy/teams";
import { DEMO_SCHOOL } from "./demo-scope.js";
import { assignmentsForRole } from "./index.js";

/**
 * The demonstration's players and fixtures, for a row that is scoped through
 * another (an injury through its player). rbac/demo.js fills it; empty for
 * anybody signed in, whose rows arrive decided.
 * @type {{players: any[], matches: any[]}}
 */
export const demoAnchors = { players: [], matches: [] };

// ── Legacy resource names → capabilities ────────────────
// The views speak in resources ("injuries", "players"); the model speaks in
// capabilities. This table is the only place the two meet, and it is small on
// purpose — a new screen names an existing capability rather than inventing a
// resource.
export const RESOURCE = {
  players:      { table: "player",      r: "player.profile.read",  c: "player.profile.manage", u: "player.profile.manage", d: "player.profile.manage" },
  coaches:      { table: "coach",       r: "user.read",            c: "user.invite",           u: "user.role.assign",      d: "user.role.assign" },
  profiles:     { table: "coach",       r: "user.read",            c: "user.invite",           u: "user.role.assign",      d: "user.role.assign" },
  staff:        { table: "staff",       r: "user.read",            c: "user.invite",           u: "user.role.assign",      d: "user.role.assign" },
  // Reading an injury is reading AVAILABILITY. The diagnosis is masked below,
  // behind medical.details.read.
  injuries:     { table: "injury",      r: "medical.status.read",  c: "medical.write",         u: "medical.write",         d: "medical.write" },
  // The Home's line: whose, open and the return date only, so nothing to mask.
  injury_status: { table: null,         r: "medical.status.read",  c: null,                    u: null,                    d: null },
  matches:      { table: "match",       r: "fixture.read",         c: "fixture.create",        u: "fixture.update",        d: "fixture.cancel" },
  competitions: { table: "competition", r: "competition.read",     c: "competition.manage",    u: "competition.manage",    d: "competition.manage" },
  scoring:      { table: null,          r: "fixture.read",         c: "scoring.edit",          u: "scoring.edit",          d: "scoring.finalise" },
  analytics:    { table: null,          r: "analytics.read",       c: null,                    u: null,                    d: null },
  logistics:    { table: null,          r: "transport.read",       c: "transport.manage",      u: "transport.manage",      d: "transport.manage" },
  fields:       { table: null,          r: "facility.read",        c: "facility.manage",       u: "facility.manage",       d: "facility.manage" },
  finance:      { table: null,          r: "invoice.read",         c: "invoice.manage",        u: "invoice.manage",        d: "invoice.manage" },
  // Everything below was previously read straight from the mock constants by
  // the views, with no scoping and no masking at all (handover §8.1 item 3).
  grounds:      { table: null,          r: "facility.read",        c: "facility.manage",       u: "facility.manage",       d: "facility.manage" },
  training:     { table: null,          r: "team.read",            c: "team.manage",           u: "team.manage",           d: "team.manage" },
  skills:       { table: null,          r: "player.development.read", c: "player.development.write", u: "player.development.write", d: "player.development.write" },
  notifications:{ table: null,          r: "news.read",            c: null,                    u: null,                    d: null },
  users:        { table: null,          r: "user.read",            c: "user.invite",           u: "user.role.assign",      d: "user.role.assign" },
  // The same directory, disabled accounts included (People's read, account
  // lifecycle D5). The demonstration has none disabled: the same rows.
  accounts:     { table: null,          r: "user.read",            c: "user.invite",           u: "user.role.assign",      d: "user.role.assign" },
  weather:      { table: null,          r: "fixture.read",         c: null,                    u: null,                    d: null },
  // The Matches inspector's three per-fixture reads (Stitch slice 25), from the
  // demo fixtures' own fields, so the demonstration says what the details panel
  // drew from them before: the bus, the strip, the scorer. Each row carries its
  // fixture's id, and is scoped through that fixture (anchorsOf below).
  pitch_report: { table: null,          r: "fixture.read",         c: null,                    u: null,                    d: null },
  trips:        { table: null,          r: "transport.read",       c: null,                    u: null,                    d: null },
  match_duties: { table: null,          r: "fixture.read",         c: null,                    u: null,                    d: null },
};

const ACTION = { r: "r", read: "r", c: "c", create: "c", u: "u", update: "u", d: "d", delete: "d" };

/** field → the capability required to see it, for a legacy resource. */
function maskMap(resource) {
  const def = RESOURCE[resource];
  const table = def?.table ? TABLES[def.table] : null;
  const out = {};
  // maskedColumns() rather than table.masked, because there are two mask
  // groups now and reading only one of them is exactly how the browser stopped
  // masking `born` while Postgres carried on doing it.
  for (const [cap, cols] of Object.entries(table ? maskedColumns(table) : {}))
    for (const col of cols) out[col] = cap;
  // The mock rows carry an age beside the date, and it is masked with it.
  if (out.born) out.age = out.born;
  // The mock data uses camelCase where the table uses lowercase.
  if (out.houseatschool) out.houseAtSchool = out.houseatschool;
  return out;
}

export const assignmentsOf = (principal) =>
  Array.isArray(principal?.assignments)
    ? principal.assignments
    : assignmentsForRole(typeof principal === "string" ? principal : principal?.role);

// ── The legacy surface, on the new engine ───────────────

/**
 * `can(role, resource, action)` — kept for the views that already call it.
 *
 * Returns `{ allowed, scope, deny }`. `deny` is the list of fields the role
 * cannot see for this resource, which is what the UI uses to show a "some
 * fields hidden" affordance.
 *
 * Note this answers at ROLE level, without a specific row. It is therefore a
 * courtesy for UI gating only. The authoritative decision is per row, in
 * `getData()` below and in Postgres.
 */
export function can(role, resource, action = "r") {
  const def = RESOURCE[resource];
  const cap = def?.[ACTION[action] ?? "r"];
  if (!def || !cap) return { allowed: false, scope: "none", deny: [] };

  const assignments = assignmentsForRole(role);
  const { unrestricted, scopes } = scopeFilter({ assignments, capability: cap });
  const allowed = unrestricted || scopes.length > 0;

  const deny = Object.entries(maskMap(resource))
    .filter(([, needed]) => !assignments.some((a) => roleGrants(a.role, needed)))
    .map(([field]) => field);

  const scope = !allowed ? "none"
    : unrestricted ? "all"
    : scopes.every((s) => s.persons) ? "own"
    : scopes.every((s) => s.team) ? "team"
    : "school";

  return { allowed, scope, deny };
}

/**
 * How a mock row's scope anchors resolve. The real tables carry these as
 * columns; the demo data uses different names, so the mapping lives here and
 * nowhere else.
 */
export function anchorsOf(resource, row) {
  switch (resource) {
    case "players":
    case "profiles":
    case "coaches":
    case "staff":
      return { school: row.school ?? DEMO_SCHOOL, team: row.team ?? null, person: row.id ?? null };
    case "injuries":
    case "injury_status": {
      // An injury row carries no school or team of its own — it links to a
      // player. Resolve the anchors through that player, exactly as the SQL
      // policy does (`SELECT p.team_code FROM player p WHERE p.id =
      // injury.player_id`). Without this the team anchor is null, and since a
      // null on the RESOURCE narrows, a team coach would see no injuries at
      // all rather than their own squad's.
      const pid = row.playerId ?? row.player ?? null;
      const p = pid ? demoAnchors.players.find((x) => x.id === pid) : null;
      return { school: p?.school ?? row.school ?? DEMO_SCHOOL, team: p?.team ?? null, person: pid };
    }
    case "matches": {
      // A fixture belongs to the team playing it. The demo rows name the side
      // in `homeTeam` ("Hilton 1st XI") rather than carrying a team code, so the
      // anchor is parsed from it; the real `match` table has team_code.
      // Without this the team anchor is null, and a null on the RESOURCE
      // narrows — which left a coach, and a SCORER, seeing no fixtures at all.
      const token = teamCodeIn(String(row.homeTeam ?? row.team ?? ""));
      // A fixture is not ABOUT a person, so a guardian's child-scoped
      // assignment still reaches it — as it must, or a parent cannot see when
      // their child plays. Spectators already see the full fixture list, so
      // this discloses nothing new.
      return { school: row.school ?? DEMO_SCHOOL, team: token, fixture: row.id ?? null, person: ANY_SCOPE };
    }
    // A fixture's own rows (the inspector's demo reads): scoped exactly as their fixture is.
    case "pitch_report":
    case "trips":
    case "match_duties": {
      const m = demoAnchors.matches.find((x) => x.id === row.matchId);
      return m ? anchorsOf("matches", m) : { school: DEMO_SCHOOL, team: null, fixture: row.matchId ?? null };
    }
    // School-level resources: a ground, a competition, a notice belongs to the
    // institution, not to a team, so a team-scoped assignment still reaches
    // them. Declared, never inferred — see ANY_SCOPE.
    case "grounds":
    case "competitions":
    case "notifications":
    case "weather":
    case "fields":
      return { school: row.school ?? DEMO_SCHOOL, team: ANY_SCOPE, fixture: ANY_SCOPE, person: ANY_SCOPE };
    default:
      return { school: row.school ?? DEMO_SCHOOL, team: row.team ?? null };
  }
}

/** Null every field this principal may not see on this row. */
export function maskRow(resource, row, assignments) {
  const mask = maskMap(resource);
  if (!Object.keys(mask).length) return row;
  const anchors = anchorsOf(resource, row);
  const out = { ...row };
  for (const [field, capability] of Object.entries(mask)) {
    if (!(field in out)) continue;
    // Masking is decided PER ROW, so a physio reads clinical notes for the
    // players their assignment covers and nothing outside it.
    if (!authorize({ assignments, capability, resource: anchors }).allowed) out[field] = null;
  }
  return out;
}

/** Single-record variant. Returns null when the row may not be read at all. */
export function filterRecord(role, resource, record) {
  if (!record) return record;
  // A row the SERVER sent has already been authorised and masked, per column,
  // by the policy that knows this person's real assignments. Re-deciding it
  // here against the demo's role-to-assignment table is the browser deciding,
  // and deciding wrongly: the demo anchors on "HIL" and the server on an id,
  // so a live player's profile was refused for everyone and never opened.
  if (record.live) return record;
  const def = RESOURCE[resource];
  if (!def) return null;
  const assignments = assignmentsForRole(role);
  if (!authorize({ assignments, capability: def.r, resource: anchorsOf(resource, record) }).allowed) return null;
  return maskRow(resource, record, assignments);
}

/** Why a row is visible — for the "why am I seeing this?" affordance. */
export function grantedBy(resource, row, principal) {
  const def = RESOURCE[resource];
  if (!def) return null;
  const { via } = authorize({
    assignments: assignmentsOf(principal),
    capability: def.r,
    resource: anchorsOf(resource, row),
  });
  return via ? { role: via.role, school: via.school, team: via.team ?? null } : null;
}
