import { T } from "../design/tokens.js";
import { BentoCard } from "../ui/surfaces.jsx";

/**
 * The office's tiles (Stitch wave 5, the XP-6 follow-up; lib/officeTiles.js): a short row of counts on the office's
 * and the director's Today, each with its source, its owner and its deadline or age, and one action. Drawn under
 * "Needs you", which leads with what is open; the tiles say every list the reader works, zero and a failed read
 * included. Presentation only: the tiles are the queue's own rows, and each door is the row's own (views/queueDoors.js).
 *
 * A grid that wraps on its own: two tiles across at 390, a row of five at 1366. Every tile is one button of at least
 * 44px; nothing under 12px; nothing moves, so there is nothing for reduced motion to stop.
 *
 * @param {{ tiles: import("../lib/officeTiles.js").Tile[],
 *           doorOf: (tile: import("../lib/officeTiles.js").Tile) => {label: string, go: () => void} | null }} p
 */
export function OfficeTiles({ tiles, doorOf }) {
  const line = { ...T.role.body, color: T.content.secondary, margin: 0, display: "block", overflowWrap: /** @type {const} */ ("anywhere") };
  return (
    // The width of the day, as Needs you and the set-up list are: a row of tiles, not a half-width block of four.
    <BentoCard level="a" title="At a glance" data-testid="office-tiles">
      <ul style={{ margin: 0, padding: T.space.md, display: "grid", gap: T.space.sm, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, var(--tile, 150px)), 1fr))" }}>
        {tiles.map((t) => {
          const door = doorOf(t);
          const failed = t.state === "could_not_read";
          const inner = (
            <>
              <span style={{ ...T.role.label, color: T.content.tertiary, display: "block" }}>{t.label}</span>
              {/* The count, or a failed read said in words: never a 0 for a list that was not read (I08), nor for a school with nobody to count. */}
              <span data-testid="office-tile-count" style={{ ...(t.figure ? T.role.figure.md : T.role.figure.lg), color: T.content.primary, display: "block", marginTop: T.space.xs }}>
                {t.count == null ? "—" : t.figure ?? t.count}
              </span>
              <span data-testid="office-tile-fact" style={{ ...line, color: T.content.primary }}>{t.fact}</span>
              <span data-testid="office-tile-source" style={line}>{t.source}</span>
              <span data-testid="office-tile-owner" style={line}>{[t.owner, t.when].filter(Boolean).join(" · ")}</span>
              {door && <span data-testid="office-tile-door" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, display: "block", marginTop: T.space.xs }}>{door.label} <span aria-hidden="true">›</span></span>}
            </>
          );
          const box = { display: "block", width: "100%", height: "100%", minHeight: `${T.floor.target}px`, padding: `${T.space.sm} ${T.space.md}`, margin: 0,
            textAlign: /** @type {const} */ ("left"), background: "transparent", color: "inherit", font: "inherit",
            border: `1px solid ${failed ? T.line.strong : T.line.normal}`, borderRadius: T.radius.md };
          return (
            <li key={t.key} data-testid="office-tile" data-key={t.key} data-state={t.state} data-count={t.count ?? ""} data-kind={t.action?.kind ?? ""}
              data-match={t.action?.matchId ?? undefined} style={{ listStyle: "none", minWidth: 0 }}>
              {door
                ? <button type="button" className="os-state" data-testid={`office-tile-open-${t.key}`} onClick={door.go} style={{ ...box, cursor: "pointer" }}>{inner}</button>
                : <div style={box}>{inner}</div>}
            </li>
          );
        })}
      </ul>
    </BentoCard>
  );
}
