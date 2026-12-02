/**
 * The director's reminder of results waiting on him (Kameel, 2 Dec 2026;
 * db/182, docs/design/OFFICIAL_RESULT.md "Decided 2 Dec 2026").
 *
 * "After the 48 hours the result will be marked as pending and the director
 * will be sent a reminder notification to approve all outstanding fixtures
 * results." The database writes the notice (result_ack_reminders(),
 * idempotent: one per reader per Johannesburg day, at the first sweep after a
 * result turns pending and then at the first sweep at or after 08:00, taken
 * back when nothing is outstanding); nothing in the database runs on a clock,
 * so the API asks it at boot and once an hour, as it asks the lapse notices
 * (lapse-sweep.mjs). The server sleeps when nobody uses it, so "08:00" is the
 * first sweep of the morning the server is awake for.
 *
 * A sweep that fails is logged and tried at the next hour: it never stops the
 * server, and it holds no connection between runs.
 */

/** Once an hour. */
export const SWEEP_EVERY_MS = 60 * 60 * 1000;

/**
 * Start the sweep: once now, then every `everyMs`. Returns stop().
 * @param {{ query: (text: string) => Promise<{ rows: any[] }> }} pool  the application's pool (scrbrd_app)
 * @param {{ everyMs?: number, log?: (msg: string) => void,
 *           setInterval?: (fn: () => unknown, ms: number) => any, clearInterval?: (timer: any) => void }} [opts]
 */
export function startResultAckSweep(pool, opts = {}) {
  const everyMs = opts.everyMs ?? SWEEP_EVERY_MS;
  const log = opts.log ?? ((m) => console.warn(m));
  const every = opts.setInterval ?? globalThis.setInterval;
  const stopEvery = opts.clearInterval ?? globalThis.clearInterval;
  let running = false;

  const sweep = async () => {
    if (running) return null;            // one at a time: a slow database never stacks them
    running = true;
    try {
      const { rows } = await pool.query("select result_ack_reminders() as n");
      return Number(rows?.[0]?.n ?? 0);
    } catch (/** @type {any} */ e) {
      log(`result reminders: the sweep failed (${e?.code || e?.message || "error"}); it runs again within the hour`);
      return null;
    } finally {
      running = false;
    }
  };

  const first = sweep();
  const timer = every(sweep, everyMs);
  if (timer && typeof timer === "object" && typeof timer.unref === "function") timer.unref();
  return { first, sweep, stop: () => stopEvery(timer) };
}
