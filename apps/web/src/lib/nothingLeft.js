/**
 * Another boy opens this phone (db/267): what SCRBRD kept here for the one before him goes.
 * lib/session.js empties the page when somebody signs out; this is the rest, for a phone two
 * boys share, where nobody has to have signed out. What no screen shows and only its owner's
 * sign-in sends stays: the balls of a match, and a boy recorded as hurt with no signal.
 */
import { forgetAllPadCredentials } from "./padKeyStore.js";
import { clearSession, forgetKeptSides } from "./persist.js";
import { leavePush } from "./pushLeave.js";

/** Every key on this phone that says something of a person, by how it begins. */
export const PERSONAL = ["scrbrd:first-aid:", "scrbrd:stop-read", "scrbrd:show-as", "scrbrd:health-consent-prompt:", "scrbrd:mc-confirm-seen:", "scrbrd:pilot-status", "scrbrd:last-holder", "scrbrd:handover-made", "scrbrd.picture.", "scrbrd.family.", "scrbrd.email.asked."];

export async function nothingLeft() {
  leavePush();
  try { sessionStorage.clear(); } catch { /* nothing kept */ }
  try { for (const k of Object.keys(localStorage)) if (PERSONAL.some((p) => k.startsWith(p))) localStorage.removeItem(k); } catch { /* nothing kept */ }
  await Promise.all([clearSession(), forgetKeptSides(), forgetAllPadCredentials().catch(() => {})]);
}
