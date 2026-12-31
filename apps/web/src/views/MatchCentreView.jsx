import { Suspense, useEffect, useRef, useState } from "react";
import { lazyAgain as lazy } from "../lib/lazyAgain.jsx";
import { kindOf } from "../lib/matchDay.js";
import { PastMatchCard } from "./pastMatch.jsx";
import { D, T } from "../design/tokens.js";
import { useTheme } from "../design/theme.js";
import { humanDate } from "../lib/format.js";
import { useLive } from "../lib/live.js";
import { canScore, holdsCapability } from "../rbac/index.js";
import { DayCall } from "./dayCall.jsx";
import { couldAskProMode, profile, reachesEverySchool, schoolsWhere } from "../lib/session.js";
import { ENTERABLE, mayEnterScoring, mayChangeFixture } from "../lib/enterScoring.js";
import { DESK_FILTERS, emptyWords, inFilter as inDeskFilter, isDeskReader } from "../lib/scorerDesk.js";
import { appointmentOf } from "../lib/scorerHome.js";
import { Btn, Card, EmptyState, ReadState } from "../ui/primitives.jsx";
import { PageBand } from "../ui/pageBand.jsx";
import { takeArrange } from "../lib/arrangeNav.js";
import { MatchCard } from "../ui/matchCard.jsx";
import { decidedOn, demoScores, resultSaidOf } from "../lib/matchCard.js";
import { useLiveFolds } from "../lib/liveFolds.js";
import { MatchView } from "./matchcentre/MatchView.jsx";
import { Inspector } from "./matchcentre/inspector/Inspector.jsx";
import { SideName } from "./matchcentre/bits.jsx";
import { listSections, sidesOf, upcomingAndRecent } from "../lib/matchCentre.js";
import { holdInView } from "../lib/holdInView.js";
import { PostMatchReport } from "./postmatch.jsx";
import { OppositionDossier } from "./dossier.jsx";
import { QuarantinePanel } from "./quarantine.jsx";
import { DrsPanel } from "./drs.jsx";
import { useFeatures } from "../lib/features.js";
import { PublishPanel } from "./publication.jsx";
import { ReportIncident } from "./discipline.jsx";
import { AddFixtureModal, ProModeControl, RescheduleFixture } from "./fixtures.jsx";
import { PutRightFixture } from "./fixturePutRight.jsx";
import { MatchOfficials } from "./matchOfficials.jsx";
import { useDutyCoverage, useRows } from "../lib/live.js";
import { cockpitGate, isWithin, withSwitches } from "../lib/cockpit.js";
import { inCoachFilter } from "../lib/matchInspector.js";
import { readState } from "../lib/readState.js";
import { signedIn } from "../lib/api.js";
import { cardOf } from "../lib/matchCards.js";
import { ErrorBoundary } from "../ui/ErrorBoundary.jsx";
import { ScorebookImportView, ScorebookPanel } from "./scorebook.jsx";
import { clearCoach, peekCoach } from "../lib/cockpitNav.js";
import { APP_MATCHES, appPath, parseAppPath } from "../lib/matchTabs.js";
import { navigate, usePath } from "../lib/route.js";
import { followAddress, stepNow, stepOut, useBackCloses } from "../lib/steps.js";
import { cameInto, backTo, openedInside, pageName, useCameFrom } from "../lib/backStack.js";

const FirstAiders = lazy(() => import("./firstaid/PutOn.jsx").then((m) => ({ default: m.FirstAiders })));

function MatchCentreView({ role, onOpenScorer, onNavProfile, onNav = null }) {
  useTheme();
  // Read through the choke point: row-scoped and column-masked for this
  // principal. Importing the raw constant here would bypass both.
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
  // CRI-1.3: the address (see setOpenM below), read first: the duties scroll and the open fixture both follow it.
  const path = usePath();
  const route = parseAppPath(path);
  const [filter, setFilter] = useState("all");
  useEffect(() => {
    const want = peekCoach();
    const m = want ? MATCHES.find((x) => x.id === want.matchId) : null;
    if (!want || !m) return;
    clearCoach();
    if (want.view === "duties") {
      // The Readiness screen's row: the fixture, on its Match details tab, its duties brought into view.
      openDuties(m, true);
      return;
    }
    // GA-I36 O7: the fixture opens on its Corrections sheet.
    if (want.view === "corrections") { setCoachOn({ tab: null, drawer: false, corrections: true }); setOpenM(m, null, true); return; }
    // OFFICIAL_RESULT: a results row opens the fixture, where its Official result panel is.
    if (want.view === "result") { setCoachOn({ tab: null, drawer: false }); setOpenM(m, null, true); return; }
    setCoachOn({ tab: "coach", drawer: want.drawer, hurt: want.hurt ?? null });
    setOpenM(m, "coach", true);
    // Taken once the fixtures have loaded: the handlers it calls are this render's, and need not re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [MATCHES]);
  // A fixture opened on its duties (the Readiness screen's row, a coach's signal card) has its duty roster scrolled
  // into view on its Match details tab once it is drawn (the effect after `openM` below), and held there while the
  // page is still arriving (lib/holdInView.js), 8 s at most.
  // `wantDetails` names the fixture whose duties were asked for, and `dutiesAsked` counts the asks, so an ask for
  // the fixture whose tab is already open scrolls at once rather than lying in wait for a later visit.
  const wantDetails = useRef(/** @type {string | null} */ (null));
  const [dutiesAsked, askDuties] = useState(0);
  // A coach's signal card (S8, GA-I27 §5.2) opens this fixture's duties, as the Readiness screen's row does: the
  // fixture's Match details tab, where its duty roster is (the list rework, 16 Dec 2026).
  const openDuties = (m, sent = false) => { wantDetails.current = m.id; askDuties((n) => n + 1); setCoachOn(null); setOpenM(m, "details", sent === true); };
  const detailsTab = route?.tab === "details" ? route.matchId : null;
  // The fixture open in the Match Centre's own view (views/matchcentre/):
  // the board, the scorecard, the commentary and the rest, in six tabs. It
  // replaced the Scorecard modal (step 3c).
  const [openM,    holdM]       = useState(null);
  // The duties scroll, armed only once the fixture asked for is the one drawn. The address moves a render before
  // the fixture is held (the route effect below holds it), so an effect keyed on the address alone armed on the list,
  // watched a page that was then replaced, and was disarmed by the next render: the roster was left where the page
  // put it (PR #492, at 659px of 844 on a phone). Armed, it is let go by the person, by its clock, or by leaving the
  // page, never by a render; 8 s and not 1.5 s, because the match page's own reads (its facts, its officials, the
  // blocks above the roster) land after the page is drawn.
  const armed = useRef(/** @type {null | (() => void)} */ (null));
  const openId = openM?.id ?? null;
  useEffect(() => {
    // Off that fixture's details tab (Back, another tab, another fixture), the hold is over: it never waits for a return.
    if (!detailsTab || openId !== detailsTab) armed.current?.();
    if (!wantDetails.current || wantDetails.current !== detailsTab || openId !== detailsTab) return;
    wantDetails.current = null;
    armed.current?.();
    armed.current = holdInView(
      () => document.querySelector('[data-testid="duty-roster"]') ?? document.querySelector('[data-testid="match-details"]'),
      [document.querySelector('[data-testid="match-view"]') ?? document.querySelector(".os-page") ?? document.body]);
  }, [detailsTab, dutiesAsked, openId]);
  useEffect(() => () => armed.current?.(), []);
  // CRI-1.3: an open fixture has an address, /app/matches/:id and one more
  // segment per tab (lib/matchTabs.js), so a link opens the tab and the back
  // button goes back a tab, then to the list. Opening and closing go through
  // the address; the address, moved by the back button or a link, opens or
  // closes the fixture (the effect below).
  // Slice 12b (DESIGN_DIRECTION §2.1): the fixture's Back names where he came from. One this page opened on
  // arriving (Today's card, a notice, a To-resolve row, its address) names the page before it and goes back there;
  // one opened from this list names Matches and closes to it, and so does a direct link, which has no page before.
  const came = useCameFrom();
  const [arrived, setArrived] = useState(() => stepNow()?.up == null && cameInto("matches", route?.matchId ?? null, { door: !!peekCoach() }));
  // An arrival forgets what the list opened on an earlier visit, so the pad closing over it finds it arrived again.
  useEffect(() => { if (arrived) openedInside("matches", null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** `sent`: another page sent him to this fixture. That was one step, so its address takes the list's place. */
  const setOpenM = (m, tab = null, sent = false) => {
    holdM(m);
    if (!m) { setArrived(false); openedInside("matches", null); }
    if (m && sent && stepNow()) followAddress(appPath(m.id, tab)); else navigate(m ? appPath(m.id, tab) : APP_MATCHES);
  };
  /** A fixture opened from this page itself (the list, a "next fixture" link): its Back is Matches. */
  const openHere = (m) => { setArrived(false); openedInside("matches", m.id); returnTo.current = m.id; setOpenM(m); };
  // Back from a fixture this list opened puts focus on the card that opened it, not the top of the page: a keyboard
  // or screen-reader user carries on down the list from where he was (the list rework, 16 Dec 2026).
  const returnTo = useRef(/** @type {string | null} */ (null));
  useEffect(() => {
    if (openM || !returnTo.current) return undefined;
    const id = returnTo.current;
    returnTo.current = null;
    const f = requestAnimationFrame(() => /** @type {HTMLElement | null} */ (document.querySelector(`[data-testid="mc-open-${id}"]`))?.focus());
    return () => cancelAnimationFrame(f);
  }, [openM]);
  // A paper scorebook being imported for a fixture (SCRBRD-120): its own
  // screens, opened from the fixture's side panel.
  const [sbOpen,   setSbOpen]   = useState(null);
  // The Dashboard's match-day card sends the coach to a fixture's Coach tab
  // (SCRBRD-136): taken once the fixtures have loaded, then forgotten.
  const [coachOn, setCoachOn] = useState(/** @type {{tab: string | null, drawer: boolean, corrections?: boolean, hurt?: string | null} | null} */ (null));
  useEffect(() => {
    const id = route?.matchId ?? null;
    if (id === (openM?.id ?? null)) return;
    if (!id) { holdM(null); setCoachOn(null); setArrived(false); return; }
    // A fixture this person's fixtures read does not hold stays unopened: the list, as for any other.
    const m = MATCHES.find((x) => x.id === id);
    if (m) holdM(m);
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
  const [scheduleOpen, setScheduleOpen] = useState(takeArrange);
  // Same courtesy, for the amend side: which schools this person could move a
  // fixture for at all. The host/away distinction inside that is not visible
  // to the client (match.school_id means "the host", never "us" — see the
  // matches read) so this only narrows to "a school you hold fixture.update
  // at"; an away school's own attempt is still refused by match_update() in
  // db/09, same as it always was.
  // SuperAdmin's assignment names no school, and the server reads it as every one (app_can()), so he is offered it on
  // any fixture (Kameel, 26 Dec 2026: he could not call a match off).
  const amendSchools = schoolsWhere("fixture.update"), amendsAll = reachesEverySchool("fixture.update");
  const mayAmend = (/** @type {any} */ m) => holdsCapability(role, "fixture.update") && (amendsAll || amendSchools.some((s) => s.id === m.schoolId));
  // Which fixture's dossier is open. Offered on a fixture that has not been
  // played, to a person whose role holds opposition.read — and that is ALL
  // the client decides. Whether there is anything to read is answered by two
  // SECURITY DEFINER functions against this exact fixture, so the button can
  // open a panel that says "not you", "not yet" or "not this opponent", the
  // same way canScore() offers a scorer button the database may still refuse.
  const [dossierM, setDossierM] = useState(null);
  // The switches: Opposition intelligence switched off is hidden (Kameel, 13 Nov 2026), now by the inspector's
  // gate (withSwitches), so its "other side" block is not drawn; the coach's filters read the same gate.
  const { features } = useFeatures();
  // A side's own results, opened from a fixture's "Onward" links
  // (SCRBRD-100 item 4) — the Match Centre list, already filtered to
  // "complete" and to that side. Cleared by picking any other status pill.
  const [teamFilter, setTeamFilter] = useState(null);
  // Slice 27, the scorer's desk (lib/scorerDesk.js): a scorer's bundle filters by Assigned, Live, Set-up and To
  // verify; everyone else keeps All, Live, Upcoming, Complete. "To verify" asks each live fixture's fold, so the
  // folds are of every live fixture on the read, not only the ones the filter shows (a filter cannot need itself).
  const desk = isDeskReader((cap) => holdsCapability(role, cap));
  // Asked only for the desk: nobody else's list reads who is officiating (lib/live.js useLive, a null resource).
  const officialsRead = useLive(desk ? "officials" : null, role, matchesNonce);
  const me = profile();
  const liveIds = signedIn() ? MATCHES.filter((m) => m.status === "live").map((m) => m.id) : [];
  const liveFolds = useLiveFolds(liveIds, matchesNonce);
  const foldOf = (m) => (liveFolds[m.id]?.innings?.length ? liveFolds[m.id] : null);
  const deskSays = (m) => ({
    // The demonstration has no session: the demo scorer's fixtures are his side's, and none is an appointment.
    appointed: signedIn() && !!appointmentOf(m, { assignments: me?.assignments ?? [], officials: officialsRead.rows, userId: me?.user?.id ?? null }),
    scores: signedIn() ? mayEnterScoring(me?.assignments, m) : canScore(role) && ENTERABLE.includes(m.status),
    decided: decidedOn(m, foldOf(m)),
  });
  // Slice 26: the coach's two filters, by the cockpit's gate over each fixture (lib/matchInspector.js inCoachFilter).
  // Offered to a reader whose assignments cover a side of any fixture on the list; "Selection due" reads whether a
  // sheet is on record from the same match_duties read the readiness chips make, for the fixtures that could be due.
  const nowMs = Date.now();
  const gateOf = (m) => (signedIn() ? withSwitches(cockpitGate(profile()?.assignments, m), features) : null);
  const coachReader = signedIn() && MATCHES.some((m) => gateOf(m));
  const mayBeDue = coachReader ? MATCHES.filter((m) => gateOf(m)?.panels?.select && isWithin(m, nowMs, 7)).map((m) => m.id) : [];
  const { coverage: sheetCover } = useDutyCoverage(mayBeDue, role, matchesNonce);
  const sheetOnRecord = (m) => { const c = sheetCover.get(m.id); return !c || c.error ? null : c.rows.some((r) => r.duty === "squad"); };
  // The strip: the scorer's desk's five for a scorer's bundle; everyone else the list's four, and a coach's two after.
  const FILTERS = desk ? DESK_FILTERS
    : ["all", "live", "upcoming", "complete", ...(coachReader ? ["selection", "review"] : [])].map((key) => ({ key, label: FILTER_WORDS[key] ?? key }));
  const inFilter = (m) => (desk ? inDeskFilter(filter, m, deskSays(m))
    : filter === "all" ? true
    : filter === "selection" || filter === "review" ? inCoachFilter(filter, m, { gate: gateOf(m), sheetOnRecord: sheetOnRecord(m), now: nowMs })
    : filter === "complete" ? kindOf(m, nowMs) === "completed"
    : m.status === filter && kindOf(m, nowMs) === filter);
  const filtered = MATCHES.filter(inFilter)
    .filter(m=>!teamFilter || sidesOf(m).home.full===teamFilter || sidesOf(m).away.full===teamFilter);
  // The list rework (16 Dec 2026): what the filter keeps, in sections, Live, Today, Coming up (soonest first) and
  // Completed (latest first; one whose day has gone by is there, whatever its record says), each left out when it has nothing (lib/matchCentre.js listSections). A phone opened on
  // match day finds the live card at the top, not under every fixture of the next fortnight.
  const sections = listSections(filtered, nowMs);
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
  // Opens a fixture's own Match Centre: the "next fixture" links (item 4), the empty list's rows and, from the list
  // itself, a tap on the fixture's card.
  const openFixture = (m) => openHere(m);
  // CRI-1.4, and the list since (Kameel, 6 Nov): a fixture's scorer button — the match page's "Enter scoring"
  // and the list's "Open Live Scorer" alike — only where one of this person's assignments grants the scoring
  // routes' own capability over THAT fixture (lib/enterScoring.js). The demonstration has no session and no
  // server to refuse it, so its role decides there.
  const scoresHere = (m) => (signedIn() ? mayEnterScoring(profile()?.assignments, m) : canScore(role) && ENTERABLE.includes(m.status));
  const teamResults = (label) => { setOpenM(null); setTeamFilter(label); setFilter("complete"); };
  const closeBook = () => { setSbOpen(null); setMatchesNonce(n=>n+1); };
  useBackCloses(!!sbOpen, closeBook, { name: pageName("matches") });
  if (sbOpen) {
    return (
      <ScorebookImportView importId={sbOpen.id} match={sbOpen.match}
        onClose={closeBook}/>
    );
  }
  if (openM) {
    // The row as the list has it now, so a live fixture that has moved on
    // (a result, a new status) is the one the view shows.
    const fresh = MATCHES.find((m) => m.id === openM.id) ?? openM;
    const enters = scoresHere(fresh);
    const back = backTo({ here: "matches", arrived, came, close: () => { setCoachOn(null); stepOut(() => setOpenM(null)); } });
    const fold = foldOf(fresh);
    // The list rework (16 Dec 2026): the fixture's inspector, which a tap on its card opened beside the list, is
    // its page's Match details tab now, with the fixture's tools that followed it, unchanged. It draws no header and
    // no "Open match": the page is the match (inspector/Inspector.jsx).
    const details = (<>
      {/* His own side's friendly, on the day (db/225): first, for a morning with rain in it. Nothing for anybody else. */}
      {fresh.live&&<DayCall key={`day-${fresh.id}`} match={fresh} onChanged={()=>setMatchesNonce(n=>n+1)}/>}
      <Inspector match={fresh} role={role} nonce={matchesNonce} scores={enters} decided={decidedOn(fresh, fold)}
        onArrange={()=>setScheduleOpen(true)} onReport={()=>setReportM(fresh)} onDossier={()=>setDossierM(fresh)}>
        {/* Its day gone by with no result: what the record says, and what he can do about it. */}
        {signedIn()&&fresh.live&&<PastMatchCard match={fresh} scores={enters} mayChange={mayChangeFixture(profile()?.assignments, fresh)} onOpenPad={onOpenScorer?()=>onOpenScorer(fresh):null}/>}
        {/* Rescheduling and calling off — fixture.update, at the HOST's
            own school. mayAmend() is a courtesy filter, not the gate:
            match_update() in db/09 refuses an away school's attempt
            regardless, and would refuse this one too if the courtesy
            check above were ever wrong. The row as the list has it now:
            a fixture just postponed offers its new-date path (db/133). */}
        {mayAmend(fresh)&&(
          <RescheduleFixture key={fresh.id} match={fresh} role={role} onNav={onNav} grounds={GROUNDS} onChanged={()=>setMatchesNonce(n=>n+1)}/>
        )}
        {/* The side, the opponent, the format or the overs typed wrong, until
            the pad begins (db/219). The same courtesy; the database decides. */}
        {mayAmend(fresh)&&(fresh.status==="upcoming"||fresh.status==="postponed")&&(
          <PutRightFixture key={`right-${fresh.id}`} match={fresh} onChanged={()=>setMatchesNonce(n=>n+1)}/>
        )}
        {/* Umpires and a scorer, one on or one off, and the school's own
            umpires (db/222). A courtesy; the database decides. */}
        {fresh.live&&holdsCapability(role,"officiating.assign")&&schoolsWhere("officiating.assign").some(s=>s.id===fresh.schoolId)&&(
          <MatchOfficials key={`officials-${fresh.id}`} match={fresh}/>
        )}
        {/* A first-aider for this match (db/239), by either school's keeper, or its principal where it has no second
            one: whoever may record a certificate is asked about first. The database decides. */}
        {fresh.live&&["officiating.assign","clearance.manage"].some(c=>schoolsWhere(c).some(s=>s.id===fresh.schoolId||s.id===fresh.awaySchoolId))&&(
          <Suspense fallback={null}><FirstAiders key={`first-aider-${fresh.id}`} match={fresh} ask={!schoolsWhere("officiating.assign").some(s=>s.id===fresh.schoolId||s.id===fresh.awaySchoolId)}/></Suspense>
        )}
        {/* Pro mode (db/170): the side's coach or the office asks, before the
            toss, for the shot and the field on every ball. couldAskProMode()
            is a courtesy; match_capture_request() decides. */}
        {fresh.live&&fresh.status==="upcoming"&&fresh.mySide!=="away"&&couldAskProMode(fresh.schoolId,fresh.homeTeam)&&(
          <ProModeControl key={`${fresh.id}-${fresh.captureProfile ?? "none"}`} match={fresh} onChanged={()=>setMatchesNonce(n=>n+1)}/>
        )}
        {/* Each of these side panels has its own error boundary, so one
            that fails to draw is a card in its place and the rest of
            the details stay. */}
        {/* SCRBRD-083: a side on the public pages, for broadcast.publish
            holders. fixture_publish() (db/47) is the gate. */}
        <ErrorBoundary name="publication"><PublishPanel matchId={fresh.id} role={role} schools={{ home: fresh.schoolId, away: fresh.awaySchoolId }}/></ErrorBoundary>
        {/* SCRBRD-003. Offered only to whoever holds scoring.amend.approve
            — see quarantine.jsx for why that check is a courtesy and not
            the gate. Placed in Match Centre rather than the live pad: a
            stale-epoch ball is reviewed after the fact, by the person who
            approves corrections, not by the scorer mid-over. */}
        <ErrorBoundary name="quarantine"><QuarantinePanel matchId={fresh.id} role={role}/></ErrorBoundary>
        <ErrorBoundary name="review"><DrsPanel matchId={fresh.id} role={role}/></ErrorBoundary>
        <ErrorBoundary name="incident report"><ReportIncident match={fresh} role={role}/></ErrorBoundary>
        {/* SCRBRD-120. A played fixture's paper scorebook, typed beside
            photos of its pages and confirmed by a second person. Drawn
            only when the API lists the fixture's imports (module on,
            this person's to see); see views/scorebook.jsx. */}
        <ErrorBoundary name="scorebook"><ScorebookPanel match={fresh} onOpen={(id)=>setSbOpen({ id, match: fresh })}/></ErrorBoundary>
      </Inspector></>
    );
    return (
      <>
      <MatchView match={fresh} role={role} onClose={back.go} backLabel={back.name} canScoreIt={enters}
        initialTab={coachOn?.tab ?? null} initialDrawer={coachOn?.drawer ?? false} initialCorrections={coachOn?.corrections ?? false} initialHurt={coachOn?.hurt ?? null}
        // The fixture's bare address is its default tab (slice 10: the Coach tab until the first ball, for its coach).
        route={{ tab: route?.matchId === fresh.id ? route.tab : null, setTab: (t, home) => navigate(appPath(fresh.id, t, home)) }}
        onOpenScorer={onOpenScorer} onNavProfile={onNavProfile} onNav={onNav} onOpenDuties={openDuties}
        // SECOND_SCORER (db/183): the check book's pad, opened only once the server has opened the book.
        onKeepCheckBook={onOpenScorer ? (m) => onOpenScorer({ ...m, checkBook: true }) : null}
        matches={MATCHES} onOpenFixture={openFixture} onTeamResults={teamResults} onChanged={() => setMatchesNonce((n) => n + 1)}
        details={details}/>
      {/* What the Match details tab's blocks open: the report, the dossier, and a called-off fixture's replacement. */}
      {reportM&&<PostMatchReport match={reportM} role={role} onClose={()=>setReportM(null)}
        onNavProfile={(id)=>{setReportM(null);onNavProfile&&onNavProfile(id);}}
        matches={MATCHES} onOpenFixture={(m)=>{setReportM(null);openFixture(m);}} onTeamResults={(l)=>{setReportM(null);teamResults(l);}}/>}
      {dossierM&&<OppositionDossier match={dossierM} role={role} onClose={()=>setDossierM(null)}/>}
      {scheduleOpen&&(
        <AddFixtureModal fixtureSchools={fixtureSchools} grounds={GROUNDS} matches={MATCHES}
          onClose={()=>setScheduleOpen(false)}
          onCreated={()=>{setScheduleOpen(false);setMatchesNonce(n=>n+1);}}/>
      )}
      </>
    );
  }
  const liveNow = MATCHES.filter((m) => m.status === "live" && kindOf(m, nowMs) === "live").length;
  // No fixture at all, and the list was read: the two captains at the toss, not a match being played.
  const nothingYet = MATCHES.length === 0 && ["ok","empty"].includes(matchesSaid.state);
  const mayArrange = holdsCapability(role,"fixture.create"), mayPractise = canScore(role) && !!onOpenScorer;
  return (
    <div className="os-page">
      <PageBand picture={nothingYet ? "toss" : filter === "complete" ? "scoreboard" : "matches"} title="Matches" line={liveNow ? `${liveNow} live now` : null}
        action={nothingYet ? null : mayArrange ? <Btn onClick={()=>setScheduleOpen(true)}>Arrange a fixture</Btn>
          : mayPractise ? <Btn onClick={()=>onOpenScorer(null)} data-testid="mc-pad-start">Practice match</Btn> : null}
        // The pad's own start screen, for a match that is no fixture on this list (its own, or an international).
        // Only for a role that may score at all. Quiet beside "Arrange a fixture": a page has one filled button.
        more={!nothingYet&&mayArrange&&mayPractise ? <Btn variant="ghost" onClick={()=>onOpenScorer(null)} data-testid="mc-pad-start">Practice match</Btn> : null}/>
      {/* No match at all: one thing to say, and the button that does something about it. The filters and the two
          "nothing here" cards would only repeat it. */}
      {nothingYet&&(
        <Card data-testid="mc-nomatches">
          <EmptyState title="No matches arranged yet."
            sub={mayArrange ? "Arrange the first one and it shows here, with the team sheet and the score."
              : "The first one shows here when the school office or the director of sport arranges it."}
            action={(mayArrange||mayPractise) ? <div style={{display:"flex",gap:"10px",flexWrap:"wrap"}}>
              {mayArrange&&<Btn onClick={()=>setScheduleOpen(true)}>Arrange a fixture</Btn>}
              {mayPractise&&<Btn variant={mayArrange?"ghost":undefined} onClick={()=>onOpenScorer(null)} data-testid="mc-pad-start">Practice match</Btn>}
            </div> : null}/>
        </Card>
      )}
      {!nothingYet&&<div style={{display:"flex",gap:"6px",marginBottom:"20px",flexWrap:"wrap",alignItems:"center"}}>
        {FILTERS.map(({key:f,label})=>(
          <button key={f} onClick={()=>{setFilter(f);setTeamFilter(null);}} data-testid={`mc-filter-${f}`} aria-pressed={filter===f&&!teamFilter} className="pressBtn" style={{minHeight:"44px",
            padding:"5px 14px",borderRadius:D.pill,border:`1px solid ${filter===f&&!teamFilter?D.chosenEdge:D.border}`,
            background:filter===f&&!teamFilter?D.chosen:"transparent",cursor:"pointer",
            fontFamily:D.body,fontSize:"12px",fontWeight:filter===f?600:400,
            color:filter===f?D.textPrimary:D.textMuted,
          }}>{label}</button>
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
      </div>}
      {scheduleOpen&&(
        <AddFixtureModal fixtureSchools={fixtureSchools} grounds={GROUNDS} matches={MATCHES}
          onClose={()=>setScheduleOpen(false)}
          onCreated={()=>{setScheduleOpen(false);setMatchesNonce(n=>n+1);}}/>
      )}
      <div style={{display:"flex",flexDirection:"column",gap:"12px"}}>
        {/* Redesign slice 1 (DESIGN_DIRECTION §2.2, §2.3): each fixture is the match card's row, on one panel with
            hairlines between, not a card each. The list rework (16 Dec 2026): the panels are the list's sections,
            Live, Today, Coming up and Results, each headed and left out when empty; a tap on a row opens the match
            (the card is one button, keyboard and all), and its one action, where there is one, is the scorer's
            "Resume scoring" or "Start scoring". Everything else about the fixture (its weather, its bus, the report,
            the dossier, its duties) is on the match's Match details tab. */}
        {filtered.length>0&&(
          <div data-testid="mc-list" style={{display:"flex",flexDirection:"column",gap:T.space.lg}}>
            {sections.map((sec)=>(
              <div key={sec.key} data-testid={`mc-section-${sec.key}`} style={{display:"grid",gap:T.space.sm}}>
                <h3 id={`mc-section-${sec.key}-h`} style={{...T.role.label,color:T.content.secondary,margin:0}}>{sec.label}</h3>
                <div role="list" aria-labelledby={`mc-section-${sec.key}-h`}
                  style={{background:T.surface.raised,border:`1px solid ${T.line.normal}`,borderRadius:T.radius.lg,overflow:"hidden"}}>
                  {sec.rows.map((m,n)=>{
                    const isLive = m.status==="live";
                    const sides = sidesOf(m);
                    const said = results[m.id] ?? null;
                    const scores = !signedIn() ? demoScores(m) : null;
                    // A scheduled fixture is offered too, because that is when scoring actually begins — you open the pad
                    // at the toss. Whether this person MAY score it is decided by the database when the scorer claims it;
                    // scoresHere() only decides whether to offer the button (over this fixture, by the routes' own
                    // capability), and being wrong shows a button that then says no, never the wrong data.
                    // Slice 4: a live fixture whose log decides it is the coach's to confirm, not anybody's to score or
                    // take over: its row is "Provisional" (the fold says so) and the tap opens it.
                    const fold = liveFolds[m.id]?.innings?.length ? liveFolds[m.id] : null;
                    const decided = decidedOn(m, fold);
                    // One whose day has gone by is opened first, never scored from the list by accident (Kameel, 26 Dec).
                    const scoring = (isLive||m.status==="upcoming")&&kindOf(m,nowMs)!=="completed"&&!decided&&scoresHere(m)
                      ? { label: isLive ? "Resume scoring" : "Start scoring", testid: `mc-score-${m.id}`, pad: m, onClick: () => onOpenScorer&&onOpenScorer(m) } : null;
                    return (
                      <div key={m.id} role="listitem" style={{padding:`0 ${T.space.lg}`}}>
                        <MatchCard size="row" match={m} innings={said?.innings ?? null} resultSaid={said?.text ?? null} scores={scores}
                          fold={fold}
                          testid={`match-card-${m.id}`} statusTestid={`mc-card-status-${m.id}`} last={n===sec.rows.length-1}
                          onOpen={()=>openHere(m)} openTestid={`mc-open-${m.id}`}
                          openLabel={`Open ${sides.home.full} v ${sides.away.full}, ${humanDate(m.date)}`}
                          action={scoring}/>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {/* SCRBRD-100 item 1: never a blank panel. Whatever emptied this
            list — no live match, no fixture of this status, or a team
            filter with nothing to show — it points at what the list's own
            read already has: the next fixtures and the last results. */}
        {!nothingYet&&filtered.length===0&&(["ok","empty"].includes(matchesSaid.state)
          ? (desk && emptyWords(filter)
            ? <Card data-testid="mc-desk-empty"><p style={{...T.role.body,color:T.content.secondary,margin:0}}>{emptyWords(filter)}</p></Card>
            : <NoMatchesPanel matches={MATCHES} filter={filter} teamFilter={teamFilter} onOpen={openFixture}/>)
          : <Card data-testid="mc-read-state-card"><ReadState read={matchesSaid} icon="trophy" testId="mc-read-state" onRetry={()=>setMatchesNonce(n=>n+1)}/></Card>)}
      </div>
    </div>
  );
}

/**
 * "The Match Centre list with nothing live points to upcoming fixtures and
 * recent results" (SCRBRD-100 item 1) — using `matches`, the same rows the
 * list already read; never a second fetch, and never a blank panel.
 */
/** The filter pills' words (slice 26 adds the coach's two). */
const FILTER_WORDS = { all: "All", live: "Live", upcoming: "Upcoming", complete: "Completed", selection: "Selection due", review: "To review" };

function NoMatchesPanel({ matches, filter, teamFilter, onOpen }) {
  const { upcoming, recent } = upcomingAndRecent(matches, { limit: 3 });
  const heading = teamFilter ? `No results yet for ${teamFilter}.`
    : filter==="live" ? "Nothing live right now."
    : filter==="upcoming" ? "No upcoming fixtures scheduled."
    : filter==="complete" ? "No results yet."
    : filter==="selection" ? "No side is due to be picked this week."
    : filter==="review" ? "No match of yours to review from the last two weeks."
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
