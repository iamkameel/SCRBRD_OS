/**
 * SCRBRD — the pad opens 30 minutes before the match, never earlier (db/253;
 * Kameel, 30 Dec 2026).
 *
 * The database decides, by its own clock: pad_shut() stands in every way in
 * and under every row a pad writes. What is here only says it well: the
 * refusal's own word, `pad_not_open`, with when the pad opens and how long
 * that is from now by the server's clock, so a phone whose clock is wrong
 * still knows when to come back. pad_opening() answers nobody who may not
 * score the match or keep its check book.
 */

/** The refusal's word, here, in the database (CONSTRAINT, and the claim's `reason`) and on the phone (lib/padOpens.js). */
export const PAD_NOT_OPEN = "pad_not_open";

/**
 * When this match's pad opens, for a refusal to carry.
 * @param {any} client @param {string} matchId
 * @returns {Promise<{shut: boolean, opensAt: string, opensInMs: number} | null>}
 */
export async function padOpening(client, matchId) {
  const r = (await client.query(`select shut, opens_at, opens_in_ms from pad_opening($1)`, [matchId])).rows[0];
  return r ? { shut: r.shut === true, opensAt: new Date(r.opens_at).toISOString(), opensInMs: Number(r.opens_in_ms) } : null;
}

/** Turns away a whole request before anything is judged or written: nothing is set aside, and the phone keeps it all. @param {any} client @param {string} matchId */
export async function refuseWhileShut(client, matchId) {
  const o = await padOpening(client, matchId);
  if (o?.shut) throw Object.assign(new Error(PAD_NOT_OPEN), { status: 409, opens: o });
}

/** The answer to give for a pad not open yet, from this module or from the database's own refusal; null for any other error. @param {any} e */
export function padNotOpenBody(e) {
  if (e?.message !== PAD_NOT_OPEN && e?.constraint !== PAD_NOT_OPEN) return null;
  return { error: PAD_NOT_OPEN, ...(e.opens ? { opensAt: e.opens.opensAt, opensInMs: e.opens.opensInMs } : {}) };
}

/** A claim's or a handover's row, with the time added where that is why it was refused. @param {any} client @param {string} matchId @param {any} row */
export async function withOpening(client, matchId, row) {
  if (row?.reason !== PAD_NOT_OPEN) return row;
  const o = await padOpening(client, matchId);
  return o ? { ...row, opensAt: o.opensAt, opensInMs: o.opensInMs } : row;
}
