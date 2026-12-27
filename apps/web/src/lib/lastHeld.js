/**
 * What this phone last knew of who holds a match's scoring, kept on it, so a
 * page reloaded with no signal does not forget (27 Dec 2026):
 *
 *   the holder  the last answer of the match_duties read. A standby's phone
 *               reloaded on the boundary opened at 0/0 with keys, though it
 *               had said "Someone is scoring" a minute before.
 *   the code    that this phone made a handover code, and under which
 *               generation. The outgoing scorer's phone, back in signal after
 *               the other took over, read "Another device has taken over",
 *               though he had handed it on.
 *
 * One match's, the last. No name is kept. An answer older than a match day is
 * no answer: a phone must never be kept off a match by last week's.
 */
const HOLDER = "scrbrd:last-holder", CODE = "scrbrd:handover-made";
const DAY_MS = 12 * 60 * 60 * 1000;

const read = (/** @type {string} */ key, /** @type {string | null | undefined} */ matchId, /** @type {number} */ now) => {
  try { const r = JSON.parse(localStorage.getItem(key) ?? "null"); return matchId && r?.match === matchId && now - r.at < DAY_MS && now >= r.at ? r : null; } catch { return null; }
};
const write = (/** @type {string} */ key, /** @type {any} */ v) => { try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch { /* a private window: as long as the page */ } };

/** The read answered: keep it, or that nobody holds the match. @param {string} matchId @param {any} holder  holderOf()'s */
export const keepHolder = (matchId, holder, now = Date.now()) =>
  write(HOLDER, holder && holder.held !== "this_device" ? { match: matchId, at: now, state: holder.state ?? null, held: holder.held ?? null } : null);

/** The read did not answer: what it last said. @param {string | null | undefined} matchId */
export function lastHolder(matchId, now = Date.now()) {
  const r = read(HOLDER, matchId, now);
  return r ? { state: r.state, held: r.held, who: null } : null;
}

/** This phone made a handover code, under this generation; or took it back (no epoch). @param {string | null | undefined} matchId @param {number | null | undefined} epoch */
export const keepCode = (matchId, epoch, now = Date.now()) => write(CODE, matchId && epoch != null ? { match: matchId, at: now, epoch } : null);

/** The answers that say another phone scores the match now. */
const TAKEN = new Set(["token_moved", "moved_on", "lease_active"]);

/**
 * The pad's status, saying "handed over" where another phone has the match and
 * this one had made the code for it and has nothing unsent. With balls still
 * here it is the older words, which list them. Holding the match again under
 * another generation, the code is spent and forgotten.
 * @param {any} st  PadSync.status()'s  @param {string | null | undefined} matchId  @param {number | null | undefined} epoch  this phone's own
 */
export function asHandedOver(st, matchId, epoch, now = Date.now()) {
  if (st?.attached) { const r = read(CODE, matchId, now); if (r && epoch != null && r.epoch !== epoch) write(CODE, null); return st; }
  if (!st || !TAKEN.has(st.reason) || (st.pending ?? 0) > 0 || (st.held ?? 0) > 0) return st;
  return read(CODE, matchId, now) ? { ...st, reason: "handed_over" } : st;
}
