import { useEffect, useRef, useState } from "react";
import { D } from "../design/tokens.js";
import { humanDay, pctDays, severityColor, today } from "../lib/format.js";
import { signedIn } from "../lib/api.js";
import { officeHolds } from "../lib/session.js";
import { holds } from "../lib/family.js";
import { Avatar, Badge, Card, KPICard, ProgressBar, ReadState, SectionHeader } from "../ui/primitives.jsx";
import { isCovered } from "../lib/secondStep.js";
import { Covered, CoveredField } from "../ui/covered.jsx";
import { useLive } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { AVAILABILITY_ONLY, hasLeftSchool, injuryCounts, injuryMasked, injuryReach, injuryShown, isOpenInjury, phaseWord, reachLine, severityWord } from "../lib/injury.js";
import { HurtToLook } from "./hurtlook.jsx";
import { InjuryHistory, RecordInjuryForm, ReviewForm, ReviewsDue } from "./injuryreview.jsx";

// ══════════════════════════════════════════════════════
//  WHO'S OUT (the injuries view; Stitch slice 33)
//
//  It says first what this reader may see, from what the read returned
//  (lib/injury.js injuryReach): the injury, or "Availability only. The injury
//  is not shown to you." A masked column is left out, never drawn as a
//  placeholder, so nothing on the screen hints at what was not sent.
//
//  Everybody who reads an injury reads it here, at their own tier: the
//  database masks the columns (db/09, db/111) and this screen draws what came
//  back. Three things are the physio's alone (GA-I19, medical.write): the
//  "Reviews due" list, the Record form and the Review form. None of them is
//  drawn for anybody else, and nobody else's screen asks for the list (D5).
//
//  Type is 12px at the smallest and every control is 44px tall.
// ══════════════════════════════════════════════════════

function InjuryView({ role }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  // Retry bumps the nonce both reads share: the same reads, the same role.
  const [nonce, setNonce] = useState(0);
  const playersRead = useLive("players", role, nonce);
  const PLAYERS = playersRead.rows;
  const [selId, setSelId] = useState(/** @type {string | null} */ (null));
  const injuriesRead = useLive("injuries", role, nonce);
  const injV = injuriesRead.rows;
  const sel = selId ? injV.find((i) => i.id === selId) ?? null : null;
  // "Active injuries 0" over a read that failed is a count nobody made, and it
  // is the figure a coach acts on. A count is drawn only of an answer (GA-I08).
  const injSaid = readState(injuriesRead, { what: "the injury list" });
  const injAnswered = injSaid.state === "ok" || injSaid.state === "empty";
  const plSaid = readState(playersRead, { what: "the players" });
  const plAnswered = plSaid.state === "ok" || plSaid.state === "empty";
  const n = (answered, v) => (answered ? v : "—");
  // The side's fitness count is the team-mates' health (K3, db/55): drawn only
  // where the players read handed this reader a fitness word at all. A pupil's
  // comes back NULL for every team-mate, so he has no tile.
  const seesSide = PLAYERS.some((p) => p.fitness != null);
  // What the injuries read gave this reader, row by row (slice 33): never the
  // role's guess. Phase and severity are the nature tier and arrive NULL with
  // the injury, so where any row is availability only the first tile counts
  // who is out (restricted) and there is no phase tile (GA-I19 D7).
  const reach = injAnswered ? injuryReach(injV) : "none";
  const seesNature = reach === "nature";
  // The second sign-in step keeps what the injury is shut: said once at the
  // top in place of the line about what this role may see, which is not why.
  const shut = isCovered(injuriesRead, "medical.nature.read", "medical.details.read");
  const saysReach = shut ? null : reachLine(reach);
  const reread = () => setNonce((x) => x + 1);
  const counts = injuryCounts(injV, { natureTier: seesNature, now: today });
  // The physio's three pieces. A courtesy to everybody else's screen, not a
  // gate: the functions behind the two forms refuse the same write from anyone.
  const physio = signedIn() && holds(role, "medical.write") && officeHolds("medical.write");

  const nameOf = (id) => PLAYERS.find((p) => p.id === id)?.name ?? "Player";

  const [recording, setRecording] = useState(false);
  // The boy who came off hurt that this injury is recorded from (db/226), or nobody.
  const [from, setFrom] = useState(/** @type {any} */ (null));
  const [reviewing, setReviewing] = useState(false);
  const [saved, setSaved] = useState("");
  const recordBtn = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const reviewBtn = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const opener = useRef(/** @type {HTMLElement | null} */ (null));
  const focusDetail = useRef(false);

  // Opening an injury (from the list or from the worklist) moves focus to its
  // heading, so a keyboard or screen-reader user lands where the page changed;
  // closing it hands focus back to what opened it.
  const open = (/** @type {string} */ id, /** @type {HTMLElement | null} */ from = null) => {
    opener.current = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    focusDetail.current = true;
    setReviewing(false);
    setSelId(id);
  };
  const close = () => {
    setSelId(null); setReviewing(false);
    const back = opener.current;
    requestAnimationFrame(() => { if (back && back.isConnected) back.focus(); else recordBtn.current?.focus(); });
  };
  useEffect(() => {
    if (sel && focusDetail.current) {
      focusDetail.current = false;
      heading.current?.focus();
      // Under the list on a phone, so its heading comes to the top, clear of the header: at the foot of the screen
      // the tap looked as if it had done nothing.
      heading.current?.scrollIntoView?.({ block: window.matchMedia?.("(max-width: 900px)").matches ? "start" : "nearest" });
    }
  }, [sel?.id]);                                                    // eslint-disable-line react-hooks/exhaustive-deps -- on arrival at an injury only

  const afterSave = (/** @type {string} */ words, /** @type {React.RefObject<HTMLButtonElement | null>} */ back, /** @type {() => void} */ shut) => {
    shut(); setSaved(words); setNonce((x) => x + 1);
    requestAnimationFrame(() => back.current?.focus());
  };

  const text = { fontFamily: D.body, fontSize: "12px" };
  return (
    <div className="os-page">
      <SectionHeader title="Who's out" sub="Injuries only: who cannot play, and when each is back. Who has said no to a match is on Squad." color={D.rose}
        actions={physio && (
          <button type="button" ref={recordBtn} className="pressBtn" data-testid="record-injury-open" aria-expanded={recording}
            onClick={() => { setSaved(""); setFrom(null); setRecording((r) => !r); }}
            style={{minHeight:"44px",padding:"0 18px",borderRadius:D.pill,border:`1px solid ${D.border}`,background:"transparent",color:D.textPrimary,cursor:"pointer",fontFamily:D.head,fontSize:"13px",fontWeight:700}}>
            Record an injury
          </button>
        )}/>

      {/* What this reader may see, said first and from the rows themselves. */}
      {saysReach && (
        <p data-testid="injury-reach" data-reach={reach}
          style={{...text,fontSize:"14px",lineHeight:1.5,color:D.textPrimary,margin:"0 0 16px",padding:"10px 14px",borderRadius:D.md,border:`1px solid ${D.border}`,background:D.surf2}}>
          {saysReach}
        </p>
      )}

      {shut && injSaid.state === "ok" && (
        <div style={{margin:"0 0 16px",borderRadius:D.md,border:`1px solid ${D.border}`,background:D.surf2}}>
          <Covered step={injuriesRead.step} compact onRetry={reread} testId="injuries-covered"/>
        </div>
      )}

      {saved && <p role="status" data-testid="injury-saved" style={{...text,fontSize:"14px",color:D.textPrimary,margin:"0 0 16px"}}>{saved}</p>}

      {physio && recording && (
        <div style={{marginBottom:"16px"}}>
          <RecordInjuryForm key={from?.id ?? "new"} players={PLAYERS} from={from}
            onSaved={(words) => afterSave(words, recordBtn, () => setRecording(false))}
            onCancel={() => { setRecording(false); requestAnimationFrame(() => recordBtn.current?.focus()); }}/>
        </div>
      )}

      {/* Who came off hurt at a match and has not been looked at (db/226). */}
      {signedIn() && (
        <HurtToLook role={role} nonce={nonce} names={nameOf} onRecord={(r) => { setSaved(""); setFrom(r); setRecording(true); }}
          onDone={(words) => { setSaved(words); reread(); }} onRetry={reread}/>
      )}

      {/* The physio's worklist: her list alone, with no count anywhere else (D5, D8). */}
      {physio && (
        <div style={{marginBottom:"24px"}}>
          <ReviewsDue role={role} nonce={nonce} names={nameOf} onOpen={(id) => open(id)} onRetry={reread}/>
        </div>
      )}

      {/* 156px holds "Rehabilitating" whole. At 320 two of them do not fit, so each tile has its own row. */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,156px),1fr))",gap:"12px",marginBottom:"24px"}}>
        {seesNature
          ? <KPICard label="Injured"        value={n(injAnswered, counts.injured)} icon="bandage" color={D.rose}/>
          : <KPICard label="Out"            value={n(injAnswered, counts.out)}     icon="bandage" color={D.rose}/>}
        {seesNature&&<KPICard label="Rehabilitating" value={n(injAnswered, counts.rehab)} icon="dumbbell" color={D.orange}/>}
        <KPICard label="Back within a week"  value={n(injAnswered, counts.returningSoon)} icon="circle-check" color={D.amber}/>
        {seesSide&&<KPICard label="Not injured"     value={n(plAnswered, PLAYERS.filter(p=>p.fitness==="fit").length)} icon="footprints" color={D.emerald}/>}
      </div>
      {injSaid.state!=="ok"&&<Card sx={{marginBottom:"16px"}}><ReadState read={injSaid} onRetry={()=>setNonce(x=>x+1)} icon="bandage" testId="injuries-read-state"/></Card>}
      {injSaid.state==="ok"&&plSaid.state==="failed"&&<Card sx={{marginBottom:"16px"}}><ReadState compact read={plSaid} onRetry={()=>setNonce(x=>x+1)} testId="injuries-players-read-state"/></Card>}

      <div style={{display:"grid",gridTemplateColumns:"var(--g-side-r,1fr 340px)",gap:"16px",alignItems:"start"}}>
        <ul style={{display:"flex",flexDirection:"column",gap:"10px",listStyle:"none",margin:0,padding:0}} aria-label="Injuries">
          {injV.map(inj=>{
            const player = PLAYERS.find(p=>p.id===inj.player);
            const hasRtw = Boolean(inj.rtw);
            const pct = inj.phase==="cleared" ? 100 : hasRtw ? pctDays(inj.dateInj, inj.rtw) : null;
            // Below nought the day has passed: it was called "today" for ever after.
            const daysLeft = hasRtw ? Math.ceil((new Date(inj.rtw)-today)/(1000*60*60*24)) : null;
            const sc = severityColor(inj.severity);
            const on = sel?.id===inj.id;
            return (
              <li key={inj.id}>
                <button type="button" onClick={(e)=>open(inj.id, e.currentTarget)} aria-pressed={on} data-testid={`injury-${inj.id}`}
                  className="card-hover" style={{
                    display:"block",width:"100%",textAlign:"left",cursor:"pointer",padding:"14px 16px",minHeight:"44px",
                    border:`1px solid ${on?sc+"55":D.border}`,borderRadius:D.lg,color:"inherit",
                    background:on?sc+"06":D.surf1,
                  }}>
                  <span style={{display:"flex",gap:"12px",alignItems:"flex-start"}}>
                    <Avatar name={player?.name||"?"} size={40} color={sc}/>
                    <span style={{flex:1,minWidth:0,display:"block"}}>
                      <span style={{display:"flex",alignItems:"center",gap:"8px",marginBottom:"4px",flexWrap:"wrap"}}>
                        <span style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary}}>{player?.name}</span>
                        {severityWord(inj.severity)&&<Badge color={sc}>{severityWord(inj.severity)}</Badge>}
                        <Badge color={inj.restricted?D.rose:D.emerald}>{inj.restricted?"Restricted":"Not restricted"}</Badge>
                        {hasLeftSchool(inj)&&<Badge color={D.textMuted} data-testid={`left-school-${inj.id}`}>Left the school</Badge>}
                      </span>
                      {injuryShown(inj)
                        ? <span style={{display:"block",...text,fontWeight:500,color:sc,marginBottom:"4px",overflowWrap:"anywhere"}}>{inj.type}</span>
                        // Said on the row only where the list is mixed; where every row is
                        // availability only, the line at the top has said it once.
                        : reach==="mixed"&&!shut&&injuryMasked(inj)&&<span data-testid={`injury-availability-only-${inj.id}`} style={{display:"block",...text,color:D.textSecondary,marginBottom:"4px"}}>{AVAILABILITY_ONLY}</span>}
                      {(phaseWord(inj.phase)||inj.physio)&&(
                        <span style={{display:"block",...text,color:D.textMuted,marginBottom:"8px"}}>
                          {phaseWord(inj.phase)&&<>Phase: <span style={{color:D.textSecondary,fontWeight:500}}>{phaseWord(inj.phase)}</span></>}{phaseWord(inj.phase)&&inj.physio?" · ":""}{inj.physio ? `Physio: ${inj.physio}` : ""}
                        </span>
                      )}
                      {pct!==null&&(
                        <span style={{display:"block",marginBottom:"4px"}}>
                          <span style={{display:"flex",justifyContent:"space-between",marginBottom:"4px"}}>
                            <span style={{fontFamily:D.mono,...{fontSize:"12px"},color:D.textMuted}}>Towards his return</span>
                            <span style={{fontFamily:D.mono,fontSize:"12px",color:sc,fontWeight:600}}>{pct}%</span>
                          </span>
                          <ProgressBar pct={pct} color={sc} height={6}/>
                        </span>
                      )}
                      <span style={{display:"flex",justifyContent:"space-between",gap:"8px",flexWrap:"wrap"}}>
                        <span style={{...text,color:D.textMuted}}>Injured on {humanDay(inj.dateInj)}</span>
                        <span style={{...text,color:daysLeft!==null&&daysLeft<=3?D.emerald:D.textMuted}}>{hasRtw?`Back ${humanDay(inj.rtw)}${daysLeft===0?" (today)":daysLeft>0&&daysLeft<=3?` (in ${daysLeft} day${daysLeft===1?"":"s"})`:""}`:"No return date set"}</span>
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {/* Detail panel */}
        {sel&&(()=>{
          const player = PLAYERS.find(p=>p.id===sel.player);
          const sc = severityColor(sel.severity);
          const hasRtw = Boolean(sel.rtw);
          const pct = sel.phase==="cleared" ? 100 : hasRtw ? pctDays(sel.dateInj, sel.rtw) : null;
          const daysLeft = hasRtw ? Math.max(0,Math.ceil((new Date(sel.rtw)-today)/(1000*60*60*24))) : null;
          const open_ = isOpenInjury(sel);
          // A fact the read did not send is left out, not drawn as "—".
          const facts = [
            ...(phaseWord(sel.phase) ? [["Phase",phaseWord(sel.phase)]] : []),
            ...(sel.physio ? [["Physio",sel.physio]] : []),
            ["Injured on",humanDay(sel.dateInj)],
            ["Back on",hasRtw?humanDay(sel.rtw):"Not set"],
            ["Days to go",daysLeft===null?"—":`${daysLeft} day${daysLeft===1?"":"s"}`],
            // The physio's clock: hers alone (D5). Nobody else is shown a review date.
            ...(physio && open_ && sel.nextReviewOn ? [["Next review",humanDay(sel.nextReviewOn)]] : []),
          ];
          return (
            <Card sx={{padding:"16px",position:"sticky",top:"16px"}} data-testid="injury-detail" role="region" aria-labelledby="injury-detail-title">
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"16px"}}>
                <h3 id="injury-detail-title" ref={heading} tabIndex={-1} style={{scrollMarginTop:"96px",fontFamily:D.head,fontSize:"15px",fontWeight:700,color:D.textPrimary,margin:0}}>{injuryMasked(sel) ? "Availability" : "The injury"}</h3>
                <button type="button" onClick={close} aria-label="Close" data-testid="injury-close"
                  style={{minWidth:"44px",minHeight:"44px",background:"none",border:"none",cursor:"pointer",color:D.textMuted,fontSize:"18px"}}><span aria-hidden="true">✕</span></button>
              </div>
              <div style={{textAlign:"center",padding:"16px",background:sc+"10",borderRadius:D.md,border:`1px solid ${sc}22`,marginBottom:"14px"}}>
                <Avatar name={player?.name||"?"} size={56} color={sc}/>
                <div style={{fontFamily:D.head,fontSize:"16px",fontWeight:700,color:D.textPrimary,marginTop:"10px"}}>{player?.name}</div>
                {!injuryMasked(sel)
                  ? injuryShown(sel)&&<div style={{...text,fontSize:"13px",color:sc,marginTop:"3px",fontWeight:500}}>{sel.type}</div>
                  : <div data-testid="injury-detail-availability-only" style={{...text,fontSize:"13px",color:D.textSecondary,marginTop:"3px"}}>{shut ? <CoveredField from={injuriesRead}/> : AVAILABILITY_ONLY}</div>}
                <div style={{display:"flex",justifyContent:"center",gap:"6px",flexWrap:"wrap",marginTop:"6px"}}>
                  {severityWord(sel.severity)&&<Badge color={sc}>{severityWord(sel.severity)}</Badge>}
                  {hasLeftSchool(sel)&&<Badge color={D.textMuted} data-testid="left-school-detail">Left the school</Badge>}
                </div>
                {hasLeftSchool(sel)&&<p style={{...text,color:D.textSecondary,margin:"8px 0 0"}}>{physio?"He has left the school. His record is kept for reading, and he is not on your list.":"He has left the school. His record is kept for reading."}</p>}
              </div>

              <dl style={{margin:0}}>
                {facts.map(([l,v])=>(
                  <div key={l} style={{display:"flex",justifyContent:"space-between",gap:"8px",padding:"7px 0",borderBottom:`1px solid ${D.border}`}}>
                    <dt style={{...text,color:D.textMuted}}>{l}</dt>
                    <dd style={{fontFamily:D.mono,fontSize:"12px",margin:0,color:l==="Days to go"&&daysLeft!==null&&daysLeft<=3?D.emerald:D.textPrimary,fontWeight:500}}>{v}</dd>
                  </div>
                ))}
              </dl>

              {pct!==null&&(
                <div style={{marginTop:"12px",marginBottom:"12px"}}>
                  <div style={{display:"flex",justifyContent:"space-between",marginBottom:"6px"}}>
                    <span style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.06em"}}>TOWARDS HIS RETURN</span>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:sc}}>{pct}%</span>
                  </div>
                  <ProgressBar pct={pct} color={sc} height={8}/>
                </div>
              )}

              {/* The clinical note is drawn where the database returned one: the clinical tier, and no further. */}
              {sel.notes&&(
                <div style={{background:D.surf2,borderRadius:D.md,padding:"10px 12px",margin:"12px 0"}} data-testid="injury-clinical-notes">
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"6px"}}>CLINICAL NOTES</div>
                  <p style={{...text,fontSize:"13px",color:D.textSecondary,lineHeight:1.5,margin:0}}>{sel.notes}</p>
                </div>
              )}

              {shut&&!sel.notes&&(
                <div style={{background:D.surf2,borderRadius:D.md,padding:"10px 12px",margin:"12px 0"}} data-testid="injury-clinical-covered">
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"6px"}}>CLINICAL NOTES</div>
                  <CoveredField from={injuriesRead}/>
                </div>
              )}

              {physio&&(
                <div style={{display:"grid",gap:"12px",margin:"12px 0"}}>
                  {open_ ? (
                    <button type="button" ref={reviewBtn} className="pressBtn" data-testid="review-open" aria-expanded={reviewing}
                      onClick={()=>{setSaved("");setReviewing(r=>!r);}}
                      style={{minHeight:"44px",padding:"0 18px",borderRadius:D.pill,border:`1px solid ${D.border}`,background:"transparent",color:D.textPrimary,cursor:"pointer",fontFamily:D.head,fontSize:"13px",fontWeight:700}}>
                      Review this injury
                    </button>
                  ) : (
                    <p style={{...text,fontSize:"13px",color:D.textSecondary,margin:0}} data-testid="review-closed">This injury is cleared. If he is hurt again, record a new injury.</p>
                  )}
                  {open_&&reviewing&&(
                    <ReviewForm key={sel.id} injury={sel}
                      onSaved={(words)=>afterSave(words, reviewBtn, ()=>setReviewing(false))}
                      onCancel={()=>{setReviewing(false);requestAnimationFrame(()=>reviewBtn.current?.focus());}}/>
                  )}
                </div>
              )}

              <div style={{marginTop:"12px"}}>
                <InjuryHistory injuryId={sel.id} role={role} nonce={nonce} physio={physio} recordingNote={sel.notes} onRetry={reread}/>
              </div>
            </Card>
          );
        })()}
      </div>

    </div>
  );
}

export { InjuryView };
