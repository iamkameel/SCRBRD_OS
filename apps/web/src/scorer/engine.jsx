import { useState, useEffect, useRef, useMemo } from "react";
import { flushSync } from "react-dom";
import {
  deriveInnings, foldName, inningsStart, batters as battersEvent, bowler as bowlerEvent,
  ball as ballEvent, revision as revisionEvent, retire as retireEvent, sealInnings,
  newEventId, KIND, battingFirst, tossFromRow, firstInningsSides, fromRow,
  CAPTURE_PROFILE, batHandOf,
  DISMISSAL, DISMISSAL_LABEL, RETIRE_REASON, BOWLER_CHANGE_REASON, isMidOver, scoringReadiness, SCORING_BLOCK, lawsRefusal, REFUSAL_TEXT, LOCAL_ONLY,
  lastUndoableIndex, standing, likelyCause, keeper as keeperEvent, keeperOf,
} from "@scrbrd/scoring";
import { voidedIds, lawsEdition, conditionsOf, describeResult, isWicketBall, boundaryHit } from "@scrbrd/scoring";
import {
  chaseOf, eligibilityNotes, matchChaseOf, isSuperOver, pairPlace, superOverChaseStart, superOverFirstStart, superOverInPlay,
  standingOf, superOverOffer, superOversOf, superOverTitle, NOT_RECORDED_WORDS, UMPIRES_DECIDE_WORDS,
} from "../lib/superOver.js";
import { SuperOverOffer, SuperOverSheet } from "./superOverSheet.jsx";
import { resumeAt } from "./superOverFlow.js";
import { SideNameContext, nameInnings, sideNamer } from "./sideNames.js";
// SCRBRD-130 R1: rain — play stopped and resumed, the innings cut short.
import { playStopped as playStoppedEvent, playResumed as playResumedEvent, drinks as drinksEvent, INNINGS_END_REASON } from "@scrbrd/scoring";
import { StopSheet, RainBanner, ResumeSheet, RainEndSheet } from "./rainSheet.jsx";
import { BowlerCapLine, ConditionsLine, bowlerCapWords } from "./conditionsLine.jsx";
import { D, T, inkOn } from "../design/tokens.js";
import { deviceId } from "../lib/device.js";
import { loadMatch, saveMatch, saveAside, storageKind, isPracticeId, isPilotId } from "../lib/persist.js";
// Practice Match, phase 1: typed teams and names, scored on this pad, kept on
// this phone and nowhere else (lib/practice.js). Statically imported, not
// lazy: the scorer's chunk is the one a phone has cached for a ground with no
// signal, and a practice match is started from the field.
import { PracticeSetup, PracticeList, PracticeWeatherSheet, withWeatherChange } from "./practice.jsx";
import { DemoLabel, PracticeLabel, PilotLabel, PracticeWeatherChip } from "./practiceLabel.jsx";
import { clearDraft, inProgressPractice, loadPractice, savePractice, updatePractice, savedClock, cfgFromRecord, weatherChip } from "../lib/practice.js";
import { PILOT_WORDS, createBody, namesBody, demoteToPractice, listPilot, loadPilot, pilotStatus, purgeExpiredNames, updatePilotState, abandonCode, scrubPurgedLog, noteWriteFailed, clearWriteFailed } from "../lib/pilot.js";
import { PilotList, PilotFinish, PilotCallOff } from "./pilotList.jsx";
import { scorecardFileName, scorecardText, saveTextFile } from "../lib/practiceExport.js";
import { api, signedIn, PAD_TIMEOUT_MS } from "../lib/api.js";
import { profile } from "../lib/session.js";
import { FinishGate, FinishMatch, finishOffer } from "./finishMatch.jsx";
import { PadSync } from "../lib/sync.js";
import { refusalWords } from "../lib/handover.js";
import { withoutEvents, recordAgain, recordAgainRefusal, heldInOrder, undoOnPad, reconcile, padLogFrom, withOrphans, describeEvent } from "@scrbrd/sync";
import { HeldSheet } from "./held.jsx";
import { awardEvent, awardRefusal, foldPad, pendingCredits, projectPad } from "./penalty.js";
import { crease, deliveryEvents, noBallEvent, extraWicketEvent, umpiresMark } from "./delivery.js";
import { PenaltySheet } from "./penaltySheet.jsx";
import { ReportOffer, SuspendSheet } from "./suspendSheet.jsx";
import { RetireSheet } from "./retireSheet.jsx";
import { retireHurtEvent, resumeChoices, consentChoices } from "./retire.js";
import { bowlerToSuspend, replacementEvent, suspendEvent, suspensionRefusalWords, suspensionsInMatch } from "./suspension.js";
import { DisplaySheet, MenuItem, MenuSection, PadMenu } from "./padMenu.jsx";
import { padMenuGroups } from "./padMenuModel.js";
import { BACK, useBack } from "./backStep.js";
import { putRight } from "./lastBall.js";
import { LastBallBoard } from "./lastBallSheet.jsx";
import { keepWay, keptWay } from "./padWay.js";
import { ExitBar, ExitKey, Pad, asksOneTap, usePinnedBoard, useTitleRow } from "./pad.jsx";
import { SyncBanner, bannerFor, clockOf, onlyWaits } from "./syncBanner.jsx";
import { OtherPhoneScreen, readHolder } from "./otherPhone.jsx";
import { showOtherPhone } from "../lib/otherPhone.js";
import { asHandedOver, keepCode, keepHolder, lastHolder } from "../lib/lastHeld.js";
import { SecondAccountSheet, PenStandsLine, PenStandsSheet } from "./secondAccount.jsx";
// SECOND_SCORER (db/183): the check book — its outbox, its line and the confer card.
import { CheckBookSync, adoptedIds, checkFromOf, checkLine, differences, joinsLate, lateStart, rememberJoin, triggerBetween, otherDrinks, MOMENT_WORDS } from "../lib/checkBook.js";
import { padScorersWords } from "../lib/scorers.js";
import { readScorers } from "../ui/scorersLine.jsx";

/** How often a late check book asks whether the over in play has ended (SCORER_MISSING D3). */
const JOIN_POLL_MS = 8000;
import { checkBookOvers, checkBookSides, checkBookState, openCheckBook, settleOver } from "../lib/checkBookApi.js";
import { CheckBookLine, ConferCard } from "./checkBook.jsx";
import { KnownStep, TossSheet } from "./toss.jsx";
import { fixtureMatchWords, fixtureSidesWords, stepLine } from "../lib/matchSetup.js";
import { humanWhen } from "../lib/format.js";
import { areaWords } from "./field.js";
import { deliveryOf } from "./delivery.js";
import { fmtOv, isOut } from "./format.js";
import { ALL_SHOTS } from "./shots.js";
import { AnalysisDashboard, ManhattanChart } from "./charts.jsx";
import { Sourced, ballsLine } from "../ui/sourced.jsx";
import { projectMatch } from "./chartData.js";
import { FreeHitBanner, InningsOverBanner, PartnershipCard, ScorecardPanel, ballWords, buildEventCfg, momentQueue, wicketMomentCfg } from "./panels.jsx";
import { ballMilestones } from "./milestones.js";
import { ProCards, ScoringBlocked, UndoKey } from "./scoring.jsx";
import { PadClosed, PadKeys, PadUpdate, closedReason, closedWords, hasUnknownKind } from "./padClosed.jsx";
import { SetupScreen } from "./setup.jsx";
import { PadOpening } from "./padOpening.jsx";
import { BattingOrderSheet, DeclareSheet, HandoverSheet, Innings2Sheet, InningsReviewSheet, NewOverSheet, NextInningsSheet, NoBallSheet, NotBoundarySheet, RevisionSheet, ShotSelectorSheet, WicketSheet, WideSheet } from "./sheets.jsx";
import { firstInningsLead, inningsDecided, nextInningsPlan, twoInningsMatch } from "./twoInnings.js";
import { INT_TEAMS } from "./teams.js";
import { endOf, keepersOf, mayType, onlyNamedWords, sidesFor, sideWords } from "./side.js";
import { BallDot, Btn, CaptureProfilePicker, Card, GS, Glass, Lbl, Sheet } from "./ui.jsx";
import { Icon } from "../ui/icons.jsx";
import { ErrorBoundary } from "../ui/ErrorBoundary.jsx";
import { SoundKey, SoundSheet } from "./soundKey.jsx";
import { useTalkingPad } from "./useTalkingPad.js";
import { undoWords, entry } from "./prompts.js";
import { GlovesSheet, KeeperSheet } from "./keeperSheet.jsx";
import { glovesAsk, glovesOpen, keeperRows } from "./gloves.js";
import { CaptainSheet } from "./captainSheet.jsx";
import { chaseOvers, openingEvents } from "./opening.js";
import { comingIn, noMoreBatters, sideOf, umpireCalls, undoTogether } from "./umpiresOver.js";
import { BattingSideSheet, ExtraBallLine, FacesFirst, OpeningBackKey, OpeningBackSheet, TakeBackClose, UmpireAskSheet } from "./battingSide.jsx";
import { TAKE_BACK_WORDS, closeToTakeBack } from "./takeBack.js";
import { answeredAgain, openingAgain, openingName, openingSteps, mirrorOf, practiceToss, swapOpenings, tossToAsk } from "./openingBack.js";
import { winsOnCall } from "./extras.js";

/** " — WICKET: Stumped" after a wide or a no-ball that carries a wicket (Law 22.9, 21.17), else nothing; a free hit's save says so. */
const extraWicketWords=(b)=>!isWicketBall(b)?"":b.freeHitSaved
  ?` — free hit: not out (${DISMISSAL_LABEL[b.dismissal]??b.dismissal} does not count)`
  :` — WICKET: ${DISMISSAL_LABEL[b.dismissal]??b.dismissal}${b.outAt?` at the ${b.outAt==="bowler_end"?"bowler's":"striker's"} end`:""}`;

// Reconstruct an event log from a seeded innings object.
//
// The demo seeder (seed.js) still builds innings objects directly — it is the
// stand-in for the production replay and is meant to be deleted when the real
// event stream lands. Until then, resuming a seeded match converts its ball
// log back into events so the live scorer runs on one representation only.
// Batter and bowler changes are inferred from each ball's stamped striker and
// bowler, which is exactly the information a delivery record carries.
function eventsFromInnings(i){
  if(!i) return [];
  const ctx={ flagFor: k => INT_TEAMS[k]?.flag };
  const evs=[inningsStart({battingTeam:i.battingTeam,bowlingTeam:i.bowlingTeam,
    squad:i.squad,bowlingSquad:i.bowlingSquad,twelfthMan:i.twelfthMan,
    teamKey:i.teamKey,bowlingTeamKey:i.bowlingTeamKey,overs:i.overs??20})];

  // The openers are the first two batters the seeded innings recorded. Both
  // ends must be named: the scorer refuses to accept a delivery unless it
  // knows the striker AND the non-striker, so losing one here makes the first
  // tap open the batting-order sheet instead of scoring.
  const openers=(i.batsmen||[]).slice(0,2).map(b=>b.id).filter(Boolean);
  if(openers.length===2) evs.push(battersEvent({striker:openers[0],nonStriker:openers[1]}));

  for(const b of (i.ballLog||[])){
    // Ask the replay who is on strike rather than tracking it here — strike
    // rotation is its rule, and a second copy of that rule is exactly the
    // duplication this whole refactor removed. The repeated fold is O(n²) over
    // one innings, which is nothing for ~120 deliveries and runs once, on resume.
    const st=deriveInnings(evs, ctx);
    const s=b.strikerId??b.striker??null, bw=b.bowlerId??b.bowler??null;
    // A striker who is neither of the current pair is a new arrival.
    if(s&&s!==st.striker&&s!==st.nonStriker) evs.push(battersEvent({striker:s}));
    // Replay clears the bowler at the end of each over, so this re-announces
    // them exactly when a real over change would.
    if(bw&&bw!==st.bowler) evs.push(bowlerEvent({bowler:bw}));
    // The crease this ball was bowled to, stamped like any delivery the pad
    // records (crease() in the engine), after the arrivals above.
    const at=deriveInnings(evs, ctx);
    evs.push(ballEvent({type:b.type,value:b.value,shot:b.shot,seg:b.seg,zone:b.zone,
      bowlerApproach:b.bowlerApproach,dismissal:b.dismissal,fielder:b.fielder,
      striker:at.striker??null,nonStriker:at.nonStriker??null,bowler:at.bowler??null}));
  }
  return evs;
}

/**
 * The squads for a fixture, from the server: each end's side as its coach
 * named it (`match_squad`, where the age and registration triggers live),
 * else what that end always had — the home team's roster, the away side
 * nobody. scorer/side.js chooses; this only reads.
 *
 * The named side is the `match_squad` read, governed by player.profile.read:
 * the capability the scorer role holds for exactly this (policy roles.mjs,
 * "a scorer who cannot read the squad cannot name a striker"), and the read
 * leaves withdrawn rows out. An away side's rows anchor at the away school,
 * so they come back only where the scorer may read that school's squad.
 *
 * Returns null rather than throwing when there is no server: a scorer with a
 * fixture and no roster still has to be able to score, naming players as they
 * come in. Refusing to open the pad because a lookup failed would strand them
 * at the moment play starts. Each read fails on its own — a roster with no
 * sheet is still a roster, and the pad says which it got.
 */
async function liveSides(cfg) {
  if (!cfg?.matchId || !signedIn()) return null;
  const [players, squad] = await Promise.all([
    api("/api/read/players", { timeoutMs: PAD_TIMEOUT_MS }).then((r) => r.rows ?? null, () => null),
    api(`/api/read/match_squad?matchId=${encodeURIComponent(cfg.matchId)}`, { timeoutMs: PAD_TIMEOUT_MS }).then((r) => r.rows ?? null, () => null),
  ]);
  // SCORER_MISSING D1: the away pen reads his own school's players, never the host's: the home team's roster
  // is the host's alone, so another school's boys are never offered as the home side (the host's eleven then
  // comes from the check book's list, below).
  const hosts = cfg.schoolId && players ? players.filter((p) => !p.school_id || p.school_id === cfg.schoolId) : players;
  const sides = sidesFor({ players: hosts?.length || !cfg.schoolId ? hosts : null, squad, teamCode: cfg.teamCode ?? null });
  for (const end of /** @type {const} */ (["home", "away"])) sides[end].keepers = keepersOf(squad, players, end);
  // SECOND_SCORER §9 A3: an end with no side this pad can read takes the
  // check book's list, where the switch is on for the fixture, so the pen
  // and the check book pick from one list. Refused (the switch off), the pad
  // is as it was.
  if (!sides.away.squad || !sides.home.squad) {
    const cs = await checkSides(cfg);
    if (cs?.away.squad && !sides.away.squad) sides.away = cs.away;
    if (cs?.home.squad && !sides.home.squad) sides.home = cs.home;
  }
  return sides;
}

/**
 * The check book's sides (SECOND_SCORER §2.3, Kameel Q2): both elevens as
 * their coaches named them, from the server's one list for both pads
 * (GET /check-book/sides, logged), in sidesFor()'s shape. An end with no
 * named side is typed as it comes in. Null with no answer.
 */
async function checkSides(cfg) {
  if (!cfg?.matchId || !signedIn()) return null;
  try {
    const r = await checkBookSides(cfg.matchId);
    const end = (list) => (list?.length ? { squad: list.map((p) => ({ id: p.id, name: p.name, batHand: p.batHand === "L" ? "L" : "R" })),
      source: "named", team: true, twelfth: null } : { squad: null, source: null, team: false });
    return { home: end(r?.home), away: end(r?.away) };
  } catch {
    return null;
  }
}

/**
 * What the pad keeps of the sides read (sidesFor): each end's source, the
 * home roster's reach, each named side's twelfth man and who keeps. Not the squads:
 * those are in the log, on innings_start.
 * @param {ReturnType<typeof sidesFor>} sides
 */
const sideSourceOf = (sides) => ({ home: sides.home.source, away: sides.away.source, team: sides.home.team,
  twelfth: { home: sides.home.twelfth ?? null, away: sides.away.twelfth ?? null },
  keepers: { home: sides.home.keepers ?? [], away: sides.away.keepers ?? [] } });

/**
 * The fixture's own row, read fresh: the toss as the server recorded it
 * (SCRBRD-067; tossFromRow), and what its coach asked for (db/170).
 *
 * Read through the fixture list the Match Centre already reads —
 * GET /api/read/matches, under fixture.read, whose rows carry toss_won_by,
 * toss_decision and the server's own bats_first (read-api.mjs) — rather than
 * a new endpoint: the scorer holds fixture.read over any match it may score,
 * and a second read of the same row would be a second policy to keep in step.
 *
 * No toss in the row (or no row) is not "the home side": the pad then asks
 * (TossSheet): the innings it opens can be undone only until a ball is bowled.
 *
 * The same row carries what its coach asked the pad to declare (db/170's
 * capture_profile; Pro mode is "full"). Null when there is no session, no
 * server, or the read failed or timed out; tossFromRow(null) is no toss.
 *
 * Fresh because the request may change after the scorer's screen loaded its
 * list (review S4, 20 Nov): a coach who turns Pro mode on at 09:30 for a
 * screen opened at 09:00 must reach the toss at 09:45, or the pad declares
 * quick and the fixture's request is then fixed at full beside an innings
 * that never asked it.
 */
async function liveFixtureRow(cfg, timeoutMs = 10000) {
  if (!cfg?.matchId || !signedIn()) return null;
  try {
    const { rows } = await api("/api/read/matches", { timeoutMs });
    return rows.find((r) => r.id === cfg.matchId) ?? null;
  } catch {
    return null;
  }
}

/** What a fresh row asks, or what was known before when there is no row. */
const askedOf = (row, known) => (row ? (row.capture_profile ?? null) : (known ?? null));

/**
 * The server's log for a fixture, as events — or null when there is no
 * session or no answer. SCRBRD-075.
 *
 * A device opening a live fixture it has nothing saved for used to write a
 * first-innings innings_start of its own, under a new id — the incoming side
 * of a handover included, whose outbox then sent it after the takeover: the
 * server's log gained a second start, and the pad's board read 0/0 with
 * nobody in while the server's was the outgoing scorer's innings. If the
 * server has a log, it is THE log, and the pad replays it; only a fixture the
 * server has nothing for is started here. (With no signal the pad cannot ask,
 * so it starts one — and the comparison before its first claim finds out,
 * packages/sync attach.mjs, before anything is sent.)
 */
async function liveLog(cfg) {
  if (!cfg?.matchId || !signedIn()) return null;
  try {
    const r = await api(`/api/matches/${cfg.matchId}/events`, { timeoutMs: PAD_TIMEOUT_MS });
    return (r?.events ?? []).map(fromRow);
  } catch {
    return null;
  }
}

/**
 * How the server folds this fixture (SCRBRD-113/114): the `fold` of the
 * events read — its start and format, and the match's playing conditions
 * with their hash — without the log (no event after the largest seq there
 * can be). Null with no session or no answer; the pad then folds by what it
 * saved, or by the fixture's format as before.
 */
async function liveFold(cfg) {
  if (!cfg?.matchId || !signedIn()) return null;
  try {
    const r = await api(`/api/matches/${cfg.matchId}/events?since=2147483647`, { timeoutMs: PAD_TIMEOUT_MS });
    return r?.fold ?? null;
  } catch {
    return null;
  }
}

/*
 * The toss the scorer answers on the pad (SCRBRD-067) is recorded, not only
 * used: the server derives the innings order and the result from it, and a
 * second device opening this fixture reads it instead of asking again. It
 * used to be POSTed once, best effort, the moment it was answered, and with
 * no signal it was simply lost (SCRBRD-075). It is now queued in the outbox,
 * on disk, and is the first thing the outbox sends — before the innings_start,
 * since the server freezes the toss once the match has any event — and it is
 * compared with whatever toss the server already has before it is written
 * (lib/sync.js settleToss, packages/sync tossDecision).
 */

/**
 * Has this over left the phone yet?
 *
 * The single most useful thing a scorer can know, and the artifact showed none
 * of it. It matters most at the two moments where being wrong is expensive:
 * before handing the phone to someone else (a handover with unsynced balls is
 * refused, and the scorer should understand why), and at the end of a match on
 * a ground with no signal, where walking away is how an innings is lost.
 *
 * "Saved" and "sent" are deliberately different words. Saved means the log is
 * on this device and a reload will not lose it. Sent means the rest of the
 * school can see it. A scorer offline all afternoon is fully saved and not at
 * all sent, and telling them "saved" alone would be true and misleading.
 */
function SyncPill({ sync, storage, onOpenHeld, onOpenWait=null }) {
  const S = {
    synced:  { dot: D.emerald, label: "Sent",   title: "Every ball is on the server" },
    // The server refused these, or already holds a different event under the
    // same id (db/36). It wrote nothing, so they are on this device only and
    // will not be resent; a person has to look. Named, not folded into
    // "Sent": a refused ball the board still shows is exactly the
    // disagreement a scorer must be told about.
    held:    { dot: D.rose, label: `Refused ${sync.held}`,
               title: `The server did not accept ${sync.held === 1 ? "one event" : `${sync.held} events`}${sync.heldReason ? ` — ${REFUSAL_TEXT[sync.heldReason] ?? sync.heldReason}` : ""}. They are kept on this device.` },
    // The server took these into quarantine, not into its log: sent under a
    // token this device no longer held. They used to leave the queue and the
    // pill said "Sent" — true of the request, false of the scorebook.
    // On a closed match (27 Nov 2026) the count says what it means there:
    // balls tapped after the match closed, not recorded, with the lead.
    quarantined: sync.closed
      ? { dot: D.rose, label: closedWords(sync.closed, sync.rejected).pill, title: closedWords(sync.closed, sync.rejected).review }
      : { dot: D.rose, label: `For review ${sync.rejected}`,
               title: `The server held ${sync.rejected === 1 ? "one event" : `${sync.rejected} events`} for a supervisor to review. They are not in the scorebook.` },
    syncing: { dot: D.amber, label: `Sending ${sync.pending}`, title: "Balls still on their way" },
    // The last send got no answer (18 Nov 2026: it read "Held N", and "held"
    // means refused everywhere else on the pad).
    waiting: { dot: D.amber, label: `No signal · ${sync.pending} to send`, title: "No connection — balls are saved and will send when there is one" },
    local:   sync.reason === "handed_over"
      ? { dot: D.sky, label: "Handed over", title: "You gave the scoring token to someone else" }
      // db/171: the scorer's end screen put the pen down, everything sent.
      : sync.reason === "released"
      ? { dot: D.sky, label: "All sent · pen down", title: "Everything is sent. The result can be confirmed now." }
      : sync.reason === "handover_pending" || sync.reason === "verifying"
      ? { dot: D.amber, label: "Handover pending", title: "Someone has armed a handover — use Take over to claim it" }
      // db/33 (SCRBRD-034): the result is declared and the database refuses
      // every claim. Not "On device (match_complete)": the scorer should
      // know retrying will not help and where a correction goes instead.
      : sync.reason === "match_complete"
      ? { dot: D.sky, label: "Match complete", title: refusalWords("match_complete") }
      // db/132: a match called off takes no more balls either.
      : sync.reason === "match_abandoned"
      ? { dot: D.sky, label: "Match called off", title: refusalWords("match_abandoned") }
      // SCRBRD-078 option B: the phone's resume credential has ended; the
      // banner says why and offers the sign-in.
      : sync.reason === "pad_ended"
      ? { dot: D.rose, label: sync.pending ? `Saved on this phone · ${sync.pending} to send` : "Scoring ended",
          title: "Scoring ended for today on this phone — sign in to continue" }
      // The state line's words (DESIGN_DIRECTION §4, SCRBRD-078).
      : sync.pending
      ? { dot: D.textMuted, label: `Saved on this phone · ${sync.pending} to send`, title: `Saved here only (${sync.reason ?? "no server"})` }
      : { dot: D.textMuted, label: "On device", title: `Saved here only (${sync.reason ?? "no server"})` },
    offline: { dot: D.textMuted, label: "On device", title: "Saved here only" },
  }[sync.state] ?? { dot: D.textMuted, label: "On device", title: "Saved here only" };

  // The state in one line, in the title bar (DESIGN_DIRECTION §4): the word and
  // the count. The words are SCRBRD-078's, unchanged.
  const pill = (props, held = false) => (
    <span {...props} className="pad-title-line" style={{display:"inline-flex",alignItems:"baseline",gap:"5px",color:T.content.primary,fontWeight:600,
      ...(held?{textDecoration:"underline",textUnderlineOffset:"3px"}:{})}}>
      <span aria-hidden="true" style={{width:"8px",height:"8px",borderRadius:"50%",background:S.dot,flexShrink:0}}/>
      <span>{S.label}</span>
    </span>
  );
  // Held events wait on a person, so the pill that names them is also the
  // way to them (SCRBRD-070): a count with nothing behind it was the gap. So
  // is the way to the words behind balls that wait for a signal.
  const open=sync.state==="held"&&onOpenHeld?{on:onOpenHeld,id:"held-open",more:"Tap to see them.",say:"Open the list."}
    :onOpenWait?{on:onOpenWait,id:"wait-open",more:"Tap to read more.",say:"Read more."}:null;
  if(open)return (
    <button type="button" onClick={open.on} className="pressBtn" data-testid={open.id}
      title={`${S.title} ${open.more}`}
      aria-label={`Sync status: ${S.label}. ${S.title} ${open.say}`}
      // Tapped at 44: the sides' names above it are the target's too, so the bar's height is not.
      style={{display:"inline-flex",alignItems:"flex-end",minHeight:"44px",minWidth:"44px",maxWidth:"100%",boxSizing:"border-box",margin:"-23px 0 -5px",padding:"0 0 5px",
        background:"none",border:"none",textAlign:"left",cursor:"pointer"}}>
      {pill({}, true)}
    </button>
  );
  return pill({ title: `${S.title}${storage ? ` · ${storage}` : ""}`, "aria-label": `Sync status: ${S.label}. ${S.title}` });
}

/* ═══════════════════════════════════════════════════════
   MAIN APP
═══════════════════════════════════════════════════════ */
// `onSignIn` is the shell's way to its sign-in page and back to this pad
// (App.jsx): a live pad that is signed out says so and offers it (SCRBRD-078).
// `onExit` is the way back to the shell (App.jsx): the first thing in the
// pad's title bar, and a floating key on the setup and result screens.
// `padEntry` is where the scorer's home opened the pad (views/ScorerHomeView.jsx):
// `{start:"pilot"}` the Practice/Pilot Match setup at its first step, the one
// quick-start there is; `{resume:id}` a Pilot or Practice Match this phone
// holds, as the start screen's own Resume opens it. Read once, on mount.
// `padEntry.homeOnly` (an account with no school, Q3: App.jsx): the pad is a
// Practice or Pilot Match's and nothing else. Its start screen, with a
// fixture's or the demonstration's matches, is never drawn; every way back to
// it is the way home instead. `onJoinSchool`, given only then, is offered on
// a decided result, never during play (§2.5 step 6).
// `onWatch(matchId)`: the shell's Match Centre on this match ("Watch the score", redesign slice 13).
// `backTo`: the words of the way back, the menu's word for where the scorer came from ("Today", "Matches"; slice 12b).
// A pad with a server behind it: a real fixture, opened from the Match
// Centre or restored after a reload (App.jsx puts `live` on its cfg). The
// demo's seeded fixtures and a match started on the setup screen have none.
const isLiveFixture=(cfg)=>cfg?.live===true&&!!cfg?.matchId&&!isPracticeId(cfg.matchId);
function SCRBRD({resume,onSignIn,onExit,onWatch=null,role=null,onPracticeActive=null,padEntry=null,onJoinSchool=null,backTo=null,onKeepCheckBook=null,onStartAgain=null}={}){
  // The demo (/app/demo, demo/index.jsx): a match under way with no id, so
  // nothing is saved, queued or sent, and never the start screen, which reads
  // this phone's matches and asks the server. `onStartAgain` puts it back.
  const demo=resume?.cfg?.demo===true;
  const homeOnly=padEntry?.homeOnly===true;
  // A live fixture opens on its own "Opening … v …" (padOpening.jsx) while
  // hydration reads it, never on the start screen's practice and
  // demonstration (audit slice 2); hydration moves it to "match".
  const[screen,setScreen]=useState(demo||isLiveFixture(resume?.cfg)?"opening":homeOnly&&padEntry?.start==="pilot"?"practice":"setup");
  // The live fixture's reading threw (not a read that found no signal: each of
  // those already answers null and the pad opens). Try again re-runs it.
  const[openFailed,setOpenFailed]=useState(false);
  const[openTry,setOpenTry]=useState(0);
  const[match,setMatch]=useState(null);
  // A Practice Match (lib/practice.js): the record kept beside its ball log, the
  // one the start screen offers to resume, and whether the pad is on one.
  // `practiceMode` is read by everything that would otherwise reach a server.
  const[practice,setPractice]=useState(null);
  const[practiceOffer,setPracticeOffer]=useState(null);
  const practiceMode=!!match?.practice;
  // A Pilot Match (lib/pilot.js, PILOT_MATCH_PHASE2): a practice match with
  // phase 2 on. Everything practiceMode keeps off stays off; its own outbox
  // (lib/sync.js PadSync, pilot mode) is the one thing it adds.
  const pilotMode=practiceMode&&!!match?.pilot&&isPilotId(match?.matchId);
  // The record, for the pad's sync hooks, which run outside a render.
  const practiceRef=useRef(null);
  practiceRef.current=practice;
  // The record's writes, one after another: each reads the record and writes
  // it back whole, so two at once (the end of the match and a Pilot Match's
  // call-off, in the same tap; the sync hooks' `created` and `namesPut`)
  // would each drop the other's field. A write that does not save is noted
  // (lib/pilot.js noteWriteFailed) for the scorer's home's P0 card, never
  // lost without a word (review S3); the next one that saves clears it.
  const recordChainRef=useRef(Promise.resolve(null));
  const recordWrite=(id,what,fn)=>{
    const p=recordChainRef.current.then(fn).catch(()=>null).then((r)=>{
      if(id&&isPilotId(id)){if(r)clearWriteFailed(id);else noteWriteFailed(id,what);}
      return r;
    });
    recordChainRef.current=p;
    return p;
  };
  // The call-off as tapped, for the result screen, whether or not its record saved (S3).
  const[callOffHere,setCallOffHere]=useState(null);
  // The call-off in force: the record's, or the one tapped here whose save has not landed (S3).
  // A called-off Pilot Match is over (re-check 1): its result screen, and no more scoring.
  const callOffNow=practice?.pilot?.callOff??callOffHere;
  // Phase 2, as the server last said (pilotStatus): whether the setup offers
  // "Send live to SCRBRD", and the start screen My Pilot Matches.
  const[pilotNow,setPilotNow]=useState(null);
  const[pilotHere,setPilotHere]=useState(0);
  // ── The event log is the state ──────────────────────────
  // One log per innings. Everything the UI renders — score, scorecard, wagon
  // wheel, worm, partnerships, fall of wickets — is a fold over these, so
  // there is no second copy of the score to drift out of step with them.
  const[events,setEvents]=useState([[],[]]);
  const[curIn,setCurIn]=useState(0);
  // Undo of an innings' closing (takeBackClose): the result confirmed from
  // this phone, the pen being asked for, and what it answered.
  const[resultSent,setResultSent]=useState(false);
  const[takingBack,setTakingBack]=useState(false);
  const[takeBackSaid,setTakeBackSaid]=useState(null);
  const[modal,setModal]=useState(null);
  const[modalCtx,setModalCtx]=useState({});
  // Where the scorer tried to record a ball past the over's end: a tap on the
  // pad while it waits for the next over's bowler (guardReady), kept as the
  // innings and its legal balls then. Only there does the "N balls in this
  // over?" cause (likelyCause, next_bowler) answer him — it asks whether he
  // miscounted the over he is trying to extend. It was shown once the new-over
  // sheet had been opened at all, and the over's own end opens that sheet by
  // itself: a scorer who closed it, or a pad handed over at the end of an
  // over, was asked about an eighth ball nobody had tried to record (the
  // interface review of 11 Nov 2026, from the rehearsal's opened pad). Now
  // a pad that has not been asked for that ball says only that nobody is bowling.
  const[pastOverAt,setPastOverAt]=useState(null);
  const[activeTab,setActiveTab]=useState("score");
  // A change of the pad's view (Score, Cards, Analysis, History) moves focus to
  // the pad's <main>, so the next Tab lands on the new view's first control
  // instead of back on the tab key that was pressed. Only a CHANGE of the tab —
  // a person's choice — does it: never the first render, and never a refresh
  // of the score or the sync state, which do not touch activeTab.
  const padMainRef=useRef(null);
  const pinLayoutRef=usePinnedBoard(), titleRow=useTitleRow();
  const tabWas=useRef(activeTab);
  useEffect(()=>{
    if(tabWas.current===activeTab)return;
    tabWas.current=activeTab;
    padMainRef.current?.focus({preventScroll:true});
  },[activeTab]);
  const[selSeg,setSelSeg]=useState(null);
  // Hub state — replaces modal-based shot/field flow
  const[hubApproach,setHubApproach]=useState(null);
  const[selShot,setSelShot]=useState(null);
  const[scoringCtx,setScoringCtx]=useState(null);
  // The moment on the board (a four, a six, a wicket, a milestone): config
  // object {label,sub,...} | null. A flash on the pad's board only, for
  // FLASH_MS (pad.jsx BoardFlash) — never an overlay over the keys.
  const[eventOverlay,setEventOverlay]=useState(null);
  // Its words, for a screen reader: kept after the flash has gone, so the
  // polite live region has something to say when it gets round to it. Set
  // ONCE per ball, every moment the ball played in one line (ballWords), not
  // rewritten as each flash plays: a reader that announces only the latest
  // text would lose all but the last (Recognition R2 review, S2).
  const[moment,setMoment]=useState("");
  // Who a change of ends put on strike, for a screen reader; the ball's own line stays the ball's.
  const[strikeSaid,setStrikeSaid]=useState("");
  // Milestone queue — the board shows one at a time
  const milestoneQRef=useRef([]);
  const playMoment=(cfg)=>setEventOverlay(cfg);
  /** A ball's moments, in order (momentQueue): the first on the board, the
   *  rest queued behind it, all of them said once. */
  const playBall=(q)=>{
    if(!q.length)return;
    milestoneQRef.current=q.slice(1);
    setEventOverlay(q[0]);
    // While the pad says each ball aloud (SCRBRD-043) the four or the wicket is
    // already said: only a milestone, which it never says, is left for here.
    if(talk.talking)q=q.filter(c=>c.isMilestone);
    setMoment(ballWords(q));
  };
  /** No moment left to play or to say: an undone ball's (S1). */
  const dropMoments=()=>{
    milestoneQRef.current=[];
    setEventOverlay(null);
    setMoment("");
  };
  // Free hit: true after a height/front-foot no-ball
  // The free-hit banner the scorer tapped away, by how many balls the innings had: the next ball asks the fold again.
  const[freeHitSeen,setFreeHitSeen]=useState(null);
  // Undo truncates the event log; there is no snapshot stack to keep.
  // Drag-to-reorder cards
  const[cardOrder,setCardOrder]=useState(["scoring","partnership","commentary"]);
  const cardDragRef=useRef(null);
  const waitRef=useRef(/** @type {any} */(null));   // the words behind "No signal · 3 to send", for its sheet
  const[fieldView,setFieldView]=useState("wagon");
  const[hidden,setHidden]=useState(new Set());
  const scoreKeyRef=useRef(0);
  const [uiMode,setUiMode]=useState("focus"); // focus = the pad (three phases, or Basic Scoring) · pro = full shot capture
  // Basic Scoring, chosen on the pad's menu for one innings: {innings, basic}.
  // Unchosen, the pad follows the innings' declaration (see `basic` below).
  const [basicChoice,setBasicChoice]=useState(null);
  // ── Identity of this device, and what the server has seen ──
  // Both are refs rather than state: they are read while appending an event
  // and must never trigger a re-render of the scoring pad mid-tap.
  const deviceIdRef = useRef(demo ? "demo" : deviceId());
  const matchIdRef = useRef(null);
  // A pad with a server behind it (isLiveFixture, above). The demo's seeded
  // fixtures and a match started on the setup screen have none, and nothing
  // of theirs is ever queued.
  const fixtureLive = isLiveFixture(resume?.cfg);
  // A Pilot Match has a server behind it too (its own routes): the outbox
  // opens for it as for a fixture. Never a practice id (pilotMode asks).
  const live = fixtureLive || pilotMode;
  // SECOND_SCORER (db/183): this pad keeps the match's CHECK BOOK, not its
  // pen. Its own outbox (lib/checkBook.js), its own saved log (`check-<id>`),
  // both elevens from the check book's sides read, and no other-phone screen:
  // it never claims, takes over or hands over. Fixed for the life of the pad.
  const checkBook = fixtureLive && resume?.cfg?.checkBook === true;
  const saveIdOf = (id) => (checkBook && id ? `check-${id}` : id);
  // Who opened it: a person, from the Match Centre ("open"), or the session
  // restore after a reload ("restore"), which never takes a match another
  // device has claimed since this one held it (packages/sync attach.mjs).
  const intent = resume?.cfg?.restored ? "restore" : "open";
  // Redesign slice 13 (DESIGN_DIRECTION §3.4 Flow E): a fixture opened on this
  // phone with nothing of it saved here, and who holds its scoring as the
  // match_duties read says (scorer/otherPhone.jsx readHolder). With another
  // phone holding it, the pad opens on one screen saying so, in place of the
  // toss sheet and the keys (lib/otherPhone.js showOtherPhone).
  const[freshOpen,setFreshOpen]=useState(false);
  const[holder,setHolder]=useState(null);
  const[checkingHolder,setCheckingHolder]=useState(false);
  const[holderSilent,setHolderSilent]=useState(false);   // the last look had no answer: what is on the screen is the one before it
  // This pad's connection to the server (lib/sync.js PadSync): the outbox,
  // open from the moment the pad is — UNATTACHED until this device holds the
  // token (SCRBRD-078) — and everything the pad needs to say about it. Undo
  // asks its engine what has left the device (undoOnPad); there is no second
  // copy of that answer here.
  const syncRef = useRef(null);
  // Undo withdrawals not yet on disk (SCRBRD-074), each resolving true once
  // its event is out of the stored outbox, or false when it could not be
  // taken out and is being put back in the log. A save of the log waits for
  // every one of them (the persist effect below).
  const withdrawalsRef = useRef(new Set());
  // What PadSync last said (its status()): the pill and the banner read it.
  const [padStatus, setPadStatus] = useState(null);
  // Bumped once the outbox is open, so the log-watching effect offers it
  // the log it already has.
  const [outboxReady, setOutboxReady] = useState(0);
  // Bumped when a finished match's outbox is cleared (SCRBRD-079), so the
  // log is saved again with what the server had.
  const [outboxCleared, setOutboxCleared] = useState(0);
  // The pad's log as it stands, for code that runs outside a render: the
  // comparison before a claim reads it (attach.mjs), and it must see what
  // hydration loaded, not the empty log of the first render.
  const eventsRef = useRef([[], []]);
  // Ids this pad minted since it opened. While no token is held an event
  // may be cut by undo only if it is one of these: nothing is sent while
  // unattached, so they have certainly never left the device — while an
  // event from an earlier session may have (SCRBRD-079: queued before the
  // markers existed), and gets a void.
  const mintedRef = useRef(new Set());
  // Ids the server is known to have that the outbox need never be offered:
  // a log taken from the server (SCRBRD-075), and the part of a finished
  // match's log saved as sent when its outbox was cleared (SCRBRD-079).
  const serverKnownRef = useRef(new Set());
  // The first of those, taken at hydration before the outbox was open: marked
  // sent on disk once it is, so no later session queues them either. (A
  // cleared match's are not: marking them would put back the storage the
  // clear just removed.)
  const adoptedRef = useRef([]);
  // How many events of each innings were on the server when the outbox was
  // cleared (SCRBRD-079), saved with the log so a reload does not queue a
  // finished match again.
  const serverHasRef = useRef(null);
  // SCORER_MISSING D3: a late check book's start, saved with its log (lib/checkBook.js
  // checkFromOf): where it joined, and how many of each innings' events are the log's.
  const checkFromRef = useRef(null);
  // A toss answered before the outbox opened; queued as soon as it does.
  const pendingTossRef = useRef(null);
  // Resolves when hydration has put the saved (or server's) log on the pad;
  // nothing is compared or offered before.
  const hydration = useRef(null);
  if (!hydration.current) { let done; hydration.current = { promise: new Promise((r) => { done = r; }), done: () => done() }; }
  // A live fixture's first innings (SCRBRD-067): the home side's roster as
  // the server gave it, and the toss — read at hydration, or answered on the
  // pad. Refs, like the two above: read when the innings opens, never drawn.
  const homeSquadRef = useRef(null);
  // The away side's, only where its coach named one the scorer may read.
  const awaySquadRef = useRef(null);
  // How many of each side the server gave the pad, for the set-up's second
  // step, read and not asked (redesign slice 21): drawn, so state, not a ref.
  const [sideCounts, setSideCounts] = useState(null);
  const tossRef = useRef(null);
  // The answers taken back with the first innings' opening (25 Dec 2026): the
  // one the sheet opens on, and those the new one is given in place of.
  const tossBackRef = useRef([]);
  // Where each end's squad came from (scorer/side.js), for the one line the
  // openers' and opening bowler's sheets say it in, and for whether a name
  // may be typed in at that end (mayType); with each named side's twelfth
  // man, for the wicket sheet. Null: nothing was read. Saved with the log, so
  // a reload — with no signal to read the side again — still knows it.
  const [sideSource, setSideSourceState] = useState(null);
  const sideSourceRef = useRef(null);
  const setSideSource = (v) => { sideSourceRef.current = v; setSideSourceState(v); };
  // What an end's list is (Law 13.4; events.mjs SideList): the side its coach
  // named, or a roster, or nothing, which says nothing about how many came.
  const listOfEnd = (end) => (sideSourceRef.current?.[end] === "named" ? "named" : "listed");
  // The sides read again, for a log the pad did not open itself: only where
  // each came from is taken — the squads are the log's.
  const learnSides = (cfg, gone) => {
    liveSides(cfg).then((sides) => { if (sides && !gone()) setSideSource(sideSourceOf(sides)); }, () => {});
  };


  // ── Derivation ──────────────────────────────────────────
  // The whole match, folded at once (deriveInningsList, through foldPad):
  // five penalty runs to the fielding side belong in THEIR innings — the one
  // they last batted, or the next, which opens on them (SCRBRD-094) — and a
  // fold of one innings cannot see an award made in another. Folded one
  // innings at a time, an innings that opened on an award had its seal
  // refused (figures_moved) and a chase its target stamped short. With no
  // such award in the log, every innings is exactly what deriveInnings gave.
  const scoringCtxRef = useRef({ flagFor: k => INT_TEAMS[k]?.flag });
  // The match's playing conditions (SCRBRD-114): the play part of its
  // document and its hash go into the fold's context (conditions.mjs reads
  // them: the free hit, an innings_start with no overs); the rest is for the
  // pad's words. `foldRef` is what the server said, kept with the match on
  // disk; `ctxVersion` re-folds when it changes.
  const foldRef = useRef(null);
  const [conditionsInfo, setConditionsInfo] = useState(null);
  const [ctxVersion, setCtxVersion] = useState(0);
  const applyFold = (fold) => {
    if (!fold || typeof fold !== "object") return;
    foldRef.current = fold;
    const next = { ...scoringCtxRef.current };
    if (fold.conditions && typeof fold.conditions === "object") {
      next.conditions = fold.conditions; next.conditionsHash = fold.conditionsHash ?? null;
    } else { delete next.conditions; next.conditionsHash = null; }
    scoringCtxRef.current = next;
    setConditionsInfo(fold.conditions ? { conditions: fold.conditions, sources: fold.conditionsSources ?? null,
      title: fold.conditionsTitle ?? null, version: fold.conditionsVersion ?? null, fixed: fold.conditionsFixed === true } : null);
    setCtxVersion((v) => v + 1);
  };
  const innings = useMemo(
    () => foldPad(events, scoringCtxRef.current),
    // ctxVersion: the context changed under the same log (the conditions read).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, ctxVersion],
  );
  // What the charts draw, from that fold and this log (chartData.js, GA-I05).
  const chartProj = useMemo(() => projectMatch(innings, { events, overs: match?.overs }), [innings, events, match?.overs]);
  eventsRef.current = events;
  // The talking pad (SCRBRD-043): says what the book holds after each thing the
  // scorer records. Every log the scorer's own act makes goes through
  // talk.own(); one read from disk or taken from the server does not, and is
  // never spoken for.
  const talk = useTalkingPad({ events, innings, off: demo });

  // What the pill says, from what PadSync last said. `local` is a pad that
  // holds no token — with no signal, signed out, refused, or handed over;
  // the banner says which, in words (SyncBanner).
  const sync = useMemo(() => {
    const st = padStatus;
    if (!st) return { state: "offline", pending: 0, held: 0, heldList: [], reason: null };
    const base = { pending: st.pending, held: st.held, heldReason: st.heldReason, heldList: st.heldList,
                   rejected: st.rejected, reason: st.reason, closed: closedReason(st) };
    return { ...base,
      state: st.held ? "held"
        : st.rejected ? "quarantined"
        // The resume credential ended mid-send (SCRBRD-078): nothing more
        // goes from here until a sign-in, attached or not.
        : st.reason === "pad_ended" ? "local"
        : !st.attached ? "local"
        : st.pending === 0 && !st.tossPending ? "synced"
        // The last send got no answer: waiting, whatever navigator.onLine
        // says (it is true on a signal that reaches nothing).
        : st.online && st.reason !== "unreachable" ? "syncing" : "waiting" };
  }, [padStatus]);
  const attached = !!padStatus?.attached;
  // ── SCRBRD-130 R2: the server's DLS calculator, for the rain sheets ──
  // Asked only of a live, attached pad whose every event has reached the
  // server (else it would calculate on a log behind this one); otherwise
  // the sheets say why there is none, and work without it (D6).
  const dlsWhy = !live || !attached || !signedIn() || padStatus?.online === false || sync.state === "waiting" ? "offline"
    : sync.state !== "synced" ? "unsynced" : null;
  const dlsMatchId = fixtureLive ? resume.cfg.matchId : null;
  const proposeDls = useMemo(() => (dlsWhy || !dlsMatchId ? null
    : (/** @type {string} */ q) => api(`/api/matches/${dlsMatchId}/dls?${q}`, { timeoutMs: 6000 })), [dlsWhy, dlsMatchId]);
  // ── end SCRBRD-130 R2 ──
  // Locked while a handover is waiting on this device (SCORING_HANDOVER_SPEC
  // §4 step 2): the way in is the code, and the log is the one it brings.
  const padLock = live && !attached && (padStatus?.reason === "handover_pending" || padStatus?.reason === "verifying");
  const padLockRef = useRef(false);
  padLockRef.current = padLock;
  // Slice 13 (Flow E): another phone holds this match and this one holds
  // nothing of it, so the pad opens on who is scoring, the handover code and
  // the score, not the toss sheet and the keys. Gone the moment this phone
  // holds the token (the code's take-over), or the server says anything else.
  // Once this phone has held the token, the match is partly its own: whatever
  // happens after (a handover, a take-over, two logs), the pad and its banner
  // say it, never this screen.
  const [heldHere, setHeldHere] = useState(false);
  useEffect(() => { if (padStatus?.attached) { setHeldHere(true); if (matchIdRef.current) keepHolder(matchIdRef.current, null); } }, [padStatus?.attached]);
  const otherPhone = fixtureLive && !checkBook && screen === "match" && showOtherPhone({ fresh: freshOpen && !heldHere, holder, status: padStatus });
  // "Check again": the banner's own Try again (a plain claim, never a take-over), and the read again.
  const checkHolder = async () => {
    setCheckingHolder(true);
    try { await Promise.all([syncRef.current?.attach("open"), readHolder(matchIdRef.current).then((h)=>{setHolderSilent(h===undefined);if(h!==undefined)setHolder(h);})]); }
    finally { setCheckingHolder(false); }
  };
  // A Pilot Match called off takes no more events (re-check 1): the seal it rests on is the last.
  const calledOffRef = useRef(false);
  calledOffRef.current = pilotMode && !!callOffNow;
  // A fixture called off or complete (27 Nov 2026): the server said so when
  // the pad claimed it (PadSync.attach, as it opens) or refused its lease.
  // The keys go off and nothing more is recorded: a tap the server would only
  // set aside for the lead is not taken (padClosed.jsx).
  const closed = live ? closedReason(padStatus, { pilotCalledOff: pilotMode && !!callOffNow }) : null;
  const closedRef = useRef(null);
  closedRef.current = closed;
  // A log a newer phone wrote part of: this pad cannot read all of it, so it records nothing.
  const mustUpdate = useMemo(() => hasUnknownKind(events), [events]);
  const mustUpdateRef = useRef(false);
  mustUpdateRef.current = mustUpdate;

  /**
   * Everything in the log that the outbox does not already answer for goes
   * to it. One path, watching the log, rather than a call inside emit().
   *
   * emit() is not the only writer: the innings and its squad are written
   * during hydration, and a log is taken from the server at a handover. The
   * outbox opens with the pad, unattached (SCRBRD-078), so an event recorded
   * with no signal and no session is on disk in the queue at once, and goes
   * out when the device next holds the token. What the outbox already
   * answers for — queued, held, or put in a request in some session — and
   * what the server is known to have is never offered again.
   *
   * Nothing here is awaited. The queue writes to disk before it considers a
   * ball recorded and sends when there is a connection; the board moves on the
   * tap either way. A throw would be a scoring surface that stopped working
   * because the network did.
   */
  const offeredRef = useRef(new Set());
  useEffect(() => {
    const outbox = syncRef.current?.engine;
    if (!outbox || !hydratedRef.current) return;
    for (const ev of events.flat()) {
      if (!ev?.id || offeredRef.current.has(ev.id)) continue;
      offeredRef.current.add(ev.id);
      if (serverKnownRef.current.has(ev.id) || outbox.isKnown(ev.id)) continue;
      outbox.record(ev).catch(() => {});
    }
  }, [events, outboxReady]);

  /**
   * Append to the current innings' log. This is the only way state changes.
   *
   * Every event is stamped with an id here, and this is the only place that
   * happens. The id is the event's identity everywhere afterwards: the server
   * dedupes retries on it, and a `void` names its target with it. An event
   * without one cannot be undone once it has left the device, so minting it at
   * the single point of append is what keeps that from being possible.
   *
   * A pad waiting on a handover records nothing (SCORING_HANDOVER_SPEC §4
   * step 2: scoring stays locked until the takeover): what it would record is
   * a second log over the one it is about to be handed.
   */
  // `emitAt` names the innings: a super over opens one that the pad has no
  // log for yet (SCRBRD-114 phase 3b), and the pad's log grows to it.
  const emitAt = (at, ...evs) => {
    if (padLockRef.current || calledOffRef.current || closedRef.current || mustUpdateRef.current) return;
    setEvents(prev => {
      const cp = [...prev];
      while (cp.length <= at) cp.push([]);
      const stamped = evs.map(e => ({
        ...e,
        innings: at,
        id: e.id ?? newEventId(deviceIdRef.current, matchIdRef.current ?? "local"),
      }));
      for (const e of stamped) mintedRef.current.add(e.id);
      cp[at] = [...(cp[at] ?? []), ...stamped];
      return talk.own(cp);
    });
  };
  const emit = (...evs) => emitAt(curIn, ...evs);

  /** What the innings WOULD be with these extra events — used to decide what
   *  happens next (over ended? innings ended?) without duplicating the rules.
   *  The match's fold, like `innings`: a chase that opened on five penalty
   *  runs reaches its target with them in. */
  const project = (...evs) => projectPad(events, curIn, evs, scoringCtxRef.current);

  const inn=innings[curIn];
  // The fold's free hit, never a copy: undo and a reload move it as they move the score (SCORING_RULES §6).
  const freeHit=!!inn?.freeHit&&!inn.complete;
  // What the sync banner needs from the pad (P4, P5): each kept event in
  // words, with the innings' names; one of the pad's events by id; and the
  // board as it stood when a take-over note appeared, held while it shows.
  const noteScoreRef=useRef({at:null,score:null});
  const noteAt=padStatus?.takeoverNote?.at??null;
  if(noteAt&&noteScoreRef.current.at!==noteAt&&inn)noteScoreRef.current={at:noteAt,score:`${inn.runs} for ${inn.wickets} after ${fmtOv(inn.balls)} overs`};
  const bannerExtra=useMemo(()=>{
    const find=(id)=>{
      for(const evs of events)for(const e of evs??[])if(e?.id===id)return e;
      const q=syncRef.current?.engine?.pending?.find((p)=>p.idempotencyKey===id);
      return q?{...q.payload,id}:null;
    };
    return {find,describe:(ev)=>describeEvent(ev,innings[ev?.innings??0]??null,find),
      score:noteAt&&noteScoreRef.current.at===noteAt?noteScoreRef.current.score:null};
  },[events,innings,noteAt]);

  // ── Two phones scoring one match (TWO_PHONES R3, slice 1) ─────────
  // This phone's second account: the balls it kept that the match record
  // does not have. Before they are sent, a fork's (its log and the server's
  // came apart); once sent, the ones the server set aside because another
  // device held the pen. The pen's book stands; these are kept and reviewed,
  // never merged. The sheet opens by itself once for each ball it has not
  // shown, and stays until Done.
  const secondAccount=useMemo(()=>{
    const st=padStatus;
    if(!st)return null;
    const mine=st.reconcile?.mine??[];
    if((st.reason==="fork"||st.reason==="fork_settling")&&mine.length){
      return {ids:mine,items:mine.map((id)=>bannerExtra.find(id)??{}),sent:false,
        sending:st.reason==="fork_settling"||!!st.reviewing,error:st.reviewError??null};
    }
    const aside=(st.rejectedList??[]).filter((e)=>e?.reason==="stale_epoch_or_lease");
    if(aside.length)return {ids:aside.map((e)=>e.idempotencyKey),items:aside,sent:true,sending:false,error:null};
    return null;
  },[padStatus,bannerExtra]);
  const secondSeenRef=useRef(new Set());
  const secondShownRef=useRef(null);
  if(secondAccount)secondShownRef.current=secondAccount;
  useEffect(()=>{
    if(!secondAccount||modal)return;
    if(secondAccount.ids.some((id)=>!secondSeenRef.current.has(id)))setModal("secondAccount");
  },[secondAccount,modal]);
  const secondDone=()=>{
    for(const id of secondShownRef.current?.ids??[])secondSeenRef.current.add(id);
    setModal(null);
  };

  // ── The super over (SCRBRD-114 phase 3b) ────────────────
  // May one start now, and if not, why: asked of the engine and of the
  // match's own playing conditions (lib/superOver.js), never guessed here.
  const matchConditions=conditionsOf(scoringCtxRef.current);
  // A Two-Day: two innings a side, all four scored live (Kameel, 28 Oct
  // 2026, the Laws audit F2; twoInnings.js). The break before each match
  // innings after the first: the second and third are no chase, the fourth is.
  const twoInn=twoInningsMatch(matchConditions);
  const breakFor=(i)=>twoInn&&i<3?"nextInnings":"innings2";
  const offer=useMemo(
    ()=>superOverOffer({innings,events,conditions:matchConditions}),
    // The conditions arrive with ctxVersion; the fold with the log.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [innings,events,ctxVersion],
  );
  // A side as a person reads it: its full name ("Westville Boys' High 1XI"),
  // by the Match Centre's rule (sideNames.js). Words only: every event the
  // pad writes keeps the key it always wrote (team1 / team2, the innings'
  // teamKey and battingTeam), so the log, the fold and the server's side
  // matching never see these names.
  const nameSide=useMemo(()=>sideNamer(match),[match]);
  // The title bar on a phone (up to 480px, Kameel 9 Dec 2026) names each side by its code ("HIL 1XI"),
  // as the Match Centre does where there is no room: five lines of school
  // names there push the pad's keys under the pinned board (`pad-sides-*`, ui.jsx).
  // The demonstration's sides have codes too, so its bar is one line on a phone as a school's is.
  const codeSide=useMemo(()=>{const short=sideNamer(match,"short");return (x)=>{const y=short(x);return y===x?INT_TEAMS[x]?.abbr??y:y;};},[match]);
  const shownInnings=useMemo(()=>nameInnings(innings,nameSide),[innings,nameSide]);
  const offerShown=useMemo(
    ()=>shownInnings===innings?offer:superOverOffer({innings:shownInnings,events,conditions:matchConditions}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [offer,shownInnings],
  );
  const soNotes=useMemo(
    ()=>isSuperOver(inn)
      ?eligibilityNotes(innings,curIn,{battingKey:inn.teamKey??inn.battingTeam,bowlingKey:inn.bowlingTeamKey??inn.bowlingTeam})
      :null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [innings,curIn],
  );
  const soNoteWords=soNotes&&(soNotes.batters.size||soNotes.bowlers.size)?UMPIRES_DECIDE_WORDS:null;

  // ── Durability ──────────────────────────────────────────
  // A phone locks, a battery dies, a browser reloads the tab. On a ground with
  // no signal there is nowhere else the match exists, so the log goes to disk
  // on every change and is rehydrated on return.
  const [matchId, setMatchId] = useState(null);
  // ── SECOND_SCORER (db/183): the two books ──────────────────────
  // Both pads ask, at each over's end on this pad and every 30 seconds
  // otherwise (db/183 F12), how the books compare over by over (GET
  // /check-book/overs): the pen's pad while it holds the pen, the check pad
  // always. Reading only: nothing here writes a ball, and the switch off (or
  // no check book) leaves the pen's pad saying nothing. The card never opens
  // by itself and never moves the keys (Kameel, 3 Dec 2026, K3): the line
  // says so at the over's end, and the card opens on the scorer's tap.
  const[bookRead,setBookRead]=useState(null);
  const[confer,setConfer]=useState(null);           // {mode: "over"|"umpires", trigger}
  const[umpiresDue,setUmpiresDue]=useState(null);   // a wicket, a stoppage or drinks since: "dismissal" | "stoppage" | "drinks" | null
  const[conferBusy,setConferBusy]=useState(null);
  const[conferError,setConferError]=useState(null);
  const conferSeenRef=useRef(new Set());
  const bookOffRef=useRef(0);                        // a refusal: ask again only after a while
  const otherDrinksRef=useRef(null);                 // the other book's drinks count at the last look (11 Dec)
  const bookParty=checkBook?"check":(fixtureLive&&attached?"pen":null);
  const askBooks=async()=>{
    if(!bookParty||!matchId||!signedIn()||Date.now()<bookOffRef.current)return;
    try{
      const r=await checkBookOvers(matchId);setBookRead(r);bookOffRef.current=0;
      // Drinks marked on the other pad: the break is the match's, so the
      // waived differences come up on this pad too (Kameel, 23:25). A moment
      // this pad already has due (its own wicket, say) stands: a count read
      // late never replaces what the scorer saw happen.
      const d=otherDrinks(otherDrinksRef.current,r,bookParty);
      otherDrinksRef.current=d.now;
      if(d.fresh&&differences(r).some((x)=>x.status==="waived"))setUmpiresDue((u)=>u??"drinks");
    }
    catch(e){if(e?.status===403){setBookRead(null);bookOffRef.current=Date.now()+120000;}}
  };
  useEffect(()=>{
    if(!bookParty)return;
    askBooks();
    const t=setInterval(askBooks,30000);
    return()=>clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[bookParty,matchId]);
  // At an over's end on this pad, ask at once.
  const overEndsRef=useRef(-1);
  const legalNow=(innings?.[curIn]?.balls)??0;
  useEffect(()=>{
    const done=Math.floor(legalNow/6);
    if(overEndsRef.current!==-1&&done>overEndsRef.current)askBooks();
    overEndsRef.current=done;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[legalNow]);
  const bookDiffs=useMemo(()=>differences(bookRead),[bookRead]);
  const bookFlagged=!!bookParty&&bookDiffs.some((d)=>d.status==="waived");
  const bookLine0=bookParty?checkLine(bookRead,{party:bookParty,pending:padStatus?.pending??0,offline:padStatus?.online===false,
    stopped:checkBook&&padStatus?.halted?padStatus.reason:null}):null;
  // A wicket, a stoppage or drinks since: the flag says to take them to the umpires now.
  const bookLine=bookLine0&&umpiresDue&&bookLine0.flagged
    ?{...bookLine0,flagged:`${MOMENT_WORDS[umpiresDue]??"Break"}: take to the umpires · ${bookLine0.flagged}`}:bookLine0;
  useEffect(()=>{if(umpiresDue&&!bookFlagged)setUmpiresDue(null);},[umpiresDue,bookFlagged]);
  // An over waits on this scorer: nobody has said anything of it, or the
  // other scorer has said settled and this one has not (F6).
  const otherParty=bookParty==="pen"?"check":"pen";
  const waitsOnMe=(d)=>d.status==="open"||(d.status==="waived"&&d.flag?.[otherParty]==="settled"&&d.flag?.[bookParty]!=="settled");
  // An over's card shows it while it waits on this scorer: his own word, or
  // the books coming to agree, closes it at the next look.
  const conferDiffs=!confer?[]:confer.mode==="umpires"?bookDiffs.filter((d)=>d.status==="waived")
    :bookDiffs.filter((d)=>d.key===confer.key&&waitsOnMe(d));
  useEffect(()=>{if(confer&&!conferDiffs.length&&!conferBusy)setConfer(null);},[confer,conferDiffs.length,conferBusy]);
  const openUmpires=(trigger)=>{if(bookDiffs.some((d)=>d.status==="waived"))setConfer({mode:"umpires",trigger});};
  const openConfer=()=>{
    const open=bookDiffs.find(waitsOnMe);
    if(open)setConfer({mode:"over",trigger:"over_end",key:open.key});else openUmpires(umpiresDue??"over_end");
  };
  // A wicket, play stopped or drinks on this pad brings the waived ones up again.
  const trigSeenRef=useRef(null);
  useEffect(()=>{
    const now=events?.[curIn]??[];
    const before=trigSeenRef.current;
    trigSeenRef.current=now;
    if(!before||!bookFlagged)return;
    const t=triggerBetween(before,now);
    if(t)setUmpiresDue(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[events,curIn]);
  const settleDiff=async(d,outcome)=>{
    if(!confer)return;
    setConferBusy(d.key);setConferError(null);
    const trigger=confer.mode==="umpires"?confer.trigger:"over_end";
    try{
      // The note is the server's words, from the outcome and the moment (F13).
      const r=await settleOver(matchId,{innings:d.innings,over:d.over,outcome,trigger});
      if(!r?.ok)throw new Error(r?.reason??"not_recorded");
      conferSeenRef.current.add(`over:${d.key}`);
      await askBooks();
      if(confer.mode==="over"||conferDiffs.length<=1)setConfer(null);
    }catch(e){setConferError(e?.message??"not_recorded");}
    finally{setConferBusy(null);}
  };
  // SCORER_MISSING D3: the over a late check book waits to join from, while an over is in play.
  const[joinWait,setJoinWait]=useState(null);
  // SCORER_MISSING D2: the "Scorers" line, above the toss on the pen's pad (§3, place 1). Never blocks.
  const[scorersLine,setScorersLine]=useState(null);
  useEffect(()=>{
    if(!fixtureLive||checkBook||!matchId||!signedIn())return;
    let gone=false;
    readScorers(matchId).then((r)=>{if(!gone)setScorersLine(r?.line??null);});
    return()=>{gone=true;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[matchId,modal==="toss"]);
  // The other-phone screen's way in (C2): may this scorer keep the check book?
  const[checkMay,setCheckMay]=useState(null);
  const[keepError,setKeepError]=useState(null);
  useEffect(()=>{
    if(!otherPhone||!matchId||!signedIn())return;
    let gone=false;
    checkBookState(matchId).then((r)=>{if(!gone)setCheckMay(r?.may??null);},()=>{});
    return()=>{gone=true;};
  },[otherPhone,matchId]);
  const keepCheckBook=async()=>{
    setKeepError(null);
    try{const r=await openCheckBook(matchId);if(r?.ok)onKeepCheckBook?.();else setKeepError(r?.reason??"not_permitted");}
    catch(e){setKeepError(e?.code??"unreachable");}
  };
  // ── end SECOND_SCORER ──
  // What the fixture asked the pad to declare at the toss (db/170): the
  // list's answer when the pad opened, then each fresh read of the row.
  const askedRef = useRef(resume?.cfg?.captureProfile ?? null);
  const [saveState, setSaveState] = useState({ kind: null, restored: false, savedAt: null });
  const hydratedRef = useRef(false);

  // Resume a live match handed over from the Match Centre. A log already saved
  // on this device WINS over the seeded reconstruction: it is what this scorer
  // actually recorded, and the seed is only a stand-in for a match nobody here
  // has scored yet.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!resume?.cfg) { hydratedRef.current = true; hydration.current.done(); return; }
      // A second try starts clean: what a failed one adopted is not sent twice.
      adoptedRef.current = [];
      const id = resume.cfg.matchId ?? null;
      setMatch(resume.cfg);
      setMatchId(id);
      matchIdRef.current = id;
      // The fixture's start dates the match, and the date decides the
      // Edition of the Laws it is scored under; its format says whether a
      // no-ball gives a free hit (SCRBRD-113) — for the fold and every
      // question the pad asks the Laws, as the server folds it. Set before
      // the log is, so the first fold has them. Without them (the pad's own
      // match, a session saved before this), the log's first event dates it
      // and every no-ball gives a free hit, as before.
      if(resume.cfg.startsAt)scoringCtxRef.current={...scoringCtxRef.current,startsAt:resume.cfg.startsAt};
      if(resume.cfg.format)scoringCtxRef.current={...scoringCtxRef.current,format:resume.cfg.format};

      const saved = id ? await loadMatch(saveIdOf(id)) : null;
      if (cancelled) return;
      // The match's playing conditions (SCRBRD-114): what this device saved
      // with the log, then what the server says now, before the log is set,
      // so the first fold has them.
      if (saved?.fold) applyFold(saved.fold);
      const fresh = fixtureLive ? await liveFold(resume.cfg) : null;
      if (cancelled) return;
      if (fresh) applyFold(fresh);
      if (saved?.events?.some(e => e.length)) {
        // A finished match whose outbox was cleared (SCRBRD-079): what was on
        // the server then is known to be there, and is never queued again.
        if (Array.isArray(saved.serverHas)) {
          serverHasRef.current = saved.serverHas;
          saved.events.forEach((evs, i) => (evs ?? []).slice(0, saved.serverHas[i] ?? 0)
            .forEach(e => e?.id && serverKnownRef.current.add(e.id)));
        }
        // SCORER_MISSING D3: a late check book's saved log begins with the
        // server's own events. Known to be there and marked sent once the
        // outbox opens, so a reload never offers them as his (the review of
        // 11 Dec: they were sent again as check rows, the book counted twice).
        if (checkBook && Number.isInteger(saved.checkFrom?.fromSeq)) {
          checkFromRef.current = saved.checkFrom;
          for (const k of adoptedIds(saved)) { serverKnownRef.current.add(k); adoptedRef.current.push(k); }
          rememberJoin(id, saved.checkFrom.fromSeq);
          if (syncRef.current && "fromSeq" in syncRef.current) syncRef.current.fromSeq = saved.checkFrom.fromSeq;
        }
        eventsRef.current = saved.events;
        // Where each end's side came from, as saved; a log saved before it
        // was kept asks the server, when there is one to ask.
        if (saved.sides) setSideSource(saved.sides);
        else if (fixtureLive && !checkBook) learnSides(resume.cfg, () => cancelled);
        setEvents(saved.events);
        setCurIn(saved.curIn ?? 0);
        if (saved.toss) tossRef.current = saved.toss;
        await askTossAgain(saved.events, resume.cfg);
        setSaveState({ kind: await storageKind(), restored: true, savedAt: saved.savedAt ?? null });
        // A standby's phone keeps the server's log as it looks on. Reloaded, it is still no phone of the match's: the last
        // it heard, another held it, and it has not held it since (lib/lastHeld.js).
        if (fixtureLive && !checkBook && lastHolder(id)) { setHolder(lastHolder(id)); setHolderSilent(true); setFreshOpen(true); }
      } else if (resume.events || resume.innings) {
        setEvents((resume.events ?? (resume.innings || []).map(i => (i ? eventsFromInnings(i) : []))));
        setCurIn(resume.curIn || 0);
        setSaveState({ kind: await storageKind(), restored: false, savedAt: null });
      } else {
        // A real fixture with nothing saved on this device. If the server
        // has a log, it is THE log (SCRBRD-075): the pad replays it and never
        // starts one of its own — a first visit, and the incoming side of a
        // handover, which the protocol hands the log to (spec §4 step 2).
        // Who holds the scoring is asked beside it (slice 13), so a phone that
        // holds nothing of this match learns before any toss sheet is drawn.
        // Both answered before the log is set, so nothing between setting the
        // log and the end of the opening waits on the network.
        // A check book never takes the server's log: it is a book of its
        // own from ball one (SECOND_SCORER §3.1), so it is compared, not copied.
        // SCORER_MISSING D3: a check book opened after the first ball takes
        // the score so far from the log (which its keeper reads, AV-D1) and
        // scores on from the start of the next over, never mid-over: while an
        // over is in play he waits for it to end. Those events are the log's
        // own and are never sent; his book is compared from there.
        // A keeper whose book the server already holds (from ball one, on
        // another phone) is not a late joiner: he never takes the log.
        const held = fixtureLive && checkBook && id ? await checkBookOvers(id).catch(() => null) : null;
        if (cancelled) return;
        if (held && !joinsLate(held) && Number.isInteger(held.fromSeq)) {
          rememberJoin(id, held.fromSeq);
          if (syncRef.current && "fromSeq" in syncRef.current) syncRef.current.fromSeq = held.fromSeq;
        }
        if (fixtureLive && checkBook && id && joinsLate(held)) {
          let srv = await liveLog(resume.cfg), at = srv?.length ? lateStart(srv, deriveInnings, scoringCtxRef.current) : null;
          for (;;) {
            if (!at?.waiting) break;
            setJoinWait(at.over);
            await new Promise((r) => setTimeout(r, JOIN_POLL_MS));
            if (cancelled) return;
            srv = await liveLog(resume.cfg) ?? srv;
            at = lateStart(srv, deriveInnings, scoringCtxRef.current);
          }
          if (cancelled) return;
          setJoinWait(null);
          if (at && srv?.length) {
            // The log's own events: known to the server, and marked sent in
            // the check outbox once it opens (as the pen's adopted log is).
            for (const e of srv) if (e?.id) { serverKnownRef.current.add(e.id); adoptedRef.current.push(e.id); }
            rememberJoin(id, at.fromSeq);
            if (syncRef.current && "fromSeq" in syncRef.current) syncRef.current.fromSeq = at.fromSeq;
            const log = padLogFrom(srv);
            checkFromRef.current = checkFromOf(log, at.fromSeq);
            eventsRef.current = log;
            setEvents(log);
            setCurIn(resumeAt(log, scoringCtxRef.current));
            setSaveState({ kind: await storageKind(), restored: false, savedAt: null });
            setScreen("match");
            hydratedRef.current = true;
            hydration.current.done();
            return;
          }
        }
        const [server, h] = fixtureLive && !checkBook ? await Promise.all([liveLog(resume.cfg), readHolder(id)]) : [null, null];
        if (cancelled) return;
        if (fixtureLive && !checkBook) { setHolder(h ?? (h === undefined ? lastHolder(id) : null)); setHolderSilent(h === undefined); setFreshOpen(true); }
        if (server?.length) {
          for (const e of server) if (e?.id) { serverKnownRef.current.add(e.id); adoptedRef.current.push(e.id); }
          const log = padLogFrom(server);
          // The log is the server's; where its sides came from is asked again.
          learnSides(resume.cfg, () => cancelled);
          eventsRef.current = log;
          setEvents(log);
          setCurIn(resumeAt(log, scoringCtxRef.current));
          await askTossAgain(log, resume.cfg);
          setSaveState({ kind: await storageKind(), restored: false, savedAt: null });
        } else {
          // A fixture nobody has scored yet (or none this pad can ask about,
          // with no signal). The squad comes from the server, and goes into
          // the log rather than beside it: innings_start carries the players,
          // so the scorecard replays correctly later on a device that never
          // loaded a roster.
          //
          // Which side bats is the recorded toss's answer (SCRBRD-067), never
          // the order the fixture lists its sides in: innings_start is the one
          // event undo will not walk past. No toss — none recorded, or no way
          // to ask — and nothing opens: the scorer is asked first (TossSheet).
          //
          // Each end's squad is the side its coach named, where there is one
          // (scorer/side.js): the pad scores who the safeguarding checks let
          // onto the sheet, not the whole roster around them.
          const [sides, row] = await Promise.all([checkBook ? checkSides(resume.cfg) : liveSides(resume.cfg), liveFixtureRow(resume.cfg)]);
          if (cancelled) return;
          const toss = tossFromRow(row);
          // What the fixture asks, from the row just read, not the list the
          // screen loaded when it opened (db/170; review S4). No row (no
          // signal), and the list's answer stands.
          askedRef.current = askedOf(row, askedRef.current);
          homeSquadRef.current = sides?.home.squad ?? null;
          awaySquadRef.current = sides?.away.squad ?? null;
          setSideCounts({ home: sides?.home.squad?.length ?? null, away: sides?.away.squad?.length ?? null });
          if (sides) setSideSource(sideSourceOf(sides));
          tossRef.current = toss;
          const openId = newEventId(deviceIdRef.current, id ?? "local");
          const log = [toss ? [inningsStart({
            ...firstInningsSides({ batsFirst: toss.batsFirst, fixture: resume.cfg,
              homeSquad: homeSquadRef.current, awaySquad: awaySquadRef.current }),
            side: listOfEnd(toss.batsFirst),
            overs: resume.cfg.overs ?? 20,
            // A fixture that carries a declaration passes it on: Pro mode, which
            // its coach asked for before the toss (db/170), declares full, the
            // shot and the field on every ball. One that asks nothing opens
            // declared quick: runs first, one tap a ball (redesign slice 3,
            // question 1). The declaration is what the pad
            // asks, so the charts read its missing points as never asked for,
            // not as missing. The scorer may declare Full or Standard on the
            // opener sheet before the first ball; the latest one stands.
            captureProfile: askedRef.current ?? CAPTURE_PROFILE.QUICK,
            id: openId,
          })] : [], []];
          if (toss) mintedRef.current.add(openId);
          eventsRef.current = log;
          setEvents(log);
          setCurIn(0);
          if (!toss) setModal("toss");
          setSaveState({ kind: await storageKind(), restored: false, savedAt: null });
        }
      }
      setScreen("match");
      hydratedRef.current = true;
      hydration.current.done();
    })().catch((err) => {
      // A live fixture's opening says it failed, with Try again and the way
      // back (padOpening.jsx), rather than waiting on "Opening" for ever.
      // Every other pad is as it was.
      if (!fixtureLive) throw err;
      if (cancelled) return;
      console.error("[scorer] the match did not open:", err);
      setOpenFailed(true);
    });
    return () => { cancelled = true; };
    // Once on mount, and again on Try again (openTry). fixtureLive is fixed for the life of the pad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTry]);

  /**
   * The pad's log replaced by the server's (attach.mjs "behind"; a handover
   * claim). Applied at once and only if nothing was recorded on the pad since
   * the two were compared — a tap in between makes it two logs, which is not
   * this function's to settle — and marked known, so it is never queued.
   * @returns {boolean} whether it was taken
   */
  // The fork whose log was last written aside (hooks.forked), by its ids.
  const forkAsideRef = useRef(null);
  // A log whose first innings was taken back, opened again (a reload, another
  // phone): the toss is the question, with the answer taken back still in it.
  const askTossAgain = async (log, cfg, record = null) => {
    if (record ? !tossToAsk(log) : !fixtureLive || !log?.[0]?.length || log.some((l) => standing(l ?? []).length)) return;
    const said = tossRef.current ?? (record ? practiceToss(record) : tossFromRow(await liveFixtureRow(cfg, 2500)));
    if (said) tossBackRef.current = [...tossBackRef.current, { wonBy: said.wonBy, decision: said.decision }];
    tossRef.current = null;
    setModal("toss");
  };
  const adoptLog = (log, compared) => {
    const ids = new Set(compared.flatMap((evs) => (evs ?? []).map((e) => e?.id)));
    let took = false;
    flushSync(() => setEvents((prev) => {
      if (prev.some((evs) => (evs ?? []).some((e) => e?.id && !ids.has(e.id)))) return prev;
      took = true;
      return log;
    }));
    if (!took) return false;
    for (const evs of log) for (const e of evs ?? []) if (e?.id) serverKnownRef.current.add(e.id);
    eventsRef.current = log;
    setCurIn(resumeAt(log, scoringCtxRef.current));
    return true;
  };

  // ── The outbox ──────────────────────────────────────────
  // Opened with the pad for a live match, UNATTACHED (SCRBRD-078): what is
  // recorded is queued on disk at once, whether or not there is a signal, a
  // session or a token. Then it attaches — the comparison with the server's
  // log, the claim, the flush — and keeps trying for as long as the reason
  // is the network. Every outcome except success is survivable: no signal,
  // signed out, or a colleague already holding the token all leave the scorer
  // working locally, which is the whole point of the offline design, and the
  // banner says which. Refusing to open the pad because sync is unavailable
  // would be exactly the wrong failure.
  useEffect(() => {
    if (!matchId || !live) return;
    let stopped = false;
    // The check book's outbox (SECOND_SCORER §6.3): the one engine in its
    // check mode. None of the pen's doors below are opened.
    if (checkBook) {
      const cb = new CheckBookSync({ matchId, userId: profile()?.user?.id, onStatus: (st) => { if (!stopped) setPadStatus(st); } });
      syncRef.current = cb;
      (async () => {
        const engine = await cb.open();
        if (stopped || !engine) return;
        await hydration.current.promise;
        if (stopped) return;
        // A late book: the log's events it took are never his to send (D3).
        if (Number.isInteger(checkFromRef.current?.fromSeq)) cb.fromSeq = checkFromRef.current.fromSeq;
        if (adoptedRef.current.length) { await engine.markSent(adoptedRef.current); adoptedRef.current = []; }
        if (stopped) return;
        setOutboxReady((n) => n + 1);
        engine.sync().catch(() => {});
      })();
      return () => { stopped = true; cb.stop(); if (syncRef.current === cb) syncRef.current = null; };
    }
    // A Pilot Match's parts (lib/sync.js PilotMode): the roster its events are
    // mapped by, and where it stands with the server, from its record.
    const id0 = matchId;
    const pilot = pilotMode && isPilotId(id0) ? {
      roster: () => practiceRef.current?.pilot?.roster ?? { slots: {}, teams: { home: "", away: "" } },
      state: async () => (await loadPilot(id0))?.pilot ?? null,
      createBody: (o) => createBody(practiceRef.current, o),
      namesBody: () => namesBody(practiceRef.current),
      created: async () => { const r = await recordWrite(id0, "that it is on SCRBRD", () => updatePilotState(id0, { server: "created" })); if (r && !stopped) setPractice(r); },
      namesPut: async () => { const r = await recordWrite(id0, "that its names were sent", () => updatePilotState(id0, { namesSent: true })); if (r && !stopped) setPractice(r); },
      onRefused: () => demotePilot(id0),
    } : undefined;
    const ps = new PadSync({
      matchId, userId: profile()?.user?.id, intent, pilot,
      hooks: {
        padLog: () => eventsRef.current,
        adopt: (log) => adoptLog(log, eventsRef.current),
        restore: (orphans) => {
          // Events the queue has and the saved log lost (the tab died between
          // the two writes): put back where the scorer recorded them, so the
          // pad shows every ball the server is about to be sent.
          for (const o of orphans) offeredRef.current.add(o.idempotencyKey);
          flushSync(() => setEvents((prev) => {
            const onPad = new Set(prev.flatMap((evs) => (evs ?? []).map((e) => e?.id)));
            const next = withOrphans(prev, orphans.filter((o) => !onPad.has(o.idempotencyKey)));
            eventsRef.current = next;
            return next;
          }));
        },
        followToss: (server) => followServerToss(server),
        // A fork (P5; Kameel, 30 Oct 2026: as the handover path does): this
        // phone's whole log, with the ids the server lacks, written aside for
        // the lead before anything else happens to it. Once per fork.
        forked: async (r) => {
          const key = (r?.mine ?? []).join(",");
          if (!key || forkAsideRef.current === key) return;
          forkAsideRef.current = key;
          const outbox = syncRef.current?.engine;
          await saveAside(matchIdRef.current ?? matchId, { events: eventsRef.current, notOnServer: r.mine, reason: "fork",
            ...(outbox?.toss ? { toss: outbox.toss } : {}) });
        },
        onStatus: (st) => { if (!stopped) setPadStatus(asHandedOver(st, matchId, syncRef.current?.engine?.epoch)); },
      },
    });
    syncRef.current = ps;
    (async () => {
      const engine = await ps.open();
      if (stopped || !engine) return;
      if (pendingTossRef.current) { await engine.queueToss(pendingTossRef.current); pendingTossRef.current = null; }
      await hydration.current.promise;
      if (stopped) return;
      if (adoptedRef.current.length) { await engine.markSent(adoptedRef.current); adoptedRef.current = []; }
      setOutboxReady((n) => n + 1);
      // A finished match whose outbox was cleared (SCRBRD-079), reopened
      // with nothing the server lacks, has nothing to send and no token to
      // take. Signed out it used to wait; with the pad's resume credential
      // (SCRBRD-078) it would claim its finished match again on every reopen
      // and — the cleared outbox having forgotten which generation it held —
      // write sent markers back and say another device had moved it on.
      const has = serverHasRef.current;
      if (has && eventsRef.current.every((evs, i) => (evs ?? []).length <= (has[i] ?? 0))) return;
      ps.attach();
    })();
    return () => {
      stopped = true;
      ps.stop();
      if (syncRef.current === ps) syncRef.current = null;
    };
    // `live` and `intent` come from `resume`, which is fixed for the life of
    // the pad (App.jsx keys it by match); listed so the rule has nothing to say.
  }, [matchId, live, intent, pilotMode, checkBook]);

  // Persist on every change to the log. Skipped until hydration has finished,
  // or the empty initial state would overwrite the very log being restored.
  useEffect(() => {
    if (!hydratedRef.current || !matchId) return;
    if (!events.some(e => e.length)) return;
    let cancelled = false;
    // An undo that withdrew an unsent ball from the outbox is saved only once
    // the withdrawal is on disk (SCRBRD-074): a crash in between then leaves
    // the ball in the saved log and out of the outbox, which the next start
    // heals by re-offering the log — never the reverse, a ball sent that the
    // pad no longer shows. A log that depends on a failed withdrawal is not
    // saved at all: the ball is being put back, and that version saves.
    const gate = Promise.all([...withdrawalsRef.current]);
    (async () => {
      if (!(await gate).every(Boolean)) return;
      const snapshot = { events, curIn, cfg: match, ...(tossRef.current ? { toss: tossRef.current } : {}),
        ...(serverHasRef.current ? { serverHas: serverHasRef.current } : {}),
        // A late check book's start (D3): where it joined, and how much of the log is the server's.
        ...(checkBook && checkFromRef.current ? { checkFrom: checkFromRef.current } : {}),
        // The playing conditions the log is folded under (SCRBRD-114), for a
        // reload with no session to ask.
        ...(foldRef.current ? { fold: foldRef.current } : {}),
        // Where each end's side came from (scorer/side.js), for a reload.
        ...(sideSourceRef.current ? { sides: sideSourceRef.current } : {}) };
      // A Pilot Match whose names have gone (§7.2) is saved with none, whatever
      // this pad holds: no save writes a typed name back (review B1).
      const ok = await saveMatch(checkBook ? `check-${matchId}` : matchId, isPilotId(matchId) ? scrubPurgedLog(await loadPilot(matchId), snapshot) : snapshot);
      if (!cancelled && ok) setSaveState(s => ({ ...s, savedAt: Date.now() }));
    })();
    return () => { cancelled = true; };
  }, [events, curIn, matchId, outboxCleared, checkBook]);

  // ── A finished match's outbox goes (SCRBRD-079) ─────────
  // Once the match is over on the pad — the second innings closed — or the
  // server has declared it complete, and everything this device recorded is
  // the server's (attached, or found all there by the comparison), and the
  // queue holds nothing: no event waiting, none held for a person, no toss
  // unsent — the outbox's storage for this match is removed, sent markers and
  // all. The engine refuses the clear itself if anything is left. What was on
  // the server is saved with the log (serverHas), so reopening the finished
  // match queues none of it again; everything after it would be new.
  // A tied match whose conditions provide a super over is not over at the
  // second innings' seal: the pair is still to come, or in play.
  // A Pilot Match called off is over too, in either innings (re-check 1).
  const matchOver = (innings[1]?.sealed === true && offer.state !== "available" && !superOverInPlay(innings)) || (pilotMode && !!callOffNow);
  // A fixture reopened on a log that is already decided (a reload, or the
  // sign-in from the result screen's "Sign in to finish this match") opens on
  // its result, where Finish is, not on a closed innings (18 Nov 2026). Asked
  // once, at the first look after the log is loaded; never during play.
  const landedRef = useRef(false);
  useEffect(() => {
    if (landedRef.current || !hydratedRef.current || !fixtureLive) return;
    landedRef.current = true;
    const decided = twoInn
      ? (innings[3]?.sealed === true || (innings[2]?.sealed === true && inningsDecided(innings))) && offer.state !== "available" && !superOverInPlay(innings)
      : matchOver;
    if (decided && screen === "match" && !modal) setScreen("result");
  }, [innings, matchOver, twoInn, offer.state, fixtureLive, screen, modal]);
  useEffect(() => {
    const ps = syncRef.current, engine = ps?.engine, st = padStatus;
    if (!engine || !st || engine.cleared || !hydratedRef.current) return;
    const done = matchOver || st.reason === "match_complete";
    const onServer = st.attached
      || (st.reason === "match_complete" && !!st.reconcile && st.reconcile.state !== "fork" && st.reconcile.mine.length === 0);
    if (!done || !onServer || st.pending || st.held || st.tossPending || st.syncing) return;
    let cancelled = false;
    (async () => {
      if (!(await engine.clearOutbox()) || cancelled) return;
      serverHasRef.current = eventsRef.current.map((evs) => (evs ?? []).length);
      for (const evs of eventsRef.current) for (const e of evs ?? []) if (e?.id) serverKnownRef.current.add(e.id);
      setOutboxCleared((n) => n + 1);
    })();
    return () => { cancelled = true; };
  }, [padStatus, matchOver]);

  // ── The scorer puts the pen down (db/171, redesign slice 4) ──
  // On the scorer's end screen ("Your part is done", FinishGate: not the
  // coach's Confirm), once the match is over here and its outbox cleared —
  // everything this phone recorded is the server's, nothing queued, held or
  // on its way — the pad lets go of the lease, so the coach's "Confirm the
  // result" works at once instead of after the 90 s lapse (held_elsewhere).
  // The server asks the same of the holder and refuses anything else; a
  // refusal or no signal leaves the lease to lapse as before. Something
  // recorded afterwards (an undo) takes the pen again (PadSync.status()).
  const scorersEnd = screen === "result" && fixtureLive && !practiceMode && matchOver && offer.state !== "available"
    && finishOffer(match?.schoolId, match?.teamCode) !== "finish";
  // Only once the end has held for a moment, with every event the pad shows
  // in the outbox's sent set: a seal the scorer has just confirmed may not yet
  // have been offered to the outbox (CI's super over walk, 20 Nov).
  useEffect(() => {
    const ps = syncRef.current, st = padStatus;
    if (!scorersEnd || !ps || !st || !st.attached || !st.cleared || st.released) return;
    if (st.pending || st.held || st.tossPending || st.syncing) return;
    const t = setTimeout(() => {
      const e = ps.engine;
      const unsent = eventsRef.current.some((evs) => (evs ?? []).some((ev) => ev?.id && !e?.sent?.has(ev.id) && !serverKnownRef.current.has(ev.id)));
      if (!e || e.pendingCount || e.syncing || unsent) return;
      ps.release().catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [padStatus, scorersEnd]);

  const startMatch=cfg=>{
    setMatch(cfg);
    // A Pilot Match is sent, so its opening events carry ids from the start,
    // minted under its own id (newEventId), and undo voids rather than cuts
    // (matchIdRef set: there is a server behind it). The second innings'
    // innings_start here stays the pad's own: the break re-declares it, with
    // an id, when the chase begins.
    const sent=!!cfg.pilot&&isPilotId(cfg.matchId);
    if(sent)matchIdRef.current=cfg.matchId;
    // Every opening event has an id, sent or not: one without cannot be undone.
    const stamp=(e)=>({...e,id:newEventId(deviceIdRef.current,sent?cfg.matchId:"local")});
    // Opening an innings is an event, not an object: both innings, and the
    // openers and the opening bowler, from the config (scorer/opening.js).
    const [open1,open2]=openingEvents(cfg,{intTeams:INT_TEAMS,stamp});
    if(sent)for(const e of open1)mintedRef.current.add(e.id);
    setEvents([open1,open2]);
    // A match started here has no fixture id yet; mint one so the log is
    // durable from the first ball rather than from whenever it gets an id.
    setMatchId(cfg.matchId ?? `local-${Date.now().toString(36)}`);
    hydratedRef.current = true;
    setCurIn(0);setScreen("match");setModal(null);
  };

  // ── Practice Match (phase 1) ────────────────────────────
  // Starting one is startMatch(cfg) with a practice cfg (lib/practice.js
  // practiceCfg): plain names for the squads and the sides, no INT_TEAMS entry,
  // no matchId from a fixture. The record (teams, squads, venue, weather) is
  // written first, then the pad opens, then the draft is dropped; from the
  // first ball the log is saved by the same effect as every match's, into the
  // practice namespace (persist.js matchKey). Nothing here is queued, claimed
  // or sent: `live` is false and PadSync is never made. matchIdRef is left
  // unset on purpose, as startMatch leaves it: undo reads that as "no server
  // behind this match" (LOCAL_ONLY, undoLastBall) and cuts the last ball out
  // of the log, where a set one would append a void to a log nobody else has.
  // A Pilot Match starts the same way (its record under pilot:, practice.js
  // routes it); its outbox then opens because the cfg says pilot.
  const startPractice=async(cfg,record)=>{
    await savePractice(record);
    setPractice(record);
    startMatch(cfg);
    clearDraft();
  };
  // §3.3 step 2: the server will not take this match from this account (no
  // grant, phase 2 off). It stays on this phone as a Practice Match: re-keyed
  // under practice:, its outbox gone, and the pad says so. Never the other way.
  const demotePilot=async(id)=>{
    const pid=await demoteToPractice(id);
    if(!pid)return;
    const rec=await loadPractice(pid);
    matchIdRef.current=null;
    setPractice(rec);
    setMatch(m=>m?{...m,pilot:false,matchId:pid}:m);
    setMatchId(pid);
  };
  // Back into a practice match from the list or the start screen: the saved
  // log and the saved record, as they were, on the pad (or its result).
  const resumePractice=async(id)=>{
    // A Pilot Match's names' date first (§7.2, review B1): the purge runs, and
    // finishes, before its log is read, so the pad never holds names the purge
    // has taken, whichever screen opened it. purgeExpiredNames() runs one at a
    // time, so this waits for one already under way too.
    if(isPilotId(id))await purgeExpiredNames().catch(()=>0);
    const[rec,saved]=await Promise.all([loadPractice(id),loadMatch(id)]);
    if(!saved?.events?.some(e=>e?.length))return false;
    const cfg=saved.cfg?.practice?saved.cfg:{...cfgFromRecord(rec,id),...(isPilotId(id)?{pilot:true}:{})};
    setPractice(rec);
    // A Pilot Match has a server behind it: its ids are minted under its own
    // id, and what the server already holds is not offered again.
    if(isPilotId(id)){
      matchIdRef.current=id;
      if(Array.isArray(saved.serverHas))saved.events.forEach((evs,i)=>(evs??[]).slice(0,saved.serverHas[i]??0).forEach(e=>e?.id&&serverKnownRef.current.add(e.id)));
    }
    setMatch(cfg);
    setMatchId(id);
    eventsRef.current=saved.events;
    setEvents(saved.events);
    setCurIn(saved.curIn??0);
    setSaveState({kind:await storageKind(),restored:true,savedAt:saved.savedAt??null});
    hydratedRef.current=true;
    setModal(null);
    // Its toss taken back and not yet answered: asked again. A log brought from SCRBRD waits for the pen first.
    if(rec&&!rec.pilot?.restored)askTossAgain(saved.events,cfg,rec);
    // A called-off Pilot Match reopens on its result, never the pad (re-check 1).
    setScreen(foldPad(saved.events,scoringCtxRef.current)[1]?.sealed===true||(isPilotId(id)&&rec?.pilot?.callOff)?"result":"match");
    return true;
  };
  // Opened from the scorer's home at a step of the pad's own flows (`padEntry`):
  // the setup, with phase 2's status asked as the start screen asks it and
  // the names' date run first (§7.2); or a match this phone holds, resumed as
  // the start screen's Resume does. A match with nothing scored stays on the
  // start screen, which offers what there is.
  const entryRef=useRef(padEntry);
  useEffect(()=>{
    const e=entryRef.current;
    if(!e)return undefined;
    let off=false;
    // resumePractice() purges a Pilot Match's expired names before it reads its log.
    // With no start screen to fall back on (homeOnly), a match that will not open goes home.
    if(e.resume){resumePractice(e.resume).then(r=>{if(!r&&homeOnly)onExit?.();}).catch(()=>{if(homeOnly)onExit?.();});return undefined;}
    if(e.start==="pilot"){
      setScreen("practice");
      purgeExpiredNames().catch(()=>0);
      pilotStatus().then(s=>{if(!off)setPilotNow(s);}).catch(()=>{});
    }
    return()=>{off=true;};
    // Read once, on mount: where the pad was opened (padEntry, homeOnly, onExit with it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  // homeOnly: the start screen is never this pad's. Once the pad has left it
  // (the setup, a resumed match), a way back to it is the way home.
  const leftSetupRef=useRef(false);
  useEffect(()=>{
    if(!homeOnly)return;
    if(screen!=="setup"){leftSetupRef.current=true;return;}
    if(leftSetupRef.current)onExit?.();
    // On a change of screen only: the shell's onExit is a new function on each of its draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[screen,homeOnly]);
  // The phone's Back, with nothing open over the pad, is the key in its title bar.
  useBack(BACK.PAD,onExit&&(screen==="match"||screen==="result"||screen==="opening")?1:0,onExit);
  // The start screen offers a practice match still in progress, first.
  useEffect(()=>{
    if(screen!=="setup")return undefined;
    let off=false;
    // The names' date on this phone first (§7.2), then what to offer.
    purgeExpiredNames().catch(()=>0)
      .then(()=>Promise.all([inProgressPractice(),listPilot().catch(()=>[])]))
      .then(([r,pilots])=>{
        if(off)return;
        const p=pilots.find(x=>!x.complete)??null;
        setPracticeOffer(!r?p&&{...p,pilot:true}:!p?r:(p.savedAt??0)>(r.savedAt??0)?{...p,pilot:true}:r);
        setPilotHere(pilots.length);
      }).catch(()=>{});
    pilotStatus().then(s=>{if(!off)setPilotNow(s);}).catch(()=>{});
    return()=>{off=true;};
  },[screen]);
  // The shell is told when the pad is on a practice match, so a reload brings
  // the scorer back to the start screen, where Resume is offered first.
  useEffect(()=>{
    if(!onPracticeActive)return undefined;
    onPracticeActive((practiceMode&&(screen==="match"||screen==="result"))||(screen==="setup"&&!!practiceOffer));
    return()=>onPracticeActive(false);
  },[practiceMode,screen,practiceOffer,onPracticeActive]);
  // Finished: the record says so (the start screen reads it to stop offering it).
  useEffect(()=>{
    if(practiceMode&&matchOver&&matchId&&practice?.status!=="complete")recordWrite(matchId,"the end of the match",()=>updatePractice(matchId,{status:"complete"})).then(r=>{if(r)setPractice(r);});
  },[practiceMode,matchOver,matchId,practice?.status]);
  // A weather change from the pad's menu: the scorer's own look at the sky,
  // kept with the over and ball it was seen at.
  const saveWeather=async(change)=>{
    if(!practice)return;
    const next=withWeatherChange(practice,change);
    setPractice(next);
    await savePractice(next);
    setModal(null);
  };
  const saveScorecard=()=>{
    if(!practice)return;
    saveTextFile(scorecardText(practice,events),scorecardFileName(practice));
  };

  const toggleLine=k=>setHidden(prev=>{const n=new Set(prev);n.has(k)?n.delete(k):n.add(k);return n;});

  // ── Declaring what this innings will capture (SCRBRD-039) ──
  // Open until the first ball, and not after: the declaration is a promise
  // about the balls to come, and the fold ignores one that arrives behind
  // them. A real fixture opens its innings during hydration, before anyone
  // has been asked, so the opener sheet offers it here. Choosing re-declares
  // the innings from itself — every field as it stands, plus the profile —
  // the same move the innings break already makes (SCRBRD-063).
  //
  // Only before the openers are named, too. innings_start is the one event
  // undo will not walk past (undo.mjs FOUNDATION), so a declaration made
  // between the striker and the non-striker would pin the striker in place.
  const canDeclare=!!inn?.battingTeam&&(inn?.ballLog?.length??0)===0&&(inn?.batsmen?.length??0)===0;
  // A school fixture's set-up (redesign slice 21, question 1): how much to
  // record leaves it. Runs first at one tap, and Pro mode is the fixture's
  // own switch, set by its coach (db/170), so the openers' sheet of its first
  // innings declares nothing. Its openers are the set-up's fourth step.
  const fixtureSetup=fixtureLive&&curIn===0&&!!inn&&!isSuperOver(inn)&&(inn.ballLog?.length??0)===0;
  const offerDeclare=canDeclare&&!fixtureSetup;
  const declareCapture=(captureProfile)=>{
    if(!canDeclare||captureProfile===inn.declaredProfile)return;
    emit(inningsStart({
      battingTeam:inn.battingTeam, bowlingTeam:inn.bowlingTeam,
      teamKey:inn.teamKey, bowlingTeamKey:inn.bowlingTeamKey,
      squad:inn.squad, bowlingSquad:inn.bowlingSquad, twelfthMan:inn.twelfthMan,
      overs:inn.overs, target:inn.target, captureProfile, side:inn.side??undefined,
      // A super over's marker stays on the innings_start that re-declares it
      // (SCRBRD-114 phase 3b): without it the Laws read a third match innings.
      superOver:inn.superOver??undefined,
    }));
  };

  // ── Basic Scoring (DESIGN_DIRECTION §4, decision 3) ─────
  // Basic Scoring is the one-tap pad, outcome only, and since redesign
  // slice 3 the default (asksOneTap, pad.jsx). It IS the `quick` capture
  // profile: the innings setup declares it (the setup screen, the openers
  // sheet and the innings break, whose picker names quick "Basic Scoring"),
  // through the innings_start they have always written. An innings declared
  // quick, or not declared at all, opens on it; full and standard open on
  // the three phases.
  //
  // The menu's switch does NOT declare. The QUICK MODE toggle it replaces
  // never touched the declaration, and a switch that did would write an
  // innings_start from a preference — the one event undo will not walk past
  // — wherever a scorer flips it before the openers are named (the handover
  // walk does exactly that, and its log gained a second innings_start). So
  // the switch changes how the pad asks, for this innings on this device,
  // and says what the innings is declared; each ball records its own profile
  // either way, exactly as it always has (commitBall).
  //
  // Runs first (§3.4 Flow B, question 1): an innings that declared nothing
  // opens on one tap too, not only one declared quick. Full and standard,
  // which asked for the shot and where it went, open on the three phases.
  const keptChoice=useMemo(()=>keptWay(matchId),[matchId]);
  const wayChosen=basicChoice??keptChoice;
  const basic=asksOneTap(inn?.declaredProfile,wayChosen?.innings===curIn?wayChosen.basic:null);
  const toggleBasic=()=>{
    const way={innings:curIn,basic:!basic};
    setBasicChoice(way);keepWay(matchId,way);
    setUiMode("focus");
  };
  const PROFILE_WORD={full:"Full",standard:"Standard",quick:"Basic Scoring"};
  const declaredWords=inn?.declaredProfile?`This innings is declared ${PROFILE_WORD[inn.declaredProfile]}`:"This innings has no declaration";
  const basicHint=offerDeclare
    ?`One tap a ball: runs, extras and wickets. Off, the pad asks the shot and where it went first. ${declaredWords}; the openers sheet declares it.`
    :`One tap a ball: runs, extras and wickets. Off, the pad asks the shot and where it went first. ${declaredWords}; switching changes only how the pad asks.`;

  // ── The first innings of a live fixture (SCRBRD-067) ─────
  // The side the toss put in bats; each end's squad (the side its coach
  // named, else the home roster) goes with its side, batting or bowling.
  // firstInningsSides says which.
  const openFirstInnings=(batsFirst)=>{
    if(!match||curIn!==0||padLockRef.current)return;
    // Decided against the log as it is when the update applies, not as this
    // render saw it: the toss's answer waits for a disk write before it opens
    // the innings, and a second tap in that time must find it already open —
    // two first-innings starts would be two different sides in.
    // Opened again after it was taken back: as it was, or the other way round.
    const was=takenBackRef.current??(eventsRef.current[0]??[]).filter(e=>e.kind===KIND.INNINGS_START).at(-1);
    if(!fixtureLive&&(was||eventsRef.current[1]?.[0])){reopenHere(batsFirst,was);return;}
    const homeKey=match.teamKey1??match.team1;
    const open={...(was?openingAgain(was,{fixture:match,batsFirst,homeIn:(was.teamKey??was.battingTeam)===homeKey,side:listOfEnd(batsFirst)}):inningsStart({
      ...firstInningsSides({batsFirst,fixture:match,homeSquad:homeSquadRef.current,awaySquad:awaySquadRef.current}),
      side:listOfEnd(batsFirst),
      overs:match.overs??20,
      // Pro mode (db/170) declares what the fixture's coach asked for; a
      // fixture that asks nothing declares quick, runs first, as the opening
      // on hydration does (above). Never a second innings_start.
      captureProfile:askedRef.current??CAPTURE_PROFILE.QUICK,
    })),innings:0,id:newEventId(deviceIdRef.current,matchIdRef.current??"local")};
    setEvents(prev=>{
      if(standing(prev[0]??[]).some(({ev})=>ev.kind===KIND.INNINGS_START))return prev;
      mintedRef.current.add(open.id);
      const cp=[...prev];
      cp[0]=[...(prev[0]??[]),open];
      return cp;
    });
  };
  // The scorer's answer to the toss sheet. It opens the innings from the
  // answer at once — the same rule the server applies, so no round trip
  // stands between the coin and the first ball — and is queued as the toss
  // (SCRBRD-075): on disk BEFORE the innings it opens exists, so no flush can
  // carry the innings_start without it, and the outbox sends it first. With
  // no signal it waits there, not in a request that failed and was dropped.
  // A match set up on this phone (a Practice or Pilot Match, the demonstration):
  // its two openings change places, and its record says the toss as it now stands.
  const takenBackRef=useRef(null);
  const reopenHere=(batsFirst,was)=>{
    let note=eventsRef.current[1]?.[0];
    was??={...mirrorOf(note),twelfthMan:match.twelfth1??null};   // opened again since: the other innings says the sides
    note??={...mirrorOf(was),innings:1};   // a Pilot Match opened from SCRBRD: the note was never sent
    const same=(was.battingTeam===match.team1)===(batsFirst==="home");
    const [open,next]=same?[was,note]:swapOpenings(was,note);
    const first={...open,id:newEventId(deviceIdRef.current,matchIdRef.current??"local")};
    mintedRef.current.add(first.id);
    setEvents(prev=>standing(prev[0]??[]).length?prev:[[...(prev[0]??[]),first],[next]]);
    if(!same)setMatch(m=>({...m,squad1:m.squad2,squad2:m.squad1,twelfth1:m.twelfth2,twelfth2:m.twelfth1,teamKey1:m.teamKey2,teamKey2:m.teamKey1}));
    const {wonBy,decision}=tossRef.current;
    if(practice)recordWrite(practice.id,"the toss",()=>updatePractice(practice.id,{match:{...practice.match,toss:{won_by:wonBy,decision}}})).then(r=>{if(r)setPractice(r);});
  };
  const answeringTossRef=useRef(false);
  // Whether this phone asked the toss (the set-up's third step was drawn
  // here), or the toss was already known to the server when the pad opened.
  const tossAskedRef=useRef(false);
  const answerToss=async(toss)=>{
    const batsFirst=battingFirst(toss);
    if(!batsFirst||answeringTossRef.current)return;
    answeringTossRef.current=true;
    tossAskedRef.current=true;
    try{
      tossRef.current={wonBy:toss.wonBy,decision:toss.decision,batsFirst};
      // A Pilot Match's toss is its record's: the server keeps none beside its log.
      if(fixtureLive){
        const engine=syncRef.current?.engine;
        const answer=answeredAgain(toss,eventsRef.current[0],tossBackRef.current);
        if(engine) await engine.queueToss(answer).catch(()=>{ pendingTossRef.current=answer; });
        else pendingTossRef.current=answer;
      }
      // What the fixture asks, read again now the coin has landed (db/170;
      // review S4): the toss sheet may have stood open a while. Capped short,
      // and skipped with no signal, so the innings still opens at once; on no
      // answer the last known request stands.
      if(fixtureLive&&(typeof navigator==="undefined"||navigator.onLine!==false)){
        const row=await liveFixtureRow(match,2500);
        askedRef.current=askedOf(row,askedRef.current);
      }
      openFirstInnings(batsFirst);
      setModal("opener");
    }finally{ answeringTossRef.current=false; }
  };
  // The server already had a different toss, and nothing on the pad depends
  // on the side in yet (tossDecision "follow"): the pad takes the server's
  // and, when it puts the other side in, re-opens the first innings from it —
  // appended, as the capture declaration is, since innings_start is the one
  // event undo will not walk past. Read through refs: this runs inside a
  // flush, long after the render that made it.
  const matchRef=useRef(null);
  matchRef.current=match;
  const followServerToss=(server)=>{
    const batsFirst=battingFirst(server);
    const fixture=matchRef.current;
    if(!batsFirst||!fixture)return;
    tossRef.current={wonBy:server.wonBy,decision:server.decision,batsFirst};
    setEvents(prev=>{
      const inn0=prev[0]??[];
      if(!standing(inn0).some(({ev})=>ev.kind===KIND.INNINGS_START))return prev;   // nothing open yet: it opens from tossRef
      const cur=deriveInnings(inn0);
      const homeKey=fixture.teamKey1??fixture.team1;
      const homeIn=(cur.teamKey??cur.battingTeam)===homeKey;
      if((homeIn?"home":"away")===batsFirst)return prev;              // the same side in: nothing to change
      const id=newEventId(deviceIdRef.current,matchIdRef.current??"local");
      mintedRef.current.add(id);
      const cp=[...prev];
      cp[0]=[...inn0,{...inningsStart({
        ...firstInningsSides({batsFirst,fixture,homeSquad:homeIn?cur.squad:cur.bowlingSquad,awaySquad:homeIn?cur.bowlingSquad:cur.squad}),
        side:listOfEnd(batsFirst),
        overs:cur.overs??fixture.overs??20,
        captureProfile:cur.declaredProfile??undefined,
      }),innings:0,id}];
      eventsRef.current=cp;
      return cp;
    });
  };

  // ── The gate ────────────────────────────────────────────
  // SCRBRD-040. Whether a delivery may be recorded is asked of the scoring
  // package, not of this file, and the answer names what is missing. The pad
  // shows that answer in words (ScoringBlocked) and every path that records a
  // ball checks the same answer, so the screen cannot say "ready" while the
  // engine refuses, or the reverse. It used to be three inline checks here:
  // a missing batter or bowler popped a sheet with no reason given, and no
  // innings at all returned false and did nothing.
  const readiness=scoringReadiness(inn);
  // The place a super over's chase will take: its first innings is sealed and
  // the second is not yet opened (SCRBRD-114 phase 3b).
  const chaseSlot=!inn&&curIn>0&&isSuperOver(innings[curIn-1])&&pairPlace(innings,curIn-1)==="first"&&innings[curIn-1].sealed===true;

  // The fix for each reason is the sheet that already existed for it. Only an
  // innings with nobody batting had none: a fixture resumed with no toss or
  // no roster on the device opened on a pad that refused every tap in
  // silence. Opening it here writes the same innings_start hydration writes —
  // the side the toss put in, with whatever roster there is — and with no
  // toss to go on it asks for one first (SCRBRD-067): never team1 by default.
  const fixBlock=(b)=>{
    switch(b?.code){
      case SCORING_BLOCK.NO_INNINGS:
        if(chaseSlot){setModal("superOverChase");return;}
        if(curIn===1||(twoInn&&curIn>1&&curIn<4&&!isSuperOver(innings[curIn-1]))){setModal(breakFor(curIn));return;}
        if(!match?.team1)return;
        if(!tossRef.current||tossBackRef.current.length){setModal("toss");return;}
        openFirstInnings(tossRef.current.batsFirst);
        setModal("opener");return;
      case SCORING_BLOCK.INNINGS_OVER: setModal("inningsReview");return;
      case SCORING_BLOCK.OPENERS: setModal("opener");return;
      // Never the openers' sheet: NEXT_BATTER is an end emptied after the
      // opening pair (readiness.mjs), and the openers' sheet, given an empty
      // non-striker's end, sends the arrival there and then asks for the
      // OPENING bowler. The batting-order sheet fills whichever end is empty.
      case SCORING_BLOCK.NEXT_BATTER: setModal("newBatsman");return;
      case SCORING_BLOCK.OPENING_BOWLER: setModal("bowler");return;
      case SCORING_BLOCK.NEXT_BOWLER:
        setModalCtx({lastBowlerId:inn?.ballLog?.[inn.ballLog.length-1]?.bowlerId??null});
        setModal("newOver");return;
      // The umpires suspended the bowler on (SCRBRD-094 item 2): the sheet
      // that asks who finishes the over, offering only who the Laws take.
      case SCORING_BLOCK.BOWLER_SUSPENDED: setModal("suspendReplace");return;
      // SCRBRD-130 R1: play is stopped; the fix is the Resume sheet.
      case SCORING_BLOCK.PLAY_STOPPED: setModal("resume");return;
      default: return; // innings closed: nothing to fix, only to say
    }
  };

  // A tap on the pad while blocked still opens the fix — it is what the
  // scorer's hand is asking for — but the pad now says why, above it. A pad
  // waiting on a handover is blocked first: its fix is the code.
  const guardReady=()=>{
    if(padLock){setModal("handover");return false;}
    if(readiness.ready)return true;
    if(readiness.blocked[0]?.code===SCORING_BLOCK.NEXT_BOWLER)setPastOverAt(`${curIn}:${inn?.balls??0}`);
    fixBlock(readiness.blocked[0]);
    return false;
  };

  // Full capture's approach toggle
  const onApproach=(a)=>setHubApproach(prev=>prev===a?null:a);

  // Focus-mode commits
  // The pad's commit: type may be run / B (bye) / LB (leg-bye), with shot + area.
  // `placement` is the field's whole placement (SCRBRD-101): a point from
  // placementFromTap(), exactly as the Pro hub's wheel records one, or the
  // "didn't travel" noPlacement(). Basic Scoring passes none.
  const onCommitDetailed=(type,value,shot,seg,zone,placement)=>{
    if(!guardReady())return;
    commitBall(type,value,shot,seg,zone,null,placement);
  };
  // Full capture's: the same ball with the bowler's approach on it. A sector is
  // never handed over bare: the point carries its own.
  // `plain`: a second tap counted as a ball ("It was another ball"), which says nothing but its runs.
  const onProCommit=(type,value,shot,_seg,_zone,placement,plain=false)=>{
    if(!guardReady())return;
    commitBall(type,value,shot,null,null,plain?null:hubApproach,placement);
  };
  // Wicket carrying the shot + area context chosen on the pad — the
  // point too, so a catch keeps where it was taken.
  const onWicketCtx=(shot,seg,zone,placement)=>{
    if(!guardReady())return;
    setModalCtx({shot,seg:seg??null,zone:zone??null,placement:placement??null});
    setModal("wicket");
  };

  // A wide and the runs taken off it (SCRBRD-100 item 3: the pad asks the
  // runs as its second tap, in every way of scoring).
  const recordWide=(runs)=>{
    if(!guardReady())return;
    commitBall("Wd",runs,null,null,null,hubApproach);
  };
  // The no-ball as the no-ball question answers it: the sheet (pro mode) and
  // the pad's two taps (SCRBRD-100 item 3) both record it here, unchanged
  // from the sheet's own confirm. The pad asks guardReady() at its first
  // tap, as a tap on No ball always did before the sheet opened.
  // `notBoundary` (RECOGNITION R12, P8): four or six off the bat all run.
  const recordNoBall=(nbType,runs,nbRuns,notBoundary=false)=>{
    const nb=noBallEvent({inn,nbType,runs,nbRuns,selShot,selSeg,notBoundary});
    emit(nb);
    setSelSeg(null);setModal(null);scoreKeyRef.current++;
    talk.felt(boundaryHit(nb)?"boundary":"ball");
  };

  // A wicket on a wide or a no-ball (Law 22.9, 21.17): the extra's own
  // questions are answered (its runs; a no-ball's kind and whose the runs
  // were), and the wicket sheet asks the rest, offering only the ways out the
  // Law allows off it. Nothing is recorded until it confirms: one event, the
  // extra carrying the wicket (confirmWicket).
  const openExtraWicket=(type,runs,nbType=null,nbRuns=null,notBoundary=false)=>{
    if(!guardReady())return;
    setModalCtx({extra:{type,runs,nbType,nbRuns,...(notBoundary?{notBoundary:true}:{})}});
    setModal("wicket");
  };

  // Nothing chosen for the next ball
  const resetHub=()=>{
    setSelSeg(null);setScoringCtx(null);setSelShot(null);
  };

  // Drain milestone queue — called when the board's flash completes
  const onOverlayDone=()=>{
    const next=milestoneQRef.current.shift();
    if(next)playMoment(next);
    else playMoment(null);
  };
  // Watchdog: whatever happens to the flash's timer, no moment may be left
  // on the board. Bounded well above FLASH_MS.
  useEffect(()=>{
    if(!eventOverlay)return;
    const t=setTimeout(()=>{
      const next=milestoneQRef.current.shift();
      setEventOverlay(next||null);
    },1500);
    return()=>clearTimeout(t);
  },[eventOverlay]);

  // Whether THIS innings has been closed, as opposed to merely being over. The
  // two come apart for as long as the scorer has not confirmed the review,
  // which is exactly the window the banner exists to cover.
  //
  // Asked of the replay rather than by scanning the log for the event kind: a
  // seal whose figures the log does not produce is refused there (see
  // sealRefusal), and a screen that counted the event would call such an
  // innings closed while the model called it open — a disagreement with nothing
  // to reconcile it.
  const inningsClosed=inn?.sealed===true;

  // ── Closing an innings ──────────────────────────────────
  // SCRBRD-038. Until now the ball that completed an innings also closed it,
  // and the close existed only as an inference: `innings_end` was defined in
  // the event model, honoured by the replay, imported by this file — and never
  // emitted by anything. So every replay re-derived the ending, and the reason
  // for it was nowhere in the log.
  //
  // Confirming the review writes it, and writes it through sealInnings(), which
  // stamps the figures this sheet just showed onto the event. That is what the
  // reducer checks the seal against, so the gate is a property of the model and
  // not of this file: nothing can close an innings by asserting that it is
  // closed. The reason comes from the replay rather than from a control, because
  // the laws decide it and the scorer is being asked to check the figures, not
  // to classify them. A declaration is the one ending a scorer declares, and it
  // arrives through the revision/declare path rather than here.
  const closeInnings=()=>{
    // An innings that is not over has nothing to seal, and a seal built from it
    // would carry no reason and be refused. Nothing in the UI can reach this —
    // the sheet only opens on a complete innings — which is why it is cheap.
    if(!inn?.complete)return;
    emit(sealInnings(inn));
    setModal(null);
    // A super over's first innings is followed by its chase; its second ends
    // the pair (SCRBRD-114 phase 3b). The match's own: the break, then the result.
    if(isSuperOver(inn)&&pairPlace(innings,curIn)==="first"){setCurIn(curIn+1);setModal("superOverChase");}
    else afterMatchInnings(curIn);
  };

  // What follows a match innings once it is sealed: the break before the
  // next, or the result. One innings a side, the second ends it; two innings
  // a side (twoInn), the fourth does, or the third when it was an innings win
  // (inningsDecided(), the Laws check's own test).
  const afterMatchInnings=(i)=>{
    if(isSuperOver(innings[i]))setScreen("result");
    else if(i===0){setCurIn(1);setModal(breakFor(1));}
    else if(twoInn&&i===1){setCurIn(2);setModal(breakFor(2));}
    else if(twoInn&&i===2&&!inningsDecided(innings)){setCurIn(3);setModal(breakFor(3));}
    else setScreen("result");
  };

  // A declaration (Law 15): the batting captain closes the innings. The one
  // ending a scorer declares rather than the Laws derive, so it is sealed as
  // the scorer confirms it, with the figures the sheet showed. Offered in a
  // match with no free hit — a declaration or timed match, a Two-Day among
  // them (the Laws audit, F2: a Two-Day could not be scored without one).
  const declareInnings=()=>{
    if(!inn||inn.complete)return;
    const seal=sealInnings(inn,INNINGS_END_REASON.DECLARED);
    if(asks(seal))return;
    emit(seal);
    setModal(null);
    afterMatchInnings(curIn);
  };

  // The button on the result screen and on the pad: open the first innings of
  // the pair the offer describes, and ask for its openers. The offer was
  // judged by the Laws and the match's conditions before the button was drawn;
  // the server judges the same event again.
  const startSuperOver=({swap})=>{
    if(offer.state!=="available"||padLockRef.current)return;
    const last=innings[offer.at-1];
    emitAt(offer.at,superOverFirstStart(offer,{swap,captureProfile:last?.declaredProfile??undefined}));
    resetHub();
    setCurIn(offer.at);
    setScreen("match");
    setModal("opener");
  };

  // ── Undo ────────────────────────────────────────────────
  // The artifact kept a deep-copy snapshot stack capped at ten entries,
  // because aggregates could not be recomputed — a scorer who spotted at ball
  // 14 that ball 2 was wrong could not reach it. Re-deriving from the log is
  // exact and has no depth limit.
  //
  // WHICH undo applies depends on whether the server already has the event,
  // and the rule lives in @scrbrd/scoring rather than here: it will apply
  // identically on a second device during a handover, and two implementations
  // of it would be one too many. See packages/scoring/src/undo.mjs.
  //
  // An event the server REFUSED (held, SCRBRD-070) never reached it, so undo
  // drops it from the log wherever it sits — never a void, which the server
  // would refuse and hold in its turn (SCRBRD-071) — and lets its held copy
  // go: the scorer has just taken it off the board with their own hand.
  // undoOnPad asks undo.mjs with the device's outbox; the rule is there.
  //
  // An event that never left the device (SCRBRD-074) is cut from the log AND
  // withdrawn from the outbox, or it is sent anyway and the server records a
  // ball the pad no longer shows. The decision and the withdrawal happen in
  // this one tick — withdraw takes it out of the queue before its first
  // await — so a flush cannot pick it up in between, and one already in
  // flight has marked it sent, which makes it a void instead. The shorter log
  // is saved only once the withdrawal is on disk (withdrawalsRef, the
  // persist effect below). Which outbox: see the start of undoLastBall.
  const undoAtInnings=(at,opening=0)=>{
    if(padLock||closedRef.current||mustUpdateRef.current)return;
    const engine=syncRef.current?.engine??null;
    // Which outbox undo asks. Attached: the engine, whose markers say what
    // has left. A live pad holding no token (SCRBRD-078): the engine, but
    // "never sent" only for what this pad minted since it opened — nothing is
    // sent while unattached, so those have certainly not left, while an event
    // from an earlier session may have (queued before the markers existed,
    // SCRBRD-079) and is voided. No engine yet on a live pad: every undo a
    // void. No server behind the match at all: LOCAL_ONLY.
    const outbox=!live?(matchIdRef.current?null:LOCAL_ONLY)
      :!engine?null
      :engine.attached?engine
      :{isHeld:k=>engine.isHeld(k),isUnsent:k=>mintedRef.current.has(k)&&engine.isUnsent(k)};
    // A void is appended here, not through emit(), so it is stamped here: the
    // log-watching effect offers the outbox only events with ids, and a void
    // without one was never sent — the server kept every ball undone by one.
    let log=events, acted=false;
    for(let n=opening||undoTogether(events[at]).count;n>0;n--){
    const undone=undoOnPad(log,at,outbox,
      ()=>{const id=newEventId(deviceIdRef.current,matchIdRef.current??"local");mintedRef.current.add(id);return id;},opening>0);
    if(undone.withdraw&&engine){
      const outbox=engine;
      const target=undone.target, inn=at, was=log[at].length-1;
      // The withdrawal failed or was refused: the outbox still has the
      // event and will send it, so the log gets it back where it was.
      const putBack=()=>setEvents(prev=>{
        if(prev.some(evs=>evs.some(e=>e.id===target.id)))return prev;
        const cp=[...prev], evs=[...(cp[inn]??[])];
        evs.splice(Math.min(was,evs.length),0,target);
        cp[inn]=evs;
        return talk.own(cp,"back");
      });
      const w=outbox.withdraw(undone.withdraw).then(ok=>ok,()=>false).then(ok=>{
        withdrawalsRef.current.delete(w);
        if(!ok)putBack();
        return ok;
      });
      withdrawalsRef.current.add(w);
    }
    if(undone.discard)engine?.discardHeld(undone.discard).catch(()=>{});
    if(undone.action==="none")break;
    log=undone.log;acted=true;
    }
    if(acted){setEvents(talk.own(log));talk.undone();}
    // The undone ball's moments go with it: a milestone still queued (a
    // four's FIFTY! behind its FOUR!) must not flash, or be said, for a ball
    // that is no longer there (Recognition R2 review, S1).
    if(acted)dropMoments();
    resetHub();
    setModal(null);
    scoreKeyRef.current++;
  };

  // The last ball's shot, place and contact put right (lastBall.js): the ball taken back and in again, in this one step.
  // Only what the server refused is dropped; any other is voided, so no withdrawal is asked for and none can fail.
  const putLastRight=(id,stroke)=>{
    if(padLock||closedRef.current||calledOffRef.current||mustUpdateRef.current)return false;
    const engine=syncRef.current?.engine??null;
    const right=putRight(events,curIn,id,stroke,engine,
      ()=>{const id=newEventId(deviceIdRef.current,matchIdRef.current??"local");mintedRef.current.add(id);return id;});
    if(!right)return false;
    if(right.discard)engine?.discardHeld(right.discard).catch(()=>{});
    setEvents(talk.own(right.log));
    return true;
  };

  // Undo of "That is right — close the innings" (takeBack.js): offered until
  // the next innings has an event or the result is confirmed, from the pad,
  // the break and the result. The review opens again, with One more ball on it.
  const finished=closed||resultSent||practice?.pilot?.finished===true||practice?.pilot?.abandoned===true;
  const closeTaken=finished||mustUpdate?null:closeToTakeBack(events,curIn);
  const takeBackClose=async()=>{
    if(closeTaken==null||takingBack)return;
    const ps=syncRef.current;
    // The pen put down, or a finished log opened again: the result may have
    // been confirmed since. The pen first, so nobody confirms under this.
    if(live&&!checkBook&&!pilotMode&&!attached&&(padStatus?.released||serverHasRef.current)){
      setTakingBack(true);setTakeBackSaid(null);
      const pen=await ps?.takeAgain().catch(()=>"no_answer");
      setTakingBack(false);
      if(pen!=="held"){setTakeBackSaid(pen==="finished"?TAKE_BACK_WORDS.confirmed:TAKE_BACK_WORDS.no_answer);return;}
    }
    setTakeBackSaid(null);
    undoAtInnings(closeTaken);
    setCurIn(closeTaken);
    setScreen("match");
    // A declaration taken back is an innings going on; any other is over still, at its review.
    setModal(events[closeTaken][lastUndoableIndex(events[closeTaken])]?.reason===INNINGS_END_REASON.DECLARED?null:"inningsReview");
  };
  // An innings' opening, taken back as a whole while only the choosing stands in it
  // (openingBack.js): the toss is asked again, or the break is, with its own Undo on it.
  const openingBack=finished||mustUpdate||padLock||closeTaken!=null?0:openingSteps(events,curIn);
  const openingWhat=openingName(curIn,{superOver:isSuperOver(inn)});
  const askOpeningBack=()=>{setModalCtx(p=>({...p,openingFrom:modal}));setModal("openingBack");};
  const openingKey=openingBack>0?<OpeningBackKey what={openingWhat} onAsk={askOpeningBack}/>:null;
  const takeOpeningBack=()=>{
    if(!openingBack)return;
    const first=isSuperOver(inn)&&pairPlace(innings,curIn)==="first", chase=isSuperOver(inn)&&!first;
    if(curIn===0){
      const said=tossRef.current??practiceToss(practice);
      takenBackRef.current=standing(events[0]).map(({ev})=>ev).filter(e=>e.kind===KIND.INNINGS_START).at(-1)??null;
      // A toss still waiting on this phone goes no further: it is being answered again.
      const engine=syncRef.current?.engine;
      if(engine?.toss)engine.setTossAside().catch(()=>{});
      pendingTossRef.current=null;
      if(said)tossBackRef.current=[...tossBackRef.current,{wonBy:said.wonBy,decision:said.decision}];
      tossAskedRef.current=true;
    }
    undoAtInnings(curIn,openingBack);
    if(first){setCurIn(curIn-1);setScreen("result");return;}
    setModal(curIn===0?"toss":chase?"superOverChase":breakFor(curIn));
  };
  const undoLastBall=()=>closeTaken!=null?takeBackClose():undoAt<0&&openingBack>0?askOpeningBack():undoAtInnings(curIn);
  const takeBackKey=(closeTaken!=null||takeBackSaid)&&<TakeBackClose onTakeBack={closeTaken!=null?takeBackClose:null} busy={takingBack} said={takeBackSaid}/>;

  // What undo will take back, in words, for its key (SCRBRD-100 item 5): the
  // event undoOnPad() would reverse — the innings in play's last that still
  // counts (undo.mjs lastUndoableIndex, the rule undo itself follows).
  const undoLog=events[curIn]??[];
  const undoAt=lastUndoableIndex(undoLog);
  const undoWhat=closeTaken!=null?undoWords({kind:KIND.INNINGS_END},inn):undoAt>=0?undoWords(undoTogether(undoLog).shown??undoLog[undoAt],inn):openingBack>0?openingWhat:null;

  // The same key on the sheets that take the screen as a ball ends an over or a
  // stand: that ball is the likeliest to be the wrong one.
  // `then`: the sheet that asks it again, where taking it back leaves a question open.
  const undoKey=(lead,then=null,what=undoWhat)=>closed||!what?null:<UndoKey what={what} testid="sheet-undo" lead={lead} onUndo={()=>{undoLastBall();if(then)setModal(then);}}/>;
  const undoHere=undoKey("Wrong score?");
  // An opener tapped wrong, taken back on the sheet that is asking for the next one or for the bowler. The two swapped
  // ("No, B does") is one event naming both: taken back, both are still in, and the bowler is still the question.
  const lastIn=undoLog[undoAt]?.kind===KIND.BATTERS?undoLog[undoAt]:null;
  const undoOpener=!lastIn?null:lastIn.striker!=null&&lastIn.nonStriker!=null?undoKey(null,"bowler","the change of who faces first"):undoKey("Wrong batter?","opener");

  // ── Held events (SCRBRD-070) ────────────────────────────
  // An event the server refused, or that conflicts with one it already has,
  // is on this device only. Resolving one changes THE LOG — the same
  // setEvents → saveMatch path undo takes, so the board re-derives and a
  // reload restores what the scorer chose — and only then lets the held copy
  // go. Crash between the two and either the log still has it (it is sent,
  // refused and held again on the next start) or the held list still names
  // an event the log no longer has (shown as off the board, discarded with a
  // tap). Neither loses it, neither doubles it. The rules are in
  // packages/sync/src/held.mjs.
  const discardHeldEvents=async(keys)=>{
    const outbox=syncRef.current?.engine;
    if(!outbox)return;
    setEvents(prev=>talk.own(withoutEvents(prev,keys)));
    for(const k of keys)await outbox.discardHeld(k);
  };
  const recordHeldAgain=async(keys)=>{
    const outbox=syncRef.current?.engine;
    if(!outbox)return;
    const scope=heldInOrder(outbox.held).filter(h=>keys.includes(h.idempotencyKey));
    // Judged again at the moment of the tap, not when the sheet drew: the
    // log may have moved since.
    if(!scope.length||recordAgainRefusal(events,outbox.held,scope,scoringCtxRef.current))return;
    const {log}=recordAgain(events,outbox.held,scope,
      ()=>{const id=newEventId(deviceIdRef.current,matchIdRef.current??"local");mintedRef.current.add(id);return id;});
    setEvents(talk.own(log));
    for(const h of scope)await outbox.discardHeld(h.idempotencyKey);
  };

  // ── Taking over (SCRBRD-075) ─────────────────────────────
  // The incoming device's claim is answered with the server's log (spec §4
  // step 2), and the pad takes it: nothing this pad minted may be sent over
  // a log the server has already started, and the score the scorer is about
  // to confirm is the server's. Anything the pad had that the server does not
  // is saved aside on this device first, and said — never lost, never merged.
  //
  // Which rule the outbox then follows is the comparison's. The server has
  // nothing the pad lacks: whatever the pad has beyond it is its own
  // continuation of that log, and goes out under the new token (rebase). The
  // server has moved on past the pad: the pad takes its log, and anything it
  // queued under an older token goes to quarantine by the epoch rule — not
  // into the log the scorer is confirming — along with its own unsent toss
  // set aside with the rest.
  const handoverLogRef=useRef(null);
  const penTakenRef=useRef(false);   // the handover sheet is closing on the phone that has just taken the pen
  const handoverRebaseRef=useRef(false);
  const [asideCount,setAsideCount]=useState(0);
  const takeHandedOverLog=async(rows,fold)=>{
    // The claim hands over how to fold the log too (SCRBRD-114): the match's
    // playing conditions and their hash, which the verify step asks back.
    if(fold)applyFold(fold);
    const server=(rows??[]).map(fromRow);
    handoverLogRef.current=server;
    const engine=syncRef.current?.engine;
    if(engine)await engine.markSent(server.map(e=>e?.id).filter(Boolean));
    const r=reconcile(eventsRef.current,server,{held:engine?.held??[],pending:engine?.pending??[]});
    handoverRebaseRef.current=r.extra.length===0;
    if(!r.extra.length)return;
    if(r.mine.length){
      const toss=engine?await engine.setTossAside():null;
      await saveAside(matchIdRef.current,{events:eventsRef.current,notOnServer:r.mine,...(toss?{toss}:{})});
      setAsideCount(r.mine.length);
    }
    adoptLog(padLogFrom(server),eventsRef.current);
  };

  // Legacy onScore kept for any remaining modal references
  const onScore=(type,value)=>{
    if(!guardReady())return;
    if(type==="Wd"){commitBall("Wd",value,null,null,null,hubApproach);return;}
    if(type==="Nb"){setModal("noBall");return;}
    setScoringCtx({type,value});
  };

  const onShotSelected=(shotId)=>{setSelShot(shotId);setModal(null);if(scoringCtx?.type==="W"){setModalCtx({shot:shotId});setModal("wicket");}};
  const onShotSkipped=()=>{setSelShot(null);setModal(null);if(scoringCtx?.type==="W"){setModalCtx({shot:null});setModal("wicket");}};

  // WHO FACED IT, ON THE EVENT — for every delivery, not only the ones that
  // come through commitBall(). The no-ball sheet and the wicket sheet build
  // their own ball, and until SCRBRD-068's follow-up neither stamped the
  // crease: a no-ball and a wicket ball reached the server with no striker,
  // non-striker or bowler, so every SQL career figure left them out — balls
  // faced, runs conceded, no-balls, dismissals. The fold never reads these
  // (it tracks the crease itself), so the board is unchanged; the Laws never
  // read them either. Taken from the innings BEFORE the ball: the striker who
  // faced it is the one there before it rotated them.
  // crease() and the delivery's events are built in delivery.js, moved there
  // line for line so a test can build them (apps/web/test/pad-feel.test.mjs).

  // Called once shot AND field are both known.
  //
  // This used to be sixty lines of parallel bookkeeping: runs, extras, batter
  // figures, bowler figures, partnership, maidens and strike rotation, each
  // updated by hand on every branch. It is now one event. What happens next —
  // did the over end, did the innings end — is read from the projection rather
  // than recomputed here, so the rules live in exactly one place.
  /**
   * Record a delivery.
   *
   * `placement` is the whole set of shot-placement fields, built by
   * placementFromTap() or noPlacement() — never assembled here. It carries its
   * own derived seg and zone, which is what keeps the point and the sector it
   * reduces to from drifting apart. Callers that pass a bare seg/zone (the
   * one-tap pad, which never asks where the ball went) get an explicit
   * "not required" rather than a silent blank.
   */
  const commitBall=(type,value,shot,seg,zone,approach,placement,{shortRun=false,nbType=null,facesNext=null,disallowed=null,notInOver=null,notBoundary=false}={})=>{
    // Every delivery comes through here, including the hub's stage-2 paths
    // that were only checked at stage 0. The same answer the pad shows.
    if(!readiness.ready||padLock)return;
    // A shot with no bat contact has nowhere to go, and that is a different
    // fact from a scorer skipping the step: deliveryEvents() says which.
    const before=inn;
    // WHO FACED IT, ON THE EVENT
    // ──────────────────────────
    // Until now a ball carried no striker and no bowler: attribution existed
    // only as replay state, rebuilt by walking `batters` and `bowler` events
    // and applying strike rotation. That is fine for a scorecard the device
    // draws, and impossible for anything else — a career average in SQL would
    // have meant re-implementing the whole rotation state machine as a window
    // function, which is a third fold over the log and the most intricate one.
    //
    // The event should record what happened, and who was on strike is part of
    // what happened. The columns already existed and were always NULL, which
    // is why ball_event.striker_id sits unused in the shot_points query.
    //
    // Taken from `before`, not `after`: the striker who faced this delivery is
    // the one at the crease before it rotated them.
    //
    // A SHORT RUN (SCRBRD-094) is this delivery with every run disallowed and
    // five penalty runs to the fielding side: the two events of shortRunning(),
    // recorded together, in order, in this innings — so what follows the ball
    // (the over, the innings) is read from the projection with both in it.
    // SCRBRD-113: the same for the runs disallowed after a batter's further
    // offence on the pitch (`disallowed`), and for a delivery that does not
    // count in the over, with five to the batting side (`notInOver`); and
    // who was chosen to face next (`facesNext`) where the Laws give a choice.
    const evs=deliveryEvents({curIn,before,freeHit,type,value,shot,seg,zone,approach,placement,shortRun,nbType,facesNext,disallowed,notInOver,notBoundary});
    const after=project(...evs);
    const endedOver=after.bowler==null;   // by the sixth ball, or the umpire's count (Law 17.5)
    const endedInnings=after.complete;
    const lastBowlerId=before?.bowler||null; // cleared by the projection at over end

    emit(...evs);
    talk.felt(evs.some(e=>e.kind===KIND.BALL&&boundaryHit(e))?"boundary":"ball");

    setSelSeg(null);setSelShot(null);setScoringCtx(null);
    scoreKeyRef.current++;
    // DISPLAY ONLY, after the event is emitted: every milestone the ball
    // brought up, as the facts read it (Recognition R2, milestones.js), from
    // the log the events were just appended to. None in a super over
    // (SCRBRD-114 phase 3b, §4).
    const miles=ballMilestones({events,curIn,evs,ctx:scoringCtxRef.current,before,after,namer:nameSide});
    // The four or six first, then each milestone. If a modal is about to open
    // (end of over/innings), overlays are non-blocking so the blur never
    // covers the sheet underneath (momentQueue).
    // Runs that did not reach the rope are no FOUR or SIX card (F7).
    const q=momentQueue({ballValue:type==="run"&&!notBoundary?value:null,miles,modalPending:endedInnings||endedOver});
    playBall(q);
    if(endedInnings)setModal("inningsReview");
    else if(endedOver){setModalCtx({lastBowlerId});setModal("newOver");}
  };

  // After shot selected and field selected — commit the ball
  const commitFromField=(seg,zone)=>{
    if(!scoringCtx)return;
    commitBall(scoringCtx.type,scoringCtx.value,selShot,seg,zone,hubApproach);
  };

  const handleSegSelect=(s)=>{
    setSelSeg(s);
    if(scoringCtx&&scoringCtx.type!=="W"&&scoringCtx.type!=="Wd"&&scoringCtx.type!=="Nb"&&s){
      commitBall(scoringCtx.type,scoringCtx.value,selShot,s.seg,s.zone,hubApproach);
    }
  };

  // A wicket with no delivery: retired out, timed out (SCRBRD-081). A retire
  // event marked W (events.mjs retire()), never a ball — the over does not
  // move and the bowler takes nothing. What follows is read from the
  // projection, as after a ball: the innings may be over, or an end empty.
  // `keepModal` leaves the sheet it came from open (timed out, from the
  // batting-order sheet, still has an end to fill).
  const recordNonBallWicket=(ev,{keepModal=false}={})=>{
    const after=project(ev);
    emit(ev);
    setSelSeg(null);setSelShot(null);setScoringCtx(null);setModalCtx({});
    scoreKeyRef.current++;
    playBall([{...buildEventCfg("W",null),noBlur:true}]);
    if(after.complete)setModal("inningsReview");
    else if(keepModal)return;
    else if(after.striker==null||after.nonStriker==null)setModal("newBatsman");
    else setModal(null);
  };
  // Offered on the batting-order sheet only when the Laws would take it:
  // the same question the server asks, of a batter nobody has named yet.
  const canTimeOut=!!inn&&lawsRefusal({innings,events},retireEvent({innings:curIn,batter:"\u0000",reason:RETIRE_REASON.TIMED_OUT}))===null;
  const recordTimedOut=id=>recordNonBallWicket(retireEvent({batter:id,reason:RETIRE_REASON.TIMED_OUT}),{keepModal:true});

  const confirmWicket=(mode,fielder,extra={})=>{
    if(!readiness.ready){setModal(null);return;}
    if(mode===DISMISSAL.RETIRED_OUT){
      recordNonBallWicket(retireEvent({batter:extra.dismissed??inn.striker,reason:RETIRE_REASON.OUT}));
      return;
    }
    // The dismissal, the fielder, whose wicket it is and whether the bowler is
    // credited are all decided by the replay. The fielder in particular used to
    // be dropped from the log entirely, so a replayed scorecard could never
    // render "c Botha b Mkhize".
    // A run out carries the runs completed before it and whose they were,
    // who was out when it was not the striker, and the end the wicket was put
    // down at (SCRBRD-069; asked on every run out since the Laws audit, F1),
    // which the fold empties.
    // Where the ball went: the whole placement when the pad or the hub captured
    // one (a point, or "didn't travel"), else the bare seg and zone as before.
    const offExtra=modalCtx?.extra??null;
    const ev=offExtra?extraWicketEvent({inn,extra:offExtra,freeHit,approach:hubApproach,
      wicket:{dismissal:mode,fielder,...(extra.fielders?{fielders:extra.fielders}:{}),dismissed:extra.dismissed??null,outAt:extra.outAt??null}})
    :ballEvent({type:"W",value:extra.runs??0,shot:modalCtx?.shot||null,
      ...(modalCtx?.placement??{seg:modalCtx?.seg??null,zone:modalCtx?.zone??null}),
      dismissal:mode,fielder:fielder||null,freeHit,
      // Who fielded it, as references (RECOGNITION R12, P2): the catcher, the
      // keeper on a stumping, the run out's one or two. Only when named.
      ...(extra.fielders?{fielders:extra.fielders}:{}),
      ...crease(inn),...umpiresMark(inn,"W"),
      ...(extra.dismissed?{dismissed:extra.dismissed}:{}),
      ...(extra.outAt?{outAt:extra.outAt}:{}),
      // Whose the runs completed were, when not off the bat (the Laws audit,
      // F5 and F9): a run out going for a second bye, byes off a free hit.
      ...(extra.nbRuns?{nbRuns:extra.nbRuns}:{}),
      // Who the fielding captain chose to face after an obstruction that
      // stopped a catch (4th Edition, SCRBRD-113): the fold places him.
      ...(extra.facesNext?{facesNext:extra.facesNext}:{})});
    // Who has the gloves, said with the wicket (gloves.js): named before the ball, so it is his.
    const gloved=extra.keeper?[keeperEvent({keeper:extra.keeper})]:[];
    const before=inn;
    const after=project(...gloved,ev);
    const endedOver=after.bowler==null;   // by the sixth ball, or the umpire's count (Law 17.5)
    const endedInnings=after.complete;
    const stood=after.wickets>before.wickets; // a free hit can save the batter

    emit(...gloved,ev);
    talk.felt(stood?"wicket":"ball");

    setSelSeg(null);setSelShot(null);setScoringCtx(null);setModalCtx({});
    scoreKeyRef.current++;
    {
      // A wicket always opens a follow-up sheet (new batsman / new over /
      // innings break), so every overlay in this chain is non-blocking. One
      // the free hit saved says "not out", never WICKET!.
      // Every milestone the wicket ball earned (a hat-trick and a fifer on
      // one ball are two), queued behind the wicket, as the facts read it
      // from the log the event was just appended to: a wicket the free hit
      // saved is none of them, because the fold says so.
      const miles=ballMilestones({events,curIn,evs:[ev],ctx:scoringCtxRef.current,before,after,namer:nameSide});
      playBall(momentQueue({wicket:wicketMomentCfg(stood),miles,modalPending:true}));
    }
    if(endedInnings)setModal("inningsReview");
    // A free hit saved the batter: nobody comes in. The sheet closes (it
    // stayed open, a second Confirm away from a second ball), or the over's
    // end opens the bowler sheet.
    else if(!stood){if(endedOver){setModalCtx({lastBowlerId:before?.bowler||null});setModal("newOver");}else setModal(null);}
    else if(endedOver)setModal("newBatsmanThenOver");
    else setModal("newBatsman");
  };

  // A batter arriving and a bowler taking the ball are events, not mutations.
  // Without them in the log the log could not stand alone: a delivery record
  // says nothing about who walked in after the last wicket.
  // `opts.captainConsent`: a batter who retired out, back with the opposing
  // captain's consent (Law 25.4.3; SCRBRD-071) — the batting-order sheet's
  // confirm, offered only when the Laws take it (retire.js consentChoices).
  const addBatsman=(name,isStriker,opts={})=>{
    const asStriker=isStriker||!inn?.striker;
    emit(...comingIn({innings,events},curIn,name,battersEvent({...(asStriker?{striker:name}:{nonStriker:name}),...(opts.captainConsent===true?{captainConsent:true}:{})})));
  };

  // `reason` only for a change during an over (SCRBRD-080): the sheet asks
  // "Injury or suspended?" then, and the server refuses a change without one.
  const addBowler=(name,reason)=>emit(bowlerEvent({bowler:name,...(reason?{reason}:{})}));
  // The wicket-keeper (SCRBRD-126): state, as the bowler is. Named in the
  // bowler sheet (the opening bowler, an over's start) or from the menu at
  // any point; he keeps from the next ball. The fielding side's squad to
  // choose from: a demonstration team's players, or the innings' fielding
  // squad (a real one is {id, name}; what the event carries is the id).
  const addKeeper=id=>emit(keeperEvent({keeper:id}));
  const keeperNow=keeperOf(inn);
  const fieldingChoices=()=>{
    const team=INT_TEAMS[inn?.bowlingTeamKey];
    return team?team.players.map(p=>({id:p.id??p.name,name:p.name})):(inn?.bowlingSquad||[]).map(entry);
  };
  const midOver=isMidOver(inn);
  // The keeper picked to bowl, or his spell over (gloves.js; Kameel, 30 Dec
  // 2026): the sheet the bowler was picked in asks who has the gloves, and the
  // answer goes in the book with the bowler, in one tap. No answer is an
  // answer too ("Not sure yet", or the sheet closed): the bowler goes in, and
  // it is asked again with the next one. A No is not asked twice for the spell; a Yes taken back is.
  const spellsSaid=useRef(new Set());
  const sheetKeepers=()=>{
    const team=INT_TEAMS[inn?.bowlingTeamKey];
    if(team)return team.players.filter(p=>p.role==="WK").map(p=>p.id??p.name);
    const e=fixtureEnd("bowling");
    return e?(sideSource?.keepers?.[e]??[]):[];
  };
  const glovesRows=(bowlerId)=>keeperRows({inn,squad:fieldingChoices(),bowler:bowlerId,sheet:sheetKeepers()});
  const nameHere=(id)=>[...(inn?.bowlers??[]),...fieldingChoices(),...(inn?.keepers??[])].find(p=>p.id===id)?.name??String(id);
  const pickBowler=(bowlerId,reason,replaces=null)=>{
    const ask=glovesAsk(inn,bowlerId,{midOver:replaces??midOver,answered:{has:spell=>spellsSaid.current.has(`${curIn}:${spell}`)}});
    if(ask){setModalCtx(c=>({...c,gloves:{ask,bowlerId,reason,replaces}}));return;}
    if(replaces!=null)recordReplacement(bowlerId,replaces);else addBowler(bowlerId,reason);
    setModalCtx({});setModal(null);
  };
  const sayGloves=(id)=>{
    const g=modalCtx?.gloves;
    if(!g)return;
    const on=g.replaces!=null?replacementEvent(curIn,g.bowlerId,g.replaces):bowlerEvent({bowler:g.bowlerId,...(g.reason?{reason:g.reason}:{})});
    setModalCtx({});setModal(null);
    if(padLock||lawsRefusal({innings,events},{...on,innings:curIn}))return;
    if(g.ask.kind==="back"&&id==null)spellsSaid.current.add(`${curIn}:${g.ask.spell}`);
    emit(on,...(id!=null&&id!==g.bowlerId?[keeperEvent({keeper:id})]:[]));
  };
  // The bowler sheet asks the question the server asks when the event
  // arrives — lawsRefusal() over the same two arrays this screen already
  // folds — so a bowler it offers is one the server will take. It used to
  // compare names against the last bowler, a rule of its own that knew
  // nothing of a mid-over change (Law 17.6: "parts of each of two consecutive overs").
  // Mid-over the sheet itself insists on the reason; what it asks the Laws
  // here is the rest (Law 17.6), so it offers a reason the server will take.
  const bowlerRefusal=id=>lawsRefusal({innings,events},bowlerEvent({innings:curIn,bowler:id,...(midOver?{reason:BOWLER_CHANGE_REASON.INJURY}:{})}));

  // Penalty runs (Law 41, SCRBRD-094): five, to the side the sheet chose, for
  // a reason that side can be awarded. The sheet asked the Laws before it
  // offered the button; asked again here, at the tap, against the log as it
  // is — a refused award is never recorded to be refused by the server.
  const awardPenalty=(choice)=>{
    if(padLock||awardRefusal({innings,events},curIn,choice))return;
    emit(awardEvent(curIn,choice));
    setModal(null);
  };
  // A short run: the delivery, with no runs, and five to the fielding side —
  // through commitBall, the one funnel every delivery goes through. Off a
  // no-ball the sheet asks its type, as the no-ball sheet does.
  // The sheet also says why (short running, or a batter's further offence on
  // the pitch or in the protected area: the runs are disallowed the same
  // way) and, after short running under the 4th Edition, whom the fielding
  // captain chose to face next (SCRBRD-113).
  const recordShortRun=(type,nbType=null,{reason=null,facesNext=null}={})=>{
    setModal(null);
    commitBall(type,0,null,null,null,null,undefined,{shortRun:true,nbType,disallowed:reason,facesNext});
  };
  // A delivery that does not count in the over (Law 17.3.2.5, SCRBRD-113): a
  // fielder's offence on it, five to the batting side, the runs that stand;
  // after a fielder obstructs a batter, whom the batters chose to face.
  // Through commitBall, the one funnel, so the over and the innings that
  // follow are read from the projection with both events in it.
  const recordNotInOver=({type,value=0,nbType=null,reason,facesNext=null})=>{
    setModal(null);
    commitBall(type,value,null,null,null,null,undefined,{nbType,notInOver:reason,facesNext});
  };
  // A bowler suspended by the umpires (Law 41, SCRBRD-094 item 2): the
  // event, for whoever is bowling (or bowled the last ball), then — the
  // sheet moves on to it at once — who takes the ball: reason "suspended"
  // while the over is under way. The sheet asked the Laws before it offered
  // either; asked again here, at the tap, against the log as it is.
  const recordSuspension=(reason)=>{
    const who=bowlerToSuspend(inn);
    const ev=suspendEvent(curIn,who,reason,lawsEdition({innings,events}));
    if(padLock||lawsRefusal({innings,events},ev))return;
    emit(ev);
  };
  const recordReplacement=(id,midOverNow)=>{
    const ev=replacementEvent(curIn,id,midOverNow);
    if(padLock||lawsRefusal({innings,events},ev))return;
    emit(ev);
    setModal(null);
  };
  const suspensions=suspensionsInMatch(innings);
  // A batter retired hurt (Law 25.4.2; SCRBRD-071), from the pad's menu —
  // never an interrupt (§1a). retire() with reason "hurt" carries no W
  // marker, so it is not a wicket: the wickets, the over and the bowler do not
  // move, and no wicket moment plays. The end he left is filled at once
  // through the batting-order sheet, which does not offer him back to it:
  // the Laws do not take him until a wicket falls or another batter retires.
  // The sheet asked the Laws before it offered him; asked again here, at the
  // tap, against the log as it is — the server asks the same.
  const recordRetireHurt=(id)=>{
    const ev=retireHurtEvent(curIn,id);
    if(padLock||lawsRefusal({innings,events},ev))return;
    emit(ev);
    resetHub();
    setModalCtx({});
    setModal("newBatsman");
  };
  // The umpires' revision goes into the log like a ball. Everything that
  // reads the innings — the over count on the pad, the innings-over rule, the
  // result, the other device, the server — derives it from there.
  const reviseInnings=({overs,target,reason})=>{
    emit(revisionEvent({overs,target,reason}));
    setModal(null);
  };

  // ── SCRBRD-130 R1: rain (design §2.5) ──
  // Play stopped is one tap: the position is the log's. Resume writes the
  // umpires' revision only when a figure changed, then the resumption. The
  // innings cut short writes, in the chase, the umpires' par, then the seal,
  // abandoned — figures read back from this innings, as every seal. Each is
  // asked of the Laws first, as the server asks it.
  const stopped=inn?.stopped??null;
  const asks=(ev)=>padLock||lawsRefusal({innings,events},{...ev,innings:curIn})!=null;
  // SECOND_SCORER, 11 Dec 2026: Drinks is one tap, a `drinks` event at the
  // place the log has reached. It changes no figure and locks no key: the
  // next ball is play going on. Asked of the Laws first, as the server asks
  // it. With differences left for the umpires, this is the break Kameel
  // named (23:25): the flag says so on both pads, and on this one, the
  // scorer's own tap, the card opens with them.
  // The same two batters, swapped: who is on strike, put right. The pair, the
  // partnership and every figure stay as they are (replay.mjs BATTERS).
  const changeEnds=()=>{
    if(padLock||!inn?.striker||!inn.nonStriker)return;
    const ev=battersEvent({striker:inn.nonStriker,nonStriker:inn.striker});
    if(asks(ev))return;
    emit(ev);
    setStrikeSaid(`${foldName(inn,ev.striker,"The other batter")} is on strike.`);
  };
  // The umpire's count of the over (Law 17.5), on the new-over sheet, the
  // innings' review and the menu: his word is one event, and undone like any.
  // Read back first (UmpireAskSheet), from any of the three.
  const calls=umpireCalls({innings,events},curIn);
  const umpireAsk=(ev)=>{if(ev){setModalCtx(c=>({...c,ask:ev,back:modal}));setModal("umpireAsk");}};
  const umpireSays=(ev)=>{
    if(!ev||asks(ev))return;
    const after=project(ev);
    const lastBowlerId=ev.bowler;
    emit(ev);
    setModalCtx({lastBowlerId});
    if(after.complete)setModal("inningsReview");
    else if(after.bowler!=null)setModal(null);
    else setModal(after.striker==null||after.nonStriker==null?"newBatsmanThenOver":"newOver");
  };
  // The side as it is (Law 13.4): nobody left to come in, or how many there are.
  const noMore=noMoreBatters({innings,events},curIn);
  const sideSays=(ev)=>{
    if(!ev||asks(ev))return;
    const after=project(ev);
    emit(ev);
    if(after.complete)setModal("inningsReview");
    else setModal(after.striker==null||after.nonStriker==null?"newBatsman":null);
  };
  const markDrinks=()=>{
    const ev=drinksEvent({innings:curIn});
    if(asks(ev))return;
    emit(ev);
    if(bookFlagged){setUmpiresDue("drinks");openUmpires("drinks");}
  };
  const stopPlay=({reason,note})=>{
    const ev=playStoppedEvent({innings:curIn,reason,note});
    if(asks(ev))return;
    emit(ev);
    setModal(null);
  };
  const resumePlay=({overs,target})=>{
    const evs=[];
    if(overs!=null||target!=null){
      const rev=revisionEvent({innings:curIn,overs,target,reason:"rain"});
      if(asks(rev))return;
      evs.push(rev);
    }
    evs.push(playResumedEvent({innings:curIn}));
    emit(...evs);
    setModal(null);
  };
  const endInningsRain=({par})=>{
    if(!inn)return;
    const evs=[];
    if(par!=null){
      const rev=revisionEvent({innings:curIn,par,reason:"rain"});
      if(asks(rev))return;
      evs.push(rev);
    }
    // Its id minted here, so the call-off can wait for this very event (review B2).
    const seal={...sealInnings(inn,INNINGS_END_REASON.ABANDONED),id:newEventId(deviceIdRef.current,matchIdRef.current??"local")};
    if(asks(seal))return;
    // A Pilot Match called off (§7.3): the chase cut short with no par is no
    // result, so the match itself is abandoned on SCRBRD, with the reason the
    // scorer gave when play stopped. Recorded here first, and sent by the
    // result screen's PilotCallOff once the seal has gone (scorer/pilotList.jsx).
    // A first innings cut short goes on to the chase, and a par decides the
    // match (Finish, as ever): neither is a call-off. A fixture is untouched.
    const callsOff=pilotMode&&par==null&&matchChaseOf(innings,curIn)!=null&&!isSuperOver(inn);
    const code=callsOff?abandonCode(inn.stopped?.reason):null;
    emit(...evs,seal);
    setModal(null);
    if(callsOff)recordCallOff({code,at:Date.now(),sealId:seal.id,innings:curIn});
    afterMatchInnings(curIn);
  };
  /** Keep a Pilot Match's call-off: on screen at once, and on this phone through the chain. */
  const recordCallOff=(c)=>{
    setCallOffHere(c);
    recordWrite(matchId,"the call-off",()=>updatePilotState(matchId,{callOff:c})).then(r=>{if(r)setPractice(r);});
  };
  // Review S2: a Pilot Match cut short in its first innings, with no more play
  // to come. The innings is sealed as End innings seals it, and the match is
  // called off (no result) with the same reason codes and the same ordered
  // send: the result screen's PilotCallOff, once the seal has gone. Offered
  // only while play is stopped, so the stop's reason is the call-off's.
  const callOffMatch=()=>{
    if(!inn||!pilotMode||matchChaseOf(innings,curIn)!=null||isSuperOver(inn))return;
    const seal={...sealInnings(inn,INNINGS_END_REASON.ABANDONED),id:newEventId(deviceIdRef.current,matchIdRef.current??"local")};
    if(asks(seal))return;
    emit(seal);
    setModal(null);
    recordCallOff({code:abandonCode(inn.stopped?.reason),at:Date.now(),sealId:seal.id,innings:curIn});
    setScreen("result");
  };
  /** Where the seal a call-off rests on stands in this phone's outbox (review B2). */
  const sealState=(id)=>{
    if(!id)return null;
    if(serverKnownRef.current.has(id))return "gone";
    const eng=syncRef.current?.engine;
    if(!eng)return "unknown";
    if(eng.isHeld(id))return "held";
    if(eng.pending.some((e)=>e.idempotencyKey===id))return "pending";
    return eng.isKnown(id)?"gone":"unknown";
  };
  /**
   * The seal a call-off waits for (re-check 1). Its own id, and where this
   * phone no longer knows that id (the held seal discarded, or recorded again
   * under a new id; a call-off saved before the id was kept), the innings'
   * own last event when that is a seal: the call-off then goes once it is sent.
   */
  const callOffSeal=(c)=>{
    const own=sealState(c?.sealId);
    if(own&&own!=="unknown")return own;
    const at=Number.isInteger(c?.innings)?[c.innings]:events.map((_,i)=>i).reverse();
    for(const i of at){
      const last=(events[i]??[]).at(-1);
      if(last?.kind==="innings_end"&&last.id&&last.id!==c?.sealId)return sealState(last.id);
    }
    return own;
  };
  // Review S4: SCRBRD refused the claim because the match is already called
  // off there (the call-off went, and this phone's note of it was lost). The
  // record says so, and the call-off card closes.
  useEffect(()=>{
    if(!pilotMode||!matchId||padStatus?.reason!=="match_abandoned"||practice?.pilot?.abandoned===true)return;
    recordWrite(matchId,"that it was called off",()=>updatePilotState(matchId,{abandoned:true,finishedAt:callOffNow?.at??Date.now()}))
      .then(r=>{if(r)setPractice(r);});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pilotMode,matchId,padStatus?.reason,practice?.pilot?.abandoned]);
  // ── end SCRBRD-130 R1 ──

  const getSquad=()=>{
    if(!inn)return[];
    return inn.squad||[];
  };
  // Which end of the fixture the batting or the bowling side is (side.js).
  const fixtureEnd=(end)=>endOf(end,{battingKey:inn?.teamKey??inn?.battingTeam,homeKey:match?.teamKey1??match?.team1});
  // Where the squad on a setup sheet came from, in one line (scorer/side.js):
  // the side the coach named, or the roster because none was. Said while the
  // first innings is being set up — the openers and the opening bowler — and
  // only for an end the server gave the pad; an end typed as it comes in has
  // nothing to say. `end` is the batting or the bowling side of this innings.
  // A fixture's openers and opening bowler are the set-up's fourth step: the
  // toss sheet was its third, and its first two were read there (slice 21).
  // A toss the server already knew was never asked here, so the steps it has
  // are read above the fourth: the match, the sides and the toss.
  const setupStepFour=<p data-testid="setup-step-line" style={{fontFamily:T.type.body,fontSize:"13px",fontWeight:600,lineHeight:1.4,color:T.content.secondary,margin:"0 0 12px"}}>{stepLine(3)}</p>;
  const knownToss=fixtureSetup&&!tossAskedRef.current&&tossRef.current?tossRef.current:null;
  const setupKnown=knownToss?(
    <div data-testid="setup-known" style={{display:"grid",gap:"8px",margin:"0 0 12px"}}>
      <KnownStep n={0} testid="setup-known-match">{fixtureMatchWords({home:nameSide(match?.team1),away:nameSide(match?.team2),format:match?.format??null,overs:match?.overs??null,
        when:match?.startsAt?humanWhen(match.startsAt,match?.time??null):null})}</KnownStep>
      <KnownStep n={1} testid="setup-known-sides">{fixtureSidesWords({home:nameSide(match?.team1),away:nameSide(match?.team2),homeCount:sideCounts?.home??null,awayCount:sideCounts?.away??null})}</KnownStep>
      <KnownStep n={2} testid="setup-known-toss">{`${nameSide(knownToss.wonBy==="home"?match?.team1:match?.team2)} won the toss and chose to ${knownToss.decision}`}</KnownStep>
    </div>
  ):null;
  const sideLine=(end)=>{
    if(!sideSource||curIn!==0||!inn||isSuperOver(inn)||(inn.ballLog?.length??0)>0)return null;
    const home=fixtureEnd(end)==="home";
    const source=home?sideSource.home:sideSource.away;
    const words=sideWords(source,match?.teamCode??match?.team1,home?sideSource.team:true);
    return words?<p data-testid="side-source" data-source={source} style={{fontFamily:T.type.body,fontSize:"13px",lineHeight:1.4,color:T.content.secondary,margin:"0 0 12px"}}>{words}</p>:null;
  };

  // Whether a name may be typed in straight away at the batting or the
  // bowling end: not where the coach named the side (side.js mayType) — there
  // only behind the sheet's "Not in the named side?". Every innings of the
  // match, super overs too: the sides do not change ends.
  // What the list of the side about to bat is, for its innings_start: what an
  // innings of theirs already says, else the fixture's own end.
  const listOf=(teamKey)=>innings.find(x=>x?.side!=null&&x.teamKey===teamKey)?.side
    ??(fixtureLive?listOfEnd(teamKey===(match?.teamKey1??match?.team1)?"home":"away"):undefined);
  const typedAt=(end)=>{const e=fixtureEnd(end);return mayType(e&&sideSource?sideSource[e]:null);};
  const battingTyped=typedAt("batting"),bowlingTyped=typedAt("bowling");
  const fieldingTwelfth=(()=>{const e=fixtureEnd("bowling");return !bowlingTyped&&e?(sideSource?.twelfth?.[e]??null):null;})();
  const gloves=modalCtx?.gloves?{ask:modalCtx.gloves.ask,bowlerName:nameHere(modalCtx.gloves.bowlerId),rows:glovesRows(modalCtx.gloves.bowlerId),
    others:[...(inn?.bowlers??[]),{id:modalCtx.gloves.bowlerId,name:nameHere(modalCtx.gloves.bowlerId)}],on:modalCtx.gloves.bowlerId,onKeeper:sayGloves,onOther:()=>setModalCtx(({gloves:_,...c})=>c)}:null;

  /* ── Modal router ── */
  const renderModal=()=>{
    if(!modal)return null;

    if(modal==="shot")return (
      <ShotSelectorSheet
        onSelect={shot=>{onShotSelected(shot);}}
        onSkip={onShotSkipped}
        onClose={()=>{setScoringCtx(null);setModal(null);}}/>
    );

    if(modal==="noBall")return (
      <NoBallSheet
        edition={lawsEdition({innings,events})} freeHits={inn?.freeHits!==false}
        onConfirm={(nbType,runs,nbRuns,wicket,notBoundary=false)=>wicket?openExtraWicket("Nb",runs,nbType,nbRuns,notBoundary):recordNoBall(nbType,runs,nbRuns,notBoundary)}
        onClose={()=>setModal(null)} wins={winsOnCall(inn)}/>
    );

    if(modal==="wide")return (
      <WideSheet
        edition={lawsEdition({innings,events})} wins={winsOnCall(inn)}
        onConfirm={(runs,wicket)=>{if(wicket)openExtraWicket("Wd",runs);else{setModal(null);recordWide(runs);}}}
        onClose={()=>setModal(null)}/>
    );

    if(modal==="revise")return (
      <RevisionSheet
        overs={inn?.overs??match?.overs??20}
        target={matchChaseOf(innings,curIn)?.target??null}
        isChase={matchChaseOf(innings,curIn)!=null}
        onClose={()=>setModal(null)}
        onConfirm={reviseInnings}/>
    );

    // Display and feel (slice 22): the theme, the colours and the buzz, out
    // of the menu so it fits a phone. It records nothing.
    if(modal==="display")return <DisplaySheet onClose={()=>setModal(null)}/>;
    // Full capture's drawer: what is not needed for the ordinary ball, pulled up from the foot of the screen.
    if(modal==="proMore")return <Sheet title="More" onClose={()=>setModal(null)}>{proCards}</Sheet>;
    if(modal==="waiting")return <Sheet title={waitRef.current?.lead??"All sent"} onClose={()=>setModal(null)}>
      <p style={{margin:0,padding:"4px 0 12px",...T.role.body,color:T.content.primary}}>{waitRef.current?.text??"Every ball is on the server."}</p></Sheet>;
    if(modal==="sound")return <SoundSheet level={talk.level} onChoose={(l)=>talk.choose(l,inn)} onClose={()=>setModal(null)}/>;

    if(modal==="captains"&&fixtureLive)return (
      <CaptainSheet matchId={resume.cfg.matchId}
        home={nameSide(match?.team1)||"Home"} away={nameSide(match?.team2)||"Away"}
        onClose={()=>setModal(null)}/>
    );

    if(modal==="toss")return (
      <TossSheet
        early={fixtureLive&&!!match?.startsAt&&Date.parse(match.startsAt)>Date.now()&&!humanWhen(match.startsAt,match?.time??null)?.startsWith("Today")}
        home={nameSide(match?.team1)} away={nameSide(match?.team2)} scorers={padScorersWords(scorersLine)}
        // A fixture's first two steps are known, and read, not asked (slice 21).
        known={fixtureLive?{
          match:fixtureMatchWords({home:nameSide(match?.team1),away:nameSide(match?.team2),format:match?.format??null,overs:match?.overs??null,
            when:match?.startsAt?humanWhen(match.startsAt,match?.time??null):null}),
          sides:fixtureSidesWords({home:nameSide(match?.team1),away:nameSide(match?.team2),homeCount:sideCounts?.home??null,awayCount:sideCounts?.away??null}),
        }:null}
        answered={tossBackRef.current.at(-1)??null}
        onConfirm={answerToss}
        onClose={()=>setModal(null)}/>
    );

    // TWO_PHONES R3: the second phone's sheet, and the pen-holder's.
    if(modal==="secondAccount"){
      const sa=secondAccount??secondShownRef.current;
      if(!sa)return null;
      return (
        <SecondAccountSheet items={sa.items} sent={sa.sent} sending={sa.sending} error={sa.error}
          onSend={()=>syncRef.current?.settleFork()} onDone={secondDone}/>
      );
    }
    if(modal==="penStands")return (
      <PenStandsSheet count={padStatus?.secondAccount??0} onDone={()=>setModal(null)}/>
    );

    if(modal==="held")return (
      <HeldSheet
        held={sync.heldList??[]}
        events={events}
        innings={innings}
        live={attached}
        onDiscard={discardHeldEvents}
        onRecordAgain={recordHeldAgain}
        onClose={()=>setModal(null)}/>
    );

    if(modal==="handover")return (
      <HandoverSheet onSignIn={onSignIn??null}
        matchId={matchId} device={deviceIdRef.current}
        epoch={syncRef.current?.engine?.epoch}
        pending={sync.pending}
        held={sync.held??0}
        onShowHeld={()=>setModal("held")}
        ballInFlight={scoringCtx!=null}
        takeOnly={otherPhone}
        startTab={sync.reason==="handover_pending"||sync.reason==="verifying"?"take":"hand"}
        onArmed={()=>keepCode(matchId,syncRef.current?.engine?.epoch)}
        onHandedOver={()=>{
          // This device armed it and someone else has now claimed and
          // verified it — its own token is gone. It sends nothing more (a
          // stale lease check would only earn a confusing not_token_holder
          // for a device that already knows it handed over), and nothing it
          // records from here is sent: the log is the other device's now.
          syncRef.current?.handedOver();
          setModal(null);
        }}
        onClaimed={takeHandedOverLog}
        conditionsHash={()=>foldRef.current?(scoringCtxRef.current.conditionsHash??null):undefined}
        onTakenOver={(newEpoch)=>{
          // The token is this device's, under the generation the transfer
          // made — no claim of its own, which would only burn another. What
          // the server had at the claim is marked sent; the rest follows the
          // comparison made at the claim (takeHandedOverLog).
          syncRef.current?.reattach(newEpoch,handoverLogRef.current??[],{rebase:handoverRebaseRef.current});
          handoverLogRef.current=null;
          penTakenRef.current=true;
          keepCode(matchId,null);
        }}
        onCancelled={(newEpoch)=>{
          // The arming device took the token back (the protocol's cancel is
          // its own claim): the same device's continuation, under the new
          // generation.
          keepCode(matchId,null);
          if(newEpoch!=null)syncRef.current?.reattach(newEpoch,[],{rebase:true});
        }}
        onClose={()=>{
          // The pen taken with no innings open: the toss is this phone's question now.
          const ask=penTakenRef.current&&(!tossRef.current||tossBackRef.current.length>0)&&!eventsRef.current.some(l=>standing(l??[]).length>0);
          penTakenRef.current=false;
          setModal(ask?"toss":null);
        }}/>
    );

    // The Laws audit, F7: runs off the bat that did not reach the rope.
    if(modal==="notBoundary")return (
      <NotBoundarySheet
        onRuns={n=>{setModal(null);commitBall("run",n,null,null,null,hubApproach,undefined,{notBoundary:true});}}
        onClose={()=>setModal(null)}/>
    );

    if(modal==="penalty"||modal==="shortRun"){
      const nameOf=id=>id==null?null:(inn?.batsmen?.find(b=>b.id===id)?.name??inn?.bowlers?.find(b=>b.id===id)?.name??String(id));
      return (
        <PenaltySheet
          mode={modal==="shortRun"?"shortRun":"award"}
          innings={innings} events={events} curIn={curIn} ctx={scoringCtxRef.current}
          crease={crease(inn)}
          names={{striker:nameOf(inn?.striker),nonStriker:nameOf(inn?.nonStriker),bowler:nameOf(inn?.bowler)}}
          onAward={awardPenalty}
          onShortRun={recordShortRun}
          onNotInOver={recordNotInOver}
          onClose={()=>setModal(null)}/>
      );
    }

    if(gloves&&modal!=="newOver"&&modal!=="bowler")return <GlovesSheet {...gloves} onClose={()=>sayGloves(null)}/>;
    if(modal==="suspend"||modal==="suspendReplace"||modal==="suspendReport")return (
      <SuspendSheet key={modal}
        view={modal==="suspendReplace"?"replace":modal==="suspendReport"?"report":"reason"}
        innings={innings} events={events} curIn={curIn}
        role={role} matchId={fixtureLive?matchId:null}
        undo={undoLog[undoAt]?.kind===KIND.BOWLER_SUSPENDED?undoKey("Not suspended?"):null}
        onSuspend={recordSuspension}
        onReplace={(id,midOverNow)=>pickBowler(id,undefined,midOverNow)}
        onClose={()=>setModal(null)}/>
    );

    // ── SCRBRD-130 R1: rain. R2: the server's DLS proposal beside the
    // umpires' figures, and offline none, said so (D6). ──
    if(modal==="stop")return <StopSheet onConfirm={stopPlay} onClose={()=>setModal(null)}/>;
    if(modal==="resume"&&inn)return (
      <ResumeSheet overs={inn.overs??match?.overs??20} minOvers={Math.ceil((inn.balls??0)/6)}
        isChase={matchChaseOf(innings,curIn)!=null} target={matchChaseOf(innings,curIn)!=null?(inn.target??null):null}
        propose={proposeDls} why={dlsWhy??"offline"}
        onConfirm={resumePlay} onClose={()=>setModal(null)}/>
    );
    if(modal==="rainEnd"&&inn)return (
      <RainEndSheet isChase={matchChaseOf(innings,curIn)!=null} runs={inn.runs} wickets={inn.wickets} balls={inn.balls}
        propose={proposeDls} why={dlsWhy??"offline"}
        onConfirm={endInningsRain} onClose={()=>setModal(null)}/>
    );
    if(modal==="keeper")return (
      <KeeperSheet keeper={keeperNow} choices={fieldingChoices().filter(p=>p.id!==inn?.bowler)} others={inn?.bowlers??[]} on={inn?.bowler??null}
        bowling={glovesOpen(inn)?.name??null}
        onKeeper={id=>{if(id!==inn?.bowler)addKeeper(id);setModal(null);}}
        onClose={()=>setModal(null)}/>
    );

    if(modal==="retire")return (
      <RetireSheet
        innings={innings} events={events} curIn={curIn}
        onRetire={recordRetireHurt}
        onClose={()=>setModal(null)}/>
    );

    if(modal==="openingBack")return openingBack>0?(
      <OpeningBackSheet what={openingWhat}
        goes={standing(undoLog).map(({ev})=>ev).filter(e=>e.kind!==KIND.INNINGS_START).map(e=>undoWords(e,inn)).filter(Boolean)}
        then={curIn===0?"The toss is asked again, with your answer in it.":isSuperOver(inn)?null:"You go back to the break."}
        onConfirm={takeOpeningBack} onClose={()=>setModal(modalCtx?.openingFrom??null)}/>
    ):null;

    if(modal==="opener")return (
      <BattingOrderSheet
        opening
        squad={getSquad()}
        batsmen={inn?.batsmen||[]} absent={inn?.absent}
        teamKey={inn?.teamKey}
        twelfthMan={inn?.twelfthMan}
        typed={battingTyped} onlyNamed={battingTyped?null:onlyNamedWords("bat")}
        header={(()=>{const line=sideLine("batting");return line||offerDeclare||fixtureSetup||undoOpener||openingKey?<>{undoOpener}{openingKey}{fixtureSetup&&setupKnown}{fixtureSetup&&setupStepFour}{line}{offerDeclare&&<CaptureProfilePicker value={inn.declaredProfile} onChange={declareCapture}/>}</>:null;})()}
        onTimedOut={canTimeOut?recordTimedOut:null}
        resumable={resumeChoices({innings,events},curIn)}
        noteFor={soNotes?id=>soNotes.batters.get(id)??null:null} footer={isSuperOver(inn)?(soNoteWords??NOT_RECORDED_WORDS):null}
        onSend={name=>{
          const hasStriker=!!(inn?.striker);
          const hasNonStriker=!!(inn?.nonStriker);
          if(!hasStriker){addBatsman(name,true);setModalCtx(p=>({...p,openerCount:(p.openerCount||0)+1}));}
          else if(!hasNonStriker){addBatsman(name,false);setModal("bowler");}
          else{addBatsman(name,true);setModal("bowler");}
        }}
        onClose={()=>setModal(null)}/>
    );

    if(modal==="bowler"){
      const lastBowler=inn?.bowlers.find(b=>b.id===modalCtx?.lastBowlerId);
      return (
        <NewOverSheet
          ovNum={0} inn={inn} header={<>{fixtureSetup&&setupStepFour}{sideLine("bowling")}
            <FacesFirst striker={inn?.striker?foldName(inn,inn.striker,null):null} other={inn?.nonStriker?foldName(inn,inn.nonStriker,null):null} onSwap={changeEnds}/>
            {undoOpener&&<div style={{marginBottom:"14px"}}>{undoOpener}</div>}{openingKey}</>}
          prevBowlers={inn?.bowlers||[]}
          bowlingSquad={inn?.bowlingSquad||[]}
          bowlingTeamKey={inn?.bowlingTeamKey}
          typed={bowlingTyped} onlyNamed={bowlingTyped?null:onlyNamedWords("bowl")}
          lastBowlerName={lastBowler?.name||null}
          refuses={bowlerRefusal}
          capWordsFor={conditionsInfo?(balls)=>bowlerCapWords(conditionsInfo,balls):null}
          noteFor={soNotes?id=>soNotes.bowlers.get(id)??null:null} footer={soNoteWords}
          keeper={keeperNow} keeperChoices={fieldingChoices()} onKeeper={addKeeper}
          gloves={gloves}
          onClose={()=>setModal(null)}
          onConfirm={name=>pickBowler(name)}/>
      );
    }

    if(modal==="wicket"){
      // Build fielding squad objects from bowlingTeamKey or bowlingSquad names
      const bowlingTeamKey=inn?.bowlingTeamKey;
      const teamData=INT_TEAMS[bowlingTeamKey];
      // The keeper on the record is the WK (SCRBRD-126). A real squad is
      // {id, name}: entry() reads either shape, as the bowler sheet does.
      // The man bowling is no keeper, whatever his squad says of him.
      const asKeeper=(p)=>keeperNow&&(p.id===keeperNow.id||p.name===keeperNow.name)?{...p,role:"WK"}
        :p.role==="WK"&&(p.id??p.name)===inn?.bowler?{...p,role:"BOWL"}:p;
      const fieldingSquad=teamData
        ?teamData.players.filter((_,i)=>i<11).map(p=>keeperNow&&p.role==="WK"&&p.name!==keeperNow.name?{...p,role:"FIELD"}:asKeeper(p))
        :(inn?.bowlingSquad||[]).map(p=>asKeeper({...entry(p),role:"BOWL"}));
      return (
        <WicketSheet
          batName={inn?.batsmen.find(b=>b.id===inn.striker)?.name||"Batsman"}
          striker={inn?.striker!=null?{id:inn.striker,name:inn.batsmen.find(b=>b.id===inn.striker)?.name??String(inn.striker)}:null}
          nonStriker={inn?.nonStriker!=null?{id:inn.nonStriker,name:inn.batsmen.find(b=>b.id===inn.nonStriker)?.name??String(inn.nonStriker)}:null}
          fieldingSquad={fieldingSquad}
          edition={lawsEdition({innings,events})}
          gloves={glovesOpen(inn)?{rows:glovesRows(inn.bowler),others:inn.bowlers??[],on:inn.bowler}:null}
          behind={modalCtx?.placement?.closePosition==="keeper"}
          keeper={keeperNow} twelfth={fieldingTwelfth} extra={modalCtx?.extra??null} freeHit={!!inn?.freeHit}
          onClose={()=>{setModal(null);setModalCtx({});setScoringCtx(null);setSelShot(null);resetHub();}}
          onConfirm={(mode,fielder,extra)=>{confirmWicket(mode,fielder,extra);}}/>
      );
    }

    if(modal==="newBatsman"||modal==="newBatsmanThenOver"){
      const isThenOver=modal==="newBatsmanThenOver";
      return (
        <BattingOrderSheet
          header={undoHere} noMore={noMore} onNoMore={isSuperOver(inn)?null:sideSays}
          squad={getSquad()}
          batsmen={inn?.batsmen||[]} absent={inn?.absent}
          teamKey={inn?.teamKey}
          twelfthMan={inn?.twelfthMan}
          typed={battingTyped} onlyNamed={battingTyped?null:onlyNamedWords("bat")}
          onTimedOut={canTimeOut?recordTimedOut:null}
          resumable={resumeChoices({innings,events},curIn)}
          resumableWithConsent={consentChoices({innings,events},curIn)}
          noteFor={soNotes?id=>soNotes.batters.get(id)??null:null} footer={soNoteWords}
          onSend={(name,opts)=>{
            // To the END THAT IS EMPTY. This sent every new batter to the
            // striker's end, which is right only when the striker was out
            // mid-over: after a wicket on the last ball the survivor has
            // already changed ends, and after the non-striker is out the
            // striker is still in — naming the new man as striker dropped a
            // not-out batter from the crease, and the server refused it
            // (crease_occupied). Retired out and a run out's end make an
            // empty non-striker's end ordinary (SCRBRD-081, SCRBRD-069).
            addBatsman(name,inn?.striker==null,opts);
            if(isThenOver)setModal("newOver");else setModal(null);
          }}
          onClose={()=>setModal(null)}/>
      );
    }

    if(modal==="newOver"){
      const lastBowler=inn?.bowlers.find(b=>b.id===modalCtx?.lastBowlerId);
      return (
        <NewOverSheet
          ovNum={Math.floor((inn?.balls||0)/6)} inn={inn}
          header={midOver?null:undoHere&&<div style={{marginBottom:"14px"}}>{undoHere}</div>} calls={calls} onCall={umpireAsk}
          prevBowlers={inn?.bowlers||[]}
          bowlingSquad={inn?.bowlingSquad||[]}
          bowlingTeamKey={inn?.bowlingTeamKey}
          typed={bowlingTyped} onlyNamed={bowlingTyped?null:onlyNamedWords("bowl")}
          lastBowlerName={lastBowler?.name||null}
          refuses={bowlerRefusal}
          capWordsFor={conditionsInfo?(balls)=>bowlerCapWords(conditionsInfo,balls):null}
          why={suspensionRefusalWords}
          // "Suspended" mid-over is the umpires' suspension: its own sheet,
          // which records it and then asks who finishes the over.
          onSuspended={midOver?()=>setModal("suspend"):null}
          midOver={midOver}
          keeper={keeperNow} keeperChoices={fieldingChoices()} onKeeper={addKeeper}
          gloves={gloves}
          onClose={()=>setModal(null)}
          onConfirm={pickBowler}/>
      );
    }

    if(modal==="superOver"&&offer.state==="available")return (
      <SuperOverSheet offer={offerShown} onStart={startSuperOver} onClose={()=>setModal(null)}
        notes={offer.n>1?[`${offerShown.standard.team} and ${offerShown.other.team} have played ${offer.n-1} ${offer.n-1===1?"super over":"super overs"} already.`]:[]}/>
    );

    if(modal==="superOverChase"){
      const first=innings[curIn-1];
      if(!first)return null;
      return (
        <Innings2Sheet
          title={superOverTitle(first.superOver)}
          lead={`${nameSide(first.battingTeam)} made ${first.runs} for ${first.wickets}.`}
          target={first.runs+1}
          teamName={nameSide(first.bowlingTeam)}
          overs={first.overs??1}
          declared={first.declaredProfile??null}
          startLabel="Start the chase →" undo={takeBackKey}
          onClose={()=>setModal(null)}
          onStart={(captureProfile)=>{
            emitAt(curIn,superOverChaseStart(first,{captureProfile:captureProfile??undefined}));
            setModal("opener");
          }}/>
      );
    }

    if(modal==="inningsReview")return (
      <InningsReviewSheet
        inn={inn} inningsNo={curIn+1}
        label={isSuperOver(inn)?`${superOverTitle(inn.superOver)}, ${pairPlace(innings,curIn)} innings`:null}
        calls={calls} onCall={umpireAsk} fixWhat={undoAt>=0&&undoLog[undoAt]?.kind!==KIND.BALL?undoWhat:null}
        onNotLast={!isSuperOver(inn)&&inn?.endReason===INNINGS_END_REASON.ALL_OUT&&!inn.lastIn&&(inn.sideSize??11)<11
          ?()=>sideSays(sideOf({innings,events},curIn,{size:inn.sideSize+1,absent:inn.absent.map(p=>p.id)})):null}
        onSide={!isSuperOver(inn)&&inn?.endReason!==INNINGS_END_REASON.OVERS?()=>setModal("side"):null}
        onConfirm={closeInnings}
        onFixLastBall={()=>{undoLastBall();setModal(null);}}
        onClose={()=>setModal(null)}/>
    );

    if(modal==="umpireAsk"&&modalCtx?.ask)return (
      <UmpireAskSheet ev={modalCtx.ask} inn={inn} bowlerName={calls.bowlerName}
        onYes={()=>umpireSays(modalCtx.ask)} onNo={()=>setModal(modalCtx.back??null)}/>
    );

    if(modal==="side"&&inn)return (
      <BattingSideSheet inn={inn} team={nameSide(inn.battingTeam)} ask={(said)=>sideOf({innings,events},curIn,said)}
        onConfirm={sideSays} onClose={()=>setModal(null)}/>
    );

    if(modal==="declare"&&inn)return (
      <DeclareSheet runs={inn.runs} wickets={inn.wickets} team={nameSide(inn.battingTeam)}
        onDeclare={declareInnings} onClose={()=>setModal(null)}/>
    );

    // A Two-Day's second or third innings (twoInnings.js): no chase. The
    // third asks who bats — the side that batted first, or, the follow-on
    // enforced, the side that batted second again.
    if(modal==="nextInnings"&&twoInn&&(curIn===1||curIn===2)){
      const lead=firstInningsLead(innings);
      return (
        <NextInningsSheet undo={takeBackKey} inningsNo={curIn+1} innings={shownInnings} followOnOffered={curIn===2&&lead>0} lead={lead}
          plan={(followOn)=>{const p=nextInningsPlan(innings,curIn,{followOn});return p&&{...p,battingTeam:nameSide(p.battingTeam)};}}
          declared={innings[curIn]?.declaredProfile??innings[0]?.declaredProfile??null}
          onClose={()=>setModal(null)}
          onStart={(captureProfile,followOn)=>{
            const p=nextInningsPlan(innings,curIn,{followOn});
            if(!p)return;
            emit(inningsStart({battingTeam:p.battingTeam,bowlingTeam:p.bowlingTeam,teamKey:p.teamKey,bowlingTeamKey:p.bowlingTeamKey,
              squad:p.squad,bowlingSquad:p.bowlingSquad,twelfthMan:p.twelfthMan,
              overs:innings[curIn]?.overs||innings[0]?.overs||match?.overs||20, side:listOf(p.teamKey),
              captureProfile:captureProfile??undefined}));
            setModal("opener");
          }}/>
      );
    }

    // A Two-Day's fourth innings is the chase: its side and its target are
    // the plan's (the runs it trails by, plus one).
    if(modal==="innings2"&&twoInn&&curIn===3){
      const p=nextInningsPlan(innings,3);
      if(p)return (
        <Innings2Sheet target={p.target} teamName={nameSide(p.battingTeam)} overs={innings[2]?.overs||match?.overs||20}
          declared={innings[3]?.declaredProfile??innings[0]?.declaredProfile??null}
          title="Fourth innings" startLabel="Start the 4th innings →" undo={takeBackKey}
          onClose={()=>setModal(null)}
          onStart={(captureProfile,umpires)=>{
            emit(inningsStart({battingTeam:p.battingTeam,bowlingTeam:p.bowlingTeam,teamKey:p.teamKey,bowlingTeamKey:p.bowlingTeamKey,
              squad:p.squad,bowlingSquad:p.bowlingSquad,twelfthMan:p.twelfthMan,
              overs:umpires?.overs??(innings[2]?.overs||match?.overs||20), side:listOf(p.teamKey),
              target:umpires?.target??p.target,captureProfile:captureProfile??undefined}));
            setModal("opener");
          }}/>
      );
    }

    const chase=chaseOvers(innings[0],innings[1]?.overs||match?.overs||20);
    if(modal==="innings2")return (
      <Innings2Sheet
        target={(innings[0]?.runs||0)+1}
        teamName={nameSide(innings[1]?.battingTeam||innings[0]?.bowlingTeam||match?.team2)||""}
        overs={chase.overs} cutFrom={chase.cutFrom}
        declared={innings[1]?.declaredProfile??innings[0]?.declaredProfile??null}
        note={innings[1]?.penaltyCarried>0
          ?`${nameSide(innings[1].battingTeam)} start their innings on ${innings[1].penaltyCarried} (penalty runs).`
          :pendingCredits(shownInnings).map(p=>`${p.words} (penalty runs).`).join(" ")||null}
        // SCRBRD-130 R1: after a rain-affected first innings the umpires' figures open at once.
        rain={(innings[0]?.interruptions?.length??0)>0||innings[0]?.revised!=null}
        propose={proposeDls} why={dlsWhy??"offline"} undo={takeBackKey}
        onClose={()=>setModal(null)}
        onStart={(captureProfile,umpires)=>{
          // SCRBRD-063. The second innings never got its own INNINGS_START —
          // nothing set inn.target, so inningsOverReason() could never return
          // target_reached, and a chase that reached its target just kept
          // being scored. A plain REVISION event would set the target without
          // that risk, but it also flags the innings `revised` — the pad
          // would show a "(revised)" badge on a normal chase that was never
          // touched by rain or an umpire, which is worse than the bug it
          // would fix. So this re-declares INNINGS_START, sourcing every
          // field from `innings[1]` first: the from-scratch match setup
          // already gave this innings its real team/squad data up front
          // (`startMatch`'s `open2`), so re-declaring it here from itself is
          // a no-op except for adding the one field that was always missing.
          // Only the real-fixture resume path — which never emits an
          // INNINGS_START for innings 1 at all — falls through, and it falls
          // through to the FIRST innings with its sides swapped, not to
          // `match`: on a live fixture the toss decides who batted first
          // (SCRBRD-067), so team2 is not necessarily batting now. Whoever
          // bowled then bats now, with the squad they bowled with — the home
          // roster when the away side batted first, none (typed names) when
          // it did not — and the side that batted first bowls with its own.
          emit(inningsStart({
            battingTeam: innings[1]?.battingTeam || innings[0]?.bowlingTeam || match?.team2,
            bowlingTeam: innings[1]?.bowlingTeam || innings[0]?.battingTeam || match?.team1,
            teamKey: innings[1]?.teamKey || innings[0]?.bowlingTeamKey || match?.teamKey2 || match?.team2,
            bowlingTeamKey: innings[1]?.bowlingTeamKey || innings[0]?.teamKey || match?.teamKey1 || match?.team1,
            squad: innings[1]?.squad?.length ? innings[1].squad : (innings[0]?.bowlingSquad ?? []),
            bowlingSquad: innings[1]?.bowlingSquad?.length ? innings[1].bowlingSquad : (innings[0]?.squad ?? []),
            twelfthMan: innings[1]?.twelfthMan ?? null,
            side: listOf(innings[1]?.teamKey || innings[0]?.bowlingTeamKey || match?.teamKey2 || match?.team2),
            // SCRBRD-130 R1: the umpires' figures when the break gave them.
            overs: umpires?.overs ?? chase.overs,
            target: umpires?.target ?? ((innings[0]?.runs || 0) + 1),
            // What the break chose (SCRBRD-039). Left off when nothing was
            // chosen: absence keeps whatever innings[1] already declared.
            captureProfile: captureProfile ?? undefined,
          }));
          setModal("opener");
        }}/>
    );

    if(modal==="practiceWeather"&&practice)return (
      <PracticeWeatherSheet record={practice} innings={curIn} balls={inn?.balls??0}
        position={practice.match?.venue?.lat!=null?{lat:practice.match.venue.lat,lon:practice.match.venue.lon}:null}
        onSave={saveWeather} onClose={()=>setModal(null)}/>
    );

    if(modal==="editOrder")return (
      <BattingOrderSheet
        squad={getSquad()}
        batsmen={inn?.batsmen||[]} absent={inn?.absent}
        teamKey={inn?.teamKey}
        twelfthMan={inn?.twelfthMan}
        typed={battingTyped} onlyNamed={battingTyped?null:onlyNamedWords("bat")}
        resumable={resumeChoices({innings,events},curIn,true)}
        resumableWithConsent={consentChoices({innings,events},curIn,true)}
        onSend={(name,opts)=>{addBatsman(name,true,opts);setModal(null);}}
        onClose={()=>setModal(null)}/>
    );

    return null;
  };

  // N4: before any screen that would show a score this pad cannot work out.
  if(mustUpdate&&(screen==="match"||screen==="result"))return (<><GS/><ExitBar onExit={onExit} to={backTo}/><PadUpdate/></>);

  /* ── Result ── */
  if(screen==="result"){
    // The result as the engine words it (describeResult → resultWords): a
    // win by runs or wickets, a tie, and — SCRBRD-114 phase 3b — a tie
    // settled by a super over, with the pair's lines under the match's own.
    // The hand-made version below is for a pad with nothing to fold.
    const res=describeResult(shownInnings,{conditions:matchConditions});
    const i1=shownInnings[0],i2=shownInnings[1];
    const win1=i1&&i2&&i1.runs>i2.runs,tie=i1&&i2&&i1.runs===i2.runs;
    const winner=tie?"Match Tied":win1?i1.battingTeam:i2?.battingTeam;
    const margin=win1?`by ${i1.runs-(i2?.runs||0)} runs`:i2?`by ${10-i2.wickets} wickets`:"";
    // A Pilot Match called off with no result the engine can word (the first
    // innings cut short, review S2): said as that, never a margin read off a
    // second innings nobody batted.
    const said=res?.text??(pilotMode&&callOffNow?"No result: the match was called off":null);
    const pairs=superOversOf(innings);
    // Redesign slice 4 (Flow D): on a fixture, the scorer's end or the coach's
    // Confirm the result. Worked out once, so the one primary is the panel's.
    // A check book finishes nothing: the match is the pen's (SECOND_SCORER §2.4).
    const fixtureEnd=live&&!checkBook&&matchId&&!practiceMode&&offer.state!=="available";
    const finishAs=fixtureEnd?finishOffer(match?.schoolId,match?.teamCode):null;
    const gateBack=finishAs&&finishAs!=="finish"&&onExit?onExit:null;
    // The balls that stand on this pad's log (a ball taken back by undo is voided, not counted).
    const voided=voidedIds(events.flat().filter(Boolean));
    const ballsHere=events.flat().filter(e=>e?.kind==="ball"&&!voided.has(e.id)).length;
    return (<SideNameContext.Provider value={nameSide}>
      <ExitBar onExit={onExit} to={backTo}/>
      <div style={{minHeight:"100vh",background:D.base,padding:"24px",display:"flex",flexDirection:"column",alignItems:"center"}}>
        <GS/>
        {renderModal()}
        <div style={{width:"100%",maxWidth:"920px"}}>
          {demo&&<div style={{marginBottom:"16px",textAlign:"center"}}><DemoLabel/></div>}
          {practiceMode&&<div style={{marginBottom:"16px",textAlign:"center"}}>{pilotMode?<PilotLabel/>:<PracticeLabel/>}</div>}
          <Glass style={{padding:"36px",textAlign:"center",marginBottom:"28px"}}>
            <div style={{fontFamily:D.head,fontSize:"12px",fontWeight:700,color:D.textMuted,letterSpacing:"0.2em",textTransform:"uppercase",marginBottom:"12px"}}>
              {offer.state==="available"?"Not yet decided":"Match Complete"}
            </div>
            {said
              ?<div data-testid="pad-result" style={{fontFamily:D.body,fontSize:"clamp(22px,4vw,34px)",fontWeight:700,lineHeight:1.25,color:D.textPrimary,marginBottom:"6px",overflowWrap:"anywhere"}}>{said}</div>
              :<>
                <div style={{fontFamily:D.mono,fontSize:"clamp(28px,5vw,48px)",fontWeight:500,color:D.textPrimary,marginBottom:"6px"}}>{winner}</div>
                {!tie&&<div style={{color:D.emerald,fontSize:"16px",fontFamily:D.body,fontWeight:500}}>{margin}</div>}
              </>}
          </Glass>
          {/* Slice 4: the scorer's end, or the coach's Confirm, under the result on the first screen, not past both scorecards. */}
          {fixtureEnd&&(finishAs==="finish"
            ?<FinishMatch matchId={matchId} engine={()=>syncRef.current?.engine??null}
               left={(padStatus?.pending??0)+(padStatus?.tossPending?1:0)} sending={!!padStatus?.syncing}
               attached={!!padStatus?.attached} reason={padStatus?.reason??null} onDone={()=>setResultSent(true)}/>
            :<FinishGate offer={finishAs} onSignIn={onSignIn??null} online={padStatus?.online!==false}
               balls={ballsHere} pending={(padStatus?.pending??0)+(padStatus?.held??0)+(padStatus?.tossPending?1:0)} onBack={gateBack} backTo={backTo}
               released={!!padStatus?.released}/>)}
          {takeBackKey&&<div style={{marginBottom:"28px"}}>{takeBackKey}</div>}
          {/* A tied match: the button where a super over may start, the
              engine's words where it may not (the tie stands). */}
          {offer.state!=="none"&&<div style={{marginBottom:"28px"}}><SuperOverOffer offer={offerShown} onStart={()=>setModal("superOver")}/></div>}
          {!demo&&suspensions.length>0&&<ReportOffer count={suspensions.length} onOpen={()=>setModal("suspendReport")}/>}
          {/* One column at a phone's width (the scorer review: the result screen scrolled sideways at 390). */}
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,340px),1fr))",gap:"20px",marginBottom:"28px",minWidth:0}}>
            {[0,1].map(ii=>innings[ii]&&<ErrorBoundary key={ii} name="scorecard"><ScorecardPanel innings={innings} idx={ii}/></ErrorBoundary>)}
          </div>
          {/* Each super over under the match's innings, never mixed into them. */}
          {pairs.map(p=>(
            <section key={p.n} data-testid={`pad-superover-card-${p.n}`} aria-label={superOverTitle(p.n)} style={{marginBottom:"28px"}}>
              <h2 style={{...T.role.label,color:T.content.secondary,margin:`0 0 ${T.space.sm}`}}>{superOverTitle(p.n)}</h2>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"20px"}}>
                {p.at.map(ii=><ErrorBoundary key={ii} name="super over scorecard"><ScorecardPanel innings={innings} idx={ii}/></ErrorBoundary>)}
              </div>
            </section>
          ))}
          {/* db/130: a fixture's match is finished on the server by whoever
              holds scoring.finalise at the home side — offered here, decided
              there. Not for a practice match (its own record) or a tie still
              waiting on its super over. */}
          {/* A Pilot Match is finished on SCRBRD by its scorer (§7.3): from
              then on its clocks run from its last ball, and nothing more is
              taken into its log. */}
          {pilotMode&&live&&matchId&&offer.state!=="available"&&callOffNow&&(
            <PilotCallOff matchId={matchId} code={callOffNow.code} at={callOffNow.at}
              attached={!!padStatus?.attached} pending={padStatus?.pending??0} held={padStatus?.held??0} seal={callOffSeal(callOffNow)}
              done={practice?.pilot?.abandoned===true||practice?.pilot?.finished===true}
              onDone={async(status)=>{const r=await recordWrite(matchId,"that it was called off",()=>updatePilotState(matchId,status==="finished"
                ?{finished:true,finishedAt:callOffNow.at}:{abandoned:true,finishedAt:callOffNow.at}));if(r)setPractice(r);}}/>
          )}
          {pilotMode&&live&&matchId&&offer.state!=="available"&&!callOffNow&&(
            <PilotFinish matchId={matchId} attached={!!padStatus?.attached} left={(padStatus?.pending??0)+(padStatus?.held??0)}
              lastAt={Math.max(0,...events.flat().map(e=>Number.isFinite(e?.clientTs)?e.clientTs:0))}
              done={practice?.pilot?.finished===true}
              onDone={async()=>{const r=await recordWrite(matchId,"that it was finished",()=>updatePilotState(matchId,{finished:true,finishedAt:Date.now()}));if(r)setPractice(r);}}/>
          )}
          {/* §2.5 step 6: at the result of a Practice or Pilot Match, an
              account with no school is asked once; never during play. */}
          {practiceMode&&onJoinSchool&&offer.state!=="available"&&(
            <div data-testid="pad-join-school" style={{display:"flex",flexDirection:"column",alignItems:"center",gap:T.space.sm,marginBottom:"28px",textAlign:"center"}}>
              <p style={{...T.role.body,color:T.content.secondary,margin:0}}>Staff on the school's list are let in at once; anyone else sends the school a request.</p>
              <Btn variant="tonal" size="lg" data-testid="pad-join-school-open" onClick={onJoinSchool}>Scoring for a school? Join it</Btn>
            </div>
          )}
          <div style={{textAlign:"center",display:"flex",gap:"12px",justifyContent:"center",flexWrap:"wrap"}}>
            {practiceMode&&(
              <Btn variant="tonal" size="lg" data-testid="practice-save-scorecard" onClick={saveScorecard}>
                Save the scorecard
              </Btn>
            )}
            {/* One primary: where the scorer's end has its "Back to Today" (named for where he came from), this is not drawn. */}
            {!gateBack&&<Btn variant="primary" size="lg" onClick={()=>{if(demo){onStartAgain?.();return;}if(homeOnly){onExit?.();return;}setScreen("setup");setEvents([[],[]]);setCurIn(0);setMatch(null);setPractice(null);setSelSeg(null);}}>
              {demo?"Start again":homeOnly?"Back home":practiceMode?"Back to the start":"New Match"}
            </Btn>}
          </div>
        </div>
      </div>
    </SideNameContext.Provider>);
  }

  // SCORER_MISSING D3: a late check book waits for the over in play to end, then joins from the next.
  if(joinWait&&screen!=="match")return (<><GS/><ExitBar onExit={onExit} to={backTo}/><div role="status" data-testid="check-join-wait" style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:"16px",textAlign:"center",background:T.surface.canvas,color:T.content.primary,...T.role.body}}>
    {`Check book · joining from the start of over ${joinWait}. The over in play is the pen's; yours starts with the next.`}</div></>);
  // A live fixture while hydration reads it (audit slice 2), or saying it could not.
  if(screen==="opening")return (<><GS/>{!openFailed&&<ExitBar onExit={onExit} to={backTo}/>}<PadOpening cfg={resume?.cfg} failed={openFailed} backTo={backTo} onExit={onExit}
    onRetry={()=>{setOpenFailed(false);setOpenTry(t=>t+1);}}/></>);
  if(screen==="practice")return (<><GS/><PracticeSetup onStart={startPractice} onCancel={homeOnly?()=>onExit?.():()=>setScreen("setup")} pilot={pilotNow}/></>);
  // homeOnly: never the start screen (above); a match still opening, or on its way home.
  if(screen==="setup"&&homeOnly)return (<><GS/><ExitBar onExit={onExit} to={backTo}/><div role="status" data-testid="pad-opening" style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:T.surface.canvas,color:T.content.secondary,...T.role.body}}>Opening…</div></>);
  if(screen==="practice-list")return (<><GS/><PracticeList onBack={()=>setScreen("setup")} onResume={resumePractice}/></>);
  if(screen==="pilot-list")return (<><GS/><PilotList onBack={()=>setScreen("setup")} onResume={resumePractice}/></>);
  if(screen==="setup")return (<><GS/><SetupScreen onStart={startMatch}
    practice={{offer:practiceOffer,onStart:()=>setScreen("practice"),onList:()=>setScreen("practice-list"),onResume:resumePractice,
      onPilotList:(pilotNow?.sync||pilotHere>0)?()=>setScreen("pilot-list"):null}} exit={<ExitKey onExit={onExit} to={backTo}/>}/></>);

  // Slice 13 (Flow E): one screen, before any toss sheet. The toss sheet the
  // opening set waits behind it; only the handover sheet is drawn over it.
  if(otherPhone)return (
    <SideNameContext.Provider value={nameSide}>
      <GS/>
      {modal==="handover"&&renderModal()}
      <OtherPhoneScreen match={match} holder={holder} reason={padStatus?.reason??null} onExit={onExit} backTo={backTo}
        onCode={()=>setModal("handover")}
        onWatch={onWatch&&matchId?()=>onWatch(matchId):null}
        onCheck={checkHolder} checking={checkingHolder} silent={holderSilent}
        // A lapsed hold (Kameel, 25 Nov 2026): the banner's own confirmed take-over and the server's last ball, unchanged.
        onSignIn={onSignIn&&padStatus?.online&&(padStatus.reason==="not_signed_in"||padStatus.reason==="session_expired")?onSignIn:null}
        lastAt={clockOf(padStatus?.heldElsewhere?.at)}
        onTakeOver={padStatus?.reason==="held_elsewhere"?()=>syncRef.current?.attach("takeover"):null}
        // SECOND_SCORER C2: another phone holds the pen, and this scorer may keep the check book.
        onKeepCheckBook={checkMay&&onKeepCheckBook?keepCheckBook:null} keepError={keepError}/>
    </SideNameContext.Provider>
  );

  /* ── MATCH SCREEN ── */
  const NAV=[{id:"score",icon:"bat",label:"Score"},{id:"cards",icon:"scorebook",label:"Cards"},{id:"analysis",icon:"chart-column",label:"Analysis"},{id:"history",icon:"scroll-text",label:"History"}];
  const target2=chaseOf(innings,curIn)?.target??null;
  const pendingPenalty=pendingCredits(shownInnings);
  // Handover: offered to whoever holds the token, and to whoever's own claim
  // was refused because one is already pending (to take it) — anyone else
  // has nothing to do here.
  const takeOver=sync.reason==="handover_pending"||sync.reason==="verifying";
  // A Pilot Match is never handed to another person (PILOT_MATCH_PHASE2
  // §3.1): its holder is always its owner; another phone is a Take over.
  // Nor is a check book: it is its keeper's own, and holds no pen to give
  // (lib/checkBook.js; `attached` there is his book being open).
  const showHandover=(attached||takeOver)&&!pilotMode&&!checkBook;
  // At a desktop or a tablet on its side, the board and its state sit beside
  // the pad instead of above it (the `pad-split` rule in GS).
  const split=activeTab==="score"&&uiMode==="focus";

  /* Drag-to-reorder cards in score tab */
  const handleCardDragStart=(e,id)=>{cardDragRef.current=id;e.dataTransfer.effectAllowed="move";};
  const handleCardDragOver=(e,id)=>{
    e.preventDefault();
    if(!cardDragRef.current||cardDragRef.current===id)return;
    const from=cardOrder.indexOf(cardDragRef.current);
    const to=cardOrder.indexOf(id);
    if(from<0||to<0)return;
    const next=[...cardOrder];next.splice(from,1);next.splice(to,0,cardDragRef.current);
    setCardOrder(next);
  };
  const handleCardDrop=()=>{cardDragRef.current=null;};

  // Full capture's cards: beside the pad on a wide screen, in the drawer on a phone.
  const proCards=uiMode==="pro"&&(
    <div style={{display:"flex",flexDirection:"column",gap:"12px"}}>
      <ProCards inn={inn} innings={innings} events={events} setModal={setModal} fieldView={fieldView} setFieldView={setFieldView}
        hidden={hidden} toggleLine={toggleLine}/>
      <div style={{display:"flex",alignItems:"center",gap:"6px",padding:"2px 0"}}>
        <span style={{fontFamily:T.type.body,fontSize:"13px",color:T.content.secondary}}>Drag the cards to reorder them</span>
        <button onClick={()=>{setModal(null);setUiMode("focus");}} className="pressBtn os-state" style={{marginLeft:"auto",minHeight:"44px",padding:`0 ${T.space.md}`,borderRadius:T.radius.md,background:"transparent",border:`1px solid ${T.line.strong}`,color:T.content.primary,fontFamily:T.type.body,fontSize:"15px",fontWeight:600,cursor:"pointer"}}>Focus mode</button>
      </div>
      {cardOrder.map(cardId=>{
        const dragProps={
          draggable:true,
          onDragStart:e=>handleCardDragStart(e,cardId),
          onDragOver:e=>handleCardDragOver(e,cardId),
          onDrop:handleCardDrop,
          style:{cursor:"grab",transition:"opacity .15s"},
        };
        if(cardId==="scoring")return (
          <div key="scoring" {...dragProps}>
            <ErrorBoundary name="scorecard"><ScorecardPanel innings={innings} idx={curIn}/></ErrorBoundary>
            {curIn===1&&innings[0]&&<div style={{marginTop:"12px"}}><ErrorBoundary name="first innings scorecard"><ScorecardPanel innings={innings} idx={0}/></ErrorBoundary></div>}
          </div>
        );
        if(cardId==="partnership")return (
          <div key="partnership" {...dragProps}>
            <ErrorBoundary name="partnership"><PartnershipCard inn={inn}/></ErrorBoundary>
          </div>
        );
        if(cardId==="commentary")return (
          <div key="commentary" {...dragProps}>
            <ErrorBoundary name="runs per over">
              <Sourced line={ballsLine("This innings", inn?.balls ?? 0)} testid="source-line-pad-manhattan">
                <ManhattanChart inn={inn} match={match} projection={chartProj[curIn]}/>
              </Sourced>
            </ErrorBoundary>
          </div>
        );
        return null;
      })}
    </div>
  );

  const waitWords=(w=>w&&onlyWaits(w)?w:null)(live&&!checkBook?bannerFor(padStatus,match,asideCount,bannerExtra):null);
  waitRef.current=waitWords;

  return (
    <SideNameContext.Provider value={nameSide}>
      <GS/>
      {freeHit&&freeHitSeen!==(inn.ballLog?.length??0)&&<FreeHitBanner onDismiss={()=>setFreeHitSeen(inn.ballLog?.length??0)}/>}
      {inn?.complete&&!inningsClosed&&!modal&&<InningsOverBanner onReview={()=>setModal("inningsReview")}/>}
      {renderModal()}
      <div className="pad-page" style={{background:T.surface.canvas}}>
        {/* The title bar: one row that fits a phone (DESIGN_DIRECTION §4) —
            back, the match, the handover when there is one, and the pad's
            menu, which holds everything occasional. The score is not here:
            it is on the board, once. */}
        <header ref={titleRow} data-testid="pad-titlebar" style={{position:"sticky",top:0,zIndex:100,minHeight:"52px",
          display:"flex",alignItems:"center",gap:T.space.sm,padding:`1px ${T.space.sm}`,
          background:T.surface.base,borderBottom:`1px solid ${T.line.normal}`}}>
          <ExitKey onExit={onExit} to={backTo}/>
          <div data-title="" style={{flex:1,minWidth:0}}>
            {/* The two sides' names wrap on a narrow phone rather than end in an ellipsis: which match this is matters more than one line (I32).
                Never in the middle of a word: where one does not fit, the match goes under the keys (pad.jsx useTitleRow). */}
            <h1 style={{margin:0,fontFamily:T.type.body,fontSize:"16px",fontWeight:600,lineHeight:1.2,color:T.content.primary}}>
              <span className="pad-sides-full">{nameSide(match?.team1)} v {nameSide(match?.team2)}</span>
              <span className="pad-sides-short">{codeSide(match?.team1)} v {codeSide(match?.team2)}</span>
            </h1>
            {/* The state, in the title bar (Kameel, 26 Dec 2026): the SCRBRD-078 words, how a scorer knows the balls
                are safe, on every tab and never off the screen. */}
            <div data-testid="pad-state" className="pad-state">{demo?<DemoLabel/>:<SyncPill sync={sync} storage={saveState.kind} onOpenHeld={()=>setModal("held")} onOpenWait={waitWords?()=>setModal("waiting"):null}/>}</div>
            {practiceMode&&(pilotMode
              ?<PilotLabel compact saved={saveState.savedAt?savedClock(saveState.savedAt):null}/>
              :<PracticeLabel compact saved={saveState.savedAt?savedClock(saveState.savedAt):null}/>)}
            {/* §3.3 step 2: a Pilot Match the server would not take, kept here. */}
            {practiceMode&&!pilotMode&&practice?.demotedFromPilot&&(
              <p data-testid="pilot-refused" role="status" style={{margin:0,fontFamily:T.type.body,fontSize:"13px",lineHeight:1.35,color:T.content.secondary}}>{PILOT_WORDS.refused}</p>
            )}
            {practiceMode&&<PracticeWeatherChip {...weatherChip(practice)}/>}
          </div>
          {/* A code waiting to be entered is asked for here; handing over is in the menu, once or twice a match. */}
          {showHandover&&takeOver&&(
            <button onClick={()=>setModal("handover")} className="pressBtn os-state" data-testid="open-handover"
              title="A handover is pending — enter the code"
              style={{flexShrink:0,minHeight:"44px",padding:`0 ${T.space.sm}`,borderRadius:T.radius.md,cursor:"pointer",
                background:T.semantic.warning,border:`1px solid ${T.semantic.warning}`,
                fontFamily:T.type.body,fontSize:"15px",fontWeight:600,whiteSpace:"nowrap",color:inkOn(T.semantic.warning)}}>
              Take over
            </button>
          )}
          {!demo&&<SoundKey level={talk.level} speaks={talk.talking} loading={talk.loading} silent={talk.silent} onOpen={()=>{talk.hush();setModal("sound");}}/>}
          {/* The menu, ordered by what happened (redesign slice 22): its
              contents are padMenuGroups(), one pure function of the innings
              state; each item's handler is the one it always had. */}
          <PadMenu>{close=>{
            const act={
              "pad-basic-scoring":()=>{toggleBasic();close();},
              "demo-start-again":()=>{close();onStartAgain?.();},
              "opening-back":()=>{close();askOpeningBack();},
              "open-handover":()=>{close();setModal("handover");},
              "pad-pro-mode":()=>{setUiMode(m=>m==="pro"?"focus":"pro");setActiveTab("score");close();},
              "pad-say":()=>talk.choose(talk.on?"taps":"voice",inn),
              "pad-display":()=>{close();setModal("display");},
              "pad-captains":()=>{close();setModal("captains");},
              "pad-play-stopped":()=>{close();setModal("stop");},
              "pad-drinks":()=>{close();markDrinks();},
              "pad-play-resume":()=>{close();setModal("resume");},
              "revise-innings":()=>{close();setModal("revise");},
              "pad-declare":()=>{close();setModal("declare");},
              "pad-penalty":()=>{close();setModal("penalty");},
              "pad-short-run":()=>{close();setModal("shortRun");},
              "pad-umpire-over":()=>{close();umpireAsk(calls.over);},
              "pad-one-more":()=>{close();umpireAsk(calls.oneMore);},
              "pad-side":()=>{close();setModal("side");},
              "pad-changed-ends":()=>{close();changeEnds();},
              "pad-not-boundary":()=>{close();if(guardReady())setModal("notBoundary");},
              "pad-suspend":()=>{close();setModal("suspend");},
              "pad-retire-hurt":()=>{close();setModal("retire");},
              "pad-keeper":()=>{close();setModal("keeper");},
              "pad-suspend-report":()=>{close();setModal("suspendReport");},
              "pad-practice-weather":()=>{close();setModal("practiceWeather");},
              "pad-practice-save":()=>{close();saveScorecard();},
            };
            return padMenuGroups({inn,conditions:!!conditionsInfo,superOver:isSuperOver(inn),stopped:!!stopped,demo,practice:practiceMode,pilot:pilotMode,
              fixture:fixtureLive&&!checkBook,handOver:showHandover&&!takeOver,openingBack:!closed&&!stopped&&openingBack>0?openingWhat:null,bookFlagged,keeper:keeperNow?.name??null,offStrike:inn?.striker&&inn.nonStriker?foldName(inn,inn.nonStriker,"the other batter"):null,suspensions:suspensions.length,overCall:!!calls.over,oneMoreBall:!!calls.oneMore,
              basic:basic&&uiMode==="focus",pro:uiMode==="pro",basicHint,say:{on:talk.on,trouble:talk.trouble}}).map(g=>(
              <MenuSection key={g.title} title={g.title}>
                {g.items.map(it=>(
                  <MenuItem key={it.id} testid={it.id} label={it.label} hint={it.hint} checked={it.checked}
                    disabled={it.disabled} onClick={act[it.id]}/>
                ))}
                {g.title==="This match"&&conditionsInfo&&<ConditionsLine info={conditionsInfo}/>}
              </MenuSection>
            ));
          }}</PadMenu>
          {/* The score, announced.
              Tapping a key on the pad changes numbers in three places and
              says nothing. For a screen-reader user that is the entire
              feedback loop missing: press "4", hear silence, and have no way
              to know whether the ball registered — on the one screen where
              a missed delivery cannot be reconstructed later.
              aria-live="polite" waits for a pause rather than interrupting,
              and the text is written to be heard rather than read: "142 for
              3, 14.2 overs" is what a scorer would say out loud.
              Off while the pad says it out loud itself (SCRBRD-043): once,
              not twice. Still there to be read. */}
          {inn&&(
            <div className="sr-only" role="status" aria-live={talk.talking?"off":"polite"} aria-atomic="true">
              {`${inn.runs} for ${inn.wickets}, ${fmtOv(inn.balls)} overs`}
            </div>
          )}
        </header>

        <div ref={pinLayoutRef} className={`pad-layout${split?" pad-split":""}`}>
          <div className="pad-head">
            {/* The board, once (§1, §4). Always black, in both themes, and
                pinned under the title bar: the score never leaves the screen
                (§3.4 Flow B 1; usePinnedBoard). */}
            <div className="pad-pin" data-testid="pad-pin">
              {inn&&<LastBallBoard show={!basic&&!closed&&!padLock} away={!!modal} log={undoLog} onPut={putLastRight}
                board={{inn,match,target:target2,lead:standingOf(innings,curIn),
                place:isSuperOver(inn)?`${superOverTitle(inn.superOver)}, ${pairPlace(innings,curIn)} innings`:chaseSlot?`${superOverTitle(innings[curIn-1].superOver)}, second innings`:`Innings ${curIn+1}`,
                limit:(l=>l==null?null:`${l}${inn.revised?" (revised)":""}`)(inn.overs??(chaseSlot?innings[curIn-1].overs:match?.overs)),flash:eventOverlay,onFlashDone:onOverlayDone}}/>}
            </div>
            {/* The moment's words, heard and not seen: the flash is on the
                board, the celebration on the spectators' screens. */}
            <div className="sr-only" role="status" aria-live="polite" data-testid="pad-moment">{moment}</div>
            <div className="sr-only" role="status" aria-live="polite" data-testid="pad-strike-said">{strikeSaid}</div>
            {/* TWO_PHONES R3: the pen-holder is told his scoring stands when
                another phone's balls were set aside here. Not pinned: it is
                news of the other phone, not whether these balls are safe, and
                it comes, goes and wraps, which the pinned block may not. */}
            {live&&attached&&padStatus?.secondAccount>0&&(
              <div style={{display:"flex"}}><PenStandsLine count={padStatus.secondAccount} onOpen={()=>setModal("penStands")}/></div>
            )}
            {/* SECOND_SCORER: the two books, at each over's end. One row of
                fixed height, whatever it says, so the keys never move. */}
            {bookLine&&<CheckBookLine line={bookLine} onOpen={()=>openConfer()} onFlagged={()=>openUmpires(umpiresDue??"over_end")}/>}
            {/* The confer card: on the scorer's tap only, a sheet over the
                foot of the screen, never in the flow (K3): nothing moves
                under a finger; "Later" puts it away. */}
            {!modal&&confer&&<ConferCard mode={confer.mode} diffs={conferDiffs} busy={conferBusy} error={conferError}
              onSettled={(d)=>settleDiff(d,"settled")} onWaive={(d)=>settleDiff(d,"waived")}
              onLater={()=>{for(const d of conferDiffs)conferSeenRef.current.add(`${confer.mode}:${d.key}`);setConfer(null);}}/>}
            {/* The bowler on against the innings cap, when he is near it
                (SCRBRD-114). The conditions themselves are in the menu. Words
                only: nothing is refused (D1). */}
            {conditionsInfo&&<BowlerCapLine info={conditionsInfo} inn={inn}/>}
            {/* A sealed, level match (SCRBRD-114 phase 3b): the Super over
                button where the conditions provide one, the engine's words
                where they do not. Here as well as on the result screen, so a
                pad reloaded after the seal still finds it. */}
            {!modal&&offer.state!=="none"&&<SuperOverOffer offer={offerShown} onStart={()=>setModal("superOver")}/>}
            {/* Five penalty runs awarded to a side that has not batted, whose
                innings is not in the log yet: it opens on them (SCRBRD-094). */}
            {pendingPenalty.map(p=>(
              <div key={p.team} data-testid="pad-penalty-pending" style={{display:"flex",alignItems:"center",gap:T.space.sm,
                fontFamily:T.type.body,fontSize:"15px",lineHeight:1.4,color:T.content.primary}}>
                <Icon name="gavel"/><span>{p.words} (penalty runs)</span>
              </div>
            ))}
            {/* Where this pad stands with the server, in words, on every tab:
                signed out, no signal, refused, forked, handed over (SCRBRD-078).
                Not while a sheet is open: the sheet IS the fix in progress,
                and a second button offering the same fix behind it only
                competes. */}
            {/* On the score tab, a closed match with nothing left to send is
                said beside the keys (PadClosed), once, not twice. */}
            {live&&!checkBook&&!modal&&!(closed&&activeTab==="score"&&!(padStatus?.pendingList?.length))&&<SyncBanner onKeys={activeTab==="score"} status={padStatus} match={match} asideCount={asideCount} extra={bannerExtra}
              onSignIn={onSignIn&&padStatus?.online?onSignIn:null}
              onRetry={()=>syncRef.current?.attach("open")}
              onScoreHere={()=>syncRef.current?.attach("open")}
              onTakeOver={()=>setModal("handover")}
              onConfirmTakeOver={()=>syncRef.current?.attach("takeover")}
              onSettleFork={()=>syncRef.current?.settleFork()}
              onReview={()=>syncRef.current?.forReview()}
              onDismissNote={()=>syncRef.current?.dismissNote()}/>}
            {/* SCRBRD-130 R1: while play is stopped, the banner says where and
                offers the two ways on; it replaces the blocked panel's words. */}
            {activeTab==="score"&&!modal&&closed&&<PadClosed reason={closed} rejected={padStatus?.rejected??0}
              onOut={onExit??(()=>setActiveTab("cards"))} outWords={onExit?(backTo?`Back to ${backTo}`:"Leave the scorer"):"See the scorecard"}/>}
            {activeTab==="score"&&!modal&&!closed&&stopped&&<RainBanner stopped={stopped} isChase={matchChaseOf(innings,curIn)!=null}
              undo={undoKey("Tapped by mistake?")}
              onResume={()=>setModal("resume")} onEnd={()=>setModal("rainEnd")}
              onCallOff={pilotMode&&matchChaseOf(innings,curIn)==null&&!isSuperOver(inn)?callOffMatch:null}/>}
            {activeTab==="score"&&!modal&&!closed&&!stopped&&<ScoringBlocked readiness={readiness} onFix={fixBlock}
              cause={readiness.ready||(readiness.blocked[0]?.code==="next_bowler"&&pastOverAt!==`${curIn}:${inn?.balls??0}`)?null:likelyCause(readiness.blocked[0]?.code,{inn})}/>}
            {/* After the match, a suspension's report is offered here — never
                during play, where nothing may stand between a tap and the
                next ball (§1a); the pad's menu has it from the moment it is
                recorded. */}
            {!demo&&matchOver&&suspensions.length>0&&!modal&&<ReportOffer count={suspensions.length} onOpen={()=>setModal("suspendReport")}/>}
          </div>
          {/* ERROR BOUNDARIES (ui/ErrorBoundary.jsx): one round each panel that
              only SHOWS the match back — the scorecards, the partnership, the
              run chart, the analysis, the commentary and the over cards — so
              one of them failing to draw leaves the others and the pad
              standing. None round the keys (Pad), the sheets,
              the outbox or the sync: they hold taps that have not been sent,
              and a boundary that caught there would unmount them. */}
          <main className="pad-main" id="pad-content" ref={padMainRef} tabIndex={-1} data-testid="pad-main"
            aria-label={NAV.find(n=>n.id===activeTab)?.label} style={{outline:"none"}}>
          {activeTab==="score"&&uiMode==="focus"&&(
            // SCRBRD-130 R1: the one place the pad greys out — the Law refuses
            // the ball while play is stopped (a disabled fieldset turns off
            // every key in it at once); and a closed match, with Undo gone.
            <PadKeys off={!!stopped||!!closed}>
              <ExtraBallLine inn={inn} bowlerName={calls.bowlerName}/>
              <Pad inn={inn} basic={basic}
                onCommitDetailed={onCommitDetailed} onWicketCtx={onWicketCtx}
                onWide={recordWide} onNoBall={recordNoBall} onExtraWicket={openExtraWicket} onUndo={closed?null:undoLastBall}
                guard={guardReady} undoWhat={undoWhat}/>
            </PadKeys>
          )}
          {activeTab==="score"&&uiMode!=="focus"&&(
            <div className="pro-score-grid">
              <PadKeys off={!!stopped||!!closed}><ExtraBallLine inn={inn} bowlerName={calls.bowlerName}/>
                <Pad inn={inn} basic={false} pro={{approach:hubApproach,onApproach,onMore:()=>setModal("proMore")}}
                  onCommitDetailed={onProCommit} onWicketCtx={onWicketCtx}
                  onWide={recordWide} onNoBall={recordNoBall} onExtraWicket={openExtraWicket} onUndo={closed?null:undoLastBall}
                  guard={guardReady} undoWhat={undoWhat}/></PadKeys>
              {/* Beside the pad where there is room; on a phone, the drawer "More" pulls up (proMore). */}
              <div className="pro-side">{proCards}</div>
            </div>
          )}
          {activeTab==="cards"&&(
            <>
            <div className="sc-grid-2">
              <div><Lbl sx={{marginBottom:"10px"}}>1st Innings</Lbl><ErrorBoundary name="first innings scorecard"><ScorecardPanel innings={innings} idx={0}/></ErrorBoundary></div>
              <div>
                <Lbl sx={{marginBottom:"10px"}}>2nd Innings</Lbl>
                {innings[1]
                  ?<ErrorBoundary name="second innings scorecard"><ScorecardPanel innings={innings} idx={1}/></ErrorBoundary>
                  :<Card style={{padding:"36px",textAlign:"center"}}><span style={{color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>Not started yet</span></Card>
                }
              </div>
            </div>
            {/* The super overs, under the match's innings and never mixed into them. */}
            {superOversOf(innings).map(p=>(
              <section key={p.n} data-testid={`pad-superover-card-${p.n}`} aria-label={superOverTitle(p.n)} style={{marginTop:"24px"}}>
                <Lbl sx={{marginBottom:"10px"}}>{superOverTitle(p.n)}</Lbl>
                <div className="sc-grid-2">
                  {p.at.map(ii=><div key={ii}><ErrorBoundary name="super over scorecard"><ScorecardPanel innings={innings} idx={ii}/></ErrorBoundary></div>)}
                </div>
              </section>
            ))}
            </>
          )}
          {activeTab==="analysis"&&<ErrorBoundary name="analysis"><AnalysisDashboard inn={inn} match={match} curIn={curIn} innings={innings} events={events}/></ErrorBoundary>}
          {activeTab==="history"&&(
            <div style={{display:"flex",flexDirection:"column",gap:"16px"}}>
              {/* Commentary log — shows shot type per ball */}
              <ErrorBoundary name="commentary">
              <Card>
                <div style={{padding:"14px 16px",borderBottom:`1px solid ${D.border}`}}>
                  <Lbl>Ball-by-Ball Commentary</Lbl>
                </div>
                <div style={{padding:"12px 16px",display:"flex",flexDirection:"column",gap:"6px"}}>
                  {[...(inn?.ballLog||[])].reverse().slice(0,30).map((b,i)=>{
                    const shot=b.shot?ALL_SHOTS.find(s=>s.id===b.shot):null;
                    // Where it went, for the batter who faced it: a stored seg
                    // is the screen's, mirrored for a left-hander (SCRBRD-101).
                    const where=areaWords(b,batHandOf(inn,b.strikerId));
                    return (
                      <div key={i} style={{display:"flex",alignItems:"flex-start",gap:"10px",padding:"8px 0",
                        borderBottom:`1px solid ${D.border}`,opacity:1-i*.025}}>
                        <BallDot ball={b} size={24}/>
                        <div style={{flex:1}}>
                          <div style={{fontFamily:D.body,fontSize:"12px",color:D.textPrimary,fontWeight:500}}>
                            {b.type==="W"&&b.freeHitSaved?`Free hit: not out (${DISMISSAL_LABEL[b.dismissal]??b.dismissal} does not count)${b.value?`, ${b.value} run${b.value!==1?"s":""}`:""}`:
                             b.type==="W"?"WICKET — "+(DISMISSAL_LABEL[b.dismissal]??b.dismissal)+(b.outAt?` at the ${b.outAt==="bowler_end"?"bowler's":"striker's"} end`:"")+(b.value?`, ${b.value} run${b.value!==1?"s":""}`:""):
                             b.type==="Wd"?`Wide ball${b.value?`, ${b.value}+1 runs`:""}${extraWicketWords(b)}`:
                             b.type==="Nb"?`No Ball (${b.nbType?.replace("_"," ")||""}), ${b.value||0}+1 runs${b.nbRuns?` (${b.nbRuns==="leg_byes"?"leg byes":"byes"})`:""}${extraWicketWords(b)}`:
                             b.type==="Pen"?`Penalty ${b.value} runs to ${b.to} team — ${b.reason}`:
                             b.type==="B"?`Bye, ${b.value} run${b.value!==1?"s":""}`:
                             b.type==="LB"?`Leg Bye, ${b.value} run${b.value!==1?"s":""}`:
                             `${b.value} run${b.value!==1?"s":""}`}
                          </div>
                          <div style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,marginTop:"2px",display:"flex",gap:"8px",flexWrap:"wrap"}}>
                            {shot&&<span style={{color:shot.color}}>{shot.label}</span>}
                            {where&&<span><Icon name="map-pin"/> {where}</span>}
                            <span style={{color:D.textMuted}}>Over {(b.over||0)+1}.{(b.ballInOver||0)+1}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {!inn?.ballLog?.length&&<div style={{color:D.textMuted,fontFamily:D.body,fontSize:"13px",padding:"12px"}}>No balls bowled yet.</div>}
                </div>
              </Card>
              </ErrorBoundary>
              {/* Over cards */}
              <ErrorBoundary name="over-by-over">
              <Card>
                <div style={{padding:"14px 16px",borderBottom:`1px solid ${D.border}`}}>
                  <Lbl>Over-by-Over</Lbl>
                </div>
                <div style={{padding:"16px",display:"flex",flexWrap:"wrap",gap:"12px"}}>
                  {(inn?.overLog||[]).map((ov,oi)=>{
                    const ovRuns=ov.balls.reduce((s,b)=>s+(b.value||0),0);
                    const hasWkt=ov.balls.some(isOut);
                    const hasBnd=ov.balls.some(b=>boundaryHit(b)!=null);
                    return (
                      <div key={oi} style={{minWidth:"130px",background:D.surf2,borderRadius:D.md,padding:"10px 12px",
                        border:`1px solid ${hasWkt?D.rose+"30":hasBnd?D.indigo+"25":D.border}`}}>
                        <div style={{display:"flex",justifyContent:"space-between",marginBottom:"7px",alignItems:"center"}}>
                          <Lbl>Ov {ov.over+1}</Lbl>
                          <span style={{fontFamily:D.mono,fontSize:"12px",color:D.textSecondary}}>{ovRuns}r{hasWkt?" W":""}</span>
                        </div>
                        <div style={{display:"flex",gap:"3px",flexWrap:"wrap"}}>
                          {ov.balls.map((b,bi)=><BallDot key={bi} ball={b} size={22}/>)}
                        </div>
                      </div>
                    );
                  })}
                  {!inn?.overLog?.length&&<div style={{color:D.textMuted,fontFamily:D.body,fontSize:"13px"}}>No overs completed.</div>}
                </div>
              </Card>
              </ErrorBoundary>
            </div>
          )}
          </main>
        </div>

        {/* The pad's four views: the score, the cards, the analysis, the
            history. A bar along the foot, every tab 44 tall, its picture
            beside its word; the one in use is filled, not lit. */}
        <nav aria-label="Scorer views" data-testid="pad-tabs" style={{position:"fixed",left:0,right:0,bottom:0,zIndex:150,
          background:T.surface.base,borderTop:`1px solid ${T.line.normal}`,padding:"1px 8px calc(2px + env(safe-area-inset-bottom))"}}>
          <div style={{display:"flex",gap:"4px",maxWidth:"640px",margin:"0 auto"}}>
          {NAV.map(n=>{
            const active=activeTab===n.id;
            return (
              <button key={n.id} type="button" onClick={()=>setActiveTab(n.id)} className="pressBtn os-state pad-tab"
                aria-current={active?"page":undefined}
                style={{background:active?T.light.action:"transparent",color:active?T.light.actionInk:T.content.secondary}}>
                <span aria-hidden="true"><Icon name={n.icon}/></span><span>{n.label}</span>
              </button>
            );
          })}
          </div>
        </nav>
      </div>
    </SideNameContext.Provider>
  );
}

export { SCRBRD };
