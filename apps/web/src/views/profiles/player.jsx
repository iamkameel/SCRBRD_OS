/**
 * A PLAYER'S PAGE (redesign slice 24c, docs/redesign/DESIGN_DIRECTION_SLICES.md §9 "24c · A profile"), one
 * component in two forms:
 *
 *   form="page"   the whole width: his page at his own address (/app/players/<id>), and on a phone the page that
 *                 replaces the side panel.
 *   form="panel"  320 wide: beside a list at a desk (Profiles at 1366; Squad at a desk, Stitch slice 28, which
 *                 passes `onOpenPage` for "Open his profile" and its own `load` mark).
 *
 * Top to bottom: his name, side and role in words; his answer for the next fixture; his figures in the reader's
 * voice with their counts; his form, last innings first, each a link to its match; his five highest scores; for those who may read them, his
 * load chip and his skills snapshot (the coach's score per skill, no total); last, the actions for those who can
 * do them ("Set availability", "Edit profile").
 *
 * IT SHOWS NO READER ANYTHING NEW. Every figure is a row the server already returned to this reader under his own
 * policy: the roster row and its career figures (the host's reads), `innings_by_season` (gated per boy on the
 * server), `matches` and `availability` (the reader's own), `skills` (the host's), and, only for a reader whose
 * assignment grants the load read for his side, `readiness` and `workload` (slice 19's own gate, lib/loadChip.js
 * mayReadLoad and lib/cockpit.js cockpitGate). A reader who may not ask makes no request and draws no section.
 * The monogram is his squad number, else his initials: never a photograph.
 *
 * Nothing moves: no transition or animation, so reduced motion has nothing to stop.
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { humanDay } from "../../lib/format.js";
import { signedIn } from "../../lib/api.js";
import { useBoyRead } from "../../lib/live.js";
import { profile } from "../../lib/session.js";
import { holdsCapability } from "../../rbac/index.js";
import { readStateFor } from "../../lib/readState.js";
import { cockpitGate } from "../../lib/cockpit.js";
import { LOAD_NEEDS_STATUS, mayReadLoad, mayReadStatus, restrictedWords, sideLoadMarks, squadLoadView, SQUAD_LOAD_ELSEWHERE } from "../../lib/loadChip.js";
import { FIGURE_WORDS, figureLines, formRows, monogramOf, sideWords, skillGroups } from "../../lib/playerPage.js";
import { LoadChip, LoadSentence } from "../../ui/loadChip.jsx";
import { ReadState } from "../../ui/primitives.jsx";
import { PlayerAvailability, stateOf, useUpcoming, vs } from "../availability.jsx";
import { EditProfile, mayEditProfile } from "../playeredit.jsx";
import { TopScores } from "../topscores.jsx";
import { useReadIf } from "./parts.jsx";

// Read at render, never at import: the tokens follow the theme (design.test).
const label = () => ({ ...T.role.label, color: T.content.secondary, margin: 0 });
const body = (size = "15px") => ({ ...T.role.body, fontSize: size, color: T.content.primary, margin: 0 });
const quiet = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 });

/** One titled part of the page. */
function Part({ title, testid, children }) {
  return (
    <section data-testid={testid} aria-label={title} style={{ display: "grid", gap: T.space.sm, paddingTop: T.space.md, borderTop: `1px solid ${T.line.subtle}` }}>
      <h3 style={label()}>{title}</h3>
      {children}
    </section>
  );
}

/**
 * His week's load, for a reader whose assignment lets a screen ask for his side's (slice 19): the side's next
 * fixture's `readiness` and the injury status first (Kameel, 9 and 23 Dec: no chip until they have answered, and
 * none while an injury of his is open), then the side's `workload`, narrowed to him. Anyone else asks nothing.
 * @returns {{view: "chips" | "coach-tab" | "needs-status" | "wait" | "none", mark: any}}
 */
function useHisLoad(player, next, on) {
  const assignments = profile()?.assignments ?? [];
  const may = on && signedIn() && mayReadLoad(assignments, player.school, player.team);
  const gate = may && next ? cockpitGate(assignments, next) : null;
  const ask = !!gate?.panels?.side;
  const ready = useReadIf("readiness", ask ? { matchId: next.id } : null);
  const load = useReadIf("workload", ask ? { teamCode: player.team } : null);
  const status = useReadIf("injury_status", ask ? {} : null);
  if (!may) return { view: "none", mark: null };
  const readiness = ask && !ready.loading && !ready.error ? ready.rows : null;
  const view = squadLoadView({ nextEnd: gate?.end ?? null, mayAsk: ask, readiness, done: ask && !ready.loading, status });
  if (view !== "chips" || load.loading || load.error) return { view: view === "chips" ? (load.error ? "coach-tab" : "wait") : view, mark: null };
  const marks = sideLoadMarks(load.rows.filter((w) => w.school === player.school && w.team === player.team), readiness, status, (w) => mayReadStatus(assignments, w));
  return { view, mark: marks.get(player.id) ?? null };
}

/** A page's own button. */
function Btn({ children, testid, onClick, pressed = undefined, filled = false }) {
  return (
    <button type="button" className="pressBtn" data-testid={testid} aria-pressed={pressed} onClick={onClick} style={{
      minHeight: `${T.floor.target}px`, minWidth: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
      border: `1px solid ${pressed ? T.content.primary : T.line.strong}`, background: filled ? T.surface.interactive : "transparent",
      color: T.content.primary, ...T.role.control, fontWeight: 600, boxSizing: "border-box",
    }}>{children}</button>
  );
}

/** His side's next fixture, from the reader's own fixtures; his answer for it only for a reader who reads answers. */
export function useNextFixture(/** @type {any} */ p, /** @type {string} */ role, nonce = 0) {
  const next = useUpcoming(role, p.team)[0] ?? null;
  const mayAnswers = holdsCapability(role, "availability.read");
  const answers = useReadIf("availability", mayAnswers && next ? { matchId: next.id } : null, nonce);
  return { player: p, next, mayAnswers, answers, his: mayAnswers ? answers.rows.find((r) => r.playerId === p.id) ?? null : null };
}

/** His answer for the next fixture. */
export function NextFixture({ on: { next, mayAnswers, answers, his } }) {
  return (
    <Part title="Next fixture" testid="player-page-next">
      {!next ? <p style={quiet()}>{FIGURE_WORDS.noFixture}</p> : (
        <>
          <p style={body()}>{humanDay(next.date ?? next.startsAt)} v {vs(next)}</p>
          {mayAnswers && (
            answers.loading ? <p style={quiet()}>Reading his answer…</p>
            : answers.error ? <p style={quiet()}>His answer did not load</p>
            : <p data-testid="player-page-answer" data-status={his?.status ?? "none"} style={{ ...body(), fontWeight: 600 }}>
                {his?.status ? stateOf(his.status).label : FIGURE_WORDS.noAnswer}
              </p>
          )}
        </>
      )}
    </Part>
  );
}

/** His load, for the coach of his side and staff who hold the load read; nobody else asks. `load`: the host's mark, where it has one (Squad). */
export function WeekLoad({ on, load = undefined }) {
  const own = useHisLoad(on.player, on.next, load === undefined);
  const mark = load === undefined ? own.mark : load, loadView = load === undefined ? own.view : (load ? "chips" : "none");
  if (loadView === "none") return null;
  return (
    <Part title="This week's load" testid="player-page-load">
      {loadView === "wait" ? <p style={quiet()}>Reading the week&apos;s load…</p>
       : loadView === "coach-tab" ? <p style={quiet()}>{SQUAD_LOAD_ELSEWHERE}</p>
       : loadView === "needs-status" ? <p data-testid="player-page-needs-status" style={quiet()}>{LOAD_NEEDS_STATUS}</p>
       : !mark ? <p style={quiet()}>No load to show for him this week</p>
       : mark.restricted ? <p data-testid="player-page-restricted" style={{ ...body("14px"), fontWeight: 600 }}>{mark.text ?? restrictedWords(mark.back, (d) => humanDay(d), mark.said)}</p>
       : <div><LoadChip chip={mark.chip} testid="player-page-load-chip"/></div>}
      {loadView === "chips" && mark && !mark.restricted && <LoadSentence/>}
    </Part>
  );
}

/** One score per skill, as the coach gave it, no total; or what the skills read says where there is none. */
export function SkillScores({ groups, said, onRetry, narrow = false }) {
  if (!groups.length) return <ReadState testId="player-page-skills-read-state" compact icon="target" read={said} onRetry={onRetry}/>;
  return (
    <>
      <p style={quiet()}>The coach&apos;s score for each skill, out of 20.</p>
      {groups.map((g) => (
        <div key={g.key} data-testid={`player-page-skills-${g.key}`} style={{ display: "grid", gap: T.space.xs }}>
          <h4 style={{ ...body("14px"), fontWeight: 600 }}>{g.label}</h4>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: narrow ? "minmax(0,1fr)" : "repeat(auto-fill,minmax(180px,1fr))", gap: `2px ${T.space.lg}` }}>
            {g.items.map((s) => (
              <li key={s.key} style={{ display: "flex", justifyContent: "space-between", gap: T.space.sm, ...body("14px") }}>
                <span style={{ color: T.content.secondary }}>{s.label}</span>
                <span style={{ ...T.role.figure.sm }}>{s.score}<span className="sr-only"> out of 20</span></span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** What the reader can do, each only for a person who can do it; never in a demonstration. */
export function Actions({ player: p, role, teams = [], onChanged, onRenamed = onChanged, onLeft }) {
  const [act, setAct] = useState(/** @type {"edit" | "availability" | null} */ (null));
  const mayAvail = signedIn() && holdsCapability(role, "availability.declare"), mayEdit = mayEditProfile(role);
  const toggle = (/** @type {"edit" | "availability"} */ k) => setAct((a) => (a === k ? null : k));
  if (!mayAvail && !mayEdit) return null;
  return (
    <div data-testid="player-page-actions" style={{ display: "grid", gap: T.space.sm, paddingTop: T.space.md, borderTop: `1px solid ${T.line.subtle}` }}>
      <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
        {mayAvail && <Btn testid="player-page-set-availability" onClick={() => toggle("availability")} pressed={act === "availability"}>Set availability</Btn>}
        {mayEdit && <Btn testid="player-page-edit-profile" onClick={() => toggle("edit")} pressed={act === "edit"}>Edit profile</Btn>}
      </div>
      {act === "availability" && mayAvail && <PlayerAvailability role={role} team={p.team} player={p}/>}
      {act === "edit" && mayEdit && (
        <EditProfile role={role} player={p} teams={teams} onMoved={() => onChanged?.()} onRenamed={() => onRenamed?.()} onLeft={() => { setAct(null); onLeft?.(); }}/>
      )}
    </div>
  );
}

/**
 * @param {{
 *   player: any, role: string, form?: "page" | "panel",
 *   skills?: Record<string, Record<string, number>> | null, skillsRead?: any, mayReadSkills?: boolean, onRetrySkills?: () => void,
 *   seesFitness?: boolean, figuresFailed?: boolean,
 *   load?: {restricted: boolean, back?: string | null, chip?: any} | null,
 *   teams?: string[], onChanged?: () => void, onLeft?: () => void,
 *   onOpenPage?: (() => void) | null, onClose?: (() => void) | null, onOpenMatch?: ((id: string) => void) | null,
 * }} p
 */
export default function PlayerPage({ player: p, role, form = "page", skills = null, skillsRead = null, mayReadSkills = false, onRetrySkills = undefined,
  seesFitness = false, figuresFailed = false, load, teams = [], onChanged, onLeft, onOpenPage = null, onClose = null, onOpenMatch = null }) {
  const panel = form === "panel";
  const [nonce, setNonce] = useState(0);

  const on = useNextFixture(p, role, nonce);

  // His form: innings_by_season for him alone, gated per boy on the server.
  const innings = useBoyRead("innings_by_season", role, p.id, nonce, signedIn());
  const rows = formRows(innings.rows, panel ? 3 : 5);

  const figures = figureLines(p);
  const mono = monogramOf(p);
  const groups = mayReadSkills ? skillGroups(skills) : [];
  const skillsSaid = mayReadSkills && !groups.length && skillsRead
    ? readStateFor(skillsRead, [], { what: "skills assessments", mayRead: true }) : null;

  return (
    <article data-testid="player-page" data-form={form} aria-labelledby={`player-page-h-${p.id}`} style={{
      display: "grid", gap: T.space.md, width: "100%", maxWidth: panel ? "320px" : "760px", minWidth: 0, boxSizing: "border-box",
      padding: panel ? T.space.lg : `${T.space.lg} ${T.space.lg} ${T.space.xl}`,
      background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg,
    }}>
      {/* Who he is: the monogram, his name, his side and role in words. */}
      <header style={{ display: "flex", gap: T.space.md, alignItems: "flex-start" }}>
        <div aria-hidden="true" data-testid="player-page-monogram" data-number={mono.number ? "true" : "false"} style={{
          flexShrink: 0, width: panel ? "48px" : "56px", height: panel ? "48px" : "56px", borderRadius: "50%",
          display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${T.line.strong}`, background: T.surface.base,
          ...(mono.number ? T.role.figure.md : T.role.title.md), color: T.content.primary,
        }}>{mono.text}</div>
        <div style={{ minWidth: 0, flex: 1, display: "grid", gap: T.space.xs }}>
          <h2 id={`player-page-h-${p.id}`} data-testid="player-page-name" style={{ ...T.role.title.lg, fontSize: panel ? "20px" : "24px", color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{p.name}</h2>
          {sideWords(p) && <p data-testid="player-page-side" style={quiet()}>{sideWords(p)}</p>}
          {(p.cap || (seesFitness && p.fitness)) && (
            <p style={{ ...quiet(), display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
              {p.cap && <span>{p.cap === "c" ? "Captain" : "Vice-captain"}</span>}
              {seesFitness && p.fitness && <span data-testid="player-page-fitness">{String(p.fitness)[0].toUpperCase() + String(p.fitness).slice(1)}</span>}
            </p>
          )}
        </div>
        {panel && onClose && (
          <button type="button" className="pressBtn" onClick={onClose} aria-label={`Close ${p.name}'s panel`} data-testid="player-page-close" style={{
            flexShrink: 0, minWidth: `${T.floor.target}px`, minHeight: `${T.floor.target}px`, margin: `-${T.space.sm} -${T.space.sm} 0 0`,
            background: "none", border: "none", cursor: "pointer", color: T.content.secondary, fontSize: "18px",
          }}>✕</button>
        )}
      </header>
      {/* First, not last: his whole career is one tap from the quick look (Kameel, 30 Dec 2026). */}
      {onOpenPage && <div><Btn testid="player-page-open" onClick={onOpenPage} filled>Open his profile</Btn></div>}

      <NextFixture on={on}/>

      {/* His figures, in the reader's voice, with their counts. */}
      {(figures || figuresFailed) && (
        <Part title="His figures" testid="player-page-figures">
          {figuresFailed ? <p style={quiet()}>{FIGURE_WORDS.failed}</p>
           : !figures?.bat && !figures?.bowl ? <p style={quiet()}>{FIGURE_WORDS.none}</p>
           : (
            <>
              {figures.bat && <p data-testid="player-page-bat" style={body()}>{figures.bat}</p>}
              {figures.sr && <p style={quiet()}>{figures.sr}</p>}
              {figures.bowl && <p data-testid="player-page-bowl" style={body()}>{figures.bowl}{figures.econ ? ` · ${figures.econ}` : ""}</p>}
            </>
          )}
        </Part>
      )}

      {/* His form, last innings first, each a link to its match. */}
      {signedIn() && (
        <Part title="His form" testid="player-page-form">
          {innings.loading ? <p style={quiet()}>Reading his innings…</p>
           : innings.error ? (
            <div style={{ display: "flex", gap: T.space.sm, alignItems: "center", flexWrap: "wrap" }}>
              <p style={quiet()}>{FIGURE_WORDS.formFailed}</p>
              <Btn testid="player-page-form-retry" onClick={() => setNonce((n) => n + 1)}>Try again</Btn>
            </div>
           ) : !rows.length ? <p style={quiet()}>{FIGURE_WORDS.form}</p> : (
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.xs }}>
              {rows.map((r) => (
                <li key={r.key}>
                  <a href={`/app/matches/${encodeURIComponent(r.matchId)}`} data-testid={`player-page-form-row-${r.matchId}`}
                    onClick={(e) => { if (onOpenMatch && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); onOpenMatch(r.matchId); } }}
                    style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: T.space.md, minHeight: `${T.floor.target}px`,
                      padding: `0 ${T.space.sm}`, borderRadius: T.radius.sm, color: T.content.primary, textDecoration: "none", border: `1px solid ${T.line.subtle}` }}>
                    <span style={{ ...body("15px"), fontVariantNumeric: "tabular-nums", minWidth: 0 }}>
                      {r.words}{r.scorebook && <span style={{ color: T.content.secondary }}> · scorebook</span>}
                    </span>
                    <span style={{ ...T.role.body, fontSize: "13px", color: T.content.secondary, flexShrink: 0 }}>{r.startsAt ? humanDay(r.startsAt) : ""}</span>
                  </a>
                </li>
              ))}
            </ol>
          )}
        </Part>
      )}

      {/* His highest scores, under innings_by_season's own gate as his form is; nothing where that read gives nothing. */}
      <TopScores role={role} playerId={p.id} onOpenMatch={onOpenMatch}
        frame={(title, body) => <Part title={title} testid="player-page-top-scores">{body}</Part>}/>

      <WeekLoad on={on} load={load}/>

      {/* His skills, as the coach scored them: one score per skill, no total. */}
      {mayReadSkills && (groups.length > 0 || skillsSaid) && (
        <Part title="Skills snapshot" testid="player-page-skills"><SkillScores groups={groups} said={skillsSaid} onRetry={onRetrySkills} narrow={panel}/></Part>
      )}

      <Actions player={p} role={role} teams={teams} onChanged={() => { onChanged?.(); setNonce((n) => n + 1); }} onRenamed={onChanged} onLeft={onLeft}/>
    </article>
  );
}
