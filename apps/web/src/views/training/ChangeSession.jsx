/**
 * A training session put right, on its own card (db/230; Kameel, 25 Dec 2026: a
 * slip is put right where the person stands). Drawn where the server said this
 * reader may (`mayChange`: whoever may schedule one for that side).
 *
 * Another day, time or place; cancelled; put back on. Each asks once, says who
 * will hear, and goes. A session whose register is marked took place: it can be
 * corrected and not cancelled, and the server's refusal says so in words.
 */
import { useState } from "react";
import { D, T, textOn } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { humanWhen } from "../../lib/format.js";
import { Btn, Input } from "../../ui/primitives.jsx";

const SAID = {
  register_marked: "Its register is marked, so it took place. It can't be cancelled or moved to a day to come. Change the register if that is what is wrong.",
  session_cancelled: "This session is cancelled. Put it back on first.",
  starts_in_past: "That time has gone. Choose one still to come.",
  not_permitted: "You can't change this side's training. Its coach or the school office can.",
  no_such_session: "This session is no longer on the schedule.",
  venue_required: "Say where it is.",
  ground_retired: "That ground has been retired. Change the place first.",
};
const refusal = (e) => SAID[e?.detail] ?? SAID[e?.code] ?? SAID[e?.message] ?? "Not saved. Check your signal and try again.";
/** SA has one clock and no daylight saving, whatever the phone is set to. */
const startOf = (date, time) => new Date(`${date}T${time}:00+02:00`);

export function ChangeSession({ s, onDone, places }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ date: "", time: "", venue: "" });
  const [asking, setAsking] = useState(null);   // { q, yes, body, done }
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const tells = (start) => Math.max(+startOf(s.date, s.time), start ? +start : 0) > Date.now()
    ? "The side, their parents and their coaches are told now." : "It is over, so nobody is told.";

  const begin = () => { setF({ date: s.date ?? "", time: s.time ?? "", venue: s.venue ?? "" }); setSaid(""); setAsking(null); setOpen(true); };
  const ask = (a) => { setSaid(""); setAsking(a); };
  const review = () => {
    const start = startOf(f.date, f.time), venue = f.venue.trim(), body = {};
    if (Number.isNaN(+start)) return setSaid("Give it a day and a time.");
    if (!venue) return setSaid(SAID.venue_required);
    if (f.date !== s.date || f.time !== s.time) body.startsAt = start.toISOString();
    if (venue !== s.venue) body.venue = venue;
    if (!Object.keys(body).length) return setSaid("Nothing has changed yet.");
    ask({ q: `Change it to ${humanWhen(f.date, f.time)}, ${venue}? ${tells(start)}`, yes: "Yes, change it", body, done: "Changed." });
  };
  const send = async () => {
    setBusy(true);
    try {
      await api(`/api/training/${s.id}/change`, { method: "POST", body: asking.body });
      setOpen(false); setSaid(asking.done); setAsking(null); onDone();
    } catch (e) { setSaid(refusal(e)); setAsking(null); }
    finally { setBusy(false); }
  };

  const row = { display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" };
  return (
    <div data-testid={`change-session-${s.id}`}>
      {!open && !asking && (
        <div style={row}>
          {s.cancelled
            ? <Btn variant="ghost" data-testid={`session-back-${s.id}`}
                onClick={() => ask({ q: `Put it back on, ${humanWhen(s.date, s.time)}? ${tells()}`, yes: "Yes, put it back on", body: { cancelled: false }, done: "Back on." })}>Put it back on</Btn>
            : <>
              <Btn variant="ghost" data-testid={`session-change-${s.id}`} onClick={begin}>Change day, time or place</Btn>
              <Btn variant="ghost" data-testid={`session-cancel-${s.id}`}
                onClick={() => ask({ q: `Cancel this session? It stays on the schedule as cancelled. ${tells()}`, yes: "Yes, cancel it", body: { cancelled: true }, done: "Cancelled." })}>Cancel this session</Btn>
            </>}
        </div>
      )}
      {open && !asking && (
        <div style={{ marginTop: "12px" }}>
          <Input label="Day" type="date" value={f.date} onChange={(v) => setF((x) => ({ ...x, date: v }))}/>
          <Input label="Time" type="time" value={f.time} onChange={(v) => setF((x) => ({ ...x, time: v }))}/>
          <Input label="Place" value={f.venue} maxLength={60} list={places} onChange={(v) => setF((x) => ({ ...x, venue: v }))}/>
          <div style={row}>
            <Btn data-testid={`session-save-${s.id}`} onClick={review}>Save</Btn>
            <Btn variant="ghost" onClick={() => { setOpen(false); setSaid(""); }}>Leave it as it is</Btn>
          </div>
        </div>
      )}
      {asking && (
        <div role="group" aria-label="Are you sure?" style={{ marginTop: "12px" }}>
          <p data-testid={`session-ask-${s.id}`} style={{ ...T.role.body, color: D.textPrimary, margin: 0 }}>{asking.q}</p>
          <div style={row}>
            <Btn data-testid={`session-yes-${s.id}`} disabled={busy} onClick={send}>{busy ? "Sending…" : asking.yes}</Btn>
            <Btn variant="ghost" disabled={busy} onClick={() => setAsking(null)}>No, go back</Btn>
          </div>
        </div>
      )}
      <p role="status" data-testid={`session-said-${s.id}`} style={{ ...T.role.body, color: textOn(D.amber), margin: said ? "8px 0 0" : 0 }}>{said}</p>
    </div>
  );
}
