/**
 * Take a walk's own fixtures away at its end, and leave none of them live.
 *
 * A fixture whose pen was claimed has a scoring_audit row, and since db/200
 * that log is write-once: the match's ON DELETE CASCADE meets the trigger and
 * the delete is refused (as it is for a match with a ball). Other walks in the
 * same CI shard share the database, and a fixture left live or scheduled
 * reaches their Today, the ground's one-live-match rule and the public live
 * list. So a fixture the delete refuses is called off (status 'abandoned'),
 * which every reader treats as over; one already complete or abandoned is
 * left as it is. Nothing is swallowed: each fixture kept says so, and one
 * that can be neither deleted nor called off comes back as a problem for the
 * walk to fail on.
 *
 *   for (const p of await retireMatches(q, made.matches)) { fail++; console.log("  ✗ teardown:", p); }
 *
 * @param {(text: string, params?: unknown[]) => Promise<any[]>} q  the owner's query, answering rows
 * @param {Iterable<string> | null | undefined} ids
 * @returns {Promise<string[]>} what could not be put away
 */
export async function retireMatches(q, ids) {
  /** @type {string[]} */
  const problems = [];
  for (const id of new Set(ids ?? [])) {
    if (!id) continue;
    try {
      await q(`delete from match where id = $1`, [id]);
      continue;
    } catch (e) {
      const why = /** @type {Error} */ (e).message;
      try {
        const moved = await q(`update match set status = 'abandoned' where id = $1 and status in ('scheduled', 'live', 'postponed') returning id`, [id]);
        const left = (await q(`select status from match where id = $1`, [id]))[0]?.status ?? "gone";
        console.log(`  · teardown: match ${id} kept (${why}); ${moved.length ? "called off" : "left"} as ${left}`);
        if (!["abandoned", "complete", "gone"].includes(left)) problems.push(`match ${id} is still ${left}`);
      } catch (e2) {
        problems.push(`match ${id} could not be deleted (${why}) nor called off (${/** @type {Error} */ (e2).message})`);
      }
    }
  }
  return problems;
}
