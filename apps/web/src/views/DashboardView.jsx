import { backWords } from "../lib/injury.js";
import { kindOf } from "../lib/matchDay.js";
import { Suspense, useEffect, useMemo, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { deriveMatch, fromRow } from "@scrbrd/scoring";
import { D, T } from "../design/tokens.js";
import { addDays, dateStr, humanDate, today } from "../lib/format.js";
import { api, signedIn } from "../lib/api.js";
import { useDutyCoverage, useLive, useWeatherState } from "../lib/live.js";
import { onBeat } from "../lib/beat.js";
import { useNotifications } from "../lib/notifications.js";
import { combineReads, isModuleOff, readState } from "../lib/readState.js";
import { isOff, useFeatures, useNav } from "../lib/features.js";
import { holdsAsHeld, onlyUmpires } from "../lib/held.js";
import { shownAs, shownAssignments, shownRoles } from "../lib/showAs.js";
import { doorsOf, onlyOrganises, organises } from "../lib/firstDoors.js";
import { EmptyState, ReadState } from "../ui/primitives.jsx";
import { Bento, BentoCard } from "../ui/surfaces.jsx";
import { Board } from "../ui/board.jsx";
import { Icon, isIcon } from "../ui/icons.jsx";
import { StateLabel } from "../ui/stateLabel.jsx";
import { boardFromInnings } from "../scorer/boardData.js";
import { seedCompletedMatch } from "../scorer/seed.js";
import { aboutWhom, boardInsights } from "../scorer/signals.js";
import { parseBalls, parseScore, teamSquad } from "./shared.jsx";
import { MatchDayCard } from "./cockpit/MatchDayCard.jsx";
import { RecentMatches } from "./cockpit/RecentMatches.jsx";
import { weatherWords } from "../lib/cockpit.js";
import { observedStamp } from "../lib/weatherStamp.js";
import { saClock } from "../lib/saTime.js";
import { MatchCard, UpdatedAgo } from "../ui/matchCard.jsx";
import { inningsSides } from "../lib/matchCentre.js";
import { decidedOn, openWords, paceWords, resultSaidOf } from "../lib/matchCard.js";
import { liveRefreshMs } from "./matchcentre/live.js";
import { cockpitGate, isMatchDay } from "../lib/cockpit.js";
import { READY_SLOTS, chipOrder, slotWords } from "../lib/readyChips.js";
import { requestCoach, requestDuties, requestResult } from "../lib/cockpitNav.js";
import { fixFor, requestFix } from "../lib/fixNote.js";
import { couldConfirmResult, profile } from "../lib/session.js";
import { scoresItHere } from "../lib/enterScoring.js";
import { useDutyScorerHere, useLogOnThisPhone } from "../lib/scoringHere.js";
import { LastMatch } from "./cockpit/RecentMatches.jsx";
import { NeedsYou } from "./needsyou.jsx";
import { GroundDecide } from "./grounds/worddecide.jsx";
import { DsoCard } from "./family/dso.jsx";
import { useMedia } from "../ui/useMedia.js";
import { useFollowed } from "../lib/follow.js";
import { useMatchCards } from "../lib/matchCards.js";
import { standingOf } from "../lib/superOver.js";
import { FollowedSchools } from "../follow/Followed.jsx";

// What an umpire is down for (db/222): fetched for somebody appointed to a fixture, and nobody else.
// The one door of a person whose work is not a side's: the league, the news, the boards, the selection.
const FirstDoors = lazyAgain(() => import("./firstdoors.jsx").then((m) => ({ default: m.FirstDoors })));
// What SCRBRD asks the reader for by itself (db/238), after the first screen: a chunk of its own.
const AsksMine = lazyAgain(() => import("./asksMine.jsx").then((m) => ({ default: m.AsksMine })));
// db/266: somebody at a school already who tapped a side's link as a parent. Drawn only while this tab keeps the link.
const ParentHome = lazyAgain(() => import("../auth/ParentHome.jsx").then((m) => ({ default: m.ParentHome })));
// The News (docs/design/NEWSFEED.md slice 2), after the first screen: what reads it, and the block it is drawn as.
const DayNewsRead = lazyAgain(() => import("./feed.jsx").then((m) => ({ default: m.DayNewsRead })));
const NewsBlock = lazyAgain(() => import("./feed.jsx").then((m) => ({ default: m.NewsBlock })));
const NEWS_READING = Object.freeze({ said: { state: /** @type {const} */ ("loading"), items: [], failed: null, quiet: null }, onOpen: () => {}, onAll: null, home: null });
/** A match this close makes it a working day, and the News stands under the work (§5.1). */
const SOON_MS = 48 * 3600e3;
const DownFor = lazyAgain(() => import("./downFor.jsx").then((m) => ({ default: m.DownFor })));

// ══════════════════════════════════════════════════════
//  THE DAY SHEET (DESIGN_DIRECTION §5) — replaces the KPI dashboard.
//
// Six equal tiles used to open this screen: "Active players 8 — Demo data",
// "Win rate —", each with its own accent, telling a coach nothing about what
// to do next. The day sheet is the day in the order it happens instead:
//
//   1. Now         a live fixture, on the board, full width.
//   2. Today/next  the next fixture — human date, ground, bus, weather,
//                  who is ready.
//   3. Who is out  injuries, from the availability tier only.
//   4. This week   training and fixtures, as a list.
//   5. Notices     last, unread only.
//
// EVERY READ HERE IS ONE THE APP ALREADY HAD. There is no new capability and
// no new API route: a section a role's capabilities do not reach is not
// drawn, exactly as the KPI tiles used to gate themselves with holds(). "Win
// rate" and the per-player career figures had no home in this shape and are
// gone — a batter's own passport is step 4's job (parent and pupil screens),
// not this one's.
// ══════════════════════════════════════════════════════

/**
 * Whose Today is the spectator's (slice 15): a LAYOUT choice, as personaOf() is for the bars, never an access check
 * (every read behind it refuses by capability). A set, not a role literal, so the §21.1 role-string ceiling stays put.
 * @param {string} role
 */
const FAN_ROLES = new Set(["spectator"]);
const isFan = (role) => FAN_ROLES.has(role);

/** HH:MM of an instant on the SA clock, as asMatch()'s own `time` field is (lib/saTime.js). */
const hm = (ts) => saClock(ts);

/**
 * The demo's live innings, reconstructed from its scorecard line exactly as
 * Match Centre's demo scorecard reconstructs it (views/shared.jsx,
 * scorer/seed.js: deterministic per match), so the two demo screens agree
 * ball for ball. Signed in, the fold is the source and this is never used.
 */
function demoInnings(match, players) {
  const home = match?.scorecard?.home;
  if (!home) return null;
  const { runs, wkts } = parseScore(home.score);
  const seeded = seedCompletedMatch({
    matchId: match.id, team1: match.homeTeam, team2: match.awayTeam,
    squad1: teamSquad(match.homeTeam, players), squad2: teamSquad(match.awayTeam, players),
    inns: [{ runs, wickets: wkts, balls: parseBalls(home.overs) }], liveLast: true,
  });
  return seeded.innings[0] ?? null;
}

// The four readiness chips and their order live in lib/readyChips.js (the Matches inspector draws them too).
export { READY_SLOTS, chipOrder };

/** Did this tab open a side's link? (App.jsx keeps it at boot.) */
const cameByLink = () => { try { return !!sessionStorage.getItem("scrbrd:invite"); } catch { return false; } };

/**
 * "This week": what was played since Monday, said by its result, and what is to come in the next seven days, said
 * by its start (§3.10). In date order. Pure.
 * @param {any[]} matches @param {Date} day  today
 */
export function weekOf(matches, day) {
  const monday = dateStr(addDays(day, -((day.getDay() + 6) % 7)));
  const todayStr = dateStr(day), end = dateStr(addDays(day, 6));
  const now = day.getTime();
  const played = (m) => m.status === "postponed" || kindOf(m, now) === "completed";
  return (matches ?? []).filter((m) => m.date && ((played(m) && m.date >= monday && m.date <= todayStr)
      || (m.status === "upcoming" && m.date >= todayStr && m.date <= end)))
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || (a.time ?? "").localeCompare(b.time ?? ""));
}

/**
 * The live match's own score, folded from the ball log — the same
 * `GET /matches/:id/events` read and `deriveMatch()` fold the Match Centre (views/matchcentre/) and
 * the Post-Match Report already run (packages/scoring). A stored total is
 * never the source: asMatch() sets `scorecard: null` for every real fixture on
 * purpose, because a live score is derived, not a column.
 */
const NO_SCORE = { loading: false, error: null, inn: null, target: null, innings: [], result: null, conditions: null, at: null };
function useLiveScore(matchId, pollMs = 0) {
  const [state, setState] = useState(NO_SCORE);
  useEffect(() => {
    if (!matchId || !signedIn()) { setState(NO_SCORE); return; }
    let cancelled = false;
    // One read. `quiet` is a re-read on the clock: it keeps what is drawn, and a miss leaves the last good answer.
    const load = async (quiet) => {
      if (!quiet) setState((s) => ({ ...s, loading: true }));
      try {
        const { events: rows, fold } = await api(`/api/matches/${matchId}/events`);
        if (cancelled) return;
        const evs = (rows || []).map(fromRow);
        // Folded as the server folds it: the fixture's start and format (SCRBRD-113).
        const { innings, result } = deriveMatch(evs, fold ?? {});
        const curIn = innings.length - 1;
        const inn = curIn >= 0 ? innings[curIn] : null;
        const target = curIn === 1 ? (inn?.target ?? ((innings[0]?.runs || 0) + 1)) : null;
        // Every innings of the same fold: the match card's two scores (slice 1). Nothing more is read.
        // And its result, so a match the pad has decided reads "Provisional" until the coach confirms it (slice 4).
        setState({ loading: false, error: null, inn, target, innings, result: result ?? null, conditions: fold?.conditions ?? null, at: Date.now() });
      } catch (e) {
        if (!cancelled && !quiet) setState({ ...NO_SCORE, error: e.code || "unreachable" });
      }
    };
    load(false);
    // Redesign slice 15 (Q14, 19 Nov): the spectator's lead asks again every 15 seconds while the page is in view,
    // the same read, and says so ("Updates every 15 seconds"); it never says it of a page that does not.
    const timer = pollMs > 0 ? setInterval(() => { if (typeof document === "undefined" || !document.hidden) load(true); }, pollMs) : null;
    // Everybody else's Today keeps up on the page's own beat (lib/beat.js): left open, it said the innings break until
    // the match was over (the practice match day, 2 Jan 2027).
    const stop = pollMs > 0 ? null : onBeat(() => load(true));
    return () => { cancelled = true; if (timer) clearInterval(timer); stop?.(); };
  }, [matchId, pollMs]);
  return state;
}

/**
 * The results of this week's played fixtures, by id: the server's words (GET /api/matches/:id/result's answer, the
 * read the Match Centre makes) and each innings' total by side from the same answer (the row's two scores, slice 1),
 * null for a read that failed, absent while asking. Signed in only; the demo has none. All of them in one read with
 * the screen's other cards (lib/matchCards.js), not one request a row.
 * @param {string[]} ids
 * @returns {Record<string, {text: string | null, innings: any[]} | null>}
 */
function useWeekResults(ids) {
  const cards = useMatchCards(ids);
  /** @type {Record<string, {text: string | null, innings: any[]} | null>} */
  const got = {};
  for (const [id, c] of Object.entries(cards)) {
    const r = c?.result ?? null;
    got[id] = r ? { text: resultSaidOf(r), innings: Array.isArray(r.innings) ? r.innings : [] } : null;
  }
  return got;
}

/**
 * THE DAY SHEET, DRAWN — every figure on it handed in.
 *
 * DashboardView reads five resources and the session, and the drawing of the
 * day used to be inline with those reads. It is split here, at that seam, so
 * that the pitch deck (views/pitchdeck/Showcase.jsx) can draw this very
 * screen on invented fixtures without a session or a request. The view is
 * unchanged in what it reads, what it derives and what it shows: it passes
 * this component exactly what it used to hold in local variables.
 *
 * What is decided in here is only what to DRAW: a section the role's
 * capabilities do not reach is not drawn (holdsAsHeld, which answers from the
 * roles held, or in the demo from the role alone, and reads nothing). Nothing
 * here fetches, and nothing here
 * is authority: the rows it is given were scoped where they were read.
 *
 *   role         whose day sheet this is (its title, and which sections show)
 *   live         true when the rows came from a server; false draws `demoNote`
 *   demoNote     what the header says when they did not
 *   held         false when the sheet is drawn for a role that is not the viewer's (the pitch deck): sections then follow `role` alone
 *   liveMatch    the live fixture, or falsy for no "Now" tile
 *   board        the props <Board/> takes for it, or null (then boardState speaks)
 *   boardState   { loading, error } of the read behind `board`
 *   next         the next fixture, or falsy
 *   busTime      "HH:MM" of the bus, or null
 *   weather      { icon, tempC, condition, rainChancePct } for the next fixture, or null
 *   dutyRows     the next fixture's duty rows ({ duty }), for the four ready chips
 *   weekMatches, weekTraining   this week's fixtures and sessions
 *   out          [{ id, name, rtw, hurt? }]: who is out, resolved to a name; `hurt`, he came off
 *                hurt and has not been looked at (db/226)
 *   unread       the unread alerts
 *   reads        what each read behind a section said, from lib/readState.js:
 *                { matches, out, week, alerts, weather }, each { state, sentence,
 *                retry }. Without it (the pitch deck's invented day) every
 *                section is drawn as handed in. With it, a section whose read
 *                is still coming, failed, is refused or switched off says that
 *                instead of the sentence "none" ("Nobody is out" over an
 *                injuries read that failed is good news nobody sent)
 *   off          the modules switched off for this person: { injuries, training, logistics }.
 *                Switched off is HIDDEN, not drawn as a refusal or a dash (Kameel,
 *                13 Nov 2026): no "Who is out" without Injuries, no session in
 *                "This week" without Training (nor for an umpire who is nothing else), no bus or Transport chip without
 *                Logistics. Presentation only; the reads decide what comes back.
 *   news, newsAt the News block, and where the day leaves it room (NEWSFEED.md §5): "first" when the day holds nothing,
 *                "under" the day's work when it does, after a spectator's matches ("fan"), or its own column ("side")
 *   onRetry      the one Retry: it re-runs these reads, the same ones, with the same role
 *   onNav, onOpenScorer         the two buttons' handlers
 */
function DaySheet({ role, live = true, demoNote = "sample fixtures, no server connected", liveMatch = null, board = null, boardState = {},
                    next = null, busTime = null, weather = null, dutyRows = [], weekMatches = [], weekTraining = [], out = [], unread = [],
                    reads = null, onRetry, onNav, onOpenScorer, matchDay = null, held = true, off = {},
                    needsYou = null, needsYouAfterNext = false, nextFold = null, lastMatch = null, dso = null, chipDoor = null,
                    liveInnings = null, liveResult = null, liveConditions = null, nowLine = null, nowAction = null, nowAlso = null, openMatch = null,
                    liveAt = null, lead = null, news = null, newsAt = "under", doors = null }) {
  // The roles the person HOLDS, as the menu is drawn from, not the one badge role: a coach who is also a
  // director of sport keeps the sections the second role reaches (GA-I07). Presentation only. A sheet drawn
  // for a role that is not the viewer's (the pitch deck's coach, `held` false) answers from that role alone.
  const holds = (capability) => holdsAsHeld(role, capability, held ? shownRoles() : []);
  // Redesign slice 15 (DESIGN_DIRECTION §3.5): a signed-in spectator's Today, titled with the date, is matches and
  // results he can open, not a staff day sheet with the staff parts greyed. Drawn from the rows this sheet is
  // already given; it reads nothing more, and what a staff role sees is unchanged.
  const fan = isFan(role) && held;
  const hasDuty = (key) => dutyRows.some((r) => r.duty === key);
  // The week's training, and the chips drawn, with what is switched off taken out.
  const training = off.training ? [] : weekTraining;
  const readySlots = off.logistics ? READY_SLOTS.filter((s) => s.key !== "transport") : READY_SLOTS;
  // With Training off the week is the fixtures alone, and its read is theirs alone.
  const weekRead = off.training ? reads?.matches : reads?.week;
  // A read that said something other than rows, or "none": null when there is
  // nothing to say beyond what the section already draws.
  const said = (r) => (r && !["ok", "empty", "stale"].includes(r.state) ? r : null);
  const draw = (r, fallback) => (said(r) ? <ReadState read={r} onRetry={onRetry} compact/> : fallback);

  // Slice 4: the live match's fold with its result; decided on the pad, it reads "Provisional", and the scorer's
  // "Resume scoring" gives way to the match, where the coach confirms it.
  const liveFold = liveInnings?.length ? { innings: liveInnings, result: liveResult, conditions: liveConditions } : null;
  const liveDecided = decidedOn(liveMatch, liveFold);
  // A fixture of the week as the match card's row (slice 1): played ones say their result, those to come their start.
  const weekRow = (m, last = false) => {
    const played = m.status !== "upcoming" || kindOf(m) === "completed";
    return (
      <div key={m.id} data-testid={`week-fixture-${m.id}`} data-played={played ? "true" : "false"}>
        <MatchCard size="row" last={last} match={m} statusTestid={`week-said-${m.id}`}
          resultSaid={typeof m.weekResult === "string" && m.weekResult ? m.weekResult : null}
          innings={Array.isArray(m.weekInnings) ? m.weekInnings : null}
          // The result read did not answer: said, never "Match over" alone.
          line={m.weekResult === null ? "The result could not be read just now." : null}
          // A quiet list: the whole row opens the match, with no button of its own (§2.6).
          onOpen={openMatch ? () => openMatch(m) : null} openLabel={openWords(m)}/>
      </div>
    );
  };
  // The spectator's lists (§2.3): matches still to come under "Today" and "This week", and the results, newest first.
  const dayNow = dateStr(today);
  const fanComing = fan ? weekMatches.filter((m) => m.status === "upcoming" && kindOf(m) === "upcoming") : [];
  const fanToday = fanComing.filter((m) => m.date === dayNow);
  const fanLater = fanComing.filter((m) => m.date !== dayNow);
  const fanResults = fan ? weekMatches.filter((m) => m.status !== "upcoming" || kindOf(m) === "completed")
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || (b.time ?? "").localeCompare(a.time ?? "")) : [];
  const fanMatchesSaid = fan ? said(reads?.matches) : null;
  const groupHead = { ...T.role.label, color: T.content.secondary, margin: `0 0 ${T.space.xs}` };
  const fanPace = fan && liveMatch && !liveDecided ? paceWords(liveRefreshMs()) : null;
  return (
    <div className="os-page" data-testid="day-sheet">
      <div style={{ marginBottom: T.space.lg }}>
        {/* Titled with the date for everybody, never with the role ("Spectator", "Coach"): the role left the header
            and the page title with it (§2.1, §3.5). */}
        <h1 data-testid="day-title" style={{ ...T.role.title.lg, color: T.content.primary, marginBottom: "3px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: `0 ${T.space.sm}` }}>
          {humanDate(dayNow)}
          {!live && <StateLabel kind="demo" compact why={demoNote}/>}
        </h1>
      </div>

      {lead}

      <div className={newsAt === "side" ? "os-two" : undefined}>
      <Bento>
        {/* 1. Now — a live fixture: the match card at its board size (slice 1), the Board under its two sides. */}
        {liveMatch && (
          <BentoCard level="a" title="Now" data-testid="day-now">
            <MatchCard size="board" match={liveMatch} fold={liveFold}
              testid="day-now-card" statusTestid="day-now-status"
              line={fanPace ?? nowLine} lineTestid={fanPace ? "day-now-pace" : "day-now-line"}
              updated={fan && !liveDecided && liveAt != null ? <UpdatedAgo at={liveAt} testid="day-now-updated"/> : undefined}
              board={board
                // No last-wicket row on the day sheet's board (CRI-1.1 is the Match Centre's and the public page's).
                ? <Board {...board} lastWicket={undefined} testid="day-board"/>
                : <EmptyState loading={boardState.loading} error={boardState.error} what="the live score" onRetry={onRetry} message="The live score is not available yet." icon="scorebook"/>}
              action={liveDecided
                // Slice 4: the result to confirm is on the match's own page, for whoever may confirm it.
                ? { label: live && couldConfirmResult(liveMatch.schoolId, liveMatch.homeTeam) ? "Confirm the result" : openMatch ? openWords(liveMatch) : "Match Centre",
                    onClick: () => (openMatch ? openMatch(liveMatch) : onNav && onNav("matches")), testid: "day-now-open" }
                : nowAction ?? (holds("scoring.edit")
                ? { label: "Resume scoring", pad: liveMatch, onClick: () => onOpenScorer && onOpenScorer(liveMatch), testid: "day-now-open" }
                // A spectator's one action on a live match is "Watch" (§2.2); everyone else's names the match.
                : { label: fan ? "Watch" : openMatch ? openWords(liveMatch) : "Match Centre", aria: fan ? `Watch ${openWords(liveMatch).replace(/^Open /, "")}` : undefined,
                    onClick: () => (openMatch ? openMatch(liveMatch) : onNav && onNav("matches")), testid: "day-now-open" })}
              also={liveDecided ? null : nowAlso}/>
          </BentoCard>
        )}

        {/* 1b. Needs you — what is waiting on this reader, each row landing on its fix (EXPERIENCE_PASS §1.3, §1.10).
            Drawn only for someone who can act on a row (Q17), and only when one is open. On his side's match day,
            before the toss, it follows the match instead (Kameel, 25 Nov; DESIGN_DIRECTION §3.3). */}
        {doors?.drawn}
        {newsAt === "first" && news}
        {!needsYouAfterNext && needsYou}

        {/* 2. Today / next — the next fixture, ready or not. */}
        {holds("fixture.read") && !fan && !doors?.noNext && (
          <BentoCard level="b" title="Next fixture" data-testid="day-next">
            {next ? (
              <div data-testid={`next-fixture-${next.id}`}>
                {/* The match card (slice 1): the day and time, both sides, where it stands and where it is played.
                    What the card does not say follows it: the bus, the weather, the ready chips. */}
                <MatchCard size="card" match={next} statusTestid="day-next-status" testid="day-next-card"/>
                <div style={{ display: "flex", flexDirection: "column", gap: T.space.xs, marginTop: T.space.sm }}>
                  {busTime && !off.logistics && <div style={{ ...T.role.body, color: T.content.secondary }}><Icon name="bus"/> Bus {busTime}</div>}
                  {!weather && reads?.weather?.state === "failed" && (
                    <div data-testid="day-weather-read"><ReadState read={reads.weather} onRetry={onRetry} compact testId="day-weather-read-state"/></div>
                  )}
                  {weatherWords(weather) && (
                    <div data-testid="day-weather" style={{ ...T.role.body, color: T.content.secondary }}>
                      <Icon name={isIcon(weather.icon) ? weather.icon : "cloud-sun"}/> {weatherWords(weather)}
                      {/* When it was observed: a reading from yesterday is not this morning's. */}
                      {observedStamp(weather, { status: next.status }) && (
                        <span data-testid="weather-observed"> · {observedStamp(weather, { status: next.status }).text}</span>
                      )}
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.xs, marginTop: T.space.md }}>
                  {chipOrder(readySlots, hasDuty).map((s) => {
                    const on = s.on(hasDuty);
                    const chip = {
                      padding: "3px 10px", borderRadius: T.radius.pill,
                      ...T.role.label, textTransform: "none", letterSpacing: 0, fontWeight: on ? 500 : 600,
                      background: on ? D.emerald + "14" : T.surface.interactive,
                      border: `1px solid ${on ? D.emerald + "38" : T.line.normal}`,
                      color: on ? D.emerald : T.content.primary,
                    };
                    const words = slotWords(s, hasDuty, holds);
                    // Each chip opens the screen that deals with it, for this fixture (§1.4): the sheet, the trip,
                    // the duties, the ground. A chip whose screen this reader has none of stays a word and a state.
                    const go = chipDoor ? chipDoor(s.key, next) : null;
                    return go
                      ? <button key={s.key} type="button" className="os-state" data-testid={`ready-${s.key}`} data-on={on ? "true" : "false"} onClick={go}
                          style={{ ...chip, minHeight: "44px", padding: "0 14px", cursor: "pointer" }}>{words} <span aria-hidden="true">›</span></button>
                      : <span key={s.key} data-testid={`ready-${s.key}`} data-on={on ? "true" : "false"} style={chip}>{words}</span>;
                  })}
                </div>
                {/* The cockpit's match-day card for this same fixture, folded in (C13): the fixture once, not twice. */}
                {nextFold}
              </div>
            ) : draw(reads?.matches, (
              <EmptyState message="No fixture is arranged yet." icon="calendar-days"/>
            ))}
          </BentoCard>
        )}

        {needsYouAfterNext && needsYou}

        {/* 2b. Match day — the coach's cards for his other fixtures within seven days (SCRBRD-136). Handed in, so the
            pitch deck's frame draws the day sheet without them; nothing for anyone the gate does not admit. */}
        {matchDay}
        {newsAt === "under" && news}

        {/* 3. Who is out — availability, never the clinical tier. */}
        {holds("medical.status.read") && !off.injuries && (
          <BentoCard level="c" title="Who is out" data-testid="day-out">
            {out.length === 0 ? draw(reads?.out, (
              <EmptyState message="Nobody is out." icon="circle-check"/>
            )) : (
              <div style={{ display: "flex", flexDirection: "column", gap: T.space.sm }}>
                {out.map((i) => (
                  <div key={i.id} data-testid={`out-${i.id}`} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: T.space.sm }}>
                    <span style={{ ...T.role.body, color: T.content.primary }}>{i.name}</span>
                    <span style={{ ...T.role.body, color: T.content.secondary }}>{i.hurt ? "can't be picked yet" : i.rtw ? backWords(i.rtw, humanDate) : "—"}</span>
                  </div>
                ))}
              </div>
            )}
            {/* The physio's list is one tap away whoever is out: a boy back at play can still be due a look. The tap says
                no number: how many are due is on her list alone (GA-I19 D5), which is read, and logged, when it opens. */}
            {onNav && holds("medical.write") && (
              <button type="button" className="os-state" data-testid="out-look" onClick={() => { if (!out.some((i) => i.hurt)) requestFix({ page: "injuries", find: ['[data-testid="reviews-due"]'] }); onNav("injuries"); }}
                style={{ minHeight: "44px", padding: `0 ${T.space.lg}`, marginTop: T.space.sm, borderRadius: T.radius.pill, border: `1px solid ${T.line.strong}`, background: "transparent", color: T.content.primary,
                  cursor: "pointer", ...T.role.control, fontWeight: 600 }}>{out.some((i) => i.hurt) ? "Look at who came off hurt" : "Open the reviews due"}</button>
            )}
          </BentoCard>
        )}

        {/* 4. This week — training and fixtures, as a list, not a grid. */}
        {(holds("team.read") || holds("fixture.read")) && !fan && (
          <BentoCard level="c" title="This week" data-testid="day-week">
            {weekMatches.length === 0 && training.length === 0 ? draw(weekRead, (
              <EmptyState message="Nothing scheduled this week." icon="calendar"/>
            )) : (
              <div style={{ display: "flex", flexDirection: "column", gap: T.space.sm }}>
                {/* One of the two reads failed: what is listed is not the whole week. */}
                {weekRead?.state === "partial" && <ReadState read={weekRead} onRetry={onRetry} compact testId="week-read-state"/>}
                {/* Each fixture is the match card's row (slice 1): played ones say their result, those to come their start. */}
                {holds("fixture.read") && weekMatches.map((m) => weekRow(m, true))}
                {holds("team.read") && training.map((s) => (
                  <div key={s.id} data-testid={`week-training-${s.id}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: `${T.space.xs} ${T.space.sm}` }}>
                    <Icon name="dumbbell"/>
                    <span style={{ ...T.role.body, color: T.content.primary, flex: "1 1 8em", minWidth: 0, overflowWrap: "anywhere" }}>{s.title}</span>
                    <span style={{ ...T.role.body, color: T.content.secondary }}>{humanDate(s.date)}{s.time ? ` · ${s.time}` : ""}{s.cancelled ? " · Cancelled" : ""}</span>
                  </div>
                ))}
              </div>
            )}
          </BentoCard>
        )}

        {/* 3b. The spectator's matches and results (§3.5): rows under "Today" and "This week", then what was played; the
            one read's failure said once in place of both; a block with nothing in it is not drawn, and the one empty
            sentence is said only when the day has nothing at all. */}
        {fan && fanMatchesSaid && (
          <BentoCard level="b" title="Matches" data-testid="day-fixtures"><ReadState read={fanMatchesSaid} onRetry={onRetry} compact/></BentoCard>
        )}
        {fan && !fanMatchesSaid && fanComing.length > 0 && (
          <BentoCard level="b" title="Matches" data-testid="day-fixtures">
            <div style={{ display: "flex", flexDirection: "column", gap: T.space.md }}>
              {[["Today", fanToday], ["This week", fanLater]].filter(([, rows]) => rows.length > 0).map(([head, rows]) => (
                <section key={head} aria-label={head} data-testid={`day-group-${head === "Today" ? "today" : "week"}`}>
                  <h3 style={groupHead}>{head}</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: T.space.sm }}>{rows.map((m) => (
                    <div key={m.id}>
                      {weekRow(m)}
                      {/* One quiet line on the next match: the weather the removed Next fixture card read (no new read). */}
                      {m.id === next?.id && weatherWords(weather) && (
                        <p data-testid="day-weather" style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: `${T.space.xs} 0 0` }}>
                          <Icon name={isIcon(weather.icon) ? weather.icon : "cloud-sun"}/> {weatherWords(weather)}
                          {observedStamp(weather, { status: next.status }) && <span data-testid="weather-observed"> · {observedStamp(weather, { status: next.status }).text}</span>}
                        </p>
                      )}
                    </div>
                  ))}</div>
                </section>
              ))}
            </div>
          </BentoCard>
        )}
        {fan && !fanMatchesSaid && fanResults.length > 0 && (
          <BentoCard level="c" title="Results" data-testid="day-results">
            <div style={{ display: "flex", flexDirection: "column", gap: T.space.sm }}>{fanResults.map((m) => weekRow(m))}</div>
          </BentoCard>
        )}
        {fan && !fanMatchesSaid && !liveMatch && fanComing.length === 0 && fanResults.length === 0 && (
          <BentoCard level="b" title="Matches" data-testid="day-fixtures">
            <EmptyState message="Nothing is on today or this week. Matches show here when they are arranged." icon="calendar-days"/>
          </BentoCard>
        )}
        {newsAt === "fan" && news}

        {/* 4b. Last match, and the side's season, in a line each (§3.10). */}
        {lastMatch}

        {/* 5. Notices — last, and only unread (the bell's word for everyone, slice 17). Addressed to a person rather
            than read out of a scoped table, so every role that reaches this
            screen has the section; what is IN it is still scoped by news.read. */}
        {(!fan || unread.length > 0 || said(reads?.alerts)) && <BentoCard level="c" title="Notices" data-testid="day-alerts">
          {unread.length === 0 ? draw(reads?.alerts, (
            <EmptyState message="Nothing unread." icon="bell"/>
          )) : (
            <div style={{ display: "flex", flexDirection: "column", gap: T.space.sm }}>
              {unread.slice(0, 6).map((n) => (
                <div key={n.id} data-testid={`alert-${n.id}`}>
                  <div style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>{n.title}</div>
                  {/* A tiered notice lists its title only; its body is read in Notices, on open (D17). */}
                  {n.body && <div style={{ ...T.role.body, color: T.content.secondary }}>{n.body}</div>}
                </div>
              ))}
            </div>
          )}
        </BentoCard>}
      </Bento>
      {newsAt === "side" && news}
      </div>
      {/* Last on every Today (Q7; SAFEGUARDING_DSO §2.5): the school's DSOs by name and how to reach them. The same
          card for everyone at the school; nothing on it says whether a concern exists. */}
      {dso && <div style={{ marginTop: T.space.lg }}>{dso}</div>}
    </div>
  );
}

function DashboardView({ role, onNav, onOpenScorer, onOpenPlayer = null }) {
  // Read through the choke point: row-scoped and column-masked for this
  // principal, same as the KPI dashboard this replaces.
  //
  // `nonce` is the day sheet's Retry: it re-runs these reads, each with the
  // same role and params, so a retry cannot ask for more than the first read
  // did. Each read keeps its whole state (GA-I08): "Nobody is out" is only said
  // of an injuries read that answered.
  const [nonce, setNonce] = useState(0);
  const matchesRead = useLive("matches", role, nonce, null, { keep: true });
  const { live: matchesAreLive } = matchesRead;
  // Whose Today is a league's, or has one door of its own (lib/firstDoors.js). An organiser and nothing else is shown
  // the league's matches and no side's: not its next friendly, its training or its ready chips.
  const roles = shownRoles();
  const leagueOnly = onlyOrganises(roles);
  const led = signedIn() && (organises(roles) || doorsOf(roles).length > 0);
  // Shown as one of his roles, the matches are its schools': not his child's at another school, on his Today as a coach.
  const at = shownAs() ? shownAssignments().map((/** @type {any} */ a) => a.school) : [];
  const his = !at.length || at.some((s) => !s) ? matchesRead.rows : matchesRead.rows.filter((m) => at.includes(m.schoolId) || at.includes(m.awaySchoolId));
  const MATCHES = leagueOnly ? his.filter((m) => m.competitionId) : his;
  const injuriesRead = useLive("injuries", role, nonce);
  const INJURIES = injuriesRead.rows;
  // Whose injury is open, or who came off hurt and has not been looked at (db/226): only the second is drawn from it.
  const hurtRead = useLive(signedIn() && holdsAsHeld(role, "medical.status.read", roles) ? "injury_status" : null, role, nonce);
  // The notices' one store (lib/notifications.js): the same rows and read
  // state every badge reads, so a notice opened in Notices leaves this list too.
  const { list: notificationsRead, rows: NOTIFICATIONS } = useNotifications(role, nonce, { fresh: true });
  const trainingRead = useLive("training", role, nonce);
  const TRAINING = trainingRead.rows;
  const playersRead = useLive("players", role, nonce);
  const PLAYERS = playersRead.rows;
  const weatherRead = useWeatherState(role, nonce);
  const WEATHER = weatherRead.weather;

  const liveMatch = MATCHES.find((m) => m.status === "live" && kindOf(m) === "live");
  // A spectator's lead re-reads every 15 seconds and says so (slice 15, Q14); nobody else's page changes.
  const fan = isFan(role);
  const liveScore = useLiveScore(liveMatch?.id, fan && signedIn() ? liveRefreshMs() : 0);

  // One from an earlier day that nobody scored is not the next one: it is still "upcoming" on the record.
  const upcoming = MATCHES.filter((m) => m.status === "upcoming" && kindOf(m) === "upcoming").sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || (a.time ?? "").localeCompare(b.time ?? ""));
  const next = upcoming[0];

  // The bus for the next fixture — real trips when there is a session,
  // trip_mark's own read; the demo's seeded `transport` field otherwise
  // (data/mock.js, the field MatchCentreView already draws its own bus chip
  // from). No demo trip rows exist to fetch, so useLive("trips") answers []
  // signed out and this falls back on purpose.
  const { rows: TRIPS } = useLive("trips", role, nonce, next ? { matchId: next.id } : null);
  const { coverage } = useDutyCoverage(next ? [next.id] : [], role, nonce);

  // ── this week: training and fixtures, as a list ──
  const weekStart = dateStr(today);
  const weekEnd = dateStr(addDays(today, 6));
  // A fixture played this week says its result (§3.10): the result read the Match Centre and Recent matches make,
  // match_result(), asked only for those played this week. The fixture read itself carries no result.
  const weekPlain = weekOf(MATCHES, today);
  const weekResults = useWeekResults(weekPlain.filter((m) => m.status !== "upcoming" && !m.calledOff).map((m) => m.id));
  const weekMatches = weekPlain.map((m) => (weekResults[m.id] === undefined ? m
    // The result's words where the read said them, "" where it answered without one, null where it failed.
    : { ...m, weekResult: weekResults[m.id] === null ? null : weekResults[m.id].text ?? "", weekInnings: weekResults[m.id]?.innings ?? null }));
  const weekTraining = TRAINING.filter((s) => s.date && s.date >= weekStart && s.date <= weekEnd)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

  // ── who is out: the availability tier alone (packages/policy/src/tables.mjs
  // — injury.read is medical.status.read; injury_type/severity/phase sit
  // behind medical.nature.read and are never read here) ──
  const nameIn = (id) => PLAYERS.find((p) => p.id === id)?.name ?? "—";
  const hurt = [...new Set(hurtRead.rows.filter((i) => i.hurt).map((i) => i.player))];
  const out = [...hurt.map((id) => ({ id: `hurt-${id}`, name: nameIn(id), rtw: null, hurt: true })), ...INJURIES.filter((i) => i.restricted && !hurt.includes(i.player))
    .map((i) => ({ id: i.id, name: nameIn(i.player), rtw: i.rtw }))];

  // A safeguarding notice is never listed on Today (EXPERIENCE_PASS Q7, Slice 6): its title says a concern exists, on
  // a screen others glance at. The bell's one count carries it for the DSO, and the notice opens his inbox from there.
  // An umpire and nothing else (lib/held.js) is shown neither the school's training nor what its sides posted: his
  // Today is his matches. News and the bell keep the posts; what is about a match is still said here.
  const umpire = onlyUmpires(role, roles);
  const unread = NOTIFICATIONS.filter((n) => !n.read && n.type !== "safeguarding")
    .filter((n) => !((umpire || (leagueOnly && n.team)) && n.type === "notice" && n.subjectKind !== "match"));

  // ── the board for "Now" ──
  // The whole board, from the fold: batters (the striker lit), the stand, the
  // bowler, the over as chips — and, this being a spectator screen, the Tier 2
  // line (§10). The pad draws the same board from the same function.
  let board = null;
  let liveInnings = null;
  if (liveMatch) {
    const inn = signedIn() ? liveScore.inn : demoInnings(liveMatch, PLAYERS);
    liveInnings = signedIn() ? liveScore.innings : inn ? [inn] : null;
    const target = signedIn() ? liveScore.target : null;
    const overs = liveMatch.overs || inn?.overs || 20;
    const props = boardFromInnings(inn, { target, overs, lead: standingOf(liveInnings ?? [], (liveInnings ?? []).indexOf(inn)) });
    if (props) {
      const insight = aboutWhom(boardInsights(inn, { target, overs, beside: props }));
      board = { ...props, team: props.team || liveMatch.homeTeam, insight: insight.length ? insight : undefined };
    }
  }

  const nextTrip = TRIPS.find((t) => t.matchId === next?.id);
  const busTime = next ? (signedIn() ? hm(nextTrip?.departAt) : (next.transport?.bus ? next.transport.depart : null)) : null;
  const dutyRows = next ? (coverage.get(next.id)?.rows ?? []) : [];
  const weather = next ? WEATHER[next.id] : null;

  // What is switched off for this person: the feature map, or the read itself
  // answering module_disabled (the server's word, which the map only mirrors).
  const { features } = useFeatures();
  const off = {
    injuries: isOff(features, "injuries") || isModuleOff(injuriesRead),
    training: umpire || leagueOnly || isOff(features, "training") || isModuleOff(trainingRead),
    logistics: isOff(features, "logistics"),
  };

  // The follow list (EXPERIENCE_PASS Q8, §1.9; db/160): a followed school's
  // public live board leads Today; otherwise its block follows the day sheet.
  // Drawn only for somebody who follows a school (or was just told of one).
  const followed = useFollowed();
  const showFollowed = signedIn() && (followed.schools.length > 0 || !!followed.note || !!followed.ask);
  const followedFirst = followed.live || !!followed.ask;

  const reads = signedIn() ? {
    matches: readState(matchesRead, { what: "the fixtures" }),
    out: readState(injuriesRead, { what: "the injury list" }),
    week: combineReads([{ what: "the fixtures", read: matchesRead }, { what: "the training sessions", read: trainingRead }]),
    alerts: readState(notificationsRead, { what: "the notices" }),
    weather: readState(weatherRead, { what: "the weather" }),
  } : null;

  // Each chip of the next fixture opens what deals with it, for that fixture (EXPERIENCE_PASS §1.4, Slice 5): the
  // team sheet on its Coach tab where the reader runs the side, else its duties; its trip on Logistics; its
  // officials on its duties; its ground on Fields. Only a screen this reader reaches (capability and module).
  const reach = useNav(role);
  const assignments = signedIn() ? shownAssignments() : null;
  const chipDoor = (/** @type {string} */ key, /** @type {any} */ m) => {
    if (!m?.id) return null;
    const duties = reach.includes("matches") ? () => { requestDuties(m.id); onNav("matches"); } : null;
    switch (key) {
      case "squad": return signedIn() && cockpitGate(assignments, m) && reach.includes("matches") ? () => { requestCoach(m.id, false); onNav("matches"); } : duties;
      case "transport": return reach.includes("logistics") ? () => { const n = fixFor("bus", { matchId: m.id }); if (n) requestFix(n); onNav("logistics", "transport"); } : duties;
      case "officials": return duties;
      case "ground": return reach.includes("fields") ? () => onNav("fields") : duties;
      default: return null;
    }
  };

  // A fixture opens on its own page, the Match Centre's (lib/cockpitNav.js: the fixture on its first tab).
  const openMatch = (/** @type {any} */ m) => { requestResult(m.id); onNav("matches"); };
  // The live match's lead (§2.2): for his side's coach, "We're batting" or "We're bowling", from the fold the board
  // is drawn from, and the Coach tab; for a scorer, Resume scoring (DaySheet's own); for anyone else, "Open v …".
  const liveGate = liveMatch && signedIn() ? cockpitGate(assignments, liveMatch) : null;
  const atCrease = liveInnings?.length ? liveInnings[liveInnings.length - 1] : null;
  const ourEnd = liveGate?.end ?? liveMatch?.mySide ?? null;
  // The side in, by the innings' own side (inningsSides()): "1XI" v "1XI" names both ends alike.
  const batEnd = atCrease && !atCrease.complete && liveMatch ? inningsSides(liveMatch, liveInnings)[liveInnings.length - 1] : null;
  const nowLine = ourEnd && batEnd ? (batEnd === ourEnd ? "We're batting" : "We're bowling") : null;
  // Slice 10 (question 7): his side's coach is led to the Coach tab whether or not he may score; "Open scorer" sits
  // beside it, quieter, only where he is the one scoring this fixture (lib/enterScoring.js scoresItHere: the
  // existing per-fixture check first, then this phone's saved log or an appointment to it).
  const nowAction = liveMatch && liveGate
    ? { label: "Coach tab", testid: "day-now-open", onClick: () => { requestCoach(liveMatch.id, false); onNav("matches"); } } : null;
  const logHere = useLogOnThisPhone(nowAction && onOpenScorer ? liveMatch.id : null);
  const dutyHere = useDutyScorerHere(nowAction && onOpenScorer ? liveMatch.id : null, signedIn() ? profile()?.user?.id ?? null : null);
  const nowAlso = nowAction && onOpenScorer && scoresItHere(assignments, liveMatch, { onThisPhone: logHere, appointedByDuty: dutyHere })
    ? { label: "Open scorer", testid: "day-now-scorer", pad: liveMatch, onClick: () => onOpenScorer(liveMatch) } : null;

  // ── News (NEWSFEED.md slice 2). It takes the room the day leaves: under the day's work when there is some, first when
  // there is none, and a read still out counts as work, so it never stands first and then drops. Once under, it stays.
  const wide = useMedia("(min-width: 1200px)");
  const [waits, setWaits] = useState(/** @type {{ needs?: boolean, asks?: boolean }} */ ({}));
  const tell = useMemo(() => ({ needs: (/** @type {boolean | undefined} */ v) => setWaits((w) => (w.needs === v ? w : { ...w, needs: v })),
    asks: (/** @type {boolean | undefined} */ v) => setWaits((w) => (w.asks === v ? w : { ...w, asks: v })) }), []);
  const soon = !!next && Date.parse(next.startsAt ?? `${next.date}T00:00:00+02:00`) - Date.now() <= SOON_MS;
  const works = !!liveMatch || soon || !!waits.needs || !!waits.asks;
  const asking = matchesRead.loading || !!matchesRead.error || waits.needs === undefined || waits.asks === undefined;
  const [stands, setStands] = useState(/** @type {"first" | "under" | null} */ (null));
  const nowStands = works ? "under" : stands ?? (asking ? null : "first");
  useEffect(() => { setStands(nowStands); }, [nowStands]);
  const newsAt = wide ? "side" : fan ? "fan" : nowStands ?? "under";
  const [feed, setFeed] = useState(/** @type {any} */ (NEWS_READING));
  // What this screen shows by itself already: the board's match, the next one on a working day, a spectator's week.
  const drawn = new Set([liveMatch?.id, ...(nowStands !== "first" ? [next?.id] : []), ...(fan ? weekMatches.map((m) => m.id) : [])].filter(Boolean));
  const doorsHere = led ? doorsOf(roles) : [];
  const newsScreen = leagueOnly ? "league" : fan ? "fan" : ["fixture.read", "news.read"].some((c) => holdsAsHeld(role, c, roles)) ? "staff" : "open";
  const retry = () => setNonce((n) => n + 1);

  const followedBlock = showFollowed
    ? <div className="os-page" data-testid="today-followed"><FollowedSchools followed={followed} lead={followedFirst}/></div> : null;
  return (
    <>
    {followedFirst && !fan && followedBlock}
    {signedIn() && (
      <Suspense fallback={null}>
        {/* The league's and the boards' own doors above say the table and the boards: the News does not say them again. An
            umpire and nothing else has his matches here and no school's posts, as in Notices below; News keeps them. */}
        <DayNewsRead role={role} onNav={onNav} screen={newsScreen} wide={wide} drawn={drawn} nonce={nonce} onSaid={setFeed}
          without={[...(led && organises(roles) ? ["L"] : []), ...(doorsHere.includes("boards") ? ["S"] : []), ...(umpire ? ["P"] : [])]}
          held={{ matches: MATCHES, matchesRead, training: TRAINING, trainingRead: off.training ? null : trainingRead, notices: NOTIFICATIONS, noticesRead: notificationsRead,
            bus: next && busTime && !off.logistics ? { match: next.id, at: busTime } : null }}/>
      </Suspense>
    )}
    <DaySheet role={role} live={matchesAreLive || signedIn()} liveMatch={liveMatch} board={board} boardState={liveScore}
      liveInnings={liveInnings} liveResult={signedIn() ? liveScore.result : null} liveConditions={signedIn() ? liveScore.conditions : null} nowLine={nowLine} nowAction={nowAction} nowAlso={nowAlso} openMatch={openMatch} liveAt={liveScore.at}
      newsAt={newsAt} news={signedIn() ? <Suspense fallback={null}><NewsBlock said={feed.said} onOpen={feed.onOpen} onAll={feed.onAll} home={feed.home} onRetry={retry}/></Suspense> : null}
      lead={<>
        {signedIn() && cameByLink() && <Suspense fallback={null}><ParentHome member/></Suspense>}
        {fan && followedFirst && followedBlock ? <div data-testid="today-followed"><FollowedSchools followed={followed} lead/></div> : null}
        {((signedIn() && umpire) || (assignments ?? []).some((a) => a.fixture)) && <Suspense fallback={null}><div style={{ marginBottom: T.space.md }}><DownFor role={role} umpire={umpire} onNav={onNav} onOpenScorer={onOpenScorer}/></div></Suspense>}
      </>}
      doors={led ? { noNext: leagueOnly, drawn: <Suspense fallback={null}><FirstDoors role={role} matches={MATCHES} matchesRead={matchesRead} day={dateStr(today)} onNav={onNav} onOpenPlayer={onOpenPlayer}
        decided={liveMatch && decidedOn(liveMatch, liveInnings?.length ? { innings: liveInnings, result: liveScore.result, conditions: liveScore.conditions } : null) ? liveMatch.id : null}/></Suspense> } : null}
      next={next} busTime={busTime} weather={weather} dutyRows={dutyRows}
      weekMatches={weekMatches} weekTraining={weekTraining} out={out} unread={unread}
      reads={reads} off={off} onRetry={retry}
      onNav={onNav} onOpenScorer={onOpenScorer} chipDoor={chipDoor}
      // The set-up list leads Needs you for a school with no fixtures (Slice 6), from the fixtures and players read here,
      // once both have answered whole: a read still out, or failed, draws no list rather than one that is wrong.
      // His side plays today and has not started: the match card leads, and Needs you sits under it (§3.3). A match
      // already live keeps its board above both.
      needsYouAfterNext={!!(signedIn() && next && isMatchDay(next, Date.now()) && cockpitGate(assignments, next))}
      needsYou={signedIn() ? <><GroundDecide matches={MATCHES} onOpen={openMatch}/><NeedsYou role={role} matches={MATCHES} onNav={onNav} players={PLAYERS}
        matchesAnswered={[matchesRead, playersRead].every((r) => r.live && !r.loading && !r.error)} onHolds={tell.needs}/>
        {!fan && <Suspense fallback={null}><AsksMine role={role} onNav={onNav} onOpenPlayer={onOpenPlayer} onHolds={tell.asks}/></Suspense>}</> : null}
      nextFold={signedIn() && next ? <MatchDayCard matches={MATCHES} onNav={onNav} only={next.id}/> : null}
      matchDay={signedIn() ? <MatchDayCard matches={MATCHES} onNav={onNav} skip={next?.id ?? null}/> : null}
      lastMatch={signedIn() ? <><LastMatch matches={MATCHES} role={role} onNav={onNav}/><RecentMatches matches={MATCHES} onNav={onNav}/></> : null}
      dso={<DsoCard onRaise={() => onNav("safeguarding")}/>}/>
    {!followedFirst && followedBlock}
    </>
  );
}

export { DashboardView, DaySheet };
