/**
 * A FIGURE ON FLAPS: the scoreboard's own tiles, as the logo is (ui/flipBoard.js), with figures cut in the same shape as
 * its letters. They stand blank until the figure is known, turn over to it once, and are then still: under "reduce
 * motion", and wherever `turn` is false, they are simply there. They stand in the middle of what holds them, however many
 * there are, so the middle never moves while they turn (Kameel, 30 Dec 2026). A screen reader hears the figure and none of the turning.
 */
import { useId } from "react";
import { FLIP_CSS, FLIP_MS } from "./flipBoard.js";

/** Each on the letters' own grid, 254 by 314, strokes 44 wide with the corners cut. */
const CUT = {
  0: "M88 56H160L188 86V228L160 256H88L58 228V86ZM102 102V212H144V102Z",
  1: "M102 56H148V212H180V256H72V212H104V106H74V78Z",
  2: "M88 56H160L188 86V150L160 178H102V212H188V256H58V162L88 134H144V100H102V118H58V86Z",
  3: "M88 56H160L188 86V142L174 156L188 170V228L160 256H88L58 228V198H102V212H144V178H94V134H144V100H102V114H58V86Z",
  4: "M58 56H102V146H144V56H188V256H144V190H58Z",
  5: "M58 56H186V100H102V130H160L188 158V228L160 256H88L58 228V198H102V212H144V174H58Z",
  6: "M88 56H160L188 86V114H144V100H102V134H160L188 162V228L160 256H88L58 228V86ZM102 178V212H144V178Z",
  7: "M58 56H188V108L138 256H90L140 100H58Z",
  8: "M88 56H160L188 86V142L174 156L188 170V228L160 256H88L58 228V170L72 156L58 142V86ZM102 98V134H144V98ZM102 178V214H144V178Z",
  9: "M88 56H160L188 86V228L160 256H88L58 228V198H102V212H144V178H86L58 150V86ZM102 100V134H144V100Z",
  ":": "M102 98H146V142H102ZM102 172H146V216H102Z",
};

function Leaf({ id, c, ink }) {
  return <svg aria-hidden="true" viewBox="0 0 254 314"><use href={`#${id}-0`}/>{CUT[c] && <path fill={ink} fillRule="evenodd" d={CUT[c]}/>}</svg>;
}

/**
 * @param {{ value: number | string | null, ink: string, turn?: boolean, tile?: number, blanks?: number }} p
 *   `value`: a figure, or a time such as "09:00", whose colon does not turn. `ink`: the colour of the figures. `tile`: the widest a tile may be, in pixels. `blanks`: how many stand blank while it is not known.
 */
export function FlipFigures({ value, ink, turn = true, tile = 80, blanks = 3 }) {
  const id = `ff${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const figures = value == null ? Array.from({ length: blanks }, () => "") : [...String(value)];
  const { turn: ms, gap } = FLIP_MS, n = figures.length;
  return (
    <span aria-hidden="true" data-testid="flip-figures" data-turn={turn && value != null ? "true" : "false"} style={{ display: "block", maxWidth: `${n * tile}px`, margin: "0 auto" }}>
      <style>{FLIP_CSS}</style>
      <svg width="0" height="0" style={{ position: "absolute" }}><defs>
        <linearGradient id={`${id}-face`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1f1f1f"/><stop offset=".5" stopColor="#303030"/><stop offset=".505" stopColor="#383836"/><stop offset="1" stopColor="#2c2c2a"/></linearGradient>
        <linearGradient id={`${id}-pin`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8b8b8b"/><stop offset=".25" stopColor="#4c4c4c"/><stop offset="1" stopColor="#161616"/></linearGradient>
        <symbol id={`${id}-0`} viewBox="0 0 254 314"><path fill="#050505" d="M0 0H254V314H0Z"/><rect x="6" y="10" width="236" height="296" rx="14" fill={`url(#${id}-face)`} stroke="#000" strokeWidth="4"/><rect x="10" y="14" width="228" height="288" rx="11" fill="none" stroke="#5a5a58" strokeWidth="1.5" opacity=".65"/></symbol>
      </defs></svg>
      <span className="fb" key={value == null ? "blank" : "on"} style={{ "--fb-w": "100%", width: "100%", aspectRatio: `${n * 254}/314`, borderRadius: "8px" }}>
        {figures.map((c, i) => {
          const seen = turn && c !== "" && c !== ":" ? ["", String((Number(c) + 7) % 10), String((Number(c) + 4) % 10), c] : [c], last = seen.length - 1, start = 120 + i * gap;
          return (
            <span key={i} className="fb-1" style={{ perspective: "110px" }}>
              {/* As the logo's: the tops lie one on another and fall in turn; the bottoms come down over the one before, and the last lands. */}
              {seen.map((_, j) => last - j).map((k) => (
                <span key={`t${k}`} className="fb-t" style={k < last ? { animation: `fb-fall ${ms}ms ${start + k * ms}ms cubic-bezier(.55,.06,.9,.5) both` } : undefined}><Leaf id={id} c={seen[k]} ink={ink}/></span>
              ))}
              {seen.map((s, k) => (
                <span key={`b${k}`} className="fb-b" style={k ? { animation: `${k === last ? `fb-land ${Math.round(ms * 1.9)}ms` : `fb-down ${ms}ms`} ${Math.round(start + (k - 1) * ms + ms * 0.55)}ms ${k === last ? "linear" : "ease-out"} both` } : undefined}><Leaf id={id} c={s} ink={ink}/></span>
              ))}
              <svg className="fb-p" viewBox="0 0 254 314"><path d="M8 157.5H240" stroke="#0a0a0a" strokeWidth="4"/><g fill={`url(#${id}-pin)`} stroke="#000" strokeWidth="3"><path d="M9 126H35V194H9ZM213 126H239V194H213Z"/></g></svg>
            </span>
          );
        })}
      </span>
    </span>
  );
}
