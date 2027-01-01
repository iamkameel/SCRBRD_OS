import { PHASE_NAMES, derivePhases, deriveSessions, fmtOvers, formatKind } from "@scrbrd/scoring";
import { T } from "../../design/tokens.js";
import { ChartFrame, Columns, useLit } from "../../ui/charts/kit.jsx";
import { ChartTable } from "../../ui/ChartTable.jsx";
import { SourcedLazy, ballsLine } from "../../ui/sourcedLazy.jsx";
import { teamOf } from "../../lib/matchCentre.js";

/**
 * AN INNINGS IN ITS PARTS, SIDE BY SIDE (Kameel, 28 Dec 2026): runs, wickets,
 * overs and rate for the opening, middle and last overs of a limited-overs
 * innings, and for each session of a declared or timed one.
 *
 * The parts are derivePhases()'s and deriveSessions()'s (@scrbrd/scoring).
 * Where the times cannot say when the balls were bowled there are no sessions
 * to draw, and the card says so and gives the innings whole.
 *
 * The public page draws this too: the whole side only, nobody named, and no
 * time of day. A chunk of its own (scorecard.jsx), fetched with the card.
 */

const PHASE = /** @type {const} */ ({ powerplay: ["Opening", "Opening overs"], middle: ["Middle", "Middle overs"], death: ["Last", "Last overs"] });

/** Is the innings limited to its overs, one a side? The match's conditions where it has them, else its format. @param {any} match @param {any} inn */
export function byOvers(match, inn) {
  const c = inn?.conditions ?? {};
  if (c["format.kind"] != null) return c["format.kind"] === "limited" && c["format.innings_per_side"] !== 2;
  return formatKind(match?.format) !== "declaration";
}

/** "3 balls", "1 over", "12 overs", "12.4 overs". @param {number} balls */
export const oversWords = (balls) => (balls < 6 ? `${balls} ball${balls === 1 ? "" : "s"}` : balls === 6 ? "1 over" : `${balls % 6 ? fmtOvers(balls) : balls / 6} overs`);
/** @param {number | null} r */
const rateWords = (r) => (r == null ? null : `${r.toFixed(2)} an over`);

/** The parts as the chart draws them, or null where the sessions are not known. @param {any} match @param {any} inn */
export function partsOf(match, inn) {
  if (byOvers(match, inn)) {
    const ph = inn.summarised || !inn.ballLog?.length ? null : derivePhases(inn);
    return !ph ? [] : PHASE_NAMES.filter((n) => ph[n].played).map((n) => ({ ...ph[n], key: n, short: PHASE[n][0], name: PHASE[n][1], under: `overs ${ph[n].overs.replace("-", "–")}`,
      bowled: ph[n].balls > 0 || ph[n].runs > 0 || ph[n].wickets > 0 }));
  }
  return deriveSessions(inn)?.map((s, i) => ({ ...s, key: `s${i + 1}`, short: `Session ${i + 1}`, name: `Session ${i + 1}`, under: s.newDay ? "a new day" : null, bowled: true })) ?? null;
}

/** @param {{match: any, inn: any}} p */
export default function InningsParts({ match, inn }) {
  const parts = partsOf(match, inn), isLimited = byOvers(match, inn);
  const now = parts?.filter((p) => p.bowled).at(-1);
  const [lit, setLit] = useLit(parts ?? [], now?.key);
  const sx = { marginTop: T.space.lg };
  const title = isLimited ? "How the innings was built" : "Session by session";

  // One part is the innings itself. Of a limited innings the card above has said it.
  if (!parts || parts.length < 2) {
    if (isLimited || (parts ? !parts.length : !(inn.balls > 0 || inn.runs > 0))) return null;
    const whole = [`${inn.runs} for ${inn.wickets}`, inn.balls > 0 && `in ${oversWords(inn.balls)}`].filter(Boolean).join(" ");
    return <ChartFrame title={title} data-testid="mc-parts" data-parts={parts ? "1" : "none"} sx={sx}
      say={parts ? `All in one session: ${whole}.` : `The times were not recorded, so this is the whole innings: ${whole}.`}/>;
  }

  const still = inn.complete ? "not bowled" : "not yet";
  const said = lit.bowled ? [oversWords(lit.balls), rateWords(lit.runRate)].filter(Boolean).join(", ") : still;
  const penalty = inn.extras?.penalty ?? 0;
  const items = parts.map((p) => ({ key: p.key, v: p.bowled ? p.runs : null, text: p.bowled ? `${p.runs}/${p.wickets}` : "–",
    label: <>{[p.short, p.under, ...(p.bowled ? [isLimited ? null : oversWords(p.balls), rateWords(p.runRate)] : [still])].filter(Boolean)
      .map((w, i) => <span key={i} style={{ display: "block", ...(i ? { color: T.content.secondary, fontWeight: 500 } : {}) }}>{w}</span>)}</> }));
  return (
    <ChartFrame title={title} data-testid="mc-parts" data-parts={parts.length} sx={sx} figure={lit.bowled ? `${lit.runs}/${lit.wickets}` : "–"} say={`${lit.name}: ${said}.`}>
      <SourcedLazy after testid="source-line-parts" line={ballsLine(`${teamOf(match, inn).full} innings`, inn.balls ?? 0, isLimited ? null : "Sessions are found from the time on each ball.")}>
        <div>
          <Columns items={items} max={Math.max(1, ...parts.map((p) => p.runs))} kind="bat" lit={lit.key} onLight={setLit} rowProps={(it) => ({ "data-testid": "mc-part", "data-part": it.key })}/>
          {penalty > 0 && <p style={{ margin: `${T.space.sm} 0 0`, fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.4, color: T.content.secondary }}>
            {penalty} penalty run{penalty === 1 ? " is" : "s are"} in the total and in no {isLimited ? "part" : "session"}.</p>}
          <ChartTable testid="parts-table" tables={[{ caption: title, columns: [isLimited ? "Part" : "Session", "Overs", "Runs", "Wickets", "Runs an over"],
            rows: parts.map((p) => [[p.name, p.under].filter(Boolean).join(", "), ...(p.bowled ? [fmtOvers(p.balls), p.runs, p.wickets, p.runRate?.toFixed(2) ?? null] : [null, null, null, null])]) }]}/>
        </div>
      </SourcedLazy>
    </ChartFrame>
  );
}
