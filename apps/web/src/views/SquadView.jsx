import { sameNameSaid } from "../lib/sameName.js";
import { SameName } from "./samename.jsx";
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { D, T, textOn } from "../design/tokens.js";
import { ageOn, humanDay, humanDob, stat } from "../lib/format.js";
import { SR } from "../scorer/format.js";
import { rowRate } from "../lib/compare.js";
import { Avatar, Badge, Btn, Card, Input, Modal, ReadState, SectionHeader, Select } from "../ui/primitives.jsx";
import { OverallRadar } from "../ui/overallRadar.jsx";
import { SegmentedControl } from "../ui/data.jsx";
import { readLive, useLive, usePlayersWithCareerState, useSkills } from "../lib/live.js";
import { LOAD_NEEDS_STATUS, SQUAD_LOAD_ELSEWHERE, mayReadLoad, mayReadStatus, restrictedWords, sideLoadMarks, squadLoadView, statusKnown } from "../lib/loadChip.js";
import { cockpitGate } from "../lib/cockpit.js";
import { clockWords } from "../lib/corrections.js";
import { useOnline } from "../lib/useOnline.js";
import { LoadSentence } from "../ui/loadChip.jsx";
import { RecordLoad } from "./loadentry.jsx";
import { readStateFor } from "../lib/readState.js";
import { api, signedIn } from "../lib/api.js";
import { profile, schoolsWhere } from "../lib/session.js";
import { sideSchool } from "../lib/sideSeason.js";
import { holdsCapability } from "../rbac/index.js";
import { injuredLine } from "../lib/injury.js";
import { requestCoach } from "../lib/cockpitNav.js";
import { requestFamilyRow } from "../lib/familyNav.js";
import { roleWords, rowExtras, seesStatusTier, squadBoard } from "../lib/squadAnswers.js";
import { heldTeams, holdsAsHeld, holdsForPlayer } from "../lib/held.js";
import { pickTeam, teamsOf } from "../lib/teamContext.js";
import { PlayerAvailability, useUpcoming } from "./availability.jsx";
import { SidesList } from "./sidesList.jsx";
import { SideSwitch, SideWithFixture, SideWithoutFixture } from "./squadParts.jsx";
import { EditProfile, mayEditProfile } from "./playeredit.jsx";
import { LeftTheSchool } from "./playerleave.jsx";
import { useMedia } from "../ui/useMedia.js";
// SCRBRD-124 (db/70): lifts on the side's fixture.
import { LiftDayStaff, LiftsPanel } from "./lifts.jsx";
import { ColoursPanel } from "./colours.jsx";
// Invite parents (INVITE_LINKS.md): the side's link and QR, a chunk of its own, fetched when the section is opened.
const InvitePanel = lazy(() => import("./inviteLinks.jsx").then((m) => ({ default: m.InvitePanel })));
// Squad at a desk (Stitch slice 28): his page's 320 panel (slice 24c), the same chunk Players draws.
const PlayerPage = lazy(() => import("./profiles/player.jsx"));
import { clearAnswers, peekAnswers } from "../lib/cockpitNav.js";
import { NO_NUMBER, numberBody, numberSaid, readTyped } from "../lib/identityNumber.js";
import { NumberFields, NumberSaid, useNumbers } from "./identitynumber.jsx";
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

/**
 * WHO IS INJURED, AS A STATUS LINE (redesign slice 20; slice 9, call 3): the
 * `injury_status` read (whose, open, the return date, nothing clinical, under
 * medical.status.read), asked only for staff who hold the status tier; a
 * pupil, a parent or anybody without the tier makes no request and draws no
 * line. Each boy's line is lib/injury.js injuredLine(): "Injured · back Fri
 * 4 Dec", or "Injured", never the injury. The load chips are decided from the
 * same read (lib/loadChip.js loadMarks), so the two never disagree.
 * @param {boolean} on  @param {string} role
 * @returns {{read: ReturnType<typeof useLive>, retry: () => void, lines: Map<string, string> | null}}  lines: null until the read has answered, or when it failed
 */
function useInjured(on, role) {
  const [nonce, setNonce] = useState(0);
  const read = useLive(on ? "injury_status" : null, role, nonce);
  const lines = useMemo(() => {
    if (!on || statusKnown(read) !== "yes") return null;
    const { rows } = read;
    const out = new Map();
    for (const id of new Set(rows.map((r) => r.player))) {
      const line = injuredLine(rows, { id }, (d) => humanDay(d));
      if (line) out.set(id, line);
    }
    return out;
  }, [on, read]);
  return { read, retry: () => setNonce((n) => n + 1), lines };
}

// ══════════════════════════════════════════════════════
//  SQUAD VIEW
// ══════════════════════════════════════════════════════
/** "Invite parents": a button that opens the side's link where it stands. Nothing is fetched until it is opened. */
function InviteSection({ role, team, players, schoolId }) {
  const [open, setOpen] = useState(false);
  const schoolName = (profile()?.assignments ?? []).find((a) => a.school === schoolId)?.schoolName;
  return (
    <section aria-labelledby="squad-invite-h" data-testid="squad-invite" style={{display:"grid",gap:T.space.sm}}>
      <h2 id="squad-invite-h" style={{...T.role.title.md,color:T.content.primary,margin:0}}>Invite parents</h2>
      {!open&&(
        <div><button type="button" className="pressBtn os-state" data-testid="squad-invite-open" onClick={()=>setOpen(true)} style={{minHeight:"44px",padding:`0 ${T.space.lg}`,borderRadius:T.radius.pill,cursor:"pointer",
          border:`1px solid ${T.line.strong}`,background:"transparent",...T.role.control,fontWeight:600,color:T.content.primary}}>{team}'s link and QR</button></div>
      )}
      {open&&(
        <Suspense fallback={<p role="status" style={{...T.role.body,color:T.content.secondary}}>Loading…</p>}>
          <InvitePanel role={role} team={team} teams={[team]} players={players} schoolId={schoolId} schoolName={schoolName}/>
        </Suspense>
      )}
    </section>
  );
}

/**
 * `onOpenTeam(school, code)`: the side's own page, by its address (EXPERIENCE_PASS Q11, review S4).
 * `onOpenPlayer(id)`: his page, by its address; the shell passes it only to a reader whose menu reaches Players.
 */
function SquadView({ role, onOpenTeam = null, onNav = null, onOpenPlayer = null }) {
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
  // view to other children). Drawn only for staff who read the injury status
  // tier themselves, never a guardian or a pupil's own access (slice 20).
  const seesFitness = seesStatusTier(role);
  // The same nonce as the roster: Retry re-runs both reads with the same role.
  const skillsRead = useSkills(role, rosterNonce);
  const SKILLS_MATRIX = skillsRead.skills;
  // The side on show: one the person chose, else the one they actually hold or
  // the first their rows contain. It was "1XI" always, so a U15A coach opened
  // on an empty roster (GA-I07). Derived rather than set in an effect, so the
  // rows arriving late, or the chosen team leaving them, cannot strand it.
  const teams = teamsOf(PLAYERS);
  const [asked] = useState(() => peekAnswers());
  useEffect(() => clearAnswers(), []);
  const [chosenTeam, setChosenTeam] = useState(asked?.team ?? null);
  const team = pickTeam({ teams, held: heldTeams(), chosen: chosenTeam });
  const [selectedId, setSelectedId] = useState(null);
  // The panel's player is looked up in the CURRENT side, so changing side, or a
  // move to another side, can never leave a boy of the old one on show.
  const selected = PLAYERS.find(p=>p.id===selectedId && p.team===team) ?? null;
  const setSelected = (p) => setSelectedId(p ? p.id : null);
  const chooseTeam = (t) => { setChosenTeam(t); setSelectedId(null); setAct(null); setPickedFixture(""); };
  // Squad at a desk (Stitch slice 28): from 1200 wide the chosen boy's page stands beside the list as its panel.
  const desk = useMedia("(min-width: 1200px)");
  // A boy the desk panel moved to another side: the list follows him there once the roster has read him again,
  // through chooseTeam, as the row's own panel's move does (it is told the side; the page's panel is not). A side
  // chosen by hand drops it.
  const [follow, setFollow] = useState(/** @type {{id: string, from: string} | null} */ (null));
  const followed = follow ? PLAYERS.find((p) => p.id === follow.id) : null;
  useEffect(() => {
    if (followed && followed.team !== follow.from) { setFollow(null); chooseTeam(followed.team); }
  }, [followed, follow]);
  // The fixture the lead is about: the side's next, unless he picked another of its coming ones.
  const [pickedFixture, setPickedFixture] = useState(asked?.matchId ?? "");
  // Which of the player panel's two actions is open: "edit" | "availability".
  const [act, setAct]             = useState(null);
  const [addModal, setAddModal]   = useState(false);
  const [np, setNp] = useState({ fullName:"", teamCode:"", playingRole:"batter",
    battingStyle:"R", bowlingArm:"", bowlingStyle:"", squadNo:"", born:"", ...NO_NUMBER });
  const [npNumber, setNpNumber] = useState(/** @type {ReturnType<typeof numberSaid>} */ (null));
  const [npSaid, setNpSaid] = useState("");
  const [npSame, setNpSame] = useState(/** @type {ReturnType<typeof sameNameSaid>} */ (null));
  // The boy just added, while "Add his parent now?" is asked (Kameel, 17 Dec): only of someone who may write the
  // family list at his school, and the list is his school's own page (People).
  const [added, setAdded] = useState(/** @type {import("../lib/familyNav.js").ListedChild | null} */ (null));
  const listsFamiliesAt = (school) => !!onNav && signedIn() && holdsCapability(role, "guardian.link.manage") && schoolsWhere("guardian.link.manage").some((s) => s.id === school);
  const addSchools = schoolsWhere("player.profile.manage");
  const players = PLAYERS.filter(p=>p.team===team);
  // Slice 19: each pace bowler's week as one load chip, for a reader whose
  // assignment covers this side and grants the load read; nobody else asks.
  const loadSchool = team ? sideSchool(PLAYERS, team, profile()?.assignments ?? []) : null;
  const loadOn = signedIn() && mayReadLoad(profile()?.assignments, loadSchool, team);
  // Who is injured: the rows' lines, and what decides whether a load may be drawn at all.
  const { read: statusRead, retry: retryStatus, lines: injured } = useInjured(signedIn() && (seesFitness || loadOn), role);
  const online = useOnline();
  // A restricted boy's status line in place of his chip, from the side's next
  // fixture's readiness, read under the cockpit's own gate for that fixture.
  const upcoming = useUpcoming(role, team);
  const nextFixture = loadOn ? upcoming.find((m)=>cockpitGate(profile()?.assignments, m)?.school===loadSchool) ?? null : null;
  const nextGate = nextFixture ? cockpitGate(profile()?.assignments, nextFixture) : null;
  // Chips are possible only at a fixture whose readiness this reader's grant reaches: only then are the
  // readiness and the week's load asked for. Home or away: the read answers for each side's own boys (the
  // match-day walk, 16 Dec 2026; until then an away week asked for neither, review 9 Dec).
  const chipsPossible = loadOn && !!nextGate?.panels.side;
  const sideReady = useSideReadiness(nextFixture?.id ?? null, chipsPossible);
  const sideLoad = useSideLoad(loadSchool, team, chipsPossible);
  // Kameel, 9 Dec ("Hide the chips"): no chip until the readiness has answered; a read this reader's grant
  // does not reach, or that failed, draws none, and one quiet line instead.
  const loadView = loadOn ? squadLoadView({ nextEnd: nextGate?.end ?? null, mayAsk: !!nextGate?.panels.side, readiness: sideReady.rows, done: sideReady.done, status: statusRead }) : "none";
  // Kameel, 23 Dec ("Hide on both screens until his injury is closed"): no chip while any injury of his is open,
  // though he may play again, and none for anybody until the injury status has answered.
  const marks = loadView==="chips" ? sideLoadMarks(sideLoad.rows, sideReady.rows, statusRead, (w) => mayReadStatus(profile()?.assignments, w)) : new Map();
  const markFor = (p) => (p.school===loadSchool ? marks.get(p.id) ?? null : null);
  const anyChip = players.some((p)=>markFor(p)?.restricted===false);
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
  const npDob = readTyped(np);
  // An ID number is the office's to write (db/173), and kept only once the
  // server can seal one (db/232): anyone else is shown no field for it.
  const npNumbers = useNumbers(addModal ? np.schoolId || addSchools[0]?.id : null);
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
  // The boy's panel, opened from his row and drawn under it (until slice 24 gives him a page).
  // The demo's boys carry an age; a boy on record carries his date of birth, where the reader may read it.
  const age = selected?.age ?? ageOn(selected?.born);
  const panel = selected ? (
          <Card sx={{padding:"16px"}} data-testid="squad-panel">
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:"14px"}}>
              <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
                <Avatar name={selected.name} size={48} color={roleColor(selected.role)}/>
                <div>
                  <div style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary}}>{selected.name}</div>
                  <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{selected.team}{hasAge(age)?` · Age ${age}`:""}</div>
                </div>
              </div>
              <button type="button" onClick={()=>setSelected(null)} aria-label={`Close ${selected.name}'s panel`} data-testid="squad-panel-close" className="pressBtn" style={{background:"none",border:"none",cursor:"pointer",color:D.textMuted,fontSize:"16px",minWidth:"44px",minHeight:"44px",margin:"-10px -10px 0 0"}}>✕</button>
            </div>
            <div style={{display:"flex",gap:"5px",flexWrap:"wrap",marginBottom:"14px"}}>
              <Badge color={roleColor(selected.role)}>{selected.role}</Badge>
              {/* No fitness word: player.fitness moves only on an injury's review (db/111), not when one is recorded, so
                  beside the row's "Injured · back …" it could say "Fit". The row's status line is the one kept (slice 28). */}
              <Badge color={selected.batHand==="L"?D.amber:D.sky}>{selected.batHand}HB</Badge>
              <Badge color={selected.bowlArm==="L"?D.violet:D.emerald}>{selected.bowlArm==="L"?"LA":"RA"}{selected.bowlStyle}</Badge>
            </div>
            <div style={{marginBottom:"14px"}}>
              <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"8px"}}>SEASON STATS</div>
              <div style={{display:"grid",gridTemplateColumns:"var(--g-3,1fr 1fr 1fr)",gap:"6px"}}>
                {[["AVG",rowRate(selected,"avg").text,D.sky],["SR",rowRate(selected,"sr").text,D.amber],["WKTS",stat(selected.wkts),D.violet],["ECON",rowRate(selected,"econ").text,D.emerald],["AGE",hasAge(age)?age:"—",D.textMuted],[selected.cap?"ROLE":"",(selected.cap||"").toUpperCase()||"-",D.amber]].filter(([l])=>l).map(([l,v,c])=>(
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
                  read={readStateFor(skillsRead, [], { what: "skills assessments", mayRead: holdsForPlayer(role, "player.development.read", selected.id) })}/>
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
                    color:D.textPrimary,...T.role.control,fontWeight:700}}>{text}</button>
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
  ) : null;

  // ── Slice 20: the side first, then its next fixture's answers, then the boys ──
  // The sides he holds lead the switch; the others are under "Other sides" (Q16).
  const mine = heldTeams().filter((t) => teams.includes(t));
  const sideEmpty = rosterRead.state === "empty" || (rosterRead.state === "ok" && players.length === 0);
  const match = upcoming.find((m) => m.id === pickedFixture) ?? upcoming[0] ?? null;
  // The answers are drawn only for a reader who reads them (availability.read): a pupil, a scorer or the
  // principal gets the boys without a lead, without keys, and without the read being asked.
  // At a fixture the other school hosts, the read answers for the host's side, not ours: no lead there either.
  const board = squadBoard(role, match, { signedIn: signedIn(), mayDo: holdsCapability });
  const leadOn = board.lead;
  const mayAnswer = board.keys;
  // "Pick the side" opens the fixture's Coach tab, where the sheet is picked, for a reader whose gate for that
  // fixture holds the selection; the same route the Dashboard's match-day card takes.
  const mayPick = !!onNav && !!match && signedIn() && cockpitGate(profile()?.assignments, match)?.panels.select === true;
  const pickSide = (m) => { requestCoach(m.id, false); onNav?.("matches"); };
  const careerFailed = rosterRead.state === "partial";
  // His mark on the row: the load chip, or his status line in its place (slice 19).
  const rowMark = (p) => {
    const m = markFor(p);
    if (!m) return null;
    return m.restricted ? { restricted: true, text: restrictedWords(m.back, (d) => humanDay(d), m.said) } : { restricted: false, chip: m.chip };
  };
  const rowProps = (p, answer, group) => ({
    player: p, answer, group, ...rowExtras(p, { statusTier: seesFitness, loadOn, mark: rowMark(p), injured, careerFailed }),
    open: selected?.id === p.id,
    onOpen: () => { setSelected(selected?.id === p.id ? null : p); setAct(null); },
    panel: !desk && selected?.id === p.id ? panel : null, asideId: desk ? "squad-desk-panel" : null,
  });
  const tryAgain = (testid, onClick) => (
    <button type="button" data-testid={testid} className="pressBtn os-state" onClick={onClick} style={{minHeight:"44px",padding:"0 18px",borderRadius:D.pill,
      border:`1px solid ${D.border}`,background:"transparent",cursor:"pointer",...T.role.control,fontWeight:600,color:D.textPrimary}}>Try again</button>
  );
  const notNow = useCallback(() => setAdded(null), []);
  const openAdd = () => { setNp(n=>({...n,teamCode:""})); setAddModal(true); };
  // Quiet at the head of the list; the filled button only when the side is empty.
  const addButton = canEdit ? (
    <div><button type="button" className="pressBtn os-state" data-testid="squad-add" onClick={openAdd} style={{
      minHeight:"44px",padding:`0 ${T.space.lg}`,borderRadius:T.radius.pill,cursor:"pointer",...T.role.control,
      background:sideEmpty?T.content.primary:"transparent",color:sideEmpty?T.surface.canvas:T.content.primary,
      border:`1px solid ${sideEmpty?T.content.primary:T.line.strong}`,fontWeight:sideEmpty?700:500}}>Add a player</button></div>
  ) : null;
  const side = onOpenTeam && team ? sideSchool(PLAYERS, team, profile()?.assignments ?? []) : null;

  // The side's own business: its lifts, its parents' link, its Colours. Beside the list until a desk, where the
  // chosen boy's page takes that place and these follow the list (Stitch slice 28).
  const business = (
    <>
      {/* Lifts to the same fixture (SCRBRD-124), under their own heading:
          the offers on the side, a seat asked for, the driver's own card,
          the office's counts; and the day (db/76): the office's lift
          exceptions by name, the coach's expected list with "with us".
          Nothing where the module is not live, and then no heading. */}
      {team&&(
        <section className="os-sec" aria-labelledby="squad-lifts-h" data-testid="squad-lifts" style={{display:"grid",gap:T.space.sm}}>
          <h2 id="squad-lifts-h" style={{...T.role.title.md,color:T.content.primary,margin:0}}>Lifts</h2>
          <div className="os-sec-body" style={{display:"grid",gap:T.space.md}}>
            <LiftsPanel key={`lifts-${team}`} role={role} team={team}/>
            <LiftDayStaff key={`day-${team}`} role={role} team={team}/>
          </div>
        </section>
      )}
      {/* INVITE_LINKS D4: the coach and team manager make their own side's link; the office does it in Management. */}
      {team&&holdsAsHeld(role,"team.invite")&&signedIn()&&sideSchool(PLAYERS,team,profile()?.assignments??[])&&(
        <InviteSection key={`invite-${team}`} role={role} team={team} players={PLAYERS} schoolId={sideSchool(PLAYERS,team,profile()?.assignments??[])}/>
      )}
      {/* RECOGNITION R8 (db/146): the side's coach nominates for Colours here,
          on his side's page; Management is not his (it is user.role.assign's),
          and the deciders decide there. */}
      {holdsAsHeld(role,"recognition.colours.nominate")&&(
        <section aria-labelledby="squad-colours-h" data-testid="squad-colours" style={{display:"flex",flexDirection:"column",gap:T.space.sm}}>
          <h2 id="squad-colours-h" style={{...T.role.title.md,color:T.content.primary,margin:0}}>Colours</h2>
          <ColoursPanel role={role} players={PLAYERS}/>
        </section>
      )}
    </>
  );
  // The pupils who have left the school (db/180): the office's list, with "He has come back". Nothing for anyone
  // else, nothing when none. At a desk, under the list.
  const leaving = canEdit&&signedIn() ? <LeftTheSchool role={role} teams={teams} nonce={rosterNonce}
    onReturned={()=>setRosterNonce(x=>x+1)}/> : null;
  // At a desk, his page as the 320 panel beside the list (slice 24c's): only for a boy the squad read returned on
  // the side on show (`selected` is looked up there), each figure from a read the reader already makes, his load
  // the row's own mark (no second read), and each action only for a reader who may do it already. No fitness word:
  // player.fitness moves only on an injury's review (db/111), not when one is recorded, so beside the row's
  // "Injured · back …" it could say "Fit" wrongly. The row's status line is the one that is kept.
  const deskAside = (
    <div id="squad-desk-panel" data-testid="squad-desk-panel" style={{position:"sticky",top:T.space.lg,alignSelf:"start",minWidth:0,
      maxHeight:`calc(100vh - 2 * ${T.space.lg})`,overflowY:"auto",overscrollBehavior:"contain"}}>
      {selected ? (
        <Suspense fallback={<ReadState read={{state:"loading",sentence:"Reading his page…"}} compact/>}>
          <PlayerPage key={selected.id} player={selected} role={role} form="panel"
            skills={SKILLS_MATRIX[selected.id] ?? null} skillsRead={skillsRead} mayReadSkills={holdsForPlayer(role,"player.development.read",selected.id)} onRetrySkills={retryRoster}
            seesFitness={false} figuresFailed={careerFailed} load={loadOn ? rowMark(selected) : null} teams={teams}
            onChanged={()=>{ setFollow({ id: selected.id, from: selected.team }); retryRoster(); }}
            onLeft={()=>{ retryRoster(); setSelectedId(null); }}
            onOpenPage={onOpenPlayer ? ()=>onOpenPlayer(selected.id) : null}
            onClose={()=>setSelectedId(null)}/>
        </Suspense>
      ) : team&&!sideEmpty&&(
        <p data-testid="squad-desk-none" style={{...T.role.body,fontSize:"14px",color:T.content.secondary,margin:0,padding:T.space.lg,
          border:`1px dashed ${T.line.normal}`,borderRadius:T.radius.lg}}>Choose a boy to see his page here.</p>
      )}
    </div>
  );

  const addPlayer = async (differentBoy=false)=>{
    setNpSaid(""); setNpSame(null); setNpNumber(null);
    try {
      const his = await api("/api/players", { method:"POST", body:{
        schoolId: np.schoolId || addSchools[0]?.id,
        fullName: np.fullName, teamCode: npTeam, squadNo: np.squadNo || null,
        playingRole: np.playingRole, battingStyle: np.battingStyle,
        bowlingArm: showBowling ? (np.bowlingArm || null) : null,
        bowlingStyle: showBowling ? (np.bowlingStyle || null) : null,
        born: np.born || null,
        ...numberBody(np),
        ...(differentBoy ? { differentBoy } : {}),
      }});
      setAddModal(false);
      if (his?.id && listsFamiliesAt(his.schoolId)) setAdded({ id: his.id, name: his.fullName, team: his.teamCode ?? null, school: his.schoolId });
      setNp({ fullName:"", teamCode:"", playingRole:"batter", battingStyle:"R",
        bowlingArm:"", bowlingStyle:"", squadNo:"", born:"", ...NO_NUMBER });
      setRosterNonce(x=>x+1);
    } catch (e) {
      const same = sameNameSaid(e, np.fullName.trim());
      const number = same ? null : numberSaid(e);
      if (same) setNpSame(same); else if (number) setNpNumber(number); else setNpSaid(e.message || "Refused.");
    }
  };
  return (
    <div className="os-page">
      <SectionHeader title="Squad" color={D.sky}
        actions={side&&(
          // The side's name leads to its page (§3.5: "one page, from any side's name"): results and season.
          <button type="button" onClick={()=>onOpenTeam(side, team)} className="pressBtn os-state" data-testid="squad-team-page"
            style={{minHeight:"44px",padding:`0 ${T.space.lg}`,borderRadius:T.radius.pill,border:`1px solid ${T.line.strong}`,background:"transparent",cursor:"pointer",
              ...T.role.control,fontWeight:600,color:T.content.primary}}>
            {team} team page <span aria-hidden="true">›</span>
          </button>
        )}/>
      <div style={{display:"grid",gap:T.space.lg}}>
        {/* The school's sides, his own first, each with its season's record and its live match (Stitch slice 30). */}
        {signedIn()&&onOpenTeam&&loadSchool&&<SidesList key={loadSchool} role={role} school={loadSchool} players={PLAYERS} held={mine} onOpenTeam={onOpenTeam}/>}
        <SideSwitch teams={teams} mine={mine} team={team} onChoose={(t)=>{ setFollow(null); chooseTeam(t); }}/>
        {/* Nothing is said about the squad until the roster read has answered,
            and a failure, a refusal or an empty answer each says what it is. A
            career read that failed beside a roster that arrived says so once
            above the rows, whose figures then read "—" for that reason and no
            other. An empty side is said in its own words below. */}
        {rosterRead.state!=="ok"&&rosterRead.state!=="empty"&&(PLAYERS.length===0||rosterRead.state==="partial")&&(
          <Card sx={{}}>
            <ReadState testId="squad-read-state" read={rosterRead} onRetry={retryRoster} icon="users"/>
          </Card>
        )}
        {sideEmpty&&(
          <div data-testid="squad-empty" style={{display:"grid",gap:T.space.md}}>
            <p style={{...T.role.body,color:T.content.secondary,margin:0}}>{PLAYERS.length===0&&!addButton?"No player is shown to this account. A side's names are for its coaches, its families and the school's office.":"No players in this side yet"}</p>
            {addButton}
          </div>
        )}
        <div className="os-squad">
          <div style={{display:"grid",gap:T.space.lg,minWidth:0}}>
            {/* Keyed by the side and the fixture: changing either drops the old
                one's state (an open row, its groups, a half-typed answer). The
                rows are the read's under the caller's own policy: a guardian's
                are his own child's. */}
            {team&&!sideEmpty&&(leadOn
              ? <SideWithFixture key={`${team}:${match.id}`} role={role} match={match} upcoming={upcoming} onPickFixture={setPickedFixture}
                  team={team} players={players} mayPick={mayPick} onPickSide={pickSide} mayAnswer={mayAnswer} offline={!online}
                  rowProps={rowProps} addButton={addButton}/>
              : <SideWithoutFixture key={team} players={players} rowProps={rowProps} addButton={addButton} noFixture={!match}/>)}
            {loadOn&&sideLoad.failed&&!sideLoad.rows&&(
              <div style={{display:"flex",gap:"8px",alignItems:"center",flexWrap:"wrap"}}>
                <p data-testid="squad-load-failed" style={{margin:0,fontFamily:D.body,fontSize:"14px",color:D.textMuted}}>The week's load did not load.</p>
                {tryAgain("squad-load-retry", sideLoad.retry)}
              </div>
            )}
            {loadView==="coach-tab"&&<p data-testid="squad-load-elsewhere" style={{margin:0,fontFamily:D.body,fontSize:"14px",color:D.textMuted}}>{SQUAD_LOAD_ELSEWHERE}</p>}
            {loadView==="needs-status"&&(
              <div style={{display:"flex",gap:"8px",alignItems:"center",flexWrap:"wrap"}}>
                <p data-testid="squad-load-needs-status" style={{margin:0,fontFamily:D.body,fontSize:"14px",color:D.textMuted}}>{LOAD_NEEDS_STATUS}</p>
                {statusRead.error&&tryAgain("squad-status-retry", retryStatus)}
              </div>
            )}
            {anyChip&&<div style={{display:"grid",gap:"4px"}}>
              <LoadSentence testid="squad-load-sentence"/>
              {(!online||sideLoad.failed)&&sideLoad.at!=null&&<p data-testid="squad-load-asat" style={{margin:0,fontFamily:D.body,fontSize:"14px",color:D.textMuted}}>The last read, at {clockWords(sideLoad.at)}.</p>}
            </div>}
            {team&&!sideEmpty&&<RecordLoad key={`load:${team}`} role={role} players={players}/>}
            {/* At a desk the office's leavers sit under the list, and the side's own business under them (slice 28). */}
            {desk&&<div style={{display:"grid",gap:T.space.xl,minWidth:0}}>{leaving}{business}</div>}
          </div>
          {desk ? deskAside : <div style={{display:"grid",gap:T.space.xl,alignContent:"start",minWidth:0}}>{business}{leaving}</div>}
        </div>
      </div>
      {addModal&&(
        <Modal title="Add a player" width="600px" onClose={()=>{setAddModal(false);setNpSaid("");}}>
          {/* A live preview of his row: his name, his side and age band, and
              his role in the words his row will use (slice 20), fed straight
              from the form state, so what the office sees while typing is
              what the list will say the moment it saves. */}
          <div data-testid="add-player-preview" style={{display:"flex",alignItems:"center",gap:"12px",padding:"12px",marginBottom:"18px",
            background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`}}>
            <Avatar name={np.fullName||"?"} size={44} color={roleColor(np.playingRole)}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontFamily:D.body,fontSize:"13px",fontWeight:600,color:D.textPrimary,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                {np.fullName.trim()||"His name, as it will appear"}
              </div>
              <div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted,marginTop:"2px"}}>
                {teamLabel(npTeam)}
                {npAge!=null&&` · ${npAge}y (${npBand})`}
                {/* His role in words, as his row will say it (slice 20). */}
                {` · ${roleWords({ role: np.playingRole, batHand: np.battingStyle,
                  bowlArm: showBowling ? np.bowlingArm : null, bowlStyle: showBowling ? np.bowlingStyle : null }) ?? np.playingRole}`}
              </div>
            </div>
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
              {npNumbers.data&&(
                <NumberFields value={np} onChange={setNp} kept={npNumbers.data.kept===true}
                              words="Identity number (an SA ID gives the date above)" testid="add-player-number"/>
              )}
              {npDob&&npDob.ok===false&&(
                <div data-testid="add-player-dob-note" role="alert" style={{fontFamily:D.body,fontSize:"12px",
                  color:textOn(D.rose),marginTop:"-8px",marginBottom:"12px"}}>
                  {npDob.words}
                </div>
              )}
              {npDob&&npDob.ok&&npDob.fromNumber&&(
                <div data-testid="add-player-dob-note" style={{fontFamily:D.body,fontSize:"12px",
                  color:D.textMuted,marginTop:"-8px",marginBottom:"12px"}}>
                  Born <b style={{color:D.textSecondary}}>{humanDob(npDob.born)}</b>, read from the ID number.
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

          <NumberSaid said={npNumber} school={np.schoolId || addSchools[0]?.id}/>
          {npSame&&<SameName said={npSame} onDifferent={()=>addPlayer(true)}/>}
          {npSaid&&<div role="alert" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginBottom:"8px"}}>{npSaid}</div>}
          <div style={{display:"flex",gap:"8px",justifyContent:"flex-end",marginTop:"8px"}}>
            <Btn variant="ghost" onClick={()=>{setAddModal(false);setNpSaid("");setNpSame(null);}}>Cancel</Btn>
            <Btn onClick={()=>addPlayer()} disabled={np.fullName.trim().length<2 || !npDob?.ok}>Add a player</Btn>
          </div>
        </Modal>
      )}
      {added&&(
        <Modal title="Add his parent now?" onClose={notNow}>
          <p data-testid="add-parent-ask" style={{...T.role.body,color:D.textPrimary,margin:"0 0 8px",overflowWrap:"anywhere"}}>
            {added.name} is on your list{added.team?`, in ${teamLabel(added.team)}`:""}.
          </p>
          <p style={{...T.role.body,fontSize:"14px",color:D.textSecondary,margin:"0 0 16px"}}>
            You can put a parent's email address on the family list. Listing does not link anybody: the parent still signs in with that address, and is matched to him then.
          </p>
          <div style={{display:"flex",gap:"8px",justifyContent:"flex-end",flexWrap:"wrap"}}>
            <Btn variant="ghost" data-testid="add-parent-later" onClick={notNow}>Not now</Btn>
            <Btn data-testid="add-parent-now" onClick={()=>{ requestFamilyRow(added); setAdded(null); onNav("staff"); }}>Add his parent</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

export { SquadView };
