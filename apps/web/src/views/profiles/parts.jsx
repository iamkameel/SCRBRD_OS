/**
 * The small pieces every profile draws (Profiles, 3 Dec 2026): a section
 * heading, a figure tile, a season line, a results ring and a row of bars.
 * Inline SVG and the existing tokens only; nothing here animates, so
 * prefers-reduced-motion has nothing to honour. Every chart says itself in
 * words (role="img" and an aria-label), and none is drawn over nothing: the
 * caller draws a sentence instead.
 */
import { useEffect, useState } from "react";
import { D, textOn } from "../../design/tokens.js";
import { signedIn } from "../../lib/api.js";
import { readOnce, readQuery } from "../../lib/live.js";
import { Card } from "../../ui/primitives.jsx";
import { Icon } from "../../ui/icons.jsx";
import { sparkGeometry, spokenSeries } from "../../lib/journey.js";

/** A section of a profile: a heading in the page's label face, then its body. */
export function Section({ title, sub, icon, children, testId }) {
  return (
    <section data-testid={testId} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", textTransform: "uppercase", display: "inline-flex", alignItems: "center", gap: "6px" }}>
          {icon && <span aria-hidden="true" style={{ display: "inline-flex" }}><Icon name={icon}/></span>}{title}
        </h3>
        {sub && <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{sub}</span>}
      </div>
      {children}
    </section>
  );
}

/** One plain sentence where a part has nothing to show. Never a chart of zeros. */
export function Plain({ children, testId }) {
  return <div role="status" data-testid={testId} style={{ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textMuted }}>{children}</div>;
}

/** A figure with its label: the hero numbers of a profile. */
export function Figure({ label, value, sub, color = D.textPrimary, testId }) {
  return (
    <div data-testid={testId} style={{ padding: "12px", background: D.surf2, borderRadius: D.md, border: `1px solid ${D.border}`, minWidth: 0 }}>
      <div style={{ fontFamily: D.mono, fontSize: "20px", fontWeight: 700, color: textOn(color), lineHeight: 1.1, overflowWrap: "anywhere" }}>{value}</div>
      {sub && <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "4px", overflowWrap: "anywhere" }}>{sub}</div>}
      <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "4px", lineHeight: 1.3 }}>{label}</div>
    </div>
  );
}

/** A grid of figures that wraps from one column at 390 to several at 1366. */
export const FigureGrid = ({ children, min = 120 }) => (
  <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill,minmax(${min}px,1fr))`, gap: "8px" }}>{children}</div>
);

/**
 * A small line over the seasons, oldest to newest, with a dot per season he
 * took part in and a gap where he did not. The last value is printed beside
 * the line, so the reader has a number as well as a shape.
 * @param {{ seasons: {season: string}[], values: (number|null)[], color: string, label: string, none: string, testId?: string }} p
 */
export function SeasonSpark({ seasons, values, color, label, none, testId }) {
  const W = 220, H = 56;
  const { points, segments } = sparkGeometry(values, { w: W, h: H, pad: 6 });
  const shown = points.filter(Boolean);
  const last = shown[shown.length - 1];
  return (
    <Card sx={{ padding: "12px 14px" }} data-testid={testId}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px", marginBottom: "6px" }}>
        <span style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{label}</span>
        {last && <span style={{ fontFamily: D.mono, fontSize: "14px", fontWeight: 700, color: textOn(color) }}>{last.v} <span style={{ fontSize: "12px", fontWeight: 400, color: D.textMuted }}>in {seasons[last.i]?.season}</span></span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
        aria-label={spokenSeries(label, seasons, values, none)} style={{ display: "block", overflow: "visible", maxHeight: "72px" }}>
        <line x1="0" y1={H - 6} x2={W} y2={H - 6} stroke={D.border} strokeWidth="1"/>
        {segments.map((seg, k) => seg.length > 1 && (
          <polyline key={k} points={seg.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
        ))}
        {shown.map((p) => <circle key={p.i} cx={p.x} cy={p.y} r="3.5" fill={p === last ? color : D.surf1} stroke={color} strokeWidth="2"/>)}
      </svg>
      <div aria-hidden="true" style={{ display: "flex", justifyContent: "space-between", marginTop: "4px", fontFamily: D.mono, fontSize: "12px", color: D.textMuted }}>
        <span>{seasons[0]?.season}</span>{seasons.length > 1 && <span>{seasons[seasons.length - 1]?.season}</span>}
      </div>
    </Card>
  );
}

/**
 * Won, lost and the rest as one ring, with the counts in words beside it. The
 * caller draws it only when there is at least one result.
 */
export function ResultRing({ won, lost, other, size = 64, testId }) {
  const total = won + lost + other;
  const r = size / 2 - 6, c = 2 * Math.PI * r;
  const arcs = [[won, D.emerald], [lost, D.rose], [other, D.textMuted]];
  let at = 0;
  return (
    <div data-testid={testId} style={{ display: "flex", alignItems: "center", gap: "12px" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
        aria-label={`Won ${won}, lost ${lost}${other ? `, ${other} other` : ""}, of ${total} completed`} style={{ flexShrink: 0 }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={D.surf3} strokeWidth="8"/>
        {arcs.map(([n, col], i) => {
          if (!n) return null;
          const len = (n / total) * c;
          const el = <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="8"
            strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-at} transform={`rotate(-90 ${size / 2} ${size / 2})`}/>;
          at += len;
          return el;
        })}
        <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontFamily={D.mono} fontSize="14" fontWeight="700" fill={D.textPrimary}>{total}</text>
      </svg>
      <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textSecondary, lineHeight: 1.6 }}>
        <div><span style={{ color: textOn(D.emerald), fontWeight: 700 }}>Won {won}</span></div>
        <div><span style={{ color: D.roseText, fontWeight: 700 }}>Lost {lost}</span></div>
        {other > 0 && <div>Other {other}</div>}
      </div>
    </div>
  );
}

/**
 * Labelled bars, each against the largest. A bar of nought is not drawn: its
 * row says the count, and the caller leaves out a row that has none.
 * @param {{ items: { key: string, label: string, value: number, note?: string }[], color: string, testId?: string }} p
 */
export function Bars({ items, color, testId }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div data-testid={testId} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      {items.map((it) => (
        <div key={it.key}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontFamily: D.body, fontSize: "12px", color: D.textPrimary, marginBottom: "3px" }}>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{it.label}</span>
            <span style={{ fontFamily: D.mono, color: D.textMuted, flexShrink: 0 }}>{it.note ?? it.value}</span>
          </div>
          <div aria-hidden="true" style={{ height: "6px", borderRadius: D.pill, background: D.surf2, overflow: "hidden" }}>
            {it.value > 0 && <div style={{ height: "100%", width: `${Math.max(4, (it.value / max) * 100)}%`, borderRadius: D.pill, background: color }}/>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A profile's hero: initials, name, badges and a line under them. */
export function Hero({ name, heroMark, color, badges, line, children, testId }) {
  return (
    <div data-testid={testId} style={{ background: `linear-gradient(135deg,${color}18,${D.surf1} 60%)`, padding: "20px", borderBottom: `1px solid ${D.border}` }}>
      <div style={{ display: "flex", gap: "16px", alignItems: "flex-start", flexWrap: "wrap" }}>
        <div aria-hidden="true" style={{ width: "64px", height: "64px", borderRadius: "50%", background: color + "2a", border: `3px solid ${color}55`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <span style={{ fontFamily: D.head, fontSize: "22px", fontWeight: 800, color: textOn(color) }}>{heroMark}</span>
        </div>
        <div style={{ flex: "1 1 200px", minWidth: 0 }}>
          <h2 style={{ margin: "0 0 6px", fontFamily: D.head, fontSize: "22px", fontWeight: 800, color: D.textPrimary, overflowWrap: "anywhere" }}>{name}</h2>
          {badges && <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "6px" }}>{badges}</div>}
          {line && <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textSecondary, lineHeight: 1.5, maxWidth: "560px" }}>{line}</div>}
        </div>
      </div>
      {children}
    </div>
  );
}

/** Two initials from a name, titles ("Mr", "Ms", "Mrs", "Dr") and anything in brackets left out. @param {string | null | undefined} name */
export function initialsFrom(name) {
  const words = String(name ?? "").replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter((w) => w && !/^(mr|ms|mrs|dr|prof)\.?$/i.test(w));
  // First and last word, by whole characters (an emoji or an accented capital is one, not half of one).
  const pick = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return pick.map((w) => Array.from(w)[0]).join("").toUpperCase() || "?";
}

const IDLE = { rows: [], live: false, loading: false, error: null, status: null };
/**
 * One read, made only when `params` is given and a session exists: no params
 * is no request at all (a read with its narrowing param missing would be
 * refused, or worse, answered wider). The same adapter and query useLive()
 * uses, so it can ask no more than the screen that already makes it.
 * @param {string} resource  @param {Record<string, string> | null} params  @param {number} [nonce]
 */
export function useReadIf(resource, params, nonce = 0) {
  const query = params ? readQuery(params) : null;
  const on = signedIn() && query != null;
  const [state, setState] = useState(on ? { ...IDLE, loading: true } : IDLE);
  useEffect(() => {
    if (!on) { setState(IDLE); return; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    readOnce(resource, query).then((next) => { if (!cancelled) setState(next); });
    return () => { cancelled = true; };
  }, [on, resource, query, nonce]);
  return state;
}
