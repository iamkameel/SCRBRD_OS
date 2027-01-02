import { D, T } from "../design/tokens.js";
import { Btn, ReadState } from "../ui/primitives.jsx";
import { BentoCard } from "../ui/surfaces.jsx";
import { useLive } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { humanWhen } from "../lib/format.js";
import { requestResult } from "../lib/cockpitNav.js";
import { DUTY_WORDS } from "../lib/dutyWords.js";

/**
 * What an umpire is down for, first on his Today (db/222): the match, the time
 * and the ground, and at the end of it "Confirm the result", which opens the
 * match where the confirm is (matchcentre/official.jsx). Names nobody.
 * An umpire down for nothing yet is told what he sees and what he waits for (db/254).
 * One who umpires and scores a match reads it once, and opens the pad from here: it asks one tap a ball (pad.jsx).
 * @param {{role: string, umpire?: boolean, onNav: (page: string) => void, onOpenScorer?: (match: any, asRole?: string) => void,
 *          besides?: string}} props  `besides`: drawn only for one who is down for something besides this duty
 */
export function DownFor({ role, umpire = false, onNav, onOpenScorer, besides }) {
  const read = useLive("my_match_duties", role, 0, null, { keep: true });
  const matches = useLive("matches", role);
  /** @type {any[]} */
  const down = [];
  for (const d of read.rows) {
    const had = down.find((x) => x.match_id === d.match_id);
    if (had) { had.duties.push(d.duty); had.can_confirm ||= d.can_confirm; had.books_wait ||= d.books_wait; had.confirmed_at ??= d.confirmed_at; }
    else down.push({ ...d, duties: [d.duty] });
  }
  const dutyWords = (/** @type {string[]} */ duties) => { const w = duties.map((x) => DUTY_WORDS[x] ?? x).sort((a, b) => Number(a === "Scorer") - Number(b === "Scorer")); return [w[0], ...w.slice(1).map((x) => x.toLowerCase())].join(" and "); };
  if (besides && !read.rows.some((d) => d.duty !== besides)) return null;
  const line = { ...T.role.body, color: D.textSecondary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") };
  if (read.error || (read.loading && !read.rows.length)) {
    return <BentoCard level="a" title="You are down for" data-testid="down-for"><ReadState read={readState(read, { what: "your matches" })} compact/></BentoCard>;
  }
  if (!read.rows.length) return !umpire ? null : (
    <BentoCard level="a" title="You are down for" data-testid="down-for">
      <div style={{ display: "grid", gap: "12px", justifyItems: "start" }}>
        <p style={line} data-testid="down-for-none">No match yet. You see your school's matches and their scores. You umpire or score only the ones it puts you on, and each comes to you here.</p>
        <Btn size="sm" variant="ghost" onClick={() => onNav("matches")} data-testid="down-for-matches">See the matches</Btn>
      </div>
    </BentoCard>
  );
  return (
    <BentoCard level="a" title="You are down for" data-testid="down-for">
      <div style={{ display: "grid", gap: "16px" }}>
        {down.map((d) => {
          const pad = onOpenScorer && d.duties.length > 1 && d.duties.includes("scorer") && ["scheduled", "live"].includes(d.status) ? matches.rows.find((/** @type {any} */ m) => m.id === d.match_id) : null;
          return (
          <div key={d.id} data-testid="down-for-match" style={{ display: "grid", gap: "4px", justifyItems: "start" }}>
            <p style={{ ...line, color: D.textPrimary, fontWeight: 700 }}>{d.home ?? "A side"} v {d.opponent}</p>
            <p style={line}>{dutyWords(d.duties)}. {humanWhen(d.starts_at)}{d.ground ? `, ${d.ground}` : ", ground to be confirmed"}.</p>
            {d.duties.includes("umpire") && ["scheduled", "live"].includes(d.status) && humanWhen(d.starts_at).startsWith("Today") && <p style={line} data-testid="down-for-after">When it is over, come back here to confirm the result.</p>}
            {d.status === "postponed" && <p style={line}>Postponed. You will be told the new date.</p>}
            {d.books_wait && <p style={{ ...line, color: D.textPrimary }} data-testid="down-for-books">The match is over and it is your turn. Settle the scorers' books, then confirm the result.</p>}
            {d.confirmed_at && <p style={line}>You confirmed the result. The director of sport acknowledges it next.</p>}
            {pad && <Btn size="sm" data-testid="down-for-pad" onClick={() => onOpenScorer?.(pad, "scorer")}>Open the pad</Btn>}
            <Btn size="sm" variant={d.can_confirm || d.books_wait ? "primary" : "ghost"} data-testid={d.can_confirm ? "down-for-confirm" : "down-for-open"}
              onClick={() => { requestResult(d.match_id); onNav("matches"); }}>{d.can_confirm ? "Confirm the result" : d.books_wait ? "Settle the books" : "Open the match"}</Btn>
          </div>
          );
        })}
      </div>
    </BentoCard>
  );
}
