import { useEffect, useId, useRef, useState } from "react";
import { BACK, useBack } from "./backStep.js";
import { landedAt, landsTooSoon } from "./tapGuard.js";
import { D, T, clr, inkOn, px, textOn } from "../design/tokens.js";
import { isOut } from "./format.js";
import { hitForNone } from "@scrbrd/scoring";

/* ═══════════════════════════════════════════════════════
   DESIGN SYSTEM
═══════════════════════════════════════════════════════ */
/** The pad's own layout, apart from the page's reset, so the pitch deck can draw the pad on a page that is not the scorer's. */
export const padCss = () => `
    /* THE PAD IS THE SCREEN (Kameel, 26 Dec 2026: "I don't want to have to
       scroll at any point"). The page is a column the height of what the
       browser shows (dvh: 100vh on a phone is the height with its bars gone,
       so a page that tall always scrolls); the score tab's last box grows to
       fill it, and the pad's one space takes up what is spare. */
    .pad-page{--pad-tabs-h:48px;--pad-foot:3px;--pad-row-gap:4px;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;
      padding-bottom:calc(var(--pad-tabs-h) + env(safe-area-inset-bottom));
      /* A step slides in from beyond the edge. Unclipped, that widened the page for as long as it slid, a phone zoomed
         out to fit it, and the tabs fixed to the foot dropped 34px. Clip, not hidden: hidden would undo every sticky box. */
      overflow-x:clip}
    .pad-layout{flex:1 0 auto;width:100%;display:flex;flex-direction:column;gap:var(--pad-row-gap);padding:4px 8px var(--pad-foot);max-width:640px;margin:0 auto}
    /* The board is pinned and always whole (DESIGN_DIRECTION §3.4 Flow B 1):
       under the title bar, over everything that scrolls, on every tab. The
       head's own box steps aside (display: contents) so the pin's sticky
       range is the whole pad, not the head alone. The canvas ring masks what
       scrolls beneath, as the docked keys' does. --pad-bar-h is the title
       bar's height, measured (pad.jsx usePinnedBoard). Beside the pad at a
       desktop the head is its own sticky column again. */
    .pad-head{display:contents}
    .pad-title-line{font-family:${T.type.body};font-size:13px;line-height:1.25}
    .pad-state{display:flex;align-items:flex-end;min-width:0}
    .pad-state>*{line-height:16px}
    /* The sides in the title bar: by code on a phone, up to 480px (Kameel, 9 Dec 2026), in full above (engine.jsx codeSide). */
    .pad-sides-short{display:none}
    @media(max-width:480px){.pad-sides-full{display:none}.pad-sides-short{display:inline}}
    @media(max-width:400px){[data-testid="pad-titlebar"] h1{font-size:14px!important}}
    /* The match on its own line under the title bar's keys (pad.jsx useTitleRow). */
    [data-testid="pad-titlebar"][data-two]{flex-wrap:wrap;gap:0 ${T.space.xs}!important;padding-inline:${T.space.xs}!important}
    [data-testid="pad-titlebar"][data-two]>.os-exit-scorer{margin-right:auto}
    [data-testid="pad-titlebar"][data-two]>[data-title]{order:9;flex:1 0 100%!important;display:flex;flex-wrap:wrap;
      align-items:baseline;column-gap:${T.space.sm};overflow-wrap:anywhere}
    .pad-pin{position:sticky;top:var(--pad-bar-h,52px);z-index:20;background:${T.surface.canvas};
      box-shadow:0 0 0 4px ${T.surface.canvas};border-radius:${T.radius.lg}}
    .pad-score{padding:5px 12px;line-height:1.2}
    .pad-score-total{font-size:38px;line-height:1;font-weight:500}
    .pad-score-who{display:grid;grid-template-columns:minmax(0,auto) minmax(0,auto);justify-content:space-between;gap:1px 8px;margin-top:3px;padding-top:3px;font-size:13px;line-height:17px}
    .pad-score-who>:nth-child(even){text-align:right}
    .pad-score-over{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:2px 4px;min-height:24px;margin-top:2px}
    /* The last ball, at the left of its over (lastBallSheet.jsx): a 44px key in a 30px row, over space nothing else is tapped in. */
    .pad-score-over[data-last]{flex-wrap:nowrap;align-items:center;min-height:30px}
    .last-board{touch-action:pinch-zoom}
    /* On a small phone the six pixels it needs come off the board's own edges: the keys under it are where they were. */
    @media(max-height:719px){.pad-score:has([data-last]){padding-block:3px}.pad-score-over[data-last]{margin-top:0}}
    .pad-score-balls{display:flex;flex:0 1 auto;justify-content:flex-end;min-width:0;margin-left:auto}
    .last-key{flex:1 1 0;min-width:0;height:44px;margin:-7px 0 -7px -6px;padding:0 4px 0 6px;display:flex;align-items:center;gap:7px;border:none;border-radius:${T.radius.md};background:transparent;cursor:pointer;text-align:left;
      color:${T.board.figure};font-family:${T.type.body};font-size:13px;line-height:15px;font-weight:600}
    .last-key svg{flex-shrink:0}
    .last-words{min-width:0;max-height:30px;overflow:hidden;overflow-wrap:break-word}
    .last-key[data-fresh]{color:${T.board.lime}}
    /* The ball large, under the board. */
    .last-sheet{position:fixed;z-index:22;display:flex;flex-direction:column;gap:4px;background:${T.surface.canvas};outline:none;touch-action:none}
    .last-sheet .step-space{min-height:0;flex:1 1 0}
    .last-top{display:grid;grid-template-columns:48px minmax(0,1fr) 48px 48px;gap:4px;align-items:center}
    .last-foot{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    .last-view{flex:1;min-height:0;display:flex;flex-direction:column;container-type:size}
    .last-view .one-wheel{margin:auto;width:min(100%,100cqh)}
    .last-sheet [data-spoke],.last-sheet [data-spoke-end]{opacity:.3}
    .last-view [data-spoke],.last-view [data-spoke-end]{opacity:1}
    @media(prefers-reduced-motion:no-preference){.last-sheet{animation:lastIn 160ms cubic-bezier(.2,0,0,1)}@keyframes lastIn{from{transform:translateY(-14px);opacity:0}to{transform:none;opacity:1}}}
    /* The pad moves nothing by itself: no scroll anchoring either. */
    .pad-main{min-width:0;flex:1 0 auto;display:flex;flex-direction:column;overflow-anchor:none}
    /* The keys' fieldset is for turning them all off at once; it has no box of its own, so the pad in it can fill the page. */
    .pad-keys{display:contents}
    .pad-keys-off>*{opacity:.45}
    .one-pad,.basic-pad{position:relative;flex:1 0 auto;display:flex;flex-direction:column;gap:6px;--pad-row-gap:6px;--pad-key-h:48px;--pad-dot-h:56px}
    .step-strip{display:grid;gap:4px}
    .step-value{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:14px;font-weight:700;line-height:1.15}
    /* The one space between the board and the foot. What is in it is sized by it, so it never makes the page longer. */
    .step-space{flex:1 0 auto;min-height:136px;scroll-margin:196px 0 180px;position:relative;outline:none}
    .step-box{position:absolute;inset:0;display:flex;flex-direction:column;container-type:size;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}
    /* A small screen (320 wide), or a banner that must be answered: what is in the space keeps its size and scrolls in it. The foot is never over it. */
    .step-box>*{flex:1 0 auto;min-height:0}
    @keyframes stepOn{from{transform:translateX(28px);opacity:0}to{transform:none;opacity:1}}
    @keyframes stepBack{from{transform:translateX(-28px);opacity:0}to{transform:none;opacity:1}}
    .step-on>*{animation:stepOn 160ms cubic-bezier(.2,0,0,1)}
    .step-back>*{animation:stepBack 160ms cubic-bezier(.2,0,0,1)}
    @media(prefers-reduced-motion:reduce){.step-on>*,.step-back>*{animation:none}}
    /* A key's press: its colour blooms from the finger, the words flip, the key dips; what is let go fades where it was (pad.jsx fade). */
    @property --bloom{syntax:"<percentage>";inherits:false;initial-value:0%}
    .pad-key{--on:${T.key.on};--p:var(--c,${T.content.secondary});-webkit-tap-highlight-color:transparent;transition:transform 120ms ease-out,color 120ms}
    .pad-key[data-down],.pad-key:active:not(:disabled),.pad-ghost{color:var(--on)!important;border-color:transparent!important;
      background:radial-gradient(circle at var(--x,50%) var(--y,50%),color-mix(in srgb,var(--p) 78%,${T.key.on === "#ffffff" ? "black" : "white"}) 0,var(--p) var(--bloom),${T.surface.raised} calc(var(--bloom) + 25%))!important}
    .pad-key[data-down],.pad-key:active:not(:disabled){--bloom:130%;transform:scale(.96);transition:--bloom 160ms ease-out,transform 100ms ease-out,color 60ms}
    .pad-key::after{display:none}
    .pad-ghost{--bloom:130%;pointer-events:none;z-index:4;animation:padGone 300ms ease-out forwards}
    @keyframes padGone{from{transform:scale(.96);opacity:1}to{transform:scale(1.05);opacity:0}}
    @media(prefers-reduced-motion:reduce){.pad-key[data-down],.pad-key:active:not(:disabled){transition:none;transform:none}}
    /* The shots: four rows of four, the strokes the lowest. */
    .step-shots{display:flex;flex-direction:column;gap:4px}
    .step-shots>div{flex:1;display:grid;gap:6px;grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:minmax(44px,1fr)}
    .shots-legend{margin:0;display:flex;justify-content:center;gap:4px 16px;font-family:${T.type.body};font-size:12px;line-height:16px;color:${T.content.secondary}}
    .shots-legend i{display:inline-block;width:10px;height:10px;border:1px solid;border-radius:3px;margin-right:4px;vertical-align:-1px}
    @container (max-height:220px){.step-shots{gap:0}.step-shots>div{gap:3px}.shots-legend{display:none}}
    /* Two words on two lines, so neither reaches the key's edge. */
    .shot-word{display:block;width:100%;word-spacing:100vw;transform:scaleX(var(--squeeze,1))}
    /* A swipe across is the pad's (padSwipe.js); the field is drawn on in any direction. Nothing pulls the page to reload it. */
    .one-pad{touch-action:pan-y}
    .one-wheel{touch-action:none}
    html:has(.pad-page){overscroll-behavior:none}
    /* The field between its side keys, and the line that asks, or names the place, over them. */
    .step-field{min-height:160px!important;display:flex;flex-direction:column;gap:4px}
    .field-say{margin:0;min-height:24px;display:flex;align-items:center;justify-content:center;text-align:center;font-family:${T.type.body};font-size:18px;line-height:1.15;font-weight:700;color:${T.content.primary}}
    .field-ask{font-size:15px;font-weight:500;color:${T.content.secondary}}
    .field-row{flex:1;min-height:0;display:grid;--side:clamp(60px,17cqw,70px);grid-template-columns:var(--side) minmax(0,1fr) var(--side);gap:8px}
    .field-side{display:grid;grid-template-rows:repeat(3,minmax(44px,1fr));gap:6px;max-height:340px;align-self:center;height:100%}
    .one-wheel{width:min(100%,max(calc(100cqh - 28px),132px));place-self:center;container-type:inline-size}
    /* A short space: every pixel it has goes to the field, whose own corners are empty: the line stands in them. */
    @container (max-height:260px){.step-field{gap:0}.field-say{min-height:18px;font-size:15px}.field-ask{font-size:14px}.one-wheel{width:min(100%,max(100cqh,132px));margin-top:-18px}.field-say{position:relative;z-index:1;pointer-events:none}}
    /* Shorter still (320 wide, under a note): the side keys scroll in the space, and the field stands at its top, all of it in view. */
    @container (max-height:161px){.one-wheel{place-self:start center}}
    /* The balls before this one, well back: he is reading the names to say where this one went. */
    .step-field [data-spoke],.step-field [data-spoke-end]{opacity:.14}
    /* On a small field only its sides and its ends are named: the place itself is said as the finger moves. */
    .one-wheel [data-rim]{display:none}
    @container (min-width:222px){.one-wheel [data-rim]{display:inline}}
    .basic-runs{display:flex;flex-direction:column;gap:8px;max-height:400px}
    .basic-runs>div{flex:1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
    .basic-runs>div:last-child{flex-grow:1.2;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr) repeat(2,minmax(0,1fr))}
    .step-box:has(>.basic-runs){justify-content:flex-end}
    .pad-strip{position:relative;display:grid;gap:var(--pad-row-gap)}
    .pad-strip-last{display:grid;gap:var(--pad-row-gap)}
    /* The runs, the wicket, the extras, Dot and Undo stay put. Where the pad
       fits, docked is where they are; where it cannot (320 wide, larger
       letters), the space above passes beneath them. Not on a phone held sideways,
       which has no height to give. */
    .pad-dock{display:grid;gap:var(--pad-row-gap)}
    @media(max-width:880px) and (min-height:481px){
      .pad-dock{position:sticky;bottom:calc(var(--pad-tabs-h) + var(--pad-foot) + env(safe-area-inset-bottom));z-index:10;background:${T.surface.canvas};box-shadow:0 0 0 3px ${T.surface.canvas}}
    }
    @media(min-height:720px){
      .pad-page{--pad-foot:16px}
      .pad-score{padding:8px 14px}
      .pad-score-total{font-size:46px}
      .pad-score-who{font-size:14px;line-height:19px}
    }
    @media(min-height:720px) and (min-width:600px){.step-space{min-height:380px}}
    /* A phone held sideways: the board on the left, the keys on the right, the foot in one row. */
    @media(max-height:480px) and (min-width:560px){
      .pad-layout{max-width:none;display:grid;grid-template-columns:minmax(200px,1fr) minmax(0,3fr)}
      .pad-head{display:grid;gap:4px;min-width:0;align-content:start}
      .pad-pin{position:static;box-shadow:none}
      .pad-score-who{grid-template-columns:minmax(0,1fr)}
      .pad-score-who>:nth-child(even){text-align:left}
      .pad-score-over{justify-content:flex-start}
      .pad-score-over[data-last]{flex-wrap:wrap;gap:8px 4px}
      .last-key{flex-basis:100%}
      .pad-score-balls{margin-left:0}
      /* No height for all of it: what is in the ball's space scrolls, as the pad's does. */
      .last-sheet .step-box{touch-action:pan-y}
      .one-pad,.basic-pad{gap:4px;--pad-key-h:44px;--pad-dot-h:44px}
      .pad-strip{grid-template-columns:minmax(0,4fr) minmax(0,3fr)}
    }
    @media(min-width:1024px) and (min-height:481px){
      .pad-layout{max-width:1320px;padding:8px 16px}
      .pad-layout.pad-split{max-width:1200px;display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:${T.space.xl};align-items:start}
      .pad-split .pad-head{display:grid;gap:${T.space.sm};align-content:start;min-width:0;position:sticky;top:72px}
      .pad-split .pad-pin{position:static;box-shadow:none}
    }
`;

const GS = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@300;400;500&family=Syne:wght@400;600;700;800&family=DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500;9..40,600&display=swap');
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    html{font-size:14px;-webkit-font-smoothing:antialiased}
    body{background:${T.surface.canvas};overflow-x:hidden}
    ::-webkit-scrollbar{width:2px;height:2px}
    ::-webkit-scrollbar-thumb{background:${T.line.normal};border-radius:99px}
    input,button,textarea,select{font-family:'DM Sans',sans-serif}
    @keyframes dotPulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(.75);opacity:.45}}
    @keyframes pulseGlow{0%,100%{box-shadow:0 0 6px ${clr(D.emerald,.6)}}50%{box-shadow:0 0 18px ${clr(D.emerald,.3)}}}
    @keyframes slideUp{from{transform:translateY(24px);opacity:0}to{transform:translateY(0);opacity:1}}
    @keyframes scoreReveal{from{transform:translateY(-8px) scale(.95);opacity:0}to{transform:translateY(0) scale(1);opacity:1}}
    @keyframes gradShift{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}
    @keyframes badgePop{0%{transform:scale(.8);opacity:0}70%{transform:scale(1.08)}100%{transform:scale(1);opacity:1}}
    @keyframes wagonDraw{from{stroke-dashoffset:320}to{stroke-dashoffset:0}}
    @keyframes fadeIn{from{opacity:0}to{opacity:1}}
    @keyframes overlayIn{0%{opacity:0;transform:translate(-50%,-50%) scale(.6)}60%{transform:translate(-50%,-50%) scale(1.08)}100%{opacity:1;transform:translate(-50%,-50%) scale(1)}}
    @keyframes overlayOut{0%{opacity:1;transform:translate(-50%,-50%) scale(1)}100%{opacity:0;transform:translate(-50%,-50%) scale(1.3)}}
    @keyframes freeHitPulse{0%,100%{box-shadow:0 0 0 0 ${clr(D.orange,.5)}}50%{box-shadow:0 0 0 18px ${clr(D.orange,0)}}}
    @keyframes bounceIn{0%{transform:translateY(20px);opacity:0}60%{transform:translateY(-8px)}100%{transform:translateY(0);opacity:1}}
    @keyframes shimmer{0%{background-position:-200% center}100%{background-position:200% center}}
    @keyframes milestoneIn{0%{opacity:0;transform:translate(-50%,-60%) scale(.5) rotate(-6deg)}60%{transform:translate(-50%,-50%) scale(1.05) rotate(1deg)}100%{opacity:1;transform:translate(-50%,-50%) scale(1) rotate(0deg)}}
    @keyframes milestoneOut{0%{opacity:1;transform:translate(-50%,-50%) scale(1)}100%{opacity:0;transform:translate(-50%,-50%) scale(1.2) translateY(-20px)}}
    @keyframes confetti{0%{transform:translateY(0) rotate(0deg);opacity:1}100%{transform:translateY(60px) rotate(720deg);opacity:0}}
    @keyframes goldShimmer{0%{background-position:0% 50%}100%{background-position:200% 50%}}
    @keyframes undoPop{0%{transform:scale(.85);opacity:0}60%{transform:scale(1.08)}100%{transform:scale(1);opacity:1}}
    .slideUp{animation:slideUp .32s cubic-bezier(.22,1,.36,1) both}
    .scoreAnim{animation:scoreReveal .28s cubic-bezier(.22,1,.36,1) both}
    .liveDot{animation:dotPulse 1.8s ease-in-out infinite}
    .liveGlow{animation:pulseGlow 2s ease-in-out infinite}
    .gradAnim{background-size:200% 200%;animation:gradShift 4s ease infinite}
    .badgePop{animation:badgePop .3s cubic-bezier(.34,1.56,.64,1) both}
    .wagonLine{stroke-dasharray:320;animation:wagonDraw .38s ease both}
    .fadeIn{animation:fadeIn .22s ease both}
    /* The press (.pressBtn) is GLOBAL_CSS's alone: 0.96 over 150ms, and none
       under reduced motion. This sheet came after it and pressed every pad
       key a second way (0.95, 100ms, an opacity dip), reduced motion or not. */
    /* The moment on the pad's board (pad.jsx BoardFlash): in, and held until
       it is taken away at FLASH_MS. It never ends invisible, so with reduced
       motion it is a cut, on and then off. */
    @keyframes boardFlash{0%{opacity:0}25%{opacity:1}100%{opacity:1}}
    .os-board-flash{animation:boardFlash 160ms ease-out both}
    @media (prefers-reduced-motion: reduce){.os-board-flash{animation:none}}
    ${padCss()}
    .pro-side{min-width:0}
    @media(max-width:900px){.pro-side{display:none}.pro-score-grid{flex:1 0 auto}}
    /* The picture beside its word. Where the four don't fit (a small phone,
       large text) every picture wraps to a second line, which is cut off, and
       the words have the whole bar. */
    .pad-tab{flex:1 1 auto;min-width:min-content;height:44px;overflow:hidden;display:flex;flex-flow:row-reverse wrap;align-content:flex-start;justify-content:center;gap:0 4px;padding:0 2px;border:none;border-radius:${T.radius.lg};cursor:pointer;
      font-family:${T.type.body};font-size:13px;font-weight:600;line-height:44px}
    .pad-tab>*{height:44px}
    .pad-tab>:first-child{order:2;display:flex;align-items:center}
    .pro-score-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}
    .sc-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
    /* A screen under its own bar is the rest of the screen, not the whole of it again. */
    .exit-bar + *{min-height:calc(100dvh - 52px)!important}
    @media(max-width:900px){.sc-grid-2{grid-template-columns:1fr}}
    @media(max-width:900px){.pro-score-grid{grid-template-columns:minmax(0,1fr);align-items:stretch}}
    .pressBtn:disabled{cursor:not-allowed!important;opacity:.38!important}
    .shotBtn{transition:all .15s ease;border:1px solid transparent}
    .shotBtn:hover{border-color:${T.line.strong}!important}
    .shotBtn.active{border-color:${clr(D.indigo,.7)}!important}
  `}</style>
);

/* Design tokens: inherits the single canonical `D` from module scope
   (unified — no separate scorer palette). */

/* ── Primitives ── */
const Glass = ({ children, style, glow, onClick }) => (
  <div onClick={onClick} style={{
    background:D.glass, backdropFilter:"blur(20px) saturate(1.6)",
    WebkitBackdropFilter:"blur(20px) saturate(1.6)",
    border:`1px solid ${D.border}`, borderRadius:D.xl,
    boxShadow: glow
      ? `${T.elevation.lg},${T.elevation.sheen},0 0 60px ${glow}10`
      : `${T.elevation.lg},${T.elevation.sheen}`,
    position:"relative", overflow:"hidden", ...style,
  }}>{children}</div>
);

const Card = ({ children, style, accent }) => (
  <div style={{
    background:D.surf1, border:`1px solid ${accent?`${accent}28`:D.border}`,
    borderRadius:D.lg,
    boxShadow: accent
      ? `${T.elevation.md},${T.elevation.sheen},0 0 32px ${accent}0c`
      : `${T.elevation.md},${T.elevation.sheen}`,
    position:"relative", overflow:"hidden", ...style,
  }}>{children}</div>
);

// §3.2's `label` role (12/1.3, DM Sans 600, +0.06em, uppercase) — this used
// to be set in the display face (Syne) at 10px, which the design direction
// calls out by name: "at 8px it is noise". Every sheet built on this
// component picks up the floor and the right face at once.
const Lbl = ({ children, sx }) => (
  <div style={{...T.role.label,color:T.content.tertiary,...sx}}>{children}</div>
);

const Sep = ({ sx }) => <div style={{height:"1px",background:D.border,...sx}} />;

// `rest` carries data-* and aria-* attributes through, the way Card and
// Sheet already do — without it, a data-testid passed to a Badge is
// silently dropped, which is what left review-reason (InningsReviewSheet)
// unfindable until SCRBRD-052's browser walk was the first thing to look.
// Same floor as Lbl, and the same reason: 9px Syne read as noise, not a tag.
const Badge = ({ children, color, sx, ...rest }) => (
  <span {...rest} style={{fontFamily:T.type.body,fontSize:"12px",fontWeight:700,letterSpacing:"0.04em",
    textTransform:"uppercase",padding:"3px 8px",borderRadius:D.pill,
    background:`${color||D.indigo}14`,color:textOn(color||D.indigo),
    border:`1px solid ${color||D.indigo}30`,flexShrink:0,...sx}}>{children}</span>
);

const BallDot = ({ ball, size=28 }) => {
  const m = b => {
    if(isOut(b))      return {bg:D.rose,   fg:inkOn(D.rose),   tx:"W"};
    if(b.type==="Wd") return {bg:D.orange,  fg:inkOn(D.orange), tx:"Wd"};
    if(b.type==="Nb") return {bg:D.amber,   fg:inkOn(D.amber),  tx:"NB"};
    if(b.type==="Pen")return {bg:D.violet,  fg:inkOn(D.violet), tx:`+${b.value}`};
    if(b.value===6)   return {bg:D.amber,   fg:inkOn(D.amber),  tx:"6"};
    if(b.value===4)   return {bg:D.indigo,  fg:inkOn(D.indigo), tx:"4"};
    if(b.value===0)   return {bg:D.surf3,   fg:D.textMuted,tx:hitForNone(b)?"0":"·"};
    return {bg:`${D.emerald}33`,fg:D.emerald,tx:String(b.value)};
  };
  const{bg,fg,tx}=m(ball);
  const lbl=ball.type==="B"?`${ball.value}b`:ball.type==="LB"?`${ball.value}lb`:tx;
  return (
    <div style={{width:size,height:size,borderRadius:"50%",background:bg,
      display:"flex",alignItems:"center",justifyContent:"center",
      // The dot's own diameter is decorative and stays whatever a caller
      // asks for; the figure inside it is read, so it never drops below the
      // §3.2 floor even where that makes the label tight against the dot's
      // edge — the small dots (22-24px) were rendering their "Wd"/"4"/"W" at
      // 8-9px before this.
      color:fg,fontSize:Math.max(12,size*.38),fontFamily:D.mono,fontWeight:500,flexShrink:0,
      boxShadow:(ball.value===6||ball.value===4)?`0 0 10px ${bg}66`:"none"}}>
      {lbl}
    </div>
  );
};

// `...rest` reaches the element, so a data-testid or an aria attribute on a
// scorer button is not silently dropped — a walk that clicks a testid that
// never rendered fails on a timeout, which says nothing about why.
// Every size clears the §3.5 tap floor (44px) on its own padding now, not
// only where a caller happened to add its own minHeight — `sx` can still
// raise it further (WicketSheet's 48px confirm), never below.
const Btn = ({ children, onClick, disabled, variant="primary", size="md", full, sx, ...rest }) => {
  const pad = size==="xs"?"5px 10px":size==="sm"?"8px 14px":size==="lg"?"15px 28px":"11px 20px";
  const fs  = size==="xs"?"12px":size==="sm"?"12px":size==="lg"?"15px":"13px";
  const minH = size==="lg"?"48px":"44px";
  const V = {
    primary:{background:disabled?D.surf2:D.grad,color:disabled?D.textMuted:T.light.actionInk,border:"none",boxShadow:disabled?"none":`inset 0 0 0 1px ${T.light.actionEdge}`},
    danger: {background:disabled?D.surf2:T.light.critical,color:disabled?D.textMuted:T.light.criticalInk,border:"none",boxShadow:disabled?"none":`0 4px 20px ${D.rose}40`},
    ghost:  {background:"transparent",color:D.textSecondary,border:`1px solid ${D.border}`},
    tonal:  {background:D.surf2,color:D.textPrimary,border:`1px solid ${D.borderMed}`},
    live:   {background:disabled?D.surf2:D.gradLive,color:disabled?D.textMuted:T.light.ink,border:"none",boxShadow:disabled?"none":`0 4px 20px ${D.emerald}40`},
    amber:  {background:disabled?D.surf2:`${D.amber}1a`,color:disabled?D.textMuted:D.amber,border:`1px solid ${disabled?D.border:D.amber+"44"}`},
    s4:     {background:disabled?D.surf2:`${D.indigo}1a`,color:disabled?D.textMuted:D.sky,border:`1px solid ${disabled?D.border:D.indigo+"44"}`},
    s6:     {background:disabled?D.surf2:`${D.amber}1a`,color:disabled?D.textMuted:D.amber,border:`1px solid ${disabled?D.border:D.amber+"44"}`},
    wkt:    {background:disabled?D.surf2:`${D.rose}14`,color:disabled?D.textMuted:D.rose,border:`1px solid ${disabled?D.border:D.rose+"44"}`,boxShadow:disabled?"none":`0 4px 24px ${D.rose}28`},
  };
  const v=V[variant]||V.primary;
  return (
    <button className="pressBtn" disabled={!!disabled} onClick={!disabled?onClick:undefined} {...rest} style={{
      ...v, padding:pad, minHeight:minH, boxSizing:"border-box", borderRadius:D.pill, cursor:disabled?"not-allowed":"pointer",
      fontFamily:D.body, fontSize:fs, fontWeight:600, letterSpacing:"0.01em",
      width:full?"100%":undefined, whiteSpace:"nowrap",
      opacity:disabled?0.42:1, transition:"background-color .15s, border-color .15s, color .15s, opacity .15s, transform 150ms ease-out", ...sx,
    }}>{children}</button>
  );
};

const SignalBar = ({ label, value, pct, color, center }) => (
  <div>
    <div style={{display:"flex",justifyContent:"space-between",marginBottom:"5px"}}>
      <Lbl>{label}</Lbl>
      <span style={{fontFamily:D.mono,fontSize:"12px",color:textOn(color||D.textPrimary)}}>{value}</span>
    </div>
    <div style={{height:"3px",borderRadius:"2px",background:T.fill.track,overflow:"hidden",position:"relative"}}>
      {center
        ? <><div style={{position:"absolute",left:"50%",width:"1px",height:"100%",background:D.border,zIndex:1}}/>
            <div style={{position:"absolute",left:pct>=50?"50%":`${pct}%`,width:`${Math.abs(pct-50)}%`,height:"100%",background:color||D.indigo,transition:"width .8s ease"}}/></>
        : <div style={{height:"100%",width:`${Math.min(100,Math.max(0,pct))}%`,background:color||D.indigo,borderRadius:"2px",transition:"width .8s ease"}}/>
      }
    </div>
  </div>
);

/** Below this much room under the board, a sheet takes the screen as it always did (§7 item 8). */
const SHEET_MIN_ROOM = 360;

/* ── Bottom Sheet ──────────────────────────────────────────────
   Every blocking decision in the scorer comes through here: who is opening
   the batting, who is bowling the next over, how a batter was dismissed. It
   was a pair of divs — no dialog role, no name, no Escape, and nothing
   stopping Tab from wandering out of it into the page underneath while the
   scrim covered everything.

   That last one is the sharp edge. A sheet is modal in appearance only, so a
   keyboard user could tab to a button they cannot see, press it, and change
   the match without any idea what they had done.

   What this adds:
     - role="dialog" + aria-modal, and aria-labelledby pointing at the title,
       so it is announced as a dialog with a name rather than as loose text.
     - Escape and the phone's Back close it, which is what every user of every dialog expects.
     - Focus moves in on open and is returned to whatever had it on close;
       otherwise dismissing a sheet drops focus to the top of the document
       and the scorer starts tabbing from the beginning of the page.
     - Tab is trapped, so the only things reachable are inside the sheet.
*/
const Sheet = ({ children, title, accent, onClose, foot = null, back = null, clearBoard = false }) => {
  const panel = useRef(null);
  // Redesign slice 22, §7 item 8: where the phone's height allows, the sheet
  // stops short of the board, so the score stays in sight. Measured once, on
  // open: the board's foot to the screen's, less a gap. Under MIN_ROOM it
  // keeps the old 92vh, and the board goes under the scrim as before.
  const [room] = useState(() => {
    if (!clearBoard || typeof document === "undefined") return null;
    const b = document.querySelector('[data-testid="pad-board"]')?.getBoundingClientRect();
    if (!b || b.bottom <= 0) return null;
    const free = Math.floor(window.innerHeight - b.bottom - 8);
    return free >= SHEET_MIN_ROOM ? free : null;
  });
  const titleId = useId();
  const returnTo = useRef(null);
  // The latest onClose, read when it is needed: the pad passes a new one each time it draws (a sync answering is
  // enough), and an effect that followed it took the keyboard off a name half typed.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  // The phone's Back is its ✕.
  useBack(BACK.SHEET, 1, onClose);

  useEffect(() => {
    returnTo.current = document.activeElement;
    // Focus the panel rather than the first control: announcing the dialog
    // and its name comes first, and a scorer who lands straight on a player
    // button has not been told what they are answering.
    panel.current?.focus();

    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current?.(); return; }
      if (e.key !== "Tab") return;
      const focusables = panel.current?.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusables?.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      // Wrap at both ends. Without this, Tab from the last control lands on
      // the page behind the scrim — invisible, and still clickable.
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      // Only restore focus if it is still somewhere in this sheet; if the
      // caller has already moved it deliberately, leave it alone.
      if (panel.current?.contains(document.activeElement) || document.activeElement === document.body) {
        // Without a scroll: the sheet moved nothing, and what it wrote (and its Undo) may be the thing to see.
        returnTo.current?.focus?.({ preventScroll: true });
      }
    };
  }, []);

  // A sheet slides up under a thumb that may still be coming down for the
  // last ball: a touch within TAP_GAP_MS of its opening is not an answer to it.
  const [openedAt] = useState(() => performance.now());
  const early = (e) => {
    if (!landsTooSoon(openedAt, landedAt(e.nativeEvent), e.nativeEvent)) return;
    e.preventDefault(); e.stopPropagation();
  };

  return (
  <div onClickCapture={early} style={{position:"fixed",inset:0,zIndex:200,display:"flex",flexDirection:"column",justifyContent:"flex-end"}}>
    {/* The scrim is decorative and is not a control: a keyboard user closes
        with Escape, and giving this a tab stop would just add a mystery one. */}
    <div onClick={onClose} aria-hidden="true" style={{position:"absolute",inset:0,background:T.glass.scrim,
      ...(room?{}:{backdropFilter:"blur(6px)",WebkitBackdropFilter:"blur(6px)"})}}/>
    <div ref={panel} className="slideUp" role="dialog" aria-modal="true" tabIndex={-1}
      {...(title ? { "aria-labelledby": titleId } : {})}
      style={{position:"relative",background:D.glass,backdropFilter:"blur(28px) saturate(1.8)",
      WebkitBackdropFilter:"blur(28px) saturate(1.8)",border:`1px solid ${D.borderMed}`,
      borderBottom:"none",borderRadius:`${D.xxl} ${D.xxl} 0 0`,
      boxShadow:`${T.elevation.xl},${T.elevation.sheen}`,
      maxHeight:room?`${room}px`:"92vh",display:"flex",flexDirection:"column"}}>
      <div aria-hidden="true" style={{display:"flex",justifyContent:"center",paddingTop:"12px",paddingBottom:"4px",flexShrink:0}}>
        <div style={{width:"36px",height:"4px",borderRadius:"2px",background:D.borderMed}}/>
      </div>
      {/* §7 item 6: inside a sheet with more than one view, Back names the view it goes to ("‹ Penalty runs"). */}
      {back&&(
        <div style={{padding:"0 14px",flexShrink:0}}>
          <button type="button" onClick={back.onBack} data-testid={back.testid} aria-label={back.name??undefined} className="pressBtn os-state"
            style={{minHeight:px(T.floor.target),padding:"0 10px",background:"transparent",border:"none",borderRadius:D.md,cursor:"pointer",
              fontFamily:D.body,fontSize:"16px",fontWeight:600,color:D.textSecondary}}>
            <span aria-hidden="true">‹ </span>{back.label}
          </button>
        </div>
      )}
      {title&&(
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 24px 4px",flexShrink:0}}>
          <h2 id={titleId} style={{fontFamily:D.head,fontSize:"18px",fontWeight:700,color:accent||D.textPrimary,margin:0}}>{title}</h2>
          {/* 44 × 44 (T.floor.target) and never squeezed: beside a long title ("Innings 1 — check before closing") the row shrank it to 43. */}
          <button onClick={onClose} aria-label={`Close ${title}`} style={{width:px(T.floor.target),height:px(T.floor.target),flexShrink:0,marginRight:"-10px",display:"flex",alignItems:"center",justifyContent:"center",background:"transparent",border:"none",color:D.textSecondary,fontSize:"26px",cursor:"pointer",lineHeight:1,padding:0}}>&times;</button>
        </div>
      )}
      <div style={{overflow:"auto",padding:foot?"0 24px 16px":"0 24px 32px",minHeight:0}}>{children}</div>
      {/* §7 items 3 and 4: the read-back and the one button that records, at the foot, always in reach of the thumb. */}
      {foot&&(
        <div data-testid="sheet-foot" style={{flexShrink:0,display:"grid",gap:"10px",padding:"12px 24px",
          paddingBottom:"max(16px, env(safe-area-inset-bottom))",borderTop:`1px solid ${D.border}`}}>{foot}</div>
      )}
    </div>
  </div>
  );
};

/**
 * What this innings will capture on every ball — DECLARED, at setup, rather
 * than inferred afterwards from whichever path each ball took. SCRBRD-039.
 *
 * The choice travels on the innings_start event (packages/scoring events.mjs)
 * and is what a thin heat map is read against: a standard innings with no
 * exact points says "never asked for", not "missing". It does not change the
 * pad — every ball still records its own profile as before.
 *
 * `value` may be null: an innings nobody declared, which reads exactly as
 * every innings did before this existed. Nothing is chosen for the scorer.
 */
//
// `quick` is BASIC SCORING (DESIGN_DIRECTION §4, decision 3): the pad opens
// on the one-tap keys — the outcome alone — for an innings declared quick.
// The other two open on the three-phase pad, which is the default.
const CAPTURE_CHOICES = [
  { id: "full",     label: "Full",          hint: "shot, exact point" },
  { id: "standard", label: "Standard",      hint: "shot, sector" },
  { id: "quick",    label: "Basic Scoring", hint: "runs only" },
];
const CaptureProfilePicker = ({ value, onChange, label = "What will you capture?" }) => (
  <div data-testid="capture-profile-picker">
    <Lbl sx={{ marginBottom: "8px", fontFamily: T.type.body, fontSize: "12px", letterSpacing: "0.06em", color: T.content.secondary }}>{label}</Lbl>
    <div role="radiogroup" aria-label={label} style={{ display: "flex", gap: "6px" }}>
      {CAPTURE_CHOICES.map(c => (
        <button key={c.id} type="button" role="radio" aria-checked={value === c.id}
          data-testid={`capture-profile-${c.id}`} onClick={() => onChange(c.id)} className="pressBtn" style={{
            flex: 1, minWidth: 0, minHeight: "52px", padding: "6px 4px", borderRadius: D.md, cursor: "pointer",
            border: `1px solid ${value === c.id ? T.content.primary : T.line.normal}`,
            background: value === c.id ? T.surface.raised : T.surface.interactive,
            color: value === c.id ? T.content.primary : T.content.secondary, transition:"background-color .2s, border-color .2s, color .2s, transform 150ms ease-out",
          }}>
          <div style={{ fontFamily: T.type.body, fontSize: "15px", fontWeight: 600, lineHeight: 1.2 }}>{c.label}</div>
          <div style={{ fontFamily: T.type.body, fontSize: "12px", marginTop: "2px" }}>{c.hint}</div>
        </button>
      ))}
    </div>
    {value == null && (
      <div style={{ fontFamily: T.type.body, fontSize: "12px", color: T.content.tertiary, marginTop: "6px" }}>
        Not declared — read as it always has been.
      </div>
    )}
  </div>
);

export { Badge, BallDot, Btn, Card, CaptureProfilePicker, GS, Glass, Lbl, Sep, Sheet, SignalBar };
