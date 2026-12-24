/**
 * Clear access_log rows between a walk's steps, as the table's owner.
 *
 * db/200 makes access_log write-once: an UPDATE, DELETE or TRUNCATE is
 * refused, the owner's included, and only the retention purge
 * (access_log_purge_expired(), rows over five years old) removes a row. A walk
 * that counts the entries one read writes still needs an empty log to count
 * from, so this switches the delete guard off, deletes, and switches it back
 * on (ENABLE ALWAYS, as db/200 leaves it), in ONE transaction: no other
 * session ever sees the table unguarded (the ALTER holds its lock until
 * COMMIT), and a failure rolls all three back.
 * A deliberate act of the table's owner, in a test file, never a setting the
 * database reads.
 *
 *   await clearAccessLog(pool)                                   every row
 *   await clearAccessLog(pool, "where person_id = $1", [id])     some
 *
 * @param {import("pg").Pool} pool   the owner's pool
 * @param {string} [where]           a WHERE clause, or nothing
 * @param {unknown[]} [params]
 * @returns {Promise<number>} how many rows went
 */
export async function clearAccessLog(pool, where = "", params = []) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("alter table access_log disable trigger access_log_no_delete");
    const r = await c.query(`delete from access_log ${where}`, params);
    await c.query("alter table access_log enable always trigger access_log_no_delete");
    await c.query("commit");
    return r.rowCount ?? 0;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
