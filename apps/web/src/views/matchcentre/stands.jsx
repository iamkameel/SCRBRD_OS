import { useState } from "react";
import { T } from "../../design/tokens.js";
import { ChartFrame, EmptyFrame, litColor } from "../../ui/charts/kit.jsx";
import { ChartTable } from "../../ui/ChartTable.jsx";
import { extrasOf, oversOf, teamOf } from "../../lib/matchCentre.js";
import { isSuperOver, superOverTitle, superOversOf } from "../../lib/superOver.js";
import { fallOf, nthOf, outsideStands, standsOf } from "../../lib/stands.js";
import { SourceLine } from "../../ui/sourceLine.jsx";
import { ballsLine } from "../../ui/sourced.jsx";
import { InningsToggle } from "./inningsToggle.jsx";
import { Quiet } from "./bits.jsx";

/**
 * THE MATCH TOLD IN PICTURES, for the signed-in Match Centre (Kameel, 28 Dec
 * 2026): the stands of an innings, and the fall of its wickets. The chart
 * kit's look (ui/charts/kit.jsx) and the fold's figures (lib/stands.js). The
 * public page keeps its own lists (tabs-core.jsx, scorecard.jsx): neither of
 * these is imported there.
 *
 * Nothing moves. A wicket is a place on a line, a score and an over; who it
 * was is there for whoever asks, in the words the scorecard already uses.
 */

const small = () => ({ fontFamily: T.type.body, fontSize: `${T.floor.read}px`, lineHeight: 1.4, color: T.content.secondary });
const sum = () => ({ ...small(), fontSize: "14px" });
/** "1 ball", "32 balls". @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const fig = { fontVariantNumeric: "tabular-nums" };

/** Why there are no stands to draw, in words. @param {any} inn */
const noStands = (inn) => (inn.summarised
  ? "This innings came from the scorebook. The book has no balls, so who made what in each stand is not known."
  : "No partnership yet. The first one shows here as soon as a ball is bowled.");

/** One of the pair: his whole name, his runs in this stand, and behind them the band as long as those runs. */
function Half({ who, most, right = false, strong }) {
  const hue = (/** @type {number} */ pct) => `color-mix(in srgb, ${litColor("bat")} ${pct}%, transparent)`;
  return (
    <span style={{ position: "relative", isolation: "isolate", display: "grid", gap: "1px", alignContent: "center", minWidth: 0, textAlign: right ? "right" : "left", padding: `0 ${T.space.sm}` }}>
      {who.runs > 0 && (
        <span aria-hidden="true" data-testid="stand-share" style={{ position: "absolute", zIndex: -1, top: 0, bottom: 0, [right ? "left" : "right"]: 0, width: `${Math.max(3, (who.runs / most) * 100)}%`,
          background: `linear-gradient(to ${right ? "right" : "left"},${strong ? `${hue(12)},${hue(34)}` : `${T.chart.quietA},${T.chart.quietB}`})`,
          borderRadius: right ? `0 ${T.radius.sm} ${T.radius.sm} 0` : `${T.radius.sm} 0 0 ${T.radius.sm}` }}/>
      )}
      <span style={{ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.25, fontWeight: 500, color: T.content.primary, overflowWrap: "anywhere" }}>{who.name}</span>
      <span style={{ ...fig, fontFamily: T.type.body, fontSize: "17px", lineHeight: 1.2, fontWeight: strong ? 700 : 600, color: T.content.primary }}>{who.runs}</span>
    </span>
  );
}

/**
 * One stand. The band behind the pair grows out from the middle, each side as
 * long as that boy's runs against the most any boy made in one stand of this
 * innings, so the big stand is the big shape and a lopsided one leans.
 */
function StandLine({ r, most, lit, testid }) {
  const note = r.open ? "still together" : r.unbroken ? "unbroken" : r.retired ? `ended when ${r.retired} retired` : null;
  return (
    <li data-testid={testid} data-runs={r.runs} data-lit={lit || undefined} style={{ padding: `${T.space.sm} 0`, borderTop: `1px solid ${T.chart.rule}` }}>
      <p style={{ ...small(), margin: `0 0 ${T.space.xs}`, textAlign: "center" }}>{nthOf(r.wicket)} wicket{note && <>, <span style={{ color: T.content.primary, fontWeight: 600 }}>{note}</span></>}</p>
      <div style={{ minHeight: "56px", display: "grid", gridTemplateColumns: "minmax(0,1fr) auto minmax(0,1fr)", alignItems: "stretch" }}>
        <Half who={r.one} most={most} strong={lit}/>
        <span style={{ display: "grid", alignContent: "center", justifyItems: "center", minWidth: "64px", padding: "4px 6px" }}>
          <span className="sr-only">Together: </span>
          <span style={{ ...fig, fontFamily: T.type.body, fontSize: "20px", lineHeight: 1.1, fontWeight: 700, color: T.content.primary }}>{r.runs}</span>
          <span style={{ ...small(), ...fig, whiteSpace: "nowrap" }}>{count(r.balls, "ball", "balls")}</span>
          {r.extras > 0 && <span style={{ ...small(), ...fig, whiteSpace: "nowrap" }}>{count(r.extras, "extra", "extras")}</span>}
        </span>
        <Half who={r.two} most={most} right strong={lit}/>
      </div>
    </li>
  );
}

/** Extras, overs and the total: what the stands come to. */
function Foot({ inn }) {
  const ex = extrasOf(inn).total, outside = outsideStands(inn);
  const cell = (/** @type {string} */ l, /** @type {import("react").ReactNode} */ v, /** @type {string} */ align) => (
    <div style={{ minWidth: 0, textAlign: /** @type {any} */ (align) }}>
      <dt style={small()}>{l}</dt>
      <dd style={{ ...fig, margin: 0, fontFamily: T.type.body, fontSize: "17px", fontWeight: 600, color: T.content.primary }}>{v}</dd>
    </div>
  );
  return (
    <>
      <dl data-testid="stands-foot" style={{ margin: 0, padding: `${T.space.md} 0 0`, borderTop: `1px solid ${T.line.normal}`, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: T.space.sm }}>
        {cell("Extras", ex ?? "–", "left")}{cell("Overs", oversOf(inn.balls), "center")}{cell("Total", `${inn.runs}/${inn.wickets}`, "right")}
      </dl>
      {outside > 0 && <p style={{ ...sum(), margin: `${T.space.sm} 0 0` }}>{count(outside, "penalty run is", "penalty runs are")} in the total and in no stand.</p>}
    </>
  );
}

/**
 * An innings' stands. The figure is the biggest; the sentence says whose.
 * @param {{ inn: any, title?: string, source?: import("react").ReactNode, testid?: string, rowTestid?: string }} p
 */
export function StandsCard({ inn, title = "Partnerships", source = null, testid = "mc-stands", rowTestid = "mc-partnership" }) {
  const rows = standsOf(inn);
  if (!rows.length) return <ChartFrame title={title} data-testid={testid}><EmptyFrame testid={`${testid}-empty`}>{noStands(inn)}</EmptyFrame></ChartFrame>;
  const big = rows.reduce((a, r) => (r.runs > a.runs ? r : a));
  const most = Math.max(1, ...rows.flatMap((r) => [r.one.runs, r.two.runs]));
  const say = big.runs > 0
    ? `${big.one.name} and ${big.two.name} ${big.open ? "have added" : "added"} ${big.runs} off ${count(big.balls, "ball", "balls")} for the ${nthOf(big.wicket)} wicket${rows.length > 1 ? ", the most of the innings" : ""}.`
    : "No stand has added a run yet.";
  const table = [{ caption: "Partnerships, in the order they were made", columns: ["Wicket", "First batter", "Runs", "Other batter", "Runs", "Extras", "Together", "Balls"], text: [1, 3],
    rows: rows.map((r) => [`${nthOf(r.wicket)}${r.unbroken ? " (unbroken)" : r.retired ? " (retired)" : ""}`, r.one.name, r.one.runs, r.two.name, r.two.runs, r.extras, r.runs, r.balls]) }];
  return (
    <ChartFrame title={title} figure={big.runs} unit={big.runs === 1 ? "run" : "runs"} say={say} source={source} data-testid={testid}>
      {/* No wider than a pair can be read across: at a desk a name would stand a hand's width from its band. */}
      <div style={{ maxWidth: "680px" }}>
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r) => <StandLine key={r.key} r={r} most={most} lit={r === big && big.runs > 0} testid={rowTestid}/>)}
        </ol>
        <Foot inn={inn}/>
      </div>
      <ChartTable testid="partnership-table" tables={table}/>
    </ChartFrame>
  );
}

/** The Partnerships tab, signed in: the innings chosen, then each super over's two, apart. */
export function StandsTab({ match, innings, inningsSel, setInningsSel }) {
  const sel = innings[inningsSel] && !isSuperOver(innings[inningsSel]) ? inningsSel : innings.findIndex((x) => x && !isSuperOver(x));
  const inn = innings[sel];
  if (!inn) return <Quiet testid="mc-partnerships-empty">Nothing has been scored yet.</Quiet>;
  return (
    <section data-testid="mc-partnerships" aria-label="Partnerships" style={{ display: "grid", gap: T.space.lg }}>
      <InningsToggle match={match} innings={innings} inningsSel={sel} setInningsSel={setInningsSel}/>
      <StandsCard key={sel} inn={inn} source={<SourceLine {...ballsLine(`${teamOf(match, inn).full} innings`, inn.balls ?? 0)} testid="source-line-stands"/>}/>
      {superOversOf(innings).flatMap((p) => p.at.map((i) => (
        <StandsCard key={i} inn={innings[i]} title={`${superOverTitle(p.n)}: ${teamOf(match, innings[i]).full}`} testid="mc-stands-super" rowTestid="mc-partnership-super"/>
      )))}
    </section>
  );
}

/**
 * THE FALL OF WICKETS: one strip, a place for each wicket the side has to
 * lose, the score and the over at each that fell; a tap says who. In rows of
 * five on a phone, so each place is wide enough for a thumb and none is off
 * the edge. The ring is the kit's mark for a wicket and no more is made of it.
 */
export function FallStrip({ inn }) {
  const [at, setAt] = useState(/** @type {number | null} */ (null));
  const places = fallOf(inn), fell = places.filter((p) => p != null);
  const open = fell.find((p) => p.n === at) ?? null;
  const score = (/** @type {any} */ p) => (p.runs == null ? "–" : p.runs);
  const over = (/** @type {any} */ p) => (p.overs == null ? "–" : p.overs);
  const said = (/** @type {any} */ p) => `${p.runs == null ? "score not recorded" : `${p.runs} for ${p.n}`}, ${p.overs == null ? "over not recorded" : `${p.overs} overs`}`;
  const lost = inn.wickets ?? 0;
  const table = [{ caption: "Fall of wickets", columns: ["Wicket", "Out", "Score", "Overs"], text: [1], rows: fell.map((p) => [p.n, p.who, p.runs, p.overs]) }];
  return (
    <ChartFrame title="Fall of wickets" data-testid="mc-fow" sx={{ marginTop: T.space.lg }}>
      {!fell.length ? (
        <p data-testid="mc-fow-none" style={{ ...sum(), margin: 0 }}>{lost > 0 ? `The scorebook says ${count(lost, "wicket", "wickets")} fell, but not when.` : "No wicket has fallen."}</p>
      ) : (
        <>
          <style>{`.fowStrip{grid-template-columns:repeat(5,minmax(0,1fr))}@media (max-width:299.98px){.fowStrip{grid-template-columns:repeat(auto-fill,minmax(44px,1fr))}}@media (min-width:600px){.fowStrip{grid-template-columns:repeat(${Math.max(5, places.length)},minmax(0,1fr))}}`}</style>
          <ol className="fowStrip" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", rowGap: T.space.md }}>
            {places.map((p, i) => {
              const on = p != null && p === open;
              const dot = <span aria-hidden="true" style={{ position: "relative", display: "block", width: "100%", height: "22px" }}>
                <span style={{ position: "absolute", top: "10px", left: 0, right: 0, height: "2px", background: T.chart.track }}/>
                <span style={{ ...small(), ...fig, position: "absolute", left: "50%", top: 0, marginLeft: "-11px", width: "22px", height: "22px", boxSizing: "border-box", display: "grid", placeItems: "center", lineHeight: 1, borderRadius: "50%",
                  background: on ? T.content.primary : T.surface.raised, border: `2px solid ${p ? (on ? T.content.primary : T.semantic.critical) : T.chart.track}`, color: on ? T.surface.raised : p ? T.content.primary : T.content.tertiary, fontWeight: 600 }}>{i + 1}</span>
              </span>;
              if (!p) return <li key={i} aria-hidden="true">{dot}</li>;
              return (
                <li key={i} data-testid="mc-fow-place">
                  <button type="button" className="pressBtn os-state" aria-pressed={on} aria-label={`${nthOf(p.n)} wicket: ${said(p)}`} onClick={() => setAt(on ? null : p.n)}
                    style={{ display: "grid", justifyItems: "center", gap: "3px", width: "100%", minHeight: `${T.floor.target}px`, padding: 0, margin: 0, border: 0, borderRadius: T.radius.sm, background: "transparent", color: "inherit", cursor: "pointer" }}>
                    {dot}
                    <span style={{ ...fig, fontFamily: T.type.body, fontSize: "16px", lineHeight: 1.2, fontWeight: 600, color: T.content.primary }}>{score(p)}</span>
                    <span style={{ ...small(), ...fig, lineHeight: 1.2 }}>{over(p)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p role="status" data-testid="mc-fow-who" style={{ ...sum(), margin: `${T.space.md} 0 0`, minHeight: "1.4em", overflowWrap: "anywhere" }}>
            {open ? <><b style={{ color: T.content.primary, fontWeight: 600 }}>{open.who}</b>, {said(open)}.</> : "The score, and the over under it. Tap a wicket to see who was out."}
          </p>
          <ChartTable testid="fow-table" tables={table}/>
        </>
      )}
    </ChartFrame>
  );
}
