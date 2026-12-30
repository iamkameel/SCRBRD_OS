import { T } from "../design/tokens.js";
import { NIGHT_LIME } from "../auth/NightTop.jsx";

// The top of a page people open for the cricket: its name, one short line, its main button, and a player doing
// what the page is about (Kameel, 28 Dec 2026: less to read, more of the game). For Matches, Team, Training,
// Calendar, Competitions, Officials, Skills, Analytics, a family's matches, the scorer's Today, a scorebook's import and
// the toss of a practice match (before there is a match to read); the equipment, the grounds and the groundskeeper's day,
// the drills, the results, and a newsfeed with nothing on it yet (Kameel, 29 Dec 2026).
// Never on the pad, a live score, an injury, a discipline or a safeguarding screen: those are read, not looked at.
//
// The pictures are finished ones, flattened, of nobody in particular: no real pupil, no school's crest or kit.
// By URL, not an import: the screens that draw this are also loaded by the unit suite, which cannot import a picture.
// `width` is what each is drawn at; the file is three times that, for a phone's screen. `right` and `bottom` are
// where it stands (`edge` the least `right` on a narrow phone, `narrow` the room its words and button keep); one whose legs are cut by the foot of the band stands at bottom 0.
export const PICTURES = {
  matches: { src: new URL("../assets/pictures/matches.webp", import.meta.url).href, w: 561, h: 442, width: 187 },
  team: { src: new URL("../assets/pictures/team.webp", import.meta.url).href, w: 640, h: 441, width: 206 },
  training: { src: new URL("../assets/pictures/training.webp", import.meta.url).href, w: 554, h: 444, width: 185 },
  calendar: { src: new URL("../assets/pictures/calendar.webp", import.meta.url).href, w: 317, h: 469, width: 106, right: 56, bottom: 0 },
  competitions: { src: new URL("../assets/pictures/competitions.webp", import.meta.url).href, w: 429, h: 431, width: 143, right: 26, edge: 14, bottom: 0, narrow: 196 },
  skills: { src: new URL("../assets/pictures/skills.webp", import.meta.url).href, w: 418, h: 489, width: 139, right: 14, bottom: 5 },
  officials: { src: new URL("../assets/pictures/officials.webp", import.meta.url).href, w: 336, h: 414, width: 112, right: 35, edge: 8, bottom: 0, narrow: 196 },
  analytics: { src: new URL("../assets/pictures/analytics.webp", import.meta.url).href, w: 514, h: 405, width: 171, right: 0, bottom: 0 },
  scorer: { src: new URL("../assets/pictures/scorer.webp", import.meta.url).href, w: 621, h: 416, width: 207, right: 4, bottom: 0, narrow: 150 },
  scoreboard: { src: new URL("../assets/pictures/scoreboard.webp", import.meta.url).href, w: 649, h: 430, width: 216, right: 8, bottom: 0 },
  pavilion: { src: new URL("../assets/pictures/pavilion.webp", import.meta.url).href, w: 558, h: 428, width: 186, right: 8, bottom: 3 },
  drinks: { src: new URL("../assets/pictures/drinks.webp", import.meta.url).href, w: 445, h: 404, width: 148, right: 6, bottom: 0, words: "min(190px, calc(100% - 118px))" },
  coaching: { src: new URL("../assets/pictures/coaching.webp", import.meta.url).href, w: 671, h: 415, width: 224, right: 0, bottom: 0 },
  groundstaff: { src: new URL("../assets/pictures/groundstaff.webp", import.meta.url).href, w: 538, h: 455, width: 179, right: 7, bottom: 0 },
  kitbag: { src: new URL("../assets/pictures/kitbag.webp", import.meta.url).href, w: 531, h: 419, width: 166, right: 8, bottom: 10, narrow: 176 },
  toss: { src: new URL("../assets/pictures/toss.webp", import.meta.url).href, w: 657, h: 417, width: 219, right: 4, bottom: 0, narrow: 150 },
  family: { src: new URL("../assets/pictures/family.webp", import.meta.url).href, w: 476, h: 448, width: 159, right: 8, bottom: 0, words: "min(180px, calc(100% - 132px))" },
};

// The field, the same by night and by day, so its colours are its own and not the theme's (as NightTop's are).
// White and lime both read on either green (5:1 and more), so words that grow onto the lighter one still read.
export const BAND_FIELD = "#0f5a37";
export const BAND_LIGHTER = "#1f7a4a";

/**
 * @param {{ as?: "h1" | "h2", titleTestid?: string, title: string, picture: keyof typeof PICTURES, person?: boolean, line?: import("react").ReactNode,
 *   action?: import("react").ReactNode, more?: import("react").ReactNode }} p
 *   `action`: the one main button, on the field. `more`: any others, under it.
 *   `person`: the title is somebody's name (My profile): however long, it keeps to its own side and the drawing to its.
 */
export function PageBand({ title, picture, line = null, action = null, more = null, person = false, as: Heading = "h2", titleTestid = undefined }) {
  const art = PICTURES[picture];
  const { right = 6, edge = 0, bottom = 5, narrow = 172 } = art;
  return (
    <div data-testid="page-band" style={{ margin: "22px 0 14px" }}>
      <div style={{ position: "relative", minHeight: "148px", borderRadius: "22px", background: BAND_FIELD, display: "flex" }}>
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, borderRadius: "22px", overflow: "hidden", pointerEvents: "none" }}>
          <div style={{ position: "absolute", right: "-46px", top: "22px", width: "250px", height: "230px",
            borderRadius: "58% 42% 48% 52%/52% 46% 54% 48%", background: BAND_LIGHTER }}/>
        </div>
        {/* Bottom right, a little over the top edge. On a narrow phone it gives way to the button beside it. */}
        <img src={art.src} alt="" width={art.w} height={art.h} decoding="async"
          style={{ position: "absolute", bottom: `${bottom}px`, right: `min(${right}px, max(${edge}px, calc(100% - ${narrow + art.width}px)))`,
            ...(person ? { right: `min(${right}px, 3%)` } : null), width: person ? `min(${art.width}px, 40%)` : `min(${art.width}px, calc(100% - ${narrow}px))`, height: "auto", pointerEvents: "none",
            borderBottomRightRadius: right < 22 && bottom === 0 ? "22px" : 0 }}/>
        <div style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "space-between",
          gap: "12px", padding: "16px 16px 14px", minWidth: 0, ...(person ? { boxSizing: "border-box", width: "60%" } : art.words ? { boxSizing: "border-box", maxWidth: art.words } : null) }}>
          <div>
            <Heading data-testid={titleTestid} style={{ fontFamily: "'Syne',sans-serif", fontSize: "27px", lineHeight: 1.05, fontWeight: 700, letterSpacing: "-0.01em", color: "#ffffff", margin: 0, overflowWrap: "anywhere" }}>{title}</Heading>
            {line && <p style={{ ...T.role.body, fontWeight: 600, color: NIGHT_LIME, margin: "5px 0 0" }}>{line}</p>}
          </div>
          {action}
        </div>
      </div>
      {more && <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px" }}>{more}</div>}
    </div>
  );
}
