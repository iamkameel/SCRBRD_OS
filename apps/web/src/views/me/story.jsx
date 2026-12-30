/**
 * HIS CAREER IN DRAWINGS (Kameel, 30 Dec 2026: "it needs some seasoning"): every run added up, his best day, and
 * every innings side by side. Gold with the bat, blue with the ball, pink in
 * the field and behind the stumps, lime for the one he has chosen. A nought and a low
 * score are drawn as they are and never remarked on; nothing here compares him with anybody.
 *
 * A finger along the line or the bars reads the match under it, and the row beneath opens that scorecard. The same by
 * key: each is a slider. What is drawn is also in the lists further down the page, in words.
 */
import { useEffect, useId, useRef, useState } from "react";
import { T } from "../../design/tokens.js";
import { Drawing, Glow, Label, Level, Line, litColor, useWidth } from "../../ui/charts/kit.jsx";
import { Icon } from "../../ui/icons.jsx";
import { BAND_FIELD, BAND_LIGHTER } from "../../ui/pageBand.jsx";
import { GROUND_COLOUR, MOUNT } from "../../ui/personPicture.jsx";
import { dayMonthYear } from "../../lib/recognitionWords.js";
import { bestDay, bestHands, flagsOf, handsOf, placeFlags, runningTotal, seasonsAlong, shotsOf } from "../../lib/careerStory.js";
import { figureOf, howOutWords } from "../../lib/careerPage.js";
import { CX, CY, R_BND, ballAngle, wagEnd } from "../../scorer/field.js";

const face = () => ({ background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.xl, padding: T.space.lg, minWidth: 0 });
const title = () => ({ ...T.role.title.md, color: T.content.primary, margin: 0 });
const quiet = () => ({ ...T.role.body, lineHeight: 1.4, color: T.content.secondary, margin: 0 });

/** What is under the fold comes up into its place once, as it is reached. What was on the screen already is simply there. */
function Arrive({ children }) {
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    const el = box.current;
    if (!el?.animate || typeof IntersectionObserver === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    if (el.getBoundingClientRect().top < window.innerHeight) return undefined;
    el.style.opacity = "0";
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect(); el.style.opacity = "";
      el.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: T.motion.ease });
    }, { rootMargin: "0px 0px -8% 0px" });
    seen.observe(el);
    return () => { seen.disconnect(); el.style.opacity = ""; };
  }, []);
  return <div ref={box} style={{ minWidth: 0 }}>{children}</div>;
}

/** A drawing a finger can be run along: the place nearest it is chosen. It lets the page scroll up and down under the same finger. */
function Along({ xs, at, onAt, label, said, testid, children }) {
  const near = (/** @type {import("react").PointerEvent<HTMLElement>} */ e) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    onAt(xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(xs[best] - x) ? i : best), 0));
  };
  const key = (/** @type {import("react").KeyboardEvent} */ e) => {
    const n = xs.length - 1, to = { ArrowRight: at == null ? 0 : Math.min(n, at + 1), ArrowUp: at == null ? 0 : Math.min(n, at + 1), ArrowLeft: at == null ? n : Math.max(0, at - 1), ArrowDown: at == null ? n : Math.max(0, at - 1), Home: 0, End: n }[e.key];
    if (to != null) { e.preventDefault(); onAt(to); } else if (e.key === "Escape" && at != null) onAt(null);
  };
  return (
    <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={xs.length} aria-valuenow={(at ?? xs.length - 1) + 1} aria-valuetext={said} data-testid={testid} onKeyDown={key}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); near(e); }} onPointerMove={(e) => { if (e.buttons || e.pressure > 0) near(e); }}
      style={{ touchAction: "pan-y", cursor: "pointer", borderRadius: T.radius.md, WebkitUserSelect: "none", userSelect: "none" }}>{children}</div>
  );
}

/** The innings that is chosen, in a row that opens its scorecard; until then, how to choose one. One height, so nothing under it moves. */
function Reads({ figure, head, small, open, hint, testid }) {
  const box = { display: "flex", alignItems: "center", gap: T.space.md, width: "100%", minHeight: "48px", margin: "6px 0 -4px", padding: 0, background: "transparent", border: 0, textAlign: /** @type {const} */ ("left"), color: "inherit" };
  if (head == null) return <p data-testid={testid} style={{ ...box, ...quiet(), margin: box.margin, textWrap: "balance" }}>{hint}</p>;
  const inner = (
    <>
      <span style={{ fontFamily: T.type.body, fontSize: "26px", lineHeight: 1, fontWeight: 700, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums", color: T.content.primary, minWidth: "44px" }}>{figure}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ ...T.role.body, lineHeight: 1.3, display: "block", fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{head}</span>
        <span style={{ ...quiet(), fontSize: "14px", display: "block" }}>{small}</span>
      </span>
      {open && <Icon name="chevron-down" style={{ transform: "rotate(-90deg)", color: T.content.tertiary, flexShrink: 0 }}/>}
    </>
  );
  return open ? <button type="button" className="pressBtn" onClick={open} data-testid={testid} style={{ ...box, cursor: "pointer" }}>{inner}</button> : <div data-testid={testid} style={box}>{inner}</div>;
}

/** The seasons under a drawing, each at the middle of its own stretch, with a quiet rule where one ends. */
function Years({ seasons, mid, edge, top, base }) {
  return seasons.map((s, k) => (
    <g key={s.season}>
      {k > 0 && edge && <line x1={edge(s.from)} x2={edge(s.from)} y1={top} y2={base} stroke={T.chart.rule} strokeWidth="1" strokeDasharray="2 4"/>}
      <Label x={mid(s)} y={base + 20} textAnchor="middle">{s.season}</Label>
    </g>
  ));
}

/** EVERY RUN, ADDED UP: one line from his first innings to his last, its seasons along the foot, a flag at each landmark. */
function CareerLine({ kind, line, words, against, open }) {
  const [box, w] = useWidth(334), [at, setAt] = useState(/** @type {number | null} */ (null));
  const H = 212, base = H - 28, top = 38, x0 = 6, x1 = w - 13, most = line[line.length - 1].total;
  const x = (/** @type {number} */ i) => (line.length === 1 ? (x0 + x1) / 2 : x0 + (i / (line.length - 1)) * (x1 - x0));
  const y = (/** @type {number} */ t) => base - (t / Math.max(1, most)) * (base - top);
  const pts = line.map((p) => ({ x: x(p.i), y: y(p.total) })), end = pts[pts.length - 1];
  const flags = flagsOf(line, kind).map((f) => ({ ...f, x: x(f.i), w: Math.round(f.words.length * 6.5 + 16) }));
  const placed = placeFlags(flags, pts), lit = litColor(kind), [peak, peakInk] = kind === "bowl" ? [T.chart.peak, T.chart.peakInk] : [lit, T.surface.raised], on = at == null ? null : line[at] ?? null, seasons = seasonsAlong(line);
  return (
    <section style={face()} data-testid="story-line" aria-label={words.line}>
      <h3 style={title()}>{words.line}</h3>
      <Along xs={pts.map((p) => p.x)} at={at} onAt={setAt} testid="story-line-along" label={`${words.line}, innings by innings`}
        said={on ? `${against(on.row)}, ${dayMonthYear(on.row.startsAt)}: ${words.of(on.v)}, ${on.total} by then` : `${words.of(most)} in ${line.length} innings`}>
        <Drawing box={box} width={w} height={H} aria-hidden="true">
          <line x1={x0} x2={w} y1={base} y2={base} stroke={T.chart.rule}/>
          <Years seasons={seasons} top={top} base={base} edge={(i) => (x(i) + x(i - 1)) / 2} mid={(s) => Math.min(w - 16, Math.max(16, (x(s.from) + x(s.to)) / 2))}/>
          <Line points={pts} kind={kind} base={base}/>
          {on && <line x1={x(on.i)} x2={x(on.i)} y1={top - 26} y2={base} stroke={T.chart.target} strokeWidth="2"/>}
          {flags.map((f, k) => {
            const p = placed[k], py = y(line[f.i].total), mid = p.top + 10;
            return (
              <g key={f.words} data-testid="story-flag">
                <line x1={f.x} x2={f.x} y1={p.top} y2={py} stroke={lit} strokeWidth="1.5"/>
                {/* A pennant, its tail away from the pole. */}
                <path d={p.right ? `M${f.x} ${p.top}h${f.w}l-6 10l6 10h-${f.w}z` : `M${f.x} ${p.top}h-${f.w}l6 10l-6 10h${f.w}z`} fill={peak}/>
                <text x={p.right ? f.x + (f.w - 5) / 2 : f.x - (f.w - 5) / 2} y={mid + 4.5} textAnchor="middle" fontFamily={T.type.body} fontSize={T.floor.read} fontWeight="700" fill={peakInk}>{f.words}</text>
                <circle cx={f.x} cy={py} r="3.5" fill={T.surface.raised} stroke={peak} strokeWidth="2"/>
              </g>
            );
          })}
          <Glow x={end.x} y={end.y} kind={kind}/><circle cx={end.x} cy={end.y} r="5" fill={peak}/>
          {on && <circle cx={x(on.i)} cy={y(on.total)} r="6" fill={T.chart.target} stroke={T.surface.raised} strokeWidth="2"/>}
        </Drawing>
      </Along>
      <Reads testid="story-line-reads" figure={on?.total} head={on && against(on.row)} small={on && `${words.of(on.v)} · ${dayMonthYear(on.row.startsAt)}`} open={on ? open(on.row) : null}
        hint="Slide a finger along to read each match."/>
    </section>
  );
}

/** That innings' shots on the banner's own green: where each went, the fours and sixes in gold. */
function SmallWheel({ shots, hand }) {
  const ends = shots.map((s) => ({ v: Number(s.value), xy: wagEnd(ballAngle(s, hand), s).xy })), big = (/** @type {{ v: number }} */ e) => e.v >= 4;
  return (
    <svg viewBox="12 12 276 276" aria-hidden="true" data-testid="story-wheel" style={{ display: "block", width: "100%", height: "auto" }}>
      <circle cx={CX} cy={CY} r="137" fill={BAND_FIELD}/><ellipse cx={CX} cy={CY} rx="62" ry="74" fill={BAND_LIGHTER}/><circle cx={CX} cy={CY} r={R_BND} fill="none" stroke={MOUNT} strokeOpacity=".35" strokeWidth="2.5"/>
      {[...ends].sort((a, b) => a.v - b.v).map((e, i) => <line key={i} x1={CX} y1={CY} x2={e.xy[0]} y2={e.xy[1]} stroke={big(e) ? GROUND_COLOUR.gold : MOUNT} strokeWidth={big(e) ? 4 : 2.5} strokeLinecap="round" opacity={big(e) ? 1 : 0.6}/>)}
      <rect x={CX - 5} y={CY - 16} width="10" height="32" rx="2" fill={T.strip.clay}/>
    </svg>
  );
}

/** HIS BEST DAY, told as a scorecard says it, and where he hit it. */
function BestDay({ kind, best, words, shots, coming, hand, against, open }) {
  const { row, figure } = best, bat = kind === "bat", seen = bat ? shotsOf(shots, row) : { shots: [], fours: null, sixes: null }, go = open(row);
  const edges = [seen.fours && `${seen.fours} ${seen.fours === 1 ? "four" : "fours"}`, seen.sixes && `${seen.sixes} ${seen.sixes === 1 ? "six" : "sixes"}`].filter(Boolean).join(" and ");
  const made = bat ? [howOutWords(row), row.ballsFaced ? `off ${row.ballsFaced} ${row.ballsFaced === 1 ? "ball" : "balls"}` : null].filter(Boolean).join(" ") : row.balls ? `in ${Math.floor(row.balls / 6)}${row.balls % 6 ? `.${row.balls % 6}` : ""} ${row.balls === 6 ? "over" : "overs"}` : null;
  const lit = litColor(kind), wheel = seen.shots.length > 0 || (bat && coming);
  const inner = (
    <>
      <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: T.space.md }}>
        <span role="heading" aria-level={3} style={title()}>{words.best}</span>
        {go && <Icon name="chevron-down" style={{ transform: "rotate(-90deg)", color: T.content.tertiary }}/>}
      </span>
      <span style={{ display: "grid", gridTemplateColumns: wheel ? "minmax(0, 1fr) minmax(0, 46%)" : "minmax(0, 1fr)", gap: T.space.md, alignItems: "center", marginTop: T.space.sm }}>
        <span style={{ display: "grid", gap: "2px", minWidth: 0 }}>
          <span style={{ fontFamily: T.type.body, fontSize: "clamp(48px, 18vw, 70px)", lineHeight: 0.95, fontWeight: 700, letterSpacing: "-0.05em", fontVariantNumeric: "tabular-nums", color: lit, whiteSpace: "nowrap" }}>{figure}{bat && !row.out && <span aria-hidden="true">*</span>}</span>
          {made && <span style={{ ...T.role.body, fontSize: "16px", lineHeight: 1.35, fontWeight: 600, color: T.content.primary, marginTop: "6px" }}>{made}</span>}
          {edges && <span style={quiet()}>{edges}</span>}
        </span>
        {wheel && <SmallWheel shots={seen.shots} hand={hand}/>}
      </span>
      <span style={{ ...T.role.body, display: "block", lineHeight: 1.4, color: T.content.primary, marginTop: T.space.md }}>{against(row)}, {dayMonthYear(row.startsAt)}</span>
    </>
  );
  const box = { ...face(), display: "block", width: "100%", boxSizing: /** @type {const} */ ("border-box"), textAlign: /** @type {const} */ ("left"),
    background: `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${lit} 13%, transparent), transparent 70%), ${T.surface.raised}` };
  return go ? <button type="button" className="pressBtn os-state" onClick={go} data-testid="story-best" style={{ ...box, cursor: "pointer" }}>{inner}</button> : <section data-testid="story-best" style={box}>{inner}</section>;
}

/** EVERY INNINGS SIDE BY SIDE, his seasons in order: one slim bar each, a line across the top where he was out, open where he was not. */
function Skyline({ kind, line, words, against, open }) {
  const [box, w] = useWidth(334), [at, setAt] = useState(/** @type {number | null} */ (null)), id = `sky${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const bat = kind === "bat", seasons = seasonsAlong(line), n = line.length, best = Math.max(...line.map((p) => p.v));
  const H = 204, base = H - 28, top = 26, x0 = 28, between = seasons.length > 1 ? Math.min(14, 60 / seasons.length) : 0;
  const step = Math.min(26, (w - x0 - between * (seasons.length - 1)) / n), wide = Math.max(1.5, step * 0.72);
  const nth = new Map(seasons.map((s, k) => [s.season, k])), left = (/** @type {{ i: number, season: string }} */ p) => x0 + p.i * step + (nth.get(p.season) ?? 0) * between + (step - wide) / 2;
  // As tall as his own best needs: a bowler's sixteen is not a line along the floor of a hundred.
  const most = Math.max(bat ? (best <= 25 ? 25 : best <= 50 ? 50 : 100) : 5, best), y = (/** @type {number} */ v) => base - (v / most) * (base - top);
  // Level on wickets, the one that cost fewer runs is his best, as it is on the board.
  const top1 = line.reduce((m, p) => (p.v > m.v || (!bat && p.v === m.v && (p.row.conceded ?? 1e9) < (m.row.conceded ?? 1e9)) ? p : m), line[0]), rich = (/** @type {{ v: number }} */ p) => p.v >= (bat ? 100 : 5), on = at == null ? null : line[at] ?? null;
  const [deep, b] = bat ? [T.chart.batA, T.chart.batB] : [T.chart.bowlA, T.chart.bowlB], a = `color-mix(in srgb, ${deep} 40%, ${b})`, figure = (/** @type {any} */ p) => (bat ? `${p.v}${p.row.out ? "" : "*"}` : `${p.v}`);
  return (
    <section style={face()} data-testid="story-skyline" aria-label={words.all}>
      <h3 style={title()}>{words.all}</h3>
      <Along xs={line.map((p) => left(p) + wide / 2)} at={at} onAt={setAt} testid="story-skyline-along" label={words.all}
        said={on ? `${figure(on)}, ${against(on.row)}, ${dayMonthYear(on.row.startsAt)}` : `${n} innings`}>
        <Drawing box={box} width={w} height={H} aria-hidden="true">
          <defs>
            <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={base} y2={top}><stop offset="0" stopColor={a}/><stop offset="1" stopColor={b}/></linearGradient>
            <linearGradient id={`${id}r`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={base} y2={top}><stop offset="0" stopColor={a}/><stop offset="0.45" stopColor={b}/><stop offset="1" stopColor={b}/></linearGradient>
          </defs>
          {(bat ? (most <= 25 ? [25] : most <= 50 ? [25, 50] : [50, 100]) : most <= 5 ? [5] : [5, most]).map((v) => <Level key={v} y={y(v)} x1={x0 - 2} x2={w}>{v}</Level>)}
          <line x1={x0 - 2} x2={w} y1={base} y2={base} stroke={T.chart.rule}/>
          {line.map((p) => {
            const x = left(p), up = y(p.v), chosen = p === on || (!bat && !on && p === top1), fill = chosen ? T.chart.target : `url(#${id}${rich(p) ? "r" : ""})`, edge = chosen ? T.chart.target : b;
            if (p.v === 0) return <rect key={p.key} data-testid="story-bar" x={x} y={base - 3} width={wide} height="3" rx="1" fill={chosen ? T.chart.target : a}/>;
            if (!bat || p.row.out) return <rect key={p.key} data-testid="story-bar" x={x} y={up} width={wide} height={base - up} rx={Math.min(1.5, wide / 4)} fill={fill}/>;
            // Not out: full to a little short of his score, then its two sides alone, and nothing closes them.
            const t = Math.min(1.5, wide / 4), above = Math.min(18, (base - up) / 2);
            return (
              <g key={p.key} data-testid="story-bar" data-open="true">
                <rect x={x} y={up + above} width={wide} height={base - up - above} fill={fill}/>
                <rect x={x} y={up} width={t} height={above + 1} fill={edge}/><rect x={x + wide - t} y={up} width={t} height={above + 1} fill={edge}/>
              </g>
            );
          })}
          {line.filter((p) => (rich(p) || (p === top1 && best > 0 && !line.some(rich))) && p !== on).map((p) => <Label key={p.key} strong x={Math.min(w - 14, left(p) + wide / 2)} y={y(p.v) - 7} textAnchor="middle">{figure(p)}</Label>)}
          {on && on.v > 0 && <Label strong x={Math.min(w - 14, left(on) + wide / 2)} y={y(on.v) - 7} textAnchor="middle">{figure(on)}</Label>}
          <Years seasons={seasons} top={top} base={base} edge={null} mid={(s) => (left(line[s.from]) + left(line[s.to]) + wide) / 2}/>
        </Drawing>
      </Along>
      <Reads testid="story-skyline-reads" figure={on && figure(on)} head={on && against(on.row)} open={on ? open(on.row) : null}
        small={on && [bat ? howOutWords(on.row) : null, dayMonthYear(on.row.startsAt)].filter(Boolean).join(" · ")}
        hint={bat && line.some((p) => !p.row.out) ? "Open at the top: not out. Tap a bar to read it." : "Tap a bar to read that match."}/>
    </section>
  );
}

const n1 = (/** @type {number} */ n, /** @type {string} */ one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const WORDS = (/** @type {boolean} */ self) => ({
  bat: { line: "Every run, added up", best: self ? "Your best day" : "His best day", all: "Every innings, side by side", of: (/** @type {number} */ n) => n1(n, "run") },
  bowl: { line: "Every wicket, added up", best: self ? "Your best day with the ball" : "His best day with the ball", all: "Every time with the ball, side by side", of: (/** @type {number} */ n) => n1(n, "wicket") },
});

/** What he did in the field or behind the stumps: the two things it is made of, the sum large, and each season's beside the next. */
function Hands({ kind, hands, best, unread, self, against, open }) {
  const [box, w] = useWidth(334), keep = kind === "keep", first = T.chart.fieldB, second = `color-mix(in srgb, ${T.chart.fieldA} 65%, ${T.chart.fieldB})`;
  const of = keep ? [["catch behind", "catches behind"], ["stumping", "stumpings"]] : [["catch", "catches"], ["run out", "run outs"]];
  const said = (/** @type {number} */ n, /** @type {number} */ k) => `${n} ${of[k][n === 1 ? 0 : 1]}`;
  const H = 184, base = H - 28, top = 28, n = hands.rows.length, most = Math.max(4, ...hands.rows.flatMap((r) => [r.a, r.b])), wide = 19, room = w / n;
  const mid = (/** @type {number} */ i) => room * (i + 0.5), tall = (/** @type {number} */ v) => (v / most) * (base - top);
  const name = keep ? "Behind the stumps" : "In the field", go = best && open(best.row);
  const day = best && (
    <>
      <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: T.space.md }}>
        <span role="heading" aria-level={3} style={title()}>{self ? "Your" : "His"} best match {keep ? "with the gloves" : "in the field"}</span>
        {go && <Icon name="chevron-down" style={{ transform: "rotate(-90deg)", color: T.content.tertiary }}/>}
      </span>
      <span style={{ ...T.role.body, display: "block", fontSize: "26px", lineHeight: 1.2, fontWeight: 700, letterSpacing: "-0.02em", color: first, marginTop: T.space.sm }}>{[best.a && said(best.a, 0), best.b && said(best.b, 1)].filter(Boolean).join(" and ")}</span>
      <span style={{ ...T.role.body, display: "block", lineHeight: 1.4, color: T.content.primary, marginTop: "4px" }}>{against(best.row)}, {dayMonthYear(best.row.startsAt)}</span>
    </>
  );
  const card = { ...face(), display: "block", width: "100%", boxSizing: /** @type {const} */ ("border-box"), textAlign: /** @type {const} */ ("left") };
  return (
    <>
      <section style={{ ...face(), background: `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${first} 13%, transparent), transparent 70%), ${T.surface.raised}` }} data-testid="story-hands" aria-label={name}>
        <h3 style={title()}>{name}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: T.space.xl, marginTop: T.space.sm }}>
          <span style={{ fontFamily: T.type.body, fontSize: "clamp(48px, 18vw, 70px)", lineHeight: 0.95, fontWeight: 700, letterSpacing: "-0.05em", fontVariantNumeric: "tabular-nums", color: first }}>{hands.a + hands.b || hands.kept}</span>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "4px" }}>
            {!(hands.a + hands.b) && <li data-testid="story-hands-kept" style={{ ...T.role.body, fontSize: "16px", lineHeight: 1.35, fontWeight: 600, color: T.content.primary }}>innings with the gloves, and no catch or stumping yet</li>}
            {[hands.a, hands.b].map((v, k) => v > 0 && (
              <li key={of[k][0]} data-testid={`story-hands-${k ? "b" : "a"}`} style={{ ...T.role.body, fontSize: "16px", lineHeight: 1.35, fontWeight: 600, color: T.content.primary, display: "flex", alignItems: "center", gap: T.space.sm }}>
                <span aria-hidden="true" style={{ width: "12px", height: "12px", borderRadius: "3px", background: k ? second : first, flexShrink: 0 }}/>{said(v, k)}
              </li>
            ))}
          </ul>
        </div>
        {keep && hands.kept > 0 && hands.a + hands.b > 0 && <p style={{ ...quiet(), marginTop: T.space.sm }}>in {hands.kept} innings with the gloves</p>}
        <details style={{ ...quiet(), fontSize: "14px" }}>
          <summary className="os-state" style={{ minHeight: `${T.floor.target}px`, margin: `${T.space.xs} 0 -${T.space.md}`, display: "flex", alignItems: "center", cursor: "pointer", textDecoration: "underline", textUnderlineOffset: "3px" }}>How this is worked out</summary>
          <p style={{ margin: `${T.space.sm} 0 0` }}>{keep
            ? `From the matches where the scorer named the keeper. A wicket whose catcher was not named is not in ${self ? "your" : "his"} figures.`
            : `From the matches where the scorer named the fielder. A wicket that names nobody is in nobody's figures. A run out counts for each fielder named in it, and a catch behind the stumps counts here too.`}</p>
        </details>
      </section>
      {day ? (go ? <button type="button" className="pressBtn os-state" onClick={go} data-testid="story-hands-best" style={{ ...card, cursor: "pointer" }}>{day}</button> : <section data-testid="story-hands-best" style={card}>{day}</section>) : unread}
      {n > 1 && (
        <section style={face()} data-testid="story-hands-seasons" aria-label={`${name}, season by season`}>
          <h3 style={title()}>Season by season</h3>
          <div style={{ marginTop: T.space.sm }}>
            <Drawing box={box} width={w} height={H} role="img" aria-label={hands.rows.map((r) => `${r.season}: ${[r.a && said(r.a, 0), r.b && said(r.b, 1)].filter(Boolean).join(", ")}`).join(". ")}>
              <line x1="0" x2={w} y1={base} y2={base} stroke={T.chart.rule}/>
              {hands.rows.map((r, i) => (
                <g key={r.season} data-testid="story-hands-season">
                  {/* His two things side by side, each with its own count; one he has none of is not drawn. */}
                  {[[r.a, first], [r.b, second]].filter(([v]) => v).map(([v, fill], k, both) => {
                    const x = mid(i) + (k - both.length / 2) * (wide + 7) + 3.5;
                    return <g key={k}><rect x={x} y={base - tall(Number(v))} width={wide} height={tall(Number(v))} rx="1.5" fill={String(fill)}/><Label strong x={x + wide / 2} y={base - tall(Number(v)) - 7} textAnchor="middle">{v}</Label></g>;
                  })}
                  <Label x={mid(i)} y={base + 20} textAnchor="middle">{r.season}</Label>
                </g>
              ))}
            </Drawing>
          </div>
        </section>
      )}
    </>
  );
}

/** Nothing yet in the part he has turned to: what will be here, and who puts it there. Never a nought. */
function NothingYet({ kind, self }) {
  const it = { bat: `${self ? "Your" : "His"} first innings shows here as soon as it is scored.`, field: `When the scorer names ${self ? "you" : "him"} in a catch or a run out, it shows here.`, keep: `When the scorer names ${self ? "you" : "him"} as the keeper, the catches and stumpings show here.` }[kind];
  return <section style={face()} data-testid="story-none"><p style={quiet()}>{it}</p></section>;
}

const PART = { bat: "Batting", bowl: "Bowling", field: "Fielding", keep: "Keeping" };
/** Which part of his game the drawings under it are of. */
function Half({ kind, parts, onKind }) {
  return (
    <div role="group" aria-label="What is drawn below" data-testid="story-half" style={{ display: "grid", gridTemplateColumns: `repeat(${parts.length}, minmax(0, 1fr))`, gap: parts.length > 3 ? "0" : "4px", padding: "4px", borderRadius: T.radius.pill, background: T.surface.raised, border: `1px solid ${T.line.normal}` }}>
      {parts.map((k) => (
        <button key={k} type="button" className="pressBtn os-state os-pick" aria-pressed={k === kind} data-selected={k === kind} onClick={() => onKind(k)} data-testid={`story-half-${k}`}
          style={{ minHeight: `${T.floor.target}px`, minWidth: `${T.floor.target}px`, padding: 0, borderRadius: T.radius.pill, cursor: "pointer", ...T.role.control, fontSize: parts.length > 3 ? "15px" : "16px", fontWeight: k === kind ? 600 : 500, color: k === kind ? T.content.primary : T.content.secondary,
            background: k === kind ? T.light.chosen : "transparent", border: `1px solid ${k === kind ? T.light.chosenEdge : "transparent"}` }}>{PART[k]}</button>
      ))}
    </div>
  );
}

/**
 * @param {{ bat: any[], bowl: any[], shots: any[], coming?: boolean, seasons: any[], matches: any[], unread?: import("react").ReactNode,
 *   hand: string | null, opens: "bat" | "bowl", parts: ("bat" | "bowl" | "field" | "keep")[], self: boolean,
 *   against: (r: any) => string, open: (r: any) => (() => void) | null }} p
 *   `opens`: which part is drawn first. `parts`: those he may turn to. `seasons`: his season figures, which carry his fielding and his keeping.
 *   `matches`: the same, a match a row; `unread`: what to say where that read failed. `coming`: his shots are still being read
 */
export function Story({ bat, bowl, shots, coming = false, seasons, matches, unread = null, hand, opens, parts, self, against, open }) {
  const [part, setPart] = useState(/** @type {"bat" | "bowl" | "field" | "keep" | null} */ (null)), kind = part && parts.includes(part) ? part : parts.includes(opens) ? opens : parts[0];
  const turn = <Half kind={kind} parts={parts} onKind={setPart}/>, box = { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md };
  if (kind === "field" || kind === "keep") {
    const hands = handsOf(seasons, kind);
    return <div data-testid="story" data-kind={kind} style={box}>{turn}{hands ? <Hands key={kind} kind={kind} hands={hands} best={bestHands(matches, kind)} unread={unread} self={self} against={against} open={open}/> : <NothingYet kind={kind} self={self}/>}</div>;
  }
  const rows = kind === "bat" ? bat : bowl, line = runningTotal(rows, kind), best = bestDay(rows, kind), words = WORDS(self)[kind];
  if (!line.length) return <div data-testid="story" data-kind={kind} style={box}>{turn}<NothingYet kind={kind} self={self}/></div>;
  const p = { kind, line, words, against, open };
  // One innings, or one spell, with no run or wicket in it yet has no best day and no line to draw: it is shown for what it is.
  const only = !best && line.length === 1 ? { row: line[0].row, figure: kind === "bat" ? `${line[0].row.runs}${line[0].row.out ? "" : "*"}` : figureOf(line[0].row) } : null;
  return (
    <div data-testid="story" data-kind={kind} style={box}>
      {turn}
      {line.length > 1 && line[line.length - 1].total > 0 && <Arrive><CareerLine key={kind} {...p}/></Arrive>}
      {only && <Arrive><BestDay kind={kind} best={only} words={{ ...words, best: `${self ? "Your" : "His"} ${kind === "bat" ? "batting" : "bowling"} so far` }} shots={shots} coming={false} hand={hand === "L" ? "L" : "R"} against={against} open={open}/></Arrive>}
      {best && <Arrive><BestDay kind={kind} best={best} words={words} shots={shots} coming={coming} hand={hand === "L" ? "L" : "R"} against={against} open={open}/></Arrive>}
      {line.length > 1 && <Arrive><Skyline key={kind} {...p}/></Arrive>}
    </div>
  );
}
