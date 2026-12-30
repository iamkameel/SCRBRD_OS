/**
 * "Saved", said one way, and the turn behind it (docs/redesign/LITTLE_DETAILS.md §2, moments 1 and 4).
 *
 * A fact that changes while you watch turns over like a flap (`.os-board-flip`, 190ms); what was
 * already there when the screen drew is simply there. Under reduced motion it is simply there too.
 */
import { useCallback, useState } from "react";
import { T } from "../design/tokens.js";
import { Icon } from "./iconCore.jsx";

/**
 * Has `value` changed since it was first known? null and undefined are "not known yet", so a first
 * load is not a change; "" is known, so a line appearing where there was none is one. `on` holds
 * until the flap has turned (`done`), so a line drawn again elsewhere does not turn again.
 * @param {unknown} value
 */
export function useTurn(value) {
  const [s, set] = useState(() => ({ shown: value ?? null, on: false, n: 0 }));
  const next = nextTurn(s, value);
  if (next !== s) set(next);
  const done = useCallback(() => set((x) => ({ ...x, on: false })), []);
  return { on: next.on, n: next.n, done };
}

/** Pure (said.test.mjs). @param {{shown: unknown, on: boolean, n: number}} s @param {unknown} value */
export function nextTurn(s, value) {
  const v = value ?? null;
  if (v === s.shown) return s;
  const on = v !== null && v !== "" && s.shown !== null;
  return { shown: v, on, n: on ? s.n + 1 : s.n };
}

// Out of the flow while it says nothing: it takes no line and no grid gap, and is already there to be heard.
const QUIET = { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", margin: 0 };

/**
 * The line beside the button. Keep it mounted and give it `text` when there is something to say:
 * it turns over once, and a screen reader hears it once, politely (role="status").
 *
 * `mark`: false for no tick (injury, consent and the like take `still` as well: the line, no turn).
 * `keep`: the empty line keeps its own box, where a screen already draws it so.
 * `turn`: a useTurn() of the screen's own, where the line may be drawn in another place afterwards.
 * @param {{ text?: string | null, children?: import("react").ReactNode, testid?: string, style?: object,
 *   mark?: import("react").ReactNode | false, still?: boolean, keep?: boolean, turn?: ReturnType<typeof useTurn> }} p
 */
export function Said({ text, children, testid, style, mark, still = false, keep = false, turn }) {
  const own = useTurn(text ?? "");
  const t = turn ?? own;
  const shown = !!text;
  return (
    <p role="status" data-testid={shown || keep ? testid : undefined} style={shown || keep ? style : QUIET}>
      {shown && (
        <span key={t.n} className={t.on && !still ? "os-board-flip" : undefined} data-turn={t.n} onAnimationEnd={t.done}
          style={{ display: "inline-block", maxWidth: "100%" }}>
          {mark !== false && <><span aria-hidden="true">{mark ?? <Icon name="check" style={{ color: T.brand.accentText }}/>}</span>{" "}</>}{children ?? text}
        </span>
      )}
    </p>
  );
}
