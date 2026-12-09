/**
 * Is this finished match's result official yet? For the one figure a family
 * card draws from it (redesign slice 18, Q2: a figure from a result not yet
 * official reads "provisional" beside it).
 *
 * The server's answer alone, from the route the family's Match Centre already
 * reads (GET /api/matches/:id/official, db/114 match_official_state(), which
 * gives a family "provisional" or "official" and nothing else). Read once per
 * match per screen: a card on Home, not a poll. Null while it has not
 * answered, signed out, for a match that is not finished, or when the read
 * fails; a card then says nothing either way, never "official".
 */
import { useEffect, useState } from "react";
import { api, getToken, signedIn } from "../../lib/api.js";

/**
 * @param {{id: string, status?: string, calledOff?: boolean} | null} match
 * @returns {"provisional" | "official" | null}
 */
export function useOfficialState(match) {
  const id = match?.id ?? null;
  const on = !!id && match?.status === "complete" && !match?.calledOff && signedIn();
  const who = on ? getToken() : null;
  const [state, setState] = useState(/** @type {"provisional" | "official" | null} */ (null));
  useEffect(() => {
    setState(null);
    if (!on) return undefined;
    let cancelled = false;
    api(`/api/matches/${id}/official`)
      .then((d) => {
        if (cancelled || getToken() !== who) return;
        const s = d?.state;
        setState(s === "official" ? "official" : s === "provisional" || s === "under_review" || s === "pending" ? "provisional" : null);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [id, on, who]);
  return state;
}
