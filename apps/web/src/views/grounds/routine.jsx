/**
 * The ground staff's own routine (docs/design/GROUND_STAFF.md §2.4; db/247): today's work at the top of his day, his
 * routine for the ground and for each strip, and what stops the work. On his screen (keeperday.jsx) and on the ground's
 * page, where the director and the office read it.
 *
 * SCRBRD SUGGESTS NOTHING OF ITS OWN: a line is what was logged before the last matches there, once he says so, or what
 * he set; and each says which. With neither, the screen says how it fills.
 *
 * WHO MAY DO WHAT is Postgres's (db/247): the ground staff at the school change the routine and answer the rain; whoever
 * keeps the grounds says what stops the work and when it is back; the director and the office read the rest. Nobody else
 * is shown it, or asks.
 *
 * WHO UNDOES WHAT: a task tapped done, by "Undo" beside it (it is an entry of the log); a line, by changing it or taking
 * it out; a "skip", by "Do it after all"; a limit, by "Working again", or "Undo" on the day by whoever tapped it. What was
 * not done is told to nobody. Everything said is kept on the phone and then sent (kept.jsx).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { groundStaffAt, profile, schoolsWhere } from "../../lib/session.js";
import { saClock, saDate } from "../../lib/saTime.js";
import { dayWords } from "../../lib/league.js";
import { KINDS, STRIP_KINDS, kindOf, todoWords, whenWords } from "../../lib/groundLog.js";
import { dayAfter, stripName } from "../../lib/groundStrips.js";
import { LIMITS, MACHINES, entryOf, fromWords, laidRoutine, limitOn, limitWords, nextFor, nextTasks, offerWords, rainAsks, rainWords, standing, tasksOn } from "../../lib/groundRoutine.js";
import { dropKept, keepRoutine, landedFor, readBack, unrefuse } from "../../lib/groundKept.js";
import { Card } from "../../ui/primitives.jsx";
import { Where, useKept } from "./kept.jsx";
import { Details, beforeWords } from "./worklog.jsx";
import { useStrips } from "./strips.jsx";
import { BigButton, Note, Picture, PictureButton, PictureRow, Stepper, sayStyle } from "./big.jsx";

/** @typedef {import("../../lib/groundRoutine.js").Said} Said */
/** @typedef {import("../../lib/groundRoutine.js").Task} Task */
/** @typedef {import("../../lib/groundRoutine.js").Line} Line */
/** @typedef {import("../../lib/groundStrips.js").Strip} Strip */
const HOUR = 3600000;
const NONE = /** @type {Said} */ ({ routines: [], offers: [], skips: [], limits: [] });
const H = (/** @type {string} */ size = "18px") => ({ fontFamily: D.head, fontSize: size, fontWeight: 800, color: D.textPrimary, margin: "0 0 6px" });
const TWO = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" };
const small = () => ({ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 400 });

/**
 * The routine, the offers, the answers and the limits this person may read, with what this phone holds laid over them.
 * @param {ReturnType<typeof useKept>} keeping @param {{ groundId?: string | null, grounds: any[], nonce?: number, on: boolean }} o
 */
export function useRoutine({ who, kept, sentRoutine, send, routined }, { groundId = null, grounds, nonce = 0, on }) {
  const [read, setRead] = useState({ ...NONE, loading: true, error: /** @type {string | null} */ (null) });
  useEffect(() => {
    if (!on || !signedIn()) { setRead({ ...NONE, loading: false, error: null }); return undefined; }
    let off = false;
    const gone = Object.keys(landedFor(who, "routine"));
    const one = groundId ? `?groundId=${groundId}` : "";
    api(`/api/ground-routine${one}`)
      .then((r) => { if (off) return; readBack(who, gone, "routine"); setRead({ routines: r.routines, offers: r.offers, skips: r.skips, limits: r.limits, loading: false, error: null }); })
      .catch((e) => { if (!off) setRead((s) => ({ ...s, loading: false, error: e?.code || "unreachable" })); });
    return () => { off = true; };
  }, [on, groundId, nonce, routined, who]);
  const me = profile()?.user?.name ?? "You";
  const said = useMemo(() => laidRoutine(read, sentRoutine, kept.routine, me, (id) => grounds.find((g) => g.id === id)?.school ?? null), [read, sentRoutine, kept.routine, me, grounds]);
  const act = useCallback((/** @type {string} */ ground, /** @type {any} */ a) => { keepRoutine(who, ground, a, Date.now()); send(); }, [who, send]);
  return {
    loading: read.loading, error: read.error, said,
    put: (/** @type {string} */ ground, /** @type {string | null} */ stripId, /** @type {Line[]} */ lines) => act(ground, { routine: { stripId, lines } }),
    skip: (/** @type {Task} */ t, /** @type {string} */ rainId, /** @type {boolean} */ skip) => act(t.ground.id, { skip: { stripId: t.strip?.id ?? null, day: t.day, rainId, skip } }),
    stop: (/** @type {string} */ ground, /** @type {any} */ limit) => act(ground, { limit }),
    back: (/** @type {string} */ ground, /** @type {string} */ id) => act(ground, { end: id }),
    undo: (/** @type {string} */ ground, /** @type {string} */ id) => act(ground, { undo: id }),
    waiting: (/** @type {string} */ ground) => Object.entries(kept.routine).map(([id, e]) => ({ id, ...e })).filter((e) => e.groundId === ground),
    retry: (/** @type {string} */ id) => { unrefuse(who, "routine", id); send(); },
    letGo: (/** @type {string} */ id) => dropKept(who, "routine", id),
  };
}
/** @typedef {ReturnType<typeof useRoutine>} Routines */

/** What waits on this phone, or was refused, for a ground. @param {{ ground: any, routine: Routines }} p */
function Waiting({ ground, routine }) {
  const all = routine.waiting(ground.id), entry = all.find((e) => !e.refused);
  return <>
    {entry && <Where entry={entry} name="gk-routine" onRetry={() => {}} onDrop={() => {}}/>}
    {all.filter((e) => e.refused).map((e) => <Where key={e.id} entry={e} name="gk-routine" onRetry={() => routine.retry(e.id)} onDrop={() => routine.letGo(e.id)}/>)}
  </>;
}

/** Where, and which match it is for: "Main Oval, strip 3 · for Sat, 1XI". @param {Task} t */
const placeWords = (t) => `${t.ground.name}${t.strip ? `, ${stripName(t.strip).toLowerCase()}` : ""} · for ${dayWords(/** @type {string} */ (saDate(t.next.at))).slice(0, 3)}${t.next.side ? `, ${t.next.side}` : ""}`;
const pictureOf = (/** @type {string} */ kind) => kindOf(kind)?.picture ?? "circle-help";

/** Lines, the furthest day first; `theirs`, for whoever reads the ground staff's. @param {{ lines: Line[], strip: boolean, theirs?: boolean, label: string }} p */
function Lines({ lines, strip, theirs = false, label }) {
  return (
    <ul aria-label={label} style={{ margin: "0 0 12px", padding: 0 }}>
      {lines.map((l, i) => (
        <li key={i} data-testid="gk-routine-line" style={{ listStyle: "none", display: "flex", alignItems: "center", gap: "12px", padding: "8px 0", borderBottom: `1px solid ${D.border}` }}>
          <span aria-hidden="true" style={{ color: D.textPrimary, flex: "0 0 auto", display: "flex" }}><Picture name={pictureOf(l.kind)} size={24}/></span>
          <span style={sayStyle({ margin: 0 })}><strong>{beforeWords(l.before)}</strong>: {todoWords(l, strip)}{theirs && <span style={small()}>{fromWords(l, false)}</span>}</span>
        </li>))}
    </ul>
  );
}

/** What he did before the last matches, for him to take or leave. @param {{ offer: import("../../lib/groundRoutine.js").Offer, strip: Strip | null, ground: any, routine: Routines }} p */
function OfferCard({ offer, strip, ground, routine }) {
  return (
    <div role="group" aria-label={`A routine for ${ground.name}${strip ? `, ${stripName(strip).toLowerCase()}` : ""}`} data-testid="gk-routine-offer" data-strip={strip?.number ?? ""} style={{ marginBottom: "16px" }}>
      <h3 style={H("16px")}>{ground.name}{strip ? `, ${stripName(strip).toLowerCase()}` : ""}</h3>
      <p style={sayStyle({ fontWeight: 600 })}>{offerWords(offer, strip)}</p>
      <Lines lines={offer.lines} strip={!!strip} label="What you did"/>
      <p style={sayStyle()}>It holds what you did before at least two of them. You can change it at any time.</p>
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px" }}>
        <BigButton kind="main" data-testid="gk-routine-use" onClick={() => routine.put(ground.id, strip?.id ?? null, offer.lines)}>Use it as my routine</BigButton>
        <BigButton data-testid="gk-routine-no" onClick={() => routine.put(ground.id, strip?.id ?? null, [])}>No, thanks</BigButton>
      </div>
    </div>
  );
}

const SHOWN = 3;

/**
 * Today's work, at the top of his day: at most three things from his own routine, the rain's question, and an offer.
 * @param {{ grounds: any[], routine: Routines, strips: ReturnType<typeof useStrips>, work: import("./worklog.jsx").Log, matches: any[], today: string, now: number }} p
 */
export function RoutineToday({ grounds, routine, strips, work, matches, today, now }) {
  const [all, setAll] = useState(false), [more, setMore] = useState(/** @type {string | null} */ (null));
  const { said } = routine, ctx = { grounds, said, stripsOf: strips.of, logOf: work.of, matches, today, now };
  if (routine.loading || strips.loading || work.loading || !grounds.length) return null;
  const tasks = tasksOn(ctx), ask = rainAsks(ctx);
  const open = [...tasks.filter((t) => t.state === "todo"), ...tasks.filter((t) => t.state === "cant")];
  const shown = all ? open : open.slice(0, SHOWN), done = tasks.filter((t) => t.state === "done"), left = tasks.filter((t) => t.state === "skipped");
  const has = said.routines.some((r) => r.lines.length > 0 && grounds.some((g) => g.id === r.groundId)), soon = has && !tasks.length ? nextTasks(ctx) : null;
  const offer = said.offers.find((o) => grounds.some((g) => g.id === o.groundId)), offered = offer && grounds.find((g) => g.id === offer.groundId);
  const say = (/** @type {Task} */ t, /** @type {any} */ entry = t.line) => { work.say(t.ground.id, [entryOf(entry, t.strip)]); setMore(null); };
  return (
    <section aria-label="Your work today" data-testid="gk-routine-today" style={{ marginBottom: "24px" }}>
      <h2 style={H()}>Your work today</h2>
      {routine.error && !has && <p role="status" data-testid="gk-routine-unread" style={sayStyle({ color: textOn(D.rose) })}>Could not read your routine just now. What you log is still kept.</p>}
      {ask && (
        <div role="group" aria-label="It rained" data-testid="gk-routine-rain" style={{ marginBottom: "14px" }}>
          <p style={sayStyle({ fontSize: "16px", fontWeight: 600 })}><Picture name="cloud-rain" size={20}/> {rainWords(ask, today, now)}</p>
          <div style={TWO}>
            <BigButton data-testid="gk-routine-rain-yes" onClick={() => routine.skip(ask.task, ask.rain.id, true)}>Yes, skip it</BigButton>
            <BigButton data-testid="gk-routine-rain-no" onClick={() => routine.skip(ask.task, ask.rain.id, false)}>No, I'll water</BigButton>
          </div>
        </div>)}
      {shown.some((t) => t.state === "todo") && <p style={sayStyle()}>From your routine. One tap records it as done.</p>}
      {shown.map((t) => (more === t.key
        ? <Details key={t.key} kind={t.line.kind} start={entryOf(t.line, null)} strip={!!t.strip} now={now} whenAsked onSave={(entry) => say(t, entry)} onCancel={() => setMore(null)}/>
        : t.state === "cant"
          ? <div key={t.key} data-testid="gk-routine-cant" style={{ ...sayStyle({ margin: "0 0 8px" }), padding: "8px 14px", borderLeft: `4px solid ${D.amber}` }}>
              <strong>{todoWords(t.line, !!t.strip)}</strong><span style={{ display: "block" }}>Can't: {limitWords(/** @type {any} */ (t.limit))}</span><span style={small()}>{placeWords(t)}</span></div>
          : <div key={t.key} style={{ display: "grid", gridTemplateColumns: "1fr 64px", gap: "8px", marginBottom: "8px" }}>
              <BigButton data-testid="gk-routine-task" data-kind={t.line.kind} onClick={() => say(t)}>
                <Picture name={pictureOf(t.line.kind)} size={26}/>
                <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>{todoWords(t.line, !!t.strip)}<span style={small()}>{placeWords(t)}</span></span>
              </BigButton>
              <BigButton aria-label={`Say more: ${todoWords(t.line, !!t.strip)}`} data-testid="gk-routine-more" onClick={() => setMore(t.key)}><Picture name="pencil" size={22}/></BigButton>
            </div>))}
      {open.length > SHOWN && !all && <BigButton data-testid="gk-routine-all" onClick={() => setAll(true)}>{open.length - SHOWN} more from your routine today</BigButton>}
      {left.map((t) => (
        <div key={t.key} data-testid="gk-routine-skipped" style={{ marginTop: "8px" }}>
          <p style={sayStyle({ margin: "0 0 6px" })}>{todoWords(t.line, !!t.strip)}: left out, because it rained. {placeWords(t)}</p>
          <BigButton data-testid="gk-routine-after-all" onClick={() => routine.skip(t, /** @type {any} */ (t.skip).rainId, false)}>Do it after all</BigButton>
        </div>))}
      {done.map((t) => (
        <div key={t.key} data-testid="gk-routine-done" style={{ display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: "8px", marginTop: "8px" }}>
          <p role="status" style={sayStyle({ margin: 0 })}><Picture name="circle-check" size={18}/> <strong>{todoWords(t.line, !!t.strip)}</strong>: done at {saClock(/** @type {any} */ (t.entry).doneAt)}{t.entry?.unsent ? ". Kept on this phone" : ""}<span style={small()}>{placeWords(t)}</span></p>
          {t.entry?.mine && !t.entry.refused && saDate(t.entry.saidAt) === today && <div style={{ width: "104px" }}><BigButton aria-label={`Undo: ${todoWords(t.line, !!t.strip)}`} data-testid="gk-routine-undo" onClick={() => work.undo(/** @type {any} */ (t.entry))}>Undo</BigButton></div>}
        </div>))}
      {soon && <p data-testid="gk-routine-next" style={sayStyle()}>Nothing from your routine today. Next: {dayWords(soon.day)}, {todoWords(soon.tasks[0].line, !!soon.tasks[0].strip).toLowerCase()} at {soon.tasks[0].ground.name}{soon.tasks[0].strip ? `, ${stripName(soon.tasks[0].strip).toLowerCase()}` : ""}.</p>}
      {has && !tasks.length && !soon && <p data-testid="gk-routine-next" style={sayStyle()}>Nothing from your routine today. It counts back from your next match.</p>}
      {!ask && offer && offered && <OfferCard offer={offer} strip={offer.stripId ? strips.of(offer.groundId).find((s) => s.id === offer.stripId) ?? null : null} ground={offered} routine={routine}/>}
      {!has && !offer && !routine.error && <p data-testid="gk-routine-none" style={sayStyle()}>You have no routine yet, and that's fine. Record your work as you do it: after two matches SCRBRD shows you what you did before them, and asks if it is your routine. Or set your own: open a ground, then Your routine.</p>}
    </section>
  );
}

/** One place's routine: its lines, counted back from the next match, and his changes to it. @param {{ ground: any, strip: Strip | null, routine: Routines, matches: any[], today: string, now: number, may: boolean, only: boolean }} p */
function Place({ ground, strip, routine, matches, today, now, may, only }) {
  const [open, setOpen] = useState(/** @type {number | null} */ (null)), [form, setForm] = useState(/** @type {{ kind: string, at: number | null } | null} */ (null)), [adding, setAdding] = useState(false);
  const mine = (/** @type {any} */ x) => x.groundId === ground.id && (x.stripId ?? null) === (strip?.id ?? null);
  const r = routine.said.routines.find(mine) ?? null, offer = routine.said.offers.find(mine) ?? null, lines = r?.lines ?? [], next = nextFor(ground, strip, matches, today);
  const put = (/** @type {Line[]} */ to) => { routine.put(ground.id, strip?.id ?? null, [...to].sort((a, b) => b.before - a.before)); setOpen(null); setForm(null); setAdding(false); };
  const name = strip ? stripName(strip) : "The whole ground";
  return (
    <div role="group" aria-label={`The routine for ${strip ? name.toLowerCase() : ground.name}`} data-testid="gk-routine-place" data-strip={strip?.number ?? ""} style={{ marginBottom: "20px" }}>
      {!only && <h4 style={H("16px")}>{name}</h4>}
      <p style={sayStyle()}>{next ? `Next match: ${dayWords(/** @type {string} */ (saDate(next.at)))}${next.side ? `, ${next.side}` : ""}.` : lines.length ? "No match is down here yet. The days count back from the next one." : "No match is down here yet."}</p>
      {may && offer && <OfferCard offer={offer} strip={strip} ground={ground} routine={routine}/>}
      {!lines.length && !offer && <p data-testid="gk-routine-empty" style={sayStyle()}>{may ? "Nothing in it yet. It fills from what you record, or you add to it here." : "The ground staff have no routine here yet."}</p>}
      {form
        ? <Details key={`${form.kind}-${form.at}`} plan kind={form.kind} strip={!!strip} now={now} whenAsked={false} start={form.at == null ? (form.kind === "covers" ? { method: "on" } : {}) : (({ from: _f, kind: _k, ...l }) => l)(lines[form.at])}
            onCancel={() => setForm(null)} onSave={(entry) => put([...lines.filter((_, i) => i !== form.at), { ...entry, from: "set" }])}/>
        : !may ? lines.length > 0 && <Lines lines={lines} strip={!!strip} theirs label={`The routine for ${name.toLowerCase()}`}/>
        : lines.map((l, i) => (
            <div key={i} data-testid="gk-routine-line" style={{ marginBottom: "8px" }}>
              <BigButton aria-expanded={open === i} data-testid="gk-routine-open" onClick={() => setOpen(open === i ? null : i)}>
                <Picture name={pictureOf(l.kind)} size={24}/>
                <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>{beforeWords(l.before)}{next ? `, ${dayWords(dayAfter(/** @type {string} */ (saDate(next.at)), -l.before)).slice(0, 3)}` : ""}: {todoWords(l, !!strip)}<span style={small()}>{fromWords(l)}</span></span>
              </BigButton>
              {open === i && <div style={{ ...TWO, marginTop: "8px" }}>
                <BigButton data-testid="gk-routine-change" onClick={() => setForm({ kind: l.kind, at: i })}>Change it</BigButton>
                <BigButton data-testid="gk-routine-out" onClick={() => put(lines.filter((_, n) => n !== i))}>Take it out</BigButton>
              </div>}
            </div>))}
      {r && lines.length > 0 && <p data-testid="gk-routine-by" style={sayStyle({ fontSize: "14px" })}>{r.unsent ? "Kept on this phone. Not sent yet." : `Last changed by ${r.saidBy}, ${whenWords(r.saidAt, now)}.`}</p>}
      {may && !form && (adding
        ? <div role="group" aria-label="What do you want to add?" data-testid="gk-routine-kinds">
            <p style={sayStyle({ fontWeight: 700 })}>What do you want to add?</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(80px, 1fr))", gap: "8px" }}>
              {(strip ? STRIP_KINDS : KINDS.filter((k) => k.kind !== "rain")).map((k) => <PictureButton key={k.kind} picture={k.picture} word={k.word} testid={`gk-routine-add-${k.kind}`} onClick={() => { setForm({ kind: k.kind, at: null }); setAdding(false); }}/>)}
              <PictureButton picture="undo-2" word="Cancel" onClick={() => setAdding(false)}/>
            </div>
          </div>
        : <BigButton data-testid="gk-routine-add" onClick={() => setAdding(true)}>Add to the routine{strip ? ` for ${name.toLowerCase()}` : ""}</BigButton>)}
    </div>
  );
}

/**
 * The routine of one ground: the whole of it, then each strip that has one, or is offered one. `may` is the ground staff's.
 * @param {{ ground: any, routine: Routines, strips: ReturnType<typeof useStrips>, matches: any[], today: string, now: number, may: boolean }} p
 */
function RoutineBody({ ground, routine, strips, matches, today, now, may }) {
  const [asked, setAsked] = useState(/** @type {string[]} */ ([]));
  const all = strips.of(ground.id).filter((s) => s.kind === "strip" && s.state !== "retired");
  const here = all.filter((s) => asked.includes(s.id) || routine.said.routines.some((r) => r.stripId === s.id && r.lines.length) || (may && routine.said.offers.some((o) => o.stripId === s.id)));
  const rest = all.filter((s) => !here.includes(s));
  const at = { ground, routine, matches, today, now, may };
  if (routine.loading) return <p style={sayStyle()}>Reading the routine…</p>;
  return <>
    {routine.error && <p role="status" style={sayStyle({ color: textOn(D.rose) })}>Could not read the routine just now.{may ? " What you say is still kept." : ""}</p>}
    <Place {...at} strip={null} only={!all.length}/>
    {here.map((s) => <Place key={s.id} {...at} strip={s} only={false}/>)}
    {may && rest.length > 0 && <div role="group" aria-label="A routine for one strip" style={{ marginBottom: "12px" }}>
      <p style={sayStyle({ fontWeight: 700 })}>A routine for one strip</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: "8px" }}>
        {rest.map((s) => <BigButton key={s.id} data-testid={`gk-routine-strip-${s.number}`} onClick={() => setAsked([...asked, s.id])}>{stripName(s)}</BigButton>)}
      </div>
    </div>}
  </>;
}

/** His routine, folded away on his day until he asks for it. @param {Omit<Parameters<typeof RoutineBody>[0], "may">} p */
export function RoutineFolded(p) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginBottom: "16px" }}>
      <BigButton aria-expanded={open} data-testid="gk-open-routine" onClick={() => setOpen(!open)}><Picture name="clipboard-list" size={24}/>Your routine</BigButton>
      {open && <div style={{ marginTop: "12px" }}>
        <p data-testid="gk-routine-reads" style={sayStyle()}>It is yours to change. The director and the office read it, with your name, and can't change it.</p>
        <RoutineBody {...p} may/>
      </div>}
    </div>
  );
}

/** What stops the work here: said, over, or tapped by mistake; and above it, what this phone still holds of all this. @param {{ ground: any, many: boolean, routine: Routines, now: number }} p */
export function Stops({ ground, many, routine, now }) {
  const [form, setForm] = useState(/** @type {null | Record<string, any>} */ (null)), [open, setOpen] = useState(false), [noteOpen, setNoteOpen] = useState(false);
  const here = routine.said.limits.filter((l) => limitOn(l, ground)), on = standing(here, ground, now), over = here.filter((l) => !on.includes(l) && l.endsAt && Date.parse(l.endsAt) <= now);
  const set = (/** @type {string} */ k) => (/** @type {any} */ v) => setForm((f) => ({ ...f, [k]: v }));
  const nextHour = Math.ceil((now + 1) / HOUR) * HOUR, close = () => { setForm(null); setOpen(false); setNoteOpen(false); };
  const save = () => {
    const { ago = 0, until = null, ...rest } = /** @type {any} */ (form);
    routine.stop(ground.id, { ...Object.fromEntries(Object.entries({ ...rest, note: rest.note?.trim() }).filter(([, v]) => v)), ...(ago ? { agoMs: ago * HOUR } : {}), ...(until ? { endsAt: new Date(until).toISOString() } : {}) });
    close();
  };
  const named = (/** @type {any} */ l) => limitWords(l).replace(/^./, (c) => c.toUpperCase());
  return (
    <div data-testid="gk-stops" style={{ marginBottom: "16px" }}>
      <Waiting ground={ground} routine={routine}/>
      {on.map((l) => (
        <div key={l.id} data-testid="gk-stop" data-kind={l.kind} style={{ marginBottom: "12px" }}>
          <p role="status" style={sayStyle({ fontSize: "16px", fontWeight: 600, marginBottom: "6px" })}><Picture name="triangle-alert" size={18}/> {named(l)}{l.groundId ? "" : ", all the school's grounds"}
            <span style={small()}>Since {whenWords(l.startsAt, now)}{l.endsAt ? `, until ${whenWords(l.endsAt, now)}` : ""} · {l.mine ? "You" : l.saidBy}{l.unsent ? ". Kept on this phone" : ""}</span>
            {l.note && l.machine !== "other" && <span style={{ ...small(), overflowWrap: "anywhere" }}>{l.note}</span>}</p>
          <div style={l.mine && saDate(l.saidAt) === saDate(now) ? { display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px" } : undefined}>
            <BigButton data-testid="gk-stop-back" onClick={() => routine.back(ground.id, l.id)}>Working again</BigButton>
            {l.mine && saDate(l.saidAt) === saDate(now) && <BigButton aria-label={`Undo: ${named(l)}`} data-testid="gk-stop-undo" onClick={() => routine.undo(ground.id, l.id)}>Undo</BigButton>}
          </div>
        </div>))}
      {form ? (
        <div role="group" aria-label="What stops the work" data-testid="gk-stop-form">
          <h4 style={H("16px")}>{LIMITS.find((l) => l.kind === form.kind)?.word}</h4>
          {form.kind === "broken" && <PictureRow label="What is broken?" options={[...MACHINES]} value={form.machine ?? null} onChange={set("machine")} testid="gk-stop-machine"/>}
          <Stepper label="Since" value={form.ago ?? 0} words={(n) => (n === 0 ? "Just now" : `${n} h ago`)} step={1} min={0} max={72} start={1} onChange={set("ago")} testid="gk-stop-ago"/>
          <Stepper label="Until (leave it if you don't know)" value={form.until ?? null} words={(t) => whenWords(t, now)} step={HOUR} min={nextHour} max={nextHour + 60 * 24 * HOUR} start={nextHour} onChange={set("until")} testid="gk-stop-until"/>
          {form.until && <Stepper label="A day more or less" value={form.until} words={(t) => dayWords(/** @type {string} */ (saDate(t)))} step={24 * HOUR} min={nextHour} max={nextHour + 60 * 24 * HOUR} start={nextHour} onChange={set("until")} testid="gk-stop-day"/>}
          {many && <PictureRow label="Where" options={[{ value: false, word: "Here", picture: "map-pin" }, { value: true, word: "All our grounds", picture: "ground" }]} value={!!form.everywhere} onChange={(v) => set("everywhere")(v ?? form.everywhere)} testid="gk-stop-where"/>}
          <Note value={form.note ?? null} open={noteOpen} onOpen={() => setNoteOpen(true)} onChange={set("note")} id={`gk-stop-note-${ground.id}`} testid="gk-stop-note" label={form.machine === "other" ? "What is it?" : "Note"} reads="The ground staff, the director and the office can read it. Name no child."/>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px" }}>
            <BigButton kind="main" disabled={form.kind === "broken" && !form.machine} data-testid="gk-stop-save" onClick={save}>Record it</BigButton>
            <BigButton onClick={close}>Cancel</BigButton>
          </div>
        </div>
      ) : open ? (
        <div role="group" aria-label="What stops the work?" style={TWO}>
          {LIMITS.map((l) => <PictureButton key={l.kind} picture={l.picture} word={l.word} testid={`gk-stop-${l.kind}`} onClick={() => setForm({ kind: l.kind })}/>)}
          <div style={{ gridColumn: "1 / -1" }}><BigButton onClick={close}>Cancel</BigButton></div>
        </div>
      ) : <BigButton data-testid="gk-stop-open" onClick={() => setOpen(true)}><Picture name="ban" size={22}/>Something stops the work</BigButton>}
      {over.length > 0 && <ul aria-label="What stopped the work in the last two weeks" data-testid="gk-stops-over" style={{ margin: "10px 0 0", padding: 0 }}>
        {over.map((l) => <li key={l.id} style={{ listStyle: "none", ...sayStyle({ fontSize: "14px", margin: 0 }) }}>{named(l)}: {whenWords(l.startsAt, now)} to {whenWords(/** @type {string} */ (l.endsAt), now)}</li>)}
      </ul>}
    </div>
  );
}

/** The routine and what stops the work, on the ground's page: the ground staff's to change, and for the director and the office to read. @param {{ ground: any, matches: any[], grounds: any[] }} p */
export function GroundRoutineCard({ ground, matches, grounds }) {
  if (!ground?.live || !schoolsWhere("facility.manage").some((s) => s.id === ground.school)) return null;
  return <RoutineCard key={ground.id} ground={ground} matches={matches} grounds={grounds}/>;
}

/** @param {{ ground: any, matches: any[], grounds: any[] }} p */
function RoutineCard({ ground, matches, grounds }) {
  const now = Date.now(), may = groundStaffAt(ground.school), keeping = useKept();
  const routine = useRoutine(keeping, { groundId: ground.id, grounds, on: true });
  const strips = useStrips(keeping, { groundId: ground.id, matches, on: true });
  return (
    <Card sx={{ padding: "16px", marginBottom: "14px" }} data-testid="ground-routine">
      <h3 style={H("16px")}>{may ? "Your routine" : "The ground staff's routine"}</h3>
      {!may && <p style={sayStyle()}>It is theirs to change, and yours to read.</p>}
      <RoutineBody ground={ground} routine={routine} strips={strips} matches={matches} today={/** @type {string} */ (saDate(now))} now={now} may={may}/>
      <h3 style={H("16px")}>What stops the work</h3>
      <Stops ground={ground} many={grounds.filter((g) => g.school === ground.school).length > 1} routine={routine} now={now}/>
    </Card>
  );
}
