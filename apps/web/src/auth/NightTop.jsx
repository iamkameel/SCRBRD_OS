// By URL, not an import: the screens that draw this are also loaded by the unit suite, which cannot import a picture.
const SCRBRD_LOGO = new URL("../assets/scrbrd-logo.jpg", import.meta.url).href;

// The top of the screens after "Sign up": the front page's ground at dusk, in
// CSS only (home/fx.js .film), with the logo and the screen's heading on it.
// Night in both themes, as the hero is, so its colours are its own and not the
// theme's; everything under it takes the tokens.
export const NIGHT_LIME = "#b9f227";

// One floodlight: its glow, three lamps in a row, and the mast down to the field.
const light = (/** @type {number} */ right) => [
  ...[0, 9, 18].map((dx) => `radial-gradient(circle, #fffae4 0 2.5px, rgba(255,250,228,.25) 3px, transparent 5px) right ${right + dx}px top 20px / 10px 10px no-repeat`),
  `radial-gradient(closest-side, rgba(255,250,228,.2), transparent) right ${right - 61}px top -55px / 160px 160px no-repeat`,
  `linear-gradient(rgba(255,255,255,.16), rgba(255,255,255,.16)) right ${right + 13}px top 29px / 2px calc(76% - 29px) no-repeat`,
];
const GROUND = [
  ...light(20), ...light(78),
  "radial-gradient(ellipse 34% 9% at 50% 93%, rgba(214,190,140,.22), transparent 100%)",
  "linear-gradient(180deg,#03060d 0%,#0a1a30 48%,#2a3b58 75%,#174a2c 76%,#0b2f1d 100%)",
].join(",");

/** The heading's type: the hero's. Narrow on purpose, so it breaks into two lines by itself and reads as one sentence. */
export const nightHead = { fontFamily: "'Syne',sans-serif", margin: 0, fontSize: "clamp(28px,8vw,40px)", fontWeight: 700,
  lineHeight: 1.1, letterSpacing: "-0.02em", color: "#f4f6f3", outline: "none", overflowWrap: "anywhere" };

/** `width`: the reading column under it, so the heading lines up with the cards. @param {{ width: number, children: import("react").ReactNode }} p */
export function NightTop({ width, children }) {
  return (
    <div data-night="" style={{ background: GROUND, backgroundColor: "#0a1a30", padding: "18px 16px 30px", borderBottom: `3px solid ${NIGHT_LIME}` }}>
      <div style={{ maxWidth: `${width}px`, margin: "0 auto" }}>
        <img src={SCRBRD_LOGO} alt="SCRBRD" style={{ display: "block", height: "24px", objectFit: "contain", filter: "brightness(1.15)", marginBottom: "22px" }} />
        {children}
      </div>
    </div>
  );
}
