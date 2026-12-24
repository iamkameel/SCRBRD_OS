
import { useEffect, useState } from "react";
import { heldRoles, holdsAsHeld, holdsForPlayer, ownRecordsOf } from "../lib/held.js";
import { PLAYING_ROLES, showsRankings } from "../lib/seasonAwards.js";
import { D, T } from "../design/tokens.js";
import { Avatar, Badge, Btn, Card, EmptyState, Modal, RadarChart, ReadState, SectionHeader } from "../ui/primitives.jsx";
import { useLive, useNotes, useRatings, useSkills, useBoyRead } from "../lib/live.js";
import { recordAssessment, writeNote, writeWords, NOTE_ADJUSTMENT_LIMIT } from "../lib/development.js";
import { TREE, DISCIPLINES, ANCHOR_POINTS, anchorFor, SCALE_MIN, SCALE_MAX } from "@scrbrd/scoring";
import { signedIn } from "../lib/api.js";
import { MIN_RADAR_AXES, RUBRIC_MAX, SKILL_CATEGORIES, overallOf } from "../lib/radar.js";
import { OverallRadar, SKILL_COLORS } from "../ui/overallRadar.jsx";
import { focusAreas } from "../lib/focusAreas.js";
import { readState, readStateFor } from "../lib/readState.js";
import { pointsFor, standingPoint, savedTargets, openTargetOn, shortDate, skillsList } from "../lib/assessmentHistory.js";
import { Strip, TargetLine, DotSheet, TargetModal, SincePanel, CoachingPoints, PointModal } from "./skills/History.jsx";
import { clearHanded, handedToSkills, pointerOfScore } from "../lib/coachingPoint.js";

/**
 * The anchor sentence for a value, and whether anybody has approved it.
 *
 * Rounds DOWN to the nearest anchor point: a 14 is "at least a 12", not
 * "nearly a 16". Rounding up would describe the player as better than the
 * coach just said he was.
 */
function anchorText(skill, value) {
  const a = anchorFor(skill);
  if (!a || !Number.isFinite(value)) return null;
  const pt = [...ANCHOR_POINTS].reverse().find((p) => value >= p) ?? ANCHOR_POINTS[0];
  return { text: a.points[pt], point: pt, status: a.status };
}

/**
 * One attribute: a value, and what that value is supposed to mean.
 *
 * The anchor is shown WHILE RATING rather than in a handbook nobody opens. Two
 * coaches who never read the same sentence produce drift, and drift is
 * indistinguishable from a player changing — which is the whole reason the
 * rubric exists.
 *
 * A DRAFT anchor says so, in the loudest way a small label can. It has been
 * written to be argued with and no coach has approved it; somebody calibrating
 * against it silently is the exact failure the drafts were kept separate to
 * avoid.
 */
function AttributeRow({ group, attr, value, current, onChange }) {
  const skill = `${group}.${attr}`;
  const shown = value === "" || value == null ? current : Number(value);
  const a = anchorText(skill, shown);
  const label = attr.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
  return (
    <div style={{padding:"10px 0",borderBottom:`1px solid ${D.border}`}}>
      <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
        <div style={{flex:1,fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{label}</div>
        {current!=null&&(
          <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>was {current}</span>
        )}
        <input type="range" min={SCALE_MIN} max={SCALE_MAX} step={1}
          value={shown ?? SCALE_MIN}
          onChange={(e)=>onChange(Number(e.target.value))}
          aria-label={`${label}, 1 to 20`}
          style={{width:"140px",accentColor:D.violet}}/>
        <div style={{width:"26px",textAlign:"right",fontFamily:D.mono,fontSize:"14px",fontWeight:700,
                     color:value===""||value==null?D.textMuted:D.textPrimary}}>
          {value===""||value==null?"—":value}
        </div>
      </div>
      {a&&(
        <div style={{display:"flex",gap:"7px",alignItems:"flex-start",marginTop:"5px"}}>
          <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,flexShrink:0,paddingTop:"1px"}}>{a.point}+</span>
          {a.status==="draft"&&<Badge color={D.amber}>draft</Badge>}
          <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,lineHeight:1.4}}>{a.text}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Every player's four groups and overall, for staff, on the Overall tab.
 *
 * The players are the ones the list beside it already holds, in its order
 * (assessed first, then the rest): nothing is re-read and nothing is sorted
 * by a figure. A name opens that player's radar above. A boy nobody has
 * assessed says so, never a row of zeros. A table, so a screen reader reads
 * each figure with its group and its player.
 */
function EveryPlayer({ players, matrix, selId, onPick }) {
  const th = { fontFamily: D.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.06em", color: D.textMuted,
               textAlign: "right", padding: "8px 10px", borderBottom: `1px solid ${D.border}`, whiteSpace: "nowrap" };
  const td = { fontFamily: D.mono, fontSize: "13px", color: D.textPrimary, textAlign: "right", padding: "0 10px",
               borderBottom: `1px solid ${D.border}` };
  return (
    <Card sx={{ padding: "16px", marginBottom: "14px" }} data-testid="skills-overall-all">
      <div style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", marginBottom: "4px" }}>
        EVERY PLAYER · COACHING STAFF
      </div>
      <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted, marginBottom: "10px", lineHeight: 1.5 }}>
        The mean of each group, out of {RUBRIC_MAX}, in the order of the list. Choose a name to see his radar.
      </div>
      <div style={{ overflowX: "auto", maxWidth: "100%" }}>
        <table style={{ width: "100%", minWidth: "460px", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th scope="col" style={{ ...th, textAlign: "left" }}>PLAYER</th>
              {SKILL_CATEGORIES.map((c) => (
                <th key={c} scope="col" style={th}>
                  <span aria-hidden="true" style={{ display: "inline-block", width: "8px", height: "8px", borderRadius: "50%", background: SKILL_COLORS[c], marginRight: "5px" }}/>
                  {c.toUpperCase()}
                </th>
              ))}
              <th scope="col" style={th}>OVERALL</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => {
              const o = overallOf(matrix[p.id]);
              const on = p.id === selId;
              return (
                <tr key={p.id} data-testid={`overall-row-${p.id}`} style={{ background: on ? D.violet + "12" : "transparent" }}>
                  <th scope="row" style={{ ...td, fontFamily: D.body, textAlign: "left", padding: 0, fontWeight: 400 }}>
                    <button type="button" onClick={() => onPick(p.id)} className="pressBtn" aria-current={on ? "true" : undefined}
                      style={{ minHeight: "44px", width: "100%", padding: "0 10px", textAlign: "left", background: "none", border: "none",
                               cursor: "pointer", fontFamily: D.body, fontSize: "12px", fontWeight: on ? 600 : 400, color: D.textPrimary }}>
                      {p.name}
                    </button>
                  </th>
                  {o.overall == null ? (
                    <td colSpan={SKILL_CATEGORIES.length + 1} style={{ ...td, fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>Not assessed yet</td>
                  ) : (
                    <>
                      {o.axes.map((a) => (
                        <td key={a.key} style={{ ...td, color: a.value == null ? D.textMuted : D.textPrimary }}>
                          {a.value == null ? <span style={{ fontFamily: D.body, fontSize: "12px" }}>Not rated</span> : a.value.toFixed(1)}
                        </td>
                      ))}
                      <td style={{ ...td, fontWeight: 700 }}>{o.overall.toFixed(1)}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ══════════════════════════════════════════════════════
//  SKILLS MATRIX VIEW
// ══════════════════════════════════════════════════════
/**
 * `child` ({ id, name }): the parent's view, on her own child's file (Kameel,
 * 24 Dec 2026; db/207). What he sees, about him alone, worded for her ("his
 * coach"): no list, no page heading (the row she opened says it), and nothing
 * a staff role of hers would add. Her notes, points and pencils are the staff
 * screen's.
 */
function SkillsView({ role, child = null }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  // Bumped after a write so the numbers on screen catch up. A save that leaves
  // the old figure showing reads exactly like a save that failed, and is how
  // somebody comes to save the same thing twice.
  const [nonce, setNonce]         = useState(0);
  const playersRead = useLive("players", role, nonce);
  const { rows: PLAYERS, loading, error } = playersRead;
  // The skills read keeps its own state (audit R15). It used to return the
  // pivot alone, so a read that failed drew as "no assessments" and a slow one
  // as nothing. Retry bumps `nonce`, which re-runs every read on this screen
  // with the same role and params: it cannot widen the scope.
  const skillsRead = useSkills(role, nonce);
  const SKILLS_MATRIX = skillsRead.skills;
  const retry = () => setNonce(n => n + 1);
  // The rating: the coach's anchor, the ball log's answer, and the gap. Read
  // separately because it is a different question from "what did the coach
  // say" — it is that answer argued with.
  const ratingsRead = useRatings(role, nonce);
  const { ratings } = ratingsRead;
  // The selected PLAYER ID, not the player row — see FieldsView for the same
  // change and the same reason: a row captured at first render belongs to a
  // list that no longer exists once the server answers.
  // Opened from the coach's drawer (GA-I27 slice 2): on the boy the card is
  // about, and, from "Make a coaching point of this", with its pointer.
  // Handed for this one opening and taken once drawn.
  const [arrived] = useState(() => (child ? null : handedToSkills()));
  useEffect(() => { if (!child) clearHanded(); }, []);  // eslint-disable-line react-hooks/exhaustive-deps -- once, on opening
  const [selId, setSelId]         = useState(arrived?.playerId ?? null);
  const [pointing, setPointing]   = useState(arrived?.pointer ?? null);   // a pointer, the field open
  const [category, setCategory]   = useState("technical");
  // Default to the first player who HAS an assessment, not the first player.
  // The list on the left is filtered to assessed players; defaulting to
  // PLAYERS[0] meant the screen opened on somebody who is not in that list and
  // greeted every coach with "no assessment available" while assessed players
  // sat beside it. Falls back to the first player when nobody is assessed,
  // which is the state the empty message is actually for.
  // Only the boys whose scores this reader may ask for are listed. A coach's
  // side-wide assignment reaches every boy on his side; a pupil's own-record
  // assignment names him alone, so the side's players read (which he holds,
  // through `player`, for the team sheet) does not put a team-mate on his
  // Skills screen, not even as "Not assessed yet" (GA-I26a §4.4: "the
  // pupil's Skills screen lists him alone"; STEP4: no team-mate's ratings).
  // Presentation only: every read below is authorised again by the server.
  const skillsAnswered = !signedIn() || (skillsRead.live && !skillsRead.disabled);
  const { readable, assessed, listed } = skillsList(PLAYERS, SKILLS_MATRIX,
    (id) => holdsForPlayer(role, "player.development.read", id) && (!child || id === child.id), skillsAnswered);
  // Players with no assessment are listed too, after the assessed ones, and
  // say so: a coach looking for who still has to be assessed would otherwise
  // have to know to look for people who are not on the screen. Only once the
  // skills read has answered: while it is coming, or after it failed, whether
  // anybody is assessed is not known, and the detail pane says which.
  const selPlayer = readable.find(p => p.id === selId) ?? assessed[0] ?? readable[0];
  const skills = selPlayer ? SKILLS_MATRIX[selPlayer.id] : null;
  // Writing needs a session: the demo (nobody signed in, a role picked to look
  // around) reads the seeded matrix and offers no write it cannot make — the
  // save would reach the API with no token and fail (missing_token).
  const canEdit = !child && signedIn() && holdsAsHeld(role,"player.development.write");
  // The rubric's order (technical, mental, tactical, physical), whatever order
  // the rows arrived in; a group outside it keeps its place after them.
  const rubricAt = (c) => { const i = SKILL_CATEGORIES.indexOf(c); return i < 0 ? SKILL_CATEGORIES.length : i; };
  const cats = skills ? Object.keys(skills).sort((a,b)=>rubricAt(a)-rubricAt(b)) : [];
  // "overall" is the fifth tab (Kameel, 6 Nov): the four groups on one radar.
  // A group this boy has no rating in is not a tab of his, so a tab chosen on
  // another boy falls back to his first rather than drawing nothing.
  const tab = category === "overall" || cats.includes(category) ? category : (cats[0] ?? "overall");
  // What the skills read says about THIS player: reading, could not read, may
  // not read, or read and nothing for him (not assessed yet).
  const mayReadSkills = holdsAsHeld(role, "player.development.read");
  const detailRead = readStateFor(skillsRead, skills ? [skills] : [], { what: "skills assessments", mayRead: mayReadSkills });
  // Technical / mental / tactical / physical: the colours are ui/overallRadar.jsx's,
  // so the Overall radar's dots and these tabs agree.
  // Every player's four groups side by side, on the Overall tab, for staff
  // only: never for a pupil or a parent, who see their own boy's radar and no
  // team-mate's (recognition R5b, D23, A15). The same gate the rankings use,
  // read from the roles held; in the demo, from the persona picked. The rows
  // are the ones this screen already reads, in the player list's order.
  const held = heldRoles();
  const seesEveryone = !child && mayReadSkills && (held.length ? showsRankings(held) : !PLAYING_ROLES.includes(role));

  // The 1-20 scale, banded as the rubric bands it: 1-5 poor, 6-10 average,
  // 11-15 good, 16-20 excellent. Kept in step with BANDS_OF_SCALE in
  // packages/scoring/src/rubric.mjs.
  const progressColorForScore = v => v>=16?D.emerald:v>=11?D.sky:v>=6?D.amber:D.rose;
  const BATTING_OR_BOWLING = ["batting", "bowling"];
  const rating = selPlayer ? ratings[selPlayer.id] : null;
  // Notes are read on their own capability, narrower than the ratings above.
  // A reader without it gets an empty list and the section does not appear —
  // which is the correct thing for it to do rather than an empty panel that
  // implies nothing has been written.
  const notesRead = useNotes(role, selPlayer?.id, nonce, !child);
  const { notes } = notesRead;
  // GA-I26a: the history, the targets and "since the last look" are reads of
  // ONE boy, made only when there is one and the reader may read his scores.
  // Staff-tier words (the coach's name, the coaching points on a score) go to
  // a reader who holds player.note.read; the boy himself holds the scores and
  // not that, and is spoken to as "you" and "your coach".
  const staffView = !child && holdsAsHeld(role, "player.note.read");
  // The boy reading his own record (his Skills door on Me): the same screen,
  // spoken to him. Nothing is read differently; only the words change.
  const selfView = !child && !staffView && !!selPlayer && ownRecordsOf().has(selPlayer.id);
  // Held for THIS boy: a pupil's own-record assignment reaches him alone, so a
  // team-mate tapped in the list is never asked for (and never logged against).
  // The coaching points are drawn only in a strip's dot sheet, so they are read
  // only where the strip is: a principal (notes, not scores) is not sent them.
  const mayReadHistory = holdsForPlayer(role, "player.development.read", selPlayer?.id);
  const histRead = useBoyRead("skills_history", role, selPlayer?.id, nonce, mayReadHistory);
  const targetsRead = useBoyRead("targets", role, selPlayer?.id, nonce, mayReadHistory);
  const sinceRead = useBoyRead("development_since", role, selPlayer?.id, nonce, mayReadHistory);
  const mayReadPoints = !child && mayReadHistory && holdsForPlayer(role, "player.note.read", selPlayer?.id);
  const pointsRead = useBoyRead("coaching_points", role, selPlayer?.id, nonce, mayReadPoints);
  // Who may make a point (GA-I27 §5.3; db/104 coaching_point_write): a writer
  // of his scores who also writes notes, the coach. The assistant coach and
  // the director read points and do not make them (GA-I26a §7.1 item 4); a
  // note writer may withdraw one (note_withdraw, §7.1 item 6).
  const mayPoint = canEdit && mayReadPoints && holdsAsHeld(role, "player.note.write");
  const mayWithdrawPoint = signedIn() && mayReadPoints && holdsAsHeld(role, "player.note.write");
  const [openDot, setOpenDot]     = useState(null);   // a point from the history
  const [targeting, setTargeting] = useState(null);   // { category, metric }
  const [assessing, setAssessing] = useState(false);
  const [draft, setDraft]         = useState({});   // { "group.attr": 1..20 }
  const [noteText, setNoteText]   = useState("");
  const [noteDisc, setNoteDisc]   = useState("");
  const [noteAdj, setNoteAdj]     = useState("");
  const [noting, setNoting]       = useState(false);
  const [busy, setBusy]           = useState(false);
  const [writeError, setWriteError] = useState(null);

  if (!selPlayer) return (
    <div className={child?undefined:"os-page"}>
      {!child&&<SectionHeader title="Skills Matrix" sub="Player development tracking & assessment" color={D.violet}/>}
      <EmptyState loading={loading} error={error} status={playersRead.status} disabled={playersRead.disabled}
        what="the players in your scope" onRetry={retry} icon="target" message={child?"His skills could not be read.":"No players are in scope for you."} />
    </div>
  );

  return (
    <div className={child?undefined:"os-page"} data-testid={child?"skills-child":selfView?"skills-self":undefined}>
      {!child&&<SectionHeader title={selfView?"Your skills":"Skills Matrix"}
        sub={selfView?"Every score your coach has given you, with its date":"Player development tracking & assessment"} color={D.violet}
        actions={canEdit&&<Btn size="sm" onClick={()=>{setWriteError(null);setAssessing(true);}}>Run an assessment</Btn>}/>}
      <div style={{display:"grid",gridTemplateColumns:child?"minmax(0,1fr)":"var(--g-side-l,220px 1fr)",gap:"16px",alignItems:"start"}}>
        {/* Player list */}
        {!child&&<Card sx={{padding:"0"}}>
          <div style={{padding:"12px 14px",borderBottom:`1px solid ${D.border}`}}>
            <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em"}}>{selfView?"YOU":"SELECT PLAYER"}</div>
          </div>
          <div style={{maxHeight:"calc(100vh - 200px)",overflowY:"auto"}}>
            {listed.map(p=>{
              const s=SKILLS_MATRIX[p.id];
              // No assessment is not a zero: no figure is made for him.
              // The same overall as the Overall tab's: the mean of the groups.
              const overall=s?(v=>v==null?null:Math.round(v))(overallOf(s).overall):null;
              return (
                <button key={p.id} onClick={()=>setSelId(p.id)} className="pressBtn" style={{
                  padding:"10px 14px",display:"flex",alignItems:"center",gap:"9px",
                  background:selPlayer.id===p.id?D.violet+"12":"transparent",
                  border:`1px solid ${selPlayer.id===p.id?D.violet+"33":"transparent"}`,
                  borderRadius:D.md,margin:"1px 5px",width:"calc(100% - 10px)",cursor:"pointer",
                }}>
                  <Avatar name={p.name} size={32} color={selPlayer.id===p.id?D.violet:D.textMuted}/>
                  <div style={{flex:1,textAlign:"left"}}>
                    <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:selPlayer.id===p.id?600:400,color:selPlayer.id===p.id?D.textPrimary:D.textSecondary}}>{p.name.split(" ").pop()}</div>
                    <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{p.team}</div>
                    {!s&&<div data-testid={`unassessed-${p.id}`} style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Not assessed yet</div>}
                  </div>
                  {overall!=null&&(
                  <div style={{textAlign:"center"}}>
                    <div style={{fontFamily:D.mono,fontSize:"13px",fontWeight:700,color:progressColorForScore(overall)}}>{overall}</div>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>OVR</div>
                  </div>
                  )}
                </button>
              );
            })}
          </div>
        </Card>}

        {/* Skills detail */}
        <div>
          {/* Header */}
          {!child&&<Card sx={{padding:"16px",marginBottom:"14px"}}>
            <div style={{display:"flex",alignItems:"center",gap:"14px"}}>
              <Avatar name={selPlayer.name} size={52} color={D.violet}/>
              <div style={{flex:1}}>
                <div style={{fontFamily:D.head,fontSize:"16px",fontWeight:700,color:D.textPrimary}}>{selPlayer.name}</div>
                <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"8px"}}>{selPlayer.team} · {selPlayer.role} · {selPlayer.batHand}HB</div>
                <div style={{display:"flex",gap:"6px"}}>
                  <Badge color={D.sky}>{selPlayer.role}</Badge>
                </div>
              </div>
              {skills&&(
                <div style={{display:"flex",gap:"10px"}}>
                  {Object.entries(skills).map(([cat,data])=>{
                    const avg=Math.round(Object.values(data).reduce((a,b)=>a+b,0)/Object.values(data).length);
                    return (
                      <div key={cat} style={{textAlign:"center"}}>
                        <div style={{fontFamily:D.mono,fontSize:"18px",fontWeight:700,color:SKILL_COLORS[cat]||D.indigo}}>{avg}</div>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,textTransform:"capitalize"}}>{cat}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>}

          {/* ── The rating: what was said, what the log says, the gap ──
              Both halves are always shown. A single adjusted number cannot
              answer the question a coach asks first, in front of a parent,
              which is what moved it. */}
          {readState(ratingsRead,{what:"the rating"}).state==="failed"&&(
            <Card sx={{marginBottom:"14px"}}><ReadState compact testId="rating-read-state" read={readState(ratingsRead,{what:"the rating"})} onRetry={retry}/></Card>
          )}
          {rating&&(BATTING_OR_BOWLING.some(d=>rating[d]?.value!=null))&&(
            <Card sx={{padding:"16px",marginBottom:"14px"}}>
              <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"12px"}}>RATING</div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:"14px"}}>
                {BATTING_OR_BOWLING.filter(d=>rating[d]?.value!=null).map(d=>{
                  const r=rating[d];
                  const drift=r.drift;
                  // roseText, not rose: this is TEXT. The design suite greps
                  // source for the fill accents used directly as a text colour
                  // and cannot see one laundered through a variable, so the
                  // contrast rule is kept here by hand. emerald passes as text
                  // at these sizes; rose does not.
                  const driftColor=drift==null||drift===0?D.textMuted:drift>0?D.emerald:D.roseText;
                  return (
                    <div key={d} style={{border:`1px solid ${D.border}`,borderRadius:D.md,padding:"12px"}}>
                      <div style={{display:"flex",alignItems:"baseline",gap:"8px",marginBottom:"8px"}}>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,textTransform:"capitalize"}}>{d}</div>
                        <div style={{fontFamily:D.mono,fontSize:"22px",fontWeight:700,color:progressColorForScore(r.value)}}>{r.value}</div>
                        <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>/ {SCALE_MAX}</div>
                        {drift!=null&&drift!==0&&(
                          <div style={{fontFamily:D.mono,fontSize:"12px",fontWeight:600,color:driftColor}}>
                            {drift>0?"▲":"▼"}{Math.abs(drift)}
                          </div>
                        )}
                      </div>
                      <div style={{display:"flex",gap:"14px",marginBottom:"8px"}}>
                        <div>
                          <div style={{fontFamily:D.mono,fontSize:"13px",fontWeight:600,color:D.textSecondary}}>{r.coach??"—"}</div>
                          <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>COACH</div>
                        </div>
                        <div>
                          <div style={{fontFamily:D.mono,fontSize:"13px",fontWeight:600,color:D.textSecondary}}>{r.performance??"—"}</div>
                          <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>MATCH DATA</div>
                        </div>
                        <div>
                          <div style={{fontFamily:D.mono,fontSize:"13px",fontWeight:600,color:D.textSecondary}}>{r.sample||0}</div>
                          <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>DELIVERIES</div>
                        </div>
                      </div>
                      {/* Said in words as well as numbers. The explanation is
                          composed on the server so every reader is told the
                          same thing. */}
                      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,lineHeight:1.45}}>{r.explanation}</div>
                      {r.anchoredOn&&(
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"6px"}}>
                          Rated {shortDate(r.anchoredOn)} · from {r.attributes} skill{r.attributes===1?"":"s"}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* ── A coach's own writing ────────────────────────────
              Narrower than everything above it: the pupil reads his own
              attribute scores and never this. Shown only to a reader whose
              capability returned rows at all. */}
          {readState(notesRead,{what:"the development notes"}).state==="failed"&&(
            <Card sx={{marginBottom:"14px"}}><ReadState compact testId="notes-read-state" read={readState(notesRead,{what:"the development notes"})} onRetry={retry}/></Card>
          )}
          {(notes.length>0||canEdit)&&(
            <Card sx={{padding:"16px",marginBottom:"14px"}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"12px"}}>
                <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em"}}>
                  DEVELOPMENT NOTES · COACHING STAFF ONLY
                </div>
                {canEdit&&<Btn size="sm" onClick={()=>{setWriteError(null);setNoting(true);}}>Add a note</Btn>}
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
                {notes.map(n=>(
                  <div key={n.id} style={{borderLeft:`2px solid ${n.adjustment?(n.adjustment>0?D.emerald:D.rose):D.border}`,paddingLeft:"12px"}}>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,lineHeight:1.5}}>{n.body}</div>
                    <div style={{display:"flex",alignItems:"center",gap:"8px",marginTop:"5px"}}>
                      <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>
                        {n.author||"—"} · {n.observedOn}{n.revised?" · REVISED":""}
                      </span>
                      {/* The signal, stated. The prose is never parsed: if a
                          note moved a rating, it says so here because the
                          coach said so, not because anything read the words. */}
                      {n.adjustment!=null&&(
                        <Badge color={n.adjustment>0?D.emerald:D.rose}>
                          {n.discipline} {n.adjustment>0?"+":""}{n.adjustment}
                        </Badge>
                      )}
                      {n.adjustment==null&&n.discipline&&(
                        <Badge color={D.textMuted}>{n.discipline}</Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* ── Writing one ────────────────────────────────────
              Every endpoint behind these has existed and been tested for
              several commits; nothing called them. A coach could read a
              rating, its drift and the notes behind it, and record none of it.
              */}
          {assessing&&(
            <Modal title={`Assessment — ${selPlayer.name}`} width="640px"
                   onClose={()=>{setAssessing(false);setDraft({});}}>
              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"12px",lineHeight:1.5}}>
                Rate only what you watched. Anything left untouched keeps the score it already
                has — a partial assessment is the normal case, not an incomplete one.
              </div>
              {Object.entries(TREE).map(([group,attrs])=>(
                <div key={group} style={{marginBottom:"16px"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.08em",
                               color:SKILL_COLORS[group]||D.indigo,textTransform:"uppercase",marginBottom:"4px"}}>{group}</div>
                  {attrs.map(attr=>(
                    <AttributeRow key={attr} group={group} attr={attr}
                      value={draft[`${group}.${attr}`] ?? ""}
                      current={skills?.[group]?.[attr] ?? null}
                      onChange={(v)=>setDraft(d=>({...d,[`${group}.${attr}`]:v}))}/>
                  ))}
                </div>
              ))}
              {writeError&&(
                <div style={{fontFamily:D.mono,fontSize:"12px",color:D.roseText,marginBottom:"10px"}}>{writeError}</div>
              )}
              <div style={{display:"flex",gap:"8px",alignItems:"center"}}>
                <Btn size="sm" disabled={busy||!Object.keys(draft).length} onClick={async()=>{
                  setBusy(true); setWriteError(null);
                  try {
                    const scores={};
                    for (const [k,v] of Object.entries(draft)) {
                      const [g,a]=k.split("."); (scores[g] ??= {})[a]=v;
                    }
                    await recordAssessment(selPlayer.id, scores);
                    setAssessing(false); setDraft({}); setNonce(n=>n+1);
                  } catch(e){ setWriteError(writeWords(e)); }
                  finally { setBusy(false); }
                }}>{busy?"Saving…":`Save ${Object.keys(draft).length} rating${Object.keys(draft).length===1?"":"s"}`}</Btn>
                <button onClick={()=>{setAssessing(false);setDraft({});}} className="pressBtn"
                  style={{background:"none",border:"none",cursor:"pointer",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Cancel</button>
              </div>
            </Modal>
          )}

          {noting&&(
            <Modal title={`Development note — ${selPlayer.name}`}
                   onClose={()=>{setNoting(false);setNoteText("");setNoteDisc("");setNoteAdj("");}}>
              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"12px",lineHeight:1.5}}>
                Coaching staff and leadership only. Not visible to the player or their parent.
              </div>
              <textarea value={noteText} onChange={(e)=>setNoteText(e.target.value)} rows={5}
                aria-label="Note"
                placeholder="What you saw, and what you plan to do about it."
                style={{width:"100%",padding:"10px",borderRadius:D.md,background:D.surf2,
                        border:`1px solid ${D.border}`,color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize,resize:"vertical"}}/>
              {/* The signal, stated. Nothing reads the prose, so a note that is
                  meant to move a rating has to say which discipline and by how
                  much — and the form says that out loud rather than letting a
                  coach assume the words did it. */}
              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,margin:"12px 0 6px",lineHeight:1.5}}>
                Optional. Nothing reads the text — if this note should move a rating, say which and by how much.
              </div>
              <div style={{display:"flex",gap:"8px",alignItems:"center"}}>
                <select value={noteDisc} onChange={(e)=>setNoteDisc(e.target.value)} aria-label="Discipline"
                  style={{padding:"7px 10px",borderRadius:D.md,background:D.surf2,border:`1px solid ${D.border}`,
                          color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize}}>
                  <option value="">No effect on a rating</option>
                  {Object.keys(DISCIPLINES).map(d=><option key={d} value={d}>{d}</option>)}
                </select>
                <select value={noteAdj} onChange={(e)=>setNoteAdj(e.target.value)} aria-label="Adjustment"
                  disabled={!noteDisc}
                  style={{padding:"7px 10px",borderRadius:D.md,background:D.surf2,border:`1px solid ${D.border}`,
                          color:D.textPrimary,fontFamily:D.body,fontSize:T.role.control.fontSize}}>
                  <option value="">—</option>
                  {Array.from({length:NOTE_ADJUSTMENT_LIMIT*2+1},(_,i)=>i-NOTE_ADJUSTMENT_LIMIT)
                    .filter(v=>v!==0).map(v=><option key={v} value={v}>{v>0?`+${v}`:v}</option>)}
                </select>
              </div>
              {writeError&&(
                <div style={{fontFamily:D.mono,fontSize:"12px",color:D.roseText,margin:"10px 0"}}>{writeError}</div>
              )}
              <div style={{display:"flex",gap:"8px",alignItems:"center",marginTop:"14px"}}>
                <Btn size="sm" disabled={busy||!noteText.trim()} onClick={async()=>{
                  setBusy(true); setWriteError(null);
                  try {
                    await writeNote(selPlayer.id,{body:noteText,aboutDiscipline:noteDisc||null,adjustment:noteAdj});
                    setNoting(false); setNoteText(""); setNoteDisc(""); setNoteAdj(""); setNonce(n=>n+1);
                  } catch(e){ setWriteError(writeWords(e)); }
                  finally { setBusy(false); }
                }}>{busy?"Saving…":"Save note"}</Btn>
                <button onClick={()=>{setNoting(false);setNoteText("");}} className="pressBtn"
                  style={{background:"none",border:"none",cursor:"pointer",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Cancel</button>
              </div>
            </Modal>
          )}

          {openDot&&(
            <DotSheet point={openDot} staff={staffView} self={!child} canWrite={canEdit} points={pointsRead.rows}
              onClose={()=>setOpenDot(null)} onDone={()=>{setOpenDot(null);setNonce(n=>n+1);}}
              onMakePoint={mayPoint?(pt)=>{setOpenDot(null);setPointing(pointerOfScore(pt,selPlayer.id));}:null}/>
          )}
          {pointing&&mayPoint&&pointing.playerId===selPlayer.id&&(
            <PointModal pointer={pointing} player={selPlayer} now={Date.now()}
              others={PLAYERS.filter(p=>p.id!==selPlayer.id).map(p=>p.name)}
              onClose={()=>setPointing(null)} onDone={()=>{setPointing(null);setNonce(n=>n+1);}}/>
          )}
          {targeting&&(
            <TargetModal role={role} playerId={selPlayer.id} category={targeting.category} metric={targeting.metric}
              stood={standingPoint(pointsFor(histRead.rows,targeting.category,targeting.metric)) ?? {score:skills?.[targeting.category]?.[targeting.metric] ?? null}}
              current={openTargetOn(targetsRead.rows,targeting.category,targeting.metric)}
              onClose={()=>setTargeting(null)} onDone={()=>{setTargeting(null);setNonce(n=>n+1);}}/>
          )}

          {skills?(
            <>
              {/* Each of the three history reads says when it did not answer;
                  a panel that is quietly missing reads as "nothing to say". */}
              {[["the score history",histRead],["the targets",targetsRead],["what has happened since the last look",sinceRead]].map(([what,r])=>
                readState(r,{what}).state==="failed"&&(
                  <Card key={what} sx={{marginBottom:"14px"}}><ReadState compact testId="history-read-state" read={readState(r,{what})} onRetry={retry}/></Card>
                ))}
              {/* ── Since the last look (GA-I26a §4.2): what he attended and
                  what the side ran, a block per discipline. ── */}
              <SincePanel rows={sinceRead.rows} history={histRead.rows} player={child?{...selPlayer,name:child.name}:selPlayer} staff={staffView} self={!staffView&&!child}/>


              {/* Category tabs: five now, so they wrap on a phone rather than push the page sideways. */}
              <div style={{display:"flex",flexWrap:"wrap",gap:"6px",marginBottom:"16px"}}>
                {["overall",...cats].map(c=>(
                  <button key={c} type="button" onClick={()=>setCategory(c)} className="pressBtn" aria-pressed={tab===c}
                    data-testid={`skills-tab-${c}`} style={{
                    minHeight:"44px",padding:"7px 16px",borderRadius:D.pill,cursor:"pointer",
                    border:`1px solid ${tab===c?(SKILL_COLORS[c]||D.textSecondary)+"55":D.border}`,
                    background:tab===c?(SKILL_COLORS[c]||D.textSecondary)+"14":"transparent",
                    fontFamily:D.body,fontSize:"12px",fontWeight:tab===c?600:400,
                    color:tab===c?D.textPrimary:D.textMuted,textTransform:"capitalize",
                  }}>{c}</button>
                ))}
              </div>

              {tab==="overall"&&(
                <>
                  <Card sx={{padding:"16px",marginBottom:"14px"}} data-testid="skills-overall">
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"12px"}}>OVERALL · {selPlayer.name}</div>
                    <OverallRadar skills={skills}/>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"10px",lineHeight:1.5}}>
                      Each group is the mean of its ratings, on the 1 to 20 scale; the outer ring is {RUBRIC_MAX}. The tabs above have every rating.
                    </div>
                  </Card>
                  {seesEveryone&&<EveryPlayer players={listed} matrix={SKILLS_MATRIX} selId={selPlayer.id} onPick={setSelId}/>}
                </>
              )}

              {tab!=="overall"&&(()=>{ const category=tab; return (
              <div style={{display:"grid",gridTemplateColumns:child?"minmax(0,1fr)":"minmax(0,1fr) minmax(0,240px)",gap:"16px"}}>
                <Card sx={{padding:"16px"}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"14px",textTransform:"capitalize"}}>{category} Skills</div>
                  {Object.entries(skills[category]).map(([skill, val])=>(
                    <div key={skill} style={{marginBottom:"14px"}}>
                      <div style={{display:"flex",justifyContent:"space-between",marginBottom:"5px"}}>
                        <span style={{fontFamily:D.body,fontSize:"12px",fontWeight:500,color:D.textSecondary,textTransform:"capitalize"}}>{skill.replace(/([A-Z])/g," $1")}</span>
                        <div style={{display:"flex",alignItems:"center",gap:"8px"}}>
                          <span style={{fontFamily:D.mono,fontSize:"12px",color:progressColorForScore(val),fontWeight:600}}>{val}</span>
                          <Badge color={progressColorForScore(val)}>{val>=16?"Excellent":val>=11?"Good":val>=6?"Average":"Poor"}</Badge>
                        </div>
                      </div>
                      <div style={{width:"100%",height:"8px",background:T.fill.track,borderRadius:"4px",overflow:"hidden"}}>
                        <div className="skill-bar" style={{height:"100%",width:`${(val/SCALE_MAX)*100}%`,background:`linear-gradient(90deg,${SKILL_COLORS[category]||D.indigo},${progressColorForScore(val)})`,borderRadius:"4px"}}/>
                      </div>
                      {/* The scale ratings are given on, 1 to 20. A target is drawn only where a coach saved one. */}
                      <div data-testid="skill-axis" style={{display:"flex",justifyContent:"space-between",marginTop:"3px"}}>
                        <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>1</span>
                        <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>20</span>
                      </div>
                      {/* The history of this one attribute (GA-I26a §4.1): every
                          score, dated and signed, as figures and no verdict. */}
                      {(()=>{
                        const pts=pointsFor(histRead.rows,category,skill);
                        const tgt=openTargetOn(targetsRead.rows,category,skill);
                        return (
                          <div data-testid={`history-${category}-${skill}`}>
                            {pts.length>0&&(
                              <Strip points={pts} staff={staffView} self={!child} color={progressColorForScore(val)} target={tgt}
                                label={skill.replace(/([A-Z])/g," $1").toLowerCase()} onOpen={setOpenDot}/>
                            )}
                            {tgt&&<TargetLine target={tgt}/>}
                            {canEdit&&(
                              <button type="button" data-testid={`set-target-${skill}`} className="pressBtn"
                                onClick={()=>setTargeting({category,metric:skill})}
                                style={{minHeight:"44px",minWidth:"44px",padding:"0 14px",marginTop:"2px",borderRadius:D.pill,cursor:"pointer",
                                  border:`1px solid ${D.border}`,background:"transparent",color:D.textSecondary,fontFamily:D.body,fontSize:"12px"}}>
                                {tgt?"Change target":"Set target"}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  ))}
                </Card>
                <div>
                  <Card sx={{padding:"14px",marginBottom:"12px"}}>
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.06em",marginBottom:"10px"}}>RADAR</div>
                    {Object.keys(skills[category]).length>=MIN_RADAR_AXES?(
                      <>
                        <div style={{display:"flex",justifyContent:"center"}}>
                          {/* The outer ring is 20, the top of the rubric: a 20 reaches it. */}
                          <RadarChart data={skills[category]} max={RUBRIC_MAX} color={SKILL_COLORS[category]||D.indigo} size={110}/>
                        </div>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"8px"}}>Outer ring is {RUBRIC_MAX}, the top of the scale.</div>
                      </>
                    ):(
                      /* Assessments are partial by design. Two ratings are a line, not a shape. */
                      <div data-testid="radar-too-few" style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,lineHeight:1.5}}>
                        Rated on fewer than three {category} skills so far, too few for a radar. The bars show what has been rated.
                      </div>
                    )}
                  </Card>
                  <Card sx={{padding:"14px"}} data-testid="focus-areas">
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.06em",marginBottom:"10px"}}>FOCUS AREAS</div>
                    {/* The lowest ratings in this category, as they stand. A
                        target is shown only when a coach has saved one (the
                        `targets` read, GA-I26a); none is made up from the
                        rating. */}
                    {focusAreas(skills[category], savedTargets(targetsRead.rows,category)).map(f=>(
                      <div key={f.skill} data-testid={`focus-${f.skill}`} style={{padding:"7px 0",borderBottom:`1px solid ${D.border}`}}>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,marginBottom:"3px"}}>{f.label}</div>
                        <div style={{display:"flex",alignItems:"center",gap:"6px"}}>
                          <div style={{flex:1,height:"4px",background:T.fill.track,borderRadius:"2px",overflow:"hidden"}}>
                            <div style={{height:"100%",width:`${(f.value/SCALE_MAX)*100}%`,background:D.orange,borderRadius:"2px"}}/>
                          </div>
                          <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textSecondary}}>
                            {f.value} / {SCALE_MAX}{f.target!=null?` → target ${f.target}`:""}
                          </span>
                        </div>
                      </div>
                    ))}
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"8px"}}>
                      Lowest rated in {category}.{Object.keys(savedTargets(targetsRead.rows,category)).length===0&&" No target is set; one appears here when a coach saves it."}
                    </div>
                  </Card>
                </div>
              </div>
              ); })()}
            </>
          ):(
            <Card sx={{padding:"16px",textAlign:"center"}} data-testid="skills-read-state-card">
              {/* Which nothing: still reading, could not read, may not read, or
                  read and there is nothing for him (not assessed yet). Never a
                  radar with no points, never a zero. */}
              <ReadState testId="skills-read-state" onRetry={retry} icon="target" read={detailRead}/>
              {canEdit&&detailRead.state==="unassessed"&&(
                <div style={{marginTop:"14px"}}><Btn size="sm" variant="secondary" onClick={()=>{setWriteError(null);setAssessing(true);}}>Run an assessment</Btn></div>
              )}
            </Card>
          )}
          {/* ── Coaching points (GA-I27 slice 2): only where the read was
              made, for a reader of notes; never the boy or his parents. Drawn
              whether or not he has a score yet: a point from a card in the
              drawer stands on a matchup, not on a rating. ── */}
          {mayReadPoints&&readState(pointsRead,{what:"the coaching points"}).state==="failed"&&(
            <Card sx={{marginBottom:"14px"}}><ReadState compact testId="points-read-state" read={readState(pointsRead,{what:"the coaching points"})} onRetry={retry}/></Card>
          )}
          {mayReadPoints&&readState(pointsRead,{what:"the coaching points"}).state!=="failed"&&(
            <div style={{marginTop:"14px"}}>
              <CoachingPoints points={pointsRead.rows} answered={["ok","empty"].includes(readState(pointsRead,{what:"the coaching points"}).state)}
                history={histRead.rows} playerId={selPlayer.id} staff={staffView}
                canWithdraw={mayWithdrawPoint} nonce={nonce} now={Date.now()} onDone={()=>setNonce(n=>n+1)}/>
            </div>
          )}
          {/* A boy chosen from the every-player table may have no assessment:
              the table stays, so the coach is not stranded on him. */}
          {!skills&&category==="overall"&&detailRead.state==="unassessed"&&seesEveryone&&(
            <div style={{marginTop:"14px"}}><EveryPlayer players={listed} matrix={SKILLS_MATRIX} selId={selPlayer.id} onPick={setSelId}/></div>
          )}
        </div>
      </div>
    </div>
  );
}

export { SkillsView };
