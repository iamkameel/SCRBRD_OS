/**
 * Where children keep off a ground that was fed or sprayed, and until when (db/231): the server's one sentence, read
 * once for every card that shows it, for the ground's own school. No name, no product. A time that passes while a page
 * is open takes the sentence off it; with no time given it stands until the ground staff say it is safe.
 */
import { sharedRead } from "./sharedRead.js";
import { saDate } from "./saTime.js";

/** @typedef {{groundId: string, workId: string, until: string | null, sentence: string}} KeepOff */
const READ = /** @type {ReturnType<typeof sharedRead<KeepOff>>} */ (sharedRead("ground_keep_off"));
export const refreshKeepOff = READ.refresh;
export const useKeepOff = READ.use;

/** What still stands on a ground at `now`. @param {KeepOff[]} rows @param {string | null | undefined} groundId @param {number} now */
export const keepOffOn = (rows, groundId, now) => (groundId ? rows.filter((r) => r.groundId === groundId && (!r.until || Date.parse(r.until) > now)) : []);

/** Does a fixture's card say it: one still to be played within the week, on a ground we know. @param {any} match @param {number} now */
export function tellsKeepOff(match, now) {
  const at = match?.startsAt ? Date.parse(match.startsAt) : NaN;
  return !!match?.groundId && Number.isFinite(at) && !match.calledOff && match.status !== "complete" && match.status !== "postponed"
    && /** @type {string} */ (saDate(at)) >= /** @type {string} */ (saDate(now)) && at < now + 7 * 86400000;
}
