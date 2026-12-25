/**
 * The two lapse notices, raised on time (PLATFORM_CONTROLS §4.1, D4; db/178).
 *
 * A grant with an end date tells the school's office fourteen days before it
 * lapses, and on the day. The database writes both notices
 * (feature_grant_lapse_notices(), idempotent: each notice once per grant and
 * date); nothing in the database runs on a clock, so the API asks it at boot
 * and once an hour. A grant written with a date already within fourteen days
 * is told at once by its own trigger, so this is only for the days passing.
 *
 * The server sleeps when nobody uses it (keep-warm.yml wakes it on school
 * cricket's hours), so "on the day" is the first sweep of that day the server
 * is awake for; the database still writes the day's notice up to two days
 * late, and never later.
 *
 * A sweep that fails is logged and tried at the next hour: it never stops the
 * server, and it holds no connection between runs.
 *
 * `also` is another thing the database is asked once an hour, on this clock and
 * not one of its own (server.mjs: the concerns nobody has opened, db/213). It runs
 * after the lapse notices whether or not they failed, and it answers for its own
 * failures.
 */

/** Once an hour. */
export const SWEEP_EVERY_MS = 60 * 60 * 1000;

/**
 * Start the sweep: once now, then every `everyMs`. Returns stop().
 * @param {{ query: (text: string) => Promise<{ rows: any[] }> }} pool  the application's pool (scrbrd_app)
 * @param {{ everyMs?: number, log?: (msg: string) => void,
 *           also?: () => Promise<unknown>,
 *           setInterval?: (fn: () => unknown, ms: number) => any, clearInterval?: (timer: any) => void }} [opts]
 */
export function startLapseSweep(pool, opts = {}) {
  const everyMs = opts.everyMs ?? SWEEP_EVERY_MS;
  const log = opts.log ?? ((m) => console.warn(m));
  const every = opts.setInterval ?? globalThis.setInterval;
  const stopEvery = opts.clearInterval ?? globalThis.clearInterval;
  let running = false;

  const sweep = async () => {
    if (running) return null;            // one at a time: a slow database never stacks them
    running = true;
    try {
      const { rows } = await pool.query("select feature_grant_lapse_notices() as n");
      return Number(rows?.[0]?.n ?? 0);
    } catch (/** @type {any} */ e) {
      log(`lapse notices: the sweep failed (${e?.code || e?.message || "error"}); it runs again within the hour`);
      return null;
    } finally {
      try { await opts.also?.(); } finally { running = false; }
    }
  };

  const first = sweep();
  const timer = every(sweep, everyMs);
  // Never the reason the process stays up.
  if (timer && typeof timer === "object" && typeof timer.unref === "function") timer.unref();
  return { first, sweep, stop: () => stopEvery(timer) };
}
