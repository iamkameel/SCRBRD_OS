import { useCallback, useEffect, useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { Btn, Card, Input } from "../../ui/primitives.jsx";
import { api } from "../../lib/api.js";
import { lockedAct } from "../../lib/secondStep.js";
import { emailedWords, reminderWords } from "../../lib/firstAid.js";
import { NOT_AT_PRESENT } from "../../lib/workStop.js";

/**
 * "First-aider" on a fixture (db/239): an adult put on for this match, or for every match of the school's that day (db/254), two at the most for each school, by the school's director of sport or sports
 * administrator, or taken off. A first-aid certificate the school has seen, covering every day of it, is required, and
 * asked for once. The database decides, and answers this to nobody else; there is one part for each school in the
 * match whose keeper is reading. `ask`: whoever might be a keeper but usually isn't (a principal, only where the school
 * has no second one) is asked about first, and nothing is drawn unless he is.
 */
const dayWords = (/** @type {string} */ d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" });
const EMPTY = { name: "", email: "", adult: false, day: true, reference: "", issued: "", expires: "", seen: false };
const NEEDS = ["certificate_needed", "certificate_dates", "certificate_short"];

const refused = (/** @type {string | undefined} */ code, /** @type {string} */ name, /** @type {string} */ last) => ({
  get second_step_needed() { return lockedAct(); },
  not_permitted: "Only the school's director of sport or sports administrator can do this.",
  injuries_off: "Injuries is switched off for the school. Turn it on in Settings, Modules.",
  page_not_agreed: "The school's safeguarding officer hasn't agreed to first-aiders on SCRBRD yet. The officer has been asked.",
  not_at_present: NOT_AT_PRESENT,
  match_over: "The match is over or called off.",
  adult_only: "Tick that this is an adult.",
  name_required: "Give a first name and a surname.",
  email_invalid: "That email doesn't look right.",
  cannot: `${name} can't be put on as first-aider for this match.`,
  certificate_needed: `${name} has no first-aid certificate on record that is valid on ${last}. Record it, or choose someone else.`,
  certificate_dates: "Check the certificate: its number, the day it was issued and the day it runs out.",
  certificate_short: `That certificate doesn't cover ${last}. Record one that does, or choose someone else.`,
  already_down: `${name} is down already.`,
  two_down: "Two are down already. Take one off first.",
}[code ?? ""] ?? "That didn't save. Try again.");

/** @param {{ match: any, ask?: boolean }} props */
export function FirstAiders({ match, ask = false }) {
  const [parts, setParts] = useState(/** @type {any[] | null} */ (null));
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(/** @type {any} */ (null));       // the form, with the school it is for
  const [cert, setCert] = useState(false);
  const [sure, setSure] = useState("");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState("");
  const [done, setDone] = useState("");
  const load = useCallback(async () => {
    try { setParts(await api(`/api/matches/${match.id}/first-aiders`)); }
    catch (/** @type {any} */ e) { setParts([]); setBad(refused(e?.code, "", "")); }
  }, [match.id]);
  useEffect(() => { if (open || ask) void load(); }, [open, ask, load]);

  const words = { fontFamily: "inherit", fontSize: "15px", lineHeight: 1.5, color: D.textPrimary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") };
  if (ask && !parts?.length) return null;
  if (!open) return <div style={{ marginBottom: "12px" }}><Btn size="sm" variant="ghost" onClick={() => setOpen(true)} data-testid="first-aiders-open">First-aider</Btn></div>;

  const put = async (/** @type {any} */ body, /** @type {string} */ last) => {
    setBusy(true); setBad(""); setDone("");
    try {
      const r = await api(`/api/matches/${match.id}/first-aiders`, { method: "POST", body });
      if (r.ok) { setF(null); setCert(false); setDone(`${body.name.trim()} is down as first-aider${body.day ? " for the school's whole match day" : ""}. The safeguarding officer has been told.`); }
      else { setBad(refused(r.error, body.name.trim() || "This person", last)); if (NEEDS.includes(r.error)) { setCert(true); if (!f) setF({ ...EMPTY, ...body }); } }
      await load();
    } catch (/** @type {any} */ e) { setBad(refused(e?.code, body.name.trim(), last)); } finally { setBusy(false); }
  };
  const off = async (/** @type {any} */ d) => {
    setBusy(true); setBad(""); setDone("");
    try { await api(`/api/first-aiders/${d.id}/take-off`, { method: "POST", body: {} }); setDone(`${d.name} is off.${emailedWords(d)}`); setSure(""); await load(); }
    catch (/** @type {any} */ e) { setBad(refused(e?.code, d.name, "")); } finally { setBusy(false); }
  };
  const tick = (/** @type {string} */ key, /** @type {string} */ label) => (
    <label style={{ ...words, display: "flex", gap: "10px", alignItems: "center", minHeight: "44px" }}>
      <input type="checkbox" checked={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.checked })} data-testid={`first-aider-${key}`} style={{ width: "20px", height: "20px", flexShrink: 0 }}/>{label}
    </label>
  );

  // Beside the button that was pressed: on a phone the head of the form is off the screen by then.
  const no = bad && <p role="alert" data-testid="first-aiders-refused" style={{ ...words, color: textOn(D.rose), margin: "8px 0" }}>{bad}</p>;

  return (
    <Card sx={{ padding: "14px", marginBottom: "12px" }} data-testid="first-aiders">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <h3 style={{ ...words, fontSize: "17px", fontWeight: 700 }}>First-aider</h3>
        <Btn size="sm" variant="ghost" onClick={() => { setOpen(false); setF(null); setBad(""); setDone(""); }}>Close</Btn>
      </div>
      {parts === null && <p role="status" style={words}>Loading…</p>}
      {parts?.length === 0 && !bad && <p style={words}>{refused("not_permitted", "", "")}</p>}
      {done && <p role="status" data-testid="first-aiders-done" style={{ ...words, margin: "8px 0" }}>{done}</p>}
      {!f && no}
      {(parts ?? []).map((s) => {
        const last = dayWords(s.lastDay), many = s.down.length, d = many > 0;
        return (
          <div key={s.schoolId} style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            {(parts ?? []).length > 1 && <h4 style={{ ...words, fontWeight: 600 }}>{s.school}</h4>}
            {s.down.map((/** @type {any} */ d) => (
              <div key={d.id} data-testid="first-aider-down" style={{ display: "grid", gap: "8px" }}>
                <p style={{ ...words, fontWeight: 700 }}>{d.name}</p>
                {d.allDay && <p data-testid="first-aider-all-day" style={words}>For every match of the school&apos;s on {dayWords(s.day)}.</p>}
                {d.moved ? <p style={words}>The match has moved to {last} since {d.name} was put on. Ask, and put them on again.</p>
                  : !d.usable ? <p style={words}>{`${d.name} can't be first-aider for this match. Take them off, and choose someone else.`}</p>
                    : !d.certified ? <p style={words}>{`${d.name} has no first-aid certificate on record that is valid on ${last}, so can't open the screen. Take them off, and put them on again with a certificate that is.`}</p>
                      : <p style={words}>First-aid certificate runs out {dayWords(d.expires)}, seen by {d.seenBy}.</p>}
                {d.usable && !d.moved && <p style={words}>{d.signedIn ? "Sees this match on their phone from two hours before the start." : `Tell them to sign in with Google, or an emailed link, as ${d.email}, on the phone they will carry. Their screen opens two hours before the start.`}</p>}
                {(match.calledOff || match.status === "postponed") && emailedWords(d) && <p data-testid="first-aider-tell-off" style={{ ...words, fontWeight: 600 }}>The match is off.{emailedWords(d)}</p>}
                {!s.over && d.usable && !d.moved && d.certified && reminderWords(d) && <p data-testid="first-aider-reminder" style={{ ...words, fontWeight: reminderWords(d)?.alert ? 600 : 400 }}>{reminderWords(d)?.text}</p>}
                {!s.over && (sure === d.id
                  ? <div role="group" aria-label="Confirm" style={{ display: "grid", gap: "8px" }}><p style={words}>Take {d.name} off{d.allDay ? " every match that day" : ""}? {d.allDay ? "The coaches are" : "The coach is"} told on the day.</p>
                      <div style={{ display: "flex", gap: "8px" }}><Btn size="sm" variant="ghost" disabled={busy} onClick={() => setSure("")}>Keep</Btn><Btn size="sm" disabled={busy} onClick={() => off(d)} data-testid="first-aider-off-yes">Take off</Btn></div></div>
                  : <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      {d.moved && <Btn size="sm" disabled={busy} data-testid="first-aider-again" onClick={() => put({ schoolId: s.schoolId, name: d.name, email: d.email, adult: true }, last)}>They can still do it</Btn>}
                      <Btn size="sm" variant="ghost" aria-label={`Take ${d.name} off`} onClick={() => setSure(d.id)} data-testid="first-aider-off">Take off</Btn></div>)}
              </div>
            ))}
            {d && many < 2 && !s.over && s.page === "agreed" && f?.schoolId !== s.schoolId && <div><Btn size="sm" variant="ghost" disabled={busy} data-testid="first-aider-new" onClick={() => { setBad(""); setDone(""); setCert(false); setF({ ...EMPTY, schoolId: s.schoolId }); }}>Put a second one on</Btn></div>}
            {!d && (s.over ? <p style={words}>Nobody was down.</p>
              : s.page === "injuries_off" ? <p data-testid="first-aiders-page" style={words}>{refused("injuries_off", "", "")}</p>
                : s.page === "no_dso" ? <p data-testid="first-aiders-page" style={words}>The school has no safeguarding officer on SCRBRD. One must agree before anybody can be put on.</p>
                  : s.page === "refused" ? <p data-testid="first-aiders-page" style={words}>The safeguarding officer has not agreed to first-aiders on SCRBRD, so nobody can be put on. The coach records a boy who is hurt, as now.</p>
                    : f?.schoolId === s.schoolId ? null
                      : <><p style={words}>Nobody is down, and nobody has to be. If a boy is hurt, the coach records it.</p>
                          {s.page === "waiting" && <p data-testid="first-aiders-page" style={words}>The safeguarding officer must agree to one page first.</p>}
                          <div><Btn size="sm" disabled={busy} data-testid="first-aider-new" onClick={() => (s.page === "waiting" ? put({ schoolId: s.schoolId, name: "", email: "" }, last) : (setBad(""), setDone(""), setCert(false), setF({ ...EMPTY, schoolId: s.schoolId })))}>{s.page === "waiting" ? "Ask the officer" : "Put one on"}</Btn></div></>)}
            {f?.schoolId === s.schoolId && (
              <form noValidate data-testid="first-aider-form" style={{ display: "grid", gap: "8px" }} onSubmit={(e) => { e.preventDefault(); void put({ ...f, day: f.day && s.dayMatches > 1 }, last); }}>
                <p style={words}>A teacher, a parent or somebody hired, with a first-aid certificate valid on {last}. They see the names on both sheets, and record what happens to your school&apos;s boys.</p>
                <Input label="Name" value={f.name} onChange={(/** @type {string} */ v) => setF({ ...f, name: v })} data-testid="first-aider-name"/>
                <Input label="Email they will sign in with" type="email" value={f.email} onChange={(/** @type {string} */ v) => setF({ ...f, email: v })} data-testid="first-aider-email"/>
                {s.dayMatches > 1 && (
                  <fieldset data-testid="first-aider-for" style={{ border: 0, margin: 0, padding: 0 }}>
                    <legend style={{ ...words, fontWeight: 600, padding: 0 }}>First-aider for</legend>
                    {[[true, `All ${s.dayMatches} of the school's matches on ${dayWords(s.day)}`], [false, "This match only"]].map(([v, l]) => (
                      <label key={String(v)} style={{ ...words, display: "flex", gap: "10px", alignItems: "center", minHeight: "44px" }}>
                        <input type="radio" name="first-aider-for" checked={f.day === v} onChange={() => setF({ ...f, day: v })} data-testid={v ? "first-aider-day" : "first-aider-one"} style={{ width: "20px", height: "20px", flexShrink: 0 }}/>{l}
                      </label>
                    ))}
                  </fieldset>
                )}
                {tick("adult", "This is an adult")}
                {cert && (
                  <fieldset data-testid="first-aider-cert" style={{ border: 0, margin: 0, padding: 0, display: "grid", gap: "8px" }}>
                    <legend style={{ ...words, fontWeight: 600, padding: "0 0 8px" }}>First-aid certificate</legend>
                    <Input label="Number" value={f.reference} onChange={(/** @type {string} */ v) => setF({ ...f, reference: v })} data-testid="first-aider-reference"/>
                    <Input label="Issued" type="date" value={f.issued} onChange={(/** @type {string} */ v) => setF({ ...f, issued: v })} data-testid="first-aider-issued"/>
                    <Input label="Runs out" type="date" value={f.expires} onChange={(/** @type {string} */ v) => setF({ ...f, expires: v })} data-testid="first-aider-expires"/>
                    {tick("seen", "I have seen it")}
                    <p style={words}>{"SCRBRD keeps no copy, and can't tell a true certificate from a false one. It says you saw it."}</p>
                  </fieldset>
                )}
                {no}
                <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "8px" }}>
                  <Btn size="sm" variant="ghost" type="button" onClick={() => { setF(null); setBad(""); }}>Cancel</Btn>
                  <Btn size="sm" type="submit" disabled={busy || f.name.trim().length < 2 || !f.email.trim() || !f.adult} data-testid="first-aider-save">{busy ? "Saving…" : "Put on"}</Btn>
                </div>
              </form>
            )}
          </div>
        );
      })}
    </Card>
  );
}
