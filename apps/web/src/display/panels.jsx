import { useMemo } from "react";
import { Over } from "../ui/board.jsx";
import { oversOf } from "../lib/matchCentre.js";
import { areasPanel, bowlingPanel, breakPanel, fallOfWicket, overRows, partnershipPanel, pretossPanel, resultPanel, stoppedPanel, summaryPanel } from "./data.js";
import { wormOf } from "../lib/chartSeries.js";
import { Worm } from "../ui/charts/worm.jsx";
import { SourcedPlain, ballsLine } from "../ui/sourced.jsx";
import { FlipLogo } from "../ui/flipLogo.jsx";

/**
 * The ground display's panels (SCRBRD-133 §2.2): 1 the worm with the par
 * (G2), 2 the partnership, 3 the over story (static rows, §6.2's display
 * form), 4 bowling, 7 the fall of a wicket (an interrupt), 8 the innings
 * break, 9 the result, 10 stopped, 11 before the toss; and, as pages of the
 * break and the result (TV_GRAPHICS §10), how the wickets fell, the match
 * summary and the whole side's runs by area.
 *
 * Drawn in the board's own colours (the display's CSS variables: Daylight
 * lifts the dim one, D14), every size max(floor, vmin) from DisplayView's
 * sheet, nothing pressed. Every figure and label comes from display/data.js;
 * nothing here names anybody the innings did not.
 */

const nth = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** The over at the ground's size (ui/board.jsx Over). */
export const Chips = (/** @type {any} */ p) => (p.marks?.length || p.toCome || p.last ? <Over size="big" testid="display-over" {...p}/> : null);

/** A share of a whole as a bar, with its words beside it (colour is never alone). */
const Bar = ({ of, value }) => (
  <span className="dv-bar" aria-hidden="true"><span style={{ width: `${of > 0 ? Math.max(2, Math.round((value / of) * 100)) : 0}%` }}/></span>
);

/** The board's own colours for a chart on the display (Daylight lifts the dim one). */
const BOARD_PALETTE = Object.freeze({ main: "var(--dv-figure)", dim: "var(--dv-dim)", target: "var(--dv-lime)", par: "var(--dv-lime)",
  rule: "var(--dv-rule)", text: "var(--dv-dim)", label: "var(--dv-figure)" });

/**
 * Panel 1: the worm (§2.2, §3.3's worm column) — the innings in play, the
 * other dim in a chase, wickets as W, the target solid and the par dashed,
 * every line named in the legend. The par is the server's (GET …/par).
 */
function WormPanel({ match, played, index, events, report }) {
  const w = useMemo(() => wormOf({ match, played, index, events, overs: match?.overs ?? 20, report }), [match, played, index, events, report]);
  if (!w) return null;
  return (
    <section data-testid="display-panel-worm" aria-label="Worm" className="dv-fill">
      <h2 className="dv-title">Worm</h2>
      {/* CRI-2.2: the line in the display's own ink and class, under the worm. The plot takes the room the panel has
          left (DisplayView.jsx .dv-fill, slice 23), between 48px and 30vmin, so the axis, the legend and this line stay
          on the screen at every size — a phone at 320 wide as much as a 1440p TV. */}
      <SourcedPlain line={ballsLine(played.filter(Boolean).length > 1 ? "Both innings" : "This innings", played.reduce((n, x) => n + (x?.balls ?? 0), 0))}
        className="dv-small" testid="source-line-display-worm">
        <Worm lines={w.lines} balls={w.balls} target={w.target} par={w.par} revised={w.revised} umpiresPar={w.umpiresPar}
          palette={BOARD_PALETTE} said={w.said} height="auto" textClass="dv-small" testid="display-worm"/>
      </SourcedPlain>
    </section>
  );
}

function Partnership({ inn }) {
  const p = partnershipPanel(inn);
  if (!p) return null;
  const most = Math.max(1, ...p.batters.map((b) => b.runs));
  const best = Math.max(1, p.runs, ...p.earlier.map((e) => e.runs));
  return (
    <section data-testid="display-panel-partnership" aria-label="Partnership">
      <h2 className="dv-title">Partnership · {nth(p.wicket)} wicket · <span className="dv-fig">{p.runs} ({p.balls})</span></h2>
      <div className="dv-grid2">
        {p.batters.map((b) => (
          <div key={b.id} className="dv-share dv-text">
            <span className="dv-name">{b.name}</span>
            <Bar of={most} value={b.runs}/>
            <span className="dv-fig">{b.runs} ({b.balls})</span>
          </div>
        ))}
      </div>
      <p className="dv-small dv-dim">Extras {p.extras} · run rate {p.rate}</p>
      {p.earlier.length > 0 && (
        <ol className="dv-list dv-small">
          {p.earlier.slice(-4).map((e) => (
            <li key={e.wicket} className="dv-share">
              <span className="dv-dim">{nth(e.wicket)}</span>
              <Bar of={best} value={e.runs}/>
              <span className="dv-fig">{e.runs} ({e.balls})</span>
              <span className="dv-dim dv-name">{e.names}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function OverStory({ inn, events, fold, n }) {
  // The score after each over is the fold's own, re-folded to that over's end:
  // done once per read, not once per paint.
  const rows = useMemo(() => overRows(inn, { events, fold, n }), [inn, events, fold, n]);
  if (!rows.length) return null;
  return (
    <section data-testid="display-panel-overs" aria-label="Over story">
      <h2 className="dv-title">Over story</h2>
      <ol className="dv-list">
        {rows.map((r, i) => (
          <li key={r.over} className="dv-over dv-text" data-lit={i === 0 ? "true" : undefined}>
            <span className="dv-fig dv-over-no">{r.over}</span>
            <span className="dv-name">{r.bowler}</span>
            <Chips marks={r.chips} label={`Over ${r.over}`}/>
            <span className="dv-fig">{r.figure}</span>
            {r.score && <span className="dv-fig dv-score">{r.score}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Panel 4: one table, in the order they came on; the one bowling now has the board's lime mark and its full white (TV_GRAPHICS §10). */
function Bowling({ inn }) {
  const b = bowlingPanel(inn);
  if (!b) return null;
  return (
    <section data-testid="display-panel-bowling" aria-label="Bowling">
      <h2 className="dv-title">Bowling</h2>
      <table className={`dv-table dv-bowlers ${b.bowlers.length > 5 ? "dv-small" : "dv-text"}`}>
        <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">M</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr></thead>
        <tbody>
          {b.bowlers.map((x) => (
            <tr key={x.id} data-now={x.now ? "true" : undefined}>
              <th scope="row"><span className="dv-mark" aria-hidden="true">●</span>{x.now && <span className="sr-only">bowling now: </span>}{x.name}</th>
              <td>{x.overs}</td><td>{x.maidens}</td><td>{x.runs}</td><td className="dv-w">{x.wickets}</td><td>{x.economy}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function FallOfWicket({ inn, commentary, n }) {
  const f = fallOfWicket(inn);
  if (!f) return null;
  // The wicket's own line from the shared generator — on /display the public
  // projection's words, the shot and where it went included (db/78) — its
  // first sentence: the rest is the figures drawn below it.
  const said = [...(commentary ?? [])].reverse().find((c) => c.kind === "wicket" && c.innings === n)?.text?.split(/(?<=\.)\s+/)[0] ?? null;
  return (
    <section data-testid="display-panel-fow" aria-label="Fall of wicket">
      <h2 className="dv-title">Fall of wicket · {nth(f.wicket)}</h2>
      {said && <p className="dv-text" data-testid="display-fow-line" style={{ margin: 0 }}>{said}</p>}
      <p className="dv-sub" style={{ margin: 0 }}>
        <span className="dv-name">{f.batter.name}</span>{f.batter.runs != null && <span className="dv-fig"> {f.batter.runs} ({f.batter.balls})</span>}
      </p>
      {f.batter.how && <p className="dv-text" style={{ margin: 0 }}>{f.batter.how}</p>}
      <p className="dv-text dv-dim" style={{ margin: 0 }}>Score at the fall <span className="dv-fig">{f.score}</span> ({f.overs} ov)</p>
      {f.stand && <p className="dv-small dv-dim" style={{ margin: 0 }}>The stand: <span className="dv-fig">{f.stand.runs} ({f.stand.balls})</span>, {f.stand.names}</p>}
      {f.next && <p className="dv-text" style={{ margin: 0 }}>In: <span className="dv-name">{f.next}</span></p>}
    </section>
  );
}

/**
 * Panel 8, the innings break, in pages a dwell each (data.js holdPages()): how
 * the innings was built (its opening, middle and last overs, limited overs
 * only) above the top scorers; then how its wickets fell, all of them, by
 * over. The target stays at the head of both.
 */
function InningsBreak({ match, played, page = null }) {
  const b = breakPanel(match, played);
  if (!b) return null;
  const Fact = ({ label, children, testid }) => (
    <div data-testid={testid} className="dv-fact"><span className="dv-title">{label}</span><div className="dv-small">{children}</div></div>
  );
  const Row = ({ name, fig }) => <div className="dv-factrow"><span className="dv-name">{name}</span><span className="dv-fig">{fig}</span></div>;
  const fell = page === "fell";
  return (
    <section data-testid="display-panel-break" data-page={fell ? "fell" : "break"} aria-label="Innings break">
      <h2 className="dv-title">Innings break · {b.line}</h2>
      <p className="dv-sub dv-target" style={{ margin: 0 }}>{b.words}</p>
      {fell ? (
        <div data-testid="display-break-fell">
          <span className="dv-title">How the wickets fell</span>
          <ol className="dv-fell dv-small">
            {b.fell.map((f, i) => (
              <li key={i} data-fell={f ? "true" : "false"}>
                <span className="dv-fig dv-over-no">{i + 1}</span>
                {f ? <><span className="dv-fig">{f.score}</span><span className="dv-fig dv-dim">{f.overs} ov</span>
                  <span className="dv-name">{f.name}{f.runs != null && <span className="dv-fig"> {f.runs}</span>}</span></>
                  : <span className="dv-dim" aria-label="not out">–</span>}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <>
          {b.built.length > 0 && (
            <table className="dv-table dv-small" data-testid="display-break-built">
              <thead><tr><th scope="col">How it was built</th><th scope="col">Overs</th><th scope="col">Runs</th><th scope="col">Wkts</th><th scope="col">Rate</th></tr></thead>
              <tbody>
                {b.built.map((x) => <tr key={x.key}><th scope="row">{x.label}</th><td>{x.overs}</td><td>{x.runs}</td><td>{x.wickets}</td><td>{x.rate}</td></tr>)}
              </tbody>
            </table>
          )}
          <div className="dv-grid2">
            <Fact label="Top scorers" testid="display-break-top">
              {b.facts.topScorers.length ? b.facts.topScorers.map((x) => <Row key={x.id} name={x.name} fig={`${x.runs}${x.status === "batting" ? "*" : ""} (${x.balls})`}/>) : "Nobody scored."}
            </Fact>
            <Fact label="Best bowling" testid="display-break-bowling">
              {b.facts.bestBowling.length ? b.facts.bestBowling.map((x) => <Row key={x.id} name={x.name} fig={`${x.wickets}/${x.runs} (${oversOf(x.balls)})`}/>) : "No bowler on record."}
            </Fact>
            {/* Where the innings has no parts to show (a declaration match), the two facts that stood here before. */}
            {b.built.length === 0 && (
              <>
                <Fact label="Most boundaries" testid="display-break-boundaries">
                  {b.facts.boundaries ? <Row name={b.facts.boundaries.name} fig={`${b.facts.boundaries.fours} × 4, ${b.facts.boundaries.sixes} × 6`}/> : "No boundaries."}
                </Fact>
                <Fact label="Best strike rate" testid="display-break-sr">
                  {b.facts.strikeRate ? <Row name={b.facts.strikeRate.name} fig={`${b.facts.strikeRate.sr.toFixed(1)} (${b.facts.strikeRate.runs} off ${b.facts.strikeRate.balls})`}/> : "Nobody faced ten balls."}
                </Fact>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * THE MATCH SUMMARY (TV_GRAPHICS §10): both innings, one under the other; for
 * each the side and its total, the four best batters beside the four best
 * bowlers; one line on the state of the match. A star is not out.
 */
function Summary({ match, played, words, state }) {
  const s = summaryPanel(match, played, { words, state });
  if (!s) return null;
  return (
    <section data-testid="display-panel-summary" aria-label="Match summary" className="dv-summary">
      {s.innings.map((inn) => (
        <div key={inn.key} data-testid="display-summary-innings" className="dv-sum">
          <h2 className="dv-sumhead">
            <span className="dv-name">{inn.side}{inn.which && <span className="dv-dim"> · {inn.which}</span>}</span>
            <span className="dv-fig">{inn.total}<span className="dv-dim dv-sumov"> ({inn.overs})</span></span>
          </h2>
          <div className="dv-grid2 dv-small">
            <ol className="dv-list" data-testid="display-summary-batters" aria-label="Batting">
              {inn.batters.map((b) => (
                <li key={b.id} className="dv-factrow"><span className="dv-name">{b.name}</span>
                  <span className="dv-fig">{b.runs}{b.notOut && <><span aria-hidden="true">*</span><span className="sr-only"> not out</span></>}<span className="dv-dim"> ({b.balls})</span></span></li>
              ))}
            </ol>
            <ol className="dv-list" data-testid="display-summary-bowlers" aria-label="Bowling">
              {inn.bowlers.map((b) => (
                <li key={b.id} className="dv-factrow"><span className="dv-name">{b.name}</span>
                  <span className="dv-fig">{b.wickets}/{b.runs}<span className="dv-dim"> ({b.overs})</span></span></li>
              ))}
            </ol>
          </div>
        </div>
      ))}
      {s.line && <p className="dv-text dv-sumline" data-testid="display-summary-line">{s.line}</p>}
    </section>
  );
}

/** Twelve sectors, each as bright as its share of the side's most: the board's lime, on its black. */
function Wheel({ share }) {
  const R = 46, C = 50;
  const wedge = (seg) => {
    const a0 = ((seg * 30 - 15 - 90) * Math.PI) / 180, a1 = ((seg * 30 + 15 - 90) * Math.PI) / 180;
    return `M ${C} ${C} L ${C + R * Math.cos(a0)} ${C + R * Math.sin(a0)} A ${R} ${R} 0 0 1 ${C + R * Math.cos(a1)} ${C + R * Math.sin(a1)} Z`;
  };
  return (
    <svg viewBox="0 0 100 100" className="dv-wheel" aria-hidden="true">
      <circle cx={C} cy={C} r={R} fill="none" stroke="var(--dv-dim)" strokeWidth="0.6"/>
      {share.map((v, seg) => <path key={seg} d={wedge(seg)} fill="var(--dv-lime)" fillOpacity={v > 0 ? 0.18 + 0.82 * v : 0} stroke="var(--dv-rule)" strokeWidth="0.4"/>)}
      <rect x={C - 1.6} y={C - 7} width="3.2" height="14" fill="var(--dv-figure)"/>
    </svg>
  );
}

/**
 * THE WHOLE SIDE'S RUNS BY AREA (PUBLIC_DATA.md L7): one wheel a side, never
 * one pupil's, with what it counts in words, so the shading is never alone.
 */
function Areas({ match, played, sectors }) {
  const a = areasPanel(match, played, sectors);
  if (!a) return null;
  return (
    <section data-testid="display-panel-areas" aria-label="Where the shots went" className="dv-areasec">
      <h2 className="dv-title">Where the shots went · the whole side</h2>
      <div className="dv-areas">
        {a.sides.map((s) => (
          <figure key={s.key} data-testid="display-areas-side" className="dv-area">
            <Wheel share={s.share}/>
            <figcaption><span className="dv-name dv-text">{s.side}</span><span className="dv-small dv-dim">{s.words}</span></figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function Result({ match, played, words }) {
  const r = resultPanel(match, played, words);
  return (
    <section data-testid="display-panel-result" aria-label="Result">
      <h2 className="dv-title">Result</h2>
      {r.words && <p className="dv-sub" data-testid="display-result-words" style={{ margin: `0 0 max(6px, 1.2vmin)` }}>{r.words}</p>}
      <ul className="dv-list dv-text">{r.lines.map((l) => <li key={l} className="dv-fig">{l}</li>)}</ul>
      {r.superOvers.map((s) => (
        <div key={s.title} className="dv-small"><span className="dv-title">{s.title}</span>{s.lines.map((l) => <div key={l} className="dv-fig">{l}</div>)}</div>
      ))}
    </section>
  );
}

function Stopped({ inn }) {
  const s = stoppedPanel(inn);
  if (!s) return null;
  return (
    <section data-testid="display-panel-stopped" aria-label="Play stopped">
      <h2 className="dv-title">Play stopped</h2>
      <p className="dv-sub" style={{ margin: 0 }}>{s.words}</p>
      {s.revised && <p className="dv-text" style={{ margin: 0 }}>{s.revised}</p>}
    </section>
  );
}

function PreToss({ match }) {
  const p = pretossPanel(match);
  return (
    <section data-testid="display-panel-pretoss" aria-label="Before the toss">
      <h2 className="dv-title">Before the toss</h2>
      <p className="dv-sub" style={{ margin: `0 0 max(6px, 1.2vmin)` }}>{p.sides}</p>
      <dl className="dv-dl dv-text">
        {p.rows.map(([k, v]) => <div key={k}><dt className="dv-dim">{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <p className="dv-small dv-dim">The board opens with the first ball.</p>
    </section>
  );
}

/** The logo, turning over: a page of the break and of the wait before the match, never while a ball may be bowled. */
function LogoPage() {
  return (
    <section data-testid="display-panel-logo" style={{ height: "100%", placeContent: "center", placeItems: "center" }}>
      <FlipLogo width="84vmin"/>
    </section>
  );
}

/**
 * One panel, by id. A hold with several pages (the innings break, the
 * result) is given the page that is up (`page`, data.js holdPages()).
 * @param {{panel: string | null, page?: string | null, match: any, played: any[], inn: any, index: number, events: any[], fold: any, result: string | null,
 *   commentary: any[], par?: any, sectors?: any[] | null, state?: string | null}} p
 */
export function DisplayPanel({ panel, page = null, match, played, inn, index, events, fold, result, commentary, par = null, sectors = null, state = null }) {
  if (page === "summary") return <Summary match={match} played={played} words={panel === "result" ? result : null} state={state}/>;
  if (page === "logo") return <LogoPage/>;
  if (page === "areas") return <Areas match={match} played={played} sectors={sectors}/>;
  switch (panel) {
    case "worm": return <WormPanel match={match} played={played} index={index} events={events} report={par}/>;
    case "partnership": return <Partnership inn={inn}/>;
    case "overs": return <OverStory inn={inn} events={events} fold={fold} n={index}/>;
    case "bowling": return <Bowling inn={inn}/>;
    case "fow": return <FallOfWicket inn={inn} commentary={commentary} n={index}/>;
    case "break": return <InningsBreak match={match} played={played} page={page}/>;
    case "result": return <Result match={match} played={played} words={result}/>;
    case "stopped": return <Stopped inn={inn}/>;
    case "pretoss": return <PreToss match={match}/>;
    default: return null;
  }
}
