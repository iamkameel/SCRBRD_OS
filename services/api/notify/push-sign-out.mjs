/**
 * A sign-out ends the push registrations with it: this device's, or with
 * `everywhere` all of the person's. Under the caller's own identity and
 * device_push_token's own policy, so it reaches nobody else's; retired, never
 * deleted, as POST /api/devices/retire does (push-api.mjs).
 */
/** @import { Db } from "../api-types.mjs" */

/** @param {Db} client  inside runAsPrincipal() @param {{ everywhere?: boolean }} [opts] */
export async function retirePush(client, { everywhere = false } = {}) {
  await client.query(
    `update device_push_token
        set retired_at = now(), retired_reason = 'signed_out'
      where retired_at is null and person_id = app_user_id()
        and ($1::boolean or device_id = app_device_id())`, [everywhere]);
}
