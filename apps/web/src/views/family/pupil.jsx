/**
 * THE PUPIL'S APP — his passport and his Saturday (redesign step 4, phase A;
 * docs/design/STEP4_parent_pupil.md §2.2): Home (S1, without the check-in
 * card), Matches (S2, opening S3's fixture and the Match Centre) and My
 * profile, his whole career and "About me" on one page (Kameel, 30 Dec 2026:
 * Passport and Me were two pages, and neither could be found).
 *
 * Everything about HIM comes through his `selfaccess` assignment, which
 * names him and nobody else; everything about the TEAM through `player` —
 * the fixture list, the team sheet, the bus. Neither carries a team-mate's
 * availability, injury, fitness or return date (K3, db/55), and nothing here
 * asks for one: the team sheet is names and places.
 *
 * The words are chosen so a nine-year-old can read them and an
 * eighteen-year-old is not patronised (§1.2).
 */
import { Suspense, useEffect, useRef, useState } from "react";
import { lazyAgain } from "../../lib/lazyAgain.jsx";
import { T } from "../../design/tokens.js";
import { readLive, useLive, useRatings } from "../../lib/live.js";
import { signedIn } from "../../lib/api.js";
import { profile } from "../../lib/session.js";
import { askAbout, takeAbout } from "../../lib/meDoor.js";
import { whatHeIs } from "../../lib/showAs.js";
import { CareerPage, ProfileHead, Shape } from "../me/career.jsx";
import { FitnessTests, useFitness } from "./fitness.jsx";
import { Fold } from "../me/fold.jsx";
import { fixtureDoorTo, fixturesOf, ownRecordId } from "../../lib/family.js";
import { Action, Back, Card, Line, NoneOr, Page, Title } from "./parts.jsx";
import { pageName } from "../../lib/backStack.js";
import { openAgain, useBackCloses } from "../../lib/steps.js";
import { againWords, useOpenAgain } from "./openAgain.js";
import { readState } from "../../lib/readState.js";
import { InjuryLine, LastMatchCard, LiveCard, NextFixtureCard, NoticesCard, SeasonCard, TrainingCard } from "./cards.jsx";
import { ChildMatches, FixtureDetail, MatchFor } from "./matches.jsx";
import { Health, TheirRecord, useCorrectedOn } from "./childfile.jsx";
import { correctedWords } from "@scrbrd/policy/date-of-birth";
import { MyLiftLine } from "../lifts.jsx";
import { CaptainCard, CaptainNames, captainFixture, useCaptaincy } from "./captain.jsx";
import { TodoCard, useTodoList } from "./todo.jsx";
import { leadOf } from "../../lib/homeLead.js";
import { owes } from "../../lib/todo.js";
import { Compare } from "../compare.jsx";
import { BoardsAt } from "./boards.jsx";
import { RecordBoards } from "../records.jsx";
import { AppointedCard, AppointedOnMatch } from "./scoring.jsx";
import { DsoCard } from "./dso.jsx";
import { EighteenCard, HealthConsentSection } from "../healthconsent.jsx";
// Slice 24d: where his record may travel, from Settings, under the same test (ownRecordsOf). childfile.jsx imports it already.
import { PassportTab } from "../SettingsView.jsx";
import { ownRecordsOf } from "../../lib/held.js";
import { navOff, useFeatures } from "../../lib/features.js";
// What he reads about himself, his parent reads too (db/207): one drawing of each.
import { BowlingLoad, ConductRecord, RatingsLine, SharedNotes, SkillsView } from "./hesees.jsx";

// His News (docs/design/NEWSFEED.md slice 3), after the first screen, where "Posted" was: every post it listed is in it.
const ChildNews = lazyAgain(() => import("./news.jsx").then((m) => ({ default: m.ChildNews })));
const FirstAidDoor = lazyAgain(() => import("../firstaid/FirstAid.jsx").then((m) => ({ default: m.FirstAidDoor })));

/** The pupil himself, in the shape the shared cards take: his own player row, asked for by itself. */
function useSelf(role) {
  const id = ownRecordId();
  const { rows, loading, error } = useLive("players", role, 0, id ? { playerId: id } : null);
  const p = id ? rows.find((r) => r.id === id) : null;
  const me = p ? { id: p.id, name: p.name, knownAs: null, team: p.team, school: p.school, schoolName: p.schoolName,
    batHand: p.batHand, bowlStyle: p.bowlStyle, bowlArm: p.bowlArm, squadNo: p.squadNo ?? null, role: p.role ?? null } : null;
  return { me, loading, error };
}

function NoSelf({ loading, error, testid }) {
  return (
    <Page testid={testid}>
      <Card label="Your record">
        {!signedIn() ? <Line>Sign in to see your record. The demo has no real players.</Line>
          : loading ? <Line quiet>Reading your record…</Line>
          : error ? <Line quiet>Your record would not load. Try again in a moment.</Line>
          : <Line>Your account is not linked to your own record yet. Ask the school office.</Line>}
      </Card>
    </Page>
  );
}

// ── S1 · Home ──────────────────────────────────────────

export function PupilHome({ role, onNav, onOpenScorer }) {
  const { me, loading, error } = useSelf(role);
  // Retry bumps this nonce: the same read again, same role, same params.
  const [nonce, setNonce] = useState(0);
  const matchesRead = useLive("matches", role, nonce, null, { keep: true });
  const { rows: matches } = matchesRead;
  const [open, setOpen] = useState(null);
  useBackCloses(!!open && !!me, () => setOpen(null), { name: pageName("myhome"), again: open && me && againWords(open.kind, open.match, me) });
  useOpenAgain(matches, me ? [me] : [], (match, _me, kind) => setOpen({ kind, match }));
  if (!me) return <NoSelf loading={loading} error={error} testid="pupil-home"/>;
  if (open?.kind === "match") {
    return (
      <>
        <AppointedOnMatch role={role} match={open.match} onOpenScorer={onOpenScorer}/>
        <MatchFor match={open.match} child={me} role={role} self matches={matches} backLabel={pageName("myhome")} onBack={() => setOpen(null)} tab={open.tab ?? null}/>
      </>
    );
  }
  if (open?.kind === "fixture") {
    return (
      <Page testid="pupil-home">
        <AppointedOnMatch role={role} match={open.match} onOpenScorer={onOpenScorer}/>
        <FixtureDetail match={open.match} child={me} role={role} self backLabel={pageName("myhome")} onBack={() => setOpen(null)}/>
      </Page>
    );
  }
  return <PupilHomeBody me={me} role={role} onNav={onNav} onOpenScorer={onOpenScorer} matches={matches} matchesRead={matchesRead}
    retry={() => setNonce((n) => n + 1)} setOpen={setOpen}/>;
}

/**
 * His Home (redesign slice 8; the role reviews' direction §2.6, §3.1): one
 * lead, chosen by his match day (lib/homeLead.js), then what is asked of him,
 * then the quiet rest, then the DSO card. Its own component, so the day's
 * reads (hooks) are made for him alone, once he is known.
 */
function PupilHomeBody({ me, role, onNav, onOpenScorer, matches, matchesRead, retry, setOpen }) {
  const now = Date.now();
  // SCRBRD-138 §1.2: the gate, read once here, from his own honour row; nothing server-side widens.
  const { cap } = useCaptaincy(me, role, undefined);
  // GA-I20 A1 (D12): his own list, read once; the lead asks it whether the next fixture's answer is owed.
  const todo = useTodoList({ child: me, matches, matchesRead, now, self: true });
  const next = fixturesOf(matches, me, now).upcoming[0] ?? null;
  // Slice 9: an answer given in the lead keeps the lead where it is for this visit (the row does not move), while the
  // list reads again so its count is true.
  const [answeredHere, setAnsweredHere] = useState(/** @type {string | null} */ (null));
  const owed = owes(todo.t, next?.id) || (next != null && answeredHere === next.id);
  const lead = leadOf({ matches, child: me, now, captain: !!cap && !!captainFixture(me, matches, now), owed });
  const onAnswered = () => { setAnsweredHere(next?.id ?? null); todo.retry(); };
  const toMatch = (m) => setOpen({ kind: "match", match: m });
  const toFixture = (m) => setOpen({ kind: "fixture", match: m });
  const captainCard = (place) => <CaptainCard cap={cap} me={me} role={role} matches={matches} now={now} place={place} onOpen={(m, kind) => setOpen({ kind, match: m })}/>;
  // His next fixture's trip, as the card's own line read it: his News says when the bus goes, and asks nothing.
  const [trip, setTrip] = useState(/** @type {any} */ (null));
  const nextCard = (weight) => (
    <NextFixtureCard child={me} matches={matches} role={role} self now={now} onTrip={setTrip} onOpen={toFixture} weight={weight} cardAbove={lead.kind === "captain"} onAnswered={onAnswered}
      said={readState(matchesRead, { what: "the fixtures" })} onRetry={retry}/>
  );
  const lastCard = (weight) => <LastMatchCard child={me} matches={matches} self now={now} onOpen={toMatch} weight={weight}/>;
  return (
    <Page testid="pupil-home">
      <header style={{ display: "grid", gap: "2px" }}>
        <Title testid="pupil-name">{me.name}</Title>
        <Line quiet>{[me.schoolName, me.team].filter(Boolean).join(" · ")}</Line>
        {/* Question 6 (a): his open injury, one quiet line, opening his own Health on Me. */}
        <InjuryLine child={me} role={role} onOpen={onNav ? () => { askAbout(); onNav("me"); } : null}/>
      </header>
      {/* db/254: a pupil with a certificate may be the first-aider, on the day above everything else. */}
      <Suspense fallback={null}><FirstAidDoor/></Suspense>
      {/* The lead: exactly one block (§2.6). */}
      {lead.kind === "live" && <LiveCard child={me} matches={matches} self now={now} onFollow={toMatch} under={lead.captainUnder ? captainCard("under") : null}/>}
      {lead.kind === "captain" && captainCard("lead")}
      {lead.kind === "result" && lastCard("lead")}
      {(lead.kind === "next" || lead.kind === "none") && nextCard("lead")}
      {/* While he may name the Player of the Match (Kameel, 26 Dec 2026): one tap to where he does. */}
      <CaptainNames me={me} matches={matches} now={now} onOpen={(m) => setOpen({ kind: "match", match: m, tab: "captain" })}/>
      {/* Then what is asked of him: the fixture (when it did not lead), his list, his appointment, his captain's card. */}
      {lead.kind !== "next" && lead.kind !== "none" && (next || lead.kind !== "live") && nextCard("standard")}
      {/* His answer for the fixture above is not asked twice (§2.6); the count stays the list's own. */}
      <TodoCard todo={todo} matches={matches} lead={next?.id ?? null} onOpen={toFixture}/>
      {/* Q2: appointed to score, he keeps this app; the appointment is a block here. */}
      <AppointedCard role={role} onOpenScorer={onOpenScorer}/>
      {/* SCRBRD-138 C1: on any other day, under his own next fixture (question 5 (a) leads with it only on his match day). */}
      {lead.kind !== "live" && lead.kind !== "captain" && captainCard("card")}
      {/* SCRBRD-124 phase 2 (db/76): his own lifts, for a pupil of eighteen
          still at school (Kameel, 2026-10-01); nothing for anybody younger. */}
      <MyLiftLine/>
      {/* The quiet rest: what there is to read. */}
      {lead.kind !== "result" && lastCard("quiet")}
      <SeasonCard child={me} role={role} self/>
      <TrainingCard child={me} role={role} now={now}/>
      <NoticesCard child={me} role={role} onOpen={onNav ? () => onNav("notifications") : null}/>
      {onNav && <Suspense fallback={null}><ChildNews role={role} onNav={onNav} child={me} self matches={matches} matchesRead={matchesRead} trip={trip} onOpen={(kind, match) => setOpen({ kind, match })} onRetry={retry}/></Suspense>}
      {/* Q7: the DSO card, last. */}
      <DsoCard onRaise={onNav ? () => onNav("safeguarding") : null}/>
    </Page>
  );
}

// ── S2 · Matches ───────────────────────────────────────

export function PupilMatches({ role }) {
  const { me, loading, error } = useSelf(role);
  if (!me) return <NoSelf loading={loading} error={error} testid="pupil-matches"/>;
  // RECOGNITION R9 (D23): his side's record boards as a pavilion board shows
  // them — the holders and former holders, never an ordered list of his side
  // (the read sends him none).
  return (
    <Page testid="pupil-matches">
      <ChildMatches child={me} role={role} self/>
      <RecordBoards role={role} school={me.school} side={me.team} testid="pupil-records"/>
    </Page>
  );
}

// ── S3 · My profile ────────────────────────────────────

/** How he gets to a scorecard from his page: his own Matches, opened on that match. */
const toMatch = (onNav) => (/** @type {string} */ id) => { fixtureDoorTo(id, null); onNav("mymatches"); };

/**
 * MY PROFILE, for a pupil (Kameel, 30 Dec 2026): his whole career on one page (views/me/career.jsx), then "About me",
 * what Me held before it: his health at every tier, his record behind a tap, his conduct on request and never on
 * Home (§9 Q6), his consents, and "Share my record", where it may travel. Folded, and opened by a link that names it.
 */
export function PupilProfile({ role, onNav }) {
  const { me, loading, error } = useSelf(role);
  // What his page draws first is asked for beside his row, not after it: the page shares these answers (api.js readShared).
  useEffect(() => { const id = ownRecordId(); if (id) for (const r of ["career", "career_by_season", "innings_by_season", "innings_figures", "fielding_by_match"]) void readLive(r, { playerId: id }); }, []);
  const { features } = useFeatures();
  const [show, setShow] = useState(() => ({ about: takeAbout(), record: false, conduct: false, skills: openAgain() === "skills", compare: false }));
  // One answer, two places (as Settings → Me had it): the eighteen card and his own row redraw together.
  const [consentNonce, setConsentNonce] = useState(0);
  const consentChanged = () => setConsentNonce((n) => n + 1);
  // Whether he is eighteen is the server's word, on his own row of the consents.
  const { rows: consents } = useLive("consents", role, consentNonce);
  // db/190 (§5.1): the office corrected the date of birth on his record; the day, never the dates.
  const corrected = useCorrectedOn(null);
  const { rows: matches } = useLive("matches", role);
  const { cap } = useCaptaincy(me, role, undefined);
  // db/268: his fitness tests, always his to see. No row, no part: his school has them off.
  const fitness = useFitness(role, me?.id);
  const aboutAt = useRef(/** @type {HTMLDivElement | null} */ (null));
  const sent = useRef(show.about);
  // Sent here for what is in it (his injury, his record's sharing): it is open, and in view.
  useEffect(() => { if (me && sent.current) { sent.current = false; aboutAt.current?.scrollIntoView({ block: "start" }); } }, [me]);
  const open = (/** @type {string} */ k, on = true) => setShow((s) => ({ ...s, [k]: on }));
  useBackCloses(show.skills && !!me, () => open("skills", false), { name: pageName("me"), again: "skills" });
  // Until his row is in: who he is from the session, and the page's own shape. Never a line of text and a wait.
  if (!me && loading) return (
    <Page testid="pupil-me">
      <ProfileHead name={profile()?.user?.name ?? "My profile"} lines={[whatHeIs(role)]}/>
      <Shape what="your career" tall={210}/><Shape what="your seasons" tall={64} rows={3}/>
    </Page>
  );
  if (!me) return <NoSelf loading={loading} error={error} testid="pupil-me"/>;
  // His skills, every score with its date and any target his coach set: the Skills screen, opened from his ratings
  // (STEP4 §2.0). What it draws for him is GA-I26a §4.4's: himself alone, "your coach", no Set target, no Why, no
  // notes but one his coach shared (db/208), and no coaching point.
  if (show.skills) return (
    <div data-testid="pupil-skills" style={{ display: "grid", gap: "12px", alignContent: "start" }}>
      <div style={{ padding: "16px 16px 0" }}><Back testid="skills-back" onClick={() => open("skills", false)}>{pageName("me")}</Back></div>
      <div style={{ padding: "0 16px" }}><SharedNotes child={me} role={role} self/></div>
      <Suspense fallback={<Page><Line quiet>Opening your skills…</Line></Page>}>
        <SkillsView role={role}/>
      </Suspense>
    </div>
  );
  const about = (
    <div ref={aboutAt} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md, scrollMarginTop: "64px" }}>
      <Fold open={show.about} onToggle={() => open("about", !show.about)} testid="me-about"
        words="Your health, your record as the school has it, your conduct, your consents, and who may see your record.">
        <Card label="My health" testid="me-health"><Health child={me} role={role} self/></Card>
        <HealthConsentSection role={role} playerId={me.id} nonce={consentNonce} onChanged={consentChanged}/>
        {/* The load is Training's: a school that has switched Training off shows it nowhere. */}
        {!navOff(features, "training") && <Card label="My bowling" testid="me-bowling"><BowlingLoad child={me} role={role} self/></Card>}
        <Card label="My record" testid="me-record"
          aside={!show.record && <Action testid="me-record-show" onClick={() => open("record")}>Show</Action>}>
          <BoardsAt playerId={me.id} self/>
          {show.record ? <TheirRecord child={me} role={role} self/> : <Line quiet>Your date of birth and address, as the school has them. For your ID number, ask the school office.</Line>}
          {corrected && <Line testid="me-dob-corrected">{correctedWords(corrected, null)}</Line>}
        </Card>
        <Card label="Your conduct record" testid="me-conduct"
          aside={!show.conduct && <Action testid="me-conduct-show" onClick={() => open("conduct")}>Show</Action>}>
          {show.conduct ? <ConductRecord child={me} role={role} self/> : <Line quiet>Anything the school has recorded about your conduct. Yours to read.</Line>}
        </Card>
        {/* Slice 24d: where his record may travel, the panel Settings had, whole, under a self-access link of his own. */}
        {ownRecordsOf().size > 0 && <div data-testid="me-passport" style={{ display: "grid", gap: "16px" }}>
          <h3 style={{ ...T.role.title.md, color: T.content.primary, margin: 0 }}>Share my record</h3>
          <PassportTab role={role} only={[me]} self ofAge={consents.some((c) => c.playerId === me.id && c.relation === "self" && c.adult === true)}/></div>}
        {onNav && <div><Action testid="me-settings" onClick={() => onNav("settings")}>Settings: dark or light, colours, devices</Action></div>}
      </Fold>
    </div>
  );
  return (
    <Page testid="pupil-me">
      {/* Q16: the eighteen card asks him something, so it stands before the figures (EXPERIENCE_PASS §1.6). */}
      <EighteenCard role={role} nonce={consentNonce} onChanged={consentChanged}/>
      <CareerPage boy={me} role={role} self captain={cap?.label ?? null} onOpenMatch={onNav ? toMatch(onNav) : null}
        now={<LiveCard child={me} matches={matches} self now={Date.now()} onFollow={(m) => onNav && toMatch(onNav)(m.id)}/>}
        skills={<Card label="My ratings" testid="me-ratings" aside={<Action testid="me-skills-open" onClick={() => open("skills")}>Your skills</Action>}>
          <RatingsLine child={me} role={role} self/></Card>}
        more={[...(fitness.shown ? [/** @type {[string, string, string, import("react").ReactNode]} */ (["fitness", "Fitness", "Your fitness tests", <FitnessTests key="f" fitness={fitness} self/>])] : []), ["compare", "Compare", "You and a team-mate", show.compare
          ? <div key="c" data-testid="passport-panel-compare"><Compare role={role} self={{ id: me.id, name: me.name, team: me.team, school: me.school }}/></div>
          : <div key="c"><Action testid="profile-compare-open" onClick={() => open("compare")}>Choose a team-mate</Action></div>],
          ["about", "About me", "About me", about]]}/>
    </Page>
  );
}
