import { useId, useState } from "react";
import { T } from "../design/tokens.js";
import { Card, ReadState } from "../ui/primitives.jsx";
import { ChartFrame, Drawing, EmptyFrame, Glow, Label, Level, Line, chartTitle, litColor, useWidth } from "../ui/charts/kit.jsx";
import { SourceLine } from "../ui/sourceLine.jsx";
import { ChartTable } from "../ui/ChartTable.jsx";
import { signedIn } from "../lib/api.js";
import { useBoyRead } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { SRC_RECORD, seasonWindow } from "../lib/sourceWords.js";
import { childAverage, childRate } from "../lib/compare.js";
import {
  LINE_LABEL, chartGeometry, lineState, rollingFive, runsLabel, seasonChoice, seasonFigures, seasonPoints, spokenSummary,
  trendNotes, trendTable,
} from "../lib/seasonTrend.js";

/**
 * A player's season, innings by innings (GA-I23 slice 2, B2;
 * docs/design/SCENARIO_AND_TREND_design.md §B2.2, §B3, §B5; Q7, Q8, Q9, Q12).
 *
 * One boy's innings in one school season, a point each, from the first; the
 * line of runs an innings over his last five, once there are 6 innings and
 * 30 balls faced in the last five; the season so far beside it. Every figure
 * is the `innings_by_season` read's (lib/seasonTrend.js does the arithmetic,
 * and only that), and the same figures are a table behind "Show as table"
 * and a spoken summary for a screen reader (GA-I31).
 *
 * WHO SEES IT is the read's gate, unchanged (B1): his family on a live link
 * (his own self link included), and staff of his side who are not pupils.
 * A team-mate, the captain included, is answered with nothing, and this
 * panel then says it has no innings to show that the reader may see: it
 * cannot tell a refusal from a boy who has not batted, so it claims neither.
 * No read is made without a boy (useBoyRead), and signed out there is no
 * read and no panel: a demonstration of a named child's innings would read
 * like the real thing.
 *
 * Signed in only; never on a public page. Nothing under 12px, every control
 * 44px, no motion at all, tokens only (the style lock). No verdict words (Q9).
 */

/**
 * Whether a family screen leaves the panel out: the read has answered, with
 * no error, and holds no innings at all. On a parent's Home or the boy's own
 * Passport a card that says nothing is noise, and "that you may see" on a
 * screen about her own child reads as something held back (the Bests card's
 * rule, family.jsx). Loading and failing still draw, and say so.
 * @param {{ loading?: boolean, error?: unknown, rows?: unknown[] }} read
 */
export const quietWhenEmpty = (read) => !read.loading && !read.error && (read.rows?.length ?? 0) === 0;

/**
 * The panel for one boy, read for him alone.
 * @param {{ role: string, playerId: string | null, who: string, self?: boolean, testid?: string, bare?: boolean,
 *   quietWhenNone?: boolean, counts?: boolean, frame?: ((panel: import("react").ReactNode) => import("react").ReactNode) | null }} props
 *   who            the name the panel uses ("R Pillay"), or "You" on his own screen
 *   quietWhenNone  draw nothing, frame included, for a boy with no innings at all (the family screens)
 *   counts         a rate under the floor gives way to a count, as My profile's board has it: the times he was out; his balls faced are there already
 *   frame          the card the panel sits in, so a quiet panel leaves no empty card behind
 */
export function SeasonTrend({ role, playerId, who, self = false, testid = "season-trend", bare = false, quietWhenNone = false, counts = false, frame = null }) {
  const [nonce, setNonce] = useState(0);
  const read = useBoyRead("innings_by_season", role, playerId, nonce, signedIn());
  if (!signedIn() || !playerId) return null;
  if (quietWhenNone && quietWhenEmpty(read)) return null;
  // Keyed on the boy: nothing chosen for one boy is carried to the next.
  const panel = (
    <SeasonTrendView key={playerId} rows={read.rows} who={who} self={self} testid={testid} bare={bare} counts={counts}
      said={readState(read, { what: self ? "your innings" : `${who}'s innings` })}
      onRetry={() => setNonce((n) => n + 1)}/>
  );
  return frame ? frame(panel) : panel;
}

/**
 * The Analytics performance tab's: pick a player of the side on screen, then
 * his panel. The list is the players this reader already reads for the side;
 * the read behind the panel is gated per boy on the server all the same.
 * Until the roster read answers, or if it fails, the card says that, and
 * says "no player" only once the read has answered with none.
 * @param {{ role: string, players: { id: string, name: string }[],
 *   read?: { loading?: boolean, error?: unknown, status?: number | null, disabled?: string | null, rows?: unknown[] } | null,
 *   onRetry?: () => void }} props
 *   read  the `players` read's own state (usePlayersWithCareerState().players)
 */
export function AnalyticsSeasonTrend({ role, players, read = null, onRetry }) {
  const [picked, setPicked] = useState("");
  // One player in view: he is the one. Worked out on each render, so a
  // roster that answers after the first paint still picks him.
  const id = picked || (players.length === 1 ? players[0].id : "");
  const who = players.find((p) => p.id === id) ?? null;
  const roster = read ? readState(read, { what: "the players" }) : null;
  const waiting = roster != null && roster.state !== "ok" && roster.state !== "empty";
  return (
    <Card sx={{ padding: T.space.lg, marginBottom: T.space.lg }} data-testid="season-trend-pick">
      <h3 style={heading()}>Innings by innings</h3>
      {waiting ? (
        <ReadState read={roster} onRetry={onRetry} testId="season-trend-players-read-state"/>
      ) : players.length === 0 ? (
        <p data-testid="season-trend-no-players" style={sentence()}>No player of this side that you may see, so there are no innings to show.</p>
      ) : (
        <label style={{ display: "flex", flexDirection: "column", gap: T.space.xs, marginBottom: who ? T.space.md : 0 }}>
          <span style={labelStyle()}>Player</span>
          <select value={id} onChange={(e) => setPicked(e.target.value)} data-testid="season-trend-player" style={selectStyle()}>
            <option value="">Pick a player</option>
            {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      {!waiting && players.length > 0 && !who && (
        <p data-testid="season-trend-none-picked" style={{ ...sentence(), marginTop: T.space.md }}>Pick a player to see his season innings by innings.</p>
      )}
      {/* Keyed on the boy: a new pick starts by reading, never with the
          last boy's answer filtered to nothing. */}
      {!waiting && who && <SeasonTrend key={who.id} role={role} playerId={who.id} who={who.name} testid="season-trend" bare/>}
    </Card>
  );
}

// Read at render, never at import: the theme can change under a mounted page.
const heading = () => ({ ...chartTitle(), marginBottom: T.space.md });
const sentence = () => ({ margin: 0, fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.5, color: T.content.secondary });
const labelStyle = () => ({ fontFamily: T.type.body, fontSize: `${T.floor.read}px`, fontWeight: 600, color: T.content.secondary });
const selectStyle = () => ({
  ...T.role.control, minHeight: `${T.floor.target}px`, padding: `0 ${T.space.md}`, borderRadius: T.radius.md,
  border: `1px solid ${T.content.tertiary}`, background: T.surface.interactive, color: T.content.primary, maxWidth: "100%",
});

// The axis figures stand in the first LEFT pixels; the dots keep PAD clear of every edge.
const H = 170, PAD = 18, LEFT = 22;

/**
 * The panel, from rows it is handed: split from the read so a test can hand
 * it the read's rows and look at what is drawn.
 * @param {object} props
 * @param {import("../lib/seasonTrend.js").InningsRow[]} props.rows
 * @param {import("../lib/readState.js").Result} props.said
 * @param {string} props.who
 * @param {boolean} [props.self]
 * @param {() => void} [props.onRetry]
 * @param {string} [props.testid]
 * @param {boolean} [props.bare]          drawn inside another card (Analytics' picker), so no card or title of its own
 * @param {boolean} [props.counts]        a count, not a sentence, in the place of a rate under the floor
 * @param {{ season?: string }} [props.initial]
 */
export function SeasonTrendView({ rows, said, who, self = false, onRetry, testid = "season-trend", bare = false, counts = false, initial = {} }) {
  const [chosen, setChosen] = useState(/** @type {string | null} */ (initial.season ?? null));
  const sumId = useId();
  const [box, W] = useWidth();
  const choice = seasonChoice(rows);
  const season = chosen && choice.seasons.includes(chosen) ? chosen : choice.open;
  const current = season != null && season === choice.current;
  const points = seasonPoints(rows, season);
  const st = lineState(points, { self });
  const figs = seasonFigures(points);
  // Q12: a child's average and strike rate only from thirty balls faced; under that, the count and the word.
  const avgR = childAverage(figs.average, { balls: figs.ballsFaced, innings: figs.innings, dismissals: figs.dismissals, withoutBalls: figs.bookNoBalls });
  const srR = childRate(figs.strikeRate, figs.ballsFaced);
  const notes = trendNotes(points, { self, current });
  const g = chartGeometry(points, { w: W - LEFT, h: H, pad: PAD, draw: st.draw });
  const line = st.draw ? rollingFive(points) : [];
  const latest = line[line.length - 1] ?? null;

  const body = (
    <div data-testid={testid} data-state={said.state} data-season={season ?? ""} data-line={st.draw ? "drawn" : "none"}
      style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md }}>
      {said.state !== "ok" && said.state !== "empty" ? (
        <ReadState read={said} onRetry={onRetry} testId={`${testid}-read-state`}/>
      ) : rows.length === 0 ? (
        <EmptyFrame testid={`${testid}-none`}>
          {self ? "No innings of yours on record yet." : `No innings for ${who} that you may see.`} Innings are counted from scored balls and scorebook imports.
        </EmptyFrame>
      ) : (
        <>
          {/* Offered while there is a season to move to and back from: with
              no innings this season, "This season" stays a choice. */}
          {choice.seasons.length > 1 || !choice.current ? (
            <label style={{ display: "flex", flexDirection: "column", gap: T.space.xs }}>
              <span style={labelStyle()}>Season</span>
              <select value={season ?? ""} onChange={(e) => setChosen(e.target.value)} data-testid={`${testid}-season`} style={selectStyle()}>
                {!choice.current && <option value="">This season</option>}
                {choice.seasons.map((s) => <option key={s} value={s}>{s}{s === choice.current ? " (this season)" : ""}</option>)}
              </select>
            </label>
          ) : null}

          {!season ? (
            <p data-testid={`${testid}-dnb`} style={sentence()}>Did not bat this season.</p>
          ) : (
            <>
              <dl data-testid={`${testid}-figures`} style={{ margin: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: T.space.md }}>
                {[
                  ["Runs", figs.runs],
                  ["Innings", figs.innings],
                  ["Not out", figs.notOuts],
                  ["Balls faced", childRate(null, figs.ballsFaced).count],
                  ...(counts && avgR.held && !/not recorded/.test(avgR.text) ? [["Times out", figs.dismissals]] : [["Average", figs.average == null ? (current ? "no average yet" : "no average") : avgR.held || /balls not recorded/.test(avgR.text) ? avgR.text : figs.average]]),
                  ...(counts && srR.held && figs.strikeRate != null ? [] : [["Strike rate", figs.strikeRate == null ? "no balls recorded" : srR.held ? srR.text : figs.strikeRate]]),
                ].map(([k, v]) => (
                  // The figure leads: his runs, large, and the rest beside each other under it.
                  <div key={k} style={k === "Runs" ? { gridColumn: "1 / -1" } : undefined}>
                    <dt style={labelStyle()}>{k}</dt>
                    <dd data-figure={k} style={{ fontFamily: T.type.body, fontSize: k === "Runs" ? "32px" : typeof v === "number" ? "17px" : "14px", lineHeight: k === "Runs" ? 1.1 : 1.4,
                      fontWeight: k === "Runs" ? 700 : typeof v === "number" ? 600 : 400, fontVariantNumeric: "tabular-nums", color: typeof v === "number" ? T.content.primary : T.content.secondary, margin: 0 }}>{v}</dd>
                  </div>
                ))}
              </dl>

              <figure style={{ margin: 0, display: "grid", gap: T.space.xs, minWidth: 0 }}>
                <p style={{ ...sentence(), fontSize: `${T.floor.read}px` }}>
                  Runs in each innings, 0 to {g.top}, in the order played{st.draw ? `. ${LINE_LABEL}: ${latest?.v} at the ${ordinal(latest?.n ?? 0)} innings` : ""}.
                </p>
                <Drawing box={box} width={W} height={H} data-testid={`${testid}-chart`}
                  role="img" aria-label={`${self ? "Your" : `${who}'s`} runs, innings by innings`} aria-describedby={sumId}>
                  <g transform={`translate(${LEFT} 0)`}>
                    <Level y={PAD} x1={0} x2={W - LEFT}>{g.top}</Level>
                    <Level y={H - PAD} x1={0} x2={W - LEFT}>0</Level>
                    {g.line.length > 1 && <Line testid={`${testid}-line`} points={g.line} base={H - PAD}/>}
                    {/* One is lit: his latest innings. The rest keep their shapes and go quiet. */}
                    {g.dots.map((p, i) => {
                      const now = i === g.dots.length - 1, ink = now ? litColor("bat") : T.chart.other, r = now ? 6 : 5;
                      const common = { "data-testid": `${testid}-point`, "data-runs": p.runs, "data-out": p.out ? "true" : "false", "data-source": p.source,
                        fill: p.out ? ink : T.surface.raised, stroke: p.out ? T.surface.raised : ink, strokeWidth: 2 };
                      return (
                        <g key={p.n}>
                          {now && <Glow x={p.x} y={p.y}/>}
                          {p.source === "scorebook" ? <rect {...common} x={p.x - r} y={p.y - r} width={r * 2} height={r * 2}/> : <circle {...common} cx={p.x} cy={p.y} r={r}/>}
                          {now && <Label strong x={p.x} y={labelY(p, g.line)} textAnchor="middle">{runsLabel(p)}</Label>}
                        </g>
                      );
                    })}
                  </g>
                </Drawing>
                <p id={sumId} className="sr-only" data-testid={`${testid}-summary`}>{spokenSummary({ who: self ? "You" : who, season, points, self, current })}</p>
                <Legend line={st.draw} book={figs.bookInnings > 0}/>
                <p aria-hidden="true" style={{ ...sentence(), fontSize: `${T.floor.read}px`, display: "flex", justifyContent: "space-between", gap: T.space.md }}>
                  <span>Innings 1</span><span>{points.length > 1 ? `Innings ${points.length}` : ""}</span>
                </p>
              </figure>

              <p data-testid={`${testid}-innings`} style={{ ...T.role.figure.sm, color: T.content.primary, margin: 0, overflowWrap: "anywhere" }}>
                {points.map(runsLabel).join(" · ")}
              </p>

              <ChartTable testid={`${testid}-table`} tables={trendTable({ who: self ? "You" : who, season, points, self })}/>
              <div style={{ borderTop: `1px solid ${T.chart.rule}`, paddingTop: "10px" }}>
                <SourceLine testid={`source-line-${testid}`} source={SRC_RECORD} scope={self ? "You" : `One player: ${who}`}
                  window={seasonWindow(season)} denominator={st.basis}>
                  {notes.length ? notes.join(" ") : null}
                </SourceLine>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );

  if (bare) return body;
  return (
    <ChartFrame title="Innings by innings" data-testid={`${testid}-card`}>{body}</ChartFrame>
  );
}

/**
 * The baseline of the latest innings' figure: above its dot, clear of the line
 * where the line passes there, and under the dot when there is no room above.
 */
function labelY(p, line) {
  let y = p.y - 16;
  const end = line[line.length - 1];
  // The line's end within the figure's height: the figure goes above the line.
  if (end && end.y > y - 18 && end.y < y + 8) y = end.y - 12;
  return y < 14 ? p.y + 26 : y;
}

const ordinal = (/** @type {number} */ n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** What the marks mean, in words beside each mark: never colour alone. */
function Legend({ line, book }) {
  const item = { display: "inline-flex", alignItems: "center", gap: T.space.xs };
  const glyph = (/** @type {import("react").ReactNode} */ g) => <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" style={{ flexShrink: 0 }}>{g}</svg>;
  return (
    <p style={{ ...sentence(), fontSize: `${T.floor.read}px`, display: "flex", flexWrap: "wrap", gap: `${T.space.xs} ${T.space.lg}` }}>
      <span style={item}>{glyph(<circle cx="7" cy="7" r="4.5" fill={T.chart.other} stroke={T.chart.other} strokeWidth="2"/>)}out</span>
      <span style={item}>{glyph(<circle cx="7" cy="7" r="4.5" fill={T.surface.raised} stroke={T.chart.other} strokeWidth="2"/>)}not out</span>
      {book && <span style={item}>{glyph(<rect x="2.5" y="2.5" width="9" height="9" fill={T.surface.raised} stroke={T.chart.other} strokeWidth="2"/>)}from a scorebook</span>}
      {line && <span style={item}>{glyph(<line x1="1" x2="13" y1="7" y2="7" stroke={litColor("bat")} strokeWidth="3" strokeLinecap="round"/>)}{LINE_LABEL.toLowerCase()}</span>}
    </p>
  );
}
