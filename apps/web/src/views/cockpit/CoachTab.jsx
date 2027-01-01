import { backWords } from "../../lib/injury.js";
import { Suspense, useMemo, useRef, useState } from "react";
import { lazyAgain } from "../../lib/lazyAgain.jsx";
import { T } from "../../design/tokens.js";
import { isOff, useFeatures, useNav } from "../../lib/features.js";
import { roleGrants } from "@scrbrd/policy/roles";
import { handToSkills, pointerOfCard } from "../../lib/coachingPoint.js";
import { batHandOf, bowlingLimit } from "@scrbrd/scoring";
import { boardInnings, sidesOf, teamOf } from "../../lib/matchCentre.js";
import { matchChaseOf, standingOf } from "../../lib/superOver.js";
import { bandLine, bandOfTeam, bowlerRows, matchupTypes, matchupWords, notYetBowled, overStory, pitchWords, sheetOf } from "../../lib/captain.js";
import {
  busOf, limitWords, liftCounts, ourInnings, saDay, saysHurt, saTime, shortDate, sideFoot, sideRows, spellLines, weatherWords, weekOrder, weekRows,
} from "../../lib/cockpit.js";
import { LOAD_NEEDS_STATUS, dayLimitOf, limitChips, restrictedWords, weekCount } from "../../lib/loadChip.js";
import { clockWords } from "../../lib/corrections.js";
import { useOnline } from "../../lib/useOnline.js";
import { LoadChip, LoadSentence } from "../../ui/loadChip.jsx";
import { MATCHUP_FLOOR } from "../../lib/signals.js";
import { observedStamp } from "../../lib/weatherStamp.js";
import { humanDay, humanWhen } from "../../lib/format.js";
import { Board } from "../../ui/board.jsx";
import { ScorersLine, useScorers } from "../../ui/scorersLine.jsx";
import { atThisRate, boardFromInnings } from "../../scorer/boardData.js";
import { bowlerCapWords, conditionsWords } from "../../scorer/conditionsLine.jsx";
import { WagonAnalysisPanel } from "../../scorer/wagonAnalysisPanel.jsx";
import { HeldShots } from "../../ui/heldShots.jsx";
import { handsBatted, InningsAreas } from "../../ui/charts/fieldAreas.jsx";
import { heldIn } from "../../lib/shotsHeld.js";
import { ErrorBoundary } from "../../ui/ErrorBoundary.jsx";
import { Panel, Quiet } from "../matchcentre/bits.jsx";
import { OppositionDossier } from "../dossier.jsx";
import { FeedDrawer } from "./FeedDrawer.jsx";
import { PickSide } from "./PickSide.jsx";
import { ThePlan } from "./ThePlan.jsx";
import { saDate } from "../../lib/saTime.js";
import { useBowlerDay, useCockpit, useFeed } from "./useCockpit.js";
import { Sourced, ballsLine, shotsCaptured } from "../../ui/sourced.jsx";

// Hurt, off the field (db/226): its own chunk, on the day, for whoever picks the side and its assistant coach (db/235).
const HurtOff = lazyAgain(() => import("./HurtOff.jsx"));

/**
 * THE COACH TAB (SCRBRD-136 phase A; docs/design/SCRBRD-136-137_coach_cockpit_and_feed.md
 * §3): the Match Centre for the coach, in the order of his Saturday.
 *
 * ONE TAB, DRAWN BY WHAT THE MATCH HAS. Before the first ball: the day, the
 * side, our bowlers' week, the opposition while its window is open (P1 to P4).
 * While it is played: the Board, our bowlers with the cap's own words, the
 * over strip and the phases, and where the runs went (P5 to P8). After it:
 * the spells as the log recorded them, and our batters against pace and
 * spin (P9).
 *
 * EVERY PANEL CHECKS ITS OWN CAPABILITY (`staff.panels`, from lib/cockpit.js
 * cockpitGate), never a job title: an assistant coach sees what the head coach
 * sees but the selection; a team manager sees the side and the bus and no load;
 * a physio sees the load and no selection. The server's reads decide what
 * comes back; a panel the grant does not reach is not drawn.
 *
 * WHAT IT NEVER DRAWS (§3.7): the nature of an injury, or any reason an absence
 * was given (D4: restricted, and back on a date, is the status tier); a
 * wellness check-in, flag or dot (D5); a guideline's basis (D6); the ratio
 * behind a load word (D7: the word, and one fixed sentence); a win chance, a
 * pressure number, a threat level; another school's child beyond the
 * dossier's own window; and, from a lift, only a head count (D10).
 */

/** @param {{label: string, children: any, testid: string, wide?: boolean}} p */
function Part({ label, children, testid, wide = false }) {
  return (
    <div style={wide ? { gridColumn: "1 / -1", minWidth: 0 } : { minWidth: 0 }}>
      <Panel testid={testid}>
        <div style={{ padding: `${T.space.md} ${T.space.lg}`, display: "grid", gap: T.space.sm }}>
          <h2 style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>{label}</h2>
          {children}
        </div>
      </Panel>
    </div>
  );
}

const body = () => ({ ...T.role.body, color: T.content.primary, margin: 0 });
const quiet = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 });
const fig = () => ({ ...T.role.figure.sm, fontSize: "14px", color: T.content.primary });
const btn = () => ({ minHeight: "44px", padding: `0 ${T.space.lg}`, background: "transparent", color: T.content.primary,
  border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill, cursor: "pointer", fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 });

/** A panel's line when its read did not answer: said, never a blank that reads as "nothing". */
const Unread = ({ what }) => <p style={quiet()}>Couldn't load {String(what).toLowerCase()} just now. That doesn't mean there is nothing.</p>;

export function CoachTab({ match, role, innings, result, commentary, overs, phone, staff, terms, shownRuns, venueLine, eventCount, initialDrawer = false, initialHurt = null, events = null, weather = null,
  head = null, okAt = null, log = null, setTab = null, onNav = null, onNavProfile = null, onOpenDuties = null, shots = null }) {
  const gate = staff;
  const panels = gate.panels;
  const sides = sidesOf(match);
  // What the live reads are asked again on: the log's head seq where it is known (GA-I27 §4.1), else its length.
  const grown = head ?? eventCount;
  const cockpit = useCockpit({ match, gate, lifts: true, matchups: true, seen: grown });
  const { reads, marks, loading } = cockpit;
  const played = innings.length > 0;
  const decided = match.status === "complete" || !!result;

  // Our side, from the sheet the read gave.
  const sheet = useMemo(() => sheetOf(reads.squad ?? [], gate.end), [reads.squad, gate.end]);
  const oursIds = useMemo(() => new Set(sheet.map((r) => r.playerId)), [sheet]);
  const mine = useMemo(() => ourInnings(match, gate.end, innings, oursIds), [match, gate.end, innings, oursIds]);
  const termsNow = terms ?? reads.terms ?? null;
  const capFor = useMemo(() => (termsNow ? (/** @type {number} */ balls) => bowlerCapWords(termsNow, balls) : null), [termsNow]);
  const fielding = useMemo(() => mine.filter((x) => x.side === "bowling").map(({ inn, i }) => ({ inn, i, inPlay: !decided && !inn.complete })), [mine, decided]);
  // S2c's read: a boy's overs today across every match, only while we field (phase B §1.6).
  const day = useBowlerDay({ match, gate, fielding, seen: grown });
  // The competition's day figure for a band, as the band line below reads it (tightest wins in S2c).
  const docDayFor = useMemo(() => (termsNow ? (/** @type {string} */ band) => bowlingLimit(termsNow.conditions, band)?.day ?? null : null), [termsNow]);
  const feed = useFeed({ match, gate, cockpit, fielding, capFor, bowlerDay: day.rows, dayAt: day.at, docDayFor, head, foldAt: okAt });

  const [drawer, setDrawer] = useState(initialDrawer);
  const opener = useRef(null);
  const [dossier, setDossier] = useState(false);
  // Naming the side (team.select, on a fixture still to be played); the reads are made again once it is saved.
  const [picking, setPicking] = useState(false);
  const picker = useRef(null);
  const { features } = useFeatures();
  const today = saDate(match.startsAt ?? match.date) === saDate(Date.now()) || match.status === "live";
  // After the day it draws only what still stands, and nothing where nothing does.
  const mayHurt = saysHurt(gate) && !!match.live && (today || match.status === "complete") && !isOff(features, "injuries");
  // He was sent here about one boy (db/235): when the scorer retired him is when he came off.
  const hurtAt = useMemo(() => (initialHurt ? (events ?? []).flat().filter((/** @type {any} */ e) => e?.kind === "retire" && e.batter === initialHurt).at(-1)?.clientTs ?? null : null), [initialHurt, events]);
  const mayPick = panels.select && match.status === "upcoming";

  // Where a card's link goes (GA-I27 §5.2, C-D3): an existing screen, and only
  // one this reader's menu already has; the screen's own gate decides again.
  // A screen he has no door to is no link, and the trail stands without it.
  const nav = useNav(role);
  const closeThen = (/** @type {() => void} */ f) => () => { setDrawer(false); f(); };
  const openScreen = (/** @type {any} */ c) => {
    const s = c.evidence?.screen;
    if (!s) return null;
    if (s.route === "scorecard") return setTab ? closeThen(() => setTab("scorecard")) : null;
    if (s.route === "duties") return onOpenDuties ? closeThen(() => onOpenDuties(match)) : null;
    if (s.route === "profile") {
      const id = c.evidence.params?.playerId;
      return id && onNavProfile && nav.includes("profiles") ? closeThen(() => onNavProfile(id)) : null;
    }
    // S13: the boy's development panel, opened on him (GA-I27 §5.2).
    if (s.route === "skills") {
      const id = c.evidence.params?.playerId;
      return id && onNav && nav.includes("skills") ? closeThen(() => { handToSkills({ playerId: id }); onNav("skills", null); }) : null;
    }
    return onNav && nav.includes(s.route) ? closeThen(() => onNav(s.route, s.section ?? null)) : null;
  };

  // "Make a coaching point of this" (GA-I27 §5.2, C-D7): from S5 only, for a
  // reader whose assignment may write one (player.development.write and
  // player.note.write: the coach, not the assistant, the director or the team
  // manager; GA-I26a §7.1 item 4) and whose menu has the Skills screen. It
  // writes nothing here: it opens his development panel with the pointer
  // filled in, and the point is written there (C-D6: the drawer writes nothing).
  const mayPoint = roleGrants(gate.role, "player.development.write") && roleGrants(gate.role, "player.note.write") && !!onNav && nav.includes("skills");
  const makePoint = (/** @type {any} */ c) => {
    if (!mayPoint) return null;
    const pointer = pointerOfCard(c, match.id, feed.now);
    return pointer ? closeThen(() => { handToSkills({ playerId: pointer.playerId, pointer }); onNav("skills", null); }) : null;
  };

  const label = `Coach · ${phone ? sides[gate.end].short : sides[gate.end].full}`;
  const cols = phone ? "minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))";

  return (
    <section data-testid="mc-coach" aria-label="Coach" style={{ display: "grid", gap: T.space.lg }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: T.space.md, flexWrap: "wrap" }}>
        <p data-testid="mc-coach-label" style={{ ...T.role.label, color: T.brand.accentText, margin: 0 }}>{label}</p>
        <button type="button" ref={opener} data-testid="coach-signals-open" className="os-state" onClick={() => setDrawer(true)} style={btn()}>
          Signals ({loading ? "…" : feed.open.length})
        </button>
      </div>

      {/* SCRBRD-138 phase B: the plan to the side, written here and read by the whole side on its fixture. */}
      <ThePlan match={match} role={role} gate={gate} sheet={sheet}/>

      {/* Before the loading line, not behind it: a boy is hurt whether or not the day has been read. */}
      {mayHurt && (
        <Suspense fallback={null}>
          <HurtOff match={match} role={role} today={today} ask={initialHurt} askAt={hurtAt} squad={reads.squad?.filter((r) => r.side === gate.end) ?? null} onChanged={cockpit.reload}/>
        </Suspense>
      )}

      {loading && <Quiet testid="mc-coach-loading">Reading the day…</Quiet>}

      <div style={{ display: "grid", gridTemplateColumns: cols, gap: T.space.lg, alignItems: "start" }}>
        {!loading && !played && (
          <>
            {/* Flow A (slice 10): the side first, its answers' count leading it, then the day. */}
            {panels.side && <TheSide reads={reads} gate={gate} onPick={mayPick ? () => setPicking(true) : null} opener={picker}/>}
            {panels.day && <TheDay match={match} gate={gate} reads={reads} terms={termsNow} sheet={sheet} headerWeather={!!weather}/>}
            {panels.load && <TheWeek reads={reads} marks={marks} sheet={sheet} onRetry={cockpit.reload}/>}
            {panels.opposition && reads.opposition && (
              <Part label={`${reads.opposition.theirLabel ?? "The opposition"} · dossier`} testid="coach-opposition">
                <p style={body()}>{reads.opposition.open
                  ? `Open until ${saTime(reads.opposition.closesAt) ? humanWhen(saDay(Date.parse(String(reads.opposition.closesAt))), saTime(reads.opposition.closesAt)) : "the first ball"}.`
                  : reads.opposition.reason === "not_yet_open" ? "The dossier has not opened yet." : "The dossier is not open for this fixture."}</p>
                {reads.opposition.open && (
                  <button type="button" data-testid="coach-dossier-open" className="os-state" onClick={() => setDossier(true)} style={{ ...btn(), justifySelf: "start" }}>Open the dossier</button>
                )}
              </Part>
            )}
          </>
        )}

        {!loading && played && (
          <DuringAndAfter match={match} gate={gate} innings={innings} overs={overs} result={result} commentary={commentary} phone={phone}
            decided={decided} fielding={fielding} sheet={sheet} oursIds={oursIds} reads={reads} capFor={capFor}
            shownRuns={shownRuns} venueLine={venueLine} bowlerDay={day.rows} docDayFor={docDayFor} shotsSaid={shots}/>
        )}
      </div>

      {!loading && !played && panels.matchups && reads.matchups && <Matchups reads={reads} sheet={sheet}/>}

      {drawer && (
        <FeedDrawer feed={feed} gate={gate} log={log} openScreen={openScreen} makePoint={makePoint} onClose={() => { setDrawer(false); opener.current?.focus(); }}/>
      )}
      {dossier && <OppositionDossier match={match} role={role} onClose={() => setDossier(false)}/>}
      {picking && (
        <PickSide match={match} gate={gate} onSaved={cockpit.reload} onClose={() => { setPicking(false); picker.current?.focus(); }}/>
      )}
    </section>
  );
}

// ── P1 · The day ───────────────────────────────────────

/**
 * Only what the page's header does not say (slice 10, Flow A): the header names
 * the sides, the ground, the start and, where it has it, the weather, so the
 * day says the conditions, the band, the pitch, the umpires and the bus.
 */
function TheDay({ match, gate, reads, terms, sheet, headerWeather }) {
  const p = gate.panels;
  const words = [match.overs ? `${match.overs} overs` : null, ...conditionsWords(terms)].filter(Boolean);
  const band = bandOfTeam(gate.teamCode);
  const directive = (reads.directives ?? []).find((d) => d.ageBand === band) ?? null;
  const band_ = bandLine(band ? bowlingLimit(terms?.conditions, band) : null, directive, band);
  const bus = p.bus ? busOf(reads.trips, gate.school) : null;
  const named = sheet.length;
  const lifts = p.lifts && reads.lifts != null ? liftCounts(reads.lifts, Date.now()) : null;
  const umpires = (reads.officials ?? []).filter((o) => o.duty === "umpire").map((o) => o.name);
  const scorerOnRecord = (reads.duties ?? []).some((d) => d.duty === "scorer");
  const pitch = pitchWords(reads.pitch);
  const weather = weatherWords(reads.weather);
  // SCORER_MISSING D2 (§3, place 3): the "Scorers" line, the server's, derived from what is on record.
  const scorers = useScorers(match.live ? match.id : null, !!match.live && (match.status === "upcoming" || match.status === "live"));
  return (
    <Part label="The day" testid="coach-day">
      {words.length > 0 && <p data-testid="coach-day-conditions" style={body()}>{words.join(" · ")}</p>}
      {band_ && <p data-testid="coach-day-band" style={body()}>{band_}</p>}
      {pitch && <p style={quiet()}>Pitch: {pitch}</p>}
      {weather && !headerWeather && <p style={quiet()}>Weather: {weather}{observedStamp(reads.weather, { status: match.status }) ? ` · ${observedStamp(reads.weather, { status: match.status }).text}` : ""}</p>}
      <p style={quiet()}>Umpires: {umpires.length ? umpires.join(", ") : "none on record"}{scorerOnRecord || scorers?.line ? "" : " · no scorer on record"}</p>
      {scorers?.line && <ScorersLine line={scorers.line} testid="coach-day-scorers"/>}
      {p.bus && (reads.trips == null ? <Unread what="The bus"/>
        : bus ? (
          <p data-testid="coach-day-bus" style={body()}>
            Bus{saTime(bus.departAt) ? ` ${saTime(bus.departAt)}` : ""}{bus.pickup ? ` ${bus.pickup}` : ""} · {bus.capacity} seats · {named} named
            {lifts && lifts.count > 0 ? ` · ${lifts.count} arriving by lift` : ""}
          </p>)
        : <p data-testid="coach-day-bus" style={quiet()}>No bus is arranged for this fixture.</p>)}
    </Part>
  );
}

// ── P2 · The side ──────────────────────────────────────

function TheSide({ reads, gate, onPick, opener }) {
  const pickButton = onPick && (
    <button type="button" ref={opener} data-testid="pick-side-open" className="os-state" onClick={onPick} style={{ ...btn(), justifySelf: "start" }}>
      {(reads.squad ?? []).some((r) => r.side === gate.end) ? "Change the side" : "Pick the side"}
    </button>
  );
  if (reads.readiness == null) return <Part label="The side" testid="coach-side"><Unread what="The side"/>{pickButton}</Part>;
  const rows = sideRows(reads.readiness, gate.end, gate.panels);
  return (
    <Part label="The side" testid="coach-side">
      {/* §2.3: a list of answers leads with its count. */}
      {rows.length > 0 && <p data-testid="coach-side-foot" style={{ ...body(), fontWeight: 600 }}>{sideFoot(rows)}</p>}
      {rows.length === 0 ? <p style={quiet()}>No sheet has been published for this fixture.</p> : (
        <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: "2px" }}>
          {rows.map((r) => (
            <li key={r.id} data-testid={`coach-side-${r.id}`} data-state={r.state} style={{ ...body(), display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
              <span style={fig()}>{r.battingNo ?? "·"}</span>
              <span>{r.name}</span>
              <span style={{ fontWeight: 600 }}>{r.words}</span>
              {r.back && <span style={quiet()}>{backWords(r.back, shortDate)}</span>}
              {r.byWhom && <span style={quiet()}>{r.byWhom}</span>}
            </li>
          ))}
        </ol>
      )}
      {pickButton}
    </Part>
  );
}

// ── P3 · Our bowlers this week ─────────────────────────

/**
 * Slice 19: each pace bowler's week as one load chip (ui/loadChip.jsx), the
 * directive's figures beneath it, and the decided sentence once under the
 * list. A boy with an open injury, restricted or cleared to play, shows his
 * status line in place of his load (Kameel, 23 Dec: "Hide it everywhere until
 * his injury is closed"); his own side's rows may name him (slice 11, call 3).
 * His directive's limits stay. Where it is not known who is injured, nobody has
 * a load, and one line says why.
 */
function TheWeek({ reads, marks, sheet, onRetry }) {
  const online = useOnline();
  if (reads.workload == null) {
    return (
      <Part label="Our bowlers this week" testid="coach-week">
        <p data-testid="coach-week-failed" style={quiet()}>The week's load did not load.</p>
        {onRetry && <button type="button" data-testid="coach-week-retry" className="os-state" onClick={onRetry} style={{ ...btn(), justifySelf: "start" }}>Try again</button>}
      </Part>
    );
  }
  const onSheet = sheet.length ? new Set(sheet.map((r) => r.playerId)) : null;
  const rows = weekOrder(weekRows(reads.workload, onSheet), marks);
  const at = reads.at?.workload ?? null;
  return (
    <Part label="Our bowlers this week" testid="coach-week">
      {rows.length === 0 ? <p style={quiet()}>No pace bowler to show.</p> : (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: T.space.sm }}>
          {rows.map((r) => {
            const mark = marks.get(r.id);
            return (
              <li key={r.id} data-testid={`coach-week-${r.id}`} style={{ ...body(), display: "flex", justifyContent: "space-between", alignItems: "center", gap: T.space.sm, flexWrap: "wrap" }}>
                <span>{r.name}</span>
                {!mark ? null : mark.restricted
                  ? <span data-testid={`coach-week-status-${r.id}`} style={{ ...body(), fontSize: "14px", fontWeight: 600 }}>{restrictedWords(mark.back, (d) => humanDay(d), mark.said)}</span>
                  : mark.chip
                    ? <LoadChip chip={mark.chip} testid={`coach-week-chip-${r.id}`}/>
                    // No word the database gives: his count alone, no chip (review, 9 Dec).
                    : <span data-testid={`coach-week-count-${r.id}`} style={fig()}>{weekCount(r.overs)}</span>}
                {limitWords(r) && <span style={{ ...quiet(), flexBasis: "100%" }}>{limitWords(r)}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {rows.some((r) => !marks.has(r.id)) && <p data-testid="coach-week-needs-status" style={quiet()}>{LOAD_NEEDS_STATUS}</p>}
      {reads.injury == null && onRetry && <button type="button" data-testid="coach-week-status-retry" className="os-state" onClick={onRetry} style={{ ...btn(), justifySelf: "start" }}>Try again</button>}
      {rows.some((r) => marks.get(r.id)?.restricted === false) && <LoadSentence testid="coach-week-sentence"/>}
      {!online && at != null && <p data-testid="coach-week-asat" style={quiet()}>Offline. The last read, at {clockWords(at)}.</p>}
    </Part>
  );
}

// ── S5 / P9 · Our batters against pace and spin ────────

function Matchups({ reads, sheet }) {
  const rows = sheet.filter((r) => !r.twelfth).flatMap((r) => {
    const m = reads.matchups?.[r.playerId];
    return m ? matchupTypes(m.rows).filter((t) => t.balls >= MATCHUP_FLOOR).map((t) => ({ r, t, cov: m.coverage })) : [];
  });
  if (!rows.length) return null;
  return (
    <Part label="Our batters against pace and spin" testid="coach-matchups" wide>
      {rows.map(({ r, t, cov }) => (
        <p key={`${r.playerId}-${t.type}`} style={body()}>
          {r.name} v {t.type}: {matchupWords(t)}
          {cov && cov.deliveries > 0 ? <span style={quiet()}> · {cov.attributable} of {cov.deliveries} balls attributable</span> : null}
        </p>
      ))}
      <p style={quiet()}>A type is shown only when thirty balls stand behind it.</p>
    </Part>
  );
}

// ── P5 to P9 · During the match, and after ─────────────

function DuringAndAfter({ match, gate, innings, overs, result, commentary, phone, decided, fielding, sheet, oursIds, reads, capFor, shownRuns, venueLine, bowlerDay = null, docDayFor = null, shotsSaid = null }) {
  const { index } = boardInnings(innings, result ? {} : null);
  const inn = innings[index];
  const chaseNow = matchChaseOf(innings, index);
  const chase = chaseNow != null;
  const target = chaseNow?.target ?? null;
  const inOvers = inn.overs ?? overs;
  const projected = decided ? null : atThisRate(inn, { overs: inOvers, chasing: chase, format: match.format });
  const props = boardFromInnings(inn, { target, overs: inOvers, projected, lead: standingOf(innings, index) });
  const side = teamOf(match, inn);
  const p = gate.panels;
  const [shot, setShot] = useState("all");
  const shots = (fieldInn) => [...new Set((fieldInn.ballLog ?? []).map((b) => b.shot).filter(Boolean))].sort();
  const spells = reads.spells ?? [];
  const phases = reads.phases ?? [];

  return (
    <>
      {props && (
        <div style={{ gridColumn: "1 / -1", minWidth: 0 }}>
          {/* No last-wicket row on the coach's board (CRI-1.1 is the Summary's and the public page's; this surface is SCRBRD-136's). */}
          <Board {...props} lastWicket={undefined} total={shownRuns ?? props.total} team={phone ? side.short : side.full} size="card" testid="coach-board"/>
          {venueLine?.words && !decided && <p data-testid="coach-par" style={{ ...quiet(), marginTop: T.space.sm }}>{venueLine.words}</p>}
        </div>
      )}

      {fielding.map(({ inn: f, i, inPlay }) => {
        const rows = bowlerRows(f, capFor ?? (() => null), inPlay);
        if (!rows.length) return null;
        const rest = notYetBowled(sheet, f.bowlers);
        return (
          <Part key={`bowl-${i}`} label={decided ? "Our bowlers" : "Our bowlers · overs left"} testid="coach-bowlers">
            {rows.map((b) => {
              const open = p.load && inPlay && f.bowler === b.id
                ? spells.filter((s) => s.bowlerId === b.id && s.innings === i).sort((x, y) => y.spellNo - x.spellNo)[0] : null;
              // Slice 19: the limit as a second chip, in play and under the load read only:
              // the directive's open spell for the bowler on, and the day's limit (S2c's rule).
              const d = p.load && inPlay ? (bowlerDay ?? []).find((r) => r.playerId === b.id) ?? null : null;
              const lim = d ? dayLimitOf(d, docDayFor) : null;
              const chips = limitChips({
                spell: open && open.pace === true && open.maxSpell != null ? { overs: open.overs, max: open.maxSpell } : null,
                day: d && lim ? { overs: d.oversToday, max: lim.max } : null,
              });
              return (
                <div key={b.id} data-testid={`coach-bowler-${b.id}`} style={{ display: "flex", justifyContent: "space-between", gap: T.space.md, flexWrap: "wrap" }}>
                  <span style={body()}>{b.name}</span>
                  <span style={fig()}>{b.figures}</span>
                  {b.words && <span data-testid={`coach-cap-${b.id}`} style={{ ...body(), fontWeight: 600, flexBasis: "100%" }}>{b.words}</span>}
                  {chips.length > 0 && (
                    <span style={{ display: "flex", gap: T.space.xs, flexWrap: "wrap", flexBasis: "100%" }}>
                      {chips.map((c) => <LoadChip key={c.kind} chip={c} testid={`coach-${c.kind === "day" ? "daylimit" : "spell"}-${b.id}`}/>)}
                    </span>
                  )}
                </div>
              );
            })}
            {inPlay && rest.length > 0 && <p style={quiet()}>Not yet bowled: {rest.map((r) => r.name).join(", ")}</p>}
          </Part>
        );
      })}

      {(decided ? innings.map((_, k) => k).filter((k) => innings[k]?.superOver == null) : [index]).map((k) => {
        const story = overStory(commentary, k, decided ? null : 2);
        if (!story.length) return null;
        return (
          <Part key={`story-${k}`} label={decided ? `Over story · ${teamOf(match, innings[k]).short}` : "Over story · last two"} testid="coach-story">
            <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: "2px" }}>
              {story.map((o) => <li key={o.key} style={{ ...body(), fontSize: "14px" }}><span style={fig()}>{o.over}</span> {o.text}</li>)}
            </ol>
          </Part>
        );
      })}

      {phases.length > 0 && (
        <Part label="Phases" testid="coach-phases">
          {phases.map((row) => (
            <div key={row.innings} style={{ display: "grid", gap: "2px" }}>
              {/* The read numbers its rows from 1 (read-api composePhases), as people do. */}
              {phases.length > 1 && <span style={quiet()}>Innings {row.innings}</span>}
              {["powerplay", "middle", "death"].map((k) => row.phases?.[k]).filter((ph) => ph && ph.played && ph.balls > 0).map((ph) => (
                <span key={ph.name} data-testid={`coach-phase-${ph.name}`} style={body()}>
                  {ph.label} {ph.overs} · {ph.runs}/{ph.wickets}{ph.runRate != null ? ` · RR ${ph.runRate.toFixed(1)}` : ""}
                </span>
              ))}
            </div>
          ))}
        </Part>
      )}

      {fielding.filter((x) => x.inn.ballLog?.length).map(({ inn: o, i }) => {
        const held = heldIn(shotsSaid, o, i);
        if (held) return <div key={`wheel-${i}`} data-testid="coach-wheel" style={{ gridColumn: "1 / -1", minWidth: 0 }}><HeldShots held={held} bowlers={o.bowlers ?? []} title="Where they scored" hands={handsBatted(o)} superOver={o.superOver != null}/></div>;
        const kinds = shots(o);
        const pick = kinds.includes(shot) ? shot : "all";
        const shown = pick === "all" ? o : { ...o, ballLog: o.ballLog.filter((b) => b.shot === pick) };
        return (
          <div key={`wheel-${i}`} data-testid="coach-wheel" style={{ gridColumn: "1 / -1", minWidth: 0, display: "grid", gap: T.space.sm }}>
            {kinds.length > 0 && (
              <div role="group" aria-label="Filter the wheel by shot" style={{ display: "flex", gap: T.space.xs, flexWrap: "wrap" }}>
                {["all", ...kinds].map((k) => (
                  <button key={k} type="button" aria-pressed={pick === k} data-testid={`coach-wheel-${k}`} className="os-state" onClick={() => setShot(k)}
                    style={{ ...btn(), background: pick === k ? T.surface.interactive : "transparent" }}>{k === "all" ? "All shots" : k}</button>
                ))}
              </div>
            )}
            {/* GA-I28: the Match Centre's wheel filters (bowler, run chips, off
                side against on side, the eight areas) over the same rows this
                tab already holds: this innings' log, our bowlers by the name
                the log carries. No batter chooser (the wheel stays the whole
                innings, as it was) and no match chooser (one match). */}
            <ErrorBoundary name="coach wheel analysis">
              <Sourced line={ballsLine("Their innings", shown.ballLog.length,
                shotsCaptured(shown.ballLog.filter((b) => b.theta != null || b.seg != null).length, shown.ballLog.length))} testid="source-line-coach-wheel">
              <InningsAreas balls={shown.ballLog} handOf={(b) => batHandOf(o, b.strikerId)} who="they" unsaid={handsBatted(o).includes("?")} title="Where they hit it" testid="side-areas"/>
              <WagonAnalysisPanel
                balls={shown.ballLog}
                handOf={(strikerId) => batHandOf(o, strikerId)}
                bowlers={(o.bowlers ?? []).filter((b) => b.balls > 0).map((b) => ({ id: b.id, name: b.name }))}
                title="Where they have scored"
                showPercent={false}
              />
              </Sourced>
            </ErrorBoundary>
          </div>
        );
      })}

      {decided && p.load && (() => {
        const lines = spellLines(reads.spells, oursIds);
        return lines.length > 0 ? (
          <Part label="Spells, as the log recorded them" testid="coach-spells">
            {lines.map((l) => <p key={l.key} style={body()}>{l.text}.</p>)}
          </Part>
        ) : null;
      })()}

      {decided && p.matchups && <Matchups reads={reads} sheet={sheet}/>}
    </>
  );
}
