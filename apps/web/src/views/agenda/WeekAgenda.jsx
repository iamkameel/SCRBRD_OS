import { useState } from "react";
import { T } from "../../design/tokens.js";
import { agendaWeek, weekWords } from "../../lib/agenda.js";

/**
 * THE WEEK AGENDA (redesign slice 24a, DESIGN_DIRECTION_SLICES §9): the
 * calendar on a phone. It opens on the present day, and only the days with something are
 * drawn, each under its day in words ("Today · Wed 2 Dec"); a match is the
 * match card's short line, training one line; "Earlier" and "Later" each
 * bring one more week; an empty week says "Nothing this week", then the next
 * thing with its day. A reading screen: no filled button.
 *
 * Reusable: the Calendar draws it under 600 wide, a parent's Matches draws it
 * for her children, and a week strip may sit over it. It computes nothing
 * (lib/agenda.js does) and reads nothing: it draws the rows it is given.
 *
 * @param {{
 *   matches?: any[], training?: any[],
 *   groups?: { key: string, name: string, matches: any[], training: any[] }[] | null,  a parent's children, each under his own heading
 *   onOpenMatch?: ((m: any, groupKey: string | null) => void) | null,
 *   action?: { label: string, onClick: () => void, testid?: string } | null,   a quiet button ("Arrange a fixture"), for those who may
 *   now?: number, title?: string, testid?: string,
 * }} props
 */
export function WeekAgenda({ matches = [], training = [], groups = null, onOpenMatch = null, action = null, now = Date.now(), title = "This week", testid = "agenda" }) {
  const [span, setSpan] = useState({ earlier: 0, later: 0 });
  const offsets = [];
  for (let o = -span.earlier; o <= span.later; o++) offsets.push(o);
  const sets = groups ?? [{ key: "", name: "", matches, training }];
  return (
    <section data-testid={testid} aria-label={title} style={{ display: "grid", gap: T.space.md }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: T.space.sm, flexWrap: "wrap" }}>
        <h2 style={{ ...T.role.title.md, color: T.content.primary, margin: 0 }}>{title}</h2>
        {action && <Quiet onClick={action.onClick} testid={action.testid ?? `${testid}-action`}>{action.label}</Quiet>}
      </div>
      <Quiet onClick={() => setSpan((s) => ({ ...s, earlier: s.earlier + 1 }))} testid={`${testid}-earlier`} wide>Earlier</Quiet>
      {sets.map((g) => (
        <div key={g.key || "all"} data-testid={g.key ? `${testid}-child-${g.key}` : undefined} style={{ display: "grid", gap: T.space.md }}>
          {groups && <h3 style={{ ...T.role.title.md, fontSize: "16px", color: T.content.primary, margin: 0,
            paddingBottom: T.space.xs, borderBottom: `1px solid ${T.line.normal}` }}>{g.name}</h3>}
          {offsets.map((o) => (
            <Week key={o} week={agendaWeek({ matches: g.matches, training: g.training, now, offset: o, fromToday: span.earlier === 0 })}
              now={now} label={offsets.length > 1} onOpen={onOpenMatch ? (m) => onOpenMatch(m, g.key || null) : null} testid={testid}
              Day={groups ? "h4" : "h3"}/>
          ))}
        </div>
      ))}
      <Quiet onClick={() => setSpan((s) => ({ ...s, later: s.later + 1 }))} testid={`${testid}-later`} wide>Later</Quiet>
    </section>
  );
}

/**
 * One week: its days, or "Nothing this week" ("Nothing more this week" where it opened on today past its earlier
 * days) and the next thing. `label`: name the week, once more than one is drawn. `Day`: the day's heading level,
 * one under the section's (h3), or under a child's (h4).
 */
function Week({ week, now, label, onOpen, testid, Day }) {
  return (
    <div data-testid={`${testid}-week`} data-start={week.start} style={{ display: "grid", gap: T.space.md }}>
      {label && <p style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>{weekWords(week, now)}</p>}
      {week.days.length === 0 && (
        <div data-testid={`${testid}-empty`} style={{ display: "grid", gap: "2px" }}>
          <p style={{ ...T.role.body, color: T.content.primary, margin: 0 }}>{week.empty}</p>
          {week.next && (
            <p data-testid={`${testid}-next`} style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 }}>
              Next: {week.next.heading}, {week.next.item.kind === "match" ? week.next.item.sides : week.next.item.title}
            </p>
          )}
        </div>
      )}
      {week.days.map((d) => (
        <div key={d.day} data-testid={`${testid}-day`} data-day={d.day} data-current={d.isToday ? "true" : undefined}>
          <Day style={{ ...T.role.label, color: d.isToday ? T.content.primary : T.content.secondary, margin: `0 0 ${T.space.xs}` }}>{d.heading}</Day>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, background: T.surface.raised }}>
            {d.items.map((x, i) => (
              <li key={`${x.kind}:${x.id}`} style={{ borderTop: i ? `1px solid ${T.line.subtle}` : "none" }}>
                {x.kind === "match" ? <MatchItem x={x} onOpen={onOpen} testid={testid}/> : <TrainingItem x={x} testid={testid}/>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// The state column takes its word whole: "Postponed", "Called off", "Provisional" are wider than a time.
const row = () => ({ display: "grid", gridTemplateColumns: "minmax(56px,max-content) minmax(0,1fr)", gap: T.space.sm, alignItems: "baseline",
  padding: `${T.space.sm} ${T.space.md}`, minHeight: "36px" });

/** A match: its time (or where it stands), both sides, and its status sentence. Opens it where the screen can. */
function MatchItem({ x, onOpen, testid }) {
  const body = (
    <>
      <span style={{ ...T.role.figure.sm, color: x.stateKind === "live" ? T.content.primary : T.content.secondary, fontWeight: x.stateKind === "live" ? 600 : 400 }}>{x.state ?? "—"}</span>
      <span style={{ display: "grid", gap: "2px", minWidth: 0 }}>
        <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{x.sides}</span>
        <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, overflowWrap: "anywhere" }}>{x.sentence}</span>
      </span>
    </>
  );
  if (!onOpen) return <div data-testid={`${testid}-match`} data-match={x.id} style={row()}>{body}</div>;
  return (
    <button type="button" data-testid={`${testid}-match`} data-match={x.id} onClick={() => onOpen(x.match)} className="os-state"
      aria-label={`${x.sides}. ${x.sentence}`}
      style={{ ...row(), minHeight: "44px", width: "100%", textAlign: "left", background: "transparent", border: 0, borderRadius: T.radius.md,
        cursor: "pointer", color: "inherit", font: "inherit" }}>
      {body}
    </button>
  );
}

/** Training: one line, its time and place. A cancelled session says so, struck through. */
function TrainingItem({ x, testid }) {
  return (
    <div data-testid={`${testid}-training`} data-cancelled={x.cancelled ? "true" : undefined} style={row()}>
      <span style={{ ...T.role.figure.sm, color: T.content.secondary }}>{x.time ?? "—"}</span>
      <span style={{ ...T.role.body, color: T.content.primary, overflowWrap: "anywhere" }}>
        <span style={{ textDecoration: x.cancelled ? "line-through" : "none" }}>{x.title}{x.place ? ` · ${x.place}` : ""}</span>
        {x.cancelled && <span style={{ color: T.content.secondary }}> · Cancelled</span>}
      </span>
    </div>
  );
}

/** A quiet button: 44 tall, 16px type, an outline, never filled. */
function Quiet({ children, onClick, testid, wide = false }) {
  return (
    <button type="button" onClick={onClick} data-testid={testid} className="pressBtn os-state"
      style={{ minHeight: "44px", minWidth: "44px", padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
        ...(wide ? { justifySelf: "start" } : {}), background: "transparent", color: T.content.primary,
        border: `1px solid ${T.line.strong}`, ...T.role.control }}>
      {children}
    </button>
  );
}
