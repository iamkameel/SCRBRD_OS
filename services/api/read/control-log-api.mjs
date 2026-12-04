/**
 * SCRBRD — the control log, read (PLATFORM_CONTROLS §6, §7 item 7; db/178,
 * db/179, db/181).
 *
 *   GET /api/platform/control-log?limit=50&before=<iso>&beforeId=<uuid>
 *     { rows: [{ id, kind, key, at, school: {id, name} | null, fixture,
 *                person: {role} | null, before, after, reason,
 *                by: {mine, role, setup}, seconded }],
 *       next: { before, beforeId } | null }
 *
 * Newest first, a page at a time. `next` is the cursor for the page after
 * this one: changed_at to the microsecond and the row's id, so two changes in
 * one transaction (one now()) are never skipped or shown twice.
 *
 * WHO READS WHAT IS THE POLICY'S, NOT THIS FILE'S. It reads control_change as
 * the caller, under RLS (db/181's control_change_read): the platform's two
 * roles read every row; a school's school-wide audit.read holder reads the
 * rows whose school is theirs, reasons included (§6, Kameel K3); a person a
 * row is about never reads it; anybody else reads nothing, so a coach or a
 * parent gets an empty page, not a refusal that says the log is there.
 *
 * PLAIN FIELDS ONLY. `before` and `after` are the switch's state, picked
 * key by key (STATE_KEYS): never the copied row whole, which carries the
 * changer's id, a label and an earlier reason. No name of anybody: the changer
 * and a person a row is about are drawn as a role, as §5 and §6 say, and only
 * where the caller's own reads reach that role; a school is its public name
 * (public_schools()). No child's name is in any row (§6).
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, IdHandler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An instant the cursor may carry: ISO 8601, to the microsecond. */
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})$/;

export const LIMIT_DEFAULT = 50;
export const LIMIT_MAX = 100;

/**
 * The state keys a row's before and after may show, each a scalar. Every
 * kind's own: a flag's enabled and locked, a grant's granted and until, the
 * public switch's value, a hold's held and listed, and the names the
 * standing and freeze slices give their state.
 */
export const STATE_KEYS = Object.freeze(["enabled", "locked", "granted", "until", "value", "held", "listed", "standing", "frozen", "scope"]);

/** A row's before or after, as plain state: the known keys, scalars only; null for none. @param {unknown} j */
export function stateOf(j) {
  if (j == null || typeof j !== "object" || Array.isArray(j)) return null;
  /** @type {Record<string, string | number | boolean | null>} */
  const out = {};
  for (const k of STATE_KEYS) {
    if (!(k in j)) continue;
    const v = /** @type {any} */ (j)[k];
    if (v === null || ["string", "number", "boolean"].includes(typeof v)) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** The page size asked for, held to 1..LIMIT_MAX. @param {unknown} v */
export function limitOf(v) {
  const n = Number.parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, LIMIT_MAX) : LIMIT_DEFAULT;
}

/**
 * The cursor asked for: an instant and, optionally, the id of the last row
 * already shown. null for the first page; "bad" for one that is not a cursor.
 * @param {Record<string, unknown>} q
 */
export function cursorOf(q) {
  const before = q?.before, beforeId = q?.beforeId;
  if (before == null || before === "") return null;
  if (typeof before !== "string" || !ISO.test(before) || !Number.isFinite(Date.parse(before))) return "bad";
  if (beforeId != null && beforeId !== "" && (typeof beforeId !== "string" || !UUID.test(beforeId))) return "bad";
  return { before, beforeId: beforeId ? String(beforeId).toLowerCase() : null };
}

// The changer, and a person a row is about, as a role: the platform's own
// roles first, else a role at the row's school. Read as the caller, so a row
// whose changer the caller cannot see says so (role null) rather than guess.
export const LOG_SQL = `
  select c.id, c.kind, c.key, c.school_id, ps.name as school_name,
         c.match_id is not null as about_fixture,
         c.person_id is not null as about_person, pr.role as person_role,
         c.before, c.after, c.reason,
         c.changed_by is null as by_setup,
         coalesce(c.changed_by = app_user_id(), false) as mine,
         br.role as by_role,
         c.seconded_at is not null as seconded,
         to_char(c.changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_exact
    from control_change c
    left join lateral (select x.name from public_schools() x where x.id = c.school_id) ps on true
    left join lateral (
      select a.role from role_assignment a
       where a.person_id = c.changed_by
         and ((a.school_id is null and a.role in ('superadmin', 'platformadmin'))
              or (c.school_id is not null and a.school_id = c.school_id))
       order by (a.school_id is null) desc, (a.role = 'superadmin') desc, a.active desc
       limit 1) br on true
    left join lateral (
      select a.role from role_assignment a
       where a.person_id = c.person_id
         and (c.school_id is null or a.school_id = c.school_id)
       order by a.active desc
       limit 1) pr on true
   where $1::timestamptz is null
      or ($2::uuid is null and c.changed_at < $1::timestamptz)
      or ($2::uuid is not null and (c.changed_at, c.id) < ($1::timestamptz, $2::uuid))
   order by c.changed_at desc, c.id desc
   limit $3`;

/** One row as the answer carries it. @param {any} r */
export const rowOf = (r) => ({
  id: r.id,
  kind: r.kind,
  key: r.key ?? null,
  at: r.at_exact,
  school: r.school_id ? { id: r.school_id, name: r.school_name ?? null } : null,
  fixture: r.about_fixture === true,
  person: r.about_person === true ? { role: r.person_role ?? null } : null,
  before: stateOf(r.before),
  after: stateOf(r.after),
  reason: r.reason ?? null,
  by: { mine: r.mine === true, role: r.by_role ?? null, setup: r.by_setup === true },
  seconded: r.seconded === true,
});

/** @param {any} e @param {any} res */
const failed = (e, res) => {
  const status = e.code === "42501" ? 403 : (e.status || 500);
  return res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.status ? (e.code || "error") : "error") });
};

/**
 * @param {RouteDeps} deps
 * @returns {Record<string, IdHandler>}
 */
export function controlLogRoutes({ pool, secret }) {
  return {
    list: async (req, res) => {
      const q = /** @type {Record<string, unknown>} */ (req.query ?? {});
      const cursor = cursorOf(q);
      if (cursor === "bad") return res.status(422).json({ error: "cursor_invalid" });
      const limit = limitOf(q.limit);
      try {
        const rows = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          LOG_SQL, [cursor?.before ?? null, cursor?.beforeId ?? null, limit + 1])).rows);
        const page = rows.slice(0, limit).map(rowOf);
        const last = page[page.length - 1];
        res.json({ rows: page, next: rows.length > limit && last ? { before: last.at, beforeId: last.id } : null });
      } catch (/** @type {any} */ e) { failed(e, res); }
    },
  };
}
