import { useCallback, useEffect, useId, useState } from "react";
import { D } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { humanWhen } from "../lib/format.js";
import { schoolDecideWords } from "../lib/schoolAsk.js";
import {
  MISTAKE, NO_DSO, OFFICE_WORDS, PHONED_KEPT, PHONED_LABEL, PHONE_WORDS, PROVINCES, STARTS_WORDS, acceptWords, accountWords, addedWords, codeWords, fieldWords, stillToAdd,
} from "../lib/schoolAdd.js";
import { Modal } from "../ui/primitives.jsx";
import { StepSaid } from "../ui/stepAsk.jsx";
import { PhoneFirst, PhoneReady, usePhoneFirst } from "./phoneFirst.jsx";
import { FormBtn, IssuedCodeModal, SelectField, TextField, issuedFrom } from "./enrol.jsx";

// ══════════════════════════════════════════════════════
//  A SCHOOL ASKED FOR BECOMES A SCHOOL  (db/241)
//
//  The owner's alone, on his own phone, just touched. The server decides all of
//  it; this is the form, the refusals in words, and what comes after: the code
//  once, and the schools whose office has not signed in yet, so a code that was
//  lost or has run out is seen here and given again.
// ══════════════════════════════════════════════════════
const P = () => ({ margin: "0 0 12px", fontFamily: D.body, fontSize: "13px", lineHeight: 1.55, color: D.textSecondary });
const H = () => ({ margin: "4px 0 6px", fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary });

/**
 * @param {{ request: { id: string, schoolName: string, town: string }, onClose: () => void, onAdded: (r: any) => void, onHere: () => void }} p
 */
export function AcceptSheet({ request, onClose, onAdded, onHere }) {
  const tick = useId();
  const [f, setF] = useState({ name: request.schoolName, province: "", number: "", phoned: false, officeName: "", officeEmail: "" });
  const [here, setHere] = useState(/** @type {{ id: string, name: string, province: string | null }[]} */ ([]));
  const [whose, setWhose] = useState(/** @type {{ id: string, name: string } | null} */ (null));
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(""), phone = usePhoneFirst("accept-send");
  const set = (/** @type {string} */ k) => (/** @type {any} */ v) => { setF((p) => ({ ...p, [k]: v })); if (k === "name") { setHere([]); setOthers([]); } if (k.startsWith("office")) setWhose(null); };
  useEffect(() => { if (phone.ready) setSaid(""); }, [phone.ready]);

  const [others, setOthers] = useState(/** @type {string[]} */ ([]));
  const send = async (/** @type {string[]} */ notThese = others, /** @type {string | undefined} */ person = undefined) => {
    if (busy) return;
    const lack = stillToAdd(f);
    if (lack) { setSaid(fieldWords(lack)); return; }
    setBusy(true); setSaid(""); phone.ask(); setOthers(notThese);
    try {
      onAdded(await api(`/api/school-requests/${request.id}/accept`, { method: "POST", body: { ...f, notThese, person } }));
      return;
    } catch (/** @type {any} */ e) {
      setHere(e?.code === "seems_here" ? (Array.isArray(e?.detail) ? e.detail : []) : []);
      setWhose(e?.code === "account_here" ? e.detail : null);
      phone.ask(e);
      setSaid(acceptWords(e));
    }
    setBusy(false);
  };
  // It is that school: the person who asked is told it is here, and nothing is made.
  const same = async () => {
    setBusy(true); setSaid("");
    try { await api(`/api/school-requests/${request.id}/decide`, { method: "POST", body: { state: "added" } }); onHere(); return; }
    catch (e) { setSaid(schoolDecideWords(e)); }
    setBusy(false);
  };

  return (
    <Modal title="Add this school" onClose={onClose}>
      <div data-testid="school-accept">
        <p style={P()}>Asked for as {request.schoolName}, {request.town}. Put the name right if it needs it: everybody will read it.</p>
        <TextField label="The school's name" value={f.name} onChange={set("name")} maxLength={80} autoComplete="off" data-testid="accept-name"/>
        <SelectField label="Province" value={f.province} onChange={set("province")} data-testid="accept-province"
          options={[{ value: "", label: "Choose a province…" }, ...PROVINCES.map((p) => ({ value: p, label: p }))]}/>
        <h3 style={H()}>Phone the school</h3>
        <p style={P()} data-testid="accept-phone-words">{PHONE_WORDS}</p>
        <TextField label="The number you rang" type="tel" value={f.number} onChange={set("number")} maxLength={24} autoComplete="off" data-testid="accept-number"/>
        <label htmlFor={tick} style={{ display: "flex", alignItems: "flex-start", gap: "10px", minHeight: "44px", cursor: "pointer", padding: "4px 0 12px", fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textPrimary }}>
          <input id={tick} type="checkbox" checked={f.phoned} onChange={(e) => set("phoned")(e.target.checked)} data-testid="accept-phoned" style={{ width: "22px", height: "22px", flexShrink: 0 }}/>
          <span>{PHONED_LABEL} <span style={{ color: D.textMuted }}>{PHONED_KEPT}</span></span>
        </label>
        <h3 style={H()}>Its first office person</h3>
        <p style={P()}>{OFFICE_WORDS}</p>
        <TextField label="Full name" value={f.officeName} onChange={set("officeName")} maxLength={80} autoComplete="off" data-testid="accept-office-name"/>
        <TextField label="Email" type="email" value={f.officeEmail} onChange={set("officeEmail")} maxLength={200} autoComplete="off" data-testid="accept-office-email"/>
        <p style={P()} data-testid="accept-starts">{STARTS_WORDS}</p>
        <StepSaid testId="accept-said">{said}</StepSaid>
        {phone.open && <div style={{ margin: "12px 0" }}><PhoneFirst testId="accept-first" back="Add the school"/></div>}
        <PhoneReady on={phone.ready}>Add the school</PhoneReady>
        {here.length > 0 && (
          <div data-testid="accept-here" style={{ margin: "12px 0", padding: "12px", border: `1px solid ${D.borderMed}`, borderRadius: D.md, display: "grid", gap: "10px" }}>
            {here.map((s) => <div key={s.id} style={{ fontFamily: D.body, fontSize: "14px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{s.name}{s.province ? `, ${s.province}` : ""}</div>)}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <FormBtn variant="ghost" onClick={same} disabled={busy} data-testid="accept-same">It is the same school: tell them it's here</FormBtn>
              <FormBtn variant="ghost" onClick={() => send(here.map((s) => s.id))} disabled={busy} data-testid="accept-another">It is another school: add it</FormBtn>
            </div>
            <p style={{ ...P(), margin: 0 }}>If it is another, put the town in its name first, so people can tell the two apart.</p>
          </div>
        )}
        {whose && (
          <div data-testid="accept-whose" style={{ margin: "12px 0", padding: "12px", border: `1px solid ${D.borderMed}`, borderRadius: D.md, display: "grid", gap: "10px" }}>
            <p style={{ ...P(), margin: 0, fontSize: "14px", color: D.textPrimary, overflowWrap: "anywhere" }}>{accountWords(f.officeName, whose.name)}</p>
            <span><FormBtn variant="ghost" onClick={() => send(others, whose.id)} disabled={busy} data-testid="accept-yes-person">Yes, this is the person: add the school</FormBtn></span>
          </div>
        )}
        <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", flexWrap: "wrap", marginTop: "14px" }}>
          <FormBtn variant="ghost" onClick={onClose}>Cancel</FormBtn>
          {here.length === 0 && !whose && <FormBtn variant={phone.open ? "ghost" : "primary"} onClick={() => send()} disabled={busy} data-testid="accept-send">{busy ? "Adding…" : "Add the school"}</FormBtn>}
        </div>
      </div>
    </Modal>
  );
}

/** What came of it: the code once, or that no code is needed. @param {{ result: any, onClose: () => void }} p */
export function AddedSheet({ result, onClose }) {
  if (result.code) return <IssuedCodeModal issued={issuedFrom(result, result.officeName)} onClose={onClose}/>;
  return <Modal title={result.already ? "Added already" : "The school is added"} onClose={onClose}>
    <p style={P()} data-testid="accept-added">{addedWords(result)}</p>
    <FormBtn onClick={onClose}>Done</FormBtn>
  </Modal>;
}

/** The schools added, whose office has not signed in yet. The server answers nobody but the owner. @param {{ nudge: number }} p */
export function SchoolStarts({ nudge }) {
  const id = useId();
  const [rows, setRows] = useState(/** @type {any[]} */ ([])), [issued, setIssued] = useState(/** @type {any} */ (null)), [said, setSaid] = useState(""), [busy, setBusy] = useState("");
  const read = useCallback(() => api("/api/platform/school-starts").then((r) => setRows(r?.rows ?? []), () => {}), []);
  useEffect(() => { void read(); }, [read, nudge]);
  if (!rows.length && !issued) return null;
  const again = async (/** @type {any} */ s) => {
    if (busy) return;
    setBusy(s.schoolId); setSaid("");
    try { setIssued({ ...(await api("/api/auth/invite", { method: "POST", body: { userId: s.officeId } })), name: s.officeName }); await read(); }
    catch (/** @type {any} */ e) { setSaid(e?.status == null ? "Could not reach SCRBRD. No code was made." : "No code was made. Touch your own phone on Today, then try again."); }
    setBusy("");
  };
  return (
    <section aria-labelledby={id} data-testid="school-starts" style={{ border: `1px solid ${D.border}`, borderRadius: D.lg, background: D.surf1, padding: "14px", marginBottom: "10px" }}>
      <h4 id={id} style={{ ...H(), margin: "0 0 4px" }}>Added, and nobody has signed in yet</h4>
      {rows.map((s) => (
        <div key={s.schoolId} data-testid={`school-start-${s.schoolId}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px", padding: "8px 0", borderTop: `1px solid ${D.border}` }}>
          <div style={{ flex: "1 1 200px", minWidth: 0, fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textSecondary, overflowWrap: "anywhere" }}>
            <strong style={{ color: D.textPrimary }}>{s.schoolName}</strong><br/>{s.officeName}, {s.officeEmail}<br/>{codeWords(s, (iso) => humanWhen(iso))} You rang {s.number}.{s.noDso ? ` ${NO_DSO}` : ""}
          </div>
          {!s.ownSignin && <FormBtn variant="ghost" onClick={() => again(s)} disabled={busy === s.schoolId} data-testid={`school-start-code-${s.schoolId}`}>Give a new code</FormBtn>}
        </div>
      ))}
      <StepSaid testId="school-starts-said">{said}</StepSaid>
      <p style={{ ...P(), margin: "8px 0 0" }}>{MISTAKE}</p>
      {issued && <IssuedCodeModal issued={issued} onClose={() => setIssued(null)}/>}
    </section>
  );
}
