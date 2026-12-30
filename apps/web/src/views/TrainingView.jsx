import { NEEDED, isCovered } from "../lib/secondStep.js";
import { drillColor, drillWord } from "../lib/playingRole.js";
import { Fragment, useState } from "react";
import { holdsCapability } from "../rbac/index.js";
import { holdsAsHeld, onlyAsParentOf } from "../lib/held.js";
import { signedIn } from "../lib/api.js";
import { PlanList, PlanEditor, RegisterSheet } from "./training/PlanRegister.jsx";
import { ChangeSession } from "./training/ChangeSession.jsx";
import { D, T, px, textOn } from "../design/tokens.js";
import { dateStr, humanDay, humanWhen, today } from "../lib/format.js";
import { Avatar, Badge, Btn, Card, EmptyState, Input, Modal, Pill, ReadState, Select } from "../ui/primitives.jsx";
import { PageBand } from "../ui/pageBand.jsx";
import { useLive, useRows } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { api } from "../lib/api.js";
import { profile, schoolsWhere } from "../lib/session.js";
import { useSideChoices } from "../lib/useSides.js";
import { Icon } from "../ui/icons.jsx";
import { LoadChip, LoadSentence } from "../ui/loadChip.jsx";
import { LOAD_NEEDS_STATUS, loadMarks, mayReadStatus, restrictedWords, trainingLoadOrder } from "../lib/loadChip.js";
import { sessionTypeWord } from "../lib/words.js";

// ══════════════════════════════════════════════════════
//  TRAINING VIEW (Stitch slice 33)
//
//  Three parts: Schedule, Drills and Register. The Register part is drawn for
//  a reader who may take one (team.training.run) or who was sent a register
//  at all; a parent, sent none, has Schedule and Drills. A bowler's load is
//  DD-19's chip (ui/loadChip.jsx): the server's word, never a ratio or a
//  figure out of a limit.
// ══════════════════════════════════════════════════════
function TrainingView({ role }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const [sessionNonce, setSessionNonce] = useState(0);
  const COACHES = useRows("coaches", role);
  const GROUNDS = useRows("grounds", role);   // offered as a session's place; any words will do
  const { rows: PLAYERS } = useLive("players", role);
  const trainingRead = useLive("training", role, sessionNonce);
  const TRAINING_SESSIONS = trainingRead.rows;
  // The schedule, said: still coming, could not be read, or none on record. A
  // blank list reads as "nothing is planned", which is a thing people plan around (GA-I08).
  const scheduleSaid = readState(trainingRead, { what: "the training sessions" });
  // The register is its own read, behind player.profile.read, because it is a
  // list of named minors and the session row is a noticeboard fact. A parent
  // who may read "training moved to four" must not receive every child who
  // was there. Joined here, per session, from whatever this person was sent —
  // which for that parent is nothing, and the card says nobody is attending
  // rather than crashing on a register it was never given.
  const registerRead = useLive("training_attendance", role, sessionNonce);
  const REGISTER = registerRead.rows;
  // "0 attending" over a register that did not come is a headcount nobody took.
  const registerSaid = readState(registerRead, { what: "the attendance register" });
  const registerFailed = registerSaid.state === "failed";
  // Each boy's load, with the server's word for it. Empty for anyone the
  // server does not hand it to (player.workload.read), and the panel is not
  // drawn; nothing here derives a state from a number, and no number is
  // drawn as his load (DD-19: the chip is the word).
  // The side's list: a boy who is here only as the reader's own child is not in it.
  const LOAD = useRows("workload", role).filter((w) => !onlyAsParentOf("player.workload.read", { id: w.playerId, school: w.school, team: w.team }));
  // The drill library from the server; the constant below is the demo's.
  const [drillNonce, setDrillNonce] = useState(0);
  const { rows: LIVE_DRILLS, live: drillsLive } = useLive("drills", role, drillNonce);
  // Which schools this person's roles could keep a drill library for. Layout
  // only: the insert is refused by the drill policy regardless of what is
  // drawn here, and the form says so in the server's words when it is.
  const drillSchools = schoolsWhere("team.manage");
  // Who was there: present or late. Excused and absent are not "attending"; an
  // old `injured` row reads as excused (GA-I26a AH-D9), so it is not counted.
  const attending = (s) => REGISTER.filter((a) => a.sessionId === s.id && (a.status === "present" || a.status === "late")).map((a) => a.playerId);
  // A session's plan, keyed to the drill library (GA-I26a §1.3): the side's
  // noticeboard, read under team.read, naming no boy.
  const planRead = useLive("training_plan", role, sessionNonce);
  const planFailed = readState(planRead, { what: "the session plans" }).state === "failed";
  const [planning, setPlanning] = useState(null);       // the session whose plan is open
  const [registering, setRegistering] = useState(null); // the session whose register is open
  // Plan and register are written under team.training.run (what the routes
  // ask); a signed-out demo has no session to write with.
  const canRun = signedIn() && holdsAsHeld(role, "team.training.run");
  const [view, setView] = useState("schedule");
  // The Register part: for whoever may take one, or was sent one. Nobody else
  // is shown an empty register that would read as "nobody came".
  const seesRegister = canRun || REGISTER.length > 0;
  const parts = seesRegister ? ["schedule", "drills", "register"] : ["schedule", "drills"];
  const [addModal, setAddModal] = useState(false);
  const canEdit = holdsCapability(role,"team.manage");   // the training API writes under team.manage
  const [ns, setNs] = useState({ title:"", teamCode:"1XI", sessionType:"batting", date:"", time:"", durationMin:"90", venue:"Nets 1-3", notes:"" });
  const nsSides = useSideChoices(ns.schoolId || drillSchools[0]?.id);
  const [nsSaid, setNsSaid] = useState("");

  const DRILLS_LIBRARY = [
    { id:"d1", name:"Throw-Downs",          category:"batting",  duration:20, desc:"Coach delivers throw-downs to batters — front foot drives focus" },
    { id:"d2", name:"Short-Pitch Defence",   category:"batting",  duration:15, desc:"Back-foot technique against short ball" },
    { id:"d3", name:"Target Bowling",        category:"bowling",  duration:25, desc:"Cones placed at good length, bowlers aim for corridors" },
    { id:"d4", name:"Reaction Catches",      category:"fielding", duration:15, desc:"Coach feeds ball randomly, fielders react" },
    { id:"d5", name:"Long Barrier Ground",   category:"fielding", duration:20, desc:"Sliding long barrier practice on outfield" },
    { id:"d6", name:"12-3-6 Fitness",        category:"fitness",  duration:20, desc:"Sprint work — 12 sprints × 3 sets × 6 seconds each" },
    { id:"d7", name:"Wrist Spin Variation",  category:"bowling",  duration:30, desc:"Leggie/googly/flipper identification and execution drills" },
    { id:"d8", name:"Running Between Wickets",category:"batting", duration:15, desc:"Calling, turning, sliding — team drill" },
    { id:"d9", name:"Slips Cordon",          category:"fielding", duration:20, desc:"Edge catching off the catching cradle" },
    { id:"d10",name:"Strength & Conditioning",category:"fitness", duration:45, desc:"Full S&C programme — gym-based or field-based" },
  ];

  // The next session on the schedule this person was sent: today's or later, and not one called off.
  const next = TRAINING_SESSIONS.filter((s) => !s.cancelled && s.date >= dateStr(today))
    .sort((a, b) => `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`))[0] ?? null;

  return (
    <div className="os-page">
      <datalist id="training-places">{[...new Set(GROUNDS.map(g=>g.name))].map(n=><option key={n} value={n}/>)}</datalist>
      <PageBand picture={view === "drills" ? "coaching" : "training"} title="Training" line={next ? humanWhen(next.date, next.time || null) : null}
        action={canEdit&&!(view==="schedule"&&scheduleSaid.state==="empty")&&<Btn onClick={()=>setAddModal(true)}>Plan a session</Btn>}/>
      <div role="group" aria-label="Training" data-testid="training-parts" style={{display:"flex",width:"fit-content",flexWrap:"wrap",marginBottom:"16px",background:D.surf2,borderRadius:"26px",padding:"3px",border:`1px solid ${D.border}`}}>
        {parts.map(v=>(
          <button key={v} type="button" onClick={()=>setView(v)} className="pressBtn" aria-pressed={view===v} data-testid={`training-part-${v}`} style={{
            // §3.5: 44px to tap (T.floor.target); the two were 36 tall.
            minHeight:px(T.floor.target),padding:"0 14px",borderRadius:D.pill,border:`1px solid ${view===v?D.chosenEdge:"transparent"}`,cursor:"pointer",
            background:view===v?D.chosen:"transparent",
            color:view===v?D.textPrimary:D.textMuted,fontFamily:D.head,fontSize:"12px",fontWeight:700,
            letterSpacing:"0.06em",textTransform:"capitalize",
          }}>{v}</button>
        ))}
      </div>

      {view==="schedule"&&LOAD.length>0&&<LoadPanel rows={LOAD} role={role}/>}

      {view==="schedule"&&scheduleSaid.state==="empty"&&(
        <Card data-testid="training-empty">
          <EmptyState title="No training planned yet."
            sub={canEdit ? "Plan the first session and the side sees when and where." : "A session shows here when a coach plans it."}
            action={canEdit&&<Btn onClick={()=>setAddModal(true)}>Plan a session</Btn>}/>
        </Card>
      )}

      {view==="schedule"&&!["ok","empty"].includes(scheduleSaid.state)&&(
        <Card sx={{marginBottom:"12px"}}><ReadState read={scheduleSaid} icon="calendar" testId="training-read-state" onRetry={()=>setSessionNonce(n=>n+1)}/></Card>
      )}

      {view==="schedule"&&registerFailed&&(
        <Card sx={{marginBottom:"12px"}}><ReadState compact read={registerSaid} testId="register-read-state" onRetry={()=>setSessionNonce(n=>n+1)}/></Card>
      )}

      {view==="schedule"&&planFailed&&(
        <Card sx={{marginBottom:"12px"}}><ReadState compact read={readState(planRead,{what:"the session plans"})} testId="plan-read-state" onRetry={()=>setSessionNonce(n=>n+1)}/></Card>
      )}

      {view==="schedule"&&(
        <div style={{display:"flex",flexDirection:"column",gap:"12px"}}>
          {TRAINING_SESSIONS.map(s=>{
            // Live rows carry the coach's name; the demo carried an id.
            const coach = COACHES.find(c=>c.id===s.coach) ?? (s.coach ? { name: s.coach } : null);
            const roll = s.attendance ?? attending(s);
            const typeCol = s.type==="batting"?D.sky:s.type==="bowling"||s.type==="skills"?D.violet:s.type==="fitness"?D.amber:D.emerald;
            const isToday = s.date===dateStr(today);
            return (
              <Card key={s.id} data-testid={`training-session-${s.id}`} sx={{border:`1px solid ${isToday?D.emerald+"33":D.border}`,background:isToday?D.emerald+"05":D.surf1}}>
                <div style={{padding:"14px 16px"}}>
                  <div style={{display:"flex",alignItems:"center",gap:"10px",marginBottom:"10px"}}>
                    <div style={{width:"48px",textAlign:"center",flexShrink:0,padding:"6px",background:typeCol+"14",borderRadius:D.md,border:`1px solid ${typeCol}22`}}>
                      <div style={{fontFamily:D.mono,fontSize:"15px",fontWeight:700,color:typeCol}}>{new Date(s.date).getDate()}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,textTransform:"uppercase"}}>{new Date(s.date).toLocaleString("en",{month:"short"})}</div>
                    </div>
                    <div style={{flex:1}}>
                      <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:"8px",marginBottom:"3px"}}>
                        <span style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary}}>{s.title}</span>
                        {isToday&&<Badge color={D.emerald}>Today</Badge>}
                        <Badge color={typeCol}>{sessionTypeWord(s.type)}</Badge>
                        {s.cancelled&&<Badge color={D.rose}>Cancelled</Badge>}
                      </div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
                        {s.team} · {s.time} · {s.duration}min · {s.venue} · {coach?.name||"Coach"}
                      </div>
                    </div>
                    <div style={{textAlign:"center"}}>
                      <div style={{fontFamily:D.mono,fontSize:"16px",fontWeight:700,color:D.amber}}>{registerFailed?"—":roll.length}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>attending</div>
                    </div>
                  </div>
                  <PlanList lines={planRead.rows.filter(l=>l.sessionId===s.id)} other={s.drills??[]}/>
                  {s.notes&&<div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,fontStyle:"italic",background:D.surf2,padding:"7px 10px",borderRadius:D.sm}}><Icon name="notebook-pen"/> {s.notes}</div>}
                  <div style={{display:"flex",gap:"4px",marginTop:"10px"}}>
                    {roll.map(pid=>{
                      const p=PLAYERS.find(pl=>pl.id===pid) ?? { name: REGISTER.find(a=>a.playerId===pid)?.name };
                      return p?.name?<div key={pid} title={p.name}><Avatar name={p.name} size={24} color={D.emerald}/></div>:null;
                    })}
                  </div>
                  {canRun&&!s.cancelled&&(
                    <div style={{display:"flex",gap:"8px",flexWrap:"wrap",marginTop:"10px"}}>
                      <button type="button" data-testid={`plan-open-${s.id}`} className="pressBtn" onClick={()=>setPlanning(s)}
                        style={{minHeight:"44px",minWidth:"44px",padding:"0 14px",borderRadius:D.pill,cursor:"pointer",border:`1px solid ${D.border}`,background:"transparent",color:D.textSecondary,fontFamily:D.body,fontSize:"12px"}}>Plan</button>
                      <button type="button" data-testid={`register-open-${s.id}`} className="pressBtn" onClick={()=>setRegistering(s)}
                        style={{minHeight:"44px",minWidth:"44px",padding:"0 14px",borderRadius:D.pill,cursor:"pointer",border:`1px solid ${D.border}`,background:"transparent",color:D.textSecondary,fontFamily:D.body,fontSize:"12px"}}>Register</button>
                    </div>
                  )}
                  {signedIn()&&s.mayChange&&<ChangeSession s={s} places="training-places" onDone={()=>setSessionNonce(n=>n+1)}/>}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {view==="register"&&seesRegister&&(
        <RegisterPart sessions={TRAINING_SESSIONS.filter(s=>!s.cancelled)} register={REGISTER} players={PLAYERS} canRun={canRun}
          failed={registerFailed} said={registerSaid} onRetry={()=>setSessionNonce(n=>n+1)} onTake={setRegistering}/>
      )}

      {view==="drills"&&(
        <div>
          {drillsLive&&drillSchools.length>0&&(
            <AddDrill schools={drillSchools} onAdded={()=>setDrillNonce(n=>n+1)}/>
          )}
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))",gap:"12px"}}>
            {(drillsLive ? LIVE_DRILLS : DRILLS_LIBRARY).map(d=>(
              <Card key={d.id} sx={{padding:"14px"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"8px"}}>
                  <span style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary}}>{d.name}</span>
                  <Badge color={drillColor(d.category)}>{drillWord(d.category)}</Badge>
                </div>
                <p style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,lineHeight:1.5,marginBottom:"10px"}}>{d.desc}</p>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <Pill color={drillColor(d.category)}><Icon name="timer"/> {d.duration}min</Pill>
                  {canEdit&&<button style={{background:"none",border:"none",cursor:"pointer",fontFamily:D.body,fontSize:"12px",color:T.brand.accentText}}>Add to session</button>}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {planning&&(
        <PlanEditor session={planning} plan={planRead.rows.filter(l=>l.sessionId===planning.id)} drills={LIVE_DRILLS}
          onClose={()=>setPlanning(null)} onDone={()=>{setPlanning(null);setSessionNonce(n=>n+1);}}/>
      )}
      {registering&&(
        <RegisterSheet session={registering} register={REGISTER}
          roster={PLAYERS.filter(p=>p.team===registering.team&&p.school===registering.school)}
          onClose={()=>setRegistering(null)} onDone={()=>{setRegistering(null);setSessionNonce(n=>n+1);}}/>
      )}

      {addModal&&(
        <Modal title="Schedule Training Session" onClose={()=>{setAddModal(false);setNsSaid("");}}>
          {drillSchools.length>1&&<Select label="School" value={ns.schoolId||""} onChange={(v)=>setNs(x=>({...x,schoolId:v}))}
            options={drillSchools.map(s=>({value:s.id,label:s.name}))}/>}
          <Input label="Session Title" value={ns.title} onChange={(v)=>setNs(x=>({...x,title:v}))} placeholder="e.g. Pre-Match Batting Practice"/>
          <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"12px"}}>
            <Select label="Team" value={ns.teamCode} onChange={(v)=>setNs(x=>({...x,teamCode:v}))} options={nsSides.map((c)=>({value:c.code,label:c.label}))}/>
            <Select label="Type" value={ns.sessionType} onChange={(v)=>setNs(x=>({...x,sessionType:v}))} options={["batting","bowling","fielding","fitness","skills","technical"].map((v)=>({value:v,label:sessionTypeWord(v)}))}/>
            <Input label="Date" value={ns.date} onChange={(v)=>setNs(x=>({...x,date:v}))} type="date"/>
            <Input label="Time" value={ns.time} onChange={(v)=>setNs(x=>({...x,time:v}))} type="time"/>
            <Input label="Duration (min)" value={ns.durationMin} onChange={(v)=>setNs(x=>({...x,durationMin:v}))} type="number" placeholder="90"/>
            <Input label="Place" value={ns.venue} maxLength={60} list="training-places" onChange={(v)=>setNs(x=>({...x,venue:v}))}/>
          </div>
          <Input label="Notes" value={ns.notes} onChange={(v)=>setNs(x=>({...x,notes:v}))} placeholder="Session objectives and focus areas..."/>
          {nsSaid&&<div role="alert" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginBottom:"8px"}}>{nsSaid}</div>}
          <div style={{display:"flex",gap:"8px",justifyContent:"flex-end",marginTop:"8px"}}>
            <Btn variant="ghost" onClick={()=>{setAddModal(false);setNsSaid("");}}>Cancel</Btn>
            <Btn onClick={async ()=>{
              setNsSaid("");
              try {
                await api("/api/training", { method:"POST", body:{
                  schoolId: ns.schoolId || drillSchools[0]?.id,
                  teamCode: ns.teamCode, title: ns.title, sessionType: ns.sessionType,
                  startsAt: new Date(`${ns.date}T${ns.time || "00:00"}`).toISOString(),
                  durationMin: Number(ns.durationMin), venue: ns.venue, notes: ns.notes,
                }});
                setAddModal(false);
                setNs({ title:"", teamCode:"1XI", sessionType:"batting", date:"", time:"", durationMin:"90", venue:"Nets 1-3", notes:"" });
                setSessionNonce(x=>x+1);
              } catch (e) { setNsSaid(e.message || "Refused."); }
            }} disabled={ns.title.trim().length<3||!ns.date}>Create Session</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

// One row per boy. A pace bowler's load is DD-19's chip: the server's word and
// his overs this week, never the ratio behind the word and never a figure out
// of a limit. A boy under no directive has no chip (lib/loadChip.js
// loadChipOfRow). The directive's own limit and its clause are the rule, said
// in words.
//
// An injured boy has no load here at all: no word, no count, no breach line,
// only Squad's status line in their place (Kameel, 21 Dec: "Hide it while he's
// injured, as Squad does"). Nobody has one until it is known who is injured.
// Boys with a load come in the server's order (breaches and spikes first), the
// rest after them by name, so an injured boy's place in the list says nothing
// of his load either.
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function LoadPanel({ rows, role }) {
  const [nonce, setNonce] = useState(0);
  const mayKnow = (r) => mayReadStatus(profile()?.assignments, r);
  const answered = useLive(rows.some(mayKnow) ? "injury_status" : null, role, nonce);
  // Kept shut by the second sign-in step, the list of who is hurt comes back
  // short, so it answers for nobody: no load is drawn from it.
  const statusRead = isCovered(answered) ? { ...answered, rows: [], error: NEEDED } : answered;
  const known = loadMarks(rows, statusRead, mayKnow);
  const said = readState(statusRead, { what: "the injury status" });
  const { shown, marks } = trainingLoadOrder(rows, known);
  const flagged = shown.filter(({ r, mark }) => mark.chip?.tone === "warning" || r.breaches28d > 0).length;
  const unknown = known.size < rows.length && !statusRead.loading;
  // Whose clause is open. The citation is the server's (workload → db/32);
  // the screen only decides whether its text is showing.
  const [openClause, setOpenClause] = useState(null);
  return (
    <Card sx={{padding:"16px",marginBottom:"14px"}} data-testid="load-panel">
      <div style={{display:"flex",alignItems:"center",gap:"10px",marginBottom:"6px",flexWrap:"wrap"}}>
        <h3 style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary,margin:0}}>Bowlers' load this week</h3>
        {shown.length>0&&<Badge color={flagged?D.amber:D.emerald}>{flagged?`${flagged} to look at`:"Nothing to look at"}</Badge>}
      </div>
      {shown.some(({ mark })=>mark.chip)&&<div style={{marginBottom:"10px"}}><LoadSentence testid="load-sentence"/></div>}
      {["failed","disabled","forbidden","covered"].includes(said.state)&&<ReadState compact read={said} testId="load-status-read-state" onRetry={()=>setNonce(n=>n+1)}/>}
      {unknown&&<p data-testid="load-needs-status" style={{fontFamily:D.body,fontSize:"14px",color:D.textSecondary,margin:"0 0 10px"}}>{LOAD_NEEDS_STATUS}</p>}
      <ul style={{listStyle:"none",margin:0,padding:0}}>
        {marks.map(({ r, mark })=>(
          <Fragment key={r.playerId}>
          <li data-testid={`load-row-${r.playerId}`} style={{borderTop:`1px solid ${D.border}`,padding:"8px 0",display:"flex",flexWrap:"wrap",alignItems:"center",gap:"6px 10px"}}>
            <span style={{flex:"1 1 180px",minWidth:0}}>
              <span style={{fontFamily:D.body,fontSize:"14px",color:D.textPrimary,fontWeight:600,overflowWrap:"anywhere"}}>{r.name}</span>
              <span style={{marginLeft:"6px",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{r.ageBand}{r.pace&&r.maxSpell?` · ${plural(r.maxSpell,"over")} a spell, ${r.maxDay} a day`:""}</span>
              {r.clause&&<button type="button" data-testid={`load-clause-${r.playerId}`}
                aria-expanded={openClause===r.playerId}
                onClick={()=>setOpenClause(openClause===r.playerId?null:r.playerId)}
                title={r.clause.title}
                // §3.5: 44px to tap (T.floor.target). The chip keeps its size; the button around it is the 44px.
                style={{marginLeft:"6px",display:"inline-flex",alignItems:"center",minHeight:px(T.floor.target),verticalAlign:"middle",padding:0,cursor:"pointer",
                  border:"none",background:"transparent",fontFamily:D.mono,fontSize:"12px",color:D.textSecondary}}>
                <span style={{padding:"1px 6px",borderRadius:D.pill,border:`1px solid ${D.border}`}}>{r.clause.title}</span></button>}
            </span>
            {mark?.restricted&&<span data-testid={`load-status-${r.playerId}`} style={{fontFamily:D.body,fontSize:"14px",color:D.textPrimary,fontWeight:600}}>
              {restrictedWords(mark.back,(d)=>humanDay(d),mark.said)}</span>}
            {mark&&!mark.restricted&&<span style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:"6px 10px"}}>
              <LoadChip chip={mark.chip} testid={`load-chip-${r.playerId}`}/>
              <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{plural(r.sessions7d??0,"session")} this week</span>
              {r.breaches28d>0&&<span data-testid={`load-breach-${r.playerId}`} style={{fontFamily:D.body,fontSize:"12px",color:T.semantic.warningText,fontWeight:600}}>Past the directive's limit in the last four weeks</span>}
            </span>}
          </li>
          {r.clause&&openClause===r.playerId&&(
            <li data-testid={`load-clause-text-${r.playerId}`} style={{padding:"4px 0 10px",fontFamily:D.body,fontSize:"12px",color:D.textSecondary,lineHeight:1.5}}>
              <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary}}>
                {r.clause.title} <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,fontWeight:400}}>{r.clause.severity}</span></div>
              <div style={{marginTop:"2px"}}>{r.clause.body}</div>
            </li>
          )}
          </Fragment>
        ))}
      </ul>
    </Card>
  );
}

// The Register part: each session and who was there, in the register's four
// words (present, late, excused, absent; never a health word, AH-D9). A boy
// left unmarked is not listed: that is "no register taken" for him, not an
// absence. Taking one opens the same sheet as the session's Register button.
// An old `injured` row reads as excused (GA-I26a AH-D9): never a health word here.
const REGISTER_WORD = { present: "Present", late: "Late", excused: "Excused", absent: "Absent", injured: "Excused" };
function RegisterPart({ sessions, register, players, canRun, failed, said, onRetry, onTake }) {
  if (failed) return <Card sx={{marginBottom:"12px"}}><ReadState read={said} testId="register-part-read-state" onRetry={onRetry}/></Card>;
  if (!sessions.length) return <Card sx={{padding:"16px"}}><p style={{fontFamily:D.body,fontSize:"14px",color:D.textSecondary,margin:0}}>No sessions on the schedule.</p></Card>;
  const nameOf = (pid) => players.find((p) => p.id === pid)?.name ?? register.find((a) => a.playerId === pid)?.name ?? null;
  return (
    <div data-testid="register-part" style={{display:"flex",flexDirection:"column",gap:"12px"}}>
      {sessions.map((s) => {
        const marks = register.filter((a) => a.sessionId === s.id && REGISTER_WORD[a.status]);
        const there = marks.filter((a) => a.status === "present" || a.status === "late").length;
        return (
          <Card key={s.id} sx={{padding:"14px 16px"}} data-testid={`register-part-${s.id}`}>
            <div style={{display:"flex",alignItems:"center",gap:"10px",flexWrap:"wrap",marginBottom:"8px"}}>
              <div style={{flex:"1 1 200px",minWidth:0}}>
                <div style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary,overflowWrap:"anywhere"}}>{s.title}</div>
                <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{s.team} · {humanDay(s.date)}{s.time?` · ${s.time}`:""}</div>
              </div>
              {canRun&&<button type="button" data-testid={`register-take-${s.id}`} className="pressBtn" onClick={()=>onTake(s)}
                style={{minHeight:"44px",minWidth:"44px",padding:"0 14px",borderRadius:D.pill,cursor:"pointer",border:`1px solid ${D.border}`,background:"transparent",color:D.textSecondary,fontFamily:D.body,fontSize:"12px"}}>
                {marks.length?"Change the register":"Take the register"}</button>}
            </div>
            {marks.length===0
              ? <p style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,margin:0}}>No register taken.</p>
              : <>
                  <p style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,margin:"0 0 6px"}}>{plural(there,"player")} there, of {plural(marks.length,"mark")}.</p>
                  <ul style={{listStyle:"none",margin:0,padding:0,display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(180px,1fr))",gap:"4px 12px"}}>
                    {marks.map((a)=>(
                      <li key={a.playerId} data-testid={`register-mark-${s.id}-${a.playerId}`} style={{display:"flex",justifyContent:"space-between",gap:"8px",fontFamily:D.body,fontSize:"12px",color:D.textPrimary,padding:"4px 0",borderBottom:`1px solid ${D.border}`}}>
                        <span style={{overflowWrap:"anywhere"}}>{nameOf(a.playerId) ?? "A player"}</span>
                        <span style={{color:D.textSecondary}}>{REGISTER_WORD[a.status]}</span>
                      </li>
                    ))}
                  </ul>
                </>}
          </Card>
        );
      })}
    </div>
  );
}

// A drill the school keeps, added by whoever manages a side there. The
// platform's own drills (school NULL) are nobody's to write through the API,
// which is why this always names a school and never offers "everyone's".
function AddDrill({ schools, onAdded }) {
  const CATEGORIES = ["batting", "bowling", "fielding", "keeping", "fitness", "tactical"];
  const [open, setOpen] = useState(false);
  const [schoolId, setSchoolId] = useState(schools[0]?.id ?? "");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("batting");
  const [minutes, setMinutes] = useState("20");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setSaid(""); setBusy(true);
    try {
      await api("/api/drills", { method: "POST", body: {
        schoolId, name: name.trim(), category, durationMin: Number(minutes),
      } });
      setName(""); setMinutes("20"); setOpen(false); onAdded();
    } catch (e) { setSaid(e.message || "Refused."); }
    finally { setBusy(false); }
  };
  if (!open) return (
    <div style={{marginBottom:"12px"}}>
      <Btn size="sm" variant="secondary" onClick={()=>setOpen(true)}>Add a drill</Btn>
    </div>
  );
  return (
    <Card sx={{padding:"14px",marginBottom:"12px"}} data-testid="add-drill">
      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"10px"}}>A drill for the school</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:"10px"}}>
        {schools.length>1&&<Select label="School" value={schoolId} onChange={setSchoolId}
          options={schools.map(s=>({ value:s.id, label:s.name }))}/>}
        <Input label="Name" value={name} onChange={setName} placeholder="Pavilion end yorkers"/>
        <Select label="Category" value={category} onChange={setCategory} options={CATEGORIES}/>
        <Input label="Minutes" value={minutes} onChange={setMinutes} type="number" placeholder="20"/>
      </div>
      {said&&<div role="alert" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginBottom:"8px"}}>{said}</div>}
      <div style={{display:"flex",gap:"8px",justifyContent:"flex-end"}}>
        <Btn variant="ghost" size="sm" onClick={()=>{setOpen(false);setSaid("");}}>Cancel</Btn>
        <Btn size="sm" onClick={add} disabled={busy||name.trim().length<3||!schoolId}>Add it</Btn>
      </div>
    </Card>
  );
}

export { TrainingView };
