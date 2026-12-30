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
 * @param {{role: string, umpire?: boolean, onNav: (page: string) => void}} props
 */
export function DownFor({ role, umpire = false, onNav }) {
  const read = useLive("my_match_duties", role);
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
        {read.rows.map((d) => (
          <div key={d.id} data-testid="down-for-match" style={{ display: "grid", gap: "4px", justifyItems: "start" }}>
            <p style={{ ...line, color: D.textPrimary, fontWeight: 700 }}>{d.home ?? "A side"} v {d.opponent}</p>
            <p style={line}>{DUTY_WORDS[d.duty] ?? d.duty}. {humanWhen(d.starts_at)}{d.ground ? `, ${d.ground}` : ", ground to be confirmed"}.</p>
            {d.status === "postponed" && <p style={line}>Postponed. You will be told the new date.</p>}
            {d.confirmed_at && <p style={line}>You confirmed the result. The director of sport acknowledges it next.</p>}
            <Btn size="sm" variant={d.can_confirm ? "primary" : "ghost"} data-testid={d.can_confirm ? "down-for-confirm" : "down-for-open"}
              onClick={() => { requestResult(d.match_id); onNav("matches"); }}>{d.can_confirm ? "Confirm the result" : "Open the match"}</Btn>
          </div>
        ))}
      </div>
    </BentoCard>
  );
}
