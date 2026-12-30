import { useCallback, useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { aboveWords, busWords, liftRefused, onTheRoadWords, ownerWords, staysWords, stopRefused, stopsWords, toldWords } from "../lib/workStop.js";
import { dayWords } from "../lib/pupilClaim.js";
import { Covered } from "../ui/covered.jsx";

/**
 * The safeguarding officer stops an adult's work with children at her school, and lifts it (db/251;
 * docs/design/SAFEGUARDING_DSO.md §5). Drawn inside SafeguardingView, on an open concern and on her own page.
 *
 * NEVER A DOUBT. A refusal says that nothing changed. A press that got no answer is not a refusal: he may be
 * stopped. So the card asks the server which it is, says that it is asking, and keeps asking until it knows.
 *
 * @typedef {import("../lib/workStop.js").StopPerson} Person
 * @typedef {{ id: string, personId: string, name: string, since: string, by: string, liftedAt?: string | null, liftedBy?: string | null, note?: string | null, schoolName?: string, links?: { id: string, name: string, side: string | null, since: string, by: string | null, yours?: boolean, waits: boolean, said?: string | null, saidBy?: string | null, saidOn?: string | null }[] }} Stop
 */

const when = (/** @type {string | null | undefined} */ t) => (t ? new Date(t).toLocaleString("en-ZA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "");
/** No answer, or the server's own fault: the press may have been made. */
const unsure = (/** @type {any} */ e) => !e?.status || e.status >= 500;

/** The page's styles (SafeguardingView's), and the three this card adds. @param {any} s */
const more = (s) => ({
  ...s,
  list: { margin: 0, paddingLeft: "20px", display: "flex", flexDirection: "column", gap: T.space.xs },
  panel: { display: "flex", flexDirection: "column", gap: T.space.md, padding: T.space.md, borderRadius: T.radius.md, border: `1px solid ${T.line.strong}`, background: T.surface.base },
  strong: { ...s.body, color: T.content.primary, fontWeight: 600 },
  // The one big press: tall enough for a shaking hand, and as wide as the phone.
  big: { ...s.primary, minHeight: "52px", flex: "1 1 200px" },
  other: { ...s.secondary, minHeight: "52px", flex: "1 1 120px", justifyContent: "center" },
});

/** What the last press came to, read out and drawn beside it. @param {{ s: any, said: { text: string, sure: boolean } | null }} p */
function Said({ s, said }) {
  return <p role={said && !said.sure ? "alert" : "status"} data-testid="sg-stop-said" data-sure={said ? String(said.sure) : undefined}
    style={said ? { ...s.body, color: T.content.primary, fontWeight: 600 } : { margin: 0, position: "absolute", width: 1, height: 1, overflow: "hidden" }}>{said?.text}</p>;
}

/**
 * One press whose answer is never left open: `press` sends it, and where nothing came back `settled` asks what is
 * so until the server says. 
 * @param {{ gone: { current: boolean }, press: () => Promise<any>, settled: () => Promise<boolean>, say: (text: string) => void, waiting: string }} p
 * @returns {Promise<"done" | "not">}
 */
async function surely({ gone, press, settled, say, waiting }) {
  try { await press(); return "done"; } catch (/** @type {any} */ e) { if (!unsure(e)) throw e; }
  say(waiting);
  // A slow press may still land after it was given up on: "not" is said once two looks, five seconds apart, agree.
  for (let not = 0; not < 2;) {
    await new Promise((r) => setTimeout(r, not ? 5000 : 1500));
    if (gone.current) return "not";
    try { if (await settled()) return "done"; not++; } catch { not = 0; await new Promise((r) => setTimeout(r, 3000)); }
  }
  return "not";
}

/**
 * Somebody who is stopped: since when, who set it, and Lift with its note.
 * @param {{ s: any, stop: Stop, school: string, still: () => Promise<boolean>, onLifted: (name: string) => void }} p
 */
function Stopped({ s, stop, school, still, onLifted }) {
  const [open, setOpen] = useState(false), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {{ text: string, sure: boolean } | null} */ (null));
  const [step, setStep] = useState(/** @type {any} */ (null));
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  const lift = async () => {
    if (busy) return;
    if (note.trim().length < 2) { setSaid({ text: liftRefused("note_required", stop.name), sure: true }); return; }
    setBusy(true); setSaid(null); setStep(null);
    try {
      const r = await surely({ gone, say: (text) => setSaid({ text, sure: false }), waiting: `No answer yet. Checking whether ${stop.name} is still stopped…`,
        press: () => api(`/api/safeguarding/stops/${stop.id}/lift`, { method: "POST", body: { note: note.trim() } }), settled: async () => !(await still()) });
      if (r === "done") { onLifted(stop.name); return; }
      setSaid({ text: `${stop.name} is still stopped. Press Lift again: pressing twice does no harm.`, sure: true });
    } catch (/** @type {any} */ e) {
      if (e?.code === "already_lifted") { onLifted(stop.name); return; }
      const need = stepNeeded(e);
      setStep(need); setSaid({ text: need ? `${stop.name} is still stopped. Touch your phone, then press Lift again.` : liftRefused(e?.code, stop.name), sure: true });
    }
    setBusy(false);
  };
  return (
    <div style={s.panel} data-testid="sg-stopped" data-person={stop.personId}>
      <div>
        <h3 style={{ ...s.strong, fontSize: "16px", margin: 0 }}>{stop.name} is stopped</h3>
        <p style={s.small}>Since {when(stop.since)} · set by {stop.by}</p>
      </div>
      <p style={s.body}>All work with children at {school} is closed to {stop.name}.</p>
      <ByHand s={s} stop={stop} reread={still}/>
      {!open && <div style={s.row}><button type="button" className="pressBtn" style={s.other} data-testid="sg-lift-open" onClick={() => setOpen(true)}>Lift the stop</button></div>}
      {open && <>
        <div>
          <label htmlFor={`sg-lift-${stop.id}`} style={s.fieldLabel}>Why you are lifting it</label>
          <div style={{ ...s.meta, marginBottom: T.space.xs }}>Kept with the concern, for the DSO alone.</div>
          <textarea id={`sg-lift-${stop.id}`} rows={3} maxLength={2000} style={{ ...s.field, resize: "vertical" }} value={note} data-testid="sg-lift-note"
            onChange={(e) => { setNote(e.target.value); setSaid(null); }}/>
        </div>
        <p style={s.small}>Once lifted, everything {stop.name} held at {school} counts again. Matches and trips given to somebody else meanwhile stay with them.</p>
        <Said s={s} said={said}/>
        {step && <Covered step={step} onRetry={() => { setStep(null); setSaid({ text: "Thank you. Now press Lift.", sure: true }); }} testId="sg-lift-step"/>}
        <div style={s.row}>
          <button type="button" className="pressBtn" style={s.big} aria-busy={busy || undefined} data-testid="sg-lift" onClick={lift}>{busy ? "Lifting…" : `Lift it for ${stop.name}`}</button>
          <button type="button" className="pressBtn" style={s.other} onClick={() => { if (!busy) { setOpen(false); setSaid(null); setStep(null); } }}>Keep it</button>
        </div>
      </>}
    </div>
  );
}

/**
 * The parent links he holds that a person made by hand (db/252). The stop leaves each as it is: she pauses one, or
 * says that it stands, and the page keeps who said so and when.
 * @param {{ s: any, stop: Stop, reread: () => Promise<any> }} p
 */
function ByHand({ s, stop, reread }) {
  const [busy, setBusy] = useState(/** @type {string | null} */ (null)), [step, setStep] = useState(/** @type {any} */ (null));
  const [said, setSaid] = useState(/** @type {{ text: string, sure: boolean } | null} */ (null));
  if (!stop.links?.length) return null;
  const say = async (/** @type {any} */ l, /** @type {boolean} */ stands) => {
    if (busy) return;
    setBusy(l.id); setSaid(null); setStep(null);
    try {
      await api(`/api/safeguarding/parent-links/${l.id}`, { method: "POST", body: { stands } });
      setSaid({ text: stands ? `The link to ${l.name} stands. ${stop.name} reads him as a parent does.` : `The link to ${l.name} is paused. ${stop.name} reads nothing of him until you let it stand.`, sure: true });
      await reread().catch(() => {});
    } catch (/** @type {any} */ e) {
      const need = stepNeeded(e);
      setStep(need);
      setSaid({ text: need ? "Nothing was changed. Touch your phone, then press it again." : e?.code === "guardian_link_yours" ? "You made this link yourself, so somebody else says that it stands." : "That did not go through. Read the list again: it says what is so.", sure: !unsure(e) });
      if (unsure(e)) await reread().catch(() => {});
    }
    setBusy(null);
  };
  return (
    <div data-testid="sg-stop-links" style={{ display: "flex", flexDirection: "column", gap: T.space.sm }}>
      <div style={s.fieldLabel}>Linked as a parent by hand</div>
      <p style={s.small}>The stop leaves these as they are. Check each: is this {stop.name}&apos;s own child?</p>
      <Said s={s} said={said}/>
      {step && <Covered step={step} onRetry={() => { setStep(null); setSaid({ text: "Thank you. Now press it again.", sure: true }); }} testId="sg-link-step"/>}
      {stop.links.map((l) => {
        const word = !l.said || (l.said === "pause") !== l.waits ? null : `${l.said === "pause" ? "Paused" : "Let stand"} by ${l.saidBy} on ${dayWords(l.saidOn ?? "")}`;
        return (
          <div key={l.id} data-testid="sg-stop-link" style={{ display: "flex", flexDirection: "column", gap: T.space.xs, paddingTop: T.space.sm, borderTop: `1px solid ${T.line.normal}` }}>
            <p style={{ ...s.body, color: T.content.primary }}>{l.name}{l.side ? `, ${l.side}` : ""}: since {dayWords(l.since)}{l.by ? `, by ${l.by}` : ""}</p>
            <p style={s.small} data-testid="sg-stop-link-word">{word ?? (l.waits ? "Not confirmed yet" : "Not looked at yet")}. {l.waits ? `${stop.name} reads nothing by it.` : `${stop.name} reads ${l.name} as a parent does.`}{l.yours ? " You made this one yourself, so somebody else says that it stands." : ""}</p>
            <div style={s.row}>
              {(!l.waits || l.said !== "pause") && <button type="button" className="pressBtn" style={s.other} disabled={!!busy} data-testid="sg-link-pause" aria-label={`Pause this link: ${l.name}`} onClick={() => say(l, false)}>{busy === l.id ? "Working…" : "Pause this link"}</button>}
              {(l.waits || l.said !== "stand") && !l.yours && <button type="button" className="pressBtn" style={s.other} disabled={!!busy} data-testid="sg-link-stand" aria-label={`Let it stand: ${l.name}`} onClick={() => say(l, true)}>{busy === l.id ? "Working…" : "Let it stand"}</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Before the press: what stops, what doesn't, who is told. @param {{ s: any, p: Person, school: string, above: string | null }} o */
function Before({ s, p, school, above }) {
  return (
    <>
      {[busWords(p), onTheRoadWords(p)].filter(Boolean).map((x) => <p key={x} style={s.strong} data-testid="sg-stop-road">{x}</p>)}
      <div data-testid="sg-stop-what">
        <div style={s.fieldLabel}>What stops</div>
        <ul style={s.list}>{stopsWords(p, school).map((x) => <li key={x} style={{ ...s.body, color: T.content.primary }}>{x}</li>)}</ul>
      </div>
      <div data-testid="sg-stop-stays">
        <div style={s.fieldLabel}>What doesn't</div>
        <ul style={s.list}>{staysWords(p).map((x) => <li key={x} style={s.body}>{x}</li>)}</ul>
      </div>
      <p style={s.body} data-testid="sg-stop-told">{toldWords(p, school)}{above ? ` ${above}` : ""}</p>
    </>
  );
}

/**
 * The card on a concern. Drawn only for an officer the server gives it to; to anybody else there is nothing here.
 * @param {{ s: any, concernId: string, onDone: () => void }} p
 */
export function StopCard({ s: page, concernId, onDone }) {
  const s = more(page);
  const [card, setCard] = useState(/** @type {any} */ (null));
  const [failed, setFailed] = useState(/** @type {any} */ (null));
  const [chosen, setChosen] = useState("");
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {{ text: string, sure: boolean } | null} */ (null));
  const [step, setStep] = useState(/** @type {any} */ (null));
  const gone = useRef(false), head = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const load = useCallback(async () => {
    const r = await api(`/api/safeguarding/concerns/${concernId}/stops`);
    if (!gone.current) { setCard(r); setFailed(null); }
    return r;
  }, [concernId]);
  const read = useCallback(() => { setFailed(null); load().catch((e) => { if (!gone.current) setFailed(e); }); }, [load]);
  useEffect(() => { gone.current = false; read(); return () => { gone.current = true; }; }, [read]);

  if (failed && !card) {
    const covered = isCovered(failed) || stepNeeded(failed);
    if (!covered && failed.status === 404) return null;
    return (
      <section style={s.card} data-testid="sg-stop-card">
        <h2 style={s.h2}>Stop an adult's work</h2>
        {covered ? <Covered step={stepOf(failed) ?? stepNeeded(failed)} onRetry={read} testId="sg-stop-covered"/> : <>
          <p role="alert" style={s.body}>This part didn't load, so you can't stop anybody from here yet. If it can't wait, act in person or by phone.</p>
          <div><button type="button" className="pressBtn" style={s.secondary} onClick={read}>Try again</button></div>
        </>}
      </section>
    );
  }
  if (!card) return null;

  const live = card.stopped.filter((/** @type {Stop} */ z) => !z.liftedAt), past = card.stopped.filter((/** @type {any} */ z) => z.liftedAt && z.here);
  /** @type {Person[]} */
  const all = [...(card.named && !card.named.pupil && !live.some((/** @type {Stop} */ z) => z.personId === card.named.personId) ? [card.named] : []), ...card.people];
  const p = all.find((x) => x.personId === chosen) ?? (card.named && all[0]?.personId === card.named.personId ? all[0] : null);
  if (!card.open && !live.length && !past.length) return null;

  const isStopped = async (/** @type {string} */ personId) => (await load()).stopped.some((/** @type {Stop} */ z) => z.personId === personId && !z.liftedAt);
  const settle = (/** @type {string} */ text) => { setAsking(false); setBusy(false); setChosen(""); setSaid({ text, sure: true }); onDone(); load().catch(() => {}); head.current?.focus(); };
  const stop = async () => {
    if (busy || !p) return;
    setBusy(true); setSaid(null); setStep(null);
    try {
      const r = await surely({ gone, say: (text) => setSaid({ text, sure: false }), waiting: `No answer yet. Checking whether ${p.name} was stopped. Keep this page open. If it can't wait, act in person or by phone.`,
        press: () => api(`/api/safeguarding/concerns/${concernId}/stops`, { method: "POST", body: { personId: p.personId, schoolId: card.schoolId } }), settled: () => isStopped(p.personId) });
      if (r === "done") { settle(`${p.name} is stopped at ${card.schoolName}.`); return; }
      setSaid({ text: `${p.name} is not stopped. Press Stop again: pressing twice does no harm.`, sure: true });
    } catch (/** @type {any} */ e) {
      if (e?.code === "already_stopped") { settle(`${p.name} is stopped at ${card.schoolName}.`); return; }
      const need = stepNeeded(e);
      setStep(need); setSaid({ text: need ? `${p.name} is not stopped yet. Touch your phone, then press Stop again.` : stopRefused(e?.code, p.name), sure: true });
    }
    setBusy(false);
  };

  return (
    <section style={s.card} aria-labelledby="sg-stop-h" data-testid="sg-stop-card">
      <h2 id="sg-stop-h" ref={head} tabIndex={-1} style={{ ...s.h2, outline: "none" }}>Stop an adult's work</h2>
      {!asking && <Said s={s} said={said}/>}
      {live.map((/** @type {Stop} */ z) => <Stopped key={z.id} s={s} stop={z} school={card.schoolName} still={() => isStopped(z.personId)}
        onLifted={(name) => settle(`The stop is lifted. ${name} can work at ${card.schoolName} again.`)}/>)}
      {card.open && !asking && <>
        {!live.length && <p style={s.body}>While this concern is open you can stop an adult working with children at {card.schoolName}. It isn't a finding against them, and you can lift it.</p>}
        {all.length > (card.named && p ? 1 : 0) && (
          <div>
            <label htmlFor="sg-stop-who" style={s.fieldLabel}>{live.length ? "Stop somebody else" : "Who"}</label>
            <select id="sg-stop-who" style={s.field} value={p?.personId ?? ""} data-testid="sg-stop-who" onChange={(e) => { setChosen(e.target.value); setSaid(null); }}>
              {!p && <option value="">Choose an adult at the school</option>}
              {all.map((x) => <option key={x.personId} value={x.personId}>{x.name}{x.roles.length ? ` · ${x.roles.join("; ")}` : ""}</option>)}
            </select>
          </div>
        )}
        {p?.owner ? <p style={s.strong} data-testid="sg-stop-owner">{ownerWords(p, card.above ?? [])}</p> : p ? <div style={s.row}><button type="button" className="pressBtn" style={s.other} data-testid="sg-stop-open" onClick={() => { setSaid(null); setAsking(true); }}>Stop {p.name}…</button></div>
          : !all.length && <p style={s.small}>No other adult works at {card.schoolName} now.</p>}
        {p && !p.owner && <p style={s.meta}>You see exactly what stops before you decide.</p>}
      </>}
      {card.open && asking && p && (
        <div style={s.panel} data-testid="sg-stop-ask">
          <div>
            <h3 style={{ ...s.strong, fontSize: "16px", margin: 0 }}>Stop {p.name}?</h3>
            {p.roles.length > 0 && <p style={s.small}>{p.roles.join("; ")}</p>}
          </div>
          <Before s={s} p={p} school={card.schoolName} above={aboveWords(p, card.named?.personId === p.personId, card.above ?? [])}/>
          <Said s={s} said={said}/>
          {step && <Covered step={step} onRetry={() => { setStep(null); setSaid({ text: `Thank you. ${p.name} is not stopped yet: now press Stop.`, sure: true }); }} testId="sg-stop-step"/>}
          <div style={s.row}>
            <button type="button" className="pressBtn" style={s.big} aria-busy={busy || undefined} data-testid="sg-stop-go" onClick={stop}>{busy ? "Stopping…" : `Stop ${p.name}`}</button>
            <button type="button" className="pressBtn" style={s.other} data-testid="sg-stop-not" onClick={() => { if (!busy) { setAsking(false); setSaid(null); setStep(null); } }}>Not now</button>
          </div>
        </div>
      )}
      {past.map((/** @type {Stop} */ z) => (
        <p key={z.id} style={s.small} data-testid="sg-stop-past">{z.name} was stopped from {when(z.since)} to {when(z.liftedAt)}. Lifted by {z.liftedBy}: {z.note}</p>
      ))}
    </section>
  );
}

/** Everybody stopped now whom she may lift, on her own page: also after its concern is closed. @param {{ s: any, nonce: number }} p */
export function StoppedNow({ s: page, nonce }) {
  const s = more(page);
  const [rows, setRows] = useState(/** @type {(Stop & { schoolName: string })[]} */ ([]));
  // The province's officer: every stop at the schools under her, open and lifted.
  const [under, setUnder] = useState(/** @type {(Stop & { schoolName: string })[]} */ ([]));
  const [state, setState] = useState(/** @type {"reading" | "read" | "failed"} */ ("reading"));
  const [shut, setShut] = useState(/** @type {any} */ (null));
  const [said, setSaid] = useState(/** @type {{ text: string, sure: boolean } | null} */ (null));
  const read = useCallback(async () => {
    const r = await api("/api/safeguarding/stops");
    const own = r?.rows ?? [], hers = (r?.under ?? []).filter((/** @type {Stop} */ z) => !own.some((/** @type {Stop} */ x) => x.id === z.id));
    setRows([...own, ...hers.filter((/** @type {Stop} */ z) => !z.liftedAt)]); setUnder(hers.filter((/** @type {Stop} */ z) => z.liftedAt)); setShut(isCovered(r) ? stepOf(r) : null); setState("read");
    return [...own, ...hers.filter((/** @type {Stop} */ z) => !z.liftedAt)];
  }, []);
  const again = useCallback(() => { read().catch((e) => { const step = stepNeeded(e); setShut(step); setState(step ? "read" : "failed"); }); }, [read]);
  useEffect(() => { again(); }, [again, nonce]);
  // Nobody stopped is no card. One that didn't load is said: somebody may be.
  if (!said && !shut && (state === "reading" || (state === "read" && !rows.length && !under.length))) return null;
  return (
    <section style={s.card} aria-labelledby="sg-stopped-h" data-testid="sg-stopped-now">
      <h2 id="sg-stopped-h" style={s.h2}>Stopped from working with children</h2>
      <Said s={s} said={said}/>
      {shut && <Covered step={shut} onRetry={again} testId="sg-stopped-covered"/>}
      {state === "failed" && <>
        <p role="alert" style={s.body}>This list didn't load. Anybody you stopped is still stopped.</p>
        <div><button type="button" className="pressBtn" style={s.secondary} onClick={again}>Try again</button></div>
      </>}
      {state === "read" && !shut && !rows.length && <p style={s.small}>Nobody is stopped now.</p>}
      {rows.map((z) => <Stopped key={z.id} s={s} stop={z} school={z.schoolName} still={async () => (await read()).some((/** @type {Stop} */ x) => x.id === z.id)}
        onLifted={(name) => { setSaid({ text: `The stop is lifted. ${name} can work at ${z.schoolName} again.`, sure: true }); again(); }}/>)}
      {under.length > 0 && <div style={{ display: "flex", flexDirection: "column", gap: T.space.sm }} data-testid="sg-under-lifted">
        <h3 style={{ ...s.strong, margin: 0 }}>Lifted, at your schools</h3>
        {under.map((z) => <p key={z.id} style={s.small}>{z.name}, {z.schoolName}: stopped by {z.by} from {when(z.since)} to {when(z.liftedAt)}. Lifted by {z.liftedBy}: {z.note}</p>)}
      </div>}
    </section>
  );
}
