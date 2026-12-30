import { useCallback, useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { dayWords } from "../lib/pupilClaim.js";
import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Btn } from "../ui/primitives.jsx";
import { Covered } from "../ui/covered.jsx";

// ══════════════════════════════════════════════════════
//  A PARENT WHO WORKS AT THE SCHOOL  (db/252; Kameel, 30 Dec 2026)
//
//  Somebody at the school linked a coach, a teacher or a volunteer to a boy by
//  hand. The safeguarding officer says yes too, or the principal where there is
//  none or she made the link. Until then that adult reads nothing of the boy as
//  a parent. It is drawn under its own row on Today, where SCRBRD asks for it.
// ══════════════════════════════════════════════════════

/** @param {{ school: string }} p */
export function SecondPerson({ school }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null)), [step, setStep] = useState(/** @type {any} */ (null)), [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(/** @type {string | null} */ (null));
  const [said, setSaid] = useState(/** @type {{ ok: boolean, words: string } | null} */ (null));
  const read = useCallback(() => api("/api/parent-links-second").then((r) => { setRows((r?.rows ?? []).filter((/** @type {any} */ x) => x.schoolId === school)); setStep(isCovered(r) ? stepOf(r) : null); setFailed(false); },
    (e) => { const s = stepNeeded(e); setStep(s); setFailed(!s); }), [school]);
  useEffect(() => { read(); }, [read]);
  const line = { ...T.role.body, color: T.content.secondary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") };
  const say = async (/** @type {any} */ r, /** @type {boolean} */ yes) => {
    if (busy) return;
    setBusy(true); setSaid(null);
    try {
      await api(`/api/parent-links-second/${r.id}`, { method: "POST", body: { yes } });
      setSaid({ ok: true, words: yes ? `Confirmed. ${r.parent} is ${r.player}'s parent on SCRBRD, and his other parents are told.` : `Not confirmed. ${r.parent} is not linked to ${r.player}, and the office is told.` });
      setSure(null); await read();
    } catch (/** @type {any} */ e) { setSaid({ ok: false, words: stepNeeded(e) ? "Touch your phone first, then say it again. Nothing was changed." : e?.detail ?? "That did not go through. Nothing was changed." }); }
    setBusy(false);
  };
  if (step) return <Covered step={step} compact onRetry={read} testId="second-person-covered"/>;
  return (
    <div data-testid="second-person" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md }}>
      {said && <p role={said.ok ? "status" : "alert"} data-testid="second-person-said" style={{ ...line, color: said.ok ? T.content.primary : T.semantic.criticalText }}>{said.words}</p>}
      {failed && <div style={{ display: "grid", gap: T.space.sm, justifyItems: "start" }}><p role="alert" style={line}>Couldn&apos;t read who is waiting.</p><Btn size="sm" variant="ghost" onClick={read}>Try again</Btn></div>}
      {rows === null && !failed && <p role="status" style={line}>Reading who is waiting…</p>}
      {rows?.map((r) => (
        <div key={r.id} data-testid="second-person-row" style={{ display: "grid", gap: T.space.sm, padding: T.space.md, border: `1px solid ${T.line.strong}`, borderRadius: T.radius.md, background: T.surface.raised }}>
          <p style={{ ...line, ...T.role.title.md, color: T.content.primary }}>Is {r.parent} a parent of {r.player}?</p>
          <p style={line}>{r.player}{r.team ? `, ${r.team}` : ""}. {r.parent} signs in as {r.address}{r.worksAs.length ? ` and is here as ${r.worksAs.join(", ")}` : ""}. Linked by {r.madeBy} on {dayWords(r.madeOn)}.</p>
          <p style={line}>{sure === r.id ? "The link ends, and the office is told that you did not confirm it." : "Check it against the school's own file. A yes opens what any parent reads: his health details, whom to ring, his matches."}</p>
          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
            {sure === r.id ? <>
              <Btn data-testid="second-person-no-yes" disabled={busy} onClick={() => say(r, false)}>No, end it</Btn>
              <Btn variant="ghost" disabled={busy} onClick={() => setSure(null)}>Go back</Btn>
            </> : <>
              <Btn data-testid="second-person-yes" disabled={busy} onClick={() => say(r, true)}>{busy ? "Working…" : "Yes, a parent"}</Btn>
              <Btn variant="ghost" data-testid="second-person-no" disabled={busy} onClick={() => { setSaid(null); setSure(r.id); }}>No</Btn>
            </>}
          </div>
        </div>
      ))}
    </div>
  );
}
