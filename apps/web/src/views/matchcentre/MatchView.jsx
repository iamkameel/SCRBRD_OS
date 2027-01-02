import { PAST_WORDS, pastOf } from "../../lib/matchDay.js";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lazyAgain } from "../../lib/lazyAgain.jsx";
import { T } from "../../design/tokens.js";
import { useTheme } from "../../design/theme.js";
import { deriveMatch, fromRow } from "@scrbrd/scoring";
import { deriveCommentary } from "@scrbrd/scoring/commentary";
import { api, apiStatus, signedIn } from "../../lib/api.js";
import { useRows, useWeather, useLive } from "../../lib/live.js";
import { RainArt } from "./rainArt.jsx";
import { rainStory } from "../../lib/rainStory.js";
import { GroundWordLine } from "../../ui/groundWordLine.jsx";
import { boardInnings, checkBookAsked, competitionOf, figureBand, logStamp, matchLine, nameBook, resultText, revisionNotice, sideOfTeam, sidesOf, namedInnings, offersCheckBook, playStartedUnder, statusSentence, teamNamer, teamOf, withSides } from "../../lib/matchCentre.js";
import { seedCompletedMatch } from "../../scorer/seed.js";
import { PlayerProfileModal, parseBalls, parseScore, teamSquad } from "../shared.jsx";
import { can, filterRecord } from "../../rbac/records.js";
import { ShotWheel } from "../../scorer/charts.jsx";
import { HeldLine } from "../../ui/heldShots.jsx";
import { sectorsOver } from "../../lib/shotsHeld.js";
import { useIsMobile } from "../../shell/MobileNav.jsx";
import { Icon } from "../../ui/icons.jsx";
import { ErrorBoundary } from "../../ui/ErrorBoundary.jsx";
import { AnalyticsTab, CommentaryTab, DetailsTab, FallStrip, StandsTab, SummaryTab, summaryIsResult } from "./tabs.jsx";
import { ScorecardTab } from "./scorecard.jsx";
import { HeaderScores, StatusLine } from "./scores.jsx";
import { liveSuperOverLine, matchInningsOf, superOverCommentary } from "../../lib/superOver.js";
import { Quiet } from "./bits.jsx";
import { ReadState } from "../../ui/primitives.jsx";
import { readState } from "../../lib/readState.js";
import { ConfirmResultPanel, ConfirmScorecardPrompt, OnwardLinks, PreTossCard, RevisionBanner } from "./fulltime.jsx";
import { OfficialLine, OfficialPanel, useOfficial } from "./official.jsx";
import { SettleBooks } from "./settleBooks.jsx";
import { PotmPanel, usePotm } from "./potm.jsx";
import { liveRefreshMs, useMoments, useTicker } from "./live.js";
import { BigScreen, useGroundSides } from "./bigscreen.jsx";
import { CaptainTab } from "./captainTab.jsx";
import { termsOf } from "../../lib/captain.js";
import { cockpitGate, withSwitches } from "../../lib/cockpit.js";
import { useFeatures } from "../../lib/features.js";
import { couldConfirmResult, profile } from "../../lib/session.js";
import { checkBookState, openCheckBook } from "../../lib/checkBookApi.js";
import { CoachTab } from "../cockpit/CoachTab.jsx";
import { clockWords, correctedAt, correctionsOf, inningsWords, correctionText, withCorrectionLines } from "../../lib/corrections.js";
import { ballLine } from "../../lib/correctionEffect.js";
import { CorrectedChip, StaleLine } from "./corrected.jsx";
import { CorrectionsSheet, pendingWords } from "./corrections.jsx";
import { backWord } from "../../lib/backStack.js";
import { useBackCloses, useBackSays } from "../../lib/steps.js";
import { StateLabel } from "../../ui/stateLabel.jsx";
import { PadGate } from "../../ui/padGate.jsx";
import { TabStrip, panelLabel } from "./tabStrip.jsx";
import { NARROW_PX, homeTab, tabOr } from "../../lib/matchTabs.js";
import { scoresItHere } from "../../lib/enterScoring.js";
import { useDutyScorerHere, useLogOnThisPhone } from "../../lib/scoringHere.js";
import { scrollerOf } from "../../lib/toBall.js";
import { ballsOf, mayListBalls } from "../../lib/ballsOf.js";
import { PageTools } from "./pageTools.jsx";
import { FigureBand, LogStamp } from "./spectatorHeader.jsx";
import { GamesNow } from "./gamesNow.jsx";
import { opensPassportOf } from "../../lib/passportLink.js";
import { useScorers } from "../../ui/scorersLine.jsx";

// CRI-3.2: a boy's passport over the scorecard, its own chunk, fetched on the first tap.
const PassportSheet = lazyAgain(() => import("./passportSheet.jsx"));

/**
 * CRI-3.2: the link on a scorecard row to a boy's passport, drawn here and not
 * in the scorecard the public page shares (its bundle pays for nothing it
 * cannot draw). With `label` (a bowler's name) the name itself is the link, one
 * tap; without (a batter's opened row) it is a Profile button,
 * named "Profile, {his name}" for a screen reader, the name the scorecard shows.
 * @param {{onOpen: (e: any) => void, name: string, label?: any}} p
 */
function PassportLink({ onOpen, name, label = null }) {
  if (label != null) return (
    <button type="button" onClick={onOpen} data-testid="mc-passport-open" className="os-state"
      style={{ minHeight: "44px", minWidth: 0, padding: 0, display: "flex", alignItems: "center", gap: T.space.xs, flexWrap: "wrap",
        cursor: "pointer", background: "transparent", border: "none", borderRadius: T.radius.sm, color: "inherit", font: "inherit", textAlign: "left" }}>
      {label}<span style={{ fontSize: "13px", fontWeight: 500, color: T.content.secondary, whiteSpace: "nowrap" }}>Profile <span aria-hidden="true">›</span></span>
    </button>
  );
  return (
    <button type="button" onClick={onOpen} data-testid="mc-passport-open" className="pressBtn os-state" aria-label={`Profile, ${name}`}
      style={{ minHeight: "44px", padding: `0 ${T.space.lg}`, cursor: "pointer", background: "transparent",
        border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill,
        color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 500 }}>
      Profile
    </button>
  );
}

/**
 * THE MATCH CENTRE — one fixture, followed (DESIGN_DIRECTION §10, step 3c).
 *
 * Kameel's 2.0 spectator Match Center, rebuilt on the redesign's foundations:
 * the sides named in full where there is room and by code where not, the
 * match line under the title, and six tabs in the prototype's order —
 * Summary (the Board, with its Tier 2 line), Scorecard (p7–p9), Commentary
 * (the shared generator, SCRBRD-098), Partnerships, Analytics and Match
 * details. On a phone (CRI-1.3) the strip is Summary, Scorecard and
 * Commentary and the rest are under More (tabStrip.jsx); opened from the
 * Match Centre, each tab has its own address (lib/matchTabs.js).
 *
 * SIGNED IN. Everything here is read from the match's own ball log —
 * `GET /api/matches/:id/events`, folded by @scrbrd/scoring — the read the
 * scorecard always used. Names are the ones the log carries (the squads the
 * scorer's pad wrote), exactly as the scorecard shows them; the commentary
 * takes them through its `nameOf` hook. Nothing here is public: the public
 * page (SCRBRD-083, src/public/PublicMatch.jsx) is its own component, which
 * shares this view's tabs (tabs-core.jsx, scorecard.jsx) over a log the
 * server has already redacted, and imports nothing signed-in.
 *
 * Signed out (the demonstration), the fixture's summary score is
 * reconstructed by the seeder, as the Scorecard always was, and says so; it
 * has no log, so it has no commentary.
 */

const TABS = [
  { id: "summary",      label: "Summary" },
  { id: "scorecard",    label: "Scorecard" },
  { id: "commentary",   label: "Commentary" },
  { id: "partnerships", label: "Partnerships" },
  { id: "analytics",    label: "Analytics" },
  { id: "details",      label: "Match details" },
];


/**
 * The match's log and its fold. A signed-in session reads the real log and
 * never falls back to a reconstruction (a fabricated number beside a real
 * name reads exactly like a true one); the demonstration seeds one.
 *
 * While the match is live the log is read again on every poll and the
 * figures follow it, as a live board should. Once it is not, the poll asks
 * only whether the log has grown past the head on screen (`?since=head`): a
 * correction made after the match — an approved amendment, a released ball —
 * then says "Updated · refresh", and the figures change on the reader's tap,
 * never under his finger (GA-I36 §7; there is no push, Kameel 8 Oct). A
 * failed poll keeps the match on screen and says so, with the time of the
 * read it is showing (I08).
 *
 * A fixture still to be played is not settled: a log that grows under it is
 * play starting (the toss's setup, the first ball), not a correction, so the
 * poll reads it as a live page would, with no "Updated" to tap (the match-day
 * bug of 16 Dec 2026: a coach's page opened in Matches before play kept the
 * fixture as it was then). The page's status follows (MatchView, `behind`).
 */
function useMatchLog(match, players) {
  const [state, setState] = useState(() => ({ loading: signedIn(), error: null, events: null, shots: null, recovered: new Map(), head: 0,
    okAt: null, stale: false, refreshing: false, failed: false }));
  const live = match.status === "live";
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!live || !signedIn()) return undefined;
    const t = setInterval(() => { if (!document.hidden) setTick((x) => x + 1); }, liveRefreshMs());
    return () => clearInterval(t);
  }, [live]);
  // Settled: is there a head beyond ours? Asked only once a read is on screen.
  const settledHead = !live && signedIn() && state.events ? state.head : null;
  const unplayed = match.status === "upcoming";
  useEffect(() => {
    if (settledHead == null) return undefined;
    const t = setInterval(async () => {
      if (document.hidden) return;
      try {
        const { events: rows } = await api(`/api/matches/${match.id}/events?since=${settledHead}`);
        // Play has started under a page opened before it: read the log, as a live page does.
        if (unplayed && (rows ?? []).some((r) => r.seq > settledHead)) { setTick((x) => x + 1); return; }
        // Against the head on screen NOW, not the one this poll was asked
        // from: a poll still in flight when the reader taps refresh answers
        // after the new read, and would otherwise call it stale again.
        setState((s) => ({ ...s, failed: false, stale: s.stale || (rows ?? []).some((r) => r.seq > s.head) }));
      } catch {
        setState((s) => ({ ...s, failed: true }));
      }
    }, liveRefreshMs());
    return () => clearInterval(t);
  }, [match.id, settledHead, unplayed]);
  useEffect(() => {
    if (!signedIn()) { setState((s) => ({ ...s, loading: false, error: null, events: null })); return undefined; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: s.events == null, error: null }));
    (async () => {
      try {
        // `fold`: how the server folds this match — the fixture's start and
        // format (SCRBRD-113) — so the scorecard here folds it alike.
        // `shots`: once it is over, what is held of each boy's own (db/262).
        const { events: rows, fold, shots } = await api(`/api/matches/${match.id}/events`);
        // A released held ball says so on its row (db/14); when it was
        // released is the row's server time.
        const recovered = new Map((rows || []).filter((r) => r.recovered).map((r) => [r.seq, Date.parse(r.server_ts)]));
        const head = (rows || []).reduce((m, r) => Math.max(m, r.seq), 0);
        if (!cancelled) setState({ loading: false, error: null, events: (rows || []).map(fromRow), fold: fold ?? {}, shots: shots ?? null, recovered, head,
          okAt: Date.now(), stale: false, refreshing: false, failed: false });
      } catch (e) {
        // A read that fails with a match already on screen keeps it there and
        // says so; only a first read that fails has nothing to show.
        if (!cancelled) setState((s) => (s.events ? { ...s, loading: false, refreshing: false, failed: true }
          : { ...s, loading: false, refreshing: false, error: e.code || "unreachable", status: e.status ?? null }));
      }
    })();
    return () => { cancelled = true; };
    // And as it ends, or is back on, under an open page: what is each boy's own is his from then.
  }, [match.id, tick, live]);
  const refresh = () => { setState((s) => ({ ...s, refreshing: true })); setTick((x) => x + 1); };

  const demo = useMemo(() => {
    if (signedIn()) return null;
    const inns = [];
    if (match.scorecard?.home) inns.push({ ...parseScore(match.scorecard.home.score), balls: parseBalls(match.scorecard.home.overs) });
    if (match.scorecard?.away) inns.push({ ...parseScore(match.scorecard.away.score), balls: parseBalls(match.scorecard.away.overs) });
    if (!inns.length) return { innings: [], cfg: { overs: match.overs || 20 } };
    return seedCompletedMatch({
      matchId: match.id, team1: match.homeTeam, team2: match.awayTeam,
      squad1: teamSquad(match.homeTeam, players), squad2: teamSquad(match.awayTeam, players),
      inns: inns.map((x) => ({ runs: x.runs, wickets: x.wkts, balls: x.balls })),
      liveLast: match.status !== "complete",
    });
  }, [match, players]);

  // Each innings stamped with the side that batted it (withSides()): two sides
  // that share a name ("1XI" v "1XI") are still two sides on every tab. And
  // every boy named as the scorecard names him for this reader, never by his
  // id (namedInnings(): the log's squads, this reader's roster read, a typed
  // name, else his place), so every tab reads the same names.
  const folded = useMemo(() => {
    if (!state.events) return null;
    const f = deriveMatch(state.events, state.fold ?? {});
    withSides(match, f.innings);
    namedInnings(f.innings, players ?? []);
    return f;
    // The sides are read off the fixture's names and toss, which move with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.events, state.fold, players, match.homeTeam, match.awayTeam, match.homeLabel, match.awayLabel, match.awayTeamCode, match.tossWonBy, match.tossDecision]);
  if (demo?.innings) withSides(match, demo.innings);
  return {
    loading: state.loading, error: state.error, status: state.status ?? null, events: state.events, fold: state.fold ?? {}, shots: state.shots ?? null, demo: !!demo,
    recovered: state.recovered, head: state.head, okAt: state.okAt, stale: state.stale, refreshing: state.refreshing, failed: state.failed, refresh,
    innings: folded ? folded.innings : (demo?.innings ?? []),
    result: folded ? folded.result : null,
    overs: match.overs || folded?.innings?.[0]?.overs || demo?.cfg?.overs || 20,
  };
}

/**
 * What the log has grown to, for the reads asked again as it moves. A finished match's log arriving is not it growing:
 * they were asked as the page opened, beside the log, and their answers are this log's. So until it does grow (a
 * correction) it reads as it did then, and each is asked once. Live, or a page moved on to another match: the count.
 * @param {any} match  @param {any[] | null | undefined} events
 */
function useGrownTo(match, events) {
  const n = events?.length ?? 0;
  const first = useRef({ id: match.id, n: 0 });
  if (first.current.id !== match.id) first.current = { id: match.id, n: -1 };
  else if (n && !first.current.n) first.current.n = match.status === "complete" ? n : -1;
  return n === first.current.n ? 0 : n;
}

/**
 * The result as the server reads it (SCRBRD-114 phase 3a, db/69): play from
 * the log, the match's status, and a decision taken off the field — a
 * concession, a walkover, an organiser's award — which no fold of the log can
 * see. Re-read when the log moves. Null while signed out, for a demonstration
 * fixture, or when the server could not say.
 * @param {any} match  @param {unknown} seen  what the log has grown to
 */
function useServerResult(match, seen) {
  // `seen`: what the log had grown to when this answer was asked for, so the stamp compares it only with that log.
  const [read, setRead] = useState(/** @type {{result: any, innings: any[] | null, seen: unknown}} */ ({ result: null, innings: null, seen: null }));
  useEffect(() => {
    if (!signedIn() || !match.live) { setRead({ result: null, innings: null, seen: null }); return undefined; }
    let cancelled = false;
    api(`/api/matches/${match.id}/result`)
      // The same answer carries each innings' total as the server folds the log (db/73): the stamp's check.
      .then((d) => { if (!cancelled) setRead({ result: d?.result ?? null, innings: Array.isArray(d?.innings) ? d.innings : null, seen }); })
      .catch(() => { if (!cancelled) setRead({ result: null, innings: null, seen }); });
    return () => { cancelled = true; };
  }, [match.id, match.live, match.status, seen]);
  return read;
}

// ── SCRBRD-130 R3: venue par on the board (db/74) ──
/**
 * "A typical side here would be 61/3 by now" — the server's par at the point
 * the innings has reached, at this ground (GET /api/matches/:id/venue-par),
 * with how it was reckoned; or "No venue par here yet (2 of 5)". Null signed
 * out, for a demonstration fixture, a match with no ground, or once it is over.
 * @param {any} match  @param {unknown} seen  what the log has grown to
 */
function useVenueLine(match, seen) {
  const [line, setLine] = useState(/** @type {{words: string, label: string | null} | null} */ (null));
  useEffect(() => {
    if (!signedIn() || !match.live || match.status === "complete") { setLine(null); return undefined; }
    let cancelled = false;
    api(`/api/matches/${match.id}/venue-par`)
      .then((d) => { if (!cancelled) setLine(d?.words ? { words: d.words, label: d.parAt?.label ?? null } : null); })
      .catch(() => { if (!cancelled) setLine(null); });
    return () => { cancelled = true; };
  }, [match.id, match.live, match.status, seen]);
  return line;
}
// ── end SCRBRD-130 R3 ──

// ── SCRBRD-133 G2: par and pressure (GET /api/matches/:id/par) ──
/**
 * The server's par report for the innings in play — the same one the public
 * read and the ground display serve, for a reader of the result: the ground's
 * par at this point and its track, the DLS par after rain in a chase. The
 * Board shows it only while it speaks for the position the fold stands at
 * (lib/par.js reportFor()). Null signed out and for a demonstration fixture.
 * @param {any} match  @param {boolean} demo  @param {unknown} seen  what the log has grown to
 */
function useParReport(match, demo, seen) {
  const [report, setReport] = useState(/** @type {any} */ (null));
  useEffect(() => {
    if (!signedIn() || demo) { setReport(null); return undefined; }
    let cancelled = false;
    api(`/api/matches/${match.id}/par`)
      .then((d) => { if (!cancelled) setReport(d ?? null); })
      .catch(() => { if (!cancelled) setReport(null); });
    return () => { cancelled = true; };
  }, [match.id, demo, seen]);
  return report;
}
// ── end SCRBRD-133 G2 ──

// ── EXPERIENCE_PASS Slice 2 (Q18, Q19): is the fixture on the public pages? ──
/**
 * Each side's publication as this reader's own read gives it (GET
 * /api/matches/:id/publication: fixture_publication under its own policy, a
 * side he may not read answering unpublished) and whether this deployment
 * serves public pages at all (/api/health, as the Publication section asks).
 * `home`: the ground display is served (SCRBRD-133 D2: the home side's
 * publication); `any`: the public live page is. Null until known, and on any
 * failure: no link is drawn on a guess.
 * @param {any} match  @param {boolean} on
 * @returns {{home: boolean, any: boolean} | null}
 */
function usePublished(match, on) {
  const [pub, setPub] = useState(/** @type {{home: boolean, any: boolean} | null} */ (null));
  useEffect(() => {
    if (!on) { setPub(null); return undefined; }
    let cancelled = false;
    Promise.all([api(`/api/matches/${match.id}/publication`), apiStatus()])
      .then(([r, s]) => {
        if (cancelled) return;
        const side = (/** @type {string} */ k) => (r?.sides ?? []).some((/** @type {any} */ x) => x.side === k && x.published === true);
        // The variable and the platform's in-app switch (db/179) must both be on.
        const pagesOn = (s?.health?.public === "on" || s?.health?.public === "on_without_notifications") && s?.health?.public_switch !== "off";
        setPub({ home: pagesOn && side("home"), any: pagesOn && (side("home") || side("away")) });
      })
      .catch(() => { if (!cancelled) setPub(null); });
    return () => { cancelled = true; };
  }, [match.id, on]);
  return pub;
}
// ── end Slice 2 ──

// ── SCRBRD-130 R2: the rain panel's calculated line (db/75, dls.mjs) ──
/**
 * The server's DLS proposal beside the umpires' figure (GET /api/matches/:id/dls),
 * asked only once rain has touched the log (a stop, or a revision): "SCRBRD
 * calculates 133 (DLS Standard, table v1)" and "umpires 134 · calculated 133"
 * when they differ. Information, never a flag (D1). Nothing without a table:
 * the revision banner already carries the umpires' figures (§4.5).
 * @param {any} match  @param {any[]} innings  @param {unknown} seen
 * @returns {{words: string, difference: string | null} | null}
 */
function useRainLine(match, innings, seen) {
  const rained = innings.some((i) => (i?.interruptions?.length ?? 0) > 0 || i?.revised != null || i?.par != null);
  const [line, setLine] = useState(/** @type {{words: string, difference: string | null} | null} */ (null));
  useEffect(() => {
    if (!signedIn() || !match.live || !rained) { setLine(null); return undefined; }
    let cancelled = false;
    api(`/api/matches/${match.id}/dls`)
      .then((d) => {
        if (cancelled) return;
        setLine(d?.status === "ok" && d.words ? { words: d.words, difference: d.difference ? d.differenceWords : null } : null);
      })
      .catch(() => { if (!cancelled) setLine(null); });
    return () => { cancelled = true; };
  }, [match.id, match.live, rained, seen]);
  return line;
}
// ── end SCRBRD-130 R2 ──

/**
 * The corrections on this match a staff reader's policies show him (GA-I36
 * N1: GET /api/matches/:id/corrections), re-read when the log grows and
 * after a decision. `words` is the fixture's line ("1 correction awaiting
 * approval"), or null with nothing to say — and for a reader no policy
 * admits, that is always (the read answers two empty lists).
 * @param {any} match  @param {boolean} on  @param {unknown} seen  what the log has grown to
 */
function useCorrections(match, on, seen) {
  const [list, setList] = useState(/** @type {any} */ (null));
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) { setList(null); return undefined; }
    let cancelled = false;
    api(`/api/matches/${match.id}/corrections`)
      .then((d) => { if (!cancelled) setList({ mayAsk: d?.mayAsk === true, amendments: d?.amendments ?? [], held: d?.held ?? [] }); })
      .catch(() => { if (!cancelled) setList(null); });
    return () => { cancelled = true; };
  }, [match.id, on, seen, n]);
  return { list, words: pendingWords(list), reload: () => setN((x) => x + 1) };
}

/**
 * The captain's tab (SCRBRD-138 C3 to C5): after the Summary, only for a boy
 * who holds the honour (the `captain` prop, which the pupil app's match screen
 * passes). Anybody else has the six tabs and nothing suggests one is missing.
 */
const CAPTAIN_TAB = { id: "captain", label: "Captain" };

/**
 * The coach's tab (SCRBRD-136 phase A), for a person whose single assignment
 * covers this fixture's side and grants `team.select` or
 * `player.workload.read` (lib/cockpit.js cockpitGate: by capability, never by
 * title). Anybody else has the six tabs, and nothing suggests one is missing.
 * Redesign slice 10 (question 7, Kameel, 19 Nov): it is his FIRST tab, and the
 * page opens on it until the first ball (lib/matchTabs.js homeTab); on a phone
 * his strip is Coach, Summary and Scorecard. SCRBRD-136 put it after the
 * Summary; question 7 moved it.
 */
const COACH_TAB = { id: "coach", label: "Coach" };

/**
 * `focus` is FAMILY MODE (step 4 G13): the player ids this reader is here for
 * — a parent's child, a pupil himself. Their rows are lit on the scorecard
 * with `focusLabel` beside the name ("Your child", "You"), and the Analytics
 * tab offers a per-player wheel for them only, because another child's row is
 * not one this reader may open (§2.1 P4). Everything else is the Match Centre
 * as every signed-in reader has it.
 */
function MatchView({ match, role, onClose, onNavProfile, onNav = null, onOpenDuties = null, onOpenScorer, onKeepCheckBook = null, canScoreIt, matches, onOpenFixture, onTeamResults, focus = null, focusLabel = null, backLabel = "Matches", captain = null, initialTab = null, initialDrawer = false, initialCorrections = false, initialHurt = null, route = null, onChanged = null, details = null }) {
  useTheme();
  const COMPETITIONS = useRows("competitions", role);
  const { rows: PLAYERS } = useLive("players", role);
  const WEATHER = useWeather(role);
  const log = useMatchLog(match, PLAYERS);
  const grownTo = useGrownTo(match, log.events);
  const panelRef = useRef(null);
  const phone = useIsMobile(NARROW_PX);
  // The Coach tab: signed in, the staff screen (not a family's or the captain's), and a grant on this side.
  // A panel whose module is switched off for this person is not drawn (lib/cockpit.js withSwitches).
  const { features } = useFeatures();
  const staff = useMemo(() => (signedIn() && !captain && !focus?.length ? withSwitches(cockpitGate(profile()?.assignments, match), features) : null),
    [match, captain, focus, features]);
  // The tabs this reader has: the six, and his own where he holds one: the captain's after the Summary, the
  // coach's first (slice 10). Neither is under More on a phone (lib/matchTabs.js).
  const tabs = captain ? [TABS[0], CAPTAIN_TAB, ...TABS.slice(1)] : staff ? [COACH_TAB, ...TABS] : TABS;
  // Slice 10 (question 7): the page's default tab, the Coach tab until the first ball, then the Summary. Settled
  // once the log has answered and then kept for as long as the page is open, so a first ball arriving on the poll
  // never moves the page from under him; until it answers, a fixture still to be played is taken as unbowled.
  const bowled = log.innings.some((i) => (i?.ballLog?.length ?? 0) > 0 || (i?.balls ?? 0) > 0);
  // The fixture this page holds is the Match Centre's list row as it was read when Matches opened (MatchCentreView
  // `fresh`). A page opened before play kept "upcoming" after the first ball had made the fixture live (db/165), and
  // with it no live refresh, no Provisional, no Confirm the result, and the pre-play offers (the match-day bug of
  // 16 Dec 2026). The log says play has started (its own poll, useMatchLog), so the fixture is asked for again
  // (onChanged: the list re-read), once for this fixture on this page: a list that still said "upcoming" would
  // otherwise be read again, with everything keyed on it, on every ball (review, #497). No poll of its own.
  const behind = signedIn() && playStartedUnder(match, log.innings, { demo: log.demo });
  const askedAgain = useRef(/** @type {string | null} */ (null));
  useEffect(() => {
    if (!behind || askedAgain.current === match.id) return;
    askedAgain.current = match.id;
    onChanged?.();
    // onChanged is the caller's arrow, new each render: keyed on it, this would ask on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [behind, match.id]);
  const homeKey = `${match.id}:${staff ? "coach" : ""}`;
  const settledHome = useRef(/** @type {{key: string, tab: string} | null} */ (null));
  if (!log.loading && settledHome.current?.key !== homeKey) settledHome.current = { key: homeKey, tab: homeTab(tabs, bowled) };
  const home = settledHome.current?.key === homeKey ? settledHome.current.tab : homeTab(tabs, match.status !== "upcoming");
  // CRI-1.3: where the Match Centre gives the fixture an address (`route`, MatchCentreView), the tab is the
  // address's and choosing one is a new history entry; elsewhere (a family's screen) it is this view's own.
  const [ownTab, setOwnTab] = useState(initialTab === "captain" || (initialTab === "coach" && staff) ? initialTab : null);
  const tab = tabOr(tabs, route ? route.tab : ownTab, home);
  // The default tab is the fixture's bare address; any other, the Summary included, its own segment.
  const setTab = route ? (/** @type {string} */ t) => route.setTab(t, home) : setOwnTab;
  // The staff screen: signed in, not a family's or the captain's view.
  const staffScreen = signedIn() && !captain && !focus?.length;
  const corrections = useCorrections(match, staffScreen && !log.demo, grownTo);
  const [sheet, setSheet] = useState(!!initialCorrections);
  // One array while the fold stands, so the tabs' memos (the worm, the scenario panel) hold between renders.
  const played = useMemo(() => log.innings.filter(Boolean), [log.innings]);
  // The innings the Scorecard, Partnerships and Analytics tabs are on: the
  // one in play, until the reader picks another.
  const [picked, setPicked] = useState(null);
  // CRI-1.5: a dismissal's line opens the Commentary at that ball (`ballAt`), and remembers where the
  // Scorecard was (`cardAt`: the innings, the row open, the page's scroll) for the way back. Leaving the
  // Commentary ends the jump; the Scorecard, drawn again, puts itself back and says so.
  const [ballAt, setBallAt] = useState(/** @type {string | null} */ (null));
  const [cardAt, setCardAt] = useState(/** @type {{innings: number, openId: string, scrollTop: number} | null} */ (null));
  // CRI-2.3: a chart's bar or area opens the Commentary at its balls (`ballsAt`: their event ids, and
  // what they are), and the Analytics tab's scroll is kept for the way back, as the Scorecard's is.
  const [ballsAt, setBallsAt] = useState(/** @type {{ids: string[], what: string, runs: number, from?: string} | null} */ (null));
  const [chartsAt, setChartsAt] = useState(/** @type {{scrollTop: number} | null} */ (null));
  useEffect(() => {
    if (tab !== "commentary") { setBallAt(null); setBallsAt(null); }
    if (tab !== "commentary" && tab !== "analytics") setChartsAt(null);
  }, [tab]);
  const toBall = ({ key, innings: at, openId, from }) => {
    setCardAt({ innings: at, openId, scrollTop: scrollerOf(from).scrollTop });
    setBallAt(key);
    setTab("commentary");
  };
  const toBalls = (balls, from) => {
    setChartsAt({ scrollTop: scrollerOf(from).scrollTop });
    setBallsAt(balls);
    setTab("commentary");
  };
  // EXPERIENCE_PASS Q9 (decided 13 Nov): a scorecard figure opens the Commentary at that player's balls
  // alone — signed in only, never the public page — and back is the Scorecard, the row and the page as
  // they were. A family's or a pupil's screen offers it for its own boy only, as Analytics offers his
  // wheel (STEP4 P4: the screen does not offer another child's row). None for a row with no balls.
  const figureTap = signedIn() && !log.demo ? (/** @type {"bat" | "bowl"} */ kind, /** @type {any} */ row, /** @type {number} */ at) => {
    if (!mayListBalls(focus, row.id)) return null;
    const inn = played[at];
    const ids = ballsOf(inn, kind, row.id, (log.events ?? []).filter((e) => (e.innings ?? 0) === at));
    if (!ids.length) return null;
    return (/** @type {any} */ e, /** @type {string | null} */ openId) => {
      setCardAt({ innings: at, openId, scrollTop: scrollerOf(e?.currentTarget).scrollTop });
      setBallsAt({ ids, what: `${row.name} ${kind === "bat" ? "batting" : "bowling"}`, runs: row.runs ?? 0, from: "scorecard" });
      setTab("commentary");
    };
  } : null;
  // Back: the browser's own step where the Match Centre gave the tab an address (the jump was a new
  // entry), else the tab itself.
  const backToCard = () => { if (route) window.history.back(); else setTab("scorecard"); };
  const backToCharts = () => { if (route) window.history.back(); else setTab("analytics"); };
  // ...of the match's own innings: a super over has its block on the
  // Scorecard and the board on the Summary, and no place in the toggles.
  const inningsSel = picked ?? Math.max(0, matchInningsOf(played).length - 1);

  const sides = sidesOf(match);
  // By competitionOf, not match.competition, which a live fixture never has (lib/matchCentre.js).
  const comp = COMPETITIONS.find((c) => c.id === competitionOf(match));
  const weather = WEATHER[match.id] ?? null;
  // The match's state is the status sentence's (CRI-1.2), under the scores,
  // so the line under it no longer says the innings as well.
  const line = matchLine({ match, competition: comp?.name ?? null, weather });

  // The commentary: the shared generator, over the same log the scorecard
  // folds, with the names the log carries. Health and discipline are not
  // said here (a spectator surface); the pad, the scorer's own, says them.
  const commentary = useMemo(() => {
    if (!log.events) return [];
    const nameOf = nameBook(played, PLAYERS);
    const teamName = teamNamer(match, log.innings, log.result);
    // A super over's lines are worded by lib/superOver.js (SCRBRD-114 phase 3b).
    return superOverCommentary(deriveCommentary(log.events, {
      ctx: log.fold,
      nameOf: (ref) => nameOf(ref),
      teamName,
    }), log.innings, { teamName });
    // `played` is derived from log.events; PLAYERS is the roster read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log.events, PLAYERS, match.id, log.innings, log.result]);
  // GA-I36: the corrections the log carries (voids that undid something, and
  // released balls), the latest one's time for the chip, and the innings each
  // moved. Read off the log on screen: nothing stored, nothing fetched.
  const fixes = useMemo(() => (log.events ? correctionsOf(log.events, log.recovered) : []), [log.events, log.recovered]);

  // The server's words where it has a result (SCRBRD-114 phase 3a: a no
  // result, a draw, a decision beside play); the fold's while it has none.
  const serverRead = useServerResult(match, grownTo);
  const server = serverRead.result;
  // While a super over is being played the engine's "the super over was not
  // completed" is not yet true: the line says it is in progress.
  const liveSO = liveSuperOverLine(played, match.status);
  const venueLine = useVenueLine(match, grownTo);   // SCRBRD-130 R3
  const rainLine = useRainLine(match, played, grownTo);   // SCRBRD-130 R2
  const par = useParReport(match, !!log.demo, grownTo);   // SCRBRD-133 G2
  const result = liveSO ?? (server && server.outcome !== "in_progress" ? server.text : null)
    ?? resultText(match, log.result, { innings: log.innings }) ?? (match.status === "complete" ? match.result : null);
  // The result stands once play has decided it: not mid super over, and not
  // a cup tie nobody has yet settled.
  const settled = !!log.result && !liveSO
    && !(log.result.outcome === "tie" && log.result.decidedBy === null && log.fold?.conditions?.["result.tie_break"] === "super_over");
  const over = settled || match.status === "complete";
  // CRI-1.2: where the match stands, in one sentence — the list's card asks the same function. A
  // demonstration's innings are a reconstruction, so its sentence is the fixture's own, as the card's is.
  // §3.3: a live Summary says it under its board, so the header does not; its boundary keeps it if the panel fails.
  const summarySays = tab === "summary" && !log.loading && !log.error && !summaryIsResult({ match, innings: played, result, settled });
  const status = statusSentence(match, log.demo ? null : { innings: played, result: log.result, conditions: log.fold?.conditions }, { result, now: Date.now() });
  // Stitch batch 1 (Adopt 3 and 11), the parent's and the spectator's reading: the band of labelled figures, and
  // the log entry the figures were replayed up to, "verified" where the server's own fold of the log agrees.
  // The band gives way on a live Summary, whose Board says the same rates under it (SCRBRD-133 §3.3: said once).
  const band = log.demo ? [] : figureBand(match, { innings: played, result: log.result, conditions: log.fold?.conditions }, { result });
  // An answer asked for at an earlier log keeps the last verified stamp until this log's answer arrives (logStamp()).
  const lastStamp = useRef(/** @type {{match: string, stamp: any} | null} */ (null));
  const stamp = log.demo || !log.events ? null : logStamp({ head: log.head, innings: played, server: serverRead.innings,
    at: grownTo, seenAt: serverRead.seen, last: lastStamp.current?.match === match.id ? lastStamp.current.stamp : null });
  if (stamp?.verified) lastStamp.current = { match: match.id, stamp };
  // A family's screen (Q10's `focus`): the strip keeps to its child's own school, his roster row's; unknown, none.
  const focusSchool = focus?.length ? (PLAYERS.find((x) => x.id === focus[0])?.school ?? null) : undefined;
  // One quiet `correction` line each, team-level, never a moment card.
  const told = useMemo(() => withCorrectionLines(commentary, log.events ?? [], fixes, over), [commentary, log.events, fixes, over]);
  const corrected = useMemo(() => inningsWords(log.events ?? [], fixes, log.innings), [log.events, fixes, log.innings]);
  // The staff screen names the ball and who signed (by role); a family's or
  // the captain's says what the public page says: when, never who or why.
  const correctionLines = () => {
    if (!staffScreen) return [correctionText(over)];
    const nameOf = nameBook(played, PLAYERS);
    const teamName = teamNamer(match, log.innings, log.result);
    return [...fixes].reverse().slice(0, 5).map((c) => {
      const when = clockWords(c.at);
      if (c.kind === "recovered") return `${when} · a held ball was released and written at the end of the log`;
      const b = ballLine({ events: log.events ?? [], fold: log.fold, target: c.target, nameOf: (ref) => nameOf(ref), teamName });
      const now = log.events?.some((e) => e.kind === "void" && e.target === c.target && e.replacement) ? commentary.find((x) => x.key === `e:${c.target}`) : null;
      if (now) return `${when} · asked by the scorer and approved · put right: ${b ? b.words : "a ball"} Now: ${now.text}`;
      return `${when} · asked by the scorer and approved · removed: ${b ? b.words : "a ball"}`;
    });
  };

  // The result, in one clear moment (SCRBRD-100 item 3): a synthetic line,
  // added only once the fold has actually decided the match, so it arrives
  // through the SAME "only while the page is open" gate every other moment
  // does — a reload never replays it. Its key is stable per match, so it can
  // only ever fire once.
  const momentsFeed = useMemo(() => {
    if (!settled || !told.length) return told;
    return [...told, { innings: Math.max(0, played.length - 1), over: 0, ball: 0, kind: "result", text: result, key: `result:${match.id}` }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [told, settled, result, match.id]);

  // The spectator's moments: only what arrives while the page is open, so a
  // reload replays nothing. And the board's run count, ticking up to a new
  // total rather than jumping to it.
  // Q10 (the lead's call, 14 Nov): on a family's or a pupil's screen a card about another boy drops the line naming him.
  const { moment, overSummary } = useMoments(momentsFeed, !log.loading && !!log.events, played, (inn) => teamOf(match, inn).full,
    focus?.length ? focus : null);
  const bi = boardInnings(played, log.result);
  const boardInn = played[bi.index] ?? null;
  const shownRuns = useTicker(boardInn?.runs, `${match.id}:${bi.index}`);
  const [big, setBig] = useState(false);
  useBackCloses(big, () => setBig(false));
  // The tabs under More: Back closes them.
  const [shutMore, setShutMore] = useState(/** @type {false | (() => void)} */ (false));
  const onMore = useCallback((/** @type {false | (() => void)} */ shut) => setShutMore(() => shut), []);
  useBackCloses(!!shutMore, () => { if (shutMore) shutMore(); }, { harmless: true });
  const headerSays = useBackSays();
  // The big screen (PUBLIC_BY_TERMS §2.5; Kameel, 12 Nov 2026, (a)): offered
  // only to a reader the server answers, the host's staff who are not pupils,
  // on the staff screen; the answer says which sides it shows by position.
  // Asked once to offer it, and on every ball while it is open.
  const groundSides = useGroundSides(match.id, log.events, staffScreen && !log.demo && played.length > 0);
  // Q18 and Q19: Share, and the public ground display for a fixture its home school has published.
  const published = usePublished(match, signedIn() && !log.demo);
  const shareUrl = published?.any ? `${window.location.origin}/live/${match.id}` : route ? window.location.origin + window.location.pathname : null;
  // What leaves the page is the public page's sentence: an organiser's reason is free text, the signed-in
  // reader's alone (the public read words the result with reasons: false), so it is never shared.
  const why = server?.decision?.reason ? `: ${String(server.decision.reason).trim()}` : null;
  const shareText = why && status.text.endsWith(why) ? status.text.slice(0, -why.length) : status.text;

  // A rain delay or interruption (SCRBRD-100 item 1): the one signal the log
  // actually carries, off the innings the board is showing.
  const notice = revisionNotice(boardInn);
  // Rain, where the record says rain: the drawing sits beside those words, under the score (lib/rainStory.js).
  const rain = log.demo ? null : rainStory(boardInn, server?.outcome ?? log.result?.outcome);
  const isLive = match.status === "live";
  // Its day gone by with no result (lib/matchDay.js): "Not finished" or "No score was kept", never "Live".
  const past = pastOf(match);
  // Slice 4 (DESIGN_DIRECTION Q2): a live fixture whose log has decided it is the coach's to confirm, and until
  // then it reads "Provisional" to everyone, here as on every card. A super over in play is not decided.
  // The coach's answer, held here and not in the panel: a confirm re-reads the fixture, which comes back complete,
  // and the panel (drawn while provisional) would go with its answer before anyone read it (CI, 20 Nov).
  const [confirmedSaid, setConfirmedSaid] = useState(/** @type {string | null} */ (null));
  // One status (question 2): once his confirm has answered OK, the header says what the panel says, the result, at
  // once, not "Provisional" until the fixture's re-read arrives.
  const provisional = isLive && !log.demo && !!log.result && !liveSO && !confirmedSaid;
  // OFFICIAL_RESULT (db/114): provisional, under review (staff) or official —
  // the server's state for a finished fixture, read again as the log moves.
  // Read once the match is finished: by its status, or, in this session, by his confirm's answer.
  const official = useOfficial(match, !!match.live && !log.demo && ((!isLive && match.status !== "upcoming") || !!confirmedSaid), grownTo);
  const [officialStep, setOfficialStep] = useState(/** @type {string | null} */ (null));
  // RECOGNITION R6 (db/142): Player of the Match, for the people who decide
  // it (the server answers nobody else). A finished fixture, the staff screen.
  const potm = usePotm(match, !!match.live && !log.demo && match.status === "complete" && staffScreen, grownTo);

  // What the Scorecard's rows open to, which only a signed-in reader has
  // (scorecard.jsx takes these rather than importing them, so the public page
  // can share the tab): the row opens, with the batter's wagon wheel, and his
  // profile where the reader's role reads profiles at all.
  const [prof, setProf] = useState(null);
  const profileOf = (id) => {
    if (!can(role, "players", "r").allowed) return null;
    const p = PLAYERS.find((x) => x.id === id);
    return p ? () => setProf(filterRecord(role, "players", p)) : null;
  };
  // CRI-3.2 ("parent own child; coach squad; public nothing"): a row offers
  // his passport only where the passport read would answer this reader
  // (lib/passportLink.js, no wider than passport()'s own arms): his family,
  // himself, his own side's staff and his school's office. His school and
  // side are his roster row's, never the fixture's. Signed out, in the
  // demonstration and on the public page (which passes none), no row does.
  const [pass, setPass] = useState(/** @type {{id: string, name: string, from: HTMLElement | null} | null} */ (null));
  // The boys on this scorecard who get a link, decided once per change of the
  // card's boys or the roster, not per row on every render (a live tick redraws).
  const cardIds = [...new Set(played.flatMap((inn) => [...(inn.batsmen ?? []), ...(inn.bowlers ?? [])].map((r) => r.id)))].join(",");
  const linkable = useMemo(() => {
    if (!signedIn() || log.demo || !cardIds) return new Set();
    const roster = new Map(PLAYERS.map((x) => [x.id, x]));
    const asg = profile()?.assignments;
    return new Set(cardIds.split(",").filter((id) => {
      const p = roster.get(id);
      return opensPassportOf({ id, school: p?.school ?? null, team: p?.team ?? null }, asg);
    }));
  }, [cardIds, PLAYERS, log.demo]);
  const passportOf = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ label = null) => {
    if (!id || !linkable.has(id)) return null;
    return <PassportLink name={name} label={label} onOpen={(e) => setPass({ id, name, from: e?.currentTarget ?? null })}/>;
  };

  // "Open scorer" (question 7): the existing per-fixture check, and on the coach's page only where he is the one
  // scoring it, by this phone's saved log or an appointment to this fixture (lib/enterScoring.js scoresItHere).
  const scoringLive = !!canScoreIt && (isLive || match.status === "upcoming") && !provisional && !!onOpenScorer;
  const logHere = useLogOnThisPhone(staff && scoringLive ? match.id : null);
  const dutyHere = useDutyScorerHere(staff && scoringLive ? match.id : null, profile()?.user?.id ?? null);
  const opensScorer = scoringLive && (!staff || scoresItHere(profile()?.assignments, match, { onThisPhone: logHere, appointedByDuty: dutyHere }));
  // SECOND_SCORER (db/183): "Keep the check book" — the away side's scorer
  // (or the home side's standby) on the day; the server says who may
  // (check_book_may: his own school's scorer appointment and the shared
  // fixture, with the switch on). Asked once, never for a demonstration.
  const [checkMay, setCheckMay] = useState(/** @type {any} */ (null));
  const [checkError, setCheckError] = useState(/** @type {string|null} */ (null));
  const checkAsk = signedIn() && checkBookAsked(match, { provisional, demo: log.demo }) && !!onKeepCheckBook;
  useEffect(() => {
    if (!checkAsk) return undefined;
    let gone = false;
    checkBookState(match.id).then((r) => { if (!gone) setCheckMay(r); }, () => {});
    return () => { gone = true; };
  }, [checkAsk, match.id, match.status]);
  // Only while it is asked: an answer read before play is not an offer once the result is to confirm.
  const keepsCheck = offersCheckBook(checkAsk, checkMay);
  // SCORER_MISSING D1 (db/195): the away side's scorer may take the pen when no home-side pen was held at the
  // scheduled start, and keeps it for the match. The server says when (match_scorers: may_take_pen, away_pen_mine).
  const scorersRead = useScorers(match.id, checkAsk && !opensScorer && checkMay?.may === "away");
  const takesPen = !opensScorer && !!onOpenScorer && (scorersRead?.mayTakePen === true || scorersRead?.awayPenMine === true);
  // The one door into the pad (CRI-1.4): the caller's own assignment, or the server's word that the away pen is his.
  const opensPen = opensScorer || takesPen;
  const keepCheck = async () => {
    setCheckError(null);
    try {
      const r = await openCheckBook(match.id);
      if (r?.ok) onKeepCheckBook(match);
      else setCheckError(r?.reason === "check_book_kept" ? "The other side's scorer is keeping the check book." : r?.reason === "one_book_each" ? "You hold the pen: one book each." : "The check book could not be opened.");
    } catch { setCheckError("The check book could not be opened."); }
  };
  const bigOffered = !log.demo && played.length > 0 && groundSides?.rows.length > 0;
  // The coach's line (§2.2, line 4): which way round his side is, while an innings is in play.
  const atCrease = played.length ? played[played.length - 1] : null;
  const batEnd = staff && isLive && !provisional && atCrease && !atCrease.complete ? sideOfTeam(match, atCrease) : null;
  const ourLine = batEnd ? (batEnd === staff.end ? "We're batting" : "We're bowling") : null;

  // One batter's wheel on the Scorecard, or the line where it is his own (db/262).
  const Wheel = useMemo(() => {
    const his = log.shots ? new Set(log.shots.boys) : null;
    return his ? (/** @type {any} */ p) => (his.has(p.playerId) ? <ShotWheel {...p}/> : <HeldLine/>) : ShotWheel;
  }, [log.shots]);

  const ctx = { match, role, innings: played, result, commentary: told, events: log.events, demo: log.demo, overs: log.overs,
    inningsSel, setInningsSel: setPicked, phone, players: PLAYERS, weather, competition: comp, onNavProfile, setTab,
    moment, overSummary, shownRuns, opens: signedIn() && !log.demo, profileOf, passportOf, Wheel, shots: log.shots,
    // EXPERIENCE_PASS §3.3: the Summary says where the match stands under its board; the header, on every other tab.
    status,
    focus: focus?.length ? new Set(focus) : null, focusLabel, venueLine, rainLine, par, fold: log.fold, settled,
    captain, terms: captain || staff ? termsOf(log.fold) : null,
    staff, eventCount: log.events?.length ?? 0, initialDrawer, initialHurt,
    // The coach's evidence trail (GA-I27 §4.1): the log's head seq and when it was read, its "Updated · refresh", and where a card's link goes.
    head: log.events ? log.head : null, okAt: log.okAt, log: log.demo ? null : { stale: log.stale, refreshing: log.refreshing, failed: log.failed, okAt: log.okAt, refresh: log.refresh },
    onNav, onOpenDuties,
    // The list rework (16 Dec 2026): the fixture's inspector and its tools, drawn by the Match Centre under the tab's facts.
    details,
    // CRI-1.5: the Scorecard's dismissals open the Commentary at their ball, and the way back.
    toBall: signedIn() && !log.demo ? toBall : null, restore: cardAt, onRestored: () => setCardAt(null),
    ballKey: ballAt, onBack: ballAt || ballsAt?.from === "scorecard" ? backToCard : ballsAt ? backToCharts : null,
    backLabel: ballsAt && ballsAt.from !== "scorecard" ? "Back to the charts" : "Back to the scorecard", figureTap,
    // CRI-2.3: a chart's bar or area opens the Commentary at its balls.
    toBalls: signedIn() && !log.demo ? toBalls : null, balls: ballsAt, chartsAt, onChartsRestored: () => setChartsAt(null) };

  return (
    <div className="os-page" data-testid="match-view" data-match={match.id} style={{ minWidth: 0 }}>
      {/* Slice 10 (DESIGN_DIRECTION §2.1, Flow A): one row under the header. Back, named for where he came from; then
          "Open scorer" for whoever is scoring; then the page's tools, Big screen, Share and the ground display, in
          the row where there is room and, on a phone, in one overflow. */}
      <div data-testid="mc-top-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: T.space.sm, flexWrap: "wrap", marginBottom: T.space.md }}>
        <button type="button" onClick={onClose} data-testid="mc-back" className="pressBtn os-state"
          style={{ minHeight: "44px", padding: `0 ${T.space.md}`, display: "inline-flex", alignItems: "center", gap: T.space.xs,
            background: "transparent", border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill, cursor: "pointer",
            color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 500 }}>
          {/* The arrow is Back's alone: it is on this one only where it does what the header's does. Further into the match
              the header goes back a tab, and this is the way out to the page it names. */}
          {(!headerSays || headerSays === backWord(backLabel)) && <Icon name="chevron-left"/>} {backLabel}
        </button>
        <span style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", alignItems: "center", marginLeft: "auto" }}>
        {/* CRI-1.4: the one way from reading this match into scoring it — an explicit tap, offered only where the
            caller found an assignment granting the scoring routes' capability over this fixture (lib/enterScoring.js).
            Nothing else on this page opens the pad, claims the match or calls a scoring route. On the coach's page
            (question 7) it is narrower still: "Open scorer", only where he is the one scoring (scoresItHere), and
            quiet, since his page's lead is the Coach tab. */}
        {opensPen && (
          <PadGate match={match} testid="mc-enter-scoring">
          <button type="button" onClick={() => onOpenScorer(match)} className="pressBtn os-state" data-testid="mc-enter-scoring"
            style={staff
              ? { minHeight: "44px", padding: `0 ${T.space.lg}`, display: "inline-flex", alignItems: "center", gap: T.space.xs,
                background: "transparent", color: T.content.primary, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill,
                cursor: "pointer", fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 }
              : { minHeight: "44px", padding: `0 ${T.space.lg}`, display: "inline-flex", alignItems: "center", gap: T.space.xs,
                background: T.light.action, color: T.light.actionInk,
                border: `1px solid ${T.light.actionEdge}`, borderRadius: T.radius.pill, cursor: "pointer", fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 }}>
            <Icon name="pencil"/> {opensScorer ? (staff ? "Open scorer" : "Enter scoring") : scorersRead?.awayPenMine ? "Open the pen" : "Take the pen"}
          </button>
          </PadGate>
        )}
        {takesPen && !scorersRead?.awayPenMine && (
          <span data-testid="mc-take-pen-why" style={{ fontFamily: T.type.body, fontSize: "13px", color: T.content.secondary }}>
            No home scorer holds the pen: you may score the match for both sides.
          </span>
        )}
        {keepsCheck && !scorersRead?.awayPenMine && (
          <PadGate match={match} testid="mc-keep-check-book">
          <button type="button" onClick={keepCheck} className="pressBtn os-state" data-testid="mc-keep-check-book"
            style={{ minHeight: "44px", padding: `0 ${T.space.lg}`, display: "inline-flex", alignItems: "center", gap: T.space.xs,
              background: "transparent", color: T.content.primary, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill,
              cursor: "pointer", fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 }}>
            <Icon name="scorebook"/> {checkMay?.mine ? "Open the check book" : "Keep the check book"}
          </button>
          </PadGate>
        )}
        {checkError && <span role="alert" data-testid="mc-check-book-error" style={{ fontFamily: T.type.body, fontSize: "14px", color: T.content.primary }}>{checkError}</span>}
        <PageTools phone={phone} big={bigOffered ? () => setBig(true) : null}
          links={!log.demo && (shareUrl || published?.home)
            // Q18: the public page's link where the fixture is published (its preview names the sides and the score,
            // nobody else), else this page's own; a screen with no address of its own and nothing public shares
            // nothing. Q19: the ground display only where the server serves it. Never on a demonstration fixture.
            ? { share: shareUrl ? { url: shareUrl, title: `${sides.home.full} v ${sides.away.full}`, text: shareText } : null,
                display: published?.home ? `/display/${match.id}` : null } : null}/>
        </span>
      </div>
      {big && <BigScreen key={match.id} match={match} events={log.events} head={log.head ?? null} fold={log.fold} result={result} settled={settled}
        par={par} sectors={sectorsOver(log.shots)} onClose={() => setBig(false)}/>}

      {/* Stitch batch 1 (Adopt 1): the other games on now, above the header. The parent's and the spectator's
          reading only; the coach's day sheet has its own. */}
      {!staff && !log.demo && <GamesNow matches={matches} match={match} onOpen={onOpenFixture ?? null} school={focusSchool}/>}

      <header style={{ display: "grid", gap: T.space.sm }}>
        <div style={{ display: "flex", alignItems: "center", gap: T.space.sm, flexWrap: "wrap" }}>
          {/* The log decides the match before anyone finalises it (match.status
              moves only through scoring.finalise), so a result the fold has
              reached is the header's word: it never says Live over a result. */}
          <span data-testid="mc-status" style={{ ...T.role.label, color: isLive && !past && !(log.result && !liveSO) ? T.brand.accentText : T.content.secondary,
            display: "inline-flex", alignItems: "center", gap: T.space.xs }}>
            {isLive && !past && !(log.result && !liveSO) && <span className="live-dot" aria-hidden="true"/>}
            {provisional ? "Provisional" : (log.result && !liveSO) || (server && server.outcome !== "in_progress" && !liveSO) || match.status === "complete" || confirmedSaid ? "Result" : past ? PAST_WORDS[past].state : isLive ? "Live" : "Fixture"}
          </span>
          {log.demo && <StateLabel kind="demo" compact/>}
        </div>
        <h1 data-testid="mc-title" style={{ ...T.role.title.md, fontSize: phone ? "18px" : "22px", color: T.content.primary, margin: 0 }}>
          {sides.home.full} <span style={{ color: T.content.tertiary, fontWeight: 400 }}>v</span> {sides.away.full}
        </h1>
        {/* GA-I36 §5 (Kameel, 14 Nov: "one mark, beside the innings line that moved"). */}
        {played.length > 0 && <HeaderScores match={match} played={played} movedInnings={corrected}
          mark={!log.demo && correctedAt(fixes) != null ? <CorrectedChip at={correctedAt(fixes)} lines={correctionLines}/> : null}/>}
        {/* CRI-1.2: where the match stands, in the sentence its card in the list says too — here on every
            tab but a live Summary, which says it under its board (EXPERIENCE_PASS §3.3), so it is said once. */}
        {!summarySays && <StatusLine st={status} except={["upcoming"]}/>}
        {!log.demo && <GroundWordLine match={match}/>}
        {!staff && !summarySays && <FigureBand items={band}/>}
        {!staff && <LogStamp stamp={stamp}/>}
        {ourLine && <p data-testid="mc-our-line" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}>{ourLine}</p>}
        {/* After his confirm the match is finished, here at once and before the fixture's re-read: the official
            result's line says who it waits on (Kameel, 25 Nov), never "Provisional" beside "Confirmed". */}
        {!log.demo && <OfficialLine official={official} names={{ home: sides.home.full, away: sides.away.full }}
          fixture={{ finished: match.status === "complete" || !!confirmedSaid, competition: competitionOf(match) != null }}/>}
        {line && <p data-testid="mc-match-line" style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>{line}</p>}
        {!log.demo && <StaleLine stale={log.stale} refreshing={log.refreshing} failed={log.failed} okAt={log.okAt} onRefresh={log.refresh}/>}
        {corrections.words && (
          <button type="button" data-testid="mc-corrections-open" onClick={() => { corrections.reload(); setSheet(true); }} className="pressBtn os-state"
            style={{ minHeight: "44px", padding: `0 ${T.space.md}`, justifySelf: "start", display: "inline-flex", alignItems: "center", gap: T.space.xs,
              background: "transparent", border: `1px solid ${T.semantic.warning}`, borderRadius: T.radius.pill, cursor: "pointer",
              color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 }}>
            {corrections.words} <span aria-hidden="true">›</span>
          </button>
        )}
      </header>
      {sheet && staffScreen && !log.demo && log.events && (
        <CorrectionsSheet match={match} events={log.events} fold={log.fold} commentary={commentary} list={corrections.list}
          official={official.data?.state === "official" || official.data?.state === "under_review"}
          onClose={() => setSheet(false)} onDecided={() => { corrections.reload(); log.refresh(); official.reload(); }}/>
      )}

      {!log.loading && !log.error && (
        <div style={{ display: "grid", gap: T.space.md, margin: `${T.space.md} 0` }}>
          {/* Before the toss (item 1): the pre-toss facts, in place of a dead end. Not on the coach's page (slice 10):
              the line above says the ground, the start and the weather, and his Coach tab says the rest of the day. */}
          {match.status === "upcoming" && played.length === 0 && !staff && <PreTossCard match={match} weather={weather}/>}
          {/* A rain delay or interruption (item 1): a clear status, not a frozen board. */}
          {(rain === "ended" || notice) && <RevisionBanner notice={rain === "ended" ? { label: "Rain", text: "Rain ended the match." } : notice}
            art={rain ? <RainArt/> : null}/>}
          {/* The full-time screen links onward (item 4) and the confirm-or-correct prompt (item 5) —
              both true of the fixture once it is decided, not of any one tab of it. Never on a
              demonstration fixture: its "log" is a reconstruction with no real amendment to file. */}
          {/* Slice 4: the coach confirms the result (db/130's finish), offered where he may; the server decides. */}
          {((provisional && settled && signedIn() && couldConfirmResult(match.schoolId, match.homeTeam)) || confirmedSaid) && (
            <ConfirmResultPanel match={match} result={result} done={confirmedSaid}
              onConfirmed={(text) => { setConfirmedSaid(text); log.refresh(); onChanged?.(); }}/>
          )}
          {match.status === "complete" && !log.demo && (
            <>
              {/* SECOND_SCORER §3.5 (db/183, "The umpire settles"): while the books' balls are held the result
                  answers ball_held and nobody is offered Confirm; the umpire settles them here, and Confirm follows. */}
              <ErrorBoundary name="scorers' books">
                <SettleBooks match={match} held={official.data?.blockedBy === "ball_held"} onSettled={official.reload}/>
              </ErrorBoundary>
              <OfficialPanel official={official} step={officialStep} setStep={setOfficialStep} result={result}/>
              <PotmPanel potm={potm}/>
              <ConfirmScorecardPrompt match={match} role={role} commentary={commentary} innings={played} mayAsk={corrections.list?.mayAsk} onFiled={corrections.reload}
                official={official.data} onConfirm={() => setOfficialStep("confirm")}/>
              {/* Last: what this match still asks of him comes before the next one (2 Jan 2027). */}
              <OnwardLinks match={match} sides={sides} matches={matches} onOpenFixture={onOpenFixture} onTeamResults={onTeamResults}/>
            </>
          )}
        </div>
      )}

      <TabStrip tabs={tabs} tab={tab} setTab={setTab} narrow={phone} label="Match Centre" onMore={onMore}/>

      <div role="tabpanel" id={`mc-panel-${tab}`} aria-labelledby={panelLabel(tabs, tab, phone)} data-testid={`mc-panel-${tab}`} tabIndex={0} ref={panelRef}
        style={{ outline: "none" }}>
        {/* Match details is the fixture's, not its log's: drawn while the log loads or when it failed, so the
            fixture's tools (its duties, publishing, rescheduling) are never behind a read they do not need. */}
        {log.loading && tab !== "details" ? <Quiet>Reading the match…</Quiet>
          : log.error && tab !== "details" ? <ReadState read={readState({ error: log.error, status: log.status }, { what: "this match" })} onRetry={() => { log.refresh(); panelRef.current?.focus(); }} testId="mc-load-error"/>
          // One boundary per tab's panel, keyed on the tab: a panel that
          // throws is a card in its own place, and the header, the tab bar
          // and the other five tabs stay.
          : <ErrorBoundary key={tab} name={tab === "details" ? "match details" : tab} before={summarySays ? <StatusLine st={status} except={["upcoming"]}/> : null}>
            {tab === "summary" ? <SummaryTab {...ctx}/>
              : tab === "captain" && captain ? <CaptainTab {...ctx}/>
              : tab === "coach" && staff ? <CoachTab {...ctx}/>
              : tab === "scorecard" ? <ScorecardTab {...ctx} Fall={FallStrip}/>
              : tab === "commentary" ? <CommentaryTab {...ctx}/>
              : tab === "partnerships" ? <StandsTab {...ctx}/>
              : tab === "analytics" ? <AnalyticsTab {...ctx}/>
              : <DetailsTab {...ctx}/>}
          </ErrorBoundary>}
      </div>
      {prof && <PlayerProfileModal player={prof} role={role} onClose={() => setProf(null)}
        onFullProfile={onNavProfile ? (id) => { setProf(null); onNavProfile(id); } : null}/>}
      {pass && (
        <Suspense fallback={null}>
          <PassportSheet key={pass.id} player={pass} role={role} onClose={() => setPass(null)}/>
        </Suspense>
      )}
    </div>
  );
}

export { MatchView };
