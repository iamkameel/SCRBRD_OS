import { useEffect, useMemo, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { fitnessColor, humanDay, humanDob, stat } from "../lib/format.js";
import { SR } from "../scorer/format.js";
import { rowRate } from "../lib/compare.js";
import { Avatar, Badge, Btn, Card, Input, Modal, ReadState, SectionHeader, Select } from "../ui/primitives.jsx";
import { OverallRadar } from "../ui/overallRadar.jsx";
import { SegmentedControl } from "../ui/data.jsx";
import { readLive, usePlayersWithCareerState, useSkills } from "../lib/live.js";
import { SQUAD_LOAD_ELSEWHERE, mayReadLoad, restrictedWords, sideLoadMarks, squadLoadView } from "../lib/loadChip.js";
import { cockpitGate } from "../lib/cockpit.js";
import { clockWords } from "../lib/corrections.js";
import { useOnline } from "../lib/useOnline.js";
import { LoadChip, LoadSentence } from "../ui/loadChip.jsx";
import { readStateFor } from "../lib/readState.js";
import { api, signedIn } from "../lib/api.js";
import { profile, schoolsWhere } from "../lib/session.js";
import { sideSchool } from "../lib/sideSeason.js";
import { holdsCapability } from "../rbac/index.js";
import { heldTeams, holdsAsHeld } from "../lib/held.js";
import { pickTeam, teamsOf } from "../lib/teamContext.js";
import { AvailabilityPanel, PlayerAvailability, useUpcoming } from "./availability.jsx";
import { EditProfile, mayEditProfile } from "./playeredit.jsx";
import { LeftTheSchool } from "./playerleave.jsx";
// SCRBRD-124 (db/70): lifts on the side's fixture.
import { LiftDayStaff, LiftsPanel } from "./lifts.jsx";
import { ColoursPanel } from "./colours.jsx";
import { resolveBirthDate, BIRTH_DATE_MESSAGE } from "@scrbrd/policy/date-of-birth";
import { ageAtCutoff, compareTeams, isEligible, parseTeam, teamLabel, teamsForLevel } from "@scrbrd/policy/teams";

// U13 through U16 is an upper bound only — "a gifted twelve-year-old plays
// U14, and that is normal" (packages/policy/src/teams.mjs). So a school-age
// band is read off the SAME cut-off isEligible() judges by, purely to tell a
// parent or coach what it will say, never to gate the form: nothing here
// blocks naming a boy to a side he is a year young for.
// An age the reader has (a date of birth on record and his to read): a card
// with none says nothing about it, rather than a bare "y".
const hasAge = (age) => age != null && age !== "" && Number.isFinite(Number(age));

function schoolBand(age) {
  if (age == null) return null;
  if (age <= 13) return "U13";
  if (age <= 14) return "U14";
  if (age <= 15) return "U15";
  if (age <= 16) return "U16";
  return "open";
}

/**
 * THE SIDE'S LOAD (redesign slice 19): the `workload` read, narrowed to the
 * side on show, asked only when one of the person's assignments lets a screen
 * ask for that side's load (lib/loadChip.js mayReadLoad: school- or
 * team-scoped, never a guardian's or a pupil's own, granting
 * player.workload.read). Anyone else makes no request and draws no chip; the
 * server answers per boy under the same capability either way.
 * @param {string | null} school  @param {string | null} team  @param {boolean} on
 * @returns {{rows: any[] | null, at: number | null, failed: boolean, retry: () => void}}
 */
function useSideLoad(school, team, on) {
  const [nonce, setNonce] = useState(0);
  const [got, setGot] = useState(/** @type {{key: string | null, rows: any[] | null, at: number | null, failed: boolean}} */ ({ key: null, rows: null, at: null, failed: false }));
  const key = on && school && team ? `${school}|${team}` : null;
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    readLive("workload", { teamCode: team }, { fresh: nonce > 0 }).then((rows) => {
      if (cancelled) return;
      // A failed read keeps the last answer for this side, with its time (offline: the last read).
      setGot((g) => (rows ? { key, rows: rows.filter((w) => w.school === school && w.team === team), at: Date.now(), failed: false }
        : g.key === key ? { ...g, failed: true } : { key, rows: null, at: null, failed: true }));
    });
    return () => { cancelled = true; };
  }, [key, school, team, nonce]);
  const mine = got.key === key && key != null;
  return { rows: mine ? got.rows : null, at: mine ? got.at : null, failed: mine && got.failed, retry: () => setNonce((n) => n + 1) };
}

/**
 * THE SIDE'S STATUS, for its load chips (slice 19, Kameel 9 Dec): the
 * `readiness` read of the side's next fixture, the one the Coach tab already
 * makes, asked only where the cockpit's own gate for that fixture grants the
 * side panel (team.read and availability.read on one assignment) and the side
 * is the fixture's home end (the read answers for the host's team). The
 * server fills the restricted column only for a reader with the status tier.
 * @param {string | null} matchId  @param {boolean} on
 * @returns {{rows: any[] | null, done: boolean}}  done: the read answered or failed
 */
function useSideReadiness(matchId, on) {
  const [got, setGot] = useState(/** @type {{id: string | null, rows: any[] | null}} */ ({ id: null, rows: null }));
  useEffect(() => {
    if (!on || !matchId) return undefined;
    let cancelled = false;
    readLive("readiness", { matchId }).then((rows) => { if (!cancelled) setGot({ id: matchId, rows }); });
    return () => { cancelled = true; };
  }, [matchId, on]);
  const mine = on && got.id === matchId;
  return { rows: mine ? got.rows : null, done: mine };
}

// ══════════════════════════════════════════════════════
//  SQUAD VIEW
// ══════════════════════════════════════════════════════
/** `onOpenTeam(school, code)`: the side's own page, by its address (EXPERIENCE_PASS Q11, review S4). */
function SquadView({ role, onOpenTeam = null }) {
  const [rosterNonce, setRosterNonce] = useState(0);
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const CAREER = usePlayersWithCareerState(role, rosterNonce);
  const PLAYERS = CAREER.rows;
  // The roster and the career figures are two reads. One that failed is said,
  // never drawn as a roster of players who have not played (GA-I08, partial).
  const rosterRead = CAREER.read;
  const retryRoster = () => setRosterNonce(n => n + 1);
  // A team-mate's fitness is his health (K3, db/55; CSA p52: not in general
  // view to other children). Drawn only for a role that reads the injury
  // status tier itself — staff who pick the side, not a pupil beside him.
  const seesFitness = holdsCapability(role, "medical.status.read");
  // The same nonce as the roster: Retry re-runs both reads with the same role.
  const skillsRead = useSkills(role, rosterNonce);
  const SKILLS_MATRIX = skillsRead.skills;
  // The side on show: one the person chose, else the one they actually hold or
  // the first their rows contain. It was "1XI" always, so a U15A coach opened
  // on an empty roster (GA-I07). Derived rather than set in an effect, so the
  // rows arriving late, or the chosen team leaving them, cannot strand it.
  const teams = teamsOf(PLAYERS);
  const [chosenTeam, setChosenTeam] = useState(null);
  const team = pickTeam({ teams, held: heldTeams(), chosen: chosenTeam });
  const [selectedId, setSelectedId] = useState(null);
  // The panel's player is looked up in the CURRENT side, so changing side, or a
  // move to another side, can never leave a boy of the old one on show.
  const selected = PLAYERS.find(p=>p.id===selectedId && p.team===team) ?? null;
  const setSelected = (p) => setSelectedId(p ? p.id : null);
  const chooseTeam = (t) => { setChosenTeam(t); setSelectedId(null); setAct(null); };
  // Which of the player panel's two actions is open: "edit" | "availability".
  const [act, setAct]             = useState(null);
  const [addModal, setAddModal]   = useState(false);
  const [np, setNp] = useState({ fullName:"", teamCode:"", playingRole:"batter",
    battingStyle:"R", bowlingArm:"", bowlingStyle:"", squadNo:"", born:"", idNumber:"" });
  const [npSaid, setNpSaid] = useState("");
  const addSchools = schoolsWhere("player.profile.manage");
  const players = PLAYERS.filter(p=>p.team===team);
  // Slice 19: each pace bowler's week as one load chip, for a reader whose
  // assignment covers this side and grants the load read; nobody else asks.
  const loadSchool = team ? sideSchool(PLAYERS, team, profile()?.assignments ?? []) : null;
  const loadOn = signedIn() && mayReadLoad(profile()?.assignments, loadSchool, team);
  const online = useOnline();
  // A restricted boy's status line in place of his chip, from the side's next
  // fixture's readiness, read under the cockpit's own gate for that fixture.
  const upcoming = useUpcoming(role, team);
  const nextFixture = loadOn ? upcoming.find((m)=>cockpitGate(profile()?.assignments, m)?.school===loadSchool) ?? null : null;
  const nextGate = nextFixture ? cockpitGate(profile()?.assignments, nextFixture) : null;
  // Chips are possible only at a home fixture whose readiness this reader's grant reaches: only then are
  // the readiness and the week's load asked for (review, 9 Dec: an away week asks for neither).
  const chipsPossible = loadOn && !!nextGate?.panels.side && nextGate.end==="home";
  const sideReady = useSideReadiness(nextFixture?.id ?? null, chipsPossible);
  const sideLoad = useSideLoad(loadSchool, team, chipsPossible);
  // Kameel, 9 Dec ("Hide the chips"): no chip until the readiness has answered; an away week, or a read
  // this reader's grant does not reach or that failed, draws none, and one quiet line instead.
  const loadView = loadOn ? squadLoadView({ nextEnd: nextGate?.end ?? null, mayAsk: !!nextGate?.panels.side, readiness: sideReady.rows, done: sideReady.done }) : "none";
  const marks = loadView==="chips" ? sideLoadMarks(sideLoad.rows, sideReady.rows, { status: nextGate?.panels.status===true }) : new Map();
  const markFor = (p) => (p.school===loadSchool ? marks.get(p.id) ?? null : null);
  const anyChip = players.some((p)=>markFor(p));
  // A new boy goes to the side on show unless the form says otherwise.
  const npTeam = np.teamCode || team || "1XI";
  // The same capability the insert policy on `player` actually checks —
  // player.profile.manage, held by directorofsport, schooladmin and
  // sportsadmin. The role-name list this replaced was wrong in both
  // directions at once: it granted the button to "coach", who holds no such
  // capability and would have every click refused by the database, and
  // withheld it from directorofsport and sportsadmin, who hold it and could
  // not reach it.
  const canEdit = holdsCapability(role, "player.profile.manage");

  // playing_role's real vocabulary — 'batter'/'bowler'/'allrounder'/'keeper',
  // the same CHECK constraint enforces on the table. This compared against
  // 'BAT'/'BOWL'/'ALL' instead, which no live row has ever held, so every
  // badge and avatar on this screen has always rendered amber — the
  // fall-through case — regardless of what a player actually plays as.
  const roleColor = r => r==="batter"?D.sky:r==="bowler"?D.violet:r==="allrounder"?D.emerald:D.amber;

  // ── Add Player: age, once a date of birth is on the form ──────────
  // ageAtCutoff is the SAME function a match's own eligibility check calls
  // (packages/policy/src/teams.mjs), so what this form tells a school
  // administrator can never disagree with what team selection later enforces.
  // Resolved as the office types, so "that ID number carries a different
  // birthday" lands beside the field rather than as a refusal after saving.
  const npDob = (np.born || np.idNumber) ? resolveBirthDate({ born: np.born, idNumber: np.idNumber }) : null;
  // The band is read from whichever of the two actually supplied the date —
  // an ID number typed with no birthday still names the age band.
  const npBornEffective = npDob?.ok ? npDob.born : np.born;
  const npAge = npBornEffective ? ageAtCutoff(npBornEffective, new Date(), "school") : null;
  const npBand = schoolBand(npAge);

  // Every team a school-level side can be, plus whatever is already on the
  // roster (a division the platform's own generator would not otherwise
  // offer, but a real school already fields). Age is an upper bound only —
  // ineligible options are named, never removed or disabled, because a
  // gifted boy playing up a band is normal cricket, not an error.
  const teamOptions = useMemo(() => {
    const codes = [...new Set([...teamsForLevel("school"), ...teams])].sort(compareTeams);
    return codes.map((code) => {
      const t = parseTeam(code);
      const eligible = npAge == null || !t ? true : isEligible(npAge, code);
      return { value: code, label: eligible ? teamLabel(code) : `${teamLabel(code)} — too old (turns ${npAge})` };
    });
  }, [teams, npAge]);

  const npEligible = npAge == null ? null : isEligible(npAge, npTeam);

  // A squad number is a real, visible clash on a team sheet, not a database
  // constraint — two boys can share one for a day while it gets sorted out —
  // so this warns rather than blocks, the same posture as the age note above.
  const squadClash = np.squadNo !== "" && PLAYERS.find(
    (p) => p.team === npTeam && String(p.squadNo ?? "") === String(np.squadNo) && p.squadNo != null);

  const showBowling = np.playingRole === "bowler" || np.playingRole === "allrounder";
  return (
    <div className="os-page">
      <SectionHeader title="Squad Management" sub="Player rosters, profiles and availability" color={D.sky}
        actions={canEdit&&<Btn size="sm" onClick={()=>{setNp(n=>({...n,teamCode:""}));setAddModal(true);}}>Add a player</Btn>}/>
      <div style={{display:"flex",gap:"8px",marginBottom:"20px",flexWrap:"wrap",alignItems:"center"}}>
      <div role="group" aria-label="Team" data-testid="squad-teams" style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
        {teams.map(t=>(
          <button key={t} onClick={()=>chooseTeam(t)} className="pressBtn" aria-pressed={team===t} data-testid={`squad-team-${t}`} style={{
            minHeight:"44px",padding:"7px 18px",borderRadius:D.pill,border:`1px solid ${team===t?D.sky+"55":D.border}`,
            background:team===t?D.sky+"14":"transparent",cursor:"pointer",
            fontFamily:D.head,fontSize:"12px",fontWeight:700,color:team===t?D.sky:D.textMuted,
          }}>{t}</button>
        ))}
      </div>
        {/* Beside the side switch, not in it: the switch is the sides alone. The side's name leads to its page (§3.5: "one page, from any side's name"): results and season. */}
        {onOpenTeam && team && sideSchool(PLAYERS, team, profile()?.assignments ?? []) && (
          <button type="button" onClick={()=>onOpenTeam(sideSchool(PLAYERS, team, profile()?.assignments ?? []), team)} className="pressBtn os-state" data-testid="squad-team-page"
            style={{minHeight:"44px",padding:"7px 18px",borderRadius:D.pill,border:`1px solid ${D.border}`,background:"transparent",cursor:"pointer",
              fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.textPrimary,marginLeft:"auto"}}>
            {team} team page <span aria-hidden="true">›</span>
          </button>
        )}
      </div>
      {/* The side's next fixture: who has answered, who has not, and who is
          asked again because the fixture moved (SCRBRD-122). A guardian's
          rows are his own child's, by the read's own policy. */}
      {/* Keyed by the side: changing side drops the old side's panels' own
          state (an open row, a half-typed answer) rather than carrying it
          across. Nothing is drawn until there is a side to name. The three
          panels below carry DIFFERENT keys: siblings that share one key are
          unsupported by React, and with the read-state card above them coming
          and going it drew the availability panel twice. */}
      {/* Nothing is said about the squad until the roster read has answered,
          and a failure, a refusal or an empty answer each says what it is. A
          career read that failed beside a roster that arrived says so above the
          cards, whose figures then read "—" for that reason and no other. */}
      {rosterRead.state!=="ok"&&(PLAYERS.length===0||rosterRead.state==="partial")&&(
        <Card sx={{marginBottom:"16px"}}>
          <ReadState testId="squad-read-state" read={rosterRead} onRetry={retryRoster} icon="users"/>
        </Card>
      )}
      {team&&<AvailabilityPanel key={`avail-${team}`} role={role} team={team}/>}
      {/* Lifts to the same fixture (SCRBRD-124): the offers on the side, a
          seat asked for, the driver's own card, the office's counts. Nothing
          where the module is not live. */}
      {team&&<LiftsPanel key={`lifts-${team}`} role={role} team={team}/>}
      {/* The day (SCRBRD-124 phase 2, db/76): the office's lift exceptions,
          by name, to resolve; the coach's expected list with "with us". */}
      {team&&<LiftDayStaff key={`day-${team}`} role={role} team={team}/>}
      <div style={{display:"grid",gridTemplateColumns:selected?"1fr 320px":"1fr",gap:"16px"}}>
        <div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(200px,1fr))",gap:"12px"}}>
            {players.map(p=>(
              <Card key={p.id} data-testid={`squad-card-${p.id}`} onClick={()=>{setSelected(p);setAct(null);}}
                label={`Player details: ${p.name}`} expanded={selected?.id===p.id} sx={{
                padding:"14px",cursor:"pointer",
                border:`1px solid ${selected?.id===p.id?D.sky+"55":seesFitness&&p.fitness==="injured"?D.rose+"22":D.border}`,
                background:selected?.id===p.id?D.sky+"08":seesFitness&&p.fitness==="injured"?D.rose+"05":D.surf1,
              }}>
                <div style={{display:"flex",alignItems:"center",gap:"10px",marginBottom:"10px"}}>
                  <div style={{position:"relative"}}>
                    <Avatar name={p.name} size={40} color={roleColor(p.role)}/>
                    {seesFitness&&<div style={{position:"absolute",bottom:-2,right:-2,width:"11px",height:"11px",borderRadius:"50%",background:fitnessColor(p.fitness),border:`1.5px solid ${D.surf1}`}}/>}
                  </div>
                  <div>
                    <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.textPrimary,lineHeight:1.2}}>
                      {p.name} {p.cap==="c"?"(c)":p.cap==="vc"?"(vc)":""}
                    </div>
                    <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>{[hasAge(p.age)?`${p.age}y`:null,`${p.batHand}HB`,`${p.bowlArm==="L"?"LA":"RA"}${p.bowlStyle??""}`].filter(Boolean).join(" · ")}</div>
                  </div>
                </div>
                <div style={{display:"flex",gap:"5px",flexWrap:"wrap",marginBottom:"8px"}}>
                  <Badge color={roleColor(p.role)}>{p.role}</Badge>
                  {seesFitness&&<Badge color={fitnessColor(p.fitness)}>{p.fitness}</Badge>}
                </div>
                {markFor(p)&&<div style={{marginBottom:"8px"}}>{markFor(p).restricted
                  ? <span data-testid={`squad-load-status-${p.id}`} style={{fontFamily:D.body,fontSize:"13px",fontWeight:600,color:D.textPrimary}}>{restrictedWords(markFor(p).back,(d)=>humanDay(d))}</span>
                  : <LoadChip chip={markFor(p).chip} testid={`squad-load-${p.id}`}/>}</div>}
                <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"4px"}}>
                  <div style={{textAlign:"center",padding:"5px",background:D.surf2,borderRadius:D.sm}}>
                    <div style={{fontFamily:D.mono,fontSize:rowRate(p,"avg").held?"12px":"13px",fontWeight:500,color:rowRate(p,"avg").held?D.textMuted:D.sky}}>{rowRate(p,"avg").text}</div>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>avg</div>
                  </div>
                  {p.wkts>0?(
                    <div style={{textAlign:"center",padding:"5px",background:D.surf2,borderRadius:D.sm}}>
                      <div style={{fontFamily:D.mono,fontSize:"13px",fontWeight:500,color:D.violetText}}>{stat(p.wkts)}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>wkts</div>
                    </div>
                  ):(
                    <div style={{textAlign:"center",padding:"5px",background:D.surf2,borderRadius:D.sm}}>
                      <div style={{fontFamily:D.mono,fontSize:rowRate(p,"sr").held?"12px":"13px",fontWeight:500,color:rowRate(p,"sr").held?D.textMuted:D.amber}}>{rowRate(p,"sr").text}</div>
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>SR</div>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
          {loadOn&&sideLoad.failed&&!sideLoad.rows&&(
            <div style={{display:"flex",gap:"8px",alignItems:"center",flexWrap:"wrap",marginTop:"12px"}}>
              <p data-testid="squad-load-failed" style={{margin:0,fontFamily:D.body,fontSize:"14px",color:D.textMuted}}>The week's load did not load.</p>
              <button type="button" data-testid="squad-load-retry" className="pressBtn os-state" onClick={sideLoad.retry} style={{minHeight:"44px",padding:"0 18px",borderRadius:D.pill,
                border:`1px solid ${D.border}`,background:"transparent",cursor:"pointer",fontFamily:D.body,fontSize:"14px",fontWeight:600,color:D.textPrimary}}>Try again</button>
            </div>
          )}
          {loadView==="coach-tab"&&<p data-testid="squad-load-elsewhere" style={{margin:"12px 0 0",fontFamily:D.body,fontSize:"14px",color:D.textMuted}}>{SQUAD_LOAD_ELSEWHERE}</p>}
          {anyChip&&<div style={{marginTop:"12px",display:"grid",gap:"4px"}}>
            <LoadSentence testid="squad-load-sentence"/>
            {(!online||sideLoad.failed)&&sideLoad.at!=null&&<p data-testid="squad-load-asat" style={{margin:0,fontFamily:D.body,fontSize:"14px",color:D.textMuted}}>The last read, at {clockWords(sideLoad.at)}.</p>}
          </div>}
        </div>
        {/* Player detail */}
        {selected&&(
          <Card sx={{padding:"16px",position:"sticky",top:"16px"}}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:"14px"}}>
              <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
                <Avatar name={selected.name} size={48} color={roleColor(selected.role)}/>
                <div>
                  <div style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary}}>{selected.name}</div>
                  <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{selected.team}{hasAge(selected.age)?` · Age ${selected.age}`:""}</div>
                </div>
              </div>
              <button onClick={()=>setSelected(null)} style={{background:"none",border:"none",cursor:"pointer",color:D.textMuted,fontSize:"16px"}}>✕</button>
            </div>
            <div style={{display:"flex",gap:"5px",flexWrap:"wrap",marginBottom:"14px"}}>
              <Badge color={roleColor(selected.role)}>{selected.role}</Badge>
              {seesFitness&&<Badge color={fitnessColor(selected.fitness)}>{selected.fitness}</Badge>}
              <Badge color={selected.batHand==="L"?D.amber:D.sky}>{selected.batHand}HB</Badge>
              <Badge color={selected.bowlArm==="L"?D.violet:D.emerald}>{selected.bowlArm==="L"?"LA":"RA"}{selected.bowlStyle}</Badge>
            </div>
            <div style={{marginBottom:"14px"}}>
              <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"8px"}}>SEASON STATS</div>
              <div style={{display:"grid",gridTemplateColumns:"var(--g-3,1fr 1fr 1fr)",gap:"6px"}}>
                {[["AVG",rowRate(selected,"avg").text,D.sky],["SR",rowRate(selected,"sr").text,D.amber],["WKTS",stat(selected.wkts),D.violet],["ECON",rowRate(selected,"econ").text,D.emerald],["AGE",hasAge(selected.age)?selected.age:"—",D.textMuted],[selected.cap?"ROLE":"",(selected.cap||"").toUpperCase()||"-",D.amber]].filter(([l])=>l).map(([l,v,c])=>(
                  <div key={l} style={{textAlign:"center",padding:"7px 4px",background:D.surf2,borderRadius:D.sm}}>
                    <div style={{fontFamily:D.mono,fontSize:"14px",fontWeight:500,color:c}}>{v}</div>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>{l}</div>
                  </div>
                ))}
              </div>
            </div>
            <div style={{marginBottom:"14px"}}>
              <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"8px"}}>RECENT FORM</div>
              <div style={{display:"flex",gap:"4px"}}>
                {(selected.form ?? []).map((v,i)=>{
                  const bg = v===0?D.rose+"4d":v>=5?D.amber+"44":v>=3?D.emerald+"33":D.sky+"22";
                  const tc = v===0?D.rose:v>=5?D.amber:v>=3?D.emerald:D.sky;
                  return <div key={i} style={{flex:1,textAlign:"center",padding:"5px 2px",borderRadius:D.sm,background:bg}}>
                    <span style={{fontFamily:D.mono,fontSize:"12px",fontWeight:700,color:tc}}>{v===0?"W":v}</span>
                  </div>;
                })}
              </div>
            </div>
            {!SKILLS_MATRIX[selected.id]&&(
              <div>
                <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>SKILLS SNAPSHOT</div>
                {/* No assessment is not a radar of zeros: it says so, or says the read did not come. */}
                <ReadState testId="squad-skills-read-state" onRetry={retryRoster} compact icon="target"
                  read={readStateFor(skillsRead, [], { what: "skills assessments", mayRead: holdsAsHeld(role, "player.development.read") })}/>
              </div>
            )}
            {SKILLS_MATRIX[selected.id]&&(
              <div data-testid="squad-skills-snapshot">
                <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"10px"}}>SKILLS SNAPSHOT</div>
                {/* The Skills Matrix's Overall radar, the same component, for
                    this boy alone: his four groups on the 1-20 scale and the
                    overall beside them (Kameel, 6 Nov). Drawn from the skills
                    read this panel already made, so it reaches nobody new. */}
                <OverallRadar skills={SKILLS_MATRIX[selected.id]} size={120} testId="squad-overall-radar"/>
              </div>
            )}
            {/* Each action is drawn only for a person who can do it, and never in
                a demonstration, which offers no writes. Edit Profile offers what
                existing routes can change (his name, side, a missing birthday,
                who to ring); Set Availability answers for him on the side's next
                fixture through the route the panel above uses. */}
            {signedIn()&&(()=>{
              const mayAvail = holdsCapability(role,"availability.declare");
              const mayEdit  = mayEditProfile(role);
              if (!mayAvail && !mayEdit) return null;
              const tab = (id, text, testid) => (
                <button key={id} type="button" className="pressBtn" data-testid={testid} aria-pressed={act===id}
                  onClick={()=>setAct(a=>a===id?null:id)} style={{
                    minHeight:"44px",padding:"8px 14px",borderRadius:D.pill,cursor:"pointer",
                    border:`1px solid ${act===id?D.sky+"77":D.border}`,background:act===id?D.sky+"14":"transparent",
                    color:D.textPrimary,fontFamily:D.head,fontSize:"12px",fontWeight:700}}>{text}</button>
              );
              return (
                <div style={{marginTop:"14px"}}>
                  <div style={{display:"flex",gap:"6px",flexWrap:"wrap"}}>
                    {mayEdit&&tab("edit","Edit Profile","player-edit-profile")}
                    {mayAvail&&tab("availability","Set Availability","player-set-availability")}
                  </div>
                  {act==="edit"&&mayEdit&&<EditProfile role={role} player={selected} teams={teams}
                    onMoved={(to)=>{ setRosterNonce(x=>x+1); chooseTeam(to); }}
                    onRenamed={()=>setRosterNonce(x=>x+1)}
                    onLeft={()=>{ setRosterNonce(x=>x+1); setSelectedId(null); setAct(null); }}/>}
                  {act==="availability"&&mayAvail&&<div style={{marginTop:"12px"}}><PlayerAvailability role={role} team={selected.team} player={selected}/></div>}
                </div>
              );
            })()}
          </Card>
        )}
      </div>
      {/* The pupils who have left the school (db/180): the office's list,
          with "He has come back". Nothing for anyone else, nothing when none. */}
      {canEdit&&signedIn()&&<LeftTheSchool role={role} teams={teams} nonce={rosterNonce}
        onReturned={()=>setRosterNonce(x=>x+1)}/>}
      {/* RECOGNITION R8 (db/146): the side's coach nominates for Colours here,
          on his side's page; Management is not his (it is user.role.assign's),
          and the deciders decide there. */}
      {holdsAsHeld(role,"recognition.colours.nominate")&&(
        <section aria-labelledby="squad-colours-h" data-testid="squad-colours" style={{marginTop:"24px",display:"flex",flexDirection:"column",gap:"10px"}}>
          <h2 id="squad-colours-h" style={{margin:0,fontFamily:D.head,fontSize:"16px",fontWeight:800,color:D.textPrimary}}>Colours</h2>
          <ColoursPanel role={role} players={PLAYERS}/>
        </section>
      )}
      {addModal&&(
        <Modal title="Add a player" width="600px" onClose={()=>{setAddModal(false);setNpSaid("");}}>
          {/* A live preview, in the exact card the roster grid draws — not a
              mock-up of one. The same Avatar/Badge/mono-line markup as the
              grid above, fed straight from the form state, so what a coach
              sees while typing is what he will see the moment he saves. */}
          <div data-testid="add-player-preview" style={{display:"flex",alignItems:"center",gap:"12px",padding:"12px",marginBottom:"18px",
            background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`}}>
            <Avatar name={np.fullName||"?"} size={44} color={roleColor(np.playingRole)}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontFamily:D.body,fontSize:"13px",fontWeight:600,color:D.textPrimary,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                {np.fullName.trim()||"His name, as it will appear"}
              </div>
              <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,marginTop:"2px"}}>
                {teamLabel(npTeam)}
                {npAge!=null&&` · ${npAge}y (${npBand})`}
                {np.battingStyle&&` · ${np.battingStyle}HB`}
                {showBowling&&np.bowlingArm&&np.bowlingStyle&&` · ${np.bowlingArm==="L"?"LA":"RA"}${np.bowlingStyle}`}
              </div>
            </div>
            <Badge color={D.textMuted}>{np.playingRole}</Badge>
          </div>

          {addSchools.length>1&&<Select label="School" value={np.schoolId||""} onChange={(v)=>setNp(n=>({...n,schoolId:v}))}
            options={addSchools.map(s=>({value:s.id,label:s.name}))}/>}
          <Input label="Full Name" value={np.fullName} onChange={(v)=>setNp(n=>({...n,fullName:v}))} placeholder="First Last"/>

          <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"12px"}}>
            <div>
              <Input label="Date of birth" value={np.born} onChange={(v)=>setNp(n=>({...n,born:v}))} type="date"/>
              {/* The whole reason a date of birth is worth asking for on this
                  form rather than later: it names the age band right where
                  the team is picked, instead of leaving a school to discover
                  a boy was ineligible only when he is selected for a match. */}
              {npAge!=null&&(
                <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"-8px",marginBottom:"12px"}}>
                  {npAge} on the season's cut-off · school band <b style={{color:D.textSecondary}}>{npBand}</b>
                </div>
              )}
              {/* EITHER of these two, not both. A South African ID number's
                  first six digits ARE the date of birth, so a school working
                  from a class list of ID numbers should not have to type the
                  birthday again — and when both are given they must agree,
                  because two birthdays for one child means one of them
                  belongs to somebody else. resolveBirthDate() is the same
                  rule the server and the CSV import apply; this runs it as
                  the office types so the refusal arrives before the save. */}
              <Input label="ID number (or use the date above)" value={np.idNumber}
                     onChange={(v)=>setNp(n=>({...n,idNumber:v}))} placeholder="13 digits"/>
              {npDob&&npDob.ok===false&&(
                <div data-testid="add-player-dob-note" role="alert" style={{fontFamily:D.body,fontSize:"12px",
                  color:textOn(D.rose),marginTop:"-8px",marginBottom:"12px"}}>
                  {BIRTH_DATE_MESSAGE[npDob.reason] || npDob.reason}
                </div>
              )}
              {npDob&&npDob.ok&&npDob.source==="id_number"&&(
                <div data-testid="add-player-dob-note" style={{fontFamily:D.body,fontSize:"12px",
                  color:D.textMuted,marginTop:"-8px",marginBottom:"12px"}}>
                  Born <b style={{color:D.textSecondary}}>{humanDob(npDob.born)}</b>, read from the ID number.
                </div>
              )}
              {npDob&&npDob.ok&&npDob.warning&&(
                <div data-testid="add-player-dob-warning" style={{fontFamily:D.body,fontSize:"12px",
                  color:D.amber,marginTop:"-8px",marginBottom:"12px"}}>
                  {BIRTH_DATE_MESSAGE[npDob.warning]}
                </div>
              )}
            </div>
            <Select label="Squad No (optional)" value={np.squadNo} onChange={(v)=>setNp(n=>({...n,squadNo:v}))}
              options={[{value:"",label:"—"},...Array.from({length:99},(_,i)=>({value:String(i+1),label:String(i+1)}))]}/>
          </div>

          <Select label="Team" value={npTeam} onChange={(v)=>setNp(n=>({...n,teamCode:v}))} options={teamOptions}/>
          {npEligible===false&&(
            <div role="alert" data-testid="age-eligibility-note" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.amber),
              background:D.amber+"14",border:`1px solid ${D.amber}33`,borderRadius:D.sm,padding:"8px 10px",marginTop:"-8px",marginBottom:"14px"}}>
              He turns {npAge} before the season's cut-off, which is too old for {teamLabel(npTeam)} — the office may still
              enter him here, but he will not be eligible when this team is picked for a fixture.
            </div>
          )}
          {squadClash&&(
            <div role="alert" data-testid="squad-no-clash-note" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.amber),
              background:D.amber+"14",border:`1px solid ${D.amber}33`,borderRadius:D.sm,padding:"8px 10px",marginTop:"-8px",marginBottom:"14px"}}>
              No {np.squadNo} is already {squadClash.name}'s on {teamLabel(npTeam)}.
            </div>
          )}

          <Select label="Playing Role" value={np.playingRole} onChange={(v)=>setNp(n=>({...n,playingRole:v}))}
            options={[{value:"batter",label:"Batter"},{value:"bowler",label:"Bowler"},{value:"allrounder",label:"Allrounder"},{value:"keeper",label:"Keeper"}]}/>

          <div style={{marginBottom:"14px"}}>
            <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",marginBottom:"6px"}}>Batting Hand</div>
            <SegmentedControl label="Batting hand" value={np.battingStyle} onChange={(v)=>setNp(n=>({...n,battingStyle:v}))}
              options={[{value:"R",label:"Right"},{value:"L",label:"Left"}]}/>
          </div>

          {/* Progressive disclosure: a batter or keeper has no bowling arm to
              give, and asking for one is a field to skip past rather than a
              fact captured. It reappears the moment the role says otherwise. */}
          {showBowling&&(
            <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"12px",marginBottom:"14px"}}>
              <div>
                <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",marginBottom:"6px"}}>Bowling Arm</div>
                <SegmentedControl label="Bowling arm" value={np.bowlingArm} onChange={(v)=>setNp(n=>({...n,bowlingArm:v}))}
                  options={[{value:"R",label:"Right"},{value:"L",label:"Left"}]}/>
              </div>
              <div>
                <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",marginBottom:"6px"}}>Pace / Spin</div>
                <SegmentedControl label="Bowling pace or spin" value={np.bowlingStyle} onChange={(v)=>setNp(n=>({...n,bowlingStyle:v}))}
                  options={[{value:"F",label:"Fast"},{value:"M",label:"Medium"},{value:"S",label:"Spin"}]}/>
              </div>
            </div>
          )}

          {npSaid&&<div role="alert" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginBottom:"8px"}}>{npSaid}</div>}
          <div style={{display:"flex",gap:"8px",justifyContent:"flex-end",marginTop:"8px"}}>
            <Btn variant="ghost" onClick={()=>{setAddModal(false);setNpSaid("");}}>Cancel</Btn>
            <Btn onClick={async ()=>{
              setNpSaid("");
              try {
                await api("/api/players", { method:"POST", body:{
                  schoolId: np.schoolId || addSchools[0]?.id,
                  fullName: np.fullName, teamCode: npTeam, squadNo: np.squadNo || null,
                  playingRole: np.playingRole, battingStyle: np.battingStyle,
                  bowlingArm: showBowling ? (np.bowlingArm || null) : null,
                  bowlingStyle: showBowling ? (np.bowlingStyle || null) : null,
                  born: np.born || null,
                  idNumber: np.idNumber || null,
                }});
                setAddModal(false);
                setNp({ fullName:"", teamCode:"", playingRole:"batter", battingStyle:"R",
                  bowlingArm:"", bowlingStyle:"", squadNo:"", born:"", idNumber:"" });
                setRosterNonce(x=>x+1);
              } catch (e) { setNpSaid(e.message || "Refused."); }
            }} disabled={np.fullName.trim().length<2 || !npDob?.ok}>Add a player</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

export { SquadView };
