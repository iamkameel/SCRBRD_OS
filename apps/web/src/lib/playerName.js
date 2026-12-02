/**
 * A player's name as the office types it on Squad → Edit Profile, tidied as
 * POST /api/players/:id/name tidies it (services/api/write/roster-api.mjs
 * cleanPlayerName): trimmed, one space between words, two characters at least
 * and NAME_MAX at most. The server decides again; this keeps Save from being
 * offered for a name it would refuse.
 */
export const NAME_MAX = 80;

/** @param {unknown} v */
export const tidyName = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Whether Save is offered: a tidied name that fits and differs from the one on record. */
export const nameSaveable = (/** @type {unknown} */ typed, /** @type {unknown} */ current) => {
  const next = tidyName(typed);
  return next.length >= 2 && next.length <= NAME_MAX && next !== tidyName(current);
};
