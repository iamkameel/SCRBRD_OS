/**
 * What a boy reads about himself, and so what his parent reads about him
 * (Kameel, 24 Dec 2026: "Parents must be able to see what a child can see";
 * db/207): his ratings, his skills, his bowling load and his conduct record.
 *
 * One drawing of each, on his Me and on her child's file. `self` changes the
 * words ("your coach" to him, "his coach" to her) and nothing else, so the
 * two never show different figures. Each is handed the ONE child it is about
 * and keeps his rows alone, whatever else the reader's policy returned.
 *
 * Never here, for either of them: a coach's note he has not shared, a coaching point, or the
 * reasoning behind a target (player.note.read, which neither holds).
 */
import { Suspense, useState } from "react";
import { lazyAgain as lazy } from "../../lib/lazyAgain.jsx";
import { T } from "../../design/tokens.js";
import { useBoyRead, useLive, useRatings } from "../../lib/live.js";
import { sharedByline, takenBackLine } from "../../lib/coachNotes.js";
import { profile } from "../../lib/session.js";
import { humanDay } from "../../lib/format.js";
import { saDate } from "../../lib/saTime.js";
import { LOAD_NEEDS_STATUS, NO_BOWLING_LOAD, loadMarks, mayReadStatus, ownDayWords, restrictedWords, statusKnown, weekCount } from "../../lib/loadChip.js";
import { LoadChip, LoadSentence } from "../../ui/loadChip.jsx";
import { Line, Unread } from "./parts.jsx";

// The Skills screen, in its own chunk, loaded only when somebody opens it
// (GA-I26a §4, STEP4 item 7): the staff's screen, drawn for one boy.
export const SkillsView = lazy(() => import("../SkillsView.jsx").then((m) => ({ default: m.SkillsView })));

/** His batting and bowling ratings, in one line. */
export function RatingsLine({ child, role, name = null, self = false }) {
  const { ratings, loading, error } = useRatings(role);
  const r = ratings[child.id];
  if (loading && !r) return <Line quiet>Reading {self ? "your" : "his"} ratings…</Line>;
  if (error) return <Line quiet>{self ? "Your" : "His"} ratings would not load. Try again in a moment.</Line>;
  const bits = r ? [["Batting", r.batting?.value], ["Bowling", r.bowling?.value]].filter(([, v]) => v != null) : [];
  if (!bits.length) return <Line quiet>{self ? "Your coach has not rated you yet." : `His coach has not rated ${name} yet.`}</Line>;
  return (
    <p data-testid={self ? "me-ratings-line" : `child-ratings-line-${child.id}`} style={{ ...T.role.figure.sm, fontSize: "16px", color: T.content.primary, margin: 0 }}>
      {bits.map(([k, v]) => `${k} ${Number(v).toFixed(1)}`).join(" · ")} <span style={{ ...T.role.body, color: T.content.secondary }}>(out of 20)</span>
    </p>
  );
}

/**
 * The notes his coach shared with them both (db/208): the words as shared, or the line one leaves when it is taken
 * back. Nothing at all when there are none, so a boy whose coach keeps notes reads as one whose coach keeps none does.
 */
export function SharedNotes({ child, role, self = false }) {
  const [nonce, setNonce] = useState(0);
  const { rows, error } = useBoyRead("shared_notes", role, child.id, nonce);
  if (error) return <Unread what={self ? "what your coach shared" : "what his coach shared"} onRetry={() => setNonce((n) => n + 1)}/>;
  if (!rows.length) return null;
  return (
    <section data-testid={self ? "me-shared-notes" : `child-shared-notes-${child.id}`} aria-label={self ? "Shared by your coach" : "Shared by his coach"} style={{ display: "grid", gap: T.space.sm }}>
      <h3 style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>{self ? "Shared by your coach with you and your parents" : "Shared by his coach with you both"}</h3>
      {rows.map((n, i) => (
        <div key={i} data-testid="shared-note" style={{ border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, padding: T.space.md, display: "grid", gap: "4px" }}>
          {n.takenBackOn ? <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{takenBackLine(n)}</span> : (
            <>
              <span style={{ ...T.role.body, color: T.content.primary, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{n.body}</span>
              <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{sharedByline(n, self)}</span>
            </>
          )}
        </div>
      ))}
    </section>
  );
}

/** Her child's skills: his ratings line, then the Skills screen as he sees it, about him alone. */
export function ChildSkills({ child, role, name }) {
  return (
    <div data-testid={`child-skills-${child.id}`} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md }}>
      <RatingsLine child={child} role={role} name={name}/>
      <SharedNotes child={child} role={role}/>
      <Suspense fallback={<Line quiet>Opening his skills…</Line>}>
        <SkillsView role={role} child={{ id: child.id, name }}/>
      </Suspense>
    </div>
  );
}

/**
 * His bowling load: the week as the server's word and count (the chip the
 * coaches see), today against his age group's limit, and the decided sentence.
 * An open injury hides all of it behind his status line, and an injury status
 * that did not answer hides it too: lib/loadChip.js loadMarks, the one rule.
 * Never the ratio behind the word.
 */
export function BowlingLoad({ child, role, self = false }) {
  const [nonce, setNonce] = useState(0);
  const retry = () => setNonce((n) => n + 1);
  const load = useLive("workload", role, nonce);
  const row = load.rows.find((w) => w.playerId === child.id && w.pace === true) ?? null;
  const status = useLive(row ? "injury_status" : null, role, nonce);
  const mark = row ? loadMarks([row], status, (w) => mayReadStatus(profile()?.assignments, w)).get(child.id) ?? null : null;
  const shown = !!mark && !mark.restricted;
  // Today's overs are asked for only once his load may be shown.
  const today = useLive(shown ? "bowler_day" : null, role, nonce, { date: saDate(Date.now()) });
  const said = shown && today.live ? ownDayWords(today.rows.find((d) => d.playerId === child.id)?.oversToday ?? 0, row.maxDay, self) : null;
  return (
    <div data-testid={`bowling-load-${child.id}`} style={{ display: "grid", gap: T.space.sm, justifyItems: "start", padding: self ? 0 : `0 ${T.space.xs}` }}>
      {load.loading && !row ? <Line quiet>Reading the week&apos;s load…</Line>
        : load.error ? <Unread what="the week's load" onRetry={retry}/>
        : !row ? <Line quiet testid="bowling-load-none">{NO_BOWLING_LOAD}</Line>
        : !mark ? (statusKnown(status) === "wait" ? <Line quiet>Reading the week&apos;s load…</Line>
          : <Line quiet testid="bowling-load-needs-status">{LOAD_NEEDS_STATUS}</Line>)
        : mark.restricted ? <Line strong testid="bowling-load-status">{restrictedWords(mark.back, (d) => humanDay(d), mark.said)}</Line>
        : (
          <>
            {mark.chip ? <LoadChip chip={mark.chip} testid="bowling-load-chip"/> : <Line testid="bowling-load-count">{weekCount(row.overs7d)}</Line>}
            {said ? <Line testid="bowling-load-today">{said.line}</Line> : today.error ? <Unread what="today's overs" onRetry={retry}/> : null}
            {said?.chip && <LoadChip chip={said.chip} testid="bowling-load-limit"/>}
            <LoadSentence testid="bowling-load-sentence"/>
          </>
        )}
    </div>
  );
}

/** What the school has recorded about his conduct. Asked for only on a tap, and about him alone. */
export function ConductRecord({ child, role, self = false }) {
  const { rows, loading, error } = useLive("disciplinary_records", role, 0, { playerId: child.id });
  const mine = rows.filter((m) => m.playerId === child.id);
  const t = self ? "me" : "child";
  if (loading && !rows.length) return <Line quiet>Loading…</Line>;
  if (error) return <Line quiet>This would not load. Try again in a moment.</Line>;
  if (!mine.length) return <Line testid={`${t}-conduct-none`}>Nothing has been recorded.</Line>;
  return mine.map((m) => (
    <div key={m.id} data-testid={`${t}-matter-${m.id}`} style={{ border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, padding: T.space.md, display: "grid", gap: "2px" }}>
      <span style={{ ...T.role.label, color: T.content.secondary }}>{humanDay(m.occurredOn)} · {m.state}</span>
      <span style={{ ...T.role.body, color: T.content.primary }}>{m.body}</span>
      {m.outcome && <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Outcome: {m.outcome}</span>}
    </div>
  ));
}
