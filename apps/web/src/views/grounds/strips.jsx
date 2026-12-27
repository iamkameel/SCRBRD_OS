/**
 * The square and the nets, from above (docs/design/GROUND_STAFF.md §2.3; db/234): a numbered strip in one colour with
 * one or two words on it, and a line for each. On the ground staff's day (keeperday.jsx) and on the ground's page.
 *
 * WHO MAY DO WHAT is Postgres's (db/234): facility.manage at the ground's school adds, changes, retires and chooses; the
 * coach, the assistant coach (db/235) and the manager there read the picture and its lines, without who said it. Nobody else is shown it, or asks.
 *
 * WHO UNDOES WHAT: a strip put in wrong is changed or retired on its own form, and a retired one brought back there. A
 * wrong choice of strip for a match is put right on the fixture, here or on the ground's page: both are kept, and the
 * overs follow the one that stands. A resting strip is told of and never refused. Everything said is kept on the phone
 * and then sent (kept.jsx).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { D, T, textOn } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { assistantCoachAt, groundStaffAt, profile, schoolsWhere } from "../../lib/session.js";
import { saDate } from "../../lib/saTime.js";
import { dayWords } from "../../lib/league.js";
import { sidesLine } from "../../lib/matchCentre.js";
import { isOff, onGround } from "../../lib/groundsDay.js";
import { whenWords } from "../../lib/groundLog.js";
import { dropKept, keepChoice, keepStrip, landedFor, readBack, unrefuse } from "../../lib/groundKept.js";
import { LEFT_ALONE, STATES, SURFACES, dayAfter, daysBetween, laidStrips, monthBack, monthWords, monthsSince, nextNumber, stripFace, stripLine, stripName, warnWords } from "../../lib/groundStrips.js";
import { Card } from "../../ui/primitives.jsx";
import { Where, useKept } from "./kept.jsx";
import { Entries, WorkLog, useWorkLog } from "./worklog.jsx";
import { BigButton, Picture, PictureRow, Stepper, sayStyle } from "./big.jsx";

/** @typedef {import("../../lib/groundStrips.js").Strip} Strip */
const DAY = 86400000;
const NONE = { strips: /** @type {Strip[]} */ ([]), choices: /** @type {import("../../lib/groundStrips.js").Choice[]} */ ([]) };
const H3 = () => ({ fontFamily: D.head, fontSize: "18px", fontWeight: 800, color: D.textPrimary, margin: "0 0 6px" });
const TONE = () => ({ green: D.emerald, amber: D.amber, blue: D.sky, grey: D.textMuted });

/**
 * The strips this person may read, with what this phone holds laid over them. Asked again every minute while the screen
 * is up, because the overs come from a match being scored.
 * @param {ReturnType<typeof useKept>} keeping @param {{ groundId?: string | null, matches: any[], nonce?: number, on: boolean }} o
 */
export function useStrips({ who, kept, sentStrips, send, stripped }, { groundId = null, matches, nonce = 0, on }) {
  const [read, setRead] = useState({ ...NONE, loading: true, error: /** @type {string | null} */ (null) });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!on || !signedIn()) { setRead({ ...NONE, loading: false, error: null }); return undefined; }
    let off = false;
    const gone = Object.keys(landedFor(who, "strip"));
    const one = groundId ? `?groundId=${groundId}` : "";
    api(`/api/ground-strips${one}`)
      .then((r) => { if (off) return; readBack(who, gone); setRead({ strips: r.strips, choices: r.choices, loading: false, error: null }); })
      .catch((e) => { if (!off) setRead((s) => ({ ...s, loading: false, error: e?.code || "unreachable" })); });
    return () => { off = true; };
  }, [on, groundId, nonce, stripped, tick, who]);
  useEffect(() => {
    if (!on) return undefined;
    const again = () => { if (!document.hidden) setTick((n) => n + 1); };
    const t = setInterval(again, 60000);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", again); };
  }, [on]);
  const me = profile()?.user?.name ?? "You";
  const all = useMemo(() => laidStrips(read, sentStrips, kept.strip, me, matches), [read, sentStrips, kept.strip, me, matches]);
  const saying = useCallback((/** @type {() => void} */ f) => { f(); send(); }, [send]);
  return {
    loading: read.loading, error: read.error,
    of: (/** @type {string | null | undefined} */ id) => all.strips.filter((s) => s.groundId === id),
    all: all.strips,
    choicesOf: (/** @type {string} */ matchId) => all.choices.filter((c) => c.matchId === matchId),
    waiting: (/** @type {(e: any) => boolean} */ is) => Object.entries(kept.strip).map(([id, e]) => ({ id, ...e })).filter(is),
    put: (/** @type {string} */ ground, /** @type {any} */ strip) => saying(() => keepStrip(who, ground, strip, Date.now())),
    choose: (/** @type {string} */ ground, /** @type {string} */ match, /** @type {string | null} */ strip) => saying(() => keepChoice(who, ground, match, strip, Date.now())),
    retry: (/** @type {string} */ id) => saying(() => unrefuse(who, "strip", id)),
    letGo: (/** @type {string} */ id) => dropKept(who, "strip", id),
  };
}
/** @typedef {ReturnType<typeof useStrips>} Strips */

/** What waits on this phone, or was refused, of these entries. @param {{ entries: any[], strips: Strips }} p */
function Waiting({ entries, strips }) {
  const entry = entries.find((e) => !e.refused);
  return <>
    {entry && <Where entry={entry} name="gk-strips" onRetry={() => {}} onDrop={() => {}}/>}
    {entries.filter((e) => e.refused).map((e) => {
      const s = strips.all.find((x) => x.id === (e.strip?.stripId ?? e.stripId));
      return <div key={e.id}>
        <p style={sayStyle({ fontWeight: 700, margin: 0 })}>{s ? stripName(s) : e.strip?.number ? stripName({ kind: e.strip.kind, number: e.strip.number }) : "The strip"}</p>
        <Where entry={e} name="gk-strips" onRetry={() => strips.retry(e.id)} onDrop={() => strips.letGo(e.id)}/>
      </div>;
    })}
  </>;
}

/** One strip, or lane, from above. @param {{ s: Strip, today: string, on?: boolean, onOpen?: (() => void) | null }} p */
function Tile({ s, today, on = false, onOpen = null }) {
  const { word, tone } = stripFace(s, today), colour = TONE()[tone];
  const style = /** @type {import("react").CSSProperties} */ ({ flex: "1 0 72px", minWidth: "72px", maxWidth: "120px", minHeight: "128px", padding: "8px 4px", borderRadius: D.sm, boxSizing: "border-box",
    border: `2px solid ${on ? D.textPrimary : colour}`, background: on ? D.textPrimary : `${colour}22`, color: on ? T.surface.canvas : D.textPrimary,
    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", fontFamily: D.body, fontSize: "14px", fontWeight: 600, lineHeight: 1.2, textAlign: "center" });
  const face = <><span style={{ fontFamily: D.head, fontSize: "24px", fontWeight: 800 }}>{s.number}</span><span>{word}</span></>;
  return onOpen
    ? <button type="button" className="pressBtn" aria-pressed={on} aria-label={`${stripName(s)}: ${word}`} onClick={onOpen} data-testid={`gk-strip-tile-${s.kind}-${s.number}`} data-tone={tone} style={{ ...style, cursor: "pointer" }}>{face}</button>
    : <div aria-hidden="true" data-testid={`gk-strip-tile-${s.kind}-${s.number}`} data-tone={tone} style={style}>{face}</div>;
}

/** The strip's own form: a new one, or what he says of one that is there. @param {{ s: Strip | null, kind: "strip" | "lane", number: number, today: string, chosenFor: string, onSave: (put: any) => void, onCancel: () => void }} p */
function StripForm({ s, kind, number, today, chosenFor, onSave, onCancel }) {
  const [said, setSaid] = useState(/** @type {Record<string, any>} */ (s ? { number: s.number, surface: s.surface, state: s.state, restUntil: s.restUntil, relaidOn: s.relaidOn } : { number, surface: "turf", state: "in_use" }));
  const set = (/** @type {string} */ k) => (/** @type {any} */ v) => setSaid((x) => ({ ...x, [k]: v }));
  const name = kind === "lane" ? "lane" : "strip";
  const until = said.restUntil ? Math.max(1, daysBetween(today, said.restUntil)) : null;
  const setUntil = (/** @type {number} */ n) => set("restUntil")(dayAfter(today, n));
  const alone = LEFT_ALONE.includes(said.state);
  const save = () => {
    const now = { ...said, restUntil: alone ? said.restUntil ?? null : null };
    if (!s) { onSave({ kind, number: now.number, surface: now.surface }); return; }
    // Only what he changed is sent; a new state always says its date with it, so an older one is not left standing.
    const put = Object.fromEntries(Object.entries(now).filter(([k, v]) => (v ?? null) !== (/** @type {any} */ (s)[k] ?? null)));
    if (put.state && alone) put.restUntil = now.restUntil;
    if (Object.keys(put).length) onSave(put); else onCancel();
  };
  return (
    <div role="group" aria-label={s ? stripName(s) : `Add a ${name}`} data-testid="gk-strip-form" style={{ margin: "4px 0 16px" }}>
      <h4 style={{ ...H3(), fontSize: "16px" }}>{s ? stripName(s) : `Add a ${name}`}</h4>
      {s && <p style={sayStyle()}>{stripLine(s, today)}</p>}
      {s?.state === "retired" ? null : <>
        {s && <PictureRow label="It is" options={[...STATES]} value={said.state} onChange={(v) => set("state")(v ?? said.state)} testid="gk-strip-state"/>}
        {s && alone && <>
          <Stepper label="Not before (you decide)" value={until} words={(n) => dayWords(dayAfter(today, n))} step={7} min={1} max={400} start={1} onChange={setUntil} testid="gk-strip-week"/>
          <Stepper label="A day more or less" value={until} words={(n) => (n === 1 ? "tomorrow" : `in ${n} days`)} step={1} min={1} max={400} start={1} onChange={setUntil} testid="gk-strip-day"/>
          {said.restUntil && <div style={{ marginBottom: "16px" }}><BigButton data-testid="gk-strip-no-date" onClick={() => set("restUntil")(null)}>No date yet</BigButton></div>}
        </>}
        <Stepper label="Its number" value={said.number} words={String} step={1} min={1} max={40} start={number} onChange={set("number")} testid="gk-strip-number"/>
        <PictureRow label="Surface" options={[...SURFACES]} value={said.surface} onChange={(v) => set("surface")(v ?? said.surface)} testid="gk-strip-surface"/>
        {s && s.kind === "strip" && <Stepper label="Relaid" value={said.relaidOn ? -monthsSince(said.relaidOn, today) : null} words={(n) => monthWords(monthBack(today, -n))} step={1} min={-120} max={0} start={0}
          onChange={(n) => set("relaidOn")(monthBack(today, -n))} testid="gk-strip-relaid"/>}
      </>}
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px", marginBottom: "8px" }}>
        {s?.state === "retired" ? <BigButton kind="main" data-testid="gk-strip-back" onClick={() => onSave({ state: "in_use" })}>Bring it back</BigButton>
          : <BigButton kind="main" data-testid="gk-strip-save" onClick={save}>{s ? "Save" : `Add ${name} ${said.number}`}</BigButton>}
        <BigButton data-testid="gk-strip-cancel" onClick={onCancel}>{s ? "Cancel" : "Done"}</BigButton>
      </div>
      {s && s.state !== "retired" && (chosenFor
        ? <p data-testid="gk-strip-held" style={sayStyle()}>It is down for {chosenFor}. Put that match on another strip before you retire this one.</p>
        : <BigButton data-testid="gk-strip-retire" onClick={() => onSave({ state: "retired" })}>Retire {stripName(s).toLowerCase()}: it is kept, with what was played on it</BigButton>)}
    </div>
  );
}

/**
 * What was done to one strip alone (db/247), four months back: the ground staff log it here, and whoever else keeps the
 * ground reads it. Undo and correct are the log's own, on the row.
 * @param {{ s: Strip, ground: any, keeping: ReturnType<typeof useKept>, today: string }} p
 */
function StripWork({ s, ground, keeping, today }) {
  const now = Date.now(), work = useWorkLog(keeping, { groundId: ground.id, days: 120, on: true });
  const log = work.of(ground.id).filter((e) => e.stripId === s.id), name = stripName(s).toLowerCase();
  return (
    <div data-testid="gk-strip-work" style={{ margin: "12px 0" }}>
      {groundStaffAt(ground.school)
        ? <WorkLog ground={ground} work={work} today={today} now={now} strip={s}/>
        : <>
            {work.error && <p role="alert" style={sayStyle({ color: textOn(D.rose) })}>Could not read the log just now.</p>}
            {!work.loading && !work.error && !log.length && <p style={sayStyle()}>Nothing is recorded for {name} alone.</p>}
            <Entries rows={log} log={log} work={work} now={now} ground={ground} days label={`What was done to ${name}`}/>
          </>}
    </div>
  );
}

/**
 * The picture of one ground: its strips between the two ends, its lanes, and a line for each. `keeping`, for whoever
 * may, is what the work on a strip is kept and sent with.
 * @param {{ ground: any, strips: Strips, today: string, may: boolean, keeping?: ReturnType<typeof useKept> | null }} p
 */
export function Square({ ground, strips, today, may, keeping = null }) {
  const [working, setWorking] = useState(false);
  const [open, setOpen] = useState(/** @type {string | null} */ (null)), [adding, setAdding] = useState(/** @type {"strip" | "lane" | null} */ (null)), [gone, setGone] = useState(false);
  const mine = strips.of(ground.id), here = mine.filter((s) => s.state !== "retired"), retired = mine.filter((s) => s.state === "retired");
  const picked = open ? mine.find((s) => s.id === open) ?? null : null;
  const pick = may ? (/** @type {Strip} */ s) => { setAdding(null); setWorking(false); setOpen(open === s.id ? null : s.id); } : null;
  const row = (/** @type {"strip" | "lane"} */ kind) => here.filter((s) => s.kind === kind);
  const end = (/** @type {string | null | undefined} */ name) => (name ? <p aria-hidden="true" style={sayStyle({ textAlign: "center", margin: "0 0 4px", fontSize: "14px" })}>{name}</p> : null);
  const lines = (/** @type {Strip[]} */ list) => (
    <ul style={{ margin: "8px 0 16px", padding: 0 }}>
      {list.map((s) => (
        <li key={s.id} data-testid="gk-strip-line" data-strip={`${s.kind}-${s.number}`} style={{ listStyle: "none", ...sayStyle({ margin: "0 0 6px" }) }}>
          <strong>{stripName(s)}</strong> · {stripLine(s, today)}
          {s.saidBy && <span style={{ display: "block", fontSize: "14px" }}>{s.unsent ? "Kept on this phone. Not sent yet." : `Last said by ${s.saidBy}, ${whenWords(s.saidAt, Date.now())}`}</span>}
        </li>))}
    </ul>
  );
  const picture = (/** @type {"strip" | "lane"} */ kind) => row(kind).length > 0 && (
    <div role="group" aria-label={kind === "strip" ? `The square of ${ground.name}, from above` : `The nets at ${ground.name}`} data-testid={`gk-square-${kind}`}>
      {kind === "lane" && <h4 style={{ ...H3(), fontSize: "16px" }}>Nets</h4>}
      {kind === "strip" && end(ground.endA)}
      <div style={{ display: "flex", gap: "6px", overflowX: "auto", padding: "2px 0 6px", WebkitOverflowScrolling: "touch" }}>
        {row(kind).map((s) => <Tile key={s.id} s={s} today={today} on={open === s.id} onOpen={pick && (() => pick(s))}/>)}
      </div>
      {kind === "strip" && end(ground.endB)}
      {lines(row(kind))}
    </div>
  );
  const chosenFor = picked?.nextAt ? `${dayWords(/** @type {string} */ (saDate(picked.nextAt)))}${picked.nextSide ? `, ${picked.nextSide}` : ""}` : "";
  return (
    <div data-testid="gk-square">
      {strips.error && <p role="status" data-testid="gk-strips-unread" style={sayStyle({ color: textOn(D.rose) })}>Could not read the strips just now.{may ? " What you say is still kept." : ""}</p>}
      {strips.loading && !mine.length && <p style={sayStyle()}>Reading the strips…</p>}
      {!strips.loading && !strips.error && !here.length && <p data-testid="gk-strips-none" style={sayStyle()}>{may ? "No strips are down for this ground yet. Add them once, by number." : "The ground staff have put no strips down for this ground yet."}</p>}
      {picture("strip")}
      {picture("lane")}
      {may && <>
        <Waiting entries={strips.waiting((e) => e.groundId === ground.id && !e.matchId)} strips={strips}/>
        {picked && keeping && picked.state !== "retired" && <div style={{ marginBottom: "12px" }}>
          <BigButton aria-expanded={working} data-testid="gk-strip-worked" onClick={() => setWorking(!working)}><Picture name="heavy" size={22}/>{groundStaffAt(ground.school) ? "Work" : "What was done"} on {stripName(picked).toLowerCase()}</BigButton>
          {working && <StripWork key={picked.id} s={picked} ground={ground} keeping={keeping} today={today}/>}
        </div>}
        {picked && !(working && keeping) && <StripForm key={`${picked.id}-${picked.saidAt}`} s={picked} kind={picked.kind} number={picked.number} today={today} chosenFor={chosenFor}
          onSave={(put) => { strips.put(ground.id, { stripId: picked.id, ...put }); setOpen(null); }} onCancel={() => setOpen(null)}/>}
        {adding && <StripForm key={`${adding}-${nextNumber(mine, adding)}`} s={null} kind={adding} number={nextNumber(mine, adding)} today={today} chosenFor=""
          onSave={(put) => strips.put(ground.id, { stripId: crypto.randomUUID(), ...put })} onCancel={() => setAdding(null)}/>}
        {!picked && !adding && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "8px" }}>
            <BigButton data-testid="gk-strip-add" onClick={() => setAdding("strip")}><Picture name="strip" size={22}/>Add a strip</BigButton>
            <BigButton data-testid="gk-lane-add" onClick={() => setAdding("lane")}><Picture name="even" size={22}/>Add a net lane</BigButton>
          </div>)}
      </>}
      {retired.length > 0 && <>
        <BigButton aria-expanded={gone} data-testid="gk-strips-retired" onClick={() => setGone(!gone)}>Retired: {retired.length}</BigButton>
        {gone && <div style={{ marginTop: "8px" }}>
          {lines(retired)}
          {may && retired.map((s) => <div key={s.id} style={{ marginBottom: "8px" }}><BigButton data-testid="gk-strip-retired" onClick={() => { setAdding(null); setOpen(s.id); }}>{stripName(s)}, retired: open it</BigButton></div>)}
        </div>}
      </>}
    </div>
  );
}

/** The square, folded away on his day until he asks for it. @param {{ ground: any, strips: Strips, today: string, keeping: ReturnType<typeof useKept> }} p */
export function SquareFolded({ ground, strips, today, keeping }) {
  const [open, setOpen] = useState(false);
  const n = strips.of(ground.id).filter((s) => s.state !== "retired").length;
  return (
    <div style={{ marginBottom: "16px" }}>
      <BigButton aria-expanded={open} data-testid="gk-open-square" onClick={() => setOpen(!open)}><Picture name="strip" size={24}/>{n ? "The strips" : "The strips: add them"}</BigButton>
      {open && <div style={{ marginTop: "12px" }}>
        <p data-testid="gk-strips-reads" style={sayStyle()}>Your coaches, the director and the office read the strips. The visiting school does not. The overs come from the scorer.</p>
        <Square ground={ground} strips={strips} today={today} may keeping={keeping}/>
      </div>}
    </div>
  );
}

/** May a strip be chosen for it: a cricket match that is on. @param {any} m */
const takesAStrip = (m) => !isOff(m) && (m.sport ?? "cricket") === "cricket";

/**
 * Which strip a match is on: chosen, put right, or taken back.
 * @param {{ match: any, ground: any, strips: Strips }} p
 */
export function StripPicker({ match, ground, strips }) {
  const [open, setOpen] = useState(false);
  const day = /** @type {string} */ (saDate(match.startsAt));
  // The ground's own strips, or its field's where the match is on a pitch of it (db/234).
  const all = [...strips.of(ground.id), ...strips.of(ground.parentId)].filter((s) => s.kind === "strip");
  const offered = all.filter((s) => s.state !== "retired");
  const choices = strips.choicesOf(match.id), now = choices.find((c) => c.current) ?? null;
  const on = now?.stripId ? all.find((s) => s.id === now.stripId) ?? null : null;
  const nameOf = (/** @type {string | null} */ id) => { const s = id ? all.find((x) => x.id === id) : null; return s ? stripName(s) : id ? "A strip of another ground" : "No strip"; };
  if (!takesAStrip(match) || (!offered.length && !choices.length)) return null;
  const said = (/** @type {any} */ c) => `${nameOf(c.stripId)}, ${c.saidBy} ${whenWords(c.saidAt, Date.now())}`;
  const choose = (/** @type {string | null} */ id) => { strips.choose(ground.id, match.id, id); setOpen(false); };
  return (
    <div role="group" aria-label={`The strip for ${sidesLine(match)}`} data-testid="gk-strip" data-match-id={match.id} style={{ marginBottom: "12px" }}>
      {on && <p role="status" data-testid="gk-strip-on" style={sayStyle({ fontSize: "16px", fontWeight: 600, marginBottom: "4px" })}>On {stripName(on).toLowerCase()}</p>}
      {on && warnWords(on, day) && <p data-testid="gk-strip-warn" style={sayStyle()}><Picture name="triangle-alert" size={18}/> {warnWords(on, day)}</p>}
      {choices.length > 0 && <ul data-testid="gk-strip-said" aria-label="Who chose the strip" style={{ margin: "0 0 10px", padding: 0 }}>
        {choices.map((c) => <li key={c.id} style={{ listStyle: "none", ...sayStyle({ fontSize: "14px", margin: 0, textDecoration: c === now ? "none" : "line-through" }) }}>{said(c)}</li>)}
      </ul>}
      <Waiting entries={strips.waiting((e) => e.matchId === match.id)} strips={strips}/>
      {open ? (
        <div role="group" aria-label="Which strip?" data-testid="gk-strip-choose">
          <p style={sayStyle({ fontWeight: 700 })}>Which strip?</p>
          <div style={{ display: "grid", gap: "8px" }}>
            {offered.map((s) => (
              <BigButton key={s.id} aria-pressed={on?.id === s.id} kind={on?.id === s.id ? "main" : "quiet"} data-testid={`gk-strip-pick-${s.number}`} onClick={() => (on?.id === s.id ? setOpen(false) : choose(s.id))}>
                <span style={{ display: "block", textAlign: "left", width: "100%" }}>{stripName(s)}
                  <span style={{ display: "block", fontFamily: D.body, fontSize: "14px", fontWeight: 400 }}>{warnWords(s, day) || stripLine(s, /** @type {string} */ (saDate(Date.now())))}</span></span>
              </BigButton>))}
            <div style={{ display: "grid", gridTemplateColumns: on ? "1fr 1fr" : "1fr", gap: "8px" }}>
              {on && <BigButton data-testid="gk-strip-pick-none" onClick={() => choose(null)}>None of these</BigButton>}
              <BigButton onClick={() => setOpen(false)}>Cancel</BigButton>
            </div>
          </div>
        </div>
      ) : offered.length > 0 && <BigButton data-testid="gk-strip-which" onClick={() => setOpen(true)}><Picture name="strip" size={22}/>{on ? "Change the strip" : "Which strip?"}</BigButton>}
    </div>
  );
}

/** The strips on the ground's page: for whoever keeps the ground, and for the coaches and the manager to read. @param {{ ground: any, matches: any[] }} p */
export function GroundStripsCard({ ground, matches }) {
  const at = (/** @type {string} */ capability) => schoolsWhere(capability).some((s) => s.id === ground?.school);
  const may = at("facility.manage");
  if (!ground?.live || !(may || at("team.training.run") || assistantCoachAt(ground.school))) return null;
  return <StripsCard key={ground.id} ground={ground} matches={matches} may={may}/>;
}

/** @param {{ ground: any, matches: any[], may: boolean }} p */
function StripsCard({ ground, matches, may }) {
  const now = Date.now(), today = /** @type {string} */ (saDate(now));
  const keeping = useKept();
  // A pitch reads its field's strips too, for the matches on it.
  const strips = useStrips(keeping, { groundId: ground.parentId ? null : ground.id, matches, on: true });
  // Two weeks each way: a strip nobody named on the day is named after it, here.
  const near = may ? matches.filter((m) => onGround(ground, m) && takesAStrip(m) && Math.abs(Date.parse(m.startsAt) - now) < 14 * DAY).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)) : [];
  const drawn = strips.of(ground.id).length + strips.of(ground.parentId).length > 0;
  return (
    <Card sx={{ padding: "16px", marginBottom: "14px" }} data-testid="ground-strips">
      <h3 style={{ ...H3(), fontSize: "16px" }}>The strips</h3>
      <Square ground={ground} strips={strips} today={today} may={may} keeping={may ? keeping : null}/>
      {drawn && near.length > 0 && <>
        <h4 style={{ ...H3(), fontSize: "16px", marginTop: "16px" }}>Which strip each match is on</h4>
        {near.map((m) => <div key={m.id} data-testid="ground-strips-match" style={{ marginBottom: "8px" }}>
          <p style={sayStyle({ fontWeight: 700, margin: "0 0 4px" })}>{whenWords(m.startsAt, now)}: {sidesLine(m)}</p>
          <StripPicker match={m} ground={ground} strips={strips}/>
        </div>)}
      </>}
    </Card>
  );
}
