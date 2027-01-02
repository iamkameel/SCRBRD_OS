import { pastRows } from "../lib/queue.js";
import { Suspense, useEffect, useMemo, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { T } from "../design/tokens.js";
import { api, signedIn } from "../lib/api.js";
import { profile } from "../lib/session.js";
import { useDutyCoverage, useLive } from "../lib/live.js";
import { combineReads, readState } from "../lib/readState.js";
import { keptMatches } from "../scorer/keptSides.js";
import { humanDay, humanWhen } from "../lib/format.js";
import { saClock, saDate } from "../lib/saTime.js";
import { onHeldSent, sendsAlone, whyOfItem } from "../lib/oneSender.js";
import { phoneItems, readPhone } from "../lib/phoneMatches.js";
import { deviceId } from "../lib/device.js";
import { deletePractice } from "../lib/practice.js";
import { pilotStatus, pilotUuid, mayOfferLive, writeFailures } from "../lib/pilot.js";
import {
  SESSION_MAX_AGE_MS, STATE_WORDS, nextToPrepare, pendingWords, prepLines, scorerFixtures,
} from "../lib/scorerHome.js";
import {
  SANDBOX_WORDS, finishedPilots, homeSections, lastRecord, liveOffPhone, p0Items, phoneCardMatch, scoreLine, splitNow, startWords, todayOf, weekOf,
} from "../lib/scorerDay.js";
// The one status sentence (CRI-1.2): what the Match Centre's card says of a fixture, said here too.
import { PlainRecord } from "./ScoringBlock.jsx";
import { ReadState } from "../ui/primitives.jsx";
import { Bento, BentoCard } from "../ui/surfaces.jsx";
import { Board } from "../ui/board.jsx";
import { MatchCard } from "../ui/matchCard.jsx";
import { decidedOn, demoScores } from "../lib/matchCard.js";
import { useLiveFolds, useResultsSaid } from "../lib/liveFolds.js";
import { Icon } from "../ui/icons.jsx";
import { DownFor } from "./downFor.jsx";
import { PageBand } from "../ui/pageBand.jsx";
import { StateLabel } from "../ui/stateLabel.jsx";
import { todayLine } from "../lib/otherPhone.js";
import { sidesLine } from "../lib/matchCentre.js";
import { requestResult } from "../lib/cockpitNav.js";

const ScorerNews = lazyAgain(() => import("./dayfeed.jsx").then((m) => ({ default: m.ScorerNews })));

// ══════════════════════════════════════════════════════
//  THE SCORER'S HOME: the day sheet (GA-I13; R0, ROLE_DASHBOARDS_v1.1 §3D,
//  §4, §9; the widgets of ROLE_DASHBOARDS_R0_REGISTRY.md)
//
// Where a scorer lands after signing in, in the order his day happens:
//
//   P0          only when one applies: something on this phone not yet sent,
//               another device holding the scoring of a match on this phone,
//               events SCRBRD did not take, waiting on him
//   Your match  his match today, not started: first, its button the strong
//   today       one on the page, and what is missing before its toss
//   Now         what this phone is scoring today, each on the one Board, and
//               "Resume scoring"; and his side's live fixture that is not on
//               this phone, with its status sentence and "Open the pad"
//               (EXPERIENCE_PASS slice 1, d)
//   Unfinished  what this phone is part-way through from an earlier day, with
//   on this     "Resume scoring", and for a Practice Match "Discard", which
//   phone       asks first, on the page (Kameel, 17 Dec 2026)
//   Start       the quick-start: the pad's own Pilot Match setup, opened at
//               its first step. There is no second setup
//   Your last   after a match: what he scored in the last one this phone
//   match       finished, as a plain record (§3.9). No points or rankings
//   Pilot       finished Pilot Matches, each kept as a sandbox. Promotion is
//   Matches     R1 (PILOT_MATCH_PHASE2 §6): no promote action
//   This week   the fixtures he may score, appointed first, each with its
//               status sentence (lib/matchCentre.js statusSentence, the Match
//               Centre's), and what is missing before the toss of the next
//               one; only if he has any
//
// lib/scorerDay.js decides which sections show and their words, purely;
// lib/scorerHome.js the fixtures and their states. Every read is one the app
// already makes, and the phone's own stores come first: with no signal the
// home is drawn from what the pad saved, and each read that did not answer
// says so (GA-I08), never "none". No child is named on this screen: the
// board is drawn without batters or bowler, a team sheet is a count. A work
// mode: no sponsor slot (§7.1). A Pilot Match is in no figure here.
// ══════════════════════════════════════════════════════

/** A 44px button: the tap floor, which the shared Btn's sizes are under. */
function Act({ children, onClick, testId, tone = "primary", label }) {
  const primary = tone === "primary";
  return (
    <button type="button" onClick={onClick} data-testid={testId} aria-label={label} className="pressBtn" style={{
      minHeight: "44px", minWidth: "44px", padding: "0 20px", borderRadius: T.radius.pill,
      border: `1px solid ${primary ? "transparent" : T.line.normal}`,
      background: primary ? T.light.action : T.surface.interactive,
      color: primary ? T.light.actionInk : T.content.primary,
      fontFamily: T.type.head, fontSize: "14px", fontWeight: 700, cursor: "pointer", alignSelf: "flex-start",
    }}>{children}</button>
  );
}

// Functions, not constants: a token read at import time keeps the theme it was read under (design.test.mjs).
const line = () => ({ ...T.role.body, color: T.content.secondary, margin: 0 });
const strong = () => ({ ...T.role.title.md, color: T.content.primary, margin: 0, overflowWrap: "anywhere" });
const stack = (gap = T.space.md) => ({ display: "flex", flexDirection: "column", gap });


/**
 * Everything this phone holds of its matches (lib/phoneMatches.js), re-read on
 * `nonce`. All local: this is what the home is drawn from with no signal.
 */
function usePhone(nonce, sends) {
  const [s, setS] = useState({ loading: true, ok: true, saved: [], pending: new Map(), outbox: null, pilots: [], practices: [], storesOk: true });
  useEffect(() => {
    let off = false;
    setS((x) => ({ ...x, loading: true }));
    readPhone().then((held) => { if (!off) setS({ loading: false, ...held }); });
    return () => { off = true; };
  }, [nonce, sends]);
  return s;
}

/** What SCRBRD last said of this account's Pilot Matches (lib/pilot.js; remembered on this phone for a ground with no signal). */
function usePilotStatus(nonce) {
  const [s, setS] = useState({ loading: true, status: null });
  useEffect(() => {
    let off = false;
    setS((x) => ({ ...x, loading: true }));
    pilotStatus().catch(() => null).then((status) => { if (!off) setS({ loading: false, status }); });
    return () => { off = true; };
  }, [nonce]);
  return s;
}

/**
 * The server's own Pilot Matches (GET /api/pilot/mine): who holds each one's
 * scoring, and those finished that this phone does not have. Asked only with
 * a sign-in and when there is a Pilot Match to ask about; `rows` null when it
 * did not answer.
 */
function usePilotServer(nonce, wanted) {
  const [s, setS] = useState({ loading: false, rows: null, error: null, observedAt: null, asked: false });
  useEffect(() => {
    if (!wanted || !signedIn()) { setS({ loading: false, rows: null, error: null, observedAt: null, asked: false }); return undefined; }
    let off = false;
    setS((x) => ({ ...x, loading: true, asked: true }));
    api("/api/pilot/mine", { timeoutMs: 5000 })
      .then((r) => { if (!off) setS({ loading: false, rows: Array.isArray(r?.matches) ? r.matches : [], error: null, observedAt: Date.now(), asked: true }); })
      .catch((e) => { if (!off) setS({ loading: false, rows: null, error: e ?? "unreachable", observedAt: null, asked: true }); });
    return () => { off = true; };
  }, [nonce, wanted]);
  return s;
}

/**
 * The fold the events read gives (SCRBRD-114): the playing conditions the
 * first ball will fix. Asked with a `since` past any seq, so no event comes
 * back, only the fold, the pad's own liveFold() question. undefined while
 * coming, null when it did not answer.
 */
function useFold(matchId, wanted, nonce) {
  const [fold, setFold] = useState(undefined);
  useEffect(() => {
    if (!matchId || !wanted || !signedIn()) { setFold(undefined); return; }
    let off = false;
    setFold(undefined);
    api(`/api/matches/${matchId}/events?since=2147483647`)
      .then((r) => { if (!off) setFold(r?.fold ?? null); })
      .catch(() => { if (!off) setFold(null); });
    return () => { off = true; };
  }, [matchId, wanted, nonce]);
  return fold;
}

/** "today 10:42", "yesterday 17:05", "3 Oct 14:30": when this phone last saved the log. */
function savedAtWords(ts, now) {
  const hm = saClock(ts) ?? "";
  const day = saDate(ts), here = saDate(now), before = saDate(now - 864e5);
  if (day === here) return `today ${hm}`;
  if (day === before) return `yesterday ${hm}`;
  return `${humanDay(ts, now)} ${hm}`;
}

function ScorerHomeView({ role, onOpenScorer, onOpenPad, onNav }) {
  const [nonce, setNonce] = useState(0);
  const retry = () => setNonce((n) => n + 1);
  // Signal back: count again, and read the server again (18 Nov 2026).
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const back = () => setNonce((n) => n + 1);
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, []);
  // The phone's own word on its signal, for the sync words (slice 4): "No signal · 2 to send".
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  // The clock, ticking, so "last observed 3 minutes ago" and a lease's end move without a read.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30e3); return () => clearInterval(t); }, []);

  const live = signedIn();
  const answered = useLive("matches", role, nonce, null, { keep: true });
  // No signal, and no list: the matches this phone kept for him (scorer/keptSides.js), so that he can still open the pad.
  const [kept, setKept] = useState(/** @type {any[]} */ ([]));
  const noList = !!answered.error && !answered.rows.length;
  useEffect(() => {
    if (!noList) { setKept([]); return undefined; }
    let off = false;
    keptMatches().then((k) => { if (!off) setKept(k.map((x) => x.match)); }).catch(() => {});
    return () => { off = true; };
  }, [noList, nonce]);
  const matchesRead = useMemo(() => (noList && kept.length ? { ...answered, rows: kept } : answered), [answered, noList, kept]);
  const officialsRead = useLive("officials", role, nonce);
  const me = profile();
  // Null in the demonstration: lib/scorerHome.js then lists the client-scoped fixtures as they are.
  const mine = me?.assignments;
  const assignments = useMemo(() => (live ? mine ?? [] : null), [live, mine]);
  const userId = me?.user?.id ?? null;

  // First the list without the sessions, to know which fixtures to ask about;
  // then the duty roster of each (the session's state and holder, the team
  // sheet, umpires, pitch report), the same read the office's roster runs.
  const base = useMemo(() => scorerFixtures({ matches: matchesRead.rows, assignments, officials: officialsRead.rows, userId, now }),
    [matchesRead.rows, assignments, officialsRead.rows, userId, now]);
  const ids = base.shown.map((i) => i.match.id);
  const { coverage, loading: coverageLoading } = useDutyCoverage(ids, role, nonce);
  const [observedAt, setObservedAt] = useState(null);
  useEffect(() => { if (!coverageLoading) setObservedAt(Date.now()); }, [coverage, coverageLoading]);
  // Slice 4: each live fixture's log, folded, so a match the pad has decided reads "Provisional" and offers no
  // pad or take-over: the scorer's part is done, and the coach confirms the result (DESIGN_DIRECTION Q2).
  const liveIds = base.items.filter((i) => i.match.status === "live").map((i) => i.match.id);
  const folds = useLiveFolds(liveIds, nonce);
  const foldOf = (/** @type {any} */ m) => (m?.status === "live" && folds[m.id]?.innings?.length ? folds[m.id] : null);
  const decided = useMemo(() => new Set(liveIds.filter((id) => decidedOn(base.items.find((i) => i.match.id === id)?.match, folds[id]))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liveIds.join(","), folds]);
  const list = useMemo(() => scorerFixtures({ matches: matchesRead.rows, assignments, officials: officialsRead.rows, userId, coverage, decided, now }),
    [matchesRead.rows, assignments, officialsRead.rows, userId, coverage, decided, now]);
  // A fixture the coach has confirmed today reads as the result, from the result read (slice 4).
  const said = useResultsSaid(list.items.filter((i) => i.match.status === "complete" && !i.match.calledOff).map((i) => i.match.id), nonce);

  // Not one whose balls already decide it: the coach confirms that, and there is nothing left to score.
  const oldOnes = useMemo(() => pastRows({ matches: matchesRead.rows, assignments, now, shown: decided }).rows, [matchesRead.rows, assignments, now, decided]);

  // ── the phone's own state, first ──
  // Balls this phone holds go by themselves (scorer/heldSend.js): each time some do, or cannot, count again.
  const [sends, setSends] = useState(0);
  useEffect(() => onHeldSent(() => setSends((n) => n + 1)), []);
  const alone = live && sendsAlone();
  const phone = usePhone(nonce, sends);
  const pilotNow = usePilotStatus(nonce);
  const pilotOffer = mayOfferLive(pilotNow.status);
  const pilotServer = usePilotServer(nonce, pilotOffer || phone.pilots.length > 0);
  const matchesAnswered = live && !matchesRead.loading && !matchesRead.error;
  const nowList = phoneItems(phone, matchesAnswered ? matchesRead.rows : null);
  // Now is what this phone is part-way through: a Pilot Match that is over (finished, or called off)
  // is not, though what of it is unsent stays on the P0 card (re-check 1; review S1).
  const nowShown = nowList.filter((i) => !i.finished);
  // Today's work is Now; anything this phone is part-way through from an earlier day is Unfinished (17 Dec 2026).
  const { now: nowToday, unfinished } = splitNow(nowShown, now);
  // His side's fixtures that are live and not on this phone (§1.10, C1): "Now" holds them, with their sentence and the pad.
  const liveElsewhere = liveOffPhone(list.items, nowShown);
  // After a match: the last one this phone finished, as a plain record (§3.9).
  const record = lastRecord({ practices: phone.practices, pilots: phone.pilots, pending: phone.outbox?.pending ?? null, held: phone.outbox?.held ?? null });

  // ── P0: from what the phone holds and what the reads said ──
  const fixtureStates = new Map(list.items.map((i) => [i.match.id, i.state]));
  const pilotSessions = pilotServer.rows
    ? new Map(pilotServer.rows.map((m) => [`pilot-${m.id}`, m.session ?? null]))
    : null;
  // A record write the pad could not save (review S3), said on the P0 card.
  const failures = Object.entries(writeFailures()).map(([id, f]) => ({ id, what: f?.what ?? "a change", title: phone.pilots.find((r) => r.id === id)?.title ?? null }));
  const p0 = p0Items(nowList, { fixtureStates, pilotSessions, device: deviceId(), at: now, failures, alone, whyOf: whyOfItem });

  // ── the finished Pilot Matches, and this week ──
  const finished = finishedPilots(phone.pilots, pilotServer.rows, pilotUuid);
  const pilotsKnown = phone.pilots.length + (pilotServer.rows ?? []).filter((m) => !phone.pilots.some((r) => pilotUuid(r.id) === m.id)).length;
  // A fixture drawn above (Now's live card, a match this phone is scoring) is not drawn again under This week.
  const above = new Set([...liveElsewhere.map((i) => i.match.id), ...nowShown.filter((i) => i.kind === "fixture").map((i) => i.matchId)]);
  // His match today comes before anything else on the page (the practice match day, 2 Jan 2027).
  const today = todayOf(list, now, { above });
  const { week, later } = weekOf(list, now, { above: new Set([...above, ...today.map((i) => i.match.id)]) });

  // From the fixtures drawn, whose duty rosters were read.
  const prep = nextToPrepare(today) ?? nextToPrepare(week);
  const prepMatch = prep?.match ?? null;
  const fold = useFold(prepMatch?.id, prepMatch ? prepMatch.competitionId != null : false, nonce);
  const prepCov = prepMatch ? coverage.get(prepMatch.id) : null;
  const prepDuties = !live ? [] : coverageLoading && !prepCov ? undefined : prepCov?.error ? null : prepCov?.rows ?? null;

  // ── what each read says (GA-I08) ──
  const fixturesRead = live
    ? combineReads([{ what: "your fixtures", read: matchesRead }, { what: "your appointments", read: officialsRead }], { now })
    : null;
  const sessionsRead = live && ids.length
    ? readState({ rows: ids, loading: coverageLoading && !observedAt, error: null, observedAt },
                { what: "who is scoring each match", maxAgeMs: SESSION_MAX_AGE_MS, now })
    : null;
  const phoneRead = readState({ rows: nowShown, loading: phone.loading, error: phone.ok && phone.storesOk ? null : "unreadable" },
                              { what: "this phone's saved matches" });
  // Who holds each Pilot Match's scoring: only said when a Pilot Match is on the board and the answer is not a fresh one.
  const pilotOnBoard = nowShown.some((i) => i.kind === "pilot");
  const leaseRead = !pilotOnBoard ? null
    : !pilotServer.asked ? { state: "stale", sentence: "Which phone holds the scoring was not checked with SCRBRD: that needs signal and a sign-in.", retry: false }
    : readState({ rows: pilotServer.rows ?? [], loading: pilotServer.loading, error: pilotServer.error, observedAt: pilotServer.observedAt },
                { what: "which phone holds the scoring", maxAgeMs: SESSION_MAX_AGE_MS, now });
  const finishedRead = readState({ rows: finished, loading: phone.loading, error: phone.storesOk ? null : "unreadable" },
                                 { what: "this phone's Pilot Matches" });

  const sections = homeSections({ p0: p0.length, today: today.length, pilotOffer, pilotsKnown, week: week.length, weekRead: fixturesRead?.state ?? null, record: !!record });
  const start = startWords(pilotNow.status, pilotNow.loading);

  const open = (m) => onOpenScorer && onOpenScorer(m);
  // The match's own page, where the away side's scorer finds "Keep the check book".
  const toMatch = (m) => { requestResult(m.id); if (onNav) onNav("matches"); };
  // A Practice Match's Discard, asked on the page first (lib/practice.js deletePractice, the pad's own list's delete).
  const [askDiscard, setAskDiscard] = useState(/** @type {string | null} */ (null));
  const [discardSaid, setDiscardSaid] = useState(/** @type {string | null} */ (null));
  // The question takes the keyboard to its answer, as the pad's own list does.
  useEffect(() => {
    if (askDiscard) /** @type {HTMLElement | null} */ (document.querySelector(`[data-testid="resume-${askDiscard}-discard-yes"]`))?.focus();
  }, [askDiscard]);
  const discardPractice = async (id) => {
    const clean = await deletePractice(id).catch(() => false);
    setAskDiscard(null);
    setDiscardSaid(clean ? "Discarded. Nothing of that match is left on this phone." : "Discarded, but something could not be removed. Try again.");
    retry();
  };
  /** Open the pad on what this item is: a fixture through the shell's own route, a Pilot or Practice Match by its id. */
  const openItem = (it) => (it.kind === "fixture" ? open(it.match) : onOpenPad && onOpenPad({ resume: it.matchId }));
  const labelFor = (it) => (it.kind === "pilot" ? <StateLabel kind="pilot" compact/> : it.kind === "practice" ? <StateLabel kind="practice" compact/> : null);

  /**
   * One match this phone is part-way through, as Now and Unfinished draw it: a fixture on the match card at its
   * board size, its state and sentence from the phone's own log (phoneCardMatch); a Pilot or Practice Match with its
   * title and label over the board. `discard`: a Practice Match's Discard, which asks first, on the page.
   */
  const phoneItem = (it, { discard = false } = {}) => {
    const shown = it.error
      ? <p role="alert" style={{ ...line(), color: T.semantic.criticalText }} data-testid={`resume-${it.matchId}-unread`}>Couldn't load this match's balls on this phone. Nothing is deleted.</p>
      : it.board
      ? <Board {...it.board} size="card" compact testid={`resume-${it.matchId}-board`}/>
      : <p style={line()} data-testid={`resume-${it.matchId}-noboard`}>No ball on the board yet.</p>;
    const pending = (
      <>
        {it.kind === "practice" ? "Kept on this phone only: nothing is sent" : pendingWords(it.pending, online, { alone, why: whyOfItem(it) })}
        {it.savedAt ? ` · saved ${savedAtWords(it.savedAt, now)}` : ""}
      </>
    );
    const resumeAct = { label: "Resume scoring", aria: `Resume scoring: ${it.title}`, testid: `resume-${it.matchId}-open`, onClick: () => openItem(it) };
    const closed = (
      <p style={line()} data-testid={`resume-${it.matchId}-closed`}>
        This match is no longer on your fixture list, so it does not open here. What is saved stays on this phone; the school office can help.
      </p>
    );
    const asking = discard && it.kind === "practice" && askDiscard === it.matchId;
    return (
      <div key={it.key} data-testid={`resume-${it.matchId}`} data-kind={it.kind} data-pending={it.pending ?? "unknown"} style={stack(T.space.sm)}>
        {it.kind === "fixture" && it.match ? (
          // A fixture of his side's (slice 1): the match card at its board size, the board under both sides,
          // the sentence, what is still to send, and one button. Its state is the log's: balls on it, it has started.
          <MatchCard size="board" match={phoneCardMatch(it)} fold={it.fold ?? foldOf(it.match)} now={now} board={shown} line={pending} lineTestid={`resume-${it.matchId}-pending`}
            statusTestid={`resume-${it.matchId}-sentence`} stateTestid={`resume-${it.matchId}-state`}
            action={it.openable ? resumeAct : null} actionPrimary={false}>{!it.openable && closed}</MatchCard>
        ) : (
          // A Pilot or Practice Match is this phone's own sandbox, not a fixture: it has no status to say
          // "Live" from (db/165), so it keeps its title and its label over the board.
          <>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: `0 ${T.space.sm}` }}>
              <p style={strong()}>{it.title}</p>
              {labelFor(it)}
            </div>
            {shown}
            <p style={line()} data-testid={`resume-${it.matchId}-pending`}>{pending}</p>
            {asking ? (
              // In the page, not the browser's confirm(): what goes, and the two answers (practice.jsx's own words).
              <div role="group" aria-label={`Discard ${it.title}?`} data-testid={`resume-${it.matchId}-confirm`} style={stack(T.space.sm)}>
                <p style={{ ...line(), color: T.content.primary }}>Discard this practice match? Its names, teams, weather and every ball are removed from this phone. This cannot be undone.</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
                  <Act tone="secondary" testId={`resume-${it.matchId}-discard-yes`} label={`Discard ${it.title}`} onClick={() => discardPractice(it.matchId)}>Discard</Act>
                  <Act tone="secondary" testId={`resume-${it.matchId}-discard-no`} label={`Keep ${it.title}`} onClick={() => setAskDiscard(null)}>Keep it</Act>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
                {it.openable ? <Act tone="secondary" testId={resumeAct.testid} label={resumeAct.aria} onClick={resumeAct.onClick}>Resume scoring</Act> : closed}
                {discard && it.kind === "practice" && (
                  <Act tone="secondary" testId={`resume-${it.matchId}-discard`} label={`Discard ${it.title}`} onClick={() => { setDiscardSaid(null); setAskDiscard(it.matchId); }}>Discard</Act>
                )}
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  /** One match of his own, as Your match today and This week draw it: the match card's row, his part in it, and its button. */
  const fixtureItem = ({ match: m, appointment: a, group, state, sessionError, holder }, { last, lead = false }) => {
    const w = STATE_WORDS[state];
    const held = todayLine(state, holder);
    const act = w.opens
      ? { label: w.opens, aria: `${w.opens}: ${sidesLine(m)}`, testid: `fixture-${m.id}-check`, onClick: () => toMatch(m) }
      : w.action
      ? { label: w.action, aria: `${w.action}: ${sidesLine(m)}`, testid: `fixture-${m.id}-open`, pad: m, onClick: () => open(m) }
      : { label: "Match Centre", aria: `Match Centre: ${sidesLine(m)}`, testid: `fixture-${m.id}-centre`, onClick: () => onNav && onNav("matches") };
    return (
      // The match card's row (slice 1): the day, both sides, where it stands, then his part in it.
      <li key={m.id} data-testid={`fixture-${m.id}`} data-group={group} data-state={state}>
        <MatchCard size="row" last={last} match={m} fold={foldOf(m)} scores={live ? null : demoScores(m)} now={now} statusTestid={`fixture-${m.id}-sentence`}
          innings={said[m.id]?.innings ?? null} resultSaid={said[m.id]?.text ?? null}
          aside={a ? (
            <span data-testid={`fixture-${m.id}-appointed`} style={{ ...T.role.label, color: T.brand.accentText }}>
              Appointed to score{a.appointedAt ? ` · named ${humanDay(a.appointedAt)}` : ""}
            </span>
          ) : <span style={{ ...T.role.label, color: T.content.tertiary }}>Your side's fixture</span>}
          // What the state line and the sentence do not say already: never "Live" twice, nor "Not started" (17 Dec 2026).
          line={(held ?? w.label) ? <span style={{ color: T.content.primary, fontWeight: 600 }}>{held ?? w.label}</span> : null} lineTestid={`fixture-${m.id}-state`}
          action={act} actionPrimary={lead}>
          {a?.paused && (
            <p data-testid={`fixture-${m.id}-paused`} style={{ ...line(), color: T.semantic.warningText }}>
              The school office has paused your appointment to this match. They can tell you more.
            </p>
          )}
          {sessionError && (
            <p data-testid={`fixture-${m.id}-session-read`} role="alert" style={{ ...line(), color: T.semantic.criticalText }}>
              Couldn't load who is scoring this match.
            </p>
          )}
          {w.note && <p style={line()}>{w.note}</p>}
        </MatchCard>
      </li>
    );
  };

  /** Before the toss, for the next fixture not started: under Your match today, or else This week. */
  const beforeToss = prepMatch && (
    <div data-testid="scorer-prep" style={{ ...stack(T.space.sm), paddingTop: T.space.sm, borderTop: `1px solid ${T.line.subtle}` }}>
      <h3 style={{ ...T.role.label, color: T.content.tertiary, margin: 0 }}>Before the toss</h3>
      <p style={strong()} data-testid="scorer-prep-match">{sidesLine(prepMatch)} · {humanWhen(prepMatch.date, prepMatch.time)}</p>
      {prepDuties === undefined
        ? <ReadState read={readState({ loading: true }, { what: "the duty roster" })} compact testId="scorer-prep-read"/>
        : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, ...stack(T.space.sm) }}>
            {prepLines({ match: prepMatch, duties: prepDuties, fold: prepMatch.competitionId != null && !live ? null : fold }).map((l) => (
              <li key={l.key} data-testid={`prep-${l.key}`} data-state={l.state} style={stack("2px")}>
                <span style={{ ...T.role.body, color: T.content.primary, fontWeight: 600, display: "flex", alignItems: "center", gap: T.space.xs }}>
                  <Icon name={l.state === "ok" ? "circle-check" : l.state === "missing" ? "triangle-alert" : "hourglass"}
                    style={{ color: l.state === "ok" ? T.semantic.positive : l.state === "missing" ? T.semantic.warningText : T.content.tertiary }}/>
                  {l.label}
                </span>
                <span style={{ ...line(), color: l.state === "unknown" ? T.semantic.criticalText : T.content.secondary }}>
                  {l.text}{l.who ? ` · ${l.who} sets this` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
    </div>
  );

  return (
    <div className="os-page" data-testid="scorer-home" data-sections={sections.join(",")}>
      {/* A picture on an ordinary day. When something needs the scorer first, that comes first, and there is none. */}
      {sections.includes("p0") ? (
        <div style={{ marginBottom: T.space.lg }}>
          <h1 style={{ ...T.role.title.lg, color: T.content.primary, marginBottom: "3px", display: "flex", alignItems: "center", gap: T.space.sm }}>
            {/* The menu's word for this page, and the tab's (design/roles.js "Today"; EXPERIENCE_PASS §1.3). */}
            <Icon name="notebook-pen"/> Today
          </h1>
          <div style={{ ...line(), display: "flex", flexWrap: "wrap", alignItems: "center", gap: `0 ${T.space.sm}` }}>
            <span>{humanDay(now)}</span>
            {!live && <StateLabel kind="demo" compact why="no server connected"/>}
          </div>
        </div>
      ) : (
        // The menu's word for this page, and the tab's (design/roles.js "Today"; EXPERIENCE_PASS §1.3).
        <PageBand picture="scorer" as="h1" title="Today" line={humanDay(now)} more={live ? null : <StateLabel kind="demo" compact why="no server connected"/>}/>
      )}

      {/* P0: only when one applies. Each says its match and opens the pad, where the send, the take-over and the held list are. */}
      {sections.includes("p0") && (
        <section data-testid="scorer-p0" aria-labelledby="scorer-p0-title" style={{
          marginBottom: T.space.md, padding: `${T.space.md} ${T.space.lg}`, borderRadius: T.radius.lg,
          background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderLeft: `4px solid ${T.semantic.critical}`,
        }}>
          <h2 id="scorer-p0-title" style={{ ...T.role.title.md, color: T.content.primary, margin: `0 0 ${T.space.sm}`, display: "flex", alignItems: "center", gap: T.space.xs }}>
            <Icon name="triangle-alert" style={{ color: T.semantic.criticalText }}/> Needs you first
          </h2>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, ...stack() }}>
            {p0.map((x, i) => (
              <li key={x.key} data-testid={`p0-${x.kind}-${x.matchId}`} data-kind={x.kind} style={stack(T.space.xs)}>
                <p style={{ ...T.role.body, color: T.content.primary, fontWeight: 700, margin: 0, overflowWrap: "anywhere" }}>{x.label}</p>
                <p style={{ ...line(), color: T.content.primary, overflowWrap: "anywhere" }}>{x.title}</p>
                <p style={line()}>{x.note}</p>
                <Act tone={i === 0 ? "primary" : "secondary"} testId={`p0-${x.kind}-${x.matchId}-open`} label={`${x.kind === "queue" ? "Resume scoring" : "Open the pad"}: ${x.title}`}
                  onClick={() => openItem(x.item)}>{x.kind === "queue" ? "Resume scoring" : "Open the pad"}</Act>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Bento>
        {/* Now: what this phone is scoring, on the one Board. */}
        {/* db/254: the umpire who scores lands here, and his umpiring and his yes to the result come first. */}
        <DownFor role={role} besides="scorer" onNav={onNav} onOpenScorer={onOpenScorer}/>
        {today.length > 0 && (
          <BentoCard level="a" title={today.length === 1 ? "Your match today" : "Your matches today"} data-testid="scorer-match-today">
            <div style={stack(T.space.lg)}>
              <ol style={{ listStyle: "none", margin: 0, padding: 0 }} data-testid="scorer-today-list">
                {today.map((i, n) => fixtureItem(i, { last: n === today.length - 1, lead: n === 0 }))}
              </ol>
              {beforeToss}
            </div>
          </BentoCard>
        )}
        {(!today.length || nowToday.length > 0 || liveElsewhere.length > 0 || phoneRead.state === "failed") && (
        <BentoCard level="a" title="Now" data-testid="scorer-resume">
          {phoneRead.state === "loading" || phoneRead.state === "failed"
            ? <ReadState read={phoneRead} onRetry={retry} compact testId="scorer-resume-read"/>
            : (
              <div style={stack(T.space.lg)}>
                {nowToday.length === 0 && liveElsewhere.length === 0 && (
                  <p style={line()} data-testid="scorer-resume-empty">
                    {unfinished.length ? "Nothing on this phone from today. What you started earlier is under Unfinished on this phone." : "Nothing on this phone to resume. A match you start or score here is kept here first."}
                  </p>
                )}
                {/* His side's live fixture, not on this phone: its sentence, and the pad (whose take-over is the route where another device holds it). */}
                {liveElsewhere.map(({ match: m, state, holder }) => {
                  const w = STATE_WORDS[state];
                  // Another phone holds it (slice 13, §2.2): who, in one line, in place of the state's paragraph.
                  const held = todayLine(state, holder);
                  // Decided on the pad (slice 4): provisional, the coach confirms, and no pad or take-over is offered.
                  const act = w?.opens
                    ? { label: w.opens, aria: `${w.opens}: ${sidesLine(m)}`, testid: `now-live-${m.id}-check`, onClick: () => toMatch(m) }
                    : w?.action
                    ? { label: "Open the pad", aria: `Open the pad: ${sidesLine(m)}`, testid: `now-live-${m.id}-open`, pad: m, onClick: () => open(m) }
                    : { label: "Match Centre", aria: `Match Centre: ${sidesLine(m)}`, testid: `now-live-${m.id}-centre`, onClick: () => onNav && onNav("matches") };
                  // The card's state line says "Live": this line only what it does not (17 Dec 2026).
                  const said = held ?? (w?.label ? `${w.label}${w.note ? `. ${w.note}` : ""}` : w?.note ?? null);
                  return (
                    // The match card (slice 1): both sides, where it stands, who holds it, and the pad. The demonstration's
                    // score is its stored scorecard, as Matches draws it (lib/matchCard.js demoScores).
                    <div key={`live-${m.id}`} data-testid={`now-live-${m.id}`} data-state={state}>
                      <MatchCard size="card" match={m} fold={foldOf(m)} scores={live ? null : demoScores(m)} now={now} statusTestid={`now-live-${m.id}-sentence`}
                        line={said} lineTestid={`now-live-${m.id}-state`} sideTestid={`now-live-${m.id}-side`}
                        action={act} actionPrimary={false}/>
                    </div>
                  );
                })}
                {leaseRead && leaseRead.state !== "ok" && leaseRead.state !== "empty" && (
                  <ReadState read={leaseRead} onRetry={retry} compact testId="scorer-lease-read"/>
                )}
                {nowToday.map((it) => phoneItem(it))}
              </div>
            )}
        </BentoCard>
        )}

        {/* Unfinished on this phone: what this phone is part-way through from an earlier day. A Practice Match may be
            discarded, after a question on the page; a fixture's or Pilot Match's balls are SCRBRD's record, never here. */}
        {unfinished.length > 0 && (
          <BentoCard level="b" title="Unfinished on this phone" data-testid="scorer-unfinished">
            <div style={stack(T.space.lg)}>
              {discardSaid && <p role="status" data-testid="scorer-discard-said" style={line()}>{discardSaid}</p>}
              {unfinished.map((it) => phoneItem(it, { discard: true }))}
            </div>
          </BentoCard>
        )}

        {/* A match whose day has gone by with no result, that he may score: one row to put each right (lib/queue.js). */}
        {oldOnes.length > 0 && (
          <BentoCard level="b" title="Old matches with no result" data-testid="scorer-past">
            <div style={stack()}>
              {oldOnes.slice(0, 3).map((r) => {
                const m = matchesRead.rows.find((x) => x.id === r.action?.matchId), word = m?.status === "live" ? "Finish it" : "Score it";
                return (
                  <div key={r.id} style={stack(T.space.xs)}>
                    <p style={line()}>{r.fact}</p>
                    <Act tone="secondary" testId={`scorer-past-${r.action?.matchId}`} label={`${word}: ${r.fact}`} onClick={() => open(m)}>{word}</Act>
                  </div>
                );
              })}
              <p style={line()}>{oldOnes.length > 3 ? `${oldOnes.length - 3} more are under Completed in Matches. ` : ""}Never played? The school office can call it off or give it a new date.</p>
            </div>
          </BentoCard>
        )}

        {/* Start: the pad's own quick-start, opened at its first step. */}
        <BentoCard level="b" title="Start a match" data-testid="scorer-start" data-state={start.state}>
          <div style={stack()}>
            <p style={line()} data-testid="scorer-start-note">{start.note}</p>
            <Act tone="secondary" testId="scorer-start-pilot" label={start.action} onClick={() => onOpenPad && onOpenPad({ start: "pilot" })}>{start.action}</Act>
            {/* The pad's start screen, named for what is on it: the practice matches on this phone, and the
                demonstration. "Open the pad" is the live card's words (Kameel, 17 Dec 2026: two on one page). */}
            <Act tone="secondary" testId="resume-practice-open" label="Practice matches: the pad's start screen" onClick={() => open(null)}>Practice matches</Act>
          </div>
        </BentoCard>

        {/* After a match: what he scored, as a plain record (§3.9). No points, streaks or rankings. */}
        {sections.includes("record") && record && (
          <BentoCard level="b" title="Your last match" data-testid="scorer-record">
            <PlainRecord record={record} testId="scorer-record-match"/>
          </BentoCard>
        )}

        {/* Finished Pilot Matches: kept as a sandbox. Promotion is R1; nothing here promotes. */}
        {sections.includes("pilots") && (
          <BentoCard level="b" title="Pilot Matches" data-testid="scorer-pilots">
            {finishedRead.state === "loading" || finishedRead.state === "failed" ? (
              <ReadState read={finishedRead} onRetry={retry} compact testId="scorer-pilots-read"/>
            ) : (
              <div style={stack()}>
                {pilotServer.asked && pilotServer.error && (
                  <p role="status" data-testid="scorer-pilots-server" style={line()}>Couldn't load SCRBRD's copies, so these are this phone's.</p>
                )}
                {finished.length === 0 ? (
                  <p style={line()} data-testid="scorer-pilots-empty">{SANDBOX_WORDS.empty}</p>
                ) : (
                  <ul data-testid="scorer-pilot-list" style={{ listStyle: "none", margin: 0, padding: 0, ...stack() }}>
                    {finished.map((r) => (
                      <li key={r.key} data-testid={`pilot-done-${r.id}`} data-state="sandbox" style={{ ...stack(T.space.xs), paddingBottom: T.space.md, borderBottom: `1px solid ${T.line.subtle}` }}>
                        <p style={strong()}>{r.title}</p>
                        {r.lines.length > 0 && <p style={{ ...line(), overflowWrap: "anywhere" }}>{r.lines.map(scoreLine).join(" · ")}</p>}
                        <p style={{ ...line(), color: T.content.primary, fontWeight: 600 }} data-testid={`pilot-done-${r.id}-state`}>
                          {r.words} · {SANDBOX_WORDS.kept}
                        </p>
                        <p style={line()}>{SANDBOX_WORDS.why}{r.onPhone ? "" : " On SCRBRD, not on this phone: My Pilot Matches brings it here."}</p>
                        {r.onPhone && (
                          <Act tone="secondary" testId={`pilot-done-${r.id}-open`} label={`Open the scorecard: ${r.title}`}
                            onClick={() => onOpenPad && onOpenPad({ resume: r.id })}>Open the scorecard</Act>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </BentoCard>
        )}

        {/* This week: appointed first, then the side's other fixtures; and before the toss of the next one. */}
        {sections.includes("week") && (
          <BentoCard level="b" title="This week" data-testid="scorer-fixtures">
            {fixturesRead && ["loading", "failed", "forbidden", "disabled"].includes(fixturesRead.state) ? (
              <ReadState read={fixturesRead} onRetry={retry} compact testId="scorer-fixtures-read"/>
            ) : (
              <div style={stack(T.space.lg)}>
                {fixturesRead?.state === "partial" && <ReadState read={fixturesRead} onRetry={retry} compact testId="scorer-fixtures-read"/>}
                {sessionsRead && sessionsRead.state === "stale" && <ReadState read={sessionsRead} onRetry={retry} compact testId="scorer-sessions-read"/>}
                <ol style={{ listStyle: "none", margin: 0, padding: 0 }} data-testid="scorer-fixture-list">
                  {week.map((i, n) => fixtureItem(i, { last: n === week.length - 1 }))}
                </ol>
                {later > 0 && <p style={line()} data-testid="scorer-fixtures-later">{later} more later; the Match Centre lists them.</p>}

                {prepMatch && !today.length && beforeToss}
              </div>
            )}
          </BentoCard>
        )}

        {/* NEWSFEED.md slice 4: last, after everything that is his to do. */}
        {signedIn() && !matchesRead.loading && <Suspense fallback={null}><ScorerNews role={role} onNav={onNav} matches={matchesRead.rows} matchesRead={matchesRead} drawn={new Set([...above, ...[...today, ...week].map((i) => i.match.id)])}/></Suspense>}
      </Bento>
    </div>
  );
}

export { ScorerHomeView };
