import { useState, useEffect, useRef } from "react";
import { humanDay } from "../lib/format.js";
import { askStatsMagic } from "../lib/ai.js";
import { api, signedIn } from "../lib/api.js";
import { SCHOOLS_REGISTRY } from "../data/institution.js";
import { ROLES } from "../design/roles.js";
import { D, T } from "../design/tokens.js";
import { usePlayersWithCareer, useRows } from "../lib/live.js";
import { questionsFor } from "../lib/firstDoors.js";
import { showsRankings } from "../lib/seasonAwards.js";
import { heldRoles, navOff, useFeatures, useNav } from "../lib/features.js";
import { Icon } from "../ui/icons.jsx";
import { sidesLine } from "../lib/matchCentre.js";
import { teamId, thingPath } from "../lib/things.js";
import { useBackCloses } from "../lib/steps.js";
import { requestCompetition } from "../lib/competitionNav.js";
import { capped, dateWords, rankFound, searchable, sideSearchName, typePlural } from "../lib/search.js";

// ══════════════════════════════════════════════════════
//  TOPBAR + GLOBAL SEARCH
// ══════════════════════════════════════════════════════
/**
 * The header's search (Kameel, 17 Dec 2026: search that finds the right thing). Each result opens the thing itself
 * (that boy's profile, that fixture, that side, that ground, that competition, that member of staff) through
 * `onOpen(kind, id)`, the shell's own way in (App.jsx openFound: the address, then the screen). The matching and the
 * ranking are lib/search.js. A combobox over a listbox: the arrow keys move through the results, Enter opens the one
 * chosen, the top result unless another was chosen, and with nothing to open asks Stats-Magic as before.
 * @param {{ role: string, onNav: (page: string, section?: string | null) => void, onClose: () => void,
 *           onOpen?: ((kind: "players" | "teams" | "grounds" | "matches" | "competitions" | "staff", id: string) => void) | null }} props
 */
function GlobalSearch({ role, onNav, onClose, onOpen = null }) {
  const [q, setQ] = useState("");
  // The option the arrow keys have chosen, by its place among the ones that open; the first unless moved.
  const [cursor, setCursor] = useState(0);
  // The types shown whole after "Show all".
  const [whole, setWhole] = useState(/** @type {string[]} */ ([]));
  const [aiMode, setAiMode] = useState(false);
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const inputRef = useRef(null);
  const panel = useRef(/** @type {HTMLDivElement | null} */ (null));
  useBackCloses(true, onClose);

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
  const ALL_PLAYERS   = usePlayersWithCareer(role);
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
  // A result opens only onto a screen this person's menu reaches (the menu they hold, narrowed by module: useNav),
  // as an address does (lib/things.js: an address decides nothing). Anything else stays a line to read.
  const reach = useNav(role);
  const opens = (/** @type {string} */ page) => !!onOpen && reach.includes(page);
  // The grounds are the Fields screen's own read, asked only by a reader whose menu has Fields: the same rows, the
  // same scope, and no read at all for anybody else (a null resource is never asked, lib/live.js useLive).
  const ALL_GROUNDS   = useRows(opens("fields") ? "grounds" : null, role);

  /** @param {"players" | "teams" | "grounds" | "matches" | "competitions" | "staff"} kind @param {string} id */
  const go = (kind, id) => () => { onClose(); onOpen?.(kind, id); };
  const compName = (/** @type {any} */ m) => {
    const id = m.competitionId ?? m.competition;
    return ALL_COMPS.find((c) => c.id === id)?.name ?? null;
  };
  // A side is searchable where the reader reads its boys: the sides of the players read, nothing wider. Only a side
  // with an address (lib/things.js) is offered: the demonstration's schools have codes, not ids, and so no side page.
  /** @type {Map<string, { id: string, name: string, code: string }>} */
  const sides = new Map();
  for (const p of ALL_PLAYERS) {
    if (!p.team || !p.school) continue;
    const id = teamId(p.school, p.team);
    if (!sides.has(id) && thingPath("teams", id)) sides.set(id, { id, name: sideSearchName(p.schoolName, p.team), code: p.team });
  }
  const UUIDISH = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

  const items = [
    ...ALL_PLAYERS.map((p, i) => ({
      key: `player-${i}`, type: "player", icon: ROLES.player?.icon ?? "bat",
      name: p.name, sub: [p.role, p.team, p.schoolName].filter(Boolean).join(" · "),
      open: opens("profiles") && p.id ? go("players", p.id) : null,
    })),
    ...(opens("squad") ? [...sides.values()] : []).map((t, i) => ({
      key: `team-${i}`, type: "team", icon: "users",
      name: t.name, other: [t.code], sub: "Side",
      open: go("teams", t.id),
    })),
    ...(on("staff") ? ALL_STAFF : []).map((st, i) => ({
      key: `staff-${i}`, type: "staff", icon: "user",
      name: st.name, sub: [st.role, UUIDISH.test(String(st.school ?? "")) ? null : st.school].filter(Boolean).join(" · "),
      open: opens("profiles") && st.id ? go("staff", st.id) : null,
    })),
    ...ALL_MATCHES.map((m, i) => ({
      key: `match-${i}`, type: "match", icon: "stumps",
      name: sidesLine(m), other: [m.homeTeam, m.awayTeam, m.venue, dateWords(m.date), compName(m)],
      sub: [m.date ? humanDay(m.date) : null, m.format, m.status].filter(Boolean).join(" · "),
      open: opens("matches") && m.id ? go("matches", m.id) : null,
    })),
    ...(on("competitions") ? ALL_COMPS : []).map((c, i) => ({
      key: `competition-${i}`, type: "competition", icon: "trophy",
      name: c.name, sub: c.format,
      open: opens("competitions") && c.id ? () => { requestCompetition(c.id); go("competitions", c.id)(); } : null,
    })),
    ...ALL_GROUNDS.map((g, i) => ({
      key: `ground-${i}`, type: "ground", icon: "ground",
      name: g.name, other: [g.shortName], sub: "Ground",
      open: thingPath("grounds", g.id) ? go("grounds", g.id) : null,
    })),
    // A school result is a line to read, not a button: there is no school page
    // to go to, and a control that only closed the box would do nothing.
    ...(live ? liveSchools : SCHOOLS_REGISTRY).map((sc, i) => ({
      key: `school-${i}`, type: "school", icon: "school",
      name: sc.name, sub: live ? "School on the platform" : `${sc.city} · ${sc.province}`,
      open: null,
    })),
  ];
  const ranked = rankFound(q, items);
  const { shown: results, more } = capped(ranked, whole);
  // The rows of the list: the results, then a "Show all" for each type held back. Those that open are the ones the
  // arrow keys move through; Enter opens the chosen one, the first unless another was chosen.
  const rows = [
    ...results,
    ...more.map((m) => ({ key: `more-${m.type}`, type: m.type, more: true, name: `Show all ${m.total} ${typePlural(m.type)}`,
      open: () => { setWhole((w) => [...w, m.type]); setCursor(0); inputRef.current?.focus(); } })),
  ];
  const choosable = rows.filter((r) => r.open);
  const chosen = choosable.length ? choosable[Math.min(cursor, choosable.length - 1)] : null;
  const optId = (/** @type {{ key: string }} */ r) => `search-opt-${r.key}`;
  useEffect(() => {
    if (chosen) document.getElementById(optId(chosen))?.scrollIntoView({ block: "nearest" });
  }, [chosen?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // The questions offered are ones this reader's own rows answer; none, and nothing is offered.
  const tries = questionsFor({ players: ALL_PLAYERS, matches: ALL_MATCHES, ranks: showsRankings(heldRoles(role)) });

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

  const typeColor = t => ({player:D.sky,team:D.violet,staff:D.indigo,match:D.emerald,competition:D.amber,ground:D.emerald,school:D.teal})[t]||D.textMuted;
  // The arrow keys move through what opens; Enter opens the one chosen, or with nothing to open asks Stats-Magic.
  const onKeyDown = (/** @type {import("react").KeyboardEvent<HTMLInputElement>} */ e) => {
    if (e.key === "Escape") { onClose(); return; }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && choosable.length && !aiMode) {
      e.preventDefault();
      const at = Math.min(cursor, choosable.length - 1);
      setCursor((at + (e.key === "ArrowDown" ? 1 : choosable.length - 1)) % choosable.length);
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (chosen && !aiMode) chosen.open?.();
    else askGuru();
  };
  const listed = !aiMode && rows.length > 0;

  return (
    <div style={{position:"fixed",inset:0,zIndex:400,background:T.glass.scrim,backdropFilter:"blur(8px)",display:"flex",alignItems:"flex-start",justifyContent:"center",padding:"clamp(12px,10vh,80px) 16px 0"}}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label="Search" style={{width:"100%",maxWidth:"640px",maxHeight:"calc(100vh - 24px)",overflowY:"auto",borderRadius:D.xl,border:`1px solid ${D.borderMed}`,background:D.surf1,overflow:"hidden",boxShadow:T.elevation.xl}}>
        {/* Input row */}
        <div style={{display:"flex",alignItems:"center",gap:"10px",padding:"8px 8px 8px 16px",borderBottom:`1px solid ${D.border}`}}>
          <span style={{fontSize:"16px",color:D.textMuted}}><Icon name="search"/></span>
          <input ref={inputRef} value={q} onChange={e=>{setQ(e.target.value);setCursor(0);setWhole([]);setAiMode(false);setAiAnswer("");}} aria-label="Search, or ask Stats-Magic"
            role="combobox" aria-autocomplete="list" aria-expanded={listed} aria-controls="search-results"
            aria-activedescendant={listed && chosen ? optId(chosen) : undefined}
            onKeyDown={onKeyDown}
            placeholder="Search players, matches, staff… or ask Stats-Magic anything"
            style={{flex:1,minWidth:0,minHeight:"44px",padding:"0 12px",background:"transparent",border:`1px solid ${T.content.tertiary}`,borderRadius:D.md,fontFamily:D.body,fontSize:T.role.control.fontSize,color:D.textPrimary,}}/>
          {looksLikeStat&&!aiMode&&(
            <button onClick={askGuru} className="pressBtn" style={{display:"flex",alignItems:"center",gap:"5px",padding:"5px 12px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",background:`${T.brand.lime}18`,border:`1px solid ${T.brand.lime}44`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:T.brand.accentText,whiteSpace:"nowrap"}}>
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

        {/* Search results: one list, best first (lib/search.js). A row that opens is an option the arrow keys reach;
            a school, with no page to open, is a line to read, and is passed over. */}
        <div role="status" className="sr-only">{!aiMode && searchable(q) ? (ranked.length ? `${ranked.length} result${ranked.length === 1 ? "" : "s"}` : "No results") : ""}</div>
        {listed&&(
          <div id="search-results" role="listbox" aria-label="Results" data-testid="search-results" style={{maxHeight:"360px",overflowY:"auto"}}>
            {rows.map((r)=>{
              const active = chosen?.key === r.key;
              const tone = typeColor(r.type);
              if (r.more) return (
                <div key={r.key} id={optId(r)} role="option" aria-selected={active} data-testid={`search-more-${r.type}`}
                  onMouseDown={e=>e.preventDefault()} onClick={r.open} className="pressBtn"
                  style={{display:"flex",alignItems:"center",padding:"10px 16px",minHeight:"44px",boxSizing:"border-box",cursor:"pointer",
                    background:active?D.surf2:"transparent",borderBottom:`1px solid ${D.border}44`,boxShadow:active?`inset 3px 0 0 ${tone}`:"none",
                    fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textSecondary}}>
                  {r.name}
                </div>
              );
              return (
              <div key={r.key} id={optId(r)} role="option" aria-selected={active} aria-disabled={r.open ? undefined : "true"}
                data-testid={`search-${r.type}`} data-active={active ? "true" : undefined}
                onMouseDown={e=>e.preventDefault()} onClick={r.open ?? undefined} className={r.open ? "pressBtn" : undefined}
                style={{width:"100%",boxSizing:"border-box",display:"flex",alignItems:"center",gap:"12px",padding:"10px 16px",minHeight:"44px",
                  background:active?D.surf2:"transparent",cursor:r.open?"pointer":"default",textAlign:"left",borderBottom:`1px solid ${D.border}44`,
                  boxShadow:active?`inset 3px 0 0 ${tone}`:"none"}}>
                <div aria-hidden="true" style={{width:"28px",height:"28px",borderRadius:D.md,background:`${tone}18`,border:`1px solid ${tone}33`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:"13px",flexShrink:0,color:tone}}><Icon name={r.icon}/></div>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontFamily:D.body,fontSize:"13px",fontWeight:600,color:D.textPrimary,overflowWrap:"anywhere"}}>{r.name}</div>
                  {r.sub&&<div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,textTransform:"uppercase",letterSpacing:"0.04em",overflowWrap:"anywhere"}}>{r.sub}</div>}
                </div>
                <span style={{padding:"2px 7px",borderRadius:D.pill,background:`${tone}14`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:tone,textTransform:"uppercase",letterSpacing:"0.06em",flexShrink:0}}>{r.type}</span>
              </div>
              );
            })}
          </div>
        )}

        {/* Empty / hint state */}
        {!aiMode&&!searchable(q)&&(
          <div style={{padding:"20px 16px"}}>
            <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:D.textMuted,marginBottom:"12px"}}>Quick Access</div>
            <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
              {[["bat","Players","profiles"],["chart-column","Analytics","analytics"],["trophy","Competitions","competitions"],["calendar","Calendar","calendar"],["ground","Fields","fields"]].filter(([,,p])=>reach.includes(p)).map(([ic,l,p])=>(
                <button key={p} onClick={()=>{onNav(p);onClose();}} className="pressBtn" style={{display:"inline-flex",alignItems:"center",gap:"5px",padding:"6px 12px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",background:D.surf2,border:`1px solid ${D.border}`,fontFamily:D.head,fontSize:"12px",color:D.textMuted}}><Icon name={ic}/>{l}</button>
              ))}
            </div>
            {tries.length>0&&(
              <div data-testid="search-tip" style={{marginTop:"14px",padding:"10px 14px",borderRadius:D.md,background:`${D.violet}08`,border:`1px solid ${D.violet}22`}}>
                <span style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.violetText}}>✦ Stats-Magic tip: </span>
                <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Try {tries.map((t)=>`"${t}"`).join(" or ")}</span>
              </div>
            )}
          </div>
        )}

        {/* No results */}
        {!aiMode&&searchable(q)&&rows.length===0&&(
          <div style={{padding:"24px 16px",textAlign:"center"}}>
            <div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted,marginBottom:"10px"}}>No results for "{q}"</div>
            <button onClick={askGuru} className="pressBtn" style={{padding:"8px 18px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",background:`${T.brand.lime}18`,border:`1px solid ${T.brand.lime}44`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:T.brand.accentText}}>✦ Ask Stats-Magic instead</button>
          </div>
        )}

        {/* Footer */}
        <div style={{padding:"8px 16px",borderTop:`1px solid ${D.border}`,display:"flex",alignItems:"center",flexWrap:"wrap",gap:"4px 12px"}}>
          <span data-testid="search-enter-says" style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{chosen && !aiMode ? "↵ Enter to open · ↑↓ to choose" : "↵ Enter to ask Stats-Magic"}</span>
          <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>Esc to close</span>
          <span style={{marginLeft:"auto",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.violetText}}>✦ Stats-Magic powered by Claude</span>
        </div>
      </div>
    </div>
  );
}

export { GlobalSearch };
