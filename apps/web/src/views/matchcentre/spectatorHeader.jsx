import { T } from "../../design/tokens.js";
import { Icon } from "../../ui/iconCore.jsx";

/**
 * The spectator's header, from the Stitch export's batch 1 (Adopt 3 and 11),
 * in our tokens: the band of labelled figures and the ball-log stamp. What
 * each says is lib/matchCentre.js figureBand() and logStamp(); this file only
 * draws it, and imports nothing signed-in, so the public page could draw it
 * too (its bundle holds a ceiling, tools/check-bundle.mjs).
 */

/**
 * Up to four short labels, each with its figure under it, on the board's own
 * black (`board.face`, which stays black in both themes: DESIGN_DIRECTION §1).
 * Two to a row on a phone, all in one row where there is room. A description
 * list in a named group: a screen reader hears "The match in figures", then
 * each label and its figure in words.
 *
 * The rules between the figures are each cell's own top and left edges, and
 * the list sits a pixel up and to the left inside its frame, which clips the
 * rules on the outer edge: a row a figure short stays black, never ruled.
 * @param {{items: {key: string, label: string, value: string, say: string}[], testid?: string}} p
 */
export function FigureBand({ items, testid = "mc-figure-band" }) {
  if (!items?.length) return null;
  const rule = `1px solid ${T.board.rule}`;
  return (
    <section data-testid={testid} aria-label="The match in figures"
      style={{ maxWidth: "720px", background: T.board.face, border: `1px solid ${T.board.face}`, borderRadius: T.radius.lg, overflow: "hidden" }}>
      <dl style={{ margin: "-1px 0 0 -1px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(132px, 1fr))" }}>
        {items.map((x) => (
          <div key={x.key} data-testid={`mc-band-${x.key}`}
            style={{ background: T.board.face, borderTop: rule, borderLeft: rule, padding: `${T.space.sm} ${T.space.md}`,
              display: "grid", gap: "2px", alignContent: "start", minWidth: 0 }}>
            <dt style={{ fontFamily: T.type.body, fontSize: "12px", lineHeight: 1.3, fontWeight: 600, color: T.board.dim }}>{x.label}</dt>
            <dd style={{ ...T.role.figure.md, color: T.board.figure, margin: 0, whiteSpace: "nowrap" }}>
              <span aria-hidden="true">{x.value}</span><span className="sr-only">{x.say}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * "Scorebook entry 312 · score checked": the log entry the figures on screen were
 * replayed up to, and, where the server's own fold of the same log gives the
 * same innings, that it was checked. A plain line, not a badge: it is the
 * figures' source, said once under them.
 * @param {{stamp: {head: number, verified: boolean, text: string} | null}} p
 */
export function LogStamp({ stamp }) {
  if (!stamp) return null;
  return (
    <p data-testid="mc-log-stamp" data-verified={stamp.verified ? "true" : "false"}
      style={{ fontFamily: T.type.mono, fontSize: "12px", lineHeight: 1.4, color: T.content.secondary, margin: 0,
        display: "inline-flex", alignItems: "center", gap: T.space.xs, fontVariantNumeric: "tabular-nums" }}>
      {stamp.verified && <Icon name="shield-check"/>}
      {stamp.text}
    </p>
  );
}
