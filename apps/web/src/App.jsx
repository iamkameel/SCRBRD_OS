/**
 * SCRBRD OS — application root.
 *
 * Owns app-level state (auth phase, role, page) and routes the 19 navigation
 * destinations to their view components. Views read data through getData() in
 * rbac/, never from the mock constants directly.
 */
import { pastOf } from "./lib/matchDay.js";
import { Suspense, lazy, useState, useEffect, useRef, useSyncExternalStore } from "react";
import { doorIn } from "./lib/doors.js";
import { LoginPage } from "./auth/LoginPage.jsx";
import { NAV_META, PERSONA_NAV, ROLES, navForRoles } from "./design/roles.js";
import { FRAMED, homeOf, landingFor } from "./design/homes.js";
import { forgetSetup } from "./lib/setupLearned.js";
import { HomeBar } from "./shell/HomeBar.jsx";
import { useFix } from "./lib/fixNote.js";
import { THING_PAGE, teamId, thingOf, thingPath } from "./lib/things.js";
import { D, GLOBAL_CSS, clr } from "./design/tokens.js";
import { useTheme } from "./design/theme.js";
import { canScore, holdsCapability, loadDemo, scoped } from "./rbac/index.js";
import { api, forgetReads, serverAnswers, signedIn, timeIsUp } from "./lib/api.js";
import { asksWho, boysHere } from "./lib/boysHere.js";
import { carryOn, choseDemo, drop, inDemo, keepPage, keyKept, onStanding, pinPhone, ranOut } from "./lib/standing.js";
import { SignInCover, SignalLine } from "./shell/SignInCover.jsx";
import { askFollow, dropFollowAsk, followAsked } from "./lib/follow.js";
import { useLive } from "./lib/live.js";
import { SIGN_IN_TO_READ, dropNoticeFromAddress, noticeInAddress, resetNotifications, useNotifications } from "./lib/notifications.js";
import { useWaitingInvitations } from "./lib/invitations.js";
import { Dock } from "./shell/Dock.jsx";
import { useIsMobile } from "./shell/MobileNav.jsx";
import { Sidebar } from "./shell/Sidebar.jsx";
import { AppHeader } from "./shell/AppHeader.jsx";
import { ProfileDoor } from "./lib/openProfile.js";
import { navOff, resetFeatures, resetSports, shownPersonaOf, useFeatures, useNav } from "./lib/features.js";
import { showAs, shownAs, shownRoles, useShownAs } from "./lib/showAs.js";
import { holdsAsHeld } from "./lib/held.js";
import { scorerLanding } from "./lib/scorerLanding.js";
import { padOpenOf } from "./lib/padOpen.js";
import { clearSession, holdsAnyMatch, loadSession, saveSession } from "./lib/persist.js";
import { forgetPerson, lockPhone, profile, signOut, refreshProfile, resumeHere, stopKeys, stopsChanged } from "./lib/session.js";
import { openPhoneNext, stepSignedOut, whoIsAsked } from "./lib/secondStep.js";
import { primaryRole } from "./lib/primaryRole.js";
import { ErrorBoundary } from "./ui/ErrorBoundary.jsx";
import { lazyAgain } from "./lib/lazyAgain.jsx";
import { BackContext, openedInside, pageName } from "./lib/backStack.js";
import { addressesName, backToPlace, beginSteps, cameFrom, endSteps, followAddress, forgetSteps, onSteps, keepWriting, leaveAsked, pagesOpen, rememberPlace, stepNow, stepOut, stepOver, stepTo } from "./lib/steps.js";
import { StateLabel } from "./ui/stateLabel.jsx";

// ── Route-level code splitting (SCRBRD-020) ─────────────────────────────
//
// Every visitor used to download one 936 KB chunk before the landing page
// drew, most of it screens they would never open: a parent on mobile data
// looks at the match centre and the newsfeed, not the sponsor register or
// the pitch deck. The views and the scorer are now fetched on first use, and
// tools/check-bundle.mjs holds the entry chunk under its ceiling and asserts
// that a view and the scorer are in some OTHER chunk — because a single
// static import of any of them, anywhere in the entry graph, folds it back
// into the first download and the build stays green. Not hypothetical: two
// `import { SCRBRD }` lines nothing used, left in the auth pages by the split
// from the single-file artifact, were still carrying 31 KB of the scorer's
// engine into every visitor's download — its module-level code, which Rollup
// cannot drop for an import it cannot prove pure — and would have kept doing
// so after this split. (The whole scorer was there too, but through this
// file's own static import of it.)
//
// THE SCORER IS PREFETCHED, NOT JUST LAZY. It is the one thing that has to
// work with no signal — a scorer who loaded the app at the gate, lost the
// network at the far field and then opened the pad must not be met by a
// failed chunk fetch. So the moment the shell mounts for a role that can
// score, the chunk is requested; the service worker (cache-first for hashed
// assets) keeps it for the reload mid-over. A view that has never been
// opened is unavailable offline, and that is fine: nothing on those screens
// is scored.
//
// The views are named exports and lazy() wants a default, hence the adapter. lazyAgain: a page lost to a weak signal
// can be asked for again (lib/lazyAgain.jsx).
const view = (load, name) => lazyAgain(() => load().then((m) => ({ default: m[name] })));
const AnalyticsView     = view(() => import("./views/AnalyticsView.jsx"),     "AnalyticsView");
const CalendarView      = view(() => import("./views/CalendarView.jsx"),      "CalendarView");
// The Competitions home (GA-I30): the competitions and leagues screens as the
// two sections of one; each of them loads when its section is first shown.
const CompetitionsHome  = view(() => import("./views/CompetitionsHome.jsx"),  "CompetitionsHome");
const DashboardView     = view(() => import("./views/DashboardView.jsx"),     "DashboardView");
// The driver and groundskeeper's landing screen (SCRBRD-085) — one module,
// two named exports, chosen below by capability rather than by role name.
const DriverDayView         = view(() => import("./views/DayOfView.jsx"), "DriverDayView");
const GroundskeeperDayView  = view(() => import("./views/DayOfView.jsx"), "GroundskeeperDayView");
// The scorer's landing screen (GA-I13): resume, his fixtures appointed first,
// and what is missing before the toss. Chosen below by capability.
const ScorerHomeView    = view(() => import("./views/ScorerHomeView.jsx"),    "ScorerHomeView");
const FieldsView        = view(() => import("./views/FieldsView.jsx"),        "FieldsView");
const InjuryView        = view(() => import("./views/InjuryView.jsx"),        "InjuryView");
const LogisticsView     = view(() => import("./views/LogisticsView.jsx"),     "LogisticsView");
const ManagementView    = view(() => import("./views/ManagementView.jsx"),    "ManagementView");
const MatchCentreView   = view(() => import("./views/MatchCentreView.jsx"),   "MatchCentreView");
const NewsView          = view(() => import("./views/NewsView.jsx"),          "NewsView");
const NotificationsView = view(() => import("./views/NotificationsView.jsx"), "NotificationsView");
const OfficialsView     = view(() => import("./views/OfficialsView.jsx"),     "OfficialsView");
const SponsorsView      = view(() => import("./views/SponsorsView.jsx"),      "SponsorsView");
const ModulesView       = view(() => import("./views/ModulesView.jsx"),       "ModulesView");
const PitchDeckView     = view(() => import("./views/PitchDeckView.jsx"),     "PitchDeckView");
// The platform's home (PLATFORM_CONTROLS §7, slice 5): its own chunk, which reaches nothing of the deck's, so the
// deck's three.js stage is fetched only when the deck is opened.
const PlatformHome      = view(() => import("./views/PlatformHome.jsx"),      "PlatformHome");
// The Platform home's School requests (Q22, db/158): the list ManagementView drew for platform.tenant.manage.
const SchoolRequestsView = view(() => import("./views/schoolRequests.jsx"),  "SchoolRequestsView");
const ProfilesView      = view(() => import("./views/ProfilesView.jsx"),      "ProfilesView");
const ReadinessOverview = view(() => import("./views/ReadinessOverview.jsx"), "ReadinessOverview");
const RulebookView      = view(() => import("./views/RulebookView.jsx"),      "RulebookView");
const SelectionView     = view(() => import("./views/SelectionView.jsx"),     "SelectionView");
// Everyone's (db/57): raising a concern with the DSO, and the DSO's inbox.
const SafeguardingView  = view(() => import("./views/SafeguardingView.jsx"),  "SafeguardingView");
const SettingsView      = view(() => import("./views/SettingsView.jsx"),      "SettingsView");
const SkillsView        = view(() => import("./views/SkillsView.jsx"),        "SkillsView");
const SquadView         = view(() => import("./views/SquadView.jsx"),         "SquadView");
const StaffView         = view(() => import("./views/StaffView.jsx"),         "StaffView");
const TrainingView      = view(() => import("./views/TrainingView.jsx"),      "TrainingView");
// A side's page, opened by its address inside the Team home (EXPERIENCE_PASS Q11, lib/things.js).
const TeamPage          = view(() => import("./views/TeamPage.jsx"),          "TeamPage");
// The DSO card, last on the driver's, groundskeeper's and scorer's Todays (Q7); the day sheet draws its own.
// A first-aider for one match (db/239): first on the home of whoever is down as one, whatever else he is.
const FirstAidDoor      = view(() => import("./views/firstaid/FirstAid.jsx"), "FirstAidDoor");
const DsoCard           = view(() => import("./views/family/dso.jsx"),       "DsoCard");
// Redesign step 4, phase A: the family app and the pupil's app — two small
// applications inside the same shell, each with its own four destinations.
const FamilyHome        = view(() => import("./views/family/family.jsx"),     "FamilyHome");
const FamilyMatches     = view(() => import("./views/family/family.jsx"),     "FamilyMatches");
const FamilyNotices     = view(() => import("./views/family/family.jsx"),     "FamilyNotices");
const FamilyFile        = view(() => import("./views/family/family.jsx"),     "FamilyFile");
const PupilHome         = view(() => import("./views/family/pupil.jsx"),      "PupilHome");
const PupilMatches      = view(() => import("./views/family/pupil.jsx"),      "PupilMatches");
const MyProfile         = view(() => import("./views/me/profile.jsx"),        "MyProfile");
// The auth screen nobody passes through on an ordinary visit (29 Oct, the
// entry trim): the account that holds no school yet (SCRBRD-140). It needs the
// network to do anything, so a chunk fetched on first use costs nothing a
// person could notice. The sign-in page stays static: it is the first paint.
// The older role-tile sign-up (OnboardingFlow) is retired (EXPERIENCE_PASS
// Q13, 13 Nov 2026): one door, Google or a code, then the no-school home.
const StoppedWork      = view(() => import("./auth/StoppedWork.jsx"),        "StoppedWork");
const NoSchool         = view(() => import("./auth/NoSchool.jsx"),           "NoSchool");
// A team's invite link (/j/<token>, INVITE_LINKS.md): the signed-out page that names the school and the side.
const JoinLink         = view(() => import("./auth/JoinLink.jsx"),           "JoinLink");
// What a phone kept signed in shows while nobody answers it; the words alone if that cannot be fetched.
const Still = () => <main role="status" data-testid="opening" style={{padding:"24px",fontFamily:D.body,fontSize:"16px",color:D.textPrimary}}>You are still signed in.</main>;
const ShowingAs = lazy(() => import("./shell/ShowingAs.jsx").then((m) => ({ default: m.ShowingAs })));
const Opening = lazy(() => import("./shell/Opening.jsx").then((m) => ({ default: m.Opening }), () => ({ default: Still })));
// The demonstration's rows (rbac/demo.js), asked for at once where somebody chose the demo here: a refresh in it.
// The sign-in page has fetched them before it lets anybody in (auth/LoginPage.jsx).
if (inDemo()) void loadDemo();
// "Your PIN?" (db/264): the phone of a boy with no email, opened again.
const PinScreen = lazyAgain(() => import("./auth/PinScreen.jsx"));
// If it cannot be fetched he stays where he is, with what he wrote.
function StayHere() { useEffect(keepWriting, []); return null; }
const LeaveAsk = lazy(() => import("./shell/LeaveAsk.jsx").then((m) => ({ default: m.LeaveAsk }), () => ({ default: StayHere })));
const loadScorer = () => import("./scorer/index.jsx");
const ScorerApp  = lazyAgain(loadScorer);
const OldMatchAsk = lazyAgain(() => import("./views/pastMatch.jsx"));
// The sign-in page's card for a match this phone holds: fetched where there is one, and beforehand for anybody who
// can score (the prefetch below), since the moment it is for has no signal to fetch it with.
const loadHeld = () => import("./auth/HeldMatches.jsx");
function HeldSlot({ onOpen }) {
  const [Held, setHeld] = useState(/** @type {any} */ (null));
  useEffect(() => { holdsAnyMatch().then((any) => any && loadHeld().then((m) => setHeld(() => m.HeldMatches))).catch(() => {}); }, []);
  return Held && <Held onOpen={onOpen}/>;
}
// The second sign-in step: mounted only for somebody whose role it is for.
const StepHost   = view(() => import("./views/stepHost.jsx"), "StepHost");
const StepNotice = view(() => import("./views/stepHost.jsx"), "StepNotice");

// What the main area shows for the moment between choosing a screen and its
// chunk arriving. Kept inside <main> so the shell around it does not move.
function Loading({ what }) {
  return (
    <div role="status" data-testid="view-loading" style={{padding:"24px",fontFamily:D.body,fontSize:"12px",color:D.textMuted}}>
      Reading {what}…
    </div>
  );
}

/**
 * A view change, told to everyone (WCAG 4.1.3, 2.4.3). The shell swaps views
 * without a page load, so a screen-reader user heard nothing when they chose
 * one, and keyboard focus stayed on the menu item they chose it from.
 *
 * On a CHANGE of `page` — never on the first render, and never on anything
 * else, so a background refresh of the data cannot move focus — it says
 * "<title>, page loaded" and moves focus to <main> (the same element the skip
 * link targets), so the next Tab lands on the page's first control.
 *
 * It is rendered inside the views' Suspense, beside the view, so a view whose
 * chunk is still arriving has not "loaded": React holds this component's
 * update back until the chunk resolves, and both the words and the focus move
 * then. It stays outside the error boundary, which is keyed on the page and so
 * remounts on every change.
 */
function ViewChange({ page, title }) {
  const was = useRef(page);
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (was.current === page) return;
    was.current = page;
    setSaid(`${title}, page loaded`);
    document.getElementById("os-content")?.focus({ preventScroll: true });
    // `title` follows `page`; only a change of page is a change of view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  return <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="view-announcer">{said}</div>;
}

/**
 * A page whose module is switched off for this person is not opened: a saved
 * session or an old link to it lands on Home instead (Kameel, 13 Nov 2026:
 * switched off is hidden). Its own component so the feature map is read once
 * the shell is up, signed in, rather than when the login page mounted.
 * Presentation only: the reads behind the page are refused regardless.
 */
function OffPageGuard({ page, home, onNav }) {
  const { features, ready } = useFeatures();
  const off = ready && page !== home && navOff(features, page);
  // Nor does Back stop on one (lib/steps.js): it is stepped over.
  useEffect(() => { pagesOpen((k) => !(ready && k !== home && navOff(features, k))); }, [ready, features, home]);
  useEffect(() => { if (off) onNav(home); }, [off, home, onNav]);
  return null;
}

/** He has read, on this phone, that his work at a school is stopped (db/251), and carried on to what he still has. */
const stopMark = (/** @type {any} */ p) => `${p?.user?.id} ${stopKeys(p)}`;
const stopRead = (/** @type {any} */ p) => { try { return localStorage.getItem("scrbrd:stop-read") === stopMark(p); } catch { return false; } };
const readStop = (/** @type {any} */ p) => { try { localStorage.setItem("scrbrd:stop-read", stopMark(p)); } catch { /* said again next time */ } };

/** The address's two events (lib/route.js), and whether it is a fixture's own page (/app/matches/:id…). */
const onAddress = (/** @type {() => void} */ fn) => {
  window.addEventListener("popstate", fn); window.addEventListener("scrbrd:navigate", fn);
  return () => { window.removeEventListener("popstate", fn); window.removeEventListener("scrbrd:navigate", fn); };
};
const onFixtureAddress = () => /^\/app\/matches\/[^/]+/.test(window.location.pathname);
/** Is the address the platform's home (/app/platform)? Written out rather than imported: the entry graph has a ceiling. */
/** ...and My profile's, /app/me, with its older names (/passport, /me). Null on any other address. */
const pageAddress = () => { const m = /^(?:\/app)?\/(platform|me|passport)\/?$/.exec(window.location.pathname); return m ? (m[1] === "platform" ? "platform" : "me") : null; };
/**
 * The page a role opens first: a persona's own Home; the platform's home for a role whose menu holds it
 * (superadmin, platformadmin: PLATFORM_CONTROLS §7, slice 5); else Today. Its Back's fixed parent too.
 * @param {string} r
 */
const homeFor = (r) => { const p = shownPersonaOf(r); return p ? (PERSONA_NAV[p]?.bar?.[0] ?? "dashboard") : (ROLES[r]?.nav ?? []).includes("platform") ? "platform" : "dashboard"; };

export default function SCRBRD_OS() {
  // The theme (design/theme.js). Subscribing HERE, at the root, is what makes
  // a switch reach every screen: the tokens change value in place, and this
  // re-render is what makes every inline style — and GLOBAL_CSS — read them
  // again. Nothing below needs to know the theme exists.
  useTheme();
  // ── App-level state ──
  // The app opens on the login screen: the public home page at / is the front
  // door now (SCRBRD-142, home.html), and the app lives at /app. The in-app
  // landing page it replaced is gone.
  const [appState,  setAppState]  = useState("login"); // login|pending|app
  // The home page's "My child plays" door (EXPERIENCE_PASS §2.3, §2.6 step 2)
  // arrives as /app?door=parent: after sign-in, an account with no school is
  // shown the join form with "parent or guardian" already chosen. A hint for
  // which part of the screen to open, and nothing more: it grants nothing,
  // and an account that belongs to a school ignores it. The other doors
  // (lib/doors.js) are its Sign up buttons: the sign-in page is headed for a new person.
  const [door, setDoor] = useState(() => {
    try { return doorIn(window.location.search); } catch { return null; }
  });
  // A match page's "Follow Hilton College's matches" (EXPERIENCE_PASS §2.4
  // step 3, Q8) arrives as /app?follow=<school code>&from=<match>: after the
  // one sign-in he lands on his own home, whose Followed schools block ASKS
  // "Follow Hilton College? Follow · Not now"; only Follow writes the row
  // (Kameel, 15 Nov: a shared link asks before it follows, one tap, for
  // everyone). Read once, it leaves the address on sign-in.
  const [followAsk, setFollowAsk] = useState(() => followAsked());
  // /j/<token>: a team's invite link. Shown in place of the sign-in page until it hands over. The token is kept at boot
  // whatever the state of sign-in (lib/invites.js keepToken's key; not imported: the entry has a ceiling), so a parent
  // already signed in still reaches the join form with it; the form asks the server what it means.
  const [onJoinLink, setOnJoinLink] = useState(() => {
    const m = /^\/j\/([A-Za-z0-9_-]{22})\/?$/.exec(window.location.pathname);
    if (m) { try { sessionStorage.setItem("scrbrd:invite", m[1]); sessionStorage.setItem("scrbrd:invite-for", window.location.search + window.location.hash); } catch { /* no storage: the form is the ordinary one */ } }
    return !!m;
  });
  const [role,      setRole]      = useState("superadmin");
  const [userName,  setUserName]  = useState("Super Admin");
  // The page, and the section a link named on it (GA-I30: "the ground schedule", not just "Logistics"): the step the
  // browser's history is at (lib/steps.js), so that every way back is one. Before anybody's steps begin, `put` holds
  // them. The section is cleared by every move that does not name one, so a menu choice never opens a section a link
  // asked for earlier.
  const step = useSyncExternalStore(onSteps, stepNow, () => null);
  const askLeave = useSyncExternalStore(onSteps, leaveAsked, () => null);
  const [put, setPut] = useState({ page: "dashboard", section: /** @type {string | null} */ (null) });
  const { page, section: pageSection } = step ?? put;
  /** How his steps begin, where it is not simply a reload: a sign-in's first page, or what he asked for before they did. */
  const begins = useRef(/** @type {{ first?: string, fresh?: boolean, go?: { page: string, section: string | null, to: string } | null }} */ ({}));
  // "passport" is My profile's older name (a saved session, an old link).
  const move = (/** @type {(page: string, section: string | null, to: string | null) => boolean} */ by, /** @type {string} */ k, /** @type {string | null} */ section, /** @type {string | null} */ to) => {
    const at = k === "passport" ? "me" : k;
    if (by(at, section, to)) return;
    forgetReads(); setPut({ page: at, section });
    if (to) begins.current.go = { page: at, section, to };
  };
  /** The person moves on: one step. `to`: an address on the page. */
  const setPage = (/** @type {string} */ k, /** @type {string | null} */ section = null, /** @type {string | null} */ to = null) => move(stepTo, k, section, to);
  /** A move nobody made (a session restored, a page switched off): no step. */
  const replacePage = (/** @type {string} */ k, /** @type {string | null} */ section = null) => move(stepOver, k, section, null);
  const [collapsed, setCollapsed] = useState(false);
  // Bumped by a lock: the page is drawn afresh, so what it had open is asked for again and kept shut.
  const [locks, setLocks] = useState(0);
  // Lifted users state so ManagementView + SettingsView share the same source
  // of truth. Seeded from the read path rather than from the mock module: this
  // used to be `useState(USERS_INITIAL)`, which handed every screen the whole
  // platform directory — every name and email at every school — regardless of
  // who was signed in. The assertion that was supposed to prevent that had a
  // regex that did not match "./data/mock.js".
  // Bumped when a screen writes to the directory server-side, so the lifted
  // copy re-reads instead of showing the roster as it was before the write.
  const [userNonce, setUserNonce] = useState(0);
  const { rows: directory } = useLive("users", role, userNonce);
  const [users,     setUsers]     = useState([]);
  const [userEdits, setUserEdits] = useState(false);
  // Local edits win once they exist, so a re-fetch does not discard what
  // someone is in the middle of changing.
  useEffect(() => { if (!userEdits) setUsers(directory); }, [directory, userEdits]);
  const setUsersTracked = (next) => { setUserEdits(true); setUsers(next); };
  // A SERVER WRITE BEATS A LOCAL EDIT. userEdits exists so a re-fetch does not
  // discard what somebody is mid-way through typing, but it latches: once any
  // screen has touched the local copy, the directory never refreshes again.
  // An enrolment is a fact in the database, so it clears the latch and asks
  // for the rows afresh.
  const refreshDirectory = () => { setUserEdits(false); setUserNonce((n) => n + 1); };
  const [scorerOpen, setScorerOpen] = useState(false);
  // An old match somebody tapped to score, asked about before the pad opens (views/pastMatch.jsx).
  const [oldMatch, setOldMatch] = useState(/** @type {{match: any, asRole: string} | null} */ (null));
  const [profileTarget, setProfileTarget] = useState(null);
  // The thing the address names (/app/players/:id, /app/teams/:id, /app/grounds/:id; lib/things.js), while its
  // screen is open: { kind, id }, or null.
  const named = step && thingOf(window.location.pathname);
  const thing = named && THING_PAGE[named.kind] === page ? named : null;
  const [scorerResume, setScorerResume] = useState(null);
  // The fixture the scorer is on, kept separately from `scorerResume` so it can
  // be persisted: the resume payload carries a whole seeded innings and has no
  // business in storage, but its match id is all that's needed to rebuild it.
  const [scorerMatchId, setScorerMatchId] = useState(null);
  // The pad is on a practice match (scorer/engine.jsx tells us). A reload then
  // reopens the scorer's start screen, where Resume is offered first; the match
  // itself is on the phone, not in the session (lib/practice.js).
  const [scorerPractice, setScorerPractice] = useState(false);
  // Where the scorer's home asked the pad to open (views/ScorerHomeView.jsx):
  // { start: "pilot" } its Pilot Match setup, { resume: id } a Pilot or
  // Practice Match this phone holds. Nothing to persist: a reload reopens the
  // pad's start screen, as for any practice match (`scorerPractice`).
  const [scorerEntry, setScorerEntry] = useState(null);
  // The pad was reopened by the session restore, not by a person (a reload mid-match): nobody came from anywhere,
  // so its Back names the fixed parent, his Home, and goes there (slice 12b). A pad a person opened names the page
  // under it, where it closes to.
  const [padDirect, setPadDirect] = useState(false);
  // The login page was opened from a live pad (SCRBRD-078): it offers the
  // real sign-in only — never the demo — and returns to the pad.
  // The state to go back to ("app", or "pending" for the no-school pad), or false.
  const [loginForPad, setLoginForPad] = useState(/** @type {false | "app" | "pending"} */ (false));
  // ...or he left the pad with nobody signed in under it: the way back to scoring is on it, and signing in goes home.
  const [padLeft, setPadLeft] = useState(false);
  // The last person in the app on this phone has not signed out, nor had the sign-in ended on purpose: a refresh only
  // forgot it. Kept with the session. It opens nothing but the pad on a match this phone holds (carryOnScoring).
  const [lastIn, setLastIn] = useState(false);
  const restoredRef = useRef(false);
  // The sign-in (lib/standing.js). `covered`: its time ran out, and the page is kept behind the sign-in for `coverFor`,
  // the person it is of. `ended`: it was ended on purpose, and the sign-in page says so. `sitting` is the key the
  // screens are drawn under: another number is another page, with nothing of the last one's in it.
  const [covered, setCovered] = useState(ranOut);
  const [ended, setEnded] = useState(false);
  const [sitting, setSitting] = useState(0);
  const coverFor = useRef(/** @type {string | null} */ (null));
  // His work at a school is stopped (db/251): the session that says so, over everything until he has read it, and for
  // good where he holds nothing else. `pad`: it closed a match he was scoring.
  const [stopped, setStopped] = useState(/** @type {{ p: any, pad: boolean } | null} */ (null));
  const lookedAt = useRef(0);
  // A phone kept signed in, opened again (lib/deviceKey.js): its key is asking for the person's screens. "asking", or
  // why there is no answer yet. The pad is drawn over it and waits for none of it.
  const [opening, setOpening] = useState(/** @type {false | "asking" | "signal" | "slow" | "server" | "pin"} */ (() => ((keyKept() || boysHere().length) && !inDemo() ? "asking" : false)));
  // A pushed notice opened from inside the app: Notices is drawn afresh for each, and reads the address again.
  const [noticeKey, setNoticeKey] = useState(0);
  const isMobile = useIsMobile();
  // The one role he asked to be shown, or null: everything. `drawn` is whose Today, dock and menu are laid out;
  // `role` stays what he is, for every other screen.
  const as = useShownAs();
  const drawn = as?.key ?? role;

  /** The steps behind him are over, and begin again at a page: another role, or somebody signing in. @param {string} k @param {string} [first] */
  const beginAgain = (k, first) => { forgetSteps(); forgetReads(); begins.current = { fresh: true, first, go: null }; setPut({ page: k, section: null }); };

  const handleRoleChange = (r) => {
    setRole(r);
    // Fall back to the dashboard rather than to undefined: a role whose nav
    // does not contain the current page used to set `page` to nav[0], and an
    // unknown role made that undefined — a blank main area with no way back.
    // A new role's steps begin again: Back never names, or opens, a page of the role before.
    const menu = ROLES[r]?.nav || [];
    beginAgain(menu.includes(page) ? page : menu[0] ?? "dashboard");
  };

  /** Laid out as one of his roles, or as everything (null), from that role's first page (lib/showAs.js). */
  const handleShow = (/** @type {string | null} */ key) => {
    showAs(key);
    const to = landingFor(navForRoles(shownRoles()));
    beginAgain(to, to);
  };

  // The door's hint is read once; it leaves the address so a reload or a
  // shared link does not carry it.
  const dropDoor = () => {
    try {
      const u = new URL(window.location.href);
      if (!u.searchParams.has("door")) return;
      u.searchParams.delete("door");
      window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    } catch { /* the address stays as it was */ }
  };

  /** Nothing the last person left on the screens, or in them, is there for the next. */
  const throwPageAway = () => {
    drop(); forgetSetup();
    setUsers([]); setUserEdits(false); setProfileTarget(null); owed.current = null;
    setSitting((k) => k + 1);
  };

  // Auth handlers
  const handleLogin = (r, n, p) => {
    // Signed in again over a page whose time ran out: the same person's is as he left it. Anybody else's never is.
    const kept = coverFor.current;
    const stop = !!p?.workStops?.length && (!p.assignments.length || !stopRead(p));
    coverFor.current = null; setEnded(false);
    if (kept && p?.user?.id === kept) {
      setCovered(false); carryOn();
      const held = (p.assignments ?? []).map((/** @type {any} */ a) => a.role);
      if (!stop && !loginForPad && (appState === "pending" ? !held.length : held.includes(role))) { setUserName(n || userName); return; }
    } else if (kept) { setCovered(false); throwPageAway(); resetFeatures(); resetSports(); resetNotifications(); }
    if (!signedIn()) choseDemo();
    if (padLeft) { setPadLeft(false); setPadDirect(false); setScorerOpen(false); setScorerResume(null); setScorerMatchId(null); setScorerPractice(false); setScorerEntry(null); }
    if (followAsk && signedIn()) askFollow(followAsk);
    setFollowAsk(null); dropFollowAsk();
    lookedAt.current = Date.now();
    setStopped(stop ? { p, pad: scorerOpen } : null);
    if (stop) { setScorerOpen(false); setScorerResume(null); setScorerMatchId(null); setScorerPractice(false); setScorerEntry(null); setLoginForPad(false); }
    // Signed in with nothing: an account whose requests are still with the
    // school. No role, no shell; the requests, and a way out.
    if (p && Array.isArray(p.assignments) && p.assignments.length === 0) {
      // Back to the no-school pad if the sign-in was its detour; any other pad is closed.
      if (!scorerEntry?.homeOnly) { setScorerOpen(false); setScorerResume(null); setScorerEntry(null); }
      setLoginForPad(false);
      // "My child plays": the join form, opened with the parent's kind chosen.
      if (door === "parent") setJoinFirst((k) => k + 1);
      dropDoor();
      setUserName(n || "User"); setLastIn(false); setAppState("pending"); return;
    }
    setDoor(null); dropDoor();
    // The demonstration has no notice of anybody's to open (D16).
    if (!signedIn()) dropNoticeFromAddress();
    // A school's account never inherits the no-school pad.
    if (scorerEntry?.homeOnly) { setScorerOpen(false); setScorerEntry(null); }
    setRole(r); setUserName(n || ROLES[r]?.label || "User");
    // The menu of the roles actually held, not of the one badge: a pupil who
    // is also appointed to score is badged "scorer" (primaryRole) and lands on
    // his own Home, the pupil's app (EXPERIENCE_PASS Q2).
    const held = shownAs()?.roles ?? (p?.assignments ?? []).map((a) => a.role);
    const menu = held.length ? navForRoles(held) : ROLES[r]?.nav || [];
    // Signed in: his first page, with nothing behind it (an address he arrived on may still move it, App below).
    // The platform's two roles land on the platform's home, not on Today (design/homes.js landingFor).
    const to = landingFor(menu);
    beginAgain(to, to); delete begins.current.go;
    setLoginForPad(false); setLastIn(true);
    setAppState("app");
  };

  // The same person, on a phone that was refreshed or thrown away: his own page again, if he still holds the role he
  // had it in. Who he is and what he holds is the server's answer; the phone only remembers which page.
  const wasOn = useRef(/** @type {any} */ (null));
  const openAgain = useRef(async () => {});
  const pinAsk = useRef(/** @type {any} */ (null));
  openAgain.current = async () => {
    // Two boys on one phone (db/267): he says which he is first, and nobody's key is asked before that.
    if (asksWho()) { pinAsk.current = { why: "who" }; setOpening("pin"); return; }
    /** @type {any} */ let r;
    try { r = await resumeHere(); }
    catch (/** @type {any} */ e) { if (keyKept()) setOpening(e?.status ? "server" : navigator.onLine !== false && await serverAnswers() ? "slow" : "signal"); return; }
    if (r.how === "pin") { pinAsk.current = r; setOpening("pin"); return; }
    setOpening(false);
    if (r.how === "ended") { onEnding.current("ended"); return; }
    // Over: the sign-in page, or the pad as it stands.
    if (!r.profile) return;
    loginAgain.current(r.profile);
  };
  const loginAgain = useRef(/** @type {(p: any) => void} */ (() => {}));
  loginAgain.current = (p) => {
    const s = wasOn.current, held = (p.assignments ?? []).map((/** @type {any} */ a) => a.role);
    const his = s?.who === p.user?.id && held.includes(s?.role);
    handleLogin(his ? s.role : primaryRole(p), p.user?.name || "User", p);
    // His steps are as he left them, where this tab still holds them.
    if (his && s.page) { begins.current.fresh = false; replacePage(s.page); }
  };
  useEffect(() => {
    if (!opening || opening === "asking" || opening === "pin") return undefined;
    const again = () => { if (document.visibilityState !== "hidden") openAgain.current(); };
    const every = setInterval(again, 10_000);
    window.addEventListener("online", again); document.addEventListener("visibilitychange", again);
    return () => { clearInterval(every); window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, [opening]);

  // His work stopped while his page was open, or a stop lifted while he waits on the page that says so. Nothing pushes
  // it to a phone, so it is asked as he acts: a tap, the page back in front, and at once when the server refuses him.
  const lookAgain = useRef(/** @type {(gap: number) => Promise<boolean>} */ (async () => false));
  lookAgain.current = async (gap) => {
    // The pitch deck asks the server nothing while it is shown (tools/smoke-browser-deck.mjs).
    if (!signedIn() || covered || appState === "login" || page === "pitchdeck" || Date.now() - lookedAt.current < gap) return false;
    lookedAt.current = Date.now();
    const p = await stopsChanged(!!stopped);
    if (!p) return false;
    // Nothing of that school's stays on the page, or behind it.
    throwPageAway();
    handleLogin(primaryRole(p), p.user?.name || userName, p);
    return true;
  };
  useEffect(() => {
    const look = (/** @type {number} */ gap) => { if (document.visibilityState !== "hidden") lookAgain.current(gap).catch(() => {}); };
    const refused = () => look(8_000), act = () => look(20_000);
    window.addEventListener("scrbrd:refused", refused); document.addEventListener("click", act); document.addEventListener("visibilitychange", act);
    return () => { window.removeEventListener("scrbrd:refused", refused); document.removeEventListener("click", act); document.removeEventListener("visibilitychange", act); };
  }, []);

  // The staff register granted a role while the person sat on the school-less
  // screen (POST /api/join/register-claim): ask who they are again and enter
  // the school. A profile with still nothing in it is not a way in.
  const handleJoined = async () => {
    const p = await refreshProfile();
    if (!Array.isArray(p?.assignments) || p.assignments.length === 0) throw new Error("no_assignments");
    handleLogin(primaryRole(p), p?.user?.name || userName, p);
  };

  /**
   * Signing out, properly.
   *
   * There was no way out of the shell at all: signOut() existed and was wired
   * to ONE screen — the holding page for somebody with no assignments yet — so
   * anyone who actually got in stayed in until they cleared their browser.
   *
   * IT HAS TO CLEAR THREE THINGS, and clearing only the first is the trap.
   * signOut() drops the in-memory profile, the API token and the school's
   * module switches. That leaves the PERSISTED shell state — role, name, page —
   * which loadSession() restores on the next boot, so the next person to pick
   * up a school's tablet would find themselves in the last person's role on
   * the last person's screen. clearSession() has existed since the scorer
   * needed it and had never been called from anywhere.
   *
   * And the live state is reset here rather than left to the reload, because
   * the save effect below fires on the very next render: without these, it
   * would write the previous person's role straight back into the session that
   * was just cleared.
   */
  // `keepDoor`: "Sign in again" on a page restored after a reload is the same
  // person carrying on, so the home page's door (?door=parent) still applies.
  // `gone`: his account is no more, so a phone that opens with a PIN keeps nothing of it either.
  const handleSignOut = ({ keepDoor = false, gone = false } = {}) => {
    if (pinPhone() && signedIn() && !gone) { clearSession(); throwPageAway(); lockPhone().catch(() => {}); return; }
    signOut();
    leaveShell();
    if (!keepDoor) { setDoor(null); setFollowAsk(null); }
    // A boy's page opens on this phone too: it asks him again, and not for an email address.
    if (gone) import("./lib/deviceKey.js").then((m) => m.letGo()).then((left) => { if (left) location.reload(); }, () => {});
    else if (!keepDoor && boysHere().length) location.reload();
  };
  /** The shell as it is before anybody signs in: the saved session, and everything App holds of a person. */
  const leaveShell = () => {
    clearSession(); setOpening(false); wasOn.current = null;
    coverFor.current = null; setCovered(false); setPadLeft(false); setLoginForPad(false); setLastIn(false);
    // What the set-up list learned from the screens is this account's: the next one to sign in here starts afresh.
    throwPageAway();
    setScorerOpen(false); setScorerResume(null); setScorerMatchId(null); setScorerPractice(false); setScorerEntry(null);
    setRole("superadmin"); setUserName("Super Admin"); endSteps(); forgetReads(); setPut({ page: "dashboard", section: null }); begins.current = {};
    setAppState("login");
  };

  // Launch scorer — with full mid-match state when opened from a live match
  // `asRole` exists for the session restore: setState is async, so a restore
  // that sets the role and opens the scorer in the same pass would evaluate
  // the capability against the PREVIOUS role. The default role is superadmin,
  // which maps to platformadmin and cannot score, so the scorer silently
  // failed to reopen after a reload.
  const openScorer = (m, asRole = role, { restored = false, old = false } = {}) => {
    if (!canScore(asRole)) return;   // RBAC: scoring is a write capability
    rememberPlace();
    // A match whose day has gone by is asked about first (Kameel, 26 Dec 2026). Not one the session brings back: he answered.
    if (!restored && !old && m && pastOf(m)) { setOldMatch({ match: m, asRole }); return; }
    setOldMatch(null);
    setScorerEntry(null);
    setPadDirect(restored);
    // What the pad opens on (lib/padOpen.js). A fixture that came from the
    // server carries no seeded scorecard — there is no stored score to seed
    // from, by design. It opens with its match id and the scorer builds the
    // innings from the team sheet, which is what starting a real match looks
    // like. `live` says there is a server behind it (the pad queues and
    // sends); `restored` that the session restore reopened it, not a person
    // (SCRBRD-078: such a pad never takes a match another device has claimed
    // since).
    const at = padOpenOf(m, { restored,
      // A demonstration fixture's overs, from its competition's format (T20, 50-over).
      competitionFormat: m && !m.live && m.competition ? scoped("competitions", asRole).find((c) => c.id === m.competition)?.format ?? null : null });
    if (at.kind === "fixture" || at.kind === "sample") {
      // A demonstration fixture still to be played (`sample`) opens the same way, at the toss, with no `live`:
      // kept on this phone, and nothing sent (Kameel, 17 Dec 2026: it opened the pad's practice setup).
      setScorerResume({ cfg: at.cfg });
      setScorerMatchId(m.id);
      setScorerOpen(true);
      return;
    }
    if (at.kind === "seeded") {
      // This branch seeds a scorer from a STORED scorecard, which only mock
      // fixtures carry — a live match has no score column by design, because
      // the score is derived from ball_event. So there is no roster to pass
      // and the synthetic fallback is the correct answer here rather than a
      // degradation.
      //
      // Both modules arrive on demand: the seed helper hangs off the scorer,
      // and the three parsers live in views/shared.jsx, which brings the
      // charts and the seed with it. A static import of either here would put
      // them in every visitor's first download for the sake of the demo.
      Promise.all([loadScorer(), import("./views/shared.jsx")]).then(([{ default: Scorer }, { parseBalls, parseScore, teamSquad }]) => {
        const { runs, wkts } = parseScore(m.scorecard.home.score);
        setScorerResume(Scorer.seedLiveResume({
          matchId: m.id, team1: m.homeTeam, team2: m.awayTeam, overs: 20,
          runs, wickets: wkts, balls: parseBalls(m.scorecard.home.overs),
          squad1: teamSquad(m.homeTeam), squad2: teamSquad(m.awayTeam),
        }));
        setScorerMatchId(m.id ?? null);
        setScorerOpen(true);
      });
      return;
    }
    setScorerResume(null);
    setScorerMatchId(at.matchId);
    setScorerOpen(true);
  };

  // The scorer's home opens the pad on a match this phone holds, or at its
  // Pilot Match setup: the pad's own flows, entered at a step (scorer/engine.jsx `padEntry`).
  const openPad = (entry) => {
    if (!canScore(role)) return;
    rememberPlace();
    setScorerResume(null);
    setScorerMatchId(null);
    setScorerEntry(entry ?? null);
    setPadDirect(false);
    setScorerOpen(true);
  };

  // An account with no school (Q3, Kameel 13 Nov 2026): "Start a match" opens
  // the pad's own setup, a Practice Match for anyone signed in and a Pilot
  // Match only where SCRBRD has granted the account, which the server decides
  // as it does for anyone (pilot_status, pilot_create). It needs no role and
  // grants none: `role` stays unset, the pad is told `homeOnly` (its start
  // screen, with any fixture's matches, is never drawn), and a Practice Match
  // never leaves the phone. Only the setup and this phone's own Practice and
  // Pilot Matches are opened this way.
  const [joinFirst, setJoinFirst] = useState(0);
  const openPadNoSchool = (entry) => {
    if (appState !== "pending" || !signedIn()) return;
    if (!(entry?.start === "pilot" || (typeof entry?.resume === "string" && /^(practice|pilot)-/.test(entry.resume)))) return;
    setScorerResume(null);
    setScorerMatchId(null);
    setScorerEntry({ ...entry, homeOnly: true });
    setPadDirect(false);
    setScorerOpen(true);
  };
  const closePad = () => {
    // Nobody signed in under it (a refresh, or the time ran out): the sign-in page, with the way back to scoring on
    // it, so that a pad with no signal is never closed for good.
    // Still signed in and only waiting for a signal: the page that says so (`opening`), which has the same way back.
    if (!inDemo() && !opening && (!signedIn() || ranOut())) { setPadLeft(true); setLoginForPad(appState === "pending" ? "pending" : "app"); setAppState("login"); endSteps(); return; }
    // A pad reopened by the restore goes to the page its Back named: Home.
    if (padDirect && appState === "app") beginAgain(homeFor(drawn), homeFor(drawn));
    setPadDirect(false);
    setScorerOpen(false); setScorerResume(null); setScorerEntry(null);
  };
  // The sign-in page's way back to a match this phone holds, for a scorer with nobody signed in and perhaps no signal:
  // the pad, reopened from the phone as a refresh on it reopens it, and nothing else. Never after a sign-out, or
  // a sign-in ended on purpose (`lastIn`).
  // Not where the sign-in was opened from the pad, which has its own way back.
  const carryOnScoring = (it) => {
    setPadLeft(false); setLoginForPad(false); setAppState("app");
    if (it.kind === "fixture") openScorer(it.match, role, { restored: true }); else { openPad({ resume: it.matchId }); setPadDirect(true); }
  };
  const held = lastIn && canScore(role) && (!loginForPad || padLeft) && <HeldSlot onOpen={carryOnScoring}/>;
  // Where the pad's Back goes, by the menu's word for it: the page under the pad, or Home for one the restore reopened.
  const padBackTo = pageName(padDirect ? homeFor(drawn) : page) ?? pageName(homeFor(drawn)) ?? "Today";

  // ── The sign-in ending while the page is open (lib/standing.js) ──
  // The pad waits for none of it: it scores into the phone, sends by its own key, and asks for a sign-in in its own
  // banner. Its key and its log are not touched here, and it is never covered; the shell under it is, once it closes.
  const padUp = scorerOpen && (!!loginForPad || (scorerEntry?.homeOnly ? appState === "pending" : appState === "app" && canScore(role)));
  const onEnding = useRef(/** @type {(news: "ranOut" | "ended" | "again") => void} */ (() => {}));
  onEnding.current = (news) => {
    // The phone's own key opened it again: the cover lifts from the same person's page.
    if (news === "again") { if (covered) handleLogin(role, userName, profile()); return; }
    if (news === "ranOut") { coverFor.current = profile()?.user?.id ?? null; stepSignedOut(); setCovered(true); return; }
    // Ended on purpose: whoever holds this phone may not be its owner, so the page goes at once.
    forgetPerson(); setEnded(true); setLastIn(false);
    if (padUp) { coverFor.current = null; setCovered(false); throwPageAway(); } else leaveShell();
  };
  useEffect(() => onStanding((news) => { if (news !== "signal") onEnding.current(news); }), []);
  useEffect(() => { keepPage(!padUp && appState !== "login"); }, [padUp, appState]);
  // A page nobody touches asks nothing, so it asks once its half hour is up, and again when it comes back to the
  // front or finds a signal: the server's answer is what covers it.
  useEffect(() => {
    const ask = () => { if (timeIsUp() && !ranOut() && document.visibilityState !== "hidden") api("/api/session").catch(() => {}); };
    const every = setInterval(ask, 60_000);
    document.addEventListener("visibilitychange", ask); window.addEventListener("online", ask);
    return () => { clearInterval(every); document.removeEventListener("visibilitychange", ask); window.removeEventListener("online", ask); };
  }, []);
  // Nobody is signed in, and nobody chose the demo: a refresh, a pad closed after one, a session from before this was
  // kept. It is the sign-in page, never made-up people.
  const nobody = appState !== "login" && !padUp && !signedIn() && !inDemo() && !opening;
  useEffect(() => { if (nobody) setAppState("login"); }, [nobody]);
  // A boy recorded as hurt with no signal, and not sent (db/226): it goes from wherever he opens the app.
  useEffect(() => {
    try { if (localStorage.getItem(`scrbrd:hurt-unsent:${profile()?.user?.id}`)) import("./lib/hurtKept.js").then((m) => m.sendHurtSoon()).catch(() => {}); } catch { /* no store, nothing kept */ }
  }, [appState, userName]);
  // An address is opened for whoever is in, never for the moment between a refresh and its sign-in page.
  const inApp = appState === "app" && !nobody && !opening;
  // Balls this phone still holds go by themselves while somebody is signed in (scorer/heldSend.js), on any screen.
  // What sends is fetched only by a phone that holds a match, and asked for again if the first ask had no signal.
  const maySend = !inDemo() && (inApp || (appState === "pending" && !nobody && !opening));
  useEffect(() => {
    if (!maySend) return undefined;
    let gone = false, stop = /** @type {null | (() => void)} */ (null);
    const start = async () => {
      if (gone || stop || !(await holdsAnyMatch())) return;
      const { sendWhileOpen } = await import("./scorer/heldSend.js");
      if (!gone && !stop) stop = sendWhileOpen();
    };
    const ask = () => { start().catch(() => {}); };
    ask();
    window.addEventListener("online", ask); window.addEventListener("scrbrd:pad-closed", ask);
    return () => { gone = true; stop?.(); window.removeEventListener("online", ask); window.removeEventListener("scrbrd:pad-closed", ask); };
  }, [maySend]);
  // What a match he is to score needs is kept on the phone for a ground with no signal (scorer/keptSides.js).
  const mayKeep = maySend && canScore(role);
  useEffect(() => {
    if (!mayKeep) return undefined;
    let gone = false, stop = /** @type {null | (() => void)} */ (null);
    import("./scorer/keptSides.js").then((m) => { if (!gone) stop = m.keepWhileOpen(); }).catch(() => {});
    return () => { gone = true; stop?.(); };
  }, [mayKeep, userName]);

  // ── Session durability ──────────────────────────────────
  // A reload mid-over must not drop the scorer back to the login screen. The
  // match log itself is saved by the scorer; this is the far smaller matter of
  // where the person was, so they land back on the pad instead of navigating
  // in from scratch while play continues.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const s = wasOn.current = await loadSession();
      if (inDemo()) await loadDemo();
      if (cancelled) return;
      // Beside the pad, never before it: what follows opens it from what this phone holds.
      if (opening) openAgain.current();
      if (!s) { restoredRef.current = true; return; }
      // A session saved before SCRBRD-142 may say "landing", a state that no
      // longer exists: it is the login screen now, never a blank page.
      // So may one saved inside the retired role-tile sign-up, "onboarding" (Q13).
      // While the phone's key is asking, only a pad is put back: his page waits for who he is.
      if (s.appState && !(opening && !s.scorerMatchId && !s.scorerPractice)) setAppState(s.appState === "landing" || s.appState === "onboarding" ? "login" : s.appState);
      if (s.role) setRole(s.role);
      if (s.userName) setUserName(s.userName);
      // A session saved before this was kept: in the app then is in the app now.
      setLastIn(s.lastIn ?? s.appState === "app");
      // Restored, not moved to: nothing goes on the trail.
      if (s.page) replacePage(s.page);
      // Not for an account with no school: its pad is opened from its own home, by a person (openPadNoSchool).
      if (s.scorerPractice && !s.scorerMatchId && s.appState !== "pending") openScorer(null, s.role ?? role, { restored: true });
      if (s.scorerMatchId) {
        // A saved session must not become a way to reopen a fixture the person
        // is no longer allowed to see — so, with a session, the fixture is
        // re-fetched and the SERVER decides, rather than the browser
        // re-deriving it from a role stored in the same session that named
        // the match.
        let m = null, serverAnswered = false;
        if (signedIn()) {
          try {
            const { rows } = await api("/api/read/matches");
            serverAnswered = true;
            const r = rows.find((x) => x.id === s.scorerMatchId);
            // The scorer wants the product's vocabulary, and asMatch lives in
            // lib/live.js behind a hook. Only three fields are needed here.
            // The home school goes with it: the result screen's "Finish the match" is offered by it (db/130).
            if (r) m = { id: r.id, homeTeam: r.team_code, awayTeam: r.opponent, schoolId: r.school_id ?? null,
                         overs: r.overs, live: true, status: r.status, startsAt: r.starts_at ?? null, format: r.format ?? null,
                         // Each side's full name, as the first open had it: the pad names sides by it, never by its key.
                         homeLabel: r.home_label ?? null, awayLabel: r.away_label ?? null,
                         homeCode: r.home_code ?? null, awayCode: r.away_code ?? null, awayTeamCode: r.away_team_code ?? null,
                         ...(s.scorerCfg?.checkBook && s.scorerCfg.matchId === r.id ? { checkBook: true } : {}) };
          } catch { /* offline: fall through to what this device has */ }
        }
        // SCRBRD-078. A live fixture's pad reopens from what this device
        // already holds — the fixture's sides, saved with the session, and
        // the ball log, saved by the pad — when there is no session (a reload
        // loses the token, by design: lib/api.js) or no signal to ask. It
        // shows nothing the device did not already have, and nothing it
        // records is sent until the server has taken a claim from a signed-in
        // scorer; until then it scores into its log and its outbox, and says
        // so. This used to look the fixture up on the server and, finding
        // nothing to ask, leave the scorer on the shell mid-over.
        if (!m && !serverAnswered && s.scorerCfg?.live && s.scorerCfg.matchId === s.scorerMatchId) {
          const c = s.scorerCfg;
          m = { id: c.matchId, homeTeam: c.team1, awayTeam: c.team2, overs: c.overs, live: true, schoolId: c.schoolId ?? null,
                startsAt: c.startsAt ?? null, format: c.format ?? null, homeLabel: c.homeLabel ?? null, awayLabel: c.awayLabel ?? null,
                homeCode: c.homeCode ?? null, awayCode: c.awayCode ?? null, awayTeamCode: c.awayTeamCode ?? null,
                ...(c.checkBook ? { checkBook: true } : {}) };
        }
        // The demo: no session and no live fixture, so the client-side scoping.
        if (!m && !signedIn()) m = scoped("matches", s.role ?? role).find(x => x.id === s.scorerMatchId);
        if (m) openScorer(m, s.role ?? role, { restored: true }); else setScorerMatchId(s.scorerMatchId);
      }
      restoredRef.current = true;
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    // Nor while his screens are being opened: where he was is what they open on.
    if (!restoredRef.current || (opening && !scorerOpen)) return;
    // A live fixture's sides go with its id (SCRBRD-078) — a handful of
    // strings, not the resume payload — so the pad can reopen with no server
    // to look the fixture up on.
    const onPad = scorerOpen && !padLeft;
    const c = onPad && scorerResume?.cfg?.live ? scorerResume.cfg : null;
    // Signing in from the pad is a detour: a reload on the way comes back to
    // the pad, which asks again.
    saveSession({ appState: onPad && loginForPad ? loginForPad : appState, role, userName, page, lastIn, who: profile()?.user?.id ?? wasOn.current?.who ?? null, scorerMatchId: onPad ? scorerMatchId : null, scorerPractice: onPad && scorerPractice,
      scorerCfg: c ? { matchId: c.matchId, team1: c.team1, team2: c.team2, teamCode: c.teamCode, overs: c.overs, live: true,
                       ...(c.schoolId ? { schoolId: c.schoolId } : {}),
                       ...(c.startsAt ? { startsAt: c.startsAt } : {}), ...(c.format ? { format: c.format } : {}),
                       ...(c.homeLabel ? { homeLabel: c.homeLabel } : {}), ...(c.awayLabel ? { awayLabel: c.awayLabel } : {}),
                       ...(c.homeCode ? { homeCode: c.homeCode } : {}), ...(c.awayCode ? { awayCode: c.awayCode } : {}),
                       ...(c.awayTeamCode ? { awayTeamCode: c.awayTeamCode } : {}),
                       ...(c.checkBook ? { checkBook: true } : {}) } : null });
  }, [appState, role, userName, page, lastIn, scorerOpen, scorerMatchId, scorerResume, scorerPractice, loginForPad, padLeft, opening]);

  // CRI-1.3: the Match Centre's address (/app/matches, and a fixture's
  // /app/matches/:id/:tab, lib/matchTabs.js). Arriving on one, once the person
  // is in, is the Match Centre, which opens the fixture at that tab if his
  // fixtures read holds it; a role whose navigation has no Match Centre is
  // left where it lands, at /app. Leaving the Match Centre for another page
  // leaves its address too, and the back button onto one of its entries
  // (pushed by its tabs) is the Match Centre again, not an address the page
  // does not show. Nothing else here is listening for the address, so a
  // plain replaceState does (the Match Centre reads it when it mounts).
  // Written out rather than imported: the entry graph has a ceiling.
  // The addresses are opened against the menu the person HOLDS (useNav: the assignments held, narrowed by module),
  // never the badge role's: a pupil or a parent appointed to score is badged "scorer", and his menu is still his
  // persona's four (Q2), which hold no staff screen, so a persona's app opens none by address. Nor is it only the
  // one role he asked to be shown (lib/showAs.js): a link still opens any page he may read.
  const reach = useNav(role);
  const reaches = (/** @type {string} */ k) => reach.includes(k);
  const atMatches = () => /^\/app\/matches(\/|$)/.test(window.location.pathname);
  /** What the address names, for him to arrive at: a pushed notice, a match, a boy, a side, a ground, or a page's own. */
  const addressNames = () => {
    const t = thingOf(window.location.pathname), own = pageAddress(), to = window.location.pathname + window.location.search;
    if (noticeInAddress() && signedIn()) return { page: noticesPage, to };
    if (atMatches()) return reaches("matches") ? { page: "matches", to } : null;
    if (t) return reaches(THING_PAGE[t.kind]) ? { page: THING_PAGE[t.kind], to } : null;
    return own && (own === "me" || reaches(own)) ? { page: own, to: `/app/${own}` } : null;
  };
  const noticesPage = reach.includes("notices") ? "notices" : "notifications";
  /** A notice opened on the pad: Notices comes when the pad closes. */
  const owed = useRef(/** @type {string | null} */ (null));
  // His steps begin once he is in (lib/steps.js): where he was, after a reload; the page he arrived at, one step on
  // from his first screen; or that screen. The pad keeps its own entries, so it is waited for.
  const who = signedIn() ? profile()?.user?.id ?? "" : "demo";
  const asWhat = `${who} ${(profile()?.assignments ?? []).map((/** @type {any} */ a) => a.role).sort().join()} ${role} ${as?.key ?? ""}`;
  useEffect(() => { addressesName(addressNames); });
  const wasPad = useRef(false);
  useEffect(() => {
    const closed = wasPad.current; wasPad.current = padUp;
    // A pushed notice waits for who it was sent to.
    if (!inApp || padUp || (!signedIn() && noticeInAddress())) return;
    if (!stepNow()) {
      const b = begins.current; begins.current = {};
      beginSteps({ who, key: asWhat, first: b.first ?? homeFor(drawn), page, section: pageSection, arrive: b.go === undefined ? addressNames() : b.go, asked: !!b.go, resumed: !b.fresh });
    } else if (closed) backToPlace();
    const id = owed.current; owed.current = null;
    if (id) openNotice(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inApp, padUp, asWhat, !step]);
  // The menu's own Match Centre, tapped while a match is open in it, goes back to the list, as any page's own entry
  // does from one thing open on it: a step like any other (lib/steps.js stepTo).
  const navTo = setPage;
  // Redesign slice 10 (DESIGN_DIRECTION §2.1: at most one row under the header): with a fixture open, its own page
  // has Back and its tools in one row, so the Matches bar's links do not sit above it. Its address, kept current
  // through the back button and the route's own event, written out for the ceiling above.
  const onFixture = useSyncExternalStore(onAddress, onFixtureAddress, () => false);

  // Q11: a player's, a team's and a ground's address (lib/things.js), by id only. The screen that shows it (Team,
  // Players; Team, the side; Fields) opens on that thing, for a reader whose menu reaches that screen; anyone else is
  // left at his first screen. The screen asks its own read, which refuses the rest.
  /** Open a thing from inside the app: its address, then its screen. @param {"players" | "teams" | "grounds"} kind @param {string} id */
  const openThing = (kind, id) => {
    const path = thingPath(kind, id);
    if (!path && kind === "players") setProfileTarget(id);
    setPage(THING_PAGE[kind], null, path);
  };
  /**
   * The header's search opening what a result names (Kameel, 17 Dec 2026): a boy, a side or a ground by its address
   * (openThing); a fixture by the Match Centre's (/app/matches/<id>, written out for the ceiling, as navTo's is: the
   * Match Centre opens it if this person's fixtures read holds it); a member of staff on Profiles; a competition on
   * Competitions, which takes the search's note (lib/competitionNav.js). Each screen asks its own read, as ever.
   * @param {"players" | "teams" | "grounds" | "matches" | "competitions" | "staff"} kind @param {string} id
   */
  const openFound = (kind, id) => {
    if (kind === "players" || kind === "teams" || kind === "grounds") { openThing(kind, id); return; }
    if (kind === "matches") setPage("matches", null, "/app/matches/" + encodeURIComponent(id));
    else if (kind === "staff") { setProfileTarget(id); setPage("profiles"); }
    else if (kind === "competitions") setPage("competitions", "competitions");
  };
  /**
   * The thing in view changed on its own screen: from the list to a boy or a ground is a step, and from one to another
   * the address follows in place.
   */
  const followThing = (/** @type {"players" | "grounds"} */ kind, /** @type {string} */ id) => {
    const path = thingPath(kind, id);
    if (path) thing ? followAddress(path) : setPage(THING_PAGE[kind], null, path);
  };

  // D16: a pushed notice opens /app?notice=<id> (firebase-messaging-sw.js). Arriving on it opens Notices, a parent's
  // or everyone else's, which opens that notice and drops the id from the address. A restored app has no session
  // (the token lives in memory), so it asks him to sign in first and comes here after. A pad stays up: Notices is
  // under it when it closes.
  useEffect(() => {
    if (appState !== "app" || scorerOpen || !noticeInAddress()) return;
    if (!opening && !signedIn()) setAppState("login");
  }, [appState, scorerOpen, opening]);
  /** The bar's Open, or a tap on a system notification with the app already open (shell/PushGate.jsx). */
  const openNotice = (/** @type {string} */ id) => {
    if (padUp) { owed.current = id; return; }
    setNoticeKey((n) => n + 1);
    setPage(noticesPage, null, "/app?notice=" + id);
  };
  // Alerts while the app is open. Fetched once the app is up; a phone that cannot fetch it goes without.
  const [Push, setPush] = useState(/** @type {any} */ (null));
  useEffect(() => {
    if (appState === "app" && !Push) import("./shell/PushGate.jsx").then((m) => setPush(() => m.PushGate)).catch(() => {});
  }, [appState, Push]);
  const push = Push && <Push role={role} onPad={scorerOpen} onOpen={openNotice}/>;

  // My profile answers at /app/me for everybody. PLATFORM_CONTROLS §7: the platform's home answers at /app/platform, as
  // the Match Centre does at /app/matches: a page's own address (lib/steps.js), honoured for a reader who reaches it.

  // Counted by the SERVER over the notices it agreed to send this person
  // (my_notifications, db/89), from the one store every badge reads. A badge
  // is a disclosure: "3 unread" built from rows nobody authorised states a
  // fact about data the reader may not have.
  // A "Needs you" row that names one thing on the screen it opens (lib/fixNote.js): brought into view once drawn.
  useFix(page);
  // Null while uncounted, so a badge can tell a first count from a number that changed.
  const { unread: unreadCount } = useNotifications(role);
  // Invitations to leagues waiting for this person's answer. The API writes no
  // notification for one yet, so the navigation says so (lib/invitations.js).
  const invitesWaiting = useWaitingInvitations(`${appState}:${role}:${page}`);

  // The scorer's chunk, requested before anyone asks for it — see the note
  // at the top of this file. Fire-and-forget: a failure here is a slow
  // network, and the fetch on opening the pad will try again.
  useEffect(() => {
    if (appState === "app" && canScore(role)) { loadScorer().catch(() => {}); loadHeld().catch(() => {}); }
  }, [appState, role]);

  // ── Auth screens ──
  const backToPad = () => { const back = loginForPad; setPadLeft(false); setLoginForPad(false); if (back) setAppState(back); };
  if (opening && !padUp) return (
    <><style>{GLOBAL_CSS}</style>
      {opening === "asking" ? <Loading what="your screens"/> : opening === "pin"
        ? <Suspense fallback={<Loading what="your screen"/>}><PinScreen first={pinAsk.current} held={held} onIn={(/** @type {any} */ p) => { setOpening(false); loginAgain.current(p); }} onGone={() => handleSignOut()} onOther={() => { setOpening(false); setAppState("login"); }}/></Suspense>
        : <Suspense fallback={<Still/>}><Opening waiting={opening} held={held} onAgain={() => openAgain.current()} onOut={pinPhone() ? undefined : () => handleSignOut()}
        onBack={padLeft && loginForPad ? backToPad : undefined}/></Suspense>}
    </>
  );
  if ((appState === "login" || nobody) && onJoinLink) return (
    <><style>{GLOBAL_CSS}</style>
      <Suspense fallback={<Loading what="the link"/>}><JoinLink onLogin={handleLogin} onLeave={() => setOnJoinLink(false)}/></Suspense>
    </>
  );
  if (appState === "login" || nobody) return (
    <><style>{GLOBAL_CSS}</style>
      {/* From a live pad (SCRBRD-078): the real sign-in only, and back to
          the pad after it — never the demo, whatever the server check said
          while the phone had no signal. */}
      <LoginPage onLogin={handleLogin} liveOnly={!!loginForPad && !padLeft} ended={ended} toRead={noticeInAddress() ? SIGN_IN_TO_READ : null} held={held} signUp={(door === "signup" || door === "school") && !loginForPad}
        onBack={loginForPad ? backToPad : undefined}/>
    </>
  );
  // The pad, full-screen, wherever it was opened from.
  const padView = ({ asRole, onJoinSchool = null, backTo = padBackTo }) => (
    <>
      <style>{GLOBAL_CSS}</style>
      {/* The key forces a remount when the scorer is pointed at a different
          match, so no state from the previous one survives. It used to be
          built from scorerResume.innings[0].balls, which assumed every resume
          carried a seeded innings — true for the demo fixtures and false for a
          real one, where there is no stored score to seed from and the log
          starts empty. Keying on the match id says what it means and works for
          both. */}
      {push}
      <div className="scorer-shell">
        <Suspense fallback={<Loading what="the scorer"/>}>
          <ScorerApp
            key={scorerResume ? `${scorerResume.cfg?.matchId ?? scorerResume.cfg?.team1 ?? "resume"}${scorerResume.cfg?.checkBook ? "#check" : ""}`
              : scorerEntry ? `entry:${scorerEntry.resume ?? scorerEntry.start ?? ""}` : "new"}
            resume={scorerResume}
            padEntry={scorerEntry}
            onPracticeActive={setScorerPractice}
            // The pad asks it once: whether this account files the umpires'
            // report of a suspension itself (SCRBRD-094; rbac/conduct.js).
            role={asRole}
            onSignIn={() => { setLoginForPad(appState === "pending" ? "pending" : "app"); setAppState("login"); }}
            onJoinSchool={onJoinSchool}
            // The way back is the scorer's own: the first key in the pad's
            // title bar (step 2 of the redesign), floating on its setup and
            // result screens. It used to float over the pad's bar from here.
            onExit={closePad}
            // The waiting screen's "Start a practice match": the pad's own start screen, as Matches' button opens it.
            onPractice={() => { setScorerEntry(null); setScorerMatchId(null); setScorerResume(null); }}
            // SECOND_SCORER C2: "Keep the check book" on the other-phone screen
            // reopens this pad as the match's check book (opened on the server first).
            onKeepCheckBook={() => setScorerResume((r) => (r?.cfg ? { ...r, cfg: { ...r.cfg, checkBook: true, restored: undefined } } : r))}
            // Its Back's words (slice 12b): where the scorer came from, the menu's word for the page under the pad.
            backTo={backTo}
            // "Watch the score" (redesign slice 13): another phone holds the
            // match, so the pad gives way to the Match Centre on it, at its
            // address (/app/matches/:id, which the Match Centre opens on
            // mounting). A menu with no Match Centre goes back home.
            onWatch={(id) => {
              closePad();
              if (!id || !reaches("matches")) return;
              // From a pad opened on Matches, the match it opens is Matches' own: its Back is Matches (slice 12b).
              if (page === "matches" && !padDirect) openedInside("matches", id);
              setPage("matches", null, `/app/matches/${encodeURIComponent(id)}`);
            }}/>
        </Suspense>
      </div>
    </>
  );

  // His work here is stopped: said before any of his screens, and before "you have no school yet".
  if (stopped && signedIn() && appState !== "login") return (
    <><style>{GLOBAL_CSS}</style>
      <Suspense fallback={<Loading what="your account"/>}>
        <StoppedWork key={sitting} session={stopped.p} pad={stopped.pad} onSignOut={() => handleSignOut()} onAgain={() => lookAgain.current(0)}
          onCarryOn={() => { const p = stopped.p; readStop(p); handleLogin(primaryRole(p), p.user?.name || userName, p); }}/>
      </Suspense>
      {covered && <SignInCover onLogin={handleLogin}/>}
    </>
  );

  if (appState === "pending") {
    // The pad, opened from the no-school home (openPadNoSchool): no role, and back home on exit.
    if (scorerOpen && scorerEntry?.homeOnly) return padView({ asRole: null, backTo: "Home", onJoinSchool: () => { closePad(); setJoinFirst((n) => n + 1); } });
    return (
      <><style>{GLOBAL_CSS}</style>
        {/* The same sign-out the shell uses. This one cleared the profile and
            left the persisted session behind, so a reload put the next person
            back where the last one stood. */}
        <Suspense fallback={<Loading what="your account"/>}>
          <NoSchool key={sitting} name={userName} onSignOut={() => handleSignOut()} onRemoved={() => handleSignOut({ gone: true })} onSignInAgain={() => handleSignOut({ keepDoor: true })} onJoined={handleJoined} onOpenPad={openPadNoSchool} joinFirst={joinFirst} kindFirst={door}/>
        </Suspense>
        {covered && signedIn() && <SignInCover onLogin={handleLogin}/>}
      </>
    );
  }

  // ── Live Scorer — full-screen takeover ──
  // Never a pad opened from the no-school home here: that one is the pending branch's, with no role.
  if (scorerOpen && canScore(role) && !scorerEntry?.homeOnly) return padView({ asRole: role });

  // ── Main app ──
  //
  // The day-of landing screen (SCRBRD-085). A driver holds transport.drive,
  // which no other role grants, so that capability alone identifies the
  // account. A groundskeeper is `facility.manage` WITHOUT `team.manage` — the
  // thing that separates the "facilities" role's narrow capability set from
  // schooladmin, sportsadmin and directorofsport, who also hold
  // facility.manage but run the ordinary desktop and must keep it. Neither
  // check names a role: a school that granted a groundskeeper transport.drive
  // as well, say, would land them on the driver screen, which is a person's
  // actual capability describing them more truly than a role label would.
  // Of the one role he asked to be shown (`drawn`), or of everything he holds.
  const isDriverLanding = holdsCapability(drawn, "transport.drive");
  const isGroundskeeperLanding = !isDriverLanding
    && holdsCapability(drawn, "facility.manage") && !holdsCapability(drawn, "team.manage");
  // The scorer's home (GA-I13): an account that may start scoring and neither
  // picks a side nor reads its roster — the scorer's bundle alone. Asked of
  // every role the person holds (GA-I07), so a scorer who also coaches keeps
  // the day sheet and its match-day card. Presentation only, like the two
  // above; the claim is decided in Postgres.
  const isScorerLanding = !isDriverLanding && !isGroundskeeperLanding
    && scorerLanding((cap) => holdsAsHeld(role, cap, shownRoles()));
  // The DSO card goes last on every Today (Q7; review S3): the day sheet draws its own, and the driver's, the
  // groundskeeper's and the scorer's Todays carry it under theirs. The same card for everyone at the school.
  const dsoLast = <div className="os-page" data-testid="today-dso-last" style={{ marginTop: "16px" }}><Suspense fallback={null}><DsoCard onRaise={() => setPage("safeguarding")}/></Suspense></div>;
  const dashboardView = isDriverLanding ? <><DriverDayView role={role} onNav={setPage}/>{dsoLast}</>
    : isGroundskeeperLanding ? <><GroundskeeperDayView role={role} onNav={setPage} onOpenGround={(id)=>openThing("grounds", id)}/>{dsoLast}</>
    : isScorerLanding ? <><ScorerHomeView role={role} onNav={setPage} onOpenScorer={openScorer} onOpenPad={openPad}/>{dsoLast}</>
    : <DashboardView role={drawn} onNav={setPage} onOpenScorer={openScorer} onOpenPlayer={(id)=>openFound("players", id)}/>;
  const VIEW_MAP = {
    dashboard:    dashboardView,
    matches:      <MatchCentreView   role={role} onOpenScorer={openScorer} onNav={setPage} onNavProfile={(id)=>openThing("players", id)}/>,
    competitions: <CompetitionsHome  role={role} section={pageSection}/>,
    // Still a route (a saved session, a link): the Competitions home opened on Leagues.
    leagues:      <CompetitionsHome  role={role} section="leagues"/>,
    squad:        thing?.kind === "teams" ? <TeamPage role={role} id={thing.id} onNav={setPage}/> : <SquadView role={role} onNav={setPage} onOpenTeam={(school, code)=>openThing("teams", teamId(school, code))}
                    onOpenPlayer={reaches("profiles") ? (id)=>openThing("players", id) : null}/>,
    profiles:     <ProfilesView      role={role} profileTarget={profileTarget} onClearTarget={()=>setProfileTarget(null)}
                    addressed={thing?.kind === "players" ? thing.id : null} onSelectPlayer={(id)=>followThing("players", id)}
                    onClearAddress={()=>stepOut(()=>setPage("profiles"))}
                    onOpenMatch={(id)=>openFound("matches", id)}/>,
    analytics:    <AnalyticsView     role={role}/>,
    skills:       <SkillsView        role={role} onNav={setPage}/>,
    training:     <TrainingView      role={role}/>,
    injuries:     <InjuryView        role={role}/>,
    logistics:    <LogisticsView     role={role} section={pageSection} onNav={setPage}/>,
    calendar:     <CalendarView      role={role} onNav={setPage}/>,
    fields:       <FieldsView        role={role} onNav={setPage}
                    groundId={thing?.kind === "grounds" ? thing.id : null} onSelectGround={(id)=>followThing("grounds", id)}/>,
    readiness:    <ReadinessOverview role={role} onNav={setPage}/>,
    // School (EXPERIENCE_PASS §1.3, §1.6): People is the staff register's screen with Settings' People and Import
    // under it; Access is Management with Settings' Roles; Record is Settings' School. Each part as it was.
    staff:        <><StaffView role={role}/><SettingsView role={role} part="people" users={users} setUsers={setUsersTracked} onDirectoryChanged={refreshDirectory} onOpenPlayer={reaches("profiles") ? (id)=>openThing("players", id) : null}/></>,
    record:       <SettingsView      role={role} part="record" users={users} onNav={setPage}/>,
    officials:    <OfficialsView     role={role} onNav={setPage}/>,
    sponsors:     <SponsorsView      role={role}/>,
    modules:      <ModulesView       role={role}/>,
    news:         <NewsView          role={role} onNav={setPage}/>,
    notifications:<NotificationsView key={noticeKey} role={role} onNav={setPage}/>,
    safeguarding: <SafeguardingView  role={role}/>,
    // The person's own Settings, under their name in the header (§1.6): Me, and their own record's passport. Slice 24d:
    // the lift club is on Family and a pupil's Passport on his Me; Settings opens each from a row where it was.
    settings:     <SettingsView      role={role} onSignOut={handleSignOut} onNav={setPage}/>,
    management:   <ManagementView    role={role} onDirectoryChanged={refreshDirectory} usersAfter={<SettingsView role={role} part="roles" users={users}/>}/>,
    rulebook:     <RulebookView      role={role}/>,
    // Platform (§1.3; PLATFORM_CONTROLS §7): the platform's home first, then what no school holds, each under the
    // capability its panel was drawn for, and the pitch deck last.
    platform:     <PlatformHome      role={role} onNav={setPage}/>,
    pitchdeck:    <PitchDeckView     role={role} onNav={setPage}/>,
    requests:     <SchoolRequestsView role={role}/>,
    support:      <SettingsView      role={role} part="support"/>,
    dls:          <SettingsView      role={role} part="dls"/>,
    roadmap:      <SettingsView      role={role} part="roadmap"/>,
    selection:    <SelectionView/>,
    // The family app (step 4 P1–P7) and the pupil's (S1–S4).
    children:     <FamilyHome        role={role} onNav={setPage} onOpenScorer={openScorer}/>,
    fixtures:     <FamilyMatches     role={role}/>,
    notices:      <FamilyNotices     key={noticeKey} role={role} onNav={setPage}/>,
    family:       <FamilyFile        role={role} onNav={setPage}/>,
    myhome:       <PupilHome         role={role} onNav={setPage} onOpenScorer={openScorer}/>,
    mymatches:    <PupilMatches      role={role}/>,
    me:           <MyProfile         role={role} name={userName} onNav={setPage} onOpen={openFound}/>,
  };
  // One header for everybody (DESIGN_DIRECTION §2.1, slice 12), laid out for
  // a signed-in parent's or pupil's app without the staff's search; the
  // demonstration keeps the staff layout, whose role list is the only way to
  // leave a persona there.
  const persona = shownPersonaOf(role);
  const personaHeader = persona && signedIn();
  // A persona that lands on a page it has no view for opens its own Home,
  // never the staff dashboard.
  const home = homeFor(drawn);
  const shown = VIEW_MAP[page] ? page : home;
  // Where he came from (slice 12b): the last other page, if it is one this shell draws, and the way back to it.
  // Nothing on a direct link or a fresh load: each screen's Back then names its fixed parent (lib/backStack.js).
  const last = cameFrom();
  const came = last.from && VIEW_MAP[last.from.key] && last.from.key !== shown ? last : { from: null, back: null };
  // The phone's dock (slice 31; lib/dock.js): for everyone in the shell, the demonstration's spectator too. The
  // signed-out spectator never reaches the shell: his are the public pages, which draw none.
  const dock = isMobile;
  const stepAsked = signedIn() && whoIsAsked().asked;

  return (
    <>
      <style>{GLOBAL_CSS}</style>
      <SignalLine/>
      {oldMatch && <Suspense fallback={null}><OldMatchAsk match={oldMatch.match} onClose={() => setOldMatch(null)}
        onScore={() => openScorer(oldMatch.match, oldMatch.asRole, { old: true })} onPractice={() => openScorer(null, oldMatch.asRole)}/></Suspense>}
      <div key={sitting} className="os-shell" data-dock={dock ? "true" : undefined} style={{display:"flex",minHeight:"100vh",background:D.bg}}>
        {/* First in the document, so it is the first thing a keyboard reaches.
            Without it, getting to the content means tabbing past every
            navigation entry on every single page change — and the nav is up to
            nineteen entries long. Invisible until focused. */}
        <a href="#os-content" className="skip-link" data-testid="skip-link">Skip to content</a>
        <OffPageGuard page={page} home={home} onNav={replacePage}/>
        {!isMobile&&<Sidebar role={role} active={page} onNav={navTo} collapsed={collapsed} onToggle={()=>setCollapsed(!collapsed)} notifCount={unreadCount} invites={invitesWaiting} userName={userName} onSignOut={handleSignOut} persona={persona} home={home} onShow={handleShow}/>}
        <div style={{flex:1,display:"flex",flexDirection:"column",minWidth:0,overflow:"hidden"}}>
          {/* Said on every screen, not once on the login page. The shell can
              be reached without a session — the demo entry, a restored
              appState after a reload that dropped the token — and from inside
              it a mock roster and a real one look the same. One line, above
              everything, for as long as there is no token. */}
          {!signedIn() && (
            <div role="status" data-testid="demo-banner" style={{display:"flex",alignItems:"center",justifyContent:"center",gap:"12px",padding:"6px 16px",background:clr(D.amber,0.14),borderBottom:`1px solid ${D.amber}`,fontFamily:D.body,fontSize:"12px",color:D.textPrimary}}>
              <div style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:"0 8px"}}><StateLabel kind="demo" compact/><span>You are not signed in. Nothing on these screens is a school's, and nothing is saved.</span></div>
              <button onClick={()=>setAppState("login")} className="pressBtn" data-testid="demo-banner-signin" style={{padding:"3px 10px",minHeight:"44px",borderRadius:D.pill,border:`1px solid ${D.amber}`,background:"transparent",color:D.textPrimary,fontFamily:D.head,fontSize:"12px",fontWeight:700,cursor:"pointer"}}>Sign in</button>
            </div>
          )}
          <AppHeader role={role} persona={personaHeader ? persona : null} wide={!isMobile} demo={!signedIn()} home={home}
            onNav={navTo} onShow={handleShow} onRoleChange={handleRoleChange} userName={userName} active={page} onSignOut={handleSignOut} onOpen={openFound}/>
          <main id="os-content" tabIndex={-1} className="os-main" data-testid="os-main" data-page={shown} data-persona={persona ?? undefined} style={{flex:1,overflowY:"auto",outline:"none"}}>
            {/* One boundary round the routed view, keyed on the page: a view
                that throws is replaced by a card in its own place, and the
                nav, the top bar and this <main> stay. Inside the Suspense so
                a view whose chunk fails to load is caught too. ViewChange
                says which view has loaded and moves focus here (above). */}
            <Suspense fallback={<Loading what="this page"/>}>
              <ViewChange page={shown} title={NAV_META[shown]?.label ?? page}/>
              <ErrorBoundary key={`${page} ${locks}`} name={NAV_META[page]?.label ?? "page"}>
                {/* Today, Matches, Team, School and Platform (EXPERIENCE_PASS §1.3): the home's sections over the screen, each section the
                    destination it came from, drawn only where this reader reaches it (design/homes.js). */}
                {FRAMED.includes(homeOf(shown)) && !(shown === "matches" && onFixture) && (
                  <div className="os-home-frame" data-testid="home-frame">
                    <HomeBar home={homeOf(shown)} role={role} section={shown} onSection={(k) => navTo(k)} onNav={navTo} scroll invites={invitesWaiting}/>
                  </div>
                )}
                {as && shown === home && <Suspense fallback={null}><ShowingAs role={role} onShow={handleShow}/></Suspense>}
                {stepAsked && shown === home && <Suspense fallback={null}><StepNotice onOpen={() => { openPhoneNext(); setPage("settings"); }}/></Suspense>}
                {shown === home && home !== "myhome" && signedIn() && <Suspense fallback={null}><FirstAidDoor page role={role}/></Suspense>}
                <ProfileDoor.Provider value={{ reach, go: setPage, player: (id) => openThing("players", id) }}><BackContext.Provider value={came}>{step ? VIEW_MAP[shown] || VIEW_MAP.dashboard : <Loading what="this page"/>}</BackContext.Provider></ProfileDoor.Provider>
              </ErrorBoundary>
            </Suspense>
          </main>
        </div>
        {/* The dock (slice 31): the phone's homes, in one floating bar that never changes with the page. Not on the
            pad, which returned above as its own full screen, nor on a public page, which never draws the shell. */}
        {dock&&<Dock role={role} active={page} onNav={navTo} invites={invitesWaiting}/>}
        {push}
        {askLeave && <Suspense fallback={null}><LeaveAsk/></Suspense>}
        {stepAsked && <Suspense fallback={null}><StepHost role={role} covered={covered} onLocked={() => { forgetReads(); setLocks((n) => n + 1); }}/></Suspense>}
      </div>
      {/* Over Today alone: from there the pad leaves nothing half typed behind it. */}
      {covered && signedIn() && <SignInCover onLogin={handleLogin} held={page === "dashboard" && held}/>}
    </>
  );
}
