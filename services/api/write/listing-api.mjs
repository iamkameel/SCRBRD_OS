/**
 * SCRBRD — a school's listing on the public home page (SCRBRD-142 phase 2).
 *
 * public_listing_set() (db/82) is the door; this is its button's route, beside
 * publication-api.mjs and built the same way. Signed in, as the caller: the
 * function checks broadcast.publish at the school with no team (a school-wide
 * holder — the director of sport, the office), as the names-off switch does.
 * Nothing here decides who may.
 *
 *   GET  /api/schools/:id/listing   { schoolId, listed, setAt, mayChange, held,
 *                                   platform } for a broadcast.publish holder at
 *                                   the school (any side of it); 404 for anybody
 *                                   else, the same as for a school that does not
 *                                   exist
 *   POST /api/schools/:id/listing   { listed: bool }
 *
 * THE PLATFORM'S HOLD (PLATFORM_CONTROLS §4.4, D17; db/179). `held` says the
 * platform has taken the school off the home page: never who, never why (§5,
 * "Held by SCRBRD; ask us."). While held, "on" answers held_by_platform (409).
 * `platform` says the reader publishes here only through a platform-wide
 * assignment, or acts for the platform at all (a live platform role or a
 * support session, app_acts_for_platform(): K1, "a person with a live platform
 * role never lists or publishes for a school"): public_listing_set() answers
 * him platform_holds_only (403) either way, since the school's own choice
 * stays the school's, and `mayChange` is false for him.
 *
 * Off until switched on: a school with no row is not listed (PUBLIC_DATA
 * §1.1). Listed, its fixtures appear on the home page only once it has also
 * published them (rule 7 as amended, D1a); listing alone shows nothing.
 *
 * NEVER SERVED STALE AFTER IT ANSWERS, as publication-api.mjs: once
 * public_listing_set() has committed, `onChange` (public-api.mjs's changed(),
 * wired in server.mjs) drops the public cache before the answer is written.
 * Its note is {k: "school"}, a kind the cache does not key by, so the whole
 * cache drops — the home page's list and every match it held. db/82's
 * trigger sends the same note to every other API instance.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, IdHandler } from "../api-types.mjs" */

const NIL = "00000000-0000-0000-0000-000000000000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param {RouteDeps & {onChange?: (note: {k: string, id: string}) => void}} deps
 *   `onChange`: what a committed change is told to, before the answer
 * @returns {Record<string, IdHandler>}
 */
export function listingRoutes({ pool, secret, onChange }) {
  return {
    read: async (req, res) => {
      const id = String(req.params.id ?? "");
      if (!UUID.test(id)) return res.status(404).json({ error: "not_found" });
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select app_can('broadcast.publish', s.id, '*'::text, $2::uuid, $2::uuid) as reads,
                  app_can('broadcast.publish', s.id, null::text, $2::uuid, $2::uuid) as may_publish,
                  exists (select 1 from role_assignment a
                           join role_capability rc on rc.role = a.role and rc.capability = 'broadcast.publish'
                          where a.person_id = app_user_id() and a.active and a.school_id = s.id
                            and a.team_code is null and a.fixture_id is null
                            and (a.valid_from is null or a.valid_from <= sa_today())
                            and (a.valid_until is null or a.valid_until > sa_today())
                            and (a.expires_at is null or a.expires_at > now())
                            and not assignment_stopped(a.id)) as at_school,
                  app_acts_for_platform() as acts_for_platform,
                  l.listed, l.set_at, l.held_at
             from school s
             left join public_listing l on l.school_id = s.id
            where s.id = $1`, [id, NIL])).rows[0]);
        // The switch is the school's publishers' to see; to anybody else this
        // school's setting is not there at all.
        if (!r?.reads) return res.status(404).json({ error: "not_found" });
        // A courtesy for the screen: public_listing_set() decides again, with
        // db/179's whole liveness test.
        const platform = r.may_publish === true && (r.at_school !== true || r.acts_for_platform === true);
        res.json({ schoolId: id.toLowerCase(), listed: r.listed === true,
                   setAt: r.set_at ? new Date(r.set_at).toISOString() : null,
                   mayChange: r.may_publish === true && !platform, held: r.held_at != null, platform });
      } catch (/** @type {any} */ e) {
        res.status(e.status || 500).json({ error: e.code || e.message });
      }
    },
    set: async (req, res) => {
      const id = String(req.params.id ?? "");
      const { listed } = req.body ?? {};
      if (!UUID.test(id)) return res.status(404).json({ error: "no_such_school" });
      if (typeof listed !== "boolean") return res.status(400).json({ error: "no_answer" });
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select ok, reason from public_listing_set($1, $2)`, [id, listed])).rows[0]);
        if (!r?.ok) {
          const status = r?.reason === "not_permitted" || r?.reason === "platform_holds_only" ? 403
            : r?.reason === "held_by_platform" ? 409 : r?.reason === "no_such_school" ? 404 : 422;
          return res.status(status).json({ error: r?.reason ?? "refused" });
        }
        // Committed (runAsPrincipal has returned): drop the public cache now,
        // not when the notification gets here.
        onChange?.({ k: "school", id: id.toLowerCase() });
        res.json({ ok: true, schoolId: id.toLowerCase(), listed });
      } catch (/** @type {any} */ e) {
        res.status(e.status || 500).json({ error: e.code || e.message });
      }
    },
  };
}
