import { FLIP_CSS, flipTiles } from "./flipBoard.js";

const AT_REST = { __html: flipTiles({ still: true }) };

/**
 * The flip-board logo, wherever the name is drawn as the mark (Kameel, 28 Dec 2026): never spelled out in type. Drawn,
 * not a picture file, so it is there with the first paint on the slowest signal, and sharp at any size. Its own dark
 * tiles, by night and by day.
 * @param {{ height: number, alt?: string }} p  `alt`: "" where the button or link around it already says the name.
 */
export const Logo = ({ height, alt = "" }) => (
  <>
    <style>{FLIP_CSS}</style>
    <span className="fb" data-testid="logo" {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": "true" })}
      style={/** @type {any} */ ({ "--fb-w": `${Math.round(height * 1524 / 314)}px`, maxWidth: "100%", flexShrink: 0 })} dangerouslySetInnerHTML={AT_REST}/>
  </>
);
