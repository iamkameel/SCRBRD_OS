import { useCallback, useEffect, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { Btn, Card, Input, Select } from "../ui/primitives.jsx";
import { api } from "../lib/api.js";
import { lockedAct } from "../lib/secondStep.js";
import { DUTY_WORDS } from "../lib/dutyWords.js";
import { NOT_AT_PRESENT } from "../lib/workStop.js";

/**
 * "Umpires and scorer" on a fixture (db/222; Kameel, 25 Dec 2026): who is
 * down, one put on, one taken off, each at once. And the school's own umpires:
 * added, corrected and retired here, on any of the school's fixtures.
 *
 * Offered to whoever holds officiating.assign at the host's school. The
 * database decides, and answers the sheet to nobody else.
 */
const REFUSED = {
  get second_step_needed() { return lockedAct(); },
  not_permitted: "Only the home school's director of sport or sports administrator can do this.",
  not_yourself: "You can't put yourself down. Ask the school's other appointer to do it.",
  officials_off: "Officials is switched off for the school. Turn it on in Settings, Modules.",
  not_at_present: NOT_AT_PRESENT,
  match_over: "The match is over, so who stood in it stays as it is.",
  already_down: "Already down for this match.",
  no_such_official: "Not on the list any more. Close this and open it again.",
  official_not_active: "Retired from the union's panel.",
  adult_only: "Tick that this is an adult. A school's umpires are 18 or over.",
  name_required: "Give a first name and a surname.",
  contact_required: "Give a phone number or an email.",
  email_invalid: "That email doesn't look right.",
  phone_invalid: "That phone number doesn't look right.",
  address_not_usable: "That email can't be used for an umpire. Ask for another, or leave it out.",
  already_registered: "An umpire with that email is already on your list.",
  still_down: "Still down for a match to come. Take them off it first.",
};
const said = (/** @type {any} */ e) => REFUSED[/** @type {keyof typeof REFUSED} */ (e?.code)] ?? "That didn't save. Check your connection and try again.";
const EMPTY = { name: "", phone: "", email: "", adult: false };
const words = () => ({ fontFamily: D.body, fontSize: "13px", color: D.textPrimary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") });
const quiet = () => ({ ...words(), color: D.textSecondary });
const head = () => ({ fontFamily: D.head, fontSize: "13px", fontWeight: 700, color: D.textPrimary, margin: "0 0 8px" });
const row = () => ({ display: "flex", flexWrap: /** @type {const} */ ("wrap"), alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "8px 0", borderTop: `1px solid ${D.border}` });

/** What one who is down can do on a phone. @param {any} d */
function standing(d) {
  if (d.canSignIn) return d.duty === "scorer" ? "Sees this match on Today, and scores it." : "Sees this match on Today, and can confirm the result.";
  if (d.email) return `Tell them to sign in with Google as ${d.email} before the match. Then it is on their Today, and they can confirm the result.`;
  return d.duty === "scorer" ? "No account here." : "No email, so no sign-in. The director of sport confirms the result.";
}

export function MatchOfficials({ match }) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(/** @type {any} */ (null));
  const [duty, setDuty] = useState("umpire");
  const [who, setWho] = useState("");
  const [typed, setTyped] = useState("");
  const [both, setBoth] = useState(false);                           // db/254: the umpire scores it too
  const [form, setForm] = useState(/** @type {any} */ (null));      // { id?, name, phone, email, adult }
  const [asking, setAsking] = useState(/** @type {any} */ (null));  // { act: "off" | "retire", id, name }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    try { setSheet(await api(`/api/matches/${match.id}/officials/sheet`)); }
    catch (e) { setSheet(null); setError(said(e)); }
  }, [match.id]);
  useEffect(() => { if (open) void load(); }, [open, load]);

  const act = async (/** @type {string} */ path, /** @type {any} */ body, /** @type {string} */ told) => {
    setBusy(true); setError(""); setDone("");
    try { const r = await api(path, { method: "POST", body }); setDone(told); setAsking(null); await load(); return r; }
    catch (e) { setError(said(e)); setAsking(null); return null; }
    finally { setBusy(false); }
  };

  if (!open) return (
    <div style={{ marginBottom: "12px" }}>
      <Btn size="sm" variant="ghost" onClick={() => setOpen(true)} data-testid="match-officials-open">Umpires and scorer</Btn>
    </div>
  );

  const down = sheet?.down ?? [];
  const isDown = (/** @type {string} */ name) => down.some((/** @type {any} */ d) => d.duty === duty && d.name === name);
  const label = (/** @type {any} */ p, /** @type {string} */ more) => `${p.name}${more}${isDown(p.name) ? " (already down)" : ""}`;
  const choices = [
    { value: "", label: "Who?" },
    ...(duty === "scorer" ? (sheet?.scorers ?? []).map((/** @type {any} */ p) => ({ value: `scorer:${p.id}`, label: label(p, ", school scorer") })) : []),
    ...(sheet?.own ?? []).map((/** @type {any} */ p) => ({ value: `school:${p.id}`, label: label(p, "") })),
    ...(duty === "scorer" ? [] : (sheet?.panel ?? []).map((/** @type {any} */ p) => ({ value: `panel:${p.id}`, label: label(p, `, ${p.panel || "union panel"}`) }))),
    { value: "name:", label: "Somebody else, by name only" },
  ];
  const [from, id] = who.split(":");
  const name = from === "name" ? typed.trim() : [...(sheet?.scorers ?? []), ...(sheet?.own ?? []), ...(sheet?.panel ?? [])].find((p) => p.id === id)?.name ?? "";
  const scored = down.some((/** @type {any} */ d) => d.duty === "scorer" && d.name === name);
  const mayBoth = duty === "umpire" && (from === "school" || from === "name");
  const put = async () => {
    const add = (/** @type {string} */ as, /** @type {string} */ told) => act(`/api/matches/${match.id}/officials/add`, { duty: as, from, id: id || null, name: typed },
      `${name} is down ${told}.${from === "name" ? " Nobody was told: ring them." : ""}`);
    const r = await add(duty, `as ${DUTY_WORDS[duty].toLowerCase()}`);
    if (r && mayBoth && both && !scored) await add("scorer", "as umpire and scorer");
    if (r) { setWho(""); setTyped(""); setBoth(false); }
  };
  const save = async () => {
    const { id: rec, ...f } = form;
    const r = await act(rec ? `/api/school-umpires/${rec}` : `/api/schools/${sheet.schoolId}/umpires`, f,
      rec ? `${f.name.trim()} is corrected.` : `${f.name.trim()} is on your school's list. Now put them down below.`);
    if (r) { setForm(null); if (!rec) setWho(`school:${r.id}`); }
  };
  const edit = (/** @type {any} */ f) => { setError(""); setDone(""); setAsking(null); setForm(f); };
  const ask = (/** @type {any} */ a, /** @type {string} */ question, /** @type {string} */ yes, /** @type {() => void} */ go) => (
    <div role="group" aria-label="Confirm" data-testid="match-officials-ask" style={{ flexBasis: "100%", display: "grid", gap: "8px" }}>
      <p style={words()}>{question}</p>
      <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
        <Btn size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(null)} autoFocus>Keep</Btn>
        <Btn size="sm" disabled={busy} onClick={go} data-testid={`match-officials-${a.act}-yes`}>{busy ? "Saving…" : yes}</Btn>
      </div>
    </div>
  );

  return (
    <Card sx={{ padding: "14px", marginBottom: "12px" }} data-testid="match-officials">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <h3 style={{ ...head(), margin: 0 }}>Umpires and scorer</h3>
        <Btn size="sm" variant="ghost" onClick={() => { setOpen(false); setForm(null); setAsking(null); setError(""); setDone(""); }}>Close</Btn>
      </div>
      {!sheet && !error && <p style={quiet()} role="status">Loading…</p>}
      {done && <p role="status" data-testid="match-officials-done" style={{ ...words(), margin: "8px 0" }}>{done}</p>}
      {error && <p role="alert" data-testid="match-officials-refused" style={{ ...words(), color: textOn(D.rose), margin: "8px 0" }}>{error}</p>}
      {sheet && <>
        <div data-testid="match-officials-down" style={{ margin: "8px 0 16px" }}>
          {!down.length && <p style={quiet()}>Nobody is down yet.</p>}
          {down.map((/** @type {any} */ d) => (
            <div key={d.id} style={row()}>
              <div style={{ minWidth: 0, flex: "1 1 160px" }}>
                <p style={{ ...words(), fontWeight: 700 }}>{DUTY_WORDS[d.duty]} · {d.name}</p>
                <p style={quiet()}>{standing(d)}</p>
              </div>
              {!sheet.over && asking?.id !== d.id && <Btn size="sm" variant="ghost" aria-label={`Take ${d.name} off`} onClick={() => { setError(""); setDone(""); setAsking({ act: "off", id: d.id }); }} data-testid="match-official-off">Take off</Btn>}
              {asking?.id === d.id && ask(asking, `Take ${d.name} off as ${DUTY_WORDS[d.duty].toLowerCase()}? ${d.canSignIn ? "They are told now." : "Nobody is told: ring them."}`, "Take off",
                () => act(`/api/duties/${d.id}/take-off`, {}, `${d.name} is off.`))}
            </div>
          ))}
        </div>

        {sheet.over ? <p style={quiet()}>{REFUSED.match_over}</p> : !sheet.on ? <p style={quiet()}>{REFUSED.officials_off}</p> : !form && <>
          <h4 style={head()}>Put somebody down</h4>
          <Select label="As" value={duty} onChange={(v) => { setDuty(v); setWho(""); }} data-testid="match-officials-duty" options={Object.entries(DUTY_WORDS).map(([value, l]) => ({ value, label: l }))}/>
          <Select label="Who" value={who} onChange={setWho} data-testid="match-officials-who" options={choices}/>
          {from === "name" && <Input label="Name" value={typed} onChange={setTyped} data-testid="match-officials-name"/>}
          {mayBoth && !scored && <label style={{ ...words(), display: "flex", alignItems: "center", gap: "10px", minHeight: "44px", marginBottom: "8px" }}>
            <input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} data-testid="match-officials-both" style={{ width: "20px", height: "20px", flexShrink: 0 }}/>
            Scores it too, from the middle
          </label>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "space-between", marginBottom: "16px" }}>
            <Btn size="sm" variant="ghost" onClick={() => edit(EMPTY)} data-testid="school-umpire-new">Add a new umpire</Btn>
            <Btn size="sm" disabled={busy || !who || (from === "name" && typed.trim().length < 2)} onClick={put} data-testid="match-officials-add">{busy ? "Saving…" : "Put down"}</Btn>
          </div>
        </>}

        {form && (
          <div data-testid="school-umpire-form" style={{ marginBottom: "16px" }}>
            <h4 style={head()}>{form.id ? "Correct this umpire" : "A new umpire for your school"}</h4>
            <Input label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} data-testid="school-umpire-name"/>
            <Input label="Email they sign in to Google with" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} data-testid="school-umpire-email"/>
            <Input label="Phone" type="tel" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} data-testid="school-umpire-phone"/>
            <p style={{ ...quiet(), marginBottom: "8px" }}>Only your school's director of sport and sports administrators see the email and phone. Without an email they can't sign in. Signed in, they see all your school's matches and their scores, and umpire or score only the ones you put them on.</p>
            {!form.id && <label style={{ ...words(), display: "flex", alignItems: "center", gap: "10px", minHeight: "44px" }}>
              <input type="checkbox" checked={form.adult} onChange={(e) => setForm({ ...form, adult: e.target.checked })} data-testid="school-umpire-adult" style={{ width: "20px", height: "20px", flexShrink: 0 }}/>
              This person is 18 or over
            </label>}
            <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
              <Btn size="sm" variant="ghost" disabled={busy} onClick={() => edit(null)}>Cancel</Btn>
              <Btn size="sm" disabled={busy || form.name.trim().length < 2 || !(form.email.trim() || form.phone.trim()) || !(form.id || form.adult)} onClick={save} data-testid="school-umpire-save">{busy ? "Saving…" : "Save"}</Btn>
            </div>
          </div>
        )}

        {!form && sheet.own.length > 0 && (
          <div data-testid="school-umpires">
            <h4 style={head()}>Your school's umpires</h4>
            {sheet.own.map((/** @type {any} */ p) => (
              <div key={p.id} style={row()}>
                <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                  <p style={{ ...words(), fontWeight: 700 }}>{p.name}</p>
                  {p.phone && <p style={quiet()}>{p.phone}</p>}
                  {p.email && <p style={quiet()}>{p.email}</p>}
                </div>
                {asking?.id !== p.id && <div style={{ display: "flex", gap: "8px" }}>
                  <Btn size="sm" variant="ghost" aria-label={`Correct ${p.name}`} onClick={() => edit({ id: p.id, name: p.name, phone: p.phone ?? "", email: p.email ?? "" })} data-testid="school-umpire-correct">Correct</Btn>
                  <Btn size="sm" variant="ghost" aria-label={`Remove ${p.name} from the list`} onClick={() => { setError(""); setDone(""); setAsking({ act: "retire", id: p.id }); }} data-testid="school-umpire-retire">Remove</Btn>
                </div>}
                {asking?.id === p.id && ask(asking, `Remove ${p.name} from your school's list? The phone and email are deleted. The name stays on matches already played.`, "Remove",
                  () => act(`/api/school-umpires/${p.id}/retire`, {}, `${p.name} is off your school's list.`))}
              </div>
            ))}
          </div>
        )}
      </>}
    </Card>
  );
}
