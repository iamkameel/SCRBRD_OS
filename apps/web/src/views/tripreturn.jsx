/**
 * When the bus is back, once it has left: the return time and nothing else, for
 * the driver of that trip (his own day) and whoever books it (Logistics). Asked
 * once, with the time it was. POST /api/trips/:id/return decides who and until
 * when (trip_return_set(), db/229), and tells the side's families once.
 */
import { useId, useState } from "react";
import { Said } from "../ui/said.jsx";
import { D, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { boxTime, returnAsk, returnInstant, returnOpen, transportWords } from "../lib/transportBook.js";
import { DBtn, dField, dHead, dNote } from "./publicname.jsx";

export function ReturnTime({ trip, onChanged }) {
  const id = useId();
  const [at, setAt] = useState(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);
  if (!returnOpen(trip, Date.now())) return null;
  const close = () => { setAt(null); setAsking(false); };
  const check = () => {
    const ask = returnAsk(at, trip, Date.now());
    setSaid(ask.problem ? { kind: "problem", text: ask.problem } : null);
    setAsking(!ask.problem);
  };
  const save = async () => {
    if (busy) return;
    setBusy(true); setSaid(null);
    try {
      await api(`/api/trips/${trip.id}/return`, { method: "POST", body: { returnAt: returnInstant(at) } });
      close(); setSaid({ kind: "ok", text: "Saved. The side's families are told." }); onChanged();
    } catch (e) { setSaid(transportWords(e)); setAsking(false); }
    finally { setBusy(false); }
  };
  return (
    <div data-testid={`trip-return-${trip.id}`} style={{ marginTop: "10px" }}>
      {at === null
        ? <DBtn quiet onClick={() => { setAt(boxTime(trip.returnAt) || boxTime(new Date().toISOString())); setSaid(null); }} testid="trip-return-open">{trip.returnAt ? "Change the time it's back" : "Say when it's back"}</DBtn>
        : (
          <>
            <label htmlFor={id} style={dHead()}>The bus is back</label>
            <input id={id} type="datetime-local" value={at} onChange={(e) => { setAt(e.target.value); setAsking(false); }} style={dField()} data-testid="trip-return-at"/>
            {asking && <p data-testid="trip-return-ask" style={{ ...dNote(), color: D.textPrimary }}>{returnAsk(at, trip, Date.now()).text}</p>}
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "8px" }}>
              {asking ? <DBtn onClick={save} disabled={busy} testid="trip-return-yes">{busy ? "Saving…" : "Yes, tell them"}</DBtn>
                : <DBtn onClick={check} testid="trip-return-save">Save the time</DBtn>}
              <DBtn quiet onClick={asking ? () => setAsking(false) : () => { close(); setSaid(null); }} disabled={busy} testid="trip-return-back">{asking ? "Back" : "Close"}</DBtn>
            </div>
          </>
        )}
      {said && said.kind !== "ok" && <p role="alert" data-testid={`return-${said.kind}`} style={{ ...dNote(true), color: textOn(D.rose) }}>{said.text}</p>}
      <Said text={said?.kind === "ok" ? said.text : ""} testid="return-ok" style={{ ...dNote(false), color: D.textPrimary }}/>
    </div>
  );
}
