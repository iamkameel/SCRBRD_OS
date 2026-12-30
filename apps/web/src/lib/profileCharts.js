/**
 * MY PROFILE'S BORROWED CHARTS, worked out from rows the page has already read (views/me/charts.jsx): his runs or his
 * wickets against each school, season by season, and his batting against each kind of bowling. Pure;
 * apps/web/test/profile-charts.test.mjs proves it. No bowler, and no other boy, is in anything it returns.
 */
import { COMPARE_FLOOR } from "./compare.js";

/**
 * His opponents down the side, his seasons across. A square is null where he has no innings against them that season;
 * nought is a figure: he batted, or bowled, and that is what he made. The most met first, then the most made.
 * @param {any[]} rows  battingLines() or bowlingLines(), each with its season
 * @param {(r: any) => string | null} opponent  @param {(r: any) => number} value
 * @returns {{ seasons: string[], rows: { opponent: string, total: number, times: number, cells: ({ v: number, rows: any[] } | null)[] }[], top: number, unknown: number }}
 */
export function againstSchools(rows, opponent, value) {
  const seasons = [...new Set(rows.map((r) => r.season).filter(Boolean))].sort();
  const by = new Map();
  let unknown = 0;
  for (const r of rows) {
    const who = opponent(r);
    if (!who || !r.season) { unknown++; continue; }
    const o = by.get(who) ?? { opponent: who, total: 0, times: 0, cells: seasons.map(() => null) };
    const at = seasons.indexOf(r.season), cell = o.cells[at] ?? { v: 0, rows: [] };
    cell.v += value(r); cell.rows.push(r);
    o.cells[at] = cell; o.total += value(r); o.times++;
    by.set(who, o);
  }
  const list = [...by.values()].sort((a, b) => b.times - a.times || b.total - a.total || a.opponent.localeCompare(b.opponent));
  return { seasons, rows: list, top: Math.max(0, ...list.flatMap((o) => o.cells.map((c) => c?.v ?? 0))), unknown };
}

/** A square's depth on the grid's own scale (ui/charts/kit.jsx stepOf, nought to twenty), from its share of his most. @param {number} v @param {number} top */
export const depthOf = (v, top) => (top > 0 ? Math.max(1, (v / top) * 20) : 1);

const KIND = Object.freeze({ F: "Pace", M: "Medium", S: "Spin" });
/**
 * His batting against each kind of bowling, from `matchups`: the balls, the runs and the times that bowling got him
 * out, all three kinds always, and a strike rate only over the floor every rate in SCRBRD keeps. A bowler whose kind nobody recorded is in no
 * row, and his balls are counted in `unsaid`, with those the read could not give a bowler for.
 * @param {any[]} matchups  this batter's rows  @param {number | null} faced  every ball he has faced, from his career
 */
export function againstKinds(matchups, faced) {
  const by = new Map();
  for (const m of matchups ?? []) {
    const k = KIND[/** @type {keyof typeof KIND} */ (String(m.bowlingStyle ?? "").trim().toUpperCase())];
    if (!k) continue;
    const o = by.get(k) ?? { kind: k, balls: 0, runs: 0, outs: 0 };
    o.balls += Number(m.balls) || 0; o.runs += Number(m.runs) || 0; o.outs += Number(m.dismissals) || 0;
    by.set(k, o);
  }
  const rows = Object.values(KIND).map((k) => { const o = by.get(k) ?? { kind: k, balls: 0, runs: 0, outs: 0 }; return { ...o, sr: o.balls >= COMPARE_FLOOR ? (o.runs * 100) / o.balls : null }; });
  const said = rows.reduce((n, r) => n + r.balls, 0);
  return { rows, said, unsaid: faced == null ? null : Math.max(0, faced - said), floor: COMPARE_FLOOR };
}

/** The groups a coach has rated him in. A radar is drawn for three or more. @param {any} o  lib/radar.js overallOf() */
export const enoughForRadar = (o) => (o?.rated ?? 0) >= 3;
