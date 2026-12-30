import { useState } from "react";
import { T } from "../../design/tokens.js";
import { FIELD, LIGHTER, PICTURES } from "../../ui/pageBand.jsx";
import { MOUNT, PersonPicture } from "../../ui/personPicture.jsx";
import { NIGHT_LIME } from "../../auth/NightTop.jsx";
import { keptPicture } from "../../lib/personPicture.js";
import { ChoosePicture } from "./choosePicture.jsx";

/** How far the scoreboard stands up into the banner, where there is one under it. */
export const OVERLAP = 44;

/** How large a name can be written and stay whole: a short one is a headline, a long one takes two or three lines. */
const nameSize = (/** @type {string} */ name) => {
  const word = Math.max(...name.split(/[\s-]+/).map((w) => w.length));
  return name.length <= 14 && word <= 11 ? "38px" : name.length <= 26 && word <= 13 ? "29px" : "23px";
};

/**
 * THE TOP OF MY PROFILE: his name large on the green, his side and his number, a cricketer doing what he does, and his
 * own picture in its frame. The scoreboard under it stands up over its lower edge (`board`).
 *
 * @param {{ name: string, scene: string, lines: string[], facts?: string[], own: { drawing: string, ground: string }, whose: string | null,
 *   change?: boolean, board?: boolean, testid?: string }} p
 *   `own`: the picture he has until he chooses one. `whose`: his id, which his choice is kept under. `change`: it is his to change.
 */
export function ProfileBanner({ name, scene, lines, facts = [], own, whose, change = false, board = false, testid }) {
  const [picked, setPicked] = useState(/** @type {{ of: string | null, picture: any } | null} */ (null));
  const [choosing, setChoosing] = useState(false);
  const picture = (picked?.of === whose ? picked?.picture : null) ?? keptPicture(whose) ?? own;
  const art = PICTURES[scene] ?? PICTURES.matches, foot = board ? OVERLAP : 0, cut = (art.bottom ?? 5) === 0;
  const wide = Math.min(224, Math.round(art.width * 1.14));
  return (
    <header data-testid={testid} style={{ marginTop: "10px" }}>
      <div style={{ position: "relative", minHeight: `${board ? 312 : 256}px`, borderRadius: T.radius.xxl, background: FIELD, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, borderRadius: T.radius.xxl, overflow: "hidden", pointerEvents: "none" }}>
          <div style={{ position: "absolute", right: "-34%", bottom: `${foot - 190}px`, width: "126%", height: "370px", borderRadius: "58% 42% 48% 52%/52% 46% 54% 48%", background: LIGHTER }}/>
          <img src={art.src} alt="" width={art.w} height={art.h} decoding="async"
            style={{ position: "absolute", right: cut ? 0 : "10px", bottom: `${cut ? foot : foot + 10}px`, width: `min(${wide}px, 57%)`, height: "auto" }}/>
        </div>
        <div style={{ position: "relative", padding: "20px 20px 0", minWidth: 0 }}>
          <h1 style={{ fontFamily: T.type.head, fontSize: nameSize(name), lineHeight: 1.05, fontWeight: 700, letterSpacing: "-0.01em", color: "#ffffff", margin: 0, overflowWrap: "anywhere" }}>{name}</h1>
          {lines.filter(Boolean).map((l) => <p key={l} style={{ ...T.role.body, fontSize: "16px", lineHeight: 1.35, fontWeight: 600, color: NIGHT_LIME, margin: "6px 0 0" }}>{l}</p>)}
          {facts.length > 0 && <p style={{ ...T.role.body, lineHeight: 1.35, color: "#ffffff", margin: "3px 0 0", maxWidth: "62%" }}>{facts.join(" · ")}</p>}
        </div>
        <div style={{ position: "relative", padding: `16px 20px ${foot + 22}px`, width: "148px", boxSizing: "border-box" }}>
          {change ? (
            <button type="button" className="pressBtn" onClick={() => setChoosing(true)} aria-label="Change your picture" data-testid="picture-change"
              style={{ position: "relative", display: "block", padding: 0, border: 0, background: "none", borderRadius: "26px", cursor: "pointer", boxShadow: "0 10px 24px rgba(3,20,12,.38)" }}>
              <PersonPicture name={name} picture={picture}/>
              <span style={{ position: "absolute", left: "50%", bottom: "-13px", transform: "translateX(-50%)", padding: "4px 13px 5px", borderRadius: T.radius.pill, background: MOUNT, color: "#0b0f0a", boxShadow: "0 2px 8px rgba(3,20,12,.35)",
                fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.3, fontWeight: 600 }}>Change</span>
            </button>
          ) : <span style={{ display: "inline-block", borderRadius: "26px", boxShadow: "0 10px 24px rgba(3,20,12,.38)" }}><PersonPicture name={name} picture={picture}/></span>}
        </div>
      </div>
      {choosing && whose && <ChoosePicture name={name} whose={whose} now={picture} adult={!board} onClose={() => setChoosing(false)}
        onChosen={(p) => { setPicked({ of: whose, picture: p }); setChoosing(false); }}/>}
    </header>
  );
}
