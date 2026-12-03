import { Suspense, lazy, useState, useEffect } from "react";
import { ROLES } from "../design/roles.js";
import { D, T, inkOn, px, textOn, themed } from "../design/tokens.js";
import { atLeast, bookNote, fitnessColor, humanDate, stat } from "../lib/format.js";
import { signedIn } from "../lib/api.js";
import { can, filterRecord, holdsCapability } from "../rbac/index.js";
import { Avatar, Badge, Card, EmptyState, Pill, ReadState, SectionHeader, Select } from "../ui/primitives.jsx";
import { OverallRadar } from "../ui/overallRadar.jsx";
import { ShotHeatMap, ShotSpider, ShotWheel } from "../scorer/charts.jsx";
import { WagonAnalysisPanel } from "../scorer/wagonAnalysisPanel.jsx";
import { useLive, usePlayersWithCareerState, useRows, useSkills } from "../lib/live.js";
import { readStateFor } from "../lib/readState.js";
import { holdsAsHeld } from "../lib/held.js";
import { ConductTab } from "./discipline.jsx";
import { readsConduct } from "../rbac/conduct.js";
import { Icon } from "../ui/icons.jsx";
import { SourceLine } from "../ui/sourceLine.jsx";
import { Sourced } from "../ui/sourced.jsx";
import { SRC_BALLS, SRC_RECORD, WINDOW_ALL, dateWindow } from "../lib/sourceWords.js";
import { MIN_BALLS_BOWLED, MIN_BALLS_FACED } from "@scrbrd/scoring";
import { SealMark } from "../ui/sealMark.jsx";
import { rowRate } from "../lib/compare.js";
import { honourWords, isSealed, isWithdrawn, provenanceOf } from "../lib/recognitionWords.js";

// ══════════════════════════════════════════════════════
//  SETTINGS / RBAC VIEW
// ══════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════
//  SETTINGS / RBAC VIEW  — updated with new roles
// ══════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════
//  PROFILES VIEW  — universal rich profiles
// ══════════════════════════════════════════════════════
/**
 * `addressed`: the player an address named (/app/players/:id, lib/things.js). Opened on him where the roster
 * read holds him; where it does not, the page says it is not one this account can open, and shows nothing of
 * him. `onSelectPlayer`: the shell keeps the address on the player in view.
 */
function ProfilesView({ role, profileTarget, onClearTarget, addressed = null, onSelectPlayer = null }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const COACHES = useRows("coaches", role);
  const INJURIES = useRows("injuries", role);
  // A player's fitness is his health (K3, db/55; CSA p52): drawn only for a
  // role that reads the injury status tier, never for a pupil looking at a
  // team-mate. His own injury reaches him through selfaccess, on Injuries.
  const seesFitness = holdsCapability(role, "medical.status.read");
  // Retry re-runs the roster, its career figures and the skills read together,
  // each with the same role and params: it cannot widen what any of them asks.
  const [nonce, setNonce] = useState(0);
  const retry = () => setNonce(n => n + 1);
  const CAREER = usePlayersWithCareerState(role, nonce);
  const PLAYERS = CAREER.rows;
  // Two reads behind the roster. A career read that failed beside players who
  // arrived is said (partial), never drawn as players who have not played.
  const rosterRead = CAREER.read;
  const skillsRead = useSkills(role, nonce);
  const SKILLS_MATRIX = skillsRead.skills;
  const mayReadSkills = holdsAsHeld(role, "player.development.read");
  const STAFF = useRows("staff", role);
  const TRAINING_SESSIONS = useRows("training", role);
  // How a boy is out, and how a bowler takes his wickets — one fetch, long
  // form, filtered per player where the career tab draws it. No mock
  // fallback exists for this resource (see up48): a signed-out session gets
  // an honest "sign in" line rather than an invented figure.
  const DISMISSAL_BREAKDOWN = useLive("dismissal_breakdown", role, nonce);
  const [cat,     setCat]     = useState("players");   // players | coaches | staff
  const [selId,   setSelId]   = useState(profileTarget || null);
  // A boy's page opens on his Journey (Kameel, 3 Dec 2026); a coach's on its overview.
  const [tab,     setTab]     = useState("journey");
  const [teamF,   setTeamF]   = useState("all");

  // Resolve target on first render, then consume it so a later manual
  // visit to Profiles doesn't re-select a stale deep-link target.
  useEffect(()=>{ if(profileTarget&&onClearTarget) onClearTarget(); },[]);
  const selPlayer = filterRecord(role,"players",PLAYERS.find(p=>p.id===selId));
  const selCoach  = filterRecord(role,"profiles",COACHES.find(c=>c.id===selId));
  const selStaff  = filterRecord(role,"profiles",STAFF.find(s=>s.id===selId));
  const selEntity = selPlayer || selCoach || selStaff;

  const handleSelect = (id, category) => {
    setSelId(id);
    setCat(category);
    setTab(category === "players" ? "journey" : "overview");
    if (category === "players") onSelectPlayer?.(id);
  };
  // An address the roster read does not hold: said, once that read has answered (Q11: the server refuses the rest).
  // Only once the roster read has answered whole (a partial read may hold him in the part that failed), and only
  // with nobody opened: an address that named a coach or a member of staff opens that profile, not this card.
  const addressAnswered = ["ok", "empty"].includes(rosterRead.state);
  const addressRefused = !!addressed && addressAnswered && !selEntity && !PLAYERS.some((p) => p.id === addressed);
  // Back and forward between two players' addresses: the page follows the address.
  useEffect(() => { if (addressed) setSelId(addressed); }, [addressed]);

  // ── MiniSparkline ──
  const Spark = ({ data, color=D.emerald, height=28 }) => {
    const max = Math.max(...data, 1);
    const w = 6, gap = 3;
    return (
      <svg width={data.length*(w+gap)} height={height} style={{verticalAlign:"middle"}}>
        {data.map((v,i)=>{
          const h = Math.max(2,(v/max)*height);
          return <rect key={i} x={i*(w+gap)} y={height-h} width={w} height={h} rx="1.5" fill={color} opacity={0.85}/>;
        })}
      </svg>
    );
  };

  // ── Stat Box ──
  const StatBox = ({label,value,sub,color=D.textPrimary,big}) => (
    <div style={{textAlign:"center",padding:big?"14px 10px":"10px 8px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`}}>
      <div style={{fontFamily:D.mono,fontSize:big?"22px":"16px",fontWeight:700,color,lineHeight:1}}>{value}</div>
      {sub&&<div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>{sub}</div>}
      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"4px",lineHeight:1.2}}>{label}</div>
    </div>
  );

  // ── Player Profile Panel ──
  const PlayerProfile = ({p}) => {
    const skills = SKILLS_MATRIX[p.id];
    // What the skills read says about THIS boy: reading, could not read, may
    // not read, or read and nothing for him: not assessed yet, which is not a
    // radar of zeros.
    const skillsSaid = readStateFor(skillsRead, skills ? [skills] : [], { what: "skills assessments", mayRead: mayReadSkills });
    const inj = INJURIES.find(i=>i.player===p.id);
    const rCol = p.role==="BAT"?D.sky:p.role==="BOWL"?D.violet:p.role==="ALL"?D.emerald:D.amber;
    // "conduct" is staff-only by product decision; see rbac/conduct.js.
    const tabs = ["journey","overview","career","form","vs opponents","development",...(readsConduct(role)?["conduct"]:[])];
    // The read's own school name, or nothing: never a lookup in a sample list
    // and never a guess at which school a boy belongs to.
    const schoolInfo = p.schoolName ?? null;

    return (
      <div style={{flex:1,overflowY:"auto"}}>
        {/* Hero header */}
        <div style={{background:`linear-gradient(135deg,${rCol}18,${D.surf1} 60%)`,padding:"24px",borderBottom:`1px solid ${D.border}`}}>
          <div style={{display:"flex",gap:"18px",alignItems:"flex-start",flexWrap:"wrap"}}>
            <div style={{position:"relative"}}>
              <div style={{width:"72px",height:"72px",borderRadius:"50%",background:rCol+"2a",border:`3px solid ${rCol}55`,display:"flex",alignItems:"center",justifyContent:"center"}}>
                <span style={{fontFamily:D.head,fontSize:"24px",fontWeight:800,color:rCol}}>{p.name.split(" ").map(w=>w[0]).join("").slice(0,2)}</span>
              </div>
              {seesFitness&&<div style={{position:"absolute",bottom:0,right:0,width:"18px",height:"18px",borderRadius:"50%",background:p.fitness==="fit"?D.emerald:p.fitness==="injured"?D.rose:D.amber,border:`2px solid ${D.surf1}`}}/>}
            </div>
            <div style={{flex:1}}>
              <div style={{display:"flex",gap:"8px",alignItems:"center",flexWrap:"wrap",marginBottom:"4px"}}>
                <span style={{fontFamily:D.head,fontSize:"22px",fontWeight:800,color:D.textPrimary}}>{p.name}</span>
                {p.cap&&<span style={{padding:"2px 8px",borderRadius:D.pill,background:D.amber+"22",border:`1px solid ${D.amber}33`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.amber}}>{p.cap==="c"?"CAPTAIN":"VICE CAPTAIN"}</span>}
              </div>
              <div style={{display:"flex",gap:"6px",flexWrap:"wrap",marginBottom:"8px"}}>
                <Badge color={rCol}>{p.role==="BAT"?"Batter":p.role==="BOWL"?"Bowler":p.role==="ALL"?"Allrounder":"WK Batter"}</Badge>
                <Badge color={D.sky}>{[schoolInfo, p.team].filter(Boolean).join(" · ")}</Badge>
                {seesFitness&&<Badge color={p.fitness==="fit"?D.emerald:p.fitness==="injured"?D.rose:D.orange}>{p.fitness}</Badge>}
                {p.batHand&&<Badge color={D.textMuted}>{p.batHand}HB · {p.bowlArm}{p.bowlArm?"A":""} {p.bowlStyle==="F"?"Fast":p.bowlStyle==="S"?"Spin":"Medium"}</Badge>}
              </div>
              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,maxWidth:"520px",lineHeight:1.5}}>{p.bio}</div>
            </div>
            <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
              {p.born&&<div style={{textAlign:"center",padding:"8px 12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`}}>
                <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>Born</div>
                <div style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary,marginTop:"2px"}}>{p.born}</div>
              </div>}
              {p.height&&<div style={{textAlign:"center",padding:"8px 12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`}}>
                <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>Height</div>
                <div style={{fontFamily:D.mono,fontSize:"13px",fontWeight:700,color:D.textPrimary,marginTop:"2px"}}>{p.height}</div>
              </div>}
              {p.weight&&<div style={{textAlign:"center",padding:"8px 12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`}}>
                <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>Weight</div>
                <div style={{fontFamily:D.mono,fontSize:"13px",fontWeight:700,color:D.textPrimary,marginTop:"2px"}}>{p.weight}</div>
              </div>}
            </div>
          </div>
        </div>

        {/* What the school says about him, what he has earned, what happened.
            Read per boy under player.profile.read; empty means nothing, or
            nothing the reader may see, and either way no card. */}
        <RecognitionCard playerId={p.id} role={role}/>
        <PassportCard playerId={p.id} role={role}/>
        {/* Where his record may travel, and whether scouts see him: Settings' Passport, moved whole to the boy it
            is about (EXPERIENCE_PASS §1.4, §1.6). Read only once asked for. */}
        <PassportConsentPart key={p.id} player={p} role={role}/>

        {/* Tab nav */}
        <div style={{display:"flex",gap:"4px",padding:"10px 16px",borderBottom:`1px solid ${D.border}`,overflowX:"auto"}}>
          {tabs.map(t=>(
            <button key={t} onClick={()=>setTab(t)} className="pressBtn" data-testid={`profile-tab-${t.replace(/ /g,"-")}`} style={{
              padding:"0 14px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",textTransform:"capitalize",flexShrink:0,
              border:`1px solid ${tab===t?rCol+"55":D.border}`,background:tab===t?rCol+"12":"transparent",
              fontFamily:D.body,fontSize:"12px",fontWeight:tab===t?600:400,color:tab===t?rCol:D.textMuted,
            }}>{t}</button>
          ))}
        </div>

        <div style={{padding:"18px"}}>
          {/* JOURNEY TAB — his story in one scroll: sides, seasons, best figures,
              milestones and honours, from career_by_season and recognition
              (views/profiles/journey.jsx, its own chunk). */}
          {tab==="journey"&&(
            <Suspense fallback={<ReadState read={{state:"loading",sentence:"Reading his journey…"}} compact/>}>
              <PlayerJourney key={p.id} player={p} role={role} accent={rCol}/>
            </Suspense>
          )}
          {/* OVERVIEW TAB */}
          {tab==="overview"&&(
            <>
              {/* Season stats row */}
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(90px,1fr))",gap:"8px",marginBottom:"18px"}}>
                {/* Q12: a child's rate only from thirty balls; under that, the count and "a guide, not a figure". The count is always said. */}
                {p.avg>0&&(()=>{const r=rowRate(p,"avg");return <StatBox label="Batting Avg" value={r.held?"—":r.text} sub={r.held?r.text:r.count} color={r.held?D.textMuted:p.avg>=40?D.emerald:p.avg>=25?D.sky:D.amber} big/>;})()}
                {p.sr>0&&(()=>{const r=rowRate(p,"sr");return <StatBox label="Strike Rate" value={r.held?"—":r.text} sub={r.held?r.text:r.count} color={r.held?D.textMuted:p.sr>=130?D.emerald:p.sr>=100?D.sky:D.amber} big/>;})()}
                {p.wkts>0&&<StatBox label="Wickets" value={p.wkts} color={p.wkts>=15?D.rose:D.violet} big/>}
                {p.econ>0&&(()=>{const r=rowRate(p,"econ");return <StatBox label="Economy" value={r.held?"—":r.text} sub={r.held?r.text:r.count} color={r.held?D.textMuted:D.sky} big/>;})()}
                {p.careerTotals?.innings&&<StatBox label="Innings" value={p.careerTotals.innings} big/>}
                {p.careerTotals?.runs&&<StatBox label="Career Runs" value={p.careerTotals.runs} color={D.sky} big/>}
                {p.careerTotals?.hs&&<StatBox label="High Score" value={p.careerTotals.hs} color={D.amber} big/>}
                {p.careerTotals?.fifties!==undefined&&<StatBox label="50s / 100s" value={`${p.careerTotals.fifties}/${p.careerTotals.hundreds||0}`} big/>}
                {p.careerTotals?.wktsTotal>0&&<StatBox label="Career Wkts" value={p.careerTotals.wktsTotal} color={D.rose} big/>}
                {p.careerTotals?.stumpings!=null&&<StatBox label="Stumpings" value={p.careerTotals.stumpings} color={D.amber} big/>}
                {p.careerTotals?.catches!=null&&<StatBox label="Catches (WK)" value={p.careerTotals.catches} color={D.teal} big/>}
              </div>

              {/* Radar + injury side by side */}
              <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"14px",marginBottom:"14px"}}>
                {!skills&&(
                  <Card sx={{padding:"14px"}}>
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>SKILLS RADAR</div>
                    <ReadState testId="profile-skills-read-state" compact icon="target" onRetry={retry} read={skillsSaid}/>
                  </Card>
                )}
                {skills&&(
                  <Card sx={{padding:"14px"}} data-testid="profile-skills-radar">
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>SKILLS RADAR · OVERALL</div>
                    {/* The Skills Matrix's Overall radar, the same component:
                        his four groups, each the mean of its 1-20 ratings, and
                        the overall beside them (Kameel, 6 Nov). A group with no
                        rating is said, never drawn as a point at the centre, and
                        the shape waits until all four are rated. From the
                        skills read this page already made. */}
                    <OverallRadar skills={skills} size={120} testId="profile-overall-radar"/>
                  </Card>
                )}
                <Card sx={{padding:"14px"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>PERSONAL</div>
                  {[
                    ["Hometown",    p.hometown||"—"],
                    ["School House",p.houseAtSchool||"—"],
                    ["Batting Pos", p.battingPos?`No. ${p.battingPos}`:"—"],
                    ["Bat / Bowl",  `${p.batHand}HB · ${p.bowlArm||"—"}A ${p.bowlStyle==="F"?"Fast":p.bowlStyle==="S"?"Spin":"Medium"}`],
                  ].map(([l,v])=>(
                    <div key={l} style={{display:"flex",justifyContent:"space-between",padding:"6px 0",borderBottom:`1px solid ${D.border}`}}>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{l}</span>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary,fontWeight:500}}>{v}</span>
                    </div>
                  ))}
                  {inj&&(
                    <div style={{marginTop:"10px",padding:"8px 10px",background:D.rose+"0a",borderRadius:D.sm,border:`1px solid ${D.rose}22`}}>
                      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.roseText,letterSpacing:"0.08em",marginBottom:"3px"}}>CURRENT INJURY</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{inj.type} · {inj.phase}</div>
                      <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>RTW: {inj.rtw}</div>
                    </div>
                  )}
                </Card>
              </div>

              {/* Recent form */}
              {p.form?.length>0&&(
                <Card sx={{padding:"14px"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"10px"}}>
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em"}}>FORM (LAST 8)</div>
                    <Spark data={p.form} color={rCol} height={32}/>
                  </div>
                  <div style={{display:"flex",gap:"6px",flexWrap:"wrap"}}>
                    {p.form.map((v,i)=>(
                      <div key={i} style={{width:"36px",height:"36px",borderRadius:D.sm,background:D.surf2,border:`1px solid ${D.border}`,display:"flex",alignItems:"center",justifyContent:"center"}}>
                        <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:700,color:D.textPrimary}}>{v===0?"W":v}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </>
          )}

          {/* CAREER TAB */}
          {tab==="career"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"14px"}}>
              <SourceLine testid="source-line-career" demo={!signedIn()} demoWhy="sample career"
                source={SRC_RECORD} scope="This player, every team" window={WINDOW_ALL}/>
              <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"12px"}}>
                <Card sx={{padding:"14px"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"12px"}}>BATTING CAREER</div>
                  {[
                    ["Innings",      p.careerTotals?.innings||"—"],
                    ["Total Runs",   p.careerTotals?.runs||"—"],
                    ["High Score",   p.careerTotals?.hs||"—"],
                    ["Fifties",      p.careerTotals?.fifties||0],
                    ["Hundreds",     p.careerTotals?.hundreds||0],
                    ["Batting Avg",  rowRate(p,"avg").text],
                    ["Strike Rate",  rowRate(p,"sr").text],
                    // Live figures only (the demo rows carry none of these). A
                    // count a scorebook did not record is a dash, never 0, and a
                    // boundary count is "at least N" when an innings left it out.
                    ...(p.live?[
                      ["Balls Faced", stat(p.ballsFaced)],
                      ["Fours",       atLeast(p.fours,p.inningsWithoutBoundaries>0)],
                      ["Sixes",       atLeast(p.sixes,p.inningsWithoutBoundaries>0)],
                    ]:[]),
                  ].map(([l,v])=>(
                    <div key={l} style={{display:"flex",justifyContent:"space-between",padding:"6px 0",borderBottom:`1px solid ${D.border}`}}>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{l}</span>
                      <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:600,color:D.textPrimary}} data-testid={`career-${l.toLowerCase().replace(/ /g,"-")}`}>{v}</span>
                    </div>
                  ))}
                  {bookNote(p)&&<div data-testid="career-book-note" style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"8px"}}>{bookNote(p)}</div>}
                  {p.live&&"ballsFaced" in p&&(
                    <div style={{marginTop:"10px"}}>
                      {/* Balls where the scorebooks gave them; the innings where they did not (an innings imported with no balls column). */}
                      <SourceLine testid="source-line-batting"
                        denominator={typeof p.ballsFaced==="number"
                          ? { n: p.ballsFaced, unit: "ball faced", plural: "balls faced", floor: MIN_BALLS_FACED }
                          : { n: p.innings, unit: "innings", plural: "innings", detail: "no balls recorded in them" }}/>
                    </div>
                  )}
                </Card>
                {/* How he's out, by method (up48). Long-form rows filtered to
                    this player, client-side — the read is the same one shot
                    Postgres already scoped by RLS for `career` above, not a
                    second gate drawn here. */}
                <DismissalMethodCard
                  title="DISMISSALS BY METHOD" testId="dismissal-breakdown-batting" color={D.rose}
                  live={DISMISSAL_BREAKDOWN} onRetry={retry} playerId={p.id} side="batting"
                  emptyMessage="No dismissals yet."/>
                {p.wkts>0&&(
                  <Card sx={{padding:"14px"}}>
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"12px"}}>BOWLING CAREER</div>
                    {[
                      ["Career Wickets", p.careerTotals?.wktsTotal||"—"],
                      ["Season Wickets", p.wkts],
                      ["Economy Rate",   rowRate(p,"econ").text],
                      ["Balls Bowled",   p.careerTotals?.balls||"—"],
                      ...(p.live?[
                        ["Wides",    atLeast(p.wides,p.bowlingWithoutExtras>0)],
                        ["No-balls", atLeast(p.noBalls,p.bowlingWithoutExtras>0)],
                      ]:[]),
                      ["Maidens",        p.careerTotals?.maidens||0],
                      ["Bowl Arm",       `${p.bowlArm||"—"}-arm`],
                      ["Bowl Style",     p.bowlStyle==="F"?"Fast":p.bowlStyle==="S"?"Spin":"Medium"],
                    ].map(([l,v])=>(
                      <div key={l} style={{display:"flex",justifyContent:"space-between",padding:"6px 0",borderBottom:`1px solid ${D.border}`}}>
                        <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{l}</span>
                        <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:600,color:D.textPrimary}}>{v}</span>
                      </div>
                    ))}
                    {p.live&&typeof p.ballsBowled==="number"&&(
                      <div style={{marginTop:"10px"}}>
                        <SourceLine testid="source-line-bowling"
                          denominator={{ n: p.ballsBowled, unit: "ball bowled", plural: "balls bowled", floor: MIN_BALLS_BOWLED }}/>
                      </div>
                    )}
                  </Card>
                )}
                {/* How he takes wickets, by method (up48). Same guard as the
                    card beside it: no season wickets, nothing to break down. */}
                {p.wkts>0&&(
                  <DismissalMethodCard
                    title="WICKETS BY METHOD" testId="dismissal-breakdown-bowling" color={D.violet}
                    live={DISMISSAL_BREAKDOWN} onRetry={retry} playerId={p.id} side="bowling"
                    emptyMessage="No wickets yet."/>
                )}
              </div>
              {/* Batting position visual */}
              {p.battingPos&&(
                <Card sx={{padding:"14px"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>BATTING POSITION</div>
                  <div style={{display:"flex",gap:"6px"}}>
                    {Array.from({length:11},(_,i)=>i+1).map(n=>(
                      <div key={n} style={{width:"32px",height:"32px",borderRadius:D.sm,display:"flex",alignItems:"center",justifyContent:"center",
                        background:n===p.battingPos?rCol:"transparent",
                        border:`1px solid ${n===p.battingPos?rCol:D.border}`,}}>
                        <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:n===p.battingPos?700:400,color:n===p.battingPos?inkOn(rCol):D.textMuted}}>{n}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {/* Where the runs actually went. The career figures above say how
                  many; this says where, which is the question a coach asks
                  next and the one the stored placements have been able to
                  answer since the scorer started capturing them. */}
              <CareerWagonWheel player={p} role={role}/>
            </div>
          )}

          {/* FORM TAB */}
          {tab==="form"&&(
            <div>
              {p.seasonForm?.length>0?(
                <Card>
                  <div style={{padding:"12px 14px",borderBottom:`1px solid ${D.border}`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary}}>
                    2025 Season — Match by Match
                  </div>
                  <table style={{width:"100%",borderCollapse:"collapse"}}>
                    <thead>
                      <tr style={{background:D.surf2}}>
                        {["Opponent","Date","Runs","Wkts","Result"].map(h=>(
                          <th key={h} style={{padding:"8px 12px",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",textAlign:h==="Opponent"||h==="Date"?"left":"center"}}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {p.seasonForm.map((s,i)=>(
                        <tr key={i} style={{borderTop:`1px solid ${D.border}`}}>
                          <td style={{padding:"9px 12px",fontFamily:D.body,fontSize:"12px",fontWeight:500,color:D.textPrimary}}>{s.opp}</td>
                          <td style={{padding:"9px 12px",fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{s.date}</td>
                          <td style={{padding:"9px 12px",textAlign:"center"}}>
                            {s.runs!=null?<span style={{fontFamily:D.mono,fontSize:"13px",fontWeight:700,color:D.textPrimary}}>{s.runs}</span>:<span style={{color:D.textMuted,fontSize:"12px"}}>—</span>}
                          </td>
                          <td style={{padding:"9px 12px",textAlign:"center"}}>
                            {s.wkts>0?<span style={{fontFamily:D.mono,fontSize:"13px",fontWeight:700,color:D.violetText}}>{s.wkts}w</span>:<span style={{color:D.textMuted,fontSize:"12px"}}>—</span>}
                          </td>
                          <td style={{padding:"9px 12px",textAlign:"center"}}>
                            {s.result&&<Badge color={s.result==="W"?D.emerald:s.result==="L"?D.rose:s.result==="NR"?D.amber:D.textMuted}>{s.result}</Badge>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              ):(
                <div style={{textAlign:"center",padding:"40px",color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>No season form data yet.</div>
              )}
            </div>
          )}

          {/* VS OPPONENTS TAB */}
          {tab==="vs opponents"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
              {p.vsOpponents?Object.entries(p.vsOpponents).map(([opp,rec])=>{
                const wr = rec.avg||(rec.runs&&rec.P?Math.round(rec.runs/rec.P):null);
                return (
                  <Card key={opp} sx={{padding:"14px 16px"}}>
                    <div style={{display:"flex",alignItems:"center",gap:"14px",flexWrap:"wrap"}}>
                      <div style={{flex:1}}>
                        <div style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary,marginBottom:"2px"}}>{opp}</div>
                        <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{rec.P} match{rec.P!==1?"es":""}</div>
                      </div>
                      {rec.runs!=null&&<StatBox label="Runs" value={rec.runs} color={D.sky}/>}
                      {rec.avg!=null&&<StatBox label="Avg" value={rec.avg} color={rec.avg>=40?D.emerald:D.amber}/>}
                      {rec.wkts!=null&&<StatBox label="Wkts" value={rec.wkts} color={D.rose}/>}
                    </div>
                  </Card>
                );
              }):(
                <div style={{textAlign:"center",padding:"40px",color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>No opponent data recorded yet.</div>
              )}
            </div>
          )}

          {/* CONDUCT TAB — staff only; RLS is the real guard */}
          {tab==="conduct"&&readsConduct(role)&&<ConductTab player={p} role={role}/>}

          {/* DEVELOPMENT TAB */}
          {tab==="development"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"14px"}}>
              {skills?(
                <>
                  {Object.entries(skills).map(([cat,vals])=>(
                    <Card key={cat} sx={{padding:"14px"}}>
                      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"12px",textTransform:"uppercase"}}>{cat}</div>
                      <div style={{display:"flex",flexDirection:"column",gap:"8px"}}>
                        {Object.entries(vals).map(([skill,score])=>{
                          const sc = score>=80?D.emerald:score>=65?D.sky:score>=50?D.amber:D.textMuted;
                          const label = score>=80?"Elite":score>=65?"Good":score>=50?"Avg":"Dev";
                          return (
                            <div key={skill} style={{display:"flex",alignItems:"center",gap:"10px"}}>
                              <div style={{width:"90px",fontFamily:D.body,fontSize:"12px",color:D.textSecondary,textTransform:"capitalize"}}>{skill}</div>
                              <div style={{flex:1,height:"6px",borderRadius:"3px",background:D.surf3,overflow:"hidden"}}>
                                <div style={{height:"100%",width:`${score}%`,borderRadius:"3px",background:sc,transition:"width .6s"}}/>
                              </div>
                              <div style={{fontFamily:D.mono,fontSize:"12px",fontWeight:600,color:sc,width:"28px",textAlign:"right"}}>{score}</div>
                              <Badge color={sc} style={{minWidth:"36px",textAlign:"center"}}>{label}</Badge>
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  ))}
                </>
              ):(
                <Card sx={{padding:"16px",textAlign:"center"}}>
                  <ReadState testId="profile-development-read-state" icon="target" onRetry={retry} read={skillsSaid}/>
                  {skillsSaid.state==="unassessed"&&<div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted}}>A coach can add one from the Skills screen.</div>}
                </Card>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── Coach Profile Panel ──
  const CoachProfile = ({c}) => {
    const tabs = ["overview","career","sessions"];
    const coachPlayers = PLAYERS.filter(p=>p.team===c.team && (!c.school || p.school===c.school));
    return (
      <div style={{flex:1,overflowY:"auto"}}>
        <div style={{background:`linear-gradient(135deg,${D.emerald}18,${D.surf1} 60%)`,padding:"24px",borderBottom:`1px solid ${D.border}`}}>
          <div style={{display:"flex",gap:"18px",alignItems:"flex-start",flexWrap:"wrap"}}>
            <div style={{width:"72px",height:"72px",borderRadius:"50%",background:D.emerald+"2a",border:`3px solid ${D.emerald}55`,display:"flex",alignItems:"center",justifyContent:"center"}}>
              <span style={{fontFamily:D.head,fontSize:"24px",fontWeight:800,color:D.emerald}}>{c.name.split(" ").filter(w=>w!=="Mr"&&w!=="Ms"&&w!=="Mrs").map(w=>w[0]).join("").slice(0,2)}</span>
            </div>
            <div style={{flex:1}}>
              <div style={{fontFamily:D.head,fontSize:"22px",fontWeight:800,color:D.textPrimary,marginBottom:"4px"}}>{c.name}</div>
              <div style={{display:"flex",gap:"6px",flexWrap:"wrap",marginBottom:"8px"}}>
                <Badge color={D.emerald}>{c.role}</Badge>
                <Badge color={D.sky}>{c.team}</Badge>
                <Badge color={D.teal}>{c.qual}</Badge>
              </div>
              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,maxWidth:"520px",lineHeight:1.5}}>{c.bio}</div>
            </div>
          </div>
        </div>
        <div style={{display:"flex",gap:"4px",padding:"10px 16px",borderBottom:`1px solid ${D.border}`}}>
          {tabs.map(t=>(
            <button key={t} onClick={()=>setTab(t)} className="pressBtn" style={{
              padding:"0 14px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",textTransform:"capitalize",
              border:`1px solid ${tab===t?D.emerald+"55":D.border}`,background:tab===t?D.emerald+"12":"transparent",
              fontFamily:D.body,fontSize:"12px",fontWeight:tab===t?600:400,color:tab===t?D.emerald:D.textMuted,
            }}>{t}</button>
          ))}
        </div>
        <div style={{padding:"18px"}}>
          {tab==="overview"&&(
            <>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(100px,1fr))",gap:"8px",marginBottom:"16px"}}>
                <StatBox label="Matches" value={c.stats.matchesCoached} big/>
                <StatBox label="Wins" value={c.stats.wins} color={D.emerald} big/>
                <StatBox label="Losses" value={c.stats.losses} color={D.rose} big/>
                <StatBox label="Win Rate" value={`${c.stats.winRate}%`} color={c.stats.winRate>=65?D.emerald:D.amber} big/>
                <StatBox label="Promoted" value={c.stats.playersPromoted} color={D.sky} sub="To Province" big/>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"12px"}}>
                <Card sx={{padding:"14px"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>QUALIFICATIONS</div>
                  {c.qualifications.map(q=>(
                    <div key={q} style={{display:"flex",alignItems:"flex-start",gap:"7px",padding:"5px 0",borderBottom:`1px solid ${D.border}`}}>
                      <div style={{width:"5px",height:"5px",borderRadius:"50%",background:D.emerald,marginTop:"5px",flexShrink:0}}/>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{q}</span>
                    </div>
                  ))}
                </Card>
                <Card sx={{padding:"14px"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>CONTACT</div>
                  {[["phone","Phone",c.phone],["mail","Email",c.email],["house","Hometown",c.hometown||"—"],["cake","Born",c.born||"—"]].map(([ic,l,v])=>(
                    <div key={l} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",borderBottom:`1px solid ${D.border}`}}>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}><Icon name={ic}/> {l}</span>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary}}>{v}</span>
                    </div>
                  ))}
                </Card>
              </div>
              <Card sx={{padding:"14px",marginTop:"12px"}}>
                <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>SQUAD — {c.team}</div>
                <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
                  {coachPlayers.map(p=>(
                    <button key={p.id} onClick={()=>{handleSelect(p.id,"players");}} className="pressBtn" style={{
                      display:"flex",alignItems:"center",gap:"7px",padding:"6px 10px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`,cursor:"pointer",
                    }}>
                      <Avatar name={p.name} size={24} color={seesFitness?fitnessColor(p.fitness):D.textMuted}/>
                      <div style={{textAlign:"left"}}>
                        <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:500,color:D.textPrimary}}>{p.name}</div>
                        <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{p.role}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </Card>
            </>
          )}
          {tab==="career"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
              {c.coachingCareer?.map((r,i)=>(
                <div key={i} style={{display:"flex",gap:"14px",alignItems:"center",padding:"12px 14px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`}}>
                  <div style={{width:"8px",height:"8px",borderRadius:"50%",background:i===0?D.emerald:D.textMuted,flexShrink:0}}/>
                  <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,width:"90px"}}>{r.year}</div>
                  <div>
                    <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.textPrimary}}>{r.role} · {r.team}</div>
                    <Badge color={r.level==="Provincial"?D.violet:r.level==="School"?D.sky:D.amber}>{r.level}</Badge>
                  </div>
                </div>
              ))}
              <Card sx={{padding:"14px",marginTop:"4px"}}>
                <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"8px"}}>SPECIALISATION</div>
                <p style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,lineHeight:1.6}}>{c.specialisation}</p>
                <div style={{marginTop:"10px",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}><Icon name="calendar"/> Availability: {c.availability}</div>
                {c.notes&&<div style={{marginTop:"8px",padding:"8px 10px",background:D.amber+"0a",borderRadius:D.sm,fontFamily:D.body,fontSize:"12px",color:D.textSecondary,fontStyle:"italic"}}>{c.notes}</div>}
              </Card>
            </div>
          )}
          {tab==="sessions"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
              {TRAINING_SESSIONS.filter(s=>s.coach===c.id).map(s=>(
                <Card key={s.id} sx={{padding:"13px 15px"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"6px"}}>
                    <div style={{fontFamily:D.body,fontSize:"13px",fontWeight:600,color:D.textPrimary}}>{s.title}</div>
                    <Badge color={s.type==="fitness"?D.amber:s.type==="batting"?D.sky:D.emerald}>{s.type}</Badge>
                  </div>
                  <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{s.date} · {s.time} · {s.duration}min · {s.venue}</div>
                  <div style={{marginTop:"6px",display:"flex",gap:"4px",flexWrap:"wrap"}}>{s.drills.map(d=><Pill key={d} color={D.indigo}>{d}</Pill>)}</div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Grouped by each row's own school and side. This used to filter on the
  // demo's abbreviations ("HIL", "WES") and two hard-coded team lists, which
  // a live row — school as an id, sides the school actually fields — never
  // matched, so the live roster listed nobody for anyone. The reader's own
  // school is the one they see most of, so it comes first.
  const schoolLabel = (p) => p.schoolName ?? "";
  const bySchool = PLAYERS.reduce((acc,p)=>{ (acc[p.school] ??= { label: schoolLabel(p), players: [] }).players.push(p); return acc; }, {});
  const schoolGroups = Object.entries(bySchool).sort((a,b)=>b[1].players.length-a[1].players.length)
    .map(([id,g])=>({ id, label:g.label, teams:[...new Set(g.players.map(p=>p.team).filter(Boolean))].sort(), players:g.players }));

  return (
    <div className="os-page">
      <SectionHeader title="Profiles" sub="Players · Coaches · Staff — in-depth profiles with stats and analysis" color={D.violet}/>
      {addressRefused && (
        <Card sx={{ padding: "14px 16px", marginBottom: "16px" }} data-testid="address-refused">
          <span role="status" style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary }}>This player&apos;s page is not one this account can open. The players below are the ones it can.</span>
        </Card>
      )}

      <div style={{display:"grid",gridTemplateColumns:"var(--g-side-l,220px 1fr)",gap:"16px",alignItems:"start"}}>
        {/* Left: entity list */}
        <div>
          {/* Category tabs */}
          <div style={{display:"flex",gap:"4px",marginBottom:"12px"}}>
            {["players","coaches","staff"].map(c2=>(
              <button key={c2} type="button" onClick={()=>{setCat(c2);setSelId(null);}} className="pressBtn" style={{
                // §3.5: 44px to tap (T.floor.target); the segment was 30 tall.
                flex:1,minHeight:px(T.floor.target),padding:"0",borderRadius:D.md,cursor:"pointer",textTransform:"capitalize",
                border:`1px solid ${cat===c2?D.violet+"55":D.border}`,background:cat===c2?D.violet+"14":"transparent",
                fontFamily:D.body,fontSize:"12px",fontWeight:cat===c2?600:400,color:cat===c2?D.violet:D.textMuted,
              }}>{c2}</button>
            ))}
          </div>

          {cat==="players"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"4px"}}>
              {/* The roster read, said: still coming, could not be read, not yours
                  to read, none on record, or players without their career figures. */}
              {rosterRead.state!=="ok"&&(PLAYERS.length===0||rosterRead.state==="partial")&&(
                <ReadState testId="profiles-read-state" compact icon="users" read={rosterRead} onRetry={retry}/>
              )}
              {schoolGroups.map((g,gi)=>(
                <div key={g.id} data-testid={`roster-school-${gi}`}>
                  {g.label&&<div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",padding:"4px 8px",marginTop:gi?"10px":"4px",textTransform:"uppercase"}}>{g.label}</div>}
                  {g.teams.map(team=>(
                    <div key={team}>
                      <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,padding:"3px 8px"}}>{team}</div>
                      {g.players.filter(p=>p.team===team).map(p=>(
                        <button key={p.id} onClick={()=>handleSelect(p.id,"players")} className="pressBtn" data-testid={`roster-player-${p.id}`} style={{
                          width:"100%",padding:"7px 10px",borderRadius:D.md,cursor:"pointer",textAlign:"left",marginBottom:"2px",
                          border:`1px solid ${selId===p.id?D.violet+"55":D.border}`,background:selId===p.id?D.violet+"10":D.surf1,
                        }}>
                          <div style={{display:"flex",alignItems:"center",gap:"8px"}}>
                            <div style={{position:"relative",flexShrink:0}}>
                              <Avatar name={p.name} size={28} color={seesFitness?fitnessColor(p.fitness):D.textMuted}/>
                              {seesFitness&&<div style={{position:"absolute",bottom:-1,right:-1,width:"8px",height:"8px",borderRadius:"50%",background:fitnessColor(p.fitness),border:`1.5px solid ${D.surf1}`}}/>}
                            </div>
                            <div style={{minWidth:0}}>
                              <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:selId===p.id?600:400,color:D.textPrimary,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{p.name}</div>
                              <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{p.role}{p.cap?` · ${p.cap.toUpperCase()}`:""}</div>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {cat==="coaches"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"4px"}}>
              {COACHES.map(c2=>(
                <button key={c2.id} onClick={()=>handleSelect(c2.id,"coaches")} className="pressBtn" style={{
                  width:"100%",padding:"9px 10px",borderRadius:D.md,cursor:"pointer",textAlign:"left",marginBottom:"2px",
                  border:`1px solid ${selId===c2.id?D.emerald+"55":D.border}`,background:selId===c2.id?D.emerald+"10":D.surf1,
                }}>
                  <div style={{display:"flex",alignItems:"center",gap:"8px"}}>
                    <Avatar name={c2.name} size={30} color={D.emerald}/>
                    <div>
                      <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:500,color:D.textPrimary}}>{c2.name.split(" ").slice(1).join(" ")}</div>
                      <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{c2.role} · {c2.team}</div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {cat==="staff"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"4px"}}>
              {["scorer","medical","driver","facilities"].map(sRole=>(
                <div key={sRole}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:ROLES[sRole]?.color||D.textMuted,letterSpacing:"0.08em",padding:"4px 8px",marginTop:"4px",textTransform:"uppercase"}}>{sRole==="facilities"?"Groundskeepers":`${sRole}s`}</div>
                  {STAFF.filter(s=>s.role===sRole).map(s=>(
                    <button key={s.id} onClick={()=>handleSelect(s.id,"staff")} className="pressBtn" style={{
                      width:"100%",padding:"7px 10px",borderRadius:D.md,cursor:"pointer",textAlign:"left",marginBottom:"2px",
                      border:`1px solid ${selId===s.id?(ROLES[s.role]?.color||D.cyan)+"55":D.border}`,background:selId===s.id?(ROLES[s.role]?.color||D.cyan)+"10":D.surf1,
                    }}>
                      <div style={{display:"flex",alignItems:"center",gap:"8px"}}>
                        <Avatar name={s.name} size={28} color={ROLES[s.role]?.color||D.cyan}/>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{s.name.split(" ").slice(1).join(" ")}</div>
                      </div>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: profile detail */}
        <div style={{minHeight:"500px",display:"flex",flexDirection:"column"}}>
          {!selId&&(
            <Card sx={{padding:"60px",textAlign:"center",flex:1}}>
              <div style={{fontSize:"48px",marginBottom:"16px",color:D.textMuted}}><Icon name="user"/></div>
              <div style={{fontFamily:D.head,fontSize:"16px",fontWeight:700,color:D.textPrimary,marginBottom:"8px"}}>Select a Profile</div>
              <div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted}}>Choose a player, coach or staff member from the list to view their full profile.</div>
            </Card>
          )}
          {/* Called, not mounted as <PlayerProfile/>: it is declared inside
              this component, so as an element its type was new on every
              render and React remounted the whole profile each time this
              view re-rendered (a tab click, a late read, the notices badge).
              That threw away the Conduct tab's form mid-use: the refusal, the
              "Recorded." note and anything typed into the account. It holds
              no hooks, so calling it keeps its children (ConductTab, the
              cards below it) mounted, with their state. */}
          {selId&&selPlayer&&PlayerProfile({p:selPlayer})}
          {selId&&selCoach&&!selPlayer&&<CoachProfile c={selCoach}/>}
          {selId&&selStaff&&!selPlayer&&!selCoach&&(
            <Card sx={{padding:"24px"}}>
              <div style={{fontFamily:D.head,fontSize:"18px",fontWeight:800,color:D.textPrimary,marginBottom:"6px"}}>{selStaff.name}</div>
              <Badge color={ROLES[selStaff.role]?.color||D.cyan}>{selStaff.role}</Badge>
              <div style={{marginTop:"12px",fontFamily:D.body,fontSize:"13px",color:D.textSecondary,lineHeight:1.6}}>{selStaff.experience}</div>
              <div style={{marginTop:"10px",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}><Icon name="phone"/> {selStaff.phone} · <Icon name="mail"/> {selStaff.email}</div>
              <div style={{marginTop:"8px",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Full staff profile available in the Staff module →</div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

// Honours, caps and milestones, in the server's order and the server's words.
// Nothing here is a total: a cap number is a number, not a score.
const FAMILY_TONE = themed(() => ({ honour:D.amber, cap:D.sky, milestone:D.emerald }));
/**
 * Where this boy scores, across every innings rather than one.
 *
 * The wheel itself is the scorer's, unchanged. It wants an INNINGS — a ball log
 * plus a squad it can read handedness off — because inside the pad that is what
 * it always has. A career is not an innings, so this assembles the smallest
 * object that satisfies it: the deliveries, and a one-man squad carrying the
 * batter's own style.
 *
 * That is the whole reason this component exists rather than a second wheel.
 * The mirror rule — placements stored batter-relative and flipped at render, so
 * a left-hander's cover drive is comparable with a right-hander's — lives in
 * screenAngle() and is covered by eighteen assertions. A career wheel that drew
 * its own geometry would be a second implementation of that rule, and the two
 * would drift the first time either was touched.
 */
function CareerWagonWheel({ player, role }) {
  const [shotNonce, setShotNonce] = useState(0);
  const { rows, loading, error } = useLive("player_shot_points", role, shotNonce, { playerId: player?.id });
  // The bowlers this boy has actually faced, and their names — a read this
  // panel needs only for the filter's labels, since player_shot_points itself
  // carries bowlerId but no name (SCRBRD-102). batterId narrows it to rows
  // that are already this boy's, so it is one bowler per row.
  const { rows: matchups } = useLive("matchups", role, 0, { batterId: player?.id });
  if (!player?.id) return null;

  // Already in the chart's vocabulary: the column names are translated by
  // asShotPoint() in lib/live.js, where every other read's mapping lives,
  // rather than a second time here.
  // batHand is what the live read already maps batting_style onto (lib/live.js),
  // so the mirror resolves off the same field the pad uses. A boy whose style
  // is unrecorded falls through to batHandOf's right-handed default, which is
  // stated there as the safe-because-common choice — the fix for a left-hander
  // is his roster entry, not a guess in a chart.
  const inn = { ballLog: rows, squad: [{ id: player.id, batHand: player.batHand }] };

  // A match filter, cheaply — the read already carries matchId and the
  // match's own start (SCRBRD-102), so the options come from the rows in
  // hand rather than a second read. One row per match, oldest first, as the
  // rows themselves are already ordered.
  const matchOptions = [];
  const seenMatch = new Set();
  for (const b of rows) {
    if (b.matchId == null || seenMatch.has(b.matchId)) continue;
    seenMatch.add(b.matchId);
    matchOptions.push({ id: b.matchId, label: b.startsAt ? humanDate(b.startsAt) : "Unknown date" });
  }

  // CRI-2.2: one line over the four charts below, all drawn from the same shot rows. The read returns only
  // the shots with a position, so the line counts those; how many balls had none is not in it to say.
  return (
    <Sourced testid="source-line-wagon" line={!loading && !error ? { source: SRC_BALLS, scope: "This player, every shot placed on the field",
      window: dateWindow(rows.map((b) => b.startsAt)),
      denominator: { n: rows.length, unit: "shot with a position", plural: "shots with a position" } } : null}>
      <div data-testid="career-wagon-wheel">
        {loading ? <EmptyState loading what="the shots"/>
         : error ? <EmptyState error={error} what="the shots" onRetry={() => setShotNonce((n) => n + 1)}/>
         : <ShotWheel inn={inn} playerId={player.id} title="Where he scores — every innings"/>}
      </div>
      {/* The same fetch, drawn twice more: as a surface, so forty spokes read
          as regions, and as a shape, so "he scores square" is a figure per
          direction and not an impression. One useLive call above serves all
          three — a second identical request for the same rows would be the
          network paying for a chart choice. */}
      {!loading&&!error&&(
        <div data-testid="career-shot-shape" style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"10px"}}>
          <ShotHeatMap inn={inn} playerId={player.id}/>
          <ShotSpider inn={inn} playerId={player.id}/>
        </div>
      )}
      {/* SCRBRD-102: the batter is this boy, fixed — a bowler filter (named
          from the matchups read above) and, cheaply, a match filter; run
          chips, off side against on side, and the eight named areas. */}
      {!loading && !error && (
        <WagonAnalysisPanel
          balls={rows}
          handOf={() => player.batHand === "L" ? "L" : "R"}
          fixedBatter={{ id: player.id, name: player.name }}
          bowlers={matchups.filter((m) => m.bowlerId).map((m) => ({ id: m.bowlerId, name: m.bowlerName }))}
          matches={matchOptions}
          title="Wagon-wheel analysis"
        />
      )}
    </Sourced>
  );
}

function RecognitionCard({ playerId, role }) {
  const rows = useLive("recognition", role, 0, { playerId }).rows;
  if (!rows.length) return null;
  return (
    <div style={{padding:"0 24px"}}>
      <Card sx={{padding:"14px",marginTop:"16px"}} data-testid="recognition-card">
        <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"8px"}}>Recognition</div>
        <div style={{display:"flex",gap:"6px",flexWrap:"wrap"}}>
          {rows.map((r,i)=>{
            // R4 (db/140): a milestone says where it came from, in words
            // beside its mark; a withdrawn honour reaches this card only for
            // the school's deciders, with its date and never its reason (D3).
            const withdrawn = isWithdrawn(r);
            const said = provenanceOf(r);
            return (
            <span key={`${r.family}-${r.kind}-${r.id??i}`} data-testid={withdrawn ? "recognition-withdrawn" : `recognition-${r.family}`}
              title={[r.season, r.on, r.opponent&&`v ${r.opponent}`, r.sideCode&&r.family==="milestone"?r.sideCode:null, r.citation, r.isPublic?"on the public board":null].filter(Boolean).join(" · ")}
              style={{display:"inline-flex",alignItems:"center",gap:"6px",padding:"4px 10px",borderRadius:D.pill,fontFamily:D.body,fontSize:"12px",
                background:withdrawn?"transparent":FAMILY_TONE[r.family]+"14",
                border:`1px ${withdrawn||said.length?"dashed":"solid"} ${FAMILY_TONE[r.family]}${withdrawn?"66":"33"}`,
                color:withdrawn?D.textMuted:textOn(FAMILY_TONE[r.family])}}>
              {r.family==="milestone"&&<SealMark sealed={isSealed(r)}/>}
              {withdrawn ? honourWords(r) : r.label}
              {!withdrawn&&<span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{r.season??r.on}</span>}
              {said.length>0&&<span data-testid="recognition-source" style={{fontSize:"12px",color:D.textMuted}}>{said.join(" · ")}</span>}
              {r.isPublic&&!withdrawn&&<span style={{fontSize:"12px"}}><Icon name="landmark" label="on the public board"/></span>}
            </span>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

// His cricket record with its provenance on every line: where it was
// recorded, by whom, and how sure the record is. Read through passport(),
// which is the family's, his own school's, and a school the family named.
const CONFIDENCE_TONE = themed(() => ({ derived: D.emerald, verified: D.emerald, asserted: D.amber, seeded: D.textMuted }));
function PassportCard({ playerId, role }) {
  const rows = useLive("passport", role, 0, { playerId }).rows;
  if (!rows.length) return null;
  return (
    <div style={{padding:"0 24px"}}>
      <Card sx={{padding:"14px",marginTop:"16px"}} data-testid="passport-card">
        <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"8px"}}>Passport</div>
        {rows.map((r,i)=>(
          <div key={`${r.family}-${r.label}-${i}`} data-testid={`passport-${r.family}`}
            style={{display:"flex",alignItems:"baseline",gap:"10px",padding:"6px 0",borderTop:i?`1px solid ${D.border}`:"none",flexWrap:"wrap"}}>
            <div style={{flex:1,minWidth:"160px"}}>
              <span style={{fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.textPrimary}}>{r.label}</span>
              <span style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary,marginLeft:"8px"}}>{r.value}</span>
            </div>
            <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{[r.on, r.source, r.recordedBy].filter(Boolean).join(" · ")}</span>
            <span style={{fontFamily:D.mono,fontSize:"12px",textTransform:"uppercase",padding:"2px 8px",borderRadius:D.pill,
                          background:(CONFIDENCE_TONE[r.confidence]??D.textMuted)+"14",border:`1px solid ${(CONFIDENCE_TONE[r.confidence]??D.textMuted)}33`,
                          color:textOn(CONFIDENCE_TONE[r.confidence]??D.textMuted)}}>{r.confidence}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}

/**
 * Settings' Passport part on the player page (EXPERIENCE_PASS §1.6, Slice 6):
 * where his record may travel and whether scouts see him, the same part a
 * family has on his file, narrowed to him. It was a tab of everybody's
 * Settings; here it is offered to whoever opens his page, behind a tap, so
 * opening a boy reads nothing of it. What it lists is the server's
 * (passport_consent_read, scouting_consent: his family, the office of a
 * school named, his own coach), as it always was.
 */
const PassportTab = lazy(() => import("./SettingsView.jsx").then((m) => ({ default: m.PassportTab })));
// A boy's Journey tab (3 Dec 2026): its own chunk, read only when the tab is open.
const PlayerJourney = lazy(() => import("./profiles/journey.jsx"));
function PassportConsentPart({ player, role }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{padding:"0 24px"}}>
      <button type="button" onClick={()=>setOpen((o)=>!o)} aria-expanded={open} data-testid="player-passport-consent-open" className="pressBtn"
        style={{marginTop:"12px",minHeight:"44px",padding:"0 16px",borderRadius:D.pill,border:`1px solid ${D.border}`,background:"transparent",cursor:"pointer",
          fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>
        {open ? "Hide where his record may travel" : "Where his record may travel"}
      </button>
      {open&&(
        <div style={{marginTop:"12px"}} data-testid="player-passport-consent">
          <Suspense fallback={<div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Reading…</div>}>
            <PassportTab role={role} only={[{ id: player.id, name: player.name }]}/>
          </Suspense>
        </div>
      )}
    </div>
  );
}

// The eleven methods the Laws recognise (db/13), in the words a coach reads
// rather than the column's snake_case. "Caught and bowled" is deliberately
// absent — see db/26's own comment: ball_event has no fielder/catcher
// column, so there is nothing here to distinguish the bowler taking his own
// catch from any other fielder taking it off him. Both are just `caught`.
const DISMISSAL_METHOD_LABEL = {
  bowled: "Bowled", caught: "Caught", lbw: "LBW", run_out: "Run out",
  stumped: "Stumped", hit_wicket: "Hit wicket", handled_ball: "Handled the ball",
  obstructing_field: "Obstructing the field", timed_out: "Timed out",
  retired_out: "Retired out", hit_twice: "Hit the ball twice",
};
// NULL is a real wicket whose method the log never carried — not one to drop
// (db/26, and the read API's comment beside `dismissal_breakdown`). Naming it
// plainly here is what keeps a sum over this card equal to the flat
// career.dismissals / career.wickets count it refines.
const dismissalMethodLabel = (m) => m == null ? "Method not recorded" : (DISMISSAL_METHOD_LABEL[m] ?? m);

/**
 * "How he's out" (batting) or "how he takes wickets" (bowling), by method.
 *
 * `live` is the shared useLive("dismissal_breakdown", role) result — one
 * fetch for the whole profile, filtered here to this player and this side,
 * because the resource is long-form across every player and both sides (see
 * lib/live.js). CONVENTION: no mock fallback for a derived match statistic —
 * signed out, this says so rather than drawing an invented bar.
 */
function DismissalMethodCard({ title, testId, color, live, playerId, side, emptyMessage, onRetry }) {
  if (!signedIn()) {
    return (
      <Card sx={{padding:"14px"}} data-testid={testId}>
        <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"12px"}}>{title}</div>
        <EmptyState message="Sign in to see dismissal analysis — it is derived from live match data."/>
      </Card>
    );
  }
  const { rows, loading, error } = live;
  const mine = rows.filter((r)=>r.playerId===playerId && r.side===side);
  const total = mine.reduce((s,r)=>s+r.count,0);
  // Every real method first, largest first; an unrecorded method last,
  // regardless of its count, so the card reads "here's how" before "and here's
  // what we don't know".
  const sorted = [...mine].sort((a,b)=>
    (a.method===null)-(b.method===null) || b.count-a.count);
  return (
    <Card sx={{padding:"14px"}} data-testid={testId}>
      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"12px"}}>{title}</div>
      {loading ? <EmptyState loading what="dismissals"/>
       : error ? <EmptyState error={error} what="dismissals" onRetry={onRetry}/>
       : !sorted.length ? <EmptyState message={emptyMessage}/>
       : <>{sorted.map((r)=>{
          const pct = total>0 ? Math.round((r.count/total)*100) : 0;
          return (
            <div key={r.method ?? "unrecorded"} style={{marginBottom:"9px"}}>
              <div style={{display:"flex",justifyContent:"space-between",fontFamily:D.body,fontSize:"12px",color:D.textPrimary,marginBottom:"3px"}}>
                <span>{dismissalMethodLabel(r.method)}</span>
                <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{r.count} · {pct}%</span>
              </div>
              <div style={{height:"6px",borderRadius:D.pill,background:D.surf2,overflow:"hidden"}}>
                <div style={{height:"100%",width:`${pct}%`,borderRadius:D.pill,background:color}}/>
              </div>
            </div>
          );
        })}
        <SourceLine testid={`${testId}-source`} source={SRC_BALLS} window={WINDOW_ALL}
          denominator={{ n: total, unit: side==="bowling" ? "wicket" : "dismissal" }}/></>}
    </Card>
  );
}

// CareerWagonWheel is the pupil's Passport → Wheel tab too (step 4 S3): his
// own points, read under his own selfaccess, the SCRBRD-102 panel with them.
export { CareerWagonWheel, ProfilesView, DismissalMethodCard, dismissalMethodLabel };
