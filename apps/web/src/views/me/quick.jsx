/**
 * A QUICK LOOK AT A PLAYER, over a scorecard (views/matchcentre/passportSheet.jsx, a chunk of its own): his name on the
 * green, his figures on the board, and the way to his whole page for a reader who may already open that page. The
 * sheet has asked the door before it draws this; the career read is asked under its own rule, and a reader it does
 * not answer sees no board.
 */
import { useContext } from "react";
import { T } from "../../design/tokens.js";
import { useLive } from "../../lib/live.js";
import { doorTo, ownRecordId } from "../../lib/family.js";
import { familyOf } from "../../lib/held.js";
import { ProfileDoor } from "../../lib/openProfile.js";
import { basisWords } from "../../lib/compare.js";
import { rateOrCount } from "../../lib/figureWords.js";
import { pictureOfPlayer } from "../../lib/myWork.js";
import { PageBand } from "../../ui/pageBand.jsx";

/** The way to his whole page: his own, his family's, or the staff's; null where this reader has none. @param {string} id */
export function useWholePage(id) {
  const door = useContext(ProfileDoor);
  if (!door || !id) return null;
  if (id === ownRecordId() && door.reach.includes("me")) return () => door.go("me");
  if (familyOf().has(id) && door.reach.includes("family")) return () => { doorTo(id, "career"); door.go("family"); };
  return door.reach.includes("profiles") ? () => door.player(id) : null;
}

/** @param {{ id: string, role: string, name: import("react").ReactNode }} p  `name`: the sheet's own heading, drawn on the band */
export function QuickHead({ id, role, name }) {
  const { rows } = useLive("players", role), p = rows.find((x) => x.id === id);
  return <PageBand person picture={/** @type {any} */ (pictureOfPlayer(p?.role))} title={/** @type {any} */ (name)} line={[p?.schoolName, p?.team].filter(Boolean).join(" · ") || null}/>;
}

/** His career on the board: the figures the whole page leads with, and what they rest on. */
export function QuickBoard({ id, role }) {
  const read = useLive("career", role, 0, { playerId: id }), c = read.rows.find((r) => r.id === id) ?? null;
  if (read.loading && !c) return <div role="status" aria-label="Loading his figures" style={{ height: "150px", borderRadius: T.radius.lg, background: T.board.face }}/>;
  if (!c || !(c.innings > 0 || c.ballsBowled > 0)) return null;
  const rate = (/** @type {any} */ k) => { const r = rateOrCount(k, c); return r.none ? [] : [{ k: r.label, v: r.text, words: r.words }]; };
  const figs = [...(c.innings > 0 ? [{ k: "Runs", v: c.runs, words: false }] : []), ...(c.ballsBowled > 0 ? [{ k: "Wickets", v: c.wkts, words: false }] : []), ...(c.innings > 0 ? [{ k: "Innings", v: c.innings, words: false }] : []), ...rate("avg"), ...rate("sr"), ...rate("econ").filter(() => c.ballsBowled > 0)];
  return (
    <section aria-label="Career figures" data-testid="quick-board" style={{ background: T.board.face, border: `1px solid ${T.board.rule}`, borderRadius: T.radius.lg, padding: T.space.lg, display: "grid", gap: T.space.md }}>
      <dl style={{ margin: 0, display: "flex", flexWrap: "wrap", justifyContent: "center", gap: T.space.md, textAlign: "center" }}>
        {figs.map((f) => (
          <div key={f.k} style={{ display: "grid", gap: "2px", width: `calc((100% - 2 * ${T.space.md}) / 3)`, minWidth: 0, alignContent: "start" }}>
            <dd style={{ ...(f.words ? { ...T.role.body, fontSize: "14px", color: T.board.dim } : { ...T.role.figure.md, fontSize: "24px", color: T.board.figure }), margin: 0, order: 1 }}>{f.v}</dd>
            <dt style={{ ...T.role.label, color: T.board.dim, order: 2, overflowWrap: "anywhere" }}>{f.k}</dt>
          </div>
        ))}
      </dl>
      <p style={{ ...T.role.body, fontSize: "14px", color: T.board.dim, margin: 0, textAlign: "center" }}>{basisWords(c)}</p>
    </section>
  );
}
