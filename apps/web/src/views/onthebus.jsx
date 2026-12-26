// @ts-check
/**
 * WHO IS ON THE BUS, and who to ring for each: trip_contacts() (db/116) as it
 * answers this reader. The driver of that bus from the day before to the day
 * after, the transport coordinator on the day, and whoever may ring for the boy
 * anyway. The boys are the match's team sheet at the school whose bus it is, so
 * the coach or team manager who picks the side is who puts the list right.
 *
 * Every read of the numbers is logged, so nothing is asked until the button is
 * pressed. trip_manifest_state() (db/229) says why there is no list: a word, two
 * counts and a day. Nothing here decides who may read it.
 */
import { useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { humanDay } from "../lib/format.js";
import { useLive } from "../lib/live.js";
import { Btn } from "../ui/primitives.jsx";
import { Icon } from "../ui/icons.jsx";

const line = () => ({ margin: "8px 0 0", fontFamily: D.body, fontSize: "14px", color: D.textSecondary, lineHeight: 1.45 });

/** @param {{ state?: string, opensOn?: string | null } | null} s */
const WHY = (s) => ({
  no_sheet: "There is no list of who is on this bus yet. It is made when the side's coach or team manager picks the team for this match.",
  not_yet: `The list opens to you ${s?.opensOn ? `on ${humanDay(s.opensOn)}` : "nearer the day"}.`,
  over: "The trip is over, so the list is closed to you again.",
  cancelled: "This trip was called off.",
}[s?.state ?? ""] ?? "The boys on this bus are the match's team sheet. Who to ring for each isn't shown to this account.");

/** @param {{ trip: any, role: string }} p */
function BusList({ trip, role }) {
  const [nonce, setNonce] = useState(0);
  const why = useLive("trip_manifest_state", role, nonce, { tripId: trip.id });
  const s = why.rows[0] ?? null;
  if (why.loading) return <p role="status" style={line()}>Reading the list…</p>;
  if (why.error) {
    return (
      <div role="alert" data-testid="bus-list-unread">
        <p style={line()}>The list couldn't be read just now. That doesn't mean the bus is empty.</p>
        <Btn size="sm" variant="ghost" onClick={() => setNonce((n) => n + 1)}>Try again</Btn>
      </div>
    );
  }
  if (s?.state !== "open") return <p data-testid="bus-list-why" style={line()}>{WHY(s)}</p>;
  return <BusNames trip={trip} role={role} sheet={s}/>;
}

/** @param {{ trip: any, role: string, sheet: any }} p */
function BusNames({ trip, role, sheet }) {
  const [nonce, setNonce] = useState(0);
  const { rows, loading, error } = useLive("trip_contacts", role, nonce, { tripId: trip.id });
  if (loading) return <p role="status" style={line()}>Reading the list…</p>;
  if (error) {
    return (
      <div role="alert" data-testid="bus-list-unread">
        <p style={line()}>The list couldn't be read just now. That doesn't mean the bus is empty.</p>
        <Btn size="sm" variant="ghost" onClick={() => setNonce((n) => n + 1)}>Try again</Btn>
      </div>
    );
  }
  /** @type {Map<string, { name: string, ring: any[] }>} */
  const boys = new Map();
  for (const c of rows) {
    if (!boys.has(c.playerId)) boys.set(c.playerId, { name: c.playerName, ring: [] });
    boys.get(c.playerId)?.ring.push(c);
  }
  return (
    <div data-testid="bus-list" style={{ marginTop: "8px" }}>
      <p style={line()}>{sheet.onSheet === 1 ? "1 boy is" : `${sheet.onSheet} boys are`} on the team sheet. The coach or team manager puts it right.</p>
      {sheet.nobodyToRing > 0 && (
        <p data-testid="bus-list-nobody" style={{ ...line(), color: textOn(D.amber) }}>
          {sheet.nobodyToRing === 1 ? "1 of them has nobody recorded to ring, so he isn't named below." : `${sheet.nobodyToRing} of them have nobody recorded to ring, so they aren't named below.`} The school office adds a number.
        </p>
      )}
      <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0 }}>
        {[...boys].map(([id, b]) => (
          <li key={id} data-testid="bus-boy" style={{ padding: "8px 0", borderTop: `1px solid ${D.border}` }}>
            <div style={{ fontFamily: D.body, fontSize: "15px", fontWeight: 600, color: D.textPrimary }}>{b.name}</div>
            {b.ring.map((c, i) => (
              <div key={i} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: "10px" }}>
                <span style={{ fontFamily: D.body, fontSize: "13px", color: D.textSecondary }}>{c.name}{c.relationship ? `, ${c.relationship}` : ""}</span>
                {[c.phone, c.phoneAlt].filter(Boolean).map((n) => (
                  <a key={n} href={`tel:${String(n).replace(/[^+\d]/g, "")}`} aria-label={`Ring ${c.name} for ${b.name}, ${n}`}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px", minHeight: "44px", fontFamily: D.mono, fontSize: "14px", color: textOn(D.sky) }}>
                    <Icon name="phone"/> {n}
                  </a>
                ))}
                {c.note && <span style={{ flexBasis: "100%", fontFamily: D.body, fontSize: "13px", color: D.textMuted }}>{c.note}</span>}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The button, and the list under it once it is pressed. @param {{ trip: any, role: string }} p */
export function WhoIsOnTheBus({ trip, role }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid={`bus-who-${trip.id}`} style={{ marginTop: "10px" }}>
      <Btn variant="ghost" aria-expanded={open} data-testid="bus-who" onClick={() => setOpen((o) => !o)}>
        <Icon name="clipboard-list"/> {open ? "Close the list" : "Who is on the bus"}
      </Btn>
      {open && <BusList trip={trip} role={role}/>}
    </div>
  );
}
