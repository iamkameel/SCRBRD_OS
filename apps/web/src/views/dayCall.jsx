/**
 * The coach's call on the day (db/225; Kameel, 24 Dec 2026): postpone or call off the friendly his own side hosts
 * today, until the toss. Drawn on the fixture's details for whoever holds fixture.cancel there and not fixture.update,
 * whose own control is RescheduleFixture. The server says whether he may; where it says no, this says why and whom to
 * ring. What he called off he puts back on here, that day; a postponed match waits for the office's new date.
 */
import { useEffect, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { DAY_WHY, ringWords } from "../lib/dayCall.js";
import { couldDecideToday } from "../lib/session.js";
import { refreshGroundWords } from "../lib/groundWord.js";
import { saDate } from "../lib/saTime.js";
import { Btn, Card } from "../ui/primitives.jsx";
import { fixtureRefusal } from "./fixtures.jsx";

/** @type {Record<string, { q: string, yes: string }>} */
const ASK = {
  postponed: { q: "Postpone this match? Both sides' parents and pupils are told now. The office gives it a new date.", yes: "Yes, postpone it" },
  abandoned: { q: "Call this match off? Both sides' parents and pupils are told now.", yes: "Yes, call it off" },
  scheduled: { q: "Put this match back on? Both sides' parents and pupils are told now.", yes: "Yes, put it back on" },
};

const said = (more = {}) => ({ fontFamily: D.body, fontSize: "14px", lineHeight: 1.45, color: D.textSecondary, margin: "0 0 10px", ...more });

/** @param {{ match: any, onChanged: () => void }} p */
export function DayCall({ match, onChanged }) {
  const his = couldDecideToday(match.schoolId, match.homeTeam) && !!match.startsAt && saDate(match.startsAt) === saDate(Date.now());
  const [state, setState] = useState(/** @type {any} */ (null));
  const [asking, setAsking] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!his) return undefined;
    let gone = false;
    api(`/api/fixtures/${match.id}/on-the-day`).then((/** @type {any} */ d) => { if (!gone) setState(d); }).catch(() => { if (!gone) setState(null); });
    return () => { gone = true; };
  }, [his, match.id, match.status, n]);
  if (!his || !state || state.why === "finished") return null;

  const act = async (/** @type {string} */ what) => {
    setBusy(true); setTrouble("");
    try { await api(`/api/fixtures/${match.id}/on-the-day`, { method: "POST", body: { act: what } }); onChanged(); refreshGroundWords(); }
    catch (/** @type {any} */ e) { setTrouble(DAY_WHY[e?.code] ? `${DAY_WHY[e.code]} ${ringWords(state.ring)}` : fixtureRefusal(e)); }
    setAsking(null); setBusy(false); setN((x) => x + 1);
  };
  const off = match.calledOff === true, postponed = match.status === "postponed";
  const words = state.why ? `${DAY_WHY[state.why]} ${ringWords(state.ring)}`
    : state.backOn ? "Called off. If that was a mistake, put it back on."
    : off ? `${DAY_WHY.office_decided} ${ringWords(state.ring)}`
    : postponed ? `Postponed. ${DAY_WHY.back_on_needs_date} ${ringWords(state.ring)}`
    : "It is your side's friendly, so you can decide this until the toss.";
  const ask = asking ? ASK[asking] : null;
  return (
    <Card sx={{ padding: "14px", marginBottom: "12px" }} data-testid="day-call" data-why={state.why ?? ""}>
      <h3 style={{ fontFamily: D.head, fontSize: "15px", fontWeight: 700, color: D.textPrimary, margin: "0 0 6px" }}>Is today's match on?</h3>
      <p role="status" data-testid="day-call-words" style={said()}>{words}</p>
      {trouble && <p role="alert" data-testid="day-call-refused" style={said({ color: textOn(D.rose) })}>{trouble}</p>}
      {ask && asking ? (
        <div role="group" aria-label="Confirm">
          <p style={said({ color: D.textPrimary, fontWeight: 600 })}>{ask.q}</p>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Btn variant="ghost" disabled={busy} autoFocus onClick={() => setAsking(null)}>Leave it</Btn>
            <Btn variant={asking === "abandoned" ? "danger" : "primary"} disabled={busy} data-testid="day-call-sure" onClick={() => act(asking)}>{busy ? "Saving…" : ask.yes}</Btn>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {state.may && !postponed && <Btn variant="ghost" data-testid="day-call-postpone" onClick={() => setAsking("postponed")}>Postpone</Btn>}
          {state.may && <Btn variant="danger" data-testid="day-call-off" onClick={() => setAsking("abandoned")}>Call it off</Btn>}
          {state.backOn && <Btn data-testid="day-call-back" onClick={() => setAsking("scheduled")}>Put it back on</Btn>}
        </div>
      )}
    </Card>
  );
}
