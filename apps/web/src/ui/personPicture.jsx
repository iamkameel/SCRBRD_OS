import { PICTURES } from "./pageBand.jsx";
import { CRICKETERS } from "../lib/personPicture.js";

/** The colours behind a picture, and the ink that reads on each. The picture's own, so they do not change with the theme. */
export const GROUND_COLOUR = { gold: "#f7b733", sky: "#82bbf3", cream: "#f3ead2", clay: "#c65f3f", night: "#22305e", pitch: "#1f7a4a" };
const INK_ON = { night: "#ffffff", pitch: "#ffffff" };
/** The mount round a picture: warm white, as a photograph's border is. */
export const MOUNT = "#fffdf5";

/** "RP": his first name's letter and his last's. @param {string} name */
const letters = (name) => { const w = String(name ?? "").trim().split(/\s+/).filter(Boolean); return ([...(w[0] ?? "")][0] ?? "") + (w.length > 1 ? [...w[w.length - 1]][0] : ""); };

/**
 * ONE PICTURE FRAME FOR A PERSON: a drawn cricketer today, a photograph later in the same frame, his initials where there
 * is neither. Decoration: his name is always written beside it.
 * @param {{ name: string, picture: { drawing?: string, ground?: string, photo?: string } | null, size?: number, mount?: number, fluid?: boolean }} p
 *   `mount`: the width of the border round it, 0 for none. `fluid`: as wide as its place, `size` being about what that is
 */
export function PersonPicture({ name, picture, size = 108, mount = 4, fluid = false }) {
  const art = CRICKETERS.find((c) => c.id === picture?.drawing), file = art ? PICTURES[art.from] : null;
  const ground = picture?.ground ?? "gold", round = Math.round(size * 0.24), pct = (/** @type {number} */ n) => `${((n / (art?.s ?? 1)) * 100).toFixed(2)}%`;
  return (
    <span aria-hidden="true" data-testid="person-picture" data-drawing={picture?.photo ? "photo" : art ? art.id : "initials"} data-ground={ground}
      style={{ display: "block", boxSizing: "border-box", width: fluid ? "100%" : `${size}px`, aspectRatio: "1", flexShrink: 0, padding: `${mount}px`, borderRadius: `${round}px`, background: mount ? MOUNT : "transparent" }}>
      <span style={{ position: "relative", display: "grid", placeItems: "center", width: "100%", height: "100%", overflow: "hidden", borderRadius: `${Math.max(4, round - mount)}px`, background: GROUND_COLOUR[ground] ?? GROUND_COLOUR.gold }}>
        {picture?.photo ? <img src={picture.photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }}/>
          : file && art ? <img src={file.src} alt="" width={file.w} height={file.h} decoding="async"
            style={{ position: "absolute", width: pct(file.w), height: "auto", maxWidth: "none", left: pct(art.s / 2 - art.x), top: pct(art.s / 2 - art.y) }}/>
          : <span style={{ fontFamily: "'Syne',sans-serif", fontWeight: 700, fontSize: `${Math.round(size * 0.36)}px`, lineHeight: 1, color: INK_ON[ground] ?? "#0b0f0a" }}>{letters(name).toUpperCase()}</span>}
      </span>
    </span>
  );
}
