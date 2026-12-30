import { useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { Bar } from "../ui/charts/kit.jsx";
import { signedIn } from "../lib/api.js";
import { useBoyRead, useLive } from "../lib/live.js";
import { opponentOf } from "../lib/family.js";
import { dayMonthYear } from "../lib/recognitionWords.js";
import { saDate } from "../lib/saTime.js";
import { topScores } from "../lib/stands.js";

/**
 * A BOY'S FIVE HIGHEST SCORES, on his own page (Kameel, 28 Dec 2026): the
 * score, a star for not out, the balls, who it was against, where and when.
 * The innings he is playing now is in the list as "This match", in its place,
 * and moves up it as he passes a score.
 *
 * WHO SEES IT is `innings_by_season`'s gate, unchanged, asked for him alone:
 * the boy, his family on a live link, and the staff of his side. A team-mate,
 * his captain included, is answered with nothing, and then nothing is drawn,
 * title and all. The opponent and the ground come from the reader's own
 * fixtures read. Signed in only; no public page, no ground display and no
 * coach's look-up imports this.
 *
 * It never says best, first or last, and never sets him beside another boy.
 */

/** How often his page asks again while his side is playing: the read is his whole career's, so not every ball. */
const AGAIN_MS = 45_000;

/**
 * @param {{ role: string, playerId: string, who?: string, frame: (title: string, body: import("react").ReactNode) => import("react").ReactNode,
 *   onOpenMatch?: ((id: string) => void) | null, testid?: string }} p
 *   frame  the card it sits in, drawn only when there is a score to put in it
 */
export function TopScores({ role, playerId, frame, onOpenMatch = null, testid = "top-scores" }) {
  const [nonce, setNonce] = useState(0);
  const read = useBoyRead("innings_by_season", role, playerId, nonce, signedIn());
  const { rows: matches } = useLive("matches", signedIn() ? role : "", nonce);
  // A read that did not come back leaves the last one that did.
  const kept = useRef(/** @type {{ of: string, rows: any[], matches: any[] }} */ ({ of: playerId, rows: [], matches: [] }));
  if (kept.current.of !== playerId) kept.current = { of: playerId, rows: [], matches: [] };
  if (!read.loading && !read.error) kept.current.rows = read.rows;
  if (matches.length) kept.current.matches = matches;
  const { rows, matches: fixtures } = kept.current;
  const byId = new Map(fixtures.map((m) => [m.id, m]));
  const live = new Set(fixtures.filter((m) => m.status === "live").map((m) => m.id));
  const playing = live.size > 0 && rows.length > 0;
  useEffect(() => {
    if (!playing) return undefined;
    const t = setInterval(() => { if (!document.hidden) setNonce((n) => n + 1); }, AGAIN_MS);
    return () => clearInterval(t);
  }, [playing]);
  if (!signedIn() || !rows.length) return null;
  const { five, under } = topScores(rows, live);
  return frame(titleFor(rows.length), <TopScoresList five={five} under={under} fixture={(id) => byId.get(id) ?? null} onOpenMatch={onOpenMatch} testid={testid}/>);
}

/** Five of them are the top five. Fewer are his scores so far. @param {number} n */
export const titleFor = (n) => (n >= 5 ? "Top five scores" : "Scores so far");

/** The rows themselves, from rows already read (also what the unit test draws). */
export function TopScoresList({ five, under = null, fixture, onOpenMatch = null, testid = "top-scores" }) {
  const max = Math.max(1, ...five.map((r) => r.runs));
  const lit = (five.find((r) => r.now) ?? (under ? null : five[0]));
  const row = (/** @type {any} */ r) => {
    const m = fixture(r.matchId), v = m ? opponentOf(m, { school: r.schoolId, team: r.team }) : null;
    const on = r === lit || r === under;
    const small = { fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.4, color: T.content.secondary, overflowWrap: /** @type {const} */ ("anywhere") };
    const inner = (
      <span style={{ display: "grid", gridTemplateColumns: "58px minmax(0,1fr)", gap: `6px ${T.space.sm}`, alignItems: "center", width: "100%", textAlign: "left" }}>
        <span style={{ fontFamily: T.type.body, fontSize: "24px", lineHeight: 1.1, fontWeight: 700, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums", color: T.content.primary, whiteSpace: "nowrap" }}>
          {r.runs}{!r.out && <><span aria-hidden="true">*</span><span className="sr-only"> not out</span></>}
        </span>
        <span style={{ display: "grid", gap: "1px", minWidth: 0 }}>
          <span style={{ fontFamily: T.type.body, fontSize: "15px", lineHeight: 1.3, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>
            {r.now && <span data-testid={`${testid}-now`}>This match{v ? ", " : ""}</span>}{v ? `v ${v}` : r.now ? "" : "Opponent not on your fixtures"}
          </span>
          <span style={small}>{[r.ballsFaced == null ? "balls not recorded" : `${r.ballsFaced} ${r.ballsFaced === 1 ? "ball" : "balls"}`, m?.venue, r.startsAt ? dayMonthYear(saDate(r.startsAt)) : null].filter(Boolean).join(" · ")}</span>
        </span>
        <span style={{ gridColumn: "1 / -1" }}><Bar value={r.runs} max={max} kind="bat" lit={on}/></span>
      </span>
    );
    const box = { display: "flex", alignItems: "center", minHeight: `${T.floor.target}px`, padding: `${T.space.sm} 0`, color: "inherit", textDecoration: "none" };
    return (
      <li key={`${r.matchId}:${r.innings}`} data-testid={`${testid}-row`} data-now={r.now || undefined} data-runs={r.runs}
        style={r === under ? { borderTop: `1px solid ${T.line.normal}`, marginTop: T.space.xs, paddingTop: T.space.xs } : undefined}>
        {onOpenMatch ? (
          <a href={`/app/matches/${encodeURIComponent(r.matchId)}`} className="os-state" style={box}
            onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); onOpenMatch(r.matchId); } }}>{inner}</a>
        ) : <span style={box}>{inner}</span>}
      </li>
    );
  };
  return <ul data-testid={testid} style={{ listStyle: "none", margin: 0, padding: 0 }}>{five.map(row)}{under && row(under)}</ul>;
}
