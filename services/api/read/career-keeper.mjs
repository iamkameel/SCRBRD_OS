/**
 * Careers kept (db/255). A match whose log has changed is worked out again and
 * its figures kept, a few seconds after the ball, so that opening a career
 * reads rows and not balls.
 *
 * Saving a ball only marks its match (the database does, in the ball's own
 * transaction) and waits for nothing here. Until this has run, whoever reads
 * a career has that one match worked out for him on the spot: the figures are
 * the same, only slower. So a sweep that fails, or a server that slept, costs
 * nobody a figure.
 *
 * Every fifteen seconds it asks career_keep(1) until nothing is left: one match
 * a statement, so no match is held for longer than its own few milliseconds,
 * and one being scored that instant is passed over until the next turn. At
 * boot and once an hour it first asks career_keep_missed(), which finds a
 * match whose mark was never made by its last ball.
 *
 * Its log says that the asking failed, and the code: no match and no player.
 */

/** Every fifteen seconds. */
export const KEEP_EVERY_MS = 15_000;
/** How many turns between looks for a missed mark: an hour. */
export const TURNS_A_LOOK = 240;
/** The most matches one turn keeps; the rest wait for the next. */
export const MOST_A_TURN = 200;

/**
 * Start keeping: once now, then every `everyMs`. Returns stop().
 * @param {{ query: (text: string) => Promise<{ rows: any[] }> }} pool  the application's pool (scrbrd_app)
 * @param {{ everyMs?: number, log?: (msg: string) => void,
 *           setInterval?: (fn: () => unknown, ms: number) => any, clearInterval?: (timer: any) => void }} [opts]
 */
export function startCareerKeeper(pool, opts = {}) {
  const log = opts.log ?? ((m) => console.warn(m));
  const every = opts.setInterval ?? globalThis.setInterval;
  const stopEvery = opts.clearInterval ?? globalThis.clearInterval;
  let running = false, stopped = false, turn = 0;

  const keep = async () => {
    if (running || stopped) return null;            // one at a time: a slow database never stacks them
    running = true;
    let kept = 0;
    try {
      if (turn % TURNS_A_LOOK === 0) await pool.query("select career_keep_missed() as n");
      turn++;                                       // a look that failed is asked again next turn
      while (kept < MOST_A_TURN) {
        const { rows } = await pool.query("select career_keep(1) as n");
        if (!Number(rows?.[0]?.n ?? 0)) break;
        kept++;
        if (stopped) break;
      }
      return kept;
    } catch (/** @type {any} */ e) {
      if (!stopped) log(`careers kept: the turn failed (${e?.code || "error"}); it runs again in ${Math.round((opts.everyMs ?? KEEP_EVERY_MS) / 1000)} seconds`);
      return null;
    } finally {
      running = false;
    }
  };

  const first = keep();
  const timer = every(keep, opts.everyMs ?? KEEP_EVERY_MS);
  // Never the reason the process stays up.
  if (timer && typeof timer === "object" && typeof timer.unref === "function") timer.unref();
  return { first, keep, stop: () => { stopped = true; stopEvery(timer); } };
}
