/**
 * The clearance register, and a check recorded or put right on it (Kameel, 25
 * Dec 2026: a slip is put right where the person stands), on People.
 *
 * Who is on it and each word are the server's (clearance_register()). Recording
 * is offered where this person holds clearance.manage at the school, and never on
 * their own row; the table's own policy and trigger decide again. What is recorded is that somebody saw the document,
 * with its dates and number: never the document, and never a picture of it.
 *
 * A recorded check is never edited. Putting one right records the right one
 * FIRST and then takes the wrong one off: a first police clearance must be under
 * six months old, and a renewal is known by the one still standing.
 */
import { useState } from "react";
import { ROLES } from "../../design/roles.js";
import { T, themed } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { humanDay } from "../../lib/format.js";
import { useLive } from "../../lib/live.js";
import { saDate } from "../../lib/saTime.js";
import { profile, schoolsWhere } from "../../lib/session.js";
import { Badge, Btn, Card, EmptyState, Input, Select } from "../../ui/primitives.jsx";

// One word per check, the server's word, in the server's order: the gaps
// first. Nothing here derives a status from a date. The tones are text-safe
// halves (criticalText, not critical, which is fill only).
const STATUS_TONE = themed(() => ({ missing: T.semantic.criticalText, expired: T.semantic.criticalText,
                                    revoked: T.semantic.warning, expiring: T.semantic.warning, current: T.semantic.positive }));
const WORD = { missing: "missing", expired: "expired", revoked: "taken off", expiring: "runs out soon", current: "current" };
// What the register now asks, in the office's words (K4, db/56). The rule
// itself is the database's: a record that breaks it is refused with a
// sentence naming the date it should have carried.
const CSA_RULE = "CSA's Safeguarding Policy: a police clearance, the Children's Act register and the "
  + "Sexual Offences Register for every adult who works with children, each renewed within 24 months "
  + "(a first police clearance no older than six months); the Safeguarding Awareness Certificate every "
  + "year; and the signed acknowledgement. A check recorded before these rules stays current until its own date.";

const OWN = "Somebody else records yours: the principal, the director of sport, the safeguarding officer or a colleague at the office.";
// A parent who offers to drive (db/230): on it only for whoever may write it.
const roleWords = (r) => (r === "guardian" ? "Parent who offers lifts" : ROLES[r]?.label ?? r);
const row = { display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" };
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);
const refusal = (e) => {
  if (e?.code === "invalid_clearance") return /^new row/.test(e.detail ?? "") ? "Those dates can't be right. A check runs five years at most." : `Not recorded: ${e.detail}.`;
  if (e?.code === "reference_invalid") return "The number on it is 3 to 60 characters. Leave it empty if there is none.";
  if (e?.code === "gone") return "It wasn't taken off. Close this and open it again to see what is on record.";
  if (e?.code === "own_clearance") return e.detail || OWN;
  if (e?.code === "not_permitted") return "You can't record checks at this school.";
  return "Not saved. Check your signal and try again.";
};

/** How many people a phone's register opens on; the rest are one tap away. */
const FIRST = 6;
const chase = (p) => p.checks.filter((c) => c.status !== "current").length;

/** `fold`: a phone opens on those with something to chase, the most first; `found`: a search is on, and the rows are its. */
export function ClearanceRegister({ rows, role, onDone, fold = false, found = false }) {
  const [open, setOpen] = useState(true);
  const [everybody, setEverybody] = useState(false);
  const [who, setWho] = useState(null);
  const byPerson = new Map();
  for (const r of rows) {
    const p = byPerson.get(r.personId) ?? { id: r.personId, name: r.name, school: r.school, roles: [], checks: [] };
    if (!p.roles.includes(r.role)) p.roles.push(r.role);
    if (!p.checks.some((c) => c.kind === r.kind)) p.checks.push(r);   // two roles may ask for the same check
    byPerson.set(r.personId, p);
  }
  const people = [...byPerson.values()];
  const gaps = people.reduce((n, p) => n + chase(p), 0);
  const me = profile()?.user?.id;
  const may = new Set(schoolsWhere("clearance.manage").map((s) => s.id));
  // Whoever is open stays in sight when his last gap is closed.
  const shown = !fold || everybody || found ? people
    : [...people].sort((a, b) => chase(b) - chase(a)).filter((p, i) => (chase(p) > 0 && i < FIRST) || p.id === who);
  const rule = <p data-testid="clearance-rule" style={{ ...T.role.body, color: T.content.secondary, margin: `${fold ? T.space.md : 0} 0 ${T.space.md}`, maxWidth: "72ch" }}>{CSA_RULE}</p>;
  return (
    <Card sx={{ padding: T.space.lg, marginBottom: T.space.xl }} data-testid="clearance-register">
      <div style={{ display: "flex", alignItems: "center", gap: T.space.md, marginBottom: open ? T.space.md : 0, flexWrap: "wrap" }}>
        <div style={{ ...T.role.title.md, color: T.content.primary }}>Clearance register</div>
        <Badge color={gaps ? T.semantic.criticalText : T.semantic.positive}>{gaps ? `${gaps} to chase` : "all current"}</Badge>
        <button type="button" onClick={() => setOpen(!open)} className="pressBtn" aria-expanded={open}
          style={{ marginLeft: "auto", minHeight: `${T.floor.target}px`, minWidth: `${T.floor.target}px`, padding: `0 ${T.space.md}`,
                   background: "none", border: "none", cursor: "pointer", color: T.content.secondary, ...T.role.label }}>{open ? "Hide" : "Show"}</button>
      </div>
      {open && (
        <>
          {!fold && rule}
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {shown.length === 0 && <li style={{ ...T.role.body, color: T.content.secondary }}>{found ? "Nobody on the register has that name." : "Every check on the register is current."}</li>}
            {shown.map((p) => (
              <li key={p.id} data-testid={`clearance-row-${p.id}`} style={{ borderTop: `1px solid ${T.line.normal}`, padding: `${T.space.md} 0` }}>
                <div style={{ display: "flex", gap: T.space.md, flexWrap: "wrap", alignItems: "center", marginBottom: T.space.sm }}>
                  <span style={{ flex: "1 1 180px", minWidth: 0, overflowWrap: "anywhere" }}>
                    <span style={{ ...T.role.body, color: T.content.primary, fontWeight: 600 }}>{p.name}</span>
                    <span style={{ ...T.role.body, color: T.content.secondary }}> · {p.roles.map(roleWords).join(", ")}</span>
                  </span>
                  {may.has(p.school) && p.id !== me && (
                    <Btn variant="ghost" data-testid={`clearance-open-${p.id}`} aria-expanded={who === p.id}
                         onClick={() => setWho(who === p.id ? null : p.id)}>{who === p.id ? "Close" : "Record or correct"}</Btn>
                  )}
                </div>
                {may.has(p.school) && p.id === me && (
                  <p data-testid="clearance-own" style={{ ...T.role.body, color: T.content.secondary, margin: `0 0 ${T.space.sm}` }}>{OWN}</p>
                )}
                <div style={{ display: "flex", gap: T.space.xs, flexWrap: "wrap" }}>
                  {p.checks.map((c) => (
                    <span key={c.kind} data-testid={`clearance-check-${p.id}-${c.kind}`}
                      style={{ display: "inline-flex", gap: T.space.xs, alignItems: "baseline", flexWrap: "wrap", padding: `${T.space.xs} ${T.space.sm}`, borderRadius: T.radius.md,
                               border: `1px solid ${STATUS_TONE[c.status]}`, color: T.content.primary, fontSize: `${T.floor.read}px`, lineHeight: 1.4 }}>
                      {cap(c.kindLabel)}
                      <span style={{ color: STATUS_TONE[c.status], fontWeight: 700 }}>
                        {WORD[c.status] ?? c.status}{c.expiresOn ? ` · ${humanDay(c.expiresOn)}` : ""}
                      </span>
                    </span>
                  ))}
                </div>
                {who === p.id && <OnePerson key={p.id} person={p} role={role} onDone={onDone}/>}
              </li>
            ))}
          </ul>
          {shown.length < people.length && (
            <Btn variant="ghost" data-testid="clearance-everybody" onClick={() => setEverybody(true)}>Show everybody on the register ({people.length})</Btn>
          )}
          {/* On a phone the people come before the rule they are held to. */}
          {fold && rule}
        </>
      )}
    </Card>
  );
}

const EMPTY = { kind: "", issuedOn: "", expiresOn: "", reference: "" };

/** One adult: what is on record, what is wrong with it, and one more recorded. */
function OnePerson({ person, role, onDone }) {
  const [nonce, setNonce] = useState(0);
  const held = useLive("clearances", role, nonce, { personId: person.id });
  const [f, setF] = useState({ ...EMPTY, kind: person.checks.find((c) => c.status !== "current")?.kind ?? person.checks[0].kind });
  const [fixing, setFixing] = useState(null);   // the recorded check being put right
  const [taking, setTaking] = useState(null);   // the recorded check being taken off
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const on = held.rows.filter((c) => c.school === person.school);
  const live = on.filter((c) => !c.revokedAt), off = on.filter((c) => c.revokedAt);
  const kinds = person.checks.map((c) => ({ value: c.kind, label: cap(c.kindLabel) }));
  // A check on record that his role no longer asks for can still be put right.
  if (f.kind && !kinds.some((k) => k.value === f.kind)) kinds.push({ value: f.kind, label: cap(fixing?.kindLabel ?? f.kind) });
  const again = () => { setNonce((n) => n + 1); onDone(); };
  const takeOff = async (c, reason) => {
    const r = await api(`/api/clearances/${c.id}/revoke`, { method: "POST", body: { reason } });
    if (!r?.revoked) throw Object.assign(new Error("gone"), { code: "gone" });   // the route says 0, not why
  };

  const record = async () => {
    if (!f.issuedOn || !f.expiresOn) return setSaid("Give the date on it and the date it runs out.");
    if (f.issuedOn > saDate(new Date())) return setSaid("The date on it hasn't come yet. Check it.");
    if (f.expiresOn <= f.issuedOn) return setSaid("It runs out before the date on it. Check the two dates.");
    setBusy(true); setSaid("");
    try {
      await api("/api/clearances", { method: "POST", body: { personId: person.id, schoolId: person.school, kind: f.kind,
        issuedOn: f.issuedOn, expiresOn: f.expiresOn, reference: f.reference.trim() || undefined } });
    } catch (e) { setSaid(refusal(e)); setBusy(false); return; }
    let words = "Recorded.";
    if (fixing) {
      try { await takeOff(fixing, "Recorded wrongly and put right"); words = "Put right."; }
      catch { words = "The right one is recorded, and the wrong one is still on. Take it off above."; }
    }
    setF((x) => ({ ...EMPTY, kind: x.kind })); setFixing(null); setSaid(words); setBusy(false); again();
  };
  const goTake = async () => {
    if (why.trim().length < 3) return setSaid("Say in a few words why it is taken off.");
    setBusy(true); setSaid("");
    try { await takeOff(taking, why.trim().slice(0, 200)); setTaking(null); setWhy(""); setSaid("Taken off."); again(); }
    catch (e) { setSaid(refusal(e)); }
    finally { setBusy(false); }
  };
  const fix = (c) => { setTaking(null); setSaid(""); setFixing(c); setF({ kind: c.kind, issuedOn: c.issuedOn ?? "", expiresOn: c.expiresOn ?? "", reference: c.reference ?? "" }); };
  const line = { ...T.role.body, color: T.content.secondary, margin: 0, overflowWrap: "anywhere" };

  // One form: under the check it puts right, or at the foot for another.
  const form = (
    <div style={{ marginTop: T.space.md }}>
      <h4 style={{ ...T.role.body, fontWeight: 700, color: T.content.primary, margin: `0 0 ${T.space.sm}` }}>{fixing ? "What it should say" : "Record a check"}</h4>
      <p style={{ ...line, marginBottom: T.space.sm }}>Record what you saw. Never add the document or a photo of it.</p>
      <Select label="What was checked" value={f.kind} onChange={set("kind")} options={kinds} disabled={busy}/>
      <Input label="The date on it" type="date" value={f.issuedOn} onChange={set("issuedOn")}/>
      <Input label="Runs out" type="date" value={f.expiresOn} onChange={set("expiresOn")}/>
      <Input label="Its number, if it has one" value={f.reference} maxLength={60} onChange={set("reference")}/>
      <div style={row}>
        <Btn data-testid="clearance-record" disabled={busy} onClick={record}>{busy ? "Saving…" : fixing ? "Save the right one" : "Record it"}</Btn>
        {fixing && <Btn variant="ghost" disabled={busy} onClick={() => { setFixing(null); setF({ ...EMPTY, kind: f.kind }); setSaid(""); }}>Leave it as it is</Btn>}
      </div>
    </div>
  );

  return (
    <div data-testid={`clearance-form-${person.id}`} style={{ marginTop: T.space.md, paddingTop: T.space.md, borderTop: `1px solid ${T.line.subtle}` }}>
      {held.error ? <EmptyState error={true} what="what is on record" onRetry={() => setNonce((n) => n + 1)}/>
       : held.loading && !on.length ? <EmptyState loading what="what is on record"/>
       : !live.length ? <p style={line}>Nothing is on record yet.</p>
       : live.map((c) => (
        <div key={c.id} data-testid={`clearance-held-${c.id}`} style={{ marginBottom: T.space.md }}>
          <p style={{ ...line, color: T.content.primary }}>{cap(c.kindLabel)}: dated {humanDay(c.issuedOn)}, runs out {humanDay(c.expiresOn)}{c.reference ? `, number ${c.reference}` : ""}</p>
          {c.verifiedBy && <p style={line}>Recorded by {c.verifiedBy}</p>}
          {taking?.id === c.id ? (
            <div style={{ marginTop: "8px" }}>
              <Input label="Why is it taken off?" value={why} maxLength={200} onChange={setWhy}/>
              <div style={row}>
                <Btn data-testid="clearance-off-yes" disabled={busy} onClick={goTake}>Take it off</Btn>
                <Btn variant="ghost" disabled={busy} onClick={() => { setTaking(null); setSaid(""); }}>Leave it on</Btn>
              </div>
            </div>
          ) : fixing?.id === c.id ? form : (
            <div style={{ ...row, marginTop: "6px" }}>
              <Btn variant="ghost" data-testid={`clearance-fix-${c.id}`} disabled={busy} onClick={() => fix(c)}>Put it right</Btn>
              <Btn variant="ghost" data-testid={`clearance-off-${c.id}`} disabled={busy} onClick={() => { setFixing(null); setSaid(""); setWhy(""); setTaking(c); }}>Take it off</Btn>
            </div>
          )}
        </div>
      ))}
      {off.map((c) => (
        <p key={c.id} data-testid={`clearance-gone-${c.id}`} style={line}>{cap(c.kindLabel)}, dated {humanDay(c.issuedOn)}: taken off {humanDay(c.revokedAt)}. {c.revokedReason}</p>
      ))}
      {!taking && !fixing && form}
      <p role="status" data-testid="clearance-said" style={{ ...T.role.body, color: /^(Recorded|Put right|Taken off)\.$/.test(said) ? T.content.primary : T.semantic.warning, margin: said ? "8px 0 0" : 0 }}>{said}</p>
    </div>
  );
}
