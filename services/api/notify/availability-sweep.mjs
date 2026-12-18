/**
 * The availability reminders, on time (docs/design/PARENT_UNANSWERED.md,
 * decisions 4 and 5; db/201).
 *
 * "72 and 24 hours before the start, to parents with a live, verified link and
 * agreed terms. Never to the boy." The database writes each reminder
 * (availability_reminders(), once per guardian, boy, fixture, threshold and
 * start, by its unique key, so two API instances sweeping together write it
 * once); nothing in the database runs on a clock, so the API asks it at boot
 * and every fifteen minutes, as it asks the lapse notices (lapse-sweep.mjs)
 * and the director's results (result-ack-sweep.mjs). Fifteen minutes, not an
 * hour: "24 hours before" a Saturday 09:00 start should not read as 08:01 on
 * the Friday. The server sleeps when nobody uses it, so a threshold is met at
 * the first sweep after it while the server is awake.
 *
 * NOT ON A DEV-LOGIN SERVER UNLESS ASKED. A server started with
 * ALLOW_DEV_LOGIN=1 (every walk, a laptop, the demonstration) does not sweep
 * unless AVAILABILITY_REMINDERS=on: the seed's fixture starts 72 hours after
 * it is seeded, so a walk's server would write reminders into the very
 * notices other walks count. Production never has dev login (dev-login-guard),
 * so production always sweeps; AVAILABILITY_REMINDERS=off stops it anywhere.
 * The walks prove the database's sweep directly (tools/smoke-availability-
 * remind.mjs runs availability_reminders_at() through the clock).
 *
 * A sweep that fails is logged and tried at the next turn: it never stops the
 * server, and it holds no connection between runs.
 */

import { devLoginAsked } from "../dev-login-guard.mjs";

/** Every fifteen minutes. */
export const SWEEP_EVERY_MS = 15 * 60 * 1000;

/**
 * Does this server sweep? Production always; a dev-login server only when
 * asked; anywhere, never when told off.
 * @param {Record<string, string | undefined>} env
 */
export function remindersOn(env) {
  const asked = String(env.AVAILABILITY_REMINDERS ?? "").trim().toLowerCase();
  if (asked === "off") return false;
  if (asked === "on") return true;
  // Dev login as the server itself reads it: NODE_ENV=production keeps it off,
  // so a production server sweeps even with a stray ALLOW_DEV_LOGIN=1.
  return !devLoginAsked(env);
}

/**
 * Start the sweep: once now, then every `everyMs`. Returns stop().
 * @param {{ query: (text: string) => Promise<{ rows: any[] }> }} pool  the application's pool (scrbrd_app)
 * @param {{ everyMs?: number, log?: (msg: string) => void,
 *           setInterval?: (fn: () => unknown, ms: number) => any, clearInterval?: (timer: any) => void }} [opts]
 */
export function startAvailabilitySweep(pool, opts = {}) {
  const everyMs = opts.everyMs ?? SWEEP_EVERY_MS;
  const log = opts.log ?? ((m) => console.warn(m));
  const every = opts.setInterval ?? globalThis.setInterval;
  const stopEvery = opts.clearInterval ?? globalThis.clearInterval;
  let running = false;

  const sweep = async () => {
    if (running) return null;            // one at a time: a slow database never stacks them
    running = true;
    try {
      const { rows } = await pool.query("select availability_reminders() as n");
      return Number(rows?.[0]?.n ?? 0);
    } catch (/** @type {any} */ e) {
      log(`availability reminders: the sweep failed (${e?.code || e?.message || "error"}); it runs again within fifteen minutes`);
      return null;
    } finally {
      running = false;
    }
  };

  const first = sweep();
  const timer = every(sweep, everyMs);
  // Never the reason the process stays up.
  if (timer && typeof timer === "object" && typeof timer.unref === "function") timer.unref();
  return { first, sweep, stop: () => stopEvery(timer) };
}
