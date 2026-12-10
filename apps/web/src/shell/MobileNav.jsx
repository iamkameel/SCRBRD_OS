import { useState, useEffect } from "react";
import { useSports, sportBadge, sportsOn } from "../lib/features.js";
import { D, T, themed } from "../design/tokens.js";
import { Icon } from "../ui/icons.jsx";

// ══════════════════════════════════════════════════════
//  SCRBRD OS SHELL — responsive helpers and the sport switcher. The phone's
//  bar, and its More drawer, gave way to the dock (slice 31, shell/Dock.jsx).
// ══════════════════════════════════════════════════════
function useIsMobile(bp = 880) {
  const [mobile, setMobile] = useState(() =>
    typeof window !== "undefined" && window.matchMedia ? window.matchMedia(`(max-width:${bp}px)`).matches : false
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width:${bp}px)`);
    const fn = e => setMobile(e.matches);
    mq.addEventListener ? mq.addEventListener("change", fn) : mq.addListener(fn);
    return () => { mq.removeEventListener ? mq.removeEventListener("change", fn) : mq.removeListener(fn); };
  }, [bp]);
  return mobile;
}

// Icons only. This was the whole list — four sports with `live: true | false`
// beside them — which made a product decision about what the platform
// supports into a constant in a navigation component, and forced every
// partly-built sport into "SOON" even where its fixture half is finished and
// granted. The sports themselves now come from the database through
// useSports(); what stays here is presentation, which is what a component is
// for.
// Lucide has no ball for most of these, and a borrowed picture of the wrong
// sport is worse than a plain one: where there is no honest icon the sport
// wears the kit (`shirt`), and its name says which.
const SPORT_ICON = {
  cricket:"bat", netball:"volleyball", athletics:"footprints", swimming:"waves",
};
const BADGE_TONE = themed(() => ({ emerald:D.emerald, sky:D.sky, amber:D.amber }));

// `sports` is for a test to hand it the list; the shell leaves it out and the switcher reads the school's own.
function SportSwitcher({ sports: given = null } = {}) {
  const [open, setOpen] = useState(false);
  // Only the sports switched on: one that is off is hidden, not badged SOON.
  const read = sportsOn(useSports().sports);
  const sports = given ? sportsOn(given) : read;
  // A school that plays one sport has nothing to switch between: a drop-down there is a control that does nothing
  // (glossary review item 4), so it is not drawn. Nor is it while the list is unread or could not be read.
  if (sports.length < 2) return null;
  // The one on the button is the sport that is scorable (the one whose scorer's screen exists), else the first.
  const current = sports.find(s => s.engine === "scoring") ?? sports[0];
  return (
    <div data-testid="sport-switcher" style={{padding:"10px 14px",borderBottom:`1px solid ${D.border}`,position:"relative"}}>
      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.14em",textTransform:"uppercase",color:D.textMuted,marginBottom:"6px"}}>ScrbrdOS · Sport</div>
      <button type="button" onClick={()=>setOpen(!open)} className="pressBtn" data-testid="sport-switcher-button" aria-expanded={open} style={{width:"100%",display:"flex",alignItems:"center",gap:"8px",padding:"7px 10px",minHeight:"44px",borderRadius:D.md,background:D.emerald+"10",border:`1px solid ${D.emerald}28`,cursor:"pointer"}}>
        <span style={{fontSize:"14px",color:D.emerald}}><Icon name={SPORT_ICON[current.code] ?? "shirt"}/></span>
        <span style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.emerald}}>{current.label}</span>
        <span aria-hidden="true" style={{marginLeft:"auto",fontSize:"12px",color:D.textMuted}}>{open?"▴":"▾"}</span>
      </button>
      {open&&(
        <div style={{position:"absolute",left:"14px",right:"14px",top:"calc(100% - 4px)",zIndex:300,background:D.surf2,border:`1px solid ${D.borderMed}`,borderRadius:D.lg,overflow:"hidden",boxShadow:T.elevation.lg}}>
          {sports.map(s=>{
            const b = sportBadge(s);
            const tone = BADGE_TONE[b.tone] ?? D.textMuted;
            return (
            <button type="button" key={s.code} disabled={!s.enabled} onClick={()=>setOpen(false)} className="pressBtn" data-testid={`sport-option-${s.code}`} style={{width:"100%",display:"flex",alignItems:"center",gap:"8px",padding:"9px 12px",minHeight:"44px",background:s.enabled?tone+"10":"transparent",border:"none",cursor:s.enabled?"pointer":"default",opacity:s.enabled?1:.55}}>
              <span style={{fontSize:"13px",color:s.enabled?D.textPrimary:D.textSecondary}}><Icon name={SPORT_ICON[s.code] ?? "shirt"}/></span>
              <span style={{fontFamily:D.body,fontSize:"12px",fontWeight:s.enabled?600:400,color:s.enabled?D.textPrimary:D.textSecondary}}>{s.label}</span>
              <span style={{marginLeft:"auto",fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.1em",color:tone,background:tone+"16",border:`1px solid ${tone}30`,borderRadius:D.pill,padding:"2px 6px"}}>{b.text}</span>
            </button>);
          })}
        </div>
      )}
    </div>
  );
}

export { SPORT_ICON, SportSwitcher, useIsMobile };
