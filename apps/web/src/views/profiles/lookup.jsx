/**
 * A BOY A COACH LOOKED UP (Kameel, 29 Dec 2026: "A coach from the same school can see ratings"; db/250,
 * docs/design/GA-I26a_assessment_history.md §3.1). The coach of another side at his school reads this in place of the
 * boy's page: his name, side and age group (never his date of birth, db/260), his match figures and form, and where each skill stands with its day.
 *
 * READ ONLY, AND THE WHOLE OF IT. One read, `coach_lookup`, which answers these and nothing else and writes who
 * looked. No history, target, note, injury, load or contact is asked for, and there is no button to one. The words say
 * figures and days: no band word, no colour for a low score (GA-I26a §4.4); the bars are the Skills page's own.
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { ageGroupWords, bookNote, humanDob } from "../../lib/format.js";
import { useBoyRead } from "../../lib/live.js";
import { readState } from "../../lib/readState.js";
import { FIGURE_WORDS, figureLines, formWords, monogramOf, sideWords } from "../../lib/playerPage.js";
import { RUBRIC_MAX, SKILL_CATEGORIES, radarLabelOf } from "../../lib/radar.js";
import { BarRow, ChartFrame } from "../../ui/charts/kit.jsx";
import { CantSeePage } from "../../ui/cantSee.jsx";
import { ReadState } from "../../ui/primitives.jsx";

const body = (size = "15px") => ({ ...T.role.body, fontSize: size, color: T.content.primary, margin: 0 });
const quiet = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 });
const card = () => ({ display: "grid", gap: T.space.md, minWidth: 0, boxSizing: "border-box", padding: T.space.lg,
  background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg });

export const LOOKUP_LINE = "You see his figures and ratings. His own coaches keep their notes.";

/** His skills by group, in the Skills page's order; a group nobody has rated is not drawn. */
const groupsOf = (/** @type {any[]} */ ratings) => {
  const seen = [...new Set(ratings.map((r) => r.category))];
  return [...SKILL_CATEGORIES.filter((c) => seen.includes(c)), ...seen.filter((c) => !SKILL_CATEGORIES.includes(c))]
    .map((c) => ({ key: c, items: ratings.filter((r) => r.category === c) }));
};

/** Who he is: the head of this page, and of the card Squad draws for him. */
function Head({ player: p, close = null }) {
  const mono = monogramOf(p);
  return (
    <header style={{ display: "flex", gap: T.space.md, alignItems: "flex-start" }}>
      <div aria-hidden="true" style={{ flexShrink: 0, width: "56px", height: "56px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
        border: `2px solid ${T.line.strong}`, background: T.surface.base, ...(mono.number ? T.role.figure.md : T.role.title.md), color: T.content.primary }}>{mono.text}</div>
      <div style={{ minWidth: 0, flex: 1, display: "grid", gap: T.space.xs }}>
        <h2 data-testid="lookup-name" style={{ ...T.role.title.lg, fontSize: "24px", color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>{p.name}</h2>
        <p data-testid="lookup-side" style={quiet()}>{sideWords(p)}</p>
        {ageGroupWords(p.ageGroup) && <p data-testid="lookup-age-group" style={quiet()}>{ageGroupWords(p.ageGroup)}</p>}
      </div>
      {close}
    </header>
  );
}

/** Squad's card for a boy of another side: who he is, and the one door to his figures and ratings. */
export function LookupDoor({ player: p, onOpen, onClose }) {
  return (
    <section data-testid="squad-lookup" aria-label={p.name} style={card()}>
      <Head player={p} close={
        <button type="button" className="pressBtn" onClick={onClose} aria-label={`Close ${p.name}'s panel`} data-testid="squad-lookup-close" style={{
          flexShrink: 0, minWidth: `${T.floor.target}px`, minHeight: `${T.floor.target}px`, margin: `-${T.space.sm} -${T.space.sm} 0 0`,
          background: "none", border: "none", cursor: "pointer", color: T.content.secondary, fontSize: "18px" }}>✕</button>}/>
      {onOpen && (
        <button type="button" className="pressBtn os-state" data-testid="squad-lookup-open" onClick={onOpen} style={{
          minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer", justifySelf: "start",
          border: `1px solid ${T.line.strong}`, background: T.surface.interactive, color: T.content.primary, ...T.role.control, fontWeight: 600 }}>
          His figures and ratings
        </button>
      )}
    </section>
  );
}

/** @param {{ player: any, role: string }} p */
export default function LookupPage({ player: p, role }) {
  const [nonce, setNonce] = useState(0);
  const read = useBoyRead("coach_lookup", role, p.id, nonce);
  const said = readState(read, { what: "his figures and ratings" });
  const him = read.rows[0] ?? null;
  // Answered with nothing: the server does not open him to this account (he has left, or moved school).
  if (said.state === "empty") return <CantSeePage testid="lookup-refused"/>;
  const figures = him && figureLines(him);
  const note = him && bookNote(him);
  return (
    <article data-testid="lookup-page" aria-label={p.name} style={{ display: "grid", gap: T.space.md, width: "100%", maxWidth: "760px", minWidth: 0 }}>
      <div style={card()}>
        <Head player={p}/>
        <p data-testid="lookup-line" style={body()}>{LOOKUP_LINE}</p>
      </div>
      {!him ? <div style={card()}><ReadState testId="lookup-read-state" read={said} onRetry={() => setNonce((n) => n + 1)}/></div> : (
        <>
          <ChartFrame title="His figures" data-testid="lookup-figures">
            <div style={{ display: "grid", gap: T.space.sm }}>
              {!figures?.bat && !figures?.bowl && <p style={quiet()}>{FIGURE_WORDS.none}</p>}
              {figures?.bat && <p data-testid="lookup-bat" style={body()}>{figures.bat}</p>}
              {figures?.sr && <p style={quiet()}>{figures.sr}</p>}
              {figures?.bowl && <p data-testid="lookup-bowl" style={body()}>{figures.bowl}{figures.econ ? ` · ${figures.econ}` : ""}</p>}
              {note && <p style={quiet()}>{note}</p>}
            </div>
          </ChartFrame>
          {him.last.length > 0 && (
            <ChartFrame title="His form" say="His last innings for his side, the newest first." data-testid="lookup-form">
              <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {him.last.map((i, n) => (
                  <li key={n} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: `0 ${T.space.md}`, padding: `${T.space.sm} 0`, borderTop: n ? `1px solid ${T.line.subtle}` : "none" }}>
                    <span style={{ ...body(), fontVariantNumeric: "tabular-nums" }}>{formWords(i)}</span>
                    <span style={quiet()}>{humanDob(i.on)}</span>
                  </li>
                ))}
              </ol>
            </ChartFrame>
          )}
          {him.ratings === null ? <p data-testid="lookup-ratings-off" style={quiet()}>Skills is switched off at your school, so his ratings are not shown.</p>
           : !him.ratings.length ? (
            <ChartFrame title="His ratings" data-testid="lookup-unrated"><p style={quiet()}>Nobody has rated him yet.</p></ChartFrame>
           ) : groupsOf(him.ratings).map((g, n) => (
            <ChartFrame key={g.key} title={radarLabelOf(g.key)}
              say={n ? null : `His ratings: his coach's score for each skill, out of ${RUBRIC_MAX}, and the day it was given.`} data-testid={`lookup-ratings-${g.key}`}>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.lg }}>
                {g.items.map((s) => (
                  <li key={s.metric} data-testid={`lookup-rating-${s.metric}`} style={{ display: "grid", gap: T.space.xs }}>
                    <BarRow label={radarLabelOf(s.metric)} text={s.score} value={s.score} max={RUBRIC_MAX}/>
                    <span style={{ ...quiet(), fontSize: "13px" }}>{humanDob(s.on)}</span>
                  </li>
                ))}
              </ul>
            </ChartFrame>
          ))}
        </>
      )}
    </article>
  );
}
