import { useEffect, useRef, useState } from "react";
import { T, inkOn } from "../design/tokens.js";
import { DragHandle, MoveButtons, dragCss, useDragOrder } from "../ui/dragOrder.jsx";
import { Icon } from "../ui/icons.jsx";
import { Sheet } from "./ui.jsx";
import { OpenersStep, SetupSteps, SetupToss, WhatToRecord } from "./matchSetup.jsx";
import { PracticeLabel, PilotLabel } from "./practiceLabel.jsx";
import { PILOT_WORDS, listPilot, mayOfferLive, newPilotId, pilotCfg, pilotRecord, pilotSlots } from "../lib/pilot.js";
import {
  NEXT_WORDS, SETUP_STEPS, addLastNames, backWords, chosenNamesOnly, fillSameAsLast, firstIndex, fromLastOf, lastHasNames, lastMatchOf, lastMatchWords,
  stepLine, unchosenToPositions,
} from "../lib/matchSetup.js";
import {
  CLASSES, DIVISIONS, MAX_OVERS, MAX_SQUAD, MIN_SQUAD, OVERS_PRESETS, WEATHER_ATTRIBUTION, WEATHER_CONDITIONS, WEATHER_SOURCE, WEATHER_UNAVAILABLE,
  addNames, applyHint, blankDraft, chooseCondition, conditionLabel, dropHint, fetchWeather, clearDraft, deleteAllPractice, deletePractice, isRepeated, lineUp, listPractice, loadDraft, loadPractice,
  locate, placeAt, newPracticeId, oversOf, parseSquadText, practiceCfg, practiceRecord, removeAt, saveDraft, savedWords,
  sharedNames, sameTeam, practiceTeamName, teamProblems, toggleTwelfth, validateSquad, weatherChange, weatherChangeWords, weatherRecord, weatherStartWords,
  withoutDuplicates, positionSquad, hasTypedNames, playingSquads,
} from "../lib/practice.js";
import { hintStamp } from "../lib/weatherStamp.js";
import { roundedCoord } from "../lib/weatherHint.js";
import { scorecardFileName, scorecardText, saveTextFile } from "../lib/practiceExport.js";
import { loadMatch } from "../lib/persist.js";

/**
 * PRACTICE MATCH, PHASE 1 — the screens.
 *
 *   PracticeSetup         the four steps every match starts with (redesign
 *                         slice 21, lib/matchSetup.js): the match (the two
 *                         sides, the overs, where, the weather, what to
 *                         record), the sides (by position unless names are
 *                         typed), the toss and the openers. The toss and the
 *                         openers are the shared steps (matchSetup.jsx); the
 *                         rest are typed, because there is no roster to pick
 *                         from. "Same as last match" fills the first two.
 *   SquadEditor           one side's list on the sides step, for the
 *                         demonstration's setup too (setup.jsx).
 *   PracticeList          every practice match on this phone: Resume, save the
 *                         scorecard, delete one, delete all.
 *   PracticeWeatherSheet  the scorer's own observation, mid-match.
 *
 * Every one of them carries the PracticeLabel, and none of them sends
 * anything anywhere (lib/practice.js says what is kept, and where).
 *
 * PHASE 2 (PILOT_MATCH_PHASE2 §3.5, §3.6). With phase 2 switched on for a
 * granted account, the setup's first step asks once, before any name is
 * typed: Send live to SCRBRD (the default) or Keep on this phone only (phase
 * 1, unchanged). Chosen live, every setup screen carries the PilotLabel,
 * the sides' step carries the notice above the first name field, and the
 * match starts as a Pilot Match (lib/pilot.js). With phase 2 off — as it
 * ships — none of this is drawn, and the setup is phase 1's, word for word.
 *
 * Floors (DESIGN_DIRECTION §3.2, §3.5): nothing read under 12px, nothing
 * tapped under 44px, tokens read from T while it draws (so both themes), the
 * page works at 390px, no emoji in a control. Motion is the pad's own
 * (.pressBtn); there is none of this file's.
 */

// ── Styles, read from the tokens at draw time so a theme switch applies ──
const S = {
  page: () => ({ minHeight: "100vh", background: T.surface.canvas, color: T.content.primary }),
  bar: () => ({
    position: "sticky", top: 0, zIndex: 20, display: "flex", alignItems: "center", gap: T.space.sm,
    minHeight: "56px", padding: `${T.space.xs} ${T.space.md}`, background: T.surface.base, borderBottom: `1px solid ${T.line.normal}`,
  }),
  main: () => ({ maxWidth: "520px", margin: "0 auto", padding: `${T.space.lg} ${T.space.lg} ${T.space.huge}`, display: "grid", gap: T.space.lg }),
  card: () => ({ background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, padding: T.space.lg, display: "grid", gap: T.space.md, minWidth: 0 }),
  h2: () => ({ ...T.role.title.md, margin: 0, color: T.content.primary }),
  label: () => ({ ...T.role.label, color: T.content.secondary, margin: 0 }),
  body: () => ({ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.45, color: T.content.secondary, margin: 0 }),
  field: () => ({
    width: "100%", minHeight: "48px", boxSizing: "border-box", padding: `0 ${T.space.md}`, borderRadius: T.radius.md,
    border: `1px solid ${T.content.tertiary}`, background: T.surface.interactive, color: T.content.primary,
    fontFamily: T.type.body, fontSize: T.role.control.fontSize,
  }),
  area: () => ({
    width: "100%", minHeight: "104px", boxSizing: "border-box", padding: T.space.md, borderRadius: T.radius.md, resize: "vertical",
    border: `1px solid ${T.content.tertiary}`, background: T.surface.interactive, color: T.content.primary,
    fontFamily: T.type.body, fontSize: T.role.control.fontSize, lineHeight: 1.4,
  }),
  chip: (on) => ({
    minHeight: "44px", minWidth: "44px", padding: `0 ${T.space.md}`, borderRadius: T.radius.pill, cursor: "pointer",
    fontFamily: T.type.body, fontSize: "14px", fontWeight: on ? 700 : 500, color: T.content.primary,
    background: on ? T.surface.overlay : T.surface.interactive, border: `${on ? 2 : 1}px solid ${on ? T.content.primary : T.line.strong}`,
  }),
  primary: (ok = true) => ({
    width: "100%", minHeight: "48px", borderRadius: T.radius.md, cursor: ok ? "pointer" : "not-allowed", opacity: ok ? 1 : 0.5,
    border: "none", background: T.content.primary, color: T.surface.base, fontFamily: T.type.body, fontSize: "16px", fontWeight: 700,
  }),
  secondary: () => ({
    minHeight: "44px", padding: `0 ${T.space.md}`, borderRadius: T.radius.md, cursor: "pointer", flexShrink: 0,
    border: `1px solid ${T.line.strong}`, background: T.surface.interactive, color: T.content.primary,
    fontFamily: T.type.body, fontSize: "14px", fontWeight: 600,
  }),
  danger: () => ({
    minHeight: "44px", padding: `0 ${T.space.md}`, borderRadius: T.radius.md, cursor: "pointer", flexShrink: 0,
    border: `1px solid ${T.semantic.critical}`, background: "transparent", color: T.semantic.criticalText,
    fontFamily: T.type.body, fontSize: "14px", fontWeight: 600,
  }),
  dangerSolid: () => ({
    minHeight: "44px", padding: `0 ${T.space.lg}`, borderRadius: T.radius.md, cursor: "pointer", flexShrink: 0,
    border: "none", background: T.semantic.critical, color: inkOn(T.semantic.critical),
    fontFamily: T.type.body, fontSize: "14px", fontWeight: 700,
  }),
  icon: () => ({
    width: "44px", height: "44px", display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0, flexShrink: 0,
    background: "transparent", border: "none", cursor: "pointer", color: T.content.secondary, borderRadius: T.radius.md,
  }),
  note: (tone) => ({
    ...S.body(), padding: `${T.space.sm} ${T.space.md}`, borderRadius: T.radius.md, border: `1px solid ${T.line.normal}`,
    background: T.surface.interactive, color: tone === "bad" ? T.semantic.criticalText : T.content.primary,
  }),
};

/** The practice screens' styles, for My Pilot Matches (pilotList.jsx), so the two lists read alike. */
export const practiceStyles = S;

const Row = ({ children, gap = T.space.sm, wrap = true }) => (
  <div style={{ display: "flex", flexWrap: wrap ? "wrap" : "nowrap", gap, alignItems: "center" }}>{children}</div>
);

/**
 * A choice that is a button: a radio when `pressed` is off (one of several,
 * `aria-checked`), a toggle when it is on (`aria-pressed`). At module level on
 * purpose: made inside a screen it is a new component on every draw, and a
 * button that is rebuilt as it is pressed loses the focus it was given.
 */
const Pick = ({ on, onClick, children, testid, pressed = false }) => (
  <button type="button" className="pressBtn" data-testid={testid} onClick={onClick}
    {...(pressed ? { "aria-pressed": on } : { role: "radio", "aria-checked": on })} style={S.chip(on)}>{children}</button>
);

/** A labelled text field. @param {{label: string, children: any}} p */
const Field = ({ label, children }) => (
  <label style={{ display: "grid", gap: T.space.xs }}>
    <span style={S.label()}>{label}</span>
    {children}
  </label>
);

/** The page every practice screen sits in: a bar with the way back, the label, the body. */
export function PracticePage({ title, sub, onBack, backLabel = "Back", saved = null, pilot = false, children }) {
  const h = useRef(null);
  useEffect(() => { h.current?.focus({ preventScroll: true }); }, [title]);
  return (
    <div style={S.page()} data-testid="practice-page">
      <header style={S.bar()}>
        <button type="button" onClick={onBack} className="pressBtn" data-testid="practice-back"
          style={{ ...S.secondary(), display: "inline-flex", alignItems: "center", gap: T.space.xs }}>
          <Icon name="chevron-left"/>{backLabel}
        </button>
        <div style={{ minWidth: 0 }}>
          <h1 ref={h} tabIndex={-1} style={{ margin: 0, fontFamily: T.type.body, fontSize: "18px", fontWeight: 700, lineHeight: 1.25, outline: "none" }}>{title}</h1>
          {sub && <div style={{ fontFamily: T.type.body, fontSize: "13px", color: T.content.secondary }}>{sub}</div>}
        </div>
      </header>
      <main style={S.main()}>
        {pilot ? <PilotLabel saved={saved}/> : <PracticeLabel saved={saved}/>}
        {children}
      </main>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  The setup
// ═══════════════════════════════════════════════════════════════════

/** "Overcast, 18°C, wind 14 km/h SW, 15% chance of rain": what the hint read, in words. @param {any} o */
function observationWords(o) {
  return [
    conditionLabel(o.conditions) ?? "Conditions not given",
    o.temperature_c != null ? `${o.temperature_c}°C` : null,
    o.wind_kph != null ? `wind ${o.wind_kph} km/h${o.wind_dir ? ` ${o.wind_dir}` : ""}` : null,
    o.precip_probability_pct != null ? `${o.precip_probability_pct}% chance of rain` : null,
  ].filter(Boolean).join(", ");
}

/**
 * A provider's reading, introduced as a hint and not as the match's weather:
 * "Weather hint, not the match's record: Overcast, 18°C · Weather by Google,
 * as of 09:15." What the scorer taps or records is the weather; this only
 * suggests it (lib/weatherStamp.js).
 * @param {string} words @param {string} attribution @param {{observed_at?: string | null}} at
 */
function hintLine(words, attribution, at) {
  const { lead, asOf } = hintStamp(at);
  return `${lead}: ${words} · ${attribution}${asOf ? `, ${asOf}` : ""}.`;
}

const hasContent = (d) =>
  d.step > 0 || !!d.venue?.name || d.venue?.lat != null || !!d.weather?.condition
  || d.teams.some((t) => t.school.trim() || t.division || t.cls) || d.squads.some((s) => s.length > 0);

/**
 * One side's list on the sides step: typed or pasted names, each with its
 * place, the twelfth man and the reserves, moved up and down or taken out.
 * With no name the side plays by position (Q5). `typing` off (the
 * demonstration, whose rosters are known) draws the list alone.
 * @param {{i: number, name: string, players: any[], onChange: (p: any[]) => void, paste?: string, onPaste?: (t: string) => void,
 *          typing?: boolean, shared?: string[]}} p
 */
export function SquadEditor({ i, name, players, onChange, paste = "", onPaste = () => {}, typing = true, shared = [] }) {
  const v = validateSquad(players);
  const typedNow = parseSquadText(paste);
  const side = i === 0 ? "Home" : "Away";
  const none = players.length === 0;
  const positions = !none && !hasTypedNames(players);
  const crossBad = shared.length > 0;
  const add = () => {
    if (!typedNow.names.length) return;
    // A name typed takes the positions' place (Q5, addNames): positions are not names.
    onChange(addNames(players, typedNow.names));
    onPaste("");
  };
  const count = (
      <h3 style={{ ...S.label(), textTransform: "none", letterSpacing: 0, fontSize: "13px" }} data-testid={`practice-count-${i}`}>
        {none || positions ? `By position: ${side} No. 1 to 11` : `${players.length} of ${MAX_SQUAD} names`}
      </h3>
  );
  return (
    <section style={{ ...S.card(), padding: T.space.sm, gap: T.space.sm }} aria-labelledby={`pm-squad-${i}`} data-testid={`setup-side-${i}`}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: `0 ${T.space.sm}` }}>
        <h2 id={`pm-squad-${i}`} style={S.h2()}>{name}</h2>
        {!typing && count}
      </div>
      {typing && (
        <>
          <p style={S.body()}>
            {`Plays as ${side} No. 1 to 11 unless you add names. Type a name, or paste a list, one name to a line. ${MIN_SQUAD} to ${MAX_SQUAD} names.`}
          </p>
          <textarea value={paste} onChange={(e) => onPaste(e.target.value)}
            data-testid={`practice-paste-${i}`} aria-label={`Paste or type names for ${name}`} rows={3} spellCheck={false} autoComplete="off"
            placeholder={"1. First name\n2. Second name"} style={S.area()}/>
          <Row>
            <button type="button" className="pressBtn" style={S.secondary()} disabled={!typedNow.names.length} data-testid={`practice-add-${i}`} onClick={add}>
              {typedNow.names.length > 1 ? `Add ${typedNow.names.length} names` : "Add name"}
            </button>
            {typedNow.names.length > 0 && <span role="status" style={S.body()}>{typedNow.names.length === 1 ? "1 name found" : `${typedNow.names.length} names found`}</span>}
          </Row>
        </>
      )}
      {typing && count}
      {none && <p style={S.body()} data-testid={`practice-none-${i}`}>{`No names yet. With none, this side plays as ${side} No. 1 to 11.`}</p>}
      {positions && <p style={S.body()} data-testid={`practice-by-position-${i}`}>This side plays by position. Type or paste names above to use names instead.</p>}
      {!none && !positions && (
        <SideList i={i} name={name} players={players} onChange={onChange} repeated={(n) => isRepeated(v, n)}/>
      )}
      {!none && !positions && (v.problems.length > 0 || crossBad) && (
        <div role="status" data-testid={`practice-problems-${i}`} style={{ display: "grid", gap: T.space.xs }}>
          {v.problems.map((x) => <p key={x.code} style={S.note("bad")}>{x.text}</p>)}
          {crossBad && <p style={S.note("bad")}>{`${shared.join(", ")} ${shared.length === 1 ? "is" : "are"} on both sides. Players are told apart by name, so change one (add an initial).`}</p>}
        </div>
      )}
      {v.problems.some((x) => x.code === "duplicate") && (
        <button type="button" className="pressBtn" style={S.secondary()} data-testid={`practice-dedupe-${i}`} onClick={() => onChange(withoutDuplicates(players))}>Remove the repeated names</button>
      )}
    </section>
  );
}

/**
 * A side in its order: the eleven, the twelfth man, the bench, a player to a
 * line. Held and dragged from any of them to any other (ui/dragOrder.jsx), or
 * tapped for the same moves by buttons, and to be taken out.
 */
function SideList({ i, name, players, onChange, repeated }) {
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  // A name is not always his alone here (repeated ones are pointed out, not refused), so a row is known by its place.
  const keyed = players.map((p, k) => ({ p, k, id: `${k}:${p.name}` }));
  const plain = keyed.filter((x) => !x.p.twelfth);
  const groups = { xi: plain.slice(0, 11), twelfth: keyed.filter((x) => x.p.twelfth), bench: plain.slice(11) };
  const at = (id) => keyed.find((x) => x.id === id) ?? null;
  const go = (k, zone, n) => { const next = placeAt(players, k, zone, n), him = players[k]; onChange(next); return `${next.findIndex((p) => p.name === him.name && p.twelfth === (zone === "twelfth"))}:${him.name}`; };
  const drag = useDragOrder({ onDrop: (id, zone, n) => { const x = at(id); if (x) go(x.k, zone, n); }, onTap: setOpen });
  const him = open ? at(open) : null;
  const zone = !him ? "xi" : him.p.twelfth ? "twelfth" : groups.xi.includes(him) ? "xi" : "bench";
  const no = him ? groups[zone].indexOf(him) : -1;
  const row = (x, z, n) => {
    const dup = repeated(x.p.name), tag = z === "xi" ? String(Math.min(11, drag.landing(x.id, z, n) + 1)) : z === "twelfth" ? "12th" : "–";
    const { style, ...rest } = drag.rowProps(x.id, z, n);
    return (
      <li key={x.id} data-testid="practice-squad-row" data-place={tag} {...rest} style={{ display: "flex", alignItems: "center", minHeight: "44px", borderRadius: T.radius.md, cursor: "pointer",
        background: T.surface.interactive, border: `1px solid ${dup ? T.semantic.critical : T.line.normal}`, ...style }}>
        <span aria-hidden="true" style={{ ...T.role.figure.sm, width: "44px", textAlign: "center", color: T.content.secondary, flexShrink: 0 }}>{tag}</span>
        <button type="button" data-testid="practice-squad-name" aria-label={`${x.p.name}, ${z === "xi" ? `number ${n + 1}` : z === "twelfth" ? "twelfth man" : "on the bench"}${dup ? ", name repeated" : ""}. Move or take out`}
          style={{ flex: 1, minWidth: 0, minHeight: "42px", padding: 0, background: "none", border: "none", textAlign: "left", cursor: "inherit", color: T.content.primary,
            fontFamily: T.type.body, fontSize: "16px", lineHeight: 1.2, fontWeight: 600, overflowWrap: "anywhere" }}>
          {x.p.name}{dup && <span style={{ fontSize: "13px", color: T.semantic.criticalText, fontWeight: 400 }}> (name repeated)</span>}
        </button>
        <DragHandle testid="practice-squad-handle" {...drag.handleProps(x.id)}/>
      </li>
    );
  };
  const group = (z, title, empty) => (
    <div {...drag.zoneProps(z)} data-over={drag.over === z || undefined} style={{ display: "grid", gap: "2px", borderRadius: T.radius.md, outline: drag.dragging && drag.over === z && z !== "xi" ? `2px dashed ${T.content.secondary}` : "none" }}>
      {title && <p id={`pm-${z}-${i}`} style={{ ...S.body(), fontSize: "13px", paddingTop: "6px" }}>{title}</p>}
      <ul aria-label={z === "xi" ? `${name}, in batting order` : title} style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "2px", minHeight: groups[z].length ? undefined : "44px" }}>
        {groups[z].map((x, n) => row(x, z, n))}
        {!groups[z].length && <li style={{ ...S.body(), display: "flex", alignItems: "center", minHeight: "42px", paddingLeft: "44px", border: `1px dashed ${T.line.strong}`, borderRadius: T.radius.md }}>{empty}</li>}
      </ul>
    </div>
  );
  return (
    <div data-testid={`practice-squad-${i}`} style={{ display: "grid", gap: "2px" }}>
      <style>{dragCss()}</style>
      {group("xi")}
      {group("twelfth", "Twelfth man", "None. Drag a player here, or tap him.")}
      {(groups.bench.length > 0 || drag.dragging) && group("bench", "On the bench", "Nobody")}
      {him && (
        <Sheet title={him.p.name} onClose={() => setOpen(null)}>
          <MoveButtons place={zone === "xi" ? `Number ${no + 1} for ${name}.` : zone === "twelfth" ? `Twelfth man for ${name}.` : `On the bench for ${name}.`}
            count={Math.min(11, plain.length + (zone === "twelfth" ? 1 : 0))} no={zone === "xi" ? no + 1 : null}
            onUp={zone === "xi" && no > 0 ? () => setOpen(go(him.k, "xi", no - 1)) : zone === "bench" ? () => setOpen(no > 0 ? go(him.k, "bench", no - 1) : go(him.k, "xi", 10)) : null}
            onDown={zone === "xi" && (no < groups.xi.length - 1) ? () => setOpen(go(him.k, "xi", no + 1)) : zone === "bench" && no < groups.bench.length - 1 ? () => setOpen(go(him.k, "bench", no + 1)) : null}
            onPlace={(n) => setOpen(go(him.k, "xi", n - 1))}>
            <button type="button" className="pressBtn" data-testid="move-twelfth" aria-pressed={him.p.twelfth} onClick={() => { onChange(him.p.twelfth ? toggleTwelfth(players, him.k) : placeAt(players, him.k, "twelfth", 0)); setOpen(null); }} style={S.secondary()}>{him.p.twelfth ? "Not twelfth man" : "Twelfth man"}</button>
            <button type="button" className="pressBtn" data-testid="move-out" onClick={() => { onChange(removeAt(players, him.k)); setOpen(null); }} style={{ ...S.secondary(), color: T.semantic.criticalText }}>Take out of the side</button>
          </MoveButtons>
        </Sheet>
      )}
    </div>
  );
}

/** Is this side ready to go on: no names (it plays by position), positions, or a valid list. @param {any[]} players */
export const sideReady = (players) => players.length === 0 || !hasTypedNames(players) || validateSquad(players).ok;

/** The most recent match on this phone a setup can be filled from, or null. */
async function lastMatchHere() {
  const [practice, pilot] = await Promise.all([listPractice().catch(() => []), listPilot().catch(() => [])]);
  return lastMatchOf([...practice, ...pilot])?.meta ?? null;
}

/**
 * The Practice or Pilot Match setup: the four steps (lib/matchSetup.js),
 * the match, the sides, the toss and the openers.
 * @param {{onStart: (cfg: any, record: any) => void, onCancel: () => void, pilot?: any}} props
 *   `onStart` is the scorer's: it opens the pad on `cfg` and keeps `record`.
 *   `pilot` is phase 2's status for this account (lib/pilot.js pilotStatus):
 *   {sync, granted, names}, or null when nothing is known.
 */
export function PracticeSetup({ onStart, onCancel, pilot = null }) {
  const [draft, setDraft] = useState(blankDraft);
  const [ready, setReady] = useState(false);
  const [picked, setPicked] = useState(false);
  const [geo, setGeo] = useState({ status: "idle" });
  // The weather hint: idle (no position yet), loading, ok, or unavailable. It
  // never stands between the scorer and Next.
  const [wx, setWx] = useState(/** @type {"idle" | "loading" | "ok" | "unavailable"} */ ("idle"));
  const [wxTry, setWxTry] = useState(0);
  const [paste, setPaste] = useState(["", ""]);
  // The last match on this phone, for "Same as last match" (glossary item 8).
  const [last, setLast] = useState(/** @type {any} */ (null));
  const [filled, setFilled] = useState(/** @type {"" | "practice" | "pilot" | "names"} */ (""));
  const started = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // The draft is the setup so far, kept after every change so a closed tab or
  // a dead battery loses nothing, and reopened on its step. A blank one is not kept.
  useEffect(() => {
    let off = false;
    loadDraft().then((d) => { if (off) return; if (d) { setDraft({ ...blankDraft(), ...d }); setPicked(hasContent(d)); } setReady(true); });
    lastMatchHere().then((r) => { if (!off) setLast(r); }).catch(() => {});
    return () => { off = true; };
  }, []);
  useEffect(() => {
    if (!ready || started.current) return;
    if (hasContent(draft)) saveDraft(draft); else clearDraft();
  }, [draft, ready]);

  const up = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setTeam = (i, patch) => setDraft((d) => ({ ...d, teams: d.teams.map((t, k) => (k === i ? { ...t, ...patch } : t)) }));
  // An edit keeps the side's fromLast: the names it came back with are still there (lib/matchSetup.js).
  const setSquad = (i, players) => setDraft((d) => ({ ...d, squads: d.squads.map((s, k) => (k === i ? players : s)) }));
  const step = Math.min(Math.max(draft.step | 0, 0), SETUP_STEPS.length - 1);
  const go = (n) => up({ step: n });

  const names = draft.teams.map(practiceTeamName);
  const lat = draft.venue?.lat, lon = draft.venue?.lon;
  // Fetched once a position exists (and again only for "Try again"): the
  // position, rounded to two places, is all that leaves the phone. A capture
  // already kept in the draft is not asked for twice.
  const observation = draft.weather?.observation ?? null;
  const haveHint = useRef(false);
  haveHint.current = observation?.source === WEATHER_SOURCE;
  // The place the kept hint was read for. If the position changes, the hint
  // belongs to the old ground and is dropped, never left standing under the new
  // one (GA-I18); a hint reloaded from the saved draft is taken to be its own.
  const hintAt = useRef(/** @type {string | null} */ (null));
  useEffect(() => {
    let off = false;
    if (!ready || typeof lat !== "number" || typeof lon !== "number") { setWx("idle"); return undefined; }
    const here = `${roundedCoord(lat)},${roundedCoord(lon)}`;
    if (haveHint.current) {
      if (hintAt.current == null || hintAt.current === here) { hintAt.current = here; setWx("ok"); return undefined; }
      hintAt.current = null;
      setDraft((d) => ({ ...d, weather: dropHint(d.weather) }));
    }
    setWx("loading");
    fetchWeather(lat, lon).then((r) => {
      if (off) return;
      if (r.status === "ok") { hintAt.current = here; setDraft((d) => ({ ...d, weather: applyHint(d.weather, r.hint) })); }
      setWx(r.status);
    });
    return () => { off = true; };
  }, [ready, lat, lon, wxTry]);

  const findMe = async () => {
    if (geo.status === "finding") return;
    setGeo({ status: "finding" });
    const r = await locate();
    if (!mounted.current) return;
    if (r.status === "ok") setDraft((d) => ({ ...d, venue: { ...d.venue, lat: r.lat, lon: r.lon, accuracy_m: r.accuracy_m } }));
    setGeo(r);
  };
  const GEO_WORDS = {
    finding: "Finding this phone's position…",
    ok: `Position kept on this phone${geo.accuracy_m ? ` (about ${geo.accuracy_m} m)` : ""}. Type the ground's name if you want one on the card.`,
    denied: "This page may not use the phone's location. Type the venue instead.",
    slow: "The position is taking too long. Type the venue instead, or try again.",
    unavailable: "The phone could not find its position. Type the venue instead, or try again.",
    unsupported: "This phone cannot give its position here. Type the venue instead.",
  };

  const overs = oversOf(draft.overs);
  const teamsOk = teamProblems(draft.teams[0]).length === 0 && teamProblems(draft.teams[1]).length === 0 && !sameTeam(draft.teams[0], draft.teams[1]);
  const teamsWhy = teamProblems(draft.teams[0]).length ? `First side: ${teamProblems(draft.teams[0])[0]}`
    : teamProblems(draft.teams[1]).length ? `Second side: ${teamProblems(draft.teams[1])[0]}`
    : sameTeam(draft.teams[0], draft.teams[1]) ? "The two sides have the same name. Change the school, the age division or the class of one." : null;
  const shared = sharedNames(draft.squads[0], draft.squads[1]);
  const sidesOk = sideReady(draft.squads[0]) && sideReady(draft.squads[1]) && shared.length === 0;

  const first = firstIndex(draft);
  // Phase 2: offered only to a granted account with phase 2 on; chosen live
  // by default then (§3.5). Otherwise this is a Practice Match, as ever.
  const offerLive = mayOfferLive(pilot);
  const live = offerLive && (draft.mode ?? "pilot") === "pilot";
  // Q5 (13 Nov 2026): the names may be skipped, and a side with none plays
  // by position ("Home No. 3"). The first side typed is Home.
  const sideOf = (/** @type {number} */ i) => (i === 0 ? "home" : "away");
  const typedAny = hasTypedNames(draft.squads[0]) || hasTypedNames(draft.squads[1]);
  // The sides' Next: a side left with no names plays by position.
  const toToss = () => setDraft((d) => ({ ...d, step: 2, squads: d.squads.map((sq, k) => (sq.length ? sq : positionSquad(sideOf(k)))) }));
  const confirmOpeners = (opener1, opener2, openBowler) => {
    if (started.current) return;
    started.current = true;
    if (live) {
      const id = newPilotId();
      // Belt and braces: a side still holding last time's names, unchosen,
      // sends none of them (chosenNamesOnly), whatever the screens did.
      const slots = chosenNamesOnly(pilotSlots(draft), draft);
      // The notice the scorer read said whether the names go (§3.6): they
      // go only if it said so, and only while the server says they may. A
      // match by position has no name, and the scorer who skipped the
      // names read no notice: its sides go as Home and Away (createBody).
      // Last time's names are here only if he tapped "Add last time's names"
      // under that notice (question 4): never brought back unasked.
      onStart(pilotCfg(draft, { id, opener1, opener2, openBowler }, slots), pilotRecord(draft, id, slots, Date.now(), { namesMayGo: pilot?.names === true && slots.names }));
      return;
    }
    const id = newPracticeId();
    onStart(practiceCfg(draft, { id, opener1, opener2, openBowler }), practiceRecord(draft, id));
  };

  // "Same as last match": steps 1 and 2 from the last match on this phone,
  // never the toss or the openers. A Pilot Match comes back by position. The
  // mode is fixed as drawn when tapped, so a pilot status arriving late does
  // not turn a Practice Match full of last time's names into a live one.
  const fillFromLast = () => {
    if (!last) return;
    setDraft((d) => fillSameAsLast(d, last, { live }));
    setPaste(["", ""]);
    setFilled(live ? "pilot" : "practice");
  };
  const putLastNames = () => {
    if (!last) return;
    setDraft((d) => addLastNames(d, last));
    setFilled("names");
  };
  // Live, however it became so (the scorer's tap, or the status arriving):
  // a side whose names came back on their own goes back to positions, so no
  // name nobody chose under the notice is ever sent.
  const unchosen = fromLastOf(draft).some(Boolean);
  useEffect(() => {
    if (!live || !unchosen) return;
    setDraft(unchosenToPositions);
    setFilled((f) => (f === "practice" ? "pilot" : f));
  }, [live, unchosen]);
  const chooseLive = () => setDraft((d) => unchosenToPositions({ ...d, mode: "pilot" }));
  const offerLastNames = live && !!last && lastHasNames(last) && !typedAny;

  if (!ready) return <PracticePage title="Practice Match" onBack={onCancel}><p style={S.body()}>Opening…</p></PracticePage>;

  return (
    <PracticePage title={live ? "Pilot Match" : "Practice Match"} sub={stepLine(step)}
      onBack={step === 0 ? onCancel : () => go(step - 1)} backLabel={step === 0 ? "Back" : backWords(step - 1)} pilot={live}>
      <SetupSteps at={step} onGo={go}/>
      {step === 0 && picked && (
        <div style={S.card()} data-testid="practice-draft-note">
          <p style={S.body()}>Picked up where you left off. Nothing was sent anywhere.</p>
          <button type="button" className="pressBtn" style={S.secondary()} data-testid="practice-draft-discard"
            onClick={() => { setDraft(blankDraft()); setPaste(["", ""]); setPicked(false); setFilled(""); clearDraft(); }}>Start again, clear it</button>
        </div>
      )}

      {step === 0 && (
        <>
          {/* Asked once, before the first name is typed (§3.5). */}
          {offerLive && (
            <section style={S.card()} aria-labelledby="pm-where" data-testid="pilot-choice">
              <h2 id="pm-where" style={S.h2()}>Where this match goes</h2>
              <div role="radiogroup" aria-labelledby="pm-where" style={{ display: "grid", gap: T.space.sm }}>
                <Pick testid="pilot-choice-live" on={live} onClick={chooseLive}>{PILOT_WORDS.sendLive}</Pick>
                <Pick testid="pilot-choice-phone" on={!live} onClick={() => up({ mode: "practice" })}>{PILOT_WORDS.keepHere}</Pick>
              </div>
            </section>
          )}
          {pilot?.sync && !pilot?.granted && (
            <p role="status" data-testid="pilot-not-granted" style={S.note()}>{PILOT_WORDS.notGranted}</p>
          )}
          {last && (
            <section style={S.card()} aria-labelledby="pm-last" data-testid="setup-last">
              <h2 id="pm-last" style={S.h2()}>Same as last match</h2>
              <p style={S.body()} data-testid="setup-last-words">
                {`${lastMatchWords(last)}. The sides, the overs and the players; the toss and the openers are asked again.${live ? " A Pilot Match brings its players back by position." : ""}`}
              </p>
              <button type="button" className="pressBtn" style={S.secondary()} data-testid="setup-same-as-last" onClick={fillFromLast}>Same as last match</button>
              {filled === "practice" || filled === "pilot" ? (
                <p role="status" data-testid="setup-same-said" style={S.note("ok")}>
                  {filled === "pilot" ? "Filled in from your last match, the players by position. Their names are one tap away on the next step." : "Filled in from your last match. Check it, then go on."}
                </p>
              ) : null}
            </section>
          )}
          {[0, 1].map((i) => (
            <section key={i} style={S.card()} aria-labelledby={`pm-team-${i}`}>
              <h2 id={`pm-team-${i}`} style={S.h2()}>{i === 0 ? "First side" : "Second side"}</h2>
              <Field label="School">
                <input value={draft.teams[i].school} onChange={(e) => setTeam(i, { school: e.target.value.slice(0, 60) })}
                  data-testid={`practice-school-${i}`} autoComplete="off" aria-label={`${i === 0 ? "First" : "Second"} side school`} placeholder="School" style={S.field()}/>
              </Field>
              <Field label="Age division">
                <select value={draft.teams[i].division} onChange={(e) => setTeam(i, { division: e.target.value })}
                  data-testid={`practice-division-${i}`} aria-label={`${i === 0 ? "First" : "Second"} side age division`} style={S.field()}>
                  <option value="">Choose&hellip;</option>
                  {DIVISIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </Field>
              <div role="radiogroup" aria-label={`${i === 0 ? "First" : "Second"} side class`} style={{ display: "grid", gap: T.space.xs }}>
                <span style={S.label()}>Class</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
                  {CLASSES.map((c) => (
                    <Pick key={c} testid={`practice-class-${i}-${c.replace(/\s+/g, "")}`} on={draft.teams[i].cls === c} onClick={() => setTeam(i, { cls: c })}>{c}</Pick>
                  ))}
                </div>
              </div>
              <p data-testid={`practice-teamname-${i}`} style={{ ...S.body(), color: T.content.primary }}>
                Shown as <strong>{practiceTeamName(draft.teams[i]) || "—"}</strong>
              </p>
            </section>
          ))}
          {teamsWhy && <p role="status" style={S.note("bad")}>{teamsWhy}</p>}

          <section style={S.card()} aria-labelledby="pm-overs">
            <h2 id="pm-overs" style={S.h2()}>Overs per innings</h2>
            <div role="radiogroup" aria-labelledby="pm-overs" style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
              {OVERS_PRESETS.map((n) => (
                <Pick key={n} testid={`practice-overs-${n}`} on={!draft.oversCustom && draft.overs === n}
                  onClick={() => up({ oversCustom: false, overs: n, oversText: String(n) })}>{n}</Pick>
              ))}
              <Pick testid="practice-overs-custom" on={!!draft.oversCustom} onClick={() => up({ oversCustom: true, overs: oversOf(draft.oversText) })}>Custom</Pick>
            </div>
            {draft.oversCustom && (
              <Field label="Overs per innings">
                <input value={draft.oversText} inputMode="numeric" autoComplete="off" data-testid="practice-overs-input"
                  aria-label="Overs per innings" aria-invalid={overs == null}
                  onChange={(e) => up({ oversText: e.target.value, overs: oversOf(e.target.value) })} style={S.field()}/>
                {overs == null && <span role="alert" style={{ ...S.body(), color: T.semantic.criticalText }}>{`A whole number from 1 to ${MAX_OVERS}.`}</span>}
              </Field>
            )}
          </section>

          <section style={S.card()} aria-labelledby="pm-venue">
            <h2 id="pm-venue" style={S.h2()}>Where</h2>
            <button type="button" className="pressBtn" data-testid="practice-locate" onClick={findMe} disabled={geo.status === "finding"}
              style={{ ...S.secondary(), display: "inline-flex", alignItems: "center", justifyContent: "center", gap: T.space.sm, width: "100%" }}>
              <Icon name="map-pin"/>{lat != null ? "Use my location again" : "Use my location"}
            </button>
            {GEO_WORDS[geo.status] && <p role="status" data-testid="practice-geo" style={S.note(geo.status === "ok" || geo.status === "finding" ? "ok" : "bad")}>{GEO_WORDS[geo.status]}</p>}
            <Field label="Venue name">
              <input value={draft.venue.name} onChange={(e) => up({ venue: { ...draft.venue, name: e.target.value.slice(0, 80) } })}
                data-testid="practice-venue" autoComplete="off" aria-label="Venue name" placeholder="The ground, if you want it on the card" style={S.field()}/>
            </Field>
          </section>

          <section style={S.card()} aria-labelledby="pm-weather">
            <h2 id="pm-weather" style={S.h2()}>Weather now</h2>
            <p style={S.body()}>What you can see, if you want it recorded. Tap again to clear.</p>
            <div role="group" aria-labelledby="pm-weather" style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
              {WEATHER_CONDITIONS.map((c) => (
                <Pick key={c.id} pressed testid={`practice-weather-${c.id}`} on={draft.weather.condition === c.id}
                  onClick={() => up({ weather: chooseCondition(draft.weather, c.id) })}>{c.label}</Pick>
              ))}
            </div>
            <div role="group" aria-label="Playable or not" style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
              <Pick pressed testid="practice-playable" on={draft.weather.playable !== false} onClick={() => up({ weather: { ...draft.weather, playable: true } })}>Playable</Pick>
              <Pick pressed testid="practice-not-playable" on={draft.weather.playable === false} onClick={() => up({ weather: { ...draft.weather, playable: false } })}>Not playable</Pick>
            </div>
            {wx === "loading" && <p role="status" data-testid="practice-weather-loading" style={S.note("ok")}>Checking the weather…</p>}
            {wx === "unavailable" && (
              <div data-testid="practice-weather-unavailable" style={{ display: "grid", gap: T.space.sm }}>
                <p role="status" style={S.note("bad")}>{WEATHER_UNAVAILABLE}. Tap what you can see instead.</p>
                <button type="button" className="pressBtn" style={S.secondary()} data-testid="practice-weather-retry" onClick={() => setWxTry((n) => n + 1)}>Try the weather again</button>
              </div>
            )}
            {observation?.source === WEATHER_SOURCE && (
              <p data-testid="practice-weather-hint" style={S.note("ok")}>
                {hintLine(observationWords(observation), observation.attribution || WEATHER_ATTRIBUTION, { observed_at: observation.captured_at })}{observation.edited_by_scorer ? " The condition is yours." : ""}
              </p>
            )}
          </section>

          <WhatToRecord value={draft.captureProfile} onChange={(captureProfile) => up({ captureProfile })}/>

          <button type="button" className="pressBtn" style={S.primary(overs != null && teamsOk)} disabled={overs == null || !teamsOk} data-testid="practice-next" onClick={() => go(1)}>{NEXT_WORDS.match}</button>
        </>
      )}

      {step === 1 && (
        <>
          {/* §3.6: above the first name field, before any name exists. */}
          {live && (
            <p role="note" data-testid="pilot-notice" style={S.note()}>{pilot?.names ? PILOT_WORDS.notice : PILOT_WORDS.noticeNamesHere}</p>
          )}
          {/* Question 4: last time's names come back to a Pilot Match only by this tap, under the notice. */}
          {offerLastNames && (
            <button type="button" className="pressBtn" style={S.secondary()} data-testid="setup-last-names" onClick={putLastNames}>Add last time&apos;s names</button>
          )}
          {filled === "names" && <p role="status" data-testid="setup-last-names-said" style={S.note("ok")}>Last time&apos;s names are back. Change any before you go on.</p>}
          {/* Q5: no names needed. */}
          {!typedAny && (
            <p data-testid="practice-positions-note" style={S.note()}>
              {`No names needed: the pad shows each player by position. ${names[0] || "The first side"} is Home No. 1 to 11, ${names[1] || "the second"} Away No. 1 to 11.`}
            </p>
          )}
          {[0, 1].map((i) => (
            <SquadEditor key={i} i={i} name={names[i]} players={draft.squads[i]} onChange={(p) => setSquad(i, p)}
              paste={paste[i]} onPaste={(t) => setPaste((p) => p.map((x, k) => (k === i ? t : x)))} shared={i === 1 ? shared : []}/>
          ))}
          <button type="button" className="pressBtn" style={S.primary(sidesOk)} disabled={!sidesOk} data-testid="practice-next" onClick={toToss}>{NEXT_WORDS.sides}</button>
        </>
      )}

      {step === 2 && (
        <SetupToss home={names[0]} away={names[1]} toss={draft.toss} bat={draft.bat}
          onChange={(t) => up(t)} onConfirm={() => firstIndex(draft) != null && go(3)}/>
      )}

      {step === 3 && first != null && (() => {
        const squads = playingSquads(draft.squads);
        return (
          <OpenersStep key={first}
            batName={names[first]} bowlName={names[1 - first]}
            batters={lineUp(squads[first]).xi} bowlers={lineUp(squads[1 - first]).xi}
            onStart={confirmOpeners}/>
        );
      })()}
      {step === 3 && first == null && (
        <p role="status" style={S.note("bad")} data-testid="setup-toss-missing">The toss is not answered yet. Go back to the toss.</p>
      )}
    </PracticePage>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  The list
// ═══════════════════════════════════════════════════════════════════

const scoreLine = (l) => `${l.team} ${l.runs}/${l.wickets} (${Math.floor(l.balls / 6)}.${l.balls % 6} ov)`;

/**
 * Every practice match on this phone. Deleting is two taps on the page itself
 * (a question and a button, not the browser's confirm()); it removes the names,
 * the teams, the weather and every ball, and says so when it has.
 * @param {{onBack: () => void, onResume: (id: string) => void}} props
 */
export function PracticeList({ onBack, onResume }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [ask, setAsk] = useState(/** @type {string | null} */ (null));   // an id, or "all"
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmRef = useRef(null);

  const refresh = async () => { setRows(await listPractice()); };
  useEffect(() => { let off = false; listPractice().then((r) => { if (!off) setRows(r); }); return () => { off = true; }; }, []);
  useEffect(() => { if (ask) confirmRef.current?.focus(); }, [ask]);

  const removeOne = async (id) => {
    setBusy(true);
    const clean = await deletePractice(id);
    setAsk(null); setBusy(false);
    setSaid(clean ? "Deleted. Nothing of that match is left on this phone." : "Deleted, but something could not be removed. Try again.");
    await refresh();
  };
  const removeAll = async () => {
    setBusy(true);
    const r = await deleteAllPractice();
    setAsk(null); setBusy(false);
    setSaid(r.left === 0 ? "Deleted. No practice match, name or weather record is left on this phone." : "Some of it could not be removed. Try again.");
    await refresh();
  };
  const save = async (id) => {
    const [meta, log] = await Promise.all([loadPractice(id), loadMatch(id)]);
    if (!meta && !log) return;
    saveTextFile(scorecardText(meta, log?.events), scorecardFileName(meta));
    setSaid("The scorecard was handed to your browser to save. It has the names in it.");
  };

  return (
    <PracticePage title="Practice Matches" onBack={onBack} backLabel="Back">
      <p style={S.body()}>Matches you scored to try things out. They are kept on this phone only, and are in no fixture list, table or statistic.</p>
      {said && <p role="status" data-testid="practice-said" style={S.note("ok")}>{said}</p>}
      {rows == null && <p style={S.body()}>Looking…</p>}
      {rows && rows.length === 0 && <p data-testid="practice-empty" style={S.card()}>No practice matches on this phone.</p>}
      {rows && rows.map((r) => (
        <section key={r.id} data-testid="practice-row" style={S.card()} aria-label={r.title}>
          <h2 style={S.h2()}>{r.title}</h2>
          <p style={S.body()}>
            {r.lines.length ? r.lines.map(scoreLine).join(" · ") : "Nothing scored yet"}
          </p>
          <p style={S.body()}>
            {r.complete ? "Finished" : "In progress"}{r.venue ? ` · ${r.venue}` : ""}
            {" · "}<span data-testid="practice-row-saved">last saved {savedWords(r.savedAt)}</span>
          </p>
          {ask === r.id ? (
            <div role="group" aria-label="Confirm delete" data-testid="practice-confirm" style={{ ...S.note("bad"), display: "grid", gap: T.space.sm }}>
              <p style={{ ...S.body(), color: T.content.primary }}>Delete this match? Its names, teams, weather and every ball are removed from this phone. This cannot be undone.</p>
              <Row>
                <button ref={confirmRef} type="button" className="pressBtn" style={S.dangerSolid()} disabled={busy} data-testid="practice-confirm-delete" onClick={() => removeOne(r.id)}>Delete this match</button>
                <button type="button" className="pressBtn" style={S.secondary()} onClick={() => setAsk(null)}>Keep it</button>
              </Row>
            </div>
          ) : (
            <Row>
              <button type="button" className="pressBtn" style={{ ...S.secondary(), background: T.content.primary, color: T.surface.base, border: "none" }}
                data-testid="practice-resume-row" onClick={() => onResume(r.id)}>{r.complete ? "Open" : "Resume"}</button>
              <button type="button" className="pressBtn" style={S.secondary()} data-testid="practice-export" onClick={() => save(r.id)}>Save scorecard</button>
              <button type="button" className="pressBtn" style={S.danger()} data-testid="practice-delete" onClick={() => { setSaid(""); setAsk(r.id); }}>Delete</button>
            </Row>
          )}
        </section>
      ))}
      {rows && rows.length > 0 && (
        <section style={S.card()} aria-label="Delete all practice matches">
          {ask === "all" ? (
            <div role="group" aria-label="Confirm delete all" data-testid="practice-confirm-all" style={{ display: "grid", gap: T.space.sm }}>
              <p style={{ ...S.body(), color: T.content.primary }}>
                {`Delete all ${rows.length} practice ${rows.length === 1 ? "match" : "matches"}? Every name, team, weather record and ball is removed from this phone. This cannot be undone.`}
              </p>
              <Row>
                <button ref={confirmRef} type="button" className="pressBtn" style={S.dangerSolid()} disabled={busy} data-testid="practice-confirm-delete-all" onClick={removeAll}>Delete all practice matches</button>
                <button type="button" className="pressBtn" style={S.secondary()} onClick={() => setAsk(null)}>Keep them</button>
              </Row>
            </div>
          ) : (
            <button type="button" className="pressBtn" style={S.danger()} data-testid="practice-delete-all" onClick={() => { setSaid(""); setAsk("all"); }}>Delete all practice matches</button>
          )}
        </section>
      )}
    </PracticePage>
  );
}

// ═══════════════════════════════════════════════════════════════════
//  The weather, mid-match
// ═══════════════════════════════════════════════════════════════════

/**
 * The scorer's own look at the sky, with the over and ball it was seen at. A
 * "weather change" is a line in the practice record (lib/practice.js
 * weatherChange); it never touches the ball log.
 * @param {{record: any, innings: number, balls: number, position: {lat: number, lon: number} | null,
 *          onSave: (change: any) => void, onClose: () => void}} props
 */
export function PracticeWeatherSheet({ record, innings, balls, position, onSave, onClose }) {
  const [condition, setCondition] = useState(/** @type {string | null} */ (null));
  const [playable, setPlayable] = useState(/** @type {boolean | null} */ (null));
  const [note, setNote] = useState("");
  const [hint, setHint] = useState(null);
  const lat = position?.lat, lon = position?.lon;
  useEffect(() => {
    let off = false;
    if (typeof lat !== "number" || typeof lon !== "number") return undefined;
    fetchWeather(lat, lon).then((r) => { if (!off && r.status === "ok") setHint(r.hint); });
    return () => { off = true; };
  }, [lat, lon]);
  const changes = record?.weather_changes ?? [];
  const start = record?.match_weather;
  const can = condition != null || playable != null || note.trim() !== "";
  const at = `${Math.floor(balls / 6)}.${balls % 6}`;
  return (
    <Sheet title="Weather" onClose={onClose}>
      <div style={{ display: "grid", gap: T.space.md, paddingTop: T.space.sm }} data-testid="practice-weather-sheet">
        <PracticeLabel compact/>
        <p style={S.body()}>{`What has it become? It is recorded at ${at} overs of innings ${innings + 1}. Your own look at the sky is the record.`}</p>
        <div role="group" aria-label="Weather" style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
          {WEATHER_CONDITIONS.map((c) => (
            <Pick pressed key={c.id} testid={`pw-${c.id}`} on={condition === c.id} onClick={() => setCondition(condition === c.id ? null : c.id)}>{c.label}</Pick>
          ))}
        </div>
        <div role="group" aria-label="Playable or not" style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
          <Pick pressed testid="pw-playable" on={playable === true} onClick={() => setPlayable(playable === true ? null : true)}>Playable</Pick>
          <Pick pressed testid="pw-not-playable" on={playable === false} onClick={() => setPlayable(playable === false ? null : false)}>Not playable</Pick>
        </div>
        <Field label="A note, if you want one">
          <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 140))} data-testid="pw-note" aria-label="Weather note" autoComplete="off"
            placeholder="Rain stopped play" style={S.field()}/>
        </Field>
        {hint && <p data-testid="practice-weather-hint" style={S.note("ok")}>{hintLine(observationWords({ conditions: hint.condition, temperature_c: hint.temp_c, wind_kph: hint.wind_kph, wind_dir: hint.wind_dir, precip_probability_pct: hint.rain_chance_pct }), hint.attribution, hint)}</p>}
        <button type="button" className="pressBtn" style={S.primary(can)} disabled={!can} data-testid="pw-save"
          onClick={() => onSave(weatherChange({ condition, playable, innings, balls, note }))}>Record this weather change</button>
        {(start || changes.length > 0) && (
          <div data-testid="pw-history" style={{ display: "grid", gap: T.space.xs }}>
            <h3 style={S.label()}>So far</h3>
            {start && <p data-testid="pw-start" style={S.body()}>{`At the start: ${weatherStartWords(record) ?? "not recorded"}`}</p>}
            {changes.map((c) => <p key={c.id} style={S.body()}>{weatherChangeWords(c)}</p>)}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** What the engine adds to the record when a weather change is saved. */
export function withWeatherChange(record, change) {
  const start = record.match_weather ?? (change.condition ? weatherRecord({ condition: change.condition, playable: change.playable }) : null);
  return { ...record, match_weather: start, weather_changes: [...(record.weather_changes ?? []), change] };
}
