import { Fragment } from "react";
import { T, contrast } from "../../design/tokens.js";
import { personOf } from "../../lib/moments.js";
import { chipFill } from "../../ui/board.jsx";
import { oversOf, teamOf } from "../../lib/matchCentre.js";
import { Icon } from "../../ui/iconCore.jsx";
import { SideName } from "./bits.jsx";
import { overSummaryText } from "../../lib/announce.js";
import { superOverTitle } from "../../lib/superOver.js";

/**
 * The spectator's side of the Match Centre (Kameel's premium-feel checklist):
 * a moment on the board for a four, a six, a wicket and a milestone; a gentle
 * over summary between overs; the highlights, in order; and the board on a big
 * screen at the ground. Spectator surfaces only — the pad is built for speed
 * and trust and has none of it.
 */

/** The black or the white of the board, whichever reads better on a fill. */
const inkFor = (fill) => (contrast(fill, T.board.face) >= contrast(fill, T.board.figure) ? T.board.face : T.board.figure);

/**
 * A moment card (SCRBRD-133 §5, lib/moments.js), over the board's own
 * left-hand corner, never over the total, which stays where it is. A beat (a
 * four, a six) is the chip's colour and its one word; a big card the board's
 * lime (a wicket white, as the chip draws one) with its words, the line under
 * them and the small eyebrow above ("with a six"). Its time is moments.js's.
 * Reduced motion makes the entrance a cut (GLOBAL_CSS): it appears, holds and
 * goes. `moment` is a card: {kind, size, title, body, above}.
 *
 * A PERSON'S CARD (TV_GRAPHICS §3, §10: a batter out, a new batter, a new
 * bowler) is one layout on the board's white: what it is, his name, one line
 * of context, up to five rows, read from the fold `innings` the screen is
 * drawing now (lib/moments.js personOf()). The stripe at its edge is neutral:
 * a school's own colour comes only once the school has approved one.
 *
 * ON THE BIG SCREEN (`place`) a person's card stands in the panel under the
 * Board, as large as that room allows, and every other card on the Board's
 * corner: "board" draws only the second kind and "panel" only the first, so a
 * wicket never covers the overs, the rates or the batters (TV_GRAPHICS §2).
 */
export function MomentMark({ moment, big = false, announce = true, innings = null, place = null }) {
  if (!moment) return null;
  const bigMark = moment.size !== "beat";
  const person = personOf(moment, innings);
  if (place && (place === "panel") !== !!person) return null;
  if (place === "panel") return <PanelCard moment={moment} person={/** @type {any} */ (person)} announce={announce}/>;
  const fill = moment.kind === "wicket" || person ? T.board.figure : bigMark ? T.board.lime : chipFill(moment.kind);
  const ink = inkFor(fill);
  // Said once (WCAG 4.1.3): the card's words, and for a beat the ball's own line, as before ("Four: … for four");
  // on a family's screen a line naming a boy who is not his is gone (moments.js: `line.text` null), so just "Four".
  // The visible words are hidden from the region where it announces, so nothing is read twice.
  const words = [moment.above, moment.title, moment.body].filter(Boolean).join(". ") + (!bigMark && moment.line?.text ? `: ${moment.line.text}` : "");
  const hide = announce ? "true" : undefined;
  const small = big ? "max(12px, 2.4vmin)" : "12px", line = big ? "max(14px, 2.6vmin)" : "13px";
  return (
    <div data-testid="mc-moment" data-kind={moment.kind} data-size={moment.size} data-person={person ? "" : undefined}
      {...(announce ? { role: "status", "aria-live": "polite" } : { "aria-hidden": "true" })}
      className={bigMark ? "mc-moment-big" : "mc-moment"}
      style={{ position: "absolute", top: big ? T.space.xl : T.space.sm, left: big ? T.space.xl : T.space.lg, zIndex: 2,
        maxWidth: bigMark ? "58%" : "none", padding: bigMark ? `${T.space.sm} ${T.space.lg}` : `${T.space.xs} ${T.space.md}`,
        borderRadius: bigMark ? T.radius.md : T.radius.pill, background: fill, color: ink, boxShadow: T.elevation.md,
        borderLeft: person ? `${big ? "max(6px, 1vmin)" : "6px"} solid ${T.board.dim}` : undefined,
        fontFamily: T.type.body, fontWeight: 700, lineHeight: 1.25, display: "grid", gap: "2px",
        fontSize: big ? (bigMark ? "max(20px, 4.4vmin)" : "clamp(18px, 3vmin, 36px)") : (bigMark ? "16px" : "14px") }}>
      {moment.above && <span data-testid="mc-moment-above" aria-hidden={hide} style={{ fontSize: small, fontWeight: 600 }}>{moment.above}</span>}
      {person ? (
        <>
          <span data-testid="mc-moment-title" aria-hidden={hide} style={{ fontSize: small, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase" }}>{moment.title}</span>
          <span data-testid="mc-moment-name" aria-hidden={hide} style={{ overflowWrap: "anywhere" }}>{person.name}</span>
          {person.context && <span data-testid="mc-moment-body" aria-hidden={hide} style={{ fontWeight: 500, fontSize: line, overflowWrap: "anywhere" }}>{person.context}</span>}
          {person.rows.length > 0 && (
            <dl data-testid="mc-moment-rows" aria-hidden={hide} style={{ margin: "2px 0 0", display: "grid", gridTemplateColumns: "auto auto", justifyContent: "space-between",
              gap: `0 ${big ? "max(16px, 3vmin)" : T.space.lg}`, fontWeight: 500, fontSize: line }}>
              {person.rows.map(([k, v]) => (
                <Fragment key={k}><dt>{k}</dt><dd style={{ margin: 0, textAlign: "right", fontFamily: T.type.mono, fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{v}</dd></Fragment>
              ))}
            </dl>
          )}
        </>
      ) : (
        <>
          <span data-testid="mc-moment-title" aria-hidden={hide}>{moment.title}</span>
          {bigMark && moment.body && (
            <span data-testid="mc-moment-body" aria-hidden={hide} style={{ fontWeight: 500, fontSize: line, overflowWrap: "anywhere" }}>{moment.body}</span>
          )}
        </>
      )}
      {announce && <span className="sr-only" data-testid="mc-moment-said">{person ? personSaid(moment, person) : words}</span>}
    </div>
  );
}

/** A person's card in the big screen's panel: the same words and rows, laid across (display/DisplayView.jsx `.dv-card`). */
function PanelCard({ moment, person, announce }) {
  const hide = announce ? "true" : undefined;
  return (
    <div className="dv-cardbox">
      <div data-testid="mc-moment" data-kind={moment.kind} data-size={moment.size} data-person="" className="mc-moment-big dv-card"
        {...(announce ? { role: "status", "aria-live": "polite" } : { "aria-hidden": "true" })}>
        {moment.above && <span data-testid="mc-moment-above" aria-hidden={hide} className="dv-cardtitle">{moment.above}</span>}
        <span data-testid="mc-moment-title" aria-hidden={hide} className="dv-cardtitle">{moment.title}</span>
        <span data-testid="mc-moment-name" aria-hidden={hide} className="dv-cardname">{person.name}</span>
        {person.context && <span data-testid="mc-moment-body" aria-hidden={hide} className="dv-cardline">{person.context}</span>}
        {person.rows.length > 0 && (
          <dl data-testid="mc-moment-rows" aria-hidden={hide}>
            {person.rows.map((/** @type {[string, string]} */ [k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        )}
        {announce && <span className="sr-only" data-testid="mc-moment-said">{personSaid(moment, person)}</span>}
      </div>
    </div>
  );
}

/** A person's card, said once. @param {any} moment @param {any} person */
const personSaid = (moment, person) => [moment.above, moment.title, person.name, person.context, ...person.rows.map((/** @type {[string, string]} */ [k, v]) => `${k} ${v}`)]
  .filter(Boolean).join(". ");

// The words are lib/announce.js's, shared with the public page's live region.
export { overSummaryText };

/**
 * The gentle over summary between overs: the generator's end-of-over line, for
 * a few seconds. `announce={false}` where a page has a live region of its own
 * (the public page's), so the same over is not said twice.
 */
export function OverSummary({ item, big = false, announce = true }) {
  if (!item) return null;
  return (
    <div data-testid="mc-over-summary" {...(announce ? { role: "status", "aria-live": "polite" } : { "aria-hidden": "true" })} className="mc-moment"
      style={{ padding: big ? `${T.space.md} ${T.space.xl}` : `${T.space.sm} ${T.space.lg}`, borderRadius: T.radius.lg,
        background: big ? "transparent" : T.surface.raised, border: `1px solid ${big ? T.board.rule : T.line.normal}`,
        color: big ? T.board.figure : T.content.primary, fontFamily: T.type.body,
        fontSize: big ? "clamp(18px, 3vmin, 40px)" : "15px", lineHeight: 1.4 }}>
      {overSummaryText(item)}
    </div>
  );
}

/** One highlight: where it fell, its mark, its words. */
function Highlight({ item }) {
  const fill = item.kind === "milestone" ? T.board.lime : item.kind === "wicket" ? T.board.figure : chipFill(item.kind);
  const mark = item.kind === "four" ? "4" : item.kind === "six" ? "6" : item.kind === "wicket" ? "W" : <Icon name="sparkles" size={14}/>;
  return (
    <li data-testid="mc-highlight" data-kind={item.kind} data-key={item.key}
      style={{ display: "flex", gap: T.space.sm, alignItems: "flex-start", padding: `${T.space.sm} ${T.space.md}`, borderTop: `1px solid ${T.line.subtle}` }}>
      <span style={{ ...T.role.figure.sm, color: T.content.secondary, width: "40px", flexShrink: 0 }}>{item.over}.{item.ball}</span>
      <span aria-hidden="true" style={{ flexShrink: 0, width: "24px", height: "24px", borderRadius: T.radius.pill, display: "inline-flex",
        alignItems: "center", justifyContent: "center", background: fill, color: inkFor(fill), border: `1px solid ${T.line.strong}`,
        fontFamily: T.type.mono, fontSize: "13px", fontWeight: 500 }}>{mark}</span>
      <span style={{ ...T.role.body, color: T.content.primary, fontWeight: item.kind === "four" || item.kind === "six" ? 400 : 600, minWidth: 0 }}>{item.text}</span>
    </li>
  );
}

/** The kinds a highlight is. */
export const HIGHLIGHT_KINDS = new Set(["four", "six", "wicket", "milestone"]);

/** Every boundary, wicket and milestone of the match, in the order they came. */
export function Highlights({ match, innings, commentary }) {
  const items = commentary.filter((c) => HIGHLIGHT_KINDS.has(c.kind));
  if (!items.length) return null;
  const byInnings = [...new Set(items.map((i) => i.innings))];
  return (
    <section data-testid="mc-highlights" aria-label="Highlights"
      style={{ border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, overflow: "hidden", background: T.surface.raised }}>
      <h2 style={{ ...T.role.label, color: T.content.secondary, margin: 0, padding: `${T.space.sm} ${T.space.md}`,
        borderBottom: `1px solid ${T.line.normal}`, display: "flex", gap: T.space.xs, alignItems: "center" }}>
        <Icon name="sparkles"/>Highlights
      </h2>
      {byInnings.map((n) => (
        <div key={n}>
          {byInnings.length > 1 && innings[n] && (
            <h3 style={{ ...T.role.label, color: T.content.secondary, margin: 0, padding: `${T.space.sm} ${T.space.md}`, background: T.surface.base }}>
              {innings[n].superOver != null && `${superOverTitle(innings[n].superOver)} · `}<SideName side={teamOf(match, innings[n])}/> innings
            </h3>
          )}
          <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {items.filter((i) => i.innings === n).map((i) => <Highlight key={i.key} item={i}/>)}
          </ol>
        </div>
      ))}
    </section>
  );
}

// ── CRI-1.7: the result view (G15) ──

/**
 * After full time the Summary is the result, not the live board (CRI-1.7):
 * the result sentence the header says, on the board's own black face, with
 * every innings' total under it — the match's innings, then a super over's —
 * and, below it, each innings in the facts the innings break gives (its top
 * scorers, its best bowling). Every figure is the fold's; every name is the
 * one the page's log carries, so on the public page it is the name rule's
 * (publicName(): an initial and surname with consent, else "Batter").
 */
export function ResultBoard({ match, innings, result, testid = "mc-result-view" }) {
  const B = T.board;
  const rows = innings.map((inn, i) => ({ inn, i })).filter(({ inn }) => !!inn);
  return (
    <section data-testid={testid} aria-label="Result"
      style={{ background: B.face, color: B.figure, borderRadius: T.radius.lg, border: `1px solid ${B.rule}`, padding: `${T.space.md} ${T.space.lg}`,
        display: "grid", gap: T.space.sm }}>
      <span style={{ ...T.role.label, color: B.dim }}>Result</span>
      <p data-testid="mc-result-sentence" style={{ ...T.role.title.md, color: B.figure, margin: 0, overflowWrap: "anywhere" }}>{result || "Match complete"}</p>
      {rows.length > 0 && (
        <ol style={{ listStyle: "none", margin: 0, padding: 0, borderTop: `1px solid ${B.rule}` }}>
          {rows.map(({ inn, i }) => (
            <li key={i} data-testid="mc-result-row" data-innings={i}
              style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: `0 ${T.space.md}`,
                padding: `${T.space.xs} 0`, borderBottom: `1px solid ${B.rule}` }}>
              <span style={{ ...T.role.body, color: B.figure, minWidth: 0, overflowWrap: "anywhere" }}>
                {inn.superOver != null && <span style={{ color: B.dim }}>{superOverTitle(inn.superOver)} · </span>}
                <SideName side={teamOf(match, inn)}/>
              </span>
              <span style={{ fontFamily: T.type.mono, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                <span data-testid="mc-result-total" style={{ ...T.role.figure.md, color: B.figure }}>{inn.runs}/{inn.wickets}</span>
                <span style={{ fontFamily: T.type.body, fontSize: "13px", color: B.dim }}> ({oversOf(inn.balls)} ov)</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// BIG-SCREEN MODE moved to bigscreen.jsx (SCRBRD-133 D11): it is the ground
// display's own view now, which the public page's graph must not reach through
// this file.
