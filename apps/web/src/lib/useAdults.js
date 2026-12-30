import { useEffect, useState } from "react";
import { api } from "./api.js";

/**
 * Who at the school could be the adult off the field at a match (db/254 match_adult_choices()), or at every match of the
 * school's that day: not a pupil, not umpiring or scoring then. Null until it is read; nothing is asked without a match.
 * @param {string | null} matchId @param {string} schoolId @param {boolean} day
 * @returns {{ adults: { id: string, name: string, role: string }[] | null, failed: boolean }}
 */
export function useAdults(matchId, schoolId, day) {
  const [s, setS] = useState(/** @type {{ adults: any[] | null, failed: boolean }} */ ({ adults: null, failed: false }));
  useEffect(() => {
    if (!matchId) return undefined;
    let off = false;
    setS({ adults: null, failed: false });
    api(`/api/matches/${matchId}/adult-choices?schoolId=${schoolId}${day ? "&day=1" : ""}`).then((r) => { if (!off) setS({ adults: r?.rows ?? [], failed: false }); }).catch(() => { if (!off) setS({ adults: null, failed: true }); });
    return () => { off = true; };
  }, [matchId, schoolId, day]);
  return s;
}
