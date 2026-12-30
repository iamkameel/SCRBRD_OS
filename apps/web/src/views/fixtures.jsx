import { pastOf } from "../lib/matchDay.js";
import { useEffect, useState } from "react";
import { D, T, px, textOn } from "../design/tokens.js";
import { Avatar, Btn, Card, Input, Modal, Select } from "../ui/primitives.jsx";
import { addDays, dateStr, today } from "../lib/format.js";
import { api } from "../lib/api.js";
import { mode, reachesEverySchool } from "../lib/session.js";
import { teamLabel } from "@scrbrd/policy/teams";
import { AGE_GROUP_CHOICES, EMPTY_SIDE, awaySchoolChoices, homeSchoolIdFor, pickSide, sideComplete, teamsIn } from "../lib/fixtureSides.js";
import { Icon } from "../ui/icons.jsx";
import { BusStillBooked } from "./busStillBooked.jsx";

/**
 * SCRBRD — arranging a fixture, in the client's own words.
 *
 * services/api/write/fixture-api.mjs validates vocabulary and shape and
 * otherwise leaves the decision to match_insert() in db/09; every refusal it
 * can give is named here as a sentence, not passed through as a bare code —
 * the same discipline discipline.jsx already keeps for a disciplinary matter.
 *
 * `invalid_fixture` (23514, a CHECK the database itself enforces) is the one
 * refusal this form cannot always word precisely: the route passes the
 * constraint violation's own message through as `detail`, and one of those
 * messages — a sport the platform has not granted this school — already reads
 * as a full sentence, so it is shown verbatim. The others (a side playing
 * itself, a format missing for cricket) are Postgres's own "violates check
 * constraint" wording, which is not something to show a sportsmaster, so a
 * general sentence stands in for those instead.
 */
const FIXTURE_REFUSAL = {
  school_required: "Choose the home school.",
  team_required: "Choose the home side's age group and team.",
  starts_at_required: "Say when the fixture starts.",
  starts_at_invalid: "That date and time could not be read.",
  status_invalid: "That is not a status a fixture can hold.",
  format_required_for_cricket: "A cricket fixture needs a format.",
  overs_are_a_cricket_unit: "Overs are a cricket unit and do not apply to this sport.",
  overs_invalid: "Overs must be a whole number from 1 to 120.",
  name_the_away_side_once: "Name the away side one way — a school on SCRBRD, or typed by name — not both.",
  away_team_required: "Choose the away side's age group and team.",
  // The dialog names the away side as a school on SCRBRD and nothing else
  // (Kameel, 8 Dec 2026), so an away side the API did not get is a school.
  opponent_required: "Choose the away school.",
  no_such_school_ground_or_sport: "That school, ground or sport could not be found.",
  nothing_to_change: "Nothing was changed.",
  not_permitted: "You do not hold the authority to arrange or amend a fixture for that school and team.",
  competition_invalid: "That competition could not be read.",
};

/** A CHECK violation's own message, read for the one case that already states
 *  its reason in full sentences; anything else is Postgres's internal wording
 *  and is not shown as though it were the product's. */
function invalidFixtureSentence(detail) {
  if (typeof detail === "string" && /is not switched on for this school/.test(detail)) return detail;
  // db/61 (SCRBRD-114): a side that did not enter the competition, or a
  // scored fixture's competition — both said in full sentences there.
  if (typeof detail === "string" && /has not entered that competition|does not change once it has been scored/.test(detail)) return detail;
  return "That fixture breaks one of the game's own rules — check that the two sides differ and, for cricket, that a format is set.";
}

export function fixtureRefusal(e) {
  if (e?.code === "invalid_fixture") return invalidFixtureSentence(e.detail);
  // db/133 (Kameel, 4 Nov 2026): one ground at a time, no override. The
  // database names the clash: "U15A v Kearsney College is on No.1 Ground
  // 10:00-13:00 on Sat 8 Nov".
  if (e?.code === "ground_clash") {
    return typeof e.detail === "string" && e.detail
      ? `Not booked: ${e.detail}. Choose another time or ground.`
      : "Not booked: another fixture is on that ground then. Choose another time or ground.";
  }
  // db/230: the ground was retired since this form was drawn.
  if (e?.code === "ground_retired") return "Not booked: that ground has been retired. Choose another.";
  // db/133: a move the status may not make, in the database's own sentence
  // ("A postponed fixture goes back on with a new date.").
  if (e?.code === "status_transition") {
    return typeof e.detail === "string" && e.detail ? e.detail : "That change to the fixture's status is not allowed.";
  }
  if (FIXTURE_REFUSAL[e?.code]) return FIXTURE_REFUSAL[e.code];
  if (e?.status === 401) return "Your session has ended — sign in again. Nothing was arranged.";
  if (e?.status) return `Not arranged — the server said ${e.code || `HTTP ${e.status}`}.`;
  return "Could not reach the server. Nothing was arranged.";
}

// A function, not a constant: the tokens follow the theme, read at render.
const lbl = () => ({ display:"block",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",textTransform:"uppercase",marginBottom:"5px"});

// Each level appears once the one before is chosen; it rises in, and under
// reduced motion the global rule in design/tokens.js cuts it to nothing.
const appear = { animation:"fadeUp .2s ease" };

/**
 * One side of the fixture: School → Age group → Team (Kameel, 8 Dec 2026).
 * `fixed` is a home school that is the only one this person arranges for:
 * shown as text, since there is nothing to choose.
 */
function SidePicker({ which, title, side, onPick, schools, fixed, loading }) {
  const schoolPrompt = loading && schools.length === 0 ? "Loading…" : schools.length ? "Which school?" : "No school to choose";
  return (
    <fieldset data-testid={`fixture-${which}`}
      style={{border:`1px solid ${D.border}`,borderRadius:D.md,padding:"10px 12px 0",margin:"0 0 14px",minWidth:0}}>
      <legend style={{...lbl(),marginBottom:0,padding:"0 6px",color:D.textSecondary}}>{title}</legend>
      {fixed
        ? (
          <div style={{marginBottom:"14px"}}>
            <span style={lbl()}>School</span>
            <div data-testid={`fixture-${which}-school-fixed`}
              style={{fontFamily:D.body,fontSize:T.role.control.fontSize,fontWeight:600,color:D.textPrimary,overflowWrap:"anywhere"}}>{fixed.name}</div>
          </div>
        )
        : <Select label="School" value={side.schoolId} onChange={(v)=>onPick("schoolId", v)} data-testid={`fixture-${which}-school`}
            options={[{value:"",label:schoolPrompt}, ...schools.map(s=>({value:s.id,label:s.name}))]}/>}
      {side.schoolId&&(
        <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:"10px",...appear}}>
          <Select label="Age group" value={side.ageGroup} onChange={(v)=>onPick("ageGroup", v)} data-testid={`fixture-${which}-age`}
            options={[{value:"",label:"Which?"}, ...AGE_GROUP_CHOICES]}/>
          {side.ageGroup&&(
            <div style={appear}>
              <Select label="Team" value={side.teamCode} onChange={(v)=>onPick("teamCode", v)} data-testid={`fixture-${which}-team`}
                options={[{value:"",label:"Which?"}, ...teamsIn(side.ageGroup)]}/>
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}

/** One side as the preview card draws it: the school, then the team. */
function PreviewSide({ which, name, teamCode, placeholder, color }) {
  return (
    <div data-testid={`fixture-preview-${which}`} style={{flex:"1 1 0",minWidth:0,display:"flex",flexDirection:"column",alignItems:"center",textAlign:"center"}}>
      <Avatar name={name||"?"} size={44} color={color}/>
      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:name?D.textPrimary:D.textMuted,marginTop:"6px",overflowWrap:"anywhere"}}>{name||placeholder}</div>
      {teamCode&&<div style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,marginTop:"2px"}}>{teamLabel(teamCode)}</div>}
    </div>
  );
}

// A boy's game arranged for real: two sides, a place, a time. The right
// column is a live preview of exactly the fixture the left column is
// building — nothing in it is invented, only assembled from what has
// already been chosen, so it can never say more than the form actually knows.
//
// Kameel, 8 Dec 2026: both sides are schools on SCRBRD, each School → Age
// group → Team (lib/fixtureSides.js); every school offers the full list;
// the away side starts empty and never mirrors the home side; the free-text
// "Not on SCRBRD" opponent is no longer offered here. The API keeps its
// free-text path for its other callers, and fixtures stored with one still
// read and work.
function AddFixtureModal({ fixtureSchools, grounds, matches, onClose, onCreated }) {
  const [home, setHome] = useState(EMPTY_SIDE);
  const [away, setAway] = useState(EMPTY_SIDE);
  const [liveSchools, setLiveSchools] = useState([]);
  const [schoolsLoading, setSchoolsLoading] = useState(true);
  const [groundId, setGroundId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("14:00");
  const [format, setFormat] = useState("T20");
  const [overs, setOvers] = useState("20");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  // The competition it is played under (SCRBRD-114), or a friendly: only
  // those the home side entered are offered — db/61 refuses any other — and
  // choosing one pre-fills the format and overs from its playing conditions
  // in force on the fixture's day. The fixture still wins: both stay
  // editable, because they are what the umpires agree on the day.
  const [competitions, setCompetitions] = useState([]);
  const [competitionId, setCompetitionId] = useState("");
  const [prefilled, setPrefilled] = useState(null);

  // Every school on SCRBRD, the same public list onboarding offers a
  // stranger: an id and a name, nothing more.
  useEffect(() => { let off = false; (async () => {
    if (await mode() !== "live") { if (!off) setSchoolsLoading(false); return; }
    const r = await api("/api/schools").catch(() => null);
    if (off) return;
    if (r?.rows) setLiveSchools(r.rows);
    setSchoolsLoading(false);
  })(); return () => { off = true; }; }, []);

  // The schools this person may arrange FOR. They arrive with the profile,
  // possibly after this dialog opened, so the home school is derived from the
  // list as it stands rather than fixed at mount (the bug: a single-school
  // sportsmaster was told to choose a school and shown no picker). A
  // tenant-less account (the platform's) reaches every school, so it is
  // offered every school and asked which — session.js reachesEverySchool().
  const homeSchools = fixtureSchools.length ? fixtureSchools
    : reachesEverySchool("fixture.create") ? liveSchools : [];
  const homeSide = { ...home, schoolId: homeSchoolIdFor(home.schoolId, homeSchools) };
  const homeFixed = homeSchools.length === 1 ? homeSchools[0] : null;
  const awaySchools = awaySchoolChoices(liveSchools, fixtureSchools);
  const homeName = homeSchools.find(s=>s.id===homeSide.schoolId)?.name;
  const awayName = awaySchools.find(s=>s.id===away.schoolId)?.name;

  const homeSchoolId = homeSide.schoolId, homeTeam = homeSide.teamCode;
  useEffect(() => { let off = false; (async () => {
    setCompetitions([]); setCompetitionId("");
    if (!homeSchoolId || !homeTeam || await mode() !== "live") return;
    const r = await api(`/api/competitions/entered?schoolId=${encodeURIComponent(homeSchoolId)}&teamCode=${encodeURIComponent(homeTeam)}`).catch(() => null);
    if (!off && r?.rows) setCompetitions(r.rows);
  })(); return () => { off = true; }; }, [homeSchoolId, homeTeam]);

  useEffect(() => { let off = false; (async () => {
    setPrefilled(null);
    if (!competitionId) return;
    const on = date || dateStr(today);
    const r = await api(`/api/competitions/${competitionId}/playing-conditions/preview?on=${on}`).catch(() => null);
    if (off || !r) return;
    const f = r.prefill?.format;
    if (f && FORMATS[f] != null) { setFormat(f); setOvers(String(r.prefill?.overs ?? FORMATS[f])); }
    else if (r.prefill?.overs) setOvers(String(r.prefill.overs));
    setPrefilled(r.set ? { title: r.set.title, version: r.set.version, format: f ?? null, overs: r.prefill?.overs ?? null }
                       : { title: null, version: null, format: f ?? null, overs: r.prefill?.overs ?? null });
  })(); return () => { off = true; };
    // FORMATS is a constant of this render; the pre-fill follows the competition and the day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [competitionId, date]);

  // The formats a fixture states (MATCH_FORMAT in packages/scoring
  // format.mjs), each with the overs an innings starts at. A limited-overs
  // format gives a free hit after a no-ball; a declaration or timed one — one
  // day or two — does not (SCRBRD-113). The overs are editable below.
  const FORMATS = { T20: 20, "One-Day": 50, "One-Day Declaration": 100, "Two-Day": 80 };
  const setFmt = (f) => { setFormat(f); setOvers(String(FORMATS[f] ?? 20)); };

  const ground = grounds.find(g=>g.id===groundId);
  const homeDone = sideComplete(homeSide), awayDone = sideComplete(away);
  // Said at the press, never a dead button. "none" is the chooser's own "Not known yet".
  const missing = [!homeDone && "the home side", !awayDone && "the away side", !date && "the date", !groundId && "the ground"].filter(Boolean);

  // A hint only: the rule is the database's (db/133; Kameel, 4 Nov 2026 —
  // two fixtures on one ground at overlapping times are refused, no
  // override), and its refusal names the clash below. This says the same
  // day early, from the fixture list already on screen: no fabricated lookup.
  const clash = date && ground && matches.some(m => m.venue===ground.name && m.date===date);

  const submit = async () => {
    if (missing.length) { setSaid(`Still to choose: ${missing.join(", ")}.`); return; }
    setSaid(""); setBusy(true);
    try {
      await api("/api/fixtures", { method: "POST", body: {
        schoolId: homeSide.schoolId, teamCode: homeSide.teamCode,
        awaySchoolId: away.schoolId, awayTeamCode: away.teamCode,
        groundId: groundId === "none" ? null : groundId,
        startsAt: new Date(`${date}T${time}`).toISOString(),
        format, overs: Number(overs),
        ...(competitionId ? { competitionId } : {}),
      }});
      onCreated();
    } catch (e) { setSaid(fixtureRefusal(e)); }
    finally { setBusy(false); }
  };

  // Three taps to a real Saturday, since almost every school fixture is one.
  const nextSaturday = (from) => { const d = new Date(from); const add = (6 - d.getDay() + 7) % 7 || 7; d.setDate(d.getDate() + add); return d; };
  // "Next Saturday" is the one after this one: it was the next Saturday
  // after today, the same day as "This Saturday" on any day but a Saturday,
  // so both chips lit together.
  const thisSaturday = nextSaturday(addDays(today, -1));
  const quickDates = [
    { label: "This Saturday", d: thisSaturday },
    { label: "Next Saturday", d: addDays(thisSaturday, 7) },
    { label: "In two weeks", d: addDays(today, 14) },
  ];

  const checklist = [
    { label: "Home side", done: homeDone },
    { label: "Away side", done: awayDone },
    { label: "Date", done: !!date },
    { label: "Ground", done: !!groundId },
  ];

  return (
    <Modal title="Arrange a Fixture" onClose={onClose} width="800px">
      <div style={{display:"flex",gap:"20px",flexWrap:"wrap"}}>
        {/* ── The form ── */}
        <div style={{flex:"1 1 360px",minWidth:"min(100%,300px)"}}>
          <SidePicker which="home" title="Home side" side={homeSide} schools={homeSchools} fixed={homeFixed}
            loading={schoolsLoading} onPick={(f, v)=>setHome(h=>pickSide({ ...h, schoolId: homeSide.schoolId }, f, v))}/>
          <SidePicker which="away" title="Away side" side={away} schools={awaySchools}
            loading={schoolsLoading} onPick={(f, v)=>setAway(a=>pickSide(a, f, v))}/>

          <span style={lbl()}>Quick dates</span>
          <div style={{display:"flex",gap:"6px",flexWrap:"wrap",marginBottom:"12px"}}>
            {quickDates.map(q=>(
              <button key={q.label} type="button" onClick={()=>setDate(dateStr(q.d))} className="pressBtn"
                aria-pressed={date===dateStr(q.d)} style={{
                minHeight:px(T.floor.target),padding:"0 14px",borderRadius:D.pill,cursor:"pointer",
                border:`1px solid ${date===dateStr(q.d)?D.chosenEdge:D.border}`,
                background:date===dateStr(q.d)?D.chosen:"transparent",
                fontFamily:D.body,fontSize:"12px",color:date===dateStr(q.d)?D.textPrimary:D.textMuted,
              }}>{q.label}</button>
            ))}
          </div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:"0 10px"}}>
            <Input label="Date" value={date} onChange={setDate} type="date"/>
            <Input label="Time" value={time} onChange={setTime} type="time"/>
          </div>

          <Select label="Ground" value={groundId} onChange={(v)=>{ setGroundId(v); setSaid(""); }} data-testid="fixture-ground"
            options={[{value:"",label:"Choose the ground"}, {value:"none",label:"Not known yet"}, ...grounds.map(g=>({value:g.id,label:g.name}))]}/>
          {clash&&<div style={{fontFamily:D.body,fontSize:"12px",color:D.amber,marginTop:"-8px",marginBottom:"12px"}}>
            <Icon name="triangle-alert"/> Another fixture is already down for {ground.name} that day. Two fixtures cannot share a ground at the same time.</div>}

          {competitions.length>0&&(
            <Select label="Competition" value={competitionId} onChange={setCompetitionId} data-testid="fixture-competition"
              options={[{value:"",label:"A friendly"}, ...competitions.map(c=>({value:c.id,label:c.name}))]}/>
          )}
          {prefilled&&(
            <div data-testid="fixture-prefill" style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,marginTop:"-8px",marginBottom:"12px"}}>
              {prefilled.title
                ? `Format and overs from ${prefilled.title} v${prefilled.version}, in force that day. Change them if the day's match differs.`
                : "No playing conditions are published for that day yet: the platform's defaults apply."}
            </div>
          )}
          <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:"10px"}}>
            <Select label="Format" value={format} onChange={setFmt} options={Object.keys(FORMATS)} data-testid="fixture-format"/>
            <Input label="Overs" value={overs} onChange={setOvers} type="number"/>
          </div>
        </div>

        {/* ── The live preview: exactly what the left column has assembled ── */}
        <div style={{flex:"1 1 280px",minWidth:"min(100%,260px)"}}>
          <div style={{position:"sticky",top:0}}>
            <Card sx={{padding:"18px",background:`linear-gradient(160deg,${D.violet}0d,${D.surf1})`}} data-testid="fixture-preview">
              <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:"14px",textAlign:"center"}}>Matchday</div>
              <div style={{display:"flex",alignItems:"flex-start",justifyContent:"center",gap:"10px",marginBottom:"16px"}}>
                <PreviewSide which="home" name={homeName} teamCode={homeSide.teamCode} placeholder="Home side" color={D.emerald}/>
                <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,fontWeight:700,alignSelf:"center",paddingBottom:"14px"}}>VS</div>
                <PreviewSide which="away" name={awayName} teamCode={away.teamCode} placeholder="Away side" color={D.rose}/>
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:"8px",fontFamily:D.body,fontSize:"12px",color:D.textSecondary,borderTop:`1px solid ${D.border}`,paddingTop:"12px"}}>
                <div style={{display:"flex",justifyContent:"space-between",gap:"8px"}}><span style={{color:D.textMuted}}>When</span>
                  <span>{date ? new Date(`${date}T${time}`).toLocaleString(undefined,{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}) : "—"}</span></div>
                <div style={{display:"flex",justifyContent:"space-between",gap:"8px"}}><span style={{color:D.textMuted}}>Ground</span><span style={{textAlign:"right"}}>{ground?.name ?? (groundId==="none" ? "Not known yet" : "Not chosen yet")}</span></div>
                <div style={{display:"flex",justifyContent:"space-between",gap:"8px"}}><span style={{color:D.textMuted}}>Format</span><span>{format} · {overs} overs</span></div>
              </div>
            </Card>
            <div data-testid="fixture-checklist" style={{marginTop:"14px",display:"flex",flexDirection:"column",gap:"6px"}}>
              {checklist.map(c=>(
                <div key={c.label} style={{display:"flex",alignItems:"center",gap:"8px",fontFamily:D.body,fontSize:"12px",color:c.done?D.emerald:D.textMuted}}>
                  <span aria-hidden="true">{c.done?"✓":"○"}</span>{c.label}<span className="sr-only">{c.done?" chosen":" still to choose"}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {said&&<div role="alert" data-testid="fixture-refused" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginTop:"14px"}}>{said}</div>}
      <div style={{display:"flex",gap:"8px",justifyContent:"flex-end",marginTop:"16px"}}>
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={submit} disabled={busy} data-testid="fixture-submit">{busy?"Arranging…":"Arrange Fixture"}</Btn>
      </div>
    </Modal>
  );
}

/**
 * Rescheduling, postponing, putting back on, or calling off a fixture the
 * host already owns.
 *
 * Everything but the date, the ground and the status is frozen once a fixture
 * exists — services/api/write/fixture-api.mjs's `amend` deliberately does not
 * take the away side or the sport, and neither does this form. The caller
 * (MatchCentreView) offers this only as a courtesy, the same shape canScore()
 * uses: the actual gate is match_update() in db/09, keyed on fixture.update at
 * the HOST's own school and team, and the away school's attempt is refused
 * there regardless of what this component draws.
 *
 * POSTPONED (db/133; Kameel, 4 Nov 2026): called off before play, to be
 * replayed. A fixture still to be played can be postponed; a postponed one
 * goes back on only with a new date (both fields asked for), or is called
 * off. Postponing and calling off each tell the side's parents and pupils at
 * once, so each asks once more before it is sent; going back on tells them
 * too. Which moves are allowed is the database's rule, and its refusal is
 * shown in its own words, as a ground clash is.
 *
 * A NEW START LEAVES THE BUS WHERE IT WAS (views/busStillBooked.jsx): said
 * before it is saved, and after it with one tap to the bus.
 */
const STATUS_ASK = {
  postponed: { q: "Postpone this fixture? It stays on the calendar with no date, and the side's parents and pupils are told now.", yes: "Yes, postpone it" },
  back_on: { q: "Put this match back on? It goes back to scheduled; you can set a new date. This is logged.", yes: "Yes, put it back on" },
  abandoned: { q: "Call this fixture off? It will not be played, and the side's parents and pupils are told now.", yes: "Yes, call it off" },
};

function RescheduleFixture({ match, role, grounds, onChanged, onNav = null }) {
  const postponed = match.status === "postponed";
  // Called off (db/133: abandoned): the web reads it as "complete" with
  // calledOff. A finished match has calledOff false and is never offered this.
  const calledOff = match.calledOff === true;
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [groundId, setGroundId] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  // The status this form is asking to confirm, or null.
  const [asking, setAsking] = useState(null);
  // The start just saved (ms), so its bus is said until the form is opened again.
  const [movedTo, setMovedTo] = useState(null);

  const close = () => { setOpen(false); setSaid(""); setAsking(null); setDate(""); setTime(""); setGroundId(""); };
  const amend = async (body) => {
    setSaid(""); setBusy(true);
    try {
      await api(`/api/fixtures/${match.id}`, { method: "POST", body });
      close();
      if (body.startsAt) setMovedTo(Date.parse(body.startsAt));
      onChanged();
    } catch (e) { setSaid(fixtureRefusal(e)); setAsking(null); }
    finally { setBusy(false); }
  };

  // A fixture still to be played opens on its own day and time, so a late change of time is the time alone.
  const openIt = () => { setMovedTo(null); if (match.status === "upcoming") { setDate(match.date ?? ""); setTime(match.time ?? ""); } setOpen(true); };
  const moved = !postponed && !!date && !!time && (date !== match.date || time !== match.time);
  // The status another act gave it: the form opened on the old one is shut. The start just saved is still said.
  useEffect(() => { close(); }, [match.status, match.calledOff]);

  const save = () => {
    const body = {};
    if (postponed ? date && time : moved) body.startsAt = new Date(`${date}T${time}`).toISOString();
    if (groundId) body.groundId = groundId === "none" ? null : groundId;
    if (postponed) {
      // Back on is a new date, said whole: the day and the time.
      if (!body.startsAt) { setSaid("Give it a new date and a start time to put it back on."); return; }
      body.status = "scheduled";
    }
    if (!Object.keys(body).length) { setSaid(FIXTURE_REFUSAL.nothing_to_change); return; }
    amend(body);
  };

  if (!open) return (<>
    {movedTo != null && <BusStillBooked saved match={match} role={role} start={movedTo} onNav={onNav}/>}
    <Btn size="sm" variant="ghost" onClick={openIt} data-testid="fixture-reschedule-open">
      {calledOff ? "Put this match back on" : postponed ? "Give it a new date" : pastOf(match) ? "Give it a new date, or call it off" : "Reschedule or postpone"}
    </Btn>
  </>);
  // A new start is typed: its bus, before it is saved.
  const start = date && time && (postponed || calledOff || moved) ? new Date(`${date}T${time}`).getTime() : NaN;
  const bus = Number.isFinite(start) ? <BusStillBooked match={match} role={role} start={start}/> : null;

  const ask = asking ? STATUS_ASK[asking] : null;
  if (calledOff) {
    // Back on keeps the start time unless a new one is given in full.
    const backOn = () => {
      const body = { status: "scheduled" };
      if (date && time) body.startsAt = new Date(`${date}T${time}`).toISOString();
      else if (date || time) { setSaid("Give both a date and a start time, or leave both empty to keep the start time."); setAsking(null); return; }
      if (groundId) body.groundId = groundId === "none" ? null : groundId;
      amend(body);
    };
    return (
      <Card sx={{padding:"14px",marginBottom:"12px"}} data-testid="fixture-reschedule" data-status="abandoned">
        <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"6px"}}>Put this match back on</div>
        <p data-testid="fixture-calledoff-note" style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,margin:"0 0 10px"}}>
          Called off. Putting it back on returns it to scheduled. Keep the start time, or give a new one.
        </p>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:"10px"}}>
          <Input label="New date (optional)" value={date} onChange={setDate} type="date"/>
          <Input label="New time (optional)" value={time} onChange={setTime} type="time"/>
        </div>
        <Select label="New ground" value={groundId} onChange={setGroundId}
          options={[{value:"",label:"Leave as is"}, {value:"none",label:"Not known yet"}, ...grounds.map(g=>({value:g.id,label:g.name}))]}/>
        {bus}
        {said&&<div role="alert" data-testid="fixture-reschedule-refused" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginBottom:"8px"}}>{said}</div>}
        {asking ? (
          <div role="group" aria-label="Confirm" data-testid="fixture-status-ask" style={{display:"grid",gap:"8px"}}>
            <p style={{fontFamily:D.body,fontSize:"13px",color:D.textPrimary,margin:0}}>{ask.q}</p>
            <div style={{display:"flex",gap:"8px",justifyContent:"flex-end",flexWrap:"wrap"}}>
              <Btn size="sm" variant="ghost" disabled={busy} onClick={()=>setAsking(null)} autoFocus>Keep it called off</Btn>
              <Btn size="sm" disabled={busy} onClick={backOn} data-testid="fixture-status-confirm">{busy ? "Saving…" : ask.yes}</Btn>
            </div>
          </div>
        ) : (
          <div style={{display:"flex",gap:"8px",justifyContent:"flex-end"}}>
            <Btn size="sm" variant="ghost" disabled={busy} onClick={close}>Cancel</Btn>
            <Btn size="sm" disabled={busy} onClick={()=>{setSaid("");setAsking("back_on");}} data-testid="fixture-back-on">Put this match back on</Btn>
          </div>
        )}
      </Card>
    );
  }
  return (
    <Card sx={{padding:"14px",marginBottom:"12px"}} data-testid="fixture-reschedule" data-status={match.status}>
      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"6px"}}>
        {postponed ? "Put this fixture back on" : "Reschedule this fixture"}
      </div>
      {postponed && (
        <p data-testid="fixture-postponed-note" style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,margin:"0 0 10px"}}>
          Postponed. Its new date puts it back on, and the side's parents and pupils are told.
        </p>
      )}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:"10px"}}>
        <Input label="New date" value={date} onChange={setDate} type="date"/>
        <Input label="New time" value={time} onChange={setTime} type="time"/>
      </div>
      <Select label="New ground" value={groundId} onChange={setGroundId}
        options={[{value:"",label:"Leave as is"}, {value:"none",label:"Not known yet"}, ...grounds.map(g=>({value:g.id,label:g.name}))]}/>
      {bus}
      {said&&<div role="alert" data-testid="fixture-reschedule-refused" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginBottom:"8px"}}>{said}</div>}
      {ask ? (
        <div role="group" aria-label="Confirm" data-testid="fixture-status-ask" style={{display:"grid",gap:"8px"}}>
          <p style={{fontFamily:D.body,fontSize:"13px",color:D.textPrimary,margin:0}}>{ask.q}</p>
          <div style={{display:"flex",gap:"8px",justifyContent:"flex-end",flexWrap:"wrap"}}>
            {/* Focus lands on the safe answer: the button that opened this is gone. */}
            <Btn size="sm" variant="ghost" disabled={busy} onClick={()=>setAsking(null)} autoFocus>Keep it</Btn>
            {/* Red only for calling off, which cannot be undone; a postponement goes back on. */}
            <Btn size="sm" variant={asking === "abandoned" ? "danger" : "primary"} disabled={busy} onClick={()=>amend({ status: asking })} data-testid="fixture-status-confirm">{busy ? "Saving…" : ask.yes}</Btn>
          </div>
        </div>
      ) : (
        <div style={{display:"flex",gap:"8px",justifyContent:"space-between",flexWrap:"wrap"}}>
          <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
            {match.status === "upcoming" && (
              <Btn size="sm" variant="ghost" disabled={busy} onClick={()=>{setSaid("");setAsking("postponed");}} data-testid="fixture-postpone">Postpone</Btn>
            )}
            <Btn size="sm" variant="danger" disabled={busy} onClick={()=>{setSaid("");setAsking("abandoned");}} data-testid="fixture-call-off">Call it off</Btn>
          </div>
          <div style={{display:"flex",gap:"8px"}}>
            <Btn size="sm" variant="ghost" disabled={busy} onClick={close}>Cancel</Btn>
            <Btn size="sm" disabled={busy||(postponed ? !(date&&time) : (!moved&&!groundId))} onClick={save} data-testid="fixture-reschedule-save">
              {postponed ? "Put it back on" : "Save"}
            </Btn>
          </div>
        </div>
      )}
    </Card>
  );
}

/**
 * Pro mode (db/170; the redesign's question 1, Kameel: runs first, one tap a
 * ball). The fixture's coach, or the office, asks before the toss for the
 * scorer's pad to record the shot and where it went on every ball; the pad
 * declares it on the first innings. Off, the pad scores one tap a ball.
 *
 * Offered on a fixture still to be played, to whoever couldAskProMode() says
 * holds team.select or fixture.update at its home side: a courtesy, not the
 * gate. match_capture_request() decides, and fixes the choice once scoring
 * has started; its refusals are said here in words.
 */
const PRO_MODE_REFUSAL = {
  not_permitted: "Only this side's coach or the sports office can change how this fixture is scored.",
  scoring_started: "The toss is in, so the scorer chooses this on the pad now.",
  capture_profile_unknown: "That is not a way the pad can score.",
};

/** What the control says the fixture asks, by its stored profile (review N3). */
const PRO_MODE_STATE = {
  full: "The scorer's pad asks the shot and where it went on every ball. The scorer can still change this before the first ball.",
  // Never set by this control: the route asks only full or nothing. Said as
  // itself if the database ever holds it, never as "Off".
  standard: "This fixture asks the pad for the shot and the zone it went to (Standard). Tick for every shot and exactly where it went, or untick for one tap a ball.",
  off: "Off: the scorer's pad scores one tap a ball, runs, extras and wickets.",
};

function ProModeControl({ match, onChanged }) {
  const [asked, setAsked] = useState(match.captureProfile === "full" || match.captureProfile === "standard" ? match.captureProfile : "off");
  const on = asked === "full";
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const change = async (want) => {
    setSaid(""); setBusy(true);
    try {
      await api(`/api/fixtures/${match.id}/capture-profile`, { method: "POST", body: { captureProfile: want ? "full" : null } });
      setAsked(want ? "full" : "off");
      onChanged?.();
    } catch (e) {
      setSaid(PRO_MODE_REFUSAL[e?.code] ?? "That could not be saved. Try again.");
    } finally { setBusy(false); }
  };
  return (
    <Card sx={{padding:"14px",marginBottom:"12px"}} data-testid="fixture-pro-mode" data-on={on ? "true" : "false"} data-asked={asked}>
      <label style={{display:"flex",gap:"10px",alignItems:"flex-start",minHeight:"44px",cursor:busy?"wait":"pointer"}}>
        <input type="checkbox" checked={on} disabled={busy} onChange={(e)=>change(e.target.checked)}
          data-testid="fixture-pro-mode-toggle" aria-describedby={`pro-mode-hint-${match.id}`}
          style={{width:"20px",height:"20px",marginTop:"2px",flexShrink:0}}/>
        <span style={{display:"grid",gap:"4px"}}>
          <span style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary}}>Record every shot (Pro mode)</span>
          <span id={`pro-mode-hint-${match.id}`} style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>
            {PRO_MODE_STATE[asked]}
          </span>
        </span>
      </label>
      {said&&<div role="alert" data-testid="fixture-pro-mode-refused" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginTop:"6px"}}>{said}</div>}
    </Card>
  );
}

export { AddFixtureModal, ProModeControl, RescheduleFixture };
