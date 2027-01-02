import { D, T, inkOn } from "../design/tokens.js";
import { RR, SR, fmtOv } from "./format.js";
import { batHandOf } from "@scrbrd/scoring";
import { CommentaryCard, WagonWheel } from "./panels.jsx";
import { Btn, Card, Lbl } from "./ui.jsx";
import { Icon } from "../ui/icons.jsx";

/**
 * Undo, saying what it takes back, as the pad's own Undo does (pad.jsx Strip).
 * Drawn wherever the wrong score has just gone in and something else has the
 * screen: above full capture's keys, and on the sheets that ask for the next
 * bowler or batter over the pad the moment a ball ends an over or a stand.
 */
function UndoKey({what,onUndo,testid,lead=null}){
  if(!what||!onUndo)return null;
  return (
    <button type="button" data-testid={testid} onClick={onUndo} className="pressBtn os-state" style={{
      display:"flex",alignItems:"center",justifyContent:"center",gap:"10px",
      width:"100%",minHeight:"52px",padding:"8px 14px",borderRadius:T.radius.md,cursor:"pointer",
      border:`1px solid ${T.line.strong}`,background:T.surface.raised,
      color:T.content.primary,fontFamily:T.type.body,fontSize:"16px",fontWeight:600}}>
      <Icon name="undo-2"/>
      <span style={{minWidth:0,overflowWrap:"anywhere"}}>
        {lead&&<span style={{display:"block",fontSize:"13px",fontWeight:400,color:T.content.secondary}}>{lead}</span>}
        Undo: {what}
      </span>
    </button>
  );
}

/* ═══════════════════════════════════════════════════════
   FULL CAPTURE'S CARDS: the two at the crease, the bowler, the bowler's
   change, a penalty and the order, the field map and the commentary. Beside
   the pad on a wide screen, in the drawer on a phone (engine.jsx proCards).
═══════════════════════════════════════════════════════ */
function ProCards({inn,innings,events,setModal,fieldView,setFieldView,hidden,toggleLine}){
  const bat1=inn?.batsmen.find(b=>b.id===inn.striker);
  const bat2=inn?.batsmen.find(b=>b.id===inn.nonStriker);
  const bow=inn?.bowlers.find(b=>b.id===inn.bowler);
  return (
    <div style={{display:"flex",flexDirection:"column",gap:"12px"}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:"6px"}}>
        <Btn variant="ghost" size="sm" sx={{borderRadius:D.md}} onClick={()=>setModal("newOver")}>Chg Bowler</Btn>
        <Btn variant="ghost" size="sm" sx={{borderRadius:D.md}} onClick={()=>setModal("penalty")}>Penalty</Btn>
        <Btn variant="ghost" size="sm" sx={{borderRadius:D.md}} onClick={()=>setModal("editOrder")}>Bat Order</Btn>
      </div>
      <Card accent={D.emerald}>
        <div style={{padding:"8px 13px 5px",display:"grid",gridTemplateColumns:"1fr 28px 28px 22px 22px 38px",gap:"3px",borderBottom:"1px solid "+D.border}}>
          {["Batsman","R","B","4s","6s","SR"].map(h=>(<Lbl key={h} sx={{textAlign:h==="Batsman"?"left":"right"}}>{h}</Lbl>))}
        </div>
        {[bat1,bat2].filter(Boolean).map((b,i)=>(
          <div key={b.id} style={{padding:"7px 13px",display:"grid",gridTemplateColumns:"1fr 28px 28px 22px 22px 38px",gap:"3px",
            background:i%2?D.surf2+"44":"transparent",borderBottom:"1px solid "+D.border,alignItems:"center"}}>
            <div style={{display:"flex",alignItems:"center",gap:"5px"}}>
              {b.id===inn?.striker
                ?<div className="liveDot" style={{width:"5px",height:"5px",borderRadius:"50%",background:D.emerald,flexShrink:0}}/>
                :<div style={{width:"5px",height:"5px",flexShrink:0}}/>}
              <span style={{color:D.textPrimary,fontSize:"13px",fontFamily:D.body,fontWeight:500}}>{b.name}</span>
            </div>
            {[b.runs,b.balls,b.fours,b.sixes,SR(b.runs,b.balls)].map((v,j)=>(
              <div key={j} style={{textAlign:"right",fontFamily:D.mono,fontSize:"12px",
                fontWeight:j===0?"500":"400",
                color:j===0?D.textPrimary:j===2?D.indigo:j===3?D.amber:j===4?D.textMuted:D.textSecondary}}>{v}</div>
            ))}
          </div>
        ))}
        {!bat1&&(
          <button onClick={()=>setModal("opener")} style={{width:"100%",minHeight:"44px",padding:"10px",background:"transparent",
            border:"none",color:D.textMuted,cursor:"pointer",fontFamily:D.body,fontSize:"13px"}}>
            + Set opening pair
          </button>
        )}
      </Card>
      {bow&&(
        <Card accent={T.sport.bowling}>
          <div style={{padding:"8px 13px 5px",display:"grid",gridTemplateColumns:"1fr 34px 20px 28px 22px 38px",gap:"3px",borderBottom:"1px solid "+D.border}}>
            {["Bowler","O","M","R","W","Econ"].map(h=>(<Lbl key={h} sx={{textAlign:h==="Bowler"?"left":"right"}}>{h}</Lbl>))}
          </div>
          <div style={{padding:"7px 13px",display:"grid",gridTemplateColumns:"1fr 34px 20px 28px 22px 38px",gap:"3px",alignItems:"center"}}>
            <div style={{display:"flex",alignItems:"center",gap:"5px"}}>
              <span style={{color:T.sport.bowling,fontSize:"12px"}}><Icon name="ball"/></span>
              <span style={{color:D.textPrimary,fontSize:"13px",fontFamily:D.body,fontWeight:500}}>{bow.name}</span>
              {bow.bowlArm&&<span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:700,padding:"1px 4px",borderRadius:D.pill,
                background:`${D.violet}15`,border:`1px solid ${D.violet}33`,color:D.violetText,flexShrink:0}}>
                {bow.bowlArm==="L"?"LA":"RA"}{bow.bowlStyle==="S"?"S":bow.bowlStyle==="M"?"M":"F"}
              </span>}
            </div>
            {[fmtOv(bow.balls),bow.maidens,bow.runs,bow.wickets,RR(bow.runs,bow.balls)].map((v,i)=>(
              <div key={i} style={{textAlign:"right",fontFamily:D.mono,fontSize:"12px",
                fontWeight:i===3?"500":"400",color:i===3?D.rose:D.textPrimary}}>{v}</div>
            ))}
          </div>
        </Card>
      )}
      <Card style={{padding:"12px"}}>
        <WagonWheel ballLog={inn?.ballLog||[]} handFor={b=>batHandOf(inn,b.strikerId)} viewMode={fieldView} onViewMode={setFieldView}
          hidden={hidden} onToggle={toggleLine}/>
      </Card>
      <CommentaryCard inn={inn} innings={innings} events={events}/>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════
   SCORING BLOCKED — SCRBRD-040
   The gate, said out loud. `readiness` is scoringReadiness(inn) from
   @scrbrd/scoring — the same value the engine checks before it records a
   delivery — so what this says and what the engine enforces are one answer
   read twice. It used to be a sheet that popped open on a tap with no reason
   given, or, with no innings open, nothing at all.
═══════════════════════════════════════════════════════ */
const OVER_CODES=new Set(["innings_over","innings_closed"]);
/**
 * `cause` is what probably happened, when it is knowable (likelyCause() in
 * packages/scoring, SCRBRD-100 item 6): "7 balls in this over? …". A line
 * of its own, under the reason.
 */
function ScoringBlocked({readiness,onFix,cause=null}){
  if(!readiness||readiness.ready||!readiness.blocked?.length)return null;
  const [first,...rest]=readiness.blocked;
  // An innings that is over is not waiting on setup, so it does not get "yet".
  const lead=OVER_CODES.has(first.code)?"Can't score":"Can't score yet";
  return (
    <div role="status" aria-live="polite" data-testid="scoring-blocked" data-block={first.code}
      style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:"10px 14px",
        marginBottom:"12px",padding:"12px 14px",borderRadius:"12px",
        background:`${D.amber}12`,border:`1px solid ${D.amber}55`}}>
      <div style={{flex:"1 1 220px",minWidth:0}}>
        <div style={{fontFamily:D.body,fontSize:"14px",fontWeight:600,color:D.textPrimary,lineHeight:1.35}}>
          {lead}: {first.says}.
        </div>
        {cause&&(
          <div data-testid="scoring-blocked-cause" style={{fontFamily:T.type.body,fontSize:"14px",color:T.content.primary,marginTop:"4px",lineHeight:1.4}}>
            {cause}
          </div>
        )}
        {rest.length>0&&(
          <div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,marginTop:"3px",lineHeight:1.35}}>
            Then: {rest.map(r=>r.says).join("; ")}.
          </div>
        )}
      </div>
      {first.fix&&onFix&&(
        <button onClick={()=>onFix(first)} className="pressBtn" data-testid="scoring-blocked-fix"
          style={{flexShrink:0,minHeight:"44px",padding:"8px 16px",borderRadius:D.pill,cursor:"pointer",
            border:`1px solid ${D.actEdge}`,background:D.gradMain,color:D.actInk,
            fontFamily:D.head,fontSize:"13px",fontWeight:700,letterSpacing:"0.02em"}}>
          {first.fix}
        </button>
      )}
    </div>
  );
}

export { ProCards, ScoringBlocked, UndoKey };
