import { useCallback, useEffect, useId, useState } from "react";
import { D } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { saDate } from "../lib/saTime.js";
import { onStep, whoIsAsked } from "../lib/secondStep.js";
import { isOwner } from "../lib/phoneStep.js";
import { StepButton, StepSaid } from "../ui/stepAsk.jsx";

const P = () => ({ margin: 0, fontFamily: D.body, fontSize: "13px", lineHeight: 1.55, color: D.textPrimary });

/** The owner's switch for staying signed in (db/220), on the Platform page. The server says whether he may, and it is pressed twice: once to see what it does, once to do it. */
export function StaySwitch() {
  const id = useId(), owner = isOwner(/** @type {any} */ (whoIsAsked().assignments));
  const [now, setNow] = useState(/** @type {{ on: boolean, since: string | null, phones: number } | null} */ (null));
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState(""), [done, setDone] = useState(""), [failed, setFailed] = useState(false);
  const read = useCallback(() => api("/api/stay-signed-in").then((r) => { setNow(r); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => { if (owner) read(); }, [owner, read]);
  useEffect(() => onStep((n) => { if (n === "passed") setSaid(""); }), []);
  if (!owner || (!now && !failed)) return null;
  const turn = async () => {
    if (busy || !now) return;
    setBusy(true); setSaid(""); setDone("");
    try {
      const r = await api("/api/stay-signed-in", { method: "POST", body: { on: !now.on } });
      setDone(r.on ? "It is on. People are kept from their next sign-in." : "It is off. Everybody is signed out within 30 minutes."); setSure(false);
    } catch (/** @type {any} */ e) {
      setSaid(e?.code === "second_step_needed" ? "Touch your own phone first, then press it again." : e?.detail ?? "Nothing was changed. SCRBRD did not answer.");
    }
    await read(); setBusy(false);
  };
  return (
    <section aria-labelledby={id} data-testid="platform-part-stay" data-on={now?.on}
      style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "14px 16px", minWidth: 0, display: "grid", gap: "12px" }}>
      <h3 id={id} style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: 0 }}>Staying signed in</h3>
      {!now ? <><p style={P()} role="alert">Could not read whether it is on.</p><span><StepButton onClick={read} testId="stay-again">Try again</StepButton></span></> : <>
        <p style={P()} data-testid="stay-state">{now.on ? `On${now.since ? ` since ${saDate(now.since)}` : ""}. ${now.phones === 1 ? "1 device is" : `${now.phones} devices are`} kept signed in.` : "Off. Everybody signs in again after 30 minutes, or a refresh."}</p>
        <p style={P()}>{now.on ? "Turning it off signs everybody out within 30 minutes. Nobody's pad stops scoring."
          : "On, a phone somebody says is theirs stays signed in: a parent or pupil for 30 days after last opening SCRBRD, a coach or scorer for 14, and staff with private records for 12 hours, only where the touch is on."}</p>
        <span style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {!sure ? <StepButton testId="stay-turn" onClick={() => { setSure(true); setDone(""); setSaid(""); }}>{now.on ? "Turn it off" : "Turn it on"}</StepButton> : <>
            <StepButton first busy={busy} testId="stay-sure" onClick={turn}>{now.on ? "Yes, turn it off" : "Yes, turn it on"}</StepButton>
            <StepButton testId="stay-leave" onClick={() => { setSure(false); setSaid(""); }}>Leave it as it is</StepButton></>}
        </span>
      </>}
      {done && <p role="status" data-testid="stay-done" style={P()}>{done}</p>}
      <StepSaid testId="stay-said">{said}</StepSaid>
    </section>
  );
}
