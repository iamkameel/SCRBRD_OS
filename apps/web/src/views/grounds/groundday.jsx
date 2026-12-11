/**
 * Grounds as a day (Stitch slice 32): the pieces the groundkeeper's Today and a ground's page share.
 *
 * Read-only. Closures come from GET /api/grounds/:id/closures, which Postgres answers under facility.read at the
 * ground's school, the same as the ground row itself; whoever may open the page may read them. Changing a closure,
 * a slot or a pitch report stays with facility.manage (views/groundoffers.jsx, the pitch-report form), and a reader
 * without it is shown none of those controls. A fixture shows its sides and time and nothing about a child.
 */
import { useEffect, useState } from "react";
import { D } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { saClock, saDate } from "../../lib/saTime.js";
import { dayWords } from "../../lib/league.js";
import { sidesLine } from "../../lib/matchCentre.js";
import { pitchWords } from "../../lib/captain.js";
import { Badge, Card } from "../../ui/primitives.jsx";
import { Icon } from "../../ui/icons.jsx";
import { closuresFrom, fixturesAt, groundStatus, lastPitchReport } from "../../lib/groundsDay.js";

/**
 * Each ground's closures, by ground id. `ready` is false until the first answer; a ground whose read fails is left
 * out, and the status word then reads from fixtures alone (it never claims Closed without a closure to name).
 * @param {{ id: string, live?: boolean }[]} grounds @param {number} [nonce]
 * @returns {{ byGround: Record<string, any[]>, ready: boolean }}
 */
export function useGroundClosures(grounds, nonce = 0) {
  const [state, setState] = useState({ byGround: /** @type {Record<string, any[]>} */ ({}), ready: false });
  const key = grounds.map((g) => g.id).join(",");
  useEffect(() => {
    if (!signedIn() || !grounds.length) { setState({ byGround: {}, ready: true }); return undefined; }
    let off = false;
    Promise.all(grounds.filter((g) => g.live !== false).map((g) =>
      api(`/api/grounds/${g.id}/closures`).then((r) => [g.id, r?.closures ?? []]).catch(() => null)))
      .then((pairs) => { if (!off) setState({ byGround: Object.fromEntries(pairs.filter(Boolean)), ready: true }); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the ids are the dependency, not the array
  }, [key, nonce]);
  return state;
}

const TONE = { rose: () => D.rose, amber: () => D.amber, emerald: () => D.emerald };

/** The ground's one status word. @param {{ status: { word: string, tone: "rose" | "amber" | "emerald" }, id?: string }} p */
export function StatusWord({ status, id }) {
  return <Badge color={TONE[status.tone]()} data-testid={id ? `ground-status-${id}` : "ground-status"}>{status.word}</Badge>;
}

/** "Sat 19 Dec, 09:00 · Hilton v Kearsney". @param {any} m */
export const fixtureLine = (m) => `${dayWords(saDate(m.startsAt))}, ${saClock(m.startsAt) ?? "—"} · ${sidesLine(m)}`;

const H = () => ({ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", marginBottom: "10px" });
const P = () => ({ fontFamily: D.body, fontSize: "14px", color: D.textPrimary, margin: 0, lineHeight: 1.45 });
const ROW = () => ({ padding: "8px 0", borderBottom: `1px solid ${D.border}` });

/**
 * A ground's page, the part every reader may have: its schedule, its last pitch report and its closures.
 * @param {{ ground: { id: string, name: string }, matches: any[], closures: any[], reports: any[], day: string }} p
 */
export function GroundPageCard({ ground, matches, closures, reports, day }) {
  const status = groundStatus(ground, { day, matches, closures });
  const upcoming = fixturesAt(ground, matches).filter((m) => saDate(m.startsAt) >= day).slice(0, 5);
  const last = lastPitchReport(ground, matches, reports);
  const words = last ? pitchWords(last.report) : null;
  const shut = closuresFrom(closures, day);
  return (
    <div data-testid="ground-page" style={{ display: "grid", gridTemplateColumns: "var(--g-2,1fr 1fr)", gap: "12px", marginBottom: "14px" }}>
      <Card sx={{ padding: "14px 16px" }} data-testid="ground-schedule">
        <div style={H()}>SCHEDULE <StatusWord status={status} id={ground.id}/></div>
        {upcoming.length === 0
          ? <p style={P()}>Nothing is scheduled here.</p>
          : upcoming.map((m) => <div key={m.id} style={ROW()}><p style={P()} data-testid="ground-fixture">{fixtureLine(m)}</p></div>)}
      </Card>
      <Card sx={{ padding: "14px 16px" }} data-testid="ground-last-report">
        <div style={H()}>LAST PITCH REPORT</div>
        {words
          ? <>
              <p style={P()}>{words}</p>
              <p style={{ ...P(), fontSize: "12px", color: D.textMuted, marginTop: "6px" }}>
                Filed {dayWords(saDate(last.report.reportedAt))} for {last.match ? fixtureLine(last.match) : "a fixture here"}.
              </p>
            </>
          : <p style={P()}>No pitch report has been filed for this ground.</p>}
      </Card>
      <Card sx={{ padding: "14px 16px", gridColumn: "1 / -1" }} data-testid="ground-closures">
        <div style={H()}>CLOSURES</div>
        {shut.length === 0
          ? <p style={P()}>The ground is not closed.</p>
          : shut.map((c) => (
              <div key={c.id} style={ROW()}>
                <p style={P()}><Icon name="ground"/> {closureWords(c)}: {c.reason}</p>
              </div>))}
      </Card>
    </div>
  );
}

/** "Wed 16 Dec" or "Wed 16 Dec to Fri 18 Dec". The closure's `to` is the start of the day after it ends. @param {{ from: string, to: string }} c */
export function closureWords(c) {
  const from = saDate(c.from);
  const lastDay = saDate(Date.parse(c.to) - 1);
  return from === lastDay ? dayWords(from) : `${dayWords(from)} to ${dayWords(lastDay)}`;
}
