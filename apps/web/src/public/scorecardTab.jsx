import { useEffect, useState } from "react";
import { Quiet } from "../views/matchcentre/bits.jsx";

/**
 * The Scorecard tab, a chunk of its own: /live opens on the Summary, and the
 * card's tables are a quarter of what that page would otherwise fetch before
 * it draws (tools/check-bundle.mjs holds the ceiling).
 *
 * Fetched beforehand (loadScorecard) at a /scorecard address, and once a match
 * is on screen unless Low data is on, so a tap draws it at once with the
 * signal gone. The place it will fill is held open, so nothing under it moves.
 */
/** @type {any} */
let Tab = null;
export const loadScorecard = () => import("../views/matchcentre/scorecard.jsx").then((m) => { Tab = m.ScorecardTab; });

/** One that cannot be fetched throws, for the panel's own boundary: its card, whose "Try again" asks again. @param {any} p */
export function ScorecardLater(p) {
  const [, drawn] = useState(0);
  const [failed, setFailed] = useState(/** @type {unknown} */ (null));
  useEffect(() => {
    if (Tab) return undefined;
    let gone = false;
    loadScorecard().then(() => { if (!gone) drawn(1); }, (e) => { if (!gone) setFailed(e ?? new Error("not fetched")); });
    return () => { gone = true; };
  }, []);
  if (failed) throw failed;
  return Tab ? <Tab {...p}/> : <div style={{ minHeight: "100vh" }}><Quiet testid="mc-scorecard-loading">Reading the scorecard…</Quiet></div>;
}
