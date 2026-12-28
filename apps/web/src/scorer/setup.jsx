import { useState } from "react";
import { D, T } from "../design/tokens.js";
import { INT_TEAMS } from "./teams.js";
import { Btn, GS, Glass, Lbl } from "./ui.jsx";
import { savedWords, lineUp } from "../lib/practice.js";
import { NEXT_WORDS, backWords, demoCfg, firstIndex, rosterSquad, stepLine } from "../lib/matchSetup.js";
import { Icon } from "../ui/icons.jsx";
import { OpenersStep, SetupSteps, SetupToss, WhatToRecord, setupStyles } from "./matchSetup.jsx";
import { ExitBar } from "./pad.jsx";
import { SquadEditor, sideReady } from "./practice.jsx";

/**
 * The scorer's start screen: the way into a Practice Match (PracticeEntry),
 * and the demonstration match below it.
 *
 * The demonstration is set up as every match is (redesign slice 21,
 * lib/matchSetup.js): the same four steps, in the same order and words, on
 * the Practice Match's components and today's tokens. Its sides come from
 * the demonstration's rosters (scorer/teams.js), so what is known is not
 * asked: each side's list comes filled in, the first eleven in, the twelfth
 * as twelfth man, and the scorer moves anyone he wants. The toss starts
 * unanswered (Q12). The config it starts the pad on is the one this screen
 * always built (demoCfg), so the same answers open the same events.
 */

/* ═══════════════════════════════════════════════════════
   PRACTICE MATCH, FROM THE START SCREEN
   "Start practice match" is the way in. A practice match still in progress is
   offered first: Resume, with the score and when it was last saved. The list
   of them is one tap away. Everything about them is kept on this phone
   (lib/practice.js), and the card says so.
═══════════════════════════════════════════════════════ */
// `onPilotList` (PILOT_MATCH_PHASE2): My Pilot Matches, offered once phase 2
// is on for this account or a Pilot Match is on this phone; null otherwise.
function PracticeEntry({offer,onStart,onList,onResume,onPilotList=null}){
  const score=(offer?.lines||[]).map(l=>`${l.team} ${l.runs}/${l.wickets} (${Math.floor(l.balls/6)}.${l.balls%6})`).join(" · ");
  return (
    <div data-testid="practice-entry" style={{width:"100%",maxWidth:"520px",display:"flex",flexDirection:"column",gap:"10px",marginBottom:"16px"}}>
      {offer&&(
        <Glass style={{padding:"16px 18px"}}>
          <div data-testid="practice-resume-card" style={{display:"flex",flexDirection:"column",gap:"10px"}}>
            <Lbl>{offer.pilot?"Pilot match in progress":"Practice match in progress"}</Lbl>
            <div style={{fontFamily:D.body,fontSize:"16px",fontWeight:600,color:D.textPrimary,overflowWrap:"anywhere"}}>{offer.title}</div>
            <div style={{fontFamily:D.body,fontSize:"14px",color:D.textSecondary,overflowWrap:"anywhere"}}>
              {score||"Nothing scored yet"}
            </div>
            <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Last saved {savedWords(offer.savedAt)}</div>
            <Btn variant="live" size="lg" full data-testid="practice-resume" onClick={()=>onResume(offer.id)} sx={{borderRadius:D.md}}>Resume</Btn>
          </div>
        </Glass>
      )}
      {/* Secondary always: the screen's one primary is the demonstration step's own Next (slice 21). */}
      <Btn variant="tonal" size="lg" full data-testid="start-practice" onClick={onStart} sx={{borderRadius:D.md}}>
        Start practice match
      </Btn>
      <Btn variant="ghost" size="lg" full data-testid="practice-list-open" onClick={onList} sx={{borderRadius:D.md}}>
        Practice matches
      </Btn>
      {onPilotList&&(
        <Btn variant="ghost" size="lg" full data-testid="pilot-list-open" onClick={onPilotList} sx={{borderRadius:D.md}}>
          My Pilot Matches
        </Btn>
      )}
      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,textAlign:"center"}}>
        A practice match is kept on this phone only. It is never sent anywhere or counted.
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   SETUP SCREEN
═══════════════════════════════════════════════════════ */
const fieldStyle = () => ({
  width: "100%", minHeight: "48px", boxSizing: "border-box", padding: `0 ${T.space.md}`, borderRadius: T.radius.md,
  border: `1px solid ${T.content.tertiary}`, background: T.surface.interactive, color: T.content.primary,
  fontFamily: T.type.body, fontSize: T.role.control.fontSize,
});
const pickStyle = (on) => ({
  minHeight: "44px", minWidth: "56px", padding: `0 ${T.space.md}`, borderRadius: T.radius.pill, cursor: "pointer",
  fontFamily: T.type.body, fontSize: "16px", fontWeight: on ? 700 : 500, color: T.content.primary,
  background: on ? T.surface.overlay : T.surface.interactive, border: `${on ? 2 : 1}px solid ${on ? T.content.primary : T.line.strong}`,
});
const DEMO_OVERS = [10, 20, 40, 50];
const S = setupStyles;

/** The demonstration's sides that may bowl, from its roster; a name it does not know may. @param {string} key @param {string[]} xi */
const bowlersOf = (key, xi) => xi.filter((n) => INT_TEAMS[key]?.players.find((p) => p.name === n)?.bowl !== false);

// `practice` is the Practice Match way in (see PracticeEntry): { offer,
// onStart, onList, onResume }. Absent, the screen is what it always was.
function SetupScreen({onStart,practice=null,exit=null}){
  const[step,setStep]=useState(0);
  const[team1,setTeam1]=useState("");
  const[team2,setTeam2]=useState("");
  const[overs,setOvers]=useState(20);
  // Declared for both innings (SCRBRD-039). Full — "shot, exact point" — is
  // what the three-phase pad does on every ball, so the default declares
  // what is captured.
  const[captureProfile,setCaptureProfile]=useState("full");
  // Each side's list, and the side it was filled for: a side changed on the
  // first step comes back filled from its own roster.
  const[squads,setSquads]=useState([[],[]]);
  const[filledFor,setFilledFor]=useState(["",""]);
  const[tossAt,setTossAt]=useState({toss:null,bat:null});
  const teamsOk=!!team1&&!!team2&&team1!==team2;
  const sidesOk=squads.every((sq)=>sq.length>0&&sideReady(sq));
  const toSides=()=>{
    if(!teamsOk)return;
    const keys=[team1,team2];
    setSquads((sq)=>sq.map((s,i)=>(filledFor[i]===keys[i]&&s.length?s:rosterSquad(INT_TEAMS[keys[i]]))));
    setFilledFor(keys);
    setStep(1);
  };
  const first=firstIndex(tossAt);
  const keys=[team1,team2];
  return (
    <>
    {/* On its later steps a step is all there is: its way back, its name, and what it asks. */}
    {step>0?(
      <ExitBar back={
        <button type="button" className="pressBtn" data-testid="demo-back" onClick={()=>setStep(step-1)} aria-label={backWords(step-1)}
          style={{...S.secondary(),display:"inline-flex",alignItems:"center",gap:T.space.xs,flexShrink:0}}>
          <Icon name="chevron-left"/>Back
        </button>
      }>
        <h1 id="demo-setup-h" style={{margin:0,fontFamily:T.type.body,fontSize:"16px",fontWeight:700,lineHeight:1.2,color:T.content.primary}}>Demonstration match</h1>
        <p data-testid="demo-step-line" style={{...S.body(),fontSize:"13px"}}>{stepLine(step)}</p>
      </ExitBar>
    ):exit&&<ExitBar back={exit}/>}
    <div style={{minHeight:"100vh",background:D.base,display:"flex",flexDirection:"column",alignItems:"center",
      justifyContent:"flex-start",padding:step>0?"8px":"16px"}}>
      <GS/>
      {step===0&&(
        <div style={{textAlign:"center",marginBottom:"20px"}}>
          <div style={{fontFamily:D.head,fontSize:"clamp(32px,7vw,60px)",fontWeight:800,letterSpacing:"0.04em",
            background:T.light.cobalt,WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",
            backgroundClip:"text",lineHeight:1,marginBottom:"4px"}}>SCRBRD</div>
          <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:400,color:D.textMuted,
            letterSpacing:"0.2em",textTransform:"uppercase"}}>Cricket Match Centre</div>
        </div>
      )}
      {step===0&&practice&&<PracticeEntry {...practice}/>}
      <section data-testid="demo-setup" aria-labelledby="demo-setup-h" style={{width:"100%",maxWidth:"520px",display:"grid",gap:step>0?T.space.sm:T.space.md}}>
        {step===0&&(
          <div style={{display:"grid",gap:T.space.xs}}>
            <h2 id="demo-setup-h" style={{...S.h2(),textAlign:"center"}}>Demonstration match</h2>
            <p data-testid="demo-step-line" style={{...S.body(),textAlign:"center"}}>{stepLine(step)}</p>
          </div>
        )}
        <SetupSteps at={step} onGo={setStep}/>
        {step===0&&(
          <>
            <section style={S.card()} aria-labelledby="demo-sides-h">
              <h3 id="demo-sides-h" style={S.h2()}>The two sides</h3>
              {[0,1].map((i)=>(
                <label key={i} style={{display:"grid",gap:T.space.xs}}>
                  <span style={{...T.role.label,color:T.content.secondary}}>{i===0?"First side":"Second side"}</span>
                  <select value={keys[i]} data-testid={`demo-team-${i}`} aria-label={i===0?"First side":"Second side"} style={fieldStyle()}
                    onChange={(e)=>(i===0?setTeam1:setTeam2)(e.target.value)}>
                    <option value="">Choose&hellip;</option>
                    {Object.keys(INT_TEAMS).map((name)=><option key={name} value={name} disabled={name===keys[1-i]}>{name}</option>)}
                  </select>
                </label>
              ))}
              {team1&&team2&&team1===team2&&<p role="status" style={{...S.body(),color:T.semantic.criticalText}}>The two sides must be different.</p>}
            </section>
            <section style={S.card()} aria-labelledby="demo-overs-h">
              <h3 id="demo-overs-h" style={S.h2()}>Overs per innings</h3>
              <div role="radiogroup" aria-labelledby="demo-overs-h" style={{display:"flex",flexWrap:"wrap",gap:T.space.sm}}>
                {DEMO_OVERS.map((o)=>(
                  <button key={o} type="button" role="radio" aria-checked={overs===o} data-testid={`demo-overs-${o}`} className="pressBtn"
                    onClick={()=>setOvers(o)} style={pickStyle(overs===o)}>{o}</button>
                ))}
              </div>
            </section>
            <WhatToRecord value={captureProfile} onChange={setCaptureProfile}/>
            <button type="button" className="pressBtn" data-testid="demo-next" disabled={!teamsOk} onClick={toSides} style={S.primary(teamsOk)}>{NEXT_WORDS.match}</button>
          </>
        )}
        {step===1&&(
          <>
            <p style={{...S.body(),fontSize:"13px"}}>Hold a player and drag him, or tap him. The first eleven bat in this order.</p>
            {[0,1].map((i)=>(
              <SquadEditor key={i} i={i} name={keys[i]} players={squads[i]} typing={false}
                onChange={(p)=>setSquads((sq)=>sq.map((s,k)=>(k===i?p:s)))}/>
            ))}
            <button type="button" className="pressBtn" data-testid="demo-next" disabled={!sidesOk} onClick={()=>sidesOk&&setStep(2)} style={S.primary(sidesOk)}>{NEXT_WORDS.sides}</button>
          </>
        )}
        {step===2&&(
          <SetupToss home={team1} away={team2} toss={tossAt.toss} bat={tossAt.bat}
            onChange={setTossAt} onConfirm={()=>firstIndex(tossAt)!=null&&setStep(3)}/>
        )}
        {step===3&&first!=null&&(()=>{
          const xi=squads.map((sq)=>lineUp(sq).xi);
          return (
            <OpenersStep key={first}
              batName={keys[first]} bowlName={keys[1-first]}
              batters={xi[first]} bowlers={bowlersOf(keys[1-first],xi[1-first])}
              onStart={(opener1,opener2,openBowler)=>onStart(demoCfg({
                team1, team2, overs, toss:tossAt.toss, bat:tossAt.bat, captureProfile, squads, opener1, opener2, openBowler,
              }))}/>
          );
        })()}
      </section>
    </div>
    </>
  );
}

export { SetupScreen };
