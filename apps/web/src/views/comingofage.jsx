import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { useEffect, useState } from "react";
import { D, T, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { schoolsWhere } from "../lib/session.js";
import { BIRTH_DATE_MESSAGE } from "@scrbrd/policy/date-of-birth";
import { comingOfAgeLine, comingOfAgeWritten } from "../lib/comingOfAge.js";

/**
 * "Coming of age" (db/173; Kameel, 25 Nov 2026, Q2): the boys at the school
 * who are 18, or will be within 60 days, on a date nobody at the school
 * office wrote or confirmed. One action each, "Confirm his date", after the
 * office has checked it against the school's register.
 *
 *   GET  /api/schools/:id/coming-of-age            (the office alone)
 *   POST /api/players/:id/date-of-birth/confirm
 *
 * Drawn for the office (the three capabilities of db/172's
 * player_born_office(), which the server asks again). Floors: 12px text, 44px taps.
 */

const sub = () => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textSecondary });

function SchoolComingOfAge({ school }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  const [note, setNote] = useState(/** @type {{ bad: boolean, text: string } | null} */ (null));
  const [kept, setKept] = useState(/** @type {import("../lib/secondStep.js").SecondStep | null} */ (null));
  const read = () => api(`/api/schools/${encodeURIComponent(school.id)}/coming-of-age`).then((r) => { setKept(isCovered(r) ? stepOf(r) : null); return r?.rows ?? []; });
  useEffect(() => {
    let off = false;
    read()
      .then((rs) => { if (!off) setRows(rs); })
      // Refused (not this school's office): nothing is drawn for it.
      .catch((e) => { if (!off) { setKept(stepNeeded(e)); setRows(/** @type {any} */ (stepNeeded(e) ? [] : "refused")); } });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school.id]);
  const confirm = async (/** @type {any} */ r) => {
    setBusy(r.playerId); setNote(null);
    /** @type {{ bad: boolean, text: string }} */
    let said;
    try {
      await api(`/api/players/${encodeURIComponent(r.playerId)}/date-of-birth/confirm`, { method: "POST", body: {} });
      said = { bad: false, text: `Confirmed ${r.fullName}'s date of birth.` };
    } catch (e) {
      const code = /** @type {any} */ (e)?.code;
      said = { bad: true, text: BIRTH_DATE_MESSAGE[code] ?? "The date could not be confirmed. Try again." };
    }
    // The list is read again before anything is said, so the words and the
    // list agree: a confirmed boy is gone by the time "Confirmed" shows.
    try { setRows(await read()); }
    catch { if (!said.bad) setRows((rs) => (Array.isArray(rs) ? rs.filter((x) => x.playerId !== r.playerId) : rs)); }
    setNote(said); setBusy(null);
  };
  if (rows === /** @type {any} */ ("refused")) return null;
  const list = rows ?? [];
  return (
    <div data-testid="coming-of-age-school" data-school={school.id} style={{ marginTop: "8px" }}>
      {rows === null && <div style={sub()}>Reading the list…</div>}
      {kept && <Covered step={kept} compact onRetry={() => { read().then(setRows, () => {}); }} testId="coming-of-age-covered"/>}
      {rows !== null && !kept && list.length === 0 && <div data-testid="coming-of-age-none" style={sub()}>No date of birth waits to be confirmed.</div>}
      {list.length > 0 && (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: "8px" }}>
          {list.map((r) => (
            <li key={r.playerId} data-testid="coming-of-age-row" data-player={r.playerId}
                style={{ display: "flex", gap: "10px", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap",
                         padding: "10px 12px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf2 }}>
              <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                <div style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary, overflowWrap: "anywhere" }}>{comingOfAgeLine(r)}</div>
                <div style={sub()}>{comingOfAgeWritten(r)}</div>
              </div>
              <button type="button" className="pressBtn" disabled={busy === r.playerId} onClick={() => confirm(r)}
                data-testid="coming-of-age-confirm"
                style={{ minHeight: "44px", padding: "10px 16px", borderRadius: D.pill, border: "1px solid transparent",
                         background: T.light.action, color: T.light.actionInk, fontFamily: D.head, fontSize: "13px", fontWeight: 700,
                         cursor: busy === r.playerId ? "not-allowed" : "pointer", opacity: busy === r.playerId ? 0.5 : 1 }}>
                {busy === r.playerId ? "Confirming…" : "Confirm his date"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && <div role={note.bad ? "alert" : "status"} data-testid="coming-of-age-said"
                    style={{ ...sub(), marginTop: "8px", color: note.bad ? textOn(D.rose) : D.textPrimary }}>{note.text}</div>}
    </div>
  );
}

/** The panel: one list per school where this person is the office. */
export function ComingOfAgePanel() {
  const schools = schoolsWhere("player.identity.read");
  if (schools.length === 0) return null;
  return (
    <section data-testid="coming-of-age" aria-labelledby="coming-of-age-h"
      style={{ marginBottom: "16px", padding: "16px", borderRadius: D.lg, border: `1px solid ${D.border}`, background: D.surf1 }}>
      <h2 id="coming-of-age-h" style={{ margin: 0, fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>Coming of age</h2>
      <div style={{ ...sub(), margin: "3px 0 6px", maxWidth: "62ch" }}>
        Boys who are 18, or will be within 60 days, on a date nobody at the office has checked. At 18 a boy&apos;s own sign-in is his, with nobody asked. Check each date against the register, then confirm it.
      </div>
      {schools.map((s) => (
        <div key={s.id}>
          {schools.length > 1 && <div style={{ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary, marginTop: "10px" }}>{s.name}</div>}
          <SchoolComingOfAge school={s}/>
        </div>
      ))}
    </section>
  );
}
