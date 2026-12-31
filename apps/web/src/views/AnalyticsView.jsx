
import { roleColor, roleWord } from "../lib/playingRole.js";
import { useState } from "react";
import { D, T, textOn, themed } from "../design/tokens.js";
import { fitnessColor, humanDay } from "../lib/format.js";
import { Avatar, Badge, Card, EmptyState, ReadState } from "../ui/primitives.jsx";
import { readState } from "../lib/readState.js";
import { SourceLine } from "../ui/sourceLine.jsx";
import { PageBand } from "../ui/pageBand.jsx";
import { teamLabel } from "@scrbrd/policy/teams";
import { Bar, BarRows, ChartFrame, EmptyFrame, useLit } from "../ui/charts/kit.jsx";
import { SeasonBars } from "./seasonbars.jsx";
import { AnalyticsSeasonTrend } from "./seasontrend.jsx";
import { DemoWorm } from "./demoworm.jsx";
import { SideSeason } from "./sideseason.jsx";
import { SRC_BALLS, SRC_FIXTURES, SRC_RECORD, WINDOW_ALL, ballsFacedBasis, isoDay } from "../lib/sourceWords.js";
import { signedIn } from "../lib/api.js";
import { usePlayersWithCareerState, useLive } from "../lib/live.js";
import { Metric, MetricGroup, dash } from "../ui/data.jsx";
import { heldTeams } from "../lib/held.js";
import { pickTeam, teamsOf } from "../lib/teamContext.js";
import { Compare } from "./compare.jsx";
import { heldOutLine, rankable, rowRate } from "../lib/compare.js";
import { sidesLine, sidesOf, otherSideOf } from "../lib/matchCentre.js";

/** The floor's line under a ranking (Q12), when it left anybody out. */
const HeldOut = ({ rows, kind, testid }) => {
  const line = heldOutLine(rows, kind);
  return line ? <div data-testid={testid} style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginTop: "6px" }}>{line}</div> : null;
};

/**
 * One of the four career charts: at most seven of the side, in the order they
 * are handed, the first lit until another is tapped. The big figure is the lit
 * one's. While the figures are on their way, or did not come (`waiting`), it
 * does not claim there are none: the line above says which.
 * @param {{ title: string, say: string, none: string, kind: "bat" | "bowl", max?: number, waiting: boolean, testid: string,
 *   data: { key: string, label: string, v: number }[], children?: import("react").ReactNode }} props
 */
function CareerChart({ title, say, none, kind, max, waiting, testid, data, source = null, children = null }) {
  const items = data.slice(0, 7).map((d) => ({ ...d, text: d.v }));
  const [lit, light] = useLit(items);
  return (
    <ChartFrame title={title} data-testid={testid} figure={lit?.v} unit={lit?.label} say={lit ? say : null} source={source}>
      {lit ? <BarRows aria-label={title} items={items} max={max ?? Math.max(...items.map((d) => d.v), 1)} kind={kind} lit={lit.key} onLight={light}/>
        : <EmptyFrame testid={`${testid}-none`}>{waiting ? "The figures are not here yet." : none}</EmptyFrame>}
      {children}
    </ChartFrame>
  );
}
const careerRows = (players, k) => players.map((p) => ({ key: p.id, label: p.name, v: p[k] }));

// ══════════════════════════════════════════════════════
//  ANALYTICS VIEW  — upgraded
// ══════════════════════════════════════════════════════
function AnalyticsView({ role }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const [nonce, setNonce] = useState(0);
  const CAREER = usePlayersWithCareerState(role, nonce);
  const PLAYERS = CAREER.rows;
  // The figures are a second read beside the roster, and on a played season it
  // takes seconds (PERF.md). Until it answers, or if it fails, the bars and the
  // table say so in words, rather than drawing a squad of blanks.
  const figuresRead = CAREER.read.state === "ok" ? null : CAREER.read;
  // The sides to choose between are the ones the rows contain, not a fixed three
  // (1XI, U15A, U13A), and the one on show is the person's own, else the first
  // of those. A U16B coach was offered three sides that were not his (GA-I07).
  const teams = teamsOf(PLAYERS);
  const [chosenTeam, setChosenTeam] = useState(null);
  const teamFilter = pickTeam({ teams, held: heldTeams(), chosen: chosenTeam });
  const [subView,    setSubView]    = useState("performance");
  // The side's completed matches this season, as the panel below read them.
  const [scored, setScored] = useState(/** @type {{ team: string, n: number } | null} */ (null));
  const players = PLAYERS.filter(p=>p.team===teamFilter);
  // No match played and no figure from anywhere (a scorebook import counts): one sentence, not a page of empty charts.
  const games = useLive("matches", role, nonce);
  const nothingToCount = signedIn() && ["ok","empty"].includes(readState(games,{what:"the matches"}).state)
    && !games.rows.some(m=>m.status==="complete"||m.status==="live")
    && ["ok","empty"].includes(CAREER.read.state) && !PLAYERS.some(p=>p.avg>0||p.sr>0||p.wkts>0||p.econ>0||p.runs>0);
  if (nothingToCount) return (
    <div className="os-page">
      <PageBand picture="analytics" title="Stats"/>
      <Card data-testid="analytics-empty">
        <EmptyState title="No finished matches to count." sub="The figures start after the first match is scored."/>
      </Card>
    </div>
  );
  const careerSource = (testid) => (
    <SourceLine testid={testid} demo={!signedIn()} demoWhy="sample players"
      source={SRC_RECORD} scope={`${teamFilter ?? "No side in view"}, one bar per player`} window={WINDOW_ALL}
      denominator={ballsFacedBasis(players)}/>
  );

  return (
    <div className="os-page">
      <PageBand picture="analytics" title="Stats"
        line={scored?.team===teamFilter&&scored.n>0 ? `${scored.n} ${scored.n===1?"match":"matches"} this season` : teamFilter ? teamLabel(teamFilter) : null}/>
      <div style={{display:"flex",gap:"6px",marginBottom:"16px",flexWrap:"wrap"}}>
        <div role="group" aria-label="Team" data-testid="analytics-teams" style={{display:"flex",gap:"6px",flexWrap:"wrap"}}>
          {teams.map(t=>(
            <button key={t} onClick={()=>setChosenTeam(t)} className="pressBtn" aria-pressed={teamFilter===t} data-testid={`analytics-team-${t}`} style={{
              minHeight:"44px",padding:"6px 16px",borderRadius:D.pill,border:`1px solid ${teamFilter===t?D.chosenEdge:D.border}`,
              background:teamFilter===t?D.chosen:"transparent",cursor:"pointer",
              fontFamily:D.head,fontSize:"12px",fontWeight:700,color:teamFilter===t?D.textPrimary:D.textMuted,
            }}>{t}</button>
          ))}
        </div>
        <div role="group" aria-label="View" style={{display:"flex",gap:"6px",marginLeft:"auto",flexWrap:"wrap"}}>
          {["performance","phases","h2h","matchups","compare","table"].map(v=>(
            <button key={v} onClick={()=>setSubView(v)} className="pressBtn" aria-pressed={subView===v} data-testid={`analytics-view-${v}`} style={{
              minHeight:"44px",padding:"6px 14px",borderRadius:D.pill,cursor:"pointer",
              border:`1px solid ${subView===v?D.chosenEdge:D.border}`,
              background:subView===v?D.chosen:"transparent",
              fontFamily:D.body,fontSize:"12px",fontWeight:subView===v?600:400,
              color:subView===v?D.textPrimary:D.textMuted,textTransform:"capitalize",
            }}>{v==="h2h"?"Head-to-Head":v==="matchups"?"Match-ups":v.charAt(0).toUpperCase()+v.slice(1)}</button>
          ))}
        </div>
      </div>

      {subView==="performance"&&(
        <>
          {/* GA-I23: the season bars are the career_by_season read, per player per
              school season. The team's match-by-match worm needs a read of its own
              (the second slice), so it is a labelled demonstration drawn only when
              nobody is signed in; a signed-in reader never sees invented figures. */}
          <SeasonBars key={teamFilter??"none"} role={role} team={teamFilter} demoPlayers={PLAYERS}/>
          {/* GA-I23 slice 2 (B2): one boy's season, innings by innings, over
              innings_by_season, gated per boy on the server (B1). Signed in
              only: a named child's innings are never a demonstration. */}
          {signedIn()&&<AnalyticsSeasonTrend key={`trend-${teamFilter??"none"}`} role={role} players={players.map(p=>({id:p.id,name:p.name}))} read={CAREER.players}/>}
          {!signedIn()&&<DemoWorm/>}
          {signedIn()&&<SideSeason role={role} team={teamFilter} players={players} onCount={setScored}/>}
          {/* The four bar charts below are the career read (every season on record), each saying so inside. */}
          {figuresRead&&<div style={{marginBottom:"12px"}}><ReadState testId="analytics-figures-read-state" read={figuresRead} onRetry={() => setNonce((n) => n + 1)} compact icon="bat"/></div>}
          <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"14px",marginBottom:"14px",alignItems:"start"}}>
            <CareerChart title="Batting averages" say="Runs for each time out, the highest first." kind="bat" testid="analytics-chart-avg" source={careerSource("source-line-performance")} waiting={!!figuresRead}
              none="No averages yet. They fill in from scored innings."
              data={careerRows(players.filter(p=>p.avg>0&&rankable(p,"avg")).sort((a,b)=>b.avg-a.avg),"avg")}>
              <HeldOut rows={players.filter(p=>p.avg>0)} kind="avg" testid="analytics-held-avg"/>
            </CareerChart>
            <CareerChart title="Strike rates" say="Runs for every 100 balls, the highest first." kind="bat" testid="analytics-chart-sr" source={careerSource("source-line-performance-sr")} waiting={!!figuresRead} max={200}
              none="No strike rates yet. They fill in from scored innings."
              data={careerRows(players.filter(p=>p.sr>0&&rankable(p,"sr")).sort((a,b)=>b.sr-a.sr),"sr")}>
              <HeldOut rows={players.filter(p=>p.sr>0)} kind="sr" testid="analytics-held-sr"/>
            </CareerChart>
            <CareerChart title="Wickets taken" say="The most first." kind="bowl" testid="analytics-chart-wkts" source={careerSource("source-line-performance-wkts")} waiting={!!figuresRead}
              none="No wickets yet. They fill in from scored overs."
              data={careerRows(players.filter(p=>p.wkts>0).sort((a,b)=>b.wkts-a.wkts),"wkts")}/>
            <CareerChart title="Bowling economy" say="Runs given up each over. Fewer is better, so the lowest is first." kind="bowl" testid="analytics-chart-econ" source={careerSource("source-line-performance-econ")} waiting={!!figuresRead} max={12}
              none="No economy figures yet. They fill in from scored overs."
              data={careerRows(players.filter(p=>p.econ>0&&rankable(p,"econ")).sort((a,b)=>a.econ-b.econ),"econ")}>
              <HeldOut rows={players.filter(p=>p.econ>0)} kind="econ" testid="analytics-held-econ"/>
            </CareerChart>
          </div>
        </>
      )}

      {subView==="phases"&&<Phases role={role}/>}

      {subView==="h2h"&&<HeadToHead role={role} teamFilter={teamFilter}/>}

      {/* Keyed by the side: a batter picked for one side is not carried to another. */}
      {subView==="matchups"&&<Matchups key={teamFilter??"none"} role={role}/>}

      {/* GA-I24-I25 S1: two players side by side, under analytics.read (D13).
          Its own picker, over the players this reader holds Compare for. */}
      {subView==="compare"&&<Compare role={role}/>}

      {subView==="table"&&(
        <Card>
          <div style={{padding:"14px 16px",borderBottom:`1px solid ${D.border}`}}>
            <span style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary}}>Full Squad Stats — {teamFilter ?? "no side in view"}</span>
            <div style={{marginTop:"6px"}}>
              <SourceLine testid="source-line-table" demo={!signedIn()} demoWhy="sample players"
                source={SRC_RECORD} scope={`${teamFilter ?? "No side in view"}, one row per player`} window={WINDOW_ALL}
                denominator={ballsFacedBasis(players)}/>
            </div>
            {figuresRead&&<ReadState testId="analytics-table-read-state" read={figuresRead} onRetry={() => setNonce((n) => n + 1)} compact icon="bat"/>}
          </div>
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse"}}>
              <thead>
                <tr style={{background:D.surf2}}>
                  {["Player","Role","Hand","Avg","SR","Wkts","Econ","Form","Status"].map(h=>(
                    <th key={h} style={{padding:"9px 12px",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",textAlign:h==="Player"?"left":"center",whiteSpace:"nowrap"}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {players.map((p,i)=>{
                  const rCol = roleColor(p.role);
                  return (
                    <tr key={p.id} style={{borderTop:`1px solid ${D.border}`,background:i%2===0?"transparent":D.surf2+"44"}}>
                      <td style={{padding:"10px 12px"}}>
                        <div style={{display:"flex",alignItems:"center",gap:"8px"}}>
                          <Avatar name={p.name} size={26} color={rCol}/>
                          <div>
                            <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:500,color:D.textPrimary}}>{p.name}</div>
                            {p.cap&&<span style={{fontFamily:D.mono,fontSize:"12px",color:D.amber}}>({p.cap})</span>}
                          </div>
                        </div>
                      </td>
                      <td style={{padding:"10px 12px",textAlign:"center"}}><Badge color={rCol}>{roleWord(p.role)??"—"}</Badge></td>
                      <td style={{padding:"10px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"12px",color:p.batHand==="L"?D.amber:D.sky}}>{p.batHand?`${p.batHand}HB`:"—"}</td>
                      <td style={{padding:"10px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"12px",fontWeight:500,color:rowRate(p,"avg").held?D.textMuted:D.textPrimary}}>{rowRate(p,"avg").text}</td>
                      <td style={{padding:"10px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"12px",color:rowRate(p,"sr").held?D.textMuted:D.textPrimary}}>{rowRate(p,"sr").text}</td>
                      <td style={{padding:"10px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"12px",color:p.wkts?D.textPrimary:D.textMuted}}>{p.wkts||"—"}</td>
                      <td style={{padding:"10px 12px",textAlign:"center",fontFamily:D.mono,fontSize:"12px",color:rowRate(p,"econ").held||!p.econ?D.textMuted:D.textPrimary}}>{p.econ?rowRate(p,"econ").text:"—"}</td>
                      <td style={{padding:"10px 12px"}}>
                        {/* A boy with no career row (he has not batted in a
                            recorded match) has no form guide at all:
                            usePlayersWithCareer merges a career row only where
                            there is one. An empty guide, said as a dash. */}
                        {!(p.form?.length)&&<span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>—</span>}
                        <div style={{display:"flex",gap:"2px"}}>
                          {(p.form ?? []).slice(-5).map((v,j)=>(
                            <div key={j} style={{width:"13px",height:"13px",borderRadius:"2px",background:T.chart.track,display:"flex",alignItems:"center",justifyContent:"center"}}>
                              <span style={{fontFamily:D.mono,fontSize:"12px",color:T.content.primary,fontWeight:700}}>{v===0?"W":v}</span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td style={{padding:"10px 12px",textAlign:"center"}}>{/* NULL unless this reader holds the status tier over him (SCRBRD-117, db/58) */}{p.fitness&&<Badge color={fitnessColor(p.fitness)}>{p.fitness}</Badge>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════
//  HEAD-TO-HEAD — derived from the fixtures, never a stored tally
//
//  beta-2 kept winsA/winsB/draws on the rivalry row, and this screen showed a
//  hand-written table of six KZN schools with invented results. Both are gone
//  for the same reason: a scorecard corrected in March leaves a stored tally
//  wrong for ever with nothing able to say which number was right, and an
//  invented one was never right to begin with.
//
//  TWO THINGS THIS DRAWS THAT A RECORD USUALLY HIDES.
//
//  `undecided` — a fixture whose toss was never recorded has known scores and
//  no attributable winner. The server counts those rather than dropping them
//  or handing them to whoever looks likelier, and so the win rate here is over
//  the DECIDED games, with the undecided ones named beside it. A rivalry
//  reading "won 6" when two more were played that nobody can judge is a lie of
//  omission.
//
//  The scope — this is counted over the fixtures THIS READER may see, so two
//  people at one school can legitimately get different totals for the same
//  rivalry. A record "corrected" over matches the reader cannot see would
//  disclose that those matches exist.
// ══════════════════════════════════════════════════════
// The latest game any rivalry in view was played: the read has no start date
// for the first of them, so the window says how far it runs, not where it began.
const h2hWindow = (rows) => {
  const last = rows.map((r) => r.lastPlayed).filter(Boolean).sort().pop();
  return isoDay(last) ? `${WINDOW_ALL}, up to ${isoDay(last)}` : WINDOW_ALL;
};
const day = (t) => (t ? new Date(t).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" }) : "—");

function HeadToHead({ role, teamFilter }) {
  const [nonce, setNonce] = useState(0);
  const { rows, live, loading, error, disabled } = useLive("derby_record", role, nonce, { teamCode: teamFilter });
  if (loading) return <EmptyState loading what="the head-to-head record"/>;
  if (disabled) return <EmptyState icon="ban" message="Analytics is switched off for this school."/>;
  if (error) return <EmptyState error={error} what="the head-to-head record" onRetry={() => setNonce((n) => n + 1)}/>;
  if (!rows.length) return <EmptyState icon="bat" title={`No finished matches for ${teamFilter ? teamLabel(teamFilter) : "your sides"} yet.`} sub="Head-to-head starts after the first one is scored."/>;

  return (
    <div style={{display:"flex",flexDirection:"column",gap:"12px"}} data-testid="h2h">
      <Card sx={{padding:"14px 16px",background:`linear-gradient(135deg,${D.indigo}08,${D.surf1})`,border:`1px solid ${D.indigo}22`}}>
        <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.indigoText,marginBottom:"4px"}}>Head-to-head record ({teamFilter ?? "all your sides"})</div>
        <SourceLine testid="source-line-h2h" demo={!live} demoWhy="no server connected"
          source={SRC_FIXTURES} scope={`${teamFilter ?? "All your sides"}, against ${rows.length} ${rows.length===1?"rival":"rivals"}`}
          window={h2hWindow(rows)}
          denominator={{ n: rows.reduce((s,r)=>s+r.played,0), unit: "completed fixture",
                         detail: `${rows.reduce((s,r)=>s+r.decided,0)} of them decided` }}>
          Derived from completed fixtures you may see, and from the toss that decided each one. Nothing here is stored.
        </SourceLine>
      </Card>
      {rows.map(r=>(
        <Card key={`${r.school}:${r.rivalKey}`} sx={{padding:"14px 16px"}} data-testid={`h2h-${r.rivalKey}`}>
          <div style={{display:"flex",alignItems:"center",gap:"14px",flexWrap:"wrap"}}>
            <div style={{flex:1,minWidth:"150px"}}>
              <div style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary,marginBottom:"3px"}}>
                {r.title || r.opponent}
                {r.title&&<span style={{fontFamily:D.body,fontSize:"12px",fontWeight:400,color:D.textMuted}}> · {r.opponent}</span>}
              </div>
              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
                Last played {day(r.lastPlayed)}{r.sinceYear?` · contested since ${r.sinceYear}`:""}
              </div>
            </div>
            <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
              {[["P",r.played],["W",r.won],["L",r.lost],["T",r.tied],["?",r.undecided]].map(([l,v])=>(
                <div key={l} style={{textAlign:"center",padding:"7px 10px",background:D.surf2,borderRadius:D.md,minWidth:"36px"}}>
                  <div style={{fontFamily:D.mono,fontSize:"14px",fontWeight:700,color:D.textPrimary}}>{v}</div>
                  <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{l}</div>
                </div>
              ))}
            </div>
            <div style={{minWidth:"120px"}}>
              {/* Over the DECIDED games, and the denominator is stated. A
                  percentage over `played` would silently count a fixture
                  nobody can judge as one we did not win. */}
              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"4px"}}>
                Win rate {r.decided?`of ${r.decided} decided`:""}
              </div>
              {r.winPct==null ? (
                <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Not decidable — no toss on record</div>
              ) : (
                <>
                  <Bar value={r.winPct} max={100}/>
                  <div style={{fontFamily:D.mono,fontSize:"12px",marginTop:"4px",color:D.textPrimary}}>{r.winPct}%</div>
                </>
              )}
            </div>
          </div>
          {r.undecided>0&&(
            <div style={{fontFamily:D.body,fontSize:"12px",color:D.amber,marginTop:"8px"}}>
              {r.undecided===r.played
                ? `No toss is recorded for ${r.played===1?"this fixture":"any of these"}, so the scores are known and the winner is not.`
                : `${r.undecided} of these ${r.played} had no toss recorded, so the scores are known and the winner is not.`}
            </div>
          )}
          {r.recent.length>0&&(
            <div style={{display:"flex",gap:"5px",marginTop:"10px",flexWrap:"wrap"}}>
              {r.recent.map((g,i)=>(
                <span key={i} title={`${day(g.startsAt)} · ${g.team} · ${dash(g.firstRuns)} v ${dash(g.secondRuns)}`}
                  style={{padding:"2px 8px",borderRadius:D.sm,fontFamily:D.mono,fontSize:"12px",
                          background:T.chart.track,color:T.content.primary}}>
                  {g.firstRuns==null&&g.secondRuns==null
                    ? `${g.result==="undecided"?"?":g.result[0].toUpperCase()} no score`
                    : `${g.result==="undecided"?"?":g.result[0].toUpperCase()} ${dash(g.firstRuns)}–${dash(g.secondRuns)}`}
                </span>
              ))}
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

// ══════════════════════════════════════════════════════
//  MATCH-UPS — the one question a coach asks out loud before a fixture
//
//  How has this boy gone against this bowler. Derived from ball_event's
//  striker_id and bowler_id, which were added so attribution would be
//  available to readers that are not the scoring device.
//
//  THE COVERAGE IS NOT OPTIONAL. Most bowlers a school's batter faces are not
//  SCRBRD players: a fixture against a school that is not a tenant has no away
//  roster, so the scorer types a name and the delivery carries no bowler_id.
//  Those balls are real and they are invisible to this table. Showing "12
//  balls faced" without saying 300 others were ignored is stating something
//  false with a number on it, so the coverage is read beside the pairs and
//  drawn above them.
// ══════════════════════════════════════════════════════
function Matchups({ role }) {
  const [batter, setBatter] = useState("");
  const [nonce, setNonce] = useState(0);
  const pairs = useLive("matchups", role, nonce, batter ? { batterId: batter } : null);
  const cover = useLive("matchup_coverage", role, nonce, batter ? { batterId: batter } : null);
  const cov = cover.rows[0] ?? null;
  const batters = [...new Map(pairs.rows.map(p=>[p.batterId,p.batterName])).entries()];
  const batterName = batter ? (batters.find(([id])=>id===batter)?.[1] ?? null) : null;

  if (pairs.loading) return <EmptyState loading what="the matchups"/>;
  if (pairs.disabled) return <EmptyState icon="ban" message="Analytics is switched off for this school."/>;
  if (pairs.error) return <EmptyState error={pairs.error} what="the matchups" onRetry={() => setNonce((n) => n + 1)}/>;

  return (
    <div style={{display:"flex",flexDirection:"column",gap:"12px"}} data-testid="matchups">
      {cov&&(
        <Card sx={{padding:"14px 16px"}}>
          <MetricGroup min={150}>
            <Metric size="sm" label="Deliveries attributed" value={dash(cov.attributable)}
                    sub={cov.pct==null?"nothing logged yet":`${cov.pct}% of ${cov.deliveries} in the log`}/>
            <Metric size="sm" label="Not attributable" value={dash(cov.unattributable)}
                    sub="no bowler id — an opponent who is not on SCRBRD"
                    tone={cov.unattributable?D.amber:undefined}/>
            <Metric size="sm" label="Pairs" value={pairs.rows.length} sub="batter against bowler"/>
          </MetricGroup>
          <div style={{marginTop:"12px"}}>
            <SourceLine testid="source-line-matchups" demo={!signedIn()} demoWhy="sample rows"
              source={SRC_BALLS} scope={batterName ? `One batter: ${batterName}` : "Every batter you may see"} window={WINDOW_ALL}
              denominator={{ n: cov.attributable, unit: "attributed ball", detail: `of ${cov.deliveries} deliveries in the log` }}>
              {/* One template literal rather than prose around three
                  interpolations: check-imports reads the words between two
                  expressions as identifiers, and a sentence is not a reference. */}
              {cov.unattributable>0 ? `The table below speaks for ${cov.attributable} of ${cov.deliveries} deliveries. The other ${cov.unattributable} were bowled by somebody with no record here, a school that does not keep its roster on this platform, and no match-up is derivable from them. They are not missing data; they are deliveries nobody named.` : null}
            </SourceLine>
          </div>
        </Card>
      )}

      {batters.length>1&&(
        <div style={{display:"flex",gap:"5px",flexWrap:"wrap"}} role="group" aria-label="Whose match-ups">
          <button type="button" onClick={()=>setBatter("")} aria-pressed={batter===""} className="pressBtn"
            style={{padding:"4px 12px",borderRadius:D.pill,cursor:"pointer",border:`1px solid ${batter===""?D.chosenEdge:D.border}`,
                    background:batter===""?D.chosen:"transparent",fontFamily:D.mono,fontSize:"12px",color:batter===""?D.textPrimary:D.textMuted}}>Everyone</button>
          {batters.map(([id,name])=>(
            <button key={id} type="button" onClick={()=>setBatter(id)} aria-pressed={batter===id} className="pressBtn"
              data-testid={`matchup-batter-${id}`}
              style={{padding:"4px 12px",borderRadius:D.pill,cursor:"pointer",border:`1px solid ${batter===id?D.chosenEdge:D.border}`,
                      background:batter===id?D.chosen:"transparent",fontFamily:D.mono,fontSize:"12px",color:batter===id?D.textPrimary:D.textMuted}}>{name}</button>
          ))}
        </div>
      )}

      {pairs.rows.length===0 ? (
        <EmptyState icon="target" message="No attributed pairs yet — a match-up needs both a striker and a bowler on record for the same delivery."/>
      ) : (
        <Card>
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse"}}>
              <thead>
                <tr style={{background:D.surf2}}>
                  {["Batter","Bowler","Style","Balls","Runs","SR","Dots","4s","6s","Out"].map(h=>(
                    <th key={h} style={{padding:"9px 12px",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,
                                        letterSpacing:"0.08em",textTransform:"uppercase",
                                        textAlign:h==="Batter"||h==="Bowler"||h==="Style"?"left":"right",whiteSpace:"nowrap"}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pairs.rows.map(p=>(
                  <tr key={`${p.batterId}:${p.bowlerId}`} style={{borderTop:`1px solid ${D.border}`}}
                      data-testid={`matchup-${p.batterId}-${p.bowlerId}`}>
                    <td style={{padding:"9px 12px",fontFamily:D.body,fontSize:"12px",color:D.textPrimary}}>{p.batterName}</td>
                    <td style={{padding:"9px 12px",fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{p.bowlerName}</td>
                    <td style={{padding:"9px 12px",fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{p.bowlingStyle??"—"}</td>
                    <td style={{padding:"9px 12px",textAlign:"right",fontFamily:D.mono,fontSize:"12px",color:D.textSecondary}}>{p.balls}</td>
                    <td style={{padding:"9px 12px",textAlign:"right",fontFamily:D.mono,fontSize:"12px",color:D.textPrimary}}>{p.runs}</td>
                    {/* A strike rate off a handful of balls is noise, so it is
                        shown with the ball count beside it and never alone.
                        The thirty-ball floor the dossier applies belongs to the
                        server for a figure about ANOTHER school's child; here
                        the reader is looking at their own side and the sample
                        is on the row. */}
                    <td style={{padding:"9px 12px",textAlign:"right",fontFamily:D.mono,fontSize:"12px",
                                color:p.balls<12?D.textMuted:p.strikeRate>=130?D.emerald:p.strikeRate>=100?D.sky:D.amber}}>
                      {p.strikeRate==null?"—":p.strikeRate.toFixed(1)}
                      {p.balls<12&&<span style={{fontSize:"12px",color:D.textMuted}}> thin</span>}
                    </td>
                    <td style={{padding:"9px 12px",textAlign:"right",fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{p.dots}</td>
                    <td style={{padding:"9px 12px",textAlign:"right",fontFamily:D.mono,fontSize:"12px",color:D.indigoText}}>{p.fours}</td>
                    <td style={{padding:"9px 12px",textAlign:"right",fontFamily:D.mono,fontSize:"12px",color:D.amber}}>{p.sixes}</td>
                    <td style={{padding:"9px 12px",textAlign:"right",fontFamily:D.mono,fontSize:"12px",color:p.dismissals?D.roseText:D.textMuted}}>{p.dismissals}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════
//  PHASES — an innings in three parts, folded not stored
//
//  A coach who only sees "142 for 6" cannot tell whether the side lost the
//  powerplay or threw away the death, and those are different problems with
//  different answers in the nets.
//
//  This tab used to be three hard-coded rows with a runsFor/runsAgainst pair
//  invented across a whole season. The real read is PER FIXTURE, and the
//  comparison it offers is better than the one that was invented: a second
//  innings carries `par` — what the other side made in the same phase — and
//  `vsPar`, the gap. That is the "for and against" the fabricated table was
//  reaching for, derived per match from the actual log rather than asserted
//  over a season nobody counted.
//
//  FOUR NULLS THIS MUST DRAW RATHER THAN ZERO:
//
//    runRate null      no balls bowled in the phase. Not a run rate of zero.
//    controlPct null   no contact was recorded on any delivery. A QUICK
//                      capture profile records none, and a control figure over
//                      every ball would report a batter as out of touch when
//                      nobody was watching that closely.
//    par / vsPar null  a FIRST innings, which by definition has nothing yet to
//                      be level with. The order is not symmetric: the chase is
//                      measured against the total, never the other way round.
//    played false      the innings was too short for the phase to exist. A
//                      twelve-over innings has no death overs, and drawing an
//                      empty card labelled "0 runs" would invent one.
//
//  And a match with no deliveries comes back with NO innings rather than an
//  innings of zeros, which is the difference between "not scored yet" and
//  "nobody scored".
// ══════════════════════════════════════════════════════
const PHASE_TONE = themed(() => ({ powerplay: D.cyan, middle: D.violet, death: D.orange }));

/**
 * A percentage, or an em dash where the fold withheld one.
 *
 * A STRING, not a component, and that is not a style preference: Metric
 * renders its `value` through dash(), which stringifies — so a node handed to
 * it arrives on screen as "[object Object]". It was, until the walk's own
 * falsification exposed it. The reason a figure is missing belongs in the
 * metric's `sub`, which does take a node, and never in a zero.
 */
/** Balls in the phases an innings was long enough to have, over both innings. */
const phaseBalls = (rows) => rows.reduce((t, inn) => t + Object.values(inn.phases ?? {}).reduce((u, ph) => u + (ph?.played ? Number(ph.balls) || 0 : 0), 0), 0);
const pctText = (v) => (v == null ? "—" : `${v}%`);

function Phases({ role }) {
  const { rows: MATCHES } = useLive("matches", role);
  // Only a fixture that has been played has a log to fold. A scheduled one
  // would come back with no innings, which is honest but is not a useful
  // default to land on.
  const played = MATCHES.filter((m) => m.status === "complete" || m.status === "live");
  const [matchId, setMatchId] = useState("");
  const [nonce, setNonce] = useState(0);
  const chosen = matchId || played[0]?.id || "";
  // The read is one fixture's (req(q, "matchId")): until the fixtures have
  // come back there is none to name, and asking anyway was a 400 on every
  // visit. Signed in with none chosen, nothing is asked.
  const { rows, loading, error, disabled } = useLive(signedIn() && !chosen ? "" : "phases", role, nonce, chosen ? { matchId: chosen } : null);
  const match = played.find((m) => m.id === chosen);

  if (!played.length) {
    return <EmptyState icon="bat" message="No played fixture you may see — a phase breakdown is folded from a ball log, so there is nothing to fold yet."/>;
  }

  return (
    <div style={{display:"flex",flexDirection:"column",gap:"12px"}} data-testid="phases">
      <div style={{display:"flex",gap:"5px",flexWrap:"wrap",alignItems:"center"}}>
        <span style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:".08em",
                      textTransform:"uppercase",color:D.textMuted,marginRight:"4px"}}>Fixture</span>
        {played.slice(0, 8).map((m) => (
          <button key={m.id} type="button" onClick={()=>setMatchId(m.id)} aria-pressed={chosen===m.id}
            className="pressBtn" data-testid={`phases-match-${m.id}`}
            style={{padding:"4px 12px",borderRadius:D.pill,cursor:"pointer",
                    border:`1px solid ${chosen===m.id?D.chosenEdge:D.border}`,background:chosen===m.id?D.chosen:"transparent",
                    fontFamily:D.mono,fontSize:"12px",color:chosen===m.id?D.textPrimary:D.textMuted}}>
            {otherSideOf(m) ?? sidesOf(m).away.full} · {humanDay(m.date)}
          </button>
        ))}
      </div>

      {!loading&&!error&&!disabled&&(
        <SourceLine testid="source-line-phases" demo={!signedIn()} demoWhy="sample fixtures"
          source={SRC_BALLS} scope={match ? `${sidesLine(match)}, both innings` : "One fixture"}
          window={isoDay(match?.startsAt)}
          denominator={{ n: phaseBalls(rows), unit: "ball" }}>
          Folded from the ball log through the same reducer the scorer&rsquo;s device runs, over the deliveries you may
          see, so two people can legitimately get different figures for the same match, and that is the model working
          rather than a fault. Nothing here is stored.
        </SourceLine>
      )}

      {loading&&<EmptyState loading what="the phases"/>}
      {disabled&&<EmptyState icon="ban" message="Analytics is switched off for this school."/>}
      {error&&<EmptyState error={error} what="the phases" onRetry={()=>setNonce(n=>n+1)}/>}

      {!loading&&!error&&!disabled&&rows.length===0&&(
        <EmptyState icon="scorebook" message={`${match ? (otherSideOf(match) ?? sidesOf(match).away.full) : "This fixture"} has no deliveries on record — it has not been scored, which is not the same as nobody scoring.`}/>
      )}

      {rows.map((inn) => (
        <div key={inn.innings} data-testid={`phases-innings-${inn.innings}`}>
          <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,margin:"4px 0 8px"}}>
            {inn.innings===1?"First innings":"Second innings"}
            {inn.innings===2&&<span style={{fontFamily:D.body,fontSize:"12px",fontWeight:400,color:D.textMuted}}>
              {" "}· measured against the first
            </span>}
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
            {["powerplay","middle","death"].map((k) => {
              const ph = inn.phases?.[k];
              if (!ph) return null;
              const tone = PHASE_TONE[k];
              // A phase the innings was too short to contain. Named, not drawn
              // as an empty card of zeros.
              if (!ph.played) {
                return (
                  <Card key={k} sx={{padding:"10px 16px"}} data-testid={`phase-${inn.innings}-${k}`}>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
                      {`${ph.label} — this innings was too short to have one.`}
                    </div>
                  </Card>
                );
              }
              return (
                <Card key={k} sx={{padding:"14px 16px"}} data-testid={`phase-${inn.innings}-${k}`}>
                  <div style={{display:"flex",alignItems:"baseline",gap:"10px",marginBottom:"12px",flexWrap:"wrap"}}>
                    <span style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:textOn(tone)}}>{ph.label}</span>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>overs {ph.overs}</span>
                    <span style={{flex:1}}/>
                    <span style={{fontFamily:D.mono,fontSize:"18px",fontWeight:700,color:D.textPrimary}}>
                      {ph.runs}<span style={{fontSize:"12px",color:D.textMuted}}>/{ph.wickets}</span>
                    </span>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>
                      {ph.runRate==null?"— no balls":`${ph.runRate} RPO`}
                    </span>
                  </div>
                  <MetricGroup min={104}>
                    <Metric size="sm" label="Balls" value={ph.balls}/>
                    <Metric size="sm" label="Dots" value={ph.dots}
                            sub={ph.dotPct==null?"no balls bowled":`${ph.dotPct}% of the phase`}/>
                    <Metric size="sm" label="Boundaries" value={ph.fours+ph.sixes}
                            sub={`${ph.fours} four${ph.fours===1?"":"s"}, ${ph.sixes} six${ph.sixes===1?"":"es"}`}/>
                    <Metric size="sm" label="Strike turned" value={pctText(ph.strikeRotationPct)}
                            sub={ph.strikeRotationPct==null?"no balls bowled":"singles and threes"}/>
                    {/* Control, over the deliveries where contact was actually
                        recorded — never over every ball. A null is an em dash
                        and the sub says nobody was watching that closely,
                        which is a different claim from "he middled nothing". */}
                    <Metric size="sm" label="Middled" value={pctText(ph.controlPct)}
                            data-testid={`control-${inn.innings}-${k}`}
                            sub={ph.assessed?`${ph.middled} of ${ph.assessed} assessed`:inn.contactHeld?"each boy's own, once it is over":"no contact recorded"}/>
                    <Metric size="sm" label="Beaten" value={pctText(ph.beatenPct)}
                            data-testid={`beaten-${inn.innings}-${k}`}
                            sub={ph.assessed?`${ph.beaten} of ${ph.assessed} assessed`:inn.contactHeld?"each boy's own, once it is over":"no contact recorded"}
                            tone={ph.beatenPct!=null&&ph.beatenPct>=30?D.amber:undefined}/>
                  </MetricGroup>
                  {/* The comparison the fabricated table was reaching for,
                      done per fixture. Absent in a first innings by design. */}
                  {ph.par!=null&&(
                    <div style={{marginTop:"10px",paddingTop:"10px",borderTop:`1px solid ${D.border}`,
                                 display:"flex",alignItems:"center",gap:"10px",flexWrap:"wrap"}}>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
                        {`They made ${ph.par} in this phase.`}
                      </span>
                      <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:700,
                                    color:ph.vsPar>0?D.emerald:ph.vsPar<0?D.roseText:D.textMuted}}>
                        {ph.vsPar>0?`+${ph.vsPar}`:String(ph.vsPar)}
                      </span>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </div>
      ))}

    </div>
  );
}

export { AnalyticsView };
