import { CoveredWhere } from "../ui/covered.jsx";
import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Suspense, useEffect, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { ROLES } from "../design/roles.js";
import { roleGrants } from "@scrbrd/policy/roles";
import { D, T, inkOn, textOn } from "../design/tokens.js";
import { holdsCapability } from "../rbac/index.js";
import { useLive } from "../lib/live.js";
import { isOff, useFeatures } from "../lib/features.js";
import { api, signedIn } from "../lib/api.js";
import { humanDate } from "../lib/format.js";
import { SECOND_PERSON, decideWords, decidedWords } from "../lib/decideWords.js";
import { Icon } from "../ui/icons.jsx";
import { PeoplePanel } from "./people.jsx";
import { ColoursPanel } from "./colours.jsx";
import { ADDED_WAITS, FORM_ON_FILE, formReady } from "../lib/ownSignin.js";
import { FormOnFileFields } from "./enrol.jsx";
import { familyLineWords } from "../lib/familyList.js";
import { linkNoteWords } from "../lib/parentLinks.js";
import { LinkNote } from "./parentLinks.jsx";
import { sidesLine } from "../lib/matchCentre.js";
import { sideChoices } from "../lib/schoolSides.js";

// ══════════════════════════════════════════════════════
//  MANAGEMENT VIEW
//
//  The Users tab is the real directory (views/people.jsx): every person with
//  every role they hold, and Add user / Add role saved through POST /api/users.
//  It reads its own rows, so this view no longer takes the app's lifted
//  `users` or a setter for them; `onDirectoryChanged` tells the app to re-read
//  its copy (which Settings still draws from) after a write.
// ══════════════════════════════════════════════════════
/** `usersAfter`: drawn under the Users tab alone (Settings' Roles, as Access's reference; EXPERIENCE_PASS §1.6). */
// The office's Invite parents (INVITE_LINKS.md): a chunk of its own, fetched when the tab is first opened.
const InviteOffice = lazyAgain(() => import("./inviteLinks.jsx").then((m) => ({ default: m.InviteOffice })));

// The boarding houses (BOARDING_HOUSE.md slice 1, db/233): a chunk of its own, as the office alone opens it.
const BoardingOffice = lazyAgain(() => import("./boarding.jsx").then((m) => ({ default: m.BoardingOffice })));

function ManagementView({ role, onDirectoryChanged, usersAfter = null }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const { rows: PLAYERS } = useLive("players", role);
  const [activeTab, setActiveTab] = useState(null);

  // THE TABS A PERSON HAS ARE THE CAPABILITIES THEY HOLD. This was a table
  // keyed by role name, which gave a principal — who may assign roles — the
  // coach's one tab, and a director of sport no Users tab at all. Each tab
  // names the capability that opens it and the order is the screen's.
  // The prototype's Squad and Fixtures tabs, whose buttons changed nothing, are
  // gone (2 Dec 2026): the real screens for both are Squad and Matches.
  const TABS = [
    {id:"users",    cap:"user.role.assign",  icon:"users",       label:"Users",        color:D.indigoText},
    {id:"invites", cap:"user.invite",       icon:"users",       label:"Invite parents", color:D.sky},
    {id:"boarding", cap:"boarding.house.manage", icon:"users", label:"Boarding",   color:D.teal, onlyWhenOn:"boarding"},
    {id:"broadcast",cap:"broadcast.publish", icon:"radio-tower", label:"Broadcast",    color:D.roseText, feature:"broadcast"},
    {id:"audit",    cap:"audit.read",        icon:"search",      label:"Audit log",    color:D.textSecondary},
    {id:"grounds",  cap:"facility.manage",   icon:"ground",      label:"Ground tasks", color:D.teal},
    // RECOGNITION R8 (db/146): the director of sport and the principal decide,
    // the office reads (D8). The side's coach nominates on his Squad page:
    // this screen is not his (design/roles.js: user.role.assign).
    {id:"colours",  cap:["recognition.decide","recognition.manage"], icon:"award", label:"Colours", color:D.amber},
  ];
  // A tab whose feature is switched off for this person is not drawn (Kameel,
  // 13 Nov 2026: switched off is hidden). Only narrows the capability's answer.
  const { features } = useFeatures();
  const tabs = TABS.filter(t=>[].concat(t.cap).some(c=>holdsCapability(role,c)) && !isOff(features, t.feature)
    // Boarding is absent until its switch is known to be on: no word of it at a school without boarders.
    && (!t.onlyWhenOn || features?.[t.onlyWhenOn] === true));
  // The screen opens on the first tab this person has.
  const tab = tabs.some(t=>t.id===activeTab) ? activeTab : tabs[0]?.id;

  return (
    <div style={{display:"flex",flexDirection:"column",gap:"20px"}}>
      {/* Header */}
      <div style={{display:"flex",alignItems:"center",gap:"16px",flexWrap:"wrap"}}>
        <div>
          <h2 style={{margin:0,fontFamily:D.head,fontSize:"22px",fontWeight:800,color:D.textPrimary}}>Access</h2>
          <div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted,marginTop:"2px"}}>Who has an account, who is invited, and the school's own lists</div>
        </div>
        <div style={{marginLeft:"auto",padding:"5px 14px",borderRadius:D.pill,background:`${ROLES[role]?.color||D.indigo}18`,border:`1px solid ${ROLES[role]?.color||D.indigo}44`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:ROLES[role]?.color||D.indigo}}>
          <Icon name={ROLES[role]?.icon}/> {ROLES[role]?.label}
        </div>
      </div>

      {/* Tabs */}
      {tabs.length===0&&<div data-testid="mgmt-nothing" style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted}}>Nothing on this screen is yours to manage.</div>}
      <div role="group" aria-label="Management sections" style={{display:"flex",gap:"6px",flexWrap:"wrap"}}>
        {tabs.map(t=>(
          <button key={t.id} onClick={()=>setActiveTab(t.id)} aria-pressed={tab===t.id} className="pressBtn" data-testid={`mgmt-tab-${t.id}`} style={{display:"flex",alignItems:"center",gap:"6px",minHeight:"44px",padding:"7px 16px",borderRadius:D.pill,cursor:"pointer",border:`1px solid ${tab===t.id?D.chosenEdge:D.border}`,background:tab===t.id?D.chosen:"transparent",fontFamily:D.head,fontSize:"13px",fontWeight:700,letterSpacing:"0.02em",color:tab===t.id?D.textPrimary:D.textMuted,transition:"background-color .18s, border-color .18s, color .18s, transform 150ms ease-out"}}>
            <Icon name={t.icon}/> {t.label}
          </button>
        ))}
      </div>

      {/* ── USER MANAGEMENT ── the real directory: views/people.jsx */}
      {tab==="users"&&(
        <div style={{display:"flex",flexDirection:"column",gap:"14px"}}>
          <RequestsPanel role={role} players={PLAYERS}/>
          {/* Q22 (db/158): the platform's list of schools people asked SCRBRD to add is the Platform home's
              School requests now (EXPERIENCE_PASS §1.3, Slice 6; views/schoolRequests.jsx SchoolRequestsView). */}
          <PeoplePanel role={role} players={PLAYERS} onDirectoryChanged={onDirectoryChanged}/>
          {usersAfter}
        </div>
      )}

      {tab==="boarding"&&(
        <Suspense fallback={<div role="status" style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted}}>Loading…</div>}>
          <BoardingOffice players={PLAYERS}/>
        </Suspense>
      )}

      {/* ── INVITE PARENTS ── a side's link and QR for its families (INVITE_LINKS.md §7) */}
      {tab==="invites"&&(
        <Suspense fallback={<div role="status" style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted}}>Loading…</div>}>
          <InviteOffice role={role} players={PLAYERS}/>
        </Suspense>
      )}

      {/* ── BROADCAST ── */}
      {tab==="broadcast"&&(
        <div style={{display:"flex",flexDirection:"column",gap:"12px"}}>
          <div style={{borderRadius:D.lg,border:`1px solid ${D.rose}33`,background:`${D.rose}06`,padding:"18px 20px"}}>
            <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.roseText,marginBottom:"12px"}}><Icon name="radio-tower"/> Send Broadcast Alert</div>
            <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
              <div>
                <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:D.textMuted,marginBottom:"6px"}}>Recipients</div>
                <div style={{display:"flex",gap:"6px",flexWrap:"wrap"}}>
                  {["All","Players","Parents","Coaches","Staff"].map(r=>(
                    <button key={r} className="pressBtn" style={{padding:"5px 12px",borderRadius:D.pill,cursor:"pointer",background:r==="All"?`${D.rose}18`:"transparent",border:`1px solid ${r==="All"?D.rose+"55":D.border}`,fontFamily:D.head,fontSize:"12px",fontWeight:700,color:r==="All"?D.rose:D.textMuted}}>{r}</button>
                  ))}
                </div>
              </div>
              <div style={{borderRadius:D.md,border:`1px solid ${D.border}`,background:D.surf2,padding:"10px 14px",fontFamily:D.body,fontSize:"12px",color:D.textMuted,minHeight:"60px"}}>Type broadcast message here…</div>
              <button className="pressBtn" style={{alignSelf:"flex-start",padding:"8px 18px",borderRadius:D.pill,cursor:"pointer",background:D.rose,border:"none",fontFamily:D.head,fontSize:"12px",fontWeight:700,color:inkOn(D.rose)}}><Icon name="radio-tower"/> Send Broadcast</button>
            </div>
          </div>
        </div>
      )}

      {/* ── AUDIT LOG ── the real one (db/79): audit_log(), under audit.read */}
      {tab==="audit"&&<AuditLog/>}

      {/* ── GROUND TASKS ── the duties are the fixtures at this person's grounds */}
      {tab==="grounds"&&<GroundDuties role={role}/>}

      {/* ── COLOURS ── RECOGNITION R8 (db/146): views/colours.jsx */}
      {tab==="colours"&&<ColoursPanel role={role} players={PLAYERS}/>}
    </div>
  );
}

// THE AUDIT LOG (SCRBRD-132 B2, db/79; roles granted, db/80). Who did what, newest first, from the
// school's audit tables, read through audit_log(): each table only under its
// own audit.read predicate, never a safeguarding row, never a reason or a
// note, a child's name in initials — and every read of it, this one included,
// is itself on the log. The server decides all of that; this draws it, with a
// filter by kind and by date, and a page at a time (the cursor is the last
// row's instant and key, so the reads the log appends while somebody pages
// do not repeat a row). The demonstration has no log to read and says so.
const AUDIT_KINDS = [
  ["access",    "Reads"],
  ["role",      "Roles granted and ended"],
  ["support",   "Support sessions"],
  ["scoring",   "Scoring pen"],
  ["amendment", "Amendments"],
  ["scorebook", "Scorebook imports"],
  ["duty",      "Duty suspensions"],
  // db/142: honours awarded, withdrawn, put on or taken off the public board.
  ["recognition", "Honours"],
  // db/172: a boy's date of birth recorded, corrected or imported.
  ["dob", "Dates of birth"],
  ["name", "Names"],
  // db/230: an address corrected before anybody signed in with it.
  ["address", "Email addresses"],
];
const AUDIT_PAGE = 25;
// A row with nobody behind it. A grant made by a seed or a migration has no
// created_by (db/80): the system made it. Anything else without an actor was
// somebody whose account is gone.
const auditActor = (r) => r.actor ?? (r.kind === "role" && String(r.key).endsWith(":granted") ? "The system" : "Somebody no longer on the system");
const auditWhen = (at) => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

function AuditLog() {
  const [kind, setKind] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [state, setState] = useState({ rows: [], loading: true, error: null, more: false });
  const [nonce, setNonce] = useState(0);
  const live = signedIn();

  const query = (cursor) => {
    const p = new URLSearchParams({ limit: String(AUDIT_PAGE) });
    if (kind) p.set("kinds", kind);
    if (from) p.set("since", new Date(`${from}T00:00:00+02:00`).toISOString());
    if (cursor) { p.set("before", cursor.at); p.set("beforeKey", cursor.key); }
    else if (to) p.set("before", new Date(new Date(`${to}T00:00:00+02:00`).getTime() + 86400000).toISOString());
    return `/api/read/audit_log?${p.toString()}`;
  };

  // Every hook above any return: the hook count must not change between renders.
  useEffect(() => {
    if (!live) return undefined;
    let cancelled = false;
    setState({ rows: [], loading: true, error: null, more: false });
    api(query(null))
      .then((r) => { if (!cancelled) setState({ rows: r.rows, loading: false, error: null, more: r.rows.length === AUDIT_PAGE, step: stepOf(r) }); })
      .catch((e) => { const step = stepNeeded(e); if (!cancelled) setState({ rows: [], loading: false, error: step ? null : "unreachable", more: false, step }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, kind, from, to, nonce]);

  const older = async () => {
    const last = state.rows[state.rows.length - 1];
    if (!last) return;
    setState((s) => ({ ...s, loading: true }));
    try {
      const { rows } = await api(query({ at: last.at, key: last.key }));
      setState((s) => ({ rows: [...s.rows, ...rows], loading: false, error: null, more: rows.length === AUDIT_PAGE }));
    } catch {
      setState((s) => ({ ...s, loading: false, error: "unreachable" }));
    }
  };

  const note = {margin:0,fontFamily:D.body,fontSize:"14px",color:D.textMuted};
  if (!live) return <p data-testid="audit-signin" style={note}>Sign in to see the audit log.</p>;

  const field = {minHeight:"44px",background:D.surf2,border:`1px solid ${D.border}`,borderRadius:D.sm,padding:"6px 10px",fontFamily:D.body,fontSize: T.role.control.fontSize,color:D.textPrimary};
  const label = {display:"flex",flexDirection:"column",gap:"4px",fontFamily:D.body,fontSize:"12px",color:D.textMuted};
  return (
    <div data-testid="audit-log" style={{display:"flex",flexDirection:"column",gap:"12px"}}>
      <p style={{...note,fontSize:"13px"}}>Who did what at your school, newest first. A child is named by initials, and your reading this is on the log too.</p>
      <div role="group" aria-label="Filter the audit log" style={{display:"flex",gap:"10px",flexWrap:"wrap",alignItems:"flex-end"}}>
        <label style={label}>Kind
          <select data-testid="audit-kind" value={kind} onChange={(e)=>setKind(e.target.value)} style={field}>
            <option value="">Everything</option>
            {AUDIT_KINDS.map(([k,l])=><option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label style={label}>From
          <input data-testid="audit-from" type="date" value={from} onChange={(e)=>setFrom(e.target.value)} style={field}/>
        </label>
        <label style={label}>To
          <input data-testid="audit-to" type="date" value={to} onChange={(e)=>setTo(e.target.value)} style={field}/>
        </label>
        {(kind||from||to)&&(
          <button type="button" className="pressBtn" onClick={()=>{setKind("");setFrom("");setTo("");setNonce((n)=>n+1);}}
            style={{...field,cursor:"pointer",color:D.textSecondary}}>Clear</button>
        )}
      </div>
      {state.error&&<p data-testid="audit-error" style={{...note,color:D.roseText}}>Couldn't load the audit log. That doesn't mean there is nothing on it. Reload the page to try again.</p>}
      {!state.loading&&<CoveredWhere from={state} compact onRetry={()=>setNonce((n)=>n+1)} testId="audit-covered"/>}
      {!state.error&&!state.loading&&state.rows.length===0&&!isCovered(state)&&(
        <p data-testid="audit-none" style={note}>Nothing on the audit log{kind||from||to?" for this filter":""}.</p>
      )}
      {state.rows.length>0&&(
        <ul data-testid="audit-rows" style={{listStyle:"none",margin:0,padding:0,border:`1px solid ${D.border}`,borderRadius:D.lg,background:D.surf1}}>
          {state.rows.map((r)=>(
            <li key={r.key} data-testid="audit-row" data-kind={r.kind} style={{display:"flex",gap:"12px",flexWrap:"wrap",padding:"10px 14px",borderTop:`1px solid ${D.border}`}}>
              <div style={{flex:1,minWidth:"220px"}}>
                <div style={{fontFamily:D.body,fontSize:"14px",color:D.textPrimary}}>
                  <span style={{fontWeight:600}}>{auditActor(r)}</span> · {r.action}
                </div>
                <div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted,marginTop:"2px"}}>
                  {r.subject}{r.detail?.resource&&r.subjectKind!=="records"?` · ${r.detail.resource.replace(/_/g," ")}`:""}{r.detail?.fields?.length?` · ${r.detail.fields.join(", ")}`:""}{r.detail?.fixture?` · ${r.detail.fixture}`:""}{r.detail?.support?" · under a support session":""}{r.detail?.platformWide?" · from the platform":""}{r.detail?.recognisedBy?` · recognised by ${r.detail.recognisedBy}`:""}
                </div>
              </div>
              <time dateTime={r.at} style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,alignSelf:"center"}}>{auditWhen(r.at)}</time>
            </li>
          ))}
        </ul>
      )}
      {state.loading&&<p style={note}>Loading…</p>}
      {state.more&&!state.loading&&(
        <button type="button" data-testid="audit-older" className="pressBtn" onClick={older}
          style={{alignSelf:"flex-start",minHeight:"44px",padding:"8px 18px",borderRadius:D.pill,cursor:"pointer",border:`1px solid ${D.border}`,background:"transparent",fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textSecondary}}>Older entries</button>
      )}
    </div>
  );
}

// THE GROUNDSKEEPER'S DUTIES, read-only. The five tasks that stood here were
// invented. What a groundskeeper is actually answerable for (SCRBRD-085's
// phone view, views/DayOfView.jsx) is the fixtures at the grounds he looks
// after and the pitch report for each, so this reads the same two reads: the
// fixture list, row-scoped to this reader, and the pitch reports filed. The
// report's status is said only for a signed-in reader — the demonstration has
// no reports to read, and "not filed" would be a claim about nothing.
function GroundDuties({ role }) {
  const fixtures = useLive("matches", role);
  const reports = useLive("pitch_report", role);
  const from = new Date().toLocaleDateString("en-CA");
  const duties = fixtures.rows
    .filter((m)=>(m.status==="upcoming"||m.status==="live")&&m.date&&m.date>=from)
    .sort((a,b)=>`${a.date} ${a.time??""}`.localeCompare(`${b.date} ${b.time??""}`));
  const filed = new Set(reports.rows.map((r)=>r.matchId));
  const note = {margin:0,fontFamily:D.body,fontSize:"14px",color:D.textMuted};
  if (fixtures.loading) return <p style={note}>Loading…</p>;
  if (fixtures.error) return <p style={{...note,color:D.roseText}}>Couldn't load the fixtures. That doesn't mean there are none. Reload the page to try again.</p>;
  if (!duties.length) return <p data-testid="ground-duties-none" style={note}>No fixtures are coming up at your grounds.</p>;
  return (
    <div data-testid="ground-duties" style={{display:"flex",flexDirection:"column",gap:"10px"}}>
      <div style={{fontFamily:D.head,fontSize:"14px",fontWeight:700,color:D.textPrimary}}><Icon name="ground"/> Fixtures at your grounds</div>
      {duties.map((m)=>(
        <div key={m.id} data-testid="ground-duty" data-match-id={m.id} style={{borderRadius:D.lg,border:`1px solid ${D.border}`,background:D.surf1,padding:"12px 18px",display:"flex",alignItems:"center",gap:"12px",flexWrap:"wrap"}}>
          <div style={{flex:1,minWidth:"200px"}}>
            <div style={{fontFamily:D.body,fontSize:"14px",fontWeight:600,color:D.textPrimary}}>{sidesLine(m)}</div>
            <div style={{fontFamily:D.mono,fontSize:"13px",color:D.textMuted,marginTop:"2px"}}>{humanDate(m.date)}{m.time?` · ${m.time}`:""} · {m.venue||"Ground not recorded"}</div>
          </div>
          {reports.live&&(
            <span data-testid="ground-duty-report" style={{padding:"4px 12px",borderRadius:D.pill,border:`1px ${filed.has(m.id)?"solid":"dashed"} ${D.border}`,fontFamily:D.body,fontSize:"13px",color:D.textSecondary}}>
              {filed.has(m.id)?"Pitch report filed":"Pitch report not yet filed"}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

// Which sides a coach is given, where his request named none: each ticked by
// the office. The whole school is a tick of its own, by name, that ticks them all.
function SidesField({ id, teams, value, disabled, onChange }) {
  const all = teams.length > 0 && value.length === teams.length;
  const box = (key, label, checked, set) => (
    <label key={key} data-testid={`request-side-${id}-${key}`} style={{display:"inline-flex",alignItems:"center",gap:"8px",minHeight:"44px",padding:"0 12px",boxSizing:"border-box",
      border:`1px solid ${checked?D.emerald:D.border}`,borderRadius:D.sm,background:D.surf2,cursor:disabled?"not-allowed":"pointer",fontFamily:D.body,fontSize:"13px",color:D.textPrimary}}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e)=>set(e.target.checked)} style={{width:"20px",height:"20px",margin:0,flexShrink:0}}/>
      {label}
    </label>
  );
  return (
    <fieldset data-testid={`request-sides-${id}`} style={{width:"100%",minWidth:0,border:"none",margin:0,padding:0}}>
      <legend style={{padding:0,marginBottom:"6px",fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>Which side? Only the sides you tick are given.</legend>
      <div style={{display:"flex",flexWrap:"wrap",gap:"8px"}}>
        {teams.map((t)=>box(t, t, value.includes(t), (on)=>onChange(teams.filter((x)=>x===t?on:value.includes(x)))))}
        {teams.length>1&&box("all", `The whole school: all ${teams.length} sides`, all, (on)=>onChange(on?[...teams]:[]))}
      </div>
    </fieldset>
  );
}

// The requests this person may answer, from the server's own word
// (`decidable`). A guardian's or a pupil's needs the child named from the
// roster before it can be granted; the select is drawn only for those.
function RequestsPanel({ role, players }) {
  const [nudge, setNudge] = useState(0);
  const [pick, setPick] = useState({});
  const [side, setSide] = useState({});
  // db/169 (Q12, D): "The signed consent form is on file", ticked per pupil's
  // request, with who signed it and the day: { on, by, date } by request.
  const [form, setForm] = useState({});
  // N12: the tick is the office's (guardian.link.manage); nobody else is shown it.
  const isOffice = holdsCapability(role, "guardian.link.manage");
  // What the server said to each answer, by request: { ok, text }. Said
  // only after its reply; a refusal stays on the row, and a line whose row has
  // gone from the list (answered, so no longer waiting) is shown under the heading.
  const [said, setSaid] = useState({});
  const [busy, setBusy] = useState(null);
  const asked = useLive("role_requests", role, nudge);
  const rows = asked.rows.filter((r) => r.decidable);
  const kept = isCovered(asked);
  const gone = Object.entries(said).filter(([id]) => !rows.some((r) => r.id === id));
  // The school's own list (db/242) and any side on its roster, so a side with no boys yet has a coach before them.
  const { rows: LISTED } = useLive("school_sides", role);
  const teamsAt = (/** @type {string} */ school) => sideChoices(LISTED, { school, extra: players.filter((p) => !p.school || p.school === school).map((p) => p.team), base: [] }).map((c) => c.code);
  // Every hook above this line, always: a hook after a conditional return
  // changes the hook count between renders and takes the screen down.
  if (!rows.length && !gone.length && !kept) return null;
  const decide = async (r, grant) => {
    if (busy) return;
    // The sides ticked here, or the one the request names.
    const sides = needsSide(r) ? side[r.id] ?? [] : r.team ? [r.team] : [];
    const label = ROLES[r.role]?.label ?? r.role;
    setBusy(r.id);
    setSaid((m) => { const { [r.id]: _dropped, ...rest } = m; return rest; });
    try {
      const out = await api(`/api/requests/${r.id}/decide`, { method: "POST", body: { grant, playerId: pick[r.id] || r.playerId || null, teamCode: sides[0] ?? null, ...(grant && sides.length > 1 ? { teamCodes: sides } : {}),
        ...(grant && form[r.id]?.on === true ? { formOnFile: true, formSignedBy: (form[r.id].by ?? "").trim() || undefined, formSignedOn: form[r.id].date || undefined } : {}) } });
      setSaid((m) => ({ ...m, [r.id]: { ok: true, text: out?.waits ? SECOND_PERSON : ADDED_WAITS(out?.pageWaits, r.name ?? "him") ?? decidedWords(grant, label, sides) } }));
    } catch (e) {
      setSaid((m) => ({ ...m, [r.id]: { ok: false, text: decideWords(e) } }));
      // Refused for want of the second sign-in step alone: the row, and what was chosen on it, stay.
      if (stepNeeded(e)) { setBusy(null); return; }
    }
    setBusy(null);
    setNudge((n) => n + 1);
  };
  const needsChild = (r) => ["guardian", "player", "selfaccess", "enquiry"].includes(r.role);
  // A coach is a coach of a side; a request that named none is granted by naming one here.
  const needsSide = (r) => ["coach", "assistantcoach", "teammanager"].includes(r.role) && !r.team;
  const ready = (r) => (!needsChild(r) || pick[r.id] || r.playerId) && (!needsSide(r) || (side[r.id] ?? []).length > 0)
    && (form[r.id]?.on !== true || formReady({ signedBy: form[r.id].by, signedOn: form[r.id].date }));
  const setFormOf = (id, k, v) => setForm((m) => ({ ...m, [id]: { ...(m[id] ?? {}), [k]: v } }));
  const line = (id, x) => (
    <div key={id} role={x.ok ? "status" : "alert"} data-testid={x.ok ? `request-done-${id}` : `request-refused-${id}`}
      style={{width:"100%",fontFamily:D.body,fontSize:"13px",lineHeight:1.4,color:textOn(x.ok ? D.emerald : D.rose)}}>
      {x.text}
    </div>
  );
  const sel = {background:D.surf2,border:`1px solid ${D.border}`,borderRadius:D.sm,padding:"4px 8px",minHeight:"44px",fontFamily:D.body,fontSize: T.role.control.fontSize,color:D.textPrimary};
  return (
    <div data-testid="requests-panel" style={{border:`1px solid ${D.border}`,borderRadius:D.lg,background:D.surf1,padding:"14px"}}>
      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"8px"}}>{rows.length ? `Requests to answer · ${rows.length}` : gone.length ? "Requests answered" : "Requests to answer"}</div>
      {kept && <CoveredWhere from={asked} compact onRetry={() => setNudge((n) => n + 1)} testId="requests-covered"/>}
      {gone.map(([id, x]) => line(id, x))}
      {rows.map((r)=>(
        <div key={r.id} data-testid={`request-row-${r.id}`} style={{display:"flex",alignItems:"center",gap:"10px",padding:"8px 0",borderTop:`1px solid ${D.border}`,flexWrap:"wrap"}}>
          <div style={{flex:1,minWidth:"200px"}}>
            <div style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary,fontWeight:600}}>{r.name} <span style={{color:D.textMuted,fontWeight:400}}>{r.email}</span></div>
            <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{ROLES[r.role]?.label ?? r.role}{r.team?` · ${r.team}`:""}{r.note?` — ${r.note}`:""}</div>
            {/* REACH R-G (Kameel, 4 Nov 2026): what granting a follower opens, in one line. By the
                bundle, not the role's name (§21.1): the role that reads every side's posts. */}
            {roleGrants(r.role, "news.team.read")&&<div data-testid={`request-spectator-reach-${r.id}`} style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>He'll see every match and every team's posts, but no player's stats or passport.</div>}
            {roleGrants(r.role, "officiating.report")&&<div data-testid={`request-umpire-${r.id}`} style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>Granting puts him on your list of umpires. He sees all your matches and their scores, and umpires or scores only a match he is put on. Grant it if you know him and he is 18 or older.</div>}
            {/* db/174: what the family list found, for the office. Never the date she typed. */}
            {familyLineWords(r.familyLine)&&<div data-testid={`request-family-line-${r.id}`} style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{familyLineWords(r.familyLine)}</div>}
            {/* db/216: the boy the request names is linked by the office only, or a link to him ended before. Never why. */}
            {linkNoteWords(r.linkOfficeOnly,r.linkEndedOn)&&<div data-testid={`request-link-note-${r.id}`} style={{fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.textPrimary}}>{linkNoteWords(r.linkOfficeOnly,r.linkEndedOn)}</div>}
            {/* db/196: which team link it came through (the server's own words), so the office sees the Google address, the free text and the link together. */}
            {r.viaLink&&<div data-testid={`request-via-link-${r.id}`} style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{r.viaLink}</div>}
            {r.askedUnverified&&<div data-testid={`request-unverified-${r.id}`} style={{fontFamily:D.body,fontSize:"12px",color:D.roseText}}>Asked before the email was verified: check with them before granting.</div>}
          </div>
          {needsChild(r)&&(
            <select value={pick[r.id]||r.playerId||""} onChange={(e)=>setPick((p)=>({...p,[r.id]:e.target.value}))} aria-label="Which player" style={sel}>
              <option value="">Which player?</option>
              {players.map((p)=><option key={p.id} value={p.id}>{p.name} · {p.team}</option>)}
            </select>
          )}
          {r.asksForAChild&&pick[r.id]&&<LinkNote playerId={pick[r.id]}/>}
          {isOffice&&["player","selfaccess"].includes(r.role)&&(
            <label title={FORM_ON_FILE.hint} style={{display:"flex",alignItems:"center",gap:"8px",minHeight:"44px",cursor:"pointer",fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>
              <input type="checkbox" checked={form[r.id]?.on===true} data-testid={`request-form-on-file-${r.id}`}
                onChange={(e)=>setFormOf(r.id,"on",e.target.checked)} style={{width:"20px",height:"20px",flexShrink:0}}/>
              {FORM_ON_FILE.label}
            </label>
          )}
          {isOffice&&["player","selfaccess"].includes(r.role)&&form[r.id]?.on===true&&(
            <div style={{width:"100%"}}>
              <FormOnFileFields by={form[r.id].by ?? ""} on={form[r.id].date ?? ""} setBy={(v)=>setFormOf(r.id,"by",v)} setOn={(v)=>setFormOf(r.id,"date",v)} testid={`request-form-${r.id}`}/>
            </div>
          )}
          {needsSide(r)&&(
            <SidesField id={r.id} teams={teamsAt(r.school)} value={side[r.id] ?? []} disabled={!!busy} onChange={(v)=>setSide((p)=>({...p,[r.id]:v}))}/>
          )}
          <div style={{display:"flex",gap:"10px"}}>
          <button onClick={()=>decide(r,true)} disabled={!ready(r)||!!busy} data-testid={`request-grant-${r.id}`} className="pressBtn" style={{padding:"5px 16px",minHeight:"44px",borderRadius:D.pill,border:"none",cursor:"pointer",background:D.emerald+"22",color:D.emerald,fontFamily:D.head,fontSize:"12px",fontWeight:700}}>Grant</button>
          <button onClick={()=>decide(r,false)} disabled={!!busy} data-testid={`request-decline-${r.id}`} className="pressBtn" style={{padding:"5px 16px",minHeight:"44px",borderRadius:D.pill,border:`1px solid ${D.border}`,cursor:"pointer",background:"transparent",color:D.textMuted,fontFamily:D.head,fontSize:"12px",fontWeight:700}}>Decline</button>
          </div>
          {said[r.id]&&line(r.id, said[r.id])}
        </div>
      ))}
    </div>
  );
}

export { ManagementView };
