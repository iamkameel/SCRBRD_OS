import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { teamLabel } from "@scrbrd/policy/teams";
import { D } from "../design/tokens.js";
import { posterDay, posterUrl } from "../lib/invites.js";
import { Logo } from "../ui/logo.jsx";
import { QrCode } from "../ui/qrCode.jsx";
import { Btn } from "../ui/primitives.jsx";
import { useBackCloses } from "../lib/steps.js";

// ══════════════════════════════════════════════════════
//  THE BOYS' POSTER, ONE FOR EACH SIDE
//
//  A link of its own, for one day (db/252), held up for the boys: an A4 page to
//  print, and the same thing filling a hall's screen. It has the school's name, the side, the
//  day, one sentence, the code and three steps. No child's name, no list, and nothing
//  that says who has or has not. The code grants nothing: a boy who scans it
//  says who he is, and the school and his parent decide.
//
//  Paper is white and its ink is its own in either theme, so the colours here
//  are fixed and not tokens. The hall's screen is the front page's night.
// ══════════════════════════════════════════════════════
const NIGHT = "#0a1a30", FIELD = "#0f5a37", LIME = "#b9f227", INK = "#0b1220";
const HEAD = "'Syne',sans-serif", BODY = "'DM Sans',sans-serif";
const PLAYER = new URL("../assets/pictures/training.webp", import.meta.url).href;

/** What it says. @param {boolean} parentStarts  a parent starts it at this school (db/249) */
export const posterWords = (parentStarts) => (parentStarts
  ? { head: "Scan, then show your", lime: "parent", steps: ["Scan with your camera", "Show the code to a parent", "They do the rest"] }
  : { head: "Scan to get your own", lime: "sign-in", steps: ["Scan with your camera", "Sign in, say who you are", "Show a parent the next code"] });

// Every size is a share of the page's own width (cqw), so the preview on a phone, the paper and the screen are one drawing.
const CSS = `
.bp-page{container-type:inline-size;background:#fff;color:${INK};width:100%;overflow:hidden;display:flex;flex-direction:column;box-sizing:border-box}
.bp-a4{aspect-ratio:210/297}
.bp-top{position:relative;background:${NIGHT};background-image:linear-gradient(180deg,#03060d,#0a1a30 72%,#174a2c 72.2%,#0b2f1d);color:#f4f6f3;padding:4.5cqw 6cqw 4.5cqw;border-bottom:1cqw solid ${LIME};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bp-logo .fb{--fb-w:24cqw!important}
.bp-school{font:700 4.6cqw/1.15 ${HEAD};margin:3.6cqw 0 0;max-width:80cqw;overflow-wrap:anywhere;text-wrap:balance}
.bp-side{font:700 4.2cqw/1.2 ${HEAD};color:${LIME};margin:.8cqw 0 0}
.bp-day{font:700 4.3cqw/1.25 ${BODY};margin:.8cqw 0 0;max-width:58cqw;text-wrap:balance}
.bp-head{font:800 6.4cqw/1.06 ${HEAD};letter-spacing:-.02em;margin:2.4cqw 0 0;max-width:62cqw}
.bp-head b{font-weight:800;white-space:nowrap;color:${LIME}}
.bp-man{position:absolute;right:3cqw;bottom:0;width:29cqw;height:auto}
.bp-mid{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:2cqw;padding:2.5cqw 6cqw 4cqw;min-height:0}
.bp-qr{flex:1 1 0;min-height:0;width:100%;display:grid;place-items:center}
.bp-qr svg{width:100%!important;height:100%!important;max-height:64cqw}
.bp-steps{list-style:none;margin:0;padding:0;display:grid;gap:1.8cqw;max-width:88cqw}
.bp-steps li{display:flex;align-items:center;gap:3cqw;font:600 4.2cqw/1.25 ${BODY}}
.bp-steps i{flex:none;width:7cqw;height:7cqw;border-radius:50%;display:grid;place-items:center;font:700 4.2cqw/1 ${BODY};background:${LIME};color:${INK};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bp-foot{font:500 4.2cqw/1.3 ${BODY};margin:0;text-align:center}
.bp-hall{position:fixed;inset:0;z-index:420;background:${NIGHT};background-image:linear-gradient(180deg,#03060d,#0a1a30 89%,${FIELD} 89.2%,#0b2f1d);color:#f4f6f3;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4vw;align-items:center;padding:5vh 5vw;box-sizing:border-box;overflow:auto;outline:none}
.bp-hall .bp-logo .fb{--fb-w:clamp(110px,13vw,280px)!important}
.bp-hall .bp-school{font-size:clamp(18px,2.6vw,56px);margin-top:4vh;max-width:none}
.bp-hall .bp-side{font-size:clamp(16px,1.9vw,40px);margin-top:.4vh}
.bp-hall .bp-day{font-size:clamp(16px,1.7vw,36px);margin-top:.6vh;max-width:none}
.bp-hall .bp-head{font-size:clamp(32px,5vw,104px);margin-top:2vh;max-width:none}
.bp-hall .bp-steps{max-width:none;margin-top:4vh;gap:1.6vh}
.bp-hall .bp-steps li{font-size:clamp(16px,1.9vw,40px);gap:1.4vw}
.bp-hall .bp-steps i{width:2.2em;height:2.2em;font-size:clamp(14px,1.5vw,32px)}
.bp-card{background:#fff;border-radius:2vmin;padding:1.4vmin;width:min(42vw,74vh)}
@media (orientation:portrait){.bp-hall{grid-template-columns:minmax(0,1fr);align-content:center;gap:3vh}.bp-card{width:min(100%,52vh);justify-self:center;box-sizing:border-box}}
@media print{@page{size:A4 portrait;margin:0}
 html,body{background:#fff!important}
 body:has(.bp-sheet)>*:not(.bp-sheet){display:none!important}
 .bp-sheet{position:static!important;overflow:visible!important;padding:0!important;background:#fff!important;display:block!important}
 .bp-sheet .bp-page{width:210mm!important;height:296mm!important;aspect-ratio:auto;box-shadow:none!important;border-radius:0!important;max-width:none!important;margin:0!important}}
`;

/** @param {{ words: ReturnType<typeof posterWords> }} p */
const Steps = ({ words }) => <ol className="bp-steps">{words.steps.map((s, i) => <li key={s}><i aria-hidden="true">{i + 1}</i><span>{s}</span></li>)}</ol>;

/**
 * The poster's own screen: what it looks like, Print, and Show on a screen.
 * @param {{ schoolName: string, team: string, url: string, worksOn: string, parentStarts?: boolean, onClose: () => void }} p
 */
export function InvitePoster({ schoolName, team, url, worksOn, parentStarts = false, onClose }) {
  const [hall, setHall] = useState(false);
  useBackCloses(hall ? 2 : 1, () => (hall ? setHall(false) : onClose()));
  const sheet = useRef(/** @type {HTMLDivElement | null} */ (null)), wall = useRef(/** @type {HTMLDivElement | null} */ (null)), from = useRef(document.activeElement);
  const words = posterWords(parentStarts), code = posterUrl(url), side = teamLabel(team), day = `Works on ${posterDay(worksOn)} only`;
  useEffect(() => { sheet.current?.focus(); const was = from.current; return () => { if (was instanceof HTMLElement && was.isConnected) was.focus(); }; }, []);
  useEffect(() => {
    if (!hall) return undefined;
    wall.current?.focus();
    // Full screen where the browser allows it; without it the poster still fills the window. Leaving full screen leaves the poster.
    wall.current?.requestFullscreen?.().catch(() => {});
    const left = () => { if (!document.fullscreenElement) setHall(false); };
    document.addEventListener("fullscreenchange", left);
    return () => { document.removeEventListener("fullscreenchange", left); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); sheet.current?.focus(); };
  }, [hall]);
  return createPortal(
    <div ref={sheet} tabIndex={-1} className="bp-sheet" role="dialog" aria-modal="true" aria-label={`Boys' poster, ${side}`} data-testid="poster"
      onKeyDown={(e) => { if (e.key === "Escape") { if (hall) setHall(false); else onClose(); } }}
      style={{ position: "fixed", inset: 0, zIndex: 410, background: D.bg, overflowY: "auto", padding: "16px", boxSizing: "border-box", outline: "none" }}>
      <style>{CSS}</style>
      <div className="os-print-hide" style={{ maxWidth: "560px", margin: "0 auto 14px", display: "grid", gap: "10px" }}>
        <h2 style={{ margin: 0, fontFamily: D.head, fontSize: "20px", color: D.textPrimary }}>Boys' poster, {side}</h2>
        <p data-testid="poster-says" style={{ margin: 0, fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textSecondary }}>
          {day}, and it ends by itself that night. The link in the parents' group is another one and isn't touched. To stop this one sooner, close it and tap Withdraw.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <Btn data-testid="poster-print" onClick={() => window.print()}>Print</Btn>
          <Btn variant="ghost" data-testid="poster-hall" onClick={() => setHall(true)}>Show on a screen</Btn>
          <Btn variant="ghost" data-testid="poster-close" onClick={onClose}>Close</Btn>
        </div>
      </div>
      <div className="bp-page bp-a4 os-print-area" data-testid="poster-page" style={{ maxWidth: "560px", margin: "0 auto", borderRadius: "10px", boxShadow: "0 8px 30px rgba(0,0,0,.25)" }}>
        <div className="bp-top">
          <div className="bp-logo"><Logo height={28} alt="SCRBRD"/></div>
          <p className="bp-school">{schoolName}</p>
          <p className="bp-side">{side}</p>
          <p className="bp-day" data-testid="poster-day">{day}</p>
          <p className="bp-head">{words.head} <b>{words.lime}</b></p>
          <img className="bp-man" src={PLAYER} alt="" width="554" height="444"/>
        </div>
        <div className="bp-mid">
          <div className="bp-qr"><QrCode url={code} label="Code to scan" testId="poster-qr" size="100%" radius="0"/></div>
          <Steps words={words}/>
          <p className="bp-foot">Your school and your parent say yes first.</p>
        </div>
      </div>
      {hall && (
        <div ref={wall} tabIndex={-1} className="bp-hall" data-testid="poster-wall">
          <div style={{ minWidth: 0 }}>
            <div className="bp-logo"><Logo height={28} alt="SCRBRD"/></div>
            <p className="bp-school">{schoolName}</p>
            <p className="bp-side">{side}</p>
            <p className="bp-day">{day}</p>
            <p className="bp-head">{words.head} <b>{words.lime}</b></p>
            <Steps words={words}/>
          </div>
          <div className="bp-card"><QrCode url={code} label="Code to scan" testId="poster-wall-qr" size="100%" radius="0"/></div>
          <button type="button" className="pressBtn" data-testid="poster-wall-close" onClick={() => setHall(false)}
            style={{ position: "fixed", right: "12px", top: "12px", minHeight: "44px", padding: "0 16px", borderRadius: "999px", border: "1px solid rgba(255,255,255,.35)", background: "rgba(3,6,13,.6)", color: "#f4f6f3", fontFamily: HEAD, fontSize: "13px", fontWeight: 700, cursor: "pointer" }}>Close</button>
        </div>
      )}
    </div>, document.body);
}
