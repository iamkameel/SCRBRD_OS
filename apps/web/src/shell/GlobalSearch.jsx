import { useState, useEffect, useRef } from "react";
import { humanDay } from "../lib/format.js";
import { askStatsMagic } from "../lib/ai.js";
import { api, signedIn } from "../lib/api.js";
import { SCHOOLS_REGISTRY } from "../data/institution.js";
import { ROLES } from "../design/roles.js";
import { D, T } from "../design/tokens.js";
import { useRows } from "../lib/live.js";
import { navOff, useFeatures } from "../lib/features.js";
import { Icon } from "../ui/icons.jsx";
import { sidesLine } from "../lib/matchCentre.js";

// ══════════════════════════════════════════════════════
//  TOPBAR + GLOBAL SEARCH
// ══════════════════════════════════════════════════════
function GlobalSearch({ role, onNav, onClose }) {
  const [q, setQ] = useState("");
  const [aiMode, setAiMode] = useState(false);
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const inputRef = useRef(null);
  const panel = useRef(/** @type {HTMLDivElement | null} */ (null));

  // A modal: focus starts in the field, Tab stays inside, Escape closes from anywhere in it (it used to close only from
  // the field), and what opened it gets focus back (AppHeader's closeSearch) (I32).
  useEffect(()=>{
    inputRef.current?.focus();
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const f = [...panel.current.querySelectorAll("button:not([disabled]), input:not([disabled])")];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); /** @type {HTMLElement} */ (last).focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); /** @type {HTMLElement} */ (first).focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);

  // Schools are searched from the platform's own list (GET /api/schools: id and
  // name), not from the sample registry. The sample registry is the
  // demonstration's alone: signed in, a school that is not on the platform must
  // not appear as a result.
  const live = signedIn();
  const [liveSchools, setLiveSchools] = useState([]);
  useEffect(()=>{
    if (!live) return undefined;
    let off = false;
    api("/api/schools").then(r=>{ if (!off && r?.rows) setLiveSchools(r.rows); }).catch(()=>{});
    return ()=>{ off = true; };
  },[live]);

  // Search is a read like any other, and it used to be the widest hole in the
  // app: it matched every player, coach and staff member at every institution
  // regardless of who was searching. Scoped here, so a team coach finds their
  // own squad and a spectator finds nobody.
  const ALL_PLAYERS   = useRows("players", role);
  const ALL_MATCHES   = useRows("matches", role);
  const ALL_COMPS     = useRows("competitions", role);
  const COACH_ROWS    = useRows("coaches", role);
  const ALL_STAFF     = useRows("staff", role)
    .concat(COACH_ROWS.map(c=>({...c,role:"coach",name:c.name})));

  // A result or a quick link whose destination's module is switched off is
  // not offered (Kameel, 13 Nov 2026: switched off is hidden). Module only:
  // which rows come back is still the reads' answer.
  const { features } = useFeatures();
  const on = (/** @type {string} */ page) => !navOff(features, page);

  const results = q.length < 2 ? [] : [
    ...ALL_PLAYERS.filter(p=>p.name.toLowerCase().includes(q.toLowerCase())).slice(0,4).map(p=>({
      type:"player", icon:ROLES.player?.icon ?? "bat",
      label:p.name, sub:[p.role, p.team, p.schoolName].filter(Boolean).join(" · "),
      action:()=>{ onNav("profiles"); onClose(); },
    })),
    ...(on("staff") ? ALL_STAFF : []).filter(s=>s.name.toLowerCase().includes(q.toLowerCase())).slice(0,3).map(s=>({
      type:"staff", icon:"user",
      label:s.name, sub:[s.role, s.school].filter(Boolean).join(" · "),
      action:()=>{ onNav("staff"); onClose(); },
    })),
    ...ALL_MATCHES.filter(m=>`${m.homeTeam ?? ""} ${m.awayTeam ?? ""} ${m.venue ?? ""}`.toLowerCase().includes(q.toLowerCase())).slice(0,3).map(m=>({
      type:"match", icon:"stumps",
      label:sidesLine(m), sub:[m.date ? humanDay(m.date) : null, m.format, m.status].filter(Boolean).join(" · "),
      action:()=>{ onNav("matches"); onClose(); },
    })),
    ...(on("competitions") ? ALL_COMPS : []).filter(c=>c.name.toLowerCase().includes(q.toLowerCase())).slice(0,2).map(c=>({
      type:"competition", icon:"trophy",
      label:c.name, sub:c.format,
      action:()=>{ onNav("competitions"); onClose(); },
    })),
    // A school result is a line to read, not a button: there is no school page
    // to go to, and a control that only closed the box would do nothing.
    ...(live ? liveSchools : SCHOOLS_REGISTRY).filter(s=>s.name.toLowerCase().includes(q.toLowerCase())).slice(0,2).map(s=>({
      type:"school", icon:"school",
      label:s.name, sub:live ? "School on the platform" : `${s.city} · ${s.province}`,
    })),
  ];

  const statKeywords = ["average","strike rate","wickets","runs","economy","best","career","form","stats","vs","against","how many","who is","top scorer","best bowler"];
  const looksLikeStat = q.length > 8 && statKeywords.some(k=>q.toLowerCase().includes(k));

  const askGuru = async () => {
    if (!q.trim()) return;
    setAiLoading(true); setAiMode(true); setAiAnswer("");
    // Only the question goes. The data Stats-Magic answers from is built by the
    // service, from the read path, under THIS session — the browser used to
    // assemble it, which let the model be handed whatever the page held. So a
    // demonstration, which has no session, has no Stats-Magic either.
    if (!signedIn()) { setAiAnswer("Stats-Magic answers from your school's own data — sign in to ask."); setAiLoading(false); return; }
    try {
      // Goes to our own service, which holds the credential. The browser has
      // no API key — see apps/web/src/lib/ai.js and services/api/ai/.
      const answer = await askStatsMagic(q);
      setAiAnswer(answer || "No answer available.");
    } catch { setAiAnswer("Stats-Magic offline — check your connection."); }
    setAiLoading(false);
  };

  const typeColor = t => ({player:D.sky,staff:D.indigo,match:D.emerald,competition:D.amber,school:D.teal})[t]||D.textMuted;

  return (
    <div style={{position:"fixed",inset:0,zIndex:400,background:T.glass.scrim,backdropFilter:"blur(8px)",display:"flex",alignItems:"flex-start",justifyContent:"center",padding:"clamp(12px,10vh,80px) 16px 0"}}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label="Search" style={{width:"100%",maxWidth:"640px",maxHeight:"calc(100vh - 24px)",overflowY:"auto",borderRadius:D.xl,border:`1px solid ${D.borderMed}`,background:D.surf1,overflow:"hidden",boxShadow:T.elevation.xl}}>
        {/* Input row */}
        <div style={{display:"flex",alignItems:"center",gap:"10px",padding:"8px 8px 8px 16px",borderBottom:`1px solid ${D.border}`}}>
          <span style={{fontSize:"16px",color:D.textMuted}}><Icon name="search"/></span>
          <input ref={inputRef} value={q} onChange={e=>{setQ(e.target.value);setAiMode(false);setAiAnswer("");}} aria-label="Search, or ask Stats-Magic"
            onKeyDown={e=>{if(e.key==="Escape")onClose();if(e.key==="Enter")askGuru();}}
            placeholder="Search players, matches, staff… or ask Stats-Magic anything"
            style={{flex:1,minWidth:0,minHeight:"44px",padding:"0 12px",background:"transparent",border:`1px solid ${T.content.tertiary}`,borderRadius:D.md,fontFamily:D.body,fontSize:T.role.control.fontSize,color:D.textPrimary,}}/>
          {looksLikeStat&&!aiMode&&(
            <button onClick={askGuru} className="pressBtn" style={{display:"flex",alignItems:"center",gap:"5px",padding:"5px 12px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",background:`${D.violet}18`,border:`1px solid ${D.violet}44`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.violetText,whiteSpace:"nowrap"}}>
              ✦ Ask Stats-Magic
            </button>
          )}
          <button onClick={onClose} className="pressBtn" aria-label="Close search" style={{minWidth:"44px",minHeight:"44px",background:"none",border:"none",cursor:"pointer",color:D.textMuted,fontSize:"18px",lineHeight:1}}>×</button>
        </div>

        {/* AI Guru answer */}
        {aiMode&&(
          <div style={{padding:"14px 16px",borderBottom:`1px solid ${D.border}`,background:`${D.violet}0a`}}>
            <div style={{display:"flex",alignItems:"center",gap:"8px",marginBottom:"8px"}}>
              <span style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.violetText,letterSpacing:"0.06em"}}>✦ STATS-MAGIC</span>
              {aiLoading&&<span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>thinking…</span>}
            </div>
            {aiLoading
              ? <div style={{display:"flex",gap:"4px"}}>{[0,1,2].map(i=><div key={i} style={{width:"6px",height:"6px",borderRadius:"50%",background:D.violet,opacity:0.5,animation:`pulse 1s ${i*0.2}s infinite`}}/>)}</div>
              : <div style={{fontFamily:D.body,fontSize:"13px",color:D.textSecondary,lineHeight:1.6}}>{aiAnswer}</div>
            }
          </div>
        )}

        {/* Search results */}
        {!aiMode&&results.length>0&&(
          <div style={{maxHeight:"360px",overflowY:"auto"}}>
            {results.map((r,i)=>{
              const Row = r.action ? "button" : "div";
              return (
              <Row key={i} data-testid={`search-${r.type}`} {...(r.action ? {onClick:r.action, className:"pressBtn"} : {})} style={{width:"100%",display:"flex",alignItems:"center",gap:"12px",padding:"10px 16px",minHeight:"44px",background:"transparent",border:"none",cursor:r.action?"pointer":"default",textAlign:"left",borderBottom:`1px solid ${D.border}44`}}>
                <div style={{width:"28px",height:"28px",borderRadius:D.md,background:`${typeColor(r.type)}18`,border:`1px solid ${typeColor(r.type)}33`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:"13px",flexShrink:0,color:typeColor(r.type)}}><Icon name={r.icon}/></div>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontFamily:D.body,fontSize:"13px",fontWeight:600,color:D.textPrimary}}>{r.label}</div>
                  <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,textTransform:"uppercase",letterSpacing:"0.04em"}}>{r.sub}</div>
                </div>
                <span style={{padding:"2px 7px",borderRadius:D.pill,background:`${typeColor(r.type)}14`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:typeColor(r.type),textTransform:"uppercase",letterSpacing:"0.06em"}}>{r.type}</span>
              </Row>
              );
            })}
          </div>
        )}

        {/* Empty / hint state */}
        {!aiMode&&q.length<2&&(
          <div style={{padding:"20px 16px"}}>
            <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:D.textMuted,marginBottom:"12px"}}>Quick Access</div>
            <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
              {[["bat","Players","profiles"],["chart-column","Analytics","analytics"],["trophy","Competitions","competitions"],["calendar","Calendar","calendar"],["ground","Fields","fields"]].filter(([,,p])=>on(p)).map(([ic,l,p])=>(
                <button key={p} onClick={()=>{onNav(p);onClose();}} className="pressBtn" style={{display:"inline-flex",alignItems:"center",gap:"5px",padding:"6px 12px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",background:D.surf2,border:`1px solid ${D.border}`,fontFamily:D.head,fontSize:"12px",color:D.textMuted}}><Icon name={ic}/>{l}</button>
              ))}
            </div>
            <div style={{marginTop:"14px",padding:"10px 14px",borderRadius:D.md,background:`${D.violet}08`,border:`1px solid ${D.violet}22`}}>
              <span style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.violetText}}>✦ Stats-Magic tip: </span>
              <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Try "What is James Whitfield's strike rate?" or "Who are the top bowlers this season?"</span>
            </div>
          </div>
        )}

        {/* No results */}
        {!aiMode&&q.length>=2&&results.length===0&&(
          <div style={{padding:"24px 16px",textAlign:"center"}}>
            <div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted,marginBottom:"10px"}}>No results for "{q}"</div>
            <button onClick={askGuru} className="pressBtn" style={{padding:"8px 18px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",background:`${D.violet}18`,border:`1px solid ${D.violet}44`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.violetText}}>✦ Ask Stats-Magic instead</button>
          </div>
        )}

        {/* Footer */}
        <div style={{padding:"8px 16px",borderTop:`1px solid ${D.border}`,display:"flex",alignItems:"center",flexWrap:"wrap",gap:"4px 12px"}}>
          <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>↵ Enter to ask Stats-Magic</span>
          <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>Esc to close</span>
          <span style={{marginLeft:"auto",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.violetText}}>✦ Stats-Magic powered by Claude</span>
        </div>
      </div>
    </div>
  );
}

export { GlobalSearch };
