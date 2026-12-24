/**
 * A safeguarding concern nobody has opened in a day (db/213): the school's DSOs
 * and the union's are each told, once. The database decides which concerns, whom
 * and what is said (safeguarding_waiting_told(), under a lock on the concern, so
 * two API instances asking together tell each person once); this asks it, on the
 * lapse notices' hourly clock (lapse-sweep.mjs).
 *
 * Its log says that the asking failed, and the code: nothing of any concern.
 * @param {{ query: (text: string) => Promise<{ rows: any[] }> }} pool  the application's pool (scrbrd_app)
 * @param {(msg: string) => void} [log]
 * @returns {Promise<number | null>} the notices written, or null when it could not ask
 */
export async function tellWaitingConcerns(pool, log = (m) => console.warn(m)) {
  try {
    const { rows } = await pool.query("select safeguarding_waiting_told() as n");
    return Number(rows?.[0]?.n ?? 0);
  } catch (/** @type {any} */ e) {
    log(`waiting concerns: the sweep failed (${e?.code || "error"}); it runs again within the hour`);
    return null;
  }
}
