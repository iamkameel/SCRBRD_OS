import { D } from "../design/tokens.js";
import { stillBooked, stillBookedWords } from "../lib/busFit.js";
import { fixFor, requestFix } from "../lib/fixNote.js";
import { useLive } from "../lib/live.js";
import { couldNotRead } from "../lib/readState.js";
import { schoolsWhere } from "../lib/session.js";
import { Btn } from "../ui/primitives.jsx";

/**
 * The bus when a match moves: its booked bus keeps the old times, so the person moving the match is told before he
 * saves, and after it has one tap to the bus (whoever books the school's buses) or the words saying who to tell
 * (anybody else). For whoever can see the trip; nothing where no bus is booked. What to offer, never whether: the
 * trip's own write decides.
 *
 * @param {{ match: any, role: string, start: number | null, saved?: boolean, onNav?: ((page: string, section?: string | null) => void) | null }} p
 *   `start` the start about to be saved, or the one just saved
 */
export function BusStillBooked(p) {
  const here = (/** @type {string} */ capability) => schoolsWhere(capability).some((/** @type {any} */ s) => s.id === p.match.schoolId);
  return here("transport.read") ? <Read {...p} books={here("transport.manage")}/> : null;
}

/** @param {Parameters<typeof BusStillBooked>[0] & { books: boolean }} p */
function Read({ match, role, start, saved = false, onNav = null, books }) {
  const { rows, loading, error, disabled } = useLive("trips", role, 0, { matchId: match.id });
  if (loading || disabled) return null;
  const booked = stillBooked(rows, match.schoolId);
  if (!booked.length && !error) return null;
  const them = booked.length > 1 ? "them" : "it";
  const said = error ? `${couldNotRead("the bus")}. If one is booked, it keeps its old times.` : `${stillBookedWords(booked, start)}.`;
  const next = saved
    ? (books ? "" : ` Tell the transport coordinator or the school office: they change ${them}.`)
    : (books ? ` Change ${them} too.` : ` Ask the transport coordinator or the school office to change ${them} too.`);
  const open = () => { const note = fixFor("bus", { matchId: match.id }); if (note) requestFix(note); onNav?.("logistics", "transport"); };
  return (
    <div data-testid={saved ? "bus-after-move" : "bus-before-move"} style={{ display: "grid", gap: "8px", justifyItems: "start", marginBottom: "10px" }}>
      <p role="status" style={{ fontFamily: D.body, fontSize: "14px", lineHeight: 1.45, color: D.textPrimary, margin: 0 }}>{saved ? "Saved. " : ""}{said}{next}</p>
      {saved && books && onNav && <Btn data-testid="bus-after-move-open" onClick={open}>Change the bus</Btn>}
    </div>
  );
}
