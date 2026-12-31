/**
 * THREE CHARTS BORROWED FOR MY PROFILE (Kameel, 30 Dec 2026: "there could be things we can borrow … like the matrices"),
 * drawn from rows the page has, or from reads this reader already makes: against each school (the Skills grid), against
 * each kind of bowling, and his coach's ratings as a shape. Nothing low is red, no word judges him, and no bowler or
 * other boy is named.
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { useBoyRead, useSkills } from "../../lib/live.js";
import { RUBRIC_MAX, overallOf } from "../../lib/radar.js";
import { againstKinds, againstSchools, depthOf, enoughForRadar } from "../../lib/profileCharts.js";
import { rateWords } from "../../lib/figureWords.js";
import { Bar, GridCell, GridKey } from "../../ui/charts/kit.jsx";
import { Action, Card, Line, NoneOr } from "../family/parts.jsx";

const EIGHT = 8;
const head = () => ({ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.3, fontWeight: 600, color: T.content.secondary, padding: "0 0 4px" });

/**
 * Against each school: his opponents down the side, his seasons across.
 * @param {{ bat: any[], bowl: any[], opens?: "bat" | "bowl", opponent: (r: any) => string | null, self: boolean, row: (kind: "bat" | "bowl") => (r: any) => import("react").ReactNode }} p
 *   `row` draws one innings as the page's own lists do, with its way to the scorecard
 */
export function AgainstSchools({ bat, bowl, opens = "bat", opponent, self, row }) {
  const [picked, setKind] = useState(/** @type {"bat" | "bowl" | null} */ (null)), kind = picked ?? (opens === "bowl" && bowl.length ? "bowl" : bat.length ? "bat" : "bowl"), [all, setAll] = useState(false);
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  const runs = kind === "bat", rows = runs ? bat : bowl;
  const g = againstSchools(rows, opponent, (r) => (runs ? r.runs : r.wickets ?? 0));
  if (!g.rows.length) return null;
  const shown = all ? g.rows : g.rows.slice(0, EIGHT), unit = (/** @type {number} */ n) => `${n} ${runs ? (n === 1 ? "run" : "runs") : n === 1 ? "wicket" : "wickets"}`;
  const at = shown.flatMap((o) => o.cells.map((c, i) => ({ key: `${o.opponent}|${g.seasons[i]}`, o, c, season: g.seasons[i] }))).find((x) => x.key === open && x.c);
  const pick = (/** @type {"bat" | "bowl"} */ k, /** @type {string} */ word) => (
    <button type="button" aria-pressed={kind === k} data-testid={`schools-${k}`} onClick={() => { setKind(k); setOpen(null); }} className="pressBtn os-state os-pick"
      style={{ minHeight: "44px", padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer", background: kind === k ? T.light.chosen : "transparent",
        border: `1px solid ${kind === k ? T.light.chosenEdge : T.line.normal}`, color: kind === k ? T.content.primary : T.content.secondary, ...T.role.control, fontSize: "14px" }}>{word}</button>
  );
  return (
    <Card testid="profile-schools">
      {bat.length > 0 && bowl.length > 0 && <div role="group" aria-label="Batting or bowling" style={{ display: "flex", gap: T.space.sm }}>{pick("bat", "Runs")}{pick("bowl", "Wickets")}</div>}
      <div style={{ overflowX: "auto" }} tabIndex={g.seasons.length > 4 ? 0 : undefined}>
        <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: "4px" }}>
          <caption className="sr-only">{self ? "Your" : "His"} {runs ? "runs" : "wickets"} against each school, season by season</caption>
          <thead><tr><th scope="col" style={{ ...head(), textAlign: "left" }}>School</th>{g.seasons.map((s) => <th key={s} scope="col" style={{ ...head(), textAlign: "center", minWidth: "48px" }}>{s}</th>)}</tr></thead>
          <tbody>{shown.map((o) => (
            <tr key={o.opponent} data-testid="schools-row">
              <th scope="row" style={{ textAlign: "left", fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.3, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere", paddingRight: T.space.sm }}>{o.opponent}</th>
              {o.cells.map((c, i) => {
                const key = `${o.opponent}|${g.seasons[i]}`;
                return (
                  <td key={key} style={{ padding: 0 }}>
                    {c ? <button type="button" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key} data-testid="schools-cell" data-v={c.v}
                      aria-label={`${o.opponent}, ${g.seasons[i]}: ${unit(c.v)} in ${c.rows.length} innings`} className="pressBtn"
                      style={{ display: "grid", alignContent: "center", width: "100%", minHeight: "44px", minWidth: "44px", padding: 0, background: "none", border: "none", cursor: "pointer", borderRadius: "11px",
                        outline: open === key ? `3px solid ${T.brand.accentText}` : undefined, outlineOffset: "1px" }}><GridCell v={depthOf(c.v, g.top)} none="">{c.v}</GridCell></button>
                      : <span style={{ display: "grid", alignContent: "center", minHeight: "44px" }}><GridCell v={null} none="Did not meet"/></span>}
                  </td>);
              })}
            </tr>))}</tbody>
        </table>
      </div>
      {at?.c && (
        <div data-testid="schools-open" style={{ borderTop: `1px solid ${T.line.subtle}`, paddingTop: T.space.sm }}>
          <Line strong>{at.o.opponent}, {at.season}: {unit(at.c.v)}</Line>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{at.c.rows.map(row(kind))}</ul>
        </div>
      )}
      {g.rows.length > EIGHT && <div><Action testid="schools-all" onClick={() => setAll(!all)}>{all ? `Show the first ${EIGHT}` : `Show all ${g.rows.length} schools`}</Action></div>}
      <GridKey ends={["Fewer", "More"]}>An empty square: {self ? "you" : "he"} did not {runs ? "bat" : "bowl"} against them that season. Tap a square to see the matches.</GridKey>
      {g.unknown > 0 && <Line quiet testid="schools-unknown">{g.unknown} {g.unknown === 1 ? "innings is" : "innings are"} left out: the match is not on your fixtures, so the school is not known here.</Line>}
    </Card>
  );
}

/** Against pace, medium and spin: kinds_of_bowling (db/258), given to whoever reads his career, and naming no bowler. */
export function AgainstKinds({ boy, role, career, self }) {
  const [nonce, setNonce] = useState(0), read = useBoyRead("kinds_of_bowling", role, boy.id, nonce);
  const k = againstKinds(read.rows, career?.ballsFaced ?? null), max = Math.max(1, ...k.rows.map((r) => r.runs));
  if (read.error && !read.rows.length) return <Card label="Against pace, medium and spin" testid="profile-kinds-unread"><NoneOr read={read} what="the kinds of bowling" none="" onRetry={() => setNonce(nonce + 1)} testid="profile-kinds-none"/></Card>;
  if (!k.said) return null;
  return (
    <Card label="Against pace, medium and spin" testid="profile-kinds">
      {k.rows.map((r) => (
        <div key={r.kind} data-testid="kinds-row" data-kind={r.kind} data-balls={r.balls} style={{ display: "grid", gap: "4px", padding: `${T.space.xs} 0` }}>
          <span style={{ display: "flex", justifyContent: "space-between", gap: T.space.sm, flexWrap: "wrap", fontFamily: T.type.body, fontSize: "15px", color: T.content.primary, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ fontWeight: 600 }}>{r.kind}</span>
            {r.balls > 0 ? <span><strong style={{ fontWeight: 700 }}>{r.runs} {r.runs === 1 ? "run" : "runs"}</strong> from {r.balls} {r.balls === 1 ? "ball" : "balls"}</span> : <span style={{ color: T.content.secondary }}>None recorded</span>}
          </span>
          {r.balls > 0 && <>
            <Bar value={r.runs} max={max} kind="bat" lit/>
            <Line quiet>{r.outs === 0 ? "Never out to it" : `Out ${r.outs === 1 ? "once" : r.outs === 2 ? "twice" : `${r.outs} times`}`}{r.sr != null && ` · strike rate ${rateWords("sr", { sr: r.sr, ballsFaced: r.balls }).text}`}</Line>
          </>}
        </div>))}
      <Line quiet testid="kinds-unsaid">{k.unsaid > 0 ? `${k.unsaid} of the ${k.said + k.unsaid} balls ${self ? "you" : "he"} faced have no bowling kind recorded, so they are not here.` : `Every ball ${self ? "you" : "he"} faced is here.`} {k.rows.some((r) => r.balls > 0 && r.sr == null) && `A strike rate starts from ${k.floor} balls. `}Run outs are not counted: no bowler got {self ? "you" : "him"} out.</Line>
    </Card>
  );
}

/** His coach's ratings as a shape, from the skills read this reader already has; nothing under three groups. */
export function useRadar(role, id) {
  const { skills } = useSkills(role), mine = skills?.[id];
  return mine && enoughForRadar(overallOf(mine)) ? mine : null;
}

const W = 340, H = 310, MIDX = W / 2, MIDY = 152, REACH = 104, RINGS = [5, 10, 15, 20];
/**
 * The web alone, as wide as its card, with each group's figure at its point: the bars the Skills page sets beside it
 * would say the same four numbers again. A group nobody has rated is named under it, never a point at the centre.
 */
export function SkillsShape({ skills, self = false }) {
  const o = overallOf(skills), rated = o.axes.filter((a) => a.value != null), missing = o.axes.filter((a) => a.value == null);
  const at = (/** @type {number} */ i, /** @type {number} */ v) => { const t = -Math.PI / 2 + (i * 2 * Math.PI) / rated.length; return [MIDX + Math.cos(t) * REACH * (v / RUBRIC_MAX), MIDY + Math.sin(t) * REACH * (v / RUBRIC_MAX)]; };
  const line = (/** @type {(a: any) => number} */ v) => rated.map((a, i) => at(i, v(a)).map((n) => n.toFixed(1)).join(",")).join(" ");
  const said = rated.map((a) => `${a.label} ${a.value}`).join(", ");
  return (
    <Card label={`${self ? "Your" : "His"} coach's ratings, 1 to 20`} testid="profile-radar">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${said}, out of ${RUBRIC_MAX}`} data-testid="profile-skills-shape" style={{ width: "100%", maxWidth: "440px", height: "auto", display: "block", margin: "0 auto" }}>
        {RINGS.map((v) => <polygon key={v} points={line(() => v)} fill="none" stroke={v === RUBRIC_MAX ? T.line.strong : T.line.normal} strokeWidth="1"/>)}
        {rated.map((a, i) => { const [x, y] = at(i, RUBRIC_MAX); return <line key={a.key} x1={MIDX} y1={MIDY} x2={x} y2={y} stroke={T.line.normal} strokeWidth="1"/>; })}
        <polygon points={line((a) => a.value)} fill={T.brand.accentText} fillOpacity="0.22" stroke={T.brand.accentText} strokeWidth="3" strokeLinejoin="round"/>
        {rated.map((a, i) => { const [x, y] = at(i, a.value); return <circle key={a.key} cx={x} cy={y} r="5" fill={T.brand.accentText} stroke={T.surface.raised} strokeWidth="2"/>; })}
        {rated.map((a, i) => {
          const [x, y] = at(i, RUBRIC_MAX), side = Math.abs(x - MIDX) < 4 ? "middle" : x > MIDX ? "start" : "end", dy = y < MIDY - 20 ? -26 : y > MIDY + 20 ? 20 : -4, dx = side === "start" ? 7 : side === "end" ? -7 : 0;
          return (
            <text key={a.key} x={x + dx} y={y + dy} textAnchor={side} fontFamily={T.type.body}>
              <tspan fontSize="15" fontWeight="600" fill={T.content.secondary}>{SHORT[a.key] ?? a.label}</tspan>
              <tspan x={x + dx} dy="20" fontSize="20" fontWeight="700" fill={T.content.primary}>{a.value}</tspan>
            </text>);
        })}
      </svg>
      <Line strong>{o.overall} of {RUBRIC_MAX}, the average of the {["", "one", "two", "three", "four"][rated.length]}</Line>
      {missing.length > 0 && <Line quiet>{missing.map((a) => a.label).join(" and ")} {missing.length === 1 ? "is" : "are"} not rated yet.</Line>}
    </Card>
  );
}
/** The side labels are drawn beside the web, so the widest is kept to the room there is. */
const SHORT = /** @type {Record<string, string>} */ ({ technical: "Technical", mental: "Mental", tactical: "Tactical", physical: "Physical" });
