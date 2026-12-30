import { useCallback, useEffect, useState } from "react";
import { D, T, textOn } from "../../design/tokens.js";
import { Btn, Card, Input } from "../../ui/primitives.jsx";
import { api } from "../../lib/api.js";
import { lockedAct } from "../../lib/secondStep.js";
import { emailedWords, reminderWords } from "../../lib/firstAid.js";
import { NOT_AT_PRESENT } from "../../lib/workStop.js";
import { useAdults } from "../../lib/useAdults.js";

/**
 * "First-aider" on a fixture (db/239): an adult put on for this match, or for every match of the school's that day (db/254), two at the most for each school, by the school's director of sport or sports
 * administrator, or taken off. A first-aid certificate the school has seen, covering every day of it, is required, and
 * asked for once. A pupil may be put on too, from the school's list, with an adult beside him where he is under eighteen (db/254). The database decides, and answers this to nobody else; there is one part for each school in the
 * match whose keeper is reading. `ask`: whoever might be a keeper but usually isn't (a principal, only where the school
 * has no second one) is asked about first, and nothing is drawn unless he is.
 */
const dayWords = (/** @type {string} */ d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" });
const EMPTY = { pupil: false, playerId: "", adultId: "", name: "", email: "", adult: false, day: true, reference: "", issued: "", expires: "", seen: false };
/** The adult beside a pupil of eighteen may be one SCRBRD doesn't know. */
const NOT_HERE = "not-here";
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
  pupil_signin: `${name} has no sign-in of their own yet. The school and a parent agree to it first.`,
  family_no: `${name}'s family has said no.`,
  pupil_busy: `${name} is umpiring or scoring then.`,
  adult_needed: "Choose the adult who is with them.",
  adult_cannot: "That adult is umpiring or scoring then, or can't do it. Choose somebody else.",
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
      if (r.ok) { setF(null); setCert(false); setDone(`${body.name.trim()} is down as first-aider${body.day ? " for the school's whole match day" : ""}. The safeguarding officer has been told${body.playerId ? ", and so have their parents if they are under eighteen" : ""}.`); }
      else { setBad(refused(r.error, body.name.trim() || "This person", last)); if (r.error === "adult_needed") setF({ ...EMPTY, ...body, adultId: "", askAdult: true }); if (NEEDS.includes(r.error)) { setCert(true); if (!f) setF({ ...EMPTY, ...body }); } }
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
      <input type="checkbox" checked={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.checked })} data-testid={`first-aider-${key}`} style={{ width: "20px", height: "20px", flexShrink: 0, accentColor: T.brand.accentText }}/>{label}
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
                {d.pupil && <PupilDown d={d} match={match} schoolId={s.schoolId} over={s.over} onChanged={load}/>}
                {d.allDay && <p data-testid="first-aider-all-day" style={words}>For every match of the school&apos;s on {dayWords(s.day)}.</p>}
                {d.moved ? <p style={words}>The match has moved to {last} since {d.name} was put on. Ask, and put them on again.</p>
                  : !d.usable ? <p style={words}>{`${d.name} can't be first-aider for this match. Take them off, and choose someone else.`}</p>
                    : !d.certified ? <p style={words}>{`${d.name} has no first-aid certificate on record that is valid on ${last}, so can't open the screen. Take them off, and put them on again with a certificate that is.`}</p>
                      : <p style={words}>First-aid certificate runs out {d.expires ? dayWords(d.expires) : "on no day on record"}, seen by {d.seenBy}.</p>}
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
              <form noValidate data-testid="first-aider-form" style={{ display: "grid", gap: "8px" }} onSubmit={(e) => { e.preventDefault(); void put({ ...f, ...(f.pupil ? { adultId: f.adultId === NOT_HERE ? null : f.adultId || undefined } : {}), day: f.day && s.dayMatches > 1 }, last); }}>
                <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
                  <legend style={{ ...words, fontWeight: 600, padding: 0 }}>Who</legend>
                  {[[false, "An adult"], [true, "A pupil with a first-aid certificate"]].map(([v, l]) => (
                    <label key={String(v)} style={{ ...words, display: "flex", gap: "10px", alignItems: "center", minHeight: "44px" }}>
                      <input type="radio" name="first-aider-who" checked={f.pupil === v} onChange={() => { setBad(""); setCert(false); setF({ ...EMPTY, schoolId: f.schoolId, day: f.day, pupil: v }); }} data-testid={v ? "first-aider-pupil" : "first-aider-grown"} style={{ width: "20px", height: "20px", flexShrink: 0, accentColor: T.brand.accentText }}/>{l}
                    </label>
                  ))}
                </fieldset>
                {f.pupil && <PupilForm f={f} setF={setF} match={match} schoolId={s.schoolId} day={f.day && s.dayMatches > 1} onCert={setCert}/>}
                {!f.pupil && <><p style={words}>A teacher, a parent or somebody hired, with a first-aid certificate valid on {last}. They see the names on both sheets, and record what happens to your school&apos;s boys.</p>
                <Input label="Name" value={f.name} onChange={(/** @type {string} */ v) => setF({ ...f, name: v })} data-testid="first-aider-name"/>
                <Input label="Email they will sign in with" type="email" value={f.email} onChange={(/** @type {string} */ v) => setF({ ...f, email: v })} data-testid="first-aider-email"/></>}
                {s.dayMatches > 1 && (
                  <fieldset data-testid="first-aider-for" style={{ border: 0, margin: 0, padding: 0 }}>
                    <legend style={{ ...words, fontWeight: 600, padding: 0 }}>First-aider for</legend>
                    {[[true, `All ${s.dayMatches} of the school's matches on ${dayWords(s.day)}`], [false, "This match only"]].map(([v, l]) => (
                      <label key={String(v)} style={{ ...words, display: "flex", gap: "10px", alignItems: "center", minHeight: "44px" }}>
                        <input type="radio" name="first-aider-for" checked={f.day === v} onChange={() => setF({ ...f, day: v })} data-testid={v ? "first-aider-day" : "first-aider-one"} style={{ width: "20px", height: "20px", flexShrink: 0, accentColor: T.brand.accentText }}/>{l}
                      </label>
                    ))}
                  </fieldset>
                )}
                {!f.pupil && tick("adult", "This is an adult")}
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
                  <Btn size="sm" type="submit" disabled={busy || (f.pupil ? !f.playerId || ((f.minor || f.playing || f.askAdult) && !f.adultId) : f.name.trim().length < 2 || !f.email.trim() || !f.adult)} data-testid="first-aider-save">{busy ? "Saving…" : "Put on"}</Btn>
                </div>
              </form>
            )}
          </div>
        );
      })}
    </Card>
  );
}

// Asked as it draws, never at load: the theme changes under them.
const says = () => ({ fontFamily: "inherit", fontSize: "15px", lineHeight: 1.5, color: D.textPrimary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") });
const picker = () => ({ minHeight: "48px", width: "100%", boxSizing: /** @type {const} */ ("border-box"), fontFamily: "inherit", fontSize: "16px", color: D.textPrimary, background: D.surf1, border: `1px solid ${D.border}`, borderRadius: "10px", padding: "0 12px" });

/** The adult beside a pupil, off the field. @param {{ match: any, schoolId: string, day: boolean, value: string, grown?: boolean, onPick: (id: string) => void }} props  `grown`: he is eighteen, so "somebody not on SCRBRD" will do */
function AdultSelect({ match, schoolId, day, value, grown = false, onPick }) {
  const { adults, failed } = useAdults(match.id, schoolId, day);
  if (failed) return <p role="alert" style={says()}>Couldn&apos;t read who is free. Try again.</p>;
  if (adults?.length === 0 && !grown) return <p style={says()}>Nobody at the school is on SCRBRD and free then, so a pupil under eighteen can&apos;t be put on.</p>;
  return (
    <label style={{ ...says(), display: "grid", gap: "4px" }}>The adult with them, off the field
      <select value={value} disabled={!adults} onChange={(e) => onPick(e.target.value)} data-testid="first-aider-beside" style={picker()}>
        <option value="">{adults ? "Choose…" : "Reading…"}</option>
        {(adults ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}, {a.role}</option>)}
        {grown && adults && <option value={NOT_HERE}>Somebody who isn&apos;t on SCRBRD</option>}
      </select>
    </label>
  );
}

/** Which pupil, and who is with him. @param {{ f: any, setF: (f: any) => void, match: any, schoolId: string, day: boolean, onCert: (needed: boolean) => void }} props */
function PupilForm({ f, setF, match, schoolId, day, onCert }) {
  const [boys, setBoys] = useState(/** @type {any[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    api(`/api/matches/${match.id}/first-aider-pupils?schoolId=${schoolId}`).then((r) => { if (!off) setBoys(r?.rows ?? []); }).catch(() => { if (!off) setFailed(true); });
    return () => { off = true; };
  }, [match.id, schoolId]);
  if (failed) return <p role="alert" style={says()}>Couldn&apos;t read the pupils. Try again.</p>;
  if (boys?.length === 0) return <p data-testid="first-aider-no-pupils" style={says()}>No pupil has a sign-in of their own yet. The school and a parent agree to it first.</p>;
  const pick = (/** @type {string} */ id) => { const b = boys?.find((x) => x.id === id); setF({ ...f, playerId: id, name: b?.name ?? "", minor: b?.minor === true, playing: b?.playing === true, askAdult: false, adultId: b && (b.minor || (b.playing && f.adultId)) && f.adultId !== NOT_HERE ? f.adultId : "" }); onCert(!!b && !b.certified); };
  return (
    <>
      <p style={says()}>They see the names on both sheets, and record what happens to your school&apos;s boys. Their parents are told, and can say no.</p>
      <label style={{ ...says(), display: "grid", gap: "4px" }}>Pupil
        <select value={f.playerId} disabled={!boys} onChange={(e) => pick(e.target.value)} data-testid="first-aider-boy" style={picker()}>
          <option value="">{boys ? "Choose…" : "Reading…"}</option>
          {(boys ?? []).map((b) => <option key={b.id} value={b.id} disabled={b.busy || b.familyNo}>{b.name}{b.team ? `, ${b.team}` : ""}{b.familyNo ? " (family said no)" : b.busy ? " (umpiring or scoring then)" : b.playing ? " (playing)" : ""}</option>)}
        </select>
      </label>
      {f.playing && <p data-testid="first-aider-playing" style={says()}>{f.name} is playing, so has no phone in the middle. The adult has it: they are told everything {f.name} is told, and can record all of it.</p>}
      {(f.minor || f.playing || f.askAdult) && <AdultSelect match={match} schoolId={schoolId} day={day} grown={!f.minor} value={f.adultId} onPick={(id) => setF({ ...f, adultId: id })}/>}
    </>
  );
}

/** A pupil who is down: who is with him, or that nobody is. @param {{ d: any, match: any, schoolId: string, over: boolean, onChanged: () => void }} props */
function PupilDown({ d, match, schoolId, over, onChanged }) {
  const [open, setOpen] = useState(false);
  const [adultId, setAdultId] = useState("");
  const [bad, setBad] = useState("");
  const put = () => api(`/api/first-aiders/${d.id}/adult`, { method: "POST", body: { adultId: adultId === NOT_HERE ? null : adultId } }).then(() => { setOpen(false); setAdultId(""); setBad(""); onChanged(); }).catch((/** @type {any} */ e) => setBad(refused(e?.code, d.name, "")));
  return (
    <div data-testid="first-aider-with" data-alone={d.alone} style={{ display: "grid", gap: "8px" }}>
      <p style={{ ...says(), ...(d.alone || d.unanswered ? { fontWeight: 600 } : {}) }}>{d.alone ? `A pupil, and no adult is with ${d.name} now, so they can't be first-aider. Choose one.` : d.adult ? `A pupil${d.playing ? ", and playing" : ""}. ${d.adult} is with them, off the field${d.playing ? ", and has the phone" : ""}.` : d.unanswered ? `A pupil of eighteen or more, and playing, so has no phone in the middle. Who has it?` : "A pupil of eighteen or more."}</p>
      {!over && (d.alone || d.unanswered || open) && (
        <>
          <AdultSelect match={match} schoolId={schoolId} day={d.allDay} grown={d.grown} value={adultId} onPick={setAdultId}/>
          {bad && <p role="alert" style={{ ...says(), color: textOn(D.rose) }}>{bad}</p>}
          <div><Btn size="sm" disabled={!adultId} onClick={put} data-testid="first-aider-beside-save">Name them</Btn></div>
        </>
      )}
      {!over && !d.alone && !d.unanswered && !open && <div><Btn size="sm" variant="ghost" onClick={() => setOpen(true)} data-testid="first-aider-beside-change">{d.adult ? "Change the adult" : "Name an adult"}</Btn></div>}
    </div>
  );
}
