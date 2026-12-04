import { useEffect, useRef, useState } from "react";
import { D, T, textOn } from "../design/tokens.js";
import { useTheme } from "../design/theme.js";
import { humanDate } from "../lib/format.js";
import { useLive } from "../lib/live.js";
import { canScore, holdsCapability } from "../rbac/index.js";
import { couldAskProMode, profile, schoolsWhere } from "../lib/session.js";
import { ENTERABLE, mayEnterScoring } from "../lib/enterScoring.js";
import { Btn, Card, ReadState, SectionHeader } from "../ui/primitives.jsx";
import { MatchCard } from "../ui/matchCard.jsx";
import { decidedOn, demoScore, openWords, resultSaidOf } from "../lib/matchCard.js";
import { useLiveFolds } from "../lib/liveFolds.js";
import { WeatherChip } from "./shared.jsx";
import { MatchView } from "./matchcentre/MatchView.jsx";
import { SideName } from "./matchcentre/bits.jsx";
import { sidesOf, upcomingAndRecent } from "../lib/matchCentre.js";
import { PostMatchReport } from "./postmatch.jsx";
import { OppositionDossier } from "./dossier.jsx";
import { DutyRoster } from "./duties.jsx";
import { QuarantinePanel } from "./quarantine.jsx";
import { DrsPanel } from "./drs.jsx";
import { isOff, useFeatures } from "../lib/features.js";
import { PublishPanel } from "./publication.jsx";
import { ReportIncident } from "./discipline.jsx";
import { AddFixtureModal, ProModeControl, RescheduleFixture, SCHOOL_TEAMS } from "./fixtures.jsx";
import { useRows, useWeather } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { Icon } from "../ui/icons.jsx";
import { StateLabel } from "../ui/stateLabel.jsx";
import { signedIn } from "../lib/api.js";
import { cardOf } from "../lib/matchCards.js";
import { ErrorBoundary } from "../ui/ErrorBoundary.jsx";
import { ScorebookImportView, ScorebookPanel } from "./scorebook.jsx";
import { clearCoach, peekCoach } from "../lib/cockpitNav.js";
import { PickSideEntry } from "./cockpit/PickSide.jsx";
import { APP_MATCHES, appPath, parseAppPath } from "../lib/matchTabs.js";
import { navigate, usePath } from "../lib/route.js";
import { cameInto, backTo, openedInside, useCameFrom } from "../lib/backStack.js";

// A hand on the page: any of these means the person is steering, so the held scroll below lets go.
const HAND = ["wheel", "touchstart", "pointerdown", "keydown"];

function MatchCentreView({ role, onOpenScorer, onNavProfile, onNav = null }) {
  useTheme();
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
  const COMPETITIONS = useRows("competitions", role);
  const GROUNDS = useRows("grounds", role);
  // Bumped after a fixture is arranged or amended, so the list re-reads from
  // the server instead of sitting on whatever it showed before the write —
  // the same nonce pattern TrainingView and LeagueView already use.
  const [matchesNonce, setMatchesNonce] = useState(0);
  // Fixtures come from the server when there is one — the same call site,
  // scoped in Postgres rather than in the browser. Falls back to the demo
  // fixtures otherwise, and says which it is showing.
  const matchesRead = useLive("matches", role, matchesNonce);
  const { rows: MATCHES } = matchesRead;
  // What the fixtures read said (GA-I08). "No fixtures yet" is a claim about the
  // season; it is made only of a read that answered. Retry bumps the nonce this
  // read already carries, so it asks the same question again.
  const matchesSaid = readState(matchesRead, { what: "the fixtures" });
  const STAFF = useRows("staff", role);
  const WEATHER = useWeather(role);
  const [filter, setFilter] = useState("all");
  useEffect(() => {
    const want = peekCoach();
    const m = want ? MATCHES.find((x) => x.id === want.matchId) : null;
    if (!want || !m) return;
    clearCoach();
    if (want.view === "duties") {
      // The Readiness screen's row: the list with this fixture's details (its duties) open, brought into view.
      setFilter("all"); setTeamFilter(null);
      wantDetails.current = true;
      setSelMatch(m);
      return;
    }
    // GA-I36 O7: the fixture opens on its Corrections sheet.
    if (want.view === "corrections") { setCoachOn({ tab: null, drawer: false, corrections: true }); setOpenM(m); return; }
    // OFFICIAL_RESULT: a results row opens the fixture, where its Official result panel is.
    if (want.view === "result") { setCoachOn({ tab: null, drawer: false }); setOpenM(m); return; }
    setCoachOn({ tab: "coach", drawer: want.drawer });
    setOpenM(m, "coach");
  }, [MATCHES]);
  const [selMatch, setSelMatch] = useState(null);
  // A fixture opened from Readiness has its details panel scrolled into view once it is drawn (a phone draws it under the list).
  // One scroll is not enough: the cards, weather chips and reads above the panel keep arriving after it, and each
  // push moves it back under the fold. So the scroll stays armed for 1.5 s, repeating whenever the page's height
  // changes, and lets go the moment the person scrolls, touches or presses a key. Instant, never smooth: a
  // correction that animates is a second movement, and that keeps prefers-reduced-motion honoured without asking.
  const wantDetails = useRef(false);
  // A coach's signal card (S8, GA-I27 §5.2) opens this fixture's duties: the
  // list with its details panel, as the Readiness screen's row does.
  const openDuties = (m) => { setOpenM(null); setCoachOn(null); setFilter("all"); setTeamFilter(null); wantDetails.current = true; setSelMatch(m); };
  useEffect(() => {
    if (!wantDetails.current || !selMatch) return;
    wantDetails.current = false;
    const bring = () => document.querySelector('[data-testid="match-details"]')?.scrollIntoView({ block: "start", behavior: "instant" });
    bring();
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(bring) : null;
    watch?.observe(document.querySelector(".os-page") ?? document.body);
    const stop = () => {
      watch?.disconnect();
      clearTimeout(timer);
      for (const e of HAND) window.removeEventListener(e, stop, true);
    };
    const timer = setTimeout(stop, 1500);
    for (const e of HAND) window.addEventListener(e, stop, { capture: true, passive: true });
    return stop;
  }, [selMatch]);
  // The fixture open in the Match Centre's own view (views/matchcentre/):
  // the board, the scorecard, the commentary and the rest, in six tabs. It
  // replaced the Scorecard modal (step 3c).
  const [openM,    holdM]       = useState(null);
  // CRI-1.3: an open fixture has an address, /app/matches/:id and one more
  // segment per tab (lib/matchTabs.js), so a link opens the tab and the back
  // button goes back a tab, then to the list. Opening and closing go through
  // the address; the address, moved by the back button or a link, opens or
  // closes the fixture (the effect below).
  const path = usePath();
  const route = parseAppPath(path);
  // Slice 12b (DESIGN_DIRECTION §2.1): the fixture's Back names where he came from. One this page opened on
  // arriving (Today's card, a notice, a To-resolve row, its address) names the page before it and goes back there;
  // one opened from this list names Matches and closes to it, and so does a direct link, which has no page before.
  const came = useCameFrom();
  const [arrived, setArrived] = useState(() => cameInto("matches", route?.matchId ?? null, { door: !!peekCoach() }));
  // An arrival forgets what the list opened on an earlier visit, so the pad closing over it finds it arrived again.
  useEffect(() => { if (arrived) openedInside("matches", null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setOpenM = (m, tab = null) => {
    holdM(m);
    if (!m) { setArrived(false); openedInside("matches", null); }
    navigate(m ? appPath(m.id, tab) : APP_MATCHES);
  };
  /** A fixture opened from this page itself (the list, a "next fixture" link): its Back is Matches. */
  const openHere = (m) => { setArrived(false); openedInside("matches", m.id); setOpenM(m); };
  // A paper scorebook being imported for a fixture (SCRBRD-120): its own
  // screens, opened from the fixture's side panel.
  const [sbOpen,   setSbOpen]   = useState(null);
  // The Dashboard's match-day card sends the coach to a fixture's Coach tab
  // (SCRBRD-136): taken once the fixtures have loaded, then forgotten.
  const [coachOn, setCoachOn] = useState(/** @type {{tab: string | null, drawer: boolean, corrections?: boolean} | null} */ (null));
  useEffect(() => {
    const id = route?.matchId ?? null;
    if (id === (openM?.id ?? null)) return;
    if (!id) { holdM(null); setCoachOn(null); setArrived(false); return; }
    // A fixture this person's fixtures read does not hold stays unopened: the list, as for any other.
    const m = MATCHES.find((x) => x.id === id);
    if (m) { setSelMatch(null); holdM(m); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.matchId, MATCHES]);
  // The Post-Match Report (SCRBRD-082) — a fixture's own screen, opened from
  // its card the same way the Scorecard is. Offered only once a match is
  // complete: a live fixture's report would be reporting on a game still
  // being played, which is what the Live Scorecard is already for.
  const [reportM,  setReportM]  = useState(null);
  // Which schools this person could arrange a fixture FOR — layout only, the
  // same courtesy schoolsWhere() is everywhere else: match_insert() in db/09
  // decides for real. The button itself stays gated on holdsCapability(), so
  // this is read even when it will not be used, for the reason canScore()'s
  // own comment gives: getting it wrong shows a button that then says no.
  const fixtureSchools = schoolsWhere("fixture.create");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  // Same courtesy, for the amend side: which schools this person could move a
  // fixture for at all. The host/away distinction inside that is not visible
  // to the client (match.school_id means "the host", never "us" — see the
  // matches read) so this only narrows to "a school you hold fixture.update
  // at"; an away school's own attempt is still refused by match_update() in
  // db/09, same as it always was.
  const amendSchools = schoolsWhere("fixture.update");
  // Which fixture's dossier is open. Offered on a fixture that has not been
  // played, to a person whose role holds opposition.read — and that is ALL
  // the client decides. Whether there is anything to read is answered by two
  // SECURITY DEFINER functions against this exact fixture, so the button can
  // open a panel that says "not you", "not yet" or "not this opponent", the
  // same way canScore() offers a scorer button the database may still refuse.
  const [dossierM, setDossierM] = useState(null);
  // Opposition intelligence switched off is hidden: no dossier button, rather
  // than a dossier that opens onto "switched off" (Kameel, 13 Nov 2026).
  const { features } = useFeatures();
  const dossierOn = !isOff(features, "opposition");
  // A side's own results, opened from a fixture's "Onward" links
  // (SCRBRD-100 item 4) — the Match Centre list, already filtered to
  // "complete" and to that side. Cleared by picking any other status pill.
  const [teamFilter, setTeamFilter] = useState(null);
  // A match in play first, then what is still to come soonest first, then the
  // rest in the read's order (latest first): a phone opened on match day finds
  // the live card at the top, not under every fixture of the next fortnight.
  const rank = (m) => (m.status === "live" ? 0 : m.status === "upcoming" ? 1 : 2);
  const filtered = MATCHES.filter(m=>filter==="all"||m.status===filter)
    .filter(m=>!teamFilter || sidesOf(m).home.full===teamFilter || sidesOf(m).away.full===teamFilter)
    .map((m, i) => ({ m, i }))
    .sort((a, b) => rank(a.m) - rank(b.m)
      || (rank(a.m) === 1 ? String(a.m.startsAt ?? "").localeCompare(String(b.m.startsAt ?? "")) : 0)
      || a.i - b.i)
    .map(({ m }) => m);
  // A finished match's result in words, from the same route the match's own
  // page reads (GET /api/matches/:id/result): without it every finished card
  // said only "Match over". Asked once per match, for the cards on screen. The same answer carries each
  // innings' total by side, which the row draws as the two scores (slice 1): no second read.
  const [results, setResults] = useState(/** @type {Record<string, {text: string | null, innings: any[]} | null>} */ ({}));
  const doneIds = signedIn() ? filtered.filter((m) => m.status === "complete" && !m.calledOff).map((m) => m.id) : [];
  const doneKey = doneIds.join(",");
  useEffect(() => {
    const want = doneIds.filter((id) => !(id in results));
    if (!want.length) return undefined;
    let off = false;
    // Every card's result in one read (lib/matchCards.js: the result route's answer for each), not one request a row.
    Promise.all(want.map((id) => cardOf(id).then((c) => c.result)
      .then((r) => [id, r ? { text: resultSaidOf(r), innings: Array.isArray(r?.innings) ? r.innings : [] } : null], () => [id, null])))
      .then((pairs) => { if (!off) setResults((w) => ({ ...w, ...Object.fromEntries(pairs) })); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneKey]);
  // A live row's two scores and its sentence (slice 1): the match's own log, folded, the same GET
  // /api/matches/:id/events read and deriveMatch() fold Today's "Now" makes for the same reader (DashboardView
  // useLiveScore). Asked once per live fixture on the list, and again when the list is read again.
  const liveIds = signedIn() ? filtered.filter((m) => m.status === "live").map((m) => m.id) : [];
  const liveFolds = useLiveFolds(liveIds, matchesNonce);
  // Opens a fixture's own Match Centre — the "next fixture" links (item 4)
  // and, from the list itself, the ordinary "Open match" button.
  const openFixture = (m) => { setSelMatch(null); openHere(m); };
  // CRI-1.4, and the list since (Kameel, 6 Nov): a fixture's scorer button — the match page's "Enter scoring"
  // and the list's "Open Live Scorer" alike — only where one of this person's assignments grants the scoring
  // routes' own capability over THAT fixture (lib/enterScoring.js). The demonstration has no session and no
  // server to refuse it, so its role decides there.
  const scoresHere = (m) => (signedIn() ? mayEnterScoring(profile()?.assignments, m) : canScore(role) && ENTERABLE.includes(m.status));
  const teamResults = (label) => { setOpenM(null); setTeamFilter(label); setFilter("complete"); };
  if (sbOpen) {
    return (
      <ScorebookImportView importId={sbOpen.id} match={sbOpen.match}
        onClose={()=>{ setSbOpen(null); setMatchesNonce(n=>n+1); }}/>
    );
  }
  if (openM) {
    // The row as the list has it now, so a live fixture that has moved on
    // (a result, a new status) is the one the view shows.
    const fresh = MATCHES.find((m) => m.id === openM.id) ?? openM;
    const enters = scoresHere(fresh);
    const back = backTo({ here: "matches", arrived, came, close: () => { setOpenM(null); setCoachOn(null); } });
    return (
      <MatchView match={fresh} role={role} onClose={back.go} backLabel={back.name} canScoreIt={enters}
        initialTab={coachOn?.tab ?? null} initialDrawer={coachOn?.drawer ?? false} initialCorrections={coachOn?.corrections ?? false}
        // The fixture's bare address is its default tab (slice 10: the Coach tab until the first ball, for its coach).
        route={{ tab: route?.matchId === fresh.id ? route.tab : null, setTab: (t, home) => navigate(appPath(fresh.id, t, home)) }}
        onOpenScorer={onOpenScorer} onNavProfile={onNavProfile} onNav={onNav} onOpenDuties={openDuties}
        // SECOND_SCORER (db/183): the check book's pad, opened only once the server has opened the book.
        onKeepCheckBook={onOpenScorer ? (m) => onOpenScorer({ ...m, checkBook: true }) : null}
        matches={MATCHES} onOpenFixture={openFixture} onTeamResults={teamResults} onChanged={() => setMatchesNonce((n) => n + 1)}/>
    );
  }
  return (
    <div className="os-page">
      <SectionHeader title="Match Centre"
        sub={signedIn() ? "Live scores, results, fixtures & weather" : <StateLabel kind="demo" compact why="sample fixtures, no server connected"/>}
        color={D.emerald}
        actions={
          <>
            {holdsCapability(role,"fixture.create")&&<Btn onClick={()=>setScheduleOpen(true)}>+ Schedule Match</Btn>}
            {canScore(role)&&<button onClick={()=>onOpenScorer(null)} className="pressBtn" style={{minHeight:"44px",padding:"5px 12px",borderRadius:D.pill,background:D.emerald+"18",border:`1px solid ${D.emerald}30`,color:D.emerald,fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.05em",cursor:"pointer",display:"flex",alignItems:"center",gap:"5px"}}>
              <div className="live-dot"/>Open SCRBRD Scorer <Icon name="arrow-up-right"/>
            </button>}
          </>
        }/>
      <div style={{display:"flex",gap:"6px",marginBottom:"20px",flexWrap:"wrap",alignItems:"center"}}>
        {["all","live","upcoming","complete"].map(f=>(
          <button key={f} onClick={()=>{setFilter(f);setTeamFilter(null);}} data-testid={`mc-filter-${f}`} className="pressBtn" style={{minHeight:"44px",
            padding:"5px 14px",borderRadius:D.pill,border:`1px solid ${filter===f&&!teamFilter?D.indigo+"55":D.border}`,
            background:filter===f&&!teamFilter?D.indigo+"18":"transparent",cursor:"pointer",
            fontFamily:D.body,fontSize:"12px",fontWeight:filter===f?600:400,
            color:filter===f?D.textPrimary:D.textMuted,textTransform:"capitalize",
          }}>{f}</button>
        ))}
        {/* SCRBRD-100 item 4: "the team's results", opened from a fixture's
            onward links. There is no dedicated team-results screen — this is
            the Match Centre list itself, narrowed — so the chip says exactly
            that and clears back to the ordinary filters on a click. */}
        {teamFilter&&(
          <button onClick={()=>setTeamFilter(null)} data-testid="mc-team-filter-clear" className="pressBtn" style={{minHeight:"44px",
            padding:"5px 12px",borderRadius:D.pill,border:`1px solid ${D.emerald}55`,background:D.emerald+"18",
            cursor:"pointer",fontFamily:D.body,fontSize:"12px",fontWeight:600,color:D.emerald,
            display:"flex",alignItems:"center",gap:"5px",
          }}>{teamFilter}&apos;s results <span aria-hidden="true">✕</span></button>
        )}
      </div>
      {reportM&&<PostMatchReport match={reportM} role={role} onClose={()=>setReportM(null)}
        onNavProfile={(id)=>{setReportM(null);onNavProfile&&onNavProfile(id);}}
        matches={MATCHES} onOpenFixture={(m)=>{setReportM(null);openFixture(m);}} onTeamResults={(l)=>{setReportM(null);teamResults(l);}}/>}
      {dossierM&&<OppositionDossier match={dossierM} role={role} onClose={()=>setDossierM(null)}/>}
      {scheduleOpen&&(
        <AddFixtureModal fixtureSchools={fixtureSchools} teamOptions={SCHOOL_TEAMS} grounds={GROUNDS} matches={MATCHES}
          onClose={()=>setScheduleOpen(false)}
          onCreated={()=>{setScheduleOpen(false);setMatchesNonce(n=>n+1);}}/>
      )}
      <div style={{display:"grid",gridTemplateColumns:selMatch?"var(--g-side-r,1fr 340px)":"1fr",gap:"16px",alignItems:"start"}}>
        <div style={{display:"flex",flexDirection:"column",gap:"12px"}}>
          {/* Redesign slice 1 (DESIGN_DIRECTION §2.2, §2.3): each fixture is the match card's row, on one panel with
              hairlines between, not a card each. A tap on the row opens its Match Details; its one action is named
              for the match and the role: the scorer's "Resume scoring" (with "Open v …" beside it), everyone
              else's "Open v …". The post-match report and the dossier are in the details. */}
          {filtered.length>0&&(
            <div data-testid="mc-list" style={{background:T.surface.raised,border:`1px solid ${T.line.normal}`,borderRadius:T.radius.lg,overflow:"hidden"}}>
              {filtered.map((m,n)=>{
                const isLive = m.status==="live";
                const isSel = selMatch?.id===m.id;
                const sides = sidesOf(m);
                const said = results[m.id] ?? null;
                const scores = !signedIn() && m.scorecard ? { home: demoScore(m.scorecard.home), away: demoScore(m.scorecard.away), batting: isLive && m.scorecard.home ? "home" : null } : null;
                const open = { label: openWords(m), testid: `mc-open-${m.id}`, onClick: () => openHere(m) };
                // A scheduled fixture is offered too, because that is when scoring actually begins — you open the pad
                // at the toss. Whether this person MAY score it is decided by the database when the scorer claims it;
                // scoresHere() only decides whether to offer the button (over this fixture, by the routes' own
                // capability), and being wrong shows a button that then says no, never the wrong data.
                // Slice 4: a live fixture whose log decides it is the coach's to confirm, not anybody's to score or
                // take over: its row is "Provisional" (the fold says so) and its one action opens it.
                const fold = liveFolds[m.id]?.innings?.length ? liveFolds[m.id] : null;
                const decided = decidedOn(m, fold);
                const scoring = (isLive||m.status==="upcoming")&&!decided&&scoresHere(m)
                  ? { label: isLive ? "Resume scoring" : "Start scoring", testid: `mc-score-${m.id}`, onClick: () => onOpenScorer&&onOpenScorer(m) } : null;
                return (
                  <div key={m.id} style={{padding:`0 ${T.space.lg}`,background:isSel?T.surface.interactive:"transparent",boxShadow:isSel?`inset 3px 0 0 ${D.sky}`:"none"}}>
                    <MatchCard size="row" match={m} innings={said?.innings ?? null} resultSaid={said?.text ?? null} scores={scores}
                      fold={fold}
                      testid={`match-card-${m.id}`} statusTestid={`mc-card-status-${m.id}`} last={n===filtered.length-1}
                      onOpen={()=>setSelMatch(isSel?null:m)} openLabel={`Match details: ${sides.home.full} v ${sides.away.full}, ${humanDate(m.date)}`}
                      expanded={isSel} controls={isSel?"match-details":undefined}
                      action={scoring ?? open} also={scoring ? open : null}/>
                  </div>
                );
              })}
            </div>
          )}
          {/* SCRBRD-100 item 1: never a blank panel. Whatever emptied this
              list — no live match, no fixture of this status, or a team
              filter with nothing to show — it points at what the list's own
              read already has: the next fixtures and the last results. */}
          {filtered.length===0&&(["ok","empty"].includes(matchesSaid.state)
            ? <NoMatchesPanel matches={MATCHES} filter={filter} teamFilter={teamFilter} onOpen={openFixture}/>
            : <Card data-testid="mc-read-state-card"><ReadState read={matchesSaid} icon="trophy" testId="mc-read-state" onRetry={()=>setMatchesNonce(n=>n+1)}/></Card>)}
        </div>

        {/* Match detail with full weather */}
        {selMatch&&(()=>{
          const w = WEATHER[selMatch.id];
          const scorer = selMatch.scorerId ? STAFF.find(s=>s.id===selMatch.scorerId) : null;
          const driver = selMatch.transport?.driverId ? STAFF.find(s=>s.id===selMatch.transport.driverId) : null;
          const ground = selMatch.groundId ? GROUNDS.find(g=>g.id===selMatch.groundId) : null;
          const pitch  = ground?.pitches?.[0];
          return (
            <Card id="match-details" data-testid="match-details" data-match={selMatch.id} sx={{padding:"16px",position:"sticky",top:"16px",maxHeight:"calc(100vh - 100px)",overflowY:"auto"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"12px"}}>
                <div style={{fontFamily:D.head,fontSize:"13px",fontWeight:700,color:D.textPrimary}}>Match Details</div>
                {/* 44 square, named for what it does: it was a 13×19 "✕" (interface review, 11 Nov 2026). */}
                <button type="button" onClick={()=>{const id=selMatch.id;setSelMatch(null);
                  // Focus goes back to the card that opened it, not to the top of the page.
                  requestAnimationFrame(()=>document.querySelector(`[data-testid="match-card-${id}"] .os-card-action`)?.focus());}} aria-label="Close match details" data-testid="match-details-close" className="pressBtn"
                  style={{minWidth:"44px",minHeight:"44px",margin:"-10px -10px -10px 0",display:"inline-flex",alignItems:"center",justifyContent:"center",
                    background:"none",border:"none",borderRadius:T.radius.md,cursor:"pointer",color:D.textMuted,fontSize:"16px"}}>
                  <span aria-hidden="true">✕</span>
                </button>
              </div>
              {w&&<div style={{marginBottom:"12px"}}><WeatherChip w={w} status={selMatch.status}/></div>}
              {/* Where and when, and what the row no longer carries (slice 1: the row says the match; its
                  details say the rest): the competition, the ground, the bus, the report and the dossier. */}
              {(()=>{ const comp = COMPETITIONS.find(c=>c.id===selMatch.competition);
                return (
                  <div data-testid="match-details-where" style={{display:"grid",gap:T.space.xs,marginBottom:"12px"}}>
                    {comp&&<span style={{...T.role.body,color:T.content.secondary}}>{comp.name}</span>}
                    {selMatch.venue&&<span style={{...T.role.body,color:T.content.secondary}}><Icon name="map-pin"/> {selMatch.venue}</span>}
                    {selMatch.transport?.bus&&<span style={{...T.role.body,color:T.content.secondary}}><Icon name="bus"/> Bus {selMatch.transport.depart}</span>}
                    {(selMatch.status==="complete"||(selMatch.status==="upcoming"&&dossierOn&&holdsCapability(role,"opposition.read")))&&(
                      <div style={{display:"flex",gap:T.space.sm,flexWrap:"wrap",marginTop:T.space.xs}}>
                        {/* SCRBRD-082. Only once the match is complete: a report on a match still being played would be
                            reporting on the wrong thing, not merely early. */}
                        {selMatch.status==="complete"&&<Btn variant="ghost" onClick={()=>setReportM(selMatch)} data-testid={`report-open-${selMatch.id}`}>Post-match report</Btn>}
                        {selMatch.status==="upcoming"&&dossierOn&&holdsCapability(role,"opposition.read")&&<Btn variant="ghost" onClick={()=>setDossierM(selMatch)} data-testid={`dossier-open-${selMatch.id}`}>Dossier</Btn>}
                      </div>
                    )}
                  </div>
                ); })()}
              {/* Rescheduling and calling off — fixture.update, at the HOST's
                  own school. amendSchools is a courtesy filter, not the gate:
                  match_update() in db/09 refuses an away school's attempt
                  regardless, and would refuse this one too if the courtesy
                  check above were ever wrong. */}
              {holdsCapability(role,"fixture.update")&&amendSchools.some(s=>s.id===selMatch.schoolId)&&(
                // The row as the list has it now: a fixture just postponed
                // offers its new-date path, not the one it had (db/133).
                (()=>{ const fresh = MATCHES.find(m=>m.id===selMatch.id) ?? selMatch;
                  return <RescheduleFixture key={`${fresh.id}-${fresh.status}`} match={fresh} grounds={GROUNDS} onChanged={()=>setMatchesNonce(n=>n+1)}/>; })()
              )}
              {/* Pro mode (db/170): the side's coach or the office asks, before the
                  toss, for the shot and the field on every ball. couldAskProMode()
                  is a courtesy; match_capture_request() decides. */}
              {selMatch.live&&selMatch.status==="upcoming"&&selMatch.mySide!=="away"&&couldAskProMode(selMatch.schoolId,selMatch.homeTeam)&&(
                (()=>{ const fresh = MATCHES.find(m=>m.id===selMatch.id) ?? selMatch;
                  return <ProModeControl key={`${fresh.id}-${fresh.captureProfile ?? "none"}`} match={fresh} onChanged={()=>setMatchesNonce(n=>n+1)}/>; })()
              )}
              {/* Naming the side, for the one assignment that holds team.select
                  for a side of this fixture, while it is still to be played.
                  Whether he may is decided again by the squad route and the
                  two triggers on match_squad; see cockpit/PickSide.jsx. */}
              <ErrorBoundary name="pick the side"><PickSideEntry match={selMatch}/></ErrorBoundary>
              {/* SCRBRD-037. The live answer to the question the blocks below
                  gesture at. Those read demo constants — STAFF, GROUNDS,
                  selMatch.transport — which are null for every real fixture,
                  the same shape of problem the scorecard button had. This
                  reads match_duties through the choke point and says "nothing
                  on record" where nothing is, rather than falling silent. */}
              {/* Each of these side panels has its own error boundary, so one
                  that fails to draw is a card in its place and the rest of
                  the details stay. */}
              <ErrorBoundary name="duties"><DutyRoster matchId={selMatch.id} role={role}/></ErrorBoundary>
              {/* SCRBRD-083: a side on the public pages, for broadcast.publish
                  holders. fixture_publish() (db/47) is the gate. */}
              <ErrorBoundary name="publication"><PublishPanel matchId={selMatch.id} role={role} schools={{ home: selMatch.schoolId, away: selMatch.awaySchoolId }}/></ErrorBoundary>
              {/* SCRBRD-003. Offered only to whoever holds scoring.amend.approve
                  — see quarantine.jsx for why that check is a courtesy and not
                  the gate. Placed in Match Centre rather than the live pad: a
                  stale-epoch ball is reviewed after the fact, by the person who
                  approves corrections, not by the scorer mid-over. */}
              <ErrorBoundary name="quarantine"><QuarantinePanel matchId={selMatch.id} role={role}/></ErrorBoundary>
              <ErrorBoundary name="review"><DrsPanel matchId={selMatch.id} role={role}/></ErrorBoundary>
              <ErrorBoundary name="incident report"><ReportIncident match={selMatch} role={role}/></ErrorBoundary>
              {/* SCRBRD-120. A played fixture's paper scorebook, typed beside
                  photos of its pages and confirmed by a second person. Drawn
                  only when the API lists the fixture's imports (module on,
                  this person's to see); see views/scorebook.jsx. */}
              <ErrorBoundary name="scorebook"><ScorebookPanel match={selMatch} onOpen={(id)=>setSbOpen({ id, match: selMatch })}/></ErrorBoundary>
              {ground&&pitch&&(
                <div style={{marginBottom:"12px",background:D.surf2,borderRadius:D.md,padding:"10px 12px",border:`1px solid ${D.teal}22`}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.teal,letterSpacing:"0.08em",marginBottom:"7px"}}>PITCH REPORT</div>
                  {[["Ground",ground.shortName],["Strip",`No. ${pitch.num}`],["Surface",pitch.surface],["Condition",pitch.condition],["Bounce",pitch.bounce],["Seam Move",pitch.seamMovement||"—"],["Orientation",ground.orientation]].map(([l,v])=>(
                    <div key={l} style={{display:"flex",justifyContent:"space-between",padding:"4px 0",borderBottom:`1px solid ${D.border}`}}>
                      <span style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>{l}</span>
                      <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textPrimary,fontWeight:500}}>{v}</span>
                    </div>
                  ))}
                </div>
              )}
              {scorer&&(
                <div style={{marginBottom:"10px",padding:"9px 12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.orange}22`,display:"flex",alignItems:"center",gap:"9px"}}>
                  <span style={{fontSize:"16px",color:D.orange}}><Icon name="scorebook"/></span>
                  <div>
                    <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.orange,letterSpacing:"0.06em"}}>SCORER</div>
                    <div style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary}}>{scorer.name}</div>
                    <div style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted}}>{scorer.scoringSystem}</div>
                  </div>
                </div>
              )}
              {driver&&selMatch.transport?.bus&&(
                <div style={{marginBottom:"10px",padding:"9px 12px",background:D.surf2,borderRadius:D.md,border:`1px solid ${D.lime}22`}}>
                  <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:textOn(D.lime),letterSpacing:"0.06em",marginBottom:"5px"}}>TRANSPORT</div>
                  <div style={{display:"flex",justifyContent:"space-between",marginBottom:"4px"}}>
                    <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>Driver</span>
                    <span style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary}}>{driver.name}</span>
                  </div>
                  <div style={{display:"flex",justifyContent:"space-between",marginBottom:"4px"}}>
                    <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>Vehicle</span>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:textOn(D.lime)}}>{selMatch.transport.vehicle}</span>
                  </div>
                  <div style={{display:"flex",justifyContent:"space-between"}}>
                    <span style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary}}>Departs / Returns</span>
                    <span style={{fontFamily:D.mono,fontSize:"12px",color:D.amber}}>{selMatch.transport.depart} / {selMatch.transport.return}</span>
                  </div>
                </div>
              )}
            </Card>
          );
        })()}
      </div>
    </div>
  );
}

/**
 * "The Match Centre list with nothing live points to upcoming fixtures and
 * recent results" (SCRBRD-100 item 1) — using `matches`, the same rows the
 * list already read; never a second fetch, and never a blank panel.
 */
function NoMatchesPanel({ matches, filter, teamFilter, onOpen }) {
  const { upcoming, recent } = upcomingAndRecent(matches, { limit: 3 });
  const heading = teamFilter ? `No results yet for ${teamFilter}.`
    : filter==="live" ? "Nothing live right now."
    : filter==="upcoming" ? "No upcoming fixtures scheduled."
    : filter==="complete" ? "No results yet."
    : "No fixtures yet.";
  const Row = ({ m }) => {
    const sides = sidesOf(m);
    return (
      // 44 tall, the tap floor: the rows were 32 (interface review, 11 Nov 2026).
      <button type="button" onClick={()=>onOpen(m)} data-testid="mc-nomatches-row" className="pressBtn" style={{
        display:"flex",width:"100%",minHeight:"44px",justifyContent:"space-between",alignItems:"center",gap:"10px",
        padding:"8px 10px",borderRadius:D.md,border:`1px solid ${D.border}`,background:D.surf2,
        cursor:"pointer",textAlign:"left",fontFamily:D.body,fontSize:"12px",color:D.textPrimary,
      }}>
        <span><SideName side={sides.home}/> v <SideName side={sides.away}/></span>
        <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textMuted,whiteSpace:"nowrap"}}>{humanDate(m.date)}</span>
      </button>
    );
  };
  return (
    <Card data-testid="mc-nomatches" sx={{padding:"18px 16px"}}>
      <div style={{fontFamily:D.body,fontSize:"13px",color:D.textMuted,marginBottom:"14px"}}>{heading}</div>
      <div style={{display:"grid",gridTemplateColumns:"var(--g-2,1fr 1fr)",gap:"16px"}}>
        <div>
          <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.08em",color:D.textMuted,marginBottom:"8px"}}>UPCOMING FIXTURES</div>
          {upcoming.length
            ? <div style={{display:"grid",gap:"6px"}}>{upcoming.map(m=><Row key={m.id} m={m}/>)}</div>
            : <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>Nothing scheduled.</div>}
        </div>
        <div>
          <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.08em",color:D.textMuted,marginBottom:"8px"}}>RECENT RESULTS</div>
          {recent.length
            ? <div style={{display:"grid",gap:"6px"}}>{recent.map(m=><Row key={m.id} m={m}/>)}</div>
            : <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>No results yet.</div>}
        </div>
      </div>
    </Card>
  );
}

export { MatchCentreView };
