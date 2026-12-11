import { DutyRoster } from "../../duties.jsx";
import { ErrorBoundary } from "../../../ui/ErrorBoundary.jsx";

/**
 * Who is on duty: the match-day duty roster (SCRBRD-037, views/duties.jsx),
 * as the details panel drew it before slice 25, with the same names the same
 * read gives this reader. Staff only (lib/matchInspector.js).
 * @param {{ match: any, role: any }} p
 */
export function DutyBlock({ match, role }) {
  return <ErrorBoundary name="duties"><DutyRoster matchId={match.id} role={role}/></ErrorBoundary>;
}
