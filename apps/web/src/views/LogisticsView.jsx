
import { kindOf } from "../lib/matchDay.js";
import { Suspense, useState } from "react";
import { lazyAgain as lazy } from "../lib/lazyAgain.jsx";
import { HomeBar, useHomeSection } from "../shell/HomeBar.jsx";
import { PageBand } from "../ui/pageBand.jsx";
import { D } from "../design/tokens.js";
import { dateStr, today, humanDay } from "../lib/format.js";
import { saClock } from "../lib/saTime.js";
import { Avatar, Badge, Btn, Card, EmptyState, KPICard, ReadState, SectionHeader, Select } from "../ui/primitives.jsx";
import { WeatherChip } from "./shared.jsx";
import { useLive, useRows, useWeather } from "../lib/live.js";
import { api, signedIn } from "../lib/api.js";
import { combineReads, readState } from "../lib/readState.js";
import { schoolsWhere } from "../lib/session.js";
import { holdsCapability } from "../rbac/index.js";
import { askAddGround } from "../lib/arrangeNav.js";
import { BookBus, BusIsIn, CallOffTrip, ChangeTrip, NameDriver } from "./transportbook.jsx";
import { ReturnTime } from "./tripreturn.jsx";
import { WhoIsOnTheBus } from "./onthebus.jsx";
import { textOn } from "../design/tokens.js";
import { Icon } from "../ui/icons.jsx";
import { sidesLine } from "../lib/matchCentre.js";
import { kitConditionWord, kitKindWord, vehicleConditionWord } from "../lib/words.js";

// The lift records due for purge (SCRBRD-124 phase 2, db/76), for whoever oversees lifts (transport.lift.oversee):
// on Transport since review SF4 of Slice 6, where the transport coordinator's menu already reaches, as well as on the
// school's Record for the office. Fetched only for a holder, so Transport reads and loads nothing of it for anyone else.
const LiftPurgePanel = lazy(() => import("./lifts.jsx").then((m) => ({ default: m.LiftPurgePanel })));

// A timestamp as a departure time, on the school's clock. Absent renders as an em
// dash, never as a time: "00:00" would be a claim that the bus leaves at midnight.
const clock = (ts) => saClock(ts) ?? "—";

// ══════════════════════════════════════════════════════
//  LOGISTICS VIEW  — full overhaul
// ══════════════════════════════════════════════════════
function LogisticsView({ role, section = null, onNav }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const COMPETITIONS = useRows("competitions", role);
  const GROUNDS = useRows("grounds", role);
  const MATCHES = useRows("matches", role);
  const STAFF = useRows("staff", role);
  const WEATHER = useWeather(role);
  // The Transport home's sections (GA-I30): the trips, the kit register and
  // the ground schedule, as they were, drawn by the home bar from the same
  // reach the menu uses. All three came from this screen's one capability.
  const [chosenTab, setTab] = useHomeSection(role, "logistics", section);
  const tab = chosenTab ?? "transport";
  // The fleet and the trips, from the database.
  //
  // Every figure on this tab used to be computed in the browser over a mock
  // array hung on the staff record — s.vehicles — and a mock field on the
  // match — m.transport. That meant each one was the same number for every
  // reader and true for none of them: a parent, a coach and a transport
  // coordinator all saw an identical "Total Seats" that belonged to nobody's
  // school. These two reads are row-scoped like every other, so the numbers
  // are this reader's.
  // Each read keeps its state (GA-I08): "Vehicles In Service 0" over a read
  // that failed is a figure nobody counted. Retry re-runs the same two reads,
  // and so does a vehicle added or a trip booked (views/transportbook.jsx).
  const [nonce, setNonce] = useState(0);
  const vehiclesRead = useLive("vehicles", role, nonce);
  const tripsRead = useLive("trips", role, nonce);
  const VEHICLES = vehiclesRead.rows;
  const TRIPS    = tripsRead.rows;
  const fleetRead = combineReads([{ what: "the vehicles", read: vehiclesRead }, { what: "the trips", read: tripsRead }]);
  const fleetAnswered = ["ok", "empty"].includes(fleetRead.state);
  const fig = (v) => (!signedIn() || fleetAnswered ? v : "—");
  // Offered by the capability the routes ask for, at a school where it is held;
  // the server decides again on every post. A demonstration is offered none.
  const mayBook = signedIn() && holdsCapability(role, "transport.manage") && schoolsWhere("transport.manage").length > 0;

  // The register keeps the condition in lower case (db/08); a bus in good order was drawn in red.
  const condColor = said => { const c = said ? said[0].toUpperCase()+said.slice(1) : said; return c==="Excellent"||c==="Stocked"||c==="Certified"?D.emerald:c==="Good"?D.sky:c==="Mixed"||c==="Fair"?D.amber:D.rose; };

  // Fixtures with a trip arranged, joined on the fixture rather than read off
  // a field the match never had.
  // a bus that is on before one that was called off.
  const tripFor = (id) => TRIPS.find(t=>t.matchId===id&&t.state!=="cancelled") ?? TRIPS.find(t=>t.matchId===id) ?? null;
  // The soonest first, and a trip leaves the list the day after its match: last month's buses are not upcoming.
  const since = today.getTime() - 86400000;
  const upcomingTransport = MATCHES.filter(m=>tripFor(m.id)&&!(new Date(m.startsAt).getTime()<since))
    .sort((a,b)=>String(a.startsAt??"").localeCompare(String(b.startsAt??"")));

  const noFleet = ["ok","empty"].includes(fleetRead.state) && VEHICLES.length === 0 && upcomingTransport.length === 0;

  return (
    <div className="os-page">
      {tab === "equipment" ? <PageBand picture="kitbag" title="Equipment" line="The school's kit"/>
        : tab === "grounds" ? <PageBand picture="pavilion" title="Grounds" line="What is on, and where"/>
        : <SectionHeader title="Logistics" sub="Transport, the kit register and ground scheduling" color={D.orange}/>}

      <HomeBar home="logistics" role={role} section={tab} onSection={setTab} onNav={onNav}/>

      {/* ── TRANSPORT ── */}
      {tab==="transport"&&(
        <div>
          {mayBook&&(
            <BookBus role={role} matches={MATCHES} trips={TRIPS} vehicles={VEHICLES}
              loading={vehiclesRead.loading||tripsRead.loading} readError={!!(vehiclesRead.error||tripsRead.error)}
              onChanged={()=>setNonce(n=>n+1)}/>
          )}
          {/* Four noughts say nothing about a school with no bus and no trip yet. */}
          {!noFleet&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:"12px",marginBottom:"20px"}}>
            <KPICard label="Upcoming Trips" value={fig(upcomingTransport.length)} icon="bus" color={D.sky}/>
            {/* Counted from the staff list, so only for a reader of it: "0" to anybody else would be untrue. */}
            {STAFF.length>0&&<KPICard label="Drivers Available"   value={STAFF.filter(s=>s.role==="driver"&&s.active).length} icon="user" color={D.lime}/>}
            <KPICard label="Vehicles In Service" value={fig(VEHICLES.filter(v=>v.active).length)} icon="van" color={D.teal}/>
            <KPICard label="Total Seats"         value={fig(VEHICLES.filter(v=>v.active).reduce((a,v)=>a+(v.capacity||0),0))} icon="armchair" color={D.violet}/>
            {/* Only vehicles with a recorded service date can be counted. A bus
                nobody has booked in is not "due today" — it is unknown, and the
                mock version counted it as due because an absent date parsed to
                the epoch. */}
            <KPICard label="Services Due"        value={fig(VEHICLES.filter(v=>v.nextService&&(new Date(v.nextService)-today)/86400000<=14).length)} icon="wrench" color={D.amber} sub="Within 14 days"/>
          </div>}

          {signedIn()&&!["ok","empty"].includes(fleetRead.state)&&(
            <Card sx={{marginBottom:"16px"}}><ReadState read={fleetRead} icon="van" testId="transport-read-state" onRetry={()=>setNonce(n=>n+1)}/></Card>
          )}

          <div style={{display:"flex",flexDirection:"column",gap:"14px"}}>
            {upcomingTransport.map(m=>{
              const trip     = tripFor(m.id);
              // The driver's name is on the trip row, for whoever may read the
              // trip (db/229); the staff list adds his number where it is read.
              const driver   = trip?.driverId ? STAFF.find(s=>s.id===trip.driverId) : null;
              const vehicle  = trip?.vehicleId
                ? VEHICLES.find(v=>v.id===trip.vehicleId) ?? {
                    reg: trip.reg, description: trip.vehicleDescription, capacity: trip.capacity }
                : null;
              const comp     = COMPETITIONS.find(c=>c.id===m.competition);
              const w        = WEATHER[m.id];
              return (
                <Card key={m.id} data-testid={`trip-card-${m.id}`} sx={{border:`1px solid ${D.border}`,overflow:"visible"}}>
                  <div style={{padding:"16px"}}>
                    <div style={{display:"flex",gap:"14px",alignItems:"flex-start",flexWrap:"wrap"}}>
                      {/* Trip info */}
                      <div style={{flex:1,minWidth:"200px"}}>
                        <div style={{display:"flex",gap:"7px",marginBottom:"8px",flexWrap:"wrap"}}>
                          <Badge color={D.sky}>{m.homeTeam.split(" ").pop()}</Badge>
                          {comp&&<Badge color={D.indigo}>{comp.format}</Badge>}
                          {w&&<WeatherChip w={w} status={m.status} compact/>}
                        </div>
                        <div style={{fontFamily:D.head,fontSize:"15px",fontWeight:700,color:D.textPrimary,marginBottom:"3px"}}>
                          {sidesLine(m)}
                        </div>
                        <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"2px"}}><Icon name="calendar"/> {humanDay(m.date)}{m.venue&&<> · <Icon name="map-pin"/> {m.venue}</>}</div>
                        {trip?.pickup&&<div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Picks up at {trip.pickup}</div>}
                      </div>
                      {/* Timing block */}
                      <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
                        <div style={{padding:"10px 14px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`,textAlign:"center",minWidth:"70px"}}>
                          <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"4px"}}>DEPARTS</div>
                          <div style={{fontFamily:D.mono,fontSize:"16px",fontWeight:700,color:D.sky}}>{clock(trip?.departAt)}</div>
                        </div>
                        <div style={{padding:"10px 14px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`,textAlign:"center",minWidth:"70px"}}>
                          <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"4px"}}>RETURNS</div>
                          <div style={{fontFamily:D.mono,fontSize:"16px",fontWeight:700,color:D.emerald}}>{clock(trip?.returnAt)}</div>
                        </div>
                        <div style={{padding:"10px 14px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.border}`,textAlign:"center",minWidth:"70px"}}>
                          <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.08em",marginBottom:"4px"}}>SEATS</div>
                          <div style={{fontFamily:D.mono,fontSize:"16px",fontWeight:700,color:D.amber}}>{trip?.seatsTaken??"—"}</div>
                        </div>
                      </div>
                    </div>

                    {/* Driver + vehicle strip. Shown for any arranged trip:
                        a bus with no driver named yet is exactly the row a
                        transport coordinator is looking for. */}
                    {trip&&(
                      <div style={{marginTop:"12px",padding:"10px 14px",background:D.surf2,borderRadius:D.md,display:"flex",gap:"14px",alignItems:"center",flexWrap:"wrap"}}>
                        <div style={{display:"flex",gap:"9px",alignItems:"center"}}>
                          <Avatar name={driver?.name??trip.driverName??"?"} size={32} color={D.lime}/>
                          <div>
                            <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.textPrimary}}>
                              {driver?.name??trip.driverName??(trip.driverId?"A driver is named, and his name isn't shown to this account":["under_way","arrived"].includes(trip.state)?"Nobody is down as its driver":"No driver named yet")}
                            </div>
                            {/* On the road, his number is on the trip for whoever runs transport (db/251), to be rung. */}
                            {trip.driverPhone
                              ? <a href={`tel:${String(trip.driverPhone).replace(/[^+\d]/g,"")}`} data-testid={`trip-ring-${trip.id}`} aria-label={`Ring the bus driver, ${trip.driverPhone}`}
                                  style={{display:"inline-flex",alignItems:"center",minHeight:"44px",fontFamily:D.body,fontSize:"14px",fontWeight:600,color:textOn(D.sky)}}>{trip.driverPhone}</a>
                              : <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{driver?.phone??""}</div>}
                          </div>
                        </div>
                        {/* Where the bus is, in the server's own word. */}
                        {trip.state!=="scheduled"&&(
                          <Badge color={trip.state==="arrived"?D.emerald:trip.state==="under_way"?D.sky:D.textMuted}>
                            {trip.state==="under_way"?"On the road":trip.state==="arrived"?"Arrived":"Called off"}
                          </Badge>
                        )}
                        {vehicle&&(
                          <>
                            <div style={{width:"1px",height:"32px",background:D.border}}/>
                            <div>
                              <div style={{fontFamily:D.mono,fontSize:"12px",fontWeight:700,color:textOn(D.lime)}}>{vehicle.reg}</div>
                              <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{vehicle.description} · {vehicle.capacity} seats{vehicle.condition?<> · <span style={{color:textOn(condColor(vehicle.condition))}}>{vehicleConditionWord(vehicle.condition)}</span></>:null}</div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {trip&&mayBook&&schoolsWhere("transport.manage").some(x=>x.id===trip.school)&&(
                      <>
                        {trip.state==="scheduled"&&<NameDriver trip={trip} role={role} onChanged={()=>setNonce(n=>n+1)}/>}
                        {trip.state==="scheduled"&&<ChangeTrip trip={trip} vehicles={VEHICLES} onChanged={()=>setNonce(n=>n+1)}/>}
                        <BusIsIn trip={trip} onChanged={()=>setNonce(n=>n+1)}/>
                        {["scheduled","cancelled"].includes(trip.state)&&<CallOffTrip trip={trip} onChanged={()=>setNonce(n=>n+1)}/>}
                        <ReturnTime trip={trip} onChanged={()=>setNonce(n=>n+1)}/>
                      </>
                    )}

                    {/* Who is on it, as trip_contacts() answers this reader. */}
                    {trip&&signedIn()&&<WhoIsOnTheBus trip={trip} role={role}/>}
                  </div>
                </Card>
              );
            })}
            {/* Whoever books sees "Book a bus" above, which says what to do; the rest are told who does it. */}
            {upcomingTransport.length===0&&!mayBook&&(
              <Card data-testid="transport-none">
                <EmptyState title="No buses booked yet." sub="The transport coordinator or the school office books them for matches."/>
              </Card>
            )}
          </div>
          {signedIn()&&schoolsWhere("transport.lift.oversee").length>0&&(
            <div data-testid="logistics-lift-purge"><Suspense fallback={null}><LiftPurgePanel/></Suspense></div>
          )}
        </div>
      )}

      {/* ── EQUIPMENT ──
          One register. The kit register below is the school's real one (the
          roadmap's Officials & Kit Registers); a second, fixed inventory used
          to be drawn above it and never changed. */}
      {tab==="equipment"&&(
        <div>
          <KitRegister role={role}/>
        </div>
      )}

      {/* ── GROUNDS SCHEDULE ── */}
      {tab==="grounds"&&GROUNDS.length===0&&<Card>{holdsCapability(role,"facility.read")
        ? <EmptyState title="No grounds yet." sub="The school office or the groundskeeper adds them."
            action={schoolsWhere("facility.manage").length>0&&onNav&&<Btn onClick={()=>{ askAddGround(); onNav("fields"); }}>Add a ground</Btn>}/>
        : <EmptyState title="No grounds to show you." sub="Grounds are for the school's office, its coaches and the groundskeeper."/>}</Card>}
      {tab==="grounds"&&(
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:"12px"}}>
          {GROUNDS.map(g=>{
            const gk = STAFF.find(s=>s.id===g.groundskeeper);
            const todayMatches = MATCHES.filter(m=>m.groundId===g.id&&m.date===dateStr(today));
            const upcomingMatchesG = MATCHES.filter(m=>m.groundId===g.id&&m.status==="upcoming"&&kindOf(m)==="upcoming");
            return (
              <Card key={g.id} sx={{padding:"16px"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"10px"}}>
                  <div>
                    <div style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary,marginBottom:"4px"}}>{g.name}</div>
                    <div style={{display:"flex",gap:"4px",flexWrap:"wrap"}}>
                      <Badge color={g.type==="turf"?D.emerald:g.type==="nets"?D.sky:D.amber}>{g.type}</Badge>
                      <Badge color={g.available?D.emerald:D.rose}>{g.available?"Open":"Closed"}</Badge>
                      {g.lights&&<Badge color={D.amber}><Icon name="lightbulb"/> Lights</Badge>}
                    </div>
                  </div>
                </div>
                {g.pitches&&(
                  <div style={{marginBottom:"10px"}}>
                    {g.pitches.filter(p=>p.condition!=="Resting"&&p.condition!=="Maintenance").map(p=>(
                      <div key={p.num} style={{padding:"5px 8px",background:D.surf2,borderRadius:D.sm,marginBottom:"4px",display:"flex",justifyContent:"space-between"}}>
                        <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>Strip {p.num}</span>
                        <Badge color={p.condition==="Match-ready"?D.emerald:p.condition==="Good"?D.sky:D.amber}>{p.condition}</Badge>
                      </div>
                    ))}
                  </div>
                )}
                {todayMatches.length>0&&<div style={{marginBottom:"8px",padding:"6px 10px",background:D.emerald+"10",borderRadius:D.sm,border:`1px solid ${D.emerald}22`}}><span style={{fontFamily:D.body,fontSize:"12px",color:D.emerald}}><Icon name="stumps"/> Match today: {sidesLine(todayMatches[0])}</span></div>}
                {upcomingMatchesG.length>0&&<div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"8px"}}>Next match: {humanDay(upcomingMatchesG[0].date)}</div>}
                {gk&&(
                  <div style={{display:"flex",alignItems:"center",gap:"7px",marginTop:"8px",paddingTop:"8px",borderTop:`1px solid ${D.border}`}}>
                    <Avatar name={gk.name} size={24} color={D.teal}/>
                    <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>{gk.name}</span>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,marginLeft:"auto"}}><Icon name="sprout"/> GK</span>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// THE KIT REGISTER, live: what the school holds, who has it, and the two acts
// on it — a bat goes out to a named boy, and it comes back. The count of what
// is out is the server's (`out`), never derived here: a browser that subtracts
// its own page of issues from a quantity will disagree with the next reader.
//
// Both controls are drawn for anyone the register itself was handed, and both
// are refused by the equipment_issue policy when the person may not write.
// Offering a button the server declines is a presentation bug; deciding here
// whether to offer it on permission grounds would be an access one.
function KitRegister({ role }) {
  const [nonce, setNonce] = useState(0);
  const kitRead = useLive("equipment", role, nonce);
  const { rows: KIT, live } = kitRead;
  const ISSUES = useLive("equipment_issues", role, nonce).rows;
  const { rows: PLAYERS } = useLive("players", role);
  const [pick, setPick] = useState({});
  const [said, setSaid] = useState("");
  const canKeep = schoolsWhere("team.manage").length > 0;
  // Nothing invented in its place: signed out there is no register to show,
  // and a school that has entered no kit has none to list.
  // Signed in, a register that did not come is said as that (Couldn't load…,
  // with Retry); only a signed-out screen is told to sign in (GA-I08).
  const kitSaid = readState(kitRead, { what: "the kit register" });
  if (!live || KIT.length === 0) return (
    <Card sx={{padding:"14px",marginBottom:"12px"}} data-testid="kit-register-empty">
      {signedIn()&&!["ok","empty"].includes(kitSaid.state)
        ? <ReadState compact read={kitSaid} testId="kit-read-state" onRetry={()=>setNonce(n=>n+1)}/>
        : <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
            {signedIn()||live ? "No kit is on the register yet." : "Sign in to see the kit register."}
            {signedIn()&&<div style={{marginTop:"6px"}}>Adding kit isn&apos;t in the app yet.</div>}
          </div>}
    </Card>
  );
  const act = async (path) => {
    setSaid("");
    try { await api(path, { method: "POST", body: {} }); setNonce(n=>n+1); }
    catch (e) { setSaid(e.message || "Refused."); }
  };
  const give = async (eq) => {
    const playerId = pick[eq.id];
    if (!playerId) return;
    setSaid("");
    try {
      await api(`/api/equipment/${eq.id}/issue`, { method: "POST", body: { playerId } });
      setPick(p=>({ ...p, [eq.id]: "" })); setNonce(n=>n+1);
    } catch (e) { setSaid(e.message || "Refused."); }
  };
  const openFor = (eq) => ISSUES.filter(i=>i.equipmentId===eq.id&&!i.returnedOn);
  return (
    <Card sx={{padding:"14px",marginBottom:"12px"}} data-testid="kit-register">
      <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textPrimary,marginBottom:"4px"}}>The kit register</div>
      <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginBottom:"10px"}}>
        What the school holds, and who has it. A boy keeps it until he gives it back.
      </div>
      {said&&<div role="alert" style={{fontFamily:D.body,fontSize:"12px",color:textOn(D.rose),marginBottom:"8px"}}>{said}</div>}
      {KIT.map(eq=>{
        const out = openFor(eq);
        const spare = eq.quantity - (eq.out ?? 0);
        return (
          <div key={eq.id} data-testid={`kit-${eq.id}`} style={{padding:"10px 0",borderTop:`1px solid ${D.border}`}}>
            <div style={{display:"flex",alignItems:"center",gap:"10px",flexWrap:"wrap"}}>
              <div style={{flex:1,minWidth:"170px"}}>
                <div style={{fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.textPrimary}}>{eq.label}</div>
                <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>
                  {kitKindWord(eq.kind)} · {eq.out ?? 0} of {eq.quantity} out{eq.condition?` · ${kitConditionWord(eq.condition)}`:""}
                </div>
              </div>
              {canKeep&&(
                <>
                  <Select value={pick[eq.id]??""} onChange={(v)=>setPick(p=>({ ...p, [eq.id]: v }))}
                    options={[{ value:"", label: spare>0 ? "Issue to…" : "None spare" },
                              ...PLAYERS.map(pl=>({ value:pl.id, label:`${pl.name}${pl.team?` · ${pl.team}`:""}` }))]}/>
                  <Btn size="sm" onClick={()=>give(eq)} disabled={!pick[eq.id]}>Issue</Btn>
                </>
              )}
            </div>
            {out.map(i=>(
              <div key={i.id} style={{display:"flex",alignItems:"center",gap:"8px",paddingTop:"6px"}}>
                <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,flex:1}}>{i.name} since {i.issuedOn}</span>
                {canKeep&&<Btn variant="ghost" size="sm" onClick={()=>act(`/api/equipment-issues/${i.id}/return`)}>Given back</Btn>}
              </div>
            ))}
          </div>
        );
      })}
    </Card>
  );
}

export { LogisticsView };
