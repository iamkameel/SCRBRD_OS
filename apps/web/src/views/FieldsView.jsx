
import { useEffect, useState } from "react";
import { holdsCapability } from "../rbac/index.js";
import { D, T, textOn } from "../design/tokens.js";
import { Avatar, Badge, Btn, Card, EmptyState, Modal, ReadState, Select } from "../ui/primitives.jsx";
import { readLive, useLive, useRows } from "../lib/live.js";
import { api, signedIn } from "../lib/api.js";
import { readState } from "../lib/readState.js";
import { schoolsWhere } from "../lib/session.js";
import { Icon } from "../ui/icons.jsx";
import { GroundOffers } from "./groundoffers.jsx";
import { VenueParCard } from "./venuePar.jsx";   // SCRBRD-130 R3
import { PutGroundRight, RetiredGrounds } from "./grounds/PutGroundRight.jsx";
import { AddGroundButton, AddGroundForm } from "./addground.jsx";
import { takeAddGround } from "../lib/arrangeNav.js";
import { PageBand } from "../ui/pageBand.jsx";
import { HomeBar } from "../shell/HomeBar.jsx";   // GA-I30
import { sidesOf } from "../lib/matchCentre.js";
import { humanDay } from "../lib/format.js";
import { dateStr } from "../lib/format.js";
import { groundStatus } from "../lib/groundsDay.js";
import { PITCH_KEYS, tapped, wholeRow } from "../lib/groundKept.js";
import { GroundPageCard, StatusWord, useGroundClosures } from "./grounds/groundday.jsx";   // Stitch slice 32
import { GroundStripsCard } from "./grounds/strips.jsx";   // the strips of the square, and which one a match is on (db/234)
import { GroundRoutineCard } from "./grounds/routine.jsx";   // the ground staff's own routine, and what stops the work (db/247)
import { GroundLogCard } from "./grounds/logcard.jsx";   // what the ground staff did, when and by whom (db/231)
import { KeepOffLine } from "../ui/groundWordLine.jsx";
import { SURFACES } from "../lib/groundStrips.js";
import { plainCode } from "../lib/words.js";

// The cracks on a strip's drawing are decoration, fixed by the strip's number:
// the same strip draws the same cracks every time. They used to be
// random numbers drawn in render, so the drawing shifted on every re-render and
// looked like new information each time. Not a measurement; the report's
// words ("Minor", "Moderate") are.
const crackJitter = (seed, i) => {
  const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

// ══════════════════════════════════════════════════════
//  FIELDS VIEW — rich ground & pitch profiles
// ══════════════════════════════════════════════════════
/** `groundId`: the ground an address named (/app/grounds/:id, lib/things.js); `onSelectGround` keeps the address on the one in view. */
function FieldsView({ role, onNav, groundId = null, onSelectGround = null }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const [groundsNonce, setGroundsNonce] = useState(0);
  const { rows: GROUNDS, loading, error } = useLive("grounds", role, groundsNonce);
  const STAFF = useRows("staff", role);
  // Fixtures at this ground, for the pitch-report picker below. `venue` is
  // the ground's NAME (the matches read joins it in; there is no ground_id
  // on the client's match shape yet), which is what a fixture list actually
  // carries and is enough to tell two grounds apart.
  const matchesRead = useLive("matches", role, groundsNonce);
  const MATCHES = matchesRead.rows;
  const [reportOpen, setReportOpen] = useState(false);
  // Slice 32: the ground's status word, schedule, last pitch report and closures, all read-only and drawn from
  // reads the screen already holds (fixtures, pitch reports) and the closures read (facility.read).
  const REPORTS = useRows("pitch_report", role, groundsNonce);
  const closureRead = useGroundClosures(GROUNDS, groundsNonce);
  const day = dateStr(new Date());
  const statusOf = (g) => groundStatus(g, { day, matches: MATCHES, closures: closureRead.byGround[g.id] ?? [] });
  // The groundsman's own record, per ground. Everything below this line that
  // is NOT drawn from it — orientation, dimensions, lights, the pitch strips —
  // exists only in the demo's mock: no table carries them, so in a live
  // session those blocks are simply absent rather than blank. This is the part
  // a groundskeeper actually files, and it is the part that is real.
  const CONDITIONS = useRows("ground_conditions", role);
  // Hold the selected ID, not the row. Rows now arrive from the server, so
  // seeding state with GROUNDS[0] captured an empty list on first render and
  // then read `.name` off undefined the moment the fetch resolved. An id
  // survives the list being replaced; a row object does not.
  const [selId, setSelIdRaw]      = useState(groundId);
  const setSelId = (id) => { setSelIdRaw(id); if (id) onSelectGround?.(id); };
  // Back and forward between two grounds' addresses: the page follows the address.
  useEffect(() => { if (groundId) setSelIdRaw(groundId); }, [groundId]);
  const [selPitch,  setSelPitch]  = useState(0);
  const [tab, setTab]             = useState("overview");
  const canEdit = holdsCapability(role,"facility.manage");
  // Add ground: offered where this person holds facility.manage at a school.
  // POST /api/grounds decides again, under the ground table's own policy.
  const [adding, setAdding] = useState(takeAddGround);
  const addSchools = signedIn() ? schoolsWhere("facility.manage") : [];
  const addControl = addSchools.length > 0 && <AddGroundButton open={adding} onClick={()=>setAdding(a=>!a)}/>;
  const addForm = adding && addSchools.length > 0 && (
    <AddGroundForm schools={addSchools} grounds={GROUNDS} onClose={()=>setAdding(false)}
      onAdded={(g)=>{ setGroundsNonce(n=>n+1); setSelId(g.id); setSelPitch(0); setTab("overview"); }}/>
  );
  const selGround = GROUNDS.find(g => g.id === selId) ?? GROUNDS[0];
  // An address the grounds read does not hold: said once it has answered, and the first ground it does hold is shown.
  const addressRefused = !!groundId && selId === groundId && !loading && !error && !GROUNDS.some((g) => g.id === groundId);
  const gk = selGround?.groundskeeper ? STAFF.find(s=>s.id===selGround.groundskeeper) : null;

  const condColor = c => c==="Excellent"||c==="Match-ready"?"emerald":c==="Good"?"sky":c==="Fair"||c==="Moderate"?"amber":"rose";
  const condC     = c => D[condColor(c)] || D.textMuted;

  const pitch = selGround?.pitches?.[selPitch];

  const PitchVisual = ({ p }) => {
    if (!p) return null;
    const cracksLevel = p.cracks==="None"?0:p.cracks==="Minor"?1:p.cracks==="Moderate"?2:p.cracks==="Settling"?1:3;
    const bounceColor = p.bounce?.includes("True")?D.emerald:p.bounce?.includes("Lively")?D.amber:p.bounce?.includes("low")?D.rose:D.sky;
    return (
      <div style={{background:D.surf2,borderRadius:D.lg,padding:"16px",border:`1px solid ${D.border}`,marginBottom:"14px"}}>
        <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"12px"}}>PITCH VISUAL — STRIP {p.num}</div>
        {/* Pitch diagram */}
        <div style={{display:"flex",justifyContent:"center",marginBottom:"14px"}}>
          <svg viewBox="0 0 80 220" style={{width:"60px",height:"165px"}}>
            {/* Pitch rectangle */}
            <rect x={5} y={5} width={70} height={210} rx={2} fill={T.strip.clay} stroke={T.strip.edge} strokeWidth={1}/>
            {/* Crease lines */}
            <line x1={5} y1={35}  x2={75} y2={35}  stroke={T.strip.paint} strokeWidth={1.5} opacity={0.8}/>
            <line x1={5} y1={185} x2={75} y2={185} stroke={T.strip.paint} strokeWidth={1.5} opacity={0.8}/>
            <line x1={5} y1={45}  x2={75} y2={45}  stroke={T.strip.paint} strokeWidth={1} opacity={0.5}/>
            <line x1={5} y1={175} x2={75} y2={175} stroke={T.strip.paint} strokeWidth={1} opacity={0.5}/>
            {/* Stumps */}
            {[-8,0,8].map(x=>(
              <g key={x}>
                <rect x={35+x-1} y={20}  width={2} height={14} rx={0.5} fill={T.strip.paint}/>
                <rect x={35+x-1} y={186} width={2} height={14} rx={0.5} fill={T.strip.paint}/>
              </g>
            ))}
            {/* Cracks simulation */}
            {cracksLevel>=1&&[30,70,110,150].map((y,i)=>(
              <line key={y} data-testid="pitch-crack" x1={10+crackJitter(Number(p.num)||0,i*4)*10} y1={y} x2={30+crackJitter(Number(p.num)||0,i*4+1)*20} y2={y+8} stroke={T.strip.crack} strokeWidth={0.8} opacity={0.6}/>
            ))}
            {cracksLevel>=2&&[50,90,130,160].map((y,i)=>(
              <line key={y} data-testid="pitch-crack" x1={40+crackJitter(Number(p.num)||0,i*4+2)*10} y1={y} x2={60+crackJitter(Number(p.num)||0,i*4+3)*10} y2={y+10} stroke={T.strip.crackDeep} strokeWidth={1.2} opacity={0.7}/>
            ))}
            {/* Grass coverage */}
            {p.grass&&!p.grass.includes("N/A")&&(
              <rect x={5} y={5} width={70} height={210} rx={2} fill={T.strip.grass} opacity={p.grass?.includes("short")?0.12:0.22}/>
            )}
          </svg>
        </div>
        {/* Pitch data grid */}
        <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"8px"}}>
          {[
            ["Surface",   p.surface,   D.textPrimary],
            ["Condition", p.condition, condC(p.condition)],
            ["Bounce",    p.bounce,    bounceColor],
            ["Cracks",    p.cracks,    p.cracks==="None"?D.emerald:D.orange],
            ["Grass",     p.grass||"—",D.lime],
            ["Moisture",  p.moisture||"—", D.sky],
            ["Spin Assist",p.spinAssist||"—",D.violet],
            ["Seam Move", p.seamMovement||"—",D.amber],
          ].map(([l,v,c])=>(
            <div key={l} style={{padding:"7px 10px",background:D.surf3,borderRadius:D.sm}}>
              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"3px"}}>{l}</div>
              <div style={{fontFamily:D.mono,fontSize:"12px",fontWeight:600,color:textOn(c)}}>{v}</div>
            </div>
          ))}
        </div>
        {p.history&&<div style={{marginTop:"10px",fontFamily:D.body,fontSize:"12px",color:D.textMuted,background:D.surf3,padding:"7px 10px",borderRadius:D.sm}}><Icon name="chart-column"/> {p.history}</div>}
        {p.lastRolled&&<div style={{marginTop:"6px",fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>Last rolled: {p.lastRolled}</div>}
      </div>
    );
  };

  // No ground to show, for any of three different reasons. Rendering the
  // detail panel against `undefined` is how this crashed before the rows
  // became asynchronous.
  if (!selGround) return (
    <div className="os-page">
      <PageBand picture="groundstaff" title="Fields" line="Grounds and pitches"/>
      <HomeBar home="fields" role={role} onNav={onNav}/>
      {addForm}
      {addSchools.length>0&&<RetiredGrounds role={role} nonce={groundsNonce} onDone={()=>setGroundsNonce(n=>n+1)}/>}
      <Card><EmptyState loading={loading} error={error} what="the grounds" onRetry={()=>setGroundsNonce(n=>n+1)} icon="ground" title="No grounds yet."
        sub={addSchools.length>0 ? "Add the school's ground. Its pitches and reports go under it." : "The school office or the groundskeeper adds them."}
        action={addSchools.length>0 ? <Btn data-testid="add-ground-open" aria-expanded={adding} onClick={()=>setAdding(a=>!a)}>Add ground</Btn> : null} /></Card>
    </div>
  );

  return (
    <div className="os-page">
      <PageBand picture="groundstaff" title="Fields" line="Grounds and pitches" more={addControl}
        action={canEdit&&<Btn data-testid="open-pitch-report" onClick={()=>setReportOpen(true)}>Report the pitch</Btn>}/>
      <HomeBar home="fields" role={role} onNav={onNav}/>
      {addressRefused&&(
        <Card sx={{padding:"14px 16px",marginBottom:"16px"}} data-testid="address-refused">
          <span role="status" style={{fontFamily:D.body,fontSize:"14px",color:D.textPrimary}}>That ground is not one this account can open. The grounds below are the ones it can.</span>
        </Card>
      )}
      {addForm}
      {reportOpen&&(
        <PitchReportModal ground={selGround} role={role}
          fixtures={MATCHES.filter(m=>m.venue===selGround.name)}
          said={readState(matchesRead, { what: "the fixtures" })} onRetry={()=>setGroundsNonce(n=>n+1)}
          onClose={()=>setReportOpen(false)}/>
      )}

      <div style={{display:"grid",gridTemplateColumns:"var(--g-side-l,200px 1fr)",gap:"16px",alignItems:"start"}}>
        {/* Ground list */}
        <div style={{display:"flex",flexDirection:"column",gap:"6px"}}>
          {GROUNDS.map(g=>(
            <button key={g.id} data-testid={`ground-${g.id}`} onClick={()=>{setSelId(g.id);setSelPitch(0);setTab("overview");}} className="pressBtn" style={{
              width:"100%",padding:"10px 12px",borderRadius:D.md,cursor:"pointer",textAlign:"left",
              border:`1px solid ${selGround.id===g.id?D.teal+"55":D.border}`,
              background:selGround.id===g.id?D.teal+"10":D.surf1,
            }}>
              <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:selGround.id===g.id?600:400,color:selGround.id===g.id?D.textPrimary:D.textSecondary,marginBottom:"3px"}}>{g.shortName||g.name}</div>
              {g.parentId&&GROUNDS.some(f=>f.id===g.parentId)&&(
                <div data-testid={`ground-on-${g.id}`} style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"3px"}}>Pitch on {GROUNDS.find(f=>f.id===g.parentId).name}</div>
              )}
              <div style={{display:"flex",gap:"4px",flexWrap:"wrap"}}>
                {g.type&&<Badge color={g.type==="turf"?D.emerald:g.type==="nets"?D.sky:D.amber}>{g.type}</Badge>}
                <StatusWord status={statusOf(g)} id={g.id}/>
              </div>
            </button>
          ))}
          {addSchools.length>0&&<RetiredGrounds role={role} nonce={groundsNonce} onDone={()=>setGroundsNonce(n=>n+1)}/>}
        </div>

        {/* Ground detail */}
        <div>
          {/* Header card */}
          <Card sx={{padding:"16px",marginBottom:"14px",background:`linear-gradient(135deg,${D.teal}08,${D.surf1})`}}>
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:"12px",flexWrap:"wrap"}}>
              <div>
                <div style={{fontFamily:D.head,fontSize:"18px",fontWeight:800,color:D.textPrimary,marginBottom:"4px"}}>{selGround.name}</div>
                {selGround.live&&<KeepOffLine groundId={selGround.id}/>}
                <div style={{display:"flex",gap:"6px",flexWrap:"wrap",marginBottom:"8px"}}>
                  {selGround.type&&<Badge color={D.teal}>{selGround.type}</Badge>}
                  {selGround.lights&&<Badge color={D.amber}><Icon name="lightbulb"/> Lights</Badge>}
                  {selGround.homeTo?.map(t=><Badge key={t} color={D.sky}>{t}</Badge>)}
                </div>
                {signedIn()&&selGround.live&&addSchools.some((x)=>x.id===selGround.school)&&(
                  <PutGroundRight key={selGround.id} ground={selGround}
                    onDone={(sent)=>{ if (sent?.retired) setSelId(GROUNDS.find((g)=>g.id!==selGround.id)?.id); setGroundsNonce(n=>n+1); }}/>)}
                {selGround.orientation&&<div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}><Icon name="compass"/> Orientation: {selGround.orientation}</div>}
                {selGround.dimensions&&<div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}><Icon name="ruler"/> {selGround.dimensions.straight}m straight · {selGround.dimensions.squareLeg}m sq-leg · {selGround.dimensions.squareOff}m sq-off</div>}
              </div>
              {gk&&(
                <div style={{padding:"10px 12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`,minWidth:"150px"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"6px"}}>GROUNDSKEEPER</div>
                  <div style={{display:"flex",alignItems:"center",gap:"8px"}}>
                    <Avatar name={gk.name} size={28} color={D.teal}/>
                    <div>
                      <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.textPrimary}}>{gk.name.split(" ").slice(-1)[0]}</div>
                      <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{gk.phone}</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Card>

          <GroundPageCard ground={selGround} matches={MATCHES} reports={REPORTS} day={day}
            closures={closureRead.byGround[selGround.id] ?? []}/>
          <GroundStripsCard ground={selGround} matches={MATCHES}/>
          <GroundRoutineCard ground={selGround} matches={MATCHES} grounds={GROUNDS}/>
          <GroundLogCard ground={selGround} matches={MATCHES}/>

          {/* ── What the groundsman recorded ──────────────────────────
              Real rows from ground_condition, which is why this block states
              its date and its author's absence honestly. A field nobody
              measured shows a dash, never a zero: 0% moisture is a claim that
              the square is bone dry, and "not measured" is a different fact. */}
          {(() => {
            const gc = CONDITIONS.find(c => c.groundId === selGround.id);
            if (!gc) return null;
            const row = (l, v, unit = "") =>
              <div key={l} style={{padding:"7px 0",borderBottom:`1px solid ${D.border}`}}>
                <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"2px"}}>{l}</div>
                <div style={{fontFamily:D.mono,fontSize:"12px",color:v==null?D.textMuted:D.textPrimary}}>
                  {v == null ? "— not measured" : `${v}${unit}`}
                </div>
              </div>;
            return (
              <Card sx={{padding:"14px 16px",marginBottom:"14px"}}>
                <div style={{display:"flex",alignItems:"baseline",gap:"9px",marginBottom:"10px",flexWrap:"wrap"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em"}}>
                    GROUND CONDITION
                  </div>
                  <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
                    recorded {gc.reportedAt ? String(gc.reportedAt).slice(0,10) : "—"}
                  </span>
                </div>
                <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"0 18px"}}>
                  {/* The wet-morning question first, because it is the one
                      that gets asked. */}
                  {row("Drains in", gc.drainageMin, " min")}
                  {row("Outfield", gc.outfield)}
                  {row("Moisture", gc.moisturePct, "%")}
                  {row("Grass height", gc.grassMm, " mm")}
                  {row("Roller", gc.roller)}
                  {row("Last rolled", gc.lastRolled)}
                  {row("Last mown", gc.lastMown)}
                </div>
                {gc.notes && (
                  <div style={{marginTop:"10px",padding:"9px 11px",background:D.surf2,borderRadius:D.md,
                    border:`1px solid ${D.border}`,fontFamily:D.body,fontSize:"12px",color:D.textSecondary,lineHeight:1.5}}>
                    {gc.notes}
                  </div>
                )}
              </Card>
            );
          })()}

          {/* Tabs */}
          <div style={{display:"flex",gap:"6px",marginBottom:"14px"}}>
            {["overview","pitches","facilities","prep","offers"]
              .filter(t=>selGround.type!=="nets"||["overview","pitches"].includes(t))
              // A tab that opens onto nothing is worse than an absent tab: the
              // first reads as a broken screen, the second as a ground nobody
              // has filed strip data for. All three of these render from the
              // demo mock only.
              .filter(t=>t==="overview"
                || (t==="pitches"    && selGround.pitches?.length)
                || (t==="facilities" && selGround.facilities)
                || (t==="prep"       && selGround.prep)
                // SCRBRD-123: the ground owner's slots, closures and ends, for a ground on the platform.
                || (t==="offers"     && canEdit && selGround.live))
              .map(t=>(
              <button key={t} onClick={()=>setTab(t)} aria-pressed={tab===t} data-testid={`fields-tab-${t}`} className="pressBtn" style={{
                padding:"6px 16px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",textTransform:"capitalize",
                border:`1px solid ${tab===t?D.teal+"55":D.border}`,
                background:tab===t?D.teal+"14":"transparent",
                fontFamily:D.body,fontSize:"12px",fontWeight:tab===t?600:400,
                color:tab===t?D.teal:D.textMuted,
              }}>{t==="offers"?"Fixture slots":t}</button>
            ))}
          </div>

          {/* An empty card with a heading is scaffolding pretending to be
              content. surfaceType, outfieldGrade, mowHeight, drainage, the
              pitch strips and capacity live only in the demo's mock — no table
              carries any of them — so in a live session these blocks would
              render as a column of dashes and a card with nothing under its
              title. They are omitted entirely instead, and when every block is
              empty the tab says so in one line. The GROUND CONDITION panel
              above is the part that is real. */}
          {tab==="offers"&&canEdit&&selGround.live&&<GroundOffers ground={selGround} role={role}/>}

          {/* SCRBRD-130 R3: par at this ground, from its own record (db/74). */}
          {tab==="overview"&&selGround?.live&&<VenueParCard groundId={selGround.id}/>}
          {tab==="overview"&&(() => {
            const surface = [["Type",selGround.surfaceType],["Outfield Grade",selGround.outfieldGrade],
                             ["Mow Height",selGround.outfieldMowHeight],["Drainage",selGround.drainage]]
                            .filter(([,v]) => v != null && v !== "");
            const strips = selGround.pitches ?? [];
            const summary = strips.length || selGround.capacity || selGround.notes;
            if (!surface.length && !summary) {
              return (
                <Card sx={{padding:"22px",textAlign:"center"}}>
                  <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
                    Nothing recorded for this ground beyond its condition report.
                  </span>
                </Card>
              );
            }
            return (
              <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"12px"}}>
                {surface.length>0&&(
                  <Card sx={{padding:"14px"}}>
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>SURFACE</div>
                    {surface.map(([l,v])=>(
                      <div key={l} style={{padding:"6px 0",borderBottom:`1px solid ${D.border}`}}>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"2px"}}>{l}</div>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary}}>{v}</div>
                      </div>
                    ))}
                  </Card>
                )}
                {!!summary&&(
                  <Card sx={{padding:"14px"}}>
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>PITCH SUMMARY</div>
                    {strips.map((p,i)=>(
                      <div key={i} style={{padding:"7px 0",borderBottom:`1px solid ${D.border}`,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                        <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>Strip {p.num} — {SURFACES.find((s)=>s.value===p.surface)?.word ?? plainCode(p.surface)}</span>
                        <Badge color={condC(p.condition)}>{p.condition}</Badge>
                      </div>
                    ))}
                    {selGround.capacity&&<div style={{marginTop:"8px",fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>Capacity: {selGround.capacity.toLocaleString()} spectators</div>}
                    {selGround.notes&&<div style={{marginTop:"8px",fontFamily:D.body,fontSize:"12px",color:D.textMuted,fontStyle:"italic"}}>{selGround.notes}</div>}
                  </Card>
                )}
              </div>
            );
          })()}

          {tab==="pitches"&&selGround.pitches&&(
            <div>
              <div style={{display:"flex",gap:"6px",marginBottom:"14px"}}>
                {selGround.pitches.map((p,i)=>(
                  <button key={i} onClick={()=>setSelPitch(i)} className="pressBtn" style={{
                    padding:"6px 14px",borderRadius:D.pill,cursor:"pointer",
                    border:`1px solid ${selPitch===i?D.amber+"55":D.border}`,
                    background:selPitch===i?D.amber+"12":"transparent",
                    fontFamily:D.body,fontSize:"12px",color:selPitch===i?D.amber:D.textMuted,
                  }}>Strip {p.num}</button>
                ))}
              </div>
              {pitch&&<PitchVisual p={pitch}/>}
            </div>
          )}

          {tab==="facilities"&&(
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(180px,1fr))",gap:"10px"}}>
              {Object.entries(selGround.facilities||{}).map(([k,v])=>(
                <div key={k} style={{padding:"10px 12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,textTransform:"capitalize"}}>{k.replace(/([A-Z])/g," $1")}</span>
                  <span style={{fontFamily:D.mono,fontSize:"12px",color:typeof v==="boolean"?(v?D.emerald:D.textMuted):D.amber,fontWeight:600}}>{typeof v==="boolean"?(v?"✓":"✗"):v}</span>
                </div>
              ))}
              {selGround.equipment&&Object.entries(selGround.equipment).map(([k,v])=>(
                <div key={k} style={{padding:"10px 12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,textTransform:"capitalize"}}>{k.replace(/([A-Z])/g," $1")}</span>
                  <span style={{fontFamily:D.mono,fontSize:"12px",color:D.sky}}>{v}</span>
                </div>
              ))}
            </div>
          )}

          {tab==="prep"&&(
            <Card sx={{padding:"16px"}}>
              <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"14px"}}>Preparation Schedule</div>
              {selGround.prepSchedule?(
                <div style={{display:"flex",flexDirection:"column",gap:"8px"}}>
                  {selGround.prepSchedule.split(".").filter(s=>s.trim()).map((step,i)=>(
                    <div key={i} style={{display:"flex",gap:"10px",alignItems:"flex-start",padding:"9px 12px",background:D.surf2,borderRadius:D.md}}>
                      <div style={{width:"22px",height:"22px",borderRadius:"50%",background:D.teal+"20",border:`1px solid ${D.teal}33`,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                        <span style={{fontFamily:D.mono,fontSize:"12px",color:D.teal,fontWeight:700}}>{i+1}</span>
                      </div>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{step.trim()}</span>
                    </div>
                  ))}
                </div>
              ):<div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>No preparation schedule set for this facility.</div>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The pitch report — logged against a FIXTURE, not the ground (that is
 * `ground_condition`, above). Every field is optional; `services/api`'s
 * write route refuses only a report that says nothing at all
 * ("empty_report"). Ratings are a number BESIDE the word, never instead of
 * it: `bounce` and `bounceRating` are different facts, and this form asks
 * for both without requiring either (SCRBRD_ANTIGRAVITY_ASSESSMENT.md §2.3
 * is the write-up of why a slider standing in for a feeling was refused
 * here).
 */
const PITCH_FIELDS = {
  surface:  { label: "Surface",  values: ["hard", "firm", "soft", "damp"] },
  grass:    { label: "Grass",    values: ["bare", "light", "covered", "green"] },
  bounce:   { label: "Bounce",   values: ["low", "even", "variable", "steep"] },
  pace:     { label: "Pace",     values: ["slow", "medium", "quick"] },
  favours:  { label: "Favours",  values: ["seam", "spin", "batting", "even"] },
  outfield: { label: "Outfield", values: ["fast", "medium", "slow"] },
};
function PitchReportModal({ ground, fixtures, role, onClose, said = null, onRetry }) {
  const [matchId, setMatchId] = useState(fixtures[0]?.id ?? "");
  // The route replaces the whole row, so this form holds only what was CHANGED on it, and the report is read again just
  // before it is saved, with the changes laid over it (lib/groundKept.js). A report the ground staff filed from a phone
  // while this form was open keeps every field that was not touched here.
  const [changes, setChanges] = useState({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // null | "ok" | error string
  const { rows: existing } = useLive("pitch_report", role, 0, { matchId });
  const held = existing.find((r) => r.matchId === matchId) ?? null;
  const pick = (id) => { setMatchId(id); setChanges({}); setResult(null); };
  const now = (k) => { const v = k in changes ? changes[k] : held?.[k]; return v == null ? "" : String(v); };
  const set = (k, read = (v) => v) => (v) => setChanges((c) => tapped(held, c, k, v === "" ? null : read(v)));

  const submit = async () => {
    setBusy(true); setResult(null);
    try {
      const fresh = await readLive("pitch_report", { matchId }, { fresh: true });
      if (!fresh) setResult("unread");
      else {
        await api(`/api/matches/${matchId}/pitch`, { method: "POST", body: wholeRow(PITCH_KEYS, fresh[0], changes) });
        setResult("ok");
      }
    } catch (e) {
      setResult(e.code || e.message || "error");
    }
    setBusy(false);
  };

  return (
    <Modal title={`Pitch report — ${ground.name}`} onClose={onClose} width="560px">
      {!fixtures.length && said && !["ok","empty"].includes(said.state) ? (
        <ReadState compact read={said} onRetry={onRetry} testId="pitch-report-read-state"/>
      ) : !fixtures.length ? (
        <div style={{color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>
          No fixtures are recorded at this ground yet — there is nothing to file a report against.
        </div>
      ) : result === "ok" ? (
        <div data-testid="pitch-report-saved" style={{color:D.emerald,fontFamily:D.body,fontSize:"13px",lineHeight:1.6}}>
          Saved. The duty roster and this match's fixture screen will show it.
          <div style={{marginTop:"14px"}}><Btn variant="tonal" onClick={onClose}>Close</Btn></div>
        </div>
      ) : (
        <div style={{display:"flex",flexDirection:"column",gap:"2px"}}>
          <Select label="Fixture" value={matchId} onChange={pick} data-testid="pitch-report-fixture"
            options={fixtures.map((m) => ({ value: m.id, label: `${m.awayTeam || m.awayLabel ? sidesOf(m).away.full : "TBC"} — ${m.date ? humanDay(m.date) : "no date"}` }))}/>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0 12px"}}>
            {Object.entries(PITCH_FIELDS).map(([k, { label, values }]) => (
              <Select key={k} label={label} value={now(k)} onChange={set(k)} data-testid={`pitch-report-${k}`}
                options={[{ value: "", label: "— not recorded" }, ...values]}/>
            ))}
            <Select label="Covers on" value={now("coversOn")} onChange={set("coversOn", (v) => v === "true")} data-testid="pitch-report-coversOn"
              options={[{ value: "", label: "— not recorded" }, { value: "true", label: "On" }, { value: "false", label: "Off" }]}/>
            <div/>
            <Select label="Bounce rating (1–10)" value={now("bounceRating")} onChange={set("bounceRating", Number)} data-testid="pitch-report-bounceRating"
              options={[{ value: "", label: "— not recorded" }, ...Array.from({ length: 10 }, (_, i) => String(i + 1))]}/>
            <Select label="Pace rating (1–10)" value={now("paceRating")} onChange={set("paceRating", Number)} data-testid="pitch-report-paceRating"
              options={[{ value: "", label: "— not recorded" }, ...Array.from({ length: 10 }, (_, i) => String(i + 1))]}/>
          </div>
          <label style={{display:"block",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",marginBottom:"5px"}}>Notes</label>
          <textarea data-testid="pitch-report-notes" value={now("notes")} onChange={(e)=>set("notes")(e.target.value)} rows={3}
            style={{width:"100%",padding:"9px 12px",background:D.surf2,border:`1px solid ${D.border}`,borderRadius:D.md,
              color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize,boxSizing:"border-box",resize:"vertical",marginBottom:"14px"}}/>
          {result && result !== "ok" && (
            <div data-testid="pitch-report-error" style={{color:D.roseText,fontFamily:D.body,fontSize:"12px",marginBottom:"10px"}}>
              {result === "empty_report" ? "Record at least one thing before saving." : result === "unread" ? "Could not read the report already filed, so nothing was saved. Try again." : `Could not save (${result}).`}
            </div>
          )}
          <Btn variant="primary" full disabled={busy||!matchId} data-testid="pitch-report-submit" onClick={submit}>
            {busy ? "Saving…" : "Save pitch report"}
          </Btn>
        </div>
      )}
    </Modal>
  );
}

export { FieldsView };
