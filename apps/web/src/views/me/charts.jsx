/**
 * THREE CHARTS BORROWED FOR MY PROFILE (Kameel, 30 Dec 2026: "there could be things we can borrow … like the matrices"),
 * drawn from rows the page has, or from reads this reader already makes: against each school (the Skills grid), against
 * each kind of bowling, and his coach's ratings as a shape. Nothing low is red, no word judges him, and no bowler or
 * other boy is named.
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { useLive, useSkills } from "../../lib/live.js";
import { overallOf } from "../../lib/radar.js";
import { againstKinds, againstSchools, depthOf, enoughForRadar } from "../../lib/profileCharts.js";
import { rateWords } from "../../lib/figureWords.js";
import { Bar, GridCell, GridKey } from "../../ui/charts/kit.jsx";
import { OverallRadar } from "../../ui/overallRadar.jsx";
import { Action, Card, Line } from "../family/parts.jsx";

const EIGHT = 8;
const head = () => ({ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.3, fontWeight: 600, color: T.content.secondary, padding: "0 0 4px" });

/**
 * Against each school: his opponents down the side, his seasons across.
 * @param {{ bat: any[], bowl: any[], opponent: (r: any) => string | null, self: boolean, row: (kind: "bat" | "bowl") => (r: any) => import("react").ReactNode }} p
 *   `row` draws one innings as the page's own lists do, with its way to the scorecard
 */
export function AgainstSchools({ bat, bowl, opponent, self, row }) {
  const [kind, setKind] = useState(/** @type {"bat" | "bowl"} */ (bat.length ? "bat" : "bowl")), [all, setAll] = useState(false);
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
                        outline: open === key ? `2px solid ${T.content.primary}` : undefined, outlineOffset: "1px" }}><GridCell v={depthOf(c.v, g.top)} none="">{c.v}</GridCell></button>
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
      <GridKey top="Higher">Deeper for more. An empty square: {self ? "you" : "he"} did not {runs ? "bat" : "bowl"} against them that season. Tap a square to see the matches.</GridKey>
      {g.unknown > 0 && <Line quiet testid="schools-unknown">{g.unknown} {g.unknown === 1 ? "innings is" : "innings are"} left out: the match is not on your fixtures, so the school is not known here.</Line>}
    </Card>
  );
}

/**
 * Against pace, medium and spin: from `matchups`, asked for this one batter, under its own rule. The staff's page alone:
 * a row needs a bowler this reader may read, so a boy is answered for the bowlers of his own side and his parent for
 * none (tools/smoke-browser-my-profile.mjs prints who is given what), which drawn for them would be a wrong picture.
 */
export function AgainstKinds({ boy, role, career, self }) {
  const { rows } = useLive("matchups", role, 0, { batterId: boy.id });
  const k = againstKinds(rows.filter((m) => m.batterId === boy.id), career?.ballsFaced ?? null), max = Math.max(1, ...k.rows.map((r) => r.balls));
  if (!k.rows.length) return null;
  return (
    <Card label="Against pace, medium and spin" testid="profile-kinds">
      {k.rows.map((r) => {
        const rate = rateWords("sr", { sr: r.sr, ballsFaced: r.balls, runs: r.runs, dismissals: r.outs });
        return (
          <div key={r.kind} data-testid="kinds-row" data-kind={r.kind} style={{ display: "grid", gap: "4px", padding: `${T.space.xs} 0` }}>
            <span style={{ display: "flex", justifyContent: "space-between", gap: T.space.sm, flexWrap: "wrap" }}>
              <span style={{ fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, color: T.content.primary }}>{r.kind}</span>
              <span style={{ fontFamily: T.type.body, fontSize: "15px", color: T.content.primary, fontVariantNumeric: "tabular-nums" }}>{r.runs} runs · {r.balls} balls · out {r.outs}</span>
            </span>
            <Bar value={r.balls} max={max} kind="bat" lit/>
            <Line quiet>{r.sr != null ? `Strike rate ${rate.text}` : `${r.balls} balls: too few for a strike rate (${k.floor} or more)`}</Line>
          </div>);
      })}
      <Line quiet testid="kinds-unsaid">{k.unsaid == null ? "Some balls have no bowling kind recorded." : k.unsaid > 0 ? `${k.unsaid} of the ${k.said + k.unsaid} balls ${self ? "you" : "he"} faced have no bowling kind recorded, so they are not here.` : `Every ball ${self ? "you" : "he"} faced is here.`} Run outs are not counted: no bowler got {self ? "you" : "him"} out.</Line>
    </Card>
  );
}

/** His coach's ratings as a shape, from the skills read this reader already has; nothing under three groups. */
export function useRadar(role, id) {
  const { skills } = useSkills(role), mine = skills?.[id];
  return mine && enoughForRadar(overallOf(mine)) ? mine : null;
}
export function SkillsShape({ skills, self = false }) {
  return <Card label={`${self ? "Your" : "His"} coach's ratings, 1 to 20`} testid="profile-radar"><OverallRadar skills={skills} size={140} testId="profile-skills-shape" plain/></Card>;
}
