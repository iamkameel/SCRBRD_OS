/**
 * The log, on the screen (docs/design/GROUND_STAFF.md §2.2, §2.5; db/231): eight picture buttons, one tap each, "Same
 * as yesterday", today's entries with undo and change, and the match-day list ticked from what was logged.
 *
 * ONE TAP RECORDS, as he last did it. Held, or with Details on, the button opens the rest first. Every entry is kept on
 * the phone and then sent (kept.jsx), with the time it was done; the row says which.
 *
 * WHO UNDOES WHAT: whoever made an entry, until midnight, on its row; after that anybody who keeps the ground corrects
 * it there: a new entry, the old one kept and struck through. "It wasn't done" is one of the corrections.
 *
 * The same pieces serve the office entering it for him (logcard.jsx): `forWhom` says who did it and when.
 */
import { useEffect, useMemo, useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { profile } from "../../lib/session.js";
import { saClock, saDate } from "../../lib/saTime.js";
import { dayWords } from "../../lib/league.js";
import { minutesWords } from "../../lib/groundsDay.js";
import { dropKept, keepWork, undoWork, unrefuse } from "../../lib/groundKept.js";
import { KINDS, STRIP_KINDS, sameAgain, keepOffOwnWords, keepOffWords, keepingOff, kindOf, laidLog, oneTap, readyLines, stands, stripOf, whenWords, workWords, yesterdays } from "../../lib/groundLog.js";
import { Where } from "./kept.jsx";
import { BigButton, Note, Picture, PictureButton, PictureRow, Stepper, sayStyle } from "./big.jsx";

/** @typedef {import("../../lib/groundLog.js").Work} Work */
const HOUR = 3600000;
const PAIR = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" };
const H3 = () => ({ fontFamily: D.head, fontSize: "18px", fontWeight: 800, color: D.textPrimary, margin: "0 0 6px" });

/**
 * The log of every ground this person keeps (or one of them), with what this phone holds laid over it.
 * @param {ReturnType<typeof import("./kept.jsx").useKept>} keeping
 * @param {{ groundId?: string | null, days?: number, nonce?: number, on: boolean, nameOf?: (id: string) => string }} o
 */
export function useWorkLog({ who, kept, sentWork, send, logged }, { groundId = null, days = 14, nonce = 0, on, nameOf }) {
  const [read, setRead] = useState({ rows: /** @type {Work[]} */ ([]), loading: true, error: /** @type {string | null} */ (null) });
  useEffect(() => {
    if (!on || !signedIn()) { setRead({ rows: [], loading: false, error: null }); return undefined; }
    let off = false;
    const one = groundId ? `&groundId=${groundId}` : "";
    api(`/api/ground-work?days=${days}${one}`)
      .then((r) => { if (!off) setRead({ rows: r.entries, loading: false, error: null }); })
      .catch((e) => { if (!off) setRead((s) => ({ ...s, loading: false, error: e?.code || "unreachable" })); });
    return () => { off = true; };
  }, [on, groundId, days, nonce, logged]);
  const me = profile()?.user?.name ?? "You";
  const all = useMemo(() => laidLog(read.rows, kept.work, sentWork, me, nameOf), [read.rows, kept.work, sentWork, me, nameOf]);
  return {
    ...read, me,
    of: (/** @type {string} */ id) => all.filter((e) => e.groundId === id),
    say: (/** @type {string} */ id, /** @type {any[]} */ entries) => { const at = Date.now(); entries.forEach((e, i) => keepWork(who, id, e, at + i)); send(); },
    undo: (/** @type {Work} */ e) => { undoWork(who, e.groundId, e.id, Date.now()); send(); },
    retry: (/** @type {string} */ id) => { unrefuse(who, "work", id); send(); },
    letGo: (/** @type {string} */ id) => dropKept(who, "work", id),
  };
}
/** @typedef {ReturnType<typeof useWorkLog>} Log */

/** The next whole hour, and the four times he is offered: his to choose, and nothing the app advises. @param {number} now */
function safeTimes(now) {
  const on = (/** @type {number} */ days, /** @type {string} */ hm) => Date.parse(`${saDate(now + days * 24 * HOUR)}T${hm}:00+02:00`);
  return [on(0, "18:00"), on(1, "06:00"), on(1, "12:00"), on(1, "18:00")].filter((t) => t > now);
}

/** "3 days before the match". @param {number} n */
export const beforeWords = (n) => (n === 0 ? "On the day of the match" : n === 1 ? "The day before" : `${n} days before`);

/**
 * The rest of an entry. Nothing in it is required. `plan` is a line of his routine instead (routine.jsx): how many days
 * before, which he says, and only what the next tap would carry.
 * @param {{ kind: string, start: any, correcting?: Work | null, now: number, whenAsked: boolean, strip?: boolean, plan?: boolean, onSave: (entry: any) => void, onCancel: () => void }} p
 */
export function Details({ kind, start, correcting = null, now, whenAsked, strip = !!correcting?.stripId, plan = false, onSave, onCancel }) {
  const k = (strip && STRIP_KINDS.find((x) => x.kind === kind)) || kindOf(kind);
  const [said, setSaid] = useState(/** @type {Record<string, any>} */ (start));
  const [noteOpen, setNoteOpen] = useState(false);
  const [ago, setAgo] = useState(0);
  const set = (/** @type {string} */ f) => (/** @type {any} */ v) => setSaid((s) => ({ ...s, [f]: v }));
  const hourAgo = (/** @type {string} */ f) => (said[f] ? Math.max(0, Math.round((now - Date.parse(said[f])) / HOUR)) : null);
  const setHour = (/** @type {string} */ f) => (/** @type {number} */ n) => set(f)(new Date(now - n * HOUR).toISOString());
  const agoWords = (/** @type {number} */ n) => (n === 0 ? "Just now" : `${minutesWords(n * 60)} ago`);
  const nextHour = Math.ceil(now / HOUR) * HOUR;
  const until = said.keepOffUntil ? Date.parse(said.keepOffUntil) : null;
  const save = () => {
    const entry = Object.fromEntries(Object.entries({ kind, ...said, note: said.note?.trim() }).filter(([, v]) => v != null && v !== ""));
    // The rain cannot stop before it started: the start he gave stands.
    if (entry.rainFrom && entry.rainTo && entry.rainTo < entry.rainFrom) delete entry.rainTo;
    onSave({ ...entry, ...(ago ? { agoMs: ago * HOUR } : {}), ...(correcting ? { corrects: correcting.id } : {}) });
  };
  return (
    <div role="group" aria-label={correcting ? "Correct it" : `${k.word}: details`} data-testid="gk-log-form" style={{ margin: "4px 0 16px" }}>
      <h4 style={{ ...H3(), fontSize: "16px" }}>{correcting ? `Correct: ${workWords(correcting)}, ${whenWords(correcting.doneAt, now)}` : k.word}</h4>
      {plan && <Stepper label="When" value={said.before ?? null} words={beforeWords} step={1} min={0} max={14} start={1} onChange={set("before")} testid="gk-log-before"/>}
      {k.method && <PictureRow label={k.method.label} options={k.method.options} value={said.method ?? null} onChange={(v) => set("method")(v ?? (kind === "covers" ? said.method : null))} testid="gk-log-method"/>}
      {k.part && <PictureRow label={k.part.label} options={k.part.options} value={said.part ?? null} onChange={set("part")} testid="gk-log-part"/>}
      {k.wet && !plan && <PictureRow label="Underneath" options={[{ value: true, word: "Wet", picture: "droplet" }, { value: false, word: "Dry", picture: "sun" }]} value={said.wet ?? null} onChange={set("wet")} testid="gk-log-wet"/>}
      {k.minutes && <Stepper label="For how long" value={said.minutes ?? null} words={minutesWords} step={5} min={5} max={600} start={15} onChange={set("minutes")} testid="gk-log-minutes"/>}
      {k.weight && <Stepper label="Weight of the roller" value={said.weightKg ?? null} words={(n) => `${n} kg`} step={50} min={50} max={5000} start={500} onChange={set("weightKg")} testid="gk-log-weight"/>}
      {k.height && <Stepper label="Cut at" value={said.heightMm ?? null} words={(n) => `${n} mm`} step={1} min={1} max={100} start={10} onChange={set("heightMm")} testid="gk-log-height"/>}
      {k.rain && <>
        <Stepper label="In the gauge" value={said.mm ?? null} words={(n) => `${n} mm`} step={1} min={0} max={300} start={5} onChange={set("mm")} testid="gk-log-mm"/>
        <Stepper label="It started" value={hourAgo("rainFrom")} words={agoWords} step={1} min={0} max={48} start={2} onChange={setHour("rainFrom")} testid="gk-log-from"/>
        <Stepper label="It stopped" value={hourAgo("rainTo")} words={agoWords} step={1} min={0} max={48} start={0} onChange={setHour("rainTo")} testid="gk-log-to"/>
      </>}
      {k.keepOff && !plan && <>
        <div role="group" aria-label="Children may walk on it again at" style={{ marginBottom: "8px" }}>
          <p style={sayStyle({ fontWeight: 700, marginBottom: "2px" })}>Children may walk on it again at</p>
          <p style={sayStyle()}>Everyone at the school is told to keep off until then. If you give no time, they are told to ask you.</p>
          <div style={PAIR}>
            {safeTimes(now).map((t) => <BigButton key={t} aria-pressed={until === t} kind={until === t ? "main" : "quiet"} data-testid="gk-log-safe" onClick={() => set("keepOffUntil")(until === t ? null : new Date(t).toISOString())}>{whenWords(t, now)}</BigButton>)}
          </div>
        </div>
        <Stepper label="Or an hour more or less" value={until} words={(t) => whenWords(t, now)} step={HOUR} min={nextHour} max={nextHour + 60 * 24 * HOUR} start={nextHour} onChange={(t) => set("keepOffUntil")(new Date(t).toISOString())} testid="gk-log-until"/>
      </>}
      {!correcting && !plan && whenAsked && <Stepper label="Done" value={ago} words={agoWords} step={1} min={0} max={23} start={0} onChange={setAgo} testid="gk-log-ago"/>}
      {!plan && <Note value={said.note ?? null} open={noteOpen} onOpen={() => setNoteOpen(true)} onChange={set("note")} id="gk-log-note" testid="gk-log-note" label={k.note ?? "Note"}
        reads="The director and the office can read it. Name no child."/>}
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px", marginBottom: "8px" }}>
        <BigButton kind="main" disabled={plan && said.before == null} data-testid="gk-log-save" onClick={save}>{correcting ? "Save the correction" : plan ? "Put it in the routine" : "Record it"}</BigButton>
        <BigButton data-testid="gk-log-cancel" onClick={onCancel}>Cancel</BigButton>
      </div>
      {correcting && <BigButton data-testid="gk-log-never" onClick={() => onSave({ kind: "none", corrects: correcting.id })}>It wasn't done</BigButton>}
    </div>
  );
}

/** Who did it, as the row says it. @param {Work} e */
const byWords = (e) => `${e.own ? "You" : e.doneBy}${e.enteredBy ? `, entered by ${e.mine ? "you" : e.enteredBy}` : ""}`;

/**
 * One entry: what, when and by whom; opened, what can be done about it.
 * @param {{ e: Work, log: Work[], open: boolean, onOpen: () => void, work: Log, now: number, onCorrect: (e: Work) => void, dated?: boolean }} p
 */
function Row({ e, log, open, onOpen, work, now, onCorrect, dated = false }) {
  const gone = !!e.undoneAt || !!e.correctedBy;
  const old = e.corrects ? log.find((x) => x.id === e.corrects) : null;
  const mayUndo = e.mine && !gone && !e.refused && saDate(e.saidAt) === saDate(now);
  const mayCorrect = stands(e) && e.kind !== "check";
  const state = e.undoneAt ? `Undone at ${saClock(e.undoneAt)}.` : e.correctedBy ? "Corrected." : e.unsent && !e.refused ? "Kept on this phone. Not sent yet." : "";
  const words = (
    <span style={{ display: "block", textAlign: "left", width: "100%" }}>
      <span style={{ display: "block", textDecoration: gone ? "line-through" : "none" }}>{workWords(e)}</span>
      <span style={{ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 400 }}>{dated ? whenWords(e.doneAt, now) : saClock(e.doneAt)} · {byWords(e)}</span>
      {e.keepOffUntil && !gone && <span style={{ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 400 }}>Keep off until {whenWords(e.keepOffUntil, now)}</span>}
      {e.note && <span style={{ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 400, overflowWrap: "anywhere" }}>{e.note}</span>}
      {old && <span style={{ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 400 }}>Corrects: {workWords(old)}</span>}
      {state && <span data-testid="gk-log-state" style={{ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 600 }}>{state}</span>}
    </span>
  );
  return (
    <li data-testid="gk-log-row" data-id={e.id} data-state={e.undoneAt ? "undone" : e.correctedBy ? "corrected" : e.refused ? "refused" : e.unsent ? "kept" : "sent"} style={{ listStyle: "none", marginBottom: "8px" }}>
      {mayUndo || mayCorrect
        ? <BigButton aria-expanded={open} onClick={onOpen} data-testid="gk-log-open">{words}</BigButton>
        : <div style={{ ...sayStyle({ fontSize: "16px", margin: 0 }), fontFamily: D.head, fontWeight: 700, padding: "10px 14px" }}>{words}</div>}
      {e.refused && <div style={{ marginTop: "8px" }}><Where entry={{ refused: e.refused }} name="gk-log" onRetry={() => work.retry(e.id)} onDrop={() => work.letGo(e.id)}/></div>}
      {e.undoRefused && <div style={{ marginTop: "8px" }}><Where entry={{ refused: e.undoRefused.code }} name="gk-log-undo" onRetry={() => work.retry(e.undoRefused?.id ?? "")} onDrop={() => work.letGo(e.undoRefused?.id ?? "")}/></div>}
      {open && (mayUndo || mayCorrect) && (
        <div style={{ ...(mayUndo && mayCorrect ? PAIR : { display: "grid" }), marginTop: "8px" }}>
          {mayUndo && <BigButton data-testid="gk-log-undo" onClick={() => work.undo(e)}><Picture name="undo-2" size={22}/>Undo</BigButton>}
          {mayCorrect && <BigButton data-testid="gk-log-correct" onClick={() => onCorrect(e)}><Picture name="pencil" size={22}/>Correct</BigButton>}
        </div>
      )}
    </li>
  );
}

/** Entries, newest first, one of them open. `days` heads each day. @param {{ rows: Work[], log: Work[], work: Log, now: number, ground: any, days?: boolean, label: string }} p */
export function Entries({ rows, log, work, now, ground, days = false, label }) {
  const [openId, setOpenId] = useState(/** @type {string | null} */ (null));
  const [fixing, setFixing] = useState(/** @type {Work | null} */ (null));
  // The one form, over the list: the entry it corrects stays in the list beneath it.
  if (fixing) {
    const { method, part, minutes, mm, weightKg, heightMm, wet, note, keepOffUntil, rainFrom, rainTo } = fixing;
    return <Details key={fixing.id} kind={fixing.kind} start={{ method, part, minutes, mm, weightKg, heightMm, wet, note, keepOffUntil, rainFrom, rainTo }} correcting={fixing} now={now} whenAsked={false}
      onCancel={() => setFixing(null)} onSave={(entry) => { work.say(ground.id, [entry]); setFixing(null); setOpenId(null); }}/>;
  }
  return (
    <ul aria-label={label} style={{ margin: 0, padding: 0 }}>
      {rows.map((e, i) => {
        const day = /** @type {string} */ (saDate(e.doneAt));
        const row = <Row key={e.id} e={e} log={log} open={openId === e.id} onOpen={() => setOpenId(openId === e.id ? null : e.id)} work={work} now={now} onCorrect={setFixing} dated={!days && day !== saDate(now)}/>;
        return days && (i === 0 || day !== saDate(rows[i - 1].doneAt))
          ? [<li key={`day-${day}`} style={{ listStyle: "none", ...sayStyle({ fontWeight: 700, margin: "14px 0 6px" }) }}>{day === saDate(now) ? "Today" : dayWords(day)}</li>, row] : row;
      })}
    </ul>
  );
}

const SHOWN = 4;

/**
 * What was done here today, and the eight buttons; or, with a `strip`, what was done to that strip alone.
 * @param {{ ground: any, work: Log, today: string, now: number, strip?: import("../../lib/groundStrips.js").Strip | null, forWhom?: { name: string, more: () => Record<string, any> | null } | null }} p
 */
export function WorkLog({ ground, work, today, now, strip = null, forWhom = null }) {
  const [details, setDetails] = useState(false);
  const [form, setForm] = useState(/** @type {string | null} */ (null));
  const [same, setSame] = useState(/** @type {string[] | null} */ (null));
  const [all, setAll] = useState(false), [earlier, setEarlier] = useState(false);
  const whole = work.of(ground.id), log = strip ? whole.filter((e) => e.stripId === strip.id) : whole;
  const place = strip ? { stripId: strip.id, stripKind: strip.kind, stripNumber: strip.number } : {};
  const tap = (/** @type {string} */ kind) => oneTap(kind, whole, his, strip?.id ?? null);
  const rows = log.filter((e) => e.kind !== "check");
  const todays = rows.filter((e) => saDate(e.doneAt) === today || saDate(e.saidAt) === today);
  const older = rows.filter((e) => !todays.includes(e));
  const ago = yesterdays(log, today);
  const his = forWhom ? (/** @type {Work} */ e) => e.doneBy === forWhom.name : (/** @type {Work} */ e) => e.own;
  const say = (/** @type {any[]} */ entries) => {
    const more = forWhom ? forWhom.more() : {};
    if (!more) return;
    work.say(ground.id, entries.map((e) => ({ ...e, ...place, ...more })));
    setForm(null); setSame(null); setDetails(false);
  };
  const openForm = (/** @type {string} */ kind) => { setForm(kind); setSame(null); };
  const off = keepingOff(log, now);
  return (
    <div data-testid="gk-log" role="group" aria-label={`The log of ${ground.name}${strip ? `, ${stripOf(place)}` : ""}`} style={{ marginBottom: "16px" }}>
      {off.map((e) => (
        <div key={e.id} data-testid="gk-keep-off" style={{ marginBottom: "12px" }}>
          <p role="status" style={sayStyle({ fontSize: "16px", fontWeight: 600 })}><Picture name="triangle-alert" size={18}/> {(forWhom ? keepOffWords : keepOffOwnWords)(e, now)}</p>
          <BigButton data-testid="gk-safe-now" onClick={() => work.say(ground.id, [{ kind: "feed_spray", ...(e.method ? { method: e.method } : {}), ...(e.note ? { note: e.note } : {}), safeNow: true, corrects: e.id }])}>Children may walk on it now</BigButton>
        </div>
      ))}
      <h3 style={H3()}>{forWhom ? `What did ${forWhom.name} do?` : strip ? `What did you do to ${stripOf(place)}?` : "What did you do?"}</h3>
      <p data-testid="gk-log-reads" style={sayStyle()}>One tap records it. The director reads what {forWhom ? "was" : "you"} {forWhom ? "done and when, with both your names" : "did and when, with your name"}.</p>
      {ago.length > 0 && same === null && !form && <div style={{ marginBottom: "8px" }}><BigButton data-testid="gk-same" onClick={() => setSame(ago.filter((e) => e.kind !== "feed_spray").map((e) => e.id))}>Same as yesterday</BigButton></div>}
      {same && (
        <div role="group" aria-label="Same as yesterday" data-testid="gk-same-list" style={{ display: "grid", gap: "8px", marginBottom: "16px" }}>
          <p style={sayStyle({ margin: 0 })}>Yesterday's work here. Tap to take a tick off, or to put one on.</p>
          {ago.map((e) => {
            const on = same.includes(e.id);
            return <BigButton key={e.id} aria-pressed={on} data-testid="gk-same-row" onClick={() => setSame(on ? same.filter((x) => x !== e.id) : [...same, e.id])}><Picture name={on ? "circle-check" : "square"} size={22}/>{workWords(sameAgain(e))}</BigButton>;
          })}
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px" }}>
            <BigButton kind="main" disabled={!same.length} data-testid="gk-same-save" onClick={() => say(ago.filter((e) => same.includes(e.id)).map(sameAgain))}>Record these now</BigButton>
            <BigButton onClick={() => setSame(null)}>Cancel</BigButton>
          </div>
        </div>
      )}
      {form
        ? <Details key={form} kind={form} start={tap(form)} strip={!!strip} now={now} whenAsked={!forWhom} onSave={(entry) => say([entry])} onCancel={() => setForm(null)}/>
        : <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(80px, 1fr))", gap: "8px", marginBottom: "8px" }}>
              {(strip ? STRIP_KINDS : KINDS).map((k) => <PictureButton key={k.kind} picture={k.picture} word={k.kind === "covers" ? `Covers ${tap("covers").method}` : k.word} testid={`gk-log-${k.kind}`}
                onClick={() => (details ? openForm(k.kind) : say([tap(k.kind)]))} onHold={() => openForm(k.kind)}/>)}
            </div>
            <div style={{ marginBottom: "12px" }}>
              <BigButton aria-pressed={details} kind={details ? "main" : "quiet"} data-testid="gk-log-details" onClick={() => setDetails(!details)}>
                {details ? "Now tap what you want to say more about" : "Details: say more before it is recorded"}</BigButton>
            </div>
          </>}
      {todays.length > 0 && <>
        <h4 style={{ ...H3(), fontSize: "16px" }}>Today</h4>
        <Entries rows={all ? todays : todays.slice(0, SHOWN)} log={log} work={work} now={now} ground={ground} label="Recorded today"/>
        {todays.length > SHOWN && !all && <BigButton data-testid="gk-log-all" onClick={() => setAll(true)}>Show all of today's</BigButton>}
      </>}
      {work.error && <p role="status" data-testid="gk-log-unread" style={sayStyle({ color: textOn(D.rose), marginTop: "8px" })}>Could not read what was recorded before. What you tap is still kept.</p>}
      {older.length > 0 && !forWhom && <div style={{ marginTop: "8px" }}>
        <BigButton aria-expanded={earlier} data-testid="gk-log-earlier" onClick={() => setEarlier(!earlier)}>Earlier days</BigButton>
        {earlier && <Entries rows={older} log={log} work={work} now={now} ground={ground} days label="Recorded on earlier days"/>}
      </div>}
    </div>
  );
}

const ANSWERS = [["ok", "OK"], ["not_ok", "Not OK"], ["not_here", "Not here"]];

/**
 * The match-day list for this ground (§2.5). A line his log answers is ticked by it, and says so; the rest he taps.
 * @param {{ ground: any, work: Log, day: string, now: number }} p
 */
export function MatchReady({ ground, work, day, now }) {
  const [open, setOpen] = useState(false);
  const lines = readyLines(work.of(ground.id), day);
  const asLast = lines.filter((l) => !l.answer && l.last && l.last.answer !== "not_ok");
  const shut = lines.some((l) => l.line === "ambulance" && l.answer === "not_ok");
  const check = (/** @type {string} */ part, /** @type {string} */ answer) => ({ kind: "check", part, answer });
  return (
    <div style={{ marginBottom: "16px" }}>
      <BigButton aria-expanded={open} data-testid="gk-ready-list" onClick={() => setOpen(!open)}><Picture name="clipboard-list" size={24}/>Match-day list</BigButton>
      {open && (
        <div role="group" aria-label={`Match-day list for ${ground.name}, ${dayWords(day)}`} data-testid="gk-ready-lines" style={{ marginTop: "12px" }}>
          <p style={sayStyle()}>What you logged is ticked already. Tap the rest. The director reads it, with your name.</p>
          {shut && <p role="alert" data-testid="gk-ready-shut" style={sayStyle({ fontWeight: 700, color: textOn(D.rose) })}>An ambulance can't get in. Tell the school now: tap Not yet or Can't play above.</p>}
          {asLast.length > 0 && <div style={{ marginBottom: "12px" }}><BigButton data-testid="gk-ready-as-last" onClick={() => work.say(ground.id, asLast.map((l) => check(l.line, l.last?.answer ?? "ok")))}>The rest is as it was last time</BigButton></div>}
          {lines.map((l) => (
            <div key={l.line} role="group" aria-label={l.word} data-testid={`gk-ready-${l.line}`} data-answer={l.answer ?? ""} style={{ marginBottom: "14px" }}>
              <p style={sayStyle({ fontWeight: 700, margin: 0 })}><Picture name={l.picture} size={20}/> {l.word}</p>
              <p data-testid="gk-ready-said" style={sayStyle({ margin: "0 0 6px", fontSize: "14px" })}>{lineWords(l, now)}</p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
                {ANSWERS.map(([v, w]) => <BigButton key={v} aria-pressed={l.answer === v} kind={l.answer === v ? "main" : "quiet"} data-testid={`gk-ready-${l.line}-${v}`}
                  onClick={() => { if (l.answer !== v) work.say(ground.id, [check(l.line, v)]); }}>{w}</BigButton>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Where a line's answer came from. @param {ReturnType<typeof readyLines>[number]} l @param {number} now */
export function lineWords(l, now) {
  if (l.from) return `${l.from.kind === "check" ? "Looked at" : workWords(l.from)} ${whenWords(l.from.doneAt, now)} · ${byWords(l.from)}${l.from.unsent ? ". Kept on this phone" : ""}`;
  return l.last ? `Last time: ${workWords(l.last).split(": ")[1]}, ${whenWords(l.last.doneAt, now)}` : "";
}
