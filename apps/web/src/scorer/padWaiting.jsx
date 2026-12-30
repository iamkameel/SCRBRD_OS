import { useMemo, useState } from "react";
import { T, px } from "../design/tokens.js";
import { FLIP_CSS, FLIP_MS } from "../ui/flipBoard.js";
import { clockNow } from "../lib/serverClock.js";
import { saClock } from "../lib/saTime.js";
import { opensWords } from "../lib/padOpens.js";

/**
 * A scorer at the ground before the pad is open (Kameel, 30 Dec 2026): the hour on the app's flip board, how long is
 * left, who plays and where, a drawing, and what he can do meanwhile. PadOpening holds the clock and opens the pad by
 * itself; this only draws, and decides nothing. The pictures are nobody in particular (ui/pageBand.jsx).
 */
const TOSS = new URL("../assets/pictures/toss.webp", import.meta.url).href;
const FIELD = "#0f5a37", LIGHTER = "#1f7a4a";   // the band's own two greens, by night and by day

// ── The flaps: ui/flipBoard.js's tiles and its falling halves, with a figure where the logo has a letter. ──
const face = (c) => `<rect width="254" height="314" fill="#050505"/><rect x="6" y="10" width="236" height="296" rx="14" fill="url(#pw-face)" stroke="#000" stroke-width="4"/>`
  + `<rect x="10" y="14" width="228" height="288" rx="11" fill="none" stroke="#5a5a58" stroke-width="1.5" opacity=".65"/>`
  + (c ? `<text x="124" y="232" text-anchor="middle" font-family="'DM Mono',monospace" font-weight="500" font-size="216" fill="#e8e8e5">${c}</text>` : "");
const tile = (c) => `<svg viewBox="0 0 254 314" aria-hidden="true">${face(c)}</svg>`;
/** The board's insides for a time such as "20:39": each tile turns from blank through two others to its own. */
export function flapTiles(time) {
  const { turn, gap, blank } = FLIP_MS;
  const defs = `<svg class="fb-defs" width="0" height="0" aria-hidden="true"><defs><linearGradient id="pw-face" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="#1f1f1f"/><stop offset=".5" stop-color="#303030"/><stop offset=".505" stop-color="#383836"/><stop offset="1" stop-color="#2c2c2a"/></linearGradient></defs></svg>`;
  return defs + [...time].map((c, i) => {
    const seen = c === ":" ? [c] : ["", String((+c + 3) % 10), String((+c + 7) % 10), c], last = seen.length - 1, start = blank + i * gap;
    let halves = "";
    for (let k = last; k >= 0; k--) halves += `<span class="fb-t"${k < last ? ` style="animation:fb-fall ${turn}ms ${start + k * turn}ms cubic-bezier(.55,.06,.9,.5) both"` : ""}>${tile(seen[k])}</span>`;
    for (let k = 0; k <= last; k++) {
      const how = k === last ? `fb-land ${Math.round(turn * 1.9)}ms` : `fb-down ${turn}ms`;
      halves += `<span class="fb-b"${k ? ` style="animation:${how} ${Math.round(start + (k - 1) * turn + turn * 0.55)}ms ${k === last ? "linear" : "ease-out"} both"` : ""}>${tile(seen[k])}</span>`;
    }
    return `<span class="fb-1">${halves}<svg class="fb-p" viewBox="0 0 254 314" aria-hidden="true"><path d="M8 157.5H240" stroke="#0a0a0a" stroke-width="4"/></svg></span>`;
  }).join("");
}

/** "24 minutes to go", "1 hour 5 minutes to go", "1 day to go". Rounded up, so it never says nothing is left. @param {number} ms */
export function leftWords(ms) {
  const n = (/** @type {number} */ v, /** @type {string} */ w) => `${v} ${w}${v === 1 ? "" : "s"}`;
  const min = Math.max(1, Math.ceil(ms / 60e3));
  if (min < 60) return `${n(min, "minute")} to go`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${n(h, "hour")}${min % 60 ? ` ${n(min % 60, "minute")}` : ""} to go`;
  return `${n(Math.floor(h / 24), "day")} to go`;
}

const outline = () => ({
  minHeight: px(T.floor.target), width: "100%", padding: `0 ${T.space.lg}`, borderRadius: "999px", cursor: "pointer",
  fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, background: "transparent",
  color: T.content.primary, border: `1px solid ${T.line.strong}`,
});

/** One side's named team sheet, shut until asked for. A side the pad has no named sheet for says so. */
function Sheet({ name, side, testid }) {
  const [open, setOpen] = useState(false);
  const list = side?.source === "named" ? side.squad ?? [] : null;
  if (!list?.length) return <p data-testid={`${testid}-none`} style={{ ...T.role.body, margin: 0, color: T.content.secondary }}>{name}: team sheet not named yet</p>;
  return (
    <div>
      <button type="button" className="pressBtn os-state" data-testid={testid} aria-expanded={open} onClick={() => setOpen((o) => !o)} style={outline()}>
        {open ? "Hide" : "See"} the {name} team sheet
      </button>
      {open && <ol data-testid={`${testid}-list`} style={{ ...T.role.body, textAlign: "left", margin: `${T.space.sm} 0 0`, paddingLeft: "1.8em", color: T.content.primary }}>
        {list.map((p) => <li key={p.id} style={{ padding: "2px 0" }}>{p.name}</li>)}
      </ol>}
    </div>
  );
}

/**
 * @param {{ opensAt: number, homeName: string, awayName: string, venue?: string | null,
 *   sides?: any, words: import("react").ReactNode, onPractice?: (() => void) | null }} p
 *   `words`: PadOpening's live region. `sides`: the two sides as the pad read them (scorer/side.js).
 */
export function PadWaiting({ opensAt, homeName, awayName, venue = null, sides = null, words, onPractice = null }) {
  const now = clockNow(), time = saClock(opensAt);
  const whole = opensWords(opensAt, now);
  // "Opens tomorrow at 09:00" above the flaps reads "The pad opens tomorrow at".
  const above = time && whole.endsWith(time) ? `The pad ${whole.charAt(0).toLowerCase()}${whole.slice(1, -time.length).trim()}` : "The pad opens 30 minutes before the match";
  const board = useMemo(() => (time ? { __html: flapTiles(time) } : null), [time]);
  return (
    <div style={{ maxWidth: "24rem", width: "100%", margin: "0 auto", display: "grid", gap: T.space.md, textAlign: "center", justifyItems: "center" }}>
      <p aria-hidden="true" style={{ ...T.role.body, margin: 0, fontWeight: 600, color: T.content.secondary }}>{above}</p>
      {board && <>
        <style>{FLIP_CSS}</style>
        <span className="fb" key={time} aria-hidden="true" data-testid="pad-opening-flaps" data-time={time}
          style={/** @type {any} */ ({ "--fb-w": "min(100%, 280px)", aspectRatio: `${5 * 254} / 314` })} dangerouslySetInnerHTML={board}/>
      </>}
      <p data-testid="pad-opening-left" style={{ margin: 0, fontFamily: T.type.mono, fontSize: "14px", color: T.content.secondary }}>{leftWords(opensAt - now)}</p>
      {words}
      {venue && <p data-testid="pad-opening-venue" style={{ ...T.role.body, margin: "-8px 0 0", color: T.content.secondary }}>{venue}</p>}
      <div aria-hidden="true" data-testid="pad-opening-picture" style={{ position: "relative", width: "100%", height: "clamp(96px, 18vh, 150px)", borderRadius: "22px", background: FIELD, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: "50%", top: "18px", transform: "translateX(-50%)", width: "240px", height: "220px", borderRadius: "58% 42% 48% 52%/52% 46% 54% 48%", background: LIGHTER }}/>
        <img src={TOSS} alt="" width="657" height="417" decoding="async" style={{ position: "absolute", left: "50%", bottom: 0, transform: "translateX(-50%)", height: "94%", width: "auto" }}/>
      </div>
      <div style={{ width: "100%", display: "grid", gap: T.space.sm }}>
        <h2 style={{ ...T.role.label, margin: `${T.space.xs} 0 0`, color: T.content.secondary }}>While you wait</h2>
        {sides && <>
          <Sheet name={homeName} side={sides.home} testid="pad-opening-home-sheet"/>
          <Sheet name={awayName} side={sides.away} testid="pad-opening-away-sheet"/>
        </>}
        {onPractice && <button type="button" className="pressBtn os-state" data-testid="pad-opening-practice" onClick={onPractice} style={outline()}>Start a practice match</button>}
      </div>
    </div>
  );
}
