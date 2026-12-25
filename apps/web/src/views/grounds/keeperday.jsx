/**
 * The ground staff's own screen (docs/design/GROUND_STAFF.md §2.1, slice 0): the week on his grounds, "Can't be played
 * on" and "Open again", the ground now, and the pitch report, in taps, on a phone, with one bar of signal.
 *
 * SIX READS AND NO MORE: matches, grounds, each ground's closures, ground_conditions, ground_words, and pitch_report
 * for a fixture whose report he opens. None of them holds a player. A fixture is its sides and its time.
 *
 * FIVE WRITES: his word (db/221), and four that stood before it: a closure made and removed, the ground's standing record, the pitch
 * report. facility.manage at the ground's school decides each, in Postgres; the buttons are left off where he does not
 * hold it, as a courtesy. What he taps is kept on the phone first and then sent (lib/groundKept.js), and what is sent
 * is the whole row as it stands with his taps over it, so nothing he left alone is blanked.
 *
 * HIS WORD (slice 1): Ready, Not yet and when he looks again, Can't play and why, for a ground with a fixture today or
 * tomorrow that has not been tossed. It says who is told before it goes. It never calls a match off: the school does.
 * The screen says that the school sees what he records, with his name (Kameel, 25 Dec 2026).
 *
 * WHO UNDOES WHAT: a word, by saying another here (which also opens what "Can't play" closed); any other closure, by "Open again" here or "Remove" on the ground's page (Fixture slots); the ground's
 * record and a pitch report, by saving again, here or, for the report, on the desk form (FieldsView).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { D, T, textOn } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { profile, schoolsWhere } from "../../lib/session.js";
import { readOnce, useLive } from "../../lib/live.js";
import { saClock, saDate } from "../../lib/saTime.js";
import { dayWords } from "../../lib/league.js";
import { sidesLine } from "../../lib/matchCentre.js";
import { Badge, Card, EmptyState } from "../../ui/primitives.jsx";
import {
  clashesOn, closuresOn, dayLoad, downFor, groundStatus, groundWords, isOff, minutesWords, nextAfter, onGround, severalDays, standsAt, untilTonight, weekFrom,
} from "../../lib/groundsDay.js";
import { lookAgain, refreshGroundWords, useGroundWords, wordAt } from "../../lib/groundWord.js";
import { dropKept, keepChanges, keepClosure, keepWord, keptFor, onKept, sendKept, tapped, unrefuse, stillToSend } from "../../lib/groundKept.js";
import { StatusWord, closureWords, fixtureLine, useGroundClosures } from "./groundday.jsx";
import { BIG_TARGET, BigButton, Note, Picture, PictureButton, PictureRow, Stepper, sayStyle } from "./big.jsx";

const opt = (/** @type {any} */ value, /** @type {string} */ word, /** @type {string} */ picture) => ({ value, word, picture });
const SPEED = [opt("slow", "Slow", "slow"), opt("medium", "Medium", "medium")];
const PITCH_ROWS = [
  { key: "surface", label: "Surface", options: [opt("hard", "Hard", "hard"), opt("firm", "Firm", "firm"), opt("soft", "Soft", "soft"), opt("damp", "Damp", "droplet")] },
  { key: "pace", label: "Pace", options: [...SPEED, opt("quick", "Quick", "quick")] },
  { key: "favours", label: "Favours", options: [opt("seam", "Seam", "ball"), opt("spin", "Spin", "rotate-ccw"), opt("batting", "Batting", "bat"), opt("even", "Even", "even")] },
  { key: "coversOn", label: "Covers", options: [opt(true, "On", "umbrella"), opt(false, "Off", "sun")] },
];
const ROLLERS = [opt("none", "None", "ban"), opt("light", "Light", "light"), opt("heavy", "Heavy", "heavy")];
const OUTFIELD = [...SPEED, opt("fast", "Fast", "quick")];
/** Why it cannot be played on: the word he taps, its picture, and the closure's reason as everyone else reads it. */
const WHY = [
  { word: "Standing water", picture: "waves", code: "standing_water" },
  { word: "Soft", picture: "soft", reason: "Too soft", code: "soft" },
  { word: "Unsafe surface", picture: "triangle-alert", code: "unsafe" },
  { word: "No water", picture: "nowater", code: "no_water" },
  { word: "Other", picture: "circle-help", reason: "Can't be played on. Ask the ground staff", code: "other" },
];

const REFUSED = {
  day_invalid: "It was said for a day that is too far off, or gone.",
  next_invalid: "The time you said you will look again has passed. Say it again.",
  not_permitted: "The server says you may not change this one.",
  no_such_match: "That fixture is no longer there.",
  empty_report: "There is nothing left to record. Say at least one thing.",
};
const refusedWords = (/** @type {string} */ code) => REFUSED[code] ?? `The server would not take it (${code}).`;

/** The routes and reads lib/groundKept.js sends with. A read that fails throws its status, so a no is told from no signal. */
const wireFor = (/** @type {string} */ who) => {
  const mine = () => { if (profile()?.user?.id !== who) throw new Error("someone_else"); };
  const row = async (/** @type {string} */ resource, /** @type {string} */ query) => {
    mine();
    const r = await readOnce(resource, query, { fresh: true });
    if (r.error) throw Object.assign(new Error(r.error), { code: r.error, status: r.status });
    return r.rows[0] ?? null;
  };
  return {
    pitch: (/** @type {string} */ id) => row("pitch_report", `?matchId=${id}`),
    ground: (/** @type {string} */ id) => row("ground_conditions", `?groundId=${id}`),
    closures: async (/** @type {string} */ id) => { mine(); return (await api(`/api/grounds/${id}/closures`))?.closures ?? []; },
    post: async (/** @type {string} */ path, /** @type {any} */ body = {}) => { mine(); return api(path, { method: "POST", body, kept: !path.startsWith("/api/ground-closures/") }); },
  };
};

/**
 * What is kept, what has gone, and the sending of it: now, when the phone says it has signal again, and every half
 * minute while something waits, because one bar comes and goes without the phone saying so.
 */
function useKept() {
  const who = (signedIn() && profile()?.user?.id) || "demo";
  const [kept, setKept] = useState(() => keptFor(who));
  const [gone, setGone] = useState(/** @type {{ pitch: Record<string, any>, ground: Record<string, any>, closure: Record<string, any>, word: Record<string, any> }} */ ({ pitch: {}, ground: {}, closure: {}, word: {} }));
  const wire = useMemo(() => wireFor(who), [who]);
  const [saidOnce, setSaidOnce] = useState(0);
  useEffect(() => { setKept(keptFor(who)); return onKept(() => setKept(keptFor(who))); }, [who]);
  const send = useCallback(async () => {
    if (who === "demo") return;
    const sent = await sendKept(who, wire);
    if (sent.some((s) => s.kind === "word")) { refreshGroundWords(); setSaidOnce((n) => n + 1); }
    if (sent.length) setGone((g) => {
      const next = { pitch: { ...g.pitch }, ground: { ...g.ground }, closure: { ...g.closure }, word: { ...g.word } };
      for (const s of sent) {
        if (s.kind === "closure") next.closure[s.row.id] = { ...s.row, groundId: s.id };
        else next[s.kind][s.id] = { row: s.row, stood: s.stood };
      }
      return next;
    });
  }, [who, wire]);
  const waits = stillToSend(kept);
  useEffect(() => { send(); }, [send]);
  useEffect(() => {
    if (!waits) return undefined;
    window.addEventListener("online", send);
    const t = setInterval(send, 30000);
    return () => { window.removeEventListener("online", send); clearInterval(t); };
  }, [waits, send]);
  return { who, kept, gone, send, wire, saidOnce };
}

const FIELD_WORDS = { surface: "surface", pace: "pace", favours: "favours", coversOn: "covers", notes: "the note", roller: "roller", outfield: "outfield",
  grassMm: "grass", drainageMin: "after rain", lastRolled: "rolled", lastMown: "mown" };

/** "Kept on this phone", then "Sent". @param {{ entry?: any, sent?: any, name: string, onRetry: () => void, onDrop: () => void }} p */
function Where({ entry, sent, name, onRetry, onDrop }) {
  if (entry?.refused) {
    return (
      <div role="alert" data-testid={`${name}-refused`} style={{ marginBottom: "12px" }}>
        <p style={sayStyle({ color: textOn(D.rose) })}>Not saved. {refusedWords(entry.refused)}</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
          <BigButton onClick={onRetry}>Try again</BigButton>
          <BigButton onClick={onDrop}>Throw it away</BigButton>
        </div>
      </div>
    );
  }
  if (entry) return <p role="status" data-testid={`${name}-kept`} style={sayStyle({ fontWeight: 600 })}><Picture name="smartphone" size={18}/> Kept on this phone at {saClock(entry.at)}. Not sent yet.</p>;
  if (!sent) return null;
  const stood = (sent.stood ?? []).map((/** @type {string} */ k) => FIELD_WORDS[k] ?? k);
  return (
    <p role="status" data-testid={`${name}-saved`} style={sayStyle({ fontWeight: 600 })}>
      <Picture name="check" size={18}/> Sent.{stood.length > 0 && ` Somebody recorded this after you did, so theirs was left: ${stood.join(", ")}.`}
    </p>
  );
}

/** Save and Cancel, under either form. @param {{ onSave: () => void, onCancel: () => void, disabled: boolean, word: string, testid: string }} p */
const SaveRow = ({ onSave, onCancel, disabled, word, testid }) => (
  <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px", marginBottom: "12px" }}>
    <BigButton kind="main" disabled={disabled} onClick={onSave} data-testid={`${testid}-submit`}>{word}</BigButton>
    <BigButton onClick={onCancel} data-testid={`${testid}-cancel`}>Cancel</BigButton>
  </div>
);

/** The pitch report for one fixture. @param {{ match: any, role: string, entry?: any, sent?: any, onSave: (changes: any, held: any) => void, onClose: () => void }} p */
function PitchTaps({ match, role, entry, sent, onSave, onClose }) {
  const read = useLive("pitch_report", role, 0, { matchId: match.id });
  const filed = read.rows.find((r) => r.matchId === match.id) ?? sent?.row ?? null;
  const base = { ...filed, ...entry?.changes };
  const [taps, setTaps] = useState(/** @type {Record<string, any>} */ ({}));
  const [noteOpen, setNoteOpen] = useState(false);
  const now = { ...base, ...taps };
  const set = (/** @type {string} */ k) => (/** @type {any} */ v) => setTaps((t) => tapped(base, t, k, v));
  return (
    <div data-testid="gk-pitch-form" aria-busy={read.loading}>
      {filed?.reportedAt && <p style={sayStyle()}>Filed {dayWords(saDate(filed.reportedAt))}, {saClock(filed.reportedAt)}. What you do not touch stays as it is.</p>}
      {!read.loading && read.error && !filed && <p style={sayStyle()}>Could not read what is already filed. What you tap is added to it.</p>}
      {PITCH_ROWS.map((r) => <PictureRow key={r.key} label={r.label} options={r.options} value={now[r.key] ?? null} onChange={set(r.key)} testid={`gk-pitch-${r.key}`}/>)}
      <Note value={now.notes ?? null} open={noteOpen} onOpen={() => setNoteOpen(true)} onChange={set("notes")} id={`gk-note-${match.id}`} testid="gk-pitch-notes"
        reads="Everyone who can open this fixture can read it. Name no child."/>
      <SaveRow testid="gk-pitch" word="File pitch report" disabled={!Object.keys(taps).length} onSave={() => onSave(taps, filed)} onCancel={onClose}/>
    </div>
  );
}

/** The ground now: its standing record. @param {{ ground: any, held: any, entry?: any, unread: boolean, today: string, onSave: (changes: any, held: any) => void, onClose: () => void }} p */
function GroundTaps({ ground, held, entry, unread, today, onSave, onClose }) {
  const base = { ...held, ...entry?.changes };
  const [taps, setTaps] = useState(/** @type {Record<string, any>} */ ({}));
  const [noteOpen, setNoteOpen] = useState(false);
  const now = { ...base, ...taps };
  const set = (/** @type {string} */ k) => (/** @type {any} */ v) => setTaps((t) => tapped(base, t, k, v));
  // Tapped again, "today" goes back to the day held before it; where today is what is held, to nothing.
  const flip = (/** @type {string} */ k) => () => set(k)(now[k] !== today ? today : base[k] === today ? null : base[k]);
  return (
    <div data-testid="gk-now-form">
      {unread && <p style={sayStyle()}>Could not read what is already recorded. What you tap is added to it.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "16px" }}>
        <PictureButton picture="heavy" word="Rolled today" on={now.lastRolled === today} onClick={flip("lastRolled")} testid="gk-now-rolled"/>
        <PictureButton picture="mow" word="Mown today" on={now.lastMown === today} onClick={flip("lastMown")} testid="gk-now-mown"/>
      </div>
      <PictureRow label="Roller" options={ROLLERS} value={now.roller ?? null} onChange={set("roller")} testid="gk-now-roller"/>
      <Stepper label="Grass height" value={now.grassMm ?? null} words={(n) => `${n} mm`} step={1} min={0} max={100} start={10} onChange={set("grassMm")} testid="gk-now-grass"/>
      <PictureRow label="Outfield" options={OUTFIELD} value={now.outfield ?? null} onChange={set("outfield")} testid="gk-now-outfield"/>
      <Stepper label="After rain, playable in" value={now.drainageMin ?? null} words={minutesWords} step={15} min={0} max={600} start={60} onChange={set("drainageMin")} testid="gk-now-drainage"/>
      <Note value={now.notes ?? null} open={noteOpen} onOpen={() => setNoteOpen(true)} onChange={set("notes")} id={`gk-ground-note-${ground.id}`} testid="gk-now-notes"
        reads="Players and parents at the school can read it. Name no child."/>
      <SaveRow testid="gk-now" word="Save the ground" disabled={!Object.keys(taps).length} onSave={() => onSave(taps, held)} onCancel={onClose}/>
    </div>
  );
}

/** The seven days, to swipe. @param {{ days: string[], day: string, load: (d: string) => { fixtures: number, closed: boolean }, onPick: (d: string) => void }} p */
function WeekStrip({ days, day, load, onPick }) {
  return (
    <div role="group" aria-label="The next seven days" data-testid="gk-week" style={{ display: "flex", gap: "6px", overflowX: "auto", scrollSnapType: "x proximity",
      margin: "0 0 18px", padding: "2px 0 8px", WebkitOverflowScrolling: "touch" }}>
      {days.map((d, i) => {
        const { fixtures, closed } = load(d);
        const on = d === day;
        return (
          <button key={d} type="button" className="pressBtn" aria-pressed={on} onClick={() => onPick(d)} data-testid={`gk-day-${d}`}
            aria-label={`${i === 0 ? "Today, " : ""}${dayWords(d)}: ${fixtures === 0 ? "no fixtures" : fixtures === 1 ? "1 fixture" : `${fixtures} fixtures`}${closed ? ", a ground is closed" : ""}`}
            style={{ flex: "0 0 auto", scrollSnapAlign: "start", minWidth: `${BIG_TARGET + 8}px`, minHeight: "84px", padding: "6px", borderRadius: D.md, cursor: "pointer",
              background: on ? D.textPrimary : D.surf2, color: on ? T.surface.canvas : D.textPrimary, border: `2px solid ${on ? D.textPrimary : T.line.strong}`,
              display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2px", fontFamily: D.body, fontSize: "14px" }}>
            <span>{i === 0 ? "Today" : dayWords(d).slice(0, 3)}</span>
            <span style={{ fontFamily: D.head, fontSize: "20px", fontWeight: 800 }}>{Number(d.slice(8))}</span>
            <span style={{ fontWeight: 600 }}>{closed ? "Closed" : fixtures ? `${fixtures} on` : "–"}</span>
          </button>
        );
      })}
    </div>
  );
}

/** @param {{ role: string, onOpenGround?: ((id: string) => void) | null }} p */
export function GroundskeeperDayView({ role, onOpenGround = null }) {
  const [nonce, setNonce] = useState(0);
  const { rows: MATCHES, live, loading, error } = useLive("matches", role, nonce);
  const { rows: GROUNDS } = useLive("grounds", role, nonce);
  const conditions = useLive("ground_conditions", role, nonce);
  const closureRead = useGroundClosures(GROUNDS, nonce);
  const { who, kept, gone, send, wire, saidOnce } = useKept();
  const WORDS = useGroundWords();
  // A word opens or closes the ground on the server: read the closures again once one has gone.
  useEffect(() => { if (saidOnce) setNonce((n) => n + 1); }, [saidOnce]);
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  // The one form or question open, and the one quiet ground opened out.
  const [open, setOpen] = useState(/** @type {{ what: "pitch" | "ground" | "why" | "sure" | "again", id: string } | null} */ (null));
  const [wideId, setWideId] = useState(/** @type {string | null} */ (null));
  const [lifted, setLifted] = useState(/** @type {string[]} */ ([]));
  const [trouble, setTrouble] = useState(/** @type {{ id: string, words: string } | null} */ (null));
  const [busy, setBusy] = useState(false);

  const nowMs = Date.now();
  const today = /** @type {string} */ (saDate(nowMs));
  const day = picked && picked >= today ? picked : today;
  const keeps = signedIn() ? schoolsWhere("facility.manage").map((s) => s.id) : [];
  const mayKeep = (/** @type {string | null | undefined} */ school) => !keeps.length || !school || keeps.includes(school);
  const is = (/** @type {string} */ what, /** @type {string} */ id) => open?.what === what && open.id === id;

  /** A ground's closures: the read's, what this screen has made and lifted since, and one still kept on the phone. */
  const closuresOf = (/** @type {any} */ g) => {
    const read = closureRead.byGround[g.id] ?? [];
    const made = Object.values(gone.closure).filter((c) => c.groundId === g.id && !read.some((r) => r.id === c.id));
    const mine = kept.closure[g.id];
    return [...read, ...made, ...(mine && !mine.refused ? [{ ...mine, id: `kept-${g.id}`, unsent: true }] : [])].filter((c) => !lifted.includes(c.id));
  };

  /** The status word of the day in front of him: "In use today" is today's alone. */
  const statusOn = (/** @type {any} */ g) => {
    const status = groundStatus(g, { day, matches: MATCHES, closures: closuresOf(g) });
    return day !== today && status.word === "In use today" ? { ...status, word: "In use" } : status;
  };

  const down = GROUNDS.map((g) => ({ g, fixtures: downFor(g, MATCHES, day) }));
  const busyGrounds = down.filter(({ g, fixtures }) => fixtures.length || closuresOn(closuresOf(g), day).length);
  const quiet = down.filter((x) => !busyGrounds.includes(x) && mayKeep(x.g.school)).map((x) => x.g);
  const strays = MATCHES.filter((m) => saDate(m.startsAt) === day && !isOff(m) && !GROUNDS.some((g) => onGround(g, m)))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const heldNow = (/** @type {string} */ id) => gone.ground[id]?.row ?? conditions.rows.find((c) => c.groundId === id) ?? null;

  const keep = (/** @type {"pitch" | "ground"} */ kind, /** @type {string} */ id) => (/** @type {any} */ changes, /** @type {any} */ held) => {
    keepChanges(who, kind, id, changes, held, Date.now());
    setOpen(null); send();
  };
  const shut = (/** @type {any} */ g, /** @type {any} */ why) => {
    const at = Date.now();
    keepClosure(who, g.id, { ...untilTonight(at), reason: why.reason ?? why.word }, at);
    setOpen(null); setTrouble(null); send();
  };
  /** His word for a ground on the day in front of him: kept here first, then sent. */
  const say = (/** @type {any} */ g, /** @type {any} */ w) => {
    keepWord(who, { groundId: g.id, day, ...w }, Date.now());
    setOpen(null); setTrouble(null); send();
  };
  const lift = async (/** @type {any} */ g, /** @type {any} */ c) => {
    setTrouble(null); setOpen(null);
    if (c.unsent) {
      // One that was tried may have landed with its answer lost: look again rather than call the ground open.
      dropKept(who, "closure", g.id);
      if (c.tried) setNonce((n) => n + 1);
      return;
    }
    setBusy(true);
    try {
      await wire.post(`/api/ground-closures/${c.id}/remove`);
      setLifted((l) => [...l, c.id]);
    } catch (/** @type {any} */ e) {
      if (e?.status === 403) { setTrouble({ id: g.id, words: "The server would not open it. It may be open already." }); setNonce((n) => n + 1); }
      else setTrouble({ id: g.id, words: "No signal, so it is still closed. Try again when you have some." });
    }
    setBusy(false);
  };
  const where = (/** @type {"pitch" | "ground" | "closure"} */ kind, /** @type {string} */ id, /** @type {string} */ name) => (
    <Where entry={kept[kind][id]} sent={kind === "closure" ? null : gone[kind][id]} name={name}
      onRetry={() => { unrefuse(who, kind, id); send(); }} onDrop={() => dropKept(who, kind, id)}/>
  );

  const fixtureCard = (/** @type {any} */ m) => (
    <Card key={m.id} data-testid="gk-fixture" data-match-id={m.id} sx={{ padding: "16px", marginBottom: "12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px", marginBottom: "10px" }}>
        <div>
          <div style={{ fontFamily: D.mono, fontSize: "22px", fontWeight: 700, color: D.textPrimary }}>{m.time ?? "—"}</div>
          <div style={sayStyle({ margin: "2px 0 0", fontSize: "16px", fontWeight: 600 })}>{sidesLine(m)}</div>
        </div>
        {m.format && <Badge color={D.indigo}>{m.format}</Badge>}
      </div>
      {!GROUNDS.some((g) => onGround(g, m)) && <p style={sayStyle()}><Picture name="map-pin" size={16}/> {m.venue || "Ground not recorded"}</p>}
      {where("pitch", m.id, "gk-pitch")}
      {is("pitch", m.id)
        ? <PitchTaps match={m} role={role} entry={kept.pitch[m.id]} sent={gone.pitch[m.id]} onSave={keep("pitch", m.id)} onClose={() => setOpen(null)}/>
        : mayKeep(m.schoolId) && (
          <BigButton data-testid="gk-open-pitch-form" onClick={() => setOpen({ what: "pitch", id: m.id })}>
            {kept.pitch[m.id] || gone.pitch[m.id] ? "Change the pitch report" : "Pitch report"}
          </BigButton>)}
    </Card>
  );

  /** Everything he can say of one ground. @param {any} g @param {any[]} fixtures */
  const groundBody = (g, fixtures) => {
    const closures = closuresOf(g);
    const ctx = { day, matches: MATCHES, closures };
    const next = nextAfter(g, MATCHES, day);
    const held = heldNow(g.id);
    const words = groundWords({ ...held, ...kept.ground[g.id]?.changes }, today, dayWords);
    const may = mayKeep(g.school);
    // The fixtures his word speaks for today or tomorrow (the server's list: scheduled, not tossed), and what stands.
    const spoken = WORDS.filter((w) => w.day === day && w.word !== "off" && fixtures.some((m) => m.id === w.matchId)).map((w) => wordAt(w, nowMs));
    const waiting = Object.entries(kept.word).map(([id, e]) => ({ id, ...e })).filter((e) => e.groundId === g.id && e.day === day).sort((a, b) => a.at - b.at);
    const says = may && (spoken.length > 0 || waiting.length > 0);
    const lookTimes = lookAgain(nowMs, day);
    const told = "The school, both sides' families, the visiting coach and the umpires";
    const why = is("why", g.id) && (
      <div role="group" aria-label="Why can't it be played on?" data-testid="gk-why" style={{ marginBottom: "12px" }}>
        <p style={sayStyle({ fontWeight: 700 })}>{says ? "Why can't it be played on?" : "Why? One tap closes it until tonight."}</p>
        {says && <p style={sayStyle()}>{told} are told it is in doubt, and the ground is closed for the day. The school decides whether the match is off.</p>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
          {WHY.map((w) => <PictureButton key={w.word} picture={w.picture} word={w.word} onClick={() => (says ? say(g, { word: "cant", reason: w.code }) : shut(g, w))} testid={`gk-why-${w.picture}`}/>)}
          <PictureButton picture="undo-2" word="Cancel" onClick={() => setOpen(null)} testid="gk-why-cancel"/>
        </div>
      </div>
    );
    const unread = closureRead.ready && signedIn() && g.live !== false && !closureRead.byGround[g.id];
    return (
      <>
        {unread && <p style={sayStyle()} data-testid="gk-closure-unread">Could not read whether it is closed.</p>}
        {closuresOn(closures, day).map((c) => (
          <div key={c.id} style={{ marginBottom: "12px" }}>
            <p data-testid="gk-closure" style={sayStyle({ fontSize: "16px", fontWeight: 600 })}>Closed {closureWords(c)}: {c.reason}</p>
            {/* What his "Can't play" closed is opened by his next word, so the two never disagree. */}
            {may && !(says && spoken.some((w) => w.closureId === c.id)) && (is("sure", c.id)
              ? <>
                  <p style={sayStyle()}>Opening the ground removes all of this closure.</p>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <BigButton kind="main" disabled={busy} data-testid="gk-open-again-sure" onClick={() => lift(g, c)}>Open it</BigButton>
                    <BigButton onClick={() => setOpen(null)}>Keep it closed</BigButton>
                  </div>
                </>
              : <BigButton disabled={busy} data-testid="gk-open-again" onClick={() => (severalDays(c) ? setOpen({ what: "sure", id: c.id }) : lift(g, c))}>Open again</BigButton>)}
          </div>
        ))}
        {where("closure", g.id, "gk-closure")}
        {says && (
          <div role="group" aria-label={`Is ${g.name} ready?`} data-testid="gk-word" style={{ marginBottom: "16px" }}>
            <h3 style={{ fontFamily: D.head, fontSize: "18px", fontWeight: 800, color: D.textPrimary, margin: "0 0 6px" }}>Is it ready?</h3>
            {spoken[0] && <p role="status" data-testid="gk-word-stands" style={sayStyle({ fontSize: "16px", fontWeight: 600 })}>{spoken[0].sentence}</p>}
            {waiting.map((e) => <div key={e.id}>
              {!e.refused && <p style={sayStyle()}>{e.word === "ready" ? "Ready" : e.word === "cant" ? "Can't play" : `Not yet, ${saClock(e.nextAt)}`}</p>}
              <Where entry={e} sent={null} name="gk-word" onRetry={() => { unrefuse(who, "word", e.id); send(); }} onDrop={() => dropKept(who, "word", e.id)}/>
            </div>)}
            {is("again", g.id) ? (
              <div role="group" aria-label="When will you look again?" data-testid="gk-again">
                <p style={sayStyle({ fontWeight: 700 })}>When will you look again?</p>
                <p style={sayStyle()}>{told} are told it is in doubt.</p>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  {lookTimes.map((t) => <BigButton key={t.key} data-testid={`gk-again-${t.key}`} onClick={() => say(g, { word: "not_yet", nextAt: new Date(t.at).toISOString() })}>{t.word}</BigButton>)}
                  <BigButton onClick={() => setOpen(null)}>Cancel</BigButton>
                </div>
              </div>
            ) : is("why", g.id) ? why : (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                <PictureButton picture="check" word="Ready" on={spoken[0]?.word === "ready"} onClick={() => say(g, { word: "ready" })} testid="gk-ready"/>
                <PictureButton picture="clock" word="Not yet" on={spoken[0]?.word === "not_yet"} onClick={() => setOpen({ what: "again", id: g.id })} testid="gk-not-yet"/>
                <div style={{ gridColumn: "1 / -1", display: "grid" }}>
                  <PictureButton picture="ban" word="Can't play" on={spoken[0]?.word === "cant"} onClick={() => setOpen({ what: "why", id: g.id })} testid="gk-cant-play"/>
                </div>
              </div>
            )}
          </div>
        )}
        {trouble?.id === g.id && <p role="alert" data-testid="gk-trouble" style={sayStyle({ color: textOn(D.rose) })}>{trouble.words}</p>}
        {clashesOn(g, ctx).map((c) => (
          <p key={c} role="status" data-testid="gk-clash" style={sayStyle({ fontWeight: 600 })}><Picture name="triangle-alert" size={18}/> {c}</p>
        ))}
        {fixtures.map((m) => (isOff(m)
          ? <p key={m.id} data-testid="gk-off" style={sayStyle()}>{m.status === "postponed" ? "Postponed" : "Called off"}: {m.time ?? "—"}, {sidesLine(m)}</p>
          : fixtureCard(m)))}
        <p data-testid="gk-next" style={sayStyle()}>{next ? `Next here: ${fixtureLine(next)}` : `Nothing after ${day === today ? "today" : dayWords(day)} is scheduled here.`}</p>
        {words && <p data-testid="gk-now-words" style={sayStyle()}>{words}</p>}
        {where("ground", g.id, "gk-now")}
        {is("ground", g.id) && <GroundTaps ground={g} held={held} entry={kept.ground[g.id]} unread={!!conditions.error && !held} today={today} onSave={keep("ground", g.id)} onClose={() => setOpen(null)}/>}
        {!says && why}
        <div style={{ display: "grid", gap: "8px" }}>
          {may && !is("ground", g.id) && <BigButton data-testid="gk-open-now" onClick={() => setOpen({ what: "ground", id: g.id })}><Picture name="heavy" size={24}/>The ground now</BigButton>}
          {may && !says && day === today && !is("why", g.id) && !kept.closure[g.id] && !closures.some((c) => standsAt(c, nowMs)) && (
            <BigButton kind="stop" data-testid="gk-cant-play" onClick={() => setOpen({ what: "why", id: g.id })}><Picture name="ban" size={22}/>Can't be played on</BigButton>)}
          {onOpenGround && <BigButton data-testid="gk-open-ground" onClick={() => onOpenGround(g.id)}>{may ? "Close it on another day" : `Open ${g.name}`}</BigButton>}
        </div>
      </>
    );
  };

  return (
    <div className="os-page" data-testid="dayof-groundskeeper" style={{ maxWidth: "480px" }}>
      <h1 style={{ fontFamily: D.head, fontSize: "22px", fontWeight: 800, color: D.textPrimary, margin: "0 0 4px" }}>
        {day === today ? "Today's grounds" : "Your grounds"}
      </h1>
      <p data-testid="gk-day-words" style={sayStyle({ marginBottom: "6px" })}>{dayWords(day)}</p>
      <p data-testid="gk-who-is-told" style={sayStyle({ fontWeight: 700, marginBottom: "4px" })}>Your word on a ground goes to the school and both sides. The rest is for the school's record.</p>
      <p data-testid="gk-school-sees" style={sayStyle({ marginBottom: "14px" })}>The school sees what you record here, with your name.</p>

      {loading && !MATCHES.length && <EmptyState loading what="this week's matches"/>}
      {!loading && error && <EmptyState error={error} what="this week's matches" onRetry={() => setNonce((n) => n + 1)}/>}
      {(!loading || MATCHES.length > 0) && !error && (
        <WeekStrip days={weekFrom(today)} day={day} load={(d) => dayLoad(GROUNDS, MATCHES, closuresOf, d)} onPick={(d) => { setPicked(d); setOpen(null); }}/>)}
      {!loading && !error && live && strays.length === 0 && busyGrounds.length === 0 && (
        <EmptyState icon="ground" message={`No fixtures at your grounds ${day === today ? "today" : `on ${dayWords(day)}`}.`}/>
      )}

      {busyGrounds.map(({ g, fixtures }) => (
        <section key={g.id} data-testid="gk-ground" data-ground-id={g.id} aria-label={g.name} style={{ marginBottom: "28px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "10px" }}>
            <h2 style={{ fontFamily: D.head, fontSize: "18px", fontWeight: 800, color: D.textPrimary, margin: 0 }}>{g.name}</h2>
            <StatusWord status={statusOn(g)} id={g.id}/>
          </div>
          {groundBody(g, fixtures)}
        </section>
      ))}

      {strays.map(fixtureCard)}

      {quiet.length > 0 && (
        <section aria-label="Nothing booked" style={{ display: "grid", gap: "8px" }}>
          {quiet.map((g) => {
            const mown = heldNow(g.id)?.lastMown;
            const wide = wideId === g.id;
            return (
              <div key={g.id} data-ground-id={g.id}>
                <BigButton aria-expanded={wide} data-testid="gk-quiet" onClick={() => { setOpen(null); setWideId(wide ? null : g.id); }}>
                  {g.name}: nothing booked.{mown ? ` Last mown ${mown === today ? "today" : dayWords(mown)}.` : ""}
                </BigButton>
                {wide && <div style={{ padding: "12px 0 16px" }}>{groundBody(g, [])}</div>}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
