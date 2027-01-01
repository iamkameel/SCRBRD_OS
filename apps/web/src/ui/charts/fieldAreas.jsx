import { useId, useState } from "react";
import { batHandOf } from "@scrbrd/scoring";
import { T } from "../../design/tokens.js";
import { FEW, areaWords, areasFromSectors, areasOf, emptyWords, meetWords, meetsOf, runsWords, unplacedWords } from "../../lib/playingAreas.js";
import { MIRROR_NOTE, fieldSentence } from "../../scorer/fieldLabels.jsx";
import { frameOf } from "../../scorer/field.js";
import { ChartFrame, Drawing, Label, litColor, useWidth } from "./kit.jsx";

/**
 * WHERE THE BALL WENT, AND HOW THE BAT MET IT, in the chart kit's look (docs/design/PLAYING_AREAS.md).
 * One drawing for the boy, his family, his coach and his side: each area of the field filled outwards by how many balls
 * went there, scored ones solid and the ones for no run hatched, so the two are told apart without colour. Under it every
 * area in words, each a button that lights its place on the field. What is counted is lib/playingAreas.js's; nothing here
 * decides who may see what.
 *
 * @typedef {"you" | "he" | "they"} Who
 */

const quiet = () => ({ ...T.role.body, fontSize: "13px", lineHeight: 1.45, color: T.content.secondary, margin: `${T.space.sm} 0 0` });
const count = (/** @type {number} */ n, /** @type {string} */ one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One patch of the field: an arc from `a` to `b` degrees (0 straight up, clockwise), between two distances. */
function patch(cx, cy, a, b, r1, r2) {
  const at = (/** @type {number} */ d, /** @type {number} */ r) => `${(cx + r * Math.sin((d * Math.PI) / 180)).toFixed(1)} ${(cy - r * Math.cos((d * Math.PI) / 180)).toFixed(1)}`;
  const back = r1 > 0 ? `L${at(b, r1)} A${r1} ${r1} 0 0 0 ${at(a, r1)}` : `L${cx} ${cy}`;
  return `M${at(a, r2)} A${r2} ${r2} 0 0 1 ${at(b, r2)} ${back} Z`;
}

/** What an area is painted with: deeper towards the rope, its edge, and the line round a hatched one. @param {"bat" | "bowl"} kind */
const paintOf = (kind) => { const c = T.chart, b = litColor(kind); return kind === "bat" ? { a: c.areaA, b: c.areaB, edge: c.areaEdge, line: c.areaLine } : { a: b, b, edge: T.surface.raised, line: b }; };

/** What the solid and the hatched mean, in words. @param {{ id: string, paint: ReturnType<typeof paintOf> }} p */
const Key = ({ id, paint }) => (
  <p style={{ ...quiet(), display: "flex", flexWrap: "wrap", gap: `${T.space.xs} ${T.space.lg}` }}>
    {[["Scored", paint.b], ["No run", `url(#${id}h)`]].map(([word, fill]) => (
      <span key={word} style={{ display: "inline-flex", alignItems: "center", gap: T.space.sm }}>
        <svg width="18" height="14" aria-hidden="true"><rect x="1" y="1" width="16" height="12" rx="3" fill={fill} stroke={paint.line} strokeWidth="1.2"/></svg>{word}
      </span>
    ))}
  </p>
);

/**
 * The field itself. An area's patch covers as much of the ground as its share of the balls: twice the balls, twice the
 * patch. The scale is every ball's in both views, so the switch only adds the balls for no run.
 * @param {{ areas: any[], every: boolean, hand: string, mixed: boolean, lit: string | null, onLight: (k: string) => void, id: string, paint: ReturnType<typeof paintOf>, said: string }} p
 */
function Field({ areas, every, hand, mixed, lit, onLight, id, paint, said }) {
  const [box, width] = useWidth(300);
  // A name needs 70px beside the field. Where there is not that (a page at twice its size), the field is drawn without
  // them: every area is named, with its figures, in the list below.
  const w = Math.min(width, 440), named = w >= 260, R = named ? Math.min(w / 2 - 70, 140) : Math.max(20, w / 2 - 3), cx = w / 2, cy = R + (named ? 40 : 3), h = cy + R + (named ? 44 : 24);
  const per = (/** @type {any} */ a, /** @type {number} */ n) => n / (a.to - a.from);
  const most = Math.max(...areas.map((a) => per(a, a.balls)), 1e-9);
  const reach = (/** @type {any} */ a, /** @type {number} */ n) => (n ? Math.max(6, (R - 3) * Math.sqrt(per(a, n) / most)) : 0);
  return (
    <div style={{ display: "grid", justifyItems: "center" }}>
      <Drawing box={box} width={w} height={h} role="img" data-testid="areas-field" data-hand={hand} data-view={every ? "every" : "scoring"} aria-label={`${said} ${fieldSentence(hand, mixed)} Each area is listed below.`}>
        <defs><radialGradient id={`${id}g`} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={R}><stop offset="0" stopColor={paint.a}/><stop offset="1" stopColor={paint.b}/></radialGradient></defs>
        <circle cx={cx} cy={cy} r={R} fill={T.field.ground} stroke={T.field.rule} strokeWidth="1"/>
        {areas.map((a) => {
          const [from, to] = hand === "L" ? [-a.to, -a.from] : [a.from, a.to];
          const n = every ? a.balls : a.scored, inner = reach(a, a.scored), outer = reach(a, n), on = lit === a.key;
          const mid = ((from + to) / 2) * (Math.PI / 180), x = cx + (R + 9) * Math.sin(mid), y = cy - (R + 9) * Math.cos(mid);
          const end = Math.sin(mid) > 0.2 ? "start" : Math.sin(mid) < -0.2 ? "end" : "middle", up = Math.cos(mid) > 0.5 ? -17 : Math.cos(mid) < -0.9 ? 11 : -3;
          return (
            <g key={a.key} data-area={a.key} data-scored={a.scored} data-none={every ? a.none : undefined} data-lit={on || undefined} onClick={n ? () => onLight(a.key) : undefined} style={n ? { cursor: "pointer" } : undefined}>
              <path d={patch(cx, cy, from, to, 0, R)} fill={on ? T.light.chosen : "transparent"} stroke={T.field.hairline} strokeWidth="1"/>
              {inner > 0 && <path d={patch(cx, cy, from, to, 0, inner)} fill={`url(#${id}g)`} stroke={paint.edge} strokeWidth="1.2"/>}
              {every && a.none > 0 && <path data-part="none" d={patch(cx, cy, from, to, inner, outer)} fill={`url(#${id}h)`} stroke={paint.line} strokeWidth="1.2"/>}
              {on && <path d={patch(cx, cy, from, to, 0, R)} fill="none" stroke={T.brand.accentText} strokeWidth="3" strokeLinejoin="round"/>}
              {named && n > 0 && <>
                <Label x={x} y={y + up} textAnchor={end}>{a.label}</Label>
                <text x={x} y={y + up + 15} textAnchor={end} fontSize="14" fontFamily={T.type.body} fontWeight="700" fill={T.content.primary}>{n}</text>
              </>}
            </g>
          );
        })}
        <rect x={cx - 3.5} y={cy - 11} width="7" height="22" rx="2" fill={T.field.pitch} stroke={T.field.mark} strokeWidth="0.7"/>
        {[["Off side", 0, "start"], ["Leg side", w, "end"]].map(([word, x, anchor]) => {
          const swap = hand === "L";
          return <Label key={word} x={swap ? w - Number(x) : x} y={h - 4} textAnchor={swap ? (anchor === "start" ? "end" : "start") : anchor}>{word}</Label>;
        })}
      </Drawing>
    </div>
  );
}

/**
 * The card: the switch, the figure, the field, and every area in words.
 * @param {{ t: ReturnType<typeof areasOf>, title: string, who: Who, hand?: string, mixed?: boolean, notes?: (every: boolean) => (string | null)[], dots?: boolean, kind?: "bat" | "bowl", testid?: string }} p
 *   `dots` false: a chart of scoring shots only, and no switch
 */
export function FieldAreas({ t, title, who, hand = "R", mixed = false, notes = () => [], dots = true, kind = "bat", testid = "field-areas" }) {
  const [want, setEvery] = useState(false), [lit, setLit] = useState(/** @type {string | null} */ (null));
  const id = `fa${useId().replace(/[^a-zA-Z0-9]/g, "")}`, every = dots && want, paint = paintOf(kind);
  const n = every ? t.hit : t.scored, placed = every ? t.placed : t.scored - t.unplaced.scored;
  const shown = t.areas.filter((a) => (every ? a.balls : a.scored) > 0);
  const light = (/** @type {string} */ k) => setLit(lit === k ? null : k);
  const all = [unplacedWords(t, every), placed > 0 ? emptyWords(t.areas, every) : null, mixed ? MIRROR_NOTE : null, ...notes(every)].filter(Boolean);
  const pick = (/** @type {boolean} */ on, /** @type {string} */ word) => (
    <button type="button" aria-pressed={every === on} data-testid={on ? "areas-every" : "areas-scoring"} onClick={() => setEvery(on)} className="pressBtn os-state os-pick"
      style={{ ...T.role.control, fontSize: "14px", minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer", background: every === on ? T.light.chosen : "transparent",
        border: `1px solid ${every === on ? T.light.chosenEdge : T.line.normal}`, color: every === on ? T.content.primary : T.content.secondary }}>{word}</button>
  );
  return (
    <ChartFrame data-testid={testid} title={title} figure={n} unit={every ? (n === 1 ? "ball hit" : "balls hit") : n === 1 ? "scoring shot" : "scoring shots"}
      say={t.runs == null ? null : every ? `${t.scored} scored ${count(t.runs, "run")}. ${t.none} went for no run.` : `${count(t.runs, "run")} off ${n === 1 ? "it" : "them"}.`}
      controls={dots ? <div role="group" aria-label="Which balls" style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>{pick(false, "Scoring shots")}{pick(true, `Every ball ${who} hit`)}</div> : null}>
      <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}><defs>
        <pattern id={`${id}h`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill={T.surface.raised}/><rect width="2" height="6" fill={paint.b}/></pattern>
      </defs></svg>
      {placed >= FEW && <Field areas={t.areas} every={every} hand={hand} mixed={mixed} lit={lit} onLight={light} id={id} paint={paint} said={`${title}: ${count(placed, every ? "ball" : "scoring shot")} on the field.`}/>}
      {placed >= FEW && every && t.none > 0 && <Key id={id} paint={paint}/>}
      {placed > 0 && placed < FEW && <p data-testid="areas-few" style={{ ...quiet(), margin: 0 }}>{placed === 1 ? "One ball is no pattern, so it is" : `${placed} balls are no pattern, so they are`} listed, not drawn.</p>}
      {shown.length > 0 && (
        <ul data-testid="areas-list" style={{ listStyle: "none", margin: `${T.space.md} 0 0`, padding: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 136px), 1fr))", gap: `0 ${T.space.md}` }}>
          {shown.map((a) => {
            const words = areaWords(a, every).split(", "), on = lit === a.key && placed >= FEW;
            const inside = <><span style={{ display: "block", fontSize: "15px", fontWeight: 600, color: T.content.primary }}>{a.label}</span>
              <span style={{ display: "block", fontSize: "13px", color: T.content.secondary, fontVariantNumeric: "tabular-nums" }}>{words.slice(0, 2).join(", ")}{words[2] && a.none > 0 ? <><br/>{words[2]}</> : null}</span></>;
            const box = { fontFamily: T.type.body, lineHeight: 1.4, textAlign: /** @type {const} */ ("left"), padding: `${T.space.sm} ${T.space.sm}`, width: "100%", minHeight: `${T.floor.target}px`, boxSizing: /** @type {const} */ ("border-box"), borderRadius: T.radius.sm };
            return (
              <li key={a.key} data-area={a.key} data-balls={every ? a.balls : a.scored} data-runs={a.runs ?? undefined} data-none={every ? a.none : undefined} style={{ borderTop: `1px solid ${T.chart.rule}` }}>
                {placed >= FEW ? <button type="button" aria-pressed={on} onClick={() => light(a.key)} className="pressBtn os-state" style={{ ...box, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-start", cursor: "pointer", border: 0, background: on ? T.light.chosen : "transparent" }}>{inside}</button>
                  : <div style={box}>{inside}</div>}
              </li>
            );
          })}
        </ul>
      )}
      {all.map((line) => <p key={line} data-testid="areas-note" style={quiet()}>{line}</p>)}
    </ChartFrame>
  );
}

/**
 * One boy across every innings he has batted: his wheel's own rows, which hold only balls with a place.
 * @param {{ rows: any[], hand?: string | null, self?: boolean, career?: { runs?: number, ballsFaced?: number } | null }} p
 */
export function CareerAreas({ rows, hand = "R", self = false, career = null }) {
  const own = hand === "L" ? "L" : "R", t = areasOf(rows, { handOf: () => own });
  if (!t.hit) return null;
  const faced = career?.ballsFaced ?? null;
  return (
    <FieldAreas t={t} who={self ? "you" : "he"} hand={own} title={self ? "Where you hit it" : "Where he hits it"} testid="career-areas"
      notes={(every) => [
        handNote(self ? "you" : "he", !hand),
        runsWords(t.runs, career?.runs, self),
        every ? `${faced && faced > t.hit ? `Of the ${faced} balls ${self ? "you have" : "he has"} faced, ${t.hit} ${t.hit === 1 ? "is" : "are"} here: one` : "A ball"} ${self ? "you" : "he"} missed or left, or that nobody gave a place, is not.` : null,
      ]}/>
  );
}

/**
 * One innings from its log: a batter's, or the whole side's. Everything that was recorded of it is known.
 * @param {{ balls: any[], handOf: (b: any) => string, who: Who, title: string, unsaid?: boolean, testid?: string }} p
 *   `unsaid`: nobody has recorded which hand one of them bats
 */
export function InningsAreas({ balls, handOf, who, title, unsaid = false, testid = "innings-areas" }) {
  const t = areasOf(balls, { handOf });
  if (!t.hit) return null;
  const frame = frameOf(balls.filter((b) => b.theta != null || b.seg != null).map(handOf));
  return <FieldAreas t={t} who={who} hand={frame.hand} mixed={frame.mixed} title={title} testid={testid}
    notes={() => [handNote(who, unsaid), t.noBallRuns ? `${count(t.noBallRuns, "run")} off no-balls ${t.noBallRuns === 1 ? "is" : "are"} not counted here.` : null]}/>;
}

/** Which hand a batter was written down with: "?" where nobody has said, and the drawings take him as right-handed. */
const handSaid = (/** @type {any} */ inn, /** @type {any} */ id) => {
  const p = [...(inn?.squad ?? []), ...(inn?.bowlingSquad ?? [])].find((x) => (x?.id ?? x) === id);
  return p?.batHand ?? p?.batting_style ?? p?.battingStyle ? batHandOf(inn, id) : "?";
};
/** Which way round everybody who batted in an innings stands, "?" among them where nobody has said. @param {any} inn  as folded */
export const handsBatted = (inn) => [...new Set((inn?.ballLog ?? []).map((/** @type {any} */ b) => handSaid(inn, b.strikerId)))];
/** @param {Who} who @param {boolean} [unsaid] */
const handNote = (who, unsaid) => !unsaid ? null : who === "they" ? "A batter whose hand nobody has recorded is taken as right-handed." : `Nobody has recorded which hand ${who === "you" ? "you bat" : "he bats"}, so this is drawn right-handed.`;

/**
 * The server's chart of a side once the match is over: scoring shots by area, and nothing of a ball for no run. Null where
 * both hands batted, and the caller draws its sectors with no names.
 * @param {{ sectors: { sector: number, shots: number }[], hands: string[], title: string, testid?: string }} p
 */
export function sideOver({ sectors, hands, title, testid = "mc-team-wheel" }) {
  const t = areasFromSectors(sectors, hands);
  return t && t.hit ? <FieldAreas t={/** @type {any} */ (t)} who="they" hand={t.hand} title={title} dots={false} notes={() => [handNote("they", hands.includes("?"))]} testid={testid}/> : null;
}

/** One ball, by how the bat met it: a shape each, so none of them rests on its colour. Never red: a miss is not a fault. */
function Mark({ how }) {
  const c = litColor("bat"), ink = T.content.secondary;
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" data-mark={how} style={{ display: "block", flexShrink: 0 }}>
      {how === "middled" ? <circle cx="8" cy="8" r="6.5" fill={c}/>
        : how === "edged" ? <><circle cx="8" cy="8" r="6" fill="none" stroke={c} strokeWidth="1.6"/><path d="M8 2a6 6 0 0 1 0 12Z" fill={c}/></>
          : how === "missed" ? <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke={ink} strokeWidth="2" strokeLinecap="round" fill="none"/>
            : <rect x="2.5" y="2.5" width="11" height="11" rx="2" fill="none" stroke={ink} strokeWidth="1.8"/>}
    </svg>
  );
}
const WAYS = /** @type {const} */ ([["middled", "Middled"], ["edged", "Edged"], ["missed", "Missed"], ["body", "Off the pads or body"]]);

/** More of one shot than this is a bar: a season of marks is a wall of them. */
const MARKS = 24;
const STRIPES = /** @type {Record<string, (c: string, ink: string) => any>} */ ({
  middled: (c) => ({ background: c }),
  edged: (c) => ({ background: `repeating-linear-gradient(135deg, ${c} 0 2px, transparent 2px 6px)`, boxShadow: `inset 0 0 0 1.2px ${c}` }),
  missed: (_, ink) => ({ boxShadow: `inset 0 0 0 1.6px ${ink}` }),
  body: (_, ink) => ({ background: `repeating-linear-gradient(90deg, ${ink} 0 2px, transparent 2px 5px)`, boxShadow: `inset 0 0 0 1.2px ${ink}` }),
});
/** One way the bat met it, as a length of a bar: told apart by its fill, not its colour. @param {{ how: string, width: string }} p */
const Length = ({ how, width }) => <span aria-hidden="true" data-length={how} style={{ display: "block", flexShrink: 0, boxSizing: "border-box", width, minWidth: "4px", height: "14px", borderRadius: "3px", ...STRIPES[how](litColor("bat"), T.content.secondary) }}/>;

/**
 * How he meets each shot: one mark a ball, and the count in words. An innings is a handful of balls of each, so they are
 * shown one by one; across his innings, where they are many, as a bar as long as the shot was played. Never a percentage.
 * Nothing at all where no scorer recorded it.
 * @param {{ balls: any[], self?: boolean, across?: boolean }} p  one batter's, from a match's log, or counted `across` his innings
 */
export function MeetsShots({ balls, self = false, across = false }) {
  const m = meetsOf(balls), he = self ? "you" : "he", most = m.rows[0]?.n ?? 0, bars = most > MARKS;
  if (!m.rows.length) return null;
  const used = WAYS.filter(([k]) => m.rows.some((r) => r[k] > 0));
  return (
    <ChartFrame data-testid="meets-shots" title={`How ${he} ${!across ? "met" : self ? "meet" : "meets"} each shot`}>
      <p style={{ ...quiet(), margin: 0, display: "flex", flexWrap: "wrap", gap: `${T.space.xs} ${T.space.lg}` }}>
        {used.map(([k, word]) => <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: T.space.sm }}>{bars ? <Length how={k} width="18px"/> : <Mark how={k}/>}{word}</span>)}
      </p>
      <ul style={{ listStyle: "none", margin: `${T.space.sm} 0 0`, padding: 0 }}>
        {m.rows.map((r) => (
          <li key={r.shot} data-testid="meets-row" data-shot={r.shot} data-n={r.n} style={{ borderTop: `1px solid ${T.chart.rule}`, padding: `${T.space.sm} 0`, display: "grid", gap: "6px", fontFamily: T.type.body }}>
            <span style={{ fontSize: "15px", fontWeight: 600, lineHeight: 1.3, color: T.content.primary }}>{r.label}</span>
            {bars ? <span style={{ display: "flex", gap: "2px" }}>{WAYS.filter(([k]) => r[k] > 0).map(([k]) => <Length key={k} how={k} width={`${(r[k] / most) * 92}%`}/>)}</span>
              : <span style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>{WAYS.flatMap(([k]) => Array.from({ length: r[k] }, (_, i) => <Mark key={`${k}${i}`} how={k}/>))}</span>}
            <span style={{ fontSize: "13px", lineHeight: 1.4, color: T.content.secondary, fontVariantNumeric: "tabular-nums" }}>{meetWords(r)}</span>
          </li>
        ))}
      </ul>
      {m.unsaid > 0 && <p data-testid="meets-unsaid" style={quiet()}>{count(m.unsaid, "other ball")} {he} faced {m.unsaid === 1 ? "has" : "have"} no shot, or not how the bat met it, recorded.</p>}
    </ChartFrame>
  );
}
