import { T } from "../design/tokens.js";
import { NIGHT_LIME } from "../auth/NightTop.jsx";

// The top of a page people open for the cricket: its name, one short line, its main button, and a player doing
// what the page is about (Kameel, 28 Dec 2026: less to read, more of the game). For Matches, Team and Training.
// Never on the pad, a live score, an injury, a discipline or a safeguarding screen: those are read, not looked at.
//
// The pictures are finished ones, flattened, of nobody in particular: no real pupil, no school's crest or kit.
// By URL, not an import: the screens that draw this are also loaded by the unit suite, which cannot import a picture.
// `width` is what each is drawn at; the file is three times that, for a phone's screen.
const PICTURES = {
  matches: { src: new URL("../assets/pictures/matches.webp", import.meta.url).href, w: 561, h: 442, width: 187 },
  team: { src: new URL("../assets/pictures/team.webp", import.meta.url).href, w: 640, h: 441, width: 206 },
  training: { src: new URL("../assets/pictures/training.webp", import.meta.url).href, w: 554, h: 444, width: 185 },
};

// The field, the same by night and by day, so its colours are its own and not the theme's (as NightTop's are).
// White and lime both read on either green (5:1 and more), so words that grow onto the lighter one still read.
const FIELD = "#0f5a37";
const LIGHTER = "#1f7a4a";

/**
 * @param {{ title: string, picture: keyof typeof PICTURES, line?: import("react").ReactNode,
 *   action?: import("react").ReactNode, more?: import("react").ReactNode }} p
 *   `action`: the one main button, on the field. `more`: any others, under it.
 */
export function PageBand({ title, picture, line = null, action = null, more = null }) {
  const art = PICTURES[picture];
  return (
    <div data-testid="page-band" style={{ margin: "22px 0 14px" }}>
      <div style={{ position: "relative", minHeight: "148px", borderRadius: "22px", background: FIELD, display: "flex" }}>
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, borderRadius: "22px", overflow: "hidden", pointerEvents: "none" }}>
          <div style={{ position: "absolute", right: "-46px", top: "22px", width: "250px", height: "230px",
            borderRadius: "58% 42% 48% 52%/52% 46% 54% 48%", background: LIGHTER }}/>
        </div>
        {/* Bottom right, a little over the top edge. On a narrow phone it gives way to the button beside it. */}
        <img src={art.src} alt="" width={art.w} height={art.h} decoding="async"
          style={{ position: "absolute", right: "6px", bottom: "5px", width: `min(${art.width}px, calc(100% - 172px))`, height: "auto", pointerEvents: "none" }}/>
        <div style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "space-between",
          gap: "12px", padding: "16px 16px 14px", minWidth: 0 }}>
          <div>
            <h2 style={{ fontFamily: "'Syne',sans-serif", fontSize: "27px", lineHeight: 1.05, fontWeight: 700, letterSpacing: "-0.01em", color: "#ffffff", margin: 0 }}>{title}</h2>
            {line && <p style={{ ...T.role.body, fontWeight: 600, color: NIGHT_LIME, margin: "5px 0 0" }}>{line}</p>}
          </div>
          {action}
        </div>
      </div>
      {more && <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px" }}>{more}</div>}
    </div>
  );
}
