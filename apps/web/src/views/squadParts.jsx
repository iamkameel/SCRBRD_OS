/**
 * SQUAD: ANSWERS FIRST (redesign slice 20, docs/redesign/DESIGN_DIRECTION_SLICES.md §5).
 *
 * The parts the Squad screen is drawn from, top to bottom: the side switch
 * (his side first, the others under "Other sides"), the lead (the next
 * fixture's answers and the one button that moves it on), then the boys as
 * rows, grouped by their answer. What each part SAYS is lib/squadAnswers.js's;
 * the read and the one write are views/availability.jsx's, unchanged.
 *
 * The layout takes its rhythm from the reference screens Kameel asked us to
 * learn from: a fixture line over a count line over one action, then a list
 * of plain rows, each a name over one quiet line. In our tokens only
 * (tokens 2.1 is the style lock): no new colour, no new type.
 *
 * Floors: nothing read under 12px; every control's type at 16px and 44px to
 * tap; nothing moves but the scroll the Chase button asks for, which is a cut
 * under prefers-reduced-motion. Tokens only, so both themes follow.
 */
import { D, T } from "../design/tokens.js";
import { Icon } from "../ui/iconCore.jsx";
import { ReadState, Skeleton } from "../ui/primitives.jsx";
import { LoadChip } from "../ui/loadChip.jsx";
import { Said } from "../ui/said.jsx";
import { readState } from "../lib/readState.js";
import { clockWords } from "../lib/corrections.js";
import { humanDateTime } from "../lib/format.js";
import { groupRows, leadAction, leadCounts, leadParts, roleWords } from "../lib/squadAnswers.js";
import { AnswerKeys, fixtureTitle, stateOf, useFixtureAnswers, vs } from "./availability.jsx";

/** The words when answers cannot be sent (§5's offline state). */
export const NO_SIGNAL = "Answers can't be sent without signal";

// Read at render, never at import: the tokens follow the theme (design.test).
const quiet = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 });

/** A control: 44 tall, 16px type. `filled` is the screen's one filled button. */
function Control({ children, onClick, testid, filled = false, pressed, label, kind }) {
  return (
    <button type="button" onClick={onClick} data-testid={testid} aria-pressed={pressed} aria-label={label} data-kind={kind}
      className="pressBtn os-state"
      style={{ minHeight: "44px", minWidth: "44px", padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: T.space.xs,
        background: filled ? T.content.primary : pressed ? D.chosen : "transparent",
        color: filled ? T.surface.canvas : pressed ? D.textPrimary : T.content.primary,
        border: `1px solid ${filled ? T.content.primary : pressed ? D.chosenEdge : T.line.strong}`,
        ...T.role.control, fontWeight: filled || pressed ? 700 : 500, overflowWrap: "anywhere" }}>
      {children}
    </button>
  );
}

/**
 * The side switch (Q16): his side first; the others under "Other sides". No
 * switch when there is only one side to show. A person who holds no side (a
 * director, the office) has every side in one row, in sheet order.
 * @param {{teams: string[], mine: string[], team: string | null, onChoose: (t: string) => void}} p
 */
export function SideSwitch({ teams, mine, team, onChoose }) {
  if (teams.length <= 1) return null;
  const his = teams.filter((t) => mine.includes(t));
  const others = teams.filter((t) => !mine.includes(t));
  const pill = (t) => <Control key={t} testid={`squad-team-${t}`} pressed={team === t} onClick={() => onChoose(t)}>{t}</Control>;
  const row = { display: "flex", gap: T.space.sm, flexWrap: "wrap", alignItems: "center" };
  return (
    <div data-testid="squad-teams" style={{ display: "grid", gap: T.space.sm }}>
      {his.length > 0 && <div role="group" aria-label="Your side" style={row}>{his.map(pill)}</div>}
      {others.length > 0 && (
        <div role="group" aria-labelledby={his.length ? "squad-other-sides" : undefined} aria-label={his.length ? undefined : "Side"} style={row}>
          {his.length > 0 && <span id="squad-other-sides" style={{ ...T.role.label, color: T.content.secondary, marginRight: T.space.xs }}>Other sides</span>}
          {others.map(pill)}
        </div>
      )}
    </div>
  );
}

/** Scroll to the not-answered boys and put the focus on their heading; a cut under reduced motion. */
function toNotAnswered() {
  const el = typeof document !== "undefined" ? document.getElementById("squad-group-none") : null;
  if (!el) return;
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  el.focus({ preventScroll: true });
}

/**
 * The lead: the next fixture, its answers counted, and the one button that
 * moves it on ("Chase 4", then "Pick the side").
 */
function Lead({ match, upcoming, onPickFixture, fx, team, mayPick, onPickSide }) {
  const said = readState(fx.read, { what: "the availability answers" });
  const waiting = fx.rows.length === 0 && said.state === "loading";
  const failed = fx.rows.length === 0 && !["ok", "empty", "loading"].includes(said.state);
  const counts = leadCounts(fx.rows, team);
  const action = waiting || failed ? null : leadAction(counts, { mayPick });
  return (
    <section data-testid="squad-lead" aria-labelledby="squad-lead-title" style={{ display: "grid", gap: T.space.sm,
      padding: T.space.lg, borderRadius: T.radius.lg, background: T.surface.raised, border: `1px solid ${T.line.normal}` }}>
      <p style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>Next fixture</p>
      <h2 id="squad-lead-title" data-testid="squad-lead-fixture" style={{ ...T.role.title.md, color: T.content.primary, margin: 0 }}>{fixtureTitle(match)}</h2>
      {waiting && <Skeleton rows={1}/>}
      {failed && <ReadState compact read={said} testId="availability-read-state" onRetry={fx.retry}/>}
      {!waiting && !failed && (
        <p data-testid="squad-lead-counts" style={{ ...T.role.body, color: T.content.primary, margin: 0, fontVariantNumeric: "tabular-nums" }}>
          {leadParts(counts).map((p, i) => (
            <span key={p.key}>{i > 0 && " · "}<span data-testid={`squad-lead-${p.key}`}>{p.text}</span></span>
          ))}
        </p>
      )}
      {upcoming.length > 1 && (
        <label style={{ display: "grid", gap: T.space.xs, ...T.role.label, color: T.content.secondary }}>
          Fixture
          <select aria-label="Which fixture" value={match.id} onChange={(e) => onPickFixture(e.target.value)}
            style={{ minHeight: "44px", padding: `0 ${T.space.md}`, background: T.surface.base, border: `1px solid ${T.content.tertiary}`,
              borderRadius: T.radius.md, color: T.content.primary, ...T.role.control, textTransform: "none", letterSpacing: 0, width: "100%", maxWidth: "420px", boxSizing: "border-box" }}>
            {upcoming.map((m) => <option key={m.id} value={m.id}>{`${humanDateTime(m.date, m.time)} · v ${vs(m)}`}</option>)}
          </select>
        </label>
      )}
      {action && (
        <div>
          <Control filled testid="squad-lead-action" kind={action.kind}
            onClick={action.kind === "chase" ? toNotAnswered : () => onPickSide(match)}>{action.label}</Control>
        </div>
      )}
    </section>
  );
}

/**
 * One boy's row: his name with (c) or (vc), his role in words, one figure,
 * his answer for the fixture and the keys to give it; for a pace bowler his
 * load chip (slice 19), or the restricted line in its place. An injured boy's
 * status line stands in place of the keys, never the injury (slice 9, call 3). The name opens his
 * panel, below the row; at a desk (Stitch slice 28) `asideId` names the panel beside the list instead.
 */
function BoyRow({ player, answer, group, fixture, mark, injured, figure, keys, said, onAnswer, open, onOpen, panel, asideId = null }) {
  const id = player.id;
  const st = fixture ? stateOf(answer?.status ?? null) : null;
  const role = roleWords(player);
  const cap = player.cap === "c" ? " (c)" : player.cap === "vc" ? " (vc)" : "";
  return (
    <li data-testid={`squad-row-${id}`} data-group={group} style={{ listStyle: "none", display: "grid", gap: T.space.sm,
      padding: `${T.space.md} 0`, borderTop: `1px solid ${T.line.subtle}` }}>
      <button type="button" className="pressBtn os-state" data-testid={`squad-open-${id}`} aria-expanded={open}
        data-selected={asideId && open ? "true" : undefined}
        aria-controls={open ? (asideId ?? `squad-panel-${id}`) : undefined}
        onClick={onOpen} style={{ ...T.role.control, width: "100%", minHeight: "44px", display: "flex", alignItems: "flex-start", gap: T.space.sm,
          textAlign: "left", background: "transparent", border: 0, padding: `${T.space.xs} 0`, borderRadius: T.radius.md, cursor: "pointer", color: T.content.primary }}>
        <span style={{ flex: 1, minWidth: 0, display: "grid", gap: "2px", overflowWrap: "anywhere" }}>
          <span style={{ ...T.role.body, fontSize: "16px", fontWeight: 600, color: T.content.primary }}>{player.name}{cap}</span>
          {role && <span data-testid={`squad-role-${id}`} style={quiet()}>{role}</span>}
          {figure && <span data-testid={`squad-figure-${id}`} style={quiet()}>{figure}</span>}
        </span>
        {st && <span data-testid={`availability-state-${id}`} style={{ ...T.role.body, fontSize: "14px", fontWeight: 600, color: T.content.primary, flex: "0 1 auto", textAlign: "right" }}>{st.label}</span>}
        <Icon name="chevron-down" style={{ transform: open && !asideId ? "none" : "rotate(-90deg)", color: T.content.tertiary, flexShrink: 0, marginTop: "4px" }}/>
      </button>
      {mark && <div>{mark.restricted
          ? <span data-testid={`squad-load-status-${id}`} style={{ ...T.role.body, fontSize: "14px", fontWeight: 600, color: T.content.primary }}>{mark.text}</span>
          : <LoadChip chip={mark.chip} testid={`squad-load-${id}`}/>}</div>}
      {answer?.needsReconfirming && answer.wasLine && (
        <p data-testid={`availability-was-${id}`} style={{ ...quiet(), color: T.semantic.warningText }}>The fixture has changed: {answer.wasLine}.</p>
      )}
      {answer?.status && !answer.needsReconfirming && answer.declaredByName && (
        <p style={quiet()}>{answer.selfDeclared ? "Said by him" : `Said by ${answer.declaredByName}`}</p>
      )}
      {injured
        ? <p data-testid={`squad-injured-${id}`} style={{ ...T.role.body, fontSize: "14px", fontWeight: 600, color: T.content.primary, margin: 0 }}>{injured}</p>
        : fixture && keys && <AnswerKeys id={id} name={player.name} answer={answer} onAnswer={onAnswer} disabled={keys === "off"}/>}
      {said && !said.ok && (
        <p role="alert" data-testid={`availability-saved-${id}`} style={{ ...quiet(), color: T.semantic.criticalText }}>{said.text}</p>
      )}
      <Said text={said?.ok ? said.text : ""} testid={`availability-saved-${id}`} style={{ ...quiet(), color: T.content.secondary }}/>
      {open && panel && <div id={`squad-panel-${id}`}>{panel}</div>}
    </li>
  );
}

/**
 * The boys, grouped: not answered, asked again, out, doubtful, in (or, with
 * no fixture, one list by name). "Add a player" is a quiet button at the head
 * of the list for those who may add one.
 */
function Boys({ groups, fixture, fx, rowProps, addButton, offline }) {
  return (
    <section data-testid="squad-rows" aria-labelledby="squad-boys-h" style={{ display: "grid", gap: T.space.md }}>
      <h2 id="squad-boys-h" style={{ ...T.role.title.md, color: T.content.primary, margin: 0 }}>The boys</h2>
      {addButton}
      {fixture && offline && <p data-testid="squad-no-signal" role="status" style={quiet()}>{NO_SIGNAL}</p>}
      {fx && (offline || fx.stale) && fx.at != null && <p data-testid="squad-asat" style={quiet()}>The last read, at {clockWords(fx.at)}.</p>}
      {groups.map((g) => (
        <div key={g.key} data-testid={`squad-group-${g.key}`} style={{ display: "grid" }}>
          {g.heading && <h3 id={`squad-group-${g.key}`} tabIndex={-1} style={{ ...T.role.label, color: T.content.secondary, margin: `0 0 ${T.space.xs}`, scrollMarginTop: T.space.lg }}>{g.heading}</h3>}
          <ul style={{ margin: 0, padding: 0 }}>
            {g.rows.map(({ player, answer }) => <BoyRow key={player.id} {...rowProps(player, answer, g.key)}/>)}
          </ul>
        </div>
      ))}
    </section>
  );
}

/**
 * The side with no answers to lead with: with no fixture, "No fixture
 * arranged yet", and the boys lead, by surname. The same list, without that
 * line, for a reader who does not read the answers (availability.read) or at
 * a fixture the other school hosts, whose read answers for the host's side.
 */
export function SideWithoutFixture({ players, rowProps, addButton, noFixture = true }) {
  return (
    <>
      {noFixture && <p data-testid="squad-no-fixture" style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>No fixture arranged yet</p>}
      <Boys groups={groupRows(players, null)} fixture={null} fx={null} rowProps={rowProps} addButton={addButton} offline={false}/>
    </>
  );
}

/**
 * The side with its next fixture: the lead, then the boys under their
 * answers. Keyed on the fixture by the caller, so another fixture starts from
 * its own answers and its own groups.
 */
export function SideWithFixture({ role, match, upcoming, onPickFixture, team, players, mayPick, onPickSide, mayAnswer, offline,
  rowProps, addButton }) {
  const fx = useFixtureAnswers(role, match.id);
  const answers = new Map(fx.rows.map((r) => [r.playerId, r]));
  const read = fx.rows.length > 0 || ["ok", "empty"].includes(readState(fx.read, {}).state);
  const groups = groupRows(players, read ? answers : null, fx.frozen);
  const keys = mayAnswer ? (offline ? "off" : "on") : null;
  return (
    <>
      <Lead match={match} upcoming={upcoming} onPickFixture={onPickFixture} fx={fx} team={team} mayPick={mayPick} onPickSide={onPickSide}/>
      <Boys groups={groups} fixture={match} fx={fx} addButton={addButton} offline={offline && mayAnswer}
        rowProps={(p, a, g) => ({ ...rowProps(p, a, g), fixture: match, keys,
          said: fx.said.id === p.id && fx.said.text ? fx.said : null,
          onAnswer: (status, reasonKind = null) => fx.answer(p.id, status, reasonKind) })}/>
    </>
  );
}

