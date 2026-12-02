/**
 * SCRBRD — the public pages switched from inside the app, and a hold on one
 * school's listing (PLATFORM_CONTROLS §4.4, slice 2; db/179).
 *
 * Signed in, as the caller. db/179's functions decide everything — who may
 * (platform.tenant.manage, an active account), the reason (ten characters or
 * more, D3), the platform never listing a school (D17) — and answer with a
 * code; this turns the code into a status. Nothing here decides who may.
 *
 *   GET  /api/platform/public-pages     { variable, on, serving, reason, changedAt,
 *                                         changedByRole, mine } for a holder of
 *                                         platform.tenant.manage; 404 for anybody else
 *   POST /api/platform/public-pages     { on: bool, reason: string }
 *   GET  /api/platform/listing-holds    { schools: [{ schoolId, name, listed, held,
 *                                         heldAt, reason, heldByRole, mine }] }; 404 as above
 *   POST /api/schools/:id/listing/hold  { held: bool, reason: string }
 *
 * HOW THE TWO SWITCHES COMBINE (D16). The pages are served only while the
 * deployment's PUBLIC_PAGES=on (`variable`, read at boot) AND the platform's
 * switch says on (`on`); `serving` is both. The variable stays the outer gate:
 * this route cannot serve pages on a deployment without it.
 *
 * NEVER SERVED STALE AFTER IT ANSWERS: once the change has committed,
 * `onSwitch` (public-api.mjs's switchChanged(), wired in server.mjs) forgets
 * the held answer and drops the public cache before the reply, and db/179's
 * trigger tells every other instance. A hold drops the cache through
 * `onChange` with {k: "school"}, as the school's own switch does.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, IdHandler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The longest reason the database keeps (db/179's CHECK). */
export const REASON_MAX = 1000;

/** A refusal's status, by db/179's code. */
export const PLATFORM_PUBLIC_STATUS = Object.freeze({
  not_permitted: 403,
  no_such_control: 404,
  no_such_school: 404,
  value_invalid: 422,
  no_answer: 422,
  reason_required: 422,
  reason_too_long: 422,
});

/** @param {any} e @param {any} res */
const failed = (e, res) => {
  const status = e.code === "42501" ? 403 : (e.status || 500);
  return res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.code || e.message || "error") });
};

/** @param {any} r */
const iso = (r) => (r ? new Date(r).toISOString() : null);

/**
 * @param {RouteDeps & {variable: boolean, onSwitch?: () => void, onChange?: (note: {k: string, id: string}) => void}} deps
 *   `variable`: PUBLIC_PAGES=on at boot. `onSwitch`: told once a switch change has
 *   committed. `onChange`: told once a hold has committed.
 * @returns {Record<string, IdHandler>}
 */
export function platformPublicRoutes({ pool, secret, variable, onSwitch, onChange }) {
  return {
    read: async (req, res) => {
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select value, reason, changed_at, changed_by_role, mine from platform_controls() where key = 'public_pages'`)).rows[0]);
        // Not a platform holder (or no row): the setting is not there at all.
        if (!r) return res.status(404).json({ error: "not_found" });
        const on = r.value === "on";
        res.json({ variable, on, serving: variable && on, reason: r.reason, changedAt: iso(r.changed_at),
                   changedByRole: r.changed_by_role ?? null, mine: r.mine === true });
      } catch (/** @type {any} */ e) { failed(e, res); }
    },
    set: async (req, res) => {
      const { on, reason } = req.body ?? {};
      if (typeof on !== "boolean") return res.status(422).json({ error: "value_invalid" });
      const why = typeof reason === "string" ? reason.slice(0, REASON_MAX + 1) : "";
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select ok, reason from platform_control_set('public_pages', $1, $2)`, [on ? "on" : "off", why])).rows[0]);
        if (!r?.ok) {
          const code = r?.reason ?? "refused";
          return res.status(PLATFORM_PUBLIC_STATUS[/** @type {keyof typeof PLATFORM_PUBLIC_STATUS} */ (code)] ?? 422).json({ error: code });
        }
        // Committed (runAsPrincipal has returned): this process asks again on its next request.
        onSwitch?.();
        res.json({ ok: true, on, serving: variable && on, unchanged: r.reason === "unchanged" });
      } catch (/** @type {any} */ e) { failed(e, res); }
    },
    holds: async (req, res) => {
      try {
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const may = (await client.query(`select app_holds('platform.tenant.manage') as may`)).rows[0]?.may === true;
          if (!may) return null;
          return (await client.query(
            `select school_id, school_name, listed, held, held_at, hold_reason, held_by_role, held_by_me from platform_listing_holds()`)).rows;
        });
        if (!out) return res.status(404).json({ error: "not_found" });
        res.json({ schools: out.map((/** @type {any} */ s) => ({
          schoolId: s.school_id, name: s.school_name, listed: s.listed === true, held: s.held === true,
          heldAt: iso(s.held_at), reason: s.hold_reason ?? null, heldByRole: s.held_by_role ?? null, mine: s.held_by_me === true })) });
      } catch (/** @type {any} */ e) { failed(e, res); }
    },
    hold: async (req, res) => {
      const id = String(req.params.id ?? "");
      if (!UUID.test(id)) return res.status(404).json({ error: "no_such_school" });
      const { held, reason } = req.body ?? {};
      if (typeof held !== "boolean") return res.status(422).json({ error: "no_answer" });
      const why = typeof reason === "string" ? reason.slice(0, REASON_MAX + 1) : "";
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select ok, reason from public_listing_hold($1, $2, $3)`, [id, held, why])).rows[0]);
        if (!r?.ok) {
          const code = r?.reason ?? "refused";
          return res.status(PLATFORM_PUBLIC_STATUS[/** @type {keyof typeof PLATFORM_PUBLIC_STATUS} */ (code)] ?? 422).json({ error: code });
        }
        onChange?.({ k: "school", id: id.toLowerCase() });
        res.json({ ok: true, schoolId: id.toLowerCase(), held, unchanged: r.reason === "unchanged" });
      } catch (/** @type {any} */ e) { failed(e, res); }
    },
  };
}
