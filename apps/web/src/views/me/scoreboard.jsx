import { useEffect, useState } from "react";
import { T } from "../../design/tokens.js";
import { FlipFigures } from "../../ui/flipFigures.jsx";
import { ReadState } from "../../ui/primitives.jsx";
import { basisWords } from "../../lib/compare.js";
import { RATES_START, rateOrCount } from "../../lib/figureWords.js";
import { leadFigure } from "../../lib/careerStory.js";
import { dayMonthYear } from "../../lib/recognitionWords.js";
import { readState } from "../../lib/readState.js";
import { teamLabel } from "@scrbrd/policy/teams";
import { OVERLAP } from "./banner.jsx";

/** The board's own three inks: gold for what the bat made, blue for the ball, pink for his hands. The board is black in both themes, so they do not switch. */
const INK = { bat: "#ffd166", bowl: "#8ab8ff", field: "#ff8cc6", keep: "#ff8cc6" };
/** Whose board has turned over since the app was opened: it turns once, and never again on the way back to the page. */
const turned = new Set();

/** A figure still on its way: its own size, and nothing written on it. */
const Wait = () => <span aria-hidden="true" style={{ display: "inline-block", width: "44px", height: "0.8em", borderRadius: "4px", background: T.board.rule }}/>;

/** One figure and its name. A rate with a reason in its place says the reason, small; one under the floor gives way to its count. */
function Fig({ k, v, ink, testid, words = false, held = undefined }) {
  return (
    <div style={{ display: "grid", gap: "2px", minWidth: 0, alignContent: "start" }} data-held={held}>
      <dd data-testid={testid} style={{ order: 1, margin: 0, overflowWrap: "anywhere", ...(words ? { ...T.role.body, lineHeight: 1.3, color: T.board.figure } : { ...T.role.figure.lg, fontSize: "min(26px, calc(10vw - 13px))", letterSpacing: "-0.03em", whiteSpace: "nowrap", color: ink }) }}>{v ?? <Wait/>}</dd>
      <dt style={{ ...T.role.body, fontSize: "14px", lineHeight: 1.3, color: T.board.dim, order: 2 }}>{k}</dt>
    </div>
  );
}
/** A rate with not a ball to rest on is not drawn at all. */
const Rate = ({ r, k, ink, testid, say = undefined }) => !r?.none && <Fig k={r?.count ? r.label : say ?? r?.label ?? k} ink={ink} testid={testid} v={r ? r.text : null} words={!!r?.words} held={r?.count ? "true" : "false"}/>;

/** Even columns, as many as there are figures: the middle one of three stands on the flaps' own centre line, and two stand either side of it. */
const row = () => ({ margin: 0, display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(0, 1fr)", gap: T.space.md, textAlign: /** @type {const} */ ("center") });
/** "4 fifties": the number for a test to read, then its noun. */
const Said = ({ n, one, many, testid }) => <span style={{ whiteSpace: "nowrap" }}><span data-testid={testid}>{n ?? "…"}</span> {n === 1 ? one : many}</span>;

/**
 * HIS CAREER ON THE BOARD: his runs on flaps, the largest thing on the page (a bowler's wickets, where they are what he is
 * for), then the bat in gold, the ball in blue, and the rest in a line.
 * @param {{ career: any, careerRead: any, board: any, cap: any, retry: () => void, blocked: boolean, self: boolean, leads: "bat" | "bowl" | "field" | "keep", batted?: boolean, settled?: boolean,
 *   whose: string, since: string | null, capDay: boolean, team: string, field: any, keep: any, keeper: boolean, parts: ("bat" | "bowl" | "field" | "keep")[], trade?: boolean, under?: boolean }} p
 *   `field`, `keep`: his fielding and his keeping (lib/careerStory.js handsOf()), null where there is none, and then no row
 *   `parts`: what he has done, in the order the page turns to it (lib/careerStory.js partsOf): a row for each, his lead first
 *   `batted`: false until his first innings, and then no batting row and no nought for a headline. `settled`: every figure is read, so what he leads with is known
 *   `trade`: bowling is his own craft, so its row keeps its place while his figures are read
 *   `under`: it stands under the banner, over its lower edge
 */
export function Scoreboard({ career, careerRead, board, cap, team, retry, blocked, self, leads, whose, since, capDay, field, keep, keeper, parts, trade = true, under = false, batted = true, settled = true }) {
  const said = readState(careerRead, { what: self ? "your career figures" : "his career figures" });
  const good = said.state === "ok" || said.state === "empty", zero = good && !career;
  const runs = career ? career.runs : zero ? 0 : null, wkts = career ? career.wkts : zero ? 0 : null, first = leadFigure(leads, career, leads === "keep" ? keep : field);
  const [turn] = useState(() => !turned.has(whose)), known = runs != null && (batted || settled);
  useEffect(() => { if (known) turned.add(whose); }, [known, whose]);
  const bat = leads === "bat", ball = leads === "bowl", big = known ? first.n : null, innings = leads === "keep" ? (first.noun === "innings kept" ? undefined : keep?.kept || undefined) : leads === "field" ? undefined : ball ? (blocked ? undefined : board.bowled) : blocked ? career?.innings ?? null : board.innings;
  const line = { ...row(), borderTop: `1px solid ${T.board.rule}`, paddingTop: T.space.lg };
  const lined = (/** @type {boolean} */ first) => (first ? row() : line);
  // One row, one craft, one colour, and the craft he leads with first: under a bowler's wickets an average is his bowling average.
  const withBat = batted && (
    <dl key="bat" data-testid="passport-with-bat" style={lined(bat)}>
      {!bat && <Fig k="Runs" v={runs} ink={INK.bat} testid="passport-runs"/>}
      {!blocked && <Fig k="Highest" v={board.innings === 0 ? "None yet" : board.highest} words={board.innings === 0} ink={INK.bat} testid="profile-highest"/>}
      <Rate k="Average" r={career ? rateOrCount("avg", career) : null} ink={INK.bat} testid="passport-avg"/>
      {bat && <Rate k="Strike rate" r={career ? rateOrCount("sr", career) : null} ink={INK.bat} testid="passport-sr"/>}
    </dl>
  );
  const withBall = (parts.includes("bowl") || ball || (!career && trade)) && (
    <dl key="bowl" data-testid="passport-with-ball" style={lined(ball)}>
      {(!ball || first.of === "balls") && <Fig k={wkts === 1 ? "Wicket" : "Wickets"} v={wkts} ink={INK.bowl} testid="passport-wickets"/>}
      {!blocked && board.best !== null && <Fig k="Best" v={board.best} ink={INK.bowl} testid="profile-best"/>}
      {ball && wkts !== 0 && <Rate k="Average" say="Average" r={career ? rateOrCount("bowlAvg", career) : null} ink={INK.bowl} testid="passport-bowl-avg"/>}
      <Rate k="Economy" r={career ? rateOrCount("econ", career) : null} ink={INK.bowl} testid="passport-econ"/>
    </dl>
  );
  // The field and the gloves are two rows, each its own counts. A keeper's gloves stand for both, as they always have; one asked to keep for a day keeps his catches in the field where they were.
  const hands = (/** @type {any} */ h, /** @type {boolean} */ gloves) => h && (gloves || h.a + h.b > 0) && (
    <dl key={gloves ? "keep" : "field"} data-testid={gloves ? "passport-gloves" : "passport-hands"} style={line}>
      {h.a > 0 && <Fig k={gloves ? (h.a === 1 ? "Catch behind" : "Caught behind") : h.a === 1 ? "Catch" : "Catches"} v={h.a} ink={INK.field} testid={gloves ? "profile-caught-behind" : "profile-catches"}/>}
      {h.b > 0 && <Fig k={gloves ? (h.b === 1 ? "Stumping" : "Stumpings") : h.b === 1 ? "Run out" : "Run outs"} v={h.b} ink={INK.field} testid={gloves ? "profile-stumpings" : "profile-hands-b"}/>}
      {gloves && h.kept > 0 && <Fig k="Innings kept" v={h.kept} ink={INK.field} testid="profile-kept"/>}
    </dl>
  );
  // What the flaps and the line under them say already is not said again in a row of its own.
  const said1 = (/** @type {any} */ h) => !!h && !(h.a > 0 && h.b > 0);
  const drawn = { bat: withBat, bowl: withBall, field: !(keeper && keep) && !(leads === "field" && said1(field)) && hands(field, false), keep: !(leads === "keep" && said1(keep)) && hands(keep, true) };
  const order = /** @type {("bat" | "bowl" | "field" | "keep")[]} */ ([...new Set([leads, ...parts, ...(trade ? ["bowl"] : [])])]);
  return (
    <section data-testid="passport-board" aria-label={self ? "Your career figures" : "Career figures"}
      style={{ position: "relative", ...(under ? { margin: `-${OVERLAP + 12}px 10px 4px` } : null), background: T.board.face, border: `1px solid ${T.board.rule}`, borderRadius: T.radius.xl, padding: T.space.lg, display: "grid", gap: T.space.lg,
        boxShadow: under ? T.elevation.lg : "none" }}>
      <div>
        <span data-testid={`passport-${first.of}`} className="sr-only">{big ?? ""}</span>
        {(big != null || !good) && !(!good && said.state !== "loading") && <FlipFigures value={big} ink={INK[leads]} turn={turn} blanks={4}/>}
        <p style={{ ...T.role.body, fontSize: "16px", lineHeight: 1.35, fontWeight: 500, color: T.board.figure, margin: `${T.space.sm} 0 0`, textAlign: "center", textWrap: "balance" }}>
          {known ? first.noun : bat ? "runs" : ball ? "wickets" : ""}{innings !== undefined && <> in <span data-testid="profile-innings">{innings ?? "…"}</span> innings</>}{since && <> <span data-testid="profile-since">{since}</span></>}
        </p>
      </div>
      {order.map((k) => drawn[k])}
      <div style={{ ...T.role.body, lineHeight: 1.55, color: T.board.dim, borderTop: `1px solid ${T.board.rule}`, paddingTop: T.space.md }}>
        <p style={{ margin: 0, display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "0 14px", color: T.board.figure }}>
          {!blocked && board.matches > 0 && <Said n={board.matches} one="match" many="matches" testid="profile-matches"/>}
          {!blocked && board.fifties > 0 && <Said n={board.fifties} one="fifty" many="fifties" testid="profile-fifties"/>}
          {!blocked && board.hundreds > 0 && <Said n={board.hundreds} one="hundred" many="hundreds" testid="profile-hundreds"/>}
          {cap && (cap.appearances ?? cap.capNo) > 0 && <Said n={cap.appearances ?? cap.capNo} one="cap" many="caps" testid="passport-caps"/>}
        </p>
        {(career || cap) && (
          <details style={{ fontSize: "14px" }}>
            <summary className="os-state" style={{ minHeight: `${T.floor.target}px`, margin: `0 0 -${T.space.md}`, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", textDecoration: "underline", textUnderlineOffset: "3px" }}>How this is worked out</summary>
            <p style={{ margin: `${T.space.sm} 0 0` }}>
              {career && <><span data-testid="passport-basis">{basisWords(career)}</span> <span data-testid="passport-floor">{RATES_START}</span></>}{career && cap && " "}
              {board.matches > 0 && <span data-testid="profile-matches-basis">Matches are every one {self ? "you were" : "he was"} on the team sheet for or {self ? "are" : "is"} in the scorer&apos;s book of, for any side, whether {self ? "you" : "he"} batted, bowled or neither. </span>}
              {cap && <span>Caps are those for the {teamLabel(team)}: cap {cap.capNo}{capDay ? `, first on the team sheet ${dayMonthYear(cap.firstOn)}` : ""}.</span>}
            </p>
          </details>
        )}
      </div>
      {!good && said.state !== "loading" && <ReadState compact onBoard read={said} onRetry={retry} testId="passport-career-read-state"/>}
    </section>
  );
}
