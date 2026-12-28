import { useEffect, useState } from "react";
import { FLIP_CSS, flipTiles } from "./flipBoard.js";

const BLANK_THEN_TURNS = { __html: flipTiles() };
const AT_REST = { __html: flipTiles({ still: true }) };

// Whether the opening screen (index.html) has already turned the whole board over for this person: then the sign-in
// page does not do it again on its heels. Read once, as the app starts, while the opening screen is still there.
const opening = typeof document === "undefined" ? null : document.getElementById("opening");
let seen = !!opening?.getAnimations && opening.getAnimations({ subtree: true }).every((a) => a.playState === "finished");

/**
 * The flip board, turning over once from blank to SCRBRD. Where it may be: ui/flipBoard.js.
 * @param {{ width: string, once?: boolean }} p  `width`: any CSS length. `once`: a first time only for as long as the
 *   page is open, still after that (the sign-in screens share it, so going back and forth does not set it off again).
 */
export function FlipLogo({ width, once = false }) {
  const [turns] = useState(() => !once || !seen);
  useEffect(() => { if (once) seen = true; }, [once]);
  return (
    <>
      <style>{FLIP_CSS}</style>
      <span className="fb" role="img" aria-label="SCRBRD" data-testid="flip-logo" data-turns={turns ? "true" : "false"}
        style={/** @type {any} */ ({ "--fb-w": width })} dangerouslySetInnerHTML={turns ? BLANK_THEN_TURNS : AT_REST}/>
    </>
  );
}
