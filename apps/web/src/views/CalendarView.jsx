
import { PAST_WORDS, kindOf, pastOf } from "../lib/matchDay.js";
import { useState } from "react";
import { D, T, inkOn, px, textOn } from "../design/tokens.js";
import { dateStr, humanWhen, today } from "../lib/format.js";
import { Badge, Btn, Card, EmptyState, ReadState } from "../ui/primitives.jsx";
import { askArrange } from "../lib/arrangeNav.js";
import { WeatherChip } from "./shared.jsx";
import { useLive, useWeather } from "../lib/live.js";
import { combineReads, isModuleOff } from "../lib/readState.js";
import { isOff, useFeatures } from "../lib/features.js";
import { Icon } from "../ui/icons.jsx";
import { sidesOf } from "../lib/matchCentre.js";
import { holdsCapability } from "../rbac/index.js";
import { navigate } from "../lib/route.js";
import { appPath } from "../lib/matchTabs.js";
import { AGENDA_QUERY } from "../lib/agenda.js";
import { useMedia } from "../ui/useMedia.js";
import { WeekAgenda } from "./agenda/WeekAgenda.jsx";
import { PageBand } from "../ui/pageBand.jsx";
import { sessionTypeWord } from "../lib/words.js";

// ══════════════════════════════════════════════════════
//  ANALYTICS VIEW
// ══════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════
//  FIXTURE CALENDAR VIEW
// ══════════════════════════════════════════════════════
function CalendarView({ role, onNav }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  // Retry bumps the nonce both reads share: the same reads, the same role.
  const [nonce, setNonce] = useState(0);
  const matchesRead = useLive("matches", role, nonce);
  const trainingRead = useLive("training", role, nonce);
  const MATCHES = matchesRead.rows;
  const TRAINING_SESSIONS = trainingRead.rows;
  // Training switched off for this person is hidden: no Training in the legend (Kameel, 13 Nov 2026).
  const { features } = useFeatures();
  const trainingOff = isOff(features, "training") || isModuleOff(trainingRead);
  const WEATHER = useWeather(role, nonce);
  // "No events on this day" is only said of a calendar that was read. A read
  // that failed, is refused or is still coming says that instead; one of the two
  // failing says the calendar is incomplete (GA-I08).
  const calendarRead = combineReads([
    { what: "the fixtures", read: matchesRead },
    { what: "the training sessions", read: trainingRead },
  ]);
  const calendarOk = calendarRead.state === "ok" || calendarRead.state === "empty";
  const [monthOffset, setMonthOffset] = useState(0);
  const [selDay,      setSelDay]      = useState(null);
  // Redesign slice 24a: under 600 wide the calendar opens as the week agenda; above it the month grid stays,
  // with a "Week / Month" switch. Seven columns of dots at 390 is no calendar.
  const phone = useMedia(AGENDA_QUERY);
  const [wideView, setWideView] = useState(/** @type {"month" | "week"} */ ("month"));
  const view = phone ? "week" : wideView;
  // A fixture opens at its own address in the Match Centre (CRI-1.3), which reads the address when it mounts.
  const openMatch = (m) => { navigate(appPath(m.id)); onNav?.("matches"); };
  const arrange = holdsCapability(role, "fixture.create") && onNav
    ? { label: "Arrange a fixture", onClick: () => onNav("matches"), testid: "agenda-arrange" } : null;
  // The band's line: the next fixture of those read, by its day.
  const next = MATCHES.filter((m) => kindOf(m) === "upcoming").sort((a, b) => `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`))[0];
  const band = (action) => (
    <PageBand picture="calendar" title="Calendar" line={next ? `Next: ${humanWhen(next.date, null)}` : null} action={action}/>
  );
  const switcher = !phone && (
    <div role="group" aria-label="Show the week or the month" data-testid="calendar-view-switch" style={{display:"inline-flex",gap:"4px"}}>
      {[["week","Week"],["month","Month"]].map(([k,l])=>(
        <button key={k} type="button" aria-pressed={wideView===k} onClick={()=>setWideView(k)} data-testid={`calendar-view-${k}`} className="pressBtn os-state"
          style={{minHeight:px(T.floor.target),minWidth:px(T.floor.target),padding:"0 14px",borderRadius:D.pill,cursor:"pointer",
            border:`1px solid ${wideView===k?T.content.primary:T.line.normal}`,background:wideView===k?T.surface.interactive:"transparent",
            color:T.content.primary,...T.role.control,fontWeight:wideView===k?700:500}}>{l}</button>
      ))}
    </div>
  );

  const base = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const year  = base.getFullYear();
  const month = base.getMonth();
  const monthName = base.toLocaleString("en-ZA", { month:"long", year:"numeric" });

  const firstDow = new Date(year, month, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Bucket matches + sessions by date string
  const byDate = {};
  MATCHES.forEach(m => {
    if (!byDate[m.date]) byDate[m.date] = [];
    // By the day, not the record (lib/matchDay.js): one whose day has gone by is completed, and says what became of it.
    const past = pastOf(m), kind = kindOf(m);
    byDate[m.date].push({ ...m, kind:"match", shown: kind==="completed" ? "complete" : m.status,
      said: past ? PAST_WORDS[past].state : m.calledOff ? "called off" : kind==="completed" ? "completed" : m.status });
  });
  TRAINING_SESSIONS.filter(s => !s.cancelled).forEach(s => {
    if (!byDate[s.date]) byDate[s.date] = [];
    byDate[s.date].push({ kind:"session", ...s });
  });

  const cellDate = n => `${year}-${String(month+1).padStart(2,"0")}-${String(n).padStart(2,"0")}`;
  const todayStr = dateStr(today);

  const EventDot = ({ kind, status, type }) => {
    const col = kind==="match"
      ? (status==="live"?D.emerald:status==="complete"?D.textMuted:D.sky)
      : (type==="fitness"?D.amber:type==="batting"?D.sky:type==="skills"?D.violet:D.emerald);
    return <div style={{ width:6, height:6, borderRadius:"50%", background:col, flexShrink:0 }}/>;
  };

  const selEvents = selDay ? (byDate[selDay] || []) : [];

  // Read, and nothing at all on it: say so once, not an empty week under "Earlier" and "Later".
  if (calendarOk && MATCHES.length === 0 && (trainingOff || TRAINING_SESSIONS.length === 0)) {
    return (
      <div className="os-page" data-testid="calendar" data-view={view}>
        {band(null)}
        <Card data-testid="calendar-empty">
          <EmptyState title="Nothing on the calendar yet."
            sub={trainingOff ? "Matches show here when the school office or the director of sport arranges them."
              : "Matches show here when the school office or the director of sport arranges them, and training when a coach plans it."}
            action={arrange && <Btn onClick={() => { askArrange(); arrange.onClick(); }} data-testid={arrange.testid}>{arrange.label}</Btn>}/>
        </Card>
      </div>
    );
  }

  if (view === "week") {
    return (
      <div className="os-page" data-testid="calendar" data-view="week">
        {band(arrange && <Btn onClick={arrange.onClick} data-testid={arrange.testid}>{arrange.label}</Btn>)}
        {switcher && <div style={{marginBottom:"14px"}}>{switcher}</div>}
        {!calendarOk&&<Card sx={{marginBottom:"16px"}}><ReadState read={calendarRead} icon="calendar" testId="calendar-read-state" onRetry={()=>setNonce(n=>n+1)}/></Card>}
        <WeekAgenda matches={MATCHES} training={trainingOff ? [] : TRAINING_SESSIONS} onOpenMatch={openMatch}/>
      </div>
    );
  }

  return (
    <div className="os-page" data-testid="calendar" data-view="month">
      {band(null)}
          <div style={{display:"flex",gap:"8px",alignItems:"center",flexWrap:"wrap",marginBottom:"14px"}}>
            {switcher}
            {/* §3.5: each of the three is 44 × 44 at the least (T.floor.target); they were 31×28 and 63×28. */}
            <button type="button" onClick={()=>setMonthOffset(o=>o-1)} className="pressBtn" aria-label="Previous month" style={{background:D.surf2,border:`1px solid ${D.border}`,borderRadius:D.md,minWidth:px(T.floor.target),minHeight:px(T.floor.target),padding:"0 12px",cursor:"pointer",color:D.textSecondary,fontSize:"14px"}}>‹</button>
            <span style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary,minWidth:"160px",textAlign:"center"}}>{monthName}</span>
            <button type="button" onClick={()=>setMonthOffset(o=>o+1)} className="pressBtn" aria-label="Next month" style={{background:D.surf2,border:`1px solid ${D.border}`,borderRadius:D.md,minWidth:px(T.floor.target),minHeight:px(T.floor.target),padding:"0 12px",cursor:"pointer",color:D.textSecondary,fontSize:"14px"}}>›</button>
            <button type="button" onClick={()=>setMonthOffset(0)} className="pressBtn" style={{background:D.surf2,border:`1px solid ${D.border}`,borderRadius:D.pill,minHeight:px(T.floor.target),minWidth:px(T.floor.target),padding:"0 14px",cursor:"pointer",color:D.textMuted,fontFamily:D.body,fontSize:"12px"}}>Today</button>
          </div>


      {!calendarOk&&<Card sx={{marginBottom:"16px"}}><ReadState read={calendarRead} icon="calendar" testId="calendar-read-state" onRetry={()=>setNonce(n=>n+1)}/></Card>}

      {/* Legend */}
      <div style={{display:"flex",gap:"14px",marginBottom:"16px",flexWrap:"wrap"}}>
        {[["Match – Live",D.emerald],["Match – Upcoming",D.sky],["Match – Complete",D.textMuted],["Training",D.violet]].filter(([l])=>!(trainingOff&&l==="Training")).map(([l,c])=>(
          <div key={l} style={{display:"flex",alignItems:"center",gap:"6px"}}>
            <div style={{width:8,height:8,borderRadius:"50%",background:c}}/>
            <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{l}</span>
          </div>
        ))}
      </div>

      <div style={{display:"grid",gridTemplateColumns:selDay?"var(--g-side-r,1fr 300px)":"1fr",gap:"16px",alignItems:"start"}}>
        <Card sx={{padding:"0",overflow:"hidden"}}>
          {/* Day headers */}
          <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",background:D.surf2,borderBottom:`1px solid ${D.border}`}}>
            {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(d=>(
              <div key={d} style={{padding:"10px 4px",textAlign:"center",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.06em"}}>{d}</div>
            ))}
          </div>
          {/* Calendar grid */}
          <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)"}}>
            {/* Leading blanks */}
            {Array.from({length:firstDow}).map((_,i)=>(
              <div key={`b${i}`} style={{minHeight:"80px",borderRight:`1px solid ${D.border}`,borderBottom:`1px solid ${D.border}`,background:D.surf2+"44"}}/>
            ))}
            {/* Day cells */}
            {Array.from({length:daysInMonth},(_,i)=>i+1).map(day=>{
              const ds = cellDate(day);
              const events = byDate[ds] || [];
              const isToday = ds === todayStr;
              const isSel   = ds === selDay;
              const hasLive = events.some(e=>e.shown==="live");
              return (
                <div key={day} onClick={()=>setSelDay(isSel?null:ds)}
                  style={{
                    minHeight:"80px", padding:"6px", cursor:events.length?"pointer":"default",
                    borderRight:`1px solid ${D.border}`, borderBottom:`1px solid ${D.border}`,
                    background: isSel ? D.chosen : hasLive ? D.emerald+"06" : "transparent",
                    transition:"background .15s",
                  }}>
                  <div style={{
                    width:"22px", height:"22px", borderRadius:"50%",
                    background: isToday ? D.gradMain : "transparent",
                    display:"flex", alignItems:"center", justifyContent:"center", marginBottom:"4px",
                  }}>
                    <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:isToday?700:400,color:isToday?D.actInk:D.textSecondary}}>{day}</span>
                  </div>
                  <div style={{display:"flex",flexDirection:"column",gap:"2px"}}>
                    {events.slice(0,3).map((ev,i)=>{
                      const col = ev.kind==="match"
                        ? (ev.shown==="live"?D.emerald:ev.shown==="complete"?D.textMuted:D.sky)
                        : D.violet;
                      const label = ev.kind==="match"
                        ? ev.awayTeam.split(" ").slice(-2).join(" ")
                        : ev.title;
                      return (
                        <div key={i} style={{
                          padding:"1px 5px", borderRadius:"3px",
                          background:col+"20", border:`1px solid ${col}30`,
                          display:"flex", alignItems:"center", gap:"3px",
                        }}>
                          <div style={{width:4,height:4,borderRadius:"50%",background:col,flexShrink:0}}/>
                          <span style={{fontFamily:D.body,fontSize:"12px",color:col,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:"68px"}}>{label}</span>
                        </div>
                      );
                    })}
                    {events.length>3&&<span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>+{events.length-3} more</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Day detail panel */}
        {selDay&&(
          <Card sx={{padding:"16px",position:"sticky",top:"16px"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"14px"}}>
              <div>
                <div style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary}}>
                  {new Date(selDay+"T12:00").toLocaleDateString("en-ZA",{weekday:"long",day:"numeric",month:"long"})}
                </div>
                <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{selEvents.length} event{selEvents.length!==1?"s":""}</div>
              </div>
              <button onClick={()=>setSelDay(null)} style={{background:"none",border:"none",cursor:"pointer",color:D.textMuted,fontSize:"16px"}}>✕</button>
            </div>
            {selEvents.length===0&&calendarOk&&(
              <div style={{textAlign:"center",padding:"24px",color:D.textMuted,fontFamily:D.body,fontSize:"12px"}}>No events on this day.</div>
            )}
            {selEvents.map((ev,i)=>{
              if (ev.kind==="match") {
                const w = WEATHER[ev.id];
                return (
                  <div key={i} style={{marginBottom:"12px",padding:"12px",background:ev.shown==="live"?D.emerald+"0a":D.surf2,borderRadius:D.md,border:`1px solid ${ev.shown==="live"?D.emerald+"33":D.border}`}}>
                    <div style={{display:"flex",gap:"6px",marginBottom:"8px",flexWrap:"wrap"}}>
                      <Badge color={ev.shown==="live"?D.emerald:ev.shown==="complete"?D.textMuted:D.sky}>{ev.said}</Badge>
                      <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}><Icon name="stumps"/> Match</span>
                    </div>
                    <div style={{fontFamily:D.body,fontSize:"13px",fontWeight:600,color:D.textPrimary,marginBottom:"3px"}}>{sidesOf(ev).home.full}</div>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"3px"}}>v {sidesOf(ev).away.full}</div>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"8px"}}><Icon name="map-pin"/> {ev.venue}</div>
                    {w&&<WeatherChip w={w} status={ev.status} compact/>}
                    {ev.transport?.bus&&(
                      <div style={{marginTop:"6px",fontFamily:D.mono,fontSize:"12px",color:textOn(D.lime)}}><Icon name="bus"/> Bus {ev.transport.depart}</div>
                    )}
                  </div>
                );
              }
              const typeCol = ev.type==="batting"?D.sky:ev.type==="bowling"||ev.type==="skills"?D.violet:ev.type==="fitness"?D.amber:D.emerald;
              return (
                <div key={i} style={{marginBottom:"12px",padding:"12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${typeCol}22`}}>
                  <div style={{display:"flex",gap:"6px",marginBottom:"6px"}}>
                    <Badge color={typeCol}>{sessionTypeWord(ev.type)}</Badge>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}><Icon name="dumbbell"/> Training</span>
                  </div>
                  <div style={{fontFamily:D.body,fontSize:"13px",fontWeight:600,color:D.textPrimary,marginBottom:"3px"}}>{ev.title}</div>
                  <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{ev.team} · {ev.time} · {ev.duration}min</div>
                  <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}><Icon name="map-pin"/> {ev.venue}</div>
                </div>
              );
            })}
          </Card>
        )}
      </div>
    </div>
  );
}

export { CalendarView };
