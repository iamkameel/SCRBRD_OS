import { PAST_WORDS, kindOf, pastOf } from "../lib/matchDay.js";
import { Suspense, useEffect, useState } from "react";
import { lazyAgain as lazy } from "../lib/lazyAgain.jsx";
import { holdsCapability } from "../rbac/index.js";
import { D } from "../design/tokens.js";

// Hilton's navy: a kit colour, data rather than theme (data/institution.js).
const HILTON_KIT = "#003366";
import { SR } from "../scorer/format.js";
import { heldOutLine, rankable, rowRate } from "../lib/compare.js";
import { Avatar, Badge, Btn, Card, EmptyState, Pill, SectionHeader } from "../ui/primitives.jsx";
import { WeatherChip } from "./shared.jsx";
import { SeasonHistory } from "./SeasonHistoryView.jsx";
import { RecordBoards } from "./records.jsx";
import { AddFixtureModal } from "./fixtures.jsx";
import { PlayingConditions } from "./playingconditions.jsx";
import { CompetitionBracket, KnockoutBracket } from "./bracket.jsx";
import { demoBracket } from "../lib/bracket.js";

// The fixture planner (SCRBRD-123) loads when its tab is first opened.
const FixturePlanner = lazy(() => import("./planner.jsx").then((m) => ({ default: m.FixturePlanner })));
import { useLive, usePlayersWithCareerState, useRows, useWeather } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { T } from "../design/tokens.js";
import { useTheme } from "../design/theme.js";
import { schoolsWhere } from "../lib/session.js";
import {
  ALL_SEASONS, awardSeasons, bestBattingAverages, bestBowlingEconomies, defaultAwardSeason, mvpRanking,
  playersForSeason, rankingMethod, scoped, showsRankings, topRunScorers, topWicketTakers,
  fieldingForSeason, fieldingDismissals, keepingDismissals, topFielders, topKeepers,
} from "../lib/seasonAwards.js";
import { heldRoles } from "../lib/features.js";
import { Icon } from "../ui/icons.jsx";
import { SourceLine } from "../ui/sourceLine.jsx";
import { SRC_ENTERED, SRC_RECORD, SRC_RESULTS, WINDOW_ALL, ballsFacedBasis, seasonWindow } from "../lib/sourceWords.js";
import { basisWords } from "../lib/standings.js";
import { signedIn } from "../lib/api.js";
import { cardOf } from "../lib/matchCards.js";
import { sidesOf, sidesLine } from "../lib/matchCentre.js";
import { humanDateTime } from "../lib/format.js";
import { MIN_BALLS_FACED } from "@scrbrd/scoring";

// ══════════════════════════════════════════════════════
//  LEAGUE MANAGEMENT VIEW
// ══════════════════════════════════════════════════════
function LeagueView({ role, homeBar = null }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const compsRead = useLive("competitions", role);
  const COMPETITIONS = compsRead.rows;
  const [fixtureNonce, setFixtureNonce] = useState(0);
  const MATCHES = useLive("matches", role, fixtureNonce).rows;
  const GROUNDS = useRows("grounds", role);
  // Bumped by the Awards tab's Retry: every read the tab ranks from, again.
  const [careerNonce, setCareerNonce] = useState(0);
  const CAREER = usePlayersWithCareerState(role, careerNonce);
  const PLAYERS = CAREER.rows;
  const WEATHER = useWeather(role);
  const [selComp, setSelComp] = useState("comp1");
  const [tab,     setTab]     = useState("table");
  // SCRBRD-084. Scoping for the Awards tab, independent of which competition
  // is selected above — a season roll-up is a school/team question, not a
  // competition one, and the pilot's one season carries fixtures across
  // several competitions and none at all for some sides.
  const [awardsSchool, setAwardsSchool] = useState("");
  const [awardsTeam,   setAwardsTeam]   = useState("");
  // RECOGNITION R9: which side's record boards the Records tab shows. The
  // server decides what this reader may see of them (db/143 record_board()).
  const [recSchool, setRecSchool] = useState("");
  const [recTeam,   setRecTeam]   = useState("");
  // SCRBRD-086. Which season the Awards tab rolls up. null until somebody
  // chooses: the tab then opens on defaultAwardSeason() — the current season
  // when it has figures — once the season-scoped read has said which seasons
  // do. The seasons, and which is current, come from the server
  // (career_by_season), never from a date worked out in the browser.
  const [awardsSeason, setAwardsSeason] = useState(null);
  const SEASON_CAREER = useLive("career_by_season", role, careerNonce);
  const [editRow, setEditRow] = useState(null);  // team row being edited
  const [addFixture, setAddFixture] = useState(false);
  // fixture.create, not fixture.update: this offers the ARRANGE form, and a
  // role holding only fixture.update (competitionadmin, rescheduling across a
  // league) would see the button and then be refused by match_insert() in
  // db/09 — the exact "a button that then says no" bug canScore()'s own
  // comment warns against.
  const fixtureSchools = schoolsWhere("fixture.create");
  const comp = COMPETITIONS.find(c=>c.id===selComp) ?? COMPETITIONS[0];
  // The ladder, from the server, for the competition on screen. The demo
  // carries its table on the competition row; a live competition has none
  // there and this read is where it comes from — with its divisions.
  const LADDER = useLive("league", role, 0, comp?.live ? { competitionId: comp.id } : null).rows;
  // SCRBRD-060: a knockout draws its bracket where a league draws its table.
  // A competition on the platform says so by comp_type; the demonstration's
  // cup by its own `bracket`. Its first tab is the bracket, so "table" (the
  // tab a competition opens on) means the bracket for a cup.
  const isCup = !!comp && (comp.type==="knockout" || (!comp.live && !!comp.bracket));
  const view = tab==="table" && isCup ? "bracket" : tab;
  const canEdit = holdsCapability(role,"competition.manage");
  // Recognition D23 / A15 (R5b): a list of players ordered by a figure — the
  // Top Performers tab, the Season Awards tab and its MVP — is drawn for
  // staff only, labelled with its method. A pupil, a parent, a `player` with
  // no file, a parent who is also a spectator: none is offered either tab,
  // and neither is drawn for them even if `tab` somehow names it.
  const ranks = showsRankings(heldRoles(role));

  // Editable table row state
  const [tableEdit, setTableEdit] = useState({}); // { teamName: {W,L,NR} }

  // The competition's fixtures: a live fixture names its competition by id
  // (competitionId); the demonstration's rows carry `competition`. Matched on
  // the competition on screen, not the selector's starting value ("comp1"),
  // which no live competition is called.
  const compMatches = MATCHES.filter(m=>(comp && (m.competition===comp.id || (m.competitionId!=null && m.competitionId===comp.id))) || (!comp && m.competition===selComp));
  const live = signedIn();
  // A finished fixture's result in words, from the route its own page reads
  // (GET /api/matches/:id/result); the fixtures read carries none.
  const [resultsSaid, setResultsSaid] = useState(/** @type {Record<string, string | null>} */ ({}));
  const doneKey = live ? compMatches.filter(m=>m.status==="complete").map(m=>m.id).join(",") : "";
  useEffect(() => {
    const want = doneKey ? doneKey.split(",").filter((id) => !(id in resultsSaid)) : [];
    if (!want.length) return undefined;
    let off = false;
    // All of them in one read (lib/matchCards.js: each match's result route answer), not one request a fixture.
    Promise.all(want.map((id) => cardOf(id).then((c) => [id, c.result?.result?.text ?? null], () => [id, null])))
      .then((pairs) => { if (!off) setResultsSaid((w) => ({ ...w, ...Object.fromEntries(pairs) })); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneKey]);
  const sideNames = (m) => sidesLine(m);
  // A match whose day has gone by with no result is with the completed ones, and says so (lib/matchDay.js). The table reads the record.
  const resultOf = (m) => { const past = pastOf(m); return past ? PAST_WORDS[past].state : live ? resultsSaid[m.id] ?? null : m.result ?? null; };
  const done = compMatches.filter((m) => kindOf(m) === "completed");

  // Top performers from squad: the demonstration's own school; in a live
  // session the read is already this reader's school, so every row of it.
  const ours = (p) => live || p.school==="HIL";
  // Q12: an average under thirty balls faced is a guide, not a figure, and ranks nobody.
  const topBat = PLAYERS.filter(p=>ours(p)&&p.avg>0&&rankable(p,"avg")).sort((a,b)=>b.avg-a.avg).slice(0,5);
  const topBatHeld = heldOutLine(PLAYERS.filter(p=>ours(p)&&p.avg>0), "avg");
  const topBowl = PLAYERS.filter(p=>ours(p)&&p.wkts>0).sort((a,b)=>b.wkts-a.wkts).slice(0,5);

  // Every school and team this reader's career rows actually carry — never a
  // hand-written list, so the selector only ever offers a scope this person
  // can already see (the read itself is the scope; this only presents it).
  const awardSchools = [...new Map(PLAYERS.filter(p=>p.school).map(p=>[p.school, p.schoolName || p.school])).entries()];
  const awardTeams = [...new Set(PLAYERS.filter(p=>awardsSchool ? p.school===awardsSchool : true).map(p=>p.team).filter(Boolean))].sort();
  const awardScope = { school: awardsSchool || null, team: awardsTeam || null };
  const recSchoolId = recSchool || awardSchools[0]?.[0] || "";
  const recTeams = [...new Set(PLAYERS.filter(p=>p.school===recSchoolId).map(p=>p.team).filter(Boolean))].sort();
  const recTeamCode = recTeam && recTeams.includes(recTeam) ? recTeam : (recTeams[0] || "");
  // Every season is the `career` read, exactly as this tab has always ranked
  // it; one season is that season's rows of `career_by_season`. The sample
  // floors then apply to whichever the rankings are handed. Until the season
  // read answers there is nothing to open on, and the lists wait rather than
  // showing every season's figures under this season's name.
  const seasonChoice = awardSeasons(SEASON_CAREER.rows);
  const seasonPending = awardsSeason == null && SEASON_CAREER.loading;
  const activeSeason = awardsSeason ?? defaultAwardSeason(seasonChoice);
  const AWARD_PLAYERS = activeSeason === ALL_SEASONS ? PLAYERS : playersForSeason(PLAYERS, SEASON_CAREER.rows, activeSeason);
  // Fielding and keeping (RECOGNITION R12) ride only on the season read:
  // every season is each boy's seasons summed.
  const FIELDING_PLAYERS = fieldingForSeason(PLAYERS, SEASON_CAREER.rows, activeSeason);
  // What the lists on screen are ranked from, and whether it arrived. Every
  // season is the players read with `career` over it; one season is that
  // season's rows of `career_by_season`. A read that failed or timed out is
  // said, with a way to ask again — never drawn as empty lists, which would
  // read as "nobody has scored a run".
  // What the read behind the lists says, in the one vocabulary (GA-I08). Every
  // season is two reads: a career read that failed beside players who arrived
  // is `partial`, and the tab ranks nothing from it, because players without
  // their figures would rank as players who have not played.
  const awardsRead = activeSeason === ALL_SEASONS
    ? CAREER.read
    : readState(SEASON_CAREER, { what: "this season's figures" });
  const awardsFailed = !seasonPending && ["failed", "partial", "forbidden", "disabled"].includes(awardsRead.state);
  const awardsLoading = seasonPending || awardsRead.state === "loading";

  const NRR = (nrr) => (
    <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:600,color:nrr>0?D.emerald:nrr<0?D.rose:D.textMuted}}>
      {nrr>=0?"+":""}{nrr.toFixed(2)}
    </span>
  );

  return (
    <div className="os-page">
      <SectionHeader title="League Management" sub={ranks ? "Standings · Fixtures · Results · Top Performers" : "Standings · Fixtures · Results"} color={D.amber}
        actions={fixtureSchools.length>0&&<Btn size="sm" onClick={()=>setAddFixture(true)}>Add a fixture</Btn>}/>
      {homeBar}
      {signedIn()&&!compsRead.loading&&!compsRead.error&&COMPETITIONS.length===0&&(
        <Card data-testid="leagues-empty">
          <EmptyState title="No leagues yet." sub="A league shows here, with its table, when the school joins one."/>
        </Card>
      )}

      {/* Competition selector */}
      <div style={{display:"flex",gap:"8px",marginBottom:"20px",flexWrap:"wrap"}}>
        {COMPETITIONS.map(c=>(
          <button key={c.id} onClick={()=>{setSelComp(c.id);setTab("table");}} data-testid={`league-comp-${c.id}`} aria-pressed={comp?.id===c.id} className="pressBtn" style={{
            padding:"8px 16px",borderRadius:D.md,cursor:"pointer",textAlign:"left",
            border:`1px solid ${selComp===c.id?D.amber+"55":D.border}`,
            background:selComp===c.id?D.amber+"10":D.surf1,
          }}>
            <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:selComp===c.id?700:400,color:selComp===c.id?D.textPrimary:D.textSecondary}}>{c.name}</div>
            <div style={{display:"flex",gap:"4px",marginTop:"3px",flexWrap:"wrap"}}>
              <Badge color={D.sky}>{c.format}</Badge>
              <Badge color={D.teal}>{c.ageGroup}</Badge>
              <Badge color={c.active?D.emerald:D.textMuted}>{c.active?"Active":"Ended"}</Badge>
            </div>
          </button>
        ))}
      </div>

      {comp&&(
        <>
          {/* Tab bar */}
          <div style={{display:"flex",gap:"6px",marginBottom:"16px",flexWrap:"wrap"}}>
            {["bracket","table","fixtures","results","performers","awards","records","history","conditions","planner"].filter(t=>{
              if(t==="bracket") return isCup;
              if(t==="table") return !isCup&&(comp.table||comp.type==="league"||comp.type==="tournament");
              // SCRBRD-114: a competition on the platform has playing conditions; a demonstration row has none to read.
              if(t==="conditions") return !!comp.live;
              // SCRBRD-123: the competition's manager plans its fixtures; the API decides who that is, this offers the tab to those whose role can.
              if(t==="planner") return !!comp.live&&holdsCapability(role,"competition.conditions.manage");
              if(t==="performers"||t==="awards") return ranks;
              // RECOGNITION R9: signed in only (D22); the read says what this reader may see.
              if(t==="records") return signedIn();
              return true;
            }).map(t=>(
              <button key={t} aria-pressed={view===t} data-testid={`league-tab-${t}`} onClick={()=>setTab(t)} className="pressBtn" style={{
                padding:"6px 16px",minHeight:"44px",borderRadius:D.pill,cursor:"pointer",textTransform:t==="conditions"||t==="planner"?"none":"capitalize",
                border:`1px solid ${view===t?D.amber+"55":D.border}`,background:view===t?D.amber+"14":"transparent",
                fontFamily:D.body,fontSize:"12px",fontWeight:view===t?600:400,color:view===t?D.amber:D.textMuted,
              }}>{t==="conditions"?"Playing conditions":t==="planner"?"Fixture planner":t}</button>
            ))}
          </div>

          {/* ── TABLE ── */}
          {view==="table"&&comp.live&&(LADDER.length?<LiveLadder rows={LADDER} comp={comp}/>:(
            <div style={{textAlign:"center",padding:"40px",color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>No standings yet.</div>
          ))}
          {view==="table"&&!comp.live&&(comp.table?(
            <Card>
              <div style={{padding:"14px 16px",borderBottom:`1px solid ${D.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div>
                  <div style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary}}>{comp.name}</div>
                  <div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,marginBottom:"6px"}}>{comp.format}</div>
                  <SourceLine testid="source-line-ladder-demo" demo demoWhy="invented standings"
                    scope={`${comp.teams} teams, ${comp.region}`} window={comp.season ?? null}/>
                </div>
                {canEdit&&<Btn size="sm" variant="ghost" onClick={()=>setEditRow("all")}>Edit Standings</Btn>}
              </div>
              <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse"}}>
                  <thead>
                    <tr style={{background:D.surf2}}>
                      {["#","Team","P","W","L","NR","Pts","NRR","Form","Action"].map(h=>(
                        <th key={h} style={{padding:"10px 12px",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",textAlign:h==="Team"?"left":"center",whiteSpace:"nowrap"}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comp.table.map((t,i)=>{
                      const isHilton = t.team.includes("Hilton");
                      const isEdit = editRow==="all";
                      const ed = tableEdit[t.team]||{};
                      return (
                        <tr key={t.team} style={{borderTop:`1px solid ${D.border}`,background:isHilton?D.indigo+"08":"transparent"}}>
                          <td style={{padding:"11px 12px",textAlign:"center"}}>
                            <div style={{width:"24px",height:"24px",borderRadius:"50%",background:i===0?D.amber+"22":D.surf2,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto"}}>
                              <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:700,color:i===0?D.amber:D.textMuted}}>{i+1}</span>
                            </div>
                          </td>
                          <td style={{padding:"11px 12px"}}>
                            <div style={{display:"flex",alignItems:"center",gap:"8px"}}>
                              <div style={{width:"8px",height:"8px",borderRadius:"50%",background:isHilton?HILTON_KIT:D.textMuted,flexShrink:0}}/>
                              <span style={{fontFamily:D.body,fontSize:"12px",fontWeight:isHilton?700:400,color:isHilton?D.textPrimary:D.textSecondary}}>{t.team}</span>
                              {isHilton&&<Badge color={D.indigo}>Us</Badge>}
                            </div>
                          </td>
                          {["P","W","L","NR"].map(k=>(
                            <td key={k} style={{padding:"11px 12px",textAlign:"center"}}>
                              {isEdit&&k!=="P"?(
                                <input type="number" aria-label={`${t.team} — ${k}`} defaultValue={t[k]} onChange={e=>setTableEdit(prev=>({...prev,[t.team]:{...prev[t.team],[k]:Number(e.target.value)}}))}
                                  style={{width:"56px",background:D.surf2,border:`1px solid ${D.borderMed}`,borderRadius:D.sm,padding:"3px 6px",fontFamily:D.mono,fontSize:T.role.control.fontSize,color:D.textPrimary,textAlign:"center"}}/>
                              ):(
                                <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textSecondary}}>{t[k]}</span>
                              )}
                            </td>
                          ))}
                          <td style={{padding:"11px 12px",textAlign:"center"}}>
                            <span style={{fontFamily:D.mono,fontSize:"14px",fontWeight:700,color:isHilton?D.emerald:D.textPrimary}}>{isEdit&&ed.pts!=null?ed.pts:t.pts}</span>
                          </td>
                          <td style={{padding:"11px 12px",textAlign:"center"}}>{NRR(t.nrr)}</td>
                          <td style={{padding:"11px 12px",textAlign:"center"}}>
                            <div style={{display:"flex",gap:"2px",justifyContent:"center"}}>
                              {Array.from({length:t.P},(_,j)=>j<t.W?"W":j<t.W+t.L?"L":"N").map((r,j)=>(
                                <div key={j} style={{width:"12px",height:"12px",borderRadius:"2px",background:r==="W"?D.emerald+"44":r==="L"?D.rose+"44":D.amber+"44",display:"flex",alignItems:"center",justifyContent:"center"}}>
                                  <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:700,color:r==="W"?D.emerald:r==="L"?D.rose:D.amber}}>{r}</span>
                                </div>
                              ))}
                            </div>
                          </td>
                          <td style={{padding:"11px 12px",textAlign:"center"}}>
                            {canEdit&&isEdit&&(
                              <button onClick={()=>setEditRow(null)} style={{background:D.emerald+"18",border:`1px solid ${D.emerald}33`,borderRadius:D.sm,padding:"3px 8px",cursor:"pointer",color:D.emerald,fontFamily:D.body,fontSize:"12px"}}>Save</button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {editRow==="all"&&<div style={{padding:"12px 16px",borderTop:`1px solid ${D.border}`}}><Btn onClick={()=>setEditRow(null)}>✓ Save Changes</Btn></div>}
            </Card>
          ):(
            <div style={{textAlign:"center",padding:"40px",color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>No standings table for this competition format.</div>
          ))}

          {/* ── CUP BRACKET (SCRBRD-060) ── */}
          {view==="bracket"&&(
            <Card sx={{padding:"14px 16px"}}>
              <div style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary,marginBottom:"4px"}}>{comp.name}</div>
              {comp.live
                ? <div style={{marginBottom:"10px"}}><CompetitionBracket competitionId={comp.id}/></div>
                : <>
                    <div style={{marginBottom:"14px"}}><SourceLine testid="source-line-bracket-demo" demo demoWhy="an invented cup"
                      scope={`${comp.teams} teams, ${comp.region}`} window={comp.season ?? null}/></div>
                    <KnockoutBracket bracket={demoBracket(comp.bracket ?? [])}/>
                  </>}
            </Card>
          )}

          {/* ── FIXTURES ── */}
          {tab==="fixtures"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
              {compMatches.filter(m=>m.status==="upcoming"&&kindOf(m)==="upcoming").length===0&&(
                <Card sx={{padding:"32px",textAlign:"center"}}><div style={{color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>No upcoming fixtures in this competition.</div></Card>
              )}
              {compMatches.filter(m=>m.status==="upcoming"&&kindOf(m)==="upcoming").map(m=>{
                const w = WEATHER[m.id];
                return (
                  <Card key={m.id} sx={{padding:"14px 16px"}}>
                    <div style={{display:"flex",gap:"16px",alignItems:"center",flexWrap:"wrap"}}>
                      <div style={{flex:1}}>
                        <div style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary,marginBottom:"3px"}}>{live ? sidesOf(m).home.full : m.homeTeam} <span style={{color:D.textMuted,fontSize:"12px",fontWeight:400}}>v</span> {live ? sidesOf(m).away.full : m.awayTeam}</div>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}><Icon name="calendar"/> {live ? humanDateTime(m.date, m.time) : m.date}{m.venue ? <> · <Icon name="map-pin"/> {m.venue}</> : null}</div>
                      </div>
                      {w&&<WeatherChip w={w} status={m.status} compact/>}
                      {m.transport?.bus&&<Pill color={D.lime}><Icon name="bus"/> {m.transport.depart}</Pill>}
                      {canEdit&&<Btn size="sm" variant="ghost">Enter Result</Btn>}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {/* ── RESULTS ── */}
          {tab==="results"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
              {done.length===0&&(
                <Card sx={{padding:"32px",textAlign:"center"}}><div style={{color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>No results yet.</div></Card>
              )}
              {done.map(m=>(
                <Card key={m.id} sx={{padding:"14px 16px",border:`1px solid ${live?D.border:m.result?.includes("Hilton")?D.emerald+"22":D.rose+"11"}`}}>
                  <div style={{display:"flex",gap:"12px",alignItems:"center",flexWrap:"wrap"}}>
                    {/* W or L is the demonstration's school's; a live result is said in words below. */}
                    {!live&&<Badge color={m.result?.includes("Hilton")?D.emerald:D.rose}>{m.result?.includes("Hilton")?"W":"L"}</Badge>}
                    <div style={{flex:1}}>
                      <div style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary}}>{sideNames(m)}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{live ? humanDateTime(m.date, m.time) : m.date}{m.venue ? ` · ${m.venue}` : ""}</div>
                    </div>
                    {m.scorecard&&(
                      <div style={{display:"flex",gap:"8px",fontFamily:D.mono,fontSize:"12px"}}>
                        <span style={{color:D.emerald}}>{m.scorecard.home.score} ({m.scorecard.home.overs})</span>
                        <span style={{color:D.textMuted}}>v</span>
                        {m.scorecard.away&&<span style={{color:D.textSecondary}}>{m.scorecard.away.score} ({m.scorecard.away.overs})</span>}
                      </div>
                    )}
                    <div style={{fontFamily:D.body,fontSize:"12px",color:live?D.textPrimary:m.result?.includes("Hilton")?D.emerald:D.amber,fontStyle:live?"normal":"italic"}}>{resultOf(m)}</div>
                    {canEdit&&<Btn size="sm" variant="ghost">Edit</Btn>}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {/* ── TOP PERFORMERS ── */}
          {tab==="performers"&&ranks&&(
            <>
            <div style={{marginBottom:"12px"}}>
              {/* The two lists rank Hilton's players (school "HIL") of every age group, whatever competition is chosen above. */}
              <SourceLine testid="source-line-performers" demo={!signedIn()} demoWhy="sample players"
                source={SRC_RECORD} scope="Hilton College, every age group" window={WINDOW_ALL}
                denominator={ballsFacedBasis(PLAYERS.filter(p=>p.school==="HIL"))}/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"14px"}}>
              <Card data-testid="performers-batting" data-ranking="players">
                <div style={{padding:"12px 14px",borderBottom:`1px solid ${D.border}`}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary}}><Icon name="bat"/> Top Batters — {comp.ageGroup}</div>
                  <div data-testid="performers-batting-method" style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>{rankingMethod("average", ALL_SEASONS)}</div>
                  {topBatHeld&&<div data-testid="performers-batting-held" style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>{topBatHeld}</div>}
                </div>
                {topBat.map((p,i)=>(
                  <div key={p.id} style={{padding:"10px 14px",borderBottom:`1px solid ${D.border}`,display:"flex",alignItems:"center",gap:"10px"}}>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,width:"16px"}}>{i+1}</span>
                    <Avatar name={p.name} size={28} color={D.sky}/>
                    <div style={{flex:1}}>
                      <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:500,color:D.textPrimary}}>{p.name}</div>
                      <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{p.team}</div>
                    </div>
                    <div style={{textAlign:"right"}}>
                      <div style={{fontFamily:D.mono,fontSize:"14px",fontWeight:700,color:p.avg>=40?D.emerald:D.sky}}>{rowRate(p,"avg").text}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>avg</div>
                    </div>
                    <div style={{textAlign:"right"}}>
                      <div style={{fontFamily:D.mono,fontSize:rowRate(p,"sr").held?"12px":"13px",color:rowRate(p,"sr").held?D.textMuted:D.amber}}>{rowRate(p,"sr").text}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>SR</div>
                    </div>
                  </div>
                ))}
              </Card>
              <Card data-testid="performers-bowling" data-ranking="players">
                <div style={{padding:"12px 14px",borderBottom:`1px solid ${D.border}`}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary}}><Icon name="ball"/> Top Bowlers — {comp.ageGroup}</div>
                  <div data-testid="performers-bowling-method" style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>{rankingMethod("wicketCount", ALL_SEASONS)}</div>
                </div>
                {topBowl.map((p,i)=>(
                  <div key={p.id} style={{padding:"10px 14px",borderBottom:`1px solid ${D.border}`,display:"flex",alignItems:"center",gap:"10px"}}>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,width:"16px"}}>{i+1}</span>
                    <Avatar name={p.name} size={28} color={D.violet}/>
                    <div style={{flex:1}}>
                      <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:500,color:D.textPrimary}}>{p.name}</div>
                      <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{p.team}</div>
                    </div>
                    <div style={{textAlign:"right"}}>
                      <div style={{fontFamily:D.mono,fontSize:"14px",fontWeight:700,color:D.roseText}}>{p.wkts}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>wkts</div>
                    </div>
                    <div style={{textAlign:"right"}}>
                      <div style={{fontFamily:D.mono,fontSize:rowRate(p,"econ").held?"12px":"13px",color:rowRate(p,"econ").held?D.textMuted:p.econ<=6.5?D.emerald:D.amber}}>{rowRate(p,"econ").text}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>econ</div>
                    </div>
                  </div>
                ))}
              </Card>
            </div>
            </>
          )}

          {/* ── SEASON AWARDS / MVP (SCRBRD-084), season by season (SCRBRD-086) ── */}
          {tab==="awards"&&ranks&&(
            <div data-testid="season-awards">
              <div style={{display:"flex",gap:"8px",flexWrap:"wrap",marginBottom:"8px"}}>
                <select value={seasonPending?"":activeSeason} onChange={e=>setAwardsSeason(e.target.value)}
                  aria-label="Season" data-testid="awards-season-select" disabled={seasonPending}
                  style={{padding:"6px 10px",minHeight:"44px",borderRadius:D.md,background:D.surf2,border:`1px solid ${D.border}`,color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize}}>
                  {seasonPending&&<option value="">Loading seasons…</option>}
                  <option value={ALL_SEASONS}>All seasons</option>
                  {seasonChoice.seasons.map(s=><option key={s} value={s}>{s}{s===seasonChoice.current?" (current)":""}</option>)}
                </select>
                {awardSchools.length>1&&(
                  <select value={awardsSchool} onChange={e=>{setAwardsSchool(e.target.value);setAwardsTeam("");}}
                    aria-label="School" data-testid="awards-school-select"
                    style={{padding:"6px 10px",minHeight:"44px",borderRadius:D.md,background:D.surf2,border:`1px solid ${D.border}`,color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize}}>
                    <option value="">All schools</option>
                    {awardSchools.map(([id,name])=><option key={id} value={id}>{name}</option>)}
                  </select>
                )}
                <select value={awardsTeam} onChange={e=>setAwardsTeam(e.target.value)}
                  aria-label="Team" data-testid="awards-team-select"
                  style={{padding:"6px 10px",minHeight:"44px",borderRadius:D.md,background:D.surf2,border:`1px solid ${D.border}`,color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize}}>
                  <option value="">All teams</option>
                  {awardTeams.map(t=><option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div style={{marginBottom:"16px"}}>
                <SourceLine testid="awards-season-scope"
                  source={SRC_RECORD}
                  scope={`${awardsSchool ? (awardSchools.find(([id])=>id===awardsSchool)?.[1] ?? "One school") : "Every school you may see"}, ${awardsTeam || "every team"}`}
                  window={seasonPending ? null : activeSeason===ALL_SEASONS ? WINDOW_ALL : seasonWindow(activeSeason)}
                  denominator={seasonPending || awardsLoading || awardsFailed ? null : ballsFacedBasis(scoped(AWARD_PLAYERS, awardScope), MIN_BALLS_FACED)}>
                  {seasonPending ? "Finding the seasons on record…"
                    : SEASON_CAREER.error && activeSeason===ALL_SEASONS ? "The seasons could not be loaded, so these are the figures across every season."
                    : activeSeason===ALL_SEASONS ? "Every match you may see."
                    : "The matches that started in it. The sample floors apply to this season's balls alone."}
                </SourceLine>
              </div>
              {awardsFailed ? (
                <AwardsReadFailed read={awardsRead} onRetry={()=>setCareerNonce(n=>n+1)}/>
              ) : awardsLoading ? (
                <Card data-testid="awards-loading">
                  <div style={{padding:"20px 14px",textAlign:"center",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
                    {seasonPending||activeSeason!==ALL_SEASONS ? "Loading this season's figures…" : "Loading the figures…"}
                  </div>
                </Card>
              ) : (<>
              <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"14px"}}>
                <RankedList testId="awards-run-scorers" icon="bat" title="Top Run-Scorers" color={D.sky}
                  rows={topRunScorers(AWARD_PLAYERS, awardScope)}
                  primary={p=>p.runs} primaryLabel="runs" secondary={p=>rowRate(p,"avg").text} secondaryLabel="avg"
                  method={rankingMethod("runs", activeSeason)}/>
                <RankedList testId="awards-wicket-takers" icon="ball" title="Top Wicket-Takers" color={D.violet}
                  rows={topWicketTakers(AWARD_PLAYERS, awardScope)}
                  primary={p=>p.wkts} primaryLabel="wkts" secondary={p=>rowRate(p,"econ").text} secondaryLabel="econ"
                  method={rankingMethod("wickets", activeSeason)}/>
                <RankedList testId="awards-batting-index" icon="trending-up" title="Best Batting Index" color={D.emerald}
                  rows={bestBattingAverages(AWARD_PLAYERS, awardScope).map(x=>({...x.player,index:x.index.value}))}
                  primary={p=>p.index} primaryLabel="index" secondary={p=>rowRate(p,"avg").text} secondaryLabel="avg"
                  empty="Nobody here has faced the 30 balls the index needs yet."
                  method={rankingMethod("batting", activeSeason)}/>
                <RankedList testId="awards-bowling-index" icon="trending-down" title="Best Bowling Index" color={D.orange}
                  rows={bestBowlingEconomies(AWARD_PLAYERS, awardScope).map(x=>({...x.player,index:x.index.value}))}
                  primary={p=>p.index} primaryLabel="index" secondary={p=>rowRate(p,"econ").text} secondaryLabel="econ"
                  empty="Nobody here has bowled the 36 balls the index needs yet."
                  method={rankingMethod("bowling", activeSeason)}/>
              </div>
              {/* RECOGNITION R12: fielding and keeping, from the wickets
                  that name their fielder, and the keeping record. */}
              <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"14px",marginTop:"14px"}}>
                <RankedList testId="awards-fielders" icon="hand" title="Top Fielders" color={D.emerald}
                  rows={SEASON_CAREER.error ? [] : topFielders(FIELDING_PLAYERS, awardScope)}
                  primary={fieldingDismissals} primaryLabel="ct + ro" secondary={p=>p.catches} secondaryLabel="ct"
                  empty={SEASON_CAREER.error ? "The fielding could not be loaded." : "No catch or run out here names its fielder yet."}
                  method={rankingMethod("fielding", activeSeason)}/>
                <RankedList testId="awards-keepers" icon="gloves" title="Top Wicketkeepers" color={D.violet}
                  rows={SEASON_CAREER.error ? [] : topKeepers(FIELDING_PLAYERS, awardScope)}
                  primary={keepingDismissals} primaryLabel="ct + st" secondary={p=>p.stumpings} secondaryLabel="st"
                  empty={SEASON_CAREER.error ? "The keeping could not be loaded." : "No keeper here has a catch or a stumping on record yet."}
                  method={rankingMethod("keeping", activeSeason)}/>
              </div>
              <div style={{marginTop:"14px"}}>
                <RankedList testId="awards-mvp" icon="trophy" title="MVP Ranking" color={D.amber}
                  rows={mvpRanking(AWARD_PLAYERS, awardScope).map(x=>({...x.player,mvp:x.score}))}
                  primary={p=>p.mvp} primaryLabel="rating" secondary={p=>p.team} secondaryLabel=""
                  empty="Nobody here clears the sample floor for either index yet."
                  method={rankingMethod("mvp", activeSeason)}/>
              </div>
              </>)}
            </div>
          )}

          {/* ── SCHOOL RECORD BOARDS (RECOGNITION R9, db/143) ── */}
          {tab==="records"&&(
            <div data-testid="league-records" style={{display:"grid",gap:"12px"}}>
              <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
                {awardSchools.length>1&&(
                  <select value={recSchoolId} onChange={e=>{setRecSchool(e.target.value);setRecTeam("");}}
                    aria-label="School" data-testid="records-school-select"
                    style={{minHeight:"44px",padding:"6px 10px",borderRadius:D.md,background:D.surf2,border:`1px solid ${D.border}`,color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize}}>
                    {awardSchools.map(([id,name])=><option key={id} value={id}>{name}</option>)}
                  </select>
                )}
                <select value={recTeamCode} onChange={e=>setRecTeam(e.target.value)}
                  aria-label="Side" data-testid="records-team-select"
                  style={{minHeight:"44px",padding:"6px 10px",borderRadius:D.md,background:D.surf2,border:`1px solid ${D.border}`,color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize}}>
                  {recTeams.length===0&&<option value="">No side to show</option>}
                  {recTeams.map(t=><option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              {recSchoolId&&recTeamCode
                ? <RecordBoards role={role} school={recSchoolId} side={recTeamCode} testid="staff-records"/>
                : <div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted}}>No side of yours to show records for.</div>}
            </div>
          )}

          {/* ── SEASON HISTORY ── */}
          {tab==="history"&&<SeasonHistory role={role}/>}
          {tab==="conditions"&&comp.live&&<PlayingConditions competition={comp}/>}
          {tab==="planner"&&comp.live&&(
            <Suspense fallback={<div role="status" style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Loading the planner…</div>}>
              <FixturePlanner competition={comp}/>
            </Suspense>
          )}
        </>
      )}

      {addFixture&&(
        <AddFixtureModal
          fixtureSchools={fixtureSchools}
          grounds={GROUNDS}
          matches={MATCHES}
          onClose={()=>setAddFixture(false)}
          onCreated={()=>{ setAddFixture(false); setFixtureNonce(n=>n+1); }}
        />
      )}
    </div>
  );
}

// One table per division, in rank order; entrants nobody has placed come
// last under their own heading. Rows arrive in the server's order.
function LiveLadder({ rows, comp }) {
  const groups = [];
  for (const r of rows) {
    const key = r.division?.id ?? "none";
    let g = groups.find(x=>x.key===key);
    if (!g) { g = { key, label: r.division ? `${r.division.name}` : (groups.length||rows.some(x=>x.division) ? "Not yet placed" : "Standings"), rows: [] }; groups.push(g); }
    g.rows.push(r);
  }
  return (
    <Card data-testid="live-ladder">
      <div style={{padding:"14px 16px",borderBottom:`1px solid ${D.border}`}}>
        <div style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary}}>{comp.name}</div>
        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,marginBottom:"6px"}}>{comp.format}{comp.divisions?` · ${comp.divisions} division${comp.divisions>1?"s":""}`:""}</div>
        {/* SCRBRD-114 phase 3a: computed from results under confirmed points, or the schools' own figures. */}
        <SourceLine testid="source-line-ladder"
          source={rows[0]?.basis==="computed"?SRC_RESULTS:rows[0]?.basis==="entered"?SRC_ENTERED:null}
          scope="Every team in this competition" window={comp.season ?? null}
          denominator={{ n: rows.length, unit: "team" }}>
          {rows[0]?.basis&&<span data-testid="ladder-basis">{basisWords(rows[0].basis)}</span>}
        </SourceLine>
      </div>
      {groups.map(g=>(
        <div key={g.key} data-testid={`ladder-${g.key}`}>
          <div style={{padding:"8px 16px",background:D.surf2,fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:D.textMuted}}>{g.label}</div>
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse"}}>
              <thead><tr>
                {["#","Team","P","W","L","T","D","NR","Pts","NRR"].map(h=>(
                  <th key={h} style={{padding:"8px 12px",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",textAlign:h==="Team"?"left":"center"}}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {g.rows.map((t,i)=>(
                  <tr key={t.id} style={{borderTop:`1px solid ${D.border}`}}>
                    <td style={{padding:"9px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"12px",fontWeight:700,color:(t.rank??i+1)===1?D.amber:D.textMuted}}>{t.rank??i+1}</td>
                    <td style={{padding:"9px 12px",fontFamily:D.body,fontSize:"12px",color:D.textPrimary}}>{t.name}</td>
                    {[t.played,t.wins,t.losses,t.ties??0,t.draws,t.noResult].map((v,j)=>(
                      <td key={j} style={{padding:"9px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"12px",color:D.textSecondary}}>{v}</td>
                    ))}
                    <td style={{padding:"9px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"14px",fontWeight:700,color:D.textPrimary}}>{t.points}</td>
                    <td style={{padding:"9px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"12px",color:D.textSecondary}}>{t.nrr==null?"—":Number(t.nrr).toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </Card>
  );
}

/**
 * The Awards tab when the figures it ranks could not be read — the request
 * failed, or the client gave up on it. Said plainly, with a way to ask again:
 * five empty lists would read as a season in which nobody scored a run.
 */
function AwardsReadFailed({ read, onRetry }) {
  useTheme();
  // A role that may not read the figures is not told they "could not be
  // loaded", and is not offered a second try that cannot change the answer.
  const refused = read.state === "forbidden" || read.state === "disabled";
  return (
    <Card data-testid="awards-error" role="alert">
      <div style={{padding:`${T.space.xl} ${T.space.lg}`,textAlign:"center",display:"flex",flexDirection:"column",alignItems:"center",gap:T.space.md}}>
        {!refused&&<div style={{...T.role.title.md,color:T.content.primary}}>The figures could not be loaded.</div>}
        <div data-testid="awards-read-sentence" style={{...T.role.body,color:T.content.secondary,maxWidth:"44ch"}}>{read.sentence}</div>
        {!refused&&(
          <div style={{...T.role.body,color:T.content.secondary,maxWidth:"44ch"}}>
            Nothing is ranked until they are. This is not a season in which nobody scored a run or took a wicket.
          </div>
        )}
        {!refused&&(
          <button type="button" onClick={onRetry} data-testid="awards-retry" className="pressBtn" style={{
            ...T.role.control,minHeight:`${T.floor.target}px`,minWidth:`${T.floor.target}px`,padding:`0 ${T.space.xl}`,
            borderRadius:T.radius.pill,border:`1px solid ${T.line.normal}`,background:T.surface.interactive,
            color:T.content.primary,cursor:"pointer",
          }}>Retry</button>
        )}
      </div>
    </Card>
  );
}

/**
 * One ranked list on the Awards tab — a title, up to ten rows, each with a
 * primary figure (what the list is ranked on) and a secondary one beside it.
 * `rows` arrives already ranked and already floor-checked, by
 * apps/web/src/lib/seasonAwards.js: this component only draws it, the same
 * division of labour the Match Centre (views/matchcentre/) keeps between the fold and the screen.
 */
function RankedList({ testId, icon, title, color, rows, primary, primaryLabel, secondary, secondaryLabel, empty, method }) {
  return (
    <Card data-testid={testId} data-ranking="players">
      <div style={{padding:"12px 14px",borderBottom:`1px solid ${D.border}`}}>
        <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary}}>{icon&&<Icon name={icon}/>} {title}</div>
        {method&&<div data-testid={`${testId}-method`} style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>{method}</div>}
      </div>
      {rows.length===0
        ? <div style={{padding:"20px 14px",textAlign:"center",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{empty ?? "Nobody on record for this scope yet."}</div>
        : rows.map((p,i)=>(
          <div key={p.id} data-testid={`${testId}-row`} data-player={p.id} style={{padding:"10px 14px",borderBottom:`1px solid ${D.border}`,display:"flex",alignItems:"center",gap:"10px"}}>
            <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,width:"16px"}}>{i+1}</span>
            <Avatar name={p.name} size={28} color={color}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:500,color:D.textPrimary,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{p.name}</div>
              <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{p.team}</div>
            </div>
            <div style={{textAlign:"right"}}>
              <div style={{fontFamily:D.mono,fontSize:"14px",fontWeight:700,color}}>{primary(p)}</div>
              {primaryLabel&&<div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{primaryLabel}</div>}
            </div>
            {secondary&&(
              <div style={{textAlign:"right"}}>
                <div style={{fontFamily:D.mono,fontSize:"13px",color:D.textSecondary}}>{secondary(p) ?? "—"}</div>
                {secondaryLabel&&<div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{secondaryLabel}</div>}
              </div>
            )}
          </div>
        ))}
    </Card>
  );
}

export { LeagueView };
