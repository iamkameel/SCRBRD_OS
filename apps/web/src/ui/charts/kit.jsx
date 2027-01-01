import { useEffect, useId, useState } from "react";
import { T } from "../../design/tokens.js";
import { Card } from "../card.jsx";

/**
 * THE CHART KIT: one look for every chart (Kameel, 28 Dec 2026).
 *
 * The figure first, then one plain sentence, then a quiet drawing with ONE
 * thing lit. The rest is grey until it is tapped. Every colour is
 * T.chart's (design/tokens.js), so a change there is a change to every chart
 * that draws from here; no screen names a chart colour of its own.
 *
 *   ChartFrame   the card: title, figure, sentence, drawing, source line
 *   EmptyFrame   the same card's drawing before there is anything to draw
 *   BarRows/Bar  a name, its figure, and a thin track; a lime mark is a target
 *   Columns      one column a season (an over, a match), one of them lit
 *   Drawing      a picture in its own pixels, for the two below
 *   Line, Glow   a line that gathers colour up to now, and the light behind now
 *   GridCell     one square of the grid, quieter to stronger, never red
 *
 * THE RULES IT KEEPS. A gradient is one hue building towards now or towards
 * the value; figures and targets are solid. Batting and bowling keep their
 * hue everywhere (`kind`). Nothing is read under 12px: a drawing with words in
 * it is drawn at its own width in pixels (useWidth), never scaled. No name is
 * cut. Nothing here moves. Every id is useId's, so two charts on a page never
 * share a gradient.
 *
 * @typedef {"bat" | "bowl" | "field" | "main"} Kind
 */

/** @param {Kind} kind */
const pair = (kind) => (kind === "bat" ? [T.chart.batA, T.chart.batB] : kind === "bowl" ? [T.chart.bowlA, T.chart.bowlB] : kind === "field" ? [T.chart.fieldA, T.chart.fieldB] : [T.chart.mainA, T.chart.mainB]);
/** The colour a kind builds to: the point that is now, solid. @param {Kind} kind */
export const litColor = (kind) => pair(kind)[1];

/** The type of a chart's words. Functions: a token is read when it is drawn. */
export const chartTitle = () => ({ margin: 0, fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.3, fontWeight: 600, color: T.content.secondary });
const figureStyle = () => ({ margin: `${T.space.xs} 0 0`, fontFamily: T.type.body, fontSize: "32px", lineHeight: 1.1, fontWeight: 700, letterSpacing: "-0.02em",
  fontVariantNumeric: "tabular-nums", color: T.content.primary, overflowWrap: "anywhere" });
const sayStyle = () => ({ margin: `${T.space.xs} 0 0`, fontFamily: T.type.body, fontSize: "15px", lineHeight: 1.4, color: T.content.primary });
const smallStyle = () => ({ fontFamily: T.type.body, fontSize: `${T.floor.read}px`, lineHeight: 1.4, color: T.content.secondary });

/** The big figure and what it is of. */
export function Figure({ children, unit = null, ...rest }) {
  return (
    <p {...rest} style={figureStyle()}>
      {children}{unit != null && <span style={{ fontSize: "17px", fontWeight: 600, letterSpacing: 0, marginLeft: "2px", color: T.content.secondary }}>{" "}{unit}</span>}
    </p>
  );
}

/**
 * The card every chart sits in. `controls` (a season, a player) stand between
 * the title and the figure they change; `source` closes it, under a rule.
 * @param {{ title: import("react").ReactNode, figure?: import("react").ReactNode, unit?: import("react").ReactNode, say?: import("react").ReactNode,
 *   controls?: import("react").ReactNode, source?: import("react").ReactNode, children?: import("react").ReactNode, sx?: object, [k: string]: any }} props
 */
export function ChartFrame({ title, figure = null, unit = null, say = null, controls = null, source = null, children = null, sx = {}, ...rest }) {
  return (
    <Card {...rest} sx={{ padding: T.space.lg, minWidth: 0, ...sx }}>
      <h3 style={chartTitle()}>{title}</h3>
      {controls && <div style={{ margin: `${T.space.md} 0` }}>{controls}</div>}
      {figure != null && <Figure unit={unit}>{figure}</Figure>}
      {say && <p style={sayStyle()}>{say}</p>}
      {children != null && children !== false && <div style={{ marginTop: T.space.md }}>{children}</div>}
      {source && <div style={{ marginTop: T.space.md, borderTop: `1px solid ${T.chart.rule}`, paddingTop: "10px" }}>{source}</div>}
    </Card>
  );
}

/** The shape a chart will take, in outline: under the words that say there is nothing to draw yet. */
export function EmptyShape() {
  return (
    <div aria-hidden="true" style={{ display: "flex", alignItems: "flex-end", gap: "5px", height: "72px", marginTop: T.space.md }}>
      {[28, 48, 20, 64, 36, 72, 52, 28, 66, 40].map((h, i) => (
        <span key={i} style={{ flex: 1, height: `${h}px`, borderRadius: T.radius.xs, border: `1.5px dashed ${T.chart.track}` }}/>
      ))}
    </div>
  );
}

/** Nothing to draw yet: the sentence that says so, over the shape. */
export function EmptyFrame({ children, testid }) {
  return (
    <div data-testid={testid}>
      <p style={{ ...sayStyle(), margin: 0 }}>{children}</p>
      <EmptyShape/>
    </div>
  );
}

/**
 * The thin track: the value building along it, and a lime mark where a coach's
 * target stands. A quiet bar is grey; it is never red.
 * @param {{ value: number | null, max: number, target?: number | null, kind?: Kind, lit?: boolean }} props
 */
export function Bar({ value, max, target = null, kind = "main", lit = true }) {
  const [a, b] = lit ? pair(kind) : [T.chart.quietB, T.chart.other];
  const at = (/** @type {number} */ v) => Math.min(100, Math.max(0, (v / max) * 100));
  return (
    <span aria-hidden="true" style={{ display: "block", position: "relative", height: "8px", borderRadius: T.radius.xs, background: T.chart.track }}>
      {value != null && value > 0 && <span style={{ display: "block", height: "100%", borderRadius: T.radius.xs, background: `linear-gradient(90deg,${a},${b})`, width: `${Math.max(2, at(value))}%` }}/>}
      {target != null && (
        <span data-testid="target-mark" style={{ position: "absolute", top: "-4px", left: `calc(${at(target)}% - 3px)`, width: "3px", height: "16px", borderRadius: "2px",
          background: T.chart.target, boxShadow: `0 0 0 2px ${T.surface.raised}` }}/>
      )}
    </span>
  );
}

/** A name, its figure (`text`) and its track. `label` is whole, always. */
export function BarRow({ label, text, ...bar }) {
  return (
    <span style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: `6px ${T.space.md}`, alignItems: "baseline", width: "100%", textAlign: "left",
      fontFamily: T.type.body, fontSize: "15px", lineHeight: 1.3, fontWeight: 500, color: T.content.primary }}>
      <span style={{ overflowWrap: "anywhere" }}>{label}</span>
      <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums", textAlign: "right" }}>{text}</span>
      <span style={{ gridColumn: "1 / -1" }}><Bar {...bar}/></span>
    </span>
  );
}

/** Which one is lit: the one tapped while it is still there, else the one the chart opens on. */
export function useLit(items, first = items[0]?.key) {
  const [tapped, setTapped] = useState(null);
  const lit = items.find((i) => i.key === tapped) ?? items.find((i) => i.key === first) ?? items[0] ?? null;
  return /** @type {[any, (k: any) => void]} */ ([lit, setTapped]);
}

const press = () => ({ display: "block", width: "100%", minHeight: `${T.floor.target}px`, padding: "7px 0", margin: 0, border: 0, background: "transparent", color: "inherit", cursor: "pointer" });
const list = { listStyle: "none", margin: 0, padding: 0 };

/**
 * Rows in the order they are handed, one of them lit. The order is the
 * caller's: nothing is ranked here.
 * @param {{ items: { key: string, label: import("react").ReactNode, v: number | null, text: import("react").ReactNode }[], max: number, kind: Kind,
 *   lit: any, onLight: (k: string) => void, rowProps?: (item: any) => object, [k: string]: any }} props
 */
export function BarRows({ items, max, kind, lit, onLight, rowProps = () => ({}), ...rest }) {
  return (
    <ol {...rest} style={list}>
      {items.map((it) => (
        <li key={it.key} {...rowProps(it)}>
          <button type="button" className="pressBtn" aria-pressed={it.key === lit} onClick={() => onLight(it.key)} style={press()}>
            <BarRow label={it.label} text={it.text} value={it.v} max={max} kind={kind} lit={it.key === lit}/>
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * One column each, on one baseline, one of them lit. A column builds upwards
 * and only a tall one reaches the brightest of its colour. One with no figure says so in
 * words (`text`), never a column of nought.
 * @param {{ items: { key: string, label: import("react").ReactNode, v: number | null, text: import("react").ReactNode }[], max: number, kind: Kind,
 *   lit: any, onLight: (k: string) => void, rowProps?: (item: any) => object, height?: number, [k: string]: any }} props
 */
export function Columns({ items, max, kind, lit, onLight, rowProps = () => ({}), height = 110, ...rest }) {
  return (
    <div style={{ overflowX: "auto", maxWidth: "100%" }}>
      {/* One row wherever they fit at 56px each; on a narrower screen the last goes underneath, never off the side. */}
      <ol {...rest} style={{ ...list, display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
        {items.map((it) => {
          const on = it.key === lit, [a, b] = on ? pair(kind) : [T.chart.quietA, T.chart.quietB];
          return (
            <li key={it.key} {...rowProps(it)} style={{ flex: "1 1 56px", minWidth: 0, maxWidth: "104px" }}>
              <button type="button" className="pressBtn" aria-pressed={on} onClick={() => onLight(it.key)}
                style={{ ...press(), ...smallStyle(), textAlign: "center", fontVariantNumeric: "tabular-nums", color: on ? T.content.primary : T.content.secondary, fontWeight: on ? 600 : 500 }}>
                <span style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", height: `${height + 22}px`, borderBottom: `1px solid ${T.chart.rule}` }}>
                  <span style={{ paddingBottom: T.space.xs }}>{it.text}</span>
                  {it.v != null && it.v > 0 && (
                    <span aria-hidden="true" style={{ display: "block", flexShrink: 0, height: `${Math.max(3, (it.v / max) * (height - 12))}px`, borderRadius: `${T.radius.xs} ${T.radius.xs} 0 0`,
                      background: `linear-gradient(0deg,${a},${b}) bottom/100% ${height - 12}px no-repeat` }}/>
                  )}
                </span>
                <span style={{ display: "block", paddingTop: T.space.xs }}>{it.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * The width a box has on the page, in pixels: what a drawing with words in it
 * is drawn at. `first` until it is measured. The box is held in state, not in
 * a ref, because a chart is often drawn after its panel (its read was still
 * coming), and an effect that ran once would have measured nothing.
 */
export function useWidth(first = 320) {
  const [el, setEl] = useState(/** @type {HTMLDivElement | null} */ (null));
  const [w, setW] = useState(first);
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const seen = new ResizeObserver(([e]) => { const now = Math.floor(e.contentRect.width); if (now > 0) setW(now); });
    seen.observe(el);
    return () => seen.disconnect();
  }, [el]);
  return /** @type {[(el: HTMLDivElement | null) => void, number]} */ ([setEl, w]);
}

/** A picture one unit to the pixel, so 12px in it is 12px on the page. `box` is useWidth()'s ref. */
export function Drawing({ box, width, height, children, ...rest }) {
  return (
    <div ref={box} style={{ width: "100%", minWidth: 0, overflow: "hidden" }}>
      <svg {...rest} viewBox={`0 0 ${width} ${height}`} width={width} height={height} style={{ display: "block" }}>{children}</svg>
    </div>
  );
}

/** Words on a drawing: 12px and no smaller. `strong` for the one that is lit, on a halo so a line behind it never runs through it. */
export function Label({ strong = false, children, ...rest }) {
  return <text {...rest} fontSize={T.floor.read} fontFamily={T.type.body} fontWeight={strong ? 600 : 500} fill={strong ? T.content.primary : T.content.tertiary}
    {...(strong ? { stroke: T.surface.raised, strokeWidth: 4, strokeLinejoin: "round", paintOrder: "stroke" } : {})}>{children}</text>;
}

/** A quiet level across a drawing, its value at the left. */
export function Level({ y, x1, x2, children = null }) {
  return (
    <>
      <line x1={x1} x2={x2} y1={y} y2={y} stroke={T.chart.rule} strokeWidth="1"/>
      {children != null && <Label x={x1 - 6} y={y + 4} textAnchor="end">{children}</Label>}
    </>
  );
}

/**
 * A line that gathers colour from its first point to its last, over a faint
 * wash down to `base` that gathers with it. `quiet` is the other line: grey, thinner, no wash. One
 * point is a short stroke, not a line.
 * @param {{ points: { x: number, y: number }[], kind?: Kind, quiet?: boolean, base?: number | null, testid?: string }} props
 */
export function Line({ points, kind = "bat", quiet = false, base = null, testid }) {
  const id = `kit${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  if (!points.length) return null;
  const [a, b] = quiet ? [T.chart.track, T.chart.other] : pair(kind);
  const wash = !quiet && base != null;
  const first = points[0], last = points[points.length - 1];
  const stroke = { stroke: `url(#${id}l)`, strokeWidth: quiet ? 2 : 3, strokeLinejoin: /** @type {const} */ ("round"), strokeLinecap: /** @type {const} */ ("round") };
  if (points.length === 1) {
    return <line data-testid={testid} x1={first.x - 8} x2={first.x + 8} y1={first.y} y2={first.y} {...stroke} stroke={b}/>;
  }
  const path = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return (
    <>
      <defs>
        <linearGradient id={`${id}l`} gradientUnits="userSpaceOnUse" x1={first.x} y1="0" x2={last.x} y2="0">
          <stop offset="0" stopColor={a}/><stop offset="1" stopColor={b}/>
        </linearGradient>
        {wash && (
          <>
            <linearGradient id={`${id}w`} gradientUnits="userSpaceOnUse" x1="0" y1={Math.min(...points.map((p) => p.y))} x2="0" y2={base}>
              <stop offset="0" stopColor={b} stopOpacity="0.38"/><stop offset="1" stopColor={b} stopOpacity="0"/>
            </linearGradient>
            <linearGradient id={`${id}x`} gradientUnits="userSpaceOnUse" x1={first.x} y1="0" x2={last.x} y2="0">
              <stop offset="0" stopColor="white" stopOpacity="0"/><stop offset="0.4" stopColor="white" stopOpacity="0.2"/><stop offset="1" stopColor="white"/>
            </linearGradient>
            <mask id={`${id}m`} maskUnits="userSpaceOnUse" x={first.x} y="0" width={last.x - first.x} height={base}>
              <rect x={first.x} y="0" width={last.x - first.x} height={base} fill={`url(#${id}x)`}/>
            </mask>
          </>
        )}
      </defs>
      {wash && <polygon mask={`url(#${id}m)`} fill={`url(#${id}w)`} points={`${path} ${last.x.toFixed(1)},${base} ${first.x.toFixed(1)},${base}`}/>}
      <polyline data-testid={testid} fill="none" points={path} {...stroke}/>
    </>
  );
}

/** The glow behind the one point that is now. */
export function Glow({ x, y, kind = "bat" }) {
  return <circle cx={x} cy={y} r="12" fill={litColor(kind)} fillOpacity="0.22"/>;
}

/** Which of the grid's four steps a rating out of 20 sits on. */
export const stepOf = (/** @type {number} */ v) => (v < 9 ? 1 : v < 13 ? 2 : v < 16 ? 3 : 4);

/** One square of the grid: a figure on its step, or an empty square that says why in words a reader hears. */
export function GridCell({ v, children, none }) {
  const step = v == null ? 0 : stepOf(v);
  return (
    <span style={{ position: "relative", display: "grid", placeItems: "center", height: "40px", borderRadius: "9px", fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, fontVariantNumeric: "tabular-nums",
      ...(step ? { background: `linear-gradient(155deg,${T.chart.sheen},transparent 62%) ${T.chart[`cell${step}`]}`, color: T.chart[`ink${step}`] }
        : { border: `1.5px dashed ${T.chart.track}`, color: T.content.tertiary }) }}>
      {step ? children : <><span aria-hidden="true">–</span><span className="sr-only">{none}</span></>}
    </span>
  );
}

/** What the four steps mean, in words at both ends. */
export function GridKey({ top, ends = ["Lower", `higher, out of ${top}`], children }) {
  return (
    <p style={{ ...smallStyle(), margin: `${T.space.md} 0 0`, display: "flex", flexWrap: "wrap", gap: `${T.space.xs} ${T.space.lg}` }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: T.space.xs }}>
        {ends[0]} {[1, 2, 3, 4].map((k) => <span key={k} aria-hidden="true" style={{ width: "22px", height: "10px", borderRadius: "3px", background: T.chart[`cell${k}`] }}/>)} {ends[1]}
      </span>
      <span>{children}</span>
    </p>
  );
}
