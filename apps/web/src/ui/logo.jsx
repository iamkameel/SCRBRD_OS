// The flip-board logo, wherever the name is drawn as the mark (Kameel, 28 Dec 2026): never spelled out in type.
// By URL, not an import: the screens that draw this are also loaded by the unit suite, which cannot import a picture.
const LOGO = new URL("../assets/scrbrd-logo.jpg", import.meta.url).href;

/**
 * Its own dark tiles, by night and by day. The file is 378 by 79, so 40px tall is the most it stays sharp at on a phone.
 * @param {{ height: number, alt?: string }} p  `alt`: "" where the button or link around it already says the name.
 */
export const Logo = ({ height, alt = "" }) => (
  <img src={LOGO} alt={alt} width={Math.round(height * 378 / 79)} height={height}
    style={{ display: "block", maxWidth: "100%", objectFit: "contain", borderRadius: "3px", filter: "brightness(1.15)" }}/>
);
