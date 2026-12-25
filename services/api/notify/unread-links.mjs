/**
 * A parent link nobody has read in fourteen days (db/216): the principal, or
 * whoever reads them where there is none, and the owner are told, once a week
 * while one is left. The database decides which school, whom and what is said
 * (guardian_links_unread_told()); this asks it, on the lapse notices' hourly
 * clock (lapse-sweep.mjs), after the concerns.
 *
 * Its log says that the asking failed, and the code: nothing of any link.
 * @param {{ query: (text: string) => Promise<{ rows: any[] }> }} pool  the application's pool (scrbrd_app)
 * @param {(msg: string) => void} [log]
 * @returns {Promise<number | null>} the notices written, or null when it could not ask
 */
export async function tellUnreadLinks(pool, log = (m) => console.warn(m)) {
  try {
    const { rows } = await pool.query("select guardian_links_unread_told() as n");
    return Number(rows?.[0]?.n ?? 0);
  } catch (/** @type {any} */ e) {
    log(`unread parent links: the sweep failed (${e?.code || "error"}); it runs again within the hour`);
    return null;
  }
}
